import { validateTerrain, parseASC, terrainStats, geoToGrid, sampleElevation } from '../lib/terrain.js';
import { validateOptions, optimize, viewshed, lineOfSight, generateCandidates } from '../lib/analysis.js';
import { demoState } from '../lib/demo.js';
import { readState, mutateState, readManifest, switchRegion, addRegion } from './storage.js';
import { collectOSM, collectWeather, collectTerrain } from './providers.js';
import { regionList, createRegionWorkspace } from '../lib/workspaces.js';
import { REGION_DEM_CACHE } from '../lib/region-dem-cache.js';

export function jsonResponse(data,status=200) {return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
async function bodyJSON(request){
  const reader=request.body?.getReader(),parts=[];let size=0;
  if(reader)while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1_500_000){await reader.cancel();const e=new Error('请求体最大 1.5 MB');e.status=413;throw e;}parts.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.byteLength;}
  try{const data=JSON.parse(new TextDecoder().decode(bytes));if(!data||typeof data!=='object'||Array.isArray(data))throw new Error();return data;}catch{throw new Error('请求不是有效 JSON 对象');}
}
function validLocation(dem,lon,lat){if(!Number.isFinite(lon)||!Number.isFinite(lat)||lon<dem.bounds[0]||lon>dem.bounds[2]||lat<dem.bounds[1]||lat>dem.bounds[3])throw new Error('坐标须在当前 DEM 范围内，采用 WGS84 经纬度');}
function cleanPoint(input,terrain,id){
  const lon=Number(input.lon),lat=Number(input.lat),cost=Number(input.cost??2),height=Number(input.height??8);
  validLocation(terrain,lon,lat);
  if(!String(input.name||'').trim())throw new Error('请输入观测点名称');
  if(!Number.isFinite(cost)||cost<.1||cost>100||!Number.isFinite(height)||height<.5||height>100)throw new Error('成本应为 0.1–100，高度应为 0.5–100 米');
  const status=input.status||'available';if(!['available','excluded'].includes(status))throw new Error('观测点状态无效');
  return {id,name:String(input.name).trim().slice(0,80),lon,lat,cost,height,status,locked:input.locked===true,source:String(input.source||'手动录入').slice(0,100)};
}
function cleanMission(input,terrain,id){
  const lon=Number(input.lon),lat=Number(input.lat);validLocation(terrain,lon,lat);
  if(!String(input.name||'').trim())throw new Error('请输入任务名称');
  if(!['pending','active','done'].includes(input.status||'pending')||!['low','medium','high'].includes(input.priority||'medium'))throw new Error('任务状态或优先级无效');
  return {id,name:String(input.name).trim().slice(0,100),team:String(input.team||'待分配').slice(0,80),lon,lat,status:input.status||'pending',priority:input.priority||'medium',description:String(input.description||'').slice(0,1000),createdAt:input.createdAt||new Date().toISOString()};
}
function validateFeatures(input){
  if(input?.type!=='FeatureCollection'||!Array.isArray(input.features)||input.features.length>1000)throw new Error('需要最多 1000 个要素的 GeoJSON FeatureCollection');
  for(const f of input.features){
    if(f.type!=='Feature'||!['Point','LineString'].includes(f.geometry?.type))throw new Error('GeoJSON 仅支持 Point、LineString');
    const cs=f.geometry.type==='Point'?[f.geometry.coordinates]:f.geometry.coordinates;
    if(!Array.isArray(cs)||!cs.length||cs.length>10000||!cs.every(p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90))throw new Error('GeoJSON 坐标无效');
  }
  return input;
}
export async function handleAPI(request,env) {
  const url=new URL(request.url),path=url.pathname,method=request.method;
  env={...env,expectedRegionId:request.headers.get('X-Region-Id')||null};
  try {
    if(['POST','PUT','PATCH','DELETE'].includes(method)){
      const origin=request.headers.get('Origin');if(origin&&origin!==url.origin)return jsonResponse({error:'拒绝跨源写入'},403);
      if(Number(request.headers.get('content-length')||0)>1_500_000)return jsonResponse({error:'请求体过大'},413);
      if(method!=='DELETE'&&!request.headers.get('content-type')?.includes('application/json'))return jsonResponse({error:'请使用 application/json'},415);
    }
    if(path==='/api/health'&&method==='GET')return jsonResponse({ok:true,version:'1.1.0',storage:env.LOCAL?'local-file':'R2',crs:'EPSG:4326'});
    if(path==='/api/bootstrap'&&method==='GET'){const {state,manifest}=await readState(env);return jsonResponse({...state,regions:regionList(manifest),stats:terrainStats(state.terrain),storage:env.LOCAL?'本地文件持久化':'云端持久化'});}
    if(path==='/api/regions'&&method==='GET'){const {manifest}=await readManifest(env);return jsonResponse({activeRegionId:manifest.activeRegionId,regions:regionList(manifest)});}
    if(path==='/api/regions/select'&&method==='POST'){const body=await bodyJSON(request);return jsonResponse(await switchRegion(env,String(body.regionId||'')));}
    if(path==='/api/regions'&&method==='POST'){return jsonResponse(await addRegion(env,await bodyJSON(request)),201);}
    if(path==='/api/regions/terrain'&&method==='POST'){
      const body=await bodyJSON(request),{state:current}=await readState(env),id=current.region.id,started=Date.now();
      const cache=REGION_DEM_CACHE[id];let terrain;
      if(body.source==='cache'){if(!cache)throw new Error('该研究区没有预置高程，请在线采集或导入');terrain=structuredClone(cache);}
      else if(body.source==='srtm'){
        const rows=Number(body.rows??17);if(![17,33,49].includes(rows))throw new Error('在线采样网格应为17、33或49');
        const last=current.collections.find(c=>c.source==='srtm');if(last&&Date.now()-Date.parse(last.at)<60000)return jsonResponse({error:'高程采集每 60 秒可执行一次'},429);
        try{terrain={...await collectTerrain(current.terrain.bounds,rows),name:current.region.name+'研究区 · SRTM 高程'};}catch(error){await mutateState({...env,expectedRegionId:id},s=>{s.collections.unshift({id:crypto.randomUUID(),source:'srtm',at:new Date().toISOString(),status:'failed',count:0,durationMs:Date.now()-started,error:error.message});s.collections=s.collections.slice(0,60);});return jsonResponse({error:error.message},502);}
      }else throw new Error('高程来源应为 cache 或 srtm');
      validateTerrain(terrain);
      return jsonResponse(await mutateState({...env,expectedRegionId:id},s=>{
        const manual=s.points.filter(p=>!p.source?.startsWith('DEM 自动候选')&&p.lon>=terrain.bounds[0]&&p.lon<=terrain.bounds[2]&&p.lat>=terrain.bounds[1]&&p.lat<=terrain.bounds[3]);
        s.terrain=terrain;s.points=[...manual,...generateCandidates(terrain).filter(p=>!manual.some(m=>m.id===p.id)).slice(0,48-manual.length)];
        s.missions=s.missions.filter(m=>m.lon>=terrain.bounds[0]&&m.lon<=terrain.bounds[2]&&m.lat>=terrain.bounds[1]&&m.lat<=terrain.bounds[3]);
        s.lastRun=null;s.runs=[];s.collections.unshift({id:crypto.randomUUID(),source:'srtm',at:new Date().toISOString(),status:'success',count:terrain.elevations.length,durationMs:Date.now()-started,mode:body.source,error:null});s.collections=s.collections.slice(0,60);
        return {ok:true,regionId:id,source:terrain.source,rows:terrain.rows};
      }));
    }
    if(path==='/api/optimize'&&method==='POST'){
      const body=await bodyJSON(request),options=validateOptions(body);
      const result=await mutateState(env,s=>{const mission=s.missions.find(m=>m.id===body.missionId)||s.missions.find(m=>m.status==='active');const r=optimize(s.terrain,s.points,options,mission);s.lastRun=r;s.runs.unshift({...r,mask:undefined,targets:undefined});s.runs=s.runs.slice(0,30);return r;});
      return jsonResponse(result);
    }
    if(path==='/api/viewshed'&&method==='POST'){
      const body=await bodyJSON(request),{state:s}=await readState(env),p=s.points.find(p=>p.id===body.pointId);if(!p)return jsonResponse({error:'观测点不存在'},404);
      const options={...body,observerHeight:body.observerHeight??p.height};return jsonResponse(viewshed(s.terrain,p,options,s.missions.find(m=>m.status==='active')));
    }
    if(path==='/api/profile'&&method==='POST'){
      const b=await bodyJSON(request),{state:s}=await readState(env),p=s.points.find(p=>p.id===b.pointId);if(!p)return jsonResponse({error:'观测点不存在'},404);
      validLocation(s.terrain,Number(b.lon),Number(b.lat));return jsonResponse(lineOfSight(s.terrain,geoToGrid(s.terrain,p.lon,p.lat),geoToGrid(s.terrain,Number(b.lon),Number(b.lat)),validateOptions(b),true));
    }
    if(path==='/api/points'&&method==='POST'){
      const b=await bodyJSON(request);return jsonResponse(await mutateState(env,s=>{if(s.points.length>=48)throw new Error('最多支持 48 个候选点');const p=cleanPoint(b,s.terrain,`OP-${crypto.randomUUID().slice(0,6)}`);s.points.push(p);s.lastRun=null;return p;}),201);
    }
    const pm=path.match(/^\/api\/points\/([a-zA-Z0-9-]+)$/);
    if(pm&&['PUT','DELETE','PATCH'].includes(method)){
      const b=method==='DELETE'?null:await bodyJSON(request);
      return jsonResponse(await mutateState(env,s=>{const i=s.points.findIndex(p=>p.id===pm[1]);if(i<0){const e=new Error('观测点不存在');e.status=404;throw e;}if(method==='DELETE'){s.points.splice(i,1);s.lastRun=null;return {ok:true};}const p=cleanPoint({...s.points[i],...b},s.terrain,pm[1]);s.points[i]=p;s.lastRun=null;return p;}));
    }
    if(path==='/api/missions'&&method==='POST'){
      const b=await bodyJSON(request);return jsonResponse(await mutateState(env,s=>{if(s.missions.length>=100)throw new Error('最多保留 100 项任务');const m=cleanMission(b,s.terrain,`SAR-${crypto.randomUUID().slice(0,6)}`);s.missions.unshift(m);s.lastRun=null;return m;}),201);
    }
    const mm=path.match(/^\/api\/missions\/([a-zA-Z0-9-]+)$/);
    if(mm&&['PUT','DELETE'].includes(method)){
      const b=method==='DELETE'?null:await bodyJSON(request);return jsonResponse(await mutateState(env,s=>{const i=s.missions.findIndex(m=>m.id===mm[1]);if(i<0){const e=new Error('任务不存在');e.status=404;throw e;}if(method==='DELETE'){s.missions.splice(i,1);s.lastRun=null;return {ok:true};}const m=cleanMission({...s.missions[i],...b},s.terrain,mm[1]);s.missions[i]=m;s.lastRun=null;return m;}));
    }
    if(path==='/api/import'&&method==='POST'){
      const b=await bodyJSON(request);
      if(b.kind==='geojson'){const features=validateFeatures(b.data);return jsonResponse(await mutateState(env,s=>{s.features=features;return {count:features.features.length};}));}
      const dem=b.kind==='asc'?parseASC(String(b.data),b.name):validateTerrain(b.data);
      return jsonResponse(await mutateState(env,s=>{const b=s.region.bounds,d=dem.bounds;if(d[2]<b[0]||d[0]>b[2]||d[3]<b[1]||d[1]>b[3])throw new Error('DEM 不在当前山地研究区，请先在中国地图创建或选择对应研究区');s.terrain=dem;s.points=generateCandidates(dem);s.missions=[];s.lastRun=null;s.runs=[];s.features={type:'FeatureCollection',features:[]};return {ok:true,stats:terrainStats(dem)};}));
    }
    if(path==='/api/collect'&&method==='POST'){
      const b=await bodyJSON(request),{state:s}=await readState(env),started=Date.now();
      if(!['osm','weather','sample'].includes(b.source))throw new Error('未知数据源');
      if(s.collections.some(c=>c.source===b.source&&Date.now()-Date.parse(c.at)<60000))return jsonResponse({error:'同一数据源每 60 秒可采集一次'},429);
      let data,err=null;
      try{data=b.source==='osm'?await collectOSM(s.terrain.bounds):b.source==='weather'?await collectWeather((s.terrain.bounds[0]+s.terrain.bounds[2])/2,(s.terrain.bounds[1]+s.terrain.bounds[3])/2):{type:'FeatureCollection',features:s.points.slice(0,6).map(p=>({type:'Feature',properties:{name:p.name,source:'离线合成示例'},geometry:{type:'Point',coordinates:[p.lon,p.lat]}}))};}catch(e){err=String(e.message||e).slice(0,220);}
      const log={id:crypto.randomUUID(),source:b.source,at:new Date().toISOString(),status:err?'failed':'success',count:data?.features?.length??(data?1:0),durationMs:Date.now()-started,error:err,bounds:s.terrain.bounds};
      await mutateState(env,state=>{if(state.terrain.bounds.join(',')!==s.terrain.bounds.join(','))throw new Error('采集期间研究区已改变，请重新采集');state.collections.unshift(log);state.collections=state.collections.slice(0,60);if(data){if(b.source==='weather')state.weather=data;else state.features=data;}return log;});
      return jsonResponse({log,data},err?502:200);
    }
    if(path==='/api/export'&&method==='GET'){
      const {state:s}=await readState(env),selected=new Set(s.lastRun?.selectedIds||[]);
      const data={type:'FeatureCollection',name:'山行观测点方案',metadata:{crs:'EPSG:4326',region:s.region,dem:s.terrain.source,synthetic:s.terrain.synthetic,options:s.lastRun?.options,coverage:s.lastRun?.coverage,generatedAt:new Date().toISOString()},features:s.points.map(p=>({type:'Feature',id:p.id,properties:{...p,selected:selected.has(p.id),elevation:sampleElevation(s.terrain,...Object.values(geoToGrid(s.terrain,p.lon,p.lat)))},geometry:{type:'Point',coordinates:[p.lon,p.lat]}}))};
      return new Response(JSON.stringify(data,null,2),{headers:{'Content-Type':'application/geo+json; charset=utf-8','Content-Disposition':'attachment; filename="observation-plan.geojson"'}});
    }
    if(path==='/api/reset'&&method==='POST'){const b=await bodyJSON(request);if(b.confirm!=='RESET')throw new Error('需要 confirm=RESET');return jsonResponse(await mutateState(env,s=>{const next=createRegionWorkspace(s.region);Object.keys(s).forEach(k=>delete s[k]);Object.assign(s,next);return {ok:true};}));}
    return jsonResponse({error:'接口不存在'},404);
  } catch(error){return jsonResponse({error:String(error.message||error)},error.status||400);}
}
