const { searchFirms, getFirm } = require('../crawler/lib/twogis.js');
const fs = require('fs');
const out = [];
const log = (...a) => out.push(a.join(' '));

(async () => {
  const s1 = await searchFirms('Академия водителей', { lat: 42.847995, lon: 74.608899 });
  log('带 ?m= 的搜索:');
  for (const f of s1.firms) log('  ' + f.name + ' point=' + JSON.stringify(f.point));
  const s2 = await searchFirms('Академия водителей');
  log('不带 ?m= 的搜索:');
  for (const f of s2.firms) log('  ' + f.name + ' point=' + JSON.stringify(f.point));
  const g = await getFirm('70000001102665975');
  log('详情 point=' + JSON.stringify(g.data && g.data.point));
  fs.writeFileSync('_point.txt', out.join('\n'), 'utf8');
  console.log('done');
})();
