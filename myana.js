// =====================================================
// GR2 - Öğrenci Kişisel Analizi (ödev + kısa etkinlik ortak)
//   Öğrenci SADECE kendi sonucunu görür; sınıf verisi yalnızca toplu özet (oran, şık dağılımı, ortalama süre).
//   d = { title, qs:[{i,text,options,correct,pick,rate,opt,avgSec,mySec}], nPart, scoreDist }
//   GR2.myAna.buttons(d, back) -> iki büyük düğme (Bireysel Analizim / Soru Analizim)
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el, A = GR2.ana, LET = 'ABCDEF';
  function btn(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }
  function pct(x) { return '%' + Math.round(x * 100); }
  function secTxt(s) { return s < 10 ? (Math.round(s * 10) / 10) + ' sn' : Math.round(s) + ' sn'; }
  function has(x) { return typeof x === 'number' && x >= 0; }

  function summary(d) {
    var N = d.qs.length, ok = 0, blank = 0;
    d.qs.forEach(function (q) { if (q.pick === q.correct) ok++; if (!(q.pick >= 0)) blank++; });
    var S = { N: N, ok: ok, blank: blank, wrong: N - ok - blank, top: null, mean: null, diff: null };
    if (d.scoreDist && d.nPart > 0) {
      var above = 0, same = 0, sum = 0;
      d.scoreDist.forEach(function (cnt, v) { if (v > ok) above += cnt; else if (v === ok) same += cnt; sum += v * cnt; });
      S.top = Math.max(1, Math.min(100, Math.round((above + Math.max(1, (same + 1) / 2)) / d.nPart * 100)));
      S.mean = sum / d.nPart; S.diff = ok - S.mean;
    }
    return S;
  }
  function tier(rate) { return rate >= 0.65 ? 'k' : rate >= 0.4 ? 'o' : 'z'; }

  function shell(host, d, title, sub, back) {
    host.innerHTML = ''; window.scrollTo(0, 0);
    var c = el('div', 'card');
    var top = el('div', 'card-top');
    top.appendChild(btn('sbtn', '← Geri', back));
    var t = el('div', 'card-top-t'); t.appendChild(el('h2', 'neon-italic y', title));
    t.appendChild(el('div', 'steps', sub)); top.appendChild(t); c.appendChild(top);
    host.appendChild(c); return c;
  }

  // ---------- Bireysel Analizim ----------
  function individual(host, d, back) {
    var c = shell(host, d, 'Bireysel Analizim', d.title || '', back), S = summary(d), N = S.N;
    var cells = [[S.ok + ' / ' + N, 'Doğru sayın'], [N ? pct(S.ok / N) : '—', 'Başarı oranın']];
    if (S.top != null) cells.push(['İlk %' + S.top, 'Sınıftaki yerin']);
    if (S.mean != null) cells.push([(Math.round(S.mean * 10) / 10) + ' / ' + N, 'Sınıf ortalaması']);
    c.appendChild(A.statGrid(cells));
    var verdict = '';
    if (S.diff != null) {
      if (S.diff >= 1) verdict = 'Sınıf ortalamasının ' + (Math.round(S.diff * 10) / 10) + ' doğru üstündesin. 👏';
      else if (S.diff <= -1) verdict = 'Sınıf ortalamasının ' + (Math.round(-S.diff * 10) / 10) + ' doğru altındasın. Aşağıdaki ipuçları bunu kapatmana yardım eder.';
      else verdict = 'Sınıf ortalamasına çok yakınsın.';
    }
    if (verdict) c.appendChild(el('div', 'notice', verdict));

    // Zorluk seviyesine göre dağılım
    var T = { k: { n: 0, ok: 0, t: '🟢 Kolay sorular' }, o: { n: 0, ok: 0, t: '🟡 Orta sorular' }, z: { n: 0, ok: 0, t: '🔴 Zor sorular' } }, anyRate = false;
    d.qs.forEach(function (q) { if (!has(q.rate)) return; anyRate = true; var t = T[tier(q.rate)]; t.n++; if (q.pick === q.correct) t.ok++; });
    if (anyRate) {
      var s1 = A.section('🎚 Zorluğa göre durumun', 'Soruların zorluğu, sınıfın o soruyu ne kadar doğru yaptığına göre belirlendi.');
      ['k', 'o', 'z'].forEach(function (k) {
        var t = T[k]; if (!t.n) return;
        var row = el('div', 'ma-row');
        row.appendChild(el('span', 'ma-l', t.t));
        row.appendChild(A.bar(t.ok / t.n * 100));
        row.appendChild(el('span', 'ma-v', t.ok + ' / ' + t.n));
        s1.appendChild(row);
      });
      c.appendChild(s1);
    }

    // Güçlü yönler / dikkat
    var good = [], watch = [];
    d.qs.forEach(function (q, idx) {
      var no = (q.i != null ? q.i : idx) + 1, ok = q.pick === q.correct;
      if (!has(q.rate)) return;
      if (ok && q.rate < 0.4) good.push('Sınıfın sadece ' + pct(q.rate) + '\'inin bildiği Soru ' + no + '\'i doğru yaptın.');
      if (!ok && q.pick >= 0 && q.rate >= 0.65) watch.push('Soru ' + no + ': sınıfın ' + pct(q.rate) + '\'i doğru yaptı, sen kaçırdın. Bilgi eksiğinden çok dikkat hatası olabilir.');
      if (!ok && !(q.pick >= 0)) watch.push('Soru ' + no + ' boş kaldı' + (q.rate >= 0.5 ? '; sınıfın çoğu bu soruyu yapabildi.' : '.'));
      if (!ok && q.pick >= 0 && q.opt && q.opt[q.pick] && d.nPart > 0 && q.opt[q.pick] / d.nPart >= 0.3 && q.rate < 0.65) watch.push('Soru ' + no + ': seçtiğin şık sınıfın ' + pct(q.opt[q.pick] / d.nPart) + '\'inin de tuzağı oldu; bu konuyu birlikte tekrar etmek faydalı.');
    });
    if (good.length) {
      var s2 = A.section('💪 Güçlü yönlerin'); var l2 = el('div', 'ins');
      good.slice(0, 5).forEach(function (t) { var r = el('div', 'ins-row'); r.appendChild(el('span', 'ii', '⭐')); r.appendChild(el('span', '', t)); l2.appendChild(r); });
      s2.appendChild(l2); c.appendChild(s2);
    } else if (S.ok === N && N) {
      var s2b = A.section('💪 Güçlü yönlerin'); s2b.appendChild(el('div', 'ins-row', 'Hepsini doğru yaptın, tebrikler! 🎉')); c.appendChild(s2b);
    }
    if (watch.length) {
      var s3 = A.section('⚠ Dikkat etmen gerekenler'); var l3 = el('div', 'ins');
      watch.slice(0, 6).forEach(function (t) { var r = el('div', 'ins-row'); r.appendChild(el('span', 'ii', '🔎')); r.appendChild(el('span', '', t)); l3.appendChild(r); });
      s3.appendChild(l3); c.appendChild(s3);
    }

    // Hız
    var my = [], cl = [], rushed = 0;
    d.qs.forEach(function (q) {
      if (has(q.mySec) && has(q.avgSec) && q.avgSec > 0) {
        my.push(q.mySec); cl.push(q.avgSec);
        if (q.pick !== q.correct && q.mySec < q.avgSec * 0.6) rushed++;
      }
    });
    if (my.length >= 2) {
      var mm = A.mean(my), cm = A.mean(cl);
      var s4 = A.section('⏱ Hızın', 'Soru başına ortalama süre, sınıfla karşılaştırma.');
      s4.appendChild(A.statGrid([[secTxt(mm), 'Senin ortalaman'], [secTxt(cm), 'Sınıf ortalaması']]));
      var sp = mm < cm * 0.8 ? 'Sınıftan daha hızlı cevap veriyorsun.' : mm > cm * 1.2 ? 'Sınıftan biraz daha yavaşsın; bu genelde daha dikkatli okuduğunu gösterir.' : 'Hızın sınıfla aynı seviyede.';
      s4.appendChild(el('p', 'desc', sp + (rushed ? ' Ama ' + rushed + ' soruda çok hızlı geçip yanlış yaptın; acele etmiş olabilirsin.' : '')));
      c.appendChild(s4);
    }

    // Öneri
    var tips = [];
    if (S.blank) tips.push('Boş bıraktığın ' + S.blank + ' soru için tahmin yürütmek bile çoğu zaman boş bırakmaktan iyidir.');
    if (T.k.n && T.k.ok < T.k.n) tips.push('Kolay soruları kaçırman puanını en çok düşüren şey. Cevaplamadan önce soruyu ve şıkları bir kez daha oku.');
    if (T.z.n && T.z.ok === T.z.n) tips.push('Zor soruların hepsini yaptın, konuları iyi biliyorsun. Hedefin dikkat hatalarını sıfırlamak olsun.');
    if (T.z.n && T.z.ok === 0 && S.ok < N) tips.push('Zor sorular bu seferlik kaçtı; öğretmeninle bu soruları konuşmak çok işe yarar.');
    if (!tips.length) tips.push(S.ok === N ? 'Aynı şekilde devam et!' : 'Yanlış yaptığın soruları "Soru Analizim" bölümünden tek tek incele.');
    var s5 = A.section('🎯 Sana özel öneri'); var l5 = el('div', 'ins');
    tips.forEach(function (t) { var r = el('div', 'ins-row'); r.appendChild(el('span', 'ii', '💡')); r.appendChild(el('span', '', t)); l5.appendChild(r); });
    s5.appendChild(l5); c.appendChild(s5);
    c.appendChild(el('p', 'hint', 'Bu sayfada sadece senin sonuçların ve sınıfın genel özeti var; diğer öğrencilerin sonuçları görünmez.'));
  }

  // ---------- Soru Analizim ----------
  function questions(host, d, back) {
    var c = shell(host, d, 'Soru Analizim', d.title || '', back), flt = 'all';
    var chips = el('div', 'ma-chips'), list = el('div', 'ma-list');
    [['all', 'Hepsi'], ['bad', '✖ Yanlış / boş'], ['ok', '✔ Doğru']].forEach(function (f) {
      var b = btn('ma-chip' + (f[0] === flt ? ' on' : ''), f[1], function () {
        flt = f[0]; chips.querySelectorAll('.ma-chip').forEach(function (x) { x.classList.remove('on'); }); b.classList.add('on'); draw();
      }); chips.appendChild(b);
    });
    c.appendChild(chips); c.appendChild(list);
    function draw() {
      list.innerHTML = ''; var n = 0;
      d.qs.forEach(function (q, idx) {
        var ok = q.pick === q.correct;
        if ((flt === 'ok' && !ok) || (flt === 'bad' && ok)) return;
        n++;
        var no = (q.i != null ? q.i : idx) + 1;
        var card = el('div', 'sd-q ' + (ok ? 'ok' : 'bad'));
        var head = el('div', 'res-head');
        head.appendChild(el('b', '', 'Soru ' + no));
        head.appendChild(el('span', 'res-mark', ok ? '✔ Doğru' : (q.pick >= 0 ? '✖ Yanlış' : '✖ Boş')));
        card.appendChild(head);
        if (has(q.rate)) {
          var df = A.diff(q.rate), dr = el('div', 'ma-diff');
          dr.appendChild(el('span', 'dtag ' + df.c, df.t));
          dr.appendChild(el('span', 'mut', 'Sınıfın ' + pct(q.rate) + '\'i doğru yaptı'));
          card.appendChild(dr);
        }
        card.appendChild(el('div', 'res-q', q.text));
        var opts = el('div', 'ma-opts');
        q.options.forEach(function (o, j) {
          var isPick = j === q.pick, isRight = j === q.correct;
          var r = el('div', 'ma-opt' + (isPick ? ' pick' : '') + (isRight ? ' right' : ''));
          var bub = el('span', 'bubble sm'); bub.appendChild(el('b', '', LET[j]));
          if (isPick && GR2.pencil) GR2.pencil(bub, no * 17 + j + 3, false);
          r.appendChild(bub);
          var mid = el('div', 'ma-mid'); mid.appendChild(el('span', 'opt-text', o));
          if (q.opt && d.nPart > 0 && typeof q.opt[j] === 'number') mid.appendChild(A.bar(q.opt[j] / d.nPart * 100, isRight ? 'good' : ''));
          r.appendChild(mid);
          var side = el('div', 'ma-side');
          if (q.opt && d.nPart > 0 && typeof q.opt[j] === 'number') side.appendChild(el('span', 'ma-pc', pct(q.opt[j] / d.nPart)));
          if (isPick) side.appendChild(el('span', 'tag', ok ? 'Sen ✔' : 'Sen ✖'));
          if (isRight && !isPick) side.appendChild(el('span', 'tag right-tag', '✔ Doğru'));
          r.appendChild(side);
          opts.appendChild(r);
        });
        card.appendChild(opts);
        var notes = [];
        if (!ok && q.pick >= 0 && q.opt && d.nPart > 0 && typeof q.opt[q.pick] === 'number') {
          var same = q.opt[q.pick] / d.nPart;
          notes.push(same >= 0.25 ? 'Seçtiğin ' + LET[q.pick] + ' şıkkı çok kişiyi yanıltmış (sınıfın ' + pct(same) + '\'i). Bu soruda yanılmak çok normal.' : 'Seçtiğin ' + LET[q.pick] + ' şıkkını sınıfın sadece ' + pct(same) + '\'i seçti; doğru cevap ' + LET[q.correct] + ' idi.');
        }
        if (!ok && !(q.pick >= 0)) notes.push('Bu soruyu işaretlemedin. Doğru cevap ' + LET[q.correct] + ' şıkkıydı.');
        if (ok && has(q.rate) && q.rate < 0.4) notes.push('Zor bir soruydu ve doğru yaptın. 👏');
        if (!ok && q.pick >= 0 && has(q.rate) && q.rate >= 0.65) notes.push('Çoğu kişi bu soruyu yaptı; bir daha okuyunca muhtemelen sen de bulursun.');
        if (has(q.mySec) && has(q.avgSec)) notes.push('Süren: ' + secTxt(q.mySec) + ' · sınıf ortalaması: ' + secTxt(q.avgSec) + '.');
        notes.forEach(function (t) { card.appendChild(el('div', 'sd-note', t)); });
        list.appendChild(card);
      });
      if (!n) list.appendChild(el('div', 'empty', flt === 'bad' ? 'Yanlış ya da boş sorun yok. 🎉' : 'Gösterilecek soru yok.'));
    }
    draw();
  }

  GR2.myAna = {
    individual: individual, questions: questions,
    // Sonuç ekranına eklenen iki düğme. host: ekranın bağlı olduğu kök, back: sonuç ekranını yeniden çizen fonksiyon
    buttons: function (host, d, back) {
      var bb = el('div', 'bigbtns');
      bb.appendChild(btn('bigbtn', '👤 Bireysel Analizim', function () { individual(host, d, back); }));
      bb.appendChild(btn('bigbtn', '❓ Soru Analizim', function () { questions(host, d, back); }));
      return bb;
    }
  };
})();
