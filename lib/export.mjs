// 导出：CSV / XLSX（页面按钮与 CLI 共用）
import fs from 'node:fs'
import path from 'node:path'
import { buildXlsx } from './xlsx.mjs'

export const TYPE_CN = { driving_school: '驾校', repair: '维修点', service: '品牌售后', other: '其他' }

export const CSV_HEADERS = [
  '名称', '城市', '地址',
  '电话', 'WhatsApp', '网站', '邮箱',
  'Telegram', 'Facebook', 'Instagram',
  '分类', '服务类型', '是否品牌授权', '评分', '评论数',
  '经度', '纬度', '来源查询', '2GIS链接', '采集时间',
]

export function csvCell(v) {
  const s = v == null ? '' : String(v)
  if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"'
  return s
}

function socialLinks(p) {
  const raw = Array.isArray(p.social) ? p.social : (p.social ? [p.social] : [])
  return [...new Set(raw.map((s) => String(s || '').trim()).filter(Boolean))]
}

function pickSocial(p, matcher) {
  return socialLinks(p).filter((s) => matcher.test(s) && !/facebook\.com\/tr([?/]|$)/i.test(s)).join(' / ')
}

export function placeRow(p) {
  return [
    p.name,
    p.city,
    p.address,
    (p.phones || []).join(' / ') || p.phone || '',
    (p.whatsapps || []).join(' / ') || p.whatsapp || '',
    (p.websites || []).join(' / ') || p.website || '',
    (p.emails || []).join(' / ') || p.email || '',
    pickSocial(p, /(^|:\/\/)(www\.)?(t\.me|telegram\.me)\//i),
    pickSocial(p, /(^|:\/\/)(www\.)?facebook\.com\//i),
    pickSocial(p, /(^|:\/\/)(www\.)?instagram\.com\//i),
    (p.categories || []).join(' / '),
    TYPE_CN[p.type] || p.type || '',
    p.is_authorized ? '是' : '否',
    p.rating,
    p.review_count,
    p.lat,
    p.lon,
    p.query_label || '',
    p.gis_url || '',
    p.crawl_at || '',
  ]
}

export function buildCsv(places) {
  const lines = [CSV_HEADERS.map(csvCell).join(',')]
  for (const p of places || []) lines.push(placeRow(p).map(csvCell).join(','))
  return '\uFEFF' + lines.join('\r\n')
}

export function buildExcel(places) {
  const rows = places || []
  const typeRows = (t) => rows.filter((p) => p.type === t).map(placeRow)
  const otherRows = rows.filter((p) => !['driving_school', 'repair', 'service'].includes(p.type)).map(placeRow)
  const sheets = [
    { name: '全部', rows: [CSV_HEADERS, ...rows.map(placeRow)] },
    { name: '驾校', rows: [CSV_HEADERS, ...typeRows('driving_school')] },
    { name: '维修点', rows: [CSV_HEADERS, ...typeRows('repair')] },
    { name: '品牌售后', rows: [CSV_HEADERS, ...typeRows('service')] },
    { name: '其他', rows: [CSV_HEADERS, ...otherRows] },
  ]
  return buildXlsx(sheets)
}

/** 把 CSV + XLSX 写到指定目录，返回写出的绝对路径 */
export function writeExportFiles(dir, places, baseName) {
  fs.mkdirSync(dir, { recursive: true })
  const csvPath = path.join(dir, baseName + '.csv')
  const xlsxPath = path.join(dir, baseName + '.xlsx')
  fs.writeFileSync(csvPath, buildCsv(places), 'utf8')
  fs.writeFileSync(xlsxPath, buildExcel(places))
  return { csvPath, xlsxPath }
}
