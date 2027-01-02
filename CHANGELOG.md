# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Security
- Updated `@koa/router` to `^16.1.0`, `lru-cache` to `^11.6.9`, and refreshed transitive dependencies in `package-lock.json` (`npm audit` = 0 vulnerabilities).

### Fixed (1.12.1)
- Mapped external EDSM upstream errors (`lib/edsm.js`, `index.js`) to proper gateway status codes (`502 Bad Gateway` for upstream errors/502, `503 Service Unavailable` with `Retry-After: 30` for upstream 503/429, `504 Gateway Timeout` for timeouts) instead of `500 Internal Server Error`, and logged them at `warn` level.

### Changed (1.12.1)
- Replaced deprecated `koa-etag` with `@koa/etag` (`^5.0.2`) in `package.json` and `index.js` to eliminate startup deprecation warnings.

### Added (1.12.0) — Optional Partner API Keys (`X-EDData-Key`)
- Added optional `X-EDData-Key` partner/developer key support (`lib/api-keys.js`, `index.js`, `lib/consts.js`, `lib/metrics.js`, `lib/openapi.js`):
  - Configured via `EDDATA_API_KEYS` (`app:secret,app2:secret`, verified via `crypto.timingSafeEqual`).
  - Public requests without a key continue to work unchanged (`180 req/min`, `X-RateLimit-Tier: public`).
  - Authenticated partner requests receive an elevated rate limit (`600 req/min`, configurable via `EDDATA_API_PARTNER_RATE_LIMIT`, `X-RateLimit-Tier: partner`) and per-app Prometheus telemetry (`eddata_api_partner_requests_total`).
  - Invalid `X-EDData-Key` headers return `401 Unauthorized`.
  - Added `X-EDData-Key` to CORS `allowHeaders` and documented `ApiKeyAuth` in OpenAPI 3.1.0.

