import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const OUT_DIR = path.resolve('evidence/phase3');
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 4186;
const URL = `http://127.0.0.1:${PORT}/J-Genesis/`;

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function stitchImages(browser, tiles, cols, tileW, tileH, outPath, title = '') {
  const rows = Math.ceil(tiles.length / cols);
  const headerH = title ? 44 : 0;
  const totalW = cols * tileW;
  const totalH = headerH + rows * tileH;
  const page = await browser.newPage({ viewport: { width: totalW, height: totalH } });
  const html = `<!doctype html><html><body style="margin:0;background:#11141b;color:#eef2f7;font-family:system-ui,'Microsoft JhengHei',sans-serif;">
    ${title ? `<div style="height:${headerH}px;display:flex;align-items:center;padding:0 16px;font-size:18px;font-weight:700;background:#181d27;border-bottom:1px solid #2b3445;">${title}</div>` : ''}
    <div style="display:grid;grid-template-columns:repeat(${cols},${tileW}px);grid-auto-rows:${tileH}px;">
      ${tiles
        .map(
          (t) => `<div style="position:relative;width:${tileW}px;height:${tileH}px;overflow:hidden;border:1px solid #242c3b;box-sizing:border-box;background:#1b1f28;">
            <img src="data:image/png;base64,${t.buf.toString('base64')}" style="width:100%;height:100%;object-fit:contain;display:block;" />
            <div style="position:absolute;left:8px;bottom:8px;padding:4px 9px;border-radius:5px;background:rgba(12,15,22,0.82);border:1px solid rgba(255,255,255,0.16);font-size:13px;font-weight:600;color:#f3f6fb;">${t.label}</div>
          </div>`
        )
        .join('')}
    </div>
  </body></html>`;
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: outPath });
  await page.close();
}

async function captureCanvas(page) {
  await sleep(160);
  const el = page.locator('#canvas-host');
  return el.screenshot();
}

