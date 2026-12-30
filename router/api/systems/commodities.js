const dbAsync = require('../../../lib/db/db-async')
const { paramAsBoolean } = require('../../../lib/utils/parse-query-params')
const NotFoundResponse = require('../../../lib/response/not-found')
const { getISODate } = require('../../../lib/utils/dates')
const { DEFAULT_MAX_RESULTS_AGE, MAX_RESULTS_AGE } = require('../../../lib/consts')
const { getSystem } = require('../../../lib/utils/get-system')
const {
  safeParseProhibited,
  parsePositiveInt,
  parseLandingPadSize,
  buildStationTypeSqlFilter
} = require('../../../lib/utils/safe-json')

module.exports = (router) => {
  // Helper function to register routes with and without /api prefix
  const registerRoute = (path, handler) => {
    router.get(`/api${path}`, handler)
    router.get(path, handler)
  }

  // Get all commodities in a system
  registerRoute('/v2/system/:systemIdentiferType/:systemIdentifer/commodities', async (ctx, next) => {
    const { systemIdentiferType, systemIdentifer } = ctx.params
    const system = await getSystem(systemIdentifer, systemIdentiferType)
    if (!system) return NotFoundResponse(ctx, 'System not found')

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
        sys.powerplayUpdatedAt,
        c.buyPrice,
        c.demand,
        c.demandBracket,
        c.meanPrice,
        c.sellPrice,
        c.stock,
        c.stockBracket,
        c.updatedAt
      FROM stations.stations s
        LEFT JOIN trade.commodities c ON s.marketId = c.marketId
        LEFT JOIN systems.systems sys ON s.systemAddress = sys.systemAddress
      WHERE s.systemAddress = @systemAddress
        ORDER BY commodityName ASC
    `, { systemAddress: system.systemAddress })

    const parsedCommodities = commodities.map(commodity => ({
      ...commodity,
      prohibited: safeParseProhibited(commodity.prohibited),
      powers: safeParseProhibited(commodity.powers),
      powerplayUpdatedAt: commodity.powerplayUpdatedAt ?? null
    }))

    ctx.body = parsedCommodities
  })

  // Get imported commodities in a system
  registerRoute('/v2/system/:systemIdentiferType/:systemIdentifer/commodities/imports', async (ctx, next) => {
    const { systemIdentiferType, systemIdentifer } = ctx.params
    const system = await getSystem(systemIdentifer, systemIdentiferType)
    if (!system) return NotFoundResponse(ctx, 'System not found')

    const {
      minVolume = 1,
      minPrice = 1,
      fleetCarriers = null,
      minLandingPadSize = null,
      stationType = null,
      maxDaysAgo = DEFAULT_MAX_RESULTS_AGE
    } = ctx.query

    // Enforce maximum age limit (trading data older than 2 weeks is unreliable)
    const validatedMaxDaysAgo = Math.min(parseInt(maxDaysAgo) || DEFAULT_MAX_RESULTS_AGE, MAX_RESULTS_AGE)

    const safeMinVolume = parsePositiveInt(minVolume, 1)
    const safeMinPrice = parsePositiveInt(minPrice, 1)
    const filters = [
      `AND (c.demand >= ${safeMinVolume} OR (c.demand = 0 AND c.demandBracket > 0))`,
      `AND c.sellPrice >= ${safeMinPrice}`,
      `AND c.updatedAtDay > '${getISODate(`-${validatedMaxDaysAgo}`)}'`
    ]

    const safePadSize = parseLandingPadSize(minLandingPadSize)
    if (safePadSize) { filters.push(`AND s.maxLandingPadSize >= ${safePadSize}`) }

    const stationTypeFilter = buildStationTypeSqlFilter(stationType)
    if (stationTypeFilter) { filters.push(stationTypeFilter) }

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
        sys.powerplayUpdatedAt,
        c.buyPrice,
        c.demand,
        c.demandBracket,
        c.meanPrice,
        c.sellPrice,
        c.stock,
        c.stockBracket,
        c.updatedAt
      FROM stations.stations s 
        LEFT JOIN trade.commodities c ON c.marketId = s.marketId
        LEFT JOIN systems.systems sys ON s.systemAddress = sys.systemAddress
      WHERE s.systemAddress = @systemAddress
        ${filters.join(' ')}
    `, { systemAddress: system.systemAddress })

    const parsedCommodities = commodities.map(commodity => ({
      ...commodity,
      prohibited: safeParseProhibited(commodity.prohibited),
      powers: safeParseProhibited(commodity.powers),
      powerplayUpdatedAt: commodity.powerplayUpdatedAt ?? null
    }))

    ctx.body = parsedCommodities || 'No imported commodities'
  })

  // Get exported commodities in a system
  registerRoute('/v2/system/:systemIdentiferType/:systemIdentifer/commodities/exports', async (ctx, next) => {
    const { systemIdentiferType, systemIdentifer } = ctx.params
    const system = await getSystem(systemIdentifer, systemIdentiferType)
    if (!system) return NotFoundResponse(ctx, 'System not found')

    const {
      minVolume = 1,
      maxPrice = null,
      fleetCarriers = null,
      minLandingPadSize = null,
      stationType = null,
      maxDaysAgo = DEFAULT_MAX_RESULTS_AGE
    } = ctx.query

    // Enforce maximum age limit (trading data older than 2 weeks is unreliable)
    const validatedMaxDaysAgo = Math.min(parseInt(maxDaysAgo) || DEFAULT_MAX_RESULTS_AGE, MAX_RESULTS_AGE)

    const safeMinVolume = parsePositiveInt(minVolume, 1)
    const filters = [
      `AND c.stock >= ${safeMinVolume}`,
      `AND c.updatedAtDay > '${getISODate(`-${validatedMaxDaysAgo}`)}'`
    ]

    if (maxPrice !== null) { filters.push(`AND c.buyPrice <= ${parsePositiveInt(maxPrice, 999999)}`) }

    const safePadSize = parseLandingPadSize(minLandingPadSize)
    if (safePadSize) { filters.push(`AND s.maxLandingPadSize >= ${safePadSize}`) }

    const stationTypeFilter = buildStationTypeSqlFilter(stationType)
    if (stationTypeFilter) { filters.push(stationTypeFilter) }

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
    sys.powerplayUpdatedAt,
    c.buyPrice,
    c.demand,
    c.demandBracket,
    c.meanPrice,
    c.sellPrice,
    c.stock,
    c.stockBracket,
    c.updatedAt
  FROM stations.stations s 
    LEFT JOIN trade.commodities c ON c.marketId = s.marketId
    LEFT JOIN systems.systems sys ON s.systemAddress = sys.systemAddress
  WHERE s.systemAddress = @systemAddress
        ${filters.join(' ')}
    `, { systemAddress: system.systemAddress })

    const parsedCommodities = commodities.map(commodity => ({
      ...commodity,
      prohibited: safeParseProhibited(commodity.prohibited),
      powers: safeParseProhibited(commodity.powers),
      powerplayUpdatedAt: commodity.powerplayUpdatedAt ?? null
    }))

    ctx.body = parsedCommodities || 'No exported commodities'
  })
}
