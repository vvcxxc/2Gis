// 搜索页 initialState 是否直接带 contact_groups？逐个 profile 打印
const fs = require('fs');
const { extractJsonParse, fetchText } = require('./lib/ssr.js');
const out = [];
const log = (...a) => out.push(a.join(' '));

(async () => {
  const queries = ['Академия водителей', 'Форсаж автошкола', 'Gree магазин'];
  for (const q of queries) {
    const r = await fetchText('https://2gis.kg/bishkek/search/' + encodeURIComponent(q));
    const st = extractJsonParse(r.text, 'initialState');
    log('\n=== q=' + q + ' status=' + r.status);
    const prof = st && st.data && st.data.entity && st.data.entity.profile;
    if (!prof) { log('  无 profile'); continue; }
    const ids = Object.keys(prof);
    log('  profile 数: ' + ids.length);
    for (const id of ids) {
      const d = prof[id] && prof[id].data;
      if (!d) continue;
      const cg = d.contact_groups || [];
      const flat = cg.flatMap(g => (g.contacts || []).map(c => c.type + '=' + (c.value || c.text)));
      log('  [' + id + '] ' + d.name + ' | ' + d.address_name + ' | point=' + JSON.stringify(d.point));
      log('       contacts: ' + (flat.length ? flat.join(' ; ').slice(0, 400) : '(无)'));
      log('       ext: ' + (d.external_content || []).map(e => e.type).join(','));
    }
    // search 结果里 id 顺序
    log('  search keys: ' + Object.keys(st.data.search && st.data.search.profile || {}).join(','));
  }
  fs.writeFileSync('_searchstate.txt', out.join('\n'), 'utf8');
  console.log('done');
})();
