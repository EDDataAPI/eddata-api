# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added (1.2.1)
- Added `GET /v2/stations` and `GET /api/v2/stations` (supporting `?type=FleetCarrier&limit=...`) to power the Fleet Carriers directory.

### Changed (1.2.0)
- Replaced custom `console` timestamp monkey-patching with `pino` structured logging (`lib/logger.js`).
- Replaced custom worker-thread queue in `lib/db/db-async.js` & `lib/db/db-async-worker.js` with `piscina` thread pool.
- Replaced `axios` in `lib/edsm.js` and raw `http.request` in `router/index.js` with native `fetch` + `AbortSignal.timeout()`.
- Replaced manual HTTP security headers with `koa-helmet` and added per-IP rate limiting via `rate-limiter-flexible` (`RateLimiterMemory`).

### Changed
- Switched default domain configuration and CORS allowlist to `eddata.app` (`api.eddata.app`).
- Reduced SQLite worker pool (`EDDATA_DB_WORKERS`, default 2, max 4) and tuned per-worker SQLite cache (`16MB`), `temp_store = FILE`, and `mmap_size` (`128MB`) for 8GB RAM servers.
- Migrated `Dockerfile` to multi-stage Debian 13 (`node:26-trixie-slim`) without compilers in the production image.
- Updated GitHub Actions workflow to Node.js 26, latest action major versions, `npm audit`, and `aquasecurity/trivy-action@v0.36.0`.
- Upgraded dependencies (`axios@^1.23.0`, `better-sqlite3@^13.2.0`, `koa@^3.3.1`, `@koa/router@^15.7.2`, `koa-compress@^5.3.0`, `dotenv@^17.4.2`, `node-cron@^4.7.0`).

### Fixed
- Replaced OOM-prone `GROUP_CONCAT(systemName)` over 150M rows in `/v2/stats/database/size` with `fs.stat` file sizes.
- Added error handling inside `lib/db/db-async-worker.js` so SQL errors reject the promise instead of crashing the worker thread.
- Parameterized `ATTACH DATABASE` statements in `lib/db/db-async-worker.js`.

### Security
- Resolved all 13 `npm audit` vulnerabilities (including 15+ Axios CVEs, Koa host header injection, `path-to-regexp` ReDoS, and `cross-spawn`).
- Protected `POST /api/v2/refresh-stats` with constant-time `EDDATA_ADMIN_TOKEN` verification and forwarded bearer auth to `eddata-collector`.
- Added HTTP security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) and strict CORS allowlist.
