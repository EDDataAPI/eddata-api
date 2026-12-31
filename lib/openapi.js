const fs = require('fs')
const path = require('path')
const YAML = require('yaml')
const Package = require('../package.json')
const { EDDATA_DOMAIN } = require('./consts')

let cachedSpec = null
let cachedYaml = null

function loadOpenApiSpec () {
  if (cachedSpec) return cachedSpec

  const specPath = path.join(__dirname, '..', 'openapi.yml')
  const raw = fs.readFileSync(specPath, 'utf8')
  const spec = YAML.parse(raw)

  spec.openapi = '3.1.0'
  spec.info = spec.info || {}
  spec.info.version = Package.version
  spec.info.description = `${spec.info.description || ''}\n\n` +
    '### API Limits & Filtering\n' +
    '- **Rate Limit:** 180 requests/minute per IP (`429 Too Many Requests` with `Retry-After` header). Registered community tools using an optional `X-EDData-Key` header receive `600` requests/minute (`X-RateLimit-Tier: partner`).\n' +
    '- **Nearby Result Limit:** Max `1000` rows for nearby system & nearby commodity searches (`maxDistance` default `100` Ly, max `500` Ly).\n' +
    '- **Galaxy-Wide Commodity Limit:** Default `100` rows, configurable up to `500` via optional `?limit=1..500`.\n' +
    '- **Data Freshness (`maxDaysAgo`):** Default `7` days, hard-capped at `14` days.\n' +
    '- **Optional Market Filters:** `minLandingPadSize` (`1` Small, `2` Medium, `3` Large), `stationType` (`orbital`, `surface`, or exact stationType), `fleetCarriers` (`true`/`false`), and `x`/`y`/`z` coordinate fallback on nearby searches when the reference system is unknown.\n' +
    '- **Powerplay Fields:** System and market responses include `powerplayState`, `controllingPower`, `powers` (JSON array), and `powerplayUpdatedAt` (ISO 8601 UTC timestamp from EDDN `FSDJump`/`Location`, or `null` when unknown — never substituted with market `updatedAt`).'
  spec['x-eddata-limits'] = {
    rateLimitPerMinute: 180,
    partnerRateLimitPerMinute: 600,
    optionalPartnerHeader: 'X-EDData-Key',
    nearbyMaxResults: 1000,
    nearbyMaxDistanceLy: 500,
    galaxyWideDefaultLimit: 100,
    galaxyWideMaxLimit: 500,
    maxDaysAgoDefault: 7,
    maxDaysAgoCap: 14
  }
  spec.servers = [
    { url: `https://api.${EDDATA_DOMAIN}`, description: 'Production API' },
    { url: 'http://localhost:3001', description: 'Local development' }
  ]

  spec.components = spec.components || {}
  spec.components.securitySchemes = {
    ...(spec.components.securitySchemes || {}),
    ApiKeyAuth: {
      type: 'apiKey',
      in: 'header',
      name: 'X-EDData-Key',
      description: 'Optional partner/developer API key for higher rate limits (600 req/min) and WAF allowlisting.'
    }
  }

  spec.paths = spec.paths || {}
  if (!spec.paths['/v2/stations']) {
    spec.paths['/v2/stations'] = {
      get: {
        tags: ['Stations'],
        summary: 'List stations with optional type filter',
        description: 'Returns stations (e.g. Fleet Carriers via ?type=FleetCarrier&limit=500) sorted by most recently updated.',
        operationId: 'listStations',
        parameters: [
          {
            name: 'type',
            in: 'query',
            required: false,
            description: 'Filter by stationType (e.g. FleetCarrier, Coriolis, Orbis, Dodec)',
            schema: { type: 'string' }
          },
          {
            name: 'limit',
            in: 'query',
            required: false,
            description: 'Maximum number of results (1-1000, default 200)',
            schema: { type: 'integer', minimum: 1, maximum: 1000, default: 200 }
          }
        ],
        responses: {
          200: {
            description: 'Array of matching stations',
            content: {
              'application/json': {
                schema: { type: 'array', items: { type: 'object' } }
              }
            }
          }
        }
      }
    }
  }

  if (!spec.paths['/openapi.json']) {
    spec.paths['/openapi.json'] = {
      get: {
        tags: ['General'],
        summary: 'OpenAPI 3.1.0 specification (JSON)',
        operationId: 'getOpenApiJson',
        responses: {
          200: { description: 'OpenAPI 3.1.0 document in JSON format' }
        }
      }
    }
  }

  if (!spec.paths['/openapi.yaml']) {
    spec.paths['/openapi.yaml'] = {
      get: {
        tags: ['General'],
        summary: 'OpenAPI 3.1.0 specification (YAML)',
        operationId: 'getOpenApiYaml',
        responses: {
          200: { description: 'OpenAPI 3.1.0 document in YAML format' }
        }
      }
    }
  }

  // Enrich market search paths with v1.4.0 query parameters & accurate caps
  const sharedFilterParams = [
    {
      name: 'minLandingPadSize',
      in: 'query',
      required: false,
      description: 'Minimum landing pad size (1 = Small, 2 = Medium, 3 = Large)',
      schema: { type: 'integer', enum: [1, 2, 3] }
    },
    {
      name: 'stationType',
      in: 'query',
      required: false,
      description: 'Filter by station category ("orbital", "surface") or exact stationType (e.g. "Coriolis", "Orbis", "Dodec", "FleetCarrier")',
      schema: { type: 'string' }
    }
  ]

  const galaxyLimitParam = {
    name: 'limit',
    in: 'query',
    required: false,
    description: 'Maximum number of rows returned (default 100, max 500)',
    schema: { type: 'integer', minimum: 1, maximum: 500, default: 100 }
  }

  const fallbackCoordParams = ['x', 'y', 'z'].map(axis => ({
    name: axis,
    in: 'query',
    required: false,
    description: `Fallback galactic ${axis.toUpperCase()} coordinate (Ly) used when the reference system is not yet in systems.db`,
    schema: { type: 'number' }
  }))

  const ensureParam = (params, paramDef) => {
    const existing = params.find(p => p.name === paramDef.name && p.in === paramDef.in)
    if (!existing) params.push(paramDef)
  }

  // Update shared $ref component maxDaysAgo cap to 14
  if (spec.components?.parameters?.maxDaysAgo?.schema) {
    spec.components.parameters.maxDaysAgo.schema.default = 7
    spec.components.parameters.maxDaysAgo.schema.maximum = 14
    spec.components.parameters.maxDaysAgo.description = 'Maximum age of market data in days (default 7, capped at 14)'
  }

  for (const [pathKey, pathItem] of Object.entries(spec.paths)) {
    const getOp = pathItem?.get
    if (!getOp) continue
    getOp.parameters = Array.isArray(getOp.parameters) ? getOp.parameters : []

    // Update maxDaysAgo cap to 14 everywhere
    for (const param of getOp.parameters) {
      if (param.name === 'maxDaysAgo' && param.schema) {
        param.schema.default = 7
        param.schema.maximum = 14
        param.description = 'Maximum age of market data in days (default 7, capped at 14)'
      }
    }

    const isMarketSearch = /\/(imports|exports)$/.test(pathKey)
    if (isMarketSearch) {
      sharedFilterParams.forEach(p => ensureParam(getOp.parameters, p))
    }

    const isGalaxyCommoditySearch = /\/commodity\/name\/[^/]+\/(imports|exports)$/.test(pathKey) && !pathKey.includes('/nearby/')
    if (isGalaxyCommoditySearch) {
      ensureParam(getOp.parameters, galaxyLimitParam)
    }

    const isNearbyCommoditySearch = /\/nearby\/(imports|exports)$/.test(pathKey)
    if (isNearbyCommoditySearch) {
      fallbackCoordParams.forEach(p => ensureParam(getOp.parameters, p))
    }
  }

  // Register Mining API v2 endpoints in OpenAPI 3.1 spec
  spec.paths['/v2/mining/commodities'] = {
    get: {
      tags: ['Mining'],
      summary: 'List all tracked mining hotspot minerals',
      responses: { 200: { description: 'Array of hotspot minerals with ring and hotspot counts' } }
    }
  }
  spec.paths['/v2/mining/hotspots'] = {
    get: {
      tags: ['Mining'],
      summary: 'Search planetary ring mining hotspots and top sell markets',
      parameters: [
        { name: 'commodity', in: 'query', schema: { type: 'string' }, description: 'Mineral slug (e.g. platinum, monazite, tritium, lowtemperaturediamond)' },
        { name: 'systemName', in: 'query', schema: { type: 'string' }, description: 'Reference star system for distance sorting' },
        ...fallbackCoordParams,
        { name: 'maxDistance', in: 'query', schema: { type: 'number', default: 150, maximum: 2000 }, description: 'Maximum distance in light-years for rings' },
        { name: 'maxSellDistance', in: 'query', schema: { type: 'number', maximum: 2000 }, description: 'Maximum distance in light-years for bestSell stations (defaults to maxDistance; set 0 for galaxy-wide)' },
        { name: 'ringClass', in: 'query', schema: { type: 'string', enum: ['Metallic', 'MetalRich', 'Rocky', 'Icy'] } },
        { name: 'reserveLevel', in: 'query', schema: { type: 'string', enum: ['Pristine', 'Major', 'Common', 'Low', 'Depleted'] } },
        { name: 'minCount', in: 'query', schema: { type: 'integer', default: 1, minimum: 1, maximum: 20 }, description: 'Minimum hotspots of the mineral in a single ring (e.g. 2 for overlaps)' },
        { name: 'limit', in: 'query', schema: { type: 'integer', default: 30, minimum: 1, maximum: 100 } }
      ],
      responses: { 200: { description: 'Matching hotspots and top station sell markets' } }
    }
  }
  spec.paths['/v2/mining/rings'] = {
    get: {
      tags: ['Mining'],
      summary: 'Search planetary rings by class, reserve level and distance',
      parameters: [
        { name: 'systemName', in: 'query', schema: { type: 'string' } },
        ...fallbackCoordParams,
        { name: 'maxDistance', in: 'query', schema: { type: 'number', default: 150, maximum: 2000 } },
        { name: 'ringClass', in: 'query', schema: { type: 'string', enum: ['Metallic', 'MetalRich', 'Rocky', 'Icy'] } },
        { name: 'reserveLevel', in: 'query', schema: { type: 'string', enum: ['Pristine', 'Major', 'Common', 'Low', 'Depleted'] } },
        { name: 'limit', in: 'query', schema: { type: 'integer', default: 30, minimum: 1, maximum: 100 } }
      ],
      responses: { 200: { description: 'Matching planetary rings' } }
    }
  }
  spec.paths['/v2/system/name/{systemName}/rings'] = {
    get: {
      tags: ['Mining'],
      summary: 'List all planetary rings and hotspots in a star system',
      parameters: [
        { name: 'systemName', in: 'path', required: true, schema: { type: 'string' } }
      ],
      responses: { 200: { description: 'Rings and nested hotspots in the system' }, 404: { description: 'System not found' } }
    }
  }

  // Register Shipyard, Outfitting & Trade Loop endpoints in OpenAPI 3.1 spec
  spec.paths['/v2/shipyard/ships'] = {
    get: {
      tags: ['Shipyard'],
      summary: 'List all tracked ships with station availability counts',
      responses: { 200: { description: 'Array of ship names and station counts' } }
    }
  }
  spec.paths['/v2/shipyard/ship/{shipName}'] = {
    get: {
      tags: ['Shipyard'],
      summary: 'Find nearest stations selling a specific ship',
      parameters: [
        { name: 'shipName', in: 'path', required: true, schema: { type: 'string' } },
        { name: 'systemName', in: 'query', schema: { type: 'string' } },
        ...fallbackCoordParams,
        { name: 'maxDistance', in: 'query', schema: { type: 'number', default: 150, maximum: 2000 } },
        { name: 'fleetCarriers', in: 'query', schema: { type: 'boolean', default: false } },
        { name: 'limit', in: 'query', schema: { type: 'integer', default: 30, maximum: 100 } }
      ],
      responses: { 200: { description: 'Matching stations selling the ship' }, 404: { description: 'System not found' } }
    }
  }
  spec.paths['/v2/outfitting/modules'] = {
    get: {
      tags: ['Outfitting'],
      summary: 'List or search tracked outfitting modules',
      parameters: [
        { name: 'search', in: 'query', schema: { type: 'string' } },
        { name: 'limit', in: 'query', schema: { type: 'integer', default: 50, maximum: 200 } }
      ],
      responses: { 200: { description: 'Array of module names and station counts' } }
    }
  }
  spec.paths['/v2/outfitting/module/{moduleName}'] = {
    get: {
      tags: ['Outfitting'],
      summary: 'Find nearest stations selling a specific outfitting module',
      parameters: [
        { name: 'moduleName', in: 'path', required: true, schema: { type: 'string' } },
        { name: 'systemName', in: 'query', schema: { type: 'string' } },
        ...fallbackCoordParams,
        { name: 'maxDistance', in: 'query', schema: { type: 'number', default: 150, maximum: 2000 } },
        { name: 'fleetCarriers', in: 'query', schema: { type: 'boolean', default: false } },
        { name: 'limit', in: 'query', schema: { type: 'integer', default: 30, maximum: 100 } }
      ],
      responses: { 200: { description: 'Matching stations selling the module' }, 404: { description: 'System not found' } }
    }
  }
  spec.paths['/v2/trade/loops'] = {
    get: {
      tags: ['Trade'],
      summary: 'Find highest-profit A↔B round-trip trade loops',
      parameters: [
        { name: 'systemName', in: 'query', schema: { type: 'string' } },
        ...fallbackCoordParams,
        { name: 'maxDistance', in: 'query', schema: { type: 'number', default: 150, maximum: 1000 } },
        { name: 'maxHopDistance', in: 'query', schema: { type: 'number', default: 40, maximum: 200 } },
        { name: 'minLandingPadSize', in: 'query', schema: { type: 'integer', enum: [1, 2, 3], default: 3 } },
        { name: 'minSupply', in: 'query', schema: { type: 'integer', default: 500 } },
        { name: 'minDemand', in: 'query', schema: { type: 'integer', default: 500 } },
        { name: 'maxDaysAgo', in: 'query', schema: { type: 'integer', default: 7, maximum: 14 } },
        { name: 'fleetCarriers', in: 'query', schema: { type: 'boolean', default: false } },
        { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 50 } }
      ],
      responses: { 200: { description: 'Highest-profit A↔B round-trip trade routes' }, 404: { description: 'System not found' } }
    }
  }

  cachedSpec = spec
  cachedYaml = YAML.stringify(spec)
  return cachedSpec
}

function getOpenApiJson () {
  return loadOpenApiSpec()
}

function getOpenApiYaml () {
  loadOpenApiSpec()
  return cachedYaml
}

module.exports = {
  getOpenApiJson,
  getOpenApiYaml
}
