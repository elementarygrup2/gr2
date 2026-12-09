// =====================================================
// GR2 - Raporlama paneli (öğretmen)   panel: reports
// Öğrencilerin gönderdiği raporlar (kişi ya da gönderi hakkında). Durum ver, cevap yaz, gönderiyi sil, sil.
//   reports/{id} { from, target, text, at, read, kind, ref, status, reply, replyAt, replyBy }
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
      card.appendChild(el('h2', 'neon-italic y', 'Raporlama'));
      card.appendChild(el('p', 'desc', 'Öğrencilerin gönderdiği raporlar. Sadece öğretmenler görebilir. Durum verip cevap yazabilirsin; öğrenci cevabı Raporlama sayfasında ve 🔔 kutusunda görür.'));
      if (err) card.appendChild(el('p', 'err', err));
      var unread = items.filter(function (r) { return !r.read; }).length;
      var open = items.filter(function (r) { return r.status !== 'cozuldu' && r.status !== 'gecersiz'; }).length;
      var bar = el('div', 'qa-btns');
      [['all', 'Tümü (' + items.length + ')'], ['unread', 'Okunmamış (' + unread + ')'], ['open', 'Açık (' + open + ')']].forEach(function (f) {
        var b = btn('sbtn' + (filter === f[0] ? ' on' : ''), f[1], function () { filter = f[0]; render(); });
        bar.appendChild(b);
      });
      card.appendChild(bar);
      var list = items.filter(function (r) { return filter === 'all' || (filter === 'unread' ? !r.read : (r.status !== 'cozuldu' && r.status !== 'gecersiz')); });
      if (!loaded) card.appendChild(el('div', 'empty', 'Yükleniyor…'));
      else if (!list.length && !err) card.appendChild(el('div', 'empty', filter === 'all' ? 'Henüz rapor yok.' : 'Bu filtrede rapor yok.'));
      list.forEach(function (r) {
        var c = el('div', 'rep' + (r.read ? '' : ' new'));
        var h = el('div', 'rep-head');
        var stt = (GR2.reportStatus || {})[r.status || 'yeni'] || ['Gönderildi', 'st-closing'];
        h.appendChild(el('span', 'bdg ' + stt[1], stt[0]));
        if (r.kind === 'gonderi') h.appendChild(el('span', 'bdg st-closed', '📝 Gönderi'));
        if (!r.read) h.appendChild(el('span', 'bdg st-closing', 'Yeni'));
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
        if (r.reply) { var rr = el('div', 'rep-reply'); rr.appendChild(el('b', '', 'Cevabın: ')); rr.appendChild(document.createTextNode(r.reply)); c.appendChild(rr); }
        var act = el('div', 'arow-act');
        if (!r.read) {
          var mb = btn('sbtn', 'Okundu yap', function () {
            mb.disabled = true;
            db.collection('reports').doc(r.id).update({ read: true }).catch(function (e) { mb.disabled = false; ctx.toast('Hata: ' + (isPerm(e) ? 'erişim reddedildi' : ((e && e.code) || '?'))); });
          });
          act.appendChild(mb);
        }
        act.appendChild(btn('sbtn pri', '✍️ Durum / cevap', function () { respond(r); }));
        if (r.kind === 'gonderi' && r.ref) act.appendChild(btn('sbtn', '🔎 Gönderiyi aç', function () { GR2.pendingPost = r.ref; GR2.goPanel('sohbet'); }));
        if (r.kind === 'gonderi' && r.ref) act.appendChild(btn('sbtn dan', '🗑️ Gönderiyi sil', function () {
          GR2.confirm({ title: 'Gönderi silinsin mi?', text: 'Gönderi herkesten kaldırılır.', ok: 'Sil', cancel: 'Vazgeç', danger: true }).then(function (y) {
            if (y) db.collection('posts').doc(r.ref).update({ deleted: true }).then(function () { ctx.toast('Gönderi kaldırıldı.'); }).catch(function () { ctx.toast('Silinemedi (yanıt raporlarında gönderi silinemeyebilir).'); });
          });
        }));
        act.appendChild(btn('sbtn dan', 'Raporu sil', function () {
          GR2.confirm({ title: 'Rapor silinsin mi?', text: 'Bu rapor kalıcı olarak silinecek.', ok: 'Sil', cancel: 'Vazgeç', danger: true }).then(function (y) {
            if (y) db.collection('reports').doc(r.id).delete().catch(function (e) { ctx.toast('Silinemedi: ' + ((e && e.code) || '?')); });
          });
        }));
        c.appendChild(act);
        card.appendChild(c);
      });
      host.appendChild(card);
    }

    // Durum seç + öğrenciye cevap yaz
    function respond(r) {
      var ov = el('div', 'rep-ov');
      var bx = el('div', 'rep-box');
      bx.appendChild(el('h3', '', 'Rapora cevap'));
      bx.appendChild(el('p', 'mut', nm(r.from) + ' → ' + nm(r.target)));
      var st = r.status || 'yeni', row = el('div', 'qa-btns');
      [['inceleniyor', 'İnceleniyor'], ['cozuldu', 'Çözüldü'], ['gecersiz', 'İşlem yapılmadı']].forEach(function (s) {
        var b = btn('sbtn' + (st === s[0] ? ' on' : ''), s[1], function () { st = s[0]; [].forEach.call(row.children, function (x) { x.classList.remove('on'); }); b.classList.add('on'); });
        row.appendChild(b);
      });
      bx.appendChild(row);
      var ta = document.createElement('textarea'); ta.className = 'ta'; ta.rows = 4; ta.maxLength = 600; ta.placeholder = 'Öğrenciye kısa bir cevap yaz (isteğe bağlı)…'; ta.value = r.reply || '';
      bx.appendChild(ta);
      var er = el('p', 'err'); bx.appendChild(er);
      var acts = el('div', 'arow-act');
      acts.appendChild(btn('sbtn', 'Vazgeç', function () { ov.remove(); }));
      var ok = btn('sbtn pri', 'Kaydet', function () {
        ok.disabled = true;
        var o = { status: st, read: true, replyBy: ctx.user.uid, replyRl: ctx.user.dev ? 'd' : 't' }, txt = ta.value.trim();
        o.reply = txt; if (txt) o.replyAt = firebase.firestore.FieldValue.serverTimestamp();
        db.collection('reports').doc(r.id).update(o).then(function () {
          if (GR2.notifs && (txt || st !== (r.status || 'yeni'))) GR2.notifs.send(db, ctx.user.uid, r.from, 'rapor', r.id, txt || 'Durum: ' + (GR2.reportStatus[st] || [st])[0]);
          ov.remove(); ctx.toast('Kaydedildi.');
        }).catch(function (e) { ok.disabled = false; er.textContent = isPerm(e) ? 'Erişim reddedildi (kurallar yayınlandı mı?).' : 'Kaydedilemedi.'; });
      });
      acts.appendChild(ok); bx.appendChild(acts);
      ov.appendChild(bx); ov.addEventListener('click', function (e) { if (e.target === ov) ov.remove(); });
      document.body.appendChild(ov);
      ta.focus();
    }

    render();
    return { destroy: function () { destroy(); var o = document.querySelector('.rep-ov'); if (o) o.remove(); } };
  };
})();
