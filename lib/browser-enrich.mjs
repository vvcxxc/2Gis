// 基于 Playwright 的 2GIS 门店页联系方式补全（绕过 JS 指纹挑战）
// 依赖：playwright-core（已装，浏览器用系统 Edge / Chrome 或已有的 ms-playwright chromium）
//
// 关键环境变量：
//   CRAWL_ENRICH_BROWSER=1          在 crawler 里启用浏览器补全
//   CRAWL_BROWSER_EXECUTABLE=...    指定 Chromium/Chrome/Edge 可执行文件路径
//   CRAWL_PROXY=http://...          住宅代理（机房 IP 更容易被风控）
//   CRAWL_STORAGE_STATE=...         已手动过验证的 storageState JSON 路径（见 scripts/manual-auth.mjs）
//   CRAWL_BROWSER_HEADLESS=1        无头模式（默认有头；无头模式 2GIS 会直接跳 captcha.2gis.ru）
//
// 实测（阿斯塔纳 2gis.kz）：
//   - 有头 + 真实浏览器 UA → 门店页正常返回，HTML 里直接带 tel:
//   - 无头 → 跳 https://captcha.2gis.ru/form
//   - 伪造 userAgent（版本与真实内核不符）→ 跳 2gis.kz/museum
// 所以：不要覆盖 userAgent，跑的时候保持有头。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { extractContacts } from './contacts.mjs'
import { CITY } from './city.mjs'

export const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function exists(p) {
  try { return !!p && fs.existsSync(p) } catch { return false }
}

export function resolveExecutable() {
  if (process.env.CRAWL_BROWSER_EXECUTABLE && exists(process.env.CRAWL_BROWSER_EXECUTABLE)) {
    return process.env.CRAWL_BROWSER_EXECUTABLE
  }
  const pf = process.env['PROGRAMFILES(X86)'] || process.env.PROGRAMFILES || 'C:\\Program Files (x86)'
  const edge = path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
  if (exists(edge)) return edge
  const chrome = path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe')
  if (exists(chrome)) return chrome
  for (const root of [process.env.LOCALAPPDATA, path.join(os.homedir(), '.cache')].filter(Boolean)) {
    const base = path.join(root, 'ms-playwright')
    if (!exists(base)) continue
    try {
      const dirs = fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()
      for (const d of dirs) {
        for (const c of [path.join(base, d, 'chrome-win64', 'chrome.exe'), path.join(base, d, 'chrome-win', 'chrome.exe')]) {
          if (exists(c)) return c
        }
      }
    } catch {}
  }
  throw new Error('找不到 Chromium/Chrome/Edge，请用 CRAWL_BROWSER_EXECUTABLE 指定浏览器路径')
}

export function stealthInit() {
  Object.defineProperty(navigator, 'webdriver', { get: () => undefined })
  Object.defineProperty(navigator, 'languages', { get: () => ['ru-RU', 'ru', 'en'] })
  Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] })
  try { window.chrome = window.chrome || { runtime: {} } } catch {}
}

function blockedBody(body) {
  return /Forbidden|servicepipe|js-challenge|captcha|not a bot|если вы не робот|robot/i.test(body || '')
}

async function scrapeFirmContacts(page, p) {
  const url = `https://${CITY.host}/${p.city_alias || CITY.alias}/firm/${p.id}`
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 })

  // 等待页面稳定：出现「Показать телефон / 联系方式」，或被风控拦截（Forbidden 通常在几秒后出现）
  let blocked = false
  for (let i = 0; i < 30; i++) {
    const cur = page.url()
    if (/captcha\.2gis|\/museum/.test(cur)) {
      throw new Error('被 2GIS 风控拦截（跳转到 ' + cur.replace(/\?.*/, '') + '）：无头模式必跳 captcha，请用有头 CRAWL_BROWSER_HEADLESS=0，必要时换住宅 IP')
    }
    let body = ''
    try { body = await page.evaluate(() => (document.body ? document.body.innerText : '')) } catch {}
    if (blockedBody(body)) { blocked = true; break }
    try {
      const html = await page.content()
      if (/wa\.me|tel:|Показать телефон|Показать телефоны/i.test(html)) break
    } catch {}
    await sleep(1000)
  }
  if (blocked) {
    throw new Error('被 2GIS 风控拦截（Forbidden/挑战页），请换代理/住宅 IP，或先手动过验证保存 storageState')
  }

  const locator = page.locator('text=/Показать телефон|Показать телефоны/i').first()
  try {
    const n = await locator.count()
    if (n > 0) {
      await locator.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {})
      await locator.hover({ timeout: 5000 }).catch(() => {})
      await sleep(300)
      await locator.click({ timeout: 5000 }).catch(() => {})
      await sleep(1500)
    }
  } catch {}

  await page.mouse.wheel(0, 400).catch(() => {})
  await sleep(500)

  const html = await page.content()
  return extractContacts(html)
}

