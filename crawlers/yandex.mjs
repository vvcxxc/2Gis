/**
 * Yandex Maps「组织搜索」API 采集（官方接口，非爬虫）
 * 接口：https://search-maps.yandex.ru/v1/?apikey=KEY&text=...&lang=ru_RU&type=biz
 * 结果写入 data/places.json（与 2GIS 数据并存，query_id 前缀 ya_）
 *
 * Key 放 .env：YANDEX_API_KEY=xxxx
 */
import { readSettings, clearQueryPlaces, appendQueryPlaces } from '../lib/store.mjs'
import { normalizePhone } from '../lib/contacts.mjs'

const BASE = 'https://search-maps.yandex.ru/v1/'
const RESULTS = 100 // 官方单次最多返回 100 条
const UA = '2gis-places-tool/1.0'
// 比什凯克中心 + 覆盖范围（spn 单位：度）
const BISHKEK = { lon: 74.59, lat: 42.87, spn: [0.35, 0.25] }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function classifyType(text) {
  const s = String(text || '').toLowerCase()
  if (/автошкол|автокурс/.test(s)) return 'driving_school'
  if (/официальный|дилер|автосалон|сервисный центр/.test(s)) return 'service'
  if (/автосервис|авторемонт|сто|шиномонтаж|ремонт|диагностик|техобслуживан|автозапчаст/.test(s)) return 'repair'
  return 'other'
}

function parseXmlError(text) {
  const m = /<message>([\s\S]*?)<\/message>/.exec(text)
  return m ? m[1] : text.slice(0, 200)
}

async function api(key, params) {
  const url = new URL(BASE)
  url.searchParams.set('apikey', key)
  url.searchParams.set('lang', 'ru_RU')
  url.searchParams.set('type', 'biz')
  url.searchParams.set('results', String(RESULTS))
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v))
  }
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': 'application/json' } })
  const text = await res.text()
  if (!res.ok) {
    let msg = 'HTTP ' + res.status
    if (text.trim().startsWith('<')) msg += ' ' + parseXmlError(text)
    else { try { const j = JSON.parse(text); msg += ' ' + (j.message || JSON.stringify(j)) } catch {} }
    return { error: msg, found: 0, features: [] }
  }
  try {
    const j = JSON.parse(text)
    const meta = (j.properties && j.properties.ResponseMetaData && j.properties.ResponseMetaData.SearchResponse) || {}
    return { error: '', found: Number(meta.found) || 0, features: j.features || [] }
  } catch {
    return { error: 'JSON parse error', found: 0, features: [] }
  }
}

function normalize(feature, query) {
  const pr = feature.properties || {}
  const meta = pr.CompanyMetaData || {}
  const coords = (feature.geometry && feature.geometry.coordinates) || []
  const lon = coords[0] != null ? Number(coords[0]) : null
  const lat = coords[1] != null ? Number(coords[1]) : null
  const cats = (meta.Categories || []).map((c) => c && c.name).filter(Boolean)
  const phones = (meta.Phones || []).map((p) => normalizePhone(p.formatted || p.number || '')).filter(Boolean)
  const name = String(meta.name || pr.name || '').trim()
  const address = String(meta.address || '').trim()
  const type = classifyType([cats.join(' '), name, query.q].join(' ')) || query.type || 'other'
  const id = 'ya-' + (meta.id || (name + '|' + address))

  return {
    id,
    name,
    city: 'Бишкек',
    city_alias: 'bishkek',
    district: '',
    region: 'Бишкек',
    address,
    full_address: address ? `Бишкек, ${address}` : 'Бишкек',
    lat,
    lon,
    phones,
    phone: phones[0] || '',
    whatsapps: [],
    whatsapp: '',
    websites: meta.url ? [meta.url] : [],
    website: meta.url || '',
    emails: [],
    email: '',
    social: (meta.Links || []).map((l) => l && l.href).filter(Boolean),
    categories: cats,
    type,
    query_id: 'ya_' + query.id,
    query_label: query.label || query.q,
    is_authorized: type === 'service' ? 1 : 0,
    rating: null,
    review_count: null,
    org_id: meta.id || null,
    gis_url: meta.id ? `https://yandex.com/maps/org/${meta.id}/` : '',
    crawl_at: new Date().toISOString(),
  }
}

async function main() {
  const s = readSettings()
  const key = String(process.env.YANDEX_API_KEY || '').trim()
  if (!key) {
    console.log('### YANDEX_NOKEY')
    return
  }
  const queries = (s.queries || []).filter((q) => q && String(q.q || '').trim())
  if (!queries.length) {
    console.log('### ERROR 没有配置任何搜索词')
    return
  }
  console.log(`### YANDEX_QUERIES ${queries.length}`)

  let grandTotal = 0
  for (const q of queries) {
    const qq = String(q.q).trim()
    const label = q.label || qq
    const qid = 'ya_' + q.id
    console.log(`### QUERY ${qid}|${label}`)
    clearQueryPlaces(qid)

    const r = await api(key, {
      text: qq,
      ll: `${BISHKEK.lon},${BISHKEK.lat}`,
      spn: BISHKEK.spn.join(','),
      rspn: 1,
    })
    if (r.error) {
      console.log(`### QUERY_ERROR ${qid} ${r.error}`)
      continue
    }

    const seen = new Set()
    const fresh = []
    for (const f of r.features) {
      const p = normalize(f, { ...q, q: qq })
      if (!p.id || seen.has(p.id)) continue
      seen.add(p.id)
      fresh.push(p)
      console.log(`✓ ${p.name} · ${p.city} · ${p.categories.join('/') || '—'} · ☎${p.phone || '—'}`)
    }
    const added = appendQueryPlaces(qid, fresh)
    grandTotal += added
    console.log(`### QUERY_DONE ${qid} ${added}`)
    await sleep(250)
  }

  console.log(`### DONE ${grandTotal}`)
}

main().catch((e) => {
  console.log('### ERROR ' + (e && e.message ? e.message : e))
  process.exit(1)
})
