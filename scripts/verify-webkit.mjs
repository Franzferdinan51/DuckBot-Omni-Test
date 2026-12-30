import { webkit } from 'playwright';

// WebKit is the engine behind Safari and iOS Safari. This verifies the built
// PWA in WebKit at desktop and phone sizes, plus an offline cold reload after
// the service worker has cached the app shell, avatar and clips.
const BASE = process.env.DUCK_BOT_URL || 'http://127.0.0.1:3456';
const results = [];
let failures = 0;

function check(scope, name, passed, detail = '') {
  results.push({ scope, name, passed: Boolean(passed), detail });
  if (!passed) failures += 1;
  console.log(`${passed ? 'PASS' : 'FAIL'}  [${scope}] ${name}${detail ? ` — ${detail}` : ''}`);
}

const browser = await webkit.launch();

async function openPage(viewport) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  const failed = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text().slice(0, 240));
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`.slice(0, 240)));
  page.on('requestfailed', (req) => failed.push(`${req.url()} ${req.failure()?.errorText || ''}`));
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page
    .waitForFunction(
      () => window.__duckbotAvatarReady === true || Boolean(window.__duckbotAvatarError),
      { timeout: 30000 }
    )
    .catch(() => undefined);
  const state = await page.evaluate(async () => {
    const overflow = Math.max(
      document.documentElement.scrollWidth - window.innerWidth,
      document.body.scrollWidth - window.innerWidth
    );
    const manifest = await fetch('/manifest.webmanifest').then((response) => response.status).catch(() => 0);
    let sw = 'unsupported';
    if ('serviceWorker' in navigator) {
      sw = await Promise.race([
        navigator.serviceWorker.ready
          .then((registration) => `active:${Boolean(registration.active)}`)
          .catch((error) => `error:${error.message}`),
        new Promise((resolve) => setTimeout(() => resolve('timeout'), 6000))
      ]);
    }
    const webgl = (() => {
      try {
        const canvas = document.createElement('canvas');
        return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
      } catch {
        return false;
      }
    })();
    return {
      avatarReady: Boolean(window.__duckbotAvatarReady),
      avatarError: window.__duckbotAvatarError || null,
      status: document.querySelector('.status-pill')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      canvases: document.querySelectorAll('canvas').length,
      overflow,
      manifest,
      sw,
      webgl
    };
  });
  return { context, page, errors, failed, state };
}

async function verifyViewport(scope, viewport) {
  const { context, page, errors, failed, state } = await openPage(viewport);
  check(scope, 'avatar ready', state.avatarReady && !state.avatarError, state.avatarError || 'VRM loaded');
  check(scope, 'engine status', !/error/i.test(state.status), state.status);
  check(scope, 'WebGL available', state.webgl);
  check(scope, 'no horizontal overflow', state.overflow <= 1, `${state.overflow}px`);
  check(scope, 'manifest served', state.manifest === 200, `HTTP ${state.manifest}`);
  check(scope, 'service worker active', state.sw === 'active:true', state.sw);
  let settings = false;
  try {
    await page.locator('.top-actions .icon-button').last().click();
    await page.locator('.settings-sheet').waitFor({ state: 'visible', timeout: 5000 });
    settings = true;
    await page.locator('.sheet-header .icon-button').click();
  } catch {
    settings = false;
  }
  check(scope, 'settings sheet opens', settings);
  check(scope, 'no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  check(scope, 'no failed requests', failed.length === 0, failed.slice(0, 2).join(' | '));
  await context.close();
}

await verifyViewport('webkit-desktop', { width: 1440, height: 900 });
await verifyViewport('webkit-phone', { width: 390, height: 844 });

// Offline PWA check: load online, let the active worker cache assets, reload
// once online, then cut the network and reload again.
const offline = await openPage({ width: 390, height: 844 });
await offline.context.setOffline(false);
await offline.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
await offline.page
  .waitForFunction(() => window.__duckbotAvatarReady === true || Boolean(window.__duckbotAvatarError), { timeout: 30000 })
  .catch(() => undefined);
const cached = await offline.page.evaluate(async () => {
  const names = await caches.keys();
  if (!names.length) return 0;
  const cache = await caches.open(names[0]);
  return (await cache.keys()).length;
});
check('webkit-offline', 'assets cached', cached >= 5, `${cached} entries`);
await offline.context.setOffline(true);
let offlineState = { loaded: false, avatarReady: false, brand: null };
try {
  await offline.page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 });
  await offline.page.waitForFunction(
    () => Boolean(document.querySelector('.app-shell')) && Boolean(document.querySelector('.brand-name')),
    { timeout: 12000 }
  );
  await offline.page
    .waitForFunction(() => window.__duckbotAvatarReady === true || Boolean(window.__duckbotAvatarError), { timeout: 25000 })
    .catch(() => undefined);
  offlineState = await offline.page.evaluate(() => ({
    loaded: true,
    avatarReady: Boolean(window.__duckbotAvatarReady),
    brand: document.querySelector('.brand-name')?.textContent?.trim() || null
  }));
} catch (error) {
  offlineState = { loaded: false, avatarReady: false, brand: null, error: error.message };
}
await offline.context.setOffline(false);
check('webkit-offline', 'app shell loads offline', offlineState.loaded && offlineState.brand === 'DuckBot Omni', offlineState.error || 'cached shell');
check('webkit-offline', '3D avatar loads offline', offlineState.avatarReady);
await offline.context.close();
await browser.close();

console.log(`\n${failures === 0 ? 'ALL WEBKIT CHECKS PASSED' : `${failures} WEBKIT CHECK(S) FAILED`} — ${results.length} checks`);
process.exit(failures === 0 ? 0 : 1);
