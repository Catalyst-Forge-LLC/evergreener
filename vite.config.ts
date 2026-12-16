import { spawnSync } from "node:child_process";
import adapter from "@sveltejs/adapter-node";
import { sveltekit } from "@sveltejs/kit/vite";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

const LEASE = "evergreener";
const FALLBACK_PORT = 5215;

function localslipPort(name: string, fallback: number): number {
  if (process.env.VITEST) return fallback;
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name)) return fallback;
  const result = spawnSync(`localslip get ${name}`, {
    encoding: "utf8",
    timeout: 5000,
    windowsHide: true,
    shell: true,
  });
  if (result.status !== 0) return fallback;
  const port = Number(String(result.stdout || "").trim());
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : fallback;
}

export default defineConfig({
  plugins: process.env.VITEST
    ? []
    : [
        sveltekit({
          adapter: adapter(),
          preprocess: vitePreprocess(),
        }),
      ],
  server: {
    host: "127.0.0.1",
    port: localslipPort(LEASE, FALLBACK_PORT),
    strictPort: true,
  },
  preview: {
    host: "127.0.0.1",
    port: localslipPort(LEASE, FALLBACK_PORT),
    strictPort: true,
  },
});
