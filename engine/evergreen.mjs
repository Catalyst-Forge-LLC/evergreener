#!/usr/bin/env node
// Read-only freshness scan. Never writes inside the target repo.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { advisoryClause, applyBaseline, emptyAdvisories, meetsAdvisory, scanAdvisories } from "./advisories.mjs";
import {
  ADVISORY_NOTICE,
  CHECKS,
  JUDGMENT_IDS,
  LEVEL_NAMES,
  NO_MODEL_WARNING,
  PASSES,
  architectureIds,
  buildLabel,
  checkById,
  countsFreshness,
  engineVersion,
  judgmentIdsFor,
  onlyCheckBlock,
  parseDuration,
  parseLevel,
  parsePasses,
  passStatusMap,
  resultLine,
  selectChecks,
  stageFlags,
} from "./catalog.mjs";
import { passFor } from "./classify.mjs";
import { runDepChecks, runDepNetwork } from "./deps.mjs";
import { buildRepoFacts } from "./facts.mjs";
import { refreshEolTables, runMechanical, runNetworkChecks } from "./mechanical.mjs";
import { discoverModels, modelRejectsTools, resolveHost, selectToolModel } from "./ollanet-bridge.mjs";
import { resolveCacheDir } from "./osv.mjs";
import {
  JailError,
  assertOutside,
  commitDates,
  gitBlame,
  gitLog,
  ignoreChecker,
  isInside,
  isFixturePath,
  isSecretPath,
  listTracked,
  listUntrackedLockfiles,
  readTracked,
  resolveRepo,
  searchRepo,
} from "./repo-tools.mjs";
import { selectForModel } from "./triage.mjs";
import { runPublicReadiness, parsePublicReadinessConfig, uncheckedPublicReadiness, SECRETS_NOTE } from "./public-readiness.mjs";
import { runXFacts } from "./xfacts.mjs";

const SEVERITIES = new Set(["high", "medium", "low"]);
const ADVISORY_SEVERITIES = new Set(["low", "moderate", "high", "critical"]);
const FENCE = "```";

function usage(message) {
  if (message) console.error("error: " + message);
  console.error(
    "usage: evergreen <repo> [--level <1-4|name>] [--pass <list>] [--endpoint <url>] [--host <target>] [--model <name>] [--only-check <id>] [--network] [--going-public] [--history] [--include-fixtures] [--since <ref|date>] [--untouched-for <N>d] [--out <dir>] [--resume] [--limit <N>] [--min-confidence 0.65] [--verify|--no-verify] [--double-check|--no-double-check] [--fail-on high|medium|low] [--fail-on-advisory low|moderate|high|critical] [--baseline <dir>] [--no-cache] [--cache-ttl <duration>] [--timeout <ms>] [--max-tokens <N>] [--tool-rounds <N>] [--dry-run]",
  );
  process.exit(2);
}

function parseArgs(argv) {
  const opts = {
    repoDir: null,
    endpoint: null,
    host: null,
    model: null,
    level: null,
    passes: null,
    only: [],
    network: false,
    goingPublic: false,
    history: false,
    includeFixtures: false,
    since: null,
    untouchedFor: null,
    out: null,
    resume: false,
    limit: Infinity,
    minConfidence: 0.65,
    verify: true,
    doubleCheck: false,
    noDoubleCheck: false,
    failOn: null,
    failOnAdvisory: null,
    baseline: null,
    noCache: false,
    cacheTtl: null,
    dryRun: false,
    timeoutMs: 120000,
    maxTokens: 2048,
    toolRounds: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) usage(arg + " needs a value");
      return argv[++i];
    };
    switch (arg) {
      case "--endpoint": opts.endpoint = next(); break;
      case "--host": opts.host = next(); break;
      case "--model": opts.model = next(); break;
      case "--level": opts.level = next(); break;
      case "--pass": opts.passes = next(); break;
      case "--only-check": opts.only.push(next()); break;
      case "--network": opts.network = true; break;
      case "--going-public": opts.goingPublic = true; break;
      case "--history": opts.history = true; break;
      case "--include-fixtures": opts.includeFixtures = true; break;
      case "--since": opts.since = next(); break;
      case "--untouched-for": opts.untouchedFor = next(); break;
      case "--out": opts.out = next(); break;
      case "--resume": opts.resume = true; break;
      case "--limit": opts.limit = Number(next()); break;
      case "--min-confidence": opts.minConfidence = Number(next()); break;
      case "--verify": opts.verify = true; break;
      case "--no-verify": opts.verify = false; break;
      case "--double-check": opts.doubleCheck = true; break;
      case "--no-double-check": opts.noDoubleCheck = true; break;
      case "--fail-on": opts.failOn = next(); break;
      case "--fail-on-advisory": opts.failOnAdvisory = next(); break;
      case "--baseline": opts.baseline = next(); break;
      case "--no-cache": opts.noCache = true; break;
      case "--cache-ttl": opts.cacheTtl = next(); break;
      case "--dry-run": opts.dryRun = true; break;
      case "--timeout": opts.timeoutMs = Number(next()); break;
      case "--max-tokens": opts.maxTokens = Number(next()); break;
      case "--tool-rounds": opts.toolRounds = Number(next()); break;
      case "-h":
      case "--help":
        usage();
        break;
      default:
        if (arg.startsWith("--")) usage("unknown option " + arg);
        if (opts.repoDir) usage("unexpected argument " + arg);
        opts.repoDir = arg;
    }
  }
  if (!opts.repoDir) usage("missing <repo>");
  if (opts.level != null) {
    const level = parseLevel(opts.level);
    if (!level) usage("--level must be 1-4 or offline, targeted, audit, architecture");
    opts.level = level;
  }
  if (opts.passes != null) {
    try {
      opts.passes = parsePasses(opts.passes);
    } catch (err) {
      usage(err.message);
    }
  }
  if (opts.doubleCheck && opts.noDoubleCheck) usage("pass only one of --double-check and --no-double-check");
  if (!(opts.limit > 0)) usage("--limit must be > 0");
  if (!(opts.minConfidence >= 0 && opts.minConfidence <= 1)) usage("--min-confidence must be between 0 and 1");
  if (opts.failOn && !SEVERITIES.has(opts.failOn)) usage("--fail-on must be high, medium, or low");
  if (opts.failOnAdvisory && !ADVISORY_SEVERITIES.has(opts.failOnAdvisory)) usage("--fail-on-advisory must be low, moderate, high, or critical");
  if (opts.failOnAdvisory && !opts.network) usage("--fail-on-advisory needs --network");
  if (opts.untouchedFor && !/^\d+d$/.test(opts.untouchedFor)) usage("--untouched-for must look like 180d");
  if (opts.cacheTtl != null && parseDuration(opts.cacheTtl) == null) usage("--cache-ttl must look like 6h, 24h, or 7d");
  if (opts.toolRounds != null && !(opts.toolRounds >= 1)) usage("--tool-rounds must be >= 1");
  if (opts.endpoint) opts.endpoint = opts.endpoint.replace(/\/+$/, "");
  return opts;
}

