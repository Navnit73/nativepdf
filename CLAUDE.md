# PDFMonkey

Monorepo: `apps/web` (Next.js, pnpm) + `services/pdf-engine` (FastAPI, uv). See `apps/web/AGENTS.md` for Next.js rules.

## Production deployment

Shared VPS `36.50.82.106` (Ubuntu 24.04), same setup as the user's other apps (id-photo-maker.com etc.).
No Docker in production: `docker-compose.yml` is for local/self-host only.

| Item | Value |
|---|---|
| App dir | `/home/deploy/apps/nativepdf` (git checkout of `main`, owned by `deploy`) |
| Processes (pm2 as `deploy`) | `nativepdf-web` → Next standalone on `127.0.0.1:3013`; `nativepdf-engine` → uvicorn on `127.0.0.1:8013` |
| Config | `ecosystem.config.cjs` (ports), `scripts/deploy.sh` (build + health check + auto-rollback) |
| Secrets | `/home/deploy/apps/nativepdf/.env.production` (mode 600, never committed) |
| File storage | `/home/deploy/apps/nativepdf/.data` (local encrypted storage; no S3). Never delete. |
| Rate limits | in-memory (no Redis); fine while web runs as a single process |
| MongoDB | Atlas (`MONGODB_URI` in `.env.production`) |
| CI/CD | `.github/workflows/deploy.yml`: push to `main` → lint/test/build → SSH as `deploy` → `scripts/deploy.sh` |
| GitHub secrets | `HOST`, `USERNAME` (`deploy`), `SSH_KEY` |

Manual redeploy on the server: `sudo -u deploy bash -lc 'cd ~/apps/nativepdf && FORCE=1 bash scripts/deploy.sh'`.

After editing `.env.production`, reload through the ecosystem file (it is what reads the env file):
`sudo -u deploy bash -lc 'cd ~/apps/nativepdf && pm2 startOrReload ecosystem.config.cjs --update-env && pm2 save'`.
`pm2 restart <name> --update-env` does NOT re-read `.env.production` and keeps the old values.
`NEXT_PUBLIC_*` changes need a full redeploy (`FORCE=1`), since they are baked in at build time.

## Keeping the shared VPS safe

Six other sites share this server. Guard rails (keep them when changing things):

| Guard | Where |
|---|---|
| Engine runs **one** uvicorn process (`--workers 1 --limit-concurrency 24`) so pm2's `max_memory_restart` (1200M) actually sees its memory; with `--workers N` pm2 only measured the idle parent | `ecosystem.config.cjs` |
| OCR capped at 1 concurrent job per process, 30s queue then 503 | `services/pdf-engine/app/main.py` (`limit_ocr`) |
| Engine `nice +5` and `oom_score_adj 500`, web `oom_score_adj 300`: under memory pressure the kernel kills PDFMonkey before other sites | `main.py` `_be_a_good_neighbour`, `src/lib/process-priority.ts` |
| Web heap 512 MB, pm2 restart at 700M | `ecosystem.config.cjs` |
| Retention purge reads only expired docs / stale guests (indexed, 1000 per hourly run) | `purgeExpiredDocuments` |
| nginx per-visitor limits on `/api/`: 10 req/s (burst 40), 20 connections, 429 beyond | `/etc/nginx/conf.d/pdfmonkey-limits.conf`, vhost `location /api/`; proxy settings in `/etc/nginx/snippets/pdfmonkey-proxy.conf` |
| Log rotation for `~deploy/.pm2/logs/nativepdf-*.log` (20M x 3) | `/etc/logrotate.d/pdfmonkey-pm2` |

pm2 `startOrReload` does not apply changed `args`/`script` to a running process. After changing them:
`sudo -u deploy bash -lc 'cd ~/apps/nativepdf && pm2 delete nativepdf-engine && pm2 start ecosystem.config.cjs --only nativepdf-engine && pm2 save'`.

## Domain: https://pdfmoneky.com (Cloudflare proxied)

Brand: **PDFMonkey** (user-facing text). Internal identifiers keep the old `nativepdf` name on purpose
(repo, server dir, pm2 names, `NATIVEPDF_DATA_DIR`); renaming them would break the running deployment.

| Item | Value |
|---|---|
| Canonical URL | `https://pdfmoneky.com` (`NEXT_PUBLIC_SITE_URL`, baked in at build) |
| Redirects (301) | `http://` and `www.` → `https://pdfmoneky.com`; bare IP (`36.50.82.106`, HTTP or HTTPS) → same |
| DNS | Cloudflare: `A pdfmoneky.com` + `A www` → `36.50.82.106`, proxied. SSL/TLS mode must be **Full (strict)** |
| Origin cert | Let's Encrypt `pdfmoneky.com` (+www) via webroot; IP cert `nativepdf-ip` only serves the IP redirect |
| Client IP | nginx includes `snippets/cloudflare-realip.conf` and sends `X-Forwarded-For $remote_addr` (one trusted IP; the app reads the first entry, so never append client-supplied values) |
| nginx | `/etc/nginx/sites-available/pdfmoneky.com` (site) and `/etc/nginx/sites-available/nativepdf` (IP redirect only) |
