'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');
const fallback = require('../tests/fixtures');
const { buildGraph, buildBadgeRows } = require('../src/core');
const { ALLOWED_FILES } = require('../src/furniture');

async function startPreview(port = 4178) {
  let master = fallback.master, types = fallback.types;
  const masterPath = process.env.POI_MASTER_PATH || path.resolve(__dirname, '../../../navy-album/master.json');
  if (fs.existsSync(masterPath)) {
    const data = JSON.parse(fs.readFileSync(masterPath, 'utf8'));
    master = data.api_mst_ship; types = Object.fromEntries(data.api_mst_stype.map(type => [type.api_id, type]));
  }
  const badgeRows = buildBadgeRows({}, buildGraph(master), types);
  const ships = badgeRows.filter((row, i) => i % 3 !== 0 && !row.targetName.startsWith('Saratoga')).map((row, i) => fallback.ship(i + 10, row.masterId, 90 + i % 30));
  if (master.some(form => form.api_id === 545)) ships.push(fallback.ship(1, 545, 90), fallback.ship(2, 545, 89), fallback.ship(3, 1, 20), fallback.ship(4, 1, 19));
  const longName = master.find(form => form.api_name === 'Samuel B.Roberts');
  if (longName) ships.push(fallback.ship(5, longName.api_id, 1));
  const data = { master, types, ships, basic: { api_nickname: '演示镇守府', api_member_id: 'preview-admiral' }, demo: true };
  const build = await esbuild.build({ entryPoints: [path.join(__dirname, 'preview-client.js')], bundle: true, write: false, platform: 'browser', define: { 'process.env.NODE_ENV': '"development"' } });
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (request.url === '/bundle.js') { response.setHeader('Content-Type', 'text/javascript; charset=utf-8'); response.end(build.outputFiles[0].contents); }
    else if (request.url === '/data.json') { response.setHeader('Content-Type', 'application/json; charset=utf-8'); response.end(JSON.stringify(data)); }
    else if(url.pathname.startsWith('/furniture/')){
      const file=url.pathname.slice('/furniture/'.length),asset=path.resolve(__dirname,'../src/assets/classic',file);
      if(ALLOWED_FILES.has(file)&&fs.existsSync(asset)){response.setHeader('Content-Type','image/webp');response.end(fs.readFileSync(asset));}
      else{response.statusCode=404;response.end();}
    }
    else if (url.pathname === '/') {
      const panel = Math.max(320, Math.min(800, Number(url.searchParams.get('panel')) || 560));
      const embedded = url.searchParams.has('embedded');
      const detached = url.searchParams.has('detached');
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      response.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>改造航路 · 开发预览</title><style>body{margin:0;background:#0c1825}#preview-host{display:grid;grid-template-columns:minmax(0,1fr) ${panel}px;height:calc(100vh - 72px);margin-top:72px}#preview-host>aside{background:#30363f;color:#a5bccd;display:grid;place-items:center;font:20px sans-serif}#preview-host>#root{min-width:0;overflow:auto}${detached?'body{overflow:hidden}#plugin-mountpoint{display:flex;flex-direction:column;height:100vh}#titlebar{height:29px;flex-shrink:0;background:#30363f}.poi-app-tabpane{flex:1;min-height:0;width:100%;overflow:hidden}.poi-app-tabpane>#root{height:100%}':''}</style>${embedded ? '<div id="preview-host"><aside>游戏区域 · 布局测试</aside><div id="root"></div></div>' : detached ? '<div id="plugin-mountpoint"><div id="titlebar"></div><div class="poi-app-tabpane"><div id="root"></div></div></div>' : '<div id="root"></div>'}<script src="/bundle.js"></script></html>`);
    }
    else { response.statusCode = 404; response.end(); }
  });
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
  return server;
}
if (require.main === module) startPreview().then(() => console.log('Preview: http://127.0.0.1:4178'));
module.exports = { startPreview };
