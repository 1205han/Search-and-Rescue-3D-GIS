import { generateCandidates, optimize } from './analysis.js';

let cachedDemo;
export function createDemoTerrain() {
  const rows=49,cols=49,elevations=[];
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const u=x/(cols-1),v=y/(rows-1),g=(a,b,c,d,h)=>h*Math.exp(-((u-a)**2/c+(v-b)**2/d));
    const ridge=210*Math.pow(Math.sin(u*9+v*5),2)*Math.sin(Math.PI*u)*Math.sin(Math.PI*v);
    const z=560+g(.31,.27,.028,.055,1070)+g(.62,.45,.022,.028,1240)+g(.75,.78,.035,.022,780)+g(.2,.79,.025,.03,610)+ridge+65*Math.sin(u*27+v*14)*Math.sin(v*19);
    elevations.push(Math.round(z*10)/10);
  }
  return {name:'青城山研究区 · 合成示例',rows,cols,bounds:[103.532,30.868,103.596,30.924],elevations,crs:'EPSG:4326',source:'参数化合成 DEM，仅借用研究区地理范围，非青城山真实高程',synthetic:true};
}
export function demoState() {
  if(!cachedDemo){
    const terrain=createDemoTerrain(),points=generateCandidates(terrain);
    const missions=[
      {id:'SAR-001',name:'北侧山脊徒步者搜寻',team:'山地救援一队',status:'active',priority:'high',lon:103.556,lat:30.904,description:'示例任务：以最后已知位置为中心分配搜索权重。',createdAt:new Date().toISOString()},
      {id:'SAR-002',name:'西岭巡线与通信测试',team:'通信保障组',status:'pending',priority:'medium',lon:103.546,lat:30.887,description:'合成演示任务',createdAt:new Date().toISOString()},
      {id:'SAR-003',name:'南坡步道安全排查',team:'山地救援二队',status:'done',priority:'low',lon:103.581,lat:30.880,description:'合成演示任务',createdAt:new Date().toISOString()}
    ];
    const lastRun=optimize(terrain,points,{},missions[0]);
    cachedDemo={version:1,terrain,points,missions,lastRun,runs:[{...lastRun,mask:undefined,targets:undefined}],collections:[],features:{type:'FeatureCollection',features:[]},settings:{tileUrl:'https://tile.openstreetmap.org/{z}/{x}/{y}.png'},updatedAt:new Date().toISOString()};
  }
  return structuredClone(cachedDemo);
}
