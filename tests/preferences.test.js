'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createIgnoreStore, normalizeIds, readIgnoreState } = require('../src/preferences');
const { buildGraph, analyze, filterRows } = require('../src/core');
const { master, ships, types } = require('./fixtures');

test('忽略名单按提督保存，重新读取可恢复且不同提督互不影响', () => {
  const data = new Map();
  const config = { get: (key, fallback) => data.get(key) ?? fallback, set: (key, value) => data.set(key, value) };
  createIgnoreStore(config).save('admiral-a', [1, 3]);
  assert.deepEqual(createIgnoreStore(config).load('admiral-a'), [1, 3]);
  assert.deepEqual(createIgnoreStore(config).load('admiral-b'), []);
  createIgnoreStore(config).save('admiral-a', [3]);
  assert.deepEqual(createIgnoreStore(config).load('admiral-a'), [3]);
  assert.throws(() => createIgnoreStore(config).save('', [1]), /提督信息/);
});
test('忽略设置校验持有编号，并向界面报告存储异常', () => {
  assert.deepEqual(normalizeIds([1, '1', '3', 0, -1, null, 'bad', 2.5]), [1, 3]);
  assert.deepEqual(normalizeIds({ broken: true }), []);
  const failing = createIgnoreStore({ get() { throw new Error('read failed'); }, set() { throw new Error('write failed'); } });
  assert.match(readIgnoreState(failing, 'a').error, /read failed/);
  assert.throws(() => failing.save('a', [1]), /write failed/);
});
test('忽略只针对一艘船：普通筛选隐藏、已忽略筛选可恢复，原改造状态保留', () => {
  const rows = analyze(ships, buildGraph(master), types).map(row => ({ ...row, ignored: row.instanceId === 1 }));
  assert.equal(filterRows(rows, { status: 'all' }).length, ships.length - 1);
  assert.equal(filterRows(rows, { query: '甲', status: 'all' }).length, 2);
  assert.equal(filterRows(rows, { status: 'ready' }).some(row => row.instanceId === 1), false);
  const ignored = filterRows(rows, { status: 'ignored' });
  assert.equal(ignored.length, 1);
  assert.equal(ignored[0].instanceId, 1);
  assert.equal(ignored[0].status, 'ready');
  assert.equal(filterRows(rows, { status: 'ignored', typeId: '11' }).length, 0);
});
