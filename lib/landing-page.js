function escapeHtml (str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function formatNum (val) {
  const n = Number(val)
  return Number.isFinite(n) ? n.toLocaleString('en-US') : '—'
}

const SAMPLE_ENDPOINTS = [
  { path: '/v2/version', desc: 'API version JSON' },
  { path: '/v2/stats', desc: 'Live galaxy & trade statistics' },
  { path: '/v2/system/name/Sol', desc: 'Star system + Powerplay + powerplayUpdatedAt' },
  { path: '/v2/mining/hotspots?systemName=Sol&commodity=platinum', desc: 'Nearest Platinum mining hotspots + best sell' },
  { path: '/v2/trade/loops?systemName=Sol&maxDistance=150', desc: 'Highest-profit A↔B trade loops' },
  { path: '/v2/shipyard/ships', desc: 'Tracked ships & availability counts' },
  { path: '/openapi.json', desc: 'OpenAPI 3.1.0 specification (JSON)' },
  { path: '/openapi.yaml', desc: 'OpenAPI 3.1.0 specification (YAML)' }
]

function renderApiLandingHtml ({ version, stats }) {
  const updated = stats?.timestamp
    ? escapeHtml(new Date(stats.timestamp).toISOString().replace('T', ' ').slice(0, 19) + ' UTC')
    : 'Live'

  const rows = SAMPLE_ENDPOINTS.map(ep =>
    `<tr><td><a href="${escapeHtml(ep.path)}"><code>GET ${escapeHtml(ep.path)}</code></a></td><td>${escapeHtml(ep.desc)}</td></tr>`
  ).join('')

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>EDData API v${escapeHtml(version)} — Elite Dangerous REST API</title>
  <style>
    :root {
      --bg: #08090c;
      --panel: #10131a;
      --border: #2b2118;
      --accent: #ff7100;
      --accent-soft: rgba(255, 113, 0, 0.14);
      --cyan: #00d0ff;
      --ok: #22c55e;
      --text: #e6e9ef;
      --muted: #8b95a5;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
      background: radial-gradient(circle at top right, rgba(255,113,0,0.08), transparent 45%), var(--bg);
      color: var(--text);
      min-height: 100vh;
      padding: 2rem 1.25rem 3rem;
    }
    .wrap { max-width: 1040px; margin: 0 auto; }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 1rem;
      padding-bottom: 1.25rem;
      border-bottom: 2px solid var(--accent);
      margin-bottom: 1.75rem;
    }
    .title h1 {
      margin: 0;
      font-size: 1.65rem;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--accent);
    }
    .title p { margin: 0.35rem 0 0; color: var(--muted); font-size: 0.92rem; }
    .badge {
      display: inline-block;
      padding: 0.45rem 0.9rem;
      border-radius: 999px;
      font-size: 0.82rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      background: rgba(34,197,94,0.14);
      color: var(--ok);
      border: 1px solid rgba(34,197,94,0.4);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 0.9rem;
      margin-bottom: 1.75rem;
    }
    .card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-left: 3px solid var(--accent);
      border-radius: 6px;
      padding: 0.95rem 1.1rem;
    }
    .label { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); }
    .value { font-size: 1.5rem; font-weight: 700; margin-top: 0.25rem; font-variant-numeric: tabular-nums; }
    .sub { font-size: 0.8rem; color: var(--muted); margin-top: 0.2rem; }
    .section-title {
      font-size: 0.82rem;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--accent);
      margin: 1.5rem 0 0.75rem;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 6px;
      overflow: hidden;
    }
    th, td { padding: 0.65rem 0.9rem; text-align: left; border-bottom: 1px solid #1b202b; font-size: 0.88rem; }
    th { color: var(--muted); text-transform: uppercase; font-size: 0.74rem; letter-spacing: 0.08em; }
    td a { color: var(--cyan); text-decoration: none; }
    td a:hover { text-decoration: underline; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.84rem; }
    .links { display: flex; flex-wrap: wrap; gap: 0.6rem; margin-top: 1.5rem; }
    .btn {
      text-decoration: none;
      color: var(--text);
      background: var(--accent-soft);
      border: 1px solid rgba(255,113,0,0.45);
      padding: 0.5rem 0.95rem;
      border-radius: 5px;
      font-size: 0.86rem;
      font-weight: 600;
    }
    .btn:hover { background: rgba(255,113,0,0.28); }
    .footer {
      margin-top: 2rem;
      padding-top: 1rem;
      border-top: 1px solid var(--border);
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.5rem;
      color: var(--muted);
      font-size: 0.8rem;
    }
    .footer a { color: var(--cyan); text-decoration: none; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="header">
      <div class="title">
        <h1>EDData API v${escapeHtml(version)}</h1>
        <p>Open REST API v2 for Elite Dangerous • Live EDDN Telemetry • Rate Limit: 180 req/min</p>
      </div>
      <div><span class="badge">● API OPERATIONAL</span></div>
    </div>

    <div class="grid">
      <div class="card">
        <div class="label">Star Systems</div>
        <div class="value">${formatNum(stats?.systems)}</div>
        <div class="sub">Updated: ${updated}</div>
      </div>
      <div class="card">
        <div class="label">Stations &amp; Carriers</div>
        <div class="value">${formatNum(stats?.stations?.stations)}</div>
        <div class="sub">Fleet Carriers: ${formatNum(stats?.stations?.carriers)}</div>
      </div>
      <div class="card">
        <div class="label">Active Markets</div>
        <div class="value">${formatNum(stats?.trade?.markets)}</div>
        <div class="sub">Commodities: ${formatNum(stats?.trade?.uniqueCommodities)}</div>
      </div>
      <div class="card">
        <div class="label">Trade Orders</div>
        <div class="value">${formatNum(stats?.trade?.orders)}</div>
        <div class="sub">24h updates: ${formatNum(stats?.trade?.updatedInLast24Hours)}</div>
      </div>
    </div>

    <div class="section-title">Quick-Test Live Endpoints</div>
    <table>
      <thead>
        <tr><th>Endpoint</th><th>Description</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <div class="links">
      <a class="btn" href="https://eddata.app/api-docs" target="_blank" rel="noreferrer">Interactive API Docs</a>
      <a class="btn" href="/openapi.json">OpenAPI JSON</a>
      <a class="btn" href="/openapi.yaml">OpenAPI YAML</a>
      <a class="btn" href="https://eddata.app" target="_blank" rel="noreferrer">EDData.app</a>
      <a class="btn" href="https://downloads.eddata.app/downloads.json" target="_blank" rel="noreferrer">DB Dumps (R2)</a>
      <a class="btn" href="https://metrics.eddata.app" target="_blank" rel="noreferrer">Live Metrics</a>
      <a class="btn" href="/?format=text">Plain Text</a>
    </div>

    <div class="footer">
      <span>EDDataAPI • Open-Source AGPL-3.0 • No API key required</span>
      <span><a href="https://github.com/EDDataAPI/eddata-api" target="_blank" rel="noreferrer">GitHub Repository</a></span>
    </div>
  </div>
</body>
</html>`
}

module.exports = { renderApiLandingHtml }
