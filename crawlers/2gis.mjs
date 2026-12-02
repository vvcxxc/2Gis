/**
 * 2GIS Catalog Places API 采集（官方 API，非传统页面爬虫）
 * 接口：https://catalog.api.2gis.com/3.0/items
 * 结果写入 data/places.json（本地文件）
 *
 * 目标城市/国家由 lib/city.mjs 决定（本分支：哈萨克斯坦 · 阿斯塔纳）。
 *
 * 该 Key 实测限制：
 *  - region_id 按国家/城市走（阿斯塔纳 = 68）
 *  - page 只能 1~5、page_size 最大 10 → 单次查询最多 50 条
 *  - 超过 50 条时用「点位 + 半径」按坐标切片补全（去重合并）
 *  - 该 Key 不返回电话（contact_groups 被静默忽略，2.0 接口 403），字段已预留
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readSettings, clearQueryPlaces, appendQueryPlaces, readPlaces, writePlaces } from '../lib/store.mjs'
import { collectContactsFromGroups, extractContacts, setPhoneFormat } from '../lib/contacts.mjs'
import { writeExportFiles } from '../lib/export.mjs'
import { CITY } from '../lib/city.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const EXPORT_DIR = path.join(ROOT, 'export')

setPhoneFormat(CITY.dial, CITY.nsn, CITY.trunk)

const BASE = 'https://catalog.api.2gis.com/3.0/items'
const FIELDS = [
  'items.point',
  'items.address',
  'items.adm_div',
  'items.name',
  'items.address_name',
  'items.address_comment',
  'items.org',
  'items.reviews',
  'items.rubrics',
  'items.type',
  // 付费/开通权限后会自动带回电话；免费 Key 返回里没有这个键
  'items.contact_groups',
].join(',')

const UA = '2gis-places-tool/1.0'
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
const PAGE_SIZE_MAX = 10
const MAX_PAGE = 5
const PAGE_CAP = PAGE_SIZE_MAX * MAX_PAGE // 单次查询上限 50 条
const REQUEST_BUDGET = Number(process.env.CRAWL_MAX_REQUESTS) || 600
const ENRICH_BUDGET = Number(process.env.CRAWL_ENRICH_REQUESTS) || 400
const ENRICH_DELAY_MS = Number(process.env.CRAWL_ENRICH_DELAY_MS) || 300

// 采集范围：目标城市中心 + 半径（避免单查询 50 条上限截断）
const TARGET = { name: CITY.city_ru, lon: CITY.lon, lat: CITY.lat, radius: CITY.radius }

// 是否为目标城市（city_alias 有时缺失，退回城市名判断）
function isTargetCity(p) {
  if (!p) return false
  if (p.city_alias) return p.city_alias === CITY.alias
  return p.city === CITY.city_ru
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let requests = 0
let enrichRequests = 0

function pickNum(...vals) {
  for (const v of vals) {
    const n = typeof v === 'number' ? v : parseFloat(v)
    if (Number.isFinite(n)) return n
  }
  return null
}

function pickInt(...vals) {
  for (const v of vals) {
    const n = typeof v === 'number' ? v : parseInt(v, 10)
    if (Number.isFinite(n)) return n
  }
  return null
}

async function api(key, params) {
  if (requests >= REQUEST_BUDGET) throw new Error('BUDGET')
  requests++
  const url = new URL(BASE)
  url.searchParams.set('key', key)
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v))
  }
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) {
    let detail = ''
    try {
      const j = await res.json()
      detail = (j && j.meta && j.meta.error && j.meta.error.message) || ''
    } catch {}
    return { error: `HTTP ${res.status}${detail ? '：' + detail : ''}`, total: 0, items: [] }
  }
  const data = await res.json()
  const meta = data.meta || {}
  if (meta.code && meta.code !== 200) {
    const msg = (meta.error && meta.error.message) || ('API code ' + meta.code)
    return { error: msg, total: 0, items: [] }
  }
  const result = data.result || {}
  return { error: '', total: Number(result.total) || 0, items: result.items || [] }
}

// ── 字段解析 ──

function parseAdmDiv(adm) {
  const out = {}
  for (const a of adm || []) {
    if (!a || !a.name) continue
    if (a.type === 'country') out.country = a.name
    else if (a.type === 'region') out.region = a.name
    else if (a.type === 'city') {
      out.city = a.name
      if (a.city_alias) out.city_alias = a.city_alias
    } else if (a.type === 'district') out.district = a.name
  }
  return out
}

const TYPE_KEYS = [
  { type: 'driving_school', keys: ['автошкол', 'автокурс', 'driving'] },
  { type: 'repair', keys: ['автосервис', 'авторемонт', 'сто', 'шиномонтаж', 'ремонт', 'автомойк', 'диагностик', 'техобслуживан', 'автозапчаст'] },
  { type: 'service', keys: ['официальный', 'дилер', 'dealer', 'автосалон', 'сервисный центр'] },
]

function normalizeCategory(text, fallback) {
  const joined = String(text || '').toLowerCase()
  for (const m of TYPE_KEYS) {
    for (const k of m.keys) {
      if (joined.includes(k)) return m.type
    }
  }
  return fallback || 'other'
}

function buildAddress(it) {
  const base = String(it.address_name || '').trim()
  const comment = String(it.address_comment || '').trim()
  if (!base) return comment
  return comment ? `${base}（${comment}）` : base
}

function normalize(it, query) {
  const org = it.org || {}
  const reviews = it.reviews || {}
  const adm = parseAdmDiv(it.adm_div)
  const name = String(it.name || '').trim()

  // 分类：rubrics（如 "Автошколы"）+ 组织后缀（如 "центр обучения на автотренажёрах"）
  const cats = []
  for (const r of it.rubrics || []) {
    if (r && r.name && !cats.includes(r.name)) cats.push(r.name)
  }
  const ext = String(org.extension || '').trim()
  if (ext && !cats.includes(ext)) cats.push(ext)

  const city = adm.city || adm.region || adm.country || ''
  const lat = it.point && it.point.lat != null ? Number(it.point.lat) : null
  const lon = it.point && it.point.lon != null ? Number(it.point.lon) : null
  const orgId = org.id || it.id || null
  const alias = adm.city_alias || CITY.alias

  const rating = pickNum(reviews.general_rating, reviews.org_rating)
  const reviewCount = pickInt(reviews.general_review_count, reviews.org_review_count)
  const type = normalizeCategory([...cats, name].join(' '), query.type)

  const contacts = { phones: [], whatsapps: [], websites: [], emails: [], social: [] }
  collectContactsFromGroups(it.contact_groups, contacts)

  const firmId = it.id || orgId || null

  return {
    id: it.id || ('x-' + name + '|' + (it.address_name || '')),
    name,
    country: adm.country || CITY.country_ru,
    country_cn: CITY.country_cn,
    city,
    city_alias: adm.city_alias || '',
    district: adm.district || '',
    region: adm.region || '',
    address: buildAddress(it),
    full_address: adm.city ? `${adm.city}, ${buildAddress(it)}` : buildAddress(it),
    lat,
    lon,
    // 有权限的 Key 会返回 contact_groups；免费 Key 不返回，靠「官网门店页补全」兜底
    phones: contacts.phones,
    phone: contacts.phones[0] || '',
    whatsapps: contacts.whatsapps,
    whatsapp: contacts.whatsapps[0] || '',
    websites: contacts.websites,
    website: contacts.websites[0] || '',
    emails: contacts.emails,
    email: contacts.emails[0] || '',
    social: contacts.social,
    categories: cats,
    type,
    query_id: query.id,
    query_label: query.label || query.q,
    is_authorized: type === 'service' ? 1 : 0,
    rating,
    review_count: reviewCount,
    org_id: orgId,
    gis_url: firmId ? `https://${CITY.host}/${alias}/firm/${firmId}` : '',
    crawl_at: new Date().toISOString(),
  }
}

// ── 采集 ──

// 拉一个切片（最多 MAX_PAGE 页），命中结果按 id 去重后交给 emit
// 返回 { total: 该切片命中总数, fetched: 本切片新增（去重后）的条数 }
async function crawlSlice(ctx, filter, label) {
  const { q, settings, key, seen, emit, report } = ctx
  const pageSize = Math.min(PAGE_SIZE_MAX, Math.max(1, Number(settings.page_size) || PAGE_SIZE_MAX))
  let total = 0
  let fetched = 0

  for (let page = 1; page <= MAX_PAGE; page++) {
    let r
    try {
      r = await api(key, {
        q: q.q,
        region_id: settings.region_id,
        locale: settings.locale || CITY.locale,
        type: 'branch',
        fields: FIELDS,
        page,
        page_size: pageSize,
        ...filter,
      })
    } catch (e) {
      if (e && e.message === 'BUDGET') throw e
      console.log(`  ⏹ ${label}：${e && e.message ? e.message : e}`)
      break
    }
    if (r.error) {
      console.log(`  ⏹ ${label}：${r.error}`)
      break
    }
    if (page === 1) total = r.total
    if (!r.items.length) break

    const fresh = []
    for (const it of r.items) {
      const p = normalize(it, q)
      if (!p.id || seen.has(p.id)) continue
      // 只保留目标城市
      if (!isTargetCity(p)) continue
      seen.add(p.id)
      fresh.push(p)
      console.log(`✓ ${p.name} · ${p.city}${p.district ? '/' + p.district : ''} · ${p.categories.join('/') || '—'} · ★${p.rating == null ? '—' : p.rating}`)
    }
    if (fresh.length) { fetched += fresh.length; emit(fresh) }
    else report()

    if (r.items.length < pageSize) break
    if (page * pageSize >= total) break
    await sleep(200)
  }
  return { total, fetched }
}

// 切成 4 个象限（用于城市内仍超过 50 条的情况）
function splitCell(c) {
  const dLat = (c.radius / 111000) * 0.5
  const dLon = (c.radius / (111000 * Math.cos((c.lat * Math.PI) / 180))) * 0.5
  const r = Math.max(3000, Math.round(c.radius * 0.62))
  const out = []
  for (const sy of [-1, 1]) {
    for (const sx of [-1, 1]) {
      out.push({
        name: `${c.name} 象限${sx > 0 ? '东' : '西'}${sy > 0 ? '北' : '南'}`,
        lat: c.lat + sy * dLat,
        lon: c.lon + sx * dLon,
        radius: r,
      })
    }
  }
  return out
}

// 递归切片：某块命中数 > 单查询上限（page_size × 5）就四分继续抓，直到拿全或到深度上限
const MAX_DEPTH = Number(process.env.CRAWL_MAX_DEPTH || 3)

async function crawlArea(ctx, cell, label, depth = 0) {
  if (requests >= REQUEST_BUDGET) return { total: 0, fetched: 0 }
  const cap = Math.min(PAGE_SIZE_MAX, Math.max(1, Number(ctx.settings.page_size) || PAGE_SIZE_MAX)) * MAX_PAGE
  const r = await crawlSlice(ctx, { point: `${cell.lon},${cell.lat}`, radius: cell.radius }, `${label} @${cell.name}`)
  if (r.total <= cap) return r
  if (depth >= MAX_DEPTH) {
    console.log(`### CAP_SLICE ${label} ${cell.name} ${r.fetched}/${r.total}`)
    return r
  }
  const acc = { total: r.total, fetched: r.fetched }
  for (const sub of splitCell(cell)) {
    if (requests >= REQUEST_BUDGET) break
    const s = await crawlArea(ctx, sub, label, depth + 1)
    acc.fetched += s.fetched
  }
  return acc
}

function pruneToTarget() {
  const all = readPlaces()
  const keep = all.filter(isTargetCity)
  if (keep.length !== all.length) writePlaces(keep)
  return keep.length
}

/** 把一次抓到的联系方式写回同一门店的所有行（同一门店会在多个查询词下重复出现） */
function applyContacts(rows, c) {
  for (const p of rows) {
    if (c.phones && c.phones.length) { p.phones = c.phones.slice(); p.phone = c.phones[0] }
    if (c.whatsapps && c.whatsapps.length) { p.whatsapps = c.whatsapps.slice(); p.whatsapp = c.whatsapps[0] }
    if (c.websites && c.websites.length) { p.websites = c.websites.slice(); p.website = c.websites[0] }
    if (c.emails && c.emails.length) { p.emails = c.emails.slice(); p.email = c.emails[0] }
    if (c.social && c.social.length) p.social = c.social.slice()
  }
}

