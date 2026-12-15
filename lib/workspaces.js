import { MOUNTAIN_REGIONS, findMountain } from './regions.js';
import { REGION_DEM_CACHE } from './region-dem-cache.js';
import { createDemoTerrain } from './demo.js';
import { generateCandidates, optimize } from './analysis.js';

export function regionList(manifest){
  return [...MOUNTAIN_REGIONS,...(manifest.customRegions||[])].map(r=>({
    ...r,active:r.id===manifest.activeRegionId,saved:(manifest.savedRegionIds||[]).includes(r.id),
    cachedDem:!!REGION_DEM_CACHE[r.id],cachedRows:REGION_DEM_CACHE[r.id]?.rows||null,
    cachedAt:REGION_DEM_CACHE[r.id]?.fetchedAt||null
  }));
}
export function getRegion(manifest,id){return findMountain(id)||(manifest.customRegions||[]).find(r=>r.id===id);}
export function createRegionWorkspace(region){
  const cached=REGION_DEM_CACHE[region.id],terrain=cached?structuredClone(cached):{
    ...createDemoTerrain(),bounds:[...region.bounds],name:region.name+'研究区 · 合成占位',
    source:'参数化合成 DEM，仅用于界面和算法试运行；请采集或导入该研究区真实高程',synthetic:true
  };
  const points=generateCandidates(terrain),lastRun=optimize(terrain,points,{},null);
  return {version:2,region:{...region},terrain,points,missions:[],lastRun,runs:[{...lastRun,mask:undefined,targets:undefined}],collections:[],features:{type:'FeatureCollection',features:[]},settings:{tileUrl:'https://tile.openstreetmap.org/{z}/{x}/{y}.png'},updatedAt:new Date().toISOString()};
}
