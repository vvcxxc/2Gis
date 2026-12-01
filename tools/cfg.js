// 打印 2GIS 前端配置里的 API 地址与 key
const fs = require('fs');
const { extractCustomCfg } = require('./lib/ssr.js');
(async () => {
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36';
  const res = await fetch('https://2gis.kg/bishkek/firm/70000001102665975', { headers: { 'user-agent': UA, 'accept-language': 'ru-RU,ru;q=0.9' } });
  const html = await res.text();
  const cfg = extractCustomCfg(html);
  const keys = ['webApiUrl', 'webApi3Url', 'webApiKey', 'webApiOutsourceKey', 'webApiOutsourceUrl', 'bssKey', 'bssV3Url', 'photoApiKey', 'otelloApiKey', 'reviewApiKey', 'captchaUrl', 'staticPath', 'port', 'isSearchBot', 'isHumanFromSeo', 'geoIpCountryCode', 'commitIsoDate', 'clientId', 'sessionId'];
  const out = keys.map(k => k + ' = ' + JSON.stringify(cfg[k])).join('\n');
  fs.writeFileSync('_cfg.txt', out, 'utf8');
  console.log('ok');
})();
