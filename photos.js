// =====================================================
// GR2 - Profil fotoğrafları
//   photos/{uid} { p: 'data:image/jpeg;base64,...' (küçük kare), ad, at }
//   GR2.avatar(uid, ad, sınıf) : her yerde kullanılan yuvarlak avatar (fotoğraf yoksa baş harf).
//   Fotoğraf eklenince / kaldırılınca sayfadaki tüm avatarlar anında güncellenir.
//   uid = 'T' ise "Pembe Hoca" hesabının fotoğrafı kullanılır (öğrenciler öğretmeni böyle görür).
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;
  var P = GR2.photos = { map: {}, unsub: null, started: false };
  var TEACHER_NAME = 'Pembe Hoca';
  var MAX_THUMB = 40000;   // küçük resim (listeler): ~256 px
  var MAX_HD = 850000;     // yüksek kalite (büyütme): en fazla 1080 px

  function initial(name) { return (name || '?').replace(/^[^A-Za-zÇĞİÖŞÜçğıöşü0-9]+/, '').charAt(0).toLocaleUpperCase('tr') || '?'; }

  P.get = function (uid) {
    if (uid === 'T') {
      for (var k in P.map) if (P.map[k].ad === TEACHER_NAME) return P.map[k].p;
      return null;
    }
    return P.map[uid] ? P.map[uid].p : null;
  };

  function fill(node) {
    var uid = node.getAttribute('data-av'), nm = node.getAttribute('data-nm') || '?', src = P.get(uid);
    var cur = node.getAttribute('data-src') || '';
    if ((src || '') === cur && node.firstChild) return;
    node.setAttribute('data-src', src || '');
    node.textContent = '';
    if (src) {
      var im = document.createElement('img');
      im.src = src; im.alt = ''; im.draggable = false;
      node.appendChild(im);
      node.classList.add('has-img');
    } else {
      node.textContent = initial(nm);
      node.classList.remove('has-img');
    }
  }
  P.subs = [];
  P.subscribe = function (fn) { P.subs.push(fn); return function () { P.subs = P.subs.filter(function (x) { return x !== fn; }); }; };
  P.refresh = function () {
    var a = document.querySelectorAll('[data-av]');
    for (var i = 0; i < a.length; i++) fill(a[i]);
    P.subs.slice().forEach(function (f) { try { f(); } catch (e) {} });
  };

  // Büyük gösterim (fotoğrafa dokununca)
  P.zoom = function (src, name, uid) {
    var ov = el('div', 'pzoom');
    var im = document.createElement('img'); im.src = src; im.alt = '';
    ov.appendChild(im);
    if (uid && uid !== 'T') P.getHD(uid).then(function (hd) { if (hd && ov.parentNode) im.src = hd; });
    if (name) ov.appendChild(el('div', 'pz-n', name));
    function close() { ov.remove(); document.removeEventListener('keydown', key); }
    function key(e) { if (e.key === 'Escape') close(); }
    ov.addEventListener('click', close);
    document.addEventListener('keydown', key);
    document.body.appendChild(ov);
  };

  GR2.avatar = function (uid, name, cls) {
    var n = el('span', 'pav' + (cls ? ' ' + cls : ''));
    n.setAttribute('data-av', uid || '');
    n.setAttribute('data-nm', name || '?');
    n.setAttribute('aria-hidden', 'true');
    fill(n);
    if (cls && /\bzoom\b/.test(cls)) {
      n.addEventListener('click', function (e) { var src = P.get(uid); if (src) { e.stopPropagation(); P.zoom(src, name, uid); } });
    }
    return n;
  };

  P.start = function (db) {
    P.stop();
    P.db = db;
    P.started = true;
    P.unsub = db.collection('photos').onSnapshot(function (qs) {
      var m = {};
      qs.forEach(function (d) { var x = d.data(); if (x && typeof x.p === 'string') m[d.id] = { p: x.p, ad: x.ad || '' }; });
      P.map = m; P.refresh();
    }, function () {});
  };
  P.stop = function () {
    if (P.unsub) { try { P.unsub(); } catch (e) {} }
    P.unsub = null; P.map = {}; P.started = false; P.hdCache = {}; P.db = null; P.refresh();
  };

  P.save = function (db, uid, ad, set) {
    var ts = firebase.firestore.FieldValue.serverTimestamp(), b = db.batch();
    b.set(db.collection('photosHD').doc(uid), { p: set.hd, at: ts });
    b.set(db.collection('photos').doc(uid), { p: set.thumb, ad: ad, at: ts });
    delete P.hdCache[uid];
    return b.commit();
  };
  P.remove = function (db, uid) {
    var b = db.batch();
    b.delete(db.collection('photos').doc(uid));
    b.delete(db.collection('photosHD').doc(uid));
    delete P.hdCache[uid];
    return b.commit();
  };

  // Yüksek kalite resmi (1080 px) isteyince indir; bir kez indirilince bellekte tutulur
  P.hdCache = {};
  P.getHD = function (uid) {
    if (P.hdCache[uid]) return Promise.resolve(P.hdCache[uid]);
    if (!P.db) return Promise.resolve(null);
    return P.db.collection('photosHD').doc(uid).get().then(function (d) {
      var x = d.exists ? d.data() : null;
      if (x && typeof x.p === 'string') { P.hdCache[uid] = x.p; return x.p; }
      return null;
    }).catch(function () { return null; });
  };

  function draw(im, size) {
    var s = Math.min(im.naturalWidth, im.naturalHeight), sx = (im.naturalWidth - s) / 2, sy = (im.naturalHeight - s) / 2;
    var out = Math.min(size, s);              // küçük resmi gereksiz büyütme
    var c = document.createElement('canvas'); c.width = c.height = out;
    var g = c.getContext('2d');
    g.fillStyle = '#14101e'; g.fillRect(0, 0, out, out);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(im, sx, sy, s, s, 0, 0, out, out);
    return c;
  }
  function jpeg(canvas, q0, maxChars) {
    var q = q0, out = canvas.toDataURL('image/jpeg', q);
    while (out.length > maxChars && q > 0.35) { q -= 0.07; out = canvas.toDataURL('image/jpeg', q); }
    return out.length <= maxChars && out.indexOf('data:image/jpeg;base64,') === 0 ? out : null;
  }

  // Sohbet fotoğrafı: oranı korur, en uzun kenar ≤ 1280 px, ≤ ~200 KB JPEG (kameradan da galeriden de)
  var MAX_CHAT = 220000;
  P.forChat = function (file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type)) return reject(new Error('type'));
      if (file.size > 40 * 1024 * 1024) return reject(new Error('big'));
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        try {
          var long = Math.max(im.naturalWidth, im.naturalHeight), dim = Math.min(1280, long), out = null;
          for (var tries = 0; tries < 5 && !out; tries++) {
            var k = dim / long, c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
            var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
            g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height);
            out = jpeg(c, 0.8, MAX_CHAT);
            dim = Math.round(dim * 0.8);
          }
          URL.revokeObjectURL(url);
          if (!out) return reject(new Error('fmt'));
          resolve(out);
        } catch (e) { reject(e); }
      };
      im.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      im.src = url;
    });
  };

  // Dosya -> { thumb: 256 px kare JPEG, hd: 1080 px kare JPEG } (ortadan kırpılır)
  P.fromFile = function (file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type)) return reject(new Error('type'));
      if (file.size > 30 * 1024 * 1024) return reject(new Error('big'));
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        try {
          var hd = jpeg(draw(im, 1080), 0.9, MAX_HD);
          var th = jpeg(draw(im, 256), 0.85, MAX_THUMB);
          URL.revokeObjectURL(url);
          if (!hd || !th) return reject(new Error('fmt'));
          resolve({ thumb: th, hd: hd });
        } catch (e) { reject(e); }
      };
      im.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      im.src = url;
    });
  };
})();
