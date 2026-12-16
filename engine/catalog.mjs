// Check catalog, levels, and passes. The engine owns this list; model output cannot add ids.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export const PASSES = ["deps", "runtime", "code", "data", "docs", "agents", "media", "governance"];

export const LEVEL_NAMES = {
  1: "offline",
  2: "targeted",
  3: "audit",
  4: "architecture",
};

const NAME_TO_LEVEL = {
  offline: 1,
  targeted: 2,
  audit: 3,
  architecture: 4,
};

/**
 * `completeLevel` is the level at which every part of the check can run.
 * A check whose completeLevel is above the run stays a reason for `partial`.
 * `byFile` checks take the pass of the file they hit.
 */
export const CHECKS = [
  { id: "eol-runtime-ci", lane: "mechanical", pass: "runtime", level: 1 },
  { id: "env-example-drift", lane: "mechanical", pass: "runtime", level: 1 },
  { id: "closed-todo", lane: "mechanical", pass: null, level: 1, byFile: true },
  { id: "past-test-dates", lane: "mechanical", pass: "code", level: 1 },
  { id: "stale-media", lane: "mechanical", pass: "media", level: 1 },
  { id: "inactive-codeowners", lane: "mechanical", pass: "governance", level: 1 },
  { id: "verify-by", lane: "mechanical", pass: null, level: 1, byFile: true },
  { id: "superseded-deps", lane: "mechanical", pass: "deps", level: 1 },
  { id: "unneeded-polyfill", lane: "mechanical", pass: "deps", level: 1 },
  { id: "legacy-tool-config", lane: "mechanical", pass: "runtime", level: 1 },
  { id: "agent-dead-refs", lane: "mechanical", pass: "agents", level: 1 },
  { id: "xfacts-label-drift", lane: "mechanical", pass: "docs", level: 1 },
  { id: "featurefacts-drift", lane: "mechanical", pass: "docs", level: 1 },
  { id: "dead-links", lane: "network", pass: "docs", level: 1, network: true },
  { id: "archived-deps", lane: "network", pass: "deps", level: 1, network: true },
  { id: "outdated-deps", lane: "network", pass: "deps", level: 1, network: true },
  { id: "known-advisories", lane: "advisory", pass: "deps", level: 1, network: true },
  { id: "public-readiness", lane: "visibility", pass: "governance", level: 1, optIn: true },
  { id: "temporal-copy", lane: "judgment", passes: ["docs", "agents"], level: 2 },
  { id: "factual-drift", lane: "judgment", pass: "docs", level: 2 },
  { id: "docs-code-drift", lane: "judgment", pass: "docs", level: 2 },
  { id: "xfacts-prose", lane: "judgment", pass: "docs", level: 2 },
  { id: "agent-context-rot", lane: "judgment", pass: "agents", level: 2 },
  { id: "governance-drift", lane: "judgment", pass: "governance", level: 2 },
  { id: "dependency-drift", lane: "judgment", pass: "deps", level: 2 },
  { id: "terminology-drift", lane: "judgment", pass: "docs", level: 3 },
  { id: "code-fossil", lane: "judgment", pass: "code", level: 3 },
  { id: "aging-data-model", lane: "judgment", pass: "data", level: 3, completeLevel: 4 },
  { id: "outdated-approach", lane: "judgment", pass: "code", level: 4 },
];

export const JUDGMENT_IDS = new Set(CHECKS.filter((check) => check.lane === "judgment").map((check) => check.id));

const WEIGHT = { high: 25, medium: 10, low: 4 };

let cachedVersion = null;

export function engineVersion() {
  if (cachedVersion) return cachedVersion;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(here, "..", "package.json"), "utf8"));
    cachedVersion = String(pkg.version || "0.0.0");
  } catch {
    cachedVersion = "0.0.0";
  }
  return cachedVersion;
}

export function parseLevel(token) {
  if (token == null || token === "") return null;
  const text = String(token).trim().toLowerCase();
  if (NAME_TO_LEVEL[text]) return NAME_TO_LEVEL[text];
  const n = Number(text);
  if (n === 1 || n === 2 || n === 3 || n === 4) return n;
  return null;
}

export function parsePasses(token) {
  if (token == null || token === "") return null;
  const names = String(token)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (!names.length) return null;
  for (const name of names) {
    if (!PASSES.includes(name)) {
      const err = new Error("unknown pass " + name);
      err.code = "USAGE";
      throw err;
    }
  }
  return [...new Set(names)];
}

