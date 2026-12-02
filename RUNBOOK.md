# 续跑手册（换新 2GIS Key 之后）

> 当前目标：**哈萨克斯坦 · 阿拉木图** 已完成采集、联系方式补全、清洗和导出。
> 同一分支此前做过阿斯塔纳，导出文件保留在 `export/阿斯塔纳-驾校、维修点、售后.*`；换城市只改 `lib/city.mjs`。
> 采集、补全、清洗、导出都是**可断点续跑**的，重复执行不会重复劳动。

---

## 0. 当前进度（2026-12-02 · 阿拉木图）

| 项 | 数值 |
| --- | --- |
| 城市配置 | `region_id=67` / `2gis.kz/almaty` / `ru_KZ` / `+7` |
| 数据 | `data/places.json`：**1521 行 / 994 家门店** |
| 电话 | **1401 行有电话** / WhatsApp **1334 行** / 网站邮箱 **349 行**；Telegram **119 行** / Facebook **155 行** / Instagram **1090 行** |
| 导出 | `export/阿拉木图-驾校、维修点、售后.csv` / `.xlsx`（5 表 / 20 列，含 Telegram/Facebook/Instagram） |
| 补全 | 有头 Edge 补 994 家，成功 990 / 失败 4 |
| 清洗 | 剔除 1378 个平台号/占位号 |

### 操作记录

```powershell
# 1) 查 region_id（用 Catalog API 2.0）
# GET https://catalog.api.2gis.com/2.0/region/search?key=KEY&q=Алматы  → 67

# 2) 备份旧城市数据，改 lib/city.mjs，删掉只含补采词的 data/settings.json
Copy-Item data\places.json data\history\places.astana.backup.20261202-091524.json

# 3) 验证 Key
npm run key:check

# 4) 全量采集（不跑 fetch 补全）
$env:CRAWL_ENRICH='0'; npm run crawl

# 5) 有头浏览器补联系方式
$env:CRAWL_ENRICH_ONLY='1'; $env:CRAWL_ENRICH_BROWSER='1'; $env:CRAWL_ENRICH_EXPORT_EVERY='100'; npm run crawl

# 6) 清洗 + 统计 + 导出
npm run clean:junk
npm run stats
npm run export
```

> 备用 Key 在 `.env.backup`（gitignore）。当前 `.env` 报 `apiKeyIsBlocked` 时：
> `Copy-Item .env.backup .env -Force`，然后再 `npm run key:check`。

---

## 0b. 历史进度（2026-12-01 · 阿斯塔纳）

| 项 | 数值 |
| --- | --- |
| 数据 | `data/places.json`：**743 行 / 419 家门店** |
| 电话 | **186 行有电话**（补全跑了一部分，剩余可续跑） |
| 导出 | `export/阿斯塔纳-驾校、维修点、售后.csv` / `.xlsx` |
| 已采搜索词 | 经销商、官方经销商、品牌售后、维修点、维修厂、广汽 GAC |
| 没采完 | `автошкола`（驾校）、`Honda`、`Guangwu` |

**为什么没采完**：Demo Key 中途被 2GIS 封禁（`apiKeyIsBlocked`，月请求额度 1000 次用尽）。

---

## 1. 换 Key（1 分钟）

1. https://platform.2gis.com/ → 新建 **Demo Key**，勾选 **Places / Catalog Search API**
2. 写进项目根目录 `.env`：

   ```env
   2GIS_API_KEY=新的key
   ```

   （也可以启动 `npm start` 后在页面「设置」里填，保存后写的是 `data/settings.json`）

3. 确认 Key 能用：

   ```powershell
   npm run key:check
   ```

   期望输出：`✓ 可用，该地区该关键词命中总数 = 193`

   - `apiKeyIsBlocked` → 这个 Key 被 2GIS 封了，换一个
   - `HTTP 403` 但 code 200 → 多半是字段权限问题，脚本会自动降级

---

## 2. 补齐没采到的搜索词

```powershell
# 方式 A：有可用 Key，走官方 API（推荐，快、字段全）
npm run crawl

# 方式 B：没有可用 Key，走网页版兜底（真实浏览器翻搜索结果页，不需要 Key）
npm run crawl:web
```

两个方式都按 `data/settings.json`（没有就用默认 9 个搜索词）跑；
只想补某几个词，用网页版时可以指定：

```powershell
$env:WEB_QUERIES='driving_school,brand_honda,brand_guangwu'
$env:WEB_MAX_PAGES='8'
npm run crawl:web
```

> 注意：`npm run crawl` 会先清掉同 `query_id` 的旧数据再重采（其它查询词的数据不受影响）。

---

## 3. 补电话 / WhatsApp（必须开浏览器窗口）

免费 Demo Key 不返回 `contact_groups`，只能打开 `2gis.kz/astana/firm/{id}` 页面抓。
**必须用有头浏览器**（无头会被 2GIS 直接跳 `captcha.2gis.ru`），跑的时候别关那个窗口。

```powershell
$env:CRAWL_ENRICH_ONLY='1'      # 只补全，不重新采集
$env:CRAWL_ENRICH_BROWSER='1'   # 走 Playwright
$env:CRAWL_ENRICH_DELAY_MS='300'
npm run crawl
```

- 已补过的门店会自动跳过，中断随时重跑即可
- 速度约 3~10 家/分钟，全量 419 家约 0.5~2 小时
- 浏览器被关掉 / 崩溃会自动重启（最多 8 次连续异常才停）
- 挂代理：`$env:CRAWL_PROXY='http://user:pass@host:port'`
- 想先手动过验证存 cookie：`npm run auth` → `data/2gis-storage-state.json` → `$env:CRAWL_STORAGE_STATE='data/2gis-storage-state.json'`

---

## 4. 清洗 + 导出

```powershell
npm run clean:junk   # 去掉 2GIS 客服邮箱、平台号（出现在 ≥10 家门店的号码）
npm run stats        # 看行数/门店数/电话覆盖/各查询词条数
npm run export       # 写 export/阿斯塔纳-驾校、维修点、售后.csv + .xlsx
```

`export` 的 Excel 分 5 个表：全部 / 驾校 / 维修点 / 品牌售后 / 其他。

---

## 5. 提交

```powershell
git add -A
git commit -m "data(kz): 补齐驾校/Honda/Guangwu 并完成电话补全"
git push origin kazakhstan
```

---

## 6. 常见问题

| 现象 | 原因 / 处理 |
| --- | --- |
| `apiKeyIsBlocked` | Key 被 2GIS 封（额度用尽），换新 Key；或改用 `npm run crawl:web` |
| 采集几乎全 0、日志 `Results not found` | `region_id` 不对。本分支必须是 **68**（`lib/city.mjs`），别被 `.env` 里的旧值覆盖 |
| 补全全部失败 | 用了无头模式 → 去掉 `CRAWL_BROWSER_HEADLESS`；或 IP 被风控 → 挂住宅代理 |
| 补全跳到 `2gis.kz/museum` | 伪造了 userAgent（版本和内核不一致），不要覆盖 UA |
| 电话是 `+996…` | 号码归一化没生效，检查 `lib/city.mjs` 的 `dial/nsn`（哈萨克 = `7/10`） |
| 电话里出现同一个号码在几十家店 | 2GIS 平台号，跑 `npm run clean:junk` 会自动剔除 |
