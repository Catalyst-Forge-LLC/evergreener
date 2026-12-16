import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { chooseModel, discoverModels, resolveGlobalModule } from "../engine/ollanet-bridge.mjs";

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
});
