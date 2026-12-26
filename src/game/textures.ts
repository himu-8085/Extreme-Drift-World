import * as THREE from 'three';

export interface TextureBundle {
  roadAsphalt: THREE.CanvasTexture;
  highwayAsphalt: THREE.CanvasTexture;
  runwayAsphalt: THREE.CanvasTexture;
  driftPad: THREE.CanvasTexture;
  buildingFacades: { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture }[];
  grass: THREE.CanvasTexture;
  sand: THREE.CanvasTexture;
  dirt: THREE.CanvasTexture;
  parking: THREE.CanvasTexture;
  smokeSprite: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  skidMark: THREE.CanvasTexture;
  neonGlow: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTex(
  canvas: HTMLCanvasElement,
  aniso: number,
  repeatX = 1,
  repeatY = 1,
  srgb = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(8, aniso);
  tex.needsUpdate = true;
  return tex;
}

function addNoise(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number, base?: [number, number, number]) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    if (base) {
      d[i] = Math.min(255, Math.max(0, base[0] + n));
      d[i + 1] = Math.min(255, Math.max(0, base[1] + n));
      d[i + 2] = Math.min(255, Math.max(0, base[2] + n));
      d[i + 3] = 255;
    } else {
      d[i] = Math.min(255, Math.max(0, d[i] + n));
      d[i + 1] = Math.min(255, Math.max(0, d[i + 1] + n));
      d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + n));
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function createProceduralTextures(renderer: THREE.WebGLRenderer): TextureBundle {
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const created: THREE.CanvasTexture[] = [];

  // 1. City Asphalt Road
  const [rC, rCtx] = makeCanvas(256, 256);
  addNoise(rCtx, 256, 256, 22, [44, 47, 52]);
  // Tire wear lanes
  rCtx.fillStyle = 'rgba(20,22,25,0.22)';
  rCtx.fillRect(46, 0, 32, 256);
  rCtx.fillRect(178, 0, 32, 256);
  // White edge lines
  rCtx.fillStyle = 'rgba(240,244,248,0.88)';
  rCtx.fillRect(10, 0, 6, 256);
  rCtx.fillRect(240, 0, 6, 256);
  // Dashed amber centerline
  rCtx.fillStyle = '#f59e0b';
  for (let y = 0; y < 256; y += 64) {
    rCtx.fillRect(124, y + 6, 8, 34);
  }
  const roadAsphalt = finalizeTex(rC, aniso, 1, 8, true);
  created.push(roadAsphalt);

  // 2. Highway Asphalt (4-lane feel)
  const [hC, hCtx] = makeCanvas(512, 256);
  addNoise(hCtx, 512, 256, 20, [38, 41, 46]);
  hCtx.fillStyle = '#f8fafc';
  hCtx.fillRect(14, 0, 8, 256);
  hCtx.fillRect(490, 0, 8, 256);
  hCtx.fillStyle = '#fbbf24';
  hCtx.fillRect(248, 0, 5, 256);
  hCtx.fillRect(259, 0, 5, 256);
  hCtx.fillStyle = 'rgba(248,250,252,0.82)';
  for (let y = 0; y < 256; y += 64) {
    hCtx.fillRect(130, y + 8, 6, 32);
    hCtx.fillRect(376, y + 8, 6, 32);
  }
  const highwayAsphalt = finalizeTex(hC, aniso, 1, 14, true);
  created.push(highwayAsphalt);

  // 3. Airport Runway
  const [aC, aCtx] = makeCanvas(512, 512);
  addNoise(aCtx, 512, 512, 24, [42, 44, 48]);
  // Tire touchdown rubber marks
  aCtx.fillStyle = 'rgba(15,15,17,0.38)';
  aCtx.fillRect(140, 0, 75, 512);
  aCtx.fillRect(297, 0, 75, 512);
  // Crisp white edge lines & dashed centerline
  aCtx.fillStyle = '#f8fafc';
  aCtx.fillRect(18, 0, 12, 512);
  aCtx.fillRect(482, 0, 12, 512);
  for (let y = 0; y < 512; y += 128) {
    aCtx.fillRect(248, y + 18, 16, 72);
  }
  // Distance chevron stripes
  aCtx.fillStyle = 'rgba(255,255,255,0.65)';
  aCtx.fillRect(72, 40, 42, 14);
  aCtx.fillRect(398, 40, 42, 14);
  const runwayAsphalt = finalizeTex(aC, aniso, 1, 8, true);
  created.push(runwayAsphalt);

  // 4. Drift Arena Pad
  const [dC, dCtx] = makeCanvas(512, 512);
  addNoise(dCtx, 512, 512, 18, [46, 48, 53]);
  // Concentric painted drift rings
  dCtx.strokeStyle = 'rgba(249, 115, 22, 0.72)';
  dCtx.lineWidth = 8;
  dCtx.beginPath();
  dCtx.arc(256, 256, 200, 0, Math.PI * 2);
  dCtx.stroke();
  dCtx.strokeStyle = 'rgba(248, 250, 252, 0.55)';
  dCtx.lineWidth = 6;
  dCtx.beginPath();
  dCtx.arc(256, 256, 120, 0, Math.PI * 2);
  dCtx.stroke();
  // Cross markings
  dCtx.strokeStyle = 'rgba(239, 68, 68, 0.48)';
  dCtx.setLineDash([18, 14]);
  dCtx.beginPath();
  dCtx.moveTo(0, 256);
  dCtx.lineTo(512, 256);
  dCtx.moveTo(256, 0);
  dCtx.lineTo(256, 512);
  dCtx.stroke();
  const driftPad = finalizeTex(dC, aniso, 1, 1, true);
  created.push(driftPad);

  // 5. Building Facades (4 styles with lit night window emissive maps)
  const facadeSpecs = [
    { wall: '#334155', frame: '#1e293b', winOn: '#fde68a', winOff: '#0f172a', cols: 6, rows: 10 },
    { wall: '#475569', frame: '#293548', winOn: '#bae6fd', winOff: '#172554', cols: 8, rows: 12 },
    { wall: '#57534e', frame: '#292524', winOn: '#fed7aa', winOff: '#1c1917', cols: 5, rows: 8 },
    { wall: '#1f2937', frame: '#111827', winOn: '#e0f2fe', winOff: '#0b1120', cols: 10, rows: 14 },
  ];
  const buildingFacades = facadeSpecs.map((spec) => {
    const [bC, bCtx] = makeCanvas(256, 512);
    const [eC, eCtx] = makeCanvas(256, 512);
    bCtx.fillStyle = spec.wall;
    bCtx.fillRect(0, 0, 256, 512);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, 256, 512);

    const cw = 256 / spec.cols;
    const ch = 512 / spec.rows;
    for (let r = 0; r < spec.rows; r++) {
      // Floor slab strip
      bCtx.fillStyle = spec.frame;
      bCtx.fillRect(0, r * ch, 256, 4);
      for (let c = 0; c < spec.cols; c++) {
        const lit = Math.random() < 0.42;
        const wx = c * cw + 5;
        const wy = r * ch + 7;
        const ww = cw - 10;
        const wh = ch - 12;
        bCtx.fillStyle = lit ? spec.winOn : spec.winOff;
        bCtx.fillRect(wx, wy, ww, wh);
        // Subtle window sky sheen
        bCtx.fillStyle = 'rgba(255,255,255,0.1)';
        bCtx.fillRect(wx, wy, ww * 0.45, wh);
        if (lit) {
          eCtx.fillStyle = spec.winOn;
          eCtx.fillRect(wx, wy, ww, wh);
        }
      }
    }
    const map = finalizeTex(bC, aniso, 1, 1, true);
    const emissive = finalizeTex(eC, aniso, 1, 1, true);
    created.push(map, emissive);
    return { map, emissive };
  });

  // 6. Terrain Textures (Grass / Sand / Dirt)
  const [gC, gCtx] = makeCanvas(256, 256);
  addNoise(gCtx, 256, 256, 30, [54, 86, 48]);
  const grass = finalizeTex(gC, aniso, 40, 40, true);
  created.push(grass);

  const [sC, sCtx] = makeCanvas(256, 256);
  addNoise(sCtx, 256, 256, 28, [196, 152, 102]);
  const sand = finalizeTex(sC, aniso, 24, 24, true);
  created.push(sand);

  const [diC, diCtx] = makeCanvas(256, 256);
  addNoise(diCtx, 256, 256, 32, [118, 86, 56]);
  const dirt = finalizeTex(diC, aniso, 20, 20, true);
  created.push(dirt);

  // 7. Parking Plaza concrete with bays
  const [pC, pCtx] = makeCanvas(512, 512);
  addNoise(pCtx, 512, 512, 16, [74, 78, 84]);
  pCtx.strokeStyle = '#f8fafc';
  pCtx.lineWidth = 6;
  for (let i = 0; i <= 4; i++) {
    const x = i * 128;
    pCtx.beginPath();
    pCtx.moveTo(x, 0);
    pCtx.lineTo(x, 190);
    pCtx.stroke();
    pCtx.beginPath();
    pCtx.moveTo(x, 322);
    pCtx.lineTo(x, 512);
    pCtx.stroke();
  }
  const parking = finalizeTex(pC, aniso, 2, 2, true);
  created.push(parking);

  // 8. Soft Tire Smoke Sprite
  const [smC, smCtx] = makeCanvas(128, 128);
  const grad = smCtx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(245, 247, 250, 0.92)');
  grad.addColorStop(0.5, 'rgba(220, 224, 232, 0.48)');
  grad.addColorStop(1, 'rgba(200, 205, 215, 0)');
  smCtx.fillStyle = grad;
  smCtx.fillRect(0, 0, 128, 128);
  const smokeSprite = new THREE.CanvasTexture(smC);
  smokeSprite.colorSpace = THREE.SRGBColorSpace;
  created.push(smokeSprite);

  // 9. Car Contact Shadow
  const [csC, csCtx] = makeCanvas(128, 256);
  const cg = csCtx.createRadialGradient(64, 128, 16, 64, 128, 118);
  cg.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
  cg.addColorStop(0.55, 'rgba(0, 0, 0, 0.45)');
  cg.addColorStop(1, 'rgba(0, 0, 0, 0)');
  csCtx.fillStyle = cg;
  csCtx.fillRect(0, 0, 128, 256);
  const contactShadow = new THREE.CanvasTexture(csC);
  contactShadow.colorSpace = THREE.SRGBColorSpace;
  created.push(contactShadow);

  // 10. Tire Skid Mark
  const [skC, skCtx] = makeCanvas(64, 64);
  const skg = skCtx.createLinearGradient(0, 0, 64, 0);
  skg.addColorStop(0, 'rgba(10,10,12,0)');
  skg.addColorStop(0.2, 'rgba(10,10,12,0.85)');
  skg.addColorStop(0.8, 'rgba(10,10,12,0.85)');
  skg.addColorStop(1, 'rgba(10,10,12,0)');
  skCtx.fillStyle = skg;
  skCtx.fillRect(0, 0, 64, 64);
  const skidMark = new THREE.CanvasTexture(skC);
  skidMark.colorSpace = THREE.SRGBColorSpace;
  created.push(skidMark);

  // 11. Neon Underglow plane
  const [nC, nCtx] = makeCanvas(128, 256);
  const ng = nCtx.createRadialGradient(64, 128, 12, 64, 128, 116);
  ng.addColorStop(0, 'rgba(255,255,255,0.95)');
  ng.addColorStop(0.5, 'rgba(255,255,255,0.52)');
  ng.addColorStop(1, 'rgba(255,255,255,0)');
  nCtx.fillStyle = ng;
  nCtx.fillRect(0, 0, 128, 256);
  const neonGlow = new THREE.CanvasTexture(nC);
  neonGlow.colorSpace = THREE.SRGBColorSpace;
  created.push(neonGlow);

  return {
    roadAsphalt,
    highwayAsphalt,
    runwayAsphalt,
    driftPad,
    buildingFacades,
    grass,
    sand,
    dirt,
    parking,
    smokeSprite,
    contactShadow,
    skidMark,
    neonGlow,
    dispose: () => {
      created.forEach((t) => t.dispose());
    },
  };
}
