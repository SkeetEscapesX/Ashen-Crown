import * as THREE from 'three';
import {
  heightAt, groundHeight, riverX, WATER_Y, WORLD_RADIUS, WORLD_LIMIT, CLAN_DEFS, STRUCTURES,
  SEASONS, ERA_NAMES, BRAIN_IN, BRAIN_HID, BRAIN_OUT, BRAIN_INPUTS, BRAIN_OUTPUTS,
  ROYAL_BUILDINGS, ROYAL_UNITS, FESTIVAL_LAYOUT,
  NEUTRAL_CENTER, NEUTRAL_BUFFER_RADIUS, RIVER_CROSSING, FRONTIER_MARKET_POS, NEUTRAL_STONE_CIRCLE_POS, NORTHERN_CRAGS,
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
    // neutral, damp earth detail — the layer colours are supplied per vertex on the terrain
    let r = 186 + (h - 0.55) * 96, g = 184 + (h - 0.55) * 90, b = 174 + (h - 0.55) * 82;
    if (m > 0.55) { const k = (m - 0.55) * 2.3; r = r * (1 - k) + 162 * k; g = g * (1 - k) + 142 * k; b = b * (1 - k) + 106 * k; }
    if (m < 0.34) { const k = (0.34 - m) * 2.5; r = r * (1 - k) + 122 * k; g = g * (1 - k) + 138 * k; b = b * (1 - k) + 126 * k; }
    const grain = (hash2(x * 0.31, y * 0.27) - 0.5) * 24;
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

function makeThatchTextures() {
  const s = 128;
  const c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d');
  const cn = document.createElement('canvas'); cn.width = cn.height = s; const gn = cn.getContext('2d');
  const cr = document.createElement('canvas'); cr.width = cr.height = s; const gr = cr.getContext('2d');
  const im = g.createImageData(s, s), inn = gn.createImageData(s, s), ir = gr.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const i = (y * s + x) * 4;
    const row = Math.floor(y / 11);
    const course = (y % 11) < 2 ? 0.62 : 1;
    const strand = Math.abs(Math.sin(x * 0.36 + y * 0.07 + Math.sin(row * 1.9) * 1.7));
    const n = hash2(x * 0.37, y * 0.29);
    const drift = (row % 2) * 3.1;
    im.data[i] = clamp255((150 + strand * 44 + n * 15 + Math.sin(x * 0.11 + drift) * 8) * course);
    im.data[i + 1] = clamp255((119 + strand * 35 + n * 11 + Math.sin(x * 0.11 + drift) * 6) * course);
    im.data[i + 2] = clamp255((68 + strand * 22 + n * 8) * course);
    im.data[i + 3] = 255;
    const strandX = Math.cos(x * 0.36 + y * 0.07 + Math.sin(row * 1.9) * 1.7) * 32;
    const edge = (y % 11) < 2 ? 55 : 0;
    inn.data[i] = clamp255(128 + strandX); inn.data[i + 1] = clamp255(128 - edge * 0.4); inn.data[i + 2] = clamp255(226 - strand * 28);
    inn.data[i + 3] = 255;
    const ro = clamp255(218 - strand * 20 + n * 12);
    ir.data[i] = ir.data[i + 1] = ir.data[i + 2] = ro; ir.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0); gn.putImageData(inn, 0, 0); gr.putImageData(ir, 0, 0);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  const normal = new THREE.CanvasTexture(cn); const rough = new THREE.CanvasTexture(cr);
  for (const t of [map, normal, rough]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.6, 1.6); t.anisotropy = 4; }
  return { map, normal, rough };
}

function makeStoneTextures() {
  const s = 128;
  const c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d');
  const cn = document.createElement('canvas'); cn.width = cn.height = s; const gn = cn.getContext('2d');
  const cr = document.createElement('canvas'); cr.width = cr.height = s; const gr = cr.getContext('2d');
  const im = g.createImageData(s, s), inn = gn.createImageData(s, s), ir = gr.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const i = (y * s + x) * 4;
    const row = Math.floor(y / 16);
    const off = (row % 2) * 16;
    const bx = (x + off) % 32;
    const by = y % 16;
    const mortar = by < 2 || bx < 2;
    const blockN = hash2(row * 13 + 1, Math.floor((x + off) / 32) * 7 + 3);
    const grain = (hash2(x * 0.41, y * 0.39) - 0.5) * 22;
    const chip = hash2(Math.floor(x / 5), Math.floor(y / 5)) * 6;
    const base = mortar ? 78 : 138 + blockN * 48 + grain + chip;
    im.data[i] = clamp255(base); im.data[i + 1] = clamp255(base * 0.985); im.data[i + 2] = clamp255(base * 0.94); im.data[i + 3] = 255;
    const hx = mortar ? 0 : Math.cos((bx / 32) * Math.PI) * 26;
    const hy = mortar ? 0 : Math.sin((by / 16) * Math.PI) * 26;
    inn.data[i] = clamp255(128 + hx + (blockN - 0.5) * 12);
    inn.data[i + 1] = clamp255(128 + hy + (blockN - 0.5) * 10);
    inn.data[i + 2] = clamp255(mortar ? 205 : 242 - (blockN * 26));
    inn.data[i + 3] = 255;
    const ro = clamp255(mortar ? 238 : 192 + blockN * 36 + grain * 0.5);
    ir.data[i] = ir.data[i + 1] = ir.data[i + 2] = ro; ir.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0); gn.putImageData(inn, 0, 0); gr.putImageData(ir, 0, 0);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  const normal = new THREE.CanvasTexture(cn); const rough = new THREE.CanvasTexture(cr);
  for (const t of [map, normal, rough]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.35, 1.35); t.anisotropy = 4; }
  return { map, normal, rough };
}

