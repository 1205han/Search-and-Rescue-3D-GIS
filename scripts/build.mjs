/** Zero-dependency, explicit module list: source modules are bundled for the Worker ESM contract. */
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const files=['lib/terrain.js','lib/analysis.js','lib/demo.js','lib/regions.js','lib/region-dem-cache.js','lib/workspaces.js','server/storage.js','server/providers.js','server/api.js'];
let source='// Generated from lib/ and server/ by npm run build. Do not edit dist.\n';
for(const file of files){const raw=await readFile(resolve(root,file),'utf8');source+=`\n// ${file}\n`+raw.replace(/^import .*?;\s*$/gm,'').replace(/^export /gm,'')+'\n';}
const assets={};
for(const file of ['index.html','styles.css','app.js','scene.js','china-map.js','data/china-provinces.geojson'])assets['/'+file]=await readFile(resolve(root,'frontend',file),'utf8');
assets['/']=assets['/index.html'];
assets['/lib/terrain.js']=await readFile(resolve(root,'lib/terrain.js'),'utf8');
source+=`\nconst staticAssets=${JSON.stringify(assets)};\nexport default { async fetch(request,env,ctx) { const path=new URL(request.url).pathname; if(path.startsWith('/api/')) return handleAPI(request,env); if(request.method!=='GET'&&request.method!=='HEAD')return new Response('Method not allowed',{status:405});if(!(path in staticAssets))return new Response('Not found',{status:404});const type=path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.geojson')?'application/geo+json':'text/html';return new Response(request.method==='HEAD'?null:staticAssets[path],{headers:{'Content-Type':type+'; charset=utf-8','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','Cache-Control':'no-cache'}}); }};\n`;
await mkdir(resolve(root,'worker'),{recursive:true});await writeFile(resolve(root,'worker/index.js'),source);
const hostingManifest = await readFile(resolve(root, '.openai/hosting.json')).catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return null;
});
await rm(resolve(root, 'dist'), {recursive: true, force: true});
await mkdir(resolve(root, 'dist/server'), {recursive: true});
await writeFile(resolve(root, 'dist/server/index.js'), source);
if (hostingManifest) {
  await mkdir(resolve(root, 'dist/.openai'), {recursive: true});
  await writeFile(resolve(root, 'dist/.openai/hosting.json'), hostingManifest);
}
console.log('Built Worker + embedded frontend, '+source.length+' bytes');
