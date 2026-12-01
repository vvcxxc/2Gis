// 测试 catalog API 3.0（byid / 搜索）
const fs = require('fs');
const KEY = process.env.KEY || 'c7f1a769-c8a5-4636-b14d-d8c987808a12';
const BASE = 'https://catalog.api.2gis.ru/3.0/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36';
const out = [];
const log = (...a) => out.push(a.join(' '));

async function api(label, url, headers = {}) {
  try {
    const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json', ...headers } });
    const txt = await res.text();
    log(`\n[${label}] status=${res.status} len=${txt.length}`);
    log(txt.slice(0, 1500));
    try {
      const j = JSON.parse(txt);
      const items = j.result && j.result.items;
      if (items) {
        log('items 数: ' + items.length);
        for (const it of items.slice(0, 3)) {
          log('  ' + JSON.stringify({ id: it.id, name: it.name, address: it.address_name, point: it.point, phone: (it.contact_groups || []).map(g => g.contacts.map(c => c.type + ':' + c.value)).flat().slice(0, 6) }).slice(0, 700));
        }
      }
    } catch (e) { /* 非 JSON */ }
  } catch (e) { log(`\n[${label}] ERR ${e.message}`); }
}

(async () => {
  const fields = 'items.point,items.contact_groups,items.external_content,items.rubrics,items.address,items.adm_div,items.schedule,items.reviews';
  await api('byid', `${BASE}items/byid?id=70000001102665975&key=${KEY}&fields=${fields}`);
  await api('byid+ref', `${BASE}items/byid?id=70000001102665975&key=${KEY}&fields=${fields}`, { referer: 'https://2gis.kg/bishkek' });
  await api('search-q', `${BASE}items?q=${encodeURIComponent('Академия водителей')}&point=74.608899,42.847995&radius=3000&page_size=5&key=${KEY}&fields=${fields}&type=branch&locale=ru_KG`);
  fs.writeFileSync('_api.txt', out.join('\n'), 'utf8');
  console.log('done');
})();
