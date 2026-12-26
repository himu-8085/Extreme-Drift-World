import * as THREE from 'three';
import { TextureBundle } from './textures';
import { TimeOfDay, WeatherMode, ZoneId } from './types';

export interface StaticBoxCollider {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  rotY?: number;
}

export interface RampSurface {
  x: number;
  z: number;
  halfW: number;
  halfL: number;
  rotY: number; // angle so +Z local goes UP from 0 to peakH
  peakH: number;
  baseY: number;
}

export interface SpeedTrapDef {
  x: number;
  z: number;
  label: string;
}

export interface TerrainSample {
  height: number;
  surface: 'asphalt' | 'dirt' | 'sand' | 'grass';
  onRamp: boolean;
}

export interface OpenWorldHandle {
  group: THREE.Group;
  colliders: StaticBoxCollider[];
  speedTraps: SpeedTrapDef[];
  highwayLoopPoints: THREE.Vector3[];
  cityLoopPoints: THREE.Vector3[];
  sampleTerrain: (x: number, z: number) => TerrainSample;
  getZoneAt: (x: number, z: number) => { id: ZoneId; name: string };
  updateEnvironment: (time: TimeOfDay, weather: WeatherMode) => void;
  updateDynamic: (elapsed: number, dt: number, playerPos: THREE.Vector3, isRain: boolean) => void;
  dispose: () => void;
}

