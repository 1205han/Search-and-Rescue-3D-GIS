#!/usr/bin/env node
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {crawlFetch,delay,robotsAllows} from './request.mjs';
import {createDemoTerrain} from '../lib/demo.js';
import {generateCandidates} from '../lib/analysis.js';
import {validateTerrain} from '../lib/terrain.js';
import {overpassQuery,osmToGeoJSON} from '../server/providers.js';

const args=process.argv.slice(2),command=args[0],value=(key,fallback)=>args.includes('--'+key)?args[args.indexOf('--'+key)+1]:fallback,offline=args.includes('--demo');
const help=`山行 GIS 数据采集器（Node 22+，无需安装依赖）
  node crawler/cli.mjs osm --bbox 103.532,30.868,103.596,30.924 --out data/osm.geojson
  node crawler/cli.mjs dem --bbox 103.532,30.868,103.596,30.924 --rows 17 --cols 17 --out data/real-dem.json
  node crawler/cli.mjs weather --lon 103.56 --lat 30.90 --out data/weather.json
  node crawler/cli.mjs notices --url https://www.mem.gov.cn/ --allow-host www.mem.gov.cn --max-pages 3 --out data/notices.json
  node crawler/cli.mjs osm --demo --out data/example-osm.geojson
  node crawler/cli.mjs dem --demo --out data/example-dem.json
  --demo 明确生成离线合成示例；不发起网络请求。
  HTML 采集遵守 robots.txt，最多 10 页，同域限速；使用 CRAWLER_USER_AGENT 设置含联系方式的标识。
  公共 API 有配额，遵守各服务最新条款；不批量抓取地图瓦片。`;
