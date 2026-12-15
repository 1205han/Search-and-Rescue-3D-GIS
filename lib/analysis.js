import { dimensions, sampleElevation, geoToGrid, gridToGeo, slopeAt } from './terrain.js';

export function validateOptions(raw={}) {
  const number=(key,def,min,max,integer=false)=>{
    const v=raw[key]===undefined?def:Number(raw[key]);
    if(!Number.isFinite(v)||v<min||v>max||(integer&&!Number.isInteger(v))) throw new Error(`${key} 应在 ${min}–${max} 范围内${integer?'，且为整数':''}`);
    return v;
  };
  const algorithm=raw.algorithm||'greedy-swap';
  if(!['greedy','greedy-swap','elevation'].includes(algorithm)) throw new Error('不支持的选址算法');
  return {count:number('count',4,1,8,true),radius:number('radius',3200,200,15000),observerHeight:number('observerHeight',8,.5,100),targetHeight:number('targetHeight',1.7,0,20),budget:number('budget',20,1,1000),stride:number('stride',2,1,8,true),algorithm,curvature:raw.curvature===true,weighted:raw.weighted!==false};
}
/** Bilinear samples at <= half-cell intervals; geometric elevation, optionally refracted earth curvature. */
export function lineOfSight(dem, observer, target, options, withProfile=false) {
  const {width,height}=dimensions(dem),dx=width/(dem.cols-1),dy=height/(dem.rows-1);
  const distance=Math.hypot((target.x-observer.x)*dx,(target.y-observer.y)*dy);
  if(distance>options.radius) return {visible:false,distance,reason:'range',profile:[]};
  const steps=Math.max(2,Math.ceil(Math.hypot(target.x-observer.x,target.y-observer.y)*2));
  const z0=sampleElevation(dem,observer.x,observer.y)+options.observerHeight;
  const correction=d=>options.curvature?d*d/(2*6371000*7/6):0;
  const z1=sampleElevation(dem,target.x,target.y)+options.targetHeight-correction(distance);
  let visible=true,minClearance=Infinity,firstBlock=null; const profile=[];
  for(let i=0;i<=steps;i++) {
    const t=i/steps,x=observer.x+(target.x-observer.x)*t,y=observer.y+(target.y-observer.y)*t;
    const ground=sampleElevation(dem,x,y)-correction(distance*t),line=z0+(z1-z0)*t,clearance=line-ground;
    if(i>0&&i<steps) { minClearance=Math.min(minClearance,clearance); if(clearance<-.01) {visible=false; if(firstBlock===null)firstBlock=distance*t;if(!withProfile)break;} }
    if(withProfile)profile.push({distance:distance*t,ground,line,clearance});
  }
  return {visible,distance,minClearance:Number.isFinite(minClearance)?minClearance:0,firstBlock,reason:visible?'visible':'terrain',profile};
}
export function makeTargets(dem,options,mission) {
  const stride=Math.max(options.stride,Math.ceil(Math.max(dem.rows,dem.cols)/36));
  const targets=[], {width,height}=dimensions(dem), centre=mission?geoToGrid(dem,mission.lon,mission.lat):null;
  for(let y=0;y<dem.rows;y+=stride) for(let x=0;x<dem.cols;x+=stride) {
    const dist=centre?Math.hypot((x-centre.x)*width/(dem.cols-1),(y-centre.y)*height/(dem.rows-1)):0;
    const weight=options.weighted&&centre?1+3*Math.exp(-dist*dist/(2*1100*1100)):1;
    targets.push({x,y,index:y*dem.cols+x,weight});
  }
  return {targets,stride};
}
export function viewshed(dem,point,rawOptions={},mission) {
  const options=validateOptions(rawOptions), {targets,stride}=makeTargets(dem,options,mission), pos=geoToGrid(dem,point.lon,point.lat);
  const mask=[],counts={visible:0,terrain:0,range:0};
  for(const t of targets) {const r=lineOfSight(dem,pos,t,options); mask.push(r.visible?1:0); counts[r.reason]++;}
  const totalWeight=targets.reduce((a,t)=>a+t.weight,0),visibleWeight=targets.reduce((a,t,i)=>a+t.weight*mask[i],0);
  return {pointId:point.id,options,stride,targets:targets.map(t=>t.index),mask,counts,coverage:100*counts.visible/targets.length,weightedCoverage:100*visibleWeight/totalWeight};
}
export function generateCandidates(dem,count=24) {
  const ranked=[];
  for(let y=3;y<dem.rows-3;y+=2)for(let x=3;x<dem.cols-3;x+=2){
    const z=sampleElevation(dem,x,y),slope=slopeAt(dem,x,y);
    ranked.push({x,y,z,slope,score:z-slope*4});
  }
  ranked.sort((a,b)=>b.score-a.score);
  const selected=[],spacing=Math.min(dem.rows,dem.cols)/7;
  for(const p of ranked) if(selected.every(q=>Math.hypot(q.x-p.x,q.y-p.y)>spacing)) {selected.push(p);if(selected.length>=count)break;}
  return selected.map((p,i)=>{const [lon,lat]=gridToGeo(dem,p.x,p.y);return {id:`OP-${String(i+1).padStart(2,'0')}`,name:['主峰北侧','山脊观测台','溪谷东缘','西岭高点','林道交汇','南坡平台'][i%6]+` ${String(i+1).padStart(2,'0')}`,lon,lat,height:8,cost:Math.round((1+p.slope/15)*10)/10,slope:Math.round(p.slope*10)/10,status:'available',locked:false,source:'DEM 自动候选 / 坡度成本估计'};});
}
/** Weighted budgeted maximum coverage, deterministic greedy and one-for-one local improvement. */
export function optimize(dem,points,rawOptions={},mission) {
  const started=performance.now(),options=validateOptions(rawOptions),{targets,stride}=makeTargets(dem,options,mission);
  const eligible=points.filter(p=>p.status!=='excluded'),locked=eligible.filter(p=>p.locked);
  if(!eligible.length)throw new Error('没有可用候选点');
  if(eligible.length>48)throw new Error('候选点最多 48 个');
  if(locked.length>options.count)throw new Error('锁定点数超过选址数量');
  if(locked.reduce((a,p)=>a+p.cost,0)>options.budget)throw new Error('锁定点总成本超出预算');
  const masks=eligible.map(p=>{const o=geoToGrid(dem,p.lon,p.lat);return targets.map(t=>lineOfSight(dem,o,t,options).visible?1:0);});
  const totalWeight=targets.reduce((s,t)=>s+t.weight,0);
  const evaluate=indices=>{const cover=new Uint8Array(targets.length);for(const i of indices)for(let j=0;j<cover.length;j++)cover[j]+=masks[i][j];let score=0;for(let j=0;j<cover.length;j++)if(cover[j])score+=targets[j].weight;return {cover,score};};
  let chosen=locked.map(p=>eligible.indexOf(p)),cost=chosen.reduce((s,i)=>s+eligible[i].cost,0),current=evaluate(chosen);
  while(chosen.length<options.count) {
    let best=-1,bestRank=-Infinity,bestScore=0;
    for(let i=0;i<eligible.length;i++)if(!chosen.includes(i)&&cost+eligible[i].cost<=options.budget+1e-9){
      const ev=evaluate([...chosen,i]),gain=ev.score-current.score;
      const rank=options.algorithm==='elevation'?sampleElevation(dem,...Object.values(geoToGrid(dem,eligible[i].lon,eligible[i].lat))):gain/Math.pow(eligible[i].cost,.35);
      if(rank>bestRank+1e-9){best=i;bestRank=rank;bestScore=ev.score;}
    }
    if(best<0)break;
    // Extra stations with zero marginal coverage offer no benefit in coverage modes.
    if(options.algorithm!=='elevation'&&bestScore<=current.score+1e-9)break;
    chosen.push(best);cost+=eligible[best].cost;current=evaluate(chosen);
  }
  if(!chosen.length)throw new Error('预算不足，无法选择任何观测点');
  if(options.algorithm==='greedy-swap')for(let pass=0;pass<4;pass++) {
    let improved=false;
    outer:for(let k=0;k<chosen.length;k++)if(!eligible[chosen[k]].locked)for(let i=0;i<eligible.length;i++)if(!chosen.includes(i)){
      const nextCost=cost-eligible[chosen[k]].cost+eligible[i].cost;
      if(nextCost>options.budget+1e-9)continue;
      const next=[...chosen];next[k]=i;const ev=evaluate(next);
      if(ev.score>current.score+1e-8){chosen=next;cost=nextCost;current=ev;improved=true;break outer;}
    }
    if(!improved)break;
  }
  const progression=[];let prior=0;
  chosen.forEach((i,k)=>{const ev=evaluate(chosen.slice(0,k+1));progression.push({pointId:eligible[i].id,coverage:100*ev.score/totalWeight,gain:100*(ev.score-prior)/totalWeight});prior=ev.score;});
  const visible=Array.from(current.cover).filter(Boolean).length,overlap=Array.from(current.cover).filter(v=>v>1).length;
  return {id:`RUN-${crypto.randomUUID().slice(0,8)}`,createdAt:new Date().toISOString(),options,selectedIds:chosen.map(i=>eligible[i].id),cost:Math.round(cost*10)/10,coverage:100*visible/targets.length,weightedCoverage:100*current.score/totalWeight,overlap:100*overlap/targets.length,visible,total:targets.length,stride,targets:targets.map(t=>t.index),mask:Array.from(current.cover),progression,pointCoverage:eligible.map((p,i)=>({id:p.id,coverage:100*masks[i].reduce((a,b)=>a+b,0)/targets.length})),elapsedMs:Math.round(performance.now()-started),missionId:mission?.id||null,source:dem.synthetic?'合成 DEM 演示计算':dem.source?.includes('SRTM')?'SRTM 高程采样计算':'导入 DEM 计算'};
}
