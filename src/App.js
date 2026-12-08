'use strict';

const React = require('react');
const { buildGraph, analyze, filterRows, summarize, LABELS, isFinal, buildBadgeRows, summarizeBadge } = require('./core');
const { drawBadge, downloadBadge, loadBadgeImages, groupBadgeRows } = require('./badge');
const styles = require('./styles');
const { browserIgnoreStore, readIgnoreState } = require('./preferences');
const { buildInventory, requirementsFor, buildUpgradeIndex, finalRequirementsFor, requirementsDiffer } = require('./materials');
const h = React.createElement;
const { useMemo, useState, useEffect, useRef } = React;
const NO_AVATAR = async () => { throw new Error('图片接口暂不可用'); };

function MaterialRequirements({ requirement, emptyText = '下一形态无需额外物品', label = '下一次改造所需物品，数量为持有/需要' }) {
  if (!requirement.known) return h('div', { className: 'rp-item-note' }, '物品需求数据待补充');
  if (!requirement.items.length) return h('div', { className: 'rp-item-note' }, requirement.incomplete ? '物品需求数据待补充' : emptyText);
  return h(React.Fragment, null, h('div', { className: 'rp-items', 'aria-label': label },
    ...requirement.items.map(item => h('span', {
      key: item.key, className: `rp-item ${item.enough === null ? 'pending' : item.enough ? 'enough' : 'short'}`,
      title: `${item.name}：${item.owned === null ? '库存待读取' : `持有 ${item.owned}，需要 ${item.needed}，${item.enough ? '足够' : `还需 ${item.needed - item.owned}`}`}${item.equipment ? '；仅计未锁定、未装备且达到要求星级的装备' : ''}`,
    }, `${item.enough === null ? '？ ' : item.enough ? '✓ ' : ''}${item.name}${item.needed === null ? '' : ` ${item.owned ?? '?'}/${item.needed}`}`))),
    requirement.incomplete && h('div', { className: 'rp-item-note' }, '其他物品需求数据待补充'));
}

function ShipTable({ rows, onToggleIgnore, canIgnore }) {
  return h('div', { className: 'rp-table-wrap' }, h('table', null,
    h('thead', null, h('tr', null, ...['舰娘 / 持有编号', '等级', '改造状态', '下一形态 / 改造航路', '操作'].map(label => h('th', { key: label, scope: 'col' }, label)))),
    h('tbody', null, ...rows.map(row => h('tr', { key: row.instanceId },
      h('td', { className: 'rp-cell-name' }, h('div', { className: 'rp-ship' }, row.name), h('div', { className: 'rp-sub' }, h('span', { className: 'rp-ship-type' }, `${row.type} · `), `#${row.instanceId}${row.locked ? ' · 已锁定' : ''}`)),
      h('td', { className: 'rp-cell-level' }, `Lv.${row.level}`, row.status === 'leveling' && h('div', { className: 'rp-sub' }, `还差 ${row.remaining} 级`)),
      h('td', { className: 'rp-cell-status' }, h('span', { className: `rp-pill ${row.status}` }, LABELS[row.status]), row.ignored && h('div', { className: 'rp-sub' }, '已忽略')),
      h('td', { className: 'rp-cell-next' }, h('span', { className: 'rp-next-label' }, row.nextName ? `${row.nextName} · Lv.${row.nextLevel}${isFinal(row) ? '（可选切换）' : ''}` : row.status === 'final' ? '已到达最终形态' : '—'),
        row.nextId > 0 && h(MaterialRequirements, { requirement: row.requirement }),
        h('details', null, h('summary', null, '详情'), h('p', null, row.reason), h('p', null, row.route.map(form => form.name).join(' → '), row.cycle ? ' → ↻' : ''),
          row.nextId > 0 && requirementsDiffer(row.requirement, row.finalRequirement) && h('div', { className: 'rp-final-items' },
            h('div', { className: 'rp-sub' }, '至最终改造物品总和'),
            h(MaterialRequirements, { requirement: row.finalRequirement, emptyText: '无需额外物品', label: '至最终改造所需物品，数量为持有/需要' })))),
      h('td', { className: 'rp-cell-action' }, h('button', { className: 'rp-ignore', disabled: !canIgnore, onClick: () => onToggleIgnore(row), 'aria-label': `${row.ignored ? '取消忽略' : '忽略'} ${row.name} #${row.instanceId}` }, row.ignored ? '取消忽略' : '忽略'))
    )))
  ));
}