if(!['osm','dem','weather','notices'].includes(command)||args.includes('--help')){console.log(help);process.exit(command&&!args.includes('--help')?1:0);}
const output=resolve(value('out',`data/${command}.${command==='osm'?'geojson':'json'}`)),userAgent=process.env.CRAWLER_USER_AGENT||'RidgeRescueGIS-Crawler/1.0';
const bounds=value('bbox','103.532,30.868,103.596,30.924').split(',').map(Number);
if(bounds.length!==4||!bounds.every(Number.isFinite)||bounds[0]>=bounds[2]||bounds[1]>=bounds[3]||bounds[0]<-180||bounds[2]>180||bounds[1]<-80||bounds[3]>80||bounds[2]-bounds[0]>.5||bounds[3]-bounds[1]>.5)throw new Error('bbox 无效，应为 西,南,东,北，单边最大 0.5°');
async function save(data){await mkdir(dirname(output),{recursive:true});await writeFile(output,JSON.stringify(data,null,2));console.log(`已保存 ${output}`);}
async function requestJSON(url,opts){const r=await crawlFetch(url,{userAgent,...opts});if(!r.ok)throw new Error(`HTTP ${r.status}`);return JSON.parse(r.text);}
function decodeHTML(s){return s.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&nbsp;/g,' ').replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n)));}
function cleanHTML(html){return decodeHTML(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'').replace(/<[^>]+>/g,' ')).replace(/\s+/g,' ').trim();}
try{
  if(command==='osm'){
    if(offline){const d=createDemoTerrain(),points=generateCandidates(d);await save({type:'FeatureCollection',metadata:{synthetic:true,source:'离线合成示例',fetchedAt:new Date().toISOString()},features:points.slice(0,6).map(p=>({type:'Feature',properties:{name:p.name,source:'离线合成示例'},geometry:{type:'Point',coordinates:[p.lon,p.lat]}}))});}
    else{if((bounds[2]-bounds[0])*(bounds[3]-bounds[1])>.025)throw new Error('OSM 采集范围过大');const data=await requestJSON('https://overpass-api.de/api/interpreter',{allowedHosts:['overpass-api.de'],method:'POST',body:new URLSearchParams({data:overpassQuery(bounds)}).toString(),contentType:'application/x-www-form-urlencoded'});if(data.remark)throw new Error(data.remark);await save({...osmToGeoJSON(data),metadata:{bounds,source:'© OpenStreetMap contributors / ODbL',fetchedAt:new Date().toISOString()}});}
  }
  if(command==='dem'){
    if(offline)await save(createDemoTerrain());
    else{
      const rows=Number(value('rows','17')),cols=Number(value('cols','17'));
      if(!Number.isInteger(rows)||!Number.isInteger(cols)||rows<5||cols<5||rows>81||cols>81)throw new Error('rows/cols 为 5–81 整数');
      const locations=[];for(let y=0;y<rows;y++)for(let x=0;x<cols;x++)locations.push(`${bounds[3]-y/(rows-1)*(bounds[3]-bounds[1])},${bounds[0]+x/(cols-1)*(bounds[2]-bounds[0])}`);
      const elevations=[];
      for(let i=0;i<locations.length;i+=100){if(i)await delay(1300);const p=new URLSearchParams({locations:locations.slice(i,i+100).join('|'),interpolation:'bilinear'}),r=await requestJSON(`https://api.opentopodata.org/v1/srtm90m?${p}`,{allowedHosts:['api.opentopodata.org']});if(r.status!=='OK'||r.results?.length!==Math.min(100,locations.length-i))throw new Error(r.error||'高程响应不完整');for(const t of r.results){if(!Number.isFinite(t.elevation))throw new Error('高程包含 NoData，请缩小范围或自行补洞');elevations.push(t.elevation);}console.log(`高程采集 ${elevations.length}/${locations.length}`);}
      await save({...validateTerrain({name:'SRTM 90m 采集 DEM',rows,cols,bounds,elevations,source:'OpenTopoData / SRTM90m',synthetic:false}),fetchedAt:new Date().toISOString()});
    }
  }
  if(command==='weather'){
    if(offline)await save({synthetic:true,source:'离线气象示例，非实况',temperature_2m:16.5,wind_speed_10m:8.2});
    else{const lon=Number(value('lon','103.56')),lat=Number(value('lat','30.90'));if(!Number.isFinite(lon)||!Number.isFinite(lat)||Math.abs(lon)>180||Math.abs(lat)>90)throw new Error('经纬度无效');const p=new URLSearchParams({longitude:String(lon),latitude:String(lat),current:'temperature_2m,precipitation,weather_code,wind_speed_10m',forecast_days:'1',timezone:'Asia/Shanghai'});await save({...await requestJSON(`https://api.open-meteo.com/v1/forecast?${p}`,{allowedHosts:['api.open-meteo.com']}),source:'Open-Meteo / CC BY 4.0',fetchedAt:new Date().toISOString()});}
  }
  if(command==='notices'){
    if(offline){await save({synthetic:true,source:'离线示例',pages:[{title:'山地搜救演练公告（示例）',text:'此内容为合成演示公告。',url:'https://example.invalid/demo'}]});}
    else{
      const start=value('url'),allowHost=value('allow-host'),maxPages=Number(value('max-pages','3'));
      if(!start||!allowHost)throw new Error('HTML 采集必须显式指定 --url 和 --allow-host');
      if(!Number.isInteger(maxPages)||maxPages<1||maxPages>10)throw new Error('max-pages 应为 1–10');
      const base=new URL(start);if(base.hostname!==allowHost)throw new Error('起始 URL 须与允许域名一致');
      const opts={allowedHosts:[allowHost],userAgent},robot=await crawlFetch(new URL('/robots.txt',base),opts);if(!robot.ok&&robot.status!==404)throw new Error(`robots.txt 读取失败 HTTP ${robot.status}，停止采集`);
      const rules=robot.status===404?'':robot.text,queue=[start],visited=new Set(),pages=[],errors=[];
      let previous;try{previous=JSON.parse(await readFile(output,'utf8'));}catch{}for(const p of previous?.pages||[]){if(p.url&&new URL(p.url).hostname===allowHost){pages.push(p);visited.add(p.url);}}
      if(visited.has(start))queue.push(...(previous?.pending||[]));
      let fetched=0;
      while(queue.length&&fetched<maxPages){const target=new URL(queue.shift(),base);target.hash='';const url=String(target);if(target.hostname!==allowHost||visited.has(url))continue;visited.add(url);
        if(!robotsAllows(rules,target.pathname+target.search,userAgent)){errors.push({url,error:'robots.txt 禁止采集'});continue;}
        await delay(1300);fetched++;
        try{const r=await crawlFetch(url,opts);if(!r.ok)throw new Error(`HTTP ${r.status}`);const title=cleanHTML(r.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||''),text=cleanHTML(r.text).slice(0,80000),hash=createHash('sha256').update(text).digest('hex');if(!pages.some(p=>p.hash===hash))pages.push({url:r.url,title,text,hash,fetchedAt:new Date().toISOString()});const links=[...r.text.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["']/gi)].slice(0,200);for(const link of links){try{const next=new URL(decodeHTML(link[1]),target);next.hash='';if(next.protocol==='https:'&&next.hostname===allowHost&&!/\.(png|jpg|pdf|zip|docx?|xlsx?|css|js)$/i.test(next.pathname)&&!visited.has(String(next))&&queue.length<200)queue.push(String(next));}catch{}}console.log(`HTML ${fetched}/${maxPages}: ${title.slice(0,70)}`);}catch(e){errors.push({url,error:e.message});}
        await save({source:base.origin,fetchedAt:new Date().toISOString(),pages,errors,pending:queue,policy:{robots:true,minIntervalMs:1300,maxPages}});
      }
      await save({source:base.origin,fetchedAt:new Date().toISOString(),pages,errors,pending:queue,policy:{robots:true,minIntervalMs:1300,maxPages}});
    }
  }
}catch(error){console.error(`采集失败：${error.message}`);process.exitCode=1;}
