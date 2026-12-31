const crypto = require('crypto')
const path = require('path')
const fsPromises = require('fs/promises')
const KoaRouter = require('@koa/router')
const Package = require('../package.json')
const { getOpenApiJson, getOpenApiYaml } = require('../lib/openapi')

const {
  EDDATA_DOMAIN,
  EDDATA_ADMIN_TOKEN,
  EDDATA_API_BASE_URL,
  EDDATA_CACHE_DIR,
  EDDATA_BACKUP_DIR,
  EDDATA_DOWNLOADS_DIR,
  EDDATA_SYSTEMS_DB,
  EDDATA_LOCATIONS_DB,
  EDDATA_STATIONS_DB,
  EDDATA_TRADE_DB
} = require('../lib/consts')

const routes = {
  health: require('./api/health'),
  news: require('./api/news'),
  commodities: require('./api/commodities'),
  systems: require('./api/systems'),
  systemsCommodities: require('./api/systems/commodities'),
  systemsCommodity: require('./api/systems/commodity'),
  markets: require('./api/markets'),
  stations: require('./api/stations'),
  search: require('./api/search'),
  mining: require('./api/mining'),
  shipyard: require('./api/shipyard'),
  tradeLoops: require('./api/trade-loops')
}
const router = new KoaRouter()
const dbAsync = require('../lib/db/db-async')

router.get('/api/v2', (ctx, next) => ctx.redirect(`${EDDATA_API_BASE_URL}/v2/stats`))
router.get('/v2', (ctx, next) => ctx.redirect(`${EDDATA_API_BASE_URL}/v2/stats`))

router.get('/api/v2/version', (ctx, next) => {
  ctx.body = { version: Package.version }
})

router.get('/v2/version', (ctx, next) => {
  ctx.body = { version: Package.version }
})