function matchGlob(rel, pattern) {
  const body = pattern.replace(/\\/g, "/").replace(/^\//, "");
  const escaped = body
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "::DS::")
    .replace(/\*/g, "[^/]*")
    .replace(/::DS::/g, ".*");
  return new RegExp("^" + escaped + "$").test(rel);
}

function readConfig(repo) {
  const abs = path.join(repo, "evergreener.config.json");
  if (!fs.existsSync(abs)) return {};
  const real = fs.realpathSync(abs);
  if (!isInside(real, repo)) throw new JailError("config escapes the repo");
  const parsed = JSON.parse(fs.readFileSync(real, "utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new JailError("evergreener.config.json must be an object");
  return parsed;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function stripFences(raw) {
  let text = String(raw ?? "").trim();
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (text.startsWith(FENCE)) {
    text = text.slice(FENCE.length).replace(/^[a-zA-Z]*[ \t]*\r?\n/, "");
    const end = text.lastIndexOf(FENCE);
    if (end >= 0) text = text.slice(0, end);
    text = text.trim();
  }
  return text;
}

export function extractJson(raw) {
  const text = stripFences(raw);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    /* prose may wrap a JSON object */
  }
  const fence = text.match(/```(?:json)?[ \t]*\r?\n?([\s\S]*?)```/i);
  if (fence) {
    try {
      return JSON.parse(fence[1].trim());
    } catch {
      /* fall through to the first object */
    }
  }
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export function parseStage1(raw, allowed = null) {
  const obj = extractJson(raw);
  if (!obj) throw new Error("stage 1 did not return JSON");
  if (!obj || typeof obj !== "object" || !Array.isArray(obj.findings)) {
    throw new Error("stage 1 JSON must be {\"findings\":[]}");
  }
  const ids = allowed instanceof Set ? allowed : allowed ? new Set(allowed) : JUDGMENT_IDS;
  const findings = [];
  for (const item of obj.findings) {
    if (!item || typeof item !== "object") continue;
    if (!ids.has(item.check)) continue;
    if (!SEVERITIES.has(item.severity)) continue;
    if (typeof item.title !== "string" || !item.title.trim()) continue;
    if (typeof item.evidence !== "string" || !item.evidence.trim()) continue;
    const confidence = Number(item.confidence);
    const file = typeof item.file === "string" ? item.file.replace(/\\/g, "/").replace(/^\.\//, "") : null;
    findings.push({
      lane: "judgment",
      check: item.check,
      severity: item.severity,
      lines: String(item.lines ?? "1"),
      title: item.title.trim().slice(0, 200),
      evidence: item.evidence.trim().slice(0, 1000),
      suggested_update: typeof item.suggested_update === "string" ? item.suggested_update.trim().slice(0, 1000) : "",
      confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0.5,
      surface: checkById(item.check)?.pass || checkById(item.check)?.passes?.[0] || null,
      file,
    });
  }
  return findings;
}

export function chatCompletionsUrl(endpoint, backend) {
  const base = String(endpoint).replace(/\/+$/, "");
  if (backend === "openai" || /\/v1$/i.test(base)) return base + "/chat/completions";
  return base + "/v1/chat/completions";
}

function messageText(message) {
  const content = message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((part) => (typeof part === "string" ? part : part?.text || "")).join("\n");
  return "";
}

function numberLines(text) {
  const lines = String(text ?? "").replace(/\r\n/g, "\n").split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  const width = String(Math.max(lines.length, 1)).length;
  return lines.map((line, i) => String(i + 1).padStart(width, " ") + ": " + line).join("\n");
}

export function stage1System(ids) {
  const lines = [
    "You judge whether ONE numbered file is stale. The repo-facts block is ground truth. Do not invent dates or versions.",
    "Respond with STRICT JSON only. Shape:",
    `{"findings":[{"check":"${ids.join("|")}","severity":"high|medium|low","lines":"12","title":"...","evidence":"quote the stale text","suggested_update":"what to refresh","confidence":0.8}]}`,
    "Return {\"findings\":[]} when the file is current. Drop style nits. Use only the check ids listed above.",
  ];
  if (ids.includes("xfacts-prose")) {
    lines.push("xfacts-prose: judge only whether the APP_FACTS.md prose (summary or purpose in the markdown body) still matches the README and the repo-facts block. Do not flag a body that merely restates its frontmatter. Do not recompute inputs_fingerprint.");
  }
  return lines.join("\n");
}

const STAGE3_SYSTEM = [
  "You look across one repository for outdated approaches and aging data models. The repo-facts block is ground truth.",
  "outdated-approach: hand-rolled code the runtime or framework now ships, legacy framework patterns mixed into a newer codebase, workarounds for upstream bugs that were fixed.",
  "aging-data-model: schemas, migrations, models, and serialization formats that predate the current ORM, framework, or runtime conventions.",
  "Respond with STRICT JSON only.",
  '{"findings":[{"check":"outdated-approach|aging-data-model","severity":"high|medium|low","file":"path","lines":"1","title":"...","evidence":"what is stale and which files show it","suggested_update":"...","confidence":0.8}]}',
  "Return {\"findings\":[]} when nothing structural is stale. Every finding needs a file from the index.",
].join("\n");

const TOOLS = [
  { type: "function", function: { name: "read_file", description: "Read a tracked file", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } } },
  { type: "function", function: { name: "search_repo", description: "Search tracked file text", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } } },
  { type: "function", function: { name: "git_log", description: "Recent commits for a path", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } } },
  { type: "function", function: { name: "git_blame", description: "Blame one line", parameters: { type: "object", properties: { path: { type: "string" }, line: { type: "number" } }, required: ["path", "line"] } } },
];

function runTool(repo, tracked, call) {
  let args = {};
  try {
    args = JSON.parse(call.function?.arguments || "{}");
  } catch {
    return "invalid tool arguments";
  }
  try {
    if (call.function?.name === "read_file") return readTracked(repo, args.path, tracked).text.slice(0, 12000);
    if (call.function?.name === "search_repo") return JSON.stringify(searchRepo(repo, args.query, tracked));
    if (call.function?.name === "git_log") return gitLog(repo, args.path) || "(no commits)";
    if (call.function?.name === "git_blame") return gitBlame(repo, args.path, args.line) || "(no blame)";
    return "unknown tool";
  } catch (err) {
    return err instanceof Error ? err.message : "tool failed";
  }
}

const FILE_CHAR_BUDGET = 12000;
const SKEPTIC_SYSTEM = [
  "You are a skeptic. Confirm a staleness finding only after a tool result supports it.",
  "Call read_file, search_repo, git_log, or git_blame, then stop.",
  "When you have the evidence, do not call any more tools. Reply with one JSON object and no other text:",
  '{"verdict":"confirmed|uncertain|rejected","severity":"high|medium|low","reason":"...","trigger":"the concrete evidence"}',
  "confirmed means the quote is still in the file and is stale. rejected means it is missing or not stale. uncertain means you cannot tell.",
].join("\n");
const VERDICT_REPAIR = "Repair. Reply with one JSON object only: {\"verdict\":\"confirmed|uncertain|rejected\",\"severity\":\"high|medium|low\",\"reason\":\"...\",\"trigger\":\"the concrete evidence\"}. No prose.";

function contentString(content) {
  if (typeof content === "string") return content;
  if (content == null) return "";
  if (Array.isArray(content)) return content.map((part) => (typeof part === "string" ? part : part?.text || "")).join("\n");
  return String(content);
}

function normalizeMessages(messages) {
  return messages.map((message) => {
    const next = { role: message.role, content: contentString(message.content) };
    if (message.name) next.name = message.name;
    if (message.tool_call_id) next.tool_call_id = String(message.tool_call_id);
    if (Array.isArray(message.tool_calls)) next.tool_calls = message.tool_calls;
    return next;
  });
}

function chunkText(text, budget) {
  const body = String(text ?? "");
  if (body.length <= budget) return [body];
  const lines = body.split("\n");
  const chunks = [];
  let buf = [];
  let size = 0;
  for (const line of lines) {
    const extra = line.length + 1;
    if (size + extra > budget && buf.length) {
      chunks.push(buf.join("\n"));
      buf = [];
      size = 0;
    }
    buf.push(line);
    size += extra;
  }
  if (buf.length) chunks.push(buf.join("\n"));
  return chunks;
}

function responseFormatRejected(status, text) {
  return status === 400 && /response_format|json_object|unsupported/i.test(text);
}

async function postChat(url, body, timeoutMs) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  return { res, text };
}

