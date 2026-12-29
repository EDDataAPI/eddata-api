const ORBITAL_TYPES = [
  'AsteroidBase',
  'Bernal',
  'Coriolis',
  'Dodec',
  'FleetCarrier',
  'MegaShip',
  'Ocellus',
  'Orbis',
  'Outpost',
  'SpaceConstructionDepot',
  'StrongholdCarrier'
]

const SURFACE_TYPES = [
  'CraterOutpost',
  'CraterPort',
  'OnFootSettlement',
  'PlanetaryConstructionDepot',
  'SurfaceStation'
]

const ALL_KNOWN_TYPES = new Set([...ORBITAL_TYPES, ...SURFACE_TYPES])

function safeParseProhibited (rawValue) {
  if (!rawValue) return null
  if (Array.isArray(rawValue)) return rawValue
  try {
    const parsed = JSON.parse(rawValue)
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

function parsePositiveInt (value, fallback) {
  const parsed = parseInt(value, 10)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback
}

function parseLandingPadSize (value) {
  const parsed = parseInt(value, 10)
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 3 ? parsed : null
}

function buildStationTypeSqlFilter (stationTypeParam) {
  if (typeof stationTypeParam !== 'string' || !stationTypeParam.trim()) return null
  const normalized = stationTypeParam.trim()
  const lower = normalized.toLowerCase()

  if (lower === 'orbital') {
    return `AND s.stationType IN (${ORBITAL_TYPES.map(t => `'${t}'`).join(', ')})`
  }
  if (lower === 'surface' || lower === 'planetary') {
    return `AND s.stationType IN (${SURFACE_TYPES.map(t => `'${t}'`).join(', ')})`
  }
  if (ALL_KNOWN_TYPES.has(normalized)) {
    return `AND s.stationType = '${normalized}'`
  }
  return null
}

function parseFallbackCoords (query) {
  if (query?.x === undefined || query?.y === undefined || query?.z === undefined) return null
  const x = Number(query.x)
  const y = Number(query.y)
  const z = Number(query.z)
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null
  return { systemX: x, systemY: y, systemZ: z, systemAddress: -1 }
}

module.exports = {
  safeParseProhibited,
  parsePositiveInt,
  parseLandingPadSize,
  buildStationTypeSqlFilter,
  parseFallbackCoords
}
