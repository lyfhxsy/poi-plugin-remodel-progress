'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createMaterialSource, validCache } = require('../src/material-source');
const table = { '1-2': { fromId: 1, toId: 2, blueprint: 2 } };
const cached = { version: 1, revision: 10, ships: table };
const response = (revision, content) => ({ query: { pages: [{ revisions: [{ revid: revision, timestamp: 'today', ...(content ? { content } : {}) }] }] } });
function setup(overrides = {}) {
  const calls = [], saves = [], errors = [];
  const service = createMaterialSource({
    builtin: { 1: { fromId: 1, toId: 2, blueprint: 1 } },
    loadCache: async () => null,
    saveCache: async data => { saves.push(data); },
    requestJSON: async url => { calls.push(url); return response(11, url.includes('content') ? 'wiki' : null); },
    parse: async () => table,
    onError: error => errors.push(error.message),
    ...overrides,
  });
  return { service, calls, saves, errors };
}
test('启动即时提供内置数据，后台应用新数据并保存，重复启动不重复请求', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { service, saves } = setup({ loadCache: async () => { await gate; return null; } });
  const startup = service.start();
  assert.equal(service.getSnapshot().table['1-2'].blueprint, 1);
  release(); await startup;
  assert.equal(service.getSnapshot().table['1-2'].blueprint, 2);
  assert.equal(saves.length, 1); assert.equal(saves[0].revision, 11);
  await service.start(); assert.equal(saves.length, 1);
});
test('修订号未变化只检查元信息，不下载正文、不重新写缓存', async () => {
  let requests = 0;
  const { service, saves } = setup({ loadCache: async () => cached, requestJSON: async () => { requests++; return response(10); } });
  await service.start();
  assert.equal(requests, 1); assert.equal(saves.length, 0);
  assert.equal(service.getSnapshot().table['1-2'].blueprint, 2);
});
test('断网或正文解析失败时保留成功缓存，不写坏数据', async () => {
  for (const fail of ['network', 'parse']) {
    const options = { loadCache: async () => cached };
    if (fail === 'network') options.requestJSON = async () => { throw new Error('offline'); };
    else options.parse = async () => { throw new Error('format changed'); };
    const { service, saves, errors } = setup(options);
    await service.start();
    assert.equal(service.getSnapshot().table['1-2'].blueprint, 2);
    assert.equal(saves.length, 0); assert.equal(errors.length, 1);
  }
});
test('坏缓存被拒绝，订阅可取消；并发更新共享一个请求链', async () => {
  assert.equal(validCache({ ...cached, ships: { '1-2': { ...table['1-2'], blueprint: -1 } } }), false);
  assert.equal(validCache(cached), true);
  const { service, calls, errors } = setup({ loadCache: async () => ({ broken: true }) });
  let changes = 0; const off = service.subscribe(() => { changes++; });
  await Promise.all([service.start(), service.check(), service.check()]);
  assert.equal(calls.length, 2); assert.equal(errors.length, 1); assert.equal(changes, 1);
  off(); await service.check(); assert.equal(changes, 1);
});
test('新主数据出现未覆盖改造时，即使 Wiki 修订相同也尝试补齐，每种缺项仅检查一次', async () => {
  let contentRequests = 0;
  const { service } = setup({ loadCache: async () => cached,
    requestJSON: async url => { if (url.includes('content')) contentRequests++; return response(10, url.includes('content') ? 'wiki' : null); },
    parse: async (_, successors) => ({ ...table, '3-4': { fromId: 3, toId: successors[3], factory: 1 } }),
  });
  await service.start();
  const master = { 3: { api_id: 3, api_aftershipid: '4' } };
  service.observeMaster(master); await service.check();
  assert.equal(contentRequests, 1);
  assert.equal(service.getSnapshot().table['3-4'].factory, 1);
  service.observeMaster({ ...master });
  assert.equal(contentRequests, 1);
});
test('写缓存失败仍可使用本次下载的数据，错误可见于状态', async () => {
  const { service, errors } = setup({ saveCache: async () => { throw new Error('disk full'); } });
  await service.start();
  assert.equal(service.getSnapshot().table['1-2'].blueprint, 2);
  assert.match(service.getSnapshot().error, /disk full/); assert.equal(errors.length, 1);
});
