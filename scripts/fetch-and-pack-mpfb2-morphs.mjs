import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const COMMIT = '33c2ef9af463d4e3c245026dfb5e27902584102c';
const RAW_BASE = `https://raw.githubusercontent.com/makehumancommunity/mpfb2/${COMMIT}/src/mpfb/data/targets/`;
const TARGETS_ROOT = path.resolve('assets/source/mpfb2/targets');
const OUT_BIN = path.resolve('public/assets/jg-mpfb2-morphs.bin');
const OUT_JSON = path.resolve('public/assets/jg-mpfb2-morphs.json');

/**
 * Curated official CC0-1.0 MPFB2 anatomical morph groups.
 * Each logical morph key sums 1 or 2 (bilateral L+R) official MPFB2 .target.gz files.
 * Units in MPFB2 targets are decimeters (1 dm = 0.1 m); converted to meters (x0.1) and quantized to Int16 (1e-5 m = 0.01 mm precision).
 */
const MORPH_GROUPS = {
  // ===== 1. BODY COMPOSITION (4-corner Male & Female Muscle x Weight + Local Muscle/Fat) =====
  'macro-male-minM-minW': ['macrodetails/universal-male-young-minmuscle-minweight.target.gz'],
  'macro-male-minM-maxW': ['macrodetails/universal-male-young-minmuscle-maxweight.target.gz'],
  'macro-male-maxM-minW': ['macrodetails/universal-male-young-maxmuscle-minweight.target.gz'],
  'macro-male-maxM-maxW': ['macrodetails/universal-male-young-maxmuscle-maxweight.target.gz'],
  'macro-male-avg': ['macrodetails/universal-male-young-averagemuscle-averageweight.target.gz'],
  'macro-female-minM-minW': ['macrodetails/universal-female-young-minmuscle-minweight.target.gz'],
  'macro-female-minM-maxW': ['macrodetails/universal-female-young-minmuscle-maxweight.target.gz'],
  'macro-female-maxM-minW': ['macrodetails/universal-female-young-maxmuscle-minweight.target.gz'],
  'macro-female-maxM-maxW': ['macrodetails/universal-female-young-maxmuscle-maxweight.target.gz'],
  'macro-female-avg': ['macrodetails/universal-female-young-averagemuscle-averageweight.target.gz'],

  // ===== 2. TORSO, NECK, CHEST, BREAST, BACK, ABDOMEN, PELVIS, HIPS =====
  'neck-circ-incr': ['neck/measure-neck-circ-incr.target.gz'],
  'neck-circ-decr': ['neck/measure-neck-circ-decr.target.gz'],
  'neck-height-incr': ['neck/measure-neck-height-incr.target.gz'],
  'neck-height-decr': ['neck/measure-neck-height-decr.target.gz'],
  'chest-width-incr': ['torso/torso-scale-horiz-incr.target.gz'],
  'chest-width-decr': ['torso/torso-scale-horiz-decr.target.gz'],
  'chest-depth-incr': ['torso/torso-scale-depth-incr.target.gz'],
  'chest-depth-decr': ['torso/torso-scale-depth-decr.target.gz'],
  'torso-vert-incr': ['torso/torso-scale-vert-incr.target.gz'],
  'torso-vert-decr': ['torso/torso-scale-vert-decr.target.gz'],
  'torso-vshape-incr': ['torso/torso-vshape-incr.target.gz'],
  'torso-vshape-decr': ['torso/torso-vshape-decr.target.gz'],
  'pec-muscle-incr': ['torso/torso-muscle-pectoral-incr.target.gz'],
  'pec-muscle-decr': ['torso/torso-muscle-pectoral-decr.target.gz'],
  'dorsi-muscle-incr': ['torso/torso-muscle-dorsi-incr.target.gz'],
  'dorsi-muscle-decr': ['torso/torso-muscle-dorsi-decr.target.gz'],
  'waist-circ-incr': ['torso/measure-waist-circ-incr.target.gz'],
  'waist-circ-decr': ['torso/measure-waist-circ-decr.target.gz'],
  'hips-circ-incr': ['torso/measure-hips-circ-incr.target.gz'],
  'hips-circ-decr': ['torso/measure-hips-circ-decr.target.gz'],
  'bust-circ-incr': ['torso/measure-bust-circ-incr.target.gz'],
  'bust-circ-decr': ['torso/measure-bust-circ-decr.target.gz'],
  'stomach-tone-incr': ['stomach/stomach-tone-incr.target.gz'],
  'stomach-tone-decr': ['stomach/stomach-tone-decr.target.gz'],
  'stomach-protrude-incr': ['stomach/stomach-pregnant-incr.target.gz'],
  'pelvis-tone-incr': ['pelvis/pelvis-tone-incr.target.gz'],
  'pelvis-tone-decr': ['pelvis/pelvis-tone-decr.target.gz'],
  'hip-horiz-incr': ['hip/hip-scale-horiz-incr.target.gz'],
  'hip-horiz-decr': ['hip/hip-scale-horiz-decr.target.gz'],
  'hip-depth-incr': ['hip/hip-scale-depth-incr.target.gz'],
  'hip-depth-decr': ['hip/hip-scale-depth-decr.target.gz'],
  'buttocks-vol-incr': ['buttocks/buttocks-volume-incr.target.gz'],
  'buttocks-vol-decr': ['buttocks/buttocks-volume-decr.target.gz'],
  'breast-cup-incr': ['breast/female-young-averagemuscle-averageweight-maxcup-averagefirmness.target.gz'],
  'breast-cup-decr': ['breast/female-young-averagemuscle-averageweight-mincup-averagefirmness.target.gz'],
  'breast-firm-incr': ['breast/female-young-averagemuscle-averageweight-averagecup-maxfirmness.target.gz'],
  'breast-firm-decr': ['breast/female-young-averagemuscle-averageweight-averagecup-minfirmness.target.gz'],
  'breast-up': ['breast/breast-trans-up.target.gz'],
  'breast-down': ['breast/breast-trans-down.target.gz'],
  'breast-dist-incr': ['breast/breast-dist-incr.target.gz'],
  'breast-dist-decr': ['breast/breast-dist-decr.target.gz'],
  'breast-point-incr': ['breast/breast-point-incr.target.gz'],
  'breast-point-decr': ['breast/breast-point-decr.target.gz'],

  // ===== 3. ARMS, HANDS, LEGS, FEET (Bilateral L+R combined) =====
  'deltoid-muscle-incr': ['arms/l-upperarm-shoulder-muscle-incr.target.gz', 'arms/r-upperarm-shoulder-muscle-incr.target.gz'],
  'deltoid-muscle-decr': ['arms/l-upperarm-shoulder-muscle-decr.target.gz', 'arms/r-upperarm-shoulder-muscle-decr.target.gz'],
  'upperarm-muscle-incr': ['arms/l-upperarm-muscle-incr.target.gz', 'arms/r-upperarm-muscle-incr.target.gz'],
  'upperarm-muscle-decr': ['arms/l-upperarm-muscle-decr.target.gz', 'arms/r-upperarm-muscle-decr.target.gz'],
  'upperarm-fat-incr': ['arms/l-upperarm-fat-incr.target.gz', 'arms/r-upperarm-fat-incr.target.gz'],
  'upperarm-fat-decr': ['arms/l-upperarm-fat-decr.target.gz', 'arms/r-upperarm-fat-decr.target.gz'],
  'lowerarm-muscle-incr': ['arms/l-lowerarm-muscle-incr.target.gz', 'arms/r-lowerarm-muscle-incr.target.gz'],
  'lowerarm-muscle-decr': ['arms/l-lowerarm-muscle-decr.target.gz', 'arms/r-lowerarm-muscle-decr.target.gz'],
  'lowerarm-fat-incr': ['arms/l-lowerarm-fat-incr.target.gz', 'arms/r-lowerarm-fat-incr.target.gz'],
  'upperarm-len-incr': ['arms/measure-upperarm-length-incr.target.gz'],
  'upperarm-len-decr': ['arms/measure-upperarm-length-decr.target.gz'],
  'lowerarm-len-incr': ['arms/measure-lowerarm-length-incr.target.gz'],
  'lowerarm-len-decr': ['arms/measure-lowerarm-length-decr.target.gz'],
  'wrist-circ-incr': ['hands/measure-wrist-circ-incr.target.gz'],
  'wrist-circ-decr': ['hands/measure-wrist-circ-decr.target.gz'],
  'hand-scale-incr': ['hands/l-hand-scale-incr.target.gz', 'hands/r-hand-scale-incr.target.gz'],
  'hand-scale-decr': ['hands/l-hand-scale-decr.target.gz', 'hands/r-hand-scale-decr.target.gz'],
  'finger-len-incr': ['hands/l-hand-fingers-length-incr.target.gz', 'hands/r-hand-fingers-length-incr.target.gz'],
  'finger-len-decr': ['hands/l-hand-fingers-length-decr.target.gz', 'hands/r-hand-fingers-length-decr.target.gz'],
  'finger-diam-incr': ['hands/l-hand-fingers-diameter-incr.target.gz', 'hands/r-hand-fingers-diameter-incr.target.gz'],
  'finger-diam-decr': ['hands/l-hand-fingers-diameter-decr.target.gz', 'hands/r-hand-fingers-diameter-decr.target.gz'],
  'thigh-muscle-incr': ['legs/l-upperleg-muscle-incr.target.gz', 'legs/r-upperleg-muscle-incr.target.gz'],
  'thigh-muscle-decr': ['legs/l-upperleg-muscle-decr.target.gz', 'legs/r-upperleg-muscle-decr.target.gz'],
  'thigh-fat-incr': ['legs/l-upperleg-fat-incr.target.gz', 'legs/r-upperleg-fat-incr.target.gz'],
  'thigh-circ-incr': ['legs/measure-thigh-circ-incr.target.gz'],
  'thigh-circ-decr': ['legs/measure-thigh-circ-decr.target.gz'],
  'thigh-len-incr': ['legs/measure-upperleg-height-incr.target.gz'],
  'thigh-len-decr': ['legs/measure-upperleg-height-decr.target.gz'],
  'calf-muscle-incr': ['legs/l-lowerleg-muscle-incr.target.gz', 'legs/r-lowerleg-muscle-incr.target.gz'],
  'calf-muscle-decr': ['legs/l-lowerleg-muscle-decr.target.gz', 'legs/r-lowerleg-muscle-decr.target.gz'],
  'calf-circ-incr': ['legs/measure-calf-circ-incr.target.gz'],
  'calf-circ-decr': ['legs/measure-calf-circ-decr.target.gz'],
  'calf-len-incr': ['legs/measure-lowerleg-height-incr.target.gz'],
  'calf-len-decr': ['legs/measure-lowerleg-height-decr.target.gz'],
  'ankle-circ-incr': ['feet/measure-ankle-circ-incr.target.gz'],
  'ankle-circ-decr': ['feet/measure-ankle-circ-decr.target.gz'],
  'foot-scale-incr': ['feet/l-foot-scale-incr.target.gz', 'feet/r-foot-scale-incr.target.gz'],
  'foot-scale-decr': ['feet/l-foot-scale-decr.target.gz', 'feet/r-foot-scale-decr.target.gz'],
  'foot-depth-incr': ['feet/l-foot-scale-depth-incr.target.gz', 'feet/r-foot-scale-depth-incr.target.gz'],
  'foot-depth-decr': ['feet/l-foot-scale-depth-decr.target.gz', 'feet/r-foot-scale-depth-decr.target.gz'],
  'foot-horiz-incr': ['feet/l-foot-scale-horiz-incr.target.gz', 'feet/r-foot-scale-horiz-incr.target.gz'],
  'foot-horiz-decr': ['feet/l-foot-scale-horiz-decr.target.gz', 'feet/r-foot-scale-horiz-decr.target.gz'],

  // ===== 4. HEAD, FACE, FOREHEAD, CHEEKS, JAW, CHIN =====
  'head-oval': ['head/head-oval.target.gz'],
  'head-square': ['head/head-square.target.gz'],
  'head-round': ['head/head-round.target.gz'],
  'head-diamond': ['head/head-diamond.target.gz'],
  'head-invtri': ['head/head-invertedtriangular.target.gz'],
  'head-horiz-incr': ['head/head-scale-horiz-incr.target.gz'],
  'head-horiz-decr': ['head/head-scale-horiz-decr.target.gz'],
  'head-vert-incr': ['head/head-scale-vert-incr.target.gz'],
  'head-vert-decr': ['head/head-scale-vert-decr.target.gz'],
  'head-depth-incr': ['head/head-scale-depth-incr.target.gz'],
  'head-depth-decr': ['head/head-scale-depth-decr.target.gz'],
  'head-fat-incr': ['head/head-fat-incr.target.gz'],
  'head-fat-decr': ['head/head-fat-decr.target.gz'],
  'forehead-vert-incr': ['forehead/forehead-scale-vert-incr.target.gz'],
  'forehead-vert-decr': ['forehead/forehead-scale-vert-decr.target.gz'],
  'forehead-fwd': ['forehead/forehead-trans-forward.target.gz'],
  'forehead-back': ['forehead/forehead-trans-backward.target.gz'],
  'cheek-bones-incr': ['cheek/l-cheek-bones-incr.target.gz', 'cheek/r-cheek-bones-incr.target.gz'],
  'cheek-bones-decr': ['cheek/l-cheek-bones-decr.target.gz', 'cheek/r-cheek-bones-decr.target.gz'],
  'cheek-up': ['cheek/l-cheek-trans-up.target.gz', 'cheek/r-cheek-trans-up.target.gz'],
  'cheek-down': ['cheek/l-cheek-trans-down.target.gz', 'cheek/r-cheek-trans-down.target.gz'],
  'cheek-vol-incr': ['cheek/l-cheek-volume-incr.target.gz', 'cheek/r-cheek-volume-incr.target.gz'],
  'cheek-vol-decr': ['cheek/l-cheek-volume-decr.target.gz', 'cheek/r-cheek-volume-decr.target.gz'],
  'cheek-inner-decr': ['cheek/l-cheek-inner-decr.target.gz', 'cheek/r-cheek-inner-decr.target.gz'],
  'jaw-bones-incr': ['chin/chin-bones-incr.target.gz'],
  'jaw-bones-decr': ['chin/chin-bones-decr.target.gz'],
  'jaw-drop-incr': ['chin/chin-jaw-drop-incr.target.gz'],
  'jaw-drop-decr': ['chin/chin-jaw-drop-decr.target.gz'],
  'chin-height-incr': ['chin/chin-height-incr.target.gz'],
  'chin-height-decr': ['chin/chin-height-decr.target.gz'],
  'chin-width-incr': ['chin/chin-width-incr.target.gz'],
  'chin-width-decr': ['chin/chin-width-decr.target.gz'],
  'chin-prom-incr': ['chin/chin-prominent-incr.target.gz'],
  'chin-prom-decr': ['chin/chin-prominent-decr.target.gz'],

  // ===== 5. EYES, EYELIDS, EYEBROWS =====
  'eye-scale-incr': ['eyes/l-eye-scale-incr.target.gz', 'eyes/r-eye-scale-incr.target.gz'],
  'eye-scale-decr': ['eyes/l-eye-scale-decr.target.gz', 'eyes/r-eye-scale-decr.target.gz'],
  'eye-height-incr': ['eyes/l-eye-height2-incr.target.gz', 'eyes/r-eye-height2-incr.target.gz'],
  'eye-height-decr': ['eyes/l-eye-height2-decr.target.gz', 'eyes/r-eye-height2-decr.target.gz'],
  'eye-corner-up': ['eyes/l-eye-corner2-up.target.gz', 'eyes/r-eye-corner2-up.target.gz'],
  'eye-corner-down': ['eyes/l-eye-corner2-down.target.gz', 'eyes/r-eye-corner2-down.target.gz'],
  'eye-socket-in': ['eyes/l-eye-push1-in.target.gz', 'eyes/r-eye-push1-in.target.gz'],
  'eye-socket-out': ['eyes/l-eye-push1-out.target.gz', 'eyes/r-eye-push1-out.target.gz'],
  'eyefold-up': ['eyes/l-eye-eyefold-up.target.gz', 'eyes/r-eye-eyefold-up.target.gz'],
  'eyefold-down': ['eyes/l-eye-eyefold-down.target.gz', 'eyes/r-eye-eyefold-down.target.gz'],
  'eyefold-concave': ['eyes/l-eye-eyefold-concave.target.gz', 'eyes/r-eye-eyefold-concave.target.gz'],
  'eyefold-convex': ['eyes/l-eye-eyefold-convex.target.gz', 'eyes/r-eye-eyefold-convex.target.gz'],
  'eyebrow-fwd': ['eyebrows/eyebrows-trans-forward.target.gz'],
  'eyebrow-down': ['eyebrows/eyebrows-trans-down.target.gz'],
  'eyebrow-up': ['eyebrows/eyebrows-trans-up.target.gz'],
  'eyebrow-angle-up': ['eyebrows/eyebrows-angle-up.target.gz'],
  'eyebrow-angle-down': ['eyebrows/eyebrows-angle-down.target.gz'],

  // ===== 6. NOSE =====
  'nose-horiz-incr': ['nose/nose-scale-horiz-incr.target.gz'],
  'nose-horiz-decr': ['nose/nose-scale-horiz-decr.target.gz'],
  'nose-vert-incr': ['nose/nose-scale-vert-incr.target.gz'],
  'nose-vert-decr': ['nose/nose-scale-vert-decr.target.gz'],
  'nose-up': ['nose/nose-trans-up.target.gz'],
  'nose-down': ['nose/nose-trans-down.target.gz'],
  'nose-bridge-incr': ['nose/nose-greek-incr.target.gz'],
  'nose-bridge-decr': ['nose/nose-greek-decr.target.gz'],
  'nose-width1-incr': ['nose/nose-width1-incr.target.gz'],
  'nose-width1-decr': ['nose/nose-width1-decr.target.gz'],
  'nose-wing-incr': ['nose/nose-flaring-incr.target.gz'],
  'nose-wing-decr': ['nose/nose-flaring-decr.target.gz'],
  'nose-nostril-incr': ['nose/nose-nostrils-width-incr.target.gz'],
  'nose-nostril-decr': ['nose/nose-nostrils-width-decr.target.gz'],
  'nose-point-up': ['nose/nose-point-up.target.gz'],
  'nose-point-down': ['nose/nose-point-down.target.gz'],

  // ===== 7. MOUTH, LIPS, PHILTRUM =====
  'mouth-horiz-incr': ['mouth/mouth-scale-horiz-incr.target.gz'],
  'mouth-horiz-decr': ['mouth/mouth-scale-horiz-decr.target.gz'],
  'mouth-up': ['mouth/mouth-trans-up.target.gz'],
  'mouth-down': ['mouth/mouth-trans-down.target.gz'],
  'mouth-fwd': ['mouth/mouth-trans-forward.target.gz'],
  'mouth-back': ['mouth/mouth-trans-backward.target.gz'],
  'upperlip-vol-incr': ['mouth/mouth-upperlip-volume-incr.target.gz'],
  'upperlip-vol-decr': ['mouth/mouth-upperlip-volume-decr.target.gz'],
  'lowerlip-vol-incr': ['mouth/mouth-lowerlip-volume-incr.target.gz'],
  'lowerlip-vol-decr': ['mouth/mouth-lowerlip-volume-decr.target.gz'],
  'mouth-angle-up': ['mouth/mouth-angles-up.target.gz'],
  'mouth-angle-down': ['mouth/mouth-angles-down.target.gz'],
  'mouth-cupid-incr': ['mouth/mouth-cupidsbow-incr.target.gz'],
  'mouth-philtrum-incr': ['mouth/mouth-philtrum-volume-incr.target.gz'],

  // ===== 8. EARS =====
  'ear-scale-incr': ['ears/l-ear-scale-incr.target.gz', 'ears/r-ear-scale-incr.target.gz'],
  'ear-scale-decr': ['ears/l-ear-scale-decr.target.gz', 'ears/r-ear-scale-decr.target.gz'],
  'ear-up': ['ears/l-ear-trans-up.target.gz', 'ears/r-ear-trans-up.target.gz'],
  'ear-down': ['ears/l-ear-trans-down.target.gz', 'ears/r-ear-trans-down.target.gz'],
  'ear-rot-fwd': ['ears/l-ear-rot-forward.target.gz', 'ears/r-ear-rot-forward.target.gz'],
  'ear-rot-back': ['ears/l-ear-rot-backward.target.gz', 'ears/r-ear-rot-backward.target.gz'],
  'ear-lobe-incr': ['ears/l-ear-lobe-incr.target.gz', 'ears/r-ear-lobe-incr.target.gz'],
  'ear-lobe-decr': ['ears/l-ear-lobe-decr.target.gz', 'ears/r-ear-lobe-decr.target.gz'],
  'ear-flap-incr': ['ears/l-ear-flap-incr.target.gz', 'ears/r-ear-flap-incr.target.gz'],
  'ear-flap-decr': ['ears/l-ear-flap-decr.target.gz', 'ears/r-ear-flap-decr.target.gz'],
};

