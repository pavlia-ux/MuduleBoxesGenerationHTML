/* ============================================================
   renderer.js — window.EditorRenderer
   Отрисовка холста и ч/б схемы экспорта.
   Для 1С: без d3.transition, без собственного wheel-таймера d3,
   без SVG-фильтров размытия, повторный init безопасен.
   ============================================================ */
window.EditorRenderer = (function () {
  'use strict';

  var PAPER = '#F6F2E7', PAPER_WIN = '#FCF9F1', INK = '#1B2A41';
  var INK_SOFT = '#5E7490', INK_FAINT = '#9AA7B8';
  var GRID_LINE = '#C9D6E8', GRID_MAJOR = '#AEC3DE';
  var PLATE = '#33507A', AMBER = '#F2A93B', AMBER_DEEP = '#D97E12';
  var GREEN = '#1FA876', RED = '#E2483D';

  var FLANGE_DASH_OFF = 25, FLANGE_SOLID_OFF = 50, FLANGE_RX = 40;

  var svg, node, viewport;
  var gPaper, gFlange, gFrame, gWindows, gModules, gPlateLines, gNums, gGhost, gDims, gTitle;
  var zoomBehavior, currentK = 1, userZoomed = false;
  var resizeBound = false, lastW = 0, lastH = 0;

  function clampK(k) { return Math.max(0.15, Math.min(10, k)); }

  function onResize() {
    if (!node) { return; }
    var r = node.getBoundingClientRect();
    if (Math.abs(r.width - lastW) < 1 && Math.abs(r.height - lastH) < 1) { return; }
    lastW = r.width; lastH = r.height;
    if (!userZoomed) { fit(); }
  }

  function init(sel) {
    svg = d3.select(sel);
    node = svg.node();
    svg.selectAll('*').remove();            // повторная инициализация безопасна
    svg.attr('font-family', 'Segoe UI, Helvetica Neue, Arial, sans-serif');
    buildDefs();

    viewport = svg.append('g').attr('class', 'viewport');
    gPaper      = viewport.append('g').attr('class', 'paper-layer');
    gFlange     = viewport.append('g').attr('class', 'flange-layer');
    gFrame      = viewport.append('g').attr('class', 'frame-layer');
    gWindows    = viewport.append('g').attr('class', 'windows-layer');
    gModules    = viewport.append('g').attr('class', 'modules-layer');
    gPlateLines = viewport.append('g').attr('class', 'platelines-layer').attr('pointer-events', 'none');
    gNums       = viewport.append('g').attr('class', 'nums-layer').attr('pointer-events', 'none');
    gGhost      = viewport.append('g').attr('class', 'ghost-layer').attr('pointer-events', 'none');
    gDims       = viewport.append('g').attr('class', 'dims-layer').attr('pointer-events', 'none');
    gTitle      = viewport.append('g').attr('class', 'title-layer').attr('pointer-events', 'none');

    zoomBehavior = d3.zoom()
      .scaleExtent([0.15, 10])
      .filter(function (event) {
        if (event.button) { return false; }
        var t = event.target;
        if (t && t.closest && (t.closest('.module') || t.closest('.pos-label') || t.closest('.plate-anchor'))) { return false; }
        return true;
      })
      .on('zoom', function (event) {
        viewport.attr('transform', event.transform);
        currentK = event.transform.k;
        if (event.sourceEvent) { userZoomed = true; }
        EditorState.emit('zoom', { k: currentK });
      });

    // wheel.zoom и dblclick.zoom отключаем: они используют таймеры d3.
    svg.call(zoomBehavior).on('dblclick.zoom', null).on('wheel.zoom', null);
    node.addEventListener('wheel', onWheel, false);

    svg.on('click', function (event) {
      var t = event.target;
      if (t === node || (t.closest && t.closest('.paper-layer'))) { EditorState.select(null); }
    });

    EditorState.on('change', render);
    EditorState.on('ui', render);
    EditorState.on('select', render);
    if (!resizeBound) { window.addEventListener('resize', onResize); resizeBound = true; }
    render();
  }

  /* Собственная синхронная обработка колеса — без d3.timeout. */
  function onWheel(e) {
    if (!zoomBehavior || !node) { return; }
    e.preventDefault();
    var t = d3.zoomTransform(node);
    var p = d3.pointer(e, node);
    var dy = e.deltaY;
    if (e.deltaMode === 1) { dy *= 16; } else if (e.deltaMode === 2) { dy *= 400; }
    var k = clampK(t.k * Math.pow(2, -dy * 0.0022));
    if (Math.abs(k - t.k) < 1e-6) { return; }
    var wx = t.invertX(p[0]), wy = t.invertY(p[1]);
    userZoomed = true;
    svg.call(zoomBehavior.transform, d3.zoomIdentity.translate(p[0] - wx * k, p[1] - wy * k).scale(k));
  }

  function buildDefs() {
    var defs = svg.append('defs');
    var grid = defs.append('pattern').attr('id', 'grid-pat')
      .attr('patternUnits', 'userSpaceOnUse').attr('width', 5).attr('height', 5);
    grid.append('path').attr('class', 'grid-path')
      .attr('fill', 'none').attr('stroke', GRID_LINE).attr('stroke-width', 0.45);
    var major = defs.append('pattern').attr('id', 'grid-major')
      .attr('patternUnits', 'userSpaceOnUse').attr('width', 30).attr('height', 30);
    major.append('path').attr('d', 'M 30 0 L 0 0 0 30')
      .attr('fill', 'none').attr('stroke', GRID_MAJOR).attr('stroke-width', 0.7);
    var hatch = defs.append('pattern').attr('id', 'hatch-pat')
      .attr('patternUnits', 'userSpaceOnUse').attr('width', 6).attr('height', 6)
      .attr('patternTransform', 'rotate(45)');
    hatch.append('rect').attr('width', 6).attr('height', 6).attr('fill', '#F7E3C2');
    hatch.append('line').attr('x1', 0).attr('y1', 0).attr('x2', 0).attr('y2', 6)
      .attr('stroke', AMBER).attr('stroke-width', 1.6);
    var dots = defs.append('pattern').attr('id', 'paper-dots')
      .attr('patternUnits', 'userSpaceOnUse').attr('width', 9).attr('height', 9);
    dots.append('circle').attr('cx', 1).attr('cy', 1).attr('r', 0.45).attr('fill', '#E4DECE');
  }

  function updateDefs(cfg) {
    var step = cfg.gridStep;
    var p = svg.select('#grid-pat').attr('width', step).attr('height', step);
    p.select('.grid-path').attr('d', 'M ' + step + ' 0 L 0 0 0 ' + step);
  }

  function render() {
    var st = EditorState.get();
    if (!st.config || !svg) { return; }
    var cfg = st.config, g = EditorValidator.geom(cfg);
    var bad = {};
    EditorValidator.alignmentIssues(st).forEach(function (i) { bad[i.uid] = i.reason; });
    updateDefs(cfg);
    drawPaper(g);
    drawFlange(g, cfg);
    drawFrame(g);
    drawWindows(g, cfg, st);
    drawModules(g, cfg, st, bad);
    drawPlateLines(g, cfg, st);
    drawNumbers(g, cfg, st);
    drawDims(g, cfg, st);
    drawTitle(g, cfg, st);
    gGhost.selectAll('*').remove();
  }

  /* Тень листа — статичный смещённый прямоугольник вместо feGaussianBlur. */
  function drawPaper(g) {
    var M = g.margin;
    var shadow = [{ x: -M + 3, y: -M + 7, w: g.totalW + 2 * M, h: g.totalH + 2 * M }];
    var s = gPaper.selectAll('rect.paper-shadow').data(shadow);
    s.enter().append('rect').attr('class', 'paper-shadow').attr('pointer-events', 'none').merge(s)
      .attr('x', function (d) { return d.x; }).attr('y', function (d) { return d.y; })
      .attr('width', function (d) { return d.w; }).attr('height', function (d) { return d.h; })
      .attr('rx', 6).attr('fill', '#050B14').attr('opacity', 0.45);

    var data = [{ x: -M, y: -M, w: g.totalW + 2 * M, h: g.totalH + 2 * M }];
    var r = gPaper.selectAll('rect.paper-rect').data(data);
    r.enter().append('rect').attr('class', 'paper-rect').merge(r)
      .attr('x', function (d) { return d.x; }).attr('y', function (d) { return d.y; })
      .attr('width', function (d) { return d.w; }).attr('height', function (d) { return d.h; })
      .attr('rx', 6).attr('fill', PAPER).attr('stroke', '#D8D2C2').attr('stroke-width', 1);
    var t = gPaper.selectAll('rect.paper-tex').data(data);
    t.enter().append('rect').attr('class', 'paper-tex').attr('pointer-events', 'none').merge(t)
      .attr('x', function (d) { return d.x; }).attr('y', function (d) { return d.y; })
      .attr('width', function (d) { return d.w; }).attr('height', function (d) { return d.h; })
      .attr('rx', 6).attr('fill', 'url(#paper-dots)').attr('opacity', 0.55);
  }

  function flangeRects(g) {
    return [
      { off: FLANGE_DASH_OFF,  sw: 1.1, dash: '7 5' },
      { off: FLANGE_SOLID_OFF, sw: 1.8, dash: null }
    ].map(function (d) {
      return {
        x: -d.off, y: -d.off,
        w: g.totalW + 2 * d.off, h: g.totalH + 2 * d.off,
        rx: FLANGE_RX, sw: d.sw, dash: d.dash
      };
    });
  }

  function drawFlange(g, cfg) {
    var data = cfg.hasFlange ? flangeRects(g) : [];
    var sel = gFlange.selectAll('rect').data(data);
    sel.exit().remove();
    sel.enter().append('rect').merge(sel)
      .attr('x', function (d) { return d.x; }).attr('y', function (d) { return d.y; })
      .attr('width', function (d) { return d.w; }).attr('height', function (d) { return d.h; })
      .attr('rx', function (d) { return d.rx; })
      .attr('fill', 'none')
      .attr('stroke', function (d, i) { return i === 0 ? INK_SOFT : INK; })
      .attr('stroke-width', function (d) { return d.sw; })
      .attr('stroke-dasharray', function (d) { return d.dash; });
  }

  function drawFrame(g) {
	  var sel = gFrame.selectAll('rect').data([0]);
	  sel.enter().append('rect').merge(sel)
		.attr('x', 0).attr('y', 0).attr('width', g.totalW).attr('height', g.totalH)
		.attr('rx', 10).attr('fill', PAPER_WIN).attr('stroke', INK).attr('stroke-width', 1.6);
  }

  function hexPoints(cx, cy, r) {
    var pts = [];
    for (var i = 0; i < 6; i++) {
      var a = Math.PI / 180 * (60 * i);
      pts.push((cx + r * Math.cos(a)).toFixed(2) + ',' + (cy + r * Math.sin(a)).toFixed(2));
    }
    return pts.join(' ');
  }
  function boltInnerR(hexR) { return hexR * 0.72; }

  function plateTriD(mx, oy, H) {
    var hw = 3.4, th = 3.2, gap = 0.5;
    return 'M' + (mx - hw) + ',' + (oy - gap - th) +
           ' L' + (mx + hw) + ',' + (oy - gap - th) +
           ' L' + mx + ',' + (oy - gap) + ' Z' +
           ' M' + (mx - hw) + ',' + (oy + H + gap + th) +
           ' L' + (mx + hw) + ',' + (oy + H + gap + th) +
           ' L' + mx + ',' + (oy + H + gap) + ' Z';
  }

  function plateLinesData(st, cfg, g) {
    var out = [];
    for (var r = 0; r < cfg.rows; r++) {
      for (var c = 0; c < cfg.columns; c++) {
        var o = EditorValidator.origin(cfg, c, r);
        var marks = EditorValidator.plateMarks(st, c, r);
        for (var i = 0; i < marks.length; i++) {
          out.push({ key: c + ':' + r + ':' + marks[i], x: o.x + marks[i], y1: o.y - 0.5, y2: o.y + g.usableH + 0.5 });
        }
      }
    }
    return out;
  }

  function drawWindows(g, cfg, st) {
    var wins = [];
    for (var r = 0; r < cfg.rows; r++) {
      for (var c = 0; c < cfg.columns; c++) {
        var o = EditorValidator.origin(cfg, c, r);
        wins.push({ col: c, row: r, index: r * cfg.columns + c + 1, ox: o.x, oy: o.y });
      }
    }
    var sel = gWindows.selectAll('g.window').data(wins, function (d) { return d.col + ':' + d.row; });
    sel.exit().remove();
    var enter = sel.enter().append('g').attr('class', 'window');
    enter.append('rect').attr('class', 'win-bg');
    enter.append('rect').attr('class', 'win-grid');
    enter.append('rect').attr('class', 'win-grid-major');
    enter.append('rect').attr('class', 'comp');
    enter.append('line').attr('class', 'comp-div');
    enter.append('rect').attr('class', 'win-outline');
    enter.append('polygon').attr('class', 'hex');
    enter.append('circle').attr('class', 'hex-hole');
    enter.append('text').attr('class', 'win-num');
    enter.append('g').attr('class', 'plates');

    var all = enter.merge(sel);
    all.attr('transform', function (d) { return 'translate(' + d.ox + ',' + d.oy + ')'; });

    all.select('.win-bg').attr('x', 0).attr('y', 0).attr('width', g.innerW).attr('height', g.innerH).attr('fill', PAPER_WIN);
    all.select('.win-grid').attr('x', 0).attr('y', 0).attr('width', g.usableW).attr('height', g.usableH)
      .attr('fill', 'url(#grid-pat)').attr('display', st.ui.showGrid ? null : 'none');
    all.select('.win-grid-major').attr('x', 0).attr('y', 0).attr('width', g.usableW).attr('height', g.usableH)
      .attr('fill', 'url(#grid-major)').attr('display', st.ui.showGrid ? null : 'none');

    all.select('.comp').attr('x', g.usableW).attr('y', 0)
      .attr('width', cfg.compressionWidth).attr('height', g.usableH)
      .attr('fill', 'url(#hatch-pat)').attr('stroke', 'none');
    all.select('.comp-div')
      .attr('x1', g.usableW).attr('y1', 0).attr('x2', g.usableW).attr('y2', g.innerH)
      .attr('stroke', INK).attr('stroke-width', 1.1);
    all.select('.win-outline').attr('x', 0).attr('y', 0).attr('width', g.innerW).attr('height', g.innerH)
      .attr('fill', 'none').attr('stroke', INK).attr('stroke-width', 1.1);

    var hexR = Math.min(cfg.compressionWidth * 0.34, g.usableH * 0.22);
    var cx = g.usableW + cfg.compressionWidth / 2, cy = g.usableH / 2;
    all.select('.hex').attr('points', hexPoints(cx, cy, hexR))
      .attr('fill', INK).attr('stroke', INK).attr('stroke-width', 1.5);
    all.select('.hex-hole').attr('cx', cx).attr('cy', cy).attr('r', boltInnerR(hexR))
      .attr('fill', '#FFFFFF').attr('stroke', 'none');

    all.select('.win-num').attr('x', cx).attr('y', 9).attr('text-anchor', 'middle')
      .attr('font-size', 6).attr('font-weight', 700).attr('fill', '#6B5A33')
      .text(function (d) { return 'ОКНО ' + d.index; });

    all.each(function (d) {
      var marks = EditorValidator.plateMarks(st, d.col, d.row);
      var tri = d3.select(this).select('.plates').selectAll('path').data(marks);
      tri.exit().remove();
      tri.enter().append('path').merge(tri)
        .attr('fill', PLATE)
        .attr('d', function (x) { return plateTriD(x, 0, g.usableH); });
    });
  }

  function drawPlateLines(g, cfg, st) {
    var lines = plateLinesData(st, cfg, g);
    var sel = gPlateLines.selectAll('line').data(lines, function (d) { return d.key; });
    sel.exit().remove();
    sel.enter().append('line').merge(sel)
      .attr('x1', function (d) { return d.x; }).attr('y1', function (d) { return d.y1; })
      .attr('x2', function (d) { return d.x; }).attr('y2', function (d) { return d.y2; })
      .attr('stroke', PLATE).attr('stroke-width', 0.8).attr('opacity', 0.9);
  }

  function drawModules(g, cfg, st, bad) {
    var data = st.modules.filter(function (m) { return !!EditorState.item(m.moduleId); });
    var sel = gModules.selectAll('g.module').data(data, function (d) { return d.uid; });
    sel.exit().remove();

    var enter = sel.enter().append('g').attr('class', 'module');
    enter.append('rect').attr('class', 'body');
    enter.append('path').attr('class', 'fill-x');
    enter.append('circle').attr('class', 'hole-outer');
    enter.append('circle').attr('class', 'hole-inner');
    enter.append('rect').attr('class', 'lbl-chip');
    enter.append('text').attr('class', 'lbl-size');
    enter.append('text').attr('class', 'lbl-range');
    enter.append('rect').attr('class', 'sel-outline');
    var badge = enter.append('g').attr('class', 'del-badge').attr('pointer-events', 'all');
	badge.append('circle').attr('r', 5.5).attr('fill', '#FF5D5D').attr('stroke', PAPER).attr('stroke-width', 1.5);
	badge.append('path').attr('d', 'M-2.2,-2.2 L2.2,2.2 M2.2,-2.2 L-2.2,2.2')
	  .attr('stroke', '#fff').attr('stroke-width', 1.6).attr('stroke-linecap', 'round');

    if (window.EditorInteraction && EditorInteraction.bindModuleDrag) { EditorInteraction.bindModuleDrag(enter); }

    var all = enter.merge(sel);
    var showLbl = st.ui.showLabels && st.ui.positionMode === 'none';

    all.each(function (d) {
      var it = EditorState.item(d.moduleId);
      var o = EditorValidator.origin(cfg, d.col, d.row);
      var w = it.width, h = it.height;
      var gEl = d3.select(this);
      var selected = st.selection === d.uid;
      var mis = !!bad[d.uid];
      var oob = d.col >= cfg.columns || d.row >= cfg.rows ||
                d.x < -1e-6 || d.y < -1e-6 || d.x + w > g.usableW + 1e-6 || d.y + h > g.usableH + 1e-6;

      gEl.attr('transform', 'translate(' + (o.x + d.x) + ',' + (o.y + d.y) + ')')
        .classed('selected', selected).classed('oob', oob).classed('misaligned', mis);

      gEl.select('.body').attr('width', w).attr('height', h)
        .attr('fill', it.color).attr('fill-opacity', it.isFiller ? 0.10 : 0.16)
        .attr('stroke', (mis || oob) ? RED : it.color)
        .attr('stroke-width', (mis || oob) ? 2.2 : 1.6)
        .attr('stroke-dasharray', (mis || oob) ? '5 3' : null);

      gEl.select('.fill-x').attr('display', it.isFiller ? null : 'none')
        .attr('d', 'M0,0 L' + w + ',' + h + ' M' + w + ',0 L0,' + h)
        .attr('stroke', it.color).attr('stroke-width', 1.4).attr('opacity', 0.85).attr('fill', 'none');

      var rOut = Math.min(w, h) * 0.36;
      gEl.select('.hole-outer').attr('display', it.isFiller ? 'none' : null)
        .attr('cx', w / 2).attr('cy', h / 2).attr('r', rOut)
        .attr('fill', PAPER_WIN).attr('stroke', it.color).attr('stroke-width', 1.5);
      gEl.select('.hole-inner').attr('display', it.isFiller ? 'none' : null)
        .attr('cx', w / 2).attr('cy', h / 2).attr('r', rOut * 0.62)
        .attr('fill', 'none').attr('stroke', it.color).attr('stroke-width', 1.2);

      var font = Math.max(4.5, Math.min(13, h * 0.22));
      var sizeText = it.isFiller ? ('FB ' + it.width) : (it.width + '/0');
      var chipW = Math.min(w - 2, sizeText.length * font * 0.62 + 3);
      gEl.select('.lbl-chip').attr('display', showLbl ? null : 'none')
        .attr('x', 1.2).attr('y', h - 2 - font).attr('width', chipW).attr('height', font + 1.6)
        .attr('fill', PAPER_WIN).attr('opacity', 0.88);
      gEl.select('.lbl-size').attr('display', showLbl ? null : 'none')
        .attr('x', 2.4).attr('y', h - 3).attr('font-size', font).attr('font-weight', 700)
        .attr('fill', INK).text(sizeText);
      gEl.select('.lbl-range').attr('display', (showLbl && !it.isFiller && h >= 60) ? null : 'none')
        .attr('x', 2.4).attr('y', font * 0.8 + 1.5).attr('font-size', font * 0.66)
        .attr('fill', INK_SOFT).text('Ø' + it.cableMin + '–' + it.cableMax);

      gEl.select('.sel-outline').attr('display', selected ? null : 'none')
	    .attr('x', -1.6).attr('y', -1.6).attr('width', w + 3.2).attr('height', h + 3.2)
	    .attr('fill', 'none').attr('stroke', AMBER).attr('stroke-width', 2)
	    .attr('stroke-dasharray', '5 3')
	    .attr('pointer-events', 'none');
	  gEl.select('.del-badge').attr('display', selected ? null : 'none')
	    .attr('transform', 'translate(' + (w - 6) + ',' + 6 + ')')
	    .attr('pointer-events', 'all');
    });
  }

  /* ---------- Номера позиций ---------- */
  function posMap(st) {
    var spec = EditorValidator.specification(st);
    var map = { comp: 1, plate: 2, byId: {} };
    spec.rows.forEach(function (r) {
      if (r.id === '__comp') { map.comp = r.pos; }
      else if (r.id === '__plate') { map.plate = r.pos; }
      else if (r.id) { map.byId[r.id] = r.pos; }
    });
    return map;
  }

  function baseLabels(st, cfg, g, mode) {
    var pm = posMap(st);
    var out = [];
    for (var r = 0; r < cfg.rows; r++) {
      for (var c = 0; c < cfg.columns; c++) {
        var o = EditorValidator.origin(cfg, c, r);
        out.push({
          key: 'comp:' + c + ':' + r, type: 'comp', num: pm.comp,
          cx: o.x + g.usableW + cfg.compressionWidth / 2, top: o.y, H: g.usableH
        });
        var marks = EditorValidator.plateMarks(st, c, r);
        for (var mi = 0; mi < marks.length; mi++) {
          var mx = o.x + marks[mi];
          out.push({
            key: 'plate:' + c + ':' + r + ':' + Math.round(marks[mi]),
            type: 'plate', num: pm.plate, mx: mx, top: o.y, H: g.usableH
          });
        }
      }
    }
    st.modules.forEach(function (m) {
      var it = EditorState.item(m.moduleId);
      if (!it || pm.byId[m.moduleId] === undefined) { return; }
      var o = EditorValidator.origin(cfg, m.col, m.row);
      out.push({
        key: m.uid, type: 'module', num: pm.byId[m.moduleId], mode: mode,
        x: o.x + m.x, y: o.y + m.y, w: it.width, h: it.height
      });
    });
    return out;
  }

  function resolveLabel(d, st) {
    var ov = st.labels[d.key] || {};
    var fs = st.ui.posFontSize;
    var defLeader = d.type === 'plate' ? true : (d.type === 'module' ? d.mode === 'leader' : false);
    var leader = ov.leader !== undefined ? !!ov.leader : defLeader;
    var dir = ov.dir === -1 ? -1 : (ov.dir === 1 ? 1 : (d.type === 'plate' ? -1 : 1));
    var dx = ov.dx || 0, dy = ov.dy || 0;
    var res = { key: d.key, num: d.num, type: d.type, fs: fs, leader: leader, dir: dir, defLeader: defLeader };

    if (leader) {
      var ax, ay, bx, by;
      if (d.type === 'module') {
        ax = dir > 0 ? d.x + d.w : d.x; ay = d.y;
        bx = ax + 7 * dir; by = ay + 7;
      } else if (d.type === 'plate') {
        var ty = ov.ty === undefined ? 0 : ov.ty;
        ty = Math.max(0, Math.min(d.H, ty));
        res.ty = ty; res.H = d.H;
        ax = d.mx; ay = d.top + ty;
        bx = ax + 7 * dir; by = d.top + 8;
      } else {
        ax = d.cx; ay = d.top;
        bx = ax + 7 * dir; by = ay + 8;
      }
      res.ax = ax; res.ay = ay;
      res.sx = bx + dx; res.sy = by + dy;
      res.shelfEnd = res.sx + 8 * dir;
      res.numX = res.sx + 4 * dir;
      res.numY = res.sy - 1.5;
    } else {
      if (d.type === 'module') { res.x = d.x + 1.6 + dx; res.y = d.y + d.h - 2 + dy; res.anchor = 'start'; }
      else if (d.type === 'plate') { res.x = d.mx - 2 + dx; res.y = d.top + 9 + dy; res.anchor = 'end'; }
      else { res.x = d.cx + dx; res.y = d.top + d.H - 4 + dy; res.anchor = 'middle'; }
      res.numX = res.x; res.numY = res.y;
    }
    return res;
  }

  function resolvedLabels(st, cfg, g, mode) {
    return baseLabels(st, cfg, g, mode).map(function (d) { return resolveLabel(d, st); });
  }

  function allLabels() {
    var st = EditorState.get();
    if (!st.config) { return []; }
    return resolvedLabels(st, st.config, EditorValidator.geom(st.config), st.ui.positionMode);
  }

  function labelByKey(key) {
    var all = allLabels();
    for (var i = 0; i < all.length; i++) {
      if (all[i].key === key) { return all[i]; }
    }
    return null;
  }

  function drawNumbers(g, cfg, st) {
    gNums.selectAll('*').remove();
    if (st.ui.positionMode === 'none') { return; }
    var items = resolvedLabels(st, cfg, g, st.ui.positionMode);

    items.forEach(function (d) {
      if (d.leader) {
        gNums.append('path').attr('class', 'pos-leader')
          .attr('d', 'M' + d.ax + ',' + d.ay + ' L' + d.sx + ',' + d.sy + ' L' + d.shelfEnd + ',' + d.sy)
          .attr('fill', 'none').attr('stroke', INK).attr('stroke-width', 0.9);
      }
      if (d.leader && d.type === 'plate') {
        var h = gNums.append('g').attr('class', 'plate-anchor')
          .datum({ key: d.key, ty: d.ty, H: d.H, num: d.num })
          .attr('transform', 'translate(' + d.ax + ',' + d.ay + ')')
          .attr('pointer-events', 'all');
        h.append('circle').attr('class', 'anchor-hit').attr('r', 4).attr('fill', 'transparent');
        h.append('circle').attr('class', 'anchor-dot').attr('r', 1.5)
          .attr('fill', AMBER).attr('stroke', '#FFFFFF').attr('stroke-width', 0.6);
      }
      var grp = gNums.append('g').attr('class', 'pos-label').datum(d)
        .attr('transform', 'translate(' + d.numX + ',' + d.numY + ')')
        .attr('pointer-events', 'all');
      var anchor = d.leader ? 'middle' : d.anchor;
      var hitX = anchor === 'middle' ? -d.fs : (anchor === 'end' ? -2 * d.fs : 0);
      grp.append('rect').attr('class', 'lbl-hit')
        .attr('x', hitX - 1).attr('y', -d.fs)
        .attr('width', 2 * d.fs + 2).attr('height', d.fs + 4).attr('fill', 'transparent');
      grp.append('text').attr('text-anchor', anchor)
        .attr('font-size', d.fs).attr('font-weight', 700).attr('fill', INK).text(d.num);
    });

    if (window.EditorInteraction) {
      if (EditorInteraction.bindLabelDrag) { EditorInteraction.bindLabelDrag(gNums.selectAll('.pos-label')); }
      if (EditorInteraction.bindAnchorDrag) { EditorInteraction.bindAnchorDrag(gNums.selectAll('.plate-anchor')); }
    }
  }

  function redrawNumbers() {
    var st = EditorState.get();
    if (!st.config || !gNums) { return; }
    drawNumbers(EditorValidator.geom(st.config), st.config, st);
  }
  function moveLabel(key, dx, dy) {
    var st = EditorState.get();
    if (!st.labels[key]) { st.labels[key] = {}; }
    st.labels[key].dx = dx;
    st.labels[key].dy = dy;
    redrawNumbers();
  }
  function moveLabels(entries) {
    var st = EditorState.get();
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (!st.labels[e.key]) { st.labels[e.key] = {}; }
      st.labels[e.key].dx = e.dx;
      st.labels[e.key].dy = e.dy;
    }
    redrawNumbers();
  }
  function moveLabelAnchor(key, ty) {
    var st = EditorState.get();
    if (!st.labels[key]) { st.labels[key] = {}; }
    st.labels[key].ty = ty;
    redrawNumbers();
  }
  function moveAnchors(entries) {
    var st = EditorState.get();
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (!st.labels[e.key]) { st.labels[e.key] = {}; }
      st.labels[e.key].ty = e.ty;
    }
    redrawNumbers();
  }

  function worldToScreen(wx, wy) {
    var t = d3.zoomTransform(node);
    return { x: t.applyX(wx), y: t.applyY(wy) };
  }

  /* ---------- Размеры / штамп ---------- */
  function drawDims(g, cfg, st) {
    gDims.selectAll('*').remove();
    if (!st.ui.showDims) { return; }
    var fl = cfg.hasFlange;
    var outer = fl ? 44 : 22;
    var inner = fl ? 8 : 20;
    dimH(gDims, 0, g.totalW, g.totalH + outer, g.totalW + ' мм', 8);
    dimV(gDims, 0, g.totalH, -outer, g.totalH + ' мм', 8);
    var b = g.border;
    dimH(gDims, b, b + g.usableW, -inner, String(g.usableW), 6.5);
    dimH(gDims, b + g.usableW, b + g.innerW, -inner, String(cfg.compressionWidth), 6);
    dimV(gDims, b, b + g.usableH, g.totalW + inner, String(g.usableH), 6.5);
  }
  function dimH(gEl, x1, x2, y, label, font) {
    var grp = gEl.append('g');
    grp.append('line').attr('x1', x1 + 7).attr('y1', y).attr('x2', x2 - 7).attr('y2', y).attr('stroke', INK_SOFT).attr('stroke-width', 0.8);
    grp.append('path').attr('d', 'M' + x1 + ',' + y + ' l7,-3 v6 z M' + x2 + ',' + y + ' l-7,-3 v6 z').attr('fill', INK_SOFT);
    grp.append('line').attr('x1', x1).attr('y1', y - 5).attr('x2', x1).attr('y2', y + 5).attr('stroke', INK_FAINT).attr('stroke-width', 0.6);
    grp.append('line').attr('x1', x2).attr('y1', y - 5).attr('x2', x2).attr('y2', y + 5).attr('stroke', INK_FAINT).attr('stroke-width', 0.6);
    grp.append('text').attr('x', (x1 + x2) / 2).attr('y', y - 4).attr('text-anchor', 'middle')
      .attr('font-size', font).attr('font-family', 'Consolas, Menlo, monospace').attr('fill', INK_SOFT).text(label);
  }
  function dimV(gEl, y1, y2, x, label, font) {
    var grp = gEl.append('g');
    grp.append('line').attr('x1', x).attr('y1', y1 + 7).attr('x2', x).attr('y2', y2 - 7).attr('stroke', INK_SOFT).attr('stroke-width', 0.8);
    grp.append('path').attr('d', 'M' + x + ',' + y1 + ' l-3,7 h6 z M' + x + ',' + y2 + ' l-3,-7 h6 z').attr('fill', INK_SOFT);
    grp.append('line').attr('x1', x - 5).attr('y1', y1).attr('x2', x + 5).attr('y2', y1).attr('stroke', INK_FAINT).attr('stroke-width', 0.6);
    grp.append('line').attr('x1', x - 5).attr('y1', y2).attr('x2', x + 5).attr('y2', y2).attr('stroke', INK_FAINT).attr('stroke-width', 0.6);
    grp.append('text').attr('transform', 'translate(' + (x - 4) + ',' + ((y1 + y2) / 2) + ') rotate(-90)')
      .attr('text-anchor', 'middle').attr('font-size', font).attr('font-family', 'Consolas, Menlo, monospace').attr('fill', INK_SOFT).text(label);
  }
  function drawTitle(g, cfg, st) {
    gTitle.selectAll('*').remove();
    var s = EditorValidator.stats(st);
    var W = 176, H = 34;
    var x = g.totalW + g.margin - W - 4, y = g.totalH + g.margin - H - 4;
    var grp = gTitle.append('g').attr('transform', 'translate(' + x + ',' + y + ')');
    grp.append('rect').attr('width', W).attr('height', H).attr('fill', PAPER_WIN).attr('stroke', INK_FAINT).attr('stroke-width', 0.8);
    grp.append('line').attr('x1', W - 46).attr('y1', 0).attr('x2', W - 46).attr('y2', H).attr('stroke', INK_FAINT).attr('stroke-width', 0.6);
    var name = cfg.frameName || 'Рама';
    if (name.length > 30) { name = name.slice(0, 29) + '…'; }
    grp.append('text').attr('x', 5).attr('y', 11).attr('font-size', 7).attr('font-weight', 700).attr('fill', INK).text(name);
    grp.append('text').attr('x', 5).attr('y', 21).attr('font-size', 5.5).attr('font-family', 'Consolas, Menlo, monospace').attr('fill', INK_SOFT)
      .text('Габарит ' + g.totalW + '×' + g.totalH + ' мм · Модулей ' + st.modules.length);
    grp.append('text').attr('x', 5).attr('y', 30).attr('font-size', 5).attr('fill', INK_FAINT)
      .text('Раскладка уплотнительных модулей · размеры в мм · лист 1');
    grp.append('circle').attr('cx', W - 23).attr('cy', 12).attr('r', 4).attr('fill', s.isValid ? GREEN : AMBER);
    grp.append('text').attr('x', W - 23).attr('y', 26).attr('text-anchor', 'middle').attr('font-size', 5).attr('font-weight', 700)
      .attr('fill', s.isValid ? GREEN : AMBER_DEEP).text(s.isValid ? 'ГОТОВО' : 'ЗАПОЛНИТЬ');
  }

  /* ---------- Масштаб: мгновенно, без переходов ---------- */
  function fit() {
    var st = EditorState.get();
    if (!st.config || !node) { return; }
    var g = EditorValidator.geom(st.config);
    var M = g.margin, w = g.totalW + 2 * M, h = g.totalH + 2 * M;
    var rect = node.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) { return; }
    lastW = rect.width; lastH = rect.height;
    var k = clampK(Math.min(rect.width / w, rect.height / h) * 0.94);
    var t = d3.zoomIdentity.translate((rect.width - w * k) / 2 + M * k, (rect.height - h * k) / 2 + M * k).scale(k);
    userZoomed = false;
    svg.call(zoomBehavior.transform, t);
  }
  function zoomBy(f) {
    if (!node) { return; }
    var rect = node.getBoundingClientRect();
    var t = d3.zoomTransform(node);
    var k = clampK(t.k * f);
    var cx = rect.width / 2, cy = rect.height / 2;
    var wx = t.invertX(cx), wy = t.invertY(cy);
    userZoomed = true;
    svg.call(zoomBehavior.transform, d3.zoomIdentity.translate(cx - wx * k, cy - wy * k).scale(k));
  }
  function getZoom() { return currentK; }
  function worldFromEvent(se) {
    var p = d3.pointer(se, node), t = d3.zoomTransform(node);
    return { x: t.invertX(p[0]), y: t.invertY(p[1]) };
  }
  function windowAt(wx, wy) {
    var st = EditorState.get(), cfg = st.config, g = EditorValidator.geom(cfg);
    for (var r = 0; r < cfg.rows; r++) {
      for (var c = 0; c < cfg.columns; c++) {
        var o = EditorValidator.origin(cfg, c, r);
        if (wx >= o.x && wx <= o.x + g.innerW && wy >= o.y && wy <= o.y + g.innerH) {
          return { col: c, row: r, ox: o.x, oy: o.y, localX: wx - o.x, localY: wy - o.y };
        }
      }
    }
    return null;
  }
  function showGhost(info) {
    gGhost.selectAll('*').remove();
    var col = info.ok ? GREEN : RED;
    if (info.winRect) {
      gGhost.append('rect').attr('x', info.winRect.x).attr('y', info.winRect.y)
        .attr('width', info.winRect.w).attr('height', info.winRect.h)
        .attr('fill', col).attr('fill-opacity', 0.05).attr('stroke', col).attr('stroke-opacity', 0.5).attr('stroke-width', 1.2);
    }
    var grp = gGhost.append('g').attr('transform', 'translate(' + info.wx + ',' + info.wy + ')');
    grp.append('rect').attr('width', info.w).attr('height', info.h)
      .attr('fill', col).attr('fill-opacity', 0.15).attr('stroke', col).attr('stroke-width', 2).attr('stroke-dasharray', '6 3');
    if (info.item && !info.item.isFiller) {
      grp.append('circle').attr('cx', info.w / 2).attr('cy', info.h / 2).attr('r', Math.min(info.w, info.h) * 0.36)
        .attr('fill', 'none').attr('stroke', col).attr('stroke-width', 1.4).attr('opacity', 0.8);
    } else {
      grp.append('path').attr('d', 'M0,0 L' + info.w + ',' + info.h + ' M' + info.w + ',0 L0,' + info.h)
        .attr('stroke', col).attr('stroke-width', 1.4).attr('opacity', 0.8).attr('fill', 'none');
    }
  }
  function hideGhost() { if (gGhost) { gGhost.selectAll('*').remove(); } }
  function setDragging(uid, on) {
    gModules.selectAll('g.module').filter(function (d) { return d.uid === uid; }).attr('opacity', on ? 0.3 : 1);
  }
  function rebindModules() {
    if (window.EditorInteraction && EditorInteraction.bindModuleDrag) {
      EditorInteraction.bindModuleDrag(gModules.selectAll('g.module'));
    }
  }

  /* ---------- Ч/б схема экспорта ---------- */
  function schematicSVG() {
    var st = EditorState.get();
    var cfg = st.config, g = EditorValidator.geom(cfg);
    var mode = st.ui.positionMode === 'leader' ? 'leader' : 'inside';
    var M = cfg.hasFlange ? 42 : 8, pad = 4;
    var vw = g.totalW + 2 * M + 2 * pad, vh = g.totalH + 2 * M + 2 * pad;
    var ox0 = -M - pad, oy0 = -M - pad;
    var S = [];

    S.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + vw + '" height="' + vh +
      '" viewBox="' + ox0 + ' ' + oy0 + ' ' + vw + ' ' + vh +
      '" font-family="Arial, Helvetica, sans-serif">');
    S.push('<rect x="' + ox0 + '" y="' + oy0 + '" width="' + vw + '" height="' + vh + '" fill="#FFFFFF"/>');

    if (cfg.hasFlange) {
      flangeRects(g).forEach(function (d) {
        S.push('<rect x="' + d.x + '" y="' + d.y + '" width="' + d.w + '" height="' + d.h +
          '" rx="' + d.rx + '" fill="none" stroke="#000" stroke-width="' + d.sw + '"' +
          (d.dash ? ' stroke-dasharray="' + d.dash + '"' : '') + '/>');
      });
    }

    S.push('<rect x="0" y="0" width="' + g.totalW + '" height="' + g.totalH + '" rx="5" fill="#FFF" stroke="#000" stroke-width="1.6"/>');

    for (var r = 0; r < cfg.rows; r++) {
      for (var c = 0; c < cfg.columns; c++) {
        var o = EditorValidator.origin(cfg, c, r);
        S.push('<rect x="' + o.x + '" y="' + o.y + '" width="' + g.innerW + '" height="' + g.innerH + '" fill="#FFF" stroke="#000" stroke-width="1.1"/>');
        S.push('<line x1="' + (o.x + g.usableW) + '" y1="' + o.y + '" x2="' + (o.x + g.usableW) + '" y2="' + (o.y + g.innerH) + '" stroke="#000" stroke-width="1.1"/>');

        var hexR = Math.min(cfg.compressionWidth * 0.34, g.usableH * 0.22);
        var cx = o.x + g.usableW + cfg.compressionWidth / 2, cy = o.y + g.usableH / 2;
        S.push('<polygon points="' + hexPoints(cx, cy, hexR) + '" fill="#000" stroke="#000" stroke-width="1.5"/>');
        S.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + boltInnerR(hexR) + '" fill="#FFF"/>');

        var marks = EditorValidator.plateMarks(st, c, r);
        for (var mi = 0; mi < marks.length; mi++) {
          S.push('<path d="' + plateTriD(o.x + marks[mi], o.y, g.usableH) + '" fill="#000"/>');
        }
      }
    }

    st.modules.forEach(function (m) {
      var it = EditorState.item(m.moduleId);
      if (!it) { return; }
      var o = EditorValidator.origin(cfg, m.col, m.row);
      var x = o.x + m.x, y = o.y + m.y, w = it.width, h = it.height;
      S.push('<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="#FFF" stroke="#000" stroke-width="1.4"/>');
      if (it.isFiller) {
        S.push('<path d="M' + x + ',' + y + ' L' + (x + w) + ',' + (y + h) + ' M' + (x + w) + ',' + y + ' L' + x + ',' + (y + h) + '" stroke="#000" stroke-width="1.4" fill="none"/>');
      } else {
        var rOut = Math.min(w, h) * 0.36;
        S.push('<circle cx="' + (x + w / 2) + '" cy="' + (y + h / 2) + '" r="' + rOut + '" fill="#FFF" stroke="#000" stroke-width="1.5"/>');
        S.push('<circle cx="' + (x + w / 2) + '" cy="' + (y + h / 2) + '" r="' + (rOut * 0.62) + '" fill="none" stroke="#000" stroke-width="1.2"/>');
      }
    });

    plateLinesData(st, cfg, g).forEach(function (l) {
      S.push('<line x1="' + l.x + '" y1="' + l.y1 + '" x2="' + l.x + '" y2="' + l.y2 + '" stroke="#000" stroke-width="0.8"/>');
    });

    if (st.ui.positionMode !== 'none') {
      resolvedLabels(st, cfg, g, mode).forEach(function (d) {
        if (d.leader) {
          S.push('<path d="M' + d.ax + ',' + d.ay + ' L' + d.sx + ',' + d.sy + ' L' + d.shelfEnd + ',' + d.sy + '" fill="none" stroke="#000" stroke-width="0.9"/>');
          S.push('<text x="' + d.numX + '" y="' + d.numY + '" text-anchor="middle" font-size="' + d.fs + '" font-weight="bold" fill="#000">' + d.num + '</text>');
        } else {
          S.push('<text x="' + d.x + '" y="' + d.y + '" text-anchor="' + d.anchor + '" font-size="' + d.fs + '" font-weight="bold" fill="#000">' + d.num + '</text>');
        }
      });
    }

    S.push('</svg>');
    return S.join('');
  }

  function serializeSVG() { return schematicSVG(); }

  function exportPNG(cb) {
    var st = EditorState.get();
    var g = EditorValidator.geom(st.config);
    var M = st.config.hasFlange ? 42 : 8, pad = 4, scale = 2;
    var w = (g.totalW + 2 * M + 2 * pad) * scale;
    var h = (g.totalH + 2 * M + 2 * pad) * scale;
    var str = schematicSVG();
    var img = new Image();
    img.onload = function () {
      try {
        var canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        cb(null, canvas.toDataURL('image/png'));
      } catch (err) { cb(err, null); }
    };
    img.onerror = function () { cb(new Error('Не удалось растеризовать SVG'), null); };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(str);
  }

  return {
    init: init, render: render, fit: fit, zoomBy: zoomBy, getZoom: getZoom,
    worldFromEvent: worldFromEvent, worldToScreen: worldToScreen, windowAt: windowAt,
    showGhost: showGhost, hideGhost: hideGhost, setDragging: setDragging,
    moveLabel: moveLabel, moveLabels: moveLabels, moveLabelAnchor: moveLabelAnchor, moveAnchors: moveAnchors,
    labelByKey: labelByKey, allLabels: allLabels,
    rebindModules: rebindModules, serializeSVG: serializeSVG, exportPNG: exportPNG
  };
})();