function makePuffTexture(kind = 'smoke', size = 64) {
  const s = size;
  const c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d');
  const im = g.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const i = (y * s + x) * 4;
    const nx = (x + 0.5) / s * 2 - 1, ny = (y + 0.5) / s * 2 - 1;
    const d = Math.hypot(nx, ny);
    let a = Math.max(0, 1 - d);
    a = a * a * (3 - 2 * a);
    if (kind === 'smoke') {
      const n = 0.58 + 0.42 * fbm(x / 12 + 4, y / 12 + 9) + (hash2(x * 0.7, y * 0.7) - 0.5) * 0.12;
      a = Math.max(0, Math.min(1, a * n * 1.2));
      im.data[i] = 222; im.data[i + 1] = 225; im.data[i + 2] = 228;
    } else if (kind === 'mist') {
      const n = 0.45 + 0.55 * fbm(x / 15 + 2, y / 15 + 5);
      a = Math.max(0, Math.min(1, a * n * 1.05));
      im.data[i] = 235; im.data[i + 1] = 240; im.data[i + 2] = 245;
    } else if (kind === 'snow') {
      a = Math.pow(Math.max(0, 1 - d), 2.2);
      im.data[i] = 255; im.data[i + 1] = 255; im.data[i + 2] = 255;
    } else {
      a = Math.pow(Math.max(0, 1 - d), 1.8);
      im.data[i] = 255; im.data[i + 1] = 244; im.data[i + 2] = 214;
    }
    im.data[i + 3] = clamp255(a * 255);
  }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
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
    this.smokeSources = [];
    this.smokeSystem = null;
    this.emberSystem = null;
    this.sparkSystem = null;
    this.mistSystem = null;
    this.riverFog = null;
    this.hearthEmberSystem = null;
    this.atmosphereTime = 0;
    this.particleTime = 0;
    this.gradeEl = null;
    this.seasonKey = '';
    this.aoEnabled = true;
    this.aoTarget = null;
    this.aoTargetScale = window.innerWidth < 760 ? 0.42 : 0.55;
    this.aoTargetSize = { w: 1, h: 1 };
    this.aoQuadScene = null;
    this.aoQuadCamera = null;
    this.aoQuadMat = null;
    this.aoDepthMat = null;
    this.camYaw = Math.PI / 4;
    this.camYawGoal = Math.PI / 4;
    this.camElev = 0.73;
    this.camElevGoal = 0.73;
    this.orbitActive = false;
    this.orbitSpeed = 0;
    this.presetIndex = 0;
    this.defaultZoom = window.innerWidth < 760 ? 0.5 : 0.72;
    this.viewPresets = [
      { name: 'Valley Overlook', x: 0, z: 0, zoom: window.innerWidth < 760 ? 0.5 : 0.72, yaw: Math.PI / 4, elev: 0.73, orbit: 0.045 },
      { name: 'Frontier Crossing', x: RIVER_CROSSING.x, z: 0, zoom: window.innerWidth < 760 ? 0.85 : 1.05, yaw: Math.PI * 0.72, elev: 0.64, orbit: -0.04 },
      { name: 'Northern Crags', x: NORTHERN_CRAGS.x, z: NORTHERN_CRAGS.z, zoom: 0.78, yaw: Math.PI * 0.2, elev: 0.68, orbit: 0.04 },
      { name: 'South-West Plains', x: -58, z: 46, zoom: 0.82, yaw: Math.PI * 0.52, elev: 0.62, orbit: -0.045 },
      { name: 'Eastern Timber', x: 64, z: 10, zoom: 0.8, yaw: Math.PI * 0.11, elev: 0.68, orbit: 0.045 },
    ];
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
    this.zoom = this.defaultZoom;
    this.target = new THREE.Vector3(0, 0, 0);
    this.targetGoal = new THREE.Vector3(0, 0, 0);
    this.zoomGoal = this.zoom;
    this.pointers = new Map();
    this.gestureMoved = false;
    this.pinchStart = 0;
    this.pinchZoom = this.zoom;
    this.placement = null;
    this.resourceUpdateTimer = 0;
    this.touchMode = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
    this.tiltEl = null;
    this.tiltKey = -1;
    this.fogLayers = [];

    this.initRenderer();
    this.initScene();
    this.initTextures();
    this.buildTerrain();
    this.buildCliffs();
    this.buildWater();
    this.buildScenery();
    this.initMeadowTufts();
    this.buildInstancedResources();
    this.buildRunestones();
    this.initWeather();
    this.initMist();
    this.initFogLayers();
    this.initAtmosphereEmitters();
    this.initLights();
    this.initDomPlaceholders();
    this.initParticles();
    this.initRealmOverlay();
    this.initAO();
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
    const groundRepeat = Math.max(10, Math.round(10 * WORLD_RADIUS / 45));
    for (const t of [this.groundTex.map, this.groundTex.normal, this.groundTex.rough]) t.repeat.set(groundRepeat, groundRepeat);
    this.woodTex = makeWoodTextures();
    this.thatchTex = makeThatchTextures();
    this.stoneTex = makeStoneTextures();
    this.waterTex = makeWaterTexture();
    this.glowTex = makeGlowTexture();
    this.smokeTex = makePuffTexture('smoke', 64);
    this.mistTex = makePuffTexture('mist', 96);
    this.snowTex = makePuffTexture('snow', 32);
    this.sparkTex = makePuffTexture('spark', 32);

    const wood = new THREE.MeshStandardMaterial({
      map: this.woodTex.map, normalMap: this.woodTex.normal, roughnessMap: this.woodTex.rough,
      roughness: 1, metalness: 0, normalScale: new THREE.Vector2(1.0, 1.0), color: 0xffffff,
    });
    const stoneNormal = this.groundTex.normal.clone(); stoneNormal.needsUpdate = true; stoneNormal.repeat.set(2.2, 2.2);
    const rough2 = this.groundTex.rough.clone(); rough2.needsUpdate = true; rough2.repeat.set(2.2, 2.2);
    const plasterNormal = this.groundTex.normal.clone(); plasterNormal.needsUpdate = true; plasterNormal.repeat.set(3, 3);
    const thatch = new THREE.MeshStandardMaterial({
      map: this.thatchTex.map, normalMap: this.thatchTex.normal, roughnessMap: this.thatchTex.rough,
      roughness: 1, metalness: 0, color: 0xffffff, normalScale: new THREE.Vector2(1.1, 1.1),
    });
    const thatchDark = new THREE.MeshStandardMaterial({
      map: this.thatchTex.map, normalMap: this.thatchTex.normal, roughnessMap: this.thatchTex.rough,
      roughness: 1, metalness: 0, color: 0x9d8d6a, normalScale: new THREE.Vector2(1.0, 1.0),
    });
    const stone = new THREE.MeshStandardMaterial({
      map: this.stoneTex.map, normalMap: this.stoneTex.normal, roughnessMap: this.stoneTex.rough,
      roughness: 1, metalness: 0.02, color: 0xd8d3c7, normalScale: new THREE.Vector2(1.0, 1.0),
    });
    const stoneDark = new THREE.MeshStandardMaterial({
      map: this.stoneTex.map, normalMap: this.stoneTex.normal, roughnessMap: this.stoneTex.rough,
      roughness: 1, metalness: 0.02, color: 0x8f8c82, normalScale: new THREE.Vector2(0.9, 0.9),
    });
    const cliffA = new THREE.MeshStandardMaterial({
      map: this.groundTex.map, normalMap: stoneNormal, roughnessMap: rough2,
      color: 0x6b665d, roughness: 1, metalness: 0.01, flatShading: true, normalScale: new THREE.Vector2(1.4, 1.4),
    });
    const cliffB = new THREE.MeshStandardMaterial({
      map: this.groundTex.map, normalMap: stoneNormal, roughnessMap: rough2,
      color: 0x8a7e6d, roughness: 1, metalness: 0.01, flatShading: true, normalScale: new THREE.Vector2(1.4, 1.4),
    });
    const cliffC = new THREE.MeshStandardMaterial({
      map: this.groundTex.map, normalMap: stoneNormal, roughnessMap: rough2,
      color: 0xa6987f, roughness: 0.98, metalness: 0.01, flatShading: true, normalScale: new THREE.Vector2(1.2, 1.2),
    });
    const plaster = new THREE.MeshStandardMaterial({
      color: 0xc7b797, roughness: 0.96, metalness: 0, normalMap: plasterNormal, normalScale: new THREE.Vector2(0.55, 0.55),
    });
    this.mats = {
      wood, thatch, thatchDark, stone, stoneDark, plaster,
      cliffA, cliffB, cliffC,
      woodDark: new THREE.MeshStandardMaterial({ color: 0x5a4433, roughness: 0.92, metalness: 0.02, normalMap: this.woodTex.normal }),
      log: new THREE.MeshStandardMaterial({ map: this.woodTex.map, normalMap: this.woodTex.normal, color: 0x9b8067, roughness: 0.92 }),
      stoneWall: new THREE.MeshStandardMaterial({
        map: this.stoneTex.map, normalMap: this.stoneTex.normal, roughnessMap: this.stoneTex.rough,
        roughness: 1, metalness: 0.02, color: 0xc9c4b7, normalScale: new THREE.Vector2(1.1, 1.1),
      }),
      windowGlow: new THREE.MeshStandardMaterial({ color: 0x3a2a1c, emissive: 0xffb45c, emissiveIntensity: 0.15, roughness: 0.55, metalness: 0.05 }),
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
    const leafDefs = {
      pineA: [0x2d5339, 0x274b34, 0x394f31, 0x344b45],
      pineB: [0x396343, 0x31593c, 0x475a37, 0x3e5950],
      pineC: [0x46744d, 0x3d6946, 0x566640, 0x4a6659],
      oakA: [0x4f7a3f, 0x456f38, 0xb46d2b, 0x5c6d5e],
      oakB: [0x618b49, 0x557f41, 0xc48734, 0x6a7b6c],
      birchA: [0x739b52, 0x69934b, 0xd2a23c, 0x788878],
      birchB: [0x87aa5e, 0x7da056, 0xdab453, 0x879684],
    };
    this.foliage = {};
    this.foliageMats = [];
    for (const [key, cols] of Object.entries(leafDefs)) {
      const mat = new THREE.MeshStandardMaterial({ color: cols[0], roughness: 0.94, metalness: 0, flatShading: true });
      this.foliage[key] = mat;
      this.foliageMats.push({ mat, colors: cols.map(c => new THREE.Color(c)) });
    }
    this.birchBarkMat = new THREE.MeshStandardMaterial({ color: 0xc9c3b4, roughness: 0.9, metalness: 0 });
    this.gradeColor = {
      bg: new THREE.Color(0xa9c6cd), fog: new THREE.Color(0xa9c6cd), sun: new THREE.Color(0xfff0d2),
      hemiSky: new THREE.Color(0xb4cbe0), hemiGround: new THREE.Color(0x241d14), water: new THREE.Color(0x4f7f88),
      tint: new THREE.Color(1, 1, 1), mist: new THREE.Color(0xdfe8f0),
    };
    this.gradeTarget = {
      bg: new THREE.Color(0xa9c6cd), fog: new THREE.Color(0xa9c6cd), sun: new THREE.Color(0xfff0d2),
      hemiSky: new THREE.Color(0xb4cbe0), hemiGround: new THREE.Color(0x241d14), water: new THREE.Color(0x4f7f88),
      tint: new THREE.Color(1, 1, 1), mist: new THREE.Color(0xdfe8f0),
    };
    this.seasonPalettes = [
      { dayBg: 0xb0cfd1, duskBg: 0x8a6b62, nightBg: 0x1e3349, sunDay: 0xfff4d9, sunDusk: 0xffa56d, hemiSky: 0xb9d3e0, hemiGround: 0x2b2818, fog: 0xb8d2d4, water: 0x4d858e, tint: [1.0, 1.02, 0.94], mist: 0xe1ecec, grade: 'radial-gradient(ellipse at 50% 32%,rgba(160,225,180,.26),transparent 68%),linear-gradient(180deg,rgba(255,220,200,.12),rgba(80,140,110,.08))' },
      { dayBg: 0x9fc4d4, duskBg: 0x91604a, nightBg: 0x192d45, sunDay: 0xfff0c2, sunDusk: 0xff9657, hemiSky: 0xb7d3e8, hemiGround: 0x2e2916, fog: 0xacc9d6, water: 0x4b8192, tint: [1.04, 1.01, 0.88], mist: 0xe6eef2, grade: 'radial-gradient(ellipse at 50% 30%,rgba(255,210,130,.24),transparent 66%),linear-gradient(180deg,rgba(255,205,120,.12),rgba(30,105,95,.08))' },
      { dayBg: 0xb8a888, duskBg: 0x874f3d, nightBg: 0x1d2a3d, sunDay: 0xffd39a, sunDusk: 0xff7f45, hemiSky: 0xc7c2b2, hemiGround: 0x2c2113, fog: 0xb7a789, water: 0x506f72, tint: [1.08, 0.94, 0.79], mist: 0xe6ddd0, grade: 'radial-gradient(ellipse at 50% 34%,rgba(255,155,72,.27),transparent 68%),linear-gradient(180deg,rgba(255,170,80,.14),rgba(90,45,25,.12))' },
      { dayBg: 0xa9bccc, duskBg: 0x6d7789, nightBg: 0x17283d, sunDay: 0xe4edff, sunDusk: 0xffc7a8, hemiSky: 0xc5d6e6, hemiGround: 0x20232a, fog: 0xb3c4d4, water: 0x5d8596, tint: [0.88, 0.95, 1.08], mist: 0xeaf1f8, grade: 'radial-gradient(ellipse at 50% 30%,rgba(160,205,255,.28),transparent 68%),linear-gradient(180deg,rgba(180,215,255,.14),rgba(40,70,110,.14))' },
    ];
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
    const terrainSize = 2 * WORLD_RADIUS * 1.3;
    const seg = window.innerWidth < 760 ? 128 : 176;
    const geo = new THREE.PlaneGeometry(terrainSize, terrainSize, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    let minH = Infinity, maxH = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = heightAt(x, z);
      pos.setY(i, h - 0.04);
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = heightAt(x, z);
      const e = 0.85;
      const dx = heightAt(x + e, z) - heightAt(x - e, z);
      const dz = heightAt(x, z + e) - heightAt(x, z - e);
      const slope = Math.min(1, Math.hypot(dx, dz) / (2 * e));
      const hf = clamp01((h - minH) / (maxH - minH));
      const riverD = Math.abs(x - riverX(z));
      const nearRiver = clamp01(1 - riverD / 4.4);
      const n = fbm(x * 0.16 + 13.4, z * 0.16 + 7.2);
      let r, g, b;
      if (slope > 0.3) {
        const k = clamp01((slope - 0.3) / 0.45);
        const base = 0.72 + n * 0.28;
        r = (0.46 + k * 0.22) * base; g = (0.44 + k * 0.2) * base; b = (0.39 + k * 0.17) * base;
      } else {
        const lush = 0.68 + n * 0.18;
        r = 0.24 + lush * 0.24; g = 0.4 + lush * 0.28; b = 0.16 + lush * 0.13;
        if (hf < 0.16) { const k = 1 - hf / 0.16; r += k * 0.05; g += k * 0.045; b += k * 0.025; }
        if (n > 0.62) { r += 0.06; g += 0.03; b -= 0.01; }
      }
      const bank = clamp01(1 - Math.abs(h - (WATER_Y + 0.1)) / 0.55);
      const silt = Math.max(nearRiver * 0.45, bank * 0.8);
      if (silt > 0.02) {
        r = r * (1 - silt) + 0.4 * silt; g = g * (1 - silt) + 0.34 * silt; b = b * (1 - silt) + 0.24 * silt;
      }
      if (slope > 0.62 && h > 2.1) {
        const k = clamp01((slope - 0.62) * 2.2 + (h - 2.1) * 0.4);
        r = r * (1 - k) + 0.7 * k; g = g * (1 - k) + 0.7 * k; b = b * (1 - k) + 0.68 * k;
      }
      const shade = 0.92 + n * 0.15;
      colors[i * 3] = r * shade; colors[i * 3 + 1] = g * shade; colors[i * 3 + 2] = b * shade;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      map: this.groundTex.map, normalMap: this.groundTex.normal, roughnessMap: this.groundTex.rough,
      roughness: 0.96, metalness: 0, color: 0xffffff, vertexColors: true,
    });
    this.groundMat = mat;
    this.terrainBaseColors = colors;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);
    this.terrain = mesh;
    this.terrainSnowMix = 0;
    this.terrainShadeKey = '';
  }

  buildCliffs() {
    const mkStrata = (radiusTop, radiusBottom, h, sides, seed) => {
      const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, h, sides, 2);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const a = Math.atan2(z, x);
        const k = 1 + Math.sin(a * 3 + seed) * 0.12 + Math.sin(y * 2.3 + seed * 1.7) * 0.08;
        p.setX(i, x * k); p.setZ(i, z * k);
      }
      geo.computeVertexNormals();
      return geo;
    };
    const positions = [];
    let seed = 1;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    // outer valley wall: broken cliffs in a wide ring at the expanded map rim
    const ringN = window.innerWidth < 760 ? 120 : 184;
    const ringBase = WORLD_RADIUS * 1.03;
    const ringSpan = WORLD_RADIUS * 0.18;
    for (let i = 0; i < ringN; i++) {
      const a = (i / ringN) * Math.PI * 2 + (rnd() - 0.5) * 0.08;
      const rad = ringBase + rnd() * ringSpan;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      if (isWaterAt(x, z)) continue;
      const baseY = heightAt(x, z) - 0.3;
      const s = 1.15 + rnd() * 1.55;
      const rot = rnd() * 6.28;
      const top = baseY + s * (2.2 + rnd() * 1.6);
      // plinth
      positions.push({ x, y: baseY + 0.55 * s, z, sx: s * (0.95 + rnd() * 0.3), sy: s * (0.8 + rnd() * 0.25), sz: s * (0.85 + rnd() * 0.3), rot, layer: 0 });
      // mid layer
      positions.push({ x: x + (rnd() - 0.5) * 0.5, y: baseY + 1.55 * s, z: z + (rnd() - 0.5) * 0.5, sx: s * (0.76 + rnd() * 0.22), sy: s * (0.75 + rnd() * 0.22), sz: s * (0.72 + rnd() * 0.22), rot: rot + rnd() * 0.9, layer: 1 });
      // capstone
      positions.push({ x: x + (rnd() - 0.5) * 0.8, y: top - 0.15 * s, z: z + (rnd() - 0.5) * 0.8, sx: s * (0.55 + rnd() * 0.2), sy: s * (0.5 + rnd() * 0.18), sz: s * (0.52 + rnd() * 0.2), rot: rot + rnd() * 1.6, layer: 2 });
    }
    // northern crag outcrops around the northern heartland
    const crags = [];
    for (let i = 0; i < 130; i++) {
      const a = rnd() * Math.PI * 2, rad = Math.sqrt(rnd()) * 29;
      const x = NORTHERN_CRAGS.x + Math.cos(a) * rad, z = NORTHERN_CRAGS.z + Math.sin(a) * rad;
      const h = heightAt(x, z);
      if (h < 0.75 || isWaterAt(x, z)) continue;
      crags.push({ x, z, h });
      const s = 0.75 + rnd() * 1.35;
      const rot = rnd() * 6.28;
      positions.push({ x, y: h - 0.15 + 0.4 * s, z, sx: s * 1.05, sy: s * 0.85, sz: s * 0.95, rot, layer: 0 });
      positions.push({ x: x + (rnd() - 0.5) * 0.4, y: h + 1.05 * s, z: z + (rnd() - 0.5) * 0.4, sx: s * 0.72, sy: s * 0.7, sz: s * 0.68, rot: rot + 0.8, layer: 1 });
      if (rnd() < 0.65) positions.push({ x: x + (rnd() - 0.5) * 0.5, y: h + 1.75 * s, z: z + (rnd() - 0.5) * 0.5, sx: s * 0.46, sy: s * 0.46, sz: s * 0.44, rot: rot + 1.5, layer: 2 });
    }
    const layers = [
      { geo: mkStrata(0.8, 1.15, 1.6, 7, 1.3), mat: this.mats.cliffA },
      { geo: mkStrata(0.65, 0.82, 1.35, 6, 4.1), mat: this.mats.cliffB },
      { geo: mkStrata(0.48, 0.6, 1.0, 5, 8.7), mat: this.mats.cliffC },
    ];
    const dummy = new THREE.Object3D();
    const buckets = [[], [], []];
    for (const p of positions) buckets[p.layer].push(p);
    this.cliffMeshes = [];
    for (let li = 0; li < layers.length; li++) {
      const list = buckets[li];
      if (!list.length) continue;
      const mesh = new THREE.InstancedMesh(layers[li].geo, layers[li].mat, list.length);
      list.forEach((p, i) => {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, p.rot, 0);
        dummy.scale.set(p.sx, p.sy, p.sz);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.cliffMeshes.push(mesh);
    }
    // scattered cliff-shard rubble on the steep crag slopes
    const rubbleN = window.innerWidth < 760 ? 62 : 96;
    const rubbleGeo = new THREE.DodecahedronGeometry(0.52, 0);
    const rubble = new THREE.InstancedMesh(rubbleGeo, this.mats.cliffB, rubbleN);
    for (let i = 0; i < rubbleN; i++) {
      const c = crags[i % Math.max(1, crags.length)];
      const x = c ? c.x + (rnd() - 0.5) * 3.2 : 25 + (rnd() - 0.5) * 12;
      const z = c ? c.z + (rnd() - 0.5) * 3.2 : -24 + (rnd() - 0.5) * 12;
      const s = 0.55 + rnd() * 1.1;
      dummy.position.set(x, groundHeight(x, z) + 0.12 * s, z);
      dummy.rotation.set(rnd() * 0.6, rnd() * 6.28, rnd() * 0.6);
      dummy.scale.set(s, s * (0.55 + rnd() * 0.5), s);
      dummy.updateMatrix();
      rubble.setMatrixAt(i, dummy.matrix);
    }
    rubble.instanceMatrix.needsUpdate = true;
    rubble.castShadow = true; rubble.receiveShadow = true; rubble.frustumCulled = false;
    this.scene.add(rubble);
  }

  initMeadowTufts() {
    const tuftGeo = new THREE.ConeGeometry(0.2, 0.52, 4);
    tuftGeo.translate(0, 0.26, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0x5f7c42, roughness: 0.98, flatShading: true });
    this.tuftMat = mat;
    const n = window.innerWidth < 760 ? 280 : 440;
    const mesh = new THREE.InstancedMesh(tuftGeo, mat, n);
    const dummy = new THREE.Object3D();
    let seed = 4471;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const clusters = [
      [-58, 46], [64, 10], [6, -64], [-6, 0], [7, 3], [-26, 7],
      [-40, 34], [-72, 28], [48, 20], [80, 22], [14, -50], [22, -80],
      [-28, 60], [-74, 60], [44, -8], [76, -28], [-14, -26], [28, 34],
      [-30, -64], [46, 54], [-88, 4], [2, 86],
    ];
    let placed = 0, tries = 0;
    while (placed < n && tries < n * 12) {
      tries++;
      const cl = clusters[Math.floor(rnd() * clusters.length)];
      const a = rnd() * 6.28, rad = 1.2 + rnd() * 5.5;
      const x = cl[0] + Math.cos(a) * rad, z = cl[1] + Math.sin(a) * rad;
      if (isWaterAt(x, z) || Math.abs(x - riverX(z)) < 2.7 || heightAt(x, z) < 0.5) continue;
      const s = 0.7 + rnd() * 0.85;
      dummy.position.set(x, groundHeight(x, z), z);
      dummy.rotation.set(0, rnd() * 6.28, 0);
      dummy.scale.set(s * (0.8 + rnd() * 0.4), s, s * (0.8 + rnd() * 0.4));
      dummy.updateMatrix();
      mesh.setMatrixAt(placed++, dummy.matrix);
    }
    mesh.count = placed;
    mesh.receiveShadow = true; mesh.castShadow = false; mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.tuftMesh = mesh;
  }

  buildWater() {
    const mobile = window.innerWidth < 760;
    const width = 14, len = 2 * WORLD_RADIUS * 1.29, segs = mobile ? 140 : 200;
    const geo = new THREE.PlaneGeometry(width, len, 8, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const depths = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      const x = pos.getX(i) + riverX(z);
      pos.setX(i, x);
      pos.setY(i, WATER_Y);
      depths[i] = Math.max(0, Math.min(2.6, WATER_Y - heightAt(x, z)));
    }
    geo.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));
    geo.computeVertexNormals();
    this.waterMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uFrozen: { value: 0 },
        uOpacity: { value: 0.88 },
        uShallow: { value: new THREE.Color(0x6fa6aa) },
        uDeep: { value: new THREE.Color(0x1d4e59) },
        uFoam: { value: new THREE.Color(0xdff0f2) },
      },
      vertexShader: `attribute float aDepth;
uniform float uTime;
varying float vDepth;
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vDepth = aDepth;
  vec3 p = position;
  float ripple = sin(p.z * 0.55 + uTime * 0.9 + p.x * 0.4) * 0.025;
  p.y += ripple * clamp(aDepth, 0.0, 1.0);
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`,
      fragmentShader: `uniform float uTime;
uniform float uFrozen;
uniform float uOpacity;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uFoam;
varying float vDepth;
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  float depth = clamp(vDepth / 1.6, 0.0, 1.0);
  float flow = sin(vWorld.x * 1.4 + vWorld.z * 0.55 - uTime * 1.25) * 0.5
             + sin(vWorld.x * 0.55 - vWorld.z * 1.7 + uTime * 0.75) * 0.35 + 0.5;
  vec3 col = mix(uShallow, uDeep, smoothstep(0.05, 0.95, depth));
  col += vec3(0.06, 0.1, 0.1) * flow * (0.2 + depth * 0.5);
  float edgeFoam = smoothstep(0.34, 0.0, vDepth) * (0.55 + 0.45 * sin(vWorld.z * 2.4 + vWorld.x * 1.8 + uTime * 1.7));
  float foamLine = smoothstep(0.72, 0.94, sin(vWorld.z * 1.35 - uTime * 1.05 + sin(vWorld.x * 1.1) * 1.2) * 0.5 + 0.5)
                 * smoothstep(0.36, 0.08, depth);
  float foam = clamp(edgeFoam * 0.8 + foamLine * 0.4, 0.0, 1.0);
  col = mix(col, uFoam, foam * (1.0 - uFrozen));
  col = mix(col, vec3(0.72, 0.82, 0.88), uFrozen * 0.65);
  float alpha = mix(0.72, 0.92, depth) * uOpacity;
  if (uFrozen > 0.5) alpha = 0.58;
  gl_FragColor = vec4(col, alpha);
}`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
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
    const mobile = window.innerWidth < 760;
    // outer ring of framing woodland: layered pines, broadleaf crowns and pale birches
    const count = mobile ? 66 : 104;
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 2.2, 5); trunkGeo.translate(0, 1.1, 0);
    const coneGeo = new THREE.ConeGeometry(1.25, 2.3, 6);
    const coneGeo2 = new THREE.ConeGeometry(0.9, 1.9, 6);
    const coneGeo3 = new THREE.ConeGeometry(0.64, 1.5, 6);
    const blobGeo = new THREE.IcosahedronGeometry(1.05, 0);
    const blobGeo2 = new THREE.IcosahedronGeometry(0.78, 0);
    const birchTrunk = new THREE.CylinderGeometry(0.09, 0.15, 3.0, 5); birchTrunk.translate(0, 1.5, 0);
    const pineTrunks = new THREE.InstancedMesh(trunkGeo, this.mats.woodDark, count);
    const pineA = new THREE.InstancedMesh(coneGeo, this.foliage.pineA, count);
    const pineB = new THREE.InstancedMesh(coneGeo2, this.foliage.pineB, count);
    const pineC = new THREE.InstancedMesh(coneGeo3, this.foliage.pineC, count);
    const oakTrunks = new THREE.InstancedMesh(trunkGeo, this.mats.woodDark, count);
    const oakA = new THREE.InstancedMesh(blobGeo, this.foliage.oakA, count);
    const oakB = new THREE.InstancedMesh(blobGeo2, this.foliage.oakB, count * 2);
    const birchTrunks = new THREE.InstancedMesh(birchTrunk, this.birchBarkMat, count);
    const birchA = new THREE.InstancedMesh(blobGeo2, this.foliage.birchA, count * 2);
    const rockGeo = new THREE.DodecahedronGeometry(0.75, 0);
    const rocks = new THREE.InstancedMesh(rockGeo, this.mats.cliffB, mobile ? 64 : 100);
    const dummy = new THREE.Object3D();
    let pi = 0, oi = 0, bi = 0;
    for (let i = 0; i < count * 2; i++) {
      let a, rad, x, z, tries = 0;
      do {
        a = rnd() * Math.PI * 2;
        rad = WORLD_RADIUS * 0.93 + rnd() * WORLD_RADIUS * 0.26;
        x = Math.cos(a) * rad; z = Math.sin(a) * rad; tries++;
      } while (tries < 20 && (isWaterAt(x, z) || Math.hypot(x, z) < WORLD_RADIUS * 0.93));
      const s = 1.0 + rnd() * 0.9;
      const gy = groundHeight(x, z);
      const kind = rnd();
      if (kind < 0.56) {
        if (pi >= count) continue;
        dummy.position.set(x, gy, z); dummy.rotation.set(0, rnd() * 6.28, 0); dummy.scale.set(s, s, s); dummy.updateMatrix(); pineTrunks.setMatrixAt(pi, dummy.matrix);
        dummy.position.set(x, gy + 2.25 * s, z); dummy.scale.set(s * (0.92 + rnd() * 0.2), s, s * (0.92 + rnd() * 0.2)); dummy.updateMatrix(); pineA.setMatrixAt(pi, dummy.matrix);
        dummy.position.set(x, gy + 3.55 * s, z); dummy.rotation.y = rnd() * 6.28; dummy.scale.set(s * 0.86, s * 0.92, s * 0.86); dummy.updateMatrix(); pineB.setMatrixAt(pi, dummy.matrix);
        dummy.position.set(x, gy + 4.65 * s, z); dummy.rotation.y = rnd() * 6.28; dummy.scale.set(s * 0.78, s * 0.88, s * 0.78); dummy.updateMatrix(); pineC.setMatrixAt(pi, dummy.matrix);
        pi++;
      } else if (kind < 0.83) {
        if (oi >= count) continue;
        dummy.position.set(x, gy, z); dummy.rotation.set(0, rnd() * 6.28, 0); dummy.scale.set(s * 1.1, s * 0.86, s * 1.1); dummy.updateMatrix(); oakTrunks.setMatrixAt(oi, dummy.matrix);
        dummy.position.set(x, gy + 3.05 * s, z); dummy.rotation.set(0, rnd() * 6.28, 0); dummy.scale.set(s * 1.55, s * 1.28, s * 1.55); dummy.updateMatrix(); oakA.setMatrixAt(oi, dummy.matrix);
        dummy.position.set(x - 0.72 * s, gy + 2.45 * s, z + 0.25 * s); dummy.rotation.set(0, rnd() * 6.28, 0); dummy.scale.set(s * 0.95, s * 0.85, s * 0.95); dummy.updateMatrix(); oakB.setMatrixAt(oi * 2, dummy.matrix);
        dummy.position.set(x + 0.62 * s, gy + 2.62 * s, z - 0.34 * s); dummy.rotation.set(0, rnd() * 6.28, 0); dummy.scale.set(s * 0.88, s * 0.78, s * 0.88); dummy.updateMatrix(); oakB.setMatrixAt(oi * 2 + 1, dummy.matrix);
        oi++;
      } else {
        if (bi >= count) continue;
        dummy.position.set(x, gy, z); dummy.rotation.set(0, rnd() * 6.28, 0); dummy.scale.set(s * 0.9, s, s * 0.9); dummy.updateMatrix(); birchTrunks.setMatrixAt(bi, dummy.matrix);
        dummy.position.set(x, gy + 3.2 * s, z); dummy.rotation.set(0, rnd() * 6.28, 0); dummy.scale.set(s * 1.0, s * 1.08, s * 1.0); dummy.updateMatrix(); birchA.setMatrixAt(bi * 2, dummy.matrix);
        dummy.position.set(x + 0.32 * s, gy + 2.6 * s, z - 0.28 * s); dummy.rotation.set(0, rnd() * 6.28, 0); dummy.scale.set(s * 0.68, s * 0.74, s * 0.68); dummy.updateMatrix(); birchA.setMatrixAt(bi * 2 + 1, dummy.matrix);
        bi++;
      }
    }
    const setCount = (mesh, n) => { mesh.count = n; mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; this.scene.add(mesh); };
    setCount(pineTrunks, pi); setCount(pineA, pi); setCount(pineB, pi); setCount(pineC, pi);
    setCount(oakTrunks, oi); setCount(oakA, oi); setCount(oakB, oi * 2);
    setCount(birchTrunks, bi); setCount(birchA, bi * 2);
    // scattered valley boulders with a few mossy capstones
    const rockN = rocks.count;
    for (let i = 0; i < rockN; i++) {
      let a, rad, x, z, tries = 0;
      do {
        a = rnd() * 6.28; rad = 6 + rnd() * (WORLD_LIMIT - 8); x = Math.cos(a) * rad; z = Math.sin(a) * rad; tries++;
      } while (tries < 30 && (isWaterAt(x, z) || Math.hypot(x, z) > WORLD_LIMIT || Math.abs(x - riverX(z)) < 3.4));
      const s = 0.45 + rnd() * 1.25;
      dummy.position.set(x, groundHeight(x, z) + 0.15, z); dummy.rotation.set(rnd(), rnd() * 6.28, rnd()); dummy.scale.set(s, s * (0.6 + rnd() * 0.5), s); dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
    }
    rocks.castShadow = true; rocks.receiveShadow = true; rocks.frustumCulled = false;
    this.scene.add(rocks);
  }

  buildInstancedResources() {
    const sim = this.sim;
    this.resIndex = {};
    for (const n of sim.resources) (this.resIndex[n.kind] || (this.resIndex[n.kind] = [])).push(n);
    this.resInstances = {};
    const speciesOf = (n, i) => {
      const h = Math.abs(Math.sin(((n.id || i) + 1) * 12.9898 + (n.phase || 0) * 78.233) * 43758.5453) % 1;
      return h < 0.42 ? 0 : h < 0.76 ? 1 : 2;
    };
    const makeTreeSpecies = (list) => {
      const groups = [];
      const split = [[], [], []];
      list.forEach((n, i) => split[speciesOf(n, i)].push(i));
      // 0 — layered pine
      if (split[0].length) {
        const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.25, 2.2, 5).translate(0, 1.1, 0), this.mats.woodDark, split[0].length);
        const mkCone = (r, h, y) => new THREE.InstancedMesh(new THREE.ConeGeometry(r, h, 6).translate(0, y, 0), this.foliage.pineA, split[0].length);
        const a = mkCone(1.2, 2.2, 2.35); a.material = this.foliage.pineA;
        const b = mkCone(0.92, 1.85, 3.55); b.material = this.foliage.pineB;
        const c = mkCone(0.66, 1.5, 4.55); c.material = this.foliage.pineC;
        const layers = [a, b, c];
        for (const m of [trunk, ...layers]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; this.scene.add(m); }
        groups.push({ kind: 0, indices: split[0], trunk, layers, scale: [1.0, 0.94, 0.78] });
      }
      // 1 — broadleaf oak
      if (split[1].length) {
        const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.36, 2.0, 5).translate(0, 1.0, 0), this.mats.woodDark, split[1].length);
        const mainGeo = new THREE.IcosahedronGeometry(1.35, 0).translate(0, 3.12, 0); mainGeo.scale(1, 0.86, 1);
        const sideGeo = new THREE.IcosahedronGeometry(0.92, 0).translate(-0.78, 2.5, 0.22);
        const main = new THREE.InstancedMesh(mainGeo, this.foliage.oakA, split[1].length);
        const side = new THREE.InstancedMesh(sideGeo, this.foliage.oakB, split[1].length);
        for (const m of [trunk, main, side]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; this.scene.add(m); }
        groups.push({ kind: 1, indices: split[1], trunk, layers: [main, side], scale: [1.0, 0.84] });
      }
      // 2 — pale birch
      if (split[2].length) {
        const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.16, 3.0, 5).translate(0, 1.5, 0), this.birchBarkMat, split[2].length);
        const mainGeo = new THREE.IcosahedronGeometry(0.98, 0).translate(0, 3.2, 0); mainGeo.scale(1, 1.08, 1);
        const sideGeo = new THREE.IcosahedronGeometry(0.64, 0).translate(0.42, 2.62, -0.28);
        const main = new THREE.InstancedMesh(mainGeo, this.foliage.birchA, split[2].length);
        const side = new THREE.InstancedMesh(sideGeo, this.foliage.birchB, split[2].length);
        for (const m of [trunk, main, side]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; this.scene.add(m); }
        groups.push({ kind: 2, indices: split[2], trunk, layers: [main, side], scale: [1.0, 0.82] });
      }
      return groups;
    };
    const configs = {
      tree: (list) => {
        this.resInstances.tree = { groups: makeTreeSpecies(list), list };
      },
      berry: (list) => {
        const bush = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.62, 1), new THREE.MeshStandardMaterial({ color: 0x3f6038, roughness: 0.92, flatShading: true }), list.length);
        const bush2 = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.42, 1), new THREE.MeshStandardMaterial({ color: 0x4d6d3f, roughness: 0.92, flatShading: true }), list.length);
        const berry = new THREE.InstancedMesh(new THREE.SphereGeometry(0.08, 5, 4), new THREE.MeshStandardMaterial({ color: 0xa52e3d, roughness: 0.6 }), list.length * 4);
        bush.castShadow = true; bush.frustumCulled = false; bush2.castShadow = true; bush2.frustumCulled = false; berry.frustumCulled = false;
        this.scene.add(bush, bush2, berry);
        this.resInstances.berry = { bush, bush2, berry };
      },
      stone: (list) => {
        const m = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.64, 0), this.mats.stone, list.length);
        const chips = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.3, 0), this.mats.stoneDark, list.length * 2);
        m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; chips.castShadow = true; chips.receiveShadow = true; chips.frustumCulled = false;
        this.scene.add(m, chips);
        this.resInstances.stone = { main: m, chips };
      },
      iron: (list) => {
        const oreMat = new THREE.MeshStandardMaterial({ color: 0x4c4339, roughness: 0.62, metalness: 0.35, emissive: 0x32160a, emissiveIntensity: 0.25, flatShading: true });
        const m = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.62, 0), oreMat, list.length);
        const nuggets = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.22, 0), this.mats.iron, list.length * 3);
        m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; nuggets.castShadow = true; nuggets.frustumCulled = false;
        this.scene.add(m, nuggets);
        this.resInstances.iron = { main: m, nuggets };
      },
      clay: (list) => {
        const moundGeo = new THREE.SphereGeometry(0.62, 7, 4, 0, Math.PI * 2, 0, Math.PI * 0.5);
        const m = new THREE.InstancedMesh(moundGeo, this.mats.clay, list.length);
        const wet = new THREE.InstancedMesh(new THREE.SphereGeometry(0.32, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.5), new THREE.MeshStandardMaterial({ color: 0x7d5e4a, roughness: 0.55, metalness: 0.05 }), list.length);
        m.receiveShadow = true; m.castShadow = true; m.frustumCulled = false; wet.receiveShadow = true; wet.frustumCulled = false;
        this.scene.add(m, wet);
        this.resInstances.clay = { main: m, wet };
      },
      grain: (list) => {
        const m = new THREE.InstancedMesh(new THREE.ConeGeometry(0.36, 0.9, 5).translate(0, 0.45, 0), this.mats.grain, list.length * 3);
        m.receiveShadow = true; m.castShadow = true; m.frustumCulled = false; this.scene.add(m);
        this.resInstances.grain = m;
      },
    };
    for (const kind of Object.keys(this.resIndex)) if (configs[kind]) configs[kind](this.resIndex[kind]);
    this.updateResourceInstances();
  }

  updateResourceInstances() {
    const dummy = new THREE.Object3D();
    for (const kind of Object.keys(this.resIndex)) {
      const list = this.resIndex[kind];
      if (kind === 'tree' && this.resInstances.tree) {
        const groups = this.resInstances.tree.groups;
        for (const group of groups) {
          group.indices.forEach((nodeIdx, slot) => {
            const n = list[nodeIdx];
            const s = n.scale || 1;
            const alive = n.alive;
            const frac = alive ? Math.max(0.35, Math.min(1, n.amount / n.max)) : 0.28;
            const hgt = alive ? (0.68 + frac * 0.48) : 0.52;
            const sw = s * (alive ? (0.82 + frac * 0.24) : 0.68);
            dummy.position.set(n.x, n.y, n.z);
            dummy.rotation.set(0, n.phase + (alive ? 0 : 1.3), 0);
            dummy.scale.set(sw, s * hgt, sw);
            dummy.updateMatrix();
            group.trunk.setMatrixAt(slot, dummy.matrix);
            if (alive) {
              group.layers.forEach((layer, li) => {
                dummy.position.set(n.x, n.y, n.z);
                dummy.rotation.set(0, n.phase + li * 0.5, 0);
                const ls = sw * group.scale[li] * (0.78 + frac * 0.3);
                dummy.scale.set(ls, s * hgt * (0.84 + frac * 0.24), ls);
                dummy.updateMatrix();
                layer.setMatrixAt(slot, dummy.matrix);
              });
            } else {
              group.layers.forEach((layer) => {
                dummy.position.set(n.x, n.y - 30, n.z);
                dummy.scale.set(0, 0, 0);
                dummy.updateMatrix();
                layer.setMatrixAt(slot, dummy.matrix);
              });
            }
          });
          group.trunk.instanceMatrix.needsUpdate = true;
          for (const layer of group.layers) layer.instanceMatrix.needsUpdate = true;
        }
      } else if (kind === 'berry' && this.resInstances.berry) {
        const { bush, bush2, berry } = this.resInstances.berry;
        list.forEach((n, i) => {
          const alive = n.alive; const frac = alive ? clamp01(n.amount / n.max) : 0;
          dummy.position.set(n.x, n.y + 0.3 * (0.6 + frac * 0.5), n.z); dummy.rotation.set(0, n.phase, 0); dummy.scale.set((0.72 + frac * 0.42), (alive ? 0.76 + frac * 0.36 : 0.2), (0.72 + frac * 0.42)); dummy.updateMatrix(); bush.setMatrixAt(i, dummy.matrix);
          dummy.position.set(n.x + Math.cos(n.phase) * 0.42, n.y + 0.24 * (0.6 + frac * 0.4), n.z + Math.sin(n.phase) * 0.42); dummy.scale.set((alive ? 0.65 + frac * 0.35 : 0.15), (alive ? 0.68 + frac * 0.3 : 0.15), (0.65 + frac * 0.35)); dummy.updateMatrix(); bush2.setMatrixAt(i, dummy.matrix);
          for (let k = 0; k < 4; k++) {
            const idx = i * 4 + k;
            if (alive && k < Math.ceil(frac * 4)) {
              const a = n.phase + k * 1.57;
              dummy.position.set(n.x + Math.cos(a) * 0.44, n.y + 0.5 + (k % 2) * 0.2, n.z + Math.sin(a) * 0.44);
              dummy.scale.setScalar(1); dummy.rotation.set(0, 0, 0);
            } else { dummy.position.set(n.x, n.y - 30, n.z); dummy.scale.setScalar(0); }
            dummy.updateMatrix(); berry.setMatrixAt(idx, dummy.matrix);
          }
        });
        bush.instanceMatrix.needsUpdate = true; bush2.instanceMatrix.needsUpdate = true; berry.instanceMatrix.needsUpdate = true;
      } else if (kind === 'stone' && this.resInstances.stone) {
        const { main, chips } = this.resInstances.stone;
        list.forEach((n, i) => {
          if (!n.alive) {
            dummy.position.set(n.x, n.y - 40, n.z); dummy.scale.setScalar(0.001); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); main.setMatrixAt(i, dummy.matrix);
            for (let k = 0; k < 2; k++) { chips.setMatrixAt(i * 2 + k, dummy.matrix); }
            return;
          }
          const frac = Math.min(1, n.amount / n.max);
          dummy.position.set(n.x, n.y + 0.28 * (0.55 + frac * 0.45), n.z); dummy.rotation.set(0, n.phase, 0);
          dummy.scale.setScalar((n.scale || 1) * (0.66 + frac * 0.42)); dummy.updateMatrix(); main.setMatrixAt(i, dummy.matrix);
          for (let k = 0; k < 2; k++) {
            const a = n.phase + k * 2.4;
            dummy.position.set(n.x + Math.cos(a) * 0.68, n.y + 0.12, n.z + Math.sin(a) * 0.68);
            dummy.rotation.set(0.3, a, 0.2);
            dummy.scale.setScalar((n.scale || 1) * (0.6 + frac * 0.4) * (k ? 0.85 : 1.1)); dummy.updateMatrix(); chips.setMatrixAt(i * 2 + k, dummy.matrix);
          }
        });
        main.instanceMatrix.needsUpdate = true; chips.instanceMatrix.needsUpdate = true;
      } else if (kind === 'iron' && this.resInstances.iron) {
        const { main, nuggets } = this.resInstances.iron;
        list.forEach((n, i) => {
          if (!n.alive) {
            dummy.position.set(n.x, n.y - 40, n.z); dummy.scale.setScalar(0.001); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); main.setMatrixAt(i, dummy.matrix);
            for (let k = 0; k < 3; k++) nuggets.setMatrixAt(i * 3 + k, dummy.matrix);
            return;
          }
          const frac = Math.min(1, n.amount / n.max);
          dummy.position.set(n.x, n.y + 0.3 * (0.55 + frac * 0.45), n.z); dummy.rotation.set(0, n.phase, 0);
          dummy.scale.setScalar((n.scale || 1) * (0.68 + frac * 0.4)); dummy.updateMatrix(); main.setMatrixAt(i, dummy.matrix);
          for (let k = 0; k < 3; k++) {
            const a = n.phase + k * 2.1;
            dummy.position.set(n.x + Math.cos(a) * 0.42, n.y + 0.32 + (k % 2) * 0.18, n.z + Math.sin(a) * 0.42);
            dummy.rotation.set(a, a * 0.7, 0.4);
            dummy.scale.setScalar((n.scale || 1) * (0.55 + frac * 0.35)); dummy.updateMatrix(); nuggets.setMatrixAt(i * 3 + k, dummy.matrix);
          }
        });
        main.instanceMatrix.needsUpdate = true; nuggets.instanceMatrix.needsUpdate = true;
      } else if (kind === 'clay' && this.resInstances.clay) {
        const { main, wet } = this.resInstances.clay;
        list.forEach((n, i) => {
          if (!n.alive) {
            dummy.position.set(n.x, n.y - 40, n.z); dummy.scale.setScalar(0.001); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); main.setMatrixAt(i, dummy.matrix); wet.setMatrixAt(i, dummy.matrix); return;
          }
          const frac = Math.min(1, n.amount / n.max);
          dummy.position.set(n.x, n.y + 0.02, n.z); dummy.rotation.set(0, n.phase, 0);
          dummy.scale.set((n.scale || 1) * (0.8 + frac * 0.35), (n.scale || 1) * (0.34 + frac * 0.22), (n.scale || 1) * (0.8 + frac * 0.35)); dummy.updateMatrix(); main.setMatrixAt(i, dummy.matrix);
          dummy.position.set(n.x + Math.cos(n.phase) * 0.2, n.y + 0.06, n.z + Math.sin(n.phase) * 0.2);
          dummy.scale.set((n.scale || 1) * 0.62, (n.scale || 1) * 0.25, (n.scale || 1) * 0.62); dummy.updateMatrix(); wet.setMatrixAt(i, dummy.matrix);
        });
        main.instanceMatrix.needsUpdate = true; wet.instanceMatrix.needsUpdate = true;
      } else if (kind === 'grain' && this.resInstances.grain) {
        const mesh = this.resInstances.grain;
        list.forEach((n, i) => {
          for (let k = 0; k < 3; k++) {
            const idx = i * 3 + k;
            if (!n.alive) { dummy.position.set(n.x, n.y - 40, n.z); dummy.scale.setScalar(0.001); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); mesh.setMatrixAt(idx, dummy.matrix); continue; }
            const frac = Math.min(1, n.amount / n.max);
            const a = n.phase + k * 2.09;
            const r = k === 0 ? 0 : 0.26;
            dummy.position.set(n.x + Math.cos(a) * r, n.y, n.z + Math.sin(a) * r);
            dummy.rotation.set(0.08 * Math.sin(a), a, 0.08 * Math.cos(a));
            const hh = (n.scale || 1) * (0.62 + frac * 0.42) * (k === 1 ? 0.86 : 1.05);
            dummy.scale.set((n.scale || 1) * (0.66 + frac * 0.3), hh, (n.scale || 1) * (0.66 + frac * 0.3));
            dummy.updateMatrix(); mesh.setMatrixAt(idx, dummy.matrix);
          }
        });
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  buildRunestones() {
    for (const r of this.sim.runestones) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, 0.35, 7), this.mats.stoneDark); base.position.y = 0.16; base.receiveShadow = true; g.add(base);
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.28, 3.3, 5), this.mats.stone); st.position.y = 1.85; st.rotation.y = r.phase; st.rotation.z = 0.035; st.castShadow = true; st.receiveShadow = true; g.add(st);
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
    const mobile = window.innerWidth < 760;
    // rain: slanted line streaks around the camera target
    const rainCount = mobile ? 260 : 460;
    const rainPos = new Float32Array(rainCount * 6);
    const rainDrops = new Float32Array(rainCount * 4);
    for (let i = 0; i < rainCount; i++) {
      rainDrops[i * 4] = (Math.random() - 0.5) * 48;
      rainDrops[i * 4 + 1] = Math.random() * 26;
      rainDrops[i * 4 + 2] = (Math.random() - 0.5) * 48;
      rainDrops[i * 4 + 3] = 0.7 + Math.random() * 0.6;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    const rainMat = new THREE.LineBasicMaterial({ color: 0xa8c2d6, transparent: true, opacity: 0.5, depthWrite: false });
    const rainLines = new THREE.LineSegments(rainGeo, rainMat);
    rainLines.frustumCulled = false; rainLines.visible = false;
    this.scene.add(rainLines);
    this.rain = { lines: rainLines, pos: rainPos, drops: rainDrops, count: rainCount, mat: rainMat };
    // snow: soft flakes with a texture, batched in one Points draw
    const snowCount = mobile ? 320 : 560;
    const snowPos = new Float32Array(snowCount * 3);
    for (let i = 0; i < snowCount; i++) { snowPos[i * 3] = (Math.random() - 0.5) * 46; snowPos[i * 3 + 1] = Math.random() * 24; snowPos[i * 3 + 2] = (Math.random() - 0.5) * 46; }
    const snowGeo = new THREE.BufferGeometry(); snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
    const snowMat = new THREE.PointsMaterial({
      color: 0xf4f8ff, size: mobile ? 2.0 : 2.5, map: this.snowTex, transparent: true, opacity: 0.9,
      depthWrite: false, sizeAttenuation: false, alphaTest: 0.01,
    });
    const snowPts = new THREE.Points(snowGeo, snowMat); snowPts.frustumCulled = false; snowPts.visible = false; this.scene.add(snowPts);
    this.snow = { pts: snowPts, pos: snowPos, count: snowCount, mat: snowMat, speeds: new Float32Array(snowCount).map(() => 0.7 + Math.random() * 0.6) };
  }

  initMist() {
    const mobile = window.innerWidth < 760;
    const count = mobile ? 7 : 12;
    const sprites = [];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.mistTex, color: 0xdfe8f0, transparent: true, opacity: 0, depthWrite: false, depthTest: true });
      const sp = new THREE.Sprite(mat);
      sp.renderOrder = 2; sp.visible = false;
      this.scene.add(sp);
      sprites.push({
        sprite: sp, mat,
        x: (Math.random() - 0.5) * 64, z: (Math.random() - 0.5) * 64,
        phase: Math.random() * 6.28, speed: 0.12 + Math.random() * 0.24,
        wind: 0.16 + Math.random() * 0.24, scale: (mobile ? 8.5 : 10) + Math.random() * 7,
        height: 1.1 + Math.random() * 1.8, strength: 0.72 + Math.random() * 0.4,
      });
    }
    this.mistSystem = { sprites, placed: false };
  }

  initFogLayers() {
    // Layered volumetric fog sheets: scrolling noise planes at several heights
    // that give ground-hugging depth without the cost of raymarched fog on phones.
    const mobile = window.innerWidth < 760;
    const count = mobile ? 3 : 4;
    this.fogLayers = [];
    const geo = new THREE.PlaneGeometry(150, 150, 1, 1);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(0xdfe8f0) },
          uOpacity: { value: 0 },
          uSeed: { value: i * 3.17 + 0.73 },
          uScroll: { value: 0.05 + i * 0.016 },
          uDensity: { value: 0.5 + i * 0.07 },
        },
        vertexShader: `varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
        fragmentShader: `precision mediump float;
