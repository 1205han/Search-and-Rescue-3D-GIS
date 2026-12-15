import {writeFile,mkdir} from 'node:fs/promises';
import {demoState} from '../lib/demo.js';
await mkdir('data',{recursive:true});const s=demoState();await writeFile('data/demo-dem.json',JSON.stringify(s.terrain,null,2));await writeFile('data/demo-plan.geojson',JSON.stringify({type:'FeatureCollection',metadata:{synthetic:true},features:s.points.map(p=>({type:'Feature',properties:{...p,selected:s.lastRun.selectedIds.includes(p.id)},geometry:{type:'Point',coordinates:[p.lon,p.lat]}}))},null,2));console.log('示例数据已生成到 data/');
