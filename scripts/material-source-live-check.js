'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
const { createMaterialSource, validCache } = require('../src/material-source');
const { parseInWorker } = require('../src/host-material-source');
const { buildUpgradeIndex, buildInventory, requirementsFor } = require('../src/materials');
(async () => {
  const fetchJSON = async url => {
    const proxyArgs = process.env.HTTPS_PROXY ? ['--proxy', process.env.HTTPS_PROXY] : [];
    const { stdout } = await exec('curl.exe', [...proxyArgs, '--fail', '--silent', '--show-error', '--connect-timeout', '10', '--max-time', '20', url], { maxBuffer: 4 * 1024 * 1024, windowsHide: true });
    return JSON.parse(stdout);
  };
  const directory = path.resolve(__dirname, '../artifacts/material-source-live');
  await fs.mkdir(directory, { recursive: true });
  const filename = path.join(directory, 'materials-v1.json');
  const response = await fetchJSON('https://api.kcwiki.moe/start2');
  const game = response.api_data || response;
  const master = Object.fromEntries(game.api_mst_ship.map(ship => [ship.api_id, ship]));
  const calls = [];
  const source = createMaterialSource({
    loadCache: async () => null,
    saveCache: async cache => { assert.equal(validCache(cache), true); await fs.writeFile(filename, JSON.stringify(cache)); },
    parse: parseInWorker,
    requestJSON: async url => {
      calls.push(url);
      return fetchJSON(url);
    },
    onError: error => { throw error; },
  });
  await source.start(master);
  const snapshot = source.getSnapshot();
  assert.equal(snapshot.error, '');
  assert.equal(calls.length, 2);
  const cache = JSON.parse(await fs.readFile(filename, 'utf8'));
  assert.ok(Object.keys(cache.ships).length > 500);
  const index = buildUpgradeIndex(game.api_mst_shipupgrade);
  const yamato = requirementsFor(136, 911, buildInventory(), snapshot.table, index);
  assert.equal(yamato.items.find(x => x.key === 'blueprint').needed, 3);
  assert.equal(yamato.items.find(x => x.key === 'gunmat').needed, 3);
  assert.equal(yamato.items.filter(x => x.equipment).length, 1);
  await source.check();
  assert.equal(calls.length, 3, 'unchanged revision only checks metadata');
  console.log(JSON.stringify({ revision: cache.revision, timestamp: cache.timestamp, wikiEdges: Object.keys(cache.ships).length, requestsForInitialUpdate: 2, requestsForUnchangedCheck: 1, cacheBytes: (await fs.stat(filename)).size, file: filename }));
})().catch(error => { console.error(error); process.exitCode = 1; });
