'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildGraph, analyze, inspectShip, filterRows, buildBadgeRows, summarizeBadge, isFinal } = require('../src/core');
const { master, ships, types, ship, form } = require('./fixtures');
const graph = buildGraph(master);

test('下次改造：等于要求即达标，低一级仍需练级，材料不参与', () => {
  assert.equal(inspectShip(ship(1, 1, 20), graph).status, 'ready');
  assert.equal(inspectShip(ship(1, 1, 19), graph).status, 'leveling');
});
test('循环最高要求使用完整循环，不受入口或当前边影响；90级边界', () => {
  assert.equal(graph.cycles.get(11).threshold, 90);
  assert.equal(inspectShip(ship(1, 11, 89), graph).status, 'ready');
  assert.equal(inspectShip(ship(1, 11, 90), graph).status, 'cycle_final');
  assert.equal(inspectShip(ship(1, 12, 90), graph).status, 'cycle_final');
  assert.equal(inspectShip(ship(1, 10, 99), graph).status, 'ready');
});
test('没有环外起点、同名的三形态循环仍能识别', () => {
  assert.equal(new Set([30, 31, 32].map(id => graph.familyById.get(id))).size, 1);
  assert.equal(inspectShip(ship(1, 30, 60), graph).status, 'cycle_final');
});
test('清单逐艘保留重复船，排除已完成循环的可选转换', () => {
  const rows = analyze(ships, graph, types);
  assert.equal(rows.length, 6);
  assert.equal(filterRows(rows, { query: '甲', status: 'all' }).length, 3);
  assert.deepEqual(filterRows(rows, { status: 'ready' }).map(row => row.instanceId), [1, 3, 5]);
  assert.equal(filterRows(rows, { lockedOnly: true }).length, 5);
  assert.equal(filterRows(rows, { typeId: '11' }).length, 2);
});

test('改造清单搜索兼容简繁舰名，读音、全角编号和英文大小写仍可搜索',()=>{
  const g=buildGraph([form(101,'時雨改三',0,0,1),form(102,'龍鳳改二',0,0,2),form(103,'Johnston',0,0,3)]);
  g.master.get(101).api_yomi='しぐれ';
  const rows=analyze([ship(123,101,99),ship(124,102,90),ship(125,103,80)],g,types);
  for(const [query,id] of [['时雨',123],['時雨',123],['しぐれ',123],['１２３',123],['龙凤',124],['JOHNSTON',125]]){
    assert.deepEqual(filterRows(rows,{query,status:'all'}).map(row=>row.instanceId),[id]);
  }
});
test('名片从所有已开放改二的系列生成，未持有也计入；只有一改的系列排除', () => {
  const rows = buildBadgeRows(ships, graph, types);
  assert.equal(rows.length, 3);
  assert.equal(rows.find(row => row.familyId === 147).completed, false);
  assert.equal(rows.some(row => row.name === '丙'), false);
  assert.deepEqual(summarizeBadge(rows), { total: 3, completed: 2, percent: 67 });
});
test('名片达到改二即点亮：不要求最终形态、循环等级或最高等级重复船', () => {
  const owned = [ship(1, 1, 175), ship(2, 3, 60), ship(3, 11, 85)];
  const badges = buildBadgeRows(owned, graph, types);
  assert.equal(badges.find(row => row.name === '甲').completed, true);
  assert.equal(badges.find(row => row.name === '乙').completed, true);
  assert.equal(isFinal(inspectShip(owned[1], graph)), false);
  assert.equal(isFinal(inspectShip(owned[2], graph)), false);
  assert.equal(buildBadgeRows([ship(1, 1, 175)], graph, types)[0].completed, false);
});
test('外舰同等改造与普通特殊终点分开识别', () => {
  const g = buildGraph([...master, form(436, '呂500', 0, 0, 7001), form(581, '日進甲', 0, 0, 8003)]);
  const badges = buildBadgeRows([ship(1, 147, 70)], g, types);
  assert.equal(badges.find(row => row.masterId === 147).completed, true);
  assert.equal(badges.some(row => [436, 581].includes(row.masterId)), false);
});

test('名片使用实际持有的最高改造阶段，低等级改三优先于高等级改二', () => {
  const g = buildGraph([
    form(101, '测试', 102, 20, 1), form(102, '测试改', 103, 70, 2),
    form(103, '测试改二', 104, 90, 3), form(104, '测试改三', 105, 99, 4),
    form(105, '测试改四', 0, 0, 5),
  ]);
  const badge = owned => buildBadgeRows(owned, g, types)[0];
  assert.equal(badge([ship(1, 102, 175)]).completed, false);
  assert.equal(badge([ship(1, 103, 175)]).masterId, 103);
  assert.equal(badge([ship(1, 103, 175), ship(2, 104, 90)]).masterId, 104);
  assert.equal(badge([ship(1, 104, 175), ship(2, 105, 100)]).masterId, 105);
  assert.equal(badge([ship(1, 104, 100)]).targetName, '测试改三');
});

test('循环形态只选实际持有的形态，同阶段按等级和持有编号稳定选择', () => {
  const g = buildGraph([
    form(101, '测试', 102, 70, 1), form(102, '测试改二', 103, 80, 2),
    form(103, '测试改二甲', 102, 80, 3),
  ]);
  const badge = owned => buildBadgeRows(owned, g, types)[0];
  assert.equal(badge([ship(1, 103, 99)]).masterId, 103);
  assert.equal(badge([ship(1, 102, 90), ship(2, 103, 99)]).masterId, 103);
  assert.equal(badge([ship(2, 102, 99), ship(1, 103, 99)]).masterId, 103);
});
test('缺失目标、等级和空主数据安全显示待确认，不误报最终改造', () => {
  assert.equal(inspectShip(ship(1, 40, 99), graph).status, 'unknown');
  assert.equal(inspectShip(ship(1, 999, 99), graph).status, 'unknown');
  assert.equal(inspectShip(ship(1, 4, 0), graph).status, 'unknown');
  const g = buildGraph([form(1, '甲', 2, null, 1), form(2, '乙', 1, 20, 2)]);
  assert.equal(inspectShip(ship(1, 2, 99), g).status, 'unknown');
  assert.equal(graph.master.has(1501), false);
  assert.deepEqual(buildBadgeRows({}, buildGraph({})), []);
});
