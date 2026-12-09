'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadBadgeImages, loadBadgeImagesWithRetry, collectionGroups } = require('../src/badge');
function imageView() {
  let decoded = 0;
  class Image {
    set src(value) { this.value = value; decoded++; queueMicrotask(() => this.onload?.()); }
  }
  return { view: { Image, setTimeout, clearTimeout }, count: () => decoded };
}

test('游戏源成功时不访问 GitHub；下载失败或缺少裁切位置时才用同形态小头像',async()=>{
  for(const mode of ['ok','network','crop','decode']){
    const {view}=imageView();const calls=[];
    view.Image=class {
      set src(value){
        this.value=value;this.naturalWidth=value.endsWith('strip')?998:186;this.naturalHeight=value.endsWith('strip')?182:124;
        queueMicrotask(()=>value.endsWith('broken')?this.onerror?.():this.onload?.());
      }
    };
    const loader=async id=>{calls.push(['game',id]);if(mode==='network')throw new Error('offline');return 'data:image/png;base64,'+(mode==='crop'?'strip':mode==='decode'?'broken':'game');};
    loader.portrait=async(id,localOnly)=>{calls.push(['github',id,localOnly]);return 'data:image/png;base64,github';};
    const result=await loadBadgeImages([{masterId:752}],loader,view);
    assert.equal(result.get(752).value,'data:image/png;base64,'+(mode==='ok'?'game':'github'));
    assert.deepEqual(calls,mode==='ok'?[['game',752]]:[['game',752],['github',752,false]]);
  }
});

test('GitHub 同形态头像成功算正确形态；失败后仍能重试且本地探测不联网',async()=>{
  const {view}=imageView();view.setTimeout=(callback,delay)=>delay<8000?(queueMicrotask(callback),null):setTimeout(callback,delay);
  let ready=false,remoteCalls=0;
  const loader=async()=>{throw new Error('game offline');};
  loader.portrait=async(id,localOnly)=>{assert.equal(id,752);if(localOnly)return null;remoteCalls++;if(!ready)throw new Error('github offline');return 'data:image/png;base64,github';};
  const first=await loadBadgeImagesWithRetry([{masterId:752}],loader,view);
  assert.equal(first.images.size,0);assert.equal(remoteCalls,3);
  ready=true;
  const retry=await loadBadgeImagesWithRetry([{masterId:752}],loader,view);
  assert.equal(retry.images.get(752).value,'data:image/png;base64,github');assert.equal(retry.fallbacks.size,0);assert.equal(remoteCalls,4);
});
test('重复打开名片复用已解码的头像，舰队完成状态变化不重新下载图片', async () => {
  const rows = [1, 2, 3].map(id => ({ masterId: id, familyId: id }));
  const { view, count } = imageView(); let requests = 0, progress = 0;
  const loader = async () => { requests++; return 'data:image/png;base64,test'; };
  assert.equal((await loadBadgeImages(rows, loader, view, done => { progress = done; })).size, 3);
  assert.equal(progress, 3); assert.equal(requests, 3); assert.equal(count(), 3);
  assert.equal((await loadBadgeImages(rows.map(row => ({ ...row, completed: true })), loader, view)).size, 3);
  assert.equal(requests, 3); assert.equal(count(), 3);
  await loadBadgeImages([...rows, { masterId: 4, familyId: 4 }], loader, view);
  assert.equal(requests, 4); assert.equal(count(), 4);
});
test('失败头像可重试，离开页面后不继续调度请求或更新进度', async () => {
  const { view } = imageView(); let requests = 0;
  const loader = async () => { requests++; if (requests === 1) throw new Error('offline'); return 'data:image/png;base64,test'; };
  const rows = [{ masterId: 1, familyId: 1 }];
  assert.equal((await loadBadgeImages(rows, loader, view)).size, 0);
  assert.equal((await loadBadgeImages(rows, loader, view)).size, 1);
  assert.equal((await loadBadgeImages(rows, loader, view, () => assert.fail('cancelled'), () => true)).size, 0);
  assert.equal(requests, 2);
});
test('名片合并同类舰种并保留全部舰娘，输出为横向高清画布', () => {
  const rows = [2, 3, 4, 5, 6, 8, 9, 10, 11, 99].map((typeId, id) => ({ typeId, masterId: id }));
  const groups = collectionGroups(rows);
  assert.equal(groups.find(g => g.code === 'CA').rows.length, 2);
  assert.equal(groups.find(g => g.code === 'BB').rows.length, 3);
  assert.equal(groups.find(g => g.code === 'CL').rows.length, 2);
  assert.equal(groups.reduce((n, g) => n + g.rows.length, 0), rows.length);
  const layout = require('../src/classic-badge').classicLayout(groups);
  assert.ok(layout.width > layout.height);
});
test('右侧立绘默认展示上半身，缩放围绕顶部中心且偏移可超过200',()=>{
  const {drawClassicBadge}=require('../src/classic-badge');
  const rows=[{masterId:1,typeId:2,completed:true}];
  const image={naturalWidth:200,naturalHeight:1000,width:200,height:1000};
  let calls=[];let drawCalls=[];
  const ctx={
    drawImage:(...args)=>drawCalls.push(args),
    createLinearGradient:()=>({addColorStop(){}}),
    scale(){},
    strokeRect(){},
    save:()=>calls.push('save'),restore:()=>calls.push('restore'),beginPath:()=>calls.push('path'),
    moveTo:()=>{},lineTo:()=>{},closePath:()=>{},clip:()=>{},stroke:()=>{},fillRect:()=>{},fillText:()=>{},strokeText:()=>{},
  };
  const canvas={width:0,height:0,getContext:()=>ctx};
  const groups=[{code:'DD',name:'驱逐舰',typeId:2,rows:[rows[0]]}];
  const render=options=>{
    drawClassicBadge(canvas,rows,{portraitImage:image,...options},new Map([[1,image]]),groups);
    return drawCalls.filter(args=>args[0]===image&&args.length===5).at(-1);
  };
  const initial=render({});
  assert.equal(initial[4],canvas.height);
  assert.equal(initial[1]+initial[3]/2,710);
  assert.equal(initial[2],-40);
  const adjusted=render({portraitAdjustment:{scale:1.2,offsetX:-350,offsetY:450}});
  assert.equal(adjusted[4],initial[4]*1.2);
  assert.ok(Math.abs(adjusted[1]+adjusted[3]/2-360)<1e-9);
  assert.equal(adjusted[2],410);
});

