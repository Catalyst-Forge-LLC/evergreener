// Optional discovery. The CLI stays usable when ollanet is absent.
// Load order: explicit path, local import, global install, then the CLI on PATH.

import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);

function isMissing(err) {
  const code = err?.code || err?.cause?.code;
  if (code === "ERR_MODULE_NOT_FOUND" || code === "MODULE_NOT_FOUND" || code === "ENOENT") return true;
  return /Cannot find package ['"]ollanet['"]|Cannot find module ['"]ollanet['"]/.test(String(err?.message || ""));
}

function contextFromName(name) {
  const match = String(name || "").match(/(\d+)\s*k\b/i);
  return match ? Number(match[1]) * 1024 : 0;
}

export function describeModel(model) {
  if (typeof model === "string") return { name: model, context: contextFromName(model), capabilities: [] };
  const name = String(model?.name || model?.id || "");
  const raw = model?.capabilities ?? model?.capability ?? model?.details?.capabilities ?? [];
  const list = Array.isArray(raw) ? raw : [raw];
  const capabilities = list.map((item) => String(item || "").toLowerCase()).filter(Boolean);
  const numeric = Number(model?.context_length ?? model?.context ?? model?.num_ctx ?? model?.max_model_len ?? 0);
  return {
    name,
    context: Number.isFinite(numeric) && numeric > 0 ? numeric : contextFromName(name),
    capabilities,
  };
}

export function ineligibleModel(info) {
  const name = String(info?.name || "").toLowerCase();
  if (!name) return true;
  if (name.includes("embed") || name.includes("rerank")) return true;
  const caps = info?.capabilities || [];
  if (!caps.length) return false;
  const chat = caps.some((item) => /chat|completion|instruct|tool/.test(item));
  const embedding = caps.some((item) => /embed|rerank/.test(item));
  const visionOnly = caps.some((item) => item === "vision" || item.endsWith("/vision")) && !chat;
  if (embedding && !chat) return true;
  if (visionOnly) return true;
  return false;
}

function preferMatch(name, pref) {
  const left = String(name || "").toLowerCase();
  const right = String(pref || "").toLowerCase();
  if (!left || !right) return false;
  return left === right || left.startsWith(right);
}

function hostMatches(server, host) {
  const token = String(host || "").trim().toLowerCase().replace(/\/+$/, "");
  if (!token) return false;
  const bare = token.replace(/^https?:\/\//, "").replace(/:\d+$/, "");
  const names = [server?.hostname, server?.dnsName, server?.name].map((item) => String(item || "").toLowerCase());
  if (names.includes(bare) || names.includes(token)) return true;
  try {
    const endpoint = new URL(server.endpoint);
    const withPort = endpoint.port ? `${endpoint.hostname}:${endpoint.port}` : endpoint.hostname;
    if (endpoint.hostname.toLowerCase() === bare) return true;
    if (withPort.toLowerCase() === token.replace(/^https?:\/\//, "")) return true;
  } catch {
    /* endpoint is not a URL */
  }
  return false;
}

function rankRow(row, configuredHost) {
  let score = 0;
  if (/chat|instruct/i.test(row.info.name)) score += 1_000_000;
  if (configuredHost && hostMatches(row.server, configuredHost)) score += 100_000;
  else if (!configuredHost && row.server?.source === "config" && !row.server?.self) score += 10_000;
  score += Number(row.info.context) || 0;
  return score;
}

function toChoice(row) {
  const backend = row.server?.backend === "openai" ? "openai" : "ollama";
  return {
    endpoint: row.server.endpoint,
    model: row.info.name,
    backend,
    hostname: row.server.hostname || row.server.dnsName || "",
  };
}

function modelRows(servers) {
  const rows = [];
  for (const server of servers || []) {
    const infos = server.modelInfo || (server.models || []).map((model) => describeModel(model));
    for (const info of infos) {
      const described = typeof info === "string" ? describeModel(info) : info;
      if (!described.name) continue;
      rows.push({ server, info: described });
    }
  }
  return rows;
}

/**
 * Pick a chat model. Never selects embedding, rerank, or vision-only models
 * unless `explicit` names one. `prefer` is tried in order. Otherwise chat or
 * instruct names win, then a configured remote host, then a larger context.
 */
/**
 * @param {Array<{ endpoint?: string, hostname?: string, dnsName?: string, name?: string, backend?: string, self?: boolean, source?: string, models?: Array<string | { name?: string, id?: string, context?: number, context_length?: number, capabilities?: string[] }>, modelInfo?: Array<{ name: string, context?: number, capabilities?: string[] }> }>} servers
 * @param {{ prefer?: string[], configuredHost?: string | null, explicit?: string | null }} [options]
 */
export function chooseModel(servers, { prefer = [], configuredHost = null, explicit = null } = {}) {
  const rows = modelRows(servers);
  if (explicit) {
    const named = rows.find((row) => row.info.name === explicit);
    return named ? toChoice(named) : null;
  }
  const eligible = rows.filter((row) => !ineligibleModel(row.info));
  const list = (Array.isArray(prefer) ? prefer : []).map((item) => String(item || "").trim()).filter(Boolean);
  for (const pref of list) {
    const hits = eligible.filter((row) => preferMatch(row.info.name, pref));
    if (!hits.length) continue;
    hits.sort((a, b) => rankRow(b, configuredHost) - rankRow(a, configuredHost));
    return toChoice(hits[0]);
  }
  eligible.sort((a, b) => rankRow(b, configuredHost) - rankRow(a, configuredHost));
  return eligible[0] ? toChoice(eligible[0]) : null;
}

function sortModels(infos) {
  const eligible = infos.filter((info) => !ineligibleModel(info));
  const skipped = infos.filter((info) => ineligibleModel(info));
  eligible.sort((a, b) => {
    const chatA = /chat|instruct/i.test(a.name) ? 1 : 0;
    const chatB = /chat|instruct/i.test(b.name) ? 1 : 0;
    return chatB - chatA || (b.context || 0) - (a.context || 0) || a.name.localeCompare(b.name);
  });
  return {
    models: eligible.map((info) => info.name),
    skipped: skipped.map((info) => info.name),
    modelInfo: eligible,
  };
}

export function mapScanPayload(payload) {
  return (payload?.servers ?? []).map((server) => {
    const infos = (server.models ?? []).map((model) => describeModel(model)).filter((info) => info.name);
    const sorted = sortModels(infos);
    return {
      hostname: server.hostname ?? server.dnsName ?? "",
      dnsName: server.dnsName ?? "",
      endpoint: server.endpoint ?? "",
      backend: server.backend === "openai" ? "openai" : "ollama",
      self: Boolean(server.self),
      source: server.source ?? "",
      models: sorted.models,
      skipped: sorted.skipped,
      modelInfo: sorted.modelInfo,
    };
  });
}

function defaultGlobalRoots() {
  const roots = [];
  for (const bin of ["npm", "pnpm"]) {
    try {
      const out = execFileSync(bin, ["root", "-g"], {
        encoding: "utf8",
        timeout: 8000,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      }).trim();
      const line = out.split(/\r?\n/).map((item) => item.trim()).filter(Boolean).pop();
      if (line) roots.push(line);
    } catch {
      /* that package manager is not installed */
    }
  }
  return [...new Set(roots)];
}

/** Resolve ollanet inside a global node_modules directory (`npm root -g`). */
export function resolveGlobalModule(root) {
  if (!root) return null;
  const parent = path.dirname(root);
  try {
    return require.resolve("ollanet", { paths: [parent] });
  } catch {
    const direct = path.join(root, "ollanet", "package.json");
    if (fs.existsSync(direct)) return path.join(root, "ollanet");
    return null;
  }
}

function runCommand(bin, args) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, {
      encoding: "utf8",
      timeout: 30000,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    }, (err, stdout, stderr) => {
      const text = String(stdout || "");
      if (text.trim().startsWith("{") || text.trim().startsWith("[")) {
        resolve(text);
        return;
      }
      if (err) {
        const wrapped = err instanceof Error ? err : new Error(String(err));
        wrapped.stderr = stderr;
        if (!wrapped.code && /ENOENT/.test(String(stderr || err))) wrapped.code = "ENOENT";
        reject(wrapped);
        return;
      }
      reject(new Error(String(stderr || "ollanet returned no JSON").slice(0, 300)));
    });
  });
}

