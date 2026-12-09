'use strict';
const React = require('react');
const { summarizeBadge } = require('./core');
const { collectionGroups, loadBadgeImagesWithRetry, loadImage, drawBadge, downloadBadge } = require('./badge');
const { FURNITURE, DEFAULT_FURNITURE, FURNITURE_PRESETS, furnitureFiles,mergeRoomLayers } = require('./furniture');
const { normalizeShipSearch } = require('./ship-search');
const h = React.createElement;
const { useState, useMemo, useEffect, useRef } = React;

function ProgressView({ rows }) {
  const [status, setStatus] = useState('all'), [query, setQuery] = useState('');
  const totals = useMemo(() => summarizeBadge(rows), [rows]);
  const groups = useMemo(() => collectionGroups(rows).map(group => ({ ...group, total: group.rows.length,
    completed: group.rows.filter(row => row.completed).length,
    rows: group.rows.filter(row => (status === 'all' || row.completed === (status === 'done')) &&
      (!query.trim() || normalizeShipSearch(`${row.name} ${row.targetName}`).includes(normalizeShipSearch(query.trim())))),
  })).filter(group => group.rows.length), [rows, status, query]);
  return h('div', { className: 'rp-collection' },
    h('div', { className: 'rp-collection-totals' },
      ...[['已改二', totals.completed], ['未改二', totals.total - totals.completed], ['完成率', `${totals.percent}%`]].map(([label, value]) =>
        h('div', { key: label }, h('strong', null, value), h('span', null, label)))),
    h('div', { className: 'rp-toolbar rp-collection-filters' },
      ...[['all', '全部'], ['done', '已改二'], ['pending', '未改二']].map(([id, label]) => h('button', { key: id, className: status === id ? 'active' : '', 'aria-pressed': status === id, onClick: () => setStatus(id) }, label)),
      h('input', { className: 'rp-search', type: 'text', placeholder: '搜索舰娘', 'aria-label': '搜索改二进度', value: query, onChange: event => setQuery(event.target.value) })),
    ...groups.map(group => h('section', { key: group.code, className: 'rp-collection-group' },
      h('div', { className: 'rp-collection-heading' }, h('h2', null, group.name), h('span', null, `${group.completed}/${group.total}`)),
      h('div', { className: 'rp-name-grid' }, ...[...group.rows].sort((a, b) => Number(b.completed) - Number(a.completed)).map(row =>
        h('div', { key: row.familyId, className: `rp-collection-ship ${row.completed ? 'done' : 'pending'}`, 'aria-label': `${row.name}，${row.completed ? '已改二' : '未改二'}` },
          h('span', { 'aria-hidden': true }, row.completed ? '✓' : '○'), row.name))))),
    !groups.length && h('div', { className: 'rp-empty' }, '没有符合条件的舰娘。'));
}

