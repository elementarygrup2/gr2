// =====================================================
// GR2 - Bildirim noktaları + isim rehberi (6. aşama)
//   - Okunmamış mesaj: menüde Sohbet yanında nokta
//   - Öğretmen: okunmamış report: menüde Reports yanında nokta
//   - Öğretmen girişinde isim rehberi (directory) otomatik eşitlenir
//
// Firestore:
//   inbox/{alıcı uid}  Alanlar: f_{gönderici uid} = son mesaj zamanı
//   seen/{kişi uid}    Alanlar: c_{karşı uid} = en son okuma zamanı (ms)
//   directory/{uid}    { ad[, staff] }  isim rehberi (numara içermez); staff = 'Öğretmen' | 'Geliştirici'
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2;
  var N = GR2.notify = { inbox: {}, seen: {}, badges: {}, subs: [], stops: [], reports: [] };

  function tsMs(t) { if (t == null) return null; if (typeof t === 'number') return t; return t.toMillis ? t.toMillis() : null; }

  N.subscribe = function (fn) {
    N.subs.push(fn);
    return function () { N.subs = N.subs.filter(function (x) { return x !== fn; }); };
  };
  function emit() { N.subs.slice().forEach(function (f) { try { f(); } catch (e) { console.warn(e); } }); }

  // Sohbet anahtarı: karşı tarafın uid'si
  N.unread = function (key) {
    var t = tsMs(N.inbox['f_' + key]);
    if (!t) return false;
    return t > (N.seen['c_' + key] || 0);
  };
  N.anyUnread = function () {
    for (var k in N.inbox) {
      if (k.indexOf('f_') === 0 && N.unread(k.slice(2))) return true;
    }
    return false;
  };
  N.markSeen = function (db, who, key, ms) {
    var v = Math.max(ms || 0, GR2.now());
    if ((N.seen['c_' + key] || 0) >= v - 500) return;
    N.seen['c_' + key] = v;
    var o = {}; o['c_' + key] = v;
    db.collection('seen').doc(who).set(o, { merge: true }).catch(function () {});
    refresh();
  };
  function refresh() {
    var b = { sohbet: N.anyUnread() };
    if (N.isT) b.reports = N.reports.some(function (r) { return !r.read; });
    N.badges = b;
    emit();
  }

  N.stop = function () {
    N.stops.forEach(function (f) { try { f(); } catch (e) {} });
    N.stops = []; N.inbox = {}; N.seen = {}; N.badges = {}; N.reports = []; N.dir = null;
    emit();
  };

  N.start = function (ctx) {
    N.stop();
    var db = ctx.db, uid = ctx.user.uid;
    N.isT = !!ctx.isT;
    N.who = uid;
    N.stops.push(db.collection('inbox').doc(N.who).onSnapshot(function (s) {
      N.inbox = s.exists ? (s.data({ serverTimestamps: 'estimate' }) || {}) : {};
      refresh();
    }, function () {}));
    N.stops.push(db.collection('seen').doc(N.who).onSnapshot(function (s) {
      N.seen = s.exists ? (s.data() || {}) : {};
      refresh();
    }, function () {}));
    if (ctx.isT) {
      N.stops.push(db.collection('reports').onSnapshot(function (qs) {
        var a = [];
        qs.forEach(function (d) { var x = d.data({ serverTimestamps: 'estimate' }); x.id = d.id; a.push(x); });
        N.reports = a; refresh();
      }, function () {}));
      N.syncP = syncDirectory(db);
    }
  };

  // Öğretmen girince: users ile directory'yi eşitle.
  // Öğrenciler + öğrencilerin yazabildiği öğretmen hesapları (yedek geliştirici gizli: users belgesinde dev: true).
  function syncDirectory(db) {
    return Promise.all([db.collection('users').get(), db.collection('directory').get()]).then(function (r) {
      var have = {}, want = {}, b = db.batch(), cnt = 0;
      r[1].forEach(function (d) { var x = d.data(); have[d.id] = (x.ad || '') + '|' + (x.staff || '') + '|' + (x.pw === true ? '1' : x.pw === false ? '0' : '?'); });
      r[0].forEach(function (d) {
        var x = d.data(), ad = x.ad || '?';
        if (x.role === 'student') want[d.id] = { ad: ad, pw: x.pwSet === true };
        else if (x.role === 'teacher' && x.dev !== true) want[d.id] = { ad: ad, staff: x.loginName === 'gelistirici' ? 'Geliştirici' : 'Öğretmen' };
      });
      Object.keys(want).forEach(function (id) {
        var w = want[id];
        if (have[id] !== w.ad + '|' + (w.staff || '') + '|' + (w.pw === true ? '1' : w.pw === false ? '0' : '?')) { b.set(db.collection('directory').doc(id), w); cnt++; }
      });
      Object.keys(have).forEach(function (id) { if (!want[id]) { b.delete(db.collection('directory').doc(id)); cnt++; } });
      if (cnt) return b.commit().then(function () { N.dir = null; });
    }).catch(function (e) { console.warn('Rehber eşitlenemedi', e); });
  }

  // Öğrenci/öğretmen: rehberi oku (öğrenci listesi, alfabetik)
  N.loadDirectory = function (db) {
    if (N.dir) return Promise.resolve(N.dir);
    // öğretmen girişinde önce rehber eşitlenir, sonra okunur
    return (N.syncP || Promise.resolve()).then(function () {
      if (N.dir) return N.dir;
      return db.collection('directory').get().then(function (qs) {
        var a = [];
        qs.forEach(function (d) { var x = d.data(); a.push({ uid: d.id, ad: x.ad || '?', staff: x.staff || '', pw: x.pw }); });
        a.sort(function (x, y) { return x.ad.localeCompare(y.ad, 'tr'); });
        N.dir = a; return a;
      });
    });
  };
})();
