import { readFile, appendFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const NPM = 'https://registry.npmjs.org';
const MIRROR = 'https://registry.npmmirror.com';

async function request(url, options = {}) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(20000) });
}

export async function publishedVersion(registry, {name, version}) {
  const response = await request(`${registry}/${encodeURIComponent(name)}/${version}?release-check=${Date.now()}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${registry}: HTTP ${response.status}`);
  const metadata = await response.json();
  if (metadata.version !== version || !metadata.dist?.tarball) {
    throw new Error(`${registry}: incomplete metadata for ${name}@${version}`);
  }
  return metadata;
}

export async function packageAvailable(registry, manifest, requireLatest = false) {
  const metadata = await publishedVersion(registry, manifest);
  if (!metadata) return false;
  if (requireLatest) {
    const response = await request(`${registry}/-/package/${encodeURIComponent(manifest.name)}/dist-tags?release-check=${Date.now()}`);
    if (!response.ok) throw new Error(`${registry}: dist-tags HTTP ${response.status}`);
    if ((await response.json()).latest !== manifest.version) return false;
  }
  const archive = await request(metadata.dist.tarball, {method:'HEAD'});
  if (archive.status === 404) return false;
  if (!archive.ok) throw new Error(`${registry}: download HTTP ${archive.status}`);
  return true;
}

export async function startMirrorSync(name) {
  const response = await request(`${MIRROR}/${encodeURIComponent(name)}/sync?nodeps=true`, {
    method:'PUT', headers:{'Content-Type':'application/json'}, body:'{}',
  });
  if (!response.ok) throw new Error(`Mirror sync: HTTP ${response.status}`);
  const task = await response.json();
  if (!task.ok || !task.logId) throw new Error('Mirror did not accept the sync task');
  return task.logId;
}

async function waitFor(description, check) {
  const deadline = Date.now() + 20 * 60 * 1000;
  while (Date.now() < deadline) {
    try {
      if (await check()) { console.log(`${description}: ready`); return; }
      console.log(`${description}: waiting`);
    } catch (error) { console.log(`${description}: ${error.message}; retrying`); }
    await delay(30000);
  }
  throw new Error(`${description}: timed out after 20 minutes; rerun this workflow to continue`);
}

async function main() {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  if (process.argv[2] === 'check') {
    console.log(`publish=${!await publishedVersion(NPM, manifest)}`);
    return;
  }
  if (process.argv[2] !== 'sync') throw new Error('Usage: node scripts/release.mjs check|sync');
  await waitFor('npm package download', () => packageAvailable(NPM, manifest));
  console.log(`Mirror sync task: ${await startMirrorSync(manifest.name)}`);
  await waitFor('npmmirror latest and download', () => packageAvailable(MIRROR, manifest, true));
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY,
      `Published **${manifest.name}@${manifest.version}**\n\n- npm download: ready\n- npmmirror latest and download: ready\n`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
