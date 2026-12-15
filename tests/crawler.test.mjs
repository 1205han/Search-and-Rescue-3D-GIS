import test from 'node:test';
import assert from 'node:assert/strict';
import {robotsAllows,checkURL} from '../crawler/request.mjs';
import {osmToGeoJSON,overpassQuery} from '../server/providers.js';
test('robots 按最长路径及同长 Allow 判定',()=>{const txt='User-agent: *\nDisallow: /admin\nAllow: /admin/open\nDisallow: /data/*\nAllow: /data/public$';assert.equal(robotsAllows(txt,'/admin'),false);assert.equal(robotsAllows(txt,'/admin/open/1'),true);assert.equal(robotsAllows(txt,'/data/secret'),false);assert.equal(robotsAllows(txt,'/public'),true);});
test('robots 专属爬虫规则优于通用组',()=>{const txt='User-agent: *\nDisallow: /\nUser-agent: RidgeRescueGIS-Crawler\nAllow: /';assert.equal(robotsAllows(txt,'/news'),true);});
test('抓取拒绝本地、明文、域名越界',async()=>{await assert.rejects(checkURL('http://example.com',['example.com']));await assert.rejects(checkURL('https://127.0.0.1',['127.0.0.1']));await assert.rejects(checkURL('https://example.org',['example.com']));});
test('OSM 原始几何转换，缺失几何跳过，查询 bbox 次序正确',()=>{const g=osmToGeoJSON({elements:[{type:'node',id:1,lon:103,lat:30,tags:{name:'peak'}},{type:'way',id:2,geometry:[{lon:103,lat:30},{lon:104,lat:31}]},{type:'way',id:3}]});assert.equal(g.features.length,2);assert.equal(g.features[1].geometry.type,'LineString');assert.match(overpassQuery([103,30,104,31]),/\(30,103,31,104\)/);});
