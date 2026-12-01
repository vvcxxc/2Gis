// -*- coding: utf-8 -*-
// 2GIS 联系方式补齐（无浏览器，纯 HTTP/SSR 解析）
// 读 2gis-places.xlsx → 按「名称 + 坐标」搜索定位门店 → 抓详情页 initialState
// → 提取 电话/WhatsApp/网站/邮箱 → 回填新 Excel。
// 支持断点续跑：crawler/_cache.json 缓存已处理结果，重跑自动跳过。
'use strict';

const path = require('path');
const fs = require('fs');
const ExcelJS = require('exceljs');
const tg = require('./lib/twogis.js');

const INPUT = process.env.INPUT || path.join(__dirname, '..', '2gis-places.xlsx');
const OUTPUT = process.env.OUTPUT || path.join(__dirname, '..', '2gis-places-completed.xlsx');
const CACHE = path.join(__dirname, '_cache.json');
const DELAY = parseInt(process.env.DELAY || '2500', 10);
const RETRY = parseInt(process.env.RETRY || '2', 10);
const LIMIT = parseInt(process.env.LIMIT || '0', 10); // 本次最多处理多少个唯一组合，0=全部
const FROM = parseInt(process.env.FROM || '0', 10);   // 从第几个唯一组合开始

// 列索引（1-based）。注意：源表 M 列标「经度」实为纬度、N 列标「纬度」实为经度。
const C = { name: 1, city: 2, addr: 3, phone: 4, whatsapp: 5, website: 6, email: 7, lat: 13, lon: 14, link: 16 };

function loadCache() {
  try { return JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch (e) { return {}; }
}
function saveCache(cache) {
  fs.writeFileSync(CACHE, JSON.stringify(cache, null, 0), 'utf8');
}

/** 搜索候选门店：多查询词尝试 */
async function searchCandidates(name, lat, lon) {
  const queries = [];
  const full = name.trim();
  if (full) queries.push(full);
  const beforeComma = full.split(',')[0].trim();
  if (beforeComma && beforeComma !== full) queries.push(beforeComma);
  const firstTwo = full.split(/\s+/).slice(0, 2).join(' ');
  if (firstTwo && !queries.includes(firstTwo)) queries.push(firstTwo);
  for (const q of queries) {
    const s = await tg.searchFirms(q, { lat, lon });
    if (s.blocked) continue;
    if (s.firms.length) return s.firms;
  }
  return [];
}

/** 在候选里挑与目标坐标/名称最匹配的 */
function pickBest(name, lat, lon, firms) {
  const scored = firms.map(f => {
    const ns = tg.nameSim(name, f.name);
    const d = (f.point && lat != null && lon != null) ? tg.distKm(lat, lon, f.point.lat, f.point.lon) : 999;
    return { f, ns, d, score: ns * 100 - Math.min(d, 10) * 6 };
  });
  const near = scored.filter(s => s.d <= 1.5).sort((a, b) => b.score - a.score);
  if (!near.length) return null;
  const best = near[0];
  if (best.d <= 0.8 || best.ns >= 0.4) return best;
  return null;
}

async function main() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(INPUT);
  const ws = wb.getWorksheet('全部');
  if (!ws) throw new Error('找不到「全部」子表');

  const cache = loadCache();
  const uniq = [];
  const uniqIndex = new Map();
  for (let r = 2; r <= ws.rowCount; r++) {
    const name = String(ws.getRow(r).getCell(C.name).value || '').trim();
    if (!name) continue;
    const lat = parseFloat(ws.getRow(r).getCell(C.lat).value);
    const lon = parseFloat(ws.getRow(r).getCell(C.lon).value);
    const key = `${name}|${lat}|${lon}`;
    if (!uniqIndex.has(key)) { uniqIndex.set(key, uniq.length); uniq.push({ key, name, lat, lon }); }
  }
  tg.log(`唯一组合 ${uniq.length} 个，缓存已有 ${Object.keys(cache).length} 个`);

  let processed = 0, hit = 0, noContact = 0, notFound = 0, blocked = 0;
  const startIdx = Math.max(0, FROM);
  const endIdx = LIMIT > 0 ? Math.min(uniq.length, startIdx + LIMIT) : uniq.length;

  for (let i = startIdx; i < endIdx; i++) {
    const u = uniq[i];
    if (cache[u.key]) continue;
    let res = { ok: false, reason: '' };
    for (let attempt = 0; attempt <= RETRY && !res.ok; attempt++) {
      try {
        const firms = await searchCandidates(u.name, u.lat, u.lon);
        if (!firms.length) { res = { ok: false, reason: '搜索无结果' }; break; }
        const best = pickBest(u.name, u.lat, u.lon, firms);
        if (!best) { res = { ok: false, reason: '无近距离匹配' }; break; }
        const g = await tg.getFirm(best.f.id);
        if (g.blocked || !g.data) { blocked++; if (attempt < RETRY) { await tg.sleep(DELAY * 2); continue; } res = { ok: false, reason: '详情页失败' }; break; }
        const c = tg.extractContacts(g.data);
        let d = 0;
        if (g.data.point && u.lat != null) d = tg.distKm(u.lat, u.lon, g.data.point.lat, g.data.point.lon);
        res = {
          ok: true, firmId: best.f.id, firmName: g.data.name, address: g.data.address_name, dist: +d.toFixed(3),
          phone: c.phoneDisplay || c.phoneRaw || '', whatsapp: c.whatsapp, website: c.website, email: c.email,
          link: `https://2gis.kg/bishkek/firm/${best.f.id}`,
          hasContact: !!(c.phone || c.website || c.email || c.whatsapp),
        };
        if (res.hasContact) hit++; else noContact++;
      } catch (e) {
        if (attempt < RETRY) { await tg.sleep(DELAY * 2); continue; }
        res = { ok: false, reason: '异常: ' + e.message };
      }
    }
    if (!res.ok) notFound++;
    cache[u.key] = res;
    saveCache(cache);
    processed++;
    const sample = res.ok ? (res.phone || res.whatsapp || res.website || res.email).slice(0, 28) : res.reason;
    tg.log(`[${processed}/${endIdx - startIdx}] ${u.name.slice(0, 38)} → ${res.ok ? (res.hasContact ? 'OK ' + sample : '无联系方式') : '失败(' + sample + ')'}`);
    await tg.sleep(DELAY);
  }

  tg.log(`本轮完成：有联系方式 ${hit} / 无联系方式 ${noContact} / 未匹配 ${notFound} / 详情页失败 ${blocked}`);

  // 原地回填（不重写工作簿结构，避免 Excel 报错）
  const { patchFromCache } = require('./lib/patcher.js');
  await patchFromCache(INPUT, OUTPUT, cache);
  tg.log('已写出 ' + OUTPUT);

  let total = 0, filledPhone = 0, filledAny = 0;
  for (let r = 2; r <= ws.rowCount; r++) {
    const name = String(ws.getRow(r).getCell(C.name).value || '').trim();
    if (!name) continue;
    total++;
    const lat = parseFloat(ws.getRow(r).getCell(C.lat).value);
    const lon = parseFloat(ws.getRow(r).getCell(C.lon).value);
    const c = cache[`${name}|${lat}|${lon}`];
    if (c && c.ok && (c.phone || '').trim()) filledPhone++;
    if (c && c.ok && (c.phone || c.whatsapp || c.website || c.email)) filledAny++;
  }
  tg.log(`覆盖率（全部子表）：电话 ${filledPhone}/${total}，任一联系方式 ${filledAny}/${total}`);
}

main().catch(e => { console.error('FATAL:', e); process.exit(1); });