// Endpoints listing (with and without /api prefix)
const endpointsHandler = (ctx, next) => {
  const endpoints = {
    general: [
      { method: 'GET', path: '/v2/version', description: 'Get API version' },
      { method: 'GET', path: '/v2/health', description: 'Basic health check' },
      { method: 'GET', path: '/api/health', description: 'Standard health check' },
      { method: 'GET', path: '/api/health/database', description: 'Database health check' },
      { method: 'GET', path: '/api/status', description: 'Server status check' },
      { method: 'GET', path: '/v2/stats', description: 'Database statistics' },
      { method: 'GET', path: '/v2/stats/database/size', description: 'Database size information' },
      { method: 'GET', path: '/v2/stats/database/tables', description: 'Table-level statistics' },
      { method: 'GET', path: '/v2/endpoints', description: 'List all available endpoints' },
      { method: 'GET', path: '/api/endpoints', description: 'List all available endpoints (legacy)' },
      { method: 'GET', path: '/openapi.json', description: 'Machine-readable OpenAPI 3.1.0 specification (JSON)' },
      { method: 'GET', path: '/openapi.yaml', description: 'Machine-readable OpenAPI 3.1.0 specification (YAML)' }
    ],
    news: [
      { method: 'GET', path: '/v2/news/galnet', description: 'Latest Galnet news articles' },
      { method: 'GET', path: '/v2/news/commodities', description: 'Recent commodity market updates (ticker)' }
    ],
    commodities: [
      { method: 'GET', path: '/v2/commodities', description: 'All traded commodities with price ranges' },
      { method: 'GET', path: '/v2/commodities/top', description: 'Top 30 commodities by trading activity' },
      { method: 'GET', path: '/v2/commodity/name/{commodityName}', description: 'Summary for specific commodity' },
      { method: 'GET', path: '/v2/commodity/name/{commodityName}/imports', description: 'Places importing commodity (sell locations)' },
      { method: 'GET', path: '/v2/commodity/name/{commodityName}/exports', description: 'Places exporting commodity (buy locations)' }
    ],
    systems: [
      { method: 'GET', path: '/v2/system/name/{systemName}', description: 'System information by name' },
      { method: 'GET', path: '/v2/system/address/{systemAddress}', description: 'System information by address' },
      { method: 'GET', path: '/v2/systems/top', description: 'Top 30 systems by station count' },
      { method: 'GET', path: '/v2/system/name/{systemName}/status', description: 'System status from EDSM' },
      { method: 'GET', path: '/v2/system/name/{systemName}/bodies', description: 'System bodies from EDSM' },
      { method: 'GET', path: '/v2/system/name/{systemName}/markets', description: 'All markets in system' },
      { method: 'GET', path: '/v2/system/name/{systemName}/stations', description: 'All stations in system' },
      { method: 'GET', path: '/v2/system/name/{systemName}/nearby', description: 'Nearby systems' },
      { method: 'GET', path: '/v2/system/name/{systemName}/nearest/{service}', description: 'Nearest station with service' },
      { method: 'GET', path: '/v2/system/name/{systemName}/commodities', description: 'All trade orders in system' },
      { method: 'GET', path: '/v2/system/name/{systemName}/commodities/imports', description: 'System imports (sell locations)' },
      { method: 'GET', path: '/v2/system/name/{systemName}/commodities/exports', description: 'System exports (buy locations)' },
      { method: 'GET', path: '/v2/system/name/{systemName}/commodity/name/{commodityName}', description: 'Commodity orders in specific system' },
      { method: 'GET', path: '/v2/system/name/{systemName}/commodity/name/{commodityName}/nearby/imports', description: 'Nearby imports for commodity' },
      { method: 'GET', path: '/v2/system/name/{systemName}/commodity/name/{commodityName}/nearby/exports', description: 'Nearby exports for commodity' }
    ],
    stations: [
      { method: 'GET', path: '/v2/stations', description: 'List stations with optional ?type=FleetCarrier&limit=500 filter' },
      { method: 'GET', path: '/v2/stations/top', description: 'Top 30 stations by service count' }
    ],
    markets: [
      { method: 'GET', path: '/v2/market/{marketId}/commodities', description: 'All commodity orders for market' },
      { method: 'GET', path: '/v2/market/{marketId}/commodity/name/{commodityName}', description: 'Commodity info for specific market' }
    ],
    search: [
      { method: 'GET', path: '/v2/search/system/name/{searchTerm}', description: 'Search systems by name' },
      { method: 'GET', path: '/v2/search/station/name/{searchTerm}', description: 'Search stations by name' }
    ],
    mining: [
      { method: 'GET', path: '/v2/mining/commodities', description: 'List all tracked ring hotspot minerals with totals' },
      { method: 'GET', path: '/v2/mining/hotspots', description: 'Find mining ring hotspots by commodity, distance, ringClass, reserveLevel & minCount (includes top sell stations)' },
      { method: 'GET', path: '/v2/mining/rings', description: 'Find planetary rings by ringClass, reserveLevel & distance' },
      { method: 'GET', path: '/v2/system/name/{systemName}/rings', description: 'List all planetary rings and hotspots in a system' }
    ],
    shipyard: [
      { method: 'GET', path: '/v2/shipyard/ships', description: 'List all tracked ships with station counts' },
      { method: 'GET', path: '/v2/shipyard/ship/{shipName}', description: 'Find nearest stations selling a specific ship' },
      { method: 'GET', path: '/v2/outfitting/modules', description: 'List or search tracked outfitting modules' },
      { method: 'GET', path: '/v2/outfitting/module/{moduleName}', description: 'Find nearest stations selling a specific module' }
    ],
    trade: [
      { method: 'GET', path: '/v2/trade/loops', description: 'Find highest-profit A↔B round-trip trade loops' }
    ]
  }

  const totalEndpoints = Object.values(endpoints).reduce((sum, category) => sum + category.length, 0)

  ctx.body = {
    version: Package.version,
    baseUrl: `https://api.${EDDATA_DOMAIN}`,
    totalEndpoints,
    note: 'All endpoints support multiple patterns: /api/v2/*, /v2/*, and some legacy /api/* paths',
    categories: endpoints,
    timestamp: new Date().toISOString()
  }
}

router.get('/api/v2/endpoints', endpointsHandler)
router.get('/v2/endpoints', endpointsHandler)
router.get('/api/endpoints', endpointsHandler)

const openApiJsonHandler = (ctx) => {
  ctx.set('Content-Type', 'application/openapi+json; charset=utf-8')
  ctx.body = getOpenApiJson()
}

const openApiYamlHandler = (ctx) => {
  ctx.set('Content-Type', 'application/yaml; charset=utf-8')
  ctx.body = getOpenApiYaml()
}

router.get('/openapi.json', openApiJsonHandler)
router.get('/api/openapi.json', openApiJsonHandler)
router.get('/openapi.yaml', openApiYamlHandler)
router.get('/api/openapi.yaml', openApiYamlHandler)

