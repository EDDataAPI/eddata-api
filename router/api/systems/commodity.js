const dbAsync = require('../../../lib/db/db-async')
const { paramAsBoolean } = require('../../../lib/utils/parse-query-params')
const NotFoundResponse = require('../../../lib/response/not-found')
const { getISODate } = require('../../../lib/utils/dates')
const {
  DEFAULT_MAX_RESULTS_AGE,
  MAX_RESULTS_AGE,
  DEFAULT_NEARBY_SYSTEMS_DISTANCE,
  MAX_NEARBY_SYSTEMS_DISTANCE,
  MAX_NEARBY_COMMODITY_RESULTS,
  COMMODITY_EXPORT_SORT_OPTIONS,
  COMMODITY_IMPORT_SORT_OPTIONS
} = require('../../../lib/consts')
const { getSystem } = require('../../../lib/utils/get-system')
const {
  safeParseProhibited,
  parsePositiveInt,
  parseLandingPadSize,
  buildStationTypeSqlFilter,
  parseFallbackCoords
} = require('../../../lib/utils/safe-json')

module.exports = (router) => {
  // Helper function to register routes with and without /api prefix
  const registerRoute = (path, handler) => {
    router.get(`/api${path}`, handler)
    router.get(path, handler)
  }

  // Get specific commodity in a system
  registerRoute('/v2/system/:systemIdentiferType/:systemIdentifer/commodity/name/:commodityName', async (ctx, next) => {
    const { systemIdentiferType, systemIdentifer, commodityName } = ctx.params
    const system = await getSystem(systemIdentifer, systemIdentiferType)
    if (!system) return NotFoundResponse(ctx, 'System not found')

    const {
      maxDaysAgo = DEFAULT_MAX_RESULTS_AGE
    } = ctx.query

    // Enforce maximum age limit (trading data older than 2 weeks is unreliable)
    const validatedMaxDaysAgo = Math.min(parseInt(maxDaysAgo) || DEFAULT_MAX_RESULTS_AGE, MAX_RESULTS_AGE)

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
        AND c.commodityName = @commodityName
        AND c.updatedAtDay > '${getISODate(`-${validatedMaxDaysAgo}`)}'
      ORDER BY s.stationName
      `, { systemAddress: system.systemAddress, commodityName: commodityName.toLowerCase() })

    // Parse prohibited and powers fields from JSON string to array
    const parsedCommodities = commodities.map(commodity => ({
      ...commodity,
      prohibited: safeParseProhibited(commodity.prohibited),
      powers: safeParseProhibited(commodity.powers),
      powerplayUpdatedAt: commodity.powerplayUpdatedAt ?? null
    }))

    ctx.body = parsedCommodities
  })

  // Find nearby systems importing a specific commodity
  registerRoute('/v2/system/:systemIdentiferType/:systemIdentifer/commodity/name/:commodityName/nearby/imports', async (ctx, next) => {
    const { systemIdentiferType, systemIdentifer, commodityName } = ctx.params
    const system = (await getSystem(systemIdentifer, systemIdentiferType)) || parseFallbackCoords(ctx.query)
    if (!system) return NotFoundResponse(ctx, 'System not found')
    const { systemX, systemY, systemZ } = system

    let {
      minVolume = 1,
      minPrice = 1,
      maxDistance = DEFAULT_NEARBY_SYSTEMS_DISTANCE,
      fleetCarriers = null,
      minLandingPadSize = null,
      stationType = null,
      maxDaysAgo = DEFAULT_MAX_RESULTS_AGE,
      sort = null
    } = ctx.query

    // Enforce maximum age limit (trading data older than 2 weeks is unreliable)
    maxDaysAgo = Math.min(parseInt(maxDaysAgo) || DEFAULT_MAX_RESULTS_AGE, MAX_RESULTS_AGE)

    if (maxDistance > MAX_NEARBY_SYSTEMS_DISTANCE) { maxDistance = MAX_NEARBY_SYSTEMS_DISTANCE }
    maxDistance = parsePositiveInt(maxDistance, DEFAULT_NEARBY_SYSTEMS_DISTANCE)

    const orderBy = COMMODITY_IMPORT_SORT_OPTIONS[sort] ? COMMODITY_IMPORT_SORT_OPTIONS[sort] : COMMODITY_IMPORT_SORT_OPTIONS.price

    const filters = [
      `AND (c.demand >= ${parsePositiveInt(minVolume, 1)} OR (c.demand = 0 AND c.demandBracket > 0))`,
      `AND c.sellPrice >= ${parsePositiveInt(minPrice, 1)}`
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
        c.updatedAt,
        ROUND(SQRT(POWER(s.systemX-@systemX,2)+POWER(s.systemY-@systemY,2)+POWER(s.systemZ-@systemZ,2))) AS distance
      FROM stations.stations s 
        LEFT JOIN trade.commodities c ON c.marketId = s.marketId
        LEFT JOIN systems.systems sys ON s.systemAddress = sys.systemAddress
      WHERE c.commodityName = @commodityName
        AND s.systemAddress != @systemAddress
        AND s.systemX BETWEEN @minX AND @maxX
        AND s.systemY BETWEEN @minY AND @maxY
        AND s.systemZ BETWEEN @minZ AND @maxZ
        AND c.updatedAtDay > '${getISODate(`-${maxDaysAgo}`)}'
        AND distance <= @maxDistance
        ${filters.join(' ')}
      ORDER BY ${orderBy}
        LIMIT ${MAX_NEARBY_COMMODITY_RESULTS}`, {
      commodityName: commodityName.toLowerCase(),
      systemX,
      systemY,
      systemZ,
      minX: systemX - maxDistance,
      maxX: systemX + maxDistance,
      minY: systemY - maxDistance,
      maxY: systemY + maxDistance,
      minZ: systemZ - maxDistance,
      maxZ: systemZ + maxDistance,
      systemAddress: system.systemAddress,
      maxDistance
    })

    const parsedCommodities = commodities.map(commodity => ({
      ...commodity,
      prohibited: safeParseProhibited(commodity.prohibited),
      powers: safeParseProhibited(commodity.powers),
      powerplayUpdatedAt: commodity.powerplayUpdatedAt ?? null
    }))

    ctx.body = parsedCommodities
  })

  // Find nearby systems exporting a specific commodity
  registerRoute('/v2/system/:systemIdentiferType/:systemIdentifer/commodity/name/:commodityName/nearby/exports', async (ctx, next) => {
    const { systemIdentiferType, systemIdentifer, commodityName } = ctx.params
    const system = (await getSystem(systemIdentifer, systemIdentiferType)) || parseFallbackCoords(ctx.query)
    if (!system) return NotFoundResponse(ctx, 'System not found')
    const { systemX, systemY, systemZ } = system

    let {
      minVolume = 1,
      maxPrice = null,
      maxDistance = DEFAULT_NEARBY_SYSTEMS_DISTANCE,
      fleetCarriers = null,
      minLandingPadSize = null,
      stationType = null,
      maxDaysAgo = DEFAULT_MAX_RESULTS_AGE,
      sort = null
    } = ctx.query

    // Enforce maximum age limit (trading data older than 2 weeks is unreliable)
    maxDaysAgo = Math.min(parseInt(maxDaysAgo) || DEFAULT_MAX_RESULTS_AGE, MAX_RESULTS_AGE)

    if (maxDistance > MAX_NEARBY_SYSTEMS_DISTANCE) { maxDistance = MAX_NEARBY_SYSTEMS_DISTANCE }
    maxDistance = parsePositiveInt(maxDistance, DEFAULT_NEARBY_SYSTEMS_DISTANCE)

    const orderBy = COMMODITY_EXPORT_SORT_OPTIONS[sort] ? COMMODITY_EXPORT_SORT_OPTIONS[sort] : COMMODITY_EXPORT_SORT_OPTIONS.price

    const filters = [
      `AND c.stock >= ${parsePositiveInt(minVolume, 1)}`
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
        c.updatedAt,
        ROUND(SQRT(POWER(s.systemX-@systemX,2)+POWER(s.systemY-@systemY,2)+POWER(s.systemZ-@systemZ,2))) AS distance
      FROM stations.stations s 
        LEFT JOIN trade.commodities c ON c.marketId = s.marketId
        LEFT JOIN systems.systems sys ON s.systemAddress = sys.systemAddress
      WHERE c.commodityName = @commodityName
        AND s.systemAddress != @systemAddress
        AND s.systemX BETWEEN @minX AND @maxX
        AND s.systemY BETWEEN @minY AND @maxY
        AND s.systemZ BETWEEN @minZ AND @maxZ
        AND c.updatedAtDay > '${getISODate(`-${maxDaysAgo}`)}'
        AND distance <= @maxDistance
        ${filters.join(' ')}
      ORDER BY ${orderBy}
        LIMIT ${MAX_NEARBY_COMMODITY_RESULTS}`, {
      commodityName: commodityName.toLowerCase(),
      systemX,
      systemY,
      systemZ,
      minX: systemX - maxDistance,
      maxX: systemX + maxDistance,
      minY: systemY - maxDistance,
      maxY: systemY + maxDistance,
      minZ: systemZ - maxDistance,
      maxZ: systemZ + maxDistance,
      systemAddress: system.systemAddress,
      maxDistance
    })

    const parsedCommodities = commodities.map(commodity => ({
      ...commodity,
      prohibited: safeParseProhibited(commodity.prohibited),
      powers: safeParseProhibited(commodity.powers),
      powerplayUpdatedAt: commodity.powerplayUpdatedAt ?? null
    }))

    ctx.body = parsedCommodities
  })
}
