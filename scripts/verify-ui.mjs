import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const baseUrl = (process.env.DUCK_BOT_URL || 'http://127.0.0.1:3456').replace(/\/$/, '');
const avatarId = (process.env.DUCK_BOT_AVATAR || 'hair-male').trim();
const mode = process.argv.includes('--live') ? 'live' : 'all';
const outDir = path.resolve('docs/screenshots');
await mkdir(outDir, { recursive: true });

const results = { baseUrl, avatar: avatarId, ok: true, checks: [], errors: [], screenshots: [] };

function check(name, passed, detail = '') {
  results.checks.push({ name, passed, detail });
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!passed) results.ok = false;
}

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
    '--hide-scrollbars'
  ]
});

async function openStage(viewport, isMobile = false) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: viewport.width < 600 ? 2 : 1,
    isMobile,
    hasTouch: isMobile,
    permissions: ['microphone', 'camera'],
    colorScheme: 'dark'
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await page.goto(`${baseUrl}/?avatar=${encodeURIComponent(avatarId)}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForFunction(
    () => (window).__duckbotAvatarReady === true || Boolean((window).__duckbotAvatarError),
    { timeout: 35_000 }
  );
  const avatar = await page.evaluate(() => ({
    ready: Boolean((window).__duckbotAvatarReady),
    error: (window).__duckbotAvatarError || null
  }));
  return { context, page, errors, avatar };
}

// ── Desktop stage ────────────────────────────────────────────
const desktop = await openStage({ width: 1440, height: 900 });
check('desktop avatar ready', desktop.avatar.ready && !desktop.avatar.error, desktop.avatar.error || 'VRM loaded');
await desktop.page.waitForTimeout(1400);
check('desktop brand rendered', (await desktop.page.locator('.brand-name').innerText()).includes('DuckBot'));
check('desktop hero headline visible', await desktop.page.locator('.hero-copy h1').isVisible());
const desktopStatus = (await desktop.page.locator('.status-pill').innerText()).replace(/\s+/g, ' ').trim();
check('desktop engine reports ready', /Ready|Live|Warming/i.test(desktopStatus), desktopStatus);
const shot = `desktop-hero.png`;
const desktopShot = path.join(outDir, 'desktop-hero.png');
await desktop.page.screenshot({ path: desktopShot, fullPage: false });
results.screenshots.push(shot);

// Settings sheet opens and closes cleanly.
await desktop.page.locator('.top-actions .icon-button').last().click();
await desktop.page.waitForSelector('.settings-sheet', { timeout: 5000 });
check('settings sheet opens', await desktop.page.locator('.settings-sheet').isVisible());
const sheetText = await desktop.page.locator('.settings-sheet').innerText();
check('settings shows MiniCPM-o 5.5 runtime', /MiniCPM-o 5\.5/.test(sheetText));
await desktop.page.locator('.sheet-header .icon-button').click();
await desktop.page.waitForSelector('.settings-sheet', { state: 'detached', timeout: 5000 });

// Camera preview (fake media device in headless Chrome) proves the video path mounts.
await desktop.page.locator('button[aria-label="Turn camera on"]').click();
await desktop.page.waitForSelector('.camera-preview', { timeout: 5000 });
check('camera preview opens', await desktop.page.locator('.camera-preview').isVisible());
const cameraLive = await desktop.page
  .waitForFunction(
    () => {
      const video = document.querySelector('video.camera-preview');
      return Boolean(video && video.readyState >= 2 && !video.paused);
    },
    { timeout: 6000 }
  )
  .then(() => true)
  .catch(() => false);
check('camera preview is receiving frames', cameraLive);
await desktop.page.locator('.preview-close').click();
await desktop.page.waitForSelector('.camera-preview', { state: 'detached', timeout: 5000 });
check('camera preview closes', true);

// ── Live session end-to-end (real backend + model) ───────────
if (mode === 'live' || mode === 'all') {
  const ready = /Ready|Live/i.test(desktopStatus);
  if (!ready) {
    console.log(`SKIP  live call — engine not ready (${desktopStatus})`);
  } else {
    await desktop.page.locator('.orb-button').click();
    await desktop.page.waitForFunction(() => document.querySelector('.status-pill')?.textContent?.includes('Live'), { timeout: 30_000 });
    check('live session established with llama-omni-server', true, 'status pill shows Live');
    await desktop.page.waitForTimeout(2500);
    const liveStatus = (await desktop.page.locator('.status-pill').innerText()).replace(/\s+/g, ' ').trim();
    check('live call is active', /Live/i.test(liveStatus), liveStatus);
    const liveShot = path.join(outDir, 'desktop-live.png');
    await desktop.page.screenshot({ path: liveShot, fullPage: false });
    results.screenshots.push('desktop-live.png');
    await desktop.page.locator('.orb-button').click();
    await desktop.page.waitForFunction(() => !document.querySelector('.status-pill')?.textContent?.includes('Live'), { timeout: 10_000 });
    check('live session closes cleanly', true);
  }
}

check('desktop has no console errors', desktop.errors.length === 0, desktop.errors.slice(0, 4).join(' | '));
results.errors.push(...desktop.errors);
await desktop.context.close();

// ── Mobile stage ─────────────────────────────────────────────
const phone = await openStage({ width: 390, height: 844 }, true);
check('mobile avatar ready', phone.avatar.ready && !phone.avatar.error, phone.avatar.error || 'VRM loaded');
await phone.page.waitForTimeout(1200);
check('mobile hero is hidden for focus', !(await phone.page.locator('.hero-copy').isVisible()));
const phoneShot = path.join(outDir, 'mobile-hero.png');
await phone.page.screenshot({ path: phoneShot, fullPage: false });
results.screenshots.push('mobile-hero.png');
const orbBox = await phone.page.locator('.orb-button').boundingBox();
check('mobile orb is comfortably tappable', Boolean(orbBox && orbBox.width >= 72 && orbBox.height >= 72), orbBox ? `${Math.round(orbBox.width)}x${Math.round(orbBox.height)}` : 'missing');
const overflow = await phone.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check('mobile has no horizontal overflow', overflow <= 1, `${overflow}px`);
const phoneSettings = phone.page.locator('.top-actions .icon-button').last();
check('mobile settings button visible', await phoneSettings.isVisible());
await phoneSettings.click();
await phone.page.waitForSelector('.settings-sheet', { timeout: 5000 });
check('mobile settings sheet opens', await phone.page.locator('.settings-sheet').isVisible());
await phone.page.locator('.sheet-header .icon-button').click();
await phone.page.waitForSelector('.settings-sheet', { state: 'detached', timeout: 5000 });
check('mobile has no console errors', phone.errors.length === 0, phone.errors.slice(0, 4).join(' | '));
results.errors.push(...phone.errors);
await phone.context.close();

await browser.close();
await writeFile(path.join(outDir, 'verify-results.json'), JSON.stringify(results, null, 2));
console.log(`\n${results.ok ? 'ALL CHECKS PASSED' : 'SOME CHECKS FAILED'} — screenshots in ${outDir}`);
process.exit(results.ok ? 0 : 1);
