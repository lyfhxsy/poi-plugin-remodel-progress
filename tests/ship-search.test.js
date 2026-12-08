'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {normalizeShipSearch}=require('../src/ship-search');

test('舰名搜索兼容简繁字和常见日式异体，不改变展示舰名',()=>{
  for(const [query,name] of [
    ['时雨','時雨改三'],['龙凤','龍鳳改二'],['龍鳳','龍鳳改二'],
    ['龙骧','龍驤改二'],['晓','暁改二'],['曉','暁改二'],
    ['响','響'],['雾岛','霧島改二'],['长门','長門改二'],
    ['瑞鹤','瑞鶴改二甲'],['赤城','赤城改二'],['武藏','武蔵改二'],
    ['千岁','千歳航改二'],['瑞穗','瑞穂'],['仓桥','倉橋'],
  ])assert.ok(normalizeShipSearch(name).includes(normalizeShipSearch(query)),`${query} → ${name}`);
});

test('搜索兼容拉丁字母大小写和全角数字，保留假名读音',()=>{
  assert.equal(normalizeShipSearch('Ｊｏｈｎｓｔｏｎ'),normalizeShipSearch('Johnston'));
  assert.equal(normalizeShipSearch('伊１６８'),normalizeShipSearch('伊168'));
  assert.ok(normalizeShipSearch('時雨改三 しぐれ 123').includes(normalizeShipSearch('しぐれ')));
  assert.equal(normalizeShipSearch('時雨').includes(normalizeShipSearch('夕立')),false);
});
