// known-advisories: lockfiles to OSV, plus workspace merge and baseline diff.

import { exactPinsWithoutLockfile, readLockfile, worstScope } from "./lockfiles.mjs";
import { fixedIn, packageKey, queryOsv, severityOf } from "./osv.mjs";
import { isVendoredPath } from "./repo-tools.mjs";

const SEVERITY_RANK = { critical: 5, high: 4, moderate: 3, low: 2, unknown: 1 };
const SCOPE_RANK = { runtime: 3, dev: 2, unknown: 1 };

export function advisoryKey(row) {
  return `${row.ecosystem}|${row.package}|${row.installed_version}|${row.advisory_id}`;
}

export function emptyAdvisories(reason) {
  return {
    checked: false,
    reason,
    lockfiles_scanned: [],
    not_scanned: [],
    counts: { total: 0, by_severity: emptySeverity(), by_scope: { runtime: 0, dev: 0, unknown: 0 } },
    changes: { baseline: null, new: null, resolved: null, unchanged: null },
    items: [],
  };
}

function emptySeverity() {
  return { critical: 0, high: 0, moderate: 0, low: 0, unknown: 0 };
}

export async function scanAdvisories({
  files,
  manifests = [],
  untracked = /** @type {{ path: string, reason: string }[]} */ ([]),
  fetchImpl,
  cacheDir = null,
  ttlMs = undefined,
  noCache = false,
  now = new Date(),
  sleep = async (_ms = 0) => {},
  baseUrl = undefined,
}) {
  const lockfiles = [];
  const notScanned = untracked
    .filter((item) => !isVendoredPath(item.path))
    .map((item) => ({ path: item.path, reason: item.reason }));
  const packages = [];
  for (const file of files) {
    if (isVendoredPath(file.path)) continue;
    const base = file.path.split("/").pop();
    const known = ["pnpm-lock.yaml", "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "Cargo.lock", "go.sum", "poetry.lock", "uv.lock", "Pipfile.lock", "Gemfile.lock", "composer.lock"];
    if (!known.includes(base)) continue;
    const parsed = readLockfile(file, manifests);
    if (!parsed.ok) {
      notScanned.push({ path: file.path, reason: parsed.reason || "could not parse lockfile" });
      continue;
    }
    lockfiles.push({
      path: file.path,
      ecosystem: parsed.ecosystem,
      packages: parsed.packages.length,
      importers: parsed.importers?.length ? parsed.importers : ["."],
    });
    for (const pkg of parsed.packages) packages.push(pkg);
  }
  const declared = exactPinsWithoutLockfile(files, packages);
  for (const pkg of declared) packages.push(pkg);

  let osv;
  try {
    osv = await queryOsv(packages, { fetchImpl, cacheDir: noCache ? null : cacheDir, ttlMs, sleep, now: now.getTime(), baseUrl });
  } catch (err) {
    return {
      ...emptyAdvisories(err?.rateLimited ? "OSV rate limited" : "OSV unreachable"),
      lockfiles_scanned: lockfiles,
      not_scanned: notScanned,
    };
  }

  const failedKeys = new Set(osv.failed.filter((item) => !item.detail).map((item) => item.key));
  const failedLockfiles = new Set();
  for (const pkg of packages) {
    if (failedKeys.has(packageKey(pkg))) failedLockfiles.add(pkg.lockfile);
  }
  for (const lockfile of failedLockfiles) {
    if (!notScanned.some((item) => item.path === lockfile)) notScanned.push({ path: lockfile, reason: "OSV rate limited" });
  }

  const grouped = new Map();
  for (const pkg of packages) {
    const key = packageKey(pkg);
    if (failedKeys.has(key)) continue;
    const ids = osv.idsByKey.get(key) || [];
    for (const id of ids) {
      const detail = osv.details.get(id);
      if (!detail) continue;
      const sev = severityOf(detail);
      const rowKey = `${pkg.ecosystem}|${pkg.name}|${pkg.version}|${id}`;
      const existing = grouped.get(rowKey);
      const importers = new Set(existing?.importers || []);
      for (const importer of pkg.importers || ["."]) importers.add(importer);
      const scopes = [...(existing?.scopes || []), pkg.scope || "unknown"];
      grouped.set(rowKey, {
        ecosystem: pkg.ecosystem,
        package: pkg.name,
        installed_version: pkg.version,
        advisory_id: id,
        aliases: Array.isArray(detail.aliases) ? detail.aliases : [],
        advisory_severity: sev.advisory_severity,
        cvss: sev.cvss,
        fixed_in: fixedIn(detail),
        scope: worstScope(scopes),
        scopes,
        importers: [...importers],
        lockfile: pkg.lockfile,
        lockfiles: [...new Set([...(existing?.lockfiles || []), pkg.lockfile])],
        declared: Boolean(pkg.declared || existing?.declared),
        url: `https://osv.dev/vulnerability/${id}`,
        key: rowKey,
      });
    }
  }

  const items = [...grouped.values()].map((row) => ({
    lane: "advisory",
    check: "known-advisories",
    file: row.lockfile,
    lockfile: row.lockfile,
    importers: row.importers,
    advisory_id: row.advisory_id,
    aliases: row.aliases,
    ecosystem: row.ecosystem,
    package: row.package,
    installed_version: row.installed_version,
    fixed_in: row.fixed_in,
    scope: row.scope,
    advisory_severity: row.advisory_severity,
    cvss: row.cvss,
    url: row.url,
    key: row.key,
    severity: "low",
    confidence: 1,
    lines: "1",
    surface: "deps",
    title: `${row.package} ${row.installed_version} has a ${row.advisory_severity} advisory`,
    evidence: row.declared
      ? `${row.advisory_id} applies to declared ${row.package}@${row.installed_version} (no lockfile; version is declared, not installed). ${row.url}`
      : `${row.advisory_id} applies to installed ${row.package}@${row.installed_version} (${row.scope}). ${row.url}`,
    suggested_update: row.fixed_in.length ? `Upgrade ${row.package} to ${row.fixed_in.join(" or ")}.` : `Review ${row.url} and upgrade ${row.package}.`,
    lockfiles: row.lockfiles,
  }));

  const uniqueCount = new Set(packages.map((pkg) => packageKey(pkg))).size;
  const hardFailure = notScanned.some((item) => item.reason === "OSV rate limited" || item.reason === "could not parse lockfile" || item.reason === "unsupported lockfile format");
  const allFailed = uniqueCount > 0 && failedKeys.size >= uniqueCount && !items.length;
  let checked = true;
  let reason;
  if (allFailed) {
    checked = false;
    reason = osv.failed.some((item) => item.rateLimited) ? "OSV rate limited" : "OSV unreachable";
  } else if (osv.failed.length || hardFailure) checked = "partial";

  const block = summarize(items, { checked, reason });
  block.lockfiles_scanned = lockfiles;
  block.not_scanned = notScanned;
  block.queried_at = now.toISOString();
  block.source = "osv.dev";
  block.osv = osv.stats;
  block.cache = osv.cache;
  block.items = items;
  return block;
}

export function summarize(items, extra = {}) {
  const bySeverity = emptySeverity();
  const byScope = { runtime: 0, dev: 0, unknown: 0 };
  for (const item of items) {
    const sev = bySeverity[item.advisory_severity] != null ? item.advisory_severity : "unknown";
    bySeverity[sev] += 1;
    const scope = byScope[item.scope] != null ? item.scope : "unknown";
    byScope[scope] += 1;
  }
  return {
    checked: extra.checked ?? true,
    reason: extra.reason,
    counts: { total: items.length, by_severity: bySeverity, by_scope: byScope },
    changes: { baseline: null, new: null, resolved: null, unchanged: null },
    not_scanned: [],
    items,
  };
}

export function applyBaseline(block, baseline, scannedRepos = null) {
  if (!baseline || baseline.checked === false) {
    block.changes = { baseline: null, new: null, resolved: null, unchanged: null };
    for (const item of block.items || []) item.change = "current";
    return block;
  }
  const previous = new Map();
  for (const item of baseline.items || baseline.advisories || []) {
    if (item?.key) previous.set(item.key, item);
  }
  const currentKeys = new Set((block.items || []).map((item) => item.key));
  let fresh = 0;
  let unchanged = 0;
  let resolved = 0;
  const resolvedRows = [];
  for (const item of block.items || []) {
    const prior = previous.get(item.key);
    if (!prior) {
      item.change = "new";
      fresh += 1;
      continue;
    }
    const priorRepos = new Set((prior.repos || []).map((repo) => repo.repo));
    const currentRepos = new Set((item.repos || []).map((repo) => repo.repo));
    if (priorRepos.size && scannedRepos) {
      const missed = [...priorRepos].filter((repo) => !scannedRepos.has(repo));
      if (missed.length && missed.length === priorRepos.size) {
        item.change = "not compared";
        continue;
      }
      const went = [...priorRepos].filter((repo) => scannedRepos.has(repo) && !currentRepos.has(repo));
      if (went.length) item.repos_resolved = went;
    }
    item.change = "unchanged";
    unchanged += 1;
  }
  for (const [key, prior] of previous) {
    if (currentKeys.has(key)) continue;
    const priorRepos = (prior.repos || []).map((repo) => repo.repo);
    if (scannedRepos && priorRepos.length && priorRepos.every((repo) => !scannedRepos.has(repo))) {
      resolvedRows.push({ ...prior, change: "not compared" });
      continue;
    }
    if (scannedRepos && priorRepos.some((repo) => !scannedRepos.has(repo))) {
      resolvedRows.push({ ...prior, change: "not compared", repos_resolved: priorRepos.filter((repo) => scannedRepos.has(repo)) });
      continue;
    }
    resolved += 1;
    resolvedRows.push({ ...prior, change: "resolved" });
  }
  block.items = [...(block.items || []), ...resolvedRows];
  block.changes = {
    baseline: baseline.queried_at || baseline.generated_at || baseline.run?.generated_at || true,
    new: fresh,
    resolved,
    unchanged,
  };
  return block;
}

export function mergeWorkspace(repoBlocks, { baseline, notScanned = [], level, network, generatedAt }) {
  const scanned = new Set(repoBlocks.filter((repo) => !repo.errored).map((repo) => repo.repo));
  const grouped = new Map();
  for (const repo of repoBlocks) {
    if (repo.errored || repo.advisories?.checked === false) continue;
    for (const item of repo.advisories?.items || []) {
      if (item.change === "resolved") continue;
      const row = grouped.get(item.key) || {
        key: item.key,
        ecosystem: item.ecosystem,
        package: item.package,
        installed_version: item.installed_version,
        advisory_id: item.advisory_id,
        aliases: item.aliases || [],
        advisory_severity: item.advisory_severity,
        cvss: item.cvss,
        fixed_in: new Set(item.fixed_in || []),
        scope_worst: item.scope || "unknown",
        repos: [],
      };
      for (const version of item.fixed_in || []) row.fixed_in.add(version);
      if ((SCOPE_RANK[item.scope] || 0) > (SCOPE_RANK[row.scope_worst] || 0)) row.scope_worst = item.scope;
      if ((SEVERITY_RANK[item.advisory_severity] || 0) > (SEVERITY_RANK[row.advisory_severity] || 0)) row.advisory_severity = item.advisory_severity;
      row.repos.push({
        repo: repo.repo,
        lockfiles: item.lockfiles || (item.lockfile ? [item.lockfile] : []),
        importers: item.importers || ["."],
        scope: item.scope || "unknown",
      });
      grouped.set(item.key, row);
    }
  }
  const items = [...grouped.values()].map((row) => ({
    ...row,
    fixed_in: [...row.fixed_in],
    repo_count: row.repos.length,
  }));
  const block = {
    checked: repoBlocks.some((repo) => repo.advisories?.checked === true || repo.advisories?.checked === "partial"),
    items,
    not_scanned: notScanned,
    queried_at: generatedAt,
  };
  applyBaseline(block, baseline, scanned);
  const current = (block.items || []).filter((item) => item.change !== "resolved" && item.change !== "not compared");
  block.advisories = sortRows(current.concat((block.items || []).filter((item) => item.change === "resolved" || item.change === "not compared")));
  delete block.items;
  const changes = block.changes;
  const label = workspaceLabel({ network, level, rows: block.advisories, changes });
  return {
    run: { level, network, repos_scanned: scanned.size, label, generated_at: generatedAt },
    changes,
    not_scanned: notScanned,
    advisories: block.advisories.filter((item) => item.change !== "resolved"),
    resolved: block.advisories.filter((item) => item.change === "resolved" || item.change === "not compared"),
  };
}

function sortRows(rows) {
  return rows.slice().sort((a, b) => {
    const change = (a.change === "new" ? 0 : 1) - (b.change === "new" ? 0 : 1);
    if (change) return change;
    const sev = (SEVERITY_RANK[b.advisory_severity] || 0) - (SEVERITY_RANK[a.advisory_severity] || 0);
    if (sev) return sev;
    const scope = (SCOPE_RANK[b.scope_worst] || 0) - (SCOPE_RANK[a.scope_worst] || 0);
    if (scope) return scope;
    return (b.repo_count || 0) - (a.repo_count || 0);
  });
}

export function workspaceLabel({ network, level, rows, changes }) {
  if (!network) return `Level ${level} (offline), network off. Advisories not checked (--network not passed).`;
  const current = (rows || []).filter((row) => row.change !== "resolved" && row.change !== "not compared");
  if (!changes || changes.new == null) {
    return `Advisories checked. ${current.length} merged ${current.length === 1 ? "advisory" : "advisories"}. First run: no baseline, nothing to compare.`;
  }
  return `Advisories checked. ${current.length} merged ${current.length === 1 ? "advisory" : "advisories"}. ${changes.new} new, ${changes.resolved} resolved since ${String(changes.baseline).slice(0, 10)}.`;
}

export function meetsAdvisory(items, floor) {
  const rank = { low: 1, moderate: 2, high: 3, critical: 4 };
  const need = rank[floor];
  if (!need) return false;
  return (items || []).some((item) => item.change !== "resolved" && (rank[item.advisory_severity] || 0) >= need);
}

export function advisoryClause(block) {
  if (!block || block.checked === false) return "";
  const total = block.counts?.total ?? 0;
  const high = (block.counts?.by_severity?.critical || 0) + (block.counts?.by_severity?.high || 0);
  const highNote = high ? ` (${high} high)` : "";
  if (block.changes?.new == null) return `Advisories checked against OSV: ${total}${highNote}.`;
  return `Advisories checked against OSV: ${total}${highNote}. ${block.changes.new} new, ${block.changes.resolved} resolved.`;
}
