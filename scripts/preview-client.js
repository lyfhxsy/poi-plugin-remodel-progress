'use strict';
const React = require('react');
const { createRoot } = require('react-dom/client');
const { App } = require('../src/App');
// Test portraits are deliberately labeled. Production uses the host's game art.
async function loadAvatar(id) {
  const canvas = document.createElement('canvas'); canvas.width = 460; canvas.height = 176;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#264859'; ctx.fillRect(0, 0, 460, 176);
  ctx.fillStyle = '#89c8bb'; ctx.beginPath(); ctx.arc(185, 82, 58, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#18333b'; ctx.font = '24px sans-serif'; ctx.fillText(String(id), 158, 88);
  ctx.font = '14px sans-serif'; ctx.fillText('演示头像', 150, 116);
  return canvas.toDataURL('image/png');
}
fetch('/data.json').then(response => response.json()).then(data => {
  const loadFurniture=async file=>{
    const response=await fetch(`/furniture/${file}`);if(!response.ok)throw new Error('预览未附带此家具');
    const blob=await response.blob();return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});
  };
  const params = new URLSearchParams(location.search);
  let largeWindow;
  const detached = params.has('detached');
  const onOpenLarge = tab => {
    if (largeWindow && !largeWindow.closed) { largeWindow.focus(); return; }
    largeWindow = window.open(`/?detached=1&tab=${encodeURIComponent(tab)}`, 'remodel-preview-large', 'width=1200,height=850');
  };
  createRoot(document.getElementById('root')).render(React.createElement(App, {
    ...data, loadAvatar, loadFurniture, detached, initialTab: params.get('tab'), onOpenLarge,
    onReturnToPanel: () => { window.opener?.focus(); window.close(); },
  }));
});
