// =====================================================
// GR2 - Ödev analizi (4. aşama) - sadece öğretmen
//   asg-analysis : önce ödev seçilir, sonra
//     - Öğrenci Analizi  : öğrenciler doğru sayısına göre (eşitlikte süreye göre) sıralanır,
//                          öğrenciye tıklayınca soru soru detay
//     - Soru Analizi     : her soru için istatistik, sıralama menüsü (yayın sırası / kolaydan zora / zordan kolaya),
//                          doğru ve yanlış yapanlar paneli, ilk ve son çözen
//
// Okunan veriler: attempts (aid == ödev), users (role == student), assignmentQuestions, assignmentKeys
// Not: Süresi dolmuş ama teslim edilmemiş çözümler, kayıtlı cevaplarıyla "bitmiş" sayılır.
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;
  var LET = 'ABCDEF';

  function tsMs(t) {
    if (t == null) return null;
    if (typeof t === 'number') return t;
    if (t.toMillis) return t.toMillis();
    return null;
  }
  function errCode(e) { return (e && (e.code || e.message)) || '?'; }
  function isPerm(e) { return e && (e.code === 'permission-denied' || /permission/i.test(e.message || '')); }
  function norm(a, n, fill) {
    var r = [];
    for (var i = 0; i < n; i++) r.push(a && typeof a[i] === 'number' ? a[i] : fill);
    return r;
  }
  function byName(a, b) { return a.ad.localeCompare(b.ad, 'tr'); }
  function btn(cls, text, fn) {
    var b = el('button', cls, text);
    b.type = 'button';
    if (fn) b.addEventListener('click', fn);
    return b;
  }
  // 754 sn -> "12 dk 34 sn"
  function fmtMS(sec) {
    sec = Math.max(0, Math.round(sec));
    var m = Math.floor(sec / 60), s = sec % 60;
    return m ? m + ' dk ' + (s < 10 ? '0' : '') + s + ' sn' : s + ' sn';
  }
  var A = GR2.ana;

  GR2.panels['asg-analysis'] = function (host, ctx) {
    var db = ctx.db;
    var alive = true, unsub = null, docClick = null;
    var items = [], loaded = false, listErr = '';
    var selId = null, data = null, view = 'pick';
    var qSort = 'order', openWho = {};

    function clearDoc() { if (docClick) { document.removeEventListener('click', docClick); docClick = null; } A.clearMenus(); }
    function destroy() {
      alive = false; clearDoc();
      if (unsub) { try { unsub(); } catch (e) {} }
      unsub = null;
    }

    // ---------- Ödev listesi (canlı) ----------
    unsub = db.collection('assignments').onSnapshot(function (qs) {
      var arr = [];
      qs.forEach(function (d) { var x = d.data(); x.id = d.id; if (x.status === 'published') arr.push(x); });
      arr.sort(function (a, b) { return (b.deadlineMs || 0) - (a.deadlineMs || 0); });
      items = arr; loaded = true; listErr = '';
      if (!alive) return;
      if (view === 'pick') renderPick();
      else if (view === 'overview') renderOverview();
    }, function (e) {
      loaded = true;
      listErr = isPerm(e) ? 'Erişim reddedildi. Güncel firestore.rules dosyasının Firebase\'de yayınlandığından emin ol.' : errCode(e);
      if (alive && view === 'pick') renderPick();
    });

    function curA() { return items.filter(function (x) { return x.id === selId; })[0]; }

    // ---------- Derin analiz (deepana.js) ----------
    var curDeep = null;
    function deepOf(res) {
      res.rows.forEach(function (r) { r.tm = r.spent; });
      curDeep = GR2.deep.compute(res.rows, res.qstats, curA().numQuestions);
      return curDeep;
    }
    function renderDeep() {
      view = 'deep';
      var a = curA(); if (!a) { renderPick(); return; }
      var res = compute(), D = deepOf(res);
      var c = newCard();
      c.appendChild(topBar('← Geri', renderOverview, '🧠 Derin Analiz', a.title + ' · ' + res.rows.length + ' öğrenci',
        btn('sbtn', '↻ Yenile', function () { refresh(renderDeep); })));
      GR2.deep.classPage(c, D, { label: 'Bu ödevde', onOpen: renderStudentDetail });
    }
    function endMs(a) { return a.deadlineMs + a.durationMin * 60000; }
    function statusOf(a) {
      var now = GR2.now();
      if (a.answersPublished) return { key: 'pub', text: 'Cevaplar yayınlandı' };
      if (now < a.deadlineMs) return { key: 'open', text: 'Açık' };
      if (now < endMs(a)) return { key: 'closing', text: 'Son denemeler sürüyor' };
      return { key: 'closed', text: 'Kapandı' };
    }

    // ---------- Veri yükleme ----------
    function loadData(id) {
      return Promise.all([
        db.collection('attempts').where('aid', '==', id).get(),
        db.collection('users').where('role', '==', 'student').get(),
        db.collection('assignmentQuestions').doc(id).get(),
        db.collection('assignmentKeys').doc(id).get()
      ]).then(function (r) {
        var attempts = {};
        r[0].forEach(function (d) {
          var x = d.data({ serverTimestamps: 'estimate' }) || {};
          attempts[x.uid] = {
            answers: x.answers || [], answerSec: x.answerSec || [], spentSec: x.spentSec || [],
            startedMs: tsMs(x.startedAt), submittedMs: tsMs(x.submittedAt), reason: x.submitReason || ''
          };
        });
        var students = [];
        r[1].forEach(function (d) { var x = d.data() || {}; students.push({ uid: d.id, ad: x.ad || '(adsız)' }); });
        students.sort(byName);
        data = {
          id: id, attempts: attempts, students: students,
          qs: r[2].exists ? (r[2].data().questions || []) : [],
          key: r[3].exists ? (r[3].data().correct || []) : []
        };
      });
    }

    // ---------- Hesaplamalar ----------
    function compute() {
      var a = curA(), d = data, n = a.numQuestions, k = a.numOptions;
      var durSec = a.durationMin * 60, now = GR2.now();
      var rows = [], inProg = [], absent = [];

      d.students.forEach(function (s) {
        var t = d.attempts[s.uid];
        if (!t) { absent.push(s); return; }
        var finished = !!t.submittedMs || now >= t.startedMs + durSec * 1000 + 30000;
        if (!finished) { inProg.push(s); return; }
        var ans = norm(t.answers, n, -1), sec = norm(t.answerSec, n, 0), spent = norm(t.spentSec, n, 0);
        var ok = ans.map(function (x, i) { return x >= 0 && x === d.key[i]; });
        var total = t.submittedMs
          ? Math.max(0, Math.min(durSec, Math.round((t.submittedMs - t.startedMs) / 1000)))
          : durSec;
        rows.push({
          uid: s.uid, ad: s.ad, ans: ans, pick: ans, sec: sec, spent: spent, ok: ok,
          correct: ok.filter(Boolean).length, total: total,
          manual: !!t.submittedMs && t.reason === 'manual'
        });
      });
      // Önce doğru sayısı, eşitlikte daha kısa süre, sonra isim
      rows.sort(function (x, y) { return (y.correct - x.correct) || (x.total - y.total) || byName(x, y); });

      var qstats = d.qs.map(function (q, i) {
        var dist = [], j;
        for (j = 0; j < k; j++) dist.push(0);
        var blank = 0, list = [];
        rows.forEach(function (r) {
          var pick = r.ans[i];
          if (pick >= 0 && pick < k) dist[pick]++; else blank++;
          list.push({ uid: r.uid, ad: r.ad, ok: r.ok[i], pick: pick, sec: r.sec[i], spent: r.spent[i] });
        });
        function bySec(x, y) { return (x.sec - y.sec) || byName(x, y); }
        var answered = list.filter(function (x) { return x.pick >= 0; }).sort(bySec);
        var okList = list.filter(function (x) { return x.ok; }).sort(bySec);
        var badAnswered = list.filter(function (x) { return !x.ok && x.pick >= 0; }).sort(bySec);
        var badBlank = list.filter(function (x) { return !x.ok && x.pick < 0; }).sort(byName);
        var spentArr = list.filter(function (x) { return x.pick >= 0; }).map(function (x) { return x.spent; });
        var wrongTop = null;
        dist.forEach(function (c, j) { if (j !== d.key[i] && c > 0 && (!wrongTop || c > wrongTop.c)) wrongTop = { j: j, c: c }; });
        return {
          i: i, q: q, correctIdx: d.key[i], dist: dist, blank: blank, avgSpent: A.mean(spentArr), wrongTop: wrongTop,
          nOk: okList.length, nBad: list.length - okList.length,
          rate: rows.length ? okList.length / rows.length : 0,
          okList: okList, badList: badAnswered.concat(badBlank),
          first: answered[0], last: answered[answered.length - 1], answeredCount: answered.length
        };
      });
      return { rows: rows, inProg: inProg, absent: absent, qstats: qstats };
    }

    // ---------- Ortak parçalar ----------
    function topBar(label, backFn, title, sub, extra) {
      var top = el('div', 'card-top');
      top.appendChild(btn('sbtn', label, backFn));
      var t = el('div', 'card-top-t');
      t.appendChild(el('h2', 'neon-italic y', title));
      if (sub) t.appendChild(el('div', 'steps', sub));
      top.appendChild(t);
      if (extra) top.appendChild(extra);
      return top;
    }
    function newCard() { clearDoc(); host.innerHTML = ''; window.scrollTo(0, 0); var c = el('div', 'card'); host.appendChild(c); return c; }
    function refresh(then) {
      var id = selId;
      var c = newCard();
      c.appendChild(el('div', 'empty', 'Analiz yükleniyor…'));
      loadData(id).then(function () { if (alive && selId === id) then(); }).catch(function (e) { if (alive && selId === id) showError(e, function () { refresh(then); }); });
    }
    function showError(e, retry) {
      var c = newCard();
      c.appendChild(el('h2', 'neon-italic r', 'Yüklenemedi'));
      c.appendChild(el('p', 'err', isPerm(e)
        ? 'Erişim reddedildi. Güncel firestore.rules dosyasının Firebase\'de yayınlandığından emin ol.'
        : 'Hata: ' + errCode(e)));
      var row = el('div', 'modal-actions');
      row.appendChild(btn('btn ghost', '← Ödevler', function () { selId = null; renderPick(); }));
      row.appendChild(btn('btn', 'Tekrar dene', retry));
      c.appendChild(row);
    }

    // ---------- 1) Ödev seçimi ----------
    function renderPick() {
      view = 'pick';
      var c = newCard();
      c.appendChild(el('h2', 'neon-italic y', 'Ödev Analizi'));
      c.appendChild(el('p', 'desc', 'Yayınlanmış bir ödev seç. Öğrenci analizi ve soru analizi, seçtikten sonra açılır.'));
      if (listErr) c.appendChild(el('p', 'err', listErr));
      if (!loaded) c.appendChild(el('div', 'empty', 'Yükleniyor…'));
      else if (!items.length && !listErr) c.appendChild(el('div', 'empty', 'Henüz yayınlanmış ödev yok.'));
      items.forEach(function (a) {
        var st = statusOf(a);
        var b = el('button', 'acard pick-card'); b.type = 'button';
        var top = el('div', 'arow-title');
        top.appendChild(el('span', '', a.title));
        top.appendChild(el('span', 'bdg st-' + st.key, st.text));
        b.appendChild(top);
        b.appendChild(el('div', 'arow-meta', a.numQuestions + ' soru · ' + a.durationMin + ' dk · son giriş ' + GR2.fmtKktc(a.deadlineMs)));
        b.addEventListener('click', function () { choose(a.id); });
        c.appendChild(b);
      });
    }

    function choose(id) {
      selId = id; data = null; qSort = 'order'; openWho = {};
      refresh(renderOverview);
    }

    // ---------- 2) Genel özet ----------
    function exportCsv(a, res) {
      var n = a.numQuestions, hdr = ['Sıra', 'Ad Soyad', 'Doğru', 'Yanlış', 'Boş', 'Toplam süre (sn)', 'Bitiş'];
      for (var q = 1; q <= n; q++) hdr.push('S' + q);
      var lines = res.rows.map(function (r, i) {
        var blank = r.ans.filter(function (x) { return x < 0; }).length;
        var cells = r.ans.map(function (p, qi) { return r.ok[qi] ? 'D' : (p < 0 ? 'Boş' : 'Y (' + LET[p] + ')'); });
        return [i + 1, r.ad, r.correct, n - r.correct - blank, blank, r.total, r.manual ? 'Teslim etti' : 'Süresi doldu'].concat(cells);
      });
      res.inProg.forEach(function (s) { lines.push(['', s.ad, '', '', '', '', 'Hâlâ çözüyor']); });
      res.absent.forEach(function (s) { lines.push(['', s.ad, '', '', '', '', 'Girmedi']); });
      A.csv(A.fname(a.title) + '-odev-analizi.csv', hdr, lines);
    }

    // Öğrencinin "Geçmiş Ödevlerim" ekranı için sınıf istatistiği (cevaplar yayınlanınca)
    var syncedP = {};
    function syncPublic(a, res) {
      var key = a.id + ':' + res.rows.length;
      if (!a.answersPublished || syncedP[key] || !data || !data.qs.length) return;
      syncedP[key] = true;
      var rates = data.qs.map(function (q, i) { var s = res.qstats.filter(function (x) { return x.i === i; })[0]; return s ? Math.round(s.rate * 1000) / 1000 : -1; });
      var dist = []; for (var j = 0; j <= data.qs.length; j++) dist.push(0);
      res.rows.forEach(function (r) { dist[r.correct]++; });
      var opt = data.qs.map(function (q, i) { var s = res.qstats.filter(function (x) { return x.i === i; })[0]; return s ? s.dist : []; });
      var avgSec = data.qs.map(function (q, i) { var s = res.qstats.filter(function (x) { return x.i === i; })[0]; return s && s.avgSpent != null ? Math.round(s.avgSpent * 10) / 10 : -1; });
      db.collection('assignmentPublic').doc(a.id).set({ numQuestions: data.qs.length, rates: rates, opt: opt, avgSec: avgSec, nPart: res.rows.length, scoreDist: dist }).catch(function () {});
    }

    function renderOverview() {
      view = 'overview';
      var a = curA();
      if (!a) { renderPick(); return; }
      var res = compute(), now = GR2.now(), n = a.numQuestions, rows = res.rows;
      syncPublic(a, res);
      var c = newCard();
      var rf = btn('sbtn', '↻ Yenile', function () { refresh(renderOverview); });
      c.appendChild(topBar('← Ödevler', function () { selId = null; data = null; renderPick(); }, a.title,
        n + ' soru · ' + a.durationMin + ' dk · son giriş ' + GR2.fmtKktc(a.deadlineMs), rf));

      var st = statusOf(a);
      var line = el('div', 'arow-title');
      line.appendChild(el('span', 'bdg st-' + st.key, st.text));
      c.appendChild(line);
      if (now < endMs(a)) {
        c.appendChild(el('div', 'notice warn', 'Bu ödev hâlâ sürüyor. Rakamlar şu zamana kadar değişebilir: ' + GR2.fmtKktc(endMs(a)) + ' (KKTC saati). Güncellemek için Yenile\'ye bas.'));
      }

      var sc = rows.map(function (r) { return r.correct; }), tm = rows.map(function (r) { return r.total; });
      var total = data.students.length;
      c.appendChild(A.statGrid([
        [rows.length + ' / ' + total, 'Bitirdi'],
        [String(res.inProg.length), 'Hâlâ çözüyor'],
        [String(res.absent.length), 'Girmedi'],
        [total ? '%' + Math.round((rows.length + res.inProg.length) / total * 100) : '—', 'Katılım oranı']
      ]));
      if (rows.length) {
        var sd = A.sd(sc);
        c.appendChild(A.statGrid([
          [A.r1(A.mean(sc)) + ' / ' + n, 'Ortalama puan'],
          [A.r1(A.median(sc)) + ' / ' + n, 'Ortanca puan'],
          [Math.max.apply(null, sc) + ' / ' + n, 'En yüksek'],
          [Math.min.apply(null, sc) + ' / ' + n, 'En düşük'],
          [fmtMS(A.mean(tm)), 'Ortalama süre'],
          [sd == null ? '—' : A.r1(sd), 'Standart sapma']
        ]));

        var s1 = A.section('🏆 İlk üç', 'Önce doğru sayısı, eşitlikte daha kısa süre.');
        s1.appendChild(A.podium(rows, n, fmtMS, renderStudentDetail));
        c.appendChild(s1);

        var s2 = A.section('📊 Puan dağılımı', 'Sütunların üstündeki sayı, o puanı alan öğrenci sayısıdır.');
        s2.appendChild(A.histogram(sc, n));
        c.appendChild(s2);

        var s3 = A.section('💡 Öne çıkanlar');
        var ins = el('div', 'ins');
        A.insights(res, n).forEach(function (x) {
          var r = el('div', 'ins-row'); r.appendChild(el('span', 'ii', x[0])); r.appendChild(el('span', '', x[1])); ins.appendChild(r);
        });
        s3.appendChild(ins); c.appendChild(s3);
      }

      var bb = el('div', 'bigbtns');
      bb.appendChild(btn('bigbtn', '👤 Öğrenci Analizi', function () { renderStudents(); }));
      bb.appendChild(btn('bigbtn', '❓ Soru Analizi', function () { renderQuestions(); }));
      bb.appendChild(btn('bigbtn', '🧠 Derin Analiz', function () { renderDeep(); }));
      bb.appendChild(btn('bigbtn', '🗂️ Genel Tablo', function () { renderMatrix(); }));
      c.appendChild(bb);
      if (rows.length || res.absent.length) {
        var ex = el('div', 'exp-row');
        ex.appendChild(btn('sbtn', '⬇ Excel (CSV) olarak indir', function () { exportCsv(a, res); }));
        c.appendChild(ex);
      }

      // Cevapları yayınla (süre tamamen bitince)
      if (!a.answersPublished) {
        var box = el('div', 'pub-box');
        if (now >= endMs(a)) {
          box.appendChild(el('p', 'desc', 'Ödev bitti. Öğrenciler, sen cevapları yayınlayınca sonuçlarını görebilir.'));
          var pb = btn('btn inline', 'Cevapları yayınla', function () {
            GR2.confirm({
              title: 'Cevaplar yayınlansın mı?',
              text: 'Öğrenciler hangi soruları doğru, hangilerini yanlış yaptığını görecek. Bu işlem geri alınamaz.',
              ok: 'Cevapları yayınla', cancel: 'Vazgeç'
            }).then(function (yes) {
              if (!yes) return;
              pb.disabled = true;
              db.collection('assignments').doc(a.id).update({
                answersPublished: true,
                answersPublishedAt: firebase.firestore.FieldValue.serverTimestamp()
              }).then(function () { ctx.toast('Cevaplar yayınlandı.'); try { var a2 = curA(); a2.answersPublished = true; syncPublic(a2, compute()); } catch (e) {} })
                .catch(function (e) { pb.disabled = false; ctx.toast('Yayınlanamadı: ' + (isPerm(e) ? 'erişim reddedildi' : errCode(e))); });
            });
          });
          box.appendChild(pb);
        } else {
          box.appendChild(el('p', 'desc', 'Cevaplar şu zamandan sonra yayınlanabilir: ' + GR2.fmtKktc(endMs(a)) + ' (KKTC saati).'));
        }
        c.appendChild(box);
      }
    }

    // ---------- 3) Öğrenci analizi ----------
    var listState = { q: '', sort: 'rank', filter: 'all' };

    function renderStudents() {
      view = 'students';
      var a = curA(); if (!a) { renderPick(); return; }
      var res = compute();
      var c = newCard();
      c.appendChild(topBar('← Geri', renderOverview, 'Öğrenci Analizi',
        a.title + ' · doğru sayısına, eşitlikte süreye göre sıralı',
        btn('sbtn', '↻ Yenile', function () { refresh(renderStudents); })));
      if (!res.rows.length && !res.inProg.length && !res.absent.length) c.appendChild(el('div', 'empty', 'Henüz öğrenci yok.'));
      A.studentList(c, {
        rows: res.rows, n: a.numQuestions, fmtT: fmtMS, onOpen: renderStudentDetail, state: listState, absentLabel: 'Girmeyenler',
        groups: [
          { key: 'inprog', title: 'Hâlâ çözüyor', label: 'Çözüyor', rk: '…', students: res.inProg },
          { key: 'absent', title: 'Girmedi', label: 'Girmedi', rk: '–', students: res.absent }
        ]
      });
    }

    function cmpRow(label, pct, val, cls) {
      var r = el('div', 'cmp-row');
      r.appendChild(el('span', 'cl', label));
      r.appendChild(A.bar(pct, cls));
      r.appendChild(el('span', 'cv', val));
      return r;
    }

    function renderStudentDetail(uid) {
      view = 'student';
      var a = curA(); if (!a) { renderPick(); return; }
      var res = compute(), idx = -1;
      res.rows.forEach(function (r, i) { if (r.uid === uid) idx = i; });
      if (idx < 0) { renderStudents(); return; }
      var r = res.rows[idx], d = data, n = a.numQuestions, rows = res.rows;
      var c = newCard();
      var tbar = topBar('← Öğrenciler', renderStudents, r.ad, a.title);
      tbar.insertBefore(GR2.avatar(r.uid, r.ad, 's64 zoom'), tbar.querySelector('.card-top-t'));
      tbar.classList.add('has-av');
      c.appendChild(tbar);

      var blank = r.ans.filter(function (x) { return x < 0; }).length;
      c.appendChild(A.statGrid([
        [r.correct + ' / ' + n, 'Puan'],
        [fmtMS(r.total), 'Toplam süre'],
        [(idx + 1) + '. / ' + rows.length, 'Sıralama'],
        [r.manual ? 'Teslim etti' : 'Süresi doldu', 'Bitiş']
      ]));
      c.appendChild(A.statGrid([
        [String(r.correct), 'Doğru'], [String(n - r.correct - blank), 'Yanlış'], [String(blank), 'Boş']
      ]));

      // Sınıfla karşılaştırma
      var avgC = A.mean(rows.map(function (x) { return x.correct; })), avgT = A.mean(rows.map(function (x) { return x.total; }));
      var cmp = el('div', 'cmp');
      cmp.appendChild(cmpRow('Öğrenci', r.correct / n * 100, r.correct + ' / ' + n, r.correct / n >= 0.7 ? 'good' : r.correct / n >= 0.5 ? 'mid' : 'risk'));
      cmp.appendChild(cmpRow('Sınıf ortalaması', avgC / n * 100, A.r1(avgC) + ' / ' + n, ''));
      cmp.appendChild(cmpRow('Süre (öğrenci)', Math.min(100, r.total / (a.durationMin * 60) * 100), fmtMS(r.total), ''));
      cmp.appendChild(cmpRow('Süre (sınıf)', Math.min(100, avgT / (a.durationMin * 60) * 100), fmtMS(avgT), ''));
      c.appendChild(cmp);
      if (rows.length > 1) {
        var beat = rows.filter(function (x) { return x.correct < r.correct; }).length;
        c.appendChild(el('p', 'sd-note', 'Bu öğrenci, bitiren öğrencilerin %' + Math.round(beat / (rows.length - 1) * 100) + '\'inden daha yüksek puan aldı.'));
      }

      // Önceki / sonraki öğrenci
      var nav = el('div', 'nav-row');
      nav.appendChild(idx > 0 ? btn('sbtn', '‹ ' + rows[idx - 1].ad, function () { renderStudentDetail(rows[idx - 1].uid); }) : el('span'));
      nav.appendChild(idx < rows.length - 1 ? btn('sbtn', rows[idx + 1].ad + ' ›', function () { renderStudentDetail(rows[idx + 1].uid); }) : el('span'));
      c.appendChild(nav);
      deepOf(res); GR2.deep.studentBlock(c, curDeep, uid);

      d.qs.forEach(function (q, i) {
        var pick = r.ans[i], ok = r.ok[i], right = d.key[i], qs = res.qstats[i];
        var qc = el('div', 'sd-q ' + (ok ? 'ok' : 'bad'));
        var head = el('div', 'res-head');
        head.appendChild(el('b', '', 'Soru ' + (i + 1)));
        head.appendChild(el('span', 'res-mark', ok ? '✔ Doğru' : (pick < 0 ? '✖ Cevap yok' : '✖ Yanlış')));
        qc.appendChild(head);
        qc.appendChild(el('div', 'res-q', q.text));
        var opts = el('div', 'sd-opts');
        q.options.forEach(function (o, j) {
          var isPick = j === pick, isRight = j === right;
          var row = el('div', 'sd-opt' + (isPick ? ' pick' : '') + (isRight ? ' right' : ''));
          var bub = el('span', 'bubble sm');
          bub.appendChild(el('b', '', LET[j]));
          if (isPick) GR2.pencil(bub, i * 17 + j + 3, false);
          row.appendChild(bub);
          row.appendChild(el('span', 'opt-text', o));
          if (isPick) row.appendChild(el('span', 'tag', ok ? 'Öğrencinin cevabı ✔' : 'Öğrencinin cevabı ✖'));
          if (isRight && !isPick) row.appendChild(el('span', 'tag right-tag', '✔ Doğru cevap'));
          opts.appendChild(row);
        });
        qc.appendChild(opts);
        var meta = '⏱ Bu soruda geçirilen süre: ' + fmtMS(r.spent[i]) + (pick >= 0 ? ' · Cevap anı: ' + fmtMS(r.sec[i]) + ' (sınavın başından)' : '');
        qc.appendChild(el('div', 'sd-meta', meta));
        var note = 'Sınıfın %' + Math.round(qs.rate * 100) + '\'i bu soruyu doğru yaptı';
        if (pick >= 0 && !ok) note += ' · Bu şıkkı (' + LET[pick] + ') seçen: ' + qs.dist[pick] + ' öğrenci';
        if (ok && qs.rate < 0.4) note += ' · ⭐ Zor bir soruyu doğru yaptı';
        if (!ok && qs.rate >= 0.8) note += ' · ⚠ Çoğu öğrencinin doğru yaptığı bir soru';
        qc.appendChild(el('div', 'sd-note', note + '.'));
        c.appendChild(qc);
      });
    }

    // ---------- Genel tablo ----------
    function renderMatrix() {
      view = 'matrix';
      var a = curA(); if (!a) { renderPick(); return; }
      var res = compute();
      var c = newCard();
      c.appendChild(topBar('← Geri', renderOverview, 'Genel Tablo', a.title + ' · satırlar sıralamaya göre; isme dokununca öğrenci detayı açılır'));
      if (!res.rows.length) { c.appendChild(el('div', 'empty', 'Henüz bitiren yok.')); return; }
      c.appendChild(el('p', 'hint', '✔ doğru · ✖ yanlış · · boş. Alttaki satır, her sorunun doğru oranıdır.'));
      c.appendChild(A.matrix(res.rows, res.qstats, renderStudentDetail));
    }

    // ---------- 4) Soru analizi ----------
    var SORTS = [['order', 'Soru sırası'], ['easy', 'Kolaydan zora'], ['hard', 'Zordan kolaya'], ['slow', 'En çok süre alan'], ['blank', 'En çok boş bırakılan']];

    function renderQuestions() {
      view = 'questions';
      var a = curA(); if (!a) { renderPick(); return; }
      var res = compute();
      var c = newCard();
      deepOf(res);
      var wrap = A.menu('Sırala', SORTS, qSort, function (k) { qSort = k; renderQuestions(); });
      c.appendChild(topBar('← Geri', renderOverview, 'Soru Analizi',
        a.title + ' · ' + res.rows.length + ' öğrenci bitirdi', wrap));

      if (!res.rows.length) { c.appendChild(el('div', 'empty', 'Henüz bitiren yok.')); return; }

      var list = res.qstats.slice();
      if (qSort === 'easy') list.sort(function (x, y) { return (y.rate - x.rate) || (x.i - y.i); });
      if (qSort === 'hard') list.sort(function (x, y) { return (x.rate - y.rate) || (x.i - y.i); });
      if (qSort === 'slow') list.sort(function (x, y) { return ((y.avgSpent || 0) - (x.avgSpent || 0)) || (x.i - y.i); });
      if (qSort === 'blank') list.sort(function (x, y) { return (y.blank - x.blank) || (x.i - y.i); });
      c.appendChild(el('p', 'desc', 'Zorluk, soruyu kaç öğrencinin doğru yaptığına göre belirlenir: doğru sayısı arttıkça soru kolaylaşır.'));
      list.forEach(function (s) { c.appendChild(qCard(s)); });
    }

    function whoLine(title, p) {
      var ln = el('div', 'qa-who');
      ln.appendChild(el('span', 'qa-who-t', title));
      if (!p) { ln.appendChild(el('span', 'mut', '—')); return ln; }
      ln.appendChild(el('b', '', p.ad));
      ln.appendChild(el('span', p.ok ? 'tick' : 'cross', p.ok ? '✔' : '✖'));
      ln.appendChild(el('span', 'mut', fmtMS(p.sec)));
      return ln;
    }

    function qCard(s) {
      var q = s.q, a = curA();
      var c = el('div', 'qa');
      var head = el('div', 'qa-head');
      head.appendChild(el('span', 'qa-no', 'S' + (s.i + 1)));
      var df = A.diff(s.rate);
      head.appendChild(el('span', 'dtag ' + df.c, df.t));
      head.appendChild(el('span', 'qa-rate', '%' + Math.round(s.rate * 100) + ' doğru'));
      c.appendChild(head);
      c.appendChild(el('div', 'res-q', q.text));
      c.appendChild(el('div', 'qa-ans', 'Doğru cevap: ' + LET[s.correctIdx] + ') ' + (q.options[s.correctIdx] || '')));

      var tot = Math.max(1, s.nOk + s.nBad);
      var dist = el('div', 'cmp');
      s.dist.forEach(function (cnt, j) {
        var pc = cnt / tot * 100;
        dist.appendChild(cmpRow(LET[j] + (j === s.correctIdx ? ' ✔' : ''), pc, cnt + ' (%' + Math.round(pc) + ')', j === s.correctIdx ? 'good' : 'risk'));
      });
      if (s.blank) dist.appendChild(cmpRow('Boş', s.blank / tot * 100, String(s.blank), ''));
      c.appendChild(dist);
      var info = [];
      if (s.wrongTop) info.push('En çok seçilen yanlış şık: ' + LET[s.wrongTop.j] + ' (' + s.wrongTop.c + ' öğrenci)');
      if (s.avgSpent) info.push('Ortalama süre: ' + fmtMS(s.avgSpent));
      if (info.length) c.appendChild(el('div', 'sd-note', info.join(' · ') + '.'));

      c.appendChild(whoLine('İlk cevaplayan', s.first));
      c.appendChild(whoLine('Son cevaplayan', s.answeredCount ? s.last : null));
      if (curDeep) GR2.deep.questionBlock(c, curDeep, s.i);

      var btns = el('div', 'qa-btns');
      var slotOk = el('div'), slotBad = el('div');
      var bOk = btn('sbtn', '✔ Doğru yapanlar (' + s.nOk + ')', null);
      var bBad = btn('sbtn', '✖ Yanlış yapanlar (' + s.nBad + ')', null);
      btns.appendChild(bOk); btns.appendChild(bBad);
      c.appendChild(btns); c.appendChild(slotOk); c.appendChild(slotBad);

      function panelFor(kind) {
        var isOk = kind === 'ok', list = isOk ? s.okList : s.badList;
        var p = el('div', 'who-panel ' + (isOk ? 'ok' : 'bad'));
        var h = el('div', 'who-head');
        h.appendChild(el('b', '', (isOk ? '✔ Doğru' : '✖ Yanlış') + ' · S' + (s.i + 1) + ' · cevap anına göre sıralı'));
        h.appendChild(btn('who-x', '✖', function () { toggle(kind); }));
        p.appendChild(h);
        if (!list.length) p.appendChild(el('div', 'mut', 'Kimse yok.'));
        list.forEach(function (x, i) {
          var r = el('div', 'who-row');
          r.appendChild(el('span', 'rk', String(i + 1)));
          r.appendChild(GR2.avatar(x.uid, x.ad, 's28'));
          r.appendChild(el('span', 'nm', x.ad));
          r.appendChild(el('span', 'tm', x.pick < 0 ? 'Cevap yok' : 'cevap anı ' + fmtMS(x.sec) + ' · harcanan ' + fmtMS(x.spent)));
          p.appendChild(r);
        });
        return p;
      }
      function toggle(kind) {
        var key = s.i + ':' + kind, slot = kind === 'ok' ? slotOk : slotBad, b = kind === 'ok' ? bOk : bBad;
        slot.innerHTML = '';
        if (openWho[key]) { delete openWho[key]; b.classList.remove('on'); }
        else { openWho[key] = true; b.classList.add('on'); slot.appendChild(panelFor(kind)); }
      }
      bOk.addEventListener('click', function () { toggle('ok'); });
      bBad.addEventListener('click', function () { toggle('bad'); });
      // Sıralama değişince açık paneller kapanmasın
      ['ok', 'bad'].forEach(function (kind) {
        if (openWho[s.i + ':' + kind]) { delete openWho[s.i + ':' + kind]; toggle(kind); }
      });
      return c;
    }

    renderPick();
    return { destroy: destroy };
  };
})();
