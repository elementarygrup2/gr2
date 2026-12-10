// =====================================================
// GR2 - Ödev sistemi (3. aşama)
//   create-asg : Öğretmen -> ödev oluşturma (taslak / yayınla / sil / cevapları yayınla)
//   odevlerim  : Öğrenci  -> ödevleri görme, kronometreli çözme, sonuç
//
// Firestore yapısı:
//   assignments/{id}            ödev bilgileri (sorusuz). Öğrenci sadece status=='published' olanları okur
//   assignmentQuestions/{id}    sorular ve şıklar. Öğrenci ancak "Başla"ya basınca (attempt oluşunca) okur
//   assignmentKeys/{id}         doğru cevaplar. Öğrenciye sadece öğretmen "cevapları yayınla" deyince açılır
//   attempts/{id}_{uid}         öğrencinin çözümü (cevaplar, süre bilgileri)
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;
  var LET = 'ABCDEF';
  var uidCounter = 0;

  function tsMs(t) {
    if (t == null) return null;
    if (typeof t === 'number') return t;
    if (t.toMillis) return t.toMillis();
    return null;
  }
  function errCode(e) { return (e && (e.code || e.message)) || '?'; }
  function isPerm(e) { return e && (e.code === 'permission-denied' || /permission/i.test(e.message || '')); }
  function normArr(a, n, fill) {
    var r = [];
    for (var i = 0; i < n; i++) r.push(a && typeof a[i] === 'number' ? a[i] : fill);
    return r;
  }
  function btn(cls, text, fn) {
    var b = el('button', cls, text);
    b.type = 'button';
    if (fn) b.addEventListener('click', fn);
    return b;
  }
  function fld(label, node, hint) {
    var w = el('div', 'field');
    node.id = node.id || 'f' + (++uidCounter);
    var l = el('label', '', label);
    l.htmlFor = node.id;
    w.appendChild(l);
    w.appendChild(node);
    if (hint) w.appendChild(el('p', 'hint', hint));
    return w;
  }
  function inp(type, val, attrs) {
    var i = document.createElement('input');
    i.type = type;
    i.value = val == null ? '' : val;
    for (var k in (attrs || {})) i.setAttribute(k, attrs[k]);
    return i;
  }

  // =====================================================
  //  ÖĞRETMEN: Creating Assignments
  // =====================================================
  GR2.panels['create-asg'] = function (host, ctx) {
    var db = ctx.db, uid = ctx.user.uid;
    var alive = true, unsub = null, timers = [];
    var items = [], loaded = false, listErr = '';
    var view = 'list', ed = null, busy = false, clockTimer = null;

    function every(fn, ms) { var t = setInterval(fn, ms); timers.push(t); return t; }
    function destroy() {
      alive = false;
      if (unsub) { try { unsub(); } catch (e) {} }
      unsub = null;
      timers.forEach(clearInterval);
      timers = [];
    }

    unsub = db.collection('assignments').onSnapshot(function (qs) {
      var arr = [];
      qs.forEach(function (d) { var x = d.data(); x.id = d.id; arr.push(x); });
      arr.sort(function (a, b) { return (tsMs(b.createdAt) || Date.now()) - (tsMs(a.createdAt) || Date.now()); });
      items = arr; loaded = true; listErr = '';
      if (alive && view === 'list') renderList();
    }, function (e) {
      loaded = true;
      listErr = isPerm(e) ? 'Erişim reddedildi. Güncel firestore.rules dosyasının Firebase\'de yayınlandığından emin ol.' : errCode(e);
      if (alive && view === 'list') renderList();
    });
    every(function () { if (alive && view === 'list' && loaded) renderList(); }, 20000);

    // ---------- Liste ----------
    function statusOf(a) {
      if (a.status !== 'published') return { key: 'draft', text: 'Taslak' };
      var now = GR2.now(), end = a.deadlineMs + a.durationMin * 60000;
      if (a.answersPublished) return { key: 'pub', text: 'Cevaplar yayınlandı' };
      if (now < a.deadlineMs) return { key: 'open', text: 'Açık' };
      if (now < end) return { key: 'closing', text: 'Son denemeler sürüyor' };
      return { key: 'closed', text: 'Kapandı' };
    }

    function runAct(b, fn) {
      if (busy) return;
      busy = true; b.disabled = true;
      Promise.resolve().then(fn).catch(function (e) {
        ctx.toast('Hata: ' + (isPerm(e) ? 'erişim reddedildi (güncel firestore.rules yayınlandı mı?)' : errCode(e)));
      }).then(function () { busy = false; if (alive) { b.disabled = false; } });
    }

    function rowFor(a) {
      var st = statusOf(a);
      var row = el('div', 'arow');
      var main = el('div', 'arow-main');
      var top = el('div', 'arow-title');
      top.appendChild(el('span', '', a.title || '(başlıksız)'));
      top.appendChild(el('span', 'bdg st-' + st.key, st.text));
      main.appendChild(top);
      var meta = a.numQuestions + ' soru · ' + a.numOptions + ' şık · ' + a.durationMin + ' dk';
      if (a.deadlineMs) meta += ' · son giriş ' + GR2.fmtKktc(a.deadlineMs);
      main.appendChild(el('div', 'arow-meta', meta));
      var act = el('div', 'arow-act');

      if (a.status !== 'published') {
        act.appendChild(btn('sbtn pri', 'Düzenle', function () { openEditor(a.id); }));
      } else if (!a.answersPublished) {
        var end = a.deadlineMs + a.durationMin * 60000;
        var ready = GR2.now() >= end;
        var pb = btn('sbtn pri', 'Cevapları yayınla', null);
        if (ready) {
          pb.addEventListener('click', function () {
            GR2.confirm({
              title: 'Cevaplar yayınlansın mı?',
              text: 'Öğrenciler hangi soruları doğru, hangilerini yanlış yaptığını görecek. Bu işlem geri alınamaz.',
              ok: 'Cevapları yayınla', cancel: 'Vazgeç'
            }).then(function (yes) {
              if (!yes) return;
              runAct(pb, function () {
                return db.collection('assignments').doc(a.id).update({
                  answersPublished: true,
                  answersPublishedAt: firebase.firestore.FieldValue.serverTimestamp()
                }).then(function () { ctx.toast('Cevaplar yayınlandı.'); });
              });
            });
          });
        } else {
          pb.disabled = true;
          pb.title = 'Şu zamandan sonra yayınlanabilir: ' + GR2.fmtKktc(end) + ' (KKTC saati)';
          main.appendChild(el('div', 'arow-meta', 'Cevaplar şu zamandan sonra yayınlanabilir: ' + GR2.fmtKktc(end) + ' (KKTC saati).'));
        }
        act.appendChild(pb);
      }
      act.appendChild(btn('sbtn dan', 'Sil', function () { removeAssignment(a); }));
      row.appendChild(main);
      row.appendChild(act);
      return row;
    }

    function removeAssignment(a) {
      GR2.confirm({
        title: 'Ödev silinsin mi?',
        text: '"' + (a.title || 'Başlıksız') + '" kalıcı olarak silinecek' +
          (a.status === 'published' ? ', öğrencilerin tüm denemeleriyle birlikte' : '') + '. Bu işlem geri alınamaz.',
        ok: 'Sil', cancel: 'Vazgeç', danger: true
      }).then(function (yes) {
        if (!yes || busy) return;
        busy = true;
        db.collection('attempts').where('aid', '==', a.id).get().then(function (qs) {
          var batch = db.batch();
          qs.forEach(function (d) { batch.delete(d.ref); });
          batch.delete(db.collection('assignmentQuestions').doc(a.id));
          batch.delete(db.collection('assignmentKeys').doc(a.id));
          batch.delete(db.collection('assignments').doc(a.id));
          return batch.commit();
        }).then(function () { ctx.toast('Ödev silindi.'); })
          .catch(function (e) { ctx.toast('Silinemedi: ' + (isPerm(e) ? 'erişim reddedildi' : errCode(e))); })
          .then(function () { busy = false; });
      });
    }

    function renderList() {
      view = 'list';
      host.innerHTML = '';
      var card = el('div', 'card');
      card.appendChild(el('h2', 'neon-italic y', 'Ödev Oluştur'));
      card.appendChild(el('p', 'desc', 'Sınıf için ödev oluştur. Yayınlanan ödev düzenlenemez, sadece silinebilir.'));

      if (listErr) card.appendChild(el('p', 'err', listErr));

      var drafts = items.filter(function (a) { return a.status !== 'published'; });
      var pubs = items.filter(function (a) { return a.status === 'published'; });

      if (drafts.length) {
        card.appendChild(el('div', 'notice warn',
          '📝 Elinde ' + drafts.length + (drafts.length === 1 ? ' taslak' : ' taslak') + '. Yayınlamayı unutma!'));
      }
      var nb = btn('btn inline', '＋ Yeni ödev', function () { openEditor(null); });
      card.appendChild(nb);

      if (!loaded) {
        card.appendChild(el('div', 'empty', 'Yükleniyor…'));
      } else if (!items.length && !listErr) {
        card.appendChild(el('div', 'empty', 'Henüz ödev yok. Oluşturmak için "Yeni ödev"e bas.'));
      }
      if (drafts.length) {
        card.appendChild(el('h3', 'sec-title', 'Taslaklar'));
        drafts.forEach(function (a) { card.appendChild(rowFor(a)); });
      }
      if (pubs.length) {
        card.appendChild(el('h3', 'sec-title', 'Yayınlananlar'));
        pubs.forEach(function (a) { card.appendChild(rowFor(a)); });
      }
      host.appendChild(card);
    }

    // ---------- Editör ----------
    function openEditor(id) {
      if (!id) {
        ed = { id: null, title: '', n: '', k: 4, dur: '', deadline: '', questions: [] };
        view = 'editor'; renderStep1();
        return;
      }
      var a = items.filter(function (x) { return x.id === id; })[0];
      if (!a || a.status === 'published') return;
      host.innerHTML = '';
      host.appendChild(el('div', 'card', 'Taslak yükleniyor…'));
      Promise.all([
        db.collection('assignmentQuestions').doc(id).get(),
        db.collection('assignmentKeys').doc(id).get()
      ]).then(function (r) {
        if (!alive) return;
        var qs = r[0].exists ? (r[0].data().questions || []) : [];
        var key = r[1].exists ? (r[1].data().correct || []) : [];
        ed = {
          id: id, title: a.title || '', n: a.numQuestions || '', k: a.numOptions || 4, dur: a.durationMin || '',
          deadline: a.deadlineMs ? GR2.kktcInputValue(a.deadlineMs) : '', questions: []
        };
        for (var i = 0; i < ed.n; i++) {
          var q = qs[i] || {};
          var opts = [];
          for (var j = 0; j < ed.k; j++) opts.push((q.options && q.options[j]) || '');
          ed.questions.push({ text: q.text || '', options: opts, correct: typeof key[i] === 'number' ? key[i] : -1 });
        }
        view = 'editor'; renderStep1();
      }).catch(function (e) {
        ctx.toast('Taslak yüklenemedi: ' + errCode(e));
        renderList();
      });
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

    // ----- 1. adım: ayarlar -----
    function renderStep1() {
      host.innerHTML = '';
      window.scrollTo(0, 0);
      var card = el('div', 'card');
      card.appendChild(backBar('← Geri', function () {
        GR2.confirm({ title: 'Düzenleyiciden çıkılsın mı?', text: 'Kaydetmediğin her şey kaybolacak.', ok: 'Çık', cancel: 'Kal', danger: true })
          .then(function (y) { if (y) renderList(); });
      }, ed.id ? 'Taslağı düzenle' : 'Yeni ödev', '1. adım / 2 · Ayarlar'));

      var title = inp('text', ed.title, { maxlength: '80', placeholder: 'örn. 3. Ünite Dilbilgisi Testi', autocomplete: 'off' });
      var n = inp('number', ed.n, { min: '1', max: '50', inputmode: 'numeric', placeholder: 'örn. 20' });
      var k = document.createElement('select');
      [2, 3, 4, 5].forEach(function (v) {
        var o = document.createElement('option'); o.value = v; o.textContent = v + ' şık (' + LET.slice(0, v).split('').join(', ') + ')';
        if (v === ed.k) o.selected = true; k.appendChild(o);
      });
      var dur = inp('number', ed.dur, { min: '1', max: '300', inputmode: 'numeric', placeholder: 'örn. 40' });
      var nowStr = GR2.kktcInputValue(GR2.now());
      var dl = inp('datetime-local', ed.deadline, { min: nowStr });

      card.appendChild(fld('Ödev başlığı', title));
      card.appendChild(fld('Soru sayısı (1-50)', n));
      card.appendChild(fld('Soru başına şık sayısı', k));
      card.appendChild(fld('Ödevin toplam süresi (dakika)', dur,
        'Süre, öğrenci Başla\'ya bastığı an başlar. Duraklatma yoktur.'));
      var dlf = fld('Son giriş zamanı (KKTC saati)', dl);
      var clock = el('p', 'hint');
      function tickClock() { clock.textContent = 'KKTC saati şimdi: ' + GR2.fmtKktc(GR2.now()) + '. Öğrenciler son giriş zamanından sonra başlayamaz.'; }
      tickClock();
      clearInterval(clockTimer);
      clockTimer = every(tickClock, 15000);
      dlf.appendChild(clock);
      card.appendChild(dlf);

      var err = el('p', 'err'); err.setAttribute('role', 'alert');
      card.appendChild(err);
      var next = btn('btn', 'Sonraki: soruları yaz →', function () {
        var t = title.value.trim(), nn = parseInt(n.value, 10), kk = parseInt(k.value, 10), dd = parseInt(dur.value, 10);
        var dms = GR2.parseKktcInput(dl.value);
        if (!t) return err.textContent = 'Lütfen bir başlık yaz.';
        if (!(nn >= 1 && nn <= 50)) return err.textContent = 'Soru sayısı 1 ile 50 arasında olmalı.';
        if (!(dd >= 1 && dd <= 300)) return err.textContent = 'Toplam süre 1 ile 300 dakika arasında olmalı.';
        if (!dms) return err.textContent = 'Lütfen son giriş tarihini ve saatini seç.';
        adjust(nn, kk).then(function (ok) {
          if (!ok) return;
          ed.title = t; ed.n = nn; ed.k = kk; ed.dur = dd; ed.deadline = dl.value;
          renderStep2();
        });
      });
      card.appendChild(next);
      host.appendChild(card);
    }

    // Soru/şık sayısı değişince diziyi uyarlar (veri kaybı olacaksa sorar)
    function adjust(nn, kk) {
      var loss = false, i, j;
      for (i = 0; i < ed.questions.length; i++) {
        var q = ed.questions[i];
        if (i >= nn && (q.text.trim() || q.options.some(function (o) { return o.trim(); }))) loss = true;
        else if (i < nn) for (j = kk; j < q.options.length; j++) if (q.options[j].trim()) loss = true;
      }
      function apply() {
        while (ed.questions.length > nn) ed.questions.pop();
        while (ed.questions.length < nn) ed.questions.push({ text: '', options: [], correct: -1 });
        ed.questions.forEach(function (q) {
          while (q.options.length > kk) q.options.pop();
          while (q.options.length < kk) q.options.push('');
          if (q.correct >= kk) q.correct = -1;
        });
        return true;
      }
      if (!loss) return Promise.resolve(apply());
      return GR2.confirm({
        title: 'Bazı yazılar silinsin mi?',
        text: 'Soru ya da şık sayısını azaltmak, oralara yazdıklarını silecek.',
        ok: 'Devam et', cancel: 'Vazgeç', danger: true
      }).then(function (y) { return y ? apply() : false; });
    }

    // ----- 2. adım: sorular -----
    function renderStep2() {
      host.innerHTML = '';
      window.scrollTo(0, 0);
      var card = el('div', 'card');
      card.appendChild(backBar('← Ayarlar', function () { renderStep1(); }, ed.title || 'Sorular', '2. adım / 2 · Sorular'));

      var chips = el('div', 'chips');
      [ed.n + ' questions', ed.k + ' options', ed.dur + ' dk', 'Son giriş ' + GR2.fmtKktc(GR2.parseKktcInput(ed.deadline))].forEach(function (t) {
        chips.appendChild(el('span', 'chipx', t));
      });
      card.appendChild(chips);
      card.appendChild(el('p', 'desc', 'Her soruyu ve şıklarını yaz. Doğru şıkkın yanındaki yuvarlak düğmeyi seç.'));

      var prog = el('div', 'prog-line');
      card.appendChild(prog);
      var cards = [];

      function isDone(q) {
        return q.text.trim() && q.options.every(function (o) { return o.trim(); }) && q.correct >= 0 && q.correct < ed.k;
      }
      function refresh() {
        var d = 0;
        ed.questions.forEach(function (q, i) {
          var ok = !!isDone(q);
          if (ok) d++;
          cards[i].classList.toggle('done', ok);
          if (ok) cards[i].classList.remove('invalid');
          cards[i].querySelector('.qed-state').textContent = ok ? '✓ Tamam' : 'Eksik';
        });
        prog.textContent = 'Tamamlanan: ' + d + ' / ' + ed.n;
      }

      ed.questions.forEach(function (q, i) {
        var c = el('div', 'qed');
        var head = el('div', 'qed-head');
        head.appendChild(el('b', '', 'Soru ' + (i + 1)));
        head.appendChild(el('span', 'qed-state', 'Eksik'));
        c.appendChild(head);
        var ta = document.createElement('textarea');
        ta.className = 'ta'; ta.rows = 3; ta.maxLength = 600; ta.value = q.text;
        ta.placeholder = 'Soruyu buraya yaz…';
        ta.setAttribute('aria-label', 'Soru ' + (i + 1));
        ta.addEventListener('input', function () { q.text = ta.value; refresh(); });
        c.appendChild(ta);
        q.options.forEach(function (o, j) {
          var r = el('div', 'oed');
          var rd = document.createElement('input');
          rd.type = 'radio'; rd.name = 'c' + i; rd.checked = q.correct === j;
          rd.setAttribute('aria-label', 'Şık ' + LET[j] + ' doğru şıktır');
          rd.addEventListener('change', function () { q.correct = j; refresh(); });
          var ltr = el('span', 'letter', LET[j]);
          var t = inp('text', o, { maxlength: '200', placeholder: 'Şık ' + LET[j], autocomplete: 'off' });
          t.setAttribute('aria-label', 'Soru ' + (i + 1) + ' şık ' + LET[j]);
          t.addEventListener('input', function () { q.options[j] = t.value; refresh(); });
          r.appendChild(rd); r.appendChild(ltr); r.appendChild(t);
          c.appendChild(r);
        });
        cards.push(c);
        card.appendChild(c);
      });
      refresh();

      var msg = el('p', 'err'); msg.setAttribute('role', 'alert');
      var bar = el('div', 'sticky-actions');
      var saveB = btn('btn ghost', 'Taslak olarak kaydet', function () { save(false); });
      var pubB = btn('btn', 'Yayınla', function () { save(true); });
      bar.appendChild(saveB); bar.appendChild(pubB);
      card.appendChild(msg);
      card.appendChild(bar);
      host.appendChild(card);

      function validateForPublish() {
        for (var i = 0; i < ed.questions.length; i++) {
          var q = ed.questions[i];
          var problem = null;
          if (!q.text.trim()) problem = 'soru metni boş';
          else {
            for (var j = 0; j < q.options.length; j++) if (!q.options[j].trim()) { problem = 'şık ' + LET[j] + ' boş'; break; }
            if (!problem && !(q.correct >= 0 && q.correct < ed.k)) problem = 'doğru şık seçilmemiş';
          }
          if (problem) return { i: i, text: (i + 1) + '. soru: ' + problem + '.' };
        }
        var dms = GR2.parseKktcInput(ed.deadline);
        if (!dms || dms < GR2.now() + 60000) return { i: -1, text: 'Son giriş zamanı en az bir dakika sonrası olmalı (KKTC saati). Ayarlar\'dan değiştir.' };
        return null;
      }

      function save(publish) {
        if (busy) return;
        msg.textContent = '';
        if (publish) {
          var p = validateForPublish();
          if (p) {
            msg.textContent = p.text;
            if (p.i >= 0) { cards[p.i].classList.add('invalid'); cards[p.i].scrollIntoView({ behavior: 'smooth', block: 'center' }); }
            return;
          }
        }
        var go = publish
          ? GR2.confirm({
              title: '"' + ed.title + '" yayınlansın mı?',
              text: 'Öğrenciler hemen "Ödevlerim" bölümünde görecek. Yayınladıktan sonra düzenleyemezsin, sadece silebilirsin.',
              ok: 'Yayınla', cancel: 'Vazgeç'
            })
          : Promise.resolve(true);
        go.then(function (yes) {
          if (!yes) return;
          busy = true; saveB.disabled = pubB.disabled = true;
          var isNew = !ed.id;
          var id = ed.id || db.collection('assignments').doc().id;
          var ts = firebase.firestore.FieldValue.serverTimestamp();
          var meta = {
            title: ed.title.trim(), numQuestions: ed.n, numOptions: ed.k, durationMin: ed.dur,
            deadlineMs: GR2.parseKktcInput(ed.deadline),
            status: publish ? 'published' : 'draft', answersPublished: false, updatedAt: ts
          };
          if (isNew) { meta.createdAt = ts; meta.createdBy = uid; meta.createdByName = ctx.user.ad; }
          if (publish) meta.publishedAt = ts;
          var batch = db.batch();
          batch.set(db.collection('assignments').doc(id), meta, { merge: true });
          batch.set(db.collection('assignmentQuestions').doc(id), {
            questions: ed.questions.map(function (q) {
              return { text: q.text.trim(), options: q.options.map(function (o) { return o.trim(); }) };
            })
          });
          batch.set(db.collection('assignmentKeys').doc(id), {
            correct: ed.questions.map(function (q) { return q.correct; })
          });
          batch.commit().then(function () {
            ed.id = id;
            ctx.toast(publish ? 'Yayınlandı! Öğrenciler artık görebilir.' : 'Taslak kaydedildi. Yayınlamayı unutma.');
            busy = false;
            renderList();
          }).catch(function (e) {
            busy = false; saveB.disabled = pubB.disabled = false;
            msg.textContent = 'Kaydedilemedi: ' + (isPerm(e)
              ? 'erişim reddedildi. Güncel firestore.rules dosyasının Firebase\'de yayınlandığından emin ol.'
              : errCode(e));
          });
        });
      }
    }

    renderList();
    return { destroy: destroy };
  };

  // =====================================================
  //  ÖĞRENCİ: Ödevlerim
  // =====================================================
  GR2.panels['odevlerim'] = function (host, ctx) {
    var db = ctx.db, uid = ctx.user.uid;

    if (ctx.isT) {
      var c = el('div', 'card');
      c.appendChild(el('h2', 'neon-italic y', 'Ödevlerim'));
      c.appendChild(el('p', 'desc', 'Bu, öğrenci panelidir. Ödevleri "Ödev Oluştur" bölümünde oluşturur, "Ödev Analizi" bölümünde incelersin.'));
      host.appendChild(c);
      return { destroy: function () {} };
    }

    var alive = true, view = 'list', unsubA = null, unsubT = null, timers = [], examStop = null;
    var assigns = {}, attempts = {}, gotA = false, gotT = false, listErr = '', lastSig = '', busy = false;

    function destroy() {
      alive = false;
      if (unsubA) { try { unsubA(); } catch (e) {} }
      if (unsubT) { try { unsubT(); } catch (e) {} }
      unsubA = unsubT = null;
      timers.forEach(clearInterval); timers = [];
      if (examStop) { try { examStop(); } catch (e) {} examStop = null; }
    }

    GR2.syncClock(db, uid);

    function readAttempt(d) {
      var x = d.data({ serverTimestamps: 'estimate' }) || {};
      return {
        aid: x.aid, answers: x.answers || [], answerSec: x.answerSec || [], spentSec: x.spentSec || [],
        startedMs: tsMs(x.startedAt) || GR2.now(), submittedMs: tsMs(x.submittedAt)
      };
    }

    function listenErr(e) {
      listErr = isPerm(e) ? 'Ödevler okunamadı (izin yok). Lütfen sayfayı yenile; sorun sürerse geliştiriciye haber ver.' : 'Ödevler yüklenemedi. (' + errCode(e) + ')';
      gotA = gotT = true;
      if (alive && view === 'list') renderList();
    }
    unsubA = db.collection('assignments').where('status', '==', 'published').onSnapshot(function (qs) {
      assigns = {};
      qs.forEach(function (d) { var x = d.data(); x.id = d.id; assigns[d.id] = x; });
      gotA = true; listErr = '';
      if (alive && view === 'list') renderList();
    }, listenErr);
    unsubT = db.collection('attempts').where('uid', '==', uid).onSnapshot(function (qs) {
      attempts = {};
      qs.forEach(function (d) { var t = readAttempt(d); attempts[t.aid] = t; });
      gotT = true;
      if (alive && view === 'list') renderList();
    }, listenErr);
    timers.push(setInterval(function () { if (alive && view === 'list') tickList(); }, 1000));

    // ---------- Durumlar ----------
    function stateOf(a, t, now) {
      if (a.answersPublished) return t ? 'results' : 'absent';
      if (t) {
        if (t.submittedMs) return 'submitted';
        return now < t.startedMs + a.durationMin * 60000 ? 'running' : 'timedout';
      }
      return now < a.deadlineMs ? 'open' : 'closed';
    }
    var BADGE = {
      open: 'Açık', running: 'Devam ediyor', submitted: 'Teslim edildi', timedout: 'Teslim edildi',
      closed: 'Süre doldu', results: 'Sonuç yayınlandı', absent: 'Girmedin'
    };
    function sorted() {
      var now = GR2.now();
      var arr = Object.keys(assigns).map(function (id) { return assigns[id]; });
      function rank(a) { var s = stateOf(a, attempts[a.id], now); return (s === 'running' ? 0 : s === 'open' ? 1 : 2); }
      arr.sort(function (a, b) {
        var ra = rank(a), rb = rank(b);
        if (ra !== rb) return ra - rb;
        return ra < 2 ? a.deadlineMs - b.deadlineMs : b.deadlineMs - a.deadlineMs;
      });
      return arr;
    }
    function signature() {
      var now = GR2.now();
      return sorted().map(function (a) { return a.id + ':' + stateOf(a, attempts[a.id], now); }).join('|');
    }
    function tickList() {
      if (!gotA || !gotT) return;
      var s = signature();
      if (s !== lastSig) { renderList(); return; }
      var now = GR2.now();
      host.querySelectorAll('[data-cd]').forEach(function (n) {
        n.textContent = GR2.fmtDur(Math.ceil((+n.getAttribute('data-cd') - now) / 1000));
      });
    }

    // ---------- Liste ----------
    function renderList() {
      view = 'list';
      host.innerHTML = '';
      var card = el('div', 'card');
      card.appendChild(el('h2', 'neon-italic y', 'Ödevlerim'));
      card.appendChild(el('p', 'lead', 'Sorumlu olduğun ödevler burada bulunmaktadır.'));
      if (listErr) card.appendChild(el('p', 'err', listErr));
      var arr = sorted();
      lastSig = signature();
      if (!(gotA && gotT)) card.appendChild(el('div', 'empty', 'Yükleniyor…'));
      else if (!arr.length && !listErr) card.appendChild(el('div', 'empty', 'Henüz yayınlanmış bir ödev yok.'));
      var now0 = GR2.now(), act = [], old = [];
      arr.forEach(function (a) {
        var s0 = stateOf(a, attempts[a.id], now0);
        (s0 === 'results' || s0 === 'absent' || s0 === 'closed' ? old : act).push(a);
      });
      if (gotA && gotT && arr.length && !act.length) card.appendChild(el('div', 'empty', 'Şu an aktif bir ödevin yok.'));
      act.forEach(function (a) { card.appendChild(assignCard(a)); });
      host.appendChild(card);
      if (gotA && gotT && old.length) {
        var hc = el('div', 'card');
        hc.appendChild(el('h2', 'neon-italic y', 'Geçmiş Ödevlerim'));
        hc.appendChild(el('p', 'desc', 'Süresi bitmiş ödevlerin. Sonucu yayınlananlara dokununca sorularını, işaretlediğin ve doğru şıkları görürsün.'));
        var tot = 0, totN = 0, cnt = 0;
        old.forEach(function (a) { var p = pastScore[a.id]; if (p) { tot += p.ok; totN += p.n; cnt++; } });
        if (cnt) hc.appendChild(GR2.ana.statGrid([[String(cnt), 'Sonucu görülen ödev'], [totN ? '%' + Math.round(tot / totN * 100) : '—', 'Genel doğru oranın']]));
        old.forEach(function (a) { hc.appendChild(assignCard(a)); });
        host.appendChild(hc);
        loadPastScores(old);
      }
    }

    // Geçmiş ödev puanları (cevaplar yayınlanmışsa anahtar okunur, puan hesaplanır)
    var pastScore = {}, pastReq = {};
    function loadPastScores(old) {
      old.forEach(function (a) {
        var t = attempts[a.id];
        if (!t || !a.answersPublished || pastReq[a.id]) return;
        pastReq[a.id] = true;
        db.collection('assignmentKeys').doc(a.id).get().then(function (s) {
          var key = s.exists ? (s.data().correct || []) : [];
          var ans = normArr(t.answers, a.numQuestions, -1), ok = 0;
          for (var i = 0; i < a.numQuestions; i++) if (ans[i] >= 0 && ans[i] === key[i]) ok++;
          pastScore[a.id] = { ok: ok, n: a.numQuestions };
          if (alive && view === 'list') renderList();
        }).catch(function () { pastReq[a.id] = false; });
      });
    }

    function assignCard(a) {
      var t = attempts[a.id], now = GR2.now(), st = stateOf(a, t, now);
      var c = el('div', 'acard st-' + st);
      var top = el('div', 'arow-title');
      top.appendChild(el('span', '', a.title));
      top.appendChild(el('span', 'bdg st-' + st, (st === 'results' && pastScore[a.id]) ? pastScore[a.id].ok + ' / ' + pastScore[a.id].n : BADGE[st]));
      c.appendChild(top);
      c.appendChild(el('div', 'arow-meta', a.numQuestions + ' soru · ' + a.durationMin + ' dakika' + (st === 'results' || st === 'closed' || st === 'absent' ? ' · ' + GR2.fmtKktc(a.deadlineMs).slice(0, 10) : '')));

      var info = el('div', 'a-info'), action = null;
      if (st === 'open') {
        info.textContent = 'Son giriş: ' + GR2.fmtKktc(a.deadlineMs) + ' (KKTC saati). Başla\'ya bastığın an ' + a.durationMin + ' dakikalık süren başlar.';
        action = btn('btn inline', 'Başla', function () { startAttempt(a, this); });
      } else if (st === 'running') {
        info.appendChild(document.createTextNode('Kalan süren: '));
        var cd = el('b', 'cd', GR2.fmtDur(Math.ceil((t.startedMs + a.durationMin * 60000 - now) / 1000)));
        cd.setAttribute('data-cd', String(t.startedMs + a.durationMin * 60000));
        info.appendChild(cd);
        action = btn('btn inline', 'Devam et', function () { resumeAttempt(a, this); });
      } else if (st === 'submitted') {
        info.textContent = 'Ödevin teslim edildi. Öğretmenin cevapları yayınladığında sonucunu burada görebileceksin.';
      } else if (st === 'timedout') {
        info.textContent = 'Süren doldu; kayıtlı cevapların teslim sayıldı. Öğretmenin cevapları yayınladığında sonucunu burada görebileceksin.';
      } else if (st === 'closed') {
        info.textContent = 'Bu ödevin süresi doldu.';
      } else if (st === 'results') {
        info.textContent = 'Öğretmenin cevapları yayınladı.';
        action = btn('btn inline', 'Sonucu gör', function () { showResult(a, t, this); });
      } else if (st === 'absent') {
        info.textContent = 'Bu ödeve girmedin.';
      }
      c.appendChild(info);
      if (action) c.appendChild(action);
      return c;
    }

    // ---------- Başlat / devam et ----------
    function loadQuestions(a) {
      return db.collection('assignmentQuestions').doc(a.id).get().then(function (s) {
        var qs = s.exists ? (s.data().questions || []) : [];
        if (qs.length !== a.numQuestions) throw { code: 'bad-data', message: 'Sorular eksik yüklendi.' };
        return qs;
      });
    }
    function guard(b, fn) {
      if (busy) return;
      busy = true; b.disabled = true;
      var old = b.textContent; b.textContent = '…';
      Promise.resolve().then(fn).catch(function (e) {
        ctx.toast(isPerm(e) ? 'Bu ödev şu anda başlatılamıyor (süre dolmuş olabilir).' : 'Bir sorun oluştu: ' + errCode(e));
      }).then(function () {
        busy = false;
        if (alive && view === 'list') { b.disabled = false; b.textContent = old; }
      });
    }

    function attemptRef(a) { return db.collection('attempts').doc(a.id + '_' + uid); }

    function startAttempt(a, b) {
      guard(b, function () {
        return GR2.syncClock(db, uid).then(function () {
          if (GR2.now() >= a.deadlineMs) { ctx.toast('Bu ödevin süresi doldu.'); return; }
          return GR2.confirm({
            title: 'Hazır mısın?',
            text: 'Başla\'ya bastığın an ' + a.durationMin + ' dakikalık süren başlar ve durdurulamaz. Süre bitince ödevin kendiliğinden teslim edilir. Tüm soruları işaretlemen gerekir.',
            ok: 'Başla', cancel: 'Vazgeç'
          }).then(function (yes) {
            if (!yes) return;
            var ref = attemptRef(a);
            return ref.get().then(function (ex) {
              if (ex.exists) return ex;   // başka cihazda zaten başlamış
              return ref.set({
                aid: a.id, uid: uid,
                startedAt: firebase.firestore.FieldValue.serverTimestamp(),
                answers: normArr([], a.numQuestions, -1),
                answerSec: normArr([], a.numQuestions, 0),
                spentSec: normArr([], a.numQuestions, 0)
              }).then(function () { return ref.get({ source: 'server' }); });
            }).then(function (snap) {
              var t = readAttempt(snap);
              return loadQuestions(a).then(function (qs) { runExam(a, t, qs); });
            });
          });
        });
      });
    }

    function resumeAttempt(a, b) {
      guard(b, function () {
        return GR2.syncClock(db, uid).then(function () {
          return attemptRef(a).get({ source: 'server' });
        }).then(function (snap) {
          if (!snap.exists) return;
          var t = readAttempt(snap);
          if (t.submittedMs) return;   // başka cihazda teslim edilmiş; liste kendini yeniler
          return loadQuestions(a).then(function (qs) { runExam(a, t, qs); });
        });
      });
    }

    // ---------- Sınav ekranı ----------
    function runExam(a, t, qs) {
      view = 'exam';
      window.scrollTo(0, 0);
      var n = a.numQuestions, k = a.numOptions;
      var startedMs = t.startedMs, endMs = startedMs + a.durationMin * 60000;
      var answers = normArr(t.answers, n, -1);
      var answerSec = normArr(t.answerSec, n, 0);
      var spentMs = normArr(t.spentSec, n, 0).map(function (s) { return s * 1000; });
      var cur = Math.max(0, answers.indexOf(-1));
      var finished = false, saving = false, dirty = false, ticks = 0, retryT = null, ivT = null;
      var ref = attemptRef(a);

      host.innerHTML = '';
      var root = el('div', 'exam');

      // Üst şerit: başlık + sayaç
      var top = el('div', 'exam-top');
      top.appendChild(el('div', 'exam-title', a.title));
      var timerEl = el('div', 'exam-timer', '--:--');
      top.appendChild(timerEl);
      root.appendChild(top);

      var progWrap = el('div', 'exam-prog');
      var bar = el('span', 'bar'); var barI = document.createElement('i'); bar.appendChild(barI);
      var progTxt = el('span', 'prog-txt');
      var saveTxt = el('span', 'save-txt', '');
      progWrap.appendChild(bar); progWrap.appendChild(progTxt); progWrap.appendChild(saveTxt);
      root.appendChild(progWrap);

      var nav = el('div', 'qnav');
      var chips = [];
      for (var i = 0; i < n; i++) {
        (function (i) {
          var ch = btn('qchip', String(i + 1), function () { goTo(i); });
          ch.setAttribute('aria-label', (i + 1) + '. soru');
          chips.push(ch); nav.appendChild(ch);
        })(i);
      }
      root.appendChild(nav);

      var qcard = el('div', 'qcard');
      root.appendChild(qcard);

      var actions = el('div', 'exam-actions');
      var prevB = btn('btn ghost', '‹ Önceki', function () { goTo(cur - 1); });
      var nextB = btn('btn ghost', 'Sonraki ›', function () { goTo(cur + 1); });
      actions.appendChild(prevB); actions.appendChild(nextB);
      root.appendChild(actions);

      var finWrap = el('div', 'exam-finish');
      var finHint = el('p', 'hint');
      var finB = btn('btn', 'Ödevi teslim et', function () {
        GR2.confirm({
          title: 'Ödevi teslim et?',
          text: 'Teslim ettikten sonra cevaplarını değiştiremezsin.',
          ok: 'Teslim et', cancel: 'Geri dön'
        }).then(function (y) { if (y) finish('manual'); });
      });
      finWrap.appendChild(finHint); finWrap.appendChild(finB);
      root.appendChild(finWrap);
      host.appendChild(root);

      function answeredCount() { return answers.filter(function (x) { return x >= 0; }).length; }

      function renderQ(animIdx) {
        qcard.innerHTML = '';
        var q = qs[cur];
        qcard.appendChild(el('div', 'qnum', 'Soru ' + (cur + 1) + ' / ' + n));
        qcard.appendChild(el('div', 'qtext', q.text));
        var list = el('div', 'opts');
        for (var j = 0; j < k; j++) {
          (function (j) {
            var o = el('button', 'opt' + (answers[cur] === j ? ' sel' : ''));
            o.type = 'button';
            o.setAttribute('aria-pressed', answers[cur] === j ? 'true' : 'false');
            var bub = el('span', 'bubble');
            bub.appendChild(el('b', '', LET[j]));
            if (answers[cur] === j) GR2.pencil(bub, cur * 17 + j + 3, animIdx === j);
            o.appendChild(bub);
            o.appendChild(el('span', 'opt-text', q.options[j]));
            o.addEventListener('click', function () { select(j); });
            list.appendChild(o);
          })(j);
        }
        qcard.appendChild(list);
        prevB.disabled = cur === 0;
        nextB.disabled = cur === n - 1;
        updateChips();
      }

      function updateChips() {
        chips.forEach(function (ch, i) {
          ch.classList.toggle('done', answers[i] >= 0);
          ch.classList.toggle('cur', i === cur);
        });
      }
      function updateProgress() {
        var d = answeredCount();
        barI.style.width = (d / n * 100) + '%';
        progTxt.textContent = d + ' / ' + n + ' cevaplandı';
        var empty = [];
        answers.forEach(function (x, i) { if (x < 0) empty.push(i + 1); });
        finB.disabled = empty.length > 0;
        finHint.textContent = empty.length
          ? 'Boş soru bırakamazsın. İşaretlemediğin sorular: ' + empty.join(', ')
          : 'Hepsini işaretledin. Hazırsan teslim edebilirsin.';
      }
      function goTo(i) {
        if (finished || i < 0 || i >= n) return;
        cur = i; renderQ();
        qcard.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      function select(j) {
        if (finished || answers[cur] === j) return;
        answers[cur] = j;
        answerSec[cur] = Math.max(0, Math.round((GR2.now() - startedMs) / 1000));
        renderQ(j); updateProgress(); queueSave();
      }

      // ----- Kaydetme -----
      function payload() {
        return {
          answers: answers.slice(), answerSec: answerSec.slice(),
          spentSec: spentMs.map(function (ms) { return Math.round(ms / 1000); })
        };
      }
      function setStatus(s) { saveTxt.textContent = s; }
      function queueSave() { dirty = true; if (!saving) flush(); }
      function flush() {
        if (!dirty || finished) return;
        saving = true; dirty = false; setStatus('Kaydediliyor…');
        ref.update(payload()).then(function () {
          saving = false; setStatus('✓ Kaydedildi');
          if (dirty) flush();
        }).catch(function (e) {
          saving = false; dirty = true;
          if (isPerm(e)) { if (!finished) finish('timeout'); return; }
          setStatus('⚠ Kaydedilemedi, yeniden deneniyor…');
          clearTimeout(retryT); retryT = setTimeout(flush, 3000);
        });
      }

      // ----- Teslim -----
      function stopTimers() { clearInterval(ivT); clearTimeout(retryT); document.removeEventListener('visibilitychange', onVis); }
      function finish(reason) {
        if (finished) return;
        finished = true; stopTimers();
        examStop = null;
        showBusy('Ödevin teslim ediliyor…');
        submit(reason);
      }
      function submit(reason) {
        var data = payload();
        data.submittedAt = firebase.firestore.FieldValue.serverTimestamp();
        data.submitReason = reason;
        ref.update(data).then(function () {
          showDone(reason);
        }).catch(function (e) {
          if (isPerm(e)) { showDone('late'); return; }
          showRetry(reason);
        });
      }
      function showBusy(msg) {
        host.innerHTML = '';
        var c = el('div', 'card lockscreen');
        c.appendChild(el('div', 'big', '⏳'));
        c.appendChild(el('p', '', msg));
        host.appendChild(c);
      }
      function showRetry(reason) {
        host.innerHTML = '';
        var c = el('div', 'card lockscreen');
        c.appendChild(el('div', 'big', '📡'));
        c.appendChild(el('h2', 'neon-italic r', 'Teslim edilemedi'));
        c.appendChild(el('p', '', 'İnternet bağlantın kopmuş olabilir. Bağlantıyı kontrol edip tekrar dene. Cevapların cihazında duruyor.'));
        var b = btn('btn inline', 'Tekrar dene', function () { showBusy('Ödevin teslim ediliyor…'); submit(reason); });
        c.appendChild(b);
        host.appendChild(c);
      }
      function showDone(reason) {
        view = 'done';
        window.scrollTo(0, 0);
        host.innerHTML = '';
        var c = el('div', 'card lockscreen');
        c.appendChild(el('div', 'big', reason === 'manual' ? '✅' : '⏰'));
        c.appendChild(el('h2', 'neon-italic y', reason === 'manual' ? 'Ödevin teslim edildi' : 'Süre doldu'));
        c.appendChild(el('p', '', reason === 'manual'
          ? 'Teşekkürler! Öğretmenin cevapları yayınladığında sonucunu Ödevlerim bölümünde görebileceksin.'
          : 'Kayıtlı cevapların teslim sayıldı. Öğretmenin cevapları yayınladığında sonucunu Ödevlerim bölümünde görebileceksin.'));
        c.appendChild(btn('btn inline', 'Ödevlerime dön', function () { renderList(); }));
        host.appendChild(c);
      }

      // ----- Sayaç + soru başına süre -----
      var lastTick = Date.now();
      function onVis() { lastTick = Date.now(); }
      document.addEventListener('visibilitychange', onVis);
      function updateTimer(remMs) {
        var s = Math.max(0, Math.ceil(remMs / 1000));
        timerEl.textContent = GR2.fmtDur(s);
        timerEl.classList.toggle('warn', s <= 300 && s >= 60);
        timerEl.classList.toggle('crit', s < 60);
      }
      ivT = setInterval(function () {
        var nowL = Date.now(), dt = nowL - lastTick; lastTick = nowL;
        if (document.visibilityState === 'visible' && !finished) spentMs[cur] += Math.min(dt, 2000);
        var rem = endMs - GR2.now();
        updateTimer(rem);
        if (rem <= 0 && !finished) { finish('timeout'); return; }
        if (++ticks % 40 === 0) queueSave();   // yaklaşık 20 sn'de bir süre bilgisini kaydet
      }, 500);

      // Panelden ayrılırsa (başka menüye geçerse) son durumu kaydet, ama teslim etme
      examStop = function () {
        if (finished) return;
        finished = true; stopTimers();
        try { ref.update(payload()); } catch (e) {}
      };

      renderQ(); updateProgress(); updateTimer(endMs - GR2.now());
      if (endMs - GR2.now() <= 0) finish('timeout');
    }

    // ---------- Sonuç ekranı (cevaplar yayınlandıktan sonra) ----------
    function showResult(a, t, b) {
      guard(b, function () {
        return Promise.all([
          loadQuestions(a),
          db.collection('assignmentKeys').doc(a.id).get(),
          db.collection('assignmentPublic').doc(a.id).get().then(function (s) { return s.exists ? s.data() : null; }).catch(function () { return null; })
        ]).then(function (r) {
          var qs = r[0], key = r[1].exists ? (r[1].data().correct || []) : [], pub = r[2];
          function draw() {
          view = 'result';
          window.scrollTo(0, 0);
          host.innerHTML = '';
          var card = el('div', 'card');
          var topB = el('div', 'card-top');
          topB.appendChild(btn('sbtn', '← Ödevlerim', function () { renderList(); }));
          var tt = el('div', 'card-top-t');
          tt.appendChild(el('h2', 'neon-italic y', a.title));
          topB.appendChild(tt);
          card.appendChild(topB);

          var answers = normArr(t.answers, a.numQuestions, -1);
          var okCount = 0;
          var rows = [];
          qs.forEach(function (q, i) {
            var ok = answers[i] >= 0 && answers[i] === key[i];
            if (ok) okCount++;
            var row = el('div', 'res-row ' + (ok ? 'res-ok' : 'res-bad'));
            var h = el('div', 'res-head');
            h.appendChild(el('b', '', (i + 1) + '. Soru'));
            h.appendChild(el('span', 'res-mark', ok ? '✔ Doğru' : '✖ Yanlış'));
            row.appendChild(h);
            row.appendChild(el('div', 'res-q', q.text));
            var opts = el('div', 'sd-opts');
            q.options.forEach(function (o, j) {
              var mine = j === answers[i], right = j === key[i];
              var orow = el('div', 'sd-opt' + (mine ? ' pick' : '') + (right ? ' right' : ''));
              var bub = el('span', 'bubble sm');
              bub.appendChild(el('b', '', LET[j]));
              if (mine) GR2.pencil(bub, i * 17 + j + 3, false);
              orow.appendChild(bub);
              orow.appendChild(el('span', 'opt-text', o));
              if (mine) orow.appendChild(el('span', 'tag', ok ? 'Senin cevabın ✔' : 'Senin cevabın ✖'));
              if (right && !mine) orow.appendChild(el('span', 'tag right-tag', '✔ Doğru cevap'));
              opts.appendChild(orow);
            });
            row.appendChild(opts);
            if (pub && pub.rates && typeof pub.rates[i] === 'number' && pub.rates[i] >= 0) row.appendChild(el('div', 'sd-note', 'Sınıfın %' + Math.round(pub.rates[i] * 100) + '\'i bu soruyu doğru yaptı.'));
            if (answers[i] < 0) row.appendChild(el('div', 'res-a', 'Bu soruyu işaretlemedin.'));
            rows.push(row);
          });
          var sum = el('div', 'res-sum');
          sum.appendChild(el('span', 'res-big', okCount + ' / ' + qs.length));
          sum.appendChild(el('span', '', 'doğru · ' + (qs.length - okCount) + ' yanlış'));
          card.appendChild(sum);
          if (pub && pub.scoreDist && pub.nPart > 1) {
            var below = 0, same = 0; pub.scoreDist.forEach(function (cnt, v) { if (v < okCount) below += cnt; else if (v === okCount) same += cnt; });
            var pr = Math.round((below + Math.max(0, same - 1) / 2) / Math.max(1, pub.nPart - 1) * 100);
            card.appendChild(GR2.ana.statGrid([['%' + Math.min(100, pr), 'Katılanların bu kadarından iyisin'], [String(pub.nPart), 'Katılan öğrenci']]));
          }
          // Kişisel analiz (sadece kendi sonucu + sınıfın toplu özeti)
          var spent = normArr(t.spentSec, a.numQuestions, 0);
          var dq = qs.map(function (q, i) {
            return {
              i: i, text: q.text, options: q.options, correct: key[i], pick: answers[i],
              rate: pub && pub.rates && typeof pub.rates[i] === 'number' ? pub.rates[i] : -1,
              opt: pub && pub.opt && pub.opt[i] && pub.opt[i].length ? pub.opt[i] : null,
              avgSec: pub && pub.avgSec && typeof pub.avgSec[i] === 'number' ? pub.avgSec[i] : -1,
              mySec: answers[i] >= 0 && spent[i] > 0 ? spent[i] : -1
            };
          });
          if (GR2.myAna) card.insertBefore(GR2.myAna.buttons(host, { title: a.title, qs: dq, nPart: pub ? pub.nPart : 0, scoreDist: pub ? pub.scoreDist : null }, draw), sum.nextSibling);
          rows.forEach(function (r) { card.appendChild(r); });
          host.appendChild(card);
          }
          draw();
        });
      });
    }

    renderList();
    return { destroy: destroy };
  };
})();