// Stats endpoint (with and without /api prefix)
const statsHandler = async (ctx, next) => {
  try {
    const statsPath = path.join(EDDATA_CACHE_DIR, 'database-stats.json')
    const data = await fsPromises.readFile(statsPath, 'utf8')
    ctx.body = JSON.parse(data)
  } catch (error) {
    console.warn('⚠️  Stats unavailable:', error.message)
    // Always return 200 with fallback data to avoid 503 errors
    ctx.status = 200
    ctx.body = {
      systems: 0,
      pointsOfInterest: 0,
      stations: {
        stations: 0,
        carriers: 0,
        updatedInLast24Hours: 0
      },
      trade: {
        markets: 0,
        orders: 0,
        updatedInLast24Hours: 0,
        uniqueCommodities: 0
      },
      timestamp: new Date().toISOString(),
      status: 'unavailable',
      message: 'Database statistics temporarily unavailable'
    }
  }
}

router.get('/api/v2/stats', statsHandler)
router.get('/v2/stats', statsHandler)

function isAuthorizedAdmin (ctx) {
  if (!EDDATA_ADMIN_TOKEN) return false
  const authHeader = ctx.get('Authorization')
  const bearerToken = authHeader && authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : ''
  const provided = bearerToken || ctx.get('X-Admin-Token') || ''
  if (!provided) return false
  const expectedBuf = Buffer.from(EDDATA_ADMIN_TOKEN, 'utf8')
  const providedBuf = Buffer.from(provided, 'utf8')
  if (expectedBuf.length !== providedBuf.length) return false
  return crypto.timingSafeEqual(expectedBuf, providedBuf)
}

// Trigger stats regeneration (POST endpoint)
// Protected with EDDATA_ADMIN_TOKEN and forwarded to eddata-collector
const refreshStatsHandler = async (ctx, next) => {
  ctx.set('Cache-Control', 'no-store')

  if (!EDDATA_ADMIN_TOKEN) {
    ctx.status = 503
    ctx.body = { status: 'disabled', message: 'Stats refresh is disabled (EDDATA_ADMIN_TOKEN not configured)' }
    return
  }

  if (!isAuthorizedAdmin(ctx)) {
    ctx.status = 401
    ctx.body = { status: 'unauthorized', message: 'Valid admin token required' }
    return
  }

  const collectorHost = process.env.EDDATA_COLLECTOR_HOST || 'eddata-collector'
  const collectorPort = process.env.EDDATA_COLLECTOR_LOCAL_PORT || '3002'

  console.log(`Stats refresh requested via API - forwarding to ${collectorHost}:${collectorPort}`)

  try {
    const collectorUrl = `http://${collectorHost}:${collectorPort}/refresh-stats`
    const response = await fetch(collectorUrl, {
      method: 'POST',
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: `Bearer ${EDDATA_ADMIN_TOKEN}`
      }
    })

    if (response.status === 409 || response.status === 429) {
      const retryAfter = response.headers.get('retry-after')
      if (retryAfter) ctx.set('Retry-After', retryAfter)
      const body = await response.json().catch(() => ({}))
      ctx.status = response.status
      ctx.body = body
      return
    }

    if (response.status !== 200 && response.status !== 202) {
      throw new Error(`Collector returned status ${response.status}`)
    }

    ctx.status = 202
    ctx.body = {
      status: 'triggered',
      message: 'Stats regeneration has been triggered successfully',
      note: 'Stats generation runs in the background and may take several minutes',
      timestamp: new Date().toISOString()
    }
  } catch (error) {
    console.error('Failed to trigger stats refresh:', error.message)
    ctx.status = 503
    ctx.body = {
      status: 'error',
      message: 'Failed to trigger stats refresh',
      timestamp: new Date().toISOString()
    }
  }
}

router.post('/api/v2/refresh-stats', refreshStatsHandler)
router.post('/v2/refresh-stats', refreshStatsHandler)

async function safeFileSize (filePath) {
  try {
    const stat = await fsPromises.stat(filePath)
    return stat.size
  } catch {
    return 0
  }
}

