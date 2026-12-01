// 解析 initialState：门店页 & 搜索页结构
const fs = require('fs');
const { extractJsonParse, fetchText } = require('./lib/ssr.js');
const out = [];
const log = (...a) => out.push(a.join(' '));

function walk(obj, path, hit, depth = 0) {
  if (depth > 9 || !obj || typeof obj !== 'object') return;
  if (!Array.isArray(obj) && Array.isArray(obj.contact_groups)) hit.push({ path, obj });
  for (const k of Object.keys(obj)) walk(obj[k], path + '.' + k, hit, depth + 1);
}

(async () => {
  const firm = await fetchText('https://2gis.kg/bishkek/firm/70000001102665975');
  const st = extractJsonParse(firm.text, 'initialState');
  log('firm status=' + firm.status + ' state=' + (st ? 'ok' : 'null'));
  log('顶层 keys: ' + Object.keys(st || {}).join(', '));
  const hits = [];
  walk(st, '', hits);
  log('含 contact_groups 的对象: ' + hits.length);
  for (const h of hits) {
    const o = h.obj;
    log('\n--- path=' + h.path);
    log('keys: ' + Object.keys(o).join(','));
    log('id=' + o.id + ' name=' + o.name + ' address_name=' + o.address_name + ' point=' + JSON.stringify(o.point));
    log('contact_groups: ' + JSON.stringify(o.contact_groups));
    log('external_content types: ' + JSON.stringify((o.external_content || []).map(e => e.type + ':' + (e.url || ''))).slice(0, 500));
    log('links/website 字段: ' + JSON.stringify({ website: o.website, email: o.email, links: o.links }));
  }

  const search = await fetchText('https://2gis.kg/bishkek/search/' + encodeURIComponent('Академия водителей'));
  const ss = extractJsonParse(search.text, 'initialState');
  log('\n\n### 搜索页 state=' + (ss ? 'ok' : 'null') + ' keys=' + Object.keys(ss || {}).join(', '));
  // 找 items 数组
  const arrs = [];
  (function f(o, p, d) {
    if (d > 8 || !o || typeof o !== 'object') return;
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (Array.isArray(v) && v.length && v[0] && typeof v[0] === 'object' && ('name' in v[0]) && ('id' in v[0])) {
        arrs.push({ path: p + '.' + k, len: v.length, keys: Object.keys(v[0]) });
      }
      f(v, p + '.' + k, d + 1);
    }
  })(ss, '', 0);
  log('候选数组: ' + JSON.stringify(arrs.slice(0, 12), null, 1));
  const a = arrs.sort((x, y) => y.len - x.len)[0];
  if (a) {
    const arr = a.path.split('.').slice(1).reduce((o, k) => o[k], ss);
    log('\n最大数组 path=' + a.path + ' len=' + a.len);
    for (const it of arr.slice(0, 5)) log('  ' + JSON.stringify({ id: it.id, name: it.name, address_name: it.address_name, point: it.point, type: it.type, is_branch: it.is_branch }).slice(0, 400));
  }
  fs.writeFileSync('_state.txt', out.join('\n'), 'utf8');
  console.log('done');
})();
