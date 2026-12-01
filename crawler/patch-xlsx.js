// -*- coding: utf-8 -*-
// 独立执行：依据 crawler/_cache.json 在原 xlsx 上原地回填联系方式
'use strict';

const path = require('path');
const fs = require('fs');
const { patchFromCache } = require('./lib/patcher.js');

const ROOT = path.join(__dirname, '..');
const INPUT = path.join(ROOT, '2gis-places.xlsx');
const OUTPUT = path.join(ROOT, '2gis-places-completed.xlsx');
const CACHE = path.join(__dirname, '_cache.json');

(async () => {
  const cache = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  await patchFromCache(INPUT, OUTPUT, cache);
  console.log('done -> ' + OUTPUT);
})();

