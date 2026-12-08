'use strict';

function gamePortraitFrame(image, marginMagic) {
  if (!Number.isFinite(marginMagic) || marginMagic < 0) throw new Error('缺少该舰娘的头像定位数据');
  const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
  const frameHeight = height * 176 / 182, frameWidth = frameHeight * 1.5;
  return [Math.max(0, Math.min(width-frameWidth, marginMagic*frameHeight)), height*3/182, frameWidth, frameHeight];
}

module.exports = { gamePortraitFrame };