export function buildOpenWorld(
  scene: THREE.Scene,
  textures: TextureBundle,
): OpenWorldHandle {
  const group = new THREE.Group();
  const colliders: StaticBoxCollider[] = [];
  const ramps: RampSurface[] = [];
  const speedTraps: SpeedTrapDef[] = [
    { x: 430, z: -40, label: 'Runway Trap' },
    { x: 0, z: -290, label: 'North Ring' },
    { x: -290, z: 0, label: 'West Highway' },
    { x: 245, z: 0, label: 'Sky Bridge' },
  ];

  // Track materials that respond to weather / time of day
  const roadMaterials: THREE.MeshStandardMaterial[] = [];
  const emissiveBuildingMats: THREE.MeshStandardMaterial[] = [];
  const streetLampBulbMats: THREE.MeshBasicMaterial[] = [];

  // --- Shared Environment Lighting Rig ---
  const sunLight = new THREE.DirectionalLight(0xffdfb0, 2.2);
  sunLight.position.set(160, 210, 110);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 480;
  const sd = 85;
  sunLight.shadow.camera.left = -sd;
  sunLight.shadow.camera.right = sd;
  sunLight.shadow.camera.top = sd;
  sunLight.shadow.camera.bottom = -sd;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.04;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight(0x8ec5ff, 0x3b4a3e, 0.9);
  scene.add(hemiLight);

  const rimLight = new THREE.DirectionalLight(0x8cb4ff, 0.45);
  rimLight.position.set(-140, 90, -140);
  scene.add(rimLight);

  // --- Sky Gradient Dome ---
  const skyUniforms = {
    topColor: { value: new THREE.Color(0x1f3c88) },
    horizonColor: { value: new THREE.Color(0xfca17d) },
    bottomColor: { value: new THREE.Color(0x1e293b) },
  };
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        vec3 col = mix(horizonColor, topColor, pow(max(h, 0.0), 0.52));
        col = mix(bottomColor, col, smoothstep(-0.18, 0.02, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(980, 24, 16), skyMat);
  scene.add(skyDome);

  // Sun disc mesh
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(22, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xffefc2 }),
  );
  scene.add(sunDisc);

  // Moving Clouds (InstancedMesh)
  const cloudCount = 48;
  const cloudGeo = new THREE.BoxGeometry(1, 1, 1);
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.95,
    metalness: 0.0,
    transparent: true,
    opacity: 0.72,
  });
  const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  const cloudData: { x: number; y: number; z: number; sx: number; sy: number; sz: number; speed: number }[] = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < cloudCount; i++) {
    const c = {
      x: (Math.random() - 0.5) * 1400,
      y: 125 + Math.random() * 65,
      z: (Math.random() - 0.5) * 1400,
      sx: 38 + Math.random() * 56,
      sy: 7 + Math.random() * 8,
      sz: 24 + Math.random() * 34,
      speed: 2.5 + Math.random() * 4.5,
    };
    cloudData.push(c);
    dummy.position.set(c.x, c.y, c.z);
    dummy.scale.set(c.sx, c.sy, c.sz);
    dummy.rotation.set(0, Math.random() * Math.PI, 0);
    dummy.updateMatrix();
    clouds.setMatrixAt(i, dummy.matrix);
  }
  clouds.instanceMatrix.needsUpdate = true;
  clouds.frustumCulled = false;
  group.add(clouds);

  // --- Helper: Asphalt Material factory ---
  const makeRoadMat = (tex: THREE.CanvasTexture, repeatX = 1, repeatY = 1, tint = 0xffffff) => {
    const t = tex.clone();
    t.needsUpdate = true;
    t.repeat.set(repeatX, repeatY);
    const m = new THREE.MeshStandardMaterial({
      map: t,
      color: tint,
      roughness: 0.78,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    roadMaterials.push(m);
    return m;
  };

  // --- 1. Base Ground Plane (extended to horizon) ---
  const groundMat = new THREE.MeshStandardMaterial({
    map: textures.grass,
    roughness: 0.96,
    metalness: 0.0,
  });
  const baseGround = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), groundMat);
  baseGround.rotation.x = -Math.PI / 2;
  baseGround.receiveShadow = true;
  group.add(baseGround);

  // Biome Ground Patches (subtle height +0.02 to avoid Z-fighting)
  const addPatch = (w: number, d: number, x: number, z: number, mat: THREE.Material, rotY = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = rotY;
    m.position.set(x, 0.025, z);
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  // Desert Canyon ground (West)
  const desertMat = new THREE.MeshStandardMaterial({ map: textures.sand, roughness: 0.96, color: 0xebb980 });
  addPatch(420, 440, -490, 0, desertMat);

  // Beach Golden Sand (South-West)
  const beachMat = new THREE.MeshStandardMaterial({ map: textures.sand, roughness: 0.94, color: 0xf4dca4 });
  addPatch(420, 420, -420, 420, beachMat);

  // Animated Ocean along the outer South-West & South horizon
  const oceanGeo = new THREE.PlaneGeometry(1600, 620, 28, 12);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = new THREE.MeshPhysicalMaterial({
    color: 0x0e7490,
    roughness: 0.14,
    metalness: 0.35,
    clearcoat: 1.0,
    clearcoatRoughness: 0.1,
    transparent: true,
    opacity: 0.9,
  });
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.position.set(-760, -0.35, 760);
  ocean.rotation.y = Math.PI * 0.25;
  group.add(ocean);

  // Canal water running under the Sky Bridge (separating City east from Airport island)
  const canalMat = new THREE.MeshPhysicalMaterial({
    color: 0x0369a1,
    roughness: 0.12,
    metalness: 0.3,
    clearcoat: 1.0,
  });
  const canal = new THREE.Mesh(new THREE.PlaneGeometry(76, 520), canalMat);
  canal.rotation.x = -Math.PI / 2;
  canal.position.set(245, -0.25, -40);
  group.add(canal);

  // Off-Road Rally Dirt Basin (North-West)
  const dirtMat = new THREE.MeshStandardMaterial({ map: textures.dirt, roughness: 0.95 });
  addPatch(340, 320, -420, -390, dirtMat);

  // --- 2. Mega City Plaza & Grid Avenues ---
  const plazaMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  addPatch(400, 400, 0, 0, plazaMat);

  const cityRoadMat = makeRoadMat(textures.roadAsphalt, 1, 14);
  const addRoadStrip = (
    x: number,
    z: number,
    width: number,
    length: number,
    rotY: number,
    tex: THREE.CanvasTexture,
    repY = Math.max(1, Math.round(length / 32)),
    y = 0.06,
  ) => {
    const mat = makeRoadMat(tex, 1, repY);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, length), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = rotY;
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  // City North-South & East-West Boulevards
  addRoadStrip(0, 0, 20, 580, 0, textures.highwayAsphalt, 16, 0.07);
  addRoadStrip(0, 0, 20, 580, Math.PI / 2, textures.highwayAsphalt, 16, 0.075);
  addRoadStrip(-140, 0, 14, 340, 0, textures.roadAsphalt, 10, 0.065);
  addRoadStrip(140, 0, 14, 340, 0, textures.roadAsphalt, 10, 0.065);
  addRoadStrip(0, -140, 14, 340, Math.PI / 2, textures.roadAsphalt, 10, 0.065);
  addRoadStrip(0, 140, 14, 340, Math.PI / 2, textures.roadAsphalt, 10, 0.065);

  // Connecting Spurs to Biomes
  addRoadStrip(410, 0, 18, 220, Math.PI / 2, textures.highwayAsphalt, 6, 0.075); // to Airport
  addRoadStrip(-420, 0, 18, 280, Math.PI / 2, textures.highwayAsphalt, 8, 0.07); // to Desert
  addRoadStrip(0, 340, 20, 120, 0, textures.highwayAsphalt, 4, 0.07); // to Drift Arena
  addRoadStrip(0, -350, 18, 130, 0, textures.highwayAsphalt, 4, 0.07); // to Mountain
  addRoadStrip(-295, 295, 16, 230, Math.PI / 4, textures.highwayAsphalt, 7, 0.07); // to Beach
  addRoadStrip(295, 295, 16, 230, -Math.PI / 4, textures.highwayAsphalt, 7, 0.07); // to Stunt Park
  addRoadStrip(-295, -295, 16, 230, -Math.PI / 4, textures.dirt, 7, 0.07); // to Forest/Offroad

  // --- 3. Grand Ring Highway (Octagonal-Smooth Circular 4-Lane Expressway r=290) ---
  const highwayRadius = 290;
  const ringSegs = 48;
  const highwayLoopPoints: THREE.Vector3[] = [];
  for (let i = 0; i < ringSegs; i++) {
    const a1 = (i / ringSegs) * Math.PI * 2;
    const a2 = ((i + 1) / ringSegs) * Math.PI * 2;
    const am = (a1 + a2) * 0.5;
    const segLen = 2 * highwayRadius * Math.sin(Math.PI / ringSegs) + 1.8;
    const sx = Math.cos(am) * highwayRadius;
    const sz = Math.sin(am) * highwayRadius;
    highwayLoopPoints.push(new THREE.Vector3(Math.cos(a1) * highwayRadius, 0, Math.sin(a1) * highwayRadius));
    // Note: rotate road along tangent
    addRoadStrip(sx, sz, 22, segLen, -am, textures.highwayAsphalt, 2, 0.08);
  }

  // City traffic loop points (square around inner avenues)
  const cityLoopPoints: THREE.Vector3[] = [
    new THREE.Vector3(-140, 0, -140),
    new THREE.Vector3(140, 0, -140),
    new THREE.Vector3(140, 0, 140),
    new THREE.Vector3(-140, 0, 140),
  ];

  // --- 4. Mega City Skyscrapers & Street Detail ---
  const buildingDefs = [
    // Inner quadrant towers (keeping main avenues clear at x=0, ±140 and z=0, ±140)
    { x: -72, z: -72, w: 38, d: 38, h: 78, f: 0 },
    { x: -34, z: -88, w: 26, d: 28, h: 52, f: 1 },
    { x: -94, z: -38, w: 26, d: 28, h: 46, f: 2 },
    { x: 72, z: -72, w: 42, d: 40, h: 98, f: 1 },
    { x: 34, z: -90, w: 28, d: 26, h: 58, f: 3 },
    { x: 96, z: -40, w: 26, d: 26, h: 48, f: 0 },
    { x: 72, z: 72, w: 40, d: 38, h: 86, f: 3 },
    { x: 36, z: 92, w: 24, d: 24, h: 42, f: 2 },
    { x: -64, z: 68, w: 34, d: 32, h: 66, f: 0 },
    // Outer ring city blocks
    { x: -188, z: -72, w: 36, d: 44, h: 60, f: 2 },
    { x: -188, z: 70, w: 38, d: 40, h: 54, f: 1 },
    { x: 185, z: -88, w: 34, d: 42, h: 64, f: 3 },
    { x: 185, z: 86, w: 34, d: 42, h: 58, f: 0 },
    { x: -72, z: -188, w: 46, d: 32, h: 62, f: 1 },
    { x: 72, z: -188, w: 46, d: 32, h: 74, f: 3 },
    { x: -72, z: 188, w: 42, d: 30, h: 48, f: 2 },
    { x: 72, z: 188, w: 46, d: 32, h: 58, f: 0 },
  ];

  const roofMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85, metalness: 0.2 });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const buildingMats = textures.buildingFacades.map((fac) => {
    const m = new THREE.MeshStandardMaterial({
      map: fac.map,
      emissive: 0xffffff,
      emissiveMap: fac.emissive,
      emissiveIntensity: 0.35,
      roughness: 0.42,
      metalness: 0.35,
    });
    emissiveBuildingMats.push(m);
    return m;
  });

  for (const b of buildingDefs) {
    const geo = new THREE.BoxGeometry(b.w, b.h, b.d);
    const mesh = new THREE.Mesh(geo, [
      buildingMats[b.f],
      buildingMats[b.f],
      roofMat,
      roofMat,
      buildingMats[b.f],
      buildingMats[b.f],
    ]);
    mesh.position.set(b.x, b.h * 0.5, b.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    // Rooftop crown detail
    const crown = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.65, 3.2, b.d * 0.65), roofMat);
    crown.position.set(b.x, b.h + 1.6, b.z);
    group.add(crown);

    if (b.h >= 72) {
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.55, 16, 8), roofMat);
      spire.position.set(b.x, b.h + 11, b.z);
      group.add(spire);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 8), beaconMat);
      beacon.position.set(b.x, b.h + 19, b.z);
      group.add(beacon);
    }

    colliders.push({ x: b.x, y: b.h * 0.5, z: b.z, hx: b.w * 0.5, hy: b.h * 0.5, hz: b.d * 0.5 });
  }

  // City Central Plaza Arch / Landmark
  const archMat = new THREE.MeshStandardMaterial({ color: 0xf97316, metalness: 0.55, roughness: 0.3 });
  const plazaArch = new THREE.Mesh(new THREE.TorusGeometry(13, 0.75, 12, 32, Math.PI), archMat);
  plazaArch.position.set(0, 0, -28);
  plazaArch.castShadow = true;
  group.add(plazaArch);

  // --- 5. Underground Tunnel (North Avenue x:0, z:-170..-250) ---
  const tunnelConcrete = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.88 });
  const tunnelGeo = new THREE.CylinderGeometry(14, 14, 72, 18, 1, true, 0, Math.PI);
  tunnelGeo.rotateZ(Math.PI / 2);
  tunnelGeo.rotateY(Math.PI / 2);
  const tunnelArch = new THREE.Mesh(tunnelGeo, tunnelConcrete);
  tunnelArch.material = tunnelConcrete.clone();
  tunnelArch.material.side = THREE.DoubleSide;
  tunnelArch.position.set(0, 0, -206);
  group.add(tunnelArch);

  // Earth hill mound resting over the tunnel
  const hillOverTunnel = new THREE.Mesh(
    new THREE.SphereGeometry(32, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
    new THREE.MeshStandardMaterial({ map: textures.grass, roughness: 0.96 }),
  );
  hillOverTunnel.scale.set(1.2, 0.55, 1.35);
  hillOverTunnel.position.set(0, 12, -206);
  // Actually place flanking hill mounds + flat roof block so inside tunnel is 100% clear!
  group.remove(hillOverTunnel);
  for (const s of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(10, 11, 72), tunnelConcrete);
    wall.position.set(s * 17.5, 5.5, -206);
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);
    colliders.push({ x: s * 17.5, y: 5.5, z: -206, hx: 5, hy: 5.5, hz: 36 });
  }
  const tunnelCap = new THREE.Mesh(
    new THREE.BoxGeometry(45, 5, 72),
    new THREE.MeshStandardMaterial({ map: textures.grass, roughness: 0.95 }),
  );
  tunnelCap.position.set(0, 13.5, -206);
  tunnelCap.castShadow = true;
  group.add(tunnelCap);

  // Warm orange tunnel ceiling strip lights
  const tunnelStripMat = new THREE.MeshBasicMaterial({ color: 0xfdba74 });
  for (let z = -236; z <= -176; z += 15) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(8, 0.35, 1.6), tunnelStripMat);
    strip.position.set(0, 10.6, z);
    group.add(strip);
  }

  // --- 6. Suspension Sky Bridge (East Avenue x: 205..285, z: 0) ---
  const bridgeDeckMat = makeRoadMat(textures.highwayAsphalt, 1, 5);
  const bridgeDeck = new THREE.Mesh(new THREE.BoxGeometry(82, 0.7, 22), bridgeDeckMat);
  bridgeDeck.position.set(245, -0.1, 0);
  bridgeDeck.receiveShadow = true;
  group.add(bridgeDeck);

  const pylonMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.25, roughness: 0.45 });
  const cableMat = new THREE.LineBasicMaterial({ color: 0xe2e8f0 });
  for (const px of [215, 275]) {
    for (const s of [-1, 1]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(2.6, 36, 2.6), pylonMat);
      tower.position.set(px, 18, s * 12.2);
      tower.castShadow = true;
      group.add(tower);
      colliders.push({ x: px, y: 18, z: s * 12.2, hx: 1.5, hy: 18, hz: 1.5 });

      // Stay cables fanning down to bridge deck
      for (const d of [-22, -14, -7, 7, 14, 22]) {
        const pts = [new THREE.Vector3(px, 34, s * 12.2), new THREE.Vector3(px + d, 0.6, s * 10.5)];
        const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
        group.add(new THREE.Line(lineGeo, cableMat));
      }
    }
    // Cross beam between pylons
    const beam = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.4, 26), pylonMat);
    beam.position.set(px, 28, 0);
    group.add(beam);
  }

  // Bridge side guardrails
  for (const s of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(82, 1.1, 0.6), pylonMat);
    rail.position.set(245, 0.65, s * 11.2);
    group.add(rail);
    colliders.push({ x: 245, y: 0.65, z: s * 11.2, hx: 41, hy: 0.7, hz: 0.4 });
  }

  // --- 7. Airport Runway (East: x=430, z=-300..200) ---
  const runway = new THREE.Mesh(
    new THREE.PlaneGeometry(46, 520),
    makeRoadMat(textures.runwayAsphalt, 1, 5),
  );
  runway.rotation.x = -Math.PI / 2;
  runway.position.set(430, 0.08, -50);
  runway.receiveShadow = true;
  group.add(runway);

  // Runway edge lights
  const rwLightMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  for (let z = -295; z <= 195; z += 28) {
    for (const s of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.42, 6, 6), rwLightMat);
      b.position.set(430 + s * 24.5, 0.4, z);
      group.add(b);
    }
  }
  // Control Tower & Hangar
  const towerBase = new THREE.Mesh(new THREE.BoxGeometry(10, 26, 10), roofMat);
  towerBase.position.set(492, 13, -100);
  towerBase.castShadow = true;
  group.add(towerBase);
  const towerTop = new THREE.Mesh(
    new THREE.CylinderGeometry(8, 6, 6, 12),
    new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.15, metalness: 0.6 }),
  );
  towerTop.position.set(492, 29, -100);
  group.add(towerTop);
  colliders.push({ x: 492, y: 15, z: -100, hx: 6, hy: 15, hz: 6 });

  const hangar = new THREE.Mesh(
    new THREE.CylinderGeometry(18, 18, 44, 16, 1, false, 0, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.55, roughness: 0.4 }),
  );
  hangar.rotation.z = Math.PI / 2;
  hangar.position.set(500, 0, 20);
  hangar.castShadow = true;
  group.add(hangar);
  colliders.push({ x: 500, y: 9, z: 20, hx: 22, hy: 9, hz: 18 });

  // --- 8. Drift Arena (South: x=0, z=420) ---
  const driftPadMesh = new THREE.Mesh(
    new THREE.CircleGeometry(105, 48),
    makeRoadMat(textures.driftPad, 1, 1),
  );
  driftPadMesh.rotation.x = -Math.PI / 2;
  driftPadMesh.position.set(0, 0.08, 420);
  driftPadMesh.receiveShadow = true;
  group.add(driftPadMesh);

  // Center drift donut monument & outer clipping barrier ring
  const donut = new THREE.Mesh(
    new THREE.CylinderGeometry(8, 9, 1.5, 24),
    new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.4, metalness: 0.2 }),
  );
  donut.position.set(0, 0.75, 420);
  donut.castShadow = true;
  group.add(donut);
  colliders.push({ x: 0, y: 0.8, z: 420, hx: 7.5, hy: 1.0, hz: 7.5 });

  // Drift clipping cones (visual markers)
  const coneGeo = new THREE.ConeGeometry(0.45, 1.25, 10);
  const coneMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(Math.cos(a) * 56, 0.62, 420 + Math.sin(a) * 56);
    group.add(cone);
  }
  // Floodlight masts around Drift Arena
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.4 });
  const floodBulbMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
  streetLampBulbMats.push(floodBulbMat);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const fx = Math.cos(a) * 108;
    const fz = 420 + Math.sin(a) * 108;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.65, 26, 8), mastMat);
    pole.position.set(fx, 13, fz);
    group.add(pole);
    const head = new THREE.Mesh(new THREE.BoxGeometry(5, 1.4, 1.4), floodBulbMat);
    head.position.set(fx, 26, fz);
    head.lookAt(0, 0, 420);
    group.add(head);
    colliders.push({ x: fx, y: 13, z: fz, hx: 0.8, hy: 13, hz: 0.8 });
  }

  // --- 9. Stunt Park (South-East: x=360, z=360) ---
  const stuntMat = new THREE.MeshStandardMaterial({ color: 0x52525b, roughness: 0.82, polygonOffset: true, polygonOffsetFactor: -1 });
  addPatch(190, 190, 360, 360, stuntMat);

  const rampMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45, metalness: 0.15 });
  const addRamp = (x: number, z: number, halfW: number, halfL: number, peakH: number, rotY: number) => {
    ramps.push({ x, z, halfW, halfL, rotY, peakH, baseY: 0 });
    // Build sloped wedge BufferGeometry (local -halfL = height 0, +halfL = height peakH)
    const shape = new THREE.Shape();
    shape.moveTo(-halfL, 0);
    shape.lineTo(halfL, 0);
    shape.lineTo(halfL, peakH);
    shape.closePath();
    const rGeo = new THREE.ExtrudeGeometry(shape, { depth: halfW * 2, bevelEnabled: false });
    rGeo.translate(0, 0, -halfW);
    // Extrude is in XY with depth on Z; rotate Y by -PI/2 so shape +X maps to local +Z
    rGeo.rotateY(-Math.PI / 2);
    const mesh = new THREE.Mesh(rGeo, rampMat);
    mesh.position.set(x, 0, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  addRamp(345, 360, 6.5, 11, 5.2, 0);
  addRamp(385, 360, 6.5, 11, 5.2, Math.PI);
  addRamp(360, 320, 7.5, 13, 6.4, Math.PI / 2);
  addRamp(360, 415, 7.5, 13, 6.4, -Math.PI / 2);
  // Bonus highway stunt ramp near Drift Arena approach
  addRamp(180, 290, 6.0, 10, 4.4, Math.PI / 2);

  // Decorative neon ring arches over stunt park
  for (const [rx, rz, ry] of [
    [345, 385, 0],
    [385, 335, 0],
  ]) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(9, 0.5, 10, 28, Math.PI),
      new THREE.MeshBasicMaterial({ color: 0xa855f7 }),
    );
    ring.position.set(rx, 0, rz);
    ring.rotation.y = ry;
    group.add(ring);
  }

  // --- 10. Parking Plaza (South-West edge of Mega City: x=-130, z=145) ---
  const parkMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(84, 72),
    new THREE.MeshStandardMaterial({ map: textures.parking, roughness: 0.88, polygonOffset: true, polygonOffsetFactor: -1 }),
  );
  parkMesh.rotation.x = -Math.PI / 2;
  parkMesh.position.set(-130, 0.085, 155);
  parkMesh.receiveShadow = true;
  group.add(parkMesh);

  // --- 11. Mountain Switchbacks & Scenic Peaks (North: z=-360..-580) ---
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.94 });
  const peaks = [
    { x: -160, z: -480, r: 92, h: 98 },
    { x: 140, z: -490, r: 105, h: 112 },
    { x: 0, z: -560, r: 120, h: 128 },
    { x: -320, z: -520, r: 85, h: 86 },
    { x: 310, z: -480, r: 96, h: 94 },
    { x: 560, z: -380, r: 90, h: 78 },
  ];
  for (const p of peaks) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(p.r, p.h, 8), rockMat);
    cone.position.set(p.x, p.h * 0.5 - 2, p.z);
    cone.rotation.y = Math.random() * Math.PI;
    cone.receiveShadow = true;
    group.add(cone);
    // Snow cap on tallest peaks
    if (p.h > 92) {
      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(p.r * 0.34, p.h * 0.32, 8),
        new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.8 }),
      );
      cap.position.set(p.x, p.h * 0.83, p.z);
      cap.rotation.y = cone.rotation.y;
      group.add(cap);
    }
    colliders.push({ x: p.x, y: p.h * 0.25, z: p.z, hx: p.r * 0.58, hy: p.h * 0.4, hz: p.r * 0.58 });
  }

  // Winding mountain road strip
  addRoadStrip(0, -400, 18, 280, Math.PI / 2, textures.roadAsphalt, 8, 0.08);
  addRoadStrip(-180, -370, 16, 200, Math.PI * 0.32, textures.roadAsphalt, 6, 0.08);
  addRoadStrip(180, -370, 16, 200, -Math.PI * 0.32, textures.roadAsphalt, 6, 0.08);

  // --- 12. Desert Canyon Red Mesas (West: x=-480..-600) ---
  const mesaMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.92 });
  const mesas = [
    { x: -535, z: -95, w: 60, h: 48, d: 52 },
    { x: -545, z: 95, w: 64, h: 56, d: 58 },
    { x: -460, z: -165, w: 46, h: 36, d: 42 },
    { x: -475, z: 165, w: 48, h: 38, d: 44 },
    { x: -640, z: 0, w: 80, h: 68, d: 140 },
  ];
  for (const m of mesas) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(m.w, m.h, m.d), mesaMat);
    mesh.position.set(m.x, m.h * 0.5 - 1, m.z);
    mesh.receiveShadow = true;
    group.add(mesh);
    colliders.push({ x: m.x, y: m.h * 0.5, z: m.z, hx: m.w * 0.5, hy: m.h * 0.5, hz: m.d * 0.5 });
  }

  // --- 13. Instanced Trees (Forest Pines + Beach Palms) & Street Lights ---
  const treeCount = 180;
  const trunkGeo = new THREE.CylinderGeometry(0.45, 0.65, 5.2, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.95 });
  const foliageGeo = new THREE.ConeGeometry(3.4, 10.5, 7);
  const foliageMat = new THREE.MeshStandardMaterial({ color: 0x2d6a4f, roughness: 0.88 });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const crowns = new THREE.InstancedMesh(foliageGeo, foliageMat, treeCount);
  const treeTint = new THREE.Color();
  let ti = 0;

  const placeTree = (x: number, z: number, scale: number, tintHex: number) => {
    if (ti >= treeCount) return;
    dummy.position.set(x, 2.6 * scale, z);
    dummy.scale.setScalar(scale);
    dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
    dummy.updateMatrix();
    trunks.setMatrixAt(ti, dummy.matrix);

    dummy.position.set(x, 9.2 * scale, z);
    dummy.scale.set(scale * 1.05, scale * (0.9 + Math.random() * 0.35), scale * 1.05);
    dummy.updateMatrix();
    crowns.setMatrixAt(ti, dummy.matrix);
    treeTint.setHex(tintHex);
    crowns.setColorAt(ti, treeTint);
    ti++;
  };

  // Forest NW trees
  for (let i = 0; i < 110; i++) {
    const x = -540 + Math.random() * 280;
    const z = -540 + Math.random() * 280;
    if (Math.hypot(x + 420, z + 390) < 55) continue; // keep rally center clear
    placeTree(x, z, 0.85 + Math.random() * 0.5, i % 2 === 0 ? 0x2d6a4f : 0x40916c);
  }
  // Beach palm-tinted trees
  for (let i = 0; i < 38; i++) {
    const x = -480 + Math.random() * 210;
    const z = 310 + Math.random() * 190;
    if (Math.abs(x + z) < 120) continue; // keep beach highway clear
    placeTree(x, z, 0.9 + Math.random() * 0.35, 0x52b788);
  }
  // City perimeter trees
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const r = 232 + Math.random() * 18;
    const tx = Math.cos(a) * r;
    const tz = Math.sin(a) * r;
    if (Math.abs(tx) < 28 || Math.abs(tz) < 28) continue;
    placeTree(tx, tz, 0.85 + Math.random() * 0.3, 0x3b7a57);
  }
  trunks.count = ti;
  crowns.count = ti;
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  crowns.computeBoundingSphere();
  group.add(trunks, crowns);

  // Instanced Street Lights along City Boulevards & Ring Highway
  const lampPositions: [number, number][] = [];
  for (let d = -260; d <= 260; d += 52) {
    if (Math.abs(d) < 30) continue;
    lampPositions.push([12.5, d], [-12.5, d], [d, 12.5], [d, -12.5]);
  }
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    lampPositions.push([Math.cos(a) * 304, Math.sin(a) * 304]);
  }
  const poleGeo = new THREE.CylinderGeometry(0.18, 0.25, 9.2, 6);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.4 });
  const bulbGeo = new THREE.BoxGeometry(1.4, 0.35, 0.6);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe4b5 });
  streetLampBulbMats.push(bulbMat);

  const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
  const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lampPositions.length);
  lampPositions.forEach(([lx, lz], idx) => {
    dummy.position.set(lx, 4.6, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    poles.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(lx, 9.2, lz);
    dummy.updateMatrix();
    bulbs.setMatrixAt(idx, dummy.matrix);
  });
  poles.instanceMatrix.needsUpdate = true;
  bulbs.instanceMatrix.needsUpdate = true;
  poles.computeBoundingSphere();
  bulbs.computeBoundingSphere();
  group.add(poles, bulbs);

  // Speed Trap Gantries (sleek overhead arches)
  const trapFrameMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.35 });
  const trapAccentMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  for (const trap of speedTraps) {
    const rot = Math.abs(trap.x) > Math.abs(trap.z) ? 0 : Math.PI / 2;
    const g = new THREE.Group();
    g.position.set(trap.x, 0, trap.z);
    g.rotation.y = rot;
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.9, 8.2, 0.9), trapFrameMat);
      post.position.set(s * 12.5, 4.1, 0);
      g.add(post);
    }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(26, 1.1, 0.9), trapFrameMat);
    bar.position.set(0, 8.2, 0);
    g.add(bar);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(16, 0.32, 1.05), trapAccentMat);
    strip.position.set(0, 8.2, 0);
    g.add(strip);
    group.add(g);
  }

  // --- Rain Particle System (anchored around player) ---
  const rainCount = 900;
  const rainGeo = new THREE.BufferGeometry();
  const rainPos = new Float32Array(rainCount * 3);
  for (let i = 0; i < rainCount; i++) {
    rainPos[i * 3] = (Math.random() - 0.5) * 90;
    rainPos[i * 3 + 1] = Math.random() * 38;
    rainPos[i * 3 + 2] = (Math.random() - 0.5) * 90;
  }
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.PointsMaterial({
    color: 0xbae6fd,
    size: 0.28,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  const rainPoints = new THREE.Points(rainGeo, rainMat);
  rainPoints.visible = false;
  rainPoints.frustumCulled = false;
  scene.add(rainPoints);

  scene.add(group);

  // --- Terrain Height & Surface Solver ---
  const sampleTerrain = (x: number, z: number): TerrainSample => {
    let bestH = 0;
    let onRamp = false;

    for (let i = 0; i < ramps.length; i++) {
      const r = ramps[i];
      const dx = x - r.x;
      const dz = z - r.z;
      const cos = Math.cos(r.rotY);
      const sin = Math.sin(r.rotY);
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      if (Math.abs(lx) <= r.halfW && lz >= -r.halfL && lz <= r.halfL) {
        const t = (lz + r.halfL) / (r.halfL * 2);
        const h = r.baseY + t * r.peakH;
        if (h > bestH) {
          bestH = h;
          onRamp = true;
        }
      }
    }

    // Surface classification
    const distFromCenter = Math.hypot(x, z);
    let surface: TerrainSample['surface'] = 'asphalt';
    if (x < -290 && z > -210 && z < 210) {
      surface = Math.abs(z) < 12 ? 'asphalt' : 'sand';
    } else if (x < -260 && z > 250) {
      surface = Math.abs(x + z) < 18 ? 'asphalt' : 'sand';
    } else if (x < -250 && z < -250) {
      surface = 'dirt';
    } else if (distFromCenter > 315 && Math.hypot(x, z - 420) > 108 && !(x > 395 && x < 465 && z > -320 && z < 220)) {
      surface = 'grass';
    }
    if (onRamp) surface = 'asphalt';

    return { height: bestH, surface, onRamp };
  };

  const getZoneAt = (x: number, z: number): { id: ZoneId; name: string } => {
    if (Math.hypot(x, z - 420) < 118) return { id: 'drift_arena', name: 'Drift Arena' };
    if (x > 380 && x < 515 && z > -315 && z < 215) return { id: 'airport', name: 'Airport Runway' };
    if (x > 255 && x < 480 && z > 255 && z < 480) return { id: 'stunt_park', name: 'Stunt Park' };
    if (x > 195 && x < 295 && Math.abs(z) < 28) return { id: 'bridge', name: 'Sky Bridge' };
    if (Math.abs(x) < 24 && z > -250 && z < -165) return { id: 'tunnel', name: 'Underground Tunnel' };
    if (x > -175 && x < -85 && z > 115 && z < 195) return { id: 'parking', name: 'Parking Plaza' };
    if (x < -270 && z > 240) return { id: 'beach', name: 'Beach Highway' };
    if (x < -290 && z >= -200 && z <= 200) return { id: 'desert', name: 'Desert Canyon' };
    if (x < -310 && z < -310) return { id: 'offroad', name: 'Off-Road Rally' };
    if (x < -210 && z < -210) return { id: 'forest', name: 'Forest Pines Road' };
    if (z < -330) return { id: 'mountain', name: 'Mountain Switchbacks' };
    const r = Math.hypot(x, z);
    if (r >= 245 && r <= 330) return { id: 'highway', name: 'Grand Ring Highway' };
    return { id: 'downtown', name: 'Mega City Plaza' };
  };

  // --- Dynamic Environment Lighting & Weather ---
  let currentNight = 0;
  const updateEnvironment = (time: TimeOfDay, weather: WeatherMode) => {
    const isRain = weather === 'rain';
    rainPoints.visible = isRain;

    if (time === 'day') {
      skyUniforms.topColor.value.setHex(isRain ? 0x334155 : 0x1d68c4);
      skyUniforms.horizonColor.value.setHex(isRain ? 0x64748b : 0xbce0fd);
      skyUniforms.bottomColor.value.setHex(0x475569);
      scene.fog = new THREE.FogExp2(isRain ? 0x64748b : 0xb6dcf8, isRain ? 0.0028 : 0.0011);
      sunLight.color.setHex(isRain ? 0xcbd5e1 : 0xfff5e0);
      sunLight.intensity = isRain ? 1.15 : 2.35;
      sunLight.position.set(160, 240, 110);
      sunDisc.position.set(360, 420, 260);
      (sunDisc.material as THREE.MeshBasicMaterial).color.setHex(0xfffbeb);
      sunDisc.visible = !isRain;
      hemiLight.color.setHex(isRain ? 0x94a3b8 : 0x8ec5ff);
      hemiLight.groundColor.setHex(0x3f4a3c);
      hemiLight.intensity = isRain ? 0.85 : 1.05;
      currentNight = isRain ? 0.25 : 0.0;
    } else if (time === 'dawn') {
      skyUniforms.topColor.value.setHex(0x312e81);
      skyUniforms.horizonColor.value.setHex(0xfda4af);
      skyUniforms.bottomColor.value.setHex(0x1e293b);
      scene.fog = new THREE.FogExp2(isRain ? 0x475569 : 0xe8a5a5, isRain ? 0.003 : 0.0014);
      sunLight.color.setHex(0xffc9a8);
      sunLight.intensity = isRain ? 0.9 : 1.65;
      sunLight.position.set(-220, 85, -140);
      sunDisc.position.set(-520, 145, -340);
      (sunDisc.material as THREE.MeshBasicMaterial).color.setHex(0xfecdd3);
      sunDisc.visible = !isRain;
      hemiLight.color.setHex(0xfbcfe8);
      hemiLight.groundColor.setHex(0x334155);
      hemiLight.intensity = 0.72;
      currentNight = 0.35;
    } else if (time === 'sunset') {
      skyUniforms.topColor.value.setHex(isRain ? 0x1e293b : 0x1e3a8a);
      skyUniforms.horizonColor.value.setHex(isRain ? 0x475569 : 0xfb923c);
      skyUniforms.bottomColor.value.setHex(0x1e1b2e);
      scene.fog = new THREE.FogExp2(isRain ? 0x475569 : 0xd98a6c, isRain ? 0.0029 : 0.00135);
      sunLight.color.setHex(0xffb574);
      sunLight.intensity = isRain ? 1.0 : 2.15;
      sunLight.position.set(-180, 95, 160);
      sunDisc.position.set(-480, 160, 390);
      (sunDisc.material as THREE.MeshBasicMaterial).color.setHex(0xfed7aa);
      sunDisc.visible = !isRain;
      hemiLight.color.setHex(0xfdba74);
      hemiLight.groundColor.setHex(0x27272a);
      hemiLight.intensity = 0.78;
      currentNight = 0.3;
    } else {
      // Night
      skyUniforms.topColor.value.setHex(0x030712);
      skyUniforms.horizonColor.value.setHex(0x0f172a);
      skyUniforms.bottomColor.value.setHex(0x020617);
      scene.fog = new THREE.FogExp2(0x0b1220, isRain ? 0.0032 : 0.0017);
      sunLight.color.setHex(0x93c5fd);
      sunLight.intensity = 0.65;
      sunLight.position.set(140, 180, -120);
      sunDisc.position.set(360, 380, -280);
      (sunDisc.material as THREE.MeshBasicMaterial).color.setHex(0xe2e8f0);
      sunDisc.visible = !isRain;
      hemiLight.color.setHex(0x1e3a8a);
      hemiLight.groundColor.setHex(0x0f172a);
      hemiLight.intensity = 0.55;
      currentNight = 1.0;
    }

    // Wet road reflections when raining
    for (const rm of roadMaterials) {
      rm.roughness = isRain ? 0.16 : 0.78;
      rm.metalness = isRain ? 0.42 : 0.08;
      rm.envMapIntensity = isRain ? 1.85 : 0.9;
    }
    for (const bm of emissiveBuildingMats) {
      bm.emissiveIntensity = time === 'night' ? 1.35 : time === 'day' ? 0.1 : 0.65;
    }
    for (const lm of streetLampBulbMats) {
      lm.color.setHex(currentNight > 0.2 ? 0xfef3c7 : 0x94a3b8);
    }
    cloudMat.color.setHex(time === 'night' ? 0x1e293b : time === 'sunset' ? 0xfed7aa : isRain ? 0x64748b : 0xffffff);
  };

  // Dynamic update per frame (ocean wave shimmer, drifting clouds, rain fall, shadow follow player)
  const oceanBaseY = new Float32Array(oceanGeo.attributes.position.count);
  for (let i = 0; i < oceanBaseY.length; i++) {
    oceanBaseY[i] = oceanGeo.attributes.position.getY(i);
  }
  const updateDynamic = (elapsed: number, dt: number, playerPos: THREE.Vector3, isRain: boolean) => {
    // Follow player with directional light shadow frustum so shadows stay crisp across the entire 1.4km world!
    sunLight.target.position.set(playerPos.x, 0, playerPos.z);
    sunLight.target.updateMatrixWorld();

    // Gently shift cloud drift
    for (let i = 0; i < cloudCount; i++) {
      const c = cloudData[i];
      c.x += c.speed * dt;
      if (c.x > 700) c.x = -700;
      dummy.position.set(c.x, c.y, c.z);
      dummy.scale.set(c.sx, c.sy, c.sz);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      clouds.setMatrixAt(i, dummy.matrix);
    }
    clouds.instanceMatrix.needsUpdate = true;

    // Subtle ocean ripple
    const oPos = oceanGeo.attributes.position;
    for (let i = 0; i < oPos.count; i++) {
      const ox = oPos.getX(i);
      const oz = oPos.getZ(i);
      oPos.setY(i, oceanBaseY[i] + Math.sin(elapsed * 1.4 + ox * 0.04 + oz * 0.03) * 0.35);
    }
    oPos.needsUpdate = true;

    // Rain falling relative to player
    if (isRain) {
      rainPoints.position.set(playerPos.x, 0, playerPos.z);
      const rp = rainGeo.attributes.position;
      for (let i = 0; i < rainCount; i++) {
        let y = rp.getY(i) - 38 * dt;
        if (y < 0) y += 38;
        rp.setY(i, y);
      }
      rp.needsUpdate = true;
    }
  };

  updateEnvironment('sunset', 'clear');

  return {
    group,
    colliders,
    speedTraps,
    highwayLoopPoints,
    cityLoopPoints,
    sampleTerrain,
    getZoneAt,
    updateEnvironment,
    updateDynamic,
    dispose: () => {
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else {
            m.material.dispose();
          }
        }
      });
      scene.remove(skyDome, sunDisc, sunLight, sunLight.target, hemiLight, rimLight, rainPoints, group);
    },
  };
}
