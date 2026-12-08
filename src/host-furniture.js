'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { ALLOWED_FILES } = require('./furniture');

function createFurnitureLoader() {
  const pending = new Map();
  return async file => {
    if (!ALLOWED_FILES.has(file)) throw new Error('家具选项无效');
    if (!pending.has(file)) {
      const loading = fs.readFile(path.join(__dirname, 'assets', 'classic', file))
        .then(bytes => `data:image/webp;base64,${bytes.toString('base64')}`)
        .catch(() => { pending.delete(file); throw new Error('本地家具素材无法读取，请重新安装插件'); });
      pending.set(file, loading);
    }
    return pending.get(file);
  };
}
module.exports = { createFurnitureLoader };
