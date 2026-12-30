import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { computeMorphTargetWeights, POSE_KEYS } from './projectSchema';
import { computeModelMeasurementsMm } from './measurements';
import { ANATOMY_NODES, classifyHitToAnatomicalPart } from './anatomyMap';
import { solveTwoBoneIkChain, type IkChainBones } from './ikSolver';
import {
  buildHandFrameGeometry,
  evaluateHandCollisionMetrics,
  resolveHandCollisions,
  type HandCollisionMetrics,
  type HandSide,
} from './handSolver';
import { clampJointEulerDeg, jointDegToQuaternion } from './rigSchema';
import { ParametricSculptEngine } from './parametricSculpt';
import { createDefaultAppearance } from './sculptSchema';
import { resolveAssetUrl } from './templates';
import type {
  AnatomicalPartId,
  AppearanceSettings,
  BindingValidationResult,
  GarmentDisplayMode,
  IkChainId,
  LegacyProjectV1,
  MeasurementsMm,
  RenderOptions,
  RenderStyle,
  StudioProjectDocument,
  TemplateManifest,
} from './types';

interface MaterialPair {
  toon3: THREE.Material;
  clay: THREE.Material;
}

export interface PartPickResult {
  partId: AnatomicalPartId;
  meshName: string;
  dominantBone: string;
  hitPoint: THREE.Vector3;
}

export interface PartFocusInfo {
  partId: AnatomicalPartId;
  target: THREE.Vector3;
  distance: number;
  viewAngles?: { azDeg: number; elDeg: number };
}

const OUTLINE_EXCLUDED_MESHES = new Set(['Eyes', 'Eyelashes', 'MouthInterior']);

function createThreeStepGradientMap(): THREE.DataTexture {
  const bands = new Uint8Array([
    88, 88, 88, 255,
    176, 176, 176, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(bands, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function attachToonCelEnhancements(
  mat: THREE.MeshToonMaterial,
  rimColor: THREE.Color,
  rimStrength: number | { value: number },
  hairSpecStrength: number
): void {
  const rimUniform = typeof rimStrength === 'number' ? { value: rimStrength } : rimStrength;
  mat.customProgramCacheKey = () =>
    `jg-toon-rim-dyn-hair-${hairSpecStrength.toFixed(2)}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimColor };
    shader.uniforms.uRimStrength = rimUniform;
    shader.uniforms.uHairSpecStrength = { value: hairSpecStrength };
    shader.fragmentShader =
      'uniform vec3 uRimColor;\nuniform float uRimStrength;\nuniform float uHairSpecStrength;\n' +
      shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      if ( uRimStrength > 0.0 || uHairSpecStrength > 0.0 ) {
        vec3 nView = normalize( vNormal );
        vec3 vDir = normalize( vViewPosition );
        float fresnel = 1.0 - clamp( dot( nView, vDir ), 0.0, 1.0 );
        float rimMask = smoothstep( 0.62, 0.74, fresnel ) * smoothstep( -0.25, 0.55, nView.y + 0.30 );
        outgoingLight += uRimColor * rimMask * uRimStrength;
        if ( uHairSpecStrength > 0.0 ) {
          vec3 lDir = normalize( vec3( 0.55, 0.62, 0.55 ) );
          vec3 hDir = normalize( lDir + vDir );
          float specBand = smoothstep( 0.86, 0.92, pow( max( dot( nView, hDir ), 0.0 ), 28.0 ) );
          float ridgeBias = smoothstep( 0.96, 0.72, abs( nView.y ) );
          outgoingLight += vec3( 0.32, 0.38, 0.48 ) * specBand * ridgeBias * uHairSpecStrength;
        }
      }
      #include <opaque_fragment>
      `
    );
  };
}

function createOutlineMaterial(thicknessUniform: { value: number }): THREE.MeshNormalMaterial {
  const mat = new THREE.MeshNormalMaterial({
    side: THREE.BackSide,
    depthWrite: true,
  });
  mat.customProgramCacheKey = () => 'jg-fast-inverted-hull-outline-v3';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uOutlineThickness = thicknessUniform;
    shader.vertexShader = 'uniform float uOutlineThickness;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <morphtarget_vertex>',
      `#include <morphtarget_vertex>
      transformed += normalize( objectNormal ) * uOutlineThickness;`
    );
    shader.fragmentShader = 'void main() {\n  gl_FragColor = vec4( 0.055, 0.068, 0.095, 1.0 );\n}\n';
  };
  return mat;
}

/**
 * Non-destructive 3D anatomical selection halo (Champagne Gold + Tech Blue reticle).
 * Never alters any mesh material on the character!
 */
function createSelectionIndicator(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'JG_SelectionIndicator';
  group.visible = false;

  const outerGeo = new THREE.RingGeometry(0.055, 0.064, 32);
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0xd4a853, // Champagne gold accent
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
    depthTest: false,
    depthWrite: false,
  });
  const outerRing = new THREE.Mesh(outerGeo, outerMat);
  outerRing.renderOrder = 999;

  const innerGeo = new THREE.RingGeometry(0.036, 0.041, 24);
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0x3b82f6, // Tech blue secondary ring
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
    depthTest: false,
    depthWrite: false,
  });
  const innerRing = new THREE.Mesh(innerGeo, innerMat);
  innerRing.renderOrder = 999;

  const dotGeo = new THREE.CircleGeometry(0.008, 16);
  const dotMat = new THREE.MeshBasicMaterial({
    color: 0xfef3c7,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    depthWrite: false,
  });
  const dot = new THREE.Mesh(dotGeo, dotMat);
  dot.renderOrder = 1000;

  group.add(outerRing, innerRing, dot);
  return group;
}

export class HumanPrototypeController {
  readonly manifest: TemplateManifest;
  readonly root: THREE.Group;
  readonly meshesByName = new Map<string, THREE.SkinnedMesh>();
  readonly bonesByName = new Map<string, THREE.Bone>();
  readonly bindings: BindingValidationResult;

