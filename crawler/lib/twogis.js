// -*- coding: utf-8 -*-
// 2GIS 无浏览器抓取核心：SSR 搜索定位 + 门店页 initialState 提取联系方式
'use strict';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36';

function log(...args) { console.log(new Date().toISOString().slice(11, 19), ...args); }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/** 带超时的 fetch，返回 {status, url, text} */
async function fetchText(url, { timeout = 40000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      headers: {
        'user-agent': UA,
        'accept-language': 'ru-RU,ru;q=0.9,en;q=0.8',
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      redirect: 'follow',
      signal: ctrl.signal,
    });
    const text = await res.text();
    return { status: res.status, url: res.url, text };
  } finally {
    clearTimeout(t);
  }
}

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

/** 取出 `varName = JSON.parse('...')` 里的对象 */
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

function normName(s) { return (s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); }

/** 名称相似度 0~1（字符级公共前缀 + Jaccard 混合） */
function nameSim(a, b) {
  const x = normName(a), y = normName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const L = Math.min(x.length, y.length);
  let prefix = 0;
  for (let i = 0; i < L; i++) { if (x[i] === y[i]) prefix++; else break; }
  const sx = new Set(x), sy = new Set(y);
  let inter = 0; for (const ch of sx) if (sy.has(ch)) inter++;
  const jaccard = inter / (sx.size + sy.size - inter);
  return Math.max(prefix / Math.max(x.length, y.length, 1), jaccard);
}

function distKm(lat1, lon1, lat2, lon2) {
  const R = 6371, toRad = d => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** 从 initialState 取第一个 profile 的 data */
function entityFromState(state) {
  const prof = state && state.data && state.data.entity && state.data.entity.profile;
  if (!prof) return null;
  const id = Object.keys(prof)[0];
  return prof[id] && prof[id].data || null;
}

/** 从 initialState 取所有搜索结果 profile */
function profilesFromState(state) {
  const prof = state && state.data && state.data.entity && state.data.entity.profile;
  const out = [];
  if (!prof) return out;
  for (const id of Object.keys(prof)) {
    const d = prof[id] && prof[id].data;
    if (d && d.name) out.push(d);
  }
  return out;
}

/** 搜索门店 */
async function searchFirms(name, { lat, lon } = {}) {
  const q = encodeURIComponent(name);
  let url = `https://2gis.kg/bishkek/search/${q}`;
  if (lat != null && lon != null) url += `?m=${lon},${lat}/15`;
  const { status, text } = await fetchText(url);
  const state = extractJsonParse(text, 'initialState');
  if (!state) return { status, firms: [], blocked: true };
  return { status, firms: profilesFromState(state), blocked: false };
}

/** 抓门店详情 */
async function getFirm(id) {
  const { status, text } = await fetchText(`https://2gis.kg/bishkek/firm/${id}`);
  const state = extractJsonParse(text, 'initialState');
  return { status, data: entityFromState(state), blocked: !state };
}

/** 从门店 data 提取联系方式 */
function extractContacts(data) {
  const res = { phone: '', whatsapp: '', website: '', email: '', instagram: '', telegram: '', url: '' };
  if (!data) return res;
  const contacts = (data.contact_groups || []).flatMap(g => (g.contacts || []));
  for (const c of contacts) {
    const val = (c.value || c.text || '').trim();
    switch (c.type) {
      case 'phone': if (!res.phone) res.phone = val; break;
      case 'whatsapp': { const d = (val.match(/\d+/) || [])[0]; if (!res.whatsapp && d) res.whatsapp = '+' + d; break; }
      case 'website': if (!res.website) res.website = val; break;
      case 'email': if (!res.email) res.email = val; break;
      case 'instagram': if (!res.instagram) res.instagram = val; break;
      case 'telegram': if (!res.telegram) res.telegram = val; break;
    }
  }
  // 2GIS 外部链接是跳转包：http://link.2gis.ru/...?...http://real.example —— 取最后一个 ? 后的真实网址
  if (res.website && /link\.2gis\./.test(res.website) && res.website.includes('?http')) {
    const idx = res.website.lastIndexOf('?http');
    if (idx > 0) res.website = res.website.slice(idx + 1);
  }
  // 去掉常见跟踪参数
  if (res.website) res.website = res.website.split(/[?#]/)[0];
  if (res.phone) {
    const digits = res.phone.replace(/\D/g, '');
    res.phoneRaw = '+' + digits.replace(/^0/, '996');
    res.phoneDisplay = res.phone.replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, '-');
  }
  return res;
}

/** 打分选最佳匹配门店 */
function scoreCandidate(target, lat, lon, cand) {
  const ns = nameSim(target, cand.name);
  const d = (cand.point && lat != null && lon != null) ? distKm(lat, lon, cand.point.lat, cand.point.lon) : 99;
  return { ns, d, score: ns * 100 - Math.min(d, 10) * 6 };
}

module.exports = { UA, log, sleep, fetchText, extractJsonParse, entityFromState, profilesFromState, searchFirms, getFirm, extractContacts, scoreCandidate, nameSim, distKm, normName };
