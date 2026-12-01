// 测试有效 firm 页 / contacts 页的 SSR 中是否直接带电话
const fs = require('fs');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36';
const out = [];
const log = (...a) => out.push(a.join(' '));

async function probe(u) {
  const res = await fetch(u, { headers: { 'user-agent': UA, 'accept-language': 'ru-RU,ru;q=0.9' } });
  const html = await res.text();
  log('\n=== ' + u + ' status=' + res.status + ' len=' + html.length + ' final=' + res.url);
  const tel = [...html.matchAll(/href="tel:([^"]+)"/g)].map(m => m[1]);
  log('  tel: 链接 ' + JSON.stringify([...new Set(tel)].slice(0, 8)));
  const ph = [...new Set([...html.matchAll(/\+996[\s\d\-()]{9,}/g)].map(m => m[0]))];
  log('  +996 文本 ' + JSON.stringify(ph.slice(0, 8)));
  for (const kw of ['Показать телефон', 'contact_groups', 'itemNotFound', 'whatsapp', 'mailto:']) {
    log(`  ${kw}: ${html.indexOf(kw)}`);
  }
  return html;
}

(async () => {
  const id = '70000001102665975';
  for (const u of [
    'https://2gis.kg/bishkek/firm/' + id,
    'https://2gis.kg/bishkek/firm/' + id + '/tab/contacts',
    'https://2gis.kg/bishkek/firm/' + id + '/tab/info'
  ]) {
    try { await probe(u); } catch (e) { log('ERR ' + u + ' ' + e.message); }
  }
  fs.writeFileSync('_firmprobe.txt', out.join('\n'), 'utf8');
  console.log('done');
})();
