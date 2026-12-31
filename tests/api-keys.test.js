const test = require('node:test')
const assert = require('node:assert/strict')
const { parseApiKeys, resolvePartnerKey } = require('../lib/api-keys')

test('parseApiKeys parses labeled partner keys and ignores short/invalid entries', () => {
  const keys = parseApiKeys('elitemining:edk_1234567890abcdef1234, bad:short, edmc:edk_fedcba0987654321abcd')
  assert.equal(keys.length, 2)
  assert.equal(keys[0].app, 'elitemining')
  assert.equal(keys[1].app, 'edmc')

  assert.deepEqual(resolvePartnerKey('edk_1234567890abcdef1234', keys), { valid: true, app: 'elitemining' })
  assert.deepEqual(resolvePartnerKey('edk_fedcba0987654321abcd', keys), { valid: true, app: 'edmc' })
  assert.deepEqual(resolvePartnerKey('wrong_key_1234567890', keys), { valid: false, app: null })
  assert.deepEqual(resolvePartnerKey('', keys), { valid: false, app: null })
})
