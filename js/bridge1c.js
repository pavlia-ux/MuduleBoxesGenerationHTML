/* ============================================================
   bridge1c.js — window.Bridge1C
   Обмен с 1С. Инициализация идемпотентна: повторный вызов из формы
   не создаёт дубли обработчиков. Никаких requestAnimationFrame.
   В режиме 1С выгрузка файлов идёт событием в форму, а не
   браузерным скачиванием (которое блокирует окно).
   ============================================================ */
window.Bridge1C = (function () {
  'use strict';

  var host1c = false;
  var initialized = false;

  function init(jsonStr) {
    var data = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
    host1c = !!data.host1c;
    EditorRuntime.setSafe(host1c || EditorRuntime.isSafe());

    // Снимаем прежние подписки — защита от двойного запуска
    EditorState.clearListeners();
    EditorState.init(data);
    EditorRenderer.init('#stage');
    EditorInteraction.init();
    EditorRenderer.rebindModules();

    // Раскладка по размеру — синхронно, при необходимости по событию load
    EditorRenderer.fit();
    EditorRuntime.afterLayout(function () { EditorRenderer.fit(); });
    initialized = true;
  }

  function ready() { return initialized; }

  function getResult() {
    var st = EditorState.get();
    var spec = EditorValidator.specification(st);
    var layout = st.modules.map(function (m) {
      var it = EditorState.item(m.moduleId);
      return {
        moduleId: m.moduleId, article: it ? it.article : '', name: it ? it.name : '',
        colIndex: m.col, rowIndex: m.row, x: m.x, y: m.y,
        width: it ? it.width : 0, height: it ? it.height : 0, isFiller: it ? !!it.isFiller : false
      };
    });
    return {
      frameConfig: JSON.parse(JSON.stringify(st.config)),
      layout: layout,
      labelOffsets: JSON.parse(JSON.stringify(st.labels)),
      displaySettings: { positionMode: st.ui.positionMode, posFontSize: st.ui.posFontSize },
      specification: spec.rows.map(function (r) {
        return { pos: r.pos, name: r.name, article: r.article, count: r.count, kind: r.kind };
      }),
      isValid: spec.isValid,
      svgString: EditorRenderer.serializeSVG()
    };
  }

  function emit1c(eventName, payload) {
    var link = document.getElementById('bridge-link');
    if (!link) { return; }
    link.setAttribute('data-event', eventName);
    link.setAttribute('data-payload', JSON.stringify(payload));
    link.click();
  }

  function save() {
    var res = getResult();
    if (!res.isValid) {
      EditorInteraction.toast('Раскладка не заполнена полностью — сохранение недоступно', 'warn');
      return false;
    }
    emit1c('save', res);
    EditorState.markSaved();
    if (!host1c) { showDemoResult(res); }
    else { EditorInteraction.toast('Раскладка передана в 1С', 'ok'); }
    return true;
  }

  function exportImage(cb) { EditorRenderer.exportPNG(cb); }

  function downloadSVG() {
    try {
      var str = EditorRenderer.serializeSVG();
      if (host1c) {
        emit1c('export-svg', { svgString: str });
        EditorInteraction.toast('SVG-схема передана в 1С', 'ok');
        return;
      }
      var blob = new Blob([str], { type: 'image/svg+xml;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      triggerDownload(url, 'raskladka-shema.svg');
      URL.revokeObjectURL(url);
      EditorInteraction.toast('Ч/б SVG-схема выгружена', 'ok');
    } catch (err) {
      EditorInteraction.toast('Ошибка экспорта SVG: ' + err.message, 'error');
    }
  }

  function downloadPNG() {
    EditorRenderer.exportPNG(function (err, dataURL) {
      if (err) { EditorInteraction.toast('Ошибка экспорта PNG: ' + err.message, 'error'); return; }
      if (host1c) {
        emit1c('export-png', { pngBase64: dataURL });
        EditorInteraction.toast('PNG-схема передана в 1С', 'ok');
        return;
      }
      triggerDownload(dataURL, 'raskladka-shema.png');
      EditorInteraction.toast('Ч/б PNG-схема выгружена (2×)', 'ok');
    });
  }

  function triggerDownload(href, filename) {
    var a = document.createElement('a');
    a.href = href; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  }

  function showDemoResult(res) {
    var short = {
      frameConfig: res.frameConfig, isValid: res.isValid,
      specification: res.specification, layout: res.layout,
      labelOffsets: res.labelOffsets, displaySettings: res.displaySettings,
      svgString: '<svg … ' + res.svgString.length + ' символов — ч/б схема, передаётся в 1С целиком>'
    };
    var json = JSON.stringify(short, null, 2);
    EditorInteraction.modal({
      title: 'Раскладка передана в документ 1С', wide: true,
      body: 'В рабочей среде эти данные получает форма 1С (событие <b>ПриНажатии</b> скрытой ссылки) ' +
        'и заполняет табличную часть спецификации и макет печатной формы.<br><br><pre id="demo-json"></pre>',
      buttons: [{ label: 'Копировать JSON', kind: 'ghost', value: 'copy' }, { label: 'Закрыть', kind: 'primary', value: true }],
      onMount: function (m) { m.querySelector('#demo-json').textContent = json; }
    }).then(function (v) {
      if (v === 'copy') { copyText(JSON.stringify(res, null, 2)); EditorInteraction.toast('JSON скопирован в буфер обмена', 'ok'); }
    });
  }

  function copyText(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) { /* буфер может быть недоступен */ }
    document.body.removeChild(ta);
  }

  return {
    init: init, ready: ready, getResult: getResult, save: save,
    exportImage: exportImage, downloadSVG: downloadSVG, downloadPNG: downloadPNG
  };
})();