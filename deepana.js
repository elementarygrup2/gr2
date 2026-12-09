// =====================================================
// GR2 - Derin analiz (ödev analizi ve kısa etkinlik analizi ortak kullanır) - sadece öğretmen
//   GR2.deep.compute(rows, qstats, n)       -> sayılar (ayırt edicilik, KR-20, çeldirici, profil, desenler)
//   GR2.deep.classPage(container, D, cfg)   -> "Derin Analiz" sayfası
//   GR2.deep.studentBlock(container, D, uid)-> öğrenci detayına "Profil" kutusu
//   GR2.deep.questionBlock(container, D, i) -> soru kartına "Test istatistiği" kutusu
// rows: [{uid, ad, pick[], ok[], correct, total, tm?[]}]  (doğru sayısına göre sıralı)
// qstats: [{i, q, correctIdx, dist[], rate, blank, ...}]
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el, A = GR2.ana;
  var LET = 'ABCDEF';

  function pct(x) { return Math.round(x * 100); }
  function r2(x) { return Math.round(x * 100) / 100; }
  function sum(a) { return a.reduce(function (s, x) { return s + x; }, 0); }
  function names(list, max) {
    var a = list.map(function (r) { return r.ad; });
    return a.slice(0, max || 6).join(', ') + (a.length > (max || 6) ? ' ve ' + (a.length - (max || 6)) + ' kişi daha' : '');
  }
  function row(emoji, text) { var r = el('div', 'ins-row'); r.appendChild(el('span', 'ii', emoji)); r.appendChild(el('span', '', text)); return r; }
  function fmtT(s) { return (Math.round(s * 10) / 10) + ' sn'; }

  // ---------- hesap ----------
  function compute(rows, qstats, n) {
    var N = rows.length, D = { rows: rows, qstats: qstats, n: n, N: N, byUid: {}, item: {}, enough: N >= 8 };
    rows.forEach(function (r, i) { D.byUid[r.uid] = r; r._idx = i; });
    var g = Math.max(1, Math.round(N * 0.27));
    D.g = g;
    D.upper = N >= 6 ? rows.slice(0, g) : [];
    D.lower = N >= 6 ? rows.slice(N - g) : [];
    var upperSet = {}, lowerSet = {};
    D.upper.forEach(function (r) { upperSet[r.uid] = 1; });
    D.lower.forEach(function (r) { lowerSet[r.uid] = 1; });
    D.mid = rows.filter(function (r) { return !upperSet[r.uid] && !lowerSet[r.uid]; });
    var hasTm = rows.some(function (r) { return r.tm && r.tm.some(function (x) { return x > 0; }); });
    D.hasTm = hasTm;

    // --- soru bazlı ---
    var qmed = {};
    qstats.forEach(function (s) {
      var i = s.i, k = s.dist.length, ok = s.nOk, tot = Math.max(1, N);
      var pU = D.upper.length ? D.upper.filter(function (r) { return r.ok[i]; }).length / D.upper.length : null;
      var pL = D.lower.length ? D.lower.filter(function (r) { return r.ok[i]; }).length / D.lower.length : null;
      var disc = (pU != null && pL != null) ? pU - pL : null;
      var dis = [];
      for (var j = 0; j < k; j++) {
        if (j === s.correctIdx) continue;
        var cnt = s.dist[j];
        var u = D.upper.filter(function (r) { return r.pick[i] === j; }).length;
        var l = D.lower.filter(function (r) { return r.pick[i] === j; }).length;
        var st = 'ok';
        if (cnt === 0 || (N >= 12 && cnt / tot < 0.05)) st = 'dead';
        else if (cnt > ok && cnt / tot >= 0.3) st = 'trap';
        else if (u > l && D.upper.length >= 3 && cnt >= 3) st = 'sus';
        dis.push({ j: j, cnt: cnt, p: cnt / tot, u: u, l: l, st: st });
      }
      var verdict;
      if (disc == null || !D.enough) verdict = { t: 'Veri az', c: '', k: 'na' };
      else if (disc >= 0.4) verdict = { t: 'Çok iyi ayırt ediyor', c: 'easy', k: 'great' };
      else if (disc >= 0.3) verdict = { t: 'İyi ayırt ediyor', c: 'easy', k: 'good' };
      else if (disc >= 0.2) verdict = { t: 'Orta', c: 'mid', k: 'mid' };
      else if (disc >= 0) verdict = { t: 'Zayıf ayırt ediyor', c: 'hard', k: 'weak' };
      else verdict = { t: 'Ters çalışıyor', c: 'hard', k: 'neg' };
      var flags = [];
      if (D.enough && disc != null && disc < 0) flags.push('Başarılı öğrenciler bu soruyu daha az doğru yaptı. Cevap anahtarını ya da soru metnini kontrol et.');
      dis.forEach(function (d) {
        if (d.st === 'trap') flags.push(LET[d.j] + ' şıkkı doğru cevaptan daha çok seçildi (%' + pct(d.p) + '). Konu karıştırılmış ya da şık yanıltıcı olabilir.');
        if (d.st === 'sus') flags.push(LET[d.j] + ' şıkkını başarılı grup alt gruptan daha çok seçti; şık doğruya çok yakın olabilir.');
      });
      var dead = dis.filter(function (d) { return d.st === 'dead'; });
      if (dead.length) flags.push(dead.map(function (d) { return LET[d.j]; }).join(', ') + ' şıkkını neredeyse kimse seçmedi; işlevsiz çeldirici.');
      var tms = rows.map(function (r) { return r.tm ? r.tm[i] : 0; }).filter(function (x) { return x > 0; });
      qmed[i] = A.median(tms) || 0;
      D.item[i] = { i: i, s: s, pU: pU, pL: pL, disc: disc, dis: dis, verdict: verdict, flags: flags, medT: qmed[i] };
    });

    // --- KR-20 ---
    var k = qstats.length, scores = rows.map(function (r) { return r.correct; });
    var varS = scores.length > 1 ? Math.pow(A.sd(scores) || 0, 2) : 0;
    D.kr20 = null;
    if (N >= 8 && k >= 3 && varS > 0) {
      var spq = sum(qstats.map(function (s) { return s.rate * (1 - s.rate); }));
      D.kr20 = Math.min(1, (k / (k - 1)) * (1 - spq / varS));
    }
    var discs = qstats.map(function (s) { return D.item[s.i].disc; }).filter(function (x) { return x != null; });
    D.avgDisc = discs.length ? A.mean(discs) : null;
    D.nGood = qstats.filter(function (s) { var v = D.item[s.i].verdict.k; return v === 'great' || v === 'good'; }).length;
    D.nBadQ = qstats.filter(function (s) { var v = D.item[s.i].verdict.k; return v === 'weak' || v === 'neg'; }).length;
    D.meanAcc = A.mean(rows.map(function (r) { return n ? r.correct / n : 0; })) || 0;

    // --- öğrenci profili ---
    var sd = A.sd(scores), mean = A.mean(scores);
    rows.forEach(function (r) {
      var below = rows.filter(function (x) { return x.correct < r.correct; }).length;
      var ties = rows.filter(function (x) { return x.correct === r.correct; }).length - 1;
      r.pr = N > 1 ? Math.round((below + ties / 2) / (N - 1) * 100) : 50;
      r.z = sd ? (r.correct - mean) / sd : 0;
      // seri
      var best = 0, cur = 0, bestEnd = -1;
      qstats.forEach(function (s, ix) { if (r.ok[s.i]) { cur++; if (cur > best) { best = cur; bestEnd = ix; } } else cur = 0; });
      r.streak = best;
      // üçte birler
      var th = Math.max(1, Math.floor(k / 3)), a = qstats.slice(0, th), b = qstats.slice(k - th);
      r.first = a.length ? a.filter(function (s) { return r.ok[s.i]; }).length / a.length : 0;
      r.last = b.length ? b.filter(function (s) { return r.ok[s.i]; }).length / b.length : 0;
      r.easyMiss = qstats.filter(function (s) { return s.rate >= 0.7 && !r.ok[s.i]; }).map(function (s) { return s.i; });
      r.hardHit = qstats.filter(function (s) { return s.rate <= 0.4 && r.ok[s.i]; }).map(function (s) { return s.i; });
      r.blank = qstats.filter(function (s) { return r.pick[s.i] < 0; }).length;
      // hız
      r.spd = null; r.rush = 0;
      if (hasTm && r.tm) {
        var ratios = [];
        qstats.forEach(function (s) {
          var m = qmed[s.i], t = r.tm[s.i];
          if (m > 0 && r.pick[s.i] >= 0 && t >= 0) {
            ratios.push(t / m);
            if (t < m * 0.35 && !r.ok[s.i]) r.rush++;
          }
        });
        if (ratios.length) r.spd = A.mean(ratios);
      }
      var acc = n ? r.correct / n : 0, hiAcc = acc >= D.meanAcc;
      if (r.spd == null) {
        r.type = acc >= 0.85 ? ['⭐', 'Çok güçlü'] : hiAcc ? ['👍', 'Sınıf ortalamasının üstünde'] : acc >= 0.5 ? ['🙂', 'Ortalamanın altında ama temeli var'] : ['🆘', 'Destek bekliyor'];
      } else {
        var fast = r.spd < 0.85, slow = r.spd > 1.15;
        if (hiAcc && fast) r.type = ['⚡', 'Hızlı ve isabetli'];
        else if (hiAcc && slow) r.type = ['🧠', 'Titiz ve sağlam'];
        else if (hiAcc) r.type = ['👍', 'Dengeli ve başarılı'];
        else if (fast) r.type = ['🏃', 'Hızlı ama dikkatsiz'];
        else if (slow) r.type = ['🐢', 'Zorlanıyor, süreyi uzun kullanıyor'];
        else r.type = ['🙂', 'Gelişmeye açık'];
      }
    });
    D.sd = sd; D.mean = mean;

    // --- sınıf deseni ---
    var th2 = Math.max(1, Math.floor(k / 3));
    var A1 = qstats.slice(0, th2), A3 = qstats.slice(k - th2);
    D.thirds = {
      first: A1.length ? A.mean(A1.map(function (s) { return s.rate; })) : 0,
      mid: k > 2 * th2 ? A.mean(qstats.slice(th2, k - th2).map(function (s) { return s.rate; })) : null,
      last: A3.length ? A.mean(A3.map(function (s) { return s.rate; })) : 0
    };
    // yaygın yanılgılar: yanlış bir şık sınıfın %30+ kadarınca seçilmiş
    D.misc = [];
    qstats.forEach(function (s) {
      D.item[s.i].dis.forEach(function (d) { if (d.p >= 0.3 && d.cnt >= 3) D.misc.push({ i: s.i, j: d.j, p: d.p, cnt: d.cnt, okP: s.rate }); });
    });
    D.misc.sort(function (a, b) { return b.p - a.p; });
    // benzer yanlış deseni (aynı soruda aynı yanlış şık, nadir seçilmiş şıklar): yalnızca bilgi
    D.pairs = [];
    if (N >= 6 && k >= 5) {
      for (var x = 0; x < N; x++) for (var y = x + 1; y < N; y++) {
        var rx = rows[x], ry = rows[y], same = 0, wrongBoth = 0;
        qstats.forEach(function (s) {
          var px = rx.pick[s.i], py = ry.pick[s.i];
          if (px >= 0 && py >= 0 && px !== s.correctIdx && py !== s.correctIdx) {
            wrongBoth++;
            if (px === py && s.dist[px] / N <= 0.3) same++;
          }
        });
        if (same >= 3 && wrongBoth && same / wrongBoth >= 0.8) D.pairs.push({ a: rx, b: ry, same: same, wrongBoth: wrongBoth });
      }
      D.pairs.sort(function (p, q) { return (q.same - p.same); });
      D.pairs = D.pairs.slice(0, 6);
    }
    return D;
  }

  // ---------- otomatik özet ----------
  function narrative(D, ctx) {
    var out = [], N = D.N, n = D.n;
    if (!N) return out;
    var avgPct = pct(D.meanAcc);
    var lvl = avgPct >= 80 ? 'çok yüksek' : avgPct >= 65 ? 'iyi' : avgPct >= 50 ? 'orta' : 'düşük';
    out.push(['📌', ctx.label + ' sınıf ortalaması %' + avgPct + ' (' + lvl + ' seviye). ' + N + ' öğrencinin puanı ortalama ' + A.r1(D.mean) + ' / ' + n + ' oldu.']);
    var spread = D.sd == null ? 0 : D.sd / Math.max(1, n);
    if (D.sd != null) {
      out.push(['↔️', spread > 0.22 ? 'Puanlar çok dağınık: sınıfın bir kısmı çok iyi, bir kısmı çok geride. Tek tip anlatım herkese uymamış olabilir.'
        : spread < 0.12 ? 'Puanlar birbirine yakın: sınıf benzer seviyede. Farkı soru zorluğu belirlemiş.'
        : 'Puan dağılımı dengeli.']);
    }
    var easyN = D.qstats.filter(function (s) { return s.rate >= 0.8; }).length, hardN = D.qstats.filter(function (s) { return s.rate <= 0.35; }).length;
    out.push(['🧩', easyN + ' kolay (%80+), ' + hardN + ' zor (%35 altı) soru var. ' +
      (hardN >= D.qstats.length / 2 ? 'Sınav genel olarak zorlayıcıydı.' : easyN >= D.qstats.length / 2 ? 'Sınav genel olarak kolay kalmış olabilir.' : 'Zorluk dengesi makul.')]);
    if (D.kr20 != null) {
      out.push(['🎚️', 'Güvenilirlik (KR-20): ' + r2(D.kr20) + '. ' + (D.kr20 >= 0.8 ? 'Ölçme çok güvenilir.' : D.kr20 >= 0.6 ? 'Ölçme kabul edilebilir güvenilirlikte.' : D.kr20 >= 0.4 ? 'Güvenilirlik düşük: sorular arasında tutarlılık zayıf, soru sayısı az ya da çeşitli olabilir.' : 'Güvenilirlik çok düşük: sonuçlar tek başına öğrenci seviyesini göstermiyor.')]);
    }
    if (D.nBadQ) out.push(['🛠️', D.nBadQ + ' soru zayıf ayırt ediyor (başarılı ve zayıf öğrenciyi ayıramıyor). Soru Karnesi bölümünde hangileri olduğu yazıyor.']);
    if (D.misc.length) { var m = D.misc[0]; out.push(['🎯', 'En yaygın yanılgı: S' + (m.i + 1) + ' sorusunda sınıfın %' + pct(m.p) + '\'i "' + LET[m.j] + '" şıkkını seçti. Bu konuyu yeniden anlatmak değerli olur.']); }
    var t = D.thirds;
    if (t.first - t.last >= 0.12) out.push(['😮‍💨', 'Son sorularda başarı düştü (ilk bölüm %' + pct(t.first) + ' → son bölüm %' + pct(t.last) + '). Süre baskısı ya da yorgunluk olabilir.']);
    else if (t.last - t.first >= 0.12) out.push(['🚀', 'Son sorularda başarı arttı (ilk bölüm %' + pct(t.first) + ' → son bölüm %' + pct(t.last) + '). Sınıf ısındıktan sonra açılmış; ya da son sorular daha kolay.']);
    return out;
  }

  // ---------- Sınıf sayfası ----------
  function classPage(c, D, cfg) {
    cfg = cfg || {};
    var N = D.N, n = D.n, label = cfg.label || 'Bu çalışmada';
    if (!N) { c.appendChild(el('div', 'empty', 'Henüz analiz edilecek sonuç yok.')); return; }

    var s0 = A.section('🧾 Sınıf raporu', 'Sayılardan otomatik yazılmış yorumlar.');
    var ins = el('div', 'ins');
    narrative(D, { label: label }).forEach(function (x) { ins.appendChild(row(x[0], x[1])); });
    s0.appendChild(ins); c.appendChild(s0);

    c.appendChild(A.statGrid([
      [D.kr20 == null ? '—' : String(r2(D.kr20)), 'Güvenilirlik (KR-20)'],
      [D.avgDisc == null ? '—' : String(r2(D.avgDisc)), 'Ort. ayırt edicilik'],
      [D.nGood + ' / ' + D.qstats.length, 'İyi ayırt eden soru']
    ]));
    c.appendChild(el('p', 'hint', 'Ayırt edicilik: en başarılı %27 öğrencinin doğru oranı eksi en zayıf %27\'nin doğru oranı. 0,30 ve üstü iyi sayılır. KR-20, testin kendi içinde ne kadar tutarlı olduğunu gösterir (1\'e yakın iyi). Az öğrenciyle bu değerler kesin değil, yön gösterir.'));

    // soru karnesi
    var s1 = A.section('🎯 Soru karnesi', 'Her soru için doğru oranı, ayırt edicilik ve çeldirici uyarıları.');
    D.qstats.forEach(function (s) {
      var it = D.item[s.i], card = el('div', 'qa deep-q');
      var h = el('div', 'qa-head');
      h.appendChild(el('span', 'qa-no', 'S' + (s.i + 1)));
      h.appendChild(el('span', 'dtag ' + it.verdict.c, it.verdict.t));
      h.appendChild(el('span', 'qa-rate', '%' + pct(s.rate) + ' doğru'));
      card.appendChild(h);
      var bar = el('div', 'cmp-row');
      bar.appendChild(el('span', 'cl', 'Doğru'));
      bar.appendChild(A.bar(s.rate * 100, s.rate >= 0.7 ? 'good' : s.rate >= 0.4 ? 'mid' : 'risk'));
      bar.appendChild(el('span', 'cv', '%' + pct(s.rate)));
      card.appendChild(bar);
      if (it.disc != null) {
        card.appendChild(el('div', 'sd-note', 'Üst grup %' + pct(it.pU) + ' doğru · alt grup %' + pct(it.pL) + ' doğru · ayırt edicilik ' + r2(it.disc) + (D.hasTm && it.medT ? ' · tipik süre ' + fmtT(it.medT) : '') + '.'));
      }
      it.flags.forEach(function (f) { card.appendChild(el('div', 'deep-flag', '⚠️ ' + f)); });
      s1.appendChild(card);
    });
    c.appendChild(s1);

    // başarı grupları
    if (D.upper.length) {
      var s2 = A.section('👥 Başarı grupları', 'Üst ve alt %27, ortadakiler. Gruplar doğru sayısına göre belirlenir.');
      [['🥇 Üst grup', D.upper], ['🙂 Orta grup', D.mid], ['🆘 Alt grup', D.lower]].forEach(function (g) {
        if (!g[1].length) return;
        var ac = A.mean(g[1].map(function (r) { return r.correct; })), at = A.mean(g[1].map(function (r) { return r.total; }));
        var bx = el('div', 'qa deep-g');
        bx.appendChild(el('b', '', g[0] + ' · ' + g[1].length + ' öğrenci'));
        bx.appendChild(el('div', 'sd-note', 'Ortalama ' + A.r1(ac) + ' / ' + n + ' doğru' + (at ? ' · ortalama toplam süre ' + fmtT(at) : '') + '.'));
        bx.appendChild(el('div', 'mut', names(g[1], 8)));
        s2.appendChild(bx);
      });
      c.appendChild(s2);
    }

    // hız - doğruluk
    if (D.hasTm) {
      var s3 = A.section('⚡ Hız ve doğruluk', 'Soruların tipik süresine göre öğrencinin hızı ve doğruluğu.');
      var types = {};
      D.rows.forEach(function (r) { (types[r.type[0] + ' ' + r.type[1]] = types[r.type[0] + ' ' + r.type[1]] || []).push(r); });
      Object.keys(types).forEach(function (k) {
        var bx = el('div', 'qa deep-g');
        bx.appendChild(el('b', '', k + ' · ' + types[k].length));
        bx.appendChild(el('div', 'mut', names(types[k], 8)));
        s3.appendChild(bx);
      });
      var rushy = D.rows.filter(function (r) { return r.rush >= 2; });
      if (rushy.length) s3.appendChild(el('div', 'deep-flag', '⏱️ Soruları çok hızlı geçip yanlış yapanlar (tahmin ya da acele olabilir): ' + names(rushy, 8) + '.'));
      c.appendChild(s3);
    }

    // ritim
    var s4 = A.section('🔥 Seriler ve ritim');
    var bestS = D.rows.slice().sort(function (a, b) { return b.streak - a.streak; })[0];
    var ti = el('div', 'ins');
    if (bestS && bestS.streak >= 3) ti.appendChild(row('🔗', 'En uzun doğru serisi: ' + bestS.ad + ' (' + bestS.streak + ' soru üst üste).'));
    s4.appendChild(ti);
    var cmp = el('div', 'cmp');
    [['İlk bölüm', D.thirds.first], ['Orta bölüm', D.thirds.mid], ['Son bölüm', D.thirds.last]].forEach(function (p) {
      if (p[1] == null) return;
      var r = el('div', 'cmp-row'); r.appendChild(el('span', 'cl', p[0])); r.appendChild(A.bar(p[1] * 100, p[1] >= 0.7 ? 'good' : p[1] >= 0.4 ? 'mid' : 'risk')); r.appendChild(el('span', 'cv', '%' + pct(p[1]))); cmp.appendChild(r);
    });
    s4.appendChild(cmp); c.appendChild(s4);

    // yaygın yanılgılar + benzer desenler
    var s5 = A.section('🤝 Ortak yanılgılar', 'Çok kişinin aynı yanlış şıkta buluşması çoğunlukla konunun karıştığını gösterir.');
    if (D.misc.length) D.misc.slice(0, 6).forEach(function (m) {
      s5.appendChild(el('div', 'deep-flag', '🎯 S' + (m.i + 1) + ': ' + m.cnt + ' öğrenci (%' + pct(m.p) + ') "' + LET[m.j] + '" şıkkını seçti, doğru yapan %' + pct(m.okP) + '.'));
    }); else s5.appendChild(el('div', 'mut', 'Belirgin bir ortak yanılgı yok. Yanlışlar şıklara dağılmış.'));
    if (D.pairs.length) {
      s5.appendChild(el('div', 'sd-note', 'Benzer yanlış deseni olan öğrenci çiftleri (nadir seçilen aynı yanlış şıkları birden çok soruda seçmiş). Bu bir kanıt değil, sadece bir ipucudur; aynı kaynaktan çalışmış ya da aynı konuyu aynı şekilde yanlış öğrenmiş olabilirler:'));
      D.pairs.forEach(function (p) { s5.appendChild(el('div', 'deep-flag', '👥 ' + p.a.ad + ' ↔ ' + p.b.ad + ': ' + p.same + ' soruda aynı yanlış şık (ortak ' + p.wrongBoth + ' yanlıştan).')); });
    }
    c.appendChild(s5);

    // destek ve öne çıkanlar
    var need = D.rows.filter(function (r) { return r.z <= -1 || (n && r.blank / n >= 0.3) || (n && r.correct / n < 0.4); });
    var s6 = A.section('🆘 Destek bekleyenler', 'Puanı sınıf ortalamasının bir standart sapma altında olanlar, çok boş bırakanlar ya da %40 altında kalanlar.');
    if (!need.length) s6.appendChild(el('div', 'mut', 'Belirgin biçimde geride kalan öğrenci yok.'));
    need.slice().reverse().slice(0, 12).forEach(function (r) {
      var why = [];
      if (r.correct / n < 0.4) why.push('%' + pct(r.correct / n) + ' doğru');
      if (r.blank) why.push(r.blank + ' boş');
      if (r.easyMiss.length) why.push('kolay yanlış: ' + r.easyMiss.slice(0, 4).map(function (i) { return 'S' + (i + 1); }).join(', '));
      if (r.rush >= 2) why.push('acele cevap');
      var line = el('div', 'deep-flag'); line.appendChild(el('b', '', r.ad)); line.appendChild(document.createTextNode(' · ' + why.join(' · ')));
      if (cfg.onOpen) { line.classList.add('clickable'); line.addEventListener('click', function () { cfg.onOpen(r.uid); }); }
      s6.appendChild(line);
    });
    c.appendChild(s6);

    var stars = D.rows.filter(function (r) { return r.hardHit.length >= 2; }).sort(function (a, b) { return b.hardHit.length - a.hardHit.length; });
    var s7 = A.section('⭐ Öne çıkanlar', 'Zor soruları (%40 altında doğru yapılan) doğru yapanlar.');
    if (!stars.length) s7.appendChild(el('div', 'mut', 'En az iki zor soruyu doğru yapan öğrenci yok.'));
    stars.slice(0, 8).forEach(function (r) {
      var line = el('div', 'deep-flag good'); line.appendChild(el('b', '', r.ad)); line.appendChild(document.createTextNode(' · ' + r.hardHit.length + ' zor soruyu doğru yaptı (' + r.hardHit.map(function (i) { return 'S' + (i + 1); }).join(', ') + ')'));
      if (cfg.onOpen) { line.classList.add('clickable'); line.addEventListener('click', function () { cfg.onOpen(r.uid); }); }
      s7.appendChild(line);
    });
    c.appendChild(s7);

    // öneriler
    var s8 = A.section('✅ Öneriler');
    var rec = el('div', 'ins');
    var redo = D.qstats.filter(function (s) { return s.rate < 0.4 && D.item[s.i].verdict.k !== 'neg'; });
    if (redo.length) rec.appendChild(row('📚', 'Yeniden anlatılması gereken sorular: ' + redo.map(function (s) { return 'S' + (s.i + 1); }).join(', ') + ' (düşük doğru oranı, soru kendi içinde sağlıklı).'));
    var chk = D.qstats.filter(function (s) { var v = D.item[s.i].verdict.k; return v === 'neg' || D.item[s.i].flags.length && v === 'weak'; });
    if (chk.length) rec.appendChild(row('🔍', 'Soru ya da cevap anahtarı kontrol edilmeli: ' + chk.map(function (s) { return 'S' + (s.i + 1); }).join(', ') + '.'));
    if (need.length) rec.appendChild(row('🤝', 'Birebir destek önerilen öğrenci: ' + names(need.slice().reverse(), 6) + '.'));
    if (D.thirds.first - D.thirds.last >= 0.12) rec.appendChild(row('⏳', 'Süreyi ya da soru sayısını gözden geçir; sondaki sorularda başarı düşüyor.'));
    if (D.avgDisc != null && D.avgDisc < 0.2 && D.N >= 8) rec.appendChild(row('🎚️', 'Ortalama ayırt edicilik düşük. Daha çeşitli zorlukta sorular eklemek ölçmeyi iyileştirir.'));
    if (!rec.children.length) rec.appendChild(row('🎉', 'Belirgin bir sorun görünmüyor. Bu çalışma sağlıklı bir ölçme sağlamış.'));
    s8.appendChild(rec); c.appendChild(s8);
  }

  // ---------- Öğrenci profili ----------
  function studentBlock(c, D, uid) {
    var r = D.byUid[uid]; if (!r) return;
    var n = D.n;
    var sec = A.section('🧠 Profil', 'Sınıf içindeki konumu ve çalışma tarzı.');
    var big = el('div', 'deep-type'); big.appendChild(el('span', 'dt-e', r.type[0])); big.appendChild(el('b', '', r.type[1])); sec.appendChild(big);
    sec.appendChild(A.statGrid([
      ['%' + r.pr, 'Yüzdelik dilim'],
      [(r.z >= 0 ? '+' : '') + r2(r.z), 'Sınıfa göre fark (z)'],
      [String(r.streak), 'En uzun doğru serisi']
    ]));
    var ins = el('div', 'ins');
    var th = r.last - r.first;
    ins.appendChild(row(th >= 0.2 ? '🚀' : th <= -0.2 ? '😮‍💨' : '➡️', 'İlk bölüm %' + pct(r.first) + ', son bölüm %' + pct(r.last) + ' doğru. ' + (th >= 0.2 ? 'Zamanla açıldı.' : th <= -0.2 ? 'Sona doğru düştü; yorulma ya da süre baskısı olabilir.' : 'Tutarlı bir performans.')));
    if (r.easyMiss.length) ins.appendChild(row('🔁', 'Sınıfın çoğunun yaptığı ama bu öğrencinin kaçırdığı sorular: ' + r.easyMiss.map(function (i) { return 'S' + (i + 1); }).join(', ') + '. Dikkat hatası ya da küçük bir eksik olabilir.'));
    if (r.hardHit.length) ins.appendChild(row('⭐', 'Sınıfın çoğunun kaçırdığı ama doğru yaptığı sorular: ' + r.hardHit.map(function (i) { return 'S' + (i + 1); }).join(', ') + '.'));
    if (r.blank) ins.appendChild(row('⬜', r.blank + ' soruyu boş bıraktı' + (r.blank >= n / 3 ? '; çekingenlik, süre yetmemesi ya da bilmemek olabilir.' : '.')));
    if (r.spd != null) ins.appendChild(row(r.spd < 0.85 ? '⚡' : r.spd > 1.15 ? '🐢' : '⏱️', 'Tipik süreye göre ' + (r.spd < 0.85 ? 'hızlı' : r.spd > 1.15 ? 'yavaş' : 'ortalama hızda') + ' cevapladı (' + r2(r.spd) + ' kat).' + (r.rush >= 2 ? ' Çok hızlı geçip yanlış yaptığı ' + r.rush + ' soru var.' : '')));
    var pairs = D.pairs.filter(function (p) { return p.a.uid === uid || p.b.uid === uid; });
    if (pairs.length) ins.appendChild(row('👥', 'Benzer yanlış deseni olan: ' + pairs.map(function (p) { return (p.a.uid === uid ? p.b.ad : p.a.ad) + ' (' + p.same + ' soru)'; }).join(', ') + '. Sadece ipucu.'));
    var tip;
    if (r.correct / n >= 0.85) tip = 'Zorlayıcı ek sorularla desteklenebilir.';
    else if (r.easyMiss.length >= 2 && r.correct / n >= 0.5) tip = 'Temeli var; kolay sorulardaki dikkat hatalarına odaklanılabilir.';
    else if (r.correct / n >= 0.5) tip = 'Orta seviye; yanlış yaptığı konuların kısa tekrarı yeterli olabilir.';
    else tip = 'Konu eksikleri olabilir; birebir destek ya da kısa tekrar önerilir.';
    ins.appendChild(row('✅', 'Öneri: ' + tip));
    sec.appendChild(ins);
    c.appendChild(sec);
  }

  // ---------- Soru kartına test istatistiği ----------
  function questionBlock(c, D, i) {
    var it = D.item[i]; if (!it) return;
    var bx = el('div', 'deep-qb');
    bx.appendChild(el('div', 'deep-qb-t', '🧪 Test istatistiği'));
    if (it.disc != null) {
      bx.appendChild(el('div', 'sd-note', 'Ayırt edicilik: ' + r2(it.disc) + ' (' + it.verdict.t + ') · üst grup %' + pct(it.pU) + ' doğru, alt grup %' + pct(it.pL) + ' doğru.'));
    } else bx.appendChild(el('div', 'sd-note', 'Ayırt edicilik için yeterli öğrenci yok.'));
    it.dis.forEach(function (d) {
      var txt = LET[d.j] + ' şıkkı: ' + d.cnt + ' kişi (%' + pct(d.p) + ')' + (D.upper.length ? ' · üst grup ' + d.u + ', alt grup ' + d.l : '');
      var tag = d.st === 'dead' ? ' · işlevsiz çeldirici' : d.st === 'trap' ? ' · doğrudan çok seçildi (tuzak)' : d.st === 'sus' ? ' · başarılılar çok seçti' : d.l > d.u ? ' · iyi çeldirici (zayıflar seçmiş)' : '';
      bx.appendChild(el('div', 'deep-opt', txt + tag));
    });
    it.flags.forEach(function (f) { bx.appendChild(el('div', 'deep-flag', '⚠️ ' + f)); });
    c.appendChild(bx);
  }

  GR2.deep = { compute: compute, classPage: classPage, studentBlock: studentBlock, questionBlock: questionBlock };
})();
