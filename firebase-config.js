// =====================================================
// GR2 - Firebase bağlantısı
// Bu bilgiler gizli değildir (Firebase web uygulamaları için herkese açıktır).
// Verileri koruyan şey firestore.rules dosyasındaki güvenlik kurallarıdır.
// =====================================================
var firebaseConfig = {
  apiKey: "AIzaSyDLdKFt0TYgLtYK4P8YhdfggJW7JBxPjR8",
  authDomain: "gr2-sinif.firebaseapp.com",
  projectId: "gr2-sinif",
  storageBucket: "gr2-sinif.firebasestorage.app",
  messagingSenderId: "72103619752",
  appId: "1:72103619752:web:c1cfc9247ac53d8a14e69d"
};

var auth = null, db = null;
try {
  firebase.initializeApp(firebaseConfig);
  auth = firebase.auth();
  db = firebase.firestore();
} catch (e) {
  console.error('Firebase başlatılamadı:', e);
}
