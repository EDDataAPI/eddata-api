const dbAsync = require('../../lib/db/db-async')
const { getSystemByName } = require('../../lib/utils/get-system')
const getDistance = require('../../lib/utils/distance')
const { paramAsBoolean } = require('../../lib/utils/parse-query-params')

function isMissingTableError (err) {
  return Boolean(err && typeof err.message === 'string' && err.message.includes('no such table'))
}

async function resolveOrigin (query) {
  const rawSystem = typeof query.systemName === 'string' && query.systemName.trim()
    ? query.systemName.trim()
    : (typeof query.system === 'string' && query.system.trim() ? query.system.trim() : null)

  if (rawSystem) {
    const sys = await getSystemByName(rawSystem)
    if (sys && Number.isFinite(sys.systemX) && Number.isFinite(sys.systemY) && Number.isFinite(sys.systemZ)) {
      return {
        origin: { systemName: sys.systemName, x: sys.systemX, y: sys.systemY, z: sys.systemZ },
        notFoundSystem: null
      }
    }
  }

  if (query.x !== undefined && query.y !== undefined && query.z !== undefined) {
    const x = Number(query.x)
    const y = Number(query.y)
    const z = Number(query.z)
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return { origin: { systemName: rawSystem || null, x, y, z }, notFoundSystem: null }
    }
  }

  if (rawSystem) return { origin: null, notFoundSystem: rawSystem }
  return { origin: null, notFoundSystem: null }
}

