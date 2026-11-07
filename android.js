/* Adattamento Android: scala 1920x1080, player ExoPlayer nativo, tocco diretto */
(function () {
  'use strict';
  var IND = function (list, el) { return Array.prototype.indexOf.call(list, el); };
  var $q = function (s) { return document.querySelectorAll(s); };

  function key(code) {
    var e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'keyCode', { get: function () { return code; } });
    document.dispatchEvent(e);
  }
  window.sendKey = key;

  /* ---------- adatta 1920x1080 allo schermo ---------- */
  var st = document.createElement('style');
  st.textContent = 'html{width:100%!important;height:100%!important;overflow:hidden!important;background:transparent!important}' +
    'body{position:absolute!important;left:0;top:0;background:transparent!important;transform-origin:0 0}' +
    '#video{visibility:hidden!important}';
  document.head.appendChild(st);
  window.__fit = { s: 1, tx: 0, ty: 0 };
  function fit() {
    var w = window.innerWidth, h = window.innerHeight, s = Math.min(w / 1920, h / 1080);
    var tx = (w - 1920 * s) / 2, ty = (h - 1080 * s) / 2;
    document.body.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + s + ')';
    window.__fit = { s: s, tx: tx, ty: ty };
    if (window.__place) window.__place();
  }
  window.addEventListener('resize', fit); fit();

  /* ---------- <video> sostituito da ExoPlayer ---------- */
  window.makeNativeVideo = function (el) {
    if (!window.NativePlayer) return el;
    var L = {}, src = '', cls = '', cache = { pos: 0, dur: 0, paused: true };
    function pull() {
      try { var p = NativePlayer.state().split('|'); cache.pos = (+p[0]) / 1000; cache.dur = (+p[1]) / 1000; cache.paused = p[2] === '1'; } catch (e) {}
      return cache;
    }
    function place() {
      var f = window.__fit, d = window.devicePixelRatio || 1, r;
      if (/\bfull\b/.test(cls)) r = [0, 0, 1920, 1080, false, true];
      else if (/\bmini\b/.test(cls)) r = [1130, 232, 710, 400, true, true];
      else r = [0, 0, 1, 1, false, false];
      try {
        NativePlayer.place((f.tx + r[0] * f.s) * d, (f.ty + r[1] * f.s) * d, r[2] * f.s * d, r[3] * f.s * d, r[4], r[5]);
      } catch (e) {}
    }
    window.__place = place;
    window.__nativeVideoEvent = function (t) { (L[t] || []).forEach(function (f) { f({ type: t }); }); };
    var o = {
      addEventListener: function (t, f) { (L[t] = L[t] || []).push(f); },
      play: function () { NativePlayer.play(); },
      pause: function () { NativePlayer.pause(); },
      load: function () { if (!src) NativePlayer.stop(); },
      removeAttribute: function (n) { if (n === 'src') src = ''; }
    };
    Object.defineProperty(o, 'src', { get: function () { return src; }, set: function (u) { src = u; NativePlayer.load(String(u)); } });
    Object.defineProperty(o, 'className', { get: function () { return cls; }, set: function (c) { cls = c; el.className = c; place(); setTimeout(place, 300); } });
    Object.defineProperty(o, 'currentTime', { get: function () { return pull().pos; }, set: function (t) { NativePlayer.seek(Math.max(0, t) * 1000); } });
    Object.defineProperty(o, 'duration', { get: function () { return pull().dur; } });
    Object.defineProperty(o, 'paused', { get: function () { return pull().paused; } });
    return o;
  };

  /* ---------- tocco diretto ---------- */
  function isUi(t) { return t && (t.tagName === 'INPUT' || t.tagName === 'BUTTON' || t.tagName === 'TEXTAREA'); }
  function tap(t) {
    var a = window.__app; if (!a) return;
    var S = a.S, el, i, s;
    if (S.screen === 'menu') {
      if ((el = t.closest('.card'))) { S.mf = IND(el.parentNode.children, el); key(13); }
      else if (t.closest('.mlogout')) { S.mf = 3; key(13); }
      return;
    }
    if (S.screen === 'player') return key(13);
    if (S.screen === 'detail') {
      if ((el = t.closest('#detail .chip'))) { S.ds = IND($q('#detail .chip'), el); S.de = 0; S.df = 'seasons'; a.renderDetail(); }
      else if ((el = t.closest('#detail .eprow'))) {
        s = a.win(a.curEps().length, S.de, 6, 2); S.de = s + IND($q('#detail .eprow'), el); S.df = 'eps'; key(13);
      }
      return;
    }
    if (S.screen !== 'home') return;
    if (t.closest('.sw')) return key(405);
    if ((el = t.closest('#chips .chip'))) {
      i = a.win(S.cats.length, S.catIdx, 6, 2) + IND($q('#chips .chip'), el);
      S.catIdx = i; S.f = 'cats'; a.render();
      if (S.cats[i] && S.cats[i].search) key(13); else a.loadItems();
      return;
    }
    if ((el = t.closest('#content .row'))) { S.idx = a.win(S.items.length, S.idx, 8, 3) + IND($q('#content .row'), el); }
    else if ((el = t.closest('#content .gr'))) { S.idx = a.win(S.items.length, S.idx, 7, 3) + IND($q('#content .gr'), el); }
    else if ((el = t.closest('#content .tile'))) { S.idx = S.r0 * a.COLS + IND($q('#content .tile'), el); }
    else return;
    S.f = 'content'; var q = document.getElementById('sq'); if (q) q.blur();
    key(13);
  }

  /* scorrimento a trascinamento: ogni "passo" simula una freccia */
  var sx, sy, ax, ay, t0, moved, fingers, region;
  function regionOf(t) {
    var a = window.__app; if (!a) return null;
    if (a.S.screen === 'player' || a.S.screen === 'detail') return a.S.screen;
    if (a.S.screen === 'home' && t.closest && t.closest('#content')) return 'content';
    return null;
  }
  function stepY() {
    var a = window.__app, S = a.S;
    if (S.screen === 'player') return 160;
    if (S.screen === 'detail') return 90;
    return S.mode === 'live' || S.mode === 'guide' ? 98 : 300;
  }
  document.addEventListener('touchstart', function (e) {
    fingers = e.touches.length;
    var t = e.touches[0]; sx = ax = t.clientX; sy = ay = t.clientY; t0 = Date.now(); moved = false;
    region = isUi(e.target) ? null : regionOf(e.target);
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    var t = e.touches[0], s = window.__fit.s || 1;
    if (Math.abs(t.clientX - sx) + Math.abs(t.clientY - sy) > 12) moved = true;
    if (!region || fingers > 1) return;
    var dx = (t.clientX - ax) / s, dy = (t.clientY - ay) / s, S = window.__app.S, sy_ = stepY();
    if (region === 'content' && S.f !== 'content' && S.items.length) S.f = 'content';
    if (Math.abs(dy) >= Math.abs(dx)) {
      if (dy <= -sy_) { key(40); ay = t.clientY; ax = t.clientX; }
      else if (dy >= sy_) { key(38); ay = t.clientY; ax = t.clientX; }
    } else if (Math.abs(dx) >= 200) {
      key(dx < 0 ? 39 : 37); ax = t.clientX; ay = t.clientY;
    }
    e.preventDefault();
  }, { passive: false });
  document.addEventListener('touchend', function (e) {
    if (isUi(e.target) || e.touches.length || moved || Date.now() - t0 > 500) return;
    if (fingers > 1) return key(27);
    tap(e.target);
  }, { passive: true });
})();
