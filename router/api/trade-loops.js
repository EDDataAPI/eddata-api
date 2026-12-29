const dbAsync = require('../../lib/db/db-async')
const { getSystemByName } = require('../../lib/utils/get-system')
const getDistance = require('../../lib/utils/distance')
const { paramAsBoolean } = require('../../lib/utils/parse-query-params')

module.exports = (router) => {
  const tradeLoopsHandler = async (ctx) => {
    const q = ctx.query || {}
    const limit = Math.max(1, Math.min(50, parseInt(q.limit, 10) || 20))
    const maxHopDistance = Math.max(1, Math.min(200, parseFloat(q.maxHopDistance) || 40))
    const maxDistance = Math.max(1, Math.min(1000, parseFloat(q.maxDistance) || 150))
    const minLandingPadSize = Math.max(1, Math.min(3, parseInt(q.minLandingPadSize, 10) || 3))
    const minSupply = Math.max(1, parseInt(q.minSupply, 10) || 500)
    const minDemand = Math.max(1, parseInt(q.minDemand, 10) || 500)
    const maxDaysAgo = Math.max(1, Math.min(14, parseInt(q.maxDaysAgo, 10) || 7))
    const includeCarriers = q.fleetCarriers !== undefined ? paramAsBoolean(q.fleetCarriers) : false

    const rawSystem = typeof q.systemName === 'string' && q.systemName.trim()
      ? q.systemName.trim()
      : (typeof q.system === 'string' && q.system.trim() ? q.system.trim() : null)

    let origin = null
    if (rawSystem) {
      const sys = await getSystemByName(rawSystem)
      if (!sys || !Number.isFinite(sys.systemX)) {
        ctx.status = 404
        ctx.body = { error: 'System not found', systemName: rawSystem }
        return
      }
      origin = { systemName: sys.systemName, x: sys.systemX, y: sys.systemY, z: sys.systemZ }
    } else if (q.x !== undefined && q.y !== undefined && q.z !== undefined) {
      const x = Number(q.x)
      const y = Number(q.y)
      const z = Number(q.z)
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        origin = { systemName: null, x, y, z }
      }
    }

    const cutoff = new Date(Date.now() - maxDaysAgo * 24 * 60 * 60 * 1000).toISOString()
    const stationWhere = [
      's.systemX IS NOT NULL',
      's.maxLandingPadSize >= @minLandingPadSize'
    ]
    const params = { cutoff, minLandingPadSize, minSupply, minDemand }

    if (!includeCarriers) {
      stationWhere.push("(s.stationType IS NULL OR s.stationType != 'FleetCarrier')")
    }
    if (origin) {
      const box = maxDistance + maxHopDistance
      stationWhere.push('s.systemX BETWEEN @minX AND @maxX')
      stationWhere.push('s.systemY BETWEEN @minY AND @maxY')
      stationWhere.push('s.systemZ BETWEEN @minZ AND @maxZ')
      params.minX = origin.x - box
      params.maxX = origin.x + box
      params.minY = origin.y - box
      params.maxY = origin.y + box
      params.minZ = origin.z - box
      params.maxZ = origin.z + box
    }

    const stationFilterSql = stationWhere.join(' AND ')

    // Step 1: Find top commodities in the search area that actually have BOTH buyers and sellers with profitable spread
    const spreadRows = await dbAsync.all(`
      SELECT
        c.commodityName,
        MAX(CASE WHEN c.sellPrice > 0 AND c.demand >= @minDemand THEN c.sellPrice ELSE 0 END) -
        MIN(CASE WHEN c.buyPrice > 0 AND c.stock >= @minSupply THEN c.buyPrice ELSE 999999999 END) AS spread
      FROM trade.commodities c
      JOIN stations.stations s ON s.marketId = c.marketId
      WHERE c.updatedAt >= @cutoff
        AND ${stationFilterSql}
      GROUP BY c.commodityName
      HAVING spread >= 500
      ORDER BY spread DESC
      LIMIT 40
    `, params)

    if (!spreadRows || spreadRows.length === 0) {
      ctx.body = {
        origin,
        filters: { maxDistance: origin ? maxDistance : null, maxHopDistance, minLandingPadSize, minSupply, minDemand, maxDaysAgo, fleetCarriers: includeCarriers, limit },
        count: 0,
        results: []
      }
      return
    }

    const commPlaceholders = spreadRows.map((_, i) => `@comm${i}`).join(', ')
    const commParams = { ...params }
    spreadRows.forEach((r, i) => { commParams[`comm${i}`] = r.commodityName })

    // Step 2: Pull exports and imports ONLY for those profitable commodities
    const [exportsRows, importsRows] = await Promise.all([
      dbAsync.all(`
        SELECT
          c.marketId, c.commodityName, c.buyPrice, c.stock, c.updatedAt,
          s.stationName, s.stationType, s.maxLandingPadSize, s.distanceToArrival,
          s.systemName, s.systemX, s.systemY, s.systemZ
        FROM trade.commodities c
        JOIN stations.stations s ON s.marketId = c.marketId
        WHERE c.commodityName IN (${commPlaceholders})
          AND c.buyPrice > 0 AND c.stock >= @minSupply AND c.updatedAt >= @cutoff
          AND ${stationFilterSql}
        ORDER BY c.commodityName, c.buyPrice ASC
      `, commParams),
      dbAsync.all(`
        SELECT
          c.marketId, c.commodityName, c.sellPrice, c.demand, c.updatedAt,
          s.stationName, s.stationType, s.maxLandingPadSize, s.distanceToArrival,
          s.systemName, s.systemX, s.systemY, s.systemZ
        FROM trade.commodities c
        JOIN stations.stations s ON s.marketId = c.marketId
        WHERE c.commodityName IN (${commPlaceholders})
          AND c.sellPrice > 0 AND c.demand >= @minDemand AND c.updatedAt >= @cutoff
          AND ${stationFilterSql}
        ORDER BY c.commodityName, c.sellPrice DESC
      `, commParams)
    ])

    // Index exports and imports by commodity
    const exportsByComm = new Map()
    for (const row of exportsRows) {
      if (!exportsByComm.has(row.commodityName)) exportsByComm.set(row.commodityName, [])
      exportsByComm.get(row.commodityName).push(row)
    }

    const importsByComm = new Map()
    for (const row of importsRows) {
      if (!importsByComm.has(row.commodityName)) importsByComm.set(row.commodityName, [])
      importsByComm.get(row.commodityName).push(row)
    }

    // Best single-direction leg between each station pair (fromMarketId -> toMarketId)
    const bestLegByPair = new Map()

    for (const [commodityName, sellers] of importsByComm.entries()) {
      const buyers = exportsByComm.get(commodityName)
      if (!buyers || buyers.length === 0) continue

      // Cap per-commodity comparisons to keep latency sub-100ms
      const topSellers = sellers.slice(0, 40)
      const topBuyers = buyers.slice(0, 40)

      for (const buy of topBuyers) {
        for (const sell of topSellers) {
          if (buy.marketId === sell.marketId) continue
          const profitPerTon = sell.sellPrice - buy.buyPrice
          if (profitPerTon < 500) continue

          const hopDist = getDistance(
            [buy.systemX, buy.systemY, buy.systemZ],
            [sell.systemX, sell.systemY, sell.systemZ]
          )
          if (hopDist > maxHopDistance) continue

          const key = `${buy.marketId}->${sell.marketId}`
          const existing = bestLegByPair.get(key)
          if (!existing || profitPerTon > existing.profitPerTon) {
            bestLegByPair.set(key, {
              commodityName,
              buyPrice: buy.buyPrice,
              sellPrice: sell.sellPrice,
              profitPerTon,
              stock: buy.stock,
              demand: sell.demand,
              hopDistance: Math.round(hopDist * 100) / 100,
              from: {
                marketId: buy.marketId,
                stationName: buy.stationName,
                stationType: buy.stationType,
                maxLandingPadSize: buy.maxLandingPadSize,
                distanceToArrival: buy.distanceToArrival,
                systemName: buy.systemName,
                systemX: buy.systemX,
                systemY: buy.systemY,
                systemZ: buy.systemZ
              },
              to: {
                marketId: sell.marketId,
                stationName: sell.stationName,
                stationType: sell.stationType,
                maxLandingPadSize: sell.maxLandingPadSize,
                distanceToArrival: sell.distanceToArrival,
                systemName: sell.systemName,
                systemX: sell.systemX,
                systemY: sell.systemY,
                systemZ: sell.systemZ
              }
            })
          }
        }
      }
    }

    // Match round-trip A <-> B loops
    const seenLoops = new Set()
    const loops = []

    for (const leg1 of bestLegByPair.values()) {
      const pairKey = leg1.from.marketId < leg1.to.marketId
        ? `${leg1.from.marketId}-${leg1.to.marketId}`
        : `${leg1.to.marketId}-${leg1.from.marketId}`
      if (seenLoops.has(pairKey)) continue

      const leg2 = bestLegByPair.get(`${leg1.to.marketId}->${leg1.from.marketId}`)
      if (!leg2) continue

      let distanceFromOrigin = null
      if (origin) {
        const d1 = getDistance([origin.x, origin.y, origin.z], [leg1.from.systemX, leg1.from.systemY, leg1.from.systemZ])
        const d2 = getDistance([origin.x, origin.y, origin.z], [leg1.to.systemX, leg1.to.systemY, leg1.to.systemZ])
        distanceFromOrigin = Math.round(Math.min(d1, d2) * 100) / 100
        if (distanceFromOrigin > maxDistance) continue
      }

      seenLoops.add(pairKey)
      loops.push({
        totalProfitPerTon: leg1.profitPerTon + leg2.profitPerTon,
        hopDistance: leg1.hopDistance,
        distanceFromOrigin,
        leg1: {
          commodityName: leg1.commodityName,
          buyPrice: leg1.buyPrice,
          sellPrice: leg1.sellPrice,
          profitPerTon: leg1.profitPerTon,
          stock: leg1.stock,
          demand: leg1.demand,
          from: {
            marketId: leg1.from.marketId,
            stationName: leg1.from.stationName,
            systemName: leg1.from.systemName,
            maxLandingPadSize: leg1.from.maxLandingPadSize,
            distanceToArrival: leg1.from.distanceToArrival
          },
          to: {
            marketId: leg1.to.marketId,
            stationName: leg1.to.stationName,
            systemName: leg1.to.systemName,
            maxLandingPadSize: leg1.to.maxLandingPadSize,
            distanceToArrival: leg1.to.distanceToArrival
          }
        },
        leg2: {
          commodityName: leg2.commodityName,
          buyPrice: leg2.buyPrice,
          sellPrice: leg2.sellPrice,
          profitPerTon: leg2.profitPerTon,
          stock: leg2.stock,
          demand: leg2.demand,
          from: {
            marketId: leg2.from.marketId,
            stationName: leg2.from.stationName,
            systemName: leg2.from.systemName,
            maxLandingPadSize: leg2.from.maxLandingPadSize,
            distanceToArrival: leg2.from.distanceToArrival
          },
          to: {
            marketId: leg2.to.marketId,
            stationName: leg2.to.stationName,
            systemName: leg2.to.systemName,
            maxLandingPadSize: leg2.to.maxLandingPadSize,
            distanceToArrival: leg2.to.distanceToArrival
          }
        }
      })
    }

    loops.sort((a, b) => b.totalProfitPerTon - a.totalProfitPerTon)
    const results = loops.slice(0, limit)

    ctx.body = {
      origin,
      filters: {
        maxDistance: origin ? maxDistance : null,
        maxHopDistance,
        minLandingPadSize,
        minSupply,
        minDemand,
        maxDaysAgo,
        fleetCarriers: includeCarriers,
        limit
      },
      count: results.length,
      results
    }
  }

  router.get('/v2/trade/loops', tradeLoopsHandler)
  router.get('/api/v2/trade/loops', tradeLoopsHandler)
}
