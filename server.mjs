// 轻量 Node 服务：静态托管页面 + 2GIS 采集 API（本地 JSON 存储，无数据库）
// 启动：npm start  然后浏览器打开 http://localhost:3020
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { readPlaces, readSettings, writeSettings, snapshotData, listHistory, restoreHistory } from './lib/store.mjs'
import { buildXlsx } from './lib/xlsx.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// 加载 .env（本地开发密钥）
try { process.loadEnvFile(path.join(__dirname, '.env')) } catch {}

const PORT = Number(process.env.PORT) || 3020

const TYPE_CN = { driving_school: '驾校', repair: '维修点', service: '品牌售后', other: '其他' }

let state = {
  running: false,
  startedAt: 0,
  finishedAt: 0,
  reason: '',
  current: '',
  jobs: [],
  log: [],
  stopped: false,
  child: null,
}

function resetJobs(queries) {
  return queries.map((q) => ({
    id: q.id,
    label: q.label || q.q,
    status: 'running',
    page: 0,
    pageTotal: 0,
    got: 0,
    expected: 0,
    count: 0,
    log: [],
  }))
}

function getCrawlState() {
  let weightTotal = 0
  let weightDone = 0
  for (const j of state.jobs) {
    const w = j.expected || 1
    weightTotal += w
    if (j.status === 'done') weightDone += w
    else weightDone += Math.min(j.got || 0, w)
  }
  const progress = weightTotal ? Math.min(100, Math.round((weightDone / weightTotal) * 100)) : 0
  const done = state.jobs.filter((j) => j.status === 'done').length
  return {
    running: state.running,
    startedAt: state.startedAt,
    finishedAt: state.finishedAt,
    reason: state.reason,
    current: state.current,
    total: state.jobs.length,
    done,
    progress,
    log: state.log.slice(-50),
    jobs: state.jobs.map((j) => ({
      id: j.id,
      label: j.label,
      status: j.status,
      page: j.page || 0,
      pageTotal: j.pageTotal || 0,
      got: j.got || 0,
      expected: j.expected || 0,
      count: j.count || 0,
      log: (j.log || []).slice(-8),
    })),
  }
}

