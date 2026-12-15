export async function fetchJSON(url,init={},timeout=20000) {
  const response=await fetch(url,{...init,signal:AbortSignal.timeout(timeout),headers:{Accept:'application/json','User-Agent':'RidgeRescueGIS/1.0',...init.headers}});
  if(!response.ok)throw new Error(`数据服务返回 HTTP ${response.status}`);
  const text=await response.text();if(text.length>5_000_000)throw new Error('上游响应过大');
  return JSON.parse(text);
}
export function overpassQuery(bounds) {
  const [w,s,e,n]=bounds;
  return `[out:json][timeout:20];(node["natural"="peak"](${s},${w},${n},${e});node["tourism"="viewpoint"](${s},${w},${n},${e});way["highway"~"path|footway|track"](${s},${w},${n},${e});node["amenity"="shelter"](${s},${w},${n},${e}););out body geom;`;
}
export function osmToGeoJSON(data) {
  return {type:'FeatureCollection',features:(data.elements||[]).slice(0,1000).flatMap(e=>{
    const geometry=e.type==='node'?{type:'Point',coordinates:[e.lon,e.lat]}:e.geometry?.length>1?{type:'LineString',coordinates:e.geometry.map(p=>[p.lon,p.lat])}:null;
    return geometry?[{type:'Feature',id:`osm-${e.type}-${e.id}`,properties:{...e.tags,osmId:e.id,source:'© OpenStreetMap contributors / ODbL'},geometry}]:[];
  })};
}
export async function collectOSM(bounds) {
  if((bounds[2]-bounds[0])*(bounds[3]-bounds[1])>.025)throw new Error('OSM 采集范围过大，请缩小研究区');
  const data=await fetchJSON('https://overpass-api.de/api/interpreter',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({data:overpassQuery(bounds)})},28000);
  if(data.remark)throw new Error(`Overpass 未完整返回数据：${String(data.remark).slice(0,150)}`);
  return osmToGeoJSON(data);
}
export async function collectWeather(lon,lat) {
  const p=new URLSearchParams({latitude:String(lat),longitude:String(lon),current:'temperature_2m,precipitation,weather_code,wind_speed_10m',hourly:'visibility',forecast_days:'1',timezone:'Asia/Shanghai'});
  const data=await fetchJSON(`https://api.open-meteo.com/v1/forecast?${p}`);
  if(!data.current)throw new Error('天气服务未返回 current 数据');
  return {current:data.current,units:data.current_units,source:'Open-Meteo / CC BY 4.0',fetchedAt:new Date().toISOString(),timezone:data.timezone};
}
export async function collectTerrain(bounds,rows=17){
  const [w,s,e,n]=bounds,locations=[];
  for(let y=0;y<rows;y++)for(let x=0;x<rows;x++)locations.push(`${n-y/(rows-1)*(n-s)},${w+x/(rows-1)*(e-w)}`);
  const elevations=[];
  for(let i=0;i<locations.length;i+=100){
    if(i)await new Promise(resolve=>setTimeout(resolve,1300));
    const params=new URLSearchParams({locations:locations.slice(i,i+100).join('|'),interpolation:'bilinear'});
    const data=await fetchJSON('https://api.opentopodata.org/v1/srtm90m?'+params,{},18000);
    if(data.status!=='OK'||data.results?.length!==Math.min(100,locations.length-i)||data.results.some(p=>!Number.isFinite(p.elevation)))throw new Error(data.error||'高程采集不完整或含 NoData，未替换当前地形');
    elevations.push(...data.results.map(p=>p.elevation));
  }
  return {rows,cols:rows,bounds:[...bounds],elevations,crs:'EPSG:4326',source:'OpenTopoData / SRTM90m（在线规则网格采样，非实测 DEM）',synthetic:false,dataset:'srtm90m',fetchedAt:new Date().toISOString(),upstreamResolutionMeters:90,provider:'OpenTopoData',sampleCount:rows*rows};
}
