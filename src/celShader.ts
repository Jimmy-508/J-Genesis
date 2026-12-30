import * as THREE from 'three';
import type { BackgroundMode, CelStepMode, LightingPresetId } from './types';

export interface CelUniformSet {
  uCelSteps: { value: number };
  uWarmShadowTint: { value: THREE.Color };
  uRimColor: { value: THREE.Color };
  uRimStrength: { value: number };
  uHairSpecStrength: { value: number };
  uSkinSpecStrength: { value: number };
  uFaceNormalSoftness: { value: number };
  uFaceCenterWorld: { value: THREE.Vector3 };
  uFaceTex: { value: THREE.Texture | null };
  uBodyTex: { value: THREE.Texture | null };
  /** vec4(headCenterZ, neckMidY, headTopY, bodyHeight) in rest-pose space */
  uSkinProjBounds: { value: THREE.Vector4 };
  /** vec2(skinDetail01, effectiveMuscleStrength01) */
  uSkinMicroDetail: { value: THREE.Vector2 };
}

export interface StudioLightingConfig {
  id: LightingPresetId;
  label: string;
  keyColor: number;
  keyIntensity: number;
  keyPos: [number, number, number];
  fillColor: number;
  fillIntensity: number;
  fillPos: [number, number, number];
  rimColor: number;
  rimIntensity: number;
  rimPos: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  faceSoftness: number;
  rimShaderBoost: number;
}

export const LIGHTING_PRESETS: Record<LightingPresetId, StudioLightingConfig> = {
  studio: {
    id: 'studio',
    label: '標準攝影棚',
    keyColor: 0xfff5ea,
    keyIntensity: 2.35,
    keyPos: [2.1, 3.0, 2.7],
    fillColor: 0xcfe0ff,
    fillIntensity: 0.72,
    fillPos: [-2.4, 1.8, 1.9],
    rimColor: 0xdbeafe,
    rimIntensity: 1.15,
    rimPos: [-1.4, 2.4, -2.5],
    hemiSky: 0xeef3ff,
    hemiGround: 0x453b38,
    hemiIntensity: 0.78,
    faceSoftness: 0.36,
    rimShaderBoost: 0.24,
  },
  portrait: {
    id: 'portrait',
    label: '柔和人像',
    keyColor: 0xfff1e4,
    keyIntensity: 2.05,
    keyPos: [1.1, 2.4, 3.2],
    fillColor: 0xffe4d6,
    fillIntensity: 0.95,
    fillPos: [-2.0, 2.0, 2.4],
    rimColor: 0xfef3c7,
    rimIntensity: 0.90,
    rimPos: [1.2, 2.5, -2.3],
    hemiSky: 0xfff7f0,
    hemiGround: 0x5c4a44,
    hemiIntensity: 0.92,
    faceSoftness: 0.50,
    rimShaderBoost: 0.20,
  },
  combat: {
    id: 'combat',
    label: '高對比戰鬥',
    keyColor: 0xfff8ee,
    keyIntensity: 2.85,
    keyPos: [2.9, 2.7, 1.8],
    fillColor: 0x8fb3f0,
    fillIntensity: 0.42,
    fillPos: [-2.5, 1.2, 1.4],
    rimColor: 0x93c5fd,
    rimIntensity: 1.65,
    rimPos: [-1.8, 2.5, -2.6],
    hemiSky: 0xcbd9f5,
    hemiGround: 0x262936,
    hemiIntensity: 0.52,
    faceSoftness: 0.24,
    rimShaderBoost: 0.36,
  },
  modeling: {
    id: 'modeling',
    label: '均勻建模光',
    keyColor: 0xffffff,
    keyIntensity: 1.75,
    keyPos: [1.6, 2.8, 3.0],
    fillColor: 0xf0f4fa,
    fillIntensity: 1.25,
    fillPos: [-2.2, 2.1, 2.6],
    rimColor: 0xffffff,
    rimIntensity: 0.75,
    rimPos: [0.0, 2.6, -2.8],
    hemiSky: 0xffffff,
    hemiGround: 0x6b7280,
    hemiIntensity: 1.05,
    faceSoftness: 0.32,
    rimShaderBoost: 0.14,
  },
};

