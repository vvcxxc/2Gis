# 续跑手册（换新 2GIS Key 之后）

> 目标：把 **乌兹别克斯坦 · 塔什干** 的数据换成/补齐为「官方 API 采集 + 电话补全」的完整版本。
> 采集、补全、清洗、导出全部**可断点续跑**，重复执行不会重复劳动。

---

## 0. 现在的进度（2026-12-01）

| 项 | 数值 |
| --- | --- |
| 数据 | `data/places.json`：**565 行 / 380 家门店** |
| 采集方式 | **网页版兜底**（`crawlers/2gis-web.mjs`，真实浏览器翻搜索结果页）——因为 Demo Key 被封 |
| 电话 | **18 行有电话**（补全只跑了一小段就中断，剩余可续跑） |
| 导出 | `export/2gis-tashkent-places.csv` / `.xlsx` |
| 各查询词 | 经销商 95 / 官方经销商 94 / 品牌售后 13 / 维修点 94 / 维修厂 93 / 驾校 96 / GAC 28 / Honda 52 / Guangwu 0 |
| 说明 | `Guangwu`（广物）在塔什干确实没有结果，不是没采到 |

**为什么用网页版**：Demo Key 中途被 2GIS 封禁（`apiKeyIsBlocked`，月请求额度 1000 次用尽），官方 API 调不动。

---

## 1. 换 Key 并确认可用（1 分钟）

1. https://platform.2gis.com/ → 新建 **Demo Key**，勾 **Places / Catalog Search API**
2. 写进项目根目录 `.env`：

   ```env
   2GIS_API_KEY=新的key
   ```

   （也可以 `npm start` 后在页面「设置」里填）

3. 确认能调通乌兹别克区：

   ```powershell
   npm run key:check
   ```

   期望：`✓ 可用，该地区该关键词命中总数 = 852`（塔什干「автосалон」实测 852）
   - `apiKeyIsBlocked` → Key 被封，换一个
   - 如果 Key 只在哈萨克区能用，`region_id` 会返回错误，说明 Demo Key 有地区限制

---

## 2. 用官方 API 重采（推荐）

```powershell
npm run crawl
```

> ⚠️ 注意：官方 API 采集会**按 `query_id` 先清空再重采**，也就是会把网页版采到的同一批查询词结果替换掉。
> 官方 API 字段更全（rubrics / reviews / org），替换是好事情；不想替换就先备份：

```powershell
Copy-Item data\places.json data\places.web.json
```

只想补某些词（避免全量重采）：

```powershell
# 先手动编辑 data/settings.json 的 queries 只留下要跑的，或用网页版指定
$env:WEB_QUERIES='driving_school,brand_gac,brand_honda'
npm run crawl:web
```

---

## 3. 补电话 / WhatsApp（必须开浏览器窗口）

免费 Demo Key 不返回 `contact_groups`，只能打开 `2gis.uz/tashkent/firm/{id}` 抓。
**必须用有头浏览器**（无头会被直接跳 `captcha.2gis.ru`），跑的时候不要关那个窗口。

```powershell
$env:CRAWL_ENRICH_ONLY='1'      # 只补全，不重新采集
$env:CRAWL_ENRICH_BROWSER='1'   # 走 Playwright
$env:CRAWL_ENRICH_DELAY_MS='300'
npm run crawl
```

- 已补过的门店自动跳过，中断随时重跑
- 速度约 3~10 家/分钟，380 家约 0.5~2 小时
- **2gis.uz 从国内网络时常超时**：脚本已内置 3 次重试；实在不行挂代理
  （`$env:CRAWL_PROXY='http://user:pass@host:port'`）
- 想先手动过验证存 cookie：`npm run auth` → `data/2gis-storage-state.json` → `$env:CRAWL_STORAGE_STATE='data/2gis-storage-state.json'`

---

## 4. 清洗 + 导出

```powershell
npm run clean:junk   # 去掉 2GIS 客服邮箱、平台号（同一号码出现在 ≥10 家门店）
npm run stats        # 行数 / 门店数 / 电话覆盖 / 各查询词条数
npm run export       # 写 export/2gis-tashkent-places.csv + .xlsx
```

Excel 分 5 个表：全部 / 驾校 / 维修点 / 品牌售后 / 其他。

---

## 5. 提交

```powershell
git add -A
git commit -m "data(uz): 官方 API 重采 + 电话补全完成"
git push origin uzbekistan
```

---

## 6. 常见问题

| 现象 | 原因 / 处理 |
| --- | --- |
| `apiKeyIsBlocked` | Key 被 2GIS 封（额度用尽），换新 Key；或继续用 `npm run crawl:web` |
| `npm run crawl` 全 0 / `Results not found` | `region_id` 不对。本分支必须是 **208**（`lib/city.mjs`），别让 `.env` 旧值覆盖 |
| 网页版报 `页面未就绪` 或 `Timeout` | 2gis.uz 国内访问不稳，重跑即可；也可加大 `$env:WEB_DELAY_MS='4000'` 减少并发压力 |
| 补全全部失败 | 用了无头模式 → 不要设 `CRAWL_BROWSER_HEADLESS`；或 IP 被风控 → 挂住宅代理 |
| 电话是 `+996…` / `+7…` | 号码归一化没生效，检查 `lib/city.mjs`：乌兹别克 = `dial:'998'`, `nsn:9` |
| 某个号码出现在几十家店 | 2GIS 平台号，`npm run clean:junk` 会自动剔除（塔什干实测剔除过 `+998712021312`） |
