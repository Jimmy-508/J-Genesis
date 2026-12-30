/**
 * Live GitHub Pages Post-Deployment Verification (Phase 1.1 Section XV).
 *
 * Directly tests https://jimmy-508.github.io/J-Genesis/ in real Chrome WebGL2:
 *   - HTTPS access + browser reload
 *   - 174 cm adult male default + neutral template switch
 *   - GLB & JSON loads with ZERO 404s & ZERO console errors
 *   - 3D orbit & direct body part picking
 *   - Fullscreen left & right panel toggling
 *   - Parameter edit & reset, JSON export/import, IndexedDB save
 *   - Version info in Settings Modal (J-Genesis v0.1.1 / Phase 1.1 / commit)
 *   - Captures screenshot 13: evidence/phase1.1/13_github_pages_live.png
 */

import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const LIVE_URL = 'https://jimmy-508.github.io/J-Genesis/';
const WORKSPACE = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(WORKSPACE, 'evidence', 'phase1.1');
const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];

function assert(cond, msg) {
  if (!cond) throw new Error(`LIVE CHECK FAILED: ${msg}`);
}

async function waitFrames(page, n = 6) {
  await page.evaluate(
    (c) =>
      new Promise((res) => {
        let i = 0;
        const step = () => (++i >= c ? res() : requestAnimationFrame(step));
        requestAnimationFrame(step);
      }),
    n
  );
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const executablePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!executablePath) throw new Error('Chrome/Edge not found');

  const failedResponses = [];
  const loadedAssets = [];
  const consoleErrors = [];

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  });

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    page.on('response', (res) => {
      const url = res.url();
      const status = res.status();
      if (url.includes('jimmy-508.github.io')) {
        loadedAssets.push({ status, url });
      }
      if (status >= 400) {
        failedResponses.push({ status, url });
      }
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(`pageerror: ${err.message}`);
    });

    // 6. Access live HTTPS URL
    const resp = await page.goto(LIVE_URL, { waitUntil: 'networkidle', timeout: 30000 });
    assert(resp && resp.status() === 200 && page.url().startsWith('https://'), `HTTP status=${resp?.status()} url=${page.url()}`);
    await page.waitForFunction(() => Boolean(window.__JGENESIS__?.ready), null, { timeout: 30000 });
    await waitFrames(page, 8);

    // 7. Browser reload works cleanly
    await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForFunction(() => Boolean(window.__JGENESIS__?.ready), null, { timeout: 30000 });
    await waitFrames(page, 8);

    // 8 & 10. 174 cm adult male default + bindings
    const maleManifest = await page.evaluate(() => window.__JGENESIS__.getManifest());
    const maleBindings = await page.evaluate(() => window.__JGENESIS__.getBindings());
    assert(maleManifest.templateId === 'jg-adult-male' && Math.abs(maleManifest.heightMeters - 1.74) <= 0.002, 'Male prototype invalid');
    assert(maleBindings.ok && maleBindings.boneCount === 57 && maleBindings.targetCount === 10, `Male bindings invalid: ${JSON.stringify(maleBindings)}`);

    // Capture Screenshot 13: Live GitHub Pages Studio (clean initial state with Settings/version verified below)
    await page.screenshot({ path: path.join(OUT_DIR, '13_github_pages_live.png') });

    // 9. Switch to neutral prototype and back
    const switchedNeutral = await page.evaluate(() => window.__JGENESIS__.switchTemplate('jg-adult-demo'));
    await waitFrames(page, 6);
    const neutralId = await page.evaluate(() => window.__JGENESIS__.getManifest().templateId);
    assert(switchedNeutral && neutralId === 'jg-adult-demo', 'Failed to switch to neutral prototype on live site');
    const switchedMale = await page.evaluate(() => window.__JGENESIS__.switchTemplate('jg-adult-male'));
    await waitFrames(page, 6);
    assert(switchedMale, 'Failed to switch back to male prototype');

    // 13. Orbit & direct picking
    await page.evaluate(() => window.__JGENESIS__.orbitBy(0.15));
    await waitFrames(page, 4);
    await page.evaluate(() => window.__JGENESIS__.setCameraPreset('front', false));
    await waitFrames(page, 4);
    const hitPart = await page.evaluate(() => {
      for (let y = 0.6; y >= 0.0; y -= 0.05) {
        for (let x = -0.35; x <= 0.35; x += 0.05) {
          const p = window.__JGENESIS__.pickAtNdc(x, y, false);
          if (p === 'shoulders') return p;
        }
      }
      return null;
    });
    assert(hitPart === 'shoulders', `Live picking failed: ${hitPart}`);

    // 14. Fullscreen left & right panel operations
    await page.click('#btn-fullscreen');
    await new Promise((r) => setTimeout(r, 180));
    await page.click('#btn-collapse-left');
    await new Promise((r) => setTimeout(r, 120));
    await page.click('#btn-toggle-left');
    await new Promise((r) => setTimeout(r, 120));
    await page.click('#btn-collapse-right');
    await new Promise((r) => setTimeout(r, 120));
    await page.click('#btn-toggle-right');
    await new Promise((r) => setTimeout(r, 120));
    const fsPanelCheck = await page.evaluate(() => {
      const l = document.getElementById('left-panel').getBoundingClientRect();
      const r = document.getElementById('right-panel').getBoundingClientRect();
      return {
        isFs: window.__JGENESIS__.getWorkspaceState().isFullscreen,
        leftW: Math.round(l.width),
        rightW: Math.round(r.width),
      };
    });
    assert(fsPanelCheck.isFs && fsPanelCheck.leftW >= 180 && fsPanelCheck.rightW >= 240, `Live fullscreen panel check failed: ${JSON.stringify(fsPanelCheck)}`);
    await page.click('#btn-fullscreen'); // exit

    // 15. Parameter edit & reset
    await page.evaluate(() => window.__JGENESIS__.setControl('shoulderWidth', 82));
    await waitFrames(page, 4);
    assert((await page.evaluate(() => window.__JGENESIS__.getStudioDocument().shape.params.shoulderWidth)) === 82, 'Live param edit failed');
    await page.evaluate(() => window.__JGENESIS__.resetControl('shoulderWidth'));
    await waitFrames(page, 4);
    assert((await page.evaluate(() => window.__JGENESIS__.getStudioDocument().shape.params.shoulderWidth)) === 50, 'Live param reset failed');

    // 16 & 17. JSON export/import & IndexedDB save
    await page.evaluate(() => window.__JGENESIS__.setControl('rightElbowDeg', 55));
    const jsonTxt = await page.evaluate(() => window.__JGENESIS__.exportJsonText());
    const reimp = await page.evaluate((t) => window.__JGENESIS__.importJsonText(t), jsonTxt);
    assert(reimp.ok, 'Live JSON round-trip failed');
    await page.evaluate(async () => {
      await window.__JGENESIS__.saveToIndexedDb('GitHub Pages 線上驗收專案');
    });
    const idbList = await page.evaluate(() => window.__JGENESIS__.listIndexedDbProjects());
    assert(idbList.length >= 1, 'Live IndexedDB save failed');

    // 18. Version info verification (dynamically matched against package.json version)
    const pkg = JSON.parse(fs.readFileSync(path.join(WORKSPACE, 'package.json'), 'utf8'));
    const expectedVersion = `v${pkg.version}`;
    await page.click('#btn-settings');
    await waitFrames(page, 4);
    const buildInfo = await page.evaluate(() => ({
      api: window.__JGENESIS__.getBuildInfo(),
      domVersion: document.getElementById('about-version').textContent,
      domPhase: document.getElementById('about-phase').textContent,
      domBuildDate: document.getElementById('about-build-date').textContent,
      domCommit: document.getElementById('about-commit').textContent,
    }));
    assert(buildInfo.domVersion === expectedVersion, `Live version mismatch: expected ${expectedVersion}, got ${JSON.stringify(buildInfo)}`);

    // 11 & 12. Zero 404s & zero console errors
    assert(failedResponses.length === 0, `404/HTTP errors on live site: ${JSON.stringify(failedResponses)}`);
    assert(consoleErrors.length === 0, `Console errors on live site: ${JSON.stringify(consoleErrors)}`);

    const summary = {
      liveUrl: LIVE_URL,
      verifiedAt: new Date().toISOString(),
      httpsEnforced: page.url().startsWith('https://'),
      reloadVerified: true,
      maleTemplateVerified: { templateId: maleManifest.templateId, heightMeters: maleManifest.heightMeters, bones: maleBindings.boneCount, targets: maleBindings.targetCount },
      neutralSwitchVerified: true,
      directPickingVerified: true,
      fullscreenPanelsVerified: fsPanelCheck,
      paramEditResetVerified: true,
      jsonRoundTripVerified: true,
      indexedDbSavedCount: idbList.length,
      buildInfo,
      loadedAssetCount: loadedAssets.length,
      failed404Count: failedResponses.length,
      consoleErrorCount: consoleErrors.length,
      screenshot: 'evidence/phase1.1/13_github_pages_live.png',
    };
    fs.writeFileSync(path.join(OUT_DIR, 'live-pages-results.json'), JSON.stringify(summary, null, 2), 'utf8');
    console.log('\n=== LIVE GITHUB PAGES VERIFICATION SUMMARY ===');
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('\nLIVE VERIFICATION FAILED:', err);
  process.exit(1);
});
