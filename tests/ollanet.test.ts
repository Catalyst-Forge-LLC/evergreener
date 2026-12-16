import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  chooseModel,
  cliFailureContinues,
  modelRejectsTools,
  selectToolModel,
  commandInvocation,
  defaultGlobalRoots,
  discoverModels,
  resolveGlobalModule,
  runCliCandidates,
  specifierFor,
} from "../engine/ollanet-bridge.mjs";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function missingImport(specifier: string) {
  if (specifier === "ollanet") {
    const err = new Error("Cannot find package 'ollanet'");
    (err as NodeJS.ErrnoException).code = "ERR_MODULE_NOT_FOUND";
    throw err;
  }
  return import(specifier);
}

describe("model choice", () => {
  const servers = [
    {
      hostname: "this-machine",
      endpoint: "http://127.0.0.1:11434",
      backend: "ollama",
      self: true,
      source: "self",
      modelInfo: [
        { name: "nomic-embed-text", context: 8192, capabilities: ["embedding"] },
        { name: "small-instruct", context: 4096, capabilities: ["chat"] },
      ],
    },
    {
      hostname: "my-macbook",
      endpoint: "http://my-macbook:8000",
      backend: "openai",
      self: false,
      source: "config",
      modelInfo: [
        { name: "bge-reranker", context: 8192, capabilities: ["rerank"] },
        { name: "vision-only", context: 8192, capabilities: ["vision"] },
        { name: "qwen-instruct", context: 32768, capabilities: ["chat"] },
        { name: "qwen-base", context: 131072, capabilities: [] },
      ],
    },
  ];

  it("skips embedding, rerank, and vision-only models", () => {
    const choice = chooseModel(servers, {});
    expect(choice?.model).toBe("qwen-instruct");
    expect(choice?.endpoint).toBe("http://my-macbook:8000");
  });

  it("prefers the configured list, then a configured host and a larger context", () => {
    const preferred = chooseModel(servers, { prefer: ["small-instruct", "qwen-instruct"] });
    expect(preferred?.model).toBe("small-instruct");
    const hosted = chooseModel(servers, { configuredHost: "my-macbook" });
    expect(hosted?.model).toBe("qwen-instruct");
    const localOnly = chooseModel([servers[0]], {});
    expect(localOnly?.model).toBe("small-instruct");
  });

  it("still returns a model the user named", () => {
    const choice = chooseModel(servers, { explicit: "nomic-embed-text" });
    expect(choice?.model).toBe("nomic-embed-text");
  });

  it("skips text-to-speech names and prefers a model that advertises tools", () => {
    const choice = chooseModel([
      {
        hostname: "this-machine",
        endpoint: "http://127.0.0.1:11434",
        backend: "ollama",
        self: true,
        source: "self",
        modelInfo: [
          { name: "gemma3n:e4b", context: 8192, capabilities: [] },
          { name: "gemma4", context: 8192, capabilities: ["completion"] },
        ],
      },
      {
        hostname: "mac",
        endpoint: "http://mac:8000",
        backend: "openai",
        self: false,
        source: "config",
        modelInfo: [
          { name: "macos-say", capabilities: ["tts"] },
          { name: "qwen4", context: 32768, capabilities: ["completion", "tools"] },
        ],
      },
    ], {});
    expect(choice?.model).toBe("qwen4");
    expect(choice?.endpoint).toBe("http://mac:8000");
  });

  it("probes past a model that rejects tool calls", async () => {
    const seen: string[] = [];
    const choice = await selectToolModel(
      [{
        endpoint: "http://127.0.0.1:11434",
        backend: "ollama",
        self: true,
        source: "self",
        modelInfo: [{ name: "gemma3n:e4b" }, { name: "qwen3.5:9b" }],
      }],
      {},
      async (candidate: { model: string }) => {
        seen.push(candidate.model);
        return candidate.model.startsWith("qwen");
      },
    );
    expect(seen).toEqual(["gemma3n:e4b", "qwen3.5:9b"]);
    expect(choice?.model).toBe("qwen3.5:9b");
    expect(modelRejectsTools(400, '{"error":{"message":"registry.ollama.ai/library/gemma3n:e4b does not support tools"}}')).toBe(true);
    expect(modelRejectsTools(400, "model not found")).toBe(false);
  });
});

