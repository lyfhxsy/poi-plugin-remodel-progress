'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { randomUUID } = require('node:crypto');
const { createMaterialSource } = require('./material-source');

function requestJSON(net, url) {
  return new Promise((resolve, reject) => {
    const request = net.request(url), chunks = [];
    let size = 0, settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      if (error) { reject(error); request.abort(); } else resolve(value);
    };
    const timer = setTimeout(() => finish(new Error('Wiki 请求超时')), 12000);
    request.on('error', error => finish(error));
    request.on('response', response => {
      if (response.statusCode !== 200) { finish(new Error(`Wiki 响应 ${response.statusCode}`)); return; }
      response.on('error', error => finish(error));
      response.on('data', chunk => {
        size += chunk.length;
        if (size > 4 * 1024 * 1024) finish(new Error('Wiki 响应超过大小限制'));
        else if (!settled) chunks.push(Buffer.from(chunk));
      });
      response.on('end', () => {
        if (settled) return;
        try { finish(null, JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch (error) { finish(error); }
      });
    });
    request.end();
  });
}
function parseInWorker(text, successors) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'wiki-worker.js'), { workerData: { text, successors } });
    let settled = false;
    const finish = (error, ships) => {
      if (settled) return;
      settled = true; clearTimeout(timer); void worker.terminate();
      if (error) reject(error); else resolve(ships);
    };
    const timer = setTimeout(() => finish(new Error('Wiki 解析超时')), 8000);
    worker.once('message', result => finish(result.error ? new Error(result.error) : null, result.ships));
    worker.once('error', error => finish(error));
    worker.once('exit', code => { if (!settled) finish(new Error(`Wiki 解析进程提前退出 (${code})`)); });
  });
}
function createHostMaterialSource(appdata, net) {
  const directory = path.join(appdata, 'plugin-data', 'poi-plugin-remodel-progress');
  const filename = path.join(directory, 'materials-v1.json');
  return createMaterialSource({
    requestJSON: url => requestJSON(net, url),
    parse: parseInWorker,
    async loadCache() {
      try {
        const stat = await fs.stat(filename);
        if (stat.size > 2 * 1024 * 1024) throw new Error('物品缓存大小异常');
        return JSON.parse(await fs.readFile(filename, 'utf8'));
      } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    },
    async saveCache(cache) {
      await fs.mkdir(directory, { recursive: true });
      const temporary = `${filename}.${randomUUID()}.tmp`;
      try { await fs.writeFile(temporary, JSON.stringify(cache)); await fs.rename(temporary, filename); }
      finally { await fs.rm(temporary, { force: true }); }
    },
    onError: error => console.warn('[改造航路] 物品更新未完成，保留现有数据：', error.message),
  });
}
module.exports = { createHostMaterialSource, requestJSON, parseInWorker };
