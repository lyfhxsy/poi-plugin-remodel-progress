'use strict';
const { chromium } = require('@playwright/test');
const esbuild = require('esbuild');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createAvatarLoader}=require('../src/host-images');
const {readAsar}=require('./host-fixture');

(async () => {
  const offlineSources={};
  const offline=createAvatarLoader(undefined,undefined,{},()=>assert.fail('Bundled portraits must not access the network'));
  const portraitFiles=fs.readdirSync(path.resolve(__dirname,'../src/assets/portraits')).filter(file=>file.endsWith('.webp'));
  for(const file of portraitFiles){const id=Number(file.replace('.webp',''));offlineSources[id]=await offline(id);}
  const gameSamples={};
  if(process.env.POI_PORTRAIT_CACHE&&process.env.POI_HOST_ARCHIVE){
    const margins=JSON.parse(readAsar(process.env.POI_HOST_ARCHIVE,'assets/data/fcd/shipavatar.json')).data.marginMagics;
    for(const file of fs.readdirSync(process.env.POI_PORTRAIT_CACHE).filter(file=>file.endsWith('.png'))){
      const id=Number(file.split('-')[0]),bytes=fs.readFileSync(path.join(process.env.POI_PORTRAIT_CACHE,file));
      if(bytes.length>24&&bytes.readUInt32BE(16)>bytes.readUInt32BE(20)*2&&margins[id]){
        gameSamples[id]={source:`data:image/png;base64,${bytes.toString('base64')}`,margin:margins[id].normal};
      }
    }
  }
  const bundle = await esbuild.build({
    stdin: {
      resolveDir: path.resolve(__dirname, '..'),
      contents: `
        const React=require('react'),{createRoot}=require('react-dom/client');
        const {BadgeView}=require('./src/collection'),styles=require('./src/styles');
        const style=document.createElement('style');style.textContent=styles;document.head.append(style);
        const offlineSources=${JSON.stringify(offlineSources)};
        window.checkOfflinePortraits=async()=>{
          await Promise.all(Object.values(offlineSources).map(async source=>{const image=new Image();image.src=source;await image.decode();if(!image.naturalWidth)throw new Error('Empty portrait');}));
          return Object.keys(offlineSources).length;
        };
        const gameSamples=${JSON.stringify(gameSamples)};
        window.checkGamePortraits=async()=>{
          const {loadBadgeImages}=require('./src/badge'),{portraitCrop}=require('./src/classic-badge');
          const samples={...gameSamples};
          for(const [id,margin,color]of [[1,0.5,'#ff0000'],[2,2,'#00ff00'],[3,0.5,'#0000ff']]){
            const image=document.createElement('canvas');image.width=998;image.height=182;
            const context=image.getContext('2d');context.fillStyle='#222';context.fillRect(0,0,998,182);
            context.fillStyle=color;context.fillRect(margin*176+107,66,50,50);
            samples[id]={source:image.toDataURL(),margin:id===3?undefined:margin};
          }
          const loader=async id=>samples[id].source;loader.getMarginMagic=id=>samples[id].margin;
          const images=await loadBadgeImages(Object.keys(samples).map(id=>({masterId:Number(id)})),loader,window);
          const preview=document.createElement('canvas');preview.id='crop-check';preview.width=1200;preview.height=Math.ceil(images.size/4)*150;
          const context=preview.getContext('2d');context.fillStyle='#ccc';context.fillRect(0,0,preview.width,preview.height);
          let index=0;
          for(const [id,image]of images){
            const x=(index%4)*300,y=Math.floor(index/4)*150;index++;
            context.fillStyle='#111';context.font='14px sans-serif';context.fillText(id+' / '+samples[id].margin,x+5,y+15);
            context.drawImage(image,x+5,y+25,165,110);
            context.drawImage(image,...portraitCrop(image),x+185,y+25,100,100);
          }
          document.body.append(preview);
          return {count:images.size,missingUnknown:!images.has(3),dimensions:[...images.values()].map(image=>[image.width,image.height]),centers:[1,2].map(id=>[...images.get(id).getContext('2d').getImageData(82,55,1,1).data])};
        };
        const rows=[101,102,103].map((masterId,index)=>({masterId,name:['甲改二','乙改三','丙改二'][index],typeId:2,completed:true}));
        window.calls={};window.recover=false;
        async function loadAvatar(id){
          window.calls[id]=(window.calls[id]||0)+1;
          await new Promise(resolve=>setTimeout(resolve,150));
          if(!window.recover&&(id===103||id===201||id===102&&window.calls[id]<3))throw new Error('offline');
          const canvas=document.createElement('canvas');canvas.width=id===201?998:80;canvas.height=id===201?182:80;
          const context=canvas.getContext('2d');context.fillStyle={101:'#ff0000',102:'#00ff00',103:'#0000ff',201:'#ff00ff'}[id];context.fillRect(0,0,canvas.width,canvas.height);
          return canvas.toDataURL();
        }
        loadAvatar.getMarginMagic=id=>id===201?0.5:undefined;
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
    const downloadPromise=page.waitForEvent('download');
    await page.getByRole('button',{name:'导出高清 PNG',exact:true}).click();
    const exported=path.join(output,'game-profile-badge.png');await(await downloadPromise).saveAs(exported);
    assert.equal(fs.readFileSync(exported).subarray(1,4).toString(),'PNG');
    assert.equal(await page.evaluate(()=>window.checkOfflinePortraits()),portraitFiles.length);
    const framed=await page.evaluate(()=>window.checkGamePortraits());
    assert.equal(framed.count,Object.keys(gameSamples).length+2);
    assert.equal(framed.missingUnknown,true);
    assert.ok(framed.dimensions.every(([width,height])=>width===165&&height===110));
    assert.deepEqual(framed.centers,[[255,0,0,255],[0,255,0,255]]);
    await page.setViewportSize({width:1280,height:800});
    await page.locator('#crop-check').screenshot({path:path.join(output,'game-portrait-crops.png')});
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({result:'PASS',automaticAttempts:3,retriedOnlyMissing:true,profileRecovered:true,offlinePortraits:portraitFiles.length,gamePortraits:Object.keys(gameSamples).length}));
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
