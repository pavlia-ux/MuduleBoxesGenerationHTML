/* ============================================================
   validator.js — window.EditorValidator
   Геометрия, проверки, спецификация, анкерные пластины,
   автозаполнение. Чистые функции.

   ОБЯЗАТЕЛЬНАЯ проверка горизонтального смещения (не зависит от
   тумблера «Послойно»): вертикальные края модуля должны совпадать
   с краями модулей, на которые он опирается (или со стенками окна).
   Иначе анкерные пластины установить невозможно — раскладка
   считается невалидной.
   ============================================================ */
window.EditorValidator = (function () {
  'use strict';

  var EPS = 1e-6;

  function findItem(st, id) {
    for (var i = 0; i < st.catalog.length; i++) {
      if (st.catalog[i].id === id) { return st.catalog[i]; }
    }
    return null;
  }

	function geom(cfg) {
	  var border = 10; // ширина рамы
	  var partitionX = cfg.columns > 1 ? 20 : 0; // между столбцами (по горизонтали)
	  var partitionY = cfg.rows > 1 ? 10 : 0;    // между рядами (по вертикали)
	  var usableW = cfg.windowWidth, usableH = cfg.windowHeight;
	  var innerW = usableW + cfg.compressionWidth, innerH = usableH;
	  var totalW = border * 2 + cfg.columns * innerW + (cfg.columns - 1) * partitionX;
	  var totalH = border * 2 + cfg.rows * innerH + (cfg.rows - 1) * partitionY;
	  return {
		border: border, partitionX: partitionX, partitionY: partitionY, margin: 56,
		usableW: usableW, usableH: usableH, innerW: innerW, innerH: innerH,
		totalW: totalW, totalH: totalH
	  };
	}

	function origin(cfg, col, row) {
	  var g = geom(cfg);
	  return {
		x: g.border + col * (g.innerW + g.partitionX),
		y: g.border + row * (g.innerH + g.partitionY)
	  };
	}

  function snap(v, step) { return Math.round(v / step) * step; }

  function windowMods(st, col, row) {
    var out = [];
    for (var i = 0; i < st.modules.length; i++) {
      var m = st.modules[i];
      if (m.col === col && m.row === row) {
        var it = findItem(st, m.moduleId);
        if (it) { out.push({ m: m, w: it.width, h: it.height }); }
      }
    }
    return out;
  }

  /* ---------- Анкерные пластины окна ---------- */
  function plateMarks(st, col, row) {
    var mods = windowMods(st, col, row);
    if (!mods.length) { return []; }
    var g = geom(st.config);
    var cand = {};
    for (var i = 0; i < mods.length; i++) {
      var e = mods[i].m.x + mods[i].w;
      if (e > EPS && e <= g.usableW + EPS) { cand[Math.round(e * 1000) / 1000] = true; }
    }
    var xs = [];
    Object.keys(cand).forEach(function (k) {
      var x = Number(k);
      var clear = true;
      for (var j = 0; j < mods.length; j++) {
        var o = mods[j];
        if (o.m.x + EPS < x && x < o.m.x + o.w - EPS) { clear = false; break; }
      }
      if (clear) { xs.push(x); }
    });
    return xs.sort(function (a, b) { return a - b; });
  }

  function plateCount(st) {
    var cfg = st.config, n = 0;
    for (var r = 0; r < cfg.rows; r++) {
      for (var c = 0; c < cfg.columns; c++) { n += plateMarks(st, c, r).length; }
    }
    return n;
  }

  /* ---------- Горизонтальное смещение ---------- */
  function alignmentMap(mods, usableW, usableH) {
    var issues = {};
    for (var i = 0; i < mods.length; i++) {
      var o = mods[i];
      var bottom = o.m.y + o.h;
      if (Math.abs(bottom - usableH) < EPS) { continue; }
      var E = [0, usableW];
      var hasSupport = false;
      for (var j = 0; j < mods.length; j++) {
        if (j === i) { continue; }
        var s = mods[j];
        if (Math.abs(s.m.y - bottom) < EPS &&
            s.m.x < o.m.x + o.w - EPS && o.m.x < s.m.x + s.w - EPS) {
          hasSupport = true;
          E.push(s.m.x); E.push(s.m.x + s.w);
        }
      }
      if (!hasSupport) {
        issues[o.m.uid] = 'Модуль не опирается на нижний слой';
        continue;
      }
      var okL = false, okR = false;
      for (var k = 0; k < E.length; k++) {
        if (Math.abs(E[k] - o.m.x) < EPS) { okL = true; }
        if (Math.abs(E[k] - (o.m.x + o.w)) < EPS) { okR = true; }
      }
      if (!okL || !okR) {
        issues[o.m.uid] = 'Смещение по горизонтали: края модуля должны совпадать с краями нижележащих модулей';
      }
    }
    return issues;
  }

  function alignmentIssues(st) {
    var cfg = st.config, g = geom(cfg);
    var out = [];
    for (var r = 0; r < cfg.rows; r++) {
      for (var c = 0; c < cfg.columns; c++) {
        var map = alignmentMap(windowMods(st, c, r), g.usableW, g.usableH);
        Object.keys(map).forEach(function (uid) {
          out.push({ uid: uid, col: c, row: r, reason: map[uid] });
        });
      }
    }
    return out;
  }

  function check(st, cand, ignoreUid) {
	  var cfg = st.config, g = geom(cfg);
	  var it = findItem(st, cand.moduleId);
	  if (!it) { return { ok: false, reason: 'Модуль не найден в каталоге' }; }
	  var w = it.width, h = it.height, x = cand.x, y = cand.y;

	  if (x < -EPS || y < -EPS || x + w > g.usableW + EPS || y + h > g.usableH + EPS) {
		return { ok: false, reason: 'Выход за границы полезной зоны окна' };
	  }

	  var mods = windowMods(st, cand.col, cand.row);
	  var strict = st.ui.strict;
	  var hasSupport = Math.abs(y + h - g.usableH) < EPS; // стоит на дне

	  for (var i = 0; i < mods.length; i++) {
		var o = mods[i];
		if (o.m.uid === ignoreUid) { continue; }
		var ox = o.m.x, oy = o.m.y;
		var overlapX = x < ox + o.w - EPS && ox < x + w - EPS;
		var overlapY = y < oy + o.h - EPS && oy < y + h - EPS;
		if (overlapX && overlapY) { return { ok: false, reason: 'Пересечение с установленным модулем' }; }
		if (strict && overlapY) {
		  if (Math.abs(oy - y) > EPS || Math.abs(o.h - h) > EPS) {
			return { ok: false, reason: 'Послойная укладка: высота модуля должна совпадать с высотой слоя' };
		  }
		}
		// Опора: модуль снизу пересекается по X
		if (Math.abs(oy - (y + h)) < EPS && overlapX) { hasSupport = true; }
	  }

	  if (!hasSupport) {
		return { ok: false, reason: 'Модуль не опирается на нижний слой или дно окна' };
	  }

	  return { ok: true, reason: '' };
  }

  function stats(st) {
	  var cfg = st.config, g = geom(cfg);
	  var windows = [], totalArea = 0, totalUsable = 0, incomplete = 0;
	  
	  for (var r = 0; r < cfg.rows; r++) {
		for (var c = 0; c < cfg.columns; c++) {
		  var mods = windowMods(st, c, r);
		  var area = 0, ys = {}, inBounds = true;
		  
		  for (var i = 0; i < mods.length; i++) {
			var o = mods[i];
			area += o.w * o.h;
			ys[o.m.y] = 1;
			if (o.m.x < -EPS || o.m.y < -EPS || o.m.x + o.w > g.usableW + EPS || o.m.y + o.h > g.usableH + EPS) { 
			  inBounds = false; 
			}
		  }
		  
		  var usable = g.usableW * g.usableH;
		  
		  // Проверяем заполненность через суммарную площадь
		  // Если площадь модулей >= 99% площади окна — считаем заполненным
		  var full = inBounds && (area >= usable * 0.99);
		  
		  if (!full) { incomplete++; }
		  totalArea += Math.min(area, usable);
		  totalUsable += usable;
		  windows.push({
			col: c, row: r, index: r * cfg.columns + c + 1,
			pct: usable > 0 ? Math.min(100, Math.round(area / usable * 100)) : 0,
			full: full, freeArea: Math.max(0, usable - area),
			layers: Object.keys(ys).length,
			plates: plateMarks(st, c, r).length
		  });
		}
	  }
	  var misaligned = alignmentIssues(st).length;
	  return {
		windows: windows,
		isValid: incomplete === 0 && misaligned === 0 && totalUsable > 0,
		incomplete: incomplete,
		misaligned: misaligned,
		overallPct: totalUsable ? Math.round(totalArea / totalUsable * 100) : 0,
		totalModules: st.modules.length
	  };
  }

  function specification(st) {
    var cfg = st.config;
    var s = stats(st);
    var rows = [], pos = 1;
    var windowsCount = cfg.columns * cfg.rows;
    var plates = plateCount(st);

    rows.push({
      pos: pos++, id: '__comp', kind: 'hw', color: '#F2A93B', article: '—',
      name: cfg.compressionBlockName || ('Компрессионный блок К-' + cfg.windowHeight + ' цинк.'),
      count: windowsCount
    });
    rows.push({
      pos: pos++, id: '__plate', kind: 'hw', color: '#33507A', article: '—',
      name: cfg.anchorPlateName || ('Анкерная пластина Ex-' + cfg.windowHeight + ' цинк.'),
      count: plates
    });

    var groups = {};
    for (var i = 0; i < st.modules.length; i++) {
      var id = st.modules[i].moduleId;
      groups[id] = (groups[id] || 0) + 1;
    }
    var cable = [], filler = [];
    Object.keys(groups).forEach(function (id) {
      var it = findItem(st, id);
      if (!it) { return; }
      var row = {
        pos: 0, id: id, name: it.name, article: it.article, count: groups[id],
        kind: it.isFiller ? 'filler' : 'cable', color: it.color, width: it.width
      };
      (it.isFiller ? filler : cable).push(row);
    });
    function bySize(a, b) { return b.width - a.width; }
    cable.sort(bySize); filler.sort(bySize);
    cable.concat(filler).forEach(function (row) { row.pos = pos++; rows.push(row); });

    var cableCount = 0, fillerCount = 0;
    cable.forEach(function (r) { cableCount += r.count; });
    filler.forEach(function (r) { fillerCount += r.count; });

    return {
      rows: rows, isValid: s.isValid, stats: s,
      totals: {
        modules: st.modules.length, cable: cableCount, filler: fillerCount,
        windows: windowsCount, plates: plates
      }
    };
  }

  function affected(st, cfg) {
    var out = [];
    for (var i = 0; i < st.modules.length; i++) {
      var m = st.modules[i];
      var it = findItem(st, m.moduleId);
      if (!it) { continue; }
      if (m.col >= cfg.columns || m.row >= cfg.rows ||
          m.x + it.width > cfg.windowWidth + EPS || m.y + it.height > cfg.windowHeight + EPS) {
        out.push(m.uid);
      }
    }
    return out;
  }

  function firstFree(st, item) {
    var cfg = st.config, g = geom(cfg);
    for (var r = 0; r < cfg.rows; r++) {
      for (var c = 0; c < cfg.columns; c++) {
        var mods = windowMods(st, c, r);
        var layers = {};
        for (var i = 0; i < mods.length; i++) {
          var o = mods[i];
          if (Math.abs(o.h - item.height) < EPS) { (layers[o.m.y] = layers[o.m.y] || []).push(o); }
        }
        var ys = Object.keys(layers).map(Number).sort(function (a, b) { return b - a; });
        for (var k = 0; k < ys.length; k++) {
          var y = ys[k];
          var iv = layers[y].slice().sort(function (a, b) { return a.m.x - b.m.x; });
          var cursor = 0;
          for (var j = 0; j < iv.length; j++) {
            if (iv[j].m.x - cursor >= item.width - EPS) {
              var cand = { moduleId: item.id, col: c, row: r, x: cursor, y: y };
              if (check(st, cand, null).ok) { return cand; }
            }
            cursor = Math.max(cursor, iv[j].m.x + iv[j].w);
          }
          if (g.usableW - cursor >= item.width - EPS) {
            var cand2 = { moduleId: item.id, col: c, row: r, x: cursor, y: y };
            if (check(st, cand2, null).ok) { return cand2; }
          }
        }
        var minY = g.usableH;
        for (var q = 0; q < mods.length; q++) { minY = Math.min(minY, mods[q].m.y); }
        var ny = minY - item.height;
        if (ny >= -EPS) {
          var xs = [0];
          for (var t = 0; t < mods.length; t++) {
            if (Math.abs(mods[t].m.y - minY) < EPS) { xs.push(mods[t].m.x); xs.push(mods[t].m.x + mods[t].w); }
          }
          xs = xs.filter(function (v, i, arr) { return arr.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
          for (var u = 0; u < xs.length; u++) {
            var cand3 = { moduleId: item.id, col: c, row: r, x: xs[u], y: ny };
            if (check(st, cand3, null).ok) { return cand3; }
          }
        }
      }
    }
    return null;
  }

  /* ---------- Вспомогательные функции для автозаполнения ---------- */
  function makeFillerId(catalog) {
    return function (h, w) {
      for (var i = 0; i < catalog.length; i++) {
        var it = catalog[i];
        if (it.isFiller && it.height === h && it.width === w) { return it.id; }
      }
      return null;
    };
  }

  function solve(target, widths) {
    var fail = {};
    function rec(t) {
      if (t <= EPS) { return []; }
      var key = Math.round(t);
      if (fail[key]) { return null; }
      for (var i = 0; i < widths.length; i++) {
        var w = widths[i];
        if (w <= t + EPS) {
          var rest = rec(t - w);
          if (rest) { return [w].concat(rest); }
        }
      }
      fail[key] = true;
      return null;
    }
    return rec(target);
  }
  
  function greedy(target, widths) {
	  var out = [], rem = target;
	  while (rem > EPS) {
		var took = false;
		for (var i = 0; i < widths.length; i++) {
		  if (widths[i] <= rem + EPS) { out.push(widths[i]); rem -= widths[i]; took = true; break; }
		}
		if (!took) return null;
	  }
	  return out;
  }

  function solveAligned(edges, widths) {
    var fail = {};
    function rec(i) {
      if (i === edges.length - 1) { return []; }
      if (fail[i]) { return null; }
      for (var a = 0; a < widths.length; a++) {
        var target = edges[i] + widths[a];
        var j = -1;
        for (var b = i + 1; b < edges.length; b++) {
          if (Math.abs(edges[b] - target) < EPS) { j = b; break; }
          if (edges[b] > target + EPS) { break; }
        }
        if (j > 0) {
          var rest = rec(j);
          if (rest) { return [widths[a]].concat(rest); }
        }
      }
      fail[i] = true;
      return null;
    }
    return rec(0);
  }

  /* ---------- Автозаполнение ---------- */
  function autoFill(st) {
    var cfg = st.config, g = geom(cfg);
    var additions = [], unresolved = [], rebuilds = [];
    var fillerId = makeFillerId(st.catalog);

    var widthsByH = {};
    st.catalog.forEach(function (it) {
      if (!it.isFiller) { return; }
      (widthsByH[it.height] = widthsByH[it.height] || []).push(it.width);
    });
    var heights = Object.keys(widthsByH).map(Number).sort(function (a, b) { return b - a; });
    Object.keys(widthsByH).forEach(function (h) {
      widthsByH[h] = widthsByH[h].filter(function (v, i, arr) { return arr.indexOf(v) === i; })
        .sort(function (a, b) { return b - a; });
    });

    for (var r = 0; r < cfg.rows; r++) {
      for (var c = 0; c < cfg.columns; c++) {
        var mods = windowMods(st, c, r);
        var winIndex = r * cfg.columns + c + 1;
        var layers = {};
        mods.forEach(function (o) {
          var key = o.m.y;
          if (!layers[key]) { layers[key] = { h: o.h, iv: [] }; }
          layers[key].iv.push(o);
        });
        Object.keys(layers).forEach(function (key) {
          var y = Number(key), h = layers[key].h;
          var widths = widthsByH[h];
          var iv = layers[key].iv.slice().sort(function (a, b) { return a.m.x - b.m.x; });
          var cursor = 0, gaps = [];
          iv.forEach(function (o) {
            if (o.m.x - cursor > EPS) { gaps.push({ x: cursor, w: o.m.x - cursor }); }
            cursor = Math.max(cursor, o.m.x + o.w);
          });
          if (g.usableW - cursor > EPS) { gaps.push({ x: cursor, w: g.usableW - cursor }); }
          gaps.forEach(function (gap) {
            var pieces = widths ? solve(gap.w, widths) : null;
            if (pieces) {
              var x = gap.x;
              pieces.forEach(function (w) {
                additions.push({ moduleId: fillerId(h, w), col: c, row: r, x: x, y: y });
                x += w;
              });
            } else { unresolved.push({ window: winIndex, w: gap.w, h: h }); }
          });
        });

        var minY = g.usableH;
        mods.forEach(function (o) { minY = Math.min(minY, o.m.y); });
        while (minY > EPS) {
          var E = [0, g.usableW];
          mods.forEach(function (o) {
            if (Math.abs(o.m.y - minY) < EPS) { E.push(o.m.x); E.push(o.m.x + o.w); }
          });
          additions.forEach(function (a) {
            if (a.col === c && a.row === r && Math.abs(a.y - minY) < EPS) {
              var it2 = findItem(st, a.moduleId);
              if (it2) { E.push(a.x); E.push(a.x + it2.width); }
            }
          });
          E = E.filter(function (v, i, arr) { return arr.indexOf(v) === i; }).sort(function (a, b) { return a - b; });

          var placed = false;
		for (var hi = 0; hi < heights.length; hi++) {
		  var h2 = heights[hi];
		  if (h2 > minY + EPS) { continue; }
		  var y2 = minY - h2;

		  // есть ли уже модуль/заглушка на уровне y2..minY?
		  var hasOverlap = false;
		  for (var mi = 0; mi < mods.length; mi++) {
			var o = mods[mi];
			if (o.m.y < minY - EPS && o.m.y + o.h > y2 + EPS) { hasOverlap = true; break; }
		  }
		  if (!hasOverlap) {
			for (var ai = 0; ai < additions.length; ai++) {
			  var a = additions[ai];
			  if (a.col === c && a.row === r) {
				var itA = findItem(st, a.moduleId);
				if (itA && a.y < minY - EPS && a.y + itA.height > y2 + EPS) { hasOverlap = true; break; }
			  }
			}
		  }
		  if (hasOverlap) { minY = y2; continue; }

		  // Для заглушек используем жадный алгоритм — не требуем совпадения швов
		  // Проверка опоры (пересечение по X) делается в check() в конце autoFill
		  var pieces2 = greedy(g.usableW, widthsByH[h2]);

		  if (pieces2) {
			var x2 = 0;
			pieces2.forEach(function (w) {
			  additions.push({ moduleId: fillerId(h2, w), col: c, row: r, x: x2, y: y2 });
			  x2 += w;
			});
			minY = y2; placed = true; break;
		  }
		}
		if (!placed) { unresolved.push({ window: winIndex, w: g.usableW, h: minY }); break; }
          if (!placed) {
            unresolved.push({ window: winIndex, w: g.usableW, h: minY });
            break;
          }
        }
      }
    }

    // Перестройка: для окон, состоящих ТОЛЬКО из заглушек, подобрать
	// совместимую квадратную сетку d×d, где d делит и ширину, и высоту окна.
	// Тогда пустот нет и все вертикальные швы совпадают автоматически.
	// Кабельные модули не трогаем — их перестраивает только человек.
	var rebuilds = [];
	var fillerWidths = Object.keys(widthsByH).map(Number); // квадратные: ширина == высота
	for (var r2 = 0; r2 < cfg.rows; r2++) {
	  for (var c2 = 0; c2 < cfg.columns; c2++) {
		var mods2 = windowMods(st, c2, r2);
		if (!mods2.length) { continue; }
		var hasCable = mods2.some(function (o) {
		  var it = findItem(st, o.m.moduleId);
		  return it && !it.isFiller;
		});
		if (hasCable) { continue; } // окно с кабелями — не перестраиваем
		var area = mods2.reduce(function (a, o) { return a + o.w * o.h; }, 0);
		if (Math.abs(area - g.usableW * g.usableH) < EPS) { continue; } // и так полный
		var bestD = 0;
		for (var di = 0; di < fillerWidths.length; di++) {
		  var d = fillerWidths[di];
		  if (g.usableW % d === 0 && g.usableH % d === 0 && d > bestD) { bestD = d; }
		}
		if (!bestD) { continue; }
		var newMods = [];
		for (var yy = 0; yy < g.usableH; yy += bestD) {
		  for (var xx = 0; xx < g.usableW; xx += bestD) {
			newMods.push({ moduleId: fillerId(bestD, bestD), x: xx, y: yy });
		  }
		}
		rebuilds.push({ col: c2, row: r2, oldModules: mods2, newMods: newMods });
	  }
	}
	
	// Отбрасываем заглушки, которые нарушают выравнивание (иначе они ложатся красными)
	var cleanAdd = [];
	for (var ai2 = 0; ai2 < additions.length; ai2++) {
	  var cand = { moduleId: additions[ai2].moduleId, col: additions[ai2].col,
				   row: additions[ai2].row, x: additions[ai2].x, y: additions[ai2].y };
	  // временно добавляем в st, проверяем, откатываем
	  st.modules.push({ uid: '__tmp' + ai2, moduleId: cand.moduleId, col: cand.col, row: cand.row, x: cand.x, y: cand.y });
	  var ok = check(st, cand, '__tmp' + ai2).ok;
	  st.modules.pop();
	  if (ok) { cleanAdd.push(additions[ai2]); }
	}
	additions = cleanAdd;

    return { additions: additions, unresolved: unresolved, rebuilds: rebuilds };
  }
  
	  /* ---------- Автоотрисовка под кабели ---------- */
	function autoLayout(cables, cfg, catalog) {
	  var g = geom(cfg);
	  var modules = [];
	  var uid = 1;
	  
	  // 1. Для каждого кабеля находим минимальный подходящий модуль
	  var cableModules = cables.map(function(d) {
		var best = null;
		for (var i = 0; i < catalog.length; i++) {
		  var it = catalog[i];
		  if (it.isFiller) continue;
		  if (d >= it.cableMin && d <= it.cableMax) {
			if (!best || it.width < best.width) { best = it; }
		  }
		}
		return { diameter: d, module: best };
	  });
	  
	  // 2. Сортируем по убыванию размера модуля (сначала большие)
	  cableModules.sort(function(a, b) {
		return (b.module ? b.module.width : 0) - (a.module ? a.module.width : 0);
	  });
	  
	  // 3. Размещаем модули в окне (жадный алгоритм: снизу вверх, слева направо)
	  var placed = [];
	  cableModules.forEach(function(cm) {
		if (!cm.module) return; // кабель не влез ни в один модуль
		var it = cm.module;
		var pos = findFreePosition(placed, it.width, it.height, g.usableW, g.usableH);
		if (pos) {
		  placed.push({ x: pos.x, y: pos.y, w: it.width, h: it.height });
		  modules.push({
			uid: 'm' + (uid++),
			moduleId: it.id,
			col: 0,
			row: 0,
			x: pos.x,
			y: pos.y
		  });
		}
	  });
	  
	  return { modules: modules, uncabled: cableModules.filter(function(cm) { return !cm.module; }) };
	}

	function findFreePosition(placed, w, h, maxW, maxH) {
	  // Пробуем позиции: снизу вверх, слева направо
	  var step = 5; // шаг сетки
	  for (var y = maxH - h; y >= 0; y -= step) {
		for (var x = 0; x <= maxW - w; x += step) {
		  var overlap = false;
		  for (var i = 0; i < placed.length; i++) {
			var p = placed[i];
			if (x < p.x + p.w && x + w > p.x && y < p.y + p.h && y + h > p.y) {
			  overlap = true;
			  break;
			}
		  }
		  if (!overlap) { return { x: x, y: y }; }
		}
	  }
	  return null;
	}

  return {
    geom: geom, origin: origin, snap: snap, windowMods: windowMods,
    plateMarks: plateMarks, plateCount: plateCount,
    alignmentIssues: alignmentIssues,
    check: check, stats: stats, specification: specification,
    affected: affected, firstFree: firstFree, autoFill: autoFill,
    autoLayout: autoLayout,
    findFreePosition: findFreePosition
  };
})();