  private readonly gradientMap: THREE.DataTexture;
  private readonly materialPairs = new Map<string, MaterialPair>();
  private readonly outlineMeshes: THREE.SkinnedMesh[] = [];
  private readonly pickableMeshes: THREE.SkinnedMesh[] = [];
  private readonly outlineUniform = { value: 0.0021 };
  private readonly outlineMat: THREE.MeshNormalMaterial;
  private readonly selectionIndicator: THREE.Group;
  private readonly skeletons: THREE.Skeleton[] = [];
  private readonly tmpAxis = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpVec = new THREE.Vector3();
  private currentStyle: RenderStyle = 'toon3';
  private selectedPart: AnatomicalPartId | null = null;
  private renderOptions: RenderOptions = {
    outlineEnabled: true,
    outlineThickness: 1.4,
    wireframe: false,
  };
  private lastJointMorphKey = '';
  private readonly morphedBoneRestPos = new Map<string, THREE.Vector3>();
  private readonly ikChains = new Map<IkChainId, IkChainBones>();
  private restFootY = 0.072;
  private leftFootSoleVerts: number[] = [];
  private rightFootSoleVerts: number[] = [];
  private lastResolvedBoneRotations: Record<string, [number, number, number]> = {};
  // Phase 3 Parametric Sculpt Engine, Garment Modes & Decoupled Skin/Appearance state
  private readonly sculptEngine: ParametricSculptEngine;
  private livePalmThicknessScale = 1.0;
  private sculptedRestLocalPos: Record<string, [number, number, number]> = {};
  private garmentIndexCache = new Map<GarmentDisplayMode, THREE.BufferAttribute>();
  private currentGarmentMode: GarmentDisplayMode = 'athleticTee';
  private origBodyColors: Float32Array | null = null;
  private bodyEyebrowMask: Uint8Array | null = null;
  private origHairColors: Float32Array | null = null;
  private lastAppearanceSig = '';
  private proceduralEyeTex: THREE.CanvasTexture | null = null;
  private bodyRimStrengthUniform = { value: 0.24 };
  private currentHeightMeters: number;

