'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildInventory, requirementsFor, buildUpgradeIndex, finalRequirementsFor, requirementsDiffer } = require('../src/materials');
const { buildGraph } = require('../src/core');
test('下一步需求精确匹配方向，库存等于需求为足够，缺一件为不足', () => {
  const table = { 1: { toId: 2, blueprint: 2, newarm: 3, devmat: 20, torch: 4, ammo: 999, steel: 999 } };
  const inventory = buildInventory({ useitems: { 58: { api_count: 2 }, 94: { api_count: 2 } }, resources: [1, 2, 3, 4, 4, 0, 19] });
  const result = requirementsFor(1, 2, inventory, table);
  assert.deepEqual(result.items.map(x => [x.key, x.owned, x.needed, x.enough]), [
    ['blueprint', 2, 2, true], ['newarm', 2, 3, false], ['devmat', 19, 20, false], ['torch', 4, 4, true],
  ]);
  assert.equal(requirementsFor(1, 3, inventory, table).known, false);
  assert.equal(requirementsFor(3, 1, inventory, table).known, false);
});
test('库存未到达不误报缺少，已到达的道具表中没有某件则为零', () => {
  const table = { 1: { toId: 2, blueprint: 1, factory: 2 } };
  assert.equal(requirementsFor(1, 2, buildInventory(), table).items[0].enough, null);
  const items = requirementsFor(1, 2, buildInventory({ useitems: { 58: { api_count: 3 } } }), table).items;
  assert.equal(items[1].owned, 0); assert.equal(items[1].enough, false);
  assert.deepEqual(requirementsFor(1, 2, buildInventory(), { 1: { toId: 2 } }), { known: true, items: [] });
});
test('有库存优先、零库存其次、未知最后；部分持有仍标不足，同组保留原顺序', () => {
  const table = { 1: { toId: 2, blueprint: 1, report: 3, catapult: 1, newarm: 5, devmat: 20 } };
  const inventory = buildInventory({ useitems: { 78: { api_count: 1 }, 94: { api_count: 8 } } });
  const items = requirementsFor(1, 2, inventory, table).items;
  assert.deepEqual(items.map(x => x.key), ['report', 'newarm', 'blueprint', 'catapult', 'devmat']);
  assert.equal(items[0].enough, false);
  assert.equal(items[1].enough, true);
  assert.equal(items[4].enough, null);
});
test('消耗装备检查星级、锁定及装备中状态，不混入改造奖励', () => {
  const table = { 1: { toId: 2, equipCost: [{ name: '熟练瞭望员(★MAX)', n: 2 }] } };
  const inventory = buildInventory({ equips: [
    { api_id: 1, api_slotitem_id: 129, api_level: 10 },
    { api_id: 2, api_slotitem_id: 129, api_level: 9 },
    { api_id: 3, api_slotitem_id: 129, api_level: 10, api_locked: 1 },
    { api_id: 4, api_slotitem_id: 129, api_level: 10 },
    { api_id: 5, api_slotitem_id: 129, api_level: 10 },
  ], ships: [{ api_slot: [4], api_slot_ex: 5 }] });
  const item = requirementsFor(1, 2, inventory, table).items[0];
  assert.equal(item.owned, 1); assert.equal(item.enough, false);
});
test('真实快照按改造前后 ID 查找多段需求，循环只取当前这一步', () => {
  const inv = buildInventory();
  const yamato = requirementsFor(136, 911, inv);
  assert.equal(yamato.known, true);
  assert.equal(yamato.items.find(x => x.key === 'blueprint').needed, 3);
  assert.equal(yamato.items.find(x => x.equipment).needed, 2);
  const conversion = requirementsFor(911, 916, inv);
  assert.equal(conversion.known, true);
  assert.equal(conversion.items.some(x => x.key === 'blueprint'), false);
  assert.equal(requirementsFor(1, 254, inv).items.length, 0);
});
test('游戏值覆盖 Wiki 的已提供字段，兵装与炮熕分开，不把字段缺失当成零', () => {
  const table = { 1: { toId: 2, blueprint: 9, report: 2, newarm: 9, gunmat: 3, factory: 4 } };
  const upgrades = buildUpgradeIndex([{ api_current_ship_id: 1, api_id: 2, api_drawing_count: 1, api_report_count: 0, api_arms_mat_count: 2 }]);
  const result = requirementsFor(1, 2, buildInventory(), table, upgrades);
  assert.equal(result.items.find(x => x.key === 'blueprint').needed, 1);
  assert.equal(result.items.find(x => x.key === 'newarm').needed, 2);
  assert.equal(result.items.find(x => x.key === 'gunmat').needed, 3);
  assert.equal(result.items.find(x => x.key === 'factory').needed, 4);
  assert.equal(result.items.some(x => x.key === 'report'), false);
});
test('新改造没有 Wiki 记录仍显示游戏已知需求，并明确尚有未补齐的数据', () => {
  const upgrades = buildUpgradeIndex([
    { api_current_ship_id: 1, api_id: 2, api_drawing_count: 2 },
    { api_current_ship_id: 2, api_id: 1, api_drawing_count: 0 },
  ]);
  const result = requirementsFor(1, 2, buildInventory(), {}, upgrades);
  assert.equal(result.known, true); assert.equal(result.incomplete, true);
  assert.equal(result.items[0].needed, 2);
  assert.equal(requirementsFor(2, 1, buildInventory(), {}, upgrades).items.length, 0);
});
test('官方高压缶数量覆盖 Wiki，不重复计算，未知物品保持未知', () => {
  const table = { 1: { toId: 2, equipCost: [{ name: '新型高温高压锅炉', n: 9 }], unknownCosts: ['新材料x2'] } };
  const upgrades = buildUpgradeIndex([{ api_current_ship_id: 1, api_id: 2, api_boiler_count: 2 }]);
  const result = requirementsFor(1, 2, buildInventory(), table, upgrades);
  assert.equal(result.items.filter(x => x.equipment).length, 1);
  assert.equal(result.items.find(x => x.equipment).needed, 2);
  assert.equal(result.incomplete, true);
  assert.equal(result.items.find(x => x.needed === null).enough, null);
});
test('下一步不需要物品时，最终合计仍包含后续需求；相同物品累加但库存不重复相加', () => {
  const graph = buildGraph([
    { api_id: 1, api_aftershipid: '2' }, { api_id: 2, api_aftershipid: '3' },
    { api_id: 3, api_aftershipid: '4' }, { api_id: 4, api_aftershipid: '0' },
  ]);
  const table = { 1: { toId: 2 }, 2: { toId: 3, blueprint: 2, report: 1 }, 3: { toId: 4, blueprint: 3 } };
  const inv = buildInventory({ useitems: { 58: { api_count: 4 }, 78: { api_count: 1 } } });
  const next = requirementsFor(1, 2, inv, table);
  const total = finalRequirementsFor(1, graph, inv, table);
  assert.equal(next.items.length, 0);
  assert.deepEqual(total.items.map(i => [i.key, i.needed, i.owned, i.enough]), [['blueprint', 5, 4, false], ['report', 1, 1, true]]);
  assert.equal(requirementsDiffer(next, total), true);
  assert.equal(requirementsDiffer(requirementsFor(3, 4, inv, table), finalRequirementsFor(3, graph, inv, table)), false);
  assert.deepEqual(finalRequirementsFor(4, graph, inv, table), { known: true, items: [] });
});
test('最终合计只算进入循环前的必要改造，不把可选形态转换或循环反复累计', () => {
  const graph = buildGraph([
    { api_id: 1, api_aftershipid: '2', api_afterlv: 70 },
    { api_id: 2, api_aftershipid: '3', api_afterlv: 80 },
    { api_id: 3, api_aftershipid: '2', api_afterlv: 90 },
  ]);
  const table = { 1: { toId: 2, blueprint: 1 }, 2: { toId: 3, factory: 3 }, 3: { toId: 2, torch: 20 } };
  const inv = buildInventory();
  assert.deepEqual(finalRequirementsFor(1, graph, inv, table).items.map(i => [i.key, i.needed]), [['blueprint', 1]]);
  assert.deepEqual(finalRequirementsFor(2, graph, inv, table), { known: true, items: [] });
});
test('后续需求或改造链缺失时保留已知合计，并标为不完整', () => {
  const graph = buildGraph([{ api_id: 1, api_aftershipid: '2' }, { api_id: 2, api_aftershipid: '3' }]);
  const table = { 1: { toId: 2, blueprint: 1 } };
  const total = finalRequirementsFor(1, graph, buildInventory(), table);
  assert.equal(total.incomplete, true); assert.equal(total.items[0].needed, 1);
  assert.equal(finalRequirementsFor(9, graph, buildInventory(), table).known, false);
});
test('跨阶段消耗同种装备时累加需要数量，保留一份可用库存', () => {
  const graph = buildGraph([{ api_id: 1, api_aftershipid: '2' }, { api_id: 2, api_aftershipid: '3' }, { api_id: 3, api_aftershipid: '0' }]);
  const cost = [{ name: '熟练瞭望员(★MAX)', n: 1 }];
  const table = { 1: { toId: 2, equipCost: cost }, 2: { toId: 3, equipCost: cost } };
  const inv = buildInventory({ equips: [{ api_id: 8, api_slotitem_id: 129, api_level: 10 }] });
  const total = finalRequirementsFor(1, graph, inv, table);
  assert.equal(total.items.length, 1); assert.equal(total.items[0].needed, 2);
  assert.equal(total.items[0].owned, 1); assert.equal(total.items[0].enough, false);
});
