---
title: ollanet
description: Optional local model discovery.
order: 4
---

Evergreener loads `ollanet` only when you ask it to find a model. `evergreen models` lists localhost and tailnet hosts with LAN scanning off, and prints which method it used. The order is a path in `EVERGREEN_OLLANET` or `ollanet.path`, then a local `import("ollanet")`, then a global npm or pnpm install, then the `ollanet` command on `PATH` (`ollanet scan --json`, without `--lan`). Pass `--endpoint` and `--model` when ollanet is not installed. The CLI does not send repo contents to an unapproved LAN host.

Discovery does not select embedding, rerank, or vision-only models. It prefers `model.prefer`, chat or instruct names, a remote host you configured, and a larger context.
