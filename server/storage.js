import { findMountain, customRegion } from '../lib/regions.js';
import { getRegion, createRegionWorkspace } from '../lib/workspaces.js';

const LEGACY_STATE_KEY='ridge-rescue/state-v1.json',MANIFEST_KEY='ridge-rescue/regions-v2.json';
const workspaceKey=id=>'ridge-rescue/regions/'+id+'.json';
const writeOptions=etag=>({onlyIf:etag?{etagMatches:etag}:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}});
function conflict(message='数据刚被其他操作更新，请刷新后重试'){const e=new Error(message);e.status=409;return e;}
function checkRegion(env,manifest){if(env.expectedRegionId&&env.expectedRegionId!==manifest.activeRegionId)throw conflict('当前研究区已切换，请刷新后再操作');}
export async function readManifest(env){
  if(!env.BUCKET)throw new Error('未配置持久化存储 BUCKET，请使用 npm start 或正确配置托管绑定');
  let object=await env.BUCKET.get(MANIFEST_KEY);
  if(object)return {manifest:JSON.parse(await object.text()),etag:object.etag};
  const legacy=await env.BUCKET.get(LEGACY_STATE_KEY),previous=legacy?JSON.parse(await legacy.text()):null;
  let region=findMountain('qingcheng');
  if(previous&&!previous.terrain.bounds.every((v,i)=>Math.abs(v-region.bounds[i])<1e-7)){
    const [w,s,e,n]=previous.terrain.bounds;
    region={id:'legacy-import',name:String(previous.terrain.name||'原有研究区').slice(0,50),province:'自定义',provinceCode:'',lon:(w+e)/2,lat:(s+n)/2,bounds:previous.terrain.bounds,group:'自定义',english:'IMPORTED STUDY AREA',builtin:false};
  }
  const initial=previous?{...previous,version:2,region}:createRegionWorkspace(region);
  // The original v1 file is deliberately retained as an upgrade backup.
  await env.BUCKET.put(workspaceKey(region.id),JSON.stringify(initial),writeOptions(null));
  const manifest={version:2,activeRegionId:region.id,customRegions:region.builtin?[]:[region],savedRegionIds:[region.id],updatedAt:new Date().toISOString()};
  await env.BUCKET.put(MANIFEST_KEY,JSON.stringify(manifest),writeOptions(null));
  object=await env.BUCKET.get(MANIFEST_KEY);
  if(!object)throw conflict('研究区目录初始化失败，请重试');
  return {manifest:JSON.parse(await object.text()),etag:object.etag};
}
export async function readState(env){
  const {manifest}=await readManifest(env);checkRegion(env,manifest);
  const id=manifest.activeRegionId,region=getRegion(manifest,id);
  if(!region)throw new Error('当前研究区目录缺失');
  const object=await env.BUCKET.get(workspaceKey(id));
  const state=object?JSON.parse(await object.text()):createRegionWorkspace(region);
  state.region={...region};
  return {state,etag:object?.etag||null,key:workspaceKey(id),manifest};
}
export async function mutateState(env,mutator){
  let boundRegionId;
  for(let attempt=0;attempt<5;attempt++){
    const {state,etag,key}=await readState(env);
    if(boundRegionId&&boundRegionId!==state.region.id)throw conflict('保存期间研究区已改变，请重新操作');
    boundRegionId=state.region.id;
    const result=await mutator(state);state.updatedAt=new Date().toISOString();
    if(await env.BUCKET.put(key,JSON.stringify(state),writeOptions(etag)))return result;
  }
  throw conflict();
}
async function mutateManifest(env,fn){
  for(let attempt=0;attempt<5;attempt++){
    const {manifest,etag}=await readManifest(env);checkRegion(env,manifest);
    const result=await fn(manifest);manifest.updatedAt=new Date().toISOString();
    if(await env.BUCKET.put(MANIFEST_KEY,JSON.stringify(manifest),writeOptions(etag)))return result;
  }
  throw conflict();
}
export async function switchRegion(env,id){
  return mutateManifest(env,async manifest=>{
    const region=getRegion(manifest,id);if(!region)throw new Error('请选择已存在的山地研究区');
    const key=workspaceKey(id),old=await env.BUCKET.get(key);
    if(!old)await env.BUCKET.put(key,JSON.stringify(createRegionWorkspace(region)),writeOptions(null));
    manifest.activeRegionId=id;if(!manifest.savedRegionIds.includes(id))manifest.savedRegionIds.push(id);
    return {ok:true,region};
  });
}
export async function addRegion(env,input){
  const region=customRegion(input);
  return mutateManifest(env,async manifest=>{
    if(manifest.customRegions.length>=20)throw new Error('最多可保存 20 个自定义研究区');
    await env.BUCKET.put(workspaceKey(region.id),JSON.stringify(createRegionWorkspace(region)),writeOptions(null));
    manifest.customRegions.push(region);manifest.savedRegionIds.push(region.id);manifest.activeRegionId=region.id;
    return {ok:true,region};
  });
}
