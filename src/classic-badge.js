'use strict';
const { summarizeBadge } = require('./core');
function classicLayout(groups) {
  const primary = groups.filter(group => ['DD','CL','CA','BB','CVL','CV'].includes(group.code));
  const secondary = groups.filter(group => !primary.includes(group));
  let row = 0;
  const placed = primary.map(group => {
    const item = { ...group, startRow: row, columns: 12, x: 202, labelX: 187, countX: 562 };
    row += Math.ceil(group.rows.length / 12); return item;
  });
  let sideRow = Math.max(0,row - 2);
  for (const group of secondary) {
    placed.push({ ...group, code: group.code === 'AUX' ? 'AX' : group.code, startRow: sideRow, columns: 5, x: 622, labelX: 610, countX: 795 });
    sideRow += Math.ceil(group.rows.length / 5);
  }
  return { width: 850, height: Math.max(320,(Math.max(row,sideRow,1)-1)*24+72), groups: placed };
}
function cover(ctx,image,x,y,width,height) {
  const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height;
  const scale=Math.max(width/w,height/h);
  ctx.save();ctx.beginPath();ctx.rect(x,y,width,height);ctx.clip();
  ctx.drawImage(image,x+(width-w*scale)/2,y+(height-h*scale)/2,w*scale,h*scale);ctx.restore();
}
function contain(ctx,image,x,y,width,height) {
  const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height;
  const scale=Math.min(width/w,height/h);
  ctx.drawImage(image,x+(width-w*scale)/2,y+(height-h*scale)/2,w*scale,h*scale);
}
function drawPortrait(ctx,image,width,height,adjustment) {
  const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height;
  const baseScale=height*2/h, scale=baseScale*(adjustment?.scale??1);
  const x=width-140-w*scale/2+(adjustment?.offsetX??0), y=-height/8+(adjustment?.offsetY??0);
  ctx.drawImage(image,x,y,w*scale,h*scale);
}
function portraitCrop(image){
  const width=image.naturalWidth||image.width,height=image.naturalHeight||image.height;
  const size=Math.min(width,height);
  return [(width-size)/2,(height-size)/2,size,size];
}
function portrait(ctx,image,x,y,width,height){
  ctx.drawImage(image,...portraitCrop(image),x,y,width,height);
}
function drawRoom(ctx,width,height,options) {
  if(options.background) cover(ctx,options.background,0,0,width,height);
  else {
    const room=options.roomImages||{};
    ctx.fillStyle='#c5b8a5';ctx.fillRect(0,0,width,height);
    ctx.save();ctx.scale(width/850,height/320);
    const ratio=850/800;
    const layer=(name,x,y,alignRight=false)=>{
      const image=room[name];if(!image)return;
      const w=image.naturalWidth*ratio,h=image.naturalHeight*ratio;
      ctx.drawImage(image,alignRight?850-w:x,y,w,h);
    };
    layer('floor',0,150*ratio);layer('wall',0,-125*ratio);layer('object',0,-125*ratio);
    layer('outside',210,-125*ratio);layer('window',210,-125*ratio);
    const desk=options.furniture?.desk;
    const offset=['016','017','021','026','037','046','057'].includes(desk)?-140:['042a','042b'].includes(desk)?70:0;
    layer('desk',0,7+offset);layer('chest',0,-125*ratio,true);
    ctx.restore();
  }
  ctx.fillStyle=`rgba(128,128,128,${1-(options.brightness??65)/100})`;ctx.fillRect(0,0,width,height);
}
function drawClassicBadge(canvas,rows,options,images,groups) {
  const layout=classicLayout(groups),{width,height}=layout;
  canvas.width=width*2;canvas.height=height*2;
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('无法创建图片画布');
  ctx.scale(2,2);drawRoom(ctx,width,height,options);
  if(options.portraitImage)drawPortrait(ctx,options.portraitImage,width,height,options.portraitAdjustment);
  const text=(value,x,y,size=14,align='left',maxWidth)=>{
    ctx.save();ctx.font=`${size}px "Times New Roman","SimSun",serif`;ctx.textAlign=align;
    ctx.lineJoin='round';ctx.strokeStyle='#111';ctx.lineWidth=size>=18?3:2;ctx.fillStyle='#fff';
    ctx.strokeText(String(value),x,y,maxWidth);ctx.fillText(String(value),x,y,maxWidth);ctx.restore();
  };
  const nameBelow = options.namePosition === 'below';
  if(nameBelow) text(options.name||'Nameless Admiral',85,184,16,'center',164);
  else text(options.name||'Nameless Admiral',20,24,20,'left',176);
  if(options.profileImage)(options.profileIsShip===false?cover:portrait)(ctx,options.profileImage,35,60,100,100);
  ctx.strokeStyle='#292929';ctx.lineWidth=2;ctx.strokeRect(35,60,100,100);
  text(`Lv. ${options.level||'?'}`,85,nameBelow?205:173,12,'center');
  text(options.serverName||'Unknown Server',85,nameBelow?221:189,12,'center',164);
  const hex=(x,y)=>{
    const half=8,r=16*Math.sqrt(3)/2;
    ctx.beginPath();ctx.moveTo(x+r,y);ctx.lineTo(x+r*2,y+half);ctx.lineTo(x+r*2,y+24);
    ctx.lineTo(x+r,y+32);ctx.lineTo(x,y+24);ctx.lineTo(x,y+half);ctx.closePath();
  };
  for(const group of layout.groups){
    const rowCount=Math.ceil(group.rows.length/group.columns),middle=16+group.startRow*24+(rowCount-1)*12;
    text(group.code,group.labelX,middle+4,14,'right');
    text(`${group.rows.filter(row=>row.completed).length}/${group.rows.length}`,group.countX,middle+4,12);
    group.rows.forEach((row,index)=>{
      const line=group.startRow+Math.floor(index/group.columns),x=group.x+(index%group.columns)*16*Math.sqrt(3)+(line%2?8*Math.sqrt(3):0),y=line*24;
      ctx.save();hex(x,y);ctx.clip();
      ctx.fillStyle=`rgba(230,241,246,${(options.hexOpacity??33)/100})`;ctx.fillRect(x,y,28,32);
      const image=images.get(row.masterId);
      if(row.completed&&image)portrait(ctx,image,x-2,y-4,32,40);
      ctx.restore();hex(x,y);ctx.strokeStyle='rgba(22,22,22,.9)';ctx.lineWidth=.8;ctx.stroke();
    });
  }
  const totals=summarizeBadge(rows),ratio=totals.total?totals.completed/totals.total:0;
  const gradient=ctx.createLinearGradient(540,0,840,0);
  for(const [stop,color]of [[0,'#a00000'],[.33,'#ff9900'],[.66,'#dddd33'],[1,'#00a000']])gradient.addColorStop(stop,color);
  ctx.fillStyle='rgba(255,255,255,.2)';ctx.fillRect(540,height-20,300,8);
  ctx.fillStyle=gradient;ctx.fillRect(540,height-20,300*ratio,8);ctx.strokeStyle='#222';ctx.lineWidth=1;ctx.strokeRect(540,height-20,300,8);
  text(`${totals.completed}/${totals.total} (${(ratio*100).toFixed(1)}%)`,840,height-25,20,'right');
  ctx.font='10px "Times New Roman",serif';ctx.fillStyle='rgba(255,255,255,.5)';ctx.fillText(options.date||'',5,height-5);
  return canvas;
}
module.exports={ classicLayout,drawClassicBadge,portraitCrop };
