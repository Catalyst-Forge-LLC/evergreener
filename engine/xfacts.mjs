// Offline xFacts label checks. Does not recompute AppFacts inputs_fingerprint.

import crypto from "node:crypto";

const APP_FACTS = "APP_FACTS.md";
const FEATURE_FACTS = "FEATURE_FACTS.md";
const FEATURE_MANIFEST = ".featurefacts/manifest.json";
const FEATURE_SURFACES = ".featurefacts/surfaces.json";
const STATUSES = new Set(["active", "maintenance", "archived", "experimental"]);
const PUBLIC_LICENSES = new Set(["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "MPL-2.0", "0BSD", "Unlicense"]);

function finding(partial) {
  return {
    lane: "mechanical",
    severity: "medium",
    confidence: 1,
    lines: "1",
    evidence: "",
    suggested_update: "",
    age_days: null,
    surface: "docs",
    ...partial,
  };
}

function baseName(rel) {
  return String(rel).split("/").pop();
}

function unquote(value) {
  const text = String(value ?? "").trim();
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) return text.slice(1, -1);
  return text;
}

/** Frontmatter plus a small YAML subset: maps, nested maps, and lists of maps. */
export function parseFrontmatter(text) {
  const raw = String(text ?? "").replace(/^\uFEFF/, "");
  if (!raw.startsWith("---")) return null;
  const end = raw.indexOf("\n---", 3);
  if (end < 0) return null;
  const yaml = raw.slice(raw.indexOf("\n") + 1, end);
  const body = raw.slice(end + 4).replace(/^\r?\n/, "");
  return { data: parseYamlSubset(yaml), body };
}

function parseYamlSubset(text) {
  const root = {};
  const stack = [{ indent: -1, value: root, key: null }];
  for (const raw of String(text).split(/\r?\n/)) {
    if (!raw.trim() || /^\s*#/.test(raw)) continue;
    const indent = raw.match(/^ */)[0].length;
    const line = raw.trim();
    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
    if (line.startsWith("- ")) {
      const top = stack[stack.length - 1];
      if (top.value && typeof top.value === "object" && !Array.isArray(top.value) && Object.keys(top.value).length === 0 && stack.length > 1) {
        stack.pop();
      }
      const frame = stack[stack.length - 1];
      if (!frame.key || !frame.value || typeof frame.value !== "object") continue;
      if (!Array.isArray(frame.value[frame.key])) frame.value[frame.key] = [];
      const item = {};
      frame.value[frame.key].push(item);
      const split = splitKey(line.slice(2).trim());
      if (split?.val != null) item[split.key] = coerce(split.val);
      stack.push({ indent, value: item, key: split?.key ?? null });
      continue;
    }
    const frame = stack[stack.length - 1];
    const split = splitKey(line);
    if (!split || !frame.value || Array.isArray(frame.value)) continue;
    frame.key = split.key;
    if (split.val == null) {
      frame.value[split.key] = {};
      stack.push({ indent, value: frame.value[split.key], key: null });
    } else frame.value[split.key] = coerce(split.val);
  }
  return root;
}

function splitKey(line) {
  const at = line.indexOf(":");
  if (at <= 0) return null;
  const key = unquote(line.slice(0, at).trim());
  const rest = line.slice(at + 1).trim();
  if (!key) return null;
  return { key, val: rest === "" || rest === "|" || rest === ">" ? null : rest };
}

function coerce(value) {
  const text = unquote(value);
  if (text === "true") return true;
  if (text === "false") return false;
  if (text === "null" || text === "~") return null;
  if (text === "{}") return {};
  if (text === "[]") return [];
  return text;
}

function byPath(files) {
  return new Map(files.map((file) => [file.path, file]));
}

function readJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const ANCILLARY_DIRS = new Set([
  "site", "sites", "docs", "doc", "documentation", "website", "www",
  "examples", "example", "fixtures", "fixture", "tests", "test",
  "testdata", "__fixtures__", "e2e", "demos", "demo", "playground",
]);

/** Root and workspace manifests are the app version. A nested site or docs package is not. */
function countsForAppVersion(rel) {
  const dirs = String(rel || "").replace(/\\/g, "/").split("/").slice(0, -1);
  return !dirs.some((part) => ANCILLARY_DIRS.has(part));
}

function manifestVersions(files) {
  const versions = [];
  const deps = [];
  for (const file of files) {
    if (baseName(file.path) === "package.json") {
      const json = readJson(file.text);
      if (!json) continue;
      if (typeof json.version === "string") versions.push({ file: file.path, version: json.version });
      for (const section of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
        for (const [name, spec] of Object.entries(json[section] || {})) {
          if (typeof spec === "string") deps.push({ ecosystem: "npm", name, spec, file: file.path });
        }
      }
    }
    if (baseName(file.path) === "pyproject.toml") {
      const version = file.text.match(/^\s*version\s*=\s*"([^"]+)"/m);
      if (version) versions.push({ file: file.path, version: version[1] });
      for (const match of file.text.matchAll(/^\s*"?([A-Za-z0-9_.-]+)"?\s*(?:==|>=|~=)?\s*"?([0-9][^"'\s#]*)?/gm)) {
        if (match[1] === "version" || match[1] === "python") continue;
        if (match[2]) deps.push({ ecosystem: "PyPI", name: match[1], spec: match[2], file: file.path });
      }
    }
    if (baseName(file.path) === "Cargo.toml") {
      let section = "";
      for (const raw of file.text.split(/\r?\n/)) {
        const header = raw.trim().match(/^\[([^\]]+)\]$/);
        if (header) {
          section = header[1];
          continue;
        }
        if (section === "package") {
          const version = raw.match(/^\s*version\s*=\s*"([^"]+)"/);
          if (version) versions.push({ file: file.path, version: version[1] });
        }
        if (section === "dependencies" || section.endsWith(".dependencies")) {
          const dep = raw.match(/^([A-Za-z0-9_-]+)\s*=\s*"?([^"\s]+)"?/);
          if (dep) deps.push({ ecosystem: "crates.io", name: dep[1], spec: dep[2], file: file.path });
        }
      }
    }
    if (baseName(file.path) === "go.mod") {
      for (const match of file.text.matchAll(/^\s*([A-Za-z0-9./_-]+)\s+v(\S+)/gm)) {
        deps.push({ ecosystem: "Go", name: match[1], spec: "v" + match[2], file: file.path });
      }
    }
  }
  return { versions, deps };
}

