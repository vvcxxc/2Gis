// 在已保存的 2GIS 页面里找 SSR 数据 / 电话 / 内部接口线索
const fs = require('fs');
const out = [];
const log = (...a) => out.push(a.join(' '));

for (const f of ['_page_1.html', '_page_2.html', '_page_3.html']) {
  if (!fs.existsSync(f)) continue;
  const html = fs.readFileSync(f, 'utf8');
  log('\n=== ' + f + ' len=' + html.length);
  for (const kw of ['contact_groups', 'telephone', 'tel:', '"phone"', 'Показать телефон', 'firm/', 'api.2gis', 'window.__']) {
    const idx = html.indexOf(kw);
    log(`  "${kw}" 首次出现: ${idx}`);
    if (idx >= 0) log('    上下文: ' + html.slice(Math.max(0, idx - 160), idx + 260).replace(/\s+/g, ' '));
  }
  const firmIds = [...new Set([...html.matchAll(/firm\/(\d{10,20})/g)].map(m => m[1]))];
  log('  firm id 数量: ' + firmIds.length + ' 前几个: ' + firmIds.slice(0, 8).join(','));
}
fs.writeFileSync('_grep.txt', out.join('\n'), 'utf8');
console.log('done');
