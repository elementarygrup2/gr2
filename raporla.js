// =====================================================
// GR2 - Raporlama (öğrenci)   panel: raporla
// Bir sınıf arkadaşını (ya da bir gönderiyi) öğretmenlere bildir. Gönderdiklerinin durumunu ve
// öğretmen cevabını aşağıda görür. Gönderi raporları Sosyal > Gönderiler > ⋮ > Raporla ile de gelir.
//   reports/{id} { from, target, text, at, kind:'kisi'|'gonderi', ref, status, reply, replyAt, read }
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el, N = GR2.notify;
  var MAXLEN = 1000;
  var ST = { yeni: ['Gönderildi', 'st-closing'], inceleniyor: ['İnceleniyor', 'st-open'], cozuldu: ['Çözüldü', 'st-open'], gecersiz: ['İşlem yapılmadı', 'st-closed'] };
  GR2.reportStatus = ST;

  function tsMs(t) { if (t == null) return null; if (typeof t === 'number') return t; return t.toMillis ? t.toMillis() : null; }
  function isPerm(e) { return e && (e.code === 'permission-denied' || /permission/i.test(e.message || '')); }
  function btn(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }

  GR2.panels['raporla'] = function (host, ctx) {
    var db = ctx.db, me = ctx.user.uid, alive = true, unsub = null;
    var dir = [], mine = [], loaded = false, mineErr = '';
    function destroy() { alive = false; if (unsub) { try { unsub(); } catch (e) {} } unsub = null; }

    N.loadDirectory(db).then(function (a) { dir = a; if (alive) render(true); }).catch(function () {});
    unsub = db.collection('reports').where('from', '==', me).onSnapshot(function (qs) {
      var a = [];
      qs.forEach(function (d) { var x = d.data({ serverTimestamps: 'estimate' }); x.id = d.id; x.ms = tsMs(x.at) || GR2.now(); a.push(x); });
      a.sort(function (p, q) { return q.ms - p.ms; });
      mine = a; loaded = true; mineErr = '';
      if (alive) fillMine();
    }, function (e) { loaded = true; mineErr = isPerm(e) ? 'Raporların okunamadı. Güncel kuralların yayınlandığından emin olun.' : ''; if (alive) fillMine(); });

    function nm(uid) { var d = dir.filter(function (x) { return x.uid === uid; })[0]; return d ? d.ad : 'Bir kişi'; }
    var mineBox = null, formEls = null;

    function render(keepForm) {
      var keep = formEls ? { sel: formEls.sel.value, ta: formEls.ta.value } : null;
      host.innerHTML = '';
      var card = el('div', 'card');
      card.appendChild(el('h2', 'neon-italic r', 'Raporlama'));
      card.appendChild(el('div', 'notice warn', 'Raporun sadece öğretmenlere iletilir, sınıf arkadaşın görmez. Lütfen yalnızca gerçek bir sorun için kullan.'));
      var f1 = el('div', 'field');
      f1.appendChild(el('label', '', 'Kimi raporluyorsun?'));
      var sel = document.createElement('select'); sel.id = 'rpSel';
      var o0 = document.createElement('option'); o0.value = ''; o0.textContent = dir.length > 1 ? 'Bir öğrenci seç…' : 'Sınıf listesi hazırlanıyor…'; sel.appendChild(o0);
      dir.forEach(function (d) {
        if (d.uid === me || d.staff) return;
        var o = document.createElement('option'); o.value = d.uid; o.textContent = d.ad; sel.appendChild(o);
      });
      f1.appendChild(sel); card.appendChild(f1);
      var f2 = el('div', 'field');
      f2.appendChild(el('label', '', 'Ne oldu?'));
      var ta = document.createElement('textarea'); ta.className = 'ta'; ta.rows = 5; ta.maxLength = MAXLEN;
      ta.placeholder = 'Yaşadığın sorunu serbestçe yaz…';
      f2.appendChild(ta); card.appendChild(f2);
      if (keep) { sel.value = keep.sel; ta.value = keep.ta; }
      formEls = { sel: sel, ta: ta };
      var err = el('p', 'err'); err.setAttribute('role', 'alert'); card.appendChild(err);
      var send = btn('btn', 'Raporu gönder', function () {
        var target = sel.value, text = ta.value.trim();
        if (!target) { err.textContent = 'Lütfen bir öğrenci seç.'; return; }
        if (!text) { err.textContent = 'Lütfen yaşadığın sorunu yaz.'; return; }
        err.textContent = '';
        GR2.confirm({ title: 'Rapor gönderilsin mi?', text: 'Raporun sadece öğretmenlere iletilecek.', ok: 'Gönder', cancel: 'Vazgeç' }).then(function (y) {
          if (!y) return;
          send.disabled = true;
          db.collection('reports').add({ from: me, target: target, text: text, kind: 'kisi', ref: '', status: 'yeni', at: firebase.firestore.FieldValue.serverTimestamp() })
            .then(function () { ctx.toast('Raporun öğretmenlere iletildi.'); ta.value = ''; sel.value = ''; })
            .catch(function (e) { err.textContent = isPerm(e) ? 'Gönderilemedi. Sohbet/Sosyal bölüm kilitli olabilir.' : 'Gönderilemedi. İnternetini kontrol edip tekrar dene.'; })
            .then(function () { send.disabled = false; });
        });
      });
      card.appendChild(send);
      card.appendChild(el('h3', 'sec-title', 'Gönderdiğim raporlar'));
      mineBox = el('div', 'rep-mine'); card.appendChild(mineBox);
      host.appendChild(card);
      fillMine();
    }

    function fillMine() {
      if (!mineBox || !mineBox.isConnected) return;
      mineBox.innerHTML = '';
      if (mineErr) mineBox.appendChild(el('p', 'err', mineErr));
      if (!loaded) { mineBox.appendChild(el('div', 'empty', 'Yükleniyor…')); return; }
      if (!mine.length && !mineErr) { mineBox.appendChild(el('div', 'empty', 'Henüz rapor göndermedin.')); return; }
      mine.forEach(function (r) {
        var c = el('div', 'rep');
        var h = el('div', 'rep-head');
        var s = ST[r.status || 'yeni'] || ST.yeni;
        h.appendChild(el('span', 'bdg ' + s[1], s[0]));
        h.appendChild(el('span', 'mut', GR2.fmtKktc(r.ms)));
        c.appendChild(h);
        c.appendChild(el('div', 'rep-who', (r.kind === 'gonderi' ? 'Gönderi · ' : '') + 'Hakkında: ' + nm(r.target)));
        c.appendChild(el('div', 'rep-text', r.text));
        if (r.reply) { var rr = el('div', 'rep-reply'); rr.appendChild(el('b', '', (r.replyRl === 'd' ? 'Geliştirici' : 'Öğretmen') + ' cevabı: ')); rr.appendChild(document.createTextNode(r.reply)); c.appendChild(rr); }
        mineBox.appendChild(c);
      });
    }

    render();
    return { destroy: destroy, home: function () { window.scrollTo(0, 0); } };
  };
})();
