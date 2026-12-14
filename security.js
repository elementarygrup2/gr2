// =====================================================
// GR2 - Güvenlik: tek aktif cihaz kilidi (panel yok, konum yok)
//   sessions/{uid} = { did, dev, at, seen }   şu an hesabı kullanan cihaz
// Kural: aynı anda tek cihaz kullanır. Yeni cihaz girince eski cihaz ÇIKIŞ YAPTIRILMAZ, sadece
// "Bu hesap başka cihazda açık" perdesiyle kilitlenir; "Bu cihazda kullan" ile geri alınabilir.
// Not: bu kontrol tarayıcı tarafındadır (kural dosyası cihazı bilemez); sıradan kullanımı engeller, kararlı bir saldırganı değil.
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


  function serverTs() { return firebase.firestore.FieldValue.serverTimestamp(); }

  function claim() {
    var c = S.ctx; if (!c) return;
    S.claimed = true;
    c.db.collection('sessions').doc(c.user.uid).set({
      did: S.did, dev: S.info.dev, at: serverTs(), seen: serverTs()
    }).catch(function (e) { console.warn('Oturum yazılamadı', e); });
    hideOverlay();
  }

  function beat() {
    var c = S.ctx; if (!c || document.hidden || !S.mine) return;
    c.db.collection('sessions').doc(c.user.uid).update({ seen: serverTs() }).catch(function () {});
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
    c.appendChild(box);
    c.appendChild(btn('btn', 'Bu cihazda kullan', function () { claim(); }));
    c.appendChild(btn('btn ghost', 'Çıkış yap', function () { var b = document.getElementById('logoutBtn'); if (b) b.click(); }));
    c.appendChild(el('p', 'hint', '"Bu cihazda kullan"a basarsan diğer cihaz kilitlenir.'));
    o2.appendChild(c);
  }

  S.start = function (ctx) {
    S.stop();
    S.ctx = ctx; S.did = deviceId(); S.info = describe(); S.claimed = false; S.mine = false;
    var fresh = !!ctx.fresh, first = true, db = ctx.db, uid = ctx.user.uid;
    S.unsub = db.collection('sessions').doc(uid).onSnapshot(function (d) {
      if (!S.ctx) return;
      var x = d.exists ? d.data({ serverTimestamps: 'estimate' }) : null;
      S.cur = x;
      if (x && x.did === S.did) { S.mine = true; hideOverlay(); first = false; return; }
      S.mine = false;
      var stale = !x || !x.did || (GR2.now() - (tsMs(x.seen) || tsMs(x.at) || 0) > STALE_MS);
      if (!x || (first && (fresh || stale))) { first = false; S.mine = true; claim(); return; }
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

})();
