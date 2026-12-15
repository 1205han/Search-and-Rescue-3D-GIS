/** Study-area centres are navigation references, not surveyed summit coordinates. */
const REGION_ROWS=[
  ['qingcheng','青城山','四川','510000',103.564,30.904,'西南','Qingcheng'],
  ['emeishan','峨眉山','四川','510000',103.332,29.519,'西南','Emei'],
  ['gonggashan','贡嘎山','四川','510000',101.879,29.596,'西南','Gongga'],
  ['siguniangshan','四姑娘山','四川','510000',102.902,31.104,'西南','Siguniang'],
  ['huangshan','黄山','安徽','340000',118.155,30.145,'华东','Huangshan'],
  ['jiuhuashan','九华山','安徽','340000',117.804,30.483,'华东','Jiuhua'],
  ['taishan','泰山','山东','370000',117.100,36.267,'华东','Taishan'],
  ['laoshan','崂山','山东','370000',120.621,36.190,'华东','Laoshan'],
  ['huashan','华山','陕西','610000',110.083,34.477,'西北','Huashan'],
  ['taibaishan','太白山','陕西','610000',107.768,33.963,'西北','Taibai'],
  ['hengshan-north','恒山','山西','140000',113.715,39.674,'华北','Hengshan North'],
  ['wutaishan','五台山','山西','140000',113.566,39.016,'华北','Wutai'],
  ['songshan','嵩山','河南','410000',112.935,34.510,'华中','Songshan'],
  ['hengshan-south','衡山','湖南','430000',112.708,27.254,'华中','Hengshan South'],
  ['zhangjiajie','张家界·武陵源','湖南','430000',110.500,29.333,'华中','Wulingyuan'],
  ['wudangshan','武当山','湖北','420000',111.004,32.404,'华中','Wudang'],
  ['lushan','庐山','江西','360000',115.974,29.574,'华东','Lushan'],
  ['sanqingshan','三清山','江西','360000',118.064,28.914,'华东','Sanqing'],
  ['wuyishan','武夷山','福建','350000',117.968,27.717,'华东','Wuyi'],
  ['yandangshan','雁荡山','浙江','330000',121.066,28.359,'华东','Yandang'],
  ['tiantaishan','天台山','浙江','330000',121.037,29.256,'华东','Tiantai'],
  ['tianmushan','天目山','浙江','330000',119.439,30.344,'华东','Tianmu'],
  ['fanjingshan','梵净山','贵州','520000',108.692,27.906,'西南','Fanjing'],
  ['yulongxueshan','玉龙雪山','云南','530000',100.175,27.098,'西南','Yulong'],
  ['meilixueshan','梅里雪山','云南','530000',98.675,28.438,'西南','Meili'],
  ['changbaishan','长白山','吉林','220000',128.055,42.006,'东北','Changbai'],
  ['tianshan-bogda','天山·博格达峰','新疆','650000',88.314,43.793,'西北','Bogda'],
  ['wuzhishan','五指山','海南','460000',109.675,18.899,'华南','Wuzhi'],
  ['yushan','玉山','台湾','710000',120.957,23.470,'东南','Yushan'],
  ['damaoshan','大帽山','香港','810000',114.125,22.411,'华南','Tai Mo Shan']
];
export function studyBounds(lon,lat,sideKm=8){
  const dLat=sideKm/111.32/2,dLon=dLat/Math.cos(lat*Math.PI/180);
  return [lon-dLon,lat-dLat,lon+dLon,lat+dLat].map(v=>Math.round(v*1e6)/1e6);
}
export const MOUNTAIN_REGIONS=REGION_ROWS.map(([id,name,province,provinceCode,lon,lat,group,english])=>({id,name,province,provinceCode,lon,lat,group,english,bounds:id==='qingcheng'?[103.532,30.868,103.596,30.924]:studyBounds(lon,lat),builtin:true,locationNote:'研究区定位参考，非测量峰顶坐标'}));
export function findMountain(id){return MOUNTAIN_REGIONS.find(r=>r.id===id);}
export function customRegion(input,id){
  const name=String(input.name||'').trim(),lon=Number(input.lon),lat=Number(input.lat),sideKm=Number(input.sideKm??8);
  if(!name||name.length>50)throw new Error('山地名称须为 1–50 个字符');
  if(!Number.isFinite(lon)||!Number.isFinite(lat)||lon<73||lon>136||lat<3||lat>54)throw new Error('请选择中国范围内的经纬度（经度73–136，纬度3–54）');
  if(!Number.isFinite(sideKm)||sideKm<2||sideKm>24)throw new Error('研究区边长应为 2–24 km');
  return {id:id||'custom-'+crypto.randomUUID().slice(0,8),name,province:String(input.province||'自定义').slice(0,30),provinceCode:/^\d{6}$/.test(String(input.provinceCode))?String(input.provinceCode):'',lon,lat,bounds:studyBounds(lon,lat,sideKm),group:'自定义',english:'CUSTOM STUDY AREA',builtin:false,locationNote:'用户指定的研究区中心'};
}
