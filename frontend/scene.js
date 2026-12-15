import {sampleElevation, geoToGrid, gridToGeo, terrainStats} from '/lib/terrain.js';

/** Geographic terrain mesh with an orthographic 3D camera; all geometry uses the imported DEM. */
export class TerrainScene {
  constructor(canvas,state,{onSelect=()=>{},onPick=()=>{}}={}){
    this.canvas=canvas;this.ctx=canvas.getContext('2d');this.state=state;this.onSelect=onSelect;this.onPick=onPick;
    this.yaw=-.48;this.pitch=.61;this.zoom=1;this.panX=0;this.panY=0;this.exaggeration=1.6;this.mode='3d';this.coverage=true;this.labels=true;this.features=true;this.pickMode=null;this.tileCache=new Map();this.tileErrors=0;this.disposed=false;
    this.resize=new ResizeObserver(()=>this.draw());this.resize.observe(canvas);this.bind();this.draw();
  }
  update(state){this.state=state;this.draw();}
  destroy(){this.disposed=true;this.resize.disconnect();}
  reset(){this.yaw=-.48;this.pitch=.61;this.zoom=1;this.panX=0;this.panY=0;this.draw();}
  bind(){
    let drag=null;
    this.canvas.addEventListener('pointerdown',e=>{this.canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,shift:e.shiftKey};});
    this.canvas.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(drag.shift||this.mode==='2d'){this.panX+=dx;this.panY+=dy;}else{this.yaw+=dx*.006;this.pitch=Math.max(.25,Math.min(1.3,this.pitch+dy*.004));}drag.x=e.clientX;drag.y=e.clientY;this.draw();});
    this.canvas.addEventListener('pointerup',e=>{if(drag&&Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)<5){const rect=this.canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
      if(this.pickMode){const pos=this.pick(x,y);if(pos)this.onPick({...pos,mode:this.pickMode});}
      else{const p=this.markers?.slice().reverse().find(p=>Math.hypot(p.screen.x-x,p.screen.y-13-y)<18);if(p)this.onSelect(p.point.id);}
    }drag=null;});
    this.canvas.addEventListener('wheel',e=>{e.preventDefault();this.zoom=Math.max(.6,Math.min(2.5,this.zoom*Math.exp(-e.deltaY*.001)));this.draw();},{passive:false});
    this.canvas.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','-','Home'].includes(e.key)){e.preventDefault();if(e.key==='Home')this.reset();if(e.key==='ArrowLeft')this.yaw-=.1;if(e.key==='ArrowRight')this.yaw+=.1;if(e.key==='ArrowUp')this.pitch=Math.min(1.3,this.pitch+.1);if(e.key==='ArrowDown')this.pitch=Math.max(.25,this.pitch-.1);if(e.key==='+')this.zoom=Math.min(2.5,this.zoom*1.1);if(e.key==='-')this.zoom=Math.max(.6,this.zoom/1.1);this.draw();}});
  }
  cameraSpace(x,y,z){
    const d=this.state.terrain,stats=this.stats,height=stats.cellY*(d.rows-1),aspect=stats.cellX*(d.cols-1)/height,u=(x/(d.cols-1)-.5)*aspect,v=(y/(d.rows-1)-.5),h=(z-stats.min)/height*this.exaggeration;
    const a=u*Math.cos(this.yaw)-v*Math.sin(this.yaw),b=u*Math.sin(this.yaw)+v*Math.cos(this.yaw);
    return {x:a,y:b*Math.sin(this.pitch)-h*Math.cos(this.pitch),depth:b*Math.cos(this.pitch)+h*Math.sin(this.pitch)};
  }
  fitCamera(){
    const d=this.state.terrain;let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
    for(let y=0;y<d.rows;y++)for(let x=0;x<d.cols;x++){const p=this.cameraSpace(x,y,d.elevations[y*d.cols+x]);minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y);}
    this.camera={cx:(minX+maxX)/2,cy:(minY+maxY)/2,scale:Math.min(this.w*.78/(maxX-minX||1),this.h*.74/(maxY-minY||1))};
  }
  project(x,y,z=sampleElevation(this.state.terrain,x,y)){
    const p=this.cameraSpace(x,y,z),cam=this.camera,scale=cam.scale*this.zoom;
    return {x:this.w*.5+(p.x-cam.cx)*scale+this.panX,y:this.h*.48+(p.y-cam.cy)*scale+this.panY,depth:p.depth};
  }
  draw(){
    if(this.disposed)return;
    const rect=this.canvas.getBoundingClientRect();if(!rect.width||!rect.height)return;
    this.w=rect.width;this.h=rect.height;const dpr=Math.min(devicePixelRatio||1,2);
    this.canvas.width=Math.round(this.w*dpr);this.canvas.height=Math.round(this.h*dpr);const ctx=this.ctx;ctx.scale(dpr,dpr);
    this.stats=terrainStats(this.state.terrain);
    const bg=ctx.createLinearGradient(0,0,0,this.h);bg.addColorStop(0,'#f4f8f6');bg.addColorStop(1,'#f9fbfa');ctx.fillStyle=bg;ctx.fillRect(0,0,this.w,this.h);
    if(this.mode==='2d'){this.draw2D();return;}
    this.fitCamera();this.draw3D();
  }
  path(ps,fill,stroke){const ctx=this.ctx;ctx.beginPath();ps.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.stroke();}}
  draw3D(){
    const ctx=this.ctx,d=this.state.terrain,points=[];this.faces=[];this.markers=[];
    // A restrained geographic ground grid and a shallow terrain section.
    ctx.lineWidth=.6;ctx.strokeStyle='#e3ebe6';
    for(let i=-1;i<=5;i++){const t=i/4;for(const flip of [false,true]){const a=this.project(flip?0:t*(d.cols-1),flip?t*(d.rows-1):0,this.stats.min-100),b=this.project(flip?d.cols-1:t*(d.cols-1),flip?t*(d.rows-1):d.rows-1,this.stats.min-100);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}}
    const corners=[[0,0],[d.cols-1,0],[d.cols-1,d.rows-1],[0,d.rows-1]],shadow=corners.map(([x,y])=>this.project(x,y,this.stats.min-100));
    ctx.save();ctx.shadowBlur=20;ctx.shadowColor='#55765c24';ctx.shadowOffsetY=9;this.path(shadow,'#e0e8e1');ctx.restore();
    const edges=[];for(let e=0;e<4;e++){const [a,b]=[corners[e],corners[(e+1)%4]],ps=[];const steps=e%2?d.rows:d.cols;for(let k=0;k<steps;k++){const t=k/(steps-1);ps.push(this.project(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t));}ps.push(this.project(b[0],b[1],this.stats.min-100),this.project(a[0],a[1],this.stats.min-100));edges.push({ps,depth:ps.reduce((v,p)=>v+p.depth,0)/ps.length});}
    edges.sort((a,b)=>a.depth-b.depth).forEach((edge,i)=>this.path(edge.ps,i<2?'#dce3d5':'#d0dcc9','#c8d6c4'));
    const coverMap=new Map();const result=this.state.displayViewshed||this.state.lastRun;
    if(result&&this.coverage)result.targets.forEach((index,i)=>coverMap.set(index,result.mask[i]));
    for(let y=0;y<d.rows;y++)for(let x=0;x<d.cols;x++)points.push(this.project(x,y));
    for(let y=0;y<d.rows-1;y++)for(let x=0;x<d.cols-1;x++){
      const a=y*d.cols+x,b=a+1,c=a+d.cols,e=c+1;
      for(const indices of [[a,c,b],[b,c,e]]){
        const ps=indices.map(i=>points[i]),z=indices.reduce((s,i)=>s+d.elevations[i],0)/3,ratio=(z-this.stats.min)/(this.stats.max-this.stats.min||1);
        const dzx=d.elevations[b]-d.elevations[a],dzy=d.elevations[c]-d.elevations[a],shade=Math.max(-13,Math.min(16,(-dzx-dzy)*.055));
        const stride=result?.stride||2,index=Math.round(y/stride)*stride*d.cols+Math.round(x/stride)*stride,covered=coverMap.get(index);
        let color=`hsl(${100-ratio*20} ${20-ratio*5}% ${81-ratio*23+shade}%)`;
        if(covered)color=covered>1?`hsl(225 43% ${76-ratio*15+shade}%)`:`hsl(255 26% ${82-ratio*17+shade}%)`;
        this.faces.push({ps,indices,depth:ps.reduce((v,p)=>v+p.depth,0)/3,color});
      }
    }
    this.faces.sort((a,b)=>a.depth-b.depth);ctx.lineWidth=.3;
    for(const face of this.faces)this.path(face.ps,face.color,face.color);
    // DEM contours trace actual grid intersections, independent of the visibility overlay.
    ctx.globalAlpha=.19;ctx.strokeStyle='#5c7458';ctx.lineWidth=.6;
    for(let level=Math.ceil(this.stats.min/180)*180;level<this.stats.max;level+=180){ctx.beginPath();for(let y=0;y<d.rows-1;y++)for(let x=0;x<d.cols-1;x++){
      const corners2=[[x,y],[x+1,y],[x+1,y+1],[x,y+1]],hits=[];
      for(let k=0;k<4;k++){const a=corners2[k],b=corners2[(k+1)%4],za=d.elevations[a[1]*d.cols+a[0]],zb=d.elevations[b[1]*d.cols+b[0]];if((za<level&&zb>=level)||(zb<level&&za>=level)){const t=(level-za)/(zb-za);hits.push(this.project(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,level+2));}}
      if(hits.length>=2){ctx.moveTo(hits[0].x,hits[0].y);ctx.lineTo(hits[1].x,hits[1].y);}
    }ctx.stroke();}ctx.globalAlpha=1;
    if(this.features)this.drawFeatures((x,y,z)=>this.project(x,y,z));
    this.drawMarkers((x,y,z)=>this.project(x,y,z));
    ctx.font='8px system-ui';ctx.fillStyle='#96a69b';const b=this.project(0,d.rows-1,this.stats.min-90);ctx.fillText(`${d.bounds[0].toFixed(3)}° E`,b.x-5,b.y+16);
    const n=this.project(d.cols-1,0,this.stats.min-90);ctx.fillText(`${d.bounds[3].toFixed(3)}° N`,n.x+5,n.y+8);
  }
  drawMarkers(project){
    const ctx=this.ctx,d=this.state.terrain,selected=new Set(this.state.lastRun?.selectedIds||[]),focus=this.state.focusPoint;
    this.markers=[];
    for(const p of [...this.state.points].sort((a,b)=>(Number(selected.has(a.id))+Number(a.id===focus)*2)-(Number(selected.has(b.id))+Number(b.id===focus)*2))){if(p.status==='excluded')continue;const pos=geoToGrid(d,p.lon,p.lat),screen=project(pos.x,pos.y,sampleElevation(d,pos.x,pos.y)+6),isSelected=selected.has(p.id),isFocus=focus===p.id;
      this.markers.push({point:p,screen});
      ctx.strokeStyle=isFocus?'#1c39a4':isSelected?'#4163db':'#8e9c83';ctx.fillStyle=isSelected?'#4163db':'#f9fbf6';ctx.lineWidth=1;
      if(isSelected||isFocus){ctx.beginPath();ctx.ellipse(screen.x,screen.y+1,9,3,0,0,Math.PI*2);ctx.fillStyle='#5675ec22';ctx.fill();ctx.beginPath();ctx.moveTo(screen.x,screen.y);ctx.lineTo(screen.x,screen.y-14);ctx.stroke();ctx.fillStyle=isSelected?'#4163db':'#8d80b6';ctx.beginPath();ctx.arc(screen.x,screen.y-17,5,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#fff';ctx.stroke();ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(screen.x,screen.y-17,1.5,0,Math.PI*2);ctx.fill();}
      else{ctx.beginPath();ctx.arc(screen.x,screen.y-2,2.7,0,Math.PI*2);ctx.fill();ctx.stroke();}
      if(this.labels&&(isSelected||isFocus)){ctx.font='8px system-ui';const label=p.id,ww=ctx.measureText(label).width+10;ctx.fillStyle='#ffffffeb';ctx.fillRect(screen.x-ww/2,screen.y-37,ww,13);ctx.fillStyle='#6074a4';ctx.fillText(label,screen.x-ww/2+5,screen.y-28);}
    }
    const m=this.state.missions.find(m=>m.status==='active');
    if(m){const q=geoToGrid(d,m.lon,m.lat),p=project(q.x,q.y,sampleElevation(d,q.x,q.y)+7);ctx.strokeStyle='#d28f77';ctx.fillStyle='#e0a18a44';ctx.lineWidth=1;ctx.setLineDash([3,3]);ctx.beginPath();ctx.ellipse(p.x,p.y,17,8,0,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#cf8b74';ctx.beginPath();ctx.arc(p.x,p.y,3,0,Math.PI*2);ctx.fill();if(this.labels){ctx.font='8px system-ui';ctx.fillText('最后已知位置',p.x+20,p.y+3);}}
  }
  drawFeatures(project){const ctx=this.ctx,d=this.state.terrain;ctx.lineWidth=1.5;ctx.strokeStyle='#c2a37a';ctx.setLineDash([3,3]);for(const f of this.state.features?.features||[]){const coords=f.geometry.type==='LineString'?f.geometry.coordinates:[f.geometry.coordinates];ctx.beginPath();coords.forEach(([lon,lat],i)=>{const p=geoToGrid(d,lon,lat);if(p.x<0||p.y<0||p.x>d.cols-1||p.y>d.rows-1)return;const s=project(p.x,p.y,sampleElevation(d,p.x,p.y)+7);if(coords.length===1){ctx.moveTo(s.x+2,s.y);ctx.arc(s.x,s.y,2,0,Math.PI*2);}else if(i===0)ctx.moveTo(s.x,s.y);else ctx.lineTo(s.x,s.y);});ctx.stroke();}ctx.setLineDash([]);}
  mercator(lon,lat,z){const scale=256*2**z,r=lat*Math.PI/180;return {x:(lon+180)/360*scale,y:(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*scale};}
  draw2D(){
    const ctx=this.ctx,d=this.state.terrain;this.faces=[];const z=Math.max(9,Math.min(15,Math.round(12+Math.log2(this.zoom)))),centre=this.mercator((d.bounds[0]+d.bounds[2])/2,(d.bounds[1]+d.bounds[3])/2,z),offset={x:this.w/2-centre.x+this.panX,y:this.h/2-centre.y+this.panY};
    this.mapTransform={z,offset};
    const nw=this.mercator(d.bounds[0],d.bounds[3],z),se=this.mercator(d.bounds[2],d.bounds[1],z);
    // A georeferenced DEM fallback remains visible when the tile service is unavailable.
    for(let y=0;y<d.rows-1;y++)for(let x=0;x<d.cols-1;x++){const a=this.mercator(...gridToGeo(d,x,y),z),b=this.mercator(...gridToGeo(d,x+1,y+1),z),r=(d.elevations[y*d.cols+x]-this.stats.min)/(this.stats.max-this.stats.min);ctx.fillStyle=`hsl(100 20% ${88-r*30}%)`;ctx.fillRect(a.x+offset.x,a.y+offset.y,b.x-a.x+1,b.y-a.y+1);}
    const minX=Math.floor(-offset.x/256),maxX=Math.floor((this.w-offset.x)/256),minY=Math.floor(-offset.y/256),maxY=Math.floor((this.h-offset.y)/256);
    for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
      if(x<0||y<0||x>=2**z||y>=2**z)continue;const key=`${z}/${x}/${y}`;
      let image=this.tileCache.get(key);
      if(!image){image=new Image();image.crossOrigin='anonymous';image.onload=()=>this.draw();image.onerror=()=>{this.tileErrors++;this.draw();};image.src=(this.state.settings.tileUrl||'https://tile.openstreetmap.org/{z}/{x}/{y}.png').replace('{z}',z).replace('{x}',x).replace('{y}',y);this.tileCache.set(key,image);}
      if(image.complete&&image.naturalWidth)ctx.drawImage(image,x*256+offset.x,y*256+offset.y,256,256);
    }
    ctx.strokeStyle='#6a85d4';ctx.lineWidth=1.5;ctx.setLineDash([5,4]);ctx.strokeRect(nw.x+offset.x,nw.y+offset.y,se.x-nw.x,se.y-nw.y);ctx.setLineDash([]);
    const project=(x,y)=>{const p=this.mercator(...gridToGeo(d,x,y),z);return {x:p.x+offset.x,y:p.y+offset.y};};
    const result=this.state.displayViewshed||this.state.lastRun;
    if(result&&this.coverage)for(let i=0;i<result.targets.length;i++)if(result.mask[i]){const index=result.targets[i],x=index%d.cols,y=Math.floor(index/d.cols),a=project(x,y),b=project(Math.min(x+result.stride,d.cols-1),Math.min(y+result.stride,d.rows-1));ctx.fillStyle=result.mask[i]>1?'#5177dc40':'#a894d74d';ctx.fillRect(a.x,a.y,b.x-a.x+1,b.y-a.y+1);}
    if(this.features)this.drawFeatures(project);this.drawMarkers(project);
    if(this.tileErrors){ctx.fillStyle='#ffffffed';ctx.fillRect(15,this.h-55,205,21);ctx.font='9px system-ui';ctx.fillStyle='#9b8c73';ctx.fillText('底图服务不可用，当前显示本地 DEM',22,this.h-41);}
  }
  pick(x,y){
    const d=this.state.terrain;
    if(this.mode==='2d'){const {z,offset}=this.mapTransform,scale=256*2**z,lon=(x-offset.x)/scale*360-180,n=Math.PI-2*Math.PI*(y-offset.y)/scale,lat=180/Math.PI*Math.atan(Math.sinh(n));if(lon<d.bounds[0]||lon>d.bounds[2]||lat<d.bounds[1]||lat>d.bounds[3])return null;return {lon,lat};}
    for(let i=this.faces.length-1;i>=0;i--){const f=this.faces[i],[a,b,c]=f.ps,det=(b.y-c.y)*(a.x-c.x)+(c.x-b.x)*(a.y-c.y);if(Math.abs(det)<.001)continue;const u=((b.y-c.y)*(x-c.x)+(c.x-b.x)*(y-c.y))/det,v=((c.y-a.y)*(x-c.x)+(a.x-c.x)*(y-c.y))/det,w=1-u-v;if(u>=0&&v>=0&&w>=0){const gx=f.indices.reduce((s,index,j)=>s+(index%d.cols)*[u,v,w][j],0),gy=f.indices.reduce((s,index,j)=>s+Math.floor(index/d.cols)*[u,v,w][j],0),[lon,lat]=gridToGeo(d,gx,gy);return {lon,lat};}}
    return null;
  }
}
