'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseWiki, readRevision } = require('../src/wiki-data');
const { parseInWorker, requestJSON } = require('../src/host-material-source');
const { EventEmitter } = require('node:events');
const LUA = `local d = {}\nd.shipDataTb = {
 ["001"] = { ["ID"] = 80, ["改造"] = { ["等级"] = 50, ["改造后"] = "001a", ["图纸"] = "改装设计图x2 新型兵装资材x3 熟练瞭望员(★MAX)x1" } },
 ["001a"] = { ["ID"] = 275, ["改造"] = { ["等级"] = 80, ["改造后"] = "missing", ["图纸"] = "工厂资源x4 未知材料x2" } },
}`;
test('按图鉴号映射 API ID，保留星级和未知材料，缺目标用游戏后继补齐', () => {
  const ships = parseWiki(LUA, { 275: 541 });
  assert.equal(ships['80-275'].blueprint, 2);
  assert.equal(ships['80-275'].newarm, 3);
  assert.deepEqual(ships['80-275'].equipCost, [{ name: '熟练瞭望员(★MAX)', n: 1 }]);
  assert.equal(ships['275-541'].factory, 4);
  assert.equal(ships['275-541'].partial, true);
  assert.deepEqual(ships['275-541'].unknownCosts, ['未知材料x2']);
  assert.equal(parseWiki(LUA)['275-541'], undefined);
});
test('Wiki 缺少目标时用游戏后继补方向，但明确标记材料记录不完整', () => {
  const ships = parseWiki(LUA, { 275: 541 });
  const requirements = require('../src/materials').requirementsFor(275, 541, { resources: {}, useitems: {} }, ships);
  assert.equal(requirements.known, true);
  assert.equal(requirements.incomplete, true);
  assert.equal(requirements.items.find(item => item.key === 'factory').needed, 4);
});
test('只解析数据，不执行 Lua 表达式，格式变化或空正文不能覆盖缓存', () => {
  assert.throws(() => parseWiki('return os.execute("bad")'), /未解析/);
  assert.throws(() => parseWiki(LUA.replace('80,', 'os.execute("bad"),')), /不支持/);
  assert.throws(() => parseWiki(LUA.replace('改装设计图x2', '改装设计图x9999999999999')), /数量异常/);
  assert.equal(parseWiki(LUA.replace('改装设计图x2', '__proto__x2'))['80-275'].unknownCosts[0], '__proto__x2');
  assert.equal(parseWiki(LUA.replace('["ID"] = 80,', '--[[ comment } ]]\n ["unused"] = nil, ["ID"] = 80,'))['80-275'].blueprint, 2);
});
test('适配 Wiki 旧版及 slots 正文格式，拒绝缺失页面和错误响应', () => {
  const data = { query: { pages: [{ revisions: [{ revid: 1, timestamp: 'today', content: LUA }] }] } };
  assert.equal(readRevision(data, true).text, LUA);
  data.query.pages[0].revisions[0] = { revid: 2, slots: { main: { '*': LUA } } };
  assert.equal(readRevision(data, true).text, LUA);
  assert.throws(() => readRevision({ error: { info: 'denied' } }), /denied/);
  assert.throws(() => readRevision({ query: { pages: [{ missing: true }] } }), /不完整/);
});
test('真实工作线程可解析正文并回传结果，坏数据不会挂起线程', async () => {
  assert.equal((await parseInWorker(LUA, {}))['80-275'].blueprint, 2);
  await assert.rejects(parseInWorker('bad', {}), /未解析/);
});
test('Electron 网络请求正常解析，并对状态码、坏 JSON 和超大响应报错', async () => {
  function netFor(status, body) {
    return { request() {
      const request = new EventEmitter(); request.abort = () => {};
      request.end = () => queueMicrotask(() => {
        const response = new EventEmitter(); response.statusCode = status;
        request.emit('response', response);
        response.emit('data', Buffer.from(body)); response.emit('end');
      }); return request;
    } };
  }
  assert.deepEqual(await requestJSON(netFor(200, '{"ok":true}'), 'url'), { ok: true });
  await assert.rejects(requestJSON(netFor(503, '{}'), 'url'), /503/);
  await assert.rejects(requestJSON(netFor(200, 'bad'), 'url'), SyntaxError);
  await assert.rejects(requestJSON(netFor(200, 'x'.repeat(4 * 1024 * 1024 + 1)), 'url'), /大小限制/);
});
