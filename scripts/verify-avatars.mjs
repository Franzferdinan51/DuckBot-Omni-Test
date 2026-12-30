import { chromium } from 'playwright';

// Verifies the avatar catalog, every bundled VRM, thumbnails and the picker flow.
const BASE = process.env.DUCK_BOT_URL || 'http://127.0.0.1:3456';
let failures = 0;
function check(name, passed, detail = '') {
  if (!passed) failures += 1;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const browser = await chromium.launch({ channel: 'chrome' });
const catalogResponse = await fetch(`${BASE}/avatars/catalog.json`);
const catalog = await catalogResponse.json();
const avatars = Array.isArray(catalog) ? catalog : catalog.avatars || [];
check('catalog has multiple avatars', avatars.length >= 4, `${avatars.length} entries`);

for (const avatar of avatars) {
  const thumb = await fetch(`${BASE}/avatars/${avatar.id}/${avatar.thumb || 'thumb.jpg'}`);
  check(`${avatar.name}: thumbnail`, thumb.status === 200 && (thumb.headers.get('content-type') || '').startsWith('image/'), `HTTP ${thumb.status}`);
}

for (const avatar of avatars) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text().slice(0, 200)); });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`.slice(0, 200)));
  const responseSeen = page.waitForResponse(
    (response) => response.url().endsWith(`/avatars/${avatar.id}/${avatar.file || 'model.vrm'}`) && response.status() === 200,
    { timeout: 40000 }
  );
  await page.goto(`${BASE}/?avatar=${avatar.id}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  let loaded = false;
  try {
    await responseSeen;
    await page.waitForFunction(() => window.__duckbotAvatarReady === true, { timeout: 40000 });
    loaded = true;
  } catch {
    loaded = false;
  }
  check(`${avatar.name}: model loads`, loaded, `${avatar.file || 'model.vrm'}`);
  check(`${avatar.name}: no errors`, errors.length === 0, errors.slice(0, 2).join(' | '));
  await context.close();
}

// Picker flow: open settings, choose a non-default avatar, verify persistence across reload.
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForFunction(() => window.__duckbotAvatarReady === true, { timeout: 40000 });
await page.locator('.top-actions .icon-button').last().click();
await page.locator('.avatar-grid').waitFor({ state: 'visible', timeout: 5000 });
const cards = await page.locator('.avatar-card').count();
check('picker lists all avatars', cards === avatars.length, `${cards}/${avatars.length} cards`);
const target = avatars.find((item) => item.id !== 'vivi') || avatars[0];
const switchResponse = page.waitForResponse(
  (response) => response.url().endsWith(`/avatars/${target.id}/${target.file || 'model.vrm'}`) && response.status() === 200,
  { timeout: 40000 }
);
await page.getByRole('radio', { name: `Use avatar ${target.name}` }).click();
await switchResponse;
await page.waitForFunction(() => window.__duckbotAvatarReady === true, { timeout: 40000 });
const stored = await page.evaluate(() => window.localStorage.getItem('duckbot.avatar'));
check('selection persists to localStorage', stored === target.id, stored || 'missing');
const selectedChecked = await page.getByRole('radio', { name: `Use avatar ${target.name}` }).getAttribute('aria-checked');
check('selected card is marked', selectedChecked === 'true', selectedChecked || 'null');
await page.locator('.sheet-header .icon-button').click();
await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForFunction(() => window.__duckbotAvatarReady === true, { timeout: 40000 });
const persisted = await page.evaluate(() => window.localStorage.getItem('duckbot.avatar'));
check('selection survives reload', persisted === target.id, persisted || 'missing');
await context.close();
await browser.close();

console.log(`\n${failures === 0 ? 'ALL AVATAR CHECKS PASSED' : `${failures} AVATAR CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
