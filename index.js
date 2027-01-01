const Package = require('./package.json')
const logger = require('./lib/logger')

logger.info(`EDData API v${Package.version} starting`)

// Initialize default value for env vars before other imports
logger.info('Configuring environment …')
const {
  EDDATA_DOMAIN,
  EDDATA_ALLOWED_ORIGINS,
  EDDATA_API_DEFAULT_CACHE_CONTROL,
  EDDATA_API_BASE_URL,
  EDDATA_API_LOCAL_PORT,
  EDDATA_API_PARTNER_RATE_LIMIT,
  EDDATA_CACHE_DIR
} = require('./lib/consts')

logger.info('Loading dependencies …')
const process = require('process')
const path = require('path')
const fsPromises = require('fs/promises')
const Koa = require('koa')
const koaCompress = require('koa-compress')
const koaCors = require('@koa/cors')
const conditionalMod = require('koa-conditional-get')
const conditional = conditionalMod.default || conditionalMod
const etagMod = require('@koa/etag')
const etag = etagMod.default || etagMod
const helmet = require('koa-helmet')
const { LRUCache } = require('lru-cache')
const { RateLimiterMemory } = require('rate-limiter-flexible')

const apiRateLimiter = new RateLimiterMemory({ points: 180, duration: 60 })
const partnerRateLimiter = new RateLimiterMemory({ points: EDDATA_API_PARTNER_RATE_LIMIT, duration: 60 })

// Short-lived in-memory response cache for expensive aggregate GET endpoints
const responseCache = new LRUCache({
  max: 250,
  ttl: 45 * 1000
})

const CACHEABLE_ROUTE_TTLS = [
  { prefix: '/v2/commodities/top', ttl: 120 * 1000 },
  { prefix: '/v2/systems/top', ttl: 120 * 1000 },
  { prefix: '/v2/stations/top', ttl: 120 * 1000 },
  { prefix: '/v2/shipyard/ships', ttl: 120 * 1000 },
  { prefix: '/v2/outfitting/modules', ttl: 120 * 1000 },
  { prefix: '/v2/mining/commodities', ttl: 120 * 1000 },
  { prefix: '/v2/stats/database/size', ttl: 60 * 1000 },
  { prefix: '/v2/stats/stations/types', ttl: 120 * 1000 },
  { prefix: '/v2/stats/stations/economies', ttl: 120 * 1000 },
  { prefix: '/v2/stats', ttl: 60 * 1000 },
  { prefix: '/v2/news/commodities', ttl: 60 * 1000 },
  { prefix: '/v2/mining/hotspots', ttl: 45 * 1000 },
  { prefix: '/v2/trade/loops', ttl: 45 * 1000 }
]

const RATE_LIMIT_EXEMPT = new Set([
  '/api/health',
  '/v2/health',
  '/api/health/database',
  '/metrics'
])

function getCacheTtlForPath (reqPath) {
  const normalized = reqPath.replace(/^\/api(?=\/v2\/)/, '')
  for (const entry of CACHEABLE_ROUTE_TTLS) {
    if (normalized === entry.prefix) {
      return entry.ttl
    }
  }
  return 0
}

logger.info('Loading libraries …')
const router = require('./router')
const dbAsync = require('./lib/db/db-async')
const metrics = require('./lib/metrics')
const { resolvePartnerKey } = require('./lib/api-keys')
const { renderApiLandingHtml } = require('./lib/landing-page')

