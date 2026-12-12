#!/usr/bin/env node
// Read-only freshness scan. Never writes inside the target repo.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { runMechanical, runNetworkChecks, surfaceFor } from "./mechanical.mjs";
import { discoverModels, resolveHost } from "./ollanet-bridge.mjs";
import {
  JailError,
  assertOutside,
  commitDates,
  isInside,
  gitBlame,
  gitLog,
  isSecretPath,
  listTracked,
  readTracked,
  resolveRepo,
  searchRepo,
} from "./repo-tools.mjs";

const JUDGMENT_IDS = new Set([
  "temporal-copy",
  "factual-drift",
  "docs-code-drift",
  "agent-context-rot",
  "terminology-drift",
  "code-fossil",
  "governance-drift",
]);
const SEVERITIES = new Set(["high", "medium", "low"]);
const FENCE = "```";

function usage(message) {
  if (message) console.error("error: " + message);
  console.error(
    "usage: evergreen <repo> [--endpoint <url>] [--host <target>] [--model <name>] [--checks mechanical|judgment|all] [--only-check <id>] [--network] [--since <ref|date>] [--out <dir>] [--resume] [--limit <N>] [--min-confidence 0.65] [--verify|--no-verify] [--no-double-check] [--fail-on high|medium|low] [--dry-run]",
  );
  process.exit(2);
}

