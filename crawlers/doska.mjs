/**
 * auto.doska.kg 采集：吉尔吉斯本地汽修/СТО/服务广告（明文电话 + 部分 WhatsApp）
 * 不需要 Key，反爬温和，接口温和。
 * 电话接口：GET /ajax:phone/?id=<adId> -> {"ok":true,"phones":[{"n","tel","links"}]}
 * 结果写入 data/places.json（query_id = doska_services）
 */
import { readSettings, clearQueryPlaces, appendQueryPlaces } from '../lib/store.mjs'
import { normalizePhone } from '../lib/contacts.mjs'

const BASE = 'https://auto.doska.kg'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
// Бишкек / Чуйская обл. = 1
const REGION = 1
// cat:3 = Услуги（含 ремонт/СТО/шиномонтаж/кузовной/автоэлектрика/автомойка 等）
const CATS = ['cat:3']
const QUERY_ID = 'doska_services'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function classifyType(text) {
  const s = String(text || '').toLowerCase()
  if (/автошкол|автокурс|вождени|инструктор/.test(s)) return 'driving_school'
  if (/официальный|дилер|автосалон|сервисный центр/.test(s)) return 'service'
  if (/автосервис|авторемонт|сто|шиномонтаж|ремонт|диагностик|техобслуживан|автозапчаст|покраск|кузов|электрик|мойк|детейлинг|развал|то\b/.test(s)) return 'repair'
  return 'other'
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml', 'Referer': BASE + '/' },
  })
  if (!res.ok) throw new Error('HTTP ' + res.status)
  const buf = Buffer.from(await res.arrayBuffer())
  // /carsfind/ 列表页实测是 UTF-8（首页 meta 写的是 windows-1251，但列表页不是）
  return new TextDecoder('utf-8').decode(buf)
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Referer': BASE + '/' } })
  const text = await res.text()
  try { return JSON.parse(text) } catch { return {} }
}

function parseCards(html) {
  const out = []
  const re = /<article class="card[\s\S]*?<\/article>/g
  let m
  while ((m = re.exec(html))) {
    const card = m[0]
    const idM = /\/auto:(\d+)\//.exec(card)
    if (!idM) continue
    const id = idM[1]
    const title =
      (/card__title"[^>]*>([^<]+)</.exec(card)?.[1] || /alt="([^"]+)"/.exec(card)?.[1] || '').trim()
    const loc = (/card__meta"><span>([^<]*)</.exec(card)?.[1] || '').trim()
    const price = (/card__price">([^<]*)</.exec(card)?.[1] || '').trim()
    out.push({ id, title, loc, price })
  }
  return out
}

async function getPhones(id) {
  const j = await fetchJson(`${BASE}/ajax:phone/?id=${id}`)
  const phones = []
  const whatsapps = []
  for (const p of j.phones || []) {
    const raw = String(p.tel || p.n || '').replace(/^tel:/, '')
    const num = normalizePhone(raw)
    if (num && !phones.includes(num)) phones.push(num)
    const waM = /wa\.me\/(\d+)/.exec(String(p.links || ''))
    if (waM) {
      const wa = normalizePhone(waM[1])
      if (wa && !whatsapps.includes(wa)) whatsapps.push(wa)
    }
  }
  return { phones, whatsapps }
}

async function main() {
  readSettings() // 触发 .env 加载（doska 不需要 key）
  console.log(`### DOSKA_CATS ${CATS.length}`)
  let grandTotal = 0

  for (const cat of CATS) {
    console.log(`### QUERY ${QUERY_ID}|${cat}`)
    clearQueryPlaces(QUERY_ID)

    let html
    try {
      html = await fetchText(`${BASE}/carsfind/${cat}/?region=${REGION}`)
    } catch (e) {
      console.log(`### QUERY_ERROR ${QUERY_ID} ${e && e.message ? e.message : e}`)
      continue
    }

    const cards = parseCards(html)
    console.log(`  cards: ${cards.length}`)
    const fresh = []
    const seen = new Set()

    for (const c of cards) {
      if (!c.id || seen.has(c.id)) continue
      seen.add(c.id)
      let ph = { phones: [], whatsapps: [] }
      try { ph = await getPhones(c.id) } catch {}

      const type = classifyType(c.title + ' ' + c.loc)
      const p = {
        id: 'doska-' + c.id,
        name: c.title,
        city: 'Бишкек',
        city_alias: 'bishkek',
        district: '',
        region: 'Бишкек',
        address: c.loc || 'Бишкек',
        full_address: c.loc ? `Бишкек, ${c.loc}` : 'Бишкек',
        lat: null,
        lon: null,
        phones: ph.phones,
        phone: ph.phones[0] || '',
        whatsapps: ph.whatsapps,
        whatsapp: ph.whatsapps[0] || '',
        websites: [],
        website: '',
        emails: [],
        email: '',
        social: [],
        categories: [cat],
        type,
        query_id: QUERY_ID,
        query_label: 'doska 汽修服务',
        is_authorized: 0,
        rating: null,
        review_count: null,
        org_id: c.id,
        gis_url: `${BASE}/auto:${c.id}/`,
        crawl_at: new Date().toISOString(),
      }
      fresh.push(p)
      console.log(`✓ ${p.name} · ${p.city} · ☎${p.phone || '—'} · WA:${p.whatsapp || '—'}`)
      await sleep(200)
    }

    const added = appendQueryPlaces(QUERY_ID, fresh)
    grandTotal += added
    console.log(`### QUERY_DONE ${QUERY_ID} ${added}`)
  }

  console.log(`### DONE ${grandTotal}`)
}

main().catch((e) => {
  console.log('### ERROR ' + (e && e.message ? e.message : e))
  process.exit(1)
})
