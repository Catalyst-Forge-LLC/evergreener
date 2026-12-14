// OSV client. Built-in fetch only. Cache lives outside the scanned repo.

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isInside } from "./repo-tools.mjs";

export const OSV_BATCH = 1000;
export const OSV_CONCURRENCY = 4;
export const OSV_TIMEOUT_MS = 30000;
const RETRY_DELAYS = [1000, 2000, 4000, 8000, 16000];

export function userCacheDir() {
  if (process.platform === "win32") {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(base, "evergreener", "cache");
  }
  if (process.platform === "darwin") return path.join(os.homedir(), "Library", "Caches", "evergreener");
  const base = process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache");
  return path.join(base, "evergreener");
}

export function resolveCacheDir({ outDir, repo, noCache }) {
  if (noCache) return null;
  const dir = outDir ? path.join(path.dirname(path.resolve(outDir)), ".cache", "osv") : userCacheDir();
  if (repo && isInside(dir, repo)) return userCacheDir();
  return dir;
}

function cacheFile(dir, kind, key) {
  const name = crypto.createHash("sha1").update(kind + "\0" + key).digest("hex") + ".json";
  return path.join(dir, kind, name);
}

function readCache(file, ttlMs, now) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    const stored = Date.parse(parsed.stored_at);
    if (!Number.isFinite(stored) || now - stored > ttlMs) return null;
    return parsed.body;
  } catch {
    return null;
  }
}

function writeCache(file, body, now) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ stored_at: new Date(now).toISOString(), body }));
  fs.renameSync(tmp, file);
}

async function mapPool(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      out[index] = await fn(items[index], index);
    }
  }
  const n = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: n }, () => worker()));
  return out;
}

function retryAfterMs(header, fallback) {
  if (!header) return fallback;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.min(seconds * 1000, 60000);
  const when = Date.parse(header);
  if (Number.isFinite(when)) return Math.min(Math.max(0, when - Date.now()), 60000);
  return fallback;
}

async function requestJson(url, { fetchImpl, method, body, timeoutMs, sleep, stats, retryDelays = RETRY_DELAYS }) {
  let lastError = null;
  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    try {
      const res = await fetchImpl(url, {
        method,
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 429 || res.status >= 500) {
        stats.retries += attempt === 0 || res.status === 429 ? 1 : 1;
        if (res.status === 429) stats.rate_limited += 1;
        lastError = new Error("OSV " + res.status);
        if (attempt === retryDelays.length) break;
        await sleep(retryAfterMs(typeof res.headers?.get === "function" ? res.headers.get("retry-after") : null, retryDelays[attempt] ?? 1000));
        continue;
      }
      const text = await res.text();
      if (!res.ok) throw new Error("OSV " + res.status + ": " + text.slice(0, 180));
      try {
        return JSON.parse(text);
      } catch {
        throw new Error("OSV returned non-JSON");
      }
    } catch (err) {
      if (String(err?.message || "").startsWith("OSV ")) throw err;
      lastError = err;
      if (attempt === retryDelays.length) break;
      stats.retries += 1;
      await sleep(retryDelays[attempt] ?? 1000);
    }
  }
  const error = lastError instanceof Error ? lastError : new Error("OSV request failed");
  error.rateLimited = /429|rate/i.test(error.message);
  throw error;
}

export function packageKey(pkg) {
  return `${pkg.ecosystem}|${pkg.name}|${pkg.version}`;
}

