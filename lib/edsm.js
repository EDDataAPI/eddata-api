const UNKNOWN_VALUE = undefined

// Documentation: https://www.edsm.net/en_GB/api-v1
const baseUrl = 'https://www.edsm.net/'

async function fetchJson (url) {
  let response
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      headers: { 'User-Agent': 'EDData-API/1.2' }
    })
  } catch (cause) {
    const isTimeout = cause?.name === 'TimeoutError' || cause?.name === 'AbortError'
    const err = new Error(isTimeout ? 'EDSM upstream API timed out' : 'EDSM upstream API is unreachable', { cause })
    err.status = isTimeout ? 504 : 502
    err.expose = true
    err.upstream = 'edsm'
    throw err
  }
  if (!response.ok) {
    const err = new Error(`EDSM upstream API returned HTTP ${response.status}`)
    err.status = (response.status === 503 || response.status === 429) ? 503 : 502
    err.expose = true
    err.upstream = 'edsm'
    err.upstreamStatus = response.status
    throw err
  }
  return response.json()
}

class EDSM {
  static async getSystemStatus (systemId64) {
    const data = await fetchJson(`${baseUrl}api-v1/system?systemId64=${encodeURIComponent(systemId64)}&showInformation=1&showCoordinates=1&showId=1&showPermit=1`)
    if (!data?.name) return null
    return {
      systemAddress: systemId64,
      systemName: data?.name ?? UNKNOWN_VALUE,
      allegiance: data?.information?.allegiance ?? UNKNOWN_VALUE,
      government: data?.information?.government ?? UNKNOWN_VALUE,
      security: data?.information?.security ? data.information.security : UNKNOWN_VALUE,
      state: data?.information?.factionState ?? UNKNOWN_VALUE,
      economy: {
        primary: data?.information?.economy ?? UNKNOWN_VALUE,
        secondary: data?.information?.secondEconomy ?? UNKNOWN_VALUE
      },
      population: data?.information?.population ?? UNKNOWN_VALUE,
      faction: data?.information?.faction ?? UNKNOWN_VALUE
    }
  }

  static async getSystemBodies (systemId64) {
    const data = await fetchJson(`${baseUrl}api-system-v1/bodies?systemId64=${encodeURIComponent(systemId64)}`)
    if (!data?.bodies) return null
    return data.bodies.map(body => ({
      systemAddress: systemId64,
      id: body?.id ?? UNKNOWN_VALUE,
      id64: body?.id64 ?? UNKNOWN_VALUE,
      bodyId: body?.bodyId ?? UNKNOWN_VALUE,
      bodyName: body?.name ?? UNKNOWN_VALUE,
      bodyType: body?.type ?? UNKNOWN_VALUE,
      subType: body?.subType ?? UNKNOWN_VALUE,
      parents: body?.parents ?? UNKNOWN_VALUE,
      distanceToArrival: body?.distanceToArrival ?? UNKNOWN_VALUE,
      isMainStar: body?.isMainStar ?? UNKNOWN_VALUE,
      isScoopable: body?.isScoopable ?? UNKNOWN_VALUE,
      age: body?.age ?? UNKNOWN_VALUE,
      spectralClass: body?.spectralClass ?? UNKNOWN_VALUE,
      luminosity: body?.luminosity ?? UNKNOWN_VALUE,
      absoluteMagnitude: body?.absoluteMagnitude ?? UNKNOWN_VALUE,
      solarMasses: body?.solarMasses ?? UNKNOWN_VALUE,
      solarRadius: body?.solarRadius ?? UNKNOWN_VALUE,
      surfaceTemperature: body?.surfaceTemperature ?? UNKNOWN_VALUE,
      semiMajorAxis: body?.semiMajorAxis ?? UNKNOWN_VALUE,
      orbitalEccentricity: body?.orbitalEccentricity ?? UNKNOWN_VALUE,
      orbitalInclination: body?.orbitalInclination ?? UNKNOWN_VALUE,
      argOfPeriapsis: body?.argOfPeriapsis ?? UNKNOWN_VALUE,
      rotationalPeriod: body?.rotationalPeriod ?? UNKNOWN_VALUE,
      rotationalPeriodTidallyLocked: body?.rotationalPeriodTidallyLocked ?? UNKNOWN_VALUE,
      axialTilt: body?.axialTilt ?? UNKNOWN_VALUE,
      belts: body?.belts ?? UNKNOWN_VALUE,
      isLandable: body?.isLandable ?? UNKNOWN_VALUE,
      gravity: body?.gravity ?? UNKNOWN_VALUE,
      earthMasses: body?.earthMasses ?? UNKNOWN_VALUE,
      radius: body?.radius ?? UNKNOWN_VALUE,
      surfacePressure: body?.surfacePressure ?? UNKNOWN_VALUE,
      volcanismType: body?.volcanismType ?? UNKNOWN_VALUE,
      atmosphereType: body?.atmosphereType ?? UNKNOWN_VALUE,
      atmosphereComposition: body?.atmosphereComposition ?? UNKNOWN_VALUE,
      solidComposition: body?.solidComposition ?? UNKNOWN_VALUE,
      terraformingState: body?.terraformingState ?? UNKNOWN_VALUE,
      orbitalPeriod: body?.orbitalPeriod ?? UNKNOWN_VALUE,
      materials: body?.materials ?? UNKNOWN_VALUE,
      rings: body?.rings ?? UNKNOWN_VALUE,
      reserveLevel: body?.reserveLevel ?? UNKNOWN_VALUE
    }))
  }

  static async getSystemStations (systemId64) {
    const data = await fetchJson(`${baseUrl}api-system-v1/stations?systemId64=${encodeURIComponent(systemId64)}`)
    return data?.stations ?? null
  }
}

module.exports = EDSM
