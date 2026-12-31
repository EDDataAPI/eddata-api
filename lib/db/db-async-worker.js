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
  throw new Error(`SQLite databases not found in ${EDDATA_DATA_DIR}: ${missingDbs.join(', ')}`)
}

const sqlLiteDatabases = require('better-sqlite3')(':memory:', { readonly: false })
sqlLiteDatabases.pragma('query_only = true')
sqlLiteDatabases.pragma('temp_store = FILE')

sqlLiteDatabases.prepare('ATTACH DATABASE ? AS systems').run(EDDATA_SYSTEMS_DB)
sqlLiteDatabases.prepare('ATTACH DATABASE ? AS locations').run(EDDATA_LOCATIONS_DB)
sqlLiteDatabases.prepare('ATTACH DATABASE ? AS stations').run(EDDATA_STATIONS_DB)
sqlLiteDatabases.prepare('ATTACH DATABASE ? AS trade').run(EDDATA_TRADE_DB)

// Apply per-schema cache & mmap budgets AFTER ATTACH (SQLite PRAGMAs do not inherit from :memory:)
for (const schema of Object.keys(databases)) {
  sqlLiteDatabases.pragma(`${schema}.cache_size = -16384`) // 16MB per schema per worker
  sqlLiteDatabases.pragma(`${schema}.mmap_size = 134217728`) // 128MB mmap
}

const MAX_STMT_CACHE = 150
const stmtCache = new Map()

function getPreparedStatement (sql) {
  let stmt = stmtCache.get(sql)
  if (stmt) {
    // Refresh LRU order
    stmtCache.delete(sql)
    stmtCache.set(sql, stmt)
    return stmt
  }
  stmt = sqlLiteDatabases.prepare(sql)
  if (stmtCache.size >= MAX_STMT_CACHE) {
    const oldestKey = stmtCache.keys().next().value
    stmtCache.delete(oldestKey)
  }
  stmtCache.set(sql, stmt)
  return stmt
}

module.exports = ({ sql, parameters }) => {
  return getPreparedStatement(sql).all(parameters)
}
