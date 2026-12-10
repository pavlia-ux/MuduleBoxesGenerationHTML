/* ============================================================
   runtime.js — window.EditorRuntime
   Среда исполнения. Главное правило для ПолеHTMLДокумента 1С:
   НИКАКИХ таймеров, requestAnimationFrame и бесконечных анимаций.
   Всё выполняется синхронно либо по событию пользователя/окна.
   ============================================================ */
window.EditorRuntime = (function () {
  'use strict';

  var safe = false;      // безопасный режим 1С: ни переходов, ни анимаций
  var motion = false;    // разрешены ли короткие CSS-переходы по наведению

  /* Признаки запуска внутри формы 1С:
     • явный флаг host1c из Bridge1C.init;
     • параметр адреса ?host=1c (рекомендуется для формы);
     • маркеры платформы в userAgent. */
  function detect() {
    try {
      var q = (window.location.search || '').toLowerCase();
      if (q.indexOf('host=1c') >= 0 || q.indexOf('safe=1') >= 0) { return true; }
      var ua = (navigator.userAgent || '').toLowerCase();
      if (ua.indexOf('1cv8') >= 0 || ua.indexOf('1c+') >= 0 || ua.indexOf('1c/') >= 0) { return true; }
    } catch (e) { /* адрес может быть недоступен */ }
    return false;
  }

  function apply() {
    var root = document.documentElement;
    if (!root) { return; }
    var noMotion = safe || !motion;
    if (noMotion) {
      if (root.className.indexOf('no-motion') < 0) { root.className += ' no-motion'; }
    } else {
      root.className = root.className.replace(/\s*no-motion/g, '');
    }
    if (safe) {
      if (root.className.indexOf('safe-mode') < 0) { root.className += ' safe-mode'; }
    } else {
      root.className = root.className.replace(/\s*safe-mode/g, '');
    }
  }

  function setSafe(v) {
    safe = !!v;
    if (safe) { motion = false; }
    apply();
  }
  function isSafe() { return safe; }

  function setMotion(v) {
    motion = safe ? false : !!v;
    apply();
    return motion;
  }
  function isMotion() { return motion && !safe; }

  /* Выполнить после того, как холст получил реальные размеры.
     Только события окна (load/resize) — без setTimeout. */
  function afterLayout(fn) {
    var el = document.getElementById('stage');
    var r = el ? el.getBoundingClientRect() : null;
    if (r && r.width > 10 && r.height > 10) { fn(); return; }
    var done = false;
    function once() {
      if (done) { return; }
      done = true;
      window.removeEventListener('load', once);
      window.removeEventListener('resize', once);
      fn();
    }
    window.addEventListener('load', once);
    window.addEventListener('resize', once);
  }

  safe = detect();
  motion = !safe;
  apply();

  return {
    setSafe: setSafe, isSafe: isSafe,
    setMotion: setMotion, isMotion: isMotion,
    afterLayout: afterLayout
  };
})();
