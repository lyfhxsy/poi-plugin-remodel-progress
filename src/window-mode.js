'use strict';
const PLUGIN_ID = 'poi-plugin-remodel-progress';

function prepareLargeWindow(config, remote) {
  const key = `plugin.${PLUGIN_ID}.bounds`;
  const previous = config.get(key, {}) || {};
  const area = remote.screen.getDisplayMatching(remote.getCurrentWindow().getBounds()).workArea;
  const zoom = Number(config.get('poi.appearance.zoom', 1)) || 1;
  const width = Math.min(Math.max(previous.width || 0, 1200, Math.round(960 * zoom)), Math.max(320, area.width - 48));
  const height = Math.min(Math.max(previous.height || 0, 800, Math.round(650 * zoom)), Math.max(320, area.height - 48));
  const bounds = { ...previous, width, height };
  config.set(key, bounds);
  return bounds;
}

// Native window-mode users can also return to the embedded panel. The normal
// inline "open large" path uses the host's portal wrapper and changes no mode.
function returnToNativePanel(config, remote, dispatch) {
  config.set(`poi.plugin.windowmode.${PLUGIN_ID}`, false);
  dispatch({ type: '@@TabSwitch', tabInfo: { activeMainTab: PLUGIN_ID, activePluginName: PLUGIN_ID }, autoSwitch: false });
  remote.getCurrentWindow().show();
  remote.getCurrentWindow().focus();
}

module.exports = { PLUGIN_ID, prepareLargeWindow, returnToNativePanel };
