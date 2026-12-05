// =====================================================
// GR2 - Sohbet (6. aşama)   panel: sohbet
//   Öğrenci : Pembe Hoca (sohbet isteği / report) + sınıf arkadaşları, birebir mesajlaşma
//   Öğretmen: öğrenci listesi, öğrencilerle yazışma (öğretmen kutusu iki öğretmenin ortak kutusudur)
//
// Firestore:
//   messages/{id}  { cid, from, to, text, at }   hiçbir zaman silinmez / değiştirilmez
//     cid: öğrenci-öğretmen için 'T_{öğrenciUid}', öğrenci-öğrenci için iki uid'nin sıralı birleşimi
//     to : alıcı uid ya da 'teacher'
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
    function S(tr, en) { return isT ? en : tr; }

    function destroy() {
      alive = false;
      stopMsgs();
      if (nUnsub) nUnsub(); nUnsub = null;
    }
    function stopMsgs() { if (msgUnsub) { try { msgUnsub(); } catch (e) {} } msgUnsub = null; }

    N.loadDirectory(db).then(function (a) { dir = a; dirLoaded = true; if (alive && view === 'list') renderList(); })
      .catch(function (e) {
        dirLoaded = true;
        dirErr = isPerm(e) ? S('Sınıf listesine ulaşılamadı. Lütfen öğretmenine haber ver.', 'Permission denied. Make sure the latest firestore.rules is published.') : S('Liste yüklenemedi.', 'Could not load the list.');
        if (alive && view === 'list') renderList();
      });
    nUnsub = N.subscribe(function () {
      if (!alive) return;
      if (view === 'list') fillRows();
      else if (view === 'chat' && cur) touchSeen();
    });

    function contacts() {
      var a = [];
      if (!isT) a.push({ key: 'T', name: 'Pembe Hoca', teacher: true, seenKey: 'T' });
      dir.forEach(function (d) { if (d.uid !== me) a.push({ key: d.uid, name: d.ad, seenKey: d.uid }); });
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
      card.appendChild(el('h2', 'neon-italic y', S('Sohbet', 'Messages')));
      card.appendChild(el('div', 'notice', S('🔒 Mesajlar kayıt altındadır. Lütfen saygılı ol.', '🔒 Messages are stored permanently. Only chats with teachers are visible to teachers.')));
      var inp = document.createElement('input');
      inp.type = 'search'; inp.className = 'chat-search'; inp.placeholder = S('Kişi ara…', 'Search…'); inp.value = search;
      inp.setAttribute('aria-label', S('Kişi ara', 'Search'));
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
      if (!dirLoaded) { listBox.appendChild(el('div', 'empty', S('Yükleniyor…', 'Loading…'))); return; }
      var q = search.trim().toLocaleLowerCase('tr');
      var list = contacts().filter(function (c) { return c.teacher || !q || c.name.toLocaleLowerCase('tr').indexOf(q) >= 0; });
      if (!list.length) { listBox.appendChild(el('div', 'empty', S('Kimse bulunamadı.', 'Nobody found.'))); return; }
      list.forEach(function (c) {
        var r = el('button', 'crow' + (c.teacher ? ' teacher' : '')); r.type = 'button';
        r.appendChild(el('span', 'av', c.teacher ? '👩‍🏫' : initial(c.name)));
        r.appendChild(el('span', 'cn', c.name));
        if (c.teacher) r.appendChild(el('span', 'ctag', S('Öğretmen', 'Teacher')));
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
      var t = el('div', 'card-top-t'); t.appendChild(el('h2', 'neon-italic y', 'Pembe Hoca')); top.appendChild(t);
      card.appendChild(top);
      card.appendChild(el('p', 'desc', 'Ne yapmak istiyorsun?'));
      var bb = el('div', 'bigbtns');
      bb.appendChild(btn('bigbtn', '💬 Sohbet isteği', function () { openChat(c); }));
      bb.appendChild(btn('bigbtn', '🚩 Report', renderReport));
      card.appendChild(bb);
      card.appendChild(el('p', 'hint', 'Report, bir sınıf arkadaşını Pembe Hoca\'ya bildirmek içindir. Sadece Pembe Hoca görür.'));
      host.appendChild(card);
    }

    function renderReport() {
      view = 'report';
      host.innerHTML = '';
      var card = el('div', 'card');
      var top = el('div', 'card-top');
      top.appendChild(btn('sbtn', '← Geri', function () { renderChoice({ key: 'T', name: 'Pembe Hoca', teacher: true }); }));
      var t = el('div', 'card-top-t'); t.appendChild(el('h2', 'neon-italic r', 'Report')); top.appendChild(t);
      card.appendChild(top);
      card.appendChild(el('div', 'notice warn', '🔒 Report mesajların kayıt altındadır. Sadece gerçek bir sorun için kullan.'));

      var f1 = el('div', 'field');
      f1.appendChild(el('label', '', 'Kimi bildiriyorsun?'));
      var sel = document.createElement('select'); sel.id = 'rpSel';
      var o0 = document.createElement('option'); o0.value = ''; o0.textContent = 'Bir öğrenci seç…'; sel.appendChild(o0);
      dir.forEach(function (d) {
        if (d.uid === me) return;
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
      var send = btn('btn', 'Report\'u gönder', function () {
        var target = sel.value, text = ta.value.trim();
        if (!target) return err.textContent = 'Lütfen bir öğrenci seç.';
        if (!text) return err.textContent = 'Lütfen yaşadığın sorunu yaz.';
        GR2.confirm({ title: 'Report gönderilsin mi?', text: 'Report\'un sadece Pembe Hoca\'ya iletilecek ve kayıt altında kalacak.', ok: 'Gönder', cancel: 'Vazgeç' }).then(function (y) {
          if (!y) return;
          send.disabled = true;
          db.collection('reports').add({ from: me, target: target, text: text, at: firebase.firestore.FieldValue.serverTimestamp() })
            .then(function () { ctx.toast('Report\'un Pembe Hoca\'ya iletildi.'); if (alive) renderList(); })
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
      view = 'chat'; cur = c; msgs = [];
      var cid = isT ? 'T_' + c.key : (c.teacher ? 'T_' + me : pairId(me, c.key));
      cur.cid = cid;
      cur.to = isT ? c.key : (c.teacher ? 'teacher' : c.key);
      cur.inboxWho = cur.to;
      cur.field = isT ? 'f_T' : 'f_' + me;
      host.innerHTML = '';
      var card = el('div', 'card chat-card');
      var top = el('div', 'card-top');
      top.appendChild(btn('sbtn', S('← Geri', '← Back'), renderList));
      var t = el('div', 'card-top-t'); t.appendChild(el('h2', 'neon-italic y', c.name)); top.appendChild(t);
      card.appendChild(top);
      var box = el('div', 'msgs'); box.setAttribute('aria-live', 'polite');
      card.appendChild(box);
      var form = el('form', 'composer');
      var ta = document.createElement('textarea');
      ta.rows = 1; ta.maxLength = MAXLEN; ta.placeholder = S('Mesaj yaz…', 'Type a message…');
      ta.setAttribute('aria-label', S('Mesaj', 'Message'));
      var sendB = el('button', 'send', '➤'); sendB.type = 'submit'; sendB.setAttribute('aria-label', S('Gönder', 'Send'));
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
          ctx.toast(isPerm(err) ? S('Mesaj gönderilemedi. Sohbet kilitli olabilir.', 'Could not send (permission denied).') : S('Mesaj gönderilemedi. İnternetini kontrol et.', 'Could not send. Check your connection.'));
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
        a.sort(function (p, q) { return (p.ms - q.ms) || (p.id < q.id ? -1 : 1); });
        var stick = !msgs.length || nearBottom(box);
        msgs = a;
        drawMsgs(box, stick);
        touchSeen();
      }, function (e) {
        box.innerHTML = '';
        box.appendChild(el('div', 'empty', isPerm(e) ? S('Bu sohbete ulaşılamadı.', 'Permission denied. Make sure the latest firestore.rules is published.') : S('Mesajlar yüklenemedi.', 'Could not load messages.')));
      });
      setTimeout(function () { ta.focus(); }, 80);
    }

    function nearBottom(box) { return box.scrollHeight - box.scrollTop - box.clientHeight < 80; }

    function mine(m) { return isT ? m.to !== 'teacher' : m.from === me; }

    function drawMsgs(box, stick) {
      box.innerHTML = '';
      if (!msgs.length) {
        box.appendChild(el('div', 'chat-empty', isT ? 'No messages yet.' : (cur.teacher ? 'Pembe Hoca\'ya ilk mesajını yaz.' : 'Henüz mesaj yok. İlk mesajı sen yaz.')));
      }
      var lastDay = '';
      msgs.forEach(function (m) {
        var stamp = GR2.fmtKktc(m.ms), day = stamp.slice(0, 10), hm = stamp.slice(11);
        if (day !== lastDay) { box.appendChild(el('div', 'day-sep', day)); lastDay = day; }
        var b = el('div', 'msg ' + (mine(m) ? 'me' : 'them'));
        b.appendChild(el('div', 'mt', m.text));
        b.appendChild(el('div', 'mh', hm));
        box.appendChild(b);
      });
      if (stick) box.scrollTop = box.scrollHeight;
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

    renderList();
    return { destroy: destroy };
  };
})();
