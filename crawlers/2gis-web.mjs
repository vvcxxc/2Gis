/**
 * 2GIS 网页版采集（无 API Key / Key 被封时的兜底方案）
 * ------------------------------------------------------------------
 * 用真实浏览器打开 https://<host>/<alias>/search/<q>/page/<n>，
 * 从页面 window.initialState 里取搜索结果（state.data.entity.profile），翻页收集。
 * 电话仍需后续 CRAWL_ENRICH_ONLY=1 + CRAWL_ENRICH_BROWSER=1 补全。
 *
 * 环境变量：
 *   WEB_MAX_PAGES   每个搜索词最多翻几页（默认 8，每页约 12 条）
 *   WEB_DELAY_MS    翻页间隔（默认 2500）
 *   WEB_QUERIES     只跑指定 query id，逗号分隔（如 dealer,driving_school）
 */
import { readSettings, appendQueryPlaces, clearQueryPlaces } from '../lib/store.mjs'
import { setPhoneFormat } from '../lib/contacts.mjs'
import { CITY } from '../lib/city.mjs'
import { chromium } from 'playwright-core'
import { resolveExecutable } from '../lib/browser-enrich.mjs'

setPhoneFormat(CITY.dial, CITY.nsn, CITY.trunk)

const MAX_PAGES = Number(process.env.WEB_MAX_PAGES || 8)
const DELAY = Number(process.env.WEB_DELAY_MS || 2500)
const ONLY = String(process.env.WEB_QUERIES || '').split(',').map((s) => s.trim()).filter(Boolean)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const TYPE_KEYS = [
  { type: 'driving_school', keys: ['автошкол', 'автокурс', 'driving'] },
  { type: 'repair', keys: ['автосервис', 'авторемонт', 'сто', 'шиномонтаж', 'ремонт', 'автомойк', 'диагностик', 'техобслуживан', 'автозапчаст'] },
  { type: 'service', keys: ['официальный', 'дилер', 'dealer', 'автосалон', 'сервисный центр'] },
]

function normalizeCategory(text, fallback) {
  const joined = String(text || '').toLowerCase()
  for (const m of TYPE_KEYS) for (const k of m.keys) if (joined.includes(k)) return m.type
  return fallback || 'other'
}

/** 等页面 initialState 就绪（2GIS 是前端渲染，domcontentloaded 之后还要等） */
async function waitReady(page) {
  for (let i = 0; i < 25; i++) {
    const cur = page.url()
    if (/captcha\.2gis/.test(cur)) throw new Error('被 2GIS 风控拦截：跳转到 captcha.2gis.ru')
    const ready = await page.evaluate(() => !!(window.initialState && window.initialState.data)).catch(() => false)
    if (ready) return true
    await sleep(1000)
  }
  return false
}

/** 从页面 initialState 里取搜索结果 */
async function readProfiles(page) {
  return page.evaluate(() => {
    const st = window.initialState
    const prof = st && st.data && st.data.entity && st.data.entity.profile
    const out = []
    if (!prof) return out
    for (const key of Object.keys(prof)) {
      const d = prof[key] && prof[key].data
      if (!d || !d.name) continue
      const adm = {}
      for (const a of d.adm_div || []) {
        if (!a || !a.name) continue
        if (a.type === 'country') adm.country = a.name
        else if (a.type === 'region') adm.region = a.name
        else if (a.type === 'city') { adm.city = a.name; adm.city_alias = a.city_alias }
        else if (a.type === 'district') adm.district = a.name
      }
      out.push({
        id: String(d.id || key),
        name: d.name,
        address: d.address_name || '',
        comment: d.address_comment || '',
        lat: d.point ? d.point.lat : null,
        lon: d.point ? d.point.lon : null,
        rubrics: (d.rubrics || []).map((r) => r && r.name).filter(Boolean),
        rating: (d.reviews && d.reviews.general_rating) || null,
        reviewCount: (d.reviews && d.reviews.general_review_count) || null,
        orgId: (d.org && d.org.id) || null,
        adm,
      })
    }
    return out
  })
}

