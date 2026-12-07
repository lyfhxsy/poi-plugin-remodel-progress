'use strict';

const form = (id, name, next, level, sort, type = 2) => ({ api_id: id, api_name: name, api_aftershipid: String(next), api_afterlv: level, api_sort_id: sort, api_stype: type });
const master = [
  form(1, '甲', 2, 20, 101), form(2, '甲改', 3, 60, 102), form(3, '甲改二', 4, 90, 106), form(4, '甲改三', 0, 0, 109),
  form(10, '乙', 11, 80, 201, 11), form(11, '乙改二', 12, 85, 206, 11), form(12, '乙改二乙', 11, 90, 207, 11),
  form(20, '丙', 21, 20, 301), form(21, '丙改', 0, 0, 302),
  form(30, '同名', 31, 60, 401), form(31, '同名', 32, 60, 402), form(32, '同名', 30, 60, 403),
  form(40, '不完整', 999, 60, 501),
  form(147, 'Верный', 0, 0, 606),
  form(1501, '敌舰', 0, 0, 999),
];
const ship = (id, formId, level, locked = 1) => ({ api_id: id, api_ship_id: formId, api_lv: level, api_locked: locked });
const ships = [ship(1, 1, 20), ship(2, 1, 10), ship(3, 3, 99), ship(4, 11, 90), ship(5, 11, 89), ship(6, 21, 30, 0)];
const types = { 2: { api_name: '駆逐艦' }, 11: { api_name: '正規空母' } };

module.exports = { form, ship, master, ships, types };
