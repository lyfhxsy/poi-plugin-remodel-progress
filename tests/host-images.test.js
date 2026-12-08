'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAvatarLoader } = require('../src/host-images');
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL}=require('node:url');

test('GitHub 小头像使用相同 ID，独立缓存可离线复用且版本变化重新下载',async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'poi-github-portraits-'));
  const requests=[];
  const create=version=>{
    delete require.cache[require.resolve('../src/host-images')];
    return require('../src/host-images').createAvatarLoader(undefined,undefined,{752:{api_version:[version]}},async url=>{requests.push(url);return png;},{cacheDir:directory});
  };
  try{
    const loader=create('1');assert.equal(await loader.portrait(752,true),null);assert.equal(requests.length,0);
    await Promise.all([loader.portrait(752),loader.portrait(752)]);
    assert.deepEqual(requests,['https://raw.githubusercontent.com/KC3Kai/KC3Kai/master/src/assets/img/ships/752.png']);
    const restored=create('1');assert.match(await restored.portrait(752,true),/^data:image\/png/);assert.equal(requests.length,1);
    assert.equal(await restored.local(752),null);
    const changed=create('2');assert.equal(await changed.portrait(752,true),null);await changed.portrait(752);assert.equal(requests.length,2);
    await changed.invalidatePortrait(752);assert.equal(await changed.portrait(752,true),null);
  }finally{await fs.rm(directory,{recursive:true,force:true});}
});

test('GitHub 失败或返回非图片不会固定缓存为失败，重试可恢复',async()=>{
  let calls=0;
  const loader=createAvatarLoader(undefined,undefined,{},async()=>{
    if(++calls===1)throw new Error('offline');return calls===2?Buffer.from('not png'):png;
  });
  await assert.rejects(loader.portrait(752),/offline/);
  await assert.rejects(loader.portrait(752),/有效PNG/);
  assert.match(await loader.portrait(752),/^data:image\/png/);assert.equal(calls,3);
  await assert.rejects(loader.portrait(1501),/ID无效/);
});

test('探测本地替代头像不会发起网络请求，本地缺失也不会缓存为永久失败',async()=>{
  let calls=0;
  const loader=createAvatarLoader(id=>`https://game.example/${id}.png`,'game.example',{},async()=>{calls++;return png;});
  assert.equal(await loader.local(1),null);
  assert.match(await loader.local(158),/^data:image\/webp/);
  assert.equal(calls,0);
  assert.match(await loader(1),/^data:image\/png/);assert.equal(calls,1);
});

test('非内置形态使用宿主网络下载同形态游戏图片，重复请求共享缓存', async () => {
  let requests = 0;
  const load = async url => { assert.equal(url,'https://game.example/1.png'); requests++; return png; };
  const loader = createAvatarLoader(() => 'https://game.example/1.png', 'game.example', {}, load);
  const [one, two] = await Promise.all([loader(1), loader(1)]);
  assert.equal(one, two); assert.match(one,/^data:image\/png;base64,/); assert.equal(requests, 1);
});

test('改二与后续形态全部内置，可在没有网络和 poi 图片接口时加载',async()=>{
  const directory=path.join(__dirname,'../src/assets/portraits');
  const files=(await fs.readdir(directory)).filter(file=>file.endsWith('.webp'));
  const loader=createAvatarLoader(undefined,undefined,{},()=>assert.fail('内置头像不应联网'));
  assert.ok(files.length>100);
  for(const file of files){
    const id=Number(file.replace('.webp',''));
    const source=await loader(id);
    assert.match(source,/^data:image\/webp;base64,/);
    const bytes=Buffer.from(source.split(',')[1],'base64');
    assert.equal(bytes.subarray(0,4).toString(),'RIFF');
    assert.equal(bytes.subarray(8,12).toString(),'WEBP');
  }
  await assert.rejects(loader(1),/可用的头像资源/);
});

test('内置头像优先于游戏横条，非内置形态仍优先读取 poi 本机图片',async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'poi-game-portraits-'));
  const file=path.join(directory,'144.png');
  try{
    await fs.writeFile(file,png);
    const create=()=>createAvatarLoader(()=>pathToFileURL(file).href,'game.example',{},()=>assert.fail('本机图片不应联网'));
    assert.match(await create()(144),/^data:image\/webp;base64,/);
    assert.match(await create()(1),/^data:image\/png;base64,/);
    await fs.writeFile(file,'broken');
    assert.match(await create()(144),/^data:image\/webp;base64,/);
  }finally{await fs.rm(directory,{recursive:true,force:true});}
});

