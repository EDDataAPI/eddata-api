const { Registry, Counter, Histogram, collectDefaultMetrics } = require('@prometheus-io/client')

const register = new Registry()
collectDefaultMetrics({
  register,
  prefix: 'eddata_api_'
})

const httpRequestsTotal = new Counter({
  name: 'eddata_api_http_requests_total',
  help: 'Total HTTP requests handled by EDData API',
  labelNames: ['method', 'route', 'status'],
  registers: [register]
})

const httpRequestDurationSeconds = new Histogram({
  name: 'eddata_api_http_request_duration_seconds',
  help: 'HTTP request latency in seconds',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [register]
})

const rateLimitedTotal = new Counter({
  name: 'eddata_api_rate_limited_total',
  help: 'Total requests rejected with HTTP 429',
  registers: [register]
})

const errorsTotal = new Counter({
  name: 'eddata_api_errors_total',
  help: 'Total unhandled API errors (HTTP 5xx)',
  registers: [register]
})

function isInternalMetricsRequest (ctx) {
  return !ctx.headers['x-forwarded-for']
}

function normalizeRoute (ctx) {
  if (ctx._matchedRoute) return String(ctx._matchedRoute)
  return 'unmatched'
}

module.exports = {
  register,
  httpRequestsTotal,
  httpRequestDurationSeconds,
  rateLimitedTotal,
  errorsTotal,
  isInternalMetricsRequest,
  normalizeRoute
}
