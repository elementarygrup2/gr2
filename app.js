// =====================================================
// GR2 - Uygulama mantığı (2. AŞAMA: Firebase)
// - Giriş: Firebase Authentication (ad soyad + numara/şifre)
// - İlk girişte 6 haneli şifre belirleme zorunlu
// - Oturum cihazda kalır, telefon ve bilgisayarda aynı hesap çalışır
// - Panel kilitleri Firestore'da: settings/panelLocks (anlık senkron)
// =====================================================
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  var VIEWS = ['boot', 'loginView', 'pwView', 'appView'];
  // Açılış (Welcome) animasyonu en az bu kadar görünsün
  var MIN_BOOT = 3200, bootAt = Date.now(), bootTimer = null;
  function show(id) {
    var bt = $('#boot');
    if (id !== 'boot' && bt && !bt.hidden) {
      var wait = MIN_BOOT - (Date.now() - bootAt);
      if (wait > 0) { clearTimeout(bootTimer); bootTimer = setTimeout(function () { show(id); }, wait); return; }
    }
    VIEWS.forEach(function (v) { $('#' + v).hidden = (v !== id); });
    window.scrollTo(0, 0);
  }

  var user = null;               // { uid, role, ad, pwSet }
  var locks = {};                // { panelKey: true }  true = kilitli
  var unsubLocks = null, unsubBadge = null;
  var current = null;            // açık panel
  var activePanel = null;        // açık panelin nesnesi ({ destroy })

  function destroyPanel() {
    if (activePanel && activePanel.destroy) { try { activePanel.destroy(); } catch (e) { console.warn(e); } }
    activePanel = null;
  }
  var lastLoginPassword = null;  // sadece bellekte, ilk giriş şifre kontrolü için
  var loginNotice = '';

  var isT = function () { return user && user.role === 'teacher'; };

  // Firebase yüklenemediyse
  if (!window.auth || !window.db) {
    show('loginView');
    $('#loginMsg').textContent = 'Sunucuya bağlanılamadı. İnternetini kontrol edip sayfayı yenile.';
    return;
  }
  var auth = window.auth, db = window.db;

  // ---------- Giriş ekranı ----------
  var roleBtns = document.querySelectorAll('.role-btn');
  roleBtns.forEach(function (b) {
    b.addEventListener('click', function () { selectRole(b.dataset.role); });
  });

  function selectRole(r) {
    roleBtns.forEach(function (b) { b.classList.toggle('active', b.dataset.role === r); });
    var sb = $('#studentBox'), tb = $('#teacherBox');
    sb.hidden = r !== 'student';
    tb.hidden = r !== 'teacher';
    var box = r === 'student' ? sb : tb;
    box.style.animation = 'none'; void box.offsetWidth; box.style.animation = '';
    setTimeout(function () { box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 60);
  }

  // Ad soyad: sadece küçük harf + Türkçe karakter (boşluk, büyük harf, rakam yazdırılmaz)
  var nameInput = $('#nameInput'), nameHint = $('#nameHint'), hintTimer;
  function filterName() {
    var raw = nameInput.value;
    var clean = raw.replace(/[^a-zçğıöşü]/g, '');
    if (clean !== raw) {
      nameInput.value = clean;
      nameHint.classList.add('warn');
      clearTimeout(hintTimer);
      hintTimer = setTimeout(function () { nameHint.classList.remove('warn'); }, 1800);
    }
  }
  nameInput.addEventListener('input', function (e) { if (!e.isComposing) filterName(); });
  nameInput.addEventListener('compositionend', filterName);

  // Sadece rakam alan kutular
  function digitsOnly(input, max) {
    input.addEventListener('input', function () { input.value = input.value.replace(/\D/g, '').slice(0, max); });
  }
  var noInput = $('#noInput');
  digitsOnly(noInput, 8);
  digitsOnly($('#pwNew'), 6);
  digitsOnly($('#pwNew2'), 6);

  // Göz düğmesi: numarayı/şifreyi göster-gizle
  $('#eyeBtn').addEventListener('click', function () {
    noInput.type = noInput.type === 'password' ? 'text' : 'password';
  });

  function fail(form, msg) {
    form.querySelector('.err').textContent = msg;
    form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
  }
  function clearErr(form) { form.querySelector('.err').textContent = ''; }

  var studentForm = $('#studentForm'), teacherForm = $('#teacherForm'), pwForm = $('#pwForm');
  [nameInput, noInput].forEach(function (i) { i.addEventListener('input', function () { clearErr(studentForm); }); });
  [$('#tUser'), $('#tPass')].forEach(function (i) { i.addEventListener('input', function () { clearErr(teacherForm); }); });
  [$('#pwNew'), $('#pwNew2')].forEach(function (i) { i.addEventListener('input', function () { clearErr(pwForm); }); });

  function setBusy(form, busy) {
    var btn = form.querySelector('.btn[type=submit]');
    btn.disabled = busy;
    btn.textContent = busy ? '…' : btn.dataset.label;
  }
  function busyAll(b) { [studentForm, teacherForm, pwForm].forEach(function (f) { setBusy(f, b); }); }

  function authMsg(e, student) {
    var c = e && e.code;
    if (c === 'auth/invalid-credential' || c === 'auth/wrong-password' || c === 'auth/user-not-found' || c === 'auth/invalid-email' || c === 'auth/invalid-login-credentials') {
      return student
        ? 'Ad soyad veya numara/şifre hatalı. İki ismin varsa ikisini de yazdığından emin ol.'
        : 'Kullanıcı adı veya şifre hatalı.';
    }
    if (c === 'auth/too-many-requests') {
      return student ? 'Çok fazla deneme yaptın. Birkaç dakika bekleyip tekrar dene.' : 'Çok fazla deneme yaptın. Birkaç dakika bekleyip tekrar dene.';
    }
    if (c === 'auth/network-request-failed') {
      return student ? 'İnternet bağlantısı yok ya da zayıf. Tekrar dene.' : 'İnternet bağlantısı yok ya da zayıf. Tekrar dene.';
    }
    return (student ? 'Giriş yapılamadı. ' : 'Giriş yapılamadı. ') + '(' + (c || (e && e.message) || '?') + ')';
  }

  function signIn(email, pass, form, student) {
    setBusy(form, true);
    GR2.freshLogin = true;
    auth.signInWithEmailAndPassword(email, pass).catch(function (e) {
      setBusy(form, false); GR2.freshLogin = false;
      fail(form, authMsg(e, student));
    });
    // Başarılıysa yönlendirmeyi onAuthStateChanged yapar.
  }

  // Enter: kullanıcı adından sonra şifre kutusuna geç (formu göndermesin)
  function enterNext(from, to) {
    from.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.keyCode !== 13) return;
      e.preventDefault();
      to.focus();
    });
  }
  enterNext(nameInput, noInput);
  enterNext($('#tUser'), $('#tPass'));
  enterNext($('#pwNew'), $('#pwNew2'));

  studentForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var u = nameInput.value, p = noInput.value;
    if (!u) return fail(studentForm, 'Lütfen adını ve soyadını yaz.');
    if (p.length !== 6 && p.length !== 8) return fail(studentForm, 'Öğrenci numaran 8 haneli, şifren 6 haneli olmalı.');
    lastLoginPassword = p.length === 8 ? p : null;
    signIn(emailFor(u), p, studentForm, true);
  });

  teacherForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var u = $('#tUser').value.trim().toLowerCase().replace(/[^a-z0-9._-]/g, ''), p = $('#tPass').value;
    if (!u || !p) return fail(teacherForm, 'Lütfen kullanıcı adını ve şifreni yaz.');
    signIn(emailFor(u), p, teacherForm, false);
  });

  // ---------- İlk giriş: 6 haneli şifre belirleme ----------
  pwForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var a = $('#pwNew').value, b = $('#pwNew2').value;
    if (a.length !== 6) return fail(pwForm, 'Şifre tam 6 haneli rakam olmalı.');
    if (a !== b) return fail(pwForm, 'İki şifre aynı değil.');
    if (/^(\d)\1{5}$/.test(a) || a === '123456' || a === '654321') return fail(pwForm, 'Bu şifre çok kolay tahmin edilir. Başka bir şifre seç.');
    if (lastLoginPassword && lastLoginPassword.indexOf(a) !== -1) return fail(pwForm, 'Şifren öğrenci numaranın bir parçası olmasın.');

    var fu = auth.currentUser;
    if (!fu) return forceOut('Oturum kapanmış. Lütfen tekrar giriş yap.');
    setBusy(pwForm, true);
    fu.updatePassword(a)
      .then(function () { return db.collection('users').doc(fu.uid).update({ pwSet: true }); })
      .then(function () {
        user.pwSet = true; lastLoginPassword = null;
        setBusy(pwForm, false);
        enterApp();
        toast('Şifren kaydedildi. Bundan sonra bu şifreyle gireceksin.');
      })
      .catch(function (err) {
        setBusy(pwForm, false);
        if (err && err.code === 'auth/requires-recent-login') {
          forceOut('Güvenlik için tekrar giriş yap: önce öğrenci numaranla gir, sonra şifreni belirle.');
        } else {
          fail(pwForm, 'Şifre kaydedilemedi. (' + ((err && (err.code || err.message)) || '?') + ')');
        }
      });
  });
  $('#pwCancel').addEventListener('click', function () { logout(); });

  // ---------- Oturum yönlendirme ----------
  var routeSeq = 0;
  function forceOut(msg) { loginNotice = msg || ''; auth.signOut(); }
  function logout() { loginNotice = ''; var p = GR2.security ? GR2.security.release() : null; var go = function () { auth.signOut(); }; if (p && p.then) p.then(go, go); else go(); }

  function route(fu) {
    var seq = ++routeSeq;
    stopLocks();
    destroyPanel();
    if (GR2.mailbox) GR2.mailbox.stop();
    if (GR2.notifs) GR2.notifs.stop();
    if (GR2.photos) GR2.photos.stop();
    if (GR2.presence) GR2.presence.stop();
    if (GR2.security) GR2.security.stop();
    if (GR2.notify) GR2.notify.stop();
    if (!fu) {
      user = null; current = null; locks = {};
      closeMenu();
      studentForm.reset(); teacherForm.reset(); pwForm.reset();
      [studentForm, teacherForm, pwForm].forEach(clearErr);
      busyAll(false);
      roleBtns.forEach(function (b) { b.classList.remove('active'); });
      $('#studentBox').hidden = true; $('#teacherBox').hidden = true;
      $('#loginMsg').textContent = loginNotice; loginNotice = '';
      show('loginView');
      return;
    }
    $('#loginMsg').textContent = '';
    db.collection('users').doc(fu.uid).get().then(function (snap) {
      if (seq !== routeSeq) return;
      if (!snap.exists) { forceOut('Bu hesap sistemde tanımlı değil. Lütfen geliştiriciyle iletişime geç.'); return; }
      var d = snap.data();
      user = { uid: fu.uid, role: d.role, ad: d.ad || '', pwSet: d.pwSet === true, dev: d.role === 'teacher' && (d.dev === true || fu.email === 'gelistirici' + '@gr2.sinif') };
      busyAll(false);
      if (user.role === 'student' && !user.pwSet) { showPw(); return; }
      enterApp();
    }).catch(function (e) {
      if (seq !== routeSeq) return;
      forceOut('Hesap bilgileri alınamadı. (' + ((e && (e.code || e.message)) || '?') + ')');
    });
  }

  function showPw() {
    $('#pwName').textContent = user.ad;
    pwForm.reset(); clearErr(pwForm);
    show('pwView');
    setTimeout(function () { $('#pwNew').focus(); }, 100);
  }

  // ---------- Kilitler (Firestore: settings/panelLocks) ----------
  function startLocks() {
    stopLocks();
    unsubLocks = db.collection('settings').doc('panelLocks').onSnapshot(function (s) {
      var before = current ? !!locks[current] : false;
      locks = s.exists ? (s.data() || {}) : {};
      buildMenu();
      // Açık panelin kilit durumu değiştiyse öğrencide anında yansısın (sınav sırasında gereksiz yenileme olmasın)
      if (current && !isT() && !!locks[current] !== before) renderPanel(current);
    }, function (e) { console.warn('Kilitler okunamadı', e); });
  }
  function stopLocks() { if (unsubLocks) { unsubLocks(); unsubLocks = null; } }

  function setLock(key, locked, title) {
    var patch = {}; patch[key] = !!locked;
    db.collection('settings').doc('panelLocks').set(patch, { merge: true }).then(function () {
      toast(title + (locked ? ' öğrencilere kilitlendi.' : ' öğrencilere açıldı.'));
    }).catch(function (e) { toast('Kaydedilemedi: ' + ((e && (e.code || e.message)) || '?')); });
  }

  // ---------- Uygulama kabuğu ----------
  function enterApp() {
    var chipEl = $('#chip'); chipEl.textContent = '';
    chipEl.appendChild(GR2.avatar(user.uid, user.ad, 's32 zoom'));
    chipEl.appendChild(document.createTextNode(' ' + (isT() ? 'Öğretmen · ' : 'Öğrenci · ') + user.ad));
    current = null;
    destroyPanel();
    GR2.syncClock(db, user.uid);   // sunucu saatiyle eşitle (süreler buna göre işler)
    show('appView');
    buildMenu();
    renderHome();
    startLocks();
    if (GR2.notify) {
      GR2.notify.start({ db: db, user: user, isT: isT() });
      if (unsubBadge) unsubBadge();
      unsubBadge = GR2.notify.subscribe(buildMenu);
    }
    if (GR2.photos) GR2.photos.start(db);
    if (GR2.presence) GR2.presence.start(db, user.uid, isT());
    if (GR2.security) { GR2.security.start({ db: db, user: user, fresh: !!GR2.freshLogin }); GR2.freshLogin = false; }
    if (GR2.mailbox) GR2.mailbox.start({ db: db, user: user, isT: isT() });
    if (GR2.notifs) GR2.notifs.start({ db: db, user: user, isT: isT() });
  }

  function addGroup(menu, text) { menu.appendChild(el('div', 'group-label', text)); }

  function buildMenu() {
    var m = $('#menu'); m.innerHTML = '';
    PANELS.filter(function (p) { return p.always; }).forEach(function (p) { m.appendChild(menuItem(p)); });
    addGroup(m, isT() ? 'Öğrenci Panelleri' : 'Paneller');
    PANELS.filter(function (p) { return !p.teacherOnly && !p.always && !(p.studentOnly && isT()); }).forEach(function (p) { m.appendChild(menuItem(p)); });
    if (isT()) {
      addGroup(m, 'Öğretmen Panelleri');
      PANELS.filter(function (p) { return p.teacherOnly && !p.devOnly; }).forEach(function (p) { m.appendChild(menuItem(p)); });
    }
    if (user && user.dev) {
      addGroup(m, 'Geliştirici');
      PANELS.filter(function (p) { return p.devOnly; }).forEach(function (p) { m.appendChild(menuItem(p)); });
    }
  }

  function menuItem(p) {
    var wrap = el('div', 'menu-item' + (current === p.key ? ' active' : ''));
    var btn = el('button', 'menu-link'); btn.type = 'button';
    var ico = el('span', 'ico');
    if (p.key === 'hesabim' && user) ico.appendChild(GR2.avatar(user.uid, user.ad, 's24')); else ico.textContent = p.icon;
    btn.appendChild(ico);
    btn.appendChild(el('span', '', p.title));
    var locked = !isT() && !p.always && (p.teacherOnly || locks[p.key]);
    if (locked) { btn.classList.add('locked'); btn.appendChild(el('span', 'lock', '🔒')); }
    else if (GR2.notify && GR2.notify.badges[p.key]) btn.appendChild(el('span', 'udot', ''));
    btn.addEventListener('click', function () { openPanel(p.key); });
    wrap.appendChild(btn);

    // Öğretmen: Türkçe panellerin kilidini açıp kapatabilir
    if (isT() && !p.teacherOnly && !p.always && !p.studentOnly) {
      var sw = el('label', 'switch');
      sw.title = 'Açık / Kilitli';
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !locks[p.key];
      cb.setAttribute('aria-label', p.title + ' paneli öğrencilere açık');
      cb.addEventListener('change', function () { setLock(p.key, !cb.checked, p.title); });
      sw.appendChild(cb); sw.appendChild(document.createElement('i'));
      wrap.appendChild(sw);
    }
    return wrap;
  }

  // ---------- Menü aç / kapat ----------
  var sidebar = $('#sidebar'), scrim = $('#scrim'), burger = $('#burger');
  function openMenu() { sidebar.classList.add('open'); scrim.classList.add('show'); burger.setAttribute('aria-expanded', 'true'); }
  function closeMenu() { sidebar.classList.remove('open'); scrim.classList.remove('show'); burger.setAttribute('aria-expanded', 'false'); }
  burger.addEventListener('click', function () { sidebar.classList.contains('open') ? closeMenu() : openMenu(); });
  scrim.addEventListener('click', closeMenu);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMenu(); });
  $('#logoutBtn').addEventListener('click', logout);
  $('#topLogout').addEventListener('click', logout);

  // ---------- İçerik ----------
  var STAGE = {
    'odevlerim':    { n: 3, d: '' },
    'kisaetk':      { n: 5, d: 'Öğretmen bir etkinlik başlattığında burada görünecek. Geçmiş etkinlikler listelenmez.' },
    'sohbet':       { n: 6, d: 'Gönderi paylaş, soru sor, arkadaşlarını etiketle ve mesajlaş.' },
    'create-asg':   { n: 3, d: 'Ödev oluştur: soru sayısı, şıklar, toplam süre, son giriş zamanı (KKTC saati), taslak / yayınla.' },
    'asg-analysis': { n: 4, d: 'Ödevlerin öğrenci ve soru bazında analizi.' },
    'create-evt':   { n: 5, d: 'Soru başına süreli canlı kısa etkinlik oluştur (Kahoot tarzı).' },
    'evt-analysis': { n: 5, d: 'Kısa etkinliğin analizi. Sadece öğretmenler görür.' },
    'reports':      { n: 6, d: 'Öğrencilerin gönderdiği bildirimler burada görünür.' }
  };

  function setContent(title, node) {
    $('#topTitle').textContent = title;
    var c = $('#content'); c.innerHTML = ''; c.appendChild(node);
    // Kartın açılış animasyonu sadece panel ilk açılırken oynasın; sonraki yenilemelerde kart aşağı yukarı sıçramasın
    c.classList.remove('settled');
    clearTimeout(setContent.t); setContent.t = setTimeout(function () { c.classList.add('settled'); }, 600);
    window.scrollTo(0, 0);
  }

  function renderHome() {
    var home = el('div', 'home');
    var h = el('h2', 'neon-italic');
    h.appendChild(el('span', 'w', isT() ? 'Hoş geldiniz ' : 'Hoş geldin '));
    h.appendChild(el('span', 'r', user.ad));
    home.appendChild(h);
    home.appendChild(el('p', '', isT()
      ? 'Soldaki ☰ menüden bir panel seçin.'
      : 'Soldaki ☰ menüden bir bölüm seç.'));
    setContent('GR2', home);
  }

  function lockScreen(title, msg) {
    var d = el('div', 'lockscreen card');
    d.appendChild(el('div', 'big', '🔒'));
    d.appendChild(el('h2', 'neon-italic r', title));
    d.appendChild(el('p', '', msg));
    return d;
  }

  GR2.goPanel = function (key) { current = null; openPanel(key); };

  function openPanel(key) {
    if (!PANELS.some(function (x) { return x.key === key; })) return;
    if (key === current && activePanel) { closeMenu(); if (activePanel.home) { try { activePanel.home(); } catch (e) {} } return; }   // zaten açık (ör. sınav sürerken sıfırlanmasın)
    current = key;
    buildMenu();
    closeMenu();
    renderPanel(key);
  }

  function renderPanel(key) {
    var p = PANELS.find(function (x) { return x.key === key; });
    if (!p) return;
    destroyPanel();
    if (p.devOnly && !(user && user.dev)) {
      return setContent(p.title, lockScreen('Kilitli', 'Bu bölüm yalnızca geliştirici hesabı içindir.'));
    }
    if (p.studentOnly && isT()) {
      return setContent(p.title, lockScreen('Öğrenci bölümü', 'Öğretmenler için Raporlama, Öğretmen Panelleri altında.'));
    }
    if (!isT() && p.teacherOnly) {
      return setContent(p.title, lockScreen('Kilitli', 'Bu bölüm yalnızca öğretmenler içindir.'));
    }
    if (!isT() && !p.always && locks[p.key]) {
      return setContent(p.title, lockScreen('Bakımda', 'Bu bölüm şu anda kilitli. Öğretmenin açtığında kullanabilirsin.'));
    }
    // Gerçek içeriği olan paneller (common.js / assignments.js içinde tanımlı)
    var mod = window.GR2 && GR2.panels && GR2.panels[key];
    if (mod) {
      var host = el('div', 'panel-host');
      setContent(p.title, host);
      try {
        activePanel = mod(host, { db: db, auth: auth, user: user, isT: isT(), toast: toast });
      } catch (e) {
        console.error(e);
        host.appendChild(el('div', 'empty', 'Bu bölüm yüklenemedi. Sayfayı yenilemeyi dene. (' + (e && e.message) + ')'));
      }
      return;
    }
    var card = el('div', 'card');
    card.appendChild(el('h2', 'neon-italic y', p.title));
    if (key === 'odevlerim') {
      card.appendChild(el('p', 'lead', 'Sorumlu olduğun ödevler burada bulunmaktadır.'));
      card.appendChild(el('div', 'empty', 'Henüz yayınlanmış bir ödev yok.'));
    } else {
      var st = STAGE[key] || { n: '?', d: '' };
      if (st.d) card.appendChild(el('p', 'desc', st.d));
      card.appendChild(el('span', 'soon', st.n + '. aşamada yapılacak'));
    }
    setContent(p.title, card);
  }

  // ---------- Küçük bildirim ----------
  var toastEl = $('#toast'), toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2400);
  }

  // ---------- Başlat ----------
  // Firebase kayıtlı oturumu cihazda hatırlar: tekrar giriş istenmez.
  var resolved = false;
  setTimeout(function () {
    if (!resolved) {
      show('loginView');
      $('#loginMsg').textContent = 'Sunucuya bağlanılamadı. İnternetini kontrol edip sayfayı yenile.';
    }
  }, 10000);
  auth.onAuthStateChanged(function (fu) { resolved = true; route(fu); });
})();
