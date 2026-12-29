const { parentPort } = require('worker_threads')
const fs = require('fs')
const {
  EDDATA_SYSTEMS_DB,
  EDDATA_LOCATIONS_DB,
  EDDATA_STATIONS_DB,
  EDDATA_TRADE_DB,
  EDDATA_DATA_DIR
} = require('../consts')

const databases = {
  systems: EDDATA_SYSTEMS_DB,
  locations: EDDATA_LOCATIONS_DB,
  stations: EDDATA_STATIONS_DB,
  trade: EDDATA_TRADE_DB
}

const missingDbs = []
for (const [name, dbPath] of Object.entries(databases)) {
  if (!fs.existsSync(dbPath)) {
    missingDbs.push(`${name}: ${dbPath}`)
  }
}

if (missingDbs.length > 0) {
  console.error('❌ SQLite databases not found!')
  console.error('Data directory:', EDDATA_DATA_DIR)
  console.error('Missing databases:')
  missingDbs.forEach(db => console.error(`  - ${db}`))
  process.exit(1)
}

const sqlLiteDatabases = require('better-sqlite3')(':memory:', { readonly: false })
sqlLiteDatabases.pragma('journal_mode = WAL')
sqlLiteDatabases.pragma('wal_autocheckpoint = 0')
sqlLiteDatabases.pragma('query_only = true')
// Low-memory per-worker SQLite tuning for an 8GB RAM server (OS page cache does the heavy lifting)
sqlLiteDatabases.pragma('cache_size = -16384') // 16MB per worker
sqlLiteDatabases.pragma('temp_store = FILE')
sqlLiteDatabases.pragma('mmap_size = 134217728') // 128MB mmap

sqlLiteDatabases.prepare('ATTACH DATABASE ? AS systems').run(EDDATA_SYSTEMS_DB)
sqlLiteDatabases.prepare('ATTACH DATABASE ? AS locations').run(EDDATA_LOCATIONS_DB)
sqlLiteDatabases.prepare('ATTACH DATABASE ? AS stations').run(EDDATA_STATIONS_DB)
sqlLiteDatabases.prepare('ATTACH DATABASE ? AS trade').run(EDDATA_TRADE_DB)

parentPort.on('message', ({ sql, parameters }) => {
  try {
    const rows = sqlLiteDatabases.prepare(sql).all(parameters)
    parentPort.postMessage({ rows })
  } catch (error) {
    parentPort.postMessage({ error: error.message })
  }
})