;(async () => {
  // Start web service
  logger.info('Starting EDData API service')
  const app = new Koa()
  app.proxy = true // Proxy headers should be passed through

  // CORS configuration - allow configured origins (default: eddata.app)
  const escapedDomain = EDDATA_DOMAIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const subdomainPattern = new RegExp(`^https:\\/\\/[a-z0-9-]+\\.${escapedDomain}$`)

  app.use(koaCors({
    origin: (ctx) => {
      const origin = ctx.request.header.origin
      if (!origin) return ''
      if (EDDATA_ALLOWED_ORIGINS.includes(origin) || subdomainPattern.test(origin)) {
        return origin
      }
      if (process.env.NODE_ENV !== 'production' && /^http:\/\/localhost:\d+$/.test(origin)) {
        return origin
      }
      return ''
    },
    credentials: true,
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Origin', 'X-Requested-With', 'Content-Type', 'Accept', 'Authorization', 'X-Admin-Token', 'X-EDData-Key'],
    maxAge: 86400
  }))

  // Security headers via koa-helmet & cache headers
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"]
      }
    }
  }))
  app.use(async (ctx, next) => {
    ctx.set('EDData-API-Version', `${Package.version}`)
    ctx.set('Cache-Control', EDDATA_API_DEFAULT_CACHE_CONTROL)
    await next()
    if (ctx.status >= 400) {
      ctx.set('Cache-Control', 'no-store')
    }
  })

  // Optional X-EDData-Key partner authentication & tiered rate limiting
  app.use(async (ctx, next) => {
    if (!RATE_LIMIT_EXEMPT.has(ctx.path)) {
      const providedKey = ctx.get('X-EDData-Key')
      let limiter = apiRateLimiter
      let limitKey = ctx.ip
      let tier = 'public'

      if (providedKey) {
        const match = resolvePartnerKey(providedKey)
        if (!match.valid) {
          ctx.status = 401
          ctx.body = { status: 'unauthorized', message: 'Invalid X-EDData-Key' }
          return
        }
        ctx.state.partnerApp = match.app
        limiter = partnerRateLimiter
        limitKey = `partner:${match.app}:${ctx.ip}`
        tier = 'partner'
      }

      ctx.set('X-RateLimit-Tier', tier)
      try {
        await limiter.consume(limitKey)
      } catch (rateLimitErr) {
        metrics.rateLimitedTotal.inc()
        ctx.set('Retry-After', String(Math.ceil((rateLimitErr.msBeforeNext || 1000) / 1000)))
        ctx.status = 429
        ctx.body = { status: 'rate_limited', message: 'Too many requests' }
        return
      }
    }
    await next()
  })

  // Prometheus HTTP request counter & latency histogram
  app.use(async (ctx, next) => {
    if (ctx.path === '/metrics') return next()
    const endTimer = metrics.httpRequestDurationSeconds.startTimer()
    try {
      await next()
    } finally {
      const labels = {
        method: ctx.method,
        route: metrics.normalizeRoute(ctx),
        status: String(ctx.status || 500)
      }
      metrics.httpRequestsTotal.inc(labels)
      if (ctx.state.partnerApp) {
        metrics.partnerRequestsTotal.inc({ app: ctx.state.partnerApp, status: labels.status })
      }
      endTimer(labels)
    }
  })

  app.use(koaCompress())
  app.use(conditional())
  app.use(etag())

  // Backpressure handler for Piscina worker queue saturation
  app.use(async (ctx, next) => {
    try {
      await next()
    } catch (err) {
      if (err?.message && err.message.includes('Task queue is at limit')) {
        ctx.status = 503
        ctx.set('Retry-After', '5')
        ctx.body = {
          status: 'overloaded',
          message: 'Database worker queue is temporarily busy, please retry shortly'
        }
        return
      }
      throw err
    }
  })

  // In-memory LRU response cache for hot aggregate GET endpoints
  app.use(async (ctx, next) => {
    if (ctx.method !== 'GET') {
      await next()
      return
    }
    const ttl = getCacheTtlForPath(ctx.path)
    if (!ttl) {
      await next()
      return
    }
    const normalizedUrl = ctx.originalUrl.replace(/^\/api(?=\/v2\/)/, '')
    const cached = responseCache.get(normalizedUrl)
    if (cached !== undefined) {
      ctx.set('X-Cache', 'HIT')
      ctx.type = cached.type
      ctx.body = cached.body
      return
    }
    await next()
    if (
      ctx.status === 200 &&
      ctx.body !== undefined &&
      !Buffer.isBuffer(ctx.body) &&
      ctx.body?.status !== 'unavailable'
    ) {
      responseCache.set(normalizedUrl, {
        type: ctx.type || 'application/json',
        body: ctx.body
      }, { ttl })
      ctx.set('X-Cache', 'MISS')
    }
  })

  const rootHandler = async (ctx) => {
    const wantsHtml = ctx.get('Accept').includes('text/html') && ctx.query.format !== 'text'
    if (!wantsHtml) {
      ctx.type = 'text/plain; charset=utf-8'
      ctx.body = await printStats()
      return
    }
    let stats = {}
    try {
      const data = await fsPromises.readFile(path.join(EDDATA_CACHE_DIR, 'database-stats.json'), 'utf8')
      stats = JSON.parse(data)
    } catch {}
    ctx.set('Cache-Control', 'public, max-age=30')
    ctx.type = 'text/html; charset=utf-8'
    ctx.body = renderApiLandingHtml({ version: Package.version, stats })
  }

  router.get('/', rootHandler)
  router.get('/api', rootHandler)

  // Internal-only Prometheus metrics endpoint
  router.get('/metrics', async (ctx) => {
    if (!metrics.isInternalMetricsRequest(ctx)) {
      ctx.status = 403
      ctx.body = { error: 'Forbidden' }
      return
    }
    ctx.set('Cache-Control', 'no-store')
    ctx.type = metrics.register.contentType
    ctx.body = await metrics.register.metrics()
  })

  // Redirect all /v1 API routes to the new /v2 routes (preserving query string)
  router.get('/api/v1{/*path}', async (ctx) => {
    const rawPath = ctx.params.path
    const subpath = Array.isArray(rawPath) ? rawPath.join('/') : (rawPath || '')
    const qs = ctx.querystring ? `?${ctx.querystring}` : ''
    const newUrl = subpath ? `${EDDATA_API_BASE_URL}/v2/${subpath}${qs}` : `${EDDATA_API_BASE_URL}/v2/stats${qs}`
    ctx.redirect(newUrl)
  })

  // Global error handler (redact sensitive headers before logging)
  app.on('error', (err, ctx) => {
    const logFn = err?.upstream ? logger.warn.bind(logger) : logger.error.bind(logger)
    logFn({
      err,
      url: ctx?.url,
      method: ctx?.method,
      status: ctx?.status,
      userAgent: ctx?.headers?.['user-agent']
    }, err?.upstream ? 'Upstream service error' : 'Application error')
  })

  // Error handling middleware for actual errors (500s) - must be BEFORE routes
  app.use(async (ctx, next) => {
    try {
      await next()
    } catch (err) {
      metrics.errorsTotal.inc()

      const status = err.status || 500
      ctx.status = status
      if (status === 503 && err.upstream) {
        ctx.set('Retry-After', '30')
      }
      ctx.body = {
        status: 'error',
        message: err.expose
          ? (err.message || 'Upstream service error')
          : (status >= 500 ? 'Internal server error' : (err.message || 'Bad request')),
        timestamp: new Date().toISOString()
      }

      // Emit once so app.on('error') logs the full structured error without duplication
      ctx.app.emit('error', err, ctx)
    }
  })

  // Mount routes - must be AFTER error handler but BEFORE 404 handler
  app.use(router.routes())
  app.use(router.allowedMethods())

  const httpServer = app.listen(EDDATA_API_LOCAL_PORT)
  logger.info(await printStats())

  logger.info(`EDData API service started on port ${EDDATA_API_LOCAL_PORT}`)
  logger.info(`URL: ${EDDATA_API_BASE_URL}`)

  const shutdown = async (signal) => {
    logger.info(`Received ${signal}. Graceful shutdown...`)
    httpServer.close(async () => {
      try { await dbAsync.destroy() } catch {}
      process.exit(0)
    })
    setTimeout(() => process.exit(0), 5000).unref()
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
})()

