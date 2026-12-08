'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {FURNITURE,DEFAULT_FURNITURE,furnitureFiles,ALLOWED_FILES,mergeRoomLayers}=require('../src/furniture');
const {createFurnitureLoader}=require('../src/host-furniture');
const {classicLayout}=require('../src/classic-badge');
const {collectionGroups}=require('../src/badge');
test('家具匹配窗户的窗外景色类型，不带景色的窗户不加载窗外图层',()=>{
  assert.equal(furnitureFiles(DEFAULT_FURNITURE).outside,'outside/day1.webp');
  const windows=FURNITURE.find(group=>group.key==='window').options;
  const noOutside=windows.find(option=>!option.type),second=windows.find(option=>option.type===2);
  assert.equal(furnitureFiles({...DEFAULT_FURNITURE,window:noOutside.value}).outside,undefined);
  const files=furnitureFiles({...DEFAULT_FURNITURE,window:second.value,outside:'night'});
  assert.equal(files.outside,'outside/night2.webp');
  assert.ok(Object.values(files).every(file=>ALLOWED_FILES.has(file)));
});
test('全部家具可从插件本地目录读取，MIME 与实际 WebP 格式一致',async()=>{
  const loader=createFurnitureLoader();
  for(const file of ALLOWED_FILES){
    const source=await loader(file);
    assert.match(source,/^data:image\/webp;base64,/);
    const bytes=Buffer.from(source.split(',')[1],'base64');
    assert.equal(bytes.subarray(0,4).toString(),'RIFF',file);
    assert.equal(bytes.subarray(8,12).toString(),'WEBP',file);
  }
  assert.equal(await loader('floor/001.webp'),await loader('floor/001.webp'));
  await assert.rejects(loader('../../config.cson'),/无效/);
  await assert.rejects(loader('https://www.sanya.moe/kcbadge/furniture/floor/001.webp'),/无效/);
});
test('经典排版扩展高度保留全部新舰娘，侧边辅助舰种不会覆盖主矩阵',()=>{
  const rows=[...Array.from({length:140},(_,id)=>({typeId:2,masterId:id})),...Array.from({length:16},(_,id)=>({typeId:16,masterId:200+id}))];
  const layout=classicLayout(collectionGroups(rows));
  assert.equal(layout.width,850);assert.ok(layout.height>320);
  assert.equal(layout.groups.reduce((n,group)=>n+group.rows.length,0),rows.length);
  assert.ok(layout.groups.every(group=>(group.startRow+Math.ceil(group.rows.length/group.columns)-1)*24+32<layout.height-20));
  assert.ok(layout.groups.find(group=>group.code==='AV').x>layout.groups.find(group=>group.code==='DD').countX);
});
test('部分家具失败保留对应的旧图片与位置，成功的其他图层仍然更新',()=>{
  const previous={furniture:DEFAULT_FURNITURE,images:{floor:'old floor',wall:'old wall'}};
  const selected={...DEFAULT_FURNITURE,floor:'003',wall:'002'};
  const room=mergeRoomLayers(previous,selected,{wall:'new wall'},['floor']);
  assert.equal(room.images.floor,'old floor');assert.equal(room.images.wall,'new wall');
  assert.equal(room.furniture.floor,'001');assert.equal(room.furniture.wall,'002');
});
test('窗外景色失败时保留原来的窗户配对，不混用不同窗口类型',()=>{
  const second=FURNITURE.find(group=>group.key==='window').options.find(option=>option.type===2);
  const previous={furniture:DEFAULT_FURNITURE,images:{window:'old window',outside:'old outside'}};
  const selected={...DEFAULT_FURNITURE,window:second.value,outside:'night'};
  const room=mergeRoomLayers(previous,selected,{window:'new window'},['outside']);
  assert.equal(room.images.window,'old window');assert.equal(room.images.outside,'old outside');
  assert.equal(room.furniture.window,'001');assert.equal(room.furniture.outside,'day');
});
