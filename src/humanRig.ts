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
import { refreshCreaseAttribute, type CreaseGuideGroove } from './creaseLines';
import { buildToonLashGeometry } from './toonLashes';
import {
  BROW_STYLE_SHAPES,
  browShapeFromSliders,
  buildToonBrowGeometry,
  type BrowShapeParams,
} from './toonBrows';
import { buildToonBeardGeometry } from './toonBeard';
import {
  buildSculptedHairstyleGeometry,
  estimateSkullFitInHeadLocal,
} from './hairLibrary';
import {
  buildRenClumpHair,
  hairParamsFromAppearance,
  normalizeHairParams,
  type HairParams,
} from './hairClumps';
import {
  buildMuscleGrooveGuides,
  buildMuscleGroovePaths,
  computeMuscleStrengths,
  resolveGroupStrengths,
  type MuscleGrooveGroupId,
  type MuscleGroovePath,
} from './muscleGrooves';
import {
  loadMpfbMorphPack,
  loadPrototypeVmap,
  type LoadedMpfbMorphPack,
  type LoadedPrototypeVmap,
} from './mpfbMorphPack';
import { SkinTextureEngine } from './skinTextureEngine';
import { resolveExpressionAuWeights } from './expressionPresets';
import { resolveAssetUrl } from './templates';
import type {
  AnatomicalPartId,
  AppearanceSettings,
  BindingValidationResult,
  CelStepMode,
  FacialHairStyleId,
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
  private toonBrowMesh: THREE.SkinnedMesh | null = null;
  private toonBrowMat: THREE.MeshBasicMaterial | null = null;
  private lastBrowSig = '';
  private lastBrowShape: BrowShapeParams = browShapeFromSliders(BROW_STYLE_SHAPES.natural);
  private toonBeardMesh: THREE.SkinnedMesh | null = null;
  private toonBeardMat: THREE.MeshBasicMaterial | null = null;
  private lastBeardSig = '';
  // Muscle grooves (muscleGrooves.ts): anatomical guide grooves stamped
  // into the Body crease attribute — rendered by the interior-line hull
  // system itself (same material / thickness / threshold as every other
  // interior line). No separate mesh, material or layer exists for them.
  private muscleGroovePaths: MuscleGroovePath[] = [];
  private muscleGrooveStrengths: Record<MuscleGrooveGroupId, number> = { abs: 0, groove3: 0, obliques: 0, pecs: 0 };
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
  private hairGeoCache = new Map<string, THREE.BufferGeometry>();
  private activeHairStyleId: HairStyleId | null = null;
  /** Cache key of the geometry currently on the hair meshes:
   *  styleId + the four user hair parameters (length x3 / volume). */
  private activeHairKey: string | null = null;
  /** True while the QA hook's directly-built clump geometry is on the hair
   *  meshes; the next real setHairStyle() call restores the cached catalog
   *  geometry even if the style id is unchanged. */
  private prototypeHairActive = false;
  private skullFit: ReturnType<typeof estimateSkullFitInHeadLocal> | null = null;

  private constructor(
    manifest: TemplateManifest,
    root: THREE.Group,
    gradientMap: THREE.DataTexture,
    morphPack: LoadedMpfbMorphPack | null,
    vmap: LoadedPrototypeVmap | null,
    expressionPack: LoadedMpfbMorphPack | null = null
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
      vmap,
      expressionPack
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
    this.setupToonBrows();
    this.setupToonBeard();
    this.setupMuscleGrooves();
    this.setupModularHair();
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
    const initStyle: HairStyleId = this.manifest.genderPreset === 'female' ? 'medium-layered' : 'ren-clump';
    const initParams = normalizeHairParams(null);
    const geo = buildSculptedHairstyleGeometry(initStyle, this.skullFit, initParams);
    refreshCreaseAttribute(geo);
    const initKey = HumanPrototypeController.hairCacheKey(initStyle, initParams);
    this.hairGeoCache.set(initKey, geo);
    this.activeHairStyleId = initStyle;
    this.activeHairKey = initKey;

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

  private static hairCacheKey(styleId: HairStyleId, p: HairParams): string {
    return `${styleId}|${p.fringeLength},${p.sideLength},${p.backLength},${p.volume}`;
  }

  private setHairStyle(styleId: HairStyleId, params: HairParams): void {
    if (!this.hairMeshObj || !this.hairOutlineObj || !this.skullFit) return;
    const key = HumanPrototypeController.hairCacheKey(styleId, params);
    if (this.activeHairStyleId === styleId && this.activeHairKey === key && !this.prototypeHairActive) return;
    let geo = this.hairGeoCache.get(key);
    if (!geo) {
      geo = buildSculptedHairstyleGeometry(styleId, this.skullFit, params);
      refreshCreaseAttribute(geo);
      this.hairGeoCache.set(key, geo);
      // Slider drags mint many parameter variants; geometries are small
      // (~4k verts) but the cache must not grow without bound.
      if (this.hairGeoCache.size > 40) {
        for (const [k, g] of this.hairGeoCache) {
          if (k !== key) {
            g.dispose();
            this.hairGeoCache.delete(k);
          }
        }
      }
    }
    this.hairMeshObj.geometry = geo;
    this.hairOutlineObj.geometry = geo;
    this.activeHairStyleId = styleId;
    this.activeHairKey = key;
    this.prototypeHairActive = false;
  }

  /**
   * QA hook: swap in a freshly built REN solid-clump geometry (the
   * registered 'ren-clump' catalog style, see hairClumps.ts) WITHOUT
   * touching the appearance data. Applying any real appearance afterwards
   * restores the cached catalog geometry via setHairStyle(). Returns
   * geometry stats for verification reports, or null when the hair rig is
   * not ready.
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
    this.setHairStyle(
      app.hairStyleId ?? defApp.hairStyleId ?? 'short-crisp',
      hairParamsFromAppearance(app)
    );

    const bh = app.bodyHair ?? { chest: 0, abdomen: 0, arms: 0, legs: 0 };
    const sig = [
      app.skinHex, app.skinHueShift, app.skinSaturation, app.skinLightness,
      app.skinRoughness, app.skinGloss, app.skinDetail ?? 45, app.skinColorVariation ?? 60,
      app.hairStyleId, app.hairColor, app.eyebrowStyleId, app.eyebrowColor, app.eyebrowDensity ?? 85,
      app.browArch ?? '', app.browTailRise ?? '', app.browStraighten ?? '', app.browLength ?? '',
      app.facialHairStyleId, app.facialHairColor, app.facialHairDensity ?? 70, app.facialHairLength ?? 50,
      bh.chest, bh.abdomen, bh.arms, bh.legs,
      app.irisColor, Math.round(irisSizeParam), this.liveMuscleNormalStrength.toFixed(2),
    ].join('|');
    if (sig === this.lastAppearanceSig) return;
    this.lastAppearanceSig = sig;
    this.updateBrowSettings(app);
    this.updateBeardSettings(app);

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
    const [gltf, morphPack, vmap, expressionPack] = await Promise.all([
      loader.loadAsync(resolveAssetUrl(manifest.assetPath)),
      loadMpfbMorphPack(manifest.morphTransfer?.morphPackIndexPath, manifest.morphTransfer?.morphPackBinPath),
      loadPrototypeVmap(manifest),
      // P5 expression pack (separate file; failure degrades to no-expression
      // instead of breaking the model, same contract as the main pack)
      loadMpfbMorphPack('./assets/jg-expression-morphs.json', './assets/jg-expression-morphs.bin'),
    ]);
    const gradientMap = createSmoothCelGradientMap(3);
    return new HumanPrototypeController(manifest, gltf.scene, gradientMap, morphPack, vmap, expressionPack);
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
   * Cel eyebrows (2026-12-31 redo): solid ink-geometry brows swept along a
   * spine sampled from the CURRENT Body surface, replacing the face-texture
   * Gaussian band (which had no volume and never followed the brow morphs).
   * The geometry is style-agnostic — there is no stock brow mesh to fall
   * back to in clay — so it stays visible in both render styles.
   */
  private setupToonBrows(): void {
    const bodyMesh = this.meshesByName.get(this.manifest.landmarks.bodyMesh);
    if (!bodyMesh || !bodyMesh.parent) return;
    const geo = this.buildToonBrowBufferGeometry(this.lastBrowShape, 0.85);
    if (!geo) return;
    this.toonBrowMat = new THREE.MeshBasicMaterial({
      color: 0x251e1a,
      side: THREE.DoubleSide,
      toneMapped: false,
      transparent: true,
    });
    const mesh = new THREE.SkinnedMesh(geo, this.toonBrowMat);
    mesh.name = 'ToonBrows';
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.bind(bodyMesh.skeleton, bodyMesh.bindMatrix);
    bodyMesh.parent.add(mesh);
    this.toonBrowMesh = mesh;
  }

  private buildToonBrowBufferGeometry(
    shape: BrowShapeParams,
    density01: number
  ): THREE.BufferGeometry | null {
    const bodyMesh = this.meshesByName.get(this.manifest.landmarks.bodyMesh);
    if (!bodyMesh) return null;
    const g = bodyMesh.geometry;
    const skinIndexAttr = g.getAttribute('skinIndex');
    const skinWeightAttr = g.getAttribute('skinWeight');
    const lm = this.sculptEngine.getLandmarks();
    const data = buildToonBrowGeometry(
      {
        positions: g.getAttribute('position').array as Float32Array,
        normals: g.getAttribute('normal').array as Float32Array,
        skinIndex: skinIndexAttr ? (skinIndexAttr.array as Uint16Array) : null,
        skinWeight: skinWeightAttr ? (skinWeightAttr.array as Float32Array) : null,
      },
      {
        shape,
        density01,
        eyeY: (lm.eyeL.y + lm.eyeR.y) * 0.5,
        headCenterZ: lm.headCenter.z,
      }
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

  private refreshToonBrows(): void {
    if (!this.toonBrowMesh) return;
    // Rebuild with the last applied shape/density (kept on the rig).
    // Sig layout is arch|tail|straighten|length|density — density is the
    // LAST field (an earlier build read index 1 = tail, so every sculpt-
    // path refresh silently rebuilt the brows at tail/100 density).
    const density = this.lastBrowSig.split('|')[4];
    const geo = this.buildToonBrowBufferGeometry(
      this.lastBrowShape,
      density ? Number(density) / 100 : 0.85
    );
    if (!geo) return;
    this.toonBrowMesh.geometry.dispose();
    this.toonBrowMesh.geometry = geo;
  }

  /**
   * Appearance → brow ink: colour/opacity are free; the four SHAPE sliders
   * (arch / tail rise / straighten / length) rebuild the sweep. The style
   * button only supplies starting values for those sliders — geometry is
   * driven by the resolved shape alone, density alone owns thickness.
   */
  private updateBrowSettings(app: AppearanceSettings): void {
    if (!this.toonBrowMesh || !this.toonBrowMat) return;
    const style = app.eyebrowStyleId ?? 'natural';
    const preset = BROW_STYLE_SHAPES[style];
    const sliders = {
      arch: app.browArch ?? preset.arch,
      tail: app.browTailRise ?? preset.tail,
      straighten: app.browStraighten ?? preset.straighten,
      length: app.browLength ?? preset.length,
    };
    const density = Math.round(app.eyebrowDensity ?? 85);
    this.toonBrowMat.color.set(app.eyebrowColor ?? '#251e1a');
    const d01 = density / 100;
    this.toonBrowMat.opacity = 0.3 + 0.7 * d01;
    this.toonBrowMesh.visible = density >= 2;
    this.lastBrowShape = browShapeFromSliders(sliders);
    const sig = `${sliders.arch}|${sliders.tail}|${sliders.straighten}|${sliders.length}|${density}`;
    if (sig !== this.lastBrowSig) {
      this.lastBrowSig = sig;
      this.refreshToonBrows();
    }
  }

  /**
   * Cel beard (2026-12-31 redo): a SOLID shell patch extracted from the
   * Body surface (toonBeard.ts), replacing the texture stroke field that
   * read as cat scratches. The mesh is created lazily on the first non-none
   * style, bound to the Body skeleton like the brows.
   */
  private setupToonBeard(): void {
    this.toonBeardMat = new THREE.MeshBasicMaterial({
      color: 0x221c18,
      side: THREE.DoubleSide,
      toneMapped: false,
      transparent: true,
    });
  }

  private buildToonBeardBufferGeometry(
    style: FacialHairStyleId,
    density01: number,
    length01: number
  ): THREE.BufferGeometry | null {
    const bodyMesh = this.meshesByName.get(this.manifest.landmarks.bodyMesh);
    if (!bodyMesh) return null;
    const g = bodyMesh.geometry;
    const skinIndexAttr = g.getAttribute('skinIndex');
    const skinWeightAttr = g.getAttribute('skinWeight');
    const indexAttr = g.getIndex();
    const lm = this.sculptEngine.getLandmarks();
    const eyeX = Math.max(0.024, (Math.abs(lm.eyeL.x) + Math.abs(lm.eyeR.x)) * 0.5);
    const eyeDz = Math.max(0.055, (lm.eyeL.z + lm.eyeR.z) * 0.5 - lm.headCenter.z);
    const data = buildToonBeardGeometry(
      {
        positions: g.getAttribute('position').array as Float32Array,
        normals: g.getAttribute('normal').array as Float32Array,
        skinIndex: skinIndexAttr ? (skinIndexAttr.array as Uint16Array) : null,
        skinWeight: skinWeightAttr ? (skinWeightAttr.array as Float32Array) : null,
        index: indexAttr ? (indexAttr.array as Uint32Array) : null,
      },
      {
        mouthY: lm.mouthCenter.y,
        chinY: lm.chinPos.y,
        headCenterX: lm.headCenter.x,
        headCenterZ: lm.headCenter.z,
        radius: Math.hypot(eyeX, eyeDz),
      },
      { style, density01, length01 }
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

  private refreshToonBeard(): void {
    const [style, density, length] = this.lastBeardSig.split('|');
    if (!style || style === 'none') return;
    const geo = this.buildToonBeardBufferGeometry(
      style as FacialHairStyleId,
      density ? Number(density) / 100 : 0.7,
      length ? Number(length) / 100 : 0.5
    );
    if (!geo) return;
    if (!this.toonBeardMesh) {
      const bodyMesh = this.meshesByName.get(this.manifest.landmarks.bodyMesh);
      if (!bodyMesh || !bodyMesh.parent || !this.toonBeardMat) return;
      const mesh = new THREE.SkinnedMesh(geo, this.toonBeardMat);
      mesh.name = 'ToonBeard';
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.bind(bodyMesh.skeleton, bodyMesh.bindMatrix);
      bodyMesh.parent.add(mesh);
      this.toonBeardMesh = mesh;
    } else {
      this.toonBeardMesh.geometry.dispose();
      this.toonBeardMesh.geometry = geo;
    }
  }

  /** Appearance → beard shell: colour/opacity free; style/density/length rebuild. */
  private updateBeardSettings(app: AppearanceSettings): void {
    if (!this.toonBeardMat) return;
    const style = app.facialHairStyleId ?? 'none';
    const density = Math.round(app.facialHairDensity ?? 70);
    const length = Math.round(app.facialHairLength ?? 50);
    this.toonBeardMat.color.set(app.facialHairColor ?? app.hairColor);
    this.toonBeardMat.opacity = 0.35 + 0.65 * (density / 100);
    if (this.toonBeardMesh) {
      this.toonBeardMesh.visible = style !== 'none' && density >= 2;
    }
    const sig = `${style}|${density}|${length}`;
    if (sig !== this.lastBeardSig) {
      this.lastBeardSig = sig;
      if (style !== 'none') this.refreshToonBeard();
      if (this.toonBeardMesh) this.toonBeardMesh.visible = style !== 'none' && density >= 2;
    }
  }

  /**
   * Muscle groove setup: the anatomical paths are defined once from the
   * rest geometry. There is NO mesh or material for the grooves — they
   * live in the Body geometry's `aCrease` attribute and are drawn by the
   * interior-line hull pass. The initial stamp uses the neutral sculpt
   * (subtle lines at rest, like every other interior line).
   */
  private setupMuscleGrooves(): void {
    const bodyMesh = this.meshesByName.get(this.manifest.landmarks.bodyMesh);
    if (!bodyMesh) return;
    const lm = this.sculptEngine.getLandmarks();
    this.muscleGroovePaths = buildMuscleGroovePaths(
      bodyMesh.geometry.getAttribute('position').array as Float32Array,
      lm,
      this.manifest.genderPreset
    );
    if (this.muscleGroovePaths.length === 0) return;
    const guides = this.buildMuscleGrooveGuides(undefined);
    if (guides.length > 0) refreshCreaseAttribute(bodyMesh.geometry, { guides });
  }

  /**
   * Fits the groove paths to the CURRENT Body surface (the sculpt engine
   * has already rewritten positions/normals when this runs from
   * applyProject) and re-derives per-group strengths from the sculpt
   * params. The returned guides are stamped into the Body crease
   * attribute by the caller's refreshCreaseAttribute — the grooves are
   * refreshed in the same pass as the geometry-derived metric, under the
   * same contract.
   */
  private buildMuscleGrooveGuides(sculpt: Record<string, number> | undefined): CreaseGuideGroove[] {
    if (this.muscleGroovePaths.length === 0) return [];
    const bodyMesh = this.meshesByName.get(this.manifest.landmarks.bodyMesh);
    if (!bodyMesh) return [];
    const geo = bodyMesh.geometry;
    this.muscleGrooveStrengths = resolveGroupStrengths(computeMuscleStrengths(sculpt, this.manifest));
    return buildMuscleGrooveGuides(
      {
        positions: geo.getAttribute('position').array as Float32Array,
        normals: geo.getAttribute('normal').array as Float32Array,
      },
      this.muscleGroovePaths,
      this.muscleGrooveStrengths
    );
  }

  /** QA/diagnostics: current per-group groove strengths (0..1). */
  getMuscleGrooveStrengths(): Record<MuscleGrooveGroupId, number> {
    return { ...this.muscleGrooveStrengths };
  }

  applyProject(project: LegacyProjectV1 | StudioProjectDocument): MeasurementsMm {
    // 0. Phase 3.4-3.6 Hybrid Real MPFB2 Morph + Proportional Engine (0ms cached when unchanged!)
    const sculptMap = project.schemaVersion === 2 ? project.shape.sculpt : undefined;
    // P5: expression AU weights resolve from the expression domain and are
    // layered incrementally over the sculpted shape inside the engine.
    const expressionWeights =
      project.schemaVersion === 2 ? resolveExpressionAuWeights(project.expression) : undefined;
    const sculptResult = this.sculptEngine.applySculpt(sculptMap, this.bonesByName, expressionWeights);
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
      // The Body refresh additionally stamps the muscle guide grooves into
      // its crease attribute (fitted to the post-sculpt surface above), so
      // the grooves and the geometric folds share one metric, one pass.
      const grooveGuides = this.buildMuscleGrooveGuides(sculptMap);
      for (const name of [this.manifest.landmarks.bodyMesh, 'TankTop', 'Shorts', 'TShirt']) {
        const m = this.meshesByName.get(name);
        if (m) {
          refreshCreaseAttribute(
            m.geometry,
            name === this.manifest.landmarks.bodyMesh ? { guides: grooveGuides } : undefined
          );
        }
      }
      this.refreshToonLashes();
      this.refreshToonBrows();
      this.refreshToonBeard();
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
    // Muscle grooves need no tail call: they were stamped into the Body
    // crease attribute in the sculpt-changed branch above (their strengths
    // and surface fits depend only on the sculpt, which did not change
    // when that branch is skipped).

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
