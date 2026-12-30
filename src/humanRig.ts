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
import {
  attachSemiRealisticCelShader,
  createSmartOutlineMaterial,
  createSmoothCelGradientMap,
  creaseUniforms,
  LIGHTING_PRESETS,
  type CelUniformSet,
} from './celShader';
import { refreshCreaseAttribute } from './creaseLines';
import { buildToonLashGeometry } from './toonLashes';
import {
  buildAdultAnatomyGeometry,
  estimatePelvisAnchorLocal,
  isAnatomyVisible,
  type AnatomyFormMode,
} from './adultAnatomy';
import type { AdultAnatomyDomain } from './types';
import {
  buildSculptedHairstyleGeometry,
  estimateSkullFitInHeadLocal,
} from './hairLibrary';
import { buildRenClumpHair } from './hairClumps';
import {
  loadMpfbMorphPack,
  loadPrototypeVmap,
  type LoadedMpfbMorphPack,
  type LoadedPrototypeVmap,
} from './mpfbMorphPack';
import { SkinTextureEngine } from './skinTextureEngine';
import { resolveAssetUrl } from './templates';
import type {
  AnatomicalPartId,
  AppearanceSettings,
  BindingValidationResult,
  CelStepMode,
  GarmentDisplayMode,
  HairStyleId,
  IkChainId,
  LegacyProjectV1,
  LightingPresetId,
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

const OUTLINE_EXCLUDED_MESHES = new Set(['Eyes', 'Eyelashes', 'MouthInterior', 'Hair']);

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

  private gradientMap: THREE.DataTexture;
  private celSteps: CelStepMode = 3;
  private readonly celUniforms: CelUniformSet;
  private readonly materialPairs = new Map<string, MaterialPair>();
  private readonly outlineMeshes: THREE.Object3D[] = [];
  private readonly pickableMeshes: THREE.Object3D[] = [];
  private readonly outlineUniform = { value: 0.0021 };
  private readonly bodyOutlineMat: THREE.MeshNormalMaterial;
  private readonly outlineMat: THREE.MeshNormalMaterial;
  private readonly hairOutlineMat: THREE.MeshNormalMaterial;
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
    interiorLines: true,
    creaseThreshold: 0.16,
  };
  private toonLashMesh: THREE.SkinnedMesh | null = null;
  // Adult Anatomy Module (ADULT_ANATOMY.md): detachable pelvis-bone component
  private anatomyGroup: THREE.Group | null = null;
  private anatomyMesh: THREE.Mesh | null = null;
  private anatomyCacheKey = '';
  private anatomyReviewOn = false;
  private anatomyShortsSetAside = false;
  private anatomyShortsWasVisible = true;
  private anatomyAsideGarmentMode: GarmentDisplayMode = 'athleticTee';
  private anatomyToonMat: THREE.MeshToonMaterial | null = null;
  private anatomyClayMat: THREE.MeshStandardMaterial | null = null;
  private lastJointMorphKey = '';
  private readonly morphedBoneRestPos = new Map<string, THREE.Vector3>();
  private readonly ikChains = new Map<IkChainId, IkChainBones>();
  private restFootY = 0.072;
  private leftFootSoleVerts: number[] = [];
  private rightFootSoleVerts: number[] = [];
  private lastResolvedBoneRotations: Record<string, [number, number, number]> = {};
  // Phase 3.4-3.8 Hybrid MPFB2 Morph Engine, UV Skin/Brow/Beard/BodyHair Engine & 6 Modular Hairstyles
  private readonly sculptEngine: ParametricSculptEngine;
  private readonly skinEngine: SkinTextureEngine | null = null;
  private livePalmThicknessScale = 1.0;
  private liveMuscleNormalStrength = 0.34;
  private sculptedRestLocalPos: Record<string, [number, number, number]> = {};
  private garmentIndexCache = new Map<GarmentDisplayMode, THREE.BufferAttribute>();
  private currentGarmentMode: GarmentDisplayMode = 'athleticTee';
  private lastAppearanceSig = '';
  private currentHeightMeters: number;
  // Modular 6-Hairstyle System attached cleanly to `head` bone
  private hairContainer: THREE.Group | null = null;
  private hairMeshObj: THREE.Mesh | null = null;
  private hairOutlineObj: THREE.Mesh | null = null;
  private hairGeoCache = new Map<HairStyleId, THREE.BufferGeometry>();
  private activeHairStyleId: HairStyleId | null = null;
  /** True while the REN solid-clump prototype geometry (not a catalog style)
   *  is on the hair meshes; the next real setHairStyle() call restores the
   *  catalog geometry even if the style id is unchanged. */
  private prototypeHairActive = false;
  private skullFit: ReturnType<typeof estimateSkullFitInHeadLocal> | null = null;

  private constructor(
    manifest: TemplateManifest,
    root: THREE.Group,
    gradientMap: THREE.DataTexture,
    morphPack: LoadedMpfbMorphPack | null,
    vmap: LoadedPrototypeVmap | null
  ) {
    this.manifest = manifest;
    this.root = root;
    this.gradientMap = gradientMap;
    this.celUniforms = {
      uCelSteps: { value: 3 },
      uWarmShadowTint: { value: new THREE.Color(0x993e2e) },
      uRimColor: { value: new THREE.Color(0xdde8f8) },
      uRimStrength: { value: 0.24 },
      uHairSpecStrength: { value: 0.48 },
      uSkinSpecStrength: { value: 0.34 },
      uFaceNormalSoftness: { value: 0.36 },
      uFaceCenterWorld: { value: new THREE.Vector3(0, manifest.heightMeters * 0.92, 0.05) },
      uFaceTex: { value: null },
      uBodyTex: { value: null },
      uSkinProjBounds: { value: new THREE.Vector4(0.03, manifest.heightMeters * 0.84, manifest.heightMeters + 0.012, manifest.heightMeters) },
      uSkinMicroDetail: { value: new THREE.Vector2(0.45, 0.34) },
    };
    this.bodyOutlineMat = createSmartOutlineMaterial(this.outlineUniform, true, 1.0, { gain: 1.6, thresholdOffset: 0 });
    this.outlineMat = createSmartOutlineMaterial(this.outlineUniform, false, 1.0, { gain: 1.6, thresholdOffset: 0 });
    this.hairOutlineMat = createSmartOutlineMaterial(this.outlineUniform, false, 0.42, { gain: 0.8, thresholdOffset: 0.22 });
    this.selectionIndicator = createSelectionIndicator();

    const skeletonSet = new Set<THREE.Skeleton>();
    root.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        const sm = obj as THREE.SkinnedMesh;
        sm.frustumCulled = false;
        sm.castShadow = true;
        sm.receiveShadow = true;
        this.meshesByName.set(sm.name, sm);
        if (sm.name !== 'Hair') {
          this.pickableMeshes.push(sm);
        }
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

    // Attach per-vertex facial outline mask, face-normal softening mask & immutable 3D rest positions to Body
    const bodyMesh = this.meshesByName.get(manifest.landmarks.bodyMesh);
    if (bodyMesh) {
      const posAttr = bodyMesh.geometry.getAttribute('position');
      const vCount = posAttr.count;
      const restCopy = new Float32Array(vCount * 3);
      for (let i = 0; i < vCount; i++) {
        restCopy[i * 3] = posAttr.getX(i);
        restCopy[i * 3 + 1] = posAttr.getY(i);
        restCopy[i * 3 + 2] = posAttr.getZ(i);
      }
      bodyMesh.geometry.setAttribute('aRestPos', new THREE.BufferAttribute(restCopy, 3));
      const outlineArr =
        vmap && vmap.bodyOutlineScale.length === vCount
          ? vmap.bodyOutlineScale
          : new Float32Array(vCount).fill(1.0);
      const faceArr =
        vmap && vmap.bodyFaceMask.length === vCount
          ? vmap.bodyFaceMask
          : new Float32Array(vCount).fill(0.0);
      bodyMesh.geometry.setAttribute('aOutlineScale', new THREE.BufferAttribute(outlineArr, 1));
      bodyMesh.geometry.setAttribute('aFaceMask', new THREE.BufferAttribute(faceArr, 1));
    }

    this.sculptEngine = new ParametricSculptEngine(
      manifest,
      this.meshesByName,
      this.bonesByName,
      this.root,
      morphPack,
      vmap
    );
    if (bodyMesh) {
      const lm = this.sculptEngine.getLandmarks();
      const isCompact = typeof window !== 'undefined' && window.innerWidth <= 640;
      this.skinEngine = new SkinTextureEngine(bodyMesh, lm, manifest, isCompact ? 384 : 512);
      this.celUniforms.uSkinProjBounds.value.copy(this.skinEngine.getProjectionBounds());
    }

    this.setupMaterials();
    this.setupOutlines();
    this.setupToonLashes();
    this.setupModularHair();
    this.setupAdultAnatomy();
    this.setupGarmentDisplayModes();
    this.setupIkChains();
    this.indexFootSoleVertices();
    this.setRenderOptions(this.renderOptions);
    this.applyAppearance(createDefaultAppearance(manifest.genderPreset), 50);
  }

  private setupModularHair(): void {
    // Hide legacy static GLB Hair mesh cleanly while keeping it in meshesByName for manifest binding checks
    const legacyHair = this.meshesByName.get('Hair');
    if (legacyHair) {
      legacyHair.visible = false;
      legacyHair.castShadow = false;
    }

    const headBone = this.bonesByName.get('head');
    const bodyMesh = this.meshesByName.get(this.manifest.landmarks.bodyMesh);
    if (!headBone || !bodyMesh) return;

    this.root.updateMatrixWorld(true);
    const headW = new THREE.Vector3();
    headBone.getWorldPosition(headW);
    const lm = this.sculptEngine.getLandmarks();
    const eyeY = (lm.eyeL.y + lm.eyeR.y) * 0.5;
    this.skullFit = estimateSkullFitInHeadLocal(bodyMesh, headW, eyeY);

    this.hairContainer = new THREE.Group();
    this.hairContainer.name = 'JG_ModularHairGroup';
    headBone.add(this.hairContainer);

    const hairPair = this.materialPairs.get('Hair');
    const initStyle: HairStyleId = this.manifest.genderPreset === 'female' ? 'medium-layered' : 'ren-layered';
    const geo = buildSculptedHairstyleGeometry(initStyle, this.skullFit);
    refreshCreaseAttribute(geo);
    this.hairGeoCache.set(initStyle, geo);
    this.activeHairStyleId = initStyle;

    this.hairMeshObj = new THREE.Mesh(geo, hairPair ? hairPair.toon3 : new THREE.MeshToonMaterial({ color: 0x1b1d24 }));
    this.hairMeshObj.name = 'Hair';
    this.hairMeshObj.castShadow = true;
    this.hairMeshObj.receiveShadow = true;
    this.hairContainer.add(this.hairMeshObj);
    this.pickableMeshes.push(this.hairMeshObj);

    this.hairOutlineObj = new THREE.Mesh(geo, this.hairOutlineMat);
    this.hairOutlineObj.name = 'Hair_Outline';
    this.hairOutlineObj.castShadow = false;
    this.hairOutlineObj.receiveShadow = false;
    this.hairContainer.add(this.hairOutlineObj);
    this.outlineMeshes.push(this.hairOutlineObj);
  }

  private setHairStyle(styleId: HairStyleId): void {
    if (!this.hairMeshObj || !this.hairOutlineObj || !this.skullFit) return;
    if (this.activeHairStyleId === styleId && !this.prototypeHairActive) return;
    let geo = this.hairGeoCache.get(styleId);
    if (!geo) {
      geo = buildSculptedHairstyleGeometry(styleId, this.skullFit);
      refreshCreaseAttribute(geo);
      this.hairGeoCache.set(styleId, geo);
    }
    this.hairMeshObj.geometry = geo;
    this.hairOutlineObj.geometry = geo;
    this.activeHairStyleId = styleId;
    this.prototypeHairActive = false;
  }

  /**
   * QA/prototype hook: swap in the REN solid-clump hair geometry (see
   * hairClumps.ts) WITHOUT touching the catalog, the appearance data or any
   * template default. Applying any real appearance afterwards restores the
   * catalog hairstyle via setHairStyle(). Returns geometry stats for
   * verification reports, or null when the hair rig is not ready.
   */
  applyRenClumpPrototypeHair(): { clumps: number; vertices: number; triangles: number } | null {
    if (!this.hairMeshObj || !this.hairOutlineObj || !this.skullFit) return null;
    const { geometry, clumps } = buildRenClumpHair(this.skullFit);
    refreshCreaseAttribute(geometry);
    this.hairMeshObj.geometry = geometry;
    this.hairOutlineObj.geometry = geometry;
    this.prototypeHairActive = true;
    const index = geometry.getIndex();
    return {
      clumps,
      vertices: geometry.getAttribute('position').count,
      triangles: index ? index.count / 3 : 0,
    };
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

    // REN TankTop is a dedicated GLB mesh (male template): hidden unless the garment mode is
    // 'fittedTank'. Templates without the mesh (female/neutral) keep the legacy index path.
    const tankTop = this.meshesByName.get('TankTop');
    if (tankTop) this.setGarmentMeshVisible(tankTop, false);
  }

  /** Shows/hides a garment mesh together with its outline and pick-list membership. */
  private setGarmentMeshVisible(mesh: THREE.Object3D, visible: boolean): void {
    mesh.visible = visible;
    const outline = this.outlineMeshes.find((o) => o.name === `${mesh.name}_Outline`);
    if (outline) outline.visible = visible;
    // THREE.Raycaster does not skip invisible objects, so keep the pick list in sync.
    const pickIdx = this.pickableMeshes.indexOf(mesh);
    if (visible && pickIdx < 0) this.pickableMeshes.push(mesh);
    if (!visible && pickIdx >= 0) this.pickableMeshes.splice(pickIdx, 1);
  }

  /** Whether a top garment mesh is hidden by the current garment mode (drives outlines). */
  private isTopGarmentHidden(meshName: string): boolean {
    if (meshName === 'TShirt') {
      return (
        this.currentGarmentMode === 'none' ||
        (this.currentGarmentMode === 'fittedTank' && this.meshesByName.has('TankTop'))
      );
    }
    if (meshName === 'TankTop') {
      return this.currentGarmentMode !== 'fittedTank';
    }
    return false;
  }

  private setGarmentDisplayMode(mode: GarmentDisplayMode): void {
    if (mode === this.currentGarmentMode) return;
    const tshirt = this.meshesByName.get('TShirt');
    if (!tshirt) return;
    const tankTop = this.meshesByName.get('TankTop');
    // Set the mode first so outline refresh below sees the new garment state.
    this.currentGarmentMode = mode;
    if (mode === 'none') {
      // 'none' （無上衣）: hide the whole top garment instead of swapping its index buffer —
      // an empty index would break computeVertexNormals and strand stale normals.
      // Torso picks then land on the Body mesh directly.
      this.setGarmentMeshVisible(tshirt, false);
      if (tankTop) this.setGarmentMeshVisible(tankTop, false);
      this.updateOutlineVisibility();
      return;
    }
    if (mode === 'fittedTank' && tankTop) {
      // REN outfit: the dedicated TankTop mesh replaces the TShirt entirely.
      this.setGarmentMeshVisible(tshirt, false);
      this.setGarmentMeshVisible(tankTop, true);
      this.updateOutlineVisibility();
      return;
    }
    // Legacy index-cut modes (athleticTee / baseSport, and fittedTank on templates
    // without a TankTop mesh): the TShirt is the visible top again.
    if (tankTop) this.setGarmentMeshVisible(tankTop, false);
    this.setGarmentMeshVisible(tshirt, true);
    const attr = this.garmentIndexCache.get(mode) ?? this.garmentIndexCache.get('athleticTee');
    if (!attr) return;
    tshirt.geometry.setIndex(attr);
    // Recompute normals across the newly active triangles so vertices hidden during fittedTank/baseSport
    // never keep stale zero normals when switching back to athleticTee!
    tshirt.geometry.computeVertexNormals();
    this.updateOutlineVisibility();
  }

  /**
   * Applies Phase 3.5 & 3.7 Rich UV Skin Albedo, Eyebrow Styles (4), Facial Hair (5),
   * Body Hair (4 zones), Modular Hairstyles (6), Expressive 512px Eyes & Garment Modes cleanly.
   * Strictly decoupled from TShirt & Shorts colors and from geometric shape/pose!
   */
  applyAppearance(appearance: AppearanceSettings | undefined, irisSizeParam = 50): void {
    const defApp = createDefaultAppearance(this.manifest.genderPreset);
    const app: AppearanceSettings = { ...defApp, ...(appearance ?? {}) };
    this.setGarmentDisplayMode(app.garmentMode ?? 'athleticTee');
    this.setHairStyle(app.hairStyleId ?? defApp.hairStyleId ?? 'short-crisp');

    const bh = app.bodyHair ?? { chest: 0, abdomen: 0, arms: 0, legs: 0 };
    const sig = [
      app.skinHex, app.skinHueShift, app.skinSaturation, app.skinLightness,
      app.skinRoughness, app.skinGloss, app.skinDetail ?? 45, app.skinColorVariation ?? 60,
      app.hairStyleId, app.hairColor, app.eyebrowStyleId, app.eyebrowColor, app.eyebrowDensity ?? 85,
      app.facialHairStyleId, app.facialHairColor, app.facialHairDensity ?? 70, app.facialHairLength ?? 50,
      bh.chest, bh.abdomen, bh.arms, bh.legs,
      app.irisColor, Math.round(irisSizeParam), this.liveMuscleNormalStrength.toFixed(2),
    ].join('|');
    if (sig === this.lastAppearanceSig) return;
    this.lastAppearanceSig = sig;

    // 1. Seam-free 3D Rest-Projected Face (512px) + Body (384px) Albedo & Micro-Detail Uniforms
    const bodyPair = this.materialPairs.get(this.manifest.landmarks.bodyMesh);
    if (bodyPair && this.skinEngine) {
      const faceTex = this.skinEngine.updateFaceTexture(app);
      const bodyTex = this.skinEngine.updateBodyTexture(app);
      if (faceTex) this.celUniforms.uFaceTex.value = faceTex;
      if (bodyTex) this.celUniforms.uBodyTex.value = bodyTex;
      this.celUniforms.uSkinMicroDetail.value.set(
        Math.max(0, Math.min(1, (app.skinDetail ?? 45) / 100)),
        Math.max(0, Math.min(1, this.liveMuscleNormalStrength))
      );
      // Skin specular & rim responsiveness from gloss / roughness
      const gloss = (app.skinGloss ?? 26) / 100;
      const rough = (app.skinRoughness ?? 64) / 100;
      this.celUniforms.uSkinSpecStrength.value = Math.max(0.06, Math.min(0.90, gloss * (1.25 - rough * 0.65)));
    }

    // 2. Modular Hair Color (Hair mesh only — vertex colors carry root-to-tip shading, material color tints hue!)
    const hairPair = this.materialPairs.get('Hair');
    if (hairPair) {
      const hMat = hairPair.toon3 as THREE.MeshToonMaterial;
      hMat.color.set(app.hairColor);
    }

    // 3. Expressive 512px Eye Iris Texture (always active for lifelike catchlights & upper-lid shadow!)
    const eyePair = this.materialPairs.get('Eyes');
    if (eyePair && this.skinEngine) {
      const eyeTex = this.skinEngine.updateExpressiveEyeTexture(app.irisColor, irisSizeParam);
      if (eyeTex) {
        const mat = eyePair.toon3 as THREE.MeshToonMaterial;
        if (mat.map !== eyeTex) {
          mat.map = eyeTex;
          mat.needsUpdate = true;
        }
      }
    }
  }

  setCelSteps(steps: CelStepMode): void {
    if (this.celSteps === steps) return;
    this.celSteps = steps;
    const nextMap = createSmoothCelGradientMap(steps);
    const oldMap = this.gradientMap;
    this.gradientMap = nextMap;
    for (const pair of this.materialPairs.values()) {
      const tm = pair.toon3 as THREE.MeshToonMaterial;
      tm.gradientMap = nextMap;
      tm.needsUpdate = true;
    }
    oldMap.dispose();
  }

  setLightingPresetHints(presetId: LightingPresetId, customFaceSoftness?: number): void {
    const cfg = LIGHTING_PRESETS[presetId] ?? LIGHTING_PRESETS.studio;
    this.celUniforms.uFaceNormalSoftness.value =
      typeof customFaceSoftness === 'number'
        ? Math.max(0, Math.min(1, customFaceSoftness / 100))
        : cfg.faceSoftness;
    this.celUniforms.uRimStrength.value = cfg.rimShaderBoost;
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
    const [gltf, morphPack, vmap] = await Promise.all([
      loader.loadAsync(resolveAssetUrl(manifest.assetPath)),
      loadMpfbMorphPack(manifest.morphTransfer?.morphPackIndexPath, manifest.morphTransfer?.morphPackBinPath),
      loadPrototypeVmap(manifest),
    ]);
    const gradientMap = createSmoothCelGradientMap(3);
    return new HumanPrototypeController(manifest, gltf.scene, gradientMap, morphPack, vmap);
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

      let toonMat: THREE.MeshToonMaterial;
      if (name === 'Eyes') {
        toonMat = new THREE.MeshToonMaterial({
          color: new THREE.Color(0xffffff),
          map: origMap,
          gradientMap: this.gradientMap,
        });
      } else if (name === 'Body') {
        // Seam-free 3D rest-projected high-res Face (512px) + Body Albedo + warm face-softened cel shader!
        toonMat = new THREE.MeshToonMaterial({
          color: new THREE.Color(0xffffff),
          vertexColors: false,
          gradientMap: this.gradientMap,
        });
        attachSemiRealisticCelShader(toonMat, { isSkin: true, uniforms: this.celUniforms });
      } else if (name === 'Hair') {
        toonMat = new THREE.MeshToonMaterial({
          color: new THREE.Color(this.manifest.genderPreset === 'female' ? 0x2b201c : 0x1b1d24),
          vertexColors: true,
          side: THREE.DoubleSide,
          gradientMap: this.gradientMap,
        });
        attachSemiRealisticCelShader(toonMat, { isHair: true, uniforms: this.celUniforms });
      } else {
        // Garments built with baked COLOR_0 shading (TankTop trim bands, Shorts v2 bands)
        // multiply the material color by their vertex colors — one shade deeper on trims.
        // Templates whose garment geometry predates COLOR_0 (e.g. female) keep plain color.
        const useVertexColors =
          (name === 'TankTop' || name === 'Shorts') &&
          Boolean(mesh.geometry.getAttribute('color'));
        toonMat = new THREE.MeshToonMaterial({
          color: origColor,
          vertexColors: useVertexColors,
          gradientMap: this.gradientMap,
        });
        attachSemiRealisticCelShader(toonMat, { uniforms: this.celUniforms });
      }

      let clayColor = 0xcfcac3;
      if (name === 'TShirt') clayColor = 0x9fa6b0;
      else if (name === 'TankTop') clayColor = 0x848b96;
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
        side: name === 'Hair' ? THREE.DoubleSide : THREE.FrontSide,
      });

      this.materialPairs.set(name, { toon3: toonMat, clay: clayMat });
      mesh.material = toonMat;
    }
  }

  private setupOutlines(): void {
    for (const [name, mesh] of this.meshesByName.entries()) {
      if (OUTLINE_EXCLUDED_MESHES.has(name)) continue;
      const mat = name === this.manifest.landmarks.bodyMesh ? this.bodyOutlineMat : this.outlineMat;
      const outline = new THREE.SkinnedMesh(mesh.geometry, mat);
      outline.name = `${name}_Outline`;
      outline.frustumCulled = false;
      outline.castShadow = false;
      outline.receiveShadow = false;
      outline.bind(mesh.skeleton, mesh.bindMatrix);
      outline.morphTargetDictionary = mesh.morphTargetDictionary;
      outline.morphTargetInfluences = mesh.morphTargetInfluences;
      mesh.parent?.add(outline);
      this.outlineMeshes.push(outline);
      // Interior-line crease metric from the geometry itself (Task J2);
      // refreshed on sculpt commits for the deformable meshes.
      refreshCreaseAttribute(mesh.geometry);
    }
  }

  /**
   * Cel eyelashes (Task J1): builds the ink-lash SkinnedMesh from the stock
   * Eyelashes strip + Eyes geometry. The stock strip stays for clay style;
   * in toon style it is hidden and the ink geometry takes its place.
   */
  private setupToonLashes(): void {
    const lashMesh = this.meshesByName.get('Eyelashes');
    const eyesMesh = this.meshesByName.get('Eyes');
    if (!lashMesh || !eyesMesh || !lashMesh.parent) return;
    const geo = this.buildToonLashBufferGeometry();
    if (!geo) return;
    const mat = new THREE.MeshBasicMaterial({
      color: 0x11141c,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.name = 'ToonLashes';
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.bind(lashMesh.skeleton, lashMesh.bindMatrix);
    lashMesh.parent.add(mesh);
    this.toonLashMesh = mesh;
    this.updateLashVisibility();
  }

  private buildToonLashBufferGeometry(): THREE.BufferGeometry | null {
    const lashMesh = this.meshesByName.get('Eyelashes');
    const eyesMesh = this.meshesByName.get('Eyes');
    if (!lashMesh || !eyesMesh) return null;
    const lg = lashMesh.geometry;
    const skinIndexAttr = lg.getAttribute('skinIndex');
    const skinWeightAttr = lg.getAttribute('skinWeight');
    const data = buildToonLashGeometry(
      {
        positions: lg.getAttribute('position').array as Float32Array,
        skinIndex: skinIndexAttr ? (skinIndexAttr.array as Uint16Array) : null,
        skinWeight: skinWeightAttr ? (skinWeightAttr.array as Float32Array) : null,
      },
      eyesMesh.geometry.getAttribute('position').array as Float32Array
    );
    if (!data) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(data.skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(data.skinWeight, 4));
    geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
    geo.computeVertexNormals();
    return geo;
  }

  private refreshToonLashes(): void {
    if (!this.toonLashMesh) return;
    const geo = this.buildToonLashBufferGeometry();
    if (!geo) return;
    this.toonLashMesh.geometry.dispose();
    this.toonLashMesh.geometry = geo;
  }

  private updateLashVisibility(): void {
    const toon = this.currentStyle === 'toon3';
    if (this.toonLashMesh) this.toonLashMesh.visible = toon;
    const lashMesh = this.meshesByName.get('Eyelashes');
    if (lashMesh) lashMesh.visible = !toon;
  }

  /**
   * Adult Anatomy Module setup: a detachable group parented to the pelvis
   * bone (follows every pose), anchored to the front-inferior pelvic surface
   * estimated from the Body rest geometry. Nothing is built or shown until
   * the module is enabled AND the review view is explicitly on.
   */
  private setupAdultAnatomy(): void {
    const pelvisBone = this.bonesByName.get('pelvis');
    const bodyMesh = this.meshesByName.get(this.manifest.landmarks.bodyMesh);
    if (!pelvisBone || !bodyMesh) return;
    this.root.updateMatrixWorld(true);
    const boneWorld = new THREE.Vector3();
    pelvisBone.getWorldPosition(boneWorld);
    const inv = pelvisBone.matrixWorld.clone().invert();
    const anchor = estimatePelvisAnchorLocal(
      bodyMesh.geometry.getAttribute('position').array as Float32Array,
      boneWorld,
      inv
    );
    const group = new THREE.Group();
    group.name = 'JG_AdultAnatomyGroup';
    group.position.copy(anchor);
    // Neutralise the bone's bind rotation so the component's +Z is the
    // character's forward at rest; it still rotates with the bone in poses.
    const boneQuat = new THREE.Quaternion();
    pelvisBone.getWorldQuaternion(boneQuat);
    group.quaternion.copy(boneQuat.invert());
    group.visible = false;
    pelvisBone.add(group);
    this.anatomyGroup = group;
    this.anatomyToonMat = new THREE.MeshToonMaterial({ gradientMap: this.gradientMap });
    this.anatomyClayMat = new THREE.MeshStandardMaterial({ color: 0xb9bdc4, roughness: 0.92 });
  }

  /**
   * Session-only review switch (never persisted; guards live in main.ts).
   * Entering review sets the bottom garment aside (inspection state) so the
   * component can be examined; leaving review always restores it. While the
   * garment is worn (not set aside) the component stays in its compressed
   * tailoring-proxy form (spec §6.1) and can never clip through it.
   */
  setAnatomyReviewOn(on: boolean): void {
    this.anatomyReviewOn = on;
    const shorts = this.meshesByName.get('Shorts');
    if (!shorts) return;
    if (on && !this.anatomyShortsSetAside) {
      this.anatomyShortsWasVisible = shorts.visible;
      this.setGarmentMeshVisible(shorts, false);
      this.anatomyShortsSetAside = true;
      this.anatomyAsideGarmentMode = this.currentGarmentMode;
    } else if (!on && this.anatomyShortsSetAside) {
      this.setGarmentMeshVisible(shorts, this.anatomyShortsWasVisible);
      this.anatomyShortsSetAside = false;
    }
  }

  getAnatomyReviewOn(): boolean {
    return this.anatomyReviewOn;
  }

  /**
   * Syncs the component with the project domain. Rebuilds geometry only when
   * variant/params/form-mode change; recolours from the appearance when the
   * module inherits body skin. Form mode: a worn bottom garment compresses
   * the component to its tailoring proxy (spec §6.1).
   */
  setAdultAnatomy(
    domain: AdultAnatomyDomain | undefined,
    appearance: AppearanceSettings | undefined,
    sculpt: Record<string, number> | undefined
  ): void {
    if (!this.anatomyGroup) return;
    const visible =
      isAnatomyVisible({ domain, templateId: this.manifest.templateId, reviewViewOn: this.anatomyReviewOn }) &&
      this.manifest.ageCategory === 'adult';
    if (!visible || !domain) {
      this.anatomyGroup.visible = false;
      return;
    }
    // Re-wearing a garment during review ends the set-aside: the garment is
    // restored and the component falls back to its tailoring-proxy form, so
    // it can never clip through a worn garment (spec §6.1).
    if (this.anatomyShortsSetAside && this.currentGarmentMode !== this.anatomyAsideGarmentMode) {
      const shorts = this.meshesByName.get('Shorts');
      if (shorts) this.setGarmentMeshVisible(shorts, this.anatomyShortsWasVisible);
      this.anatomyShortsSetAside = false;
    }
    const mode: AnatomyFormMode = this.anatomyShortsSetAside ? 'full' : 'proxy';
    const key = `${domain.variant}|${mode}|${JSON.stringify(domain.params)}`;
    if (key !== this.anatomyCacheKey) {
      const geo = buildAdultAnatomyGeometry(domain.variant, domain.params, mode);
      if (!geo) {
        this.anatomyGroup.visible = false;
        return;
      }
      if (!this.anatomyMesh) {
        this.anatomyMesh = new THREE.Mesh(geo, this.currentStyle === 'toon3' ? this.anatomyToonMat! : this.anatomyClayMat!);
        this.anatomyMesh.name = 'AdultAnatomyMesh';
        this.anatomyMesh.castShadow = true;
        this.anatomyGroup.add(this.anatomyMesh);
        // No inverted-hull outline for this component: at its size the hull
        // expansion swallows the form; the plain toon surface is the neutral
        // anatomical presentation.
      } else {
        this.anatomyMesh.geometry.dispose();
        this.anatomyMesh.geometry = geo;
      }
      this.anatomyCacheKey = key;
    }
    // Anchor scale follows the pelvic sculpt params (never floats: the group
    // is bone-local; only its size tracks pelvisWidth/Depth + height).
    const pw = sculpt?.pelvisWidth ?? 50;
    const pd = sculpt?.pelvisDepth ?? 50;
    const hs = sculpt?.hipSize ?? 50;
    const pelvic = 1 + ((pw + pd + hs) / 3 - 50) * 0.005;
    const heightScale = this.currentHeightMeters / Math.max(0.5, this.manifest.heightMeters);
    this.anatomyGroup.scale.setScalar(Math.max(0.6, Math.min(1.5, pelvic * heightScale)));
    // Skin inheritance (spec §4.1): body skin HSV + module tone offsets.
    if (this.anatomyToonMat && appearance) {
      const col = new THREE.Color(domain.material.inheritBodySkin ? appearance.skinHex : '#dfb9a0');
      const hsl = { h: 0, s: 0, l: 0 };
      col.getHSL(hsl);
      const hue = ((appearance.skinHueShift + domain.material.toneHueShift) / 360) % 1;
      const sat = THREE.MathUtils.clamp((appearance.skinSaturation + domain.material.toneSaturation) / 100, -0.6, 0.6);
      const lig = THREE.MathUtils.clamp((appearance.skinLightness + domain.material.toneLightness) / 100, -0.5, 0.5);
      col.setHSL((hsl.h + hue + 1) % 1, THREE.MathUtils.clamp(hsl.s + sat * 0.4, 0, 1), THREE.MathUtils.clamp(hsl.l + lig * 0.4, 0, 1));
      this.anatomyToonMat.color.copy(col);
    }
    if (this.anatomyMesh) {
      this.anatomyMesh.material = this.currentStyle === 'toon3' ? this.anatomyToonMat! : this.anatomyClayMat!;
    }
    this.anatomyGroup.visible = true;
    this.updateOutlineVisibility();
  }

  applyProject(project: LegacyProjectV1 | StudioProjectDocument): MeasurementsMm {
    // 0. Phase 3.4-3.6 Hybrid Real MPFB2 Morph + Proportional Engine (0ms cached when unchanged!)
    const sculptMap = project.schemaVersion === 2 ? project.shape.sculpt : undefined;
    const sculptResult = this.sculptEngine.applySculpt(sculptMap, this.bonesByName);
    this.livePalmThicknessScale = sculptResult.palmThicknessScale;
    this.liveMuscleNormalStrength = sculptResult.effectiveMuscleNormalStrength;
    this.sculptedRestLocalPos = sculptResult.sculptedBoneLocalPos;
    this.celUniforms.uFaceCenterWorld.value.set(
      sculptResult.faceCenterWorld[0],
      sculptResult.faceCenterWorld[1],
      sculptResult.faceCenterWorld[2]
    );

    if (sculptResult.changed) {
      // Geometry-derived interior lines + ink lashes track the sculpted shape.
      for (const name of [this.manifest.landmarks.bodyMesh, 'TankTop', 'Shorts', 'TShirt']) {
        const m = this.meshesByName.get(name);
        if (m) refreshCreaseAttribute(m.geometry);
      }
      this.refreshToonLashes();
    }

    if (this.hairContainer) {
      this.hairContainer.scale.set(
        sculptResult.headFitScale[0],
        sculptResult.headFitScale[1],
        sculptResult.headFitScale[2]
      );
      this.hairContainer.position.set(
        sculptResult.headFitOffset[0],
        sculptResult.headFitOffset[1],
        sculptResult.headFitOffset[2]
      );
    }

    if (project.schemaVersion === 2) {
      const irisSizeVal = typeof sculptMap?.irisSize === 'number' ? sculptMap.irisSize : 50;
      this.applyAppearance(project.material.appearance, irisSizeVal);
      this.setAdultAnatomy(project.adultAnatomy, project.material.appearance, sculptMap);
      if (project.rendering.celSteps) this.setCelSteps(project.rendering.celSteps);
      this.setLightingPresetHints(
        project.rendering.lightingPreset ?? 'studio',
        project.rendering.faceShadowSoftness
      );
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
        r.wireframe !== this.renderOptions.wireframe ||
        (r.interiorLines ?? true) !== this.renderOptions.interiorLines ||
        Math.abs((r.creaseThreshold ?? 0.16) - this.renderOptions.creaseThreshold) > 1e-6
      ) {
        this.setRenderOptions({
          outlineEnabled: r.outlineEnabled,
          outlineThickness: r.outlineThickness,
          wireframe: r.wireframe,
          interiorLines: r.interiorLines ?? true,
          creaseThreshold: r.creaseThreshold ?? 0.16,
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
    if (this.hairMeshObj) {
      const hairPair = this.materialPairs.get('Hair');
      if (hairPair) {
        this.hairMeshObj.material = style === 'toon3' ? hairPair.toon3 : hairPair.clay;
      }
    }
    if (this.anatomyMesh) {
      this.anatomyMesh.material = style === 'toon3' ? this.anatomyToonMat! : this.anatomyClayMat!;
    }
    this.applyWireframeFlag();
    this.updateOutlineVisibility();
    this.updateLashVisibility();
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
    if (typeof opts.interiorLines === 'boolean') {
      this.renderOptions.interiorLines = opts.interiorLines;
    }
    if (typeof opts.creaseThreshold === 'number' && Number.isFinite(opts.creaseThreshold)) {
      this.renderOptions.creaseThreshold = Math.max(0.05, Math.min(0.8, opts.creaseThreshold));
    }
    this.outlineUniform.value = this.renderOptions.outlineThickness * 0.0015;
    creaseUniforms.uCreaseEnabled.value = this.renderOptions.interiorLines ? 1 : 0;
    creaseUniforms.uCreaseThreshold.value = this.renderOptions.creaseThreshold;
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
      // A top garment hidden by the current garment mode ('none', or TShirt under the
      // TankTop outfit) must keep its outline hidden with its mesh.
      o.visible = show && !this.isTopGarmentHidden(o.name.replace(/_Outline$/, ''));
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
    this.bodyOutlineMat.dispose();
    this.hairOutlineMat.dispose();
    for (const o of this.outlineMeshes) {
      o.parent?.remove(o);
    }
    if (this.hairContainer) {
      this.hairContainer.parent?.remove(this.hairContainer);
      this.hairContainer = null;
    }
    for (const geo of this.hairGeoCache.values()) {
      geo.dispose();
    }
    this.hairGeoCache.clear();
    this.selectionIndicator.parent?.remove(this.selectionIndicator);
    for (const pair of this.materialPairs.values()) {
      pair.toon3.dispose();
      pair.clay.dispose();
    }
    this.skinEngine?.dispose();
  }
}
