const dbAsync = require('../../lib/db/db-async')
const { getSystemByName } = require('../../lib/utils/get-system')
const getDistance = require('../../lib/utils/distance')

const VALID_RING_CLASSES = new Set(['Metallic', 'MetalRich', 'Rocky', 'Icy'])
const VALID_RESERVE_LEVELS = new Set(['Pristine', 'Major', 'Common', 'Low', 'Depleted'])

function normalizeRingClassParam (raw) {
  if (!raw || typeof raw !== 'string') return null
  const lower = raw.trim().toLowerCase()
  for (const val of VALID_RING_CLASSES) {
    if (val.toLowerCase() === lower) return val
  }
  if (lower === 'metal rich' || lower === 'metal-rich') return 'MetalRich'
  return null
}

function normalizeReserveParam (raw) {
  if (!raw || typeof raw !== 'string') return null
  const lower = raw.trim().toLowerCase()
  for (const val of VALID_RESERVE_LEVELS) {
    if (val.toLowerCase() === lower) return val
  }
  return null
}

function normalizeCommodityParam (raw) {
  if (!raw || typeof raw !== 'string') return null
  const cleaned = raw.trim().toLowerCase().replace(/[\s_-]+/g, '')
  if (!cleaned) return null
  if (cleaned === 'lowtemperaturediamonds' || cleaned === 'ltd') return 'lowtemperaturediamond'
  if (cleaned === 'voidopals' || cleaned === 'voidopal') return 'opal'
  return cleaned
}

async function resolveOrigin (query) {
  const rawSystem = typeof query.systemName === 'string' && query.systemName.trim()
    ? query.systemName.trim()
    : (typeof query.system === 'string' && query.system.trim() ? query.system.trim() : null)

  if (rawSystem) {
    const sys = await getSystemByName(rawSystem)
    if (sys && Number.isFinite(sys.systemX) && Number.isFinite(sys.systemY) && Number.isFinite(sys.systemZ)) {
      return {
        systemName: sys.systemName,
        x: sys.systemX,
        y: sys.systemY,
        z: sys.systemZ
      }
    }
  }

  if (query.x !== undefined && query.y !== undefined && query.z !== undefined) {
    const x = Number(query.x)
    const y = Number(query.y)
    const z = Number(query.z)
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return { systemName: rawSystem || null, x, y, z }
    }
  }

  return null
}

function isMissingTableError (err) {
  return Boolean(err && typeof err.message === 'string' && err.message.includes('no such table'))
}

async function fetchBestSellForCommodity (commodity, origin) {
  if (!commodity) return null
  try {
    const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
    const rows = await dbAsync.all(`
      SELECT
        t.marketId,
        t.sellPrice,
        t.demand,
        t.updatedAt,
        s.stationName,
        s.stationType,
        s.maxLandingPadSize,
        s.distanceToArrival,
        s.systemName,
        s.systemX,
        s.systemY,
        s.systemZ
      FROM trade.trade t
      JOIN stations.stations s ON s.marketId = t.marketId
      WHERE t.commodityName = @commodity
        AND t.sellPrice > 0
        AND t.demand > 0
        AND t.updatedAt >= @cutoff
        AND (s.stationType IS NULL OR s.stationType != 'FleetCarrier')
      ORDER BY t.sellPrice DESC
      LIMIT 5
    `, { commodity, cutoff })

    if (!rows || rows.length === 0) return null
    return rows.map(r => ({
      marketId: r.marketId,
      stationName: r.stationName,
      stationType: r.stationType,
      maxLandingPadSize: r.maxLandingPadSize,
      distanceToArrival: r.distanceToArrival,
      systemName: r.systemName,
      sellPrice: r.sellPrice,
      demand: r.demand,
      distance: (origin && Number.isFinite(r.systemX))
        ? Math.round(getDistance([origin.x, origin.y, origin.z], [r.systemX, r.systemY, r.systemZ]) * 100) / 100
        : null,
      updatedAt: r.updatedAt
    }))
  } catch {
    return null
  }
}

