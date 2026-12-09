// =====================================================
// GR2 - Bildirim kutusu (herkes): sağ üstteki 🔔 düğmesi
// Etiketlenince, gönderine yanıt gelince, sorun cevaplanınca, en iyi cevap seçilince,
// raporuna öğretmen cevap verince buraya düşer.
//   notifs/{id} { to, from, kind, ref, text, at, read }
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;
  var B = GR2.notifs = { stop1: null, ctx: null, items: [], dir: {}, docClick: null };

  function tsMs(t) { if (t == null) return null; if (typeof t === 'number') return t; return t.toMillis ? t.toMillis() : null; }
  function $(id) { return document.getElementById(id); }
  function nameOf(u) { return B.dir[u] ? B.dir[u].ad : (B.ready ? 'Geliştirici' : '…'); }

  var TXT = {
    'etiket': 'seni etiketledi',
    'yanit': 'gönderine yanıt verdi',
    'cevap-geldi': 'sorunu cevapladı',
    'cevap': 'cevabını en iyi cevap seçti',
    'rapor': 'raporuna cevap verdi',
    'elestiri': 'eleştirine cevap verdi'
  };

  // Başkasına bildirim bırak (hata olursa sessizce geç; asıl işlem bozulmasın)
  B.send = function (db, from, to, kind, ref, text) {
    if (!to || to === from) return Promise.resolve();
    return db.collection('notifs').add({
      to: to, from: from, kind: kind, ref: String(ref || ''), text: String(text || '').slice(0, 140),
      at: firebase.firestore.FieldValue.serverTimestamp(), read: false
    }).catch(function (e) { console.warn('Bildirim bırakılamadı', e); });
  };

  B.start = function (ctx) {
    B.stop();
    B.ctx = ctx;
    var db = ctx.db, me = ctx.user.uid, btn = $('bellBtn'), panel = $('bellPanel');
    if (!btn) return;
    btn.hidden = false;
    btn.onclick = function (e) {
      e.stopPropagation();
      var mp = $('mailPanel'); if (mp) mp.hidden = true;
      panel.hidden = !panel.hidden; render();
    };
    panel.onclick = function (e) { e.stopPropagation(); };
    B.docClick = function (e) { if (!panel.hidden && !panel.contains(e.target) && e.target !== btn) panel.hidden = true; };
    document.addEventListener('click', B.docClick);
    GR2.notify.loadDirectory(db).then(function (a) { a.forEach(function (d) { B.dir[d.uid] = d; }); B.ready = true; render(); }).catch(function () {});
    B.stop1 = db.collection('notifs').where('to', '==', me).onSnapshot(function (qs) {
      var a = [], old = [], lim = GR2.now() - 14 * 86400000;
      qs.forEach(function (d) {
        var x = d.data({ serverTimestamps: 'estimate' }); x.id = d.id; x.ms = tsMs(x.at) || GR2.now();
        if (x.read && x.ms < lim) old.push(d.ref); else a.push(x);
      });
      a.sort(function (p, q) { return q.ms - p.ms; });
      B.items = a;
      old.slice(0, 20).forEach(function (r) { r.delete().catch(function () {}); });   // 14 günden eski okunmuşları temizle
      render();
    }, function () {});
  };

  B.stop = function () {
    if (B.stop1) { try { B.stop1(); } catch (e) {} B.stop1 = null; }
    B.items = []; B.ctx = null; B.dir = {}; B.ready = false;
    if (B.docClick) { document.removeEventListener('click', B.docClick); B.docClick = null; }
    var b = $('bellBtn'), p = $('bellPanel');
    if (b) { b.hidden = true; b.onclick = null; var d = b.querySelector('.udot'); if (d) d.remove(); }
    if (p) { p.hidden = true; p.innerHTML = ''; p.onclick = null; }
  };

  function go(n) {
    var ctx = B.ctx; if (!ctx) return;
    if (!n.read) ctx.db.collection('notifs').doc(n.id).update({ read: true }).catch(function () {});
    $('bellPanel').hidden = true;
    if (n.kind === 'elestiri') { GR2.goPanel('elestiri'); return; }
    if (n.kind === 'rapor') { GR2.goPanel(ctx.isT ? 'reports' : 'raporla'); return; }
    if (n.ref) GR2.pendingPost = n.ref;
    GR2.goPanel('sohbet');
  }

  function markAll() {
    var ctx = B.ctx; if (!ctx) return;
    var un = B.items.filter(function (n) { return !n.read; });
    if (!un.length) return;
    var b = ctx.db.batch(); un.slice(0, 400).forEach(function (n) { b.update(ctx.db.collection('notifs').doc(n.id), { read: true }); });
    b.commit().catch(function () { ctx.toast('Yapılamadı.'); });
  }

  function render() {
    var ctx = B.ctx, panel = $('bellPanel'), btn = $('bellBtn');
    if (!ctx || !panel) return;
    var unread = B.items.filter(function (n) { return !n.read; }).length;
    var dot = btn.querySelector('.udot');
    if (unread && !dot) btn.appendChild(el('span', 'udot', ''));
    if (!unread && dot) dot.remove();
    btn.setAttribute('aria-label', unread ? 'Bildirimler, ' + unread + ' yeni' : 'Bildirimler');
    if (panel.hidden) return;
    panel.innerHTML = '';
    var h = el('div', 'mp-head');
    h.appendChild(el('b', '', 'Bildirimler'));
    if (unread) { var m = el('button', 'sbtn', 'Hepsini okundu yap'); m.type = 'button'; m.onclick = markAll; h.appendChild(m); }
    var x = el('button', 'sbtn', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Kapat'); x.onclick = function () { panel.hidden = true; };
    h.appendChild(x); panel.appendChild(h);
    var box = el('div', 'mp-list');
    if (!B.items.length) box.appendChild(el('div', 'empty', 'Henüz bildirimin yok. Biri seni etiketleyince burada görünür.'));
    B.items.slice(0, 40).forEach(function (n) {
      var it = el('button', 'mp-item' + (n.read ? '' : ' unread')); it.type = 'button';
      it.appendChild(GR2.avatar(n.from, nameOf(n.from), 's40'));
      var b = el('div', 'mp-b');
      var l = el('div', 'mp-n'); l.appendChild(el('b', '', nameOf(n.from))); l.appendChild(document.createTextNode(' ' + (TXT[n.kind] || 'bir şey yaptı')));
      b.appendChild(l);
      if (n.text) b.appendChild(el('div', 'mp-t', n.text + ' · ' + GR2.relTime(n.ms)));
      else b.appendChild(el('div', 'mp-t', GR2.relTime(n.ms)));
      it.appendChild(b);
      if (!n.read) it.appendChild(el('span', 'udot', ''));
      it.onclick = function () { go(n); };
      box.appendChild(it);
    });
    panel.appendChild(box);
  }
})();
