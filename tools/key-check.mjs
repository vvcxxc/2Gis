// 检查 2GIS API Key 是否可用：node tools/key-check.mjs [搜索词]
// 明天换新 Key 后，先跑这个确认能用，再跑采集。
import { readSettings } from '../lib/store.mjs'
import { CITY } from '../lib/city.mjs'

const s = readSettings()
const key = String(s.api_key || '').trim()
if (!key) {
  console.log('✗ 未配置 Key：写到 .env 的 2GIS_API_KEY= 或页面「设置」里')
  process.exitCode = 1
}
const q = process.argv[2] || 'автосалон'
const url = `https://catalog.api.2gis.com/3.0/items?key=${key}&q=${encodeURIComponent(q)}&region_id=${s.region_id}&locale=${s.locale}&page_size=1&fields=items.name`

const res = await fetch(url)
const j = await res.json().catch(() => ({}))
const meta = j.meta || {}
console.log(`目标：${CITY.country_cn} · ${CITY.city_cn}（region_id=${s.region_id}, locale=${s.locale}）`)
console.log(`关键词：「${q}」`)
console.log(`HTTP ${res.status} / API code ${meta.code}`)
if (meta.error) {
  console.log('✗ 不可用：' + meta.error.type + ' — ' + meta.error.message)
  if (meta.error.type === 'apiKeyIsBlocked') console.log('  → Key 被 2GIS 封禁（多为月额度用尽），需要换新 Key')
  process.exitCode = 2
} else {
  console.log('✓ 可用，该地区该关键词命中总数 = ' + ((j.result && j.result.total) ?? '?'))
}
