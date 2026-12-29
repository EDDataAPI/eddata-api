function safeParseProhibited (rawValue) {
  if (!rawValue) return null
  if (Array.isArray(rawValue)) return rawValue
  try {
    const parsed = JSON.parse(rawValue)
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

function parsePositiveInt (value, fallback) {
  const parsed = parseInt(value, 10)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback
}

module.exports = {
  safeParseProhibited,
  parsePositiveInt
}
