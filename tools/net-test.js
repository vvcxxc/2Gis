// 测试 2GIS 可达性和详情页是否含电话（用于判断能否在本机直连抓取）
const fs = require('fs');
const out = [];
const log = (...a) => out.push(a.join(' '));

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36';

async function tryUrl(label, url, opts = {}) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      headers: { 'user-agent': UA, 'accept-language': 'ru-RU,ru;q=0.9,en;q=0.8', ...(opts.headers || {}) },
      redirect: 'follow',
    });
    const text = await res.text();
    log(`\n[${label}] status=${res.status} len=${text.length} ${Date.now() - t0}ms url=${res.url}`);
    const phones = [...text.matchAll(/(?:\+996|0\d{2})[\s\-()\d]{7,}/g)].map(m => m[0]).slice(0, 10);
    log('  文本中疑似电话:', JSON.stringify(phones));
    const ld = /<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/i.exec(text);
    log('  LD-JSON:', ld ? ld[1].slice(0, 600).replace(/\s+/g, ' ') : '(无)');
    const wa = /wa\.me\/(\d+)/.exec(text);
    log('  wa.me:', wa ? wa[0] : '(无)');
    const mail = /[\w.+-]+@[\w-]+\.[\w.]{2,}/.exec(text);
    log('  邮箱候选:', mail ? mail[0] : '(无)');
    log('  片段:', text.replace(/\s+/g, ' ').slice(0, 300));
  } catch (e) {
    log(`\n[${label}] ERROR ${e.name}: ${e.message} (${Date.now() - t0}ms)`);
  }
}

(async () => {
  await tryUrl('firm-page', 'https://2gis.kg/bishkek/firm/70000001099737179');
  await tryUrl('home', 'https://2gis.kg/bishkek');
  // 2GIS 网页端内部 catalog API（公开前端 key，常见于网页请求）
  await tryUrl('catalog-api', `https://catalog.api.2gis.com/3.0/items/byid?id=70000001099737179&key=rubnbn3446&fields=items.point,items.contact_groups,items.external_content,items.rubrics`);
  fs.writeFileSync('_net.txt', out.join('\n'), 'utf8');
  console.log('done');
})();
