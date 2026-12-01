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
  country_cn: '乌兹别克斯坦',
  country_ru: 'Узбекистан',
  city_cn: '塔什干',
  city_ru: 'Ташкент',

  alias: 'tashkent', // 2GIS 站点城市别名：https://2gis.uz/tashkent/firm/{id}
  host: '2gis.uz', // 2GIS 站点域名（门店页补全用）
  region_id: 208, // Catalog API region_id
  locale: 'ru_UZ',
  tz: 'Asia/Tashkent',

  dial: '998', // 国际区号（不带 +）
  nsn: 9, // 国内号码位数：+998 90 123 45 67
  trunk: '', // 乌兹别克斯坦本地按 9 位直拨，无长途前缀

  // 切片中心 + 半径（米），用于绕开免费 Key「单查询最多 50 条」的上限
  lat: 41.3111,
  lon: 69.2797,
  radius: 26000,
}

export default CITY
