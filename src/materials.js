'use strict';
// Wiki snapshot and MIT attribution are included in src/data.
const DATA = require('./data/remodel-items.json');
const DEFINITIONS = [
  ['blueprint', '改装设计图', 'item', 58],
  ['report', '战斗详报', 'item', 78],
  ['catapult', '试制甲板弹射器', 'item', 65],
  ['gunmat', '新型炮熕兵装资材', 'item', 75],
  ['airmat', '新型航空兵装资材', 'item', 77],
  ['newarm', '新型兵装资材', 'item', 94],
  ['overseas', '海外舰最新技术', 'item', 100],
  ['factory', '工厂资源', 'item', 104],
  ['devmat', '开发资材', 'resource', 6],
  ['torch', '高速建造材', 'resource', 4],
  ['revmat', '改修资材', 'resource', 7],
];
const EQUIPMENT = [
  { id: 129, names: ['熟练瞭望员', '熟練見張員'] },
  { id: 28, names: ['21号对空电探', '21号対空電探'] },
  { id: 29, names: ['22号对水上电探', '22号対水上電探'] },
  { id: 87, names: ['新型高温高压锅炉', '新型高温高压缶', '新型高温高圧缶'] },
];
function buildInventory({ useitems, resources, equips, ships } = {}) {
  const equipped = new Set(Object.values(ships || {}).flatMap(ship => [...(ship.api_slot || []), ship.api_slot_ex]).filter(id => id > 0));
  return { useitems, resources, equips: equips == null ? null : Object.values(equips).filter(e => !e.api_locked && !equipped.has(e.api_id)) };
}
function equipmentOwned(name, inventory) {
  if (!inventory.equips) return null;
  const definition = EQUIPMENT.find(e => e.names.some(alias => name.startsWith(alias)));
  if (!definition) return null;
  const stars = name.includes('★MAX') ? 10 : Number(name.match(/★\+?(\d+)/)?.[1] || 0);
  return inventory.equips.filter(e => Number(e.api_slotitem_id) === definition.id && Number(e.api_level || 0) >= stars).length;
}
const GAME_FIELDS = {
  blueprint: 'api_drawing_count', report: 'api_report_count', catapult: 'api_catapult_count',
  airmat: 'api_aviation_mat_count', newarm: 'api_arms_mat_count', overseas: 'api_tech_count',
};
function buildUpgradeIndex(upgrades) {
  return new Map((upgrades || []).map(row => [`${Number(row.api_current_ship_id)}-${Number(row.api_id)}`, row]));
}
function requirementsFor(fromId, toId, inventory, table = DATA.ships, upgrades) {
  const candidate = table[`${fromId}-${toId}`] || table[fromId];
  const wiki = candidate && Number(candidate.toId) === Number(toId) ? candidate : null;
  const official = upgrades?.get(`${fromId}-${toId}`);
  // Missing or outdated edges must not be presented as requiring no items.
  if (!wiki && !official) return { known: false, items: [] };
  const step = { ...wiki };
  for (const [key, field] of Object.entries(GAME_FIELDS)) {
    if (official?.[field] !== undefined) step[key] = official[field];
  }
  const items = DEFINITIONS.filter(([key]) => step[key] > 0).map(([key, name, kind, id]) => {
    const owned = kind === 'resource' ? inventory.resources?.[id] ?? null
      : inventory.useitems && Object.keys(inventory.useitems).length ? inventory.useitems[id]?.api_count ?? 0 : null;
    return { key, name, needed: step[key], owned };
  });
  let equipment = step.equipCost || [];
  if (official?.api_boiler_count !== undefined) {
    equipment = equipment.filter(e => !/新型高温高[圧压](缶|锅炉)/.test(e.name));
    if (official.api_boiler_count > 0) equipment = [...equipment, { name: '新型高温高圧缶', n: official.api_boiler_count }];
  }
  for (const [i, equip] of equipment.entries()) {
    items.push({ key: `equip-${i}`, name: equip.name, needed: equip.n, owned: equipmentOwned(equip.name, inventory), equipment: true });
  }
  for (const [i, name] of (step.unknownCosts || []).entries()) {
    items.push({ key: `unknown-${i}`, name, needed: null, owned: null });
  }
  const group = item => item.owned === null ? 2 : item.owned > 0 ? 0 : 1;
  return { known: true, ...(!wiki || wiki.partial || wiki.unknownCosts?.length ? { incomplete: true } : {}), items: items.map(item => ({ ...item, enough: item.owned === null ? null : item.owned >= item.needed }))
    .sort((a, b) => group(a) - group(b)) };
}
function finalRequirementsFor(fromId, graph, inventory, table, upgrades) {
  const totals = new Map(), seen = new Set();
  let current = fromId, incomplete = false;
  while (!seen.has(current)) {
    seen.add(current);
    // Once in a cycle, completion only requires leveling. Form switches are optional.
    if (graph.cycles.has(current)) break;
    const form = graph.master.get(current);
    if (!form) { incomplete = true; break; }
    const next = Number(form.api_aftershipid);
    if (next === 0 && form.api_aftershipid !== null && form.api_aftershipid !== '') break;
    if (!Number.isSafeInteger(next) || next <= 0) { incomplete = true; break; }
    const step = requirementsFor(current, next, inventory, table, upgrades);
    incomplete ||= !step.known || !!step.incomplete;
    for (const item of step.items) {
      const key = item.equipment ? `equipment:${item.name}` : item.needed === null ? `unknown:${item.name}` : item.key;
      const previous = totals.get(key);
      if (previous && item.needed !== null) previous.needed += item.needed;
      else if (!previous) totals.set(key, { ...item, key });
    }
    current = next;
  }
  const group = item => item.owned === null ? 2 : item.owned > 0 ? 0 : 1;
  const items = [...totals.values()].map(item => ({ ...item, enough: item.owned === null ? null : item.owned >= item.needed }))
    .sort((a, b) => group(a) - group(b));
  return { known: !incomplete || items.length > 0, ...(incomplete ? { incomplete: true } : {}), items };
}
function requirementsDiffer(a, b) {
  const quantities = requirement => requirement.items.map(item => `${item.name}:${item.needed}`).sort().join('|');
  return a.known !== b.known || !!a.incomplete !== !!b.incomplete || quantities(a) !== quantities(b);
}
module.exports = { buildInventory, requirementsFor, buildUpgradeIndex, finalRequirementsFor, requirementsDiffer };
