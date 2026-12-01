// 本地 JSON 存储：2GIS 商家名录（places.json）+ 采集设置（settings.json）
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CITY } from './city.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = path.resolve(__dirname, '..', 'data')
const PLACES_FILE = path.join(DATA_DIR, 'places.json')
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json')
const HISTORY_DIR = path.join(DATA_DIR, 'history')

// 加载 .env（本地开发密钥；生产由 docker/env 注入）
try { process.loadEnvFile(path.join(DATA_DIR, '..', '.env')) } catch {}

// 默认搜索词（俄语，各国通用）；可在页面「设置」里增删改
const DEFAULT_QUERIES = [
  { id: 'dealer', label: '经销商 (автосалон)', q: 'автосалон', type: 'service' },
  { id: 'official_dealer', label: '官方经销商 (официальный дилер)', q: 'официальный дилер', type: 'service' },
  { id: 'service', label: '品牌售后 (официальный сервис)', q: 'официальный сервис', type: 'service' },
  { id: 'repair', label: '维修点 (автосервис)', q: 'автосервис', type: 'repair' },
  { id: 'sto', label: '维修厂 (СТО)', q: 'СТО', type: 'repair' },
  { id: 'driving_school', label: '驾校 (автошкола)', q: 'автошкола', type: 'driving_school' },
  { id: 'brand_gac', label: '广汽 GAC', q: 'GAC', type: 'service' },
  { id: 'brand_honda', label: '广本 Honda', q: 'Honda', type: 'service' },
  { id: 'brand_guangwu', label: '广物 Guangwu', q: 'Guangwu', type: 'service' },
]

function ensureDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true })
}

export function readJson(file) {
  if (!fs.existsSync(file)) return []
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return []
  }
}

export function writeJson(file, data) {
  ensureDir()
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8')
}

// ── 商家名录 ──
export function readPlaces() {
  return readJson(PLACES_FILE)
}

export function writePlaces(list) {
  writeJson(PLACES_FILE, list)
  return list
}

// 清空某查询旧数据（拉取开始时调用，实现「全量覆盖」的起点）
export function clearQueryPlaces(queryId) {
  const list = readPlaces().filter((p) => p.query_id !== queryId)
  writeJson(PLACES_FILE, list)
  return list.length
}

// 增量追加（按 id 去重；每拉完一页调用一次，中断也不丢已抓数据）
export function appendQueryPlaces(queryId, newPlaces) {
  const all = readPlaces()
  const others = all.filter((p) => p.query_id !== queryId)
  const mine = all.filter((p) => p.query_id === queryId)
  const seen = new Set(mine.map((p) => p.id).filter(Boolean))
  const add = []
  for (const p of newPlaces) {
    if (!p.id || seen.has(p.id)) continue
    seen.add(p.id)
    add.push({ ...p, query_id: queryId })
  }
  if (add.length) writeJson(PLACES_FILE, [...others, ...mine, ...add])
  return add.length
}

// ── 设置 ──
export function readSettings() {
  const d = readJson(SETTINGS_FILE)
  const obj = d && typeof d === 'object' && !Array.isArray(d) ? d : {}
  const queries = Array.isArray(obj.queries) && obj.queries.length ? obj.queries : DEFAULT_QUERIES
  return {
    api_key: String(obj.api_key || process.env['2GIS_API_KEY'] || '').trim(),
    // region_id / locale 属于「国家分支」配置，统一以 lib/city.mjs 为准（避免 .env 里残留别国值把数据搞乱）
    region_id: obj.region_id != null && obj.region_id !== '' ? obj.region_id : CITY.region_id,
    locale: obj.locale || CITY.locale,
    page_size: Math.min(10, Math.max(1, Number(obj.page_size) || 10)),
    slice: obj.slice !== false,
    enrich: obj.enrich !== false,
    queries,
  }
}

export function writeSettings(settings) {
  const s = {
    api_key: String((settings && settings.api_key) || '').trim(),
    region_id: settings && settings.region_id != null && settings.region_id !== '' ? settings.region_id : CITY.region_id,
    locale: (settings && settings.locale) || CITY.locale,
    page_size: Math.min(10, Math.max(1, Number(settings && settings.page_size) || 10)),
    slice: !(settings && settings.slice === false),
    enrich: !(settings && settings.enrich === false),
    queries: Array.isArray(settings && settings.queries) && settings.queries.length
      ? settings.queries
      : DEFAULT_QUERIES,
  }
  writeJson(SETTINGS_FILE, s)
  return s
}

// ── 快照：拉取前自动备份 places.json 到 data/history/，防误覆盖、可回滚 ──
const HISTORY_KEEP = 20

function formatTs(d) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function parseHistoryName(file) {
  const m = /^places\.(\d{8}-\d{6})\.json$/.exec(file)
  return m ? { ts: m[1] } : null
}

function pruneHistory() {
  let files
  try { files = fs.readdirSync(HISTORY_DIR) } catch { return }
  const list = []
  for (const f of files) {
    const p = parseHistoryName(f)
    if (p) list.push(p.ts)
  }
  for (const ts of list.sort().reverse().slice(HISTORY_KEEP)) {
    try { fs.unlinkSync(path.join(HISTORY_DIR, `places.${ts}.json`)) } catch {}
  }
}

export function snapshotData() {
  ensureDir()
  fs.mkdirSync(HISTORY_DIR, { recursive: true })
  if (!fs.existsSync(PLACES_FILE)) return []
  const ts = formatTs(new Date())
  fs.copyFileSync(PLACES_FILE, path.join(HISTORY_DIR, `places.${ts}.json`))
  pruneHistory()
  return [`places.${ts}.json`]
}

export function listHistory() {
  let files
  try { files = fs.readdirSync(HISTORY_DIR) } catch { return [] }
  const out = []
  for (const f of files) {
    const p = parseHistoryName(f)
    if (!p) continue
    let size = 0, mtime = ''
    try { const st = fs.statSync(path.join(HISTORY_DIR, f)); size = st.size; mtime = st.mtime.toISOString() } catch {}
    out.push({ file: f, base: 'places', ts: p.ts, size, mtime })
  }
  out.sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0))
  return out
}

export function restoreHistory(file) {
  const p = parseHistoryName(file)
  if (!p) throw new Error('非法快照文件名')
  const src = path.join(HISTORY_DIR, file)
  if (!fs.existsSync(src)) throw new Error('快照不存在')
  snapshotData() // 恢复前先把当前数据再快照一份，避免覆盖掉未备份的改动
  fs.copyFileSync(src, PLACES_FILE)
  return 'places.json'
}
