// =====================================================
// GR2 - Reports paneli (6. aşama) - sadece öğretmen
// Öğrencilerin Pembe Hoca'ya gönderdiği report'lar burada görünür.
//   reports/{id} { from, target, text, at, read }
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;

  function tsMs(t) { if (t == null) return null; if (typeof t === 'number') return t; return t.toMillis ? t.toMillis() : null; }
  function isPerm(e) { return e && (e.code === 'permission-denied' || /permission/i.test(e.message || '')); }
  function btn(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }

  GR2.panels['reports'] = function (host, ctx) {
    var db = ctx.db, alive = true, unsub = null;
    var items = [], names = {}, loaded = false, err = '', filter = 'all';

    function destroy() { alive = false; if (unsub) { try { unsub(); } catch (e) {} } unsub = null; }

    db.collection('users').where('role', '==', 'student').get().then(function (qs) {
      qs.forEach(function (d) { names[d.id] = d.data().ad || '?'; });
      if (alive) render();
    }).catch(function () {});

    unsub = db.collection('reports').onSnapshot(function (qs) {
      var a = [];
      qs.forEach(function (d) { var x = d.data({ serverTimestamps: 'estimate' }); x.id = d.id; x.ms = tsMs(x.at) || GR2.now(); a.push(x); });
      a.sort(function (p, q) { return q.ms - p.ms; });
      items = a; loaded = true; err = '';
      if (alive) render();
    }, function (e) {
      loaded = true;
      err = isPerm(e) ? 'Permission denied. Make sure the latest firestore.rules is published in Firebase.' : 'Error: ' + ((e && (e.code || e.message)) || '?');
      if (alive) render();
    });

    function nm(uid) { return names[uid] || '(unknown student)'; }

    function render() {
      host.innerHTML = '';
      var card = el('div', 'card');
      card.appendChild(el('h2', 'neon-italic y', 'Reports'));
      card.appendChild(el('p', 'desc', 'Reports sent by students to Pembe Hoca. Only teachers can see them.'));
      if (err) card.appendChild(el('p', 'err', err));
      var unread = items.filter(function (r) { return !r.read; }).length;
      var bar = el('div', 'qa-btns');
      [['all', 'All (' + items.length + ')'], ['unread', 'Unread (' + unread + ')']].forEach(function (f) {
        var b = btn('sbtn' + (filter === f[0] ? ' on' : ''), f[1], function () { filter = f[0]; render(); });
        bar.appendChild(b);
      });
      card.appendChild(bar);
      var list = items.filter(function (r) { return filter === 'all' || !r.read; });
      if (!loaded) card.appendChild(el('div', 'empty', 'Loading…'));
      else if (!list.length && !err) card.appendChild(el('div', 'empty', filter === 'unread' ? 'No unread reports.' : 'No reports yet.'));
      list.forEach(function (r) {
        var c = el('div', 'rep' + (r.read ? '' : ' new'));
        var h = el('div', 'rep-head');
        h.appendChild(el('span', 'bdg ' + (r.read ? 'st-closed' : 'st-closing'), r.read ? 'Read' : 'New'));
        h.appendChild(el('span', 'mut', GR2.fmtKktc(r.ms)));
        c.appendChild(h);
        var who = el('div', 'rep-who');
        who.appendChild(el('span', 'qa-who-t', 'From'));
        who.appendChild(el('b', '', nm(r.from)));
        c.appendChild(who);
        var ab = el('div', 'rep-who');
        ab.appendChild(el('span', 'qa-who-t', 'About'));
        ab.appendChild(el('b', '', nm(r.target)));
        c.appendChild(ab);
        c.appendChild(el('div', 'rep-text', r.text));
        var act = el('div', 'arow-act');
        if (!r.read) {
          var mb = btn('sbtn pri', 'Mark as read', function () {
            mb.disabled = true;
            db.collection('reports').doc(r.id).update({ read: true }).catch(function (e) { mb.disabled = false; ctx.toast('Error: ' + (isPerm(e) ? 'permission denied' : ((e && e.code) || '?'))); });
          });
          act.appendChild(mb);
        }
        act.appendChild(btn('sbtn dan', 'Delete', function () {
          GR2.confirm({ title: 'Delete report?', text: 'This report will be deleted permanently.', ok: 'Delete', cancel: 'Cancel', danger: true }).then(function (y) {
            if (y) db.collection('reports').doc(r.id).delete().catch(function (e) { ctx.toast('Could not delete: ' + ((e && e.code) || '?')); });
          });
        }));
        c.appendChild(act);
        card.appendChild(c);
      });
      host.appendChild(card);
    }

    render();
    return { destroy: destroy };
  };
})();
