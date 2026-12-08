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
function createAvatarLoader(getShipImgPath, ip, graphs = {}, request = requestPng, thumbnailRequest = request, { cacheDir } = {}) {
  const cache = cacheDir ? persistentRequests : new Map();
  return async (id, fallbackId) => {
    if (!Number.isInteger(id) || id < 1 || id >= 1500) throw new Error('舰娘形态ID无效');
    if (!getShipImgPath) throw new Error('当前 poi 不提供舰娘图片接口');
    const version = graphs[id]?.api_version?.[0] || '0';
    const fileKey = `${id}-v${encodeURIComponent(String(version)).slice(0, 100)}`;
    const key = cacheDir ? path.join(cacheDir, fileKey) : fileKey;
    if (cache.has(key)) return cache.get(key);
    const promise = (async () => {
      if (cacheDir) {
        for (const suffix of ['.png', '.fallback.png']) {
          try {
            const file = path.join(cacheDir, fileKey + suffix), stat = await fs.promises.stat(file);
            if (stat.size > LIMIT || (suffix === '.fallback.png' && Date.now() - stat.mtimeMs > 86400000)) continue;
            const bytes = await fs.promises.readFile(file);
            if (validPng(bytes)) return `data:image/png;base64,${bytes.toString('base64')}`;
            await fs.promises.rm(file, { force: true });
          } catch (_) { /* Cache misses do not prevent loading an image. */ }
        }
      }
      const source = getShipImgPath(id, 'remodel', false, ip, version);
      let bytes, fallback = false;
      if (source.startsWith('file:')) {
        const file = fileURLToPath(source);
        const stat = await fs.promises.stat(file);
        if (stat.size > LIMIT) throw new Error('头像超过大小限制');
        bytes = await fs.promises.readFile(file);
      } else if (source.startsWith('https:') || source.startsWith('http:')) {
        // Public character thumbnails keep the badge usable when the game
        // server is unavailable. Only public master IDs appear in these URLs.
        try { bytes = await thumbnailRequest(`https://raw.githubusercontent.com/KC3Kai/KC3Kai/master/src/assets/img/ships/${id}.png`); }
        catch (_) {
          if (Number.isInteger(fallbackId) && fallbackId !== id && fallbackId > 0 && fallbackId < 1500) {
            try { bytes = await thumbnailRequest(`https://raw.githubusercontent.com/KC3Kai/KC3Kai/master/src/assets/img/ships/${fallbackId}.png`); fallback = true; } catch (_) { /* Try the game server below. */ }
          }
          if (!bytes) bytes = await request(source);
        }
      } else throw new Error('未找到可用的头像资源');
      if (!validPng(bytes)) throw new Error('头像不是有效PNG');
      if (cacheDir) {
        const destination = path.join(cacheDir, fileKey + (fallback ? '.fallback.png' : '.png'));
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
}

module.exports = { createAvatarLoader };
