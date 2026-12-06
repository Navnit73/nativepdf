# NativePDF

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
| nginx | `/etc/nginx/sites-available/nativepdf` (HTTP→HTTPS redirect; 443 `default_server` with HTTP/2, drops unknown Hosts) |
| TLS | Let's Encrypt **IP certificate** `nativepdf-ip` (6-day short-lived profile), auto-renewed by certbot's timer; deploy hook reloads nginx |
| CI/CD | `.github/workflows/deploy.yml`: push to `main` → lint/test/build → SSH as `deploy` → `scripts/deploy.sh` |
| GitHub secrets | `HOST`, `USERNAME` (`deploy`), `SSH_KEY` |

Manual redeploy on the server: `sudo -u deploy bash -lc 'cd ~/apps/nativepdf && FORCE=1 bash scripts/deploy.sh'`.

After editing `.env.production`, reload through the ecosystem file (it is what reads the env file):
`sudo -u deploy bash -lc 'cd ~/apps/nativepdf && pm2 startOrReload ecosystem.config.cjs --update-env && pm2 save'`.
`pm2 restart <name> --update-env` does NOT re-read `.env.production` and keeps the old values.
`NEXT_PUBLIC_*` changes need a full redeploy (`FORCE=1`), since they are baked in at build time.

## Domain: not set yet (served on the bare IP over HTTPS)

Currently reachable at `https://36.50.82.106/` only (`NEXT_PUBLIC_SITE_URL=https://36.50.82.106`).
The 443 block is `default_server` because browsers send no SNI for an IP; keep that unless another IP-only site is added. When a domain is added:

1. Cloudflare: `A <domain>` and `A www` → `36.50.82.106` (proxied), SSL mode **Full (strict)**.
2. On the server: add `server_name <domain> www.<domain>;` to the nginx vhost, then
   `certbot certonly --webroot -w /var/www/html -d <domain> -d www.<domain>` and add the 443 block
   (copy `/etc/nginx/sites-available/id-photo-maker.com`, port 3013, `client_max_body_size 50m`).
3. Set `NEXT_PUBLIC_SITE_URL=https://<domain>` in `.env.production` and redeploy with `FORCE=1`
   (it is baked in at build time: sitemap, canonical URLs).
4. Remove the IP vhost's `default_server` + IP cert (`certbot delete --cert-name nativepdf-ip`) once the domain is live,
   or keep the IP as a second entry point.
5. Cloudflare proxy is the main speed win for users far from Delhi: TLS ends at a nearby edge and static assets are cached there.
