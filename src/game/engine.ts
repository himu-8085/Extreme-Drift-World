import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  CAR_CATALOG,
  getCarSpec,
  getEffectiveCarStats,
  MISSIONS,
  WORLD_ZONES,
} from './catalog';
import { EngineAudio } from './audio';
import { buildCarRig, CarRig } from './carBuilder';
import { createProceduralTextures, TextureBundle } from './textures';
import {
  CameraMode,
  CarCustomization,
  CarSpec,
  GameSettings,
  HudSnapshot,
  InputState,
  MinimapActor,
  MissionDef,
  MissionHudState,
  ZoneId,
} from './types';
import { buildOpenWorld, OpenWorldHandle } from './worldBuilder';

export type EngineUiMode = 'title' | 'playing' | 'garage' | 'paused' | 'modes';

interface SmokeParticle {
  sprite: THREE.Sprite;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  grow: number;
}

interface TrafficCar {
  rig: THREE.Group;
  loop: 'highway' | 'city';
  t: number; // 0..1 around loop
  speed: number;
  dir: 1 | -1;
  laneOffset: number;
  x: number;
  z: number;
  heading: number;
}

interface RivalCar {
  rig: CarRig;
  x: number;
  z: number;
  heading: number;
  speed: number;
  targetIdx: number;
  lap: number;
}

export interface EngineCallbacks {
  onHudUpdate: (snap: HudSnapshot) => void;
  onCreditsEarned: (amount: number, reason: string) => void;
  onMissionComplete: (mission: MissionDef, passed: boolean, score: number, elapsed: number, reward: number) => void;
  onRecordUpdate: (stats: { bestDrift?: number; topSpeed?: number }) => void;
  onWebglError: (msg: string) => void;
}

// Reusable math objects (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _lookAt = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function buildTrafficMesh(colorHex: number, isTruck: boolean): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.55 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.3 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });

  const len = isTruck ? 5.6 : 4.3;
  const wid = isTruck ? 2.1 : 1.82;
  const bodyH = isTruck ? 1.35 : 0.72;

  const body = new THREE.Mesh(new THREE.BoxGeometry(wid, bodyH, len), bodyMat);
  body.position.y = 0.38 + bodyH * 0.5;
  body.castShadow = false;
  g.add(body);

  const cab = new THREE.Mesh(new THREE.BoxGeometry(wid * 0.86, isTruck ? 0.9 : 0.56, len * (isTruck ? 0.36 : 0.52)), glassMat);
  cab.position.set(0, 0.38 + bodyH + (isTruck ? 0.38 : 0.25), isTruck ? -len * 0.24 : 0.15);
  g.add(cab);

  const hlMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
  const tlMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.08), hlMat);
    hl.position.set(s * wid * 0.32, 0.72, -len * 0.5 - 0.02);
    g.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.08), tlMat);
    tl.position.set(s * wid * 0.32, 0.78, len * 0.5 + 0.02);
    g.add(tl);
  }

  const wGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 10);
  wGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz] of [
    [-wid * 0.48, -len * 0.31],
    [wid * 0.48, -len * 0.31],
    [-wid * 0.48, len * 0.31],
    [wid * 0.48, len * 0.31],
  ]) {
    const w = new THREE.Mesh(wGeo, wheelMat);
    w.position.set(wx, 0.34, wz);
    g.add(w);
  }
  return g;
}

