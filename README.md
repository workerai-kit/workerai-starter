# Open-source Cloudflare Workers AI chat starter: Hono, Workers AI streaming, D1, rate limiting

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/workerai-kit/workerai-starter)

Deploys the free starter to your own Cloudflare account with live Workers AI.

**Live demo:** https://workerai-demo.workerai-kit.workers.dev

A clean, minimal TypeScript starter for building streaming AI web apps on **Cloudflare Workers**, **Hono**, **Cloudflare Workers AI**, and **Cloudflare D1**.

Licensed under MIT. Zero external backend servers, zero framework bloat.

## What's Included (Free)

- **TypeScript + Hono** edge router (`src/index.ts`)
- **Streaming SSE AI chat** (`src/ai.ts`) supporting Cloudflare Workers AI with a built-in local demo fallback (`DEMO_MODE=true`) so you can run and test locally with no API keys
- **Cloudflare D1 schema + migration** (`migrations/0001_init.sql`) for persisting conversations and messages
- **Single-page responsive UI** (`src/ui.ts`) with live token streaming
- **Abuse protection**: per-IP rate limiting (Workers Rate Limiting binding, plus an in-memory fallback), a demo-wide rate limit, a 4 KB request-body cap, a 500-character message cap, and a 256-token reply cap
- **Automated Vitest suite** (`tests/app.test.ts`)

## Quick Start (Local)

```bash
npm install
npm run typecheck
npm test
npm run dev
```

Open `http://localhost:8787` to test the SSE streaming chat.

`npm run dev` runs in demo mode (canned replies), no login needed.

For live Workers AI locally: `npx wrangler login`, then `npm run dev:live`.

## Deploy to Cloudflare Workers

1. (Optional) To save conversations, create a D1 database and uncomment the `[[d1_databases]]` block in `wrangler.toml`:
   ```bash
   npx wrangler d1 create workerai-starter-db
   npm run db:migrate:remote
   ```
   Without D1 the chat still works; conversations just aren't stored.
2. Deployed copies use live Cloudflare Workers AI by default (`DEMO_MODE = "false"` in `wrangler.toml`). Set `DEMO_MODE = "true"` if you want canned demo replies instead.
3. Set your own `PRO_CHECKOUT_URL`, `SUPPORT_EMAIL` and `GITHUB_REPO_URL` in `wrangler.toml` (use `GITHUB_REPO_URL = ""` to hide the GitHub link).
4. Deploy:
   ```bash
   npm run deploy
   ```

## Links

- Live demo: https://workerai-demo.workerai-kit.workers.dev
- Source: https://github.com/workerai-kit/workerai-starter
- Support: support@chacydigital.com

## Free Starter vs. Pro Kit ($99 One-Time)

| Feature | Free Starter (MIT) | Pro Kit ($99) |
|---|---|---|
| TypeScript + Hono + Cloudflare Workers | Yes | Yes |
| Workers AI SSE Streaming + Local Demo Mode | Yes | Yes |
| Cloudflare D1 Schema & Migrations | Basic (conversations) | Full (users, sessions, billing, quotas, usage) |
| Passwordless Magic-Link Auth + HttpOnly Sessions + CSRF | — | Yes |
| Stripe Checkout + Signed Stripe Webhooks (HMAC-SHA256) + Idempotency | — | Yes |
| Per-User AI Daily/Monthly Request & Token Quotas | — | Yes |
| KV Sliding-Window Rate Limiter | — | Yes |
| Multi-Provider AI Adapter (Workers AI, OpenAI/xAI, Anthropic + AI Gateway) | — | Yes |
| Transactional Email Adapters (Resend, Postmark, Console) | — | Yes |
| Protected Admin Dashboard + Security Headers + JSON Logger | — | Yes |
| 15-Minute Quickstart + Architecture Docs + Full Test Suite | Basic | Full |

Need edge auth, billing, and quota plumbing already wired in? **[Get WorkerAI Pro Kit ($99)](https://workerai.chacydigital.com)** (details and checkout on the WorkerAI Kit site).
