import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { computeMorphTargetWeights, POSE_KEYS } from './projectSchema';
import { computeModelMeasurementsMm } from './measurements';
import type {
  BindingValidationResult,
  MeasurementsMm,
  ProjectData,
  RenderOptions,
  RenderStyle,
  TemplateManifest,
} from './types';

interface MaterialPair {
  toon3: THREE.Material;
  clay: THREE.Material;
}

const OUTLINE_EXCLUDED_MESHES = new Set(['Eyes', 'Eyelashes', 'MouthInterior']);

/**
 * Creates a crisp 3-step DataTexture gradient map for hard-edge cel shading.
 * Values tuned for semi-realistic NMH3-inspired muscle & facial relief:
 * shadow band (88), midtone band (176), lit band (255).
 */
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
  rimStrength: number,
  hairSpecStrength: number
): void {
  mat.customProgramCacheKey = () =>
    `jg-toon-rim-${rimStrength.toFixed(2)}-hair-${hairSpecStrength.toFixed(2)}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimColor };
    shader.uniforms.uRimStrength = { value: rimStrength };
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
          // Keep crown highlight sleek along angled strand ridges, not a flat circular dot on top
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
  // MeshNormalMaterial skips all scene light & shadow-map shaders (1-instruction ink output!)
  // while natively providing objectNormal, morphTarget, and skinning vertex transforms.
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

export class HumanPrototypeController {
  readonly manifest: TemplateManifest;
  readonly root: THREE.Group;
  readonly meshesByName = new Map<string, THREE.SkinnedMesh>();
  readonly bonesByName = new Map<string, THREE.Bone>();
  readonly bindings: BindingValidationResult;

  private readonly gradientMap: THREE.DataTexture;
  private readonly materialPairs = new Map<string, MaterialPair>();
  private readonly outlineMeshes: THREE.SkinnedMesh[] = [];
  private readonly outlineUniform = { value: 0.0021 };
  private readonly outlineMat: THREE.MeshNormalMaterial;
  private readonly skeletons: THREE.Skeleton[] = [];
  private readonly tmpAxis = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private currentStyle: RenderStyle = 'toon3';
  private renderOptions: RenderOptions = {
    outlineEnabled: true,
    outlineThickness: 1.4,
  };
  // Cache joint-morph state so skeleton.calculateInverses() only runs when joint-shifting morphs change
  private lastJointMorphKey = '';

  private constructor(
    manifest: TemplateManifest,
    root: THREE.Group,
    gradientMap: THREE.DataTexture
  ) {
    this.manifest = manifest;
    this.root = root;
    this.gradientMap = gradientMap;
    this.outlineMat = createOutlineMaterial(this.outlineUniform);

    const skeletonSet = new Set<THREE.Skeleton>();
    root.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        const sm = obj as THREE.SkinnedMesh;
        sm.frustumCulled = false;
        sm.castShadow = true;
        sm.receiveShadow = true;
        this.meshesByName.set(sm.name, sm);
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
    this.bindings = this.validateBindings();
    this.setupMaterials();
    this.setupOutlines();
    this.setRenderOptions(this.renderOptions);
  }

  static async load(manifestUrl: string): Promise<HumanPrototypeController> {
    const manifestRes = await fetch(manifestUrl);
    if (!manifestRes.ok) {
      throw new Error(`無法載入原型清單 ${manifestUrl}（HTTP ${manifestRes.status}）`);
    }
    const manifest = (await manifestRes.json()) as TemplateManifest;

    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(manifest.assetPath);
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
        // Matte cel eyes with crisp iris texture & zero rim glare (RENDERING.md)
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
        attachToonCelEnhancements(toonMat, new THREE.Color(0xdde8f8), 0.24, 0.0);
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

      // Studio Clay material (素模): neutral matte sculpt preserving garment & anatomy contrast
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
      // Share morphTargetInfluences array directly so outline deforms in 100% lockstep!
      outline.morphTargetDictionary = mesh.morphTargetDictionary;
      outline.morphTargetInfluences = mesh.morphTargetInfluences;
      mesh.parent?.add(outline);
      this.outlineMeshes.push(outline);
    }
  }

  /**
   * Re-evaluates the entire character deterministically from neutral bind pose:
   *   1. Aggregate morph target weights from neutral 50
   *   2. Apply morph weights to all synchronized meshes (body, eyes, eyelashes, garments, hair + outlines)
   *   3. Update skeleton rest positions + morph-driven joint shifts; recompute inverse bind matrices
   *      ONLY when joint-shifting morph weights change (major Intel UHD 630 FPS optimization!)
   *   4. Apply local pose rotations (rightElbowDeg, rightIndexPipDeg)
   *   5. Apply render style (independent of geometry)
   */
  applyProject(project: ProjectData): MeasurementsMm {
    const morphWeights = computeMorphTargetWeights(project, this.manifest);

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

    // Build signature of morph targets that actually shift bone joint positions
    const jointOffsets = this.manifest.skeleton.morphJointLocalOffsets;
    const jointKeyParts: string[] = [];
    for (const tName of Object.keys(jointOffsets)) {
      jointKeyParts.push(`${tName}:${(morphWeights[tName] ?? 0).toFixed(5)}`);
    }
    const jointMorphKey = jointKeyParts.join('|');

    if (jointMorphKey !== this.lastJointMorphKey) {
      this.lastJointMorphKey = jointMorphKey;
      const restMap = this.manifest.skeleton.restLocalPositions;
      for (const [bName, bone] of this.bonesByName.entries()) {
        const rest = restMap[bName];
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
    } else {
      // Reset pose rotations cleanly before applying current angles
      for (const key of POSE_KEYS) {
        const bone = this.bonesByName.get(this.manifest.poseControls[key].bone);
        if (bone) bone.quaternion.identity();
      }
    }

    for (const key of POSE_KEYS) {
      const def = this.manifest.poseControls[key];
      const deg = project.pose[key];
      const bone = this.bonesByName.get(def.bone);
      if (!bone) continue;
      this.tmpAxis.set(def.localAxis[0], def.localAxis[1], def.localAxis[2]).normalize();
      this.tmpQuat.setFromAxisAngle(this.tmpAxis, THREE.MathUtils.degToRad(deg));
      bone.quaternion.copy(this.tmpQuat);
    }

    this.root.updateMatrixWorld(true);
    for (const skel of this.skeletons) {
      skel.update();
    }

    this.setStyle(project.style);
    return computeModelMeasurementsMm(this.meshesByName, this.manifest);
  }

  setStyle(style: RenderStyle): void {
    this.currentStyle = style;
    for (const [name, mesh] of this.meshesByName.entries()) {
      const pair = this.materialPairs.get(name);
      if (!pair) continue;
      mesh.material = style === 'toon3' ? pair.toon3 : pair.clay;
    }
    this.updateOutlineVisibility();
  }

  setRenderOptions(opts: Partial<RenderOptions>): void {
    if (typeof opts.outlineEnabled === 'boolean') {
      this.renderOptions.outlineEnabled = opts.outlineEnabled;
    }
    if (typeof opts.outlineThickness === 'number' && Number.isFinite(opts.outlineThickness)) {
      this.renderOptions.outlineThickness = Math.max(0.5, Math.min(3.0, opts.outlineThickness));
    }
    // Map UI thickness 0.5..3.0 -> 0.00075..0.0045 meters
    this.outlineUniform.value = this.renderOptions.outlineThickness * 0.0015;
    this.updateOutlineVisibility();
  }

  getRenderOptions(): RenderOptions {
    return { ...this.renderOptions };
  }

  private updateOutlineVisibility(): void {
    const show = this.currentStyle === 'toon3' && this.renderOptions.outlineEnabled;
    for (const o of this.outlineMeshes) {
      o.visible = show;
    }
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
    for (const pair of this.materialPairs.values()) {
      pair.toon3.dispose();
      pair.clay.dispose();
    }
  }
}
