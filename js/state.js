/* ============================================================
   state.js — window.EditorState
   Состояние, история Undo/Redo, шина событий.
   Добавлено clearListeners() — защита от повторной инициализации
   (форма 1С может вызвать init поверх автозапуска страницы).
   ============================================================ */
window.EditorState = (function () {
  'use strict';

  var HISTORY_LIMIT = 50;

  var state = {
    catalog: [],
    presets: [],
    config: null,
    modules: [],
    labels: {},
    selection: null,
    saved: false,
    seq: 1,
    ui: {
      showGrid: true,
      showDims: true,
      showLabels: true,
      strict: false,
      positionMode: 'inside',
      posFontSize: 7,
      motion: true,
      filterType: 'all',
      filterSize: 'all',
      filterQuery: '',
      filterDia: ''
    }
  };

  var undoStack = [];
  var redoStack = [];
  var listeners = {};

  function on(evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); }
  function emit(evt, payload) {
    var arr = listeners[evt] || [];
    for (var i = 0; i < arr.length; i++) { arr[i](payload); }
  }
  function clearListeners() { listeners = {}; }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function snapshot() {
    return { config: clone(state.config), modules: clone(state.modules), labels: clone(state.labels), seq: state.seq };
  }
  function restore(s) {
    state.config = clone(s.config);
    state.modules = clone(s.modules);
    state.labels = clone(s.labels);
    state.seq = s.seq;
    state.selection = null;
    state.saved = false;
  }

  function commit(label, mutator, opts) {
    opts = opts || {};
    var top = undoStack.length ? undoStack[undoStack.length - 1] : null;
    var coalesce = opts.coalesce && top && top.label === label && (Date.now() - top.time < 600);
    if (!coalesce) {
      undoStack.push({ snap: snapshot(), label: label, time: Date.now() });
      if (undoStack.length > HISTORY_LIMIT) { undoStack.shift(); }
    } else { top.time = Date.now(); }
    redoStack.length = 0;
    mutator(state);
    state.saved = false;
    emit('change', { label: label });
  }

  function undo() {
    if (!undoStack.length) { return false; }
    redoStack.push({ snap: snapshot(), label: 'redo', time: Date.now() });
    restore(undoStack.pop().snap);
    emit('change', { label: 'undo' });
    return true;
  }
  function redo() {
    if (!redoStack.length) { return false; }
    undoStack.push({ snap: snapshot(), label: 'undo', time: Date.now() });
    restore(redoStack.pop().snap);
    emit('change', { label: 'redo' });
    return true;
  }
  function canUndo() { return undoStack.length > 0; }
  function canRedo() { return redoStack.length > 0; }

  function init(data) {
    state.catalog = data.catalog || [];
    state.presets = data.presets || [];
    state.config = data.frameConfig;
    if (state.config.hasFlange === undefined) { state.config.hasFlange = true; }
    state.labels = clone(data.labelOffsets || {});
    if (data.displaySettings && data.displaySettings.posFontSize) {
      state.ui.posFontSize = data.displaySettings.posFontSize;
    }
    if (data.displaySettings && data.displaySettings.positionMode) {
      state.ui.positionMode = data.displaySettings.positionMode;
    }
    state.modules = [];
    state.seq = 1;
    var saved = data.savedLayout || [];
    for (var i = 0; i < saved.length; i++) {
      var m = clone(saved[i]);
      if (!m.uid) { m.uid = nextUid(); }
      state.modules.push(m);
    }
    state.selection = null;
    state.saved = false;
    undoStack.length = 0;
    redoStack.length = 0;
    emit('change', { label: 'init' });
  }

  function get() { return state; }
  function nextUid() { return 'm' + (state.seq++); }
  function item(moduleId) {
    for (var i = 0; i < state.catalog.length; i++) {
      if (state.catalog[i].id === moduleId) { return state.catalog[i]; }
    }
    return null;
  }
  function select(uid) { state.selection = uid; emit('select', { uid: uid }); }
  function setUI(patch) { Object.assign(state.ui, patch); emit('ui', patch); }
  function markSaved() { state.saved = true; emit('saved', {}); }

  return {
    on: on, emit: emit, clearListeners: clearListeners,
    init: init, get: get,
    commit: commit, undo: undo, redo: redo, canUndo: canUndo, canRedo: canRedo,
    item: item, nextUid: nextUid, select: select, setUI: setUI, markSaved: markSaved
  };
})();