export const BACKGROUND_MODES: Record<BackgroundMode, { label: string; hex: string | null; isChecker: boolean }> = {
  darkGraphite: { label: '深石墨灰', hex: '#181c24', isChecker: false },
  neutralGray: { label: '中性灰', hex: '#49505d', isChecker: false },
  lightGray: { label: '淺灰', hex: '#cfd5df', isChecker: false },
  transparentPreview: { label: '透明輸出預覽', hex: null, isChecker: true },
};

/**
 * Generates an anti-aliased smooth 3-step or 4-step cel luminance ramp texture (128x1)
 * with soft terminator transitions (eliminates harsh nearest-neighbor pixel stair-stepping!).
 */
export function createSmoothCelGradientMap(steps: CelStepMode = 3): THREE.DataTexture {
  const width = 128;
  const data = new Uint8Array(width * 4);
  const smooth = (e0: number, e1: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-5, e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  for (let i = 0; i < width; i++) {
    const t = i / (width - 1);
    let val = 1.0;
    if (steps === 4) {
      // 4-step semi-realistic ramp: deep shadow -> mid-shadow -> soft midtone -> lit
      const s1 = smooth(0.16, 0.24, t);
      const s2 = smooth(0.42, 0.50, t);
      const s3 = smooth(0.70, 0.78, t);
      val = 0.42 + s1 * 0.20 + s2 * 0.20 + s3 * 0.18;
    } else {
      // 3-step No More Heroes 3 inspired ramp: rich shadow -> clean mid -> crisp bright lit
      const s1 = smooth(0.24, 0.34, t);
      const s2 = smooth(0.60, 0.70, t);
      val = 0.46 + s1 * 0.28 + s2 * 0.26;
    }
    const b = Math.round(Math.max(0, Math.min(1, val)) * 255);
    data[i * 4] = b;
    data[i * 4 + 1] = b;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }

  const tex = new THREE.DataTexture(data, width, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Enhances a MeshToonMaterial with:
 * - Warm chromatic shadow terminator tint (prevents dead gray skin shadows!)
 * - Face-specific softened sphere-normal blending (via `aFaceMask` attribute on Body)
 * - Soft skin specular highlight / directional anisotropic comic hair sheen
 * - Clean Fresnel rim light
 */
export function attachSemiRealisticCelShader(
  mat: THREE.MeshToonMaterial,
  opts: {
    isSkin?: boolean;
    isHair?: boolean;
    uniforms: CelUniformSet;
  }
): void {
  const isSkin = Boolean(opts.isSkin);
  const isHair = Boolean(opts.isHair);
  mat.customProgramCacheKey = () => `jg-semireal-cel-v5-skin${isSkin ? 1 : 0}-hair${isHair ? 1 : 0}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWarmShadowTint = opts.uniforms.uWarmShadowTint;
    shader.uniforms.uRimColor = opts.uniforms.uRimColor;
    shader.uniforms.uRimStrength = opts.uniforms.uRimStrength;
    shader.uniforms.uHairSpecStrength = opts.uniforms.uHairSpecStrength;
    shader.uniforms.uSkinSpecStrength = opts.uniforms.uSkinSpecStrength;
    shader.uniforms.uFaceNormalSoftness = opts.uniforms.uFaceNormalSoftness;
    shader.uniforms.uFaceCenterWorld = opts.uniforms.uFaceCenterWorld;
    shader.uniforms.uFaceTex = opts.uniforms.uFaceTex;
    shader.uniforms.uBodyTex = opts.uniforms.uBodyTex;
    shader.uniforms.uSkinProjBounds = opts.uniforms.uSkinProjBounds;
    shader.uniforms.uSkinMicroDetail = opts.uniforms.uSkinMicroDetail;

    if (isSkin) {
      shader.vertexShader =
        'attribute float aFaceMask;\nattribute vec3 aRestPos;\nvarying float vFaceMask;\nvarying vec3 vWorldPosCel;\nvarying vec3 vRestPosCel;\n' +
        shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vFaceMask = aFaceMask;
        vRestPosCel = aRestPos;
        vWorldPosCel = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`
      );

      shader.fragmentShader =
        `uniform vec3 uWarmShadowTint;
        uniform vec3 uRimColor;
        uniform float uRimStrength;
        uniform float uSkinSpecStrength;
        uniform float uFaceNormalSoftness;
        uniform vec3 uFaceCenterWorld;
        uniform sampler2D uFaceTex;
        uniform sampler2D uBodyTex;
        uniform vec4 uSkinProjBounds;
        uniform vec2 uSkinMicroDetail;
        varying float vFaceMask;
        varying vec3 vWorldPosCel;
        varying vec3 vRestPosCel;\n` + shader.fragmentShader;

      // Seam-free 3D rest-projected high-res Face (512px) + Cylindrical Body (512px) albedo!
      // Completely bypasses hm08 non-split UV seam stretching -> 100% crisp symmetric brows, lips & beards!
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          float headCenterZ = uSkinProjBounds.x;
          float neckMidY = uSkinProjBounds.y;
          float headTopY = uSkinProjBounds.z;
          float bodyH = max( 1.0, uSkinProjBounds.w );

          // Cylindrical body projection (u = 0.5 at front +Z, v = 0 at head top, 1 at feet)
          float bodyAngle = atan( vRestPosCel.x, vRestPosCel.z );
          vec2 bodyUv = vec2( fract( 0.5 + bodyAngle / 6.2831853 ), clamp( 1.0 - vRestPosCel.y / bodyH, 0.002, 0.998 ) );
          vec4 bodyCol = texture2D( uBodyTex, bodyUv );

          // Dedicated cylindrical-frontal 512x512 Face projection (10x sharper face, wraps smoothly around jaw/ears!)
          float faceAngle = atan( vRestPosCel.x, vRestPosCel.z - headCenterZ );
          float faceU = clamp( 0.5 + faceAngle / 2.25, 0.002, 0.998 );
          float faceV = clamp( ( headTopY - vRestPosCel.y ) / max( 0.08, headTopY - neckMidY ), 0.002, 0.998 );
          vec4 faceCol = texture2D( uFaceTex, vec2( faceU, faceV ) );

          float faceW =
            smoothstep( neckMidY + 0.006, neckMidY + 0.032, vRestPosCel.y ) *
            ( 1.0 - smoothstep( 0.92, 1.10, abs( faceAngle ) ) );
          diffuseColor.rgb *= mix( bodyCol.rgb, faceCol.rgb, faceW );
        }`
      );

      // Blend facial lighting normal smoothly toward head-center sphere normal (eliminates harsh nose/cheek splits!)
      // Plus subtle seam-free anatomical muscle/skin micro-relief scaled dynamically by bodyFat!
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          float skinDetailAmt = uSkinMicroDetail.x;
          float muscleAmt = uSkinMicroDetail.y;
          if ( skinDetailAmt > 0.01 && vFaceMask < 0.75 ) {
            float px = sin( vRestPosCel.x * 260.0 + vRestPosCel.y * 190.0 ) * cos( vRestPosCel.z * 230.0 );
            float py = cos( vRestPosCel.y * 240.0 - vRestPosCel.x * 210.0 );
            normal = normalize( normal + vec3( px, py, 0.0 ) * ( skinDetailAmt * 0.028 * ( 1.0 - vFaceMask * 0.6 ) ) );
          }
          if ( muscleAmt > 0.02 && vFaceMask < 0.15 ) {
            float ax = abs( vRestPosCel.x );
            float relY = vRestPosCel.y / max( 1.0, uSkinProjBounds.w );
            // Subtle linea alba & abdominal rib/oblique shading contour on anterior torso (softens when fat rises!)
            float absZone = smoothstep( 0.56, 0.62, relY ) * ( 1.0 - smoothstep( 0.72, 0.77, relY ) ) * smoothstep( 0.04, 0.10, vRestPosCel.z ) * ( 1.0 - smoothstep( 0.09, 0.13, ax ) );
            float midGroove = sin( vRestPosCel.x * 48.0 ) * exp( -pow( ax / 0.045, 2.0 ) );
            float absWave = sin( ( relY - 0.58 ) * 92.0 ) * exp( -pow( ( ax - 0.036 ) / 0.032, 2.0 ) );
            normal = normalize( normal + vec3( midGroove * 0.08, absWave * 0.06, 0.0 ) * absZone * muscleAmt );
          }
          if ( vFaceMask > 0.01 && uFaceNormalSoftness > 0.01 ) {
            vec3 sphereWorldDir = normalize( vWorldPosCel - uFaceCenterWorld );
            vec3 sphereViewDir = normalize( ( viewMatrix * vec4( sphereWorldDir, 0.0 ) ).xyz );
            normal = normalize( mix( normal, sphereViewDir, vFaceMask * uFaceNormalSoftness ) );
          }
        }`
      );

      // Warm chromatic terminator + soft skin sheen + crisp rim light
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        vec3 nViewCel = normalize( normal );
        vec3 vDirCel = normalize( vViewPosition );
        vec3 lDirKey = normalize( vec3( 0.45, 0.62, 0.64 ) );
        float ndl = dot( nViewCel, lDirKey );
        // Warm subsurface glow specifically along shadow terminator band (gives living skin warmth!)
        float terminator = exp( -pow( ( ndl - 0.16 ) / 0.24, 2.0 ) );
        outgoingLight += diffuseColor.rgb * uWarmShadowTint * terminator * 0.17;
        // Soft restrained skin specular (controlled by skinGloss & skinRoughness)
        vec3 hDirSkin = normalize( lDirKey + vDirCel );
        float specSkin = pow( max( dot( nViewCel, hDirSkin ), 0.0 ), 26.0 );
        float specBandSkin = smoothstep( 0.42, 0.78, specSkin );
        outgoingLight += vec3( 1.0, 0.94, 0.89 ) * specBandSkin * uSkinSpecStrength * 0.14;
        // Clean Fresnel rim light biased slightly upward
        float fresnelSkin = 1.0 - clamp( dot( nViewCel, vDirCel ), 0.0, 1.0 );
        float rimSkin = smoothstep( 0.66, 0.80, fresnelSkin ) * smoothstep( -0.30, 0.55, nViewCel.y + 0.25 );
        outgoingLight += uRimColor * rimSkin * uRimStrength;
        #include <opaque_fragment>
        `
      );
    } else if (isHair) {
      shader.fragmentShader =
        `uniform vec3 uRimColor;
        uniform float uRimStrength;
        uniform float uHairSpecStrength;\n` + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        vec3 nViewH = normalize( normal );
        vec3 vDirH = normalize( vViewPosition );
        vec3 lDirH = normalize( vec3( 0.48, 0.66, 0.58 ) );
        vec3 hDirH = normalize( lDirH + vDirH );
        // Silky directional comic halo highlight band (refined & non-plastic!)
        float bandCenter = abs( nViewH.y - 0.32 );
        float primarySheen = smoothstep( 0.26, 0.05, bandCenter ) * smoothstep( 0.22, 0.78, dot( nViewH, hDirH ) );
        float secondarySheen = smoothstep( 0.18, 0.04, abs( nViewH.y + 0.06 ) ) * smoothstep( 0.42, 0.86, dot( nViewH, hDirH ) );
        outgoingLight += vec3( 0.52, 0.56, 0.68 ) * ( primarySheen * 0.26 + secondarySheen * 0.10 ) * uHairSpecStrength;
        float fresnelH = 1.0 - clamp( dot( nViewH, vDirH ), 0.0, 1.0 );
        float rimH = smoothstep( 0.64, 0.78, fresnelH ) * smoothstep( -0.25, 0.55, nViewH.y + 0.28 );
        outgoingLight += uRimColor * rimH * ( uRimStrength * 0.75 );
        #include <opaque_fragment>
        `
      );
    } else {
      // Clothing & accessories cel rim
      shader.fragmentShader =
        `uniform vec3 uRimColor;
        uniform float uRimStrength;\n` + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        vec3 nViewC = normalize( normal );
        vec3 vDirC = normalize( vViewPosition );
        float fresnelC = 1.0 - clamp( dot( nViewC, vDirC ), 0.0, 1.0 );
        float rimC = smoothstep( 0.66, 0.80, fresnelC ) * smoothstep( -0.25, 0.55, nViewC.y + 0.25 );
        outgoingLight += uRimColor * rimC * ( uRimStrength * 0.85 );
        #include <opaque_fragment>
        `
      );
    }
  };
}

/**
 * Smart Inverted-Hull Outline Material with:
 * - Per-vertex `aOutlineScale` mask (0.0 inside nostrils, mouth corners, inner eye lids -> ZERO black fragments!)
 * - Camera-distance adaptive thickness scaling so close-ups never look bloated and full-body shots stay crisp!
 */
/**
 * Shared interior-line controls (Task J2). One threshold + enable flag drive
 * every hull material; per-material gain/offset are baked in as constants.
 * The thickness uniform stays the single width control for BOTH the
 * silhouette and the interior lines (one visual language).
 */
export const creaseUniforms = {
  uCreaseThreshold: { value: 0.16 },
  uCreaseEnabled: { value: 1 },
};

export interface OutlineCreaseOptions {
  /** extra expansion factor at full crease (relative to the base mask) */
  gain: number;
  /** added to the shared threshold (e.g. hair needs a higher bar) */
  thresholdOffset: number;
}

export function createSmartOutlineMaterial(
  thicknessUniform: { value: number },
  useVertexOutlineScale: boolean,
  thicknessMultiplier = 1.0,
  crease: OutlineCreaseOptions | null = null
): THREE.MeshNormalMaterial {
  const mat = new THREE.MeshNormalMaterial({
    side: THREE.BackSide,
    depthWrite: true,
  });
  const multStr = thicknessMultiplier.toFixed(3);
  const creaseKey = crease ? `-cr${crease.gain.toFixed(2)}o${crease.thresholdOffset.toFixed(2)}` : '';
  mat.customProgramCacheKey = () =>
    `jg-smart-outline-v6-mask${useVertexOutlineScale ? 1 : 0}-m${multStr}${creaseKey}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uOutlineThickness = thicknessUniform;
    if (crease) {
      shader.uniforms.uCreaseThreshold = creaseUniforms.uCreaseThreshold;
      shader.uniforms.uCreaseEnabled = creaseUniforms.uCreaseEnabled;
    }
    shader.vertexShader =
      `uniform float uOutlineThickness;\n${useVertexOutlineScale ? 'attribute float aOutlineScale;\n' : ''}${crease ? 'attribute float aCrease;\nuniform float uCreaseThreshold;\nuniform float uCreaseEnabled;\n' : ''}` +
      shader.vertexShader;
    const creaseExpr = crease
      ? ` + ( uCreaseEnabled * ${crease.gain.toFixed(3)} * smoothstep( uCreaseThreshold + ${crease.thresholdOffset.toFixed(3)}, uCreaseThreshold + ${(crease.thresholdOffset + 0.12).toFixed(3)}, aCrease ) )`
      : '';
    shader.vertexShader = shader.vertexShader.replace(
      '#include <morphtarget_vertex>',
      `#include <morphtarget_vertex>
      float jgMask = ${useVertexOutlineScale ? 'aOutlineScale' : '1.0'}${creaseExpr};
      vec4 jgMvPos = modelViewMatrix * vec4( transformed, 1.0 );
      float jgDistFactor = clamp( length( jgMvPos.xyz ) / 2.2, 0.38, 1.35 );
      transformed += normalize( objectNormal ) * ( uOutlineThickness * ${multStr} * jgDistFactor * jgMask );`
    );
    // Deep ink navy-charcoal (softer & richer than pure dead #000000 black!)
    shader.fragmentShader = 'void main() {\n  gl_FragColor = vec4( 0.068, 0.072, 0.095, 1.0 );\n}\n';
  };
  return mat;
}
