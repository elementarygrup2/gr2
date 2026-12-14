// =====================================================
// GR2 - Ortak veriler ve yardımcılar
// (Öğrenci/öğretmen bilgileri artık burada DEĞİL, Firebase'de tutuluyor.)
// =====================================================

// Firebase girişi e-posta ister; öğrenci/öğretmen adından sahte bir e-posta üretiyoruz.
var EMAIL_DOMAIN = '@gr2.sinif';
var TR_MAP = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u' };
function toAscii(s) { return s.replace(/[çğıöşü]/g, function (c) { return TR_MAP[c]; }); }
function emailFor(loginName) { return toAscii(loginName) + EMAIL_DOMAIN; }

// ---- Paneller ----
// teacherOnly: sadece öğretmen kullanabilir
// Öğrenci panellerini öğretmen kilitleyip açabilir
var PANELS = [
  { key: "hesabim",      title: "Hesabım",       icon: "👤", teacherOnly: false, always: true },
  { key: "odevlerim",    title: "Ödevlerim",     icon: "📚", teacherOnly: false },
  { key: "kisaetk",      title: "Kısa Etkinlik", icon: "⚡", teacherOnly: false },
  { key: "sohbet",       title: "Sosyal",        icon: "🌐", teacherOnly: false },
  { key: "guvenlik",    title: "Güvenlik",      icon: "🛡️", teacherOnly: false },
  { key: "club",         title: "CLUB",          icon: "🎓", teacherOnly: false },
  { key: "elestiri",     title: "Eleştiri Kutusu", icon: "📮", teacherOnly: false, studentOnly: true },
  { key: "raporla",      title: "Raporlama",     icon: "🚩", teacherOnly: false, studentOnly: true },
  { key: "create-asg",   title: "Ödev Oluştur", icon: "📝", teacherOnly: true },
  { key: "asg-analysis", title: "Ödev Analizi",  icon: "📊", teacherOnly: true },
  { key: "create-evt",   title: "Kısa Etkinlik Oluştur",   icon: "🎯", teacherOnly: true },
  { key: "evt-analysis", title: "Kısa Etkinlik Analizi", icon: "📈", teacherOnly: true },
  { key: "elestiri-kutusu", title: "Eleştiri Kutusu", icon: "📮", teacherOnly: true },
  { key: "reports",      title: "Raporlama",         icon: "🚩", teacherOnly: true },
  { key: "mesaj-gecmisi", title: "Mesaj Geçmişi", icon: "🕵️", teacherOnly: true, devOnly: true },
  { key: "giris-gecmisi", title: "Giriş Geçmişi", icon: "🕘", teacherOnly: true, devOnly: true }
];
