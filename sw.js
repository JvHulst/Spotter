// Service worker: keeps the app usable offline. Files are served from the cache and refreshed
// from the network in the background, so a new version is picked up on the next launch.

const CACHE = "spotter-v38";
const SHELL = [
  "./", "index.html", "manifest.webmanifest", "css/app.css",
  "js/app.js", "js/carry.js", "js/charts.js", "js/db.js", "js/gestures.js", "js/history.js", "js/library.js", "js/morph.js", "js/motion.js", "js/program.js", "js/progression.js",
  "js/push.js", "js/reorder.js", "js/rest.js", "js/confetti.js", "js/explosion.js", "js/sounds.js", "js/state.js", "js/strong.js", "js/sync.js", "js/ui.js", "js/workout.js",
  "js/views/body.js", "js/views/editor.js", "js/views/library-view.js", "js/views/log.js", "js/views/muscles.js", "js/views/progress.js", "js/views/settings.js",
  "js/views/sheet.js", "js/views/star.js", "js/views/today.js", "js/views/training.js", "js/views/workout-view.js",
  "data/cues.json", "data/exercises.csv", "data/patterns.csv", "data/splits.json", "sounds/bell.mp3", "sounds/explosion.mp3", "sounds/fahhh.mp3", "img/explosion.png", "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png",
];

self.addEventListener("install", (event) => {
  // Past the browser's own cache, so that all files are of the same version.
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((url) => new Request(url, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin) return;
  event.respondWith(caches.open(CACHE).then(async (cache) => {
    const cached = await cache.match(event.request, { ignoreSearch: true });
    const fresh = fetch(event.request).then((res) => {
      if (res.ok) cache.put(event.request, res.clone());
      return res;
    });
    if (cached) {
      event.waitUntil(fresh.catch(() => {}));
      return cached;
    }
    return fresh;
  }));
});

// A rest alert from the push server (see js/push.js), shown also when the app is closed.
self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data?.json() ?? {};
  } catch {}
  event.waitUntil(self.registration.showNotification(message.title ?? "Rest is over",
    { body: message.body ?? "", tag: "rest", icon: "icons/icon-192.png" }));
});

// Tapping an alert opens the app.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: "window" })
    .then((windows) => windows[0]?.focus() ?? self.clients.openWindow("./#workout")));
});
