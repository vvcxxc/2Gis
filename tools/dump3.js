// 打印 __customcfg 附近的原始字符，确认引号形式
const fs = require('fs');
const html = fs.readFileSync('_dbg.html', 'utf8');
const i = html.indexOf('__customcfg');
console.log(JSON.stringify(html.slice(i - 120, i + 160)));
console.log('---');
console.log(JSON.stringify(html.slice(67700, 67860)));
console.log('--- chars:');
for (let k = 67740; k < 67780; k++) process.stdout.write(JSON.stringify(html[k]) + ' ');
console.log();
