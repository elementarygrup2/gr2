// =====================================================
// GR2 - Eleştiri Kutusu
//   panel 'elestiri'        : öğrenci yazar, kendi mesajlarını ve cevapları görür
//   panel 'elestiri-kutusu' : öğretmen okur ve cevaplar (isim yalnızca geliştiriciye görünür)
//   feedback/{id} { from, text, at, read, reply?, replyAt? }
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;
  function tsMs(t) { if (t == null) return null; if (typeof t === 'number') return t; return t.toMillis ? t.toMillis() : null; }
  function isPerm(e) { return e && (e.code === 'permission-denied' || /permission/i.test(e.message || '')); }
  function btn(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }
  var NOTE = 'Anonim mesajlar yalnızca Pembe Hoca tarafından okunabilir. Kimliğin öğretmenlere ve sınıf arkadaşlarına gösterilmez.';

  GR2.panels['elestiri'] = function (host, ctx) {
    var db = ctx.db, me = ctx.user.uid, alive = true, items = [], loaded = false, box = null;
    var unsub = db.collection('feedback').where('from', '==', me).onSnapshot(function (qs) {
      var a = []; qs.forEach(function (d) { var x = d.data({ serverTimestamps: 'estimate' }); x.id = d.id; x.ms = tsMs(x.at) || GR2.now(); a.push(x); });
      a.sort(function (p, q) { return q.ms - p.ms; }); items = a; loaded = true; if (alive) fill();
    }, function () { loaded = true; if (alive) fill(); });
    var card = el('div', 'card');
    card.appendChild(el('h2', 'neon-italic y', 'Eleştiri Kutusu'));
    card.appendChild(el('div', 'notice warn', NOTE));
    var ta = document.createElement('textarea'); ta.className = 'ta'; ta.rows = 5; ta.maxLength = 1000; ta.placeholder = 'Eleştirini, önerini ya da şikayetini yaz…';
    card.appendChild(ta);
    var err = el('p', 'err'); err.setAttribute('role', 'alert'); card.appendChild(err);
    var send = btn('btn', 'Gönder', function () {
      var t = ta.value.trim(); if (!t) { err.textContent = 'Önce bir şeyler yaz.'; return; }
      err.textContent = ''; send.disabled = true;
      db.collection('feedback').add({ from: me, text: t, at: firebase.firestore.FieldValue.serverTimestamp(), read: false })
        .then(function () { ta.value = ''; ctx.toast('Mesajın gönderildi.'); })
        .catch(function (e) { err.textContent = isPerm(e) ? 'Gönderilemedi. Bölüm kilitli olabilir.' : 'Gönderilemedi. İnternetini kontrol et.'; })
        .then(function () { send.disabled = false; });
    });
    card.appendChild(send);
    card.appendChild(el('h3', 'sec-title', 'Gönderdiklerim'));
    box = el('div', 'rep-mine'); card.appendChild(box); host.appendChild(card);
    function fill() {
      box.innerHTML = '';
      if (!loaded) { box.appendChild(el('div', 'empty', 'Yükleniyor…')); return; }
      if (!items.length) { box.appendChild(el('div', 'empty', 'Henüz bir şey göndermedin.')); return; }
      items.forEach(function (x) {
        var c = el('div', 'rep'); c.appendChild(el('div', 'mut', GR2.fmtKktc(x.ms))); c.appendChild(el('div', 'rep-text', x.text));
        if (x.reply) { var rr = el('div', 'rep-reply'); rr.appendChild(el('b', '', (x.replyRl === 'd' ? 'Geliştirici' : 'Pembe Hoca') + ': ')); rr.appendChild(document.createTextNode(x.reply)); c.appendChild(rr); }
        box.appendChild(c);
      });
    }
    fill();
    return { destroy: function () { alive = false; if (unsub) unsub(); }, home: function () { window.scrollTo(0, 0); } };
  };

  GR2.panels['elestiri-kutusu'] = function (host, ctx) {
    var db = ctx.db, alive = true, items = [], loaded = false, names = {}, isDev = !!ctx.user.dev, box = null;
    if (isDev) GR2.notify.loadDirectory(db).then(function (a) { a.forEach(function (d) { names[d.uid] = d.ad; }); if (alive) fill(); }).catch(function () {});
    var unsub = db.collection('feedback').onSnapshot(function (qs) {
      var a = []; qs.forEach(function (d) { var x = d.data({ serverTimestamps: 'estimate' }); x.id = d.id; x.ms = tsMs(x.at) || GR2.now(); a.push(x); });
      a.sort(function (p, q) { return q.ms - p.ms; }); items = a; loaded = true; if (alive) fill();
    }, function () { loaded = true; if (alive) fill(); });
    var card = el('div', 'card');
    card.appendChild(el('h2', 'neon-italic y', 'Eleştiri Kutusu'));
    card.appendChild(el('p', 'desc', 'Öğrencilerin anonim mesajları. Kimlik gösterilmez. Cevap yazarsan yazan kişi 🔔 kutusunda görür.'));
    box = el('div', 'rep-mine'); card.appendChild(box); host.appendChild(card);
    function fill() {
      box.innerHTML = '';
      if (!loaded) { box.appendChild(el('div', 'empty', 'Yükleniyor…')); return; }
      if (!items.length) { box.appendChild(el('div', 'empty', 'Henüz mesaj yok.')); return; }
      items.forEach(function (x) {
        var c = el('div', 'rep'), h = el('div', 'rep-head');
        h.appendChild(el('span', 'bdg ' + (x.read ? 'st-closed' : 'st-closing'), x.read ? 'Okundu' : 'Yeni'));
        h.appendChild(el('span', 'mut', GR2.fmtKktc(x.ms)));
        if (isDev) h.appendChild(el('span', 'bdg st-open', names[x.from] || x.from));
        c.appendChild(h); c.appendChild(el('div', 'rep-text', x.text));
        if (x.reply) { var rr = el('div', 'rep-reply'); rr.appendChild(el('b', '', 'Cevabın: ')); rr.appendChild(document.createTextNode(x.reply)); c.appendChild(rr); }
        var act = el('div', 'arow-act');
        if (!x.read) act.appendChild(btn('sbtn', 'Okundu yap', function () { db.collection('feedback').doc(x.id).update({ read: true }).catch(function () { ctx.toast('Yapılamadı.'); }); }));
        act.appendChild(btn('sbtn pri', '✍️ Cevapla', function () { respond(x); }));
        act.appendChild(btn('sbtn dan', 'Sil', function () {
          GR2.confirm({ title: 'Silinsin mi?', text: 'Bu mesaj kalıcı olarak silinecek.', ok: 'Sil', cancel: 'Vazgeç', danger: true }).then(function (y) { if (y) db.collection('feedback').doc(x.id).delete().catch(function () { ctx.toast('Silinemedi.'); }); });
        }));
        c.appendChild(act); box.appendChild(c);
      });
    }
    function respond(x) {
      var ov = el('div', 'rep-ov'), bx = el('div', 'rep-box');
      bx.appendChild(el('h3', '', 'Cevap yaz'));
      var ta = document.createElement('textarea'); ta.className = 'ta'; ta.rows = 4; ta.maxLength = 600; ta.value = x.reply || ''; bx.appendChild(ta);
      var er = el('p', 'err'); bx.appendChild(er);
      var acts = el('div', 'arow-act'); acts.appendChild(btn('sbtn', 'Vazgeç', function () { ov.remove(); }));
      var ok = btn('sbtn pri', 'Gönder', function () {
        var t = ta.value.trim(); if (!t) { er.textContent = 'Cevap boş olamaz.'; return; }
        ok.disabled = true;
        db.collection('feedback').doc(x.id).update({ reply: t, replyAt: firebase.firestore.FieldValue.serverTimestamp(), read: true, replyRl: ctx.user.dev ? 'd' : 't' }).then(function () {
          if (GR2.notifs) GR2.notifs.send(db, ctx.user.uid, x.from, 'elestiri', x.id, t); ov.remove(); ctx.toast('Cevap gönderildi.');
        }).catch(function () { ok.disabled = false; er.textContent = 'Gönderilemedi.'; });
      });
      acts.appendChild(ok); bx.appendChild(acts); ov.appendChild(bx);
      ov.addEventListener('click', function (e) { if (e.target === ov) ov.remove(); });
      document.body.appendChild(ov); ta.focus();
    }
    fill();
    return { destroy: function () { alive = false; if (unsub) unsub(); var o = document.querySelector('.rep-ov'); if (o) o.remove(); } };
  };
})();
