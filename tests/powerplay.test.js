const test = require('node:test')
const assert = require('node:assert/strict')
const { safeParseProhibited } = require('../lib/utils/safe-json')
const { getOpenApiJson } = require('../lib/openapi')

test('safeParseProhibited parses JSON arrays and handles null/invalid gracefully', () => {
  assert.deepEqual(safeParseProhibited('["Aisling Duval","Jerome Archer"]'), ['Aisling Duval', 'Jerome Archer'])
  assert.deepEqual(safeParseProhibited(['Sol']), ['Sol'])
  assert.equal(safeParseProhibited(null), null)
  assert.equal(safeParseProhibited(''), null)
  assert.equal(safeParseProhibited('not-json'), null)
})

test('OpenAPI 3.1.0 spec documents powerplayUpdatedAt and powers array', () => {
  const spec = getOpenApiJson()
  assert.equal(spec.openapi, '3.1.0')
  assert.equal(spec.components.schemas.System.properties.powers.type, 'array')
  assert.equal(spec.components.schemas.System.properties.powerplayUpdatedAt.format, 'date-time')
  assert.equal(spec.components.schemas.CommodityOrder.properties.powers.type, 'array')
  assert.equal(spec.components.schemas.CommodityOrder.properties.powerplayUpdatedAt.format, 'date-time')
})
