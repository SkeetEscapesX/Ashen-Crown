import * as THREE from 'three';
import {
  heightAt, groundHeight, riverX, WATER_Y, WORLD_RADIUS, CLAN_DEFS, STRUCTURES,
  SEASONS, ERA_NAMES, BRAIN_IN, BRAIN_HID, BRAIN_OUT, BRAIN_INPUTS, BRAIN_OUTPUTS,
  ROYAL_BUILDINGS, ROYAL_UNITS, FESTIVAL_LAYOUT,
} from './sim.js';

// ---------------------------------------------------------------------------
// Procedural PBR texture helpers (albedo, normal, roughness)
// ---------------------------------------------------------------------------

function fract(x) { return x - Math.floor(x); }
function hash2(x, y) { return fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453123); }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return (hash2(xi, yi) * (1 - u) + hash2(xi + 1, yi) * u) * (1 - v) + (hash2(xi, yi + 1) * (1 - u) + hash2(xi + 1, yi + 1) * u) * v;
}
function fbm(x, y) { return vnoise(x, y) * 0.55 + vnoise(x * 2.03 + 3, y * 2.03 + 7) * 0.28 + vnoise(x * 4.1 + 11, y * 4.1 + 2) * 0.17; }
function clamp255(v) { return Math.max(0, Math.min(255, Math.round(v))); }

function makePBRGround(size = 256) {
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * 6, v = y / size * 6;
    H[y * size + x] = fbm(u, v) * 1.0 + fbm(u * 3 + 17, v * 3 + 9) * 0.25;
  }
  const cMap = document.createElement('canvas'); cMap.width = cMap.height = size;
  const cN = document.createElement('canvas'); cN.width = cN.height = size;
  const cR = document.createElement('canvas'); cR.width = cR.height = size;
  const gM = cMap.getContext('2d'), gN = cN.getContext('2d'), gR = cR.getContext('2d');
  const iM = gM.createImageData(size, size), iN = gN.createImageData(size, size), iR = gR.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const h = H[y * size + x];
    const m = fbm(x / size * 11 + 2, y / size *11 + 8);
    const ao = Math.max(0.55, Math.min(1.12, 0.92 - (H[y * size + x] - (H[((y + 1) % size) * size + x] || h)) * 1.8));
    // dark, damp earth and old moss — lifted so the field reads clearly under fog and night
    let r = 86 + (h - 0.55) * 105, g = 110 + (h - 0.55) * 96, b = 62 + (h - 0.55) * 58;
    if (m > 0.55) { const k = (m - 0.55) * 2.4; r = r * (1 - k) + 72 * k; g = g * (1 - k) + 62 * k; b = b * (1 - k) + 46 * k; }
    if (m < 0.34) { const k = (0.34 - m) * 2.6; r = r * (1 - k) + 128 * k; g = g * (1 - k) + 138 * k; b = b * (1 - k) + 88 * k; }
    const grain = (hash2(x * 0.31, y * 0.27) - 0.5) * 20;
    iM.data[i] = clamp255(r * ao + grain); iM.data[i + 1] = clamp255(g * ao + grain); iM.data[i + 2] = clamp255(b * ao + grain); iM.data[i + 3] = 255;
    // normal from height derivatives
    const hl = H[y * size + ((x + size - 1) % size)], hr = H[y * size + ((x + 1) % size)];
    const hu = H[((y + size - 1) % size) * size + x], hd = H[((y + 1) % size) * size + x];
    const dx = (hl - hr) * 3.2, dy = (hu - hd) * 3.2, len = Math.hypot(dx, dy, 1) || 1;
    iN.data[i] = clamp255((dx / len * 0.5 + 0.5) * 255);
    iN.data[i + 1] = clamp255((dy / len * 0.5 + 0.5) * 255);
    iN.data[i + 2] = clamp255((1 / len * 0.5 + 0.5) * 255);
    iN.data[i + 3] = 255;
    const rough = clamp255(180 + (1 - m) * 55 - (h - 0.5) * 20);
    iR.data[i] = iR.data[i + 1] = iR.data[i + 2] = rough; iR.data[i + 3] = 255;
  }
  gM.putImageData(iM, 0, 0); gN.putImageData(iN, 0, 0); gR.putImageData(iR, 0, 0);
  const map = new THREE.CanvasTexture(cMap); map.colorSpace = THREE.SRGBColorSpace;
  const normal = new THREE.CanvasTexture(cN);
  const rough = new THREE.CanvasTexture(cR);
  for (const t of [map, normal, rough]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 10); t.anisotropy = 4; }
  return { map, normal, rough };
}

function makeWoodTextures() {
  const s = 128;
  const c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d');
  const cn = document.createElement('canvas'); cn.width = cn.height = s; const gn = cn.getContext('2d');
  const cr = document.createElement('canvas'); cr.width = cr.height = s; const gr = cr.getContext('2d');
  const im = g.createImageData(s, s), inn = gn.createImageData(s, s), ir = gr.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const i = (y * s + x) * 4;
    const grain = Math.sin(x * 0.34 + Math.sin(y * 0.06) * 2.2) * 0.5 + 0.5;
    const plank = (x % 32) < 2 ? 0.55 : 1;
    const n = hash2(x * 0.5, y * 0.5);
    im.data[i] = clamp255((89 + grain * 45 + n * 15) * plank); im.data[i + 1] = clamp255((63 + grain * 33 + n * 11) * plank); im.data[i + 2] = clamp255((43 + grain * 21 + n * 8) * plank); im.data[i + 3] = 255;
    inn.data[i] = clamp255(128 + Math.sin(x * 0.34 + y * 0.04) * 38); inn.data[i + 1] = 128; inn.data[i + 2] = clamp255(235 - grain * 30); inn.data[i + 3] = 255;
    const ro = clamp255(180 + grain * 35);
    ir.data[i] = ir.data[i + 1] = ir.data[i + 2] = ro; ir.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0); gn.putImageData(inn, 0, 0); gr.putImageData(ir, 0, 0);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(1.5, 1.5);
  const normal = new THREE.CanvasTexture(cn); normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
  const rough = new THREE.CanvasTexture(cr); rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
  return { map, normal, rough };
}

function makeGlowTexture() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d');
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,238,180,1)'); gr.addColorStop(0.25, 'rgba(255,170,72,0.8)'); gr.addColorStop(0.55, 'rgba(255,110,35,0.25)'); gr.addColorStop(1, 'rgba(255,90,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function makeWaterTexture() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d');
  const im = g.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const i = (y * s + x) * 4; const n = fbm(x / 15, y / 15); const n2 = fbm(x / 6 + 5, y / 6 + 1);
    im.data[i] = clamp255(50 + n * 70); im.data[i + 1] = clamp255(95 + n * 95); im.data[i + 2] = clamp255(108 + n * 95); im.data[i + 3] = 255;
    im.data[i] = clamp255(im.data[i]); void n2;
  }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.5, 6); return t;
}

// ---------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------

export class AshenRenderer {
  constructor(canvas, sim, callbacks = {}) {
    this.canvas = canvas;
    this.sim = sim;
    this.callbacks = callbacks;
    this.agentViews = new Map();
    this.animalViews = new Map();
    this.structureViews = new Map();
    this.caravanViews = new Map();
    this.warbandViews = new Map();
    this.arrowPool = [];
    this.mootGroup = null;
    this.mootSpeech = null;
    this.festivalViews = new Map();
    this.monolithViews = new Map();
    this.selected = null;
    this.selectionIds = new Set();
    this.boxSelectMode = false;
    this.selectBoxEl = null;
    this.realmOverlay = true;
    this.holdingOverlay = new Map();
    this.overlayInit = false;
    this.followId = null;
    this.clock = 0;
    this.lastTime = performance.now();
    this.zoom = window.innerWidth < 760 ? 0.98 : 1.42;
    this.target = new THREE.Vector3(0, 0, -1.5);
    this.targetGoal = new THREE.Vector3(0, 0, -1.5);
    this.zoomGoal = this.zoom;
    this.pointers = new Map();
    this.gestureMoved = false;
    this.pinchStart = 0;
    this.pinchZoom = this.zoom;
    this.placement = null;
    this.resourceUpdateTimer = 0;

    this.initRenderer();
    this.initScene();
    this.initTextures();
    this.buildTerrain();
    this.buildWater();
    this.buildScenery();
    this.buildInstancedResources();
    this.buildRunestones();
    this.initWeather();
    this.initLights();
    this.initDomPlaceholders();
    this.initRealmOverlay();
    this.bindControls();
    this.sync(0.016, true);
  }

