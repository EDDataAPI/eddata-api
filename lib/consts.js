const path = require('path')
const fs = require('fs')

// Valid config file locations
const EDDATA_CONFIG_LOCATIONS = [
  '/etc/eddata.config',
  path.join(__dirname, '../../eddata.config'),
  path.join(__dirname, '../eddata.config')
]

for (const configPath of EDDATA_CONFIG_LOCATIONS.reverse()) {
  if (fs.existsSync(configPath)) process.loadEnvFile(configPath)
}

// Detect container environment and adjust paths accordingly
const isContainerEnv =
  process.env.NODE_ENV === 'production' ||
  fs.existsSync('/.dockerenv') ||
  fs.existsSync('/run/.containerenv') ||
  !!process.env.KUBERNETES_SERVICE_HOST

// Default paths based on environment
// Container: respects EDDATA_DATA_DIR env var (set in docker-compose)
// Local: uses eddata-data directory
const defaultDataDir = isContainerEnv
  ? '/app/eddata-data' // Container default - will be overridden by env var
  : path.join(__dirname, '../eddata-data') // Local default
const defaultBackupDir = isContainerEnv
  ? '/app/eddata-backup'
  : path.join(__dirname, '../eddata-backup')
const defaultDownloadsDir = isContainerEnv
  ? '/app/eddata-downloads'
  : path.join(__dirname, '../eddata-downloads')

const EDDATA_DOMAIN = process.env?.EDDATA_DOMAIN ?? 'eddata.app'
const EDDATA_API_BASE_URL = process.env?.EDDATA_API_BASE_URL ?? `https://api.${EDDATA_DOMAIN}/api`
const EDDATA_API_LOCAL_PORT = parseInt(process.env?.EDDATA_API_LOCAL_PORT ?? '3001', 10) || 3001
const EDDATA_ALLOWED_ORIGINS = (process.env?.EDDATA_ALLOWED_ORIGINS ?? `https://${EDDATA_DOMAIN},https://www.${EDDATA_DOMAIN},https://auth.${EDDATA_DOMAIN}`)
  .split(',')
  .map(o => o.trim())
  .filter(Boolean)
const EDDATA_ADMIN_TOKEN = process.env?.EDDATA_ADMIN_TOKEN ?? ''
const EDDATA_API_KEYS = (process.env?.EDDATA_API_KEYS ?? '').trim()
const EDDATA_API_PARTNER_RATE_LIMIT = Math.max(180, Math.min(parseInt(process.env?.EDDATA_API_PARTNER_RATE_LIMIT ?? '600', 10) || 600, 6000))
const EDDATA_DB_WORKERS = Math.max(1, Math.min(parseInt(process.env?.EDDATA_DB_WORKERS ?? '2', 10) || 2, 4))
const EDDATA_API_DEFAULT_CACHE_CONTROL = `public, max-age=${60 * 15}, stale-while-revalidate=${60 * 60}, stale-if-error=${60 * 60}`
// Use environment variable first, then fall back to default paths
const EDDATA_DATA_DIR = process.env?.EDDATA_DATA_DIR ?? defaultDataDir
const EDDATA_CACHE_DIR = process.env?.EDDATA_CACHE_DIR ?? path.join(EDDATA_DATA_DIR, 'cache')
const EDDATA_BACKUP_DIR = process.env?.EDDATA_BACKUP_DIR ?? defaultBackupDir
const EDDATA_DOWNLOADS_DIR = process.env?.EDDATA_DOWNLOADS_DIR ?? defaultDownloadsDir

console.log('[CONFIG] EDDATA_DATA_DIR:', EDDATA_DATA_DIR)
console.log('[CONFIG] EDDATA_CACHE_DIR:', EDDATA_CACHE_DIR)

try {
  if (!fs.existsSync(EDDATA_CACHE_DIR)) fs.mkdirSync(EDDATA_CACHE_DIR, { recursive: true })
} catch (err) {
  console.warn(`[CONFIG] Could not create cache directory ${EDDATA_CACHE_DIR}: ${err.message}`)
}

// Data in the Systems DB assumes these values and needs rebuilding if changes
const SYSTEM_GRID_SIZE = 100 // In light years
const SYSTEM_SECTOR_HASH_LENGTH = 8 // Enough to minimise sector ID collisions

const EDDATA_SYSTEMS_DB = process.env?.EDDATA_SYSTEMS_DB ?? path.join(EDDATA_DATA_DIR, 'systems.db')
const EDDATA_LOCATIONS_DB = process.env?.EDDATA_LOCATIONS_DB ?? path.join(EDDATA_DATA_DIR, 'locations.db')
const EDDATA_STATIONS_DB = process.env?.EDDATA_STATIONS_DB ?? path.join(EDDATA_DATA_DIR, 'stations.db')
const EDDATA_TRADE_DB = process.env?.EDDATA_TRADE_DB ?? path.join(EDDATA_DATA_DIR, 'trade.db')

const DEFAULT_MAX_RESULTS_AGE = 7 // Default: 1 week (was 90 - too old for trading)
const MAX_RESULTS_AGE = 14 // Maximum: 2 weeks (hard limit)

const EDDATA_MARKET_TICKER_CACHE = `${EDDATA_CACHE_DIR}/commodity-ticker.json`
const EDDATA_GALNET_NEWS_CACHE = `${EDDATA_CACHE_DIR}/galnet-news.json`

const DEFAULT_NEARBY_SYSTEMS_DISTANCE = 100
const MAX_NEARBY_SYSTEMS_DISTANCE = 500 // Distance in Ly
const MAX_NEARBY_SYSTEMS_RESULTS = 1000
const MAX_NEARBY_CONTACTS_RESULTS = 20
const MAX_NEARBY_COMMODITY_RESULTS = 1000

const COMMODITY_EXPORT_SORT_OPTIONS = {
  price: 'c.buyPrice ASC',
  distance: 'distance ASC'
}
const COMMODITY_IMPORT_SORT_OPTIONS = {
  price: 'c.sellPrice DESC',
  distance: 'distance ASC'
}

module.exports = {
  EDDATA_DOMAIN,
  EDDATA_ALLOWED_ORIGINS,
  EDDATA_ADMIN_TOKEN,
  EDDATA_API_KEYS,
  EDDATA_API_PARTNER_RATE_LIMIT,
  EDDATA_DB_WORKERS,
  EDDATA_API_BASE_URL,
  EDDATA_API_LOCAL_PORT,
  EDDATA_API_DEFAULT_CACHE_CONTROL,
  EDDATA_DATA_DIR,
  EDDATA_CACHE_DIR,
  EDDATA_BACKUP_DIR,
  EDDATA_DOWNLOADS_DIR,
  SYSTEM_GRID_SIZE,
  SYSTEM_SECTOR_HASH_LENGTH,
  EDDATA_SYSTEMS_DB,
  EDDATA_LOCATIONS_DB,
  EDDATA_STATIONS_DB,
  EDDATA_TRADE_DB,
  DEFAULT_MAX_RESULTS_AGE,
  MAX_RESULTS_AGE,
  EDDATA_MARKET_TICKER_CACHE,
  EDDATA_GALNET_NEWS_CACHE,
  DEFAULT_NEARBY_SYSTEMS_DISTANCE,
  MAX_NEARBY_SYSTEMS_DISTANCE,
  MAX_NEARBY_SYSTEMS_RESULTS,
  MAX_NEARBY_CONTACTS_RESULTS,
  MAX_NEARBY_COMMODITY_RESULTS,
  COMMODITY_EXPORT_SORT_OPTIONS,
  COMMODITY_IMPORT_SORT_OPTIONS
}