function toPlace(raw, query, seen) {
  if (!raw.id || seen.has(raw.id)) return null
  const adm = raw.adm || {}
  const city = adm.city || adm.region || ''
  // 只保留目标城市
  if (adm.city_alias ? adm.city_alias !== CITY.alias : city !== CITY.city_ru) return null
  seen.add(raw.id)
  const cats = []
  for (const r of raw.rubrics) if (r && !cats.includes(r)) cats.push(r)
  const type = normalizeCategory([...cats, raw.name].join(' '), query.type)
  const address = raw.comment ? `${raw.address}（${raw.comment}）` : raw.address
  return {
    id: raw.id,
    name: raw.name,
    country: adm.country || CITY.country_ru,
    country_cn: CITY.country_cn,
    city,
    city_alias: adm.city_alias || '',
    district: adm.district || '',
    region: adm.region || '',
    address,
    full_address: adm.city ? `${adm.city}, ${address}` : address,
    lat: raw.lat,
    lon: raw.lon,
    phones: [],
    phone: '',
    whatsapps: [],
    whatsapp: '',
    websites: [],
    website: '',
    emails: [],
    email: '',
    social: [],
    categories: cats,
    type,
    query_id: query.id,
    query_label: query.label || query.q,
    is_authorized: type === 'service' ? 1 : 0,
    rating: raw.rating,
    review_count: raw.reviewCount,
    org_id: raw.orgId,
    gis_url: `https://${CITY.host}/${adm.city_alias || CITY.alias}/firm/${raw.id}`,
    crawl_at: new Date().toISOString(),
    source: 'web',
  }
}

async function main() {
  const s = readSettings()
  const queries = (s.queries || []).filter((q) => q && String(q.q || '').trim())
  const todo = ONLY.length ? queries.filter((q) => ONLY.includes(q.id)) : queries
  if (!todo.length) {
    console.log('### ERROR 没有可跑的搜索词')
    return
  }

  const browser = await chromium.launch({ executablePath: resolveExecutable(), headless: false, args: ['--disable-blink-features=AutomationControlled'] })
  const ctx = await browser.newContext({ locale: 'ru-RU', timezoneId: CITY.tz, viewport: { width: 1366, height: 900 } })
  const page = await ctx.newPage()

  console.log(`### WEB_TARGET ${CITY.country_cn} · ${CITY.city_cn} (${CITY.host}/${CITY.alias})`)
  let grand = 0
  try {
    for (const q of todo) {
      const label = q.label || q.q
      console.log(`### QUERY ${q.id}|${label}`)
      clearQueryPlaces(q.id)
      const seen = new Set()
      let got = 0
      let empty = 0
      for (let p = 1; p <= MAX_PAGES; p++) {
        const url = `https://${CITY.host}/${CITY.alias}/search/${encodeURIComponent(q.q)}` + (p > 1 ? `/page/${p}` : '')
        let profiles = []
        for (let attempt = 1; attempt <= 3 && !profiles.length; attempt++) {
          try {
            await page.goto(url, { waitUntil: 'commit', timeout: 45000 })
            const ok = await waitReady(page)
            if (!ok) throw new Error('页面未就绪')
            profiles = await readProfiles(page)
          } catch (e) {
            const msg = e && e.message ? e.message.split('\n')[0] : String(e)
            console.log(`  ⏹ ${label} page ${p}（第 ${attempt} 次）：${msg}`)
            await sleep(1500 * attempt)
          }
        }
        if (!profiles.length) { empty++; if (empty >= 2) break; continue }
        empty = 0
        const fresh = []
        for (const raw of profiles) {
          const pl = toPlace(raw, { ...q, q: q.q }, seen)
          if (pl) fresh.push(pl)
        }
        if (!fresh.length) break
        got += appendQueryPlaces(q.id, fresh)
        console.log(`[Q] ${q.id} ${got} ${Math.min(p * 12, 999)}`)
        await sleep(DELAY)
      }
      console.log(`### QUERY_DONE ${q.id} ${got}`)
      grand += got
    }
  } finally {
    await browser.close()
  }
  console.log(`### DONE ${grand}`)
}

main().catch((e) => {
  console.log('### ERROR ' + (e && e.message ? e.message : e))
  process.exit(1)
})