process.on('exit', () => logger.info('Shutting down'))

process.on('uncaughtException', (e) => {
  logger.error({ err: e }, 'Uncaught exception')
  // Don't exit immediately, try to handle gracefully
  setTimeout(() => {
    logger.error('Forcing exit after uncaught exception')
    process.exit(1)
  }, 1000)
})

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason)
  // Don't exit for unhandled rejections, just log them
})

async function printStats () {
  const pathToStats = path.join(EDDATA_CACHE_DIR, 'database-stats.json')
  let stats = {}

  try {
    const data = await fsPromises.readFile(pathToStats, 'utf8')
    stats = JSON.parse(data)
  } catch (error) {
    // File doesn't exist or can't be read, use empty stats
    if (error.code === 'ENOENT') {
      logger.warn('Database stats not yet generated - waiting for collector')
    }
    stats = {}
  }

  try {
    return `EDData API v${Package.version} Online\n` +
      '--------------------------\n' +
      ((Object.keys(stats).length > 0)
        ? 'Locations:\n' +
        `* Star systems: ${stats?.systems?.toLocaleString() ?? 'N/A'}\n` +
        `* Points of interest: ${stats?.pointsOfInterest?.toLocaleString() ?? 'N/A'}\n` +
        'Stations:\n' +
        `* Stations: ${stats?.stations?.stations?.toLocaleString() ?? 'N/A'}\n` +
        `* Fleet Carriers: ${stats?.stations?.carriers?.toLocaleString() ?? 'N/A'}\n` +
        `* Updated in last 24 hours: ${stats?.stations?.updatedInLast24Hours?.toLocaleString() ?? 'N/A'}\n` +
        'Trade:\n' +
        `* Markets: ${stats?.trade?.markets?.toLocaleString() ?? 'N/A'}\n` +
        `* Orders: ${stats?.trade?.orders?.toLocaleString() ?? 'N/A'}\n` +
        `* Updated in last 24 hours: ${stats?.trade?.updatedInLast24Hours?.toLocaleString() ?? 'N/A'}\n` +
        `* Unique commodities: ${stats?.trade?.uniqueCommodities?.toLocaleString() ?? 'N/A'}\n` +
        `Stats last updated: ${stats?.timestamp ?? 'N/A'}`
        : 'Stats not yet generated\n' +
        'Waiting for eddata-collector to generate database statistics...\n' +
        'This is normal on first startup.')
  } catch (error) {
    logger.error({ err: error }, 'Error generating stats')
    return 'Error: Could not load stats'
  }
}
