// 2GIS 页面 SSR 解析工具
'use strict';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36';

/** 单次扫描反转义 JS 单引号字符串字面量 */
function unescapeJsString(raw) {
  let s = '';
  for (let k = 0; k < raw.length; k++) {
    const ch = raw[k];
    if (ch !== '\\') { s += ch; continue; }
    const nx = raw[++k];
    switch (nx) {
      case 'n': s += '\n'; break;
      case 'r': s += '\r'; break;
      case 't': s += '\t'; break;
      case 'b': s += '\b'; break;
      case 'f': s += '\f'; break;
      case 'u': s += String.fromCharCode(parseInt(raw.slice(k + 1, k + 5), 16)); k += 4; break;
      case 'x': s += String.fromCharCode(parseInt(raw.slice(k + 1, k + 3), 16)); k += 2; break;
      default: s += nx;
    }
  }
  return s;
}

/** 取出 `name = JSON.parse('....')` 里的对象 */
function extractJsonParse(html, varName) {
  const anchor = html.indexOf(varName);
  if (anchor < 0) return null;
  const marker = "JSON.parse('";
  const i = html.indexOf(marker, anchor);
  if (i < 0) return null;
  let j = i + marker.length, raw = '';
  while (j < html.length) {
    const ch = html[j];
    if (ch === '\\') { raw += html.slice(j, j + 2); j += 2; continue; }
    if (ch === "'" && html[j + 1] === ')') break;
    raw += ch; j++;
  }
  try { return JSON.parse(unescapeJsString(raw)); } catch (e) { return null; }
}

/** __customcfg：2GIS 前端配置（含 webApiUrl / webApiKey 等） */
function extractCustomCfg(html) { return extractJsonParse(html, '__customcfg'); }

async function fetchText(url, extraHeaders) {
  const res = await fetch(url, {
    headers: {
      'user-agent': UA,
      'accept-language': 'ru-RU,ru;q=0.9,en;q=0.8',
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      ...(extraHeaders || {}),
    },
    redirect: 'follow',
  });
  const text = await res.text();
  return { status: res.status, url: res.url, text };
}

module.exports = { UA, unescapeJsString, extractJsonParse, extractCustomCfg, fetchText };
