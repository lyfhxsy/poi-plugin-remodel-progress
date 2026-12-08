'use strict';
// Use a downloaded game remodel image to reproduce the missing crop metadata.
// node scripts/new-remodel-check.js <751-game.png> <poi-app.asar> <751-kc3.png>
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('@playwright/test');
const esbuild=require('esbuild');
const {createAvatarLoader}=require('../src/host-images');
const {readAsar}=require('./host-fixture');

(async()=>{
  const game=fs.readFileSync(process.argv[2]);
  assert.equal(game.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  const margins=JSON.parse(readAsar(process.argv[3],'assets/data/fcd/shipavatar.json')).data.marginMagics;
  assert.equal(margins[751],undefined);
  const offline=createAvatarLoader(undefined,undefined,{},()=>assert.fail('751 should load offline'));
  const bundled=await offline(751);
  const githubLoader=createAvatarLoader(undefined,undefined,{},async url=>{
    assert.equal(url,'https://raw.githubusercontent.com/KC3Kai/KC3Kai/master/src/assets/img/ships/751.png');
    return fs.readFileSync(process.argv[4]);
  });
  const github=await githubLoader.portrait(751);
  const bundle=await esbuild.build({stdin:{resolveDir:path.resolve(__dirname,'..'),contents:`
    const {loadBadgeImages}=require('./src/badge');
    window.check=async()=>{
      const oldLoader=async()=>${JSON.stringify('data:image/png;base64,'+game.toString('base64'))};
      oldLoader.getMarginMagic=()=>undefined;
      const old=await loadBadgeImages([{masterId:751}],oldLoader,window);
      oldLoader.portrait=async(id,localOnly)=>localOnly?null:${JSON.stringify(github)};
      const remote=await loadBadgeImages([{masterId:751}],oldLoader,window);
      const fixed=await loadBadgeImages([{masterId:751}],async()=>${JSON.stringify(bundled)},window);
      const image=fixed.get(751),canvas=document.createElement('canvas');
      canvas.width=186;canvas.height=124;canvas.getContext('2d').drawImage(image,0,0,186,124);document.body.append(canvas);
      return {downloadedImageRejectedWithoutCropData:old.size===0,githubRecoversWithoutCropData:remote.has(751),correctFormLoadsOffline:fixed.has(751),width:image.naturalWidth,height:image.naturalHeight};
    };
  `},bundle:true,write:false,platform:'browser'});
  const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  try{
    const page=await browser.newPage();await page.setContent('<body></body>');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const result=await page.evaluate(()=>window.check());
    assert.deepEqual(result,{downloadedImageRejectedWithoutCropData:true,githubRecoversWithoutCropData:true,correctFormLoadsOffline:true,width:186,height:124});
    console.log(JSON.stringify({result:'PASS',masterId:751,...result}));
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
