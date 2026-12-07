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

// Used by the standalone preview, or hosts without window.config. Keys remain
// namespaced and account-specific in the renderer's persistent local storage.
const browserHandlers = new Map();
const browserIgnoreStore = createIgnoreStore({
  get(key, fallback) {
    if (typeof window === 'undefined') return fallback;
    const value = window.localStorage.getItem(key);
    if (value === null) return fallback;
    try { return JSON.parse(value); } catch (_) { return fallback; }
  },
  set(key, value) { window.localStorage.setItem(key, JSON.stringify(value)); },
  addListener(_, listener) {
    if (typeof window === 'undefined') return;
    const handler = event => { if (event.key?.startsWith(PREFIX)) listener(event.key); };
    browserHandlers.set(listener, handler);
    window.addEventListener('storage', handler);
  },
  removeListener(_, listener) {
    const handler = browserHandlers.get(listener);
    if (handler && typeof window !== 'undefined') window.removeEventListener('storage', handler);
    browserHandlers.delete(listener);
  },
});

function readIgnoreState(store, accountId) {
  try { return { ids: store.load(accountId), error: '' }; }
  catch (error) { return { ids: [], error: `读取忽略设置失败：${error.message}` }; }
}

module.exports = { createIgnoreStore, browserIgnoreStore, readIgnoreState, normalizeIds };
