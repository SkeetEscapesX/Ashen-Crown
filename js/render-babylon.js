// Ashen Crown — Babylon.js WebGL2 renderer
// Isometric tactical diorama: CSM soft shadows, SSAO2, PBR mud/stone/timber,
// ACES tone mapping, hearth glow, layered ground mist, smoke plumes and rain/snow.
// Implements the same AshenRenderer surface as the previous Three.js renderer so
// main.js, sim.js and ui.js stay untouched.

import {
  heightAt, groundHeight, riverX, WATER_Y, WORLD_RADIUS, WORLD_LIMIT, CLAN_DEFS, STRUCTURES,
  NEUTRAL_STONE_CIRCLE_POS, NORTHERN_CRAGS,
} from './sim.js';

const B = window.BABYLON;

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function fract(x) { return x - Math.floor(x); }
function hash2(x, y) { return fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453123); }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return (hash2(xi, yi) * (1 - u) + hash2(xi + 1, yi) * u) * (1 - v) + (hash2(xi, yi + 1) * (1 - u) + hash2(xi + 1, yi + 1) * u) * v;
}
function fbm(x, y) { return vnoise(x, y) * 0.55 + vnoise(x * 2.03 + 3, y * 2.03 + 7) * 0.28 + vnoise(x * 4.1 + 11, y * 4.1 + 2) * 0.17; }
function clamp255(v) { return Math.max(0, Math.min(255, Math.round(v))); }
function c3(hex) { return B.Color3.FromHexString(typeof hex === 'number' ? '#' + hex.toString(16).padStart(6, '0') : hex); }
function lerp3(out, a, b, t) { out.r = a.r + (b.r - a.r) * t; out.g = a.g + (b.g - a.g) * t; out.b = a.b + (b.b - a.b) * t; return out; }
function rng32(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

const SEASON_PALETTES = [
  { day: 0x6b869c, dusk: 0x2e4259, night: 0x08111e, fog: 0x3f556b, water: 0x1c3d4a, trees: [0x173120, 0x23442d, 0x315c3d] },
  { day: 0x6f8da2, dusk: 0x32465e, night: 0x091320, fog: 0x405a70, water: 0x1e424f, trees: [0x193623, 0x264a32, 0x355f42] },
  { day: 0x74909a, dusk: 0x3a4a58, night: 0x08121c, fog: 0x4b5a62, water: 0x254544, trees: [0x3a3320, 0x5c4624, 0x6f5427] },
  { day: 0x7c96ac, dusk: 0x2c425c, night: 0x07101c, fog: 0x48607a, water: 0x214552, trees: [0x1b3236, 0x264548, 0x305350] },
];

// ---------------------------------------------------------------------------
// Procedural texture helpers (albedo / normal / ORM roughness-metallic)
// ---------------------------------------------------------------------------

function makeTex(scene, name, size, fill, { srgb = true, wrap = true } = {}) {
  const dt = new B.DynamicTexture(name, size, scene, true);
  const ctx = dt.getContext();
  const img = ctx.createImageData(size, size);
  fill(img.data, size);
  ctx.putImageData(img, 0, 0);
  dt.update();
  dt.gammaSpace = srgb;
  if (wrap) { dt.wrapU = B.Texture.WRAP_ADDRESSMODE; dt.wrapV = B.Texture.WRAP_ADDRESSMODE; }
  dt.anisotropicFilteringLevel = 4;
  return dt;
}

function makeGroundTextures(scene, size) {
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * 6, v = y / size * 6;
    H[y * size + x] = fbm(u, v) + fbm(u * 3 + 17, v * 3 + 9) * 0.25;
  }
  const albedo = makeTex(scene, 'mudAlbedo', size, (data) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4, h = H[y * size + x], m = fbm(x / size * 11 + 2, y / size * 11 + 8);
      let r = 150 + (h - 0.55) * 88, g = 144 + (h - 0.55) * 78, b = 124 + (h - 0.55) * 64;
      if (m > 0.56) { const k = (m - 0.56) * 2.2; r = r * (1 - k) + 128 * k; g = g * (1 - k) + 108 * k; b = b * (1 - k) + 76 * k; }
      if (m < 0.34) { const k = (0.34 - m) * 2.4; r = r * (1 - k) + 86 * k; g = g * (1 - k) + 104 * k; b = b * (1 - k) + 88 * k; }
      const grain = (hash2(x * 0.31, y * 0.27) - 0.5) * 26;
      data[i] = clamp255(r + grain); data[i + 1] = clamp255(g + grain); data[i + 2] = clamp255(b + grain); data[i + 3] = 255;
    }
  });
  const normal = makeTex(scene, 'mudNormal', size, (data) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const hl = H[y * size + ((x + size - 1) % size)], hr = H[y * size + ((x + 1) % size)];
      const hu = H[((y + size - 1) % size) * size + x], hd = H[((y + 1) % size) * size + x];
      const dx = (hl - hr) * 3.4, dy = (hu - hd) * 3.4, len = Math.hypot(dx, dy, 1) || 1;
      data[i] = clamp255((dx / len * 0.5 + 0.5) * 255);
      data[i + 1] = clamp255((dy / len * 0.5 + 0.5) * 255);
      data[i + 2] = clamp255((1 / len * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }, { srgb: false });
  const orm = makeTex(scene, 'mudORM', size, (data) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4, h = H[y * size + x], m = fbm(x / size * 11 + 2, y / size * 11 + 8);
      const rough = clamp255(205 + (1 - m) * 40 - (h - 0.5) * 18);
      data[i] = 255; data[i + 1] = rough; data[i + 2] = 8; data[i + 3] = 255;
    }
  }, { srgb: false });
  return { albedo, normal, orm };
}

function makeWoodTextures(scene) {
  const s = 256;
  const albedo = makeTex(scene, 'woodAlbedo', s, (data) => {
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4;
      const grain = Math.sin(x * 0.34 + Math.sin(y * 0.06) * 2.2) * 0.5 + 0.5;
      const plank = (x % 32) < 2 ? 0.52 : 1;
      const n = hash2(x * 0.5, y * 0.5);
      data[i] = clamp255((82 + grain * 44 + n * 14) * plank); data[i + 1] = clamp255((58 + grain * 32 + n * 10) * plank); data[i + 2] = clamp255((39 + grain * 20 + n * 7) * plank); data[i + 3] = 255;
    }
  });
  const normal = makeTex(scene, 'woodNormal', s, (data) => {
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4;
      const grain = Math.sin(x * 0.34 + Math.sin(y * 0.06) * 2.2);
      data[i] = clamp255(128 + grain * 40); data[i + 1] = 128; data[i + 2] = clamp255(224 - grain * 26); data[i + 3] = 255;
    }
  }, { srgb: false });
  const orm = makeTex(scene, 'woodORM', s, (data) => {
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4, grain = Math.sin(x * 0.34 + Math.sin(y * 0.06) * 2.2) * 0.5 + 0.5;
      data[i] = 255; data[i + 1] = clamp255(190 + grain * 36); data[i + 2] = 6; data[i + 3] = 255;
    }
  }, { srgb: false });
  return { albedo, normal, orm };
}

function makeStoneTextures(scene) {
  const s = 256;
  const albedo = makeTex(scene, 'stoneAlbedo', s, (data) => {
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4, row = Math.floor(y / 16), off = (row % 2) * 16;
      const bx = (x + off) % 32, by = y % 16, mortar = by < 2 || bx < 2;
      const blockN = hash2(row * 13 + 1, Math.floor((x + off) / 32) * 7 + 3);
      const grain = (hash2(x * 0.41, y * 0.39) - 0.5) * 22;
      const base = mortar ? 64 : 116 + blockN * 44 + grain;
      data[i] = clamp255(base); data[i + 1] = clamp255(base * 0.985); data[i + 2] = clamp255(base * 0.93); data[i + 3] = 255;
    }
  });
  const normal = makeTex(scene, 'stoneNormal', s, (data) => {
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4, row = Math.floor(y / 16), off = (row % 2) * 16;
      const bx = (x + off) % 32, by = y % 16, mortar = by < 2 || bx < 2;
      const blockN = hash2(row * 13 + 1, Math.floor((x + off) / 32) * 7 + 3);
      const hx = mortar ? 0 : Math.cos((bx / 32) * Math.PI) * 26, hy = mortar ? 0 : Math.sin((by / 16) * Math.PI) * 26;
      data[i] = clamp255(128 + hx); data[i + 1] = clamp255(128 + hy); data[i + 2] = clamp255(mortar ? 200 : 238 - blockN * 24); data[i + 3] = 255;
    }
  }, { srgb: false });
  const orm = makeTex(scene, 'stoneORM', s, (data) => {
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4, row = Math.floor(y / 16), off = (row % 2) * 16;
      const bx = (x + off) % 32, by = y % 16, mortar = by < 2 || bx < 2;
      const blockN = hash2(row * 13 + 1, Math.floor((x + off) / 32) * 7 + 3);
      data[i] = 255; data[i + 1] = clamp255(mortar ? 240 : 196 + blockN * 32); data[i + 2] = 10; data[i + 3] = 255;
    }
  }, { srgb: false });
  return { albedo, normal, orm };
}

function makeRoofTextures(scene) {
  const s = 256;
  const albedo = makeTex(scene, 'roofAlbedo', s, (data) => {
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4, row = Math.floor(y / 12), course = (y % 12) < 2 ? 0.55 : 1;
      const off = (row % 2) * 12, cx = (x + off) % 24, cxEdge = cx < 2 ? 0.72 : 1;
      const stone = hash2(Math.floor((x + off) / 24) * 5 + 2, row * 9 + 1);
      const moss = fbm(x / 26 + 3, y / 22 + 8);
      let r = (74 + stone * 34) * course * cxEdge, g = (80 + stone * 34) * course * cxEdge, b = (72 + stone * 28) * course * cxEdge;
      if (moss > 0.56) { const k = Math.min(0.75, (moss - 0.56) * 2.6); r = r * (1 - k) + 54 * k; g = g * (1 - k) + 86 * k; b = b * (1 - k) + 42 * k; }
      data[i] = clamp255(r); data[i + 1] = clamp255(g); data[i + 2] = clamp255(b); data[i + 3] = 255;
    }
  });
  const normal = makeTex(scene, 'roofNormal', s, (data) => {
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4, row = Math.floor(y / 12), off = (row % 2) * 12;
      const cx = ((x + off) % 24) / 24;
      data[i] = clamp255(128 + Math.cos(cx * Math.PI) * 22); data[i + 1] = clamp255(128 + ((y % 12) < 2 ? 46 : -10)); data[i + 2] = 236; data[i + 3] = 255;
    }
  }, { srgb: false });
  const orm = makeTex(scene, 'roofORM', s, (data) => {
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4;
      data[i] = 255; data[i + 1] = clamp255(206 + hash2(x * 0.3, y * 0.3) * 28); data[i + 2] = 12; data[i + 3] = 255;
    }
  }, { srgb: false });
  return { albedo, normal, orm };
}

function makePuffTexture(scene, kind) {
  const s = 64;
  const dt = new B.DynamicTexture('puff_' + kind, s, scene, false);
  const ctx = dt.getContext();
  const img = ctx.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const i = (y * s + x) * 4, nx = (x + 0.5) / s * 2 - 1, ny = (y + 0.5) / s * 2 - 1;
    const d = Math.hypot(nx, ny);
    let a = Math.pow(Math.max(0, 1 - d), kind === 'spark' ? 1.8 : 1.2);
    if (kind === 'smoke' || kind === 'mist') a *= 0.55 + 0.45 * fbm(x / 12 + 4, y / 12 + 9);
    if (kind === 'rain') { const sx = Math.abs(nx) < 0.24 ? 1 : Math.max(0, 1 - Math.abs(nx) / 0.5); a = sx * Math.max(0, 1 - Math.abs(ny)); }
    img.data[i] = kind === 'spark' ? 255 : 232; img.data[i + 1] = kind === 'spark' ? 210 : 236; img.data[i + 2] = kind === 'spark' ? 140 : 240;
    img.data[i + 3] = clamp255(clamp01(a) * 255);
  }
  ctx.putImageData(img, 0, 0);
  dt.update();
  dt.hasAlpha = true;
  return dt;
}

function makePuddleTexture(scene) {
  const s = 96;
  const dt = new B.DynamicTexture('puddle', s, scene, false);
  const ctx = dt.getContext();
  const img = ctx.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const i = (y * s + x) * 4, nx = (x + 0.5) / s * 2 - 1, ny = (y + 0.5) / s * 2 - 1;
    const wob = fbm(x / 16 + 3, y / 16 + 7) * 0.22;
    const d = Math.hypot(nx, ny * 1.12) + wob - 0.1;
    const a = clamp01((0.78 - d) * 7);
    img.data[i] = 18; img.data[i + 1] = 24; img.data[i + 2] = 30; img.data[i + 3] = clamp255(a * 230);
  }
  ctx.putImageData(img, 0, 0);
  dt.update();
  dt.hasAlpha = true;
  return dt;
}

function makeWaterRipple(scene) {
  const s = 128;
  return makeTex(scene, 'waterRipple', s, (data) => {
    const H = new Float32Array(s * s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) H[y * s + x] = fbm(x / 14, y / 9) * 0.7 + fbm(x / 5 + 3, y / 5 + 1) * 0.3;
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4;
      const hl = H[y * s + ((x + s - 1) % s)], hr = H[y * s + ((x + 1) % s)];
      const hu = H[((y + s - 1) % s) * s + x], hd = H[((y + 1) % s) * s + x];
      const dx = (hl - hr) * 2.0, dy = (hu - hd) * 2.0, len = Math.hypot(dx, dy, 1) || 1;
      data[i] = clamp255((dx / len * 0.5 + 0.5) * 255); data[i + 1] = clamp255((dy / len * 0.5 + 0.5) * 255);
      data[i + 2] = clamp255((1 / len * 0.5 + 0.5) * 255); data[i + 3] = 255;
    }
  }, { srgb: false });
}

// ---------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------

export class AshenRenderer {
  constructor(canvas, sim, callbacks = {}) {
    if (!B) throw new Error('Babylon.js failed to load (vendor/babylon.js)');
    this.canvas = canvas;
    this.sim = sim;
    this.callbacks = callbacks;
    this.mobile = window.innerWidth < 760;
    this.touchMode = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
    this.clock = 0;
    this.lastTime = performance.now();
    this.agentViews = new Map();
    this.animalViews = new Map();
    this.structureViews = new Map();
    this.warbandViews = new Map();
    this.caravanViews = new Map();
    this.monolithViews = new Map();
    this.fires = [];
    this.smokeEmitters = [];
    this.mistPlanes = [];
    this.holderViews = [];
    this.holderLabels = [];
    this.selected = null;
    this.selectionIds = new Set();
    this.selectionRings = [];
    this.boxSelectMode = false;
    this.selectBoxEl = null;
    this.realmOverlay = true;
    this.followId = null;
    this.placement = null;
    this.zoomGoal = this.mobile ? 0.62 : 0.8;
    this.zoom = this.zoomGoal;
    this.defaultZoom = this.mobile ? 0.62 : 0.8;
    this.target = { x: 0, z: 0 };
    this.targetGoal = { x: 0, z: 0 };
    this.camYaw = Math.PI / 4;
    this.camYawGoal = Math.PI / 4;
    this.camElev = 0.73;
    this.camElevGoal = 0.73;
    this.orbitActive = false;
    this.orbitSpeed = 0;
    this.presetIndex = 0;
    this.viewPresets = [
      { name: 'Valley Overlook', x: 0, z: 0, zoom: this.mobile ? 0.5 : 0.72, yaw: Math.PI / 4, elev: 0.73, orbit: 0.04 },
      { name: 'Frontier Crossing', x: -6, z: 0, zoom: this.mobile ? 0.85 : 1.05, yaw: Math.PI * 0.72, elev: 0.64, orbit: -0.035 },
      { name: 'Northern Crags', x: NORTHERN_CRAGS.x, z: NORTHERN_CRAGS.z, zoom: 0.78, yaw: Math.PI * 0.2, elev: 0.68, orbit: 0.035 },
      { name: 'South-West Plains', x: -58, z: 46, zoom: 0.82, yaw: Math.PI * 0.52, elev: 0.62, orbit: -0.04 },
      { name: 'Eastern Timber', x: 64, z: 10, zoom: 0.8, yaw: Math.PI * 0.11, elev: 0.68, orbit: 0.04 },
    ];
    this.pointers = new Map();
    this.gestureMoved = false;
    this.pinchStart = 0;
    this.pinchZoom = this.zoom;
    this.pinchGround = null;
    this.pixelsPerUnit = this.mobile ? 14 : 22;
    this.resourceTimer = 0;
    this.slowTimer = 0;
    this.borderTimer = 0;
    this.roadGroups = new Map();
    this.roadTimer = 1.5;
    this.warViews = new Map();
    this.warTimer = 0;
    this.weddingViews = new Map();
    this.weddingTimer = 0;
    this.shadowTimer = 0;
    this.tiltEl = null;
    this.tiltKey = -1;
    this.ghost = null;
    this.buildGhost = null;
    this._v1 = new B.Vector3();
    this._v2 = new B.Vector3();

    this.initEngine();
    this.initScene();
    this.initTextures();
    this.initMaterials();
    this.initLights();
    this.buildTerrain();
    this.buildWater();
    this.buildPuddles();
    this.buildLonghouses();
    this.buildResources();
    this.buildRunestones();
    this.initAtmosphere();
    this.initWeather();
    this.initDOMOverlays();
    this.initPost();
    this.bindControls();
    this.sync(0.016, true);
    this.refreshShadowCasters();
  }

  // -------------------------------------------------------------------------
  // Engine, scene, camera
  // -------------------------------------------------------------------------

