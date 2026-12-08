'use strict';

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const https = require('https');
const { fileURLToPath } = require('url');
const LIMIT = 2 * 1024 * 1024;

function requestPng(url) {
  return new Promise((resolve, reject) => {
    const transport = url.startsWith('http:') ? require('http') : https;
    const request = transport.get(url, response => {
      if (response.statusCode !== 200) { response.resume(); reject(new Error(`图片响应 ${response.statusCode}`)); return; }
      const chunks = []; let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > LIMIT) response.destroy(new Error('图片超过大小限制'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => resolve(Buffer.concat(chunks)));
    });
    request.setTimeout(5000, () => request.destroy(new Error('头像加载超时')));
    request.on('error', reject);
  });
}

const persistentRequests = new Map();
const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const validPng = bytes => bytes.length <= LIMIT && bytes.subarray(0, 8).equals(SIGNATURE);
const validWebp = bytes => bytes.length <= LIMIT && bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP';
function createAvatarLoader(getShipImgPath, ip, graphs = {}, request = requestPng, { cacheDir, marginMagics = {} } = {}) {
  const cache = cacheDir ? persistentRequests : new Map();
  const fileKeyFor = id => `${id}-v${encodeURIComponent(String(graphs[id]?.api_version?.[0] || '0')).slice(0, 100)}`;
  const loader = async id => {
    if (!Number.isInteger(id) || id < 1 || id >= 1500) throw new Error('舰娘形态ID无效');
    const version = graphs[id]?.api_version?.[0] || '0';
    const fileKey = fileKeyFor(id);
    const key = cacheDir ? path.join(cacheDir, fileKey) : fileKey;
    if (cache.has(key)) return cache.get(key);
    const promise = (async () => {
      try {
        const bytes = await fs.promises.readFile(path.join(__dirname, 'assets', 'portraits', `${id}.webp`));
        if (!validWebp(bytes)) throw new Error('内置头像损坏，请重新安装插件');
        return `data:image/webp;base64,${bytes.toString('base64')}`;
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const source = getShipImgPath?.(id, 'remodel', false, ip, version);
      if (source?.startsWith('file:')) {
        try {
          const file = fileURLToPath(source), stat = await fs.promises.stat(file);
          if (stat.size <= LIMIT) {
            const bytes = await fs.promises.readFile(file);
            if (validPng(bytes)) return `data:image/png;base64,${bytes.toString('base64')}`;
          }
        } catch (_) { /* A missing game cache does not prevent using bundled portraits. */ }
      }
      if (cacheDir) {
        try {
          const file = path.join(cacheDir, fileKey + '.png'), stat = await fs.promises.stat(file);
          if (stat.size <= LIMIT) {
            const bytes = await fs.promises.readFile(file);
            if (validPng(bytes)) return `data:image/png;base64,${bytes.toString('base64')}`;
            await fs.promises.rm(file, { force: true });
          }
        } catch (_) { /* Cache misses do not prevent loading an image. */ }
      }
      if (!source || !(source.startsWith('https:') || source.startsWith('http:'))) throw new Error('未找到可用的头像资源');
      const bytes = await request(source);
      if (!validPng(bytes)) throw new Error('头像不是有效PNG');
      if (cacheDir) {
        const destination = path.join(cacheDir, fileKey + '.png');
        const temporary = `${destination}.${randomUUID()}.tmp`;
        try {
          await fs.promises.mkdir(cacheDir, { recursive: true });
          await fs.promises.writeFile(temporary, bytes); await fs.promises.rename(temporary, destination);
        } catch (_) { /* A read-only cache must not break the card. */ }
        finally { await fs.promises.rm(temporary, { force: true }).catch(() => {}); }
      }
      return `data:image/png;base64,${bytes.toString('base64')}`;
    })();
    if (cache.size >= 300) cache.delete(cache.keys().next().value);
    cache.set(key, promise);
    try { return await promise; } catch (error) { cache.delete(key); throw error; }
  };
  loader.invalidate = async id => {
    const fileKey = fileKeyFor(id);
    cache.delete(cacheDir ? path.join(cacheDir, fileKey) : fileKey);
    if (cacheDir) await fs.promises.rm(path.join(cacheDir, fileKey + '.png'), {force:true}).catch(() => {});
  };
  loader.getMarginMagic = id => marginMagics[id]?.normal;
  return loader;
}

module.exports = { createAvatarLoader };
