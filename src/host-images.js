'use strict';

const fs = require('fs');
const https = require('https');
const { fileURLToPath } = require('url');
const LIMIT = 2 * 1024 * 1024;

function requestPng(url) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, response => {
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

function createAvatarLoader(getShipImgPath, ip, graphs = {}, request = requestPng, thumbnailRequest = requestPng) {
  const cache = new Map();
  return async (id, fallbackId) => {
    if (!Number.isInteger(id) || id < 1 || id >= 1500) throw new Error('舰娘形态ID无效');
    if (!getShipImgPath) throw new Error('当前 poi 不提供舰娘图片接口');
    if (cache.has(id)) return cache.get(id);
    const promise = (async () => {
      const version = graphs[id]?.api_version?.[0];
      const source = getShipImgPath(id, 'remodel', false, ip, version);
      let bytes;
      if (source.startsWith('file:')) {
        const path = fileURLToPath(source);
        const stat = await fs.promises.stat(path);
        if (stat.size > LIMIT) throw new Error('头像超过大小限制');
        bytes = await fs.promises.readFile(path);
      } else if (source.startsWith('https:')) {
        // Public character thumbnails keep the badge usable when the game
        // server is unavailable. Only public master IDs appear in these URLs.
        try { bytes = await thumbnailRequest(`https://raw.githubusercontent.com/KC3Kai/KC3Kai/master/src/assets/img/ships/${id}.png`); }
        catch (_) {
          if (Number.isInteger(fallbackId) && fallbackId !== id && fallbackId > 0 && fallbackId < 1500) {
            try { bytes = await thumbnailRequest(`https://raw.githubusercontent.com/KC3Kai/KC3Kai/master/src/assets/img/ships/${fallbackId}.png`); } catch (_) { /* Try the game server below. */ }
          }
          if (!bytes) bytes = await request(source);
        }
      } else throw new Error('未找到可用的头像资源');
      if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error('头像不是有效PNG');
      return `data:image/png;base64,${bytes.toString('base64')}`;
    })();
    if (cache.size >= 300) cache.delete(cache.keys().next().value);
    cache.set(id, promise);
    try { return await promise; } catch (error) { cache.delete(id); throw error; }
  };
}

module.exports = { createAvatarLoader };
