# 2GIS 比什凯克经销商 / 售后 / 维修厂查询

参照 `price-monitor` 做的本地工具：用 2GIS **Catalog Places API（3.0）** 采集比什凯克的
经销商（автосалон / официальный дилер）、售后（официальный сервис）、维修厂（автосервис / СТО），
在网页上展示名称、地址、电话、WhatsApp、网站、评分、坐标；广汽 / 广本 / 广物 自动高亮。可一键「爬取」和导出 CSV。

数据存本地 JSON 文件（`data/places.json`），无数据库。

## 目录结构

```
2GIS/
├── crawlers/2gis.mjs       # 2GIS API 采集 + 门店页电话/WhatsApp 补全
├── lib/store.mjs           # 本地 JSON 读写 / 快照 / 设置
├── lib/contacts.mjs        # 联系方式解析（contact_groups / 门店页 HTML）
├── data/
│   ├── places.json         # 采集结果
│   ├── settings.json       # 采集设置（Key / 城市 / 搜索词）
│   └── history/            # 拉取前自动快照，可回滚
├── server.mjs              # 轻量服务：页面 + 数据/爬取 API
├── report.html             # 页面（Vue 3 + Element Plus，本地离线加载）
├── vendor/                 # element-plus 本地库
├── vue3.5.43.global.js     # Vue 3 全局构建
├── .env                    # 可选：本地放 API Key
└── package.json
```

## 使用

```bash
# 1. 启动服务（无需 npm install，零依赖，Node 18+ 自带 fetch）
npm start
# 浏览器打开 http://localhost:3020

# 2. 或直接命令行采集（写 data/places.json）
npm run crawl
```

### 拿 API Key

1. 打开 https://platform.2gis.com/ 注册
2. 创建 **Demo Key**（1 个月免费，Places API 1000 次请求）
3. 创建时勾选 **Places / Catalog Search API**
4. 把 Key 填到页面「设置」里（或写入 `.env` 的 `2GIS_API_KEY=`）

### 采集关键词（俄语）

| 类型 | 关键词 | 说明 |
| --- | --- | --- |
| 经销商 | `автосалон` / `официальный дилер` | service（自动标记「品牌授权」） |
| 售后 | `официальный сервис` | service |
| 维修厂 | `автосервис` / `СТО` | repair |
| 重点品牌 | `GAC` / `Honda` / `Guangwu` | 广汽 / 广本 / 广物（页面高亮） |

## 补全电话/WhatsApp（Playwright 方式，绕过 2gis.kg 人机验证）

免费 Key 拿不到 `contact_groups`；而 `2gis.kg` 门店页对部分网络有 JS 指纹挑战，纯 `fetch` 会被拦（`Forbidden`）。可用真实浏览器（Playwright）抓：

```bash
# 0) 安装浏览器驱动（浏览器内核用系统 Edge / Chrome，或已有的 ms-playwright chromium）
npm install playwright-core

# 1) 先手动过验证并保存登录状态（有头浏览器，人工点开几个商家确认能看到电话）
npm run auth
#    会保存到 data/2gis-storage-state.json

# 2) 打开你的代理（建议吉尔吉斯斯坦住宅 IP），然后浏览器方式补全
$env:CRAWL_ENRICH_BROWSER='1'
$env:CRAWL_PROXY='http://user:pass@host:port'            # 可选，按你的代理格式
$env:CRAWL_STORAGE_STATE='data/2gis-storage-state.json'  # 可选，复用已过验证的 cookie
$env:CRAWL_BROWSER_HEADLESS='0'                          # 可选，有头模式调试
npm run crawl
```

可用环境变量：