async function main() {
  const srv = spawn('npx.cmd', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    stdio: 'ignore',
    shell: true,
  });
  await sleep(2000);

  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
  });

  const results = {
    version: 'v0.3.3',
    timestamp: new Date().toISOString(),
    environmentNote: 'Chrome Headless WebGL2 (SwiftShader software rendering / viewport emulation — not physical mobile hardware)',
    checks: {},
    measurements: {},
    fps: {},
    screenshots: [],
    consoleErrors: [],
    passed: false,
  };

  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', (e) => results.consoleErrors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') results.consoleErrors.push(`console.error: ${m.text()}`);
    });

    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__JGENESIS__?.ready === true, { timeout: 30000 });

    const buildInfo = await page.evaluate(() => ({
      build: window.__JGENESIS__.getBuildInfo(),
      paramCount: window.__JGENESIS__.getActiveSculptParamCount(),
      bindings: window.__JGENESIS__.getBindings(),
    }));
    results.checks.buildInfo = buildInfo;

    // Hide side panels for clean viewport screenshots (re-open for UI screenshots)
    const setCleanViewport = async (clean) => {
      await page.evaluate((c) => {
        window.__JGENESIS__.setPanelCollapsed('left', c);
        window.__JGENESIS__.setPanelCollapsed('right', c);
      }, clean);
      await sleep(180);
    };

    // ==================== 01. Adult Male Prototype (174 cm) ====================
    await setCleanViewport(false);
    await page.evaluate(() => {
      window.__JGENESIS__.resetAll();
      window.__JGENESIS__.setCameraPreset('front', false);
    });
    await sleep(220);
    const maleMeas = await page.evaluate(() => ({
      meas: window.__JGENESIS__.getMeasurements(),
      soleL: window.__JGENESIS__.getFootSoleMinY('l'),
      soleR: window.__JGENESIS__.getFootSoleMinY('r'),
    }));
    results.measurements.adultMale = maleMeas;
    await page.screenshot({ path: path.join(OUT_DIR, '01-adult-male-prototype.png') });
    results.screenshots.push('01-adult-male-prototype.png');

    // ==================== 02. Adult Female Prototype (163 cm) ====================
    await page.evaluate(async () => {
      await window.__JGENESIS__.switchTemplate('jg-adult-female');
      window.__JGENESIS__.setCameraPreset('front', false);
    });
    await sleep(260);
    const femaleMeas = await page.evaluate(() => ({
      bindings: window.__JGENESIS__.getBindings(),
      meas: window.__JGENESIS__.getMeasurements(),
      soleL: window.__JGENESIS__.getFootSoleMinY('l'),
      soleR: window.__JGENESIS__.getFootSoleMinY('r'),
    }));
    results.measurements.adultFemale = femaleMeas;
    await page.screenshot({ path: path.join(OUT_DIR, '02-adult-female-prototype.png') });
    results.screenshots.push('02-adult-female-prototype.png');

    // ==================== 03. Neutral Prototype (166.6 cm) ====================
    await page.evaluate(async () => {
      await window.__JGENESIS__.switchTemplate('jg-adult-demo');
      window.__JGENESIS__.setCameraPreset('front', false);
    });
    await sleep(260);
    const neutralMeas = await page.evaluate(() => ({
      bindings: window.__JGENESIS__.getBindings(),
      meas: window.__JGENESIS__.getMeasurements(),
    }));
    results.measurements.neutralDemo = neutralMeas;
    await page.screenshot({ path: path.join(OUT_DIR, '03-neutral-prototype.png') });
    results.screenshots.push('03-neutral-prototype.png');

    // Switch back to default Adult Male for showcase & verification
    await page.evaluate(async () => {
      await window.__JGENESIS__.switchTemplate('jg-adult-male');
      window.__JGENESIS__.resetAll();
    });
    await setCleanViewport(true);

    // ==================== 04. 10 Body Presets Showcase ====================
    const presetDefs = [
      ['standard', '01. 標準型'],
      ['slim', '02. 纖瘦型'],
      ['lean', '03. 精實型'],
      ['athletic', '04. 運動型'],
      ['gymnast', '05. 體操選手型'],
      ['swimmer', '06. 游泳選手型'],
      ['bodybuilder', '07. 健美型'],
      ['powerlifter', '08. 重量級力量型'],
      ['stocky', '09. 壯碩型'],
      ['curvyRound', '10. 圓潤型'],
    ];
    const presetTiles = [];
    results.measurements.presets = {};
    for (const [id, label] of presetDefs) {
      await page.evaluate((pid) => {
        window.__JGENESIS__.resetAll();
        window.__JGENESIS__.applyBodyPreset(pid);
        window.__JGENESIS__.setCameraPreset('front', false);
      }, id);
      const pm = await page.evaluate(() => ({
        meas: window.__JGENESIS__.getMeasurements(),
        soleL: window.__JGENESIS__.getFootSoleMinY('l'),
      }));
      results.measurements.presets[id] = pm;
      const buf = await captureCanvas(page);
      presetTiles.push({
        label: `${label}｜胸${pm.meas.chestCircumferenceMm.toFixed(0)} 腰${pm.meas.waistCircumferenceMm.toFixed(0)} 臀${pm.meas.hipCircumferenceMm.toFixed(0)}mm`,
        buf,
      });
    }
    await stitchImages(browser, presetTiles, 5, 360, 420, path.join(OUT_DIR, '04-ten-body-presets.png'), 'J-Genesis v0.3.3 — 10 組參數化體型預設實測展示（封閉截面實算）');
    results.screenshots.push('04-ten-body-presets.png');

    // ==================== 05. Muscle Min / Mid / Max ====================
    const muscleTiles = [];
    for (const [val, lbl] of [[5, '低肌肉量 (5%)'], [50, '中立肌肉量 (50%)'], [100, '高肌肉量 (100%)']]) {
      await page.evaluate((v) => {
        window.__JGENESIS__.resetAll();
        window.__JGENESIS__.setAppearance({ garmentMode: 'fittedTank' });
        window.__JGENESIS__.setSculptParam('muscleMass', v);
        window.__JGENESIS__.setSculptParam('muscleFullness', v);
        window.__JGENESIS__.setSculptParam('muscleDefinition', v);
        window.__JGENESIS__.setCameraPreset('front', false);
      }, val);
      const m = await page.evaluate(() => window.__JGENESIS__.getMeasurements());
      muscleTiles.push({ label: `${lbl}｜胸圍 ${m.chestCircumferenceMm.toFixed(0)}mm`, buf: await captureCanvas(page) });
    }
    await stitchImages(browser, muscleTiles, 3, 460, 520, path.join(OUT_DIR, '05-muscle-min-mid-max.png'), '肌肉量低／中／高對照（貼身背心短褲模式）');
    results.screenshots.push('05-muscle-min-mid-max.png');

    // ==================== 06. Body Fat Min / Mid / Max ====================
    const fatTiles = [];
    for (const [val, lbl] of [[5, '低體脂外觀 (5%)'], [50, '中立體脂外觀 (50%)'], [100, '高體脂外觀 (100%)']]) {
      await page.evaluate((v) => {
        window.__JGENESIS__.resetAll();
        window.__JGENESIS__.setSculptParam('bodyFat', v);
        window.__JGENESIS__.setSculptParam('subcutaneousFat', v);
        window.__JGENESIS__.setSculptParam('bellyProtrusion', Math.max(40, v));
        window.__JGENESIS__.setCameraPreset('front', false);
      }, val);
      const m = await page.evaluate(() => window.__JGENESIS__.getMeasurements());
      fatTiles.push({ label: `${lbl}｜腰圍 ${m.waistCircumferenceMm.toFixed(0)}mm`, buf: await captureCanvas(page) });
    }
    await stitchImages(browser, fatTiles, 3, 460, 520, path.join(OUT_DIR, '06-bodyfat-min-mid-max.png'), '體脂外觀低／中／高對照（獨立於肌肉量）');
    results.screenshots.push('06-bodyfat-min-mid-max.png');

    // ==================== 07. Varied Height & Head-Body Ratio ====================
    const heightTiles = [];
    for (const [h, hbr, lbl] of [[156, 20, '156 cm / 低頭身比'], [174, 50, '174 cm / 標準比例'], [196, 85, '196 cm / 高頭身比']]) {
      await page.evaluate(({ h, hbr }) => {
        window.__JGENESIS__.resetAll();
        window.__JGENESIS__.setSculptParam('heightCm', h);
        window.__JGENESIS__.setSculptParam('headBodyRatio', hbr);
        window.__JGENESIS__.setCameraPreset('front', false);
      }, { h, hbr });
      const m = await page.evaluate(() => window.__JGENESIS__.getMeasurements());
      heightTiles.push({ label: `${lbl}｜實測 ${(m.heightMm / 10).toFixed(1)}cm (${m.headBodyRatio}頭身)`, buf: await captureCanvas(page) });
    }
    await stitchImages(browser, heightTiles, 3, 460, 520, path.join(OUT_DIR, '07-height-and-head-ratio.png'), '不同身高（直接公分輸入）與頭身比例對照');
    results.screenshots.push('07-height-and-head-ratio.png');

    // ==================== 08. Varied Face Shapes & Features ====================
    const faceTiles = [];
    const faceConfigs = [
      { label: '原型預設五官', p: {} },
      { label: '寬顎高顴深眼窩', p: { jawWidth: 88, cheekboneWidth: 82, eyeSocketDepth: 85, noseBridgeHeight: 82, chinWidth: 80, lipThickness: 35 } },
      { label: '柔和大眼窄下巴', p: { jawWidth: 22, chinWidth: 25, chinLength: 38, eyeSize: 85, eyeHeight: 80, lipThickness: 78, noseSize: 32, cheekFullness: 72 } },
    ];
    for (const fc of faceConfigs) {
      await page.evaluate((params) => {
        window.__JGENESIS__.resetAll();
        for (const [k, v] of Object.entries(params)) window.__JGENESIS__.setSculptParam(k, v);
        window.__JGENESIS__.setCameraPreset('faceFront', false);
      }, fc.p);
      faceTiles.push({ label: fc.label, buf: await captureCanvas(page) });
    }
    await stitchImages(browser, faceTiles, 3, 460, 480, path.join(OUT_DIR, '08-varied-faces.png'), '靜態五官塑形變化（與未來動態表情完全分離）');
    results.screenshots.push('08-varied-faces.png');

    // ==================== 09. Multiple Skin Tones & Basic Appearance ====================
    const skinTiles = [];
    const baseCloth = await page.evaluate(() => window.__JGENESIS__.getClothingHexColors());
    const skinConfigs = [
      { label: '白皙瓷肌＋深棕髮＋藍灰虹膜', app: { skinPresetId: 'porcelain', skinHex: '#f2d8c8', hairColor: '#3b2820', eyebrowColor: '#34231c', irisColor: '#3b6a94' } },
      { label: '健康小麥＋自然黑髮＋琥珀虹膜', app: { skinPresetId: 'wheat', skinHex: '#c89b79', hairColor: '#171920', eyebrowColor: '#1d1917', irisColor: '#6b4726' } },
      { label: '深邃棕黑＋酒紅深髮＋翠綠虹膜', app: { skinPresetId: 'espresso', skinHex: '#5f3d2b', hairColor: '#421d1d', eyebrowColor: '#1e1614', irisColor: '#2d6b4f' } },
    ];
    let clothingRemainedDecoupled = true;
    for (const sc of skinConfigs) {
      await page.evaluate((app) => {
        window.__JGENESIS__.resetAll();
        window.__JGENESIS__.setAppearance(app);
        window.__JGENESIS__.setCameraPreset('front', false);
      }, sc.app);
      const curCloth = await page.evaluate(() => window.__JGENESIS__.getClothingHexColors());
      if (curCloth.tshirt !== baseCloth.tshirt || curCloth.shorts !== baseCloth.shorts) clothingRemainedDecoupled = false;
      skinTiles.push({ label: sc.label, buf: await captureCanvas(page) });
    }
    results.checks.skinClothingDecoupled = clothingRemainedDecoupled;
    await stitchImages(browser, skinTiles, 3, 460, 520, path.join(OUT_DIR, '09-skin-tones-appearance.png'), '多種膚色、髮色與虹膜外觀對照（服裝顏色獨立不受污染）');
    results.screenshots.push('09-skin-tones-appearance.png');

    // ==================== 10. Same .jmodel Character Across Different Poses ====================
    await page.evaluate(async () => {
      window.__JGENESIS__.resetAll();
      window.__JGENESIS__.applyBodyPreset('athletic');
      window.__JGENESIS__.setSculptParam('heightCm', 180);
      window.__JGENESIS__.setSculptParam('jawWidth', 76);
      window.__JGENESIS__.setAppearance({ skinPresetId: 'tan', skinHex: '#a97a58', hairColor: '#2b1c15', irisColor: '#4d321c' });
      await window.__JGENESIS__.saveCharacter('原創格鬥家測試角色', true);
    });
    const savedChars = await page.evaluate(() => window.__JGENESIS__.listCharacters());
    const exportedJModel = await page.evaluate(() => window.__JGENESIS__.exportJModelText('原創格鬥家測試角色'));
    const sameCharTiles = [];
    for (const [poseId, lbl] of [['natural-stand', '自然站立'], ['combat-ready', '格鬥準備'], ['right-straight', '右直拳']]) {
      const ok = await page.evaluate((pid) => {
        const applied = window.__JGENESIS__.applyBuiltinPose(pid);
        window.__JGENESIS__.setCameraPreset('front', false);
        return applied;
      }, poseId);
      if (!ok) throw new Error(`Unknown poseId: ${poseId}`);
      sameCharTiles.push({ label: `同一 .jmodel 角色｜${lbl}`, buf: await captureCanvas(page) });
    }
    await stitchImages(browser, sameCharTiles, 3, 460, 520, path.join(OUT_DIR, '10-same-char-diff-poses.png'), '一次建模、永久保存：同一角色套用不同姿勢（外觀不變）');
    results.screenshots.push('10-same-char-diff-poses.png');

    // Verify .jmodel import preserves current pose cleanly!
    const poseBeforeJModel = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().pose.boneRotations);
    const impRes = await page.evaluate((raw) => window.__JGENESIS__.importJModelText(raw), exportedJModel);
    const poseAfterJModel = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().pose.boneRotations);
    results.checks.jmodelRoundTrip = {
      savedCount: savedChars.length,
      importOk: impRes.ok,
      posePreservedOnCharacterApply: JSON.stringify(poseBeforeJModel) === JSON.stringify(poseAfterJModel),
    };

    // ==================== 11. Different Body Types With Same Pose ====================
    const diffBodyTiles = [];
    await page.evaluate(() => {
      window.__JGENESIS__.resetAll();
      window.__JGENESIS__.applyBodyPreset('slim');
      if (!window.__JGENESIS__.applyBuiltinPose('combat-ready')) throw new Error('combat-ready failed');
      window.__JGENESIS__.setCameraPreset('front', false);
    });
    diffBodyTiles.push({ label: '男性纖瘦型｜格鬥準備', buf: await captureCanvas(page) });

    await page.evaluate(() => {
      window.__JGENESIS__.resetAll();
      window.__JGENESIS__.applyBodyPreset('bodybuilder');
      if (!window.__JGENESIS__.applyBuiltinPose('combat-ready')) throw new Error('combat-ready failed');
      window.__JGENESIS__.setCameraPreset('front', false);
    });
    diffBodyTiles.push({ label: '男性健美型｜格鬥準備', buf: await captureCanvas(page) });

    await page.evaluate(async () => {
      await window.__JGENESIS__.switchTemplate('jg-adult-female');
      if (!window.__JGENESIS__.applyBuiltinPose('combat-ready')) throw new Error('combat-ready failed');
      window.__JGENESIS__.setCameraPreset('front', false);
    });
    diffBodyTiles.push({ label: '成年女性 163cm｜格鬥準備', buf: await captureCanvas(page) });
    await stitchImages(browser, diffBodyTiles, 3, 460, 520, path.join(OUT_DIR, '11-diff-bodies-same-pose.png'), '不同體型與原型套用相同姿勢（各自保留原始身體比例）');
    results.screenshots.push('11-diff-bodies-same-pose.png');

    // Back to default male for 12-16
    await page.evaluate(async () => {
      await window.__JGENESIS__.switchTemplate('jg-adult-male');
      window.__JGENESIS__.resetAll();
    });

    // ==================== 12. Varied Hand Size Fist Close-Up (0.00 mm palm penetration!) ====================
    const handTiles = [];
    results.checks.variedHandFist = {};
    for (const [label, hs, pt, fl, ft] of [
      ['小手掌窄指 (15%) 100%握拳', 15, 15, 20, 20],
      ['大手掌厚指 (92%) 100%握拳', 92, 95, 88, 92],
    ]) {
      await page.evaluate(({ hs, pt, fl, ft }) => {
        window.__JGENESIS__.resetAll();
        window.__JGENESIS__.setSculptParam('handSize', hs);
        window.__JGENESIS__.setSculptParam('palmThickness', pt);
        window.__JGENESIS__.setSculptParam('fingerLength', fl);
        window.__JGENESIS__.setSculptParam('fingerThickness', ft);
        window.__JGENESIS__.setHandGrip('r', 100);
        window.__JGENESIS__.setHandGrip('l', 100);
        window.__JGENESIS__.setCameraPreset('rightHand', false);
      }, { hs, pt, fl, ft });
      const hm = await page.evaluate(() => ({
        l: window.__JGENESIS__.getHandCollisionMetrics('l'),
        r: window.__JGENESIS__.getHandCollisionMetrics('r'),
      }));
      results.checks.variedHandFist[label] = hm;
      handTiles.push({
        label: `${label}｜掌面穿模 ${hm.r.maxPalmPenetrationMm.toFixed(2)}mm`,
        buf: await captureCanvas(page),
      });
    }
    await stitchImages(browser, handTiles, 2, 560, 480, path.join(OUT_DIR, '12-varied-hand-fist-closeup.png'), '手掌大小與厚度變動後握拳碰撞特寫（0.00 mm 掌面穿模）');
    results.screenshots.push('12-varied-hand-fist-closeup.png');

    // ==================== 13, 14, 15. Corrected Arms Crossed, Hands on Hips, Combat Stance ====================
    for (const [file, poseId] of [
      ['13-corrected-arms-crossed.png', 'arms-crossed'],
      ['14-corrected-hands-on-hips.png', 'hands-on-hips'],
      ['15-corrected-combat-stance.png', 'combat-ready'],
    ]) {
      await page.evaluate((pid) => {
        window.__JGENESIS__.resetAll();
        if (!window.__JGENESIS__.applyBuiltinPose(pid)) throw new Error(`pose failed: ${pid}`);
        window.__JGENESIS__.setCameraPreset('front', false);
      }, poseId);
      await sleep(200);
      await page.screenshot({ path: path.join(OUT_DIR, file) });
      results.screenshots.push(file);
    }

    // ==================== 16. Full Parameter Data Table UI ====================
    await setCleanViewport(false);
    await page.evaluate(() => {
      window.__JGENESIS__.resetAll();
      window.__JGENESIS__.applyBodyPreset('athletic');
      window.__JGENESIS__.setSculptLock('heightCm', true);
      window.__JGENESIS__.setSculptLock('muscleMass', true);
      window.__JGENESIS__.setHumanSubTab('table');
      window.__JGENESIS__.setCameraPreset('front', false);
    });
    await sleep(240);
    // Verify seeded randomizer honors locks in live app
    const lockTest = await page.evaluate(() => {
      window.__JGENESIS__.setSculptParam('heightCm', 180);
      window.__JGENESIS__.setSculptLock('heightCm', true);
      const before = window.__JGENESIS__.getSculptValue('heightCm');
      window.__JGENESIS__.applyRandomize('all', 202603);
      const after = window.__JGENESIS__.getSculptValue('heightCm');
      return { before, after, lockPreserved: before === after };
    });
    results.checks.lockProtectedRandomizer = lockTest;
    await page.evaluate(() => {
      window.__JGENESIS__.resetAll();
      window.__JGENESIS__.applyBodyPreset('athletic');
      window.__JGENESIS__.setSculptLock('heightCm', true);
      window.__JGENESIS__.setHumanSubTab('table');
    });
    await sleep(180);
    await page.screenshot({ path: path.join(OUT_DIR, '16-full-param-data-table.png') });
    results.screenshots.push('16-full-param-data-table.png');

    // ==================== Desktop FPS Benchmark (1440x900) ====================
    await page.evaluate(() => {
      window.__JGENESIS__.setHumanSubTab('sculpt');
      window.__JGENESIS__.setBenchmarkMode(true);
    });
    await sleep(1600);
    const deskFps = await page.evaluate(() => {
      const f = window.__JGENESIS__.getFps();
      window.__JGENESIS__.setBenchmarkMode(false);
      return f;
    });
    results.fps.desktop1440x900 = deskFps;

    // ==================== 17. Mobile Portrait & Landscape (iPhone 16 Pro Max 440x956 & 956x440) ====================
    const mobileTiles = [];
    await page.setViewportSize({ width: 440, height: 956 });
    await page.evaluate(() => {
      window.__JGENESIS__.setMobileSnap('mid');
      window.__JGENESIS__.setCameraPreset('front', false);
    });
    await sleep(320);
    const mobOverflowP = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    mobileTiles.push({ label: 'iPhone 16 Pro Max 直式 (440×956 Chrome模擬)', buf: await page.screenshot() });

    await page.setViewportSize({ width: 956, height: 440 });
    await page.evaluate(() => {
      window.__JGENESIS__.setPanelCollapsed('right', false);
      window.__JGENESIS__.setCameraPreset('front', false);
    });
    await sleep(320);
    const mobOverflowL = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    mobileTiles.push({ label: 'iPhone 16 Pro Max 橫式 (956×440 Chrome模擬)', buf: await page.screenshot() });
    results.checks.mobileHorizontalOverflow = { portrait: mobOverflowP, landscape: mobOverflowL };
    await stitchImages(browser, mobileTiles, 2, 600, 620, path.join(OUT_DIR, '17-mobile-portrait-landscape.png'), '手機直式與橫式操作畫面（Chrome 視窗模擬，非實機）');
    results.screenshots.push('17-mobile-portrait-landscape.png');

    // ==================== 18. Tablet Portrait & Landscape (iPad 820x1180 & 1180x820) ====================
    const tabletTiles = [];
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.evaluate(() => {
      window.__JGENESIS__.setMobileSnap('mid');
      window.__JGENESIS__.setCameraPreset('front', false);
    });
    await sleep(320);
    tabletTiles.push({ label: 'iPad 直式 (820×1180 Chrome模擬)', buf: await page.screenshot() });

    await page.setViewportSize({ width: 1180, height: 820 });
    await page.evaluate(() => {
      window.__JGENESIS__.setPanelCollapsed('left', false);
      window.__JGENESIS__.setPanelCollapsed('right', false);
      window.__JGENESIS__.setCameraPreset('front', false);
    });
    await sleep(320);
    tabletTiles.push({ label: 'iPad 橫式 (1180×820 Chrome模擬)', buf: await page.screenshot() });
    await stitchImages(browser, tabletTiles, 2, 640, 680, path.join(OUT_DIR, '18-tablet-portrait-landscape.png'), '平板直式與橫式操作畫面（Chrome 視窗模擬，非實機）');
    results.screenshots.push('18-tablet-portrait-landscape.png');

    // Final Pass/Fail evaluation
    const allFistsClean = Object.values(results.checks.variedHandFist).every(
      (h) => h.l.maxPalmPenetrationMm <= 0.01 && h.r.maxPalmPenetrationMm <= 0.01
    );
    results.passed =
      results.consoleErrors.length === 0 &&
      buildInfo.paramCount === 113 &&
      Math.abs(maleMeas.meas.heightMm - 1740) <= 5 &&
      Math.abs(femaleMeas.meas.heightMm - 1630) <= 5 &&
      femaleMeas.bindings.ok &&
      clothingRemainedDecoupled &&
      results.checks.jmodelRoundTrip.importOk &&
      results.checks.jmodelRoundTrip.posePreservedOnCharacterApply &&
      results.checks.lockProtectedRandomizer.lockPreserved &&
      allFistsClean &&
      !mobOverflowP &&
      !mobOverflowL &&
      results.screenshots.length === 18;

    fs.writeFileSync(path.join(OUT_DIR, 'phase3-e2e-results.json'), JSON.stringify(results, null, 2) + '\n');
    console.log(JSON.stringify({
      passed: results.passed,
      paramCount: buildInfo.paramCount,
      screenshots: results.screenshots.length,
      desktopFps: results.fps.desktop1440x900,
      consoleErrors: results.consoleErrors.length,
      jmodelRoundTrip: results.checks.jmodelRoundTrip,
      lockProtectedRandomizer: results.checks.lockProtectedRandomizer,
      skinClothingDecoupled: results.checks.skinClothingDecoupled,
      allFistsClean,
    }, null, 2));
    if (!results.passed) process.exit(1);
  } finally {
    await browser.close();
    srv.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
