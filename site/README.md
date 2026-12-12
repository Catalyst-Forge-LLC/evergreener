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

The ship command is ready. The Pages project and the domain were not created from this repo.

```bash
pnpm ship
```

From the app repository, `pnpm ship` runs that same site command. Confirm the Cloudflare account and that the Pages project `evergreener` exists before the first ship. Attach **evergreener.dev** when that name is the one you want.
