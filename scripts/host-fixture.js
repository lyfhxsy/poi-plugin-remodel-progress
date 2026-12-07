'use strict';

// Development-only: inspect installed host code without launching the game.
const fs = require('fs');
const vm = require('vm');
const path = require('path');

function readAsar(archive, file) {
  const fd = fs.openSync(archive, 'r');
  try {
    const prefix = Buffer.alloc(16); fs.readSync(fd, prefix, 0, 16, 0);
    const header = Buffer.alloc(prefix.readUInt32LE(12)); fs.readSync(fd, header, 0, header.length, 16);
    let entry = JSON.parse(header.toString());
    for (const part of file.split('/')) entry = entry.files[part];
    const bytes = Buffer.alloc(entry.size);
    fs.readSync(fd, bytes, 0, bytes.length, 8 + prefix.readUInt32LE(4) + Number(entry.offset));
    return bytes.toString();
  } finally { fs.closeSync(fd); }
}

function hostImageHelper(archive, cachePath) {
  const exports = {};
  const dependencies = {
    lodash: { padStart: (value, length, char) => String(value).padStart(length, char) },
    '@electron/remote': { getGlobal: () => cachePath },
    'path-extra': path, 'fs-extra': fs, url: require('url'),
  };
  vm.runInNewContext(readAsar(archive, 'views/utils/ship-img.js'), {
    exports, Map, config: { get: () => cachePath },
    require: name => { if (!(name in dependencies)) throw new Error(`Unexpected host dependency ${name}`); return dependencies[name]; },
  }, { filename: 'poi-host-ship-img.js' });
  return exports.getShipImgPath;
}

module.exports = { readAsar, hostImageHelper };
