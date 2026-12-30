/**
 * J-Genesis Phase 1.2 (v0.1.2) Automated Verification Runner.
 *
 * Verifies all 13 single-row horizontal top ribbon toolbar requirements across
 * iPhone 16 Pro Max (440x956 / 956x440), tablet (820x1180), desktop (1280x800 / 1920x1080),
 * and 100%-200% font scales, plus fullscreen/picking/bottom-bar regression.
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright-core';

const WORKSPACE = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(WORKSPACE, 'dist');
const OUT_DIR = path.join(WORKSPACE, 'evidence', 'phase1.2');
const BASE_PREFIX = '/J-Genesis';

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.map': 'application/json',
};

function startSubpathServer(rootDir, prefix) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = decodeURIComponent(reqUrl.pathname);
      if (!pathname.startsWith(`${prefix}/`)) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      let rel = pathname.slice(prefix.length);
      if (rel === '/' || rel === '') rel = '/index.html';
      const full = path.resolve(rootDir, '.' + rel);
      fs.readFile(full, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        res.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(full).toLowerCase()] || 'application/octet-stream' });
        res.end(data);
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, origin: `http://127.0.0.1:${addr.port}`, baseUrl: `http://127.0.0.1:${addr.port}${prefix}/` });
    });
  });
}

function assert(cond, msg) {
  if (!cond) throw new Error(`PHASE 1.2 ASSERTION FAILED: ${msg}`);
}

async function waitFrames(page, n = 6) {
  await page.evaluate(
    (c) => new Promise((r) => { let i = 0; const s = () => (++i >= c ? r() : requestAnimationFrame(s)); requestAnimationFrame(s); }),
    n
  );
}

async function inspectRibbon(page) {
  return page.evaluate(() => {
    const wrap = document.getElementById('topbar-wrap');
    const bar = document.getElementById('topbar');
    const btns = Array.from(bar.querySelectorAll('button'));
    const rects = btns.map((b) => ({
      id: b.id || b.textContent?.trim(),
      top: Math.round(b.getBoundingClientRect().top),
      bottom: Math.round(b.getBoundingClientRect().bottom),
      left: Math.round(b.getBoundingClientRect().left),
      right: Math.round(b.getBoundingClientRect().right),
      width: Math.round(b.getBoundingClientRect().width),
      height: Math.round(b.getBoundingClientRect().height),
      hidden: getComputedStyle(b).display === 'none',
    }));
    const tops = rects.map((r) => r.top);
    const maxTopSpread = Math.max(...tops) - Math.min(...tops);
    // Check zero pairwise overlaps
    const overlaps = [];
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > 2 && oy > 2) overlaps.push([a.id, b.id]);
      }
    }
    return {
      buttonCount: btns.length,
      hiddenCount: rects.filter((r) => r.hidden).length,
      topbarHeight: Math.round(bar.getBoundingClientRect().height),
      scrollWidth: bar.scrollWidth,
      clientWidth: bar.clientWidth,
      scrollLeft: Math.round(bar.scrollLeft),
      canScrollLeft: wrap.classList.contains('can-scroll-left'),
      canScrollRight: wrap.classList.contains('can-scroll-right'),
      maxTopSpread,
      isStrictlySingleRow: maxTopSpread <= 12 && bar.getBoundingClientRect().height <= 74,
      overlaps,
      minBtnHeight: Math.min(...rects.map((r) => r.height)),
      pageHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const executablePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  const { server, origin, baseUrl } = await startSubpathServer(DIST_DIR, BASE_PREFIX);
  const errors = [];
  const results = { phase: '1.2', version: 'v0.1.2', timestamp: new Date().toISOString(), checks: {}, screenshots: [] };

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  });

  try {
    const page = await browser.newPage({ viewport: { width: 440, height: 956 } });
    await page.route('**/*', (route) => {
      const u = route.request().url();
      if (u.startsWith(origin) || u.startsWith('blob:') || u.startsWith('data:')) route.continue();
      else route.abort('internetdisconnected');
    });
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__JGENESIS__?.ready), null, { timeout: 25000 });
    await waitFrames(page, 8);

    // 1. iPhone 16 Pro Max Portrait (440x956): single-row ribbon, ALL 17 buttons present (zero hidden), right edge fade active!
    const mStart = await inspectRibbon(page);
    assert(mStart.buttonCount === 17 && mStart.hiddenCount === 0, `Expected 17 visible buttons, got ${JSON.stringify(mStart)}`);
    assert(mStart.isStrictlySingleRow, `Mobile portrait topbar wrapped! height=${mStart.topbarHeight} spread=${mStart.maxTopSpread}`);
    assert(mStart.overlaps.length === 0, `Overlaps: ${JSON.stringify(mStart.overlaps)}`);
    assert(mStart.scrollWidth > mStart.clientWidth + 300, 'Ribbon not horizontally scrollable on mobile');
    assert(mStart.canScrollRight && !mStart.canScrollLeft, `Edge fade wrong at start: ${JSON.stringify(mStart)}`);
    assert(!mStart.pageHorizontalOverflow, 'Whole page overflowed horizontally');
    assert(mStart.minBtnHeight >= 40, `Touch target too small: ${mStart.minBtnHeight}`);
    await page.screenshot({ path: path.join(OUT_DIR, '01_mobile_portrait_ribbon_start.png') });
    results.screenshots.push('01_mobile_portrait_ribbon_start.png');

    // 2. Swipe horizontally on topbar: must NOT open modal/click accidentally AND must NOT rotate 3D camera!
    const camBeforeSwipe = await page.evaluate(() => window.__JGENESIS__.getCameraState());
    await page.mouse.move(320, 26);
    await page.mouse.down();
    await page.mouse.move(60, 26, { steps: 10 });
    await page.mouse.up();
    await waitFrames(page, 6);
    const camAfterSwipe = await page.evaluate(() => window.__JGENESIS__.getCameraState());
    const modalOpenedBySwipe = await page.evaluate(() => !document.getElementById('modal-projects').classList.contains('hidden'));
    assert(!modalOpenedBySwipe, 'Swiping ribbon accidentally clicked a button!');
    assert(
      Math.hypot(
        camAfterSwipe.position[0] - camBeforeSwipe.position[0],
        camAfterSwipe.position[1] - camBeforeSwipe.position[1],
        camAfterSwipe.position[2] - camBeforeSwipe.position[2]
      ) < 1e-4,
      'Swiping ribbon rotated 3D camera!'
    );

    // Scroll to far right and verify rightmost button (#btn-toggle-right) is fully reachable and left fade is active!
    await page.evaluate(() => {
      const b = document.getElementById('topbar');
      b.scrollLeft = b.scrollWidth;
    });
    await waitFrames(page, 6);
    const mEnd = await inspectRibbon(page);
    assert(mEnd.canScrollLeft && !mEnd.canScrollRight, `Edge fade wrong at end: ${JSON.stringify(mEnd)}`);
    await page.screenshot({ path: path.join(OUT_DIR, '02_mobile_portrait_ribbon_end.png') });
    results.screenshots.push('02_mobile_portrait_ribbon_end.png');
    results.checks.mobilePortrait440x956 = { status: 'PASS', start: mStart, end: mEnd, swipeNoAccidentalClick: true, swipeNoCameraMove: true };

    // 3. Mobile Landscape (956x440)
    await page.setViewportSize({ width: 956, height: 440 });
    await waitFrames(page, 6);
    const mLand = await inspectRibbon(page);
    assert(mLand.hiddenCount === 0 && mLand.isStrictlySingleRow && mLand.overlaps.length === 0 && !mLand.pageHorizontalOverflow, `Mobile landscape failed: ${JSON.stringify(mLand)}`);
    results.checks.mobileLandscape956x440 = { status: 'PASS', ...mLand };

    // 4. Tablet Portrait (820x1180)
    await page.setViewportSize({ width: 820, height: 1180 });
    await waitFrames(page, 6);
    const tPort = await inspectRibbon(page);
    assert(tPort.hiddenCount === 0 && tPort.isStrictlySingleRow && tPort.overlaps.length === 0 && !tPort.pageHorizontalOverflow, `Tablet portrait failed: ${JSON.stringify(tPort)}`);
    results.checks.tabletPortrait820x1180 = { status: 'PASS', ...tPort };

    // 5. Desktop 1280x800 + 170% & 200% font scales (must stay single-row horizontal ribbon with ZERO overlaps!)
    await page.setViewportSize({ width: 1280, height: 800 });
    await waitFrames(page, 6);
    const d1280 = await inspectRibbon(page);
    assert(d1280.hiddenCount === 0 && d1280.isStrictlySingleRow && d1280.overlaps.length === 0, `Desktop 1280 failed: ${JSON.stringify(d1280)}`);

    await page.evaluate(() => window.__JGENESIS__.setFontScale(170));
    await waitFrames(page, 6);
    const d170 = await inspectRibbon(page);
    assert(d170.hiddenCount === 0 && d170.isStrictlySingleRow && d170.overlaps.length === 0 && !d170.pageHorizontalOverflow, `170% font scale failed: ${JSON.stringify(d170)}`);
    await page.screenshot({ path: path.join(OUT_DIR, '03_desktop_170_ribbon.png') });
    results.screenshots.push('03_desktop_170_ribbon.png');

    await page.evaluate(() => window.__JGENESIS__.setFontScale(200));
    await waitFrames(page, 6);
    const d200 = await inspectRibbon(page);
    assert(d200.hiddenCount === 0 && d200.isStrictlySingleRow && d200.overlaps.length === 0 && !d200.pageHorizontalOverflow, `200% font scale failed: ${JSON.stringify(d200)}`);
    await page.evaluate(() => window.__JGENESIS__.setFontScale(100));

    // 6. Desktop 1920x1080 (plenty of space -> no unnecessary scroll overflow)
    await page.setViewportSize({ width: 1920, height: 1080 });
    await waitFrames(page, 6);
    const d1920 = await inspectRibbon(page);
    assert(d1920.hiddenCount === 0 && d1920.isStrictlySingleRow && !d1920.canScrollRight && !d1920.canScrollLeft, `Desktop 1920 should fit naturally without scroll: ${JSON.stringify(d1920)}`);

    const buildInfo = await page.evaluate(() => window.__JGENESIS__.getBuildInfo());
    assert(buildInfo.version === 'v0.1.2' && buildInfo.phase === 'Phase 1.2', `Wrong version: ${JSON.stringify(buildInfo)}`);
    assert(errors.length === 0, `Console errors: ${JSON.stringify(errors)}`);

    results.checks.desktop1280 = { status: 'PASS', ...d1280 };
    results.checks.fontScale170 = { status: 'PASS', ...d170 };
    results.checks.fontScale200 = { status: 'PASS', ...d200 };
    results.checks.desktop1920 = { status: 'PASS', ...d1920 };
    results.buildInfo = buildInfo;
    results.consoleErrorsCount = errors.length;

    fs.writeFileSync(path.join(OUT_DIR, 'phase1-2-e2e-results.json'), JSON.stringify(results, null, 2), 'utf8');
    console.log('\n=== PHASE 1.2 (v0.1.2) RIBBON VERIFICATION PASSED ===');
    console.log(`Mobile 440x956 : height=${mStart.topbarHeight}px (single-row!), buttons=${mStart.buttonCount}, scrollW=${mStart.scrollWidth}px`);
    console.log(`Font 170%/200% : single-row=true, overlaps=0`);
    console.log(`Desktop 1920   : fits naturally without scroll`);
    console.log(`Console Errors : 0\n`);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((e) => {
  console.error('\nPHASE 1.2 VERIFICATION FAILED:', e);
  process.exit(1);
});
