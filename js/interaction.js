/* ============================================================
   interaction.js — window.EditorInteraction
   Каталог, перетаскивание, номера позиций, параметры, сервис.
   Для 1С: нет таймеров и requestAnimationFrame; статические
   обработчики навешиваются один раз (повторный init безопасен).
   ============================================================ */
window.EditorInteraction = (function () {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function plural(n, one, few, many) {
    var n10 = n % 10, n100 = n % 100;
    if (n10 === 1 && n100 !== 11) { return one; }
    if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) { return few; }
    return many;
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var DEFAULT_HUD = 'Перетащите модуль на раму · клик по номеру — выноска и полка · Ctrl — вся позиция';
  var drag = null, resizeGesture = null, lastWarnKey = '', prevSpecCounts = {}, stageNode;
  var activeLabelKey = null, activeLabelGroup = false;
  var staticBound = false, badMap = {};

  function init() {
    stageNode = $('stage');

    var motion = EditorRuntime.setMotion(!EditorRuntime.isSafe());
    EditorState.setUI({ motion: motion });
    $('safe-badge').hidden = !EditorRuntime.isSafe();

    buildSizeChips();
    buildPresetOptions();
    buildLabelPopover();

    if (!staticBound) {
      bindStaticDelegates();
      bindTopbar();
      bindCatalogControls();
      bindProps();
      bindKeyboard();
      bindStageDelegates();
      staticBound = true;
    }

    EditorState.on('change', refresh);
    EditorState.on('select', refresh);
    EditorState.on('ui', refresh);
    EditorState.on('saved', refresh);
    EditorState.on('zoom', function (p) {
      $('zoom-label').textContent = Math.round(p.k * 100) + '%';
      closeLabelPopover();
    });

    buildCatalogList();
    syncControls();
    refresh();
    setHud(DEFAULT_HUD);
  }

  /* ---------- Каталог ---------- */
  function buildSizeChips() {
    var st = EditorState.get(), sizes = [];
    st.catalog.forEach(function (it) { if (sizes.indexOf(it.width) < 0) { sizes.push(it.width); } });
    sizes.sort(function (a, b) { return a - b; });
    var html = '<button class="chip' + (st.ui.filterSize === 'all' ? ' active' : '') + '" data-size="all">Все</button>';
    sizes.forEach(function (s) {
      html += '<button class="chip' + (String(st.ui.filterSize) === String(s) ? ' active' : '') + '" data-size="' + s + '">' + s + '</button>';
    });
    $('size-chips').innerHTML = html;
  }

  function bindStaticDelegates() {
    $('size-chips').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.chip') : null;
      if (!btn) { return; }
      EditorState.setUI({ filterSize: btn.getAttribute('data-size') });
      var chips = $('size-chips').querySelectorAll('.chip');
      for (var i = 0; i < chips.length; i++) { chips[i].classList.remove('active'); }
      btn.classList.add('active');
      buildCatalogList();
    });
  }

  function thumbSVG(it) {
    var inner;
    if (it.isFiller) {
      inner = '<path d="M8 8 L36 36 M36 8 L8 36" stroke="' + it.color + '" stroke-width="2" opacity="0.85"/>';
    } else {
      inner = '<circle cx="22" cy="22" r="12.5" fill="#FCF9F1" stroke="' + it.color + '" stroke-width="2"/>' +
              '<circle cx="22" cy="22" r="7.5" fill="none" stroke="' + it.color + '" stroke-width="1.6"/>';
    }
    return '<svg class="mod-thumb" viewBox="0 0 44 44">' +
      '<rect x="4" y="4" width="36" height="36" fill="' + it.color + '" fill-opacity="0.16" stroke="' + it.color + '" stroke-width="2"/>' +
      inner + '</svg>';
  }

  function filteredCatalog() {
    var st = EditorState.get(), ui = st.ui;
    var q = ui.filterQuery.toLowerCase();
    var dia = ui.filterDia === '' ? null : Number(ui.filterDia);
    return st.catalog.filter(function (it) {
      if (ui.filterType === 'cable' && it.isFiller) { return false; }
      if (ui.filterType === 'filler' && !it.isFiller) { return false; }
      if (ui.filterSize !== 'all' && it.width !== Number(ui.filterSize)) { return false; }
      if (q && (it.name + ' ' + it.article).toLowerCase().indexOf(q) < 0) { return false; }
      if (dia !== null && !isNaN(dia)) {
        if (it.isFiller) { return false; }
        if (dia < it.cableMin || dia > it.cableMax) { return false; }
      }
      return true;
    });
  }

  function buildCatalogList() {
    var items = filteredCatalog(), list = $('catalog-list');
    $('catalog-count').textContent = items.length;
    if (!items.length) {
      list.innerHTML = '<div class="catalog-empty">Ничего не найдено.<br>Измените фильтры или диаметр кабеля.</div>';
      return;
    }
    var html = '';
    items.forEach(function (it) {
      var range = it.isFiller ? 'заглушка' : 'Ø ' + it.cableMin + '–' + it.cableMax;
      html += '<div class="mod-card" data-id="' + esc(it.id) + '" tabindex="0" title="Клик — автоустановка, перетащите — на раму">' +
        thumbSVG(it) +
        '<div class="mod-info"><div class="mod-name">' + esc(it.name) + '</div>' +
        '<div class="mod-meta"><span class="mod-size">' + it.width + '×' + it.height + '</span>' +
        '<span class="mod-range">' + esc(range) + '</span></div>' +
        '<div class="mod-article">' + esc(it.article) + '</div></div>' +
        '<div class="mod-side"><span class="mod-color" style="background:' + it.color + '"></span>' +
        '<span class="mod-used" data-id="' + esc(it.id) + '"></span></div></div>';
    });
    list.innerHTML = html;
    var cards = list.querySelectorAll('.mod-card');
    for (var i = 0; i < cards.length; i++) {
      (function (card) {
        var it = EditorState.item(card.getAttribute('data-id'));
        if (!it) { return; }
        d3.select(card).datum(it).call(
          d3.drag().filter(function (event) { return !event.button; })
            .on('start', function (event, d) { beginDrag(d, 'new', null, event); })
            .on('drag', moveDrag).on('end', endDrag)
        );
        card.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); autoPlace(it); }
        });
      })(cards[i]);
    }
    updateCatalogCounts();
  }

  function updateCatalogCounts() {
    var st = EditorState.get(), counts = {};
    st.modules.forEach(function (m) { counts[m.moduleId] = (counts[m.moduleId] || 0) + 1; });
    var els = $('catalog-list').querySelectorAll('.mod-used');
    for (var i = 0; i < els.length; i++) {
      var id = els[i].getAttribute('data-id');
      els[i].textContent = counts[id] ? '×' + counts[id] : '';
    }
  }

  function bindCatalogControls() {
    $('catalog-search').addEventListener('input', function () { EditorState.setUI({ filterQuery: this.value }); buildCatalogList(); });
    $('dia-filter').addEventListener('input', function () { EditorState.setUI({ filterDia: this.value }); buildCatalogList(); });
    $('type-seg').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.seg-btn') : null;
      if (!btn) { return; }
      EditorState.setUI({ filterType: btn.getAttribute('data-type') });
      var btns = $('type-seg').querySelectorAll('.seg-btn');
      for (var i = 0; i < btns.length; i++) { btns[i].classList.remove('active'); }
      btn.classList.add('active');
      buildCatalogList();
    });
  }

  /* ---------- Перетаскивание модулей ---------- */
  function beginDrag(item, mode, uid, event) {
    closeLabelPopover();
    drag = { item: item, mode: mode, uid: uid || null, moved: false, ok: false, cand: null, reason: '',
      sx: event.sourceEvent.clientX, sy: event.sourceEvent.clientY };
    document.body.classList.add('is-dragging');
    hideTip();
    if (mode === 'move') { EditorRenderer.setDragging(uid, true); }
    setHud(mode === 'copy' ? 'Копирование: отпустите над разрешённой зоной (зелёный контур)'
      : 'Отпустите над окном рамы · зелёный контур — можно, красный — запрещено');
  }

  function moveDrag(event) {
    if (!drag) { return; }
    var se = event.sourceEvent;
    if (!drag.moved) {
      var dx = se.clientX - drag.sx, dy = se.clientY - drag.sy;
      if (dx * dx + dy * dy < 25) { return; }
      drag.moved = true;
    }
    var st = EditorState.get(), cfg = st.config;
    var w = EditorRenderer.worldFromEvent(se);
    var win = EditorRenderer.windowAt(w.x, w.y);
    var it = drag.item, ok = false;
    var wx = w.x - it.width / 2, wy = w.y - it.height / 2;
    var winRect = null;
    drag.cand = null; drag.reason = 'Вне окна рамы';
    if (win) {
      var x = EditorValidator.snap(win.localX - it.width / 2, cfg.gridStep);
      var y = EditorValidator.snap(win.localY - it.height / 2, cfg.gridStep);
      var cand = { moduleId: it.id, col: win.col, row: win.row, x: x, y: y };
      var res = EditorValidator.check(st, cand, drag.mode === 'move' ? drag.uid : null);
      ok = res.ok; drag.reason = res.reason; drag.cand = cand;
      wx = win.ox + x; wy = win.oy + y;
      var g = EditorValidator.geom(cfg);
      winRect = { x: win.ox, y: win.oy, w: g.usableW, h: g.usableH };
    }
    drag.ok = ok;
    EditorRenderer.showGhost({ wx: wx, wy: wy, w: it.width, h: it.height, ok: ok, item: it, winRect: winRect });
  }

  function endDrag() {
    if (!drag) { return; }
    var d = drag; drag = null;
    document.body.classList.remove('is-dragging');
    EditorRenderer.hideGhost();
    if (d.mode === 'move') { EditorRenderer.setDragging(d.uid, false); }
    setHud(DEFAULT_HUD);
    if (!d.moved) {
      if (d.mode === 'new') { autoPlace(d.item); } else { EditorState.select(d.uid); }
      return;
    }
    if (d.ok && d.cand) {
      lastWarnKey = '';
      var cand = d.cand;
      if (d.mode === 'move') {
        EditorState.commit('move', function (st) {
          for (var i = 0; i < st.modules.length; i++) {
            if (st.modules[i].uid === d.uid) {
              st.modules[i].col = cand.col; st.modules[i].row = cand.row;
              st.modules[i].x = cand.x; st.modules[i].y = cand.y;
            }
          }
        });
        EditorState.select(d.uid);
      } else {
        var uid = EditorState.nextUid();
        EditorState.commit('add', function (st) {
          st.modules.push({ uid: uid, moduleId: cand.moduleId, col: cand.col, row: cand.row, x: cand.x, y: cand.y });
        });
        EditorState.select(uid);
      }
    } else {
      if (lastWarnKey !== d.reason) {
        lastWarnKey = d.reason;
        toast(d.reason || 'Установка запрещена', 'warn');
      }
    }
  }

  function bindModuleDrag(sel) {
    sel.call(
      d3.drag().filter(function (event) { return !event.button; })
        .on('start', function (event, d) {
          var it = EditorState.item(d.moduleId);
          if (!it) { return; }
          var copy = event.sourceEvent.ctrlKey || event.sourceEvent.metaKey;
          EditorState.select(d.uid);
          beginDrag(it, copy ? 'copy' : 'move', d.uid, event);
        })
        .on('drag', moveDrag).on('end', endDrag)
    );
  }

  /* ---------- Геометрический hit-testing ---------- */
  function moduleAtPoint(clientX, clientY) {
	  var st = EditorState.get();
	  var cfg = st.config;
	  
	  // Получаем мировые координаты из экранных
	  var rect = stageNode.getBoundingClientRect();
	  var t = d3.zoomTransform(stageNode);
	  var px = clientX - rect.left;
	  var py = clientY - rect.top;
	  var wx = t.invertX(px);
	  var wy = t.invertY(py);
	  
	  // Ищем модуль под курсором
	  var best = null, bestTop = Infinity;
	  for (var i = 0; i < st.modules.length; i++) {
		var m = st.modules[i];
		var it = EditorState.item(m.moduleId);
		if (!it) continue;
		
		// Вычисляем абсолютные координаты модуля
		var origin = EditorValidator.origin(cfg, m.col, m.row);
		var absX = origin.x + m.x;
		var absY = origin.y + m.y;
		
		// Проверяем попадание
		if (wx >= absX && wx <= absX + it.width && 
			wy >= absY && wy <= absY + it.height) {
		  // Берём модуль с наименьшим y (верхний слой)
		  if (absY < bestTop) {
			bestTop = absY;
			best = m;
		  }
		}
	  }
	  return best;
  }

  /* ---------- Номера позиций ---------- */
  function bindLabelDrag(sel) {
    sel.call(
      d3.drag().filter(function (event) { return !event.button; })
        .on('start', function (event, d) {
          closeLabelPopover();
          var st = EditorState.get();
          var groupKey = event.sourceEvent.ctrlKey || event.sourceEvent.metaKey;
          var keys = [d.key];
          if (groupKey) {
            keys = [];
            EditorRenderer.allLabels().forEach(function (l) {
              if (l.num === d.num) { keys.push(l.key); }
            });
            if (!keys.length) { keys = [d.key]; }
          }
          d._group = keys;
          d._ctrl = groupKey;
          d._starts = {};
          keys.forEach(function (k) {
            var cur = st.labels[k] || {};
            d._starts[k] = { dx: cur.dx || 0, dy: cur.dy || 0 };
          });
          d._w0 = EditorRenderer.worldFromEvent(event.sourceEvent);
          d._moved = false;
          d._final = null;
          document.body.classList.add('is-dragging');
          hideTip();
          if (keys.length > 1) { setHud('Групповое перемещение позиции ' + d.num + ' · номеров: ' + keys.length); }
        })
        .on('drag', function (event, d) {
          var w = EditorRenderer.worldFromEvent(event.sourceEvent);
          var ddx = w.x - d._w0.x, ddy = w.y - d._w0.y;
          if (Math.abs(ddx) > 0.3 || Math.abs(ddy) > 0.3) { d._moved = true; }
          var entries = [];
          d._group.forEach(function (k) {
            entries.push({ key: k, dx: d._starts[k].dx + ddx, dy: d._starts[k].dy + ddy });
          });
          d._final = entries;
          EditorRenderer.moveLabels(entries);
        })
        .on('end', function (event, d) {
          document.body.classList.remove('is-dragging');
          setHud(DEFAULT_HUD);
          if (d._moved && d._final) {
            var starts = d._starts;
            var fin = {};
            d._final.forEach(function (e) { fin[e.key] = { dx: e.dx, dy: e.dy }; });
            var stNow = EditorState.get();
            d._group.forEach(function (k) {
              if (!stNow.labels[k]) { stNow.labels[k] = {}; }
              stNow.labels[k].dx = starts[k].dx;
              stNow.labels[k].dy = starts[k].dy;
            });
            EditorState.commit('label-move', function (s) {
              d._group.forEach(function (k) {
                if (!s.labels[k]) { s.labels[k] = {}; }
                s.labels[k].dx = fin[k].dx;
                s.labels[k].dy = fin[k].dy;
              });
            });
          } else {
            EditorRenderer.moveLabels(d._group.map(function (k) {
              return { key: k, dx: d._starts[k].dx, dy: d._starts[k].dy };
            }));
            openLabelPopover(d.key, d._ctrl);
          }
        })
    );
    sel.on('dblclick', function (event, d) {
      event.stopPropagation();
      closeLabelPopover();
      var key = d.key;
      EditorState.commit('label-reset', function (s) { delete s.labels[key]; });
      toast('Положение и стиль номера сброшены', 'info');
    });
  }

  function bindAnchorDrag(sel) {
    sel.call(
      d3.drag().filter(function (event) { return !event.button; })
        .on('start', function (event, d) {
          closeLabelPopover();
          var st = EditorState.get();
          var group = event.sourceEvent.ctrlKey || event.sourceEvent.metaKey;
          var items = [d];
          if (group) {
            items = EditorRenderer.allLabels().filter(function (l) {
              return l.type === 'plate' && l.leader;
            }).map(function (l) { return { key: l.key, H: l.H }; });
            if (!items.length) { items = [d]; }
          }
          d._group = items;
          d._starts = {};
          items.forEach(function (it) {
            var cur = st.labels[it.key] || {};
            d._starts[it.key] = cur.ty || 0;
          });
          d._w0 = EditorRenderer.worldFromEvent(event.sourceEvent);
          d._moved = false;
          d._final = null;
          document.body.classList.add('is-dragging');
          hideTip();
          setHud(items.length > 1
            ? 'Точки привязки всех пластин: ' + items.length + ' · перемещение по вертикали'
            : 'Точка привязки выноски: перемещение по вертикали');
        })
        .on('drag', function (event, d) {
          var w = EditorRenderer.worldFromEvent(event.sourceEvent);
          var ddy = w.y - d._w0.y;
          if (Math.abs(ddy) > 0.3) { d._moved = true; }
          var entries = [];
          d._group.forEach(function (it) {
            entries.push({ key: it.key, ty: Math.max(0, Math.min(it.H, d._starts[it.key] + ddy)) });
          });
          d._final = entries;
          EditorRenderer.moveAnchors(entries);
        })
        .on('end', function (event, d) {
          document.body.classList.remove('is-dragging');
          setHud(DEFAULT_HUD);
          if (d._moved && d._final) {
            var starts = d._starts;
            var fin = {};
            d._final.forEach(function (e) { fin[e.key] = e.ty; });
            var stNow = EditorState.get();
            d._group.forEach(function (it) {
              if (!stNow.labels[it.key]) { stNow.labels[it.key] = {}; }
              stNow.labels[it.key].ty = starts[it.key];
            });
            EditorState.commit('label-anchor', function (s) {
              d._group.forEach(function (it) {
                if (!s.labels[it.key]) { s.labels[it.key] = {}; }
                s.labels[it.key].ty = fin[it.key];
              });
            });
          } else {
            EditorRenderer.moveAnchors(d._group.map(function (it) {
              return { key: it.key, ty: d._starts[it.key] };
            }));
          }
        })
    );
    sel.on('dblclick', function (event, d) {
      event.stopPropagation();
      var key = d.key;
      EditorState.commit('label-anchor-reset', function (s) {
        if (s.labels[key]) { delete s.labels[key].ty; }
      });
      toast('Точка привязки возвращена вверх линии', 'info');
    });
  }

  /* ---------- Мини-панель номера ---------- */
  function buildLabelPopover() {
    if ($('label-popover')) { return; }
    var pop = document.createElement('div');
    pop.id = 'label-popover';
    pop.className = 'label-popover';
    pop.hidden = true;
    pop.innerHTML =
      '<div class="lp-head"><b id="lp-title">Позиция</b>' +
      '<span id="lp-scope" class="lp-scope" hidden>вся позиция</span>' +
      '<button id="lp-close" title="Закрыть">×</button></div>' +
      '<label class="toggle lp-toggle"><input type="checkbox" id="lp-leader"><i></i><span>Выноска</span></label>' +
      '<div class="lp-side"><span>Полка выноски</span>' +
        '<div class="seg lp-seg">' +
          '<button id="lp-left" class="seg-btn" title="Полка слева">◀ Слева</button>' +
          '<button id="lp-right" class="seg-btn" title="Полка справа">Справа ▶</button>' +
        '</div></div>' +
      '<div class="lp-ty" id="lp-ty-row"><span>Привязка по вертикали, мм <b id="lp-ty-val">0</b></span>' +
        '<input id="lp-ty" type="range" min="0" max="120" step="1"></div>' +
      '<button id="lp-reset" class="btn btn-ghost sm wide">Сбросить положение и стиль</button>';
    $('stage-wrap').appendChild(pop);

    $('lp-close').addEventListener('click', closeLabelPopover);
    $('lp-leader').addEventListener('change', function () {
      if (!activeLabelKey) { return; }
      var val = this.checked;
      var keys = scopeKeys();
      EditorState.commit('label-style', function (s) {
        keys.forEach(function (key) {
          if (!s.labels[key]) { s.labels[key] = {}; }
          s.labels[key].leader = val;
        });
      });
      syncLabelPopover();
    });
    $('lp-left').addEventListener('click', function () { setLabelDir(-1); });
    $('lp-right').addEventListener('click', function () { setLabelDir(1); });
    $('lp-ty').addEventListener('input', function () {
      if (!activeLabelKey) { return; }
      var key = activeLabelKey, val = Number(this.value);
      $('lp-ty-val').textContent = val;
      EditorState.commit('label-anchor', function (s) {
        if (!s.labels[key]) { s.labels[key] = {}; }
        s.labels[key].ty = val;
      }, { coalesce: true });
    });
    $('lp-reset').addEventListener('click', function () {
      if (!activeLabelKey) { return; }
      var keys = scopeKeys();
      EditorState.commit('label-reset', function (s) {
        keys.forEach(function (key) { delete s.labels[key]; });
      });
      syncLabelPopover();
      toast('Положение и стиль номера сброшены', 'info');
    });
    pop.addEventListener('mousedown', function (e) { e.stopPropagation(); });
  }

  function scopeKeys() {
    if (!activeLabelKey) { return []; }
    if (!activeLabelGroup) { return [activeLabelKey]; }
    var d = EditorRenderer.labelByKey(activeLabelKey);
    if (!d) { return [activeLabelKey]; }
    var keys = [];
    EditorRenderer.allLabels().forEach(function (l) {
      if (l.num === d.num) { keys.push(l.key); }
    });
    return keys.length ? keys : [activeLabelKey];
  }

  function setLabelDir(dir) {
    if (!activeLabelKey) { return; }
    var keys = scopeKeys();
    EditorState.commit('label-style', function (s) {
      keys.forEach(function (key) {
        if (!s.labels[key]) { s.labels[key] = {}; }
        s.labels[key].dir = dir;
      });
    });
    syncLabelPopover();
    if (keys.length > 1) { toast('Полка изменена у всех выносок позиции: ' + keys.length, 'ok'); }
  }

  function openLabelPopover(key, group) {
    var d = EditorRenderer.labelByKey(key);
    if (!d) { return; }
    activeLabelKey = key;
    activeLabelGroup = !!group;
    var pop = $('label-popover');
    pop.hidden = false;
    syncLabelPopover();
    var p = EditorRenderer.worldToScreen(d.numX, d.numY);
    var wrap = $('stage-wrap').getBoundingClientRect();
    var x = p.x + 14, y = p.y - pop.offsetHeight - 10;
    if (x + pop.offsetWidth > wrap.width - 8) { x = p.x - pop.offsetWidth - 14; }
    if (y < 8) { y = p.y + 16; }
    pop.style.left = Math.max(8, Math.min(x, wrap.width - pop.offsetWidth - 8)) + 'px';
    pop.style.top = Math.max(8, Math.min(y, wrap.height - pop.offsetHeight - 8)) + 'px';
  }

  function syncLabelPopover() {
    if (!activeLabelKey) { return; }
    var d = EditorRenderer.labelByKey(activeLabelKey);
    if (!d) { closeLabelPopover(); return; }
    $('lp-title').textContent = 'Позиция ' + d.num;
    $('lp-scope').hidden = !activeLabelGroup;
    $('lp-leader').checked = d.leader;
    $('lp-left').classList.toggle('active', d.leader && d.dir === -1);
    $('lp-right').classList.toggle('active', d.leader && d.dir === 1);
    $('lp-left').disabled = !d.leader;
    $('lp-right').disabled = !d.leader;
    var isPlate = d.type === 'plate';
    $('lp-ty-row').style.display = isPlate ? '' : 'none';
    if (isPlate) {
      var sl = $('lp-ty');
      sl.max = String(Math.round(d.H));
      if (document.activeElement !== sl) { sl.value = String(Math.round(d.ty || 0)); }
      $('lp-ty-val').textContent = Math.round(d.ty || 0);
    }
  }

  function closeLabelPopover() {
    activeLabelKey = null;
    activeLabelGroup = false;
    var pop = $('label-popover');
    if (pop) { pop.hidden = true; }
  }

  /* ---------- Действия ---------- */
  function autoPlace(item) {
    var st = EditorState.get();
    var pos = EditorValidator.firstFree(st, item);
    if (!pos) { toast('Нет свободного места для «' + item.name + '»', 'warn'); return; }
    var uid = EditorState.nextUid();
    EditorState.commit('add', function (s) {
      s.modules.push({ uid: uid, moduleId: item.id, col: pos.col, row: pos.row, x: pos.x, y: pos.y });
    });
    EditorState.select(uid);
  }
  function removeModule(uid) {
    EditorState.commit('remove', function (st) {
      st.modules = st.modules.filter(function (m) { return m.uid !== uid; });
      delete st.labels[uid];
    });
    if (EditorState.get().selection === uid) { EditorState.select(null); }
  }
  function duplicateSelection() {
    var st = EditorState.get();
    if (!st.selection) { return; }
    for (var i = 0; i < st.modules.length; i++) {
      if (st.modules[i].uid === st.selection) {
        var it = EditorState.item(st.modules[i].moduleId);
        if (it) { autoPlace(it); }
        return;
      }
    }
  }

  /* ---------- События холста ---------- */
 function bindStageDelegates() {
    stageNode.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      var mod = moduleAtPoint(e.clientX, e.clientY);
      if (mod) { removeModule(mod.uid); }
    });
  
    stageNode.addEventListener('click', function (e) {
      var t = e.target;
      if (!(t.closest && (t.closest('.pos-label') || t.closest('.plate-anchor')))) { 
        closeLabelPopover(); 
    }
    
    // Проверяем, был ли клик по del-badge
    var badge = t.closest ? t.closest('.del-badge') : null;
    if (badge) {
      var modEl = badge.closest('.module');
      var d = d3.select(modEl).datum();
      if (d) { removeModule(d.uid); }
      e.stopPropagation();
      return;
    }
    
    // Геометрический hit-testing для модулей
      var mod = moduleAtPoint(e.clientX, e.clientY);
      if (mod) { 
        EditorState.select(mod.uid); 
      } else {
        EditorState.select(null);
      }
    });
  
    stageNode.addEventListener('mouseover', function (e) {
     if (drag) { return; }
      var mod = moduleAtPoint(e.clientX, e.clientY);
      if (mod) { showTip(mod, e.clientX, e.clientY); }
    });
  
    stageNode.addEventListener('mousemove', function (e) {
      if (drag) { hideTip(); return; }
      if (!$('tooltip').hidden) { positionTip(e.clientX, e.clientY); }
    });
  
    stageNode.addEventListener('mouseout', function (e) {
      if (e.target.closest && e.target.closest('.module')) { hideTip(); }
    });
  }
  function showTip(d, cx, cy) {
    var it = EditorState.item(d.moduleId);
    if (!it) { return; }
    var st = EditorState.get();
    var winIndex = d.row * st.config.columns + d.col + 1;
    var bad = badMap[d.uid];
    var tip = $('tooltip');
    tip.innerHTML = '<b>' + esc(it.name) + '</b><br><span class="tt-dim">' + it.width + '×' + it.height + ' мм · ' +
      (it.isFiller ? 'заглушка' : 'Ø ' + it.cableMin + '–' + it.cableMax + ' мм') + '</span><br>' +
      '<span class="tt-dim">Артикул ' + esc(it.article) + ' · окно ' + winIndex + '</span>' +
      (bad ? '<br><span class="tt-bad">' + esc(bad) + '</span>' : '');
    tip.hidden = false;
    positionTip(cx, cy);
  }
  function positionTip(cx, cy) {
    var tip = $('tooltip'), wrap = $('stage-wrap').getBoundingClientRect();
    var x = cx - wrap.left + 14, y = cy - wrap.top + 14;
    if (x + tip.offsetWidth > wrap.width - 8) { x = cx - wrap.left - tip.offsetWidth - 12; }
    if (y + tip.offsetHeight > wrap.height - 8) { y = cy - wrap.top - tip.offsetHeight - 12; }
    tip.style.left = Math.max(4, x) + 'px';
    tip.style.top = Math.max(4, y) + 'px';
  }
  function hideTip() { $('tooltip').hidden = true; }

  /* ---------- Верхняя панель ---------- */
  function bindTopbar() {
    $('btn-undo').addEventListener('click', function () { EditorState.undo(); });
    $('btn-redo').addEventListener('click', function () { EditorState.redo(); });
    $('btn-autofill').addEventListener('click', doAutofill);
    $('btn-clear').addEventListener('click', doClear);
	$('btn-autolayout').addEventListener('click', doAutoLayout);
    $('btn-export-svg').addEventListener('click', function () { Bridge1C.downloadSVG(); });
    $('btn-export-png').addEventListener('click', function () { Bridge1C.downloadPNG(); });
    $('btn-save').addEventListener('click', function () { Bridge1C.save(); });
    $('btn-zoom-in').addEventListener('click', function () { EditorRenderer.zoomBy(1.3); });
    $('btn-zoom-out').addEventListener('click', function () { EditorRenderer.zoomBy(1 / 1.3); });
    $('btn-fit').addEventListener('click', function () { EditorRenderer.fit(); });
    $('btn-catalog-toggle').addEventListener('click', function () {
      $('catalog-panel').classList.toggle('open'); $('props-panel').classList.remove('open');
    });
    $('btn-props-toggle').addEventListener('click', function () {
      $('props-panel').classList.toggle('open'); $('catalog-panel').classList.remove('open');
    });
    $('stage-wrap').addEventListener('mousedown', function () {
      $('catalog-panel').classList.remove('open'); $('props-panel').classList.remove('open');
    });
  }

  function doAutofill() {
    var st = EditorState.get();
    var res = EditorValidator.autoFill(st);
    if (res.additions.length) {
      EditorState.commit('autofill', function (s) {
        res.additions.forEach(function (a) {
          s.modules.push({ uid: EditorState.nextUid(), moduleId: a.moduleId, col: a.col, row: a.row, x: a.x, y: a.y });
        });
      });
      toast('Добавлено заглушек: ' + res.additions.length, 'ok');
    } else if (!res.unresolved.length && !res.rebuilds.length) { toast('Пустот нет — рама заполнена', 'ok'); }

    // Обработка перестроек слоёв
    if (res.rebuilds && res.rebuilds.length) {
	  confirmDialog(
		'Перестройка слоя',
		'Можно переупаковать окна, состоящие только из заглушек, в совместимую сетку ' +
		'(шаг делит и ширину, и высоту окна — пустот не останется, швы совпадут). ' +
		'Кабельные модули не затрагиваются.<br><br>Окон к перестройке: <b>' + res.rebuilds.length + '</b>. Перестроить?',
		'Перестроить', 'primary'
	  ).then(function (yes) {
		if (!yes) { return; }
		EditorState.commit('rebuild', function (s) {
		  res.rebuilds.forEach(function (rb) {
			var oldUids = {};
			rb.oldModules.forEach(function (o) { oldUids[o.m.uid] = true; });
			s.modules = s.modules.filter(function (m) { return !oldUids[m.uid]; });
			rb.newMods.forEach(function (nm) {
			  s.modules.push({ uid: EditorState.nextUid(), moduleId: nm.moduleId, col: rb.col, row: rb.row, x: nm.x, y: nm.y });
			});
		  });
		});
		toast('Переупаковано окон: ' + res.rebuilds.length, 'ok');
	  });
	}

    if (res.unresolved.length) {
	  var body = 'Эти зоны нельзя закрыть заглушками без нарушения выравнивания. ' +
		'Перестройте нижний слой (замените крупные модули на кратные высоте пустоты):<br><br>';
	  res.unresolved.forEach(function (u) { body += '• Окно ' + u.window + ': зона <b>' + u.w + '×' + u.h + ' мм</b><br>'; });
	  modal({ title: 'Автозаполнение: остались зоны', body: body, buttons: [{ label: 'Понятно', kind: 'primary', value: true }] });
	}
  }
  
  function doClear() {
    var st = EditorState.get();
    if (!st.modules.length) { toast('Рама уже пуста', 'info'); return; }
    confirmDialog('Очистить раму?', 'Все установленные модули (' + st.modules.length + ' шт.) будут удалены.<br>Действие можно отменить: <b>Ctrl+Z</b>.', 'Очистить', 'danger')
      .then(function (yes) {
        if (yes) {
          EditorState.commit('clear', function (s) {
            s.modules.forEach(function (m) { delete s.labels[m.uid]; });
            s.modules = [];
          });
          EditorState.select(null);
          toast('Рама очищена', 'info');
        }
      });
  }
  
    function doAutoLayout() {
	  var st = EditorState.get();
	  var diaInput = $('cable-diameters');
	  if (!diaInput) { return; }
	  
	  var diaText = diaInput.value.trim();
	  if (!diaText) {
		toast('Введите диаметры кабелей через запятую', 'warn');
		return;
	  }
	  
	  var cables = diaText.split(/[,;\s]+/).map(function(s) { return Number(s.trim()); }).filter(function(d) { return !isNaN(d) && d > 0; });
	  if (!cables.length) {
		toast('Некорректные диаметры', 'warn');
		return;
	  }
	  
	  var res = EditorValidator.autoLayout(cables, st.config, st.catalog);
	  if (res.uncabled.length) {
		var body = 'Не удалось подобрать модули для кабелей: <b>' + res.uncabled.map(function(u) { return u.diameter + ' мм'; }).join(', ') + '</b><br>Проверьте каталог модулей.';
		modal({ title: 'Автоотрисовка: проблемы', body: body, buttons: [{ label: 'Понятно', kind: 'primary', value: true }] });
		if (!res.modules.length) { return; }
	  }
	  
	  EditorState.commit('autolayout', function(s) {
		s.modules = res.modules;
		s.labels = {};
	  });
	  
	  toast('Размещено модулей: ' + res.modules.length, 'ok');
  }

  /* ---------- Параметры рамы ---------- */
  function buildPresetOptions() {
    var st = EditorState.get(), html = '';
    st.presets.forEach(function (p, i) { html += '<option value="' + i + '">' + esc(p.name) + '</option>'; });
    html += '<option value="custom">— свой размер —</option>';
    $('preset-select').innerHTML = html;
  }
  function presetMatches(p, cfg) {
    return p.columns === cfg.columns && p.rows === cfg.rows &&
      p.windowWidth === cfg.windowWidth && p.windowHeight === cfg.windowHeight &&
      p.compressionWidth === cfg.compressionWidth;
  }

  function bindProps() {
    $('preset-select').addEventListener('change', function () {
      var v = this.value;
      if (v === 'custom') { return; }
      var p = EditorState.get().presets[Number(v)];
      if (!p) { return; }
      applyConfigPatch({
        columns: p.columns, rows: p.rows, windowWidth: p.windowWidth, windowHeight: p.windowHeight,
        compressionWidth: p.compressionWidth, frameName: p.name,
        hasFlange: p.hasFlange !== undefined ? p.hasFlange : EditorState.get().config.hasFlange
      }, true);
    });
    $('frame-name').addEventListener('change', function () {
      var val = this.value;
      EditorState.commit('rename', function (s) { s.config.frameName = val; });
    });
    bindStepper('cols', 'columns', 1, 10);
    bindStepper('rows', 'rows', 1, 5);
    bindSlider('ww-slider', 'ww-val', 'windowWidth');
    bindSlider('wh-slider', 'wh-val', 'windowHeight');
    bindSlider('comp-slider', 'comp-val', 'compressionWidth');
    $('grid-select').addEventListener('change', function () {
      var val = Number(this.value);
      EditorState.commit('grid', function (s) { s.config.gridStep = val; });
    });
    $('tg-flange').addEventListener('change', function () {
      var val = this.checked;
      EditorState.commit('flange', function (s) { s.config.hasFlange = val; });
    });
    $('pos-mode').addEventListener('change', function () {
      closeLabelPopover();
      EditorState.setUI({ positionMode: this.value });
    });
    $('posfs-slider').addEventListener('input', function () {
      var val = Number(this.value);
      $('posfs-val').textContent = val;
      EditorState.setUI({ posFontSize: val });
    });
    $('tg-motion').addEventListener('change', function () {
      var val = EditorRuntime.setMotion(this.checked);
      this.checked = val;
      EditorState.setUI({ motion: val });
      toast(val ? 'Плавные переходы включены' : 'Плавные переходы выключены', 'info');
    });
    bindToggle('tg-grid', 'showGrid');
    bindToggle('tg-dims', 'showDims');
    bindToggle('tg-labels', 'showLabels');
    bindToggle('tg-strict', 'strict');

    $('btn-demo').addEventListener('click', function () {
      var demo = window.DemoData.build();
      EditorState.commit('demo', function (s) {
        s.config = clone(demo.frameConfig);
        s.modules = [];
        s.labels = {};
        demo.savedLayout.forEach(function (m) {
          s.modules.push({ uid: EditorState.nextUid(), moduleId: m.moduleId, col: m.col, row: m.row, x: m.x, y: m.y });
        });
      });
      EditorRenderer.fit();
      toast('Пример раскладки загружен (рама 1×3)', 'ok');
    });
  }

  function bindStepper(prefix, key, min, max) {
    $(prefix + '-dec').addEventListener('click', function () {
      var cfg = EditorState.get().config;
      if (cfg[key] > min) { var p = {}; p[key] = cfg[key] - 1; applyConfigPatch(p, false); }
    });
    $(prefix + '-inc').addEventListener('click', function () {
      var cfg = EditorState.get().config;
      if (cfg[key] < max) { var p = {}; p[key] = cfg[key] + 1; applyConfigPatch(p, false); }
    });
  }
  function bindToggle(id, key) {
    $(id).addEventListener('change', function () { var p = {}; p[key] = this.checked; EditorState.setUI(p); });
  }
  function bindSlider(sliderId, valId, key) {
    var el = $(sliderId);
    el.addEventListener('input', function () {
      $('' + valId).textContent = el.value;
      if (!resizeGesture) { resizeGesture = { config: clone(EditorState.get().config) }; }
      var patch = {}; patch[key] = Number(el.value);
      EditorState.commit('resize', function (s) { s.config = Object.assign({}, s.config, patch); }, { coalesce: true });
    });
    el.addEventListener('change', function () {
      var base = resizeGesture ? resizeGesture.config : null;
      resizeGesture = null;
      if (base) { resolveAffected(base); }
    });
  }
  function applyConfigPatch(patch, refit) {
    var base = clone(EditorState.get().config);
    EditorState.commit('config', function (s) { s.config = Object.assign({}, s.config, patch); });
    resolveAffected(base);
    syncControls();
    if (refit) { EditorRenderer.fit(); }
  }
  function resolveAffected(baseConfig) {
    var st = EditorState.get();
    var aff = EditorValidator.affected(st, st.config);
    if (!aff.length) { return; }
    confirmDialog('Изменение габаритов рамы', 'За новые границы рамы выходят модули: <b>' + aff.length + ' шт.</b><br>Удалить их? При отказе габариты вернутся к прежним.', 'Удалить', 'danger')
      .then(function (yes) {
        if (yes) {
          EditorState.commit('resize-clean', function (s) {
            s.modules = s.modules.filter(function (m) { return aff.indexOf(m.uid) < 0; });
            aff.forEach(function (uid) { delete s.labels[uid]; });
          });
          toast('Удалено модулей: ' + aff.length, 'info');
        } else {
          EditorState.commit('resize-revert', function (s) { s.config = clone(baseConfig); });
        }
        syncControls();
      });
  }

  function syncControls() {
    var st = EditorState.get();
    if (!st.config) { return; }
    var cfg = st.config;
    $('cols-val').textContent = cfg.columns;
    $('rows-val').textContent = cfg.rows;
    var active = document.activeElement;
    if (active !== $('ww-slider')) { $('ww-slider').value = cfg.windowWidth; $('ww-val').textContent = cfg.windowWidth; }
    if (active !== $('wh-slider')) { $('wh-slider').value = cfg.windowHeight; $('wh-val').textContent = cfg.windowHeight; }
    if (active !== $('comp-slider')) { $('comp-slider').value = cfg.compressionWidth; $('comp-val').textContent = cfg.compressionWidth; }
    $('grid-select').value = String(cfg.gridStep);
    $('pos-mode').value = st.ui.positionMode;
    if (active !== $('posfs-slider')) { $('posfs-slider').value = st.ui.posFontSize; $('posfs-val').textContent = st.ui.posFontSize; }
    $('tg-flange').checked = !!cfg.hasFlange;
    if (active !== $('frame-name')) { $('frame-name').value = cfg.frameName || ''; }
    $('tg-grid').checked = st.ui.showGrid;
    $('tg-dims').checked = st.ui.showDims;
    $('tg-labels').checked = st.ui.showLabels;
    $('tg-strict').checked = st.ui.strict;
    $('tg-motion').checked = EditorRuntime.isMotion();
    $('tg-motion').disabled = EditorRuntime.isSafe();
    var idx = 'custom';
    for (var i = 0; i < st.presets.length; i++) {
      if (presetMatches(st.presets[i], cfg)) { idx = String(i); break; }
    }
    $('preset-select').value = idx;
  }

  /* ---------- Клавиатура ---------- */
  function bindKeyboard() {
    window.addEventListener('keydown', function (e) {
      var t = e.target, tag = t && t.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') { return; }
      var ctrl = e.ctrlKey || e.metaKey, code = e.code;
      if (ctrl && code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) { EditorState.redo(); } else { EditorState.undo(); } }
      else if (ctrl && code === 'KeyY') { e.preventDefault(); EditorState.redo(); }
      else if (ctrl && code === 'KeyD') { e.preventDefault(); duplicateSelection(); }
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        var sel = EditorState.get().selection;
        if (sel) { e.preventDefault(); removeModule(sel); }
      } else if (e.key === 'Escape') {
        if (activeLabelKey) { closeLabelPopover(); } else { EditorState.select(null); }
      }
    });
  }

  /* ---------- Обновление панелей ---------- */
  function refresh() {
    var st = EditorState.get();
    if (!st.config) { return; }
    var spec = EditorValidator.specification(st), s = spec.stats;

    badMap = {};
    EditorValidator.alignmentIssues(st).forEach(function (i) { badMap[i.uid] = i.reason; });

    if (activeLabelKey) {
      if (st.ui.positionMode === 'none' || !EditorRenderer.labelByKey(activeLabelKey)) { closeLabelPopover(); }
      else { syncLabelPopover(); }
    }

    var pill = $('validity-pill');
    if (s.isValid) {
      pill.className = 'pill pill-ok';
      $('validity-text').textContent = 'Заполнено · готово к сохранению';
    } else if (s.misaligned > 0) {
      pill.className = 'pill pill-warn';
      $('validity-text').textContent = 'Смещение модулей: ' + s.misaligned + ' · пластины не установить';
    } else {
      pill.className = 'pill pill-warn';
      $('validity-text').textContent = s.overallPct + '% · окон осталось: ' + s.incomplete;
    }
    $('btn-save').disabled = !s.isValid;
    $('btn-save').title = s.isValid ? 'Передать раскладку и спецификацию в 1С'
      : (s.misaligned > 0 ? 'Исправьте горизонтальное смещение модулей' : 'Доступно только для полностью заполненной рамы');
    $('btn-undo').disabled = !EditorState.canUndo();
    $('btn-redo').disabled = !EditorState.canRedo();

    var note = $('spec-note');
    if (s.isValid) { note.className = 'spec-note ok'; note.textContent = 'Все окна заполнены. Раскладку можно сохранить в документ.'; }
    else if (s.misaligned > 0) {
      note.className = 'spec-note warn';
      note.textContent = 'Модулей со смещением по горизонтали: ' + s.misaligned + '. Края модулей должны совпадать с краями нижнего слоя — иначе анкерные пластины не установить. Такие модули подсвечены красным.';
    } else {
      var free = 0;
      s.windows.forEach(function (w) { free += w.freeArea; });
      note.className = 'spec-note warn';
      note.textContent = 'Незаполненных окон: ' + s.incomplete + ' · свободно ' + free + ' мм². Пустоты можно закрыть автозаполнением.';
    }

    var html = '';
    spec.rows.forEach(function (row) {
      var prev = prevSpecCounts[row.name];
      var flash = (prev !== undefined && prev !== row.count) ? ' class="flash"' : '';
      var kindLabel = row.kind === 'hw' ? '<span class="spec-kind">оснастка</span>' :
        (row.kind === 'filler' ? '<span class="spec-kind">заглушка</span>' : '');
      html += '<tr><td>' + row.pos + '</td><td><span class="spec-chip" style="background:' + row.color + '"></span>' +
        esc(row.name) + ' ' + kindLabel + '<span class="spec-art">' + esc(row.article) + '</span></td>' +
        '<td' + flash + '>' + row.count + '</td></tr>';
      prevSpecCounts[row.name] = row.count;
    });
    $('spec-body').innerHTML = html;
    $('spec-total').innerHTML = 'Модулей: ' + spec.totals.modules + ' (кабельных ' + spec.totals.cable + ' / заглушек ' + spec.totals.filler + ')<br>' +
      'Окон: ' + spec.totals.windows + ' · пластин: ' + spec.totals.plates + ' · блоков: ' + spec.totals.windows;

    var wl = '';
    s.windows.forEach(function (w) {
      wl += '<div class="window-item"><div class="wi-head"><span>Окно ' + w.index + ' · слоёв ' + w.layers + ' · пластин ' + w.plates + '</span><b>' + w.pct + '%</b></div>' +
        '<div class="wi-bar"><div class="wi-fill' + (w.full ? ' full' : '') + '" style="width:' + w.pct + '%"></div></div></div>';
    });
    $('window-list').innerHTML = wl;

    var sec = $('selection-section'), selMod = null;
    if (st.selection) {
      for (var i = 0; i < st.modules.length; i++) { if (st.modules[i].uid === st.selection) { selMod = st.modules[i]; break; } }
    }
    if (selMod) {
      var it = EditorState.item(selMod.moduleId);
      var winIndex = selMod.row * st.config.columns + selMod.col + 1;
      sec.hidden = false;
      $('selection-card').innerHTML = '<div class="sc-name">' + esc(it.name) + '</div>' +
        '<div class="sc-meta">' + it.width + '×' + it.height + ' мм · окно ' + winIndex +
        (it.isFiller ? ' · заглушка' : ' · Ø ' + it.cableMin + '–' + it.cableMax) + '</div>' +
        '<div class="sc-actions"><button class="btn btn-ghost" id="sel-dup">Дублировать</button>' +
        '<button class="btn btn-danger" id="sel-del">Удалить</button></div>';
      $('sel-dup').addEventListener('click', duplicateSelection);
      $('sel-del').addEventListener('click', function () { removeModule(selMod.uid); });
    } else { sec.hidden = true; }

    updateCatalogCounts();
    var n = st.modules.length;
    $('sb-count').textContent = n + ' ' + plural(n, 'модуль', 'модуля', 'модулей');
    var savedEl = $('sb-saved');
    if (st.saved) { savedEl.textContent = 'Сохранено ✓'; savedEl.className = 'sb-saved ok'; }
    else { savedEl.textContent = 'Есть изменения'; savedEl.className = 'sb-saved'; }
    syncControls();
  }

  function setHud(text) { $('hud-hint').textContent = text; }

  /* ---------- Сообщения ---------- */
  function toast(msg, kind) {
    var root = $('toast-root');
    var el = document.createElement('div');
    el.className = 'toast toast-' + (kind || 'info');
    el.innerHTML = '<span class="toast-msg">' + esc(msg) + '</span>' +
      '<button class="toast-x" title="Закрыть сообщение">×</button>';
    el.querySelector('.toast-x').addEventListener('click', function () {
      if (el.parentNode) { el.parentNode.removeChild(el); }
    });
    root.appendChild(el);
    while (root.children.length > 3) { root.removeChild(root.firstChild); }
  }

  /* ---------- Модальные окна ---------- */
  function modal(opts) {
    return new Promise(function (resolve) {
      var root = $('modal-root');
      var scrim = document.createElement('div');
      scrim.className = 'modal-scrim';
      var m = document.createElement('div');
      m.className = 'modal' + (opts.wide ? ' modal-wide' : '');
      var btns = '';
      (opts.buttons || [{ label: 'Закрыть', kind: 'primary', value: true }]).forEach(function (b, i) {
        btns += '<button class="btn btn-' + (b.kind || 'ghost') + '" data-i="' + i + '">' + esc(b.label) + '</button>';
      });
      m.innerHTML = '<div class="modal-title">' + esc(opts.title) + '</div><div class="modal-body">' + opts.body + '</div><div class="modal-foot">' + btns + '</div>';
      scrim.appendChild(m);
      root.appendChild(scrim);
      function close(value) {
        document.removeEventListener('keydown', onKey, true);
        if (scrim.parentNode) { scrim.parentNode.removeChild(scrim); }
        resolve(value);
      }
      function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(null); } }
      document.addEventListener('keydown', onKey, true);
      scrim.addEventListener('mousedown', function (e) { if (e.target === scrim) { close(null); } });
      var buttons = m.querySelectorAll('.modal-foot .btn');
      for (var i = 0; i < buttons.length; i++) {
        (function (btn) {
          btn.addEventListener('click', function () {
            var b = opts.buttons[Number(btn.getAttribute('data-i'))];
            close(b ? b.value : true);
          });
        })(buttons[i]);
      }
      if (opts.onMount) { opts.onMount(m); }
      if (buttons.length) { buttons[buttons.length - 1].focus(); }
    });
  }
  function confirmDialog(title, body, okLabel, kind) {
    return modal({
      title: title, body: body,
      buttons: [{ label: 'Отмена', kind: 'ghost', value: false }, { label: okLabel, kind: kind || 'primary', value: true }]
    }).then(function (v) { return v === true; });
  }

  return {
    init: init, bindModuleDrag: bindModuleDrag, bindLabelDrag: bindLabelDrag, bindAnchorDrag: bindAnchorDrag,
    refresh: refresh, toast: toast, modal: modal, confirmDialog: confirmDialog,
	doAutoLayout: doAutoLayout
  };
})();