function parseArgs(argv) {
  const opts = {
    repoDir: null,
    endpoint: null,
    host: null,
    model: null,
    checks: "all",
    only: [],
    network: false,
    since: null,
    out: null,
    resume: false,
    limit: Infinity,
    minConfidence: 0.65,
    verify: true,
    doubleCheck: true,
    failOn: null,
    dryRun: false,
    timeoutMs: 120000,
    maxTokens: 2048,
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
      case "--checks": opts.checks = next(); break;
      case "--only-check": opts.only.push(next()); break;
      case "--network": opts.network = true; break;
      case "--since": opts.since = next(); break;
      case "--out": opts.out = next(); break;
      case "--resume": opts.resume = true; break;
      case "--limit": opts.limit = Number(next()); break;
      case "--min-confidence": opts.minConfidence = Number(next()); break;
      case "--verify": opts.verify = true; break;
      case "--no-verify": opts.verify = false; break;
      case "--no-double-check": opts.doubleCheck = false; break;
      case "--fail-on": opts.failOn = next(); break;
      case "--dry-run": opts.dryRun = true; break;
      case "--timeout": opts.timeoutMs = Number(next()); break;
      case "--max-tokens": opts.maxTokens = Number(next()); break;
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
  if (!["mechanical", "judgment", "all"].includes(opts.checks)) usage("--checks must be mechanical, judgment, or all");
  if (!(opts.limit > 0)) usage("--limit must be > 0");
  if (!(opts.minConfidence >= 0 && opts.minConfidence <= 1)) usage("--min-confidence must be between 0 and 1");
  if (opts.failOn && !SEVERITIES.has(opts.failOn)) usage("--fail-on must be high, medium, or low");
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

function classify(rel, config) {
  const surfaces = config.surfaces ?? {};
  for (const name of ["agentContext", "docs", "ci", "code"]) {
    const patterns = surfaces[name];
    if (!Array.isArray(patterns)) continue;
    if (patterns.some((pattern) => typeof pattern === "string" && (pattern === rel || matchGlob(rel, pattern)))) return name;
  }
  return surfaceFor(rel);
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

export function parseStage1(raw) {
  const text = stripFences(raw);
  let obj;
  try {
    obj = JSON.parse(text);
  } catch (err) {
    throw new Error("stage 1 did not return JSON: " + err.message);
  }
  if (!obj || typeof obj !== "object" || !Array.isArray(obj.findings)) {
    throw new Error("stage 1 JSON must be {\"findings\":[]}");
  }
  const findings = [];
  for (const item of obj.findings) {
    if (!item || typeof item !== "object") continue;
    if (!JUDGMENT_IDS.has(item.check)) continue;
    if (!SEVERITIES.has(item.severity)) continue;
    if (typeof item.title !== "string" || !item.title.trim()) continue;
    if (typeof item.evidence !== "string" || !item.evidence.trim()) continue;
    const confidence = Number(item.confidence);
    findings.push({
      lane: "judgment",
      check: item.check,
      severity: item.severity,
      lines: String(item.lines ?? "1"),
      title: item.title.trim().slice(0, 200),
      evidence: item.evidence.trim().slice(0, 1000),
      suggested_update: typeof item.suggested_update === "string" ? item.suggested_update.trim().slice(0, 1000) : "",
      confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0.5,
      surface: null,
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
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === "string" ? part : part?.text || "")).join("\n");
  }
  return "";
}

function numberLines(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  const width = String(Math.max(lines.length, 1)).length;
  return lines.map((line, i) => String(i + 1).padStart(width, " ") + ": " + line).join("\n");
}

const STAGE1_SYSTEM = [
  "You judge whether ONE numbered file is stale. Today, manifest versions, and recent commit dates are facts. Do not invent dates.",
  "Respond with STRICT JSON only. Shape:",
  '{"findings":[{"check":"temporal-copy|factual-drift|docs-code-drift|agent-context-rot|terminology-drift|code-fossil|governance-drift","severity":"high|medium|low","lines":"12","title":"...","evidence":"quote the stale text","suggested_update":"what to refresh","confidence":0.8}]}',
  "Return {\"findings\":[]} when the file is current. Drop style nits.",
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

async function complete(opts, messages, tools) {
  const url = chatCompletionsUrl(opts.endpoint, opts.backend);
  const body = { model: opts.model, messages, temperature: 0, max_tokens: opts.maxTokens };
  if (tools) body.tools = tools;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(opts.timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) throw new Error("endpoint " + res.status + ": " + text.slice(0, 300));
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("endpoint returned non-JSON: " + text.slice(0, 200));
  }
}

function parseVerdict(raw, toolCalls) {
  const parsed = JSON.parse(stripFences(raw));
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

async function verifyOne(opts, repo, tracked, candidate, numbered) {
  const messages = [
    { role: "system", content: "You are a skeptic. Use the tools before you confirm a staleness finding. Finish with JSON {\"verdict\":\"confirmed|uncertain|rejected\",\"severity\":\"high|medium|low\",\"reason\":\"...\",\"trigger\":\"the concrete evidence\"}." },
    { role: "user", content: "Candidate:\n" + JSON.stringify(candidate) + "\n\nNumbered file:\n" + numbered },
  ];
  let toolCalls = 0;
  for (let round = 0; round < 4; round++) {
    const response = await complete(opts, messages, TOOLS);
    const message = response.choices?.[0]?.message;
    if (!message) throw new Error("endpoint returned no message");
    const calls = message.tool_calls ?? [];
    if (!calls.length) {
      const verdict = parseVerdict(messageText(message), toolCalls);
      if (opts.doubleCheck && verdict.verdict === "confirmed") {
        const second = await complete(opts, [
          { role: "system", content: "Second opinion. Reject the finding unless the evidence quote is still in the file and is actually stale. JSON only: {\"verdict\":\"confirmed|rejected\",\"reason\":\"...\"}." },
          { role: "user", content: JSON.stringify({ candidate, first: verdict }) },
        ]);
        const review = JSON.parse(stripFences(messageText(second.choices?.[0]?.message)));
        if (review.verdict === "rejected") {
          return { ...verdict, verdict: "rejected", downgraded_from: "confirmed", downgraded_because: String(review.reason ?? "second opinion rejected it"), second_opinion: { verdict: "rejected", reason: String(review.reason ?? ""), trigger: "", tool_calls: 0 } };
        }
      }
      return verdict;
    }
    messages.push(message);
    for (const call of calls) {
      toolCalls += 1;
      messages.push({ role: "tool", tool_call_id: call.id, content: runTool(repo, tracked, call) });
    }
  }
  return { verdict: "uncertain", reason: "stopped after 4 tool rounds", trigger: "", verified_severity: null, tool_calls: toolCalls };
}

function resultName(rel) {
  return rel.replace(/[\\/]/g, "__") + ".json";
}

function loadPrior(outDir, rel) {
  try {
    return JSON.parse(fs.readFileSync(path.join(outDir, "files", resultName(rel)), "utf8"));
  } catch {
    return null;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

function shown(finding, minConfidence) {
  return finding.lane !== "judgment" || finding.confidence >= minConfidence;
}

function counts(findings, lane, verdict, minConfidence) {
  const bag = { high: 0, medium: 0, low: 0 };
  for (const finding of findings) {
    if (!shown(finding, minConfidence)) continue;
    if (lane && finding.lane !== lane) continue;
    if (verdict && finding.verification?.verdict !== verdict && !(lane === "mechanical")) continue;
    if (lane === "mechanical") bag[finding.severity] += 1;
    else if (finding.verification?.verdict === "confirmed") bag[finding.verification.verified_severity || finding.severity] += 1;
  }
  return bag;
}

function freshness(findings, minConfidence) {
  const scores = { code: 100, docs: 100, agentContext: 100, ci: 100 };
  const weight = { high: 25, medium: 10, low: 4 };
  for (const finding of findings) {
    if (!shown(finding, minConfidence)) continue;
    const keep = finding.lane === "mechanical" || finding.verification?.verdict === "confirmed";
    if (!keep) continue;
    const surface = finding.surface && scores[finding.surface] != null ? finding.surface : "code";
    const severity = finding.verification?.verified_severity || finding.severity;
    scores[surface] = Math.max(0, scores[surface] - (weight[severity] ?? 4));
  }
  return scores;
}

function renderReport(repoName, summary, findings) {
  const lines = [`# Evergreen — ${repoName}`, "", `Generated ${summary.generated_at}.`, ""];
  const section = (title, rows) => {
    lines.push(`## ${title}`, "");
    if (!rows.length) {
      lines.push("None.", "");
      return;
    }
    for (const row of rows) {
      lines.push(`- **${row.severity}** \`${row.file}:${row.lines}\` ${row.title}`, `  ${row.evidence}` , "");
    }
  };
  section("Mechanical", findings.filter((item) => item.lane === "mechanical"));
  section("Confirmed judgment", findings.filter((item) => item.verification?.verdict === "confirmed"));
  section("Uncertain", findings.filter((item) => item.verification?.verdict === "uncertain"));
  section("Rejected", findings.filter((item) => item.verification?.verdict === "rejected"));
  return lines.join("\n");
}

function rank(severity) {
  return severity === "high" ? 3 : severity === "medium" ? 2 : 1;
}

function meetsFail(findings, floor) {
  return findings.some((finding) => {
    const confirmed = finding.lane === "mechanical" || finding.verification?.verdict === "confirmed";
    if (!confirmed) return false;
    const severity = finding.verification?.verified_severity || finding.severity;
    return rank(severity) >= rank(floor);
  });
}

async function resolveModel(opts, config) {
  if (opts.endpoint && opts.model) return { endpoint: opts.endpoint, model: opts.model, backend: /\/v1$/i.test(opts.endpoint) ? "openai" : "ollama" };
  if (opts.host) {
    const host = await resolveHost(opts.host);
    return { endpoint: opts.endpoint || host.endpoint, model: opts.model || config.model?.name, backend: host.backend };
  }
  if (config.model?.host && !opts.endpoint) {
    const host = await resolveHost(config.model.host);
    return { endpoint: host.endpoint, model: opts.model || config.model.name, backend: host.backend };
  }
  const found = await discoverModels();
  const self = found.servers?.find((server) => server.self && server.models.length) || found.servers?.find((server) => server.models.length);
  if (self && (opts.model || self.models[0])) {
    return { endpoint: self.endpoint, model: opts.model || self.models[0], backend: self.backend === "openai" ? "openai" : "ollama" };
  }
  return null;
}

export async function main(argv = process.argv.slice(2)) {
  if (argv[0] === "models") {
    const found = await discoverModels();
    console.log(JSON.stringify(found, null, 2));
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
  if (config.checks?.network === true) opts.network = true;
  const ignore = Array.isArray(config.ignore) ? config.ignore : [];
  const pinned = new Set((config.pinned ?? []).map((item) => item.path).filter(Boolean));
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
  const files = [];
  for (const rel of tracked) {
    try {
      const read = readTracked(repo, rel, new Set(tracked));
      files.push({ ...read, surface: classify(rel, config) });
    } catch (err) {
      if (err instanceof JailError) continue;
      throw err;
    }
  }
  const limited = files.slice(0, opts.limit);
  if (opts.dryRun) {
    const surfaces = { code: 0, docs: 0, agentContext: 0, ci: 0 };
    let bytes = 0;
    for (const file of limited) {
      surfaces[file.surface] = (surfaces[file.surface] ?? 0) + 1;
      bytes += file.bytes;
    }
    console.log(JSON.stringify({ repo: path.basename(repo), eligible: limited.map((file) => ({ path: file.path, surface: file.surface, bytes: file.bytes })), surfaces, bytes, pinned: [...pinned] }));
    return;
  }

  const wantJudgment = opts.checks !== "mechanical" && config.checks?.judgment !== false;
  const wantMechanical = opts.checks !== "judgment" && config.checks?.mechanical !== false;
  let model = null;
  if (wantJudgment) {
    try {
      model = await resolveModel(opts, config);
    } catch (err) {
      console.error("error: " + (err instanceof Error ? err.message : err));
      process.exit(1);
    }
    if (!model?.endpoint || !model.model) {
      console.error("error: judgment checks need --endpoint and --model, or a discoverable ollanet host. Pass --checks mechanical to skip the model.");
      process.exit(1);
    }
  }

  const outDir = assertOutside(repo, opts.out || path.resolve(process.cwd(), "runs", path.basename(repo)));
  const dates = commitDates(repo, limited.map((file) => file.path));
  const only = opts.only.length ? opts.only : null;
  const mechanical = wantMechanical ? runMechanical({ files: limited, dates, only, pinned: [...pinned] }) : [];
  const network = opts.network ? await runNetworkChecks({ files: limited, fetchImpl: globalThis.fetch, only }) : [];
  const all = [...mechanical, ...network];
  let consecutive = 0;
  const aborted = { value: false };
  const onStop = () => process.exit(130);
  process.once("SIGINT", onStop);

  for (const file of limited) {
    const prior = opts.resume ? loadPrior(outDir, file.path) : null;
    if (prior?.status === "ok" && prior.sha1 === file.sha1) continue;
    const mine = all.filter((item) => item.file === file.path);
    let judgment = [];
    if (wantJudgment && !pinned.has(file.path) && (!only || only.some((id) => JUDGMENT_IDS.has(id)))) {
      const context = [
        "Today: " + new Date().toISOString().slice(0, 10),
        "Recent commit: " + (dates[file.path] || "unknown"),
      ].join("\n");
      try {
        const response = await complete(
          { ...model, timeoutMs: opts.timeoutMs, maxTokens: opts.maxTokens },
          [
            { role: "system", content: STAGE1_SYSTEM },
            { role: "user", content: context + "\n\n" + numberLines(file.text).slice(0, 24000) },
          ],
        );
        consecutive = 0;
        judgment = parseStage1(messageText(response.choices?.[0]?.message)).map((item) => ({ ...item, file: file.path, surface: item.surface || file.surface }));
        if (only) judgment = judgment.filter((item) => only.includes(item.check));
        if (opts.verify) {
          for (const candidate of judgment) {
            if (candidate.confidence < opts.minConfidence) continue;
            const verification = await verifyOne({ ...model, timeoutMs: opts.timeoutMs, maxTokens: opts.maxTokens, doubleCheck: opts.doubleCheck }, repo, new Set(tracked), candidate, numberLines(file.text).slice(0, 12000));
            candidate.verification = verification;
            consecutive = 0;
          }
        }
      } catch (err) {
        consecutive += 1;
        const record = {
          file: file.path,
          sha1: file.sha1,
          status: "error",
          surface: file.surface,
          error: err instanceof Error ? err.message : String(err),
          findings: mine,
        };
        writeJson(path.join(outDir, "files", resultName(file.path)), record);
        console.error(record.error);
        if (consecutive >= 5) {
          aborted.value = true;
          break;
        }
        continue;
      }
    }
    const findings = [...mine, ...judgment];
    writeJson(path.join(outDir, "files", resultName(file.path)), {
      file: file.path,
      sha1: file.sha1,
      status: "ok",
      surface: file.surface,
      findings,
    });
  }

  const written = [];
  const filesDir = path.join(outDir, "files");
  if (fs.existsSync(filesDir)) {
    for (const name of fs.readdirSync(filesDir)) {
      if (!name.endsWith(".json")) continue;
      const record = JSON.parse(fs.readFileSync(path.join(filesDir, name), "utf8"));
      if (Array.isArray(record.findings)) written.push(...record.findings);
    }
  }
  const summary = {
    repo: path.basename(repo),
    repoRoot: repo,
    generated_at: new Date().toISOString(),
    model: model?.model ?? null,
    eligible: limited.length,
    scanned_ok: limited.length,
    errored: consecutive > 0 && aborted.value ? 1 : 0,
    pending: 0,
    mechanical: counts(written, "mechanical", null, opts.minConfidence),
    confirmed: counts(written, "judgment", "confirmed", opts.minConfidence),
    uncertain: written.filter((item) => shown(item, opts.minConfidence) && item.verification?.verdict === "uncertain").length,
    rejected: written.filter((item) => shown(item, opts.minConfidence) && item.verification?.verdict === "rejected").length,
    unverified: written.filter((item) => shown(item, opts.minConfidence) && item.lane === "judgment" && !item.verification).length,
    surfaces: freshness(written, opts.minConfidence),
  };
  writeJson(path.join(outDir, "summary.json"), summary);
  fs.writeFileSync(path.join(outDir, "EVERGREEN.md"), renderReport(summary.repo, summary, written));
  console.log(JSON.stringify({ out: outDir, eligible: summary.eligible, surfaces: summary.surfaces }));
  if (aborted.value) process.exit(3);
  if (opts.failOn && meetsFail(written, opts.failOn)) process.exit(4);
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
