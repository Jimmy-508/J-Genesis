// 外部模型匯入與共用骨架系統（Phase 1）雙模型實機驗收。
// 用法: npm run build 後執行 node scripts/run-external-import-verification.mjs
// 模型經 Playwright 路由攔截由本機 test-models 目錄供檔，GLB 不進 repo。
// 產出: ~/workspace/j-genesis/ext-import/*.png + summary.json
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire('/home/hatch/workspace/j-genesis-app/package.json');
const { chromium } = require('playwright-core');

const OUT = '/home/hatch/workspace/j-genesis/ext-import';
const MODELS = '/home/hatch/workspace/j-genesis/test-models';
fs.mkdirSync(OUT, { recursive: true });
const PORT = 4217;
const PAGE_URL = `http://127.0.0.1:${PORT}/J-Genesis/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const summary = { arc07: {}, jarvis: {}, pageErrors: [] };

const srv = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
  cwd: '/home/hatch/workspace/j-genesis-app',
  stdio: 'ignore',
});

let browser;
try {
  await sleep(2500);
  browser = await chromium.launch({
    executablePath: '/home/hatch/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome',
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(180000);
  page.on('pageerror', (e) => summary.pageErrors.push(String(e).slice(0, 300)));
  await page.route('https://qa-models.local/**', async (route) => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
    const file = path.join(MODELS, name);
    if (fs.existsSync(file)) {
      await route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: fs.readFileSync(file) });
    } else {
      await route.fulfill({ status: 404, body: 'not found' });
    }
  });
  await page.goto(PAGE_URL, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__JGENESIS__?.ready === true, { timeout: 90000 });
  console.log('READY');

  const shot = async (name) => {
    const host = page.locator('#canvas-host');
    const box = (await host.count()) ? await host.boundingBox() : null;
    if (box) await page.screenshot({ path: `${OUT}/${name}`, clip: box, timeout: 120000 });
    else await page.screenshot({ path: `${OUT}/${name}`, timeout: 120000 });
    console.log('SHOT', name);
  };
  const cam = async (preset) => {
    await page.evaluate((p) => window.__JGENESIS__.setCameraPreset(p, false), preset);
    await sleep(800);
  };
  const collapsePanels = () =>
    page.evaluate(() => {
      window.__JGENESIS__.setPanelCollapsed('left', true);
      window.__JGENESIS__.setPanelCollapsed('right', true);
    });

  // ================= ARC-07 =================
  let t0 = Date.now();
  const arcRes = await page.evaluate(async () => {
    return await window.__JGENESIS__.importExternalModelFromUrl('https://qa-models.local/ARC-07.glb', 'ARC-07.glb');
  });
  summary.arc07.loadMs = Date.now() - t0;
  summary.arc07.importResult = arcRes;
  summary.arc07.info = await page.evaluate(() => {
    const i = window.__JGENESIS__.getExternalInfo();
    return i && {
      grade: i.grade, triangles: i.triangleCount, bones: i.boneCount, materials: i.materialCount,
      textures: i.textureCount, meshes: i.meshCount, height: i.heightMeters, size: i.sizeMeters,
      ibmDeviationMm: i.ibmMaxDeviationMm, poseCapable: i.poseCapable, loadTimeMs: i.loadTimeMs,
      reasons: i.gradeReasons,
    };
  });
  console.log('ARC07 INFO', JSON.stringify(summary.arc07.info));
  await sleep(1200);
  await collapsePanels();
  await cam('front');
  await shot('arc07-front.png');
  await cam('leftSide');
  await shot('arc07-side.png');
  await cam('back');
  await shot('arc07-back.png');

  await page.evaluate(() => window.__JGENESIS__.setWorkMode('pose'));
  await page.evaluate(() => window.__JGENESIS__.applyExternalPosePreset('natural-stand'));
  await sleep(700);
  await cam('front');
  await shot('arc07-pose-stand.png');
  await page.evaluate(() => window.__JGENESIS__.applyExternalPosePreset('wave-hand'));
  await sleep(700);
  await shot('arc07-pose-wave.png');
  await page.evaluate(() => window.__JGENESIS__.applyExternalPosePreset('sitting'));
  await sleep(700);
  await shot('arc07-pose-sitting.png');
  await page.evaluate(() => window.__JGENESIS__.applyExternalPosePreset('natural-stand'));
  await page.evaluate(() => {
    window.__JGENESIS__.applyExternalHandPreset('l', 'hand-fist');
    window.__JGENESIS__.applyExternalHandPreset('r', 'hand-fist');
  });
  await sleep(700);
  await cam('rightHand');
  await shot('arc07-pose-fist.png');
  await page.evaluate(() => window.__JGENESIS__.applyExternalPosePreset('natural-stand'));
  await page.evaluate(() => window.__JGENESIS__.setExternalBoneRotation('lowerarm_r', [68, 0, 0]));
  await sleep(700);
  await cam('frontRight45');
  await shot('arc07-pose-elbow.png');

  await page.evaluate(() => window.__JGENESIS__.setExternalViewMode('skeleton'));
  await sleep(700);
  await cam('front');
  await shot('arc07-skeleton.png');
  await page.evaluate(() => window.__JGENESIS__.setExternalViewMode('clay'));
  await sleep(700);
  await shot('arc07-clay.png');
  await page.evaluate(() => window.__JGENESIS__.setExternalViewMode('original'));
  await sleep(700);
  await shot('arc07-original-restored.png');

  await page.evaluate(() => window.__JGENESIS__.setBenchmarkMode(true));
  await sleep(3500);
  summary.arc07.fps = await page.evaluate(() => window.__JGENESIS__.getFps());
  await page.evaluate(() => window.__JGENESIS__.setBenchmarkMode(false));
  console.log('ARC07 FPS', summary.arc07.fps);

  // Persistence: pose -> wait for debounced save -> reload -> auto-restore
  await page.evaluate(() => window.__JGENESIS__.applyExternalPosePreset('wave-hand'));
  await sleep(2500);
  summary.arc07.charsBeforeReload = await page.evaluate(async () =>
    (await window.__JGENESIS__.listExternalCharacters()).map((c) => ({ name: c.characterName, grade: c.source?.grade }))
  );
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__JGENESIS__?.ready === true, { timeout: 90000 });
  await page.waitForFunction(() => window.__JGENESIS__.isExternalActive() === true, { timeout: 60000 }).catch(() => null);
  await sleep(1500);
  summary.arc07.activeAfterReload = await page.evaluate(() => window.__JGENESIS__.isExternalActive());
  summary.arc07.poseAfterReload = await page.evaluate(() => {
    const p = window.__JGENESIS__.getExternalPose();
    return p ? Object.keys(p.boneRotations ?? {}).length : -1;
  });
  await collapsePanels();
  await cam('front');
  await shot('arc07-after-reload.png');
  console.log('ARC07 RELOAD', summary.arc07.activeAfterReload, 'posed bones:', summary.arc07.poseAfterReload);
  await page.evaluate(() => window.__JGENESIS__.exitExternalMode());
  await sleep(800);
  summary.arc07.nativeAfterExit = await page.evaluate(() => !window.__JGENESIS__.isExternalActive());

  // ================= Jarvis V1.1 =================
  t0 = Date.now();
  const jRes = await page.evaluate(async () => {
    return await window.__JGENESIS__.importExternalModelFromUrl('https://qa-models.local/Jarvis-v1.1.glb', 'Jarvis-v1.1.glb');
  });
  summary.jarvis.loadMs = Date.now() - t0;
  summary.jarvis.importResult = jRes;
  summary.jarvis.info = await page.evaluate(() => {
    const i = window.__JGENESIS__.getExternalInfo();
    return i && {
      grade: i.grade, triangles: i.triangleCount, bones: i.boneCount, materials: i.materialCount,
      textures: i.textureCount, meshes: i.meshCount, height: i.heightMeters, size: i.sizeMeters,
      ibmDeviationMm: i.ibmMaxDeviationMm, poseCapable: i.poseCapable, loadTimeMs: i.loadTimeMs,
      reasons: i.gradeReasons,
    };
  });
  console.log('JARVIS INFO', JSON.stringify(summary.jarvis.info));
  await sleep(1500);
  await collapsePanels();
  await cam('front');
  await shot('jarvis-front.png');
  await cam('faceFront');
  await shot('jarvis-face.png');
  await page.evaluate(() => window.__JGENESIS__.setWorkMode('pose'));
  await page.evaluate(() => window.__JGENESIS__.setExternalBoneRotation('head', [0, 38, 0]));
  await sleep(700);
  await cam('faceFront');
  await shot('jarvis-head-turn.png');
  await page.evaluate(() => window.__JGENESIS__.applyExternalPosePreset('natural-stand'));
  await page.evaluate(() => {
    window.__JGENESIS__.applyExternalHandPreset('l', 'hand-fist');
    window.__JGENESIS__.applyExternalHandPreset('r', 'hand-fist');
  });
  await sleep(700);
  await cam('rightHand');
  await shot('jarvis-fist.png');
  await page.evaluate(() => window.__JGENESIS__.applyExternalPosePreset('wave-hand'));
  await sleep(700);
  await cam('front');
  await shot('jarvis-pose-wave.png');

  await page.evaluate(() => window.__JGENESIS__.setBenchmarkMode(true));
  await sleep(3500);
  summary.jarvis.fps = await page.evaluate(() => window.__JGENESIS__.getFps());
  await page.evaluate(() => window.__JGENESIS__.setBenchmarkMode(false));
  console.log('JARVIS FPS', summary.jarvis.fps);
  await page.evaluate(() => window.__JGENESIS__.exitExternalMode());
  await sleep(500);

  fs.writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary, null, 2));
  console.log('SUMMARY', JSON.stringify(summary, null, 2));
  console.log('DONE');
} finally {
  await browser?.close().catch(() => {});
  srv.kill();
}
