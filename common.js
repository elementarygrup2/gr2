// =====================================================
// GR2 - Ortak yardımcılar (3. aşama)
// - Sunucu saati eşitleme (öğrenci telefon saatini değiştirse de süre şaşmaz)
// - KKTC saat dilimi (yaz/kış otomatik)
// - Onay penceresi, kurşun kalem işaretleme efekti
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2 = window.GR2 || {};
  GR2.panels = GR2.panels || {};

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  GR2.el = el;

  // ---------- Sunucu saati ----------
  // clocks/{uid} belgesine serverTimestamp yazıp geri okuyarak, cihaz saati ile sunucu saati farkını buluruz.
  var offset = 0;
  GR2.now = function () { return Date.now() + offset; };

  GR2.syncClock = function (db, uid) {
    try {
      var ref = db.collection('clocks').doc(uid);
      var t0 = Date.now(), tAck = t0;
      return ref.set({ t: firebase.firestore.FieldValue.serverTimestamp() })
        .then(function () { tAck = Date.now(); return ref.get({ source: 'server' }); })
        .then(function (s) {
          var d = s.data();
          if (d && d.t && d.t.toMillis) offset = d.t.toMillis() - (t0 + (tAck - t0) / 2);
        })
        .catch(function (e) { console.warn('Saat eşitlenemedi:', e); });
    } catch (e) {
      return Promise.resolve();
    }
  };

  // ---------- KKTC saati (Europe/Nicosia: kışın UTC+2, yazın UTC+3) ----------
  var TZ = 'Europe/Nicosia';
  var dtf = null;
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function parts(ms) {
    if (!dtf) {
      dtf = new Intl.DateTimeFormat('en-GB', {
        timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit'
      });
    }
    var o = {};
    dtf.formatToParts(new Date(ms)).forEach(function (p) {
      if (p.type !== 'literal') o[p.type] = parseInt(p.value, 10);
    });
    if (o.hour === 24) o.hour = 0;
    return o;
  }
  function offsetAt(ms) {
    var p = parts(ms);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
  }

  // KKTC duvar saatini (yıl, ay, gün, saat, dakika) UTC milisaniyeye çevirir
  GR2.kktcToMs = function (y, mo, d, h, mi) {
    var guess = Date.UTC(y, mo - 1, d, h, mi);
    var t = guess - offsetAt(guess);
    return guess - offsetAt(t);
  };
  GR2.fmtKktc = function (ms) {
    var p = parts(ms);
    return pad(p.day) + '.' + pad(p.month) + '.' + p.year + ' ' + pad(p.hour) + ':' + pad(p.minute);
  };
  // <input type="datetime-local"> değeri: "YYYY-MM-DDTHH:mm" (KKTC saati olarak yorumlanır)
  GR2.kktcInputValue = function (ms) {
    var p = parts(ms);
    return p.year + '-' + pad(p.month) + '-' + pad(p.day) + 'T' + pad(p.hour) + ':' + pad(p.minute);
  };
  GR2.parseKktcInput = function (str) {
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(str || '');
    if (!m) return null;
    return GR2.kktcToMs(+m[1], +m[2], +m[3], +m[4], +m[5]);
  };

  // Saniyeyi "m:ss" ya da "h:mm:ss" yapar
  GR2.fmtDur = function (sec) {
    sec = Math.max(0, Math.round(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s);
  };

  // ---------- Onay penceresi ----------
  GR2.REACTIONS = ['❤️', '😂', '👍', '👏', '😎', '😡', '😞', '😭'];

  GR2.confirm = function (o) {
    return new Promise(function (resolve) {
      var back = el('div', 'modal-back');
      var box = el('div', 'modal');
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      box.appendChild(el('h3', 'modal-title neon-italic ' + (o.danger ? 'r' : 'y'), o.title || ''));
      if (o.text) box.appendChild(el('p', 'modal-text', o.text));
      var row = el('div', 'modal-actions');
      var cancelBtn = null;
      if (!o.single) {
        cancelBtn = el('button', 'btn ghost', o.cancel || 'Vazgeç');
        cancelBtn.type = 'button';
        row.appendChild(cancelBtn);
      }
      var okBtn = el('button', 'btn' + (o.danger ? ' danger' : ''), o.ok || 'Tamam');
      okBtn.type = 'button';
      row.appendChild(okBtn);
      box.appendChild(row);
      back.appendChild(box);
      document.body.appendChild(back);

      function done(v) {
        document.removeEventListener('keydown', onKey);
        if (back.parentNode) back.parentNode.removeChild(back);
        resolve(v);
      }
      function onKey(e) { if (e.key === 'Escape') done(false); }
      document.addEventListener('keydown', onKey);
      okBtn.addEventListener('click', function () { done(true); });
      if (cancelBtn) cancelBtn.addEventListener('click', function () { done(false); });
      back.addEventListener('mousedown', function (e) { if (e.target === back && !o.single) done(false); });
      (cancelBtn || okBtn).focus();
    });
  };

  // ---------- Kurşun kalem işaretleme ----------
  // Şıkkın yuvarlağının içine, elle karalanmış gibi taralı çizgiler çizer.
  function rng(seed) {
    var s = (seed >>> 0) || 1;
    return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  GR2.pencil = function (host, seed, animate) {
    var NS = 'http://www.w3.org/2000/svg';
    var r = rng(seed * 7919 + 13);
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 40 40');
    svg.setAttribute('class', 'pencil' + (animate ? ' draw' : ''));
    svg.setAttribute('aria-hidden', 'true');

    function scribble(opacity, width, shift) {
      var d = '', x = 5 + shift + r() * 2, up = true;
      while (x < 36) {
        var y = up ? 4 + r() * 5 : 31 + r() * 5;
        d += (d ? ' L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
        x += 2.6 + r() * 1.4;
        up = !up;
      }
      var p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      p.setAttribute('pathLength', '1');
      p.setAttribute('stroke-opacity', opacity);
      p.setAttribute('stroke-width', width);
      return p;
    }
    svg.appendChild(scribble(0.95, 2.6, 0));
    svg.appendChild(scribble(0.55, 2.0, 1.2));
    host.appendChild(svg);
    return svg;
  };
})();
