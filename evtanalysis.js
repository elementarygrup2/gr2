// =====================================================
// GR2 - Kısa etkinlik analizi (5. aşama) - sadece öğretmen
//   asg-analysis : önce ödev seçilir, sonra
//     - Student Analysis : öğrenciler doğru sayısına göre (eşitlikte süreye göre) sıralanır,
//                          öğrenciye tıklayınca soru soru detay
//     - Question Analysis: her soru için istatistik, sıralama menüsü (yayın sırası / kolaydan zora / zordan kolaya),
//                          doğru ve yanlış yapanlar paneli, ilk ve son çözen
//
// Okunan veriler: eventAnswers (eid == etkinlik), users (role == student), eventContent, events
// Not: Süresi dolmuş ama teslim edilmemiş çözümler, kayıtlı cevaplarıyla "bitmiş" sayılır.
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;
  var LET = 'ABCDE';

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
  function fmtS(sec) { return (Math.round(sec * 10) / 10) + ' sn'; }
  var A = GR2.ana;

  GR2.panels['evt-analysis'] = function (host, ctx) {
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
    unsub = db.collection('events').onSnapshot(function (qs) {
      var arr = [];
      qs.forEach(function (d) { var x = d.data(); x.id = d.id; if (x.status === 'ended') arr.push(x); });
      arr.sort(function (a, b) { return (tsMs(b.endedAt) || 0) - (tsMs(a.endedAt) || 0); });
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
      res.rows.forEach(function (r) { r.tm = r.rt; });
      curDeep = GR2.deep.compute(res.rows, res.qstats, res.asked);
      return curDeep;
    }
    function renderDeep() {
      view = 'deep';
      var a = curA(); if (!a) { renderPick(); return; }
      var res = compute(), D = deepOf(res);
      var c = newCard();
      c.appendChild(topBar('← Geri', renderOverview, '🧠 Derin Analiz', a.title + ' · ' + res.rows.length + ' öğrenci',
        btn('sbtn', '↻ Yenile', function () { refresh(renderDeep); })));
      GR2.deep.classPage(c, D, { label: 'Bu etkinlikte', onOpen: renderStudentDetail });
    }
    // ---------- Veri yükleme ----------
    function loadData(id) {
      return Promise.all([
        db.collection('eventAnswers').where('eid', '==', id).get(),
        db.collection('users').where('role', '==', 'student').get(),
        db.collection('eventContent').doc(id).get(),
        db.collection('events').doc(id).get()
      ]).then(function (r) {
        var ans = {};
        r[0].forEach(function (d) {
          var x = d.data({ serverTimestamps: 'estimate' }) || {};
          (ans[x.uid] = ans[x.uid] || {})[x.q] = { pick: x.pick, atMs: tsMs(x.at) };
        });
        var students = [];
        r[1].forEach(function (d) { var x = d.data() || {}; students.push({ uid: d.id, ad: x.ad || '(adsız)' }); });
        students.sort(byName);
        var ev = r[3].exists ? r[3].data() : {};
        data = {
          id: id, ans: ans, students: students, ev: ev,
          qs: r[2].exists ? (r[2].data().questions || []) : []
        };
      });
    }

    // ---------- Hesaplamalar ----------
    function compute() {
      var d = data, ev = d.ev, k = ev.numOptions, qStarts = ev.qStarts || {};
      var asked = [], i;
      for (i = 0; i < ev.numQuestions; i++) if (qStarts[i] != null) asked.push(i);
      var rows = [], absent = [];
      function limit(i) { return (ev.limits && ev.limits[i]) || ev.defaultSec || 20; }

      d.students.forEach(function (s) {
        var mine = d.ans[s.uid];
        var any = mine && asked.some(function (q) { return mine[q]; });
        if (!any) { absent.push(s); return; }
        var pick = [], rt = [], ok = [], total = 0;
        for (var q = 0; q < ev.numQuestions; q++) {
          var a = mine[q], isAsked = qStarts[q] != null;
          if (!isAsked) { pick.push(-1); rt.push(0); ok.push(false); continue; }
          if (a && typeof a.pick === 'number') {
            var t = Math.min(limit(q), Math.max(0, ((a.atMs || qStarts[q]) - qStarts[q]) / 1000));
            pick.push(a.pick); rt.push(t); ok.push(a.pick === d.qs[q].correct); total += t;
          } else { pick.push(-1); rt.push(limit(q)); ok.push(false); total += limit(q); }
        }
        rows.push({ uid: s.uid, ad: s.ad, pick: pick, rt: rt, ok: ok, correct: ok.filter(Boolean).length, total: Math.round(total * 100) / 100 });
      });
      rows.sort(function (x, y) { return (y.correct - x.correct) || (x.total - y.total) || byName(x, y); });

      var qstats = asked.map(function (i) {
        var dist = [], j;
        for (j = 0; j < k; j++) dist.push(0);
        var blank = 0, list = [];
        rows.forEach(function (r) {
          var p = r.pick[i];
          if (p >= 0 && p < k) dist[p]++; else blank++;
          list.push({ uid: r.uid, ad: r.ad, ok: r.ok[i], pick: p, sec: r.rt[i] });
        });
        function bySec(x, y) { return (x.sec - y.sec) || byName(x, y); }
        var answered = list.filter(function (x) { return x.pick >= 0; }).sort(bySec);
        var okList = list.filter(function (x) { return x.ok; }).sort(bySec);
        var badAnswered = list.filter(function (x) { return !x.ok && x.pick >= 0; }).sort(bySec);
        var badBlank = list.filter(function (x) { return !x.ok && x.pick < 0; }).sort(byName);
        var wrongTop = null;
        dist.forEach(function (c, j) { if (j !== d.qs[i].correct && c > 0 && (!wrongTop || c > wrongTop.c)) wrongTop = { j: j, c: c }; });
        return {
          i: i, q: d.qs[i], correctIdx: d.qs[i].correct, dist: dist, blank: blank,
          avgSpent: A.mean(answered.map(function (x) { return x.sec; })), wrongTop: wrongTop,
          nOk: okList.length, nBad: list.length - okList.length,
          rate: rows.length ? okList.length / rows.length : 0,
          okList: okList, badList: badAnswered.concat(badBlank),
          first: answered[0], last: answered[answered.length - 1], answeredCount: answered.length
        };
      });
      return { rows: rows, absent: absent, qstats: qstats, asked: asked.length };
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
      row.appendChild(btn('btn ghost', '← Etkinlikler', function () { selId = null; renderPick(); }));
      row.appendChild(btn('btn', 'Tekrar dene', retry));
      c.appendChild(row);
    }

    // ---------- Etkinliği (cevapları ve analiziyle) sil ----------
    var deleting = false;
    function removeEvent(a, after) {
      GR2.confirm({
        title: 'Etkinlik ve analizi silinsin mi?',
        text: '"' + (a.title || 'Başlıksız') + '" etkinliği, tüm öğrenci cevapları ve analiziyle birlikte kalıcı olarak silinecek. Bu işlem geri alınamaz.',
        ok: 'Sil', cancel: 'Vazgeç', danger: true
      }).then(function (yes) {
        if (!yes || deleting) return;
        deleting = true;
        db.collection('eventAnswers').where('eid', '==', a.id).get().then(function (qs) {
          var docs = []; qs.forEach(function (d) { docs.push(d.ref); });
          var p = Promise.resolve();
          for (var i = 0; i < docs.length; i += 400) (function (ch) {
            p = p.then(function () { var b = db.batch(); ch.forEach(function (r) { b.delete(r); }); return b.commit(); });
          })(docs.slice(i, i + 400));
          return p;
        }).then(function () {
          var b = db.batch();
          b.delete(db.collection('eventContent').doc(a.id));
          b.delete(db.collection('events').doc(a.id));
          return b.commit();
        }).then(function () {
          ctx.toast('Etkinlik ve analizi silindi.');
          if (selId === a.id) { selId = null; data = null; }
          if (alive && after) after();
        }).catch(function (e) { ctx.toast('Silinemedi: ' + (isPerm(e) ? 'erişim reddedildi' : errCode(e))); })
          .then(function () { deleting = false; });
      });
    }

    // ---------- 1) Etkinlik seçimi ----------
    function renderPick() {
      view = 'pick';
      var c = newCard();
      c.appendChild(el('h2', 'neon-italic y', 'Kısa Etkinlik Analizi'));
      c.appendChild(el('p', 'desc', 'Bitmiş bir etkinlik seç. Bu analizi sadece öğretmenler görebilir.'));
      if (listErr) c.appendChild(el('p', 'err', listErr));
      if (!loaded) c.appendChild(el('div', 'empty', 'Yükleniyor…'));
      else if (!items.length && !listErr) c.appendChild(el('div', 'empty', 'Henüz biten etkinlik yok.'));
      items.forEach(function (a) {
        var b = el('button', 'acard pick-card'); b.type = 'button';
        var top = el('div', 'arow-title');
        top.appendChild(el('span', '', a.title));
        top.appendChild(el('span', 'bdg st-closed', 'Bitti'));
        b.appendChild(top);
        b.appendChild(el('div', 'arow-meta', a.numQuestions + ' soru · bitiş '  + (tsMs(a.endedAt) ? GR2.fmtKktc(tsMs(a.endedAt)) : '')));
        b.addEventListener('click', function () { choose(a.id); });
        var wrap = el('div', 'pick-wrap');
        wrap.appendChild(b);
        var act = el('div', 'arow-act');
        act.appendChild(btn('sbtn dan', '🗑️ Sil', function () { removeEvent(a, renderPick); }));
        wrap.appendChild(act);
        c.appendChild(wrap);
      });
    }

    function choose(id) {
      selId = id; data = null; qSort = 'order'; openWho = {};
      refresh(renderOverview);
    }

    // ---------- 2) Genel özet ----------
    function exportCsv(a, res) {
      var qs = res.qstats, hdr = ['Sıra', 'Ad Soyad', 'Doğru', 'Toplam süre (sn)'];
      qs.forEach(function (q) { hdr.push('S' + (q.i + 1)); });
      var lines = res.rows.map(function (r, i) {
        return [i + 1, r.ad, r.correct, r.total].concat(qs.map(function (q) {
          var p = r.pick[q.i]; return r.ok[q.i] ? 'D' : (p < 0 ? 'Boş' : 'Y (' + LET[p] + ')');
        }));
      });
      res.absent.forEach(function (s) { lines.push(['', s.ad, '', '', 'Katılmadı']); });
      A.csv(A.fname(a.title) + '-etkinlik-analizi.csv', hdr, lines);
    }

    // Öğrencilerin "Etkinlik Geçmişim" ekranı için açık özeti (soru + sınıf istatistiği) güncelle
    var synced = {};
    function syncPublic(a, res) {
      var key = a.id + ':' + res.rows.length;
      if (synced[key] || !data.qs.length) return;
      synced[key] = true;
      var rates = data.qs.map(function (q, i) { var s = res.qstats.filter(function (x) { return x.i === i; })[0]; return s ? Math.round(s.rate * 1000) / 1000 : -1; });
      var dist = []; for (var j = 0; j <= data.qs.length; j++) dist.push(0);
      res.rows.forEach(function (r) { dist[r.correct]++; });
      db.collection('eventPublic').doc(a.id).set({
        title: a.title || '', numQuestions: data.qs.length, numOptions: a.numOptions || 4,
        asked: res.qstats.map(function (s) { return s.i; }),
        questions: data.qs.map(function (q) { return { text: q.text, options: q.options, correct: q.correct }; }),
        opt: data.qs.map(function (q, i) { var s = res.qstats.filter(function (x) { return x.i === i; })[0]; return s ? s.dist : []; }),
        avgSec: data.qs.map(function (q, i) { var s = res.qstats.filter(function (x) { return x.i === i; })[0]; return s && s.avgSpent != null ? Math.round(s.avgSpent * 10) / 10 : -1; }),
        limits: data.qs.map(function (q, i) { return (a.limits && a.limits[i]) || a.defaultSec || 20; }),
        starts: data.qs.map(function (q, i) { var v = (a.qStarts || {})[i]; return typeof v === 'number' ? v : -1; }),
        rates: rates, nPart: res.rows.length, scoreDist: dist, endedAt: a.endedAt || firebase.firestore.FieldValue.serverTimestamp()
      }).catch(function () {});
    }

    function renderOverview() {
      view = 'overview';
      var a = curA();
      if (!a) { renderPick(); return; }
      var res = compute();
      syncPublic(a, res);
      var c = newCard();
      c.appendChild(topBar('← Etkinlikler', function () { selId = null; data = null; renderPick(); }, a.title,
        a.numQuestions + ' sorudan ' + res.asked + ' tanesi oynandı',
        btn('sbtn', '↻ Yenile', function () { refresh(renderOverview); })));
      if (res.asked < a.numQuestions) {
        c.appendChild(el('div', 'notice warn', 'Etkinlik erken bitirildi. Sadece sonucu gösterilen sorular analiz edilir.'));
      }
      var rows = res.rows, n = res.asked, total = data.students.length;
      c.appendChild(A.statGrid([
        [rows.length + ' / ' + total, 'Katıldı'],
        [String(res.absent.length), 'Katılmadı'],
        [total ? '%' + Math.round(rows.length / total * 100) : '—', 'Katılım oranı']
      ]));
      if (rows.length) {
        var sc = rows.map(function (r) { return r.correct; }), tm = rows.map(function (r) { return r.total; });
        var sd = A.sd(sc);
        c.appendChild(A.statGrid([
          [A.r1(A.mean(sc)) + ' / ' + n, 'Ortalama puan'],
          [A.r1(A.median(sc)) + ' / ' + n, 'Ortanca puan'],
          [Math.max.apply(null, sc) + ' / ' + n, 'En yüksek'],
          [Math.min.apply(null, sc) + ' / ' + n, 'En düşük'],
          [fmtS(A.mean(tm)), 'Ortalama toplam süre'],
          [sd == null ? '—' : A.r1(sd), 'Standart sapma']
        ]));
        var s1 = A.section('🏆 İlk üç', 'Önce doğru sayısı, eşitlikte daha hızlı cevap.');
        s1.appendChild(A.podium(rows, n, fmtS, renderStudentDetail));
        c.appendChild(s1);
        var s2 = A.section('📊 Puan dağılımı', 'Sütunların üstündeki sayı, o puanı alan öğrenci sayısıdır.');
        s2.appendChild(A.histogram(sc, n));
        c.appendChild(s2);
        var s3 = A.section('💡 Öne çıkanlar');
        var ins = el('div', 'ins');
        A.insights({ rows: rows, qstats: res.qstats, inProg: [], absent: res.absent }, n).forEach(function (x) {
          var r = el('div', 'ins-row'); r.appendChild(el('span', 'ii', x[0])); r.appendChild(el('span', '', x[1])); ins.appendChild(r);
        });
        s3.appendChild(ins); c.appendChild(s3);
      }
      var bb = el('div', 'bigbtns');
      bb.appendChild(btn('bigbtn', '👤 Öğrenci Analizi', renderStudents));
      bb.appendChild(btn('bigbtn', '❓ Soru Analizi', function () { renderQuestions(); }));
      bb.appendChild(btn('bigbtn', '🧠 Derin Analiz', function () { renderDeep(); }));
      bb.appendChild(btn('bigbtn', '🗂️ Genel Tablo', function () { renderMatrix(); }));
      c.appendChild(bb);
      if (rows.length || res.absent.length) {
        var ex = el('div', 'exp-row');
        ex.appendChild(btn('sbtn', '⬇ Excel (CSV) olarak indir', function () { exportCsv(a, res); }));
        c.appendChild(ex);
      }
      var dz = el('div', 'pub-box');
      dz.appendChild(btn('sbtn dan', '🗑️ Bu etkinliği ve analizini sil', function () { removeEvent(a, renderPick); }));
      c.appendChild(dz);
    }

    // ---------- 3) Öğrenci analizi ----------
    var listState = { q: '', sort: 'rank', filter: 'all' };

    function renderStudents() {
      view = 'students';
      var a = curA(); if (!a) { renderPick(); return; }
      var res = compute();
      var c = newCard();
      c.appendChild(topBar('← Geri', renderOverview, 'Öğrenci Analizi',
        a.title + ' · doğru sayısına, eşitlikte toplam cevap süresine göre sıralı',
        btn('sbtn', '↻ Yenile', function () { refresh(renderStudents); })));
      if (!res.rows.length && !res.absent.length) c.appendChild(el('div', 'empty', 'Henüz öğrenci yok.'));
      A.studentList(c, {
        rows: res.rows, n: res.asked, fmtT: fmtS, onOpen: renderStudentDetail, state: listState, absentLabel: 'Katılmayanlar',
        groups: [{ key: 'absent', title: 'Katılmadı', label: 'Katılmadı', rk: '–', students: res.absent }]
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
      var r = res.rows[idx], d = data, qStarts = d.ev.qStarts || {}, rows = res.rows, n = res.asked;
      var c = newCard();
      var tbar = topBar('← Öğrenciler', renderStudents, r.ad, a.title);
      tbar.insertBefore(GR2.avatar(r.uid, r.ad, 's64 zoom'), tbar.querySelector('.card-top-t'));
      tbar.classList.add('has-av');
      c.appendChild(tbar);
      var blank = r.pick.filter(function (x, i) { return qStarts[i] != null && x < 0; }).length;
      c.appendChild(A.statGrid([
        [r.correct + ' / ' + n, 'Puan'],
        [fmtS(r.total), 'Toplam cevap süresi'],
        [(idx + 1) + '. / ' + rows.length, 'Sıralama']
      ]));
      c.appendChild(A.statGrid([[String(r.correct), 'Doğru'], [String(n - r.correct - blank), 'Yanlış'], [String(blank), 'Boş']]));
      var avgC = A.mean(rows.map(function (x) { return x.correct; })), avgT = A.mean(rows.map(function (x) { return x.total; }));
      var mx = Math.max(r.total, avgT, 1);
      var cmp = el('div', 'cmp');
      cmp.appendChild(cmpRow('Öğrenci', n ? r.correct / n * 100 : 0, r.correct + ' / ' + n, n && r.correct / n >= 0.7 ? 'good' : n && r.correct / n >= 0.5 ? 'mid' : 'risk'));
      cmp.appendChild(cmpRow('Sınıf ortalaması', n ? avgC / n * 100 : 0, A.r1(avgC) + ' / ' + n, ''));
      cmp.appendChild(cmpRow('Süre (öğrenci)', r.total / mx * 100, fmtS(r.total), ''));
      cmp.appendChild(cmpRow('Süre (sınıf)', avgT / mx * 100, fmtS(avgT), ''));
      c.appendChild(cmp);
      if (rows.length > 1) {
        var beat = rows.filter(function (x) { return x.correct < r.correct; }).length;
        c.appendChild(el('p', 'sd-note', 'Bu öğrenci, katılan öğrencilerin %' + Math.round(beat / (rows.length - 1) * 100) + '\'inden daha yüksek puan aldı.'));
      }
      var nav = el('div', 'nav-row');
      nav.appendChild(idx > 0 ? btn('sbtn', '‹ ' + rows[idx - 1].ad, function () { renderStudentDetail(rows[idx - 1].uid); }) : el('span'));
      nav.appendChild(idx < rows.length - 1 ? btn('sbtn', rows[idx + 1].ad + ' ›', function () { renderStudentDetail(rows[idx + 1].uid); }) : el('span'));
      c.appendChild(nav);
      deepOf(res); GR2.deep.studentBlock(c, curDeep, uid);
      d.qs.forEach(function (q, i) {
        if (qStarts[i] == null) return;
        var pick = r.pick[i], ok = r.ok[i], right = q.correct, qs = res.qstats.filter(function (x) { return x.i === i; })[0];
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
        qc.appendChild(el('div', 'sd-meta', pick >= 0 ? '⏱ Cevap süresi: ' + fmtS(r.rt[i]) + (qs && qs.avgSpent ? ' · Sınıf ortalaması: ' + fmtS(qs.avgSpent) : '') : '⏱ Süre içinde cevap vermedi'));
        if (qs) {
          var note = 'Sınıfın %' + Math.round(qs.rate * 100) + '\'i bu soruyu doğru yaptı';
          if (pick >= 0 && !ok) note += ' · Bu şıkkı (' + LET[pick] + ') seçen: ' + qs.dist[pick] + ' öğrenci';
          if (ok && qs.rate < 0.4) note += ' · ⭐ Zor bir soruyu doğru yaptı';
          qc.appendChild(el('div', 'sd-note', note + '.'));
        }
        c.appendChild(qc);
      });
    }

    function renderMatrix() {
      view = 'matrix';
      var a = curA(); if (!a) { renderPick(); return; }
      var res = compute();
      var c = newCard();
      c.appendChild(topBar('← Geri', renderOverview, 'Genel Tablo', a.title + ' · isme dokununca öğrenci detayı açılır'));
      if (!res.rows.length) { c.appendChild(el('div', 'empty', 'Kimse cevap vermedi.')); return; }
      c.appendChild(el('p', 'hint', '✔ doğru · ✖ yanlış · · boş. Alttaki satır, her sorunun doğru oranıdır.'));
      c.appendChild(A.matrix(res.rows, res.qstats, renderStudentDetail));
    }

    // ---------- 4) Soru analizi ----------
    var SORTS = [['order', 'Soru sırası'], ['easy', 'Kolaydan zora'], ['hard', 'Zordan kolaya'], ['slow', 'En geç cevaplanan'], ['blank', 'En çok boş bırakılan']];

    function renderQuestions() {
      view = 'questions';
      var a = curA(); if (!a) { renderPick(); return; }
      var res = compute();
      var c = newCard();
      deepOf(res);
      var wrap = A.menu('Sırala', SORTS, qSort, function (k) { qSort = k; renderQuestions(); });
      c.appendChild(topBar('← Geri', renderOverview, 'Soru Analizi', a.title + ' · ' + res.rows.length + ' öğrenci katıldı', wrap));
      if (!res.rows.length) { c.appendChild(el('div', 'empty', 'Kimse cevap vermedi.')); return; }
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
      ln.appendChild(el('span', 'mut', fmtS(p.sec)));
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
      if (s.avgSpent) info.push('Ortalama cevap süresi: ' + fmtS(s.avgSpent));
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
        h.appendChild(el('b', '', (isOk ? '✔ Doğru' : '✖ Yanlış') + ' · S' + (s.i + 1) + ' · en hızlıdan en yavaşa'));
        h.appendChild(btn('who-x', '✖', function () { toggle(kind); }));
        p.appendChild(h);
        if (!list.length) p.appendChild(el('div', 'mut', 'Kimse yok.'));
        list.forEach(function (x, i) {
          var r = el('div', 'who-row');
          r.appendChild(el('span', 'rk', String(i + 1)));
          r.appendChild(GR2.avatar(x.uid, x.ad, 's28'));
          r.appendChild(el('span', 'nm', x.ad));
          r.appendChild(el('span', 'tm', x.pick < 0 ? 'Cevap yok' : 'cevap süresi ' + fmtS(x.sec)));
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