export function parseDuration(token) {
  const match = String(token ?? "").trim().match(/^(\d+)(m|h|d)$/);
  if (!match) return null;
  const n = Number(match[1]);
  const unit = match[2] === "m" ? 60 : match[2] === "h" ? 3600 : 86400;
  return n * unit;
}

function ownersOf(check) {
  if (check.passes) return check.passes;
  return check.pass ? [check.pass] : [];
}

export function checkById(id) {
  return CHECKS.find((check) => check.id === id) ?? null;
}

/** Why an explicit --only-check id cannot run, or null when it can. */
export function onlyCheckBlock(id, { level, passes, network }) {
  const check = checkById(id);
  if (!check) return "unknown check " + id;
  if (check.optIn) {
    if (check.level > level) return `--only-check ${id} needs level ${check.level} (${LEVEL_NAMES[check.level]})`;
    return null;
  }
  if (check.level > level) return `--only-check ${id} needs level ${check.level} (${LEVEL_NAMES[check.level]})`;
  if (!check.byFile && !ownersOf(check).some((pass) => passes.includes(pass))) {
    return `--only-check ${id} needs pass ${ownersOf(check).join(" or ")}`;
  }
  if (check.network && !network) return `--only-check ${id} needs --network`;
  return null;
}

/**
 * `checks` in evergreener.config.json can only turn stages off.
 * It never raises the level and never enables network by itself except
 * `checks.network: true`, which opts in the same way `--network` does.
 * CLI `--network` wins over `checks.network: false`.
 */
export function stageFlags(config) {
  const checks = config?.checks && typeof config.checks === "object" ? config.checks : {};
  return {
    mechanical: checks.mechanical !== false,
    judgment: checks.judgment !== false,
    networkFromConfig: checks.network === true,
  };
}

export function passStatusMap({ level, passes, network }) {
  const selected = new Set(passes);
  const status = {};
  for (const pass of PASSES) {
    if (!selected.has(pass)) {
      status[pass] = "not-requested";
      continue;
    }
    const owned = CHECKS.filter((check) => !check.optIn && !check.byFile && ownersOf(check).includes(pass));
    const runnable = owned.filter((check) => check.level <= level);
    if (!runnable.length) {
      status[pass] = "none";
      continue;
    }
    const incomplete = owned.some((check) => {
      const need = check.completeLevel || check.level;
      if (need > level) return true;
      if (check.network && !network && check.level <= level) return true;
      return false;
    });
    status[pass] = incomplete ? "partial" : "full";
  }
  return status;
}

export function selectChecks({ level, passes, network, only = null, mechanical = true, judgment = true, goingPublic = false }) {
  const selected = new Set(passes);
  const ran = [];
  const notRun = [];
  const onlySet = only?.length ? new Set(only) : null;
  for (const check of CHECKS) {
    let reason = null;
    if (check.optIn) {
      const asked = goingPublic || (onlySet && onlySet.has(check.id));
      if (!asked) reason = "not requested (pass --going-public or set public_readiness)";
      else if (check.level > level) reason = `needs level ${check.level}`;
    } else if (onlySet && !onlySet.has(check.id)) reason = "not requested by --only-check";
    else if (check.byFile && selected.size === 0) reason = "no pass selected";
    else if (!check.byFile && !ownersOf(check).some((pass) => selected.has(pass))) reason = `pass ${ownersOf(check)[0]} not requested`;
    else if (check.level > level) reason = `needs level ${check.level}`;
    else if (check.network && !network) reason = "--network not passed";
    else if (check.lane === "mechanical" && !mechanical) reason = "config checks.mechanical is false";
    else if (check.lane === "judgment" && !judgment) reason = "config checks.judgment is false";
    if (reason) notRun.push({ id: check.id, reason });
    else ran.push(check.id);
  }
  return { ran, notRun };
}

export function judgmentIdsFor(filePath, filePass, level, passes, judgmentOn) {
  if (!judgmentOn || level < 2) return [];
  const selected = new Set(passes);
  const ids = [];
  for (const check of CHECKS) {
    if (check.lane !== "judgment" || check.level > level || check.level >= 4) continue;
    const owns = ownersOf(check);
    if (!owns.some((pass) => selected.has(pass))) continue;
    if (check.id === "xfacts-prose") {
      if (filePath.split("/").pop() === "APP_FACTS.md") ids.push(check.id);
      continue;
    }
    const packageMeta = check.id === "governance-drift" && selected.has("governance") && filePath.endsWith("package.json");
    if (owns.includes(filePass) || packageMeta) ids.push(check.id);
  }
  return ids;
}

export function architectureIds(level) {
  if (level < 4) return [];
  return CHECKS.filter((check) => check.level >= 4 || check.completeLevel === 4).map((check) => check.id);
}

