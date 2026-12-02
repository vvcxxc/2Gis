# 交接文档 · 2GIS 中亚三国（比什凯克 / 阿斯塔纳 / 塔什干）门店采集

> 最后更新：2026-12-02
> **本文件所在分支：`uzbekistan`**（`kazakhstan` / `kyrgyzstan` 分支上内容相同，仅此行不同）
> **新对话请从第 3 节「明天要做什么」开始读**，其余是背景与踩坑记录。

---

## 0. 30 秒速览

- 仓库：https://github.com/vvcxxc/2Gis.git　（分支 = 国家：`kyrgyzstan` / `kazakhstan` / `uzbekistan`）
- 工具：Node 脚本，采集 2GIS 门店（经销商 / 品牌售后 / 维修厂 / 驾校），页面展示 + 导出 CSV/Excel，数据存 `data/places.json`
- **Key 状态**：当前 Key 采塔什干到 `Honda` 时被封，已按约定切换到 `.env.backup` 里的备用 Key；`.env.backup` 已被 `.gitignore` 忽略，报 `apiKeyIsBlocked` 时 `Copy-Item .env.backup .env -Force` 再 `npm run key:check`
- 新 Key 到了之后：`npm run key:check` → `npm run crawl` → 补电话 → `clean:junk` → `export` → push（详见第 3 节）
- **明天开新对话时，第一句直接说**：「先读 `D:\zhongjian\2GIS\HANDOVER.md`，然后按第 3 节继续」即可，不需要再口头解释背景。

---

## 1. 仓库、分支与本地目录

| 本地目录 | 当前分支 | 说明 |
| --- | --- | --- |
| `D:\zhongjian\2GIS` | `kazakhstan` | 主工作树；哈萨克斯坦 · 阿斯塔纳 |
| `D:\zhongjian\2GIS-uz` | `uzbekistan` | 独立 worktree；乌兹别克斯坦 · 塔什干；`node_modules` 是指向主目录的 junction |
| `D:\zhongjian\2GIS-kg` | `kyrgyzstan` | 独立 worktree；吉尔吉斯斯坦 · 比什凯克（老骨架，只作存档；没有 node_modules，需要时再建 junction） |

- `kazakhstan` / `uzbekistan` 是**新骨架**；`kyrgyzstan` 是**老骨架**（无 `lib/city.mjs`、无导出 CLI、无 RUNBOOK）。
- 关键提交（稳定）：`kazakhstan` 代码 `43099ec`、数据 `077c9b6`；`kyrgyzstan` 基线 `3837a2e`。各分支最新提交用 `git log --oneline -5` 看。
- `.env`（含 API Key）**不入库**，各工作树各一份；`data/settings.json`、`data/history/` 同样不入库。

---

## 2. 现状数据（截至 2026-12-01）

| 分支 / 城市 | 行数 | 门店数 | 有电话 | 导出文件 | 缺口 |
| --- | --- | --- | --- | --- | --- |
| `kazakhstan` / 阿拉木图 | 1521 | 994 | **1401 行** | `export/阿拉木图-驾校、维修点、售后.csv` / `.xlsx` | 4 家补全失败；Guangwu 0 命中 |
| `kazakhstan` / 阿斯塔纳 | 862 | 534 | **186 行** | `export/阿斯塔纳-驾校、维修点、售后.csv` / `.xlsx` | 电话补齐全量未完成 |
| `uzbekistan` / 塔什干 | 1494 | 993 | **1382 行** | `export/塔什干-驾校、维修点、售后.csv` / `.xlsx` | 12 家补全失败；Guangwu 0 命中 |
| `kyrgyzstan` / 比什凯克 | 821 | — | 23 行 | `比什凯克-驾校、维修点、售后.xlsx`（旧工具产出） | 老流程，未跑新补全 |

- 各查询词条数（`npm run stats` 随时可看）：
  - 阿斯塔纳：经销商 151 / 官方经销商 120 / 品牌售后 14 / 维修点 246 / 维修厂 202 / GAC 10
  - 塔什干：经销商 95 / 官方经销商 94 / 品牌售后 13 / 维修点 94 / 维修厂 93 / 驾校 96 / GAC 28 / Honda 52 / Guangwu 0（该词在塔什干确实无结果）
