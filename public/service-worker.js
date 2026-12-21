
importScripts('https://www.gstatic.com/firebasejs/11.10.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.10.0/firebase-messaging-compat.js');
firebase.initializeApp({
  apiKey: "AIzaSyBjzIRBZPjaMkZWubzl8otg6KYjPGKm5lI",
  authDomain: "signal-electronics-finance.firebaseapp.com",
  projectId: "signal-electronics-finance",
  storageBucket: "signal-electronics-finance.firebasestorage.app",
  messagingSenderId: "302251261564",
  appId: "1:302251261564:web:d119d3fd0c886aa318d3f9",
  measurementId: "G-HJDLMPGXK3"
});
const firebaseMessaging = firebase.messaging();
firebaseMessaging.onBackgroundMessage(payload => {
  const title = payload.notification?.title || payload.data?.title || 'Signal Electronics';
  const options = {
    body: payload.notification?.body || payload.data?.body || 'You have a new notification.',
    icon: '/signal-admin-icon.svg',
    badge: '/signal-admin-icon.svg',
    data: payload.data || {}
  };
  self.registration.showNotification(title, options);
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = event.notification.data?.screen === 'notifications' ? '/?view=notifications' : '/';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
    const existing = clients.find(client => new URL(client.url).origin === self.location.origin);
    if (existing) { existing.navigate(target); return existing.focus(); }
    return self.clients.openWindow(target);
  }));
});

const CACHE_NAME = 'signal-admin-shell-v2';
const SHELL_URL = '/index.html';
const ICON_URL = '/signal-admin-icon.svg';
const MANIFEST_URL = '/manifest.webmanifest';

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const shellResponse = await fetch(SHELL_URL, { cache: 'reload' });
    if (!shellResponse.ok) throw new Error('Unable to download the app shell');
    const html = await shellResponse.clone().text();
    await cache.put(SHELL_URL, shellResponse);
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(match => match[1]);
    await cache.addAll([MANIFEST_URL, ICON_URL, ...assets]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith('signal-admin-shell-') && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(SHELL_URL, copy)));
      }
      return response;
    }).catch(() => caches.match(SHELL_URL)));
    return;
  }

  const path = url.pathname;
  const isAppAsset = path.startsWith('/assets/') ||
    path === SHELL_URL || path === MANIFEST_URL || path === ICON_URL;
  if (!isAppAsset) return;

  event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => {
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(request, copy)));
    }
    return response;
  })));
});
