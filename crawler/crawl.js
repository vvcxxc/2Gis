// -*- coding: utf-8 -*-
/*
 * 2GIS 门店联系方式补齐脚本（本机运行）
 * ------------------------------------------------------------------
 * 数据流：读 2gis-places.xlsx → 按「名称+经纬度」在 2GIS 网页搜索定位
 *         → 点开电话号码 → 提取 电话/WhatsApp/网站/邮箱 → 回填新 Excel
 *
 * 说明：
 * - 脚本在你本机（能过 2GIS BotGuard 的网络）运行，云主机被 IP 拉黑无法硬跑。
 * - 支持断点续跑：已回填过电话的行自动跳过；中断后重跑会从断点继续。
 * - 用名称+经纬度重新搜索定位，不信任 Excel 里不准的 firm 链接。
 *
 * 环境变量（均可选）：
 *   INPUT    输入文件名          默认 2gis-places.xlsx
 *   OUTPUT   输出文件名          默认 2gis-places-completed.xlsx
 *   SHEET    子表名              默认 全部
 *   HEADED   是否显示浏览器窗口   默认 0（隐藏）；设 1 显示，便于观察
 *   DELAY    每条之间的等待(ms)  默认 3500，可加大到 6000+ 降低风控
 *   RETRY    单条失败重试次数    默认 2
 *   FROM_ROW 从第几行开始        默认 2（表头下一行），断点续跑用
 *   LIMIT    最多处理条数        默认 0=全部
 */
const { chromium } = require('playwright');
const ExcelJS = require('exceljs');
const path = require('path');

const INPUT = process.env.INPUT || '2gis-places.xlsx';
const OUTPUT = process.env.OUTPUT || '2gis-places-completed.xlsx';
const SHEET = process.env.SHEET || '全部';
const HEADED = process.env.HEADED === '1';
const DELAY = parseInt(process.env.DELAY || '3500', 10);
const RETRY = parseInt(process.env.RETRY || '2', 10);
const FROM_ROW = parseInt(process.env.FROM_ROW || '2', 10);
const LIMIT = parseInt(process.env.LIMIT || '0', 10);

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36';

// 列索引（1-based），对应「全部」子表表头
const C = { name: 1, city: 2, addr: 3, phone: 4, whatsapp: 5, website: 6, email: 7,
            lat: 13, lon: 12, link: 16 };