async function defaultRunCli(args) {
  const bins = process.platform === "win32" ? ["ollanet.cmd", "ollanet"] : ["ollanet"];
  let last = null;
  for (const bin of bins) {
    try {
      return await runCommand(bin, args);
    } catch (err) {
      last = err;
      if (isMissing(err) || err?.code === "ENOENT") continue;
      throw err;
    }
  }
  const err = last instanceof Error ? last : new Error("ollanet is not on PATH");
  if (!err.code) err.code = "ENOENT";
  throw err;
}

async function importLoaded(importer, specifier) {
  const mod = await importer(specifier);
  const api = mod?.scanNetwork ? mod : mod?.default;
  if (!api || typeof api.scanNetwork !== "function") {
    const err = new Error("ollanet.scanNetwork is missing");
    err.code = "ERR_INVALID_PACKAGE";
    throw err;
  }
  return api;
}

function specifierFor(file) {
  if (/^\w+:/.test(file)) return file;
  return pathToFileURL(file).href;
}

async function loadOverride(override, importer) {
  const target = path.resolve(override);
  const looksModule = fs.existsSync(target) && (fs.statSync(target).isDirectory() || /\.(mjs|cjs|js|json)$/.test(target));
  if (looksModule) {
    const api = await importLoaded(importer, specifierFor(target));
    return { ok: true, method: "override", kind: "module", api };
  }
  if (fs.existsSync(target) && fs.statSync(target).isFile()) {
    return { ok: true, method: "override", kind: "cli", run: (args) => runCommand(target, args) };
  }
  try {
    const api = await importLoaded(importer, override);
    return { ok: true, method: "override", kind: "module", api };
  } catch (err) {
    if (!isMissing(err)) throw err;
  }
  return { ok: true, method: "override", kind: "cli", run: (args) => runCommand(override, args) };
}

