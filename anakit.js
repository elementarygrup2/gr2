// =====================================================
// GR2 - Analiz araç takımı (ödev analizi ve kısa etkinlik analizi ortak kullanır)
//   istatistikler, puan dağılımı, ilk üç, otomatik yorumlar, öğrenci arama / sıralama / filtre listesi,
//   genel tablo (öğrenci x soru), Excel (CSV) indirme, zorluk etiketi, açılır menü
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;
  var A = GR2.ana = { _docs: [] };

  function btn(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }

  // ---------- sayılar ----------
  A.r1 = function (x) { return Math.round(x * 10) / 10; };
  A.mean = function (a) { return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : null; };
  A.median = function (a) {
    if (!a.length) return null;
    var b = a.slice().sort(function (x, y) { return x - y; }), m = b.length >> 1;
    return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
  };
  A.sd = function (a) {
    if (a.length < 2) return null;
    var m = A.mean(a);
    return Math.sqrt(a.reduce(function (s, x) { return s + (x - m) * (x - m); }, 0) / a.length);
  };
  // Türkçe karakterleri sadeleştirip küçült: "Özer" aranırken "ozer" yazılsa da bulunur
  A.fold = function (s) {
    return String(s || '').toLocaleLowerCase('tr').replace(/[çğıöşüâî]/g, function (c) {
      return { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i' }[c];
    }).replace(/\s+/g, ' ').trim();
  };

  // ---------- menü ----------
  A.clearMenus = function () {
    A._docs.forEach(function (f) { document.removeEventListener('click', f); });
    A._docs = [];
  };
  // opts: [[anahtar, yazı], ...]
  A.menu = function (title, opts, cur, onPick) {
    var wrap = el('div', 'mini-wrap');
    var label = (opts.filter(function (o) { return o[0] === cur; })[0] || opts[0])[1];
    var mb = btn('sbtn', title + ': ' + label + ' ▾', null);
    var mini = el('div', 'mini'); mini.hidden = true;
    opts.forEach(function (o) {
      mini.appendChild(btn('mini-item' + (o[0] === cur ? ' on' : ''), o[1], function () { mini.hidden = true; onPick(o[0]); }));
    });
    mb.addEventListener('click', function (e) { e.stopPropagation(); mini.hidden = !mini.hidden; });
    var f = function (e) { if (!wrap.contains(e.target)) mini.hidden = true; };
    document.addEventListener('click', f); A._docs.push(f);
    wrap.appendChild(mb); wrap.appendChild(mini);
    return wrap;
  };

  // ---------- küçük bileşenler ----------
  A.statGrid = function (list) {
    var grid = el('div', 'stats');
    list.forEach(function (x) {
      var s = el('div', 'stat');
      s.appendChild(el('div', 'stat-v', x[0]));
      s.appendChild(el('div', 'stat-l', x[1]));
      grid.appendChild(s);
    });
    return grid;
  };
  A.bar = function (pct, cls) {
    var b = el('span', 'pbar' + (cls ? ' ' + cls : ''));
    var i = document.createElement('i'); i.style.width = Math.max(0, Math.min(100, pct)) + '%';
    b.appendChild(i); return b;
  };
  A.diff = function (rate) {
    if (rate >= 0.85) return { t: 'Çok kolay', c: 'd1' };
    if (rate >= 0.65) return { t: 'Kolay', c: 'd2' };
    if (rate >= 0.4) return { t: 'Orta', c: 'd3' };
    if (rate >= 0.2) return { t: 'Zor', c: 'd4' };
    return { t: 'Çok zor', c: 'd5' };
  };
  A.section = function (title, sub) {
    var w = el('div', 'ana-sec');
    w.appendChild(el('h3', 'sec-title', title));
    if (sub) w.appendChild(el('p', 'hint', sub));
    return w;
  };

  // ---------- puan dağılımı ----------
  A.histogram = function (scores, n) {
    var step = n <= 15 ? 1 : Math.ceil((n + 1) / 12);
    var buckets = [], i;
    for (i = 0; i <= n; i += step) buckets.push({ lo: i, hi: Math.min(n, i + step - 1), c: 0 });
    scores.forEach(function (s) { buckets.forEach(function (b) { if (s >= b.lo && s <= b.hi) b.c++; }); });
    var mx = Math.max.apply(null, buckets.map(function (b) { return b.c; }).concat([1]));
    var box = el('div', 'hist');
    buckets.forEach(function (b) {
      var col = el('div', 'hcol');
      col.title = (b.lo === b.hi ? b.lo : b.lo + '-' + b.hi) + ' doğru: ' + b.c + ' öğrenci';
      col.appendChild(el('span', 'hn', b.c ? String(b.c) : ''));
      var bar = el('i', 'hb'); bar.style.height = (b.c / mx * 100) + '%';
      var holder = el('div', 'hbar'); holder.appendChild(bar);
      col.appendChild(holder);
      col.appendChild(el('span', 'hl', b.lo === b.hi ? String(b.lo) : b.lo + '-' + b.hi));
      box.appendChild(col);
    });
    return box;
  };

  // ---------- ilk üç ----------
  A.podium = function (rows, n, fmtT, onOpen) {
    var box = el('div', 'podium');
    var meds = ['🥇', '🥈', '🥉'];
    rows.slice(0, 3).forEach(function (r, i) {
      var p = el('button', 'pod p' + (i + 1)); p.type = 'button';
      p.appendChild(el('span', 'pm', meds[i]));
      p.appendChild(GR2.avatar(r.uid, r.ad, 's56 zoom'));
      p.appendChild(el('span', 'pn', r.ad));
      p.appendChild(el('span', 'ps', r.correct + ' / ' + n));
      p.appendChild(el('span', 'pt', fmtT(r.total)));
      p.addEventListener('click', function () { onOpen(r.uid); });
      box.appendChild(p);
    });
    return box;
  };

  // ---------- otomatik yorumlar ----------
  // res: { rows, qstats }, n: soru sayısı, qs: qstats (S1.. etiketli)
  A.insights = function (res, n) {
    var out = [], rows = res.rows, qs = res.qstats;
    if (!rows.length || !qs.length) return out;
    var byRate = qs.slice().sort(function (x, y) { return (x.rate - y.rate) || (x.i - y.i); });
    var hard = byRate[0], easy = byRate[byRate.length - 1];
    out.push(['🔥', 'En zor soru: S' + (hard.i + 1) + ' (öğrencilerin %' + Math.round(hard.rate * 100) + '\'i doğru yaptı).']);
    out.push(['🌱', 'En kolay soru: S' + (easy.i + 1) + ' (öğrencilerin %' + Math.round(easy.rate * 100) + '\'i doğru yaptı).']);
    // en çok yanıltan şık
    var best = null;
    qs.forEach(function (s) {
      s.dist.forEach(function (c, j) { if (j !== s.correctIdx && (!best || c > best.c)) best = { c: c, j: j, i: s.i }; });
    });
    if (best && best.c > 0) out.push(['🎯', 'En çok yanıltan şık: S' + (best.i + 1) + ' sorusunda "' + 'ABCDEF'[best.j] + '" şıkkı (' + best.c + ' öğrenci seçti).']);
    var blankQ = qs.slice().sort(function (x, y) { return y.blank - x.blank; })[0];
    if (blankQ && blankQ.blank > 0) out.push(['⬜', 'En çok boş bırakılan soru: S' + (blankQ.i + 1) + ' (' + blankQ.blank + ' öğrenci).']);
    var low = rows.filter(function (r) { return r.correct / n < 0.5; });
    if (low.length) {
      out.push(['🆘', '%50\'nin altında kalan öğrenci sayısı: ' + low.length + '. Destek gerekebilir: ' +
        low.slice(-5).reverse().map(function (r) { return r.ad; }).join(', ') + (low.length > 5 ? ' ve diğerleri' : '') + '.']);
    } else out.push(['👏', 'Bitiren herkes %50\'nin üzerinde puan aldı.']);
    var perfect = rows.filter(function (r) { return r.correct === n; });
    if (perfect.length) out.push(['💯', 'Tam puan alan öğrenci sayısı: ' + perfect.length + '.']);
    return out;
  };

  // ---------- öğrenci listesi (arama + sıralama + filtre) ----------
  // cfg: { rows, groups:[{title,label,rk,students:[{uid,ad}]}], n, fmtT, onOpen, state:{q,sort,filter}, absentLabel }
  A.studentList = function (container, cfg) {
    var st = cfg.state, n = cfg.n;
    var bar = el('div', 'slist-bar');
    var inp = document.createElement('input');
    inp.type = 'search'; inp.className = 'chat-search'; inp.placeholder = 'Öğrenci ara… (isim yaz)'; inp.value = st.q || '';
    inp.setAttribute('aria-label', 'Öğrenci ara'); inp.autocomplete = 'off';
    bar.appendChild(inp);
    var tools = el('div', 'slist-tools');
    var chips = el('div', 'fchips');
    var FIL = [['all', 'Tümü'], ['good', 'Başarılı (≥%70)'], ['mid', 'Orta'], ['risk', 'Destek gerekli (<%50)'], ['absent', cfg.absentLabel || 'Girmeyenler']];
    function drawChips() {
      chips.innerHTML = '';
      FIL.forEach(function (f) {
        chips.appendChild(btn('fchip' + (st.filter === f[0] ? ' on' : ''), f[1], function () { st.filter = f[0]; drawChips(); draw(); }));
      });
    }
    tools.appendChild(chips);
    var menuSlot = el('div');
    function drawMenu() {
      menuSlot.innerHTML = '';
      menuSlot.appendChild(A.menu('Sırala', [['rank', 'Sıralama'], ['name', 'İsim (A→Z)'], ['score_lo', 'Puan (düşükten yükseğe)'], ['time', 'Süre (kısadan uzuna)']], st.sort, function (k) { st.sort = k; drawMenu(); draw(); }));
    }
    tools.appendChild(menuSlot);
    bar.appendChild(tools);
    container.appendChild(bar);
    var list = el('div', 'slist');
    container.appendChild(list);

    function pctOf(r) { return r.correct / n; }
    function passFilter(r) {
      var p = pctOf(r);
      if (st.filter === 'good') return p >= 0.7;
      if (st.filter === 'mid') return p >= 0.5 && p < 0.7;
      if (st.filter === 'risk') return p < 0.5;
      if (st.filter === 'absent') return false;
      return true;
    }
    function rowBtn(r, rank, hit) {
      var b = el('button', 'rrow' + (hit ? ' hit' : '')); b.type = 'button';
      b.appendChild(el('span', 'rk', String(rank)));
      b.appendChild(GR2.avatar(r.uid, r.ad, 's32'));
      var nm = el('span', 'nm');
      nm.appendChild(el('span', 'nm-t', r.ad));
      nm.appendChild(A.bar(pctOf(r) * 100, pctOf(r) >= 0.7 ? 'good' : pctOf(r) >= 0.5 ? 'mid' : 'risk'));
      b.appendChild(nm);
      b.appendChild(el('span', 'sc', r.correct + ' / ' + n));
      b.appendChild(el('span', 'tm', cfg.fmtT(r.total)));
      b.addEventListener('click', function () { cfg.onOpen(r.uid); });
      return b;
    }
    function otherRow(s, g, hit) {
      var b = el('div', 'rrow muted' + (hit ? ' hit' : ''));
      b.appendChild(el('span', 'rk', g.rk));
      b.appendChild(GR2.avatar(s.uid, s.ad, 's32'));
      b.appendChild(el('span', 'nm', s.ad));
      b.appendChild(el('span', 'tm', g.label));
      return b;
    }
    function draw() {
      list.innerHTML = '';
      var q = A.fold(st.q);
      var ranked = cfg.rows.map(function (r, i) { return { r: r, rank: i + 1 }; });
      var fin = ranked.filter(function (x) { return passFilter(x.r); });
      if (st.sort === 'name') fin.sort(function (a, b) { return a.r.ad.localeCompare(b.r.ad, 'tr'); });
      if (st.sort === 'score_lo') fin.sort(function (a, b) { return (a.r.correct - b.r.correct) || (b.r.total - a.r.total); });
      if (st.sort === 'time') fin.sort(function (a, b) { return a.r.total - b.r.total; });
      var others = [];
      if (st.filter === 'all' || st.filter === 'absent') {
        cfg.groups.forEach(function (g) {
          if (st.filter === 'absent' && g.key !== 'absent') return;
          g.students.forEach(function (s) { others.push({ s: s, g: g }); });
        });
      }
      if (q) {
        var hitsF = fin.filter(function (x) { return A.fold(x.r.ad).indexOf(q) >= 0; });
        var hitsO = others.filter(function (x) { return A.fold(x.s.ad).indexOf(q) >= 0; });
        var restF = fin.filter(function (x) { return hitsF.indexOf(x) < 0; });
        var restO = others.filter(function (x) { return hitsO.indexOf(x) < 0; });
        if (!hitsF.length && !hitsO.length) list.appendChild(el('div', 'empty', '"' + st.q + '" ile eşleşen öğrenci bulunamadı.'));
        else {
          list.appendChild(el('h3', 'sec-title', 'Eşleşenler (' + (hitsF.length + hitsO.length) + ')'));
          hitsF.forEach(function (x) { list.appendChild(rowBtn(x.r, x.rank, true)); });
          hitsO.forEach(function (x) { list.appendChild(otherRow(x.s, x.g, true)); });
        }
        if (restF.length || restO.length) list.appendChild(el('h3', 'sec-title', 'Diğer öğrenciler'));
        restF.forEach(function (x) { list.appendChild(rowBtn(x.r, x.rank, false)); });
        restO.forEach(function (x) { list.appendChild(otherRow(x.s, x.g, false)); });
        return;
      }
      if (!fin.length && !others.length) list.appendChild(el('div', 'empty', 'Bu filtreye uyan öğrenci yok.'));
      fin.forEach(function (x) { list.appendChild(rowBtn(x.r, x.rank, false)); });
      var lastG = null;
      others.forEach(function (x) {
        if (x.g !== lastG) { list.appendChild(el('h3', 'sec-title', x.g.title)); lastG = x.g; }
        list.appendChild(otherRow(x.s, x.g, false));
      });
    }
    inp.addEventListener('input', function () { st.q = inp.value; draw(); });
    drawChips(); drawMenu(); draw();
  };

  // ---------- genel tablo (öğrenci x soru) ----------
  // rows: sıralı öğrenciler, qstats: soru istatistikleri (rate), n: soru sayısı
  A.matrix = function (rows, qlist, onOpen) {
    var wrap = el('div', 'mx-wrap');
    var t = document.createElement('table'); t.className = 'mx';
    var head = document.createElement('tr');
    head.appendChild(el('th', 'mx-name', 'Öğrenci'));
    qlist.forEach(function (s) { head.appendChild(el('th', '', 'S' + (s.i + 1))); });
    head.appendChild(el('th', '', 'Puan'));
    var thead = document.createElement('thead'); thead.appendChild(head); t.appendChild(thead);
    var tb = document.createElement('tbody');
    rows.forEach(function (r, ri) {
      var tr = document.createElement('tr');
      var nm = document.createElement('td'); nm.className = 'mx-name';
      var nb = btn('mx-link', (ri + 1) + '. ' + r.ad, function () { onOpen(r.uid); });
      nm.appendChild(nb); tr.appendChild(nm);
      qlist.forEach(function (s) {
        var td = document.createElement('td');
        var p = r.pick[s.i];
        td.className = r.ok[s.i] ? 'mx-ok' : (p < 0 ? 'mx-blank' : 'mx-bad');
        td.textContent = r.ok[s.i] ? '✔' : (p < 0 ? '·' : '✖');
        td.title = (r.ok[s.i] ? 'Doğru' : (p < 0 ? 'Boş' : 'Yanlış: ' + 'ABCDEF'[p])) + ' · S' + (s.i + 1);
        tr.appendChild(td);
      });
      tr.appendChild(el('td', 'mx-sc', String(r.correct)));
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    var foot = document.createElement('tr'); foot.className = 'mx-foot';
    foot.appendChild(el('td', 'mx-name', 'Doğru oranı'));
    qlist.forEach(function (s) { foot.appendChild(el('td', '', '%' + Math.round(s.rate * 100))); });
    foot.appendChild(el('td', '', ''));
    var tf = document.createElement('tfoot'); tf.appendChild(foot); t.appendChild(tf);
    wrap.appendChild(t);
    return wrap;
  };

  // ---------- Excel (CSV) indirme ----------
  A.csv = function (fname, header, lines) {
    function esc(v) { v = String(v == null ? '' : v); return /[;"\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
    var s = '﻿' + [header].concat(lines).map(function (r) { return r.map(esc).join(';'); }).join('\r\n');
    var blob = new Blob([s], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = fname; document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 500);
  };
  A.fname = function (title) {
    return A.fold(title).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'analiz';
  };
})();
