// 解析 2GIS SSR 的 __customcfg JSON：门店页 & 搜索页
const fs = require('fs');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36';
const out = [];
const log = (...a) => out.push(a.join(' '));

// 提取 JSON.parse('...') 中的字符串并反转义
function extractCustomCfg(html) {
  const marker = "JSON.parse('";
  const anchor = html.indexOf('__customcfg');
  if (anchor < 0) return null;
  const i = html.indexOf(marker, anchor);
  if (i < 0) return null;
  let j = i + marker.length, raw = '';
  while (j < html.length) {
    const ch = html[j];
    if (ch === '\\') { raw += html.slice(j, j + 2); j += 2; continue; }
    if (ch === "'" && html[j + 1] === ')') break;
    raw += ch; j++;
  }
  // 单次扫描反转义（避免多次 replace 互相破坏）
  let unescaped = '';
  for (let k = 0; k < raw.length; k++) {
    const ch = raw[k];
    if (ch !== '\\') { unescaped += ch; continue; }
    const nx = raw[++k];
    switch (nx) {
      case 'n': unescaped += '\n'; break;
      case 'r': unescaped += '\r'; break;
      case 't': unescaped += '\t'; break;
      case 'b': unescaped += '\b'; break;
      case 'f': unescaped += '\f'; break;
      case 'u': unescaped += String.fromCharCode(parseInt(raw.slice(k + 1, k + 5), 16)); k += 4; break;
      case 'x': unescaped += String.fromCharCode(parseInt(raw.slice(k + 1, k + 3), 16)); k += 2; break;
      default: unescaped += nx;
    }
  }
  try { return JSON.parse(unescaped); } catch (e) { return { __error: e.message, sample: unescaped.slice(0, 400) }; }
}

function walk(obj, path, hit, depth = 0) {
  if (depth > 8 || !obj || typeof obj !== 'object') return;
  if (!Array.isArray(obj) && Array.isArray(obj.contact_groups)) hit.push({ path, obj });
  for (const k of Object.keys(obj)) walk(obj[k], path + '.' + k, hit, depth + 1);
}

(async () => {
  const res = await fetch('https://2gis.kg/bishkek/firm/70000001102665975', { headers: { 'user-agent': UA, 'accept-language': 'ru-RU,ru;q=0.9' } });
  const html = await res.text();
  log('status=' + res.status + ' len=' + html.length);
  for (const kw of ['__customcfg', 'contact_groups', 'JSON.parse(', 'Показать телефон', 'BotGuard', 'captcha']) log('  含 ' + kw + ': ' + html.indexOf(kw));
  const cfg = extractCustomCfg(html);
  if (!cfg) {
    log('未找到 __customcfg');
    fs.writeFileSync('_dbg.html', html);
    fs.writeFileSync('_extract.txt', out.join('\n'), 'utf8');
    return;
  }
  log('顶层 keys: ' + Object.keys(cfg).join(', '));
  const hits = [];
  walk(cfg, '', hits);
  log('含 contact_groups 的对象数: ' + hits.length);
  for (const h of hits) {
    const o = h.obj;
    log('\npath=' + h.path);
    log('keys=' + Object.keys(o).join(','));
    log('name=' + o.name + ' | name_ex=' + JSON.stringify(o.name_ex || '') + ' | address=' + (o.address_name || o.address) + ' | id=' + (o.id || o.branch_id) + ' | org=' + (o.org ? o.org.id : ''));
    log('point=' + JSON.stringify(o.point));
    log('contact_groups=' + JSON.stringify(o.contact_groups));
    if (o.external_content) log('external_content types=' + [...new Set(o.external_content.map(e => e.type))].join(','));
  }
  // 搜索页
  const rs = await fetch('https://2gis.kg/bishkek/search/' + encodeURIComponent('Академия водителей'), { headers: { 'user-agent': UA, 'accept-language': 'ru-RU,ru;q=0.9' } });
  const shtml = await rs.text();
  const scfg = extractCustomCfg(shtml);
  log('\n\n### 搜索页顶层 keys: ' + (scfg ? Object.keys(scfg).join(', ') : 'null'));
  if (scfg) {
    const arrs = [];
    (function find(o, p, d) {
      if (d > 8 || !o || typeof o !== 'object') return;
      for (const k of Object.keys(o)) {
        if (Array.isArray(o[k]) && o[k][0] && typeof o[k][0] === 'object' && ('name' in o[k][0])) arrs.push({ path: p + '.' + k, len: o[k].length, sampleKeys: Object.keys(o[k][0]) });
        find(o[k], p + '.' + k, d + 1);
      }
    })(scfg, '', 0);
    log('候选结果数组: ' + JSON.stringify(arrs.slice(0, 10), null, 1));
    const first = arrs.find(a => a.len > 1) || arrs[0];
    if (first) {
      const get = (p) => p.split('.').slice(1).reduce((o, k) => (o ? o[k] : null), scfg);
      const arr = get(first.path) || [];
      log('\n结果样例(' + first.path + '):');
      for (const it of arr.slice(0, 5)) log('  ' + JSON.stringify({ id: it.id, name: it.name, address: it.address_name, point: it.point, type: it.type }).slice(0, 400));
    }
  }
  fs.writeFileSync('_extract.txt', out.join('\n'), 'utf8');
  console.log('done');
})();
