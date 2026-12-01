// 当前采集目标（国家 / 首都）配置
// ---------------------------------------------------------------
// 每个国家一个 git 分支，切国家只改这一个文件：
//   kyrgyzstan → 比什凯克（region_id 112 / 2gis.kg / bishkek / ru_KG / +996）
//   kazakhstan → 阿斯塔纳（region_id 68  / 2gis.kz / astana  / ru_KZ / +7）
//   uzbekistan → 塔什干  （region_id 208 / 2gis.uz / tashkent / ru_UZ / +998）
//
// region_id 实测方式（Catalog API 2.0）：
//   https://catalog.api.2gis.com/2.0/region/search?key=KEY&q=Астана
// ---------------------------------------------------------------

export const CITY = {
  country_cn: '哈萨克斯坦',
  country_ru: 'Казахстан',
  city_cn: '阿斯塔纳',
  city_ru: 'Астана',

  alias: 'astana', // 2GIS 站点城市别名：https://2gis.kz/astana/firm/{id}
  host: '2gis.kz', // 2GIS 站点域名（门店页补全用）
  region_id: 68, // Catalog API region_id
  locale: 'ru_KZ',
  tz: 'Asia/Almaty',

  dial: '7', // 国际区号（不带 +）
  nsn: 10, // 国内号码位数：+7 701 123 45 67
  trunk: '8', // 本地拨号前缀：8 (701) 123-45-67

  // 切片中心 + 半径（米），用于绕开免费 Key「单查询最多 50 条」的上限
  lat: 51.1694,
  lon: 71.4491,
  radius: 28000,
}

export default CITY
