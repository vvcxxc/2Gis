// 对比原表与结果表：确保除联系方式外的所有列数据未丢失
const path = require('path');
const ExcelJS = require(path.join(__dirname, '..', 'crawler', 'node_modules', 'exceljs'));
const fs = require('fs');

(async () => {
  const a = new ExcelJS.Workbook();
  await a.xlsx.readFile(path.join(__dirname, '..', '2gis-places.xlsx'));
  const b = new ExcelJS.Workbook();
  await b.xlsx.readFile(path.join(__dirname, '..', '2gis-places-completed.xlsx'));
  const out = [];
  const log = (...x) => out.push(x.join(' '));

  const wa = a.getWorksheet('全部');
  const wb = b.getWorksheet('全部');
  log('行数: 原=' + wa.rowCount + ' 新=' + wb.rowCount);
  log('列数: 原=' + wa.columnCount + ' 新=' + wb.columnCount);

  let diffs = 0;
  const C = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  for (let r = 1; r <= wa.rowCount; r++) {
    for (const c of C) {
      const va = String(wa.getRow(r).getCell(c).value || '');
      const vb = String(wb.getRow(r).getCell(c).value || '');
      // 联系方式列(4-7)与链接列(16)允许变化
      if (c >= 4 && c <= 7) continue;
      if (c === 16) continue;
      if (va.trim() !== vb.trim()) {
        if (diffs < 20) log(`差异 r${r} col${c}: 原[${va.slice(0, 60)}] 新[${vb.slice(0, 60)}]`);
        diffs++;
      }
    }
  }
  log('非联系方式列差异总数: ' + diffs);

  // 检查子表数量与名称
  log('子表: 原=' + a.worksheets.map(w => w.name).join(',') + ' | 新=' + b.worksheets.map(w => w.name).join(','));
  fs.writeFileSync(path.join(__dirname, '..', '_diff.txt'), out.join('\n'), 'utf8');
  console.log('done');
})();
