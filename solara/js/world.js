import {
  iso, buildGround, drawBuilding, drawProp, drawResident, drawPortrait,
} from './art.js';
import {
  ROLES, ROLE_ORDER, DISTRICTS, DISTRICT_MAP, RESIDENTS,
  GRAPH, nearestNode, pathBetween, SPOTS,
} from './data.js';

const DAY_MINUTES = 1440;
const DAY_SECONDS = 330; // one full day in about five and a half minutes
const SPOT_KEYS = new Map(SPOTS.map(s => [s, `${s.x}|${s.y}`]));
const SPOT_LIST = SPOTS;
const STATIC_BUILDINGS = [
  { type: 'building', key: 15.95 + 4.45 + 0.12, x0: 11.35, y0: 1.5, x1: 15.95, y1: 4.45, kind: 'workshop', name: 'Maker Row Workshop' },
  { type: 'building', key: 7.3 + 12.05 + 0.15, x0: 2.0, y0: 9.0, x1: 7.3, y1: 12.05, kind: 'civic', name: 'Civic Hall' },
  { type: 'building', key: 24.7 + 11.75 + 0.15, x0: 18.8, y0: 9.0, x1: 24.7, y1: 11.75, kind: 'watch', name: 'Watch House' },
  { type: 'building', key: 4.6 + 17.3 + 0.1, x0: 2.1, y0: 15.2, x1: 4.6, y1: 17.3, kind: 'greenhouse', name: 'Seed House' },
  { type: 'building', key: 21.45 + 17.75 + 0.2, x0: 19.25, y0: 15.2, x1: 21.45, y1: 17.75, kind: 'homeA', name: 'Lantern Homes — East' },
  { type: 'building', key: 24.45 + 18.75 + 0.2, x0: 22.15, y0: 16.0, x1: 24.45, y1: 18.75, kind: 'homeB', name: 'Lantern Homes — West' },
  { type: 'building', key: 24.78 + 2.75 + 0.25, x0: 23.28, y0: 1.35, x1: 24.78, y1: 2.75, kind: 'battery', name: 'Sunwell Battery' },
];

function makeProps() {
  const props = [];
  const add = (p) => {
    props.push(p);
    return p;
  };
  const tree = (x, y, size = 1, extra = {}) => add({ type: 'prop', kind: 'tree', x, y, size, seed: (x * 7.13 + y * 3.7) % 6.28, key: x + y + 0.04, ...extra });
  const lamp = (x, y) => add({ type: 'prop', kind: 'lamp', x, y, seed: (x + y * 1.3) % 6.28, key: x + y + 0.08 });
  const flower = (x, y) => add({ type: 'prop', kind: 'solarflower', x, y, seed: (x * 2.1 + y) % 6.28, key: x + y + 0.1 });

  // Park & willow
  tree(13.62, 15.5, 1.3, { willow: true });
  tree(11.55, 16.05, 0.9, { fruit: '#f0a05d', tones: ['#467b5a', '#639965', '#80af6e', '#a5c880'] });
  tree(15.7, 15.95, 0.95, { tones: ['#4e7c59', '#709f69', '#90b878', '#b4cd8a'] });
  tree(11.42, 19.15, 0.85, { type: 'cypress' });
  tree(16.02, 18.9, 0.92, { fruit: '#eb9b91' });
  tree(11.6, 14.95, 0.72);
  tree(15.6, 19.35, 0.78, { fruit: '#f0c55c' });

  // Helios edges, orchard and Seed Garden
  tree(1.35, 1.9, 0.82, { fruit: '#f1a75d' });
  tree(8.15, 5.9, 0.78, { tones: ['#5a8b58', '#7aa766', '#99bf7c', '#c0d694'] });
  tree(2.52, 18.7, 0.9, { fruit: '#ef9c55' });
  tree(4.15, 19.02, 0.84, { fruit: '#ed8d8c' });
  tree(7.15, 19.18, 0.9, { fruit: '#f2c252' });
  tree(1.35, 14.42, 0.74, { type: 'cypress' });
  tree(8.08, 18.1, 0.68, { fruit: '#f0b056' });
  tree(8.1, 10.6, 0.76, { fruit: '#e99a54' });
  tree(16.45, 1.82, 0.78, { tones: ['#598b58', '#78a763', '#96bd78', '#b9d28d'] });
  tree(16.46, 5.78, 0.7, { fruit: '#f0b956' });

  // Civic grove
  tree(1.38, 8.52, 0.78, { type: 'cypress' });
  tree(7.92, 8.62, 0.86, { fruit: '#f1a35d' });
  tree(8.1, 12.85, 0.68, { tones: ['#578758', '#7aa566', '#98bd7a', '#c4d997'] });

  // Watch House garden & strolling trees
  tree(18.26, 8.56, 0.72, { type: 'cypress' });
  tree(23.85, 8.42, 0.73, { fruit: '#f1b25e' });
  tree(18.24, 15.02, 0.7, { tones: ['#598b58', '#78a763', '#96bd78', '#b9d28d'] });
  tree(21.8, 14.82, 0.69, { type: 'cypress' });
  tree(21.78, 18.98, 0.66, { fruit: '#f0ae65' });
  tree(19.02, 19.25, 0.67);
  tree(24.12, 14.56, 0.66, { fruit: '#f2c267' });
  tree(19.0, 14.58, 0.72);

  // Street lamps — along the promenades
  [
    [11.18, 2.2], [11.18, 5.02], [11.18, 8.72], [11.18, 11.45], [11.18, 15.4], [11.18, 18.55],
    [16.27, 2.3], [16.27, 5.4], [16.27, 9.55], [16.27, 11.35], [16.27, 15.6], [16.27, 18.5],
    [18.55, 4.15], [18.55, 10.05], [18.55, 17.8], [24.95, 2.05], [24.95, 5.65], [24.35, 14.5],
    [24.35, 19.18], [20.0, 6.15], [22.7, 6.15],
  ].forEach(([x, y]) => lamp(x, y));

  // Solar flowers in plaza and park
  flower(16.0, 8.58);
  flower(11.25, 12.42);
  flower(15.28, 14.42);
  flower(11.3, 14.6);

  // Sunwell panel tables
  for (const y of [1.68, 3.14, 4.6]) {
    for (const x of [18.95, 20.1, 21.25, 22.4]) {
      add({ type: 'prop', kind: 'panel', x, y, w: 0.94, d: 0.68, seed: (x + y * 1.7) % 6.28, key: x + 0.47 + y + 0.34 + 0.1 });
    }
  }
  add({ type: 'prop', kind: 'turbine', x: 24.2, y: 5.15, height: 105, speed: 1.15, seed: 0.6, key: 24.2 + 5.15 + 0.4 });

  // Market stalls
  const stalls = [
    { x: 11.62, y: 9.22, theme: 'produce' },
    { x: 15.36, y: 9.22, theme: 'bakery' },
    { x: 15.36, y: 11.86, theme: 'tea' },
    { x: 11.62, y: 11.86, theme: 'flowers' },
  ];
  stalls.forEach(s => add({ type: 'prop', kind: 'stall', x: s.x, y: s.y, theme: s.theme, key: s.x + s.y + 0.52 }));

  // Fountain in Heart Plaza
  add({ type: 'prop', kind: 'fountain', x: 13.58, y: 10.45, key: 13.58 + 10.45 + 0.55 });

  // Benches under seated residents
  SPOT_LIST.filter(s => s.sit).forEach(s => add({ type: 'prop', kind: 'bench', x: s.x, y: s.y, key: s.x + s.y - 0.04 }));

  return props;
}

