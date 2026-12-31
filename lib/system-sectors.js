const crypto = require('crypto')
const { SYSTEM_GRID_SIZE, SYSTEM_SECTOR_HASH_LENGTH } = require('../lib/consts')

function getSystemSector (x, y, z) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return ''
  const systemXGrid = Math.floor(x / SYSTEM_GRID_SIZE)
  const systemYGrid = Math.floor(y / SYSTEM_GRID_SIZE)
  const systemZGrid = Math.floor(z / SYSTEM_GRID_SIZE)
  return crypto.createHash('shake256', { outputLength: SYSTEM_SECTOR_HASH_LENGTH })
    .update(`${systemXGrid}, ${systemYGrid}, ${systemZGrid}`)
    .digest('hex')
}

function getNearbySystemSectors (x, y, z, distance) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(distance) || distance < 0) {
    return []
  }

  const minXGridValue = Math.floor((x - distance) / SYSTEM_GRID_SIZE)
  const maxXGridValue = Math.floor((x + distance) / SYSTEM_GRID_SIZE)
  const xGridValues = _getAllNumbersBetween(minXGridValue, maxXGridValue)

  const minYGridValue = Math.floor((y - distance) / SYSTEM_GRID_SIZE)
  const maxYGridValue = Math.floor((y + distance) / SYSTEM_GRID_SIZE)
  const yGridValues = _getAllNumbersBetween(minYGridValue, maxYGridValue)

  const minZGridValue = Math.floor((z - distance) / SYSTEM_GRID_SIZE)
  const maxZGridValue = Math.floor((z + distance) / SYSTEM_GRID_SIZE)
  const zGridValues = _getAllNumbersBetween(minZGridValue, maxZGridValue)

  const nearbySectors = []
  for (const xVal of xGridValues) {
    for (const yVal of yGridValues) {
      for (const zVal of zGridValues) {
        nearbySectors.push(
          crypto.createHash('shake256', { outputLength: SYSTEM_SECTOR_HASH_LENGTH })
            .update(`${xVal}, ${yVal}, ${zVal}`)
            .digest('hex')
        )
      }
    }
  }

  return nearbySectors
}

function _getAllNumbersBetween (min, max) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) return []
  const numbers = []
  for (let n = min; n <= max; n++) {
    numbers.push(n)
  }
  return numbers
}

module.exports = {
  getSystemSector,
  getNearbySystemSectors
}
