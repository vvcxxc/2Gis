// -*- coding: utf-8 -*-
// 抽检工具：
//   node audit.js             → 生成 抽检对照表.csv（每行的 2GIS 门店、距离、电话等）
//   node audit.js --verify 2 3 5 100 → 现场重新抓这些行的 2GIS 页面，比对电话是否一致
'use strict';

const path = require('path');
const fs = require('fs');
const ExcelJS = require('exceljs');
const tg = require('./lib/twogis.js');

const ROOT = path.join(__dirname, '..');
const OUTPUT = path.join(ROOT, '2gis-places-completed.xlsx');
const CACHE = path.join(__dirname, '_cache.json');
const C = { name: 1, phone: 4, whatsapp: 5, website: 6, email: 7, lat: 13, lon: 14, link: 16 };

function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function digits(s) { return String(s || '').replace(/\D/g, ''); }

(async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(OUTPUT);
  const ws = wb.getWorksheet('全部');
  const args = process.argv.slice(2);

  if (args[0] === '--verify') {
    const rows = args.slice(1).map(Number).filter(n => n > 0);
    let pass = 0, fail = 0, skip = 0;
    for (const r of rows) {
      const row = ws.getRow(r);
      const name = String(row.getCell(C.name).value || '').trim();
      const excelPhone = String(row.getCell(C.phone).value || '').trim();
      const link = String(row.getCell(C.link).value || '').trim();
      const id = (/firm\/(\d+)/.exec(link) || [])[1];
      if (!id) { console.log(`r${r} ${name} → 无 2GIS 链接（未匹配），跳过`); skip++; continue; }
      const g = await tg.getFirm(id);
      const contacts = ((g.data && g.data.contact_groups) || []).flatMap(x => x.contacts || []);
      const phones = contacts.filter(c => c.type === 'phone');
      const pagePhones = phones.map(c => c.value || c.text);
      const match = pagePhones.some(p => digits(p).slice(-9) === digits(excelPhone).slice(-9));
      console.log(`\nr${r} ${name}`);
      console.log(`  2GIS: ${link}`);
      console.log(`  门店名: ${g.data ? g.data.name : '(读取失败)'} | 页面电话: ${pagePhones.join(', ') || '(无)'}`);
      console.log(`  Excel电话: ${excelPhone || '(空)'} → ${match ? 'PASS ✅' : 'FAIL ❌'}`);
      console.log(`  页面原始片段: ${JSON.stringify(contacts.slice(0, 2))}`);
      if (match) pass++; else fail++;
      await tg.sleep(1200);
    }
    console.log(`\n抽检结果: PASS ${pass} / FAIL ${fail} / 跳过 ${skip}`);
    return;
  }

  // 生成抽检对照表
  const cache = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  const lines = ['行号,名称,匹配到的2GIS门店,坐标距离(km),电话,WhatsApp,网站,邮箱,2GIS链接'];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const name = String(row.getCell(C.name).value || '').trim();
    if (!name) continue;
    const lat = parseFloat(row.getCell(C.lat).value);
    const lon = parseFloat(row.getCell(C.lon).value);
    const c = cache[`${name}|${lat}|${lon}`] || {};
    lines.push([
      r, name, c.firmName || '', c.dist != null ? c.dist : '',
      row.getCell(C.phone).value || '', row.getCell(C.whatsapp).value || '',
      row.getCell(C.website).value || '', row.getCell(C.email).value || '',
      row.getCell(C.link).value || '',
    ].map(csvCell).join(','));
  }
  fs.writeFileSync(path.join(ROOT, '抽检对照表.csv'), '\uFEFF' + lines.join('\r\n'), 'utf8');
  console.log('已生成 抽检对照表.csv，共 ' + (lines.length - 1) + ' 行');
})();
