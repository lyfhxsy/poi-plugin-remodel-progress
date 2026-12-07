'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAvatarLoader } = require('../src/host-images');
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);

test('图片请求使用注入的宿主网络接口，重复请求共享缓存', async () => {
  let requests = 0;
  const load = async () => { requests++; return png; };
  const loader = createAvatarLoader(() => 'https://game.example/image.png', 'game.example', {}, load, async () => { throw new Error('thumbnail unavailable'); });
  const [one, two] = await Promise.all([loader(144), loader(144)]);
  assert.equal(one, two);
  assert.ok(one.startsWith('data:image/png;base64,'));
  assert.equal(requests, 1);
});
test('失败和无效图片不会留在缓存中，重试能恢复', async () => {
  let requests = 0;
  const loader = createAvatarLoader(() => 'https://game.example/image.png', 'game.example', {}, async () => ++requests === 1 ? Buffer.from('error page') : png, async () => { throw new Error('thumbnail unavailable'); });
  await assert.rejects(loader(144), /有效PNG/);
  assert.ok((await loader(144)).startsWith('data:image/png;base64,'));
  assert.equal(requests, 2);
});
test('不使用非预期的图片协议', async () => {
  const loader = createAvatarLoader(() => 'javascript:unexpected', 'game.example', {}, () => assert.fail('不应发起请求'));
  await assert.rejects(loader(144), /可用的头像资源/);
});
test('缓存未命中时可用公开头像；新改二头像缺失时回退同舰娘初始头像', async () => {
  const requested = [];
  const loader = createAvatarLoader(() => 'https://game.example/image.png', 'game.example', {}, () => assert.fail('无需访问游戏服务器'), async url => {
    requested.push(url);
    if (url.endsWith('/144.png')) throw new Error('not available');
    return png;
  });
  assert.ok((await loader(144, 1)).startsWith('data:image/png;base64,'));
  assert.equal(requested.length, 2);
  assert.ok(requested[1].endsWith('/1.png'));
  await assert.rejects(loader(1501), /ID无效/);
});