/** 待补全的门店按 id 归并：id → [同店的多行]，抓一次补全部 */
function groupPendingById(places) {
  const groups = new Map()
  for (const p of places) {
    if ((p.phones && p.phones.length) || (p.whatsapps && p.whatsapps.length)) continue
    const rows = groups.get(p.id) || []
    rows.push(p)
    groups.set(p.id, rows)
  }
  return groups
}

async function fetchFirmPage(branchId, alias) {
  if (enrichRequests >= ENRICH_BUDGET) throw new Error('ENRICH_BUDGET')
  enrichRequests++
  const url = `https://${CITY.host}/${alias || CITY.alias}/firm/${branchId}`
  const res = await fetch(url, {
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8',
    },
  })
  if (!res.ok) {
    const status = res.status
    if (status === 403 || status === 429) {
      const body = await res.text().catch(() => '')
      if (/servicepipe|js-challenge|captcha|robot|challenge/i.test(body)) {
        throw new Error('HTTP ' + status + ` (${CITY.host} 启用了 JS 人机验证，纯 fetch 无法通过，请用 CRAWL_ENRICH_BROWSER=1)`)
      }
    }
    throw new Error('HTTP ' + status + (status === 404 ? ' (门店已下架或 id 有误)' : ''))
  }
  return res.text()
}

