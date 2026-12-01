// 看当前数据进度：node tools/stats.mjs
import { readPlaces } from '../lib/store.mjs'
import { CITY } from '../lib/city.mjs'
import { TYPE_CN } from '../lib/export.mjs'

const places = readPlaces()
if (!places.length) {
  console.log('data/places.json 为空：先 npm run crawl 或 npm run crawl:web')
  process.exit(0)
}

const firms = new Map()
for (const p of places) if (!firms.has(p.id)) firms.set(p.id, p)

const byQuery = {}
const byType = {}
let phoneRows = 0
let waRows = 0
let siteRows = 0
for (const p of places) {
  byQuery[p.query_label || p.query_id] = (byQuery[p.query_label || p.query_id] || 0) + 1
  const t = TYPE_CN[p.type] || p.type || '其他'
  byType[t] = (byType[t] || 0) + 1
  if ((p.phones || []).length) phoneRows++
  if ((p.whatsapps || []).length) waRows++
  if ((p.websites || []).length || (p.emails || []).length) siteRows++
}

console.log(`${CITY.country_cn} · ${CITY.city_cn}（${CITY.host}/${CITY.alias}, region_id=${CITY.region_id}）`)
console.log(`  行数 ${places.length} / 门店 ${firms.size}`)
console.log(`  有电话 ${phoneRows} 行 · 有 WhatsApp ${waRows} 行 · 有网站/邮箱 ${siteRows} 行`)
console.log('  按类型：' + Object.entries(byType).map(([k, v]) => `${k} ${v}`).join(' / '))
console.log('  按查询：' + Object.entries(byQuery).map(([k, v]) => `${k} ${v}`).join(' / '))
