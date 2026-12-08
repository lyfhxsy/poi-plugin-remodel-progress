'use strict';
const { chromium, expect } = require('@playwright/test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startPreview } = require('./preview');
const { normalizeShipSearch } = require('../src/ship-search');

(async () => {
  const server = await startPreview(4181);
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const output = path.resolve(__dirname, '../artifacts'); fs.mkdirSync(output, { recursive: true });
  const measurements = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1800, height: 760 } });
    const errors = []; context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
    const page = await context.newPage();
    for (const panel of [700, 560, 420, 320]) {
      await page.goto(`http://127.0.0.1:4181/?embedded=1&panel=${panel}`);
      await page.locator('tbody tr').first().waitFor();
      assert.equal(await page.locator('table').evaluate(table => getComputedStyle(table).display), 'block');
      const top = await page.locator('tbody tr').first().boundingBox();
      const visible = await page.locator('tbody tr').evaluateAll(rows => rows.filter(row => row.getBoundingClientRect().bottom <= innerHeight).length);
      assert.ok(top.y < 400, `panel ${panel}: first row begins too low (${top.y})`);
      assert.ok(visible >= (panel >= 420 ? 3 : 1), `panel ${panel}: too few visible rows (${visible})`);
      const overflow = await page.locator('tbody tr').evaluateAll(rows => rows.some(row => row.scrollWidth > row.clientWidth + 1));
      assert.equal(overflow, false);
      assert.equal(await page.locator('#root').evaluate(root => root.scrollWidth > root.clientWidth + 1), false);
      await page.locator('#root').screenshot({ path: path.join(output, `layout-panel-${panel}.png`) });
      await page.getByRole('textbox', { name: '搜索舰娘' }).fill('Samuel');
      await expect(page.locator('tbody tr')).toHaveCount(1);
      const overlap = await page.locator('tbody tr').evaluate(row => {
        const boxes = [...row.children].map(cell => cell.getBoundingClientRect());
        return boxes.some((a, i) => boxes.slice(i + 1).some(b => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1));
      });
      assert.equal(overlap, false, `panel ${panel}: long name overlaps another cell`);
      measurements.push({ panel, viewport: 1800, firstRowTop: Math.round(top.y), visibleRows: visible });
      if (panel === 560) await page.locator('#root').screenshot({ path: path.join(output, 'layout-long-name.png') });
    }
    await page.goto('http://127.0.0.1:4181/?embedded=1&panel=560');
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', { name: '打开大窗', exact: true }).click();
    const popup = await popupPromise;
    await popup.setViewportSize({ width: 1200, height: 850 });
    await popup.locator('tbody tr').first().waitFor();
    assert.equal(await popup.locator('table').evaluate(table => getComputedStyle(table).display), 'table');
    await popup.getByRole('button',{name:'全部',exact:true}).click();
    for(const viewport of [{width:1200,height:850},{width:1200,height:500},{width:700,height:500}]){
      await popup.setViewportSize(viewport);
      await popup.locator('.rp').evaluate(element=>{element.scrollTop=0;});
      await popup.mouse.move(viewport.width/2,viewport.height/2);
      await popup.mouse.wheel(0,1800);
      await popup.waitForFunction(()=>document.querySelector('.rp').scrollTop>0,{},{timeout:3000});
      await popup.locator('.rp').evaluate(element=>{element.scrollTop=element.scrollHeight;});
      await expect(popup.locator('.rp-pagination')).toBeInViewport();
      assert.equal(await popup.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    }
    await popup.setViewportSize({width:1200,height:850});
    await popup.locator('.rp').evaluate(element=>{element.scrollTop=0;});
    const previewData=await(await popup.request.get('http://127.0.0.1:4181/data.json')).json();
    const searchForm=previewData.ships.map(ship=>previewData.master.find(form=>Number(form.api_id)===ship.api_ship_id)).find(form=>/[時龍鶴風雲長]/u.test(form.api_name));
    assert.ok(searchForm);
    await popup.getByRole('textbox',{name:'搜索舰娘'}).fill(normalizeShipSearch(searchForm.api_name));
    await expect(popup.locator('tbody tr').first()).toContainText(searchForm.api_name);
    await popup.getByRole('textbox',{name:'搜索舰娘'}).fill('');
    await popup.screenshot({ path: path.join(output, 'layout-large-window.png'), fullPage: false });
    await popup.getByRole('textbox', { name: '搜索舰娘' }).fill('睦月');
    await popup.getByRole('button', { name: '忽略 睦月 #3', exact: true }).click();
    await expect(page.getByRole('combobox', { name: '改造状态' })).toContainText('已忽略 (1)');
    await popup.getByRole('button', { name: '已忽略 (1)', exact: true }).click();
    await popup.getByRole('button', { name: '取消忽略 睦月 #3', exact: true }).click();
    await expect(page.getByRole('combobox', { name: '改造状态' })).toContainText('已忽略 (0)');
    await page.getByRole('button', { name: '打开大窗', exact: true }).click();
    assert.equal(context.pages().length, 2);
    const closed = popup.waitForEvent('close');
    await popup.getByRole('button', { name: '返回侧栏', exact: true }).click();
    await closed;
    await page.getByRole('combobox', { name: '改造状态' }).selectOption('ignored');
    await page.getByText('没有符合条件的舰娘。试试更换筛选条件。').waitFor();
    await page.getByRole('button', { name: '生成名片', exact: true }).click();
    await expect(page.getByRole('button', { name: '导出高清 PNG', exact: true })).toBeEnabled();
    assert.equal(await page.locator('#root').evaluate(root => root.scrollWidth > root.clientWidth + 1), false);
    await page.locator('#root').screenshot({ path: path.join(output, 'layout-badge-panel.png') });
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ result: 'PASS', measurements, checks: ['按面板宽度切换', '首屏可见多艘船', '长外文舰名不重叠', '侧栏无横向溢出', '打开大窗/返回侧栏', '重复打开聚焦已有窗口', '双窗口忽略同步', '小窗名片与导出'] }, null, 2));
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
