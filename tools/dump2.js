// 定位 SSR JSON 所在的 script，并分析字段位置
const fs = require('fs');
const html = fs.readFileSync('_firm.html', 'utf8');
const out = [];
const log = (...a) => out.push(a.join(' '));

// 所有 script 标签范围
const scripts = [];
for (const m of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) {
  scripts.push({ start: m.index, textStart: m.index + m[0].indexOf('>') + 1, len: m[1].length, text: m[1], open: m[0].slice(0, 200) });
}
log('script 数量: ' + scripts.length);
const target = scripts.filter(s => s.text.includes('contact_groups'));
log('包含 contact_groups 的 script 数: ' + target.length);
for (const t of target) {
  log('\n--- script len=' + t.len + ' open=' + t.open.replace(/\s+/g, ' ').slice(0, 160));
  log('前 400: ' + t.text.slice(0, 400).replace(/\s+/g, ' '));
  log('后 200: ' + t.text.slice(-200).replace(/\s+/g, ' '));
  const iCg = t.text.indexOf('contact_groups');
  log('contact_groups 位置: ' + iCg);
  // 找该对象起点：回溯 "name":"Академия
  const iName = t.text.lastIndexOf('"name":"Академия', iCg);
  log('最近 name 位置: ' + iName + ' 片段: ' + (iName > 0 ? t.text.slice(iName - 300, iName + 120).replace(/\s+/g, ' ') : ''));
  const iPoint = t.text.indexOf('"point"', iCg - 20000);
  log('point 位置(相对): ' + iPoint + ' 片段: ' + (iPoint > 0 ? t.text.slice(iPoint, iPoint + 200) : ''));
  // 检查是否整段是 JSON
  const t0 = t.text.trim();
  log('以 { 开头且以 } 结尾: ' + (t0.startsWith('{') && t0.endsWith('}')));
  try { JSON.parse(t0); log('整段 JSON.parse 成功'); } catch (e) { log('JSON.parse 失败: ' + e.message.slice(0, 120)); }
}
fs.writeFileSync('_dump2.txt', out.join('\n'), 'utf8');
console.log('done');
