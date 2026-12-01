// 保存有效门店页，导出 SSR 中 contact_groups 前后内容 & 搜索页结果结构
const fs = require('fs');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36';
const out = [];
const log = (...a) => out.push(a.join(' '));

async function get(u) {
  const res = await fetch(u, { headers: { 'user-agent': UA, 'accept-language': 'ru-RU,ru;q=0.9' } });
  return { status: res.status, url: res.url, html: await res.text() };
}

function around(html, idx, before, after) {
  return html.slice(Math.max(0, idx - before), idx + after).replace(/\s+/g, ' ');
}

(async () => {
  const firm = await get('https://2gis.kg/bishkek/firm/70000001102665975');
  fs.writeFileSync('_firm.html', firm.html);
  log('firm len=' + firm.html.length);
  let i = firm.html.indexOf('contact_groups');
  log('\n[contact_groups 上下文]\n' + around(firm.html, i, 400, 1400));

  i = firm.html.indexOf('Показать телефон');
  log('\n[Показать телефон 上下文]\n' + around(firm.html, i, 500, 500));

  for (const kw of ['"point"', '"lat"', '"lon"', 'mailto', 'wa.me', 'instagram', 'website']) {
    log(`\n[${kw}] idx=${firm.html.indexOf(kw)}`);
  }

  const search = await get('https://2gis.kg/bishkek/search/' + encodeURIComponent('Академия водителей'));
  fs.writeFileSync('_search.html', search.html);
  log('\nsearch status=' + search.status + ' len=' + search.html.length + ' url=' + search.url);
  const ids = [...new Set([...search.html.matchAll(/\/firm\/(\d{10,20})/g)].map(m => m[1]))];
  log('search firm ids: ' + ids.slice(0, 20).join(','));
  i = search.html.indexOf('/firm/' + ids[0]);
  log('\n[搜索结果卡片上下文]\n' + around(search.html, i, 300, 2500));
  fs.writeFileSync('_dump.txt', out.join('\n'), 'utf8');
  console.log('done');
})();