async function enrichContacts() {
  const places = readPlaces().filter(isTargetCity)
  const groups = groupPendingById(places)
  if (!groups.size) {
    console.log('### ENRICH_NONE')
    return
  }
  console.log(`### ENRICH ${groups.size}`)
  let done = 0
  let fail = 0
  let consecFails = 0
  for (const [id, rows] of groups) {
    if (enrichRequests >= ENRICH_BUDGET) {
      console.log(`  ⏹ 补全请求数已达 ${ENRICH_BUDGET}，停止补全`)
      break
    }
    if (consecFails >= 5) {
      console.log('  ⏹ 连续 5 次失败，停止补全。若为 JS 人机验证，请换有 contact_groups 权限的 2GIS Key（免费 Demo Key 无联系方式）')
      break
    }
    const p = rows[0]
    await sleep(ENRICH_DELAY_MS)
    try {
      const html = await fetchFirmPage(id, p.city_alias || CITY.alias)
      const c = extractContacts(html)
      const gotPhone = c.phones.length > 0
      const gotWa = c.whatsapps.length > 0
      applyContacts(rows, c)
      if (gotPhone || gotWa) { done++; consecFails = 0 }
      else { fail++; consecFails++ }
      console.log(`✓ ${p.name} · 电话:${c.phones.join('|') || '—'} · WhatsApp:${c.whatsapps.join('|') || '—'}`)
    } catch (e) {
      fail++
      consecFails++
      console.log(`  ⏹ ${p.name}：${e && e.message ? e.message : e}`)
    }
    if ((done + fail) % 20 === 0) writePlaces(places)
  }
  writePlaces(places)
  console.log(`### ENRICH_DONE ${done} ${fail}`)
  if (!done && fail) {
    console.log(`### ENRICH_HINT 联系方式补全失败：${CITY.host} 门店页有 JS 人机验证，纯 fetch 拿不到；加 CRAWL_ENRICH_BROWSER=1 用有头浏览器补，或升级为有 contact_groups 权限的 2GIS Key`)
  }
}

