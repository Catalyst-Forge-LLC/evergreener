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

function nonChatName(name) {
  const value = String(name || "").toLowerCase();
  if (!value) return true;
  if (/(embed|rerank|whisper|tts|text-to-speech|speech-to-text|bark|xtts|piper)/.test(value)) return true;
  if (value.includes("macos-say")) return true;
  return /(^|[:/_.-])(say|audio)([:/_.-]|$)/.test(value);
}

/** True when capability metadata names tool calling. Null means the scan did not say. */
export function toolSupport(info) {
  const caps = info?.capabilities || [];
  if (caps.some((item) => /tool/.test(item))) return true;
  return null;
}

export function ineligibleModel(info) {
  const name = String(info?.name || "").toLowerCase();
  if (!name || nonChatName(name)) return true;
  const caps = info?.capabilities || [];
  if (!caps.length) return false;
  const chat = caps.some((item) => /chat|completion|instruct|tool/.test(item));
  const embedding = caps.some((item) => /embed|rerank/.test(item));
  const visionOnly = caps.some((item) => item === "vision" || item.endsWith("/vision")) && !chat;
  const audioOnly = caps.some((item) => /audio|tts|speech|whisper/.test(item)) && !chat;
  if (embedding && !chat) return true;
  if (visionOnly || audioOnly) return true;
  return false;
}

