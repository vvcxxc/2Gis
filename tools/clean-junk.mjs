// 清理联系方式里的噪音
//  1) 2GIS 自己的客服邮箱（help@2gis.ru）/ 站点链接
//  2) 平台号、占位号：在 >= PHONE_MAX_FIRMS（默认 10）家不同门店重复出现，或全 0 / 全同数字
// 用法：node tools/clean-junk.mjs   → 直接改写 data/places.json（之后重新 npm run export）
import { readPlaces, writePlaces } from '../lib/store.mjs'

const JUNK_EMAIL = /@(2gis\.[a-z]{2,3}|example\.(com|org)|noreply\.)/i
const JUNK_SITE = /^https?:\/\/(www\.)?2gis\./i
const MAX_FIRMS = Number(process.env.PHONE_MAX_FIRMS || 10)

function isDummyNumber(v) {
  const d = String(v || '').replace(/\D/g, '')
  if (d.length < 7) return true
  if (/^(\d)\1+$/.test(d)) return true // +7 000 000 00 00
  if (/0{7,}$/.test(d)) return true // 尾部一串 0
  return false
}

const places = readPlaces()

// 每个号码出现在几家不同门店
const seenByPhone = new Map()
for (const p of places) {
  for (const ph of p.phones || []) {
    if (!seenByPhone.has(ph)) seenByPhone.set(ph, new Set())
    seenByPhone.get(ph).add(p.id)
  }
}
const platform = new Set()
for (const [ph, ids] of seenByPhone) if (ids.size >= MAX_FIRMS) platform.add(ph)

const keepPhones = (arr) => (arr || []).filter((x) => !platform.has(x) && !isDummyNumber(x))

let touched = 0
let droppedPhones = 0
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

  for (const key of ['phones', 'whatsapps']) {
    if (!Array.isArray(p[key])) continue
    const kept = keepPhones(p[key])
    if (kept.length !== p[key].length) {
      droppedPhones += p[key].length - kept.length
      p[key] = kept
      if (key === 'phones') p.phone = kept[0] || ''
      else p.whatsapp = kept[0] || ''
      dirty = true
    }
  }

  if (dirty) touched++
}

writePlaces(places)
console.log(`清理完成：${touched} 行有改动 / 共 ${places.length} 行；剔除重复/占位号码 ${droppedPhones} 个`)
if (platform.size) console.log('判定为平台号（出现 ≥' + MAX_FIRMS + ' 家）：' + [...platform].join(', '))