// Database size endpoints (uses real fs.stat sizes instead of OOM-prone GROUP_CONCAT over 150M rows)
const databaseSizeHandler = async (ctx, next) => {
  try {
    const [
      systemsInfo,
      stationsInfo,
      tradeInfo,
      ringsInfo,
      systemsSize,
      locationsSize,
      stationsSize,
      tradeSize
    ] = await Promise.all([
      dbAsync.get('SELECT COUNT(*) as totalSystems FROM systems.systems'),
      dbAsync.get('SELECT COUNT(*) as totalStations FROM stations.stations'),
      dbAsync.get('SELECT COUNT(*) as totalOrders FROM trade.commodities'),
      dbAsync.get('SELECT COUNT(*) as totalRings FROM locations.rings').catch(() => ({ totalRings: 0 })),
      safeFileSize(EDDATA_SYSTEMS_DB),
      safeFileSize(EDDATA_LOCATIONS_DB),
      safeFileSize(EDDATA_STATIONS_DB),
      safeFileSize(EDDATA_TRADE_DB)
    ])

    const totalSizeBytes = systemsSize + locationsSize + stationsSize + tradeSize
    const totalRecords =
      (systemsInfo?.totalSystems || 0) +
      (ringsInfo?.totalRings || 0) +
      (stationsInfo?.totalStations || 0) +
      (tradeInfo?.totalOrders || 0)

    ctx.body = {
      databases: {
        systems: {
          records: systemsInfo?.totalSystems || 0,
          estimatedSizeBytes: systemsSize,
          estimatedSizeMB: Math.round(systemsSize / 1024 / 1024 * 100) / 100
        },
        locations: {
          records: ringsInfo?.totalRings || 0,
          estimatedSizeBytes: locationsSize,
          estimatedSizeMB: Math.round(locationsSize / 1024 / 1024 * 100) / 100
        },
        stations: {
          records: stationsInfo?.totalStations || 0,
          estimatedSizeBytes: stationsSize,
          estimatedSizeMB: Math.round(stationsSize / 1024 / 1024 * 100) / 100
        },
        trade: {
          records: tradeInfo?.totalOrders || 0,
          estimatedSizeBytes: tradeSize,
          estimatedSizeMB: Math.round(tradeSize / 1024 / 1024 * 100) / 100
        }
      },
      summary: {
        totalRecords,
        totalEstimatedSizeBytes: totalSizeBytes,
        totalEstimatedSizeMB: Math.round(totalSizeBytes / 1024 / 1024 * 100) / 100,
        totalEstimatedSizeGB: Math.round(totalSizeBytes / 1024 / 1024 / 1024 * 100) / 100
      },
      timestamp: new Date().toISOString()
    }
  } catch (error) {
    console.warn('⚠️  Database size unavailable:', error.message)
    // Always return 200 with fallback data to avoid 503 errors
    ctx.status = 200
    ctx.body = {
      databases: {
        systems: { records: 0, estimatedSizeBytes: 0, estimatedSizeMB: 0 },
        locations: { records: 0, estimatedSizeBytes: 0, estimatedSizeMB: 0 },
        stations: { records: 0, estimatedSizeBytes: 0, estimatedSizeMB: 0 },
        trade: { records: 0, estimatedSizeBytes: 0, estimatedSizeMB: 0 }
      },
      summary: {
        totalRecords: 0,
        totalEstimatedSizeBytes: 0,
        totalEstimatedSizeMB: 0,
        totalEstimatedSizeGB: 0
      },
      timestamp: new Date().toISOString(),
      status: 'unavailable',
      note: 'Database size information temporarily unavailable'
    }
  }
}

router.get('/api/v2/stats/database/size', databaseSizeHandler)
router.get('/v2/stats/database/size', databaseSizeHandler)

// Detailed table statistics
const tableStatsHandler = async (ctx, next) => {
  try {
    const [systemsTables, locationsTables, stationsTables, tradeTables] = await Promise.all([
      dbAsync.all(`
        SELECT name as tableName, 'systems' as database
        FROM systems.sqlite_master
        WHERE type='table' AND name NOT LIKE 'sqlite_%'
      `),
      dbAsync.all(`
        SELECT name as tableName, 'locations' as database
        FROM locations.sqlite_master
        WHERE type='table' AND name NOT LIKE 'sqlite_%'
      `),
      dbAsync.all(`
        SELECT name as tableName, 'stations' as database
        FROM stations.sqlite_master
        WHERE type='table' AND name NOT LIKE 'sqlite_%'
      `),
      dbAsync.all(`
        SELECT name as tableName, 'trade' as database
        FROM trade.sqlite_master
        WHERE type='table' AND name NOT LIKE 'sqlite_%'
      `)
    ])

    const allTables = [...systemsTables, ...locationsTables, ...stationsTables, ...tradeTables]
      .filter(t => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(t.tableName))

    const tableDetails = await Promise.all(allTables.map(async (table) => {
      try {
        const countResult = await dbAsync.get(`SELECT COUNT(*) as count FROM "${table.database}"."${table.tableName}"`)
        return {
          database: table.database,
          tableName: table.tableName,
          recordCount: countResult?.count || 0
        }
      } catch (err) {
        console.warn(`Could not get count for ${table.database}.${table.tableName}:`, err.message)
        return {
          database: table.database,
          tableName: table.tableName,
          recordCount: 0
        }
      }
    }))

    ctx.body = {
      tables: tableDetails,
      summary: {
        totalTables: tableDetails.length,
        totalRecords: tableDetails.reduce((sum, table) => sum + (table.recordCount || 0), 0)
      },
      timestamp: new Date().toISOString()
    }
  } catch (error) {
    console.warn('⚠️  Table stats unavailable:', error.message)
    // Always return 200 with fallback data to avoid 503 errors
    ctx.status = 200
    ctx.body = {
      tables: [],
      summary: {
        totalTables: 0,
        totalRecords: 0
      },
      timestamp: new Date().toISOString(),
      status: 'unavailable',
      message: 'Table statistics temporarily unavailable'
    }
  }
}

