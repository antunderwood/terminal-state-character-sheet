# Campaign app

A Cloudflare Worker with a D1 database. It serves `../terminal-state-character-sheet.html` (imported as a text module, nothing else from the repository root is bundled) with a host script injected before `</body>`, and stores Campaigns and their links. The standalone sheet is unchanged. See `../docs/adr/`.

Served at https://terminal-state.flying-ant.uk (custom domain route in `wrangler.jsonc`).

## Local development

Requires Node.js 20 or later. No Cloudflare login is needed for any of this.

```sh
cd app
npm install
npm run types      # generates worker-configuration.d.ts (gitignored); rerun after editing wrangler.jsonc
npm test           # Worker tests against a local D1 in the Workers test pool
npm run typecheck  # optional
npm run dev        # applies migrations to the local D1, then serves on http://localhost:8787
```

From the repository root, `npm test --prefix app` also works. Local `npm run dev` data lives in `app/.wrangler/`; delete that folder to reset it. Tests use their own isolated database.

Try it:

```sh
curl -s -X POST localhost:8787/api/campaigns -H 'content-type: application/json' -d '{"name":"Neon Rain"}'
```

Open the returned `gmLink` or `joinLink` in a browser; the status badge bottom right shows which link was read.

## API

JSON over HTTP. Tokens are sent in the `x-link-token` header, never in the URL.

| Request | Result |
|---|---|
| `POST /api/campaigns` body `{"name": "..."}` | 201 `{name, gmLink, joinLink}`; links look like `<origin>/#gm=<token>` and `<origin>/#join=<token>` |
| `GET /api/campaign` with a GM token | 200 `{name}` |
| `GET /api/join` with a Join token | 200 `{name}` |
| any of the above with a missing or unknown token | 401 |
| any of the above with a token of the wrong kind | 403 |
| `GET /` | the sheet with the host script injected |

In the browser the host script exposes `window.TSHost` (`link`, `api(path, init)`, `setStatus(text)`) next to the sheet's `window.TSSheet`.

## Deploying (owner, one time)

```sh
npx wrangler login
npx wrangler d1 create terminal-state      # then add the printed database_id to wrangler.jsonc
npx wrangler d1 migrations apply terminal-state --remote
npm run deploy
```

`npx wrangler deploy --dry-run --outdir dist` shows what would be uploaded (the Worker and the one HTML file).
