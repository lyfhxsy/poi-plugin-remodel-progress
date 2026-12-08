'use strict';
const { chromium } = require('@playwright/test');
const esbuild = require('esbuild');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const bundle = await esbuild.build({
    stdin: {
      resolveDir: path.resolve(__dirname, '..'),
      contents: `
        const React=require('react'),{createRoot}=require('react-dom/client');
        const {BadgeView}=require('./src/collection'),styles=require('./src/styles');
        const style=document.createElement('style');style.textContent=styles;document.head.append(style);
        const rows=[101,102,103].map((masterId,index)=>({masterId,name:['甲改二','乙改三','丙改二'][index],typeId:2,completed:true}));
        window.calls={};window.recover=false;
        async function loadAvatar(id){
          window.calls[id]=(window.calls[id]||0)+1;
          await new Promise(resolve=>setTimeout(resolve,150));
          if(!window.recover&&(id===103||id===201||id===102&&window.calls[id]<3))throw new Error('offline');
          const canvas=document.createElement('canvas');canvas.width=canvas.height=80;
          const context=canvas.getContext('2d');context.fillStyle={101:'#ff0000',102:'#00ff00',103:'#0000ff',201:'#ff00ff'}[id];context.fillRect(0,0,80,80);
          return canvas.toDataURL();
        }
        async function loadFurniture(){const canvas=document.createElement('canvas');canvas.width=canvas.height=1;return canvas.toDataURL();}
        createRoot(document.getElementById('root')).render(React.createElement(BadgeView,{
          rows,basic:{api_nickname:'重试测试'},ownedShips:[{masterId:201,instanceId:1,name:'左侧头像',level:175}],loadAvatar,loadFurniture
        }));
      `,
    }, bundle: true, write: false, platform: 'browser',
  });
  const browser = await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  try {
    const page = await browser.newPage({viewport:{width:560,height:950}});
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<div class="rp" id="root"></div><style>body{margin:0;background:#0c1825}</style>');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.getByRole('alert').filter({hasText:'2 张头像加载失败'}).waitFor();
    assert.match(await page.getByRole('alert').innerText(),/丙改二/);
    assert.match(await page.getByRole('alert').innerText(),/左侧头像/);
    assert.deepEqual(await page.evaluate(()=>window.calls),{101:1,102:3,103:3,201:3});
    const tilePixels = () => page.locator('canvas').evaluate(canvas => {
      const context=canvas.getContext('2d');
      return [432,488].map(x=>[...context.getImageData(x,32,1,1).data]);
    });
    const before = await tilePixels();
    const profileBefore = await page.locator('canvas').evaluate(canvas=>[...canvas.getContext('2d').getImageData(170,220,1,1).data]);
    const output = path.resolve(__dirname,'../artifacts');fs.mkdirSync(output,{recursive:true});
    await page.screenshot({path:path.join(output,'avatar-failures.png'),fullPage:true});
    await page.evaluate(()=>{window.recover=true;});
    await page.getByRole('button',{name:'重试头像',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.rp-primary').disabled);
    assert.deepEqual(await tilePixels(),before);
    assert.equal(await page.getByRole('button',{name:'重试头像',exact:true}).count(),0);
    await page.waitForFunction(()=>!document.querySelector('.rp-primary').disabled&&!document.querySelector('[role=alert]'));
    assert.deepEqual(await page.evaluate(()=>window.calls),{101:1,102:3,103:4,201:4});
    assert.deepEqual(await tilePixels(),before);
    assert.notDeepEqual(await page.locator('canvas').evaluate(canvas=>[...canvas.getContext('2d').getImageData(170,220,1,1).data]),profileBefore);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({result:'PASS',automaticAttempts:3,retriedOnlyMissing:true,profileRecovered:true}));
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