function rng(seed = 2027) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Painter's-order comparator. Large rectangular buildings cannot be sorted by a
// single corner depth, so compare them against point entities by footprint.
function buildingVsPoint(b, p) {
  const x = p.x ?? p.a?.x ?? 0;
  const y = p.y ?? p.a?.y ?? 0;
  const inFront = (x >= b.x0 && y >= b.y1) || (x >= b.x1 && y >= b.y0);
  if (inFront) return -1; // building first, point drawn over it
  const behind = (x <= b.x1 && y <= b.y0) || (x <= b.x0 && y <= b.y1);
  if (behind) return 1; // point first, building covers it
  const mid = (b.x0 + b.x1 + b.y0 + b.y1) / 2;
  return x + y < mid ? 1 : -1;
}

function compareDepth(a, b) {
  const aB = a.type === 'building';
  const bB = b.type === 'building';
  if (!aB && !bB) return a.key - b.key;
  if (aB && bB) return a.key - b.key;
  if (aB) return buildingVsPoint(a, b);
  return -buildingVsPoint(b, a);
}

// Place metadata for landmark cards when a building, stall or garden is tapped.
const PLACE_BUILDINGS = {
  workshop: { district: 'makers', label: 'Repair workshop', height: 50 },
  civic: { district: 'civic', label: 'Clinic & reading room', height: 52 },
  watch: { district: 'watch', label: 'Watch house', height: 68 },
  greenhouse: { district: 'seed', label: 'Glasshouse', height: 42 },
  homeA: { district: 'homes', label: 'Co-op apartment', height: 64 },
  homeB: { district: 'homes', label: 'Co-op apartment', height: 54 },
  battery: { district: 'sunwell', label: 'Storage cabinets', height: 28 },
};

const STALL_LABEL = { produce: 'Produce stall', bakery: 'Bakery stall', tea: 'Tea stall', flowers: 'Flower stall' };

function convexHull(points) {
  const pts = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length <= 3) return pts;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop(); upper.pop();
  return lower.concat(upper);
}

