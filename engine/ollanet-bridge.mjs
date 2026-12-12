// Optional discovery. The CLI stays usable when this import fails.

export async function discoverModels() {
  try {
    const ollanet = await import("ollanet");
    const scan = ollanet.scanNetwork;
    if (typeof scan !== "function") {
      return { available: false, servers: [], error: "ollanet.scanNetwork is missing" };
    }
    const payload = await scan({ lanScan: false });
    const servers = (payload.servers ?? []).map((server) => ({
      hostname: server.hostname ?? "",
      endpoint: server.endpoint ?? "",
      backend: server.backend ?? "ollama",
      self: Boolean(server.self),
      models: (server.models ?? []).map((model) => model.name).filter(Boolean),
    }));
    return { available: true, servers, error: null };
  } catch (err) {
    const missing = err && (err.code === "ERR_MODULE_NOT_FOUND" || /Cannot find package ['"]ollanet['"]|Cannot find module ['"]ollanet['"]/.test(String(err.message || "")));
    return {
      available: false,
      servers: [],
      error: missing ? "ollanet is not installed. Pass an endpoint instead." : err instanceof Error ? err.message : "ollanet is not available",
    };
  }
}

export async function resolveHost(name) {
  const ollanet = await import("ollanet");
  if (typeof ollanet.resolveTarget !== "function") {
    throw new Error("ollanet.resolveTarget is missing");
  }
  const host = await ollanet.resolveTarget(name);
  const port = host.port || (host.backend === "openai" ? 8000 : 11434);
  const ip = host.ip?.includes(":") ? `[${host.ip}]` : host.ip;
  return {
    endpoint: `http://${ip}:${port}`,
    backend: host.backend === "openai" ? "openai" : "ollama",
    name: host.dnsName || host.hostname || name,
  };
}
