import {handleAPI} from '../server/api.js';
export function memoryEnv(){
  const objects=new Map();let revision=0;
  return {BUCKET:{
    async get(key){const object=objects.get(key);return object?{etag:object.etag,text:async()=>object.value}:null;},
    async put(key,value,options={}){const old=objects.get(key),condition=options.onlyIf||{};if(condition.etagMatches&&condition.etagMatches!==old?.etag||condition.etagDoesNotMatch==='*'&&old)return null;const etag=String(++revision);objects.set(key,{value,etag});return {etag};}
  }};
}
export async function call(env,path,body,method,headers={}){
  const response=await handleAPI(new Request('https://test.local/api'+path,{method:method||(body?'POST':'GET'),headers:{...(body?{'Content-Type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined}),env);
  return {status:response.status,data:await response.json()};
}
