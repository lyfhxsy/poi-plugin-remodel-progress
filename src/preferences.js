'use strict';

const PREFIX = 'plugin.poi-plugin-remodel-progress.ignoredShips';
function normalizeIds(ids) {
  return [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(id => Number.isSafeInteger(id) && id > 0))];
}

function createIgnoreStore(config) {
  const key = accountId => `${PREFIX}.${String(accountId)}`;
  const listeners = new Map();
  return {
    load(accountId) { return accountId ? normalizeIds(config.get(key(accountId), [])) : []; },
    save(accountId, ids) {
      if (!accountId) throw new Error('提督信息尚未就绪，请回到母港后重试');
      config.set(key(accountId), normalizeIds(ids));
      for (const listener of listeners.get(String(accountId)) || []) listener();
    },
    subscribe(accountId, listener) {
      const account = String(accountId);
      if (!listeners.has(account)) listeners.set(account, new Set());
      listeners.get(account).add(listener);
      const onConfig = changedKey => { if (changedKey === key(accountId)) listener(); };
      config.addListener?.('config.set', onConfig);
      return () => {
        listeners.get(account)?.delete(listener);
        if (!listeners.get(account)?.size) listeners.delete(account);
        config.removeListener?.('config.set', onConfig);
      };
    },
  };
}

// Keep frequently changed lists out of poi's global config: config.set rewrites
// the entire CSON file synchronously in Electron's main process.
function createBrowserIgnoreStore(target, legacyConfig) {
  const browserHandlers = new Map();
  return createIgnoreStore({
  get(key, fallback) {
    if (!target) return fallback;
    const value = target.localStorage.getItem(key);
    if (value === null) {
      const ids = normalizeIds(legacyConfig ? legacyConfig.get(key, fallback) : fallback);
      // Persist even an empty list so legacy config is read only once per account.
      target.localStorage.setItem(key, JSON.stringify(ids));
      return ids;
    }
    try { return JSON.parse(value); } catch (_) { return fallback; }
  },
  set(key, value) { target.localStorage.setItem(key, JSON.stringify(value)); },
  addListener(_, listener) {
    if (!target) return;
    const handler = event => { if (event.key?.startsWith(PREFIX)) listener(event.key); };
    browserHandlers.set(listener, handler);
    target.addEventListener('storage', handler);
  },
  removeListener(_, listener) {
    const handler = browserHandlers.get(listener);
    if (handler && target) target.removeEventListener('storage', handler);
    browserHandlers.delete(listener);
  },
  });
}
const browserIgnoreStore = createBrowserIgnoreStore(typeof window === 'undefined' ? undefined : window);

function readIgnoreState(store, accountId) {
  try { return { ids: store.load(accountId), error: '' }; }
  catch (error) { return { ids: [], error: `读取忽略设置失败：${error.message}` }; }
}

module.exports = { createIgnoreStore, createBrowserIgnoreStore, browserIgnoreStore, readIgnoreState, normalizeIds };