async function complete(opts, messages, tools) {
  const url = chatCompletionsUrl(opts.endpoint, opts.backend);
  const body = {
    model: opts.model,
    messages: normalizeMessages(messages),
    temperature: 0,
    max_tokens: opts.maxTokens,
  };
  const withTools = Array.isArray(tools) && tools.length > 0;
  if (withTools) body.tools = tools;
  else if (opts.jsonObject !== false) body.response_format = { type: "json_object" };
  let { res, text } = await postChat(url, body, opts.timeoutMs);
  if (!res.ok && body.response_format && responseFormatRejected(res.status, text)) {
    opts.jsonObject = false;
    delete body.response_format;
    ({ res, text } = await postChat(url, body, opts.timeoutMs));
  }
  if (!res.ok) throw new Error("endpoint " + res.status + ": " + text.slice(0, 300));
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("endpoint returned non-JSON: " + text.slice(0, 200));
  }
}

function messageOf(payload) {
  return payload?.choices?.[0]?.message ?? null;
}

function emptyMessage(message) {
  if (!message) return true;
  return !messageText(message).trim() && !(message.tool_calls || []).length;
}

function parseVerdict(raw, toolCalls) {
  const parsed = extractJson(raw);
  if (!parsed || typeof parsed !== "object") return null;
  const verdict = ["confirmed", "uncertain", "rejected"].includes(parsed.verdict) ? parsed.verdict : "uncertain";
  const confirmed = verdict === "confirmed" && toolCalls > 0 ? "confirmed" : verdict === "confirmed" ? "uncertain" : verdict;
  return {
    verdict: confirmed,
    reason: String(parsed.reason ?? "").slice(0, 1000),
    trigger: String(parsed.trigger ?? parsed.reason ?? "").slice(0, 500),
    verified_severity: SEVERITIES.has(parsed.severity) ? parsed.severity : null,
    tool_calls: toolCalls,
    downgraded_because: verdict === "confirmed" && toolCalls === 0 ? "confirmation without a tool call" : undefined,
  };
}

async function repairVerdict(opts, raw, toolCalls) {
  const parsed = parseVerdict(raw, toolCalls);
  if (parsed) return parsed;
  const repair = await complete(opts, [
    { role: "system", content: VERDICT_REPAIR },
    { role: "user", content: "The previous reply was not JSON:\n" + String(raw ?? "").slice(0, 2000) },
  ]);
  const again = parseVerdict(messageText(messageOf(repair)), toolCalls);
  if (again) return again;
  return {
    verdict: "uncertain",
    reason: "parse error: model reply was not JSON",
    trigger: "",
    verified_severity: null,
    tool_calls: toolCalls,
    parse_error: true,
  };
}

async function applySecondOpinion(opts, candidate, verdict) {
  const ask = async (messages) => complete(opts, messages);
  let response = await ask([
    { role: "system", content: "Second opinion. Reject the finding unless the evidence quote is still in the file and is actually stale. JSON only: {\"verdict\":\"confirmed|rejected\",\"reason\":\"...\"}." },
    { role: "user", content: JSON.stringify({ candidate, first: verdict }) },
  ]);
  let review = extractJson(messageText(messageOf(response)));
  if (!review) {
    response = await ask([
      { role: "system", content: "Repair. Reply with one JSON object only: {\"verdict\":\"confirmed|rejected\",\"reason\":\"...\"}. No prose." },
      { role: "user", content: "The previous reply was not JSON:\n" + messageText(messageOf(response)).slice(0, 2000) },
    ]);
    review = extractJson(messageText(messageOf(response)));
  }
  if (!review || typeof review !== "object") {
    return {
      ...verdict,
      verdict: "uncertain",
      parse_error: true,
      downgraded_from: verdict.verdict,
      downgraded_because: "parse error: second opinion was not JSON",
      second_opinion: { verdict: "uncertain", reason: "parse error: second opinion was not JSON", trigger: "", tool_calls: 0, parse_error: true },
    };
  }
  if (review.verdict === "rejected") {
    return {
      ...verdict,
      verdict: "rejected",
      downgraded_from: "confirmed",
      downgraded_because: String(review.reason ?? "second opinion rejected it"),
      second_opinion: { verdict: "rejected", reason: String(review.reason ?? ""), trigger: "", tool_calls: 0 },
    };
  }
  return verdict;
}

function noMessageReason(fileLabel, sentChars, retriedChars) {
  return `endpoint returned no message for ${fileLabel} (${sentChars} characters). Retried with the first ${retriedChars} characters and still got no message.`;
}

