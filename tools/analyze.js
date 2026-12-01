// 用 exceljs 读表：子表、行数、去重、P 列链接分布
const path = require('path');
const ExcelJS = require(path.join(__dirname, '..', 'crawler', 'node_modules', 'exceljs'));
const fs = require('fs');

(async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(__dirname, '..', '2gis-places.xlsx'));
  const out = [];
  const log = (...a) => out.push(a.join(' '));
  log('子表: ' + wb.worksheets.map(w => `${w.name}(${w.rowCount}行)`).join(', '));
  const ws = wb.getWorksheet('全部');
  log('全部: rowCount=' + ws.rowCount + ' columnCount=' + ws.columnCount + ' 自动筛选=' + JSON.stringify(ws.autoFilter || null) + ' 冻结=' + JSON.stringify(ws.views || null));
  log('列宽: ' + JSON.stringify(ws.columns ? ws.columns.map(c => c.width) : null));
  log('样式样例 D2: ' + JSON.stringify(ws.getCell('D2').style || null) + ' | B2: ' + JSON.stringify(ws.getCell('B2').style || null));

  const keys = new Map(); const names = new Map(); const links = new Map(); const cities = new Map();
  let emptyAddr = 0;
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const name = String(row.getCell(1).value || '').trim();
    if (!name) continue;
    const lat = String(row.getCell(14).value || '').trim();
    const lon = String(row.getCell(13).value || '').trim();
    const city = String(row.getCell(2).value || '').trim();
    cities.set(city, (cities.get(city) || 0) + 1);
    keys.set(name + '|' + lat + '|' + lon, (keys.get(name + '|' + lat + '|' + lon) || 0) + 1);
    names.set(name, (names.get(name) || 0) + 1);
    const link = String(row.getCell(16).value || '').trim();
    links.set(link, (links.get(link) || 0) + 1);
    if (!String(row.getCell(3).value || '').trim()) emptyAddr++;
  }
  log('城市分布: ' + JSON.stringify([...cities]));
  log('唯一 名称+坐标 组合: ' + keys.size + '（总行 799）');
  log('重复最多的组合: ' + JSON.stringify([...keys].sort((a, b) => b[1] - a[1]).slice(0, 5)));
  log('唯一名称: ' + names.size);
  log('唯一链接: ' + links.size + '，重复最多的链接: ' + JSON.stringify([...links].sort((a, b) => b[1] - a[1]).slice(0, 5)));
  log('空地址行: ' + emptyAddr);
  // 各子表行数
  for (const w of wb.worksheets) {
    let n = 0;
    w.eachRow((row, i) => { if (i > 1 && row.getCell(1).value) n++; });
    log(`子表 ${w.name}: 数据行 ${n}`);
  }
  fs.writeFileSync(path.join(__dirname, '..', '_analyze.txt'), out.join('\n'), 'utf8');
  console.log('done');
})();
