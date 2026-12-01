// 清理联系方式里的「2GIS 自己的」垃圾值（客服邮箱 help@2gis.ru、站点自身链接等）
// 用法：node tools/clean-junk.mjs  → 直接改写 data/places.json
import { readPlaces, writePlaces } from '../lib/store.mjs'

const JUNK_EMAIL = /@(2gis\.[a-z]{2,3}|example\.(com|org)|noreply\.)/i
const JUNK_SITE = /^https?:\/\/(www\.)?2gis\./i

const places = readPlaces()
let touched = 0
for (const p of places) {
  let dirty = false
  if (Array.isArray(p.emails)) {
    const e = p.emails.filter((x) => !JUNK_EMAIL.test(String(x)))
    if (e.length !== p.emails.length) { p.emails = e; p.email = e[0] || ''; dirty = true }
  } else if (p.email && JUNK_EMAIL.test(String(p.email))) { p.email = ''; dirty = true }
  if (Array.isArray(p.websites)) {
    const w = p.websites.filter((x) => !JUNK_SITE.test(String(x)))
    if (w.length !== p.websites.length) { p.websites = w; p.website = w[0] || ''; dirty = true }
  } else if (p.website && JUNK_SITE.test(String(p.website))) { p.website = ''; dirty = true }
  if (dirty) touched++
}
writePlaces(places)
console.log(`清理完成：${touched} 行有改动 / 共 ${places.length} 行`)
