/**
 * 2GIS Catalog Places API 采集（官方 API，非传统页面爬虫）
 * 接口：https://catalog.api.2gis.com/3.0/items
 * 结果写入 data/places.json（本地文件）
 *
 * 该 Key 实测限制：
 *  - region_id = 112 是「Кыргызстан 全国」，城市/区县从 items.adm_div 里取
 *  - page 只能 1~5、page_size 最大 10 → 单次查询最多 50 条
 *  - 超过 50 条时用「点位 + 半径」按城市/象限切片补全（去重合并）
 *  - 该 Key 不返回电话（contact_groups 被静默忽略，2.0 接口 403），字段已预留
 */
import { readSettings, clearQueryPlaces, appendQueryPlaces, readPlaces, writePlaces } from '../lib/store.mjs'
import { collectContactsFromGroups, extractContacts } from '../lib/contacts.mjs'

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

// 范围已缩小到比什凯克：只在该城市中心切片补全（避免单查询 50 条上限截断）
const BISHKEK = { name: 'Бишкек', lon: 74.5698, lat: 42.8746, radius: 22000 }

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
  const alias = adm.city_alias || 'bishkek'

  const rating = pickNum(reviews.general_rating, reviews.org_rating)
  const reviewCount = pickInt(reviews.general_review_count, reviews.org_review_count)
  const type = normalizeCategory([...cats, name].join(' '), query.type)

  const contacts = { phones: [], whatsapps: [], websites: [], emails: [], social: [] }
  collectContactsFromGroups(it.contact_groups, contacts)

  const firmId = it.id || orgId || null

  return {
    id: it.id || ('x-' + name + '|' + (it.address_name || '')),
    name,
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
    gis_url: firmId ? `https://2gis.kg/${alias}/firm/${firmId}` : '',
    crawl_at: new Date().toISOString(),
  }
}

// ── 采集 ──

// 拉一个切片（最多 MAX_PAGE 页），命中结果按 id 去重后交给 emit
async function crawlSlice(ctx, filter, label) {
  const { q, settings, key, seen, emit, report } = ctx
  const pageSize = Math.min(PAGE_SIZE_MAX, Math.max(1, Number(settings.page_size) || PAGE_SIZE_MAX))
  let total = 0

  for (let page = 1; page <= MAX_PAGE; page++) {
    let r
    try {
      r = await api(key, {
        q: q.q,
        region_id: settings.region_id,
        locale: settings.locale || 'ru_KG',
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
      // 范围缩小到比什凯克
      if (p.city_alias !== 'bishkek' && p.city !== 'Бишкек') continue
      seen.add(p.id)
      fresh.push(p)
      console.log(`✓ ${p.name} · ${p.city}${p.district ? '/' + p.district : ''} · ${p.categories.join('/') || '—'} · ★${p.rating == null ? '—' : p.rating}`)
    }
    if (fresh.length) emit(fresh)
    else report()

    if (r.items.length < pageSize) break
    if (page * pageSize >= total) break
    await sleep(200)
  }
  return total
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

function pruneToBishkek() {
  const all = readPlaces()
  const keep = all.filter((p) => p.city === 'Бишкек' || p.city_alias === 'bishkek')
  if (keep.length !== all.length) writePlaces(keep)
  return keep.length
}

async function fetchFirmPage(branchId, alias) {
  if (enrichRequests >= ENRICH_BUDGET) throw new Error('ENRICH_BUDGET')
  enrichRequests++
  const url = `https://2gis.kg/${alias || 'bishkek'}/firm/${branchId}`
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
        throw new Error('HTTP ' + status + ' (2gis.kg 启用了 JS 人机验证，纯 fetch 无法通过)')
      }
    }
    throw new Error('HTTP ' + status + (status === 404 ? ' (门店已下架或 id 有误)' : ''))
  }
  return res.text()
}

async function enrichContacts() {
  const places = readPlaces().filter((p) => p.city === 'Бишкек' || p.city_alias === 'bishkek')
  const todo = places.filter((p) => !(p.phones && p.phones.length) && !(p.whatsapps && p.whatsapps.length))
  if (!todo.length) {
    console.log('### ENRICH_NONE')
    return
  }
  console.log(`### ENRICH ${todo.length}`)
  let done = 0
  let fail = 0
  let consecFails = 0
  for (const p of todo) {
    if (enrichRequests >= ENRICH_BUDGET) {
      console.log(`  ⏹ 补全请求数已达 ${ENRICH_BUDGET}，停止补全`)
      break
    }
    if (consecFails >= 5) {
      console.log('  ⏹ 连续 5 次失败，停止补全。若为 JS 人机验证，请换有 contact_groups 权限的 2GIS Key（免费 Demo Key 无联系方式）')
      break
    }
    await sleep(ENRICH_DELAY_MS)
    try {
      const html = await fetchFirmPage(p.id, p.city_alias || 'bishkek')
      const c = extractContacts(html)
      const gotPhone = c.phones.length > 0
      const gotWa = c.whatsapps.length > 0
      if (c.phones.length) { p.phones = c.phones; p.phone = c.phones[0] }
      if (c.whatsapps.length) { p.whatsapps = c.whatsapps; p.whatsapp = c.whatsapps[0] }
      if (c.websites.length) { p.websites = c.websites; p.website = c.websites[0] }
      if (c.emails.length) { p.emails = c.emails; p.email = c.emails[0] }
      if (c.social.length) p.social = c.social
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
    console.log('### ENRICH_HINT 联系方式补全失败：2gis.kg 门店页有 JS 人机验证，纯 fetch 拿不到；请升级为有 contact_groups 权限的 2GIS Key 后重跑（会自动从 API 填充电话/WhatsApp）')
  }
}

async function enrichContactsBrowserMode() {
  let mod
  try {
    mod = await import('../lib/browser-enrich.mjs')
  } catch (e) {
    console.log('### ENRICH_HINT 浏览器补全需要 playwright-core：npm install playwright-core')
    return
  }
  const places = readPlaces().filter((p) => p.city === 'Бишкек' || p.city_alias === 'bishkek')
  const { done, fail } = await mod.enrichContactsBrowser(places, {
    log: (m) => console.log(m),
    save: () => writePlaces(places),
  })
  writePlaces(places)
  console.log(`### ENRICH_DONE ${done} ${fail}`)
}

async function main() {
  const s = readSettings()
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

  // 范围缩小到比什凯克：清掉历史里其它城市的数据
  const kept = pruneToBishkek()
  console.log(`### BISHKEK_ONLY ${kept}`)

  console.log(`### QUERIES ${queries.length}`)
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
      // 比什凯克中心先拉一轮（total 也来自这里）
      const cityTotal = await crawlSlice(ctx, { point: `${BISHKEK.lon},${BISHKEK.lat}`, radius: BISHKEK.radius }, `${label} @${BISHKEK.name}`)
      expected = cityTotal
      report()

      // 城市内仍超过 50 条：切成 4 象限补全
      if (cityTotal > PAGE_CAP && got < cityTotal) {
        for (const cell of splitCell(BISHKEK)) {
          if (got >= cityTotal) break
          if (requests >= REQUEST_BUDGET) break
          await crawlSlice(ctx, { point: `${cell.lon},${cell.lat}`, radius: cell.radius }, `${label} @${cell.name}`)
        }
      }

      if (got < cityTotal) console.log(`### CAP ${q.id} ${got} ${cityTotal}`)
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
  //   默认用 fetch 抓门店页；被 JS 人机验证拦住时，可加 CRAWL_ENRICH_BROWSER=1 走 Playwright
  if (s.enrich !== false) {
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
