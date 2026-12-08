'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadBadgeImages, collectionGroups } = require('../src/badge');
function imageView() {
  let decoded = 0;
  class Image {
    set src(value) { this.value = value; decoded++; queueMicrotask(() => this.onload?.()); }
  }
  return { view: { Image, setTimeout, clearTimeout }, count: () => decoded };
}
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

test('游戏长条头像裁到左侧脸部，普通缩略图和上传图片保持居中裁切',()=>{
  const {portraitCrop}=require('../src/classic-badge');
  assert.deepEqual(portraitCrop({naturalWidth:998,naturalHeight:182}),[145.6,0,182,182]);
  assert.deepEqual(portraitCrop({naturalWidth:165,naturalHeight:110}),[27.5,0,110,110]);
  assert.deepEqual(portraitCrop({naturalWidth:100,naturalHeight:200}),[0,50,100,100]);
});
