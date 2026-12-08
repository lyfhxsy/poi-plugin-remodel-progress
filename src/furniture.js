'use strict';
const FURNITURE = require('./data/furniture.json');
const DEFAULT_FURNITURE = Object.fromEntries(FURNITURE.map(group => [group.key, group.default]));
const FURNITURE_PRESETS = [
  ['default','镇守府',{}],
  ['green','新绿',{floor:'004',wall:'023',window:'012'}],
  ['spring','春色',{floor:'024',wall:'035',window:'030'}],
  ['chocolate','巧克力',{floor:'021',wall:'007',desk:'033',chest:'007',window:'010'}],
  ['mutsuki','睦月',{floor:'024',wall:'035',desk:'059',window:'040'}],
  ['uzuki','卯月',{floor:'039',wall:'040',desk:'062',window:'041'}],
  ['beach','海滨茶屋',{floor:'038',wall:'039',desk:'052',chest:'040',window:'039'}],
].map(([id,label,selection])=>({id,label,selection:id==='default'?{...DEFAULT_FURNITURE}:{...DEFAULT_FURNITURE,desk:'000',object:'000',chest:'000',...selection}}));
const TYPES = [...new Set(FURNITURE.find(group => group.key === 'window').options.map(option => option.type).filter(Boolean))];
const ALLOWED_FILES = new Set(FURNITURE.flatMap(group => group.options.map(option => option.file).filter(Boolean)));
for (const outside of FURNITURE.find(group => group.key === 'outside').options) {
  for (const type of TYPES) ALLOWED_FILES.add(`outside/${outside.value}${type}.webp`);
}
function furnitureFiles(selection) {
  const files = {};
  for (const group of FURNITURE) {
    const option = group.options.find(item => item.value === selection[group.key]);
    if (option?.file) files[group.key] = option.file;
  }
  const window = FURNITURE.find(group => group.key === 'window').options.find(item => item.value === selection.window);
  const outside = `outside/${selection.outside}${window?.type}.webp`;
  if (window?.type && ALLOWED_FILES.has(outside)) files.outside = outside;
  return files;
}
function mergeRoomLayers(previous,selection,successful,failed){
  const blocked=new Set(failed);
  if(blocked.has('window')||blocked.has('outside')){blocked.add('window');blocked.add('outside');}
  const applied={...selection};
  for(const layer of blocked)applied[layer]=previous.furniture[layer];
  const images={};
  for(const layer of Object.keys(furnitureFiles(applied))){
    if(!blocked.has(layer)&&successful[layer])images[layer]=successful[layer];
    else if(previous.images[layer])images[layer]=previous.images[layer];
  }
  return {images,furniture:applied};
}
module.exports = { FURNITURE, DEFAULT_FURNITURE, FURNITURE_PRESETS, ALLOWED_FILES, furnitureFiles,mergeRoomLayers };
