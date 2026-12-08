// =====================================================
// GR2 - Sohbet (6. aşama)   panel: sohbet
//   Herkes birebir mesajlaşır. Öğrenci: öğretmen hesapları (Pembe Hoca, Geliştirici) + sınıf arkadaşları.
//   Öğretmen: öğrenciler. Her öğretmen hesabının kutusu ayrıdır (başka hesap göremez).
//
// Firestore:
//   messages/{id}  { cid, from, to, text, at }   hiçbir zaman silinmez / değiştirilmez
//     cid: iki uid'nin sıralı birleşimi
//     to : alıcı uid
//   inbox/{alıcı}  son mesaj zamanları (okunmamış noktası için), notify.js
//   reports/{id}   { from, target, text, at }  sadece öğretmen okur (reports.js)
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el, N = GR2.notify;
  var MAXLEN = 1000;

  function tsMs(t) { if (t == null) return null; if (typeof t === 'number') return t; return t.toMillis ? t.toMillis() : null; }
  function isPerm(e) { return e && (e.code === 'permission-denied' || /permission/i.test(e.message || '')); }
  function btn(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }
  function initial(name) { return (name || '?').replace(/^[^A-Za-zÇĞİÖŞÜçğıöşü0-9]+/, '').charAt(0).toLocaleUpperCase('tr') || '?'; }
  function pairId(a, b) { return a < b ? a + '_' + b : b + '_' + a; }

  GR2.panels['sohbet'] = function (host, ctx) {
    var db = ctx.db, me = ctx.user.uid, isT = ctx.isT;
    var alive = true, view = 'list', dir = [], dirErr = '', dirLoaded = false;
    var search = '', msgUnsub = null, nUnsub = null, cur = null, msgs = [], listBox = null;
    function S(tr) { return tr; }

    function destroy() {
      alive = false;
      stopMsgs(); closeMenu();
      if (nUnsub) nUnsub(); nUnsub = null;
    }
    function stopMsgs() { if (msgUnsub) { try { msgUnsub(); } catch (e) {} } msgUnsub = null; }

    if (GR2.presence) GR2.presence.load(db).then(function () { if (alive && view === 'list') renderList(); });
    N.loadDirectory(db).then(function (a) { dir = a; dirLoaded = true; if (alive && view === 'list') renderList(); })
      .catch(function (e) {
        dirLoaded = true;
        dirErr = isPerm(e) ? 'Sınıf listesine ulaşılamadı. Güncel firestore.rules dosyasının yayınlandığından emin ol ya da geliştiriciye haber ver.' : 'Liste yüklenemedi.';
        if (alive && view === 'list') renderList();
      });
    nUnsub = N.subscribe(function () {
      if (!alive) return;
      if (view === 'list') fillRows();
      else if (view === 'chat' && cur) touchSeen();
    });

    function contacts() {
      var a = [];
      if (!isT) dir.forEach(function (d) { if (d.staff && d.uid !== me) a.push({ key: d.uid, name: d.ad, staff: d.staff, teacher: d.staff === 'Öğretmen', seenKey: d.uid }); });
      dir.forEach(function (d) { if (!d.staff && d.uid !== me) a.push({ key: d.uid, name: d.ad, seenKey: d.uid }); });
      if (isT) {
        a.sort(function (x, y) {
          var ux = N.unread(x.key) ? 0 : 1, uy = N.unread(y.key) ? 0 : 1;
          return (ux - uy) || x.name.localeCompare(y.name, 'tr');
        });
      }
      return a;
    }

    // ---------- Liste ----------
    function renderList() {
      view = 'list'; cur = null; stopMsgs();
      host.innerHTML = '';
      var card = el('div', 'card');
      card.appendChild(el('h2', 'neon-italic y', 'Sohbet'));
      var inp = document.createElement('input');
      inp.type = 'search'; inp.className = 'chat-search'; inp.placeholder = 'Kişi ara…'; inp.value = search;
      inp.setAttribute('aria-label', 'Kişi ara');
      inp.autocomplete = 'off';
      inp.addEventListener('input', function () { search = inp.value; fillRows(); });
      card.appendChild(inp);
      if (dirErr) card.appendChild(el('p', 'err', dirErr));
      listBox = el('div', 'clist');
      card.appendChild(listBox);
      host.appendChild(card);
      fillRows();
    }

    function fillRows() {
      if (!listBox || view !== 'list') return;
      listBox.innerHTML = '';
      if (!dirLoaded) { listBox.appendChild(el('div', 'empty', 'Yükleniyor…')); return; }
      var q = search.trim().toLocaleLowerCase('tr');
      var list = contacts().filter(function (c) { return c.staff || !q || c.name.toLocaleLowerCase('tr').indexOf(q) >= 0; });
      if (!dir.some(function (d) { return !d.staff; })) {
        listBox.appendChild(el('div', 'notice warn', isT ? 'Öğrenci listesi boş. Önce öğrenci hesaplarını aç, sonra öğretmen olarak bir kez giriş yap.' : 'Sınıf listesi henüz hazır değil. Öğretmenin öğrenci hesaplarını açtıktan sonra burada görünecek.'));
      } else if (!list.length) { listBox.appendChild(el('div', 'empty', 'Kimse bulunamadı.')); }
      if (!list.length) return;
      var Pz = GR2.presence, act = [], rest = list;
      if (Pz) {
        act = list.filter(function (c) { return Pz.info(c.key, !!c.staff).on; });
        rest = list.filter(function (c) { return !Pz.info(c.key, !!c.staff).on; });
      }
      // "Aktifler" başlığı yalnızca aktif biri varsa görünür
      var ordered = [];
      if (act.length) { ordered.push({ h: 'Aktifler' }); act.forEach(function (c) { ordered.push({ c: c }); }); if (rest.length) ordered.push({ h: 'Aktif olmayanlar' }); }
      rest.forEach(function (c) { ordered.push({ c: c }); });
      ordered.forEach(function (o) {
        if (o.h) { listBox.appendChild(el('div', 'lgrp', o.h)); return; }
        var c = o.c;
        var r = el('button', 'crow' + (c.staff ? ' teacher' : '')); r.type = 'button';
        r.appendChild(GR2.avatar(c.key, c.name, 'av'));
        var cnb = el('span', 'cnb'); cnb.appendChild(el('span', 'cn', c.name));
        if (GR2.presence) cnb.appendChild(GR2.presence.badge(c.key, !!c.staff));
        r.appendChild(cnb);
        if (c.staff) r.appendChild(el('span', 'ctag', c.staff));
        if (N.unread(c.key)) r.appendChild(el('span', 'udot', ''));
        r.addEventListener('click', function () { c.teacher ? renderChoice(c) : openChat(c); });
        listBox.appendChild(r);
      });
    }

    // ---------- Pembe Hoca: sohbet isteği / report ----------
    function renderChoice(c) {
      view = 'choice';
      host.innerHTML = '';
      var card = el('div', 'card');
      var top = el('div', 'card-top');
      top.appendChild(btn('sbtn', '← Geri', renderList));
      var t = el('div', 'card-top-t'); t.appendChild(el('h2', 'neon-italic y', c.name)); top.appendChild(t);
      card.appendChild(top);
      card.appendChild(el('p', 'desc', 'Ne yapmak istiyorsun?'));
      var bb = el('div', 'bigbtns');
      bb.appendChild(btn('bigbtn', '💬 Sohbet isteği', function () { openChat(c); }));
      bb.appendChild(btn('bigbtn', '🚩 Bildirim', function () { renderReport(c); }));
      card.appendChild(bb);
      card.appendChild(el('p', 'hint', 'Bildirim, bir sınıf arkadaşını öğretmene bildirmek içindir. Sadece öğretmenler görür.'));
      host.appendChild(card);
    }

    function renderReport(c0) {
      view = 'report';
      host.innerHTML = '';
      var card = el('div', 'card');
      var top = el('div', 'card-top');
      top.appendChild(btn('sbtn', '← Geri', function () { renderChoice(c0); }));
      var t = el('div', 'card-top-t'); t.appendChild(el('h2', 'neon-italic r', 'Bildirim')); top.appendChild(t);
      card.appendChild(top);
      card.appendChild(el('div', 'notice warn', 'Bildirimin sadece Pembe Hoca\'ya iletilir. Lütfen yalnızca gerçek bir sorun için kullan.'));

      var f1 = el('div', 'field');
      f1.appendChild(el('label', '', 'Kimi bildiriyorsun?'));
      var sel = document.createElement('select'); sel.id = 'rpSel';
      var o0 = document.createElement('option'); o0.value = ''; o0.textContent = dir.length > 1 ? 'Bir öğrenci seç…' : 'Sınıf listesi henüz hazır değil'; sel.appendChild(o0);
      dir.forEach(function (d) {
        if (d.uid === me || d.staff) return;
        var o = document.createElement('option'); o.value = d.uid; o.textContent = d.ad; sel.appendChild(o);
      });
      f1.appendChild(sel);
      card.appendChild(f1);

      var f2 = el('div', 'field');
      f2.appendChild(el('label', '', 'Ne oldu?'));
      var ta = document.createElement('textarea'); ta.className = 'ta'; ta.rows = 6; ta.maxLength = MAXLEN;
      ta.placeholder = 'Yaşadığın sorunu serbestçe yaz…';
      f2.appendChild(ta);
      card.appendChild(f2);

      var err = el('p', 'err'); err.setAttribute('role', 'alert'); card.appendChild(err);
      var send = btn('btn', 'Bildirimi gönder', function () {
        var target = sel.value, text = ta.value.trim();
        if (!target) return err.textContent = 'Lütfen bir öğrenci seç.';
        if (!text) return err.textContent = 'Lütfen yaşadığın sorunu yaz.';
        GR2.confirm({ title: 'Bildirim gönderilsin mi?', text: 'Bildirimin sadece Pembe Hoca\'ya iletilecek.', ok: 'Gönder', cancel: 'Vazgeç' }).then(function (y) {
          if (!y) return;
          send.disabled = true;
          db.collection('reports').add({ from: me, target: target, text: text, at: firebase.firestore.FieldValue.serverTimestamp() })
            .then(function () { ctx.toast('Bildirimin Pembe Hoca\'ya iletildi.'); if (alive) renderList(); })
            .catch(function (e) {
              send.disabled = false;
              err.textContent = isPerm(e) ? 'Gönderilemedi. Sohbet şu anda kilitli olabilir.' : 'Gönderilemedi. İnternetini kontrol edip tekrar dene.';
            });
        });
      });
      card.appendChild(send);
      host.appendChild(card);
    }

    // ---------- Sohbet ekranı ----------
    // Sadece yeni (okunmamış) bir şey varsa "okundu" yaz, döngü olmasın
    function touchSeen() {
      if (!cur) return;
      if (N.unread(cur.seenKey) || lastMs() > (N.seen['c_' + cur.seenKey] || 0)) N.markSeen(db, N.who, cur.seenKey, lastMs());
    }
    function lastMs() { var m = msgs[msgs.length - 1]; return m ? m.ms : 0; }

    function openChat(c) {
      view = 'chat'; cur = c; msgs = []; editing = null;
      var cid = pairId(me, c.key);
      cur.cid = cid;
      cur.to = c.key;
      cur.inboxWho = c.key;
      cur.field = 'f_' + me;
      host.innerHTML = '';
      var card = el('div', 'card chat-card');
      var top = el('div', 'card-top');
      top.appendChild(btn('sbtn', '← Geri', renderList));
      var t = el('div', 'card-top-t chat-who'); t.appendChild(GR2.avatar(c.key, c.name, 's48 zoom')); var tn = el('div', 'cw-n'); tn.appendChild(el('h2', 'neon-italic y', c.name)); if (c.staff) tn.appendChild(el('div', 'mut', c.staff)); if (GR2.presence && !c.teacherChoice) tn.appendChild(GR2.presence.badge(c.key, !!c.staff)); t.appendChild(tn); top.appendChild(t);
      card.appendChild(top);
      var box = el('div', 'msgs'); box.setAttribute('aria-live', 'polite');
      card.appendChild(box);
      var form = el('form', 'composer');
      var ta = document.createElement('textarea');
      ta.rows = 1; ta.maxLength = MAXLEN; ta.placeholder = 'Mesaj yaz…';
      ta.setAttribute('aria-label', 'Mesaj');
      var sendB = el('button', 'send', '➤'); sendB.type = 'submit'; sendB.setAttribute('aria-label', 'Gönder');
      var camB = el('button', 'attach', '📷'); camB.type = 'button'; camB.setAttribute('aria-label', 'Kamerayla fotoğraf çek');
      var galB = el('button', 'attach', '🖼️'); galB.type = 'button'; galB.setAttribute('aria-label', 'Galeriden fotoğraf seç');
      var camI = document.createElement('input'); camI.type = 'file'; camI.accept = 'image/*'; camI.setAttribute('capture', 'environment'); camI.hidden = true;
      var galI = document.createElement('input'); galI.type = 'file'; galI.accept = 'image/*'; galI.hidden = true;
      camB.addEventListener('click', function () { camI.click(); });
      galB.addEventListener('click', function () { galI.click(); });
      function pick(inp) {
        var f = inp.files && inp.files[0]; inp.value = '';
        if (!f) return;
        camB.disabled = galB.disabled = true; ctx.toast('Fotoğraf hazırlanıyor…');
        GR2.photos.forChat(f).then(function (data) { return sendImg(data); })
          .then(function () { ctx.toast('Fotoğraf gönderildi.'); })
          .catch(function (err) {
            var m = err && err.message;
            ctx.toast(m === 'type' ? 'Lütfen bir fotoğraf seç.' : m === 'big' ? 'Fotoğraf çok büyük.' : m === 'decode' ? 'Bu fotoğraf açılamadı.' : isPerm(err) ? 'Fotoğraf gönderilemedi. Sohbet kilitli olabilir.' : 'Fotoğraf gönderilemedi. İnternetini kontrol et.');
          })
          .then(function () { camB.disabled = galB.disabled = false; });
      }
      camI.addEventListener('change', function () { pick(camI); });
      galI.addEventListener('change', function () { pick(galI); });
      form.appendChild(camB); form.appendChild(galB); form.appendChild(camI); form.appendChild(galI);
      form.appendChild(ta); form.appendChild(sendB);
      card.appendChild(form);
      host.appendChild(card);
      cur.box = box;

      ta.addEventListener('input', function () { ta.style.height = 'auto'; ta.style.height = Math.min(120, ta.scrollHeight) + 'px'; });
      ta.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.matchMedia('(hover:hover)').matches) { e.preventDefault(); form.requestSubmit(); }
      });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var text = ta.value.trim();
        if (!text) return;
        ta.value = ''; ta.style.height = 'auto';
        send(text).catch(function (err) {
          ta.value = text;
          ctx.toast(isPerm(err) ? 'Mesaj gönderilemedi. Sohbet kilitli olabilir.' : 'Mesaj gönderilemedi. İnternetini kontrol et.');
        });
      });

      stopMsgs();
      msgUnsub = db.collection('messages').where('cid', '==', cid).onSnapshot(function (qs) {
        var a = [];
        qs.forEach(function (d) {
          var x = d.data({ serverTimestamps: 'estimate' });
          x.id = d.id; x.ms = tsMs(x.at) || GR2.now();
          a.push(x);
        });
        a = a.filter(function (x) { return !x.deleted; });
        a.sort(function (p, q) { return (p.ms - q.ms) || (p.id < q.id ? -1 : 1); });
        var stick = !msgs.length || nearBottom(box);
        msgs = a;
        drawMsgs(box, stick);
        touchSeen();
      }, function (e) {
        box.innerHTML = '';
        box.appendChild(el('div', 'empty', isPerm(e) ? 'Bu sohbete ulaşılamadı.' : 'Mesajlar yüklenemedi.'));
      });
      setTimeout(function () { ta.focus(); }, 80);
    }

    function nearBottom(box) { return box.scrollHeight - box.scrollTop - box.clientHeight < 80; }

    function mine(m) { return m.from === me; }

    // ---------- Mesaj menüsü (⋮): tepki bırak / düzenle / sil ----------
    var REACTS = GR2.REACTIONS;
    var editing = null, editDraft = '', menuEl = null, menuClose = null;

    function closeMenu() {
      if (menuEl) { menuEl.remove(); menuEl = null; }
      if (menuClose) { document.removeEventListener('click', menuClose, true); window.removeEventListener('resize', closeMenu); menuClose = null; }
    }
    function react(m, emo) {
      var map = {}, old = m.reactions || {};
      Object.keys(old).forEach(function (k) { map[k] = old[k]; });
      if (map[me] === emo) delete map[me]; else map[me] = emo;
      db.collection('messages').doc(m.id).update({ reactions: map }).catch(function () { ctx.toast('Tepki gönderilemedi. İnternetini kontrol et.'); });
    }
    function openMenu(m, anchor) {
      closeMenu();
      var mn = el('div', 'mmenu');
      var rr = el('div', 'mm-react');
      REACTS.forEach(function (e) {
        var b = btn('mm-emo' + ((m.reactions || {})[me] === e ? ' on' : ''), e, function () { closeMenu(); react(m, e); });
        b.setAttribute('aria-label', 'Tepki: ' + e);
        rr.appendChild(b);
      });
      mn.appendChild(rr);
      if (m.from === me) {
        if (!m.img) mn.appendChild(btn('mm-item', '✏️ Düzenle', function () { closeMenu(); editing = m.id; editDraft = m.text; drawMsgs(cur.box, false); }));
        mn.appendChild(btn('mm-item dan', '🗑️ Sil', function () { closeMenu(); deleteMsg(m); }));
      }
      document.body.appendChild(mn);
      var r = anchor.getBoundingClientRect(), w = mn.offsetWidth, h = mn.offsetHeight;
      var left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left));
      var top = r.bottom + 6; if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
      mn.style.left = left + 'px'; mn.style.top = top + 'px';
      menuEl = mn;
      setTimeout(function () {
        menuClose = function (e) { if (menuEl && !menuEl.contains(e.target)) closeMenu(); };
        document.addEventListener('click', menuClose, true);
        window.addEventListener('resize', closeMenu);
      }, 0);
    }

    function saveEdit(m, text) {
      text = text.trim();
      if (!text || text === m.text) { editing = null; drawMsgs(cur.box, false); return; }
      editing = null; drawMsgs(cur.box, false);
      db.collection('messages').doc(m.id).update({ text: text, edited: true, orig: m.orig != null ? m.orig : m.text })
        .catch(function () { ctx.toast('Mesaj düzenlenemedi. İnternetini kontrol et.'); });
    }

    function drawMsgs(box, stick) {
      closeMenu();
      box.innerHTML = '';
      if (!msgs.length) {
        box.appendChild(el('div', 'chat-empty', 'Henüz mesaj yok. İlk mesajı sen yaz.'));
      }
      var lastDay = '';
      msgs.forEach(function (m) {
        var stamp = GR2.fmtKktc(m.ms), day = stamp.slice(0, 10), hm = stamp.slice(11);
        if (day !== lastDay) { box.appendChild(el('div', 'day-sep', day)); lastDay = day; }
        var side = mine(m) ? 'me' : 'them';
        var row = el('div', 'mrow ' + side);
        var b = el('div', 'msg ' + side + (m.deleted ? ' gone' : ''));
        if (side === 'them') row.appendChild(GR2.avatar(m.from, cur ? cur.name : '?', 's32 zoom'));
        if (!m.deleted && editing !== m.id) {
          var dots = btn('mdots', '⋮', function () { openMenu(m, dots); });
          dots.setAttribute('aria-label', 'Mesaj seçenekleri');
          row.appendChild(dots);
        }
        if (editing === m.id) {
          var ta = document.createElement('textarea');
          ta.className = 'medit'; ta.maxLength = MAXLEN; ta.value = editDraft; ta.rows = 2;
          ta.setAttribute('aria-label', 'Mesajı düzenle');
          ta.addEventListener('input', function () { editDraft = ta.value; });
          b.appendChild(ta);
          var ar = el('div', 'medit-act');
          ar.appendChild(btn('sbtn', 'Vazgeç', function () { editing = null; drawMsgs(box, false); }));
          ar.appendChild(btn('sbtn pri', 'Kaydet', function () { saveEdit(m, ta.value); }));
          b.appendChild(ar);
          setTimeout(function () { ta.focus(); }, 30);
        } else {
          if (m.img) {
            var pim = document.createElement('img'); pim.className = 'mimg'; pim.src = m.img; pim.alt = 'Fotoğraf'; pim.loading = 'lazy';
            pim.addEventListener('click', function () { GR2.photos.zoom(m.img, '', null); });
            b.appendChild(pim);
          }
          if (m.text) b.appendChild(el('div', 'mt', m.text));
          var foot = el('div', 'mh');
          if (m.edited) foot.appendChild(el('span', 'medited', 'düzenlendi'));
          foot.appendChild(el('span', '', hm));
          b.appendChild(foot);
          var rx = m.reactions || {}, cnt = {}, keys = Object.keys(rx);
          keys.forEach(function (k) { cnt[rx[k]] = (cnt[rx[k]] || 0) + 1; });
          if (keys.length) {
            var rl = el('div', 'rchips');
            Object.keys(cnt).forEach(function (e) {
              var c = btn('rchip' + (rx[me] === e ? ' on' : ''), e + (cnt[e] > 1 ? ' ' + cnt[e] : ''), function () { react(m, e); });
              rl.appendChild(c);
            });
            b.appendChild(rl);
          }
        }
        row.appendChild(b);
        box.appendChild(row);
      });
      if (stick) box.scrollTop = box.scrollHeight;
    }

    function deleteMsg(m) {
      GR2.confirm({ title: 'Mesaj silinsin mi?', text: 'Bu mesaj her iki taraf için de silinecek.', ok: 'Sil', cancel: 'Vazgeç', danger: true }).then(function (y) {
        if (!y) return;
        db.collection('messages').doc(m.id).update({ deleted: true }).catch(function () { ctx.toast('Mesaj silinemedi. İnternetini kontrol et.'); });
      });
    }

    function sendImg(data) {
      var batch = db.batch(), ts = firebase.firestore.FieldValue.serverTimestamp();
      batch.set(db.collection('messages').doc(), { cid: cur.cid, from: me, to: cur.to, text: '', img: data, at: ts });
      var o = {}; o[cur.field] = ts;
      batch.set(db.collection('inbox').doc(cur.inboxWho), o, { merge: true });
      setTimeout(function () { if (cur && cur.box) cur.box.scrollTop = cur.box.scrollHeight; }, 50);
      return batch.commit();
    }

    function send(text) {
      var batch = db.batch(), ts = firebase.firestore.FieldValue.serverTimestamp();
      batch.set(db.collection('messages').doc(), { cid: cur.cid, from: me, to: cur.to, text: text, at: ts });
      var o = {}; o[cur.field] = ts;
      batch.set(db.collection('inbox').doc(cur.inboxWho), o, { merge: true });
      var p = batch.commit();
      // kendi mesajımız hemen en alta insin
      setTimeout(function () { if (cur && cur.box) cur.box.scrollTop = cur.box.scrollHeight; }, 50);
      return p;
    }

    var pc = GR2.pendingChat; GR2.pendingChat = null;
    if (pc) openChat({ key: pc.key, name: pc.name, teacher: !!pc.teacher, seenKey: pc.key }); else renderList();
    return { destroy: destroy };
  };
})();
