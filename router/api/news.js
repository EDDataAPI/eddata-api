const fsPromises = require('fs/promises')
const logger = require('../../lib/logger')
const { EDDATA_GALNET_NEWS_CACHE, EDDATA_MARKET_TICKER_CACHE } = require('../../lib/consts')

module.exports = (router) => {
  // Galnet news handler with async file I/O
  const galnetNewsHandler = async (ctx) => {
    try {
      const fileContent = await fsPromises.readFile(EDDATA_GALNET_NEWS_CACHE, 'utf8')
      if (!fileContent || fileContent.trim() === '') {
        ctx.status = 200
        ctx.body = []
        return
      }

      const parsedData = JSON.parse(fileContent)
      ctx.status = 200
      if (Array.isArray(parsedData)) {
        ctx.body = parsedData
      } else if (parsedData.articles && Array.isArray(parsedData.articles)) {
        ctx.body = parsedData.articles
      } else {
        ctx.body = []
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        logger.error({ err: error }, 'Error reading GalNet news cache')
      }
      ctx.status = 200
      ctx.body = []
    }
  }

  // Commodity ticker handler with async file I/O
  const commodityTickerHandler = async (ctx) => {
    try {
      const fileContent = await fsPromises.readFile(EDDATA_MARKET_TICKER_CACHE, 'utf8')
      if (!fileContent || fileContent.trim() === '') {
        ctx.status = 200
        ctx.body = {
          hotTrades: [],
          highValue: [],
          mostActive: [],
          timestamp: new Date().toISOString(),
          status: 'unavailable',
          message: 'Commodity ticker data not available'
        }
        return
      }

      const parsedData = JSON.parse(fileContent)
      ctx.status = 200
      ctx.body = {
        hotTrades: parsedData.hotTrades || [],
        highValue: parsedData.highValue || [],
        mostActive: parsedData.mostActive || [],
        timestamp: parsedData.timestamp || new Date().toISOString()
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        logger.error({ err: error }, 'Error reading commodity ticker cache')
      }
      ctx.status = 200
      ctx.body = {
        hotTrades: [],
        highValue: [],
        mostActive: [],
        timestamp: new Date().toISOString(),
        status: error.code === 'ENOENT' ? 'unavailable' : 'error',
        message: error.code === 'ENOENT' ? 'Commodity ticker data not available' : 'Failed to read commodity ticker data'
      }
    }
  }

  // Galnet news endpoints (with and without /api prefix)
  router.get('/api/v2/news/galnet', galnetNewsHandler)
  router.get('/v2/news/galnet', galnetNewsHandler)

  // Commodity ticker endpoints (with and without /api prefix)
  router.get('/api/v2/news/commodities', commodityTickerHandler)
  router.get('/v2/news/commodities', commodityTickerHandler)
}
