const fs = require('fs')
const path = require('path')
const { paramAsBoolean } = require('../../lib/utils/parse-query-params')
const dbAsync = require('../../lib/db/db-async')
const { EDDATA_CACHE_DIR, DEFAULT_MAX_RESULTS_AGE, MAX_RESULTS_AGE } = require('../../lib/consts')
const NotFoundResponse = require('../../lib/response/not-found')
const { getISODate } = require('../../lib/utils/dates')
const { getSystem } = require('../../lib/utils/get-system')
const {
  safeParseProhibited,
  parsePositiveInt,
  parseLandingPadSize,
  buildStationTypeSqlFilter
} = require('../../lib/utils/safe-json')

const COMMODITIES_REPORT = path.join(EDDATA_CACHE_DIR, 'commodities.json')
const DEFAULT_COMMODITY_SORTED_RESULTS = 100
const MAX_COMMODITY_SORTED_RESULTS = 500
const MAX_COMMODITY_SEARCH_DISTANCE = 1000

module.exports = (router) => {
  // Get all commodities (with and without /api prefix)
  router.get('/api/v2/commodities', async (ctx, next) => {
    try {
      if (!fs.existsSync(COMMODITIES_REPORT)) {
        console.warn('⚠️  Commodities report not found')
        ctx.status = 200
        ctx.body = { commodities: [], status: 'unavailable', message: 'Commodities data temporarily unavailable' }
        return
      }
      const data = fs.readFileSync(COMMODITIES_REPORT, 'utf8')
      const parsed = JSON.parse(data)
      ctx.body = parsed.commodities || []
    } catch (e) {
      console.warn('⚠️  Commodities data unavailable:', e.message)
      ctx.status = 200
      ctx.body = { commodities: [], status: 'unavailable', message: 'Commodities data temporarily unavailable' }
    }
  })
  router.get('/v2/commodities', async (ctx, next) => {
    try {
      if (!fs.existsSync(COMMODITIES_REPORT)) {
        console.warn('⚠️  Commodities report not found')
        ctx.status = 200
        ctx.body = { commodities: [], status: 'unavailable', message: 'Commodities data temporarily unavailable' }
        return
      }
      const data = fs.readFileSync(COMMODITIES_REPORT, 'utf8')
      const parsed = JSON.parse(data)
      ctx.body = parsed.commodities || []
    } catch (e) {
      console.warn('⚠️  Commodities data unavailable:', e.message)
      ctx.status = 200
      ctx.body = { commodities: [], status: 'unavailable', message: 'Commodities data temporarily unavailable' }
    }
  })

  // Get specific commodity by name (with and without /api prefix)
  router.get('/api/v2/commodity/name/:commodityName', async (ctx, next) => {
    try {
      let { commodityName } = ctx.params
      // Enhanced input validation and sanitization
      if (!commodityName || typeof commodityName !== 'string') {
        return NotFoundResponse(ctx, 'Invalid commodity name')
      }
      commodityName = commodityName.trim().toLowerCase().replace(/[^a-zA-Z0-9]/g, '')
      if (commodityName.length === 0 || commodityName.length > 50) {
        return NotFoundResponse(ctx, 'Commodity name invalid length')
      }
      const pathToFile = path.join(EDDATA_CACHE_DIR, 'commodities', commodityName, `${commodityName}.json`)
      if (!fs.existsSync(pathToFile)) return NotFoundResponse(ctx, 'Commodity not found')
      const data = fs.readFileSync(pathToFile, 'utf8')
      ctx.body = JSON.parse(data)
    } catch (error) {
      console.warn('⚠️  Commodity detail unavailable:', error.message)
      ctx.status = 200
      ctx.body = {
        commodityName: ctx.params.commodityName,
        status: 'unavailable',
        message: 'Commodity details temporarily unavailable'
      }
    }
  })
  router.get('/v2/commodity/name/:commodityName', async (ctx, next) => {
    try {
      let { commodityName } = ctx.params
      commodityName = commodityName.trim().toLowerCase().replace(/[^a-zA-Z0-9]/g, '')
      const pathToFile = path.join(EDDATA_CACHE_DIR, 'commodities', `${commodityName}`, `${commodityName}.json`)
      if (!fs.existsSync(pathToFile)) return NotFoundResponse(ctx, 'Commodity not found')
      const data = fs.readFileSync(pathToFile, 'utf8')
      ctx.body = JSON.parse(data)
    } catch (error) {
      console.warn('⚠️  Commodity detail unavailable:', error.message)
      ctx.status = 200
      ctx.body = {
        commodityName: ctx.params.commodityName,
        status: 'unavailable',
        message: 'Commodity details temporarily unavailable'
      }
    }
  })

  // Commodity imports handler (shared logic for both routes)
  const commodityImportsHandler = async (ctx, next) => {
    const { commodityName } = ctx.params
    let {
      minVolume = 1,
      minPrice = 1,
      fleetCarriers = null,
      minLandingPadSize = null,
      stationType = null,
      limit = DEFAULT_COMMODITY_SORTED_RESULTS,
      maxDaysAgo = DEFAULT_MAX_RESULTS_AGE,
      systemAddress = null,
      systemName = null,
      maxDistance = null
    } = ctx.query

    // Enforce maximum age limit (trading data older than 2 weeks is unreliable)
    maxDaysAgo = Math.min(parseInt(maxDaysAgo, 10) || DEFAULT_MAX_RESULTS_AGE, MAX_RESULTS_AGE)
    minVolume = parsePositiveInt(minVolume, 1)
    minPrice = parsePositiveInt(minPrice, 1)
    const safeLimit = Math.min(
      Math.max(parsePositiveInt(limit, DEFAULT_COMMODITY_SORTED_RESULTS) || DEFAULT_COMMODITY_SORTED_RESULTS, 1),
      MAX_COMMODITY_SORTED_RESULTS
    )

    const sqlQueryParams = {
      commodityName: commodityName.toLowerCase()
    }

    const filters = [
      `AND (c.demand >= ${minVolume} OR (c.demand = 0 AND c.demandBracket > 0))`,
      `AND c.sellPrice >= ${minPrice}`,
      `AND c.updatedAtDay > '${getISODate(`-${maxDaysAgo}`)}'`
    ]

    const safePadSize = parseLandingPadSize(minLandingPadSize)
    if (safePadSize) {
      filters.push(`AND s.maxLandingPadSize >= ${safePadSize}`)
    }

    const stationTypeFilter = buildStationTypeSqlFilter(stationType)
    if (stationTypeFilter) {
      filters.push(stationTypeFilter)
    }

    const systemSpecified = (systemAddress || systemName)
    if (systemSpecified) {
      const systemIdentifer = systemAddress ?? systemName
      const systemIdentiferType = systemAddress ? 'address' : 'name'
      const system = await getSystem(systemIdentifer, systemIdentiferType)
      if (!system) return NotFoundResponse(ctx, 'System not found')
      sqlQueryParams.systemX = system.systemX
      sqlQueryParams.systemY = system.systemY
      sqlQueryParams.systemZ = system.systemZ
      if (maxDistance) {
        if (maxDistance > MAX_COMMODITY_SEARCH_DISTANCE) { maxDistance = MAX_COMMODITY_SEARCH_DISTANCE }
        maxDistance = parseInt(maxDistance)
        sqlQueryParams.maxDistance = maxDistance
      }
    }

    if (fleetCarriers !== null) {
      if (paramAsBoolean(fleetCarriers) === true) { filters.push('AND s.stationType = \'FleetCarrier\'') }
      if (paramAsBoolean(fleetCarriers) === false) { filters.push('AND (s.stationType IS NULL OR s.stationType != \'FleetCarrier\')') }
    }

    const commodities = await dbAsync.all(`
      SELECT
        c.commodityName,
        c.marketId,
        s.stationName,
        s.stationType,
        s.distanceToArrival,
        s.maxLandingPadSize,
        s.bodyId,
        s.bodyName,
        s.systemAddress,
        s.systemName,
        s.systemX,
        s.systemY,
        s.systemZ,
        s.prohibited,
        s.carrierDockingAccess,
        sys.powerplayState,
        sys.controllingPower,
        sys.powers,
        c.buyPrice,
        c.demand,
        c.demandBracket,
        c.meanPrice,
        c.sellPrice,
        c.stock,
        c.stockBracket,
        c.updatedAt
          ${systemSpecified ? ', ROUND(SQRT(POWER(s.systemX-@systemX,2)+POWER(s.systemY-@systemY,2)+POWER(s.systemZ-@systemZ,2))) AS distance' : ''}
        FROM trade.commodities c 
          LEFT JOIN stations.stations s ON c.marketId = s.marketId
          LEFT JOIN systems.systems sys ON s.systemAddress = sys.systemAddress
        WHERE c.commodityName = @commodityName
          AND s.systemAddress IS NOT NULL
          ${filters.join(' ')}
          ${systemSpecified && maxDistance ? ' AND distance <= @maxDistance' : ''}
        ORDER BY c.sellPrice DESC
          LIMIT ${safeLimit}`, sqlQueryParams)

    const parsedCommodities = commodities.map(commodity => ({
      ...commodity,
      prohibited: safeParseProhibited(commodity.prohibited),
      powers: safeParseProhibited(commodity.powers)
    }))

    ctx.body = parsedCommodities
  }

  // Register commodity imports routes (with and without /api prefix)
  router.get('/api/v2/commodity/name/:commodityName/imports', commodityImportsHandler)
  router.get('/v2/commodity/name/:commodityName/imports', commodityImportsHandler)

  // Commodity exports handler (shared logic for both routes)
  const commodityExportsHandler = async (ctx, next) => {
    const { commodityName } = ctx.params
    let {
      minVolume = 1,
      maxPrice = null,
      fleetCarriers = null,
      minLandingPadSize = null,
      stationType = null,
      limit = DEFAULT_COMMODITY_SORTED_RESULTS,
      maxDaysAgo = DEFAULT_MAX_RESULTS_AGE,
      systemAddress = null,
      systemName = null,
      maxDistance = null
    } = ctx.query

    // Enforce maximum age limit (trading data older than 2 weeks is unreliable)
    maxDaysAgo = Math.min(parseInt(maxDaysAgo, 10) || DEFAULT_MAX_RESULTS_AGE, MAX_RESULTS_AGE)
    const safeLimit = Math.min(
      Math.max(parsePositiveInt(limit, DEFAULT_COMMODITY_SORTED_RESULTS) || DEFAULT_COMMODITY_SORTED_RESULTS, 1),
      MAX_COMMODITY_SORTED_RESULTS
    )

    const sqlQueryParams = {
      commodityName: commodityName.toLowerCase()
    }

    const filters = [
      `AND c.stock >= ${parsePositiveInt(minVolume, 1)}`,
      `AND c.updatedAtDay > '${getISODate(`-${maxDaysAgo}`)}'`
    ]

    const safePadSize = parseLandingPadSize(minLandingPadSize)
    if (safePadSize) {
      filters.push(`AND s.maxLandingPadSize >= ${safePadSize}`)
    }

    const stationTypeFilter = buildStationTypeSqlFilter(stationType)
    if (stationTypeFilter) {
      filters.push(stationTypeFilter)
    }

    const systemSpecified = (systemAddress || systemName)
    if (systemSpecified) {
      const systemIdentifer = systemAddress ?? systemName
      const systemIdentiferType = systemAddress ? 'address' : 'name'
      const system = await getSystem(systemIdentifer, systemIdentiferType)
      if (!system) return NotFoundResponse(ctx, 'System not found')
      sqlQueryParams.systemX = system.systemX
      sqlQueryParams.systemY = system.systemY
      sqlQueryParams.systemZ = system.systemZ
      if (maxDistance) {
        if (maxDistance > MAX_COMMODITY_SEARCH_DISTANCE) { maxDistance = MAX_COMMODITY_SEARCH_DISTANCE }
        maxDistance = parseInt(maxDistance)
        sqlQueryParams.maxDistance = maxDistance
      }
    }

    if (maxPrice !== null) { filters.push(`AND c.buyPrice <= ${parsePositiveInt(maxPrice, 999999)}`) }

    if (fleetCarriers !== null) {
      if (paramAsBoolean(fleetCarriers) === true) { filters.push('AND s.stationType = \'FleetCarrier\'') }
      if (paramAsBoolean(fleetCarriers) === false) { filters.push('AND (s.stationType IS NULL OR s.stationType != \'FleetCarrier\')') }
    }

    const commodities = await dbAsync.all(`
      SELECT
        c.commodityName,
        c.marketId,
        s.stationName,
        s.stationType,
        s.distanceToArrival,
        s.maxLandingPadSize,
        s.bodyId,
        s.bodyName,
        s.systemAddress,
        s.systemName,
        s.systemX,
        s.systemY,
        s.systemZ,
        s.prohibited,
        s.carrierDockingAccess,
        sys.powerplayState,
        sys.controllingPower,
        sys.powers,
        c.buyPrice,
        c.demand,
        c.demandBracket,
        c.meanPrice,
        c.sellPrice,
        c.stock,
        c.stockBracket,
        c.updatedAt
          ${systemSpecified ? ', ROUND(SQRT(POWER(s.systemX-@systemX,2)+POWER(s.systemY-@systemY,2)+POWER(s.systemZ-@systemZ,2))) AS distance' : ''}
        FROM trade.commodities c 
          LEFT JOIN stations.stations s ON c.marketId = s.marketId
          LEFT JOIN systems.systems sys ON s.systemAddress = sys.systemAddress
        WHERE c.commodityName = @commodityName
          AND s.systemAddress IS NOT NULL
          ${filters.join(' ')}
          ${systemSpecified && maxDistance ? ' AND distance <= @maxDistance' : ''}
        ORDER BY c.buyPrice ASC
          LIMIT ${safeLimit}`, sqlQueryParams)

    const parsedCommodities = commodities.map(commodity => ({
      ...commodity,
      prohibited: safeParseProhibited(commodity.prohibited),
      powers: safeParseProhibited(commodity.powers)
    }))

    ctx.body = parsedCommodities
  }

  // Register commodity exports routes (with and without /api prefix)
  router.get('/api/v2/commodity/name/:commodityName/exports', commodityExportsHandler)
  router.get('/v2/commodity/name/:commodityName/exports', commodityExportsHandler)

  // Top 30 commodities by trading volume
  const topCommoditiesHandler = async (ctx, next) => {
    try {
      const parsedDays = parseInt(ctx.query.maxDaysAgo, 10)
      const safeMaxDaysAgo = Math.min(
        Number.isFinite(parsedDays) && parsedDays > 0 ? parsedDays : DEFAULT_MAX_RESULTS_AGE,
        MAX_RESULTS_AGE
      )

      const topCommodities = await dbAsync.all(`
        SELECT 
          c.commodityName,
          COUNT(DISTINCT c.marketId) as marketCount,
          AVG(c.buyPrice) as avgBuyPrice,
          AVG(c.sellPrice) as avgSellPrice,
          AVG(c.meanPrice) as avgMeanPrice,
          SUM(c.stock) as totalStock,
          SUM(c.demand) as totalDemand,
          MAX(c.updatedAt) as lastUpdate
        FROM trade.commodities c
        WHERE c.updatedAtDay > '${getISODate(`-${safeMaxDaysAgo}`)}'
        GROUP BY c.commodityName
        ORDER BY marketCount DESC, totalStock DESC
        LIMIT 30
      `)

      ctx.body = topCommodities
    } catch (error) {
      console.warn('⚠️  Top commodities unavailable:', error.message)
      // Always return 200 with fallback data
      ctx.status = 200
      ctx.body = {
        commodities: [],
        status: 'unavailable',
        message: 'Top commodities data temporarily unavailable',
        timestamp: new Date().toISOString()
      }
    }
  }

  router.get('/api/v2/commodities/top', topCommoditiesHandler)
  router.get('/v2/commodities/top', topCommoditiesHandler)
}