  initRenderer() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, window.innerWidth < 760 ? 1.5 : 1.8));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.setClearColor(0x151c27, 1);
  }

  initScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1a2432);
    this.scene.fog = new THREE.FogExp2(0x1a2432, 0.012);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 180);
    this.setCameraFrustum();
    this.camera.position.set(this.target.x + 34, 43, this.target.z + 34);
    this.camera.lookAt(this.target);
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sunTarget);
  }

  setCameraFrustum() {
    const w = window.innerWidth, h = window.innerHeight;
    this.aspect = w / h;
    const viewH = (h < 640 ? 44 : 46) / this.zoom;
    const viewW = viewH * this.aspect;
    const halfW = viewW / 2, halfH = viewH / 2;
    this.camera.left = -halfW; this.camera.right = halfW; this.camera.top = halfH; this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();
    this.pixelsPerUnit = h / viewH;
  }

  initTextures() {
    this.groundTex = makePBRGround(window.innerWidth < 760 ? 192 : 256);
    this.woodTex = makeWoodTextures();
    this.waterTex = makeWaterTexture();
    this.glowTex = makeGlowTexture();

    const wood = new THREE.MeshStandardMaterial({
      map: this.woodTex.map, normalMap: this.woodTex.normal, roughnessMap: this.woodTex.rough,
      roughness: 1, metalness: 0, normalScale: new THREE.Vector2(0.9, 0.9), color: 0xffffff,
    });
    const stoneNormal = this.groundTex.normal.clone(); stoneNormal.needsUpdate = true; stoneNormal.repeat.set(2, 2);
    const rough2 = this.groundTex.rough.clone(); rough2.needsUpdate = true; rough2.repeat.set(2, 2);
    this.mats = {
      wood,
      woodDark: new THREE.MeshStandardMaterial({ color: 0x5a4433, roughness: 0.92, metalness: 0.02, normalMap: this.woodTex.normal }),
      log: new THREE.MeshStandardMaterial({ map: this.woodTex.map, normalMap: this.woodTex.normal, color: 0x9b8067, roughness: 0.92 }),
      thatch: new THREE.MeshStandardMaterial({ color: 0x8d7748, roughness: 0.98, flatShading: true }),
      stone: new THREE.MeshStandardMaterial({ color: 0x77756d, roughness: 0.94, normalMap: stoneNormal, normalScale: new THREE.Vector2(0.8, 0.8), roughnessMap: rough2 }),
      stoneDark: new THREE.MeshStandardMaterial({ color: 0x51524e, roughness: 0.95, normalMap: stoneNormal }),
      dirt: new THREE.MeshStandardMaterial({ color: 0x4b3829, roughness: 0.99 }),
      grain: new THREE.MeshStandardMaterial({ color: 0xab9450, roughness: 0.9 }),
      soil: new THREE.MeshStandardMaterial({ color: 0x3d2e22, roughness: 1 }),
      iron: new THREE.MeshStandardMaterial({ color: 0x85765f, roughness: 0.55, metalness: 0.55 }),
      metal: new THREE.MeshStandardMaterial({ color: 0x9a9fa4, roughness: 0.32, metalness: 0.86 }),
      rust: new THREE.MeshStandardMaterial({ color: 0x6b4e3a, roughness: 0.8, metalness: 0.3 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xd6ac4c, roughness: 0.3, metalness: 0.8, emissive: 0x352407, emissiveIntensity: 0.35 }),
      clay: new THREE.MeshStandardMaterial({ color: 0x9a7358, roughness: 0.94 }),
      hide: new THREE.MeshStandardMaterial({ color: 0x5e4a3a, roughness: 0.98 }),
      ox: new THREE.MeshStandardMaterial({ color: 0x6f4a31, roughness: 0.95 }),
      oxDark: new THREE.MeshStandardMaterial({ color: 0x493121, roughness: 0.97 }),
      boar: new THREE.MeshStandardMaterial({ color: 0x40352c, roughness: 0.97 }),
      boarDark: new THREE.MeshStandardMaterial({ color: 0x2a221c, roughness: 0.98 }),
      snout: new THREE.MeshStandardMaterial({ color: 0x7a5c4c, roughness: 0.9 }),
      ember: new THREE.MeshBasicMaterial({ color: 0xff8a2e }),
      emberHot: new THREE.MeshBasicMaterial({ color: 0xffd37a }),
      rune: new THREE.MeshStandardMaterial({ color: 0x5ad7c8, emissive: 0x33b9ac, emissiveIntensity: 1.7, roughness: 0.4 }),
      monolith: new THREE.MeshStandardMaterial({ color: 0x07090f, roughness: 0.28, metalness: 0.45, emissive: 0x1c0a2e, emissiveIntensity: 0.5 }),
      runeViolet: new THREE.MeshBasicMaterial({ color: 0xb985ff }),
      banner: new THREE.MeshBasicMaterial({ color: 0x9c3f37, side: THREE.DoubleSide }),
      bone: new THREE.MeshStandardMaterial({ color: 0xd9d2bd, roughness: 0.92 }),
      blood: new THREE.MeshBasicMaterial({ color: 0x5b1514, transparent: true, opacity: 0.55, depthWrite: false }),
      fire: new THREE.MeshBasicMaterial({ color: 0xff8d38, transparent: true, opacity: 0.88, depthWrite: false }),
      fireHot: new THREE.MeshBasicMaterial({ color: 0xffdc8a, transparent: true, opacity: 0.9, depthWrite: false }),
      ice: new THREE.MeshStandardMaterial({ color: 0xa9cad6, roughness: 0.3, metalness: 0.1, transparent: true, opacity: 0.92 }),
      hay: new THREE.MeshStandardMaterial({ color: 0x9f8748, roughness: 0.98 }),
      shield: new THREE.MeshStandardMaterial({ color: 0x6e4f36, roughness: 0.86 }),
      royalCloak: new THREE.MeshStandardMaterial({ color: 0x7a1f2c, roughness: 0.78, metalness: 0.06, emissive: 0x24070b, emissiveIntensity: 0.45 }),
      regentCloak: new THREE.MeshStandardMaterial({ color: 0x1f4f5f, roughness: 0.82, emissive: 0x06191f, emissiveIntensity: 0.35 }),
      heirCloak: new THREE.MeshStandardMaterial({ color: 0x6b5a34, roughness: 0.84, emissive: 0x1a1406, emissiveIntensity: 0.3 }),
      claimantCloak: new THREE.MeshStandardMaterial({ color: 0x5a1e1e, roughness: 0.86, emissive: 0x1e0606, emissiveIntensity: 0.35 }),
      heirCrown: new THREE.MeshStandardMaterial({ color: 0xead9a8, roughness: 0.35, metalness: 0.7, emissive: 0x3a2d0c, emissiveIntensity: 0.35 }),
      regentCrown: new THREE.MeshStandardMaterial({ color: 0xb8dbe2, roughness: 0.32, metalness: 0.75, emissive: 0x12333b, emissiveIntensity: 0.4 }),
      markGold: new THREE.MeshBasicMaterial({ color: 0xffd15c }),
      markBronze: new THREE.MeshBasicMaterial({ color: 0xd9a05a }),
      markPale: new THREE.MeshBasicMaterial({ color: 0xf5e3b0 }),
      markSilver: new THREE.MeshBasicMaterial({ color: 0x9ee0ee }),
      markRed: new THREE.MeshBasicMaterial({ color: 0xff5a48 }),
    };
    this.markerMats = { gold: this.mats.markGold, bronze: this.mats.markBronze, pale: this.mats.markPale, silver: this.mats.markSilver, red: this.mats.markRed };
    this.royalGlowMats = {
      gold: new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffd176, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }),
      silver: new THREE.SpriteMaterial({ map: this.glowTex, color: 0x93d8f0, transparent: true, opacity: 0.52, depthWrite: false, blending: THREE.AdditiveBlending }),
      red: new THREE.SpriteMaterial({ map: this.glowTex, color: 0xff6a56, transparent: true, opacity: 0.62, depthWrite: false, blending: THREE.AdditiveBlending }),
    };
    this.clanMats = {};
    for (const c of CLAN_DEFS) {
      this.clanMats[c.id] = {
        shirt: new THREE.MeshStandardMaterial({ color: new THREE.Color(c.tint), roughness: 0.95 }),
        pants: new THREE.MeshStandardMaterial({ color: new THREE.Color(c.dark), roughness: 0.97 }),
        banner: new THREE.MeshBasicMaterial({ color: new THREE.Color(c.tint), side: THREE.DoubleSide }),
        cloak: new THREE.MeshStandardMaterial({ color: new THREE.Color(c.tint), roughness: 0.84, emissive: new THREE.Color(c.dark), emissiveIntensity: 0.28 }),
      };
    }
    this.clanMats.crown = {
      shirt: new THREE.MeshStandardMaterial({ color: 0xb9964e, roughness: 0.9 }),
      pants: new THREE.MeshStandardMaterial({ color: 0x3c3223, roughness: 0.95 }),
      banner: new THREE.MeshBasicMaterial({ color: 0xd6ac4c, side: THREE.DoubleSide }),
      cloak: new THREE.MeshStandardMaterial({ color: 0xc9a25c, roughness: 0.8, emissive: 0x352407, emissiveIntensity: 0.3 }),
    };
    this.skinMats = [0xd6a47f, 0xc08a63, 0x9e6f4f, 0xe0b896, 0x7f5a41].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }));
    this.leatherMat = new THREE.MeshStandardMaterial({ color: 0x4c3729, roughness: 0.95 });
    this.geos = {
      leg: (() => { const g = new THREE.CylinderGeometry(0.09, 0.115, 0.62, 5); g.translate(0, -0.31, 0); return g; })(),
      arm: (() => { const g = new THREE.CylinderGeometry(0.062, 0.078, 0.5, 5); g.translate(0, -0.25, 0); return g; })(),
      torso: new THREE.BoxGeometry(0.46, 0.62, 0.26),
      head: new THREE.IcosahedronGeometry(0.19, 1),
      hair: new THREE.SphereGeometry(0.198, 7, 4, 0, Math.PI * 2, 0, Math.PI * 0.52),
      boot: new THREE.BoxGeometry(0.14, 0.12, 0.25),
      crown: new THREE.TorusGeometry(0.19, 0.035, 4, 8),
      crownBand: new THREE.CylinderGeometry(0.2, 0.215, 0.11, 6, 1, true),
      armor: new THREE.BoxGeometry(0.48, 0.34, 0.07),
      cloak: new THREE.BoxGeometry(0.52, 0.74, 0.05),
      hood: new THREE.ConeGeometry(0.23, 0.3, 5),
      sick: new THREE.SphereGeometry(0.065, 6, 4),
      shield: (() => { const g = new THREE.CylinderGeometry(0.34, 0.34, 0.06, 8); g.rotateX(Math.PI / 2); return g; })(),
      club: new THREE.BoxGeometry(0.09, 0.1, 0.72),
      axeHandle: new THREE.BoxGeometry(0.055, 0.07, 0.62),
      axeHead: new THREE.BoxGeometry(0.05, 0.32, 0.28),
      spearShaft: new THREE.BoxGeometry(0.045, 0.045, 2.1),
      spearTip: new THREE.ConeGeometry(0.065, 0.28, 4),
      swordGuard: new THREE.BoxGeometry(0.28, 0.055, 0.055),
      swordBlade: new THREE.BoxGeometry(0.07, 0.035, 0.94),
      bowArc: new THREE.TorusGeometry(0.38, 0.028, 4, 10, Math.PI * 1.08),
      bowString: new THREE.CylinderGeometry(0.011, 0.011, 0.72, 4),
      stake: new THREE.CylinderGeometry(0.06, 0.08, 0.9, 5),
      animalLeg: (() => { const g = new THREE.BoxGeometry(0.13, 0.42, 0.13); g.translate(0, -0.21, 0); return g; })(),
      animalBody: new THREE.BoxGeometry(0.62, 0.46, 1.0),
      animalHead: new THREE.BoxGeometry(0.36, 0.32, 0.4),
      horn: new THREE.ConeGeometry(0.045, 0.22, 4),
      marker: new THREE.OctahedronGeometry(0.13, 0),
    };
    this.geos.animalBody = this.geos.animalBody;
  }

  // ---------------------------------------------------------------------------
  // World meshes
  // ---------------------------------------------------------------------------

  buildTerrain() {
    const seg = window.innerWidth < 760 ? 72 : 100;
    const geo = new THREE.PlaneGeometry(104, 104, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, heightAt(x, z) - 0.04);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      map: this.groundTex.map, normalMap: this.groundTex.normal, roughnessMap: this.groundTex.rough,
      roughness: 1, metalness: 0, color: 0xffffff,
    });
    this.groundMat = mat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);
    this.terrain = mesh;
  }

  buildWater() {
    const width = 5.6, len = 104, segs = 96;
    const geo = new THREE.PlaneGeometry(width, len, 1, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      pos.setX(i, pos.getX(i) + riverX(z));
      pos.setY(i, WATER_Y);
    }
    geo.computeVertexNormals();
    this.waterMat = new THREE.MeshPhysicalMaterial({
      map: this.waterTex, color: 0x4f7f88, roughness: 0.16, metalness: 0.08, transparent: true, opacity: 0.86,
      normalMap: null, clearcoat: 0.4, clearcoatRoughness: 0.3,
    });
    const water = new THREE.Mesh(geo, this.waterMat);
    water.receiveShadow = true; water.renderOrder = 1;
    this.scene.add(water);
    this.water = water;
    // frozen crust overlay (toggled in winter)
    this.iceMat = new THREE.MeshStandardMaterial({ color: 0xb3d0dc, roughness: 0.38, metalness: 0.05, transparent: true, opacity: 0.88 });
    const ice = new THREE.Mesh(geo.clone(), this.iceMat);
    ice.position.y = 0.06; ice.visible = false; ice.receiveShadow = false;
    this.scene.add(ice);
    this.ice = ice;
  }

  buildScenery() {
    const rnd = (() => { let s = 9973; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
    // outer ring of framing pines
    const count = window.innerWidth < 760 ? 48 : 76;
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 2.2, 5); trunkGeo.translate(0, 1.1, 0);
    const coneGeo = new THREE.ConeGeometry(1.25, 2.3, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3627, roughness: 0.96 });
    const pineMat = new THREE.MeshStandardMaterial({ color: 0x243b2c, roughness: 0.95, flatShading: true });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count * 2);
    const conesA = new THREE.InstancedMesh(coneGeo, pineMat, count * 2);
    const conesB = new THREE.InstancedMesh(coneGeo, pineMat, count * 2);
    const rockGeo = new THREE.DodecahedronGeometry(0.75, 0);
    const rocks = new THREE.InstancedMesh(rockGeo, this.mats.stoneDark, 44);
    const dummy = new THREE.Object3D();
    let ti = 0;
    for (let i = 0; i < count * 2; i++) {
      let a, rad, x, z, tries = 0;
      do {
        a = rnd() * Math.PI * 2;
        rad = 43 + rnd() * 15;
        x = Math.cos(a) * rad; z = Math.sin(a) * rad; tries++;
      } while (tries < 20 && (isWaterAt(x, z) || Math.hypot(x, z) < 43));
      const s = 1.0 + rnd() * 0.9;
      if (ti < trunks.count) {
        dummy.position.set(x, groundHeight(x, z), z); dummy.rotation.set(0, rnd() * 6.28, 0); dummy.scale.set(1, s, 1); dummy.updateMatrix(); trunks.setMatrixAt(ti, dummy.matrix);
      }
      dummy.position.set(x, groundHeight(x, z) + 2.6 * s, z); dummy.rotation.set(0, rnd() * 6.28, 0); dummy.scale.set(s, s, s); dummy.updateMatrix();
      conesA.setMatrixAt(ti, dummy.matrix);
      dummy.position.set(x, groundHeight(x, z) + 4.1 * s, z); dummy.scale.set(s * 0.76, s * 0.85, s * 0.76); dummy.updateMatrix();
      conesB.setMatrixAt(ti, dummy.matrix);
      ti++;
    }
    trunks.count = ti; conesA.count = ti; conesB.count = ti;
    trunks.castShadow = true; conesA.castShadow = true; conesB.castShadow = true;
    trunks.frustumCulled = false; conesA.frustumCulled = false; conesB.frustumCulled = false;
    this.scene.add(trunks, conesA, conesB);
    for (let i = 0; i < 44; i++) {
      let a, rad, x, z, tries = 0;
      do {
        a = rnd() * 6.28; rad = 6 + rnd() * 38; x = Math.cos(a) * rad; z = Math.sin(a) * rad; tries++;
      } while (tries < 30 && (isWaterAt(x, z) || Math.hypot(x, z) > 46 || Math.abs(x - riverX(z)) < 3.4));
      const s = 0.45 + rnd() * 1.25;
      dummy.position.set(x, groundHeight(x, z) + 0.15, z); dummy.rotation.set(rnd(), rnd() * 6.28, rnd()); dummy.scale.set(s, s * (0.6 + rnd() * 0.5), s); dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
    }
    rocks.castShadow = true; rocks.receiveShadow = true; rocks.frustumCulled = false;
    this.scene.add(rocks);
    void rockGeo;
  }

  buildInstancedResources() {
    const sim = this.sim;
    this.resIndex = {};
    for (const n of sim.resources) (this.resIndex[n.kind] || (this.resIndex[n.kind] = [])).push(n);
    const dummy = new THREE.Object3D();
    this.resInstances = {};
    const configs = {
      tree: (list) => {
        const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 2.0, 5); trunkGeo.translate(0, 1.0, 0);
        const folA = new THREE.ConeGeometry(1.15, 2.3, 6);
        const folB = new THREE.ConeGeometry(0.85, 1.9, 6);
        const trunk = new THREE.InstancedMesh(trunkGeo, this.mats.woodDark, list.length);
        const a = new THREE.InstancedMesh(folA, new THREE.MeshStandardMaterial({ color: 0x314f39, roughness: 0.94, flatShading: true }), list.length);
        const b = new THREE.InstancedMesh(folB, new THREE.MeshStandardMaterial({ color: 0x3d6042, roughness: 0.94, flatShading: true }), list.length);
        for (const m of [trunk, a, b]) { m.castShadow = true; m.frustumCulled = false; this.scene.add(m); }
        this.resInstances.tree = { trunk, a, b };
      },
      berry: (list) => {
        const bush = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.62, 1), new THREE.MeshStandardMaterial({ color: 0x3f6038, roughness: 0.92 }), list.length);
        const berry = new THREE.InstancedMesh(new THREE.SphereGeometry(0.085, 5, 4), new THREE.MeshStandardMaterial({ color: 0xa52e3d, roughness: 0.6 }), list.length * 3);
        bush.castShadow = true; bush.frustumCulled = false; berry.frustumCulled = false;
        this.scene.add(bush, berry);
        this.resInstances.berry = { bush, berry };
      },
      stone: (list) => {
        const m = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.62, 0), this.mats.stone, list.length);
        m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; this.scene.add(m);
        this.resInstances.stone = m;
      },
      iron: (list) => {
        const m = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.62, 0), new THREE.MeshStandardMaterial({ color: 0x4c4339, roughness: 0.62, metalness: 0.35, emissive: 0x32160a, emissiveIntensity: 0.25 }), list.length);
        m.castShadow = true; m.frustumCulled = false; this.scene.add(m);
        this.resInstances.iron = m;
      },
      clay: (list) => {
        const m = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.55, 0), this.mats.clay, list.length);
        m.receiveShadow = true; m.frustumCulled = false; this.scene.add(m);
        this.resInstances.clay = m;
      },
      grain: (list) => {
        const m = new THREE.InstancedMesh(new THREE.ConeGeometry(0.55, 0.72, 5), this.mats.grain, list.length);
        m.receiveShadow = true; m.frustumCulled = false; this.scene.add(m);
        this.resInstances.grain = m;
      },
    };
    for (const kind of Object.keys(this.resIndex)) if (configs[kind]) configs[kind](this.resIndex[kind]);
    this.updateResourceInstances();
    void dummy;
  }

  updateResourceInstances() {
    const dummy = new THREE.Object3D();
    for (const kind of Object.keys(this.resIndex)) {
      const list = this.resIndex[kind];
      if (kind === 'tree' && this.resInstances.tree) {
        const { trunk, a, b } = this.resInstances.tree;
        list.forEach((n, i) => {
          const s = n.scale || 1;
          const alive = n.alive;
          const frac = alive ? Math.max(0.35, Math.min(1, n.amount / n.max)) : 0.28;
          const hgt = s * (0.55 + frac * 0.55);
          dummy.position.set(n.x, groundHeight(n.x, n.z), n.z); dummy.rotation.set(0, n.phase + (alive ? 0 : 1.3), 0); dummy.scale.set(s * (alive ? 1 : 0.7), hgt, s * (alive ? 1 : 0.7)); dummy.updateMatrix(); trunk.setMatrixAt(i, dummy.matrix);
          if (alive) {
            dummy.position.set(n.x, n.y + 2.1 * s + 1.15 * hgt * 0.6, n.z); dummy.rotation.set(0, n.phase, 0); dummy.scale.set(s * (0.6 + frac * 0.45), s * (0.7 + frac * 0.4), s * (0.6 + frac * 0.45)); dummy.updateMatrix(); a.setMatrixAt(i, dummy.matrix);
            dummy.position.set(n.x, n.y + 2.1 * s + 2.55 * hgt * 0.6, n.z); dummy.rotation.set(0, n.phase + 0.6, 0); dummy.scale.set(s * (0.45 + frac * 0.35), s * (0.6 + frac * 0.3), s * (0.45 + frac * 0.35)); dummy.updateMatrix(); b.setMatrixAt(i, dummy.matrix);
          } else {
            dummy.scale.set(0, 0, 0); dummy.position.set(n.x, n.y - 20, n.z); dummy.updateMatrix(); a.setMatrixAt(i, dummy.matrix); b.setMatrixAt(i, dummy.matrix);
          }
        });
        trunk.instanceMatrix.needsUpdate = true; a.instanceMatrix.needsUpdate = true; b.instanceMatrix.needsUpdate = true;
      } else if (kind === 'berry' && this.resInstances.berry) {
        const { bush, berry } = this.resInstances.berry;
        list.forEach((n, i) => {
          const alive = n.alive; const frac = alive ? clamp01(n.amount / n.max) : 0;
          dummy.position.set(n.x, n.y + 0.3 * (0.6 + frac * 0.5), n.z); dummy.rotation.set(0, n.phase, 0); dummy.scale.set((0.7 + frac * 0.45), (alive ? 0.75 + frac * 0.35 : 0.2), (0.7 + frac * 0.45)); dummy.updateMatrix(); bush.setMatrixAt(i, dummy.matrix);
          for (let k = 0; k < 3; k++) {
            const idx = i * 3 + k;
            if (alive && k < Math.ceil(frac * 3)) {
              const a = n.phase + k * 2.09;
              dummy.position.set(n.x + Math.cos(a) * 0.42, n.y + 0.48 + (k % 2) * 0.22, n.z + Math.sin(a) * 0.42);
              dummy.scale.setScalar(1); dummy.rotation.set(0, 0, 0);
            } else { dummy.position.set(n.x, n.y - 30, n.z); dummy.scale.setScalar(0); }
            dummy.updateMatrix(); berry.setMatrixAt(idx, dummy.matrix);
          }
        });
        bush.instanceMatrix.needsUpdate = true; berry.instanceMatrix.needsUpdate = true;
      } else if (['stone', 'iron', 'clay', 'grain'].includes(kind) && this.resInstances[kind]) {
        const mesh = this.resInstances[kind];
        list.forEach((n, i) => {
          if (!n.alive) { dummy.position.set(n.x, n.y - 40, n.z); dummy.scale.setScalar(0.001); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); return; }
          const frac = Math.min(1, n.amount / n.max);
          dummy.position.set(n.x, n.y + (kind === 'grain' ? 0.34 * (0.5 + frac * 0.5) : 0.26 * (0.55 + frac * 0.45)), n.z);
          dummy.rotation.set(0, n.phase, 0);
          dummy.scale.setScalar(kind === 'grain' ? 0.75 + frac * 0.55 : (n.scale || 1) * (0.62 + frac * 0.5));
          if (kind === 'clay') dummy.scale.y *= 0.55;
          if (kind === 'grain') dummy.scale.y *= 0.55 + frac * 0.7;
          dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  buildRunestones() {
    for (const r of this.sim.runestones) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, 0.35, 7), this.mats.stoneDark); base.position.y = 0.16; base.receiveShadow = true; g.add(base);
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 3.3, 5), this.mats.stone); st.position.y = 1.85; st.rotation.y = r.phase; st.rotation.z = 0.035; st.castShadow = true; st.receiveShadow = true; g.add(st);
      const top = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.5, 5), this.mats.stone); top.position.y = 3.7; top.rotation.y = r.phase; g.add(top);
      const rune = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.72, 0.02), this.mats.rune); rune.position.set(0.14, 2.0, 0.5); rune.rotation.z = -0.18; g.add(rune);
      const rune2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.035, 0.02), this.mats.rune); rune2.position.set(0.05, 2.2, 0.515); rune2.rotation.z = 0.45; g.add(rune2);
      g.position.set(r.x, groundHeight(r.x, r.z), r.z);
      this.scene.add(g);
      r.view = g;
    }
  }

  initDomPlaceholders() {
    // shared marker & placement ghost
    const ringGeo = new THREE.RingGeometry(0.62, 0.8, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.marker = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xf5ce72, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    this.marker.visible = false; this.marker.renderOrder = 8; this.scene.add(this.marker);
    const ghost = new THREE.Group();
    const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.82, 6.2, 4), new THREE.MeshBasicMaterial({ color: 0x5d4a86, transparent: true, opacity: 0.45, depthWrite: false }));
    ob.position.y = 3.1; ghost.add(ob);
    ghost.visible = false; this.scene.add(ghost);
    this.ghost = ghost;
    // build placement footprint ghost
    const bg = new THREE.Group();
    const bgRingGeo = new THREE.RingGeometry(0.84, 1.0, 32); bgRingGeo.rotateX(-Math.PI / 2);
    const bgRingMat = new THREE.MeshBasicMaterial({ color: 0x8fc46f, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
    const bgRing = new THREE.Mesh(bgRingGeo, bgRingMat); bgRing.position.y = 0.1; bgRing.renderOrder = 5; bg.add(bgRing);
    const bgFillGeo = new THREE.CircleGeometry(0.84, 32); bgFillGeo.rotateX(-Math.PI / 2);
    const bgFillMat = new THREE.MeshBasicMaterial({ color: 0x8fc46f, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false });
    const bgFill = new THREE.Mesh(bgFillGeo, bgFillMat); bgFill.position.y = 0.09; bgFill.renderOrder = 4; bg.add(bgFill);
    bg.visible = false; this.scene.add(bg);
    this.buildGhost = bg; this.buildGhostRingMat = bgRingMat; this.buildGhostFillMat = bgFillMat; this.buildGhostDef = null;
    // map progress markers for active royal construction/training
    this.royalProgress = [];
    for (let i = 0; i < 2; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 252; canvas.height = 76;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
      const sprite = new THREE.Sprite(mat);
      sprite.center.set(0.5, 0); sprite.renderOrder = 9; sprite.visible = false;
      this.scene.add(sprite);
      this.royalProgress.push({ sprite, canvas, tex, sig: '' });
    }
    // fire particle sprites / selection aura pools
    this.flameMeshes = [];
    // multi-unit selection rings and floating health bars
    this.selectionRings = [];
    const selRingGeo = new THREE.RingGeometry(0.46, 0.58, 22);
    selRingGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 36; i++) {
      const ring = new THREE.Mesh(selRingGeo, new THREE.MeshBasicMaterial({ color: 0xf5ce72, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false }));
      ring.visible = false; ring.renderOrder = 7; this.scene.add(ring);
      this.selectionRings.push(ring);
    }
    this.healthBars = [];
    for (let i = 0; i < 36; i++) {
      const g = new THREE.Group();
      const bg = new THREE.Mesh(new THREE.PlaneGeometry(1.14, 0.16), new THREE.MeshBasicMaterial({ color: 0x090c11, transparent: true, opacity: 0.88, depthTest: false, depthWrite: false }));
      const fill = new THREE.Mesh(new THREE.PlaneGeometry(1.04, 0.1), new THREE.MeshBasicMaterial({ color: 0x8fc46f, depthTest: false, depthWrite: false }));
      fill.position.z = 0.003;
      bg.renderOrder = 9; fill.renderOrder = 10;
      g.add(bg, fill); g.visible = false;
      this.scene.add(g);
      this.healthBars.push({ group: g, fill, bg });
    }
    // drag-selection rectangle overlay
    const box = document.createElement('div');
    box.className = 'select-box';
    box.hidden = true;
    document.body.appendChild(box);
    this.selectBoxEl = box;
  }

  initWeather() {
    const mkPoints = (count, color, size, opacity) => {
      const pos = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) { pos[i * 3] = (Math.random() - 0.5) * 44; pos[i * 3 + 1] = Math.random() * 24; pos[i * 3 + 2] = (Math.random() - 0.5) * 44; }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const mat = new THREE.PointsMaterial({ color, size, transparent: true, opacity, depthWrite: false, sizeAttenuation: true });
      const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.visible = false; this.scene.add(pts);
      return { pts, pos, count, speeds: new Float32Array(count).map(() => 0.7 + Math.random() * 0.6) };
    };
    this.rain = mkPoints(window.innerWidth < 760 ? 420 : 720, 0x9fb6c9, 0.11, 0.5);
    this.snow = mkPoints(window.innerWidth < 760 ? 320 : 560, 0xf1f6ff, 0.16, 0.85);
  }

  initLights() {
    this.hemi = new THREE.HemisphereLight(0xa8c1d6, 0x241d14, 0.55);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d2, 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(window.innerWidth < 760 ? 1024 : 1536, window.innerWidth < 760 ? 1024 : 1536);
    this.sun.shadow.camera.near = 2; this.sun.shadow.camera.far = 140;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    this.moon = new THREE.DirectionalLight(0x7893c9, 0.24);
    this.moon.position.set(-30, 38, -26);
    this.scene.add(this.moon);
    this.fireLights = [];
    for (let i = 0; i < 5; i++) {
      const l = new THREE.PointLight(0xff8c3f, 0, 10, 2);
      this.scene.add(l);
      this.fireLights.push(l);
    }
    this.fireSources = [];
  }

  // ---------------------------------------------------------------------------
  // Resource / structure / agent / animal views
  // ---------------------------------------------------------------------------

  addBoxTo(group, w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0, cast = true) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.userData.ownedGeometry = true;
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = cast; m.receiveShadow = true;
    group.add(m);
    return m;
  }

  addCylTo(group, rt, rb, h, mat, x, y, z, seg = 6, rx = 0, ry = 0, rz = 0, cast = true) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
    m.userData.ownedGeometry = true;
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = cast; m.receiveShadow = true;
    group.add(m);
    return m;
  }

  addFireVisual(group, x, y, z, scale = 1) {
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.28 * scale, 0.9 * scale, 5), this.mats.fire);
    flame.position.set(x, y + 0.45 * scale, z); group.add(flame);
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.15 * scale, 0.55 * scale, 5), this.mats.fireHot);
    core.position.set(x, y + 0.38 * scale, z); group.add(core);
    const spriteMat = new THREE.SpriteMaterial({ map: this.glowTex, color: 0xff9844, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending });
    const glow = new THREE.Sprite(spriteMat);
    glow.scale.set(4.6 * scale, 4.6 * scale, 1); glow.position.set(x, y + 0.5, z); group.add(glow);
    this.fireSources.push({ flame, core, glow, x, z, y, scale, phase: Math.random() * 6 });
  }

  rebuildStructure(st) {
    const old = this.structureViews.get(st.id);
    if (old) {
      old.group.traverse(o => { if (o.isMesh && o.userData.ownedGeometry && o.geometry) o.geometry.dispose(); });
      this.scene.remove(old.group);
    }
    // remove fire visuals belonging to this structure id
    this.fireSources = this.fireSources.filter(f => f.structId !== st.id);
    const g = new THREE.Group();
    g.position.set(st.x, groundHeight(st.x, st.z), st.z);
    const clanMat = this.clanMats[st.clan] || this.clanMats.red;
    g.userData.fireStart = this.fireSources.length;
    g.userData.structId = st.id;
    const built = st.built;
    const p = st.progress || 0;
    const livestock = [];
    let ploughTeam = null;
    const addFireHere = (x, y, z, scale = 1) => {
      const before = this.fireSources.length;
      this.addFireVisual(g, x, y, z, scale);
      for (let i = before; i < this.fireSources.length; i++) { this.fireSources[i].structId = st.id; this.fireSources[i].worldX = st.x + x; this.fireSources[i].worldZ = st.z + z; this.fireSources[i].worldY = groundHeight(st.x, st.z) + y; }
    };
    if (!built) {
      // stakes & rope + delivered material piles, growing with progress
      for (const [sx, sz] of [[-1.1, -0.9], [1.1, -0.9], [1.1, 0.9], [-1.1, 0.9]]) {
        this.addCylTo(g, 0.045, 0.07, 1.1, this.mats.woodDark, sx, 0.55, sz, 5);
        const stick = this.addCylTo(g, 0.025, 0.035, 0.9, this.mats.wood, sx * 0.5, 0.35, sz + 0.35, 4, 1.0, sx > 0 ? 0.4 : -0.4, 0);
        stick.castShadow = false;
      }
      this.addBoxTo(g, 2.3, 0.04, 0.04, this.mats.wood, 0, 1.05, -0.9, 0, 0, 0, false);
      this.addBoxTo(g, 2.3, 0.04, 0.04, this.mats.wood, 0, 1.05, 0.9, 0, 0, 0, false);
      const logs = Math.round((st.have.wood || 0) * 0.8 + p * 2);
      for (let i = 0; i < Math.min(6, logs); i++) this.addCylTo(g, 0.12, 0.13, 0.9, this.mats.log, -0.45 + (i % 3) * 0.34, 0.14 + Math.floor(i / 3) * 0.25, 0.15 + (i % 2) * 0.1, 6, 0, 0.3 + i * 0.2, Math.PI / 2);
      const stones = Math.round((st.have.stone || 0) * 0.8);
      for (let i = 0; i < Math.min(6, stones); i++) this.addRockSmall(g, 0.55 + (i % 3) * 0.25, 0.14 + Math.floor(i / 3) * 0.2, -0.25 + (i % 2) * 0.2, 0.22);
      // faint blueprint pole
      this.addCylTo(g, 0.03, 0.03, 2.0, this.mats.wood, 0, 1.7, 0, 4, 0, 0, 0, false);
    } else {
      switch (st.type) {
        case 'campfire': {
          for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; this.addRockSmall(g, Math.cos(a) * 0.72, 0.15, Math.sin(a) * 0.72, 0.27); }
          for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.3; this.addCylTo(g, 0.09, 0.1, 1.05, this.mats.log, Math.cos(a) * 0.22, 0.25, Math.sin(a) * 0.22, 5, Math.PI / 2.6, a, 0); }
          addFireHere(0, 0.2, 0, 1.25);
          // sitting log bench
          this.addCylTo(g, 0.17, 0.19, 1.6, this.mats.log, 0, 0.2, 1.55, 6, 0, 0.2, Math.PI / 2);
          break;
        }
        case 'workshop': {
          const w = 3.5, d = 2.9, h = 2.25;
          for (const [px, pz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]) this.addBoxTo(g, 0.18, h + 0.4, 0.18, this.mats.log, px, (h + 0.4) / 2, pz);
          for (const px of [-w / 2, w / 2]) this.addBoxTo(g, 0.14, 0.14, d, this.mats.log, px, h, 0, 0, 0, 0);
          this.addBoxTo(g, w + 0.5, 0.18, d + 0.6, this.mats.thatch, 0, h + 0.34, 0, 0.13, 0, 0);
          // awning hides
          this.addBoxTo(g, w - 0.4, 0.06, d * 0.58, this.mats.hide, 0, h + 0.55, 0.72, 0.22, 0, 0, false);
          // workbench & anvil & tools
          this.addBoxTo(g, 1.5, 0.16, 0.7, this.mats.wood, 0.0, 0.92, 0.45);
          this.addBoxTo(g, 0.14, 0.82, 0.14, this.mats.woodDark, -0.62, 0.46, 0.45);
          this.addBoxTo(g, 0.14, 0.82, 0.14, this.mats.woodDark, 0.62, 0.46, 0.45);
          this.addBoxTo(g, 0.5, 0.34, 0.28, this.mats.iron, 1.25, 0.67, 0.55);
          this.addBoxTo(g, 0.3, 0.14, 0.22, this.mats.metal, 1.25, 0.9, 0.55);
          this.addBoxTo(g, 0.12, 1.2, 0.12, this.mats.woodDark, w / 2 - 0.05, 0.6, d / 2 - 0.05);
          this.addBoxTo(g, 0.5, 0.7, 0.05, clanMat.banner, w / 2 + 0.4, 2.1, d / 2 + 0.1, 0, 0.2, 0, false);
          break;
        }
        case 'farm': {
          this.addBoxTo(g, 3.3, 0.12, 2.7, this.mats.soil, 0, 0.04, 0, 0, 0, 0, false);
          if (st.plough) {
            for (let r = 0; r < 5; r++) this.addBoxTo(g, 3.0, 0.05, 0.12, this.mats.dirt, 0, 0.105, -1.02 + r * 0.51, 0, 0, 0, false);
          }
          for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) {
            const hh = 0.2 + (st.built ? 0.38 : p * 0.25) + (r % 2) * 0.06 + (st.plough ? 0.08 : 0);
            this.addBoxTo(g, 0.07, hh, 0.07, this.mats.grain, -1.15 + c * 0.46, hh / 2 + 0.08, -0.92 + r * 0.58, 0, c * 0.7, 0.1, false);
            this.addBoxTo(g, 0.05, hh * 0.55, 0.05, this.mats.grain, -1.04 + c * 0.46, hh * 0.35 + 0.08, -0.88 + r * 0.58, 0.25, c, 0, false);
          }
          // scarecrow
          this.addBoxTo(g, 0.07, 1.6, 0.07, this.mats.woodDark, 1.25, 0.85, -0.9);
          this.addBoxTo(g, 0.85, 0.07, 0.07, this.mats.wood, 1.25, 1.35, -0.9);
          this.addBoxTo(g, 0.34, 0.38, 0.1, this.mats.thatch, 1.25, 1.32, -0.86);
          if (st.plough) {
            const team = new THREE.Group();
            const teamLegs = [];
            for (const sx of [-0.42, 0.42]) {
              const ox = this.buildHerdAnimal('ox', 0.54);
              ox.group.position.set(sx, 0.06, 0.34);
              team.add(ox.group);
              teamLegs.push(...ox.legs);
            }
            const addT = (w, h, d, mat, x, y, z, rx = 0) => {
              const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
              m.position.set(x, y, z); m.rotation.x = rx;
              m.castShadow = true; m.receiveShadow = true; m.userData.ownedGeometry = true;
              team.add(m); return m;
            };
            addT(1.12, 0.08, 0.09, this.mats.woodDark, 0, 0.72, 0.62);
            addT(0.09, 0.09, 1.0, this.mats.wood, 0, 0.44, -0.28, 0.16);
            addT(0.32, 0.26, 0.48, this.mats.woodDark, 0, 0.28, -0.82, -0.22);
            addT(0.42, 0.11, 0.24, this.mats.iron, 0, 0.14, -1.04, -0.08);
            addT(0.05, 0.56, 0.05, this.mats.woodDark, -0.2, 0.6, -0.52, 0.25);
            addT(0.05, 0.56, 0.05, this.mats.woodDark, 0.2, 0.6, -0.52, 0.25);
            team.position.set(-0.15, 0.08, 0.32);
            g.add(team);
            ploughTeam = { group: team, legs: teamLegs, baseX: -0.15, baseZ: 0.32, phase: st.id * 1.7 };
          }
          break;
        }
        case 'corral': {
          this.addBoxTo(g, 4.7, 0.06, 4.1, this.mats.dirt, 0, 0.03, 0, 0, 0, 0, false);
          const addPost = (x, z) => this.addCylTo(g, 0.07, 0.09, 1.2, this.mats.woodDark, x, 0.6, z, 5);
          const addRail = (x1, z1, x2, z2, y) => {
            const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
            if (len < 0.02) return;
            this.addBoxTo(g, 0.09, 0.11, len, this.mats.wood, (x1 + x2) / 2, y, (z1 + z2) / 2, 0, Math.atan2(dx, dz), 0);
          };
          for (const x of [-2.35, -1.18, 0, 1.18, 2.35]) addPost(x, -2.05);
          addRail(-2.35, -2.05, 2.35, -2.05, 0.45);
          addRail(-2.35, -2.05, 2.35, -2.05, 0.9);
          for (const x of [-2.35, -1.18, -0.62, 0.62, 1.18, 2.35]) addPost(x, 2.05);
          addRail(-2.35, 2.05, -0.62, 2.05, 0.45); addRail(-2.35, 2.05, -0.62, 2.05, 0.9);
          addRail(0.62, 2.05, 2.35, 2.05, 0.45); addRail(0.62, 2.05, 2.35, 2.05, 0.9);
          for (const x of [-2.35, 2.35]) {
            for (const z of [-1.0, 0, 1.0]) addPost(x, z);
            addRail(x, -2.05, x, 2.05, 0.45);
            addRail(x, -2.05, x, 2.05, 0.9);
          }
          // half-open hurdle gate
          this.addBoxTo(g, 0.08, 0.78, 1.0, this.mats.wood, 0.86, 0.56, 1.66, 0, 0.55, 0);
          // stone trough, hay and water
          this.addBoxTo(g, 1.35, 0.24, 0.42, this.mats.woodDark, -1.4, 0.2, 1.42);
          this.addBoxTo(g, 1.2, 0.1, 0.28, this.mats.hay, -1.4, 0.34, 1.42, 0, 0, 0, false);
          this.addBoxTo(g, 1.25, 0.07, 0.8, this.mats.hay, 1.3, 0.07, -1.3, 0, 0, 0, false);
          // lean-to shelter
          for (const [px, pz] of [[-1.95, -1.8], [-0.7, -1.8], [-1.95, -0.95], [-0.7, -0.95]]) {
            const ph = pz < -1.4 ? 1.65 : 1.25;
            this.addCylTo(g, 0.055, 0.07, ph, this.mats.woodDark, px, ph / 2, pz, 5);
          }
          this.addBoxTo(g, 1.75, 0.08, 1.25, this.mats.thatch, -1.32, 1.5, -1.38, 0.2, 0, 0, false);
          // domesticated boars and oxen
          const oxN = Math.max(0, Math.min(4, st.oxen || 0));
          const boarN = Math.max(0, Math.min(6, st.boars || 0));
          const totalSlots = oxN + boarN;
          for (let i = 0; i < totalSlots; i++) {
            const kind = i < oxN ? 'ox' : 'boar';
            const ang = (i / Math.max(1, totalSlots)) * Math.PI * 2 + st.id * 0.73 + (kind === 'ox' ? 0.2 : 1.1);
            const cx = Math.cos(ang) * (kind === 'ox' ? 0.85 : 1.1);
            const cz = Math.sin(ang) * (kind === 'ox' ? 0.8 : 1.0) + 0.12;
            const builtAnimal = this.buildHerdAnimal(kind, kind === 'ox' ? 0.72 : 0.82);
            builtAnimal.group.position.set(cx, 0.06, cz);
            builtAnimal.group.rotation.y = ang + Math.PI / 2;
            g.add(builtAnimal.group);
            livestock.push({ group: builtAnimal.group, legs: builtAnimal.legs, cx, cz, radius: 0.17, phase: st.id * 0.9 + i * 1.9, speed: kind === 'ox' ? 0.5 : 0.85 });
          }
          break;
        }
        case 'kiln': {
          this.addCylTo(g, 1.15, 1.35, 1.25, this.mats.clay, 0, 0.62, 0, 8);
          const dome = new THREE.Mesh(new THREE.SphereGeometry(1.15, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55), this.mats.clay);
          dome.position.y = 1.22; dome.castShadow = true; g.add(dome);
          this.addCylTo(g, 0.3, 0.42, 1.25, this.mats.stoneDark, 0.35, 2.25, -0.1, 6);
          this.addBoxTo(g, 0.55, 0.62, 0.08, this.mats.ember, 0, 0.6, 1.22, 0.1, 0, 0, false);
          this.addBoxTo(g, 0.34, 0.4, 0.08, this.mats.emberHot, 0, 0.58, 1.27, 0.1, 0, 0, false);
          addFireHere(0, 0.4, 1.55, 0.7);
          // clay pots drying
          for (let i = 0; i < 3; i++) this.addCylTo(g, 0.16, 0.22, 0.34, this.mats.clay, -1.15 - i * 0.1, 0.2, 0.65 + i * 0.36, 6);
          break;
        }
        case 'forge': {
          this.addBoxTo(g, 2.7, 0.22, 2.2, this.mats.stoneDark, 0, 0.11, 0);
          this.addBoxTo(g, 1.2, 1.35, 1.15, this.mats.stone, -0.55, 0.86, -0.35);
          this.addBoxTo(g, 0.62, 0.52, 0.08, this.mats.ember, -0.55, 0.85, 0.24, 0.06, 0, 0, false);
          this.addBoxTo(g, 0.34, 0.32, 0.08, this.mats.emberHot, -0.55, 0.83, 0.29, 0.06, 0, 0, false);
          this.addCylTo(g, 0.24, 0.32, 1.6, this.mats.stoneDark, -0.55, 2.28, -0.55, 6);
          // anvil
          this.addBoxTo(g, 0.46, 0.5, 0.42, this.mats.stoneDark, 0.9, 0.45, 0.4);
          this.addBoxTo(g, 0.62, 0.16, 0.28, this.mats.iron, 0.9, 0.78, 0.4);
          this.addBoxTo(g, 0.3, 0.12, 0.22, this.mats.iron, 1.2, 0.8, 0.4);
          // canopy
          for (const [px, pz] of [[-1.3, 0.95], [1.3, 0.95], [1.3, -0.95]]) this.addBoxTo(g, 0.13, 2.2, 0.13, this.mats.woodDark, px, 1.35, pz);
          this.addBoxTo(g, 3.0, 0.14, 2.3, this.mats.thatch, 0, 2.5, 0, 0.08, 0, 0);
          addFireHere(-0.55, 0.6, 0.75, 0.85);
          break;
        }
        case 'wall': {
          for (let i = 0; i < 8; i++) {
            const x = -2.6 + i * 0.74;
            this.addCylTo(g, 0.13, 0.17, 2.25 + (i % 3) * 0.16, this.mats.log, x, 1.15, 0, 6);
            const tip = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.54, 5), this.mats.woodDark);
            tip.position.set(x, 2.42 + (i % 3) * 0.08, 0); tip.castShadow = true; g.add(tip);
          }
          this.addBoxTo(g, 5.8, 0.16, 0.16, this.mats.log, 0, 1.35, 0.18);
          this.addBoxTo(g, 5.8, 0.16, 0.16, this.mats.log, 0, 0.65, 0.18);
          for (let i = 0; i < 4; i++) this.addRockSmall(g, -2.4 + i * 1.6, 0.16, -0.4, 0.34);
          this.addBoxTo(g, 0.95, 1.45, 0.05, clanMat.banner, 0, 2.02, 0.2, 0, 0, 0, false);
          break;
        }
        case 'shrine': {
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2 + 0.3;
            this.addCylTo(g, 0.26, 0.36, 1.5 + (i % 2) * 0.5, this.mats.stone, Math.cos(a) * 1.9, 0.8, Math.sin(a) * 1.9, 5, 0.02, i, 0.03);
          }
          this.addBoxTo(g, 0.95, 0.55, 0.95, this.mats.stoneDark, 0, 0.28, 0);
          this.addBoxTo(g, 0.5, 0.16, 0.5, this.mats.stone, 0, 0.62, 0);
          this.addCylTo(g, 0.1, 0.13, 2.2, this.mats.woodDark, 0, 1.6, 0, 5);
          this.addBoxTo(g, 0.02, 1.05, 0.62, clanMat.banner, 0.12, 2.12, 0, 0, 0.14, 0.12, false);
          addFireHere(0.08, 0.45, 0.58, 0.52);
          // offerings
          this.addBoxTo(g, 0.26, 0.16, 0.26, this.mats.grain, -0.62, 0.14, 0.55, 0, 0.3, 0, false);
          break;
        }
        case 'market': {
          // timber stall frame
          for (const [px, pz] of [[-1.45, -0.75], [1.45, -0.75], [-1.45, 0.85], [1.45, 0.85]]) this.addBoxTo(g, 0.12, 2.05, 0.12, this.mats.woodDark, px, 1.02, pz);
          this.addBoxTo(g, 3.1, 0.1, 0.1, this.mats.log, 0, 2.1, -0.75);
          this.addBoxTo(g, 3.1, 0.1, 0.1, this.mats.log, 0, 2.1, 0.85);
          // striped awning in the clan's colours and hemp
          for (let i = 0; i < 5; i++) {
            const x = -1.46 + i * 0.73;
            const cloth = i % 2 === 0 ? clanMat.banner : this.mats.hay;
            this.addBoxTo(g, 0.73, 0.07, 2.3, cloth, x, 2.17, 0.04, 0.09, 0, 0, false);
          }
          // counter and trestles
          this.addBoxTo(g, 2.55, 0.14, 0.78, this.mats.wood, 0, 0.86, 0.35);
          this.addBoxTo(g, 0.14, 0.78, 0.14, this.mats.woodDark, -1.05, 0.44, 0.35);
          this.addBoxTo(g, 0.14, 0.78, 0.14, this.mats.woodDark, 1.05, 0.44, 0.35);
          // grain sacks along the counter
          for (let i = 0; i < 3; i++) this.addCylTo(g, 0.19, 0.23, 0.35, this.mats.grain, -0.78 + i * 0.5, 1.1, 0.28, 6);
          // iron ingots and rolled hides
          this.addBoxTo(g, 0.48, 0.11, 0.28, this.mats.iron, 0.72, 1.0, 0.34);
          this.addBoxTo(g, 0.44, 0.09, 0.26, this.mats.metal, 0.62, 0.91, 0.3);
          this.addCylTo(g, 0.13, 0.13, 0.62, this.mats.hide, -0.45, 0.99, 0.52, 7, 0, 0, Math.PI / 2);
          // crates and a barrel
          this.addBoxTo(g, 0.55, 0.5, 0.55, this.mats.wood, 1.45, 0.25, 0.9);
          this.addBoxTo(g, 0.45, 0.42, 0.45, this.mats.woodDark, 1.86, 0.21, 0.35);
          this.addCylTo(g, 0.22, 0.25, 0.5, this.mats.woodDark, -1.75, 0.25, 0.95, 7);
          // banner pole
          this.addCylTo(g, 0.05, 0.07, 2.55, this.mats.woodDark, -1.9, 1.27, 0.95, 5);
          this.addBoxTo(g, 0.04, 0.85, 0.52, clanMat.banner, -1.9, 2.2, 0.67, 0, 0, 0, false);
          // market-day lanterns (shown only while a market day is live)
          for (const [lx, ly, lz] of [[-1.45, 1.92, 0.85], [1.45, 1.92, 0.85]]) {
            const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 5), this.mats.emberHot);
            lantern.position.set(lx, ly, lz); lantern.visible = false; lantern.userData.marketLantern = true; g.add(lantern);
            const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffb85c, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
            glow.scale.set(1.7, 1.7, 1); glow.position.set(lx, ly, lz); glow.visible = false; glow.userData.marketLantern = true; g.add(glow);
          }
          break;
        }
        case 'keep': {
          // stone tower keep
          this.addBoxTo(g, 3.3, 0.55, 3.3, this.mats.stoneDark, 0, 0.28, 0);
          this.addCylTo(g, 1.55, 1.95, 4.8, this.mats.stone, 0, 2.75, 0, 8);
          this.addCylTo(g, 2.05, 2.05, 0.35, this.mats.stoneDark, 0, 5.25, 0, 8);
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            this.addBoxTo(g, 0.48, 0.62, 0.38, this.mats.stone, Math.cos(a) * 1.82, 5.55, Math.sin(a) * 1.82, 0, -a, 0);
          }
          this.addBoxTo(g, 0.7, 1.6, 0.16, this.mats.woodDark, 0, 1.05, 1.74);
          this.addBoxTo(g, 0.34, 0.6, 0.1, this.mats.ember, 0, 3.6, 1.6, -0.05, 0, 0, false);
          this.addBoxTo(g, 0.34, 0.6, 0.1, this.mats.ember, 0.9, 3.6, 1.36, -0.05, 0.5, 0, false);
          this.addCylTo(g, 0.045, 0.055, 2.0, this.mats.woodDark, 0, 7.2, 0, 5);
          this.addBoxTo(g, 0.05, 1.0, 1.25, clanMat.banner, 0.14, 7.6, 0.5, 0, 0, 0.1, false);
          addFireHere(0, 0.8, 1.95, 0.72);
          break;
        }
        default: break;
      }
    }
    g.traverse(o => { if (o.isMesh) { if (o.material && o.material.transparent) o.renderOrder = 2; } });
    if (st.royal) g.scale.setScalar(1 + Math.max(0, (st.level || 1) - 1) * 0.07);
    this.scene.add(g);
    const lanterns = [];
    g.traverse(o => { if (o.userData.marketLantern) lanterns.push(o); });
    this.structureViews.set(st.id, { group: g, version: st.version, built: st.built, type: st.type, x: st.x, z: st.z, lanterns, livestock, ploughTeam });
  }

  addRockSmall(g, x, y, z, r) {
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), this.mats.stoneDark);
    m.userData.ownedGeometry = true;
    m.position.set(x, y, z); m.rotation.set(x * 2, z * 3, y); m.castShadow = true; m.receiveShadow = true; g.add(m);
    return m;
  }

  syncStructures() {
    const sim = this.sim;
    const seen = new Set();
    for (const st of sim.structures) {
      seen.add(st.id);
      const view = this.structureViews.get(st.id);
      if (!view || view.version !== st.version || view.built !== st.built) this.rebuildStructure(st);
      if (st.built) {
        const v = this.structureViews.get(st.id);
        if (v && v.group) v.group.position.y = groundHeight(st.x, st.z);
        if (st.type === 'market' && v && v.lanterns && v.lanterns.length) {
          const live = sim.marketDay.active;
          for (const l of v.lanterns) l.visible = live;
        }
        if (v && v.livestock && v.livestock.length) {
          for (const L of v.livestock) {
            const ang = this.clock * L.speed + L.phase;
            const x = L.cx + Math.cos(ang) * L.radius;
            const z = L.cz + Math.sin(ang * 0.83 + L.phase) * L.radius;
            L.group.position.set(x, 0.06 + Math.abs(Math.sin(this.clock * 1.8 + L.phase)) * 0.012, z);
            L.group.rotation.y = Math.atan2(-Math.sin(ang), Math.cos(ang * 0.83 + L.phase) * 0.83);
            L.legs.forEach((lg, i) => { lg.rotation.x = Math.sin(this.clock * 2.2 + L.phase + i * Math.PI) * 0.2; });
          }
        }
        if (v && v.ploughTeam) {
          const P = v.ploughTeam;
          const ph = this.clock * 0.32 + P.phase;
          P.group.position.set(P.baseX, 0.08, P.baseZ + Math.sin(ph) * 0.28);
          P.group.rotation.y = Math.cos(ph) >= 0 ? 0 : Math.PI;
          P.legs.forEach((lg, i) => { lg.rotation.x = Math.sin(this.clock * 2.1 + i * Math.PI) * 0.18; });
        }
      }
    }
    for (const [id, view] of this.structureViews) {
      if (!seen.has(id)) { this.scene.remove(view.group); this.structureViews.delete(id); this.fireSources = this.fireSources.filter(f => f.structId !== id); }
    }
    // monoliths
    const mseen = new Set();
    for (const m of sim.monoliths) {
      mseen.add(m.id);
      if (!this.monolithViews.has(m.id)) {
        const g = new THREE.Group();
        const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.82, 6.6, 4), this.mats.monolith);
        ob.position.y = 3.3; ob.castShadow = true; ob.receiveShadow = true; g.add(ob);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.7, 4), this.mats.monolith); cap.position.y = 6.95; cap.castShadow = true; g.add(cap);
        for (let i = 0; i < 3; i++) {
          const rune = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.8, 0.02), this.mats.runeViolet);
          rune.position.set(0.32 - i * 0.11, 2.2 + i * 1.1, 0.58 - i * 0.09); rune.rotation.z = 0.25 - i * 0.3; g.add(rune);
        }
        const glowMat = new THREE.SpriteMaterial({ map: this.glowTex, color: 0x9b6dff, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
        const glow = new THREE.Sprite(glowMat); glow.scale.set(6, 7, 1); glow.position.y = 3.6; g.add(glow);
        g.position.set(m.x, groundHeight(m.x, m.z), m.z);
        this.scene.add(g);
        this.monolithViews.set(m.id, g);
      }
    }
    for (const [id, g] of this.monolithViews) if (!mseen.has(id)) { this.scene.remove(g); this.monolithViews.delete(id); }
  }

  // ---------------------------------------------------------------------------
  // Pack-mule caravans
  // ---------------------------------------------------------------------------

  makeCaravanGroup(c) {
    const g = new THREE.Group();
    const cloth = this.clanMats[c.from]?.banner || this.mats.banner;
    const muleMat = this.mats.hide;
    const muleBody = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.46, 0.95), muleMat); muleBody.position.set(0, 0.88, 0.5); g.add(muleBody);
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.44, 0.26), muleMat); neck.position.set(0, 1.14, 0.98); neck.rotation.x = 0.42; g.add(neck);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.44), muleMat); head.position.set(0, 1.3, 1.2); g.add(head);
    for (const ex of [-0.09, 0.09]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.2, 4), muleMat); ear.position.set(ex, 1.5, 1.1); ear.rotation.x = -0.2; g.add(ear);
    }
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.36, 0.05), muleMat); tail.position.set(0, 0.8, 0.02); tail.rotation.x = 0.4; g.add(tail);
    const blanket = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.06, 0.5), cloth); blanket.position.set(0, 1.13, 0.5); g.add(blanket);
    const legGeo = new THREE.BoxGeometry(0.11, 0.5, 0.11); legGeo.translate(0, -0.25, 0);
    const muleLegs = [];
    for (const [lx, lz] of [[-0.18, 0.24], [0.18, 0.24], [-0.18, 0.84], [0.18, 0.84]]) {
      const leg = new THREE.Mesh(legGeo, muleMat); leg.position.set(lx, 0.66, lz); g.add(leg); muleLegs.push(leg);
    }
    // cart
    const bed = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.12, 1.15), this.mats.wood); bed.position.set(0, 0.62, -0.92); g.add(bed);
    for (const sx of [-0.44, 0.44]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.3, 1.15), this.mats.woodDark); wall.position.set(sx, 0.8, -0.92); g.add(wall);
    }
    for (const sz of [-1.47, -0.36]) {
      const end = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.28, 0.07), this.mats.woodDark); end.position.set(0, 0.79, sz); g.add(end);
    }
    const wheelGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.08, 10); wheelGeo.rotateZ(Math.PI / 2);
    const wheels = [];
    for (const wx of [-0.55, 0.55]) {
      const wheel = new THREE.Mesh(wheelGeo, this.mats.woodDark); wheel.position.set(wx, 0.3, -0.92); g.add(wheel); wheels.push(wheel);
    }
    for (const sx of [-0.26, 0.26]) {
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.95), this.mats.woodDark); shaft.position.set(sx, 0.7, -0.08); shaft.rotation.x = 0.14; g.add(shaft);
    }
    // cargo
    const goods = c.goods || {};
    if ((goods.food || 0) > 0.4) {
      for (const [sx, sz, sy] of [[-0.22, -1.08, 0.8], [0.18, -1.08, 0.8], [-0.02, -0.98, 0.99]]) {
        const sack = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.3, 6), this.mats.grain); sack.position.set(sx, sy, sz); g.add(sack);
      }
    }
    if ((goods.iron || 0) > 0.3) {
      for (const [sx, sy, sz] of [[0.02, 0.72, -0.66], [-0.12, 0.8, -0.62]]) {
        const ingot = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.09, 0.22), this.mats.iron); ingot.position.set(sx, sy, sz); g.add(ingot);
      }
    }
    if ((goods.hide || 0) > 0.3) {
      const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.56, 7), this.mats.hide);
      roll.rotation.z = Math.PI / 2; roll.position.set(0.02, 0.76, -1.26); g.add(roll);
    }
    // pennant at the tail of the cart
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.15, 0.05), this.mats.woodDark); pole.position.set(0.38, 1.28, -1.42); g.add(pole);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.42, 0.32), cloth); flag.position.set(0.38, 1.62, -1.58); g.add(flag);
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.userData = { muleLegs, wheels };
    return g;
  }

  syncCaravans() {
    const sim = this.sim;
    const seen = new Set();
    for (const c of sim.caravans) {
      seen.add(c.id);
      let view = this.caravanViews.get(c.id);
      if (!view) {
        const group = this.makeCaravanGroup(c);
        this.scene.add(group);
        view = { group };
        this.caravanViews.set(c.id, view);
      }
      const g = view.group;
      g.position.set(c.x, groundHeight(c.x, c.z), c.z);
      g.rotation.y = c.facing || 0;
      const phase = c.walkPhase || 0;
      g.userData.muleLegs.forEach((leg, i) => { leg.rotation.x = Math.sin(phase + (i < 2 ? 0 : Math.PI)) * 0.52; });
      g.userData.wheels.forEach(w => { w.rotation.x = -phase * 0.95; });
      g.position.y += Math.abs(Math.sin(phase * 0.5)) * 0.025;
    }
    for (const [id, view] of this.caravanViews) {
      if (!seen.has(id)) { this.scene.remove(view.group); this.caravanViews.delete(id); }
    }
  }
  // ---------------------------------------------------------------------------
  // Warbands, banners, siege camps, battering rams & arrows
  // ---------------------------------------------------------------------------

  makeWarbandBanner(clanId) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.065, 3.5, 6), this.mats.woodDark);
    pole.position.y = 1.75; pole.castShadow = true; g.add(pole);
    const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), this.mats.gold);
    finial.position.y = 3.56; g.add(finial);
    const bannerMat = this.clanMats[clanId]?.banner || this.mats.banner;
    const flagGeo = new THREE.PlaneGeometry(1.35, 0.82); flagGeo.translate(0.675, 0, 0);
    const flag = new THREE.Mesh(flagGeo, bannerMat); flag.position.set(0.04, 2.85, 0); flag.castShadow = true; g.add(flag);
    const tailGeo = new THREE.PlaneGeometry(0.6, 0.3); tailGeo.translate(0.3, 0, 0);
    const tail = new THREE.Mesh(tailGeo, bannerMat); tail.position.set(1.32, 2.72, 0); g.add(tail);
    return { group: g, flag, tail };
  }

  makeWarbandCamp() {
    const g = new THREE.Group();
    for (const [x, z, mat, s] of [[-1.3, 0.4, this.mats.hide, 0.95], [1.2, -0.3, this.mats.thatch, 0.85]]) {
      const tent = new THREE.Mesh(new THREE.ConeGeometry(1.0, 1.5, 6), mat);
      tent.position.set(x, 0.75, z); tent.scale.setScalar(s); tent.castShadow = true; g.add(tent);
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.58, 0.04), this.mats.woodDark);
      door.position.set(x, 0.33, z + 0.94 * s); g.add(door);
    }
    const glowMat = new THREE.SpriteMaterial({ map: this.glowTex, color: 0xff9a4a, transparent: true, opacity: 0.52, depthWrite: false, blending: THREE.AdditiveBlending });
    const glow = new THREE.Sprite(glowMat); glow.scale.set(2.6, 2.6, 1); glow.position.set(0, 0.52, 0); g.add(glow);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.25, 6), this.mats.stoneDark);
    pot.position.set(0, 0.35, 0.4); g.add(pot);
    return g;
  }

  makeWarbandRam() {
    const g = new THREE.Group();
    const addBox = (w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; g.add(m); return m;
    };
    for (const x of [-0.62, 0.62]) {
      addBox(0.16, 0.16, 2.9, this.mats.woodDark, x, 0.78, 0);
      addBox(0.14, 1.35, 0.14, this.mats.woodDark, x, 1.0, 1.25);
      addBox(0.14, 1.35, 0.14, this.mats.woodDark, x, 1.0, -1.25);
    }
    for (const sx of [-1, 1]) addBox(0.98, 0.08, 3.1, this.mats.hide, sx * 0.48, 1.98, 0, 0, 0, sx * -0.62);
    const wheels = [];
    const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.14, 9); wheelGeo.rotateZ(Math.PI / 2);
    for (const [x, z] of [[-0.76, 0.9], [0.76, 0.9], [-0.76, -0.9], [0.76, -0.9]]) {
      const w = new THREE.Mesh(wheelGeo, this.mats.woodDark); w.position.set(x, 0.36, z); w.castShadow = true; g.add(w); wheels.push(w);
    }
    const logGroup = new THREE.Group(); logGroup.position.set(0, 0.95, 0.25);
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.22, 2.9, 8), this.mats.log);
    log.rotation.x = Math.PI / 2; log.castShadow = true; logGroup.add(log);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.24, 0.42, 8), this.mats.iron);
    head.rotation.x = Math.PI / 2; head.position.z = 1.55; head.castShadow = true; logGroup.add(head);
    const headTip = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.35, 8), this.mats.metal);
    headTip.rotation.x = Math.PI / 2; headTip.position.z = 1.95; logGroup.add(headTip);
    for (const z of [-0.4, 0.5]) {
      const rope = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.8, 0.035), this.mats.hay); rope.position.set(0, 1.5, z); g.add(rope);
    }
    g.add(logGroup);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.4, 5), this.mats.woodDark); pole.position.set(0, 2.2, -1.2); g.add(pole);
    return { group: g, log: logGroup, wheels };
  }

  syncWarbands(dt) {
    const sim = this.sim;
    const seen = new Set();
    for (const wb of sim.warbands || []) {
      if (wb.state === 'disbanded') continue;
      seen.add(wb.id);
      let view = this.warbandViews.get(wb.id);
      if (!view) {
        const banner = this.makeWarbandBanner(wb.clan);
        this.scene.add(banner.group);
        const camp = this.makeWarbandCamp(); camp.visible = false; this.scene.add(camp);
        view = { banner, camp, ramGroup: null, ramLog: null, ramWheels: null, ramLogBaseZ: 0.25 };
        this.warbandViews.set(wb.id, view);
      }
      const gy = groundHeight(wb.x, wb.z);
      view.banner.group.position.set(wb.x, gy, wb.z);
      view.banner.group.rotation.y = wb.facing || 0;
      view.banner.flag.rotation.y = Math.sin(this.clock * 2.2 + wb.id) * 0.18;
      view.banner.tail.rotation.y = Math.sin(this.clock * 2.6 + wb.id + 1) * 0.25;
      const showCamp = wb.state === 'siege';
      view.camp.visible = showCamp;
      if (showCamp) {
        const cp = wb.siegeCamp || { x: wb.x, z: wb.z };
        const bx = cp.x - Math.sin(wb.facing || 0) * 3.2, bz = cp.z - Math.cos(wb.facing || 0) * 3.2;
        view.camp.position.set(bx, groundHeight(bx, bz), bz);
        view.camp.rotation.y = wb.facing || 0;
      }
      const ramData = wb.ram;
      if (ramData) {
        if (!view.ramGroup) {
          const rm = this.makeWarbandRam();
          this.scene.add(rm.group);
          view.ramGroup = rm.group; view.ramLog = rm.log; view.ramWheels = rm.wheels; view.ramLogBaseZ = rm.log.position.z;
        }
        const rg = view.ramGroup;
        rg.visible = true;
        rg.position.set(ramData.x, groundHeight(ramData.x, ramData.z), ramData.z);
        rg.rotation.y = ramData.facing || 0;
        const prog = Math.max(0.2, Math.min(1, ramData.progress || 0));
        rg.scale.set(0.82 + 0.18 * prog, 0.55 + 0.45 * prog, 0.82 + 0.18 * prog);
        if (view.ramLog) {
          const attacking = ramData.built && ramData.attacking;
          view.ramLog.position.z = view.ramLogBaseZ + (attacking ? Math.sin(this.clock * 7.5 + wb.id) * 0.3 : 0);
        }
        if (view.ramWheels) view.ramWheels.forEach((w, i) => { w.rotation.x += dt * (ramData.built ? 0.4 : 0.1) * (i % 2 ? -1 : 1); });
      } else if (view.ramGroup) {
        view.ramGroup.visible = false;
      }
    }
    for (const [id, view] of this.warbandViews) {
      if (seen.has(id)) continue;
      this.scene.remove(view.banner.group, view.camp);
      if (view.ramGroup) this.scene.remove(view.ramGroup);
      this.warbandViews.delete(id);
    }
  }

  syncArrows() {
    const arrows = this.sim.arrows || [];
    if (!this.arrowPool.length) {
      const geo = new THREE.BoxGeometry(0.035, 0.035, 0.95);
      const mat = new THREE.MeshBasicMaterial({ color: 0xe0d2ae });
      for (let i = 0; i < 40; i++) {
        const m = new THREE.Mesh(geo, mat); m.visible = false; this.scene.add(m); this.arrowPool.push(m);
      }
    }
    for (let i = 0; i < this.arrowPool.length; i++) {
      const m = this.arrowPool[i], a = arrows[i];
      if (!a) { m.visible = false; continue; }
      const k = Math.min(1, a.t / a.ttl);
      const x = a.x0 + (a.x1 - a.x0) * k;
      const y = a.y0 + (a.y1 - a.y0) * k + Math.sin(k * Math.PI) * 0.45;
      const z = a.z0 + (a.z1 - a.z0) * k;
      m.visible = true; m.position.set(x, y, z); m.lookAt(a.x1, a.y1, a.z1);
    }
  }

  // ---------------------------------------------------------------------------
  // Agent visuals
  // ---------------------------------------------------------------------------

  makeAgentGroup(a) {
    const clanMat = this.clanMats[a.clan] || this.clanMats.red;
    const g = new THREE.Group();
    const skin = this.skinMats[a.id % this.skinMats.length];
    const torso = new THREE.Mesh(this.geos.torso, clanMat.shirt); torso.position.y = 1.05; torso.castShadow = true; g.add(torso);
    const head = new THREE.Group(); head.position.y = 1.56;
    const skull = new THREE.Mesh(this.geos.head, skin); skull.castShadow = true; head.add(skull);
    const hair = new THREE.Mesh(this.geos.hair, new THREE.MeshStandardMaterial({ color: 0x2a211a, roughness: 0.95 })); hair.position.y = 0.065; hair.scale.set(1.02, 0.8, 1.02); head.add(hair);
    g.add(head);
    const legL = new THREE.Group(); legL.position.set(-0.13, 0.7, 0);
    const legMeshL = new THREE.Mesh(this.geos.leg, clanMat.pants); legMeshL.castShadow = true; legL.add(legMeshL); g.add(legL);
    const legR = new THREE.Group(); legR.position.set(0.13, 0.7, 0);
    const legMeshR = new THREE.Mesh(this.geos.leg, clanMat.pants); legMeshR.castShadow = true; legR.add(legMeshR); g.add(legR);
    const armL = new THREE.Group(); armL.position.set(-0.31, 1.3, 0);
    const armMeshL = new THREE.Mesh(this.geos.arm, clanMat.shirt); armMeshL.castShadow = true; armL.add(armMeshL); g.add(armL);
    const armR = new THREE.Group(); armR.position.set(0.31, 1.3, 0);
    const armMeshR = new THREE.Mesh(this.geos.arm, clanMat.shirt); armMeshR.castShadow = true; armR.add(armMeshR); g.add(armR);
    // hands
    const handGeo = new THREE.SphereGeometry(0.075, 5, 4);
    const handL = new THREE.Mesh(handGeo, skin); handL.position.y = -0.5; armL.add(handL);
    const handR = new THREE.Mesh(handGeo, skin); handR.position.y = -0.5; armR.add(handR);
    // gear
    const armor = new THREE.Mesh(this.geos.armor, this.mats.metal); armor.position.set(0, 0.06, 0.165); armor.visible = false; torso.add(armor); armor.castShadow = false;
    const cloak = new THREE.Mesh(this.geos.cloak, this.leatherMat); cloak.position.set(0, 1.0, -0.19); cloak.rotation.x = 0.09; cloak.visible = false; g.add(cloak);
    const shield = new THREE.Mesh(this.geos.shield, this.mats.shield); shield.position.set(-0.07, -0.38, 0.18); shield.rotation.z = 0.1; shield.visible = false; armL.add(shield);
    const crown = new THREE.Mesh(this.geos.crownBand, this.mats.gold); crown.rotation.x = Math.PI / 2; crown.position.y = 0.17; crown.scale.setScalar(1.05); crown.visible = false; head.add(crown);
    const crown2 = new THREE.Mesh(this.geos.crown, this.mats.gold); crown2.rotation.x = Math.PI / 2; crown2.position.y = 0.2; crown2.visible = false; head.add(crown2);
    const hood = new THREE.Mesh(this.geos.hood, new THREE.MeshStandardMaterial({ color: 0x18151d, roughness: 0.95 })); hood.position.y = 0.24; hood.visible = false; head.add(hood);
    const sick = new THREE.Mesh(this.geos.sick, new THREE.MeshBasicMaterial({ color: 0x7ad36a })); sick.position.y = 2.18; sick.visible = false; g.add(sick);
    // floating dignity marker above the head: crowns, circlets and crisis flames
    const marker = new THREE.Mesh(this.geos.marker, this.mats.markGold); marker.position.y = 2.34; marker.visible = false; g.add(marker);
    const markGlow = new THREE.Sprite(this.royalGlowMats.gold); markGlow.position.y = 2.34; markGlow.scale.set(0.95, 0.95, 1); markGlow.visible = false; g.add(markGlow);
    // weapons
    const weapons = {};
    const club = new THREE.Mesh(this.geos.club, this.mats.wood); club.position.set(0, -0.5, 0.36); club.rotation.x = -0.5; weapons.club = club;
    const axe = new THREE.Group(); const ah = new THREE.Mesh(this.geos.axeHandle, this.mats.wood); const ahd = new THREE.Mesh(this.geos.axeHead, this.mats.stoneDark); ahd.position.set(0.12, -0.12, 0.46); axe.add(ah, ahd); axe.position.set(0, -0.5, 0.3); axe.rotation.x = -0.55; weapons.axe = axe;
    const spear = new THREE.Group(); const ss = new THREE.Mesh(this.geos.spearShaft, this.mats.wood); ss.position.z = 0.7; const stp = new THREE.Mesh(this.geos.spearTip, this.mats.stoneDark); stp.rotation.x = Math.PI / 2; stp.position.z = 1.9; spear.add(ss, stp); spear.position.set(0, -0.5, 0); weapons.spear = spear;
    const sword = new THREE.Group(); const sb = new THREE.Mesh(this.geos.swordBlade, this.mats.metal); sb.position.z = 0.64; const sg = new THREE.Mesh(this.geos.swordGuard, this.mats.rust); sg.position.z = 0.18; const sh = new THREE.Mesh(this.geos.club, this.mats.woodDark); sh.scale.set(0.55, 0.55, 0.3); sh.position.z = 0.02; sword.add(sb, sg, sh); sword.position.set(0, -0.5, 0.05); weapons.sword = sword;
    const bow = new THREE.Group();
    const arc = new THREE.Mesh(this.geos.bowArc, this.mats.wood); arc.rotation.z = -Math.PI * 0.54; arc.rotation.y = Math.PI / 2; arc.position.set(0.02, -0.56, 0.34); bow.add(arc);
    const string = new THREE.Mesh(this.geos.bowString, this.mats.bone); string.position.set(0.02, -0.56, 0.14); bow.add(string);
    bow.position.set(0, 0, 0); weapons.bow = bow;
    for (const k of Object.keys(weapons)) { weapons[k].visible = false; armR.add(weapons[k]); if (weapons[k].isMesh) weapons[k].castShadow = true; else weapons[k].traverse(m => { if (m.isMesh) m.castShadow = true; }); }
    g.add(legL, legR, armL, armR);
    g.userData = { parts: { legL, legR, armL, armR, torso, head, cloaks: cloak, armor, shield, crown, crown2, hood, sick, marker, markGlow, weapons, hairl: legMeshL, hairr: legMeshR, armMeshL, armMeshR }, clan: a.clan, skin, hair };
    g.traverse(o => { if (o.isMesh) { o.frustumCulled = true; } });
    return g;
  }

  buildMootCircle() {
    const g = new THREE.Group();
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.35;
      if (i === 0) continue;
      const h = 0.8 + (i % 3) * 0.22;
      const stone = new THREE.Mesh(new THREE.CylinderGeometry(0.26 + (i % 2) * 0.06, 0.36, h, 5), this.mats.stone);
      stone.position.set(Math.cos(a) * 2.35, h / 2, Math.sin(a) * 2.35);
      stone.rotation.y = a; stone.rotation.z = Math.sin(i * 1.9) * 0.05;
      stone.castShadow = true; stone.receiveShadow = true; g.add(stone);
      const rune = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.3, 0.02), this.mats.rune);
      rune.position.set(Math.cos(a) * 2.06, h * 0.68, Math.sin(a) * 2.06);
      rune.rotation.y = Math.PI / 2 - a; g.add(rune);
    }
    const dais = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.9, 0.2, 7), this.mats.stoneDark);
    dais.position.y = 0.1; dais.receiveShadow = true; g.add(dais);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.9, 0.34), this.mats.stone);
    slab.position.set(0, 0.62, 0); slab.rotation.y = 0.35; slab.castShadow = true; g.add(slab);
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.03), this.mats.gold);
    mark.position.set(0.08, 0.78, 0.19); mark.rotation.y = 0.35; g.add(mark);
    for (const sgn of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 2.4, 5), this.mats.woodDark);
      pole.position.set(sgn * 1.05, 1.2, 2.5); pole.castShadow = true; g.add(pole);
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.55, 0.42), this.mats.gold);
      flag.position.set(sgn * 1.05, 2.08, 2.7); g.add(flag);
    }
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xe6c478, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.position.set(0, 0.9, 0); glow.scale.set(4.2, 4.2, 1); g.add(glow);
    g.userData.mootGlow = glow;
    return g;
  }

  makeMootSpeechSprite() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 64, 64);
    ctx.fillStyle = 'rgba(18,14,9,0.86)';
    ctx.strokeStyle = 'rgba(236,208,141,0.95)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(8, 9, 48, 34, 10); else ctx.rect(8, 9, 48, 34);
    ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(23, 43); ctx.lineTo(19, 56); ctx.lineTo(34, 43); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f4dca2';
    for (const x of [21, 32, 43]) { ctx.beginPath(); ctx.arc(x, 26, 4, 0, Math.PI * 2); ctx.fill(); }
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
    const sp = new THREE.Sprite(mat); sp.scale.set(0.8, 0.8, 1); sp.visible = false; sp.renderOrder = 15;
    this.scene.add(sp);
    this.mootSpeech = sp;
  }

  syncMoot() {
    const sim = this.sim;
    const m = sim.moot;
    const active = !!(m && m.active);
    if (!active) {
      if (this.mootGroup) this.mootGroup.visible = false;
      if (this.mootSpeech) this.mootSpeech.visible = false;
      return;
    }
    if (!this.mootGroup) { this.mootGroup = this.buildMootCircle(); this.scene.add(this.mootGroup); }
    this.mootGroup.visible = true;
    this.mootGroup.position.set(m.x, groundHeight(m.x, m.z) + 0.02, m.z);
    const glow = this.mootGroup.userData.mootGlow;
    if (glow) {
      const pulse = 1 + Math.sin(this.clock * 2.2) * 0.08;
      glow.scale.set(4.2 * pulse, 4.2 * pulse, 1);
      glow.material.opacity = 0.28 + Math.sin(this.clock * 2.6) * 0.07;
    }
    const spk = m.speakerId ? sim.agent(m.speakerId) : null;
    const speaking = !!(spk && !spk.dead && spk.mootId === m.id && !(spk.moving && spk.walkSpeed > 0.05));
    if (speaking && !this.mootSpeech) this.makeMootSpeechSprite();
    if (this.mootSpeech) {
      this.mootSpeech.visible = speaking;
      if (speaking) this.mootSpeech.position.set(spk.x, groundHeight(spk.x, spk.z) + 2.56 + Math.sin(this.clock * 5 + spk.id) * 0.04, spk.z);
    }
  }

  buildFestivalProps(clanId) {
    const g = new THREE.Group();
    const cloth = this.clanMats[clanId]?.banner || this.mats.banner;
    const addBox = (w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0, cast = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = cast; m.receiveShadow = true;
      g.add(m); return m;
    };
    const addCyl = (rt, rb, h, mat, x, y, z, seg = 6, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
      m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; m.receiveShadow = true;
      g.add(m); return m;
    };
    const flames = [];
    const L = FESTIVAL_LAYOUT;
    for (let i = 0; i < L.drumAngles.length; i++) {
      const ang = L.drumAngles[i];
      const x = Math.cos(ang) * L.drumPropRadius, z = Math.sin(ang) * L.drumPropRadius;
      addCyl(0.34, 0.3, 0.6, this.mats.woodDark, x, 0.48, z, 8);
      addCyl(0.37, 0.37, 0.06, this.mats.hide, x, 0.8, z, 8);
      addCyl(0.11, 0.13, 0.08, this.mats.bone, x, 0.84, z, 6);
      addCyl(0.03, 0.04, 0.95, this.mats.wood, x + Math.cos(ang + 1.2) * 0.36, 0.62, z + Math.sin(ang + 1.2) * 0.36, 4, 0, 0, 0.3);
    }
    const fa = L.feastAngle;
    const tx = Math.cos(fa) * L.tableRadius, tz = Math.sin(fa) * L.tableRadius;
    addBox(1.55, 0.12, 0.72, this.mats.wood, tx, 0.7, tz);
    for (const [ox, oz] of [[-0.6, -0.25], [0.6, -0.25], [-0.6, 0.25], [0.6, 0.25]]) addCyl(0.08, 0.1, 0.66, this.mats.woodDark, tx + ox, 0.33, tz + oz, 5);
    addCyl(0.18, 0.22, 0.3, this.mats.grain, tx - 0.4, 0.91, tz - 0.12, 6);
    addCyl(0.16, 0.2, 0.28, this.mats.grain, tx - 0.1, 0.9, tz + 0.16, 6);
    addBox(0.34, 0.18, 0.24, this.mats.hay, tx + 0.36, 0.86, tz, 0, 0.2, 0);
    addBox(0.42, 0.16, 0.26, this.mats.boar || this.mats.hide, tx + 0.05, 0.86, tz - 0.04, 0, 0.4, 0);
    addCyl(0.1, 0.12, 0.28, this.mats.clay, tx + 0.62, 0.88, tz + 0.12, 6);
    for (const ang of [0.15, 4.7]) {
      const x = Math.cos(ang) * 3.8, z = Math.sin(ang) * 3.8;
      addCyl(0.045, 0.065, 2.6, this.mats.woodDark, x, 1.3, z, 5);
      addBox(0.85, 0.07, 0.07, this.mats.wood, x + 0.4, 2.55, z, 0, 0, 0, false);
      addBox(0.05, 0.8, 0.5, cloth, x + 0.16, 2.2, z, 0, 0, 0, false);
    }
    for (const ang of [0.0, 4.95]) {
      const x = Math.cos(ang) * 2.55, z = Math.sin(ang) * 2.55;
      addCyl(0.22, 0.3, 0.55, this.mats.stoneDark, x, 0.28, z, 6);
      addBox(0.42, 0.1, 0.42, this.mats.iron, x, 0.6, z);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.55, 5), this.mats.emberHot);
      flame.position.set(x, 0.95, z); g.add(flame);
      const flame2 = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.36, 5), this.mats.ember);
      flame2.position.set(x, 0.82, z); g.add(flame2);
      flames.push(flame, flame2);
    }
    g.userData.festivalFlames = flames;
    return g;
  }

  syncFestivals(dt) {
    const sim = this.sim;
    const list = sim.festivals || [];
    const seen = new Set();
    for (const f of list) {
      if (!f.active) continue;
      seen.add(f.id);
      let view = this.festivalViews.get(f.id);
      if (!view) {
        const group = this.buildFestivalProps(f.clan);
        this.scene.add(group);
        view = { group, flames: group.userData.festivalFlames || [] };
        this.festivalViews.set(f.id, view);
      }
      view.group.visible = true;
      view.group.position.set(f.x, groundHeight(f.x, f.z) + 0.02, f.z);
      const t = this.clock;
      view.flames.forEach((fl, i) => {
        const s = 0.85 + Math.sin(t * 9 + i * 2.1) * 0.16;
        fl.scale.set(s, s * (0.9 + Math.sin(t * 7 + i) * 0.12), s);
        fl.rotation.y = t * 2 + i;
      });
    }
    for (const [id, view] of this.festivalViews) {
      if (seen.has(id)) continue;
      this.scene.remove(view.group);
      view.group.traverse(o => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
      this.festivalViews.delete(id);
    }
    void dt;
  }

  syncAgents(dt) {
    const sim = this.sim;
    const t = this.clock;
    for (const a of sim.agents) {
      let view = this.agentViews.get(a.id);
      if (!view) {
        if (sim.agents.length > 300) continue;
        const g = this.makeAgentGroup(a);
        this.scene.add(g);
        view = { group: g };
        this.agentViews.set(a.id, view);
      }
      const g = view.group;
      if (a.dead) { g.visible = false; continue; }
      g.visible = true;
      // switch clan materials if needed
      if (g.userData.clan !== a.clan) {
        const cm = this.clanMats[a.clan] || this.clanMats.outlaw;
        const pp = g.userData.parts;
        pp.torso.material = cm.shirt; pp.armMeshL.material = cm.shirt; pp.armMeshR.material = cm.shirt;
        pp.hairl.material = cm.pants; pp.hairr.material = cm.pants;
        g.userData.clan = a.clan;
      }
      const pp = g.userData.parts;
      const child = a.age < 16 ? clamp01(0.5 + a.age * 0.032) : 1;
      const gscale = (a.genome.height * 0.22 + 0.88) * (0.55 + child * 0.45);
      g.scale.setScalar(gscale);
      g.position.set(a.x, a.y, a.z);
      const walking = a.moving && a.walkSpeed > 0.05;
      const fest = a.festivalId && sim.festivals ? sim.festivals.find(f => f.id === a.festivalId) : null;
      const fRole = fest ? a.festivalRole : null;
      const speaking = !!(sim.moot && sim.moot.active && sim.moot.speakerId === a.id && a.mootId);
      const drumming = fRole === 'drummer' && a.working > 0;
      const feasting = fRole === 'feaster' && a.working > 0;
      const dancing = (sim.danceId === a.id && a.working > 0 && a.action === 'socialize') || (fRole === 'dancer' && a.working > 0);
      let bob = 0;
      pp.legL.rotation.set(0, 0, 0); pp.legR.rotation.set(0, 0, 0);
      pp.armL.rotation.set(0, 0, 0); pp.armR.rotation.set(0, 0, 0);
      pp.armL.rotation.z = -0.08; pp.armR.rotation.z = 0.08;
      if (pp.head) pp.head.rotation.set(0, 0, 0);
      if (walking) {
        const sw = Math.sin(a.phase) * 0.78;
        pp.legL.rotation.x = sw; pp.legR.rotation.x = -sw;
        pp.armL.rotation.x = -sw * 0.72; pp.armR.rotation.x = sw * 0.72;
        bob = Math.abs(Math.sin(a.phase)) * 0.055;
        g.rotation.y = a.facing;
      } else if (speaking) {
        g.rotation.y = a.facing;
        const sway = Math.sin(t * 6.2 + a.id * 1.3);
        pp.armR.rotation.x = -1.05 + sway * 0.35;
        pp.armR.rotation.z = 0.28 + Math.sin(t * 4.4 + a.id) * 0.22;
        pp.armL.rotation.x = -0.3 + Math.cos(t * 5.1 + a.id) * 0.28;
        pp.armL.rotation.z = -0.18;
        pp.head.rotation.y = Math.sin(t * 3.7 + a.id) * 0.18;
        pp.head.rotation.x = Math.sin(t * 6.4 + a.id) * 0.06;
        bob = Math.abs(Math.sin(t * 5.2 + a.id)) * 0.03;
      } else if (drumming) {
        g.rotation.y = a.facing;
        const hit = Math.sin(t * 9 + a.id * 1.4);
        pp.armL.rotation.x = -0.78 + hit * 0.55;
        pp.armR.rotation.x = -0.78 - hit * 0.55;
        pp.armL.rotation.z = -0.25; pp.armR.rotation.z = 0.25;
        pp.head.rotation.y = Math.sin(t * 4.5 + a.id) * 0.08;
        bob = Math.abs(Math.sin(t * 4.5 + a.id)) * 0.025;
      } else if (feasting) {
        g.rotation.y = a.facing;
        const bite = Math.max(0, Math.sin(t * 3.4 + a.id * 1.7));
        pp.armR.rotation.x = -0.35 - bite * 1.15;
        pp.armR.rotation.z = 0.18;
        pp.armL.rotation.x = -0.35;
        pp.head.rotation.x = bite * 0.1;
        bob = Math.sin(t * 2.2 + a.id) * 0.015;
      } else if (dancing) {
        g.rotation.y = a.facing + t * 2.2;
        pp.armL.rotation.z = -1.25 + Math.sin(t * 7 + a.id) * 0.45;
        pp.armR.rotation.z = 1.25 + Math.sin(t * 7 + a.id + 1.4) * 0.45;
        pp.armL.rotation.x = -0.4; pp.armR.rotation.x = -0.4;
        bob = Math.abs(Math.sin(t * 5 + a.id)) * 0.09;
      } else if (a.working > 0) {
        g.rotation.y = a.facing + (a.action === 'socialize' ? Math.sin(t * 2 + a.id) * 0.4 : 0);
        if (a.action === 'preach') {
          g.rotation.y = a.facing;
          const s = Math.sin(t * 5 + a.id * 1.5);
          pp.armR.rotation.x = -1.25 + s * 0.25; pp.armR.rotation.z = 0.35;
          pp.armL.rotation.x = -0.55 + Math.cos(t * 4.2 + a.id) * 0.3; pp.armL.rotation.z = -0.3;
          pp.head.rotation.y = Math.sin(t * 2.8 + a.id) * 0.12;
          bob = Math.abs(Math.sin(t * 4.6 + a.id)) * 0.025;
        } else if (a.action === 'moot') {
          g.rotation.y = a.facing + Math.sin(t * 1.2 + a.id) * 0.04;
          pp.armL.rotation.x = -0.18; pp.armR.rotation.x = -0.18;
          bob = Math.sin(t * 1.4 + a.id) * 0.012;
        } else if (a.action === 'attack' || a.action === 'gather') {
          const sw = Math.sin(t * 10.5 + a.id * 1.7);
          pp.armR.rotation.x = -1.25 + sw * 0.95;
          pp.armL.rotation.x = -0.35;
        } else if (a.action === 'socialize') {
          pp.armL.rotation.z = -0.55 + Math.sin(t * 4 + a.id) * 0.5;
          pp.armR.rotation.z = 0.55 + Math.sin(t * 4 + a.id + 2) * 0.5;
          bob = Math.abs(Math.sin(t * 4.5 + a.id)) * 0.05;
        } else if (a.action === 'rest') {
          bob = -0.16;
          pp.legL.rotation.x = -0.85; pp.legR.rotation.x = -0.85;
          pp.armR.rotation.x = -0.65 + Math.sin(t * 3 + a.id) * 0.12;
        } else {
          const sw = Math.sin(t * 7 + a.id * 2.1);
          pp.armR.rotation.x = -0.85 + sw * 0.65;
          pp.armL.rotation.x = -0.25 + sw * 0.2;
          bob = -Math.abs(sw) * 0.02;
        }
      } else {
        g.rotation.y = a.facing;
        pp.armR.rotation.x = Math.sin(t * 1.3 + a.id) * 0.05;
        pp.armL.rotation.x = -Math.sin(t * 1.1 + a.id) * 0.04;
        bob = Math.sin(t * 1.4 + a.id) * 0.012;
      }
      g.position.y = a.y + bob;
      // gear and royal marks
      pp.armor.visible = a.armor > 0;
      const dg = a.dignity || {};
      const isHighKing = !!dg.highKing, isChief = !!dg.chief, isCrownHeir = !!dg.crownHeir, isHeir = !!dg.heir, isRegent = !!dg.regent, isClaimant = !!dg.claimant;
      const royal = isHighKing || isChief || isCrownHeir || isHeir || isRegent;
      const clanM = this.clanMats[a.clan] || this.clanMats.red;
      pp.cloaks.visible = a.cloak || royal || isClaimant || a.clan === 'outlaw' || !!a.royalTroop;
      if (pp.cloaks.visible) {
        if (isHighKing) pp.cloaks.material = this.mats.royalCloak;
        else if (isChief) pp.cloaks.material = clanM.cloak;
        else if (isCrownHeir || isHeir) pp.cloaks.material = this.mats.heirCloak;
        else if (isRegent) pp.cloaks.material = this.mats.regentCloak;
        else if (isClaimant) pp.cloaks.material = this.mats.claimantCloak;
        else if (a.royalTroop) pp.cloaks.material = this.mats.heirCloak;
        else pp.cloaks.material = this.leatherMat;
      }
      pp.crown.visible = isHighKing;
      pp.crown2.visible = !isHighKing && (isChief || isCrownHeir || isHeir || isRegent);
      if (pp.crown2.visible) {
        pp.crown2.material = isRegent ? this.mats.regentCrown : (isChief || isCrownHeir) ? this.mats.gold : this.mats.heirCrown;
        pp.crown2.scale.setScalar(isChief ? 1.04 : isRegent ? 0.98 : isCrownHeir ? 0.9 : 0.82);
      }
      pp.hood.visible = a.clan === 'outlaw';
      pp.sick.visible = a.infection > 0;
      if (pp.sick.visible) pp.sick.scale.setScalar(0.8 + Math.sin(t * 6 + a.id) * 0.25);
      // floating dignity marker with halo
      let markKind = null, markScale = 1;
      if (isClaimant) { markKind = 'red'; markScale = 1.08; }
      else if (isHighKing) { markKind = 'gold'; markScale = 1.28; }
      else if (isCrownHeir) { markKind = 'pale'; markScale = 1.06; }
      else if (isChief) { markKind = 'bronze'; markScale = 1.0; }
      else if (isHeir) { markKind = 'pale'; markScale = 0.86; }
      else if (isRegent) { markKind = 'silver'; markScale = 1.02; }
      if (markKind) {
        const my = 2.3 + Math.sin(t * 3 + a.id) * 0.055;
        pp.marker.visible = true;
        pp.marker.material = this.markerMats[markKind];
        pp.marker.position.y = my;
        pp.marker.scale.setScalar(markScale);
        pp.marker.rotation.y = t * 1.6 + a.id * 0.7;
        pp.marker.rotation.x = Math.sin(t * 2.1 + a.id) * 0.2;
        pp.markGlow.visible = true;
        pp.markGlow.material = markKind === 'red' ? this.royalGlowMats.red : markKind === 'silver' ? this.royalGlowMats.silver : this.royalGlowMats.gold;
        const gs = (markKind === 'red' ? 1.38 : markKind === 'gold' ? 1.3 : 1.06) + Math.sin(t * 4 + a.id) * 0.09;
        pp.markGlow.scale.set(gs, gs, 1);
        pp.markGlow.position.y = my;
      } else {
        pp.marker.visible = false;
        pp.markGlow.visible = false;
      }
      pp.shield.visible = a.armor > 0 || a.weapon === 'sword' || (a.weapon === 'axe' && sim.knows.has('forging')) || a.warbandRole === 'shield' || a.warbandRole === 'leader' || !!a.shield;
      for (const k of Object.keys(pp.weapons)) {
        const w = pp.weapons[k];
        w.visible = a.weapon === k;
      }
    }
    // update selection marker (unit selections use the ring & health bar pools)
    if (this.selected) {
      if (this.selected.type === 'agent') {
        this.marker.visible = false;
      } else if (this.selected.type === 'structure') {
        const s = sim.structures.find(s => s.id === this.selected.id);
        if (s) { this.marker.visible = true; this.marker.position.set(s.x, groundHeight(s.x, s.z) + 0.05, s.z); this.marker.scale.setScalar(1.6 + Math.sin(t * 4) * 0.1); this.marker.material.color.set(0xf5ce72); }
        else this.marker.visible = false;
      } else if (this.selected.type === 'monolith') {
        const m = sim.monoliths.find(m => m.id === this.selected.id);
        if (m) { this.marker.visible = true; this.marker.position.set(m.x, groundHeight(m.x, m.z) + 0.05, m.z); this.marker.scale.setScalar(2.0 + Math.sin(t * 4) * 0.12); this.marker.material.color.set(0xb68cff); }
        else this.marker.visible = false;
      } else this.marker.visible = false;
    } else this.marker.visible = false;
  }

  syncSelectionVisuals() {
    const sim = this.sim;
    let ringI = 0, barI = 0;
    if (this.selectionIds && this.selectionIds.size) {
      for (const id of this.selectionIds) {
        const a = sim.agent(id);
        if (!a || a.dead) continue;
        const sc = (a.genome.height * 0.22 + 0.88) * (a.age < 16 ? 0.78 : 1);
        if (ringI < this.selectionRings.length) {
          const ring = this.selectionRings[ringI++];
          ring.visible = true;
          ring.position.set(a.x, a.y + 0.045, a.z);
          ring.scale.setScalar(sc * (0.95 + Math.sin(this.clock * 4 + a.id) * 0.06));
          const royal = a.dignity && (a.dignity.highKing || a.dignity.chief);
          ring.material.color.set(royal ? 0xffd166 : a.clan === 'outlaw' ? 0xb68cff : 0xf5ce72);
        }
        if (barI < this.healthBars.length) {
          const bar = this.healthBars[barI++];
          bar.group.visible = true;
          bar.group.position.set(a.x, a.y + 2.15 * sc + 0.28, a.z);
          bar.group.quaternion.copy(this.camera.quaternion);
          const frac = Math.max(0, Math.min(1, a.health / a.maxHealth));
          bar.fill.scale.x = Math.max(0.001, frac);
          bar.fill.position.x = -0.52 * (1 - frac);
          bar.fill.material.color.set(frac > 0.55 ? 0x8fc46f : frac > 0.28 ? 0xe0b35a : 0xd8624f);
        }
      }
    }
    for (let i = ringI; i < this.selectionRings.length; i++) this.selectionRings[i].visible = false;
    for (let i = barI; i < this.healthBars.length; i++) this.healthBars[i].group.visible = false;
  }

  buildHerdAnimal(kind, scale = 1) {
    const g = new THREE.Group();
    const isOx = kind === 'ox';
    const hide = isOx ? this.mats.ox : this.mats.boar;
    const dark = isOx ? this.mats.oxDark : this.mats.boarDark;
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
      m.castShadow = true; m.receiveShadow = true; m.userData.ownedGeometry = true; g.add(m); return m;
    };
    const legs = [];
    const addLeg = (lx, ly, lz, w, h) => {
      const pivot = new THREE.Group(); pivot.position.set(lx, ly, lz);
      const geo = new THREE.BoxGeometry(w, h, w); geo.translate(0, -h / 2, 0);
      const m = new THREE.Mesh(geo, hide);
      m.castShadow = true; m.receiveShadow = true; m.userData.ownedGeometry = true;
      pivot.add(m); g.add(pivot); legs.push(pivot);
    };
    if (isOx) {
      add(new THREE.BoxGeometry(0.7, 0.6, 1.28), hide, 0, 0.98, 0);
      add(new THREE.BoxGeometry(0.58, 0.26, 0.5), dark, 0, 1.3, 0.36);
      add(new THREE.BoxGeometry(0.42, 0.38, 0.44), hide, 0, 1.08, 0.84);
      add(new THREE.BoxGeometry(0.28, 0.2, 0.24), this.mats.snout, 0, 0.97, 1.12);
      for (const sgn of [-1, 1]) {
        add(new THREE.BoxGeometry(0.16, 0.08, 0.07), dark, sgn * 0.25, 1.28, 0.76);
        add(new THREE.ConeGeometry(0.055, 0.36, 4), this.mats.bone, sgn * 0.25, 1.35, 0.84, -0.25, 0, sgn * -0.95);
      }
      add(new THREE.BoxGeometry(0.06, 0.44, 0.06), dark, 0, 0.96, -0.7, 0.35, 0, 0);
      add(new THREE.BoxGeometry(0.3, 0.18, 0.06), this.mats.bone, 0, 1.02, 1.23);
      for (const [lx, lz] of [[-0.26, 0.42], [0.26, 0.42], [-0.26, -0.42], [0.26, -0.42]]) addLeg(lx, 0.66, lz, 0.16, 0.66);
    } else {
      add(new THREE.BoxGeometry(0.52, 0.4, 0.92), hide, 0, 0.6, 0);
      add(new THREE.BoxGeometry(0.12, 0.16, 0.7), dark, 0, 0.84, -0.02);
      add(new THREE.BoxGeometry(0.34, 0.3, 0.34), hide, 0, 0.6, 0.48);
      add(new THREE.BoxGeometry(0.22, 0.18, 0.2), this.mats.snout, 0, 0.53, 0.72);
      for (const sgn of [-1, 1]) {
        add(new THREE.ConeGeometry(0.035, 0.16, 4), this.mats.bone, sgn * 0.12, 0.55, 0.7, -0.5, 0, sgn * 0.5);
        add(new THREE.ConeGeometry(0.06, 0.14, 4), dark, sgn * 0.14, 0.78, 0.4, -0.25, 0, sgn * 0.25);
      }
      add(new THREE.BoxGeometry(0.05, 0.2, 0.05), dark, 0, 0.56, -0.5, 0.5, 0, 0);
      for (const [lx, lz] of [[-0.18, 0.3], [0.18, 0.3], [-0.18, -0.3], [0.18, -0.3]]) addLeg(lx, 0.4, lz, 0.12, 0.4);
    }
    g.scale.setScalar(scale);
    return { group: g, legs };
  }

  syncAnimals() {
    const sim = this.sim;
    const t = this.clock;
    for (const an of sim.animals) {
      let view = this.animalViews.get(an.id);
      if (!view) {
        if (an.kind === 'ox' || an.kind === 'boar') {
          const built = this.buildHerdAnimal(an.kind, an.kind === 'ox' ? 1.0 : 0.95);
          this.scene.add(built.group);
          view = { group: built.group, legs: built.legs };
        } else {
          const g = new THREE.Group();
          const bodyMat = new THREE.MeshStandardMaterial({ color: 0x7d6848, roughness: 0.96 });
          const body = new THREE.Mesh(this.geos.animalBody, bodyMat); body.position.y = 0.72; body.castShadow = true; g.add(body);
          const head = new THREE.Mesh(this.geos.animalHead, bodyMat); head.position.set(0, 0.86, 0.6); head.castShadow = true; g.add(head);
          const snout = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.24), this.leatherMat); snout.position.set(0, 0.78, 0.86); g.add(snout);
          for (const sgn of [-1, 1]) { const horn = new THREE.Mesh(this.geos.horn, this.mats.bone); horn.position.set(sgn * 0.12, 1.2, 0.45); horn.rotation.z = sgn * -0.35; g.add(horn); }
          const legs = [];
          for (const [lx, lz] of [[-0.2, 0.34], [0.2, 0.34], [-0.2, -0.34], [0.2, -0.34]]) {
            const lg = new THREE.Group(); lg.position.set(lx, 0.5, lz);
            const lm = new THREE.Mesh(this.geos.animalLeg, bodyMat); lm.castShadow = true; lg.add(lm); g.add(lg); legs.push(lg);
          }
          this.scene.add(g);
          view = { group: g, legs };
        }
        this.animalViews.set(an.id, view);
      }
      const g = view.group;
      if (!an.alive) { g.visible = false; continue; }
      g.visible = true;
      g.position.set(an.x, an.y, an.z);
      g.rotation.y = an.facing;
      view.legs.forEach((lg, i) => { lg.rotation.x = Math.sin(an.phase + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI : 0)) * 0.5; });
      g.position.y = an.y + Math.abs(Math.sin(an.phase)) * 0.03;
    }
    void t;
  }

  syncDecals() {
    const sim = this.sim;
    if (!this.bloodMeshes) {
      this.bloodMeshes = [];
      const geo = new THREE.CircleGeometry(0.5, 10); geo.rotateX(-Math.PI / 2);
      for (let i = 0; i < 95; i++) {
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x4c1112, transparent: true, opacity: 0.5, depthWrite: false }));
        m.visible = false; m.renderOrder = 1; this.scene.add(m); this.bloodMeshes.push(m);
      }
    }
    for (let i = 0; i < this.bloodMeshes.length; i++) {
      const b = sim.blood[i], m = this.bloodMeshes[i];
      if (!b) { m.visible = false; continue; }
      m.visible = true; m.position.set(b.x, groundHeight(b.x, b.z) + 0.035, b.z); m.scale.set(b.r, 1, b.r * 0.9); m.rotation.y = b.id * 1.7; m.material.opacity = Math.min(0.52, b.alpha);
    }
    if (!this.boneMeshes) {
      this.boneMeshes = [];
      const geo = new THREE.CylinderGeometry(0.06, 0.08, 0.55, 5); geo.rotateZ(Math.PI / 2);
      for (let i = 0; i < 70; i++) {
        const g = new THREE.Group();
        const b1 = new THREE.Mesh(geo, this.mats.bone); b1.rotation.y = 0.4; g.add(b1);
        const b2 = new THREE.Mesh(geo, this.mats.bone); b2.rotation.y = 1.4; b2.position.set(0.1, 0.02, 0.2); g.add(b2);
        const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.18, 1), this.mats.bone); skull.position.set(0.35, 0.12, -0.1); skull.scale.set(1, 0.8, 1.1); g.add(skull);
        g.visible = false; g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        this.scene.add(g); this.boneMeshes.push(g);
      }
    }
    for (let i = 0; i < this.boneMeshes.length; i++) {
      const b = sim.bones[i], g = this.boneMeshes[i];
      if (!b) { g.visible = false; continue; }
      g.visible = true; g.position.set(b.x, groundHeight(b.x, b.z) + 0.08, b.z); g.rotation.y = b.rot; g.scale.setScalar(b.type === 'animal' ? 0.85 : 1);
    }
  }

  // ---------------------------------------------------------------------------
  // Environment, weather, light, particles
  // ---------------------------------------------------------------------------

  syncEnvironment(dt) {
    const env = this.sim.env;
    const w = window.innerWidth, h = window.innerHeight;
    // colours across day/night/season
    const day = env.dayFactor, night = env.nightFactor;
    const nightBg = new THREE.Color(0x223650), duskBg = new THREE.Color(0x6d5850), dayBg = new THREE.Color(0xa9c6cd);
    const bg = new THREE.Color();
    if (day > 0.05) bg.copy(duskBg).lerp(dayBg, day); else bg.copy(nightBg);
    this.scene.background.copy(bg);
    this.scene.fog.color.copy(bg).lerp(new THREE.Color(0x101722), env.winter ? env.snowCover * 0.22 : 0.08);
    this.scene.fog.density = env.fog + (env.snow > 0.2 ? 0.0022 : 0);
    this.groundMat.color.setRGB(1, 1, 1);
    // green/brown terrain tint with snow & mud (baked in material colour)
    const tint = new THREE.Color(1, 1, 1);
    if (env.snowCover > 0.02) tint.lerp(new THREE.Color(0.9, 0.94, 1.0), Math.min(0.55, env.snowCover * 0.62));
    if (env.mud > 0.2) tint.multiplyScalar(1 - env.mud * 0.12);
    this.groundMat.color.copy(tint);
    this.groundMat.roughness = 1.0 - env.mud * 0.28 - env.snowCover * 0.2;
    this.groundMat.needsUpdate = false;
    // water
    this.waterTex.offset.y = (this.waterTex.offset.y + dt * 0.018) % 1;
    this.waterMat.color.set(env.frozen ? 0x9dc3d2 : env.mud > 0.5 ? 0x5b6e68 : 0x4f7f88);
    this.waterMat.roughness = env.frozen ? 0.42 : 0.16;
    this.water.visible = true;
    this.ice.visible = env.frozen;
    if (env.frozen) { this.waterMat.opacity = 0.5; this.ice.material.opacity = 0.75; } else { this.waterMat.opacity = 0.86; }
    // sun & sky lights
    const hour = env.hour;
    const t = (hour - 6) / 12;
    const elev = Math.max(0.18, Math.sin(Math.max(0, Math.min(1, t)) * Math.PI));
    const sunAngle = Math.max(0, Math.min(1, t)) * Math.PI;
    const dayCol = new THREE.Color(0xfff0d2), duskCol = new THREE.Color(0xff9c5c), nightCol = new THREE.Color(0x6f8fc9);
    const sunCol = new THREE.Color();
    if (day > 0.35) sunCol.copy(dayCol).lerp(duskCol, Math.max(0, 1 - day * 1.8)); else sunCol.copy(nightCol);
    this.sun.color.copy(sunCol);
    this.sun.intensity = Math.max(0.64, day * 3.05 + 0.46) - (env.rain + env.snow) * 0.22;
    this.sun.intensity = Math.max(0.46, this.sun.intensity);
    const tx = this.target.x, tz = this.target.z;
    const sx = Math.cos(Math.PI - Math.PI * Math.min(0.98, Math.max(0.02, (hour - 5.5) / 15))) * 34;
    const sz = Math.sin(Math.PI - Math.PI * Math.min(0.98, Math.max(0.02, (hour - 5.5) / 15))) * 34;
    this.sun.position.set(tx + sx, 20 + elev * 34, tz + sz + 8);
    this.sunTarget.position.set(tx, 0, tz);
    this.sun.target = this.sunTarget;
    const half = Math.min(48, Math.max(26, 30 / Math.max(0.8, this.zoom)));
    const sc = this.sun.shadow.camera;
    sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.near = 2; sc.far = 150; sc.updateProjectionMatrix();
    this.hemi.intensity = 0.72 + day * 0.34 + (env.snow > 0.2 ? 0.07 : 0);
    this.hemi.color.set(env.winter ? 0xc4d4e6 : 0xb4cbe0);
    this.moon.intensity = 0.86 * night + (env.winter ? 0.08 : 0);
    this.moon.position.set(tx - 26, 36, tz - 20);
    this.renderer.toneMappingExposure = 1.13 + day * 0.12 + (env.snow > 0.2 ? 0.05 : 0);
    // weather particles
    this.syncWeather(dt, env, tx, tz);
    // firelight pool
    this.syncLights(env);
    // runestone glow dim in day? keep
    // monolith runes pulse
    for (const [id, g] of this.monolithViews) g.rotation.y = 0.08 * Math.sin(this.clock * 0.2 + id);
  }

  syncWeather(dt, env, tx, tz) {
    const rainOn = env.rain > 0.03;
    const snowOn = env.snow > 0.03;
    if (rainOn) {
      const r = this.rain; r.pts.visible = true; r.pts.material.opacity = 0.55 * Math.min(1, env.rain * 1.5);
      for (let i = 0; i < r.count; i++) {
        let y = r.pos[i * 3 + 1] - dt * (15 + r.speeds[i] * 9);
        if (y < -1) { y = 20 + Math.random() * 6; r.pos[i * 3] = tx + (Math.random() - 0.5) * 44; r.pos[i * 3 + 2] = tz + (Math.random() - 0.5) * 44; }
        r.pos[i * 3 + 1] = y;
      }
      r.pts.position.set(0, 0, 0); r.pts.geometry.attributes.position.needsUpdate = true;
    } else this.rain.pts.visible = false;
    if (snowOn) {
      const s = this.snow; s.pts.visible = true; s.pts.material.opacity = 0.85 * Math.min(1, env.snow * 1.5);
      for (let i = 0; i < s.count; i++) {
        let y = s.pos[i * 3 + 1] - dt * (1.6 + s.speeds[i] * 1.2);
        let x = s.pos[i * 3] + Math.sin(this.clock * 1.3 + i) * dt * 0.5;
        if (y < -0.5) { y = 18 + Math.random() * 7; x = tx + (Math.random() - 0.5) * 44; s.pos[i * 3 + 2] = tz + (Math.random() - 0.5) * 44; }
        s.pos[i * 3] = x; s.pos[i * 3 + 1] = y;
      }
      s.pts.geometry.attributes.position.needsUpdate = true;
    } else this.snow.pts.visible = false;
  }

  syncLights(env) {
    const night = env.nightFactor, day = env.dayFactor;
    const t = this.clock;
    this.camCenterX = this.target.x; this.camCenterZ = this.target.z;
    // animate every flame visual
    for (const f of this.fireSources) {
      const fl = 0.82 + Math.sin(t * 11 + f.phase) * 0.1 + Math.sin(t * 7.3 + f.phase * 2) * 0.08;
      if (f.flame) { f.flame.scale.set(0.9 + Math.sin(t * 9 + f.phase) * 0.12, fl, 0.9 + Math.cos(t * 8 + f.phase) * 0.12); f.flame.rotation.y = t * 1.3 + f.phase; }
      if (f.core) { f.core.scale.set(0.9, 0.9 + Math.sin(t * 12 + f.phase) * 0.15, 0.9); f.core.rotation.y = -t * 1.6; }
      if (f.glow) { const s = f.glow.scale.x; f.glow.material.opacity = 0.42 + (1 - day) * 0.36 + Math.sin(t * 8 + f.phase) * 0.06; void s; }
    }
    // assign pooled point lights to the nearest fires
    const fires = this.fireSources;
    const sorted = fires.slice().sort((a, b) => {
      const da = (a.worldX - this.camCenterX) ** 2 + (a.worldZ - this.camCenterZ) ** 2;
      const db = (b.worldX - this.camCenterX) ** 2 + (b.worldZ - this.camCenterZ) ** 2;
      return da - db;
    }).slice(0, this.fireLights.length);
    this.fireLights.forEach((l, i) => {
      const f = sorted[i];
      if (!f) { l.intensity = 0; return; }
      l.position.set(f.worldX, f.worldY + 1.0, f.worldZ);
      const flicker = 0.86 + Math.sin(t * 13 + f.phase) * 0.09 + Math.sin(t * 8.4 + f.phase * 1.8) * 0.07;
      l.intensity = (7.5 + night * 10) * flicker * (f.scale || 1);
      l.distance = 8.5 + f.scale * 2;
    });
    this.camCenterX = this.target.x; this.camCenterZ = this.target.z;
  }

  // ---------------------------------------------------------------------------
  // Camera, controls, picking
  // ---------------------------------------------------------------------------

  groundPoint(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const dummy = new THREE.Object3D();
    dummy.position.copy(this.target);
    // plane y = 0.25
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.25);
    const hit = new THREE.Vector3();
    if (ray.ray.intersectPlane(plane, hit)) return { x: hit.x, z: hit.z };
    return { x: this.target.x, z: this.target.z };
  }

  projectPoint(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }

  pickAt(clientX, clientY) {
    // agents first
    let best = null, bestD = 1e9;
    const ppu = this.pixelsPerUnit || 20;
    const threshold = Math.max(20, ppu * 0.52);
    for (const a of this.sim.agents) {
      if (a.dead) continue;
      const p = this.projectPoint(a.x, a.y + 1.1 * (a.age < 16 ? 0.75 : 1), a.z);
      const d = Math.hypot(clientX - p.x, clientY - p.y);
      if (d < threshold && d < bestD) { bestD = d; best = a; }
    }
    if (best) return { type: 'agent', agent: best };
    // monoliths then structures
    for (const m of this.sim.monoliths) {
      const p = this.projectPoint(m.x, m.y + 2.4, m.z);
      if (Math.hypot(clientX - p.x, clientY - p.y) < Math.max(26, ppu * 1.3)) return { type: 'monolith', monolith: m };
    }
    let bestS = null; bestD = 1e9;
    for (const s of this.sim.structures) {
      const meta = STRUCTURES[s.type];
      const p = this.projectPoint(s.x, groundHeight(s.x, s.z) + (s.built ? 0.8 : 0.5), s.z);
      const r = Math.max(20, ppu * (s.built ? (meta.radius || 2) * 0.62 : 0.9));
      const d = Math.hypot(clientX - p.x, clientY - p.y);
      if (d < r && d < bestD) { bestD = d; bestS = s; }
    }
    if (bestS) return { type: 'structure', structure: bestS };
    return { type: null };
  }

  updateSelectBox(x1, y1, x2, y2) {
    const el = this.selectBoxEl;
    if (!el) return;
    const left = Math.min(x1, x2), top = Math.min(y1, y2);
    el.hidden = false;
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    el.style.width = Math.abs(x2 - x1) + 'px';
    el.style.height = Math.abs(y2 - y1) + 'px';
  }

  hideSelectBox() {
    if (this.selectBoxEl) this.selectBoxEl.hidden = true;
  }

  agentsInBox(x1, y1, x2, y2) {
    const left = Math.min(x1, x2), right = Math.max(x1, x2);
    const top = Math.min(y1, y2), bottom = Math.max(y1, y2);
    const out = [];
    for (const a of this.sim.agents) {
      if (a.dead) continue;
      const p = this.projectPoint(a.x, a.y + 0.8, a.z);
      if (p.x >= left && p.x <= right && p.y >= top && p.y <= bottom) out.push(a.id);
    }
    return out;
  }

  bindControls() {
    const c = this.canvas;
    c.style.touchAction = 'none';
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      if (e.cancelable) e.preventDefault();
      try { c.setPointerCapture(e.pointerId); } catch (_) { /* synthetic or already released */ }
      const selectDrag = e.button === 0 && (e.pointerType === 'mouse' || this.boxSelectMode);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, start: performance.now(), g: this.groundPoint(e.clientX, e.clientY), button: e.button, selectDrag });
      if (this.pointers.size === 1) {
        this.gestureMoved = false;
        this.pinchStart = 0;
      } else if (this.pointers.size === 2) {
        this.gestureMoved = true;
        this.hideSelectBox();
        for (const q of this.pointers.values()) q.selectDrag = false;
        const pts = [...this.pointers.values()];
        this.pinchStart = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        this.pinchZoom = this.zoomGoal;
        this.pinchGround = this.groundPoint((pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2);
      }
      if (this.callbacks.onInteract) this.callbacks.onInteract();
    });
    c.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) {
        if (this.placement === 'monolith') {
          const gp = this.groundPoint(e.clientX, e.clientY);
          this.ghost.position.set(gp.x, groundHeight(gp.x, gp.z), gp.z);
        } else if (this.placement === 'build' && this.buildGhost && this.buildGhost.visible) {
          const gp = this.groundPoint(e.clientX, e.clientY);
          this.buildGhost.position.set(gp.x, groundHeight(gp.x, gp.z) + 0.02, gp.z);
          const ok = !this.buildGhostDef || !this.sim.royalSiteFree || this.sim.royalSiteFree(gp.x, gp.z, this.buildGhostDef);
          this.buildGhostRingMat.color.setHex(ok ? 0x8fc46f : 0xd8624f);
          this.buildGhostFillMat.color.setHex(ok ? 0x8fc46f : 0xd8624f);
          this.buildGhostFillMat.opacity = ok ? 0.18 : 0.14;
        }
        return;
      }
      if (e.cancelable) e.preventDefault();
      p.x = e.clientX; p.y = e.clientY;
      if (this.pointers.size === 1) {
        if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 5) this.gestureMoved = true;
        if (p.selectDrag) {
          if (this.gestureMoved) this.updateSelectBox(p.sx, p.sy, e.clientX, e.clientY);
          return;
        }
        const pg = this.groundPoint(e.clientX, e.clientY);
        if (this.gestureMoved) {
          this.targetGoal.x = clamp(this.targetGoal.x - (pg.x - p.g.x), -38, 38);
          this.targetGoal.z = clamp(this.targetGoal.z - (pg.z - p.g.z), -38, 38);
          p.g = pg; this.followId = null;
        }
      } else if (this.pointers.size >= 2) {
        this.gestureMoved = true;
        const pts = [...this.pointers.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const midX = (pts[0].x + pts[1].x) / 2, midY = (pts[0].y + pts[1].y) / 2;
        if (this.pinchStart > 10) {
          const f = clamp(dist / this.pinchStart, 0.45, 2.4);
          this.zoomGoal = clamp(this.pinchZoom * f, 0.62, 3.3);
        }
        const mg = this.groundPoint(midX, midY);
        if (this.pinchGround) {
          this.targetGoal.x = clamp(this.targetGoal.x - (mg.x - this.pinchGround.x), -38, 38);
          this.targetGoal.z = clamp(this.targetGoal.z - (mg.z - this.pinchGround.z), -38, 38);
        }
        this.pinchGround = mg;
        this.followId = null;
        // keep the remaining pointer's anchor fresh if one finger lifts first
        for (const q of pts) q.g = this.groundPoint(q.x, q.y);
      }
    });
    const up = (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const wasSingle = this.pointers.size === 1;
      const moved = this.gestureMoved;
      const elapsed = performance.now() - p.start;
      this.pointers.delete(e.pointerId);
      if (wasSingle) this.hideSelectBox();
      if (this.pointers.size < 2) this.pinchStart = 0;
      if (this.pointers.size === 1) {
        // a pinch left one finger down: anchor it so dragging continues without a jump
        const rest = [...this.pointers.values()][0];
        rest.g = this.groundPoint(rest.x, rest.y);
        rest.sx = rest.x; rest.sy = rest.y;
        this.gestureMoved = true;
      }
      if (wasSingle && p.selectDrag && e.type === 'pointerup' && (Math.abs(e.clientX - p.sx) > 6 || Math.abs(e.clientY - p.sy) > 6)) {
        const ids = this.agentsInBox(p.sx, p.sy, e.clientX, e.clientY);
        if (this.boxSelectMode) this.boxSelectMode = false;
        if (this.callbacks.onBoxSelect) this.callbacks.onBoxSelect(ids, e.shiftKey === true);
        return;
      }
      if (wasSingle && e.type === 'pointerup' && !moved && elapsed < 650) {
        if (this.placement) {
          const gp = this.groundPoint(e.clientX, e.clientY);
          if (this.callbacks.onPlace) this.callbacks.onPlace(gp.x, gp.z);
          return;
        }
        const gp = this.groundPoint(e.clientX, e.clientY);
        const hit = this.pickAt(e.clientX, e.clientY);
        if (p.button === 2 && e.pointerType === 'mouse') {
          if (this.callbacks.onCommand) this.callbacks.onCommand(hit, gp);
          return;
        }
        if (this.callbacks.onPick) this.callbacks.onPick(hit.type === null ? null : hit, gp, e.shiftKey === true);
      }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    // Safari fallback: keep two-finger gestures from scrolling/zooming the page under the canvas.
    c.addEventListener('touchstart', (e) => { if (e.cancelable && e.touches.length > 1) e.preventDefault(); }, { passive: false });
    c.addEventListener('touchmove', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.04 : 0.0012));
      this.zoomGoal = clamp(this.zoomGoal * factor, 0.62, 3.3);
    }, { passive: false });
  }

  syncRoyalProgress() {
    const defs = [];
    const bq = this.sim.royalBuildQueue || [];
    if (bq.length) {
      const j = bq[0];
      const def = ROYAL_BUILDINGS[j.type];
      const type = j.type;
      const baseY = type === 'keep' ? 6.4 : type === 'workshop' ? 3.5 : type === 'market' ? 3.3 : 3.1;
      const pct = Math.max(0, Math.min(1, j.elapsed / j.duration));
      defs.push({
        kind: j.kind, x: j.x, z: j.z, y: groundHeight(j.x, j.z) + baseY,
        title: j.kind === 'upgrade' ? `Upgrade ${def?.name || type} Lv${j.level}` : `Building ${def?.name || type}`,
        status: j.paused ? 'Paused' : `${Math.round(pct * 100)}%`, pct, paused: !!j.paused,
      });
    }
    const tq = this.sim.royalTrainQueue || [];
    if (tq.length) {
      const j = tq[0];
      const def = ROYAL_UNITS[j.unitType];
      const pct = Math.max(0, Math.min(1, j.elapsed / j.duration));
      defs.push({
        kind: 'train', x: j.x, z: j.z, y: groundHeight(j.x, j.z) + 4.0,
        title: `Training ${def?.name || j.unitType}`,
        status: j.paused ? 'Paused' : `${Math.round(pct * 100)}%`, pct, paused: !!j.paused,
      });
    }
    const ppu = this.pixelsPerUnit || 20;
    const labelWpx = window.innerWidth < 760 ? 142 : 160;
    for (let i = 0; i < this.royalProgress.length; i++) {
      const o = this.royalProgress[i];
      const info = defs[i];
      if (!info) { o.sprite.visible = false; continue; }
      const w = labelWpx / ppu;
      o.sprite.scale.set(w, w * (o.canvas.height / o.canvas.width), 1);
      o.sprite.position.set(info.x, info.y, info.z);
      const pp = this.projectPoint(info.x, info.y, info.z);
      o.sprite.visible = pp.x > 20 && pp.x < window.innerWidth - 20 && pp.y > 105 && pp.y < window.innerHeight - 70;
      const sig = `${info.kind}|${info.title}|${info.status}|${Math.round(info.pct * 100)}|${info.paused ? 1 : 0}`;
      if (sig !== o.sig) { o.sig = sig; this.drawRoyalProgressMarker(o, info); }
    }
  }

  drawRoyalProgressMarker(o, info) {
    const ctx = o.canvas.getContext('2d');
    const W = o.canvas.width, H = o.canvas.height;
    ctx.clearRect(0, 0, W, H);
    const x = 3, y = 3, w = W - 6, hh = H - 6, r = 12;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + hh - r); ctx.quadraticCurveTo(x + w, y + hh, x + w - r, y + hh);
    ctx.lineTo(x + r, y + hh); ctx.quadraticCurveTo(x, y + hh, x, y + hh - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(9,12,17,0.88)'; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = info.paused ? '#d99a3e' : '#ecd08d'; ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    let titleFont = 18;
    ctx.font = `700 ${titleFont}px Georgia, serif`;
    while (titleFont > 11 && ctx.measureText(info.title).width > W - 36) {
      titleFont--;
      ctx.font = `700 ${titleFont}px Georgia, serif`;
    }
    ctx.fillStyle = '#f3e9d7';
    ctx.fillText(info.title, 18, 30);
    ctx.font = '600 12.5px ui-monospace, monospace';
    ctx.fillStyle = info.paused ? '#f0c173' : '#b9d39a';
    ctx.fillText(info.status, 18, 51);
    const bx = 18, by = 58, bw = W - 36, bh = 8;
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = info.paused ? '#d99a3e' : '#ecd08d';
    ctx.fillRect(bx, by, bw * Math.max(0, Math.min(1, info.pct)), bh);
    o.tex.needsUpdate = true;
  }

  setPlacement(kind) {
    this.placement = kind;
    this.ghost.visible = kind === 'monolith';
    if (this.buildGhost) this.buildGhost.visible = false;
    this.buildGhostDef = null;
    this.canvas.style.cursor = kind ? 'crosshair' : 'grab';
  }

  setBuildPlacement(def) {
    if (!this.buildGhost) return;
    this.placement = 'build';
    this.ghost.visible = false;
    this.buildGhostDef = def || null;
    const radius = def && def.type && STRUCTURES[def.type] ? (STRUCTURES[def.type].radius || 2.2) : 2.2;
    this.buildGhost.scale.set(radius, 1, radius);
    const gx = this.targetGoal.x, gz = this.targetGoal.z;
    this.buildGhost.position.set(gx, groundHeight(gx, gz) + 0.02, gz);
    this.buildGhost.visible = true;
    this.canvas.style.cursor = 'crosshair';
  }

  setSelection(ids) {
    this.selectionIds = new Set(ids || []);
  }

  setBoxSelect(on) {
    this.boxSelectMode = !!on;
    this.hideSelectBox();
    this.canvas.style.cursor = on ? 'crosshair' : (this.placement ? 'crosshair' : 'grab');
  }

  setSelected(target) {
    this.selected = target;
  }

  setRealmOverlay(on) {
    this.realmOverlay = !!on;
  }

  initRealmOverlay() {
    if (!this.sim || !this.sim.holdings || !this.sim.holdings.length) return;
    const width = 0.28;
    for (const h of this.sim.holdings) {
      const poly = holdingVoronoiCell(h, this.sim.holdings, 42);
      const pos = [], idx = [];
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length];
        const len = Math.hypot(q.x - p.x, q.z - p.z);
        if (len < 0.05) continue;
        const nx = -(q.z - p.z) / len, nz = (q.x - p.x) / len;
        const segs = Math.max(1, Math.ceil(len / 1.5));
        const base = pos.length / 3;
        for (let s = 0; s <= segs; s++) {
          const t = s / segs;
          const x = p.x + (q.x - p.x) * t, z = p.z + (q.z - p.z) * t;
          const hw = width / 2;
          const x1 = x + nx * hw, z1 = z + nz * hw, x2 = x - nx * hw, z2 = z - nz * hw;
          pos.push(x1, groundHeight(x1, z1) + 0.09, z1, x2, groundHeight(x2, z2) + 0.09, z2);
        }
        for (let s = 0; s < segs; s++) {
          const a = base + s * 2, b = a + 1, c = a + 2, d = a + 3;
          idx.push(a, b, c, b, d, c);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      const ribbonMat = new THREE.MeshBasicMaterial({ color: 0xc9a25c, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
      const ribbon = new THREE.Mesh(geo, ribbonMat);
      ribbon.renderOrder = 3; ribbon.frustumCulled = false;

      const group = new THREE.Group();
      const gy = groundHeight(h.x, h.z);
      group.position.set(h.x, gy, h.z);
      const ringGeo = new THREE.RingGeometry(0.5, 0.68, 20); ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xc9a25c, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false });
      const ring = new THREE.Mesh(ringGeo, ringMat); ring.position.y = 0.06; ring.renderOrder = 4; group.add(ring);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 2.6, 6), this.mats.woodDark);
      pole.position.y = 1.3; pole.castShadow = true; group.add(pole);
      const flagGeo = new THREE.PlaneGeometry(1.12, 0.66); flagGeo.translate(0.56, 0, 0);
      const flagMat = new THREE.MeshBasicMaterial({ color: 0xc9a25c, transparent: true, opacity: 0.92, side: THREE.DoubleSide });
      const flag = new THREE.Mesh(flagGeo, flagMat); flag.position.set(0.06, 2.18, 0); group.add(flag);
      const glowMat = new THREE.SpriteMaterial({ map: this.glowTex, color: 0xc9a25c, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending });
      const glow = new THREE.Sprite(glowMat); glow.scale.set(6.2, 6.2, 1); glow.position.y = 0.7; group.add(glow);

      const canvas = document.createElement('canvas');
      canvas.width = 252; canvas.height = 94;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
      const labelMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
      const label = new THREE.Sprite(labelMat); label.renderOrder = 8; label.center.set(0.5, 0);

      this.scene.add(ribbon, group, label);
      this.holdingOverlay.set(h.id, { ribbon, ribbonMat, group, ring, ringMat, pole, flag, flagMat, glow, glowMat, label, labelMat, canvas, tex, sig: '' });
    }
    this.overlayInit = true;
  }

  drawHoldingOverlayLabel(o, h, status, clanColor) {
    const ctx = o.canvas.getContext('2d');
    const W = o.canvas.width, H = o.canvas.height;
    ctx.clearRect(0, 0, W, H);
    const clanCss = `#${clanColor.toString(16).padStart(6, '0')}`;
    const statusCss = `#${status.color.toString(16).padStart(6, '0')}`;
    const borderCss = (status.key === 'sworn' || status.key === 'chartered') ? clanCss : statusCss;
    const x = 3, y = 3, w = W - 6, hh = H - 6, r = 12;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + hh - r); ctx.quadraticCurveTo(x + w, y + hh, x + w - r, y + hh);
    ctx.lineTo(x + r, y + hh); ctx.quadraticCurveTo(x, y + hh, x, y + hh - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(9,12,17,0.8)';
    ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = borderCss; ctx.stroke();
    ctx.fillStyle = clanCss; ctx.fillRect(8, 13, 4, H - 29);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = '700 22px Georgia, serif'; ctx.fillStyle = '#f3e9d7';
    ctx.fillText(h.name, 20, 34);
    const owner = h.ownerClan && this.sim.clanMap[h.ownerClan] ? this.sim.clanMap[h.ownerClan].name : 'Crown';
    ctx.font = '600 12.5px ui-monospace, monospace'; ctx.fillStyle = borderCss;
    ctx.fillText(`${owner} · ${status.label}`, 20, 55);
    ctx.font = '600 13px ui-monospace, monospace'; ctx.fillStyle = '#ecd08d';
    ctx.fillText(`Wealth ${Math.round(h.wealth)} · Garrison ${h.garrison || 0}${h.muster ? ' +' + h.muster : ''}`, 20, 77);
    o.tex.needsUpdate = true;
  }

  syncRealmOverlay() {
    if (!this.overlayInit) return;
    const show = !!this.realmOverlay;
    const ppu = this.pixelsPerUnit || 20;
    const labelWpx = window.innerWidth < 760 ? 116 : 134;
    for (const h of this.sim.holdings) {
      const o = this.holdingOverlay.get(h.id);
      if (!o) continue;
      o.ribbon.visible = show; o.group.visible = show; o.label.visible = show;
      if (!show) continue;
      const status = holdingOverlayStatus(h, this.sim);
      const clanColor = h.ownerClan && this.sim.clanMap[h.ownerClan] ? parseHexColor(this.sim.clanMap[h.ownerClan].tint) : 0xc9a25c;
      const ribbonColor = (status.key === 'sworn' || status.key === 'chartered') ? clanColor : status.color;
      o.ribbonMat.color.setHex(ribbonColor);
      o.ribbonMat.opacity = status.key === 'rebel' ? 0.86 : status.key === 'refusing' ? 0.72 : 0.56;
      o.flagMat.color.setHex(clanColor);
      o.ringMat.color.setHex(clanColor);
      o.glowMat.color.setHex(clanColor);
      o.glowMat.opacity = 0.16 + (h.charter ? 0.05 : 0) + (status.key === 'rebel' ? 0.1 : 0);
      o.flag.rotation.y = Math.sin(this.clock * 1.6 + h.x) * 0.14;
      o.flag.scale.y = 1 + Math.sin(this.clock * 2.1 + h.z) * 0.03;
      const w = labelWpx / ppu;
      const hpx = w * (o.canvas.height / o.canvas.width) * ppu;
      const anchorY = groundHeight(h.x, h.z) + 3.1;
      o.label.scale.set(w, w * (o.canvas.height / o.canvas.width), 1);
      o.label.position.set(h.x, anchorY, h.z);
      const pp = this.projectPoint(h.x, anchorY, h.z);
      o.label.visible = show && pp.x > labelWpx / 2 + 4 && pp.x < window.innerWidth - labelWpx / 2 - 4 && pp.y - hpx > 100 && pp.y < window.innerHeight - 64;
      const lord = h.lordId ? this.sim.agent(h.lordId) : null;
      const sig = `${h.id}|${h.ownerClan || ''}|${lord && !lord.dead ? lord.name : ''}|${h.fealty}|${h.charter ? 1 : 0}|${Math.round(h.wealth)}|${h.garrison || 0}|${h.muster || 0}|${status.key}|${this.sim.kingId || ''}`;
      if (sig !== o.sig) {
        o.sig = sig;
        this.drawHoldingOverlayLabel(o, h, status, clanColor);
      }
    }
  }

  setFollow(id) {
    this.followId = id;
  }

  focusOn(x, z, zoom = null) {
    this.targetGoal.x = clamp(x, -38, 38);
    this.targetGoal.z = clamp(z, -38, 38);
    if (zoom) this.zoomGoal = clamp(zoom, 0.62, 3.3);
    this.followId = null;
  }

  resetCamera() {
    this.targetGoal.set(0, 0, -1.5);
    this.zoomGoal = window.innerWidth < 760 ? 0.98 : 1.42;
    this.followId = null;
    this.selected = null;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, w < 760 ? 1.5 : 1.8));
    this.renderer.setSize(w, h, false);
    this.setCameraFrustum();
  }

  // ---------------------------------------------------------------------------
  // Sync & render
  // ---------------------------------------------------------------------------

  sync(dt, initial = false) {
    this.clock += dt;
    // follow agent
    if (this.followId != null) {
      const a = this.sim.agent(this.followId);
      if (a && !a.dead) { this.targetGoal.x = clamp(a.x, -38, 38); this.targetGoal.z = clamp(a.z, -38, 38); }
      else this.followId = null;
    }
    const k = 1 - Math.exp(-dt * 7.5);
    this.target.x += (this.targetGoal.x - this.target.x) * k;
    this.target.z += (this.targetGoal.z - this.target.z) * k;
    this.zoom += (this.zoomGoal - this.zoom) * (1 - Math.exp(-dt * 8));
    if (initial) { this.target.copy(this.targetGoal); this.zoom = this.zoomGoal; }
    this.setCameraFrustum();
    this.camera.position.set(this.target.x + 34, 43, this.target.z + 34);
    this.camera.lookAt(this.target.x, 0.8, this.target.z);
    this.camera.updateMatrixWorld();
    this.callbacks.cam = { x: this.target.x, z: this.target.z, zoom: this.zoom };

    this.syncStructures();
    this.syncAgents(dt);
    this.syncMoot();
    this.syncFestivals(dt);
    this.syncSelectionVisuals();
    this.syncAnimals();
    this.syncCaravans();
    this.syncDecals();
    this.syncWarbands(dt);
    this.syncArrows();
    this.syncRealmOverlay();
    this.syncRoyalProgress();
    this.resourceUpdateTimer -= dt;
    if (this.resourceUpdateTimer <= 0) {
      this.resourceUpdateTimer = 0.3;
      this.updateResourceInstances();
      // sync runestones visibility
      for (const r of this.sim.runestones) if (r.view) {
        const pulse = 0.65 + Math.sin(this.clock * 1.7 + r.phase) * 0.3 + this.sim.nightFactor * 0.35;
        r.view.children.forEach(ch => { if (ch.material === this.mats.rune) ch.material.emissiveIntensity = 0.9 + pulse; });
      }
    }
    this.syncEnvironment(dt);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}

