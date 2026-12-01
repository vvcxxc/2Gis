// 小批量验证：搜索 → 匹配 → 抓详情 → 提取联系方式
const path = require('path');
const ExcelJS = require(path.join(__dirname, '..', 'crawler', 'node_modules', 'exceljs'));
const { log, sleep, searchFirms, getFirm, extractContacts, scoreCandidate } = require('../crawler/lib/twogis.js');
const fs = require('fs');

(async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(__dirname, '..', '2gis-places.xlsx'));
  const ws = wb.getWorksheet('全部');
  const out = [];
  const plog = (...a) => { out.push(a.join(' ')); log(...a); };

  // 收集唯一组合
  const seen = new Map();
  const uniq = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const name = String(ws.getRow(r).getCell(1).value || '').trim();
    if (!name) continue;
    const lat = parseFloat(ws.getRow(r).getCell(14).value);
    const lon = parseFloat(ws.getRow(r).getCell(13).value);
    const key = name + '|' + lat + '|' + lon;
    if (seen.has(key)) continue;
    seen.set(key, true);
    uniq.push({ name, lat, lon });
  }
  plog('唯一组合: ' + uniq.length);

  let ok = 0, noContact = 0, notFound = 0;
  const LIMIT = 15;
  for (let i = 0; i < Math.min(LIMIT, uniq.length); i++) {
    const t = uniq[i];
    plog(`\n[${i + 1}] ${t.name} (${t.lat},${t.lon})`);
    let done = false;
    for (let attempt = 0; attempt < 2 && !done; attempt++) {
      const s = await searchFirms(t.name, { lat: t.lat, lon: t.lon });
      if (s.blocked) { plog('  搜索被拦截/无 initialState，重试…'); await sleep(4000); continue; }
      const scored = s.firms.map(f => ({ f, ...scoreCandidate(t.name, t.lat, t.lon, f) })).sort((a, b) => b.score - a.score);
      if (!scored.length) { notFound++; plog('  搜索无结果'); done = true; break; }
      const best = scored[0];
      plog(`  候选 ${scored.length} 个，最佳: ${best.f.name} ns=${best.ns.toFixed(2)} d=${best.d.toFixed(2)}km id=${best.f.id}`);
      if (best.ns < 0.35 && best.d > 0.8) { notFound++; plog('  匹配度太低，跳过'); done = true; break; }
      const g = await getFirm(best.f.id);
      if (g.blocked || !g.data) { plog('  详情页失败/拦截，重试…'); await sleep(4000); continue; }
      const c = extractContacts(g.data);
      plog(`  详情: ${g.data.name} | ${g.data.address_name} | point=${JSON.stringify(g.data.point)}`);
      plog(`  联系方式: phone=${c.phoneDisplay || c.phoneRaw || ''} wa=${c.whatsapp} web=${c.website} email=${c.email} ig=${c.instagram} tg=${c.telegram}`);
      if (c.phone || c.website || c.email || c.whatsapp) ok++; else noContact++;
      done = true;
    }
    if (!done) { notFound++; plog('  多次重试后仍失败'); }
    await sleep(1500);
  }
  plog(`\n== 结果: 有联系方式 ${ok} / 无联系方式 ${noContact} / 未匹配 ${notFound} ==`);
  fs.writeFileSync(path.join(__dirname, '..', '_pilot.txt'), out.join('\n'), 'utf8');
  console.log('done');
})();
