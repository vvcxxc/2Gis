// 抓取 2GIS 页面并查找内部 API 配置（key / endpoint）
const fs = require('fs');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36';
const out = [];
const log = (...a) => out.push(a.join(' '));

(async () => {
  const urls = [
    'https://2gis.kg/bishkek',
    'https://2gis.kg/bishkek/firm/70000001099737179',
    'https://2gis.kg/bishkek/search/%D0%B0%D0%B2%D1%82%D0%BE%D1%88%D0%BA%D0%BE%D0%BB%D0%B0'
  ];
  for (const u of urls) {
    try {
      const res = await fetch(u, { headers: { 'user-agent': UA, 'accept-language': 'ru-RU,ru;q=0.9' } });
      const html = await res.text();
      log('\n=== ' + u + ' status=' + res.status + ' len=' + html.length);
      const keys = new Set();
      for (const m of html.matchAll(/(?:api[_-]?key|apikey|key)["']?\s*[:=]\s*["']([A-Za-z0-9]{6,40})["']/gi)) keys.add(m[1]);
      for (const m of html.matchAll(/\b(ru[a-z]{2,6}\d{4,6})\b/g)) keys.add(m[1]);
      log('  key 候选: ' + [...keys].slice(0, 40).join(', '));
      const hosts = new Set();
      for (const m of html.matchAll(/https?:\\?\/\\?\/([a-z0-9.\-]*2gis[a-z0-9.\-]*)/gi)) hosts.add(m[1]);
      log('  2gis 主机: ' + [...hosts].join(', '));
      const cfg = /window\.__[A-Z_]+__\s*=\s*(\{[\s\S]{0,800}?\});/.exec(html);
      if (cfg) log('  全局配置片段: ' + cfg[1].replace(/\s+/g, ' ').slice(0, 600));
      fs.writeFileSync('_page_' + (urls.indexOf(u) + 1) + '.html', html);
    } catch (e) {
      log('\n=== ' + u + ' ERROR ' + e.message);
    }
  }
  fs.writeFileSync('_probe.txt', out.join('\n'), 'utf8');
  console.log('done');
})();
