'use strict';

const { summarizeBadge } = require('./core');
const { gamePortraitFrame } = require('./portrait');
function loadImage(view, source) {
  return new Promise(resolve => {
    const image = new view.Image();
    const timer = view.setTimeout(() => { image.onload = null; image.onerror = null; resolve(null); }, 8000);
    const finish = value => { view.clearTimeout(timer); resolve(value); };
    image.onload = () => finish(image); image.onerror = () => finish(null); image.src = source;
  });
}

const decodedByView = new WeakMap();
async function loadBadgeImages(rows, loadAvatar, view, onProgress = () => {}, shouldStop = () => false, localOnly = false) {
  if (!decodedByView.has(view)) decodedByView.set(view, new WeakMap());
  const byLoader = decodedByView.get(view);
  if (!byLoader.has(loadAvatar)) byLoader.set(loadAvatar, new Map());
  const decoded = byLoader.get(loadAvatar);
  const images = new Map(); let cursor = 0, finished = 0;
  let lastUpdate = 0;
  const worker = async () => {
    while (cursor < rows.length && !shouldStop()) {
      const row = rows[cursor++];
      try {
        let image = decoded.get(row.masterId);
        if (!image) {
          try {
            const source = localOnly ? await loadAvatar.local?.(row.masterId) : await loadAvatar(row.masterId);
            image = source?.startsWith('data:image/') ? await loadImage(view, source) : null;
            if (image && (image.naturalWidth || image.width) > (image.naturalHeight || image.height)*2) {
              const frame = gamePortraitFrame(image, loadAvatar.getMarginMagic?.(row.masterId));
              const portrait = view.document.createElement('canvas');
              portrait.width=165; portrait.height=110;
              portrait.getContext('2d').drawImage(image,...frame,0,0,165,110);
              image=portrait;
            }
            if (!image && source) await loadAvatar.invalidate?.(row.masterId);
          } catch (_) { image = null; }
          if (!image && !shouldStop() && loadAvatar.portrait) {
            const source = await loadAvatar.portrait(row.masterId, localOnly);
            image = source ? await loadImage(view, source) : null;
            if (image && (image.naturalWidth || image.width) > (image.naturalHeight || image.height)*2) image = null;
            if (!image && source) await loadAvatar.invalidatePortrait?.(row.masterId);
          }
          if (image) decoded.set(row.masterId, image);
        }
        if (image) images.set(row.masterId, image);
      } catch (_) { /* Missing portraits stay readable and can be retried. */ }
      finished++;
      if (!shouldStop() && (finished === rows.length || Date.now() - lastUpdate >= 80)) {
        lastUpdate = Date.now(); onProgress(finished, rows.length, new Map(images));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, rows.length) }, worker));
  return images;
}

async function loadBadgeImagesWithRetry(rows, loadAvatar, view, onProgress = () => {}, shouldStop = () => false) {
  const images = new Map(), fallbacks = new Map(), exact = new Set();
  const uniqueRows = [...new Map(rows.map(row => [row.masterId, row])).values()];
  const publish = attempt => onProgress(new Map(images), attempt, new Map(fallbacks));
  const acceptExact = (partial, attempt) => {
    for(const [id,image] of partial){images.set(id,image);exact.add(id);fallbacks.delete(id);}
    publish(attempt);
  };
  await loadBadgeImages(uniqueRows,loadAvatar,view,(done,total,partial)=>acceptExact(partial,1),shouldStop,true);
  let pending = uniqueRows.filter(row=>!exact.has(row.masterId));
  const candidates = pending.flatMap(row=>row.portraitFallbacks||[]);
  const localFallbacks = await loadBadgeImages([...new Map(candidates.map(row=>[row.masterId,row])).values()],loadAvatar,view,()=>{},shouldStop,true);
  for(const row of pending){
    const replacement=(row.portraitFallbacks||[]).find(candidate=>localFallbacks.has(candidate.masterId));
    if(replacement){images.set(row.masterId,localFallbacks.get(replacement.masterId));fallbacks.set(row.masterId,replacement);}
  }
  publish(1);
  for (let attempt = 1; attempt <= 3 && pending.length && !shouldStop(); attempt++) {
    await loadBadgeImages(pending, loadAvatar, view, (done, total, partial) => {
      acceptExact(partial,attempt);
    }, shouldStop);
    pending = pending.filter(row => !exact.has(row.masterId));
    if (pending.length && attempt < 3 && !shouldStop()) {
      await new Promise(resolve => view.setTimeout(resolve, attempt * 1000));
    }
  }
  for(const row of pending.filter(row=>!images.has(row.masterId))){
    for(const candidate of row.portraitFallbacks||[]){
      if(shouldStop())break;
      const replacement=await loadBadgeImages([candidate],loadAvatar,view,()=>{},shouldStop);
      if(replacement.has(candidate.masterId)){
        images.set(row.masterId,replacement.get(candidate.masterId));fallbacks.set(row.masterId,candidate);publish(3);break;
      }
    }
  }
  return {images,fallbacks};
}

const CARD_GROUPS = [
  ['DD', '驱逐舰', [2]], ['CL', '轻巡洋舰', [3, 4, 21]], ['CA', '重巡洋舰', [5, 6]],
  ['BB', '战列舰', [8, 9, 10, 12]], ['CVL', '轻型航母', [7]], ['CV', '航空母舰', [11, 18]],
  ['SS', '潜水舰', [13, 14]], ['AV', '水上机母舰', [16]], ['AUX', '辅助舰艇', [17, 19, 20, 22]], ['DE', '海防舰', [1]],
];
function collectionGroups(rows) {
  const groups = CARD_GROUPS.map(([code, name, types]) => ({ code, name, rows: rows.filter(row => types.includes(row.typeId)) })).filter(group => group.rows.length);
  const other = rows.filter(row => !CARD_GROUPS.some(([, , types]) => types.includes(row.typeId)));
  if (other.length) groups.push({ code: 'ETC', name: '其他', rows: other });
  return groups;
}
function drawBadge(canvas, rows, options = {}, images = new Map()) {
  return require('./classic-badge').drawClassicBadge(canvas, rows, options, images, collectionGroups(rows));
}

async function downloadBadge(canvas, name = '舰队改二名片.png') {
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('图片生成失败，请重试');
  const doc = canvas.ownerDocument, view = doc.defaultView;
  const url = view.URL.createObjectURL(blob);
  const anchor = doc.createElement('a');
  anchor.href = url; anchor.download = name; doc.body.appendChild(anchor);
  anchor.click(); anchor.remove();
  view.setTimeout(() => view.URL.revokeObjectURL(url), 10000);
}

module.exports = { drawBadge, downloadBadge, loadBadgeImages, loadBadgeImagesWithRetry, loadImage, collectionGroups };
