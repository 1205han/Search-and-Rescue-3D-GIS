/** WGS84 bounded regular DEM, row 0 = north, elevations in metres. */
export function validateTerrain(input) {
  if (!input || typeof input !== 'object') throw new Error('DEM 必须为 JSON 对象');
  const {rows, cols, bounds, elevations} = input;
  if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 5 || cols < 5 || rows > 81 || cols > 81) throw new Error('DEM 行列数须为 5–81 的整数');
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite)) throw new Error('bounds 应为 [西,南,东,北]');
  const [w,s,e,n] = bounds;
  if (w >= e || s >= n || w < -180 || e > 180 || s < -80 || n > 80 || e-w > .5 || n-s > .5) throw new Error('DEM 范围无效：纬度 ±80° 内，单边最大 0.5°');
  if (!Array.isArray(elevations) || elevations.length !== rows*cols || !elevations.every(v => Number.isFinite(v) && v >= -500 && v <= 9000)) throw new Error('DEM 高程数组长度不符，或含 NoData / 非法高程（须先补洞）');
  return {name: String(input.name || '导入 DEM').slice(0,80), rows, cols, bounds, elevations, crs:'EPSG:4326', source:String(input.source || '用户导入').slice(0,180), synthetic:input.synthetic === true};
}
export function dimensions(dem) {
  const [w,s,e,n] = dem.bounds;
  return {width:(e-w)*111320*Math.cos((s+n)*Math.PI/360), height:(n-s)*111320};
}
export function geoToGrid(dem, lon, lat) {
  const [w,s,e,n]=dem.bounds;
  return {x:(lon-w)/(e-w)*(dem.cols-1), y:(n-lat)/(n-s)*(dem.rows-1)};
}
export function gridToGeo(dem,x,y) {
  const [w,s,e,n]=dem.bounds;
  return [w+x/(dem.cols-1)*(e-w), n-y/(dem.rows-1)*(n-s)];
}
export function sampleElevation(dem,x,y) {
  x=Math.max(0,Math.min(dem.cols-1,x)); y=Math.max(0,Math.min(dem.rows-1,y));
  const x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(x0+1,dem.cols-1),y1=Math.min(y0+1,dem.rows-1),fx=x-x0,fy=y-y0;
  return (dem.elevations[y0*dem.cols+x0]*(1-fx)+dem.elevations[y0*dem.cols+x1]*fx)*(1-fy)+(dem.elevations[y1*dem.cols+x0]*(1-fx)+dem.elevations[y1*dem.cols+x1]*fx)*fy;
}
export function slopeAt(dem,x,y) {
  const {width,height}=dimensions(dem), dx=width/(dem.cols-1),dy=height/(dem.rows-1);
  return Math.atan(Math.hypot((sampleElevation(dem,x+1,y)-sampleElevation(dem,x-1,y))/(2*dx),(sampleElevation(dem,x,y+1)-sampleElevation(dem,x,y-1))/(2*dy)))*180/Math.PI;
}
export function terrainStats(dem) {
  const {width,height}=dimensions(dem);
  return {min:Math.min(...dem.elevations),max:Math.max(...dem.elevations),areaKm2:width*height/1e6,cellX:width/(dem.cols-1),cellY:height/(dem.rows-1)};
}
export function parseASC(text,name='导入 ASCII DEM') {
  const lines=text.trim().split(/\r?\n/), headers={}; let i=0;
  for(;i<lines.length;i++) {
    const m=lines[i].trim().match(/^(ncols|nrows|xllcorner|yllcorner|xllcenter|yllcenter|cellsize|NODATA_value)\s+(.+)$/i);
    if(!m) break; headers[m[1].toLowerCase()]=Number(m[2]);
  }
  const {ncols:cols,nrows:rows,cellsize:cell}=headers;
  if (!Number.isFinite(cell) || cell<=0) throw new Error('ASCII DEM 缺少有效 cellsize');
  const w=headers.xllcorner ?? headers.xllcenter-cell/2,s=headers.yllcorner ?? headers.yllcenter-cell/2;
  // Bounds refer to centres of the outside cells, consistent with our grid interpolation.
  const elevations=lines.slice(i).join(' ').trim().split(/\s+/).map(Number);
  if (elevations.some(v=>v===headers.nodata_value)) throw new Error('存在 NoData，请先在 GIS 软件中补洞');
  return validateTerrain({name,rows,cols,bounds:[w+cell/2,s+cell/2,w+(cols-.5)*cell,s+(rows-.5)*cell],elevations,source:'ESRI ASCII Grid / WGS84'});
}