test('头像自动尝试三次，只重试缺失项，成功图片在重试期间保留', async () => {
  const { view } = imageView();
  const delays = [];
  view.setTimeout = (callback, delay) => {
    if (delay < 8000) { delays.push(delay); queueMicrotask(callback); return null; }
    return setTimeout(callback, delay);
  };
  const calls = new Map();
  const loader = async id => {
    const count = (calls.get(id) || 0) + 1; calls.set(id, count);
    if (id === 2 && count < 3 || id === 3) throw new Error('offline');
    return 'data:image/png;base64,test';
  };
  const seen = [];
  const result = await loadBadgeImagesWithRetry([1, 2, 3, 1].map(masterId => ({masterId})), loader, view,
    (images, attempt) => seen.push({ids:[...images.keys()], attempt}));
  assert.deepEqual([...calls], [[1, 1], [2, 3], [3, 3]]);
  assert.deepEqual([...result.images.keys()], [1, 2]);
  assert.deepEqual(delays, [1000, 2000]);
  assert.ok(seen.filter(update => update.attempt > 1).every(update => update.ids.includes(1)));
  const retry = await loadBadgeImagesWithRetry([1, 2, 3].map(masterId => ({masterId})), async id => 'data:image/png;base64,test', view);
  assert.equal(retry.images.size, 3);
});

test('图片解码失败会清除下载缓存，重试获取新图片', async () => {
  const { view } = imageView();
  class Image {
    set src(source) { queueMicrotask(()=>source.endsWith('broken')?this.onerror?.():this.onload?.()); }
  }
  view.Image = Image;
  view.setTimeout = (callback, delay) => delay<8000 ? (queueMicrotask(callback), null) : setTimeout(callback, delay);
  let source = 'data:image/png;base64,broken', invalidations = 0, calls = 0;
  const loader = async () => { calls++; return source; };
  loader.invalidate = async id => { assert.equal(id, 144); invalidations++; source='data:image/png;base64,valid'; };
  const result = await loadBadgeImagesWithRetry([{masterId:144}],loader,view);
  assert.equal(result.images.size,1); assert.equal(calls,2); assert.equal(invalidations,1);
});

