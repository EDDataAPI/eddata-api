const dbAsync = require('../../lib/db/db-async')
const { safeParseProhibited } = require('../../lib/utils/safe-json')

function escapeLikePrefix (term) {
  return `${String(term).replace(/[\\%_]/g, '\\$&')}%`
}

module.exports = (router) => {
  // Shared single-query system search (eliminates N+1 ambiguity lookups)
  const searchSystemsByName = async (ctx) => {
    const systemName = String(ctx.params.systemName || '').trim()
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
      WHERE s.systemName LIKE @systemName ESCAPE '\\'
      LIMIT 25
    `, { systemName: escapeLikePrefix(systemName) })

    ctx.body = rows.map(({ _ambiguous, ...system }) => {
      const formatted = {
        ...system,
        powers: safeParseProhibited(system.powers),
        powerplayUpdatedAt: system.powerplayUpdatedAt ?? null
      }
      return _ambiguous ? { ...formatted, ambiguous: true } : formatted
    })
  }

  const searchStationsByName = async (ctx) => {
    const stationName = String(ctx.params.stationName || '').trim()
    if (stationName.length < 1) {
      ctx.status = 406
      ctx.body = {
        error: 'Station name too short',
        message: 'Searching by station name requires at least 1 character'
      }
      return null
    }
    const stations = await dbAsync.all(
      "SELECT * FROM stations.stations WHERE stationType IS NOT NULL AND stationName LIKE @stationName ESCAPE '\\' LIMIT 25",
      { stationName: escapeLikePrefix(stationName) }
    )

    ctx.body = stations.map(station => ({
      ...station,
      prohibited: safeParseProhibited(station.prohibited)
    }))
  }

  router.get('/api/v2/search/system/name/:systemName', searchSystemsByName)
  router.get('/v2/search/system/name/:systemName', searchSystemsByName)
  router.get('/api/v2/search/station/name/:stationName', searchStationsByName)
  router.get('/v2/search/station/name/:stationName', searchStationsByName)
}