- 数据已清洗：去掉 2GIS 客服邮箱、平台号（塔什干剔除 `+998712021312`，16 家重复）；号码统一归一化成 `+7…` / `+998…`。

## 3. 明天要做什么（换到新 Key 之后，按顺序）

### 3.1 写 Key（两个目录都要）

在 **`D:\zhongjian\2GIS\.env`**（哈萨克）和 **`D:\zhongjian\2GIS-uz\.env`**（乌兹别克）里分别写：

```env
2GIS_API_KEY=新key
```

### 3.2 先验证 Key 可用（不要直接跑采集）

```powershell
cd D:\zhongjian\2GIS
npm run key:check

cd D:\zhongjian\2GIS-uz
npm run key:check
```

期望：`✓ 可用，该地区该关键词命中总数 = 193`（阿斯塔纳 автосалон）/ `= 852`（塔什干 автосалон）。
若 `apiKeyIsBlocked` → Key 仍不可用；若 `Results not found` → 检查 `lib/city.mjs` 的 `region_id`。

### 3.3 采集

```powershell
# 哈萨克：补齐缺的 3 个词
npm run crawl

# 乌兹别克：用官方 API 全量重采（替换网页版数据，字段更全）
npm run crawl
```

> ⚠️ `npm run crawl` 会**按 `query_id` 先清空再重采**（其它查询词的数据不受影响）。
> 先备份更保险：`Copy-Item data\places.json data\places.backup.json`

#### 3.3.1 只补某几个词（可选）

临时把 `data/settings.json` 的 `queries` 只留需要的：

```json
{ "region_id": 68, "locale": "ru_KZ", "page_size": 10, "slice": true, "enrich": false,
  "queries": [
    { "id": "driving_school", "label": "驾校 (автошкола)", "q": "автошкола", "type": "driving_school" },
    { "id": "brand_honda", "label": "广本 Honda", "q": "Honda", "type": "service" },
    { "id": "brand_guangwu", "label": "广物 Guangwu", "q": "Guangwu", "type": "service" }
  ] }
```

（`region_id` 阿斯塔纳 68 / 塔什干 208；`enrich:false` = 这轮不补电话。）跑完记得删掉该文件，恢复默认 9 个词。

### 3.4 补电话 / WhatsApp（必须开有头浏览器，别关窗口）

```powershell
$env:CRAWL_ENRICH_ONLY='1'      # 只补全，不重新采集
$env:CRAWL_ENRICH_BROWSER='1'   # 走 Playwright
$env:CRAWL_ENRICH_DELAY_MS='300'
npm run crawl
```

- 已补过的门店自动跳过 → **随时可中断、可重跑**
- 速度约 3~10 家/分钟；阿斯塔纳剩 300+ 家约 0.5~1.5 小时
- 浏览器被关掉/崩溃会自动重启（连续 8 次异常才停）
- 2gis.uz 国内常超时 → 脚本已带 3 次重试；必要时 `$env:CRAWL_PROXY='http://user:pass@host:port'`

### 3.5 清洗、看进度、导出

```powershell
npm run clean:junk   # 2GIS 客服邮箱 + 平台号（同一号码出现在 ≥10 家门店）
npm run stats        # 行数 / 门店 / 电话覆盖 / 各查询词条数
npm run export       # export/2gis-<城市别名>-places.csv / .xlsx
```

### 3.6 提交推送（各工作树推各自分支）

```powershell
cd D:\zhongjian\2GIS
git add -A; git commit -m "data(kz): 官方 API 补齐 + 电话补全"; git push origin kazakhstan

cd D:\zhongjian\2GIS-uz
git add -A; git commit -m "data(uz): 官方 API 重采 + 电话补全"; git push origin uzbekistan
```

### 3.7 验收标准

