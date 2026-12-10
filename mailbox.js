// =====================================================
// GR2 - Mesaj kutusu (herkes): sağ üstteki ✉ düğmesi — Instagram tarzı sohbet listesi
// Her kişi için tek satır: avatar, ad, son mesaj, saat, okunmamış noktası.
// Satıra dokununca o sohbet açılır. "Yeni mesaj" sohbet listesini açar.
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;
  var M = GR2.mailbox = { stops: [], to: [], from: [], ctx: null, dir: {}, q: '' };

  function tsMs(t) { if (t == null) return null; if (typeof t === 'number') return t; return t.toMillis ? t.toMillis() : null; }
  function $(id) { return document.getElementById(id); }
  function pack(qs) {
    var a = [];
    qs.forEach(function (d) { var x = d.data({ serverTimestamps: 'estimate' }); x.id = d.id; x.ms = tsMs(x.at) || GR2.now(); a.push(x); });
    return a;
  }
  function nameOf(key) { return M.dir[key] ? M.dir[key].ad : 'Kullanıcı'; }
  function short(ms) {
    var s = GR2.fmtKktc(ms), n = GR2.fmtKktc(GR2.now());
    return s.slice(0, 10) === n.slice(0, 10) ? s.slice(11) : s.slice(0, 5);
  }
  function fold(s) { return GR2.ana ? GR2.ana.fold(s) : String(s).toLocaleLowerCase('tr'); }

  M.start = function (ctx) {
    M.stop();
    M.ctx = ctx;
    var db = ctx.db, me = ctx.user.uid, btn = $('mailBtn'), panel = $('mailPanel');
    if (!btn) return;
    btn.hidden = false;
    btn.onclick = function (e) { e.stopPropagation(); panel.hidden = !panel.hidden; if (!panel.hidden) { M.q = ''; if (GR2.presence) GR2.presence.load(db).then(function () { render(); }); render(true); } };
    panel.onclick = function (e) { e.stopPropagation(); };
    M.docClick = function (e) { if (!panel.hidden && !panel.contains(e.target) && e.target !== btn) panel.hidden = true; };
    document.addEventListener('click', M.docClick);
    if (GR2.presence) GR2.presence.load(db).then(function () { render(); });
    GR2.notify.loadDirectory(db).then(function (a) { a.forEach(function (d) { M.dir[d.uid] = d; }); render(); }).catch(function () {});
    M.stops.push(db.collection('messages').where('to', '==', me).onSnapshot(function (qs) { M.to = pack(qs); render(); }, function () {}));
    M.stops.push(db.collection('messages').where('from', '==', me).onSnapshot(function (qs) { M.from = pack(qs); render(); }, function () {}));
    M.stops.push(GR2.notify.subscribe(function () { render(); }));
  };

  M.stop = function () {
    M.stops.forEach(function (f) { try { f(); } catch (e) {} });
    M.stops = []; M.to = []; M.from = []; M.ctx = null; M.q = '';
    if (M.docClick) { document.removeEventListener('click', M.docClick); M.docClick = null; }
    var b = $('mailBtn'), p = $('mailPanel');
    if (b) { b.hidden = true; b.onclick = null; var d = b.querySelector('.udot'); if (d) d.remove(); }
    if (p) { p.hidden = true; p.innerHTML = ''; p.onclick = null; }
  };

  // sohbetler: karşı kişiye göre grupla, son mesaja göre sırala
  function threads(me) {
    var by = {};
    M.to.concat(M.from).forEach(function (m) {
      if (m.deleted) return;
      var key = m.from === me ? m.to : m.from;
      if (!by[key] || by[key].ms < m.ms) by[key] = m;
    });
    return Object.keys(by).map(function (k) { return { key: k, last: by[k] }; })
      .sort(function (a, b) { return b.last.ms - a.last.ms; });
  }

  function open(key) {
    var d = M.dir[key] || {};
    GR2.pendingChat = { key: key, name: nameOf(key), staff: d.staff || '', teacher: d.staff === 'Öğretmen', seenKey: key };
    $('mailPanel').hidden = true;
    GR2.openChatsTab = true;
    if (GR2.goPanel) GR2.goPanel('sohbet');
  }

  var searchFocus = false;
  function render(focus) {
    var ctx = M.ctx, panel = $('mailPanel'), btn = $('mailBtn');
    if (!ctx || !panel) return;
    var me = ctx.user.uid, N = GR2.notify;
    var dot = btn.querySelector('.udot'), any = N.anyUnread();
    if (any && !dot) btn.appendChild(el('span', 'udot', ''));
    if (!any && dot) dot.remove();
    if (panel.hidden) return;

    var keep = panel.querySelector('.mp-search'), hadFocus = keep && document.activeElement === keep;
    panel.innerHTML = '';
    var h = el('div', 'mp-head');
    h.appendChild(el('b', '', 'Mesajlar'));
    var nw = el('button', 'sbtn', '✏️ Yeni mesaj'); nw.type = 'button';
    nw.onclick = function () { panel.hidden = true; GR2.openChatsTab = true; if (GR2.goPanel) GR2.goPanel('sohbet'); };
    h.appendChild(nw);
    var x = el('button', 'sbtn', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Kapat'); x.onclick = function () { panel.hidden = true; };
    h.appendChild(x); panel.appendChild(h);

    var inp = document.createElement('input');
    inp.type = 'search'; inp.className = 'mp-search'; inp.placeholder = 'Ara'; inp.value = M.q; inp.autocomplete = 'off';
    inp.setAttribute('aria-label', 'Sohbetlerde ara');
    inp.oninput = function () { M.q = inp.value; render(); };
    panel.appendChild(inp);
    if (hadFocus || focus === 'search') setTimeout(function () { inp.focus(); var l = inp.value.length; try { inp.setSelectionRange(l, l); } catch (e) {} }, 0);

    var list = threads(me), f = fold(M.q.trim());
    if (f) list = list.filter(function (t) { return fold(nameOf(t.key)).indexOf(f) >= 0 || fold(t.last.text || '').indexOf(f) >= 0; });
    var box = el('div', 'mp-list');
    if (!list.length) box.appendChild(el('div', 'empty', f ? 'Sonuç bulunamadı.' : 'Henüz mesajın yok. "Yeni mesaj" ile birine yaz.'));
    list.forEach(function (t) {
      var m = t.last, un = N.unread(t.key);
      var it = el('button', 'mp-item' + (un ? ' unread' : '')); it.type = 'button';
      it.appendChild(GR2.avatar(t.key, nameOf(t.key), 's56'));
      var b = el('div', 'mp-b');
      var nr = el('div', 'mp-n', nameOf(t.key));
      var st = M.dir[t.key] && M.dir[t.key].staff;
      if (st) nr.appendChild(el('span', 'ctag', st));
      b.appendChild(nr);
      if (GR2.presence) b.appendChild(GR2.presence.badge(t.key, !!st));
      var prev = (m.from === me ? 'Sen: ' : '') + (m.img ? '📷 Fotoğraf' + (m.text ? ' · ' + m.text : '') : m.text);
      b.appendChild(el('div', 'mp-t', prev + ' · ' + short(m.ms)));
      it.appendChild(b);
      if (un) it.appendChild(el('span', 'udot', ''));
      it.onclick = function () { open(t.key); };
      box.appendChild(it);
    });
    panel.appendChild(box);
  }
})();