test('游戏头像定位使用宿主逐舰娘 normal 数据，不猜测缺失的偏移',()=>{
  const loader=createAvatarLoader(undefined,undefined,{},undefined,{marginMagics:{1:{normal:0.457},2:{normal:0.9}}});
  assert.equal(loader.getMarginMagic(1),0.457);
  assert.equal(loader.getMarginMagic(2),0.9);
  assert.equal(loader.getMarginMagic(3),undefined);
});

test('内置头像不另外写入下载缓存，特殊头像失败不会换成其他形态',async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'poi-local-portraits-'));
  const requested=[];
  const loader=createAvatarLoader(id=>`https://game.example/${id}.png`,'game.example',{},async url=>{
    requested.push(url);throw new Error('offline');
  },{cacheDir:directory});
  try{
    assert.match(await loader(144),/^data:image\/webp/);
    assert.deepEqual(await fs.readdir(directory),[]);
    await assert.rejects(loader(1),/offline/);
    assert.deepEqual(requested,['https://game.example/1.png']);
  }finally{await fs.rm(directory,{recursive:true,force:true});}
});

test('失败和无效图片不会留在缓存中，重试能恢复', async () => {
  let requests = 0;
  const loader = createAvatarLoader(() => 'https://game.example/image.png', 'game.example', {}, async () => ++requests === 1 ? Buffer.from('error page') : png);
  await assert.rejects(loader(1), /有效PNG/);
  assert.match(await loader(1),/^data:image\/png/); assert.equal(requests, 2);
});

test('非内置头像不使用非预期的图片协议，非法形态 ID 不读取资源', async () => {
  const loader = createAvatarLoader(() => 'javascript:unexpected', 'game.example', {}, () => assert.fail('不应发起请求'));
  await assert.rejects(loader(1), /可用的头像资源/);
  await assert.rejects(loader(1501), /ID无效/);
});

test('解码失败后清除内存和磁盘缓存，下一次获取重新请求', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'poi-portraits-'));
  let calls = 0;
  const request = async () => { calls++; return png; };
  const loader = createAvatarLoader(() => 'https://game.example/a.png', 'game.example', {}, request, {cacheDir:directory});
  try {
    await loader(1); assert.equal(calls, 1);
    await loader.invalidate(1);
    await assert.rejects(fs.stat(path.join(directory,'1-v0.png')), {code:'ENOENT'});
    await loader(1); assert.equal(calls, 2);
  } finally { await fs.rm(directory, {recursive:true,force:true}); }
});

test('特殊头像磁盘缓存跨加载器恢复，图片版本变化更新，损坏缓存重新获取', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'poi-portraits-'));
  let calls = 0;
  const request = async () => { calls++; return png; };
  const freshLoader = version => {
    delete require.cache[require.resolve('../src/host-images')];
    return require('../src/host-images').createAvatarLoader(() => 'https://game.example/a.png', 'game.example', { 1: { api_version: [version] } }, request, { cacheDir: directory });
  };
  try {
    const first = await freshLoader('1')(1); assert.equal(calls, 1);
    assert.equal(await freshLoader('1')(1), first); assert.equal(calls, 1);
    await freshLoader('2')(1); assert.equal(calls, 2);
    await fs.writeFile(path.join(directory, '1-v2.png'), 'broken');
    await freshLoader('2')(1); assert.equal(calls, 3);
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});

test('忽略旧版跨形态替代缓存，缓存不可写仍可显示下载的图片', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'poi-portraits-'));
  let calls = 0;
  const offline = async () => { calls++; throw new Error('offline'); };
  try {
    await fs.writeFile(path.join(directory, '1-v0.fallback.png'), png);
    const loader=createAvatarLoader(() => 'https://game.example/a.png', 'game.example', {}, offline, {cacheDir:directory});
    await assert.rejects(loader(1), /offline/); assert.equal(calls, 1);
    const blocked = path.join(directory, 'not-a-directory'); await fs.writeFile(blocked, 'x');
    const uncached = createAvatarLoader(() => 'https://game.example/a.png', 'game.example', {}, async () => png, { cacheDir: blocked });
    assert.match(await uncached(1), /^data:image\/png/);
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});
