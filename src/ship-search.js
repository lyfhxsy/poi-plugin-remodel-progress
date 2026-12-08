'use strict';

const NAME_VARIANTS = {
  時:'时',長:'长',門:'门',陸:'陆',奧:'奥',國:'国',後:'后',
  龍:'龙',竜:'龙',鳳:'凤',鶴:'鹤',鷹:'鹰',鷲:'鹫',鯨:'鲸',鵜:'鹈',
  風:'风',雲:'云',霧:'雾',電:'电',響:'响',暁:'晓',曉:'晓',嵐:'岚',
  満:'满',滿:'满',皐:'皋',彌:'弥',漣:'涟',朧:'胧',綾:'绫',
  島:'岛',嶋:'岛',浜:'滨',濱:'滨',沖:'冲',磯:'矶',涼:'凉',巻:'卷',
  鈴:'铃',驤:'骧',飛:'飞',蒼:'苍',黒:'黑',沢:'泽',澤:'泽',
  歳:'岁',穂:'穗',蔵:'藏',樅:'枞',間:'间',橫:'横',髙:'高',
  択:'择',擇:'择',倉:'仓',橋:'桥',戸:'户',戶:'户',號:'号',稲:'稻',
};

function normalizeShipSearch(value) {
  return [...value.normalize('NFKC').toLocaleLowerCase()].map(character => NAME_VARIANTS[character] || character).join('');
}

module.exports = { normalizeShipSearch };