function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (((a.y > y) !== (b.y > y)) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function smooth(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function mixc(a, b, t) { return a + (b - a) * t; }
function rgb(a) { return `rgb(${Math.round(a[0])},${Math.round(a[1])},${Math.round(a[2])})`; }

const ROLE_SPEEDS = { farmer: 0.82, worker: 0.86, civilian: 0.76, cop: 0.8, medic: 0.82, engineer: 0.82, vendor: 0.68, kid: 1.24 };
const STROLL_CHANCE = { farmer: 0.05, worker: 0.14, civilian: 0.44, cop: 0.62, medic: 0.18, engineer: 0.24, vendor: 0, kid: 0.12 };

export class SolaraWorld {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.callbacks = callbacks;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.rand = rng(3417);
    this.size = { w: window.innerWidth, h: window.innerHeight, dpr: 1 };
    this.cam = { x: 0, y: 8, zoom: 0.8 };
    this.target = { x: 0, y: 8, zoom: 0.8 };
    this.baseZoom = 0.8;
    this.minZoom = 0.42;
    this.maxZoom = 2.5;

    this.simMinutes = 8 * 60 + 10;
    this.animTime = 0;
    this.wallTime = 0;
    this.paused = false;
    this.night = 0;
    this.golden = 0;
    this.selectedId = null;
    this.hoverId = null;
    this.filter = 'all';
    this.followingId = null;
    this.pointers = new Map();
    this.gestureMoved = false;
    this.pinch = null;
    this.lastUser = performance.now();
    this.ambientActive = !this.reducedMotion && window.innerWidth > 760;
    this.drift = { x: 0, y: 0, zoom: 0.8 };
    this.lights = [];
    this.lastFrame = performance.now();
    this.frameCounter = 0;
    this.ready = false;
    this.readyAnnounced = false;
    this.destroyed = false;
    this.lastPointer = { x: 0, y: 0 };
    this.glowCache = new Map();

    this.props = makeProps();
    this.statics = [...STATIC_BUILDINGS, ...this.props];
    this.ground = buildGround(window.innerWidth < 760 ? 1.25 : 1.5);
    this.occupant = new Map();
    this.residents = this.initResidents();
    this.selectedPlace = null;
    this.selectedPoly = null;
    this.landmarks = this.makeLandmarks();

    // ambient particles: pollen by day, fireflies at night
    this.motes = this.makeMotes();
    this.birds = [{ x: 0.12, y: 88, sp: 10, ph: 0 }, { x: 0.42, y: 132, sp: 6.5, ph: 1.6 }, { x: 0.72, y: 72, sp: 8, ph: 3.2 }, { x: 0.26, y: 164, sp: 4.8, ph: 4.7 }];
    this.drones = [{ x: 3.6, y: 4.1, ph: 0.3 }, { x: 14.6, y: 16.1, ph: 2.4 }, { x: 21.5, y: 4.2, ph: 4.8 }];

    this.resize = this.resize.bind(this);
    this.render = this.render.bind(this);
    this.resize();
    this.resetView(false);
    this.bindEvents();
    this.env = { t: 0, night: 0, filter: 'all', selected: null, hover: null, lights: [] };
    // Paint the first frame immediately so the scene is ready even before the
    // browser starts its animation loop; a microtask tells the UI it is ready
    // once `const world` has been assigned in main.js.
    this.render(performance.now());
    queueMicrotask(() => {
      if (this.destroyed) return;
      this.ready = true;
      this.readyAnnounced = true;
      this.canvas.classList.add('ready');
      this.callbacks.onReady && this.callbacks.onReady({
        residents: this.residents.length,
        districts: DISTRICTS.length,
        roles: ROLE_ORDER.length,
      });
    });
  }

  // ---------- Residents & routes ----------
  resize() {
    const prevCompact = this.size.w < 760;
    this.setSizeState();
    if ((this.size.w < 760) !== prevCompact) this.resetView(false);
  }

  makeLandmarks() {
    const list = [];
    const box = (opts) => {
      const pts = [];
      for (const x of [opts.x0, opts.x1]) for (const y of [opts.y0, opts.y1]) for (const z of [opts.z0, opts.z1]) pts.push(iso(x, y, z));
      list.push({ ...opts, poly: convexHull(pts), priority: opts.priority ?? 1 });
      return list[list.length - 1];
    };
    for (const b of STATIC_BUILDINGS) {
      const m = PLACE_BUILDINGS[b.kind];
      if (!m) continue;
      box({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, z0: 0, z1: m.height, district: m.district, label: m.label, priority: 1, key: b.key });
    }
    for (const p of this.props) {
      if (p.kind === 'fountain') box({ x0: p.x - 1.05, y0: p.y - 1.05, x1: p.x + 1.05, y1: p.y + 1.05, z0: 0, z1: 34, district: 'plaza', label: 'Mosaic fountain', key: p.key + 1, priority: 1 });
      else if (p.kind === 'stall') box({ x0: p.x - 1.0, y0: p.y - 0.82, x1: p.x + 1.0, y1: p.y + 0.78, z0: 0, z1: 48, district: 'plaza', label: STALL_LABEL[p.theme] || 'Market stall', key: p.key, priority: 1 });
      else if (p.kind === 'turbine') box({ x0: p.x - 0.22, y0: p.y - 0.22, x1: p.x + 0.22, y1: p.y + 0.22, z0: 0, z1: 112, district: 'sunwell', label: 'Wind turbine', key: p.key + 0.4, priority: 1 });
      else if (p.kind === 'tree' && p.willow) box({ x0: p.x - 0.75, y0: p.y - 0.75, x1: p.x + 0.75, y1: p.y + 0.75, z0: 14, z1: 88, district: 'park', label: 'The old willow', key: p.key + 0.5, priority: 1 });
    }
    // Ground-level regions are used only when no foreground object or resident was hit.
    box({ x0: 18.65, y0: 1.15, x1: 24.98, y1: 6.05, z0: 0, z1: 25, district: 'sunwell', label: 'Solar tables', key: 26, priority: 0 });
    box({ x0: 1.45, y0: 1.45, x1: 8.05, y1: 6.0, z0: 0, z1: 12, district: 'fields', label: 'Crop beds', key: 15, priority: 0 });
    box({ x0: 4.95, y0: 14.9, x1: 8.05, y1: 20.0, z0: 0, z1: 13, district: 'seed', label: 'Seed beds', key: 29, priority: 0 });
    box({ x0: 1.9, y0: 17.5, x1: 4.75, y1: 19.85, z0: 0, z1: 12, district: 'seed', label: 'Herb beds', key: 25, priority: 0 });
    box({ x0: 11.05, y0: 14.35, x1: 16.1, y1: 19.95, z0: 0, z1: 10, district: 'park', label: 'Pond & lawn', key: 36.2, priority: 0 });
    box({ x0: 11.0, y0: 8.2, x1: 16.15, y1: 12.8, z0: 0, z1: 18, district: 'plaza', label: 'Market square', key: 29, priority: 0 });
    return list;
  }

  landmarkInfo(lm) {
    const d = DISTRICT_MAP[lm.district];
    let count = 0;
    for (const a of this.residents) if (this.nearestDistrict(a.x, a.y).id === d.id) count++;
    return { id: d.id, name: d.name, short: lm.label, blurb: d.blurb, detail: d.detail, tone: d.tone, count };
  }

  pickLandmarkAt(sx, sy) {
    const wp = this.screenToWorld(sx, sy, this.cam);
    let best = null;
    for (const lm of this.landmarks) {
      if (!pointInPoly(wp.x, wp.y, lm.poly)) continue;
      if (!best || lm.priority > best.priority || (lm.priority === best.priority && lm.key > best.key)) best = lm;
    }
    return best ? { lm: best, info: this.landmarkInfo(best) } : null;
  }

  initResidents() {
    const rand = this.rand;
    const list = RESIDENTS.map(base => ({
      ...base,
      color: ROLES[base.role].color,
      x: 14, y: 11, facing: 1,
      state: 'act', phase: rand() * 6.28,
      path: [], pathIndex: 0, nodeKey: null,
      spotKey: null, targetSpot: null, targetActivity: '', targetDistrict: base.home,
      activity: '', district: base.home, timer: 2 + rand() * 4,
      sitting: false, speed: ROLE_SPEEDS[base.role] * (0.9 + rand() * 0.2),
    }));
    // Seed the first shift: some at work, some already walking.
    for (const agent of list) {
      const free = SPOT_LIST.filter(s => s.role === agent.role && !this.occupant.has(`${s.x}|${s.y}`));
      if (rand() < 0.5 && free.length) {
        const spot = free[Math.floor(rand() * free.length)];
        const key = `${spot.x}|${spot.y}`;
        this.occupant.set(key, agent.id);
        agent.x = spot.x; agent.y = spot.y;
        agent.spotKey = key;
        agent.nodeKey = `${spot.anchor[0]},${spot.anchor[1]}`;
        agent.targetSpot = spot;
        agent.state = 'act'; agent.sitting = !!spot.sit;
        agent.activity = spot.task; agent.district = spot.district;
        agent.timer = 3 + rand() * 8;
        agent.facing = rand() > 0.45 ? 1 : -1;
      } else {
        const nodes = [...GRAPH.values()];
        const n = nodes[Math.floor(rand() * nodes.length)];
        agent.x = n.x; agent.y = n.y; agent.nodeKey = n.key;
        agent.state = 'act'; // immediately replanned below
        agent.timer = 0.01;
        agent.activity = 'watching the morning';
      }
    }
    // Wait for occupancy registration in constructor before planning; return list.
    return list;
  }

  randomNode(excludeKey = null) {
    const nodes = [...GRAPH.values()];
    for (let tries = 0; tries < 6; tries++) {
      const n = nodes[Math.floor(this.rand() * nodes.length)];
      if (n.key !== excludeKey) return n;
    }
    return nodes[Math.floor(this.rand() * nodes.length)];
  }

  nearestDistrict(x, y) {
    let best = DISTRICTS[0], bestD = Infinity;
    for (const d of DISTRICTS) {
      const dx = d.focus[0] - x, dy = d.focus[1] - y;
      const dist = dx * dx + dy * dy;
      if (dist < bestD) { bestD = dist; best = d; }
    }
    return best;
  }

  pickTarget(agent) {
    const roleSpots = SPOT_LIST.filter(s => s.role === agent.role);
    const free = roleSpots.filter(s => {
      const key = `${s.x}|${s.y}`;
      return !this.occupant.has(key) || this.occupant.get(key) === agent.id;
    });
    const stroll = this.rand() < (STROLL_CHANCE[agent.role] ?? 0.15);
    if (stroll || free.length === 0) {
      const node = this.randomNode(agent.nodeKey);
      return { x: node.x, y: node.y, anchorKey: node.key, spot: null };
    }
    const spot = free[Math.floor(this.rand() * free.length)];
    return { x: spot.x, y: spot.y, anchorKey: `${spot.anchor[0]},${spot.anchor[1]}`, spot };
  }

  planNext(agent) {
    // release previous reserved spot
    if (agent.spotKey && this.occupant.get(agent.spotKey) === agent.id) this.occupant.delete(agent.spotKey);
    agent.spotKey = null; agent.sitting = false;
    if (agent.targetSpot) {
      const tkey = `${agent.targetSpot.x}|${agent.targetSpot.y}`;
      if (this.occupant.get(tkey) === agent.id && tkey !== agent.spotKey) this.occupant.delete(tkey);
    }
    const startKey = agent.nodeKey && GRAPH.has(agent.nodeKey)
      ? agent.nodeKey
      : nearestNode(agent.x, agent.y).key;
    const path = [];
    let last = { x: agent.x, y: agent.y };
    const append = (p) => {
      if (!p) return;
      if (Math.hypot(p.x - last.x, p.y - last.y) > 0.035) {
        path.push({ x: p.x, y: p.y });
        last = { x: p.x, y: p.y };
      }
    };
    const useTarget = (t) => {
      const nodes = pathBetween(startKey, t.anchorKey);
      nodes.forEach(n => append(n));
      append({ x: t.x, y: t.y });
      return t;
    };
    let target = useTarget(this.pickTarget(agent));
    if (!path.length) {
      const fallback = this.randomNode(startKey);
      target = useTarget({ x: fallback.x, y: fallback.y, anchorKey: fallback.key, spot: null });
      if (!path.length) append({ x: agent.x + 0.01, y: agent.y + 0.01 });
    }
    if (target.spot) {
      const key = `${target.spot.x}|${target.spot.y}`;
      this.occupant.set(key, agent.id);
      agent.spotKey = key;
    }
    agent.targetSpot = target.spot;
    agent.targetSitting = !!target.spot?.sit;
    agent.targetActivity = target.spot ? target.spot.task : this.strollLine(agent);
    agent.targetDistrict = target.spot ? target.spot.district : this.nearestDistrict(target.x, target.y).id;
    agent.anchorKey = target.anchorKey;
    agent.path = path;
    agent.pathIndex = 0;
    agent.state = 'walk';
    agent.facing = 1;
    agent.activity = target.spot
      ? `walking to ${DISTRICT_MAP[agent.targetDistrict].name}`
      : this.strollLine(agent);
    agent.district = this.nearestDistrict(agent.x, agent.y).id;
  }

  strollLine(agent) {
    const lines = {
      farmer: 'walking back from the fields',
      worker: 'heading to the next job',
      civilian: 'taking a slow turn around the commons',
      cop: 'walking the beat',
      medic: 'making house calls',
      engineer: 'checking a sensor reading',
      vendor: 'running an errand',
      kid: 'running ahead',
    };
    return lines[agent.role] || 'out for a wander';
  }

  arrive(agent) {
    agent.state = 'act';
    agent.sitting = !!agent.targetSitting;
    agent.activity = agent.targetActivity;
    agent.district = agent.targetDistrict;
    agent.nodeKey = agent.anchorKey || agent.nodeKey;
    if (agent.targetSpot) {
      const dx = (agent.targetSpot.x - (agent.targetSpot.anchor[0])) - (agent.targetSpot.y - agent.targetSpot.anchor[1]);
      if (Math.abs(dx) > 0.05) agent.facing = dx > 0 ? 1 : -1;
    }
    if (agent.sitting) agent.timer = 24 + this.rand() * 22;
    else if (agent.targetSpot) agent.timer = 7 + this.rand() * 10;
    else agent.timer = 2.4 + this.rand() * 4.4;
    agent.phase = 0;
  }

  updateResidents(dt) {
    if (dt <= 0) return;
    for (const a of this.residents) {
      if (a.state === 'walk') {
        let remaining = dt * a.speed;
        while (remaining > 0 && a.pathIndex < a.path.length) {
          const p = a.path[a.pathIndex];
          const dx = p.x - a.x, dy = p.y - a.y;
          const dist = Math.hypot(dx, dy);
          if (dist <= remaining + 1e-5) {
            const sdx = (p.x - p.y) - (a.x - a.y);
            if (Math.abs(sdx) > 0.012) a.facing = sdx > 0 ? 1 : -1;
            a.x = p.x; a.y = p.y;
            remaining -= dist;
            a.pathIndex++;
          } else {
            const ux = dx / dist, uy = dy / dist;
            a.x += ux * remaining;
            a.y += uy * remaining;
            const sdx = (dx - dy);
            if (Math.abs(sdx) > 0.012) a.facing = sdx > 0 ? 1 : -1;
            remaining = 0;
          }
          a.phase += dt * 8.2 * (a.role === 'kid' ? 1.18 : 1);
          if (a.pathIndex >= a.path.length) {
            this.arrive(a);
            break;
          }
        }
      } else {
        a.timer -= dt;
        if (a.timer <= 0) this.planNext(a);
      }
    }
  }

  // ---------- Time & light ----------
  updateTime(dt) {
    if (dt > 0) this.simMinutes = (this.simMinutes + dt * (DAY_MINUTES / DAY_SECONDS)) % DAY_MINUTES;
    const h = this.simMinutes / 60;
    const dawn = smooth(5.4, 7.3, h);
    const dusk = 1 - smooth(18.9, 20.9, h);
    // Handle wrapped hours (00:00-05:30 are night)
    let daylight;
    if (h >= 5.4 && h < 20.9) daylight = Math.min(dawn, dusk);
    else daylight = 0;
    this.night = 1 - daylight;
    const gd = Math.exp(-Math.pow((h - 6.55) / 1.0, 2));
    const ge = Math.exp(-Math.pow((h - 19.55) / 1.15, 2));
    this.golden = Math.min(1, Math.max(gd, ge) * 1.15);
  }

  getClock() {
    const total = Math.floor(this.simMinutes) % DAY_MINUTES;
    const pad = n => String(n).padStart(2, '0');
    const hour = Math.floor(total / 60), minute = total % 60;
    const h = total / 60;
    const phase = h < 5 ? 'NIGHT' : h < 7.5 ? 'DAWN' : h < 12 ? 'MORNING' : h < 17 ? 'AFTERNOON' : h < 20 ? 'GOLDEN HOUR' : h < 22 ? 'DUSK' : 'NIGHT';
    return {
      text: `${pad(hour)}:${pad(minute)}`,
      hour, minute, total, phase,
      progress: total / DAY_MINUTES,
    };
  }

  getHeadline() {
    if (this.night > 0.6) {
      const lines = [
        'The lamps are lit along the promenades. A quiet hum rises from the Sunwell Array.',
        'Evening settles over Canopy Park; the fountain keeps its soft, steady rhythm.',
        'Lantern windows glow across the co-op. The commons is still moving, slowly.',
        'A night breeze turns the little wind turbine above the solar garden.',
      ];
      if (Math.random() < 0.45) {
        const a = this.residents[Math.floor(Math.random() * this.residents.length)];
        return `${a.name} is still ${a.activity} in ${DISTRICT_MAP[this.nearestDistrict(a.x, a.y).id].name}.`;
      }
      return lines[Math.floor(Math.random() * lines.length)];
    }
    const a = this.residents[Math.floor(Math.random() * this.residents.length)];
    const d = DISTRICT_MAP[this.nearestDistrict(a.x, a.y).id].name;
    const hour = this.simMinutes / 60;
    if (Math.random() < 0.62) {
      return `${a.name} is ${a.activity} — ${d}.`;
    }
    const ambient = hour < 10
      ? [
        'Sunlight reaches the glasshouse first. Dew still clings to the wheat at Helios Fields.',
        'The market stalls are opening up in Heart Plaza. Someone is already pouring tea.',
        'A cart of seedlings rolls past Civic Hall, headed for the Seed Garden.',
      ]
      : hour < 17
        ? [
          'Solar panels tilt and shimmer at Sunwell while the Maker Row workshop hums.',
          'From the plaza fountain to the pond in Canopy Park, the commons is in full motion.',
          'Fresh produce makes its way from Helios Fields to the heart of the neighbourhood.',
        ]
        : [
          'The light turns amber over Lantern Homes. Awnings glow like paper lanterns.',
          'Engineers log the day’s solar yield as the workshop winds down.',
          'Kids linger by the fountain as the evening bell crosses the plaza.',
        ];
    return ambient[Math.floor(Math.random() * ambient.length)];
  }

  setTimeFraction(frac) {
    this.simMinutes = ((frac % 1) + 1) % 1 * DAY_MINUTES;
    this.updateTime(0);
    this.lastUser = performance.now();
  }

  // ---------- View / camera ----------
  setSizeState() {
    const w = Math.max(320, window.innerWidth);
    const h = Math.max(320, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.size = { w, h, dpr };
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    const compact = w < 760;
    const base = compact
      ? Math.max(0.54, Math.min(0.78, w / 690))
      : Math.max(0.64, Math.min(1.02, Math.min(w / 1600, h / 900)));
    this.baseZoom = base;
    this.minZoom = Math.max(0.34, base * 0.7);
    this.maxZoom = Math.max(2.1, base * 2.8);
    this.landingZoom = base;
    this.home = compact ? { x: 0, y: -4, zoom: base } : { x: 0, y: 14, zoom: base };
  }

  resetView(animate = true) {
    this.followingId = null;
    const h = this.home;
    if (!h) return;
    if (animate) {
      this.target.x = h.x; this.target.y = h.y; this.target.zoom = h.zoom;
    } else {
      this.cam.x = this.target.x = h.x;
      this.cam.y = this.target.y = h.y;
      this.cam.zoom = this.target.zoom = h.zoom;
    }
    this.drift = { x: h.x, y: h.y, zoom: h.zoom };
    this.ambientActive = !this.reducedMotion && window.innerWidth > 760;
    this.lastUser = performance.now();
  }

  focusDistrict(id, animate = true) {
    const d = DISTRICT_MAP[id];
    if (!d) return;
    this.stopFollowing(false);
    const p = iso(d.focus[0], d.focus[1], 0);
    const compact = this.size.w < 760;
    const zoom = compact ? Math.max(this.baseZoom * 1.18, 0.7) : Math.max(this.baseZoom * 1.22, 0.98);
    const tz = Math.min(this.maxZoom, zoom);
    this.target.x = p.x;
    this.target.y = p.y - (compact ? 18 : 12);
    this.target.zoom = tz;
    if (!animate) { this.cam.x = this.target.x; this.cam.y = this.target.y; this.cam.zoom = this.target.zoom; }
    this.ambientActive = false;
    this.lastUser = performance.now();
  }

  focusResident(id) {
    const a = this.residents.find(r => r.id === id);
    if (!a) return;
    this.followingId = id;
    this.ambientActive = false;
    this.lastUser = performance.now();
    const z = Math.min(this.maxZoom, Math.max(1.22, this.target.zoom < 1.0 ? 1.18 : this.target.zoom));
    this.target.zoom = z;
    this.centerOnResident(a, true);
  }

  centerOnResident(a, snapTarget = false) {
    const p = iso(a.x, a.y, a.sitting ? 7 : 0);
    this.target.x = p.x;
    this.target.y = p.y - 14;
    if (snapTarget) this.cam.x = this.cam.x; // keep smooth
  }

  stopFollowing(clear = true) {
    if (this.followingId != null) {
      this.followingId = null;
    }
    void clear;
  }

  screenToWorld(sx, sy, view = this.target) {
    return {
      x: view.x + (sx - this.size.w / 2) / view.zoom,
      y: view.y + (sy - this.size.h / 2) / view.zoom,
    };
  }

  worldToScreen(wx, wy, view = this.cam) {
    return {
      x: this.size.w / 2 + (wx - view.x) * view.zoom,
      y: this.size.h / 2 + (wy - view.y) * view.zoom,
    };
  }

  zoomAt(sx, sy, factor, view = this.target) {
    const before = this.screenToWorld(sx, sy, view);
    const nz = Math.max(this.minZoom, Math.min(this.maxZoom, view.zoom * factor));
    if (Math.abs(nz - view.zoom) < 1e-5) return;
    view.zoom = nz;
    view.x = before.x - (sx - this.size.w / 2) / nz;
    view.y = before.y - (sy - this.size.h / 2) / nz;
    this.clampTarget();
  }

  clampTarget() {
    const t = this.target;
    const lim = { x: 930, yMin: -560, yMax: 700 };
    t.x = Math.max(-lim.x, Math.min(lim.x, t.x));
    t.y = Math.max(lim.yMin, Math.min(lim.yMax, t.y));
  }

  clampCam() {
    const c = this.cam;
    c.x = Math.max(-930, Math.min(930, c.x));
    c.y = Math.max(-560, Math.min(700, c.y));
    c.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, c.zoom));
  }

  updateCamera(dt) {
    const wall = performance.now();
    if (this.followingId != null) {
      const a = this.residents.find(r => r.id === this.followingId);
      if (a) this.centerOnResident(a);
      else this.followingId = null;
    } else if (this.ambientActive && !this.pointers.size && this.selectedId == null && wall - this.lastUser > 2600) {
      const t = this.wallTime;
      const d = this.drift;
      this.target.x = d.x + Math.sin(t * 0.055) * (window.innerWidth < 760 ? 28 : 104);
      this.target.y = d.y + Math.sin(t * 0.043 + 0.6) * 54;
      this.target.zoom = d.zoom * (1.035 + 0.035 * Math.sin(t * 0.031 + 0.4));
      this.clampTarget();
    }
    const k = 1 - Math.exp(-dt * 7.8);
    this.cam.x += (this.target.x - this.cam.x) * k;
    this.cam.y += (this.target.y - this.cam.y) * k;
    this.cam.zoom += (this.target.zoom - this.cam.zoom) * k;
    this.clampCam();
  }

  // ---------- Picking / events ----------
  pickResidentAt(sx, sy) {
    const { w, h } = this.size;
    let best = null, bestD = Infinity;
    const threshold = Math.max(15, 20 * this.cam.zoom);
    for (const a of this.residents) {
      if (this.filter !== 'all' && a.role !== this.filter) continue;
      const p = iso(a.x, a.y, a.sitting ? 7 : 0);
      const px = w / 2 + (p.x - this.cam.x) * this.cam.zoom;
      const py = h / 2 + (p.y - 14 * (a.role === 'kid' ? 0.8 : 1) - this.cam.y) * this.cam.zoom;
      const d = Math.hypot(sx - px, sy - py);
      if (d < threshold && d < bestD) { bestD = d; best = a; }
    }
    return best;
  }

  select(agentOrId) {
    let a = null;
    if (agentOrId != null) {
      a = typeof agentOrId === 'object' ? agentOrId : this.residents.find(r => r.id === agentOrId) || null;
    }
    const hadPlace = this.selectedPlace != null;
    this.selectedPlace = null;
    this.selectedPoly = null;
    if (hadPlace && a) this.callbacks.onPlace && this.callbacks.onPlace(null);
    this.selectedId = a ? a.id : null;
    this.followingId = null;
    this.lastUser = performance.now();
    this.callbacks.onPick && this.callbacks.onPick(a);
    if (!a && hadPlace) this.callbacks.onPlace && this.callbacks.onPlace(null);
    return a;
  }

  selectPlace(entry) {
    this.selectedId = null;
    this.followingId = null;
    this.lastUser = performance.now();
    this.selectedPlace = entry ? entry.info : null;
    this.selectedPoly = entry ? entry.lm.poly : null;
    if (entry) {
      this.callbacks.onPick && this.callbacks.onPick(null);
      this.callbacks.onPlace && this.callbacks.onPlace(entry.info);
    } else {
      this.callbacks.onPlace && this.callbacks.onPlace(null);
    }
  }

  clearSelection() {
    this.selectedId = null;
    this.followingId = null;
    this.selectedPlace = null;
    this.selectedPoly = null;
    this.lastUser = performance.now();
    this.callbacks.onPick && this.callbacks.onPick(null);
    this.callbacks.onPlace && this.callbacks.onPlace(null);
  }

  setFilter(role) {
    this.filter = role || 'all';
    if (this.selectedId != null) {
      const a = this.residents.find(r => r.id === this.selectedId);
      if (!a || (this.filter !== 'all' && a.role !== this.filter)) this.select(null);
    }
  }

  setHover(a, x, y) {
    const nextId = a ? a.id : null;
    if (this.hoverId === nextId && !a) return;
    this.hoverId = nextId;
    this.canvas.classList.toggle('hovering', !!a);
    if (a) {
      const meta = ROLES[a.role];
      this.callbacks.onHover && this.callbacks.onHover({ name: a.name, role: meta.label, color: meta.color, activity: a.activity }, x, y);
    } else {
      this.callbacks.onHover && this.callbacks.onHover(null);
    }
  }

  bindEvents() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      if (e.button != null && e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      try { c.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, startX: e.clientX, startY: e.clientY, start: performance.now() });
      this.gestureMoved = false;
      this.stopFollowing(false);
      this.userInteract();
      if (this.pointers.size === 1) {
        this.pinch = null;
        this.setHover(null);
        this.hoverId = null;
        this.hoverPlace = null;
      }
      if (this.pointers.size === 2) {
        const pts = [...this.pointers.values()];
        this.pinch = { dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), midX: (pts[0].x + pts[1].x) / 2, midY: (pts[0].y + pts[1].y) / 2 };
      }
    });

    c.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) {
        // hover (mouse/pen only)
        if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
          this.userInteract(false);
          this.lastPointer.x = e.clientX; this.lastPointer.y = e.clientY;
          const hit = this.pickResidentAt(e.clientX, e.clientY);
          if (hit) {
            this.hoverPlace = null;
            this.setHover(hit, e.clientX, e.clientY);
          } else {
            this.setHover(null);
            const lm = this.pickLandmarkAt(e.clientX, e.clientY);
            this.hoverPlace = lm ? lm.info : null;
            this.canvas.classList.toggle('hovering', !!lm);
            this.callbacks.onHover && this.callbacks.onHover(
              lm ? { name: lm.info.name, role: lm.info.short, color: lm.info.tone } : null,
              e.clientX, e.clientY
            );
          }
        }
        return;
      }
      const prevX = p.lastX, prevY = p.lastY;
      p.x = e.clientX; p.y = e.clientY;
      if (this.pointers.size === 1) {
        const totalDx = e.clientX - p.startX, totalDy = e.clientY - p.startY;
        if (Math.hypot(totalDx, totalDy) > 5) this.gestureMoved = true;
        if (this.gestureMoved) {
          this.target.x -= (e.clientX - prevX) / this.target.zoom;
          this.target.y -= (e.clientY - prevY) / this.target.zoom;
          this.clampTarget();
        }
      } else if (this.pointers.size === 2) {
        this.gestureMoved = true;
        const pts = [...this.pointers.values()];
        const a = pts[0], b = pts[1];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const midX = (a.x + b.x) / 2, midY = (a.y + b.y) / 2;
        if (this.pinch && this.pinch.dist > 1) {
          // pan by midpoint shift, then zoom around midpoint
          this.target.x -= (midX - this.pinch.midX) / this.target.zoom;
          this.target.y -= (midY - this.pinch.midY) / this.target.zoom;
          this.zoomAt(midX, midY, dist / this.pinch.dist);
        }
        this.pinch = { dist, midX, midY };
      }
      p.lastX = e.clientX; p.lastY = e.clientY;
    });

    const finish = (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const wasSingle = this.pointers.size === 1;
      const moved = this.gestureMoved;
      const dt = performance.now() - p.start;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (this.pointers.size === 1) this.gestureMoved = true;
      if (wasSingle && e.type === 'pointerup' && !moved && dt < 700) {
        const hit = this.pickResidentAt(e.clientX, e.clientY);
        if (hit) {
          this.select(hit);
        } else {
          const lm = this.pickLandmarkAt(e.clientX, e.clientY);
          if (lm) this.selectPlace(lm);
          else if (this.selectedId != null || this.selectedPlace != null) this.clearSelection();
        }
      }
      this.userInteract(false);
    };
    c.addEventListener('pointerup', finish);
    c.addEventListener('pointercancel', finish);
    c.addEventListener('pointerleave', () => {
      if (!this.pointers.size) {
        this.setHover(null);
        this.hoverPlace = null;
        this.callbacks.onHover && this.callbacks.onHover(null);
      }
    });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.userInteract();
      this.stopFollowing(false);
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.045 : 0.00135));
      this.zoomAt(e.clientX, e.clientY, factor);
    }, { passive: false });
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('dblclick', (e) => {
      const hit = this.pickResidentAt(e.clientX, e.clientY);
      if (hit) {
        this.select(hit);
        this.focusResident(hit.id);
      } else {
        const lm = this.pickLandmarkAt(e.clientX, e.clientY);
        if (lm) {
          this.selectPlace(lm);
          this.focusDistrict(lm.info.id, true);
        } else {
          this.zoomAt(e.clientX, e.clientY, 1.35);
          this.userInteract();
        }
      }
    });

    window.addEventListener('resize', this.resize);

    this.onKey = (e) => {
      if (e.key === 'Escape') {
        if (this.selectedId != null || this.selectedPlace != null) this.clearSelection();
        this.stopFollowing(true);
      } else if (e.key === '+' || e.key === '=') {
        this.zoomAt(this.size.w / 2, this.size.h / 2, 1.2);
        this.userInteract();
      } else if (e.key === '-' || e.key === '_') {
        this.zoomAt(this.size.w / 2, this.size.h / 2, 0.82);
        this.userInteract();
      }
    };
    window.addEventListener('keydown', this.onKey);
  }

  userInteract() {
    this.ambientActive = false;
    this.lastUser = performance.now();
  }

  setPaused(value) {
    this.paused = !!value;
  }

  // ---------- Rendering ----------
  makeMotes() {
    const rand = rng(771);
    const list = [];
    for (let i = 0; i < 30; i++) {
      const x = 1.4 + rand() * 25.8;
      const y = 1.4 + rand() * 19.4;
      const p = iso(x, y, 0);
      list.push({ x: p.x, y: p.y, h: 10 + rand() * 42, ph: rand() * 6.28, sp: 0.25 + rand() * 0.55, size: 1 + rand() * 1.5, leaf: rand() > 0.62 });
    }
    return list;
  }

  getGlow(color) {
    let c = this.glowCache.get(color);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const n = parseInt(color.slice(1), 16);
    const r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255;
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, `rgba(${r},${gg},${b},0.92)`);
    gr.addColorStop(0.22, `rgba(${r},${gg},${b},0.56)`);
    gr.addColorStop(0.55, `rgba(${r},${gg},${b},0.18)`);
    gr.addColorStop(1, `rgba(${r},${gg},${b},0)`);
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    this.glowCache.set(color, c);
    return c;
  }

  drawBackdrop(ctx) {
    const { w, h } = this.size;
    const dayTop = [164, 207, 203], dayBot = [243, 231, 202];
    const duskTop = [221, 178, 154], duskBot = [244, 198, 146];
    const nightTop = [15, 29, 56], nightBot = [48, 70, 99];
    const day = 1 - this.night;
    const dTop = [mixc(nightTop[0], dayTop[0], day), mixc(nightTop[1], dayTop[1], day), mixc(nightTop[2], dayTop[2], day)];
    const dBot = [mixc(nightBot[0], dayBot[0], day), mixc(nightBot[1], dayBot[1], day), mixc(nightBot[2], dayBot[2], day)];
    const warm = this.golden * 0.58;
    const top = [mixc(dTop[0], duskTop[0], warm), mixc(dTop[1], duskTop[1], warm), mixc(dTop[2], duskTop[2], warm)];
    const bot = [mixc(dBot[0], duskBot[0], warm * 0.88), mixc(dBot[1], duskBot[1], warm * 0.88), mixc(dBot[2], duskBot[2], warm * 0.88)];
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, rgb(top));
    g.addColorStop(0.55, rgb([mixc(top[0], bot[0], 0.65), mixc(top[1], bot[1], 0.65), mixc(top[2], bot[2], 0.65)]));
    g.addColorStop(1, rgb(bot));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // soft sun/moon glow high in the sky
    const cx = w * 0.22, cy = h * 0.12;
    const rad = Math.max(w, h) * 0.55;
    const halo = ctx.createRadialGradient(cx, cy, 10, cx, cy, rad);
    const warmAlpha = 0.2 + this.golden * 0.2;
    halo.addColorStop(0, this.night > 0.6 ? 'rgba(207,224,255,0.22)' : `rgba(255,244,205,${warmAlpha})`);
    halo.addColorStop(0.45, this.night > 0.6 ? 'rgba(132,160,210,0.08)' : 'rgba(255,238,190,0.06)');
    halo.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);

    // tiny cinematic dust high in the sky
    const t = this.wallTime;
    ctx.fillStyle = this.night > 0.6 ? 'rgba(220,232,255,0.35)' : 'rgba(255,250,232,0.35)';
    for (let i = 0; i < 14; i++) {
      const x = ((i * 97.3 + w * 0.13) % w) + Math.sin(t * 0.1 + i) * 18;
      const y = (i * 53.7 + 40) % (h * 0.55);
      ctx.beginPath(); ctx.arc(x, y, 0.8 + (i % 3) * 0.4, 0, 6.3); ctx.fill();
    }
  }

  drawBirds(ctx) {
    if (this.night > 0.55) return;
    const { w } = this.size;
    const t = this.animTime;
    ctx.save();
    ctx.strokeStyle = 'rgba(52,76,76,0.34)';
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    this.birds.forEach((b, i) => {
      const bx = ((b.x * w + t * b.sp + w * 0.3) % (w + 120)) - 60;
      const by = b.y + Math.sin(t * 0.35 + b.ph) * 9 + (this.size.h * 0.06);
      const flap = Math.sin(t * 2.2 + b.ph) * 4.2;
      const s = i === 1 ? 0.78 : 1;
      ctx.beginPath();
      ctx.moveTo(bx - 8 * s, by + 1);
      ctx.quadraticCurveTo(bx - 3 * s, by - 4 * s - flap, bx, by);
      ctx.quadraticCurveTo(bx + 3 * s, by - 4 * s - flap, bx + 8 * s, by + 1);
      ctx.stroke();
    });
    ctx.restore();
  }

  drawWaterfall(ctx) {
    const p = iso(8.62, 22.03, 0);
    const fallH = 82;
    const g = ctx.createLinearGradient(0, p.y - 2, 0, p.y + fallH);
    g.addColorStop(0, 'rgba(188,242,236,0.86)');
    g.addColorStop(0.5, 'rgba(116,196,210,0.66)');
    g.addColorStop(1, 'rgba(90,166,196,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(p.x - 6, p.y - 1);
    ctx.lineTo(p.x + 6, p.y - 1);
    ctx.quadraticCurveTo(p.x + 4.4, p.y + 34, p.x + 2.4, p.y + fallH);
    ctx.lineTo(p.x - 3.2, p.y + fallH);
    ctx.quadraticCurveTo(p.x - 4.2, p.y + 32, p.x - 6, p.y - 1);
    ctx.closePath();
    ctx.fill();
    // moving ribbons
    ctx.lineCap = 'round';
    for (let k = 0; k < 5; k++) {
      const off = (this.animTime * 38 + k * 19) % fallH;
      const y0 = p.y + off;
      const x = p.x + (k - 2) * 1.9 + Math.sin(this.animTime * 2.2 + k) * 0.8;
      ctx.strokeStyle = `rgba(235,252,249,${0.4 * (1 - off / fallH) + 0.14})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x - 0.8, Math.min(p.y + fallH, y0 + 12)); ctx.stroke();
    }
    // mist at foot
    for (let k = 0; k < 4; k++) {
      const ph = ((this.animTime * 0.45 + k * 0.27) % 1);
      ctx.fillStyle = `rgba(214,246,244,${0.22 * (1 - ph)})`;
      ctx.beginPath(); ctx.ellipse(p.x - 3 + ph * 9 * (k % 2 ? -1 : 1), p.y + fallH + ph * 20, 6 + ph * 10, 3 + ph * 4, 0, 0, 6.3); ctx.fill();
    }
  }

  drawMotes(ctx) {
    const t = this.animTime;
    const night = this.night > 0.6;
    for (const m of this.motes) {
      const x = m.x + Math.sin(t * m.sp * 0.45 + m.ph) * 20;
      const y = m.y - m.h + Math.cos(t * m.sp * 0.32 + m.ph * 1.3) * 9;
      const a = 0.28 + 0.3 * (0.5 + 0.5 * Math.sin(t * m.sp * 1.9 + m.ph * 2.2));
      if (night) {
        ctx.fillStyle = `rgba(244,247,155,${a * 1.25})`;
        ctx.beginPath(); ctx.arc(x, y, m.size * 1.15, 0, 6.3); ctx.fill();
        ctx.fillStyle = `rgba(244,247,155,${a * 0.26})`;
        ctx.beginPath(); ctx.arc(x, y, m.size * 3.2, 0, 6.3); ctx.fill();
      } else if (m.leaf) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(t * 0.9 * m.sp + m.ph);
        ctx.fillStyle = `rgba(124,163,88,${a * 0.72})`;
        ctx.beginPath(); ctx.ellipse(0, 0, m.size * 2.2, m.size * 0.95, 0, 0, 6.3); ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = `rgba(255,250,224,${a * 0.82})`;
        ctx.beginPath(); ctx.arc(x, y, m.size, 0, 6.3); ctx.fill();
      }
    }
  }

  drawDrones(ctx) {
    const t = this.animTime;
    for (const d of this.drones) {
      const tx = d.x + Math.sin(t * 0.23 + d.ph) * 0.95;
      const ty = d.y + Math.cos(t * 0.19 + d.ph) * 0.8;
      const z = 34 + Math.sin(t * 0.6 + d.ph) * 3.5;
      const p = iso(tx, ty, z);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.fillStyle = 'rgba(255,251,238,0.88)';
      rrSmall(ctx, -5.2, -2.2, 10.4, 4.3, 2.2); ctx.fill();
      ctx.strokeStyle = 'rgba(105,121,110,0.75)'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(-5.4, -1.4); ctx.lineTo(-9, -3); ctx.moveTo(5.4, -1.4); ctx.lineTo(9, -3); ctx.stroke();
      // rotor blur
      const spin = 0.45 + 0.55 * Math.abs(Math.sin(t * 28 + d.ph));
      ctx.strokeStyle = 'rgba(223,232,220,0.62)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(-9, -3.4, 3.8, 0.9 * spin + 0.25, -0.1, 0, 6.3); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(9, -3.4, 3.8, 0.9 * spin + 0.25, -0.1, 0, 6.3); ctx.stroke();
      ctx.fillStyle = '#e7b951';
      ctx.beginPath(); ctx.arc(0, -2.4, 1.5, 0, 6.3); ctx.fill();
      ctx.fillStyle = Math.sin(t * 4 + d.ph) > 0 ? '#68e6ae' : '#2f7f5e';
      ctx.beginPath(); ctx.arc(3.2, 0.1, 0.9, 0, 6.3); ctx.fill();
      // little cargo basket
      ctx.fillStyle = '#b78555'; rrSmall(ctx, -2.1, 1.9, 4.1, 2.2, 0.7); ctx.fill();
      ctx.restore();
    }
  }

  render(ts) {
    if (this.destroyed) return;
    const dtRaw = Math.min(0.05, Math.max(0, (ts - this.lastFrame) / 1000));
    this.lastFrame = ts;
    this.wallTime += dtRaw;
    const dt = this.paused ? 0 : dtRaw;
    this.animTime += dt;
    this.updateTime(dt);
    this.updateResidents(dt);
    this.updateCamera(dtRaw);
    const { w, h, dpr } = this.size;
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    this.drawBackdrop(ctx);
    this.drawBirds(ctx);

    // world transform
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(this.cam.zoom, this.cam.zoom);
    ctx.translate(-this.cam.x, -this.cam.y);

    // ground cache
    ctx.drawImage(this.ground.canvas, this.ground.x, this.ground.y, this.ground.w, this.ground.h);
    this.drawWaterfall(ctx);

    // collect lights during draw
    this.lights.length = 0;
    this.env.t = this.animTime;
    this.env.night = this.night;
    this.env.golden = this.golden;
    this.env.filter = this.filter;
    this.env.selected = this.selectedId;
    this.env.hover = this.hoverId;
    this.env.lights = this.lights;

    // cull roughly by world view rect
    const halfW = (w / 2) / this.cam.zoom + 80;
    const halfH = (h / 2) / this.cam.zoom + 120;
    const inView = (x, y) => Math.abs(x - this.cam.x) < halfW && y > this.cam.y - halfH && y < this.cam.y + halfH;

    const drawList = [];
    for (const s of this.statics) {
      // approximate screen center for culling
      if (s.type === 'building') {
        const p = iso((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, 24);
        if (!inView(p.x, p.y + 40)) continue;
      } else if (s.kind) {
        const p = iso(s.x, s.y, 0);
        if (!inView(p.x, p.y - 30)) continue;
      }
      drawList.push(s);
    }
    for (const a of this.residents) {
      const p = iso(a.x, a.y, 0);
      if (!inView(p.x, p.y - 20)) continue;
      drawList.push({ type: 'resident', a, key: a.x + a.y + (a.sitting ? 0.02 : 0) });
    }
    drawList.sort(compareDepth);
    for (const item of drawList) {
      if (item.type === 'building') drawBuilding(ctx, item, this.animTime, this.env);
      else if (item.kind) drawProp(ctx, item, this.animTime, this.env);
      else drawResident(ctx, item.a, this.animTime, this.env);
    }

    this.drawDrones(ctx);
    this.drawMotes(ctx);
    ctx.restore();

    // atmosphere pass over world
    if (this.night > 0.02) {
      ctx.fillStyle = `rgba(9, 19, 44, ${this.night * 0.38})`;
      ctx.fillRect(0, 0, w, h);
    }
    if (this.golden > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = `rgba(255, 178, 102, ${this.golden * 0.075})`;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    // midnight blue wash at the top for depth
    const topTint = ctx.createLinearGradient(0, 0, 0, h * 0.38);
    topTint.addColorStop(0, this.night > 0.4 ? `rgba(8,18,42,${0.38 + this.night * 0.2})` : 'rgba(255,250,236,0.12)');
    topTint.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = topTint;
    ctx.fillRect(0, 0, w, Math.ceil(h * 0.4));

    // additive warm lights gathered while drawing the world
    if (this.lights.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const l of this.lights) {
        const sx = w / 2 + (l.x - this.cam.x) * this.cam.zoom;
        const sy = h / 2 + (l.y - this.cam.y) * this.cam.zoom;
        const rad = Math.min(240, Math.max(8, l.r * this.cam.zoom * (l.beacon ? 1.25 : 1)));
        if (sx + rad < 0 || sx - rad > w || sy + rad < 0 || sy - rad > h) continue;
        const alpha = Math.max(0, Math.min(1, l.strength * (0.075 + this.night * 1.08)));
        if (alpha < 0.015) continue;
        ctx.globalAlpha = alpha;
        ctx.drawImage(this.getGlow(l.color), sx - rad, sy - rad, rad * 2, rad * 2);
      }
      ctx.restore();
    }

    if (this.frameCounter++ % 3 === 0) {
      this.callbacks.onFrame && this.callbacks.onFrame(dtRaw);
    }

    this.raf = requestAnimationFrame(this.render);
  }

  getStats() {
    return { residents: this.residents.length, districts: DISTRICTS.length, roles: ROLE_ORDER.length };
  }

  getSelected() {
    return this.residents.find(r => r.id === this.selectedId) || null;
  }

  getRoleCounts() {
    const counts = Object.fromEntries(ROLE_ORDER.map(r => [r, 0]));
    this.residents.forEach(a => { counts[a.role]++; });
    return counts;
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('keydown', this.onKey);
  }
}

function rrSmall(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
