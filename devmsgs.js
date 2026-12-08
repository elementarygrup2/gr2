// =====================================================
// GR2 - Mesaj Geçmişi (sadece geliştirici hesapları)   panel: mesaj-gecmisi
// Tüm sohbetleri (öğrenci-öğrenci ve öğretmenle olanlar) isimlerle gösterir.
// Silinmiş mesajların metni de burada görünür; geliştirici mesajı / sohbeti / tüm mesajları gerçekten silebilir.
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;

  function tsMs(t) { if (t == null) return null; if (typeof t === 'number') return t; return t.toMillis ? t.toMillis() : null; }
  function isPerm(e) { return e && (e.code === 'permission-denied' || /permission/i.test(e.message || '')); }
  function btn(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }
  function initial(name) { return (name || '?').replace(/^[^A-Za-zÇĞİÖŞÜçğıöşü0-9]+/, '').charAt(0).toLocaleUpperCase('tr') || '?'; }

  GR2.panels['mesaj-gecmisi'] = function (host, ctx) {
    var db = ctx.db, A = GR2.ana, alive = true, unsub = null;
    var names = {}, msgs = [], convs = [], loaded = false, err = '';
    var view = 'list', openCid = null, q = '', filter = 'all', listBox = null;

    var busy = false;
    function delRefs(refs) {
      var p = Promise.resolve();
      for (var i = 0; i < refs.length; i += 400) (function (ch) {
        p = p.then(function () { var b = db.batch(); ch.forEach(function (r) { b.delete(r); }); return b.commit(); });
      })(refs.slice(i, i + 400));
      return p;
    }
    function run(p, okMsg) {
      if (busy) return Promise.resolve();
      busy = true;
      return p.then(function () { ctx.toast(okMsg); })
        .catch(function (e) { ctx.toast('Silinemedi: ' + (isPerm(e) ? 'erişim reddedildi (kurallar yayınlandı mı?)' : ((e && e.code) || '?'))); })
        .then(function () { busy = false; });
    }
    function delOne(m) {
      GR2.confirm({ title: 'Mesaj silinsin mi?', text: 'Bu mesaj herkesten kalıcı olarak silinecek. Geri alınamaz.', ok: 'Sil', cancel: 'Vazgeç', danger: true }).then(function (y) {
        if (y) run(db.collection('messages').doc(m.id).delete(), 'Mesaj silindi.');
      });
    }
    function delConv(c) {
      GR2.confirm({ title: 'Bu sohbet silinsin mi?', text: c.title + ' arasındaki ' + c.list.length + ' mesaj kalıcı olarak silinecek. Geri alınamaz.', ok: 'Sohbeti sil', cancel: 'Vazgeç', danger: true }).then(function (y) {
        if (!y) return;
        run(delRefs(c.list.map(function (m) { return db.collection('messages').doc(m.id); })), 'Sohbet silindi.').then(function () { if (alive && view === 'thread') drawList(); });
      });
    }
    function delAll() {
      GR2.confirm({ title: 'TÜM mesajlar silinsin mi?', text: 'Sitedeki bütün sohbetler (' + msgs.length + ' mesaj) ve okunmamış bildirimleri kalıcı olarak silinecek. Geri alınamaz.', ok: 'Hepsini sil', cancel: 'Vazgeç', danger: true }).then(function (y) {
        if (!y) return;
        run(Promise.all([db.collection('messages').get(), db.collection('inbox').get(), db.collection('seen').get()]).then(function (r) {
          var refs = []; r.forEach(function (qs) { qs.forEach(function (d) { refs.push(d.ref); }); });
          return delRefs(refs);
        }), 'Tüm mesajlar silindi.');
      });
    }

    function destroy() { alive = false; if (unsub) { try { unsub(); } catch (e) {} } unsub = null; }
    function nm(uid) {
      if (uid === 'teacher') return 'Öğretmen kutusu';
      var u = names[uid]; if (!u) return '(bilinmeyen)';
      return u.role === 'teacher' ? u.ad + ' (öğretmen)' : u.ad;
    }

    db.collection('users').get().then(function (qs) {
      qs.forEach(function (d) { var x = d.data(); names[d.id] = { ad: x.ad || '?', role: x.role }; });
      if (alive) rebuild();
    }).catch(function (e) { err = isPerm(e) ? 'Kullanıcı isimlerine ulaşılamadı.' : 'İsimler yüklenemedi.'; if (alive) draw(); });

    unsub = db.collection('messages').onSnapshot(function (qs) {
      var a = [];
      qs.forEach(function (d) { var x = d.data({ serverTimestamps: 'estimate' }); x.id = d.id; x.ms = tsMs(x.at) || GR2.now(); a.push(x); });
      msgs = a; loaded = true; err = '';
      rebuild();
    }, function (e) {
      loaded = true;
      err = isPerm(e) ? 'Erişim reddedildi. Bu panel sadece geliştirici hesabı içindir ve güncel firestore.rules yayınlanmış olmalıdır.' : 'Hata: ' + ((e && (e.code || e.message)) || '?');
      if (alive) draw();
    });

    function rebuild() {
      var by = {};
      msgs.forEach(function (m) { (by[m.cid] = by[m.cid] || []).push(m); });
      convs = Object.keys(by).map(function (cid) {
        var l = by[cid].sort(function (a, b) { return (a.ms - b.ms) || (a.id < b.id ? -1 : 1); });
        var legacy = cid.indexOf('T_') === 0, title, ppl, teacher;
        if (legacy) { var s = cid.slice(2); ppl = [s]; title = nm(s) + '  ↔  Öğretmen (eski ortak kutu)'; teacher = true; }
        else {
          var ids = {}; l.forEach(function (m) { ids[m.from] = 1; ids[m.to] = 1; });
          ppl = Object.keys(ids); title = ppl.map(nm).join('  ↔  ');
          teacher = ppl.some(function (u) { return names[u] && names[u].role === 'teacher'; });
        }
        return { cid: cid, list: l, teacher: teacher, title: title, ppl: ppl, last: l[l.length - 1] };
      }).sort(function (a, b) { return b.last.ms - a.last.ms; });
      if (alive) draw();
    }

    function draw() { if (view === 'thread') drawThread(); else drawList(); }

    function match(c) {
      if (filter === 'dm' && c.teacher) return false;
      if (filter === 'teacher' && !c.teacher) return false;
      var f = A.fold(q.trim()); if (!f) return true;
      if (A.fold(c.title).indexOf(f) >= 0) return true;
      return c.list.some(function (m) { return A.fold(m.text || '').indexOf(f) >= 0; });
    }

    function drawList() {
      view = 'list';
      host.innerHTML = '';
      var card = el('div', 'card');
      card.appendChild(el('h2', 'neon-italic y', 'Mesaj Geçmişi'));
      card.appendChild(el('p', 'desc', 'Sadece geliştirici hesabında görünür. Tüm sohbetler isimlerle listelenir; silinmiş mesajlar da okunabilir.'));
      if (err) card.appendChild(el('p', 'err', err));
      var inp = document.createElement('input');
      inp.type = 'search'; inp.className = 'chat-search'; inp.placeholder = 'İsim ya da mesaj içinde ara…'; inp.value = q; inp.autocomplete = 'off';
      inp.addEventListener('input', function () { q = inp.value; fill(); });
      card.appendChild(inp);
      var fc = el('div', 'fchips');
      [['all', 'Tümü'], ['dm', 'Öğrenci–öğrenci'], ['teacher', 'Öğretmenle']].forEach(function (f) {
        fc.appendChild(btn('fchip' + (filter === f[0] ? ' on' : ''), f[1], function () { filter = f[0]; drawList(); }));
      });
      card.appendChild(fc);
      var stat = el('p', 'hint', ''); stat.id = 'dmStat'; card.appendChild(stat);
      card.appendChild(btn('sbtn dan', '🗑️ Tüm mesajları sil', delAll));
      listBox = el('div', 'clist'); card.appendChild(listBox);
      host.appendChild(card);
      fill();
      if (!loaded) listBox.appendChild(el('div', 'empty', 'Yükleniyor…'));
    }

    function fill() {
      if (!listBox || view !== 'list') return;
      listBox.innerHTML = '';
      var list = convs.filter(match);
      var st = document.getElementById('dmStat');
      if (st) st.textContent = convs.length + ' sohbet · ' + msgs.length + ' mesaj' + (list.length !== convs.length ? ' · ' + list.length + ' sonuç' : '');
      if (loaded && !list.length && !err) listBox.appendChild(el('div', 'empty', convs.length ? 'Sonuç bulunamadı.' : 'Henüz mesaj yok.'));
      list.forEach(function (c) {
        var r = el('button', 'crow' + (c.teacher ? ' teacher' : '')); r.type = 'button';
        r.appendChild(GR2.avatar(c.ppl[0] || '', c.ppl.length ? nm(c.ppl[0]) : '?', 'av'));
        var mid = el('span', 'cn');
        mid.appendChild(el('div', '', c.title));
        var lt0 = c.last.img ? '📷 Fotoğraf' + (c.last.text ? ' · ' + c.last.text : '') : (c.last.text || ''); var lt = c.last.deleted ? '🚫 ' + lt0 : lt0;
        mid.appendChild(el('div', 'dm-prev', nm(c.last.from).split(' (')[0] + ': ' + lt));
        r.appendChild(mid);
        var side = el('span', 'dm-side');
        side.appendChild(el('div', '', String(c.list.length)));
        side.appendChild(el('div', 'dm-time', GR2.fmtKktc(c.last.ms)));
        r.appendChild(side);
        r.addEventListener('click', function () { openCid = c.cid; drawThread(); });
        listBox.appendChild(r);
      });
    }

    function drawThread() {
      view = 'thread';
      var c = convs.filter(function (x) { return x.cid === openCid; })[0];
      if (!c) { drawList(); return; }
      host.innerHTML = '';
      var card = el('div', 'card');
      var top = el('div', 'card-top');
      top.appendChild(btn('sbtn', '← Geri', drawList));
      var t = el('div', 'card-top-t'); t.appendChild(el('h2', 'neon-italic y', c.title));
      t.appendChild(el('div', 'mut', c.list.length + ' mesaj')); top.appendChild(t);
      top.appendChild(btn('sbtn dan', '🗑️ Sohbeti sil', function () { delConv(c); }));
      card.appendChild(top);
      var box = el('div', 'msgs dm-all');
      var firstFrom = c.list[0].from, lastDay = '';
      c.list.forEach(function (m) {
        var stamp = GR2.fmtKktc(m.ms), day = stamp.slice(0, 10), hm = stamp.slice(11);
        if (day !== lastDay) { box.appendChild(el('div', 'day-sep', day)); lastDay = day; }
        var b = el('div', 'msg ' + (m.from === firstFrom ? 'me' : 'them') + (m.deleted ? ' dm-del' : ''));
        var wr = el('div', 'dm-who'); wr.appendChild(GR2.avatar(m.from, nm(m.from), 's20')); wr.appendChild(document.createTextNode(' ' + nm(m.from))); b.appendChild(wr);
        if (m.img) { var dim = document.createElement('img'); dim.className = 'mimg'; dim.src = m.img; dim.alt = 'Fotoğraf'; dim.addEventListener('click', function () { GR2.photos.zoom(m.img, '', null); }); b.appendChild(dim); }
        if (m.text) b.appendChild(el('div', 'mt', m.text));
        if (m.orig != null && m.orig !== m.text) b.appendChild(el('div', 'dm-orig', 'İlk hali: ' + m.orig));
        var rk = Object.keys(m.reactions || {});
        if (rk.length) b.appendChild(el('div', 'dm-orig', rk.map(function (k) { return nm(k).split(' (')[0] + ' ' + m.reactions[k]; }).join(' · ')));
        var foot = el('div', 'mh');
        if (m.edited) foot.appendChild(el('span', 'medited', 'düzenlendi'));
        if (m.deleted) foot.appendChild(el('span', 'dm-tag', 'gönderen sildi'));
        foot.appendChild(el('span', '', hm));
        foot.appendChild(btn('dm-x', '🗑️', function () { delOne(m); }));
        b.appendChild(foot);
        box.appendChild(b);
      });
      card.appendChild(box);
      host.appendChild(card);
      box.scrollTop = box.scrollHeight;
    }

    drawList();
    return { destroy: destroy };
  };
})();
