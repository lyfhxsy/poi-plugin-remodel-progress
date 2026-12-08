'use strict';
const { normalizeShipSearch } = require('./ship-search');
const PORTRAIT_FAMILIES = require('./data/portrait-families.json').map(family=>({...family,aliases:family.aliases.map(normalizeShipSearch)}));

const LABELS = {
  final: '已最终改造', cycle_final: '循环改造 · 已完成',
  ready: '等级已达标', leveling: '尚需练级', unknown: '数据待确认',
};
const values = data => Object.values(data || {}).filter(x => x && typeof x === 'object');
const positive = x => Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : 0;
const validLevel = x => x !== null && x !== '' && Number.isFinite(Number(x)) && Number(x) >= 0;
const isFinal = row => row.status === 'final' || row.status === 'cycle_final';

// The API describes a directed graph: each form has at most one next form.
// Connected components identify a ship family; only actual cycle members qualify.
function buildGraph(raw) {
  const master = new Map(values(raw).filter(x => positive(x.api_id) && Number(x.api_id) < 1500).map(x => [Number(x.api_id), x]));
  const neighbors = new Map([...master.keys()].map(id => [id, new Set()]));
  for (const [id, form] of master) {
    const next = positive(form.api_aftershipid);
    if (master.has(next)) { neighbors.get(id).add(next); neighbors.get(next).add(id); }
  }
  const families = new Map();
  const familyById = new Map();
  const cycles = new Map();
  for (const id of master.keys()) {
    if (familyById.has(id)) continue;
    const todo = [id], members = [];
    familyById.set(id, id);
    while (todo.length) {
      const current = todo.pop(); members.push(current);
      for (const neighbor of neighbors.get(current)) {
        if (!familyById.has(neighbor)) { familyById.set(neighbor, id); todo.push(neighbor); }
      }
    }
    const roots = members.filter(n => !members.some(m => positive(master.get(m).api_aftershipid) === n));
    const bySort = (a, b) => (positive(master.get(a).api_sort_id) || a) - (positive(master.get(b).api_sort_id) || b);
    const root = (roots.length ? roots : [...members]).sort(bySort)[0];
    members.forEach(n => familyById.set(n, root));
    families.set(root, { id: root, name: master.get(root).api_name, members });
  }
  // Walk each path once. A repeat within this walk identifies a cycle.
  const visited = new Set();
  for (const id of master.keys()) {
    const path = [], positions = new Map();
    let current = id;
    while (master.has(current) && !visited.has(current) && !positions.has(current)) {
      positions.set(current, path.length); path.push(current);
      current = positive(master.get(current).api_aftershipid);
    }
    if (positions.has(current)) {
      const members = path.slice(positions.get(current));
      const edges = members.map(n => master.get(n));
      const valid = edges.every(m => validLevel(m.api_afterlv));
      const threshold = valid ? Math.max(0, ...edges.map(m => Number(m.api_afterlv))) : null;
      const cycle = { members, threshold };
      members.forEach(n => cycles.set(n, cycle));
    }
    path.forEach(n => visited.add(n));
  }
  return { master, families, familyById, cycles, portraitFallbacksById:new Map() };
}

function portraitFallbackIds(id, graph) {
  if(graph.portraitFallbacksById.has(id))return graph.portraitFallbacksById.get(id);
  const form=graph.master.get(id),family=graph.families.get(graph.familyById.get(id));
  if(!form||!family)return [];
  const seen=new Set([id]),queue=[id],fallbacks=[];
  for(let cursor=0;cursor<queue.length;cursor++){
    for(const candidate of family.members){
      if(!seen.has(candidate)&&positive(graph.master.get(candidate).api_aftershipid)===queue[cursor]){
        seen.add(candidate);queue.push(candidate);fallbacks.push(candidate);
      }
    }
  }
  const name=normalizeShipSearch(form.api_name);
  const bundled=PORTRAIT_FAMILIES.find(item=>item.rootId===family.id)||PORTRAIT_FAMILIES.find(item=>item.aliases.some(alias=>name===alias||name.startsWith(alias+'改')||name.startsWith(alias+' ')));
  for(const candidate of [...(bundled?.portraitIds||[]),bundled?.rootId,family.id]){
    if(candidate&&!seen.has(candidate)){seen.add(candidate);fallbacks.push(candidate);}
  }
  graph.portraitFallbacksById.set(id,fallbacks);
  return fallbacks;
}

