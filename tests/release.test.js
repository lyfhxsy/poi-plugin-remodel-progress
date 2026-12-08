'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const manifest={name:'poi-plugin-remodel-progress',version:'0.7.5'};
const metadata={version:'0.7.5',dist:{tarball:'https://example.com/archive.tgz'}};

test('发布检查只把确实不存在的版本视为可发布，服务器故障不会被当成未发布',async context=>{
  const {publishedVersion}=await import('../scripts/release.mjs');
  context.mock.method(globalThis,'fetch',async()=>new Response('',{status:404}));
  assert.equal(await publishedVersion('https://example.com',manifest),null);
  globalThis.fetch=async()=>new Response('',{status:503});
  await assert.rejects(publishedVersion('https://example.com',manifest),/HTTP 503/);
  globalThis.fetch=async()=>Response.json(metadata);
  assert.equal((await publishedVersion('https://example.com',manifest)).version,'0.7.5');
});

test('版本元数据存在时仍等待安装包开放下载，镜像还须更新 latest',async context=>{
  const {packageAvailable}=await import('../scripts/release.mjs');
  let latest='0.7.2',downloadStatus=404;
  context.mock.method(globalThis,'fetch',async(url,options)=>{
    if(options.method==='HEAD')return new Response('',{status:downloadStatus});
    return Response.json(String(url).includes('/dist-tags')?{latest}:metadata);
  });
  assert.equal(await packageAvailable('https://example.com',manifest),false);
  downloadStatus=200;
  assert.equal(await packageAvailable('https://example.com',manifest),true);
  assert.equal(await packageAvailable('https://example.com',manifest,true),false);
  latest='0.7.5';
  assert.equal(await packageAvailable('https://example.com',manifest,true),true);
});

test('镜像同步必须返回被接受的任务，不能把接口报错当成同步成功',async context=>{
  const {startMirrorSync}=await import('../scripts/release.mjs');
  context.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(options.method,'PUT');assert.match(String(url),/nodeps=true/);
    return Response.json({ok:true,logId:'task-1'});
  });
  assert.equal(await startMirrorSync(manifest.name),'task-1');
  globalThis.fetch=async()=>Response.json({ok:false});
  await assert.rejects(startMirrorSync(manifest.name),/did not accept/);
});