async function verifyOne(opts, repo, tracked, candidate, numbered) {
  const rounds = opts.toolRounds >= 1 ? opts.toolRounds : 8;
  const fileLabel = candidate?.file || "the file";
  let shown = numbered;
  const messages = [
    { role: "system", content: SKEPTIC_SYSTEM },
    { role: "user", content: "Candidate:\n" + JSON.stringify(candidate) + "\n\nNumbered file:\n" + shown },
  ];
  let toolCalls = 0;
  for (let round = 0; round < rounds; round++) {
    const last = round === rounds - 1;
    const sent = last
      ? [...messages, { role: "user", content: "Final answer only. Reply with one JSON object and do not call tools." }]
      : messages;
    let response = await complete(opts, sent, last ? null : TOOLS);
    let message = messageOf(response);
    if (emptyMessage(message)) {
      const smaller = shown.slice(0, Math.max(1500, Math.floor(shown.length / 2)));
      const retryMessages = [
        messages[0],
        { role: "user", content: "Candidate:\n" + JSON.stringify(candidate) + "\n\nNumbered file:\n" + smaller },
        ...messages.slice(2),
      ];
      const retrySent = last
        ? [...retryMessages, { role: "user", content: "Final answer only. Reply with one JSON object and do not call tools." }]
        : retryMessages;
      response = await complete(opts, retrySent, last ? null : TOOLS);
      message = messageOf(response);
      if (emptyMessage(message)) {
        return {
          verdict: "uncertain",
          reason: noMessageReason(fileLabel, shown.length, smaller.length),
          trigger: "",
          verified_severity: null,
          tool_calls: toolCalls,
        };
      }
      shown = smaller;
      messages.splice(1, 1, retryMessages[1]);
    }
    const calls = last ? [] : (message.tool_calls ?? []);
    if (!calls.length) {
      const verdict = await repairVerdict(opts, messageText(message), toolCalls);
      if (opts.doubleCheck && verdict.verdict === "confirmed") return applySecondOpinion(opts, candidate, verdict);
      return verdict;
    }
    messages.push(normalizeMessages([message])[0]);
    for (const call of calls) {
      toolCalls += 1;
      const id = call.id || `call-${toolCalls}`;
      messages.push({
        role: "tool",
        tool_call_id: id,
        name: call.function?.name || "tool",
        content: String(runTool(repo, tracked, call)),
      });
    }
  }
  return { verdict: "uncertain", reason: `stopped after ${rounds} tool rounds`, trigger: "", verified_severity: null, tool_calls: toolCalls };
}

function resultName(rel) {
  return rel.replace(/[\\/]/g, "__") + ".json";
}

function loadPrior(outDir, rel) {
  return readJson(path.join(outDir, "files", resultName(rel)));
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

function rank(severity) {
  if (severity === "high") return 3;
  if (severity === "medium") return 2;
  if (severity === "low") return 1;
  return 0;
}

function meetsFail(findings, floor) {
  return findings.some((finding) => {
    if (finding.lane === "advisory") return false;
    if (finding.severity === "info") return false;
    const confirmed = finding.lane !== "judgment" || finding.verification?.verdict === "confirmed";
    if (!confirmed) return false;
    const severity = finding.verification?.verified_severity || finding.severity;
    return rank(severity) >= rank(floor);
  });
}

function resumeCovers(prior, file, level, passes) {
  if (!prior || prior.status !== "ok" || prior.sha1 !== file.sha1) return false;
  if (!(Number(prior.level) >= level)) return false;
  const stored = new Set(prior.passes || []);
  return passes.every((pass) => stored.has(pass));
}

function ollanetOptions(config) {
  const override = process.env.EVERGREEN_OLLANET || config?.ollanet?.path || "";
  return override ? { path: override } : {};
}

function preferList(config) {
  const raw = config?.model?.prefer;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item) => typeof item === "string" && item.trim());
}

async function probeTools(choice, timeoutMs) {
  const url = chatCompletionsUrl(choice.endpoint, choice.backend);
  const body = {
    model: choice.model,
    messages: [{ role: "user", content: "Reply with ok." }],
    temperature: 0,
    max_tokens: 1,
    tools: [{ type: "function", function: { name: "noop", description: "No-op", parameters: { type: "object", properties: {} } } }],
  };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs || 120000),
    });
    const text = await res.text();
    if (modelRejectsTools(res.status, text)) return false;
    if (!res.ok && res.status >= 500) return false;
    return true;
  } catch {
    return false;
  }
}

function probeFor(opts) {
  if (opts.model) return null;
  return async (choice) => {
    const ok = await probeTools(choice, opts.timeoutMs);
    if (!ok) console.error("warning: " + choice.model + " does not support tool calls; trying another model.");
    return ok;
  };
}

async function resolveModel(opts, config) {
  const discovery = ollanetOptions(config);
  const prefer = preferList(config);
  const configuredHost = opts.host || config.model?.host || null;
  const probe = probeFor(opts);
  if (opts.endpoint && opts.model) return { endpoint: opts.endpoint, model: opts.model, backend: /\/v1$/i.test(opts.endpoint) ? "openai" : "ollama" };
  const found = await discoverModels(discovery);
  const servers = found.servers || [];
  if (opts.endpoint && !opts.model) {
    const endpoint = opts.endpoint.replace(/\/+$/, "");
    const match = servers.find((server) => String(server.endpoint || "").replace(/\/+$/, "") === endpoint);
    const choice = await selectToolModel(match ? [match] : [], { prefer, configuredHost }, probe);
    if (choice) return { ...choice, endpoint: opts.endpoint, backend: /\/v1$/i.test(opts.endpoint) ? "openai" : choice.backend };
  }
  if (configuredHost && !opts.endpoint) {
    try {
      const host = await resolveHost(configuredHost, discovery);
      const onHost = servers.filter((server) => server.endpoint === host.endpoint || hostMatchesName(server, host.name));
      const pool = onHost.length ? onHost : [{ endpoint: host.endpoint, backend: host.backend, hostname: host.name, self: false, source: "config", models: [] }];
      const choice = await selectToolModel(pool, { prefer, configuredHost, explicit: opts.model || null }, probe);
      if (choice) return { ...choice, endpoint: host.endpoint, backend: host.backend };
      const named = opts.model || config.model?.name;
      if (named) return { endpoint: host.endpoint, model: named, backend: host.backend };
    } catch (err) {
      if (opts.host) throw err;
    }
  }
  const choice = await selectToolModel(servers, { prefer, configuredHost, explicit: opts.model || null }, probe);
  if (choice) return choice;
  const named = opts.model || config.model?.name;
  const hostServer = servers.find((server) => server.models?.length) || servers[0];
  if (named && hostServer?.endpoint) {
    return { endpoint: hostServer.endpoint, model: named, backend: hostServer.backend === "openai" ? "openai" : "ollama" };
  }
  return null;
}

