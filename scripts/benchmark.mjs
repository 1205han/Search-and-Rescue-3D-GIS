import {mkdir,writeFile} from 'node:fs/promises';
import {demoState} from '../lib/demo.js';
import {optimize} from '../lib/analysis.js';
const s=demoState(),results=[];
for(const count of [2,4,6])for(const algorithm of ['elevation','greedy','greedy-swap']){
  const r=optimize(s.terrain,s.points,{count,algorithm,budget:30},s.missions[0]);
  results.push({count,algorithm,coverage:r.coverage,weightedCoverage:r.weightedCoverage,overlap:r.overlap,cost:r.cost,elapsedMs:r.elapsedMs,selectedIds:r.selectedIds.join('|')});
}
await mkdir('data',{recursive:true});await writeFile('data/benchmark.json',JSON.stringify({synthetic:true,description:'同一合成 DEM、候选集、半径3200m、高度8m、预算30、步长2，计时为当次运行环境结果',results},null,2));
const fields=Object.keys(results[0]);await writeFile('data/benchmark.csv',fields.join(',')+'\n'+results.map(r=>fields.map(f=>r[f]).join(',')).join('\n')+'\n');
console.table(results.map(r=>({...r,coverage:r.coverage.toFixed(2),weightedCoverage:r.weightedCoverage.toFixed(2)})));