describe("ollanet loading", () => {
  it("uses a local import before global lookup or the CLI", async () => {
    let rooted = false;
    let cli = false;
    const found = await discoverModels({
      importModule: async () => ({
        scanNetwork: async () => ({ servers: [{ hostname: "self", endpoint: "http://127.0.0.1:11434", backend: "ollama", self: true, models: [{ name: "demo-instruct" }] }] }),
      }),
      globalRoots: () => {
        rooted = true;
        return [];
      },
      runCli: async () => {
        cli = true;
        return "{}";
      },
    });
    expect(found.method).toBe("import");
    expect(found.available).toBe(true);
    expect(rooted).toBe(false);
    expect(cli).toBe(false);
    expect(found.servers[0].models).toEqual(["demo-instruct"]);
  });

  it("resolves a global install with createRequire, then falls back to the CLI", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "evergreener-ollanet-"));
    dirs.push(root);
    const modules = path.join(root, "node_modules");
    fs.mkdirSync(path.join(modules, "ollanet"), { recursive: true });
    fs.writeFileSync(
      path.join(modules, "ollanet", "package.json"),
      JSON.stringify({ name: "ollanet", type: "module", exports: "./index.js" }),
    );
    fs.writeFileSync(
      path.join(modules, "ollanet", "index.js"),
      `export async function scanNetwork() {
        return { servers: [{ hostname: "my-macbook", endpoint: "http://my-macbook:8000", backend: "openai", self: false, source: "config", models: [
          { name: "nomic-embed-text" },
          { name: "qwen-instruct", context_length: 32768 }
        ] }] };
      }`,
    );
    expect(resolveGlobalModule(modules)).toContain("ollanet");
    const globalFound = await discoverModels({
      importModule: missingImport,
      globalRoots: () => [modules],
    });
    expect(globalFound.method).toBe("global");
    expect(globalFound.servers[0].models).toEqual(["qwen-instruct"]);
    expect(globalFound.servers[0].skipped).toContain("nomic-embed-text");

    let args: string[] = [];
    const cliFound = await discoverModels({
      importModule: missingImport,
      globalRoots: () => [],
      runCli: async (next: string[]) => {
        args = next;
        return JSON.stringify({
          servers: [{ hostname: "my-macbook", endpoint: "http://my-macbook:8000", backend: "openai", self: true, models: [{ name: "cli-instruct" }] }],
        });
      },
    });
    expect(cliFound.method).toBe("cli");
    expect(args).toEqual(["scan", "--json", "-q"]);
    expect(args.join(" ")).not.toContain("--lan");
    expect(cliFound.servers[0].models).toEqual(["cli-instruct"]);
  });

  it("resolves an import-only package to its dist entry, not the directory", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "evergreener-ollanet-"));
    dirs.push(root);
    const modules = path.join(root, "node_modules");
    const pkg = path.join(modules, "ollanet");
    fs.mkdirSync(path.join(pkg, "dist"), { recursive: true });
    fs.writeFileSync(
      path.join(pkg, "package.json"),
      JSON.stringify({
        name: "ollanet",
        type: "module",
        exports: { ".": { import: "./dist/index.js" } },
      }),
    );
    fs.writeFileSync(
      path.join(pkg, "dist", "index.js"),
      "export async function scanNetwork() { return { servers: [{ hostname: 'self', endpoint: 'http://127.0.0.1:11434', models: [{ name: 'dist-instruct' }] }] }; }\n",
    );
    const resolved = resolveGlobalModule(modules);
    expect(resolved).toBe(path.join(pkg, "dist", "index.js"));
    const found = await discoverModels({
      importModule: missingImport,
      globalRoots: () => [modules],
    });
    expect(found.method).toBe("global");
    expect(found.servers[0].models).toEqual(["dist-instruct"]);
  });
});

