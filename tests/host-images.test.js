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
test('公开头像缺失时只请求同一形态的游戏图片，不替换为初始或一改', async () => {
  const requested = [];
  const loader = createAvatarLoader(() => 'https://game.example/144.png', 'game.example', {}, async url => {
    requested.push(url); return png;
  }, async url => {
    requested.push(url);
    throw new Error('not available');
  });
  assert.ok((await loader(144, 1)).startsWith('data:image/png;base64,'));
  assert.equal(requested.length, 2);
  assert.equal(requested[1], 'https://game.example/144.png');
  await assert.rejects(loader(1501), /ID无效/);
});
test('公开头像默认也使用宿主网络接口', async () => {
  const urls = [];
  const loader = createAvatarLoader(() => 'https://game.example/a.png', 'game.example', {}, async url => { urls.push(url); return png; });
  await loader(144);
  assert.equal(urls.length, 1);
  assert.match(urls[0], /raw\.githubusercontent\.com/);
});

test('解码失败后可清除内存和磁盘缓存，下一次获取会重新请求', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'poi-portraits-'));
  let calls = 0;
  const request = async () => { calls++; return png; };
  const loader = createAvatarLoader(() => 'https://game.example/a.png', 'game.example', {}, request, request, {cacheDir:directory});
  try {
    await loader(144); assert.equal(calls, 1);
    await loader.invalidate(144);
    await assert.rejects(fs.stat(path.join(directory,'144-v0.png')), {code:'ENOENT'});
    await loader(144); assert.equal(calls, 2);
  } finally { await fs.rm(directory, {recursive:true,force:true}); }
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
test('忽略旧版跨形态替代缓存，正确形态无法获取时明确失败，缓存不可写仍可显示', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'poi-portraits-'));
  let calls = 0;
  const thumbnail = async () => { calls++; throw new Error('offline'); };
  const freshLoader = cacheDir => {
    delete require.cache[require.resolve('../src/host-images')];
    return require('../src/host-images').createAvatarLoader(() => 'https://game.example/a.png', 'game.example', {}, thumbnail, thumbnail, { cacheDir });
  };
  try {
    await fs.writeFile(path.join(directory, '144-v0.fallback.png'), png);
    await assert.rejects(freshLoader(directory)(144, 1), /offline/);
    assert.equal(calls, 2);
    const blocked = path.join(directory, 'not-a-directory'); await fs.writeFile(blocked, 'x');
    const loader = createAvatarLoader(() => 'https://game.example/a.png', 'game.example', {}, async () => png, async () => png, { cacheDir: blocked });
    assert.match(await loader(144, 1), /^data:image\/png/);
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});
