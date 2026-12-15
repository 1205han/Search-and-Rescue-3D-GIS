/** Fetch public SRTM elevation grids; checkpoints each batch. No synthetic fallback is saved as real DEM. */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {MOUNTAIN_REGIONS} from '../lib/regions.js';
import {validateTerrain} from '../lib/terrain.js';
const rows=33,cols=33;
await mkdir('data',{recursive:true});
let saved={};try{saved=JSON.parse(await readFile('data/regions-dem.json','utf8'));}catch{}
let partial={};try{partial=JSON.parse(await readFile('data/regions-dem-partial.json','utf8'));}catch{}
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let lastRequest=0;
async function checkpoint(){await writeFile('data/regions-dem.json',JSON.stringify(saved));await writeFile('lib/region-dem-cache.js','// Generated SRTM90m snapshots; exact sampling metadata is kept in each grid.\nexport const REGION_DEM_CACHE='+JSON.stringify(saved)+';\n');await writeFile('data/regions-dem-partial.json',JSON.stringify(partial));}
let requests=0,failures=0;
for(const region of MOUNTAIN_REGIONS){
  if(saved[region.id]?.rows===rows){console.log('cached '+region.name);continue;}
  const [w,s,e,n]=region.bounds,locations=[];
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++)locations.push(`${n-y/(rows-1)*(n-s)},${w+x/(cols-1)*(e-w)}`);
  const elevations=partial[region.id]||[];
  try{
    for(let start=elevations.length;start<locations.length;start+=100){
      let results,error;
      for(let attempt=0;attempt<3;attempt++){
        await pause(Math.max(0,1250-(Date.now()-lastRequest)));lastRequest=Date.now();requests++;
        try{const params=new URLSearchParams({locations:locations.slice(start,start+100).join('|'),interpolation:'bilinear'}),r=await fetch('https://api.opentopodata.org/v1/srtm90m?'+params,{signal:AbortSignal.timeout(25000),headers:{'User-Agent':'RidgeRescueGIS/1.1'}}),d=await r.json();if(!r.ok||d.status!=='OK')throw new Error(d.error||`HTTP ${r.status}`);results=d.results;if(results.length!==Math.min(100,locations.length-start)||results.some(p=>!Number.isFinite(p.elevation)))throw new Error('SRTM 返回 NoData 或数据缺失');break;}catch(e){error=e;await pause(2000*(attempt+1));}
      }
      if(!results)throw error;
      elevations.push(...results.map(p=>p.elevation));partial[region.id]=elevations;await writeFile('data/regions-dem-partial.json',JSON.stringify(partial));
    }
    saved[region.id]={...validateTerrain({name:region.name+'研究区 · SRTM 高程',rows,cols,bounds:region.bounds,elevations,source:'OpenTopoData / SRTM90m（规则采样网格，非实测 DEM）',synthetic:false}),dataset:'srtm90m',fetchedAt:new Date().toISOString(),upstreamResolutionMeters:90,provider:'OpenTopoData',sampleCount:rows*cols};
    delete partial[region.id];await checkpoint();console.log(`SRTM ${Object.keys(saved).length}/${MOUNTAIN_REGIONS.length}: ${region.name}, ${rows}×${cols}, ${Math.min(...elevations)}–${Math.max(...elevations)}m`);
  }catch(error){failures++;console.error(region.name+': '+error.message);await checkpoint();}
}
await checkpoint();console.log(JSON.stringify({regions:Object.keys(saved).length,requests,failures}));
if(failures)process.exitCode=1;