describe("windows discovery", () => {
  it("turns a drive-letter path into a file URL and leaves real URLs alone", () => {
    expect(specifierFor("C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\ollanet\\dist\\index.js")).toBe(
      "file:///C:/Users/me/AppData/Roaming/npm/node_modules/ollanet/dist/index.js",
    );
    expect(specifierFor("C:/Users/me/my index.js")).toBe("file:///C:/Users/me/my%20index.js");
    expect(specifierFor("\\\\files\\share\\ollanet\\index.js")).toBe("file://files/share/ollanet/index.js");
    expect(specifierFor("file:///C:/Users/me/index.js")).toBe("file:///C:/Users/me/index.js");
    const posix = specifierFor("/usr/lib/node_modules/ollanet/index.js");
    if (process.platform === "win32") {
      expect(posix).toMatch(/^file:\/\/\/[A-Za-z]:\/usr\/lib\/node_modules\/ollanet\/index\.js$/);
    } else {
      expect(posix).toBe("file:///usr/lib/node_modules/ollanet/index.js");
    }
  });

  it("imports a Windows global path by file URL, then falls through a directory import to the CLI", async () => {
    const seen: string[] = [];
    const found = await discoverModels({
      importModule: async (specifier: string) => {
        seen.push(specifier);
        if (specifier === "ollanet") {
          const err = new Error("Cannot find package 'ollanet'");
          (err as NodeJS.ErrnoException).code = "ERR_MODULE_NOT_FOUND";
          throw err;
        }
        const err = new Error("Directory import is not supported");
        (err as NodeJS.ErrnoException).code = "ERR_UNSUPPORTED_DIR_IMPORT";
        throw err;
      },
      globalRoots: () => ["C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules"],
      resolveGlobal: () => "C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\ollanet",
      runCli: async () => JSON.stringify({
        servers: [{ hostname: "self", endpoint: "http://127.0.0.1:11434", models: [{ name: "cli-instruct" }] }],
      }),
    });
    expect(seen[1]).toBe("file:///C:/Users/me/AppData/Roaming/npm/node_modules/ollanet");
    expect(found.method).toBe("cli");
    expect(found.available).toBe(true);
    expect(found.servers[0].models).toEqual(["cli-instruct"]);
  });

  it("asks npm and pnpm through cmd.exe on Windows and directly elsewhere", () => {
    const windows: { file: string; args: string[] }[] = [];
    const roots = defaultGlobalRoots({
      platform: "win32",
      comspec: "cmd.exe",
      execFileSyncImpl: (file: string, args: string[]) => {
        windows.push({ file, args });
        const command = String(args[3] || "");
        if (command.includes("npm")) return "C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\n";
        const err = new Error("spawn ENOENT");
        (err as NodeJS.ErrnoException).code = "ENOENT";
        throw err;
      },
    });
    expect(windows.map((call) => call.file)).toEqual(["cmd.exe", "cmd.exe"]);
    expect(windows[0].args.slice(0, 3)).toEqual(["/d", "/s", "/c"]);
    expect(windows[0].args[3]).toContain("npm");
    expect(windows[0].args[3]).toContain("root");
    expect(windows[1].args[3]).toContain("pnpm");
    expect(roots).toEqual(["C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules"]);

    const posix: { file: string; args: string[] }[] = [];
    const empty = defaultGlobalRoots({
      platform: "linux",
      execFileSyncImpl: (file: string, args: string[]) => {
        posix.push({ file, args });
        const err = new Error("spawn ENOENT");
        (err as NodeJS.ErrnoException).code = "ENOENT";
        throw err;
      },
    });
    expect(posix).toEqual([
      { file: "npm", args: ["root", "-g"] },
      { file: "pnpm", args: ["root", "-g"] },
    ]);
    expect(empty).toEqual([]);
    const shim = commandInvocation("ollanet.cmd", ["scan", "--json", "-q"], "win32", "cmd.exe");
    expect(shim.file).toBe("cmd.exe");
    expect(shim.windowsVerbatimArguments).toBe(true);
    expect(shim.args[3]).toBe('"ollanet.cmd scan --json -q"');
    expect(commandInvocation("ollanet", ["scan", "--json", "-q"], "linux").file).toBe("ollanet");
  });

  it("continues after a synchronous EINVAL from a .cmd shim and still runs the next candidate", async () => {
    const calls: string[] = [];
    const text = await runCliCandidates(["scan", "--json", "-q"], {
      platform: "win32",
      comspec: "cmd.exe",
      bins: ["ollanet.cmd", "ollanet"],
      execFileImpl: (file: string, args: string[], _opts: unknown, cb: (err: Error | null, stdout?: string, stderr?: string) => void) => {
        const command = String(args[args.length - 1] || file);
        calls.push(command);
        if (command.includes("ollanet.cmd")) {
          const err = new Error("spawn EINVAL");
          (err as NodeJS.ErrnoException).code = "EINVAL";
          throw err;
        }
        cb(null, '{"servers":[{"hostname":"self"}]}');
      },
    });
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain("ollanet.cmd");
    expect(calls[1]).not.toContain("ollanet.cmd");
    expect(JSON.parse(text).servers[0].hostname).toBe("self");
    expect(cliFailureContinues(Object.assign(new Error("spawn EINVAL"), { code: "EINVAL" }))).toBe(true);
  });

  it("does not skip a later candidate when ollanet itself fails", async () => {
    let calls = 0;
    await expect(runCliCandidates(["scan", "--json", "-q"], {
      platform: "win32",
      comspec: "cmd.exe",
      bins: ["ollanet.cmd", "ollanet"],
      execFileImpl: (_file: string, _args: string[], _opts: unknown, cb: (err: Error, stdout?: string, stderr?: string) => void) => {
        calls += 1;
        cb(Object.assign(new Error("connection refused"), { code: 1 }), "", "connection refused");
      },
    })).rejects.toThrow(/connection refused/);
    expect(calls).toBe(1);
  });
});
