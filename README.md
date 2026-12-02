# 2GIS 塔什干（乌兹别克斯坦）经销商 / 售后 / 维修厂 / 驾校查询

用 2GIS **Catalog Places API（3.0）** 采集乌兹别克斯坦首都 **塔什干（Ташкент）** 的经销商（автосалон / официальный дилер）、
售后（официальный сервис）、维修厂（автосервис / СТО）、驾校（автошкола），在网页上展示名称、地址、电话、WhatsApp、网站、评分、坐标；
广汽 / 广本 / 广物 自动高亮，可一键「爬取」并导出 CSV / Excel。数据存本地 JSON（`data/places.json`），无数据库。

> **多国分支**：本仓库按国家分分支，代码结构一致，差异只在 `lib/city.mjs`（目标国家/首都配置）与 `data/`。
> | 分支 | 国家 | 首都 | region_id | 站点 | 电话区号 |
> | --- | --- | --- | --- | --- | --- |
> | `kyrgyzstan` | 吉尔吉斯斯坦 | 比什凯克 | 112 | 2gis.kg / bishkek | +996 |
> | `kazakhstan` | 哈萨克斯坦 | 阿斯塔纳 | 68 | 2gis.kz / astana | +7 |
> | `uzbekistan`（当前） | 乌兹别克斯坦 | 塔什干 | 208 | 2gis.uz / tashkent | +998 |
>
> `region_id` 可用 Catalog API 现查：
> `https://catalog.api.2gis.com/2.0/region/search?key=KEY&q=Ташкент`
>
> 📖 **换新 Key 之后怎么接着干**：见 [RUNBOOK.md](RUNBOOK.md)（含断点续跑、补全、清洗、导出的完整命令）
> 🗂 **跨会话交接**：见 [HANDOVER.md](HANDOVER.md)（分支 / 数据现状 / 环境坑点 / 明天待办）

## 目录结构

```
2GIS/
├── lib/city.mjs            # ★ 目标国家/首都配置（切国家只改这里）
├── crawlers/2gis.mjs       # 2GIS API 采集 + 门店页电话/WhatsApp 补全
├── crawlers/2gis-web.mjs   # 网页版兜底采集（无 Key 时用，真实浏览器翻搜索结果页）
├── lib/store.mjs           # 本地 JSON 读写 / 快照 / 设置
├── lib/contacts.mjs        # 联系方式解析（contact_groups / 门店页 HTML）+ 号码按国家归一化
├── lib/browser-enrich.mjs  # Playwright 有头浏览器补全（绕 2GIS 反爬）
├── lib/export.mjs          # CSV / XLSX 生成（页面与 CLI 共用）
├── data/
│   ├── places.json         # 采集结果
│   ├── settings.json       # 采集设置（Key / region / 搜索词），不入库
│   └── history/            # 拉取前自动快照，可回滚
├── export/                 # `npm run export` 产出的 csv / xlsx
├── server.mjs              # 轻量服务：页面 + 数据/爬取 API
├── report.html             # 页面（Vue 3 + Element Plus，本地离线加载）
├── tools/
│   ├── export.mjs          # CLI 导出
│   ├── stats.mjs           # 数据进度统计
│   ├── clean-junk.mjs      # 清洗 2GIS 客服邮箱 / 平台号
│   └── key-check.mjs       # 检查 API Key 是否可用
├── RUNBOOK.md              # ★ 换新 Key 后的续跑手册
├── crawler/                # 早期 Excel 版脚本（吉尔吉斯专用，已归档）
└── package.json
```

## 使用

```bash
# 1. 启动服务（零依赖，Node 18+ 自带 fetch）
npm start
# 浏览器打开 http://localhost:3020

# 2. 命令行采集（写 data/places.json）
npm run crawl          # 官方 API（需要可用 Key）
npm run crawl:web      # 网页版兜底（不需要 Key，真实浏览器翻搜索结果）

# 3. 看进度 / 清洗 / 导出
npm run stats          # 行数、门店数、电话覆盖、各查询词条数
npm run clean:junk     # 去掉 2GIS 客服邮箱、平台号
npm run export         # export/塔什干-驾校、维修点、售后.csv / .xlsx

# 4. 检查 Key 是否还能用
npm run key:check
```

页面「开始爬取」与 `npm run crawl` 等价；「导出 CSV / 导出 Excel」按钮与 `npm run export` 同一套实现（`lib/export.mjs`）。

