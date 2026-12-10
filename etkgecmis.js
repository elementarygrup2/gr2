// =====================================================
// GR2 - Etkinlik Geçmişim (öğrenci)   panel: etk-gecmis
// Öğrencinin katıldığı bitmiş kısa etkinlikler: puan, her sorunun metni, seçenekleri ve işaretlediği şık.
// Kısa ve yüzeysel: derin analiz sadece öğretmen görür.
//   eventAnswers (kendi cevapları) + eventPublic/{eid} (sorular, doğru şık, sınıf doğru oranı, puan dağılımı)
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el, LET = 'ABCDEF';
  function tsMs(t) { if (t == null) return null; if (typeof t === 'number') return t; return t.toMillis ? t.toMillis() : null; }
  function btn(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }
  function isPerm(e) { return e && (e.code === 'permission-denied' || /permission/i.test(e.message || '')); }

  // Öğrenci "Kısa Etkinlik" sayfasında, etkinlik yokken altta gösterilir (ayrı panel yok)
  GR2.etkHistory = function (host, ctx) {
    var db = ctx.db, me = ctx.user.uid, alive = true, list = [], err = '', loaded = false;
    function destroy() { alive = false; }

    function load() {
      db.collection('eventAnswers').where('uid', '==', me).get().then(function (qs) {
        var by = {}, byAt = {};
        qs.forEach(function (d) { var x = d.data({ serverTimestamps: 'estimate' }); (by[x.eid] = by[x.eid] || {})[x.q] = x.pick; (byAt[x.eid] = byAt[x.eid] || {})[x.q] = tsMs(x.at); });
        var ids = Object.keys(by);
        return Promise.all(ids.map(function (id) {
          return db.collection('eventPublic').doc(id).get().then(function (s) { return s.exists ? { id: id, pub: s.data({ serverTimestamps: 'estimate' }), mine: by[id], at: byAt[id] || {} } : null; }).catch(function () { return null; });
        }));
      }).then(function (arr) {
        list = arr.filter(Boolean);
        list.forEach(function (x) { x.ms = tsMs(x.pub.endedAt) || 0; });
        list.sort(function (a, b) { return b.ms - a.ms; });
        loaded = true; err = '';
        if (alive) renderList();
      }).catch(function (e) {
        loaded = true; err = isPerm(e) ? 'Geçmiş etkinliklere ulaşılamadı. Lütfen öğretmenine haber ver.' : 'Yüklenemedi. İnternetini kontrol edip tekrar dene.';
        if (alive) renderList();
      });
    }

    function score(x) {
      var asked = x.pub.asked || [], ok = 0;
      asked.forEach(function (i) { if (x.mine[i] === x.pub.questions[i].correct) ok++; });
      return { ok: ok, n: asked.length };
    }

    function renderList() {
      if (!alive) return;
      host.innerHTML = '';
      var c = el('div', 'card');
      c.appendChild(el('h2', 'neon-italic y', 'Geçmiş Etkinliklerim'));
      c.appendChild(el('p', 'desc', 'Katıldığın kısa etkinlikler. Birine dokununca sorularını ve işaretlediğin şıkları görürsün.'));
      if (err) c.appendChild(el('p', 'err', err));
      if (!loaded) c.appendChild(el('div', 'empty', 'Yükleniyor…'));
      else if (!list.length && !err) c.appendChild(el('div', 'empty', 'Henüz katıldığın bitmiş bir etkinlik yok. Katıldığın etkinlikler bittikten sonra burada görünür.'));
      var tot = 0, totN = 0;
      list.forEach(function (x) { var s = score(x); tot += s.ok; totN += s.n; });
      if (list.length) {
        c.appendChild(GR2.ana.statGrid([[String(list.length), 'Katıldığın etkinlik'], [totN ? '%' + Math.round(tot / totN * 100) : '—', 'Genel doğru oranın']]));
      }
      list.forEach(function (x) {
        var s = score(x);
        var b = el('button', 'acard pick-card'); b.type = 'button';
        var top = el('div', 'arow-title');
        top.appendChild(el('span', '', x.pub.title || 'Etkinlik'));
        top.appendChild(el('span', 'bdg ' + (s.n && s.ok / s.n >= 0.7 ? 'st-open' : 'st-closing'), s.ok + ' / ' + s.n));
        b.appendChild(top);
        b.appendChild(el('div', 'arow-meta', (x.ms ? GR2.fmtKktc(x.ms).slice(0, 10) + ' · ' : '') + s.n + ' soru'));
        b.addEventListener('click', function () { renderOne(x); });
        c.appendChild(b);
      });
      host.appendChild(c);
    }

    function renderOne(x) {
      host.innerHTML = ''; window.scrollTo(0, 0);
      var c = el('div', 'card'), s = score(x), pub = x.pub;
      var top = el('div', 'card-top');
      top.appendChild(btn('sbtn', '← Geri', renderList));
      var t = el('div', 'card-top-t'); t.appendChild(el('h2', 'neon-italic y', pub.title || 'Etkinlik'));
      t.appendChild(el('div', 'steps', x.ms ? GR2.fmtKktc(x.ms).slice(0, 10) : '')); top.appendChild(t); c.appendChild(top);
      var line = s.ok + ' / ' + s.n + ' doğru';
      var cells = [[line, 'Puanın']];
      if (pub.scoreDist && pub.nPart > 1) {
        var below = 0, same = 0; pub.scoreDist.forEach(function (cnt, v) { if (v < s.ok) below += cnt; else if (v === s.ok) same += cnt; });
        var pr = Math.round((below + Math.max(0, same - 1) / 2) / Math.max(1, pub.nPart - 1) * 100);
        cells.push(['%' + Math.min(100, pr), 'Katılanların bu kadarından iyisin']);
      }
      c.appendChild(GR2.ana.statGrid(cells));
      // Kişisel analiz
      var dq = (pub.asked || []).map(function (i) {
        var q = pub.questions[i], st = pub.starts && pub.starts[i] > 0 ? pub.starts[i] : null, at = x.at && x.at[i];
        var lim = (pub.limits && pub.limits[i]) || 0, my = st && at ? Math.max(0, (at - st) / 1000) : -1;
        return {
          i: i, text: q.text, options: q.options, correct: q.correct, pick: typeof x.mine[i] === 'number' ? x.mine[i] : -1,
          rate: pub.rates && typeof pub.rates[i] === 'number' ? pub.rates[i] : -1,
          opt: pub.opt && pub.opt[i] && pub.opt[i].length ? pub.opt[i] : null,
          avgSec: pub.avgSec && typeof pub.avgSec[i] === 'number' ? pub.avgSec[i] : -1,
          mySec: my >= 0 && (!lim || my <= lim + 2) ? my : -1
        };
      });
      if (GR2.myAna) c.appendChild(GR2.myAna.buttons(host, { title: pub.title, qs: dq, nPart: pub.nPart || 0, scoreDist: pub.scoreDist || null }, function () { renderOne(x); }));
      (pub.asked || []).forEach(function (i) {
        var q = pub.questions[i], pick = x.mine[i], ok = pick === q.correct;
        var qc = el('div', 'sd-q ' + (ok ? 'ok' : 'bad'));
        var head = el('div', 'res-head');
        head.appendChild(el('b', '', 'Soru ' + (i + 1)));
        head.appendChild(el('span', 'res-mark', ok ? '✔ Doğru' : (pick === undefined ? '✖ Cevap vermedin' : '✖ Yanlış')));
        qc.appendChild(head);
        qc.appendChild(el('div', 'res-q', q.text));
        var opts = el('div', 'sd-opts');
        q.options.forEach(function (o, j) {
          var isPick = j === pick, isRight = j === q.correct;
          var r = el('div', 'sd-opt' + (isPick ? ' pick' : '') + (isRight ? ' right' : ''));
          var bub = el('span', 'bubble sm'); bub.appendChild(el('b', '', LET[j]));
          if (isPick && GR2.pencil) GR2.pencil(bub, i * 17 + j + 3, false);
          r.appendChild(bub); r.appendChild(el('span', 'opt-text', o));
          if (isPick) r.appendChild(el('span', 'tag', ok ? 'Senin cevabın ✔' : 'Senin cevabın ✖'));
          if (isRight && !isPick) r.appendChild(el('span', 'tag right-tag', '✔ Doğru cevap'));
          opts.appendChild(r);
        });
        qc.appendChild(opts);
        if (pub.rates && typeof pub.rates[i] === 'number' && pub.rates[i] >= 0) qc.appendChild(el('div', 'sd-note', 'Sınıfın %' + Math.round(pub.rates[i] * 100) + '\'i bu soruyu doğru yaptı.'));
        c.appendChild(qc);
      });
      host.appendChild(c);
    }

    renderList(); load();
    return { destroy: destroy, home: function () { renderList(); } };
  };
})();
