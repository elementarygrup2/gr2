// =====================================================
// GR2 - Güvenlik: tek aktif cihaz + cihaz geçmişi + yaklaşık konum   panel: guvenlik
//   sessions/{uid}          = { did, dev, city, region, country, at, seen }   şu an hesabı kullanan cihaz
//   devLog/{uid}_{did}      = { uid, did, dev, app, city, region, country, at, last }   cihaz geçmişi
// Kural: aynı anda tek cihaz kullanır. Yeni cihaz girince eski cihaz ÇIKIŞ YAPTIRILMAZ, sadece
// "Bu hesap başka cihazda açık" perdesiyle kilitlenir; "Bu cihazda kullan" ile geri alınabilir.
// Not: bu kontrol tarayıcı tarafındadır (kural dosyası cihazı bilemez); sıradan kullanımı engeller, kararlı bir saldırganı değil.
// Konum: giriş yapılan internet bağlantısından tahmin edilen şehir/ülke (ham IP saklanmaz).
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;
  var S = GR2.security = { ctx: null, unsub: null, timer: null, did: '', info: null, claimed: false, cur: null, overlay: null };
  var STALE_MS = 10 * 60 * 1000;   // bu kadar süre sinyal yoksa diğer cihaz "kapanmış" sayılır
  var BEAT_MS = 120000;

  function tsMs(t) { if (t == null) return null; if (typeof t === 'number') return t; return t.toMillis ? t.toMillis() : null; }
  function btn(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }

  // Bu tarayıcıyı tanıyan rastgele kimlik (ana ekran uygulaması ayrı depolama kullanır, ayrı cihaz gibi görünür)
  function deviceId() {
    if (window.GR2_DEVID) return window.GR2_DEVID;
    try {
      var d = localStorage.getItem('gr2_did');
      if (!d) { d = ''; for (var i = 0; i < 4; i++) d += Math.random().toString(36).slice(2, 6); d = d.slice(0, 16); localStorage.setItem('gr2_did', d); }
      return d;
    } catch (e) { return S._mem || (S._mem = 'x' + Math.random().toString(36).slice(2, 12)); }
  }
  function isStandalone() { return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true; }
  function describe() {
    var ua = navigator.userAgent || '', os = 'Bilinmeyen cihaz', br = 'Tarayıcı';
    if (/iPhone/i.test(ua)) os = 'iPhone'; else if (/iPad/i.test(ua)) os = 'iPad';
    else if (/Android/i.test(ua)) os = /Mobile/i.test(ua) ? 'Android telefon' : 'Android tablet';
    else if (/Windows/i.test(ua)) os = 'Windows'; else if (/Mac OS X|Macintosh/i.test(ua)) os = /Mobile/i.test(ua) ? 'iPad' : 'Mac'; else if (/Linux|CrOS/i.test(ua)) os = 'Linux';
    if (/EdgiOS|Edg\//i.test(ua)) br = 'Edge'; else if (/OPR\/|OPiOS/i.test(ua)) br = 'Opera'; else if (/FxiOS|Firefox/i.test(ua)) br = 'Firefox';
    else if (/CriOS|Chrome/i.test(ua)) br = 'Chrome'; else if (/Safari/i.test(ua)) br = 'Safari';
    var app = isStandalone();
    return { dev: os + ' · ' + (app ? 'Uygulama' : br), app: app, mobile: /iPhone|iPad|Android/i.test(os) };
  }
  S.describe = describe;

  // Yaklaşık yer (şehir/ülke). Başarısız olursa boş döner; hiçbir şeyi bozmaz.
  function geo() {
    if (window.GR2_GEO) return Promise.resolve(window.GR2_GEO);
    try { var c = sessionStorage.getItem('gr2_geo'); if (c) return Promise.resolve(JSON.parse(c)); } catch (e) {}
    return new Promise(function (res) {
      var done = false, to = setTimeout(function () { if (!done) { done = true; res({}); } }, 4500);
      try {
        fetch('https://ipwho.is/?fields=success,city,region,country').then(function (r) { return r.json(); }).then(function (j) {
          if (done) return; done = true; clearTimeout(to);
          var g = j && j.success !== false ? { city: String(j.city || '').slice(0, 60), region: String(j.region || '').slice(0, 60), country: String(j.country || '').slice(0, 60) } : {};
          try { sessionStorage.setItem('gr2_geo', JSON.stringify(g)); } catch (e) {}
          res(g);
        }).catch(function () { if (!done) { done = true; clearTimeout(to); res({}); } });
      } catch (e) { if (!done) { done = true; clearTimeout(to); res({}); } }
    });
  }
  function place(x) {
    var a = [x.city, x.region && x.region !== x.city ? x.region : '', x.country].filter(Boolean);
    return a.length ? a.join(', ') : 'Konum bilinmiyor';
  }
  S.place = place;

  function serverTs() { return firebase.firestore.FieldValue.serverTimestamp(); }

  function writeLog(first) {
    var c = S.ctx; if (!c || !S.info) return Promise.resolve();
    var ref = c.db.collection('devLog').doc(c.user.uid + '_' + S.did);
    var base = { dev: S.info.dev, app: S.info.app, city: S.geo.city || '', region: S.geo.region || '', country: S.geo.country || '', last: serverTs() };
    // Önce güncelle; kayıt yoksa (güncelleme reddedilir/bulunamaz) yeni oluştur. Var mı diye okumaya gerek yok.
    return ref.update(base).catch(function () {
      var full = Object.assign({ uid: c.user.uid, did: S.did, at: serverTs() }, base);
      return ref.set(full);
    }).catch(function (e) { console.warn('Cihaz kaydı yazılamadı', e); });
  }

  function claim() {
    var c = S.ctx; if (!c) return;
    S.claimed = true;
    c.db.collection('sessions').doc(c.user.uid).set({
      did: S.did, dev: S.info.dev, city: S.geo.city || '', region: S.geo.region || '', country: S.geo.country || '', at: serverTs(), seen: serverTs()
    }).catch(function (e) { console.warn('Oturum yazılamadı', e); });
    hideOverlay();
  }

  function beat() {
    var c = S.ctx; if (!c || document.hidden || !S.mine) return;
    c.db.collection('sessions').doc(c.user.uid).update({ seen: serverTs() }).catch(function () {});
    c.db.collection('devLog').doc(c.user.uid + '_' + S.did).update({ last: serverTs() }).catch(function () {});
  }

  function hideOverlay() { if (S.overlay) { S.overlay.remove(); S.overlay = null; } document.documentElement.classList.remove('sec-locked'); }
  function showOverlay(d) {
    if (!S.overlay) {
      var o = el('div', 'sec-ov'); o.setAttribute('role', 'alertdialog');
      document.body.appendChild(o); S.overlay = o;
      document.documentElement.classList.add('sec-locked');
    }
    var o2 = S.overlay; o2.innerHTML = '';
    var c = el('div', 'sec-ov-card');
    c.appendChild(el('div', 'sec-ov-ico', '🔒'));
    c.appendChild(el('h2', 'neon-italic y', 'Hesap başka cihazda açık'));
    c.appendChild(el('p', 'sec-ov-p', 'Bu hesap şu an başka bir cihazda kullanılıyor. Güvenlik için aynı anda tek cihazda kullanılabilir. Bu cihazdan çıkış yapılmadı.'));
    var box = el('div', 'sec-ov-dev');
    box.appendChild(el('b', '', (d && d.dev) || 'Başka cihaz'));
    box.appendChild(el('span', 'mut', '📍 ' + place(d || {})));
    c.appendChild(box);
    c.appendChild(btn('btn', 'Bu cihazda kullan', function () { claim(); }));
    c.appendChild(btn('btn ghost', 'Çıkış yap', function () { var b = document.getElementById('logoutBtn'); if (b) b.click(); }));
    c.appendChild(el('p', 'hint', '"Bu cihazda kullan"a basarsan diğer cihaz kilitlenir.'));
    o2.appendChild(c);
  }

  S.start = function (ctx) {
    S.stop();
    S.ctx = ctx; S.did = deviceId(); S.info = describe(); S.geo = {}; S.claimed = false; S.mine = false;
    var fresh = !!ctx.fresh, first = true, db = ctx.db, uid = ctx.user.uid;
    geo().then(function (g) { S.geo = g || {}; if (!S.ctx) return; writeLog(); if (S.mine) claim(); });
    S.unsub = db.collection('sessions').doc(uid).onSnapshot(function (d) {
      if (!S.ctx) return;
      var x = d.exists ? d.data({ serverTimestamps: 'estimate' }) : null;
      S.cur = x;
      if (x && x.did === S.did) { S.mine = true; hideOverlay(); first = false; return; }
      S.mine = false;
      var stale = !x || !x.did || (GR2.now() - (tsMs(x.seen) || tsMs(x.at) || 0) > STALE_MS);
      if (first && (fresh || stale)) { first = false; S.mine = true; claim(); return; }
      first = false;
      if (S.claimed && !x) return;
      showOverlay(x);
    }, function (e) { console.warn('Oturum dinlenemedi', e); });
    S.timer = setInterval(beat, BEAT_MS);
    document.addEventListener('visibilitychange', S.onVis);
  };
  // Çıkışta: bu cihaz aktifse oturum kaydını bırak (başka cihaz beklemeden girebilsin)
  S.release = function () {
    var c = S.ctx; if (!c || !S.mine) return null;
    return c.db.collection('sessions').doc(c.user.uid).delete().catch(function () {});
  };
  S.onVis = function () { if (!document.hidden) beat(); };
  S.stop = function () {
    if (S.unsub) { try { S.unsub(); } catch (e) {} S.unsub = null; }
    if (S.timer) clearInterval(S.timer); S.timer = null;
    document.removeEventListener('visibilitychange', S.onVis);
    hideOverlay(); S.ctx = null; S.cur = null; S.mine = false;
  };

  // ---------- Panel ----------
  GR2.panels['guvenlik'] = function (host, ctx) {
    var db = ctx.db, me = ctx.user.uid, dev = !!ctx.user.dev, alive = true, own = [], cur = null, all = null, users = {}, q = '';
    var offs = [];
    function ago(ms) { return ms ? GR2.relTime(ms) : '—'; }
    function rowOf(r, curDid, mineDid) {
      var row = el('div', 'sec-row' + (r.did === curDid ? ' active' : ''));
      row.appendChild(el('span', 'sec-ico', r.app ? '📲' : (/iPhone|iPad|Android/i.test(r.dev || '') ? '📱' : '💻')));
      var b = el('div', 'sec-b');
      var t = el('div', 'sec-t'); t.appendChild(el('b', '', r.dev || 'Cihaz'));
      if (r.did === mineDid) t.appendChild(el('span', 'ctag', 'Bu cihaz'));
      if (r.did === curDid) t.appendChild(el('span', 'ctag live', 'Şu an aktif'));
      b.appendChild(t);
      b.appendChild(el('div', 'mut sec-m', '📍 ' + place(r)));
      b.appendChild(el('div', 'mut sec-m', 'İlk giriş: ' + (r.atMs ? GR2.fmtKktc(r.atMs) : '—') + ' · Son: ' + ago(r.lastMs)));
      row.appendChild(b); return row;
    }
    function pack(d) { var x = d.data({ serverTimestamps: 'estimate' }); x.id = d.id; x.atMs = tsMs(x.at); x.lastMs = tsMs(x.last); return x; }

    function render() {
      if (!alive) return; host.innerHTML = '';
      var c = el('div', 'card');
      c.appendChild(el('h2', 'neon-italic y', 'Güvenlik'));
      c.appendChild(el('p', 'desc', 'Hesabın aynı anda tek cihazda kullanılabilir. Yeni bir cihazdan giriş yapılırsa eski cihaz çıkış yapmaz, sadece kilitlenir.'));
      var sec1 = el('div', 'sec-box'); sec1.appendChild(el('h3', 'sec-title', '🟢 Şu an kullanılan cihaz'));
      if (cur && cur.did) sec1.appendChild(rowOf({ did: cur.did, dev: cur.dev, city: cur.city, region: cur.region, country: cur.country, atMs: tsMs(cur.at), lastMs: tsMs(cur.seen) }, cur.did, S.did));
      else sec1.appendChild(el('div', 'empty', 'Henüz kayıt yok.'));
      c.appendChild(sec1);
      var sec2 = el('div', 'sec-box'); sec2.appendChild(el('h3', 'sec-title', '🕘 Giriş yapılan cihazlar'));
      if (!own.length) sec2.appendChild(el('div', 'empty', 'Henüz kayıt yok.'));
      own.forEach(function (r) { sec2.appendChild(rowOf(r, cur && cur.did, S.did)); });
      c.appendChild(sec2);
      c.appendChild(el('p', 'hint', 'Konum, internet bağlantından tahmin edilen yaklaşık şehirdir; tam adres değildir. Bu bilgiler hesabının güvenliği için kaydedilir ve geliştirici tarafından görülebilir.'));
      var bad = el('p', 'hint', 'Tanımadığın bir cihaz görürsen şifreni değiştir (Hesabım).'); c.appendChild(bad);
      host.appendChild(c);
      if (dev) renderDev();
    }

    function renderDev() {
      var c = el('div', 'card');
      c.appendChild(el('h2', 'neon-italic y', 'Tüm hesaplar'));
      c.appendChild(el('p', 'desc', 'Sadece geliştirici görür. Şu an açık olanlar ve geçmiş cihazlar.'));
      if (!all) { c.appendChild(el('div', 'empty', 'Yükleniyor…')); host.appendChild(c); return; }
      var nameOf = function (u) { return users[u] ? users[u].ad : 'Bilinmeyen'; };
      var now = GR2.now(), act = all.sess.filter(function (s) { return (now - (tsMs(s.seen) || 0)) < 5 * 60000; })
        .sort(function (a, b) { return (tsMs(b.seen) || 0) - (tsMs(a.seen) || 0); });
      c.appendChild(el('h3', 'sec-title', '🟢 Şu an açık hesaplar (' + act.length + ')'));
      if (!act.length) c.appendChild(el('div', 'empty', 'Şu an açık hesap yok.'));
      act.forEach(function (s) {
        var row = rowOf({ did: s.did, dev: s.dev, city: s.city, region: s.region, country: s.country, atMs: tsMs(s.at), lastMs: tsMs(s.seen) }, s.did, null);
        row.querySelector('.sec-t').insertBefore(el('span', 'sec-who', nameOf(s.id) + ' · '), row.querySelector('.sec-t').firstChild);
        c.appendChild(row);
      });
      c.appendChild(el('h3', 'sec-title', '🗂 Hesap geçmişi'));
      var inp = document.createElement('input'); inp.type = 'search'; inp.className = 'mp-search'; inp.placeholder = 'Hesap ara'; inp.value = q; inp.autocomplete = 'off';
      c.appendChild(inp);
      var list = el('div', 'sec-groups'); c.appendChild(list);
      function draw() {
        list.innerHTML = '';
        var f = GR2.ana ? GR2.ana.fold(q.trim()) : q.trim().toLowerCase();
        var groups = {};
        all.logs.forEach(function (r) { (groups[r.uid] = groups[r.uid] || []).push(r); });
        var ids = Object.keys(groups).filter(function (u) { return !f || (GR2.ana ? GR2.ana.fold(nameOf(u)) : nameOf(u).toLowerCase()).indexOf(f) >= 0; })
          .sort(function (a, b) { return (groups[b][0].lastMs || 0) - (groups[a][0].lastMs || 0); });
        if (!ids.length) list.appendChild(el('div', 'empty', 'Kayıt bulunamadı.'));
        ids.forEach(function (u) {
          var g = groups[u].sort(function (a, b) { return (b.lastMs || 0) - (a.lastMs || 0); });
          var d = document.createElement('details'); d.className = 'sec-g';
          var s = document.createElement('summary');
          s.appendChild(el('b', '', nameOf(u))); s.appendChild(el('span', 'mut', ' · ' + g.length + ' cihaz · son: ' + ago(g[0].lastMs) + ' · 📍 ' + place(g[0])));
          d.appendChild(s);
          var curS = all.sess.filter(function (x) { return x.id === u; })[0];
          g.forEach(function (r) { d.appendChild(rowOf(r, curS && curS.did, null)); });
          list.appendChild(d);
        });
      }
      inp.oninput = function () { q = inp.value; draw(); };
      draw(); host.appendChild(c);
    }

    // kendi kayıtlarım
    offs.push(db.collection('devLog').where('uid', '==', me).onSnapshot(function (qs) {
      own = []; qs.forEach(function (d) { own.push(pack(d)); });
      own.sort(function (a, b) { return (b.lastMs || 0) - (a.lastMs || 0); }); render();
    }, function () { render(); }));
    offs.push(db.collection('sessions').doc(me).onSnapshot(function (d) { cur = d.exists ? d.data({ serverTimestamps: 'estimate' }) : null; render(); }, function () {}));
    if (dev) {
      Promise.all([db.collection('users').get(), db.collection('sessions').get(), db.collection('devLog').get()]).then(function (r) {
        r[0].forEach(function (d) { users[d.id] = d.data(); });
        var sess = []; r[1].forEach(function (d) { var x = d.data({ serverTimestamps: 'estimate' }); x.id = d.id; sess.push(x); });
        var logs = []; r[2].forEach(function (d) { logs.push(pack(d)); });
        all = { sess: sess, logs: logs }; if (alive) render();
      }).catch(function () { all = { sess: [], logs: [] }; if (alive) render(); });
    }
    render();
    return { destroy: function () { alive = false; offs.forEach(function (f) { try { f(); } catch (e) {} }); } };
  };
})();
