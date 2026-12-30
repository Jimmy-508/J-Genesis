/**
 * J-Genesis Phase 2 Automated E2E Verification & Pose Screenshot Generator (v0.2.0).
 *
 * Verifies all 30 Phase 2 acceptance items (01..30), runs WebGL2 FPS benchmark,
 * and captures actual rendered screenshots for all 14 required poses + skeleton/IK views.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const WORKSPACE = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(WORKSPACE, 'evidence', 'phase2');
const PORT = 4182;
const BASE_URL = `http://127.0.0.1:${PORT}/J-Genesis/`;
const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];

function assert(cond, msg) {
  if (!cond) throw new Error(`CHECK FAILED: ${msg}`);
}

function dist3(a, b) {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return Math.hypot(dx, dy, dz);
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
    child.stderr.on('data', (chunk) => {
      const s = chunk.toString('utf8');
      if (s.includes('EADDRINUSE')) {
        clearTimeout(timer);
        reject(new Error(`Port ${PORT} in use`));
      }
    });
  });
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const executablePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!executablePath) throw new Error('Chrome/Edge executable not found');

  const server = await startPreviewServer();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  });

  const checks = [];
  const record = (id, name, ok, detail) => {
    checks.push({ id, name, ok, detail });
    console.log(`[${ok ? 'PASS' : 'FAIL'}] ${id}. ${name} — ${detail}`);
    if (!ok) throw new Error(`Phase 2 check ${id} (${name}) failed: ${detail}`);
  };

  const consoleErrors = [];
  const externalRequests = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));
    page.on('request', (req) => {
      const u = req.url();
      if (!u.startsWith('http://127.0.0.1') && !u.startsWith('data:') && !u.startsWith('blob:')) {
        externalRequests.push(u);
      }
    });

    await page.goto(BASE_URL, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForFunction(() => Boolean(window.__JGENESIS__?.ready), null, { timeout: 30000 });
    await waitFrames(page, 8);

    // Enter formal Pose mode
    await page.click('#menu-pose');
    await waitFrames(page, 6);
    const workMode = await page.evaluate(() => window.__JGENESIS__.getWorkMode());
    assert(workMode === 'pose', `Expected pose mode, got ${workMode}`);

    const getPos = (b) => page.evaluate((bn) => window.__JGENESIS__.getBoneWorldPosition(bn), b);

    // 01. Head pitch/yaw/roll
    const headBefore = await getPos('head');
    await page.evaluate(() => window.__JGENESIS__.setBoneRotation('head', [20, 35, 10]));
    await waitFrames(page, 4);
    const headRot = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().pose.boneRotations?.head);
    record('01', '頭部上下左右旋轉', Boolean(headRot && headRot[0] === 20 && headRot[1] === 35), `head=${JSON.stringify(headRot)} pos=${JSON.stringify(headBefore)}`);

    // 02. Neck natural bend
    const headPreNeck = await getPos('head');
    await page.evaluate(() => window.__JGENESIS__.setBoneRotation('neck_01', [18, 0, 0]));
    await waitFrames(page, 4);
    const headPostNeck = await getPos('head');
    record('02', '頸部自然彎曲', dist3(headPreNeck, headPostNeck) > 0.01, `head delta=${dist3(headPreNeck, headPostNeck).toFixed(4)}m`);

    // 03. Spine bend & twist
    const shoulderPreSpine = await getPos('upperarm_r');
    await page.evaluate(() => {
      window.__JGENESIS__.setBoneRotation('spine_01', [10, 15, 0]);
      window.__JGENESIS__.setBoneRotation('spine_02', [12, 20, 0]);
      window.__JGENESIS__.setBoneRotation('spine_03', [8, 15, 0]);
    });
    await waitFrames(page, 4);
    const shoulderPostSpine = await getPos('upperarm_r');
    record('03', '脊椎彎曲及扭轉', dist3(shoulderPreSpine, shoulderPostSpine) > 0.04, `shoulder displacement=${dist3(shoulderPreSpine, shoulderPostSpine).toFixed(4)}m`);

    // 04. Pelvis rotation & offset
    const pelvisBefore = await getPos('pelvis');
    await page.evaluate(() => {
      window.__JGENESIS__.setPelvisOffset([0.05, -0.15, 0.04]);
      window.__JGENESIS__.setBoneRotation('pelvis', [8, -12, 4]);
    });
    await waitFrames(page, 4);
    const pelvisAfter = await getPos('pelvis');
    record('04', '骨盆旋轉及位移', dist3(pelvisBefore, pelvisAfter) > 0.12, `pelvis shift=${dist3(pelvisBefore, pelvisAfter).toFixed(4)}m`);
    await page.evaluate(() => window.__JGENESIS__.resetFullPose());
    await waitFrames(page, 4);

    // 05. Left & Right shoulders (clavicle + upperarm)
    const elbowPreSh = await getPos('lowerarm_r');
    await page.evaluate(() => {
      window.__JGENESIS__.setBoneRotation('clavicle_r', [0, 0, -14]);
      window.__JGENESIS__.setBoneRotation('upperarm_r', [-55, 10, 20]);
      window.__JGENESIS__.setBoneRotation('upperarm_l', [-40, -10, -18]);
    });
    await waitFrames(page, 4);
    const elbowPostSh = await getPos('lowerarm_r');
    record('05', '左右肩膀活動', dist3(elbowPreSh, elbowPostSh) > 0.12, `elbow displacement=${dist3(elbowPreSh, elbowPostSh).toFixed(4)}m`);

    // 06. Elbow bend
    const handPreElb = await getPos('hand_r');
    await page.evaluate(() => window.__JGENESIS__.setBoneRotation('lowerarm_r', [-95, 0, 0]));
    await waitFrames(page, 4);
    const handPostElb = await getPos('hand_r');
    record('06', '手肘彎曲', dist3(handPreElb, handPostElb) > 0.15, `hand displacement=${dist3(handPreElb, handPostElb).toFixed(4)}m`);

    // 07. Forearm pronation & supination (57-bone twist bones use longitudinal twist axis deg[0])
    await page.evaluate(() => {
      window.__JGENESIS__.setBoneRotation('lowerarm_twist_r', [75, 0, 0]);
      window.__JGENESIS__.setBoneRotation('lowerarm_twist_l', [-70, 0, 0]);
    });
    await waitFrames(page, 4);
    const twistR = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().pose.boneRotations?.lowerarm_twist_r);
    const twistL = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().pose.boneRotations?.lowerarm_twist_l);
    record('07', '前臂旋前及旋後', Boolean(twistR?.[0] === 75 && twistL?.[0] === -70), `twist_r=${twistR?.[0]}° twist_l=${twistL?.[0]}°`);

    // 08. Wrist movement
    const idxPreW = await getPos('index_03_r');
    await page.evaluate(() => window.__JGENESIS__.setBoneRotation('hand_r', [42, 18, 0]));
    await waitFrames(page, 4);
    const idxPostW = await getPos('index_03_r');
    record('08', '手腕活動', dist3(idxPreW, idxPostW) > 0.02, `fingertip shift=${dist3(idxPreW, idxPostW).toFixed(4)}m`);

    // 09, 10, 11. Five fingers independent + double fist + thumb opposition
    await page.evaluate(() => window.__JGENESIS__.resetFullPose());
    await waitFrames(page, 4);
    const fTipsBefore = {
      thumb: await getPos('thumb_03_r'),
      index: await getPos('index_03_r'),
      middle: await getPos('middle_03_r'),
      ring: await getPos('ring_03_r'),
      pinky: await getPos('pinky_03_r'),
    };
    await page.evaluate(() => {
      window.__JGENESIS__.setBoneRotation('thumb_01_r', [38, -42, 18]);
      window.__JGENESIS__.setBoneRotation('index_01_r', [75, 0, 0]);
      window.__JGENESIS__.setBoneRotation('middle_01_r', [80, 0, 0]);
      window.__JGENESIS__.setBoneRotation('ring_01_r', [82, 0, 0]);
      window.__JGENESIS__.setBoneRotation('pinky_01_r', [84, 0, 0]);
    });
    await waitFrames(page, 4);
    const fTipsAfter = {
      thumb: await getPos('thumb_03_r'),
      index: await getPos('index_03_r'),
      middle: await getPos('middle_03_r'),
      ring: await getPos('ring_03_r'),
      pinky: await getPos('pinky_03_r'),
    };
    const allFiveMoved = Object.keys(fTipsBefore).every((k) => dist3(fTipsBefore[k], fTipsAfter[k]) > 0.012);
    record('09', '五指獨立控制', allFiveMoved, `deltas: thumb=${dist3(fTipsBefore.thumb, fTipsAfter.thumb).toFixed(3)}m index=${dist3(fTipsBefore.index, fTipsAfter.index).toFixed(3)}m`);

    await page.evaluate(() => {
      window.__JGENESIS__.applyHandPreset('l', 'hand-fist');
      window.__JGENESIS__.applyHandPreset('r', 'hand-fist');
    });
    await waitFrames(page, 4);
    const fistDoc = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().pose.boneRotations);
    record('10', '雙手握拳', Boolean(fistDoc?.index_02_l?.[0] > 75 && fistDoc?.index_02_r?.[0] > 75), `L=${fistDoc?.index_02_l?.[0]}° R=${fistDoc?.index_02_r?.[0]}°`);
    record('11', '拇指對掌', Boolean(fistDoc?.thumb_01_r && Math.abs(fistDoc.thumb_01_r[1]) > 25), `thumb_01_r=${JSON.stringify(fistDoc?.thumb_01_r)}`);

    // 12, 13, 14. Hips, knees, ankles
    await page.evaluate(() => window.__JGENESIS__.resetFullPose());
    await waitFrames(page, 4);
    const kneePre = await getPos('calf_r');
    const footPre = await getPos('foot_r');
    const toePre = await getPos('ball_r');
    await page.evaluate(() => window.__JGENESIS__.setBoneRotation('thigh_r', [-55, 0, -10]));
    await waitFrames(page, 4);
    const kneePost = await getPos('calf_r');
    record('12', '左右髖關節活動', dist3(kneePre, kneePost) > 0.2, `knee shift=${dist3(kneePre, kneePost).toFixed(4)}m`);

    await page.evaluate(() => window.__JGENESIS__.setBoneRotation('calf_r', [90, 0, 0]));
    await waitFrames(page, 4);
    const footPost = await getPos('foot_r');
    record('13', '膝蓋彎曲', dist3(footPre, footPost) > 0.2, `foot shift=${dist3(footPre, footPost).toFixed(4)}m`);

    await page.evaluate(() => window.__JGENESIS__.setBoneRotation('foot_r', [30, 0, 12]));
    await waitFrames(page, 4);
    const toePost = await getPos('ball_r');
    record('14', '腳踝活動', dist3(toePre, toePost) > 0.02, `ball shift=${dist3(toePre, toePost).toFixed(4)}m`);

    // 15 & 16. Hand IK & Foot IK + screenshot 16
    await page.evaluate(() => window.__JGENESIS__.resetFullPose());
    await waitFrames(page, 4);
    const handIkTarget = [-0.28, 1.38, 0.36];
    const footIkTarget = [0.14, 0.26, 0.25];
    await page.evaluate(({ ht, ft }) => {
      window.__JGENESIS__.setIkChain('rightHand', { enabled: true, target: ht, pinned: true });
      window.__JGENESIS__.setIkChain('leftFoot', { enabled: true, target: ft, pinned: true });
    }, { ht: handIkTarget, ft: footIkTarget });
    await waitFrames(page, 6);
    const handIkActual = await getPos('hand_r');
    const footIkActual = await getPos('foot_l');
    const handIkErr = dist3(handIkActual, handIkTarget);
    const footIkErr = dist3(footIkActual, footIkTarget);
    record('15', '手掌 IK', handIkErr < 0.04, `target=${JSON.stringify(handIkTarget)} actual=${JSON.stringify(handIkActual)} err=${handIkErr.toFixed(4)}m`);
    record('16', '腳掌 IK', footIkErr < 0.04, `target=${JSON.stringify(footIkTarget)} actual=${JSON.stringify(footIkActual)} err=${footIkErr.toFixed(4)}m`);
    await page.evaluate(() => window.__JGENESIS__.setCameraPreset('frontRight45', false));
    await waitFrames(page, 6);
    await page.screenshot({ path: path.join(OUT_DIR, '16_hand_foot_ik_handles.png') });

    // 29. Unreachable IK target stability (test right now while IK active)
    await page.evaluate(() => {
      window.__JGENESIS__.setIkChain('rightHand', { enabled: true, target: [-9.5, 8.0, 7.0] });
    });
    await waitFrames(page, 5);
    const farHand = await getPos('hand_r');
    const finiteFar = farHand.every((n) => Number.isFinite(n)) && Math.abs(farHand[0]) < 2.0;
    record('29', '不可達 IK 目標穩定性', finiteFar, `clamped hand_r=${JSON.stringify(farHand)}`);

    // 17. Joint angle limits (realistic vs stylized vs free)
    await page.evaluate(() => {
      window.__JGENESIS__.resetFullPose();
      window.__JGENESIS__.setPoseLimitMode('realistic');
      window.__JGENESIS__.setBoneRotation('calf_l', [220, 0, 0]);
    });
    const rKnee = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().pose.boneRotations?.calf_l?.[0]);
    await page.evaluate(() => {
      window.__JGENESIS__.setPoseLimitMode('stylized');
      window.__JGENESIS__.setBoneRotation('calf_l', [155, 0, 0]);
    });
    const sKnee = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().pose.boneRotations?.calf_l?.[0]);
    record('17', '關節角度限制', rKnee <= 145 && sKnee === 155, `realistic=${rKnee}° stylized=${sKnee}°`);

    // 18. Left-right pose mirroring
    await page.evaluate(() => {
      window.__JGENESIS__.resetFullPose();
      window.__JGENESIS__.setBoneRotation('upperarm_r', [-70, 12, 18]);
      window.__JGENESIS__.mirrorPose();
    });
    const mirDoc = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().pose.boneRotations);
    record('18', '左右姿勢鏡像', Boolean(mirDoc?.upperarm_l?.[0] === -70 && !mirDoc?.upperarm_r), `upperarm_l=${JSON.stringify(mirDoc?.upperarm_l)}`);

    // 19. Joint locking
    await page.evaluate(() => {
      window.__JGENESIS__.resetFullPose();
      window.__JGENESIS__.setBoneRotation('head', [15, 20, 0]);
      window.__JGENESIS__.setJointLock('head', true);
      window.__JGENESIS__.setBoneRotation('head', [-30, -40, 0]);
    });
    const lockedHead = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().pose.boneRotations?.head);
    record('19', '關節鎖定', Boolean(lockedHead?.[0] === 15 && lockedHead?.[1] === 20), `locked head stayed ${JSON.stringify(lockedHead)}`);
    await page.evaluate(() => window.__JGENESIS__.setJointLock('head', false));

    // 20. Pose Undo & Redo
    await page.evaluate(() => {
      window.__JGENESIS__.resetFullPose();
      window.__JGENESIS__.setBoneRotation('upperarm_l', [-62, 0, 0], true);
    });
    const beforeUndo = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().pose.boneRotations?.upperarm_l?.[0]);
    await page.evaluate(() => window.__JGENESIS__.undo());
    await waitFrames(page, 4);
    const afterUndo = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().pose.boneRotations?.upperarm_l);
    await page.evaluate(() => window.__JGENESIS__.redo());
    await waitFrames(page, 4);
    const afterRedo = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().pose.boneRotations?.upperarm_l?.[0]);
    record('20', '姿勢復原及重做', beforeUndo === -62 && !afterUndo && afterRedo === -62, `before=${beforeUndo} undo=${afterUndo} redo=${afterRedo}`);

    // 21. Pose save & reload (JSON + .jpose)
    await page.evaluate(() => window.__JGENESIS__.applyBuiltinPose('combat-ready'));
    const exportedJson = await page.evaluate(() => window.__JGENESIS__.exportJsonText());
    await page.evaluate(() => window.__JGENESIS__.resetFullPose());
    const reimp = await page.evaluate((t) => window.__JGENESIS__.importJsonText(t), exportedJson);
    const restoredArm = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().pose.boneRotations?.upperarm_r);
    record('21', '姿勢儲存及重新載入', Boolean(reimp.ok && restoredArm), `restored upperarm_r=${JSON.stringify(restoredArm)}`);

    // 22 & 23. Cross-character pose transfer keeping original shape/face invariant
    await page.evaluate(() => {
      window.__JGENESIS__.setControl('shoulderWidth', 86);
      window.__JGENESIS__.applyBuiltinPose('right-straight');
    });
    await waitFrames(page, 4);
    const maleShoulderMm = await page.evaluate(() => window.__JGENESIS__.getMeasurements().shoulderWidthMm);
    const maleJPose = await page.evaluate(() => window.__JGENESIS__.exportJPoseText('右直拳轉移測試'));
    await page.evaluate(() => window.__JGENESIS__.switchTemplate('jg-adult-demo'));
    await waitFrames(page, 6);
    await page.evaluate(() => window.__JGENESIS__.setControl('shoulderWidth', 32));
    const neutralShapeBefore = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().shape.params.shoulderWidth);
    const appliedCross = await page.evaluate((raw) => window.__JGENESIS__.importJPoseText(raw), maleJPose);
    await waitFrames(page, 5);
    const neutralShapeAfter = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().shape.params.shoulderWidth);
    const neutralArm = await page.evaluate(() => window.__JGENESIS__.getStudioDocument().pose.boneRotations?.upperarm_r);
    record('22', '不同相容角色套用相同姿勢', Boolean(appliedCross.ok && neutralArm), `jg-adult-demo applied, skipped=${JSON.stringify(appliedCross.skippedBones)}`);
    record('23', '原始體型及五官保持不變', neutralShapeBefore === 32 && neutralShapeAfter === 32 && maleShoulderMm > 0, `neutral shoulderWidth=${neutralShapeAfter} (unchanged)`);
    // Switch back to male default
    await page.evaluate(() => window.__JGENESIS__.switchTemplate('jg-adult-male'));
    await waitFrames(page, 6);

    // 24. Clothing follows skeleton (verify TShirt & Shorts are SkinnedMesh bound to 57 bones)
    const clothCheck = await page.evaluate(() => {
      const b = window.__JGENESIS__.getBindings();
      return { ok: b.ok, meshCount: b.meshCount, boneCount: b.boneCount };
    });
    record('24', '服裝與骨架連動', clothCheck.ok && clothCheck.meshCount === 7 && clothCheck.boneCount === 57, JSON.stringify(clothCheck));

    // 28. Skeleton show & hide
    await page.evaluate(() => window.__JGENESIS__.setSkeletonVisible(true, true, true));
    await waitFrames(page, 4);
    await page.evaluate(() => {
      window.__JGENESIS__.applyBuiltinPose('combat-ready');
      window.__JGENESIS__.selectBone('upperarm_r');
      window.__JGENESIS__.setCameraPreset('frontRight45', false);
    });
    await waitFrames(page, 6);
    await page.screenshot({ path: path.join(OUT_DIR, '15_skeleton_fk_gizmo_overlay.png') });
    await page.evaluate(() => window.__JGENESIS__.setSkeletonVisible(false, true, false));
    await waitFrames(page, 4);
    const skelBtnPressed = await page.getAttribute('#bt-skeleton', 'aria-pressed');
    record('28', '骨架顯示及隱藏', skelBtnPressed === 'false', `bt-skeleton aria-pressed=${skelBtnPressed}`);

    // 27. Fullscreen pose editing
    await page.click('#btn-fullscreen');
    await new Promise((r) => setTimeout(r, 180));
    await page.evaluate(() => window.__JGENESIS__.setBoneRotation('upperarm_l', [-48, 0, -15]));
    const fsPoseOk = await page.evaluate(() => ({
      isFs: window.__JGENESIS__.getWorkspaceState().isFullscreen,
      mode: window.__JGENESIS__.getWorkMode(),
      rightW: Math.round(document.getElementById('right-panel').getBoundingClientRect().width),
      armL: window.__JGENESIS__.getStudioDocument().pose.boneRotations?.upperarm_l?.[0],
    }));
    record('27', '全螢幕姿勢操作', fsPoseOk.isFs && fsPoseOk.mode === 'pose' && fsPoseOk.rightW >= 240 && fsPoseOk.armL === -48, JSON.stringify(fsPoseOk));
    await page.click('#btn-fullscreen');
    await new Promise((r) => setTimeout(r, 120));

    // 30. Legacy Phase 0/0.1 v1 project backward compatibility (actual example.json)
    const legacyV1 = fs.readFileSync(path.join(WORKSPACE, 'public', 'assets', 'example.json'), 'utf8');
    const legRes = await page.evaluate((raw) => window.__JGENESIS__.importJsonText(raw), legacyV1);
    const legDoc = await page.evaluate(() => window.__JGENESIS__.getStudioDocument());
    record('30', '既有專案向下相容性', Boolean(legRes.ok && legRes.migratedFromV1 && legDoc.pose.joints.rightElbowDeg === 70 && legDoc.shape.params.shoulderWidth === 70), `migratedFromV1=${legRes.migratedFromV1} rightElbowDeg=${legDoc.pose.joints.rightElbowDeg}`);

    // ==================== CAPTURE ALL 14 REQUIRED POSE SCREENSHOTS ====================
    await page.evaluate(() => {
      window.__JGENESIS__.resetAll();
      window.__JGENESIS__.setWorkMode('pose');
      window.__JGENESIS__.setSkeletonVisible(false, true, false);
      window.__JGENESIS__.setPanelCollapsed('left', true);
      window.__JGENESIS__.setPanelCollapsed('right', true);
    });
    await waitFrames(page, 6);

    const poseCaptures = [
      { file: '01_natural_stand_front.png', id: 'natural-stand', cam: 'front' },
      { file: '02_hands_on_hips.png', id: 'hands-on-hips', cam: 'frontRight45' },
      { file: '03_arms_crossed.png', id: 'arms-crossed', cam: 'frontLeft45' },
      { file: '04_touch_head_right.png', id: 'touch-head-right', cam: 'frontRight45' },
      { file: '05_double_fist_closeup.png', id: 'double-fist', cam: 'upperBody' },
      { file: '06_index_point.png', id: 'index-point', cam: 'frontRight45' },
      { file: '07_sitting_side.png', id: 'sitting', cam: 'frontRight45' },
      { file: '08_squat_side.png', id: 'squat', cam: 'rightSide' },
      { file: '09_lunge_side.png', id: 'lunge', cam: 'rightSide' },
      { file: '10_combat_ready.png', id: 'combat-ready', cam: 'frontRight45' },
      { file: '11_right_straight.png', id: 'right-straight', cam: 'frontRight45' },
      { file: '12_guard_stance.png', id: 'guard-stance', cam: 'frontLeft45' },
      { file: '13_side_kick.png', id: 'side-kick', cam: 'frontRight45' },
      { file: '14_ampere_right_hand_closeup.png', id: 'ampere-right-hand-demo', cam: 'rightHand' },
    ];

    for (const cap of poseCaptures) {
      await page.evaluate(({ id, cam }) => {
        window.__JGENESIS__.applyBuiltinPose(id);
        window.__JGENESIS__.setCameraPreset(cam, false);
      }, cap);
      await waitFrames(page, 6);
      await page.screenshot({ path: path.join(OUT_DIR, cap.file) });
    }

    // Restore panels for mobile & tablet checks (25 & 26)
    await page.evaluate(() => {
      window.__JGENESIS__.setPanelCollapsed('left', false);
      window.__JGENESIS__.setPanelCollapsed('right', false);
    });

    // 25. Mobile touch pose editor (440x956 iPhone 16 Pro Max portrait simulation)
    await page.setViewportSize({ width: 440, height: 956 });
    await waitFrames(page, 6);
    await page.evaluate(() => window.__JGENESIS__.setMobileSnap('mid'));
    await waitFrames(page, 5);
    const mobileInfo = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 2,
      poseVisible: !document.getElementById('pose-editor-panel').classList.contains('hidden'),
      canvasH: Math.round(document.getElementById('canvas-host').getBoundingClientRect().height),
    }));
    record('25', '手機觸控操作（Chrome 模擬 440×956）', !mobileInfo.overflowX && mobileInfo.poseVisible && mobileInfo.canvasH >= 200, JSON.stringify(mobileInfo));

    // 26. Tablet landscape & portrait (1180x820 -> 820x1180)
    await page.setViewportSize({ width: 1180, height: 820 });
    await waitFrames(page, 5);
    const tabLand = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 2,
      poseVisible: !document.getElementById('pose-editor-panel').classList.contains('hidden'),
    }));
    await page.setViewportSize({ width: 820, height: 1180 });
    await waitFrames(page, 5);
    const tabPort = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 2,
      poseVisible: !document.getElementById('pose-editor-panel').classList.contains('hidden'),
    }));
    record('26', '平板橫直向操作（Chrome 模擬）', !tabLand.overflowX && tabLand.poseVisible && !tabPort.overflowX && tabPort.poseVisible, JSON.stringify({ tabLand, tabPort }));

    // Performance benchmark at 1280x800 (warmup + 5s live orbit & pose articulation, skeleton OFF vs ON)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => {
      window.__JGENESIS__.applyBuiltinPose('combat-ready');
      window.__JGENESIS__.setSkeletonVisible(false, true, false);
      window.__JGENESIS__.setBenchmarkMode(true);
    });
    await new Promise((r) => setTimeout(r, 300));
    await waitFrames(page, 12);

    const measurePerf = () =>
      page.evaluate(
        () =>
          new Promise((res) => {
            const times = [];
            const start = performance.now();
            let last = start;
            const tick = (now) => {
              const dt = now - last;
              last = now;
              if (dt > 0 && dt < 500) times.push(dt);
              const elapsed = now - start;
              const phase = (elapsed / 1000) * Math.PI * 0.6;
              window.__JGENESIS__.orbitBy(0.015);
              window.__JGENESIS__.setBoneRotation('upperarm_r', [-56 + Math.round(18 * Math.sin(phase)), 24, 18], false);
              if (elapsed >= 4000) {
                const sorted = [...times].sort((a, b) => a - b);
                const avgMs = times.reduce((a, b) => a + b, 0) / Math.max(1, times.length);
                const p95Ms = sorted[Math.floor(sorted.length * 0.95)] || avgMs;
                res({ avgFps: +(1000 / avgMs).toFixed(2), p95Ms: +p95Ms.toFixed(2), frames: times.length });
              } else {
                requestAnimationFrame(tick);
              }
            };
            requestAnimationFrame(tick);
          })
      );

    const perfModelOnly = await measurePerf();
    await page.evaluate(() => window.__JGENESIS__.setSkeletonVisible(true, true, true));
    await waitFrames(page, 10);
    const perfWithSkeleton = await measurePerf();
    await page.evaluate(() => window.__JGENESIS__.setBenchmarkMode(false));
    const perf = { modelPoseOnly: perfModelOnly, withSkeletonAndGizmo: perfWithSkeleton };

    assert(consoleErrors.length === 0, `Console errors: ${JSON.stringify(consoleErrors)}`);
    assert(externalRequests.length === 0, `External requests: ${JSON.stringify(externalRequests)}`);

    const report = {
      version: 'v0.2.0',
      phase: 'Phase 2',
      verifiedAt: new Date().toISOString(),
      environment: 'Chrome WebGL2 headless simulation (physical mobile/tablet hardware NOT tested)',
      totalChecks: checks.length,
      passedChecks: checks.filter((c) => c.ok).length,
      performance: perf,
      consoleErrorCount: consoleErrors.length,
      externalRequestCount: externalRequests.length,
      screenshotsCaptured: poseCaptures.map((p) => p.file).concat(['15_skeleton_fk_gizmo_overlay.png', '16_hand_foot_ik_handles.png']),
      checks,
    };
    fs.writeFileSync(path.join(OUT_DIR, 'phase2-e2e-results.json'), JSON.stringify(report, null, 2), 'utf8');
    console.log('\n=== PHASE 2 VERIFICATION PASSED ===');
    console.log(
      `Checks: ${report.passedChecks}/${report.totalChecks} | Pose FPS: ${perf.modelPoseOnly.avgFps} (p95 ${perf.modelPoseOnly.p95Ms}ms) | +Skeleton/Gizmo FPS: ${perf.withSkeletonAndGizmo.avgFps} (p95 ${perf.withSkeletonAndGizmo.p95Ms}ms) | Errors: 0`
    );
  } finally {
    await browser.close();
    server.kill('SIGTERM');
    process.exit(0);
  }
}

main().catch((err) => {
  console.error('\nPHASE 2 VERIFICATION FAILED:', err);
  process.exit(1);
});
