---
title: ollanet
description: "How Evergreener discovers a local model, including Windows, tool-call ranking, and how to steer the choice."
---

A bare `evergreen` run is Level 2. When that run needs a model, it discovers [ollanet](https://ollanet.dev/) on its own. You do not turn discovery on. LAN scanning stays off: the scan is localhost, configured hosts, and Tailscale, never an unapproved subnet sweep. Repo contents are not sent to a host you did not select.

`evergreen models` prints the discovered servers as JSON and the method it used: `import`, `global`, `cli`, or `override`. It exits 1 when nothing is available. Pass a repo path if you want it to read `ollanet.path` from that repo's config.

If you already know the server, skip discovery:

```bash
evergreen ./my-repo --level 2 --endpoint http://127.0.0.1:8000/v1 --model local-instruct
```

`--endpoint` and `--model` together never call ollanet.

## Load order

1. `EVERGREEN_OLLANET`, or `ollanet.path` in `evergreener.config.json`, as a module path or the `ollanet` command
2. A local `import("ollanet")`
3. A global npm or pnpm install (`npm root -g` / `pnpm root -g`)
4. The `ollanet` command on `PATH` (`ollanet scan --json -q`, without `--lan`)

`EVERGREEN_SKIP_OLLANET=1` skips that search. The run then needs `--endpoint` and `--model`, or a defaulted Level 2 falls back to Level 1.

## Windows

On Windows, npm, pnpm, and ollanet are `.cmd` shims. Node refuses to spawn `.cmd` or `.bat` directly. Evergreener runs those shims through `cmd.exe /d /s /c`. Global discovery asks both `npm root -g` and `pnpm root -g`, then imports the `ollanet` package it finds there. A drive path such as `C:\...` is turned into a file URL before `import()`.

The command search tries `ollanet.cmd`, then `ollanet.exe`, then `ollanet`. A shim that fails with `EINVAL` or `ENOENT` does not stop the next candidate.

## Which model

Discovery drops models that cannot take a judgment pass:

- Embedding, rerank, and vision-only models
- Audio and text-to-speech names, including `macos-say`, whisper, and names that are only `say` or `audio`

What remains is ranked. A model whose capabilities include tools comes first. Then `model.prefer`, in order. Then chat or instruct names, the host in `model.host` or `--host`, and a larger context.

A candidate that advertises tools is used without a probe. Otherwise Evergreener sends a one-token tool call, up to four candidates. A 400 that says the model does not support tools, or a 5xx, skips to the next and prints `warning: <model> does not support tool calls; trying another model.` An explicit `--model` skips the probe and uses that name.

## Steering

`model.prefer` is a list of names or prefixes. The first prefix that matches an eligible model wins, and ties follow the ranking above.

```json
{ "model": { "host": "studio:8000", "prefer": ["qwen-instruct", "local-instruct"] } }
```

`--model local-instruct` forces a name. `--host studio:8000` limits the search to that machine. `--endpoint` plus `--model` skips discovery entirely. `model.name` is the fallback name when ranking returns nothing and a host is already known. There is no `model.endpoint` or `model.model` key. Use the flags.

The skeptic still needs tool calls. A confirmation with zero tool calls is downgraded to uncertain. `--tool-rounds` defaults to 8. The last round asks for JSON and does not offer tools.

Next: [CLI](/docs/cli) · [Config](/docs/config)
