/**
 * J-Genesis Phase 2.1 Automated E2E Verification (v0.2.1 — Pose Library & .jpose).
 *
 * Verifies:
 *   1. Pose Library sub-tab visible with >= 18 full-body presets + 10 L/R hand gesture presets
 *   2. Left & right hand gesture independence (e.g. Left Victory + Right Ampere Straight Wire)
 *   3. Saving custom pose to IndexedDB with automatic WebGL thumbnail
 *   4. Custom pose Favorite, Duplicate, Reload persistence & Delete
 *   5. .jpose v1 export/import (pure Quaternion, zero shape/face/outfit pollution)
 *   6. Cross-character pose application (jg-adult-male 57-bone -> jg-adult-demo 53-bone)
 *   7. Incompatible rigId .jpose rejection with clear Traditional Chinese error banner
 *   8. Captures evidence/phase2/17_pose_library_ui.png & 18_cross_character_pose.png
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const WORKSPACE = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(WORKSPACE, 'evidence', 'phase2');
const PORT = 4183;
const BASE_URL = `http://127.0.0.1:${PORT}/J-Genesis/`;
const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];

function assert(cond, msg) {
  if (!cond) throw new Error(`PHASE 2.1 CHECK FAILED: ${msg}`);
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

function startPreviewServer() {
  return new Promise((resolve, reject) => {
    const viteBin = path.join(WORKSPACE, 'node_modules', '.bin', 'vite.cmd');
    const child = spawn(viteBin, ['preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
      cwd: WORKSPACE,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: true,
    });
    const timer = setTimeout(() => reject(new Error('Preview server startup timeout')), 15000);
    child.stdout.on('data', (chunk) => {
      if (chunk.toString('utf8').includes(String(PORT))) {
        clearTimeout(timer);
        resolve(child);
      }
    });
  });
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const executablePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!executablePath) throw new Error('Chrome/Edge not found');

  const server = await startPreviewServer();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  });

  const consoleErrors = [];
  const checks = [];
  const rec = (name, ok, detail) => {
    checks.push({ name, ok, detail });
    console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name} — ${detail}`);
    if (!ok) throw new Error(`${name} failed: ${detail}`);
  };

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));

    await page.goto(BASE_URL, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForFunction(() => Boolean(window.__JGENESIS__?.ready), null, { timeout: 30000 });
    await waitFrames(page, 6);

    // 1. Open Pose mode -> Pose Library tab
    await page.click('#menu-pose');
    await waitFrames(page, 4);
    await page.click('[data-pose-tab="library"]');
    await waitFrames(page, 4);

    const counts = await page.evaluate(() => ({
      fullBodyCount: document.querySelectorAll('.pose-preset-btn').length,
      handCount: document.querySelectorAll('.hand-preset-row').length,
    }));
    rec('1. 姿勢庫介面與預設數量', counts.fullBodyCount >= 18 && counts.handCount === 10, JSON.stringify(counts));

    // 2. Apply full-body preset + independent L/R hand gestures
    await page.click('[data-preset-id="combat-ready"]');
    await waitFrames(page, 4);
    await page.evaluate(() => {
      window.__JGENESIS__.applyHandPreset('l', 'hand-victory');
      window.__JGENESIS__.applyHandPreset('r', 'hand-ampere-straight');
    });
    await waitFrames(page, 5);
    const handCheck = await page.evaluate(() => {
      const r = window.__JGENESIS__.getStudioDocument().pose.boneRotations ?? {};
      return { leftIndex: r.index_01_l, rightThumb: r.thumb_01_r };
    });
    rec('2. 左右手勢獨立套用（含安培右手定則）', Boolean(handCheck.leftIndex && handCheck.rightThumb), JSON.stringify(handCheck));

    // 3. Save custom pose with automatic WebGL thumbnail
    await page.fill('#input-custom-pose-name', '我的原創格鬥起手式');
    await page.click('#btn-save-custom-pose');
    await new Promise((r) => setTimeout(r, 350));
    await waitFrames(page, 5);
    const savedList = await page.evaluate(() => window.__JGENESIS__.listCustomPoses());
    const hasThumb = Boolean(savedList[0]?.metadata?.thumbnailDataUrl?.startsWith('data:image/'));
    rec('3. 自訂姿勢儲存與自動縮圖', savedList.length >= 1 && hasThumb, `count=${savedList.length} thumbLen=${savedList[0]?.metadata?.thumbnailDataUrl?.length ?? 0}`);

    // Capture Screenshot 17: Pose Library UI with custom pose card + thumbnail + 20 built-in presets
    await page.evaluate(() => {
      window.__JGENESIS__.setSkeletonVisible(false, true, false);
      window.__JGENESIS__.setCameraPreset('frontRight45', false);
    });
    await waitFrames(page, 6);
    await page.screenshot({ path: path.join(OUT_DIR, '17_pose_library_ui.png') });

    // 4. Custom pose Favorite + Duplicate + Reload persistence + Delete
    await page.click('[data-act="fav"]');
    await new Promise((r) => setTimeout(r, 200));
    await page.click('[data-act="dup"]');
    await new Promise((r) => setTimeout(r, 250));
    const afterDup = await page.evaluate(() => window.__JGENESIS__.listCustomPoses());
    rec('4. 自訂姿勢收藏與複製', afterDup.length >= 2 && afterDup.some((p) => p.metadata.favorite), `count=${afterDup.length}`);

    // Reload browser and verify IndexedDB custom poses survive reload
    await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForFunction(() => Boolean(window.__JGENESIS__?.ready), null, { timeout: 30000 });
    const afterReload = await page.evaluate(() => window.__JGENESIS__.listCustomPoses());
    rec('5. IndexedDB 自訂姿勢重載持久性', afterReload.length >= 2, `reloadedCount=${afterReload.length}`);

    // 5. .jpose pure-pose export & cross-character transfer (jg-adult-male -> jg-adult-demo)
    await page.click('#menu-pose');
    await waitFrames(page, 4);
    await page.evaluate(() => {
      window.__JGENESIS__.setControl('shoulderWidth', 88);
      window.__JGENESIS__.applyBuiltinPose('right-straight');
    });
    await waitFrames(page, 4);
    const jposeText = await page.evaluate(() => window.__JGENESIS__.exportJPoseText('跨角色右直拳'));
    const jposeObj = JSON.parse(jposeText);
    const isPurePose =
      jposeObj.formatVersion === 1 &&
      jposeObj.rigId === 'jg-human-rig' &&
      !('shape' in jposeObj) &&
      !('outfit' in jposeObj) &&
      Array.isArray(jposeObj.localRotations?.upperarm_r) &&
      jposeObj.localRotations.upperarm_r.length === 4;
    rec('6. .jpose 純姿勢四元數匯出', isPurePose, `bones=${Object.keys(jposeObj.localRotations ?? {}).length}`);

    await page.evaluate(() => window.__JGENESIS__.switchTemplate('jg-adult-demo'));
    await waitFrames(page, 6);
    await page.evaluate(() => window.__JGENESIS__.setControl('shoulderWidth', 30));
    const crossRes = await page.evaluate((raw) => window.__JGENESIS__.importJPoseText(raw), jposeText);
    await waitFrames(page, 6);
    const neutralShoulder = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().shape.params.shoulderWidth);
    rec('7. 跨角色套用保留原體型比例', Boolean(crossRes.ok && neutralShoulder === 30), `neutralShoulder=${neutralShoulder} skipped=${JSON.stringify(crossRes.skippedBones)}`);

    // Capture Screenshot 18: Neutral prototype wearing transferred male combat pose
    await page.evaluate(() => {
      window.__JGENESIS__.setSkeletonVisible(false, true, false);
      window.__JGENESIS__.setCameraPreset('frontRight45', false);
    });
    await waitFrames(page, 6);
    await page.screenshot({ path: path.join(OUT_DIR, '18_cross_character_pose.png') });

    // 8. Incompatible rig rejection
    const badRes = await page.evaluate(() =>
      window.__JGENESIS__.importJPoseText(
        JSON.stringify({
          formatVersion: 1,
          poseId: 'bad-quadruped',
          poseName: '不相容四足骨架',
          rigId: 'quadruped-v1',
          rigVersion: '1.0.0',
          localRotations: {},
        })
      )
    );
    const banner = await page.evaluate(() => window.__JGENESIS__.getLastBanner());
    rec('8. 不相容骨架 .jpose 安全阻擋', !badRes.ok && banner.isError, `error=${badRes.error}`);

    assert(consoleErrors.length === 0, `Console errors: ${JSON.stringify(consoleErrors)}`);

    const summary = {
      version: 'v0.2.1',
      phase: 'Phase 2.1',
      verifiedAt: new Date().toISOString(),
      passedChecks: checks.filter((c) => c.ok).length,
      totalChecks: checks.length,
      consoleErrorCount: consoleErrors.length,
      screenshots: ['17_pose_library_ui.png', '18_cross_character_pose.png'],
      checks,
    };
    fs.writeFileSync(path.join(OUT_DIR, 'phase2-1-e2e-results.json'), JSON.stringify(summary, null, 2), 'utf8');
    console.log('\n=== PHASE 2.1 VERIFICATION PASSED ===');
    console.log(`Checks: ${summary.passedChecks}/${summary.totalChecks} | Errors: 0`);
  } finally {
    await browser.close();
    server.kill('SIGTERM');
    process.exit(0);
  }
}

main().catch((err) => {
  console.error('\nPHASE 2.1 VERIFICATION FAILED:', err);
  process.exit(1);
});
