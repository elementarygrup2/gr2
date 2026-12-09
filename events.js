// =====================================================
// GR2 - Kısa Etkinlik (5. aşama, Kahoot tarzı)
//   create-evt : Öğretmen -> etkinlik oluştur (taslak / hazır), başlat, canlı yönet
//   kisaetk    : Öğrenci  -> canlı etkinliği oynar
//
// Firestore yapısı:
//   events/{id}              etkinlik bilgisi (sorusuz): title, numQuestions, numOptions, limits[], status draft|ready|live|ended, qStarts{}
//   eventContent/{id}        sorular + doğru cevaplar (sadece öğretmen okur)
//   live/current             canlı durum (herkes okur): phase idle|lobby|run|reveal|board, soru, süreler, puanlar
//   eventAnswers/{id}_{q}_{uid}  öğrenci cevabı (sadece oluşturulabilir, değiştirilemez)
//
// Canlı akışı öğretmenin tarayıcısı yönetir (HOST). Öğretmen panelden başka panele geçse de akış sürer;
// sayfayı kapatırsa akış durur, geri açınca kaldığı yerden devam eder.
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;
  var LET = 'ABCDE';
  var CD = 3;                 // soru öncesi geri sayım (sn)
  var REVEAL_SEC = 5;         // doğru/yanlış gösterim süresi
  var LOCK_SEC = 5;           // "sonraki soru" kilidi
  var GRACE = 1500;           // soru bitince cevapların ulaşması için bekleme (ms)
  var uidCounter = 0;

  function tsMs(t) { if (t == null) return null; if (typeof t === 'number') return t; return t.toMillis ? t.toMillis() : null; }
  function errCode(e) { return (e && (e.code || e.message)) || '?'; }
  function isPerm(e) { return e && (e.code === 'permission-denied' || /permission/i.test(e.message || '')); }
  function btn(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }
  function fld(label, node, hint) {
    var w = el('div', 'field');
    node.id = node.id || 'e' + (++uidCounter);
    var l = el('label', '', label); l.htmlFor = node.id;
    w.appendChild(l); w.appendChild(node);
    if (hint) w.appendChild(el('p', 'hint', hint));
    return w;
  }
  function inp(type, val, attrs) {
    var i = document.createElement('input'); i.type = type; i.value = val == null ? '' : val;
    for (var k in (attrs || {})) i.setAttribute(k, attrs[k]);
    return i;
  }
  function rankList(scores) {
    var arr = [];
    for (var u in scores) arr.push({ uid: u, c: scores[u].c, t: scores[u].t });
    arr.sort(function (a, b) { return (b.c - a.c) || (a.t - b.t) || (a.uid < b.uid ? -1 : 1); });
    return arr;
  }
  GR2.evt = { CD: CD, tsMs: tsMs, rankList: rankList };

  function normLive(d, pending) {
    if (!d) return { phase: 'idle', pending: false };
    var L = {}; for (var k in d) L[k] = d[k];
    L.t0 = tsMs(d.t0); L.t1 = tsMs(d.t1); L.t2 = tsMs(d.t2);
    L.phase = d.phase || 'idle';
    L.pending = !!pending;
    return L;
  }

  // =====================================================
  //  HOST: canlı akışı yöneten tekil nesne (öğretmen tarayıcısı)
  // =====================================================
  var HOST = {
    db: null, L: null, content: null, event: null, names: {}, total: 0,
    unsub: null, timer: null, cb: null, busy: {}, loading: false
  };

  HOST.ensure = function (ctx) {
    if (HOST.db === ctx.db && HOST.unsub) return;
    HOST.stop();
    var db = HOST.db = ctx.db;
    db.collection('users').where('role', '==', 'student').get().then(function (qs) {
      var n = {}, c = 0;
      qs.forEach(function (d) { n[d.id] = d.data().ad || '?'; c++; });
      HOST.names = n; HOST.total = c; HOST.fire();
    }).catch(function (e) { console.warn('Öğrenci listesi okunamadı', e); });
    HOST.unsub = db.collection('live').doc('current').onSnapshot(function (s) {
      HOST.L = normLive(s.exists ? s.data({ serverTimestamps: 'estimate' }) : null, s.metadata && s.metadata.hasPendingWrites);
      HOST.err = '';
      HOST.loadContent();
      HOST.fire();
    }, function (e) {
      HOST.L = { phase: 'idle' };
      HOST.err = isPerm(e) ? 'Erişim reddedildi. Güncel firestore.rules dosyasının Firebase\'de yayınlandığından emin ol.' : errCode(e);
      HOST.fire();
    });
    HOST.timer = setInterval(HOST.tick, 250);
  };
  HOST.stop = function () {
    if (HOST.unsub) { try { HOST.unsub(); } catch (e) {} }
    if (HOST.timer) clearInterval(HOST.timer);
    HOST.unsub = null; HOST.timer = null; HOST.db = null; HOST.L = null; HOST.content = null; HOST.event = null; HOST.busy = {};
  };
  HOST.fire = function () { if (HOST.cb) { try { HOST.cb(); } catch (e) { console.warn(e); } } };

  HOST.loadContent = function () {
    var L = HOST.L;
    if (!L || !L.eid || L.phase === 'idle') return;
    if (HOST.content && HOST.content.eid === L.eid) return;
    if (HOST.loading) return;
    HOST.loading = true;
    var db = HOST.db, eid = L.eid;
    Promise.all([db.collection('eventContent').doc(eid).get(), db.collection('events').doc(eid).get()]).then(function (r) {
      HOST.loading = false;
      if (!r[0].exists || !r[1].exists) return;
      HOST.content = { eid: eid, questions: r[0].data().questions || [] };
      HOST.event = r[1].data();
      HOST.fire();
    }).catch(function (e) { HOST.loading = false; console.warn('Etkinlik içeriği okunamadı', e); });
  };

  HOST.tick = function () {
    if (!window.auth || !window.auth.currentUser) { HOST.stop(); return; }
    var L = HOST.L, now = GR2.now();
    if (L && !L.pending && L.eid && HOST.content && HOST.content.eid === L.eid && HOST.event) {
      if (L.phase === 'run' && L.t0 != null && now >= L.t0 + (CD + L.limitSec) * 1000 + GRACE) HOST.reveal(L);
      else if (L.phase === 'reveal' && L.t1 != null && now >= L.t1 + REVEAL_SEC * 1000) HOST.toBoard(L);
    }
    HOST.fire();
  };

  function guard(key, fn) {
    if (HOST.busy[key]) return;
    HOST.busy[key] = true;
    var rel = setTimeout(function () { delete HOST.busy[key]; }, 4000);   // hata olursa tekrar denenir
    fn().catch(function (e) { console.warn('Etkinlik adımı başarısız', e); HOST.err = errCode(e); });
    void rel;
  }

  HOST.reveal = function (L) {
    guard(L.eid + ':' + L.q + ':run', function () {
      var db = HOST.db, q = L.q, limit = L.limitSec, start = L.t0 + CD * 1000;
      var key = HOST.content.questions[q].correct;
      return db.collection('eventAnswers').where('eid', '==', L.eid).where('q', '==', q).get().then(function (qs) {
        var dist = [], i, ans = {};
        for (i = 0; i < L.k; i++) dist.push(0);
        qs.forEach(function (d) {
          var a = d.data();
          if (typeof a.pick === 'number' && a.pick >= 0 && a.pick < L.k) {
            dist[a.pick]++;
            var rt = Math.min(limit, Math.max(0, ((tsMs(a.at) || start) - start) / 1000));
            ans[a.uid] = { ok: a.pick === key, rt: rt };
          }
        });
        var prev = L.scores || {}, next = {}, u, missed = 0;
        for (i = 0; i < q; i++) missed += HOST.event.limits[i] || HOST.event.defaultSec || 0;
        for (u in prev) {
          next[u] = { c: prev[u].c, t: prev[u].t };
          if (ans[u]) { next[u].c += ans[u].ok ? 1 : 0; next[u].t += ans[u].rt; } else next[u].t += limit;
        }
        for (u in ans) {
          if (!prev[u]) next[u] = { c: ans[u].ok ? 1 : 0, t: missed + ans[u].rt };
        }
        for (u in next) next[u].t = Math.round(next[u].t * 100) / 100;
        var top = rankList(next).slice(0, 10).map(function (r) {
          return { uid: r.uid, ad: HOST.names[r.uid] || '?', c: r.c, t: r.t };
        });
        var cur = HOST.L;
        if (!cur || cur.phase !== 'run' || cur.q !== q || cur.eid !== L.eid) return Promise.resolve();
        var b = db.batch();
        b.update(db.collection('live').doc('current'), {
          phase: 'reveal', t1: firebase.firestore.FieldValue.serverTimestamp(),
          correct: key, dist: dist, answered: qs.size, scores: next, top: top
        });
        b.update(db.collection('events').doc(L.eid), { ['qStarts.' + q]: start });
        return b.commit();
      });
    });
  };

  HOST.toBoard = function (L) {
    guard(L.eid + ':' + L.q + ':reveal', function () {
      return HOST.db.collection('live').doc('current').update({
        phase: 'board', t2: firebase.firestore.FieldValue.serverTimestamp()
      });
    });
  };

  HOST.startQuestion = function (q) {
    var L = HOST.L, ev = HOST.event, c = HOST.content;
    if (!L || !ev || !c || !c.questions[q]) return Promise.reject(new Error('not ready'));
    var qq = c.questions[q];
    return HOST.db.collection('live').doc('current').set({
      eid: L.eid, title: L.title, n: L.n, k: L.k, phase: 'run', q: q,
      question: { text: qq.text, options: qq.options },
      limitSec: ev.limits[q] || ev.defaultSec || 20, cdSec: CD,
      t0: firebase.firestore.FieldValue.serverTimestamp(),
      scores: L.scores || {}, top: L.top || []
    });
  };

  HOST.finish = function () {
    var L = HOST.L, db = HOST.db;
    if (!L || !L.eid) return Promise.resolve();
    var b = db.batch();
    b.set(db.collection('live').doc('current'), { phase: 'idle', eid: null });
    b.update(db.collection('events').doc(L.eid), { status: 'ended', endedAt: firebase.firestore.FieldValue.serverTimestamp() });
    // Öğrenci "Etkinlik Geçmişim" için açık özet (istatistikler öğretmen analizi açınca eklenir)
    var ev = HOST.event, c = HOST.content;
    if (ev && c && c.eid === L.eid) {
      var qst = ev.qStarts || {}, asked = [];
      c.questions.forEach(function (q, i) { if (qst[i] != null || (L.q != null && i <= L.q)) asked.push(i); });
      b.set(db.collection('eventPublic').doc(L.eid), {
        title: ev.title || '', numQuestions: c.questions.length, numOptions: ev.numOptions || 4, asked: asked,
        questions: c.questions.map(function (q) { return { text: q.text, options: q.options, correct: q.correct }; }),
        endedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    }
    return b.commit();
  };

  HOST.begin = function (ev) {
    var db = HOST.db;
    return db.collection('live').doc('current').get().then(function (s) {
      var d = s.exists ? s.data() : null;
      if (d && d.phase && d.phase !== 'idle') throw new Error('busy');
      var b = db.batch();
      b.set(db.collection('live').doc('current'), {
        eid: ev.id, title: ev.title, n: ev.numQuestions, k: ev.numOptions, phase: 'lobby', q: -1, scores: {}, top: []
      });
      b.update(db.collection('events').doc(ev.id), { status: 'live', startedAt: firebase.firestore.FieldValue.serverTimestamp() });
      return b.commit();
    });
  };

  // =====================================================
  //  ÖĞRETMEN: Create Short Event
  // =====================================================
  GR2.panels['create-evt'] = function (host, ctx) {
    var db = ctx.db, uid = ctx.user.uid;
    var alive = true, unsub = null;
    var items = [], loaded = false, listErr = '';
    var view = 'list', ed = null, busy = false;
    var ctl = null;            // canlı kontrol ekranı referansları
    var ansUnsub = null, ansKey = '';

    HOST.ensure(ctx);
    HOST.cb = onHost;

    function destroy() {
      alive = false;
      if (HOST.cb === onHost) HOST.cb = null;
      if (unsub) { try { unsub(); } catch (e) {} } unsub = null;
      stopAns();
    }
    function stopAns() { if (ansUnsub) { try { ansUnsub(); } catch (e) {} } ansUnsub = null; ansKey = ''; }

    unsub = db.collection('events').onSnapshot(function (qs) {
      var arr = [];
      qs.forEach(function (d) { var x = d.data(); x.id = d.id; arr.push(x); });
      arr.sort(function (a, b) { return (tsMs(b.createdAt) || Date.now()) - (tsMs(a.createdAt) || Date.now()); });
      items = arr; loaded = true; listErr = '';
      if (alive && view === 'list' && !isLive()) renderList();
    }, function (e) {
      loaded = true;
      listErr = isPerm(e) ? 'Erişim reddedildi. Güncel firestore.rules dosyasının Firebase\'de yayınlandığından emin ol.' : errCode(e);
      if (alive && view === 'list') renderList();
    });

    function isLive() { var L = HOST.L; return !!(L && L.phase && L.phase !== 'idle' && L.eid); }

    // ---------- HOST'tan gelen değişiklikler ----------
    function onHost() {
      if (!alive) return;
      if (view === 'editor') return;
      if (isLive()) {
        var L = HOST.L, key = L.phase + ':' + L.q;
        if (view !== 'control' || !ctl || ctl.key !== key) renderControl();
        updControl();
      } else if (view === 'control') {
        renderList();
      }
    }

    // ---------- Liste ----------
    var ST = {
      draft: { t: 'Taslak', c: 'draft' }, ready: { t: 'Hazır', c: 'open' },
      live: { t: 'CANLI', c: 'closing' }, ended: { t: 'Bitti', c: 'closed' }
    };
    function runAct(b, fn) {
      if (busy) return; busy = true; b.disabled = true;
      Promise.resolve().then(fn).catch(function (e) {
        ctx.toast(e && e.message === 'busy' ? 'Başka bir etkinlik zaten canlı.' : 'Hata: ' + (isPerm(e) ? 'erişim reddedildi (güncel firestore.rules yayınlandı mı?)' : errCode(e)));
      }).then(function () { busy = false; if (alive) b.disabled = false; });
    }

    function rowFor(a) {
      var st = ST[a.status] || ST.draft;
      var row = el('div', 'arow');
      var main = el('div', 'arow-main');
      var top = el('div', 'arow-title');
      top.appendChild(el('span', '', a.title || '(untitled)'));
      top.appendChild(el('span', 'bdg st-' + st.c, st.t));
      main.appendChild(top);
      main.appendChild(el('div', 'arow-meta', a.numQuestions + ' soru · ' + a.numOptions + ' şık · varsayılan ' + (a.defaultSec || '?') + ' sn'));
      var act = el('div', 'arow-act');
      if (a.status === 'draft') {
        act.appendChild(btn('sbtn pri', 'Düzenle', function () { openEditor(a.id); }));
      } else if (a.status === 'ready') {
        var sb = btn('sbtn pri', '▶ Etkinliği başlat', null);
        sb.addEventListener('click', function () {
          GR2.confirm({
            title: '"' + a.title + '" başlatılsın mı?',
            text: '"Kısa Etkinlik" panelini açan öğrenciler hemen katılır. Etkinlik boyunca bu sayfayı cihazında açık tut.',
            ok: 'Etkinliği başlat', cancel: 'Vazgeç'
          }).then(function (y) { if (y) runAct(sb, function () { return HOST.begin(a); }); });
        });
        act.appendChild(sb);
      }
      if (a.status !== 'live') act.appendChild(btn('sbtn dan', 'Sil', function () { removeEvent(a); }));
      row.appendChild(main); row.appendChild(act);
      return row;
    }

    function removeEvent(a) {
      GR2.confirm({
        title: 'Etkinlik silinsin mi?',
        text: '"' + (a.title || 'Başlıksız') + '" kalıcı olarak silinecek' + (a.status === 'ended' ? ', tüm cevapları ve analiziyle birlikte' : '') + '. Bu işlem geri alınamaz.',
        ok: 'Sil', cancel: 'Vazgeç', danger: true
      }).then(function (yes) {
        if (!yes || busy) return;
        busy = true;
        db.collection('eventAnswers').where('eid', '==', a.id).get().then(function (qs) {
          var docs = []; qs.forEach(function (d) { docs.push(d.ref); });
          var chunks = [];
          for (var i = 0; i < docs.length; i += 400) chunks.push(docs.slice(i, i + 400));
          var p = Promise.resolve();
          chunks.forEach(function (ch) { p = p.then(function () { var b = db.batch(); ch.forEach(function (r) { b.delete(r); }); return b.commit(); }); });
          return p;
        }).then(function () {
          var b = db.batch();
          b.delete(db.collection('eventContent').doc(a.id));
          b.delete(db.collection('events').doc(a.id));
          return b.commit();
        }).then(function () { ctx.toast('Etkinlik silindi.'); })
          .catch(function (e) { ctx.toast('Silinemedi: ' + (isPerm(e) ? 'permission denied' : errCode(e))); })
          .then(function () { busy = false; });
      });
    }

    function renderList() {
      view = 'list'; ctl = null; stopAns();
      host.innerHTML = '';
      var card = el('div', 'card');
      card.appendChild(el('h2', 'neon-italic y', 'Kısa Etkinlik Oluştur'));
      card.appendChild(el('p', 'desc', 'Kahoot tarzı canlı yarışma. Her soru için süre belirle. Hazır duruma geçen etkinlik düzenlenemez, sadece silinebilir.'));
      if (listErr) card.appendChild(el('p', 'err', listErr));
      if (HOST.err) card.appendChild(el('p', 'err', HOST.err));
      var drafts = items.filter(function (a) { return a.status === 'draft'; });
      if (drafts.length) card.appendChild(el('div', 'notice warn', '📝 Elinde ' + drafts.length + (drafts.length === 1 ? ' taslak' : ' taslak') + '. Bittiğinde hazır duruma getir.'));
      card.appendChild(btn('btn inline', '＋ Yeni etkinlik', function () { openEditor(null); }));
      if (!loaded) card.appendChild(el('div', 'empty', 'Yükleniyor…'));
      else if (!items.length && !listErr) card.appendChild(el('div', 'empty', 'Henüz etkinlik yok. Oluşturmak için "Yeni etkinlik"e bas.'));
      [['draft', 'Taslaklar'], ['ready', 'Başlatılmaya hazır'], ['ended', 'Bitti']].forEach(function (g) {
        var list = items.filter(function (a) { return a.status === g[0]; });
        if (!list.length) return;
        card.appendChild(el('h3', 'sec-title', g[1]));
        list.forEach(function (a) { card.appendChild(rowFor(a)); });
      });
      host.appendChild(card);
    }

    // ---------- Editör ----------
    function openEditor(id) {
      if (!id) { ed = { id: null, title: '', n: '', k: 4, sec: 20, questions: [] }; view = 'editor'; renderStep1(); return; }
      var a = items.filter(function (x) { return x.id === id; })[0];
      if (!a || a.status !== 'draft') return;
      host.innerHTML = ''; host.appendChild(el('div', 'card', 'Taslak yükleniyor…'));
      db.collection('eventContent').doc(id).get().then(function (s) {
        if (!alive) return;
        var qs = s.exists ? (s.data().questions || []) : [];
        ed = { id: id, title: a.title || '', n: a.numQuestions || '', k: a.numOptions || 4, sec: a.defaultSec || 20, questions: [] };
        for (var i = 0; i < ed.n; i++) {
          var q = qs[i] || {}, opts = [];
          for (var j = 0; j < ed.k; j++) opts.push((q.options && q.options[j]) || '');
          ed.questions.push({ text: q.text || '', options: opts, correct: typeof q.correct === 'number' ? q.correct : -1, sec: (a.limits && a.limits[i]) || ed.sec });
        }
        view = 'editor'; renderStep1();
      }).catch(function (e) { ctx.toast('Taslak yüklenemedi: ' + errCode(e)); renderList(); });
    }

    function backBar(label, fn, title, sub) {
      var top = el('div', 'card-top');
      top.appendChild(btn('sbtn', label, fn));
      var t = el('div', 'card-top-t');
      t.appendChild(el('h2', 'neon-italic y', title));
      if (sub) t.appendChild(el('div', 'steps', sub));
      top.appendChild(t);
      return top;
    }

    function renderStep1() {
      host.innerHTML = ''; window.scrollTo(0, 0);
      var card = el('div', 'card');
      card.appendChild(backBar('← Geri', function () {
        GR2.confirm({ title: 'Düzenleyiciden çıkılsın mı?', text: 'Kaydetmediğin her şey kaybolacak.', ok: 'Çık', cancel: 'Kal', danger: true })
          .then(function (y) { if (y) renderList(); });
      }, ed.id ? 'Taslağı düzenle' : 'Yeni etkinlik', '1. adım / 2 · Ayarlar'));
      var title = inp('text', ed.title, { maxlength: '80', placeholder: 'örn. 3. Ünite Mini Yarışma', autocomplete: 'off' });
      var n = inp('number', ed.n, { min: '1', max: '50', inputmode: 'numeric', placeholder: 'örn. 10' });
      var k = document.createElement('select');
      [2, 3, 4, 5].forEach(function (v) {
        var o = document.createElement('option'); o.value = v; o.textContent = v + ' şık (' + LET.slice(0, v).split('').join(', ') + ')';
        if (v === ed.k) o.selected = true; k.appendChild(o);
      });
      var sec = inp('number', ed.sec, { min: '5', max: '120', inputmode: 'numeric', placeholder: 'örn. 20' });
      card.appendChild(fld('Etkinlik başlığı', title));
      card.appendChild(fld('Soru sayısı (1-50)', n));
      card.appendChild(fld('Soru başına şık sayısı', k));
      card.appendChild(fld('Soru başına varsayılan süre (saniye, 5-120)', sec, 'Her sorunun süresini sonraki adımda değiştirebilirsin.'));
      var err = el('p', 'err'); err.setAttribute('role', 'alert'); card.appendChild(err);
      card.appendChild(btn('btn', 'Sonraki: soruları yaz →', function () {
        var t = title.value.trim(), nn = parseInt(n.value, 10), kk = parseInt(k.value, 10), ss = parseInt(sec.value, 10);
        if (!t) return err.textContent = 'Lütfen bir başlık yaz.';
        if (!(nn >= 1 && nn <= 50)) return err.textContent = 'Soru sayısı 1 ile 50 arasında olmalı.';
        if (!(ss >= 5 && ss <= 120)) return err.textContent = 'Varsayılan süre 5 ile 120 saniye arasında olmalı.';
        adjust(nn, kk, ss).then(function (ok) { if (!ok) return; ed.title = t; ed.n = nn; ed.k = kk; ed.sec = ss; renderStep2(); });
      }));
      host.appendChild(card);
    }

    function adjust(nn, kk, ss) {
      var loss = false, i, j;
      for (i = 0; i < ed.questions.length; i++) {
        var q = ed.questions[i];
        if (i >= nn && (q.text.trim() || q.options.some(function (o) { return o.trim(); }))) loss = true;
        else if (i < nn) for (j = kk; j < q.options.length; j++) if (q.options[j].trim()) loss = true;
      }
      function apply() {
        while (ed.questions.length > nn) ed.questions.pop();
        while (ed.questions.length < nn) ed.questions.push({ text: '', options: [], correct: -1, sec: ss });
        ed.questions.forEach(function (q) {
          while (q.options.length > kk) q.options.pop();
          while (q.options.length < kk) q.options.push('');
          if (q.correct >= kk) q.correct = -1;
          if (!(q.sec >= 5)) q.sec = ss;
        });
        return true;
      }
      if (!loss) return Promise.resolve(apply());
      return GR2.confirm({ title: 'Bazı yazılar silinsin mi?', text: 'Soru ya da şık sayısını azaltmak, oralara yazdıklarını silecek.', ok: 'Devam et', cancel: 'Vazgeç', danger: true })
        .then(function (y) { return y ? apply() : false; });
    }

    function renderStep2() {
      host.innerHTML = ''; window.scrollTo(0, 0);
      var card = el('div', 'card');
      card.appendChild(backBar('← Ayarlar', renderStep1, ed.title || 'Sorular', '2. adım / 2 · Sorular'));
      var chips = el('div', 'chips');
      [ed.n + ' soru', ed.k + ' şık', 'varsayılan ' + ed.sec + ' sn'].forEach(function (t) { chips.appendChild(el('span', 'chipx', t)); });
      card.appendChild(chips);
      card.appendChild(el('p', 'desc', 'Her soruyu ve şıklarını yaz, doğru şıkkın yuvarlak düğmesini seç ve süreyi belirle.'));
      var prog = el('div', 'prog-line'); card.appendChild(prog);
      var cards = [];
      function isDone(q) { return q.text.trim() && q.options.every(function (o) { return o.trim(); }) && q.correct >= 0 && q.correct < ed.k && q.sec >= 5 && q.sec <= 120; }
      function refresh() {
        var d = 0;
        ed.questions.forEach(function (q, i) {
          var ok = !!isDone(q); if (ok) d++;
          cards[i].classList.toggle('done', ok);
          if (ok) cards[i].classList.remove('invalid');
          cards[i].querySelector('.qed-state').textContent = ok ? '✓ Tamam' : 'Eksik';
        });
        prog.textContent = 'Completed: ' + d + ' / ' + ed.n;
      }
      ed.questions.forEach(function (q, i) {
        var c = el('div', 'qed');
        var head = el('div', 'qed-head');
        head.appendChild(el('b', '', 'Soru ' + (i + 1)));
        head.appendChild(el('span', 'qed-state', 'Eksik'));
        c.appendChild(head);
        var ta = document.createElement('textarea');
        ta.className = 'ta'; ta.rows = 3; ta.maxLength = 400; ta.value = q.text; ta.placeholder = 'Soruyu buraya yaz…';
        ta.setAttribute('aria-label', 'Soru ' + (i + 1));
        ta.addEventListener('input', function () { q.text = ta.value; refresh(); });
        c.appendChild(ta);
        q.options.forEach(function (o, j) {
          var r = el('div', 'oed');
          var rd = document.createElement('input');
          rd.type = 'radio'; rd.name = 'ec' + i; rd.checked = q.correct === j;
          rd.setAttribute('aria-label', 'Şık ' + LET[j] + ' doğru şıktır');
          rd.addEventListener('change', function () { q.correct = j; refresh(); });
          var t = inp('text', o, { maxlength: '120', placeholder: 'Şık ' + LET[j], autocomplete: 'off' });
          t.setAttribute('aria-label', 'Soru ' + (i + 1) + ' option ' + LET[j]);
          t.addEventListener('input', function () { q.options[j] = t.value; refresh(); });
          r.appendChild(rd); r.appendChild(el('span', 'letter', LET[j])); r.appendChild(t);
          c.appendChild(r);
        });
        var sr = el('div', 'sec-row');
        sr.appendChild(el('span', '', 'Süre sınırı (saniye)'));
        var si = inp('number', q.sec, { min: '5', max: '120', inputmode: 'numeric' });
        si.setAttribute('aria-label', 'Soru ' + (i + 1) + ' time limit in seconds');
        si.addEventListener('input', function () { q.sec = parseInt(si.value, 10) || 0; refresh(); });
        sr.appendChild(si);
        c.appendChild(sr);
        cards.push(c); card.appendChild(c);
      });
      refresh();

      var msg = el('p', 'err'); msg.setAttribute('role', 'alert');
      var bar = el('div', 'sticky-actions');
      var saveB = btn('btn ghost', 'Taslak olarak kaydet', function () { save(false); });
      var pubB = btn('btn', 'Hazır duruma getir', function () { save(true); });
      bar.appendChild(saveB); bar.appendChild(pubB);
      card.appendChild(msg); card.appendChild(bar);
      host.appendChild(card);

      function validate() {
        for (var i = 0; i < ed.questions.length; i++) {
          var q = ed.questions[i], p = null;
          if (!q.text.trim()) p = 'the question text is empty';
          else {
            for (var j = 0; j < q.options.length; j++) if (!q.options[j].trim()) { p = 'option ' + LET[j] + ' is empty'; break; }
            if (!p && !(q.correct >= 0 && q.correct < ed.k)) p = 'no correct option is selected';
            if (!p && !(q.sec >= 5 && q.sec <= 120)) p = 'the time limit must be 5-120 seconds';
          }
          if (p) return { i: i, text: 'Soru ' + (i + 1) + ': ' + p + '.' };
        }
        return null;
      }

      function save(ready) {
        if (busy) return;
        msg.textContent = '';
        if (ready) {
          var p = validate();
          if (p) { msg.textContent = p.text; cards[p.i].classList.add('invalid'); cards[p.i].scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
        }
        var go = ready
          ? GR2.confirm({ title: '"' + ed.title + '" hazır duruma getirilsin mi?', text: 'Sonrasında düzenleyemezsin, sadece silebilirsin. Sen başlatana kadar öğrenciler görmez.', ok: 'Hazır duruma getir', cancel: 'Vazgeç' })
          : Promise.resolve(true);
        go.then(function (yes) {
          if (!yes) return;
          busy = true; saveB.disabled = pubB.disabled = true;
          var id = ed.id || db.collection('events').doc().id;
          var ts = firebase.firestore.FieldValue.serverTimestamp();
          var meta = {
            title: ed.title.trim(), numQuestions: ed.n, numOptions: ed.k, defaultSec: ed.sec,
            limits: ed.questions.map(function (q) { return q.sec; }),
            status: ready ? 'ready' : 'draft', updatedAt: ts
          };
          if (!ed.id) { meta.createdAt = ts; meta.createdBy = uid; meta.qStarts = {}; }
          var batch = db.batch();
          batch.set(db.collection('events').doc(id), meta, { merge: true });
          batch.set(db.collection('eventContent').doc(id), {
            questions: ed.questions.map(function (q) {
              return { text: q.text.trim(), options: q.options.map(function (o) { return o.trim(); }), correct: q.correct };
            })
          });
          batch.commit().then(function () {
            ed.id = id;
            ctx.toast(ready ? 'Etkinlik hazır. İstediğin zaman listeden başlatabilirsin.' : 'Taslak kaydedildi.');
            busy = false; renderList();
          }).catch(function (e) {
            busy = false; saveB.disabled = pubB.disabled = false;
            msg.textContent = 'Kaydedilemedi: ' + (isPerm(e) ? 'erişim reddedildi. Güncel firestore.rules dosyasının Firebase\'de yayınlandığından emin ol.' : errCode(e));
          });
        });
      }
    }

    // ---------- Canlı kontrol ----------
    function renderControl() {
      var L = HOST.L;
      view = 'control'; stopAns();
      host.innerHTML = '';
      var card = el('div', 'card live-card');
      var top = el('div', 'card-top');
      var t = el('div', 'card-top-t');
      t.appendChild(el('h2', 'neon-italic y', L.title || 'Canlı etkinlik'));
      var sub = el('div', 'steps', '');
      t.appendChild(sub);
      top.appendChild(t);
      top.appendChild(el('span', 'bdg st-closing', 'CANLI'));
      card.appendChild(top);
      var body = el('div', 'live-body');
      card.appendChild(body);
      var foot = el('div', 'live-foot');
      foot.appendChild(btn('sbtn dan', 'Etkinliği şimdi bitir', function () {
        GR2.confirm({ title: 'Etkinlik şimdi bitirilsin mi?', text: 'Öğrencilerin paneli hemen boşalır. Şimdiye kadarki cevaplar Kısa Etkinlik Analizi\'nde durur.', ok: 'Etkinliği bitir', cancel: 'Devam et', danger: true })
          .then(function (y) { if (y) HOST.finish().catch(function (e) { ctx.toast('Bitirilemedi: ' + errCode(e)); }); });
      }));
      card.appendChild(foot);
      host.appendChild(card);

      ctl = { key: L.phase + ':' + L.q, sub: sub, info: null, ans: null, next: null, nextHint: null, bar: null };
      var q = HOST.content && HOST.content.questions[L.q];

      if (L.phase === 'lobby') {
        body.appendChild(el('p', 'desc', 'Etkinlik açıldı. "Kısa Etkinlik" panelini açan öğrenciler bekleme ekranını görür. Herkes hazır olunca ilk soruyu başlat.'));
        var sb = btn('btn', '▶ 1. soruyu başlat', function () {
          sb.disabled = true; sb.dataset.busy = '1';
          HOST.startQuestion(0).catch(function (e) { sb.disabled = false; sb.dataset.busy = ''; ctx.toast('Başlatılamadı: ' + errCode(e)); });
        });
        ctl.start = sb; body.appendChild(sb);
      } else if (L.phase === 'run') {
        ctl.info = el('div', 'live-info'); body.appendChild(ctl.info);
        var bw = el('div', 'tbar'); ctl.bar = document.createElement('i'); bw.appendChild(ctl.bar); body.appendChild(bw);
        ctl.ans = el('div', 'live-ans'); body.appendChild(ctl.ans);
        body.appendChild(el('div', 'qtext', L.question ? L.question.text : ''));
        var ol = el('div', 'opts');
        (L.question ? L.question.options : []).forEach(function (o, j) {
          var r = el('div', 'opt static' + (q && q.correct === j ? ' right' : ''));
          var bub = el('span', 'bubble'); bub.appendChild(el('b', '', LET[j]));
          r.appendChild(bub); r.appendChild(el('span', 'opt-text', o));
          if (q && q.correct === j) r.appendChild(el('span', 'tick', '✔'));
          ol.appendChild(r);
        });
        body.appendChild(ol);
        body.appendChild(el('p', 'hint', 'Doğru şıktaki ✔ işaretini sadece sen görürsün.'));
        // cevap sayacı
        var key = L.eid + '_' + L.q;
        if (ansKey !== key) {
          stopAns(); ansKey = key;
          ansUnsub = db.collection('eventAnswers').where('eid', '==', L.eid).where('q', '==', L.q).onSnapshot(function (s) {
            ctl && (ctl.answered = s.size); updControl();
          }, function () {});
        }
      } else if (L.phase === 'reveal') {
        ctl.info = el('div', 'live-info'); body.appendChild(ctl.info);
        body.appendChild(el('div', 'qtext', L.question ? L.question.text : ''));
        var mx = Math.max.apply(null, (L.dist || [0]).concat([1]));
        (L.question ? L.question.options : []).forEach(function (o, j) {
          var r = el('div', 'dist-row' + (L.correct === j ? ' right' : ''));
          r.appendChild(el('span', 'dist-l', LET[j] + (L.correct === j ? ' ✔' : '')));
          var b = el('span', 'dist-b'); var bi = document.createElement('i'); bi.style.width = ((L.dist[j] || 0) / mx * 100) + '%'; b.appendChild(bi);
          r.appendChild(b); r.appendChild(el('span', 'dist-n', String(L.dist[j] || 0)));
          r.title = o;
          body.appendChild(r);
        });
        body.appendChild(el('p', 'hint', (HOST.total || '?') + ' öğrenciden ' + (L.answered || 0) + ' tanesi cevapladı.'));
      } else if (L.phase === 'board') {
        body.appendChild(el('h3', 'sec-title', 'Sıralama (ilk 10)'));
        body.appendChild(leaderboard(L.top || [], null));
        body.appendChild(el('p', 'hint', 'Sen devam edene kadar öğrenciler bu sıralamayı görmeye devam eder.'));
        var last = L.q + 1 >= L.n;
        ctl.next = btn('btn', last ? 'Etkinliği bitir' : 'Sonraki soru →', function () {
          if (ctl.next.disabled) return;
          ctl.next.disabled = true; ctl.next.dataset.sent = '1';
          var p = last ? HOST.finish() : HOST.startQuestion(L.q + 1);
          p.catch(function (e) { ctl.next.dataset.sent = ''; ctl.next.disabled = false; ctx.toast('Devam edilemedi: ' + errCode(e)); });
        });
        ctl.nextHint = el('p', 'hint', '');
        body.appendChild(ctl.next); body.appendChild(ctl.nextHint);
        ctl.last = last;
      }
    }

    function updControl() {
      if (!ctl || view !== 'control') return;
      var L = HOST.L; if (!L || !L.phase || L.phase === 'idle') return;
      var now = GR2.now();
      ctl.sub.textContent = L.phase === 'lobby' ? 'Bekleme odası' : 'Soru ' + (L.q + 1) + ' / ' + L.n;
      if (L.phase === 'lobby' && ctl.start && !HOST.content) ctl.start.disabled = true;
      else if (L.phase === 'lobby' && ctl.start && HOST.content && ctl.start.dataset.busy !== '1') ctl.start.disabled = false;
      if (L.phase === 'run' && L.t0 != null) {
        var cdEnd = L.t0 + CD * 1000, qEnd = cdEnd + L.limitSec * 1000;
        if (now < cdEnd) {
          ctl.info.textContent = 'Başlıyor… ' + Math.max(1, Math.ceil((cdEnd - now) / 1000));
          ctl.bar.style.width = '100%';
        } else if (now < qEnd) {
          ctl.info.textContent = 'Kalan süre: ' + Math.ceil((qEnd - now) / 1000) + ' sn';
          ctl.bar.style.width = Math.max(0, (qEnd - now) / (L.limitSec * 1000) * 100) + '%';
        } else {
          ctl.info.textContent = 'Süre doldu. Sonuçlar hesaplanıyor…';
          ctl.bar.style.width = '0%';
        }
        ctl.ans.textContent = 'Cevaplayan: ' + (ctl.answered || 0) + ' / ' + (HOST.total || '?');
      } else if (L.phase === 'reveal' && L.t1 != null) {
        ctl.info.textContent = 'Doğru / yanlış gösteriliyor · sıralamaya kalan: ' + Math.max(0, Math.ceil((L.t1 + REVEAL_SEC * 1000 - now) / 1000)) + ' sn';
      } else if (L.phase === 'board' && ctl.next && L.t2 != null) {
        var left = Math.ceil((L.t2 + LOCK_SEC * 1000 - now) / 1000);
        var lockedNow = left > 0;
        if (ctl.next.dataset.sent !== '1') ctl.next.disabled = lockedNow;
        ctl.nextHint.textContent = lockedNow ? 'Devam edebilmene kalan: ' + left + ' sn' : (ctl.last ? 'Son soruydu.' : '');
      }
    }

    // ilk çizim
    if (isLive() && HOST.L) { renderControl(); updControl(); } else renderList();
    return { destroy: destroy };
  };

  // Liderlik tablosu (öğretmen ve öğrenci ortak)
  function leaderboard(top, myUid) {
    var box = el('div', 'lb');
    if (!top.length) { box.appendChild(el('div', 'empty', 'Henüz cevap yok.')); return box; }
    top.forEach(function (r, i) {
      var row = el('div', 'lb-row' + (i < 3 ? ' p' + (i + 1) : '') + (myUid && r.uid === myUid ? ' me' : ''));
      row.appendChild(el('span', 'lb-rank', String(i + 1)));
      row.appendChild(GR2.avatar(r.uid, r.ad, 's28'));
      row.appendChild(el('span', 'lb-name', r.ad));
      row.appendChild(el('span', 'lb-score', r.c + ' ✔ · ' + (Math.round(r.t * 10) / 10) + ' sn'));
      box.appendChild(row);
    });
    return box;
  }

  // =====================================================
  //  ÖĞRENCİ: Kısa Etkinlik
  // =====================================================
  GR2.panels['kisaetk'] = function (host, ctx) {
    var db = ctx.db, uid = ctx.user.uid;
    var alive = true, unsub = null, timer = null;
    var L = { phase: 'idle' }, got = false, listErr = '';
    var picks = {};            // 'eid_q' -> seçilen şık
    var fetched = {};          // 'eid_q' -> true
    var viewKey = '', refs = {};

    var hist = null;
    function destroy() { alive = false; if (hist) { hist.destroy(); hist = null; } if (unsub) { try { unsub(); } catch (e) {} } unsub = null; clearInterval(timer); }

    if (ctx.isT) {
      var c = el('div', 'card');
      c.appendChild(el('h2', 'neon-italic y', 'Kısa Etkinlik'));
      c.appendChild(el('p', 'desc', 'Bu, öğrenci panelidir. Öğrenciler canlı etkinliği burada görür. Etkinlikleri "Kısa Etkinlik Oluştur" bölümünde oluşturup yönetirsin.'));
      host.appendChild(c);
      return { destroy: destroy };
    }

    unsub = db.collection('live').doc('current').onSnapshot(function (s) {
      L = normLive(s.exists ? s.data({ serverTimestamps: 'estimate' }) : null, false);
      got = true; listErr = '';
      draw();
    }, function (e) {
      got = true;
      listErr = isPerm(e) ? 'Etkinlik bilgisine ulaşılamadı. Lütfen öğretmenine haber ver.' : 'Bağlantı sorunu var. İnternetini kontrol et.';
      draw();
    });
    timer = setInterval(draw, 100);

    function pickKey() { return L.eid + '_' + L.q; }

    // Sayfa yenilenmişse daha önce verilen cevabı geri getir
    function fetchMine() {
      var key = pickKey();
      if (fetched[key] || picks[key] !== undefined) return;
      fetched[key] = true;
      var eid = L.eid, q = L.q;
      db.collection('eventAnswers').doc(eid + '_' + q + '_' + uid).get().then(function (s) {
        if (s.exists && picks[eid + '_' + q] === undefined) { picks[eid + '_' + q] = s.data().pick; viewKey = ''; draw(); }
      }).catch(function () {});
    }

    function stateKey() {
      if (!got) return 'load';
      if (listErr) return 'err';
      if (!L.eid || L.phase === 'idle') return 'idle';
      if (L.phase === 'lobby') return 'lobby';
      var now = GR2.now();
      if (L.phase === 'run') {
        if (L.t0 == null) return 'lobby';
        var cdEnd = L.t0 + CD * 1000, qEnd = cdEnd + L.limitSec * 1000;
        if (now < cdEnd) return 'cd:' + L.q + ':' + Math.max(1, Math.ceil((cdEnd - now) / 1000));
        if (now < qEnd) return 'q:' + L.q;
        return 'wait:' + L.q;
      }
      if (L.phase === 'reveal') return 'reveal:' + L.q;
      if (L.phase === 'board') return 'board:' + L.q;
      return 'idle';
    }

    function msgCard(icon, title, text) {
      var c = el('div', 'card lockscreen');
      c.appendChild(el('div', 'big', icon));
      if (title) c.appendChild(el('h2', 'neon-italic y', title));
      c.appendChild(el('p', '', text));
      return c;
    }

    function draw() {
      if (!alive) return;
      var key = stateKey();
      if (key !== viewKey) {
        viewKey = key; refs = {};
        host.innerHTML = '';
        build(key);
      }
      tickUi(key);
    }

    function build(key) {
      var k = key.split(':')[0];
      if (hist) { hist.destroy(); hist = null; }
      if (L.eid && L.q >= 0 && (k === 'q' || k === 'wait' || k === 'reveal' || k === 'cd' || k === 'board')) fetchMine();
      if (k === 'load') host.appendChild(el('div', 'empty', 'Yükleniyor…'));
      else if (k === 'err') host.appendChild(msgCard('📡', 'Bağlantı sorunu', listErr));
      else if (k === 'idle') {
        var c = el('div', 'card');
        c.appendChild(el('h2', 'neon-italic y', 'Kısa Etkinlik'));
        c.appendChild(el('div', 'empty', 'Şu anda aktif bir etkinlik yok.'));
        host.appendChild(c);
        var hbox = el('div', 'hist-box'); host.appendChild(hbox);
        hist = GR2.etkHistory(hbox, ctx);
      } else if (k === 'lobby') {
        host.appendChild(msgCard('🎮', L.title || 'Etkinlik', 'Etkinlik başlamak üzere. Hazır ol, bu sayfadan ayrılma.'));
      } else if (k === 'cd') {
        var w = el('div', 'card cd-card');
        w.appendChild(el('div', 'cd-t', 'Soru ' + (L.q + 1) + ' / ' + L.n));
        refs.digit = el('div', 'cd-big', key.split(':')[2]);
        w.appendChild(refs.digit);
        w.appendChild(el('div', 'cd-s', 'Hazır ol!'));
        host.appendChild(w);
      } else if (k === 'q' || k === 'wait') {
        buildQuestion(k === 'wait');
      } else if (k === 'reveal') {
        buildReveal();
      } else if (k === 'board') {
        buildBoard();
      }
    }

    function buildQuestion(over) {
      var qcard = el('div', 'qcard');
      var key = pickKey(), chosen = picks[key];
      var top = el('div', 'exam-top');
      top.appendChild(el('div', 'qnum', 'Soru ' + (L.q + 1) + ' / ' + L.n));
      refs.timer = el('div', 'exam-timer', '');
      top.appendChild(refs.timer);
      qcard.appendChild(top);
      var bw = el('div', 'tbar'); refs.bar = document.createElement('i'); bw.appendChild(refs.bar); qcard.appendChild(bw);
      qcard.appendChild(el('div', 'qtext', L.question.text));
      var list = el('div', 'opts'); refs.opts = [];
      L.question.options.forEach(function (o, j) {
        var b = el('button', 'opt' + (chosen === j ? ' sel' : ''));
        b.type = 'button';
        var bub = el('span', 'bubble'); bub.appendChild(el('b', '', LET[j]));
        if (chosen === j) GR2.pencil(bub, L.q * 17 + j + 3, false);
        b.appendChild(bub); b.appendChild(el('span', 'opt-text', o));
        b.disabled = over || chosen !== undefined;
        if (chosen !== undefined && chosen !== j) b.classList.add('dim');
        b.addEventListener('click', function () { choose(j, b, bub); });
        list.appendChild(b); refs.opts.push(b);
      });
      qcard.appendChild(list);
      refs.note = el('p', 'hint', chosen !== undefined ? 'Cevabın alındı. Diğer öğrencileri bekle.' : '');
      qcard.appendChild(refs.note);
      host.appendChild(qcard);
    }

    function choose(j, b, bub) {
      var key = pickKey();
      if (picks[key] !== undefined) return;
      var now = GR2.now();
      var qEnd = L.t0 + (CD + L.limitSec) * 1000;
      if (now >= qEnd) return;
      var eid = L.eid, q = L.q;
      picks[key] = j;
      refs.opts.forEach(function (o, i) { o.disabled = true; if (i !== j) o.classList.add('dim'); });
      b.classList.add('sel');
      GR2.pencil(bub, q * 17 + j + 3, true);
      refs.note.textContent = 'Cevabın alındı. Diğer öğrencileri bekle.';
      db.collection('eventAnswers').doc(eid + '_' + q + '_' + uid).set({
        eid: eid, q: q, uid: uid, pick: j, at: firebase.firestore.FieldValue.serverTimestamp()
      }).catch(function (e) {
        // Zaten kayıtlıysa (başka cihaz) sorun yok; değilse seçimi geri al
        db.collection('eventAnswers').doc(eid + '_' + q + '_' + uid).get().then(function (s) {
          if (s.exists) { picks[eid + '_' + q] = s.data().pick; }
          else { delete picks[eid + '_' + q]; ctx.toast('Cevabın kaydedilemedi' + (isPerm(e) ? ': süre dolmuş olabilir.' : '. İnternetini kontrol et.')); }
          viewKey = ''; draw();
        }).catch(function () { delete picks[eid + '_' + q]; viewKey = ''; draw(); });
      });
    }

    function buildReveal() {
      var key = pickKey(), chosen = picks[key];
      var c = el('div', 'qcard');
      var verdict, cls;
      if (chosen === undefined) { verdict = '⏱ Cevap vermedin'; cls = 'none'; }
      else if (chosen === L.correct) { verdict = '✔ Doğru!'; cls = 'ok'; }
      else { verdict = '✖ Yanlış'; cls = 'bad'; }
      c.appendChild(el('div', 'verdict ' + cls, verdict));
      c.appendChild(el('div', 'qnum', 'Soru ' + (L.q + 1) + ' / ' + L.n));
      c.appendChild(el('div', 'qtext', L.question.text));
      var list = el('div', 'opts');
      L.question.options.forEach(function (o, j) {
        var b = el('div', 'opt static' + (j === L.correct ? ' right' : '') + (chosen === j && j !== L.correct ? ' wrong' : ''));
        var bub = el('span', 'bubble'); bub.appendChild(el('b', '', LET[j]));
        if (chosen === j) GR2.pencil(bub, L.q * 17 + j + 3, false);
        b.appendChild(bub); b.appendChild(el('span', 'opt-text', o));
        if (j === L.correct) b.appendChild(el('span', 'tick', '✔'));
        else if (chosen === j) b.appendChild(el('span', 'tick x', '✖'));
        list.appendChild(b);
      });
      c.appendChild(list);
      c.appendChild(el('p', 'hint', 'Sıralama birazdan gösterilecek…'));
      host.appendChild(c);
    }

    function buildBoard() {
      var c = el('div', 'card');
      c.appendChild(el('h2', 'neon-italic y', 'Sıralama'));
      c.appendChild(el('p', 'desc', 'Soru ' + (L.q + 1) + ' / ' + L.n + ' sonrası ilk 10'));
      c.appendChild(leaderboard(L.top || [], uid));
      var ranks = rankList(L.scores || {}), mine = -1;
      ranks.forEach(function (r, i) { if (r.uid === uid) mine = i; });
      var inTop = (L.top || []).some(function (r) { return r.uid === uid; });
      if (mine >= 0 && !inTop) {
        var row = el('div', 'lb-row me sep');
        row.appendChild(el('span', 'lb-rank', String(mine + 1)));
        row.appendChild(GR2.avatar(uid, ctx.user.ad, 's28'));
        row.appendChild(el('span', 'lb-name', ctx.user.ad));
        row.appendChild(el('span', 'lb-score', ranks[mine].c + ' ✔ · ' + (Math.round(ranks[mine].t * 10) / 10) + ' sn'));
        c.appendChild(row);
      } else if (mine < 0) {
        c.appendChild(el('p', 'hint', 'Henüz sıralamada değilsin. Bir soruyu cevapladığında burada görünürsün.'));
      }
      c.appendChild(el('p', 'hint', 'Öğretmen devam edince sonraki soru başlayacak.'));
      host.appendChild(c);
    }

    function tickUi(key) {
      var k = key.split(':')[0];
      if (k === 'q' && refs.timer && L.t0 != null) {
        var now = GR2.now(), qEnd = L.t0 + (CD + L.limitSec) * 1000;
        var left = Math.max(0, qEnd - now);
        var s = Math.ceil(left / 1000);
        refs.timer.textContent = s + ' sn';
        refs.timer.className = 'exam-timer' + (s <= 5 ? ' crit' : s <= 10 ? ' warn' : '');
        refs.bar.style.width = (left / (L.limitSec * 1000) * 100) + '%';
      }
    }

    draw();
    return { destroy: destroy };
  };
})();
