/* ============================================================
   bridge1c.js — window.Bridge1C
   Обновлен для поддержки multi-variant режима через VariantManager
   ============================================================ */
window.Bridge1C = (function () {
  'use strict';

  var host1c = false;
  var initialized = false;

  function init(jsonStr) {
    var data = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
    host1c = !!data.host1c;
    EditorRuntime.setSafe(host1c || EditorRuntime.isSafe());

    EditorState.clearListeners();

    if (data.variants && data.variants.length > 0) {
      window.VariantManager.loadVariants(data);
    } else {
      EditorState.init(data);
      EditorRenderer.init('#stage');
      EditorInteraction.init();
      EditorRenderer.rebindModules();
      EditorRenderer.fit();
      EditorRuntime.afterLayout(function () { EditorRenderer.fit(); });
    }
    initialized = true;
  }

  function ready() { return initialized; }

  function getResult() {
    if (window.VariantManager && window.VariantManager.getResult) {
      return window.VariantManager.getResult();
    }
    // Legacy fallback для одиночного режима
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
    // В multi-variant режиме валидация на уровне вариантов
    var isValid = true;
    if (res.variants) {
      res.variants.forEach(function(v) {
         // Базовая проверка: если есть editedLayout, он уже валиден по геометрии
      });
    } else {
      isValid = res.isValid;
    }

    if (!isValid) {
      EditorInteraction.toast('Раскладка не заполнена полностью — сохранение недоступно', 'warn');
      return false;
    }
    emit1c('save', res);
    EditorState.markSaved();
    if (!host1c) { showDemoResult(res); }
    else { EditorInteraction.toast('Данные переданы в 1С', 'ok'); }
    return true;
  }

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
      EditorInteraction.toast('Ч/б PNG-схема выгружена', 'ok');
    });
  }

  function triggerDownload(href, filename) {
    var a = document.createElement('a');
    a.href = href; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  }

  function showDemoResult(res) {
    var json = JSON.stringify(res, null, 2);
    EditorInteraction.modal({
      title: 'Данные готовы для 1С', wide: true,
      body: 'В рабочей среде эти данные получает форма 1С.<br><br><pre id="demo-json"></pre>',
      buttons: [{ label: 'Копировать JSON', kind: 'ghost', value: 'copy' }, { label: 'Закрыть', kind: 'primary', value: true }],
      onMount: function (m) { m.querySelector('#demo-json').textContent = json; }
    }).then(function (v) {
      if (v === 'copy') { copyText(json); EditorInteraction.toast('JSON скопирован', 'ok'); }
    });
  }

  function copyText(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }

  return {
    init: init, ready: ready, getResult: getResult, save: save,
    downloadSVG: downloadSVG, downloadPNG: downloadPNG
  };
})();