| 变量 | 说明 |
| --- | --- |
| `CRAWL_ENRICH_BROWSER=1` | 启用 Playwright 浏览器补全（否则默认走 `fetch`） |
| `CRAWL_BROWSER_EXECUTABLE` | 指定 Chromium/Chrome/Edge 路径（默认自动找 Edge → Chrome → ms-playwright） |
| `CRAWL_PROXY` | 代理地址，如 `http://ip:port` 或 `socks5://ip:port` |
| `CRAWL_STORAGE_STATE` | 手动过验证导出的 storageState 路径，复用 cookie/localStorage |
| `CRAWL_BROWSER_HEADLESS=0` | 有头模式（调试用） |
| `CRAWL_ENRICH_DELAY_MS` | 每家店之间的间隔（默认 3000ms，串行） |

> 注意：2gis.kg 对机房 IP / 国内 IP 权重很高，几乎必出 `Forbidden`；**住宅代理（尤其吉尔吉斯斯坦）是关键**。务必串行、别并发，否则会话容易被封。

## 补全：auto.doska.kg（无需 Key，直接拿电话 / WhatsApp）

吉尔吉斯本地汽修/СТО 服务广告，页面明文电话，很多带 WhatsApp，反爬温和，机房 IP 也能连：

```bash
npm run crawl:doska
```

- 范围：比什凯克（`region=1` = Бишкек / Чуйская обл.），采集「Услуги」下的汽修/СТО/钣喷/轮胎/汽车电工等广告。
- 电话接口：`GET /ajax:phone/?id=<adId>` → `{"phones":[{"n","tel","links"}]}`，`links` 里的 `wa.me/...` 即 WhatsApp。
- 结果写入 `data/places.json`（`query_id=doska_services`），与 2GIS/Yandex 数据并存。

## 接口参数（已内置在 crawler 里）

- `key`：密钥（必填）
- `q`：俄语搜索词
- `region_id`：`112`（Кыргызстан 全国）；脚本再按「比什凯克中心 + 半径」切片，并只保留 `city_alias=bishkek`
- `locale`：`ru_KG`（吉尔吉斯俄语）/ `ky_KG`（吉尔吉斯语）
- `page_size`：每页最多 10（免费 Key 限制，page 1~5 → 单查询最多 50 条）
- `fields`：`items.point,items.address,items.name,items.contact_groups,items.org,items.reviews,...`
- `type=branch`：只搜商户门店

## 导出字段

名称、城市、地址、电话、WhatsApp、网站、邮箱、分类、服务类型、是否品牌授权、评分、评论数、经度、纬度、来源查询、2GIS链接、采集时间。

## 注意事项 / 坑点

- **免费 Demo Key 拿不到联系方式**：3.0 `items` 不返回 `contact_groups`、2.0 接口 403。脚本会在爬取后逐个打开 `2gis.kg/bishkek/firm/{branchId}` 门店页，从 SSR 内嵌 JSON / `tel:` / `wa.me` 链接里补全电话和 WhatsApp；但 **2gis.kg 现在对部分网络启用了 JS 人机验证（servicepipe 挑战页）**，纯 `fetch` 拿不到真实页面，此时会连续失败 5 次后自动停止。
- **要稳定拿到电话/WhatsApp，请用有 `contact_groups` 权限的 2GIS Key**（付费/商业版），重跑后脚本会直接从 API 结果里解析，不需要抓门店页。
- **门店页 URL 用 branch id**：`items[].id` 是门店 id，`items[].org.id` 是组织 id；2gis.kg 门店页只认门店 id，脚本已修正。
- **电话不是每家都有**：很多 СТО 只留 WhatsApp；WhatsApp 会单独提取到 WhatsApp 列。
- **Demo key 1000 次用完即停**：适合原型采集；批量长期同步要订阅。
- **搜索词必须俄语**：中文几乎搜不到结果。
- **评分字段**：优先取 `items.reviews`（`general_rating`/`general_review_count`）；若某 key/套餐不支持该字段，脚本会自动降级为基础字段（评分显示 `—`）。
- 2GIS 是官方授权 API，和爬虫不是一回事，拿到的数据可合规入库对接业务。