module.exports = (router) => {
  // 1. GET /v2/mining/commodities — list all tracked hotspot minerals
  const miningCommoditiesHandler = async (ctx) => {
    try {
      const rows = await dbAsync.all(`
        SELECT
          commodity,
          COUNT(*) AS ringCount,
          SUM(hotspotCount) AS totalHotspots,
          MAX(hotspotCount) AS maxOverlap
        FROM locations.ring_hotspots
        GROUP BY commodity
        ORDER BY totalHotspots DESC
      `)
      ctx.body = rows
    } catch (err) {
      if (isMissingTableError(err)) {
        ctx.body = []
        return
      }
      throw err
    }
  }

  router.get('/v2/mining/commodities', miningCommoditiesHandler)
  router.get('/api/v2/mining/commodities', miningCommoditiesHandler)

  // 2. GET /v2/mining/hotspots — search ring hotspots with distance, ringClass, reserveLevel, minCount + best sell prices
  const miningHotspotsHandler = async (ctx) => {
    const q = ctx.query || {}
    const commodity = normalizeCommodityParam(q.commodity)
    const ringClass = normalizeRingClassParam(q.ringClass)
    const reserveLevel = normalizeReserveParam(q.reserveLevel)
    const minCount = Math.max(1, Math.min(20, parseInt(q.minCount, 10) || 1))
    const limit = Math.max(1, Math.min(100, parseInt(q.limit, 10) || 30))
    const maxDistance = Math.max(1, Math.min(2000, parseFloat(q.maxDistance) || 150))
    const origin = await resolveOrigin(q)

    const where = ['h.hotspotCount >= @minCount']
    const params = { minCount }

    if (commodity) {
      where.push('h.commodity = @commodity')
      params.commodity = commodity
    }
    if (ringClass) {
      where.push('r.ringClass = @ringClass')
      params.ringClass = ringClass
    }
    if (reserveLevel) {
      where.push('r.reserveLevel = @reserveLevel')
      params.reserveLevel = reserveLevel
    }
    if (origin) {
      where.push('r.systemX BETWEEN @minX AND @maxX')
      where.push('r.systemY BETWEEN @minY AND @maxY')
      where.push('r.systemZ BETWEEN @minZ AND @maxZ')
      params.minX = origin.x - maxDistance
      params.maxX = origin.x + maxDistance
      params.minY = origin.y - maxDistance
      params.maxY = origin.y + maxDistance
      params.minZ = origin.z - maxDistance
      params.maxZ = origin.z + maxDistance
    }

    const sqlLimit = origin ? 500 : limit
    params.sqlLimit = sqlLimit

    try {
      const rows = await dbAsync.all(`
        SELECT
          h.ringName,
          h.commodity,
          h.hotspotCount,
          h.updatedAt AS hotspotUpdatedAt,
          r.systemAddress,
          COALESCE(r.systemName, h.systemName) AS systemName,
          r.systemX,
          r.systemY,
          r.systemZ,
          r.bodyName,
          r.ringClass,
          r.reserveLevel,
          r.distanceToArrival
        FROM locations.ring_hotspots h
        JOIN locations.rings r ON r.ringName = h.ringName
        WHERE ${where.join(' AND ')}
        ORDER BY h.hotspotCount DESC, h.updatedAt DESC
        LIMIT @sqlLimit
      `, params)

      let results = rows.map(r => {
        const distance = (origin && Number.isFinite(r.systemX))
          ? Math.round(getDistance([origin.x, origin.y, origin.z], [r.systemX, r.systemY, r.systemZ]) * 100) / 100
          : null
        return {
          ringName: r.ringName,
          bodyName: r.bodyName,
          systemAddress: r.systemAddress,
          systemName: r.systemName,
          systemX: r.systemX,
          systemY: r.systemY,
          systemZ: r.systemZ,
          distance,
          ringClass: r.ringClass,
          reserveLevel: r.reserveLevel,
          distanceToArrival: r.distanceToArrival,
          commodity: r.commodity,
          hotspotCount: r.hotspotCount,
          updatedAt: r.hotspotUpdatedAt
        }
      })

      if (origin) {
        results = results
          .filter(r => r.distance !== null && r.distance <= maxDistance)
          .sort((a, b) => a.distance - b.distance || b.hotspotCount - a.hotspotCount)
          .slice(0, limit)
      }

      const bestSell = commodity ? await fetchBestSellForCommodity(commodity, origin) : null

      ctx.body = {
        commodity: commodity || null,
        origin: origin ? { systemName: origin.systemName, x: origin.x, y: origin.y, z: origin.z } : null,
        filters: {
          ringClass,
          reserveLevel,
          minCount,
          maxDistance: origin ? maxDistance : null,
          limit
        },
        count: results.length,
        results,
        bestSell
      }
    } catch (err) {
      if (isMissingTableError(err)) {
        ctx.body = {
          commodity: commodity || null,
          origin,
          filters: { ringClass, reserveLevel, minCount, maxDistance: origin ? maxDistance : null, limit },
          count: 0,
          results: [],
          bestSell: null
        }
        return
      }
      throw err
    }
  }

  router.get('/v2/mining/hotspots', miningHotspotsHandler)
  router.get('/api/v2/mining/hotspots', miningHotspotsHandler)

  // 3. GET /v2/mining/rings — search pristine/metallic/icy/rocky rings
  const miningRingsHandler = async (ctx) => {
    const q = ctx.query || {}
    const ringClass = normalizeRingClassParam(q.ringClass)
    const reserveLevel = normalizeReserveParam(q.reserveLevel)
    const limit = Math.max(1, Math.min(100, parseInt(q.limit, 10) || 30))
    const maxDistance = Math.max(1, Math.min(2000, parseFloat(q.maxDistance) || 150))
    const origin = await resolveOrigin(q)

    const where = ['1 = 1']
    const params = {}

    if (ringClass) {
      where.push('ringClass = @ringClass')
      params.ringClass = ringClass
    }
    if (reserveLevel) {
      where.push('reserveLevel = @reserveLevel')
      params.reserveLevel = reserveLevel
    }
    if (origin) {
      where.push('systemX BETWEEN @minX AND @maxX')
      where.push('systemY BETWEEN @minY AND @maxY')
      where.push('systemZ BETWEEN @minZ AND @maxZ')
      params.minX = origin.x - maxDistance
      params.maxX = origin.x + maxDistance
      params.minY = origin.y - maxDistance
      params.maxY = origin.y + maxDistance
      params.minZ = origin.z - maxDistance
      params.maxZ = origin.z + maxDistance
    }

    params.sqlLimit = origin ? 500 : limit

    try {
      const rows = await dbAsync.all(`
        SELECT
          ringName, systemAddress, systemName, systemX, systemY, systemZ,
          bodyName, ringClass, reserveLevel, innerRad, outerRad, massMT,
          distanceToArrival, updatedAt
        FROM locations.rings
        WHERE ${where.join(' AND ')}
        ORDER BY updatedAt DESC
        LIMIT @sqlLimit
      `, params)

      let results = rows.map(r => {
        const distance = (origin && Number.isFinite(r.systemX))
          ? Math.round(getDistance([origin.x, origin.y, origin.z], [r.systemX, r.systemY, r.systemZ]) * 100) / 100
          : null
        return { ...r, distance }
      })

      if (origin) {
        results = results
          .filter(r => r.distance !== null && r.distance <= maxDistance)
          .sort((a, b) => a.distance - b.distance)
          .slice(0, limit)
      }

      ctx.body = {
        origin,
        filters: { ringClass, reserveLevel, maxDistance: origin ? maxDistance : null, limit },
        count: results.length,
        results
      }
    } catch (err) {
      if (isMissingTableError(err)) {
        ctx.body = { origin, filters: { ringClass, reserveLevel, maxDistance: origin ? maxDistance : null, limit }, count: 0, results: [] }
        return
      }
      throw err
    }
  }

  router.get('/v2/mining/rings', miningRingsHandler)
  router.get('/api/v2/mining/rings', miningRingsHandler)

  // 4. GET /v2/system/name/:systemName/rings — all rings & hotspots in a star system
  const systemRingsHandler = async (ctx) => {
    const systemName = decodeURIComponent(ctx.params.systemName || '').trim()
    if (!systemName) {
      ctx.status = 400
      ctx.body = { error: 'systemName is required' }
      return
    }

    try {
      const [rings, hotspots] = await Promise.all([
        dbAsync.all(`
          SELECT
            ringName, systemAddress, systemName, bodyId, bodyName,
            ringClass, reserveLevel, innerRad, outerRad, massMT,
            distanceToArrival, updatedAt
          FROM locations.rings
          WHERE systemName = @systemName
          ORDER BY ringName ASC
        `, { systemName }),
        dbAsync.all(`
          SELECT ringName, commodity, hotspotCount, updatedAt
          FROM locations.ring_hotspots
          WHERE systemName = @systemName
          ORDER BY hotspotCount DESC
        `, { systemName })
      ])

      const hotspotMap = new Map()
      for (const h of hotspots) {
        if (!hotspotMap.has(h.ringName)) hotspotMap.set(h.ringName, [])
        hotspotMap.get(h.ringName).push({
          commodity: h.commodity,
          hotspotCount: h.hotspotCount,
          updatedAt: h.updatedAt
        })
      }

      ctx.body = rings.map(r => ({
        ...r,
        hotspots: hotspotMap.get(r.ringName) || []
      }))
    } catch (err) {
      if (isMissingTableError(err)) {
        ctx.body = []
        return
      }
      throw err
    }
  }

  router.get('/v2/system/name/:systemName/rings', systemRingsHandler)
  router.get('/api/v2/system/name/:systemName/rings', systemRingsHandler)
}
