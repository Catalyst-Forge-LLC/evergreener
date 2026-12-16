import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const dirs: string[] = [];
const servers: http.Server[] = [];

afterEach(async () => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(() => resolve(null)))));
});

function gitRepo() {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "evergreener-judge-"));
  dirs.push(parent);
  const repo = path.join(parent, "grove");
  fs.mkdirSync(path.join(repo, "src"), { recursive: true });
  fs.writeFileSync(path.join(repo, "package.json"), '{"engines":{"node":">=22"}}\n');
  fs.writeFileSync(path.join(repo, "src", "app.ts"), "export const n = 1;\n");
  fs.writeFileSync(path.join(repo, "README.md"), "COMING-SOON in the old guide.\n");
  spawnSync("git", ["init"], { cwd: repo });
  spawnSync("git", ["add", "package.json", "src/app.ts", "README.md"], { cwd: repo });
  return { parent, repo };
}

function listen(handler: http.RequestListener) {
  const server = http.createServer(handler);
  servers.push(server);
  return new Promise<number>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port));
  });
}

function readBody(req: http.IncomingMessage) {
  return new Promise<string>((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

function runEvergreen(repo: string, port: number, extra: string[]) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, [path.resolve("engine/evergreen.mjs"), repo, "--endpoint", `http://127.0.0.1:${port}/v1`, "--model", "mock", ...extra]);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

const finding = {
  check: "temporal-copy",
  severity: "medium",
  lines: "1",
  title: "Coming soon",
  evidence: "COMING-SOON",
  suggested_update: "Say it shipped",
  confidence: 0.9,
};

describe("mocked model", () => {
  it("sends string content to a strict server for every stage", async () => {
    let formatRejected = false;
    const port = await listen(async (req, res) => {
      const body = JSON.parse(await readBody(req)) as { messages?: { role?: string; content?: unknown }[]; response_format?: unknown; tools?: unknown };
      const bad = (body.messages ?? []).some((message) => typeof message.content !== "string");
      if (bad) {
        res.statusCode = 422;
        res.end(JSON.stringify({ error: "messages -> 0 -> content -> str: Input should be a valid string" }));
        return;
      }
      if (body.response_format && !formatRejected) {
        formatRejected = true;
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "response_format is unsupported" }));
        return;
      }
      const system = String(body.messages?.[0]?.content ?? "");
      const sawTool = body.messages?.some((message) => message.role === "tool");
      let message: Record<string, unknown>;
      if (system.includes("Second opinion")) message = { content: JSON.stringify({ verdict: "confirmed", reason: "still stale" }) };
      else if (system.includes("skeptic")) {
        message = sawTool
          ? { content: JSON.stringify({ verdict: "confirmed", severity: "medium", reason: "the line is still there", trigger: "README.md:1" }) }
          : { tool_calls: [{ id: "call-1", type: "function", function: { name: "read_file", arguments: JSON.stringify({ path: "README.md" }) } }] };
      } else if (system.includes("COMING-SOON") || String(body.messages?.at(-1)?.content ?? "").includes("COMING-SOON")) {
        message = { content: JSON.stringify({ findings: [finding] }) };
      } else message = { content: JSON.stringify({ findings: [] }) };
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ choices: [{ message }] }));
    });
    const { parent, repo } = gitRepo();
    const result = await runEvergreen(repo, port, ["--level", "3", "--out", path.join(parent, "runs")]);
    expect(result.status, result.stderr + result.stdout).toBe(0);
    expect(result.stderr).not.toContain("Input should be a valid string");
    expect(formatRejected).toBe(true);
    const summary = JSON.parse(fs.readFileSync(path.join(parent, "runs", "summary.json"), "utf8")) as { confirmed: { medium: number } };
    expect(summary.confirmed.medium).toBe(1);
  });

  it("confirms after a tool result and refutes without one", async () => {
    const scripts = [
      { name: "confirm", verdict: "confirmed", level: "2", confirmed: 1 },
      { name: "refute", verdict: "rejected", level: "2", confirmed: 0 },
    ] as const;
    for (const script of scripts) {
      const port = await listen(async (req, res) => {
        const body = JSON.parse(await readBody(req)) as { messages?: { role?: string; content?: string }[] };
        const system = String(body.messages?.[0]?.content ?? "");
        const sawTool = body.messages?.some((message) => message.role === "tool");
        const user = String(body.messages?.at(-1)?.content ?? "");
        let message: Record<string, unknown>;
        if (system.includes("skeptic")) {
          if (script.verdict === "rejected") {
            message = { content: JSON.stringify({ verdict: "rejected", severity: "medium", reason: "the line is current", trigger: "README.md:1" }) };
          } else if (!sawTool) {
            message = { tool_calls: [{ id: "call-1", type: "function", function: { name: "read_file", arguments: JSON.stringify({ path: "README.md" }) } }] };
          } else {
            message = { content: JSON.stringify({ verdict: "confirmed", severity: "medium", reason: "the line is still there", trigger: "README.md:1" }) };
          }
        } else if (user.includes("COMING-SOON")) message = { content: JSON.stringify({ findings: [finding] }) };
        else message = { content: JSON.stringify({ findings: [] }) };
        res.end(JSON.stringify({ choices: [{ message }] }));
      });
      const { parent, repo } = gitRepo();
      const result = await runEvergreen(repo, port, ["--level", script.level, "--out", path.join(parent, "runs", script.name)]);
      expect(result.status, script.name + result.stderr + result.stdout).toBe(0);
      const summary = JSON.parse(fs.readFileSync(path.join(parent, "runs", script.name, "summary.json"), "utf8")) as {
        confirmed: { medium: number };
        rejected: number;
      };
      expect(summary.confirmed.medium, script.name).toBe(script.confirmed);
      if (script.verdict === "rejected") expect(summary.rejected).toBe(1);
    }
  });

  it("repairs prose into a JSON verdict", async () => {
    let skepticCalls = 0;
    const port = await listen(async (req, res) => {
      const body = JSON.parse(await readBody(req)) as { messages?: { role?: string; content?: string }[] };
      const system = String(body.messages?.[0]?.content ?? "");
      const user = String(body.messages?.at(-1)?.content ?? "");
      let message: Record<string, unknown>;
      if (system.startsWith("Repair")) {
        message = { content: JSON.stringify({ verdict: "confirmed", severity: "medium", reason: "the line is still there", trigger: "README.md:1" }) };
      } else if (system.includes("skeptic")) {
        skepticCalls += 1;
        message = skepticCalls === 1
          ? { tool_calls: [{ id: "call-1", type: "function", function: { name: "read_file", arguments: JSON.stringify({ path: "README.md" }) } }] }
          : { content: "Now I have the file in front of me." };
      } else if (user.includes("COMING-SOON")) message = { content: JSON.stringify({ findings: [finding] }) };
      else message = { content: JSON.stringify({ findings: [] }) };
      res.end(JSON.stringify({ choices: [{ message }] }));
    });
    const { parent, repo } = gitRepo();
    const result = await runEvergreen(repo, port, ["--level", "2", "--out", path.join(parent, "runs")]);
    expect(result.status, result.stderr + result.stdout).toBe(0);
    expect(result.stderr).not.toContain("not valid JSON");
    const record = JSON.parse(fs.readFileSync(path.join(parent, "runs", "files", "README.md.json"), "utf8")) as {
      status: string;
      findings: { verification?: { verdict?: string; parse_error?: boolean } }[];
    };
    expect(record.status).toBe("ok");
    expect(record.findings.some((item) => item.verification?.verdict === "confirmed")).toBe(true);
  });

  it("retries a large file when the endpoint returns no message", async () => {
    let emptied = false;
    const port = await listen(async (req, res) => {
      const body = JSON.parse(await readBody(req)) as { messages?: { content?: string }[] };
      const system = String(body.messages?.[0]?.content ?? "");
      const user = String(body.messages?.at(-1)?.content ?? "");
      if (!emptied && system.includes("judge") && user.length > 3000) {
        emptied = true;
        res.end(JSON.stringify({ choices: [{}] }));
        return;
      }
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ findings: [] }) } }] }));
    });
    const { parent, repo } = gitRepo();
    fs.writeFileSync(path.join(repo, "README.md"), "COMING-SOON\n" + "x".repeat(4000) + "\n");
    spawnSync("git", ["add", "README.md"], { cwd: repo });
    const result = await runEvergreen(repo, port, ["--level", "2", "--no-verify", "--out", path.join(parent, "runs")]);
    expect(result.status, result.stderr + result.stdout).toBe(0);
    expect(emptied).toBe(true);
    const record = JSON.parse(fs.readFileSync(path.join(parent, "runs", "files", "README.md.json"), "utf8")) as { judgment_notes?: string[] };
    expect(record.judgment_notes?.some((note) => note.includes("returned no message") && note.includes("Retried"))).toBe(true);
  });
});