function exportProgress(places) {
  return writeExportFiles(
    EXPORT_DIR,
    places,
    `${CITY.city_cn}-驾校、维修点、售后`,
  )
}

async function enrichContactsBrowserMode() {
  let mod
  try {
    mod = await import('../lib/browser-enrich.mjs')
  } catch (e) {
    console.log('### ENRICH_HINT 浏览器补全需要 playwright-core：npm install playwright-core')
    return
  }
  const places = readPlaces().filter(isTargetCity)
  const groups = groupPendingById(places)
  if (!groups.size) {
    console.log('### ENRICH_NONE')
    return
  }
  // 同一门店只开一次页面，抓到后回填到所有相关行
  const reps = [...groups.values()].map((rows) => rows[0])
  const { done, fail } = await mod.enrichContactsBrowser(reps, {
    log: (m) => console.log(m),
    save: () => writePlaces(places),
    onUpdate: (rep, contacts) => {
      const rows = groups.get(rep.id) || [rep]
      applyContacts(rows, {
        phones: contacts.phones || [],
        whatsapps: contacts.whatsapps || [],
        websites: contacts.websites || [],
        emails: contacts.emails || [],
        social: contacts.social || [],
      })
    },
    export: () => exportProgress(places),
  })
  for (const rows of groups.values()) {
    const rep = rows[0]
    if (!(rep.phones && rep.phones.length) && !(rep.whatsapps && rep.whatsapps.length)) continue
    applyContacts(rows, {
      phones: rep.phones || [],
      whatsapps: rep.whatsapps || [],
      websites: rep.websites || [],
      emails: rep.emails || [],
      social: rep.social || [],
    })
  }
  writePlaces(places)
  console.log(`### ENRICH_DONE ${done} ${fail}`)
}

