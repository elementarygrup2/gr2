// =====================================================
// GR2 - Hesabım paneli (tüm hesaplar)   panel: hesabim
// Ad, rol, kullanıcı adı; şifre değiştirme; çıkış.
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;

  GR2.panels['hesabim'] = function (host, ctx) {
    var db = ctx.db, auth = ctx.auth, u = ctx.user, isT = ctx.isT, alive = true;
    var fu = auth.currentUser;
    var loginName = fu && fu.email ? fu.email.replace(/@.*$/, '') : '';

    var card = el('div', 'card acct');
    card.appendChild(el('h2', 'neon-italic y', 'Hesabım'));

    var top = el('div', 'acct-top');
    top.appendChild(GR2.avatar(u.uid, u.ad, 's120 zoom'));
    var who = el('div', 'acct-who');
    who.appendChild(el('div', 'acct-name', u.ad || '—'));
    who.appendChild(el('div', 'mut', u.dev ? 'Öğretmen · Geliştirici' : (isT ? 'Öğretmen' : 'Öğrenci')));
    top.appendChild(who);
    card.appendChild(top);

    // ---- Profil fotoğrafı ----
    var pbox = el('div', 'acct-photo');
    var file = document.createElement('input');
    file.type = 'file'; file.accept = 'image/*'; file.hidden = true;
    var addB = el('button', 'btn', ''); addB.type = 'button';
    var delB = el('button', 'btn ghost', 'Fotoğrafı kaldır'); delB.type = 'button';
    var pmsg = el('p', 'err', ''); pmsg.setAttribute('role', 'alert');
    function paint() {
      var has = !!GR2.photos.get(u.uid);
      addB.textContent = has ? '📷 Fotoğrafı değiştir' : '📷 Fotoğraf ekle';
      delB.hidden = !has;
    }
    paint();
    var offP = GR2.photos.subscribe(function () { if (alive) paint(); });
    addB.addEventListener('click', function () { pmsg.textContent = ''; file.click(); });
    file.addEventListener('change', function () {
      var f = file.files && file.files[0]; file.value = '';
      if (!f) return;
      addB.disabled = true; pmsg.classList.remove('okmsg'); pmsg.textContent = '';
      GR2.photos.fromFile(f).then(function (set) { return GR2.photos.save(db, u.uid, u.ad, set); })
        .then(function () { pmsg.classList.add('okmsg'); pmsg.textContent = 'Fotoğrafın kaydedildi. Artık sitede adının yanında görünür.'; })
        .catch(function (e) {
          var m = e && e.message;
          pmsg.textContent = m === 'type' ? 'Lütfen bir fotoğraf dosyası seç.' : m === 'big' ? 'Dosya çok büyük. Daha küçük bir fotoğraf seç.' : m === 'decode' ? 'Bu fotoğraf açılamadı. Başka bir tane dene.' : 'Fotoğraf kaydedilemedi. İnternetini kontrol edip tekrar dene.';
        })
        .then(function () { if (alive) addB.disabled = false; });
    });
    delB.addEventListener('click', function () {
      GR2.confirm({ title: 'Fotoğraf kaldırılsın mı?', text: 'Fotoğrafın silinir, adının baş harfi görünür.', ok: 'Kaldır', cancel: 'Vazgeç', danger: true }).then(function (y) {
        if (!y) return;
        delB.disabled = true;
        GR2.photos.remove(db, u.uid).then(function () { pmsg.classList.add('okmsg'); pmsg.textContent = 'Fotoğrafın kaldırıldı.'; })
          .catch(function () { pmsg.classList.remove('okmsg'); pmsg.textContent = 'Kaldırılamadı. İnternetini kontrol et.'; })
          .then(function () { if (alive) delB.disabled = false; });
      });
    });
    pbox.appendChild(addB); pbox.appendChild(delB); pbox.appendChild(file); pbox.appendChild(pmsg);
    pbox.appendChild(el('p', 'hint', 'Fotoğrafını sınıftaki herkes görür (sohbette, sıralamalarda, analizlerde). İstediğin zaman kaldırabilirsin.'));
    card.appendChild(pbox);

    var info = el('div', 'acct-info');
    var r1 = el('div', 'acct-row'); r1.appendChild(el('span', 'k', 'Kullanıcı adı')); var v1 = el('b', 'v', loginName || '—'); r1.appendChild(v1); info.appendChild(r1);
    card.appendChild(info);
    // kayıtlı giriş adını (Türkçe harfli) belgeden oku
    db.collection('users').doc(u.uid).get().then(function (d) {
      var x = d.exists ? d.data() : null;
      if (alive && x && x.loginName) v1.textContent = x.loginName;
    }).catch(function () {});

    // ---- Şifre değiştir ----
    var form = el('form', 'acct-form');
    form.setAttribute('autocomplete', 'off');
    form.appendChild(el('h3', 'sec-title', 'Şifre değiştir'));
    function field(label, id, ph) {
      var f = el('div', 'field');
      var l = el('label', '', label); l.setAttribute('for', id);
      var i = document.createElement('input');
      i.type = 'password'; i.id = id; i.autocomplete = 'off'; i.placeholder = ph || '';
      if (!isT) {
        // Öğrenci girişindeki gibi sadece rakam klavyesi açılsın (iPhone için hem inputmode hem pattern)
        i.setAttribute('inputmode', 'numeric'); i.setAttribute('pattern', '[0-9]*');
        i.maxLength = (id === 'acCur') ? 8 : 6;
        i.addEventListener('input', function () { var v = i.value.replace(/\D+/g, ''); if (v !== i.value) i.value = v; });
      }
      f.appendChild(l); f.appendChild(i); form.appendChild(f);
      return i;
    }
    var cur = field('Şu anki şifre', 'acCur', '••••••');
    var n1 = field(isT ? 'Yeni şifre (en az 6 karakter)' : 'Yeni şifre (6 rakam)', 'acNew', '••••••');
    var n2 = field('Yeni şifre tekrar', 'acNew2', '••••••');
    var msg = el('p', 'err', ''); msg.setAttribute('role', 'alert');
    form.appendChild(msg);
    var save = el('button', 'btn', 'Şifremi değiştir'); save.type = 'submit';
    form.appendChild(save);
    card.appendChild(form);

    function say(t, good) { msg.textContent = t; msg.classList.toggle('okmsg', !!good); }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var c = cur.value, a = n1.value, b = n2.value;
      if (!c) return say('Şu anki şifreni yaz.');
      if (isT) { if (a.length < 6) return say('Yeni şifre en az 6 karakter olmalı.'); }
      else {
        if (!/^\d{6}$/.test(a)) return say('Yeni şifre tam 6 haneli rakam olmalı.');
        if (/^(\d)\1{5}$/.test(a) || a === '123456' || a === '654321') return say('Bu şifre çok kolay tahmin edilir. Başka bir şifre seç.');
      }
      if (a !== b) return say('İki yeni şifre aynı değil.');
      if (a === c) return say('Yeni şifre eskisiyle aynı olmasın.');
      var f = auth.currentUser;
      if (!f) return say('Oturum kapanmış. Lütfen tekrar giriş yap.');
      save.disabled = true; say('');
      var cred = firebase.auth.EmailAuthProvider.credential(f.email, c);
      f.reauthenticateWithCredential(cred)
        .then(function () { return f.updatePassword(a); })
        .then(function () {
          cur.value = n1.value = n2.value = '';
          say('Şifren değiştirildi.', true);
          ctx.toast('Şifren değiştirildi.');
        })
        .catch(function (err) {
          var code = err && err.code;
          if (code === 'auth/wrong-password' || code === 'auth/invalid-credential' || code === 'auth/invalid-login-credentials') say('Şu anki şifre yanlış.');
          else if (code === 'auth/too-many-requests') say('Çok fazla deneme yapıldı. Biraz bekleyip tekrar dene.');
          else if (code === 'auth/network-request-failed') say('İnternet bağlantını kontrol et.');
          else say('Şifre değiştirilemedi. (' + ((err && (err.code || err.message)) || '?') + ')');
        })
        .then(function () { if (alive) save.disabled = false; });
    });

    var out = el('button', 'btn ghost', 'Çıkış yap'); out.type = 'button';
    out.addEventListener('click', function () { var b = document.getElementById('logoutBtn'); if (b) b.click(); });
    card.appendChild(out);

    host.appendChild(card);
    // Kontrol satırı: hangi sürüm yüklü, fotoğraf kaç piksel kayıtlı
    var ver = el('p', 'muted'); ver.style.cssText = 'font-size:12px;opacity:.7;margin-top:10px';
    ver.textContent = 'Site sürümü: 20261209 · Fotoğraf kalitesi: kontrol ediliyor…';
    setTimeout(function () { var P = GR2.presence; if (alive && P && P.err) ver.textContent += ' · ⚠ Giriş kaydın yazılamadı (' + P.err + '): firestore.rules Firebase\'de yayınlanmamış olabilir'; }, 3500);
    card.insertBefore(ver, info);
    if (GR2.photos.getHD && GR2.photos.get(u.uid)) {
      GR2.photos.getHD(u.uid).then(function (hd) {
        if (!alive) return;
        if (!hd) { ver.textContent = 'Site sürümü: 20261209 · Fotoğraf eski kalitede (144p). Fotoğrafı yeniden seç.'; return; }
        var im = new Image(); im.onload = function () { if (alive) ver.textContent = 'Site sürümü: 20261209 · Fotoğraf kalitesi: ' + Math.min(im.naturalWidth, im.naturalHeight) + 'p ✓'; }; im.src = hd;
      });
    } else ver.textContent = 'Site sürümü: 20261209 · Fotoğraf yok';
    // ---- İpuçları + geliştiriciye ulaş ----
    var tips = el('div', 'acct-tips');
    tips.appendChild(el('h3', 'sec-title', 'Güvenlik ipuçları'));
    ['Şifreni kimseyle paylaşma.', 'Ortak bir cihaz kullandıysan işin bitince mutlaka çıkış yap.', 'Şifreni düzenli olarak değiştir.'].forEach(function (t) { tips.appendChild(el('div', 'tip', '✔ ' + t)); });
    card.appendChild(tips);
    GR2.notify.loadDirectory(db).then(function (a) {
      var dv = a.filter(function (d) { return d.staff === 'Geliştirici' && d.uid !== u.uid; })[0];
      if (!dv || !alive) return;
      var b = el('button', 'btn ghost', '✉ İstek, teşekkür ya da şikâyet için geliştiriciye yaz'); b.type = 'button';
      b.addEventListener('click', function () { GR2.pendingChat = { key: dv.uid, name: dv.ad, staff: dv.staff, seenKey: dv.uid }; GR2.goPanel('sohbet'); });
      card.insertBefore(b, out);
    }).catch(function () {});

    return { destroy: function () { alive = false; offP(); } };
  };
})();
