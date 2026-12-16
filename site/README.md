# evergreener.dev

Public docs for Evergreener, built with [FilePress](https://getfilepress.com).

The dashboard stays in the repository root and binds to `127.0.0.1:5215`. This folder is only the static site.

```bash
pnpm install
pnpm dev
pnpm build
```

`pnpm dev` claims LocalSlip lease `evergreener-site` on port **5216**, then starts FilePress. Do not pass `--port`.

## Deploy

The ship command is ready. `evergreener.dev` is registered on Cloudflare. The Pages project is not created yet.

```bash
pnpm ship
```

From the app repository, `pnpm ship` runs that same site command. The public domain is **evergreener.dev**. The domain is registered on Cloudflare. Do not ship until the Pages project `evergreener` exists and the operator asks.
