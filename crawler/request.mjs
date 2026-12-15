import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';

export const delay=ms=>new Promise(r=>setTimeout(r,ms));
function privateIP(ip){
  if(ip.includes(':'))return /^(::|::1|f[cd]|fe[89ab])/i.test(ip)||ip.toLowerCase().startsWith('::ffff:');
  const a=ip.split('.').map(Number);return a[0]===0||a[0]===10||a[0]===127||a[0]>=224||a[0]===169&&a[1]===254||a[0]===172&&a[1]>=16&&a[1]<=31||a[0]===192&&a[1]===168||a[0]===100&&a[1]>=64&&a[1]<=127;
}
export async function checkURL(value,allowedHosts){
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.port&&url.port!=='443')throw new Error('采集只允许无凭据的标准 HTTPS 地址');
  if(!allowedHosts.includes(url.hostname)||isIP(url.hostname)||url.hostname==='localhost'||url.hostname.endsWith('.local'))throw new Error('采集域名不在显式允许名单中');
  const addresses=await lookup(url.hostname,{all:true});if(!addresses.length||addresses.some(a=>privateIP(a.address)))throw new Error('拒绝访问非公网地址');
  return url;
}
export async function crawlFetch(url,{allowedHosts,userAgent='RidgeRescueGIS-Crawler/1.0',method='GET',body,contentType,retries=2}={}){
  let target=await checkURL(url,allowedHosts),last;
  for(let attempt=0;attempt<=retries;attempt++){
    try{
      let response;
      for(let redirect=0;redirect<4;redirect++){
        response=await fetch(target,{method,body,redirect:'manual',signal:AbortSignal.timeout(25000),headers:{'User-Agent':userAgent,Accept:'application/json,text/html,text/plain',...(contentType?{'Content-Type':contentType}:{})}});
        if(![301,302,303,307,308].includes(response.status))break;
        target=await checkURL(new URL(response.headers.get('location'),target),allowedHosts);if(response.status===303){method='GET';body=undefined;}
      }
      if(response.status===429||response.status>=500){const sec=Number(response.headers.get('retry-after'));if(Number.isFinite(sec)&&sec>0)await delay(Math.min(sec,20)*1000);throw new Error(`HTTP ${response.status}`);}
      const reader=response.body?.getReader(),chunks=[];let size=0;
      if(reader)while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>5_000_000){await reader.cancel();throw new Error('采集响应超过 5 MB');}chunks.push(value);}
      const buffer=Buffer.concat(chunks.map(c=>Buffer.from(c))),charset=response.headers.get('content-type')?.match(/charset=([\w-]+)/i)?.[1]||'utf-8';
      return {ok:response.ok,status:response.status,url:String(target),text:new TextDecoder(charset).decode(buffer)};
    }catch(e){last=e;if(attempt<retries)await delay(1200*2**attempt);}
  }
  throw last;
}
/** robots.txt group selection and longest matching Allow/Disallow precedence. */
export function robotsAllows(text,path,userAgent='RidgeRescueGIS-Crawler'){
  const groups=[];let group={agents:[],rules:[]},inRules=false;
  for(const line of text.split(/\r?\n/)){
    const clean=line.split('#')[0].trim(),m=clean.match(/^([^:]+):\s*(.*)$/);if(!m)continue;
    const key=m[1].trim().toLowerCase(),value=m[2].trim();
    if(key==='user-agent'){if(inRules){groups.push(group);group={agents:[],rules:[]};inRules=false;}group.agents.push(value.toLowerCase());}
    else if(['allow','disallow'].includes(key)&&group.agents.length){inRules=true;if(value)group.rules.push({allow:key==='allow',path:value});}
  }
  groups.push(group);const ua=userAgent.toLowerCase(),specific=groups.filter(g=>g.agents.some(a=>a!=='*'&&ua.includes(a))),selected=specific.length?specific:groups.filter(g=>g.agents.includes('*'));
  const matches=selected.flatMap(g=>g.rules).filter(rule=>{const regex='^'+rule.path.split('*').map(p=>p.replace(/[.+?^{}()|[\]\\]/g,'\\$&')).join('.*').replace(/\\\$$/,'$');try{return new RegExp(regex).test(path);}catch{return path.startsWith(rule.path);}});
  matches.sort((a,b)=>b.path.replaceAll('*','').length-a.path.replaceAll('*','').length||Number(b.allow)-Number(a.allow));
  return !matches.length||matches[0].allow;
}