router.get('/api/v2/stats/database/tables', tableStatsHandler)
router.get('/v2/stats/database/tables', tableStatsHandler)

const stationTypesStatsHandler = async (ctx) => {
  const stationTypes = await dbAsync.all(`
      SELECT stationType, COUNT(*) as count FROM stations.stations
      GROUP BY stationType
      ORDER BY stationType
    `)
  const response = {
    stationTypes: {},
    total: 0,
    timestamp: new Date().toISOString()
  }
  stationTypes.forEach(obj => {
    response.stationTypes[obj.stationType] = obj.count
    response.total += obj.count
  })
  ctx.body = response
}

router.get('/api/v2/stats/stations/types', stationTypesStatsHandler)
router.get('/v2/stats/stations/types', stationTypesStatsHandler)

const stationEconomiesStatsHandler = async (ctx) => {
  const primaryEconomies = await dbAsync.all(`
      SELECT primaryEconomy, COUNT(*) as count FROM stations.stations
        WHERE stationType != 'FleetCarrier'
        GROUP BY primaryEconomy
        ORDER BY primaryEconomy
    `)
  const secondaryEconomies = await dbAsync.all(`
    SELECT secondaryEconomy, COUNT(*) as count FROM stations.stations
      WHERE stationType != 'FleetCarrier'
      GROUP BY secondaryEconomy
      ORDER BY secondaryEconomy
    `)
  const fleetCarriers = await dbAsync.get(`
    SELECT COUNT(*) as count FROM stations.stations WHERE stationType = 'FleetCarrier'
  `)

  const response = {
    primary: {},
    secondary: {},
    fleetCarriers: fleetCarriers?.count || 0,
    timestamp: new Date().toISOString()
  }

  primaryEconomies.forEach(result => {
    response.primary[result.primaryEconomy] = result.count
  })
  secondaryEconomies.forEach(result => {
    response.secondary[result.secondaryEconomy] = result.count
  })

  ctx.body = response
}

router.get('/api/v2/stats/stations/economies', stationEconomiesStatsHandler)
router.get('/v2/stats/stations/economies', stationEconomiesStatsHandler)

const backupHandler = async (ctx, next) => {
  try {
    const backupsPath = path.join(EDDATA_BACKUP_DIR, 'backup.json')
    const downloadsPath = path.join(EDDATA_DOWNLOADS_DIR, 'downloads.json')

    const [backupsData, downloadsData] = await Promise.all([
      fsPromises.readFile(backupsPath, 'utf8'),
      fsPromises.readFile(downloadsPath, 'utf8')
    ])

    let backups, downloads
    try {
      backups = JSON.parse(backupsData)
      downloads = JSON.parse(downloadsData)
    } catch (parseError) {
      console.warn('⚠️  Invalid JSON in backup data:', parseError.message)
      throw new Error('Backup data format error')
    }

    for (const database of backups.databases || []) {
      if (downloads[database.name]) {
        database.download = {
          url: downloads[database.name].url,
          updated: downloads[database.name].created,
          size: downloads[database.name].size,
          sha256: downloads[database.name].sha256
        }
      }
    }

    ctx.body = {
      started: backups.started,
      completed: backups.completed,
      databases: backups.databases
    }
  } catch (error) {
    console.warn('⚠️  Backup data unavailable:', error.message)
    // Always return 200 with fallback data to avoid 503 errors
    ctx.status = 200
    ctx.body = {
      started: null,
      completed: null,
      databases: [],
      status: 'unavailable',
      message: 'Backup information temporarily unavailable'
    }
  }
}

router.get('/api/v2/backup', backupHandler)
router.get('/v2/backup', backupHandler)

routes.health(router)
routes.news(router)
routes.commodities(router)
routes.systems(router)
routes.systemsCommodities(router)
routes.systemsCommodity(router)
routes.markets(router)
routes.stations(router)
routes.search(router)
routes.mining(router)
routes.shipyard(router)
routes.tradeLoops(router)

module.exports = router