function BadgeView({ rows, basic, serverName: hostServerName, loadAvatar, loadFurniture, ownedShips = [], active = true }) {
  const [name, setName] = useState('');
  const [namePosition, setNamePosition] = useState('above');
  const [images, setImages] = useState(new Map()), [attempt, setAttempt] = useState(1), [loading, setLoading] = useState(true);
  const [fallbacks,setFallbacks]=useState(new Map());
  const [retry, setRetry] = useState(0), [error, setError] = useState(''), [background, setBackground] = useState(null);
  const [furniture,setFurniture]=useState(DEFAULT_FURNITURE),[room,setRoom]=useState({images:{},furniture:DEFAULT_FURNITURE});
  const [brightness,setBrightness]=useState(65),[hexOpacity,setHexOpacity]=useState(33),[serverOverride,setServerName]=useState('');
  const [roomLoading,setRoomLoading]=useState(false),[roomError,setRoomError]=useState(false),[roomRetry,setRoomRetry]=useState(0);
  const [avatarChoice,setAvatarChoice]=useState('auto'),[uploadedAvatar,setUploadedAvatar]=useState(null);
  const [avatarQuery, setAvatarQuery] = useState('');
  const [portraitChoice,setPortraitChoice]=useState('none'),[uploadedPortrait,setUploadedPortrait]=useState(null);
  const [portraitQuery, setPortraitQuery] = useState('');
  const [portraitImage,setPortraitImage]=useState(null),[portraitStatus,setPortraitStatus]=useState('');
  const [portraitScale,setPortraitScale]=useState(100),[portraitOffsetX,setPortraitOffsetX]=useState(0),[portraitOffsetY,setPortraitOffsetY]=useState(0);
  const portraitCache=useRef(new Map());
  const roomCache=useRef(new Map());
  const sortedShips = useMemo(() => [...ownedShips].sort((left, right) => right.level-left.level || left.instanceId-right.instanceId), [ownedShips]);
  const highestShip=sortedShips[0];
  const selectedShip=avatarChoice==='auto'?highestShip:ownedShips.find(ship=>`ship-${ship.instanceId}`===avatarChoice);
  const query = normalizeShipSearch(avatarQuery.trim());
  const matchingShips = sortedShips.filter(ship => !query || normalizeShipSearch(`${ship.name} ${ship.reading || ''} ${ship.instanceId}`).includes(query));
  const avatarOptions = sortedShips.filter(ship => matchingShips.includes(ship) || avatarChoice===`ship-${ship.instanceId}`);
  const portraitSearch = normalizeShipSearch(portraitQuery.trim());
  const matchingPortraitShips = sortedShips.filter(ship => !portraitSearch || normalizeShipSearch(`${ship.name} ${ship.reading || ''} ${ship.instanceId}`).includes(portraitSearch));
  const portraitOptions = sortedShips.filter(ship => matchingPortraitShips.includes(ship) || portraitChoice===`ship-${ship.instanceId}`);
  const selectedPortraitShip=portraitChoice==='auto'?selectedShip:ownedShips.find(ship=>`ship-${ship.instanceId}`===portraitChoice);
  const portraitSource=portraitChoice==='upload'?uploadedPortrait:selectedPortraitShip;
  const portraitRows = [...new Map([
    ...rows.filter(row => row.completed),
    ...(selectedShip ? [selectedShip] : []),
  ].map(row => [row.masterId, row])).values()];
  const profileImage = avatarChoice==='upload' ? uploadedAvatar : selectedShip ? images.get(selectedShip.masterId) : null;
  const missingPortraits = portraitRows.filter(row => !images.has(row.masterId)||fallbacks.has(row.masterId));
  const emptyPortraits = portraitRows.filter(row => !images.has(row.masterId));
  const serverName=serverOverride||hostServerName||'';
  const preset=FURNITURE_PRESETS.find(item=>FURNITURE.every(group=>item.selection[group.key]===furniture[group.key]));
  const canvas = useRef(null), previousAttempt = useRef(null);
  const date = useMemo(() => new Date().toLocaleDateString('zh-CN'), []);
  const portraitKey = portraitRows.map(row => row.masterId).join(',');
  const displayName = name || basic.api_nickname || '我的镇守府';
  useEffect(() => {
    if (!active || (previousAttempt.current?.key === `${portraitKey}:${retry}` && previousAttempt.current.loader === loadAvatar)) return;
    let stopped = false;
    setLoading(true); setAttempt(1);
    loadBadgeImagesWithRetry(portraitRows, loadAvatar, canvas.current.ownerDocument.defaultView, (partial, currentAttempt, replacements) => {
      if (!stopped) {
        setAttempt(currentAttempt);
        setImages(previous => new Map([...previous, ...partial]));
        setFallbacks(replacements);
      }
    }, () => stopped).then(result => {
      if (!stopped) {
        previousAttempt.current = { key: `${portraitKey}:${retry}`, loader: loadAvatar };
        setImages(result.images); setFallbacks(result.fallbacks); setLoading(false);
      }
    }).catch(reason => { if (!stopped) { setError(reason.message); setLoading(false); } });
    return () => { stopped = true; };
  }, [portraitKey, loadAvatar, active, retry]);
  useEffect(()=>{
    if(!active)return;
    let stopped=false;setRoomLoading(true);setRoomError(false);
    const entries=Object.entries(furnitureFiles(furniture));
    Promise.allSettled(entries.map(async([layer,file])=>{
      if(!roomCache.current.has(file)){
        const promise=loadFurniture(file).then(source=>loadImage(canvas.current.ownerDocument.defaultView,source)).then(image=>{
          if(!image)throw new Error('家具图片无法解码');return image;
        }).catch(reason=>{roomCache.current.delete(file);throw reason;});
        roomCache.current.set(file,promise);
      }
      return [layer,await roomCache.current.get(file)];
    })).then(results=>{
      if(stopped)return;
      const successful={},failed=[],messages=[];
      results.forEach((result,index)=>{
        const [layer]=entries[index];
        if(result.status==='fulfilled')successful[layer]=result.value[1];
        else{failed.push(layer);messages.push(`${FURNITURE.find(group=>group.key===layer).label}：${result.reason.message}`);}
      });
      setRoom(previous=>mergeRoomLayers(previous,furniture,successful,failed));
      setRoomLoading(false);setRoomError(failed.length>0);setError(messages.length?`家具加载失败：${messages.join('；')}`:'');
    });
    return()=>{stopped=true;};
  },[active,furniture,loadFurniture,roomRetry]);
  useEffect(() => {
    if (!active) return;
    try { drawBadge(canvas.current, rows, { name: displayName, namePosition, date, level: basic.api_level, background, furniture:room.furniture,roomImages:room.images,brightness,hexOpacity,serverName,profileImage,profileIsShip:avatarChoice!=='upload',portraitImage,portraitAdjustment:{scale:Math.max(1,Number(portraitScale)||100)/100,offsetX:Number(portraitOffsetX)||0,offsetY:Number(portraitOffsetY)||0} }, images); }
    catch (reason) { setError(reason.message); }
  }, [rows, images, displayName, namePosition, date, basic.api_level, background, active, room,brightness,hexOpacity,serverName,profileImage,avatarChoice,portraitImage,portraitScale,portraitOffsetX,portraitOffsetY]);
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    setPortraitStatus('');
    if (!portraitSource) { setPortraitImage(null); return; }
    if (portraitSource instanceof canvas.current.ownerDocument.defaultView.Image) { setPortraitImage(portraitSource); return; }
    const view = canvas.current.ownerDocument.defaultView, masterId = portraitSource.masterId;
    if (portraitCache.current.has(masterId)) { setPortraitImage(portraitCache.current.get(masterId)); return; }
    setPortraitStatus('立绘加载中'); setPortraitImage(null);
    (async () => {
      try {
        let source = await loadAvatar.characterFull?.(masterId, true);
        if (!source) source = await loadAvatar.characterFull?.(masterId);
        if (!source) throw new Error('本机立绘缓存缺失');
        const image = await loadImage(view, source);
        if (!image) throw new Error('立绘图片无法解码');
        if (stopped) return;
        portraitCache.current.set(masterId, image); setPortraitImage(image); setPortraitStatus('');
      } catch (reason) {
        const fallback = reason?.handled ? await loadImage(view, reason.handled) : null;
        if (stopped) return;
        if (fallback) { portraitCache.current.set(masterId, fallback); setPortraitImage(fallback); setPortraitStatus('已使用本机立绘'); return; }
        portraitCache.current.delete(masterId); setPortraitStatus('本机立绘缺失');
      }
    })();
    return () => { stopped = true; };
  }, [active, portraitSource, loadAvatar]);
  const chooseLocalImage = async(event,avatar=false,portrait=false) => {
    const file = event.target.files[0]; event.target.value = '';
    if (!file) return;
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) throw new Error('请选择 12 MB 以内的 PNG、JPEG 或 WebP 图片');
      const view = canvas.current.ownerDocument.defaultView, url = view.URL.createObjectURL(file);
      try {
        const image = new view.Image(); image.src = url; await image.decode();
        if(portrait){setUploadedPortrait(image);setPortraitChoice('upload');setPortraitStatus('已使用上传立绘');}
        else if(avatar){setUploadedAvatar(image);setAvatarChoice('upload');}
        else setBackground(image);
        setError('');
      } finally { view.URL.revokeObjectURL(url); }
    } catch (reason) { setError(reason.message); }
  };
  return h('div', { className: 'rp-card-builder rp-card-classic' },
    h('div', { className: 'rp-badge-controls' },
      h('label', null, '署名', h('input', { type: 'text', maxLength: 32, placeholder: basic.api_nickname || '我的镇守府', value: name, onChange: event => setName(event.target.value) })),
      h('label', null, '署名位置', h('select', {'aria-label':'署名位置',value:namePosition,onChange:event=>setNamePosition(event.target.value)},
        h('option',{value:'above'},'头像上方'),h('option',{value:'below'},'头像下方')))),
    h('div', { className: 'rp-toolbar' },
      h('button', { className: 'rp-primary', disabled: roomLoading || emptyPortraits.length > 0 || !rows.length, onClick: async () => {
        try { await downloadBadge(canvas.current); setError(''); } catch (reason) { setError(reason.message); }
      } }, '导出高清 PNG'),
      h('label', { className: 'rp-upload' }, '背景图片', h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', 'aria-label': '背景图片', onChange: event=>chooseLocalImage(event) })),
      background && h('button', { onClick: () => setBackground(null) }, '移除背景'),
      loading && h('span', { className: 'rp-muted', role: 'status' }, `${attempt > 1 ? `正在重试头像（第 ${attempt}/3 次）` : '头像加载中'} · ${portraitRows.length-missingPortraits.length}/${portraitRows.length}`)),
    missingPortraits.length > 0 && (fallbacks.size > 0 || !loading) && h('div', { className: 'rp-portrait-error', role: 'alert' },
      h('strong', null, `${missingPortraits.length} 张头像加载失败`),
      h('div', null, missingPortraits.map(row => `${row.targetName || row.name}${fallbacks.has(row.masterId)?`（暂用${fallbacks.get(row.masterId).name}）`:''}`).join('、')),
      !loading && h('button', { onClick: () => setRetry(value => value + 1) }, '重试头像')),
    error && h('p', { role: 'alert', className: 'rp-warning' }, error),
    h('canvas', { ref: canvas, className: 'rp-card-canvas', role: 'img', 'aria-label': '改二进度名片' }),
    h('div',{className:'rp-classic-options'},
      h('div',{className:'rp-classic-controls'},
        h('label',null,'家具套组',h('select',{'aria-label':'家具套组',value:preset?.id||'custom',onChange:event=>{
          const selected=FURNITURE_PRESETS.find(item=>item.id===event.target.value);
          if(selected){setFurniture({...selected.selection});setBackground(null);}
        }},h('option',{value:'custom',disabled:true},'自定义'),...FURNITURE_PRESETS.map(item=>h('option',{key:item.id,value:item.id},item.label)))),
        ...FURNITURE.map(group=>h('label',{key:group.key},group.label,h('select',{'aria-label':group.label,value:furniture[group.key],onChange:event=>{
          setFurniture(previous=>({...previous,[group.key]:event.target.value}));setBackground(null);
        }},...group.options.map(option=>h('option',{key:option.value,value:option.value},option.label))))),
        h('label',null,'背景显色',h('input',{type:'range',min:20,max:100,value:brightness,'aria-label':'背景显色',onChange:event=>setBrightness(Number(event.target.value))})),
        h('label',null,'格子透明度',h('input',{type:'range',min:0,max:100,value:hexOpacity,'aria-label':'格子透明度',onChange:event=>setHexOpacity(Number(event.target.value))})),
        h('label',null,'服务器',h('input',{type:'text',maxLength:28,value:serverOverride,placeholder:hostServerName||'Unknown Server',onChange:event=>setServerName(event.target.value)})),
        h('label',null,'头像舰娘',
          h('input',{type:'text','aria-label':'搜索头像舰娘',placeholder:'搜索舰名',value:avatarQuery,onChange:event=>setAvatarQuery(event.target.value)}),
          h('select',{'aria-label':'头像舰娘',value:avatarChoice,onChange:event=>setAvatarChoice(event.target.value)},
          h('option',{value:'auto'},'最高等级舰娘'),h('option',{value:'none'},'不显示'),uploadedAvatar&&h('option',{value:'upload'},'上传的头像'),
          query&&!matchingShips.length&&h('option',{value:'no-results',disabled:true},'没有匹配的舰娘'),
          ...avatarOptions.map(ship=>h('option',{key:ship.instanceId,value:`ship-${ship.instanceId}`},`${ship.name} · Lv.${ship.level}`)))),
        h('label',null,'立绘舰娘',
          h('input',{type:'text','aria-label':'搜索立绘舰娘',placeholder:'搜索舰名',value:portraitQuery,onChange:event=>setPortraitQuery(event.target.value)}),
          h('select',{'aria-label':'立绘舰娘',value:portraitChoice,onChange:event=>setPortraitChoice(event.target.value)},
          h('option',{value:'auto'},'跟随头像'),h('option',{value:'none'},'不显示'),uploadedPortrait&&h('option',{value:'upload'},'上传的立绘'),
          portraitQuery&&!matchingPortraitShips.length&&h('option',{value:'no-results',disabled:true},'没有匹配的舰娘'),
          ...portraitOptions.map(ship=>h('option',{key:ship.instanceId,value:`ship-${ship.instanceId}`},`${ship.name} · Lv.${ship.level}`))))),
        h('label',null,'立绘缩放（%）',h('input',{type:'number',min:1,step:1,value:portraitScale,'aria-label':'立绘缩放',onChange:event=>setPortraitScale(event.target.value)})),
        h('label',null,'立绘左右（负左正右）',h('input',{type:'number',step:1,value:portraitOffsetX,'aria-label':'立绘左右偏移',onChange:event=>setPortraitOffsetX(event.target.value)})),
        h('label',null,'立绘上下（负上正下）',h('input',{type:'number',step:1,value:portraitOffsetY,'aria-label':'立绘上下偏移',onChange:event=>setPortraitOffsetY(event.target.value)})),
      h('div',{className:'rp-toolbar'},h('label',{className:'rp-upload'},'上传头像',h('input',{type:'file',accept:'image/png,image/jpeg,image/webp','aria-label':'上传头像',onChange:event=>chooseLocalImage(event,true)})),
        h('label',{className:'rp-upload'},'上传立绘',h('input',{type:'file',accept:'image/png,image/jpeg,image/webp','aria-label':'上传立绘',onChange:event=>chooseLocalImage(event,false,true)})),
        portraitStatus&&h('span',{className:'rp-muted',role:'status'},portraitStatus),
        roomLoading&&h('span',{className:'rp-muted',role:'status'},'家具加载中'),roomError&&h('button',{onClick:()=>setRoomRetry(value=>value+1)},'重试家具'))));
}
module.exports = { ProgressView, BadgeView };