  initEngine() {
    this.engine = new B.Engine(this.canvas, true, { preserveDrawingBuffer: false, stencil: true, disableWebGL2Support: false }, true);
    const cap = this.mobile ? 2.5 : 2;
    this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, cap));
    this.engine.resize();
  }

  initScene() {
    this.scene = new B.Scene(this.engine);
    this.scene.fogMode = B.Scene.FOGMODE_EXP2;
    this.scene.fogColor = c3(0x28343f);
    this.scene.fogDensity = 0.006;
    this.scene.ambientColor = new B.Color3(0.07, 0.085, 0.105);
    this.scene.clearColor = new B.Color4(0.05, 0.065, 0.085, 1);
    this.scene.skipPointerMovePicking = true;
    this.scene.autoClear = true;
    const ipc = this.scene.imageProcessingConfiguration;
    ipc.toneMappingEnabled = true;
    ipc.toneMappingType = B.ImageProcessingConfiguration.TONEMAPPING_ACES;
    ipc.exposure = 1.1;
    ipc.contrast = 1.2;
    this.setupEnvironment();
    this.camera = new B.FreeCamera('isoCamera', new B.Vector3(34, 43, 34), this.scene);
    this.camera.mode = B.Camera.ORTHOGRAPHIC_CAMERA;
    this.camera.minZ = 0.5;
    this.camera.maxZ = 420;
    this.camera.setTarget(new B.Vector3(0, 0.8, 0));
    this.scene.activeCamera = this.camera;
    this.setCameraFrustum();
  }

  setupEnvironment() {
    // Prefiltered sky IBL drives ambient diffuse and specular reflections on every PBR surface.
    try {
      if (B.CubeTexture && B.CubeTexture.CreateFromPrefilteredData) {
        const ibl = B.CubeTexture.CreateFromPrefilteredData('vendor/environmentSpecular.env', this.scene);
        ibl.name = 'valleyIBL';
        this.scene.environmentTexture = ibl;
        this.scene.environmentIntensity = 0.65;
        this.envCube = ibl;
        return;
      }
    } catch (e) { console.warn('[Ashen] IBL sky unavailable, using procedural fallback', e); }
    this.makeEnvCube();
  }

  makeEnvCube() {
    // Procedural overcast fallback cube map when the prefiltered sky IBL is unavailable
    try {
      if (!B.RawCubeTexture) return;
      const size = 16;
      const faces = [];
      for (let f = 0; f < 6; f++) {
        const data = new Uint8Array(size * size * 4);
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
          const i = (y * size + x) * 4;
          let r, g, b;
          if (f === 2) { r = 96; g = 112; b = 128; }
          else if (f === 3) { r = 22; g = 20; b = 17; }
          else {
            const t = y / (size - 1);
            const hor = 1 - Math.min(1, Math.abs(t - 0.72) * 2.6);
            r = 46 + hor * 40; g = 58 + hor * 40; b = 70 + hor * 40;
            if (t > 0.78) { const k = (t - 0.78) / 0.22; r = r * (1 - k) + 24 * k; g = g * (1 - k) + 22 * k; b = b * (1 - k) + 19 * k; }
          }
          data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
        }
        faces.push(data);
      }
      const cube = new B.RawCubeTexture(this.scene, faces, size, B.Engine.TEXTUREFORMAT_RGBA, B.Engine.TEXTURETYPE_UNSIGNED_BYTE, true, false, B.Texture.TRILINEAR_SAMPLINGMODE);
      cube.gammaSpace = true;
      this.scene.environmentTexture = cube;
      this.scene.environmentIntensity = 0.7;
      this.envCube = cube;
    } catch (e) { console.warn('[Ashen] env cube unavailable', e); }
  }

  setCameraFrustum() {
    const w = window.innerWidth, h = window.innerHeight;
    this.aspect = w / Math.max(1, h);
    const viewH = (h < 640 ? 44 : 46) / this.zoom;
    const viewW = viewH * this.aspect;
    this.camera.orthoLeft = -viewW / 2;
    this.camera.orthoRight = viewW / 2;
    this.camera.orthoTop = viewH / 2;
    this.camera.orthoBottom = -viewH / 2;
    this.pixelsPerUnit = h / viewH;
  }

  initTextures() {
    const gs = this.mobile ? 256 : 384;
    this.groundTex = makeGroundTextures(this.scene, gs);
    this.woodTex = makeWoodTextures(this.scene);
    this.stoneTex = makeStoneTextures(this.scene);
    this.roofTex = makeRoofTextures(this.scene);
    this.waterRipple = makeWaterRipple(this.scene);
    this.waterRipple.uScale = 1.5; this.waterRipple.vScale = 6;
    this.puddleTex = makePuddleTexture(this.scene);
    this.smokeTex = makePuffTexture(this.scene, 'smoke');
    this.mistTex = makePuffTexture(this.scene, 'mist');
    this.sparkTex = makePuffTexture(this.scene, 'spark');
    this.rainTex = makePuffTexture(this.scene, 'rain');
    for (const t of [this.groundTex.albedo, this.groundTex.normal, this.groundTex.orm, this.woodTex.albedo, this.woodTex.normal, this.woodTex.orm, this.stoneTex.albedo, this.stoneTex.normal, this.stoneTex.orm, this.roofTex.albedo, this.roofTex.normal, this.roofTex.orm]) {
      try { t.anisotropicFilteringLevel = 8; } catch (_) { }
    }
    // Mist texture is stretched across large ground sheets
    this.mistSheetTex = this.makeMistSheetTexture();
  }

  makeMistSheetTexture() {
    const s = 128;
    const dt = new B.DynamicTexture('mistSheet', s, this.scene, false);
    const ctx = dt.getContext();
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4;
      const n = fbm(x / 22 + 4, y / 22 + 9) * 0.75 + fbm(x / 9 + 1, y / 9 + 2) * 0.25;
      const a = clamp01((n - 0.42) * 2.4) * 0.85;
      img.data[i] = 214; img.data[i + 1] = 224; img.data[i + 2] = 232; img.data[i + 3] = clamp255(a * 255);
    }
    ctx.putImageData(img, 0, 0);
    dt.update();
    dt.hasAlpha = true;
    dt.wrapU = B.Texture.WRAP_ADDRESSMODE; dt.wrapV = B.Texture.WRAP_ADDRESSMODE;
    return dt;
  }

  // -------------------------------------------------------------------------
  // PBR materials
  // -------------------------------------------------------------------------

  pbr(name, hex, rough = 0.85, metal = 0, opts = {}) {
    const m = new B.PBRMaterial(name, this.scene);
    m.albedoColor = c3(hex);
    m.metallic = metal;
    m.roughness = rough;
    m.environmentIntensity = 0.55;
    m.useHorizonOcclusion = true;
    if (opts.tex) {
      if (opts.tex.albedo) m.albedoTexture = opts.tex.albedo;
      if (opts.tex.normal) { m.bumpTexture = opts.tex.normal; m.bumpTexture.level = opts.bumpLevel || 1.0; }
      if (opts.tex.orm) {
        m.metallicTexture = opts.tex.orm;
        m.useRoughnessFromMetallicTextureGreen = true;
        m.useMetallnessFromMetallicTextureBlue = true;
        m.useRoughnessFromMetallicTextureAlpha = false;
        m.metallic = 1; m.roughness = rough;
      }
    }
    if (opts.emissive) { m.emissiveColor = c3(opts.emissive); m.emissiveIntensity = opts.emissiveIntensity || 1.4; }
    if (opts.alpha !== undefined) {
      m.alpha = opts.alpha;
      m.transparencyMode = B.PBRMaterial.PBRMATERIAL_ALPHABLEND;
      m.backFaceCulling = opts.doubleSided ? false : true;
      if (opts.albedoTexture) m.albedoTexture = opts.albedoTexture;
      if (opts.useAlphaFromAlbedo) m.useAlphaFromAlbedoTexture = true;
    }
    if (opts.doubleSided) m.backFaceCulling = false;
    if (opts.unlit) { m.unlit = true; }
    return m;
  }

  initMaterials() {
    const M = this.mats = {};
    // Terrain and stone: roughness stays inside 0.65–0.85 with zero metallic response.
    const matteStone = (m, rough) => {
      m.useRoughnessFromMetallicTextureGreen = false;
      m.useMetallnessFromMetallicTextureBlue = false;
      m.roughness = rough;
      m.metallic = 0;
      return m;
    };
    M.mud = matteStone(this.pbr('mud', 0xffffff, 0.78, 0, { tex: { albedo: this.groundTex.albedo, normal: this.groundTex.normal, orm: this.groundTex.orm }, bumpLevel: 1.2, doubleSided: true }), 0.78);
    M.groundTex = this.groundTex;
    M.wood = this.pbr('weatheredTimber', 0xb7a38d, 0.95, 0.02, { tex: { albedo: this.woodTex.albedo, normal: this.woodTex.normal, orm: this.woodTex.orm }, bumpLevel: 1.45 });
    M.woodDark = this.pbr('darkTimber', 0x53463a, 0.93, 0.02, { tex: { normal: this.woodTex.normal, orm: this.woodTex.orm }, bumpLevel: 1.2 });
    M.roof = this.pbr('mossShingle', 0xaab39f, 0.94, 0.02, { tex: { albedo: this.roofTex.albedo, normal: this.roofTex.normal, orm: this.roofTex.orm }, bumpLevel: 1.5 });
    M.stone = matteStone(this.pbr('wetStone', 0x8d887e, 0.72, 0, { tex: { albedo: this.stoneTex.albedo, normal: this.stoneTex.normal, orm: this.stoneTex.orm }, bumpLevel: 1.25 }), 0.72);
    M.stoneDark = matteStone(this.pbr('darkStone', 0x625e57, 0.78, 0, { tex: { albedo: this.stoneTex.albedo, normal: this.stoneTex.normal, orm: this.stoneTex.orm }, bumpLevel: 1.2 }), 0.78);
    M.plaster = this.pbr('plaster', 0x93866f, 0.96, 0);
    M.iron = this.pbr('iron', 0x7a7468, 0.48, 0.75);
    M.metal = this.pbr('steel', 0x9a9fa4, 0.3, 0.86);
    M.brass = this.pbr('brass', 0xbb893e, 0.25, 0.9);
    M.gold = this.pbr('gold', 0xd6ac4c, 0.25, 0.9);
    M.dirt = this.pbr('dirt', 0x4a382a, 0.85, 0);
    M.soil = this.pbr('soil', 0x3c2e22, 0.85, 0);
    M.grain = this.pbr('grain', 0xab9450, 0.92, 0);
    M.cropAlt = this.pbr('cropGreen', 0x6f8a4a, 0.95, 0);
    M.road = matteStone(this.pbr('stoneRoad', 0x77736b, 0.8, 0, { tex: { normal: this.stoneTex.normal, orm: this.stoneTex.orm }, bumpLevel: 1.05 }), 0.8);
    M.healerRed = this.pbr('healerRed', 0x9c3f36, 0.8, 0.05, { emissive: 0x2a0b08, emissiveIntensity: 0.3 });
    M.clay = this.pbr('clay', 0x97775c, 0.94, 0);
    M.hide = this.pbr('hide', 0x5e4a3a, 0.96, 0);
    M.bone = this.pbr('bone', 0xd6cfba, 0.9, 0);
    M.hay = this.pbr('hay', 0x9c8648, 0.97, 0);
    M.skin = this.pbr('skin', 0xb99677, 0.82, 0);
    M.leather = this.pbr('leather', 0x4c3729, 0.94, 0);
    M.fire = this.pbr('flame', 0xff9a3a, 0.5, 0, { emissive: 0xff7a1e, emissiveIntensity: 4.2 });
    M.fireHot = this.pbr('flameHot', 0xffdc8a, 0.4, 0, { emissive: 0xffcf6a, emissiveIntensity: 5.4 });
    M.ember = this.pbr('ember', 0xff7d26, 0.5, 0, { emissive: 0xff5a12, emissiveIntensity: 3.2 });
    M.window = this.pbr('windowGlow', 0x2e2014, 0.55, 0.05, { emissive: 0xff9a3e, emissiveIntensity: 0.7 });
    M.rune = this.pbr('rune', 0x4bc8ba, 0.4, 0.1, { emissive: 0x33b9ac, emissiveIntensity: 2.2 });
    M.runeViolet = this.pbr('runeViolet', 0x7e5fd0, 0.4, 0.1, { emissive: 0x5a34c8, emissiveIntensity: 2.6 });
    M.monolith = this.pbr('monolith', 0x090b12, 0.28, 0.4, { emissive: 0x1c0a2e, emissiveIntensity: 0.5 });
    M.water = this.pbr('riverWater', 0x1c3a42, 0.2, 0.12, { alpha: 0.88, doubleSided: true, albedoTexture: null, useAlphaFromAlbedo: false });
    M.water.bumpTexture = this.waterRipple;
    M.water.bumpTexture.level = 0.95;
    M.water.backFaceCulling = false;
    M.water.environmentIntensity = 0.55;
    M.puddle = new B.PBRMaterial('puddle', this.scene);
    M.puddle.albedoTexture = this.puddleTex;
    M.puddle.useAlphaFromAlbedoTexture = true;
    M.puddle.transparencyMode = B.PBRMaterial.PBRMATERIAL_ALPHABLEND;
    M.puddle.albedoColor = new B.Color3(0.08, 0.11, 0.14);
    M.puddle.metallic = 0.88; M.puddle.roughness = 0.09;
    M.puddle.backFaceCulling = false;
    M.puddle.environmentIntensity = 0.9;

    // Clan materials (cloth / body / banner)
    M.clan = {};
    for (const c of CLAN_DEFS) {
      const tint = c.tint, dark = c.dark;
      M.clan[c.id] = {
        cloth: this.pbr('cloth_' + c.id, tint, 0.92, 0.02),
        dark: this.pbr('cloak_' + c.id, dark, 0.95, 0.02),
        banner: this.pbr('banner_' + c.id, tint, 0.9, 0.02, { doubleSided: true, emissive: dark, emissiveIntensity: 0.25 }),
        armor: this.pbr('armor_' + c.id, 0x8d9196, 0.42, 0.72),
      };
    }
    M.treeTrunk = this.pbr('treeTrunk', 0x2d2119, 0.95, 0, { tex: { normal: this.woodTex.normal }, bumpLevel: 1.2 });
    M.treeDark = this.pbr('pineDark', 0x1b3a29, 0.95, 0);
    M.treeMid = this.pbr('pineMid', 0x264c35, 0.95, 0);
    M.treeLight = this.pbr('pineLight', 0x376246, 0.95, 0);
    M.autumn = this.pbr('autumnLeaf', 0xa97432, 0.94, 0);
    M.snow = this.pbr('snow', 0xe4edf4, 0.86, 0);
    M.ox = this.pbr('ox', 0x6f4a31, 0.95, 0);
    M.boar = this.pbr('boar', 0x40352c, 0.97, 0);
    M.berry = this.pbr('berryBush', 0x223b22, 0.95, 0);
    M.berryFruit = this.pbr('berryFruit', 0x8c2b39, 0.7, 0);
    M.marker = this.pbr('selectionRing', 0xf2c66c, 0.4, 0.3, { emissive: 0xd59a2e, emissiveIntensity: 1.6 });
    M.ring = this.pbr('ringMat', 0xf5ce72, 0.4, 0.3, { alpha: 0.9, unlit: true });
    M.ghostMat = this.pbr('ghostMat', 0x8fc46f, 0.6, 0, { alpha: 0.5, unlit: true, doubleSided: true });
    M.labelBase = new B.PBRMaterial('labelMat', this.scene);
    M.labelBase.unlit = true;
    M.labelBase.albedoColor = B.Color3.White();
    M.labelBase.emissiveColor = B.Color3.White();
    M.labelBase.useAlphaFromAlbedoTexture = true;
    M.labelBase.transparencyMode = B.PBRMaterial.PBRMATERIAL_ALPHABLEND;
    M.labelBase.backFaceCulling = false;
  }

  // -------------------------------------------------------------------------
  // Lighting: one warm fantasy sun (CSM shadows), IBL sky, local hearth lights
  // -------------------------------------------------------------------------

  initLights() {
    this.sun = new B.DirectionalLight('sun', new B.Vector3(-0.4, -1, -0.3), this.scene);
    this.sun.position = new B.Vector3(54, 78, 42);
    this.sun.diffuse = new B.Color3(1.0, 0.95, 0.85);
    this.sun.specular = new B.Color3(1.0, 0.95, 0.85);
    this.sun.intensity = 2.5;
    // Fixed cinematic sun angle: shadows never sweep or shimmer as the simulation clock runs
    this.sunFixedDir = new B.Vector3(-0.55, -0.78, -0.42).normalize();
    this.sun.direction.copyFrom(this.sunFixedDir);

    // Cascaded Shadow Maps (1024px for smooth mobile performance) with PCF + contact hardening
    this.csm = null;
    if (B.CascadedShadowGenerator) {
      const csm = new B.CascadedShadowGenerator(1024, this.sun);
      csm.numCascades = this.mobile ? 2 : 4;
      csm.lambda = 0.86;
      csm.stabilizeCascades = true;
      csm.usePercentageCloserFiltering = true;
      csm.useContactHardeningShadow = true;
      csm.contactHardeningLightSizeUVRatio = 0.1;
      csm.filteringQuality = B.ShadowGenerator.QUALITY_MEDIUM;
      csm.bias = 0.0018;
      csm.normalBias = 0.035;
      csm.shadowMaxZ = 150;
      csm.shadowMinZ = 4;
      csm.autoCalcShadowZBounds = false;
      csm.cascadeBorder = 0.12;
      csm.depthScale = 60;
      this.csm = csm;
    } else {
      const sg = new B.ShadowGenerator(1024, this.sun);
      sg.usePercentageCloserFiltering = true;
      sg.useContactHardeningShadow = true;
      sg.contactHardeningLightSizeUVRatio = 0.1;
      sg.bias = 0.003;
      this.fallbackShadow = sg;
    }

    this.fireLights = [];
    for (let i = 0; i < (this.mobile ? 3 : 5); i++) {
      const l = new B.PointLight('hearth' + i, new B.Vector3(0, 2, 0), this.scene);
      l.diffuse = c3(0xff8c3f);
      l.specular = c3(0xffa050);
      l.intensity = 0;
      l.range = 22;
      this.fireLights.push(l);
    }
    this.fireLightTimer = 0;
  }

  addShadowCaster(mesh, includeChildren = false) {
    try {
      if (mesh) mesh.receiveShadows = true;
      if (this.csm) this.csm.addShadowCaster(mesh, includeChildren);
      else if (this.fallbackShadow) this.fallbackShadow.addShadowCaster(mesh, includeChildren);
    } catch (_) { /* non-fatal */ }
  }

  // Iterate every mesh in the scene: all receive shadows, and every opaque mesh
  // is registered on the shadow generator's renderList as a caster.
  refreshShadowCasters() {
    const gen = this.csm || this.fallbackShadow;
    if (!gen || !gen.getShadowMap) return;
    const map = gen.getShadowMap();
    if (!map) return;
    const list = map.renderList || (map.renderList = []);
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      if (!m || (m.isDisposed && m.isDisposed()) || (m.getScene && !m.getScene())) list.splice(i, 1);
    }
    const registered = new Set(list);
    for (const mesh of this.scene.meshes) {
      mesh.receiveShadows = true;
      if (registered.has(mesh) || !mesh.isEnabled()) continue;
      const mat = mesh.material;
      if (!mat || mat.unlit) continue;
      const alpha = mat.alpha != null ? mat.alpha : 1;
      const blending = mat.needAlphaBlending && mat.needAlphaBlending();
      const alphaBlend = B.PBRMaterial && mat.transparencyMode === B.PBRMaterial.PBRMATERIAL_ALPHABLEND;
      if (alpha < 0.99 || blending || alphaBlend) continue;
      list.push(mesh);
    }
  }

  // -------------------------------------------------------------------------
  // World geometry
  // -------------------------------------------------------------------------

  buildTerrain() {
    const terrainSize = 2 * WORLD_RADIUS * 1.3;
    const seg = this.mobile ? 96 : 128;
    const half = terrainSize / 2;
    const n = seg + 1;
    const positions = new Float32Array(n * n * 3);
    const normals = new Float32Array(n * n * 3);
    const colors = new Float32Array(n * n * 4);
    const indices = new Uint32Array(seg * seg * 6);
    let minH = 1e9, maxH = -1e9;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = -half + (i / seg) * terrainSize, z = -half + (j / seg) * terrainSize;
      const h = heightAt(x, z);
      if (h < minH) minH = h; if (h > maxH) maxH = h;
      const k = (j * n + i) * 3;
      positions[k] = x; positions[k + 1] = h - 0.04; positions[k + 2] = z;
    }
    const baseColors = new Float32Array(n * n * 3);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = -half + (i / seg) * terrainSize, z = -half + (j / seg) * terrainSize;
      const h = heightAt(x, z);
      const e = 0.9;
      const dx = heightAt(x + e, z) - heightAt(x - e, z), dz = heightAt(x, z + e) - heightAt(x, z - e);
      const slope = Math.min(1, Math.hypot(dx, dz) / (2 * e));
      const k3 = (j * n + i) * 3;
      const nx = -dx / (2 * e), nz = -dz / (2 * e), nl = Math.hypot(nx, 1, nz) || 1;
      normals[k3] = nx / nl; normals[k3 + 1] = 1 / nl; normals[k3 + 2] = nz / nl;
      const hf = clamp01((h - minH) / Math.max(0.001, maxH - minH));
      const riverD = Math.abs(x - riverX(z)), nearRiver = clamp01(1 - riverD / 4.4);
      const nn = fbm(x * 0.16 + 13.4, z * 0.16 + 7.2);
      let r, g, b;
      if (slope > 0.3) {
        const kk = clamp01((slope - 0.3) / 0.45), base = 0.62 + nn * 0.26;
        r = (0.3 + kk * 0.16) * base; g = (0.29 + kk * 0.15) * base; b = (0.25 + kk * 0.13) * base;
      } else {
        const lush = 0.62 + nn * 0.2;
        r = 0.12 + lush * 0.13; g = 0.165 + lush * 0.15; b = 0.075 + lush * 0.07;
        if (hf < 0.16) { const kk = 1 - hf / 0.16; r += kk * 0.045; g += kk * 0.032; b += kk * 0.016; }
      }
      const bank = clamp01(1 - Math.abs(h - (WATER_Y + 0.1)) / 0.55);
      const silt = Math.max(nearRiver * 0.5, bank * 0.85);
      if (silt > 0.02) { r = r * (1 - silt) + 0.21 * silt; g = g * (1 - silt) + 0.155 * silt; b = b * (1 - silt) + 0.105 * silt; }
      const shade = 0.78 + nn * 0.34;
      baseColors[k3] = r * shade; baseColors[k3 + 1] = g * shade; baseColors[k3 + 2] = b * shade;
      const k4 = (j * n + i) * 4;
      colors[k4] = baseColors[k3]; colors[k4 + 1] = baseColors[k3 + 1]; colors[k4 + 2] = baseColors[k3 + 2]; colors[k4 + 3] = 1;
    }
    let p = 0;
    for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) {
      const a = j * n + i, b = j * n + i + 1, c = (j + 1) * n + i, d = (j + 1) * n + i + 1;
      indices[p++] = a; indices[p++] = b; indices[p++] = c;
      indices[p++] = b; indices[p++] = d; indices[p++] = c;
    }
    const mesh = new B.Mesh('terrain', this.scene);
    const vd = new B.VertexData();
    vd.uvs = new Float32Array(n * n * 2);
    for (let i = 0; i < n * n; i++) {
      vd.uvs[2 * i] = (i % n) / seg;
      vd.uvs[2 * i + 1] = Math.floor(i / n) / seg;
    }
    vd.positions = positions; vd.normals = normals; vd.colors = colors; vd.indices = indices;
    vd.applyToMesh(mesh, true);
    mesh.material = this.mats.mud;
    mesh.material.albedoTexture.uScale = 15; mesh.material.albedoTexture.vScale = 15;
    mesh.material.bumpTexture.uScale = 15; mesh.material.bumpTexture.vScale = 15;
    mesh.material.metallicTexture.uScale = 15; mesh.material.metallicTexture.vScale = 15;
    mesh.useVertexColors = true;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    this.terrain = mesh;
    this.terrainBaseColors = baseColors;
    this.terrainColors = colors;
    this.terrainColorAttr = vd.colors;
    this.terrainShadeKey = '';
  }

  updateTerrainSnow(env) {
    const mix = clamp01(env.snowCover || 0);
    const key = `${Math.round(mix * 32)}|${env.seasonIndex}`;
    if (key === this.terrainShadeKey) return;
    this.terrainShadeKey = key;
    const arr = this.terrainColors, base = this.terrainBaseColors, m = Math.min(0.82, mix * 0.92), inv = 1 - m;
    for (let i = 0; i < base.length; i += 3) {
      const k = Math.floor(i / 3) * 4;
      arr[k] = base[i] * inv + 0.92 * m;
      arr[k + 1] = base[i + 1] * inv + 0.95 * m;
      arr[k + 2] = base[i + 2] * inv + 0.99 * m;
    }
    this.terrain.updateVerticesData(B.VertexBuffer.ColorKind, arr);
  }

  buildWater() {
    const zStart = -WORLD_RADIUS * 0.96, zEnd = WORLD_RADIUS * 0.96;
    const steps = 96, halfW = 4.6;
    const positions = [], normals = [], indices = [];
    for (let i = 0; i <= steps; i++) {
      const z = zStart + (i / steps) * (zEnd - zStart);
      const x = riverX(z);
      positions.push(x - halfW, WATER_Y, z, x + halfW, WATER_Y, z);
      normals.push(0, 1, 0, 0, 1, 0);
    }
    for (let i = 0; i < steps; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    const mesh = new B.Mesh('river', this.scene);
    const vd = new B.VertexData();
    vd.uvs = [];
    for (let i = 0; i <= steps; i++) vd.uvs.push(0, i / steps, 1, i / steps);
    vd.positions = positions; vd.normals = normals; vd.indices = indices;
    vd.applyToMesh(mesh, true);
    mesh.material = this.mats.water;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    this.water = mesh;
  }

  buildPuddles() {
    const rnd = rng32(4242);
    const centers = CLAN_DEFS.filter(c => !c.hidden).map(c => c.center);
    const mats = [this.mats.puddle];
    this.puddles = [];
    for (let i = 0; i < 68; i++) {
      let x, z;
      if (i < centers.length * 14) {
        const c = centers[i % centers.length];
        const a = rnd() * Math.PI * 2, rad = 3 + rnd() * 20;
        x = c[0] + Math.cos(a) * rad; z = c[1] + Math.sin(a) * rad;
      } else {
        const a = rnd() * Math.PI * 2, rad = 8 + rnd() * (WORLD_LIMIT - 16);
        x = Math.cos(a) * rad; z = Math.sin(a) * rad;
      }
      if (heightAt(x, z) < WATER_Y + 0.05) continue;
      const w = 2.4 + rnd() * 5.2, d = 1.8 + rnd() * 3.8;
      const p = B.MeshBuilder.CreateGround('puddle' + i, { width: w, height: d, subdivisions: 1 }, this.scene);
      const hx = groundHeight(x + 0.6, z) - groundHeight(x - 0.6, z);
      const hz = groundHeight(x, z + 0.6) - groundHeight(x, z - 0.6);
      p.position.set(x, groundHeight(x, z) + 0.1, z);
      p.rotation.set(Math.atan2(hz, 1.2), 0, -Math.atan2(hx, 1.2));
      p.material = mats[0];
      p.receiveShadows = true;
      p.isPickable = false;
      this.puddles.push(p);
    }
  }

  addBox(root, mat, w, h, d, x, y, z, ry = 0, rx = 0, rz = 0) {
    const m = B.MeshBuilder.CreateBox('b', { width: w, height: h, depth: d }, this.scene);
    m.material = mat; m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.parent = root; m.isPickable = false; m.receiveShadows = true;
    if (root && root._cast !== false) this.addShadowCaster(m);
    return m;
  }

  addCyl(root, mat, dt, db, h, x, y, z, tess = 6, ry = 0, rx = 0, rz = 0) {
    const m = B.MeshBuilder.CreateCylinder('c', { diameterTop: dt, diameterBottom: db, height: h, tessellation: tess }, this.scene);
    m.material = mat; m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.parent = root; m.isPickable = false; m.receiveShadows = true;
    if (root && root._cast !== false) this.addShadowCaster(m);
    return m;
  }

  addSphere(root, mat, diameter, x, y, z, sx = 1, sy = 1, sz = 1, seg = 8) {
    const m = B.MeshBuilder.CreateSphere('s', { diameter, segments: seg }, this.scene);
    m.material = mat; m.position.set(x, y, z); m.scaling.set(sx, sy, sz);
    m.parent = root; m.isPickable = false; m.receiveShadows = true;
    if (root && root._cast !== false) this.addShadowCaster(m);
    return m;
  }

  addGableRoof(root, mat, width, rise, depth, x, y, z, ry = 0) {
    // Two sloped roof panels meeting at a ridge, with overhang matching the reference longhouses
    const half = width / 2 + 0.28;
    const angle = Math.atan2(rise, half);
    const panelLen = Math.hypot(half, rise);
    const roof = new B.TransformNode('roof', this.scene);
    roof.parent = root; roof.position.set(x, y, z); roof.rotation.y = ry;
    for (const side of [-1, 1]) {
      const p = B.MeshBuilder.CreateBox('roofPanel', { width: panelLen, height: 0.16, depth: depth + 0.5 }, this.scene);
      p.position.set(side * half * 0.5, rise * 0.5 + 0.08, 0);
      p.rotation.z = -side * angle;
      p.material = mat; p.parent = roof; p.isPickable = false; p.receiveShadows = true;
      this.addShadowCaster(p);
    }
    // Ridge beam with crossed gable horns
    const ridge = B.MeshBuilder.CreateBox('ridge', { width: 0.22, height: 0.22, depth: depth + 0.7 }, this.scene);
    ridge.position.set(0, rise + 0.12, 0); ridge.material = this.mats.woodDark; ridge.parent = roof; ridge.isPickable = false;
    this.addShadowCaster(ridge);
    for (const zz of [-1, 1]) {
      for (const s of [-1, 1]) {
        const horn = B.MeshBuilder.CreateBox('horn', { width: 0.14, height: 0.9, depth: 0.14 }, this.scene);
        horn.position.set(s * 0.22, rise + 0.5, zz * (depth / 2 + 0.15));
        horn.rotation.z = s * 0.55;
        horn.material = this.mats.woodDark; horn.parent = roof; horn.isPickable = false;
        this.addShadowCaster(horn);
      }
    }
    return roof;
  }

  addChimney(root, x, y, z) {
    this.addBox(root, this.mats.stoneDark, 0.7, 2.0, 0.7, x, y, z, 0.1);
    this.addBox(root, this.mats.stone, 0.86, 0.2, 0.86, x, y + 1.05, z, 0.1);
  }

  addBanner(root, clanId, x, y, z, height = 3.2) {
    const cm = this.mats.clan[clanId] || this.mats.clan.outlaw;
    const pole = this.addCyl(root, this.mats.woodDark, 0.09, 0.12, height, x, y + height / 2, z, 5);
    pole.parent = root;
    this.addSphere(root, this.mats.brass, 0.23, x, y + height, z);
    const flag = B.MeshBuilder.CreatePlane('banner', { width: 1.15, height: 0.72, sideOrientation: B.Mesh.DOUBLESIDE }, this.scene);
    flag.position.set(x + 0.58, y + height - 0.45, z);
    flag.rotation.y = 0.18;
    flag.material = cm.banner;
    flag.parent = root; flag.isPickable = false; flag.receiveShadows = true;
    this.addShadowCaster(flag);
    return flag;
  }

  buildLonghouses() {
    const defs = CLAN_DEFS.filter(c => !c.hidden);
    this.villageCenters = [];
    this.palisadeBodies = [];
    this.palisadeTips = [];
    for (const c of defs) {
      const [cx, cz] = c.center;
      this.villageCenters.push({ x: cx, z: cz, r: 23.5 });
      const len = Math.hypot(cx, cz) || 1;
      const ux = cx / len, uz = cz / len;
      // Hall sits on the outer edge of the village green, its door and hearth facing the central plaza
      this.buildLonghouse(c.id, cx + ux * 10.2, cz + uz * 10.2, 15, 5.2, 7.6, Math.atan2(-ux, -uz));
      this.buildClanPalisade(c.id, cx, cz, ux, uz);
    }
    this.flushPalisade();
  }

  buildClanPalisade(clanId, cx, cz, ux, uz) {
    const root = new B.TransformNode('palisade_' + clanId, this.scene);
    root.position.set(cx, 0, cz);
    const radius = 20.5;
    const gapA = Math.atan2(uz, ux);
    const segs = 236;
    const q = new B.Quaternion(0, 0, 0, 1);
    const yAxis = new B.Vector3(0, 1, 0);
    const sc = new B.Vector3(), pos = new B.Vector3(), m = new B.Matrix();
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const d = Math.abs(Math.atan2(Math.sin(a - gapA), Math.cos(a - gapA)));
      if (d < 0.14) continue;
      const rr = radius + Math.sin(i * 3.7) * 0.24;
      const wx = cx + Math.cos(a) * rr, wz = cz + Math.sin(a) * rr;
      const gy = groundHeight(wx, wz) - 0.3;
      const h = 2.2 + ((i * 7) % 6) * 0.26 + Math.sin(i * 1.7) * 0.12;
      B.Quaternion.RotationAxisToRef(yAxis, a + (i % 2) * 0.5, q);
      B.Matrix.ComposeToRef(sc.set(1, h, 1), q, pos.set(wx, gy + h * 0.5, wz), m);
      m.copyToArray(this.palisadeBodies, this.palisadeBodies.length);
      B.Matrix.ComposeToRef(sc.set(1, 1, 1), q, pos.set(wx, gy + h + 0.25, wz), m);
      m.copyToArray(this.palisadeTips, this.palisadeTips.length);
    }
    // Gate posts and torches flanking the entrance
    for (const side of [-1, 1]) {
      const ga = gapA + side * 0.17;
      const gx = Math.cos(ga) * radius, gz = Math.sin(ga) * radius;
      const gyd = groundHeight(cx + gx, cz + gz);
      this.addCyl(root, this.mats.woodDark, 0.26, 0.36, 4.4, gx, gyd + 2.1, gz, 6, ga);
      const tx = gx - Math.cos(ga) * 0.55, tz = gz - Math.sin(ga) * 0.55;
      const tgy = groundHeight(cx + tx, cz + tz);
      this.addCyl(root, this.mats.woodDark, 0.07, 0.1, 2.7, tx, tgy + 1.35, tz, 5);
      const fl = this.addCyl(root, this.mats.fire, 0.03, 0.42, 0.75, tx, tgy + 2.85, tz, 5);
      this.addCyl(root, this.mats.fireHot, 0.02, 0.24, 0.46, tx, tgy + 2.74, tz, 5);
      const wf = (side === -1 ? 1 : 2);
      this.fires.push({ x: cx + tx, y: tgy + 2.5, z: cz + tz, scale: 0.65, kind: 'torch', flame: fl, viewId: 9100 + wf + (clanId === 'red' ? 10 : clanId === 'ash' ? 20 : 30) });
    }
  }

  flushPalisade() {
    const mk = (name, builder, mat, arr) => {
      if (!arr.length) return;
      const base = builder();
      base.material = mat; base.isPickable = false; base.receiveShadows = true; base.alwaysSelectAsActiveMesh = true;
      base.thinInstanceSetBuffer('matrix', new Float32Array(arr), 16, false);
      if (this.csm) this.csm.addShadowCaster(base); else if (this.fallbackShadow) this.fallbackShadow.addShadowCaster(base);
    };
    mk('palisadeStakes', () => B.MeshBuilder.CreateCylinder('stakeBody', { diameterTop: 0.2, diameterBottom: 0.38, height: 1, tessellation: 6 }, this.scene), this.mats.woodDark, this.palisadeBodies);
    mk('palisadeTips', () => B.MeshBuilder.CreateCylinder('stakeTip', { diameterTop: 0.01, diameterBottom: 0.23, height: 0.55, tessellation: 6 }, this.scene), this.mats.wood, this.palisadeTips);
  }

  buildLonghouse(clanId, x, z, width, height, depth, ry) {
    const gy = groundHeight(x, z);
    const root = new B.TransformNode('longhouse_' + clanId, this.scene);
    root.position.set(x, gy, z); root.rotation.y = ry;
    const wallH = height * 0.52;
    this.addBox(root, this.mats.stoneDark, width + 0.5, 0.55, depth + 0.5, 0, 0.24, 0);
    this.addBox(root, this.mats.wood, width, wallH, depth, 0, 0.5 + wallH / 2, 0);
    // Vertical timber posts and beams on the facade
    for (let i = 0; i <= 4; i++) {
      const px = -width / 2 + (i / 4) * width;
      this.addBox(root, this.mats.woodDark, 0.26, wallH, 0.18, px, 0.5 + wallH / 2, depth / 2 + 0.03);
      this.addBox(root, this.mats.woodDark, 0.26, wallH, 0.18, px, 0.5 + wallH / 2, -depth / 2 - 0.03);
    }
    this.addBox(root, this.mats.woodDark, width + 0.25, 0.26, 0.2, 0, 0.5 + wallH, depth / 2 + 0.04);
    this.addBox(root, this.mats.woodDark, width + 0.25, 0.26, 0.2, 0, 0.5 + wallH, -depth / 2 - 0.04);
    this.addGableRoof(root, this.mats.roof, width + 0.4, 2.3, depth, 0, 0.5 + wallH + 0.1, 0);
    // Door + hanging lantern + smoke-stained eave
    this.addBox(root, this.mats.woodDark, 1.25, 2.1, 0.12, 0, 0.5 + 1.05, depth / 2 + 0.07);
    const win = this.addBox(root, this.mats.window, 0.55, 0.62, 0.08, width * 0.28, 0.5 + wallH * 0.62, depth / 2 + 0.08);
    win.material = this.mats.window;
    this.addBox(root, this.mats.window, 0.55, 0.62, 0.08, -width * 0.26, 0.5 + wallH * 0.62, depth / 2 + 0.08);
    this.addChimney(root, width * 0.22, 0.5 + wallH + 1.85, -depth * 0.16);
    this.addBanner(root, clanId, -width / 2 - 0.7, 0.2, depth * 0.18, 3.6);
    // Emissive hearth door light & smoke source
    const lp = new B.Vector3(x + Math.sin(ry) * depth * 0.2, gy + 2.2, z + Math.cos(ry) * depth * 0.2);
    const chimneyTop = new B.Vector3(x + Math.cos(ry) * width * 0.22, gy + 0.5 + wallH + 3.0, z - Math.sin(ry) * depth * 0.16);
    this.addSmokeEmitter(chimneyTop, 1.25, 'chimney');
    this.addSmokeEmitter(lp, 0.4, 'hearth');
    // Hearth bonfire before the hall: the warm heart of the settlement, as in the reference art
    const hz = depth / 2 + 3.4;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      this.addCyl(root, this.mats.stoneDark, 0.46, 0.6, 0.32, Math.cos(a) * 0.72, 0.16, hz + Math.sin(a) * 0.72, 6, a);
    }
    const hFlame = this.addCyl(root, this.mats.fire, 0.03, 0.86, 1.35, 0, 0.72, hz, 5);
    this.addCyl(root, this.mats.fireHot, 0.02, 0.46, 0.85, 0, 0.6, hz, 5);
    this.addCyl(root, this.mats.ember, 0.78, 1.2, 0.18, 0, 0.1, hz, 7);
    const hWX = x + Math.sin(ry) * hz, hWZ = z + Math.cos(ry) * hz;
    this.addSmokeEmitter(new B.Vector3(hWX, gy + 1.25, hWZ), 1.1, 'campfire');
    const houseFireId = 9000 + (clanId === 'red' ? 1 : clanId === 'ash' ? 2 : 3);
    this.fires.push({ x: hWX, y: gy + 0.8, z: hWZ, scale: 1.7, kind: 'house', flame: hFlame, viewId: houseFireId });
    // Yard clutter: barrels, crates and a stacked woodpile beside the hall
    this.addCyl(root, this.mats.woodDark, 0.62, 0.72, 1.05, 3.0, 0.52, depth / 2 + 0.8, 8);
    this.addCyl(root, this.mats.wood, 0.6, 0.7, 1.0, 3.9, 0.5, depth / 2 + 1.4, 8);
    this.addBox(root, this.mats.wood, 0.95, 0.85, 0.95, -3.4, 0.44, depth / 2 + 1.1, 0.3);
    this.addBox(root, this.mats.woodDark, 0.8, 0.7, 0.8, -4.2, 0.36, depth / 2 + 0.2, -0.2);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3 - i; j++) {
        this.addCyl(root, i % 2 ? this.mats.woodDark : this.mats.wood, 0.2, 0.2, 2.4, -width / 2 + 1.6 + j * 0.22 + i * 0.11, 0.2 + i * 0.19, -depth / 2 - 0.8, 6, 0, 0, Math.PI / 2);
      }
    }
    return root;
  }

  buildRunestones() {
    for (const r of this.sim.runestones || []) {
      const gy = groundHeight(r.x, r.z);
      const root = new B.TransformNode('runestone' + r.id, this.scene);
      root.position.set(r.x, gy, r.z);
      this.addCyl(root, this.mats.stoneDark, 1.7, 2.0, 0.4, 0, 0.18, 0, 7);
      this.addCyl(root, this.mats.stone, 0.68, 1.05, 3.2, 0, 1.8, 0, 5, r.phase || 0, 0, 0.04);
      this.addCyl(root, this.mats.stone, 0.01, 0.7, 0.5, 0, 3.7, 0, 5, r.phase || 0);
      const rune = this.addBox(root, this.mats.rune, 0.06, 0.8, 0.04, 0.12, 2.0, 0.42, r.phase || 0, 0, -0.2);
      this.addBox(root, this.mats.rune, 0.34, 0.05, 0.04, 0.02, 2.24, 0.44, r.phase || 0, 0, 0.4);
      r._mesh = root;
      r._runes = [rune];
    }
  }

  buildResources() {
    const res = this.sim.resources || [];
    const dummy = new B.Matrix();
    const makeInstanced = (name, builder, mat, count) => {
      const base = builder();
      base.material = mat;
      base.isPickable = false;
      base.receiveShadows = true;
      base.alwaysSelectAsActiveMesh = true;
      base.setEnabled(false);
      base.thinInstanceSetBuffer('matrix', new Float32Array(count * 16), 16, false);
      base.thinInstanceRefreshBoundingInfo(true);
      return base;
    };
    const groups = {
      tree: res.filter(r => r.kind === 'tree'),
      stone: res.filter(r => r.kind === 'stone'),
      iron: res.filter(r => r.kind === 'iron'),
      clay: res.filter(r => r.kind === 'clay'),
      berry: res.filter(r => r.kind === 'berry'),
      grain: res.filter(r => r.kind === 'grain'),
    };
    this.resGroups = groups;
    // Dense dark pine belt framing the settlement heartlands (thin instances, almost free)
    this.decorTrees = [];
    {
      const dr = rng32(0x51ed9021);
      const centers = CLAN_DEFS.filter(c => !c.hidden).map(c => c.center);
      for (let i = 0; i < 560; i++) {
        const a = dr() * Math.PI * 2, rad = 24 + dr() * (WORLD_LIMIT * 0.99 - 24);
        const dx = Math.cos(a) * rad, dz = Math.sin(a) * rad;
        const dh = heightAt(dx, dz);
        if (dh < 0.34 || dh < WATER_Y + 0.08) continue;
        if (Math.abs(dx - riverX(dz)) < 4.4) continue;
        if (centers.some(c => Math.hypot(c[0] - dx, c[1] - dz) < 23.5)) continue;
        this.decorTrees.push({ x: dx, y: groundHeight(dx, dz), z: dz, scale: 1.02 + dr() * 1.05 });
      }
    }
    const treeCap = Math.max(1, groups.tree.length + this.decorTrees.length);
    const trunk = makeInstanced('treeTrunk', () => B.MeshBuilder.CreateCylinder('trunk', { diameterTop: 0.2, diameterBottom: 0.42, height: 2.4, tessellation: 6 }, this.scene), this.mats.treeTrunk, treeCap);
    const layer1 = makeInstanced('pine1', () => B.MeshBuilder.CreateCylinder('pine1', { diameterTop: 0.06, diameterBottom: 3.4, height: 3.0, tessellation: 9 }, this.scene), this.mats.treeDark, treeCap);
    const layer2 = makeInstanced('pine2', () => B.MeshBuilder.CreateCylinder('pine2', { diameterTop: 0.05, diameterBottom: 2.7, height: 2.8, tessellation: 9 }, this.scene), this.mats.treeMid, treeCap);
    const layer3 = makeInstanced('pine3', () => B.MeshBuilder.CreateCylinder('pine3', { diameterTop: 0.02, diameterBottom: 1.9, height: 2.5, tessellation: 8 }, this.scene), this.mats.treeLight, treeCap);
    this.treeInstances = { trunk, layers: [layer1, layer2, layer3], matrices: { trunk: new Float32Array(treeCap * 16), layers: [new Float32Array(treeCap * 16), new Float32Array(treeCap * 16), new Float32Array(treeCap * 16)] } };
    // Enable base meshes with thin instance buffers
    trunk.setEnabled(true);
    for (const m of [trunk, layer1, layer2, layer3]) { m.setEnabled(true); m.visibility = 1; m.thinInstanceCount = groups.tree.length + this.decorTrees.length; if (this.csm) this.csm.addShadowCaster(m); else if (this.fallbackShadow) this.fallbackShadow.addShadowCaster(m); }

    const stoneBase = makeInstanced('stoneBase', () => B.MeshBuilder.CreatePolyhedron('rock', { type: 1, size: 0.62 }, this.scene), this.mats.stone, Math.max(1, groups.stone.length));
    const ironBase = makeInstanced('ironBase', () => B.MeshBuilder.CreatePolyhedron('ore', { type: 2, size: 0.5 }, this.scene), this.mats.iron, Math.max(1, groups.iron.length));
    const clayBase = makeInstanced('clayBase', () => B.MeshBuilder.CreateCylinder('clay', { diameterTop: 0.8, diameterBottom: 1.3, height: 0.45, tessellation: 7 }, this.scene), this.mats.clay, Math.max(1, groups.clay.length));
    const berryBase = makeInstanced('berryBase', () => B.MeshBuilder.CreateSphere('bush', { diameter: 1.15, segments: 5 }, this.scene), this.mats.berry, Math.max(1, groups.berry.length));
    const grainBase = makeInstanced('grainBase', () => B.MeshBuilder.CreateCylinder('grainPatch', { diameterTop: 0.95, diameterBottom: 1.35, height: 0.55, tessellation: 6 }, this.scene), this.mats.grain, Math.max(1, groups.grain.length));
    this.resBases = { stone: stoneBase, iron: ironBase, clay: clayBase, berry: berryBase, grain: grainBase };
    for (const [k, base] of Object.entries(this.resBases)) { base.setEnabled(true); base.thinInstanceCount = groups[k].length; }
    this.updateResourceInstances(true);
  }

  updateResourceInstances(force = false) {
    const g = this.resGroups;
    if (!g || !this.treeInstances) return;
    let sig = 0;
    for (const n of g.tree) sig = (sig * 31 + (n.alive ? Math.round(clamp(n.amount / n.max, 0, 1) * 12) : 0)) | 0;
    for (const k of ['stone', 'iron', 'clay', 'berry', 'grain']) {
      const l = g[k]; if (!l) continue;
      for (const n of l) sig = (sig * 31 + (n.alive ? Math.round(clamp(n.amount / n.max, 0, 1) * 12) : 0)) | 0;
    }
    if (!force && sig === this.resSig) return;
    this.resSig = sig;
    const m = new B.Matrix();
    const q = new B.Quaternion(0, 0, 0, 1);
    const scale = new B.Vector3(), pos = new B.Vector3();
    const yAxis = new B.Vector3(0, 1, 0);
    const trees = g.tree, ti = this.treeInstances;
    const decor = this.decorTrees || [];
    const villages = this.villageCenters || [];
    const totalTrees = trees.length + decor.length;
    for (let i = 0; i < totalTrees; i++) {
      let tx, ty, tz, s, hgt;
      if (i < trees.length) {
        const n = trees[i], alive = n.alive;
        const frac = alive ? clamp(n.amount / n.max, 0.35, 1) : 0.2;
        s = (n.scale || 1) * (alive ? 1.25 + frac * 0.55 : 0.95);
        hgt = alive ? 0.8 + frac * 0.45 : 0.35;
        tx = n.x; ty = alive ? n.y : n.y - 1.2; tz = n.z;
        // Keep the village green clear: hidden resource trees inside the palisade ring
        for (let v = 0; v < villages.length; v++) {
          const c = villages[v];
          if (Math.hypot(c.x - tx, c.z - tz) < c.r) { s = 0.0001; hgt = 1; ty = -80; break; }
        }
      } else {
        const d = decor[i - trees.length];
        s = d.scale; hgt = 1.1; tx = d.x; ty = d.y; tz = d.z;
      }
      B.Matrix.ComposeToRef(scale.set(s, s * hgt, s), q, pos.set(tx, ty, tz), m);
      m.copyToArray(ti.matrices.trunk, i * 16);
      B.Matrix.ComposeToRef(scale.set(s * 0.98, s * hgt * 1.0, s * 0.98), q, pos.set(tx, ty + 1.55 * s * hgt, tz), m);
      m.copyToArray(ti.matrices.layers[0], i * 16);
      B.Matrix.ComposeToRef(scale.set(s * 0.84, s * hgt * 0.95, s * 0.84), q, pos.set(tx, ty + 2.85 * s * hgt, tz), m);
      m.copyToArray(ti.matrices.layers[1], i * 16);
      B.Matrix.ComposeToRef(scale.set(s * 0.66, s * hgt * 0.9, s * 0.66), q, pos.set(tx, ty + 3.9 * s * hgt, tz), m);
      m.copyToArray(ti.matrices.layers[2], i * 16);
    }
    ti.trunk.thinInstanceSetBuffer('matrix', ti.matrices.trunk, 16, false);
    ti.trunk.thinInstanceCount = totalTrees;
    for (let l = 0; l < 3; l++) { ti.layers[l].thinInstanceSetBuffer('matrix', ti.matrices.layers[l], 16, false); ti.layers[l].thinInstanceCount = totalTrees; }
    const fillSimple = (kind, base, yOff, sizeFn) => {
      const list = g[kind];
      if (!list || !base || !list.length) return;
      const arr = new Float32Array(list.length * 16);
      for (let i = 0; i < list.length; i++) {
        const n = list[i];
        const frac = n.alive ? clamp(n.amount / n.max, 0.25, 1) : 0.001;
        const sc = sizeFn(n, frac);
        const ang = n.phase || 0;
        B.Quaternion.RotationAxisToRef(yAxis, ang, q);
        B.Matrix.ComposeToRef(scale.set(sc, sc, sc), q, pos.set(n.x, n.y + yOff * sc, n.z), m);
        m.copyToArray(arr, i * 16);
      }
      q.x = 0; q.y = 0; q.z = 0; q.w = 1;
      base.thinInstanceSetBuffer('matrix', arr, 16, false);
      base.thinInstanceCount = list.length;
    };
    fillSimple('stone', this.resBases.stone, 0.3, (n, f) => (n.scale || 1) * (0.7 + f * 0.8));
    fillSimple('iron', this.resBases.iron, 0.26, (n, f) => (n.scale || 1) * (0.7 + f * 0.7));
    fillSimple('clay', this.resBases.clay, 0.14, (n, f) => (n.scale || 1) * (0.85 + f * 0.4));
    fillSimple('berry', this.resBases.berry, 0.45, (n, f) => (n.alive ? 0.8 + f * 0.55 : 0.001));
    fillSimple('grain', this.resBases.grain, 0.25, (n, f) => (n.alive ? 0.85 + f * 0.45 : 0.001));
  }

  // -------------------------------------------------------------------------
  // Atmosphere: layered ground mist, smoke plume emitters, weather
  // -------------------------------------------------------------------------

  initAtmosphere() {
    this.mistPlanes = [];
    const count = this.mobile ? 3 : 4;
    for (let i = 0; i < count; i++) {
      const plane = B.MeshBuilder.CreateGround('mistPlane' + i, { width: 170, height: 170, subdivisions: 1 }, this.scene);
      const mat = new B.PBRMaterial('mistMat' + i, this.scene);
      const tex = this.makeMistSheetTexture();
      tex.uScale = 1.5 + i * 0.35; tex.vScale = 1.5 + i * 0.35;
      tex.hasAlpha = true;
      mat.unlit = true;
      mat.albedoTexture = tex;
      mat.useAlphaFromAlbedoTexture = true;
      mat.transparencyMode = B.PBRMaterial.PBRMATERIAL_ALPHABLEND;
      mat.albedoColor = c3(0x9aa5ac);
      mat.emissiveColor = c3(0x3a444c);
      mat.alpha = 0;
      mat.backFaceCulling = false;
      plane.material = mat;
      plane.isPickable = false;
      plane.visibility = 0;
      this.mistPlanes.push({ plane, mat, tex, height: 2.9 + i * 3.1, phase: i * 1.9, scroll: 0.012 + i * 0.005 });
    }
    // Hearth embers spiralling up from the nearest fires
    const embers = new B.ParticleSystem('hearthEmbers', this.mobile ? 70 : 120, this.scene);
    embers.particleTexture = this.sparkTex;
    embers.emitter = new B.Vector3(0, 1.5, 0);
    embers.minEmitBox = new B.Vector3(-0.45, -0.2, -0.45);
    embers.maxEmitBox = new B.Vector3(0.45, 0.3, 0.45);
    embers.color1 = new B.Color4(1.0, 0.62, 0.24, 1.0);
    embers.color2 = new B.Color4(1.0, 0.34, 0.1, 0.85);
    embers.colorDead = new B.Color4(0.45, 0.14, 0.03, 0);
    embers.minSize = 0.045; embers.maxSize = 0.14;
    embers.minLifeTime = 1.1; embers.maxLifeTime = 2.6;
    embers.emitRate = 0;
    embers.direction1 = new B.Vector3(-0.45, 1.1, -0.45);
    embers.direction2 = new B.Vector3(0.55, 2.3, 0.55);
    embers.minEmitPower = 0.35; embers.maxEmitPower = 1.0;
    embers.gravity = new B.Vector3(0.12, 0.22, 0.05);
    embers.blendMode = B.ParticleSystem.BLENDMODE_ONEONE;
    embers.start();
    this.emberSystem = embers;
  }

  addSmokeEmitter(pos, scale, kind) {
    const emitter = { x: pos.x, y: pos.y, z: pos.z, scale, kind, ps: null };
    this.smokeEmitters.push(emitter);
    return emitter;
  }

  ensureSmokeSystem(emitter) {
    if (emitter.ps) return emitter.ps;
    const cap = this.mobile ? 18 : 30;
    const ps = new B.ParticleSystem('smoke', cap, this.scene);
    ps.particleTexture = this.smokeTex;
    ps.emitter = new B.Vector3(emitter.x, emitter.y, emitter.z);
    const s = emitter.scale;
    ps.minEmitBox = new B.Vector3(-0.12 * s, -0.1, -0.12 * s);
    ps.maxEmitBox = new B.Vector3(0.12 * s, 0.15, 0.12 * s);
    ps.color1 = new B.Color4(0.44, 0.46, 0.49, 0.42);
    ps.color2 = new B.Color4(0.3, 0.32, 0.35, 0.34);
    ps.colorDead = new B.Color4(0.26, 0.28, 0.3, 0);
    ps.minSize = 0.45 * s; ps.maxSize = 1.15 * s;
    ps.minLifeTime = 2.6; ps.maxLifeTime = 5.4;
    ps.emitRate = emitter.kind === 'chimney' ? 7 : 9;
    ps.direction1 = new B.Vector3(0.18, 1.1, 0.08);
    ps.direction2 = new B.Vector3(0.55, 1.9, 0.35);
    ps.minEmitPower = 0.35; ps.maxEmitPower = 0.8;
    ps.updateSpeed = 0.012;
    ps.gravity = new B.Vector3(0.05, 0.08, 0.02);
    ps.blendMode = B.ParticleSystem.BLENDMODE_STANDARD;
    ps.start();
    emitter.ps = ps;
    return ps;
  }

  initWeather() {
    // Rain streaks
    const rain = new B.ParticleSystem('rain', this.mobile ? 220 : 420, this.scene);
    rain.particleTexture = this.rainTex;
    rain.emitter = new B.Vector3(0, 14, 0);
    rain.minEmitBox = new B.Vector3(-24, 0, -24);
    rain.maxEmitBox = new B.Vector3(24, 6, 24);
    rain.color1 = new B.Color4(0.66, 0.76, 0.84, 0.4);
    rain.color2 = new B.Color4(0.6, 0.7, 0.8, 0.32);
    rain.colorDead = new B.Color4(0.6, 0.7, 0.8, 0);
    rain.minSize = 0.09; rain.maxSize = 0.16;
    rain.minScaleX = 0.3; rain.maxScaleX = 0.5;
    rain.minScaleY = 2.2; rain.maxScaleY = 3.4;
    rain.minLifeTime = 0.65; rain.maxLifeTime = 1.0;
    rain.emitRate = 0;
    rain.direction1 = new B.Vector3(-1.1, -22, 0.2);
    rain.direction2 = new B.Vector3(-0.5, -26, 0.6);
    rain.minEmitPower = 0.8; rain.maxEmitPower = 1.1;
    rain.blendMode = B.ParticleSystem.BLENDMODE_STANDARD;
    rain.start();
    this.rainSystem = rain;

    // Snow flakes
    const snow = new B.ParticleSystem('snow', this.mobile ? 240 : 420, this.scene);
    snow.particleTexture = this.mistTex;
    snow.emitter = new B.Vector3(0, 14, 0);
    snow.minEmitBox = new B.Vector3(-24, 0, -24);
    snow.maxEmitBox = new B.Vector3(24, 6, 24);
    snow.color1 = new B.Color4(0.94, 0.97, 1, 0.9);
    snow.color2 = new B.Color4(0.88, 0.93, 0.99, 0.8);
    snow.colorDead = new B.Color4(0.9, 0.95, 1, 0);
    snow.minSize = 0.12; snow.maxSize = 0.26;
    snow.minLifeTime = 3.5; snow.maxLifeTime = 5.5;
    snow.emitRate = 0;
    snow.direction1 = new B.Vector3(-0.6, -1.8, -0.2);
    snow.direction2 = new B.Vector3(0.9, -1.2, 0.6);
    snow.minEmitPower = 0.5; snow.maxEmitPower = 0.9;
    snow.blendMode = B.ParticleSystem.BLENDMODE_STANDARD;
    snow.start();
    this.snowSystem = snow;

    // Low river mist wisps
    const mist = new B.ParticleSystem('riverMist', this.mobile ? 26 : 44, this.scene);
    mist.particleTexture = this.mistTex;
    mist.emitter = new B.Vector3(0, 1.4, 0);
    mist.minEmitBox = new B.Vector3(-14, 0, -14);
    mist.maxEmitBox = new B.Vector3(14, 0.7, 14);
    mist.color1 = new B.Color4(0.72, 0.77, 0.8, 0.14);
    mist.color2 = new B.Color4(0.62, 0.68, 0.72, 0.1);
    mist.colorDead = new B.Color4(0.6, 0.66, 0.7, 0);
    mist.minSize = 3.2; mist.maxSize = 6.8;
    mist.minLifeTime = 7; mist.maxLifeTime = 12;
    mist.emitRate = 2.2;
    mist.direction1 = new B.Vector3(0.1, 0.03, 0.25);
    mist.direction2 = new B.Vector3(0.35, 0.09, 0.6);
    mist.minEmitPower = 0.15; mist.maxEmitPower = 0.35;
    mist.blendMode = B.ParticleSystem.BLENDMODE_STANDARD;
    mist.start();
    this.mistSystem = mist;
  }

  initDOMOverlays() {
    const box = document.createElement('div');
    box.className = 'select-box';
    box.hidden = true;
    document.body.appendChild(box);
    this.selectBoxEl = box;

    if (this.sim && this.sim.holdings) {
      for (const h of this.sim.holdings) this.createHoldingOverlay(h);
    }
  }

  createHoldingOverlay(h) {
    const gy = groundHeight(h.x, h.z);
    const root = new B.TransformNode('holding_' + h.id, this.scene);
    root.position.set(h.x, gy, h.z);
    const pole = this.addCyl(root, this.mats.woodDark, 0.1, 0.14, 3.6, 0, 1.8, 0, 5);
    const flag = B.MeshBuilder.CreatePlane('holdingFlag', { width: 1.25, height: 0.8, sideOrientation: B.Mesh.DOUBLESIDE }, this.scene);
    flag.position.set(0.65, 3.1, 0);
    flag.parent = root; flag.isPickable = false;
    const lmat = this.mats.labelBase.clone('label_' + h.id);
    const dt = new B.DynamicTexture('labelTex_' + h.id, { width: 256, height: 64 }, this.scene, true);
    dt.hasAlpha = true;
    lmat.albedoTexture = dt; lmat.emissiveTexture = dt; lmat.emissiveColor = B.Color3.White();
    lmat.useAlphaFromAlbedoTexture = true;
    const label = B.MeshBuilder.CreatePlane('holdingLabel', { width: 4.4, height: 1.1, sideOrientation: B.Mesh.DOUBLESIDE }, this.scene);
    label.position.set(0, 4.5, 0); label.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
    label.material = lmat; label.parent = root; label.isPickable = false;
    let border = null;
    let sig = '';
    const view = { h, root, flag, label, dt, lmat, border, sig, gy };
    root.setEnabled(this.realmOverlay);
    this.holderViews.push(view);
  }

  updateHoldingOverlay() {
    for (const v of this.holderViews) {
      const h = v.h;
      const st = this.holdingStatus(h);
      const warTarget = (this.sim.wars || []).find(w => w.status === 'active' && w.defender === h.ownerClan && w.targets.includes(h.id));
      const sig = `${st.key}|${h.lordId || 0}|${h.ownerClan || ''}|${h.crownDomain ? 1 : 0}|${h.contested ? 1 : 0}|${warTarget ? warTarget.id : 0}`;
      if (sig !== v.sig) {
        v.sig = sig;
        const col = c3(st.color);
        const cm = this.mats.clan[h.ownerClan] || this.mats.clan.outlaw;
        v.lmat.albedoTexture = v.dt;
        // Build a dedicated label material with this holding's banner color
        const ctx = v.dt.getContext();
        const W = 256, H = 64;
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = 'rgba(8,11,16,0.72)';
        ctx.fillRect(4, 10, W - 8, H - 20);
        ctx.strokeStyle = '#' + st.color.toString(16).padStart(6, '0');
        ctx.lineWidth = 2.4;
        ctx.strokeRect(4, 10, W - 8, H - 20);
        ctx.font = '700 26px Georgia, serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#' + st.color.toString(16).padStart(6, '0');
        ctx.fillText(h.name.toUpperCase(), W / 2, H / 2 + 1);
        v.dt.update();
        v.lmat.emissiveColor = new B.Color3(1, 1, 1);
        if (v.flag.material !== cm.banner) v.flag.material = cm.banner;
        if (v.border) { v.border.dispose(false, true); v.border = null; }
        const poly = holdingVoronoiCell(h, this.sim.holdings, WORLD_LIMIT);
        if (poly.length > 2) {
          const lines = [];
          for (let i = 0; i < poly.length; i++) {
            const p = poly[i], q = poly[(i + 1) % poly.length];
            lines.push([new B.Vector3(p.x, groundHeight(p.x, p.z) + 0.12, p.z), new B.Vector3(q.x, groundHeight(q.x, q.z) + 0.12, q.z)]);
          }
          try {
            const path = lines.map(([p]) => p);
            v.border = B.MeshBuilder.CreateTube('border_' + h.id, { path: [...path, path[0]], radius: 0.025, tessellation: 4 }, this.scene);
            v.border.material = this.pbr('borderMat_' + h.id, st.color, 1, 0, { unlit: true, alpha: 0.7 });
            v.border.isPickable = false;
            v.border.visibility = this.realmOverlay ? 0.85 : 0;
          } catch (_) { v.border = null; }
        }
      }
    }
  }

  updateWarOverlay() {
    const wars = (this.sim.wars || []).filter(w => w.status === 'active');
    const seen = new Set();
    for (const w of wars) {
      seen.add(w.id);
      let v = this.warViews.get(w.id);
      if (!v) {
        const root = new B.TransformNode('warBanner_' + w.id, this.scene);
        const pole = B.MeshBuilder.CreateCylinder('warPole', { diameterTop: 0.13, diameterBottom: 0.18, height: 5.6, tessellation: 6 }, this.scene);
        pole.material = this.mats.woodDark; pole.position.y = 2.8; pole.parent = root; pole.isPickable = false;
        const flag = B.MeshBuilder.CreatePlane('warFlag', { width: 2.1, height: 1.2, sideOrientation: B.Mesh.DOUBLESIDE }, this.scene);
        flag.position.set(1.06, 4.85, 0); flag.rotation.y = 0.2; flag.parent = root; flag.isPickable = false;
        const dt = new B.DynamicTexture('warLabel_' + w.id, { width: 320, height: 96 }, this.scene, true);
        dt.hasAlpha = true;
        const mat = this.mats.labelBase.clone('warLabelMat_' + w.id);
        mat.albedoTexture = dt; mat.emissiveTexture = dt; mat.emissiveColor = B.Color3.White();
        mat.useAlphaFromAlbedoTexture = true;
        const plane = B.MeshBuilder.CreatePlane('warLabel', { width: 6.6, height: 1.95, sideOrientation: B.Mesh.DOUBLESIDE }, this.scene);
        plane.position.set(0, 6.8, 0); plane.billboardMode = B.Mesh.BILLBOARDMODE_ALL; plane.material = mat; plane.parent = root; plane.isPickable = false;
        v = { root, flag, plane, dt, mat, sig: '' };
        this.warViews.set(w.id, v);
      }
      const sim = this.sim;
      let targetH = w.targets.map(id => sim.holdingById(id)).find(h => h && h.ownerClan === w.defender && !h.contested);
      if (!targetH) targetH = w.targets.map(id => sim.holdingById(id)).find(Boolean);
      if (!targetH) { v.root.setEnabled(false); continue; }
      const gy = groundHeight(targetH.x, targetH.z);
      v.root.position.set(targetH.x, gy + 0.05, targetH.z);
      v.root.setEnabled(this.realmOverlay);
      const cm = this.mats.clan[w.attacker] || this.mats.clan.outlaw;
      if (v.flag.material !== cm.banner) v.flag.material = cm.banner;
      const sig = `${w.attacker}|${w.defender}|${Math.round(w.progress)}|${w.targets.length}|${w.captures.length}`;
      if (sig !== v.sig) {
        v.sig = sig;
        const ctx = v.dt.getContext();
        const W = 320, H = 96;
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = 'rgba(8,11,16,0.86)'; ctx.fillRect(2, 2, W - 4, H - 4);
        ctx.strokeStyle = '#d9a441'; ctx.lineWidth = 3; ctx.strokeRect(2, 2, W - 4, H - 4);
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = '700 23px Georgia, serif'; ctx.fillStyle = '#f0d596';
        const aName = sim.clanMap[w.attacker]?.name || w.attackerName;
        const dName = sim.clanMap[w.defender]?.name || w.defenderName;
        ctx.fillText(`\u2694 ${aName} vs ${dName}`, W / 2, 24);
        const pct = clamp01(w.progress / 100);
        ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fillRect(22, 47, W - 44, 16);
        ctx.fillStyle = '#c9583f'; ctx.fillRect(22, 47, (W - 44) * pct, 16);
        ctx.strokeStyle = 'rgba(240,213,150,0.55)'; ctx.lineWidth = 1.5; ctx.strokeRect(22, 47, W - 44, 16);
        ctx.font = '600 17px Georgia, serif'; ctx.fillStyle = '#e6ddcc';
        const tNames = w.targets.map(id => sim.holdingById(id)?.name).filter(Boolean).join(', ');
        const txt = `${Math.round(w.progress)}% · ${tNames}${w.captures.length ? ` · ${w.captures.length} taken` : ''}`;
        ctx.fillText(txt.slice(0, 40), W / 2, 82);
        v.dt.update();
      }
    }
    for (const [id, v] of this.warViews) {
      if (!seen.has(id)) { v.root.dispose(false, false); v.dt.dispose(); this.warViews.delete(id); }
    }
  }

  updateWeddingOverlay() {
    const fests = (this.sim.festivals || []).filter(f => f.active && f.kind === 'wedding');
    const seen = new Set();
    for (const f of fests) {
      seen.add(f.id);
      let v = this.weddingViews.get(f.id);
      if (!v) {
        const root = new B.TransformNode('weddingBanner_' + f.id, this.scene);
        const pole = B.MeshBuilder.CreateCylinder('wedPole', { diameterTop: 0.11, diameterBottom: 0.16, height: 5.2, tessellation: 6 }, this.scene);
        pole.material = this.mats.woodDark; pole.position.y = 2.6; pole.parent = root; pole.isPickable = false;
        const flagL = B.MeshBuilder.CreatePlane('wedFlagL', { width: 1.5, height: 0.9, sideOrientation: B.Mesh.DOUBLESIDE }, this.scene);
        flagL.position.set(-0.9, 4.5, 0); flagL.rotation.y = 0.25; flagL.parent = root; flagL.isPickable = false;
        const flagR = B.MeshBuilder.CreatePlane('wedFlagR', { width: 1.5, height: 0.9, sideOrientation: B.Mesh.DOUBLESIDE }, this.scene);
        flagR.position.set(0.9, 4.5, 0); flagR.rotation.y = -0.25; flagR.parent = root; flagR.isPickable = false;
        const dt = new B.DynamicTexture('wedLabel_' + f.id, { width: 360, height: 108 }, this.scene, true);
        dt.hasAlpha = true;
        const mat = this.mats.labelBase.clone('wedLabelMat_' + f.id);
        mat.albedoTexture = dt; mat.emissiveTexture = dt; mat.emissiveColor = B.Color3.White();
        mat.useAlphaFromAlbedoTexture = true;
        const plane = B.MeshBuilder.CreatePlane('wedLabel', { width: 7.4, height: 2.2, sideOrientation: B.Mesh.DOUBLESIDE }, this.scene);
        plane.position.set(0, 6.4, 0); plane.billboardMode = B.Mesh.BILLBOARDMODE_ALL; plane.material = mat; plane.parent = root; plane.isPickable = false;
        v = { root, flagL, flagR, plane, dt, mat, sig: '' };
        this.weddingViews.set(f.id, v);
      }
      const gy = groundHeight(f.x, f.z);
      v.root.position.set(f.x, gy + 0.05, f.z);
      const cA = this.mats.clan[(f.clans || [])[0]] || this.mats.clan.outlaw;
      const cB = this.mats.clan[(f.clans || [])[1]] || this.mats.clan.outlaw;
      if (v.flagL.material !== cA.banner) v.flagL.material = cA.banner;
      if (v.flagR.material !== cB.banner) v.flagR.material = cB.banner;
      const sig = `${f.id}|${(f.couple || []).join(',')}|${(f.clans || []).join(',')}`;
      if (sig !== v.sig) {
        v.sig = sig;
        const sim = this.sim;
        const ctx = v.dt.getContext();
        const W = 360, H = 108;
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = 'rgba(8,11,16,0.86)'; ctx.fillRect(2, 2, W - 4, H - 4);
        ctx.strokeStyle = '#d9a441'; ctx.lineWidth = 3; ctx.strokeRect(2, 2, W - 4, H - 4);
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = '700 19px Georgia, serif'; ctx.fillStyle = '#f0d596';
        ctx.fillText('WEDDING', W / 2, 23);
        const ca = sim.clanMap[(f.clans || [])[0]], cb = sim.clanMap[(f.clans || [])[1]];
        const names = (f.couple || []).map(id => sim.agent(id)?.name).filter(Boolean);
        ctx.font = '700 22px Georgia, serif'; ctx.fillStyle = '#f5e8cd';
        ctx.fillText((names.length === 2 ? `${names[0]} & ${names[1]}` : (f.name || '')).slice(0, 30), W / 2, 54);
        ctx.font = '600 16px Georgia, serif'; ctx.fillStyle = '#c9b795';
        ctx.fillText(`${ca ? ca.name : 'House'}  —  ${cb ? cb.name : 'House'}`, W / 2, 84);
        v.dt.update();
      }
    }
    for (const [id, v] of this.weddingViews) {
      if (!seen.has(id)) { v.root.dispose(false, false); v.dt.dispose(); this.weddingViews.delete(id); }
    }
  }

  holdingStatus(h) {
    const lord = h.lordId ? this.sim.agent(h.lordId) : null;
    if (!h.ownerClan && !h.crownDomain && !h.lordId && h.fealty === 'unclaimed') return { key: 'unclaimed', label: 'Unclaimed', color: 0x8ea08a };
    if (!h.ownerClan || h.crownDomain) return { key: 'crown', label: 'Crown demesne', color: 0xc9a25c };
    if (!lord || lord.dead) return { key: 'vacant', label: 'Vacant', color: 0x928a7c };
    if (h.contested) return { key: 'contested', label: 'Contested', color: 0xff7a3c };
    if ((this.sim.wars || []).some(w => w.status === 'active' && w.defender === h.ownerClan && w.targets.includes(h.id))) return { key: 'besieged', label: 'Besieged', color: 0xffb454 };
    if (h.fealty === 'rebellious') return { key: 'rebel', label: 'In revolt', color: 0xd45848 };
    if (h.fealty === 'refusing') return { key: 'refusing', label: 'Refuses dues', color: 0xd99a3e };
    if (h.fealty === 'independent') return { key: 'independent', label: 'Independent', color: 0x9a7ad0 };
    if (h.charter) return { key: 'chartered', label: 'Chartered', color: 0xe3c174 };
    return { key: 'sworn', label: 'Sworn', color: 0x9fb4c7 };
  }

  initPost() {
    try {
      const ipc = this.scene.imageProcessingConfiguration;
      ipc.toneMappingEnabled = true;
      ipc.toneMappingType = B.ImageProcessingConfiguration.TONEMAPPING_ACES;
      ipc.exposure = 1.1;
      ipc.contrast = 1.2;
      const dp = new B.DefaultRenderingPipeline('ashenPipeline', true, this.scene, [this.camera]);
      dp.fxaaEnabled = true;
      dp.samples = this.mobile ? 2 : 4;
      dp.imageProcessingEnabled = true;
      dp.imageProcessing.toneMappingEnabled = true;
      dp.imageProcessing.toneMappingType = B.ImageProcessingConfiguration.TONEMAPPING_ACES;
      dp.imageProcessing.exposure = 1.1;
      dp.imageProcessing.contrast = 1.2;
      dp.bloomEnabled = true;
      dp.bloomThreshold = 0.82;
      dp.bloomWeight = 0.5;
      dp.bloomKernel = 48;
      dp.bloomScale = 0.5;
      try { dp.sharpenEnabled = true; dp.sharpen.edgeAmount = 0.3; dp.sharpen.colorAmount = 1.0; } catch (_) { }
      this.pipeline = dp;
    } catch (e) { console.warn('[Ashen] DefaultRenderingPipeline unavailable', e); }

    try {
      const glow = new B.GlowLayer('hearthGlow', this.scene, { mainTextureFixedSize: this.mobile ? 128 : 256, blurKernelSize: 48 });
      glow.intensity = 0.85;
      this.glow = glow;
    } catch (_) { }

    try {
      sceneEnableSSAO(this);
    } catch (e) { console.warn('[Ashen] SSAO2 unavailable', e); }
  }

  // -------------------------------------------------------------------------
  // Structure views
  // -------------------------------------------------------------------------

  syncStructures() {
    const seen = new Set();
    for (const st of this.sim.structures) {
      seen.add(st.id);
      let view = this.structureViews.get(st.id);
      if (!view || view.version !== st.version || view.built !== st.built) {
        if (view) this.disposeStructureView(view);
        view = this.buildStructureView(st);
        this.structureViews.set(st.id, view);
      }
      if (view.root) view.root.setEnabled(true);
    }
    for (const [id, view] of this.structureViews) {
      if (!seen.has(id)) { this.disposeStructureView(view); this.structureViews.delete(id); }
    }
    // monoliths
    const mseen = new Set();
    for (const m of this.sim.monoliths) {
      mseen.add(m.id);
      if (!this.monolithViews.has(m.id)) {
        const root = new B.TransformNode('monolith' + m.id, this.scene);
        root.position.set(m.x, groundHeight(m.x, m.z), m.z);
        this.addCyl(root, this.mats.monolith, 0.5, 1.65, 6.6, 0, 3.3, 0, 4);
        this.addCyl(root, this.mats.monolith, 0.02, 0.5, 0.7, 0, 6.95, 0, 4);
        for (let i = 0; i < 3; i++) this.addBox(root, this.mats.runeViolet, 0.08, 0.85, 0.04, 0.3 - i * 0.12, 2.2 + i * 1.1, 0.55 - i * 0.08, 0, 0, 0.25 - i * 0.3);
        this.addSmokeEmitter(new B.Vector3(m.x, groundHeight(m.x, m.z) + 3.2, m.z), 0.7, 'monolith');
        this.monolithViews.set(m.id, root);
      }
    }
    for (const [id, root] of this.monolithViews) if (!mseen.has(id)) { root.dispose(false, false); this.monolithViews.delete(id); }
  }

  disposeStructureView(view) {
    if (view.smoke) { view.smoke.ps && view.smoke.ps.dispose(); this.smokeEmitters = this.smokeEmitters.filter(e => e !== view.smoke); }
    if (view.root) view.root.dispose(false, false);
    this.fires = this.fires.filter(f => f.viewId !== view.id);
  }

  syncStoneRoads() {
    const sim = this.sim;
    if (!sim || !sim.clanKnowsInvention) return;
    for (const c of CLAN_DEFS) {
      if (c.hidden || c.id === 'outlaw') continue;
      const known = sim.clanKnowsInvention(c.id, 'stone_roads');
      let rec = this.roadGroups.get(c.id);
      if (!known) {
        if (rec) { rec.root.dispose(false, false); this.roadGroups.delete(c.id); }
        continue;
      }
      if (!rec) { rec = { key: '', root: new B.TransformNode('stoneRoads_' + c.id, this.scene) }; this.roadGroups.set(c.id, rec); }
      const cx = c.center[0], cz = c.center[1];
      const targets = sim.structures
        .filter(s => s.built && !s.destroyed && s.clan === c.id && s.type !== 'wall' && s.type !== 'campfire' &&
          Math.hypot(s.x - cx, s.z - cz) > 3.5 && Math.hypot(s.x - cx, s.z - cz) < 21)
        .sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz))
        .slice(0, 7);
      const key = targets.map(s => s.id).join(',');
      if (key === rec.key) continue;
      rec.key = key;
      for (const m of rec.root.getChildMeshes(false)) m.dispose();
      for (const s of targets) {
        const dx = s.x - cx, dz = s.z - cz, len = Math.hypot(dx, dz);
        if (len < 1) continue;
        const ux = dx / len, uz = dz / len;
        const segs = Math.max(2, Math.ceil(len / 1.7));
        const segLen = len / segs;
        for (let i = 0; i < segs; i++) {
          const t = (i + 0.5) / segs;
          if (t > 0.82) break;
          const mx = cx + ux * len * t, mz = cz + uz * len * t;
          const slab = B.MeshBuilder.CreateBox('roadSlab', { width: 1.12 + (i % 2) * 0.16, height: 0.08, depth: segLen * 0.94 }, this.scene);
          slab.position.set(mx, groundHeight(mx, mz) + 0.09, mz);
          slab.rotation.y = Math.atan2(ux, uz);
          slab.material = this.mats.road;
          slab.parent = rec.root; slab.isPickable = false; slab.receiveShadows = true;
        }
      }
      const hub = B.MeshBuilder.CreateCylinder('roadHub', { diameter: 5.0, height: 0.08, tessellation: 10 }, this.scene);
      hub.position.set(cx, groundHeight(cx, cz) + 0.08, cz);
      hub.material = this.mats.road;
      hub.parent = rec.root; hub.isPickable = false; hub.receiveShadows = true;
    }
  }

  buildStructureView(st) {
    const root = new B.TransformNode('st_' + st.id, this.scene);
    const gy = st.built ? groundHeight(st.x, st.z) : groundHeight(st.x, st.z);
    root.position.set(st.x, gy + (st.built ? 0.02 : 0.02), st.z);
    const clanMat = this.mats.clan[st.clan] || this.mats.clan.outlaw;
    const view = { id: st.id, root, version: st.version || 1, built: !!st.built, type: st.type, smoke: null, fire: null };
    const M = this.mats;
    if (!st.built) {
      // Construction site scaffold + material pile
      for (const [dx, dz] of [[-1.1, -1.1], [1.1, -1.1], [1.1, 1.1], [-1.1, 1.1]]) {
        this.addCyl(root, M.woodDark, 0.12, 0.16, 2.0, dx, 1.0, dz, 5);
      }
      this.addBox(root, M.woodDark, 2.5, 0.12, 0.16, 0, 2.0, -1.1);
      this.addBox(root, M.woodDark, 2.5, 0.12, 0.16, 0, 2.0, 1.1);
      this.addBox(root, M.wood, 1.4, 0.3, 1.0, 0.4, 0.16, 0.4, 0.4);
      this.addBox(root, M.stone, 1.2, 0.26, 0.9, -0.5, 0.14, -0.3, -0.3);
      return view;
    }
    const addFire = (fx, fy, fz, scale = 1) => {
      const flame = this.addCyl(root, M.fire, 0.03, 0.78 * scale, 1.25 * scale, fx, fy + 0.62 * scale, fz, 5);
      this.addCyl(root, M.fireHot, 0.02, 0.42 * scale, 0.8 * scale, fx, fy + 0.52 * scale, fz, 5);
      const em = this.addCyl(root, M.ember, 0.7 * scale, 1.1 * scale, 0.18, fx, fy + 0.09, fz, 7);
      view.fire = { flame, em, x: st.x + fx, y: gy + fy + 0.5, z: st.z + fz, scale, viewId: st.id };
      this.fires.push(view.fire);
      view.smoke = this.addSmokeEmitter(new B.Vector3(st.x + fx, gy + fy + 0.9 * scale, st.z + fz), scale, 'campfire');
      return view.fire;
    };
    switch (st.type) {
      case 'campfire': {
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          this.addCyl(root, M.stoneDark, 0.44, 0.56, 0.3, Math.cos(a) * 0.72, 0.15, Math.sin(a) * 0.72, 6, a);
        }
        this.addBox(root, M.woodDark, 0.9, 0.14, 0.16, 0, 0.22, 0, 0.5);
        this.addBox(root, M.woodDark, 0.9, 0.14, 0.16, 0, 0.22, 0, -0.7);
        addFire(0, 0.3, 0, 1.15);
        break;
      }
      case 'market':
      case 'frontier_market': {
        const w = st.type === 'frontier_market' ? 4.2 : 2.8;
        this.addBox(root, M.wood, w, 0.75, 1.0, 0, 0.45, 0, 0);
        for (const sx of [-w / 2, w / 2]) for (const sz of [-0.55, 0.55]) this.addCyl(root, M.woodDark, 0.1, 0.13, 2.2, sx, 1.1, sz, 5);
        for (const sx of [-w / 2, w / 2]) for (const sz of [-0.55, 0.55]) this.addCyl(root, M.woodDark, 0.08, 0.1, 2.0, sx, 1.05, sz * 0.55, 4);
        const awning = B.MeshBuilder.CreateBox('awning', { width: w + 0.5, height: 0.08, depth: 1.8 }, this.scene);
        awning.position.set(0, 2.3, 0.15); awning.rotation.x = -0.18; awning.material = clanMat.banner; awning.parent = root; awning.isPickable = false; awning.receiveShadows = true; this.addShadowCaster(awning);
        this.addBox(root, M.grain, 0.5, 0.36, 0.42, -w * 0.25, 1.0, 0, 0.2);
        this.addBox(root, M.hide, 0.56, 0.24, 0.44, w * 0.2, 0.95, 0.05, -0.25);
        view.smoke = this.addSmokeEmitter(new B.Vector3(st.x, gy + 2.0, st.z), 0.4, 'hearth');
        break;
      }
      case 'workshop': {
        this.addBox(root, M.wood, 3.4, 2.2, 2.5, 0, 1.1, 0, 0);
        this.addGableRoof(root, M.roof, 3.8, 1.25, 2.9, 0, 2.24, 0);
        this.addBox(root, M.woodDark, 1.9, 0.2, 0.8, 0, 1.05, 1.55, 0);
        for (const sx of [-0.8, 0.8]) this.addBox(root, M.woodDark, 0.16, 0.9, 0.16, sx, 0.5, 1.55);
        this.addBox(root, M.iron, 0.55, 0.26, 0.32, 0.4, 1.28, 1.55, 0.2);
        this.addChimney(root, 1.0, 3.1, -0.6);
        view.smoke = this.addSmokeEmitter(new B.Vector3(st.x + 0.9, gy + 4.3, st.z - 0.5), 0.85, 'chimney');
        break;
      }
      case 'farm': {
        const mat = new B.PBRMaterial('farmSoil', this.scene);
        mat.albedoColor = c3(0x45342a); mat.roughness = 0.82; mat.metallic = 0;
        const rotated = !!(this.sim.clanKnowsInvention && this.sim.clanKnowsInvention(st.clan, 'crop_rotation'));
        const rows = rotated ? 7 : 5;
        for (let i = 0; i < rows; i++) {
          const z = rotated ? -2.8 + i * 0.93 : -2.1 + i * 1.05;
          this.addBox(root, i % 2 ? M.soil : mat, 4.6, 0.14, 0.62, 0, 0.07, z, 0);
          this.addBox(root, rotated && i % 2 ? M.cropAlt : M.grain, 4.3, 0.2 + (i % 2) * 0.1, 0.22, 0, 0.26, z + 0.2, 0);
        }
        break;
      }
      case 'corral': {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          this.addCyl(root, M.woodDark, 0.12, 0.16, 1.25, Math.cos(a) * 2.4, 0.62, Math.sin(a) * 2.4, 5);
        }
        for (const y of [0.55, 1.0]) {
          const ring = B.MeshBuilder.CreateTorus('corralRail', { diameter: 4.8, thickness: 0.08, tessellation: 18 }, this.scene);
          ring.position.y = y; ring.material = M.wood; ring.parent = root; ring.isPickable = false; ring.receiveShadows = true;
        }
        this.addBox(root, M.stoneDark, 1.2, 0.4, 0.5, 1.2, 0.2, 1.4);
        break;
      }
      case 'kiln': {
        this.addSphere(root, M.clay, 2.4, 0, 0.95, 0, 1, 0.82, 1, 10);
        this.addCyl(root, M.stoneDark, 0.55, 0.75, 1.9, 0.55, 2.1, -0.35, 7);
        this.addBox(root, M.ember, 0.55, 0.42, 0.14, 0, 0.55, 1.1);
        view.smoke = this.addSmokeEmitter(new B.Vector3(st.x + 0.5, gy + 3.2, st.z - 0.3), 0.75, 'chimney');
        break;
      }
      case 'forge': {
        this.addBox(root, M.stoneDark, 2.6, 0.7, 2.2, 0, 0.35, 0, 0);
        this.addBox(root, M.stone, 1.2, 0.75, 0.9, 0.4, 1.05, 0, 0);
        this.addBox(root, M.ember, 0.7, 0.14, 0.5, 0.4, 1.46, 0);
        this.addBox(root, M.iron, 0.7, 0.24, 0.3, -0.4, 0.86, 0.2, 0.3);
        this.addCyl(root, M.woodDark, 0.1, 0.14, 2.0, -1.0, 1.7, -0.8, 5);
        addFire(0.4, 1.5, 0, 0.45);
        break;
      }
      case 'wall': {
        const r = 2.7;
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * Math.PI * 2;
          const h = 1.5 + ((i * 7) % 5) * 0.12;
          this.addCyl(root, M.woodDark, 0.14, 0.24, h, Math.cos(a) * r, h / 2, Math.sin(a) * r, 5);
          this.addCyl(root, M.wood, 0.02, 0.24, 0.42, Math.cos(a) * r, h + 0.2, Math.sin(a) * r, 5);
        }
        for (const y of [0.8, 1.35]) {
          const ring = B.MeshBuilder.CreateTorus('palisadeRail', { diameter: r * 2 + 0.15, thickness: 0.1, tessellation: 22 }, this.scene);
          ring.position.y = y; ring.material = M.wood; ring.parent = root; ring.isPickable = false; ring.receiveShadows = true; this.addShadowCaster(ring);
        }
        this.addBanner(root, st.clan, 0, 0.2, 0, 3.0);
        break;
      }
      case 'shrine': {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          this.addCyl(root, M.stone, 0.42, 0.62, 1.55 + (i % 2) * 0.5, Math.cos(a) * 1.7, 0.85, Math.sin(a) * 1.7, 5, a, 0, 0.05);
        }
        this.addCyl(root, M.woodDark, 0.1, 0.14, 2.8, 0, 1.4, 0, 5);
        this.addBanner(root, st.clan, 0, 1.4, 0, 1.8);
        this.addCyl(root, M.ember, 0.5, 0.8, 0.24, 0, 0.14, 0.4, 7);
        addFire(0, 0.3, 0.4, 0.55);
        break;
      }
      case 'keep': {
        const lvl = st.level || 1;
        const w = 3.2 + lvl * 0.35;
        this.addBox(root, M.stone, w, 3.4 + lvl * 0.5, w, 0, (3.4 + lvl * 0.5) / 2, 0, 0);
        this.addBox(root, M.stoneDark, w + 0.3, 0.4, w + 0.3, 0, 3.6 + lvl * 0.5, 0);
        for (let i = 0; i < 4; i++) this.addBox(root, M.stoneDark, 0.55, 0.5, 0.55, (i - 1.5) * (w / 4), 4.0 + lvl * 0.5, w / 2 - 0.2);
        this.addBox(root, M.window, 0.42, 0.85, 0.1, 0, 2.2, w / 2 + 0.04);
        this.addBox(root, M.woodDark, 1.0, 1.9, 0.14, 0, 0.95, w / 2 + 0.05);
        this.addBanner(root, st.clan, 0, 4.0 + lvl * 0.5, 0, 3.2);
        this.addSmokeEmitter(new B.Vector3(st.x, gy + 5.2 + lvl * 0.5, st.z), 0.7, 'chimney');
        view.smoke = this.smokeEmitters[this.smokeEmitters.length - 1];
        break;
      }
      case 'mill': {
        this.addCyl(root, M.stoneDark, 1.7, 2.1, 0.5, 0, 0.25, 0, 8);
        this.addCyl(root, M.plaster, 1.3, 1.75, 3.4, 0, 2.0, 0, 8);
        this.addCyl(root, M.roof, 0.12, 1.7, 1.3, 0, 4.35, 0, 8);
        this.addBox(root, M.woodDark, 0.85, 1.55, 0.12, 0, 0.85, 1.62);
        const rotor = new B.TransformNode('millRotor', this.scene);
        rotor.parent = root; rotor.position.set(0, 4.15, 1.65);
        for (let i = 0; i < 4; i++) {
          const ang = i * Math.PI / 2 + Math.PI / 4;
          this.addBox(rotor, M.woodDark, 0.16, 2.9, 0.1, Math.cos(ang) * 1.25, Math.sin(ang) * 1.25, 0, 0, 0, ang - Math.PI / 2);
          this.addBox(rotor, M.hide, 0.62, 1.55, 0.06, Math.cos(ang) * 1.75, Math.sin(ang) * 1.75, 0.04, 0, 0, ang - Math.PI / 2);
        }
        this.addBox(rotor, M.iron, 0.3, 0.3, 0.3, 0, 0, 0.05);
        view.rotor = rotor; view.spinSpeed = 0.55;
        this.addBanner(root, st.clan, 1.25, 0.2, -0.6, 2.4);
        break;
      }
      case 'waterwheel': {
        for (const sx of [-1.6, 1.6]) for (const sz of [-0.7, 0.7]) this.addCyl(root, M.woodDark, 0.14, 0.2, 2.85, sx, 1.42, sz, 5);
        this.addBox(root, M.woodDark, 3.6, 0.16, 0.22, 0, 2.75, 0, 0);
        const wheel = new B.TransformNode('waterWheel', this.scene);
        wheel.parent = root; wheel.position.set(0, 1.55, 0);
        const rim = B.MeshBuilder.CreateTorus('wheelRim', { diameter: 2.5, thickness: 0.22, tessellation: 18 }, this.scene);
        rim.material = M.wood; rim.rotation.x = Math.PI / 2; rim.parent = wheel; rim.isPickable = false; rim.receiveShadows = true; this.addShadowCaster(rim);
        for (let i = 0; i < 4; i++) {
          this.addBox(wheel, M.woodDark, 0.16, 2.35, 0.12, 0, 0, 0, 0, 0, i * Math.PI / 4);
        }
        this.addCyl(wheel, M.iron, 0.46, 0.46, 0.36, 0, 0, 0, 6, 0, Math.PI / 2, 0);
        view.rotor = wheel; view.spinSpeed = 0.95;
        this.addBox(root, M.woodDark, 3.2, 0.32, 0.9, 0, 0.35, 1.1, 0);
        this.addBox(root, M.water, 2.9, 0.08, 0.62, 0, 0.54, 1.1, 0);
        break;
      }
      case 'infirmary': {
        this.addBox(root, M.plaster, 3.6, 2.4, 2.7, 0, 1.2, 0, 0);
        this.addGableRoof(root, M.roof, 4.0, 1.25, 3.1, 0, 2.42, 0);
        this.addBox(root, M.woodDark, 1.0, 1.85, 0.14, 0, 0.93, 1.42, 0);
        this.addBox(root, M.window, 0.55, 0.65, 0.1, -1.0, 1.5, 1.37);
        this.addBox(root, M.window, 0.55, 0.65, 0.1, 1.0, 1.5, 1.37);
        this.addBox(root, M.healerRed, 0.14, 0.72, 0.08, 0, 2.05, 1.4);
        this.addBox(root, M.healerRed, 0.62, 0.15, 0.08, 0, 2.05, 1.4);
        for (const hx of [-1.3, 1.3]) {
          this.addBox(root, M.soil, 0.9, 0.16, 0.5, hx, 0.08, 1.9);
          this.addBox(root, M.cropAlt, 0.72, 0.2, 0.34, hx, 0.22, 1.9);
        }
        this.addChimney(root, -1.0, 3.3, -0.5);
        view.smoke = this.addSmokeEmitter(new B.Vector3(st.x - 1.0, gy + 4.4, st.z - 0.5), 0.6, 'hearth');
        this.addBanner(root, st.clan, 1.1, 0.2, -1.2, 2.4);
        break;
      }
      case 'library': {
        this.addBox(root, M.stoneDark, 3.9, 1.1, 3.0, 0, 0.55, 0, 0);
        this.addBox(root, M.plaster, 3.6, 1.55, 2.75, 0, 1.85, 0, 0);
        this.addGableRoof(root, M.roof, 4.1, 1.35, 3.2, 0, 2.65, 0);
        this.addBox(root, M.woodDark, 1.0, 1.85, 0.14, 0, 0.95, 1.42, 0);
        for (const wx of [-1.1, 0, 1.1]) this.addBox(root, M.window, 0.55, 0.8, 0.1, wx, 2.0, 1.39);
        this.addBox(root, M.woodDark, 0.8, 0.45, 0.5, 1.35, 1.65, 1.55);
        this.addBox(root, M.gold, 0.36, 0.12, 0.28, 1.35, 1.93, 1.55);
        this.addBox(root, M.iron, 0.32, 0.1, 0.26, 1.35, 2.07, 1.55, 0.3);
        this.addBanner(root, st.clan, 0, 0.2, -1.2, 3.0);
        this.addChimney(root, -1.0, 3.4, -0.6);
        view.smoke = this.addSmokeEmitter(new B.Vector3(st.x - 1.0, gy + 4.5, st.z - 0.6), 0.55, 'chimney');
        break;
      }
      case 'bridge': {
        this.addBox(root, M.wood, 9.5, 0.24, 2.6, 0, 0.5, 0, 0);
        for (const sz of [-1.25, 1.25]) {
          this.addBox(root, M.woodDark, 9.5, 0.12, 0.16, 0, 1.35, sz);
          for (const sx of [-4.2, -1.4, 1.4, 4.2]) this.addCyl(root, M.woodDark, 0.12, 0.16, 1.35, sx, 0.72, sz, 5);
        }
        break;
      }
      case 'stone_circle': {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2, r = 3.4;
          const h = 2.4 + (i % 3) * 0.5;
          this.addCyl(root, M.stone, 0.55, 0.95, h, Math.cos(a) * r, h / 2, Math.sin(a) * r, 5, a, 0, 0.04);
        }
        this.addBox(root, M.stone, 1.8, 0.35, 1.2, 0, 0.18, 0, 0.3);
        this.mats.rune.emissiveIntensity = Math.max(this.mats.rune.emissiveIntensity, 2.0);
        break;
      }
      default: {
        this.addBox(root, M.wood, 2.2, 1.8, 2.2, 0, 0.9, 0);
        this.addGableRoof(root, M.roof, 2.6, 1.0, 2.6, 0, 1.82, 0);
      }
    }
    return view;
  }

  // -------------------------------------------------------------------------
  // Agents, animals, warbands, caravans
  // -------------------------------------------------------------------------

  ensureAgentTemplates() {
    if (this.agentTemplates) return;
    const make = (fn) => { const m = fn(); m.setEnabled(false); m.isPickable = false; m.receiveShadows = true; m.alwaysSelectAsActiveMesh = true; return m; };
    this.agentTemplates = {
      body: make(() => B.MeshBuilder.CreateCylinder('agentBody', { diameterTop: 0.36, diameterBottom: 0.58, height: 1.15, tessellation: 6 }, this.scene)),
      head: make(() => B.MeshBuilder.CreateSphere('agentHead', { diameter: 0.34, segments: 6 }, this.scene)),
      hood: make(() => B.MeshBuilder.CreateCylinder('agentHood', { diameterTop: 0.06, diameterBottom: 0.4, height: 0.34, tessellation: 5 }, this.scene)),
    };
    this.agentMats = {};
    for (const c of CLAN_DEFS) this.agentMats[c.id] = this.mats.clan[c.id] ? this.mats.clan[c.id].cloth : this.mats.plaster;
  }

  syncAgents(dt) {
    this.ensureAgentTemplates();
    const sim = this.sim, t = this.clock;
    for (const a of sim.agents) {
      let view = this.agentViews.get(a.id);
      if (!view) {
        if (this.agentViews.size > 180) continue;
        const cm = this.mats.clan[a.clan] || this.mats.clan.outlaw;
        const body = this.agentTemplates.body.clone('ab' + a.id);
        body.setEnabled(true); body.material = cm.cloth; body.isPickable = false; body.receiveShadows = true;
        const head = this.agentTemplates.head.clone('ah' + a.id);
        head.setEnabled(true); head.material = this.mats.skin; head.isPickable = false; head.receiveShadows = true;
        const hood = this.agentTemplates.hood.clone('aho' + a.id);
        hood.setEnabled(true); hood.material = cm.dark; hood.isPickable = false; hood.receiveShadows = true;
        this.addShadowCaster(body);
        view = { body, head, hood, clan: a.clan };
        this.agentViews.set(a.id, view);
      }
      const dead = a.dead;
      view.body.setEnabled(!dead); view.head.setEnabled(!dead); view.hood.setEnabled(!dead);
      if (dead) continue;
      const child = a.age < 16 ? clamp01(0.5 + a.age * 0.032) : 1;
      const gh = (a.genome && a.genome.height ? a.genome.height : 0.7);
      const sc = (gh * 0.22 + 0.88) * (0.55 + child * 0.45);
      const walking = a.moving && (a.walkSpeed || 0) > 0.05;
      const bob = walking ? Math.abs(Math.sin(a.phase || 0)) * 0.05 : 0;
      const gy = a.y != null ? a.y : groundHeight(a.x, a.z);
      const yaw = typeof a.facing === 'number' ? a.facing : 0;
      view.body.position.set(a.x, gy + 0.62 * sc + bob, a.z);
      view.body.rotation.y = yaw;
      view.body.scaling.set(sc, sc, sc);
      view.head.position.set(a.x, gy + 1.33 * sc + bob, a.z);
      view.head.rotation.y = yaw;
      view.head.scaling.set(sc, sc, sc);
      view.hood.position.set(a.x, gy + 1.52 * sc + bob, a.z);
      view.hood.rotation.y = yaw;
      view.hood.scaling.set(sc, sc, sc);
      // update clan material when allegiance changes
      if (view.clan !== a.clan) {
        const cm = this.mats.clan[a.clan] || this.mats.clan.outlaw;
        view.body.material = cm.cloth; view.hood.material = cm.dark; view.clan = a.clan;
      }
    }
  }

  syncAnimals() {
    this.ensureAnimalTemplate();
    for (const an of this.sim.animals || []) {
      let view = this.animalViews.get(an.id);
      if (!view) {
        if (this.animalViews.size > 90) continue;
        const body = this.animalTemplates.body.clone('anb' + an.id); body.setEnabled(true); body.material = an.kind === 'boar' ? this.mats.hide : this.mats.ox; body.isPickable = false; body.receiveShadows = true;
        const head = this.animalTemplates.head.clone('anh' + an.id); head.setEnabled(true); head.material = body.material; head.isPickable = false; head.receiveShadows = true;
        this.addShadowCaster(body);
        view = { body, head };
        this.animalViews.set(an.id, view);
      }
      const alive = an.alive !== false && !an.dead;
      view.body.setEnabled(alive); view.head.setEnabled(alive);
      if (!alive) continue;
      const gy = an.y != null ? an.y : groundHeight(an.x, an.z);
      const yaw = an.facing || 0;
      const sc = an.kind === 'deer' ? 0.72 : an.kind === 'boar' ? 0.78 : 1.0;
      view.body.position.set(an.x, gy + 0.62 * sc, an.z); view.body.rotation.y = yaw; view.body.scaling.set(sc, sc, sc);
      view.head.position.set(an.x + Math.sin(yaw) * 0.62 * sc, gy + 0.78 * sc, an.z + Math.cos(yaw) * 0.62 * sc);
      view.head.rotation.y = yaw; view.head.scaling.set(sc, sc, sc);
    }
  }

  ensureAnimalTemplate() {
    if (this.animalTemplates) return;
    const mk = (fn) => { const m = fn(); m.setEnabled(false); m.isPickable = false; m.receiveShadows = true; m.alwaysSelectAsActiveMesh = true; return m; };
    this.animalTemplates = {
      body: mk(() => B.MeshBuilder.CreateBox('animalBody', { width: 0.66, height: 0.56, depth: 1.05 }, this.scene)),
      head: mk(() => B.MeshBuilder.CreateBox('animalHead', { width: 0.38, height: 0.34, depth: 0.42 }, this.scene)),
    };
  }

  syncWarbands() {
    const seen = new Set();
    for (const wb of this.sim.warbands || []) {
      seen.add(wb.id);
      let view = this.warbandViews.get(wb.id);
      if (!view) {
        const cm = this.mats.clan[wb.clan] || this.mats.clan.outlaw;
        const root = new B.TransformNode('warband' + wb.id, this.scene);
        this.addCyl(root, this.mats.woodDark, 0.09, 0.12, 3.4, 0, 1.7, 0, 5);
        const flag = B.MeshBuilder.CreatePlane('wbFlag', { width: 1.4, height: 0.85, sideOrientation: B.Mesh.DOUBLESIDE }, this.scene);
        flag.position.set(0.72, 2.9, 0); flag.material = cm.banner; flag.parent = root; flag.isPickable = false;
        view = { root, flag };
        this.warbandViews.set(wb.id, view);
      }
      const gy = groundHeight(wb.x, wb.z);
      view.root.position.set(wb.x, gy, wb.z);
      // War hosts carry a larger war banner
      if (view.flag) view.flag.scaling.set(wb.warId ? 1.55 : 1, wb.warId ? 1.35 : 1, 1);
    }
    for (const [id, view] of this.warbandViews) if (!seen.has(id)) { view.root.dispose(false, false); this.warbandViews.delete(id); }
  }

  syncCaravans() {
    const seen = new Set();
    for (const c of this.sim.caravans || []) {
      seen.add(c.id);
      let view = this.caravanViews.get(c.id);
      if (!view) {
        const root = new B.TransformNode('caravan' + c.id, this.scene);
        this.addBox(root, this.mats.wood, 0.95, 0.55, 1.5, 0, 0.72, 0, 0);
        this.addBox(root, this.mats.hide, 0.5, 0.5, 0.9, 0, 0.82, 1.2, 0);
        this.addBox(root, this.mats.grain, 0.5, 0.34, 0.4, 0, 1.05, -0.3, 0.2);
        const cm = this.mats.clan[c.from] || this.mats.clan.outlaw;
        this.addCyl(root, this.mats.woodDark, 0.06, 0.08, 1.5, -0.4, 1.2, -0.6, 4);
        const flag = B.MeshBuilder.CreatePlane('cvFlag', { width: 0.6, height: 0.4, sideOrientation: B.Mesh.DOUBLESIDE }, this.scene);
        flag.position.set(-0.4, 1.75, -0.72); flag.rotation.y = Math.PI / 2; flag.material = cm.banner; flag.parent = root; flag.isPickable = false;
        view = { root };
        this.caravanViews.set(c.id, view);
      }
      const gy = groundHeight(c.x, c.z);
      view.root.position.set(c.x, gy + Math.abs(Math.sin(c.walkPhase || 0)) * 0.02, c.z);
      view.root.rotation.y = c.facing || 0;
    }
    for (const [id, view] of this.caravanViews) if (!seen.has(id)) { view.root.dispose(false, false); this.caravanViews.delete(id); }
  }

  // -------------------------------------------------------------------------
  // Picking, selection, overlays
  // -------------------------------------------------------------------------

  projectPoint(x, y, z) {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    try { this.scene.updateTransformMatrix(); } catch (_) { }
    const p = B.Vector3.Project(new B.Vector3(x, y, z), B.Matrix.Identity(), this.scene.getTransformMatrix(), this.camera.viewport.toGlobal(w, h));
    return { x: p.x, y: p.y, z: p.z };
  }

  groundPoint(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const w = rect.width || window.innerWidth, h = rect.height || window.innerHeight;
    const x = clientX - rect.left, y = clientY - rect.top;
    const near = B.Vector3.Unproject(new B.Vector3(x, y, 0), w, h, B.Matrix.Identity(), this.camera.getViewMatrix(), this.camera.getProjectionMatrix());
    const far = B.Vector3.Unproject(new B.Vector3(x, y, 1), w, h, B.Matrix.Identity(), this.camera.getViewMatrix(), this.camera.getProjectionMatrix());
    const dir = far.subtract(near);
    if (Math.abs(dir.y) < 1e-5) return { x: this.target.x, z: this.target.z };
    const t = (0.25 - near.y) / dir.y;
    const hit = near.add(dir.scale(t));
    return { x: hit.x, z: hit.z };
  }

  pickAt(clientX, clientY) {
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
    for (const m of this.sim.monoliths || []) {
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

  agentsInBox(x1, y1, x2, y2) {
    const left = Math.min(x1, x2), right = Math.max(x1, x2), top = Math.min(y1, y2), bottom = Math.max(y1, y2);
    const out = [];
    for (const a of this.sim.agents) {
      if (a.dead) continue;
      const p = this.projectPoint(a.x, a.y + 0.8, a.z);
      if (p.x >= left && p.x <= right && p.y >= top && p.y <= bottom) out.push(a.id);
    }
    return out;
  }

  updateSelectBox(x1, y1, x2, y2) {
    const el = this.selectBoxEl; if (!el) return;
    el.hidden = false;
    el.style.left = Math.min(x1, x2) + 'px'; el.style.top = Math.min(y1, y2) + 'px';
    el.style.width = Math.abs(x2 - x1) + 'px'; el.style.height = Math.abs(y2 - y1) + 'px';
  }

  hideSelectBox() { if (this.selectBoxEl) this.selectBoxEl.hidden = true; }

  syncSelectionVisuals() {
    // selected ring pool (agent multi-selection + single selection)
    const ids = [...this.selectionIds];
    const single = this.selected && this.selected.type !== 'agent' ? this.selected : null;
    let idx = 0;
    const placeRing = (x, z, y, radius) => {
      let ring = this.selectionRings[idx];
      if (!ring) {
        ring = B.MeshBuilder.CreateTorus('selRing', { diameter: 2, thickness: 0.07, tessellation: 24 }, this.scene);
        ring.material = this.mats.ring; ring.isPickable = false; ring.receiveShadows = false;
        this.selectionRings.push(ring);
      }
      ring.setEnabled(true);
      ring.position.set(x, y + 0.14, z);
      ring.scaling.set(radius, 1, radius);
      idx++;
    };
    for (const id of ids) {
      const a = this.sim.agent(id);
      if (a && !a.dead) placeRing(a.x, a.z, a.y != null ? a.y : groundHeight(a.x, a.z), 0.75);
    }
    if (single) {
      if (single.type === 'structure') {
        const s = this.sim.structures.find(st => st.id === single.id);
        if (s) placeRing(s.x, s.z, groundHeight(s.x, s.z), (STRUCTURES[s.type] && STRUCTURES[s.type].radius ? STRUCTURES[s.type].radius : 2) + 0.4);
      } else if (single.type === 'monolith') {
        const m = (this.sim.monoliths || []).find(mm => mm.id === single.id);
        if (m) placeRing(m.x, m.z, m.y != null ? m.y : groundHeight(m.x, m.z), 1.5);
      } else if (single.type === 'agent') {
        const a = this.sim.agent(single.id);
        if (a && !a.dead) placeRing(a.x, a.z, a.y != null ? a.y : groundHeight(a.x, a.z), 0.8);
      }
    }
    for (let i = idx; i < this.selectionRings.length; i++) this.selectionRings[i].setEnabled(false);
  }

  // -------------------------------------------------------------------------
  // Input: touch pan / pinch zoom / tap inspect, mouse pan/wheel/box-select
  // -------------------------------------------------------------------------

  bindControls() {
    const c = this.canvas;
    c.style.touchAction = 'none';
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      if (e.cancelable) e.preventDefault();
      this.stopCameraOrbit();
      try { c.setPointerCapture(e.pointerId); } catch (_) { }
      const selectDrag = e.pointerType === 'mouse' && e.button === 0 && this.boxSelectMode;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, start: performance.now(), g: this.groundPoint(e.clientX, e.clientY), button: e.button, selectDrag });
      if (this.pointers.size === 1) { this.gestureMoved = false; this.pinchStart = 0; }
      else if (this.pointers.size === 2) {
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
          if (!this.ghost) this.createGhost();
          const gp = this.groundPoint(e.clientX, e.clientY);
          this.ghost.position.set(gp.x, groundHeight(gp.x, gp.z), gp.z);
        } else if (this.placement === 'build' && this.buildGhost) {
          const gp = this.groundPoint(e.clientX, e.clientY);
          this.buildGhost.position.set(gp.x, groundHeight(gp.x, gp.z) + 0.06, gp.z);
        }
        return;
      }
      if (e.cancelable) e.preventDefault();
      p.x = e.clientX; p.y = e.clientY;
      if (this.pointers.size === 1) {
        if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 5) this.gestureMoved = true;
        if (p.selectDrag) { if (this.gestureMoved) this.updateSelectBox(p.sx, p.sy, e.clientX, e.clientY); return; }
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
        this.pinchGround = mg; this.followId = null;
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
        const rest = [...this.pointers.values()][0];
        rest.g = this.groundPoint(rest.x, rest.y); rest.sx = rest.x; rest.sy = rest.y; this.gestureMoved = true;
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
    c.addEventListener('touchstart', (e) => { if (e.cancelable && e.touches.length > 1) e.preventDefault(); }, { passive: false });
    c.addEventListener('touchmove', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.stopCameraOrbit();
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.04 : 0.0012));
      this.zoomGoal = clamp(this.zoomGoal * factor, 0.28, 3.3);
    }, { passive: false });
  }

  createGhost() {
    if (this.ghost) return;
    const g = new B.TransformNode('monolithGhost', this.scene);
    const ob = B.MeshBuilder.CreateCylinder('ghostOb', { diameterTop: 0.5, diameterBottom: 1.6, height: 6.2, tessellation: 4 }, this.scene);
    ob.position.y = 3.1; ob.material = this.mats.ghostMat; ob.parent = g; ob.isPickable = false;
    this.ghost = g;
    g.setEnabled(false);
  }

  // -------------------------------------------------------------------------
  // Public API used by main.js
  // -------------------------------------------------------------------------

  setPlacement(kind) {
    this.placement = kind;
    if (kind === 'monolith') { this.createGhost(); this.ghost.setEnabled(true); }
    else if (this.ghost) this.ghost.setEnabled(false);    if (this.buildGhost) this.buildGhost.setEnabled(false);
    if (this.buildGhostBase) this.buildGhostBase.setEnabled(false);
    this.buildGhostDef = null;
    this.canvas.style.cursor = kind ? 'crosshair' : 'grab';
  }

  setBuildPlacement(def) {
    this.placement = 'build';
    this.buildGhostDef = def || null;
    if (this.ghost) this.ghost.setEnabled(false);
    if (!this.buildGhost) {
      const disc = B.MeshBuilder.CreateGround('buildGhost', { width: 2, height: 2, subdivisions: 1 }, this.scene);
      disc.material = this.mats.ghostMat; disc.isPickable = false;
      this.buildGhost = disc;
      this.buildGhostBase = B.MeshBuilder.CreateTorus('buildGhostRing', { diameter: 2, thickness: 0.07, tessellation: 28 }, this.scene);
      this.buildGhostBase.material = this.mats.ring; this.buildGhostBase.isPickable = false;
    }
    const radius = def && def.type && STRUCTURES[def.type] ? (STRUCTURES[def.type].radius || 2.2) : 2.2;
    this.buildGhost.scaling.set(radius, 1, radius);
    this.buildGhostBase.scaling.set(radius, 1, radius);
    this.buildGhost.setEnabled(true);
    this.buildGhostBase.setEnabled(true);
    const gx = this.targetGoal.x, gz = this.targetGoal.z;
    this.buildGhost.position.set(gx, groundHeight(gx, gz) + 0.06, gz);
    this.buildGhostBase.position.set(gx, groundHeight(gx, gz) + 0.1, gz);
    this.canvas.style.cursor = 'crosshair';
  }

  setSelection(ids) { this.selectionIds = new Set(ids || []); }
  setBoxSelect(on) { this.boxSelectMode = !!on; this.hideSelectBox(); this.canvas.style.cursor = on ? 'crosshair' : (this.placement ? 'crosshair' : 'grab'); }
  setSelected(target) { this.selected = target; }
  setRealmOverlay(on) {
    this.realmOverlay = !!on;
    for (const v of this.holderViews) {
      v.root.setEnabled(this.realmOverlay);
      if (v.border) v.border.visibility = this.realmOverlay ? 0.85 : 0;
    }
    for (const v of this.warViews.values()) v.root.setEnabled(this.realmOverlay);
  }
  setFollow(id) { this.followId = id; }
  focusOn(x, z, zoom = null) {
    this.targetGoal.x = clamp(x, -WORLD_LIMIT, WORLD_LIMIT);
    this.targetGoal.z = clamp(z, -WORLD_LIMIT, WORLD_LIMIT);
    if (zoom != null) this.zoomGoal = clamp(zoom, 0.28, 3.3);
    this.stopCameraOrbit();
  }
  resetCamera() {
    this.targetGoal.x = 0; this.targetGoal.z = 0;
    this.zoomGoal = this.defaultZoom;
    this.camYawGoal = Math.PI / 4; this.camElevGoal = 0.73;
    this.orbitActive = false; this.orbitSpeed = 0; this.presetIndex = 0; this.followId = null; this.selected = null;
  }
  cycleCameraPreset() {
    this.presetIndex = (this.presetIndex + 1) % this.viewPresets.length;
    const p = this.viewPresets[this.presetIndex];
    this.targetGoal.x = p.x; this.targetGoal.z = p.z; this.zoomGoal = p.zoom;
    this.camYawGoal = p.yaw; this.camElevGoal = p.elev;
    this.orbitActive = Math.abs(p.orbit) > 0.001; this.orbitSpeed = p.orbit;
    return p.name;
  }
  stopCameraOrbit() { if (this.orbitActive) { this.orbitActive = false; } }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.mobile = w < 760;
    this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, this.mobile ? 2.5 : 2));
    this.engine.resize();
    this.setCameraFrustum();
    this.scalePost();
  }

  scalePost() {
    if (this.ssao && this.ssao._ratio) { /* ratio stays fixed; engine handles buffer resize */ }
  }

  // -------------------------------------------------------------------------
  // Environment & per-frame sync
  // -------------------------------------------------------------------------

  syncEnvironment(dt) {
    const env = this.sim.env || {};
    const day = env.dayFactor != null ? env.dayFactor : 1;
    const night = env.nightFactor != null ? env.nightFactor : 0;
    const seasonIdx = clamp(Math.round(env.seasonIndex || 0), 0, 3);
    const pal = SEASON_PALETTES[seasonIdx];
    const sky = this._sky || (this._sky = new B.Color3());
    if (day <= 0.02) sky.copyFrom(c3(pal.night));
    else {
      const duskK = clamp01(day * 2.1 - 0.1), dayK = day;
      const nightC = c3(pal.night), duskC = c3(pal.dusk), dayC = c3(pal.day);
      sky.set(
        (nightC.r + (duskC.r - nightC.r) * duskK) * (1 - dayK) + dayC.r * dayK,
        (nightC.g + (duskC.g - nightC.g) * duskK) * (1 - dayK) + dayC.g * dayK,
        (nightC.b + (duskC.b - nightC.b) * duskK) * (1 - dayK) + dayC.b * dayK,
      );
    }
    const hour = env.hour != null ? env.hour : 12;
    const cc = this.scene.clearColor;
    const fogC = c3(pal.fog).scale(0.52 + day * 0.4);
    if (env.rain > 0.1) fogC.scaleInPlace(1 - env.rain * 0.18);
    if (env.snowCover > 0.05) lerp3(fogC, fogC, c3(0xdfe9f2), Math.min(0.6, env.snowCover * 0.7));
    this.scene.fogColor.copyFrom(fogC);
    // Horizon melts into the fog; the sky above sits slightly darker
    cc.r = fogC.r * 0.86; cc.g = fogC.g * 0.86; cc.b = fogC.b * 0.88; cc.a = 1;
    this.scene.fogDensity = 0.0055 + (env.rain || 0) * 0.006 + (env.snow || 0) * 0.004 + (env.snowCover > 0.3 ? 0.002 : 0) + night * 0.0018 + (env.seasonIndex === 2 ? 0.002 : 0);

    // Keep sun calibration fixed; the sky, fog and hearths follow the clock.
    this.scene.environmentIntensity = 0.25 + day * 0.4 + (env.snowCover > 0.2 ? 0.06 : 0);

    // Wet PBR: slick mud, soaked stone and rain-darkened timber
    // Terrain and stone stay within roughness 0.65–0.85 with metallic 0.
    const slick = clamp01(0.18 + (env.rain || 0) * 0.85 + (env.mud || 0) * 0.6 + (env.seasonIndex === 0 ? 0.08 : 0));
    this.mats.mud.roughness = clamp(0.82 - slick * 0.16 - (env.snowCover || 0) * 0.04, 0.65, 0.85);
    this.mats.mud.environmentIntensity = 0.85 + slick * 0.55;
    this.mats.stone.roughness = clamp(0.80 - slick * 0.14, 0.65, 0.85);
    this.mats.stone.environmentIntensity = 0.8 + slick * 0.5;
    this.mats.stoneDark.roughness = clamp(0.82 - slick * 0.14, 0.65, 0.85);
    this.mats.stoneDark.environmentIntensity = 0.8 + slick * 0.5;
    this.mats.road.roughness = clamp(0.83 - slick * 0.14, 0.65, 0.85);
    this.mats.wood.roughness = clamp(0.96 - slick * 0.32, 0.45, 1.0);
    this.mats.wood.environmentIntensity = 0.75 + slick * 0.45;
    this.mats.woodDark.roughness = clamp(0.93 - slick * 0.28, 0.45, 1.0);
    this.mats.roof.roughness = clamp(0.96 - slick * 0.24, 0.5, 1.0);
    this.mats.puddle.alpha = clamp01(0.72 + slick * 0.28);
    this.mats.puddle.roughness = 0.07 + (1 - slick) * 0.04;
    this.mats.mud.albedoColor.set(slick > 0.3 ? 0.8 : 1, slick > 0.3 ? 0.84 : 1, slick > 0.3 ? 0.88 : 1);
    const wetTexShift = 1 - slick * 0.2;
    this.mats.mud.albedoColor.set(wetTexShift, wetTexShift * 1.01, wetTexShift * 1.02);

    // Water & ripples
    const wt = this.mats.water;
    const wcol = c3(env.frozen ? 0x9dc3d2 : (env.mud > 0.5 ? 0x5b6e68 : pal.water));
    lerp3(wt.albedoColor, wt.albedoColor, wcol, 1 - Math.exp(-dt * 1.6));
    wt.roughness = env.frozen ? 0.5 : 0.2;
    wt.alpha = env.frozen ? 0.6 : 0.86;
    this.waterRipple.uOffset = (this.waterRipple.uOffset + dt * 0.045) % 1;
    this.waterRipple.vOffset = (this.waterRipple.vOffset + dt * 0.11) % 1;
    this.updateTerrainSnow(env);

    // Seasonal foliage tint on instanced pines
    if (this.treeInstances) {
      const tc = pal.trees;
      lerp3(this.mats.treeDark.albedoColor, this.mats.treeDark.albedoColor, c3(tc[0]), 1 - Math.exp(-dt * 1.2));
      lerp3(this.mats.treeMid.albedoColor, this.mats.treeMid.albedoColor, c3(tc[1]), 1 - Math.exp(-dt * 1.2));
      lerp3(this.mats.treeLight.albedoColor, this.mats.treeLight.albedoColor, c3(tc[2]), 1 - Math.exp(-dt * 1.2));
    }
    this.mats.window.emissiveIntensity = 0.3 + night * 3.2 + ((env.rain || 0) + (env.snow || 0)) * 0.5;
    if (this.pipeline) {
      this.pipeline.imageProcessing.exposure = 1.1;
      this.pipeline.imageProcessing.contrast = 1.2;
      this.pipeline.bloomWeight = 0.42 + night * 0.22;
    }
    if (this.glow) this.glow.intensity = 0.7 + night * 0.45;
    // (CSM bounds stay fixed — animating shadowMaxZ every frame caused cascade shimmer)

    // mist planes and weather emitters follow the diorama focus
    const tx = this.target.x, tz = this.target.z;
    const dawn = hour >= 4 && hour < 9 ? 0.09 : (hour >= 18 && hour < 22 ? 0.07 : 0);
    const mistStrength = clamp(0.04 + (env.rain || 0) * 0.1 + (env.snow || 0) * 0.06 + night * 0.055 + dawn * 0.45 + (seasonIdx === 2 ? 0.045 : 0), 0.025, 0.18);
    const gy = groundHeight(tx, tz);
    for (const M of this.mistPlanes || []) {
      const tex = M.tex;
      tex.uOffset = (tex.uOffset + dt * M.scroll) % 1;
      tex.vOffset = (tex.vOffset + dt * M.scroll * 0.35) % 1;
      M.plane.position.set(tx + Math.sin(this.clock * 0.04 + M.phase) * 0.5, gy + M.height, tz + Math.cos(this.clock * 0.04 + M.phase) * 0.5);
      M.mat.alpha = mistStrength * (0.8 + 0.2 * Math.sin(this.clock * 0.1 + M.phase));
      M.mat.albedoColor.copyFrom(c3(0x93a9bf)).scaleInPlace(0.5 + day * 0.35);
      M.mat.emissiveColor.copyFrom(c3(0x4a607c)).scaleInPlace(0.4 + day * 0.2);
      M.plane.visibility = M.mat.alpha > 0.01 ? 1 : 0;
    }
    if (this.rainSystem) {
      const on = (env.rain || 0) > 0.03;
      this.rainSystem.emitter.set(tx, 13, tz);
      this.rainSystem.emitRate = on ? 140 + env.rain * 240 : 0;
      this.rainSystem.minEmitBox.set(-26, 0, -26); this.rainSystem.maxEmitBox.set(26, 6, 26);
    }
    if (this.snowSystem) {
      const on = (env.snow || 0) > 0.03 || (env.snowCover || 0) > 0.35;
      this.snowSystem.emitter.set(tx, 13, tz);
      this.snowSystem.emitRate = on ? 80 + (env.snow || 0.4) * 160 : 0;
    }
    if (this.mistSystem) {
      this.mistSystem.emitter.set(riverX(tz) + tx * 0.2, WATER_Y + 1.1, tz);
      this.mistSystem.emitRate = 1.4 + (env.rain || 0) * 2 + night * 1.2 + (seasonIdx === 2 ? 1.6 : 0);
    }
    // smoke emitter throttling: only emit for sources near the camera focus
    for (let i = 0; i < this.smokeEmitters.length; i++) {
      const e = this.smokeEmitters[i];
      const near = Math.abs(e.x - tx) < 58 && Math.abs(e.z - tz) < 58;
      if (near && !e.ps && this.smokeEmitters.length <= 26) this.ensureSmokeSystem(e);
      if (e.ps) {
        e.ps.emitRate = near ? (e.kind === 'chimney' ? 7 : e.kind === 'hearth' ? 2.5 : 9) : 0;
        e.ps.emitter.set(e.x, e.y, e.z);
      }
    }
    // flicker fires and assign nearest hearth point lights
    for (const f of this.fires) {
      if (f.flame) {
        const s = 0.82 + 0.22 * Math.sin(this.clock * 9 + (f.viewId || 0) * 1.7) + 0.08 * Math.sin(this.clock * 23 + (f.viewId || 0));
        f.flame.scaling.y = s; f.flame.scaling.x = 0.9 + 0.12 * Math.sin(this.clock * 7 + f.viewId);
        f.flame.rotation.y = this.clock * 0.6 + (f.viewId || 0);
      }
    }
    this.fireLightTimer -= dt;
    if (this.fireLightTimer <= 0) {
      this.fireLightTimer = 0.8;
      const sorted = this.fires.filter(f => f.x != null).map(f => ({ f, d: Math.hypot(f.x - tx, f.z - tz) })).sort((a, b) => a.d - b.d);
      for (let i = 0; i < this.fireLights.length; i++) {
        const l = this.fireLights[i];
        if (i < sorted.length && sorted[i].d < 78) {
          const f = sorted[i].f;
          l.position.set(f.x, f.y + 0.5, f.z);
          l._base = 4.2 * (f.scale || 1);
        } else l._base = 0;
      }
      if (this.emberSystem) {
        if (sorted.length && sorted[0].d < 75) {
          const f = sorted[0].f;
          this.emberSystem.emitter.set(f.x, f.y + 0.5, f.z);
          this.emberSystem.emitRate = 20 + (f.scale || 1) * 8;
        } else this.emberSystem.emitRate = 0;
      }
    }
    for (const l of this.fireLights) {
      if (l._base) l.intensity = l._base * (0.78 + 0.22 * Math.sin(this.clock * 11 + l.position.x));
      else l.intensity = 0;
    }
  }

  syncTiltShift() {
    if (!this.tiltEl) this.tiltEl = document.getElementById('tiltShift');
    if (!this.tiltEl) return;
    const zoomedOut = 1 - clamp01(this.zoom / 1.15);
    const blur = clamp(0.7 + zoomedOut * 0.8 + ((this.sim.env && this.sim.env.rain) || 0) * 0.1, 0.6, 1.6);
    const key = Math.round(blur * 12);
    if (key === this.tiltKey) return;
    this.tiltKey = key;
    this.tiltEl.style.setProperty('--tilt-blur', blur.toFixed(2) + 'px');
  }

  syncSlow() {
    this.updateResourceInstances();
    this.syncWarbands();
    this.syncCaravans();
    this.updateHoldingOverlay();
    for (const r of this.sim.runestones || []) {
      if (r._runes && r._runes[0]) r._runes[0].material.emissiveIntensity = 1.5 + this.sim.nightFactor * 1.5 + Math.sin(this.clock * 1.7 + (r.phase || 0)) * 0.5;
    }
  }

  sync(dt, initial = false) {
    this.clock += dt;
    if (this.followId != null) {
      const a = this.sim.agent(this.followId);
      if (a && !a.dead) { this.targetGoal.x = clamp(a.x, -WORLD_LIMIT, WORLD_LIMIT); this.targetGoal.z = clamp(a.z, -WORLD_LIMIT, WORLD_LIMIT); }
      else this.followId = null;
    }
    const k = 1 - Math.exp(-dt * 7.5);
    this.target.x += (this.targetGoal.x - this.target.x) * k;
    this.target.z += (this.targetGoal.z - this.target.z) * k;
    this.zoom += (this.zoomGoal - this.zoom) * (1 - Math.exp(-dt * 8));
    if (this.orbitActive) { this.camYawGoal += this.orbitSpeed * dt; }
    const dyaw = Math.atan2(Math.sin(this.camYawGoal - this.camYaw), Math.cos(this.camYawGoal - this.camYaw));
    this.camYaw += dyaw * (1 - Math.exp(-dt * 2.8));
    this.camElev += (this.camElevGoal - this.camElev) * (1 - Math.exp(-dt * 2.6));
    if (initial) { this.target.x = this.targetGoal.x; this.target.z = this.targetGoal.z; this.zoom = this.zoomGoal; this.camYaw = this.camYawGoal; this.camElev = this.camElevGoal; }
    this.setCameraFrustum();
    const orbitR = 64.2;
    const horiz = Math.cos(this.camElev) * orbitR;
    this.camera.position.set(
      this.target.x + Math.sin(this.camYaw) * horiz,
      Math.sin(this.camElev) * orbitR + 0.8,
      this.target.z + Math.cos(this.camYaw) * horiz,
    );
    this.camera.setTarget(new B.Vector3(this.target.x, 0.8, this.target.z));
    this.callbacks.cam = { x: this.target.x, z: this.target.z, zoom: this.zoom };

    // update placement ghosts position when not moving pointer
    if (this.placement === 'build' && this.buildGhost && this.buildGhost.isEnabled()) {
      const gx = this.targetGoal.x, gz = this.targetGoal.z;
      this.buildGhost.position.set(gx, groundHeight(gx, gz) + 0.06, gz);
      this.buildGhostBase.position.set(gx, groundHeight(gx, gz) + 0.1, gz);
    }

    this.syncStructures();
    for (const v of this.structureViews.values()) {
      if (v.rotor) v.rotor.rotation.z += dt * (v.spinSpeed || 0.6);
    }
    this.syncAgents(dt);
    this.syncAnimals();
    this.syncSelectionVisuals();
    this.shadowTimer -= dt;
    if (this.shadowTimer <= 0) { this.shadowTimer = 0.8; this.refreshShadowCasters(); }

    this.resourceTimer -= dt;
    if (this.resourceTimer <= 0) { this.resourceTimer = 2.2; this.updateResourceInstances(); }
    this.slowTimer -= dt;
    if (this.slowTimer <= 0) { this.slowTimer = 1.2; this.syncWarbands(); this.syncCaravans(); }
    this.roadTimer -= dt;
    if (this.roadTimer <= 0) { this.roadTimer = 2.4; this.syncStoneRoads(); }
    this.borderTimer -= dt;
    if (this.borderTimer <= 0) { this.borderTimer = 3; this.updateHoldingOverlay(); }
    this.warTimer -= dt;
    if (this.warTimer <= 0) { this.warTimer = 0.4; this.updateWarOverlay(); }
    this.weddingTimer -= dt;
    if (this.weddingTimer <= 0) { this.weddingTimer = 0.5; this.updateWeddingOverlay(); }
    this.syncEnvironment(dt);
    this.syncTiltShift();
  }

  render() {
    if (!this.engine || this.engine.isDisposed) return;
    this.engine.beginFrame();
    this.scene.render();
    this.engine.endFrame();
  }
}

// ---------------------------------------------------------------------------
// Post-processing setup helpers
// ---------------------------------------------------------------------------

function sceneEnableSSAO(renderer) {
  const scene = renderer.scene;
  if (!B.SSAO2RenderingPipeline) return;
  try { if (scene.enableGeometryBufferRenderer) scene.enableGeometryBufferRenderer(0.5); } catch (_) { }
  const ratio = renderer.mobile ? 0.5 : 0.75;
  const ssao = new B.SSAO2RenderingPipeline('ashenSSAO', scene, { ssaoRatio: ratio, blurRatio: 1 }, [renderer.camera]);
  ssao.radius = 1.5;
  ssao.totalStrength = 1.2;
  ssao.samples = renderer.mobile ? 8 : 16;
  ssao.maxZ = 250;
  ssao.expensiveBlur = !renderer.mobile;
  ssao.bilateralSamples = renderer.mobile ? 4 : 8;
  ssao.bypassBlur = false;
  renderer.ssao = ssao;
}

// ---------------------------------------------------------------------------
// Voronoi holding borders (same clipping algorithm as the realm overlay)
// ---------------------------------------------------------------------------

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
