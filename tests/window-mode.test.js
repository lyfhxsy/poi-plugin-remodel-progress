'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { prepareLargeWindow, returnToNativePanel, PLUGIN_ID } = require('../src/window-mode');
const { createIgnoreStore } = require('../src/preferences');

test('大窗尺寸适合屏幕，保留位置；不修改默认侧栏模式', () => {
  const writes = new Map();
  const config = { get: () => ({ x: 70, y: 80, width: 600, height: 500 }), set: (key, value) => writes.set(key, value) };
  const remote = { screen: { getDisplayMatching: () => ({ workArea: { width: 1920, height: 1080 } }) }, getCurrentWindow: () => ({ getBounds: () => ({}) }) };
  prepareLargeWindow(config, remote);
  assert.deepEqual(writes.get(`plugin.${PLUGIN_ID}.bounds`), { x: 70, y: 80, width: 1200, height: 800 });
  assert.equal(writes.has(`poi.plugin.windowmode.${PLUGIN_ID}`), false);
  remote.screen.getDisplayMatching = () => ({ workArea: { width: 900, height: 700 } });
  prepareLargeWindow(config, remote);
  assert.equal(writes.get(`plugin.${PLUGIN_ID}.bounds`).width, 852);
  assert.equal(writes.get(`plugin.${PLUGIN_ID}.bounds`).height, 652);
});
test('从宿主独立窗口模式返回时选择本插件侧栏并聚焦主窗口', () => {
  const writes = [], actions = [], focused = [];
  returnToNativePanel({ set: (...args) => writes.push(args) }, { getCurrentWindow: () => ({ show: () => focused.push('show'), focus: () => focused.push('focus') }) }, action => actions.push(action));
  assert.deepEqual(writes, [[`poi.plugin.windowmode.${PLUGIN_ID}`, false]]);
  assert.equal(actions[0].tabInfo.activePluginName, PLUGIN_ID);
  assert.deepEqual(focused, ['show', 'focus']);
});
test('侧栏与大窗通过配置变更同步忽略名单，关闭后清理订阅', () => {
  const config = new EventEmitter();
  const values = new Map();
  config.get = (key, fallback) => values.get(key) || fallback;
  config.set = (key, value) => { values.set(key, value); config.emit('config.set', key, value); };
  const side = createIgnoreStore(config), large = createIgnoreStore(config);
  let changed = 0;
  const unsubscribe = side.subscribe('account-a', () => { changed++; });
  large.save('account-a', [42]);
  assert.equal(changed, 1);
  assert.deepEqual(side.load('account-a'), [42]);
  large.save('account-b', [43]);
  assert.equal(changed, 1);
  unsubscribe(); large.save('account-a', []);
  assert.equal(changed, 1);
  assert.equal(config.listenerCount('config.set'), 0);
});
