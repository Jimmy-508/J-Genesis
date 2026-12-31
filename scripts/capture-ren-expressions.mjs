// REN P5 驗收圖：以 REN r5 配方渲染 10 種表情的臉部特寫。
// 用法: npm run build 後執行 node scripts/capture-ren-expressions.mjs
// 產出: ~/workspace/j-genesis/expressions/ren-10/*.png（十格總圖由 PIL 後製）
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire('/home/hatch/workspace/j-genesis-app/package.json');
const { chromium } = require('playwright-core');

const OUT = '/home/hatch/workspace/j-genesis/expressions/ren-10';
fs.mkdirSync(OUT, { recursive: true });
const r5raw = fs.readFileSync('/home/hatch/workspace/j-genesis/ren-recipe/r5/REN-recipe-r5.json', 'utf8');
const PORT = 4211;
const URL = `http://127.0.0.1:${PORT}/J-Genesis/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SHOTS = [
  { file: '01-neutral.png', label: '中性', state: { presets: {}, weights: {}, symmetryLocked: true } },
  { file: '02-smile.png', label: '微笑', state: { presets: { happy: 55 }, weights: {}, symmetryLocked: true } },
  { file: '03-laugh.png', label: '大笑', state: { presets: { happy: 100 }, weights: { 'mouth-open': 0.35 }, symmetryLocked: true } },
  { file: '04-angry.png', label: '憤怒', state: { presets: { angry: 90 }, weights: {}, symmetryLocked: true } },
  { file: '05-sad.png', label: '悲傷', state: { presets: { sad: 85 }, weights: {}, symmetryLocked: true } },
  { file: '06-surprised.png', label: '驚訝', state: { presets: { surprised: 90 }, weights: {}, symmetryLocked: true } },
  { file: '07-confused.png', label: '疑惑', state: { presets: { confused: 85 }, weights: {}, symmetryLocked: false } },
  { file: '08-focused.png', label: '戰鬥專注', state: { presets: { focused: 85, grit: 35 }, weights: {}, symmetryLocked: true } },
  { file: '09-grit.png', label: '咬牙用力', state: { presets: { grit: 95 }, weights: {}, symmetryLocked: true } },
  { file: '10-eyes-closed.png', label: '閉眼', state: { presets: {}, weights: { 'eye-left-closure': 1, 'eye-right-closure': 1 }, symmetryLocked: true } },
];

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

  const applied = await page.evaluate(async (raw) => {
    const api = window.__JGENESIS__;
    const r = await api.importJModelText(raw);
    api.setPanelCollapsed?.('left', true);
    api.setPanelCollapsed?.('right', true);
    return r;
  }, r5raw);
  console.log('IMPORT_R5', JSON.stringify(applied));
  await sleep(1800);
  await page.evaluate(() => window.__JGENESIS__.setCameraPreset('faceFront', false));
  await sleep(900);

  for (const shotDef of SHOTS) {
    const resolved = await page.evaluate((state) => {
      const api = window.__JGENESIS__;
      api.setExpressionState(state, false);
      return api.getExpressionState();
    }, shotDef.state);
    await sleep(800);
    const host = page.locator('#canvas-host');
    const box = (await host.count()) ? await host.boundingBox() : null;
    if (box) await page.screenshot({ path: `${OUT}/${shotDef.file}`, clip: box, timeout: 90000 });
    else await page.screenshot({ path: `${OUT}/${shotDef.file}`, timeout: 90000 });
    console.log('SHOT', shotDef.file, shotDef.label, 'AU=', Object.keys(resolved.resolvedAu).length);
  }
  if (errors.length) console.log('PAGE_ERRORS', errors.slice(0, 5));
  console.log('DONE');
} finally {
  await browser?.close().catch(() => {});
  srv.kill();
}