function inspectShip(ship, graph, types = {}) {
  const id = positive(ship.api_ship_id), form = graph.master.get(id);
  const level = positive(ship.api_lv);
  const row = {
    instanceId: positive(ship.api_id), masterId: id, level,
    locked: Number(ship.api_locked) === 1, name: form?.api_name || `未知舰娘 #${id}`,
    reading: form?.api_yomi || '', typeId: positive(form?.api_stype),
    type: types[form?.api_stype]?.api_name || '未知舰种',
    familyId: graph.familyById.get(id) || `unknown-${id}`,
    portraitFallbacks: portraitFallbackIds(id, graph).map(masterId=>({masterId,name:graph.master.get(masterId)?.api_name||`#${masterId}`})),
    status: 'unknown', nextId: 0, nextName: '', nextLevel: null, remaining: null,
    cycle: graph.cycles.get(id) || null, route: [], reason: '',
  };
  if (!form) { row.reason = '未收到此舰娘的主数据'; return row; }
  if (!level) { row.reason = '舰娘等级数据不完整'; return row; }
  let current = id;
  const seen = new Set();
  while (graph.master.has(current) && !seen.has(current)) {
    seen.add(current); const item = graph.master.get(current);
    row.route.push({ id: current, name: item.api_name, level: Number(item.api_afterlv) });
    current = positive(item.api_aftershipid);
  }
  const nextId = positive(form.api_aftershipid);
  if (form.api_aftershipid !== null && form.api_aftershipid !== '' && !nextId && Number(form.api_aftershipid) === 0) {
    row.status = 'final'; row.reason = '当前形态没有后续改造'; return row;
  }
  const next = graph.master.get(nextId);
  if (!next || !validLevel(form.api_afterlv)) {
    row.reason = '后续改造数据不完整'; return row;
  }
  row.nextId = nextId; row.nextName = next.api_name; row.nextLevel = Number(form.api_afterlv);
  row.remaining = Math.max(0, row.nextLevel - level);
  if (row.cycle && row.cycle.threshold === null) {
    row.reason = '循环改造等级数据不完整'; return row;
  }
  if (row.cycle && level >= row.cycle.threshold) {
    row.status = 'cycle_final'; row.reason = `已处于循环形态，Lv.${level} ≥ 循环最高要求 Lv.${row.cycle.threshold}`;
  } else {
    row.status = level >= row.nextLevel ? 'ready' : 'leveling';
    row.reason = row.cycle
      ? `循环完成需要 Lv.${row.cycle.threshold}；当前可切换至 ${row.nextName} 的要求为 Lv.${row.nextLevel}`
      : `下一形态 ${row.nextName}，需要 Lv.${row.nextLevel}`;
  }
  return row;
}

function analyze(ships, graph, types) { return values(ships).map(s => inspectShip(s, graph, types)); }

function familyRows(rows) {
  const groups = new Map();
  for (const row of rows) {
    const previous = groups.get(row.familyId);
    if (!previous || Number(isFinal(row)) > Number(isFinal(previous)) ||
      (isFinal(row) === isFinal(previous) && row.level > previous.level)) groups.set(row.familyId, row);
  }
  return [...groups.values()];
}

function filterRows(rows, options = {}) {
  const query = normalizeShipSearch((options.query || '').trim());
  let result = rows.filter(row => (!options.lockedOnly || row.locked) &&
    (!options.typeId || row.typeId === Number(options.typeId)) &&
    (options.status === 'ignored' ? row.ignored : options.includeIgnored || !row.ignored));
  if (options.unique) result = familyRows(result);
  result = result.filter(row => (!query || normalizeShipSearch(`${row.name} ${row.reading} ${row.instanceId}`).includes(query)) &&
    (!options.status || options.status === 'all' || options.status === 'ignored' ||
    (options.status === 'unfinished' ? !isFinal(row) && row.status !== 'unknown' :
      options.status === 'final' ? isFinal(row) :
      options.status === 'cycle' ? !!row.cycle : row.status === options.status)));
  const sorts = {
    level: (a, b) => b.level - a.level,
    remaining: (a, b) => (a.remaining ?? Infinity) - (b.remaining ?? Infinity),
    name: (a, b) => a.name.localeCompare(b.name, 'ja'),
    status: (a, b) => ['ready','leveling','unknown','cycle_final','final'].indexOf(a.status) - ['ready','leveling','unknown','cycle_final','final'].indexOf(b.status),
  };
  return result.sort((a, b) => (sorts[options.sort] || sorts.status)(a, b) || a.instanceId - b.instanceId);
}