uniform float uTime;
uniform vec3 uColor;
uniform float uOpacity;
uniform float uSeed;
uniform float uScroll;
uniform float uDensity;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm2(vec2 p) {
  return noise(p) * 0.58 + noise(p * 2.03 + vec2(11.7, 4.1)) * 0.27 + noise(p * 4.11 + vec2(2.3, 8.9)) * 0.15;
}
void main() {
  vec2 p = vUv * 5.4;
  float t = uTime * uScroll;
  float n = fbm2(p + vec2(t * 0.45, -t * 0.22) + uSeed);
  n = fbm2(p * 1.55 + vec2(n * 1.25 - t * 0.3, n * 0.85 + t * 0.16) + uSeed * 1.7);
  float edge = 1.0 - smoothstep(0.16, 0.5, length(vUv - 0.5));
  float a = smoothstep(1.0 - uDensity, 1.0, n) * edge * uOpacity;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor, a);
}`,
        transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      mesh.visible = false;
      this.scene.add(mesh);
      this.fogLayers.push({ mesh, mat, height: 2.4 + i * 3.2, sway: 0.5 + i * 0.32, phase: i * 1.9 });
    }
  }

  makeParticleField(count, tex, blending) {
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const alphas = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: tex }, uPixelScale: { value: this.pixelsPerUnit || 30 } },
      vertexShader: `attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
uniform float uPixelScale;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(260.0, aSize * uPixelScale);
  vAlpha = aAlpha;
  vColor = aColor;
}`,
      fragmentShader: `uniform sampler2D uMap;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec4 t = texture2D(uMap, gl_PointCoord);
  if (t.a < 0.01) discard;
  gl_FragColor = vec4(t.rgb * vColor, t.a * vAlpha);
}`,
      transparent: true, depthWrite: false, depthTest: true, blending,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false; pts.visible = false; pts.renderOrder = 2;
    this.scene.add(pts);
    const particles = [];
    for (let i = 0; i < count; i++) particles.push({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, size0: 0.2, size1: 1, alpha: 0.5, seed: Math.random() * 6.28 });
    return { pts, geo, mat, count, positions, sizes, alphas, colors, particles, cursor: 0 };
  }

  initParticles() {
    const mobile = window.innerWidth < 760;
    this.smokeSystem = this.makeParticleField(mobile ? 42 : 74, this.smokeTex, THREE.NormalBlending);
    this.emberSystem = this.makeParticleField(mobile ? 48 : 84, this.sparkTex, THREE.AdditiveBlending);
    this.sparkSystem = this.makeParticleField(mobile ? 22 : 40, this.sparkTex, THREE.AdditiveBlending);
  }

  initAtmosphereEmitters() {
    const mobile = window.innerWidth < 760;
    const count = mobile ? 8 : 14;
    const sprites = [];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.mistTex, color: 0xcfd8dd, transparent: true, opacity: 0, depthWrite: false, depthTest: true });
      const sp = new THREE.Sprite(mat);
      sp.renderOrder = 2; sp.visible = false;
      this.scene.add(sp);
      sprites.push({
        sprite: sp, mat, z: 0, lateral: (Math.random() - 0.5) * 7.5,
        phase: Math.random() * 6.28, speed: 0.55 + Math.random() * 0.55,
        scale: 8 + Math.random() * 7, height: 0.45 + Math.random() * 0.35,
        strength: 0.7 + Math.random() * 0.45,
      });
    }
    this.riverFog = { sprites, placed: false };
    this.hearthEmberSystem = this.makeParticleField(mobile ? 18 : 32, this.sparkTex, THREE.AdditiveBlending);
  }

  initAO() {
    if (!this.renderer || !this.renderer.capabilities || !this.renderer.capabilities.isWebGL2) {
      this.aoEnabled = false;
      return;
    }
    this.aoDepthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking });
    this.aoQuadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.aoQuadMat = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: null },
        uTexel: { value: new THREE.Vector2(1 / 256, 1 / 256) },
        uRadius: { value: 4.0 },
        uStrength: { value: 0.55 },
        uBias: { value: 0.0018 },
        uRange: { value: 0.022 },
      },
      vertexShader: `varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`,
      fragmentShader: `uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform float uRadius;
