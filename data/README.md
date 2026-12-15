# 示例与实验数据

- `demo-dem.json`：49×49 参数化合成 DEM，范围位于青城山附近，不是真实山体。
- `demo-plan.geojson`：同一 DEM 自动候选点与初始选点标志。
- `example-osm.geojson`：离线生成地物示例，虽然文件名含 osm，其属性明确标为合成；不来自真实 OSM 请求。
- `example-notices.json`：离线公告样例，不是官方公告。
- `example-weather.json`：离线天气样例，不是天气实况。
- `benchmark.json/csv`：`npm run benchmark` 的算法对比结果，均为合成场景。

DEM/GeoJSON 可从网页数据中心导入。公告和天气 CLI 输出作为独立采集文件保留，不支持从网页当作任务/DEM 导入。

- `regions-dem.json`：30 个中国山地的 OpenTopoData/SRTM90m 实际采样快照，33×33，含来源和时间。并非合成地形。
- `../frontend/data/china-provinces.geojson`：离线全国定位边界，来源和用途见该目录 SOURCE.md。
