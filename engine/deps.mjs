// Dependency checks beyond the original npm deprecation probe.

const SUPERSEDED = [
  { ecosystem: "npm", name: "request", instead: "the runtime fetch API" },
  { ecosystem: "npm", name: "request-promise", instead: "the runtime fetch API" },
  { ecosystem: "npm", name: "request-promise-native", instead: "the runtime fetch API" },
  { ecosystem: "npm", name: "node-sass", instead: "sass" },
  { ecosystem: "npm", name: "tslint", instead: "typescript-eslint" },
  { ecosystem: "npm", name: "babel-eslint", instead: "@babel/eslint-parser" },
  { ecosystem: "npm", name: "gulp-util", instead: "the individual gulp utility packages" },
  { ecosystem: "npm", name: "nomnom", instead: "a maintained argument parser" },
  { ecosystem: "npm", name: "jade", instead: "pug" },
  { ecosystem: "npm", name: "istanbul", instead: "c8 or the built-in Node coverage" },
  { ecosystem: "npm", name: "protractor", instead: "a maintained browser runner" },
  { ecosystem: "npm", name: "phantomjs", instead: "a maintained browser runner" },
  { ecosystem: "npm", name: "phantomjs-prebuilt", instead: "a maintained browser runner" },
  { ecosystem: "npm", name: "node-uuid", instead: "uuid" },
  { ecosystem: "npm", name: "q", instead: "native promises" },
  { ecosystem: "npm", name: "mkdirp", instead: "fs.mkdir({ recursive: true })", polyfill: true, node: 10 },
  { ecosystem: "PyPI", name: "pycrypto", instead: "pycryptodome" },
  { ecosystem: "PyPI", name: "nose", instead: "pytest" },
  { ecosystem: "PyPI", name: "django-nose", instead: "pytest-django" },
  { ecosystem: "Go", name: "github.com/golang/protobuf", instead: "google.golang.org/protobuf" },
  { ecosystem: "Go", name: "github.com/pkg/errors", instead: "the standard errors package" },
  { ecosystem: "crates.io", name: "rustc-serialize", instead: "serde" },
  { ecosystem: "crates.io", name: "tempdir", instead: "tempfile" },
];

const POLYFILLS = [
  { name: "node-fetch", node: 18, instead: "global fetch" },
  { name: "node-fetch-native", node: 18, instead: "global fetch" },
  { name: "isomorphic-fetch", node: 18, instead: "global fetch" },
  { name: "whatwg-fetch", node: 18, instead: "global fetch" },
  { name: "abort-controller", node: 15, instead: "AbortController" },
  { name: "formdata-node", node: 18, instead: "FormData" },
  { name: "web-streams-polyfill", node: 18, instead: "the runtime streams" },
  { name: "object-assign", node: 4, instead: "Object.assign" },
];

export const OUTDATED_MONTHS = 18;

function finding(partial) {
  return {
    lane: "mechanical",
    severity: "medium",
    confidence: 1,
    lines: "1",
    evidence: "",
    suggested_update: "",
    age_days: null,
    surface: "deps",
    ...partial,
  };
}

function lineOf(text, needle) {
  const index = text.indexOf(needle);
  if (index < 0) return 1;
  return text.slice(0, index).split(/\r?\n/).length;
}

export function minimumNode(spec) {
  const text = String(spec || "").trim();
  if (!text) return null;
  const parts = text.split("||").map((part) => part.trim());
  let min = null;
  for (const part of parts) {
    const match = part.match(/(?:>=|~|\^|v)?\s*(\d{1,2})/);
    if (!match) continue;
    const major = Number(match[1]);
    if (part.startsWith("<") || part.startsWith(">")) continue;
    min = min == null ? major : Math.min(min, major);
  }
  const exact = text.match(/^v?(\d{2})(?:\.\d+)?$/);
  if (exact) return Number(exact[1]);
  return min;
}

function manifestDeps(file) {
  const out = [];
  if (file.path.endsWith("package.json")) {
    try {
      const json = JSON.parse(file.text);
      for (const [section, scope] of [["dependencies", "runtime"], ["devDependencies", "dev"], ["optionalDependencies", "runtime"]]) {
        for (const [name, version] of Object.entries(json[section] || {})) {
          if (typeof version === "string") out.push({ ecosystem: "npm", name, version, scope, file: file.path, text: file.text });
        }
      }
      if (typeof json.engines?.node === "string") out.node = json.engines.node;
    } catch {
      /* invalid package.json is ignored */
    }
  }
  if (file.path.endsWith("pyproject.toml") || /requirements.*\.txt$/.test(file.path)) {
    for (const match of file.text.matchAll(/^\s*([A-Za-z0-9_.-]+)\s*(?:==|>=|~=)?\s*["']?([0-9][^"'\s#]*)?/gm)) {
      if (!match[1] || match[1] === "python" || match[1] === "requires-python") continue;
      out.push({ ecosystem: "PyPI", name: match[1], version: match[2] || "", scope: "runtime", file: file.path, text: file.text });
    }
  }
  if (file.path.endsWith("go.mod")) {
    for (const match of file.text.matchAll(/^\s*([A-Za-z0-9./_-]+)\s+v(\S+)/gm)) {
      out.push({ ecosystem: "Go", name: match[1], version: "v" + match[2], scope: "runtime", file: file.path, text: file.text });
    }
  }
  if (file.path.endsWith("Cargo.toml")) {
    let section = "";
    for (const raw of file.text.split(/\r?\n/)) {
      const header = raw.trim().match(/^\[([^\]]+)\]$/);
      if (header) {
        section = header[1];
        continue;
      }
      const dep = raw.match(/^([A-Za-z0-9_-]+)\s*=\s*"?([^"\s]+)"?/);
      if (!dep) continue;
      if (section === "dependencies" || section.endsWith(".dependencies") || section === "dev-dependencies") {
        out.push({
          ecosystem: "crates.io",
          name: dep[1],
          version: dep[2],
          scope: section.includes("dev") ? "dev" : "runtime",
          file: file.path,
          text: file.text,
        });
      }
    }
  }
  return out;
}