export async function loadOllanet(options = {}) {
  const importer = options.importModule || ((specifier) => import(specifier));
  const override = options.path || (!options.importModule ? process.env.EVERGREEN_OLLANET : "") || "";
  if (override) {
    try {
      return await loadOverride(override, importer);
    } catch (err) {
      return { ok: false, method: "override", error: err instanceof Error ? err.message : "ollanet override failed" };
    }
  }
  try {
    const api = await importLoaded(importer, "ollanet");
    return { ok: true, method: "import", kind: "module", api };
  } catch (err) {
    if (!isMissing(err)) {
      return { ok: false, method: "import", error: err instanceof Error ? err.message : "ollanet is not available" };
    }
  }
  const roots = typeof options.globalRoots === "function" ? options.globalRoots() : defaultGlobalRoots();
  for (const root of roots) {
    const resolved = (options.resolveGlobal || resolveGlobalModule)(root);
    if (!resolved) continue;
    try {
      const api = await importLoaded(importer, specifierFor(resolved));
      return { ok: true, method: "global", kind: "module", api };
    } catch (err) {
      if (!isMissing(err) && err?.code !== "ERR_INVALID_PACKAGE") {
        return { ok: false, method: "global", error: err instanceof Error ? err.message : "ollanet global install failed" };
      }
    }
  }
  return { ok: true, method: "cli", kind: "cli", run: options.runCli || defaultRunCli };
}

async function scanLoaded(loaded) {
  if (loaded.kind === "module") return loaded.api.scanNetwork({ lanScan: false });
  const text = await loaded.run(["scan", "--json", "-q"]);
  return JSON.parse(text);
}

export async function discoverModels(options = {}) {
  let loaded;
  try {
    loaded = await loadOllanet(options);
  } catch (err) {
    return {
      available: false,
      method: null,
      servers: [],
      error: err instanceof Error ? err.message : "ollanet is not available",
    };
  }
  if (!loaded.ok) {
    return { available: false, method: loaded.method, servers: [], error: loaded.error };
  }
  try {
    const payload = await scanLoaded(loaded);
    return { available: true, method: loaded.method, servers: mapScanPayload(payload), error: null };
  } catch (err) {
    const missing = isMissing(err);
    return {
      available: false,
      method: loaded.method === "cli" && missing ? null : loaded.method,
      servers: [],
      error: missing ? "ollanet is not installed. Pass an endpoint instead." : err instanceof Error ? err.message : "ollanet is not available",
    };
  }
}

export async function resolveHost(name, options = {}) {
  const loaded = await loadOllanet(options);
  if (!loaded.ok) throw new Error(loaded.error || "ollanet is not installed");
  if (loaded.kind === "module" && typeof loaded.api.resolveTarget === "function") {
    const host = await loaded.api.resolveTarget(name);
    const port = host.port || (host.backend === "openai" ? 8000 : 11434);
    const ip = host.ip?.includes(":") ? `[${host.ip}]` : host.ip;
    return {
      endpoint: `http://${ip}:${port}`,
      backend: host.backend === "openai" ? "openai" : "ollama",
      name: host.dnsName || host.hostname || name,
    };
  }
  const payload = await scanLoaded(loaded);
  const servers = mapScanPayload(payload);
  const server = servers.find((item) => hostMatches(item, name));
  if (!server?.endpoint) throw new Error("ollanet could not resolve " + name);
  return {
    endpoint: server.endpoint,
    backend: server.backend,
    name: server.dnsName || server.hostname || name,
  };
}
