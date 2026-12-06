// =====================================================
// GR2 - Bildirimler paneli (6. aşama) - sadece öğretmen
// Öğrencilerin Pembe Hoca'ya gönderdiği report'lar burada görünür.
//   reports/{id} { from, target, text, at, read }
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;

  function tsMs(t) { if (t == null) return null; if (typeof t === 'number') return t; return t.toMillis ? t.toMillis() : null; }
  function isPerm(e) { return e && (e.code === 'permission-denied' || /permission/i.test(e.message || '')); }
  function btn(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }

  GR2.panels['reports'] = function (host, ctx) {
    var db = ctx.db, alive = true, unsub = null;
    var items = [], names = {}, loaded = false, err = '', filter = 'all';

    function destroy() { alive = false; if (unsub) { try { unsub(); } catch (e) {} } unsub = null; }

    db.collection('users').where('role', '==', 'student').get().then(function (qs) {
      qs.forEach(function (d) { names[d.id] = d.data().ad || '?'; });
      if (alive) render();
    }).catch(function () {});

    unsub = db.collection('reports').onSnapshot(function (qs) {
      var a = [];
      qs.forEach(function (d) { var x = d.data({ serverTimestamps: 'estimate' }); x.id = d.id; x.ms = tsMs(x.at) || GR2.now(); a.push(x); });
      a.sort(function (p, q) { return q.ms - p.ms; });
      items = a; loaded = true; err = '';
      if (alive) render();
    }, function (e) {
      loaded = true;
      err = isPerm(e) ? 'Erişim reddedildi. Güncel firestore.rules dosyasının Firebase\'de yayınlandığından emin ol.' : 'Hata: ' + ((e && (e.code || e.message)) || '?');
      if (alive) render();
    });

    function nm(uid) { return names[uid] || '(bilinmeyen öğrenci)'; }

    function render() {
      host.innerHTML = '';
      var card = el('div', 'card');
      card.appendChild(el('h2', 'neon-italic y', 'Bildirimler'));
      card.appendChild(el('p', 'desc', 'Öğrencilerin Pembe Hoca\'ya gönderdiği bildirimler. Sadece öğretmenler görebilir.'));
      if (err) card.appendChild(el('p', 'err', err));
      var unread = items.filter(function (r) { return !r.read; }).length;
      var bar = el('div', 'qa-btns');
      [['all', 'Tümü (' + items.length + ')'], ['unread', 'Okunmamış (' + unread + ')']].forEach(function (f) {
        var b = btn('sbtn' + (filter === f[0] ? ' on' : ''), f[1], function () { filter = f[0]; render(); });
        bar.appendChild(b);
      });
      card.appendChild(bar);
      var list = items.filter(function (r) { return filter === 'all' || !r.read; });
      if (!loaded) card.appendChild(el('div', 'empty', 'Yükleniyor…'));
      else if (!list.length && !err) card.appendChild(el('div', 'empty', filter === 'unread' ? 'Okunmamış bildirim yok.' : 'Henüz bildirim yok.'));
      list.forEach(function (r) {
        var c = el('div', 'rep' + (r.read ? '' : ' new'));
        var h = el('div', 'rep-head');
        h.appendChild(el('span', 'bdg ' + (r.read ? 'st-closed' : 'st-closing'), r.read ? 'Okundu' : 'Yeni'));
        h.appendChild(el('span', 'mut', GR2.fmtKktc(r.ms)));
        c.appendChild(h);
        var who = el('div', 'rep-who');
        who.appendChild(el('span', 'qa-who-t', 'Gönderen'));
        who.appendChild(GR2.avatar(r.from, nm(r.from), 's24')); who.appendChild(el('b', '', nm(r.from)));
        c.appendChild(who);
        var ab = el('div', 'rep-who');
        ab.appendChild(el('span', 'qa-who-t', 'Hakkında'));
        ab.appendChild(GR2.avatar(r.target, nm(r.target), 's24')); ab.appendChild(el('b', '', nm(r.target)));
        c.appendChild(ab);
        c.appendChild(el('div', 'rep-text', r.text));
        var act = el('div', 'arow-act');
        if (!r.read) {
          var mb = btn('sbtn pri', 'Okundu yap', function () {
            mb.disabled = true;
            db.collection('reports').doc(r.id).update({ read: true }).catch(function (e) { mb.disabled = false; ctx.toast('Hata: ' + (isPerm(e) ? 'erişim reddedildi' : ((e && e.code) || '?'))); });
          });
          act.appendChild(mb);
        }
        act.appendChild(btn('sbtn dan', 'Sil', function () {
          GR2.confirm({ title: 'Bildirim silinsin mi?', text: 'Bu bildirim kalıcı olarak silinecek.', ok: 'Sil', cancel: 'Vazgeç', danger: true }).then(function (y) {
            if (y) db.collection('reports').doc(r.id).delete().catch(function (e) { ctx.toast('Silinemedi: ' + ((e && e.code) || '?')); });
          });
        }));
        c.appendChild(act);
        card.appendChild(c);
      });
      host.appendChild(card);
    }

    render();
    return { destroy: destroy };
  };
})();