### 拿 API Key

1. 打开 https://platform.2gis.com/ 注册
2. 创建 **Demo Key**（1 个月免费，Places API 1000 次请求）
3. 创建时勾选 **Places / Catalog Search API**
4. Key 填到页面「设置」里，或写入 `.env` 的 `2GIS_API_KEY=`

### 采集关键词（俄语）

| 类型 | 关键词 | 说明 |
| --- | --- | --- |
| 经销商 | `автосалон` / `официальный дилер` | 自动标记「品牌授权」 |
| 售后 | `официальный сервис` | 品牌授权 |
| 维修厂 | `автосервис` / `СТО` | 维修点 |
| 驾校 | `автошкола` | 驾校 |
| 重点品牌 | `GAC` / `Honda` / `Guangwu` | 广汽 / 广本 / 广物（页面高亮） |

## 补全电话 / WhatsApp（免费 Key 必需）

免费 Demo Key 不返回 `contact_groups`，只能打开 `2gis.uz/tashkent/firm/{id}` 门店页提取。实测（本机，2gis.kz 已验证；2gis.uz 行为一致但国内网络访问不稳、常超时，需重试）：

| 方式 | 结果 |
| --- | --- |
| 纯 `fetch` | **HTTP 403**（挑战页） |
| Playwright **无头** | 跳转到 `https://captcha.2gis.ru/form` |
| Playwright **有头 + 真实 UA** | ✅ 正常返回，HTML 里直接有 `tel:` / `wa.me` |
| Playwright 有头 + **伪造 UA** | ❌ 跳 `2gis.kz/museum`（UA 与内核版本不一致被判） |
所以补全要跑有头浏览器（脚本默认就是有头，**不要**覆盖 userAgent）：

```bash
# 先手动过验证存 cookie（可选，但能显著降低挑战概率）
npm run auth

$env:CRAWL_ENRICH_BROWSER='1'
$env:CRAWL_ENRICH_DELAY_MS='2000'          # 每家店间隔，别太小
# $env:CRAWL_PROXY='http://user:pass@host:port'   # 需要时挂住宅代理
npm run crawl
```

| 变量 | 说明 |
| --- | --- |
| `CRAWL_ENRICH_BROWSER=1` | 启用 Playwright 浏览器补全（否则走 `fetch`，必 403） |
| `CRAWL_BROWSER_HEADLESS=1` | 无头模式（不推荐：必跳 captcha） |
| `CRAWL_BROWSER_EXECUTABLE` | 指定 Chrome/Edge 路径（默认自动找 Edge → Chrome → ms-playwright） |
| `CRAWL_PROXY` | 代理地址，如 `http://ip:port` |
| `CRAWL_STORAGE_STATE` | 手动过验证导出的 storageState 路径 |
| `CRAWL_ENRICH_DELAY_MS` | 每家店之间的间隔（默认 3000ms，串行） |
| `CRAWL_MAX_REQUESTS` | API 请求上限（默认 600） |
| `CRAWL_ENRICH_REQUESTS` | 补全请求上限（默认 400） |

> 同一家门店会在多个搜索词下重复出现，补全时按门店 id 去重，只开一次页面、回填所有相关行。

## 网页版兜底采集（不需要 API Key）

Key 被封 / 额度用尽时，`crawlers/2gis-web.mjs` 用真实浏览器打开
`https://2gis.uz/tashkent/search/<词>/page/<N>`，从页面 `initialState` 里取门店列表（每页约 12 条）。

```powershell
npm run crawl:web

# 只跑某几个词 / 控制翻页深度
$env:WEB_QUERIES='dealer,driving_school'
$env:WEB_MAX_PAGES='8'      # 每个词最多翻 8 页
$env:WEB_DELAY_MS='3000'    # 翻页间隔
npm run crawl:web
```

- 优点：完全不需要 Key；缺点：没有评分/评论等完整字段，且**电话仍需第 3 步补全**
- 同样必须**有头浏览器**（无头会被挑战页拦住）
- 结果会写 `source: "web"` 字段，方便区分数据来源

## 接口参数（已内置在 crawler 里）

- `key`：密钥（必填）
- `q`：俄语搜索词
- `region_id`：**208**（塔什干）
- `locale`：`ru_UZ`
- `page_size`：每页最多 10（免费 Key 限制，page 1~5 → 单查询最多 50 条）
- `fields`：`items.point,items.address,items.adm_div,items.name,items.contact_groups,items.org,items.reviews,...`
- `type=branch`：只搜商户门店
- 超出 50 条时按「中心点 + 半径」切片，再不够就切 4 象限（`lib/city.mjs` 的 `lat/lon/radius`）

