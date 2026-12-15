import http from 'node:http';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { resolve, dirname, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { handleAPI } from './api.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2),arg=(key,fallback)=>args.includes(key)?args[args.indexOf(key)+1]:fallback;
const port=Number(arg('--port',process.env.PORT||'3000')),host=arg('--host',process.env.HOST||'127.0.0.1');
const dataDir=resolve(process.env.DATA_DIR||resolve(root,'runtime'));
await mkdir(dataDir,{recursive:true});
let writeQueue=Promise.resolve();
const fileBucket={
  async get(key){try{const value=await readFile(resolve(dataDir,key.replaceAll('/','_')),'utf8');return {etag:createHash('sha256').update(value).digest('hex'),text:async()=>value};}catch(e){if(e.code==='ENOENT')return null;throw e;}},
  async put(key,value,options={}){
    const operation=writeQueue.then(async()=>{const current=await fileBucket.get(key),cond=options.onlyIf;if(cond?.etagMatches&&current?.etag!==cond.etagMatches)return null;if(cond?.etagDoesNotMatch==='*'&&current)return null;const file=resolve(dataDir,key.replaceAll('/','_')),tmp=file+'.tmp';await writeFile(tmp,value);await rename(tmp,file);return {etag:createHash('sha256').update(value).digest('hex')};});
    writeQueue=operation.catch(()=>{});return operation;
  }
};
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.geojson':'application/geo+json; charset=utf-8','.svg':'image/svg+xml'};
const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,`http://${req.headers.host||'localhost'}`),chunks=[];let size=0;
    for await(const chunk of req){size+=chunk.length;if(size>1_500_000){res.writeHead(413);res.end('Request too large');return;}chunks.push(chunk);}
    if(url.pathname.startsWith('/api/')){
      const request=new Request(url,{method:req.method,headers:req.headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)});
      const response=await handleAPI(request,{BUCKET:fileBucket,LOCAL:true});res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return;
    }
    const pathname=url.pathname==='/'?'index.html':decodeURIComponent(url.pathname.slice(1));
    const allowed=pathname.startsWith('lib/')?resolve(root,pathname):resolve(root,'frontend',pathname);
    const base=pathname.startsWith('lib/')?resolve(root,'lib'):resolve(root,'frontend');
    // resolve() uses the native separator: '\\' on Windows, '/' on Linux/macOS.
    if(!allowed.startsWith(base+sep)&&allowed!==base){res.writeHead(403);res.end();return;}
    try{const bytes=await readFile(allowed);res.writeHead(200,{'Content-Type':mime[extname(allowed)]||'application/octet-stream','X-Content-Type-Options':'nosniff'});res.end(bytes);}catch(e){res.writeHead(404);res.end('Not found');}
  }catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:e.message}));}
});
server.listen(port,host,()=>console.log(`山行 GIS: http://${host}:${server.address().port} | data: ${dataDir}`));
process.on('SIGTERM',()=>server.close());
