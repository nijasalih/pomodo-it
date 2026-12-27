/* Pomodo It — Service Worker (offline cache-first shell + notification actions)
 * Subpath-safe relative URLs and cold-start action handoff via ?sw_action=.
 */
'use strict';

var CACHE_NAME = 'pomodo-it-cache-v10';
var APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './js/timer-engine.js',
  './js/store-repository.js',
  './js/alert-audio-service.js',
  './js/guided-break.js',
  './js/analytics-aggregator.js',
  './js/prompt-engine.js',
  './js/ui-controller.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/exercises/neck-roll.jpg',
  './icons/exercises/shoulder-shrugs.jpg',
  './icons/exercises/wrist-stretch.jpg',
  './icons/exercises/spinal-twist.jpg',
  './icons/exercises/chest-opener.jpg',
  './icons/exercises/posture-reset.jpg',
  './icons/exercises/calf-stretch.jpg',
  './icons/exercises/upper-back-reach.jpg'
];

var ALLOWED_ACTIONS = {
  advance: true,
  dismiss: true,
  extend5: true
};

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(APP_SHELL);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
          return null;
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (!request || request.method !== 'GET') return;

  var url;
  try {
    url = new URL(request.url);
  } catch (_err) {
    return;
  }
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request).then(function (cached) {
      if (cached) return cached;

      return fetch(request).then(function (response) {
        if (response && response.ok && response.type === 'basic') {
          var copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(request, copy).catch(function () {});
          }).catch(function () {});
        }
        return response;
      }).catch(function () {
        if (request.mode === 'navigate') {
          return caches.match('./index.html').then(function (fallback) {
            return fallback || caches.match('./') || new Response('Offline', { status: 503, statusText: 'Offline' });
          });
        }
        return new Response('', { status: 503, statusText: 'Offline' });
      });
    })
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();

  var rawAction = event.action || '';
  var action = ALLOWED_ACTIONS[rawAction] ? rawAction : null;
  var scopeUrl = (self.registration && self.registration.scope) ? self.registration.scope : './';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      var target = null;
      for (var i = 0; i < clientList.length; i++) {
        var client = clientList[i];
        if (!target) target = client;
        if (client.url && client.url.indexOf(scopeUrl) === 0) {
          target = client;
          break;
        }
      }

      if (target) {
        return target.focus().then(function (focused) {
          var dest = focused || target;
          if (action && dest && typeof dest.postMessage === 'function') {
            dest.postMessage({ type: 'POMODO_SW_ACTION', action: action });
          }
          return dest;
        }).catch(function () {
          if (action && typeof target.postMessage === 'function') {
            target.postMessage({ type: 'POMODO_SW_ACTION', action: action });
          }
        });
      }

      if (self.clients.openWindow) {
        var openUrl = action
          ? scopeUrl + (scopeUrl.indexOf('?') === -1 ? '?' : '&') + 'sw_action=' + encodeURIComponent(action)
          : scopeUrl;
        return self.clients.openWindow(openUrl).catch(function () {
          return null;
        });
      }

      return null;
    })
  );
});