function hostMatchesName(server, name) {
  const token = String(name || "").toLowerCase();
  if (!token) return false;
  return [server.hostname, server.dnsName, server.name].some((item) => String(item || "").toLowerCase() === token);
}

async function findingsFromModel(opts, system, userContent, allowed, label) {
  const notes = [];
  let response = await complete(opts, [
    { role: "system", content: system },
    { role: "user", content: userContent },
  ]);
  if (emptyMessage(messageOf(response))) {
    const smaller = userContent.slice(0, Math.max(1500, Math.floor(userContent.length / 2)));
    response = await complete(opts, [
      { role: "system", content: system },
      { role: "user", content: smaller },
    ]);
    if (emptyMessage(messageOf(response))) {
      notes.push(noMessageReason(label, userContent.length, smaller.length));
      return { findings: [], notes, parseError: false };
    }
    notes.push(`endpoint returned no message for ${label} (${userContent.length} characters). Retried with the first ${smaller.length} characters.`);
  }
  const text = messageText(messageOf(response));
  try {
    return { findings: parseStage1(text, allowed), notes, parseError: false };
  } catch {
    const repair = await complete(opts, [
      { role: "system", content: "Repair. Reply with one JSON object only, shaped {\"findings\":[]}. No prose." },
      { role: "user", content: "The previous reply was not JSON:\n" + text.slice(0, 2000) },
    ]);
    try {
      return { findings: parseStage1(messageText(messageOf(repair)), allowed), notes, parseError: false };
    } catch {
      notes.push(`parse error: model reply for ${label} was not JSON`);
      return { findings: [], notes, parseError: true };
    }
  }
}

function loadBaseline(target) {
  if (!target) return null;
  const abs = path.resolve(target);
  if (!fs.existsSync(abs)) {
    console.error("error: baseline does not exist: " + abs);
    process.exit(2);
  }
  const stat = fs.statSync(abs);
  let file = abs;
  if (stat.isDirectory()) {
    if (fs.existsSync(path.join(abs, "advisories.json"))) file = path.join(abs, "advisories.json");
    else if (fs.existsSync(path.join(abs, "summary.json"))) file = path.join(abs, "summary.json");
    else return { checked: false };
  }
  const json = readJson(file);
  if (!json) return { checked: false };
  if (json.advisories?.items) return json.advisories;
  if (Array.isArray(json.advisories) && json.advisories.every((item) => item?.key)) return { checked: true, items: json.advisories, queried_at: json.run?.generated_at || json.queried_at };
  if (Array.isArray(json.items)) return json;
  return { checked: false };
}

function annotateReachability(items, files, level) {
  if (level < 2) return;
  const blobs = files
    .filter((file) => !file.path.endsWith("package.json") && !file.path.includes("node_modules"))
    .map((file) => file.text);
  for (const item of items) {
    if (item.scope !== "runtime") {
      item.reachability = "not traced";
      continue;
    }
    const name = item.package;
    const needles = [`"${name}"`, `'${name}'`];
    item.reachability = blobs.some((text) => needles.some((needle) => text.includes(needle))) ? "imported" : "not seen in tracked source";
  }
}

function renderReport(repoName, summary, findings) {
  const lines = [`# Evergreen — ${repoName}`, "", summary.run.label, ""];
  if (summary.advisories?.checked === false) {
    lines.push(ADVISORY_NOTICE, "");
  }
  lines.push(`Generated ${summary.generated_at}.`, "");
  const section = (title, rows) => {
    lines.push(`## ${title}`, "");
    if (!rows.length) {
      lines.push("None.", "");
      return;
    }
    for (const row of rows) {
      const severity = row.advisory_severity || row.severity;
      lines.push(`- **${severity}** \`${row.file}:${row.lines}\` ${row.title}`, `  ${row.evidence}`, "");
    }
  };
  section("Mechanical", findings.filter((item) => item.lane === "mechanical" || item.lane === "network"));
  section("Confirmed judgment", findings.filter((item) => item.verification?.verdict === "confirmed"));
  section("Uncertain", findings.filter((item) => item.verification?.verdict === "uncertain"));
  section("Rejected", findings.filter((item) => item.verification?.verdict === "rejected"));
  if (summary.advisories?.checked === false) section("Advisories", []);
  else section("Advisories", findings.filter((item) => item.lane === "advisory" && item.change !== "resolved"));
  const readiness = summary.public_readiness;
  lines.push("## Public readiness", "");
  lines.push(readiness?.secrets || SECRETS_NOTE, "");
  if (!readiness?.checked) {
    lines.push(readiness?.reason || "Not checked.", "");
  } else {
    if (readiness.history_note) lines.push(readiness.history_note, "");
    const rows = findings.filter((item) => item.lane === "visibility" || item.check === "public-readiness");
    if (!rows.length) lines.push("None.", "");
    for (const row of rows) {
      lines.push(`- **${row.severity}** \`${row.file}:${row.lines}\` ${row.title}`, `  ${row.evidence}`, "");
    }
  }
  if (!findings.length) {
    lines.push("No findings from the checks that ran.", "");
    const skipped = summary.run.checks_not_run?.slice(0, 12).map((item) => `${item.id} (${item.reason})`) || [];
    if (skipped.length) lines.push("Checks that did not run: " + skipped.join("; ") + ".", "");
  }
  return lines.join("\n");
}

function fileRecord(file, findings, level, passes) {
  return {
    file: file.path,
    sha1: file.sha1,
    status: "ok",
    surface: file.pass,
    level,
    passes,
    engine_version: engineVersion(),
    findings,
  };
}