function parseCrawlLine(line) {
  let m
  if ((m = line.match(/^### QUERY (\S+)\|(.*)/))) {
    state.current = m[1]
    const j = state.jobs.find((x) => x.id === m[1])
    if (j) j.status = 'running'
  } else if ((m = line.match(/^\[PAGE\] (\S+) (\d+) (\d+)/))) {
    const j = state.jobs.find((x) => x.id === m[1])
    if (j) {
      j.page = parseInt(m[2], 10)
      j.pageTotal = parseInt(m[3], 10)
    }
  } else if ((m = line.match(/^\[Q\] (\S+) (\d+) (\d+)/))) {
    const j = state.jobs.find((x) => x.id === m[1])
    if (j) {
      j.got = parseInt(m[2], 10)
      j.expected = parseInt(m[3], 10)
    }
  } else if ((m = line.match(/^### CAP (\S+) (\d+) (\d+)/))) {
    const j = state.jobs.find((x) => x.id === m[1])
    if (j) j.log.push(`免费 Key 单查询上限 50 条，已切片补全 ${m[2]}/${m[3]}`)
  } else if ((m = line.match(/^### QUERY_DONE (\S+) (\d+)/))) {
    const j = state.jobs.find((x) => x.id === m[1])
    if (j) {
      j.status = 'done'
      j.count = parseInt(m[2], 10)
    }
  } else if ((m = line.match(/^### QUERY_ERROR (\S+) (.*)/))) {
    const j = state.jobs.find((x) => x.id === m[1])
    if (j) {
      j.status = 'error'
      j.log.push(m[2])
    }
  } else if (line === '### NOKEY') {
    state.reason = 'nokey'
  } else if ((m = line.match(/^### DONE(?: (\d+))?/))) {
    state.reason = 'done'
  } else if ((m = line.match(/^### ERROR (.*)/))) {
    state.reason = 'error'
  }
  state.log.push(line)
  if (state.log.length > 200) state.log = state.log.slice(-200)
}

function startCrawl() {
  if (state.running) return getCrawlState()
  snapshotData() // 拉取前自动快照，可回滚
  const s = readSettings()
  const queries = (s.queries || []).filter((q) => q && String(q.q || '').trim())
  state = {
    running: true,
    startedAt: Date.now(),
    finishedAt: 0,
    reason: '',
    current: '',
    jobs: resetJobs(queries),
    log: [],
    stopped: false,
    child: null,
  }

  const child = spawn(process.execPath, [path.join(__dirname, 'crawlers', '2gis.mjs')], {
    cwd: __dirname,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  state.child = child

  const push = (d) => {
    for (const line of String(d).split(/\r?\n/)) {
      if (line.trim()) parseCrawlLine(line)
    }
  }
  child.stdout.on('data', push)
  child.stderr.on('data', push)

  child.on('exit', (code) => {
    state.running = false
    state.finishedAt = Date.now()
    state.child = null
    if (state.stopped) {
      for (const j of state.jobs) if (j.status === 'running') j.status = 'stopped'
    } else {
      if (!state.reason) state.reason = code === 0 ? 'done' : 'error'
      for (const j of state.jobs) if (j.status === 'running') j.status = code === 0 ? 'done' : 'error'
    }
  })

  child.on('error', () => {
    state.running = false
    state.finishedAt = Date.now()
    state.child = null
    if (!state.reason) state.reason = 'error'
  })

  return getCrawlState()
}

function stopCrawl() {
  state.stopped = true
  if (state.child) {
    try { state.child.kill() } catch {}
  }
  for (const j of state.jobs) if (j.status === 'running') j.status = 'stopped'
  state.running = false
  return getCrawlState()
}

// ── CSV 导出 ──
const CSV_HEADERS = ['名称', '城市', '地址', '电话', 'WhatsApp', '网站', '邮箱', '分类', '服务类型', '是否品牌授权', '评分', '评论数', '经度', '纬度', '来源查询', '2GIS链接', '采集时间']

function csvCell(v) {
  const s = v == null ? '' : String(v)
  if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"'
  return s
}

function placeRow(p) {
  return [
    p.name,
    p.city,
    p.address,
    (p.phones || []).join(' / ') || p.phone || '',
    (p.whatsapps || []).join(' / ') || p.whatsapp || '',
    (p.websites || []).join(' / ') || p.website || '',
    (p.emails || []).join(' / ') || p.email || '',
    (p.categories || []).join(' / '),
    TYPE_CN[p.type] || p.type || '',
    p.is_authorized ? '是' : '否',
    p.rating,
    p.review_count,
    p.lat,
    p.lon,
    p.query_label || '',
    p.gis_url || '',
    p.crawl_at || '',
  ]
}

function buildCsv() {
  const rows = readPlaces()
  const lines = [CSV_HEADERS.map(csvCell).join(',')]
  for (const p of rows) lines.push(placeRow(p).map(csvCell).join(','))
  return '\uFEFF' + lines.join('\r\n')
}

function buildExcel() {
  const places = readPlaces()
  const typeRows = (t) => places.filter((p) => p.type === t).map(placeRow)
  const otherRows = places.filter((p) => !['driving_school', 'repair', 'service'].includes(p.type)).map(placeRow)
  const sheets = [
    { name: '全部', rows: [CSV_HEADERS, ...places.map(placeRow)] },
    { name: '驾校', rows: [CSV_HEADERS, ...typeRows('driving_school')] },
    { name: '维修点', rows: [CSV_HEADERS, ...typeRows('repair')] },
    { name: '品牌售后', rows: [CSV_HEADERS, ...typeRows('service')] },
    { name: '其他', rows: [CSV_HEADERS, ...otherRows] },
  ]
  return buildXlsx(sheets)
}

// ── 静态/JSON 响应 ──
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}

function send(res, code, body, contentType) {
  res.writeHead(code, { 'Content-Type': contentType || 'application/octet-stream', 'Cache-Control': 'no-store' })
  res.end(body)
}

function sendJson(res, code, obj) {
  send(res, code, JSON.stringify(obj), 'application/json; charset=utf-8')
}

function serveStatic(res, pathname) {
  let decoded = pathname
  try { decoded = decodeURIComponent(pathname) } catch {}
  const safe = path.normalize(decoded).replace(/^(\.[/\\])+/, '')
  const filePath = path.join(__dirname, safe)
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    send(res, 404, 'Not Found', 'text/plain; charset=utf-8')
    return
  }
  const ext = path.extname(filePath).toLowerCase()
  send(res, 200, fs.readFileSync(filePath), MIME[ext] || 'application/octet-stream')
}

function readBody(req) {
  return new Promise((resolve) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => resolve(body))
  })
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost')
  const pathname = decodeURIComponent(u.pathname)

  if (pathname === '/api/places') {
    const rows = readPlaces()
    sendJson(res, 200, { code: 200, msg: 'ok', rows, count: rows.length })
    return
  }

  if (pathname === '/api/crawl' && req.method === 'POST') {
    if (state.running) {
      sendJson(res, 200, { code: 409, msg: '采集进行中，请稍候', ...getCrawlState() })
      return
    }
    await readBody(req)
    sendJson(res, 200, startCrawl())
    return
  }

  if (pathname === '/api/crawl-status') {
    sendJson(res, 200, getCrawlState())
    return
  }

  if (pathname === '/api/crawl-stop' && req.method === 'POST') {
    sendJson(res, 200, stopCrawl())
    return
  }

  if (pathname === '/api/settings' && req.method === 'GET') {
    sendJson(res, 200, { code: 200, msg: 'ok', ...readSettings() })
    return
  }

  if (pathname === '/api/settings' && req.method === 'POST') {
    const body = await readBody(req)
    try {
      const s = writeSettings(JSON.parse(body || '{}'))
      sendJson(res, 200, { code: 200, msg: 'ok', ...s })
    } catch (e) {
      sendJson(res, 500, { code: 500, msg: String(e && e.message ? e.message : e) })
    }
    return
  }

  if (pathname === '/api/history') {
    sendJson(res, 200, { code: 200, msg: 'ok', list: listHistory() })
    return
  }

  if (pathname === '/api/history-restore' && req.method === 'POST') {
    const body = await readBody(req)
    try {
      const file = JSON.parse(body || '{}').file || ''
      const restored = restoreHistory(file)
      sendJson(res, 200, { code: 200, msg: 'ok', restored })
    } catch (e) {
      sendJson(res, 500, { code: 500, msg: String(e && e.message ? e.message : e) })
    }
    return
  }

  if (pathname === '/api/export-csv') {
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="2gis-places.csv"',
      'Cache-Control': 'no-store',
    })
    res.end(buildCsv())
    return
  }

  if (pathname === '/api/export-excel') {
    res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="2gis-places.xlsx"',
      'Cache-Control': 'no-store',
    })
    res.end(buildExcel())
    return
  }

  if (pathname === '/' || pathname === '/index.html') {
    serveStatic(res, '/report.html')
    return
  }

  serveStatic(res, pathname)
})

server.listen(PORT, () => {
  console.log(`2GIS 商家查询服务已启动：http://localhost:${PORT}`)
})

