/**
 * PM2 processes for PDFMonkey on the shared VPS (/home/deploy/apps/nativepdf).
 * scripts/deploy.sh runs `pm2 startOrReload` on this file.
 * Ports must match scripts/deploy.sh and the nginx upstream: web 3013, engine 8013.
 * Secrets live only in .env.production on the server (never committed).
 */
const fs = require("node:fs");
const { parseEnv } = require("node:util");

const ENV = parseEnv(fs.readFileSync(`${__dirname}/.env.production`, "utf8"));

module.exports = {
  apps: [
    {
      name: "nativepdf-web",
      cwd: `${__dirname}/apps/web/.next/standalone`,
      script: "server.js",
      node_args: "--max-old-space-size=512",
      env: {
        ...ENV,
        NODE_ENV: "production",
        PORT: "3013",
        HOSTNAME: "127.0.0.1",
        PDF_ENGINE_URL: "http://127.0.0.1:8013",
        NATIVEPDF_DATA_DIR: `${__dirname}/.data`,
      },
      max_memory_restart: "700M",
      kill_timeout: 5000,
    },
    {
      name: "nativepdf-engine",
      cwd: `${__dirname}/services/pdf-engine`,
      script: ".venv/bin/uvicorn",
      interpreter: "none",
      // One process: pm2 only measures the process it started, so with --workers N the memory
      // limit below never saw the workers. --limit-concurrency answers 503 instead of queueing until OOM.
      args: "app.main:app --host 127.0.0.1 --port 8013 --workers 1 --limit-concurrency 24",
      env: {
        INTERNAL_SERVICE_SECRET: ENV.INTERNAL_SERVICE_SECRET,
        MAX_UPLOAD_MB: "50",
        OMP_NUM_THREADS: "2",
        OPENBLAS_NUM_THREADS: "2",
      },
      max_memory_restart: "1200M",
      kill_timeout: 10000,
    },
  ],
};
