import * as THREE from 'three';
import { CarCustomization, CarSpec, SpoilerStyle, WheelStyle } from './types';
import { TextureBundle } from './textures';

export interface CarRig {
  root: THREE.Group;
  bodyTilt: THREE.Group; // pitch/roll weight transfer + suspension bounce
  paintMaterials: THREE.MeshPhysicalMaterial[];
  brakeLightMaterial: THREE.MeshStandardMaterial;
  headlightMaterial: THREE.MeshStandardMaterial;
  headlightCones: THREE.Mesh[];
  wheelPivotsFront: [THREE.Group, THREE.Group]; // FL, FR steering pivots
  wheelMeshes: THREE.Group[]; // FL, FR, RL, RR spinning wheel groups
  steeringWheel: THREE.Group;
  nitroFlames: THREE.Mesh[];
  neonPlane: THREE.Mesh;
  neonLight: THREE.PointLight | null;
  contactShadow: THREE.Mesh;
  spoilerGroup: THREE.Group;
  wheelPositions: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]; // local offsets
  cockpitOffset: THREE.Vector3;
  hoodOffset: THREE.Vector3;
  applyCustomization: (custom: CarCustomization) => void;
  setLights: (nightAmount: number, braking: boolean, nitro: boolean) => void;
  dispose: () => void;
}

function buildRimGroup(style: WheelStyle, radius: number, rimMat: THREE.Material, caliperMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const r = radius * 0.68;

  // Brake rotor disc
  const rotor = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.78, r * 0.78, 0.035, 16),
    new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.85, roughness: 0.35 }),
  );
  rotor.rotation.z = Math.PI / 2;
  g.add(rotor);

  // Caliper (offset slightly upward)
  const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.08, r * 0.42, r * 0.24), caliperMat);
  caliper.position.set(0, r * 0.38, -r * 0.34);
  g.add(caliper);

  // Rim barrel lip
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r, 0.25, 22, 1, true),
    rimMat,
  );
  barrel.rotation.z = Math.PI / 2;
  g.add(barrel);

  // Center hub cap
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.22, r * 0.24, 0.24, 14), rimMat);
  hub.rotation.z = Math.PI / 2;
  g.add(hub);

  const outerX = 0.095;
  const spokeCount =
    style === 'five_spoke'
      ? 5
      : style === 'mesh'
      ? 10
      : style === 'deep_dish'
      ? 6
      : style === 'aero_disc'
      ? 3
      : 7;

  if (style === 'aero_disc') {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.94, r * 0.94, 0.04, 20), rimMat);
    disc.rotation.z = Math.PI / 2;
    disc.position.x = outerX * 0.85;
    g.add(disc);
  }

  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    const thick = style === 'mesh' ? 0.025 : style === 'split_forged' ? 0.028 : style === 'deep_dish' ? 0.048 : 0.042;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.04, r * 1.0, thick), rimMat);
    spoke.position.set(outerX * (style === 'deep_dish' ? 0.35 : 0.72), Math.cos(a) * r * 0.48, Math.sin(a) * r * 0.48);
    spoke.rotation.x = a;
    g.add(spoke);
    if (style === 'split_forged') {
      const s2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, r * 0.95, thick * 0.85), rimMat);
      s2.position.set(
        outerX * 0.72,
        Math.cos(a + 0.16) * r * 0.48,
        Math.sin(a + 0.16) * r * 0.48,
      );
      s2.rotation.x = a + 0.24;
      g.add(s2);
    }
  }

  return g;
}

function buildSpoilerMesh(style: SpoilerStyle, spec: CarSpec, paintMat: THREE.Material, carbonMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const rearZ = spec.length * 0.45;
  const deckY = spec.rideHeight + spec.bodyHeight * 0.96;

  if (style === 'none') return g;

  if (style === 'lip') {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.82, 0.07, 0.22), paintMat);
    lip.position.set(0, deckY + 0.03, rearZ);
    lip.rotation.x = 0.24;
    lip.castShadow = true;
    g.add(lip);
    return g;
  }

  const wingMat = style === 'carbon_aero' ? carbonMat : paintMat;
  const wingW = spec.width * (style === 'carbon_aero' ? 1.04 : 0.94);
  const wingH = style === 'carbon_aero' ? 0.34 : 0.26;
  const blade = new THREE.Mesh(new THREE.BoxGeometry(wingW, 0.055, style === 'carbon_aero' ? 0.36 : 0.28), wingMat);
  blade.position.set(0, deckY + wingH, rearZ + 0.02);
  blade.rotation.x = 0.14;
  blade.castShadow = true;
  g.add(blade);

  // Twin uprights
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, wingH, 0.2), carbonMat);
    strut.position.set(side * spec.width * 0.28, deckY + wingH * 0.5, rearZ - 0.02);
    strut.rotation.x = 0.18;
    strut.castShadow = true;
    g.add(strut);

    // Endplates
    const endplate = new THREE.Mesh(
      new THREE.BoxGeometry(0.035, style === 'carbon_aero' ? 0.24 : 0.17, style === 'carbon_aero' ? 0.44 : 0.34),
      carbonMat,
    );
    endplate.position.set(side * wingW * 0.5, deckY + wingH, rearZ + 0.02);
    g.add(endplate);
  }
  return g;
}

