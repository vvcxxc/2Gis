// 2GIS 联系方式解析：从 Catalog API 的 contact_groups 或官网门店页 HTML 里提取
// 电话 / WhatsApp / 网站 / 邮箱 / 社交账号
//
// 号码规范化按「目标国家」走：采集器启动时调用 setPhoneFormat(CITY.dial, CITY.nsn)，
// 默认值保持吉尔吉斯 +996，兼容历史数据与旧分支。

let PHONE = { dial: '996', nsn: 9 }

export function setPhoneFormat(dial, nsn, trunk) {
  if (dial) PHONE = {
    dial: String(dial),
    nsn: Number(nsn) || PHONE.nsn,
    trunk: trunk ? String(trunk) : '',
  }
  return PHONE
}

export function getPhoneFormat() {
  return { ...PHONE }
}

/** 号码归一化：+<区号><国内号码>
 *  - 已带区号：+7 701 123 45 67 / 77011234567
 *  - 本地拨号：8 (701) 123-45-67（哈萨克斯坦）/ 0 555 123 456（吉尔吉斯）
 *  - 裸号码：7011234567
 */
export function normalizePhone(v, opt) {
  const dial = String((opt && opt.dial) || PHONE.dial)
  const nsn = Number((opt && opt.nsn) || PHONE.nsn)
  const d = String(v || '').replace(/[^0-9]/g, '')
  if (d.length < 7) return ''
  const full = dial.length + nsn
  if (d.length === full && d.startsWith(dial)) return '+' + d
  if (d.length === nsn) return '+' + dial + d
  if (d.length === nsn + 1 && d.startsWith('8')) return '+' + dial + d.slice(1) // 8 (701)…
  if (d.length === nsn + 1 && d.startsWith('0')) return '+' + dial + d.slice(1) // 0 555…
  if (d.length > full && d.startsWith(dial)) return '+' + d.slice(0, full)
  return ''
}


export function contactTypeOf(type, url) {
  const t = String(type || '').toLowerCase()
  const u = String(url || '').toLowerCase()
  if (t.includes('whatsapp') || u.includes('wa.me') || u.includes('whatsapp')) return 'whatsapp'
  if (t.includes('phone') || t.includes('tel') || u.startsWith('tel:')) return 'phone'
  if (t.includes('website') || t.includes('site') || t.includes('url')) return 'website'
  if (t.includes('email') || u.startsWith('mailto:')) return 'email'
  if (t.includes('viber') || t.includes('telegram') || t.includes('instagram') || t.includes('facebook') || t.includes('vk') || t.includes('social') || t.includes('ok.ru')) return 'social'
  return null
}

export function collectContactsFromGroups(groups, out) {
  for (const g of groups || []) {
    if (!g || typeof g !== 'object') continue
    const groupType = contactTypeOf(g.type || g.name, '')
    for (const c of g.contacts || []) {
      if (!c || typeof c !== 'object') continue
      const kind = contactTypeOf(c.type, c.url) || groupType
      const value = String(c.value || c.text || c.print_text || '').trim()
      const url = String(c.url || '').trim()
      if (kind === 'phone' && value) {
        const p = normalizePhone(value)
        if (p && !out.phones.includes(p)) out.phones.push(p)
      } else if (kind === 'whatsapp') {
        const p = normalizePhone(value || url)
        if (p && !out.whatsapps.includes(p)) out.whatsapps.push(p)
      } else if (kind === 'website') {
        const u = /^https?:/i.test(value) ? value : url
        if (u && !out.websites.includes(u)) out.websites.push(u)
      } else if (kind === 'email') {
        const e = value || url.replace(/^mailto:/i, '')
        if (e && !out.emails.includes(e)) out.emails.push(e)
      } else if (kind === 'social') {
        const s = value || url
        if (s && !out.social.includes(s)) out.social.push(s)
      } else if (!kind && value) {
        if (/^\+?[0-9][0-9\s()-]{6,}$/.test(value)) {
          const p = normalizePhone(value)
          if (p && !out.phones.includes(p)) out.phones.push(p)
        } else if (/@/.test(value) && !out.emails.includes(value)) {
          out.emails.push(value)
        } else if (/^https?:/i.test(value) && !out.websites.includes(value)) {
          out.websites.push(value)
        }
      }
    }
  }
}

export function deepFindContacts(node, out) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const v of node) deepFindContacts(v, out)
    return
  }
  for (const [k, v] of Object.entries(node)) {
    if (k === 'contact_groups' && Array.isArray(v)) {
      collectContactsFromGroups(v, out)
    } else if (k === 'contacts' && Array.isArray(v)) {
      collectContactsFromGroups([{ contacts: v }], out)
    } else if (k === 'telephone' && typeof v === 'string') {
      const p = normalizePhone(v)
      if (p && !out.phones.includes(p)) out.phones.push(p)
    } else {
      deepFindContacts(v, out)
    }
  }
}

export function extractContacts(html) {
  const out = { phones: [], whatsapps: [], websites: [], emails: [], social: [] }

  // WhatsApp 链接
  for (const m of html.matchAll(/https?:\/\/(?:wa\.me|api\.whatsapp\.com)\/(?:send\/?\?phone=)?([0-9]{7,15})/gi)) {
    const p = normalizePhone(m[1])
    if (p && !out.whatsapps.includes(p)) out.whatsapps.push(p)
  }

  // tel: 链接
  for (const m of html.matchAll(/tel:([+\d][\d\s()-]{6,20})/gi)) {
    const p = normalizePhone(m[1])
    if (p && !out.phones.includes(p)) out.phones.push(p)
  }

  // 社交链接
  for (const m of html.matchAll(/https?:\/\/(?:www\.)?(?:instagram\.com|facebook\.com|vk\.com|t\.me|youtube\.com|ok\.ru)\/[^\s"'<>]+/gi)) {
    if (!out.social.includes(m[0])) out.social.push(m[0])
  }

  // 邮箱（过滤 2GIS 自己的客服/占位邮箱）
  const JUNK_EMAIL = /@(2gis\.[a-z]{2,3}|example\.(com|org)|noreply\.)/i
  for (const m of html.matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)) {
    const e = m[0].toLowerCase()
    if (JUNK_EMAIL.test(e)) continue
    if (!out.emails.includes(e)) out.emails.push(e)
  }

  // 官网 SSR 内嵌 JSON（__NEXT_DATA__ / application/json / ld+json）里的 contact_groups
  const jsonBlocks = []
  const nd = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i)
  if (nd) jsonBlocks.push(nd[1])
  for (const m of html.matchAll(/<script[^>]*type="application\/(?:ld\+)?json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    jsonBlocks.push(m[1])
  }
  for (const text of jsonBlocks) {
    try { deepFindContacts(JSON.parse(text), out) } catch {}
  }

  // 兜底：全文里的本国手机号（+7 / +996 / +998 …）
  const dialRe = new RegExp('\\+' + PHONE.dial + '[\\d\\s()-]{7,15}', 'g')
  for (const m of html.matchAll(dialRe)) {
    const p = normalizePhone(m[0])
    if (p && !out.phones.includes(p)) out.phones.push(p)
  }

  return out
}