export async function queryOsv(packages, options = {}) {
  const fetchImpl = options.fetchImpl;
  const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const now = options.now || Date.now();
  const ttlMs = options.ttlMs ?? 24 * 3600 * 1000;
  const cacheDir = options.cacheDir || null;
  const base = (options.baseUrl || process.env.EVERGREEN_OSV_BASE || "https://api.osv.dev").replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs || Number(process.env.EVERGREEN_OSV_TIMEOUT_MS) || OSV_TIMEOUT_MS;
  const retryDelays = process.env.EVERGREEN_OSV_RETRIES != null ? RETRY_DELAYS.slice(0, Number(process.env.EVERGREEN_OSV_RETRIES)) : RETRY_DELAYS;
  const stats = {
    packages_queried: 0,
    batches: 0,
    detail_requests: 0,
    retries: 0,
    rate_limited: 0,
    query_ms: 0,
  };
  const cacheStats = { enabled: Boolean(cacheDir), ttl_seconds: Math.round(ttlMs / 1000), query: { hits: 0, misses: 0 }, detail: { hits: 0, misses: 0 } };
  const unique = [];
  const seen = new Set();
  for (const pkg of packages) {
    const key = packageKey(pkg);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push({ ...pkg, key });
  }
  stats.packages_queried = unique.length;
  const idsByKey = new Map();
  const failed = [];
  const started = Date.now();

  const pending = [];
  for (const pkg of unique) {
    if (cacheDir) {
      const hit = readCache(cacheFile(cacheDir, "query", pkg.key), ttlMs, now);
      if (hit) {
        cacheStats.query.hits += 1;
        idsByKey.set(pkg.key, hit.ids || []);
        continue;
      }
    }
    cacheStats.query.misses += 1;
    pending.push(pkg);
  }

  for (let i = 0; i < pending.length; i += OSV_BATCH) {
    const chunk = pending.slice(i, i + OSV_BATCH);
    stats.batches += 1;
    try {
      const ids = await queryBatch(base, chunk, { fetchImpl, sleep, stats, timeoutMs, retryDelays });
      chunk.forEach((pkg, index) => {
        const list = ids[index] || [];
        idsByKey.set(pkg.key, list);
        if (cacheDir) writeCache(cacheFile(cacheDir, "query", pkg.key), { ids: list }, now);
      });
    } catch (err) {
      for (const pkg of chunk) failed.push({ key: pkg.key, rateLimited: Boolean(err.rateLimited) || /429/.test(String(err?.message || "")) });
    }
  }

  const detailIds = [...new Set([...idsByKey.values()].flat())];
  const details = new Map();
  await mapPool(detailIds, OSV_CONCURRENCY, async (id) => {
    if (cacheDir) {
      const hit = readCache(cacheFile(cacheDir, "detail", id), ttlMs, now);
      if (hit) {
        cacheStats.detail.hits += 1;
        details.set(id, hit);
        return;
      }
    }
    cacheStats.detail.misses += 1;
    stats.detail_requests += 1;
    try {
      const body = await requestJson(`${base}/v1/vulns/${encodeURIComponent(id)}`, {
        fetchImpl,
        method: "GET",
        timeoutMs,
        sleep,
        stats,
        retryDelays,
      });
      details.set(id, body);
      if (cacheDir) writeCache(cacheFile(cacheDir, "detail", id), body, now);
    } catch (err) {
      failed.push({ key: id, detail: true, rateLimited: Boolean(err.rateLimited) });
    }
  });
  stats.query_ms = Date.now() - started;
  return { idsByKey, details, failed, stats, cache: cacheStats };
}

async function queryBatch(base, chunk, opts) {
  const collected = chunk.map(() => []);
  let pageToken = null;
  let pages = 0;
  do {
    const body = {
      queries: chunk.map((pkg) => ({
        package: { ecosystem: pkg.ecosystem, name: pkg.name },
        version: pkg.version,
        ...(pageToken ? { page_token: pageToken } : {}),
      })),
    };
    const json = await requestJson(`${base}/v1/querybatch`, { ...opts, method: "POST", body });
    const results = Array.isArray(json.results) ? json.results : [];
    let next = null;
    results.forEach((result, index) => {
      for (const vuln of result?.vulns || []) {
        if (vuln?.id) collected[index].push(vuln.id);
      }
      if (result?.next_page_token) next = result.next_page_token;
    });
    pageToken = next;
    pages += 1;
  } while (pageToken && pages < 5);
  return collected.map((ids) => [...new Set(ids)]);
}

export function severityOf(detail) {
  const texts = [];
  const specific = detail?.database_specific?.severity;
  if (typeof specific === "string") texts.push(specific);
  if (Array.isArray(detail?.severity)) {
    for (const row of detail.severity) {
      if (typeof row?.score === "string") texts.push(row.score);
    }
  }
  for (const affected of detail?.affected || []) {
    const sev = affected?.database_specific?.severity;
    if (typeof sev === "string") texts.push(sev);
    const cvss = affected?.database_specific?.cvss?.score;
    if (cvss != null) texts.push(String(cvss));
  }
  let cvss = null;
  for (const text of texts) {
    const numeric = text.match(/(\d+\.\d+)/);
    if (numeric && cvss == null) cvss = Number(numeric[1]);
  }
  const blob = texts.join(" ").toUpperCase();
  let advisory = "unknown";
  if (blob.includes("CRITICAL")) advisory = "critical";
  else if (blob.includes("HIGH")) advisory = "high";
  else if (blob.includes("MODERATE") || blob.includes("MEDIUM")) advisory = "moderate";
  else if (blob.includes("LOW")) advisory = "low";
  else if (cvss != null) {
    if (cvss >= 9) advisory = "critical";
    else if (cvss >= 7) advisory = "high";
    else if (cvss >= 4) advisory = "moderate";
    else if (cvss > 0) advisory = "low";
  }
  return { advisory_severity: advisory, cvss };
}

export function fixedIn(detail) {
  const versions = new Set();
  for (const affected of detail?.affected || []) {
    for (const range of affected.ranges || []) {
      for (const event of range.events || []) {
        if (event.fixed) versions.add(String(event.fixed));
      }
    }
  }
  return [...versions];
}
