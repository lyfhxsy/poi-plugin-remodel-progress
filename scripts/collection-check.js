'use strict';
const { chromium } = require('@playwright/test');
const esbuild = require('esbuild');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { buildGraph, buildBadgeRows } = require('../src/core');
const { DEFAULT_FURNITURE,FURNITURE_PRESETS,furnitureFiles } = require('../src/furniture');
const fixtures = require('../tests/fixtures');
(async () => {
  const output = path.resolve(__dirname, '../artifacts'); fs.mkdirSync(output, { recursive: true });
  const raw = process.env.POI_MASTER_PATH ? JSON.parse(fs.readFileSync(process.env.POI_MASTER_PATH, 'utf8')) : null;
  const master = raw?.api_mst_ship || fixtures.master;
  const types = raw ? Object.fromEntries(raw.api_mst_stype.map(t => [t.api_id, t])) : fixtures.types;
  const rows = buildBadgeRows({}, buildGraph(master), types);
  const ships = rows.map((row, i) => fixtures.ship(i + 1, i % 3 ? row.masterId : row.familyId, 99));
  ships[ships.length-1].api_lv=175;
  const expectedPortraitIds = new Set(buildBadgeRows(ships, buildGraph(master), types).filter(row => row.completed).map(row => row.masterId));
  expectedPortraitIds.add(ships[ships.length-1].api_ship_id);
  const portraits = {};
  for (const row of rows) {
    const bundled = path.resolve(__dirname, '../src/assets/portraits', `${row.masterId}.webp`);
    const cached = path.join(output, 'portraits', `${row.masterId}.png`);
    if (fs.existsSync(bundled)) portraits[row.masterId] = `data:image/webp;base64,${fs.readFileSync(bundled).toString('base64')}`;
    else if (fs.existsSync(cached)) portraits[row.masterId] = `data:image/png;base64,${fs.readFileSync(cached).toString('base64')}`;
  }
  const data = { ships, master, types, serverName:'横須賀鎮守府', basic: { api_nickname: '青空镇守府', api_member_id: 'preview', api_level: 120 }, demo: true };
  const furnitureSources={};
  for(const file of new Set([...FURNITURE_PRESETS.flatMap(item=>Object.values(furnitureFiles(item.selection))),'floor/002.webp'])){const asset=path.resolve(__dirname,'../src/assets/classic',file);if(fs.existsSync(asset))furnitureSources[file]=`data:image/webp;base64,${fs.readFileSync(asset).toString('base64')}`;}
  const bundle = await esbuild.build({ stdin: { resolveDir: path.resolve(__dirname, '..'), contents: `
    const React=require('react'),{createRoot}=require('react-dom/client'),{App}=require('./src/App');
    const data=${JSON.stringify(data)},portraits=${JSON.stringify(portraits)},root=createRoot(document.getElementById('root'));
    window.avatarRequests=0;
    const furnitureSources=${JSON.stringify(furnitureSources)};window.furnitureRequests=0;
    async function loadFurniture(file){window.furnitureRequests++;
      if(file==='floor/003.webp'){if(window.failNextFurniture){window.failNextFurniture=false;throw new Error('本地家具素材无法读取');}return furnitureSources['floor/002.webp'];}
      if(!furnitureSources[file])throw new Error('Test furniture not bundled: '+file);return furnitureSources[file];}
    async function loadAvatar(id){window.avatarRequests++;await new Promise(resolve=>setTimeout(resolve,20));
      if(portraits[id])return portraits[id];
      const c=document.createElement('canvas');c.width=80;c.height=80;const ctx=c.getContext('2d');
      ctx.fillStyle=['#477e8a','#876b7a','#839376'][id%3];ctx.fillRect(0,0,80,80);ctx.fillStyle='#d4ddd3';ctx.beginPath();ctx.arc(40,31,20,0,7);ctx.fill();
      ctx.fillStyle='#293c50';ctx.fillRect(16,49,48,31);return c.toDataURL('image/png');}
    function render(){root.render(React.createElement(App,{...data,loadAvatar,loadFurniture}));}render();
    window.updateServer=name=>{data.serverName=name;render();};
    window.updateFleet=()=>{data.ships=data.ships.map(s=>({...s,api_lv:s.api_lv+1}));render();};
  ` }, bundle: true, write: false, platform: 'browser' });
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 850 }, acceptDownloads: true });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<div id="root"></div><style>body{margin:0;background:#0c1825}</style>');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.getByRole('button', { name: '改二进度', exact: true }).click();
    await page.locator('.rp-collection-ship').first().waitFor();
    assert.equal(await page.locator('.rp-collection-ship').count(), rows.length);
    if(master.some(form=>form.api_name==='時雨')){
      await page.getByRole('textbox',{name:'搜索改二进度',exact:true}).fill('时雨');
      assert.ok(await page.locator('.rp-collection-ship').filter({hasText:'時雨'}).count());
      await page.getByRole('textbox',{name:'搜索改二进度',exact:true}).fill('');
    }
    assert.equal(await page.locator('img,canvas').count(), 0);
    assert.equal(await page.evaluate(() => window.avatarRequests), 0);
    assert.equal(await page.evaluate(() => window.furnitureRequests), 0);
    await page.getByRole('button', { name: '未改二', exact: true }).click();
    assert.equal(await page.locator('.rp-collection-ship.done').count(), 0);
    await page.getByRole('button', { name: '已改二', exact: true }).click();
    assert.equal(await page.locator('.rp-collection-ship.pending').count(), 0);
    await page.getByRole('button', { name: '全部', exact: true }).click();
    const hostStyle=await page.addStyleTag({content:'.rp{height:280px!important;min-height:0!important}body{background:#24292f!important}'});
    if(rows.length>20)assert.equal(await page.locator('.rp-collection-ship').evaluateAll(ships=>ships.some(ship=>ship.getBoundingClientRect().top>document.querySelector('.rp').getBoundingClientRect().bottom)),true);
    assert.equal(await page.locator('.rp-content').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(12, 24, 37)');
    assert.equal(await page.locator('.rp-collection-ship').evaluateAll(ships=>ships.every(ship=>getComputedStyle(ship).backgroundColor==='rgb(12, 24, 37)')),true);
    await page.setViewportSize({width:560,height:700});
    await page.screenshot({path:path.join(output,'progress-fixed-height.png'),fullPage:true});
    await hostStyle.evaluate(el=>el.remove());
    for (const width of [560, 320]) {
      await page.setViewportSize({ width, height: 850 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.screenshot({ path: path.join(output, `progress-${width}.png`), fullPage: true });
    }
    await page.getByRole('button', { name: '生成名片', exact: true }).click();
    await page.locator('.rp-card-canvas').waitFor();
    await page.waitForFunction(() => ![...document.querySelectorAll('button')].find(b => b.textContent === '导出高清 PNG').disabled);
    const requests = await page.evaluate(() => window.avatarRequests); assert.equal(requests, expectedPortraitIds.size);
    assert.equal(await page.getByLabel('方案',{exact:true}).count(),0);
    assert.equal(await page.locator('.rp-classic-options summary').count(),0);
    await page.getByRole('combobox',{name:'家具套组',exact:true}).waitFor({state:'visible'});
    await page.getByLabel('署名', { exact: true }).fill('青空镇守府');
    for (const width of [1100, 560, 320]) {
      await page.setViewportSize({ width, height: 850 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }
    await page.getByRole('button', { name: '改二进度', exact: true }).click();
    await page.getByRole('button', { name: '生成名片', exact: true }).click();
    assert.equal(await page.getByLabel('署名', { exact: true }).inputValue(), '青空镇守府');
    await page.evaluate(() => window.updateFleet());
    assert.equal(await page.evaluate(() => window.avatarRequests), requests);
    await page.setViewportSize({ width: 1100, height: 850 });
    const before = await page.locator('canvas').evaluate(c => c.toDataURL());
    const background = await page.evaluate(() => { const c=document.createElement('canvas');c.width=200;c.height=100;const x=c.getContext('2d');x.fillStyle='#803ac2';x.fillRect(0,0,200,100);return c.toDataURL().split(',')[1]; });
    await page.getByLabel('背景图片', { exact: true }).setInputFiles({ name: 'background.png', mimeType: 'image/png', buffer: Buffer.from(background, 'base64') });
    await page.getByRole('button', { name: '移除背景', exact: true }).waitFor();
    await page.waitForFunction(old => document.querySelector('canvas').toDataURL() !== old, before);
    await page.getByRole('button', { name: '移除背景', exact: true }).click();
    await page.setViewportSize({ width: 560, height: 700 });
    await page.screenshot({ path: path.join(output, 'card-builder-560.png'), fullPage: true });

    await page.waitForFunction(()=>window.furnitureRequests>=4&&!document.querySelector('.rp-primary').disabled);
    assert.ok(await page.locator('.rp-classic-controls select option').count()>300);
    assert.equal(await page.getByLabel('服务器',{exact:true}).inputValue(),'');
    assert.equal(await page.getByLabel('服务器',{exact:true}).getAttribute('placeholder'),'横須賀鎮守府');
    await page.evaluate(()=>window.updateServer('呉鎮守府'));
    await page.waitForFunction(()=>document.querySelector('.rp-classic-controls input[type=text]').placeholder==='呉鎮守府');
    await page.getByLabel('服务器',{exact:true}).fill('自定义服务器');
    await page.evaluate(()=>window.updateServer('佐世保鎮守府'));
    assert.equal(await page.getByLabel('服务器',{exact:true}).inputValue(),'自定义服务器');
    await page.getByLabel('服务器',{exact:true}).fill('');
    assert.equal(await page.getByLabel('服务器',{exact:true}).getAttribute('placeholder'),'佐世保鎮守府');
    assert.equal(await page.getByRole('combobox',{name:'头像舰娘',exact:true}).inputValue(),'auto');
    await page.waitForFunction(()=>!document.querySelector('.rp-primary').disabled);
    const autoProfile=await page.locator('canvas').evaluate(c=>c.toDataURL());
    await page.getByRole('combobox',{name:'头像舰娘',exact:true}).selectOption('ship-'+ships.length);
    await page.waitForFunction(()=>!document.querySelector('.rp-primary').disabled);
    assert.equal(await page.locator('canvas').evaluate(c=>c.toDataURL()),autoProfile);
    const avatarSelect = page.getByRole('combobox',{name:'头像舰娘',exact:true});
    const levels = await avatarSelect.locator('option[value^="ship-"]').evaluateAll(options=>options.map(option=>Number(/Lv\.(\d+)/.exec(option.textContent)[1])));
    assert.deepEqual(levels,[...levels].sort((left,right)=>right-left));
    assert.equal(await avatarSelect.locator('option[value^="ship-"]').first().getAttribute('value'),'ship-'+ships.length);
    const requestsBeforeSearch = await page.evaluate(()=>window.avatarRequests);
    const shigure = master.find(form=>Number(form.api_id)===ships.find(ship=>master.find(form=>Number(form.api_id)===ship.api_ship_id)?.api_name.includes('時雨'))?.api_ship_id);
    if(shigure){
      await page.getByRole('textbox',{name:'搜索头像舰娘',exact:true}).fill('时雨');
      assert.ok(await avatarSelect.locator('option[value^="ship-"]').filter({hasText:'時雨'}).count());
      assert.equal(await avatarSelect.locator('option[value="no-results"]').count(),0);
    }
    await page.getByRole('textbox',{name:'搜索头像舰娘',exact:true}).fill('没有这艘舰娘');
    assert.equal(await avatarSelect.inputValue(),'ship-'+ships.length);
    assert.equal(await avatarSelect.locator('option[value="no-results"]').count(),1);
    const searchedName = master.find(form=>Number(form.api_id)===ships[0].api_ship_id).api_name;
    await page.getByRole('textbox',{name:'搜索头像舰娘',exact:true}).fill(searchedName);
    assert.ok(await avatarSelect.locator('option[value="ship-1"]').count());
    const filteredNames = await avatarSelect.locator('option[value^="ship-"]').evaluateAll(options=>options.filter(option=>!option.selected).map(option=>option.textContent));
    assert.ok(filteredNames.every(name=>name.includes(searchedName)));
    assert.equal(await avatarSelect.inputValue(),'ship-'+ships.length);
    assert.equal(await page.evaluate(()=>window.avatarRequests),requestsBeforeSearch);
    await page.getByRole('textbox',{name:'搜索头像舰娘',exact:true}).fill('');
    assert.equal(await avatarSelect.locator('option[value^="ship-"]').count(),ships.length);
    const nameRegions = () => page.locator('canvas').evaluate(canvas=>{
      const context=canvas.getContext('2d');
      return {top:[...context.getImageData(0,0,400,100).data],avatar:[...context.getImageData(70,120,200,200).data],bottom:[...context.getImageData(0,325,400,130).data]};
    });
    const above = await nameRegions();
    await page.getByRole('combobox',{name:'署名位置',exact:true}).selectOption('below');
    await page.waitForFunction(previous=>document.querySelector('canvas').toDataURL()!==previous,autoProfile);
    const below = await nameRegions();
    const averageDifference = (left,right) => left.reduce((total,value,index)=>total+Math.abs(value-right[index]),0)/left.length;
    assert.notDeepEqual(below.top,above.top);assert.notDeepEqual(below.bottom,above.bottom);
    assert.ok(averageDifference(below.avatar,above.avatar)<1);
    await page.getByRole('combobox',{name:'署名位置',exact:true}).selectOption('above');
    const restored = await nameRegions();
    assert.ok(averageDifference(restored.top,above.top)<1);
    assert.ok(averageDifference(restored.bottom,above.bottom)<1);
    for(const preset of FURNITURE_PRESETS){
      await page.getByRole('combobox',{name:'家具套组',exact:true}).selectOption(preset.id);
      await page.waitForFunction(()=>!document.querySelector('.rp-primary').disabled);
      for(const group of require('../src/furniture').FURNITURE)
        assert.equal(await page.getByRole('combobox',{name:group.label,exact:true}).inputValue(),preset.selection[group.key]);
      assert.equal(await page.getByRole('alert').count(),0);
    }
    await page.getByRole('combobox',{name:'家具套组',exact:true}).selectOption('default');
    await page.waitForFunction(()=>!document.querySelector('.rp-primary').disabled);

    const beforeFailure=await page.locator('canvas').evaluate(c=>c.toDataURL());
    await page.evaluate(()=>{window.failNextFurniture=true;});
    await page.getByRole('combobox',{name:'地板',exact:true}).selectOption('003');
    await page.getByRole('alert').filter({hasText:'地板：本地家具素材无法读取'}).waitFor();
    assert.doesNotMatch(await page.getByRole('alert').innerText(),/头像/);
    assert.equal(await page.locator('canvas').evaluate(c=>c.toDataURL()),beforeFailure);
    await page.getByRole('button',{name:'重试家具',exact:true}).click();
    await page.waitForFunction(()=>!document.querySelector('[role="alert"]')&&!document.querySelector('.rp-primary').disabled);
    assert.notEqual(await page.locator('canvas').evaluate(c=>c.toDataURL()),beforeFailure);
    await page.getByRole('combobox',{name:'地板',exact:true}).selectOption('001');
    await page.waitForFunction(()=>!document.querySelector('.rp-primary').disabled);
    const roomBefore=await page.locator('canvas').evaluate(c=>c.toDataURL());
    await page.getByRole('combobox',{name:'地板',exact:true}).selectOption('002');
    assert.equal(await page.getByRole('combobox',{name:'家具套组',exact:true}).inputValue(),'custom');
    await page.waitForFunction(old=>!document.querySelector('.rp-primary').disabled&&document.querySelector('canvas').toDataURL()!==old,roomBefore);
    await page.getByRole('combobox',{name:'地板',exact:true}).selectOption('001');
    await page.waitForFunction(()=>!document.querySelector('.rp-primary').disabled);
    const outsideAvatar=await page.locator('canvas').evaluate(c=>[...c.getContext('2d').getImageData(40,200,1,1).data]);
    await page.getByRole('combobox',{name:'头像舰娘',exact:true}).selectOption('ship-2');
    await page.waitForFunction(()=>!document.querySelector('.rp-primary').disabled);
    assert.deepEqual(await page.locator('canvas').evaluate(c=>[...c.getContext('2d').getImageData(40,200,1,1).data]),outsideAvatar);
    const faceBefore=await page.locator('canvas').evaluate(c=>c.toDataURL());
    await page.getByLabel('上传头像',{exact:true}).setInputFiles({name:'avatar.png',mimeType:'image/png',buffer:Buffer.from(background,'base64')});
    await page.waitForFunction(old=>document.querySelector('canvas').toDataURL()!==old,faceBefore);
    assert.equal(await page.getByRole('combobox',{name:'头像舰娘',exact:true}).inputValue(),'upload');
    await page.getByRole('combobox',{name:'头像舰娘',exact:true}).selectOption('ship-2');
    await page.getByLabel('服务器',{exact:true}).fill('Yokosuka Naval District');
    await page.getByRole('combobox',{name:'署名位置',exact:true}).selectOption('below');
    for(const width of [1100,560,320]){await page.setViewportSize({width,height:850});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
    await page.setViewportSize({width:1100,height:850});
    await page.waitForFunction(()=>!document.querySelector('.rp-primary').disabled);
    const classicDownload=page.waitForEvent('download');await page.getByRole('button',{name:'导出高清 PNG',exact:true}).click();
    const classicFile=path.join(output,'collection-classic.png');await(await classicDownload).saveAs(classicFile);
    const classicPNG=fs.readFileSync(classicFile);assert.equal(classicPNG.readUInt32BE(16),1700);assert.ok(classicPNG.readUInt32BE(20)>=640);
    await page.setViewportSize({width:560,height:900});await page.screenshot({path:path.join(output,'classic-builder-560.png'),fullPage:true});
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ result: 'PASS', rows: rows.length, requestsOnProgress: 0, requestsOnFirstCard: requests, requestsOnReopen: 0, portraits: Object.keys(portraits).length, output }));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
