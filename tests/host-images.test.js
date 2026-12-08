'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAvatarLoader } = require('../src/host-images');
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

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
test('公开头像默认也使用宿主网络接口', async () => {
  const urls = [];
  const loader = createAvatarLoader(() => 'https://game.example/a.png', 'game.example', {}, async url => { urls.push(url); return png; });
  await loader(144);
  assert.equal(urls.length, 1);
  assert.match(urls[0], /raw\.githubusercontent\.com/);
});
test('磁盘缓存跨加载器恢复，图片版本变化更新，损坏的缓存重新获取', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'poi-portraits-'));
  let calls = 0;
  const request = async () => { calls++; return png; };
  const freshLoader = version => {
    delete require.cache[require.resolve('../src/host-images')];
    return require('../src/host-images').createAvatarLoader(() => 'https://game.example/a.png', 'game.example', { 144: { api_version: [version] } }, request, request, { cacheDir: directory });
  };
  try {
    const first = await freshLoader('1')(144);
    assert.equal(calls, 1);
    assert.equal(await freshLoader('1')(144), first);
    assert.equal(calls, 1);
    await freshLoader('2')(144); assert.equal(calls, 2);
    await fs.writeFile(path.join(directory, '144-v2.png'), 'broken');
    await freshLoader('2')(144); assert.equal(calls, 3);
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});
test('替代头像落盘且一天后重试正式头像；图片缓存不可写也能显示', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'poi-portraits-'));
  let calls = 0;
  const thumbnail = async url => { calls++; if (url.endsWith('/144.png')) throw new Error('404'); return png; };
  const freshLoader = cacheDir => {
    delete require.cache[require.resolve('../src/host-images')];
    return require('../src/host-images').createAvatarLoader(() => 'https://game.example/a.png', 'game.example', {}, thumbnail, thumbnail, { cacheDir });
  };
  try {
    await freshLoader(directory)(144, 1); assert.equal(calls, 2);
    await freshLoader(directory)(144, 1); assert.equal(calls, 2);
    const file = path.join(directory, '144-v0.fallback.png'), yesterday = new Date(Date.now() - 2 * 86400000);
    await fs.utimes(file, yesterday, yesterday);
    await freshLoader(directory)(144, 1); assert.equal(calls, 4);
    const blocked = path.join(directory, 'not-a-directory'); await fs.writeFile(blocked, 'x');
    assert.match(await freshLoader(blocked)(144, 1), /^data:image\/png/);
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});
