// Opt-in visibility check. Offline unless the caller passes fetchImpl.
// Secrets are out of scope: this module does not look for credentials.

import { spawn, execFileSync } from "node:child_process";

export const SECRETS_NOTE =
  "Secrets are out of scope for this check. Use gitleaks or trufflehog before publishing. This check does not look for credentials.";

export const HISTORY_NOTE =
  "This text is still in git history. Deleting it from the current tree does not remove it. Publishing needs a history rewrite.";

const OBVIOUS_NAMES = new Set([
  "user",
  "username",
  "yourname",
  "your-name",
  "yourusername",
  "your-username",
  "name",
  "example",
  "placeholder",
  "you",
  "user_name",
]);

const BINARY = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|eot|pdf|zip|gz|wasm|mp[34]|ogg|wav|avif)$/i;

const HOME_PREFIX = "/" + "home" + "/";
const USERS_PREFIX = "/" + "Users" + "/";
const TAIL_SUFFIX = ["ts", "net"].join(".");
const LOCAL_SUFFIX = "(?:local|lan)";

const UNIX_PATH = new RegExp("(?<![A-Za-z0-9])((?:\\" + HOME_PREFIX + "|\\" + USERS_PREFIX + ")([A-Za-z0-9._-]{1,64})/)", "g");
const WIN_PATH = /(?<![A-Za-z0-9])([A-Za-z]:[\\/][^\s`"'<>|*?\n]+)/g;
const HOST = new RegExp("(?<![A-Za-z0-9-])([A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)*\\.(?:" + TAIL_SUFFIX.replace(".", "\\.") + "|" + LOCAL_SUFFIX + "))\\b", "gi");
const IP = /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g;
const GITHUB = /(?:https?:\/\/)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/gi;

export function parsePublicReadinessConfig(config) {
  const raw = config?.public_readiness;
  const empty = { enabled: false, placeholders: [], privateTerms: [] };
  if (raw === true) return { ...empty, enabled: true };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return empty;
  const placeholders = Array.isArray(raw.placeholders) ? raw.placeholders.filter((item) => typeof item === "string" && item.trim()) : [];
  const privateTerms = Array.isArray(raw.private_terms)
    ? raw.private_terms.filter((item) => typeof item === "string" && item.trim().length >= 3)
    : [];
  return { enabled: raw.enabled !== false, placeholders, privateTerms };
}

function finding(partial) {
  return {
    lane: "visibility",
    check: "public-readiness",
    severity: "medium",
    confidence: 1,
    lines: "1",
    surface: "governance",
    evidence: "",
    suggested_update: "",
    age_days: null,
    ...partial,
  };
}

function lineOf(text, index) {
  return String(text.slice(0, index).split(/\r?\n/).length);
}

function isDocs(rel) {
  const path = String(rel || "").replace(/\\/g, "/");
  return path.endsWith(".md") || path.endsWith(".mdx") || path.endsWith(".rst") || path.startsWith("docs/") || path.startsWith("site/pages/");
}

function isTextFile(file) {
  if (!file?.text || typeof file.text !== "string") return false;
  if (BINARY.test(file.path || "")) return false;
  if (file.text.includes("\0")) return false;
  return true;
}

function obviousName(token) {
  const bare = String(token || "").replace(/^[<{]+|[>}]+$/g, "").toLowerCase();
  return OBVIOUS_NAMES.has(bare);
}

function listedPlaceholder(text, placeholders) {
  const hay = String(text).toLowerCase();
  return placeholders.some((item) => item && hay.includes(String(item).toLowerCase()));
}

function pathIsPlaceholder(match, placeholders) {
  if (listedPlaceholder(match, placeholders)) return true;
  const parts = match.split(/[\\/]/).filter(Boolean);
  const drive = /^[A-Za-z]:$/.test(parts[0] || "");
  const segs = drive ? parts.slice(1) : parts;
  const usersAt = segs.findIndex((seg) => seg.toLowerCase() === "users" || seg.toLowerCase() === "home");
  if (usersAt >= 0 && segs[usersAt + 1]) return obviousName(segs[usersAt + 1]);
  if (!segs.length) return false;
  return obviousName(segs[segs.length - 1]);
}

function hostIsPlaceholder(host, placeholders) {
  if (listedPlaceholder(host, placeholders)) return true;
  const label = host.split(".")[0];
  return obviousName(label);
}

function ipClass(ip) {
  const [a, b] = ip.split(".").map((part) => Number(part));
  if (a === 100 && b >= 64 && b <= 127) return "cgnat";
  if (a === 10) return "rfc1918";
  if (a === 172 && b >= 16 && b <= 31) return "rfc1918";
  if (a === 192 && b === 168) return "rfc1918";
  return null;
}

function pushMatch(out, seen, partial) {
  const key = [partial.file, partial.lines, partial.title, partial.evidence].join("\0");
  if (seen.has(key)) return;
  seen.add(key);
  out.push(finding(partial));
}

/**
 * @param {string} text
 * @param {string} filePath
 * @param {{ placeholders?: string[], privateTerms?: string[], docs?: boolean }} [opts]
 * @returns {Array<{ title: string, evidence: string, file: string, lines: string, severity: string, suggested_update: string, history?: boolean, check: string, lane: string }>}
 */
export function scanVisibilityText(text, filePath, { placeholders = [], privateTerms = [], docs = false } = {}) {
  const out = [];
  const seen = new Set();
  const source = String(text ?? "");
  const add = (index, partial) => {
    pushMatch(out, seen, { file: filePath, lines: lineOf(source, index), ...partial });
  };

  UNIX_PATH.lastIndex = 0;
  let match;
  while ((match = UNIX_PATH.exec(source))) {
    if (pathIsPlaceholder(match[1], placeholders)) continue;
    add(match.index, {
      title: "Absolute home-directory path",
      evidence: match[1],
      suggested_update: "Replace this machine path with a placeholder or a path relative to the repo.",
    });
  }

  WIN_PATH.lastIndex = 0;
  while ((match = WIN_PATH.exec(source))) {
    if (pathIsPlaceholder(match[1], placeholders)) continue;
    add(match.index, {
      title: "Absolute drive path",
      evidence: match[1],
      suggested_update: "Replace this machine path with a placeholder or a path relative to the repo.",
    });
  }

  HOST.lastIndex = 0;
  while ((match = HOST.exec(source))) {
    if (hostIsPlaceholder(match[1], placeholders)) continue;
    const before = source[match.index - 1] || "";
    if (before === "." && match[1].toLowerCase().startsWith("env.")) continue;
    const tail = match[1].toLowerCase().endsWith("." + TAIL_SUFFIX);
    add(match.index, {
      title: tail ? "Tailnet hostname" : "Local network hostname",
      evidence: match[1],
      suggested_update: "Remove the private hostname or replace it with a generic example.",
    });
  }

  IP.lastIndex = 0;
  while ((match = IP.exec(source))) {
    const kind = ipClass(match[0]);
    if (!kind) continue;
    if (kind === "rfc1918" && !docs) continue;
    if (listedPlaceholder(match[0], placeholders)) continue;
    add(match.index, {
      severity: kind === "cgnat" ? "medium" : "low",
      title: kind === "cgnat" ? "Tailnet address" : "Private network address in docs",
      evidence: match[0],
      suggested_update: kind === "cgnat"
        ? "Remove the tailnet address before the repository is public."
        : "Remove the private address from the docs, or replace it with a documentation example.",
    });
  }

  for (const term of privateTerms) {
    const body = term.trim();
    if (body.length < 3) continue;
    const re = new RegExp("(?<![A-Za-z0-9])" + body.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![A-Za-z0-9])", "gi");
    while ((match = re.exec(source))) {
      add(match.index, {
        title: "Configured private term",
        evidence: match[0],
        suggested_update: `Remove or generalize "${body}" before the repository is public.`,
      });
    }
  }

  return out;
}

function githubSlug(owner, repo) {
  const name = String(repo || "").replace(/\.git$/i, "").replace(/[),.;:]+$/g, "");
  const org = String(owner || "");
  if (!org || !name || name === "." || name === "..") return null;
  return { owner: org, repo: name, key: org.toLowerCase() + "/" + name.toLowerCase() };
}

function parseGithubUrl(value) {
  const match = String(value || "").match(/github\.com[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i);
  if (!match) return null;
  return githubSlug(match[1], match[2]);
}

export function repoIdentity(files, origin = "") {
  const ids = [];
  const pkg = (files || []).find((file) => file.path === "package.json" || file.path.endsWith("/package.json") && file.path.split("/").length === 2);
  const root = (files || []).find((file) => file.path === "package.json");
  let json = null;
  try {
    json = JSON.parse(root?.text || pkg?.text || "null");
  } catch {
    json = null;
  }
  const repoField = json?.repository;
  const url = typeof repoField === "string" ? repoField : repoField?.url;
  const fromPkg = parseGithubUrl(url);
  if (fromPkg) ids.push(fromPkg);
  const fromOrigin = parseGithubUrl(origin);
  if (fromOrigin && !ids.some((item) => item.key === fromOrigin.key)) ids.push(fromOrigin);
  return { self: ids, owner: (fromPkg || fromOrigin)?.owner || null };
}

function collectGithubLinks(text) {
  const links = [];
  GITHUB.lastIndex = 0;
  let match;
  while ((match = GITHUB.exec(text))) {
    const slug = githubSlug(match[1], match[2]);
    if (!slug) continue;
    links.push({ index: match.index, ...slug, url: "https://github.com/" + slug.owner + "/" + slug.repo });
  }
  return links;
}

async function githubVisibility(owner, repo, fetchImpl) {
  const page = "https://github.com/" + owner + "/" + repo;
  const api = "https://api.github.com/repos/" + owner + "/" + repo;
  const read = async (url, method) => {
    const res = await fetchImpl(url, {
      method,
      redirect: "manual",
      headers: { accept: "application/vnd.github+json", "user-agent": "evergreener" },
    });
    return res.status;
  };
  try {
    const head = await read(page, "HEAD");
    if (head === 200 || head === 301 || head === 302) return "public";
    if (head === 404) return "not-public";
  } catch {
    /* try the API */
  }
  try {
    const status = await read(api, "GET");
    if (status === 200) return "public";
    if (status === 404) return "not-public";
    return "unverified";
  } catch {
    return "unverified";
  }
}

function frontMatter(text) {
  if (!text.startsWith("---")) return "";
  const end = text.indexOf("\n---", 3);
  if (end < 0) return "";
  return text.slice(0, end);
}

function internalRecord(file) {
  const path = file.path.replace(/\\/g, "/");
  const matter = frontMatter(file.text);
  const internal = /^visibility:\s*internal\s*$/m.test(matter) || /^visibility:\s*internal\s*$/m.test(file.text.split(/\r?\n/).slice(0, 40).join("\n"));
  const session = path.includes("/records/session/") || path.startsWith("appledger/records/session/") || /^kind:\s*session\s*$/m.test(matter);
  const forgetrailSession = path.startsWith(".forgetrail/") && (session || /session/i.test(path.split("/").pop() || ""));
  if (!internal && !session && !forgetrailSession) return null;
  const bits = [];
  if (internal) bits.push("visibility: internal");
  if (session || forgetrailSession) bits.push("session record");
  return finding({
    file: file.path,
    lines: "1",
    severity: "info",
    title: "Internal record stays in the tree",
    evidence: bits.join(", ") || path,
    suggested_update: "Info only. These records do not fail the check. Decide whether they belong in the public tree.",
  });
}

const ALWAYS_INCLUDED = /^(?:package\.json|readme(?:\.[a-z0-9]+)?|license(?:\.[a-z0-9]+)?|licence(?:\.[a-z0-9]+)?|notice(?:\.[a-z0-9]+)?|changelog(?:\.[a-z0-9]+)?)$/i;

function npmAlwaysExcluded(rel) {
  const parts = rel.split("/");
  const base = parts[parts.length - 1] || "";
  if (parts.includes("node_modules") || parts.includes(".git")) return true;
  if (base === ".npmrc" || base === ".DS_Store" || base === "npm-debug.log" || base.endsWith(".orig")) return true;
  if (base.startsWith("._") || (base.startsWith(".") && base.endsWith(".swp"))) return true;
  return false;
}

function ignoreRules(text) {
  const rules = [];
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const neg = line.startsWith("!");
    const body = (neg ? line.slice(1) : line).replace(/^\//, "").replace(/\/$/, "");
    if (body) rules.push({ neg, body });
  }
  return rules;
}

function ignoreMatch(rel, pattern) {
  const body = pattern.replace(/\\/g, "/");
  const reBody = body
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "::DS::")
    .replace(/\*/g, "[^/]*")
    .replace(/::DS::/g, ".*");
  const re = new RegExp("^" + reBody + "(?:/.*)?$");
  if (!body.includes("/")) return rel.split("/").some((part) => new RegExp("^" + reBody + "$").test(part)) || re.test(rel);
  return re.test(rel);
}

function ignoredBy(rel, rules) {
  let skip = false;
  for (const rule of rules) {
    if (ignoreMatch(rel, rule.body)) skip = !rule.neg;
  }
  return skip;
}

function packageDir(rel) {
  const path = rel.replace(/\\/g, "/");
  if (path === "package.json") return "";
  if (!path.endsWith("/package.json")) return null;
  return path.slice(0, -"/package.json".length);
}

export function npmPackReport(files) {
  const out = [];
  const byPath = new Map(files.map((file) => [file.path, file]));
  for (const file of files) {
    const dir = packageDir(file.path);
    if (dir == null) continue;
    let json;
    try {
      json = JSON.parse(file.text);
    } catch {
      continue;
    }
    if (!json || typeof json !== "object" || Array.isArray(json)) continue;
    if (json.private === true) continue;
    if (Array.isArray(json.files)) continue;
    const prefix = dir ? dir + "/" : "";
    const ignoreFile = byPath.get(prefix + ".npmignore") || byPath.get(prefix + ".gitignore");
    const rules = ignoreRules(ignoreFile?.text || "");
    const included = [];
    for (const other of files) {
      if (prefix && !other.path.startsWith(prefix)) continue;
      if (!prefix && other.path.startsWith("node_modules/")) continue;
      const rel = prefix ? other.path.slice(prefix.length) : other.path;
      if (!rel || rel.startsWith("../")) continue;
      const base = rel.split("/").pop();
      if (npmAlwaysExcluded(rel)) continue;
      if (ALWAYS_INCLUDED.test(base)) {
        included.push(other.path);
        continue;
      }
      if (rules.length && ignoredBy(rel, rules)) continue;
      included.push(other.path);
    }
    const sample = included.slice(0, 20);
    const more = included.length > sample.length ? ` and ${included.length - sample.length} more` : "";
    out.push(finding({
      file: file.path,
      lines: "1",
      severity: "medium",
      title: "Publishable package has no files allowlist",
      evidence: `No private: true and no files allowlist. From tracked files only, npm pack would include ${included.length} paths${sample.length ? ": " + sample.join(", ") + more : ""}. npm was not run. This list is an approximation.`,
      suggested_update: "Add a files allowlist, or set private: true if this package should not be published.",
    }));
  }
  return out;
}

function originUrl(repo) {
  if (!repo) return "";
  try {
    return execFileSync("git", ["remote", "get-url", "origin"], {
      cwd: repo,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch {
    return "";
  }
}

export function scanHistoryText(repo, { placeholders = [], privateTerms = [] } = {}) {
  return new Promise((resolve) => {
    const child = spawn("git", ["-c", "core.quotepath=false", "log", "-p", "--no-color", "-U0", "--pretty=format:%x1e%H"], {
      cwd: repo,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_PAGER: "cat" },
    });
    let commit = "";
    let file = "";
    let buf = "";
    const out = [];
    const seen = new Set();
    let truncated = false;
    const take = (line) => {
      if (out.length >= 40) {
        truncated = true;
        child.kill();
        return;
      }
      if (!file || file === "/dev/null") return;
      const hits = scanVisibilityText(line, file, { placeholders, privateTerms, docs: isDocs(file) });
      for (const hit of hits) {
        const key = hit.file + "\0" + hit.evidence + "\0" + hit.title;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          ...hit,
          lines: (commit || "history").slice(0, 12),
          title: hit.title + " in git history",
          evidence: `${hit.evidence} (commit ${commit || "unknown"})`,
          suggested_update: HISTORY_NOTE,
          history: true,
        });
        if (out.length >= 40) {
          truncated = true;
          return;
        }
      }
    };
    const feed = (chunk) => {
      buf += chunk;
      const lines = buf.split(/\n/);
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (truncated) return;
        if (line.startsWith("\x1e")) {
          commit = line.slice(1).trim();
          file = "";
          continue;
        }
        if (line.startsWith("diff --git ")) {
          const found = line.match(/ b\/(.+)$/);
          file = found ? found[1].replace(/^"(.*)"$/, "$1") : "";
          continue;
        }
        if (line.startsWith("+++ ") || line.startsWith("--- ") || line.startsWith("@@")) continue;
        if (line.startsWith("+")) take(line.slice(1));
      }
    };
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", feed);
    child.on("error", () => resolve({ findings: out, error: "git log failed", truncated }));
    child.on("close", (code) => {
      if (buf && !truncated) feed(buf + "\n");
      if (truncated) {
        out.push(finding({
          file: "(git history)",
          lines: "1",
          severity: "info",
          title: "History scan stopped at 40 matches",
          evidence: "More revisions were not read.",
          suggested_update: HISTORY_NOTE,
          history: true,
        }));
      }
      resolve({ findings: out, error: code && !out.length ? "git log exited " + code : null, truncated });
    });
    child.stderr.on("data", () => {});
  });
}

/**
 * @param {object} opts
 * @param {Array<{ path: string, text: string }>} opts.files
 * @param {object} [opts.config]
 * @param {boolean} [opts.network]
 * @param {((url: string, init?: object) => Promise<{ status: number }>) | null} [opts.fetchImpl]
 * @param {string | null} [opts.repo]
 * @param {boolean} [opts.history]
 * @param {string[]} [opts.pinned]
 * @param {string} [opts.origin]
 * @returns {Promise<{ findings: Array<{ title: string, evidence: string, file: string, lines: string, severity: string, suggested_update?: string, history?: boolean, check: string }>, block: { checked: boolean, secrets: string, counts: { high: number, medium: number, low: number, info: number }, unverified_repos: string[] } }>}
 */
export async function runPublicReadiness({
  files,
  config = {},
  network = false,
  fetchImpl = null,
  repo = null,
  history = false,
  pinned = [],
  origin = undefined,
}) {
  const settings = parsePublicReadinessConfig(config);
  const placeholders = settings.placeholders;
  const privateTerms = settings.privateTerms;
  const pinnedSet = new Set(pinned);
  const findings = [];
  const textFiles = files.filter((file) => isTextFile(file) && !pinnedSet.has(file.path));

  for (const file of textFiles) {
    findings.push(...scanVisibilityText(file.text, file.path, {
      placeholders,
      privateTerms,
      docs: isDocs(file.path),
    }).map((item) => ({ ...item, file: file.path })));
    const record = internalRecord(file);
    if (record) findings.push(record);
  }
  findings.push(...npmPackReport(textFiles));

  const remote = origin === undefined ? originUrl(repo) : origin;
  const identity = repoIdentity(files, remote);
  const selfKeys = new Set(identity.self.map((item) => item.key));
  const owner = identity.owner ? identity.owner.toLowerCase() : null;
  const pending = [];
  for (const file of textFiles) {
    const seenUrl = new Set();
    for (const link of collectGithubLinks(file.text)) {
      if (!owner || link.owner.toLowerCase() !== owner) continue;
      if (selfKeys.has(link.key) || seenUrl.has(link.url)) continue;
      seenUrl.add(link.url);
      pending.push({ file: file.path, lines: lineOf(file.text, link.index), ...link });
    }
  }
  const unique = [];
  const seenRepo = new Set();
  for (const link of pending) {
    if (seenRepo.has(link.key)) continue;
    seenRepo.add(link.key);
    unique.push(link);
  }
  const status = new Map();
  const checked = unique.slice(0, 30);
  if (network && fetchImpl) {
    for (const link of checked) {
      status.set(link.key, await githubVisibility(link.owner, link.repo, fetchImpl));
    }
  }
  const unverified = [];
  for (const link of pending) {
    const state = network && fetchImpl ? status.get(link.key) || (checked.some((item) => item.key === link.key) ? "unverified" : "unverified") : "unverified";
    if (!network || !fetchImpl) {
      unverified.push(link.owner + "/" + link.repo);
      findings.push(finding({
        file: link.file,
        lines: link.lines,
        severity: "info",
        title: "Same-org GitHub link is unverified",
        evidence: `unverified: ${link.url}. Pass --network to check. A 404 means the repository is private or missing. Public sites that are not GitHub repositories are not checked here.`,
        suggested_update: "Run again with --network if you need to know whether that GitHub repository is public. This info finding does not fail --fail-on.",
        visibility_status: "unverified",
      }));
      continue;
    }
    if (!status.has(link.key)) {
      unverified.push(link.owner + "/" + link.repo);
      findings.push(finding({
        file: link.file,
        lines: link.lines,
        severity: "info",
        title: "Same-org GitHub link was past the check cap",
        evidence: link.url,
        suggested_update: "Check this repository manually. The unauthenticated lookup stopped after 30 repositories.",
        visibility_status: "unverified",
      }));
      continue;
    }
    if (status.get(link.key) === "public") continue;
    if (status.get(link.key) === "not-public") {
      findings.push(finding({
        file: link.file,
        lines: link.lines,
        severity: "medium",
        title: "Same-org GitHub repository is not public",
        evidence: `${link.url} returned 404. For an unauthenticated request, that means the repository is private or missing.`,
        suggested_update: "Remove the link, or make that repository public, before this one is public.",
        visibility_status: "not-public",
      }));
      continue;
    }
    unverified.push(link.owner + "/" + link.repo);
    findings.push(finding({
      file: link.file,
      lines: link.lines,
      severity: "info",
      title: "Same-org GitHub link is unverified",
      evidence: `unverified: ${link.url}. GitHub did not return a clear public or 404 response.`,
      suggested_update: "Check the repository in a browser. A 404 means it is private or missing. This info finding does not fail --fail-on.",
      visibility_status: "unverified",
    }));
  }

  let historyError = null;
  if (history && repo) {
    const scanned = await scanHistoryText(repo, { placeholders, privateTerms });
    historyError = scanned.error;
    findings.push(...scanned.findings);
  }

  const counts = { high: 0, medium: 0, low: 0, info: 0 };
  for (const item of findings) {
    if (counts[item.severity] != null) counts[item.severity] += 1;
  }
  return {
    findings,
    block: {
      checked: true,
      reason: null,
      network: Boolean(network && fetchImpl),
      history: Boolean(history),
      history_error: historyError,
      owner: identity.owner,
      secrets: SECRETS_NOTE,
      history_note: history ? HISTORY_NOTE : null,
      counts,
      unverified_repos: [...new Set(unverified)],
    },
  };
}

export function uncheckedPublicReadiness() {
  return {
    checked: false,
    reason: "not requested (pass --going-public or set public_readiness)",
    network: false,
    history: false,
    secrets: SECRETS_NOTE,
    counts: { high: 0, medium: 0, low: 0, info: 0 },
    unverified_repos: [],
  };
}
