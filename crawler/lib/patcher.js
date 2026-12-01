// -*- coding: utf-8 -*-
// 原地补丁：在原 xlsx 内部注入联系方式，不重写工作簿结构（避免 Excel 报“内容有问题”）
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const archiver = require('archiver');

function xmlEscape(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function xmlUnescape(s) {
  return String(s)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

function cellText(xml, ref) {
  const re = new RegExp('<c r="' + ref + '"[^>]*>([\\s\\S]*?)</c>');
  const m = re.exec(xml);
  if (!m) return '';
  const tm = /<t[^>]*>([\s\S]*?)<\/t>/.exec(m[1]);
  return tm ? xmlUnescape(tm[1]) : '';
}

function setCellText(xml, ref, value) {
  const re = new RegExp('<c r="' + ref + '"[^>]*?(?:/>|>[\\s\\S]*?</c>)');
  return xml.replace(re, () => '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xmlEscape(value) + '</t></is></c>');
}

function patchSheet(xml, cache) {
  const rowRe = /<row([^>]*)>([\s\S]*?)<\/row>/g;
  return xml.replace(rowRe, (whole, attrs, inner) => {
    const rm = /r="(\d+)"/.exec(attrs);
    if (!rm) return whole;
    const r = rm[1];
    const name = cellText(inner, 'A' + r).trim();
    if (!name) return whole;
    const lat = parseFloat(cellText(inner, 'M' + r));
    const lon = parseFloat(cellText(inner, 'N' + r));
    const key = name + '|' + lat + '|' + lon;
    const c = cache[key];
    if (!c || !c.ok) return whole;
    let row = inner;
    row = setCellText(row, 'D' + r, c.phone || '');
    row = setCellText(row, 'E' + r, c.whatsapp || '');
    row = setCellText(row, 'F' + r, c.website || '');
    row = setCellText(row, 'G' + r, c.email || '');
    if (c.link) row = setCellText(row, 'P' + r, c.link);
    return '<row' + attrs + '>' + row + '</row>';
  });
}

function zipDir(dir, outPath) {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(outPath);
    const archive = archiver('zip', { zlib: { level: 6 } });
    output.on('close', resolve);
    archive.on('error', reject);
    archive.pipe(output);
    archive.directory(dir, false);
    archive.finalize();
  });
}

/** 依据 cache 在原 xlsx 上原地回填并写出 */
async function patchFromCache(input, output, cache) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xlsx-patch-'));
  try {
    execFileSync('tar', ['-xf', input, '-C', tmp], { stdio: 'pipe' });
    for (const s of ['sheet1', 'sheet2', 'sheet3', 'sheet4', 'sheet5']) {
      const fp = path.join(tmp, 'xl', 'worksheets', s + '.xml');
      if (!fs.existsSync(fp)) continue;
      fs.writeFileSync(fp, patchSheet(fs.readFileSync(fp, 'utf8'), cache), 'utf8');
    }
    await zipDir(tmp, output);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

module.exports = { patchFromCache };
