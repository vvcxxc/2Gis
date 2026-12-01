// 针对 pilot 里失败的名称，试多种查询词
const { searchFirms } = require('../crawler/lib/twogis.js');
const fs = require('fs');
const out = [];
const log = (...a) => out.push(a.join(' '));

const cases = [
  ['Институт допуска к дорожному движению, автошкола №3', 74.590882, 42.842726],
  ['БиМ, автошкола', 74.639885, 42.886246],
  ['Автошкола', 74.589947, 42.842425],
];
const variants = {
  'Институт допуска к дорожному движению, автошкола №3': [
    'Институт допуска к дорожному движению, автошкола №3',
    'Институт допуска к дорожному движению',
    'автошкола №3',
    'допуска к дорожному движению №3',
  ],
  'БиМ, автошкола': ['БиМ, автошкола', 'БиМ автошкола', 'БиМ'],
  'Автошкола': ['Автошкола', 'автошкола'],
};

(async () => {
  for (const [name, lon, lat] of cases) {
    for (const q of variants[name]) {
      const s = await searchFirms(q, { lat, lon });
      log(`\nq="${q}" → ${s.firms.length} 个，blocked=${s.blocked}`);
      for (const f of s.firms.slice(0, 6)) log('   ' + f.id + ' | ' + f.name + ' | ' + JSON.stringify(f.point));
      await new Promise(r => setTimeout(r, 800));
    }
  }
  fs.writeFileSync('_variants.txt', out.join('\n'), 'utf8');
  console.log('done');
})();
