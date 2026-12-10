// =====================================================
// GR2 - Giriş geçmişi içe aktarma (sadece geliştirici)   panel: giris-gecmisi
// Firebase kendi "son giriş" tarihlerini tarayıcıdan okutmaz. Firebase Console > Authentication > Users
// tablosundaki satırları buraya yapıştır; "Signed in / Son giriş" tarihleri presence kaydına eklenir.
// Not: Firebase "ilk giriş" tarihini tutmaz; sadece hesap oluşturma ve SON giriş tarihini tutar.
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;
  var MON = { oca: 0, sub: 1, mar: 2, nis: 3, may: 4, haz: 5, tem: 6, agu: 7, eyl: 8, eki: 9, kas: 10, ara: 11,
    jan: 0, feb: 1, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  function nk(s) { return fold(String(s).toLocaleLowerCase('tr')).replace(/[^a-z0-9]/g, ''); }
  function btn(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }
  function fold(s) { return String(s).toLowerCase().replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/İ/g, 'i'); }

  // Metindeki tüm tarihleri sırayla bul → [ms]
  GR2.parseDates = function (txt) {
    var out = [], m, t = fold(txt);
    var reA = /(\d{1,2})[\s.]+(oca|sub|mar|nis|may|haz|tem|agu|eyl|eki|kas|ara|jan|feb|apr|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(\d{4})/g;
    var reB = /(oca|sub|mar|nis|may|haz|tem|agu|eyl|eki|kas|ara|jan|feb|apr|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/g;
    var reC = /(\d{1,2})[./](\d{1,2})[./](\d{4})/g;
    var all = [];
    while ((m = reA.exec(t))) all.push({ i: m.index, d: +m[1], mo: MON[m[2]], y: +m[3] });
    while ((m = reB.exec(t))) all.push({ i: m.index, d: +m[2], mo: MON[m[1]], y: +m[3] });
    while ((m = reC.exec(t))) all.push({ i: m.index, d: +m[1], mo: +m[2] - 1, y: +m[3] });
    all.sort(function (a, b) { return a.i - b.i; });
    all.forEach(function (x) {
      if (x.mo == null || x.mo < 0 || x.mo > 11 || x.d < 1 || x.d > 31 || x.y < 2020 || x.y > 2100) return;
      out.push(Date.UTC(x.y, x.mo, x.d, 12, 0, 0));
    });
    return out;
  };

  // Yapıştırılan metni kayıtlara böl: her kayıt bir e-posta ya da UID ile başlar
  GR2.parseUsersTable = function (txt) {
    var lines = txt.split(/\r?\n/), recs = [], cur = null;
    var idRe = /([a-z0-9._-]+@gr2\.sinif)|(\b[A-Za-z0-9]{28}\b)/i;
    lines.forEach(function (ln) {
      var m = idRe.exec(ln);
      if (m && m[1]) { cur = { email: m[1].toLowerCase(), uid: '', text: '' }; recs.push(cur); }
      else if (m && m[2] && (!cur || cur.uid)) { cur = { email: '', uid: m[2], text: '' }; recs.push(cur); }
      if (!cur) return;
      if (m && m[2] && !cur.uid) cur.uid = m[2];
      cur.text += ' ' + ln;
    });
    return recs.map(function (r) {
      var d = GR2.parseDates(r.text);
      return { email: r.email, uid: r.uid, created: d.length > 1 ? d[0] : null, last: d.length ? d[d.length - 1] : null, n: d.length };
    });
  };

  GR2.panels['giris-gecmisi'] = function (host, ctx) {
    var db = ctx.db, alive = true, users = [], parsed = [];
    function destroy() { alive = false; }
    db.collection('users').get().then(function (qs) {
      qs.forEach(function (d) { var x = d.data(); users.push({ uid: d.id, ad: x.ad || '', role: x.role, key: nk(x.ad || '') }); });
    }).catch(function () {});

    var card = el('div', 'card');
    card.appendChild(el('h2', 'neon-italic y', 'Giriş Geçmişi'));
    card.appendChild(el('p', 'desc', 'Hesaplar bu özellikten önce girdiyse "son giriş" görünmez. Firebase Console → Authentication → Users tablosunu seçip kopyala ve aşağıya yapıştır. Bulunan "Signed in / Son giriş" tarihleri eklenir. (Firebase ilk giriş tarihini tutmaz, sadece son girişi tutar.)'));
    var ta = document.createElement('textarea'); ta.className = 'ta'; ta.rows = 8; ta.placeholder = 'Tabloyu buraya yapıştır…';
    card.appendChild(ta);
    var prev = el('div', 'gg-prev'), msg = el('p', 'err');
    var go = btn('btn', 'Çözümle', function () {
      parsed = GR2.parseUsersTable(ta.value).map(function (r) {
        var u = users.filter(function (x) { return (r.uid && x.uid === r.uid) || (r.email && x.key === nk(r.email.replace('@gr2.sinif', ''))); })[0];
        r.u = u || null; return r;
      });
      show();
    });
    var imp = btn('btn', 'İçe aktar', doImport); imp.disabled = true;
    var del = btn('btn ghost', '🗑 Aktarılanları sil', function () {
      GR2.confirm({ title: 'Aktarılanlar silinsin mi?', text: 'Firebase tablosundan içe aktarılan tüm giriş tarihleri silinir. Öğrencilerin sitede gerçekten girerek oluşan kayıtlarına dokunulmaz.', ok: 'Sil', cancel: 'Vazgeç', danger: true }).then(function (y) {
        if (!y) return;
        del.disabled = true; msg.classList.remove('okmsg'); msg.textContent = 'Siliniyor…';
        db.collection('presence').where('imp', '==', true).get().then(function (qs) {
          var refs = []; qs.forEach(function (d) { refs.push(d.ref); });
          var p = Promise.resolve();
          for (var i = 0; i < refs.length; i += 400) (function (ch) {
            p = p.then(function () { var b = db.batch(); ch.forEach(function (r) { b.delete(r); }); return b.commit(); });
          })(refs.slice(i, i + 400));
          return p.then(function () { if (GR2.presence) { GR2.presence.at = 0; GR2.presence.p = null; } msg.classList.add('okmsg'); msg.textContent = refs.length + ' aktarılmış kayıt silindi.'; ctx.toast(refs.length + ' kayıt silindi.'); });
        }).catch(function (e) { msg.classList.remove('okmsg'); msg.textContent = (e && e.code === 'permission-denied') ? 'Erişim reddedildi: güncel firestore.rules yayınlandı mı?' : 'Silinemedi.'; })
          .then(function () { del.disabled = false; });
      });
    });
    card.appendChild(go); card.appendChild(imp); card.appendChild(del); card.appendChild(msg); card.appendChild(prev);
    host.appendChild(card);

    function show() {
      prev.innerHTML = ''; msg.textContent = '';
      var ok = parsed.filter(function (r) { return r.u && r.last; });
      imp.disabled = !ok.length;
      prev.appendChild(el('p', 'desc', parsed.length + ' satır bulundu, ' + ok.length + ' tanesi eşleşti ve tarihi okundu.'));
      parsed.slice(0, 120).forEach(function (r) {
        var row = el('div', 'gg-row' + (r.u && r.last ? '' : ' bad'));
        row.appendChild(el('b', '', r.u ? r.u.ad : (r.email || r.uid || '?')));
        row.appendChild(el('span', 'mut', r.last ? GR2.fmtKktc(r.last).slice(0, 10) : (r.u ? 'tarih yok' : 'eşleşmedi')));
        prev.appendChild(row);
      });
    }

    function doImport() {
      imp.disabled = true; msg.textContent = 'Aktarılıyor…';
      db.collection('presence').get().then(function (qs) {
        var have = {};
        qs.forEach(function (d) { var t = d.data().t; have[d.id] = t && t.toMillis ? t.toMillis() : 0; });
        var todo = parsed.filter(function (r) { return r.u && r.last && !(have[r.u.uid] >= r.last); });
        var skipped = parsed.filter(function (r) { return r.u && r.last; }).length - todo.length;
        var p = Promise.resolve();
        for (var i = 0; i < todo.length; i += 400) (function (ch) {
          p = p.then(function () {
            var b = db.batch();
            ch.forEach(function (r) { b.set(db.collection('presence').doc(r.u.uid), { t: firebase.firestore.Timestamp.fromMillis(r.last), imp: true }); });
            return b.commit();
          });
        })(todo.slice(i, i + 400));
        return p.then(function () { if (GR2.presence) { GR2.presence.at = 0; GR2.presence.p = null; } msg.textContent = ''; ctx.toast(todo.length + ' kişinin son girişi eklendi' + (skipped ? ' (' + skipped + ' kişide zaten daha yeni kayıt vardı)' : '') + '.'); });
      }).catch(function (e) { msg.textContent = (e && e.code === 'permission-denied') ? 'Erişim reddedildi: güncel firestore.rules yayınlandı mı?' : 'Aktarılamadı.'; })
        .then(function () { imp.disabled = false; });
    }
    return { destroy: destroy };
  };
})();
