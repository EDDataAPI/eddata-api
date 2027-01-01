const test = require('node:test')
const assert = require('node:assert/strict')
const EDSM = require('../lib/edsm')

test('EDSM maps upstream 502 to HTTP 502 Bad Gateway', async (t) => {
  const originalFetch = global.fetch
  t.after(() => { global.fetch = originalFetch })

  global.fetch = async () => ({ ok: false, status: 502 })

  await assert.rejects(
    () => EDSM.getSystemBodies('4756441436906'),
    (err) => {
      assert.equal(err.status, 502)
      assert.equal(err.expose, true)
      assert.equal(err.upstream, 'edsm')
      assert.equal(err.upstreamStatus, 502)
      return true
    }
  )
})

test('EDSM maps upstream 503 and 429 to HTTP 503 Service Unavailable', async (t) => {
  const originalFetch = global.fetch
  t.after(() => { global.fetch = originalFetch })

  for (const upstreamCode of [503, 429]) {
    global.fetch = async () => ({ ok: false, status: upstreamCode })
    await assert.rejects(
      () => EDSM.getSystemStatus('4756441436906'),
      (err) => {
        assert.equal(err.status, 503)
        assert.equal(err.expose, true)
        assert.equal(err.upstream, 'edsm')
        assert.equal(err.upstreamStatus, upstreamCode)
        return true
      }
    )
  }
})

test('EDSM maps fetch timeout to HTTP 504 Gateway Timeout', async (t) => {
  const originalFetch = global.fetch
  t.after(() => { global.fetch = originalFetch })

  global.fetch = async () => {
    const err = new Error('The operation was aborted due to timeout')
    err.name = 'TimeoutError'
    throw err
  }

  await assert.rejects(
    () => EDSM.getSystemStatus('4756441436906'),
    (err) => {
      assert.equal(err.status, 504)
      assert.equal(err.expose, true)
      assert.equal(err.upstream, 'edsm')
      return true
    }
  )
})
