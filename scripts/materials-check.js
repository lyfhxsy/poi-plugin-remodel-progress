'use strict';
const { chromium } = require('@playwright/test');
const esbuild = require('esbuild');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
(async () => {
  const output = path.resolve(__dirname, '../artifacts');
  fs.mkdirSync(output, { recursive: true });
  const bundle = await esbuild.build({ stdin: { resolveDir: path.resolve(__dirname, '..'), contents: `
    const React = require('react'); const {createRoot} = require('react-dom/client');
    const {App} = require('./src/App');
    const root = createRoot(document.getElementById('root'));
    const form=(id,name,next,lv)=>({api_id:id,api_name:name,api_aftershipid:String(next),api_afterlv:lv,api_stype:9});
    const data={master:[form(136,'大和改',911,88),form(911,'大和改二',916,93),form(916,'大和改二重',911,93)],
      ships:[{api_id:1,api_ship_id:136,api_lv:90,api_locked:1}],types:{9:{api_name:'战舰'}},basic:{api_member_id:1},
      useitems:{58:{api_count:3},78:{api_count:0},75:{api_count:2}},equips:[],
      ignoreStore:{load:()=>[],save:()=>{}},demo:true};
    window.updateStock=()=>{data.useitems={58:{api_count:3},78:{api_count:1},75:{api_count:3}};render();};
    window.updateRequirements=()=>{data.materialTable={'136-911':{fromId:136,toId:911,blueprint:9,newarm:2,factory:3}};
      data.upgrades=[{api_current_ship_id:136,api_id:911,api_drawing_count:1,api_arms_mat_count:0}];render();};
    window.showUnrecorded=()=>{data.materialTable={};render();};
    window.showLongRoute=()=>{data.master=[form(1,'演示舰',2,20),form(2,'演示舰改',3,60),form(3,'演示舰改二',4,90),form(4,'演示舰改三',0,0)];
      data.ships=[{api_id:1,api_ship_id:1,api_lv:99,api_locked:1}];
      data.materialTable={'1-2':{fromId:1,toId:2},'2-3':{fromId:2,toId:3,blueprint:2,report:1},'3-4':{fromId:3,toId:4,blueprint:3}};
      data.upgrades=[];data.useitems={58:{api_count:4},78:{api_count:1}};render();};
    function render(){root.render(React.createElement(App,data));}render();
  ` }, bundle: true, write: false, platform: 'browser' });
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  try {
    const page = await browser.newPage(); const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<div id="root"></div><style>body{margin:0;background:#0c1825}</style>');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.locator('.rp-item').first().waitFor();
    assert.equal(await page.locator('.rp-item.enough').count(), 1);
    assert.equal(await page.locator('.rp-item.short').count(), 3);
    assert.match(await page.locator('.rp-item.enough').innerText(), /改装设计图 3\/3/);
    assert.match(await page.locator('.rp-item.short').first().innerText(), /新型炮熕兵装资材 2\/3/);
    const labels = await page.locator('.rp-item').allTextContents();
    assert.match(labels[2], /战斗详报 0\/1/);
    assert.equal(labels.some(label => label.includes('缺')), false);
    assert.equal(await page.getByText('改造与忽略规则', { exact: true }).count(), 0);
    assert.equal(await page.getByText('下次改造物品：持有/需要 · 绿色足够，红色不足', { exact: true }).count(), 0);
    for (const width of [1100, 560, 320]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.locator('#root').evaluate(el => el.scrollWidth > el.clientWidth + 1), false);
      const overlap = await page.locator('tbody tr').evaluate(row => {
        const boxes = [...row.children].map(el => el.getBoundingClientRect());
        return boxes.some((a,i)=>boxes.slice(i+1).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1));
      });
      assert.equal(overlap, false, 'material tags must not overlap action or status');
      if (width === 560) await page.screenshot({ path: path.join(output, 'remodel-items-preview.png') });
    }
    await page.evaluate(() => window.updateStock());
    await page.waitForFunction(() => document.querySelectorAll('.rp-item.enough').length === 3);
    assert.equal(await page.locator('.rp-item.short').count(), 1);
    await page.evaluate(() => window.updateRequirements());
    await page.waitForFunction(() => document.querySelector('.rp-items')?.textContent.includes('改装设计图 3/1'));
    assert.match(await page.locator('.rp-items').innerText(), /工厂资源 0\/3/);
    assert.doesNotMatch(await page.locator('.rp-items').innerText(), /新型兵装资材/);
    await page.evaluate(() => window.showUnrecorded());
    await page.getByText('其他物品需求数据待补充', { exact: true }).waitFor();
    assert.match(await page.locator('.rp-items').innerText(), /改装设计图 3\/1/);
    await page.evaluate(() => window.showLongRoute());
    await page.getByText('下一形态无需额外物品', { exact: true }).waitFor();
    assert.equal(await page.getByText('判断依据', { exact: true }).count(), 0);
    assert.equal(await page.locator('details').count(), 1);
    await page.locator('details summary').click();
    await page.getByText('至最终改造物品总和', { exact: true }).waitFor();
    assert.match(await page.locator('.rp-final-items').innerText(), /改装设计图 4\/5/);
    assert.equal(await page.locator('.rp-final-items .rp-item.short').count(), 1);
    assert.equal(await page.locator('.rp-final-items .rp-item.enough').count(), 1);
    assert.equal(await page.locator('#root').evaluate(el => el.scrollWidth > el.clientWidth + 1), false);
    await page.setViewportSize({ width: 560, height: 700 });
    await page.screenshot({ path: path.join(output, 'remodel-final-items-preview.png') });
    assert.deepEqual(errors, []);
    console.log('Material colors, live inventory updates and 1100/560/320px layouts passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