  private constructor(
    manifest: TemplateManifest,
    root: THREE.Group,
    gradientMap: THREE.DataTexture
  ) {
    this.manifest = manifest;
    this.root = root;
    this.gradientMap = gradientMap;
    this.outlineMat = createOutlineMaterial(this.outlineUniform);
    this.selectionIndicator = createSelectionIndicator();

    const skeletonSet = new Set<THREE.Skeleton>();
    root.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        const sm = obj as THREE.SkinnedMesh;
        sm.frustumCulled = false;
        sm.castShadow = true;
        sm.receiveShadow = true;
        this.meshesByName.set(sm.name, sm);
        this.pickableMeshes.push(sm);
        if (sm.skeleton) {
          skeletonSet.add(sm.skeleton);
          for (const b of sm.skeleton.bones) {
            this.bonesByName.set(b.name, b);
          }
        }
      } else if ((obj as THREE.Bone).isBone) {
        this.bonesByName.set(obj.name, obj as THREE.Bone);
      }
    });
    this.skeletons = [...skeletonSet];
    this.currentHeightMeters = manifest.heightMeters;
    this.root.add(this.selectionIndicator);
    this.bindings = this.validateBindings();
    this.sculptEngine = new ParametricSculptEngine(manifest, this.meshesByName, this.bonesByName, this.root);
    this.setupMaterials();
    this.setupOutlines();
    this.setupGarmentDisplayModes();
    this.cacheAppearanceBaselines();
    this.setupIkChains();
    this.indexFootSoleVertices();
    this.setRenderOptions(this.renderOptions);
  }

  private setupGarmentDisplayModes(): void {
    const tshirt = this.meshesByName.get('TShirt');
    if (!tshirt || !tshirt.geometry.index) return;
    const origIndex = tshirt.geometry.index;
    const pos = tshirt.geometry.getAttribute('position');
    if (!pos) return;
    this.garmentIndexCache.set('athleticTee', origIndex);

    // Measure garment shoulder & torso landmarks from rest pose
    const shL = this.bonesByName.get('upperarm_l');
    const sp2 = this.bonesByName.get('spine_02');
    const shX = shL ? Math.abs(shL.getWorldPosition(this.tmpVec).x) : 0.19;
    const waistY = sp2 ? sp2.getWorldPosition(this.tmpVec).y : this.manifest.heightMeters * 0.62;
    const tankCutX = shX * 0.90;
    const cropCutY = waistY + this.manifest.heightMeters * 0.065;

    const tankIndices: number[] = [];
    const baseSportIndices: number[] = [];
    const arr = origIndex.array;
    for (let i = 0; i < arr.length; i += 3) {
      const a = arr[i];
      const b = arr[i + 1];
      const c = arr[i + 2];
      const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
      const cy = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
      const inTank = Math.abs(cx) <= tankCutX;
      if (inTank) {
        tankIndices.push(a, b, c);
        if (cy >= cropCutY) {
          baseSportIndices.push(a, b, c);
        }
      }
    }
    if (tankIndices.length > 300) {
      this.garmentIndexCache.set('fittedTank', new THREE.Uint32BufferAttribute(tankIndices, 1));
    }
    if (baseSportIndices.length > 200) {
      this.garmentIndexCache.set('baseSport', new THREE.Uint32BufferAttribute(baseSportIndices, 1));
    }
  }

  private setGarmentDisplayMode(mode: GarmentDisplayMode): void {
    if (mode === this.currentGarmentMode) return;
    const tshirt = this.meshesByName.get('TShirt');
    if (!tshirt) return;
    const attr = this.garmentIndexCache.get(mode) ?? this.garmentIndexCache.get('athleticTee');
    if (!attr) return;
    tshirt.geometry.setIndex(attr);
    this.currentGarmentMode = mode;
  }

  private cacheAppearanceBaselines(): void {
    const body = this.meshesByName.get(this.manifest.landmarks.bodyMesh);
    if (body) {
      const col = body.geometry.getAttribute('color');
      const pos = body.geometry.getAttribute('position');
      if (col && pos) {
        const arr = new Float32Array(col.count * 3);
        const browMask = new Uint8Array(col.count);
        // Estimate eye height to separate eyebrow vertices cleanly from skin vertices
        const eyes = this.meshesByName.get(this.manifest.landmarks.eyesMesh);
        let eyeY = this.manifest.heightMeters * 0.935;
        let eyeZ = 0.10;
        if (eyes && this.manifest.landmarks.leftEyeVertices.length > 0) {
          const ep = eyes.geometry.getAttribute('position');
          const vi = this.manifest.landmarks.leftEyeVertices[0];
          eyeY = ep.getY(vi);
          eyeZ = ep.getZ(vi);
        }
        for (let i = 0; i < col.count; i++) {
          const r = col.getX(i);
          const g = col.getY(i);
          const b = col.getZ(i);
          arr[i * 3] = r;
          arr[i * 3 + 1] = g;
          arr[i * 3 + 2] = b;
          const vx = pos.getX(i);
          const vy = pos.getY(i);
          const vz = pos.getZ(i);
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (
            vy > eyeY + 0.008 &&
            vy < eyeY + 0.036 &&
            Math.abs(vx) > 0.007 &&
            Math.abs(vx) < 0.062 &&
            vz > eyeZ - 0.015 &&
            lum < 0.34
          ) {
            browMask[i] = 1;
          }
        }
        this.origBodyColors = arr;
        this.bodyEyebrowMask = browMask;
      }
    }

    const hair = this.meshesByName.get('Hair');
    if (hair) {
      const col = hair.geometry.getAttribute('color');
      if (col) {
        const arr = new Float32Array(col.count * 3);
        for (let i = 0; i < col.count; i++) {
          arr[i * 3] = col.getX(i);
          arr[i * 3 + 1] = col.getY(i);
          arr[i * 3 + 2] = col.getZ(i);
        }
        this.origHairColors = arr;
      }
    }
  }

  private buildIrisTexture(irisHex: string, irisSizeParam: number): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Clean sclera base
    const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 128);
    grad.addColorStop(0, '#f4f2ee');
    grad.addColorStop(0.75, '#e8e4de');
    grad.addColorStop(1, '#cfc5be');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    const irisRadius = 38 * (0.76 + (Math.max(0, Math.min(100, irisSizeParam)) / 100) * 0.48);
    const irisCol = new THREE.Color(irisHex);
    const darkRing = irisCol.clone().multiplyScalar(0.45);
    const lightRing = irisCol.clone().offsetHSL(0, 0.05, 0.16);

    // Outer limbal ring & radial iris gradient
    const ig = ctx.createRadialGradient(128, 128, irisRadius * 0.25, 128, 128, irisRadius);
    ig.addColorStop(0, `#${lightRing.getHexString()}`);
    ig.addColorStop(0.68, `#${irisCol.getHexString()}`);
    ig.addColorStop(0.92, `#${darkRing.getHexString()}`);
    ig.addColorStop(1, '#1a191c');
    ctx.beginPath();
    ctx.arc(128, 128, irisRadius, 0, Math.PI * 2);
    ctx.fillStyle = ig;
    ctx.fill();

    // Pupil
    ctx.beginPath();
    ctx.arc(128, 128, irisRadius * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = '#0c0d10';
    ctx.fill();

    // Subtle crisp catchlight
    ctx.beginPath();
    ctx.arc(128 - irisRadius * 0.26, 128 - irisRadius * 0.26, irisRadius * 0.14, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.fill();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * Applies Phase 3.2 Basic Skin, Hair, Eyebrow, Iris & Garment Display Mode cleanly.
   * Strictly decoupled from TShirt & Shorts colors and from geometric shape/pose!
   */
  applyAppearance(appearance: AppearanceSettings | undefined, irisSizeParam = 50): void {
    const app = appearance ?? createDefaultAppearance(this.manifest.genderPreset);
    this.setGarmentDisplayMode(app.garmentMode ?? 'athleticTee');

    const sig = `${app.skinHex}|${app.skinHueShift}|${app.skinSaturation}|${app.skinLightness}|${app.skinRoughness}|${app.skinGloss}|${app.hairColor}|${app.eyebrowColor}|${app.irisColor}|${Math.round(irisSizeParam)}`;
    if (sig === this.lastAppearanceSig) return;
    this.lastAppearanceSig = sig;

    // 1. Skin & Eyebrows on Body mesh (never touches TShirt/Shorts!)
    const body = this.meshesByName.get(this.manifest.landmarks.bodyMesh);
    if (body && this.origBodyColors && this.bodyEyebrowMask) {
      const targetSkin = new THREE.Color(app.skinHex);
      const hsl = { h: 0, s: 0, l: 0 };
      targetSkin.getHSL(hsl);
      targetSkin.setHSL(
        (hsl.h + app.skinHueShift / 360 + 1) % 1,
        Math.max(0.02, Math.min(0.95, hsl.s + app.skinSaturation / 100)),
        Math.max(0.08, Math.min(0.92, hsl.l + app.skinLightness / 100))
      );

      // Reference neutral skin tone of original prototype vertex colors so subtle anatomical AO shading is preserved!
      const defaultApp = createDefaultAppearance(this.manifest.genderPreset);
      const baseRef = new THREE.Color(defaultApp.skinHex);
      const rMul = targetSkin.r / Math.max(0.06, baseRef.r);
      const gMul = targetSkin.g / Math.max(0.06, baseRef.g);
      const bMul = targetSkin.b / Math.max(0.06, baseRef.b);

      const browCol = new THREE.Color(app.eyebrowColor);
      const colAttr = body.geometry.getAttribute('color') as THREE.BufferAttribute;
      const orig = this.origBodyColors;
      const mask = this.bodyEyebrowMask;
      for (let i = 0; i < colAttr.count; i++) {
        if (mask[i] === 1) {
          colAttr.setXYZ(i, browCol.r, browCol.g, browCol.b);
        } else {
          colAttr.setXYZ(
            i,
            Math.min(1, orig[i * 3] * rMul),
            Math.min(1, orig[i * 3 + 1] * gMul),
            Math.min(1, orig[i * 3 + 2] * bMul)
          );
        }
      }
      colAttr.needsUpdate = true;

      // Subtle gloss / roughness rim intensity on Body toon material
      const glossBoost = ((app.skinGloss - 22) / 100) * 0.24 - ((app.skinRoughness - 68) / 100) * 0.14;
      this.bodyRimStrengthUniform.value = Math.max(0.08, Math.min(0.55, 0.24 + glossBoost));
    }

    // 2. Hair Color (Hair mesh only)
    const hair = this.meshesByName.get('Hair');
    const hairPair = this.materialPairs.get('Hair');
    if (hair && hairPair) {
      const targetHair = new THREE.Color(app.hairColor);
      if (this.origHairColors && hair.geometry.getAttribute('color')) {
        const colAttr = hair.geometry.getAttribute('color') as THREE.BufferAttribute;
        const orig = this.origHairColors;
        for (let i = 0; i < colAttr.count; i++) {
          // Preserve strand lightness variation from original baked hair colors
          const origLum = Math.max(0.25, 0.299 * orig[i * 3] + 0.587 * orig[i * 3 + 1] + 0.114 * orig[i * 3 + 2]);
          const strandGain = Math.max(0.55, Math.min(1.45, origLum / 0.11));
          colAttr.setXYZ(
            i,
            Math.min(1, targetHair.r * (0.78 + 0.22 * strandGain)),
            Math.min(1, targetHair.g * (0.78 + 0.22 * strandGain)),
            Math.min(1, targetHair.b * (0.78 + 0.22 * strandGain))
          );
        }
        colAttr.needsUpdate = true;
      } else {
        (hairPair.toon3 as THREE.MeshToonMaterial).color.copy(targetHair);
      }
    }

    // 3. Iris Color & Size on Eyes mesh (only if changed from default or explicit irisColor/irisSize set)
    const eyePair = this.materialPairs.get('Eyes');
    const defaultApp = createDefaultAppearance(this.manifest.genderPreset);
    const irisModified =
      app.irisColor.toLowerCase() !== defaultApp.irisColor.toLowerCase() || Math.abs(irisSizeParam - 50) > 1;
    if (eyePair && irisModified) {
      const nextTex = this.buildIrisTexture(app.irisColor, irisSizeParam);
      if (nextTex) {
        if (this.proceduralEyeTex) this.proceduralEyeTex.dispose();
        this.proceduralEyeTex = nextTex;
        const mat = eyePair.toon3 as THREE.MeshToonMaterial;
        mat.map = nextTex;
        mat.needsUpdate = true;
      }
    }
  }

  private indexFootSoleVertices(): void {
    const body = this.meshesByName.get(this.manifest.landmarks.bodyMesh);
    if (!body || !body.skeleton) return;
    const pos = body.geometry.getAttribute('position');
    const jnt = body.geometry.getAttribute('skinIndex');
    const wgt = body.geometry.getAttribute('skinWeight');
    if (!pos || !jnt || !wgt) return;
    const bNames = body.skeleton.bones.map((b) => b.name);
    const lSet = new Set([bNames.indexOf('foot_l'), bNames.indexOf('ball_l')].filter((i) => i >= 0));
    const rSet = new Set([bNames.indexOf('foot_r'), bNames.indexOf('ball_r')].filter((i) => i >= 0));
    const lArr: number[] = [];
    const rArr: number[] = [];
    for (let v = 0; v < pos.count; v++) {
      if (pos.getY(v) > 0.032) continue;
      let lw = 0;
      let rw = 0;
      for (let k = 0; k < 4; k++) {
        const bi = jnt.getComponent(v, k);
        const w = wgt.getComponent(v, k);
        if (lSet.has(bi)) lw += w;
        if (rSet.has(bi)) rw += w;
      }
      if (lw > 0.5) lArr.push(v);
      if (rw > 0.5) rArr.push(v);
    }
    this.leftFootSoleVerts = lArr;
    this.rightFootSoleVerts = rArr;
  }

  /**
   * Measures ACTUAL skinned lowest vertex Y of the foot sole in world space (meters).
   */
  getFootSoleMinY(side: HandSide): number {
    const body = this.meshesByName.get(this.manifest.landmarks.bodyMesh);
    const verts = side === 'l' ? this.leftFootSoleVerts : this.rightFootSoleVerts;
    if (!body || verts.length === 0) {
      const fBone = this.bonesByName.get(side === 'l' ? 'foot_l' : 'foot_r');
      if (!fBone) return 0;
      this.root.updateMatrixWorld(true);
      return +(fBone.getWorldPosition(this.tmpVec).y - this.restFootY).toFixed(4);
    }
    this.root.updateMatrixWorld(true);
    let minY = Infinity;
    for (let i = 0; i < verts.length; i++) {
      body.getVertexPosition(verts[i], this.tmpVec);
      body.localToWorld(this.tmpVec);
      if (this.tmpVec.y < minY) minY = this.tmpVec.y;
    }
    return Number.isFinite(minY) ? +minY.toFixed(4) : 0;
  }

  private getLiveRestLocalMap(): Record<string, [number, number, number]> {
    const map: Record<string, [number, number, number]> = {};
    for (const [bName, vec] of this.morphedBoneRestPos.entries()) {
      map[bName] = [vec.x, vec.y, vec.z];
    }
    return map;
  }

  /**
   * Evaluates live geometric palm/finger/thumb collision metrics for the current hand pose.
   */
  getHandCollisionMetrics(side: HandSide): HandCollisionMetrics {
    const liveRest = this.morphedBoneRestPos.size > 0 ? this.getLiveRestLocalMap() : this.manifest.skeleton.restLocalPositions;
    const frame = buildHandFrameGeometry(side, liveRest, this.livePalmThicknessScale);
    return evaluateHandCollisionMetrics(side, this.lastResolvedBoneRotations, frame);
  }

  getCurrentHeightMeters(): number {
    return this.currentHeightMeters;
  }

  getClothingHexColors(): { tshirt: string | null; shorts: string | null } {
    const tPair = this.materialPairs.get('TShirt');
    const sPair = this.materialPairs.get('Shorts');
    return {
      tshirt: tPair ? `#${(tPair.toon3 as THREE.MeshToonMaterial).color.getHexString()}` : null,
      shorts: sPair ? `#${(sPair.toon3 as THREE.MeshToonMaterial).color.getHexString()}` : null,
    };
  }

  private setupIkChains(): void {
    const defs: Array<{ id: IkChainId; upper: string; lower: string; end: string; pole: [number, number, number]; isFoot: boolean }> = [
      { id: 'leftHand', upper: 'upperarm_l', lower: 'lowerarm_l', end: 'hand_l', pole: [0.15, -0.15, -0.5], isFoot: false },
      { id: 'rightHand', upper: 'upperarm_r', lower: 'lowerarm_r', end: 'hand_r', pole: [-0.15, -0.15, -0.5], isFoot: false },
      { id: 'leftFoot', upper: 'thigh_l', lower: 'calf_l', end: 'foot_l', pole: [0.05, 0, 0.6], isFoot: true },
      { id: 'rightFoot', upper: 'thigh_r', lower: 'calf_r', end: 'foot_r', pole: [-0.05, 0, 0.6], isFoot: true },
    ];
    for (const d of defs) {
      const upper = this.bonesByName.get(d.upper);
      const lower = this.bonesByName.get(d.lower);
      const end = this.bonesByName.get(d.end);
      if (upper && lower && end) {
        this.ikChains.set(d.id, {
          id: d.id,
          upper,
          lower,
          end,
          defaultPoleDir: new THREE.Vector3(d.pole[0], d.pole[1], d.pole[2]).normalize(),
          isFoot: d.isFoot,
        });
      }
    }
    const foot = this.bonesByName.get('foot_l');
    if (foot) {
      this.root.updateMatrixWorld(true);
      const p = new THREE.Vector3();
      foot.getWorldPosition(p);
      if (p.y > 0.01 && p.y < 0.25) this.restFootY = p.y;
    }
  }

  getBoneWorldPosition(boneName: string, out = new THREE.Vector3()): THREE.Vector3 {
    const bone = this.bonesByName.get(boneName);
    if (bone) {
      this.root.updateMatrixWorld(true);
      bone.getWorldPosition(out);
    }
    return out;
  }

  getIkEndEffectorWorldPos(chainId: IkChainId): [number, number, number] {
    const chain = this.ikChains.get(chainId);
    if (!chain) return [0, 1, 0];
    this.root.updateMatrixWorld(true);
    const p = new THREE.Vector3();
    chain.end.getWorldPosition(p);
    return [+p.x.toFixed(4), +p.y.toFixed(4), +p.z.toFixed(4)];
  }

  static async load(manifestUrl: string): Promise<HumanPrototypeController> {
    const resolvedManifestUrl = manifestUrl.startsWith('/') || manifestUrl.startsWith('http')
      ? manifestUrl
      : resolveAssetUrl(manifestUrl);
    const manifestRes = await fetch(resolvedManifestUrl);
    if (!manifestRes.ok) {
      throw new Error(`無法載入原型清單 ${resolvedManifestUrl}（HTTP ${manifestRes.status}）`);
    }
    const manifest = (await manifestRes.json()) as TemplateManifest;

    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(resolveAssetUrl(manifest.assetPath));
    const gradientMap = createThreeStepGradientMap();
    return new HumanPrototypeController(manifest, gltf.scene, gradientMap);
  }

  private validateBindings(): BindingValidationResult {
    const missingMeshes: string[] = [];
    for (const m of this.manifest.meshes) {
      if (!this.meshesByName.has(m.name)) missingMeshes.push(m.name);
    }

    const body = this.meshesByName.get(this.manifest.landmarks.bodyMesh);
    const dict = body?.morphTargetDictionary ?? {};
    const missingTargets: string[] = [];
    for (const tName of this.manifest.morphTargetNames) {
      if (dict[tName] === undefined) missingTargets.push(tName);
    }

    const missingBones: string[] = [];
    for (const key of POSE_KEYS) {
      const boneName = this.manifest.poseControls[key].bone;
      if (!this.bonesByName.has(boneName)) missingBones.push(boneName);
    }
    for (const boneName of this.manifest.skeleton.bones) {
      if (!this.bonesByName.has(boneName) && !missingBones.includes(boneName)) {
        missingBones.push(boneName);
      }
    }

    return {
      ok: missingMeshes.length === 0 && missingTargets.length === 0 && missingBones.length === 0,
      missingMeshes,
      missingTargets,
      missingBones,
      meshCount: this.meshesByName.size,
      boneCount: this.bonesByName.size,
      targetCount: Object.keys(dict).length,
    };
  }

  private setupMaterials(): void {
    for (const [name, mesh] of this.meshesByName.entries()) {
      const orig = mesh.material as THREE.MeshStandardMaterial;
      const origColor = orig?.color ? orig.color.clone() : new THREE.Color(0xd8c8bc);
      const origMap = orig?.map ?? null;
      const hasVertexColors = Boolean(mesh.geometry.getAttribute('color'));

      let toonMat: THREE.MeshToonMaterial;
      if (name === 'Eyes') {
        toonMat = new THREE.MeshToonMaterial({
          color: new THREE.Color(0xffffff),
          map: origMap,
          gradientMap: this.gradientMap,
        });
      } else if (name === 'Body') {
        toonMat = new THREE.MeshToonMaterial({
          color: new THREE.Color(0xffffff),
          vertexColors: hasVertexColors,
          gradientMap: this.gradientMap,
        });
        attachToonCelEnhancements(toonMat, new THREE.Color(0xdde8f8), this.bodyRimStrengthUniform, 0.0);
      } else if (name === 'Hair') {
        toonMat = new THREE.MeshToonMaterial({
          color: hasVertexColors ? new THREE.Color(0xffffff) : origColor,
          vertexColors: hasVertexColors,
          gradientMap: this.gradientMap,
        });
        attachToonCelEnhancements(toonMat, new THREE.Color(0x88a0c8), 0.16, 0.36);
      } else {
        toonMat = new THREE.MeshToonMaterial({
          color: origColor,
          gradientMap: this.gradientMap,
        });
        attachToonCelEnhancements(toonMat, new THREE.Color(0xc8d9f0), 0.22, 0.0);
      }

      let clayColor = 0xcfcac3;
      if (name === 'TShirt') clayColor = 0x9fa6b0;
      else if (name === 'Shorts') clayColor = 0x878e99;
      else if (name === 'Hair') clayColor = 0x777d88;
      else if (name === 'Eyelashes') clayColor = 0x5c616a;
      else if (name === 'Eyes') clayColor = 0xe2ded8;
      else if (name === 'MouthInterior') clayColor = 0xb5afa8;

      const clayMat = new THREE.MeshStandardMaterial({
        color: clayColor,
        roughness: 0.88,
        metalness: 0.0,
        vertexColors: false,
      });

      this.materialPairs.set(name, { toon3: toonMat, clay: clayMat });
      mesh.material = toonMat;
    }
  }

  private setupOutlines(): void {
    for (const [name, mesh] of this.meshesByName.entries()) {
      if (OUTLINE_EXCLUDED_MESHES.has(name)) continue;
      const outline = new THREE.SkinnedMesh(mesh.geometry, this.outlineMat);
      outline.name = `${name}_Outline`;
      outline.frustumCulled = false;
      outline.castShadow = false;
      outline.receiveShadow = false;
      outline.bind(mesh.skeleton, mesh.bindMatrix);
      outline.morphTargetDictionary = mesh.morphTargetDictionary;
      outline.morphTargetInfluences = mesh.morphTargetInfluences;
      mesh.parent?.add(outline);
      this.outlineMeshes.push(outline);
    }
  }

  applyProject(project: LegacyProjectV1 | StudioProjectDocument): MeasurementsMm {
    // 0. Phase 3 Parametric Sculpt Engine (real 3D mesh + 57-bone rest deformation, 0ms cached when unchanged!)
    const sculptMap = project.schemaVersion === 2 ? project.shape.sculpt : undefined;
    const sculptResult = this.sculptEngine.applySculpt(sculptMap, this.bonesByName);
    this.livePalmThicknessScale = sculptResult.palmThicknessScale;
    this.sculptedRestLocalPos = sculptResult.sculptedBoneLocalPos;

    if (project.schemaVersion === 2) {
      const irisSizeVal = typeof sculptMap?.irisSize === 'number' ? sculptMap.irisSize : 50;
      this.applyAppearance(project.material.appearance, irisSizeVal);
    }

    const morphWeights = computeMorphTargetWeights(project, this.manifest);
    const poseParams = project.schemaVersion === 2 ? project.pose.joints : project.pose;
    const style = project.schemaVersion === 2 ? project.rendering.style : project.style;

    for (const mesh of this.meshesByName.values()) {
      const dict = mesh.morphTargetDictionary;
      const infl = mesh.morphTargetInfluences;
      if (!dict || !infl) continue;
      for (const [tName, weight] of Object.entries(morphWeights)) {
        const idx = dict[tName];
        if (idx !== undefined) {
          infl[idx] = weight;
        }
      }
    }

    const jointOffsets = this.manifest.skeleton.morphJointLocalOffsets;
    const jointKeyParts: string[] = [];
    for (const tName of Object.keys(jointOffsets)) {
      jointKeyParts.push(`${tName}:${(morphWeights[tName] ?? 0).toFixed(5)}`);
    }
    const jointMorphKey = jointKeyParts.join('|');

    if (sculptResult.changed || jointMorphKey !== this.lastJointMorphKey) {
      this.lastJointMorphKey = jointMorphKey;
      const restMap =
        Object.keys(this.sculptedRestLocalPos).length > 0
          ? this.sculptedRestLocalPos
          : this.manifest.skeleton.restLocalPositions;
      for (const [bName, bone] of this.bonesByName.entries()) {
        const rest = restMap[bName] ?? this.manifest.skeleton.restLocalPositions[bName];
        if (rest) bone.position.set(rest[0], rest[1], rest[2]);
        bone.quaternion.identity();
        bone.scale.set(1, 1, 1);
      }

      for (const [tName, boneDeltas] of Object.entries(jointOffsets)) {
        const weight = morphWeights[tName] ?? 0;
        if (Math.abs(weight) < 1e-7) continue;
        for (const [bName, delta] of Object.entries(boneDeltas)) {
          const bone = this.bonesByName.get(bName);
          if (!bone) continue;
          bone.position.x += delta[0] * weight;
          bone.position.y += delta[1] * weight;
          bone.position.z += delta[2] * weight;
        }
      }

      this.root.updateMatrixWorld(true);
      for (const skel of this.skeletons) {
        skel.calculateInverses();
      }
      // Cache morphed+sculpted rest bone local positions so pose root/pelvis offsets never drift or overwrite shape!
      for (const [bName, bone] of this.bonesByName.entries()) {
        const cached = this.morphedBoneRestPos.get(bName);
        if (cached) cached.copy(bone.position);
        else this.morphedBoneRestPos.set(bName, bone.position.clone());
      }
      const fBone = this.bonesByName.get('foot_l');
      if (fBone) {
        const fp = fBone.getWorldPosition(this.tmpVec);
        if (fp.y > 0.01 && fp.y < 0.25) this.restFootY = fp.y;
      }
    }

    // Reset ALL bones cleanly to morphed rest local position & identity quaternion before applying PoseDomain
    for (const [bName, bone] of this.bonesByName.entries()) {
      const restPos = this.morphedBoneRestPos.get(bName);
      if (restPos) bone.position.copy(restPos);
      bone.quaternion.identity();
    }

    // 1. Apply Phase 2 Full-Body FK Pose (Root transform, Pelvis offset, 57-bone local rotations)
    if (project.schemaVersion === 2) {
      const poseDomain = project.pose;
      const rootBone = this.bonesByName.get('Root');
      if (rootBone) {
        if (poseDomain.rootPosition) {
          rootBone.position.x += poseDomain.rootPosition[0];
          rootBone.position.y += poseDomain.rootPosition[1];
          rootBone.position.z += poseDomain.rootPosition[2];
        }
        if (poseDomain.rootRotation) {
          jointDegToQuaternion('Root', poseDomain.rootRotation, this.manifest, this.tmpQuat);
          rootBone.quaternion.copy(this.tmpQuat);
        }
      }
      const pelvisBone = this.bonesByName.get('pelvis');
      if (pelvisBone && poseDomain.pelvisOffset) {
        pelvisBone.position.x += poseDomain.pelvisOffset[0];
        pelvisBone.position.y += poseDomain.pelvisOffset[1];
        pelvisBone.position.z += poseDomain.pelvisOffset[2];
      }

      const liveRest = this.morphedBoneRestPos.size > 0 ? this.getLiveRestLocalMap() : this.manifest.skeleton.restLocalPositions;

      // Build clamped bone rotation map & run live geometric Hand Collision Solver (Phase 2.2)
      let effectiveRot: Record<string, [number, number, number]> = {};
      if (poseDomain.boneRotations) {
        for (const [bName, rawDeg] of Object.entries(poseDomain.boneRotations)) {
          if (bName === 'Root') continue;
          effectiveRot[bName] = clampJointEulerDeg(bName, rawDeg, poseDomain.mode);
        }
      }

      // Enforce real geometric palm/finger/thumb collision safety automatically in realistic & stylized modes
      if (poseDomain.mode !== 'free') {
        const hasLeftDigits = Object.keys(effectiveRot).some((k) => /^(thumb|index|middle|ring|pinky)_0[123]_l$/.test(k));
        const hasRightDigits = Object.keys(effectiveRot).some((k) => /^(thumb|index|middle|ring|pinky)_0[123]_r$/.test(k));
        if (hasLeftDigits) {
          const lFrame = buildHandFrameGeometry('l', liveRest, this.livePalmThicknessScale);
          effectiveRot = resolveHandCollisions('l', effectiveRot, lFrame);
        }
        if (hasRightDigits) {
          const rFrame = buildHandFrameGeometry('r', liveRest, this.livePalmThicknessScale);
          effectiveRot = resolveHandCollisions('r', effectiveRot, rFrame);
        }
      }
      this.lastResolvedBoneRotations = effectiveRot;

      // Angle-driven Shoulder/Clavicle & Upperarm-Twist corrective distribution (prevents sleeve/deltoid pinching!)
      const locks = poseDomain.jointLocks ?? {};
      for (const s of ['l', 'r'] as const) {
        const sign = s === 'l' ? 1 : -1;
        const ua = effectiveRot[`upperarm_${s}`];
        if (!ua) continue;
        // Auto-assist clavicle subtly when upperarm lifts/crosses chest (unless clavicle explicitly posed or locked)
        const clKey = `clavicle_${s}`;
        if (!effectiveRot[clKey] && !locks[clKey]) {
          const lift = Math.max(0, -ua[0] - 35) * 0.14;
          const crossChest = Math.max(0, ua[1] * sign - 10) * 0.18;
          if (lift > 0.5 || crossChest > 0.5) {
            effectiveRot[clKey] = clampJointEulerDeg(
              clKey,
              [0, +(crossChest * sign).toFixed(1), +(-lift * sign).toFixed(1)],
              poseDomain.mode
            );
          }
        }
        // Auto-distribute gentle upperarm axial twist into upperarm_twist_l/r if not explicitly set
        const twKey = `upperarm_twist_${s}`;
        if (!effectiveRot[twKey] && !locks[twKey] && this.bonesByName.has(twKey) && Math.abs(ua[1]) > 15) {
          effectiveRot[twKey] = clampJointEulerDeg(twKey, [+(ua[1] * 0.25 * sign).toFixed(1), 0, 0], poseDomain.mode);
        }
      }

      for (const [bName, clamped] of Object.entries(effectiveRot)) {
        if (bName === 'Root') continue;
        const bone = this.bonesByName.get(bName);
        if (!bone) continue;
        if (Math.abs(clamped[0]) < 1e-4 && Math.abs(clamped[1]) < 1e-4 && Math.abs(clamped[2]) < 1e-4) {
          continue;
        }
        jointDegToQuaternion(bName, clamped, this.manifest, this.tmpQuat, liveRest);
        bone.quaternion.copy(this.tmpQuat);
      }
    }

    // 2. Apply Legacy 2-control pose sliders (rightElbowDeg & rightIndexPipDeg) seamlessly when non-zero
    for (const key of POSE_KEYS) {
      const def = this.manifest.poseControls[key];
      const deg = poseParams[key];
      if (Math.abs(deg) < 1e-5) continue;
      const bone = this.bonesByName.get(def.bone);
      if (!bone) continue;
      this.tmpAxis.set(def.localAxis[0], def.localAxis[1], def.localAxis[2]).normalize();
      this.tmpQuat.setFromAxisAngle(this.tmpAxis, THREE.MathUtils.degToRad(deg));
      bone.quaternion.multiply(this.tmpQuat);
    }

    // 3. Apply Analytic 2-Bone IK Chains (Hands & Feet) on top of FK cleanly without bone stretching
    if (project.schemaVersion === 2 && project.pose.ikChains) {
      this.root.updateMatrixWorld(true);
      const locks = project.pose.jointLocks ?? {};
      const order: IkChainId[] = ['leftFoot', 'rightFoot', 'leftHand', 'rightHand'];
      for (const cid of order) {
        const state = project.pose.ikChains[cid];
        const chain = this.ikChains.get(cid);
        if (state?.enabled && chain) {
          // Compute actual sole clearance below ankle for ground-pinned feet
          let soleClearance: number | undefined;
          if (chain.isFoot && state.pinned) {
            const fSide: HandSide = cid === 'leftFoot' ? 'l' : 'r';
            const ankleY = chain.end.getWorldPosition(this.tmpVec).y;
            const soleY = this.getFootSoleMinY(fSide);
            soleClearance = Math.max(0.04, Math.min(0.14, ankleY - soleY));
          }
          solveTwoBoneIkChain(chain, state, locks, project.pose.mode, this.restFootY, soleClearance);
        }
      }
    }

    this.root.updateMatrixWorld(true);
    for (const skel of this.skeletons) {
      skel.update();
    }

    if (project.schemaVersion === 2) {
      const r = project.rendering;
      if (
        r.outlineEnabled !== this.renderOptions.outlineEnabled ||
        Math.abs(r.outlineThickness - this.renderOptions.outlineThickness) > 1e-6 ||
        r.wireframe !== this.renderOptions.wireframe
      ) {
        this.setRenderOptions({
          outlineEnabled: r.outlineEnabled,
          outlineThickness: r.outlineThickness,
          wireframe: r.wireframe,
        });
      }
    }
    if (style !== this.currentStyle) {
      this.setStyle(style);
    }
    this.refreshSelectionIndicatorPosition();

    const meas = computeModelMeasurementsMm(this.meshesByName, this.manifest, this.bonesByName);
    if (meas.heightMm && meas.heightMm > 800) {
      this.currentHeightMeters = meas.heightMm / 1000;
    }
    return meas;
  }

  setStyle(style: RenderStyle): void {
    this.currentStyle = style;
    for (const [name, mesh] of this.meshesByName.entries()) {
      const pair = this.materialPairs.get(name);
      if (!pair) continue;
      mesh.material = style === 'toon3' ? pair.toon3 : pair.clay;
    }
    this.applyWireframeFlag();
    this.updateOutlineVisibility();
  }

  setRenderOptions(opts: Partial<RenderOptions>): void {
    if (typeof opts.outlineEnabled === 'boolean') {
      this.renderOptions.outlineEnabled = opts.outlineEnabled;
    }
    if (typeof opts.outlineThickness === 'number' && Number.isFinite(opts.outlineThickness)) {
      this.renderOptions.outlineThickness = Math.max(0.5, Math.min(3.0, opts.outlineThickness));
    }
    if (typeof opts.wireframe === 'boolean') {
      this.renderOptions.wireframe = opts.wireframe;
    }
    this.outlineUniform.value = this.renderOptions.outlineThickness * 0.0015;
    this.applyWireframeFlag();
    this.updateOutlineVisibility();
  }

  getRenderOptions(): RenderOptions {
    return { ...this.renderOptions };
  }

  private applyWireframeFlag(): void {
    const wf = this.renderOptions.wireframe;
    for (const pair of this.materialPairs.values()) {
      (pair.toon3 as THREE.MeshToonMaterial).wireframe = wf;
      (pair.clay as THREE.MeshStandardMaterial).wireframe = wf;
    }
  }

  private updateOutlineVisibility(): void {
    const show =
      this.currentStyle === 'toon3' &&
      this.renderOptions.outlineEnabled &&
      !this.renderOptions.wireframe;
    for (const o of this.outlineMeshes) {
      o.visible = show;
    }
  }

  /**
   * Direct 3D anatomical part picking using Three.js SkinnedMesh Raycasting
   * + dominant bone weight inspection + anatomical facial/torso sub-region classification.
   */
  pickPart(raycaster: THREE.Raycaster): PartPickResult | null {
    this.root.updateMatrixWorld(true);
    const hits = raycaster.intersectObjects(this.pickableMeshes, false);
    if (hits.length === 0) return null;

    const hit = hits[0];
    const mesh = hit.object as THREE.SkinnedMesh;
    const face = hit.face;
    let dominantBone = 'head';

    if (face && mesh.skeleton) {
      const skinIdx = mesh.geometry.getAttribute('skinIndex');
      const skinWt = mesh.geometry.getAttribute('skinWeight');
      if (skinIdx && skinWt) {
        const boneScores = new Map<number, number>();
        for (const vi of [face.a, face.b, face.c]) {
          for (let k = 0; k < 4; k++) {
            const bIdx = skinIdx.getComponent(vi, k);
            const wt = skinWt.getComponent(vi, k);
            if (wt > 1e-4) {
              boneScores.set(bIdx, (boneScores.get(bIdx) ?? 0) + wt);
            }
          }
        }
        let bestBoneIdx = -1;
        let bestW = -1;
        for (const [bIdx, wt] of boneScores.entries()) {
          if (wt > bestW) {
            bestW = wt;
            bestBoneIdx = bIdx;
          }
        }
        if (bestBoneIdx >= 0 && mesh.skeleton.bones[bestBoneIdx]) {
          dominantBone = mesh.skeleton.bones[bestBoneIdx].name;
        }
      }
    }

    // Gather live world reference landmarks for accurate facial & torso classification
    const headPos = this.getBoneWorld('head', new THREE.Vector3(0, 1.58, 0.04));
    const shL = this.getBoneWorld('upperarm_l', new THREE.Vector3(0.20, 1.38, 0.02));
    const shR = this.getBoneWorld('upperarm_r', new THREE.Vector3(-0.20, 1.38, 0.02));
    const spine2 = this.getBoneWorld('spine_02', new THREE.Vector3(0, 1.13, -0.02));
    const pelvis = this.getBoneWorld('pelvis', new THREE.Vector3(0, 0.94, 0.01));

    const eyesMesh = this.meshesByName.get(this.manifest.landmarks.eyesMesh);
    const lEye = new THREE.Vector3(0.03, headPos.y + 0.04, headPos.z + 0.08);
    const rEye = new THREE.Vector3(-0.03, headPos.y + 0.04, headPos.z + 0.08);
    if (eyesMesh && this.manifest.landmarks.leftEyeVertices.length > 0) {
      lEye.set(0, 0, 0);
      for (const vi of this.manifest.landmarks.leftEyeVertices) {
        eyesMesh.getVertexPosition(vi, this.tmpVec);
        lEye.add(this.tmpVec);
      }
      lEye.divideScalar(this.manifest.landmarks.leftEyeVertices.length);
      eyesMesh.localToWorld(lEye);

      rEye.set(0, 0, 0);
      for (const vi of this.manifest.landmarks.rightEyeVertices) {
        eyesMesh.getVertexPosition(vi, this.tmpVec);
        rEye.add(this.tmpVec);
      }
      rEye.divideScalar(this.manifest.landmarks.rightEyeVertices.length);
      eyesMesh.localToWorld(rEye);
    }

    const partId = classifyHitToAnatomicalPart({
      meshName: mesh.name,
      dominantBone,
      hitWorld: [hit.point.x, hit.point.y, hit.point.z],
      headWorld: [headPos.x, headPos.y, headPos.z],
      leftEyeWorld: [lEye.x, lEye.y, lEye.z],
      rightEyeWorld: [rEye.x, rEye.y, rEye.z],
      shoulderY: (shL.y + shR.y) * 0.5,
      chestMidY: spine2.y + 0.06,
      pelvisY: pelvis.y,
      torsoCenterZ: spine2.z + 0.04,
    });

    return {
      partId,
      meshName: mesh.name,
      dominantBone,
      hitPoint: hit.point.clone(),
    };
  }

  private getBoneWorld(boneName: string, fallback: THREE.Vector3): THREE.Vector3 {
    const bone = this.bonesByName.get(boneName);
    if (!bone) return fallback;
    bone.getWorldPosition(fallback);
    return fallback;
  }

  getPartFocusInfo(partId: AnatomicalPartId): PartFocusInfo {
    const node = ANATOMY_NODES[partId] ?? ANATOMY_NODES.human;
    this.root.updateMatrixWorld(true);

    const target = new THREE.Vector3();
    let count = 0;
    for (const bName of node.focusBones) {
      const bone = this.bonesByName.get(bName);
      if (bone) {
        bone.getWorldPosition(this.tmpVec);
        target.add(this.tmpVec);
        count++;
      }
    }
    if (count > 0) {
      target.divideScalar(count);
    } else {
      target.set(0, this.manifest.heightMeters * 0.5, 0.04);
    }
    if (node.focusOffset) {
      target.x += node.focusOffset[0];
      target.y += node.focusOffset[1];
      target.z += node.focusOffset[2];
    }

    // Refine nose / eyes target directly from live morphed landmarks
    const body = this.meshesByName.get(this.manifest.landmarks.bodyMesh);
    const eyes = this.meshesByName.get(this.manifest.landmarks.eyesMesh);
    if (partId === 'nose' && body) {
      body.getVertexPosition(this.manifest.landmarks.noseTipVertex, target);
      body.localToWorld(target);
    } else if (partId === 'eyes' && eyes && this.manifest.landmarks.leftEyeVertices.length > 0) {
      const c = new THREE.Vector3();
      const all = [...this.manifest.landmarks.leftEyeVertices, ...this.manifest.landmarks.rightEyeVertices];
      for (const vi of all) {
        eyes.getVertexPosition(vi, this.tmpVec);
        c.add(this.tmpVec);
      }
      c.divideScalar(all.length);
      eyes.localToWorld(c);
      target.copy(c);
    }

    return {
      partId,
      target,
      distance: node.focusDistance,
      viewAngles: node.focusViewAngles,
    };
  }

  setSelectedPart(partId: AnatomicalPartId | null): void {
    this.selectedPart = partId;
    this.refreshSelectionIndicatorPosition();
  }

  refreshSelectionIndicatorPosition(): void {
    if (!this.selectedPart || this.selectedPart === 'human') {
      this.selectionIndicator.visible = false;
      return;
    }
    const info = this.getPartFocusInfo(this.selectedPart);
    this.selectionIndicator.position.copy(info.target);
    // Scale ring cleanly based on anatomical part size (delicate on facial features)
    const isFaceDetail = ['eyes', 'eyebrows', 'nose', 'mouth', 'ears', 'jaw'].includes(this.selectedPart);
    const isSmallLimb = ['leftHand', 'rightHand', 'leftFoot', 'rightFoot', 'hair', 'headShape'].includes(
      this.selectedPart
    );
    const isLarge = ['torso', 'shoulders', 'chest', 'back', 'pelvis', 'outfit'].includes(this.selectedPart);
    const s = isFaceDetail ? 0.34 : isSmallLimb ? 0.56 : isLarge ? 1.15 : 0.85;
    this.selectionIndicator.scale.setScalar(s);
    this.selectionIndicator.visible = true;
  }

  orientSelectionIndicatorToCamera(camera: THREE.Camera): void {
    if (this.selectionIndicator.visible) {
      this.selectionIndicator.quaternion.copy(camera.quaternion);
    }
  }

  getMeshStats(): { vertices: number; triangles: number; bones: number; targets: number; meshes: number } {
    return {
      vertices: this.manifest.meshes.reduce((s, m) => s + m.vertices, 0),
      triangles: this.manifest.meshes.reduce((s, m) => s + m.triangles, 0),
      bones: this.manifest.skeleton.boneCount,
      targets: this.manifest.morphTargetNames.length,
      meshes: this.manifest.meshes.length,
    };
  }

  getRightHandWorldPosition(): THREE.Vector3 {
    const bone = this.bonesByName.get('index_02_r') ?? this.bonesByName.get('hand_r');
    const out = new THREE.Vector3(-0.48, 1.04, 0.28);
    if (bone) {
      this.root.updateMatrixWorld(true);
      bone.getWorldPosition(out);
    }
    return out;
  }

  getLeftHandWorldPosition(): THREE.Vector3 {
    const bone = this.bonesByName.get('index_02_l') ?? this.bonesByName.get('hand_l');
    const out = new THREE.Vector3(0.48, 1.04, 0.28);
    if (bone) {
      this.root.updateMatrixWorld(true);
      bone.getWorldPosition(out);
    }
    return out;
  }

  getRightElbowWorldPosition(): THREE.Vector3 {
    const bone = this.bonesByName.get('lowerarm_r');
    const out = new THREE.Vector3(-0.37, 1.20, 0.02);
    if (bone) {
      this.root.updateMatrixWorld(true);
      bone.getWorldPosition(out);
    }
    return out;
  }

  getHeadWorldPosition(): THREE.Vector3 {
    const bone = this.bonesByName.get('head');
    const out = new THREE.Vector3(0, 1.60, 0.08);
    if (bone) {
      this.root.updateMatrixWorld(true);
      bone.getWorldPosition(out);
      out.y += 0.025;
      out.z += 0.04;
    }
    return out;
  }

  getShoulderCenterWorldPosition(): THREE.Vector3 {
    const l = this.bonesByName.get('upperarm_l');
    const r = this.bonesByName.get('upperarm_r');
    const out = new THREE.Vector3(0, 1.39, 0.02);
    if (l && r) {
      this.root.updateMatrixWorld(true);
      const pl = new THREE.Vector3();
      const pr = new THREE.Vector3();
      l.getWorldPosition(pl);
      r.getWorldPosition(pr);
      out.copy(pl).add(pr).multiplyScalar(0.5);
    }
    return out;
  }

  dispose(): void {
    this.gradientMap.dispose();
    this.outlineMat.dispose();
    for (const o of this.outlineMeshes) {
      o.parent?.remove(o);
    }
    this.selectionIndicator.parent?.remove(this.selectionIndicator);
    for (const pair of this.materialPairs.values()) {
      pair.toon3.dispose();
      pair.clay.dispose();
    }
    if (this.proceduralEyeTex) {
      this.proceduralEyeTex.dispose();
      this.proceduralEyeTex = null;
    }
  }
}
