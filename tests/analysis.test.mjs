import test from 'node:test';
import assert from 'node:assert/strict';
import {validateTerrain,parseASC,geoToGrid,gridToGeo} from '../lib/terrain.js';
import {lineOfSight,viewshed,optimize,validateOptions} from '../lib/analysis.js';
import {demoState} from '../lib/demo.js';
const flat=()=>({name:'test',rows:9,cols:9,bounds:[103,30,103.008,30.008],elevations:Array(81).fill(100),crs:'EPSG:4326'});

test('平地上范围内的目标可见',()=>{const d=flat(),r=lineOfSight(d,{x:0,y:4},{x:8,y:4},validateOptions({radius:3000}),true);assert.equal(r.visible,true);assert.ok(r.profile.length>=17);assert.ok(r.minClearance>0);});
test('中间山脊遮挡，增高观测塔后恢复可见',()=>{const d=flat();for(let y=0;y<9;y++)d.elevations[y*9+4]=130;assert.equal(lineOfSight(d,{x:0,y:4},{x:8,y:4},validateOptions(),true).visible,false);assert.equal(lineOfSight(d,{x:0,y:4},{x:8,y:4},validateOptions({observerHeight:80}),true).visible,true);});
test('超距与地形遮挡分类独立',()=>{assert.equal(lineOfSight(flat(),{x:0,y:0},{x:8,y:8},validateOptions({radius:200})).reason,'range');});
test('无障碍平地单点覆盖率为 100%',()=>{const d=flat(),[lon,lat]=gridToGeo(d,4,4),r=viewshed(d,{id:'p',lon,lat},{radius:5000,stride:1});assert.equal(r.coverage,100);assert.equal(r.counts.terrain,0);});
test('选址满足预算、锁定、排除约束，局部交换不会降低目标',()=>{
  const s=demoState(),pts=structuredClone(s.points);pts[0].locked=true;pts[1].status='excluded';
  const a=optimize(s.terrain,pts,{count:4,budget:20,algorithm:'greedy'},s.missions[0]),b=optimize(s.terrain,pts,{count:4,budget:20,algorithm:'greedy-swap'},s.missions[0]);
  assert.ok(b.selectedIds.includes(pts[0].id));assert.ok(!b.selectedIds.includes(pts[1].id));assert.ok(b.cost<=20);assert.ok(b.selectedIds.length<=4);assert.ok(b.weightedCoverage>=a.weightedCoverage-1e-9);assert.equal(new Set(b.selectedIds).size,b.selectedIds.length);
  assert.ok(b.progression.every((p,i)=>!i||p.coverage>=b.progression[i-1].coverage));
  assert.equal(b.visible,b.mask.filter(Boolean).length);
});
test('非法预算、锁定点过多、空候选均拒绝',()=>{const s=demoState();assert.throws(()=>validateOptions({radius:NaN}));assert.throws(()=>validateOptions({count:1.2}));assert.throws(()=>optimize(s.terrain,[]));const p=s.points.slice(0,2).map(p=>({...p,locked:true}));assert.throws(()=>optimize(s.terrain,p,{count:1}));assert.throws(()=>optimize(s.terrain,p,{budget:1}));});
test('经纬度与网格转换可逆',()=>{const d=flat(),[lon,lat]=gridToGeo(d,3.2,7.7),p=geoToGrid(d,lon,lat);assert.ok(Math.abs(p.x-3.2)<1e-8);assert.ok(Math.abs(p.y-7.7)<1e-8);});
test('DEM 拒绝 NoData，ASC 使用外侧网格中心',()=>{const d=flat();d.elevations[0]=null;assert.throws(()=>validateTerrain(d));const text='ncols 5\nnrows 5\nxllcorner 100\nyllcorner 30\ncellsize 0.001\nNODATA_value -9999\n'+Array(25).fill(5).join(' '),asc=parseASC(text);assert.deepEqual(asc.bounds,[100.0005,30.0005,100.0045,30.0045]);assert.equal(asc.elevations.length,25);});
test('启用曲率不产生非法数值，配置被记录',()=>{const s=demoState(),r=viewshed(s.terrain,s.points[0],{curvature:true});assert.equal(r.options.curvature,true);assert.ok(Number.isFinite(r.coverage));});
