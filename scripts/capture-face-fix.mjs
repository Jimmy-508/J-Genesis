// 眉毛/鬍子/體毛視覺重修驗收圖：REN r5 配方，臉部近拍（正面 + 拖曳 45°）、
// 眉形滑桿 0/100 對照、鬍子殼體各型、軀幹體毛（76/31/45/82）。
// 用法: npm run build 後執行 node scripts/capture-face-fix.mjs
// 產出: ~/workspace/j-genesis/face-fix/*.png
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire('/home/hatch/workspace/j-genesis-app/package.json');
const { chromium } = require('playwright-core');

const OUT = '/home/hatch/workspace/j-genesis/face-fix';
fs.mkdirSync(OUT, { recursive: true });
const r5raw = fs.readFileSync('/home/hatch/workspace/j-genesis/ren-recipe/r5/REN-recipe-r5.json', 'utf8');
const PORT = 4219;
const URL = `http://127.0.0.1:${PORT}/J-Genesis/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(URL, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__JGENESIS__?.ready === true, { timeout: 90000 });
  console.log('READY');

  await page.evaluate(async (raw) => {
    const api = window.__JGENESIS__;
    await api.importJModelText(raw);
    api.setPanelCollapsed?.('left', true);
    api.setPanelCollapsed?.('right', true);
  }, r5raw);
  await sleep(1800);

  const host = page.locator('#canvas-host');
  const box = await host.boundingBox();
  const shot = async (file) => {
    await sleep(700);
    await page.screenshot({ path: `${OUT}/${file}`, clip: box, timeout: 90000 });
    console.log('SHOT', file);
  };
  const setApp = async (patch) => {
    await page.evaluate((p) => window.__JGENESIS__.setAppearance(p), patch);
    await sleep(500);
  };
  const faceFront = async () => {
    await page.evaluate(() => window.__JGENESIS__.setCameraPreset('faceFront', false));
    await sleep(800);
  };
  const orbit45 = async () => {
    // Drag horizontally on the canvas to turn ~45°.
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx - box.width * 0.1, cy, { steps: 12 });
    await page.mouse.up();
    await sleep(700);
  };

  // --- Brows: natural & sword, front + 45 -------------------------------
  await setApp({
    facialHairStyleId: 'none', eyebrowStyleId: 'natural',
    browArch: 56, browTailRise: 52, browStraighten: 30, browLength: 50, eyebrowDensity: 88,
  });
  await faceFront();
  await shot('brow-natural-front.png');
  await orbit45();
  await shot('brow-natural-45.png');

  await setApp({
    eyebrowStyleId: 'sword', browArch: 46, browTailRise: 88, browStraighten: 78, browLength: 62,
  });
  await faceFront();
  await shot('brow-sword-front.png');
  await orbit45();
  await shot('brow-sword-45.png');

  // --- Shape slider extremes (front) ------------------------------------
  const extremes = [
    ['shape-arch-0.png', { browArch: 0, browTailRise: 52, browStraighten: 30, browLength: 50 }],
    ['shape-arch-100.png', { browArch: 100, browTailRise: 52, browStraighten: 30, browLength: 50 }],
    ['shape-tail-0.png', { browArch: 56, browTailRise: 0, browStraighten: 30, browLength: 50 }],
    ['shape-tail-100.png', { browArch: 56, browTailRise: 100, browStraighten: 30, browLength: 50 }],
    ['shape-straight-0.png', { browArch: 56, browTailRise: 52, browStraighten: 0, browLength: 50 }],
    ['shape-straight-100.png', { browArch: 56, browTailRise: 52, browStraighten: 100, browLength: 50 }],
    ['shape-length-0.png', { browArch: 56, browTailRise: 52, browStraighten: 30, browLength: 0 }],
    ['shape-length-100.png', { browArch: 56, browTailRise: 52, browStraighten: 30, browLength: 100 }],
  ];
  for (const [file, patch] of extremes) {
    await setApp({ eyebrowStyleId: 'natural', ...patch });
    await faceFront();
    await shot(file);
  }

  // --- Beard shell: full on, front + 45; other styles front -------------
  await setApp({
    browArch: 56, browTailRise: 52, browStraighten: 30, browLength: 50,
    facialHairStyleId: 'fullBeard', facialHairDensity: 100, facialHairLength: 65,
  });
  await faceFront();
  await shot('beard-full-front.png');
  await orbit45();
  await shot('beard-full-45.png');

  await setApp({ facialHairStyleId: 'goatee', facialHairDensity: 95, facialHairLength: 55 });
  await faceFront();
  await shot('beard-goatee-front.png');

  await setApp({ facialHairStyleId: 'mustache', facialHairDensity: 95, facialHairLength: 50 });
  await faceFront();
  await shot('beard-mustache-front.png');

  await setApp({ facialHairStyleId: 'stubble', facialHairDensity: 90, facialHairLength: 40 });
  await faceFront();
  await shot('beard-stubble-front.png');

  // --- Body hair single arcs: torso + full body --------------------------
  await setApp({
    facialHairStyleId: 'none',
    garmentMode: 'none',
    bodyHair: { chest: 76, abdomen: 31, arms: 45, legs: 82 },
  });
  await page.evaluate(() => window.__JGENESIS__.setCameraPreset('upperBody', false));
  await shot('bodyhair-torso.png');
  await page.evaluate(() => window.__JGENESIS__.setCameraPreset('front', false));
  await shot('bodyhair-fullbody.png');

  if (errors.length) console.log('PAGE_ERRORS', errors.slice(0, 5));
  console.log('DONE');
} finally {
  await browser?.close().catch(() => {});
  srv.kill();
}
