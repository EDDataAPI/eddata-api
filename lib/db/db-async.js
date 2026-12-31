const path = require('path')
const os = require('os')
const Piscina = require('piscina')
const { EDDATA_DB_WORKERS } = require('../consts')

const maxThreads = Math.max(1, Math.min(EDDATA_DB_WORKERS, os.cpus().length, 4))

const pool = new Piscina({
  filename: path.resolve(__dirname, 'db-async-worker.js'),
  minThreads: 1,
  maxThreads,
  maxQueue: 64,
  idleTimeout: 60000
})

const dbAsync = {
  all: (sql, parameters = {}) => pool.run({ sql, parameters }),
  get: async (sql, parameters = {}) => {
    const rows = await pool.run({ sql, parameters })
    return rows?.[0] ?? null
  },
  destroy: () => pool.destroy()
}

module.exports = dbAsync
