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
  function fmtS(sec) { return (Math.round(sec * 10) / 10) + ' s'; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  GR2.panels['evt-analysis'] = function (host, ctx) {
    var db = ctx.db;
    var alive = true, unsub = null, docClick = null;
    var items = [], loaded = false, listErr = '';
    var selId = null, data = null, view = 'pick';
    var qSort = 'order', openWho = {};

    function clearDoc() { if (docClick) { document.removeEventListener('click', docClick); docClick = null; } }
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
      listErr = isPerm(e) ? 'Permission denied. Make sure the latest firestore.rules is published in Firebase.' : errCode(e);
      if (alive && view === 'pick') renderPick();
    });

    function curA() { return items.filter(function (x) { return x.id === selId; })[0]; }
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
        r[1].forEach(function (d) { var x = d.data() || {}; students.push({ uid: d.id, ad: x.ad || '(no name)' }); });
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
        return {
          i: i, q: d.qs[i], correctIdx: d.qs[i].correct, dist: dist, blank: blank,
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
      c.appendChild(el('div', 'empty', 'Loading analysis…'));
      loadData(id).then(function () { if (alive && selId === id) then(); }).catch(function (e) { if (alive && selId === id) showError(e, function () { refresh(then); }); });
    }
    function showError(e, retry) {
      var c = newCard();
      c.appendChild(el('h2', 'neon-italic r', 'Could not load'));
      c.appendChild(el('p', 'err', isPerm(e)
        ? 'Permission denied. Make sure the latest firestore.rules is published in Firebase.'
        : 'Error: ' + errCode(e)));
      var row = el('div', 'modal-actions');
      row.appendChild(btn('btn ghost', '← Events', function () { selId = null; renderPick(); }));
      row.appendChild(btn('btn', 'Try again', retry));
      c.appendChild(row);
    }

    // ---------- 1) Etkinlik seçimi ----------
    function renderPick() {
      view = 'pick';
      var c = newCard();
      c.appendChild(el('h2', 'neon-italic y', 'Short Event Analysis'));
      c.appendChild(el('p', 'desc', 'Choose an ended event. Only teachers can see this analysis.'));
      if (listErr) c.appendChild(el('p', 'err', listErr));
      if (!loaded) c.appendChild(el('div', 'empty', 'Loading…'));
      else if (!items.length && !listErr) c.appendChild(el('div', 'empty', 'No ended events yet.'));
      items.forEach(function (a) {
        var b = el('button', 'acard pick-card'); b.type = 'button';
        var top = el('div', 'arow-title');
        top.appendChild(el('span', '', a.title));
        top.appendChild(el('span', 'bdg st-closed', 'Ended'));
        b.appendChild(top);
        b.appendChild(el('div', 'arow-meta', a.numQuestions + ' questions · ended ' + (tsMs(a.endedAt) ? GR2.fmtKktc(tsMs(a.endedAt)) : '')));
        b.addEventListener('click', function () { choose(a.id); });
        c.appendChild(b);
      });
    }

    function choose(id) {
      selId = id; data = null; qSort = 'order'; openWho = {};
      refresh(renderOverview);
    }

    // ---------- 2) Genel özet ----------
    function renderOverview() {
      view = 'overview';
      var a = curA();
      if (!a) { renderPick(); return; }
      var res = compute();
      var c = newCard();
      c.appendChild(topBar('← Events', function () { selId = null; data = null; renderPick(); }, a.title,
        res.asked + ' of ' + a.numQuestions + ' questions were played'));
      if (res.asked < a.numQuestions) {
        c.appendChild(el('div', 'notice warn', 'The event was ended early. Only questions whose results were shown are analysed.'));
      }
      var rows = res.rows;
      var avgC = rows.length ? rows.reduce(function (s, r) { return s + r.correct; }, 0) / rows.length : null;
      var avgT = rows.length ? rows.reduce(function (s, r) { return s + r.total; }, 0) / rows.length : null;
      var grid = el('div', 'stats');
      [
        [rows.length + ' / ' + data.students.length, 'Took part'],
        [String(res.absent.length), 'Did not take part'],
        [avgC == null ? '—' : (Math.round(avgC * 10) / 10) + ' / ' + res.asked, 'Average score'],
        [avgT == null ? '—' : fmtS(avgT), 'Average total time']
      ].forEach(function (x) {
        var s = el('div', 'stat');
        s.appendChild(el('div', 'stat-v', x[0]));
        s.appendChild(el('div', 'stat-l', x[1]));
        grid.appendChild(s);
      });
      c.appendChild(grid);
      var bb = el('div', 'bigbtns');
      bb.appendChild(btn('bigbtn', '👤 Student Analysis', renderStudents));
      bb.appendChild(btn('bigbtn', '❓ Question Analysis', function () { renderQuestions(); }));
      c.appendChild(bb);
    }

    // ---------- 3) Öğrenci analizi ----------
    function renderStudents() {
      view = 'students';
      var a = curA(); if (!a) { renderPick(); return; }
      var res = compute();
      var c = newCard();
      c.appendChild(topBar('← Back', renderOverview, 'Student Analysis',
        a.title + ' · ranked by correct answers, then by total answer time'));
      if (!res.rows.length) c.appendChild(el('div', 'empty', 'Nobody answered.'));
      res.rows.forEach(function (r, i) {
        var b = el('button', 'rrow'); b.type = 'button';
        b.appendChild(el('span', 'rk', String(i + 1)));
        b.appendChild(el('span', 'nm', r.ad));
        b.appendChild(el('span', 'sc', r.correct + ' / ' + res.asked));
        b.appendChild(el('span', 'tm', fmtS(r.total)));
        b.addEventListener('click', function () { renderStudentDetail(r.uid); });
        c.appendChild(b);
      });
      if (res.absent.length) {
        c.appendChild(el('h3', 'sec-title', 'Did not take part'));
        res.absent.forEach(function (s) {
          var b = el('div', 'rrow muted');
          b.appendChild(el('span', 'rk', '–'));
          b.appendChild(el('span', 'nm', s.ad));
          b.appendChild(el('span', 'tm', 'Did not take part'));
          c.appendChild(b);
        });
      }
    }

    function renderStudentDetail(uid) {
      view = 'student';
      var a = curA(); if (!a) { renderPick(); return; }
      var res = compute(), idx = -1;
      res.rows.forEach(function (r, i) { if (r.uid === uid) idx = i; });
      if (idx < 0) { renderStudents(); return; }
      var r = res.rows[idx], d = data, qStarts = d.ev.qStarts || {};
      var c = newCard();
      c.appendChild(topBar('← Students', renderStudents, r.ad, a.title));
      var grid = el('div', 'stats');
      [
        [r.correct + ' / ' + res.asked, 'Score'],
        [fmtS(r.total), 'Total answer time'],
        ['#' + (idx + 1) + ' of ' + res.rows.length, 'Rank']
      ].forEach(function (x) {
        var s = el('div', 'stat');
        s.appendChild(el('div', 'stat-v', x[0]));
        s.appendChild(el('div', 'stat-l', x[1]));
        grid.appendChild(s);
      });
      c.appendChild(grid);
      d.qs.forEach(function (q, i) {
        if (qStarts[i] == null) return;
        var pick = r.pick[i], ok = r.ok[i], right = q.correct;
        var qc = el('div', 'sd-q ' + (ok ? 'ok' : 'bad'));
        var head = el('div', 'res-head');
        head.appendChild(el('b', '', 'Question ' + (i + 1)));
        head.appendChild(el('span', 'res-mark', ok ? '✔ Correct' : (pick < 0 ? '✖ No answer' : '✖ Wrong')));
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
          if (isPick) row.appendChild(el('span', 'tag', ok ? 'Student\'s answer ✔' : 'Student\'s answer ✖'));
          if (isRight && !isPick) row.appendChild(el('span', 'tag right-tag', '✔ Correct answer'));
          opts.appendChild(row);
        });
        qc.appendChild(opts);
        qc.appendChild(el('div', 'sd-meta', pick >= 0 ? '⏱ Answered after ' + fmtS(r.rt[i]) : '⏱ Did not answer in time'));
        c.appendChild(qc);
      });
    }

    // ---------- 4) Soru analizi ----------
    var SORTS = [['order', 'Publish order'], ['easy', 'Easiest → Hardest'], ['hard', 'Hardest → Easiest']];

    function renderQuestions() {
      view = 'questions';
      var a = curA(); if (!a) { renderPick(); return; }
      var res = compute();
      var c = newCard();

      // Sağ üstteki mini panel (sıralama)
      var wrap = el('div', 'mini-wrap');
      var label = SORTS.filter(function (s) { return s[0] === qSort; })[0][1];
      var mb = btn('sbtn', 'Sort: ' + label + ' ▾', null);
      var mini = el('div', 'mini'); mini.hidden = true;
      SORTS.forEach(function (s) {
        mini.appendChild(btn('mini-item' + (s[0] === qSort ? ' on' : ''), s[1], function () { qSort = s[0]; renderQuestions(); }));
      });
      mb.addEventListener('click', function (e) { e.stopPropagation(); mini.hidden = !mini.hidden; });
      wrap.appendChild(mb); wrap.appendChild(mini);
      docClick = function (e) { if (!wrap.contains(e.target)) mini.hidden = true; };
      document.addEventListener('click', docClick);

      c.appendChild(topBar('← Back', renderOverview, 'Question Analysis',
        a.title + ' · ' + plural(res.rows.length, 'student', 'students') + ' took part', wrap));

      if (!res.rows.length) { c.appendChild(el('div', 'empty', 'Nobody answered.')); return; }

      var list = res.qstats.slice();
      if (qSort === 'easy') list.sort(function (x, y) { return (y.rate - x.rate) || (x.i - y.i); });
      if (qSort === 'hard') list.sort(function (x, y) { return (x.rate - y.rate) || (x.i - y.i); });
      c.appendChild(el('p', 'desc', 'Difficulty is based on how many students got the question right: the more correct answers, the easier the question.'));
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
      head.appendChild(el('span', 'qa-no', 'Q' + (s.i + 1)));
      head.appendChild(el('span', 'qa-rate', Math.round(s.rate * 100) + '% correct'));
      c.appendChild(head);
      c.appendChild(el('div', 'res-q', q.text));
      c.appendChild(el('div', 'qa-ans', 'Correct answer: ' + LET[s.correctIdx] + ') ' + (q.options[s.correctIdx] || '')));

      var dist = el('div', 'dist');
      s.dist.forEach(function (cnt, j) {
        dist.appendChild(el('span', 'dbar' + (j === s.correctIdx ? ' right' : ''), LET[j] + ' · ' + cnt));
      });
      if (s.blank) dist.appendChild(el('span', 'dbar blank', 'Blank · ' + s.blank));
      c.appendChild(dist);

      c.appendChild(whoLine('First solver', s.first));
      c.appendChild(whoLine('Last solver', s.answeredCount ? s.last : null));

      var btns = el('div', 'qa-btns');
      var slotOk = el('div'), slotBad = el('div');
      var bOk = btn('sbtn', '✔ Correct (' + s.nOk + ')', null);
      var bBad = btn('sbtn', '✖ Wrong (' + s.nBad + ')', null);
      btns.appendChild(bOk); btns.appendChild(bBad);
      c.appendChild(btns); c.appendChild(slotOk); c.appendChild(slotBad);

      function panelFor(kind) {
        var isOk = kind === 'ok', list = isOk ? s.okList : s.badList;
        var p = el('div', 'who-panel ' + (isOk ? 'ok' : 'bad'));
        var h = el('div', 'who-head');
        h.appendChild(el('b', '', (isOk ? '✔ Correct' : '✖ Wrong') + ' · Q' + (s.i + 1) + ' · fastest to slowest'));
        h.appendChild(btn('who-x', '✖', function () { toggle(kind); }));
        p.appendChild(h);
        if (!list.length) p.appendChild(el('div', 'mut', 'Nobody.'));
        list.forEach(function (x, i) {
          var r = el('div', 'who-row');
          r.appendChild(el('span', 'rk', String(i + 1)));
          r.appendChild(el('span', 'nm', x.ad));
          r.appendChild(el('span', 'tm', x.pick < 0 ? 'No answer' : 'after ' + fmtS(x.sec)));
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
