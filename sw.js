/* A Quiet Sudoku service worker template. Build replaces the two placeholders. */

const BUILD_ID = 'daa33a1abe';
const CACHE = `aqs-${BUILD_ID}`;
const PRECACHE = ["assets/home/bokusho-dark-780x1688.webp","assets/home/bokusho-light-780x1688.webp","assets/icons/apple-touch-icon.png","assets/icons/favicon.svg","assets/icons/icon-192.png","assets/icons/icon-512.png","assets/icons/icon-maskable-512.png","index.html","manifest.webmanifest","privacy.html","privacy.ru.html","src/app.js","src/audio/feedback-kit.js","src/audio/music.js","src/audio/track-loader.js","src/engine/board.js","src/engine/generator.js","src/engine/grid.js","src/engine/hints.js","src/engine/history.js","src/engine/rater.js","src/engine/reducer.js","src/engine/rng.js","src/engine/selectors.js","src/engine/solver.js","src/engine/stats.js","src/engine/techniques.js","src/i18n/en.js","src/i18n/index.js","src/i18n/ru.js","src/main.js","src/state/actions.js","src/state/store.js","src/storage/autosave.js","src/storage/schema.js","src/storage/storage.js","src/styles/art.css","src/styles/base.css","src/styles/board.css","src/styles/compat.css","src/styles/controls.css","src/styles/dialogs.css","src/styles/layout.css","src/styles/micrographics.css","src/styles/motion.css","src/styles/tokens.css","src/styles/vendor/quiet-grid/fonts/InterVariable-Cyrillic.woff2","src/styles/vendor/quiet-grid/fonts/InterVariable.woff2","src/styles/vendor/quiet-grid/fonts/JetBrainsMono-Bold-Cyrillic.woff2","src/styles/vendor/quiet-grid/fonts/JetBrainsMono-Bold.woff2","src/styles/vendor/quiet-grid/fonts/JetBrainsMono-Medium-Cyrillic.woff2","src/styles/vendor/quiet-grid/fonts/JetBrainsMono-Medium.woff2","src/styles/vendor/quiet-grid/fonts/JetBrainsMono-Regular-Cyrillic.woff2","src/styles/vendor/quiet-grid/fonts/JetBrainsMono-Regular.woff2","src/styles/vendor/quiet-grid/quiet-grid-feedback.js","src/styles/vendor/quiet-grid/quiet-grid.css","src/styles/vendor/quiet-grid/quiet-grid.js","src/styles/vendor/quiet-grid/theme-sudoku-dark.css","src/styles/vendor/quiet-grid/theme-sudoku-light.css","src/ui/announce.js","src/ui/board.js","src/ui/hint.js","src/ui/home.js","src/ui/icons.js","src/ui/keyboard.js","src/ui/keypad.js","src/ui/motion.js","src/ui/pause.js","src/ui/preview.js","src/ui/result.js","src/ui/settings.js","src/ui/sheet.js","src/ui/stats.js","src/ui/status.js","src/ui/toolbar.js","src/ui/viewport.js","src/worker/client.js","src/worker/generator.worker.js"];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      // A unique query bypasses the old SW's cache-first handler, so the new
      // cache can never be seeded with stale JS/CSS.
      cache
        .addAll(
          PRECACHE.map(
            (url) => new Request(`${url}?sw=${BUILD_ID}`, { cache: 'reload' }),
          ),
        )
        .then(() => self.skipWaiting()),
    ),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('aqs-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match(new URL('./index.html', self.location).href, {
          ignoreSearch: true,
        }),
      ),
    );
    return;
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(request);
    }),
  );
});
