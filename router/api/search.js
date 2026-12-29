const dbAsync = require('../../lib/db/db-async')
const { safeParseProhibited } = require('../../lib/utils/safe-json')

module.exports = (router) => {
  // Shared single-query system search (eliminates N+1 ambiguity lookups)
  const searchSystemsByName = async (ctx) => {
    const { systemName } = ctx.params
    if (systemName.length < 1) {
      ctx.status = 406
      ctx.body = {
        error: 'System name too short',
        message: 'Searching for a system by name requires at least 1 character'
      }
      return null
    }
    const rows = await dbAsync.all(`
      SELECT
        s.*,
        EXISTS (
          SELECT 1
          FROM systems.systems s2
          WHERE s2.systemName = s.systemName COLLATE NOCASE
            AND s2.systemAddress != s.systemAddress
        ) AS _ambiguous
      FROM systems.systems s
      WHERE s.systemName LIKE @systemName
      LIMIT 25
    `, { systemName: `${systemName}%` })

    ctx.body = rows.map(({ _ambiguous, ...system }) => (
      _ambiguous ? { ...system, ambiguous: true } : system
    ))
  }

  // Search systems by name (with and without /api prefix)
  router.get('/api/v2/search/system/name/:systemName', searchSystemsByName)
  router.get('/v2/search/system/name/:systemName', searchSystemsByName)

  // Search stations by name (with /api prefix)
  router.get('/api/v2/search/station/name/:stationName', async (ctx, next) => {
    const { stationName } = ctx.params
    if (stationName.length < 1) {
      ctx.status = 406
      ctx.body = {
        error: 'Station name too short',
        message: 'Searching by station name requires at least 1 character'
      }
      return null
    }
    const stations = await dbAsync.all('SELECT * FROM stations.stations WHERE stationType IS NOT NULL AND stationName LIKE @stationName LIMIT 25', { stationName: `${stationName}%` })

    // Parse prohibited field from JSON string to array
    const parsedStations = stations.map(station => ({
      ...station,
      prohibited: safeParseProhibited(station.prohibited)
    }))

    ctx.body = parsedStations
  })

  // Search stations by name (without /api prefix)
  router.get('/v2/search/station/name/:stationName', async (ctx, next) => {
    const { stationName } = ctx.params
    if (stationName.length < 1) {
      ctx.status = 406
      ctx.body = {
        error: 'Station name too short',
        message: 'Searching by station name requires at least 1 character'
      }
      return null
    }
    const stations = await dbAsync.all('SELECT * FROM stations.stations WHERE stationType IS NOT NULL AND stationName LIKE @stationName LIMIT 25', { stationName: `${stationName}%` })

    // Parse prohibited field from JSON string to array
    const parsedStations = stations.map(station => ({
      ...station,
      prohibited: safeParseProhibited(station.prohibited)
    }))

    ctx.body = parsedStations
  })
}