function shown(finding, minConfidence) {
  if (finding.lane === "advisory") return false;
  return finding.lane !== "judgment" || finding.confidence >= minConfidence;
}

export function countsFreshness(findings, passStatus, minConfidence) {
  /** @type {Record<string, number | null>} */
  const scores = {};
  for (const pass of PASSES) {
    const status = passStatus[pass];
    scores[pass] = status === "none" || status === "not-requested" ? null : 100;
  }
  const mechanical = { high: 0, medium: 0, low: 0 };
  const confirmed = { high: 0, medium: 0, low: 0 };
  let uncertain = 0;
  let rejected = 0;
  let unverified = 0;
  for (const finding of findings) {
    if (finding.lane === "advisory" || finding.lane === "visibility" || finding.severity === "info") continue;
    if (!shown(finding, minConfidence)) continue;
    if (finding.lane === "judgment") {
      const verdict = finding.verification?.verdict;
      if (verdict === "uncertain") uncertain += 1;
      else if (verdict === "rejected") rejected += 1;
      else if (!finding.verification) unverified += 1;
      else if (verdict === "confirmed") {
        const severity = finding.verification.verified_severity || finding.severity;
        if (confirmed[severity] != null) confirmed[severity] += 1;
        const pass = scores[finding.surface] == null ? null : finding.surface;
        if (pass && scores[pass] != null) scores[pass] = Math.max(0, scores[pass] - (WEIGHT[severity] ?? 4));
      }
      continue;
    }
    if (mechanical[finding.severity] != null) mechanical[finding.severity] += 1;
    const pass = finding.surface;
    if (scores[pass] != null) scores[pass] = Math.max(0, scores[pass] - (WEIGHT[finding.severity] ?? 4));
  }
  return { scores, mechanical, confirmed, uncertain, rejected, unverified };
}

export function buildLabel({ level, requested, fallback, network, passes, passStatus, advisoryClause = "" }) {
  const head = fallback
    ? `Level ${level} (fell back from ${requested}: ${fallback})`
    : level === 1 && network
      ? "Level 1 (mechanical)"
      : `Level ${level} (${LEVEL_NAMES[level]})`;
  const passNote = passes.length === PASSES.length ? "" : `, pass ${passes.join(", ")}`;
  const net = network ? "network on" : "network off";
  const notExamined = [];
  const partial = [];
  if (fallback === "no model found") notExamined.push("judgment checks (needs a model)");
  for (const pass of passes) {
    if (passStatus[pass] === "none") notExamined.push(pass);
    else if (passStatus[pass] === "partial") partial.push(pass);
  }
  const bits = [`${head}${passNote}, ${net}.`];
  if (advisoryClause) bits.push(advisoryClause);
  if (notExamined.length) bits.push(`Not examined: ${notExamined.join(", ")}.`);
  if (partial.length) bits.push(`Partial: ${partial.join(", ")}.`);
  return bits.join(" ").replace(/\s+/g, " ").trim();
}

export function resultLine({ level, findingCount, checksRan, advisories, passStatus, publicReadiness = null }) {
  const head = findingCount ? `${findingCount} findings at Level ${level}.` : `No findings at Level ${level}.`;
  const ran = `${checksRan.length} of ${CHECKS.length} checks ran.`;
  let adv = "";
  if (advisories?.checked === false) adv = `Advisories not checked (${advisories.reason}).`;
  else if (advisories?.checked === "partial") adv = "Advisories partially checked.";
  else if (advisories?.checked === true) {
    const total = advisories.counts?.total ?? 0;
    adv = `Advisories checked: ${total}.`;
  }
  let ready = "";
  if (publicReadiness?.checked) {
    const counts = publicReadiness.counts || {};
    const actionable = (counts.high || 0) + (counts.medium || 0) + (counts.low || 0);
    ready = `Public readiness: ${actionable} findings, ${counts.info || 0} info. Secrets were not scanned.`;
  }
  const not = [];
  if (level < 2) not.push("judgment checks (needs Level 2)");
  for (const pass of PASSES) {
    if (passStatus[pass] === "none") not.push(`${pass} pass`);
  }
  return [head, ran, adv, ready, not.length ? `Not examined: ${not.join(", ")}.` : ""].filter(Boolean).join(" ");
}

export const NO_MODEL_WARNING =
  "warning: no model found; ran Level 1 only (offline checks). Pass --endpoint and --model, install ollanet, or pass --level 1 to silence this.";

export const ADVISORY_NOTICE =
  "advisories: NOT CHECKED (--network not passed). A clean result does not mean there are no known vulnerabilities.";
