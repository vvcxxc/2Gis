// CLI 导出：把 data/places.json 写成 CSV + XLSX（与页面「导出」同一套逻辑）
//   node tools/export.mjs
// 输出：export/2gis-<城市别名>-places.csv / .xlsx
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readPlaces } from '../lib/store.mjs'
import { writeExportFiles, TYPE_CN } from '../lib/export.mjs'
import { CITY } from '../lib/city.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

const places = readPlaces()
if (!places.length) {
  console.log('data/places.json 为空，先跑采集：npm run crawl')
  process.exit(1)
}
const out = writeExportFiles(
  path.join(ROOT, 'export'),
  places,
  `${CITY.city_cn}-驾校、维修点、售后`,
)

const byType = {}
let withPhone = 0
let withAny = 0
for (const p of places) {
  const t = TYPE_CN[p.type] || p.type || '其他'
  byType[t] = (byType[t] || 0) + 1
  if ((p.phones && p.phones.length) || (p.phone || '').trim()) withPhone++
  if ((p.phones && p.phones.length) || (p.whatsapps && p.whatsapps.length) || (p.websites && p.websites.length)) withAny++
}

console.log(`导出 ${CITY.country_cn} · ${CITY.city_cn}：${places.length} 条`)
console.log('  分类：' + Object.entries(byType).map(([k, v]) => `${k} ${v}`).join(' / '))
console.log(`  有电话 ${withPhone} 条，有任一联系方式 ${withAny} 条`)
console.log('  ' + out.csvPath)
console.log('  ' + out.xlsxPath)