uniform float uStrength;
uniform float uBias;
uniform float uRange;
varying vec2 vUv;
void main() {
  float depth = texture2D(tDepth, vUv).x;
  if (depth >= 0.9995) { gl_FragColor = vec4(0.0); return; }
  float occ = 0.0;
  const float stepA = 0.785398;
  for (int i = 0; i < 8; i++) {
    float a = stepA * float(i);
    vec2 dir = vec2(cos(a), sin(a));
    float d1 = texture2D(tDepth, vUv + dir * uTexel * uRadius).x;
    float diff1 = depth - d1;
    if (diff1 > uBias) occ += smoothstep(uBias, uRange, diff1);
    vec2 dir2 = vec2(-dir.y, dir.x);
    float d2 = texture2D(tDepth, vUv + dir2 * uTexel * uRadius * 1.9).x;
    float diff2 = depth - d2;
    if (diff2 > uBias) occ += smoothstep(uBias, uRange, diff2) * 0.6;
  }
  float ao = clamp(occ / 10.4, 0.0, 1.0);
  gl_FragColor = vec4(0.0, 0.0, 0.0, ao * uStrength);
}`,
      transparent: true, depthTest: false, depthWrite: false,
    });
    this.aoQuadScene = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.aoQuadMat);
    quad.frustumCulled = false;
    this.aoQuadScene.add(quad);
    this.resizeAOTarget();
  }

  resizeAOTarget() {
    if (!this.aoEnabled) return;
    if (this.aoTarget) {
      if (this.aoTarget.depthTexture) this.aoTarget.depthTexture.dispose();
      this.aoTarget.dispose();
      this.aoTarget = null;
    }
    const scale = this.aoTargetScale;
    const w = Math.max(96, Math.floor(window.innerWidth * scale));
    const h = Math.max(96, Math.floor(window.innerHeight * scale));
    const target = new THREE.WebGLRenderTarget(w, h, {
      depthBuffer: true, stencilBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    });
    const depthTexture = new THREE.DepthTexture(w, h);
    depthTexture.type = THREE.UnsignedIntType;
    depthTexture.format = THREE.DepthFormat;
    depthTexture.minFilter = THREE.NearestFilter;
    depthTexture.magFilter = THREE.NearestFilter;
    target.depthTexture = depthTexture;
    this.aoTarget = target;
    this.aoTargetSize = { w, h };
    if (this.aoQuadMat) {
      this.aoQuadMat.uniforms.tDepth.value = depthTexture;
      this.aoQuadMat.uniforms.uTexel.value.set(1 / w, 1 / h);
    }
  }

  syncAtmosphere(dt, env, tx, tz) {
    this.atmosphereTime += dt;
    const t = this.clock;
    // Drifting autumn fog along the low riverbed.
    if (this.riverFog) {
      const autumn = env.seasonIndex === 2 ? 0.52 : env.seasonIndex === 3 ? 0.17 : env.seasonIndex === 0 ? 0.14 : 0.08;
      const dawn = env.hour >= 4 && env.hour < 9 ? 0.08 : env.hour >= 18 && env.hour < 21 ? 0.05 : 0;
      const strength = Math.min(0.62, autumn + dawn);
      for (const m of this.riverFog.sprites) {
        if (!this.riverFog.placed) m.z = tz + (Math.random() - 0.5) * 72;
        m.z += m.speed * dt;
        if (m.z > tz + 48) m.z -= 96; else if (m.z < tz - 48) m.z += 96;
        m.z = clamp(m.z, -WORLD_RADIUS * 0.92, WORLD_RADIUS * 0.92);
        const x = riverX(m.z) + m.lateral + Math.sin(t * 0.12 + m.phase) * 1.2;
        const y = WATER_Y + m.height + Math.sin(t * 0.2 + m.phase) * 0.12;
        m.sprite.position.set(x, y, m.z);
        const sc = m.scale * (0.9 + Math.sin(t * 0.13 + m.phase) * 0.08);
        m.sprite.scale.set(sc, sc * 0.28, 1);
        m.mat.color.copy(this.gradeColor.mist);
        m.mat.opacity = Math.min(0.6, strength * m.strength * (0.68 + 0.32 * Math.sin(t * 0.17 + m.phase)));
        m.sprite.visible = m.mat.opacity > 0.012;
      }
      this.riverFog.placed = true;
    }
    // Lightweight floating campfire embers near active hearths.
    const S = this.hearthEmberSystem;
    if (!S) return;
    S.mat.uniforms.uPixelScale.value = this.pixelsPerUnit || 30;
    const hearths = [];
    for (const st of this.sim.structures) {
      if (!st.built) continue;
      if (st.type !== 'campfire' && st.type !== 'forge' && st.type !== 'kiln' && st.type !== 'keep' && st.type !== 'workshop') continue;
      if (Math.abs(st.x - tx) > 46 || Math.abs(st.z - tz) > 46) continue;
      hearths.push(st);
    }
    const spawnHearthEmber = (p) => {
      if (!hearths.length) return false;
      const h = hearths[Math.floor(Math.random() * hearths.length)];
      p.active = true;
      p.x = h.x + (Math.random() - 0.5) * 0.9;
      p.y = groundHeight(h.x, h.z) + 0.55 + Math.random() * 0.35;
      p.z = h.z + (Math.random() - 0.5) * 0.9;
      p.vx = (Math.random() - 0.5) * 0.24; p.vy = 0.22 + Math.random() * 0.42; p.vz = (Math.random() - 0.5) * 0.24;
      p.age = 0; p.life = 2.0 + Math.random() * 2.6;
      p.size0 = 0.055 + Math.random() * 0.06; p.size1 = p.size0 * 0.45;
      p.alpha = 0.85; p.seed = Math.random() * 6.28;
      return true;
    };
    let visibleCount = 0;
    for (let i = 0; i < S.count; i++) {
      const p = S.particles[i];
      if (!p.active && Math.random() < 0.16) spawnHearthEmber(p);
      if (!p.active) { S.alphas[i] = 0; S.positions[i * 3 + 1] = -60; continue; }
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        if (!spawnHearthEmber(p)) { S.alphas[i] = 0; S.positions[i * 3 + 1] = -60; continue; }
        p.age = 0;
      }
      const k = p.age / p.life;
      p.x += (p.vx + Math.sin(t * 1.5 + p.seed) * 0.16) * dt;
      p.y += p.vy * dt; p.vy *= (1 - 0.12 * dt);
      p.z += (p.vz + Math.cos(t * 1.3 + p.seed) * 0.14) * dt;
      const i3 = i * 3;
      S.positions[i3] = p.x; S.positions[i3 + 1] = p.y; S.positions[i3 + 2] = p.z;
      const fade = Math.sin(Math.min(1, k) * Math.PI);
      S.alphas[i] = p.alpha * fade;
      S.sizes[i] = p.size0 + (p.size1 - p.size0) * k;
      S.colors[i3] = 1.0; S.colors[i3 + 1] = 0.48 + (1 - k) * 0.35; S.colors[i3 + 2] = 0.12 + (1 - k) * 0.18;
      visibleCount++;
    }
    S.pts.visible = visibleCount > 0;
    S.geo.attributes.position.needsUpdate = true;
    S.geo.attributes.aSize.needsUpdate = true;
    S.geo.attributes.aAlpha.needsUpdate = true;
    S.geo.attributes.aColor.needsUpdate = true;
  }

  initLights() {
    this.hemi = new THREE.HemisphereLight(0xa8c1d6, 0x241d14, 0.55);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d2, 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(window.innerWidth < 760 ? 1024 : 2048, window.innerWidth < 760 ? 1024 : 2048);
    this.sun.shadow.camera.near = 1; this.sun.shadow.camera.far = 180;
    this.sun.shadow.bias = -0.0007;
    this.sun.shadow.normalBias = 0.045;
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

  addFireVisual(group, x, y, z, scale = 1, opts = {}) {
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.28 * scale, 0.9 * scale, 5), this.mats.fire);
    flame.position.set(x, y + 0.45 * scale, z); flame.userData.dynamic = true; flame.userData.ownedGeometry = true; group.add(flame);
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.15 * scale, 0.55 * scale, 5), this.mats.fireHot);
    core.position.set(x, y + 0.38 * scale, z); core.userData.dynamic = true; core.userData.ownedGeometry = true; group.add(core);
    const spriteMat = new THREE.SpriteMaterial({ map: this.glowTex, color: 0xff9844, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending });
    const glow = new THREE.Sprite(spriteMat);
    glow.scale.set(4.6 * scale, 4.6 * scale, 1); glow.position.set(x, y + 0.5, z); glow.userData.dynamic = true; group.add(glow);
    this.fireSources.push({ flame, core, glow, x, z, y, scale, phase: Math.random() * 6, sparks: !!opts.sparks, smoke: opts.smoke !== false, kind: opts.kind || 'fire' });
  }

  mergeStaticChildren(g) {
    const buckets = new Map();
    const removeNodes = [];
    const collect = (node, parentMat) => {
      for (const child of node.children) {
        if (child.userData.dynamic) continue;
        child.updateMatrix();
        const local = new THREE.Matrix4().multiplyMatrices(parentMat, child.matrix);
        if (child.isMesh && !child.isInstancedMesh && child.geometry && child.material && !Array.isArray(child.material)) {
          const key = child.material.uuid;
          let bucket = buckets.get(key);
          if (!bucket) { bucket = { material: child.material, cast: false, receive: true, pos: [], norm: [], uv: [] }; buckets.set(key, bucket); }
          if (child.castShadow) bucket.cast = true;
          const src = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
          src.applyMatrix4(local);
          const p = src.attributes.position, n = src.attributes.normal, u = src.attributes.uv;
          for (let i = 0; i < p.count; i++) bucket.pos.push(p.getX(i), p.getY(i), p.getZ(i));
          if (n && n.count === p.count) for (let i = 0; i < n.count; i++) bucket.norm.push(n.getX(i), n.getY(i), n.getZ(i));
          else for (let i = 0; i < p.count; i++) bucket.norm.push(0, 1, 0);
          if (u && u.count === p.count) for (let i = 0; i < u.count; i++) bucket.uv.push(u.getX(i), u.getY(i));
          else for (let i = 0; i < p.count; i++) bucket.uv.push(0, 0);
          src.dispose();
          child.geometry.dispose();
          removeNodes.push(child);
        } else if (child.children && child.children.length && !child.userData.dynamic) {
          collect(child, local);
        }
      }
    };
    g.updateMatrix();
    collect(g, new THREE.Matrix4());
    for (const m of removeNodes) if (m.parent) m.parent.remove(m);
    for (const bucket of buckets.values()) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(bucket.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(bucket.norm, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(bucket.uv, 2));
      const mesh = new THREE.Mesh(geo, bucket.material);
      mesh.castShadow = bucket.cast; mesh.receiveShadow = bucket.receive;
      mesh.userData.ownedGeometry = true;
      if (bucket.material.transparent) mesh.renderOrder = 2;
      g.add(mesh);
    }
  }

  rebuildStructure(st) {
    const old = this.structureViews.get(st.id);
    if (old) {
      old.group.traverse(o => { if (o.isMesh && o.userData.ownedGeometry && o.geometry) o.geometry.dispose(); });
      this.scene.remove(old.group);
    }
    this.fireSources = this.fireSources.filter(f => f.structId !== st.id);
    this.smokeSources = this.smokeSources.filter(s => s.structId !== st.id);
    const g = new THREE.Group();
    g.position.set(st.x, groundHeight(st.x, st.z), st.z);
    const clanMat = this.clanMats[st.clan] || this.clanMats.red;
    const era = this.sim.era || 0;
    const lvl = st.level || 1;
    const mobile = window.innerWidth < 760;
    g.userData.structId = st.id;
    const built = st.built;
    const p = st.progress || 0;
    const livestock = [];
    let ploughTeam = null;

    const addBox = (w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0, cast = true) => this.addBoxTo(g, w, h, d, mat, x, y, z, rx, ry, rz, cast);
    const addCyl = (rt, rb, h, mat, x, y, z, seg = 6, rx = 0, ry = 0, rz = 0, cast = true) => this.addCylTo(g, rt, rb, h, mat, x, y, z, seg, rx, ry, rz, cast);
    const addRod = (x1, y1, z1, x2, y2, z2, mat, r = 0.065, cast = true) => {
      const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1, len = Math.hypot(dx, dy, dz) || 0.01;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.82, r, len, 5), mat);
      m.userData.ownedGeometry = true;
      m.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
      m.castShadow = cast; m.receiveShadow = true;
      g.add(m); return m;
    };
    const addFireHere = (x, y, z, scale = 1, opts = {}) => {
      const before = this.fireSources.length;
      this.addFireVisual(g, x, y, z, scale, opts);
      for (let i = before; i < this.fireSources.length; i++) {
        this.fireSources[i].structId = st.id;
        this.fireSources[i].worldX = st.x + x; this.fireSources[i].worldZ = st.z + z;
        this.fireSources[i].worldY = groundHeight(st.x, st.z) + y;
      }
    };
    const addSmokeHere = (x, y, z, scale = 1, kind = 'chimney') => {
      this.smokeSources.push({
        x, y, z, scale, kind, structId: st.id, phase: Math.random() * 6.28,
        worldX: st.x + x, worldY: groundHeight(st.x, st.z) + y, worldZ: st.z + z,
      });
    };
    const addPost = (x, z, h, mat = this.mats.woodDark, r = 0.105, footing = true) => {
      if (footing) addBox(0.34, 0.2, 0.34, this.mats.stoneDark, x, 0.1, z);
      addCyl(r * 0.78, r, h, mat, x, h / 2 + (footing ? 0.12 : 0), z, 5);
    };
    const addGableRoof = (w, d, eaveY, roofH, opts = {}) => {
      const mat = opts.mat || this.mats.thatch;
      const dark = opts.dark || this.mats.thatchDark;
      const over = opts.overhang != null ? opts.overhang : 0.5;
      const half = d / 2 + over;
      const slope = Math.hypot(half, roofH);
      const ang = Math.atan2(roofH, half);
      const ridgeY = eaveY + roofH;
      for (const sgn of [-1, 1]) {
        addBox(w + over * 2, 0.15, slope, mat, 0, eaveY + roofH / 2, sgn * half / 2, sgn * ang, 0, 0, true);
        const bands = mobile ? 1 : 2;
        for (let b = 0; b < bands; b++) {
          const t = 0.3 + b * 0.36;
          addBox(w + over * 2 + 0.08, 0.065, slope * 0.34, b === 0 ? dark : mat, 0, eaveY + roofH * (1 - t) + 0.1, sgn * half * t, sgn * ang, 0, 0, false);
        }
      }
      addBox(w + over * 2 + 0.12, 0.18, 0.3, dark, 0, ridgeY + 0.06, 0, 0, 0, 0, true);
      if (opts.ridge !== false) addCyl(0.055, 0.07, w + over * 2 + 0.35, this.mats.log, 0, ridgeY + 0.22, 0, 5, 0, 0, Math.PI / 2, true);
      if (opts.gables !== false) {
        for (const sx of [-1, 1]) {
          addBox(0.13, roofH * 0.76, 0.13, this.mats.woodDark, sx * (w / 2), eaveY + roofH * 0.36, 0);
          addBox(0.13, 0.13, d * 0.86, this.mats.woodDark, sx * (w / 2), eaveY - 0.02, 0);
          addRod(sx * (w / 2), eaveY + 0.02, -d * 0.3, sx * (w / 2), eaveY + roofH * 0.55, 0, this.mats.woodDark, 0.055);
          addRod(sx * (w / 2), eaveY + 0.02, d * 0.3, sx * (w / 2), eaveY + roofH * 0.55, 0, this.mats.woodDark, 0.055);
        }
      }
      if (opts.finials) for (const sx of [-1, 1]) addBox(0.16, 0.42, 0.16, this.mats.woodDark, sx * (w / 2 + over), ridgeY + 0.25, 0);
    };
    const addLeanToRoof = (w, d, highY, lowY, opts = {}) => {
      const mat = opts.mat || this.mats.thatch;
      const dark = opts.dark || this.mats.thatchDark;
      const slope = Math.hypot(d, highY - lowY);
      const ang = Math.atan2(highY - lowY, d);
      const cy = (highY + lowY) / 2;
      addBox(w + 0.55, 0.15, slope, mat, 0, cy, 0, ang, 0, 0, true);
      const bands = mobile ? 1 : 2;
      for (let b = 0; b < bands; b++) {
        const t = 0.34 + b * 0.36;
        addBox(w + 0.63, 0.06, slope * 0.32, b === 0 ? dark : mat, 0, highY - (highY - lowY) * t + 0.1, -d / 2 + d * t, ang, 0, 0, false);
      }
      addBox(w + 0.7, 0.14, 0.24, dark, 0, highY + 0.08, -d / 2, 0, 0, 0, true);
      addCyl(0.05, 0.06, w + 0.7, this.mats.log, 0, highY + 0.22, -d / 2, 5, 0, 0, Math.PI / 2, true);
    };
    const addChimney = (x, z, baseY, h, opts = {}) => {
      const w = opts.w || 0.52;
      if (era >= 3 || opts.stone) {
        addBox(w * 1.26, 0.3, w * 1.26, this.mats.stoneDark, x, baseY + 0.08, z);
        addBox(w, h, w, this.mats.stoneWall, x, baseY + h / 2 + 0.16, z);
        addBox(w * 1.26, 0.14, w * 1.26, this.mats.stoneDark, x, baseY + h + 0.2, z);
      } else {
        addBox(w * 0.96, h, w * 0.96, this.mats.plaster, x, baseY + h / 2, z);
        addBox(w * 1.2, 0.1, w * 1.2, this.mats.woodDark, x, baseY + h, z);
        addCyl(0.15, 0.24, 0.3, this.mats.thatchDark, x, baseY + h + 0.2, z, 6);
      }
      addSmokeHere(x, baseY + h + 0.38, z, opts.scale || 1, opts.kind || 'chimney');
    };
    const addWindow = (x, y, z, ry = 0, w = 0.5, h = 0.56, shutters = true) => {
      const nx = Math.sin(ry), nz = Math.cos(ry);
      addBox(w + 0.16, h + 0.16, 0.08, this.mats.woodDark, x, y, z, 0, ry, 0, true);
      addBox(w, h, 0.05, this.mats.windowGlow, x + nx * 0.055, y, z + nz * 0.055, 0, ry, 0, false);
      addBox(0.045, h, 0.02, this.mats.woodDark, x + nx * 0.085, y, z + nz * 0.085, 0, ry, 0, false);
      addBox(w, 0.045, 0.02, this.mats.woodDark, x + nx * 0.085, y, z + nz * 0.085, 0, ry, 0, false);
      if (shutters) {
        for (const sgn of [-1, 1]) addBox(w * 0.46, h, 0.045, this.mats.wood, x + nx * 0.08 + Math.cos(ry) * sgn * (w * 0.76), y, z + nz * 0.08 - Math.sin(ry) * sgn * (w * 0.76), 0, ry, 0, false);
      }
    };
    const addDoor = (x, y, z, ry = 0, w = 0.72, h = 1.45) => {
      const nx = Math.sin(ry), nz = Math.cos(ry);
      addBox(w + 0.18, h + 0.14, 0.12, this.mats.woodDark, x + nx * 0.02, y, z + nz * 0.02, 0, ry, 0, true);
      addBox(w, h, 0.07, this.mats.wood, x + nx * 0.075, y, z + nz * 0.075, 0, ry, 0, true);
      if (era >= 4) {
        addBox(w + 0.04, 0.07, 0.025, this.mats.iron, x + nx * 0.12, y + h * 0.28, z + nz * 0.12, 0, ry, 0, false);
        addBox(w + 0.04, 0.07, 0.025, this.mats.iron, x + nx * 0.12, y - h * 0.28, z + nz * 0.12, 0, ry, 0, false);
      }
    };
    const addCrate = (x, y, z, w = 0.5, h = 0.5, d = 0.5, mat = this.mats.wood, ry = 0) => {
      addBox(w, h, d, mat, x, y, z, 0, ry, 0, true);
      addBox(w + 0.04, 0.055, d + 0.04, this.mats.woodDark, x, y + h * 0.5 - 0.04, z, 0, ry, 0, false);
      addBox(w + 0.04, 0.055, d + 0.04, this.mats.woodDark, x, y - h * 0.5 + 0.04, z, 0, ry, 0, false);
    };
    const addBarrel = (x, z, h = 0.7, r = 0.26, mat = this.mats.woodDark) => {
      addCyl(r * 0.9, r, h, mat, x, h / 2 + 0.02, z, 7);
      addCyl(r * 1.02, r * 1.02, 0.055, this.mats.iron, x, h * 0.28, z, 7, 0, 0, 0, false);
      addCyl(r * 1.02, r * 1.02, 0.055, this.mats.iron, x, h * 0.74, z, 7, 0, 0, 0, false);
    };
    const addWoodpile = (x, z, n = 4, y = 0) => {
      for (let i = 0; i < n; i++) {
        const row = Math.floor(i / 3), col = i % 3;
        addCyl(0.1, 0.11, 0.95, this.mats.log, x + (col - 1) * 0.24 + (row % 2) * 0.11, y + 0.13 + row * 0.2, z, 6, 0, 0.15, Math.PI / 2);
      }
    };
    const addFenceLine = (x1, z1, x2, z2, h = 0.9, rails = 2, mat = this.mats.wood) => {
      const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
      if (len < 0.05) return;
      const ry = Math.atan2(dx, dz);
      const n = Math.max(1, Math.round(len / 1.15));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        addCyl(0.055, 0.075, h, this.mats.woodDark, x1 + dx * t, h / 2, z1 + dz * t, 5);
      }
      for (let r = 0; r < rails; r++) {
        const y = 0.28 + (h - 0.28) * (r / Math.max(1, rails - 1));
        addBox(0.08, 0.095, len, mat, (x1 + x2) / 2, y, (z1 + z2) / 2, 0, ry, 0);
      }
    };
    const addPot = (x, y, z, s = 1) => {
      addCyl(0.14 * s, 0.2 * s, 0.34 * s, this.mats.clay, x, y + 0.17 * s, z, 7);
      addCyl(0.09 * s, 0.14 * s, 0.1 * s, this.mats.clay, x, y + 0.38 * s, z, 7);
      addCyl(0.17 * s, 0.19 * s, 0.035 * s, this.mats.clay, x, y + 0.34 * s, z, 7);
    };

    if (!built) {
      for (const [sx, sz] of [[-1.38, -1.12], [1.38, -1.12], [1.38, 1.12], [-1.38, 1.12]]) {
        addCyl(0.05, 0.075, 1.25, this.mats.woodDark, sx, 0.62, sz, 5);
        addRod(sx, 1.15, sz, sx * 0.45, 1.9, sz * 0.4, this.mats.wood, 0.045, false);
        addRod(sx * 0.45, 1.9, sz * 0.4, 0, 1.9, 0, this.mats.wood, 0.04, false);
      }
      addRod(-1.38, 1.2, -1.12, 1.38, 1.2, 1.12, this.mats.wood, 0.04, false);
      addRod(1.38, 1.2, -1.12, -1.38, 1.2, 1.12, this.mats.wood, 0.04, false);
      const logs = Math.round((st.have.wood || 0) * 0.8 + p * 3);
      for (let i = 0; i < Math.min(8, logs); i++) addCyl(0.12, 0.13, 0.95, this.mats.log, -0.55 + (i % 4) * 0.34, 0.14 + Math.floor(i / 4) * 0.24, 0.15 + (i % 2) * 0.1, 6, 0, 0.3 + i * 0.2, Math.PI / 2);
      const stones = Math.round((st.have.stone || 0) * 0.8);
      for (let i = 0; i < Math.min(8, stones); i++) this.addRockSmall(g, 0.55 + (i % 4) * 0.32, 0.14 + Math.floor(i / 4) * 0.2, -0.3 + (i % 2) * 0.2, 0.22);
      if (p > 0.25) {
        addBox(1.8, 0.12, 0.12, this.mats.woodDark, 0, 0.25 + p * 0.9, 1.1);
        addPost(-0.8, 1.0, 0.6 + p * 1.0, this.mats.woodDark, 0.085, false);
        addPost(0.8, 1.0, 0.6 + p * 1.0, this.mats.woodDark, 0.085, false);
      }
      if (p > 0.55) {
        addBox(2.2, 0.1, 1.5, this.mats.thatch, 0, 0.4 + p * 1.2, 0.3, 0.08, 0, 0, false);
        addCyl(0.16, 0.2, 0.34, this.mats.clay, -0.7, 0.2, 0.7, 6);
      }
      addCyl(0.03, 0.03, 2.0, this.mats.wood, 0, 1.72, 0, 4, 0, 0, 0, false);
      addBox(0.34, 0.4, 0.03, clanMat.banner, 0, 2.0, 0.02, 0, 0, 0, false);
    } else {
      switch (st.type) {
        case 'campfire': {
          addCyl(0.48, 0.56, 0.08, this.mats.dirt, 0, 0.08, 0, 8, 0, 0, 0, false);
          for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; this.addRockSmall(g, Math.cos(a) * 0.74, 0.15, Math.sin(a) * 0.74, 0.25); }
          for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.3; addCyl(0.09, 0.11, 1.05, this.mats.log, Math.cos(a) * 0.23, 0.24, Math.sin(a) * 0.23, 5, Math.PI / 2.5, a, 0); }
          addFireHere(0, 0.2, 0, 1.25, { smokeScale: 1.2 });
          addCyl(0.18, 0.2, 1.7, this.mats.log, 0, 0.21, 1.55, 6, 0, 0.2, Math.PI / 2);
          addCyl(0.15, 0.17, 1.25, this.mats.log, -1.35, 0.19, 0.65, 6, 0, 1.2, Math.PI / 2);
          if (era >= 1) {
            for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.2; addRod(Math.cos(a) * 0.55, 0.12, Math.sin(a) * 0.55, 0, 1.62, 0, this.mats.woodDark, 0.045); }
            addRod(-0.36, 1.03, 0, 0.36, 1.03, 0, this.mats.wood, 0.035);
            addRod(0, 1.02, 0, 0, 0.58, 0, this.mats.woodDark, 0.026);
            addPot(0, 0.31, 0, 0.82);
          }
          if (era >= 2) {
            addBox(1.5, 0.12, 0.11, this.mats.woodDark, -0.9, 0.75, -0.55, 0, 0.55, 0);
            addCyl(0.05, 0.065, 0.78, this.mats.woodDark, -1.45, 0.39, -0.95, 5);
            addBox(1.2, 0.08, 0.72, this.mats.hide, -0.95, 0.42, -0.52, 0.08, 0.52, 0);
          }
          if (era >= 3) { addWoodpile(-1.55, 1.25, 5); addBox(0.36, 0.3, 0.36, this.mats.log, 1.55, 0.15, 0.95, 0, 0.5, 0); }
          if (era >= 4) { addBox(0.8, 0.05, 0.05, this.mats.iron, 0, 0.65, 0.2, 0, 0, 0, false); addBox(0.05, 0.65, 0.05, this.mats.iron, -0.38, 0.35, 0.2, 0, 0, 0); addBox(0.05, 0.65, 0.05, this.mats.iron, 0.38, 0.35, 0.2, 0, 0, 0); }
          break;
        }
        case 'workshop': {
          const w = 3.7, d = 3.0, wallH = 2.35, eave = wallH + 0.1;
          addBox(w + 0.6, 0.18, d + 0.6, era >= 1 ? this.mats.stoneDark : this.mats.dirt, 0, 0.09, 0);
          const postH = wallH;
          for (const [px, pz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]) addPost(px, pz, postH, this.mats.woodDark, 0.12, era >= 1);
          for (const px of [-w / 2, w / 2]) addPost(px, 0, postH, this.mats.woodDark, 0.095, era >= 1);
          addBox(w + 0.35, 0.15, 0.15, this.mats.woodDark, 0, eave, -d / 2);
          addBox(w + 0.35, 0.15, 0.15, this.mats.woodDark, 0, eave, d / 2);
          for (const sx of [-w / 2, w / 2]) addBox(0.15, 0.15, d + 0.3, this.mats.woodDark, sx, eave, 0);
          // back wattle-and-daub wall with timber studs
          const wallMat = era >= 1 ? this.mats.plaster : this.mats.hide;
          addBox(w - 0.3, wallH - 0.42, 0.13, wallMat, 0, wallH * 0.5 + 0.12, -d / 2 + 0.08);
          for (const sx of [-w / 2 + 0.08, -w / 6, w / 6, w / 2 - 0.08]) addBox(0.12, wallH - 0.25, 0.16, this.mats.woodDark, sx, wallH * 0.5 + 0.13, -d / 2 + 0.1);
          addBox(w - 0.2, 0.12, 0.16, this.mats.woodDark, 0, wallH * 0.48, -d / 2 + 0.11);
          // side half-walls
          for (const sx of [-w / 2, w / 2]) {
            addBox(0.12, 1.25, d - 0.35, era >= 1 ? this.mats.plaster : this.mats.hide, sx, 0.78, 0);
            addBox(0.16, 0.1, d - 0.25, this.mats.woodDark, sx, 1.38, 0);
            addRod(sx, 1.3, -d * 0.34, sx, 2.1, 0, this.mats.woodDark, 0.055);
            addRod(sx, 1.3, d * 0.34, sx, 2.1, 0, this.mats.woodDark, 0.055);
          }
          addWindow(0.9, 1.55, -d / 2 - 0.04, Math.PI, 0.55, 0.56, true);
          addGableRoof(w, d, eave, 1.05, { finials: era >= 3 });
          // stone and timber hearth at the back corner
          addBox(0.9, 0.45, 0.82, this.mats.stoneDark, -1.2, 0.4, -0.62);
          addBox(0.56, 0.34, 0.08, this.mats.ember, -1.2, 0.52, -0.23, 0.05, 0, 0, false);
          addBox(0.32, 0.24, 0.07, this.mats.emberHot, -1.2, 0.5, -0.19, 0.05, 0, 0, false);
          addFireHere(-1.2, 0.48, -0.42, 0.62, { sparks: era >= 3 });
          addChimney(-1.2, -0.62, 2.55, era >= 3 ? 1.5 : 0.95, { w: 0.5, scale: 0.95, kind: 'hearth' });
          // workbench, anvil, tools and stores
          addBox(1.7, 0.16, 0.72, this.mats.wood, 0.1, 0.94, 0.5);
          for (const sx of [-0.62, 0.62]) addBox(0.13, 0.82, 0.13, this.mats.woodDark, sx, 0.49, 0.5);
          addBox(0.5, 0.36, 0.3, this.mats.iron, 1.28, 0.66, 0.58);
          addBox(0.34, 0.14, 0.24, this.mats.metal, 1.28, 0.9, 0.58);
          addBox(0.46, 0.1, 0.3, this.mats.wood, 0.0, 1.04, 0.48);
          addBox(0.08, 0.44, 0.08, this.mats.iron, 0.42, 1.28, 0.64, 0, 0, 0.3);
          addBox(0.28, 0.07, 0.07, this.mats.iron, 0.53, 1.5, 0.64, 0, 0, 0.3);
          addWoodpile(1.52, -0.72, 5);
          addBarrel(-1.55, 0.9, 0.65, 0.24);
          addBox(0.62, 0.1, 0.45, this.mats.wood, 1.25, 1.2, -1.22, 0, 0, 0, false);
          if (era >= 2) {
            addBox(1.05, 0.65, 0.18, this.mats.hide, -2.0, 1.05, 0.55, 0, 0.08, 0, false);
            addBox(0.28, 0.55, 0.05, this.mats.iron, -1.55, 1.42, -1.36, 0, 0, 0, false);
            addCyl(0.32, 0.34, 0.18, this.mats.stone, 1.55, 0.78, 0.95, 8);
          }
          if (era >= 3) {
            addBox(1.7, 0.1, 0.85, this.mats.wood, 0, 2.72, -0.5, 0.06, 0, 0, false);
            addBox(0.08, 0.7, 0.08, this.mats.woodDark, -0.75, 2.35, -0.85, 0, 0, 0, false);
            addBox(0.08, 0.7, 0.08, this.mats.woodDark, 0.75, 2.35, -0.85, 0, 0, 0, false);
          }
          if (era >= 4) {
            addBox(0.07, 1.45, 0.07, this.mats.woodDark, 1.55, 1.05, 0.05, 0, 0, 0.18);
            addBox(0.07, 1.45, 0.07, this.mats.woodDark, 1.55, 1.05, 0.85, 0, 0, 0.18);
            addBox(0.06, 0.07, 1.0, this.mats.woodDark, 1.42, 0.46, 0.45, 0, 0, 0);
            addBox(0.07, 0.07, 1.0, this.mats.woodDark, 1.54, 0.92, 0.45, 0, 0, 0);
            addBox(0.07, 0.07, 1.0, this.mats.woodDark, 1.66, 1.38, 0.45, 0, 0, 0);
          }
          addBox(0.06, 1.25, 0.06, this.mats.woodDark, 1.72, 0.62, 1.25);
          addBox(0.05, 0.7, 0.45, clanMat.banner, 1.72, 1.48, 1.38, 0, 0, 0, false);
          if (era >= 5) addBox(0.8, 0.06, 0.06, this.mats.gold, 1.72, 1.95, 1.38, 0, 0, 0, false);
          break;
        }
        case 'farm': {
          addBox(3.5, 0.14, 2.85, this.mats.soil, 0, 0.05, 0);
          if (st.plough) for (let r = 0; r < 5; r++) addBox(3.2, 0.06, 0.13, this.mats.dirt, 0, 0.12, -1.08 + r * 0.54, 0, 0, 0, false);
          for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) {
            const hh = 0.22 + (r % 2) * 0.06 + (st.plough ? 0.1 : 0);
            const x = -1.2 + c * 0.48, z = -0.96 + r * 0.6;
            addBox(0.075, hh, 0.075, this.mats.grain, x, hh / 2 + 0.1, z, 0, c * 0.7, 0.1, false);
            addBox(0.05, hh * 0.55, 0.05, this.mats.grain, x + 0.1, hh * 0.35 + 0.1, z + 0.04, 0.25, c * 0.7, 0.1, false);
          }
          // scarecrow with tattered hat and hood
          addBox(0.075, 1.7, 0.075, this.mats.woodDark, 1.45, 0.86, -0.95);
          addBox(0.9, 0.075, 0.075, this.mats.wood, 1.45, 1.36, -0.95);
          addBox(0.36, 0.42, 0.13, this.mats.thatch, 1.45, 1.34, -0.9);
          addBox(0.56, 0.06, 0.56, this.mats.thatchDark, 1.45, 1.62, -0.9, 0.05, 0.3, 0.05);
          addBox(0.3, 0.1, 0.3, this.mats.thatch, 1.45, 1.7, -0.9, 0, 0.3, 0);
          // low fence and field edge stones
          if (era >= 1) { addFenceLine(-1.8, -1.45, 1.45, -1.45, 0.75, 2); addFenceLine(-1.8, -1.45, -1.8, 0.55, 0.75, 2); }
          if (era >= 2) { for (let i = 0; i < 5; i++) addBox(0.45, 0.22, 0.28, this.mats.stoneDark, -1.35 + i * 0.72, 0.14, 1.42, 0, 0.1, 0); }
          // haystacks, rick and harvest gear
          addCyl(0.22, 0.48, 0.72, this.mats.hay, -1.55, 0.44, -1.15, 7);
          addCyl(0.12, 0.25, 0.35, this.mats.hay, -1.55, 0.95, -1.15, 7);
          addBox(0.55, 0.32, 0.42, this.mats.hay, 1.35, 0.28, 1.1, 0, 0.25, 0);
          addCyl(0.19, 0.23, 0.35, this.mats.grain, 1.8, 0.18, 0.92, 6);
          addCyl(0.07, 0.09, 0.45, this.mats.woodDark, 0.1, 0.32, 1.38, 5);
          addCyl(0.25, 0.2, 0.28, this.mats.wood, 0.1, 0.14, 1.38, 7);
          if (era >= 3) {
            for (const [px, pz] of [[-1.95, -0.55], [-1.25, -0.55], [-1.95, 0.25], [-1.25, 0.25]]) addPost(px, pz, 1.7, this.mats.woodDark, 0.075, true);
            addGableRoof(1.05, 1.2, 1.82, 0.58, { overhang: 0.28, gables: false, ridge: false });
            addBox(0.7, 0.3, 0.85, this.mats.hay, -1.6, 0.72, -0.15, 0, 0, 0, false);
          }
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
            team.userData.dynamic = true;
            g.add(team);
            ploughTeam = { group: team, legs: teamLegs, baseX: -0.15, baseZ: 0.32, phase: st.id * 1.7 };
          }
          break;
        }
        case 'corral': {
          const w = 4.8, d = 4.2;
          addBox(w, 0.07, d, this.mats.dirt, 0, 0.035, 0, 0, 0, 0, false);
          // improved rails: stone footings, two rails and cross braces
          const railY = [0.46, 0.88];
          const post = (x, z) => { addBox(0.22, 0.15, 0.22, this.mats.stoneDark, x, 0.075, z, 0, 0, 0, false); addCyl(0.07, 0.095, 1.16, this.mats.woodDark, x, 0.66, z, 5); };
          const rail = (x1, z1, x2, z2, y, mat = this.mats.wood) => {
            const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
            if (len < 0.02) return;
            addBox(0.09, 0.115, len, mat, (x1 + x2) / 2, y, (z1 + z2) / 2, 0, Math.atan2(dx, dz), 0);
          };
          const xs = [-2.4, -1.2, 0, 1.2, 2.4];
          for (const x of xs) post(x, -2.1);
          for (const x of [-2.4, -1.2, -0.62, 0.62, 1.2, 2.4]) post(x, 2.1);
          for (const x of [-2.4, 2.4]) for (const z of [-1.2, 0, 1.2]) post(x, z);
          for (const y of railY) {
            rail(-2.4, -2.1, 2.4, -2.1, y); rail(-2.4, 2.1, -0.62, 2.1, y); rail(0.62, 2.1, 2.4, 2.1, y);
            rail(-2.4, -2.1, -2.4, 2.1, y); rail(2.4, -2.1, 2.4, 2.1, y);
          }
          if (era >= 1) { for (const x of [-2.4, 2.4]) { rail(x, -1.2, x, 0, 0.66, this.mats.hay); rail(x, 0, x, 1.2, 0.66, this.mats.hay); } }
          addBox(0.08, 0.78, 1.0, this.mats.wood, 0.86, 0.56, 1.72, 0, 0.55, 0);
          addRod(0.74, 0.9, 1.62, 0.42, 0.42, 1.95, this.mats.woodDark, 0.035);
          // stone trough, hay, water bucket
          addBox(1.4, 0.28, 0.45, this.mats.stoneDark, -1.35, 0.24, 1.46);
          addBox(1.22, 0.08, 0.3, this.mats.hay, -1.35, 0.36, 1.46, 0, 0, 0, false);
          addBox(1.15, 0.06, 0.72, this.mats.hay, 1.35, 0.09, -1.55, 0, 0, 0, false);
          addCyl(0.24, 0.2, 0.3, this.mats.woodDark, 1.82, 0.16, 1.42, 7);
          if (era >= 2) { for (let i = 0; i < 4; i++) addBox(0.62, 0.3, 0.28, this.mats.stoneDark, -2.25 + i * 0.52, 0.18, -2.18, 0, 0, 0); }
          // thatched lean-to with wattle back and legs
          for (const [px, pz] of [[-2.05, -1.9], [-0.65, -1.9], [-2.05, -0.7], [-0.65, -0.7]]) addPost(px, pz, 1.75, this.mats.woodDark, 0.07, true);
          addBox(1.42, 1.3, 0.11, this.mats.plaster, -1.35, 0.82, -1.9);
          addBox(1.5, 0.11, 0.14, this.mats.woodDark, -1.35, 1.48, -1.88);
          addBox(1.48, 0.09, 0.14, this.mats.woodDark, -1.35, 0.68, -1.88);
          addGableRoof(1.8, 1.6, 1.86, 0.62, { overhang: 0.3, gables: false });
          addBox(0.95, 0.26, 0.34, this.mats.hay, -1.35, 0.2, -1.38, 0, 0, 0, false);
          if (era >= 3) { addBox(0.3, 0.55, 0.06, clanMat.banner, -0.95, 2.28, -1.5, 0, 0.2, 0.08, false); addRod(-0.65, 2.0, -1.9, -0.65, 2.75, -1.9, this.mats.woodDark, 0.035); }
          if (era >= 4) { addBox(0.55, 0.32, 0.42, this.mats.stoneDark, 1.45, 0.2, 1.55); addBox(0.42, 0.04, 0.3, this.mats.ice, 1.45, 0.38, 1.55, 0, 0, 0, false); }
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
            builtAnimal.group.userData.dynamic = true;
            g.add(builtAnimal.group);
            livestock.push({ group: builtAnimal.group, legs: builtAnimal.legs, cx, cz, radius: 0.17, phase: st.id * 0.9 + i * 1.9, speed: kind === 'ox' ? 0.5 : 0.85 });
          }
          break;
        }
        case 'kiln': {
          addCyl(1.55, 1.7, 0.32, this.mats.stoneDark, 0, 0.16, 0, 9);
          for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; addBox(0.48, 0.38, 0.28, this.mats.stone, Math.cos(a) * 1.45, 0.36, Math.sin(a) * 1.45, 0, -a, 0); }
          addCyl(1.22, 1.35, 0.8, this.mats.clay, 0, 0.75, 0, 9);
          addCyl(1.08, 1.2, 0.6, new THREE.MeshStandardMaterial({ color: 0x9c7055, roughness: 0.95 }), 0, 1.4, 0, 9);
          const dome = new THREE.Mesh(new THREE.SphereGeometry(1.02, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.55), this.mats.clay);
          dome.position.y = 1.68; dome.castShadow = true; dome.receiveShadow = true; dome.userData.ownedGeometry = true; g.add(dome);
          for (const [ry, rr] of [[1.05, 1.18], [1.5, 1.08], [1.9, 0.86]]) {
            const ring = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.075, 4, 12), this.mats.clay);
            ring.position.y = ry; ring.rotation.x = Math.PI / 2; ring.castShadow = true; ring.userData.ownedGeometry = true; g.add(ring);
          }
          addCyl(0.42, 0.55, 0.62, this.mats.stone, 0.3, 2.22, -0.12, 7);
          if (era < 3) addSmokeHere(0.3, 2.75, -0.12, 1.15, 'kiln');
          if (era >= 3) addChimney(0.3, -0.12, 2.62, 1.15, { w: 0.44, kind: 'kiln', scale: 1.1 });
          addBox(0.62, 0.66, 0.12, this.mats.ember, 0, 0.62, 1.16, 0.1, 0, 0, false);
          addBox(0.36, 0.42, 0.08, this.mats.emberHot, 0, 0.6, 1.21, 0.1, 0, 0, false);
          addBox(0.74, 0.86, 0.16, this.mats.stoneDark, 0, 0.62, 1.25, 0.06, 0, 0, false);
          addFireHere(0, 0.42, 1.48, 0.72, { sparks: true });
          for (let i = 0; i < 3; i++) addPot(-1.2 - i * 0.12, 0.02, 0.72 + i * 0.34, 0.9 + (i % 2) * 0.15);
          // drying rack and fuel
          addRod(-1.5, 0.85, -0.6, -1.5, 0.85, 0.6, this.mats.woodDark, 0.04);
          addCyl(0.045, 0.06, 0.9, this.mats.woodDark, -1.5, 0.45, -0.6, 5); addCyl(0.045, 0.06, 0.9, this.mats.woodDark, -1.5, 0.45, 0.6, 5);
          for (let i = 0; i < 3; i++) addPot(-1.5, 0.88, -0.36 + i * 0.34, 0.7);
          addWoodpile(1.55, 0.7, 4);
          if (era >= 2) { for (const [px, pz] of [[1.1, -0.7], [1.95, -0.7], [1.1, 0.35], [1.95, 0.35]]) addPost(px, pz, 1.45, this.mats.woodDark, 0.06, false); addLeanToRoof(1.15, 1.35, 1.62, 1.05); }
          if (era >= 4) { addBox(0.6, 0.5, 0.5, this.mats.stoneDark, -1.25, 0.25, -1.0); addBox(0.42, 0.06, 0.36, this.mats.ice, -1.25, 0.52, -1.0, 0, 0, 0, false); }
          break;
        }
        case 'forge': {
          addBox(3.1, 0.24, 2.5, this.mats.stoneDark, 0, 0.12, 0);
          addBox(1.3, 0.5, 1.15, this.mats.stoneDark, -0.55, 0.42, -0.35);
          addBox(1.1, 1.05, 0.82, this.mats.stoneWall, -0.55, 1.15, -0.42);
          addBox(0.68, 0.56, 0.1, this.mats.ember, -0.55, 0.85, 0.22, 0.06, 0, 0, false);
          addBox(0.36, 0.34, 0.08, this.mats.emberHot, -0.55, 0.83, 0.27, 0.06, 0, 0, false);
          addFireHere(-0.55, 0.66, 0.58, 0.78, { sparks: true });
          // hood and chimney with sparks/smoke
          addBox(1.35, 0.26, 1.12, this.mats.stoneDark, -0.55, 2.25, -0.3);
          addBox(0.95, 0.42, 0.82, this.mats.stone, -0.55, 2.42, -0.42);
          addChimney(-0.55, -0.55, 2.58, 1.45, { w: 0.48, kind: 'forge', scale: 1.15 });
          // anvil and tools
          addBox(0.52, 0.5, 0.46, this.mats.woodDark, 0.95, 0.48, 0.38);
          addBox(0.66, 0.16, 0.3, this.mats.iron, 0.95, 0.84, 0.38);
          addBox(0.34, 0.12, 0.24, this.mats.metal, 1.28, 0.86, 0.38);
          addBox(0.12, 0.6, 0.12, this.mats.woodDark, 0.15, 0.68, 0.95, 0.35, 0, 0);
          addBox(0.15, 0.75, 0.15, this.mats.woodDark, 0.85, 1.25, 0.96, 0, 0, 0.2, false);
          addBox(0.08, 0.68, 0.08, this.mats.woodDark, 1.32, 0.62, 0.98, 0, 0, 0.12);
          addBox(0.55, 0.65, 0.1, this.mats.iron, 1.35, 1.35, 1.03, 0, -0.1, 0.06, false);
          // quench trough, coal, ingots, grindstone
          addBox(0.95, 0.42, 0.46, this.mats.woodDark, -1.65, 0.42, 0.55);
          addBox(0.82, 0.04, 0.34, this.mats.ice, -1.65, 0.62, 0.55, 0, 0, 0, false);
          addBox(0.52, 0.28, 0.44, this.mats.iron, 1.55, 0.16, -0.85);
          addBox(0.42, 0.15, 0.28, this.mats.metal, 1.28, 0.36, -0.95);
          addCyl(0.4, 0.4, 1.25, this.mats.woodDark, -1.75, 0.42, -0.75, 7, 0, 0, Math.PI / 2);
          // canopy and wattle back
          for (const [px, pz] of [[-1.45, -1.0], [1.45, -1.0], [1.45, 1.0], [-1.45, 1.0]]) addPost(px, pz, 2.3, this.mats.woodDark, 0.11, era >= 1);
          addBox(1.55, 1.65, 0.13, era >= 1 ? this.mats.plaster : this.mats.hide, -1.15, 1.02, -1.02);
          addBox(1.55, 1.65, 0.13, era >= 1 ? this.mats.plaster : this.mats.hide, 0.4, 1.02, -1.02);
          addBox(2.95, 0.14, 0.14, this.mats.woodDark, 0, 2.36, -1.0);
          addBox(2.95, 0.14, 0.14, this.mats.woodDark, 0, 2.36, 1.0);
          addRod(-1.45, 2.2, -1.0, 0, 0.92, -1.0, this.mats.woodDark, 0.06);
          addRod(1.45, 2.2, -1.0, 0, 0.92, -1.0, this.mats.woodDark, 0.06);
          addRod(1.45, 2.2, 1.0, 0, 0.92, 1.0, this.mats.woodDark, 0.06);
          addGableRoof(3.0, 2.3, 2.45, 0.82, { overhang: 0.45 });
          addWindow(0.55, 1.55, -1.09, Math.PI, 0.42, 0.46, false);
          if (era >= 3) { addBox(0.5, 0.56, 0.06, clanMat.banner, 0.3, 2.9, -1.42, 0, 0.1, 0.05, false); addRod(0.0, 2.25, -1.0, 0.0, 3.15, -1.0, this.mats.woodDark, 0.035); }
          if (era >= 4) { addBox(0.5, 0.12, 0.32, this.mats.metal, -1.1, 0.9, 1.05, 0, 0.2, 0); addBox(0.12, 0.38, 0.1, this.mats.wood, -0.55, 0.2, 1.02, 0, 0, 0); }
          break;
        }
        case 'wall': {
          for (let i = 0; i < 9; i++) {
            const x = -2.7 + i * 0.68;
            const hh = 2.15 + (i % 3) * 0.16;
            addBox(0.36, 0.26, 0.32, this.mats.stoneDark, x, 0.13, 0, 0, 0, 0);
            addCyl(0.13, 0.17, hh, this.mats.log, x, hh / 2 + 0.16, 0, 6);
            const tip = new THREE.Mesh(new THREE.ConeGeometry(0.145, 0.55, 5), era >= 5 ? this.mats.iron : this.mats.woodDark);
            tip.position.set(x, hh + 0.42, 0); tip.castShadow = true; tip.userData.ownedGeometry = true; g.add(tip);
          }
          addBox(6.0, 0.16, 0.17, this.mats.log, 0, 1.35, 0.18);
          addBox(6.0, 0.16, 0.17, this.mats.log, 0, 0.68, 0.18);
          addBox(6.0, 0.2, 0.2, this.mats.woodDark, 0, 2.22, 0.16);
          if (era >= 2) {
            addBox(6.3, 0.16, 0.8, this.mats.wood, 0, 1.88, -0.42);
            for (const sx of [-2.5, 0, 2.5]) addRod(sx, 1.86, -0.78, sx, 0.38, 0.1, this.mats.woodDark, 0.06);
            addBox(6.3, 0.06, 0.09, this.mats.woodDark, 0, 2.58, -0.78);
          }
          if (era >= 3) {
            addPost(2.85, -0.55, 2.1, this.mats.woodDark, 0.08, false);
            addPost(2.85, -0.2, 2.1, this.mats.woodDark, 0.08, false);
            addBox(0.9, 0.12, 0.75, this.mats.wood, 2.85, 2.2, -0.38);
            addBox(0.05, 0.8, 0.5, clanMat.banner, 2.85, 2.65, -0.38, 0, 0, 0, false);
          }
          for (let i = 0; i < 5; i++) this.addRockSmall(g, -2.5 + i * 1.25, 0.17, 0.45, 0.33);
          for (const sx of [-1.55, 1.55]) {
            const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 8), sx > 0 ? this.mats.shield : this.mats.iron);
            shield.rotation.x = Math.PI / 2; shield.position.set(sx, 1.22, 0.24); shield.castShadow = true; shield.userData.ownedGeometry = true; g.add(shield);
          }
          addBox(0.95, 1.45, 0.05, clanMat.banner, 0, 2.05, 0.25, 0, 0, 0, false);
          if (era >= 4) {
            addRod(1.6, 0.55, 0.68, 1.9, 1.85, 0.68, this.mats.woodDark, 0.05);
            addFireHere(1.9, 1.62, 0.68, 0.42, { smokeScale: 0.55, sparks: false });
          }
          break;
        }
        case 'shrine': {
          const stones = 9;
          for (let i = 0; i < stones; i++) {
            const a = (i / stones) * Math.PI * 2 + 0.3;
            const r = 2.05;
            const h = 1.45 + (i % 3) * 0.42;
            addCyl(0.27, 0.38, h, i % 2 ? this.mats.stone : this.mats.stoneDark, Math.cos(a) * r, h / 2 + 0.08, Math.sin(a) * r, 5, 0.02, i, 0.03);
            if (i % 2 === 0) {
              const rx = Math.cos(a) * (r - 0.28), rz = Math.sin(a) * (r - 0.28);
              addBox(0.045, 0.42, 0.025, this.mats.rune, rx, h * 0.66, rz, 0, Math.PI / 2 - a, 0.18);
              addBox(0.22, 0.045, 0.025, this.mats.rune, rx, h * 0.78, rz, 0, Math.PI / 2 - a, 0.5 - (i % 3) * 0.35);
            }
            if (i === 1 || i === 5) addBox(0.1, 0.6, 0.04, i === 1 ? clanMat.banner : this.mats.hay, Math.cos(a) * 2.2, 1.1, Math.sin(a) * 2.2, 0, Math.PI / 2 - a, 0.06, false);
          }
          addCyl(1.0, 1.1, 0.22, this.mats.stoneDark, 0, 0.11, 0, 8);
          addBox(0.96, 0.55, 0.96, this.mats.stoneDark, 0, 0.29, 0);
          addBox(0.54, 0.18, 0.54, this.mats.stone, 0, 0.64, 0);
          addCyl(0.11, 0.15, 2.2, this.mats.woodDark, 0, 1.62, 0, 5);
          addBox(0.05, 1.1, 0.58, clanMat.banner, 0.13, 2.15, 0, 0, 0.14, 0.12, false);
          addFireHere(0.08, 0.42, 0.62, 0.52, { smokeScale: 0.75, sparks: false });
          addBox(0.28, 0.18, 0.28, this.mats.grain, -0.62, 0.18, 0.55, 0, 0.3, 0);
          addCyl(0.13, 0.17, 0.22, this.mats.clay, -0.84, 0.12, 0.2, 7);
          addCyl(0.12, 0.16, 0.2, this.mats.clay, 0.7, 0.11, -0.55, 7);
          // second brazier
          addCyl(0.2, 0.26, 0.5, this.mats.stoneDark, -1.75, 0.3, -1.2, 6);
          addBox(0.38, 0.08, 0.38, this.mats.iron, -1.75, 0.58, -1.2);
          addFireHere(-1.75, 0.62, -1.2, 0.4, { smokeScale: 0.55, sparks: false });
          if (era >= 2) {
            addBox(0.45, 2.9, 0.45, this.mats.stone, -1.15, 1.5, -1.85, 0, 0.2, 0);
            addBox(0.45, 2.9, 0.45, this.mats.stone, 1.15, 1.5, -1.85, 0, 0.2, 0);
            addBox(2.95, 0.38, 0.52, this.mats.stoneDark, 0, 3.05, -1.85, 0, 0.2, 0);
            addBox(0.2, 0.6, 0.04, this.mats.rune, 0, 2.1, -1.9, 0, 0, 0.2);
          }
          if (era >= 3) {
            for (const sx of [-2.3, 2.3]) addCyl(0.09, 0.13, 1.25, this.mats.stone, sx, 0.62, 0, 5, 0.04, 0, sx > 0 ? -0.05 : 0.05);
            addBox(4.95, 0.16, 0.3, this.mats.stoneDark, 0, 1.29, 0);
            addCyl(0.16, 0.22, 0.5, this.mats.clay, 0.95, 0.26, 1.4, 7);
          }
          if (era >= 4) {
            addCyl(0.4, 0.46, 0.75, this.mats.stoneDark, 0.85, 2.95, -0.55, 6);
            addBox(0.2, 0.1, 0.05, this.mats.rune, 0.85, 3.0, -0.15, 0, 0, 0.2, false);
          }
          break;
        }
        case 'market': {
          addBox(3.9, 0.16, 3.1, era >= 3 ? this.mats.stoneDark : this.mats.dirt, 0, 0.08, 0);
          const w = 3.5, d = 2.35;
          for (const [px, pz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]]) addPost(px, pz, 2.15, this.mats.woodDark, 0.105, era >= 1);
          addBox(w + 0.3, 0.11, 0.11, this.mats.log, 0, 2.3, -d / 2);
          addBox(w + 0.3, 0.11, 0.11, this.mats.log, 0, 2.3, d / 2);
          for (const sx of [-w / 2, w / 2]) { addRod(sx, 2.18, -d / 2, sx, 2.18, d / 2, this.mats.woodDark, 0.05); addRod(sx, 1.28, -d * 0.3, sx, 2.16, 0, this.mats.woodDark, 0.05); addRod(sx, 1.28, d * 0.3, sx, 2.16, 0, this.mats.woodDark, 0.05); }
          for (let i = 0; i < 5; i++) {
            const x = -1.46 + i * 0.73;
            const cloth = i % 2 === 0 ? clanMat.banner : this.mats.hay;
            addBox(0.73, 0.075, 2.46, cloth, x, 2.36, 0.02, 0.09, 0, 0, false);
            addBox(0.72, 0.05, 0.26, i % 2 === 0 ? clanMat.banner : this.mats.hay, x, 2.13, 1.22, 0.2, 0, 0, false);
          }
          addBox(2.65, 0.15, 0.8, this.mats.wood, 0, 0.94, 0.36);
          addBox(0.14, 0.86, 0.14, this.mats.woodDark, -1.08, 0.5, 0.36);
          addBox(0.14, 0.86, 0.14, this.mats.woodDark, 1.08, 0.5, 0.36);
          addBox(2.35, 0.06, 0.6, this.mats.wood, 0, 1.45, -0.48, 0, 0, 0, false);
          for (let i = 0; i < 3; i++) addCyl(0.19, 0.24, 0.36, this.mats.grain, -0.9 + i * 0.48, 1.2, 0.31, 6);
          addBox(0.5, 0.12, 0.3, this.mats.iron, 0.74, 1.08, 0.36);
          addBox(0.44, 0.09, 0.27, this.mats.metal, 0.64, 0.98, 0.31);
          addCyl(0.13, 0.13, 0.66, this.mats.hide, -0.5, 1.08, 0.52, 7, 0, 0, Math.PI / 2);
          addCrate(1.5, 0.36, 0.92, 0.58, 0.52, 0.58);
          addCrate(1.95, 0.42, 0.35, 0.5, 0.44, 0.48, this.mats.woodDark, 0.2);
          addCrate(-1.86, 0.34, 0.98, 0.52, 0.46, 0.5, this.mats.wood, 0.12);
          addBarrel(-1.65, 0.45, 0.65, 0.24);
          addBarrel(1.8, -0.85, 0.75, 0.27, this.mats.wood);
          // hanging wares and scales
          addRod(-0.9, 1.45, -0.52, 0.9, 1.45, -0.52, this.mats.woodDark, 0.04);
          for (let i = 0; i < 4; i++) addBox(0.3, 0.45, 0.05, i % 2 ? this.mats.hay : this.mats.hide, -0.65 + i * 0.44, 1.15, -0.52, 0, 0, 0, false);
          addBox(0.3, 0.05, 0.05, this.mats.iron, 0.3, 1.42, 0.72, 0, 0, 0, false);
          addBox(0.05, 0.55, 0.05, this.mats.woodDark, 0.3, 1.15, 0.72, 0, 0, 0.4, false);
          addCyl(0.16, 0.2, 0.1, this.mats.iron, 0.44, 1.28, 0.72, 7);
          // banner pole
          addCyl(0.05, 0.07, 2.75, this.mats.woodDark, -1.98, 1.4, -0.98, 5);
          addBox(0.045, 0.9, 0.56, clanMat.banner, -1.98, 2.35, -0.78, 0, 0, 0, false);
          addBox(0.05, 0.05, 0.58, this.mats.gold, -1.98, 2.86, -0.78, 0, 0, 0, false);
          for (const [lx, ly, lz] of [[-1.45, 1.94, 0.85], [1.45, 1.94, 0.85]]) {
            const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 5), this.mats.emberHot);
            lantern.position.set(lx, ly, lz); lantern.visible = false; lantern.userData.marketLantern = true; lantern.userData.dynamic = true; lantern.userData.ownedGeometry = true; g.add(lantern);
            const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffb85c, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
            glow.scale.set(1.7, 1.7, 1); glow.position.set(lx, ly, lz); glow.visible = false; glow.userData.marketLantern = true; glow.userData.dynamic = true; g.add(glow);
          }
          if (era >= 2) {
            addPost(2.15, -0.55, 1.9, this.mats.woodDark, 0.08, true);
            addPost(2.15, 0.85, 1.9, this.mats.woodDark, 0.08, true);
            addBox(0.85, 0.1, 1.65, this.mats.wood, 2.1, 1.72, 0.15);
            addBox(0.7, 0.2, 0.42, this.mats.hay, 2.1, 1.05, 0.15);
            addBox(0.55, 0.28, 0.38, this.mats.grain, 2.1, 1.32, 0.15);
          }
          if (era >= 4) { addBox(0.95, 0.08, 0.55, this.mats.stoneDark, 0, 1.52, -0.48); addCyl(0.07, 0.09, 0.36, this.mats.metal, -0.92, 0.98, 0.75, 5); }
          break;
        }
        case 'keep': {
          const r0 = 2.1;
          addBox(4.2, 0.3, 4.2, this.mats.stoneDark, 0, 0.15, 0);
          addBox(3.7, 0.55, 3.7, this.mats.stoneWall, 0, 0.55, 0);
          for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; addBox(0.48, 0.34, 0.4, this.mats.stone, Math.cos(a) * 2.0, 0.3, Math.sin(a) * 2.0, 0, -a, 0); }
          addCyl(1.56, 2.0, 5.0, this.mats.stoneWall, 0, 3.15, 0, 10);
          addCyl(1.67, 1.67, 0.28, this.mats.stoneDark, 0, 2.2, 0, 10);
          addCyl(1.62, 1.62, 0.24, this.mats.stoneDark, 0, 4.2, 0, 10);
          addCyl(2.08, 2.08, 0.38, this.mats.stoneDark, 0, 5.72, 0, 10);
          for (let i = 0; i < 10; i++) {
            const a = (i / 10) * Math.PI * 2;
            addBox(0.52, 0.66, 0.42, this.mats.stone, Math.cos(a) * 1.88, 6.05, Math.sin(a) * 1.88, 0, -a, 0);
            if (i % 2 === 0) addBox(0.24, 0.2, 0.12, this.mats.stoneDark, Math.cos(a) * 1.98, 6.25, Math.sin(a) * 1.98, 0, -a, 0);
          }
          addCyl(1.28, 1.4, 0.22, this.mats.stoneDark, 0, 6.72, 0, 10);
          for (let i = 0; i < 5; i++) addBox(0.36, 0.26, 0.36, this.mats.stone, Math.cos(i * 1.26) * 1.05, 6.9, Math.sin(i * 1.26) * 1.05, 0, -i * 1.26, 0);
          addBox(0.92, 1.7, 0.22, this.mats.woodDark, 0, 1.35, 1.88);
          addBox(0.72, 1.45, 0.12, this.mats.wood, 0, 1.32, 2.02);
          addBox(0.74, 0.09, 0.08, this.mats.iron, 0, 1.7, 2.09, 0, 0, 0, false);
          addBox(0.74, 0.09, 0.08, this.mats.iron, 0, 0.9, 2.09, 0, 0, 0, false);
          for (let i = 0; i < 3; i++) addBox(1.35 - i * 0.26, 0.18, 0.38, this.mats.stone, 0, 0.12 + i * 0.18, 2.45 + i * 0.3, 0, 0, 0, false);
          addBox(0.36, 0.72, 0.12, this.mats.ember, -0.85, 3.65, 1.72, -0.05, 0.45, 0, false);
          addBox(0.36, 0.72, 0.12, this.mats.ember, 0.86, 3.65, 1.7, -0.05, -0.45, 0, false);
          addBox(0.3, 0.56, 0.12, this.mats.windowGlow, 0, 4.5, 1.58, 0, 0, 0, false);
          addBox(0.28, 0.52, 0.1, this.mats.windowGlow, 1.55, 4.4, 0.4, 0, 1.25, 0, false);
          addBox(0.28, 0.52, 0.1, this.mats.windowGlow, -1.55, 4.4, -0.4, 0, -1.25, 0, false);
          addCyl(0.05, 0.065, 2.3, this.mats.woodDark, 0, 8.0, 0, 5);
          addBox(0.06, 1.12, 1.36, clanMat.banner, 0.16, 8.45, 0.56, 0, 0, 0.1, false);
          addBox(0.07, 0.07, 1.42, this.mats.gold, 0.15, 9.02, 0.56, 0, 0, 0, false);
          addFireHere(0, 0.95, 2.15, 0.72, { sparks: false, smokeScale: 0.9 });
          addSmokeHere(-1.35, 5.2, -0.4, 0.8, 'keep');
          // royal level additions: turrets, timber gallery, trophies
          if (lvl >= 2) {
            for (const sx of [-1, 1]) {
              addCyl(0.52, 0.66, 2.0, this.mats.stoneWall, sx * 1.62, 4.4, -0.35, 7);
              const roof = new THREE.Mesh(new THREE.ConeGeometry(0.72, 1.25, 7), this.mats.thatchDark);
              roof.position.set(sx * 1.62, 6.0, -0.35); roof.castShadow = true; roof.userData.ownedGeometry = true; g.add(roof);
              addBox(0.16, 0.28, 0.18, this.mats.windowGlow, sx * 1.78, 5.0, -0.1, 0, sx * 0.4, 0, false);
            }
          }
          if (lvl >= 3) {
            addBox(3.6, 0.16, 0.95, this.mats.wood, 0, 5.86, -1.55, 0, 0, 0, false);
            for (const sx of [-1.55, -0.5, 0.5, 1.55]) addRod(sx, 5.82, -1.95, sx, 6.9, -1.95, this.mats.woodDark, 0.05);
            addBox(3.5, 0.1, 0.1, this.mats.woodDark, 0, 6.86, -1.95);
            addBox(0.06, 0.65, 0.84, clanMat.banner, 1.78, 5.05, 0.0, 0, 0.25, 0.08, false);
          }
          if (lvl >= 4) {
            addBox(0.5, 0.7, 0.35, this.mats.stoneDark, -1.35, 0.5, 2.0);
            addBox(0.36, 0.56, 0.12, this.mats.windowGlow, -1.35, 0.78, 2.2, 0, 0.35, 0, false);
            addCyl(0.08, 0.1, 1.2, this.mats.woodDark, 1.4, 0.65, 2.0, 5);
          }
          break;
        }
        case 'bridge': {
          // Central river crossing: wide timber deck, stone footings, rails and torches.
          for (let i = 0; i < 13; i++) {
            addBox(0.82, 0.14, 4.6, i % 2 === 0 ? this.mats.wood : this.mats.woodDark, -6.0 + i, 0.56, 0, 0, i % 2 === 0 ? 0.04 : -0.04, 0);
          }
          for (const sz of [-1.55, 1.55]) {
            addBox(12.8, 0.22, 0.22, this.mats.woodDark, 0, 0.34, sz);
            addBox(12.8, 0.26, 0.18, this.mats.log, 0, 0.74, sz);
            for (let x = -6; x <= 6; x += 2) {
              addCyl(0.14, 0.18, 2.25, this.mats.log, x, 1.14, sz, 5);
              addBox(0.3, 0.18, 0.3, this.mats.stoneDark, x, 0.09, sz);
              addRod(x, 1.24, sz, x, 0.74, sz, this.mats.woodDark, 0.05);
            }
            addRod(-6, 1.28, sz, 6, 1.28, sz, this.mats.woodDark, 0.06);
            addRod(-6, 1.3, sz, 6, 1.3, sz, this.mats.hay, 0.02);
          }
          for (let x = -5; x <= 5; x += 2) {
            addRod(x, 1.24, -1.55, x + 1, 0.86, -1.55, this.mats.woodDark, 0.045);
            addRod(x, 1.24, 1.55, x + 1, 0.86, 1.55, this.mats.woodDark, 0.045);
          }
          for (const sx of [-1, 1]) {
            addPost(sx * 5.85, 0, 2.7, this.mats.woodDark, 0.13, true);
            addBox(0.08, 1.05, 0.64, this.mats.gold, sx * 5.85, 2.62, 0.35, 0, 0, 0, false);
            addFireHere(sx * 5.0, 0.98, sx * 1.62, 0.42, { sparks: false, smokeScale: 0.65 });
          }
          addSmokeHere(0, 3.0, 0, 0.45, 'bridge');
          break;
        }
        case 'frontier_market': {
          // Neutral Frontier Market: no clan banner, open stalls for flint and timber barter.
          addBox(7.0, 0.16, 5.8, this.mats.stoneDark, 0, 0.08, 0);
          // back stall
          for (const [px, pz] of [[-2.3, -2.3], [2.3, -2.3], [-2.3, -0.8], [2.3, -0.8]]) addPost(px, pz, 2.2, this.mats.woodDark, 0.11, true);
          addBox(5.2, 0.16, 0.16, this.mats.log, 0, 2.28, -2.3);
          addBox(5.2, 0.16, 0.16, this.mats.log, 0, 2.28, -0.8);
          for (let i = 0; i < 6; i++) addBox(0.84, 0.075, 1.85, i % 2 ? this.mats.plaster : this.mats.hay, -2.1 + i * 0.84, 2.38, -1.55, 0.09, 0, 0, false);
          addBox(4.8, 0.15, 0.78, this.mats.wood, 0, 0.94, -1.35);
          for (const sx of [-2.0, 2.0]) addBox(0.14, 0.86, 0.14, this.mats.woodDark, sx, 0.5, -1.35);
          for (let i = 0; i < 3; i++) addCyl(0.19, 0.24, 0.36, this.mats.grain, -1.5 + i * 0.52, 1.2, -1.35, 6);
          addCyl(0.13, 0.13, 0.64, this.mats.hide, 0.1, 1.08, -1.28, 7, 0, 0, Math.PI / 2);
          addBox(0.46, 0.1, 0.26, this.mats.iron, 1.45, 1.07, -1.35);
          // left timber and flint stall
          for (const [px, pz] of [[-3.0, 0.1], [-1.7, 0.1], [-3.0, 2.0], [-1.7, 2.0]]) addPost(px, pz, 2.0, this.mats.woodDark, 0.09, true);
          for (let i = 0; i < 3; i++) addBox(0.62, 0.07, 1.9, i % 2 ? this.mats.plaster : this.mats.hay, -2.72 + i * 0.56, 2.13, 1.05, 0, 0, 0, false);
          addBox(0.72, 0.72, 1.9, this.mats.wood, -2.35, 0.52, 1.05);
          addWoodpile(-2.3, 1.75, 5);
          for (let i = 0; i < 3; i++) this.addRockSmall(g, -3.3, 0.18, 0.5 + i * 0.44, 0.26);
          // right stall and crates
          for (const [px, pz] of [[1.7, 0.1], [3.0, 0.1], [3.0, 2.0]]) addPost(px, pz, 2.0, this.mats.woodDark, 0.09, true);
          for (let i = 0; i < 3; i++) addBox(0.62, 0.07, 1.9, i % 2 ? this.mats.hay : this.mats.plaster, 1.98 + i * 0.56, 2.13, 1.05, 0, 0, 0, false);
          addBox(1.25, 0.14, 0.78, this.mats.wood, 2.42, 0.94, 0.95);
          addBox(0.6, 0.16, 0.8, this.mats.hide, 2.42, 1.08, 0.95);
          addCrate(2.55, 0.36, 2.35, 0.56, 0.52, 0.56);
          addBarrel(1.35, 2.35, 0.7, 0.26);
          addBarrel(3.25, -0.5, 0.62, 0.24);
          // neutral banner pole and central fire
          addPost(0, 2.55, 4.1, this.mats.woodDark, 0.08, true);
          addBox(0.06, 1.3, 0.78, this.mats.plaster, 0.0, 3.72, 0.42, 0, 0, 0.06, false);
          addBox(0.07, 0.07, 0.86, this.mats.gold, 0.0, 4.38, 0.42, 0, 0, 0, false);
          addBox(0.95, 0.07, 0.95, this.mats.windowGlow, 0, 1.25, 0.2, 0, 0.78, 0, false);
          addCyl(0.52, 0.62, 0.5, this.mats.stoneDark, 0, 0.26, 0.2, 8);
          addFireHere(0, 0.55, 0.2, 0.64, { sparks: false, smokeScale: 0.75 });
          break;
        }
        case 'stone_circle': {
          // Neutral Stone Circle: older than the clans, unclaimed by any banner.
          addCyl(2.9, 3.15, 0.2, this.mats.stoneDark, 0, 0.1, 0, 12);
          const n = 11;
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2 + 0.2;
            const rad = 2.55;
            const h = 1.75 + (i % 3) * 0.46;
            addCyl(0.27, 0.4, h, i % 2 ? this.mats.stone : this.mats.stoneDark, Math.cos(a) * rad, h / 2 + 0.14, Math.sin(a) * rad, 5, 0.02, i, 0.03);
            if (i % 2 === 0 || i === 3 || i === 7) {
              const rx = Math.cos(a) * (rad - 0.3), rz = Math.sin(a) * (rad - 0.3);
              addBox(0.05, 0.48, 0.025, this.mats.rune, rx, h * 0.68, rz, 0, Math.PI / 2 - a, 0.18);
              addBox(0.26, 0.05, 0.025, this.mats.rune, rx, h * 0.8, rz, 0, Math.PI / 2 - a, 0.5);
              addBox(0.04, 0.36, 0.025, this.mats.rune, rx, h * 0.56, rz, 0, Math.PI / 2 - a, -0.35);
            }
            if (i === 1 || i === 6) addBox(0.07, 0.85, 0.55, i === 1 ? this.mats.plaster : this.mats.hay, Math.cos(a) * (rad + 0.12), 1.35, Math.sin(a) * (rad + 0.12), 0, Math.PI / 2 - a, 0.06, false);
          }
          // central dolmen arch over the altar
          addBox(0.75, 3.0, 0.55, this.mats.stone, -1.15, 1.6, -1.1, 0, 0.25, 0.02);
          addBox(0.75, 3.0, 0.55, this.mats.stone, 1.15, 1.6, -1.1, 0, 0.25, -0.02);
          addBox(3.3, 0.46, 0.72, this.mats.stoneDark, 0, 3.28, -1.1, 0, 0.25, 0);
          addBox(0.26, 0.62, 0.05, this.mats.rune, 0, 2.5, -0.88, 0, 0.25, 0.22);
          addBox(0.98, 0.24, 0.98, this.mats.stoneDark, 0, 0.3, 0.1);
          addBox(0.58, 0.34, 0.58, this.mats.stone, 0, 0.6, 0.1);
          addBox(0.36, 0.14, 0.36, this.mats.gold, 0, 0.82, 0.1);
          addCyl(0.2, 0.28, 0.55, this.mats.stoneDark, -1.85, 0.3, 1.35, 6);
          addBox(0.4, 0.08, 0.4, this.mats.iron, -1.85, 0.6, 1.35);
          addFireHere(-1.85, 0.64, 1.35, 0.42, { sparks: false, smokeScale: 0.65 });
          addCyl(0.2, 0.28, 0.55, this.mats.stoneDark, 1.5, 0.3, 1.65, 6);
          addBox(0.4, 0.08, 0.4, this.mats.iron, 1.5, 0.6, 1.65);
          addFireHere(1.5, 0.64, 1.65, 0.42, { sparks: false, smokeScale: 0.65 });
          addSmokeHere(0, 3.4, -1.1, 0.55, 'circle');
          break;
        }
        default: break;
      }
    }
    this.mergeStaticChildren(g);
    g.traverse(o => { if (o.isMesh) { if (o.material && o.material.transparent) o.renderOrder = 2; } });
    if (st.royal) g.scale.setScalar(1 + Math.max(0, (st.level || 1) - 1) * 0.07);
    this.scene.add(g);
    const lanterns = [];
    g.traverse(o => { if (o.userData.marketLantern) lanterns.push(o); });
    this.structureViews.set(st.id, { group: g, version: st.version, built: st.built, type: st.type, x: st.x, z: st.z, era, level: lvl, lanterns, livestock, ploughTeam });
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
      if (!view || view.version !== st.version || view.built !== st.built || view.era !== (sim.era || 0) || view.level !== (st.level || 1)) this.rebuildStructure(st);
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
      if (!seen.has(id)) { this.scene.remove(view.group); this.structureViews.delete(id); this.fireSources = this.fireSources.filter(f => f.structId !== id); this.smokeSources = this.smokeSources.filter(s => s.structId !== id); }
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
    // carried loads on the back / in the off-hand
    const loadGeo = new THREE.BoxGeometry(0.13, 0.13, 0.62);
    const loadWood = new THREE.Mesh(loadGeo, this.mats.log); loadWood.position.set(-0.02, 1.2, -0.28); loadWood.rotation.set(0.12, 0.04, 0.45); loadWood.visible = false; loadWood.castShadow = true; g.add(loadWood);
    const loadWood2 = new THREE.Mesh(loadGeo, this.mats.woodDark); loadWood2.position.set(0.12, 1.24, -0.24); loadWood2.rotation.set(0.12, -0.08, 0.55); loadWood2.visible = false; loadWood2.castShadow = true; g.add(loadWood2);
    const loadStoneGeo = new THREE.DodecahedronGeometry(0.17, 0);
    const loadStone = new THREE.Mesh(loadStoneGeo, this.mats.stone); loadStone.position.set(0, 1.22, -0.25); loadStone.visible = false; loadStone.castShadow = true; g.add(loadStone);
    const loadStone2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.13, 0), this.mats.stoneDark); loadStone2.position.set(0.14, 1.3, -0.2); loadStone2.visible = false; loadStone2.castShadow = true; g.add(loadStone2);
    const loadSack = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.42, 6), this.mats.grain); loadSack.position.set(0, 1.38, -0.26); loadSack.rotation.x = 0.35; loadSack.visible = false; loadSack.castShadow = true; g.add(loadSack);
    const loadOre = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), this.mats.iron); loadOre.position.set(0, 1.2, -0.26); loadOre.visible = false; loadOre.castShadow = true; g.add(loadOre);
    const loadClay = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.34, 7), this.mats.clay); loadClay.position.set(0, 1.16, -0.24); loadClay.visible = false; loadClay.castShadow = true; g.add(loadClay);
    const loadHide = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.56, 6), this.mats.hide); loadHide.position.set(-0.12, 1.16, -0.1); loadHide.rotation.set(0.3, 0, Math.PI / 2); loadHide.visible = false; loadHide.castShadow = true; g.add(loadHide);
    // woodcutter's axe for chopping animations
    const chopAxe = new THREE.Group();
    const cHandle = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.42, 0.045), this.mats.wood); cHandle.position.y = -0.04; chopAxe.add(cHandle);
    const cHead = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.045), this.mats.stoneDark); cHead.position.set(0.06, 0.12, 0); chopAxe.add(cHead);
    chopAxe.position.set(0.02, -0.42, 0.28); chopAxe.rotation.x = -0.35; chopAxe.visible = false;
    for (const m of [cHandle, cHead]) m.castShadow = true;
    const loads = { wood: loadWood, wood2: loadWood2, stone: loadStone, stone2: loadStone2, food: loadSack, iron: loadOre, clay: loadClay, hide: loadHide };
    for (const k of Object.keys(loads)) loads[k].userData.load = k;
    armR.add(chopAxe);
    g.userData = { parts: { legL, legR, armL, armR, torso, head, cloaks: cloak, armor, shield, crown, crown2, hood, sick, marker, markGlow, weapons, hairl: legMeshL, hairr: legMeshR, armMeshL, armMeshR, loads, chopAxe }, clan: a.clan, skin, hair };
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
      const inv = a.inv || {};
      let carry = null;
      if (inv.wood > 0.45) carry = 'wood'; else if (inv.stone > 0.45) carry = 'stone'; else if (inv.iron > 0.4) carry = 'iron'; else if (inv.clay > 0.4) carry = 'clay'; else if (inv.hide > 0.5) carry = 'hide'; else if (inv.food > 2.6) carry = 'food';
      const dueling = a.action === 'attack' && a.targetKey === 'agent' && a.target && !a.target.dead;
      const gathering = a.action === 'gather' && a.targetKey === 'resource' && a.target && a.target.alive !== false;
      const chop = gathering && a.target && a.target.kind === 'tree';
      const mine = gathering && a.target && (a.target.kind === 'stone' || a.target.kind === 'iron');
      const dig = gathering && a.target && a.target.kind === 'clay';
      const forage = a.action === 'forage' && a.target && a.target.kind && (a.target.kind === 'berry' || a.target.kind === 'grain');
      const building = a.action === 'build' && a.working > 0;
      const resting = a.action === 'rest' && !walking;
      let fire = null;
      if (resting) {
        let bestD = 28;
        for (const s of sim.structures) {
          if (!s.built || (s.type !== 'campfire' && s.type !== 'forge' && s.type !== 'kiln' && s.type !== 'shrine' && s.type !== 'keep')) continue;
          const d = (s.x - a.x) ** 2 + (s.z - a.z) ** 2;
          if (d < bestD) { bestD = d; fire = s; }
        }
      }
      const hidingLoads = dueling || a.action === 'attack' || a.action === 'flee' || speaking || drumming || feasting || dancing || (resting && fire) || a.action === 'moot' || a.action === 'preach' || !!a.festivalId;
      const showCarry = !!carry && !hidingLoads;
      for (const k of Object.keys(pp.loads)) pp.loads[k].visible = false;
      if (showCarry) {
        if (carry === 'wood') { pp.loads.wood.visible = true; pp.loads.wood2.visible = true; }
        else if (carry === 'stone') { pp.loads.stone.visible = true; pp.loads.stone2.visible = true; }
        else if (pp.loads[carry]) pp.loads[carry].visible = true;
      }
      pp.chopAxe.visible = (chop || mine || dig || building || a.action === 'craft') && !(chop && a.weapon === 'axe');
      let bob = 0;
      pp.legL.rotation.set(0, 0, 0); pp.legR.rotation.set(0, 0, 0);
      pp.armL.rotation.set(0, 0, 0); pp.armR.rotation.set(0, 0, 0);
      pp.armL.rotation.z = -0.08; pp.armR.rotation.z = 0.08;
      pp.torso.rotation.set(0, 0, 0);
      if (pp.head) pp.head.rotation.set(0, 0, 0);
      const frontCarry = showCarry && (carry === 'stone' || carry === 'iron' || carry === 'clay');
      if (walking) {
        const sw = Math.sin(a.phase) * (frontCarry ? 0.58 : 0.78);
        pp.legL.rotation.x = sw; pp.legR.rotation.x = -sw;
        if (frontCarry) {
          pp.armL.rotation.x = -0.82; pp.armR.rotation.x = -0.82;
          pp.armL.rotation.z = -0.28; pp.armR.rotation.z = 0.28;
        } else {
          pp.armL.rotation.x = -sw * 0.72; pp.armR.rotation.x = sw * 0.72;
        }
        if (showCarry) pp.torso.rotation.x = 0.07;
        bob = Math.abs(Math.sin(a.phase)) * (showCarry ? 0.045 : 0.055);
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
      } else if (resting) {
        if (fire) {
          const ang = Math.atan2(fire.x - a.x, fire.z - a.z);
          g.rotation.y = ang;
          bob = -0.34;
          pp.legL.rotation.x = -1.24 + Math.sin(t * 1.1 + a.id) * 0.04;
          pp.legR.rotation.x = -1.05;
          pp.legL.rotation.z = -0.14; pp.legR.rotation.z = 0.14;
          pp.armL.rotation.x = -0.75; pp.armL.rotation.z = -0.22;
          pp.armR.rotation.x = -0.66 + Math.sin(t * 3.2 + a.id) * 0.1; pp.armR.rotation.z = 0.22;
          const lean = fire.type === 'forge' || fire.type === 'kiln' ? -0.35 : 0;
          g.position.x = a.x + Math.sin(ang) * 0.12;
          g.position.z = a.z + Math.cos(ang) * 0.12;
          pp.torso.rotation.x = 0.12 + Math.sin(t * 1.8 + a.id) * 0.025 + lean * 0.06;
          pp.head.rotation.x = 0.06 + Math.sin(t * 2.2 + a.id) * 0.04;
          pp.head.rotation.y = Math.sin(t * 1.4 + a.id) * 0.12;
        } else {
          g.rotation.y = a.facing;
          bob = -0.27;
          pp.legL.rotation.x = -1.12; pp.legR.rotation.x = -0.96;
          pp.armL.rotation.x = -0.5; pp.armR.rotation.x = -0.45 + Math.sin(t * 2.6 + a.id) * 0.08;
          pp.torso.rotation.x = 0.2 + Math.sin(t * 1.7 + a.id) * 0.025;
          pp.head.rotation.x = 0.12;
          pp.head.rotation.y = Math.sin(t * 1.2 + a.id) * 0.12;
        }
      } else if (a.working > 0) {
        g.rotation.y = a.facing + (a.action === 'socialize' ? Math.sin(t * 2 + a.id) * 0.4 : 0);
        if (a.action === 'preach') {
          g.rotation.y = a.facing;
          const s = Math.sin(t * 5 + a.id * 1.5);
          pp.armR.rotation.x = -1.25 + s * 0.25; pp.armR.rotation.z = 0.35;
          pp.armL.rotation.x = -0.55 + Math.cos(t * 4.2 + a.id) * 0.3; pp.armL.rotation.z = -0.3;
          pp.head.rotation.y = Math.sin(t * 2.8 + a.id) * 0.12;
          bob = Math.abs(Math.sin(t * 4.6 + a.id) * 0.025);
        } else if (a.action === 'moot') {
          g.rotation.y = a.facing + Math.sin(t * 1.2 + a.id) * 0.04;
          pp.armL.rotation.x = -0.18; pp.armR.rotation.x = -0.18;
          bob = Math.sin(t * 1.4 + a.id) * 0.012;
        } else if (dueling) {
          const tt = t * 11 + a.id * 1.7;
          const sw = Math.sin(tt);
          const tgt = a.target;
          if (tgt && !tgt.dead) g.rotation.y = Math.atan2(tgt.x - a.x, tgt.z - a.z);
          const face = g.rotation.y;
          const lunge = Math.max(0, sw) * 0.16;
          g.position.x = a.x + Math.sin(face) * lunge;
          g.position.z = a.z + Math.cos(face) * lunge;
          pp.torso.rotation.y = sw * 0.24;
          pp.torso.rotation.x = -0.06 + Math.max(0, sw) * 0.1;
          if (a.weapon) {
            pp.armR.rotation.x = -1.35 - Math.max(0, sw) * 0.7 + Math.sin(tt + 1.3) * 0.35;
            pp.armR.rotation.z = 0.28 + sw * 0.32;
            pp.armL.rotation.x = -0.95 + Math.cos(tt) * 0.25;
            pp.armL.rotation.z = -0.32;
          } else {
            pp.armR.rotation.x = -1.1 - Math.max(0, Math.sin(tt)) * 0.9;
            pp.armL.rotation.x = -1.1 - Math.max(0, Math.sin(tt + Math.PI)) * 0.9;
            pp.armR.rotation.z = 0.18; pp.armL.rotation.z = -0.18;
          }
          pp.legL.rotation.x = -0.22 + sw * 0.12;
          pp.legR.rotation.x = 0.22 - sw * 0.12;
          pp.head.rotation.y = sw * 0.12;
          bob = Math.abs(sw) * 0.045;
        } else if (chop) {
          g.rotation.y = a.facing;
          const sw = Math.sin(t * 7.2 + a.id * 1.8);
          const up = 0.5 + 0.5 * sw;
          pp.armR.rotation.x = -0.95 - up * 1.25;
          pp.armR.rotation.z = 0.2;
          pp.armL.rotation.x = -0.75 - up * 1.05;
          pp.armL.rotation.z = -0.28;
          pp.torso.rotation.x = 0.14 - up * 0.18;
          pp.torso.rotation.y = sw * 0.1;
          pp.legL.rotation.x = -0.12; pp.legR.rotation.x = 0.12;
          bob = -Math.max(0, sw) * 0.05;
        } else if (mine) {
          g.rotation.y = a.facing;
          const sw = Math.sin(t * 8.5 + a.id * 1.6);
          const strike = Math.max(0, sw);
          pp.armR.rotation.x = -1.45 - strike * 0.85;
          pp.armR.rotation.z = 0.1;
          pp.armL.rotation.x = -0.85 - strike * 0.5;
          pp.torso.rotation.x = 0.12 + strike * 0.22;
          pp.torso.rotation.y = sw * 0.08;
          bob = -strike * 0.045;
        } else if (dig) {
          g.rotation.y = a.facing;
          const sw = Math.sin(t * 6.5 + a.id * 1.8);
          pp.torso.rotation.x = 0.35 + sw * 0.12;
          pp.armR.rotation.x = -0.55 + sw * 0.45;
          pp.armL.rotation.x = -0.35 - sw * 0.25;
          pp.legL.rotation.x = -0.18; pp.legR.rotation.x = 0.16;
          bob = -0.03 + sw * 0.015;
        } else if (forage) {
          g.rotation.y = a.facing;
          const sw = Math.sin(t * 5.2 + a.id * 1.4);
          pp.torso.rotation.x = 0.42 + sw * 0.08;
          pp.armR.rotation.x = -0.5 + sw * 0.35;
          pp.armL.rotation.x = -0.35 - sw * 0.25;
          pp.legL.rotation.x = sw * 0.08; pp.legR.rotation.x = -sw * 0.06;
          bob = -0.03 + Math.abs(sw) * 0.01;
        } else if (building) {
          const sw = Math.sin(t * 8.8 + a.id * 1.5);
          const strike = Math.max(0, sw);
          pp.armR.rotation.x = -1.1 - strike * 0.65;
          pp.armR.rotation.z = 0.2;
          pp.armL.rotation.x = -0.4 + Math.sin(t * 4.4 + a.id) * 0.2;
          pp.torso.rotation.x = 0.08 + strike * 0.16;
          bob = -strike * 0.03;
        } else if (a.action === 'attack') {
          const sw = Math.sin(t * 10.5 + a.id * 1.7);
          pp.armR.rotation.x = -1.25 + sw * 0.95;
          pp.armL.rotation.x = -0.35;
          pp.torso.rotation.y = sw * 0.12;
        } else if (a.action === 'gather') {
          const sw = Math.sin(t * 9.5 + a.id * 1.7);
          pp.armR.rotation.x = -1.15 + sw * 0.85;
          pp.armL.rotation.x = -0.35 + sw * 0.2;
          pp.torso.rotation.x = 0.1;
        } else if (a.action === 'socialize') {
          pp.armL.rotation.z = -0.55 + Math.sin(t * 4 + a.id) * 0.5;
          pp.armR.rotation.z = 0.55 + Math.sin(t * 4 + a.id + 2) * 0.5;
          pp.head.rotation.y = Math.sin(t * 2.6 + a.id) * 0.24;
          bob = Math.abs(Math.sin(t * 4.5 + a.id)) * 0.05;
        } else {
          const sw = Math.sin(t * 7 + a.id * 2.1);
          pp.armR.rotation.x = -0.85 + sw * 0.65;
          pp.armL.rotation.x = -0.25 + sw * 0.2;
          pp.torso.rotation.x = 0.06;
          bob = -Math.abs(sw) * 0.02;
        }
      } else {
        g.rotation.y = a.facing + Math.sin(t * 0.55 + a.id) * 0.06;
        const breathe = Math.sin(t * 1.6 + a.id) * 0.02;
        if (frontCarry) {
          pp.armL.rotation.x = -0.8 + breathe; pp.armR.rotation.x = -0.8 - breathe;
          pp.armL.rotation.z = -0.26; pp.armR.rotation.z = 0.26;
          pp.torso.rotation.x = 0.05;
        } else {
          pp.armR.rotation.x = Math.sin(t * 1.3 + a.id) * 0.05;
          pp.armL.rotation.x = -Math.sin(t * 1.1 + a.id) * 0.04;
        }
        pp.head.rotation.y = Math.sin(t * 0.7 + a.id) * 0.22;
        pp.head.rotation.x = Math.sin(t * 1.1 + a.id) * 0.035;
        bob = breathe;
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
    const day = env.dayFactor, night = env.nightFactor;
    const palette = this.seasonPalettes[clamp(Math.round(env.seasonIndex || 0), 0, 3)];
    const c1 = this._c1 || (this._c1 = new THREE.Color());
    const c2 = this._c2 || (this._c2 = new THREE.Color());
    const c3 = this._c3 || (this._c3 = new THREE.Color());
    const c4 = this._c4 || (this._c4 = new THREE.Color());
    const tg = this.gradeTarget;
    // time-of-day background blend with seasonal sky colours
    const sky = this._sky || (this._sky = new THREE.Color());
    if (day <= 0.02) sky.setHex(palette.nightBg);
    else {
      sky.setHex(palette.nightBg).lerp(c1.setHex(palette.duskBg), clamp01(day * 2.15 - 0.12)).lerp(c2.setHex(palette.dayBg), day);
    }
    tg.bg.copy(sky);
    tg.fog.copy(c4).lerp(c1.setHex(env.winter ? 0x9fb3c7 : 0x101722), env.winter ? env.snowCover * 0.26 : 0.09);
    tg.tint.setRGB(palette.tint[0], palette.tint[1], palette.tint[2]);
    if (env.snowCover > 0.02) tg.tint.lerp(c1.setHex(0xe6eff8), Math.min(0.68, env.snowCover * 0.78));
    if (env.mud > 0.2) tg.tint.multiplyScalar(1 - env.mud * 0.13);
    if (env.drought) tg.tint.lerp(c1.setHex(0xd8c392), 0.22);
    if (env.bounty) tg.tint.lerp(c1.setHex(0xbfe0a0), 0.16);
    if (day > 0.35) tg.sun.setHex(palette.sunDay).lerp(c1.setHex(palette.sunDusk), Math.max(0, 1 - day * 1.8));
    else tg.sun.setHex(0x6f8fc9).lerp(c1.setHex(palette.sunDusk), day * 0.7);
    tg.hemiSky.setHex(palette.hemiSky).lerp(c1.setHex(0x6f84a4), night * 0.62);
    tg.hemiGround.setHex(palette.hemiGround);
    tg.water.setHex(env.frozen ? 0x9dc3d2 : (env.mud > 0.5 ? 0x5b6e68 : palette.water));
    tg.mist.setHex(palette.mist).lerp(c1.setHex(0x8fa6be), night * 0.3);
    if (!this.gradeInit) {
      this.gradeInit = true;
      this.gradeColor.bg.copy(tg.bg); this.gradeColor.fog.copy(tg.fog); this.gradeColor.sun.copy(tg.sun);
      this.gradeColor.hemiSky.copy(tg.hemiSky); this.gradeColor.hemiGround.copy(tg.hemiGround); this.gradeColor.water.copy(tg.water);
      this.gradeColor.tint.copy(tg.tint); this.gradeColor.mist.copy(tg.mist);
    } else {
      const k = 1 - Math.exp(-dt * 1.35);
      this.gradeColor.bg.lerp(tg.bg, k); this.gradeColor.fog.lerp(tg.fog, k); this.gradeColor.sun.lerp(tg.sun, k);
      this.gradeColor.hemiSky.lerp(tg.hemiSky, k); this.gradeColor.hemiGround.lerp(tg.hemiGround, k); this.gradeColor.water.lerp(tg.water, k);
      this.gradeColor.tint.lerp(tg.tint, k); this.gradeColor.mist.lerp(tg.mist, k);
    }
    const gc = this.gradeColor;
    this.scene.background.copy(gc.bg);
    this.scene.fog.color.copy(gc.fog);
    this.scene.fog.density = env.fog + (env.snow > 0.2 ? 0.0022 : 0) + (env.rain > 0.2 ? 0.0008 : 0);
    this.groundMat.color.copy(gc.tint);
    // Slick mud sheen: rain, thaw mud and spring damp lower roughness and deepen the normal relief
    const slickWet = clamp01((env.rain || 0) * 0.85 + (env.mud || 0) * 0.55 + (env.seasonIndex === 0 ? 0.12 : 0));
    this.groundMat.roughness = clamp(1.0 - (env.mud || 0) * 0.34 - env.snowCover * 0.2 - (env.rain || 0) * 0.16, 0.4, 1.0);
    if (this.groundMat.normalScale) this.groundMat.normalScale.set(0.9 + slickWet * 0.55, 0.9 + slickWet * 0.55);
    this.mats.wood.roughness = 1 - slickWet * 0.2;
    this.mats.woodDark.roughness = 0.94 - slickWet * 0.16;
    this.mats.stone.roughness = 1 - slickWet * 0.28;
    this.mats.stoneDark.roughness = 1 - slickWet * 0.28;
    this.mats.stoneWall.roughness = 1 - slickWet * 0.28;
    this.updateTerrainSnow(env);
    // seasonal foliage colours
    const seasonIdx = clamp(Math.round(env.seasonIndex || 0), 0, 3);
    const foliageK = 1 - Math.exp(-dt * 1.5);
    for (const entry of this.foliageMats) {
      c1.copy(entry.colors[seasonIdx]);
      if (env.snowCover > 0.05) c1.lerp(c2.setHex(0xdce8f0), Math.min(0.42, env.snowCover * 0.48));
      entry.mat.color.lerp(c1, foliageK);
    }
    if (this.tuftMat) {
      c1.setHex([0x5f7c42, 0x617f40, 0x8a7a3f, 0x7f8674][seasonIdx]);
      if (env.snowCover > 0.05) c1.lerp(c2.setHex(0xdde8ef), Math.min(0.5, env.snowCover * 0.55));
      this.tuftMat.color.lerp(c1, foliageK);
    }
    // cliff strata and snow caps
    this.mats.cliffA.color.setHex(0x6b665d).lerp(c1.setHex(0xdfe9f1), Math.min(0.45, env.snowCover * 0.4));
    this.mats.cliffB.color.setHex(0x8a7e6d).lerp(c1.setHex(0xe4edf4), Math.min(0.35, env.snowCover * 0.3));
    this.mats.cliffC.color.setHex(0xa6987f).lerp(c1.setHex(0xeef4fa), Math.min(0.8, env.snowCover * 0.82));
    // water — procedural flow shader with depth tint, shoreline foam and frozen state
    const wu = this.waterMat.uniforms;
    wu.uTime.value = this.clock;
    wu.uShallow.value.copy(gc.water).lerp(c1.setHex(0x9fd3d1), 0.35);
    wu.uDeep.value.copy(gc.water).multiplyScalar(0.52);
    wu.uFoam.value.setHex(env.frozen ? 0xe8f5ff : 0xdff0f2);
    wu.uFrozen.value = env.frozen ? 1 : 0;
    wu.uOpacity.value = env.frozen ? 0.55 : 0.88;
    this.water.visible = true;
    this.ice.visible = env.frozen;
    if (env.frozen) this.ice.material.opacity = 0.78;
    // sun & sky lights with lower, raking angles for longer shadows
    const hour = env.hour;
    const t = (hour - 6) / 12;
    const elev = Math.max(0.16, Math.sin(Math.max(0, Math.min(1, t)) * Math.PI));
    this.sun.color.copy(gc.sun);
    this.sun.intensity = Math.max(0.46, Math.max(0.64, day * 3.0 + 0.46) - (env.rain + env.snow) * 0.22);
    const tx = this.target.x, tz = this.target.z;
    const sunAz = Math.min(0.98, Math.max(0.02, (hour - 5.5) / 15));
    const sx = Math.cos(Math.PI - Math.PI * sunAz) * 46;
    const sz = Math.sin(Math.PI - Math.PI * sunAz) * 46;
    const sunHeight = 10 + elev * (env.seasonIndex === 3 ? 23 : 29);
    this.sun.position.set(tx + sx, sunHeight, tz + sz + 4);
    this.sunTarget.position.set(tx, 0, tz);
    this.sun.target = this.sunTarget;
    const half = Math.min(70, Math.max(30, 34 / Math.max(0.6, this.zoom)));
    const sc = this.sun.shadow.camera;
    sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.near = 1; sc.far = 220; sc.updateProjectionMatrix();
    this.hemi.color.copy(gc.hemiSky);
    this.hemi.groundColor.copy(gc.hemiGround);
    this.hemi.intensity = 0.74 + day * 0.32 + (env.snow > 0.2 ? 0.07 : 0);
    this.moon.intensity = 0.86 * night + (env.winter ? 0.08 : 0);
    this.moon.position.set(tx - 26, 36, tz - 20);
    this.renderer.toneMappingExposure = 1.06 + day * 0.15 + (env.snow > 0.2 ? 0.05 : 0) + (env.seasonIndex === 2 ? 0.04 : 0);
    this.mats.windowGlow.emissiveIntensity = 0.12 + night * 2.2 + (env.rain + env.snow) * 0.38;
    // weather, mist, embers, sparks and seasonal grade overlay
    this.syncWeather(dt, env, tx, tz);
    this.syncParticles(dt, env);
    this.syncMist(dt, env, tx, tz);
    this.syncFogLayers(dt, env, tx, tz);
    this.syncAtmosphere(dt, env, tx, tz);
    this.syncGrade(env, palette, day);
    // firelight pool
    this.syncLights(env);
    for (const [id, g] of this.monolithViews) g.rotation.y = 0.08 * Math.sin(this.clock * 0.2 + id);
  }

  updateTerrainSnow(env) {
    if (!this.terrain || !this.terrainBaseColors) return;
    const mix = clamp01(env.snowCover);
    const key = `${Math.round(mix * 48)}|${env.seasonIndex}`;
    if (key === this.terrainShadeKey) return;
    this.terrainShadeKey = key;
    const attr = this.terrain.geometry.attributes.color;
    const arr = attr.array, base = this.terrainBaseColors;
    const m = Math.min(0.84, mix * 0.94);
    const inv = 1 - m;
    const sr = 0.94, sg = 0.97, sb = 1.0;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i] = base[i] * inv + sr * m;
      arr[i + 1] = base[i + 1] * inv + sg * m;
      arr[i + 2] = base[i + 2] * inv + sb * m;
    }
    attr.needsUpdate = true;
  }

  syncTiltShift() {
    if (!this.tiltEl) this.tiltEl = document.getElementById('tiltShift');
    if (!this.tiltEl) return;
    // Subtle tilt-shift: strongest at the far edges of the isometric frame, easing off when zoomed right in
    const zoomedOut = 1 - clamp01(this.zoom / 1.15);
    const blur = clamp(1.1 + zoomedOut * 1.55 + (this.sim.env.rain || 0) * 0.2, 1.0, 3.0);
    const key = Math.round(blur * 12);
    if (key === this.tiltKey) return;
    this.tiltKey = key;
    this.tiltEl.style.setProperty('--tilt-blur', blur.toFixed(2) + 'px');
  }

  syncGrade(env, palette, day) {
    if (!this.gradeEl) this.gradeEl = document.getElementById('grade');
    if (!this.gradeEl) return;
    const key = `${env.seasonIndex}|${Math.round(day * 16)}|${env.rain > 0.15 ? 1 : 0}|${env.snow > 0.15 ? 1 : 0}`;
    if (key === this.gradeKey) return;
    this.gradeKey = key;
    let op = 0.62 + day * 0.26;
    if (env.nightFactor > 0.55) op *= 0.72;
    if (env.rain > 0.15) op *= 0.78;
    if (env.snow > 0.15) op = Math.min(0.95, op + 0.08);
    this.gradeEl.style.background = palette.grade;
    this.gradeEl.style.opacity = op.toFixed(2);
  }

  syncWeather(dt, env, tx, tz) {
    const rainOn = env.rain > 0.03;
    const snowOn = env.snow > 0.03;
    if (rainOn) {
      const r = this.rain; r.lines.visible = true; r.mat.opacity = 0.5 * Math.min(1, env.rain * 1.5);
      const wind = 0.18 + Math.sin(this.clock * 0.3) * 0.1;
      for (let i = 0; i < r.count; i++) {
        const o = i * 4;
        let x = r.drops[o], y = r.drops[o + 1] - dt * (15 + r.drops[o + 3] * 10), z = r.drops[o + 2];
        if (y < -1) { y = 20 + Math.random() * 6; x = tx + (Math.random() - 0.5) * 48; z = tz + (Math.random() - 0.5) * 48; }
        if (x < tx - 26) x += 52; else if (x > tx + 26) x -= 52;
        if (z < tz - 26) z += 52; else if (z > tz + 26) z -= 52;
        r.drops[o] = x; r.drops[o + 1] = y; r.drops[o + 2] = z;
        const k = i * 6;
        const len = 0.72 + r.drops[o + 3] * 0.45;
        r.pos[k] = x; r.pos[k + 1] = y; r.pos[k + 2] = z;
        r.pos[k + 3] = x - wind * 0.5; r.pos[k + 4] = y - len; r.pos[k + 5] = z + 0.08;
      }
      r.lines.geometry.attributes.position.needsUpdate = true;
    } else this.rain.lines.visible = false;
    if (snowOn) {
      const s = this.snow; s.pts.visible = true; s.mat.opacity = 0.88 * Math.min(1, env.snow * 1.5);
      for (let i = 0; i < s.count; i++) {
        let x = s.pos[i * 3], y = s.pos[i * 3 + 1] - dt * (1.5 + s.speeds[i] * 1.2), z = s.pos[i * 3 + 2];
        x += Math.sin(this.clock * 1.1 + i * 0.7) * dt * 0.55 + dt * 0.08;
        if (y < -0.5) { y = 18 + Math.random() * 7; x = tx + (Math.random() - 0.5) * 46; z = tz + (Math.random() - 0.5) * 46; }
        if (x < tx - 25) x += 50; else if (x > tx + 25) x -= 50;
        if (z < tz - 25) z += 50; else if (z > tz + 25) z -= 50;
        s.pos[i * 3] = x; s.pos[i * 3 + 1] = y; s.pos[i * 3 + 2] = z;
      }
      s.pts.geometry.attributes.position.needsUpdate = true;
    } else this.snow.pts.visible = false;
  }

  syncMist(dt, env, tx, tz) {
    if (!this.mistSystem) return;
    const sprites = this.mistSystem.sprites;
    const base = 0.14 + env.nightFactor * 0.13 + env.rain * 0.14 + env.snow * 0.12 + (env.hour >= 4 && env.hour < 8 ? 0.07 : 0);
    const strength = Math.min(0.55, base);
    for (const m of sprites) {
      if (!this.mistSystem.placed) {
        m.x = tx + (Math.random() - 0.5) * 68;
        m.z = tz + (Math.random() - 0.5) * 68;
      }
      m.x += (m.wind + Math.sin(this.clock * 0.12 + m.phase) * 0.08) * dt;
      m.z += m.speed * dt;
      if (m.x < tx - 36) m.x += 72; else if (m.x > tx + 36) m.x -= 72;
      if (m.z < tz - 36) m.z += 72; else if (m.z > tz + 36) m.z -= 72;
      const gy = groundHeight(m.x, m.z);
      m.sprite.position.set(m.x, gy + m.height + Math.sin(this.clock * 0.22 + m.phase) * 0.22, m.z);
      const sc = m.scale * (0.92 + Math.sin(this.clock * 0.16 + m.phase) * 0.08);
      m.sprite.scale.set(sc, sc * 0.42, 1);
      m.mat.color.copy(this.gradeColor.mist);
      m.mat.opacity = Math.min(0.6, strength * m.strength * (0.7 + 0.3 * Math.sin(this.clock * 0.19 + m.phase)));
      m.sprite.visible = m.mat.opacity > 0.014;
    }
    this.mistSystem.placed = true;
  }

  syncFogLayers(dt, env, tx, tz) {
    if (!this.fogLayers || !this.fogLayers.length) return;
    const dawn = env.hour >= 4 && env.hour < 9 ? 0.1 : (env.hour >= 18 && env.hour < 22 ? 0.07 : 0);
    const base = 0.055 + (env.rain || 0) * 0.17 + (env.snow || 0) * 0.1 + env.nightFactor * 0.06 + dawn + (env.seasonIndex === 2 ? 0.08 : 0);
    const strength = clamp(base, 0.035, 0.32);
    const gy = groundHeight(tx, tz);
    for (const L of this.fogLayers) {
      const u = L.mat.uniforms;
      u.uTime.value = this.clock;
      u.uColor.value.copy(this.gradeColor.mist);
      u.uOpacity.value = strength * (0.82 + 0.18 * Math.sin(this.clock * 0.11 + L.phase));
      L.mesh.position.set(
        tx + Math.sin(this.clock * 0.045 + L.phase) * L.sway,
        gy + L.height + Math.sin(this.clock * 0.08 + L.phase) * 0.18,
        tz + Math.cos(this.clock * 0.04 + L.phase) * L.sway,
      );
      L.mesh.visible = u.uOpacity.value > 0.008;
    }
  }

  spawnSmokeParticle(S, p, tx, tz) {
    const total = this.fireSources.length + this.smokeSources.length;
    if (!total) { p.active = false; return false; }
    let sx = 0, sy = 0, sz = 0, sc = 1, found = false;
    for (let tries = 0; tries < 5 && !found; tries++) {
      const k = Math.floor(Math.random() * total);
      if (k < this.fireSources.length) {
        const f = this.fireSources[k];
        if (f.smoke === false || f.worldX == null) continue;
        sx = f.worldX; sy = f.worldY + 0.55 * (f.scale || 1); sz = f.worldZ; sc = f.scale || 1;
      } else {
        const m = this.smokeSources[k - this.fireSources.length];
        sx = m.worldX; sy = m.worldY; sz = m.worldZ; sc = (m.scale || 1);
      }
      if (Math.abs(sx - tx) < 38 && Math.abs(sz - tz) < 38) found = true;
    }
    if (!found) return false;
    p.active = true;
    p.x = sx + (Math.random() - 0.5) * 0.28 * sc; p.y = sy + Math.random() * 0.12; p.z = sz + (Math.random() - 0.5) * 0.28 * sc;
    p.vx = (Math.random() - 0.5) * 0.26 + 0.17; p.vy = (0.52 + Math.random() * 0.55) * (0.72 + sc * 0.34); p.vz = (Math.random() - 0.5) * 0.2 + 0.08;
    p.age = 0; p.life = 2.4 + Math.random() * 2.8; p.size0 = 0.38 * sc * (0.85 + Math.random() * 0.4); p.size1 = 1.75 * sc * (0.85 + Math.random() * 0.45);
    p.alpha = 0.3 + Math.random() * 0.15; p.seed = Math.random() * 6.28;
    return true;
  }

  spawnEmberParticle(S, p, tx, tz) {
    const fires = this.fireSources;
    if (!fires.length) { p.active = false; return false; }
    let sx = 0, sy = 0, sz = 0, sc = 1, found = false;
    for (let tries = 0; tries < 4 && !found; tries++) {
      const f = fires[Math.floor(Math.random() * fires.length)];
      if (f.worldX == null) continue;
      sx = f.worldX; sy = f.worldY + 0.35 * (f.scale || 1); sz = f.worldZ; sc = f.scale || 1;
      if (Math.abs(sx - tx) < 38 && Math.abs(sz - tz) < 38) found = true;
    }
    if (!found || sc < 0.45) return false;
    p.active = true;
    p.x = sx + (Math.random() - 0.5) * 0.5 * sc; p.y = sy + Math.random() * 0.25; p.z = sz + (Math.random() - 0.5) * 0.5 * sc;
    p.vx = (Math.random() - 0.5) * 0.55 + 0.12; p.vy = (0.8 + Math.random() * 1.1) * (0.7 + sc * 0.45); p.vz = (Math.random() - 0.5) * 0.5;
    p.age = 0; p.life = 0.65 + Math.random() * 1.25; p.size0 = 0.06 + Math.random() * 0.08; p.size1 = p.size0 * 0.35;
    p.alpha = 0.9; p.seed = Math.random() * 6.28;
    return true;
  }

  spawnSparkParticle(S, p, tx, tz) {
    const fires = this.fireSources;
    if (!fires.length) { p.active = false; return false; }
    const hot = [];
    for (const f of fires) if (f.sparks && f.worldX != null && Math.abs(f.worldX - tx) < 36 && Math.abs(f.worldZ - tz) < 36) hot.push(f);
    if (!hot.length) return false;
    const f = hot[Math.floor(Math.random() * hot.length)];
    const sc = f.scale || 1;
    p.active = true;
    p.x = f.worldX + (Math.random() - 0.5) * 0.5 * sc; p.y = f.worldY + 0.45 * sc; p.z = f.worldZ + (Math.random() - 0.5) * 0.5 * sc;
    const a = Math.random() * Math.PI * 2;
    p.vx = Math.cos(a) * (0.5 + Math.random() * 1.6); p.vy = 1.1 + Math.random() * 1.9; p.vz = Math.sin(a) * (0.5 + Math.random() * 1.4);
    p.age = 0; p.life = 0.22 + Math.random() * 0.55; p.size0 = 0.055 + Math.random() * 0.075; p.size1 = p.size0 * 0.5;
    p.alpha = 1; p.seed = Math.random() * 6.28;
    return true;
  }

  syncParticles(dt, env) {
    const t = this.clock;
    const tx = this.target.x, tz = this.target.z;
    const ppu = this.pixelsPerUnit || 30;
    const day = env.dayFactor;
    const systems = [
      { S: this.smokeSystem, spawn: 'smoke', chance: 0.22 },
      { S: this.emberSystem, spawn: 'ember', chance: 0.16 },
      { S: this.sparkSystem, spawn: 'spark', chance: 0.14 },
    ];
    const trySpawn = (def, p, tx, tz) => {
      if (def.spawn === 'smoke') return this.spawnSmokeParticle(def.S, p, tx, tz);
      if (def.spawn === 'ember') return this.spawnEmberParticle(def.S, p, tx, tz);
      return this.spawnSparkParticle(def.S, p, tx, tz);
    };
    for (const def of systems) {
      const S = def.S;
      if (!S) continue;
      S.mat.uniforms.uPixelScale.value = ppu;
      const { particles, positions, sizes, alphas, colors, count } = S;
      let visibleCount = 0;
      for (let i = 0; i < count; i++) {
        const p = particles[i];
        if (!p.active && Math.random() < def.chance) trySpawn(def, p, tx, tz);
        if (!p.active) { alphas[i] = 0; positions[i * 3 + 1] = -50; continue; }
        p.age += dt;
        if (p.age >= p.life) {
          p.active = false;
          trySpawn(def, p, tx, tz);
          if (!p.active) { alphas[i] = 0; positions[i * 3 + 1] = -50; continue; }
          p.age = 0;
        }
        const k = p.age / p.life;
        const i3 = i * 3;
        if (def.spawn === 'smoke') {
          p.x += (p.vx + Math.sin(t * 0.7 + p.seed) * 0.1) * dt;
          p.y += p.vy * dt; p.vy *= (1 - 0.12 * dt);
          p.z += p.vz * dt;
          const size = p.size0 + (p.size1 - p.size0) * Math.sqrt(k);
          const alpha = p.alpha * Math.sin(Math.min(1, Math.max(0, k)) * Math.PI);
          const shade = (0.46 + day * 0.28) * (0.92 + Math.sin(p.seed) * 0.08);
          alphas[i] = alpha;
          sizes[i] = size;
          colors[i3] = shade * 1.04; colors[i3 + 1] = shade; colors[i3 + 2] = shade * 0.94;
        } else if (def.spawn === 'ember') {
          p.x += (p.vx + Math.sin(t * 3.1 + p.seed) * 0.25) * dt;
          p.y += p.vy * dt; p.vy *= (1 - 0.35 * dt);
          p.z += (p.vz + Math.cos(t * 2.7 + p.seed) * 0.2) * dt;
          alphas[i] = p.alpha * Math.pow(1 - k, 1.15);
          sizes[i] = p.size0 + (p.size1 - p.size0) * k;
          const hot = 1 - k * 0.65;
          colors[i3] = 1.0; colors[i3 + 1] = 0.34 + hot * 0.52; colors[i3 + 2] = 0.07 + hot * 0.28;
        } else {
          p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= 4.6 * dt; p.z += p.vz * dt;
          alphas[i] = p.alpha * Math.pow(1 - k, 0.8);
          sizes[i] = p.size0 + (p.size1 - p.size0) * k;
          colors[i3] = 1.0; colors[i3 + 1] = 0.92 - k * 0.25; colors[i3 + 2] = 0.55 + (1 - k) * 0.3;
        }
        positions[i3] = p.x; positions[i3 + 1] = p.y; positions[i3 + 2] = p.z;
        visibleCount++;
      }
      S.pts.visible = visibleCount > 0;
      S.geo.attributes.position.needsUpdate = true;
      S.geo.attributes.aSize.needsUpdate = true;
      S.geo.attributes.aAlpha.needsUpdate = true;
      S.geo.attributes.aColor.needsUpdate = true;
    }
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
    const touch = this.touchMode;
    const threshold = Math.max(touch ? 34 : 20, ppu * (touch ? 0.95 : 0.52));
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
      if (Math.hypot(clientX - p.x, clientY - p.y) < Math.max(touch ? 40 : 26, ppu * (touch ? 1.75 : 1.3))) return { type: 'monolith', monolith: m };
    }
    let bestS = null; bestD = 1e9;
    for (const s of this.sim.structures) {
      const meta = STRUCTURES[s.type];
      const p = this.projectPoint(s.x, groundHeight(s.x, s.z) + (s.built ? 0.8 : 0.5), s.z);
      const r = Math.max(touch ? 30 : 20, ppu * (s.built ? (meta.radius || 2) * (touch ? 0.86 : 0.62) : (touch ? 1.25 : 0.9)));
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
      this.stopCameraOrbit();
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
          this.targetGoal.x = clamp(this.targetGoal.x - (pg.x - p.g.x), -WORLD_LIMIT, WORLD_LIMIT);
          this.targetGoal.z = clamp(this.targetGoal.z - (pg.z - p.g.z), -WORLD_LIMIT, WORLD_LIMIT);
          p.g = pg; this.followId = null;
        }
      } else if (this.pointers.size >= 2) {
        this.gestureMoved = true;
        const pts = [...this.pointers.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const midX = (pts[0].x + pts[1].x) / 2, midY = (pts[0].y + pts[1].y) / 2;
        if (this.pinchStart > 10) {
          const f = clamp(dist / this.pinchStart, 0.45, 2.4);
          this.zoomGoal = clamp(this.pinchZoom * f, 0.28, 3.3);
        }
        const mg = this.groundPoint(midX, midY);
        if (this.pinchGround) {
          this.targetGoal.x = clamp(this.targetGoal.x - (mg.x - this.pinchGround.x), -WORLD_LIMIT, WORLD_LIMIT);
          this.targetGoal.z = clamp(this.targetGoal.z - (mg.z - this.pinchGround.z), -WORLD_LIMIT, WORLD_LIMIT);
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
      this.stopCameraOrbit();
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.04 : 0.0012));
      this.zoomGoal = clamp(this.zoomGoal * factor, 0.28, 3.3);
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
      const poly = holdingVoronoiCell(h, this.sim.holdings, WORLD_LIMIT);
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
    const owner = h.ownerClan && this.sim.clanMap[h.ownerClan] ? this.sim.clanMap[h.ownerClan].name : (status.key === 'unclaimed' ? 'Unclaimed' : (status.key === 'vacant' ? 'No lord' : 'Crown'));
    ctx.font = '600 12.5px ui-monospace, monospace'; ctx.fillStyle = borderCss;
    ctx.fillText(`${owner} · ${status.label}`, 20, 55);
    ctx.font = '600 13px ui-monospace, monospace'; ctx.fillStyle = '#ecd08d';
    if (status.key === 'unclaimed') ctx.fillText('Open land · no banner', 20, 77);
    else ctx.fillText(`Wealth ${Math.round(h.wealth)} · Garrison ${h.garrison || 0}${h.muster ? ' +' + h.muster : ''}`, 20, 77);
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
      const clanColor = h.ownerClan && this.sim.clanMap[h.ownerClan] ? parseHexColor(this.sim.clanMap[h.ownerClan].tint) : (status.key === 'unclaimed' ? status.color : 0xc9a25c);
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
    this.targetGoal.x = clamp(x, -WORLD_LIMIT, WORLD_LIMIT);
    this.targetGoal.z = clamp(z, -WORLD_LIMIT, WORLD_LIMIT);
    if (zoom) this.zoomGoal = clamp(zoom, 0.28, 3.3);
    this.followId = null;
    this.orbitActive = false;
  }

  cycleCameraPreset() {
    const p = this.viewPresets[this.presetIndex % this.viewPresets.length];
    this.presetIndex = (this.presetIndex + 1) % this.viewPresets.length;
    this.targetGoal.set(clamp(p.x, -WORLD_LIMIT, WORLD_LIMIT), 0, clamp(p.z, -WORLD_LIMIT, WORLD_LIMIT));
    this.zoomGoal = clamp(window.innerWidth < 760 ? p.zoom * 0.72 : p.zoom, 0.28, 3.3);
    this.camYawGoal = p.yaw;
    this.camElevGoal = p.elev;
    this.orbitActive = true;
    this.orbitSpeed = p.orbit;
    this.orbitPhase = 0;
    this.followId = null;
    return p.name;
  }

  stopCameraOrbit() {
    if (!this.orbitActive) return;
    this.orbitActive = false;
    this.camYawGoal = this.camYaw;
  }

  resetCamera() {
    this.targetGoal.set(0, 0, 0);
    this.zoomGoal = this.defaultZoom;
    this.camYawGoal = Math.PI / 4;
    this.camElevGoal = 0.73;
    this.orbitActive = false;
    this.orbitSpeed = 0;
    this.presetIndex = 0;
    this.followId = null;
    this.selected = null;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, w < 760 ? 1.5 : 1.8));
    this.renderer.setSize(w, h, false);
    this.setCameraFrustum();
    this.resizeAOTarget();
  }

  // ---------------------------------------------------------------------------
  // Sync & render
  // ---------------------------------------------------------------------------

  sync(dt, initial = false) {
    this.clock += dt;
    // follow agent
    if (this.followId != null) {
      const a = this.sim.agent(this.followId);
      if (a && !a.dead) { this.targetGoal.x = clamp(a.x, -WORLD_LIMIT, WORLD_LIMIT); this.targetGoal.z = clamp(a.z, -WORLD_LIMIT, WORLD_LIMIT); }
      else this.followId = null;
    }
    const k = 1 - Math.exp(-dt * 7.5);
    this.target.x += (this.targetGoal.x - this.target.x) * k;
    this.target.z += (this.targetGoal.z - this.target.z) * k;
    this.zoom += (this.zoomGoal - this.zoom) * (1 - Math.exp(-dt * 8));
    if (this.orbitActive) { this.camYawGoal += this.orbitSpeed * dt; this.orbitPhase += dt; }
    const dyaw = Math.atan2(Math.sin(this.camYawGoal - this.camYaw), Math.cos(this.camYawGoal - this.camYaw));
    this.camYaw += dyaw * (1 - Math.exp(-dt * 2.8));
    this.camElev += (this.camElevGoal - this.camElev) * (1 - Math.exp(-dt * 2.6));
    if (initial) { this.target.copy(this.targetGoal); this.zoom = this.zoomGoal; this.camYaw = this.camYawGoal; this.camElev = this.camElevGoal; }
    this.setCameraFrustum();
    const orbitR = 64.2;
    const horiz = Math.cos(this.camElev) * orbitR;
    this.camera.position.set(
      this.target.x + Math.sin(this.camYaw) * horiz,
      Math.sin(this.camElev) * orbitR + 0.8,
      this.target.z + Math.cos(this.camYaw) * horiz,
    );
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
    this.syncTiltShift();
  }

  render() {
    if (!this.aoEnabled || !this.aoTarget || !this.aoQuadMat) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    // Ambient occlusion depth pass: render occlusion geometry into a reduced-resolution depth target.
    const hidden = [];
    this.scene.traverse((o) => {
      if (!o.visible) return;
      if (o.isSprite || o.isPoints || o.isLine || o.isLineSegments) {
        o.visible = false; hidden.push(o);
      } else if (o.isMesh && o.material && o.material.transparent) {
        o.visible = false; hidden.push(o);
      }
    });
    const prevOverride = this.scene.overrideMaterial;
    this.scene.overrideMaterial = this.aoDepthMat;
    this.renderer.setRenderTarget(this.aoTarget);
    this.renderer.clear(true, true, true);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.scene.overrideMaterial = prevOverride;
    for (const o of hidden) o.visible = true;
    // Main scene pass.
    this.renderer.render(this.scene, this.camera);
    // Composite depth-derived ambient occlusion over the frame.
    const u = this.aoQuadMat.uniforms;
    const scale = this.aoTargetSize.w / Math.max(1, window.innerWidth);
    const ppu = this.pixelsPerUnit || 30;
    u.uRadius.value = clamp(ppu * scale * 1.35, 1.6, 16);
    u.uStrength.value = this.sim.env.nightFactor > 0.55 ? 0.5 : 0.64;
    u.uBias.value = 0.0016;
    u.uRange.value = 0.022;
    const prevAutoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.renderer.render(this.aoQuadScene, this.aoQuadCamera);
    this.renderer.autoClear = prevAutoClear;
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
  if (!h.ownerClan && !h.crownDomain && !h.lordId && h.fealty === 'unclaimed') return { key: 'unclaimed', label: 'Unclaimed', color: 0x8ea08a };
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