function ShipList({ rows, accountId, ignoreStore }) {
  const [status, setStatus] = useState('unfinished');
  const [query, setQuery] = useState('');
  const [typeId, setTypeId] = useState('');
  const [sort, setSort] = useState('status');
  const [lockedOnly, setLockedOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [ignoreState, setIgnoreState] = useState(() => readIgnoreState(ignoreStore, accountId));
  const [notice, setNotice] = useState('');
  useEffect(() => ignoreStore.subscribe?.(accountId, () => {
    const next = readIgnoreState(ignoreStore, accountId);
    setIgnoreState(previous => next.error ? { ...previous, error: next.error } : next);
  }), [ignoreStore, accountId]);
  const ignoredIds = useMemo(() => new Set(ignoreState.ids), [ignoreState.ids]);
  const decorated = useMemo(() => rows.map(row => ({ ...row, ignored: ignoredIds.has(row.instanceId) })), [rows, ignoredIds]);
  const scoped = useMemo(() => decorated.filter(row => (!lockedOnly || row.locked) && !row.ignored), [decorated, lockedOnly]);
  const ignoredCount = useMemo(() => decorated.filter(row => (!lockedOnly || row.locked) && row.ignored).length, [decorated, lockedOnly]);
  const totals = useMemo(() => summarize(scoped), [scoped]);
  const filtered = useMemo(() => filterRows(decorated, { status, query, typeId, sort, lockedOnly }), [decorated, status, query, typeId, sort, lockedOnly]);
  const typeOptions = useMemo(() => [...new Map(rows.map(row => [row.typeId, row.type])).entries()].sort((a, b) => a[0] - b[0]), [rows]);
  const pages = Math.max(1, Math.ceil(filtered.length / 50));
  const safePage = Math.min(page, pages - 1);
  useEffect(() => setPage(0), [status, query, typeId, sort, lockedOnly]);
  const stat = (label, short, value, target) => h('button', { className: `rp-stat rp-stat-${target}`, 'data-count': value, onClick: () => setStatus(target) }, h('strong', null, value), h('span', { className: 'rp-wide-label' }, label), h('span', { className: 'rp-compact-label' }, short));
  const statuses = [['all', '全部'], ['unfinished', '未最终改造'], ['ready', '等级已达标'], ['leveling', '尚需练级'], ['final', '已最终改造'], ['cycle', '循环形态'], ['unknown', '数据待确认'], ['ignored', `已忽略 (${ignoredCount})`]];
  const toggleIgnore = row => {
    const ids = new Set(ignoreState.ids);
    if (row.ignored) ids.delete(row.instanceId); else ids.add(row.instanceId);
    try {
      ignoreStore.save(accountId, [...ids]);
      setIgnoreState({ ids: [...ids], error: '' });
      setNotice(`${row.ignored ? '已取消忽略' : '已忽略'} ${row.name} #${row.instanceId}${row.ignored ? '' : '，可在“已忽略”中恢复'}。`);
    } catch (error) { setIgnoreState(previous => ({ ...previous, error: `保存忽略设置失败：${error.message}` })); }
  };
  return h(React.Fragment, null,
    h('div', { className: 'rp-stats' }, stat('已最终改造', '已完成', totals.completed, 'final'), stat('未最终改造', '未完成', totals.ready + totals.leveling, 'unfinished'), stat('等级已达标', '等级达标', totals.ready, 'ready'), stat('状态待确认', '待确认', totals.unknown, 'unknown')),
    h('div', { className: 'rp-toolbar rp-list-meta' },
      h('label', null, h('input', { type: 'checkbox', checked: lockedOnly, onChange: e => setLockedOnly(e.target.checked) }), '仅看锁定舰娘'),
      h('span', { className: 'rp-muted rp-wide-label' }, `未忽略 ${totals.total} 艘 · 已忽略 ${ignoredCount} 艘 · 重复船逐艘显示`),
      h('span', { className: 'rp-muted rp-compact-label' }, `${totals.total} 艘 · 忽略 ${ignoredCount}`)),
    h('div', { className: 'rp-filters', 'aria-label': '改造状态筛选' }, ...statuses.map(([id, label]) => h('button', { key: id, className: status === id ? 'active' : '', 'aria-pressed': status === id, onClick: () => setStatus(id) }, label))),
    h('div', { className: 'rp-toolbar rp-query-controls' },
      h('input', { className: 'rp-search', type: 'text', placeholder: '搜索舰名、读音或持有编号…', 'aria-label': '搜索舰娘', value: query, onChange: e => setQuery(e.target.value) }),
      h('select', { className: 'rp-compact-status', 'aria-label': '改造状态', value: status, onChange: e => setStatus(e.target.value) }, ...statuses.map(([id, label]) => h('option', { key: id, value: id }, label))),
      h('select', { 'aria-label': '舰种', value: typeId, onChange: e => setTypeId(e.target.value) }, h('option', { value: '' }, '全部舰种'), ...typeOptions.map(([id, label]) => h('option', { key: id, value: id }, label))),
      h('select', { 'aria-label': '排序', value: sort, onChange: e => setSort(e.target.value) }, ...Object.entries({ status: '按改造状态', remaining: '距下次改造最近', level: '等级从高到低', name: '按舰名' }).map(([id, label]) => h('option', { key: id, value: id }, label)))),
    h('div', { className: 'rp-note rp-wide-rule' }, '可改造只看等级，忽略图纸、材料与资源。已满足最终改造规则的循环切换不列入“等级已达标”。'),
    ignoreState.error && h('p', { className: 'rp-warning', role: 'alert' }, ignoreState.error),
    notice && h('p', { className: 'rp-ignore-notice', role: 'status' }, notice),
    filtered.length ? h(ShipTable, { rows: filtered.slice(safePage * 50, safePage * 50 + 50), onToggleIgnore: toggleIgnore, canIgnore: !!accountId }) : h('div', { className: 'rp-empty' }, '没有符合条件的舰娘。试试更换筛选条件。'),
    h('div', { className: 'rp-pagination' }, h('span', { 'aria-live': 'polite' }, `筛选结果 ${filtered.length} 艘 · ${safePage + 1} / ${pages} 页`),
      h('button', { disabled: safePage === 0, onClick: () => setPage(safePage - 1) }, '上一页'), h('button', { disabled: safePage >= pages - 1, onClick: () => setPage(safePage + 1) }, '下一页')));
}

function BadgeView({ rows, basic, loadAvatar }) {
  const [theme, setTheme] = useState('ocean');
  const [title, setTitle] = useState('我的改二舰队');
  const [name, setName] = useState('');
  const [images, setImages] = useState(new Map());
  const [progress, setProgress] = useState(0);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState('');
  const canvas = useRef(null);
  const totals = useMemo(() => summarizeBadge(rows), [rows]);
  const groups = useMemo(() => groupBadgeRows(rows), [rows]);
  const date = useMemo(() => new Date().toLocaleDateString('zh-CN'), []);
  const displayName = name || basic.api_nickname || '我的镇守府';
  useEffect(() => {
    let stopped = false;
    setLoading(true); setProgress(0);
    loadBadgeImages(rows, loadAvatar, canvas.current.ownerDocument.defaultView, done => setProgress(done), () => stopped)
      .then(result => { if (!stopped) { setImages(result); setLoading(false); } })
      .catch(e => { if (!stopped) { setError(e.message); setLoading(false); } });
    return () => { stopped = true; };
  }, [rows, loadAvatar, retry]);
  useEffect(() => {
    try { drawBadge(canvas.current, rows, { theme, title, name: displayName, date }, images); setError(''); }
    catch (e) { setError(e.message); }
  }, [rows, images, theme, title, displayName, date]);
  return h(React.Fragment, null,
    h('div', { className: 'rp-badge-controls' },
      h('label', null, '名片标题', h('input', { type: 'text', maxLength: 32, value: title, onChange: e => setTitle(e.target.value) })),
      h('label', null, '署名', h('input', { type: 'text', maxLength: 32, placeholder: basic.api_nickname || '我的镇守府', value: name, onChange: e => setName(e.target.value) })),
      h('label', null, '配色', h('select', { 'aria-label': '配色', value: theme, onChange: e => setTheme(e.target.value) }, h('option', { value: 'ocean' }, '深海薄荷'), h('option', { value: 'paper' }, '航海手记')))),
    h('div', { className: 'rp-toolbar' }, h('button', { className: 'rp-primary', disabled: loading || !rows.length, onClick: async () => {
      try { await downloadBadge(canvas.current); setError(''); } catch (e) { setError(`导出失败：${e.message}`); }
    } }, loading ? `头像加载中 ${progress}/${rows.length}` : '导出高清 PNG'),
    !loading && images.size < rows.length && h('button', { onClick: () => setRetry(value => value + 1) }, '重试缺失头像')),
    h('p', { className: 'rp-note', 'aria-live': 'polite' }, loading ? '正在读取舰娘头像，完成后即可导出。' : images.size < rows.length ? `${rows.length - images.size} 个头像暂缺，以舰名占位；可重试加载，或直接导出当前名片。` : '头像已就绪。名片按舰娘去重，达到改二即点亮；未持有与尚未改二统一灰显。'),
    error && h('p', { role: 'alert', className: 'rp-warning' }, error),
    h('article', { className: `rp-badge-preview ${theme}`, 'aria-label': '改二进度名片' },
      h('p', { className: 'rp-brand' }, 'KAI NI / FLEET BADGE'), h('h2', null, title || '我的改二舰队'),
      h('p', { className: 'rp-badge-byline' }, `${displayName} / ${date}`),
      h('div', { className: 'rp-badge-total' }, h('strong', null, `${totals.percent}%`), h('span', null, `${totals.completed} / ${totals.total} 位舰娘已达成`)),
      h('div', { className: 'rp-progress' }, h('div', { style: { width: `${totals.percent}%` } })),
      ...groups.map(group => h('section', { key: group.rows[0].typeId, className: 'rp-badge-group' },
        h('h3', null, group.name, h('span', null, `${group.rows.filter(row => row.completed).length} / ${group.rows.length}`)),
        h('div', { className: 'rp-portrait-grid' }, ...group.rows.map(row => h('div', { key: row.familyId, className: `rp-portrait-tile ${row.completed ? 'done' : 'pending'}`, title: row.targetName, 'aria-label': `${row.name}，${row.completed ? '改二已达成' : '未达成'}` },
          h('div', { className: 'rp-portrait' }, images.has(row.masterId) ? h('img', { className: images.get(row.masterId).naturalWidth / images.get(row.masterId).naturalHeight <= 2 ? 'rp-portrait-compact' : '', src: images.get(row.masterId).src, alt: '', draggable: false }) : row.name.slice(0, 1)),
          h('span', { className: 'rp-portrait-name' }, row.name), h('small', null, row.completed ? '● 已改二' : '○ 未达成')))))),
      h('p', { className: 'rp-badge-foot' }, '改造航路 / poi · 以当前持有形态判断 · 每位舰娘只统计一次')),
    h('canvas', { ref: canvas, hidden: true, 'aria-hidden': true }));
}

function App({ ships = {}, master = {}, types = {}, basic = {}, useitems, resources, equips, upgrades, materialTable, loadAvatar = NO_AVATAR, ignoreStore = browserIgnoreStore, demo = false, onOpenLarge, onReturnToPanel, detached = false, initialTab = 'list' }) {
  const [tab, setTab] = useState(initialTab === 'badge' ? 'badge' : 'list');
  const graph = useMemo(() => buildGraph(master), [master]);
  const analyzed = useMemo(() => analyze(ships, graph, types), [ships, graph, types]);
  const inventory = useMemo(() => buildInventory({ useitems, resources, equips, ships }), [useitems, resources, equips, ships]);
  const upgradeIndex = useMemo(() => buildUpgradeIndex(upgrades), [upgrades]);
  const rows = useMemo(() => {
    const byForm = new Map();
    return analyzed.map(row => {
      if (!byForm.has(row.masterId)) byForm.set(row.masterId, {
        requirement: requirementsFor(row.masterId, row.nextId, inventory, materialTable, upgradeIndex),
        finalRequirement: finalRequirementsFor(row.masterId, graph, inventory, materialTable, upgradeIndex),
      });
      return { ...row, ...byForm.get(row.masterId) };
    });
  }, [analyzed, graph, inventory, materialTable, upgradeIndex]);
  const badges = useMemo(() => buildBadgeRows(ships, graph, types), [ships, graph, types]);
  const accountId = basic.api_member_id ? String(basic.api_member_id) : '';
  return h('section', { className: 'rp' }, h('style', null, styles),
    h('div', { className: 'rp-content' }, h('header', { className: 'rp-header' }, h('div', { className: 'rp-title' },
      h('div', { className: 'rp-brand' }, 'POI / FLEET REMODEL ARCHIVE'), h('h1', null, '改造航路'), h('p', { className: 'rp-muted' }, '查看改造状态，记录每一次成长。')),
    h('div', { className: 'rp-header-actions' }, h('div', { className: 'rp-tabs', 'aria-label': '插件页面' }, ...[['list', '改造清单'], ['badge', '改二名片']].map(([id, label]) => h('button', { key: id, className: tab === id ? 'active' : '', 'aria-pressed': tab === id, onClick: () => setTab(id) }, label))),
      (detached ? onReturnToPanel : onOpenLarge) && h('button', { className: 'rp-window-control', onClick: () => detached ? onReturnToPanel() : onOpenLarge(tab) }, detached ? '返回侧栏' : '打开大窗'))),
    demo && h('div', { className: 'rp-note rp-warning' }, '演示数据 · 此页面不代表你的实际舰队'),
    !graph.master.size ? h('div', { className: 'rp-empty' }, '等待游戏主数据。请登录游戏；若仍无数据，请刷新游戏以接收主数据。') :
      !rows.length ? h('div', { className: 'rp-empty' }, '尚未收到持有舰娘数据，请回到母港。') :
        tab === 'list' ? h(ShipList, { key: accountId, rows, accountId, ignoreStore }) : h(BadgeView, { rows: badges, basic, loadAvatar })));
}

module.exports = { App, ShipList, BadgeView, MaterialRequirements };
