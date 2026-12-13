// GR2 - hizmet çalışanı: sadece "uygulama olarak yüklenebilir" olsun diye var.
// BİLEREK önbellek yapmaz: güncellemeler her zaman anında gelir, eski dosya takılı kalmaz.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function () { /* ağdan olduğu gibi gelsin */ });