### Security & Fixed (1.11.0) — Deep Audit Hardening & SQLite Worker Tuning
- **CRITICAL DoS/OOM Fix (`router/api/systems.js`, `lib/system-sectors.js`):** Fixed single-request infinite loop / OOM crash on `/v2/system/.../nearby?maxDistance=` (`NaN !== NaN` loop) by strictly validating finite numeric `maxDistance`, replacing the `while` loop with a bounded `for` loop, and removing unused `nearbySectorsAsRawValues`.
- **Rate-Limit & `/metrics` Hardening (`index.js`, `lib/metrics.js`):** Replaced `ctx.path.endsWith('/health')` bypass with an exact `RATE_LIMIT_EXEMPT` allowlist and restricted `/metrics` to private/loopback socket IPs without proxy headers.
- **SQLite Worker Pool & Healthcheck Performance (`lib/db/db-async-worker.js`, `router/api/health.js`, `index.js`):** Applied per-schema `PRAGMA <schema>.cache_size` & `mmap_size` *after* `ATTACH DATABASE`, added a bounded 150-entry prepared statement LRU cache, replaced `process.exit(1)` with thrown errors, added graceful `dbAsync.destroy()` shutdown, and replaced 150M-row `COUNT(*)` in `/api/health/database` with O(1) `SELECT 1 LIMIT 1` probes.
- **Input Validation, Search & Cache Fixes (`lib/utils/dates.js`, `router/api/commodities.js`, `router/api/search.js`, `router/api/mining.js`, `router/api/shipyard.js`, `router/index.js`, `lib/consts.js`):** Guarded `getISOTimestamp()` and `maxDaysAgo` against negative/NaN values, removed double `decodeURIComponent()` `URIError` crashes, escaped `LIKE` wildcards (`%`, `_`, `\`), added `COLLATE NOCASE` on `/rings`, prevented 5xx error leakage and duplicate error logs, guarded read-only cache dir creation, added `/v2/backup` alias, parallelized `/v2/stats/database/tables` (including `locations`), preserved query strings on `/api/v1` redirects, and cached additional heavy aggregate endpoints.

### Fixed (1.10.2)
- Fixed `GET /v2/commodity/name/:commodityName` (`router/api/commodities.js`) returning `404` when per-commodity cache files are not generated, by falling back to `commodities.json`.
- Fixed legacy `GET /api/v1{/*path}` redirect wildcard syntax (`index.js`) for `@koa/router` v15 (`path-to-regexp` v8) so `/api/v1/*` properly redirects to `/v2/*`.
- Added `/v2/commodities/top` to the in-memory LRU response cache (`120s` TTL) to eliminate repeated 5s SQLite aggregations.

### Fixed (1.10.1)
- Fixed CommonJS interop for `koa-etag` / `koa-conditional-get` (`mod.default || mod`) in `index.js` under Node.js 26.

### Added (1.10.0) — LRU Response Cache, ETag, `locations.db` Size & Worker Backpressure
- Added in-memory `lru-cache` middleware (`X-Cache: HIT|MISS`, 45–120s TTL) plus `koa-conditional-get` & `koa-etag` (`304 Not Modified`) in `index.js` for hot aggregate GET endpoints (`/v2/trade/loops`, `/v2/mining/hotspots`, `/v2/shipyard/ships`, `/v2/outfitting/modules`, `/v2/stats`, `/v2/stats/database/size`, `/v2/news/commodities`).
- Added `maxQueue: 64` to the Piscina SQLite worker pool (`lib/db/db-async.js`) with graceful `503 Service Unavailable` (`Retry-After: 5`) backpressure under heavy bursts.
- Added `locations.db` (planetary rings & file size) to `GET /v2/stats/database/size` (`router/index.js`).

### Security (1.9.1)
- Added `SECURITY.md` and `.github/dependabot.yml` (npm, docker, github-actions).
- Hardened production `Dockerfile` (`apt-get upgrade -y` and stripped unused global `npm`/`corepack`/`yarn` binaries from the runtime stage to eliminate bundled `node-tar`/`glob`/`minimatch` Trivy CVEs).
- Configured `ignore-unfixed: true` on Trivy image scans in `.github/workflows/docker-publish.yml`.

### Added (1.9.0)
- Added a sleek dark Elite-Dangerous-styled HTML landing page (`lib/landing-page.js`) served on `GET /` (`https://api.eddata.app/`) for browser requests (`Accept: text/html`), featuring live database stats and clickable quick-test links for v2 endpoints & OpenAPI specs while keeping `text/plain` responses for `fetch`/`curl` and `/?format=text`.
- Suppressed noisy `npm notice` update banners during Docker builds via `ENV npm_config_update_notifier=false`.

### Changed (1.8.0) — Node.js 26 Modernization & Cleanup
- Replaced `dotenv` with native Node.js 26 `process.loadEnvFile()` in `lib/consts.js`.
- Added native `node --test` unit test suite (`tests/powerplay.test.js`) to `npm test`.
- Removed obsolete manual scripts (`scripts/deploy.js`, `scripts/build-docker.sh`).
- Optimized `Dockerfile` to install production dependencies directly (`npm ci --omit=dev`) and run `CMD ["node", "index.js"]` for lower RAM usage and direct `SIGTERM` graceful shutdown; bumped `engines.node` to `>=26.0.0`.

### Added (1.7.5)
- Added `powerplayUpdatedAt` (ISO 8601 UTC timestamp from EDDN `FSDJump`/`Location`, or `null` when unknown — never filled with market `updatedAt`) to all system and market responses that return Powerplay fields (`/v2/system/...`, `/v2/system/.../nearby`, `/v2/system/.../commodities*`, `/v2/system/.../commodity/name/...*`, `/v2/commodity/name/.../imports|exports`).
- Documented `powerplayState`, `controllingPower`, `powers`, and `powerplayUpdatedAt` on `System` and `CommodityOrder` schemas in `/openapi.json` and `/openapi.yaml`.

### Changed (1.7.5)
- Normalized `powers` on `/v2/system/...` and `/v2/system/.../nearby` to return a parsed JSON array (`string[] | null`) instead of a raw JSON string, matching market endpoints.

### Fixed (1.7.4)
- Set `Cache-Control: no-store` on all `4xx`/`5xx` API responses in `index.js` so transient errors are never cached by browsers or edge proxies.

### Fixed (1.7.3)
- Added the 7 missing station service mappings (`apex-interstellar`, `bartender`, `contacts`, `engineer`, `frontline-solutions`, `pioneer-supplies`, `vista-genomics`) to `/v2/system/.../nearest/:serviceType`, eliminating 404 errors on system detail pages.

### Changed (1.7.2)
- Added `distanceToArrival ASC` (NULLs last) as secondary tie-breaker whenever stations or rings share the same light-year `distance` in `/v2/system/.../nearest/:serviceType`, `/v2/mining/hotspots`, `/v2/mining/rings`, `/v2/shipyard/ship/:shipName`, and `/v2/outfitting/module/:moduleName`.

### Fixed (1.7.1)
- Improved `GET /v2/trade/loops` to select the top 40 commodities with both active supply and demand before pairing A↔B legs, preventing empty results from mismatched buy/sell price slices.

### Added (1.7.0)
- Added **Shipyard & Outfitting API v2** (`router/api/shipyard.js`):
  - `GET /v2/shipyard/ships`, `GET /v2/shipyard/ship/{shipName}`
  - `GET /v2/outfitting/modules`, `GET /v2/outfitting/module/{moduleName}`
- Added **Trade Loop Finder API v2** (`router/api/trade-loops.js`):
  - `GET /v2/trade/loops` — computes highest-profit A↔B round-trip trade routes by `maxDistance`, `maxHopDistance`, `minLandingPadSize`, `minSupply`, `minDemand`, and `fleetCarriers`.
- Documented all Shipyard, Outfitting, and Trade Loop endpoints in `/v2/endpoints`, `/openapi.json`, and `/openapi.yaml`.

### Added (1.6.4)
- Added `maxSellDistance` query parameter to `GET /v2/mining/hotspots` (and OpenAPI 3.1 spec) so `bestSell` stations respect distance filtering (defaults to `maxDistance` when a reference system/coords are provided; pass `maxSellDistance=150` to sell further out or `maxSellDistance=0` for galaxy-wide).

### Fixed (1.6.3)
- Fixed `bestSell` in `GET /v2/mining/hotspots` querying `trade.commodities` instead of non-existent `trade.trade` table so top live sell stations are always populated.
- Returned `404 Not Found` when an unknown `systemName` is supplied to `/v2/mining/hotspots`, `/v2/mining/rings`, or `/v2/system/name/{systemName}/rings` instead of silently falling back to galaxy-wide or empty results.
- Returned `400 Bad Request` (with `validCommodities` list) when an unknown `commodity` is supplied to `/v2/mining/hotspots`.
- Renamed `maxOverlap` to `maxHotspotCount` in `GET /v2/mining/commodities` for clarity.

### Fixed (1.6.2)
- Fixed `distance` utility default import and `[x, y, z]` tuple signature in `router/api/mining.js`.

### Fixed (1.6.1)
- Fixed destructured `getSystemByName` import in `router/api/mining.js` when resolving `systemName` reference coordinates.

### Added (1.6.0)
- Added Mining API v2 endpoints (`router/api/mining.js`) querying `locations.rings` and `locations.ring_hotspots`:
  - `GET /v2/mining/commodities` — list all tracked hotspot minerals with ring/hotspot counts & max overlap.
  - `GET /v2/mining/hotspots` — filter by `commodity`, `systemName` / `x,y,z`, `maxDistance`, `ringClass`, `reserveLevel`, `minCount`, and `limit`, automatically enriched with top live station sell prices (`bestSell`).
  - `GET /v2/mining/rings` — find planetary rings by `ringClass`, `reserveLevel`, and distance.
  - `GET /v2/system/name/{systemName}/rings` — list all rings and nested hotspots for a star system.
- Documented all Mining endpoints in `/v2/endpoints`, `/openapi.json`, and `/openapi.yaml`.

### Added (1.5.0)
- Added internal-only Prometheus `/metrics` endpoint (`@prometheus-io/client`, `lib/metrics.js`) exposing default Node.js runtime metrics, HTTP request counts and latency histograms per route/status, rate-limit counters, and error counts.

### Security (1.4.2)
- Redacted request headers in the global Koa error handler (`index.js`) so `Authorization`, `X-Admin-Token`, and `Cookie` headers are never leaked into container logs.
- Removed unused `koa-bodyparser` middleware from the GET-only API server.

### Changed (1.4.2)
- Replaced blocking `fs.existsSync` / `fs.readFileSync` calls in `router/api/commodities.js` and `router/api/news.js` with async `fs/promises` reads and structured `pino` logging.
- Eliminated the N+1 query loop in `/v2/search/system/name/:systemName` (`router/api/search.js`) using a single SQL `EXISTS` subquery.
- Added a 3D coordinate bounding-box prefilter (`systemX`/`systemY`/`systemZ BETWEEN`) to nearby commodity import/export queries (`router/api/systems/commodity.js`) for faster queries as `trade.db` grows.
- Removed unused dependencies (`node-cron`, `koa-bodyparser`), moved `cross-env` to `devDependencies`, and deleted obsolete legacy scripts (`lib/cron-tasks/*`, `lib/crawler.js`, `scripts/crawler.js`, `scripts/stats/database-stats.js`).

### Fixed (1.4.1)
- Added Powerplay fields (`powerplayState`, `controllingPower`, `powers`) to `/v2/system/.../commodities`, `/commodities/imports`, and `/commodities/exports`.
- Added `minLandingPadSize`, `stationType`, `limit` (`1..500`), `x`/`y`/`z` fallback coordinates, and `maxDaysAgo` (`default: 7, maximum: 14`) directly to market search path parameters in `lib/openapi.js`.

### Added (1.4.0)
- Added optional `minLandingPadSize` (`1..3`) and `stationType` (`orbital`, `surface`, or exact stationType) filters on galaxy-wide, system, and nearby market searches.
- Added optional `limit` (`1..500`, default `100`) parameter on galaxy-wide commodity import/export searches.
- Added optional `x`, `y`, `z` coordinate fallback query params on nearby commodity searches when the reference system is not yet in `systems.db`.
- Exposed Powerplay fields (`powerplayState`, `controllingPower`, `powers`) on commodity market search responses.
- Documented exact server limits (`1000` nearby, `100`/`500` galaxy-wide, `maxDaysAgo` cap `14`, `180 req/min`) in `lib/openapi.js` (`x-eddata-limits` & `info.description`).

### Fixed (1.4.0)
- Fixed `fleetCarriers=false` excluding stations where `stationType IS NULL` (`(s.stationType IS NULL OR s.stationType != 'FleetCarrier')`).
- Fixed import searches returning dead `demand = 0 AND demandBracket = 0` rows (`(c.demand >= minVolume OR (c.demand = 0 AND c.demandBracket > 0))`).

### Added (1.3.1)
- Exposed machine-readable OpenAPI 3.1.0 specification at `GET /openapi.json`, `GET /api/openapi.json`, `GET /openapi.yaml`, and `GET /api/openapi.yaml` powered by `yaml` (`lib/openapi.js`), dynamically reflecting live API version and domain.

### Fixed (1.3.0)
- Fixed `/v2/systems/top` querying 4 non-existent `systems.db` columns (`primaryStar`, `allegiance`, `government`, `population`).
- Fixed `/api/v2/stats/stations/types` and `/api/v2/stats/stations/economies` missing `stations.` schema prefix (`FROM stations.stations`) and added `/v2/stats/stations/*` aliases.
- Fixed `/v2/market/:marketId` crashing with `TypeError` on unknown `marketId` (`if (!market)` instead of `commodities.length === 0`).
- Added `'Dodec'` station type to `/v2/system/.../stations` and `/v2/system/.../stations/ports`.
- Transparently forwarded `409` and `429` (`Retry-After`) responses from `eddata-collector` on `POST /v2/refresh-stats`.
- Added `lib/utils/safe-json.js` (`safeParseProhibited` & `parsePositiveInt`) to prevent unguarded `JSON.parse` and `NaN` SQL crashes across station/commodity/search routes.
- Updated `/v2/endpoints` to include `GET /v2/stations` and remove the unimplemented `/nearby/contacts` entry; fixed catch-block param typos in `/nearest/:serviceType`.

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
