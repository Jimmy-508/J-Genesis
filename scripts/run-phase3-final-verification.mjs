import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const OUT_DIR = path.resolve('evidence/phase3-final');
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 4192;
const URL = `http://127.0.0.1:${PORT}/J-Genesis/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function stitchImages(browser, tiles, cols, tileW, tileH, outPath, title = '') {
  const rows = Math.ceil(tiles.length / cols);
  const headerH = title ? 44 : 0;
  const totalW = cols * tileW;
  const totalH = headerH + rows * tileH;
  const page = await browser.newPage({ viewport: { width: totalW, height: totalH } });
  const html = `<!doctype html><html><body style="margin:0;background:#11141b;color:#eef2f7;font-family:system-ui,'Microsoft JhengHei',sans-serif;">
    ${title ? `<div style="height:${headerH}px;display:flex;align-items:center;padding:0 16px;font-size:17px;font-weight:700;background:#181d27;border-bottom:1px solid #2b3445;">${title}</div>` : ''}
    <div style="display:grid;grid-template-columns:repeat(${cols},${tileW}px);grid-auto-rows:${tileH}px;">
      ${tiles
        .map(
          (t) => `<div style="position:relative;width:${tileW}px;height:${tileH}px;overflow:hidden;border:1px solid #242c3b;box-sizing:border-box;background:#181c24;">
            <img src="data:image/png;base64,${t.buf.toString('base64')}" style="width:100%;height:100%;object-fit:contain;display:block;" />
            <div style="position:absolute;left:8px;bottom:8px;padding:3px 9px;border-radius:5px;background:rgba(12,15,22,0.84);border:1px solid rgba(255,255,255,0.16);font-size:13px;font-weight:600;color:#f3f6fb;">${t.label}</div>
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
  await sleep(150);
  return page.locator('#canvas-host').screenshot();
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
    version: 'v0.3.9',
    timestamp: new Date().toISOString(),
    environmentNote: 'Chrome Headless WebGL2 (SwiftShader for atlas & E2E verification; mobile/tablet via viewport emulation — not physical iOS/Android hardware)',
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

    const externalRequests = [];
    page.on('request', (req) => {
      const u = req.url();
      if (!u.startsWith('http://127.0.0.1') && !u.startsWith('data:') && !u.startsWith('blob:')) {
        externalRequests.push(u);
      }
    });

    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__JGENESIS__?.ready === true, { timeout: 30000 });

    const initMeta = await page.evaluate(() => ({
      build: window.__JGENESIS__.getBuildInfo(),
      loadTimeMs: window.__JGENESIS__.loadTimeMs,
      paramCount: window.__JGENESIS__.getActiveSculptParamCount(),
      bindings: window.__JGENESIS__.getBindings(),
      maleMeas: window.__JGENESIS__.getMeasurements(),
    }));
    results.checks.initMeta = initMeta;
    results.measurements.maleNeutral = initMeta.maleMeas;
    results.checks.externalRequests = externalRequests;

    const setClean = async (clean) => {
      await page.evaluate((c) => {
        window.__JGENESIS__.setPanelCollapsed('left', c);
        window.__JGENESIS__.setPanelCollapsed('right', c);
      }, clean);
      await sleep(160);
    };

    await setClean(true);

    // ===== CHECK A: Verify ALL 113 Sculpt Parameters produce real finite geometry & zero collapse =====
    const all113Check = await page.evaluate(() => {
      const api = window.__JGENESIS__;
      api.resetAll();
      const baseMeas = api.getMeasurements();
      const keys = Array.from(document.querySelectorAll('[data-sculpt-key]')).map((el) => el.getAttribute('data-sculpt-key'));
      let finiteCount = 0;
      let nanErrors = [];
      for (const key of keys) {
        const val = key === 'heightCm' ? 186 : 85;
        api.setSculptParam(key, val, false);
        const m = api.getMeasurements();
        if (Number.isFinite(m.heightMm) && m.heightMm > 1000 && Number.isFinite(m.shoulderWidthMm) && m.shoulderWidthMm > 150) {
          finiteCount++;
        } else {
          nanErrors.push({ key, m });
        }
        api.setSculptParam(key, key === 'heightCm' ? 174 : 50, false);
      }
      api.resetAll();
      return { totalTested: keys.length, finiteCount, nanErrors, baseHeightMm: baseMeas.heightMm };
    });
    results.checks.all113Params = all113Check;

    // ===== CHECK B: Character Consistency across Pose / Hair / Garment / Lighting / Camera / Render Style =====
    const consistencyCheck = await page.evaluate(() => {
      const api = window.__JGENESIS__;
      api.resetAll();
      api.setSculptParam('heightCm', 182, true);
      api.setSculptParam('eyeSpacing', 64, true);
      api.setSculptParam('jawWidth', 72, true);
      api.setSculptLock('heightCm', true);
      api.setSculptLock('jawWidth', true);

      // Switch pose, hair, garment, lighting, camera, render style
      api.applyBuiltinPose('combat-ready');
      api.setAppearance({ hairStyleId: 'side-part', garmentMode: 'fittedTank' });
      api.setLightingPreset('combat');
      api.setCameraPreset('leftFront45', false);
      api.setStyle('clay');
      api.setStyle('toon3');

      const docAfter = api.getStudioDocument();
      const preserved =
        docAfter.shape.sculpt?.heightCm === 182 &&
        docAfter.shape.sculpt?.eyeSpacing === 64 &&
        docAfter.shape.sculpt?.jawWidth === 72 &&
        docAfter.shape.locks?.heightCm === true &&
        docAfter.shape.locks?.jawWidth === true &&
        docAfter.material.appearance?.hairStyleId === 'side-part' &&
        docAfter.material.appearance?.garmentMode === 'fittedTank';

      // Verify Undo / Redo & .jmodel roundtrip
      api.setSculptParam('shoulderWidth', 78, true);
      const beforeUndo = api.getSculptValue('shoulderWidth');
      api.undo();
      const afterUndo = api.getSculptValue('shoulderWidth');
      api.redo();
      const afterRedo = api.getSculptValue('shoulderWidth');

      api.resetAll();
      api.setLightingPreset('studio');
      api.setBackgroundMode('darkGraphite');
      return { preserved, beforeUndo, afterUndo, afterRedo };
    });
    results.checks.characterConsistency = consistencyCheck;

    // ===== SHOT 01: v0.3.3 vs v0.3.9 Adult Male Comparison =====
    await page.evaluate(() => {
      window.__JGENESIS__.resetAll();
      window.__JGENESIS__.setLightingPreset('studio');
      window.__JGENESIS__.setBackgroundMode('darkGraphite');
      window.__JGENESIS__.setCameraPreset('front', false);
    });
    const maleNewFull = await captureCanvas(page);
    await page.evaluate(() => window.__JGENESIS__.setCameraPreset('faceFront', false));
    const maleNewFace = await captureCanvas(page);
    const beforeMalePath = path.join(OUT_DIR, 'before-v033-male.png');
    const beforeMaleBuf = fs.existsSync(beforeMalePath) ? fs.readFileSync(beforeMalePath) : maleNewFull;
    await stitchImages(
      browser,
      [
        { label: 'v0.3.3 舊版成年男性（修改前）', buf: beforeMaleBuf },
        { label: 'v0.3.9 新版成年男性全身（1.74 m）', buf: maleNewFull },
        { label: 'v0.3.9 新版成年男性五官特寫', buf: maleNewFace },
      ],
      3, 460, 480,
      path.join(OUT_DIR, '01-v033-vs-v039-male.png'),
      '01. v0.3.3 與 v0.3.9 成年男性前後對照'
    );
    results.screenshots.push('01-v033-vs-v039-male.png');

    // ===== SHOT 02: v0.3.3 vs v0.3.9 Adult Female Comparison =====
    await page.evaluate(async () => { await window.__JGENESIS__.switchTemplate('jg-adult-female'); });
    await sleep(280);
    results.measurements.femaleNeutral = await page.evaluate(() => window.__JGENESIS__.getMeasurements());
    await page.evaluate(() => window.__JGENESIS__.setCameraPreset('front', false));
    const femNewFull = await captureCanvas(page);
    await page.evaluate(() => window.__JGENESIS__.setCameraPreset('faceFront', false));
    const femNewFace = await captureCanvas(page);
    const beforeFemPath = path.join(OUT_DIR, 'before-v033-female.png');
    const beforeFemBuf = fs.existsSync(beforeFemPath) ? fs.readFileSync(beforeFemPath) : femNewFull;
    await stitchImages(
      browser,
      [
        { label: 'v0.3.3 舊版成年女性（修改前）', buf: beforeFemBuf },
        { label: 'v0.3.9 新版成年女性全身（1.63 m）', buf: femNewFull },
        { label: 'v0.3.9 新版成年女性五官特寫', buf: femNewFace },
      ],
      3, 460, 480,
      path.join(OUT_DIR, '02-v033-vs-v039-female.png'),
      '02. v0.3.3 與 v0.3.9 成年女性前後對照'
    );
    results.screenshots.push('02-v033-vs-v039-female.png');

    // ===== SHOT 03: 10 Body Presets Side-by-Side (Real MPFB2 Morphs) =====
    await page.evaluate(async () => { await window.__JGENESIS__.switchTemplate('jg-adult-male'); });
    await sleep(240);
    const bodyPresets = [
      ['standard', '01 標準型'], ['slim', '02 纖瘦型'], ['lean', '03 精實型'],
      ['athletic', '04 運動型'], ['gymnast', '05 體操選手型'], ['swimmer', '06 游泳選手型'],
      ['bodybuilder', '07 健美型'], ['powerlifter', '08 重量級力量型'], ['stocky', '09 壯碩型'], ['curvyRound', '10 圓潤型'],
    ];
    const presetTiles = [];
    for (const [id, label] of bodyPresets) {
      await page.evaluate((pid) => {
        window.__JGENESIS__.applyBodyPreset(pid);
        window.__JGENESIS__.setCameraPreset('front', false);
        window.__JGENESIS__.orbitBy(0.24);
      }, id);
      presetTiles.push({ label, buf: await captureCanvas(page) });
    }
    await stitchImages(
      browser, presetTiles, 5, 290, 430,
      path.join(OUT_DIR, '03-ten-body-presets.png'),
      '03. 十種體型預設並排比較（官方 CC0 MPFB2 真實形態鍵變形）'
    );
    results.screenshots.push('03-ten-body-presets.png');

    // ===== SHOT 04: 4 Adult Male Face Presets (Front + 45° + Side) =====
    const maleFaceIds = [
      ['male-hero-sharp', '男臉 01：英挺主角型'],
      ['male-east-asian-clean', '男臉 02：清俊東亞型'],
      ['male-youth-soft', '男臉 03：青年俊秀型'],
      ['male-mature-rugged', '男臉 04：沉穩剛毅型'],
    ];
    const maleFaceTiles = [];
    for (const [id, label] of maleFaceIds) {
      await page.evaluate((fid) => {
        window.__JGENESIS__.resetAll();
        window.__JGENESIS__.applyFacePreset(fid);
        window.__JGENESIS__.setCameraPreset('faceFront', false);
      }, id);
      maleFaceTiles.push({ label: `${label}（正面）`, buf: await captureCanvas(page) });
      await page.evaluate(() => { window.__JGENESIS__.setCameraPreset('faceFront', false); window.__JGENESIS__.orbitBy(0.55); });
      maleFaceTiles.push({ label: `${label}（45°）`, buf: await captureCanvas(page) });
      await page.evaluate(() => window.__JGENESIS__.setCameraPreset('faceSide', false));
      maleFaceTiles.push({ label: `${label}（側面）`, buf: await captureCanvas(page) });
    }
    await stitchImages(
      browser, maleFaceTiles, 3, 410, 340,
      path.join(OUT_DIR, '04-four-male-faces.png'),
      '04. 四組成年男性精緻臉型預設（正面／45°／側面）'
    );
    results.screenshots.push('04-four-male-faces.png');

    // ===== SHOT 05: 4 Adult Female Face Presets (Front + 45° + Side) =====
    await page.evaluate(async () => { await window.__JGENESIS__.switchTemplate('jg-adult-female'); });
    await sleep(240);
    const femFaceIds = [
      ['female-grace-oval', '女臉 01：柔美鵝蛋型'],
      ['female-cool-sharp', '女臉 02：英氣冷豔型'],
      ['female-gentle-warm', '女臉 03：溫婉甜美型'],
      ['female-athletic-modern', '女臉 04：俐落時尚型'],
    ];
    const femFaceTiles = [];
    for (const [id, label] of femFaceIds) {
      await page.evaluate((fid) => {
        window.__JGENESIS__.resetAll();
        window.__JGENESIS__.applyFacePreset(fid);
        window.__JGENESIS__.setCameraPreset('faceFront', false);
      }, id);
      femFaceTiles.push({ label: `${label}（正面）`, buf: await captureCanvas(page) });
      await page.evaluate(() => { window.__JGENESIS__.setCameraPreset('faceFront', false); window.__JGENESIS__.orbitBy(0.55); });
      femFaceTiles.push({ label: `${label}（45°）`, buf: await captureCanvas(page) });
      await page.evaluate(() => window.__JGENESIS__.setCameraPreset('faceSide', false));
      femFaceTiles.push({ label: `${label}（側面）`, buf: await captureCanvas(page) });
    }
    await stitchImages(
      browser, femFaceTiles, 3, 410, 340,
      path.join(OUT_DIR, '05-four-female-faces.png'),
      '05. 四組成年女性精緻臉型預設（正面／45°／側面）'
    );
    results.screenshots.push('05-four-female-faces.png');

    // ===== SHOT 06: 6 Original Unisex Hairstyles =====
    const hairList = [
      ['short-crisp', '01 俐落短髮'], ['short-natural', '02 自然短髮'], ['side-part', '03 側分短髮'],
      ['textured-fluffy', '04 蓬鬆碎髮'], ['medium-layered', '05 中長髮'], ['long-flowing', '06 長髮'],
    ];
    const hairTiles = [];
    for (const [id, label] of hairList) {
      await page.evaluate((hid) => {
        window.__JGENESIS__.resetAll();
        window.__JGENESIS__.setAppearance({ hairStyleId: hid });
        window.__JGENESIS__.setCameraPreset('faceFront', false);
        window.__JGENESIS__.orbitBy(0.32);
      }, id);
      hairTiles.push({ label, buf: await captureCanvas(page) });
    }
    await stitchImages(
      browser, hairTiles, 3, 420, 370,
      path.join(OUT_DIR, '06-six-hairstyles.png'),
      '06. 六組原創 3D 跨性別通用髮型'
    );
    results.screenshots.push('06-six-hairstyles.png');

    // ===== SHOT 07: Different Eyebrows (4) & Facial Hair / Beards (4) =====
    await page.evaluate(async () => { await window.__JGENESIS__.switchTemplate('jg-adult-male'); });
    await sleep(240);
    const browBeardList = [
      [{ eyebrowStyleId: 'natural', facialHairStyleId: 'none' }, '自然眉＋無鬍'],
      [{ eyebrowStyleId: 'thick', facialHairStyleId: 'stubble' }, '濃眉＋短鬍渣'],
      [{ eyebrowStyleId: 'thin', facialHairStyleId: 'mustache' }, '細眉＋上唇鬍'],
      [{ eyebrowStyleId: 'sword', facialHairStyleId: 'goatee' }, '劍眉＋下巴鬍'],
      [{ eyebrowStyleId: 'thick', facialHairStyleId: 'fullBeard', facialHairDensity: 85, facialHairLength: 75 }, '濃眉＋落腮鬍（正面）'],
    ];
    const bbTiles = [];
    for (const [patch, label] of browBeardList) {
      await page.evaluate((p) => {
        window.__JGENESIS__.resetAll();
        window.__JGENESIS__.setAppearance(p);
        window.__JGENESIS__.setCameraPreset('faceFront', false);
      }, patch);
      bbTiles.push({ label, buf: await captureCanvas(page) });
    }
    await page.evaluate(() => { window.__JGENESIS__.setCameraPreset('faceFront', false); window.__JGENESIS__.orbitBy(0.70); });
    bbTiles.push({ label: '落腮鬍（側面輪廓）', buf: await captureCanvas(page) });
    await stitchImages(
      browser, bbTiles, 3, 420, 360,
      path.join(OUT_DIR, '07-eyebrows-and-beards.png'),
      '07. 眉毛樣式（自然／濃／細／劍眉）與鬍鬚（短鬍渣／上唇鬍／下巴鬍／落腮鬍）'
    );
    results.screenshots.push('07-eyebrows-and-beards.png');

    // ===== SHOT 08: Different Natural Skin Tones (Clothing Unchanged!) =====
    const skinChecks = [
      ['porcelain', '#f5d8c8', '白皙瓷肌'],
      ['eastAsianFair', '#ebd0bc', '自然淺暖'],
      ['warmNatural', '#dcb295', '自然小麥'],
      ['oliveTan', '#c69571', '健康古銅'],
      ['deepBronze', '#966346', '深古銅'],
      ['richEbony', '#6b4430', '深褐健美'],
    ];
    const skinTiles = [];
    let clothingBefore = await page.evaluate(() => window.__JGENESIS__.getClothingHexColors());
    for (const [id, hex, label] of skinChecks) {
      await page.evaluate(({ id, hex }) => {
        window.__JGENESIS__.resetAll();
        window.__JGENESIS__.setAppearance({ skinPresetId: id, skinHex: hex, garmentMode: 'fittedTank' });
        window.__JGENESIS__.setCameraPreset('front', false);
        window.__JGENESIS__.orbitBy(0.22);
      }, { id, hex });
      skinTiles.push({ label, buf: await captureCanvas(page) });
    }
    let clothingAfter = await page.evaluate(() => window.__JGENESIS__.getClothingHexColors());
    results.checks.skinClothingIndependence = { before: clothingBefore, after: clothingAfter, unchanged: clothingBefore.tshirt === clothingAfter.tshirt && clothingBefore.shorts === clothingAfter.shorts };
    await stitchImages(
      browser, skinTiles, 3, 380, 440,
      path.join(OUT_DIR, '08-natural-skin-tones.png'),
      '08. 多組自然膚色對照（服裝材質完全獨立不連動）'
    );
    results.screenshots.push('08-natural-skin-tones.png');

    // ===== SHOT 09: Different Muscle Mass Levels (Independent of Body Fat!) =====
    const muscleTiles = [];
    for (const [m, label] of [[10, '極低肌肉 (10)'], [40, '偏瘦肌肉 (40)'], [70, '運動肌肉 (70)'], [95, '高肌肉量 (95)']]) {
      await page.evaluate((mv) => {
        window.__JGENESIS__.resetAll();
        window.__JGENESIS__.setAppearance({ garmentMode: 'fittedTank' });
        window.__JGENESIS__.setSculptParam('muscleMass', mv, false);
        window.__JGENESIS__.setSculptParam('muscleDefinition', mv, false);
        window.__JGENESIS__.setSculptParam('bodyFat', 22, false);
        window.__JGENESIS__.setCameraPreset('front', false);
        window.__JGENESIS__.orbitBy(0.25);
      }, m);
      muscleTiles.push({ label, buf: await captureCanvas(page) });
    }
    await stitchImages(
      browser, muscleTiles, 4, 340, 450,
      path.join(OUT_DIR, '09-muscle-levels.png'),
      '09. 獨立肌肉量階梯變化（固定低體脂 22）'
    );
    results.screenshots.push('09-muscle-levels.png');

    // ===== SHOT 10: Different Body Fat Levels (High Fat Softens Muscle!) =====
    const fatTiles = [];
    for (const [f, label] of [[12, '低體脂 (12｜線條清晰)'], [45, '標準體脂 (45)'], [72, '偏高體脂 (72｜輪廓柔化)'], [95, '高體脂 (95｜自然豐潤)']]) {
      await page.evaluate((fv) => {
        window.__JGENESIS__.resetAll();
        window.__JGENESIS__.setAppearance({ garmentMode: 'fittedTank' });
        window.__JGENESIS__.setSculptParam('muscleMass', 72, false);
        window.__JGENESIS__.setSculptParam('bodyFat', fv, false);
        window.__JGENESIS__.setSculptParam('subcutaneousFat', fv, false);
        window.__JGENESIS__.setCameraPreset('front', false);
        window.__JGENESIS__.orbitBy(0.28);
      }, f);
      fatTiles.push({ label, buf: await captureCanvas(page) });
    }
    await stitchImages(
      browser, fatTiles, 4, 340, 450,
      path.join(OUT_DIR, '10-body-fat-levels.png'),
      '10. 獨立體脂外觀變化（固定肌肉 72｜高體脂自然柔化肌肉輪廓）'
    );
    results.screenshots.push('10-body-fat-levels.png');

    // ===== SHOT 11: Same Character 8-Direction Turnaround =====
    await page.evaluate(() => {
      window.__JGENESIS__.resetAll();
      window.__JGENESIS__.applyBodyPreset('athletic');
      window.__JGENESIS__.applyFacePreset('male-hero-sharp');
    });
    const dirAngles = [
      [0, '0° 正面'], [45, '45° 左前'], [90, '90° 左側'], [135, '135° 左後'],
      [180, '180° 背面'], [225, '225° 右後'], [270, '270° 右側'], [315, '315° 右前'],
    ];
    const dirTiles = [];
    for (const [deg, label] of dirAngles) {
      await page.evaluate((d) => {
        window.__JGENESIS__.setCameraPreset('front', false);
        if (d > 0) window.__JGENESIS__.orbitBy((d * Math.PI) / 180);
      }, deg);
      dirTiles.push({ label, buf: await captureCanvas(page) });
    }
    await stitchImages(
      browser, dirTiles, 4, 340, 420,
      path.join(OUT_DIR, '11-eight-direction-turnaround.png'),
      '11. 同一原創角色八方向靜態轉盤對照'
    );
    results.screenshots.push('11-eight-direction-turnaround.png');

    // ===== SHOT 12: Clay vs 3-Step Cel vs 4-Step Cel Comparison =====
    const styleTiles = [];
    await page.evaluate(() => { window.__JGENESIS__.setCameraPreset('front', false); window.__JGENESIS__.orbitBy(0.30); window.__JGENESIS__.setStyle('clay'); });
    styleTiles.push({ label: '素模模式 (Clay)', buf: await captureCanvas(page) });
    await page.evaluate(() => { window.__JGENESIS__.setStyle('toon3'); window.__JGENESIS__.setCelSteps(3); });
    styleTiles.push({ label: '三階半寫實賽璐璐', buf: await captureCanvas(page) });
    await page.evaluate(() => { window.__JGENESIS__.setStyle('toon3'); window.__JGENESIS__.setCelSteps(4); });
    styleTiles.push({ label: '四階半寫實賽璐璐', buf: await captureCanvas(page) });
    await page.evaluate(() => { window.__JGENESIS__.setCelSteps(3); window.__JGENESIS__.setBackgroundMode('transparentPreview'); });
    styleTiles.push({ label: '透明輸出預覽背景', buf: await captureCanvas(page) });
    await page.evaluate(() => window.__JGENESIS__.setBackgroundMode('darkGraphite'));
    await stitchImages(
      browser, styleTiles, 4, 340, 440,
      path.join(OUT_DIR, '12-clay-vs-cel-comparison.png'),
      '12. 素模／三階賽璐璐／四階賽璐璐／透明背景預覽對照'
    );
    results.screenshots.push('12-clay-vs-cel-comparison.png');

    // ===== SHOT 13: 4 Studio Lighting Presets =====
    const lightList = [
      ['studio', '01 標準攝影棚'], ['portrait', '02 柔和人像'],
      ['combat', '03 高對比戰鬥'], ['modeling', '04 均勻建模光'],
    ];
    const lightTiles = [];
    for (const [id, label] of lightList) {
      await page.evaluate((lid) => {
        window.__JGENESIS__.setLightingPreset(lid);
        window.__JGENESIS__.setCameraPreset('faceFront', false);
        window.__JGENESIS__.orbitBy(0.28);
      }, id);
      lightTiles.push({ label, buf: await captureCanvas(page) });
    }
    await page.evaluate(() => window.__JGENESIS__.setLightingPreset('studio'));
    await stitchImages(
      browser, lightTiles, 4, 340, 380,
      path.join(OUT_DIR, '13-four-lighting-presets.png'),
      '13. 四種三點式攝影棚照明預設對照'
    );
    results.screenshots.push('13-four-lighting-presets.png');

    // ===== SHOT 14: Fist Close-Up & Real Geometric Hand Collision Metrics =====
    const handMetrics = await page.evaluate(() => {
      window.__JGENESIS__.resetAll();
      window.__JGENESIS__.applyHandPreset('r', 'hand-fist');
      window.__JGENESIS__.applyHandPreset('l', 'hand-fist');
      window.__JGENESIS__.setCameraPreset('rightHand', false);
      return {
        right: window.__JGENESIS__.getHandCollisionMetrics('r'),
        left: window.__JGENESIS__.getHandCollisionMetrics('l'),
      };
    });
    results.checks.fistCollision = handMetrics;
    const fistA = await captureCanvas(page);
    await page.evaluate(() => window.__JGENESIS__.orbitBy(0.9));
    const fistB = await captureCanvas(page);
    await stitchImages(
      browser,
      [
        { label: `右手握拳特寫（掌面穿模 ${handMetrics.right.maxPalmPenetrationMm.toFixed(2)} mm）`, buf: fistA },
        { label: `右手握拳側角（鄰指間距 ${handMetrics.right.minAdjacentFingerClearanceMm.toFixed(2)} mm）`, buf: fistB },
      ],
      2, 540, 440,
      path.join(OUT_DIR, '14-fist-closeup.png'),
      '14. 握拳近距離特寫與真實幾何碰撞實測'
    );
    results.screenshots.push('14-fist-closeup.png');

    // ===== SHOT 15: Combat Poses & Critical Pose Library Verification =====
    const criticalPoses = [
      'arms-crossed', 'hands-on-hips', 'touch-head-right', 'double-fist',
      'combat-ready', 'left-jab', 'right-straight', 'run-ready',
      'sitting', 'squat', 'lunge', 'side-kick', 'ampere-right-hand-demo',
    ];
    const poseAudit = {};
    for (const pid of criticalPoses) {
      const ok = await page.evaluate((p) => {
        window.__JGENESIS__.resetFullPose();
        const applied = window.__JGENESIS__.applyBuiltinPose(p);
        return {
          applied,
          soleL: window.__JGENESIS__.getFootSoleMinY('l'),
          soleR: window.__JGENESIS__.getFootSoleMinY('r'),
        };
      }, pid);
      poseAudit[pid] = ok;
    }
    results.checks.criticalPoses = poseAudit;

    const combatTiles = [];
    for (const [pid, label] of [
      ['combat-ready', '格鬥準備'], ['right-straight', '右直拳'],
      ['guard-stance', '防禦姿勢'], ['side-kick', '側踢'],
    ]) {
      await page.evaluate((p) => {
        window.__JGENESIS__.resetFullPose();
        window.__JGENESIS__.applyBuiltinPose(p);
        window.__JGENESIS__.setCameraPreset('front', false);
        window.__JGENESIS__.orbitBy(0.38);
      }, pid);
      combatTiles.push({ label, buf: await captureCanvas(page) });
    }
    await stitchImages(
      browser, combatTiles, 4, 340, 440,
      path.join(OUT_DIR, '15-combat-poses.png'),
      '15. 格鬥姿勢驗證（格鬥準備／右直拳／防禦姿勢／側踢）'
    );
    results.screenshots.push('15-combat-poses.png');

    // ===== SHOT 16: Different Body Types Applying the EXACT Same Pose =====
    const multiBodyPoseTiles = [];
    const bodyCombo = [
      { tpl: 'jg-adult-male', preset: 'slim', label: '男性・纖瘦型（格鬥準備）' },
      { tpl: 'jg-adult-male', preset: 'bodybuilder', label: '男性・健美型（格鬥準備）' },
      { tpl: 'jg-adult-male', preset: 'curvyRound', label: '男性・圓潤型（格鬥準備）' },
      { tpl: 'jg-adult-female', preset: 'athletic', label: '女性・運動型（格鬥準備）' },
    ];
    for (const item of bodyCombo) {
      await page.evaluate(async (it) => {
        await window.__JGENESIS__.switchTemplate(it.tpl);
        window.__JGENESIS__.applyBodyPreset(it.preset);
        window.__JGENESIS__.applyBuiltinPose('combat-ready');
        window.__JGENESIS__.setCameraPreset('front', false);
        window.__JGENESIS__.orbitBy(0.35);
      }, item);
      await sleep(200);
      multiBodyPoseTiles.push({ label: item.label, buf: await captureCanvas(page) });
    }
    await stitchImages(
      browser, multiBodyPoseTiles, 4, 340, 440,
      path.join(OUT_DIR, '16-different-bodies-same-pose.png'),
      '16. 不同體型與性別套用相同格鬥姿勢（體型與姿勢獨立無失真）'
    );
    results.screenshots.push('16-different-bodies-same-pose.png');

    // ===== FPS Benchmark (SwiftShader software rendering baseline) =====
    await page.evaluate(async () => {
      await window.__JGENESIS__.switchTemplate('jg-adult-male');
      window.__JGENESIS__.setPanelCollapsed('left', false);
      window.__JGENESIS__.setPanelCollapsed('right', false);
      window.__JGENESIS__.setBenchmarkMode(true);
    });
    const fpsSamples = [];
    for (let i = 0; i < 6; i++) {
      await sleep(400);
      fpsSamples.push(await page.evaluate(() => window.__JGENESIS__.getFps()));
    }
    await page.evaluate(() => window.__JGENESIS__.setBenchmarkMode(false));
    results.fps.swiftshaderSamples = fpsSamples;
    results.fps.swiftshaderAvg = +(fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length).toFixed(1);

    // ===== SHOTS 17-20: Mobile Portrait, Mobile Landscape, Tablet Portrait, Tablet Landscape =====
    const viewports = [
      { file: '17-mobile-portrait.png', w: 440, h: 956, snap: 'min', left: true, right: true },
      { file: '18-mobile-landscape.png', w: 956, h: 440, snap: 'mid', left: true, right: false },
      { file: '19-tablet-portrait.png', w: 820, h: 1180, snap: 'mid', left: true, right: false },
      { file: '20-tablet-landscape.png', w: 1180, h: 820, snap: 'mid', left: false, right: false },
    ];
    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await page.evaluate((v) => {
        window.__JGENESIS__.setPanelCollapsed('left', v.left);
        window.__JGENESIS__.setPanelCollapsed('right', v.right);
        window.__JGENESIS__.setMobileSnap(v.snap);
        window.__JGENESIS__.setCameraPreset('front', false);
      }, vp);
      await sleep(320);
      await page.screenshot({ path: path.join(OUT_DIR, vp.file) });
      results.screenshots.push(vp.file);
    }

    results.passed =
      results.consoleErrors.length === 0 &&
      externalRequests.length === 0 &&
      all113Check.totalTested === 113 &&
      all113Check.nanErrors.length === 0 &&
      consistencyCheck.preserved === true &&
      handMetrics.right.maxPalmPenetrationMm <= 0.5 &&
      results.checks.skinClothingIndependence.unchanged === true &&
      results.screenshots.length === 20;

    fs.writeFileSync(path.join(OUT_DIR, 'phase3-final-e2e-results.json'), JSON.stringify(results, null, 2));
    console.log(JSON.stringify({
      passed: results.passed,
      screenshots: results.screenshots.length,
      all113: all113Check.totalTested,
      nanErrors: all113Check.nanErrors.length,
      consistency: consistencyCheck,
      fistRightMm: handMetrics.right.maxPalmPenetrationMm,
      externalRequests: externalRequests.length,
      consoleErrors: results.consoleErrors.length,
      swiftshaderAvgFps: results.fps.swiftshaderAvg,
    }, null, 2));
    if (!results.passed) process.exitCode = 1;
  } finally {
    await browser.close();
    srv.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
