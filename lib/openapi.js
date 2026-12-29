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
    '- **Rate Limit:** 180 requests/minute per IP (`429 Too Many Requests` with `Retry-After` header).\n' +
    '- **Nearby Result Limit:** Max `1000` rows for nearby system & nearby commodity searches (`maxDistance` default `100` Ly, max `500` Ly).\n' +
    '- **Galaxy-Wide Commodity Limit:** Default `100` rows, configurable up to `500` via optional `?limit=1..500`.\n' +
    '- **Data Freshness (`maxDaysAgo`):** Default `7` days, hard-capped at `14` days.\n' +
    '- **Optional Market Filters:** `minLandingPadSize` (`1` Small, `2` Medium, `3` Large), `stationType` (`orbital`, `surface`, or exact stationType), `fleetCarriers` (`true`/`false`), and `x`/`y`/`z` coordinate fallback on nearby searches when the reference system is unknown.\n' +
    '- **Powerplay Fields:** Market responses include `powerplayState`, `controllingPower`, and `powers` when available.'
  spec['x-eddata-limits'] = {
    rateLimitPerMinute: 180,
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