async function ensureDownloaded(relPath) {
  const localPath = path.join(TARGETS_ROOT, relPath);
  if (fs.existsSync(localPath) && fs.statSync(localPath).size > 20) return localPath;
  fs.mkdirSync(path.dirname(localPath), { recursive: true });
  const url = RAW_BASE + relPath;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(localPath, buf);
  return localPath;
}

function parseTargetGz(gzPath) {
  const txt = zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf8');
  const map = new Map();
  for (const line of txt.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const parts = t.split(/\s+/);
    if (parts.length < 4) continue;
    const vi = parseInt(parts[0], 10);
    // MPFB2 targets are in decimeters -> convert to meters (* 0.1)
    const dx = parseFloat(parts[1]) * 0.1;
    const dy = parseFloat(parts[2]) * 0.1;
    const dz = parseFloat(parts[3]) * 0.1;
    if (Number.isFinite(vi) && Number.isFinite(dx) && Number.isFinite(dy) && Number.isFinite(dz)) {
      map.set(vi, [dx, dy, dz]);
    }
  }
  return map;
}

async function main() {
  const uniqueFiles = new Set();
  for (const files of Object.values(MORPH_GROUPS)) {
    for (const f of files) uniqueFiles.add(f);
  }
  const allFiles = [...uniqueFiles];
  console.log(`[pack-morphs] Ensuring ${allFiles.length} official CC0-1.0 MPFB2 targets...`);

  // Download with clean concurrency 12
  let done = 0;
  const queue = [...allFiles];
  async function worker() {
    while (queue.length > 0) {
      const f = queue.shift();
      await ensureDownloaded(f);
      done++;
      if (done % 30 === 0 || done === allFiles.length) {
        console.log(`[pack-morphs] Downloaded/verified ${done}/${allFiles.length}`);
      }
    }
  }
  await Promise.all(Array.from({ length: 12 }, () => worker()));

  // Pack into compact Int16 sparse binary (8 bytes per entry: Uint16 vi, Int16 dx, Int16 dy, Int16 dz)
  // Scale: 1 unit = 1e-5 m = 0.01 mm (max range ±0.32767 m = ±32.7 cm per target!)
  const SCALE = 1e-5;
  const INV_SCALE = 1 / SCALE;
  const chunks = [];
  let byteOffset = 0;
  const index = {
    version: 1,
    sourceCommit: COMMIT,
    license: 'CC0-1.0',
    scaleMetersPerUnit: SCALE,
    morphCount: 0,
    sourceFileCount: allFiles.length,
    morphs: {},
  };

  for (const [key, files] of Object.entries(MORPH_GROUPS)) {
    const merged = new Map();
    for (const f of files) {
      const m = parseTargetGz(path.join(TARGETS_ROOT, f));
      for (const [vi, d] of m.entries()) {
        const prev = merged.get(vi);
        if (prev) {
          prev[0] += d[0];
          prev[1] += d[1];
          prev[2] += d[2];
        } else {
          merged.set(vi, [d[0], d[1], d[2]]);
        }
      }
    }
    // Filter micro-noise < 0.04 mm to keep pack lean & super fast at runtime!
    const entries = [];
    for (const [vi, d] of merged.entries()) {
      if (Math.abs(d[0]) < 4e-5 && Math.abs(d[1]) < 4e-5 && Math.abs(d[2]) < 4e-5) continue;
      if (vi >= 65535) continue;
      entries.push([vi, d[0], d[1], d[2]]);
    }
    entries.sort((a, b) => a[0] - b[0]);

    const buf = Buffer.allocUnsafe(entries.length * 8);
    for (let i = 0; i < entries.length; i++) {
      const [vi, dx, dy, dz] = entries[i];
      const off = i * 8;
      buf.writeUInt16LE(vi, off);
      buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(dx * INV_SCALE))), off + 2);
      buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(dy * INV_SCALE))), off + 4);
      buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(dz * INV_SCALE))), off + 6);
    }
    index.morphs[key] = { byteOffset, count: entries.length };
    chunks.push(buf);
    byteOffset += buf.length;
  }

  index.morphCount = Object.keys(index.morphs).length;
  const fullBin = Buffer.concat(chunks);
  fs.mkdirSync(path.dirname(OUT_BIN), { recursive: true });
  fs.writeFileSync(OUT_BIN, fullBin);
  fs.writeFileSync(OUT_JSON, JSON.stringify(index, null, 2) + '\n');
  console.log(
    `[pack-morphs] Packed ${index.morphCount} anatomical morphs from ${allFiles.length} official CC0 MPFB2 targets -> ${(fullBin.length / 1024 / 1024).toFixed(2)} MB (${OUT_BIN})`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
