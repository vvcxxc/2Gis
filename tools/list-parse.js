// 列出页面内所有 `xxx = JSON.parse('...')`，找出包含 contact_groups 的那个
const fs = require('fs');
const html = fs.readFileSync('_firm.html', 'utf8');
const out = [];
const re = /([A-Za-z_$][\w$.]*)\s*=\s*JSON\.parse\('/g;
let m;
while ((m = re.exec(html))) {
  const start = m.index + m[0].length;
  let j = start;
  while (j < html.length) {
    if (html[j] === '\\') { j += 2; continue; }
    if (html[j] === "'" && html[j + 1] === ')') break;
    j++;
  }
  const raw = html.slice(start, j);
  out.push(`name=${m[1]} at=${m.index} len=${raw.length} hasContact=${raw.includes('contact_groups')} hasFirm=${raw.includes('itemNotFound')}`);
}
fs.writeFileSync('_parse-list.txt', out.join('\n'), 'utf8');
console.log(out.length + ' found');