function log(...args) { console.log(new Date().toISOString().slice(11, 19), ...args); }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// 两点球面距离（km），用于搜索结果按坐标就近匹配
function distKm(lat1, lon1, lat2, lon2) {
  const R = 6371, toRad = d => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// 从 2GIS 详情页地址栏 URL 里解析真实坐标（m=经度,纬度,缩放）
function parseUrlCoord(url) {
  const m = /[?&]m=([\d.]+),([\d.]+)/.exec(url || '');
  if (m) return { lon: parseFloat(m[1]), lat: parseFloat(m[2]) };
  return null;
}

function normName(s) { return (s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); }

// 从正文提取电话号码（优先 +996 / 0xxx / 8xxx）
function extractPhone(text) {
  if (!text) return '';
  const candidates = text.match(/(?:\+996|0\d{2}|8\d{2})\s?[\d()\- ]{7,}/g) || [];
  // 过滤明显不是电话的长数字串
  for (const c of candidates) {
    const digits = c.replace(/\D/g, '');
    if (digits.length >= 9 && digits.length <= 13) return c.trim();
  }
  return '';
}

// 从 wa.me 链接提取 WhatsApp 号码
function waFromHref(href) {
  const m = /wa\.me\/(\d+)/.exec(href || '');
  return m ? '+' + m[1] : '';
}

async function main() {
  // ---- 读取 Excel ----
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(INPUT);
  const ws = wb.getWorksheet(SHEET);
  if (!ws) throw new Error('找不到子表: ' + SHEET);
  log(`读取表 ${SHEET}，总行数 ${ws.rowCount}（含表头）`);

  // 组装待处理行（跳过表头，断点：已有电话则跳过）
  const rows = [];
  let existingDone = 0;
  for (let r = FROM_ROW; r <= ws.rowCount; r++) {
    const name = ws.getRow(r).getCell(C.name).value;
    if (!name) continue;
    const phone = String(ws.getRow(r).getCell(C.phone).value || '').trim();
    if (phone) { existingDone++; continue; }
    rows.push(r);
  }
  log(`待处理 ${rows.length} 条（已跳过已有电话 ${existingDone} 条）`);
  if (LIMIT > 0) rows.splice(LIMIT);

  // ---- 启动浏览器 ----
  const browser = await chromium.launch({
    headless: !HEADED,
    args: ['--disable-blink-features=AutomationControlled', '--no-sandbox', '--ignore-certificate-errors'],
  });
  const ctx = await browser.newContext({ user_agent: UA, locale: 'ru-RU', viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript("Object.defineProperty(navigator,'webdriver',{get:()=>undefined})");
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);

  let done = 0, fail = 0, blocked = 0;
  const failures = [];

  for (let idx = 0; idx < rows.length; idx++) {
    const r = rows[idx];
    const row = ws.getRow(r);
    const name = String(row.getCell(C.name).value || '').trim();
    const lat = parseFloat(row.getCell(C.lat).value);
    const lon = parseFloat(row.getCell(C.lon).value);
    log(`[${idx + 1}/${rows.length}] 行${r} ${name} (${lat},${lon})`);

    if (isNaN(lat) || isNaN(lon)) {
      log('  ⚠ 缺经纬度，跳过');
      continue;
    }

    let ok = false;
    for (let attempt = 0; attempt <= RETRY && !ok; attempt++) {
      if (attempt > 0) { log(`  重试 ${attempt}/${RETRY}`); await sleep(DELAY * 2); }
      try {
        const result = await fetchOne(page, name, lat, lon);
        if (result.blocked) {
          blocked++;
          log('  ✗ 被 BotGuard 拦截（网络IP被风控）');
          throw new Error('BLOCKED');
        }
        if (result.phone || result.whatsapp || result.website || result.email) {
          row.getCell(C.phone).value = result.phone || null;
          row.getCell(C.whatsapp).value = result.whatsapp || null;
          row.getCell(C.website).value = result.website || null;
          row.getCell(C.email).value = result.email || null;
          row.getCell(C.link).value = result.url || row.getCell(C.link).value;
          ok = true;
          done++;
          log(`  ✓ 电话=${result.phone || '无'}  WA=${result.whatsapp || '无'}  网站=${result.website || '无'}  邮箱=${result.email || '无'}`);
        } else {
          log('  ~ 未找到联系方式');
          ok = true; // 已访问但确实没有，不算失败，避免死循环
          done++;
        }
      } catch (e) {
        const msg = String(e && e.message).slice(0, 120);
        log(`  ✗ 失败: ${msg}`);
        if (msg.includes('BLOCKED')) break; // 被拦截，重试无意义
        if (attempt === RETRY) { fail++; failures.push({ row: r, name, err: msg }); }
        await sleep(DELAY);
      }
    }

    // 定期保存进度
    if ((idx + 1) % 20 === 0) {
      await wb.xlsx.writeFile(OUTPUT);
      log(`  —— 进度已保存（完成 ${done}，失败 ${fail}）`);
    }
    await sleep(DELAY);
  }

  await wb.xlsx.writeFile(OUTPUT);
  await browser.close();
  log('========== 完成 ==========');
  log(`完成 ${done} 条，失败 ${fail} 条，被拦截 ${blocked} 条`);
  log(`结果已写入: ${path.resolve(OUTPUT)}`);
  if (failures.length) {
    log('失败明细（可重跑续传）：');
    failures.forEach(f => log(`  行${f.row} ${f.name}: ${f.err}`));
  }
}

// 抓取单个门店：搜索 → 定位 → 详情 → 提取
async function fetchOne(page, name, lat, lon) {
  // 1) 搜索页（带坐标定位）
  const q = encodeURIComponent(name);
  const searchUrl = `https://2gis.kg/bishkek/search/${q}?m=${lon},${lat},17z`;
  await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(5000);

  // 2) 检测是否被拦截
  const title = await page.title().catch(() => '');
  if (/блокирован|заблокирован/i.test(title)) return { blocked: true };
  const body = await page.locator('body').innerText().catch(() => '');
  if (/Обнаружена вредоносная|блокировала его/i.test(body)) return { blocked: true };

  // 3) 在结果列表里按名称+坐标定位真实门店
  const firmUrl = await pickFirm(page, name, lat, lon);
  if (!firmUrl) return {}; // 未找到候选门店

  // 4) 进详情页
  await page.goto(firmUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(4500);

  // 5) 点「Показать телефон」展开号码
  const showBtn = page.locator('text=Показать телефон').first();
  try {
    if (await showBtn.count()) { await showBtn.click({ timeout: 12000 }); await sleep(2000); }
  } catch (e) { /* 按钮不存在则直接读正文 */ }

  // 6) 提取联系方式
  const detailText = await page.locator('body').innerText().catch(() => '');
  const phone = extractPhone(detailText);

  // WhatsApp：优先 wa.me 链接，其次文本匹配
  let whatsapp = '';
  const waLinks = page.locator('a[href*="wa.me"]');
  const n = await waLinks.count().catch(() => 0);
  for (let i = 0; i < n; i++) {
    const href = await waLinks.nth(i).getAttribute('href').catch(() => '');
    const wa = waFromHref(href);
    if (wa) { whatsapp = wa; break; }
  }
  if (!whatsapp) {
    const waMatch = /(?:whatsapp|wa\.me)\s*[+\d][\d\s\-]{7,}/i.exec(detailText);
    if (waMatch) whatsapp = waMatch[0].replace(/whatsapp/i, '').trim();
  }

  // 网站：外部 http 链接（排除 2gis / yandex 内链）
  let website = '';
  const extLinks = page.locator('a[href^="http"]');
  const m = await extLinks.count().catch(() => 0);
  for (let i = 0; i < m; i++) {
    const href = await extLinks.nth(i).getAttribute('href').catch(() => '');
    if (href && !/2gis\.(kg|ru)|yandex|youtube|instagram\.com|facebook|wa\.me|mailto:/i.test(href)) {
      website = href.split(/[?#]/)[0]; break;
    }
  }

  // 邮箱：mailto 或正文含 @
  let email = '';
  const mailLinks = page.locator('a[href^="mailto:"]');
  const k = await mailLinks.count().catch(() => 0);
  if (k > 0) email = (await mailLinks.first().getAttribute('href')).replace(/^mailto:/i, '').split('?')[0];
  if (!email) {
    const em = /[\w.+-]+@[\w-]+\.[\w.]+/.exec(detailText);
    if (em) email = em[0];
  }

  return { phone, whatsapp, website, email, url: page.url(), blocked: false };
}

// 在搜索结果里挑出与目标名称+坐标最匹配的门店，返回其详情 URL
async function pickFirm(page, name, lat, lon) {
  // 等结果列表出现
  try { await page.waitForSelector('a[href*="/firm/"]', { timeout: 15000 }); } catch (e) { return null; }
  const links = page.locator('a[href*="/firm/"]');
  const total = await links.count().catch(() => 0);
  const target = normName(name);
  let best = null, bestScore = -Infinity;
  for (let i = 0; i < Math.min(total, 20); i++) {
    let href = '', txt = '';
    try {
      href = await links.nth(i).getAttribute('href').catch(() => '') || '';
      txt = await links.nth(i).innerText().catch(() => '') || '';
    } catch (e) { continue; }
    // 名称相似度
    const nt = normName(txt);
    let nameScore = 0;
    if (target && nt) {
      const t = target, n = nt;
      let common = 0;
      for (let ci = 0; ci < Math.min(t.length, n.length); ci++) if (t[ci] === n[ci]) common++;
      nameScore = common / Math.max(t.length, n.length, 1);
    }
    // 坐标距离（详情 URL 带 m=lon,lat）
    const c = parseUrlCoord(href.startsWith('http') ? href : 'https://2gis.kg' + href);
    let distPenalty = 0;
    if (c) distPenalty = distKm(lat, lon, c.lat, c.lon); // km
    // 得分：名称匹配为主，距离为辅（>0.5km 扣分）
    let score = nameScore * 100 - Math.min(distPenalty, 5) * 10;
    if (score > bestScore) { bestScore = score; best = href.startsWith('http') ? href : 'https://2gis.kg' + href; }
  }
  if (!best) return null;
  // 若最佳匹配名称太差（<0.3），仍返回让详情页尝试，但记录
  return best;
}

main().catch(e => { console.error('FATAL:', e); process.exit(1); });