export async function main(argv = process.argv.slice(2)) {
  if (argv[0] === "models") {
    let pathOverride = process.env.EVERGREEN_OLLANET || "";
    const repoArg = argv[1];
    if (!pathOverride && repoArg && !repoArg.startsWith("-")) {
      try {
        pathOverride = readConfig(resolveRepo(repoArg))?.ollanet?.path || "";
      } catch (err) {
        console.error("error: " + (err instanceof Error ? err.message : err));
        process.exit(2);
      }
    }
    const found = await discoverModels(pathOverride ? { path: pathOverride } : {});
    const printed = {
      available: found.available,
      method: found.method,
      servers: (found.servers || []).map(({ modelInfo, ...server }) => server),
      error: found.error,
    };
    console.log(JSON.stringify(printed, null, 2));
    if (!found.available) process.exit(1);
    return;
  }
  const opts = parseArgs(argv);
  let repo;
  try {
    repo = resolveRepo(opts.repoDir);
  } catch (err) {
    console.error("error: " + (err instanceof Error ? err.message : err));
    process.exit(err instanceof JailError ? 2 : 1);
  }
  let config = {};
  try {
    config = readConfig(repo);
  } catch (err) {
    console.error("error: " + err.message);
    process.exit(2);
  }
  const stagesConfig = stageFlags(config);
  if (stagesConfig.networkFromConfig) opts.network = true;

  let requested = 2;
  let levelSource = "default";
  if (opts.level != null) {
    requested = opts.level;
    levelSource = "flag";
  } else if (config.level != null) {
    const parsed = parseLevel(config.level);
    if (!parsed) usage("config level must be 1-4 or offline, targeted, audit, architecture");
    requested = parsed;
    levelSource = "config";
  }
  let passes = opts.passes;
  if (!passes && Array.isArray(config.passes)) {
    try {
      passes = parsePasses(config.passes.join(","));
    } catch (err) {
      usage("config passes: " + err.message);
    }
  }
  if (!passes) passes = PASSES.slice();

  for (const id of opts.only) {
    const block = onlyCheckBlock(id, { level: requested, passes, network: opts.network });
    if (block) usage(block);
  }
  if (opts.failOnAdvisory && !passes.includes("deps")) usage("--fail-on-advisory needs pass deps");
  const readinessSettings = parsePublicReadinessConfig(config);
  const goingPublic = opts.goingPublic || opts.only.includes("public-readiness") || readinessSettings.enabled;
  if (opts.history && !goingPublic) usage("--history requires --going-public or public_readiness");

  const ignore = Array.isArray(config.ignore) ? config.ignore : [];
  const pinned = new Set((config.pinned ?? []).map((item) => item?.path).filter(Boolean));
  const includeFixtures = opts.includeFixtures || config.include_fixtures === true;
  let tracked = listTracked(repo).filter((rel) => !isSecretPath(rel) && !ignore.some((pattern) => matchGlob(rel, pattern)));
  if (opts.since) {
    try {
      const { execFileSync } = await import("node:child_process");
      const sinceArgs = /^\d{4}-\d{2}-\d{2}/.test(opts.since)
        ? ["log", "--since=" + opts.since, "--name-only", "--pretty=format:"]
        : ["diff", "--name-only", opts.since, "HEAD"];
      const changed = execFileSync("git", sinceArgs, {
        cwd: repo,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
        encoding: "utf8",
      });
      const set = new Set(changed.split(/\r?\n/).map((line) => line.trim()).filter(Boolean));
      tracked = tracked.filter((rel) => set.has(rel));
    } catch (err) {
      console.error("error: --since failed: " + (err.stderr?.toString() || err.message));
      process.exit(2);
    }
  }
  if (!includeFixtures) tracked = tracked.filter((rel) => !isFixturePath(rel));
  const files = [];
  for (const rel of tracked) {
    try {
      const read = readTracked(repo, rel, new Set(tracked));
      files.push({ ...read, pass: passFor(rel, config), surface: passFor(rel, config) });
    } catch (err) {
      if (err instanceof JailError) continue;
      throw err;
    }
  }
  const dates = commitDates(repo, files.map((file) => file.path));
  let selected = files;
  if (opts.untouchedFor) {
    const days = Number(opts.untouchedFor.slice(0, -1));
    const cutoff = Date.now() - days * 86_400_000;
    selected = selected.filter((file) => {
      const stamp = dates[file.path] ? Date.parse(dates[file.path]) : null;
      return stamp == null || stamp <= cutoff;
    });
  }
  const limited = requested === 1 && Number.isFinite(opts.limit) ? selected.slice(0, opts.limit) : selected;
  const judgmentFiles = selectForModel(limited, requested, opts.limit, { includeFixtures });

  if (opts.dryRun) {
    const passCounts = Object.fromEntries(PASSES.map((pass) => [pass, 0]));
    let bytes = 0;
    for (const file of limited) {
      passCounts[file.pass] = (passCounts[file.pass] ?? 0) + 1;
      bytes += file.bytes;
    }
    console.log(JSON.stringify({
      repo: path.basename(repo),
      level: requested,
      level_name: LEVEL_NAMES[requested],
      level_source: levelSource,
      passes,
      include_fixtures: includeFixtures,
      eligible: limited.map((file) => ({ path: file.path, surface: file.pass, bytes: file.bytes })),
      judgment: judgmentFiles.map((file) => ({ path: file.path, surface: file.pass, bytes: file.bytes })),
      surfaces: passCounts,
      bytes,
      pinned: [...pinned],
      estimated_model_calls: requested >= 2 ? judgmentFiles.length + (requested >= 4 ? 1 : 0) : 0,
      estimate: "stage 1 calls before the skeptic",
    }));
    return;
  }

  let level = requested;
  let fallback = null;
  let model = null;
  const needModel = requested >= 2 && stagesConfig.judgment;
  if (needModel) {
    try {
      model = await resolveModel(opts, config);
    } catch (err) {
      console.error("error: " + (err instanceof Error ? err.message : err));
      process.exit(1);
    }
    if (!model?.endpoint || !model.model) {
      if (levelSource === "default") {
        level = 1;
        fallback = "no model found";
        model = null;
        console.error(NO_MODEL_WARNING);
      } else {
        console.error("error: no model found. Pass --endpoint and --model, install ollanet, or pass --level 1.");
        process.exit(1);
      }
    }
  } else if (requested >= 2 && !stagesConfig.judgment && levelSource === "default") {
    level = 1;
    fallback = "config checks.judgment is false";
    console.error("warning: config checks.judgment is false; ran Level 1 only.");
  }

  const secondOpinion = level >= 3 ? !opts.noDoubleCheck : opts.doubleCheck;
  const plan = selectChecks({
    level,
    passes,
    network: opts.network,
    only: opts.only,
    mechanical: stagesConfig.mechanical,
    judgment: stagesConfig.judgment && level >= 2,
    goingPublic,
  });
  const enabled = new Set(plan.ran);
  const passStatus = passStatusMap({ level, passes, network: opts.network });
  if (fallback === "no model found") {
    for (const pass of PASSES) {
      if (passStatus[pass] === "full" || passStatus[pass] === "partial") {
        const owned = CHECKS.filter((check) => check.lane === "judgment" && (check.passes || [check.pass]).includes(pass));
        if (owned.length && CHECKS.filter((check) => (check.passes || [check.pass]).includes(pass) && check.lane !== "judgment").every((check) => check.level > level || (check.network && !opts.network))) {
          /* leave pass status from the level that ran */
        }
      }
    }
  }

  const outDir = assertOutside(repo, opts.out || path.resolve(process.cwd(), "runs", path.basename(repo)));
  const previousSummary = readJson(path.join(outDir, "summary.json"));
  const baseline = opts.baseline ? loadBaseline(opts.baseline) : previousSummary?.advisories?.checked ? previousSummary.advisories : null;
  const now = new Date();
  const facts = buildRepoFacts({ files: limited, dates, now, level });
  let eolTables = null;
  if (opts.network && enabled.has("eol-runtime-ci")) eolTables = await refreshEolTables(globalThis.fetch);
  const mechanical = enabled.has("eol-runtime-ci") || [...enabled].some((id) => checkById(id)?.lane === "mechanical")
    ? runMechanical({ files: limited, dates, now, only: enabled, pinned: [...pinned], passes: new Set(passes), eolTables, isIgnored: ignoreChecker(repo), includeFixtures })
    : [];
  const depOffline = runDepChecks({ files: limited, enabled });
  const xfacts = runXFacts({ files: limited, dates, now, enabled, config, pinned: [...pinned] });
  const networkFindings = opts.network ? await runNetworkChecks({ files: limited, fetchImpl: globalThis.fetch, only: enabled }) : [];
  const depNetwork = opts.network ? await runDepNetwork({ files: limited, fetchImpl: globalThis.fetch, enabled, now }) : [];

  let advisories = emptyAdvisories(passes.includes("deps") ? (opts.network ? "OSV unreachable" : "--network not passed") : "pass deps not requested");
  if (enabled.has("known-advisories")) {
    const untracked = listUntrackedLockfiles(repo).filter((item) => (includeFixtures || !isFixturePath(item.path)) && !ignore.some((pattern) => matchGlob(item.path, pattern)));
    advisories = await scanAdvisories({
      files: limited,
      manifests: limited,
      untracked,
      fetchImpl: globalThis.fetch,
      cacheDir: opts.noCache ? null : resolveCacheDir({ outDir, repo, noCache: false }),
      ttlMs: (opts.cacheTtl ? parseDuration(opts.cacheTtl) : 24 * 3600) * 1000,
      noCache: opts.noCache,
      now,
      baseUrl: process.env.EVERGREEN_OSV_BASE,
    });
    annotateReachability(advisories.items || [], limited, level);
    applyBaseline(advisories, baseline && baseline.checked !== false ? baseline : null);
  } else if (passes.includes("deps") && !opts.network) {
    console.error(ADVISORY_NOTICE);
  }

  const advisoryByFile = new Map();
  for (const item of advisories.items || []) {
    if (item.change === "resolved") continue;
    const list = advisoryByFile.get(item.file) || [];
    list.push(item);
    advisoryByFile.set(item.file, list);
  }
  let publicReadiness = uncheckedPublicReadiness();
  let readinessFindings = [];
  if (plan.ran.includes("public-readiness")) {
    const scanned = await runPublicReadiness({
      files: limited,
      config,
      network: opts.network,
      fetchImpl: opts.network ? globalThis.fetch : null,
      repo,
      history: opts.history,
      pinned: [...pinned],
    });
    publicReadiness = scanned.block;
    readinessFindings = scanned.findings;
  }
  const offlineByFile = new Map();
  for (const item of [...mechanical, ...depOffline, ...xfacts, ...networkFindings, ...depNetwork, ...readinessFindings]) {
    if (item.lane !== "advisory" && passes.length && item.surface && !passes.includes(item.surface) && item.check !== "closed-todo" && item.check !== "verify-by") {
      /* by-file checks already filtered */
    }
    const list = offlineByFile.get(item.file) || [];
    list.push(item);
    offlineByFile.set(item.file, list);
  }

  let consecutive = 0;
  let aborted = false;
  const onStop = () => process.exit(130);
  process.once("SIGINT", onStop);
  const trackedSet = new Set(tracked);
  const toolRounds = opts.toolRounds ?? (Number(config.model?.tool_rounds) >= 1 ? Number(config.model.tool_rounds) : 8);
  const modelOpts = model ? { ...model, timeoutMs: opts.timeoutMs, maxTokens: opts.maxTokens, doubleCheck: secondOpinion && opts.verify, toolRounds, jsonObject: true } : null;
  const judgmentSet = new Set(judgmentFiles.map((file) => file.path));
  let rescanned = false;

  for (const file of limited) {
    const prior = opts.resume ? loadPrior(outDir, file.path) : null;
    const covered = resumeCovers(prior, file, level, passes);
    const mine = [...(offlineByFile.get(file.path) || []), ...(advisoryByFile.get(file.path) || [])];
    const visibilityNow = (offlineByFile.get(file.path) || []).filter((item) => item.check === "public-readiness");
    if (covered) {
      const kept = (prior.findings || []).filter((item) => item.lane !== "advisory" && item.check !== "known-advisories" && item.check !== "public-readiness");
      writeJson(path.join(outDir, "files", resultName(file.path)), { ...prior, level: prior.level, passes: prior.passes, findings: [...kept, ...(advisoryByFile.get(file.path) || []), ...visibilityNow] });
      continue;
    }
    rescanned = true;
    let judgment = [];
    let notes = [];
    let parseError = false;
    const ids = judgmentSet.has(file.path) ? judgmentIdsFor(file.path, file.pass, level, passes, stagesConfig.judgment) : [];
    const wanted = opts.only.length ? ids.filter((id) => opts.only.includes(id)) : ids;
    if (modelOpts && wanted.length && !pinned.has(file.path)) {
      const context = [facts, "File last commit: " + (dates[file.path] ? String(dates[file.path]).slice(0, 10) : "unknown"), "Pass: " + file.pass].join("\n");
      const system = stage1System(wanted);
      const allowed = new Set(wanted);
      try {
        const pieces = chunkText(numberLines(file.text), FILE_CHAR_BUDGET);
        for (let i = 0; i < pieces.length; i++) {
          const label = pieces.length === 1 ? file.path : `${file.path} part ${i + 1} of ${pieces.length}`;
          const result = await findingsFromModel(modelOpts, system, context + "\n\n" + pieces[i], allowed, label);
          notes.push(...result.notes);
          if (result.parseError) parseError = true;
          judgment.push(...result.findings.map((item) => {
            const meta = checkById(item.check);
            const owns = meta?.passes || (meta?.pass ? [meta.pass] : []);
            return {
              ...item,
              file: file.path,
              surface: owns.includes(file.pass) ? file.pass : meta?.pass || file.pass,
            };
          }));
        }
        consecutive = 0;
        if (opts.verify) {
          for (const candidate of judgment) {
            if (candidate.confidence < opts.minConfidence) continue;
            candidate.verification = await verifyOne(modelOpts, repo, trackedSet, candidate, numberLines(file.text).slice(0, FILE_CHAR_BUDGET));
            consecutive = 0;
          }
        }
      } catch (err) {
        consecutive += 1;
        const record = { ...fileRecord(file, mine, level, passes), status: "error", error: err instanceof Error ? err.message : String(err) };
        writeJson(path.join(outDir, "files", resultName(file.path)), record);
        console.error(record.error);
        if (consecutive >= 5) {
          aborted = true;
          break;
        }
        continue;
      }
    }
    const withoutDup = mine.filter((item) => item.check !== "public-readiness");
    const record = fileRecord(file, [...withoutDup, ...visibilityNow, ...judgment], level, passes);
    if (notes.length) record.judgment_notes = notes;
    if (parseError) {
      record.parse_error = true;
      record.status = "parse_error";
    }
    writeJson(path.join(outDir, "files", resultName(file.path)), record);
  }
  const orphanReadiness = readinessFindings.filter((item) => !limited.some((file) => file.path === item.file));
  if (orphanReadiness.length) {
    writeJson(path.join(outDir, "files", resultName("(git history)")), fileRecord({ path: "(git history)", sha1: "", pass: "governance" }, orphanReadiness, level, passes));
  }

  if (!aborted && level >= 4 && modelOpts && stagesConfig.judgment && (rescanned || !(previousSummary?.run?.level >= 4 && previousSummary?.run?.stages?.architecture))) {
    const index = judgmentFiles.map((file) => `${file.path} (${file.pass})`).slice(0, 400).join("\n");
    const priorFindings = [];
    const filesDir = path.join(outDir, "files");
    if (fs.existsSync(filesDir)) {
      for (const name of fs.readdirSync(filesDir)) {
        const record = readJson(path.join(filesDir, name));
        for (const item of record?.findings || []) {
          if (item.verification?.verdict === "confirmed" || item.lane === "mechanical") priorFindings.push({ check: item.check, file: item.file, title: item.title, evidence: item.evidence });
        }
      }
    }
    try {
      const allowed = new Set(architectureIds(level));
      const result = await findingsFromModel(
        modelOpts,
        STAGE3_SYSTEM,
        facts + "\n\nFile index:\n" + index + "\n\nFindings so far:\n" + JSON.stringify(priorFindings.slice(0, 80)),
        allowed,
        "architecture",
      );
      if (result.notes.length) console.error(result.notes.join(" "));
      const found = result.findings.filter((item) => item.file && trackedSet.has(item.file));
      if (opts.verify) {
        for (const candidate of found) {
          if (candidate.confidence < opts.minConfidence) continue;
          const target = limited.find((file) => file.path === candidate.file);
          candidate.verification = await verifyOne(modelOpts, repo, trackedSet, candidate, target ? numberLines(target.text).slice(0, 12000) : candidate.evidence);
        }
      }
      for (const item of found) {
        const recordPath = path.join(outDir, "files", resultName(item.file));
        const record = readJson(recordPath) || fileRecord(limited.find((file) => file.path === item.file) || { path: item.file, sha1: "", pass: item.surface }, [], level, passes);
        record.findings = [...(record.findings || []).filter((row) => row.check !== item.check || row.title !== item.title), item];
        record.level = Math.max(Number(record.level) || 0, level);
        writeJson(recordPath, record);
      }
    } catch (err) {
      console.error(err instanceof Error ? err.message : err);
      consecutive += 1;
      if (consecutive >= 5) aborted = true;
    }
  }

  const written = [];
  const filesDir = path.join(outDir, "files");
  let scannedOk = 0;
  let errored = 0;
  if (fs.existsSync(filesDir)) {
    for (const name of fs.readdirSync(filesDir)) {
      if (!name.endsWith(".json")) continue;
      const record = readJson(path.join(filesDir, name));
      if (!record) continue;
      if (record.status === "error") errored += 1;
      else scannedOk += 1;
      if (Array.isArray(record.findings)) written.push(...record.findings);
    }
  }
  const totals = countsFreshness(written, passStatus, opts.minConfidence);
  const examined = level >= 2 ? judgmentFiles.length : limited.length;
  const run = {
    level,
    level_requested: requested,
    level_source: levelSource,
    fallback_reason: fallback,
    level_name: LEVEL_NAMES[level],
    passes,
    pass_status: passStatus,
    network: opts.network,
    stages: {
      mechanical: plan.ran.some((id) => checkById(id)?.lane === "mechanical"),
      stage1: level >= 2 && Boolean(model),
      verify: level >= 2 && Boolean(model) && opts.verify,
      second_opinion: level >= 3 && Boolean(model) && opts.verify && secondOpinion,
      architecture: level >= 4 && Boolean(model),
    },
    model: model?.model ?? null,
    engine_version: engineVersion(),
    checks_ran: plan.ran,
    checks_not_run: plan.notRun,
    coverage: {
      files_eligible: selected.length,
      files_examined: examined,
      files_not_examined: Math.max(0, selected.length - examined),
    },
    label: "",
  };
  const clause = opts.network && advisories.checked !== false ? advisoryClause(advisories) : "";
  run.label = buildLabel({
    level,
    requested,
    fallback,
    network: opts.network,
    passes,
    passStatus,
    advisoryClause: clause,
  });
  const summary = {
    repo: path.basename(repo),
    repoRoot: repo,
    generated_at: now.toISOString(),
    model: model?.model ?? null,
    eligible: selected.length,
    scanned_ok: scannedOk,
    errored,
    pending: aborted ? Math.max(0, limited.length - scannedOk - errored) : 0,
    mechanical: totals.mechanical,
    confirmed: totals.confirmed,
    uncertain: totals.uncertain,
    rejected: totals.rejected,
    unverified: totals.unverified,
    surfaces: totals.scores,
    run,
    advisories,
    public_readiness: publicReadiness,
  };
  writeJson(path.join(outDir, "summary.json"), summary);
  fs.writeFileSync(path.join(outDir, "EVERGREEN.md"), renderReport(summary.repo, summary, written));
  const counted = written.filter((item) => item.lane !== "advisory" && item.lane !== "visibility" && item.change !== "resolved" && (item.lane !== "judgment" || item.verification?.verdict === "confirmed")).length;
  console.log(resultLine({ level, findingCount: counted, checksRan: plan.ran, advisories, passStatus, publicReadiness }));
  console.log(JSON.stringify({ out: outDir, eligible: summary.eligible, surfaces: summary.surfaces, label: run.label }));
  if (aborted) process.exit(3);
  if (opts.failOn && meetsFail(written, opts.failOn)) process.exit(4);
  if (opts.failOnAdvisory && meetsAdvisory(advisories.items, opts.failOnAdvisory)) process.exit(4);
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (invoked) {
  main().catch((err) => {
    if (err instanceof JailError) {
      console.error("error: " + err.message);
      process.exit(2);
    }
    console.error("error: " + (err instanceof Error ? err.message : err));
    process.exit(1);
  });
}
