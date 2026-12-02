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
  // 注意：无电话的店不会出现 tel:，这里最多等 ~7 秒就继续，避免每家空等 30 秒
  let blocked = false
  for (let i = 0; i < 12; i++) {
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
    // 页面已经渲染出正文（门店名/地址都在）就不用再等了：没电话的店等多久都不会有
    if (body.length > 1500) break
    await sleep(600)
  }
  if (blocked) {
    throw new Error('被 2GIS 风控拦截（Forbidden/挑战页），请换代理/住宅 IP，或先手动过验证保存 storageState')
  }

  // 快速路径：2GIS 门店页通常把 tel: 直接写进 HTML，先看有没有，有就直接返回，省掉点按钮的等待
  const fast = extractContacts(await page.content())
  if (fast.phones.length || fast.whatsapps.length) return fast

  const locator = page.locator('text=/Показать телефон|Показать телефоны/i').first()
  try {
    const n = await locator.count()
    if (n > 0) {
      await locator.scrollIntoViewIfNeeded({ timeout: 1500 }).catch(() => {})
      await locator.hover({ timeout: 1500 }).catch(() => {})
      await sleep(200)
      await locator.click({ timeout: 1500 }).catch(() => {})
      await sleep(800)
    }
  } catch {}

  await page.mouse.wheel(0, 400).catch(() => {})
  await sleep(300)

  const html = await page.content()
  return extractContacts(html)
}

export async function enrichContactsBrowser(places, opts = {}) {
  const log = opts.log || ((m) => console.log(m))
  const save = opts.save || (() => {})
  const exportNow = opts.export || (() => {})
  const onUpdate = opts.onUpdate || (() => {})
  const exportEvery = Number(process.env.CRAWL_ENRICH_EXPORT_EVERY) || 100
  const batchSize = Number(process.env.CRAWL_ENRICH_BATCH_SIZE) || 0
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

  // 浏览器可能被手动关闭 / 崩溃：能重启就重启，别整段停摆
  async function launch() {
    const browser = await chromium.launch({
      executablePath: exe,
      headless,
      args: ['--disable-blink-features=AutomationControlled'],
    })
    const context = await browser.newContext(contextOpts)
    await context.addInitScript(stealthInit)
    const page = await context.newPage()
    return { browser, page }
  }

  let session = await launch()
  let relaunches = 0

  let done = 0
  let fail = 0
  let processed = 0
  let consecErrors = 0
  try {
    for (const p of todo) {
      processed++
      if (consecErrors >= 8) {
        log('  ⏹ 连续 8 次异常，停止补全（大概率是 IP 被风控，请换代理/住宅 IP；已补到的数据已保存）')
        break
      }
      await sleep(delayMs)
      try {
        const c = await scrapeFirmContacts(session.page, p)
        const got = c.phones.length > 0 || c.whatsapps.length > 0
        if (c.phones.length) { p.phones = c.phones; p.phone = c.phones[0] }
        if (c.whatsapps.length) { p.whatsapps = c.whatsapps; p.whatsapp = c.whatsapps[0] }
        if (c.websites.length) { p.websites = c.websites; p.website = c.websites[0] }
        if (c.emails.length) { p.emails = c.emails; p.email = c.emails[0] }
        if (c.social.length) p.social = c.social
        if (got) {
          done++; consecErrors = 0
          try { onUpdate(p, c) } catch (e) { log(`  ⚠ 更新回调失败：${e && e.message ? e.message : e}`) }
          log(`✓ ${p.name} · 电话:${c.phones.join('|') || '—'} · WhatsApp:${c.whatsapps.join('|') || '—'}`)
        } else {
          fail++ // 店里本来没留电话，不算异常，也不能因此提前收工
          log(`  ✗ ${p.name}：未提取到电话/WhatsApp`)
        }
      } catch (e) {
        const msg = String((e && e.message) || e)
        if (/has been closed|Target closed|browser has disconnected|crash/i.test(msg)) {
          relaunches++
          log(`  ↻ 浏览器已关闭，重启（第 ${relaunches} 次）`)
          try { await session.browser.close() } catch {}
          session = await launch()
          fail++
        }
        fail++
        consecErrors++
        log(`  ⏹ ${p.name}：${msg}`)
      }
      if (processed % 10 === 0) save()
      if (processed % exportEvery === 0) {
        save()
        exportNow()
        log(`  💾 已保存进度：${processed} 家，Excel 已更新`)
      }
      if (batchSize && processed >= batchSize) {
        save()
        exportNow()
        log(`  ⏸ 本批完成：${processed} 家，Excel 已更新；可重跑继续下一批`)
        break
      }
    }
  } finally {
    try { await session.browser.close() } catch {}
  }
  save()
  exportNow()
  return { done, fail }
}