module.exports = (router) => {
  // 1. GET /v2/shipyard/ships
  const listShipsHandler = async (ctx) => {
    try {
      const rows = await dbAsync.all(`
        SELECT shipName, COUNT(*) AS stationCount, MAX(updatedAt) AS updatedAt
        FROM stations.shipyard
        GROUP BY shipName
        ORDER BY stationCount DESC
      `)
      ctx.body = rows
    } catch (err) {
      if (isMissingTableError(err)) { ctx.body = []; return }
      throw err
    }
  }
  router.get('/v2/shipyard/ships', listShipsHandler)
  router.get('/api/v2/shipyard/ships', listShipsHandler)

  // 2. GET /v2/shipyard/ship/:shipName
  const findShipHandler = async (ctx) => {
    const shipName = decodeURIComponent(ctx.params.shipName || '').trim().toLowerCase()
    if (!shipName) {
      ctx.status = 400
      ctx.body = { error: 'shipName is required' }
      return
    }

    const q = ctx.query || {}
    const limit = Math.max(1, Math.min(100, parseInt(q.limit, 10) || 30))
    const maxDistance = Math.max(1, Math.min(2000, parseFloat(q.maxDistance) || 150))
    const includeCarriers = q.fleetCarriers !== undefined ? paramAsBoolean(q.fleetCarriers) : false
    const { origin, notFoundSystem } = await resolveOrigin(q)

    if (notFoundSystem) {
      ctx.status = 404
      ctx.body = { error: 'System not found', systemName: notFoundSystem }
      return
    }

    const where = ['sh.shipName = @shipName', 's.systemName IS NOT NULL']
    const params = { shipName }

    if (!includeCarriers) {
      where.push("(s.stationType IS NULL OR s.stationType != 'FleetCarrier')")
    }
    if (origin) {
      where.push('s.systemX BETWEEN @minX AND @maxX')
      where.push('s.systemY BETWEEN @minY AND @maxY')
      where.push('s.systemZ BETWEEN @minZ AND @maxZ')
      params.minX = origin.x - maxDistance
      params.maxX = origin.x + maxDistance
      params.minY = origin.y - maxDistance
      params.maxY = origin.y + maxDistance
      params.minZ = origin.z - maxDistance
      params.maxZ = origin.z + maxDistance
    }
    params.sqlLimit = origin ? 300 : limit

    try {
      const rows = await dbAsync.all(`
        SELECT
          sh.shipName,
          sh.updatedAt,
          s.marketId,
          s.stationName,
          s.stationType,
          s.maxLandingPadSize,
          s.distanceToArrival,
          s.systemAddress,
          s.systemName,
          s.systemX,
          s.systemY,
          s.systemZ
        FROM stations.shipyard sh
        JOIN stations.stations s ON s.marketId = sh.marketId
        WHERE ${where.join(' AND ')}
        ORDER BY sh.updatedAt DESC
        LIMIT @sqlLimit
      `, params)

      let results = rows.map(r => ({
        ...r,
        distance: (origin && Number.isFinite(r.systemX))
          ? Math.round(getDistance([origin.x, origin.y, origin.z], [r.systemX, r.systemY, r.systemZ]) * 100) / 100
          : null
      }))

      if (origin) {
        results = results
          .filter(r => r.distance !== null && r.distance <= maxDistance)
          .sort((a, b) =>
            a.distance - b.distance ||
            (a.distanceToArrival ?? Infinity) - (b.distanceToArrival ?? Infinity)
          )
          .slice(0, limit)
      }

      ctx.body = {
        shipName,
        origin,
        count: results.length,
        results
      }
    } catch (err) {
      if (isMissingTableError(err)) {
        ctx.body = { shipName, origin, count: 0, results: [] }
        return
      }
      throw err
    }
  }
  router.get('/v2/shipyard/ship/:shipName', findShipHandler)
  router.get('/api/v2/shipyard/ship/:shipName', findShipHandler)

  // 3. GET /v2/outfitting/modules
  const listModulesHandler = async (ctx) => {
    const search = typeof ctx.query?.search === 'string' ? ctx.query.search.trim().toLowerCase() : ''
    const limit = Math.max(1, Math.min(200, parseInt(ctx.query?.limit, 10) || 50))
    try {
      const rows = search
        ? await dbAsync.all(`
            SELECT moduleName, COUNT(*) AS stationCount, MAX(updatedAt) AS updatedAt
            FROM stations.outfitting
            WHERE moduleName LIKE @pattern
            GROUP BY moduleName
            ORDER BY stationCount DESC
            LIMIT @limit
          `, { pattern: `%${search}%`, limit })
        : await dbAsync.all(`
            SELECT moduleName, COUNT(*) AS stationCount, MAX(updatedAt) AS updatedAt
            FROM stations.outfitting
            GROUP BY moduleName
            ORDER BY stationCount DESC
            LIMIT @limit
          `, { limit })
      ctx.body = rows
    } catch (err) {
      if (isMissingTableError(err)) { ctx.body = []; return }
      throw err
    }
  }
  router.get('/v2/outfitting/modules', listModulesHandler)
  router.get('/api/v2/outfitting/modules', listModulesHandler)

  // 4. GET /v2/outfitting/module/:moduleName
  const findModuleHandler = async (ctx) => {
    const moduleName = decodeURIComponent(ctx.params.moduleName || '').trim().toLowerCase()
    if (!moduleName) {
      ctx.status = 400
      ctx.body = { error: 'moduleName is required' }
      return
    }

    const q = ctx.query || {}
    const limit = Math.max(1, Math.min(100, parseInt(q.limit, 10) || 30))
    const maxDistance = Math.max(1, Math.min(2000, parseFloat(q.maxDistance) || 150))
    const includeCarriers = q.fleetCarriers !== undefined ? paramAsBoolean(q.fleetCarriers) : false
    const { origin, notFoundSystem } = await resolveOrigin(q)

    if (notFoundSystem) {
      ctx.status = 404
      ctx.body = { error: 'System not found', systemName: notFoundSystem }
      return
    }

    const where = ['o.moduleName = @moduleName', 's.systemName IS NOT NULL']
    const params = { moduleName }

    if (!includeCarriers) {
      where.push("(s.stationType IS NULL OR s.stationType != 'FleetCarrier')")
    }
    if (origin) {
      where.push('s.systemX BETWEEN @minX AND @maxX')
      where.push('s.systemY BETWEEN @minY AND @maxY')
      where.push('s.systemZ BETWEEN @minZ AND @maxZ')
      params.minX = origin.x - maxDistance
      params.maxX = origin.x + maxDistance
      params.minY = origin.y - maxDistance
      params.maxY = origin.y + maxDistance
      params.minZ = origin.z - maxDistance
      params.maxZ = origin.z + maxDistance
    }
    params.sqlLimit = origin ? 300 : limit

    try {
      const rows = await dbAsync.all(`
        SELECT
          o.moduleName,
          o.updatedAt,
          s.marketId,
          s.stationName,
          s.stationType,
          s.maxLandingPadSize,
          s.distanceToArrival,
          s.systemAddress,
          s.systemName,
          s.systemX,
          s.systemY,
          s.systemZ
        FROM stations.outfitting o
        JOIN stations.stations s ON s.marketId = o.marketId
        WHERE ${where.join(' AND ')}
        ORDER BY o.updatedAt DESC
        LIMIT @sqlLimit
      `, params)

      let results = rows.map(r => ({
        ...r,
        distance: (origin && Number.isFinite(r.systemX))
          ? Math.round(getDistance([origin.x, origin.y, origin.z], [r.systemX, r.systemY, r.systemZ]) * 100) / 100
          : null
      }))

      if (origin) {
        results = results
          .filter(r => r.distance !== null && r.distance <= maxDistance)
          .sort((a, b) =>
            a.distance - b.distance ||
            (a.distanceToArrival ?? Infinity) - (b.distanceToArrival ?? Infinity)
          )
          .slice(0, limit)
      }

      ctx.body = {
        moduleName,
        origin,
        count: results.length,
        results
      }
    } catch (err) {
      if (isMissingTableError(err)) {
        ctx.body = { moduleName, origin, count: 0, results: [] }
        return
      }
      throw err
    }
  }
  router.get('/v2/outfitting/module/:moduleName', findModuleHandler)
  router.get('/api/v2/outfitting/module/:moduleName', findModuleHandler)
}