export class GameEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: TextureBundle;
  private world: OpenWorldHandle;
  private audio = new EngineAudio();

  // Rapier physics
  private rapierWorld: RAPIER.World | null = null;
  private playerBody: RAPIER.RigidBody | null = null;
  private rapierReady = false;

  // Player vehicle state
  private currentSpec: CarSpec = CAR_CATALOG[0];
  private currentCustom: CarCustomization;
  private carRig: CarRig;
  private pos = new THREE.Vector3(0, 0, 24);
  private vel = new THREE.Vector3(0, 0, 0);
  private heading = 0; // yaw radians, 0 faces -Z
  private angularVel = 0;
  private steerAngle = 0;
  private wheelSpin = 0;
  private grounded = true;
  private airTime = 0;
  private airStartPos = new THREE.Vector3();
  private suspOffset = 0;
  private suspVel = 0;
  private pitchTilt = 0;
  private rollTilt = 0;
  private gear = 1;
  private rpm = 950;
  private shiftCooldown = 0;
  private nitro = 100;
  private nitroActive = false;
  private slipRatio = 0;
  private lastImpactTime = 0;
  private surface: 'asphalt' | 'dirt' | 'sand' | 'grass' = 'asphalt';
  private speedTrapsHit = 0;
  private trapCooldowns = new Map<number, number>();

  // Drift scoring state
  private driftActive = false;
  private driftScore = 0;
  private driftAngle = 0;
  private driftDistance = 0;
  private driftDuration = 0;
  private driftMultiplier = 1;
  private driftComboTimer = 0;
  private totalBankedDrift = 0;
  private driftToast = '';
  private driftToastKind: HudSnapshot['driftToastKind'] = '';
  private driftToastTimer = 0;
  private perfectBonusGiven = false;

  // Camera
  private cameraMode: CameraMode = 'chase';
  private camPos = new THREE.Vector3(0, 4, 34);
  private camLook = new THREE.Vector3(0, 1, 24);
  private orbitAngle = 0.65;
  private camShake = 0;

  // Particles: Smoke pool + Skid mark ring buffer
  private smokePool: SmokeParticle[] = [];
  private smokeIdx = 0;
  private skidMeshes: THREE.Mesh[] = [];
  private skidIdx = 0;
  private skidEmitTimer = 0;

  // Traffic & AI Rivals
  private traffic: TrafficCar[] = [];
  private rivals: RivalCar[] = [];

  // Active Checkpoint / Mission Marker
  private activeMission: MissionDef = MISSIONS[0];
  private missionState: MissionHudState = this.emptyMissionState();
  private checkpointBeacon: THREE.Group;
  private parkingPad: THREE.Group;
  private parkingHoldTimer = 0;

  // Input & Settings
  private keys = new Set<string>();
  private touchInput: InputState = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    handbrake: false,
    nitro: false,
    steerAnalog: 0,
  };
  private uiMode: EngineUiMode = 'title';
  private settings: GameSettings;
  private credits = 0;

  // Loop
  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private hudTimer = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private fpsDisplay = 60;
  private disposed = false;

  constructor(
    container: HTMLElement,
    initialSpec: CarSpec,
    initialCustom: CarCustomization,
    initialSettings: GameSettings,
    initialCredits: number,
    callbacks: EngineCallbacks,
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.currentSpec = initialSpec;
    this.currentCustom = { ...initialCustom };
    this.settings = { ...initialSettings };
    this.credits = initialCredits;
    this.isSoftwareGl = detectSoftwareGl();

    // Scene & Camera
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      62,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.15,
      1150,
    );

    // WebGL Renderer with software-WebGL guard
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !this.isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      callbacks.onWebglError('WebGL is unavailable on this device.');
      throw new Error('WebGL init failed');
    }
    this.renderer = renderer;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !this.isSoftwareGl && initialSettings.graphics !== 'low';
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    // Studio RoomEnvironment reflection map (makes clearcoat car paint & glass shine!)
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Procedural Textures & World
    this.textures = createProceduralTextures(renderer);
    this.world = buildOpenWorld(this.scene, this.textures);
    this.world.updateEnvironment(initialSettings.timeOfDay, initialSettings.weather);

    // Build Player Car
    this.carRig = buildCarRig(initialSpec, initialCustom, this.textures, true);
    this.carRig.root.position.copy(this.pos);
    this.scene.add(this.carRig.root);

    // Build Smoke Sprite Pool
    for (let i = 0; i < 80; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.textures.smokeSprite,
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.smokePool.push({ sprite, life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, grow: 1 });
    }

    // Build Skid Mark Ring Buffer
    const skidGeo = new THREE.PlaneGeometry(0.42, 1.35);
    skidGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 200; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.textures.skidMark,
        color: 0x111111,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const mesh = new THREE.Mesh(skidGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.skidMeshes.push(mesh);
    }

    // Build Mission Checkpoint Beacon & Parking Pad
    this.checkpointBeacon = this.createCheckpointBeacon();
    this.checkpointBeacon.visible = false;
    this.scene.add(this.checkpointBeacon);

    this.parkingPad = this.createParkingPad();
    this.parkingPad.visible = false;
    this.scene.add(this.parkingPad);

    // Build Traffic Vehicles
    this.buildTraffic(initialSettings.graphics);
    this.applyGraphicsQuality(initialSettings.graphics);

    // Pre-compile shaders on hardware GPUs
    if (!this.isSoftwareGl) {
      renderer.compile(this.scene, this.camera);
    }

    // Audio defaults
    this.audio.setMuted(initialSettings.muted);
    this.audio.setVolume(initialSettings.volume);

    // Listeners
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);

    // Async Rapier3D physics init (non-blocking — rendering starts instantly!)
    void this.initRapier();

    // Start main render loop
    this.lastTime = performance.now();
    this.scheduleNext();
  }

  private async initRapier(): Promise<void> {
    try {
      await RAPIER.init();
      if (this.disposed) return;
      const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
      // Ground plane collider
      const groundDesc = RAPIER.ColliderDesc.cuboid(1200, 0.5, 1200).setTranslation(0, -0.5, 0);
      world.createCollider(groundDesc);

      // Static world building/barrier colliders
      for (const c of this.world.colliders) {
        const desc = RAPIER.ColliderDesc.cuboid(c.hx, c.hy, c.hz).setTranslation(c.x, c.y, c.z);
        world.createCollider(desc);
      }

      // Dynamic player rigid body (kinematic-free horizontal collision resolution)
      const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(this.pos.x, this.pos.y + 0.85, this.pos.z)
        .lockRotations()
        .setLinearDamping(0.0);
      const body = world.createRigidBody(bodyDesc);
      const colDesc = RAPIER.ColliderDesc.cuboid(
        this.currentSpec.width * 0.48,
        0.58,
        this.currentSpec.length * 0.47,
      )
        .setRestitution(0.28)
        .setFriction(0.0);
      world.createCollider(colDesc, body);

      this.rapierWorld = world;
      this.playerBody = body;
      this.rapierReady = true;
    } catch {
      // Fall back to direct AABB resolver inside engine if WASM blocked
      this.rapierReady = false;
    }
  }

  private createCheckpointBeacon(): THREE.Group {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(4.8, 0.34, 10, 28),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.92 }),
    );
    ring.position.y = 4.2;
    g.add(ring);

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.2, 26, 18, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    beam.position.y = 13;
    g.add(beam);

    const pad = new THREE.Mesh(
      new THREE.RingGeometry(3.6, 5.2, 28),
      new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.18;
    g.add(pad);
    return g;
  }

  private createParkingPad(): THREE.Group {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const border = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.1, 4), mat);
    border.rotation.x = -Math.PI / 2;
    border.rotation.z = Math.PI / 4;
    border.position.y = 0.18;
    border.scale.set(1.0, 1.85, 1);
    g.add(border);

    const pillarGeo = new THREE.BoxGeometry(0.28, 3.2, 0.28);
    for (const [cx, cz] of [
      [-1.7, -3.0],
      [1.7, -3.0],
      [-1.7, 3.0],
      [1.7, 3.0],
    ]) {
      const p = new THREE.Mesh(pillarGeo, mat);
      p.position.set(cx, 1.6, cz);
      g.add(p);
    }
    return g;
  }

  private buildTraffic(quality: GameSettings['graphics']): void {
    const colors = [0xe2e8f0, 0x334155, 0xfacc15, 0x3b82f6, 0xef4444, 0x10b981, 0x94a3b8, 0xf97316];
    const hwCount = quality === 'low' ? 6 : 12;
    const cityCount = quality === 'low' ? 4 : 8;

    for (const tc of this.traffic) this.scene.remove(tc.rig);
    this.traffic = [];

    for (let i = 0; i < hwCount; i++) {
      const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const isTruck = i % 4 === 0;
      const rig = buildTrafficMesh(colors[i % colors.length], isTruck);
      this.scene.add(rig);
      this.traffic.push({
        rig,
        loop: 'highway',
        t: i / hwCount,
        speed: 19 + (i % 5) * 3.5,
        dir,
        laneOffset: dir === 1 ? 5.2 : -5.2,
        x: 0,
        z: 0,
        heading: 0,
      });
    }

    for (let i = 0; i < cityCount; i++) {
      const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const rig = buildTrafficMesh(colors[(i + 3) % colors.length], false);
      this.scene.add(rig);
      this.traffic.push({
        rig,
        loop: 'city',
        t: i / cityCount,
        speed: 11 + (i % 4) * 2.2,
        dir,
        laneOffset: dir === 1 ? 3.5 : -3.5,
        x: 0,
        z: 0,
        heading: 0,
      });
    }
  }

  private clearRivals(): void {
    for (const r of this.rivals) {
      this.scene.remove(r.rig.root);
      r.rig.dispose();
    }
    this.rivals = [];
  }

  private spawnRivals(mission: MissionDef): void {
    this.clearRivals();
    const count = mission.aiCount || 0;
    if (count === 0 || mission.checkpoints.length === 0) return;

    const rivalCars = ['valkyrie_gt', 'vipera_sc', 'strada_m', 'ronin_rx'];
    const rivalColors = ['#22d3ee', '#a855f7', '#eab308', '#10b981'];
    for (let i = 0; i < count; i++) {
      const rSpec = getCarSpec(rivalCars[i % rivalCars.length]);
      const rCustom: CarCustomization = {
        color: rivalColors[i % rivalColors.length],
        finish: 'metallic',
        wheelStyle: rSpec.defaultWheel,
        wheelColor: '#cbd5e1',
        caliperColor: '#ef4444',
        spoiler: 'gt_wing',
        neonColor: '',
        engineLevel: 1,
        turboLevel: 1,
        brakeLevel: 1,
      };
      const rig = buildCarRig(rSpec, rCustom, this.textures, false);
      // Grid stagger behind/beside start
      const side = (i % 2 === 0 ? -1 : 1) * 4.2;
      const back = 5 + Math.floor(i / 2) * 7;
      const fx = -Math.sin(mission.startHeading);
      const fz = -Math.cos(mission.startHeading);
      const rx = Math.cos(mission.startHeading);
      const rz = -Math.sin(mission.startHeading);
      const sx = mission.startX + rx * side - fx * back;
      const sz = mission.startZ + rz * side - fz * back;
      rig.root.position.set(sx, 0, sz);
      rig.root.rotation.y = mission.startHeading;
      this.scene.add(rig.root);
      this.rivals.push({
        rig,
        x: sx,
        z: sz,
        heading: mission.startHeading,
        speed: 0,
        targetIdx: 0,
        lap: 1,
      });
    }
  }

  private emptyMissionState(): MissionHudState {
    return {
      active: false,
      missionId: 'free_roam_main',
      mode: 'free_roam',
      title: 'Free Roam',
      timeRemaining: 0,
      elapsed: 0,
      checkpointIndex: 0,
      checkpointTotal: 0,
      lap: 1,
      totalLaps: 1,
      score: 0,
      targetScore: 0,
      speedPeak: 0,
      targetSpeed: 0,
      position: 1,
      totalRacers: 1,
      parkingAlign: 0,
      parkingHold: 0,
      finished: false,
      passed: false,
      rewardEarned: 0,
      summaryText: '',
    };
  }

  // --- Public API called by React UI ---
  public setUiMode(mode: EngineUiMode): void {
    this.uiMode = mode;
    if (mode === 'playing') {
      this.audio.unlock();
    }
  }

  public setCredits(credits: number): void {
    this.credits = credits;
  }

  public setTouchInput(partial: Partial<InputState>): void {
    Object.assign(this.touchInput, partial);
    this.audio.unlock();
  }

  public setCameraMode(mode?: CameraMode): CameraMode {
    const order: CameraMode[] = ['chase', 'cockpit', 'hood', 'cinematic'];
    if (mode) {
      this.cameraMode = mode;
    } else {
      const next = (order.indexOf(this.cameraMode) + 1) % order.length;
      this.cameraMode = order[next];
    }
    return this.cameraMode;
  }

  public selectCar(spec: CarSpec, custom: CarCustomization): void {
    this.currentSpec = spec;
    this.currentCustom = { ...custom };
    this.scene.remove(this.carRig.root);
    this.carRig.dispose();
    this.carRig = buildCarRig(spec, custom, this.textures, true);
    this.carRig.root.position.copy(this.pos);
    this.carRig.root.rotation.y = this.heading;
    this.scene.add(this.carRig.root);
    // Reset velocity gently on swap
    this.vel.set(0, 0, 0);
    this.nitro = 100;
  }

  public updateCustomization(custom: CarCustomization): void {
    this.currentCustom = { ...custom };
    this.carRig.applyCustomization(custom);
  }

  public updateSettings(settings: GameSettings): void {
    const gfxChanged = settings.graphics !== this.settings.graphics;
    const envChanged =
      settings.timeOfDay !== this.settings.timeOfDay ||
      settings.weather !== this.settings.weather;
    this.settings = { ...settings };
    if (envChanged) {
      this.world.updateEnvironment(settings.timeOfDay, settings.weather);
    }
    if (gfxChanged) {
      this.applyGraphicsQuality(settings.graphics);
      this.buildTraffic(settings.graphics);
    }
    this.audio.setMuted(settings.muted);
    this.audio.setVolume(settings.volume);
  }

  private applyGraphicsQuality(q: GameSettings['graphics']): void {
    const maxDpr = this.isSoftwareGl ? 1 : q === 'ultra' ? 2 : q === 'high' ? 1.5 : q === 'medium' ? 1.25 : 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && q !== 'low';
    this.camera.far = q === 'low' ? 650 : q === 'medium' ? 880 : 1200;
    this.camera.updateProjectionMatrix();
  }

  public teleportToZone(zoneId: ZoneId): void {
    const z = WORLD_ZONES.find((w) => w.id === zoneId) || WORLD_ZONES[0];
    this.resetCarAt(z.x, z.z, z.heading);
    this.driftToast = z.name;
    this.driftToastKind = 'bank';
    this.driftToastTimer = 1.6;
  }

  public startMission(mission: MissionDef): void {
    this.activeMission = mission;
    this.resetCarAt(mission.startX, mission.startZ, mission.startHeading);
    this.clearRivals();
    this.parkingHoldTimer = 0;

    if (mission.mode === 'free_roam') {
      this.missionState = this.emptyMissionState();
      this.checkpointBeacon.visible = false;
      this.parkingPad.visible = false;
      return;
    }

    this.missionState = {
      active: true,
      missionId: mission.id,
      mode: mission.mode,
      title: mission.title,
      timeRemaining: mission.timeLimit,
      elapsed: 0,
      checkpointIndex: 0,
      checkpointTotal: mission.checkpoints.length,
      lap: 1,
      totalLaps: mission.laps || 1,
      score: 0,
      targetScore: mission.targetScore || 0,
      speedPeak: 0,
      targetSpeed: mission.targetSpeed || 0,
      position: 1,
      totalRacers: (mission.aiCount || 0) + 1,
      parkingAlign: 0,
      parkingHold: 0,
      finished: false,
      passed: false,
      rewardEarned: 0,
      summaryText: '',
    };

    if (mission.aiCount) {
      this.spawnRivals(mission);
    }
    this.updateMissionBeacon();
    this.audio.unlock();
  }

  public resetCar(): void {
    const ground = this.world.sampleTerrain(this.pos.x, this.pos.z);
    this.resetCarAt(this.pos.x, this.pos.z, this.heading, ground.height);
  }

  private resetCarAt(x: number, z: number, heading: number, y = 0): void {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.heading = heading;
    this.angularVel = 0;
    this.steerAngle = 0;
    this.grounded = true;
    this.airTime = 0;
    this.suspOffset = 0;
    this.suspVel = 0;
    this.pitchTilt = 0;
    this.rollTilt = 0;
    this.gear = 1;
    this.rpm = 950;
    this.driftActive = false;
    this.driftScore = 0;
    this.driftDuration = 0;
    this.driftDistance = 0;
    this.driftMultiplier = 1;
    this.driftComboTimer = 0;
    this.nitro = 100;

    if (this.playerBody) {
      this.playerBody.setTranslation({ x, y: y + 0.85, z }, true);
      this.playerBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    this.carRig.root.position.copy(this.pos);
    this.carRig.root.rotation.y = this.heading;
  }

  private updateMissionBeacon(): void {
    const m = this.activeMission;
    if (!this.missionState.active || this.missionState.finished || m.checkpoints.length === 0) {
      this.checkpointBeacon.visible = false;
      this.parkingPad.visible = false;
      return;
    }
    const cp = m.checkpoints[this.missionState.checkpointIndex];
    if (!cp) {
      this.checkpointBeacon.visible = false;
      this.parkingPad.visible = false;
      return;
    }
    if (m.mode === 'parking') {
      this.checkpointBeacon.visible = false;
      this.parkingPad.visible = true;
      this.parkingPad.position.set(cp.x, 0, cp.z);
      this.parkingPad.rotation.y = cp.heading || 0;
    } else {
      this.parkingPad.visible = false;
      this.checkpointBeacon.visible = true;
      this.checkpointBeacon.position.set(cp.x, 0, cp.z);
    }
  }

  // --- Event Handlers ---
  private handleContextLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.rafId);
  };

  private handleContextRestored = () => {
    this.lastTime = performance.now();
    this.scheduleNext();
  };

  private handleResize = () => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    this.audio.unlock();
    this.keys.add(code);

    if (this.uiMode === 'playing') {
      if (code === 'KeyC' && !e.repeat) {
        this.setCameraMode();
      } else if (code === 'KeyR' && !e.repeat) {
        this.resetCar();
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private readInput(): InputState {
    if (this.uiMode !== 'playing' || this.missionState.finished) {
      return {
        throttle: false,
        brake: false,
        left: false,
        right: false,
        handbrake: false,
        nitro: false,
        steerAnalog: 0,
      };
    }
    const throttle = this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchInput.throttle;
    const brake = this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touchInput.brake;
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchInput.left;
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchInput.right;
    const handbrake = this.keys.has('Space') || this.touchInput.handbrake;
    const nitro =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchInput.nitro;
    let steerAnalog = this.touchInput.steerAnalog;
    if (left && !right) steerAnalog = 1;
    else if (right && !left) steerAnalog = -1;
    else if (!left && !right && Math.abs(steerAnalog) < 0.01) steerAnalog = 0;
    return { throttle, brake, left, right, handbrake, nitro, steerAnalog };
  }

  // --- Main Render Loop with Software-WebGL afterDraw Pacing ---
  private scheduleNext(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          this.rafId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.rafId = window.setTimeout(this.tick, 80);
        }
      };
      this.rafId = window.setTimeout(poll, 5);
    } else {
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.elapsed += dt;

    // FPS tracking
    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.4) {
      this.fpsDisplay = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    const input = this.readInput();
    if (this.uiMode !== 'paused') {
      this.stepVehicle(dt, input);
      this.stepTraffic(dt);
      this.stepRivals(dt);
      this.stepMission(dt);
      this.stepParticles(dt);
      this.world.updateDynamic(this.elapsed, dt, this.pos, this.settings.weather === 'rain');
    }

    this.stepCamera(dt, input);
    this.renderer.render(this.scene, this.camera);

    // Update audio continuously
    const speedKmh = Math.hypot(this.vel.x, this.vel.z) * 3.6;
    this.audio.update({
      rpmNorm: Math.min(1, Math.max(0, (this.rpm - 800) / (this.currentSpec.redlineRpm - 800))),
      throttle: input.throttle ? 1 : 0,
      gear: Math.max(1, this.gear),
      slip: this.slipRatio,
      surface: this.surface,
      nitro: this.nitroActive,
      rain: this.settings.weather === 'rain',
      engineType: this.currentSpec.engineType,
      speedKmh,
      active: this.uiMode === 'playing',
    });

    // Push HUD snapshot at ~20Hz so React stays ultra-light
    this.hudTimer += dt;
    if (this.hudTimer >= 0.05) {
      this.hudTimer = 0;
      this.emitHud();
    }

    this.scheduleNext();
  };

  private stepVehicle(dt: number, input: InputState): void {
    const spec = this.currentSpec;
    const stats = getEffectiveCarStats(spec, this.currentCustom);
    const isRain = this.settings.weather === 'rain';

    const fwdX = -Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);
    const rightX = Math.cos(this.heading);
    const rightZ = -Math.sin(this.heading);

    let forwardSpeed = this.vel.x * fwdX + this.vel.z * fwdZ;
    let lateralSpeed = this.vel.x * rightX + this.vel.z * rightZ;
    const speedMs = Math.hypot(this.vel.x, this.vel.z);
    const speedKmh = speedMs * 3.6;

    // Sample surface & height under car
    const terrain = this.world.sampleTerrain(this.pos.x, this.pos.z);
    this.surface = terrain.surface;
    const surfaceGrip =
      terrain.surface === 'asphalt'
        ? isRain
          ? 0.72
          : 1.0
        : terrain.surface === 'dirt'
        ? 0.76
        : terrain.surface === 'sand'
        ? 0.65
        : 0.74;

    // Smooth steering angle with speed-sensitive reduction
    const maxSteer = 0.56 * THREE.MathUtils.clamp(1.0 - speedKmh / 480, 0.42, 1.0);
    const targetSteer = input.steerAnalog * maxSteer * this.settings.steeringSensitivity;
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, targetSteer, 11, dt);

    // Nitro logic
    const canNitro = input.nitro && this.nitro > 1.5 && input.throttle;
    this.nitroActive = canNitro;
    if (canNitro) {
      this.nitro = Math.max(0, this.nitro - 24 * dt);
    } else {
      const recharge = this.driftActive ? 22 : 5.5;
      this.nitro = Math.min(100, this.nitro + recharge * dt);
    }

    // Acceleration / Braking / Reverse
    const topSpeedMs = (stats.topSpeed * (canNitro ? 1.17 : 1.0)) / 3.6;
    const accelForce = stats.accel * 18.5 * (canNitro ? 1.65 * stats.turboPower : 1.0);
    const brakeForce = stats.braking * 28.0;

    const isBurnout = input.throttle && (input.handbrake || input.brake) && Math.abs(forwardSpeed) < 6;

    if (this.grounded) {
      if (input.throttle && !isBurnout) {
        const speedRatio = Math.max(0, forwardSpeed / topSpeedMs);
        const torqueCurve = Math.max(0.18, 1.0 - speedRatio * 0.72);
        forwardSpeed += accelForce * torqueCurve * dt;
      }
      if (input.brake) {
        if (forwardSpeed > 1.5) {
          forwardSpeed = Math.max(0, forwardSpeed - brakeForce * dt);
        } else {
          // Reverse
          forwardSpeed = Math.max(-18, forwardSpeed - accelForce * 0.65 * dt);
        }
      }
      if (input.handbrake) {
        const hbDrag = isBurnout ? 0 : 12.0;
        if (forwardSpeed > 0) forwardSpeed = Math.max(0, forwardSpeed - hbDrag * dt);
        else forwardSpeed = Math.min(0, forwardSpeed + hbDrag * dt);
      }

      // Aerodynamic & rolling resistance
      const drag = 0.0011 * forwardSpeed * Math.abs(forwardSpeed) + (terrain.surface === 'asphalt' ? 0.42 : 1.35) * forwardSpeed;
      forwardSpeed -= drag * dt;
      if (!input.throttle && !input.brake && Math.abs(forwardSpeed) < 0.25) forwardSpeed = 0;

      // Speed cap
      forwardSpeed = THREE.MathUtils.clamp(forwardSpeed, -20, topSpeedMs);

      // Steering yaw rate & drift dynamics
      const dirSign = forwardSpeed >= -0.4 ? 1 : -1;
      const steerFactor = THREE.MathUtils.clamp(speedMs / 5.5, 0, 1);
      const driftingState =
        input.handbrake ||
        (Math.abs(lateralSpeed) > 3.2 && speedMs > 7) ||
        (Math.abs(this.steerAngle) > 0.25 && speedMs > 15 && input.throttle && stats.driftFactor > 1.05);

      const baseYaw = this.steerAngle * 3.15 * stats.handling * steerFactor * dirSign;
      const driftYawBoost = driftingState ? 1.36 * stats.driftFactor : 1.0;
      const targetAngVel = baseYaw * (input.handbrake ? 1.55 : driftYawBoost);
      this.angularVel = THREE.MathUtils.damp(this.angularVel, targetAngVel, driftingState ? 6.5 : 10.5, dt);
      this.heading += this.angularVel * dt;

      // Lateral tire grip (lower grip during handbrake / drift = smooth powerslides!)
      const lateralGrip = input.handbrake
        ? 1.55 * surfaceGrip
        : driftingState
        ? (2.9 / stats.driftFactor) * surfaceGrip
        : 8.8 * stats.handling * surfaceGrip;
      lateralSpeed = THREE.MathUtils.damp(lateralSpeed, 0, lateralGrip, dt);

      // Recompute new world velocity after yaw
      const nfx = -Math.sin(this.heading);
      const nfz = -Math.cos(this.heading);
      const nrx = Math.cos(this.heading);
      const nrz = -Math.sin(this.heading);
      this.vel.x = nfx * forwardSpeed + nrx * lateralSpeed;
      this.vel.z = nfz * forwardSpeed + nrz * lateralSpeed;
    }

    // Track speed records
    if (speedKmh > 120) {
      this.callbacks.onRecordUpdate({ topSpeed: Math.round(speedKmh) });
    }

    // --- Vertical Physics (Ramps & Airtime Jumps!) ---
    if (terrain.onRamp && this.grounded && speedMs > 6) {
      // Gently follow ramp slope & preserve upward launch momentum when leaving peak
      const nextT = this.world.sampleTerrain(this.pos.x + this.vel.x * dt, this.pos.z + this.vel.z * dt);
      const slopeVy = (nextT.height - terrain.height) / dt;
      if (nextT.onRamp) {
        this.pos.y = terrain.height;
        this.vel.y = Math.max(0, slopeVy);
      } else if (terrain.height > 1.2) {
        // Launched off ramp lip!
        this.grounded = false;
        this.airTime = 0;
        this.airStartPos.copy(this.pos);
        this.vel.y = Math.max(7.5, Math.min(20, speedMs * 0.36));
      }
    } else if (!this.grounded) {
      this.vel.y -= 23.0 * dt;
      this.pos.y += this.vel.y * dt;
      this.airTime += dt;
      if (this.pos.y <= terrain.height) {
        this.pos.y = terrain.height;
        if (Math.abs(this.vel.y) > 4.5) {
          this.suspVel -= Math.abs(this.vel.y) * 0.32;
          this.camShake = Math.min(0.65, Math.abs(this.vel.y) * 0.035);
          this.audio.playImpact(Math.abs(this.vel.y) / 22);
        }
        // Score stunt jump!
        if (this.airTime > 0.65) {
          const dist = Math.round(Math.hypot(this.pos.x - this.airStartPos.x, this.pos.z - this.airStartPos.z));
          const pts = Math.round(this.airTime * 320 + dist * 12);
          this.driftToast = `BIG AIR +${pts} (${dist}m)`;
          this.driftToastKind = 'stunt';
          this.driftToastTimer = 2.4;
          if (this.missionState.active && this.missionState.mode === 'stunt_challenge') {
            this.missionState.score += pts;
          } else {
            this.credits += Math.round(pts * 0.4);
            this.callbacks.onCreditsEarned(Math.round(pts * 0.4), 'Stunt Jump');
          }
          this.audio.playChime('bank');
        }
        this.vel.y = 0;
        this.grounded = true;
      }
    } else {
      // Smoothly drop onto ground / ramp slope
      this.pos.y = THREE.MathUtils.damp(this.pos.y, terrain.height, 20, dt);
    }

    // --- Position Integration & Rapier Collision Resolution ---
    const prevX = this.pos.x;
    const prevZ = this.pos.z;
    if (this.rapierReady && this.rapierWorld && this.playerBody) {
      this.playerBody.setLinvel({ x: this.vel.x, y: this.vel.y, z: this.vel.z }, true);
      this.rapierWorld.timestep = dt;
      this.rapierWorld.step();
      const tr = this.playerBody.translation();
      const rv = this.playerBody.linvel();
      // Sync X/Z from Rapier (keeps building/wall collisions physically solid!)
      const expectedDx = this.vel.x * dt;
      const expectedDz = this.vel.z * dt;
      const actualDx = tr.x - prevX;
      const actualDz = tr.z - prevZ;
      const impactDelta = Math.hypot(actualDx - expectedDx, actualDz - expectedDz);
      this.pos.x = tr.x;
      this.pos.z = tr.z;
      if (impactDelta > 0.25) {
        this.onWallImpact(impactDelta * 8);
        this.vel.x = rv.x * 0.65;
        this.vel.z = rv.z * 0.65;
      }
      // Keep Rapier Y synced with our ramp/terrain solver
      this.playerBody.setTranslation({ x: this.pos.x, y: this.pos.y + 0.85, z: this.pos.z }, true);
    } else {
      this.pos.x += this.vel.x * dt;
      this.pos.z += this.vel.z * dt;
      // Direct fallback AABB collision resolution
      const r = spec.width * 0.6;
      for (let i = 0; i < this.world.colliders.length; i++) {
        const c = this.world.colliders[i];
        const minX = c.x - c.hx - r;
        const maxX = c.x + c.hx + r;
        const minZ = c.z - c.hz - r;
        const maxZ = c.z + c.hz + r;
        if (this.pos.x > minX && this.pos.x < maxX && this.pos.z > minZ && this.pos.z < maxZ) {
          const dxL = this.pos.x - minX;
          const dxR = maxX - this.pos.x;
          const dzB = this.pos.z - minZ;
          const dzF = maxZ - this.pos.z;
          const m = Math.min(dxL, dxR, dzB, dzF);
          if (m === dxL) { this.pos.x = minX; this.vel.x *= -0.35; }
          else if (m === dxR) { this.pos.x = maxX; this.vel.x *= -0.35; }
          else if (m === dzB) { this.pos.z = minZ; this.vel.z *= -0.35; }
          else { this.pos.z = maxZ; this.vel.z *= -0.35; }
          this.onWallImpact(speedMs);
        }
      }
    }

    // Soft world boundary (natural perimeter at 640m)
    const maxBound = 635;
    if (Math.abs(this.pos.x) > maxBound) {
      this.pos.x = Math.sign(this.pos.x) * maxBound;
      this.vel.x *= -0.4;
    }
    if (Math.abs(this.pos.z) > maxBound) {
      this.pos.z = Math.sign(this.pos.z) * maxBound;
      this.vel.z *= -0.4;
    }

    // --- Gear Shifting & RPM Calculation ---
    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    if (forwardSpeed < -0.6) {
      this.gear = -1;
      this.rpm = 1200 + Math.abs(forwardSpeed) * 240;
    } else if (isBurnout) {
      this.gear = 1;
      this.rpm = THREE.MathUtils.damp(this.rpm, spec.redlineRpm * 0.94, 8, dt);
    } else {
      const targetGear = Math.min(
        spec.gears,
        Math.max(1, Math.floor((speedKmh / (stats.topSpeed * 0.94)) * spec.gears) + 1),
      );
      if (targetGear !== this.gear && this.shiftCooldown <= 0) {
        this.gear = targetGear;
        this.shiftCooldown = 0.22;
      }
      const gearMin = ((this.gear - 1) / spec.gears) * stats.topSpeed;
      const gearMax = (this.gear / spec.gears) * stats.topSpeed;
      const frac = THREE.MathUtils.clamp((speedKmh - gearMin * 0.85) / Math.max(1, gearMax - gearMin * 0.85), 0, 1);
      const targetRpm = 1050 + frac * (spec.redlineRpm - 1050) + (canNitro ? 350 : 0);
      this.rpm = THREE.MathUtils.damp(this.rpm, Math.min(spec.redlineRpm, targetRpm), 12, dt);
    }

    // --- Drift Detection & Scoring ---
    const moveAngle = speedMs > 2 ? Math.atan2(-this.vel.x, -this.vel.z) : this.heading;
    let slipDeg = Math.abs(Math.atan2(Math.sin(moveAngle - this.heading), Math.cos(moveAngle - this.heading)) * (180 / Math.PI));
    if (forwardSpeed < -1) slipDeg = 0;
    this.driftAngle = slipDeg;

    const slipVisual = isBurnout ? 0.9 : THREE.MathUtils.clamp((slipDeg - 10) / 38, 0, 1);
    this.slipRatio = THREE.MathUtils.damp(this.slipRatio, this.grounded ? slipVisual : 0, 10, dt);

    const isDriftingNow =
      this.grounded && speedKmh > 22 && (slipDeg > 13 || (input.handbrake && speedKmh > 18 && Math.abs(lateralSpeed) > 1.8));

    if (isDriftingNow && this.uiMode === 'playing') {
      this.driftActive = true;
      this.driftComboTimer = 1.15;
      this.driftDuration += dt;
      this.driftDistance += speedMs * dt;
      const angleBonus = Math.min(2.4, slipDeg / 22);
      const speedBonus = Math.min(1.8, speedKmh / 95);
      this.driftMultiplier = Math.min(5, 1 + Math.floor(this.driftDuration / 1.7));
      this.driftScore += Math.round(dt * 240 * angleBonus * speedBonus);

      if (!this.perfectBonusGiven && slipDeg >= 34 && this.driftDuration >= 2.2) {
        this.perfectBonusGiven = true;
        this.driftScore += 1500;
        this.driftToast = 'PERFECT DRIFT +1,500';
        this.driftToastKind = 'perfect';
        this.driftToastTimer = 1.9;
        this.audio.playChime('bank');
      }
    } else if (this.driftActive) {
      this.driftComboTimer -= dt;
      if (this.driftComboTimer <= 0) {
        // Bank drift combo!
        const total = Math.round(this.driftScore * this.driftMultiplier);
        if (total >= 80) {
          this.totalBankedDrift += total;
          const cash = Math.max(25, Math.round(total * 0.25));
          this.credits += cash;
          this.callbacks.onCreditsEarned(cash, 'Drift Bonus');
          this.callbacks.onRecordUpdate({ bestDrift: total });
          if (this.missionState.active && this.missionState.mode === 'drift_challenge') {
            this.missionState.score += total;
          }
          this.driftToast = `BANKED +${total.toLocaleString()}`;
          this.driftToastKind = 'bank';
          this.driftToastTimer = 1.7;
          this.audio.playChime('bank');
        }
        this.driftActive = false;
        this.driftScore = 0;
        this.driftDuration = 0;
        this.driftDistance = 0;
        this.driftMultiplier = 1;
        this.perfectBonusGiven = false;
      }
    }
    if (this.driftToastTimer > 0) {
      this.driftToastTimer -= dt;
      if (this.driftToastTimer <= 0) this.driftToast = '';
    }

    // Speed trap detection
    for (let i = 0; i < this.world.speedTraps.length; i++) {
      const trap = this.world.speedTraps[i];
      const cd = (this.trapCooldowns.get(i) || 0) - dt;
      this.trapCooldowns.set(i, Math.max(0, cd));
      if (cd <= 0 && Math.hypot(this.pos.x - trap.x, this.pos.z - trap.z) < 16 && speedKmh > 130) {
        this.trapCooldowns.set(i, 6);
        this.speedTrapsHit++;
        const cash = Math.round(speedKmh * 3);
        this.credits += cash;
        this.callbacks.onCreditsEarned(cash, trap.label);
        this.driftToast = `${trap.label}: ${Math.round(speedKmh)} KM/H`;
        this.driftToastKind = 'speed';
        this.driftToastTimer = 2.0;
        this.audio.playChime('checkpoint');
      }
    }

    // --- Weight Transfer, Suspension Bounce & Visual Rig Sync ---
    const targetPitch =
      (canNitro ? 0.055 : input.throttle ? 0.032 : 0) - (input.brake ? 0.048 : 0) + (this.grounded ? 0 : THREE.MathUtils.clamp(-this.vel.y * 0.015, -0.22, 0.22));
    const targetRoll = THREE.MathUtils.clamp(-this.angularVel * speedMs * 0.0028, -0.095, 0.095);
    this.pitchTilt = THREE.MathUtils.damp(this.pitchTilt, targetPitch, 9, dt);
    this.rollTilt = THREE.MathUtils.damp(this.rollTilt, targetRoll, 9, dt);

    // Suspension spring-damper
    const bump = terrain.surface !== 'asphalt' && speedMs > 8 ? Math.sin(this.elapsed * 26) * 0.018 : 0;
    this.suspVel += (-this.suspOffset * 48 - this.suspVel * 7.5) * dt;
    this.suspOffset = THREE.MathUtils.clamp(this.suspOffset + this.suspVel * dt + bump, -0.22, 0.22);

    this.carRig.root.position.copy(this.pos);
    this.carRig.root.rotation.y = this.heading;
    this.carRig.bodyTilt.position.y = this.suspOffset;
    this.carRig.bodyTilt.rotation.x = this.pitchTilt;
    this.carRig.bodyTilt.rotation.z = this.rollTilt;

    // Spin & steer wheels + cockpit steering wheel
    this.wheelSpin += (forwardSpeed / spec.wheelRadius) * dt + (isBurnout ? 22 * dt : 0);
    this.carRig.wheelPivotsFront[0].rotation.y = this.steerAngle;
    this.carRig.wheelPivotsFront[1].rotation.y = this.steerAngle;
    for (let i = 0; i < 4; i++) {
      this.carRig.wheelMeshes[i].rotation.x = -this.wheelSpin;
    }
    this.carRig.steeringWheel.rotation.z = this.steerAngle * 2.2;

    // Car lights & nitro flames
    const nightAmt =
      this.settings.timeOfDay === 'night'
        ? 1.0
        : this.settings.timeOfDay === 'sunset' || this.settings.timeOfDay === 'dawn'
        ? 0.45
        : this.settings.weather === 'rain'
        ? 0.35
        : 0.0;
    this.carRig.setLights(nightAmt, input.brake || input.handbrake, canNitro);

    // Emit tire smoke & skid marks
    if (this.grounded && (this.slipRatio > 0.22 || isBurnout)) {
      this.skidEmitTimer += dt;
      if (this.skidEmitTimer >= 0.032) {
        this.skidEmitTimer = 0;
        this.emitRearTireEffects(this.slipRatio, isBurnout);
      }
    }
  }

  private onWallImpact(strength: number): void {
    const now = this.elapsed;
    if (now - this.lastImpactTime < 0.28) return;
    this.lastImpactTime = now;
    const norm = Math.min(1, strength / 24);
    this.camShake = Math.max(this.camShake, norm * 0.55);
    this.audio.playImpact(norm);
    // Cancel active drift combo on hard crash
    if (this.driftActive && this.driftScore > 250 && norm > 0.42) {
      this.driftActive = false;
      this.driftScore = 0;
      this.driftDuration = 0;
      this.driftDistance = 0;
      this.driftMultiplier = 1;
      this.driftToast = 'DRIFT LOST';
      this.driftToastKind = 'fail';
      this.driftToastTimer = 1.4;
      this.audio.playChime('fail');
    }
  }

  private emitRearTireEffects(intensity: number, isBurnout: boolean): void {
    const rearOffsets = [this.carRig.wheelPositions[2], this.carRig.wheelPositions[3]];
    const cos = Math.cos(this.heading);
    const sin = Math.sin(this.heading);
    const isLoose = this.surface !== 'asphalt';
    const smokeColor = isLoose ? 0xc2a882 : 0xe2e8f0;

    for (const ro of rearOffsets) {
      const wx = this.pos.x + ro.x * cos + ro.z * sin;
      const wz = this.pos.z - ro.x * sin + ro.z * cos;

      // Smoke puff
      const sp = this.smokePool[this.smokeIdx];
      this.smokeIdx = (this.smokeIdx + 1) % this.smokePool.length;
      sp.sprite.visible = true;
      sp.sprite.position.set(wx, this.pos.y + 0.28, wz);
      const sz = 0.8 + intensity * 0.8 + (isBurnout ? 0.5 : 0);
      sp.sprite.scale.set(sz, sz, 1);
      const sm = sp.sprite.material as THREE.SpriteMaterial;
      sm.color.setHex(smokeColor);
      sm.opacity = 0.36 + intensity * 0.32;
      sp.life = 0;
      sp.maxLife = 0.65 + Math.random() * 0.35;
      sp.vx = (Math.random() - 0.5) * 1.4;
      sp.vy = 1.1 + Math.random() * 1.1;
      sp.vz = (Math.random() - 0.5) * 1.4;
      sp.grow = 2.6 + intensity * 1.6;

      // Skid mark quad on asphalt
      if (!isLoose && !isBurnout) {
        const smesh = this.skidMeshes[this.skidIdx];
        this.skidIdx = (this.skidIdx + 1) % this.skidMeshes.length;
        smesh.visible = true;
        smesh.position.set(wx, this.pos.y + 0.095, wz);
        smesh.rotation.y = this.heading;
        (smesh.material as THREE.MeshBasicMaterial).opacity = 0.32 + intensity * 0.36;
      }
    }
  }

  private stepParticles(dt: number): void {
    for (let i = 0; i < this.smokePool.length; i++) {
      const sp = this.smokePool[i];
      if (!sp.sprite.visible) continue;
      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        sp.sprite.visible = false;
        continue;
      }
      const p = sp.life / sp.maxLife;
      sp.sprite.position.x += sp.vx * dt;
      sp.sprite.position.y += sp.vy * dt;
      sp.sprite.position.z += sp.vz * dt;
      const s = sp.sprite.scale.x + sp.grow * dt;
      sp.sprite.scale.set(s, s, 1);
      (sp.sprite.material as THREE.SpriteMaterial).opacity = (1 - p) * 0.52;
    }
  }

  private stepTraffic(dt: number): void {
    const enabled = this.settings.trafficEnabled && this.uiMode !== 'garage';
    for (const tc of this.traffic) {
      tc.rig.visible = enabled;
      if (!enabled) continue;
      const pts = tc.loop === 'highway' ? this.world.highwayLoopPoints : this.world.cityLoopPoints;
      const n = pts.length;
      const step = (tc.speed / (tc.loop === 'highway' ? 1820 : 1120)) * dt * tc.dir;
      tc.t = (tc.t + step + 1) % 1;

      const f = tc.t * n;
      const i0 = Math.floor(f) % n;
      const i1 = (i0 + 1) % n;
      const alpha = f - Math.floor(f);
      _v1.lerpVectors(pts[i0], pts[i1], alpha);

      const dx = (pts[i1].x - pts[i0].x) * tc.dir;
      const dz = (pts[i1].z - pts[i0].z) * tc.dir;
      const len = Math.max(0.001, Math.hypot(dx, dz));
      const nx = -dz / len;
      const nz = dx / len;
      tc.x = _v1.x + nx * tc.laneOffset;
      tc.z = _v1.z + nz * tc.laneOffset;
      tc.heading = Math.atan2(-dx, -dz);
      tc.rig.position.set(tc.x, 0.06, tc.z);
      tc.rig.rotation.y = tc.heading;

      // Simple player-to-traffic bump collision
      if (this.uiMode === 'playing' && this.pos.y < 2.2) {
        const ddx = this.pos.x - tc.x;
        const ddz = this.pos.z - tc.z;
        const dist = Math.hypot(ddx, ddz);
        if (dist < 3.1 && dist > 0.01) {
          const push = (3.1 - dist) * 0.9;
          this.pos.x += (ddx / dist) * push;
          this.pos.z += (ddz / dist) * push;
          this.vel.x *= 0.72;
          this.vel.z *= 0.72;
          this.onWallImpact(Math.hypot(this.vel.x, this.vel.z) * 0.65);
        }
      }
    }
  }

  private stepRivals(dt: number): void {
    if (this.rivals.length === 0 || !this.missionState.active || this.missionState.finished) return;
    const cps = this.activeMission.checkpoints;
    if (cps.length === 0) return;

    const nightAmt = this.settings.timeOfDay === 'night' ? 1 : 0.2;
    let aheadCount = 0;

    for (let i = 0; i < this.rivals.length; i++) {
      const r = this.rivals[i];
      const cp = cps[r.targetIdx % cps.length];
      const dx = cp.x - r.x;
      const dz = cp.z - r.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 16) {
        r.targetIdx++;
        if (r.targetIdx >= cps.length) {
          r.targetIdx = 0;
          r.lap++;
        }
      }
      const desiredHeading = Math.atan2(-dx, -dz);
      let diff = desiredHeading - r.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      r.heading += THREE.MathUtils.clamp(diff, -2.4 * dt, 2.4 * dt);

      const baseTargetSpeed = this.activeMission.mode === 'highway_racing' ? 68 - i * 4.2 : 42 - i * 3.0;
      const cornerSlow = Math.abs(diff) > 0.35 ? 0.62 : 1.0;
      r.speed = THREE.MathUtils.damp(r.speed, baseTargetSpeed * cornerSlow, 1.4, dt);
      r.x += -Math.sin(r.heading) * r.speed * dt;
      r.z += -Math.cos(r.heading) * r.speed * dt;
      r.rig.root.position.set(r.x, 0, r.z);
      r.rig.root.rotation.y = r.heading;
      r.rig.setLights(nightAmt, cornerSlow < 0.8, false);
      for (let w = 0; w < 4; w++) r.rig.wheelMeshes[w].rotation.x -= r.speed * dt * 2.4;

      const rivalProgress = r.lap * 1000 + r.targetIdx * 40 - dist * 0.1;
      const playerDistToCp = Math.hypot(
        cps[this.missionState.checkpointIndex].x - this.pos.x,
        cps[this.missionState.checkpointIndex].z - this.pos.z,
      );
      const playerProgress = this.missionState.lap * 1000 + this.missionState.checkpointIndex * 40 - playerDistToCp * 0.1;
      if (rivalProgress > playerProgress) aheadCount++;
    }
    this.missionState.position = 1 + aheadCount;
  }

  private stepMission(dt: number): void {
    const ms = this.missionState;
    if (!ms.active || ms.finished || this.uiMode !== 'playing') return;

    const m = this.activeMission;
    ms.elapsed += dt;
    if (m.timeLimit > 0) {
      ms.timeRemaining = Math.max(0, m.timeLimit - ms.elapsed);
    }

    const speedKmh = Math.hypot(this.vel.x, this.vel.z) * 3.6;
    if (speedKmh > ms.speedPeak) ms.speedPeak = Math.round(speedKmh);

    // Rotate checkpoint beacon ring
    if (this.checkpointBeacon.visible) {
      this.checkpointBeacon.children[0].rotation.y += dt * 1.8;
    }

    if (m.mode === 'drift_challenge' || m.mode === 'stunt_challenge') {
      const liveTotal = ms.score + (m.mode === 'drift_challenge' ? this.driftScore * this.driftMultiplier : 0);
      if (liveTotal >= ms.targetScore) {
        this.finishMission(true, `${liveTotal.toLocaleString()} pts scored`);
      } else if (m.timeLimit > 0 && ms.timeRemaining <= 0) {
        this.finishMission(false, `Scored ${ms.score.toLocaleString()} / ${ms.targetScore.toLocaleString()}`);
      }
      return;
    }

    if (m.mode === 'speed_challenge') {
      if (ms.speedPeak >= ms.targetSpeed) {
        this.finishMission(true, `Hit ${ms.speedPeak} KM/H`);
      } else if (m.timeLimit > 0 && ms.timeRemaining <= 0) {
        this.finishMission(false, `Peak ${ms.speedPeak} / ${ms.targetSpeed} KM/H`);
      }
      return;
    }

    if (m.mode === 'parking') {
      const cp = m.checkpoints[ms.checkpointIndex];
      if (!cp) return;
      const dist = Math.hypot(this.pos.x - cp.x, this.pos.z - cp.z);
      const targetH = cp.heading || 0;
      let angleDiff = Math.abs(Math.atan2(Math.sin(this.heading - targetH), Math.cos(this.heading - targetH)));
      // Allow parking nose-in or backed-in
      if (angleDiff > Math.PI * 0.5) angleDiff = Math.PI - angleDiff;
      const alignPct = Math.round(
        THREE.MathUtils.clamp(1 - dist / 14, 0, 1) * 60 +
          THREE.MathUtils.clamp(1 - angleDiff / 0.85, 0, 1) * 40,
      );
      ms.parkingAlign = alignPct;
      if (dist < (cp.radius || 4.5) && speedKmh < 7 && angleDiff < 0.45) {
        this.parkingHoldTimer += dt;
        ms.parkingHold = Math.min(1, this.parkingHoldTimer / 1.1);
        if (this.parkingHoldTimer >= 1.1) {
          this.parkingHoldTimer = 0;
          ms.parkingHold = 0;
          this.audio.playChime('checkpoint');
          ms.checkpointIndex++;
          if (ms.checkpointIndex >= m.checkpoints.length) {
            this.finishMission(true, `All ${m.checkpoints.length} bays cleared in ${ms.elapsed.toFixed(1)}s`);
          } else {
            this.updateMissionBeacon();
          }
        }
      } else {
        this.parkingHoldTimer = Math.max(0, this.parkingHoldTimer - dt * 1.5);
        ms.parkingHold = Math.min(1, this.parkingHoldTimer / 1.1);
      }
      if (m.timeLimit > 0 && ms.timeRemaining <= 0 && !ms.finished) {
        this.finishMission(false, 'Time expired');
      }
      return;
    }

    // Checkpoint-based racing / time trial
    if (m.checkpoints.length > 0) {
      const cp = m.checkpoints[ms.checkpointIndex];
      const dist = Math.hypot(this.pos.x - cp.x, this.pos.z - cp.z);
      if (dist < (cp.radius || 16)) {
        this.audio.playChime('checkpoint');
        ms.checkpointIndex++;
        if (ms.checkpointIndex >= m.checkpoints.length) {
          if (ms.lap < ms.totalLaps) {
            ms.lap++;
            ms.checkpointIndex = 0;
            this.updateMissionBeacon();
          } else {
            const win = m.mode === 'time_trial' ? true : ms.position === 1;
            const summary =
              m.mode === 'time_trial'
                ? `Finished in ${ms.elapsed.toFixed(2)}s`
                : `Finished P${ms.position} in ${ms.elapsed.toFixed(1)}s`;
            this.finishMission(win || ms.position <= 2, summary);
          }
        } else {
          this.updateMissionBeacon();
        }
      }
      if (m.timeLimit > 0 && ms.timeRemaining <= 0 && !ms.finished) {
        this.finishMission(false, 'Time expired');
      }
    }
  }

  private finishMission(passed: boolean, summary: string): void {
    const ms = this.missionState;
    ms.finished = true;
    ms.passed = passed;
    ms.summaryText = summary;
    const reward = passed ? this.activeMission.reward : Math.round(this.activeMission.reward * 0.15);
    ms.rewardEarned = reward;
    this.credits += reward;
    this.audio.playChime(passed ? 'complete' : 'fail');
    this.checkpointBeacon.visible = false;
    this.parkingPad.visible = false;
    this.callbacks.onMissionComplete(this.activeMission, passed, ms.score, ms.elapsed, reward);
  }

  private stepCamera(dt: number, input: InputState): void {
    const speedKmh = Math.hypot(this.vel.x, this.vel.z) * 3.6;

    // Heroic orbiting showcase camera on Title & Garage screens!
    if (this.uiMode === 'title' || this.uiMode === 'garage') {
      this.orbitAngle += dt * (this.uiMode === 'garage' ? 0.34 : 0.22);
      const dist = this.uiMode === 'garage' ? 6.6 : 7.6;
      const height = this.uiMode === 'garage' ? 2.1 : 2.6;
      _camDesired.set(
        this.pos.x + Math.sin(this.orbitAngle) * dist,
        this.pos.y + height,
        this.pos.z + Math.cos(this.orbitAngle) * dist,
      );
      _lookAt.set(this.pos.x, this.pos.y + 0.85, this.pos.z);
      if (this.uiMode === 'garage') {
        // Offset framing slightly left so right-hand garage panel doesn't cover car
        const rightX = Math.cos(this.orbitAngle);
        const rightZ = -Math.sin(this.orbitAngle);
        _lookAt.x += rightX * 1.1;
        _lookAt.z += rightZ * 1.1;
      }
      this.camPos.lerp(_camDesired, 1 - Math.exp(-5 * dt));
      this.camLook.lerp(_lookAt, 1 - Math.exp(-7 * dt));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 48, 5, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    // Dynamic FOV boost at high speed & nitro
    const targetFov =
      this.cameraMode === 'cockpit'
        ? 68 + (this.nitroActive ? 8 : 0)
        : 60 + Math.min(20, speedKmh / 18) + (this.nitroActive ? 9 : 0);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
    this.camera.updateProjectionMatrix();

    // Camera shake decay
    this.camShake = Math.max(0, this.camShake - dt * 1.8);
    const sx = (Math.random() - 0.5) * this.camShake;
    const sy = (Math.random() - 0.5) * this.camShake;

    const fwdX = -Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);

    if (this.cameraMode === 'cockpit') {
      _v1.copy(this.carRig.cockpitOffset).applyAxisAngle(_v2.set(0, 1, 0), this.heading);
      this.camera.position.set(this.pos.x + _v1.x + sx * 0.25, this.pos.y + _v1.y + this.suspOffset + sy * 0.25, this.pos.z + _v1.z);
      _lookAt.set(
        this.pos.x + fwdX * 30 - this.steerAngle * 8,
        this.pos.y + _v1.y - 0.15,
        this.pos.z + fwdZ * 30,
      );
      this.camera.lookAt(_lookAt);
      return;
    }

    if (this.cameraMode === 'hood') {
      _v1.copy(this.carRig.hoodOffset).applyAxisAngle(_v2.set(0, 1, 0), this.heading);
      this.camera.position.set(this.pos.x + _v1.x, this.pos.y + _v1.y + this.suspOffset, this.pos.z + _v1.z);
      _lookAt.set(this.pos.x + fwdX * 40, this.pos.y + _v1.y - 0.2, this.pos.z + fwdZ * 40);
      this.camera.lookAt(_lookAt);
      return;
    }

    if (this.cameraMode === 'cinematic') {
      this.orbitAngle += dt * 0.35;
      _camDesired.set(
        this.pos.x + Math.sin(this.orbitAngle) * 10.5,
        this.pos.y + 3.2,
        this.pos.z + Math.cos(this.orbitAngle) * 10.5,
      );
      _camTarget.set(this.pos.x + fwdX * 2, this.pos.y + 1.0, this.pos.z + fwdZ * 2);
      this.camPos.lerp(_camDesired, 1 - Math.exp(-3.5 * dt));
      this.camLook.lerp(_camTarget, 1 - Math.exp(-6 * dt));
      this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
      this.camera.lookAt(this.camLook);
      return;
    }

    // Default: Smooth Third-Person Chase Camera with drift swing
    const driftSwing = input.brake && speedKmh < 10 ? 0 : this.angularVel * 0.55;
    const followAngle = this.heading - driftSwing * 0.14;
    const chaseDist = 7.4 + (this.nitroActive ? 1.1 : 0) + Math.min(1.6, speedKmh / 240);
    const chaseHeight = 2.95 + Math.min(0.6, speedKmh / 350);
    _camDesired.set(
      this.pos.x + Math.sin(followAngle) * chaseDist,
      this.pos.y + chaseHeight,
      this.pos.z + Math.cos(followAngle) * chaseDist,
    );
    _camTarget.set(this.pos.x + fwdX * 4.5, this.pos.y + 1.15, this.pos.z + fwdZ * 4.5);

    this.camPos.lerp(_camDesired, 1 - Math.exp(-7.5 * dt));
    this.camLook.lerp(_camTarget, 1 - Math.exp(-12 * dt));
    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.lookAt(this.camLook);
  }

  private emitHud(): void {
    const zone = this.world.getZoneAt(this.pos.x, this.pos.z);
    const actors: MinimapActor[] = [
      { x: this.pos.x, z: this.pos.z, heading: this.heading, kind: 'player' },
    ];
    if (this.settings.trafficEnabled) {
      for (let i = 0; i < this.traffic.length; i++) {
        actors.push({ x: this.traffic[i].x, z: this.traffic[i].z, heading: this.traffic[i].heading, kind: 'traffic' });
      }
    }
    for (const r of this.rivals) {
      actors.push({ x: r.x, z: r.z, heading: r.heading, kind: 'rival' });
    }
    if (this.missionState.active && !this.missionState.finished && this.activeMission.checkpoints.length > 0) {
      const cp = this.activeMission.checkpoints[this.missionState.checkpointIndex];
      if (cp) {
        actors.push({
          x: cp.x,
          z: cp.z,
          heading: cp.heading || 0,
          kind: this.activeMission.mode === 'parking' ? 'parking' : 'checkpoint',
        });
      }
    }

    this.callbacks.onHudUpdate({
      speedKmh: Math.round(Math.hypot(this.vel.x, this.vel.z) * 3.6),
      rpm: Math.round(this.rpm),
      redlineRpm: this.currentSpec.redlineRpm,
      gear: this.gear,
      nitro: this.nitro,
      nitroActive: this.nitroActive,
      driftActive: this.driftActive,
      driftScore: Math.round(this.driftScore),
      driftAngle: Math.round(this.driftAngle),
      driftDistance: Math.round(this.driftDistance),
      driftMultiplier: this.driftMultiplier,
      driftComboTimer: Math.min(1, Math.max(0, this.driftComboTimer / 1.15)),
      driftToast: this.driftToast,
      driftToastKind: this.driftToastKind,
      totalBankedDrift: this.totalBankedDrift,
      airborne: !this.grounded,
      zoneName: zone.name,
      cameraMode: this.cameraMode,
      playerX: this.pos.x,
      playerZ: this.pos.z,
      playerHeading: this.heading,
      actors,
      mission: { ...this.missionState },
      credits: this.credits,
      fps: this.fpsDisplay,
      surface: this.surface,
      speedTrapsHit: this.speedTrapsHit,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.audio.dispose();
    this.clearRivals();
    this.carRig.dispose();
    this.world.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