| 项 | 阿斯塔纳 | 塔什干 |
| --- | --- | --- |
| 行数 | ≥ 900（补齐驾校 + 品牌词） | ≥ 900（官方 API 切片后） |
| 有电话 | ≥ 60% 的门店（419 → 目标 250+） | ≥ 50% 的门店 |
| 导出 | xlsx 打开正常，5 个分表有数据 | 同上 |
| 数据干净 | 无 `help@2gis.ru`；无同一号码横跨十几家店 | 同上 |

## 4. 代码地图（改哪里）

路径相对仓库根：

| 文件 | 作用 | 注意 |
| --- | --- | --- |
| `lib/city.mjs` | **★ 切国家唯一改动点**：国家/城市名、`alias`、`host`、`region_id`、`locale`、`tz`、`dial`/`nsn`（电话）、切片中心 `lat/lon/radius` | 改国家只改这里，别在别处写死 |
| `crawlers/2gis.mjs` | 官方 API 采集：分页 → 命中超 50 条递归四分切片 → 补全 → 落盘 | `query_id` 维度清空重采；补全按门店 id 去重 |
| `crawlers/2gis-web.mjs` | **无 Key 兜底**：真实浏览器打开 `/search/<词>/page/N`，从 `window.initialState` 取结果 | `WEB_MAX_PAGES` / `WEB_QUERIES` / `WEB_DELAY_MS` |
| `lib/contacts.mjs` | 联系方式解析 + 号码按国家归一化（`setPhoneFormat`）+ 过滤 2GIS 客服邮箱 | 默认 +996 以兼容老数据 |
| `lib/browser-enrich.mjs` | Playwright 门店页补全 | 有头、**不覆盖 UA**、HTML 里有 `tel:` 直接返回、崩溃自动重启 |
| `lib/store.mjs` | `data/places.json` 读写、`settings`、拉取前快照 | `region_id`/`locale` 一律以 `city.mjs` 为准 |
| `lib/export.mjs` | CSV/XLSX 生成（页面与 CLI 共用），列定义 `CSV_HEADERS` | 加列改这里，`server.mjs` 与 `tools/export.mjs` 自动跟随 |
| `server.mjs` | 轻量 HTTP 服务：`/api/places`、`/api/crawl`、`/api/export-*` | 端口 3020 |
| `report.html` | 页面（Vue3 + Element Plus，本地 vendor） | 标题/提示随 `/api/places` 返回的 `target` 动态生成 |
| `tools/export.mjs` | CLI 导出 | `npm run export` |
| `tools/stats.mjs` | 数据进度统计 | `npm run stats` |
| `tools/clean-junk.mjs` | 清洗客服邮箱 / 平台号 / 占位号 | `npm run clean:junk`，阈值 `PHONE_MAX_FIRMS`（默认 10） |
| `tools/key-check.mjs` | Key 可用性自检 | `npm run key:check` |
| `README.md` | 项目说明（三国分支对照、用法、坑点、本次采集情况） | 每分支各一份 |
| `RUNBOOK.md` | 换 Key 后的续跑手册 | 每分支各一份 |
| `crawler/` | 早期 Excel 版脚本（吉尔吉斯专用，已归档，**勿动**） | 读 `2gis-places.xlsx` |

数据流（一句话）：`API/网页采集 → data/places.json（按 query_id 存，同店多行）→ 按门店 id 去重补电话 → 清洗 → 导出 csv/xlsx`。

## 5. 2GIS 实测结论（别重复踩坑）

