// 抽样：直接抓 P 列链接里的 firm id，看联系方式字段类型
const path = require('path');
const ExcelJS = require(path.join(__dirname, '..', 'crawler', 'node_modules', 'exceljs'));
const { extractJsonParse, fetchText } = require('./lib/ssr.js');
const fs = require('fs');

function entityOf(state) {
  const prof = state && state.data && state.data.entity && state.data.entity.profile;
  if (!prof) return null;
  const id = Object.keys(prof)[0];
  return prof[id] && prof[id].data || null;
}

(async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(__dirname, '..', '2gis-places.xlsx'));
  const ws = wb.getWorksheet('全部');
  const out = [];
  const log = (...a) => out.push(a.join(' '));
  const rows = [];
  for (let r = 2; r <= ws.rowCount && rows.length < 12; r++) {
    const name = String(ws.getRow(r).getCell(1).value || '').trim();
    const link = String(ws.getRow(r).getCell(16).value || '').trim();
    const id = (/firm\/(\d+)/.exec(link) || [])[1];
    if (!id) continue;
    rows.push({ r, name, id, lat: parseFloat(ws.getRow(r).getCell(14).value), lon: parseFloat(ws.getRow(r).getCell(13).value) });
  }
  for (const row of rows) {
    const t0 = Date.now();
    const res = await fetchText('https://2gis.kg/bishkek/firm/' + row.id);
    const st = extractJsonParse(res.text, 'initialState');
    const d = entityOf(st);
    log(`\n[r${row.r}] ${row.name}`);
    log(`  id=${row.id} status=${res.status} ${Date.now() - t0}ms 命中=${!!d} ${d ? 'name=' + d.name + ' | point=' + JSON.stringify(d.point) : ''}`);
    if (d) {
      const types = (d.contact_groups || []).flatMap(g => (g.contacts || []).map(c => c.type));
      log('  contact types: ' + types.join(','));
      const show = (d.contact_groups || []).flatMap(g => (g.contacts || []).map(c => `${c.type}=${c.value || c.text}`));
      log('  contacts: ' + show.join(' | ').slice(0, 500));
      log('  attribute_groups: ' + (d.attribute_groups || []).map(g => g.name + ':' + (g.attributes || []).map(a => a.name).join('/')).join(' ; ').slice(0, 300));
    }
    await new Promise(r => setTimeout(r, 1200));
  }
  fs.writeFileSync(path.join(__dirname, '..', '_sample.txt'), out.join('\n'), 'utf8');
  console.log('done');
})();
