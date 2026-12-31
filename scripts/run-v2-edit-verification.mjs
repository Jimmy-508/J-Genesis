// 外部模型 V2.0 階段 A–F 雙模型實機驗收（ARC-07 + Jarvis V1.1）。
// 用法: npm run build 後執行 node scripts/run-v2-edit-verification.mjs
// 量測值全部來自頁面內 QA API 的骨長/包圍盒實測，不使用滑桿值。
// 產出: ~/workspace/j-genesis/v2-edit/*.png + summary.json
// 注意: VM 為 SwiftShader 軟體渲染，FPS/耗時僅相對參考，不代表真機。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire('/home/hatch/workspace/j-genesis-app/package.json');
const { chromium } = require('playwright-core');

const OUT = '/home/hatch/workspace/j-genesis/v2-edit';
const MODELS = '/home/hatch/workspace/j-genesis/test-models';
fs.mkdirSync(OUT, { recursive: true });
const PORT = 4217;
const PAGE_URL = `http://127.0.0.1:${PORT}/J-Genesis/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const summary = { models: {}, pageErrors: [], environment: 'SwiftShader software rendering; timing/FPS are relative only' };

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
  page.setDefaultTimeout(240000);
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
    await sleep(900);
  };
  const measure = () => page.evaluate(() => window.__JGENESIS__.getExternalMeasurements());
  const editState = () => page.evaluate(() => window.__JGENESIS__.getExternalEditState());
  const setProp = (key, f) => page.evaluate(([k, v]) => window.__JGENESIS__.setExternalProportion(k, v), [key, f]);
  const setSculpt = (key, v) => page.evaluate(([k, val]) => window.__JGENESIS__.setExternalLocalSculpt(k, val), [key, v]);
  const resetEdits = () => page.evaluate(() => window.__JGENESIS__.resetExternalEdits());
  const ratio = (a, b) => Math.round((a / b) * 1000) / 1000;
  const verdict = (r, target, tol) => (Math.abs(r - target) <= tol ? '通過' : '部分通過');

  async function runModel(tag, fileName) {
    const M = {};
    summary.models[tag] = M;
    const t0 = Date.now();
    M.importResult = await page.evaluate(
      async (fn) => await window.__JGENESIS__.importExternalModelFromUrl(`https://qa-models.local/${fn}`, fn),
      fileName
    );
    M.loadMs = Date.now() - t0;
    M.info = await page.evaluate(() => {
      const i = window.__JGENESIS__.getExternalInfo();
      return i && {
        grade: i.grade, triangles: i.triangleCount, bones: i.boneCount,
        capabilities: i.capabilities.map((c) => `${c.id}:${c.status}`),
      };
    });
    console.log(tag.toUpperCase(), 'INFO', JSON.stringify(M.info));
    await page.evaluate(() => {
      window.__JGENESIS__.setPanelCollapsed('left', true);
      window.__JGENESIS__.setPanelCollapsed('right', true);
    });
    await sleep(1000);

    const base = await measure();
    M.baseline = base;
    await cam('front');
    await shot(`${tag}-01-baseline.png`);

    // A: height +10%
    await setProp('height', 1.1);
    await sleep(500);
    const h = await measure();
    M.height110 = { measured: h.heightMeters, ratio: ratio(h.heightMeters, base.heightMeters), verdict: verdict(ratio(h.heightMeters, base.heightMeters), 1.1, 0.02) };
    await shot(`${tag}-02-height110.png`);
    await resetEdits();

    // A: shoulder width +15%
    await setProp('shoulderWidth', 1.15);
    await sleep(500);
    const s = await measure();
    M.shoulder115 = { measured: s.shoulderWidthMeters, ratio: ratio(s.shoulderWidthMeters, base.shoulderWidthMeters), verdict: verdict(ratio(s.shoulderWidthMeters, base.shoulderWidthMeters), 1.15, 0.02) };
    await shot(`${tag}-03-shoulder115.png`);
    await resetEdits();

    // A: arm length +10% (both sides) + pose still works under proportions
    await setProp('upperArmLength_l', 1.1);
    await setProp('upperArmLength_r', 1.1);
    await setProp('forearmLength_l', 1.1);
    await setProp('forearmLength_r', 1.1);
    await sleep(500);
    const a = await measure();
    M.arm110 = { measured: a.armLengthMeters, ratio: ratio(a.armLengthMeters, base.armLengthMeters), verdict: verdict(ratio(a.armLengthMeters, base.armLengthMeters), 1.1, 0.02) };
    await page.evaluate(() => window.__JGENESIS__.setWorkMode('pose'));
    const poseOk = await page.evaluate(() => window.__JGENESIS__.applyExternalPosePreset('wave-hand'));
    await sleep(700);
    M.poseUnderProportions = poseOk ? '通過' : '失敗';
    await shot(`${tag}-04-arm110-wave.png`);
    await page.evaluate(() => window.__JGENESIS__.applyExternalPosePreset('natural-stand'));
    await resetEdits();

    // A: leg length +10%
    await setProp('thighLength_l', 1.1);
    await setProp('thighLength_r', 1.1);
    await setProp('calfLength_l', 1.1);
    await setProp('calfLength_r', 1.1);
    await sleep(500);
    const l = await measure();
    M.leg110 = { measured: l.legLengthMeters, ratio: ratio(l.legLengthMeters, base.legLengthMeters), verdict: verdict(ratio(l.legLengthMeters, base.legLengthMeters), 1.1, 0.02) };
    await resetEdits();

    // B: local sculpt displacement (measured on vertices)
    M.sculptDisplacement = await page.evaluate(() => ({
      muscle50: window.__JGENESIS__.measureExternalSculpt('muscle', 50),
      fat40: window.__JGENESIS__.measureExternalSculpt('fat', 40),
      chest50: window.__JGENESIS__.measureExternalSculpt('chest', 50),
      thigh50: window.__JGENESIS__.measureExternalSculpt('thigh', 50),
    }));
    M.sculptDisplacement.verdict =
      M.sculptDisplacement.muscle50 > 0.004 && M.sculptDisplacement.fat40 > 0.004 ? '通過' : '部分通過';
    await setSculpt('muscle', 50);
    await sleep(600);
    await shot(`${tag}-05-muscle50.png`);
    await setSculpt('muscle', 0);
    await setSculpt('fat', 40);
    await sleep(600);
    await shot(`${tag}-06-fat40.png`);
    await resetEdits();

    // D: material override + restore
    await page.evaluate(() => window.__JGENESIS__.setExternalMaterialOverride('mat-0', { color: '#ff2020', roughness: 0.15 }));
    await sleep(600);
    await shot(`${tag}-07-material-red.png`);
    const matState = await editState();
    M.materialOverrideApplied = matState?.materials?.['mat-0']?.color === '#ff2020' ? '通過' : '失敗';
    await page.evaluate(() => window.__JGENESIS__.setExternalMaterialOverride('mat-0', null));
    await sleep(400);
    const matRestored = await editState();
    M.materialRestored = !matRestored?.materials?.['mat-0'] ? '通過' : '失敗';

    // C: regions analysis
    M.regions = await page.evaluate(() => {
      const r = window.__JGENESIS__.getExternalRegions();
      return r ? { count: r.length, totalVertices: r.reduce((a, x) => a + x.vertexCount, 0) } : null;
    });
    M.regions.verdict = M.regions && M.regions.count >= 15 ? '通過' : '部分通過';

    // F: persistence across reload
    await setProp('height', 1.05);
    await setSculpt('muscle', 20);
    await sleep(1600); // debounced persist (700ms) + writeExternalSession
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__JGENESIS__?.ready === true && window.__JGENESIS__?.isExternalActive() === true, { timeout: 120000 });
    await sleep(1200);
    const restoredEdit = await editState();
    const restoredMeasure = await measure();
    M.persistence = {
      heightFactor: restoredEdit?.proportions?.values?.height ?? null,
      muscle: restoredEdit?.localSculpt?.muscle ?? null,
      heightRatioAfterReload: restoredMeasure ? ratio(restoredMeasure.heightMeters, base.heightMeters) : null,
      verdict:
        restoredEdit?.proportions?.values?.height === 1.05 && restoredEdit?.localSculpt?.muscle === 20
          ? '通過'
          : '失敗',
    };
    await shot(`${tag}-08-restored-after-reload.png`);

    // F: .jcharacter round-trip
    const b64 = await page.evaluate(async () => await window.__JGENESIS__.exportExternalJCharacterBase64());
    if (b64) {
      fs.writeFileSync(`${OUT}/${tag}.jcharacter`, Buffer.from(b64, 'base64'));
      M.jcharacterBytes = Buffer.from(b64, 'base64').length;
      await resetEdits();
      const reimport = await page.evaluate(async (data) => await window.__JGENESIS__.importExternalJCharacterBase64(data), b64);
      await sleep(1000);
      const reEdit = await editState();
      M.jcharacterRoundTrip = {
        importResult: reimport,
        heightFactor: reEdit?.proportions?.values?.height ?? null,
        muscle: reEdit?.localSculpt?.muscle ?? null,
        verdict:
          reimport?.ok && reEdit?.proportions?.values?.height === 1.05 && reEdit?.localSculpt?.muscle === 20
            ? '通過'
            : '失敗',
      };
      await shot(`${tag}-09-jcharacter-reimported.png`);
    } else {
      M.jcharacterRoundTrip = { verdict: '失敗', note: 'export returned null' };
    }

    // Reset returns to original measurements
    await resetEdits();
    await sleep(500);
    const afterReset = await measure();
    M.resetRestoresBaseline = {
      heightRatio: ratio(afterReset.heightMeters, base.heightMeters),
      verdict: Math.abs(afterReset.heightMeters - base.heightMeters) < 0.002 ? '通過' : '部分通過',
    };
    await page.evaluate(() => window.__JGENESIS__.exitExternalMode());
    await sleep(800);
    return M;
  }

  await runModel('arc07', 'ARC-07.glb');
  await runModel('jarvis', 'Jarvis-v1.1.glb');

  // Native regression: back on the built-in character
  summary.nativeAfterExit = await page.evaluate(() => ({
    externalActive: window.__JGENESIS__.isExternalActive(),
  }));
  await cam('front');
  await shot('native-after-exit.png');

  fs.writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary, null, 2));
  console.log('SUMMARY', JSON.stringify(summary, null, 2));
} catch (err) {
  summary.fatal = String(err && err.stack ? err.stack : err);
  fs.writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary, null, 2));
  console.error('FATAL', summary.fatal);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  srv.kill();
}
