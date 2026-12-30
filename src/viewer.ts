import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BACKGROUND_MODES, LIGHTING_PRESETS } from './celShader';
import type { SkeletonGizmoCallbacks, SkeletonVisualizer } from './skeletonVisualizer';
import type { BackgroundMode, CameraPreset, LightingPresetId, ProjectionMode, QualityPreset } from './types';

export interface CameraTargetProviders {
  getHeadTarget: () => THREE.Vector3;
  getRightHandTarget: () => THREE.Vector3;
  getLeftHandTarget: () => THREE.Vector3;
  getRightElbowTarget: () => THREE.Vector3;
  getShoulderCenterTarget: () => THREE.Vector3;
  getHeightMeters: () => number;
}

interface CameraTransition {
  startTime: number;
  durationMs: number;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
}

export class ViewportScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly perspCamera: THREE.PerspectiveCamera;
  readonly orthoCamera: THREE.OrthographicCamera;
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  readonly controls: OrbitControls;

  private readonly host: HTMLElement;
  private readonly resizeObserver: ResizeObserver;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly floorMesh: THREE.Mesh;
  private readonly gridHelper: THREE.GridHelper;
  private readonly axesHelper: THREE.AxesHelper;
  private currentLightingPreset: LightingPresetId = 'studio';
  private currentBackgroundMode: BackgroundMode = 'darkGraphite';

  private providers: CameraTargetProviders | null = null;
  private currentPreset: CameraPreset = 'front';
  private projectionMode: ProjectionMode = 'perspective';
  private qualityPreset: QualityPreset = 'auto';
  private rafId = 0;

  // Smooth transition & idle throttling state
  private transition: CameraTransition | null = null;
  private dirtyFrames = 12;
  private continuousBenchmark = false;
  private isHidden = false;
  private isContextLost = false;
  private lastShadowUpdateMs = 0;
  private shadowSettleTimer: number | null = null;

  // FPS tracking
  private fpsFrames = 0;
  private fpsLastTime = performance.now();
  private lastFps = 0;

  // Callbacks
  private onFpsUpdate: ((fps: number) => void) | null = null;
  private onBeforeRender: (() => void) | null = null;
  private onCameraOrientation: ((cam: THREE.Camera) => void) | null = null;
  private onSingleTap: ((ndcX: number, ndcY: number) => void) | null = null;
  private onDoubleTap: ((ndcX: number, ndcY: number) => void) | null = null;
  private onContextStatus: ((lost: boolean) => void) | null = null;
  private skeletonVisualizer: SkeletonVisualizer | null = null;
  private skeletonCallbacks: SkeletonGizmoCallbacks | null = null;
  private gizmoCapturedPointerId: number | null = null;

  // Pointer gesture disambiguation (mouse + touch + stylus)
  private activePointers = new Map<number, { x: number; y: number }>();
  private gestureStartPos: { x: number; y: number } | null = null;
  private gestureStartTime = 0;
  private gestureMaxPointers = 0;
  private gestureMoved = false;
  private lastTapTime = 0;
  private lastTapPos: { x: number; y: number } | null = null;
  private pendingSingleTapTimer: number | null = null;

  constructor(host: HTMLElement) {
    this.host = host;
    const width = Math.max(host.clientWidth, 320);
    const height = Math.max(host.clientHeight, 240);
    const aspect = width / height;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(width, height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x181c24);

    this.perspCamera = new THREE.PerspectiveCamera(34, aspect, 0.04, 30);
    this.orthoCamera = new THREE.OrthographicCamera(-aspect, aspect, 1, -1, 0.04, 30);
    this.camera = this.perspCamera;

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.minDistance = 0.18;
    this.controls.maxDistance = 7.5;
    this.controls.screenSpacePanning = true;
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    this.controls.addEventListener('start', () => {
      // Manual user drag/zoom cancels any programmatic camera transition smoothly
      this.transition = null;
      this.requestFrames(18);
    });
    this.controls.addEventListener('change', () => {
      this.requestFrames(10);
    });

    const lights = this.setupWorldLighting();
    this.keyLight = lights.keyLight;
    this.fillLight = lights.fillLight;
    this.rimLight = lights.rimLight;
    this.hemiLight = lights.hemiLight;
    this.setLightingPreset('studio');
    const stage = this.setupStageFloor();
    this.floorMesh = stage.floor;
    this.gridHelper = stage.grid;
    this.axesHelper = new THREE.AxesHelper(0.65);
    this.axesHelper.visible = false;
    this.scene.add(this.axesHelper);

    this.setQualityPreset('auto');
    this.setCameraPreset('front', false);

    this.bindPointerGestures();
    this.bindLifecycleEvents();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(host);
    this.startLoop();
  }

  private setupWorldLighting(): {
    keyLight: THREE.DirectionalLight;
    fillLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    hemiLight: THREE.HemisphereLight;
  } {
    const keyLight = new THREE.DirectionalLight(0xfff5ea, 2.35);
    keyLight.position.set(2.1, 3.0, 2.7);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 9.0;
    keyLight.shadow.camera.left = -1.35;
    keyLight.shadow.camera.right = 1.35;
    keyLight.shadow.camera.top = 2.25;
    keyLight.shadow.camera.bottom = -0.25;
    keyLight.shadow.bias = -0.00035;
    keyLight.shadow.normalBias = 0.018;
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xcfe0ff, 0.72);
    fillLight.position.set(-2.4, 1.8, 1.9);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xdbeafe, 1.15);
    rimLight.position.set(-1.4, 2.4, -2.5);
    this.scene.add(rimLight);

    const hemiLight = new THREE.HemisphereLight(0xeef3ff, 0x453b38, 0.78);
    this.scene.add(hemiLight);

    return { keyLight, fillLight, rimLight, hemiLight };
  }

  setLightingPreset(presetId: LightingPresetId): void {
    const cfg = LIGHTING_PRESETS[presetId] ?? LIGHTING_PRESETS.studio;
    this.currentLightingPreset = cfg.id;
    this.keyLight.color.setHex(cfg.keyColor);
    this.keyLight.intensity = cfg.keyIntensity;
    this.keyLight.position.set(cfg.keyPos[0], cfg.keyPos[1], cfg.keyPos[2]);
    this.fillLight.color.setHex(cfg.fillColor);
    this.fillLight.intensity = cfg.fillIntensity;
    this.fillLight.position.set(cfg.fillPos[0], cfg.fillPos[1], cfg.fillPos[2]);
    this.rimLight.color.setHex(cfg.rimColor);
    this.rimLight.intensity = cfg.rimIntensity;
    this.rimLight.position.set(cfg.rimPos[0], cfg.rimPos[1], cfg.rimPos[2]);
    this.hemiLight.color.setHex(cfg.hemiSky);
    this.hemiLight.groundColor.setHex(cfg.hemiGround);
    this.hemiLight.intensity = cfg.hemiIntensity;
    this.markShadowDirty();
    this.requestFrames(8);
  }

  getLightingPreset(): LightingPresetId {
    return this.currentLightingPreset;
  }

  setBackgroundMode(mode: BackgroundMode): void {
    const cfg = BACKGROUND_MODES[mode] ?? BACKGROUND_MODES.darkGraphite;
    this.currentBackgroundMode = mode;
    if (cfg.isChecker) {
      this.scene.background = null;
      this.renderer.setClearColor(0x000000, 0);
      this.host.classList.add('transparent-checker-bg');
      this.floorMesh.visible = false;
    } else {
      this.host.classList.remove('transparent-checker-bg');
      this.scene.background = new THREE.Color(cfg.hex!);
      this.renderer.setClearColor(new THREE.Color(cfg.hex!), 1);
      this.floorMesh.visible = true;
    }
    this.requestFrames(8);
  }

  getBackgroundMode(): BackgroundMode {
    return this.currentBackgroundMode;
  }

  private setupStageFloor(): { floor: THREE.Mesh; grid: THREE.GridHelper } {
    const floorGeo = new THREE.CircleGeometry(1.5, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x222733,
      roughness: 0.95,
      metalness: 0.0,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.001;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const grid = new THREE.GridHelper(2.4, 24, 0x3d4759, 0x2b3240);
    grid.position.y = 0.0;
    this.scene.add(grid);
    return { floor, grid };
  }

  private bindPointerGestures(): void {
    const el = this.renderer.domElement;

    // Capture-phase hook: FK Gizmo Rings, IK Handles & Skeleton Joint Spheres take strict priority
    // over OrbitControls & body picking so dragging a joint NEVER rotates the camera!
    el.addEventListener(
      'pointerdown',
      (ev) => {
        if (!this.skeletonVisualizer || !this.skeletonCallbacks) return;
        if (ev.pointerType === 'mouse' && ev.button !== 0) return;
        const rect = el.getBoundingClientRect();
        const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
        const captured = this.skeletonVisualizer.handlePointerDown(
          ndcX,
          ndcY,
          ev.clientX,
          ev.clientY,
          rect,
          this.camera,
          this.skeletonCallbacks
        );
        if (captured) {
          this.gizmoCapturedPointerId = ev.pointerId;
          this.controls.enabled = false;
          try {
            el.setPointerCapture(ev.pointerId);
          } catch {
            // Synthetic events in automated tests may not have active pointerId
          }
          this.requestFrames(16);
          ev.stopImmediatePropagation();
          ev.preventDefault();
        }
      },
      { capture: true }
    );

    el.addEventListener(
      'pointermove',
      (ev) => {
        if (this.gizmoCapturedPointerId !== ev.pointerId || !this.skeletonVisualizer || !this.skeletonCallbacks) {
          return;
        }
        const rect = el.getBoundingClientRect();
        const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
        this.skeletonVisualizer.handlePointerMove(
          ndcX,
          ndcY,
          ev.clientX,
          ev.clientY,
          this.camera,
          this.skeletonCallbacks
        );
        this.requestFrames(12);
        ev.stopImmediatePropagation();
      },
      { capture: true }
    );

    const releaseGizmo = (ev: PointerEvent) => {
      if (this.gizmoCapturedPointerId !== ev.pointerId) return;
      this.gizmoCapturedPointerId = null;
      this.controls.enabled = true;
      if (this.skeletonVisualizer && this.skeletonCallbacks) {
        this.skeletonVisualizer.handlePointerUp(this.skeletonCallbacks);
      }
      this.requestFrames(10);
      ev.stopImmediatePropagation();
    };
    el.addEventListener('pointerup', releaseGizmo, { capture: true });
    el.addEventListener('pointercancel', releaseGizmo, { capture: true });

    el.addEventListener('pointerdown', (ev) => {
      this.requestFrames(16);
      // Only track primary button for mouse; all touches/stylus for touch/pen
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;

      this.activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (this.activePointers.size === 1) {
        this.gestureStartPos = { x: ev.clientX, y: ev.clientY };
        this.gestureStartTime = performance.now();
        this.gestureMaxPointers = 1;
        this.gestureMoved = false;
      } else {
        this.gestureMaxPointers = Math.max(this.gestureMaxPointers, this.activePointers.size);
        this.gestureMoved = true; // multi-touch pinch/pan never counts as click selection
      }
    });

    el.addEventListener('pointermove', (ev) => {
      if (!this.activePointers.has(ev.pointerId)) return;
      this.requestFrames(12);
      this.activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (this.gestureStartPos && !this.gestureMoved) {
        const dist = Math.hypot(
          ev.clientX - this.gestureStartPos.x,
          ev.clientY - this.gestureStartPos.y
        );
        if (dist >= 6) {
          this.gestureMoved = true;
        }
      }
    });

    const handleEnd = (ev: PointerEvent, cancelled: boolean) => {
      const wasTracked = this.activePointers.delete(ev.pointerId);
      if (!wasTracked || cancelled) return;

      const elapsed = performance.now() - this.gestureStartTime;
      const isCleanTap =
        this.activePointers.size === 0 &&
        this.gestureMaxPointers === 1 &&
        !this.gestureMoved &&
        elapsed < 340 &&
        this.gestureStartPos !== null;

      if (!isCleanTap) return;

      const rect = el.getBoundingClientRect();
      const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;

      const now = performance.now();
      const isDouble =
        this.lastTapPos !== null &&
        now - this.lastTapTime < 320 &&
        Math.hypot(ev.clientX - this.lastTapPos.x, ev.clientY - this.lastTapPos.y) < 18;

      if (isDouble) {
        if (this.pendingSingleTapTimer !== null) {
          window.clearTimeout(this.pendingSingleTapTimer);
          this.pendingSingleTapTimer = null;
        }
        this.lastTapTime = 0;
        this.lastTapPos = null;
        this.onDoubleTap?.(ndcX, ndcY);
      } else {
        this.lastTapTime = now;
        this.lastTapPos = { x: ev.clientX, y: ev.clientY };
        // Fire single-tap selection immediately for responsive feedback
        this.onSingleTap?.(ndcX, ndcY);
      }
    };

    el.addEventListener('pointerup', (ev) => handleEnd(ev, false));
    el.addEventListener('pointercancel', (ev) => handleEnd(ev, true));
    el.addEventListener('wheel', () => this.requestFrames(16), { passive: true });
  }

  private bindLifecycleEvents(): void {
    document.addEventListener('visibilitychange', () => {
      this.isHidden = document.hidden;
      if (!this.isHidden) this.requestFrames(10);
    });

    const canvas = this.renderer.domElement;
    canvas.addEventListener('webglcontextlost', (ev) => {
      ev.preventDefault();
      this.isContextLost = true;
      this.onContextStatus?.(true);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.isContextLost = false;
      this.renderer.shadowMap.needsUpdate = true;
      this.requestFrames(20);
      this.onContextStatus?.(false);
    });
  }

  setTargetProviders(providers: CameraTargetProviders): void {
    this.providers = providers;
  }

  setFpsCallback(cb: (fps: number) => void): void {
    this.onFpsUpdate = cb;
  }

  setBeforeRenderCallback(cb: () => void): void {
    this.onBeforeRender = cb;
  }

  setCameraOrientationCallback(cb: (cam: THREE.Camera) => void): void {
    this.onCameraOrientation = cb;
  }

  setTapCallbacks(
    onSingleTap: (ndcX: number, ndcY: number) => void,
    onDoubleTap: (ndcX: number, ndcY: number) => void
  ): void {
    this.onSingleTap = onSingleTap;
    this.onDoubleTap = onDoubleTap;
  }

  setContextStatusCallback(cb: (lost: boolean) => void): void {
    this.onContextStatus = cb;
  }

  attachSkeletonVisualizer(visualizer: SkeletonVisualizer, callbacks: SkeletonGizmoCallbacks): void {
    this.skeletonVisualizer = visualizer;
    this.skeletonCallbacks = callbacks;
    this.scene.add(visualizer.group);
  }

  captureThumbnailDataUrl(width = 160, height = 200): string {
    this.renderOnce();
    try {
      const src = this.renderer.domElement;
      const off = document.createElement('canvas');
      off.width = width;
      off.height = height;
      const ctx = off.getContext('2d');
      if (!ctx) return '';
      const srcAspect = src.width / Math.max(1, src.height);
      const dstAspect = width / height;
      let sx = 0;
      let sy = 0;
      let sw = src.width;
      let sh = src.height;
      if (srcAspect > dstAspect) {
        sw = src.height * dstAspect;
        sx = (src.width - sw) * 0.5;
      } else {
        sh = src.width / dstAspect;
        sy = (src.height - sh) * 0.5;
      }
      ctx.fillStyle = '#141821';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(src, sx, sy, sw, sh, 0, 0, width, height);
      return off.toDataURL('image/webp', 0.82);
    } catch {
      return '';
    }
  }

  setContinuousBenchmarkMode(enabled: boolean): void {
    this.continuousBenchmark = enabled;
    if (enabled) this.requestFrames(60);
  }

  requestFrames(count = 12): void {
    this.dirtyFrames = Math.max(this.dirtyFrames, count);
  }

  getLastFps(): number {
    return this.lastFps;
  }

  getCurrentPreset(): CameraPreset {
    return this.currentPreset;
  }

  getProjectionMode(): ProjectionMode {
    return this.projectionMode;
  }

  getQualityPreset(): QualityPreset {
    return this.qualityPreset;
  }

  getCameraState(): { position: [number, number, number]; target: [number, number, number] } {
    return {
      position: [
        +this.camera.position.x.toFixed(4),
        +this.camera.position.y.toFixed(4),
        +this.camera.position.z.toFixed(4),
      ],
      target: [
        +this.controls.target.x.toFixed(4),
        +this.controls.target.y.toFixed(4),
        +this.controls.target.z.toFixed(4),
      ],
    };
  }

  markShadowDirty(forceNow = false): void {
    const now = performance.now();
    if (forceNow || now - this.lastShadowUpdateMs >= 160) {
      this.renderer.shadowMap.needsUpdate = true;
      this.lastShadowUpdateMs = now;
      this.requestFrames(6);
    } else {
      if (this.shadowSettleTimer !== null) window.clearTimeout(this.shadowSettleTimer);
      this.shadowSettleTimer = window.setTimeout(() => {
        this.shadowSettleTimer = null;
        this.renderer.shadowMap.needsUpdate = true;
        this.lastShadowUpdateMs = performance.now();
        this.requestFrames(4);
      }, 160);
    }
  }

  setGridVisible(visible: boolean): void {
    this.gridHelper.visible = visible;
    this.requestFrames(4);
  }

  setShadowVisible(visible: boolean): void {
    this.keyLight.castShadow = visible;
    this.floorMesh.receiveShadow = visible;
    this.renderer.shadowMap.enabled = visible;
    this.markShadowDirty(true);
  }

  setAxesVisible(visible: boolean): void {
    this.axesHelper.visible = visible;
    this.requestFrames(4);
  }

  setBackgroundColor(hex: string): void {
    this.scene.background = new THREE.Color(hex);
    this.requestFrames(4);
  }

  setQualityPreset(preset: QualityPreset): void {
    this.qualityPreset = preset;
    const rawDpr = window.devicePixelRatio || 1;
    let dpr = Math.min(rawDpr, 1.25);
    let shadowSize = 1024;
    if (preset === 'low') {
      dpr = 1.0;
      shadowSize = 512;
    } else if (preset === 'medium') {
      dpr = Math.min(rawDpr, 1.25);
      shadowSize = 1024;
    } else if (preset === 'high') {
      dpr = Math.min(rawDpr, 2.0);
      shadowSize = 2048;
    } else {
      // Auto: crisp & sustained >=45-60 FPS on Intel UHD 630 & mobile devices
      dpr = Math.min(rawDpr, 1.25);
      shadowSize = 1024;
    }
    this.renderer.setPixelRatio(dpr);
    if (this.keyLight.shadow.mapSize.width !== shadowSize) {
      this.keyLight.shadow.mapSize.set(shadowSize, shadowSize);
      if (this.keyLight.shadow.map) {
        this.keyLight.shadow.map.dispose();
        this.keyLight.shadow.map = null;
      }
      this.markShadowDirty(true);
    }
    this.handleResize();
  }

  private syncOrthoFrustum(): void {
    const width = Math.max(this.host.clientWidth, 160);
    const height = Math.max(this.host.clientHeight, 160);
    const aspect = width / height;
    const dist = Math.max(0.25, this.camera.position.distanceTo(this.controls.target));
    const halfH = dist * Math.tan(THREE.MathUtils.degToRad(this.perspCamera.fov * 0.5));
    this.orthoCamera.left = -halfH * aspect;
    this.orthoCamera.right = halfH * aspect;
    this.orthoCamera.top = halfH;
    this.orthoCamera.bottom = -halfH;
    this.orthoCamera.zoom = 1;
    this.orthoCamera.updateProjectionMatrix();
  }

  setProjectionMode(mode: ProjectionMode): void {
    if (this.projectionMode === mode) return;
    const prevPos = this.camera.position.clone();
    const prevTarget = this.controls.target.clone();
    this.projectionMode = mode;

    if (mode === 'orthographic') {
      this.orthoCamera.position.copy(prevPos);
      this.orthoCamera.lookAt(prevTarget);
      this.camera = this.orthoCamera;
      this.syncOrthoFrustum();
    } else {
      // Adjust perspective distance if user zoomed in ortho
      const orthoZoom = Math.max(0.2, this.orthoCamera.zoom);
      const offset = prevPos.clone().sub(prevTarget).divideScalar(orthoZoom);
      this.perspCamera.position.copy(prevTarget).add(offset);
      this.perspCamera.lookAt(prevTarget);
      this.camera = this.perspCamera;
    }
    this.controls.object = this.camera;
    this.controls.target.copy(prevTarget);
    this.controls.update();
    this.requestFrames(10);
  }

  animateCameraTo(toPos: THREE.Vector3, toTarget: THREE.Vector3, durationMs = 340): void {
    if (durationMs <= 0) {
      this.transition = null;
      this.camera.position.copy(toPos);
      this.controls.target.copy(toTarget);
      this.camera.lookAt(toTarget);
      if (this.projectionMode === 'orthographic') this.syncOrthoFrustum();
      this.controls.update();
      this.renderOnce();
      return;
    }
    this.transition = {
      startTime: performance.now(),
      durationMs,
      fromPos: this.camera.position.clone(),
      toPos: toPos.clone(),
      fromTarget: this.controls.target.clone(),
      toTarget: toTarget.clone(),
    };
    this.requestFrames(30);
  }

  focusOnPoint(
    target: THREE.Vector3,
    distance: number,
    viewAngles?: { azDeg: number; elDeg: number },
    animate = true
  ): void {
    let dir: THREE.Vector3;
    if (viewAngles) {
      const az = THREE.MathUtils.degToRad(viewAngles.azDeg);
      const el = THREE.MathUtils.degToRad(viewAngles.elDeg);
      const ce = Math.cos(el);
      dir = new THREE.Vector3(Math.sin(az) * ce, Math.sin(el), Math.cos(az) * ce).normalize();
    } else {
      dir = this.camera.position.clone().sub(this.controls.target);
      if (dir.lengthSq() < 1e-5) dir.set(0, 0.1, 1);
      dir.normalize();
    }
    const nextPos = target.clone().addScaledVector(dir, distance);
    this.animateCameraTo(nextPos, target, animate ? 340 : 0);
  }

  setCameraPreset(preset: CameraPreset, animate = false): void {
    this.currentPreset = preset;
    const h = this.providers ? this.providers.getHeightMeters() : 1.74;
    const midY = h * 0.505;
    // Slightly adapt full-body distance for narrow portrait screens so full body stays framed with breathing room
    const aspect = Math.max(this.host.clientWidth, 160) / Math.max(this.host.clientHeight, 160);
    const portraitBoost = aspect < 0.85 ? Math.min(1.55, 0.95 / aspect) : 1.0;
    const fullDist = h * 1.98 * portraitBoost;

    const head = this.providers ? this.providers.getHeadTarget() : new THREE.Vector3(0, 1.60, 0.08);
    const rHand = this.providers
      ? this.providers.getRightHandTarget()
      : new THREE.Vector3(-0.48, 1.04, 0.28);
    const lHand = this.providers
      ? this.providers.getLeftHandTarget()
      : new THREE.Vector3(0.48, 1.04, 0.28);
    const rElbow = this.providers
      ? this.providers.getRightElbowTarget()
      : new THREE.Vector3(-0.37, 1.20, 0.02);
    const shCenter = this.providers
      ? this.providers.getShoulderCenterTarget()
      : new THREE.Vector3(0, 1.39, 0.02);

    const nextTarget = new THREE.Vector3(0, midY, 0.04);
    const nextPos = new THREE.Vector3(0, midY + 0.05, 0.04 + fullDist);

    const orbitFull = (azDeg: number, elOffset = 0.05) => {
      const rad = THREE.MathUtils.degToRad(azDeg);
      nextTarget.set(0, midY, 0.04);
      nextPos.set(
        Math.sin(rad) * fullDist,
        midY + elOffset,
        0.04 + Math.cos(rad) * fullDist
      );
    };

    switch (preset) {
      case 'front':
        orbitFull(0);
        break;
      case 'frontLeft45':
        orbitFull(45);
        break;
      case 'leftSide':
        orbitFull(90);
        break;
      case 'backLeft45':
        orbitFull(135);
        break;
      case 'back':
        orbitFull(180);
        break;
      case 'backRight45':
        orbitFull(-135);
        break;
      case 'rightSide':
      case 'side':
        orbitFull(-90);
        break;
      case 'frontRight45':
        orbitFull(-45);
        break;
      case 'isometric': {
        const az = THREE.MathUtils.degToRad(-38);
        const el = THREE.MathUtils.degToRad(24);
        const d = fullDist * 1.05;
        nextTarget.set(0, midY, 0.04);
        nextPos.set(
          Math.sin(az) * Math.cos(el) * d,
          midY + Math.sin(el) * d,
          0.04 + Math.cos(az) * Math.cos(el) * d
        );
        break;
      }
      case 'topDown':
        nextTarget.set(0, midY, 0.04);
        nextPos.set(0, h + 1.55, 0.36);
        break;
      case 'shoulderTopDown':
        nextTarget.set(0, shCenter.y + 0.02, shCenter.z + 0.02);
        nextPos.set(0, shCenter.y + 0.88, shCenter.z + 0.16);
        break;
      case 'bottomUp':
        nextTarget.set(0, midY + 0.05, 0.04);
        nextPos.set(0.35, 0.14, 2.35 * portraitBoost);
        break;
      case 'faceFront':
        nextTarget.set(head.x, head.y, head.z);
        nextPos.set(head.x, head.y + 0.01, head.z + 0.66);
        break;
      case 'faceSide':
        nextTarget.set(head.x, head.y - 0.015, head.z + 0.04);
        nextPos.set(head.x - 0.64, head.y - 0.01, head.z + 0.04);
        break;
      case 'hairCloseup':
        nextTarget.set(head.x, head.y + 0.045, head.z - 0.01);
        nextPos.set(head.x + 0.40, head.y + 0.24, head.z + 0.48);
        break;
      case 'upperBody':
        nextTarget.set(0, h * 0.72, 0.04);
        nextPos.set(0.28, h * 0.74, 1.48 * portraitBoost);
        break;
      case 'rightHand':
        nextTarget.set(rHand.x, rHand.y - 0.01, rHand.z);
        nextPos.set(rHand.x - 0.24, rHand.y + 0.05, rHand.z + 0.34);
        break;
      case 'leftHand':
        nextTarget.set(lHand.x, lHand.y - 0.01, lHand.z);
        nextPos.set(lHand.x + 0.24, lHand.y + 0.05, lHand.z + 0.34);
        break;
      case 'rightArmBend':
        nextTarget.set(rElbow.x + 0.02, rElbow.y + 0.05, rElbow.z + 0.08);
        nextPos.set(rElbow.x - 0.48, rElbow.y + 0.22, rElbow.z + 0.72);
        break;
      case 'feet':
        nextTarget.set(0, 0.08, 0.08);
        nextPos.set(0, 0.24, 0.92 * portraitBoost);
        break;
    }

    this.animateCameraTo(nextPos, nextTarget, animate ? 340 : 0);
  }

  resetView(animate = true): void {
    this.setCameraPreset('front', animate);
  }

  orbitBy(deltaAzimuthRad: number): void {
    this.transition = null;
    const offset = this.camera.position.clone().sub(this.controls.target);
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), deltaAzimuthRad);
    this.camera.position.copy(this.controls.target).add(offset);
    this.camera.lookAt(this.controls.target);
    this.requestFrames(4);
  }

  makeRaycaster(ndcX: number, ndcY: number): THREE.Raycaster {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    return raycaster;
  }

  renderOnce(): void {
    if (this.isContextLost) return;
    this.controls.update();
    this.onCameraOrientation?.(this.camera);
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Resizes renderer & camera cleanly without ever recreating the scene or model!
   */
  handleResize(): void {
    const width = Math.max(this.host.clientWidth, 160);
    const height = Math.max(this.host.clientHeight, 160);
    const aspect = width / height;
    this.perspCamera.aspect = aspect;
    this.perspCamera.updateProjectionMatrix();
    if (this.projectionMode === 'orthographic') {
      this.syncOrthoFrustum();
    }
    this.renderer.setSize(width, height, false);
    this.requestFrames(6);
    this.renderOnce();
  }

  private startLoop(): void {
    const tick = (now: number) => {
      this.rafId = requestAnimationFrame(tick);
      if (this.isHidden || this.isContextLost) return;

      this.onBeforeRender?.();

      if (this.transition) {
        const rawT = Math.min(1, (now - this.transition.startTime) / this.transition.durationMs);
        // Smooth cubic ease-out (zero jumps or overshoot)
        const ease = 1 - Math.pow(1 - rawT, 3);
        this.camera.position.lerpVectors(this.transition.fromPos, this.transition.toPos, ease);
        this.controls.target.lerpVectors(
          this.transition.fromTarget,
          this.transition.toTarget,
          ease
        );
        if (this.projectionMode === 'orthographic') this.syncOrthoFrustum();
        if (rawT >= 1) {
          this.transition = null;
        }
        this.dirtyFrames = Math.max(this.dirtyFrames, 4);
      }

      const shouldDraw = this.continuousBenchmark || this.dirtyFrames > 0;
      if (shouldDraw) {
        if (this.dirtyFrames > 0) this.dirtyFrames--;
        this.controls.update();
        this.onCameraOrientation?.(this.camera);
        this.renderer.render(this.scene, this.camera);

        this.fpsFrames++;
        const elapsed = now - this.fpsLastTime;
        if (elapsed >= 500) {
          this.lastFps = Math.round((this.fpsFrames * 1000) / elapsed);
          this.fpsFrames = 0;
          this.fpsLastTime = now;
          this.onFpsUpdate?.(this.lastFps);
        }
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
