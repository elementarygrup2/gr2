// =====================================================
// GR2 - Mesaj kutusu (sadece öğrenci)  : sağ üstteki ✉ düğmesi
// Gelen ve gönderilen mesajları listeler; dokununca o sohbet açılır.
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;
  var M = GR2.mailbox = { stops: [], to: [], from: [], tab: 'in', ctx: null, dir: {} };

  function tsMs(t) { if (t == null) return null; if (typeof t === 'number') return t; return t.toMillis ? t.toMillis() : null; }
  function $(id) { return document.getElementById(id); }
  function pack(qs) {
    var a = [];
    qs.forEach(function (d) { var x = d.data({ serverTimestamps: 'estimate' }); x.id = d.id; x.ms = tsMs(x.at) || GR2.now(); a.push(x); });
    return a;
  }
  // sohbet anahtarı: 'T' (Pembe Hoca) ya da diğer öğrencinin uid'si
  function keyOf(m, me) {
    if (m.cid && m.cid.indexOf('T_') === 0) return 'T';
    return m.from === me ? m.to : m.from;
  }
  function nameOf(key) { return key === 'T' ? 'Pembe Hoca' : (M.dir[key] || 'Sınıf arkadaşın'); }

  M.start = function (ctx) {
    M.stop();
    M.ctx = ctx;
    var db = ctx.db, me = ctx.user.uid, btn = $('mailBtn'), panel = $('mailPanel');
    if (!btn || ctx.isT) return;
    btn.hidden = false;
    btn.onclick = function (e) { e.stopPropagation(); panel.hidden = !panel.hidden; if (!panel.hidden) render(); };
    panel.onclick = function (e) { e.stopPropagation(); };
    M.docClick = function (e) { if (!panel.hidden && !panel.contains(e.target) && e.target !== btn) panel.hidden = true; };
    document.addEventListener('click', M.docClick);
    GR2.notify.loadDirectory(db).then(function (a) { a.forEach(function (d) { M.dir[d.uid] = d.ad; }); render(); }).catch(function () {});
    M.stops.push(db.collection('messages').where('to', '==', me).onSnapshot(function (qs) { M.to = pack(qs); render(); }, function () {}));
    M.stops.push(db.collection('messages').where('from', '==', me).onSnapshot(function (qs) { M.from = pack(qs); render(); }, function () {}));
    M.stops.push(GR2.notify.subscribe(render));
  };

  M.stop = function () {
    M.stops.forEach(function (f) { try { f(); } catch (e) {} });
    M.stops = []; M.to = []; M.from = []; M.ctx = null;
    if (M.docClick) { document.removeEventListener('click', M.docClick); M.docClick = null; }
    var b = $('mailBtn'), p = $('mailPanel');
    if (b) { b.hidden = true; b.onclick = null; }
    if (p) { p.hidden = true; p.innerHTML = ''; }
  };

  function render() {
    var ctx = M.ctx, panel = $('mailPanel'), btn = $('mailBtn');
    if (!ctx || !panel) return;
    var me = ctx.user.uid, N = GR2.notify;
    // düğme üstündeki nokta
    var dot = btn.querySelector('.udot');
    var any = N.anyUnread();
    if (any && !dot) btn.appendChild(el('span', 'udot', ''));
    if (!any && dot) dot.remove();
    if (panel.hidden) return;

    panel.innerHTML = '';
    var h = el('div', 'mp-head');
    h.appendChild(el('b', '', '✉ Mesaj Kutusu'));
    var x = el('button', 'sbtn', 'Kapat'); x.type = 'button'; x.onclick = function () { panel.hidden = true; };
    h.appendChild(x); panel.appendChild(h);
    var tabs = el('div', 'mp-tabs');
    [['in', 'Gelen'], ['out', 'Gönderilen']].forEach(function (t) {
      var b = el('button', 'fchip' + (M.tab === t[0] ? ' on' : ''), t[1]); b.type = 'button';
      b.onclick = function () { M.tab = t[0]; render(); };
      tabs.appendChild(b);
    });
    panel.appendChild(tabs);
    var list = (M.tab === 'in' ? M.to : M.from).slice().sort(function (a, b) { return b.ms - a.ms; }).slice(0, 60);
    var box = el('div', 'mp-list');
    if (!list.length) box.appendChild(el('div', 'empty', M.tab === 'in' ? 'Henüz gelen mesaj yok.' : 'Henüz mesaj göndermedin.'));
    list.forEach(function (m) {
      var key = keyOf(m, me);
      var it = el('button', 'mp-item'); it.type = 'button';
      var b = el('div', 'mp-b');
      b.appendChild(el('div', 'mp-n', (M.tab === 'in' ? 'Gönderen: ' : 'Alıcı: ') + nameOf(key)));
      b.appendChild(el('div', 'mp-t', m.deleted ? '🚫 Bu mesaj silindi' : m.text));
      b.appendChild(el('div', 'mp-d', GR2.fmtKktc(m.ms)));
      it.appendChild(b);
      if (M.tab === 'in' && m.ms > (N.seen['c_' + key] || 0) && !m.deleted) it.appendChild(el('span', 'udot', ''));
      it.onclick = function () {
        panel.hidden = true;
        GR2.pendingChat = { key: key, name: nameOf(key), teacher: key === 'T', seenKey: key };
        if (GR2.goPanel) GR2.goPanel('sohbet');
      };
      box.appendChild(it);
    });
    panel.appendChild(box);
  }
})();