export function runDepChecks({ files, enabled }) {
  const allow = (id) => !enabled || enabled.has(id);
  const out = [];
  let nodeSpec = null;
  for (const file of files) {
    if (!file.path.endsWith("package.json")) continue;
    try {
      nodeSpec = JSON.parse(file.text).engines?.node || nodeSpec;
    } catch {
      /* ignore */
    }
  }
  const nodeMin = minimumNode(nodeSpec);
  for (const file of files) {
    for (const dep of manifestDeps(file)) {
      if (allow("superseded-deps")) {
        const row = SUPERSEDED.find((item) => item.ecosystem === dep.ecosystem && item.name === dep.name && !item.polyfill);
        if (row) {
          out.push(finding({
            check: "superseded-deps",
            file: dep.file,
            lines: String(lineOf(dep.text, dep.name)),
            title: `${dep.name} is superseded`,
            evidence: `${dep.ecosystem} package ${dep.name} is abandoned or replaced. The current approach is ${row.instead}.`,
            suggested_update: `Replace ${dep.name} with ${row.instead}.`,
          }));
        }
      }
      if (allow("unneeded-polyfill") && dep.ecosystem === "npm" && nodeMin != null) {
        const poly = POLYFILLS.find((item) => item.name === dep.name);
        const mkdirp = SUPERSEDED.find((item) => item.polyfill && item.name === dep.name);
        const rule = poly || (mkdirp && nodeMin >= mkdirp.node ? { instead: mkdirp.instead, node: mkdirp.node } : null);
        if (poly && nodeMin >= poly.node) {
          out.push(finding({
            check: "unneeded-polyfill",
            file: dep.file,
            severity: "low",
            lines: String(lineOf(dep.text, dep.name)),
            title: `${dep.name} is unnecessary on Node ${nodeMin}`,
            evidence: `engines.node allows Node ${nodeMin} or newer, which already ships ${poly.instead}.`,
            suggested_update: `Drop ${dep.name} and use ${poly.instead}.`,
          }));
        } else if (rule && !poly) {
          out.push(finding({
            check: "unneeded-polyfill",
            file: dep.file,
            severity: "low",
            lines: String(lineOf(dep.text, dep.name)),
            title: `${dep.name} is unnecessary on Node ${nodeMin}`,
            evidence: `engines.node allows Node ${nodeMin} or newer. ${rule.instead} covers what ${dep.name} did.`,
            suggested_update: `Drop ${dep.name} and use ${rule.instead}.`,
          }));
        }
      }
    }
  }
  return out;
}