| 项 | 结论 |
| --- | --- |
| `region_id` | 比什凯克 **112**、阿斯塔纳 **68**、塔什干 **208**；查法：`GET https://catalog.api.2gis.com/2.0/region/search?key=KEY&q=Астана` |
| 站点 / 别名 | `2gis.kg/bishkek`、`2gis.kz/astana`、`2gis.uz/tashkent`（门店页 `https://<host>/<alias>/firm/<id>`） |
| 免费 Key 限制 | 不返回 `contact_groups`；`page_size ≤ 10`、`page ≤ 5` → **单查询最多 50 条**（超出必须按坐标切片） |
| Demo Key 会被封 | 月 1000 次用尽 → `API code 403 / apiKeyIsBlocked`；换 Key 或走网页版 |
| 门店页纯 `fetch` | **HTTP 403**（挑战页），拿不到电话 |
| Playwright **无头** | 跳 `https://captcha.2gis.ru/form`，必挂 |
| Playwright 有头 + **伪造 UA** | 跳 `2gis.kz/museum`（UA 与内核版本不一致被判定） |
| Playwright **有头 + 真实 UA** | ✅ 正常，HTML 里直接有 `tel:` / `wa.me` |
| 号码格式 | 哈萨克 `8 (701) 123-45-67` → `+77011234567`；乌兹别克 `90 123 45 67` → `+998901234567`；吉尔吉斯 `0 555 123 456` → `+996555123456` |
| 数据污染 | 页面含 `help@2gis.ru`；平台客服号会横跨十几家门店（塔什干 `+998712021312` 出现 16 家） |
| `2gis.uz` 网络 | 国内访问常 15~90s 超时；`page.goto` 用 `waitUntil:'commit'` + 轮询 `window.initialState` 才稳；失败重试 3 次 |
| 网页搜索结构 | 结果在 `window.initialState.data.entity.profile[<id>].data`（`name`/`address_name`/`point`/`rubrics`/`adm_div`），每页约 12 条，`/search/<词>/page/N` 翻页 |

---

## 6. 这台机器的环境注意点（直接影响命令怎么写）

1. **git 2.14**：没有 `git branch --show-current` / `git switch`；`git worktree` 可用。
2. **GitHub 可推送**：`git push https://…` 正常；但 `curl https://github.com` 会超时（`api.github.com`、`raw.githubusercontent.com` 正常）——别用 curl 判断连通性。
3. **PowerShell 5.1 + PSReadLine 有 bug**：命令里带 `✓` / 西里尔字母 / 长管道时会抛 `ArgumentOutOfRangeException`，且**命令可能根本没执行**。对策：命令只用 ASCII；要看输出就 `cmd /c "node xxx.mjs > out.txt 2>&1"` 再读文件。
4. **中文提交信息**：`git commit -m "中文"` 是 OK 的（存进 git 为 UTF-8），控制台乱码只是终端编码；核对用 `cmd /c 'git log -1 --format=%B > msg.txt'` 再按 UTF-8 读。
5. **Node 24**；`playwright-core` + 系统 Edge（`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`）。
6. 补全 / 网页采集会**弹出可见浏览器窗口**，不要手动关（关了脚本会自动重启）。
7. `.env` 含真实 Key，已被 `.gitignore` 忽略，**不要提交**。

---

## 7. 已知缺口 / 可选后续

1. **哈萨克缺 3 个搜索词**：`автошкола`、`Honda`、`Guangwu`（Key 恢复后 `npm run crawl`，或不需 Key 的 `npm run crawl:web`）。
2. **电话覆盖率仍低**：阿斯塔纳 186/743 行（约 90 家 / 419 家）；塔什干 18 行。补全可断点续跑，目标 60%+。
3. **乌兹别克数据来自网页版**：字段比官方 API 少，新 Key 到位后建议 `npm run crawl` 全量重采替换。
4. **`kyrgyzstan` 分支还是老骨架**：没有 `lib/city.mjs` / `lib/export.mjs` / `tools/*` / `RUNBOOK.md`。若要三支一致，可从 `kazakhstan` 迁一套代码过去，并把 `lib/city.mjs` 改回 `112 / 2gis.kg / bishkek / ru_KG / +996 / Asia/Bishkek / dial 996, nsn 9`。
5. **长期方案**：付费 2GIS Key（有 `contact_groups` 权限）可直接从 API 拿电话，省掉浏览器补全和风控博弈。

---

## 8. 快速自检（任何时候都能跑）

```powershell
npm run key:check    # Key 是否可用 + 目标地区命中数
npm run stats        # 行数 / 门店 / 电话覆盖 / 各查询词
npm run export       # 重新导出 csv + xlsx
git status --short   # 有没有未提交的东西
```



