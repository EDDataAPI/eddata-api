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
  EDDATA_CACHE_DIR
} = require('./lib/consts')

console.log('Loading dependancies …')
const process = require('process')
const path = require('path')
const fs = require('fs')
const fsPromises = require('fs/promises')
const Koa = require('koa')
const koaBodyParser = require('koa-bodyparser')
const koaCompress = require('koa-compress')
const koaCors = require('@koa/cors')
const helmet = require('koa-helmet')
const { RateLimiterMemory } = require('rate-limiter-flexible')

const apiRateLimiter = new RateLimiterMemory({ points: 180, duration: 60 })

console.log('Loading libraries …')
const router = require('./router')

;(async () => {
  // Start web service
  console.log('Starting EDData API service')
  const app = new Koa()
  app.use(koaBodyParser())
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
    allowHeaders: ['Origin', 'X-Requested-With', 'Content-Type', 'Accept', 'Authorization', 'X-Admin-Token'],
    maxAge: 86400
  }))

  // Security headers via koa-helmet & cache headers
  app.use(helmet())
  app.use((ctx, next) => {
    ctx.set('EDData-API-Version', `${Package.version}`)
    ctx.set('Cache-Control', EDDATA_API_DEFAULT_CACHE_CONTROL)
    return next()
  })

  // Global IP rate limiting via rate-limiter-flexible (skip health endpoints)
  app.use(async (ctx, next) => {
    if (!ctx.path.endsWith('/health')) {
      try {
        await apiRateLimiter.consume(ctx.ip)
      } catch (rateLimitErr) {
        ctx.set('Retry-After', String(Math.ceil((rateLimitErr.msBeforeNext || 1000) / 1000)))
        ctx.status = 429
        ctx.body = { status: 'rate_limited', message: 'Too many requests' }
        return
      }
    }
    await next()
  })

  app.use(koaCompress())

  // Removing the robots.txt Disallow all config now the trade db and website
  // have both been optimised. Will restore this if bot traffic seems to be
  // impacting legitimate traffic again.
  /*
  router.get('/api/robots.txt', async (ctx) => {
    ctx.type = 'text/plain'
    ctx.body = 'User-agent: *\nDisallow: /*'
  })
  */

  router.get('/', async (ctx) => { ctx.body = await printStats() })
  router.get('/api', async (ctx) => { ctx.body = await printStats() })

  // Redirect all /v1 API routes to the new /v2 routes
  // Note: In @koa/router v15+, we use a wildcard matcher
  router.get('/api/v1/{/*path}', async (ctx) => {
    const path = ctx.params.path || ''
    const newUrl = `${EDDATA_API_BASE_URL}/v2/${path}`
    ctx.redirect(newUrl)
  })

  // Global error handler
  app.on('error', (err, ctx) => {
    console.error('Application error:', err.message, err.stack)
    if (ctx) {
      console.error('Request details:', {
        url: ctx.url,
        method: ctx.method,
        headers: ctx.headers
      })
    }
  })

  // Error handling middleware for actual errors (500s) - must be BEFORE routes
  app.use(async (ctx, next) => {
    try {
      await next()
    } catch (err) {
      console.error('Request error:', err.message)

      // Return appropriate error status
      ctx.status = err.status || 500
      ctx.body = {
        status: 'error',
        message: err.message || 'Internal server error',
        timestamp: new Date().toISOString()
      }

      // Still emit the error for logging
      ctx.app.emit('error', err, ctx)
    }
  })

  // Mount routes - must be AFTER error handler but BEFORE 404 handler
  app.use(router.routes())
  app.use(router.allowedMethods())

  app.listen(EDDATA_API_LOCAL_PORT)
  console.log(await printStats())

  console.log(`EDData API service started on port ${EDDATA_API_LOCAL_PORT}`)
  console.log(`URL: ${EDDATA_API_BASE_URL}`)
})()

process.on('exit', () => console.log('Shutting down'))

process.on('uncaughtException', (e) => {
  console.error('Uncaught exception:', e.message, e.stack)
  // Don't exit immediately, try to handle gracefully
  setTimeout(() => {
    console.error('Forcing exit after uncaught exception')
    process.exit(1)
  }, 1000)
})

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason)
  // Don't exit for unhandled rejections, just log them
})

// Graceful shutdown handling
process.on('SIGINT', () => {
  console.log('\nReceived SIGINT. Graceful shutdown...')
  process.exit(0)
})

process.on('SIGTERM', () => {
  console.log('\nReceived SIGTERM. Graceful shutdown...')
  process.exit(0)
})

async function printStats () {
  const pathToStats = path.join(EDDATA_CACHE_DIR, 'database-stats.json')
  let stats = {}

  try {
    await fsPromises.access(pathToStats, fs.constants.F_OK)
    const data = await fsPromises.readFile(pathToStats, 'utf8')
    stats = JSON.parse(data)
  } catch (error) {
    // File doesn't exist or can't be read, use empty stats
    if (error.code === 'ENOENT') {
      console.warn('⚠️  Database stats not yet generated - waiting for collector')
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
    console.error('Error generating stats:', error)
    return 'Error: Could not load stats'
  }
}