## 导出字段

名称、城市、地址、电话、WhatsApp、网站、邮箱、Telegram、Facebook、Instagram、分类、服务类型、是否品牌授权、评分、评论数、经度、纬度、来源查询、2GIS链接、采集时间（20 列；在比什凯克参考文件基础上补了三个常用社交列）。

Excel 分表：全部 / 驾校 / 维修点 / 品牌售后 / 其他。

## 本次采集情况（塔什干，2026-12-02）

| 项 | 值 |
| --- | --- |
| 城市配置 | `region_id=208` / `2gis.uz/tashkent` / `ru_UZ` / `+998` |
| 数据量 | **1494 行 / 993 家门店**（`data/places.json`），已用官方 API 全量重采替换旧网页版数据 |
| 电话 | **1391 行有电话**，WhatsApp **22 行**，网站/邮箱 **17 行**；Telegram **1067 行** / Facebook **190 行** / Instagram **762 行** |
| 补全 | 有头 Edge 浏览器补 993 家，成功 981 / 失败 12 |
| 清洗 | `npm run clean:junk` 剔除 3543 个平台号/占位号，改动 1274 行 |
| 导出 | `export/塔什干-驾校、维修点、售后.csv` / `.xlsx`（5 个分表，20 列，含 Telegram/Facebook/Instagram） |
| 各查询词 | 经销商 375 / 官方经销商 232 / 品牌售后 13 / 维修点 380 / 维修厂 240 / 驾校 174 / GAC 28 / Honda 52 / Guangwu 0 |

### 这次具体怎么做的

1. 从 `kazakhstan` 分支切到 `uzbekistan`，同步 20 列（含 Telegram/Facebook/Instagram）导出、中文导出文件名和页面文案。
2. 备份旧网页版数据到 `data/history/places.tashkent.web.backup.20261202-104325.json`。
3. 当前 Key 采到 `Honda` 时返回 `apiKeyIsBlocked`，按约定切换到 `.env.backup` 的备用 Key。
4. `npm run key:check` 确认备用 Key 可用（автосалон 命中 852）。
5. `$env:CRAWL_ENRICH='0'; npm run crawl` 用官方 API 全量重采 9 个词。
6. `$env:CRAWL_ENRICH_ONLY='1'; $env:CRAWL_ENRICH_BROWSER='1'; $env:CRAWL_ENRICH_EXPORT_EVERY='100'; npm run crawl` 有头浏览器补联系方式；每 100 家自动写一次 `data/places.json` 并刷新 Excel，但**不中断**，直到全部补完。
7. `npm run clean:junk` → `npm run stats` → `npm run export`。

> `Guangwu`（广物）在塔什干确实没有结果，不是漏采。备份 Key 在 `.env.backup`（gitignore），当前 Key 报 `apiKeyIsBlocked` 时 `Copy-Item .env.backup .env -Force`。

## 注意事项 / 坑点

- **Demo Key 会因额度用尽被 2GIS 封**（`apiKeyIsBlocked`）：先 `npm run key:check` 确认；被封时换新 Key，或改用不需要 Key 的 `npm run crawl:web`。
- **平台号 / 客服邮箱要清洗**：页面里会混进 `help@2gis.ru`、以及同时出现在十几家门店的 2GIS 平台电话；`npm run clean:junk` 会把「同一号码出现在 ≥10 家门店」判定为平台号并剔除。
- **Demo Key 拿不到联系方式**：`contact_groups` 被静默忽略，必须靠门店页补全（有头浏览器）。
- **号码按国家归一化**：`lib/contacts.mjs` 用 `lib/city.mjs` 的 `dial/nsn` 归一化，乌兹别克斯坦 `90 123 45 67` → `+998901234567`。
- **补全必须串行**：并发会让会话很快被挑战。
- **搜索词必须俄语**：中文几乎搜不到结果。
- **2gis.uz 从部分网络访问很慢**：乌兹别克分支请先确认 `https://2gis.uz/tashkent` 能打开再跑补全。
- 2GIS 服务条款禁止批量抓取网页数据；大批量 / 商业用途请优先考虑 2GIS 官方付费 API（付费 key 才返回 `contact_groups`）。