function summarize(rows) {
  const known = rows.filter(r => r.status !== 'unknown');
  const completed = known.filter(isFinal).length;
  return { total: rows.length, known: known.length, completed,
    ready: known.filter(r => r.status === 'ready').length,
    leveling: known.filter(r => r.status === 'leveling').length,
    unknown: rows.length - known.length,
    percent: known.length ? Math.round(completed / known.length * 100) : 0 };
}

// Foreign names do not contain 改二. These are reviewed form IDs, not guesses
// based on sort order or number of remodel steps. New foreign gates go here.
const FOREIGN_KAI_NI = new Set([147, 173, 178, 179, 180, 496, 513, 545, 550, 629, 630, 707, 920, 969]);
const isKaiNiForm = form => /改[二三四]/u.test(form.api_name || '') || FOREIGN_KAI_NI.has(Number(form.api_id));

function buildBadgeRows(ships, graph, types = {}) {
  const ownedByFamily = new Map();
  for (const ship of values(ships)) {
    const familyId = graph.familyById.get(Number(ship.api_ship_id));
    if (!ownedByFamily.has(familyId)) ownedByFamily.set(familyId, []);
    ownedByFamily.get(familyId).push(ship);
  }
  const result = [];
  for (const family of graph.families.values()) {
    const gates = family.members.map(id => graph.master.get(id)).filter(isKaiNiForm);
    if (!gates.length) continue;
    gates.sort((a, b) => Number(a.api_sort_id || a.api_id) - Number(b.api_sort_id || b.api_id));
    const target = gates[0];
    const accepted = new Set();
    for (const gate of gates) {
      let id = Number(gate.api_id);
      while (graph.master.has(id) && !accepted.has(id)) {
        accepted.add(id); id = positive(graph.master.get(id).api_aftershipid);
      }
    }
    const owned = ownedByFamily.get(family.id) || [];
    const completedShips = owned.filter(ship => accepted.has(Number(ship.api_ship_id)));
    const reaches = (from, to) => {
      const seen = new Set();
      let current = from;
      while (graph.master.has(current) && !seen.has(current)) {
        if (current === to) return true;
        seen.add(current);
        current = positive(graph.master.get(current).api_aftershipid);
      }
      return false;
    };
    completedShips.sort((left, right) => {
      const leftId = Number(left.api_ship_id), rightId = Number(right.api_ship_id);
      const stages = { 二: 2, 三: 3, 四: 4 };
      const leftStage = stages[/改([二三四])/u.exec(graph.master.get(leftId).api_name)?.[1]] || 2;
      const rightStage = stages[/改([二三四])/u.exec(graph.master.get(rightId).api_name)?.[1]] || 2;
      if (leftStage !== rightStage) return rightStage - leftStage;
      const forward = reaches(leftId, rightId), backward = reaches(rightId, leftId);
      if (forward !== backward) return forward ? 1 : -1;
      return positive(right.api_lv) - positive(left.api_lv) || positive(left.api_id) - positive(right.api_id);
    });
    const portrait = completedShips.length ? graph.master.get(Number(completedShips[0].api_ship_id)) : target;
    result.push({ familyId: family.id, masterId: Number(portrait.api_id),
      portraitFallbacks: portraitFallbackIds(Number(portrait.api_id), graph).map(masterId=>({masterId,name:graph.master.get(masterId)?.api_name||`#${masterId}`})),
      name: family.name, targetName: portrait.api_name,
      typeId: Number(target.api_stype), type: types[target.api_stype]?.api_name || '其他舰种',
      sortId: Number(target.api_sort_id || target.api_id),
      completed: completedShips.length > 0,
      level: Math.max(0, ...completedShips.map(s => positive(s.api_lv))),
    });
  }
  return result.sort((a, b) => a.typeId - b.typeId || a.sortId - b.sortId || a.familyId - b.familyId);
}

function summarizeBadge(rows) {
  const completed = rows.filter(row => row.completed).length;
  return { total: rows.length, completed, percent: rows.length ? Math.round(completed / rows.length * 100) : 0 };
}

module.exports = { LABELS, buildGraph, inspectShip, analyze, filterRows, familyRows, summarize, isFinal, buildBadgeRows, summarizeBadge, isKaiNiForm, portraitFallbackIds };
