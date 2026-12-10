/* ============================================================
   demo-data.js — window.DemoData
   Обновлен для поддержки структуры variants
   ============================================================ */
window.DemoData = (function () {
  'use strict';

  var catalog = [
    { id: 'TCM_15_0_3_10',  article: 'KZ015153/1', name: 'Модуль TCM 15/0+3-10',  width: 15, height: 15, cableMin: 3,  cableMax: 10, isFiller: false, color: '#8F7BF2' },
    { id: 'TCM_20_0_6_13',  article: 'KZ020203/1', name: 'Модуль TCM 20/0+6-13',  width: 20, height: 20, cableMin: 6,  cableMax: 13, isFiller: false, color: '#E06BD8' },
    { id: 'TCM_30_0_13_23', article: 'KZ030303/2', name: 'Модуль TCM 30/0+13-23', width: 30, height: 30, cableMin: 13, cableMax: 23, isFiller: false, color: '#2E7CF6' },
    { id: 'TCM_40_0_21_32', article: 'KZ040403/1', name: 'Модуль TCM 40/0+21-32', width: 40, height: 40, cableMin: 21, cableMax: 32, isFiller: false, color: '#39C6E0' },
    { id: 'TCM_60_0_34_54', article: 'KZ060603/1', name: 'Модуль TCM 60/0+34-54', width: 60, height: 60, cableMin: 34, cableMax: 54, isFiller: false, color: '#F2A93B' },
    { id: 'TCM_90_0_52_78', article: 'KZ090903/1', name: 'Модуль TCM 90/0+52-78', width: 90, height: 90, cableMin: 52, cableMax: 78, isFiller: false, color: '#F0645C' },
    { id: 'FB_15_0', article: 'FB015000/0', name: 'Модуль FB 15/0', width: 15, height: 15, cableMin: 0, cableMax: 0, isFiller: true, color: '#93A3B8' },
    { id: 'FB_20_0', article: 'FB020000/0', name: 'Модуль FB 20/0', width: 20, height: 20, cableMin: 0, cableMax: 0, isFiller: true, color: '#8797AC' },
    { id: 'FB_30_0', article: 'FB030000/0', name: 'Модуль FB 30/0', width: 30, height: 30, cableMin: 0, cableMax: 0, isFiller: true, color: '#7C8DA3' },
    { id: 'FB_40_0', article: 'FB040000/0', name: 'Модуль FB 40/0', width: 40, height: 40, cableMin: 0, cableMax: 0, isFiller: true, color: '#71829A' },
    { id: 'FB_60_0', article: 'FB060000/0', name: 'Модуль FB 60/0', width: 60, height: 60, cableMin: 0, cableMax: 0, isFiller: true, color: '#66788F' },
    { id: 'FB_90_0', article: 'FB090000/0', name: 'Модуль FB 90/0', width: 90, height: 90, cableMin: 0, cableMax: 0, isFiller: true, color: '#5B6C84' }
  ];

  var presets = [
    { name: 'Одиночная 1×1 · 180×120',   columns: 1, rows: 1, windowWidth: 180, windowHeight: 120, compressionWidth: 30, hasFlange: true },
    { name: 'Портретная 1×3 · 180×120',  columns: 1, rows: 3, windowWidth: 180, windowHeight: 120, compressionWidth: 30, hasFlange: true },
    { name: 'Ландшафтная 3×2 · 180×120', columns: 3, rows: 2, windowWidth: 180, windowHeight: 120, compressionWidth: 30, hasFlange: true }
  ];

  function seedModules() {
    var arr = [];
    function add(id, col, row, x, y) { arr.push({ moduleId: id, col: col, row: row, x: x, y: y }); }
    add('TCM_90_0_52_78', 0, 0, 0, 0);
    add('FB_90_0', 0, 0, 90, 0);
    for (var i = 0; i < 6; i++) { add('FB_30_0', 0, 0, i * 30, 90); }
    for (var r = 1; r <= 2; r++) {
      add('TCM_90_0_52_78', 0, r, 0, 0);
      add('TCM_90_0_52_78', 0, r, 90, 0);
      for (var j = 0; j < 6; j++) { add('FB_30_0', 0, r, j * 30, 90); }
    }
    return arr;
  }

  function build() {
    return {
      host1c: false,
      catalog: catalog,
      presets: presets,
      variants: [
        {
          id: 'V0001',
          title: 'МКК 1x3 · 180x120 (стандарт)',
          key: { cols: 1, rows: 3, w: 180, h: 120 },
          originalLayout: {
            config: {
              frameName: 'Рама TCM 1×3 · 180×120',
              columns: 1, rows: 3,
              windowWidth: 180, windowHeight: 120, compressionWidth: 30,
              gridStep: 5, hasFlange: true,
              compressionBlockName: 'Компрессионный блок К-120 цинк.',
              anchorPlateName: 'Анкерная пластина Ex-120 цинк.'
            },
            modules: seedModules(),
            labels: {}
          },
          editedLayout: null,
          boxes: [
            { id: 'BOX-101', room1: 'A-101', room2: 'A-102', location: 'шп.14', cableDiameters: [10, 12, 14], useEdited: false },
            { id: 'BOX-102', room1: 'A-101', room2: 'A-103', location: 'шп.15', cableDiameters: [10, 12, 14], useEdited: false },
            { id: 'BOX-103', room1: 'B-201', room2: 'B-202', location: 'шп.20', cableDiameters: [10, 12, 14, 50], useEdited: false } // 50 мм не влезет в текущие модули!
          ]
        }
      ]
    };
  }

  return { build: build, catalog: catalog, presets: presets };
})();
