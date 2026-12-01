// 检查 xlsx 结构：子表、表头、样本行、各列填充率
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const file = process.argv[2] || '2gis-places.xlsx';
const out = process.argv[3] || '_inspect.txt';
const lines = [];
const log = (...a) => lines.push(a.join(' '));

function unzip(xlsx) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xlsx-'));
  execFileSync('tar', ['-xf', path.resolve(xlsx), '-C', dir], { stdio: 'pipe' });
  return dir;
}

function decodeXml(s) {
  return s
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function textOf(xml) {
  // 取 <t> 内容（富文本会有多个 t）
  let s = '';
  const re = /<t[^>]*>([\s\S]*?)<\/t>/g;
  let m;
  while ((m = re.exec(xml))) s += decodeXml(m[1]);
  return s;
}

function parseShared(dir) {
  const p = path.join(dir, 'xl', 'sharedStrings.xml');
  if (!fs.existsSync(p)) return [];
  const xml = fs.readFileSync(p, 'utf8');
  const items = [];
  const re = /<si>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = re.exec(xml))) items.push(textOf(m[1]));
  return items;
}

function parseRows(xml, shared) {
  const rows = new Map();
  const rowRe = /<row[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  while ((rm = rowRe.exec(xml))) {
    const r = parseInt(rm[1], 10);
    const cells = new Map();
    const cellRe = /<c([^>]*)>([\s\S]*?)<\/c>|<c([^>]*)\/>/g;
    let cm;
    while ((cm = cellRe.exec(rm[2]))) {
      const attrs = cm[1] || cm[3] || '';
      const body = cm[2] || '';
      const ref = /r="([A-Z]+)\d+"/.exec(attrs);
      if (!ref) continue;
      const type = /t="([^"]+)"/.exec(attrs);
      let v = '';
      if (type && type[1] === 's') {
        const idx = /<v>(\d+)<\/v>/.exec(body);
        if (idx) v = shared[parseInt(idx[1], 10)] || '';
      } else if (type && type[1] === 'inlineStr') {
        v = textOf(body);
      } else {
        const vv = /<v>([\s\S]*?)<\/v>/.exec(body);
        if (vv) v = decodeXml(vv[1]);
      }
      if (v !== '') cells.set(ref[1], v);
    }
    rows.set(r, cells);
  }
  return rows;
}

function colToNum(c) { let n = 0; for (const ch of c) n = n * 26 + (ch.charCodeAt(0) - 64); return n; }
function numToCol(n) { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }

const dir = unzip(file);
log('解压目录:', dir);
const wb = fs.readFileSync(path.join(dir, 'xl', 'workbook.xml'), 'utf8');
const relsXml = fs.readFileSync(path.join(dir, 'xl', '_rels', 'workbook.xml.rels'), 'utf8');
const rels = {};
for (const m of relsXml.matchAll(/<Relationship[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"[^>]*\/>/g)) rels[m[1]] = m[2];

const sheets = [...wb.matchAll(/<sheet[^>]*name="([^"]+)"[^>]*r:id="([^"]+)"[^>]*\/>/g)];
log('子表数:', sheets.length);
const shared = parseShared(dir);
log('共享字符串数:', shared.length);

const wanted = process.env.SHEET || '';
for (const s of sheets) {
  const name = decodeXml(s[1]);
  let target = rels[s[2]] || '';
  target = target.replace(/^\/?xl\//, '').replace(/^\//, '');
  const p = path.join(dir, 'xl', target);
  if (!fs.existsSync(p)) { log('  [缺失]', name, target); continue; }
  const xml = fs.readFileSync(p, 'utf8');
  const rows = parseRows(xml, shared);
  log('\n===== 子表:', name, '| 文件:', target, '| 行数:', rows.size, '=====');
  if (wanted && name !== wanted) continue;
  const headerRow = rows.get(1) || new Map();
  const maxCol = Math.max(0, ...[...rows.values()].flatMap(c => [...c.keys()].map(colToNum)));
  log('表头:' , [...Array(maxCol)].map((_, i) => `${numToCol(i + 1)}=${headerRow.get(numToCol(i + 1)) || ''}`).join(' | '));
  const filled = new Array(maxCol + 1).fill(0);
  let dataRows = 0;
  for (const [r, cells] of rows) {
    if (r === 1) continue;
    if (cells.size === 0) continue;
    dataRows++;
    for (const [col, v] of cells) if (String(v).trim() !== '') filled[colToNum(col)]++;
  }
  log('数据行数:', dataRows);
  log('各列非空计数:', [...Array(maxCol)].map((_, i) => `${numToCol(i + 1)}(${headerRow.get(numToCol(i + 1)) || ''})=${filled[i + 1]}`).join(' | '));
  const show = Math.min(8, rows.size);
  log('\n前 ' + show + ' 行原样:');
  for (let r = 1; r <= show; r++) {
    const cells = rows.get(r);
    if (!cells) continue;
    log('r' + r + ': ' + [...Array(maxCol)].map((_, i) => {
      const v = cells.get(numToCol(i + 1)) || '';
      return v.length > 90 ? v.slice(0, 90) + '…' : v;
    }).join(' | '));
  }
}
fs.writeFileSync(out, lines.join('\n'), 'utf8');
console.log('WROTE ' + out);
