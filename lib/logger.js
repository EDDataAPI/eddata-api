const pino = require('pino')

const logger = pino({
  name: 'eddata-api',
  level: process.env.LOG_LEVEL || 'info',
  timestamp: pino.stdTimeFunctions.isoTime
})

module.exports = logger
