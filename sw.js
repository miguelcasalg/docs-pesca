// Service worker (módulo): app offline + comprobación diaria de caducidades.
import { allDocs, getMeta, setMeta } from './db.js';
import { dueDocs, todayISO } from './core.js';

// Sube la versión al cambiar cualquier fichero de la app para que el móvil la actualice.
const CACHE = 'docs-pesca-v4';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './db.js',
  './core.js',
  './licencia.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './vendor/pdfjs/pdf.min.mjs',
  './vendor/pdfjs/pdf.worker.min.mjs',
  './vendor/fonts/jakarta-400.woff2',
  './vendor/fonts/jakarta-600.woff2',
  './vendor/fonts/jakarta-800.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(caches.match('./index.html').then((r) => r || fetch(req)));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((r) => r || fetch(req)));
});

async function checkAndNotify() {
  const due = dueDocs(await allDocs());
  try {
    if (due.length) await self.navigator.setAppBadge?.(due.length);
    else await self.navigator.clearAppBadge?.();
  } catch { /* sin soporte de badge */ }
  if (!due.length || Notification.permission !== 'granted') return;
  const today = todayISO();
  if ((await getMeta('lastNotified')) === today) return;
  const lines = due.slice(0, 3).map((x) => `${x.doc.title}: ${x.st.label}`);
  if (due.length > 3) lines.push(`y ${due.length - 3} más`);
  await self.registration.showNotification(
    due.length === 1 ? 'Documento por renovar' : `${due.length} documentos por renovar`,
    { body: lines.join('\n'), icon: './icons/icon-192.png', tag: 'caducidades' },
  );
  await setMeta('lastNotified', today);
}

self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'check-expiry') e.waitUntil(checkAndNotify());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then((cs) => (cs.length ? cs[0].focus() : self.clients.openWindow('./'))),
  );
});
