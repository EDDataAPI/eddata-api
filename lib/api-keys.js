const crypto = require('node:crypto')
const { EDDATA_API_KEYS } = require('./consts')

function parseApiKeys (raw = EDDATA_API_KEYS) {
  if (!raw || typeof raw !== 'string') return []
  const entries = []
  for (const part of raw.split(',')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const sepIdx = trimmed.indexOf(':')
    let app = 'partner'
    let secret = trimmed
    if (sepIdx > 0) {
      app = trimmed.slice(0, sepIdx).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'partner'
      secret = trimmed.slice(sepIdx + 1).trim()
    }
    if (secret.length >= 16) {
      entries.push({ app, secretBuf: Buffer.from(secret, 'utf8') })
    }
  }
  return entries
}

const configuredKeys = parseApiKeys()

function resolvePartnerKey (providedKey, keyList = configuredKeys) {
  if (typeof providedKey !== 'string' || providedKey.trim().length === 0) {
    return { valid: false, app: null }
  }
  const providedBuf = Buffer.from(providedKey.trim(), 'utf8')
  for (const entry of keyList) {
    if (entry.secretBuf.length !== providedBuf.length) continue
    if (crypto.timingSafeEqual(entry.secretBuf, providedBuf)) {
      return { valid: true, app: entry.app }
    }
  }
  return { valid: false, app: null }
}

module.exports = {
  parseApiKeys,
  resolvePartnerKey,
  hasConfiguredPartnerKeys: () => configuredKeys.length > 0
}
