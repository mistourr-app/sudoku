import { getLocale, initI18n, t } from './i18n/index.js';
import { BRAND } from './i18n/en.js';

/** Same precedence as the app: `?lang=` first, then the stored setting. */
function bootLocale() {
  try {
    const param = new URLSearchParams(location.search).get('lang');
    if (param === 'ru' || param === 'en') return param;
    const raw = localStorage.getItem('aqs.settings');
    const data = raw ? JSON.parse(raw).data : null;
    return data?.locale === 'ru' ? 'ru' : 'en';
  } catch {
    return 'en';
  }
}

initI18n(bootLocale());
document.documentElement.lang = getLocale();
document.title = t('meta.title');
const description = document.querySelector('meta[name="description"]');
if (description) description.setAttribute('content', t('meta.description'));

const root = document.getElementById('app');
const bootFallback = document.getElementById('boot-fallback');
const bootText = document.getElementById('boot-fallback-text');
const bootReload = document.getElementById('boot-fallback-reload');
const bootBrand = document.getElementById('boot-fallback-brand');
const bootTagline = document.getElementById('boot-fallback-tagline');
if (bootBrand) bootBrand.textContent = BRAND.wordmark;
if (bootTagline) bootTagline.textContent = t('brand.tagline');
if (bootReload) bootReload.textContent = t('errors.reload');
const params = new URLSearchParams(location.search);

function showBootError(error) {
  console.error('Could not start A Quiet Sudoku.', error);
  if (root) root.hidden = true;
  if (bootText) {
    const missingEngine =
      /engine|Failed to fetch dynamically imported module|Cannot find module/i.test(
        String(error?.message || error || ''),
      );
    bootText.textContent = missingEngine ? t('errors.engineMissing') : t('errors.boot');
  }
  if (bootFallback) bootFallback.hidden = false;
  document.documentElement.dataset.boot = 'error';
}

bootReload?.addEventListener('click', () => location.reload());

function createUpdateToast() {
  const region = document.createElement('div');
  region.className = 'ds-toast-region';
  region.setAttribute('aria-live', 'polite');
  const toast = document.createElement('div');
  toast.className = 'ds-toast';
  toast.hidden = true;
  toast.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.className = 'ds-toast__text';
  const actions = document.createElement('span');
  actions.className = 'ds-toast__actions';
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.className = 'ds-toast__action';
  reload.textContent = t('update.reload');
  const later = document.createElement('button');
  later.type = 'button';
  later.className = 'ds-toast__action';
  later.textContent = t('update.later');
  actions.append(reload, later);
  toast.append(text, actions);
  region.append(toast);
  document.body.append(region);
  return { toast, text, reload, later };
}

async function registerServiceWorker() {
  const env = document.querySelector('meta[name="app-env"]')?.getAttribute('content');
  if (env !== 'production') return;
  // The Android shell bundles every asset inside the APK. A service worker
  // there only risks serving an older build after an app update.
  if (params.get('shell') === 'android') return;
  if (!('serviceWorker' in navigator)) return;

  let updateToast = null;
  let reloading = false;

  try {
    const registration = await navigator.serviceWorker.register('./sw.js', {
      scope: './',
      updateViaCache: 'none',
    });
    registration.update?.().catch(() => {});

    const offerUpdate = (worker) => {
      if (!worker || !navigator.serviceWorker.controller) return;
      if (!updateToast) updateToast = createUpdateToast();
      updateToast.text.textContent = t('update.ready');
      updateToast.toast.hidden = false;
      updateToast.reload.onclick = () => {
        worker.postMessage({ type: 'SKIP_WAITING' });
        updateToast.toast.hidden = true;
      };
      updateToast.later.onclick = () => {
        updateToast.toast.hidden = true;
      };
    };

    if (registration.waiting) offerUpdate(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed') offerUpdate(worker);
      });
    });

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      location.reload();
    });

    setTimeout(() => {
      registration.update?.().catch(() => {});
    }, 30 * 60 * 1000);
  } catch (error) {
    // itch.io iframes and non-secure hosts may reject service workers. The game
    // itself is fully static and continues without one.
    console.warn('Service worker not registered.', error);
  }
}

async function boot() {
  try {
    if (params.has('preview')) {
      const kind = params.get('preview') || 'game';
      const [{ createPreview }, { createApp }] = await Promise.all([
        import('./ui/preview.js'),
        import('./app.js'),
      ]);
      const preview = createPreview(kind);
      preview.state.previewKind = kind;
      if (params.get('theme') === 'dark') preview.state.settings.theme = 'dark';
      if (params.get('theme') === 'light') preview.state.settings.theme = 'light';
      if (params.get('digits') === 's' || params.get('digits') === 'l') {
        preview.state.settings.digitSize = params.get('digits');
      }
      const app = await createApp({
        root,
        engine: preview.engine,
        previewState: preview.state,
        initialRoute: preview.route,
      });
      if (params.get('debug') === '1') window.__AQS_APP__ = app;
      return;
    }

    const { createApp } = await import('./app.js');
    const app = await createApp({ root });
    if (params.get('debug') === '1') window.__AQS_APP__ = app;
    registerServiceWorker();
  } catch (error) {
    showBootError(error);
  }
}

boot();
