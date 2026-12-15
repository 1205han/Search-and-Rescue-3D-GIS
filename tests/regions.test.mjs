import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {memoryEnv,call} from './helpers.mjs';
import {demoState} from '../lib/demo.js';
import {MOUNTAIN_REGIONS} from '../lib/regions.js';
import {REGION_DEM_CACHE} from '../lib/region-dem-cache.js';
import {validateTerrain,terrainStats} from '../lib/terrain.js';
import {createRegionWorkspace} from '../lib/workspaces.js';

test('30 个山地均有来源明确的真实高程网格，可生成有效独立方案',()=>{
  assert.equal(MOUNTAIN_REGIONS.length,30);assert.equal(Object.keys(REGION_DEM_CACHE).length,30);
  for(const region of MOUNTAIN_REGIONS){const dem=REGION_DEM_CACHE[region.id];assert.equal(dem.synthetic,false,region.name);validateTerrain(dem);assert.equal(dem.elevations.length,1089);assert.ok(dem.fetchedAt);assert.ok(terrainStats(dem).max>terrainStats(dem).min);const s=createRegionWorkspace(region);assert.ok(s.points.length>=8,region.name);assert.ok(s.lastRun.selectedIds.length>0,region.name);assert.ok(s.lastRun.cost<=20);assert.equal(s.missions.length,0);}
});
test('全国边界离线文件保留 34 个省级区域和来源附属要素',async()=>{const json=JSON.parse(await readFile(new URL('../frontend/data/china-provinces.geojson',import.meta.url),'utf8'));assert.equal(json.type,'FeatureCollection');assert.equal(json.features.filter(f=>f.properties.name).length,34);assert.ok(json.features.some(f=>String(f.properties.adcode)==='710000'));assert.ok(json.features.some(f=>String(f.properties.adcode)==='810000'));assert.ok(json.features.some(f=>f.properties.adcode==='100000_JD'));});
test('旧版青城山记录无损迁移，原始 v1 对象保留为备份',async()=>{
  const env=memoryEnv(),old=demoState();old.points[0].name='我保存的原有观测点';old.settings.testFlag='preserved';
  await env.BUCKET.put('ridge-rescue/state-v1.json',JSON.stringify(old));const response=await call(env,'/bootstrap');assert.equal(response.status,200);assert.equal(response.data.region.id,'qingcheng');assert.equal(response.data.points[0].name,'我保存的原有观测点');assert.equal(response.data.missions.length,3);assert.equal(response.data.settings.testFlag,'preserved');assert.ok(await env.BUCKET.get('ridge-rescue/state-v1.json'));assert.ok(await env.BUCKET.get('ridge-rescue/regions-v2.json'));
});
test('旧版非青城山 DEM 保留为自定义导入研究区',async()=>{const env=memoryEnv(),old=demoState();old.terrain.bounds=[118,30.1,118.08,30.18];old.terrain.name='我的原有地形';await env.BUCKET.put('ridge-rescue/state-v1.json',JSON.stringify(old));const b=(await call(env,'/bootstrap')).data;assert.equal(b.region.id,'legacy-import');assert.equal(b.region.name,'我的原有地形');assert.deepEqual(b.terrain.bounds,old.terrain.bounds);});
test('切换山地隔离任务和观测点，再切回恢复修改',async()=>{
  const env=memoryEnv();await call(env,'/bootstrap');const point=await call(env,'/points',{name:'只属于青城山的点',lon:103.56,lat:30.9});assert.equal(point.status,201);const mission=await call(env,'/missions',{name:'青城山任务',lon:103.56,lat:30.9});assert.equal(mission.status,201);
  assert.equal((await call(env,'/regions/select',{regionId:'taishan'})).status,200);const tai=(await call(env,'/bootstrap')).data;assert.equal(tai.region.name,'泰山');assert.equal(tai.terrain.synthetic,false);assert.ok(!tai.points.some(p=>p.id===point.data.id));assert.equal(tai.missions.length,0);assert.ok(tai.terrain.bounds[0]>116);
  const exported=await call(env,'/export');assert.equal(exported.data.metadata.region.id,'taishan');
  await call(env,'/regions/select',{regionId:'qingcheng'});const q=(await call(env,'/bootstrap')).data;assert.ok(q.points.some(p=>p.id===point.data.id));assert.ok(q.missions.some(m=>m.id===mission.data.id));
});
test('过期研究区请求返回409，不能写入另一个山地',async()=>{const env=memoryEnv();await call(env,'/bootstrap');await call(env,'/regions/select',{regionId:'huangshan'});const r=await call(env,'/points',{name:'过期请求',lon:118.155,lat:30.145},'POST',{'X-Region-Id':'qingcheng'});assert.equal(r.status,409);assert.ok(!(await call(env,'/bootstrap')).data.points.some(p=>p.name==='过期请求'));});
test('自定义中国山地可创建；无效坐标与未知预设被拒绝',async()=>{const env=memoryEnv(),r=await call(env,'/regions',{name:'我的秦岭研究区',province:'陕西',provinceCode:'610000',lon:108.5,lat:33.8,sideKm:8});assert.equal(r.status,201);const b=(await call(env,'/bootstrap')).data;assert.equal(b.region.name,'我的秦岭研究区');assert.equal(b.terrain.synthetic,true);assert.ok(b.terrain.source.includes('合成'));assert.equal(b.region.provinceCode,'610000');assert.equal((await call(env,'/regions',{name:'不合法',lon:0,lat:0})).status,400);assert.equal((await call(env,'/regions/select',{regionId:'not-exist'})).status,400);});
test('更新预置高程保留范围内手动点和任务，并让分析失效',async()=>{const env=memoryEnv();await call(env,'/bootstrap');const p=(await call(env,'/points',{name:'手动保留',lon:103.56,lat:30.9})).data,m=(await call(env,'/missions',{name:'任务保留',lon:103.56,lat:30.9})).data;const r=await call(env,'/regions/terrain',{source:'cache'});assert.equal(r.status,200);const b=(await call(env,'/bootstrap')).data;assert.equal(b.terrain.synthetic,false);assert.ok(b.points.some(x=>x.id===p.id));assert.ok(b.missions.some(x=>x.id===m.id));assert.equal(b.lastRun,null);assert.equal(b.runs.length,0);});
test('重置只作用于当前山地，其他研究区内容不变',async()=>{const env=memoryEnv(),p=(await call(env,'/points',{name:'保留旧区',lon:103.56,lat:30.9})).data;await call(env,'/regions/select',{regionId:'huashan'});assert.equal((await call(env,'/reset',{confirm:'RESET'})).status,200);let b=(await call(env,'/bootstrap')).data;assert.equal(b.region.id,'huashan');await call(env,'/regions/select',{regionId:'qingcheng'});b=(await call(env,'/bootstrap')).data;assert.ok(b.points.some(x=>x.id===p.id));});
test('在线高程失败保留原 DEM，成功严格按批次写入真实采样结果',async()=>{
  const original=globalThis.fetch;
  try{
    const failEnv=memoryEnv();await call(failEnv,'/regions',{name:'失败测试',lon:108.5,lat:33.8});const before=(await call(failEnv,'/bootstrap')).data.terrain;
    globalThis.fetch=async()=>{throw new Error('network unavailable');};const failed=await call(failEnv,'/regions/terrain',{source:'srtm',rows:17});assert.equal(failed.status,502);const unchanged=(await call(failEnv,'/bootstrap')).data;assert.deepEqual(unchanged.terrain.elevations,before.elevations);assert.equal(unchanged.collections[0].status,'failed');
    const env=memoryEnv();await call(env,'/regions',{name:'成功测试',lon:108.5,lat:33.8});let requests=0;
    globalThis.fetch=async url=>{requests++;const coords=new URL(url).searchParams.get('locations').split('|');assert.ok(coords.length<=100);return new Response(JSON.stringify({status:'OK',results:coords.map((p,i)=>({elevation:1000+i,dataset:'srtm90m'}))}),{headers:{'Content-Type':'application/json'}});};
    const loaded=await call(env,'/regions/terrain',{source:'srtm',rows:17});assert.equal(loaded.status,200);assert.equal(requests,3);const result=(await call(env,'/bootstrap')).data;assert.equal(result.terrain.synthetic,false);assert.equal(result.terrain.elevations.length,289);assert.equal(result.terrain.rows,17);assert.equal(result.collections[0].status,'success');
  }finally{globalThis.fetch=original;}
});