function githubRepo(url) {
  if (!url) return null;
  const text = typeof url === "string" ? url : url.url || "";
  const match = String(text).match(/github\.com[:/]([^/\s]+)\/([^/#\s]+)/i);
  if (!match) return null;
  return `${match[1]}/${match[2].replace(/\.git$/, "")}`;
}

async function getJson(fetchImpl, url) {
  const res = await fetchImpl(url, { headers: { accept: "application/vnd.github+json" } });
  if (!res.ok) {
    const error = new Error("registry " + res.status);
    error.status = res.status;
    throw error;
  }
  return res.json();
}

function monthsBetween(then, now) {
  const a = new Date(then);
  if (Number.isNaN(a.getTime())) return null;
  return (now.getTime() - a.getTime()) / (30.44 * 86_400_000);
}

function major(version) {
  const match = String(version).replace(/^v/, "").match(/(\d+)/);
  return match ? Number(match[1]) : null;
}

export async function runDepNetwork({ files, fetchImpl, enabled, now = new Date() }) {
  const allow = (id) => !enabled || enabled.has(id);
  const out = [];
  let githubStopped = false;
  const seenArchive = new Set();
  for (const file of files) {
    for (const dep of manifestDeps(file)) {
      if (dep.ecosystem === "npm" && (allow("archived-deps") || allow("outdated-deps"))) {
        try {
          const body = await getJson(fetchImpl, "https://registry.npmjs.org/" + encodeURIComponent(dep.name));
          const latest = body["dist-tags"]?.latest;
          const deprecated = latest ? body.versions?.[latest]?.deprecated : null;
          if (allow("archived-deps") && typeof deprecated === "string" && deprecated) {
            out.push(finding({
              check: "archived-deps",
              file: dep.file,
              lines: String(lineOf(dep.text, dep.name)),
              title: `${dep.name} is deprecated on npm`,
              evidence: deprecated.slice(0, 300),
              suggested_update: `Replace ${dep.name}. npm marks ${latest} deprecated.`,
            }));
          }
          if (allow("archived-deps") && !githubStopped) {
            const repo = githubRepo(body.repository);
            if (repo && !seenArchive.has(repo)) {
              seenArchive.add(repo);
              try {
                const meta = await getJson(fetchImpl, "https://api.github.com/repos/" + repo);
                if (meta.archived) {
                  out.push(finding({
                    check: "archived-deps",
                    file: dep.file,
                    lines: String(lineOf(dep.text, dep.name)),
                    title: `${dep.name} upstream repository is archived`,
                    evidence: `github.com/${repo} is archived.`,
                    suggested_update: `Replace ${dep.name}. Its upstream repository is archived.`,
                  }));
                }
              } catch (err) {
                if (err.status === 403 || err.status === 429) githubStopped = true;
              }
            }
          }
          if (allow("outdated-deps") && latest) {
            const declaredMajor = major(dep.version);
            const latestMajor = major(latest);
            const published = body.time?.[latest];
            const months = published ? monthsBetween(published, now) : null;
            const behind = declaredMajor != null && latestMajor != null && latestMajor - declaredMajor >= 1;
            const stalePublish = months != null && months >= OUTDATED_MONTHS;
            if (behind || stalePublish) {
              const bits = [];
              if (behind) bits.push(`${latestMajor - declaredMajor} major ${latestMajor - declaredMajor === 1 ? "version" : "versions"} behind ${latest}`);
              if (stalePublish) bits.push(`last published ${Math.floor(months)} months ago`);
              out.push(finding({
                check: "outdated-deps",
                file: dep.file,
                severity: "low",
                lines: String(lineOf(dep.text, dep.name)),
                title: `${dep.name} is ${bits.join(" and ")}`,
                evidence: `Declared ${dep.version}. Latest npm release is ${latest}.`,
                suggested_update: `Review ${dep.name}@${latest} before the next upgrade.`,
              }));
            }
          }
        } catch {
          /* a registry miss is not a finding */
        }
      }
      if (dep.ecosystem === "PyPI" && (allow("archived-deps") || allow("outdated-deps"))) {
        try {
          const body = await getJson(fetchImpl, "https://pypi.org/pypi/" + encodeURIComponent(dep.name) + "/json");
          const info = body.info || {};
          const classifiers = info.classifiers || [];
          if (allow("archived-deps") && classifiers.some((item) => /Inactive|7 - Inactive/i.test(item))) {
            out.push(finding({
              check: "archived-deps",
              file: dep.file,
              lines: String(lineOf(dep.text, dep.name)),
              title: `${dep.name} is marked inactive on PyPI`,
              evidence: "PyPI classifiers include an inactive development status.",
              suggested_update: `Replace ${dep.name}.`,
            }));
          }
          if (allow("outdated-deps") && info.version) {
            const declaredMajor = major(dep.version);
            const latestMajor = major(info.version);
            if (declaredMajor != null && latestMajor != null && latestMajor - declaredMajor >= 1) {
              out.push(finding({
                check: "outdated-deps",
                file: dep.file,
                severity: "low",
                lines: String(lineOf(dep.text, dep.name)),
                title: `${dep.name} is ${latestMajor - declaredMajor} major versions behind ${info.version}`,
                evidence: `Declared ${dep.version}. Latest PyPI release is ${info.version}.`,
                suggested_update: `Review ${dep.name} ${info.version}.`,
              }));
            }
          }
        } catch {
          /* ignore */
        }
      }
      if (dep.ecosystem === "crates.io" && allow("outdated-deps")) {
        try {
          const body = await getJson(fetchImpl, "https://crates.io/api/v1/crates/" + encodeURIComponent(dep.name));
          const latest = body.crate?.newest_version || body.crate?.max_version;
          const declaredMajor = major(dep.version);
          const latestMajor = major(latest);
          if (latest && declaredMajor != null && latestMajor != null && latestMajor - declaredMajor >= 1) {
            out.push(finding({
              check: "outdated-deps",
              file: dep.file,
              severity: "low",
              lines: String(lineOf(dep.text, dep.name)),
              title: `${dep.name} is ${latestMajor - declaredMajor} major versions behind ${latest}`,
              evidence: `Declared ${dep.version}. Latest crates.io release is ${latest}.`,
              suggested_update: `Review ${dep.name} ${latest}.`,
            }));
          }
        } catch {
          /* ignore */
        }
      }
    }
  }
  return out;
}
