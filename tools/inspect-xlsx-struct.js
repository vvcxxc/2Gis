// 检查原始 xlsx 内部结构 + sheet1.xml 单元格格式
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const file = path.join(__dirname, '..', '2gis-places.xlsx');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xlsx-inspect-'));
execFileSync('tar', ['-xf', path.resolve(file), '-C', dir], { stdio: 'pipe' });

const out = [];
const log = (...a) => out.push(a.join(' '));

function walk(d, prefix) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, prefix + e.name + '/');
    else {
      const sz = fs.statSync(p).size;
      if (sz < 200000) log(prefix + e.name + '  (' + sz + 'B)');
      else log(prefix + e.name + '  (' + sz + 'B, 大文件)');
    }
  }
}
log('=== 文件结构 ===');
walk(dir, '');

log('\n=== [Content_Types].xml ===');
try { log(fs.readFileSync(path.join(dir, '[Content_Types].xml'), 'utf8').slice(0, 2000)); } catch (e) { log('无: ' + e.message); }

log('\n=== workbook.xml.rels ===');
try { log(fs.readFileSync(path.join(dir, 'xl', '_rels', 'workbook.xml.rels'), 'utf8').slice(0, 2000)); } catch (e) { log('无'); }

log('\n=== workbook.xml ===');
try { log(fs.readFileSync(path.join(dir, 'xl', 'workbook.xml'), 'utf8').slice(0, 3000)); } catch (e) { log('无'); }

log('\n=== sheet1.xml 前 3000 字符 ===');
const s1 = fs.readFileSync(path.join(dir, 'xl', 'worksheets', 'sheet1.xml'), 'utf8');
log(s1.slice(0, 3000));
log('\n=== sheet1.xml 里 row 2 附近 ===');
const i = s1.indexOf('r="2"');
if (i >= 0) log(s1.slice(Math.max(0, i - 200), i + 1500));

fs.writeFileSync(path.join(__dirname, '..', '_xlsxstruct.txt'), out.join('\n'), 'utf8');
console.log('dir=' + dir);
