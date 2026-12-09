'use strict';
const PAGE = '模块:舰娘数据';
const SOURCE = 'https://zh.kcwiki.cn/wiki/模块:舰娘数据';
const API = 'https://zh.kcwiki.cn/api.php';
function revisionURL(content = false) {
  return `${API}?action=query&titles=${encodeURIComponent(PAGE)}&prop=revisions&rvprop=${content ? 'ids%7Ctimestamp%7Ccontent' : 'ids%7Ctimestamp'}&format=json&formatversion=2`;
}
function readRevision(response, needContent = false) {
  if (response.error) throw new Error(response.error.info || 'Wiki 接口错误');
  const page = response.query?.pages?.[0];
  const revision = page?.revisions?.[0];
  const text = revision?.content ?? revision?.['*'] ?? revision?.slots?.main?.content ?? revision?.slots?.main?.['*'];
  if (page?.missing || !Number.isSafeInteger(revision?.revid) || revision.revid <= 0 ||
      (needContent && (typeof text !== 'string' || !text.length))) throw new Error('Wiki 修订数据不完整');
  return { revision: revision.revid, timestamp: revision.timestamp, text };
}

// Parse data tables only. Downloaded Lua is never executed.
class TableReader {
  constructor(text, offset) { this.text = text; this.i = offset; }
  skip() {
    while (this.i < this.text.length) {
      if (/\s/.test(this.text[this.i])) this.i++;
      else if (this.text.startsWith('--[[', this.i)) {
        const end = this.text.indexOf(']]', this.i + 4);
        if (end < 0) throw new Error('Wiki 注释未结束');
        this.i = end + 2;
      } else if (this.text.startsWith('--', this.i)) {
        const end = this.text.indexOf('\n', this.i + 2);
        this.i = end < 0 ? this.text.length : end + 1;
      } else break;
    }
  }
  expect(char) { this.skip(); if (this.text[this.i++] !== char) throw new Error(`Wiki 表格式变化：需要 ${char}`); }
  value(depth = 0) {
    this.skip();
    if (depth > 32) throw new Error('Wiki 表嵌套过深');
    const char = this.text[this.i];
    if (char === '{') {
      this.i++; const data = Object.create(null); let index = 1;
      while (true) {
        this.skip();
        if (this.text[this.i] === '}') { this.i++; return data; }
        let key;
        if (this.text[this.i] === '[') {
          this.i++; key = this.value(depth + 1); this.expect(']'); this.expect('=');
        } else {
          const named = /^[A-Za-z_][A-Za-z_0-9]*\s*=/.exec(this.text.slice(this.i, this.i + 100));
          if (named) { key = named[0].slice(0, -1).trim(); this.i += named[0].length; }
          else key = index++;
        }
        data[key] = this.value(depth + 1);
        this.skip();
        if (this.text[this.i] === ',' || this.text[this.i] === ';') this.i++;
        else if (this.text[this.i] !== '}') throw new Error('Wiki 表缺少分隔符');
      }
    }
    if (char === '"' || char === "'") {
      this.i++; let result = '';
      while (this.i < this.text.length) {
        const next = this.text[this.i++];
        if (next === char) return result;
        if (next === '\\') {
          const escaped = this.text[this.i++];
          result += ({ n: '\n', r: '\r', t: '\t' })[escaped] ?? escaped;
        } else result += next;
      }
      throw new Error('Wiki 字符串未结束');
    }
    const scalar = /^(-?\d+(?:\.\d+)?|true\b|false\b|nil\b)/.exec(this.text.slice(this.i, this.i + 50));
    if (!scalar) throw new Error('Wiki 出现不支持的表达式');
    this.i += scalar[0].length;
    if (scalar[0] === 'nil') return null;
    if (scalar[0] === 'true') return true;
    if (scalar[0] === 'false') return false;
    return Number(scalar[0]);
  }
}
const TOKENS = {
  改装设计图: 'blueprint', 战斗详报: 'report', 试制甲板用弹射器: 'catapult',
  海外舰最新技术: 'overseas', 新型火炮兵装资材: 'gunmat', 新型炮熕兵装资材: 'gunmat',
  新型航空兵装资材: 'airmat', 新型兵装资材: 'newarm', 工厂资源: 'factory',
  高速建造材: 'torch', 高速建造资材: 'torch', 开发资材: 'devmat', 改修资材: 'revmat',
};
const EQUIP_PREFIX = /^(熟练瞭望员|熟練見張員|21号对空电探|22号对水上电探|新型高温高压缶|新型高温高压锅炉)/;
function parseWiki(text, successors = {}) {
  if (typeof text !== 'string' || text.length > 4 * 1024 * 1024) throw new Error('Wiki 正文大小异常');
  const records = [], books = new Map();
  const headers = /(?:^|\n)[ \t]*\["(\d+[a-z]?)"\]\s*=\s*\{/g;
  let match;
  while ((match = headers.exec(text))) {
    const reader = new TableReader(text, headers.lastIndex - 1);
    const data = reader.value();
    headers.lastIndex = reader.i;
    if (!Number.isSafeInteger(data.ID) || data.ID <= 0) continue;
    records.push(data); books.set(match[1], data.ID);
  }
  const ships = Object.create(null);
  for (const data of records) {
    const remodel = data['改造'];
    if (!remodel || !(remodel['等级'] > 0)) continue;
    const wikiTarget = books.get(String(remodel['改造后']));
    const toId = wikiTarget ?? Number(successors[data.ID]);
    if (!Number.isSafeInteger(toId) || toId <= 0) continue;
    const row = { fromId: data.ID, toId, equipCost: [], unknownCosts: [] };
    if (wikiTarget === undefined) row.partial = true;
    const raw = remodel['图纸'];
    if (raw != null && typeof raw !== 'string') throw new Error('Wiki 物品需求格式变化');
    for (const token of (raw || '').trim().split(/\s+/).filter(Boolean)) {
      const parsed = /^(.+)[x×](\d+)$/.exec(token);
      if (!parsed) { row.unknownCosts.push(token); continue; }
      const [, name, number] = parsed, count = Number(number);
      if (!Number.isSafeInteger(count) || count <= 0 || count > 1000000) throw new Error('Wiki 物品数量异常');
      if (Object.hasOwn(TOKENS, name)) row[TOKENS[name]] = (row[TOKENS[name]] || 0) + count;
      else if (EQUIP_PREFIX.test(name)) row.equipCost.push({ name, n: count });
      else row.unknownCosts.push(token);
    }
    ships[`${row.fromId}-${toId}`] = row;
  }
  if (!Object.keys(ships).length) throw new Error('Wiki 未解析到改造需求');
  return ships;
}
module.exports = { SOURCE, revisionURL, readRevision, parseWiki };
