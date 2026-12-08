'use strict';

const { connect } = require('react-redux');
const React = require('react');
const { App } = require('./src/App');
const { createAvatarLoader } = require('./src/host-images');
const { createBrowserIgnoreStore } = require('./src/preferences');
const { PLUGIN_ID, prepareLargeWindow, returnToNativePanel } = require('./src/window-mode');
const EMPTY = Object.freeze({});
const EmptyWindowEnv = React.createContext({});
let getShipImgPath;
let PluginWindowWrap, WindowEnv, hostRemote;
try {
  ({ PluginWindowWrap } = require('views/components/tab-area/plugin-window-wrapper'));
  ({ WindowEnv } = require('views/components/etc/window-env'));
  hostRemote = require('@electron/remote');
} catch (_) { /* Compact layout remains available if a host moves window APIs. */ }
try { ({ getShipImgPath } = require('views/utils/ship-img')); } catch (_) { /* List remains usable if the host changes its image API. */ }
// Electron's network stack uses poi's configured proxy. Node https alone does
// not, and can time out even while the game itself is working.
let requestImage;
try {
  const { net } = require('@electron/remote');
  requestImage = url => new Promise((resolve, reject) => {
    const request = net.request(url), chunks = [];
    let size = 0;
    const timer = setTimeout(() => { request.abort(); reject(new Error('头像加载超时')); }, 8000);
    const fail = error => { clearTimeout(timer); reject(error); };
    request.on('response', response => {
      if (response.statusCode !== 200) { request.abort(); fail(new Error(`图片响应 ${response.statusCode}`)); return; }
      response.on('data', chunk => {
        size += chunk.length;
        if (size > 2097152) { request.abort(); fail(new Error('头像超过大小限制')); }
        else chunks.push(Buffer.from(chunk));
      });
      response.on('error', fail);
      response.on('end', () => { clearTimeout(timer); resolve(Buffer.concat(chunks)); });
    });
    request.on('error', fail); request.end();
  });
} catch (_) { /* Falls back to Node https outside Electron. */ }

// Portals share this store; separate renderer windows sync via storage events.
const ignoreStore = typeof window !== 'undefined' ? createBrowserIgnoreStore(window, window.config) : undefined;
const { createHostMaterialSource } = require('./src/host-material-source');
const { APPDATA_PATH } = require('views/env');
const avatarCacheDir = require('path').join(APPDATA_PATH, 'plugin-data', 'poi-plugin-remodel-progress', 'portraits');
const { createFurnitureLoader } = require('./src/host-furniture');
const loadFurniture = createFurnitureLoader();
const materialSource = createHostMaterialSource(APPDATA_PATH, require('@electron/remote').net);

function HostApp(props) {
  const [materialState, setMaterialState] = React.useState(materialSource.getSnapshot);
  React.useEffect(() => {
    const unsubscribe = materialSource.subscribe(setMaterialState);
    setMaterialState(materialSource.getSnapshot());
    void materialSource.start(props.master);
    return unsubscribe;
  }, []);
  React.useEffect(() => { materialSource.observeMaster(props.master); }, [props.master]);
  const env = React.useContext(WindowEnv || EmptyWindowEnv);
  const detached = !!env.window?.isWindowMode;
  const [largeSession, setLargeSession] = React.useState(null);
  const largeWindow = React.useRef(null);
  const loadAvatar = React.useMemo(() => createAvatarLoader(getShipImgPath, props.serverIp, props.graphs, requestImage, { cacheDir: avatarCacheDir, marginMagics: props.marginMagics }), [props.serverIp, props.graphs, props.marginMagics]);
  const closeLarge = React.useCallback(() => {
    setLargeSession(null);
    hostRemote?.getCurrentWindow().focus();
  }, []);
  const popupPlugin = React.useMemo(() => largeSession && ({
    id: PLUGIN_ID, name: '改造航路', windowMode: true, timestamp: largeSession.timestamp,
    reactClass: function DetachedApp() {
      React.useEffect(() => {
        // Some Electron versions do not preserve window.open's size features.
        // Resize the ready native window, accounting for poi's own zoom level.
        const nativeWindow = largeWindow.current?.currentWindow;
        if (!nativeWindow) return;
        const bounds = prepareLargeWindow(window.config, hostRemote);
        nativeWindow.setContentSize(bounds.width, bounds.height);
        if (bounds.x == null || bounds.y == null) nativeWindow.center();
      }, []);
      return React.createElement(ConnectedHostApp, { initialTab: largeSession.tab, onReturnToPanel: closeLarge });
    },
  }), [largeSession, closeLarge]);
  const openLarge = PluginWindowWrap && hostRemote ? tab => {
    if (largeSession) { largeWindow.current?.focusWindow(); return; }
    prepareLargeWindow(window.config, hostRemote);
    setLargeSession({ tab, timestamp: Date.now() });
  } : undefined;
  const returnToPanel = props.onReturnToPanel || (detached && hostRemote ? () => returnToNativePanel(window.config, hostRemote, window.dispatch) : undefined);
  return React.createElement(React.Fragment, null,
    React.createElement(App, { ...props, materialTable: materialState.table, loadAvatar, loadFurniture, ignoreStore, detached, onOpenLarge: detached ? undefined : openLarge, onReturnToPanel: returnToPanel }),
    !detached && popupPlugin && React.createElement(PluginWindowWrap, { plugin: popupPlugin, ref: largeWindow, closeWindowPortal: closeLarge }));
}

const ConnectedHostApp = connect(state => ({
  ships: state.info?.ships || EMPTY,
  master: state.const?.$ships || EMPTY,
  types: state.const?.$shipTypes || EMPTY,
  basic: state.info?.basic || EMPTY,
  serverIp: state.info?.server?.ip,
  serverName: state.info?.server?.name,
  graphs: state.const?.$graphs || EMPTY,
  marginMagics: state.fcd?.shipavatar?.marginMagics || EMPTY,
  useitems: state.info?.useitems,
  resources: state.info?.resources,
  equips: state.info?.equips,
  upgrades: state.const?.$shipUpgrades,
}))(HostApp);
exports.reactClass = ConnectedHostApp;
exports.windowMode = false;
exports.pluginDidLoad = () => { void materialSource.start(); };