export function buildCarRig(
  spec: CarSpec,
  initialCustom: CarCustomization,
  textures: TextureBundle,
  isPlayer: boolean,
): CarRig {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(initialCustom.color),
    metalness: initialCustom.finish === 'matte' ? 0.18 : 0.78,
    roughness: initialCustom.finish === 'matte' ? 0.62 : 0.22,
    clearcoat: initialCustom.finish === 'matte' ? 0.08 : 1.0,
    clearcoatRoughness: initialCustom.finish === 'matte' ? 0.45 : 0.06,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x16191f,
    metalness: 0.35,
    roughness: 0.42,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x0f1217,
    metalness: 0.2,
    roughness: 0.65,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a1320,
    metalness: 0.1,
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: isPlayer ? 0.72 : 0.9,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialCustom.wheelColor),
    metalness: 0.88,
    roughness: 0.22,
  });

  const caliperMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialCustom.caliperColor),
    metalness: 0.35,
    roughness: 0.35,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xe0f2fe,
    emissiveIntensity: 1.4,
    roughness: 0.1,
  });

  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xef4444,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x141619,
    roughness: 0.88,
    metalness: 0.05,
  });

  const halfL = spec.length * 0.5;
  const halfW = spec.width * 0.5;
  const baseY = spec.rideHeight;
  const bodyH = spec.bodyHeight;
  const cabH = spec.cabinHeight;

  // --- Sculpted main chassis silhouette via ExtrudeGeometry (along X axis, rotated to Z forward) ---
  const shape = new THREE.Shape();
  if (spec.carClass === 'suv') {
    shape.moveTo(-halfL, 0);
    shape.lineTo(halfL, 0);
    shape.lineTo(halfL, bodyH * 0.82);
    shape.lineTo(halfL * 0.72, bodyH);
    shape.lineTo(-halfL * 0.82, bodyH);
    shape.lineTo(-halfL, bodyH * 0.88);
    shape.closePath();
  } else if (spec.carClass === 'hypercar' || spec.carClass === 'supercar') {
    shape.moveTo(-halfL, 0);
    shape.lineTo(halfL, 0);
    shape.lineTo(halfL, bodyH * 0.48);
    shape.lineTo(halfL * 0.58, bodyH * 0.88);
    shape.lineTo(-halfL * 0.55, bodyH);
    shape.lineTo(-halfL, bodyH * 0.88);
    shape.closePath();
  } else if (spec.carClass === 'muscle') {
    shape.moveTo(-halfL, 0);
    shape.lineTo(halfL, 0);
    shape.lineTo(halfL, bodyH * 0.78);
    shape.lineTo(halfL * 0.88, bodyH * 0.94);
    shape.lineTo(-halfL * 0.86, bodyH);
    shape.lineTo(-halfL, bodyH * 0.84);
    shape.closePath();
  } else {
    shape.moveTo(-halfL, 0);
    shape.lineTo(halfL, 0);
    shape.lineTo(halfL, bodyH * 0.62);
    shape.lineTo(halfL * 0.68, bodyH * 0.92);
    shape.lineTo(-halfL * 0.72, bodyH);
    shape.lineTo(-halfL, bodyH * 0.86);
    shape.closePath();
  }

  const extrudeWidth = spec.width - 0.16;
  const chassisGeo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeWidth,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  chassisGeo.center();
  // Rotate so shape +X becomes car -Z (front)
  chassisGeo.rotateY(Math.PI / 2);

  const chassis = new THREE.Mesh(chassisGeo, paintMat);
  chassis.position.set(0, baseY + bodyH * 0.5, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  bodyTilt.add(chassis);

  // Lower carbon splitter & rocker side skirts
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.98, 0.08, 0.42), carbonMat);
  splitter.position.set(0, baseY + 0.04, -halfL + 0.1);
  bodyTilt.add(splitter);

  for (const s of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.10, spec.length * 0.58), carbonMat);
    skirt.position.set(s * (halfW - 0.04), baseY + 0.05, 0);
    bodyTilt.add(skirt);
  }

  // Rear diffuser
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.88, 0.18, 0.28), carbonMat);
  diffuser.position.set(0, baseY + 0.11, halfL - 0.06);
  bodyTilt.add(diffuser);

  // --- Sculpted Cabin / Greenhouse ---
  const cabShape = new THREE.Shape();
  if (spec.carClass === 'suv') {
    cabShape.moveTo(-halfL * 0.78, 0);
    cabShape.lineTo(halfL * 0.36, 0);
    cabShape.lineTo(halfL * 0.20, cabH);
    cabShape.lineTo(-halfL * 0.72, cabH);
    cabShape.closePath();
  } else if (spec.carClass === 'hypercar' || spec.carClass === 'supercar') {
    cabShape.moveTo(-halfL * 0.56, 0);
    cabShape.lineTo(halfL * 0.38, 0);
    cabShape.lineTo(halfL * 0.08, cabH);
    cabShape.lineTo(-halfL * 0.36, cabH);
    cabShape.closePath();
  } else {
    cabShape.moveTo(-halfL * 0.62, 0);
    cabShape.lineTo(halfL * 0.32, 0);
    cabShape.lineTo(halfL * 0.08, cabH);
    cabShape.lineTo(-halfL * 0.44, cabH);
    cabShape.closePath();
  }
  const cabGeo = new THREE.ExtrudeGeometry(cabShape, {
    depth: spec.width * 0.78,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  cabGeo.center();
  cabGeo.rotateY(Math.PI / 2);

  const cabin = new THREE.Mesh(cabGeo, glassMat);
  cabin.position.set(0, baseY + bodyH + cabH * 0.42, spec.carClass === 'suv' ? 0.24 : 0.10);
  cabin.castShadow = true;
  bodyTilt.add(cabin);

  // Painted roof cap
  const roofCapLen = spec.carClass === 'suv' ? spec.length * 0.48 : spec.length * 0.25;
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.76, 0.06, roofCapLen), paintMat);
  roofCap.position.set(0, baseY + bodyH + cabH * 0.90, spec.carClass === 'suv' ? 0.40 : 0.18);
  roofCap.castShadow = true;
  bodyTilt.add(roofCap);

  // Interior dashboard & rotating steering wheel (great in cockpit view!)
  const dash = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.74, 0.22, 0.38), trimMat);
  dash.position.set(0, baseY + bodyH + 0.08, -0.42);
  bodyTilt.add(dash);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(-spec.width * 0.2, baseY + bodyH + 0.20, -0.18);
  const swRing = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.02, 8, 18), trimMat);
  steeringWheel.add(swRing);
  const swTopMark = new THREE.Mesh(
    new THREE.BoxGeometry(0.03, 0.045, 0.04),
    new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xf97316, emissiveIntensity: 0.4 }),
  );
  swTopMark.position.set(0, 0.145, 0);
  steeringWheel.add(swTopMark);
  const swSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.02), rimMat);
  steeringWheel.add(swSpoke);
  steeringWheel.rotation.x = -0.35;
  bodyTilt.add(steeringWheel);

  // Front air intake grille
  const grille = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.56, bodyH * 0.36, 0.08), trimMat);
  grille.position.set(0, baseY + bodyH * 0.34, -halfL - 0.02);
  bodyTilt.add(grille);

  // Side mirrors
  for (const s of [-1, 1]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.09, 0.14), paintMat);
    mirror.position.set(s * (halfW + 0.05), baseY + bodyH + 0.06, -halfL * 0.24);
    bodyTilt.add(mirror);
  }

  // Hood scoop / power bulge for muscle & drift cars
  if (spec.carClass === 'muscle' || spec.carClass === 'drift') {
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.36, 0.09, spec.length * 0.22), carbonMat);
    scoop.position.set(0, baseY + bodyH * 0.96, -halfL * 0.44);
    bodyTilt.add(scoop);
  }

  // Wheel arch flares
  const wheelZFront = -spec.length * 0.31;
  const wheelZRear = spec.length * 0.31;
  const wheelX = halfW - 0.05;
  const wheelPositions: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-wheelX, spec.wheelRadius, wheelZFront), // FL
    new THREE.Vector3(wheelX, spec.wheelRadius, wheelZFront),  // FR
    new THREE.Vector3(-wheelX, spec.wheelRadius, wheelZRear),  // RL
    new THREE.Vector3(wheelX, spec.wheelRadius, wheelZRear),   // RR
  ];

  // LED Headlights & Taillight bar
  const headlightCones: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.24, 0.10, 0.09), headlightMat);
    hl.position.set(s * spec.width * 0.32, baseY + bodyH * 0.60, -halfL - 0.01);
    bodyTilt.add(hl);

    if (isPlayer) {
      const coneGeo = new THREE.ConeGeometry(2.6, 14, 14, 1, true);
      coneGeo.rotateX(Math.PI / 2);
      const coneMat = new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(s * spec.width * 0.32, baseY + bodyH * 0.5, -halfL - 7.1);
      bodyTilt.add(cone);
      headlightCones.push(cone);
    }
  }

  // Rear taillight bar
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.86, 0.09, 0.08), brakeLightMat);
  tailBar.position.set(0, baseY + bodyH * 0.68, halfL + 0.02);
  bodyTilt.add(tailBar);

  // License plate
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.12, 0.04),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4 }),
  );
  plate.position.set(0, baseY + bodyH * 0.36, halfL + 0.03);
  bodyTilt.add(plate);

  // Dual Exhaust Tips + Nitro Flames
  const exhaustGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.18, 12);
  exhaustGeo.rotateX(Math.PI / 2);
  const exhaustMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.92, roughness: 0.2 });
  const nitroFlames: THREE.Mesh[] = [];
  const flameGeo = new THREE.ConeGeometry(0.11, 0.95, 10);
  flameGeo.rotateX(Math.PI / 2);
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  for (const s of [-1, 1]) {
    const tip = new THREE.Mesh(exhaustGeo, exhaustMat);
    tip.position.set(s * spec.width * 0.24, baseY + 0.14, halfL + 0.05);
    bodyTilt.add(tip);

    const flame = new THREE.Mesh(flameGeo, flameMat.clone());
    flame.position.set(s * spec.width * 0.24, baseY + 0.14, halfL + 0.56);
    flame.visible = false;
    bodyTilt.add(flame);
    nitroFlames.push(flame);
  }

  // Spoiler container (swapped dynamically)
  const spoilerGroup = new THREE.Group();
  spoilerGroup.add(buildSpoilerMesh(initialCustom.spoiler, spec, paintMat, carbonMat));
  bodyTilt.add(spoilerGroup);

  // --- Wheels (4 articulated) ---
  const tireGeo = new THREE.CylinderGeometry(spec.wheelRadius, spec.wheelRadius, 0.28, 22);
  tireGeo.rotateZ(Math.PI / 2);

  const flPivot = new THREE.Group();
  flPivot.position.copy(wheelPositions[0]);
  const frPivot = new THREE.Group();
  frPivot.position.copy(wheelPositions[1]);
  const rlPivot = new THREE.Group();
  rlPivot.position.copy(wheelPositions[2]);
  const rrPivot = new THREE.Group();
  rrPivot.position.copy(wheelPositions[3]);

  root.add(flPivot, frPivot, rlPivot, rrPivot);
  const pivots = [flPivot, frPivot, rlPivot, rrPivot];
  const wheelMeshes: THREE.Group[] = [];
  let rimGroups: THREE.Group[] = [];

  for (let i = 0; i < 4; i++) {
    const isLeft = i === 0 || i === 2;
    const wg = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    wg.add(tire);

    const rim = buildRimGroup(initialCustom.wheelStyle, spec.wheelRadius, rimMat, caliperMat);
    if (isLeft) rim.rotation.y = Math.PI;
    wg.add(rim);
    rimGroups.push(rim);

    pivots[i].add(wg);
    wheelMeshes.push(wg);
  }

  // Soft Ground Contact Shadow
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(spec.width * 1.48, spec.length * 1.24),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.04;
  root.add(shadowPlane);

  // Neon Underglow plane + optional subtle point light (player only)
  const neonMat = new THREE.MeshBasicMaterial({
    map: textures.neonGlow,
    color: new THREE.Color(initialCustom.neonColor || '#000000'),
    transparent: true,
    opacity: initialCustom.neonColor ? 0.72 : 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const neonPlane = new THREE.Mesh(new THREE.PlaneGeometry(spec.width * 1.55, spec.length * 1.18), neonMat);
  neonPlane.rotation.x = -Math.PI / 2;
  neonPlane.position.y = 0.055;
  neonPlane.visible = Boolean(initialCustom.neonColor);
  root.add(neonPlane);

  const neonLight = isPlayer ? new THREE.PointLight(0x22d3ee, 0, 8, 2) : null;
  if (neonLight) {
    neonLight.position.set(0, 0.4, 0);
    root.add(neonLight);
  }

  const applyCustomization = (custom: CarCustomization) => {
    paintMat.color.set(custom.color);
    if (custom.finish === 'matte') {
      paintMat.metalness = 0.14;
      paintMat.roughness = 0.66;
      paintMat.clearcoat = 0.06;
    } else if (custom.finish === 'pearl') {
      paintMat.metalness = 0.55;
      paintMat.roughness = 0.16;
      paintMat.clearcoat = 1.0;
      paintMat.clearcoatRoughness = 0.03;
    } else {
      paintMat.metalness = 0.82;
      paintMat.roughness = 0.22;
      paintMat.clearcoat = 1.0;
      paintMat.clearcoatRoughness = 0.06;
    }
    paintMat.needsUpdate = true;

    rimMat.color.set(custom.wheelColor);
    caliperMat.color.set(custom.caliperColor);

    // Swap spoiler
    while (spoilerGroup.children.length > 0) {
      spoilerGroup.remove(spoilerGroup.children[0]);
    }
    spoilerGroup.add(buildSpoilerMesh(custom.spoiler, spec, paintMat, carbonMat));

    // Swap wheel rims
    rimGroups.forEach((rg, idx) => {
      wheelMeshes[idx].remove(rg);
    });
    rimGroups = [];
    for (let i = 0; i < 4; i++) {
      const isLeft = i === 0 || i === 2;
      const rim = buildRimGroup(custom.wheelStyle, spec.wheelRadius, rimMat, caliperMat);
      if (isLeft) rim.rotation.y = Math.PI;
      wheelMeshes[i].add(rim);
      rimGroups.push(rim);
    }

    // Neon
    const hasNeon = Boolean(custom.neonColor);
    neonPlane.visible = hasNeon;
    if (hasNeon) {
      neonMat.color.set(custom.neonColor);
      neonMat.opacity = 0.72;
      if (neonLight) {
        neonLight.color.set(custom.neonColor);
        neonLight.intensity = 2.6;
      }
    } else if (neonLight) {
      neonLight.intensity = 0;
    }
  };

  const setLights = (nightAmount: number, braking: boolean, nitro: boolean) => {
    headlightMat.emissiveIntensity = 1.0 + nightAmount * 2.2;
    brakeLightMat.emissiveIntensity = braking ? 3.8 : 0.7 + nightAmount * 1.1;
    for (const cone of headlightCones) {
      const cm = cone.material as THREE.MeshBasicMaterial;
      cm.opacity = nightAmount * 0.14;
      cone.visible = nightAmount > 0.08;
    }
    for (let i = 0; i < nitroFlames.length; i++) {
      const f = nitroFlames[i];
      f.visible = nitro;
      if (nitro) {
        const flicker = 0.8 + Math.random() * 0.65;
        f.scale.set(0.9 + Math.random() * 0.3, 0.9 + Math.random() * 0.3, flicker * 1.35);
        const fm = f.material as THREE.MeshBasicMaterial;
        fm.color.setHex(Math.random() > 0.3 ? 0x38bdf8 : 0xfb923c);
      }
    }
  };

  const cockpitOffset = new THREE.Vector3(-spec.width * 0.19, baseY + bodyH + cabH * 0.44, 0.18);
  const hoodOffset = new THREE.Vector3(0, baseY + bodyH + 0.24, -halfL * 0.28);

  return {
    root,
    bodyTilt,
    paintMaterials: [paintMat],
    brakeLightMaterial: brakeLightMat,
    headlightMaterial: headlightMat,
    headlightCones,
    wheelPivotsFront: [flPivot, frPivot],
    wheelMeshes,
    steeringWheel,
    nitroFlames,
    neonPlane,
    neonLight,
    contactShadow: shadowPlane,
    spoilerGroup,
    wheelPositions,
    cockpitOffset,
    hoodOffset,
    applyCustomization,
    setLights,
    dispose: () => {
      root.traverse((obj) => {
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
    },
  };
}
