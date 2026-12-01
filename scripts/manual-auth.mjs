// 手动过 2GIS 验证并保存 storageState，供浏览器补全复用
// 用法：node scripts/manual-auth.mjs
//   在弹出的有头浏览器里手动完成人机验证（可再点开几个商家），
//   回到终端按回车，脚本会把 cookies/localStorage 保存到 data/2gis-storage-state.json
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { chromium } from 'playwright-core'
import { resolveExecutable, stealthInit } from '../lib/browser-enrich.mjs'
import { CITY } from '../lib/city.mjs'

const out = process.env.CRAWL_STORAGE_STATE
  ? path.resolve(process.env.CRAWL_STORAGE_STATE)
  : path.resolve('data/2gis-storage-state.json')

const browser = await chromium.launch({
  executablePath: resolveExecutable(),
  headless: false,
  args: ['--disable-blink-features=AutomationControlled'],
})
const contextOpts = {
  locale: 'ru-RU',
  viewport: { width: 1366, height: 900 },
  timezoneId: CITY.tz,
}
if (process.env.CRAWL_PROXY) contextOpts.proxy = { server: process.env.CRAWL_PROXY }
const context = await browser.newContext(contextOpts)
await context.addInitScript(stealthInit)
const page = await context.newPage()
await page.goto(`https://${CITY.host}/${CITY.alias}`, { waitUntil: 'domcontentloaded', timeout: 60000 })
console.log('>>> 请在浏览器里手动完成人机验证（可点开几个商家确认能看到电话），然后回到终端按回车。')

await new Promise((resolve) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  rl.question('按回车保存 storageState ...', () => { rl.close(); resolve() })
})

fs.mkdirSync(path.dirname(out), { recursive: true })
await context.storageState({ path: out })
console.log('>>> 已保存：' + out)
await browser.close()
