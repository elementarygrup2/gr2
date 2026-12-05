// =====================================================
// GR2 - Ödev analizi (4. aşama) - sadece öğretmen
//   asg-analysis : önce ödev seçilir, sonra
//     - Student Analysis : öğrenciler doğru sayısına göre (eşitlikte süreye göre) sıralanır,
//                          öğrenciye tıklayınca soru soru detay
//     - Question Analysis: her soru için istatistik, sıralama menüsü (yayın sırası / kolaydan zora / zordan kolaya),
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
  // 754 sn -> "12 min 34 s"
  function fmtMS(sec) {
    sec = Math.max(0, Math.round(sec));
    var m = Math.floor(sec / 60), s = sec % 60;
    return m ? m + ' min ' + (s < 10 ? '0' : '') + s + ' s' : s + ' s';
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  GR2.panels['asg-analysis'] = function (host, ctx) {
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
      listErr = isPerm(e) ? 'Permission denied. Make sure the latest firestore.rules is published in Firebase.' : errCode(e);
      if (alive && view === 'pick') renderPick();
    });

    function curA() { return items.filter(function (x) { return x.id === selId; })[0]; }
    function endMs(a) { return a.deadlineMs + a.durationMin * 60000; }
    function statusOf(a) {
      var now = GR2.now();
      if (a.answersPublished) return { key: 'pub', text: 'Answers published' };
      if (now < a.deadlineMs) return { key: 'open', text: 'Open' };
      if (now < endMs(a)) return { key: 'closing', text: 'Last attempts running' };
      return { key: 'closed', text: 'Closed' };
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
        r[1].forEach(function (d) { var x = d.data() || {}; students.push({ uid: d.id, ad: x.ad || '(no name)' }); });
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
          uid: s.uid, ad: s.ad, ans: ans, sec: sec, spent: spent, ok: ok,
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
        return {
          i: i, q: q, correctIdx: d.key[i], dist: dist, blank: blank,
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
      row.appendChild(btn('btn ghost', '← Assignments', function () { selId = null; renderPick(); }));
      row.appendChild(btn('btn', 'Try again', retry));
      c.appendChild(row);
    }

    // ---------- 1) Ödev seçimi ----------
    function renderPick() {
      view = 'pick';
      var c = newCard();
      c.appendChild(el('h2', 'neon-italic y', 'Assignment Analysis'));
      c.appendChild(el('p', 'desc', 'Choose a published assignment. Student analysis and question analysis open after you choose one.'));
      if (listErr) c.appendChild(el('p', 'err', listErr));
      if (!loaded) c.appendChild(el('div', 'empty', 'Loading…'));
      else if (!items.length && !listErr) c.appendChild(el('div', 'empty', 'No published assignments yet.'));
      items.forEach(function (a) {
        var st = statusOf(a);
        var b = el('button', 'acard pick-card'); b.type = 'button';
        var top = el('div', 'arow-title');
        top.appendChild(el('span', '', a.title));
        top.appendChild(el('span', 'bdg st-' + st.key, st.text));
        b.appendChild(top);
        b.appendChild(el('div', 'arow-meta', a.numQuestions + ' questions · ' + a.durationMin + ' min · deadline ' + GR2.fmtKktc(a.deadlineMs)));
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
      var res = compute(), now = GR2.now(), n = a.numQuestions;
      var c = newCard();
      var rf = btn('sbtn', '↻ Refresh', function () { refresh(renderOverview); });
      c.appendChild(topBar('← Assignments', function () { selId = null; data = null; renderPick(); }, a.title,
        n + ' questions · ' + a.durationMin + ' min · deadline ' + GR2.fmtKktc(a.deadlineMs), rf));

      var st = statusOf(a);
      var line = el('div', 'arow-title');
      line.appendChild(el('span', 'bdg st-' + st.key, st.text));
      c.appendChild(line);
      if (now < endMs(a)) {
        c.appendChild(el('div', 'notice warn', 'This assignment is still running. Numbers can change until ' + GR2.fmtKktc(endMs(a)) + ' (KKTC time). Use Refresh to update.'));
      }

      var rows = res.rows;
      var avgC = rows.length ? rows.reduce(function (s, r) { return s + r.correct; }, 0) / rows.length : null;
      var avgT = rows.length ? rows.reduce(function (s, r) { return s + r.total; }, 0) / rows.length : null;
      var grid = el('div', 'stats');
      [
        [rows.length + ' / ' + data.students.length, 'Finished'],
        [String(res.inProg.length), 'Still solving'],
        [String(res.absent.length), 'Did not enter'],
        [avgC == null ? '—' : (Math.round(avgC * 10) / 10) + ' / ' + n, 'Average score'],
        [avgT == null ? '—' : fmtMS(avgT), 'Average time']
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

      // Cevapları yayınla (süre tamamen bitince)
      if (!a.answersPublished) {
        var box = el('div', 'pub-box');
        if (now >= endMs(a)) {
          box.appendChild(el('p', 'desc', 'The assignment is over. Students can see their results after you publish the answers.'));
          var pb = btn('btn inline', 'Publish answers', function () {
            GR2.confirm({
              title: 'Publish answers?',
              text: 'Students will see which questions they got right and wrong. This cannot be undone.',
              ok: 'Publish answers', cancel: 'Cancel'
            }).then(function (yes) {
              if (!yes) return;
              pb.disabled = true;
              db.collection('assignments').doc(a.id).update({
                answersPublished: true,
                answersPublishedAt: firebase.firestore.FieldValue.serverTimestamp()
              }).then(function () { ctx.toast('Answers published.'); })
                .catch(function (e) { pb.disabled = false; ctx.toast('Could not publish: ' + (isPerm(e) ? 'permission denied' : errCode(e))); });
            });
          });
          box.appendChild(pb);
        } else {
          box.appendChild(el('p', 'desc', 'Answers can be published after ' + GR2.fmtKktc(endMs(a)) + ' (KKTC time).'));
        }
        c.appendChild(box);
      }
    }

    // ---------- 3) Öğrenci analizi ----------
    function renderStudents() {
      view = 'students';
      var a = curA(); if (!a) { renderPick(); return; }
      var res = compute();
      var c = newCard();
      c.appendChild(topBar('← Back', renderOverview, 'Student Analysis',
        a.title + ' · ranked by correct answers, then by time',
        btn('sbtn', '↻ Refresh', function () { refresh(renderStudents); })));

      if (!res.rows.length) c.appendChild(el('div', 'empty', 'No finished attempts yet.'));
      res.rows.forEach(function (r, i) {
        var b = el('button', 'rrow'); b.type = 'button';
        b.appendChild(el('span', 'rk', String(i + 1)));
        b.appendChild(el('span', 'nm', r.ad));
        b.appendChild(el('span', 'sc', r.correct + ' / ' + a.numQuestions));
        b.appendChild(el('span', 'tm', fmtMS(r.total)));
        b.addEventListener('click', function () { renderStudentDetail(r.uid); });
        c.appendChild(b);
      });
      if (res.inProg.length) {
        c.appendChild(el('h3', 'sec-title', 'Still solving'));
        res.inProg.forEach(function (s) {
          var b = el('div', 'rrow muted');
          b.appendChild(el('span', 'rk', '…'));
          b.appendChild(el('span', 'nm', s.ad));
          b.appendChild(el('span', 'tm', 'In progress'));
          c.appendChild(b);
        });
      }
      if (res.absent.length) {
        c.appendChild(el('h3', 'sec-title', 'Did not enter'));
        res.absent.forEach(function (s) {
          var b = el('div', 'rrow muted');
          b.appendChild(el('span', 'rk', '–'));
          b.appendChild(el('span', 'nm', s.ad));
          b.appendChild(el('span', 'tm', 'Did not enter'));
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
      var r = res.rows[idx], d = data;
      var c = newCard();
      c.appendChild(topBar('← Students', renderStudents, r.ad, a.title));

      var grid = el('div', 'stats');
      [
        [r.correct + ' / ' + a.numQuestions, 'Score'],
        [fmtMS(r.total), 'Total time'],
        ['#' + (idx + 1) + ' of ' + res.rows.length, 'Rank'],
        [r.manual ? 'Submitted' : 'Time ran out', 'Finish']
      ].forEach(function (x) {
        var s = el('div', 'stat');
        s.appendChild(el('div', 'stat-v', x[0]));
        s.appendChild(el('div', 'stat-l', x[1]));
        grid.appendChild(s);
      });
      c.appendChild(grid);

      d.qs.forEach(function (q, i) {
        var pick = r.ans[i], ok = r.ok[i], right = d.key[i];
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
        qc.appendChild(el('div', 'sd-meta',
          '⏱ Time on this question: ' + fmtMS(r.spent[i]) + (pick >= 0 ? ' · Answered at ' + fmtMS(r.sec[i]) + ' of the exam' : '')));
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
        a.title + ' · ' + plural(res.rows.length, 'student', 'students') + ' finished', wrap));

      if (!res.rows.length) { c.appendChild(el('div', 'empty', 'No finished attempts yet.')); return; }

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
      ln.appendChild(el('span', 'mut', fmtMS(p.sec)));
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
        h.appendChild(el('b', '', (isOk ? '✔ Correct' : '✖ Wrong') + ' · Q' + (s.i + 1) + ' · earliest to latest'));
        h.appendChild(btn('who-x', '✖', function () { toggle(kind); }));
        p.appendChild(h);
        if (!list.length) p.appendChild(el('div', 'mut', 'Nobody.'));
        list.forEach(function (x, i) {
          var r = el('div', 'who-row');
          r.appendChild(el('span', 'rk', String(i + 1)));
          r.appendChild(el('span', 'nm', x.ad));
          r.appendChild(el('span', 'tm', x.pick < 0 ? 'No answer' : 'at ' + fmtMS(x.sec) + ' · spent ' + fmtMS(x.spent)));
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