/** A 400 that means this model cannot run the skeptic tool loop. */
export function modelRejectsTools(status, text) {
  if (Number(status) !== 400) return false;
  return /does not support tools|do not support tools|doesn'?t support tools|tools? (?:are |is )?not supported|tool calling is not supported/i.test(String(text || ""));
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
  if (toolSupport(row.info) === true) score += 10_000_000;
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
    tools: toolSupport(row.info),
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
 * Rank chat models. Skips embedding, rerank, vision-only, audio, and TTS names
 * unless `explicit` names one. Tool-capable metadata ranks first, then `prefer`,
 * chat or instruct names, a configured remote host, and a larger context.
 * @param {Array<{ endpoint?: string, hostname?: string, dnsName?: string, name?: string, backend?: string, self?: boolean, source?: string, models?: Array<string | { name?: string, id?: string, context?: number, context_length?: number, capabilities?: string[] }>, modelInfo?: Array<{ name: string, context?: number, capabilities?: string[] }> }>} servers
 * @param {{ prefer?: string[], configuredHost?: string | null, explicit?: string | null, exclude?: string[] }} [options]
 */
export function rankModels(servers, { prefer = [], configuredHost = null, explicit = null, exclude = [] } = {}) {
  const blocked = new Set((Array.isArray(exclude) ? exclude : []).map((item) => String(item || "").toLowerCase()).filter(Boolean));
  const rows = modelRows(servers).filter((row) => !blocked.has(String(row.info.name || "").toLowerCase()));
  if (explicit) {
    const named = rows.find((row) => row.info.name === explicit);
    return named ? [toChoice(named)] : [];
  }
  const eligible = rows.filter((row) => !ineligibleModel(row.info));
  const byRank = (list) => list.slice().sort((a, b) => rankRow(b, configuredHost) - rankRow(a, configuredHost));
  const list = (Array.isArray(prefer) ? prefer : []).map((item) => String(item || "").trim()).filter(Boolean);
  const preferred = [];
  const used = new Set();
  for (const pref of list) {
    for (const row of byRank(eligible.filter((row) => preferMatch(row.info.name, pref) && !used.has(row)))) {
      used.add(row);
      preferred.push(row);
    }
  }
  const rest = byRank(eligible.filter((row) => !used.has(row)));
  return [...preferred, ...rest].map(toChoice);
}

export function chooseModel(servers, options) {
  return rankModels(servers, options)[0] || null;
}

/**
 * Pick a model for a tool-calling run. Metadata that names tools wins without a
 * probe. Otherwise `probe(choice)` must resolve true before that model is used.
 * An explicit name is returned as-is.
 * @param {Array<object>} servers
 * @param {{ prefer?: string[], configuredHost?: string | null, explicit?: string | null, exclude?: string[], probeLimit?: number }} [options]
 * @param {((choice: { model: string, endpoint?: string, backend?: string, tools?: boolean | null }) => Promise<boolean> | boolean) | null} [probe]
 */
export async function selectToolModel(servers, options = {}, probe = null) {
  const ranked = rankModels(servers, options);
  if (options.explicit) return ranked[0] || null;
  if (!probe) return ranked[0] || null;
  const limit = Number(options.probeLimit) > 0 ? Number(options.probeLimit) : 4;
  let tried = 0;
  for (const choice of ranked) {
    if (choice.tools === true) return choice;
    if (tried >= limit) break;
    tried += 1;
    if (await probe(choice)) return choice;
  }
  return null;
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

function quoteCmdArg(value) {
  const text = String(value);
  if (text === "") return '""';
  if (!/[\s"&|<>^%]/.test(text)) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

function usesCmdShim(bin) {
  const name = path.win32.basename(String(bin)).toLowerCase();
  if (name.endsWith(".exe")) return false;
  if (name.endsWith(".cmd") || name.endsWith(".bat")) return true;
  return path.win32.extname(name) === "";
}

/**
 * How to spawn a package-manager or ollanet binary.
 * On Windows, npm, pnpm, and ollanet are `.cmd` shims. Node 24 rejects a direct
 * spawn of `.cmd`/`.bat` (`EINVAL`), and a bare name is `ENOENT` because PATHEXT
 * is not applied. `cmd.exe /d /s /c` resolves the shim.
 */
export function commandInvocation(bin, args, platform = process.platform, comspec = process.env.ComSpec) {
  const list = [...args];
  if (platform !== "win32" || !usesCmdShim(bin)) return { file: bin, args: list, windowsVerbatimArguments: false };
  const command = [bin, ...list].map(quoteCmdArg).join(" ");
  // windowsVerbatimArguments keeps Node from quoting the command a second time.
  return { file: comspec || "cmd.exe", args: ["/d", "/s", "/c", `"${command}"`], windowsVerbatimArguments: true };
}

/** `npm root -g` / `pnpm root -g`, via cmd.exe on Windows. */
export function defaultGlobalRoots(options = {}) {
  const platform = options.platform || process.platform;
  const execImpl = options.execFileSyncImpl || execFileSync;
  const roots = [];
  for (const bin of ["npm", "pnpm"]) {
    try {
      const planned = commandInvocation(bin, ["root", "-g"], platform, options.comspec);
      const out = execImpl(planned.file, planned.args, {
        encoding: "utf8",
        timeout: 8000,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
        windowsVerbatimArguments: Boolean(planned.windowsVerbatimArguments),
      });
      const line = String(out || "").split(/\r?\n/).map((item) => item.trim()).filter(Boolean).pop();
      if (line) roots.push(line);
    } catch {
      /* that package manager is not installed, or its shim could not be spawned */
    }
  }
  return [...new Set(roots)];
}

function collectExportTargets(value, into, nested = false) {
  if (typeof value === "string") {
    into.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectExportTargets(item, into, true);
    return;
  }
  if (!value || typeof value !== "object") return;
  if (!nested && value["."] != null) {
    collectExportTargets(value["."], into, true);
    return;
  }
  const keys = ["import", "default", "node", "module", "require"];
  const present = keys.filter((key) => value[key] != null);
  if (present.length) {
    for (const key of present) collectExportTargets(value[key], into, true);
    return;
  }
  for (const nestedValue of Object.values(value)) collectExportTargets(nestedValue, into, true);
}

function resolveInside(root, rel) {
  if (typeof rel !== "string") return null;
  const text = rel.trim();
  if (!text || text.includes("*") || text.startsWith("#")) return null;
  const cleaned = text.startsWith("./") ? text.slice(2) : text.replace(/^\//, "");
  if (!cleaned || cleaned === ".." || cleaned.startsWith("../")) return null;
  const abs = path.resolve(root, cleaned);
  const relative = path.relative(root, abs);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
  if (!/\.(?:mjs|cjs|js)$/.test(abs)) return null;
  return abs;
}

/** ESM entry for a package directory. `require.resolve` cannot see import-only `exports`. */
function packageEntry(pkgDir) {
  const manifestPath = path.join(pkgDir, "package.json");
  if (!fs.existsSync(manifestPath) || !fs.statSync(manifestPath).isFile()) return null;
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch {
    return null;
  }
  const targets = [];
  collectExportTargets(manifest.exports, targets);
  if (typeof manifest.main === "string") targets.push(manifest.main);
  if (typeof manifest.module === "string") targets.push(manifest.module);
  targets.push("index.js", "index.mjs", "index.cjs");
  const root = path.resolve(pkgDir);
  for (const rel of targets) {
    const abs = resolveInside(root, rel);
    if (abs) return abs;
  }
  return null;
}

/** Resolve ollanet inside a global node_modules directory (`npm root -g`). */
export function resolveGlobalModule(root) {
  if (!root) return null;
  const parent = path.dirname(root);
  const pkgDir = path.join(root, "ollanet");
  try {
    const resolved = require.resolve("ollanet", { paths: [parent] });
    if (resolved && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) return resolved;
  } catch {
    /* import-only exports throw ERR_PACKAGE_PATH_NOT_EXPORTED from require.resolve */
  }
  if (fs.existsSync(path.join(pkgDir, "package.json"))) return packageEntry(pkgDir);
  return null;
}

function execPlanned(planned, execImpl) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err, stdout, stderr) => {
      if (settled) return;
      settled = true;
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
    };
    try {
      execImpl(planned.file, planned.args, {
        encoding: "utf8",
        timeout: 30000,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
        windowsVerbatimArguments: Boolean(planned.windowsVerbatimArguments),
      }, finish);
    } catch (err) {
      // Node 24 throws EINVAL synchronously when spawning a .cmd/.bat without cmd.exe.
      finish(err, "", "");
    }
  });
}

function runCommand(bin, args) {
  return execPlanned(commandInvocation(bin, args), execFile);
}

export function cliFailureContinues(err) {
  if (isMissing(err)) return true;
  const code = err?.code || err?.cause?.code;
  if (code === "ENOENT" || code === "EINVAL") return true;
  const text = `${err?.stderr || ""}\n${err?.message || ""}`;
  if (/not recognized as an internal or external command/i.test(text)) return true;
  if (/\b(ENOENT|EINVAL)\b/.test(text) && /spawn/i.test(text)) return true;
  return false;
}

export function cliCandidateNames(platform = process.platform) {
  return platform === "win32" ? ["ollanet.cmd", "ollanet.exe", "ollanet"] : ["ollanet"];
}

/** Try each ollanet binary. A `.cmd` shim that throws EINVAL does not abort the rest. */
export async function runCliCandidates(args, options = {}) {
  const platform = options.platform || process.platform;
  const bins = options.bins || cliCandidateNames(platform);
  const execImpl = options.execFileImpl || execFile;
  let last = null;
  for (const bin of bins) {
    const planned = commandInvocation(bin, args, platform, options.comspec);
    try {
      return await execPlanned(planned, execImpl);
    } catch (err) {
      last = err;
      if (cliFailureContinues(err)) continue;
      throw err;
    }
  }
  const err = last instanceof Error ? last : new Error("ollanet is not on PATH");
  if (cliFailureContinues(err) || !err.code) err.code = "ENOENT";
  throw err;
}

async function defaultRunCli(args) {
  return runCliCandidates(args);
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

function windowsPathToFileURL(file) {
  const value = String(file).replace(/\\/g, "/");
  if (value.startsWith("//")) {
    const body = value.replace(/^\/+/, "");
    const slash = body.indexOf("/");
    const host = slash < 0 ? body : body.slice(0, slash);
    const rest = slash < 0 ? "" : body.slice(slash + 1);
    const pathname = rest
      ? "/" + rest.split("/").filter((part) => part.length).map(encodeURIComponent).join("/")
      : "/";
    return `file://${host}${pathname}`;
  }
  const drive = value.slice(0, 2);
  const rest = value.slice(3).split("/").filter((part) => part.length).map(encodeURIComponent).join("/");
  return rest ? `file:///${drive}/${rest}` : `file:///${drive}/`;
}

/** A Windows drive path is not a URL scheme. `C:\...` must become a file URL before import(). */
export function specifierFor(file) {
  const value = String(file || "");
  if (/^[a-zA-Z]:[\\/]/.test(value) || value.startsWith("\\\\")) {
    if (process.platform === "win32") return pathToFileURL(value).href;
    return windowsPathToFileURL(value);
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return value;
  return pathToFileURL(value).href;
}

function isSoftLoad(err) {
  if (isMissing(err)) return true;
  const code = err?.code || err?.cause?.code;
  return code === "ERR_INVALID_PACKAGE" || code === "ERR_UNSUPPORTED_DIR_IMPORT" || code === "ERR_PACKAGE_PATH_NOT_EXPORTED";
}

function moduleTarget(target) {
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) return packageEntry(target) || target;
  return target;
}

async function loadOverride(override, importer) {
  const target = path.resolve(override);
  const looksModule = fs.existsSync(target) && (fs.statSync(target).isDirectory() || /\.(mjs|cjs|js|json)$/.test(target));
  if (looksModule) {
    const api = await importLoaded(importer, specifierFor(moduleTarget(target)));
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
      if (!isSoftLoad(err)) {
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
  if (options.skip || process.env.EVERGREEN_SKIP_OLLANET === "1") {
    return {
      available: false,
      method: null,
      servers: [],
      error: "ollanet is not installed. Pass an endpoint instead.",
    };
  }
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
