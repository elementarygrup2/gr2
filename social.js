// =====================================================
// GR2 - Sosyal paneli   panel: sohbet  (başlık: "Sosyal")
//   Alt çubuk: solda "Gönderiler", sağda "Sohbetler".
//   Gönderiler: herkes gönderi paylaşır ya da soru sorar, @ ile birini etiketler,
//   yanıtlar, beğenir. Etiketlenen / yanıt alan kişiye sağ üstteki 🔔 kutusuna bildirim gider.
//
// Firestore:
//   posts/{id}    { from, text, kind:'post'|'question', tg:{uid:ad}, img?, at, rc, likes:{uid:true},
//                   [deleted, answered:replyId, pinned] }
//   replies/{id}  { pid, from, text, tg, at, [deleted] }
//   notifs/{id}   bildirim (notifs.js)
//   reports/{id}  gönderi raporu (raporla.js / reports.js)
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el, N = GR2.notify;
  var MAXP = 1000, MAXR = 600;

  function tsMs(t) { if (t == null) return null; if (typeof t === 'number') return t; return t.toMillis ? t.toMillis() : null; }
  function isPerm(e) { return e && (e.code === 'permission-denied' || /permission/i.test(e.message || '')); }
  function btn(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }
  function fold(s) { return GR2.ana && GR2.ana.fold ? GR2.ana.fold(s) : String(s).toLocaleLowerCase('tr'); }
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  // "şimdi", "5 dk", "3 sa", "2 g", sonra tarih
  GR2.relTime = function (ms) {
    var d = Math.max(0, GR2.now() - ms), m = Math.floor(d / 60000);
    if (m < 1) return 'şimdi';
    if (m < 60) return m + ' dk';
    var h = Math.floor(m / 60); if (h < 24) return h + ' sa';
    var g = Math.floor(h / 24); if (g < 7) return g + ' g';
    return GR2.fmtKktc(ms).slice(0, 5);
  };

  // ---------- Etiketleme (@) ----------
  // Yazı kutusuna @ yazınca öneri listesi çıkar; seçilen kişiler picked içinde tutulur.
  GR2.tagging = function (wrap, ta, dirFn, me) {
    var picked = {}, pop = el('div', 'tagpop'); pop.hidden = true; wrap.appendChild(pop);
    function caretQuery() {
      var v = ta.value, c = ta.selectionStart == null ? v.length : ta.selectionStart;
      var m = /@([^@\n]{0,24})$/.exec(v.slice(0, c));
      return m ? { q: m[1], start: c - m[0].length, end: c } : null;
    }
    function show() {
      var cq = caretQuery();
      if (!cq) { pop.hidden = true; return; }
      var q = fold(cq.q).trim();
      var list = dirFn().filter(function (d) { return d.uid !== me && (!q || fold(d.ad).indexOf(q) >= 0); }).slice(0, 6);
      if (!list.length) { pop.hidden = true; return; }
      pop.innerHTML = '';
      list.forEach(function (d) {
        var b = btn('tagit', '', function () { pick(d, cq); });
        b.appendChild(GR2.avatar(d.uid, d.ad, 's24'));
        b.appendChild(el('span', 'tn', d.ad));
        if (d.staff) b.appendChild(el('span', 'ctag', d.staff));
        pop.appendChild(b);
      });
      pop.hidden = false;
    }
    function pick(d, cq) {
      var v = ta.value;
      ta.value = v.slice(0, cq.start) + '@' + d.ad + ' ' + v.slice(cq.end);
      picked[d.uid] = d.ad;
      pop.hidden = true;
      ta.focus();
      var pos = cq.start + d.ad.length + 2;
      try { ta.setSelectionRange(pos, pos); } catch (e) {}
    }
    ta.addEventListener('input', show);
    ta.addEventListener('click', show);
    ta.addEventListener('blur', function () { setTimeout(function () { pop.hidden = true; }, 200); });
    return {
      // metinde gerçekten geçen etiketler: { uid: ad } (en çok 5)
      get: function () {
        var o = {}, n = 0;
        Object.keys(picked).forEach(function (u) { if (n < 5 && ta.value.indexOf('@' + picked[u]) >= 0) { o[u] = picked[u]; n++; } });
        return o;
      },
      clear: function () { picked = {}; pop.hidden = true; }
    };
  };

  // Metni düz yazı olarak bas, etiketleri vurgula (innerHTML kullanılmaz)
  GR2.richText = function (parent, text, tg, onTag) {
    var names = Object.keys(tg || {}).map(function (u) { return { uid: u, ad: tg[u] }; })
      .sort(function (a, b) { return b.ad.length - a.ad.length; });
    if (!names.length) { parent.appendChild(document.createTextNode(text)); return; }
    var re = new RegExp('(' + names.map(function (n) { return esc('@' + n.ad); }).join('|') + ')', 'g');
    text.split(re).forEach(function (part) {
      var hit = names.filter(function (n) { return part === '@' + n.ad; })[0];
      if (hit) {
        var s = el('button', 'mention', part); s.type = 'button';
        s.addEventListener('click', function (e) { e.stopPropagation(); if (onTag) onTag(hit); });
        parent.appendChild(s);
      } else if (part) parent.appendChild(document.createTextNode(part));
    });
  };

  // ---------- Gönderiler ----------
  GR2.postsPanel = function (host, ctx) {
    var db = ctx.db, me = ctx.user.uid, isT = ctx.isT, alive = true;
    var loadedDir = false, dir = [], dmap = {}, posts = [], loaded = false, err = '', view = 'feed', openId = null;
    var replies = [], rLoaded = false, feedUnsub = null, postUnsub = null, repUnsub = null, menuEl = null;
    var kind = 'post', draftImg = null, filter = 'all';
    var SV = function () { return firebase.firestore.FieldValue.serverTimestamp(); };

    function destroy() {
      alive = false; closeMenu();
      [feedUnsub, postUnsub, repUnsub].forEach(function (u) { if (u) { try { u(); } catch (e) {} } });
    }
    function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; document.removeEventListener('click', closeMenu); } }
    function nameOf(uid, it) { if (it && it.rl === 'd') return it.an || 'Geliştirici'; return uid === me ? (ctx.user.ad || 'Ben') : (dmap[uid] ? dmap[uid].ad : (loadedDir ? 'Kullanıcı' : '…')); }
    function staffOf(uid, it) {
      if (it && it.rl === 'd') return 'Geliştirici';
      if (uid === me) return ctx.user.role === 'teacher' ? (ctx.user.dev ? 'Geliştirici' : 'Öğretmen') : 'Öğrenci';
      if (dmap[uid]) return dmap[uid].staff || 'Öğrenci';
      return '';
    }
    function canDel(x) { return isT || x.from === me; }

    N.loadDirectory(db).then(function (a) { dir = a; a.forEach(function (d) { dmap[d.uid] = d; }); loadedDir = true; if (alive) rerender(); }).catch(function () {});

    feedUnsub = db.collection('posts').orderBy('at', 'desc').limit(60).onSnapshot(function (qs) {
      var a = [];
      qs.forEach(function (d) { var x = d.data({ serverTimestamps: 'estimate' }); x.id = d.id; x.ms = tsMs(x.at) || GR2.now(); if (!x.deleted) a.push(x); });
      posts = a; loaded = true; err = '';
      if (alive) rerender();
    }, function (e) {
      loaded = true;
      err = isPerm(e) ? 'Gönderilere ulaşılamadı. Güncel firestore.rules dosyasının Firebase\'de yayınlandığından emin ol.' : 'Gönderiler yüklenemedi.';
      if (alive) rerender();
    });

    function rerender() { if (view === 'feed') { if (!composing()) renderFeed(); else fillFeed(); } else renderThread(); }
    var feedBox = null, composerBox = null;
    function composing() { return !!(composerBox && composerBox.isConnected); }

    // ---------- Akış ----------
    function renderFeed() {
      view = 'feed'; openId = null; closeMenu();
      [postUnsub, repUnsub].forEach(function (u) { if (u) { try { u(); } catch (e) {} } }); postUnsub = repUnsub = null;
      host.innerHTML = '';
      var card = el('div', 'card');
      card.appendChild(el('h2', 'neon-italic y', 'Gönderiler'));
      composerBox = el('div', 'composeBox');
      buildComposer(composerBox);
      card.appendChild(composerBox);
      var fb = el('div', 'qa-btns');
      [['all', 'Tümü'], ['question', 'Sorular ❓'], ['unanswered', 'Cevapsız sorular']].forEach(function (f) {
        fb.appendChild(btn('sbtn' + (filter === f[0] ? ' on' : ''), f[1], function () { filter = f[0]; renderFeedKeep(); }));
      });
      card.appendChild(fb);
      if (err) card.appendChild(el('p', 'err', err));
      feedBox = el('div', 'feed');
      card.appendChild(feedBox);
      host.appendChild(card);
      fillFeed();
    }
    // filtre değişince yazılmış taslağı kaybetme
    function renderFeedKeep() { var t = composerBox && composerBox.querySelector('textarea'); var v = t ? t.value : ''; renderFeed(); var t2 = composerBox.querySelector('textarea'); if (t2) t2.value = v; }

    function buildComposer(box) {
      var wrap = el('div', 'tagwrap');
      var ta = document.createElement('textarea'); ta.className = 'ta post-ta'; ta.rows = 3; ta.maxLength = MAXP;
      ta.placeholder = kind === 'question' ? 'Sorunu yaz… (@ ile birini etiketle)' : 'Ne paylaşmak istersin? (@ ile birini etiketle)';
      wrap.appendChild(ta);
      var tag = GR2.tagging(wrap, ta, function () { return dir; }, me);
      box.appendChild(wrap);
      var kb = el('div', 'kindbar');
      var bp = btn('kchip' + (kind === 'post' ? ' on' : ''), '📝 Gönderi', function () { kind = 'post'; bp.classList.add('on'); bq.classList.remove('on'); ta.placeholder = 'Ne paylaşmak istersin? (@ ile birini etiketle)'; });
      var bq = btn('kchip' + (kind === 'question' ? ' on' : ''), '❓ Soru', function () { kind = 'question'; bq.classList.add('on'); bp.classList.remove('on'); ta.placeholder = 'Sorunu yaz… (@ ile birini etiketle)'; });
      kb.appendChild(bp); kb.appendChild(bq);
      var camI = document.createElement('input'); camI.type = 'file'; camI.accept = 'image/*'; camI.setAttribute('capture', 'environment'); camI.hidden = true;
      var galI = document.createElement('input'); galI.type = 'file'; galI.accept = 'image/*'; galI.hidden = true;
      var prev = el('div', 'img-prev'); prev.hidden = true;
      function showPrev() {
        prev.innerHTML = ''; prev.hidden = !draftImg;
        if (!draftImg) return;
        var im = document.createElement('img'); im.src = draftImg; im.alt = 'Eklenen fotoğraf'; prev.appendChild(im);
        prev.appendChild(btn('sbtn', '✕ Kaldır', function () { draftImg = null; showPrev(); }));
      }
      function pick(inp) {
        var f = inp.files && inp.files[0]; inp.value = '';
        if (!f) return;
        ctx.toast('Fotoğraf hazırlanıyor…');
        GR2.photos.forChat(f).then(function (d) { draftImg = d; showPrev(); })
          .catch(function () { ctx.toast('Bu fotoğraf eklenemedi. Başka bir tane dene.'); });
      }
      camI.addEventListener('change', function () { pick(camI); });
      galI.addEventListener('change', function () { pick(galI); });
      kb.appendChild(btn('kchip', '📷', function () { camI.click(); }));
      kb.appendChild(btn('kchip', '🖼️', function () { galI.click(); }));
      kb.appendChild(camI); kb.appendChild(galI);
      box.appendChild(kb); box.appendChild(prev);
      showPrev();
      var msg = el('p', 'err'); msg.setAttribute('role', 'alert');
      var send = btn('btn', 'Paylaş', function () {
        var text = ta.value.trim();
        if (!text && !draftImg) { msg.textContent = 'Bir şeyler yaz ya da fotoğraf ekle.'; return; }
        if (kind === 'question' && !text) { msg.textContent = 'Sorunu yazmayı unutma.'; return; }
        msg.textContent = ''; send.disabled = true;
        var tg = tag.get();
        var data = { from: me, text: text, kind: kind, tg: tg, at: SV(), rc: 0, likes: {} };
        if (ctx.user.dev) { data.rl = 'd'; data.an = (ctx.user.ad || 'Geliştirici').slice(0, 40); }
        if (draftImg) data.img = draftImg;
        db.collection('posts').add(data).then(function (ref) {
          Object.keys(tg).forEach(function (u) { if (u !== me && GR2.notifs) GR2.notifs.send(db, me, u, 'etiket', ref.id, text); });
          ta.value = ''; tag.clear(); draftImg = null; showPrev();
          ctx.toast(kind === 'question' ? 'Sorun paylaşıldı.' : 'Gönderi paylaşıldı.');
        }).catch(function (e) {
          msg.textContent = isPerm(e) ? 'Paylaşılamadı. Sosyal bölüm kilitli olabilir.' : 'Paylaşılamadı. İnternetini kontrol edip tekrar dene.';
        }).then(function () { send.disabled = false; });
      });
      send.classList.add('share-btn');
      box.appendChild(msg); box.appendChild(send);
    }

    function fillFeed() {
      if (!feedBox || !feedBox.isConnected) return;
      feedBox.innerHTML = '';
      if (!loaded) { feedBox.appendChild(el('div', 'empty', 'Yükleniyor…')); return; }
      var list = posts.filter(function (p) {
        if (filter === 'question') return p.kind === 'question';
        if (filter === 'unanswered') return p.kind === 'question' && !p.answered;
        return true;
      });
      list.sort(function (a, b) { return ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) || (b.ms - a.ms); });
      if (!list.length && !err) {
        feedBox.appendChild(el('div', 'empty', filter === 'all' ? 'Henüz gönderi yok. İlk gönderiyi sen paylaş!' : 'Bu filtrede gönderi yok.'));
        return;
      }
      list.forEach(function (p) { feedBox.appendChild(postCard(p, false)); });
    }

    function postCard(p, full) {
      var c = el('article', 'post' + (p.pinned ? ' pinned' : '') + (full ? ' full' : ''));
      var top = el('div', 'post-top');
      top.appendChild(GR2.avatar(p.from, nameOf(p.from, p), 's32 zoom'));
      var who = el('div', 'post-who');
      var nl = el('div', 'post-name'); nl.appendChild(el('b', '', nameOf(p.from, p)));
      if (staffOf(p.from, p)) nl.appendChild(el('span', 'ctag', staffOf(p.from, p)));
      who.appendChild(nl);
      var sub = el('div', 'mut post-sub', GR2.relTime(p.ms));
      who.appendChild(sub);
      top.appendChild(who);
      if (p.pinned) top.appendChild(el('span', 'bdg st-closing', '📌 Sabit'));
      if (p.kind === 'question') top.appendChild(el('span', 'bdg ' + (p.answered ? 'st-open' : 'st-closing'), p.answered ? '✓ Cevaplandı' : '❓ Soru'));
      var dots = btn('mdots', '⋮', function (e) { e.stopPropagation(); postMenu(p, dots); });
      dots.setAttribute('aria-label', 'Gönderi seçenekleri');
      top.appendChild(dots);
      c.appendChild(top);
      if (p.text) { var t = el('div', 'post-text'); GR2.richText(t, p.text, p.tg, openProfile); c.appendChild(t); }
      if (p.img) {
        var im = document.createElement('img'); im.className = 'pimg'; im.src = p.img; im.alt = 'Fotoğraf'; im.loading = 'lazy';
        im.addEventListener('click', function (e) { e.stopPropagation(); GR2.photos.zoom(p.img, '', null); });
        c.appendChild(im);
      }
      var act = el('div', 'post-act');
      var liked = !!(p.likes && p.likes[me]), lc = p.likes ? Object.keys(p.likes).length : 0;
      var lb = btn('pact' + (liked ? ' on' : ''), (liked ? '❤️ ' : '🤍 ') + lc, function (e) { e.stopPropagation(); like(p); });
      lb.setAttribute('aria-label', 'Beğen');
      act.appendChild(lb);
      act.appendChild(btn('pact', '💬 ' + (p.rc || 0) + (p.kind === 'question' ? ' cevap' : ''), function (e) { e.stopPropagation(); if (!full) openThread(p.id); }));
      c.appendChild(act);
      if (!full) c.addEventListener('click', function (e) { if (e.target.closest('button,img,a')) return; openThread(p.id); });
      return c;
    }

    function openProfile(t) {
      if (t.uid === me) return;
      var sf = staffOf(t.uid); if (sf === 'Öğrenci') sf = '';
      GR2.pendingChat = { key: t.uid, name: t.ad, staff: sf, teacher: sf === 'Öğretmen', seenKey: t.uid };
      GR2.goPanel('sohbet');
    }

    function like(p) {
      var map = {}, old = p.likes || {};
      Object.keys(old).forEach(function (k) { map[k] = old[k]; });
      if (map[me]) delete map[me]; else map[me] = true;
      db.collection('posts').doc(p.id).update({ likes: map }).catch(function () { ctx.toast('Beğeni gönderilemedi.'); });
    }

    // ⋮ menü: Sil / Sabitle / Raporla
    var REASONS = ['Uygunsuz içerik', 'Taciz ya da zorbalık', 'Spam / alakasız', 'Diğer'];
    function postMenu(p, anchor) { itemMenu(anchor, p, 'posts', p.id); }
    function itemMenu(anchor, x, coll, id) {
      closeMenu();
      var mn = el('div', 'mmenu pmenu');
      function item(cls, text, fn) { var b = btn('mm-item ' + cls, text, fn); mn.appendChild(b); return b; }
      if (canDel(x)) item('dan', '🗑️ Sil', function () {
        closeMenu();
        GR2.confirm({ title: 'Silinsin mi?', text: 'Bu ' + (coll === 'posts' ? 'gönderi' : 'yanıt') + ' herkesten kaldırılır.', ok: 'Sil', cancel: 'Vazgeç', danger: true }).then(function (y) {
          if (!y) return;
          db.collection(coll).doc(id).update({ deleted: true }).then(function () {
            if (coll === 'posts' && view === 'thread') renderFeed();
            ctx.toast('Silindi.');
          }).catch(function () { ctx.toast('Silinemedi.'); });
        });
      });
      if (isT && coll === 'posts') item('', x.pinned ? '📌 Sabitlemeyi kaldır' : '📌 Sabitle', function () { closeMenu(); db.collection('posts').doc(id).update({ pinned: !x.pinned }).catch(function () { ctx.toast('Yapılamadı.'); }); });
      if (x.from !== me && !isT) {
        var sub = el('div', 'rsub'); sub.hidden = true;
        REASONS.forEach(function (r) { sub.appendChild(btn('mm-item', r, function () { closeMenu(); report(x, coll, id, r); })); });
        item('', '🚩 Raporla', function () { sub.hidden = !sub.hidden; });
        mn.appendChild(sub);
      }
      if (!mn.children.length) { item('', 'Seçenek yok', closeMenu); }
      mn.addEventListener('click', function (e) { e.stopPropagation(); });
      document.body.appendChild(mn);
      var r = anchor.getBoundingClientRect();
      mn.style.cssText = 'position:fixed;z-index:80;top:' + Math.min(window.innerHeight - 20 - mn.offsetHeight, r.bottom + 4) + 'px;right:12px';
      menuEl = mn;
      setTimeout(function () { document.addEventListener('click', closeMenu); }, 0);
    }

    function report(x, coll, id, reason) {
      var snip = (x.text || '(fotoğraf)').slice(0, 160);
      db.collection('reports').add({
        from: me, target: x.from, kind: 'gonderi', ref: coll === 'posts' ? id : (x.pid || ''),
        text: reason + ' — "' + snip + '"', status: 'yeni', at: SV()
      }).then(function () { ctx.toast('Raporun öğretmenlere iletildi.'); })
        .catch(function () { ctx.toast('Rapor gönderilemedi.'); });
    }

    // ---------- Gönderi + yanıtlar ----------
    function openThread(id) {
      view = 'thread'; openId = id; replies = []; rLoaded = false;
      [postUnsub, repUnsub].forEach(function (u) { if (u) { try { u(); } catch (e) {} } });
      postUnsub = null;
      repUnsub = db.collection('replies').where('pid', '==', id).onSnapshot(function (qs) {
        var a = [];
        qs.forEach(function (d) { var x = d.data({ serverTimestamps: 'estimate' }); x.id = d.id; x.ms = tsMs(x.at) || GR2.now(); if (!x.deleted) a.push(x); });
        a.sort(function (p, q) { return p.ms - q.ms; });
        replies = a; rLoaded = true;
        if (alive && view === 'thread' && !typing()) renderThread();
      }, function () { rLoaded = true; if (alive && view === 'thread') renderThread(); });
      renderThread();
    }
    var replyTa = null;
    function typing() { return replyTa && replyTa.isConnected && document.activeElement === replyTa && replyTa.value; }

    function renderThread() {
      var p = posts.filter(function (x) { return x.id === openId; })[0];
      var keep = replyTa && replyTa.isConnected ? replyTa.value : '';
      host.innerHTML = '';
      var card = el('div', 'card');
      var top = el('div', 'card-top');
      top.appendChild(btn('sbtn', '← Geri', renderFeed));
      var tt = el('div', 'card-top-t'); tt.appendChild(el('h2', 'neon-italic y', p && p.kind === 'question' ? 'Soru' : 'Gönderi')); top.appendChild(tt);
      card.appendChild(top);
      if (!p) {
        card.appendChild(el('div', 'empty', loaded ? 'Bu gönderi silinmiş ya da bulunamadı.' : 'Yükleniyor…'));
        host.appendChild(card); return;
      }
      card.appendChild(postCard(p, true));
      card.appendChild(el('h3', 'sec-title', (p.kind === 'question' ? 'Cevaplar' : 'Yanıtlar') + ' (' + replies.length + ')'));
      var list = el('div', 'replies');
      if (!rLoaded) list.appendChild(el('div', 'empty', 'Yükleniyor…'));
      else if (!replies.length) list.appendChild(el('div', 'empty', p.kind === 'question' ? 'Henüz cevap yok. İlk cevabı sen yaz!' : 'Henüz yanıt yok.'));
      replies.forEach(function (r) {
        var rc = el('div', 'reply' + (p.answered === r.id ? ' best' : ''));
        var rt = el('div', 'post-top');
        rt.appendChild(GR2.avatar(r.from, nameOf(r.from, r), 's32 zoom'));
        var w = el('div', 'post-who');
        var nl = el('div', 'post-name'); nl.appendChild(el('b', '', nameOf(r.from, r)));
        if (staffOf(r.from, r)) nl.appendChild(el('span', 'ctag', staffOf(r.from, r)));
        w.appendChild(nl); w.appendChild(el('div', 'mut post-sub', GR2.relTime(r.ms)));
        rt.appendChild(w);
        if (p.answered === r.id) rt.appendChild(el('span', 'bdg st-open', '✓ En iyi cevap'));
        var dots = btn('mdots', '⋮', function (e) { e.stopPropagation(); itemMenu(dots, r, 'replies', r.id); });
        dots.setAttribute('aria-label', 'Yanıt seçenekleri');
        rt.appendChild(dots);
        rc.appendChild(rt);
        var t = el('div', 'post-text'); GR2.richText(t, r.text, r.tg, openProfile); rc.appendChild(t);
        if (p.kind === 'question' && p.from === me && p.answered !== r.id) {
          rc.appendChild(btn('pact', '✓ En iyi cevap olarak işaretle', function () {
            db.collection('posts').doc(p.id).update({ answered: r.id }).then(function () {
              if (r.from !== me && GR2.notifs) GR2.notifs.send(db, me, r.from, 'cevap', p.id, p.text || '');
            }).catch(function () { ctx.toast('İşaretlenemedi.'); });
          }));
        }
        list.appendChild(rc);
      });
      card.appendChild(list);
      // yanıt yaz
      var wrap = el('div', 'tagwrap');
      replyTa = document.createElement('textarea'); replyTa.className = 'ta post-ta'; replyTa.rows = 2; replyTa.maxLength = MAXR;
      replyTa.placeholder = p.kind === 'question' ? 'Cevabını yaz…' : 'Yanıt yaz… (@ ile birini etiketle)';
      replyTa.value = keep;
      wrap.appendChild(replyTa);
      var tag = GR2.tagging(wrap, replyTa, function () { return dir; }, me);
      card.appendChild(wrap);
      var msg = el('p', 'err'); msg.setAttribute('role', 'alert'); card.appendChild(msg);
      var send = btn('btn share-btn', p.kind === 'question' ? 'Cevapla' : 'Yanıtla', function () {
        var text = replyTa.value.trim();
        if (!text) { msg.textContent = 'Önce bir şeyler yaz.'; return; }
        msg.textContent = ''; send.disabled = true;
        var tg = tag.get(), b = db.batch();
        var rref = db.collection('replies').doc();
        var rd = { pid: p.id, from: me, text: text, tg: tg, at: SV() };
        if (ctx.user.dev) { rd.rl = 'd'; rd.an = (ctx.user.ad || 'Geliştirici').slice(0, 40); }
        b.set(rref, rd);
        b.update(db.collection('posts').doc(p.id), { rc: firebase.firestore.FieldValue.increment(1) });
        b.commit().then(function () {
          var told = {};
          function tell(u, k) { if (u && u !== me && !told[u] && GR2.notifs) { told[u] = 1; GR2.notifs.send(db, me, u, k, p.id, text, rref.id); } }
          Object.keys(tg).forEach(function (u) { tell(u, 'etiket'); });
          tell(p.from, p.kind === 'question' ? 'cevap-geldi' : 'yanit');
          replyTa.value = ''; tag.clear();
        }).catch(function (e) {
          msg.textContent = isPerm(e) ? 'Gönderilemedi. Sosyal bölüm kilitli olabilir.' : 'Gönderilemedi. İnternetini kontrol edip tekrar dene.';
        }).then(function () { send.disabled = false; });
      });
      card.appendChild(send);
      host.appendChild(card);
    }

    // başka panelden (bildirim) doğrudan bir gönderiye gel
    var pp = GR2.pendingPost; GR2.pendingPost = null;
    if (pp) openThread(pp); else renderFeed();
    return {
      destroy: destroy,
      home: function () { if (view !== 'feed') renderFeed(); else window.scrollTo(0, 0); }
    };
  };

  // ---------- Sosyal: alt çubuk (solda Sohbetler, sağda Gönderiler) ----------
  GR2.panels['sohbet'] = function (host, ctx) {
    var tab = 'chats', child = null, alive = true, unsub = null;
    if (GR2.pendingChat || GR2.openChatsTab) tab = 'chats'; else if (GR2.pendingPost) tab = 'posts';
    GR2.openChatsTab = false;
    var hint = null;
    var body = el('div', 'soc-body');
    var nav = el('nav', 'soc-nav'); nav.setAttribute('aria-label', 'Sosyal bölümler');
    var bp = btn('soc-tab', '', function () { mount('posts'); });
    var bc = btn('soc-tab', '', function () { mount('chats'); });
    bp.appendChild(el('span', 'ti', '📝')); bp.appendChild(el('span', 'tl', 'Gönderiler'));
    bc.appendChild(el('span', 'ti', '💬')); bc.appendChild(el('span', 'tl', 'Sohbetler'));
    nav.appendChild(bc); nav.appendChild(bp);
    host.appendChild(body); host.appendChild(nav);
    function paint() {
      bp.classList.toggle('on', tab === 'posts'); bc.classList.toggle('on', tab === 'chats');
      bp.setAttribute('aria-current', tab === 'posts' ? 'page' : 'false'); bc.setAttribute('aria-current', tab === 'chats' ? 'page' : 'false');
      var d = bc.querySelector('.udot');
      var un = N.anyUnread();
      if (un && !d) bc.appendChild(el('span', 'udot', '')); else if (!un && d) d.remove();
    }
    function mount(t) {
      if (child && child.destroy) { try { child.destroy(); } catch (e) {} }
      tab = t; GR2.socialTab = t;
      if (hint) { hint.remove(); hint = null; }
      body.innerHTML = '';
      child = (t === 'posts' ? GR2.postsPanel : GR2.chatPanel)(body, ctx);
      paint(); window.scrollTo(0, 0);
    }
    unsub = N.subscribe(function () { if (alive) paint(); });
    mount(tab);
    // Sohbetler açılınca kısa süre görünen ipucu: sağ alttaki Gönderiler sekmesine yönlendirir
        if (tab === 'chats' && !GR2.pendingChat) {
      hint = btn('soc-hint', '', function () { if (hint) { hint.remove(); hint = null; } mount('posts'); });
      hint.appendChild(el('span', '', 'Gönderilere de göz atmak ister misin?'));
      hint.appendChild(el('b', '', '👇'));
      host.appendChild(hint);
      setTimeout(function () { if (hint) { hint.remove(); hint = null; } }, 9000);
    }

    return {
      destroy: function () { alive = false; if (unsub) unsub(); if (child && child.destroy) child.destroy(); },
      // menüden "Sosyal"e tekrar basınca: açık sohbet/gönderiden çık, listeye dön
      home: function () { if (child && child.home) child.home(); }
    };
  };
})();
