'use strict';
const BUILTIN = require('./data/remodel-items.json');
const { revisionURL, readRevision } = require('./wiki-data');
const COUNT_KEYS = ['blueprint', 'report', 'catapult', 'gunmat', 'airmat', 'newarm', 'overseas', 'factory', 'devmat', 'torch', 'revmat'];
function canonicalTable(table) {
  return Object.fromEntries(Object.values(table).map(row => [`${row.fromId}-${row.toId}`, row]));
}
function validCache(cache) {
  if (cache?.version !== 1 || !Number.isSafeInteger(cache.revision) || cache.revision <= 0 ||
      !cache.ships || typeof cache.ships !== 'object' || Array.isArray(cache.ships)) return false;
  const rows = Object.entries(cache.ships);
  if (!rows.length || rows.length > 5000) return false;
  return rows.every(([key, row]) => row && Number.isSafeInteger(row.fromId) && row.fromId > 0 &&
    Number.isSafeInteger(row.toId) && row.toId > 0 && key === `${row.fromId}-${row.toId}` &&
    (row.partial === undefined || row.partial === true) &&
    COUNT_KEYS.every(k => row[k] === undefined || (Number.isSafeInteger(row[k]) && row[k] >= 0 && row[k] <= 1000000)) &&
    (row.equipCost === undefined || (Array.isArray(row.equipCost) && row.equipCost.every(e =>
      typeof e?.name === 'string' && e.name.length < 200 && Number.isSafeInteger(e.n) && e.n > 0 && e.n <= 1000000))) &&
    (row.unknownCosts === undefined || (Array.isArray(row.unknownCosts) && row.unknownCosts.every(s => typeof s === 'string' && s.length < 300))));
}
function createMaterialSource({ requestJSON, loadCache, saveCache, parse, onError = () => {}, builtin = BUILTIN.ships }) {
  const base = canonicalTable(builtin), listeners = new Set();
  let snapshot = { table: base, revision: null, error: '' };
  let initialization, pending, started = false, masterRef, successors = {}, missingSignature = '', forceBody = false;
  const emit = () => { for (const listener of listeners) listener(snapshot); };
  function initialize() {
    if (!initialization) initialization = (async () => {
      try {
        const cached = await loadCache();
        if (cached && !validCache(cached)) throw new Error('物品缓存格式无效，使用内置数据');
        if (cached) { snapshot = { table: { ...base, ...cached.ships }, revision: cached.revision, error: '' }; emit(); }
      } catch (error) { onError(error); }
    })();
    return initialization;
  }
  function check(force = false) {
    forceBody ||= force;
    if (pending) return pending;
    pending = (async () => {
      await initialize();
      try {
        const revision = readRevision(await requestJSON(revisionURL()));
        if (snapshot.revision === revision.revision && !forceBody) return snapshot;
        forceBody = false;
        const full = readRevision(await requestJSON(revisionURL(true)), true);
        const ships = await parse(full.text, successors);
        const cache = { version: 1, revision: full.revision, timestamp: full.timestamp, ships };
        snapshot = { table: { ...base, ...ships }, revision: full.revision, error: '' };
        emit();
        await saveCache(cache);
      } catch (error) {
        forceBody = false;
        snapshot = { ...snapshot, error: error.message }; emit(); onError(error);
      }
      return snapshot;
    })().finally(() => {
      pending = null;
      // A new master received while the worker was parsing needs its own pass.
      if (forceBody) void check(true);
    });
    return pending;
  }
  function observeMaster(master) {
    if (master === masterRef) return;
    masterRef = master;
    successors = Object.fromEntries(Object.values(master || {}).filter(s => s.api_id > 0 && s.api_id < 1500).map(s => [s.api_id, Number(s.api_aftershipid)]));
    const missing = Object.entries(successors).filter(([from, to]) => to > 0 && !snapshot.table[`${from}-${to}`])
      .map(([from, to]) => `${from}-${to}`).sort().join(',');
    if (missing && missing !== missingSignature) {
      missingSignature = missing;
      if (started) void check(true);
    }
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    start(master) {
      observeMaster(master);
      if (started) return pending || Promise.resolve(snapshot);
      started = true; return check(Boolean(missingSignature));
    },
    observeMaster,
    check,
  };
}
module.exports = { createMaterialSource, validCache, canonicalTable };
