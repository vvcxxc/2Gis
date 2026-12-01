// 验证输出 xlsx：子表覆盖、抽样、未匹配行清单
const path = require('path');
const ExcelJS = require(path.join(__dirname, '..', 'crawler', 'node_modules', 'exceljs'));
const fs = require('fs');

(async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(__dirname, '..', '2gis-places-completed.xlsx'));
  const out = [];
  const log = (...a) => out.push(a.join(' '));
  log('子表: ' + wb.worksheets.map(w => `${w.name}(${w.rowCount}行)`).join(', '));
  const C = { name: 1, phone: 4, whatsapp: 5, website: 6, email: 7, lat: 13, lon: 14, link: 16 };

  for (const w of wb.worksheets) {
    if (w.name === '其他') continue;
    let total = 0, phone = 0, any = 0;
    for (let r = 2; r <= w.rowCount; r++) {
      const n = String(w.getRow(r).getCell(1).value || '').trim();
      if (!n) continue;
      total++;
      if (String(w.getRow(r).getCell(C.phone).value || '').trim()) phone++;
      const a = [C.phone, C.whatsapp, C.website, C.email].some(k => String(w.getRow(r).getCell(k).value || '').trim());
      if (a) any++;
    }
    log(`子表「${w.name}」: 电话 ${phone}/${total}，任一 ${any}/${total}`);
  }

  // 抽样前 8 行
  const ws = wb.getWorksheet('全部');
  log('\n抽样（全部子表前 8 行）:');
  for (let r = 2; r <= 9; r++) {
    const name = String(ws.getRow(r).getCell(C.name).value || '').trim();
    const phone = String(ws.getRow(r).getCell(C.phone).value || '').trim();
    const wa = String(ws.getRow(r).getCell(C.whatsapp).value || '').trim();
    const web = String(ws.getRow(r).getCell(C.website).value || '').trim();
    const email = String(ws.getRow(r).getCell(C.email).value || '').trim();
    log(`  r${r} ${name.slice(0, 45)} | 电话=${phone || '-'} | WA=${wa || '-'} | 网站=${web || '-'} | 邮箱=${email || '-'}`);
  }

  // 未匹配/无联系方式行清单
  const miss = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const name = String(ws.getRow(r).getCell(C.name).value || '').trim();
    if (!name) continue;
    const any = [C.phone, C.whatsapp, C.website, C.email].some(k => String(ws.getRow(r).getCell(k).value || '').trim());
    if (!any) miss.push(`r${r} ${name} (${ws.getRow(r).getCell(C.lat).value},${ws.getRow(r).getCell(C.lon).value})`);
  }
  log(`\n未回填任何联系方式的唯一行共 ${miss.length} 条：`);
  for (const m of miss) log('  ' + m);
  fs.writeFileSync(path.join(__dirname, '..', '_verify.txt'), out.join('\n'), 'utf8');
  console.log('done');
})();
