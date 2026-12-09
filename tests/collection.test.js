'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { createRoot } = require('react-dom/client');
const { JSDOM } = require('jsdom');
const { BadgeView } = require('../src/collection');

test('立绘默认关闭，显示后可关闭，跟随头像但没有舰娘时也不会崩溃', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const previousWindow = global.window, previousDocument = global.document;
  const previousActEnvironment = global.IS_REACT_ACT_ENVIRONMENT;
  global.window = dom.window; global.document = dom.window.document;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const draws = [], requests = [];
  class TestImage {
    naturalWidth = 200;
    naturalHeight = 1000;
    set src(value) { this.source = value; queueMicrotask(() => this.onload?.()); }
  }
  dom.window.Image = TestImage;
  dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, {
    get: (target, name) => name === 'drawImage' ? image => draws.push(image.source)
      : name === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {},
  });
  const root = createRoot(document.getElementById('root'));
  const loadAvatar = async () => null;
  loadAvatar.characterFull = async (...args) => { requests.push(args); return 'portrait'; };
  const props = { rows: [], basic: {}, loadAvatar, loadFurniture: async () => 'furniture',
    ownedShips: [{ instanceId: 1, masterId: 118, name: '舰娘', level: 99 }] };
  const select = async value => {
    await React.act(async () => {
      const input = document.querySelector('[aria-label="立绘舰娘"]');
      input.value = value;
      input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
  };
  try {
    await React.act(async () => root.render(React.createElement(BadgeView, props)));
    assert.equal(document.querySelector('[aria-label="立绘舰娘"]').value, 'none');
    assert.equal(requests.length, 0);
    await select('ship-1');
    assert.deepEqual(requests, [[118, true]]);
    assert.ok(draws.includes('portrait'));
    draws.length = 0;
    await select('none');
    assert.ok(!draws.includes('portrait'));
    assert.equal(requests.length, 1);
    await React.act(async () => root.render(React.createElement(BadgeView, { ...props, ownedShips: [] })));
    await select('auto');
    assert.equal(requests.length, 1);
    assert.ok(!document.body.textContent.includes('立绘加载中'));
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
    global.window = previousWindow; global.document = previousDocument;
    global.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  }
});