async function main() {
  const s = readSettings()

  // 只补全联系方式（不重新采集）：CRAWL_ENRICH_ONLY=1
  if (process.env.CRAWL_ENRICH_ONLY === '1') {
    if (process.env.CRAWL_ENRICH_BROWSER === '1') await enrichContactsBrowserMode()
    else await enrichContacts()
    console.log('### DONE 0')
    return
  }

  const key = String(s.api_key || '').trim()
  if (!key) {
    console.log('### NOKEY')
    return
  }
  const queries = (s.queries || []).filter((q) => q && String(q.q || '').trim())
  if (!queries.length) {
    console.log('### ERROR 没有配置任何搜索词')
    return
  }

  // 只保留目标城市的数据（切国家分支时清掉别的城市）
  const kept = pruneToTarget()
  console.log(`### TARGET_ONLY ${CITY.alias} ${kept}`)

  console.log(`### QUERIES ${queries.length}`)
  console.log(`### TARGET ${CITY.country_cn} · ${CITY.city_cn} (region_id=${s.region_id}, ${CITY.host}/${CITY.alias})`)
  let grandTotal = 0

  for (const q of queries) {
    const qq = String(q.q).trim()
    const label = q.label || qq
    console.log(`### QUERY ${q.id}|${label}`)
    clearQueryPlaces(q.id)

    const seen = new Set()
    let got = 0
    let expected = 0
    const report = () => console.log(`[Q] ${q.id} ${got} ${expected}`)
    const emit = (arr) => {
      got += appendQueryPlaces(q.id, arr)
      report()
    }
    const ctx = { q: { ...q, q: qq }, settings: { ...s, page_size: Math.min(PAGE_SIZE_MAX, s.page_size) }, key, seen, emit, report }

    try {
      // 目标城市中心先拉一轮；超出单查询上限时自动四分递归补全
      const res = await crawlArea(ctx, TARGET, label)
      expected = res.total
      report()
      if (got < expected) console.log(`### CAP ${q.id} ${got} ${expected}`)
      console.log(`### QUERY_DONE ${q.id} ${got}`)
      grandTotal += got
    } catch (e) {
      if (e && e.message === 'BUDGET') {
        console.log(`### CAP ${q.id} ${got} ${expected || got}`)
        console.log(`### QUERY_DONE ${q.id} ${got}`)
        grandTotal += got
        console.log(`### ERROR 本次请求数已达上限 ${REQUEST_BUDGET}，已保留已采集数据`)
        break
      }
      console.log(`### QUERY_ERROR ${q.id} ${e && e.message ? e.message : e}`)
    }
  }

  // 联系方式补全：免费 Key 无联系方式权限时兜底
  //   默认用 fetch 抓门店页（2GIS 目前已全面挑战，实际必须开 CRAWL_ENRICH_BROWSER=1 走有头浏览器）
  //   CRAWL_ENRICH=0 可整段跳过（只采数据）
  const doEnrich = process.env.CRAWL_ENRICH === '0' ? false : s.enrich !== false
  if (doEnrich) {
    if (process.env.CRAWL_ENRICH_BROWSER === '1') {
      await enrichContactsBrowserMode()
    } else {
      await enrichContacts()
    }
  }

  console.log(`### DONE ${grandTotal}`)
}

main().catch((e) => {
  console.log('### ERROR ' + (e && e.message ? e.message : e))
  process.exit(1)
})
