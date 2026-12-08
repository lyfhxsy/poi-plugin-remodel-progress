'use strict';
const {chromium}=require('@playwright/test');
const esbuild=require('esbuild');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createAvatarLoader}=require('../src/host-images');
const {buildGraph,buildBadgeRows,analyze}=require('../src/core');
const {form,ship,types}=require('../tests/fixtures');

(async()=>{
  const graph=buildGraph([form(54,'川内',222,20,1),form(222,'川内改',158,60,2),form(158,'川内改二',751,92,3),form(751,'川内改二偵',0,0,4)]);
  const fleet=[ship(1,751,175)],rows=buildBadgeRows(fleet,graph,types),ownedShips=analyze(fleet,graph,types);
  const fallback=await createAvatarLoader(undefined,undefined,{},()=>assert.fail('本地替代头像不应联网')).local(158);
  const bundle=await esbuild.build({stdin:{resolveDir:path.resolve(__dirname,'..'),contents:`
    const React=require('react'),{createRoot}=require('react-dom/client'),{BadgeView}=require('./src/collection');
    const style=document.createElement('style');style.textContent=require('./src/styles');document.head.append(style);
    window.requests=[];window.recover=false;
    async function loadAvatar(id){window.requests.push(id);await new Promise(resolve=>setTimeout(resolve,250));if(!window.recover)throw new Error('offline');const canvas=document.createElement('canvas');canvas.width=canvas.height=80;const context=canvas.getContext('2d');context.fillStyle='#0050ff';context.fillRect(0,0,80,80);return canvas.toDataURL();}
    loadAvatar.local=async id=>id===158?${JSON.stringify(fallback)}:null;
    async function loadFurniture(){const canvas=document.createElement('canvas');canvas.width=canvas.height=1;return canvas.toDataURL();}
    createRoot(document.getElementById('root')).render(React.createElement(BadgeView,{rows:${JSON.stringify(rows)},ownedShips:${JSON.stringify(ownedShips)},basic:{api_nickname:'降级测试'},loadAvatar,loadFurniture}));
  `},bundle:true,write:false,platform:'browser'});
  const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:560,height:900},acceptDownloads:true});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.setContent('<div class="rp" id="root"></div><style>body{margin:0;background:#0c1825}</style>');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.getByRole('alert').filter({hasText:'暂用川内改二'}).waitFor();
    await page.waitForFunction(()=>!document.querySelector('.rp-primary').disabled);
    const before=await page.locator('canvas').evaluate(canvas=>canvas.toDataURL());
    assert.equal(await page.getByRole('button',{name:'重试头像',exact:true}).count(),0);
    await page.getByRole('button',{name:'重试头像',exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.requests),[751,751,751]);
    const output=path.resolve(__dirname,'../artifacts');fs.mkdirSync(output,{recursive:true});
    await page.screenshot({path:path.join(output,'fallback-portrait.png'),fullPage:true});
    const download=page.waitForEvent('download');await page.getByRole('button',{name:'导出高清 PNG',exact:true}).click();
    await(await download).saveAs(path.join(output,'fallback-badge.png'));
    await page.evaluate(()=>{window.recover=true;});
    await page.getByRole('button',{name:'重试头像',exact:true}).click();
    assert.equal(await page.locator('canvas').evaluate(canvas=>canvas.toDataURL()),before);
    await page.waitForFunction(()=>!document.querySelector('[role=alert]'));
    assert.deepEqual(await page.evaluate(()=>window.requests),[751,751,751,751]);
    const centers=await page.locator('canvas').evaluate(canvas=>[...canvas.getContext('2d').getImageData(170,220,1,1).data]);
    assert.deepEqual(centers,[0,80,255,255]);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({result:'PASS',fallbackVisibleBeforeNetworkFailure:true,retryButton:true,correctFormRestored:true,fallbackExport:true}));
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
