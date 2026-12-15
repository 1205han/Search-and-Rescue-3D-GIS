/** National navigation map. Boundary rings are drawn from the bundled, unmodified DataV GeoJSON. */
export class ChinaMountainMap{
  constructor(canvas,geojson,regions,{selectedId,onSelect=()=>{},onLocation=()=>{},onProvince=()=>{}}={}){
    this.canvas=canvas;this.ctx=canvas.getContext('2d');this.geojson=geojson;this.regions=regions;this.selectedId=selectedId;this.onSelect=onSelect;this.onLocation=onLocation;this.onProvince=onProvince;this.provinceCode='';this.hoverCode='';this.markers=[];
    this.resize=new ResizeObserver(()=>this.draw());this.resize.observe(canvas);
    canvas.addEventListener('click',event=>{const r=canvas.getBoundingClientRect(),x=event.clientX-r.left,y=event.clientY-r.top,marker=this.markers.filter(p=>Math.hypot(p.x-x,p.y-y)<13).sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0];if(marker){this.select(marker.region.id);this.onSelect(marker.region);return;}if(this.inset&&x>this.inset.x&&y>this.inset.y)return;const [lon,lat]=this.inverse(x,y),province=this.provinceAt(lon,lat);if(province){this.onProvince(String(province.properties.adcode));this.onLocation({lon,lat,province:province.properties.name,provinceCode:String(province.properties.adcode)});}});
    canvas.addEventListener('mousemove',event=>{const r=canvas.getBoundingClientRect(),x=event.clientX-r.left,y=event.clientY-r.top,marker=this.markers.filter(p=>Math.hypot(p.x-x,p.y-y)<12).sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0];canvas.style.cursor=marker?'pointer':'crosshair';canvas.title=marker?`${marker.region.name} · ${marker.region.province}`:'点击山地标记选择；点击省份可填入自定义研究区坐标';});
    this.draw();
  }
  destroy(){this.resize.disconnect();this.disposed=true;}
  select(id){this.selectedId=id;this.draw();}
  filter(code){this.provinceCode=code;this.draw();}
  world(lon,lat){return [lon*Math.PI/180,Math.log(Math.tan(Math.PI/4+lat*Math.PI/360))];}
  project(lon,lat){const [x,y]=this.world(lon,lat),p=this.projection;return {x:p.left+(x-p.x0)*p.scale,y:p.top+(p.y1-y)*p.scale};}
  inverse(x,y){const p=this.projection,wx=(x-p.left)/p.scale+p.x0,wy=p.y1-(y-p.top)/p.scale;return [wx*180/Math.PI,(2*Math.atan(Math.exp(wy))-Math.PI/2)*180/Math.PI];}
  ringContains(ring,x,y){let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;}
  provinceAt(lon,lat){return this.geojson.features.find(f=>f.properties.name&&this.polygons(f).some(poly=>this.ringContains(poly[0],lon,lat)&&!poly.slice(1).some(r=>this.ringContains(r,lon,lat))));}
  polygons(feature){return feature.geometry.type==='Polygon'?[feature.geometry.coordinates]:feature.geometry.type==='MultiPolygon'?feature.geometry.coordinates:[];}
  path(feature,project){const path=new Path2D();for(const polygon of this.polygons(feature))for(const ring of polygon){ring.forEach(([lon,lat],i)=>{const p=project(lon,lat);i?path.lineTo(p.x,p.y):path.moveTo(p.x,p.y);});path.closePath();}return path;}
  draw(){
    if(this.disposed)return;const r=this.canvas.getBoundingClientRect();if(!r.width||!r.height)return;
    const w=r.width,h=r.height,dpr=Math.min(devicePixelRatio||1,2),ctx=this.ctx;
    this.canvas.width=Math.round(w*dpr);this.canvas.height=Math.round(h*dpr);ctx.scale(dpr,dpr);ctx.fillStyle='#f7f9ff';ctx.fillRect(0,0,w,h);
    const [x0,y0]=this.world(73,17),[x1,y1]=this.world(136,54),scale=Math.min((w-46)/(x1-x0),(h-35)/(y1-y0));
    this.projection={x0,y1,scale,left:(w-(x1-x0)*scale)/2,top:(h-(y1-y0)*scale)/2};
    ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
    ctx.strokeStyle='#e9edf7';ctx.lineWidth=.6;for(let lon=80;lon<=130;lon+=10){const a=this.project(lon,18),b=this.project(lon,54);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}for(let lat=20;lat<=50;lat+=10){const a=this.project(73,lat),b=this.project(136,lat);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}
    for(const f of this.geojson.features){const code=String(f.properties.adcode),highlight=code===this.provinceCode,path=this.path(f,(lon,lat)=>this.project(lon,lat));ctx.fillStyle=highlight?'#dde5ff':f.properties.name?'#edf0f9':'#bdc9e6';ctx.fill(path,'evenodd');ctx.strokeStyle=highlight?'#9cb1ee':'#cbd5ea';ctx.lineWidth=highlight?1.25:.7;ctx.stroke(path);}
    ctx.font='10px "Microsoft YaHei", system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
    for(const f of this.geojson.features){const centre=f.properties.centroid||f.properties.center;if(!centre||!f.properties.name)continue;const p=this.project(...centre),name=f.properties.name.replace(/壮族自治区|回族自治区|维吾尔自治区|特别行政区|自治区|省|市/g,'');ctx.fillStyle='#99a6c0';if(!['香港','澳门','北京','天津','上海'].includes(name))ctx.fillText(name,p.x,p.y);}
    this.markers=[];const active=this.regions.filter(r=>!this.provinceCode||r.provinceCode===this.provinceCode);
    const labelBoxes=[];
    for(const region of active.sort((a,b)=>Number(a.id===this.selectedId)-Number(b.id===this.selectedId))){const p=this.project(region.lon,region.lat),selected=region.id===this.selectedId;if(p.x<0||p.x>w||p.y<0||p.y>h)continue;this.markers.push({...p,region});ctx.beginPath();ctx.arc(p.x,p.y,selected?8:4.4,0,Math.PI*2);ctx.fillStyle=selected?'#3563ef':region.active?'#a596d5':'#7692df';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=selected?2.5:1.4;ctx.stroke();
      if(selected){ctx.beginPath();ctx.arc(p.x,p.y,13,0,Math.PI*2);ctx.strokeStyle='#3563ef40';ctx.lineWidth=2;ctx.stroke();}
      if(selected||active.length<9){const label=region.name,width=ctx.measureText(label).width+12,lx=Math.max(width/2+3,Math.min(w-width/2-3,p.x)),ly=Math.max(10,p.y-20);if(selected||labelBoxes.every(b=>Math.abs(b.x-lx)>(b.w+width)/2||Math.abs(b.y-ly)>17)){ctx.fillStyle='#ffffffec';ctx.fillRect(lx-width/2,ly-8,width,16);ctx.fillStyle=selected?'#3563ef':'#6f82ad';ctx.fillText(label,lx,ly);labelBoxes.push({x:lx,y:ly,w:width});}}
    }
    ctx.restore();
    const iw=Math.min(123,w*.22),ih=iw*1.15,ix=w-iw-10,iy=h-ih-13;this.inset={x:ix,y:iy,w:iw,h:ih};
    ctx.save();ctx.fillStyle='#f7f9ff';ctx.fillRect(ix,iy,iw,ih);ctx.strokeStyle='#d1daed';ctx.lineWidth=.8;ctx.strokeRect(ix,iy,iw,ih);ctx.beginPath();ctx.rect(ix+1,iy+1,iw-2,ih-2);ctx.clip();
    const [sx0,sy0]=this.world(105,3),[sx1,sy1]=this.world(125,25),ss=Math.min((iw-12)/(sx1-sx0),(ih-22)/(sy1-sy0));
    const project=(lon,lat)=>{const [x,y]=this.world(lon,lat);return {x:ix+6+(x-sx0)*ss,y:iy+7+(sy1-y)*ss};};
    for(const f of this.geojson.features){const path=this.path(f,project);ctx.fillStyle='#e2e8f5';ctx.fill(path,'evenodd');ctx.strokeStyle='#a5b5d5';ctx.lineWidth=.6;ctx.stroke(path);}
    ctx.fillStyle='#8598bc';ctx.font='9px system-ui';ctx.textAlign='center';ctx.fillText('南海诸岛',ix+iw/2,iy+ih-8);ctx.restore();
  }
}
