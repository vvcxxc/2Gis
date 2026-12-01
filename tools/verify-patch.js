// 验证 patch 后的 xlsx：zip 结构一致 + exceljs 可读 + 联系方式正确 + 非联系列一致
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const ExcelJS = require(path.join(__dirname, '..', 'crawler', 'node_modules', 'exceljs'));

const ROOT = path.join(__dirname, '..');
const ORIG = path.join(ROOT, '2gis-places.xlsx');
const OUT = path.join(ROOT, '2gis-places-completed.xlsx');
const out = [];
const log = (...a) => out.push(a.join(' '));

function listZip(zipPath) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v-'));
  execFileSync('tar', ['-xf', zipPath, '-C', dir], { stdio: 'pipe' });
  const files = [];
  (function walk(d, p) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      const rel = p ? p + '/' + e.name : e.name;
      if (e.isDirectory()) walk(full, rel);
      else files.push(rel + ':' + fs.statSync(full).size);
    }
  })(dir, '');
  fs.rmSync(dir, { recursive: true, force: true });
  return files.sort();
}

(async () => {
  const lo = listZip(ORIG);
  const ln = listZip(OUT);
  log('原 zip 部件数: ' + lo.length + '，新 zip 部件数: ' + ln.length);
  const missing = lo.filter(f => !ln.includes(f));
  const extra = ln.filter(f => !lo.includes(f));
  log('缺失部件: ' + JSON.stringify(missing));
  log('多余部件: ' + JSON.stringify(extra));

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(OUT);
  log('\n子表: ' + wb.worksheets.map(w => w.name + '(' + w.rowCount + '行)').join(', '));
  const C = { name: 1, phone: 4, whatsapp: 5, website: 6, email: 7, lat: 13, lon: 14, link: 16 };
  const ws = wb.getWorksheet('全部');
  let phone = 0, any = 0, total = 0;
  for (let r = 2; r <= ws.rowCount; r++) {
    if (!String(ws.getRow(r).getCell(1).value || '').trim()) continue;
    total++;
    if (String(ws.getRow(r).getCell(C.phone).value || '').trim()) phone++;
    if ([C.phone, C.whatsapp, C.website, C.email].some(k => String(ws.getRow(r).getCell(k).value || '').trim())) any++;
  }
  log('全部子表：电话 ' + phone + '/' + total + '，任一 ' + any + '/' + total);
  log('\n抽样:');
  for (let r = 2; r <= 9; r++) {
    const row = ws.getRow(r);
    log('  r' + r + ' ' + String(row.getCell(1).value || '').slice(0, 40) + ' | D=' + String(row.getCell(4).value || '') + ' | E=' + String(row.getCell(5).value || '') + ' | F=' + String(row.getCell(6).value || '') + ' | P=' + String(row.getCell(16).value || '').slice(0, 40));
  }

  // 非联系列一致性
  const wa = new ExcelJS.Workbook();
  await wa.xlsx.readFile(ORIG);
  const wso = wa.getWorksheet('全部');
  let diffs = 0;
  for (let r = 1; r <= wso.rowCount; r++) {
    for (const c of [1, 2, 3, 8, 9, 10, 11, 12, 13, 14, 15, 17]) {
      const va = String(wso.getRow(r).getCell(c).value || '').trim();
      const vb = String(ws.getRow(r).getCell(c).value || '').trim();
      if (va !== vb) { if (diffs < 10) log(`  差异 r${r} c${c}: [${va.slice(0, 40)}] vs [${vb.slice(0, 40)}]`); diffs++; }
    }
  }
  log('非联系列差异总数: ' + diffs);

  fs.writeFileSync(path.join(ROOT, '_verify2.txt'), out.join('\n'), 'utf8');
  console.log('done');
})();
