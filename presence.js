// =====================================================
// GR2 - Son giriş / aktiflik bilgisi
// presence/{uid} = { t: sunucu zamanı }. Giriş yapınca ve uygulama açıkken 4 dakikada bir güncellenir.
// Liste ekranları GR2.presence.load(db) ile hepsini tek seferde (kısa süre önbellekli) okur.
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2;
  var P = GR2.presence = { map: {}, at: 0, p: null, timer: null, uid: null, db: null, lastW: 0 };

  function write() {
    if (!P.db || !P.uid) return;
    P.lastW = Date.now();
    P.err = '';
    P.db.collection('presence').doc(P.uid).set({ t: firebase.firestore.FieldValue.serverTimestamp() }).then(function () { P.ok = true; }).catch(function (e) { P.err = (e && e.code) || 'hata'; console.warn('Giriş kaydı yazılamadı', e); });
    P.map[P.uid] = Date.now();
  }
  function onVis() { if (!document.hidden && Date.now() - P.lastW > 120000) write(); }

  P.start = function (db, uid, isT) {
    P.stop(); P.db = db; P.uid = uid; P.isT = !!isT;
    write();
    P.timer = setInterval(function () { if (!document.hidden) write(); }, 240000);
    document.addEventListener('visibilitychange', onVis);
  };
  P.stop = function () {
    if (P.timer) clearInterval(P.timer); P.timer = null;
    document.removeEventListener('visibilitychange', onVis);
    P.db = null; P.uid = null; P.isT = false; P.pw = null; P.dpw = null; P.err = ''; P.ok = false; P.map = {}; P.at = 0; P.p = null;
  };

  // Hepsini oku (2 dakika önbellek). Hata olursa boş harita döner, ekran bozulmaz.
  P.load = function (db) {
    var now = Date.now();
    if (P.p && now - P.at < 120000) return P.p;
    P.at = now;
    var pwP = P.isT ? db.collection('users').get().then(function (qs) { var w = {}; qs.forEach(function (d) { w[d.id] = d.data().pwSet === true; }); P.pw = w; }).catch(function () {}) : Promise.resolve();
    var dirP = (GR2.notify && GR2.notify.loadDirectory ? GR2.notify.loadDirectory(db) : Promise.resolve([])).then(function (a) {
      var w = {}; a.forEach(function (d) { if (d.pw === true || d.pw === false) w[d.uid] = d.pw; }); P.dpw = w;
    }).catch(function () {});
    P.p = Promise.all([pwP, dirP]).then(function () { return db.collection('presence').get(); }).then(function (qs) {
      var m = {};
      qs.forEach(function (d) { var t = d.data().t; m[d.id] = t && t.toMillis ? t.toMillis() : 0; });
      if (P.uid) m[P.uid] = Date.now();
      P.map = m; return m;
    }).catch(function () { P.at = 0; P.p = null; return P.map; });
    return P.p;
  };

  // { t: yazı, on: şu an çevrim içi mi, old: 1 haftadan eski/yok }
  P.info = function (uid, staff) {
    var ms = P.map[uid];
    if (!ms) {
      if (staff) return { t: 'Henüz çevrim içi olmadı', on: false, none: true };
      // Şifre durumu: öğretmen users'tan (kesin), öğrenciler rehberden bilir. Bilinmiyorsa "şifre oluşturmadı" DEMEZ.
      var pw = P.pw && uid in P.pw ? P.pw[uid] : (P.dpw && uid in P.dpw ? P.dpw[uid] : undefined);
      if (pw === false) return { t: 'Henüz şifre oluşturmadı', on: false, none: true };
      return { t: 'Son giriş bilinmiyor', on: false, none: true };
    }
    var diff = Math.max(0, Date.now() - ms), mins = Math.floor(diff / 60000);
    if (mins < 6) return { t: 'Aktif', on: true };
    if (mins < 60) return { t: mins + ' dk önce çevrim içi', on: false };
    var hrs = Math.floor(mins / 60);
    if (hrs < 24) return { t: hrs + ' saat önce çevrim içi', on: false };
    var days = Math.floor(hrs / 24);
    if (days < 7) return { t: days + ' gün önce çevrim içi', on: false };
    if (days < 30) return { t: Math.floor(days / 7) + ' hafta önce çevrim içi', on: false, old: true };
    return { t: Math.max(1, Math.floor(days / 30)) + ' ay önce çevrim içi', on: false, old: true };
  };
  P.badge = function (uid, staff) {
    var i = P.info(uid, staff), s = document.createElement('span');
    s.className = 'cseen' + (i.on ? ' on' : '') + (i.old || i.none ? ' old' : '');
    s.textContent = (i.on ? '● ' : '') + i.t;
    return s;
  };
})();
