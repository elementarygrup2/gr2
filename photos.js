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
  var MAX_CHARS = 24000;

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
  P.zoom = function (src, name) {
    var ov = el('div', 'pzoom');
    var im = document.createElement('img'); im.src = src; im.alt = '';
    ov.appendChild(im);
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
      n.addEventListener('click', function (e) { var src = P.get(uid); if (src) { e.stopPropagation(); P.zoom(src, name); } });
    }
    return n;
  };

  P.start = function (db) {
    P.stop();
    P.started = true;
    P.unsub = db.collection('photos').onSnapshot(function (qs) {
      var m = {};
      qs.forEach(function (d) { var x = d.data(); if (x && typeof x.p === 'string') m[d.id] = { p: x.p, ad: x.ad || '' }; });
      P.map = m; P.refresh();
    }, function () {});
  };
  P.stop = function () {
    if (P.unsub) { try { P.unsub(); } catch (e) {} }
    P.unsub = null; P.map = {}; P.started = false; P.refresh();
  };

  P.save = function (db, uid, ad, dataUrl) {
    return db.collection('photos').doc(uid).set({ p: dataUrl, ad: ad, at: firebase.firestore.FieldValue.serverTimestamp() });
  };
  P.remove = function (db, uid) { return db.collection('photos').doc(uid).delete(); };

  // Dosya -> 160x160 kare JPEG (ortadan kırpılır). Çok büyük çıkarsa kaliteyi düşürür.
  P.fromFile = function (file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type)) return reject(new Error('type'));
      if (file.size > 15 * 1024 * 1024) return reject(new Error('big'));
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        try {
          var s = Math.min(im.naturalWidth, im.naturalHeight), sx = (im.naturalWidth - s) / 2, sy = (im.naturalHeight - s) / 2;
          var c = document.createElement('canvas'); c.width = c.height = 160;
          var g = c.getContext('2d');
          g.fillStyle = '#14101e'; g.fillRect(0, 0, 160, 160);
          g.imageSmoothingQuality = 'high';
          g.drawImage(im, sx, sy, s, s, 0, 0, 160, 160);
          var q = 0.8, out = c.toDataURL('image/jpeg', q);
          while (out.length > MAX_CHARS - 500 && q > 0.3) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
          URL.revokeObjectURL(url);
          if (out.indexOf('data:image/jpeg;base64,') !== 0 || out.length > MAX_CHARS) return reject(new Error('fmt'));
          resolve(out);
        } catch (e) { reject(e); }
      };
      im.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      im.src = url;
    });
  };
})();