test('离开页面后停止后续自动重试', async () => {
  const { view } = imageView();
  let stopped = false, calls = 0;
  view.setTimeout = callback => { stopped=true; queueMicrotask(callback); return null; };
  const result = await loadBadgeImagesWithRetry([{masterId:1}],async()=>{calls++;throw new Error('offline');},view,()=>{},()=>stopped);
  assert.equal(calls,1); assert.equal(result.images.size,0);
});

test('正确形态失败时先显示本地同舰头像，重试成功替换且不把替代图缓存为正确形态',async()=>{
  const {view}=imageView();
  view.setTimeout=(callback,delay)=>delay<8000?(queueMicrotask(callback),null):setTimeout(callback,delay);
  let recover=false,seeded=false,calls=0;
  const loader=async id=>{
    assert.equal(id,999);assert.equal(seeded,true);calls++;
    if(!recover)throw new Error('offline');
    return 'data:image/png;base64,correct';
  };
  loader.local=async id=>id===158?'data:image/png;base64,fallback':null;
  const rows=[{masterId:999,portraitFallbacks:[{masterId:158,name:'川内改二'},{masterId:54,name:'川内'}]}];
  const first=await loadBadgeImagesWithRetry(rows,loader,view,(images,attempt,fallbacks)=>{
    if(images.has(999)&&fallbacks.has(999))seeded=true;
  });
  assert.equal(first.images.get(999).value,'data:image/png;base64,fallback');
  assert.equal(first.fallbacks.get(999).masterId,158);assert.equal(calls,3);
  recover=true;
  const retry=await loadBadgeImagesWithRetry(rows,loader,view);
  assert.equal(retry.images.get(999).value,'data:image/png;base64,correct');
  assert.equal(retry.fallbacks.size,0);assert.equal(calls,4);
});

test('自动重试成功时立即换回当前形态；缺少本地替代时可继续下载同舰早期形态',async()=>{
  const {view}=imageView();
  view.setTimeout=(callback,delay)=>delay<8000?(queueMicrotask(callback),null):setTimeout(callback,delay);
  let attempts=0;
  const loader=async()=>{if(++attempts<3)throw new Error('offline');return 'data:image/png;base64,correct';};
  loader.local=async id=>id===158?'data:image/png;base64,fallback':null;
  const recovered=await loadBadgeImagesWithRetry([{masterId:999,portraitFallbacks:[{masterId:158,name:'川内改二'}]}],loader,view);
  assert.equal(recovered.images.get(999).value,'data:image/png;base64,correct');assert.equal(recovered.fallbacks.size,0);
  const calls=[];
  const baseLoader=async id=>{calls.push(id);if(id!==54)throw new Error('offline');return 'data:image/png;base64,base';};
  const base=await loadBadgeImagesWithRetry([{masterId:999,portraitFallbacks:[{masterId:158,name:'川内改二'},{masterId:54,name:'川内'}]}],baseLoader,view);
  assert.deepEqual(calls,[999,999,999,158,54]);assert.equal(base.fallbacks.get(999).masterId,54);
});

test('已定位的头像小图保持居中裁切',()=>{
  const {portraitCrop}=require('../src/classic-badge');
  assert.deepEqual(portraitCrop({naturalWidth:165,naturalHeight:110}),[27.5,0,110,110]);
  assert.deepEqual(portraitCrop({naturalWidth:100,naturalHeight:200}),[0,50,100,100]);
});

test('游戏横条根据每个舰娘的偏移定位，缺少定位数据不生成错误头像',()=>{
  const {gamePortraitFrame}=require('../src/portrait');
  const image={naturalWidth:998,naturalHeight:182};
  assert.deepEqual(gamePortraitFrame(image,0.5),[88,3,264,176]);
  assert.deepEqual(gamePortraitFrame(image,2),[352,3,264,176]);
  assert.deepEqual(gamePortraitFrame(image,10),[734,3,264,176]);
  assert.throws(()=>gamePortraitFrame(image,undefined),/定位数据/);
});
