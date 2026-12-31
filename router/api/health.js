const dbAsync = require('../../lib/db/db-async')
const Package = require('../../package.json')
const logger = require('../../lib/logger')

module.exports = (router) => {
  // Simple health check endpoint (no DB queries to avoid crashes)
  router.get('/api/health', async (ctx) => {
    ctx.status = 200
    ctx.body = {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: Math.floor(process.uptime()),
      version: Package.version
    }
  })

  // Status endpoint (alias for health)
  router.get('/api/status', async (ctx) => {
    ctx.status = 200
    ctx.body = {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: Math.floor(process.uptime()),
      version: Package.version
    }
  })

  // Alternative health endpoint
  router.get('/v2/health', async (ctx) => {
    ctx.status = 200
    ctx.body = {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: Math.floor(process.uptime())
    }
  })

  // Database health check (O(1) probe instead of 150M-row COUNT(*))
  router.get('/api/health/database', async (ctx) => {
    try {
      const [systemsProbe, stationsProbe] = await Promise.all([
        dbAsync.get('SELECT 1 AS ok FROM systems.systems LIMIT 1'),
        dbAsync.get('SELECT 1 AS ok FROM stations.stations LIMIT 1')
      ])

      ctx.status = 200
      ctx.body = {
        status: 'healthy',
        timestamp: new Date().toISOString(),
        database: {
          systemsReachable: Boolean(systemsProbe),
          stationsReachable: Boolean(stationsProbe),
          connected: true
        }
      }
    } catch (error) {
      logger.error({ err: error }, 'Database health check failed')
      ctx.status = 503
      ctx.body = {
        status: 'unhealthy',
        timestamp: new Date().toISOString(),
        error: 'Database unavailable',
        database: {
          connected: false
        }
      }
    }
  })
}