function majorOf(spec) {
  const match = String(spec ?? "").replace(/^v/, "").match(/(\d+)/);
  return match ? Number(match[1]) : null;
}

function normalizeVersion(value) {
  return String(value ?? "").trim().replace(/^v/, "");
}

function normalizeLicense(value) {
  return String(value ?? "").trim().replace(/^["']|["']$/g, "");
}

function licenseInText(text) {
  const head = String(text ?? "").slice(0, 1500);
  if (/Apache License/i.test(head)) return "Apache-2.0";
  if (/\bMIT License\b|\bPermission is hereby granted, free of charge\b/.test(head)) return "MIT";
  if (/\bISC License\b/.test(head)) return "ISC";
  if (/BSD 3-Clause/i.test(head)) return "BSD-3-Clause";
  if (/BSD 2-Clause/i.test(head)) return "BSD-2-Clause";
  if (/Mozilla Public License/i.test(head)) return "MPL-2.0";
  const spdx = head.match(/SPDX-License-Identifier:\s*([A-Za-z0-9.\-+]+)/);
  return spdx ? spdx[1] : null;
}

function declaredMajor(item) {
  if (typeof item?.version === "string") return majorOf(item.version);
  const purpose = String(item?.purpose ?? "");
  const match = purpose.match(/(?:@|v)(\d+)\b|\b(\d+)\.x\b/i);
  if (!match) return null;
  return Number(match[1] || match[2]);
}

function depMatches(item, deps) {
  const registry = String(item.registry ?? "").toLowerCase();
  return deps.filter((dep) => {
    if (dep.name !== item.name) return false;
    if (!registry) return true;
    if (registry === "npm") return dep.ecosystem === "npm";
    if (registry === "pypi") return dep.ecosystem === "PyPI";
    if (registry === "cargo") return dep.ecosystem === "crates.io";
    if (registry === "go") return dep.ecosystem === "Go";
    return true;
  });
}

function xfactsOptions(config) {
  const block = config?.xfacts && typeof config.xfacts === "object" ? config.xfacts : {};
  const expect = Array.isArray(block.expect) ? block.expect.map((item) => String(item).toLowerCase()) : [];
  const days = Number(block.generated_max_age_days);
  return { expectApp: expect.includes("appfacts"), maxAge: Number.isFinite(days) && days >= 0 ? days : 180 };
}

function ageDays(iso, now) {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return null;
  return Math.floor((now.getTime() - then.getTime()) / 86_400_000);
}

function commitsSince(dates, day) {
  return Object.values(dates || {}).some((iso) => String(iso).slice(0, 10) > day);
}

function sha256(text) {
  return crypto.createHash("sha256").update(String(text), "utf8").digest("hex");
}

function isTestPath(rel) {
  return /(^|\/)(tests?|__tests__|fixtures|e2e)\//.test(rel) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(rel);
}

function commandExists(files, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`\\.command\\(\\s*['"\`]${escaped}['"\`]|===\\s*['"\`]${escaped}['"\`]|case\\s+['"\`]${escaped}['"\`]`);
  return files.some((file) => !isTestPath(file.path) && /\.(mjs|cjs|js|ts|tsx)$/.test(file.path) && re.test(file.text));
}

function binsOf(files) {
  const bins = new Map();
  for (const file of files) {
    if (baseName(file.path) !== "package.json") continue;
    const json = readJson(file.text);
    if (!json?.bin) continue;
    const map = typeof json.bin === "string" ? { [json.name || "cli"]: json.bin } : json.bin;
    for (const [name, target] of Object.entries(map)) bins.set(name, { target: String(target), file: file.path });
  }
  return bins;
}

function svelteRef(rel) {
  const norm = rel.replace(/\\/g, "/");
  const at = norm.indexOf("/routes/");
  if (at < 0 && !norm.startsWith("routes/")) return null;
  const rest = at >= 0 ? norm.slice(at + "/routes/".length) : norm.slice("routes/".length);
  if (!/\+(?:(?:server|page)(?:\.server)?\.(?:ts|js)|page\.svelte)$/.test(rest)) return null;
  const route = rest
    .replace(/\/?\+(?:(?:server|page)(?:\.server)?\.(?:ts|js)|page\.svelte)$/, "")
    .replace(/(^|\/)\([^/]+\)(?=\/|$)/g, "$1")
    .replace(/\/+/g, "/")
    .replace(/^\/|\/$/g, "");
  return route ? `/${route}` : "/";
}

function nextRef(rel) {
  const norm = rel.replace(/\\/g, "/");
  if (!/\/route\.(?:ts|js)$/.test(norm) && !norm.startsWith("app/")) return null;
  const at = norm.startsWith("app/") ? 0 : norm.indexOf("/app/") + 1;
  if (at < 0 || (!norm.startsWith("app/") && at === 0)) return null;
  const route = norm
    .slice(at + 4)
    .replace(/\/?route\.(?:ts|js)$/, "")
    .replace(/(^|\/)\([^/]+\)(?=\/|$)/g, "$1")
    .replace(/\/+/g, "/")
    .replace(/^\/|\/$/g, "");
  return route ? `/${route}` : "/";
}

function routeExists(files, ref, locatorPath) {
  if (locatorPath && files.some((file) => file.path === locatorPath)) return true;
  return files.some((file) => svelteRef(file.path) === ref || nextRef(file.path) === ref);
}

export function runXFacts({ files, dates = {}, now = new Date(), enabled, config = {}, pinned = [] }) {
  const allow = (id) => !enabled || enabled.has(id);
  const pinnedSet = new Set(pinned);
  const out = [];
  const options = xfactsOptions(config);
  const paths = byPath(files);
  const facts = paths.get(APP_FACTS);
  const { versions, deps } = manifestVersions(files);

  if (allow("xfacts-label-drift") && !facts && options.expectApp && !pinnedSet.has(APP_FACTS)) {
    out.push(finding({
      check: "xfacts-label-drift",
      file: APP_FACTS,
      severity: "info",
      title: "APP_FACTS.md is missing",
      evidence: "evergreener.config.json sets xfacts.expect to include appfacts, and APP_FACTS.md is not a tracked file.",
      suggested_update: "Add APP_FACTS.md at the repo root, or remove appfacts from xfacts.expect.",
    }));
  }

  if (allow("xfacts-label-drift") && facts && !pinnedSet.has(facts.path)) {
    const parsed = parseFrontmatter(facts.text);
    if (!parsed) {
      out.push(finding({
        check: "xfacts-label-drift",
        file: facts.path,
        title: "APP_FACTS.md frontmatter could not be parsed",
        evidence: "The file does not start with a closed YAML frontmatter block.",
        suggested_update: "Regenerate APP_FACTS.md so the frontmatter is the source of truth.",
      }));
    } else {
      const data = parsed.data || {};
      const comparable = versions.filter((item) => countsForAppVersion(item.file));
      if (typeof data.version === "string" && comparable.length) {
        const want = normalizeVersion(data.version);
        const mismatches = comparable.filter((item) => normalizeVersion(item.version) !== want);
        if (mismatches.length) {
          out.push(finding({
            check: "xfacts-label-drift",
            file: facts.path,
            title: `APP_FACTS version ${data.version} does not match the package manifest`,
            lines: "1",
            evidence: mismatches.map((item) => `${item.file} is ${item.version}`).join("; ") + `.`,
            suggested_update: `Set version to the manifest version, or regenerate the label.`,
          }));
        }
      }
      const listed = Array.isArray(data.key_dependencies) ? data.key_dependencies : [];
      for (const item of listed) {
        if (!item || typeof item.name !== "string") continue;
        const hits = depMatches(item, deps);
        if (!hits.length) {
          out.push(finding({
            check: "xfacts-label-drift",
            file: facts.path,
            title: `key dependency ${item.name} is not in the manifests`,
            evidence: `${item.name} is listed in APP_FACTS.md and does not appear in package.json, pyproject.toml, Cargo.toml, or go.mod.`,
            suggested_update: `Remove ${item.name} from key_dependencies, or add it back to the manifest.`,
          }));
          continue;
        }
        const wantMajor = declaredMajor(item);
        if (wantMajor == null) continue;
        const majors = hits.map((hit) => majorOf(hit.spec)).filter((n) => n != null);
        if (majors.length && majors.every((major) => major !== wantMajor)) {
          out.push(finding({
            check: "xfacts-label-drift",
            file: facts.path,
            severity: "low",
            title: `${item.name} major does not match the manifest`,
            evidence: `APP_FACTS.md describes major ${wantMajor}. Manifests declare ${hits.map((hit) => hit.spec).join(", ")}.`,
            suggested_update: `Update the ${item.name} entry, or regenerate APP_FACTS.md. inputs_fingerprint is not recomputed here.`,
          }));
        }
      }
      if (typeof data.license === "string") {
        const label = normalizeLicense(data.license);
        const pkg = [...paths.values()].find((file) => baseName(file.path) === "package.json");
        const pkgJson = pkg ? readJson(pkg.text) : null;
        const declared = typeof pkgJson?.license === "string" ? normalizeLicense(pkgJson.license) : null;
        if (declared && label !== "UNKNOWN" && declared !== "UNKNOWN" && declared !== label) {
          out.push(finding({
            check: "xfacts-label-drift",
            file: facts.path,
            title: `APP_FACTS license ${label} does not match package.json`,
            evidence: `package.json license is ${declared}.`,
            suggested_update: `Make the label license match package.json, or change the package license.`,
          }));
        }
        const licenseFile = [...paths.values()].find((file) => /^LICENSE(\..*)?$/i.test(baseName(file.path)));
        const spdx = licenseFile ? licenseInText(licenseFile.text) : null;
        if (spdx && label !== "UNKNOWN" && spdx !== label) {
          out.push(finding({
            check: "xfacts-label-drift",
            file: facts.path,
            title: `APP_FACTS license ${label} does not match ${licenseFile.path}`,
            evidence: `${licenseFile.path} reads as ${spdx}.`,
            suggested_update: `Align the label license with ${licenseFile.path}.`,
          }));
        }
        if (pkgJson?.private === true && PUBLIC_LICENSES.has(label)) {
          out.push(finding({
            check: "xfacts-label-drift",
            file: facts.path,
            title: `APP_FACTS license ${label} contradicts package.json private`,
            evidence: "package.json sets private to true, and the label names a public SPDX license.",
            suggested_update: "Set the label license to UNLICENSED, or stop marking the package private.",
          }));
        }
      }
      if (typeof data.status === "string" && !STATUSES.has(data.status)) {
        out.push(finding({
          check: "xfacts-label-drift",
          file: facts.path,
          title: `APP_FACTS status ${data.status} is not a known status`,
          evidence: "AppFacts status is one of active, maintenance, archived, experimental.",
          suggested_update: "Set status to one of those four values.",
        }));
      }
      const generated = data.generated && typeof data.generated === "object" ? data.generated : null;
      const day = typeof generated?.date === "string" ? generated.date.slice(0, 10) : null;
      if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
        const age = ageDays(day, now);
        if (age != null && age > options.maxAge && commitsSince(dates, day)) {
          out.push(finding({
            check: "xfacts-label-drift",
            file: facts.path,
            severity: "low",
            title: `APP_FACTS generated.date ${day} is older than ${options.maxAge} days`,
            evidence: `The label was generated on ${day}, ${age} days before this scan, and a tracked file has a commit after that date. inputs_fingerprint was not recomputed.`,
            suggested_update: "Regenerate APP_FACTS.md. The fingerprint check belongs to the AppFacts generator, not this scan.",
            age_days: age,
          }));
        }
      }
    }
  }

  const feature = paths.get(FEATURE_FACTS);
  if (allow("featurefacts-drift") && feature && !pinnedSet.has(feature.path)) {
    const manifest = paths.get(FEATURE_MANIFEST);
    if (!manifest) {
      out.push(finding({
        check: "featurefacts-drift",
        file: feature.path,
        title: "FEATURE_FACTS.md has no .featurefacts/manifest.json",
        evidence: "A map-backed label needs the register manifest. The manifest is missing from the tracked files.",
        suggested_update: "Regenerate the FeatureFacts register so .featurefacts/manifest.json is committed next to the label.",
      }));
    } else {
      const parsed = parseFrontmatter(feature.text);
      const manifestJson = readJson(manifest.text);
      const labelHash = parsed?.data?.generated?.projection_fingerprint;
      const manifestHash = manifestJson?.fingerprints?.projection;
      const recorded = Array.isArray(manifestJson?.artifacts)
        ? manifestJson.artifacts.find((item) => item?.path === FEATURE_FACTS || String(item?.path || "").endsWith("/" + FEATURE_FACTS))
        : null;
      const actual = sha256(feature.text);
      const hashDrift = typeof labelHash === "string" && typeof manifestHash === "string" && labelHash !== manifestHash;
      const byteDrift = recorded?.sha256 && recorded.sha256 !== actual;
      if (hashDrift || byteDrift) {
        const bits = [];
        if (hashDrift) bits.push("generated.projection_fingerprint does not match fingerprints.projection");
        if (byteDrift) bits.push("the label bytes do not match the manifest artifact sha256");
        out.push(finding({
          check: "featurefacts-drift",
          file: feature.path,
          title: "FEATURE_FACTS.md was not regenerated with the register",
          evidence: bits.join("; ") + ". Dates are not compared: the manifest is written after the label.",
          suggested_update: "Run the FeatureFacts report so the label and manifest.json are one generation.",
        }));
      }
    }
    const surfacesFile = paths.get(FEATURE_SURFACES);
    const surfaces = surfacesFile ? readJson(surfacesFile.text) : null;
    const listed = Array.isArray(surfaces?.surfaces) ? surfaces.surfaces : [];
    const bins = binsOf(files);
    const tracked = new Set(files.map((file) => file.path));
    for (const surface of listed) {
      if (!surface || (surface.kind !== "command" && surface.kind !== "route")) continue;
      const ref = String(surface.ref ?? "");
      if (surface.kind === "command" && ref.startsWith("bin ")) {
        const name = ref.slice(4).trim();
        const bin = bins.get(name);
        const target = bin ? bin.target.replace(/^\.\//, "") : null;
        if (!bin || (target && target.includes("/") && !tracked.has(target) && !tracked.has(target.replace(/\\/g, "/")))) {
          out.push(finding({
            check: "featurefacts-drift",
            file: feature.path,
            title: `Listed bin ${name} is not in package.json`,
            evidence: bin ? `package.json bin ${name} points at ${target}, which is not tracked.` : `Surfaces list bin ${name}, and no package.json bin uses that name.`,
            suggested_update: `Restore the ${name} bin, or regenerate the FeatureFacts register.`,
          }));
        }
        continue;
      }
      if (surface.kind === "command" && ref && !commandExists(files, ref)) {
        const locator = surface.locator?.path;
        if (locator && tracked.has(locator) && files.some((file) => file.path === locator && file.text.includes(ref))) continue;
        out.push(finding({
          check: "featurefacts-drift",
          file: feature.path,
          title: `Listed command ${ref} is not in the code`,
          evidence: `The register lists command ${ref}. No package script parser in tracked non-test sources names it.`,
          suggested_update: `Restore the ${ref} command, or remove it from the register and regenerate FEATURE_FACTS.md.`,
        }));
      }
      if (surface.kind === "route" && ref.startsWith("/")) {
        if (!routeExists(files, ref, surface.locator?.path)) {
          out.push(finding({
            check: "featurefacts-drift",
            file: feature.path,
            title: `Listed route ${ref} is not in the code`,
            evidence: "No tracked SvelteKit routes file or Next.js app route still serves this path, and the recorded locator is gone.",
            suggested_update: `Restore ${ref}, or regenerate the FeatureFacts register.`,
          }));
        }
      }
    }
  }

  return out;
}
