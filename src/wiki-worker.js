'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { parseWiki } = require('./wiki-data');
try { parentPort.postMessage({ ships: parseWiki(workerData.text, workerData.successors) }); }
catch (error) { parentPort.postMessage({ error: error.message }); }
