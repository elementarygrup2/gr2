// =====================================================
// GR2 - Club (yer tutucu): bölüm daha sonra tasarlanacak
// =====================================================
(function () {
  'use strict';
  var GR2 = window.GR2, el = GR2.el;
  GR2.panels['club'] = function (host) {
    var card = el('div', 'card club-soon');
    card.appendChild(el('div', 'club-ico', '🎓'));
    card.appendChild(el('h2', 'neon-italic y', 'CLUB'));
    card.appendChild(el('p', 'club-txt', 'Bu bölüm geliştiricimiz tarafından, her şey netleştiğinde tasarlanacaktır.'));
    card.appendChild(el('span', 'club-badge', '🛠 Çok yakında'));
    host.appendChild(card);
    return { destroy: function () {} };
  };
})();
