'use strict';

const { summarizeBadge } = require('./core');
const PALETTES = {
  ocean: { bg: '#0a1929', panel: '#142d40', ink: '#edf8ff', muted: '#a5bccd', accent: '#79e1c5', line: '#29495f' },
  paper: { bg: '#f5f1e8', panel: '#e4e9df', ink: '#243b43', muted: '#5b7174', accent: '#178a80', line: '#cbd4cc' },
};

function groupBadgeRows(rows) {
  const groups = new Map();
  rows.forEach(row => {
    if (!groups.has(row.typeId)) groups.set(row.typeId, { name: row.type, rows: [] });
    groups.get(row.typeId).rows.push(row);
  });
  return [...groups.values()];
}

function loadImage(view, source) {
  return new Promise(resolve => {
    const image = new view.Image();
    const timer = view.setTimeout(() => { image.onload = null; image.onerror = null; resolve(null); }, 8000);
    const finish = value => { view.clearTimeout(timer); resolve(value); };
    image.onload = () => finish(image); image.onerror = () => finish(null); image.src = source;
  });
}

async function loadBadgeImages(rows, loadAvatar, view, onProgress = () => {}, shouldStop = () => false) {
  const images = new Map(); let cursor = 0, finished = 0;
  const worker = async () => {
    while (cursor < rows.length && !shouldStop()) {
      const row = rows[cursor++];
      try {
        const source = await loadAvatar(row.masterId, row.familyId);
        const image = source?.startsWith('data:image/') ? await loadImage(view, source) : null;
        if (image) images.set(row.masterId, image);
      } catch (_) { /* Missing portraits stay readable and can be retried. */ }
      finished++; if (!shouldStop()) onProgress(finished, rows.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, rows.length) }, worker));
  return images;
}

function badgeLayout(rows, scale = 2) {
  const width = 1200, columns = 10, tileHeight = 126;
  const groups = groupBadgeRows(rows);
  const height = 460 + groups.reduce((sum, group) => sum + 58 + Math.ceil(group.rows.length / columns) * tileHeight, 0);
  const density = Math.min(scale, Math.sqrt(100000000 / (width * height)), 32000 / height);
  return { width, height, columns, tileHeight, density, groups };
}

function drawBadge(canvas, rows, options = {}, images = new Map()) {
  const palette = PALETTES[options.theme] || PALETTES.ocean;
  const { width, height, columns, tileHeight, density, groups } = badgeLayout(rows);
  canvas.width = Math.floor(width * density); canvas.height = Math.floor(height * density);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建图片画布');
  ctx.scale(density, density);
  const text = (value, x, y, size, color = palette.ink, weight = '400', maxWidth) => {
    ctx.fillStyle = color; ctx.font = `${weight} ${size}px "Segoe UI", "Microsoft YaHei", sans-serif`;
    ctx.fillText(String(value), x, y, maxWidth);
  };
  ctx.fillStyle = palette.bg; ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = palette.accent; ctx.fillRect(48, 48, 36, 4);
  text('KAI NI / FLEET BADGE', 100, 58, 15, palette.accent, '600');
  text(options.title || '我的改二舰队', 48, 126, 45, palette.ink, '700', 1100);
  text(`${options.name || '我的镇守府'}  /  ${options.date || new Date().toLocaleDateString('zh-CN')}`, 50, 165, 18, palette.muted, '400', 1100);
  const summary = summarizeBadge(rows);
  text(`${summary.percent}%`, 48, 260, 76, palette.accent, '700');
  text('改二达成进度', 300, 224, 22, palette.ink, '600');
  text(`${summary.completed} / ${summary.total} 位舰娘已达成`, 300, 263, 20, palette.muted);
  ctx.fillStyle = palette.line; ctx.fillRect(50, 292, 1100, 6);
  ctx.fillStyle = palette.accent; ctx.fillRect(50, 292, 1100 * summary.percent / 100, 6);
  text('● 已达成     ○ 未达成   /   同一舰娘只统计一次', 50, 338, 16, palette.muted);
  let y = 375;
  for (const group of groups) {
    text(group.name, 50, y + 18, 20, palette.ink, '600');
    text(`${group.rows.filter(row => row.completed).length} / ${group.rows.length}`, 1050, y + 18, 16, palette.muted);
    y += 40;
    group.rows.forEach((row, i) => {
      const x = 50 + (i % columns) * 111, ty = y + Math.floor(i / columns) * tileHeight;
      const cx = x + 48, cy = ty + 42, radius = 39;
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = palette.panel; ctx.fillRect(x, ty, 100, 84);
      const image = images.get(row.masterId);
      if (image) {
        ctx.filter = row.completed ? 'none' : 'grayscale(1)';
        ctx.globalAlpha = row.completed ? 1 : 0.32;
        const crop = image.naturalHeight || image.height;
        const sourceX = Math.max(0, Math.min((image.naturalWidth || image.width) - crop, crop * 0.55));
        ctx.drawImage(image, sourceX, 0, crop, crop, cx - radius, cy - radius, radius * 2, radius * 2);
      } else text(row.name.slice(0, 1), cx - 14, cy + 10, 29, palette.muted, '600');
      ctx.restore();
      text(row.name, x, ty + 99, 14, row.completed ? palette.ink : palette.muted, '500', 100);
      text(row.completed ? '● 已改二' : '○ 未达成', x, ty + 119, 11, row.completed ? palette.accent : palette.muted);
    });
    y += Math.ceil(group.rows.length / columns) * tileHeight + 18;
  }
  text('改造航路 / poi', 50, height - 46, 15, palette.accent, '600');
  text('以当前持有形态判断 · 仅统计已实装通常意义改二的舰娘 · 未达成包含未持有及尚未改二', 50, height - 22, 12, palette.muted);
  return canvas;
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

module.exports = { drawBadge, downloadBadge, loadBadgeImages, badgeLayout, groupBadgeRows, PALETTES };