function clipHoldingPolygon(poly, a, b) {
  if (!poly.length) return [];
  const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
  const nx = b.x - a.x, nz = b.z - a.z;
  const val = p => (p.x - mx) * nx + (p.z - mz) * nz;
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const vp = val(p), vq = val(q);
    if (vp <= 0) out.push(p);
    if ((vp <= 0 && vq > 0) || (vp > 0 && vq <= 0)) {
      const t = vp / (vp - vq);
      out.push({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t });
    }
  }
  return out;
}

function holdingVoronoiCell(hold, holdings, half = 42) {
  let poly = [{ x: -half, z: -half }, { x: half, z: -half }, { x: half, z: half }, { x: -half, z: half }];
  for (const other of holdings) {
    if (other === hold) continue;
    poly = clipHoldingPolygon(poly, hold, other);
    if (!poly.length) break;
  }
  return poly;
}

function parseHexColor(hex) {
  const n = parseInt(String(hex || '#c9a25c').replace('#', ''), 16);
  return Number.isFinite(n) ? n : 0xc9a25c;
}

function holdingOverlayStatus(h, sim) {
  const lord = h.lordId ? sim.agent(h.lordId) : null;
  if (!h.ownerClan || h.crownDomain) return { key: 'crown', label: 'Crown demesne', color: 0xc9a25c };
  if (!lord || lord.dead) return { key: 'vacant', label: 'Vacant', color: 0x928a7c };
  if (h.fealty === 'rebellious') return { key: 'rebel', label: 'In revolt', color: 0xd45848 };
  if (h.fealty === 'refusing') return { key: 'refusing', label: 'Refuses dues', color: 0xd99a3e };
  if (h.fealty === 'independent') return { key: 'independent', label: 'Independent', color: 0x9a7ad0 };
  if (h.charter) return { key: 'chartered', label: 'Chartered', color: 0xe3c174 };
  return { key: 'sworn', label: 'Sworn', color: 0x9fb4c7 };
}

function isWaterAt(x, z) { return heightAt(x, z) < WATER_Y - 0.04; }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function clamp01(v) { return Math.max(0, Math.min(1, v)); }