export async function enrichContactsBrowser(places, opts = {}) {
  const log = opts.log || ((m) => console.log(m))
  const save = opts.save || (() => {})
  const todo = (places || []).filter((p) => !(p.phones && p.phones.length) && !(p.whatsapps && p.whatsapps.length))
  if (!todo.length) {
    log('### ENRICH_NONE')
    return { done: 0, fail: 0 }
  }
  log(`### ENRICH_BROWSER ${todo.length}`)

  const exe = resolveExecutable()
  // 默认有头：无头模式 2GIS 直接跳 captcha.2gis.ru（实测）；要无头请显式 CRAWL_BROWSER_HEADLESS=1
  const headless = process.env.CRAWL_BROWSER_HEADLESS === '1'
  const delayMs = Number(process.env.CRAWL_ENRICH_DELAY_MS) || 3000
  const proxyServer = process.env.CRAWL_PROXY || undefined

  const browser = await chromium.launch({
    executablePath: exe,
    headless,
    args: ['--disable-blink-features=AutomationControlled'],
  })

  // 注意：不覆盖 userAgent —— 伪造 UA 与真实内核版本不一致会被 2GIS 判成 /museum
  const contextOpts = {
    locale: 'ru-RU',
    viewport: { width: 1366, height: 900 },
    timezoneId: CITY.tz,
  }
  if (proxyServer) contextOpts.proxy = { server: proxyServer }
  if (process.env.CRAWL_STORAGE_STATE && exists(process.env.CRAWL_STORAGE_STATE)) {
    try { contextOpts.storageState = JSON.parse(fs.readFileSync(process.env.CRAWL_STORAGE_STATE, 'utf8')) } catch {}
  }

  const context = await browser.newContext(contextOpts)
  await context.addInitScript(stealthInit)
  const page = await context.newPage()

  let done = 0
  let fail = 0
  let consecFails = 0
  try {
    for (const p of todo) {
      if (consecFails >= 5) {
        log('  ⏹ 连续 5 次失败，停止补全（大概率仍是 IP 被风控，请换代理）')
        break
      }
      await sleep(delayMs)
      try {
        const c = await scrapeFirmContacts(page, p)
        const got = c.phones.length > 0 || c.whatsapps.length > 0
        if (c.phones.length) { p.phones = c.phones; p.phone = c.phones[0] }
        if (c.whatsapps.length) { p.whatsapps = c.whatsapps; p.whatsapp = c.whatsapps[0] }
        if (c.websites.length) { p.websites = c.websites; p.website = c.websites[0] }
        if (c.emails.length) { p.emails = c.emails; p.email = c.emails[0] }
        if (c.social.length) p.social = c.social
        if (got) {
          done++; consecFails = 0
          log(`✓ ${p.name} · 电话:${c.phones.join('|') || '—'} · WhatsApp:${c.whatsapps.join('|') || '—'}`)
        } else {
          fail++; consecFails++
          log(`  ✗ ${p.name}：未提取到电话/WhatsApp`)
        }
      } catch (e) {
        fail++
        consecFails++
        log(`  ⏹ ${p.name}：${e && e.message ? e.message : e}`)
      }
      if ((done + fail) % 10 === 0) save()
    }
  } finally {
    await browser.close()
  }
  save()
  return { done, fail }
}
