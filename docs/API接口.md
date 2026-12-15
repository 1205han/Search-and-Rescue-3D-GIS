# HTTP API

基础路径 `/api`，默认 JSON。写入使用 `Content-Type: application/json`，跨源 Origin 写入拒绝，请求体最多 1.5 MB。失败返回 `{ "error": "原因" }`；采集服务失败返回 502 和 `{log,data}`，log 保存失败原因。当前工程不提供应用层登录接口。

| 方法 | 路径 | 内容 |
|---|---|---|
| GET | `/health` | 版本、存储模式、CRS |
| GET | `/bootstrap` | 当前 DEM、点、任务、方案、历史、采集记录、地物、统计 |
| GET | `/regions` | 山地目录、预置高程信息、当前及已有工作空间 |
| POST | `/regions/select` | `{regionId}` 切换研究区并恢复各区数据 |
| POST | `/regions` | name、lon、lat、province、sideKm，新建并进入自定义研究区 |
| POST | `/regions/terrain` | source=cache/srtm；在线可选 rows=17/33/49，更新当前区高程 |
| POST | `/points` | 新增点；name、lon、lat，选填 cost、height、locked、status |
| PUT/PATCH | `/points/:id` | 更新点字段；保留其余字段 |
| DELETE | `/points/:id` | 删除点，当前方案失效 |
| POST | `/missions` | 新增任务；name、lon、lat，选填 team、status、priority、description |
| PUT | `/missions/:id` | 更新任务；status 为 pending/active/done，priority 为 low/medium/high |
| DELETE | `/missions/:id` | 删除任务 |
| POST | `/optimize` | 计算并保存方案及历史 |
| POST | `/viewshed` | pointId 和分析参数，返回单点可视集合 |
| POST | `/profile` | pointId、目标 lon/lat、分析参数，返回高程剖面 |
| POST | `/import` | kind=dem/asc/geojson，data=对象或 ASC 文本 |
| POST | `/collect` | source=osm/weather/sample，同源 60 秒间隔 |
| GET | `/export` | 下载当前候选点/选入标志的 GeoJSON |
| POST | `/reset` | `{ "confirm": "RESET" }` 重置当前研究区 |

## 优化请求

```json
{
  "count": 4,
  "radius": 3200,
  "observerHeight": 8,
  "targetHeight": 1.7,
  "budget": 20,
  "stride": 2,
  "algorithm": "greedy-swap",
  "weighted": true,
  "curvature": false,
  "missionId": "SAR-001"
}
```

范围：count 1–8 整数，radius 200–15000 m，observerHeight 0.5–100 m，targetHeight 0–20 m，budget 1–1000，stride 1–8 整数。algorithm 为 greedy/greedy-swap/elevation。可传入当前区的 missionId 来指定权重中心。省略或匹配不到该 ID 时，系统使用列表首个进行中任务。关闭 weighted 或没有匹配任务时采用均匀权重。

返回主要字段：`selectedIds`、`coverage`、`weightedCoverage`、`overlap`、`cost`、`targets`、`mask`、`stride`、`progression`、`pointCoverage`、`elapsedMs`、`options`、`missionId`。mask 与 targets 等长，值表示有几个点可见该目标。targets 是 DEM 展开数组索引 `row*cols+col`。

## 命令行接口示例

```bash
curl http://localhost:3000/api/health
curl -X POST http://localhost:3000/api/optimize -H 'Content-Type: application/json' -d '{"count":4,"radius":3200,"budget":20}'
curl http://localhost:3000/api/export -o observation-plan.geojson
```

客户端应在修改点/任务后重新调用 bootstrap，发现 lastRun=null 时提示重新计算。API 不自动修改已经保存的历史参数。HTTP 409 表示持久化冲突重试耗尽或客户端研究区已过期，应重新读取并确认研究区后提交。HTTP 429 表示采集频率过高。


多研究区写操作建议带 `X-Region-Id: <当前region.id>`。如果目录已切换则返回409，不会将旧页面操作写入新山地。GET /export 也可携带该头避免导出与页面不一致。bootstrap 返回 region 和 regions。旧存储自动迁移到 v2，详见中国山地与版本升级文档。
