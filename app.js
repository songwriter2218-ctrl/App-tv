(function () {
  'use strict';
  var $ = function (i) { return document.getElementById(i); };
  var K = { L: 37, U: 38, R: 39, D: 40, OK: 13, BACK: 461 };
  var TABS = [['live', 'TV Live'], ['guide', 'Guida TV'], ['vod', 'Film'], ['series', 'Serie'], ['out', 'Esci']];
  var COLS = 6, GW = 1500, GSPAN = 10800, GK = GW / GSPAN;
  var S = { screen: 'login', mode: 'live', tab: 0, f: 'tabs', cats: [], catIdx: 0, items: [], idx: 0, r0: 0, msg: '',
    cfg: null, m3u: null, cc: {}, ic: {}, epg: {}, full: {}, gtime: 0, gt0: 0,
    det: null, ds: 0, de: 0, df: 'eps', pl: null, ret: 'home' };
  var v, fields, osdT, rT, loadT, infoT;
  S.all = {}; S.al = {}; S.sres = null; S.mini = false; var qT;
  var SRCH = '<svg viewBox="0 0 24 24" width="26" height="26" style="vertical-align:-4px;margin-right:10px" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6"/></svg>';
  var SECS = { live: 'TV in diretta', guide: 'Guida TV', vod: 'Film', series: 'Serie TV' };

  /* ---------- utils ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function now() { return Math.floor(Date.now() / 1000); }
  function hm(ts) { var d = new Date(ts * 1000); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function b64(s) { try { return decodeURIComponent(escape(atob(s))); } catch (e) { return s || ''; } }
  function img(u) { return u ? "background-image:url('" + String(u).replace(/'/g, '%27') + "')" : ''; }
  function kindOf(m) { return m === 'guide' ? 'live' : m; }
  function show(n) { ['login', 'menu', 'home', 'detail', 'player'].forEach(function (x) { $(x).style.display = x === n ? 'block' : 'none'; }); S.screen = n; vclass(); }
  function getJSON(url, cb) {
    var x = new XMLHttpRequest(); x.open('GET', url, true); x.timeout = 30000;
    x.onload = function () { try { cb(null, JSON.parse(x.responseText)); } catch (e) { cb(e); } };
    x.onerror = x.ontimeout = function () { cb(new Error('Rete/CORS')); }; x.send();
  }
  function getText(url, cb) {
    var x = new XMLHttpRequest(); x.open('GET', url, true); x.timeout = 60000;
    x.onload = function () { cb(null, x.responseText); };
    x.onerror = x.ontimeout = function () { cb(new Error('Rete/CORS')); }; x.send();
  }
  function xt(action, extra, cb) {
    var c = S.cfg;
    getJSON(c.server + '/player_api.php?username=' + encodeURIComponent(c.user) + '&password=' + encodeURIComponent(c.pass) +
      (action ? '&action=' + action : '') + (extra || ''), cb);
  }
  function saveCfg() { try { localStorage.setItem('cfg', JSON.stringify(S.cfg)); } catch (e) {} }
  function later() { clearTimeout(rT); rT = setTimeout(render, 120); }

  /* ---------- M3U ---------- */
  function parseM3U(t) {
    var L = t.split(/\r?\n/), out = [], cur = null, m, i, l;
    for (i = 0; i < L.length; i++) {
      l = L[i].trim();
      if (l.indexOf('#EXTINF') === 0) {
        cur = { name: l.substring(l.lastIndexOf(',') + 1).trim() };
        m = l.match(/group-title="([^"]*)"/); cur.group = m ? m[1] : 'Altro';
        m = l.match(/tvg-logo="([^"]*)"/); cur.logo = m ? m[1] : '';
      } else if (l && l.charAt(0) !== '#' && cur) { cur.url = l; out.push(cur); cur = null; }
    }
    return out;
  }
  function m3uCats() {
    var seen = {}, c = [];
    S.m3u.forEach(function (i) { if (!seen[i.group]) { seen[i.group] = 1; c.push({ id: i.group, name: i.group }); } });
    return c;
  }

  /* ---------- dati ---------- */
  function loadCats() {
    var kind = kindOf(S.mode);
    S.catIdx = (S.mode === 'vod' || S.mode === 'series') ? 1 : 0; S.items = []; S.idx = 0; S.r0 = 0; S.msg = '';
    if (S.cfg.type === 'm3u') {
      if (kind !== 'live' || S.mode === 'guide') { S.cats = []; S.msg = 'Disponibile solo con account Xtream'; return render(); }
      S.cats = m3uCats(); return loadItems();
    }
    if (S.cc[kind]) { S.cats = S.cc[kind]; return loadItems(); }
    S.cats = []; S.msg = 'Caricamento...'; render();
    xt({ live: 'get_live_categories', vod: 'get_vod_categories', series: 'get_series_categories' }[kind], '', function (e, d) {
      if (kindOf(S.mode) !== kind) return;
      if (e || !d || !d.length) { S.msg = 'Nessuna categoria'; return render(); }
      S.cats = d.map(function (c) { return { id: c.category_id, name: c.category_name }; });
      if (kind !== 'live') S.cats.unshift({ id: '__search', name: 'Cerca', search: true });
      S.cc[kind] = S.cats;
      loadItems();
    });
  }
  function loadItems() {
    var kind = kindOf(S.mode), cat = S.cats[S.catIdx]; if (!cat) return;
    if (cat.search) { S.items = S.sres || []; S.idx = 0; S.r0 = 0; S.msg = S.sres ? 'Nessun risultato' : 'Premi OK su Cerca e scrivi il titolo'; return render(); }
    S.idx = 0; S.r0 = 0; S.msg = '';
    if (S.cfg.type === 'm3u') {
      S.items = S.m3u.filter(function (i) { return i.group === cat.id; }); return render();
    }
    var key = kind + ':' + cat.id;
    if (S.ic[key]) { S.items = S.ic[key]; gReset(); return render(); }
    S.items = []; S.msg = 'Caricamento...'; render();
    var act = { live: 'get_live_streams', vod: 'get_vod_streams', series: 'get_series' }[kind];
    xt(act, '&category_id=' + encodeURIComponent(cat.id), function (e, d) {
      if (S.cats[S.catIdx] !== cat) return;
      var a = (!e && d && d.length) ? d : [];
      S.items = S.ic[key] = a.map(function (s) {
        if (kind === 'live') return { name: s.name, id: s.stream_id, logo: s.stream_icon, num: s.num };
        if (kind === 'vod') return { name: s.name, id: s.stream_id, ext: s.container_extension || 'mp4', cover: s.stream_icon };
        return { name: s.name, id: s.series_id, cover: s.cover };
      });
      S.msg = S.items.length ? '' : 'Nessun contenuto'; gReset(); render();
    });
  }
  function gReset() { S.gtime = now(); S.gt0 = Math.floor(S.gtime / 1800) * 1800; }
  function listings(arr) {
    return (arr || []).map(function (p) {
      return { t: b64(p.title), s: +p.start_timestamp, e: +p.stop_timestamp };
    }).sort(function (a, b) { return a.s - b.s; });
  }
  function needEpg(its) {
    if (S.cfg.type !== 'xtream') return;
    its.forEach(function (it) {
      if (S.epg[it.id] !== undefined) return;
      S.epg[it.id] = null;
      xt('get_short_epg', '&stream_id=' + it.id + '&limit=2', function (e, d) {
        S.epg[it.id] = e || !d ? [] : listings(d.epg_listings); later();
      });
    });
  }
  function needFull(its) {
    if (S.cfg.type !== 'xtream') return;
    its.forEach(function (it) {
      if (S.full[it.id] !== undefined) return;
      S.full[it.id] = null;
      xt('get_simple_data_table', '&stream_id=' + it.id, function (e, d) {
        S.full[it.id] = e || !d ? [] : listings(d.epg_listings); later();
      });
    });
  }
  function urlFor(it, kind) {
    if (it.url) return it.url;
    var c = S.cfg, b = c.server + '/';
    if (kind === 'live') return b + 'live/' + c.user + '/' + c.pass + '/' + it.id + '.m3u8';
    if (kind === 'vod') return b + 'movie/' + c.user + '/' + c.pass + '/' + it.id + '.' + it.ext;
    return b + 'series/' + c.user + '/' + c.pass + '/' + it.id + '.' + it.ext;
  }

  /* ---------- render home ---------- */
  function win(len, idx, n, before) { return Math.max(0, Math.min(idx - before, len - n)); }
  function render() {
    if (S.screen !== 'home') return;
    vclass();
    var h = '', i;
    $('sq').style.display = S.f === 'search' ? 'block' : 'none';
    $('chips').style.visibility = S.f === 'search' ? 'hidden' : 'visible';
    $('tabs').innerHTML = '<span class="ttl">' + SECS[S.mode] + '</span>' + ((S.mode === 'live' || S.mode === 'guide') ? '<span class="sw">● GIALLO: ' + (S.mode === 'live' ? 'Guida oraria' : 'Elenco canali') + '</span>' : '');
    h = ''; var c0 = win(S.cats.length, S.catIdx, 6, 2);
    for (i = c0; i < Math.min(S.cats.length, c0 + 6); i++)
      h += '<span class="chip ' + (i === S.catIdx ? (S.f === 'cats' ? 'on' : 'cur') : '') + '">' + (S.cats[i].search ? SRCH : '') + esc(S.cats[i].name) + '</span>';
    $('chips').innerHTML = h;
    var m = S.mode, ct = $('content'), mi = S.mini && m === 'live' && S.pl;
    ct.className = mi ? 'half' : '';
    $('minfo').style.display = mi ? 'block' : 'none';
    if (mi) renderMinfo();
    if (!S.items.length) ct.innerHTML = '<div class="msg">' + esc(S.msg) + '</div>';
    else if (m === 'live') ct.innerHTML = liveHTML();
    else if (m === 'guide') ct.innerHTML = guideHTML();
    else ct.innerHTML = gridHTML();
  }
  function liveHTML() {
    var s = win(S.items.length, S.idx, 8, 3), e = Math.min(S.items.length, s + 8), h = '', i, it, p, t = now(), ep;
    needEpg(S.items.slice(s, e));
    for (i = s; i < e; i++) {
      it = S.items[i]; ep = S.epg[it.id] || []; p = ep.filter(function (x) { return x.e > t; });
      h += '<div class="row ' + (i === S.idx && S.f === 'content' ? 'on' : '') + (isPlaying(it) ? ' playing' : '') + '"><span class="n">' + (it.num || i + 1) +
        '</span><span class="lg" style="' + img(it.logo) + '"></span><span class="nm">' + esc(it.name) + '</span><span class="ep">' +
        (p[0] ? esc(hm(p[0].s) + ' ' + p[0].t) + (p[1] ? '  ›  ' + esc(p[1].t) : '') : '') + '</span></div>';
    }
    return h;
  }
  function cover(ls, t) { var i; for (i = 0; i < ls.length; i++) if (ls[i].s <= t && t < ls[i].e) return i; return -1; }
  function guideHTML() {
    var s = win(S.items.length, S.idx, 7, 3), e = Math.min(S.items.length, s + 7), h = '<div class="gh">', i, j, it, ls, p, l, w, t0 = S.gt0, t1 = t0 + GSPAN, n = now(), sel;
    for (i = 0; i < 6; i++) h += '<span style="left:' + (i * 250) + 'px">' + hm(t0 + i * 1800) + '</span>';
    h += '</div>';
    needFull(S.items.slice(s, e));
    for (i = s; i < e; i++) {
      it = S.items[i]; ls = S.full[it.id] || []; sel = i === S.idx;
      h += '<div class="gr"><div class="gc ' + (sel ? 'cur' : '') + '">' + esc(it.name) + '</div><div class="gt">';
      if (n >= t0 && n < t1) h += '<div class="nowline" style="left:' + Math.round((n - t0) * GK) + 'px"></div>';
      var any = false;
      for (j = 0; j < ls.length; j++) {
        p = ls[j]; if (p.e <= t0 || p.s >= t1) continue; any = true;
        l = Math.round((Math.max(p.s, t0) - t0) * GK); w = Math.round((Math.min(p.e, t1) - Math.max(p.s, t0)) * GK) - 4;
        h += '<div class="gp ' + (sel && S.f === 'content' && p.s <= S.gtime && S.gtime < p.e ? 'on' : '') + '" style="left:' + l + 'px;width:' + w + 'px">' +
          esc(p.t) + '<small>' + hm(p.s) + ' - ' + hm(p.e) + '</small></div>';
      }
      if (!any) h += '<div class="gp ' + (sel && S.f === 'content' ? 'on' : '') + '" style="left:0;width:' + (GW - 4) + 'px">' + (S.full[it.id] === null ? 'Caricamento...' : 'Nessuna informazione') + '</div>';
      h += '</div></div>';
    }
    return h;
  }
  function gridHTML() {
    var r = Math.floor(S.idx / COLS); if (r < S.r0) S.r0 = r; if (r > S.r0 + 1) S.r0 = r - 1;
    var h = '<div class="grid">', i, it, e = Math.min(S.items.length, (S.r0 + 2) * COLS);
    for (i = S.r0 * COLS; i < e; i++) {
      it = S.items[i];
      h += '<div class="tile ' + (i === S.idx && S.f === 'content' ? 'on' : '') + '" style="' + img(it.cover) + '"><b>' + esc(it.name) + '</b></div>';
    }
    return h + '</div>';
  }

  /* ---------- dettaglio serie ---------- */
  function openSeries(it) {
    S.f = 'content'; $('home').style.opacity = .5;
    xt('get_series_info', '&series_id=' + it.id, function (e, d) {
      $('home').style.opacity = 1;
      if (e || !d || !d.episodes) return;
      var seasons = Object.keys(d.episodes).sort(function (a, b) { return a - b; });
      S.det = { it: it, info: d.info || {}, eps: d.episodes, seasons: seasons };
      S.ds = 0; S.de = 0; S.df = 'eps'; show('detail'); renderDetail();
    });
  }
  function curEps() {
    var d = S.det; return (d.eps[d.seasons[S.ds]] || []).map(function (x) {
      return { id: x.id, ext: x.container_extension || 'mp4', name: d.it.name + ' · S' + d.seasons[S.ds] + ' E' + x.episode_num, title: x.title, num: x.episode_num };
    });
  }
  function renderDetail() {
    var d = S.det, eps = curEps(), h, i, s, e;
    h = '<div class="dposter" style="' + img(d.info.cover || d.it.cover) + '"></div><div class="dr"><h2>' + esc(d.it.name) + '</h2><p>' + esc(d.info.plot || '') + '</p><div style="margin-bottom:22px">';
    for (i = 0; i < d.seasons.length && i < 8; i++)
      h += '<span class="chip ' + (i === S.ds ? (S.df === 'seasons' ? 'on' : 'cur') : '') + '">Stagione ' + esc(d.seasons[i]) + '</span>';
    h += '</div>';
    s = win(eps.length, S.de, 6, 2); e = Math.min(eps.length, s + 6);
    for (i = s; i < e; i++)
      h += '<div class="eprow ' + (i === S.de && S.df === 'eps' ? 'on' : '') + '">' + esc(eps[i].num) + '. ' + esc(eps[i].title) + '</div>';
    $('detail').innerHTML = h + '</div>';
  }

  /* ---------- player ---------- */
  function play(list, idx, kind, ret) { S.mini = false; S.pl = { list: list, idx: idx, kind: kind }; S.ret = ret; show('player'); startPlay(); }
  function startPlay() {
    var it = S.pl.list[S.pl.idx]; v.src = urlFor(it, S.pl.kind); v.play(); showInfo(true);
  }
  function osd(t) {
    var o = $('osd'); o.textContent = t; o.style.display = 'block';
    clearTimeout(osdT); osdT = setTimeout(function () { o.style.display = 'none'; }, 3000);
  }
  function stopPlay() {
    v.pause(); v.removeAttribute('src'); v.load(); $('info').style.display = 'none';
    if (S.ret === 'detail') { show('detail'); S.de = S.pl.idx; renderDetail(); }
    else { show('home'); S.idx = S.pl.idx; render(); }
  }

  /* ---------- login ---------- */
  function msg(t) { $('login-msg').textContent = t || ''; }
  function doLogin() {
    var server = $('f-server').value.trim().replace(/\/+$/, ''), user = $('f-user').value.trim(), pass = $('f-pass').value, m3u = $('f-m3u').value.trim();
    msg('Connessione...');
    if (m3u) {
      getText(m3u, function (e, t) {
        if (e) return msg('Errore: ' + e.message);
        var l = parseM3U(t); if (!l.length) return msg('Playlist vuota o non valida');
        S.m3u = l; S.cfg = { type: 'm3u', m3u: m3u }; saveCfg(); enter();
      });
    } else if (server && user) {
      S.cfg = { type: 'xtream', server: server, user: user, pass: pass };
      xtLogin(function (e) { if (e) { S.cfg = null; return msg(e.message); } saveCfg(); enter(); });
    } else msg('Compila server+utente oppure URL M3U');
  }
  function xtLogin(cb) {
    xt('', '', function (e, d) { cb(e || !d || !d.user_info || d.user_info.auth === 0 ? new Error('Credenziali non valide') : null); });
  }
  function enter() { msg(''); show('menu'); S.mf = 0; renderMenu(); }
  function openSection(m) { if (m !== 'live') killMini(); S.mode = m; S.f = 'cats'; S.sres = null; $('sq').value = ''; show('home'); loadCats(); }
  function logout() { killMini(); S.all = {}; S.sres = null; try { localStorage.removeItem('cfg'); } catch (e) {} S.cfg = null; S.cc = {}; S.ic = {}; show('login'); fields[0].focus(); }

  /* ---------- tasti ---------- */
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function gMove(dir) {
    var ls = S.full[S.items[S.idx].id] || [], ci = cover(ls, S.gtime), cs = ci >= 0 ? ls[ci].s : S.gtime, i, p = null;
    if (dir > 0) { for (i = 0; i < ls.length; i++) if (ls[i].s > cs) { p = ls[i]; break; } }
    else { for (i = ls.length - 1; i >= 0; i--) if (ls[i].s < cs) { p = ls[i]; break; } }
    if (!p) return;
    S.gtime = p.s + 1;
    if (S.gtime < S.gt0 || S.gtime >= S.gt0 + GSPAN) S.gt0 = Math.floor(S.gtime / 1800) * 1800;
  }
  document.addEventListener('keydown', function (ev) {
    var k = ev.keyCode, back = k === K.BACK || k === 27 || (k === 8 && document.activeElement.tagName !== 'INPUT'), i;
    if (S.screen === 'login') {
      i = fields.indexOf(document.activeElement);
      if (k === K.D) { fields[Math.min(4, i + 1)].focus(); ev.preventDefault(); }
      else if (k === K.U) { fields[Math.max(0, i - 1)].focus(); ev.preventDefault(); }
      else if (k === K.OK && document.activeElement === $('f-go')) doLogin();
      return;
    }
    if (S.screen === 'menu') {
      if (back) { ev.preventDefault(); exitApp(); }
      else if (k === K.L) S.mf = Math.max(0, S.mf === 3 ? 0 : S.mf - 1);
      else if (k === K.R) S.mf = Math.min(2, S.mf === 3 ? 0 : S.mf + 1);
      else if (k === K.D) S.mf = 3; else if (k === K.U && S.mf === 3) S.mf = 0;
      else if (k === K.OK) { if (S.mf === 3) return logout(); return openSection(['live', 'vod', 'series'][S.mf]); }
      return renderMenu();
    }
    if (S.screen === 'player') {
      var pl = S.pl;
      if (back) { ev.preventDefault(); if (pl.kind === 'live' && S.ret === 'home') toMini(); else stopPlay(); }
      else if (pl.kind === 'live' && (k === K.U || k === K.D)) { pl.idx = clamp(pl.idx + (k === K.U ? -1 : 1), 0, pl.list.length - 1); startPlay(); }
      else if (pl.kind !== 'live' && (k === K.L || k === K.R)) { v.currentTime += k === K.R ? 30 : -30; osd((k === K.R ? '+' : '-') + '30s'); }
      else if (k === K.OK || k === 457) { if (k === K.OK && pl.kind !== 'live' && $('info').style.display === 'block') { v.paused ? v.play() : v.pause(); } showInfo(true); }
      return;
    }
    if (S.screen === 'detail') {
      var eps = curEps();
      if (back) { show('home'); render(); ev.preventDefault(); return; }
      if (S.df === 'seasons') {
        if (k === K.L) S.ds = Math.max(0, S.ds - 1); else if (k === K.R) S.ds = Math.min(S.det.seasons.length - 1, S.ds + 1);
        else if (k === K.D || k === K.OK) S.df = 'eps';
        S.de = 0;
      } else {
        if (k === K.D) S.de = Math.min(eps.length - 1, S.de + 1);
        else if (k === K.U) { if (S.de === 0) S.df = 'seasons'; else S.de--; }
        else if (k === K.OK && eps.length) return play(eps, S.de, 'ep', 'detail');
      }
      return renderDetail();
    }
    /* home */
    if (back) { ev.preventDefault(); if (S.f === 'content' || S.f === 'search') { S.f = 'cats'; $('sq').blur(); render(); } else { killMini(); show('menu'); renderMenu(); } return; }
    var m = S.mode;
    if (k === 405 && (m === 'live' || m === 'guide')) { S.mode = m === 'live' ? 'guide' : 'live'; gReset(); render(); return; }
    if (S.f === 'search') {
      if (k === K.D) { ev.preventDefault(); if (S.items.length) { S.f = 'content'; $('sq').blur(); } }
      else if (k === K.U) ev.preventDefault();
      return render();
    }
    if (S.f === 'cats') {
      if (k === K.L || k === K.R) {
        S.catIdx = clamp(S.catIdx + (k === K.L ? -1 : 1), 0, S.cats.length - 1); render();
        clearTimeout(loadT); loadT = setTimeout(loadItems, 400); return;
      }
      if ((k === K.D || k === K.OK) && S.cats[S.catIdx] && S.cats[S.catIdx].search) return enterSearch();
      if (k === K.D || k === K.OK) { if (S.items.length) S.f = 'content'; }
      return render();
    }
    /* content */
    var n = S.items.length;
    if (m === 'live' || m === 'guide') {
      if (k === K.U) { if (S.idx === 0) S.f = 'cats'; else S.idx--; }
      else if (k === K.D) S.idx = Math.min(n - 1, S.idx + 1);
      else if (m === 'guide' && (k === K.L || k === K.R)) gMove(k === K.R ? 1 : -1);
      else if (k === K.OK) {
        var cit = S.items[S.idx];
        if (S.mini && m === 'live') {
          if (S.pl.list[S.pl.idx].id === cit.id) { S.mini = false; S.ret = 'home'; show('player'); return showInfo(true); }
          return miniPlay(cit, S.idx);
        }
        return play(S.items, S.idx, 'live', 'home');
      }
    } else {
      if (k === K.L) S.idx = Math.max(0, S.idx - 1); else if (k === K.R) S.idx = Math.min(n - 1, S.idx + 1);
      else if (k === K.D) S.idx = Math.min(n - 1, S.idx + COLS);
      else if (k === K.U) { if (S.idx < COLS) S.f = 'cats'; else S.idx -= COLS; }
      else if (k === K.OK) { var it = S.items[S.idx]; return m === 'vod' ? play(S.items, S.idx, 'vod', 'home') : openSeries(it); }
    }
    render();
  });

  /* ---------- menu e info ---------- */
  var ICO = [
    '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/><polygon points="50,34 65,45 59,63 41,63 35,45" fill="#fff"/><path d="M50 34V12M65 45l22-8M59 63l13 18M41 63L28 81M35 45L13 37"/></svg>',
    '<svg viewBox="0 0 100 100"><rect x="12" y="42" width="76" height="44" rx="4"/><path d="M12 42l-2-16 80-6 2 16z"/><path d="M28 24l8 14M48 22l8 14M68 20l8 14"/><polygon points="42,56 42,76 60,66" fill="#fff"/></svg>',
    '<svg viewBox="0 0 100 100"><rect x="26" y="6" width="48" height="30" rx="3"/><path d="M50 36v6M40 42h20"/><rect x="14" y="58" width="72" height="22" rx="8"/><rect x="8" y="52" width="16" height="32" rx="7"/><rect x="76" y="52" width="16" height="32" rx="7"/><path d="M20 84v6M80 84v6"/></svg>'];
  function renderMenu() {
    var n = ['TV in diretta', 'Film', 'Serie TV'], h = '', i;
    for (i = 0; i < 3; i++) h += '<div class="card' + (S.mf === i ? ' on' : '') + '">' + ICO[i] + '<span>' + n[i] + '</span></div>';
    $('menu').innerHTML = '<div class="brand"><img src="logo.png" alt="Sky Q"></div><div class="cards">' + h + '</div><div class="mlogout' + (S.mf === 3 ? ' on' : '') + '">Cambia account</div>';
  }
  function exitApp() {
    try { if (window.AndroidBridge) { AndroidBridge.exit(); return; } } catch (e) {}
    try { if (window.webOSSystem && webOSSystem.platformBack) { webOSSystem.platformBack(); return; } } catch (e) {}
    window.close();
  }
  function mmss(s) { s = Math.floor(s || 0); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return (h ? h + ':' + pad(m) : m) + ':' + pad(s % 60); }
  function fetchEpg(pl, it, done) {
    if (S.cfg.type !== 'xtream') return;
    xt('get_short_epg', '&stream_id=' + it.id + '&limit=2', function (e, r) {
      S.epg[it.id] = e || !r ? [] : listings(r.epg_listings);
      if (S.pl === pl && pl.list[pl.idx] === it) done();
    });
  }
  function infoHTML() {
    var pl = S.pl, it = pl.list[pl.idx], t = now(), h, ep, p, d;
    if (pl.kind === 'live') {
      ep = (S.epg[it.id] || []).filter(function (x) { return x.e > t; }); p = ep[0];
      h = '<div class="ilogo" style="' + img(it.logo) + '"></div><div class="itxt"><div class="inm">' + esc(it.name) + '</div>';
      if (p) {
        h += '<div class="inow">' + hm(p.s) + ' - ' + hm(p.e) + ' &nbsp; ' + esc(p.t) + '</div><div class="bar"><i style="width:' + clamp(Math.round((t - p.s) / (p.e - p.s) * 100), 0, 100) + '%"></i></div>';
        if (ep[1]) h += '<div class="inext">Dopo: ' + hm(ep[1].s) + ' &nbsp; ' + esc(ep[1].t) + '</div>';
      } else h += '<div class="inow">Guida non disponibile</div>';
    } else {
      d = v.duration || 0;
      h = '<div class="ilogo" style="' + img(it.cover) + '"></div><div class="itxt"><div class="inm">' + esc(it.name) + '</div><div class="inow">' + mmss(v.currentTime) + (d ? ' / ' + mmss(d) : '') + (v.paused ? ' &nbsp; ❚❚' : '') + '</div>' +
        (d ? '<div class="bar"><i style="width:' + clamp(Math.round(v.currentTime / d * 100), 0, 100) + '%"></i></div>' : '');
    }
    return h + '</div>';
  }
  function showInfo(refresh) {
    var pl = S.pl; if (!pl) return;
    if (refresh && pl.kind === 'live') fetchEpg(pl, pl.list[pl.idx], function () { if (S.screen === 'player') showInfo(); });
    var el = $('info'); el.innerHTML = infoHTML(); el.style.display = 'block';
    clearTimeout(infoT); infoT = setTimeout(function () { el.style.display = 'none'; }, 6000);
  }
  function renderMinfo(refresh) {
    var pl = S.pl; if (!pl) return;
    if (refresh) fetchEpg(pl, pl.list[pl.idx], function () { if (S.screen === 'home') renderMinfo(); });
    $('minfo').innerHTML = infoHTML();
  }

  /* ---------- anteprima canale ---------- */
  function vclass() {
    if (!v) return;
    v.className = S.screen === 'player' ? 'full' : (S.mini && S.screen === 'home' ? (S.mode === 'live' ? 'mini' : 'vhide') : 'off');
  }
  function isPlaying(it) { return S.mini && S.pl && S.pl.list[S.pl.idx] && S.pl.list[S.pl.idx].id === it.id; }
  function toMini() {
    clearTimeout(infoT); $('info').style.display = 'none';
    S.mini = true; S.idx = S.pl.idx; S.f = 'content'; show('home'); render(); renderMinfo(true);
  }
  function miniPlay(it, idx) {
    S.pl = { list: S.items, idx: idx, kind: 'live' };
    v.src = urlFor(it, 'live'); v.play(); render(); renderMinfo(true);
  }
  function killMini() {
    if (S.mini) { v.pause(); v.removeAttribute('src'); v.load(); }
    S.mini = false; vclass(); $('minfo').style.display = 'none';
  }

  /* ---------- ricerca ---------- */
  function enterSearch() { S.f = 'search'; render(); $('sq').focus(); }
  function ensureAll(kind, cb) {
    if (S.all[kind]) return cb();
    if (S.al[kind]) { S.al[kind].push(cb); return; }
    S.al[kind] = [cb]; S.items = []; S.msg = 'Caricamento archivio... la prima volta può richiedere qualche secondo'; render();
    xt(kind === 'vod' ? 'get_vod_streams' : 'get_series', '', function (e, d) {
      var q = S.al[kind]; S.al[kind] = null;
      if (e || !d) { S.msg = 'Errore di caricamento'; return render(); }
      S.all[kind] = d.map(function (x) {
        var it = kind === 'vod' ? { name: x.name, id: x.stream_id, ext: x.container_extension || 'mp4', cover: x.stream_icon } : { name: x.name, id: x.series_id, cover: x.cover };
        it.lc = String(it.name || '').toLowerCase(); return it;
      });
      q.forEach(function (f) { f(); });
    });
  }
  function showRes(m) { var c = S.cats[S.catIdx]; if (c && c.search) { S.items = S.sres || []; S.idx = 0; S.r0 = 0; S.msg = m; render(); } }
  function doSearch() {
    var q = $('sq').value.trim().toLowerCase(), kind = S.mode;
    if (kind !== 'vod' && kind !== 'series') return;
    if (q.length < 2) { S.sres = []; return showRes('Scrivi almeno 2 lettere'); }
    ensureAll(kind, function () {
      if ($('sq').value.trim().toLowerCase() !== q || S.mode !== kind) return;
      var w = q.split(/\s+/), out = [], a = S.all[kind], i, j, ok;
      for (i = 0; i < a.length && out.length < 150; i++) {
        ok = true; for (j = 0; j < w.length; j++) if (a[i].lc.indexOf(w[j]) < 0) { ok = false; break; }
        if (ok) out.push(a[i]);
      }
      S.sres = out; showRes('Nessun risultato');
    });
  }

  /* ---------- init ---------- */
  function tick() { $('clock').textContent = hm(now()); }
  window.__app = { S: S, COLS: COLS, win: win, render: render, loadItems: loadItems, renderDetail: renderDetail, curEps: curEps };
  window.onload = function () {
    v = window.makeNativeVideo ? window.makeNativeVideo($('video')) : $('video');
    v.addEventListener('error', function () { osd('Errore di riproduzione'); });
    v.addEventListener('ended', function () {
      if (S.pl && S.pl.kind === 'ep' && S.pl.idx < S.pl.list.length - 1) { S.pl.idx++; startPlay(); }
    });
    fields = [$('f-server'), $('f-user'), $('f-pass'), $('f-m3u'), $('f-go')];
    $('f-go').addEventListener('click', doLogin);
    $('sq').addEventListener('input', function () { clearTimeout(qT); qT = setTimeout(doSearch, 700); });
    tick(); setInterval(tick, 30000);
    var c; try { c = JSON.parse(localStorage.getItem('cfg')); } catch (e) {}
    if (c) {
      S.cfg = c;
      if (c.type === 'm3u') getText(c.m3u, function (e, t) { if (e) return fields[0].focus(); S.m3u = parseM3U(t); enter(); });
      else xtLogin(function (e) { if (e) { S.cfg = null; fields[0].focus(); } else enter(); });
    } else fields[0].focus();
  };
})();
