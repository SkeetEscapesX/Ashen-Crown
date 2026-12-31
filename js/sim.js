// ASHEN CROWN — an autonomous medieval artificial-life simulation.
// Everything in this file is simulation logic; rendering lives in render.js.

export const WATER_Y = 0.22;
export const WORLD_SCALE = 2.5;
export const WORLD_RADIUS = 45 * WORLD_SCALE;
export const WORLD_LIMIT = 104;
export const MAX_POP = 96;
export const START_POP_PER_CLAN = 12;
export const SPATIAL_CELL_SIZE = 16;
export const NEUTRAL_CENTER = { x: 0, z: 0 };
export const NEUTRAL_BUFFER_RADIUS = 34;
export const RIVER_CROSSING = { x: -6, z: 0 };
export const FRONTIER_MARKET_POS = { x: 7, z: 3 };
export const NEUTRAL_STONE_CIRCLE_POS = { x: -26, z: 7 };
export const NORTHERN_CRAGS = { x: 6, z: -64 };
export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
export const DAY_LENGTH = 150;
export const SEASON_LENGTH = 120;
export const ERA_NAMES = ['Bare Hands', 'First Sparks', 'Flint & Timber', 'Hearths & Furrows', 'Iron & Ash', 'Stone & Crown'];
export const TRUCE_DAYS = 30;

export function riverX(z) {
  return -6 + Math.sin(z * 0.03) * 6.5 + Math.sin(z * 0.085) * 2.2;
}

export function heightAt(x, z) {
  const base = 1.15 + Math.sin(x * 0.032) * 0.42 + Math.cos(z * 0.028) * 0.38 + Math.sin((x + z) * 0.02) * 0.3;
  const crags = 3.15 * Math.exp(-(((x - NORTHERN_CRAGS.x) ** 2 + (z - NORTHERN_CRAGS.z) ** 2) / 980));
  const eastRidge = 0.82 * Math.exp(-(((x - 68) ** 2 + (z - 8) ** 2) / 700));
  const basin = -0.48 * Math.exp(-((x * x + z * z) / 1600));
  const d = Math.abs(x - riverX(z));
  const river = 2.05 * Math.exp(-(d * d) / 24);
  const edge = Math.max(0, Math.hypot(x, z) - (WORLD_LIMIT - 16)) * 0.12;
  return Math.max(-1.8, Math.min(7.4, base + crags + eastRidge + basin - river - edge));
}

export function groundHeight(x, z) {
  return Math.max(heightAt(x, z), WATER_Y);
}

export function isWater(x, z) {
  return heightAt(x, z) < WATER_Y - 0.04;
}

export function isInNeutralBuffer(x, z, pad = 0) {
  return Math.hypot(x - NEUTRAL_CENTER.x, z - NEUTRAL_CENTER.z) <= NEUTRAL_BUFFER_RADIUS + pad;
}

export class SpatialGrid {
  constructor(cellSize = SPATIAL_CELL_SIZE) {
    this.cellSize = Math.max(4, cellSize);
    this.cells = new Map();
  }
  clear() { this.cells.clear(); }
  _key(cx, cz) { return `${cx},${cz}`; }
  insert(item, x = item.x, z = item.z) {
    const cx = Math.floor(x / this.cellSize), cz = Math.floor(z / this.cellSize);
    const key = this._key(cx, cz);
    let cell = this.cells.get(key);
    if (!cell) { cell = []; this.cells.set(key, cell); }
    cell.push(item);
  }
  forEachNear(x, z, radius, fn) {
    const cs = this.cellSize;
    const x0 = Math.floor((x - radius) / cs), x1 = Math.floor((x + radius) / cs);
    const z0 = Math.floor((z - radius) / cs), z1 = Math.floor((z + radius) / cs);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const cell = this.cells.get(this._key(cx, cz));
      if (!cell) continue;
      for (let i = 0; i < cell.length; i++) fn(cell[i]);
    }
  }
  nearest(x, z, maxDist, filter = null) {
    let best = null, bestD = maxDist * maxDist;
    this.forEachNear(x, z, maxDist, (item) => {
      if (filter && !filter(item)) return;
      const d = (item.x - x) ** 2 + (item.z - z) ** 2;
      if (d < bestD) { bestD = d; best = item; }
    });
    return best;
  }
  countNear(x, z, radius, filter = null) {
    let n = 0;
    this.forEachNear(x, z, radius, (item) => { if (!filter || filter(item)) n++; });
    return n;
  }
}

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clamp01 = v => clamp(v, 0, 1);
const lerp = (a, b, t) => a + (b - a) * t;
function smooth(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
const dist2 = (a, b) => { const dx = a.x - b.x, dz = a.z - b.z; return dx * dx + dz * dz; };

// ---------------------------------------------------------------------------
// Neural architecture: sparse recurrent network with reward-modulated Hebbian
// traces, heritable topology and weight mutation.
// ---------------------------------------------------------------------------

export const BRAIN_IN = 18;
export const BRAIN_HID = 10;
export const BRAIN_OUT = 8;
export const BRAIN_INPUTS = ['Hunger', 'Cold', 'Weariness', 'Fear', 'Pain', 'Dominance', 'Greed', 'Loyalty', 'Food', 'Wood', 'Stone', 'Ore', 'Threat', 'Water', 'Home', 'Dark', 'Crowd', 'Curiosity'];
export const BRAIN_OUTPUTS = ['Forage', 'Gather', 'Rest', 'Socialize', 'Build', 'Craft', 'Attack', 'Flee'];
export const BRAIN_ACTIONS = ['forage', 'gather', 'rest', 'socialize', 'build', 'craft', 'attack', 'flee'];

class Brain {
  constructor(blank = false) {
    this.w1 = new Float32Array(BRAIN_HID * BRAIN_IN);
    this.w2 = new Float32Array(BRAIN_HID * BRAIN_HID);
    this.w3 = new Float32Array(BRAIN_OUT * BRAIN_HID);
    this.b1 = new Float32Array(BRAIN_HID);
    this.b3 = new Float32Array(BRAIN_OUT);
    this.m1 = new Uint8Array(BRAIN_HID * BRAIN_IN);
    this.m2 = new Uint8Array(BRAIN_HID * BRAIN_HID);
    this.m3 = new Uint8Array(BRAIN_OUT * BRAIN_HID);
    this.hidden = new Float32Array(BRAIN_HID);
    this.prevHidden = new Float32Array(BRAIN_HID);
    this.inputs = new Float32Array(BRAIN_IN);
    this.outputs = new Float32Array(BRAIN_OUT);
    this.scores = new Float32Array(BRAIN_OUT);
    this.trace1 = new Float32Array(BRAIN_HID * BRAIN_IN);
    this.trace3 = new Float32Array(BRAIN_OUT * BRAIN_HID);
    this.rewardHistory = [];
    this.age = 0;
    if (!blank) this.randomize();
  }

  randomize() {
    const g = gaussGen(this);
    for (let i = 0; i < this.m1.length; i++) { this.m1[i] = Math.random() < 0.5 ? 1 : 0; this.w1[i] = this.m1[i] ? g() * 0.85 : 0; }
    for (let i = 0; i < this.m2.length; i++) { this.m2[i] = Math.random() < 0.35 ? 1 : 0; this.w2[i] = this.m2[i] ? g() * 0.55 : 0; }
    for (let i = 0; i < this.m3.length; i++) { this.m3[i] = Math.random() < 0.55 ? 1 : 0; this.w3[i] = this.m3[i] ? g() * 0.7 : 0; }
    for (let i = 0; i < this.b1.length; i++) this.b1[i] = g() * 0.12;
    for (let i = 0; i < this.b3.length; i++) this.b3[i] = g() * 0.16;
  }

  static childFrom(ma, mb, r) {
    const b = new Brain(true);
    // topology crossover + drift
    for (let i = 0; i < b.m1.length; i++) {
      const pick = r() < 0.5 ? ma.m1[i] : mb.m1[i];
      b.m1[i] = r() < 0.035 ? 1 - pick : pick;
      b.w1[i] = (pick ? (ma.w1[i] + mb.w1[i]) * 0.5 : 0) + (r() - 0.5) * 0.55 + gauss(r) * 0.16;
      if (!b.m1[i]) b.w1[i] = 0;
      b.w1[i] = clamp(b.w1[i], -3.2, 3.2);
    }
    for (let i = 0; i < b.m2.length; i++) {
      const pick = r() < 0.5 ? ma.m2[i] : mb.m2[i];
      b.m2[i] = r() < 0.045 ? 1 - pick : pick;
      b.w2[i] = (pick ? (ma.w2[i] + mb.w2[i]) * 0.5 : 0) + (r() - 0.5) * 0.45 + gauss(r) * 0.12;
      if (!b.m2[i]) b.w2[i] = 0;
      b.w2[i] = clamp(b.w2[i], -3, 3);
    }
    for (let i = 0; i < b.m3.length; i++) {
      const pick = r() < 0.5 ? ma.m3[i] : mb.m3[i];
      b.m3[i] = r() < 0.035 ? 1 - pick : pick;
      b.w3[i] = (pick ? (ma.w3[i] + mb.w3[i]) * 0.5 : 0) + (r() - 0.5) * 0.5 + gauss(r) * 0.14;
      if (!b.m3[i]) b.w3[i] = 0;
      b.w3[i] = clamp(b.w3[i], -3.2, 3.2);
    }
    for (let i = 0; i < b.b1.length; i++) b.b1[i] = ((r() < 0.5 ? ma.b1[i] : mb.b1[i]) + gauss(r) * 0.06);
    for (let i = 0; i < b.b3.length; i++) b.b3[i] = ((r() < 0.5 ? ma.b3[i] : mb.b3[i]) + gauss(r) * 0.07);
    b.age = Math.max(ma.age, mb.age) + 1;
    return b;
  }

  forward(inputs) {
    this.inputs.set(inputs);
    const nextHidden = this.prevHidden || this.hidden;
    for (let h = 0; h < BRAIN_HID; h++) {
      let sum = this.b1[h] + this.w2.subarray(h * BRAIN_HID, h * BRAIN_HID + BRAIN_HID).reduce((s, w, j) => s + w * nextHidden[j], 0);
      const off = h * BRAIN_IN;
      for (let i = 0; i < BRAIN_IN; i++) sum += this.w1[off + i] * inputs[i];
      this.hidden[h] = Math.tanh(sum * 0.9 + 0.08 * Math.sin(this.age + h));
    }
    for (let o = 0; o < BRAIN_OUT; o++) {
      let sum = this.b3[o];
      const off = o * BRAIN_HID;
      for (let h = 0; h < BRAIN_HID; h++) sum += this.w3[off + h] * this.hidden[h];
      this.outputs[o] = Math.tanh(sum);
    }
    // eligibility traces for one-step reward-modulated Hebbian update
    for (let h = 0; h < BRAIN_HID; h++) {
      for (let i = 0; i < BRAIN_IN; i++) {
        const idx = h * BRAIN_IN + i;
        this.trace1[idx] = this.trace1[idx] * 0.86 + this.hidden[h] * inputs[i] * 0.3;
      }
    }
    for (let o = 0; o < BRAIN_OUT; o++) {
      for (let h = 0; h < BRAIN_HID; h++) {
        const idx = o * BRAIN_HID + h;
        this.trace3[idx] = this.trace3[idx] * 0.86 + this.outputs[o] * this.hidden[h] * 0.3;
      }
    }
    this.prevHidden.set(this.hidden);
    this.age++;
    return this.outputs;
  }

  reinforce(reward) {
    if (!Number.isFinite(reward) || Math.abs(reward) < 0.001) return;
    const r = clamp(reward, -8, 14);
    const lr = 0.012;
    for (let i = 0; i < this.w1.length; i++) {
      if (!this.m1[i]) continue;
      this.w1[i] = clamp(this.w1[i] + lr * r * this.trace1[i] * 6, -3.2, 3.2);
    }
    for (let i = 0; i < this.w3.length; i++) {
      if (!this.m3[i]) continue;
      this.w3[i] = clamp(this.w3[i] + lr * r * this.trace3[i] * 6, -3.2, 3.2);
    }
    this.rewardHistory.push({ r: +r.toFixed(2), age: this.age });
    if (this.rewardHistory.length > 24) this.rewardHistory.shift();
  }
}

function gauss(rnd) {
  // Box–Muller using the supplied rng function
  const u = Math.max(1e-7, rnd()), v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function gaussGen(obj) {
  const r = () => Math.random();
  return () => gauss(r);
}

// ---------------------------------------------------------------------------
// Knowledge, recipes and structures
// ---------------------------------------------------------------------------

export const TECHS = {
  fire: {
    name: 'First Flame', era: 1, reward: 58,
    needs: { wood: 2, stone: 2 }, requires: [], context: 'any',
    title: 'The First Flame',
    text: 'Sparks leapt between struck stones and caught a nest of dry grass. For the first time the dark has an answer.',
  },
  tools: {
    name: 'Flint & Timber', era: 2, reward: 44,
    needs: { wood: 2, stone: 2 }, requires: ['fire'], context: 'any',
    title: 'Flint & Timber',
    text: 'A sharpened edge bound to a shaft. Hands become longer, and the forest begins to feed the hands that shape it.',
  },
  masonry: {
    name: 'Dry-stone Building', era: 2, reward: 50,
    needs: { stone: 3 }, requires: ['tools'], context: 'any',
    title: 'The Dry-stone Wall',
    text: 'Stones lock together without mortar, and a wall rises where the wind used to pass.',
  },
  pottery: {
    name: 'Fired Clay', era: 3, reward: 52,
    needs: { clay: 2, wood: 1 }, requires: ['fire'], context: 'fire',
    title: 'Smoke from the Clay Dome',
    text: 'River clay baked hard beside the embers. A kiln is possible now, and with it a hotter flame.',
  },
  farming: {
    name: 'Seed Cultivation', era: 3, reward: 66,
    needs: { food: 4 }, requires: ['tools'], context: 'river',
    title: 'The First Furrow',
    text: 'Spilled grain sprouted where the river dampened it. Someone noticed, and turned it into a furrow and a promise.',
  },
  hunting: {
    name: 'Hidecraft', era: 3, reward: 50,
    needs: { hide: 1 }, requires: ['tools'], context: 'any',
    title: 'The First Hide Cloak',
    text: 'A flint edge strips a pelt into a cloak. Winter is still cruel, but no longer certain.',
  },
  husbandry: {
    name: 'Animal Husbandry', era: 3, reward: 76,
    needs: { hide: 2, food: 3 }, requires: ['farming', 'hunting'], context: 'social',
    title: 'The Herd Is Tamed',
    text: 'Halters of braided hide and a pen of woven hurdles. Wild boars and young oxen are driven in and fed by hand, and the clan learns that a living herd can be kept.',
  },
  law: {
    name: 'The Blood Law', era: 3, reward: 48,
    needs: null, requires: ['fire'], context: 'social',
    title: 'The First Law',
    text: 'Beside the fire, a chief speaks the rules aloud: what belongs to the hand, the clan, and the dead.',
  },
  faith: {
    name: 'Rites of the Standing Stones', era: 3, reward: 55,
    needs: null, requires: ['fire'], context: 'stone',
    title: 'The Standing Stones Listen',
    text: 'A circle of dancers stamps the earth beside an old rune-carved stone. Lightning, harvest, death — all need a name.',
  },
  smelting: {
    name: 'Iron Smelting', era: 4, reward: 86,
    needs: { iron: 3, wood: 2 }, requires: ['pottery', 'masonry'], context: 'kiln',
    title: 'Iron from the Kiln',
    text: 'Red ore buried in charcoal glows and drips a bright, heavy bead. The age of stone begins to bend.',
  },
  forging: {
    name: 'Forged Blades', era: 4, reward: 108,
    needs: { iron: 2, wood: 2 }, requires: ['smelting'], context: 'kiln',
    title: 'First Iron Blade Forged',
    text: 'Hammer rings on stone. A blade is born from a red ingot, and every neighbour measures the smith with new eyes.',
  },
  warband: {
    name: 'The Warband', era: 5, reward: 72,
    needs: null, requires: ['forging', 'farming'], context: 'social',
    title: 'The Warband Musters',
    text: 'Shields are painted in the clan colour. The young are called by name, and plans are whispered for the next dry moon.',
  },
};
export const TECH_ORDER = ['fire', 'tools', 'masonry', 'pottery', 'farming', 'hunting', 'husbandry', 'law', 'faith', 'smelting', 'forging', 'warband'];

// Advanced inventions belong to individual clans and spread between them by
// trade, festivals and wandering masters instead of unlocking everywhere at once.
export const INVENTIONS = {
  crop_rotation: {
    name: 'Crop Rotation', title: 'Fields Turned in Season', reqTech: ['farming'], kind: 'upgrade',
    unlock: 'All clan farms take up a richer rotation of crops',
    text: 'The same field is sown with different crops in turn, resting the soil and bringing a second harvest from the same rows.',
  },
  mills: {
    name: 'Grain Mills', title: 'The Mill Turns', reqTech: ['farming', 'masonry'], structure: 'mill',
    unlock: 'Unlocks the grain mill in clan settlements',
    text: 'A heavy millstone and canvas sails grind grain into flour, so a clan that mills its harvest grows fat through the winter.',
  },
  waterwheels: {
    name: 'Waterwheels', title: 'The Waterwheel Turns', reqTech: ['masonry', 'tools'], structure: 'waterwheel',
    unlock: 'Unlocks the waterwheel in clan settlements',
    text: 'A great timber wheel turns beside a dug millrace, lending its strength to hauling, building and craft.',
  },
  infirmaries: {
    name: 'Infirmaries', title: 'A House of Healing', reqTech: ['faith', 'hunting'], structure: 'infirmary',
    unlock: 'Unlocks the infirmary in clan settlements',
    text: 'Clean beds, boiled water, herb poultices and steady hands give the sick and wounded a house of healing instead of cold fate.',
  },
  stone_roads: {
    name: 'Stone Roads', title: 'Stone Underfoot', reqTech: ['masonry', 'tools'], kind: 'upgrade',
    unlock: 'Paves clan roads with stone and speeds hauling and trade',
    text: 'Cobbled ways are laid between the halls, workshops and stores. Carts roll easier and every load travels farther for the same sweat.',
  },
  libraries: {
    name: 'Libraries', title: 'A House of Scrolls', reqTech: ['faith', 'masonry'], structure: 'library',
    unlock: 'Unlocks the library in clan settlements',
    text: 'Scrolls, tablets and star-charts are gathered under one roof, where scholars build on each other’s work instead of beginning from nothing.',
  },
};
export const INVENTION_ORDER = ['crop_rotation', 'mills', 'waterwheels', 'infirmaries', 'stone_roads', 'libraries'];
const CLAN_INVENTION_PREF = {
  red: ['crop_rotation', 'mills', 'stone_roads', 'waterwheels', 'infirmaries', 'libraries'],
  ash: ['libraries', 'waterwheels', 'mills', 'infirmaries', 'stone_roads', 'crop_rotation'],
  stag: ['infirmaries', 'stone_roads', 'crop_rotation', 'mills', 'waterwheels', 'libraries'],
};
const CALLING_STATIONS = {
  scholar: ['library', 'keep', 'shrine', 'workshop'],
  artisan: ['workshop', 'keep'],
  healer: ['infirmary', 'shrine', 'keep'],
};

export const STRUCTURES = {
  campfire: { name: 'campfire', needs: { wood: 2, stone: 1 }, radius: 1.8, req: ['fire'], title: 'A Hearth is Built', text: 'The first clan fire crackles inside its ring of stones.', lights: true, warm: 7 },
  market: { name: 'market stall', needs: { wood: 3, stone: 1 }, radius: 2.3, req: [], title: 'A Market Stall Rises', text: 'A timber counter under a patched awning, where grain, iron and hides change hands.', },
  workshop: { name: 'workshop', needs: { wood: 4, stone: 2 }, radius: 2.6, req: ['tools'], title: 'A Roof Against the Sky', text: 'A lean-to workbench rises: timber posts, a hide awning, and a stone anvil-to-be.', },
  farm: { name: 'farm', needs: { wood: 2, stone: 1 }, radius: 2.5, req: ['farming'], title: 'The First Furrow', text: 'Wooden furrows are cut beside the river and the first grain is pressed into wet earth.', farm: true },
  corral: { name: 'corral', needs: { wood: 5, stone: 1 }, radius: 3.0, req: ['husbandry'], title: 'A Corral Is Raised', text: 'Woven hurdles and a stone trough enclose a muddy pen. Wild boars and young oxen are driven inside, and the clan learns to keep a living herd.', },
  kiln: { name: 'kiln', needs: { stone: 4, clay: 2, wood: 1 }, radius: 2.2, req: ['pottery'], title: 'Smoke Rises from the Kiln', text: 'A clay dome is stacked over hot coals. It will bake clay, then iron.', lights: true },
  forge: { name: 'forge', needs: { stone: 3, iron: 2, wood: 1 }, radius: 2.5, req: ['forging'], title: 'The First Forge', text: 'Iron glows on the anvil while sparks scatter into the dark.', lights: true },
  wall: { name: 'palisade', needs: { stone: 4, wood: 2 }, radius: 2.9, req: ['masonry'], title: 'A Wall is Raised', text: 'Sharpened stakes and rough stone bite into the earth to guard the clan.', },
  shrine: { name: 'shrine', needs: { stone: 3, wood: 1 }, radius: 2.4, req: ['faith'], title: 'A Shrine of Standing Stones', text: 'A ring of stones and a pole of offerings face the old runes.', lights: true, warm: 4 },
  keep: { name: 'stone keep', needs: { stone: 8, wood: 4, iron: 2 }, radius: 3.4, req: ['masonry', 'forging', 'faith'], title: 'A Stone Keep Stands', text: 'Mortared stone rises above the palisade, with arrow slits and a banner on its crown.', lights: true, warm: 8 },
  mill: { name: 'grain mill', needs: { wood: 5, stone: 3 }, radius: 3.0, req: ['farming', 'masonry'], invention: 'mills', title: 'A Mill Is Raised', text: 'Timber sails and a heavy millstone rise above the settlement. Grain will be ground to flour, and the clan’s harvest will go further.', lights: true, warm: 3 },
  waterwheel: { name: 'waterwheel', needs: { wood: 6, stone: 2 }, radius: 2.8, req: ['masonry', 'tools'], invention: 'waterwheels', title: 'The Wheel Turns', text: 'A great timber waterwheel is set on its axle beside a dug millrace, turning the clan’s hauling and craft to its rhythm.' },
  infirmary: { name: 'infirmary', needs: { wood: 5, stone: 3 }, radius: 3.0, req: ['faith', 'hunting'], invention: 'infirmaries', title: 'A House of Healing', text: 'A clean longhouse with herb beds and straw pallets is raised for the sick and hurt. Healers tend the wounded here, and fevers are given less room to spread.', lights: true, warm: 5 },
  library: { name: 'library', needs: { wood: 4, stone: 4 }, radius: 3.2, req: ['faith', 'masonry'], invention: 'libraries', title: 'A House of Scrolls', text: 'A quiet hall of timber and stone is set aside for scrolls, tablets and study. Scholars gather here, and every discovery comes sooner for it.', lights: true, warm: 5 },
  bridge: { name: 'river bridge', needs: {}, radius: 4.6, req: [], title: 'The River Bridge', text: 'A timber bridge crosses the central river, linking the western and eastern paths.' },
  frontier_market: { name: 'frontier market', needs: {}, radius: 3.6, req: [], title: 'The Frontier Market', text: 'Neutral ground beside the crossing, where clans may barter surplus flint and timber.' },
  stone_circle: { name: 'neutral stone circle', needs: {}, radius: 4.4, req: [], title: 'The Neutral Stone Circle', text: 'Older than the clans, the central standing stones belong to no banner.' },
};

export const CLAN_DEFS = [
  { id: 'red', name: 'Red Hand', tint: '#a8443a', dark: '#5b241f', center: [-58, 46], heartland: 'south-west plains' },
  { id: 'ash', name: 'Ash Ravens', tint: '#5f7287', dark: '#2d3948', center: [64, 10], heartland: 'eastern timber' },
  { id: 'stag', name: 'Pale Stags', tint: '#c2a368', dark: '#65512f', center: [6, -64], heartland: 'northern crags' },
  { id: 'outlaw', name: 'Outlaws', tint: '#3c3542', dark: '#1c1822', center: [54, 58], hidden: true, heartland: 'south-east wilds' },
];

const HOLDING_BASE = [
  { id: 'emberhold', name: 'Emberhold', kind: 'seat', clan: 'red', x: -58, z: 46 },
  { id: 'dunmoor', name: 'Dunmoor', kind: 'town', clan: 'red', x: -76, z: 28 },
  { id: 'cinderfell', name: 'Cinderfell', kind: 'seat', clan: 'ash', x: 64, z: 10 },
  { id: 'stoneford', name: 'Stoneford', kind: 'town', clan: 'ash', x: 82, z: 20 },
  { id: 'frostmere', name: 'Frostmere', kind: 'seat', clan: 'stag', x: 6, z: -64 },
  { id: 'mistwood', name: 'Mistwood', kind: 'town', clan: 'stag', x: 22, z: -80 },
];
const UNCLAIMED_HOLDING_NAMES = [
  'Ashford', 'Briarwood', 'Coldharbour', 'Duskmere', 'Eastwatch', 'Fenmarsh', 'Grimhollow',
  'Hawkridge', 'Ironbrook', 'Kingsmere', 'Larkfield', 'Moorland', 'Northgate', 'Oakenshaw',
  'Ravenscar', 'Sablewood', 'Thornhill', 'Westwatch', 'Wolfden', 'Yarrowfield', 'Bleakwater',
  'Highmoor', 'Stonehaven', 'Willowford', 'Crossroads', 'Redgate', 'Dunhollow', 'Elderfen',
];
export const HOLDING_DEFS = (() => {
  const out = HOLDING_BASE.map(h => ({ ...h }));
  const rng = mulberry32(90210);
  const slots = [];
  const spacing = 40;
  for (let gx = -2; gx <= 2; gx++) for (let gz = -2; gz <= 2; gz++) {
    const bx = gx * spacing + ((gz & 1) ? spacing / 2 : 0);
    const bz = gz * spacing;
    const x = bx + (rng() - 0.5) * 12, z = bz + (rng() - 0.5) * 12;
    if (Math.hypot(x, z) > WORLD_LIMIT - 10) continue;
    if (heightAt(x, z) < 0.5 || isWater(x, z)) continue;
    if (out.some(h => Math.hypot(h.x - x, h.z - z) < 20)) continue;
    if (slots.some(s => Math.hypot(s.x - x, s.z - z) < 26)) continue;
    slots.push({ x, z });
  }
  let ni = 0;
  for (const p of slots) {
    const name = UNCLAIMED_HOLDING_NAMES[ni % UNCLAIMED_HOLDING_NAMES.length];
    ni++;
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (out.some(h => h.id === id)) continue;
    out.push({ id, name, kind: 'wild', clan: null, x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 });
  }
  return out;
})();
const HOLDING_NEGLECT_AFTER = 110;
const HOLDING_TAX_INTERVAL = 28;

const NAME_FIRST = ['Aldric', 'Bryn', 'Edda', 'Gorm', 'Hilda', 'Ivar', 'Mira', 'Osric', 'Runa', 'Torsten', 'Ysolde', 'Wulfric', 'Ansel', 'Bera', 'Cedric', 'Dagna', 'Eirik', 'Freya', 'Gareth', 'Hedda', 'Leofric', 'Morwen', 'Njal', 'Orla', 'Piers', 'Quenna', 'Rurik', 'Sigrid', 'Tobin', 'Ulla', 'Viggo', 'Wyn', 'Aelfric', 'Brunhild', 'Cuthbert', 'Dagny', 'Edmund', 'Fenna', 'Godric', 'Hrefna', 'Ingmar', 'Jorunn', 'Ketil', 'Linnet', 'Merek', 'Nesta', 'Odo', 'Pavia', 'Ragna', 'Snorri', 'Thea', 'Ulric', 'Verity', 'Wendel', 'Yara', 'Aeden', 'Bodil', 'Cnut', 'Dagmar', 'Ewan', 'Frida', 'Gunnar', 'Halldora', 'Ivar', 'Jorund', 'Kara', 'Lothar', 'Maren', 'Nori', 'Osk', 'Runa', 'Sven', 'Thora', 'Ulf', 'Vera', 'Wystan'];
const NAME_EPITHET = ['the Quick', 'the Grey', 'the Wolf', 'the Unbowed', 'the Ashen', 'the Elder', 'the Far-Walked', 'the Keen', 'the Quiet', 'the Forge-Scarred', 'the Star-Called', 'the Heavy-Handed', 'the Raven-Eyed', 'the Hearth-Keeper'];
const RUNESTONES = [{ x: -46, z: 34 }, { x: 52, z: 22 }, { x: 10, z: -50 }, { x: -16, z: 4 }];

export const WEAPONS = { club: { name: 'Club', bonus: 1.18 }, axe: { name: 'Flint Axe', bonus: 1.55 }, spear: { name: 'Spear', bonus: 1.7 }, sword: { name: 'Iron Blade', bonus: 2.35 }, bow: { name: 'Long Bow', bonus: 1.5 } };

export const LAWS = {
  grain_sharing: {
    id: 'grain_sharing', name: 'Grain Sharing',
    title: 'A Law Is Passed — Grain Sharing',
    short: 'Surplus grain feeds the hungry',
    summary: 'Those with full stores share openly with the hungry, and the clans grow gentler in lean seasons.',
    effect: 'Surplus grain passes further and faster to the hungry, even across clan lines.',
  },
  exile_outlaws: {
    id: 'exile_outlaws', name: 'Exile of Outlaws',
    title: 'A Law Is Passed — Exile of Outlaws',
    short: 'Outlaws are driven from settlements',
    summary: 'Thieves and bandits are declared outside the law, driven from hearth, field and road.',
    effect: 'Outlaws are harried away from clan works, and courts favor exile for bandits.',
  },
  war_taxes: {
    id: 'war_taxes', name: 'War Taxes',
    title: 'A Law Is Passed — War Taxes',
    short: 'Holdings pay higher dues in wartime',
    summary: 'The lords and chiefs render a third again in dues to keep the peace and fill the Crown’s war-chests.',
    effect: 'Sworn holdings pay 35% more dues to the Crown, and their loyalty frays.',
  },
  shrine_sanctuary: {
    id: 'shrine_sanctuary', name: 'Shrine Sanctuary',
    title: 'A Law Is Passed — Shrine Sanctuary',
    short: 'Shrine grounds are safe from violence',
    summary: 'No blade shall be drawn within the ring of the standing stones. Whoever flees to a shrine is granted peace.',
    effect: 'No violence inside shrine grounds, and the frightened flee to shrines for refuge.',
  },
};
export const LAW_ORDER = ['grain_sharing', 'exile_outlaws', 'war_taxes', 'shrine_sanctuary'];

export const DOCTRINES = {
  hearth_hospitality: {
    id: 'hearth_hospitality', name: 'Hearth Hospitality', cult: 'The Hearthbound',
    summary: 'No guest leaves a hearth unfed and no neighbour starves while another has grain.',
    effect: 'Followers share food farther and more generously with the hungry.',
  },
  blood_sacrifice: {
    id: 'blood_sacrifice', name: 'Blood Sacrifice', cult: 'The Order of the Ember',
    summary: 'Strength is drawn from offerings of blood and fire, and the brave are honoured above all.',
    effect: 'Followers fight with greater zeal in battle and are slower to flee.',
  },
  rune_fasting: {
    id: 'rune_fasting', name: 'Rune Fasting', cult: 'The Silent Rune',
    summary: 'The stones are read through hunger and silence; the faithful eat little and listen long.',
    effect: 'Followers hunger more slowly and draw more rites from standing stones.',
  },
  ancestor_reverence: {
    id: 'ancestor_reverence', name: 'Ancestor Reverence', cult: 'The Ancestral Kindred',
    summary: 'The dead are remembered at every hearth; their names steady the living through fear and sorrow.',
    effect: 'Followers steady their fear and deepen their loyalty beside shrines.',
  },
};
export const DOCTRINE_ORDER = ['hearth_hospitality', 'blood_sacrifice', 'rune_fasting', 'ancestor_reverence'];
export const SEASON_FEASTS = ['The Greening Festival', 'The Sun-Feast', 'The Harvest Home', 'The Long-Night Feast'];
export const FESTIVAL_LAYOUT = {
  drumAngles: [0.45, 0.85], drumPropRadius: 2.55, drumAgentRadius: 3.1,
  feastAngle: 3.6, tableRadius: 2.6, feasterAngles: [3.35, 3.85], feasterRadius: 3.25,
  dancerAngles: [1.35, 1.85, 2.35, 2.85], dancerRadius: 3.2,
};

export const ROYAL_BUILDINGS = {
  farm: {
    id: 'farm', type: 'farm', name: 'Farmstead',
    desc: 'Tilled earth, grain rows and a scarecrow. Its harvest goes straight into the Crown’s granary.',
    cost: { coin: 22, wood: 16, stone: 4 }, time: 14, maxLevel: 3,
    produce: { grain: 0.065 }, storage: { grain: 20 },
  },
  workshop: {
    id: 'workshop', type: 'workshop', name: 'Timberworks',
    desc: 'A timber yard and bench where royal carpenters cut beams and keep the works moving.',
    cost: { coin: 26, wood: 12, stone: 8 }, time: 16, maxLevel: 3,
    produce: { wood: 0.06 }, storage: { wood: 20 }, buildSpeed: 0.08,
  },
  forge: {
    id: 'forge', type: 'forge', name: 'Royal Forge',
    desc: 'Charcoal, an anvil and patient smiths. Iron comes out bright and goes into the Crown’s store.',
    cost: { coin: 34, wood: 12, stone: 16, iron: 2 }, time: 20, maxLevel: 3,
    produce: { iron: 0.03 }, storage: { iron: 15 },
  },
  market: {
    id: 'market', type: 'market', name: 'Crown Market',
    desc: 'A chartered stall under the royal banner. Tolls and trade flow to the treasury.',
    cost: { coin: 30, wood: 20, stone: 8 }, time: 18, maxLevel: 3,
    storage: { grain: 5, wood: 5, stone: 5, iron: 5 }, trade: 0.055, toll: 0.02,
  },
  keep: {
    id: 'keep', type: 'keep', name: 'Royal Keep',
    desc: 'Stone walls, a watch-fire and room for the Crown’s stores and drill yard.',
    cost: { coin: 85, wood: 30, stone: 55, iron: 16 }, time: 40, maxLevel: 3,
    storage: { grain: 14, wood: 14, stone: 14, iron: 14 }, trainSpeed: 0.2,
  },
};

export const ROYAL_UNITS = {
  levy: {
    id: 'levy', name: 'Levy Spearman', role: 'Levy',
    desc: 'A clansman called to the Crown’s banner with a spear and a leather coat.',
    cost: { coin: 12, grain: 10, wood: 3, iron: 1 }, time: 8, weapon: 'spear', armor: 0, health: 100,
  },
  archer: {
    id: 'archer', name: 'Archer', role: 'Archer',
    desc: 'A hunter trained with the long bow, mustered for the Crown’s wars.',
    cost: { coin: 18, grain: 8, wood: 7, iron: 2 }, time: 11, weapon: 'bow', armor: 0, health: 90,
  },
  knight: {
    id: 'knight', name: 'Knight', role: 'Knight',
    desc: 'An iron-clad rider-sworn warrior with sword, mail and a royal cloak.',
    cost: { coin: 42, grain: 16, wood: 4, iron: 10 }, time: 20, weapon: 'sword', armor: 1, health: 140, cloak: true,
  },
};

export const ROYAL_BASE_CAPS = { grain: 100, wood: 100, stone: 80, iron: 60 };
export const ROYAL_QUEUE_MAX = 3;

export const CAMPAIGN_CENTURIES = {
  dawn: {
    id: 'dawn', name: 'The First Dawn', year: 1, era: 'Bare Hands',
    desc: 'Three kin-bands wake with empty hands beneath the pines. No fire burns, no chief is crowned, and every crown must be earned.',
    techs: [], prebuild: [], treasury: 140,
    stock: { grain: 54, wood: 66, stone: 44, iron: 18 },
    treasuryGoal: 240, claimGoal: 2, crownRuler: false, bonus: 'Start from nothing · fewer stores · no High King',
  },
  hearth: {
    id: 'hearth', name: 'The Age of Hearths', year: 35, era: 'Hearths & Furrows',
    desc: 'The first hearths have become villages. Farmsteads, workshops, shrines and walls stand around each camp, and the clans are ready to be bound under one crown.',
    techs: ['fire', 'tools', 'farming', 'pottery', 'masonry', 'faith', 'law', 'hunting', 'husbandry'],
    prebuild: ['campfire', 'workshop', 'farm', 'wall', 'shrine'], treasury: 190,
    stock: { grain: 72, wood: 78, stone: 60, iron: 26 },
    treasuryGoal: 320, claimGoal: 2, crownRuler: false, bonus: 'Era III start · hearths, farms, shrines and walls · larger stores',
  },
  iron: {
    id: 'iron', name: 'The Iron Century', year: 92, era: 'Iron & Ash',
    desc: 'Keeps, forges and scholars stand across the valley. You already wear the High Crown — now you must hold it against ambitious lords and rivals.',
    techs: ['fire', 'tools', 'masonry', 'pottery', 'farming', 'hunting', 'husbandry', 'law', 'faith', 'smelting', 'forging', 'warband'],
    prebuild: ['campfire', 'workshop', 'farm', 'corral', 'kiln', 'forge', 'wall', 'shrine', 'keep'], treasury: 280,
    stock: { grain: 92, wood: 92, stone: 76, iron: 46 },
    treasuryGoal: 420, claimGoal: 2, crownRuler: true, bonus: 'Era V start · keeps and forges · begin as High King with rival claims ahead',
  },
};

export function royalUpgradeCost(def, currentLevel) {
  const mult = 1 + 0.5 * currentLevel;
  const out = {};
  for (const [k, v] of Object.entries(def.cost)) out[k] = Math.max(1, Math.ceil(v * mult));
  return out;
}

export function royalUpgradeTime(def, currentLevel) {
  return Math.round(def.time * (1.2 + 0.25 * currentLevel) * 10) / 10;
}

export const TRADE_GOODS = ['food', 'iron', 'hide'];
export const TRADE_LABEL = { food: 'grain', iron: 'iron', hide: 'hides' };
const MARKET_DURATION = 28;
const MARKET_INTERVAL = DAY_LENGTH * 2;
const PACTS_DURATION = 900;

export class AshenSim {
  constructor(seed = 1379) {
    this.seed = seed;
    this.rng = mulberry32(seed);
    this.rand = this.rng;
    this.time = 0;
    this.totalTime = 52;
    this.year = 1;
    this.day = 1;
    this.yearBase = 0;
    this.campaign = null;
    this.seasonIndex = 0;
    this.season = 'Spring';
    this.hour = 8;
    this.dayFactor = 1;
    this.nightFactor = 0;
    this.snowCover = 0;
    this.frozen = false;
    this.env = { dayFactor: 1, nightFactor: 0, season: 'Spring', seasonIndex: 0, winter: false, snowCover: 0, frozen: false, rain: 0, snow: 0, mud: 0, drought: false, bounty: false, hour: 8, temp: 12, fog: 0.012 };
    this.weather = { precip: 0, precipTarget: 0, nextChange: 18, droughtT: 0, bountyT: 0, mud: 0 };
    this.knows = new Set();
    this.knowledge = new Map(); // id -> { discovererId, clan, time, discoveries }
    this.inventions = new Map(); // `${clanId}|${inventionId}` -> { clanId, id, at, method, sourceClan, by }
    this.research = new Map(); // clanId -> { id, progress, bestAgentId }
    this.callingT = 1.5 + this.rand() * 1.5;
    this.inventionSpreadT = 25 + this.rand() * 20;
    this.masterCheckT = 18 + this.rand() * 14;
    this.masterSeq = 0;
    this.milestones = new Set();
    this.events = [];
    this.eventId = 0;
    this.era = 0;
    this.eraTransitions = 0;
    this.structures = [];
    this.structureId = 1;
    this.monoliths = [];
    this.monolithId = 1;
    this.agents = [];
    this.animals = [];
    this.bones = [];
    this.blood = [];
    this.monolithEvents = new Map();
    this.bloodId = 1;
    this.boneId = 1;
    this.uz = 0;
    this.usedNames = new Set();
    this.feuds = new Set();
    this.feudUntil = new Map();
    this.diplomacyTension = new Map();
    this.agentGrid = new SpatialGrid();
    this.resourceGrid = new SpatialGrid();
    this.structureGrid = new SpatialGrid();
    this.animalGrid = new SpatialGrid();
    this.frontierMarket = null;
    this.neutralLandmarks = null;
    this.frontierMarketT = 0;
    this.frontierBarters = 0;
    this.truceActive = false;
    this.truceEndedLogged = false;
    this.firstHearthLogged = false;
    this.religion = { rites: 0, cult: null, holyWars: 0, festivals: 0, conversions: 0 };
    this.plague = { active: false, infected: 0, deaths: 0, name: null, started: 0 };
    this.famineT = 0;
    this.famineActive = false;
    this.lastFamine = -999;
    this.lastKingCheck = 0;
    this.lastBirthEvent = -999;
    this.lastDeathEvent = -999;
    this.firstDeathLogged = false;
    this.firstBirthLogged = false;
    this.outlawLogged = false;
    this.cooldowns = { plague: 0, drought: 0, bounty: 0, monolith: 0, smite: 0 };
    this.bonuses = { gather: 1, growth: 1 };
    this.spikeFor = 0;
    this.kingId = null;
    this.kingHeirId = null;
    this.kingHeirBasis = null;
    this.kingHeirSince = null;
    this.kingRegentId = null;
    this.kingCrisis = null;
    this.kingHouse = null;
    this.crownSince = null;
    this.crises = [];
    this.crisisSeq = 0;

    this.caravans = [];
    this.caravanId = 1;
    this.marketDay = { active: false, startedAt: 0, endsAt: 0, nextAt: DAY_LENGTH * 0.55, nextLaunchAt: 0, count: 0 };
    this.tradePacts = new Map();
    this.tradeRecords = new Map();
    this.tradeRelations = new Map();
    this.tradeHistory = [];
    this.tradeBook = new Map();
    this.tradeT = 0;
    this.marketT = 0;

    this.holdings = [];
    this.holdingMap = {};
    this.holdingsReady = false;
    this.holdCheckT = 0;
    this.crownDues = 0;
    this.royalLevies = 0;
    this.lastKingIdForHoldings = null;

    this.treasury = 140;
    this.stock = { grain: 54, wood: 66, stone: 44, iron: 18 };
    this.stockCaps = { ...ROYAL_BASE_CAPS };
    this.royalBuildQueue = [];
    this.royalTrainQueue = [];
    this.royalJobId = 1;
    this.royalIncome = { tax: 0, toll: 0, trade: 0 };
    this.royalRates = { tax: 0, toll: 0, trade: 0 };
    this.royalBuildSpeed = 1;
    this.royalTrainSpeed = 1;

    this.warbands = [];
    this.warbandSeq = 0;
    this.warbandCooldown = {};
    this.warbandCheckT = 0;
    this.wars = [];
    this.warSeq = 0;
    this.warCheckT = 5 + this.rand() * 3;
    this.warMemory = {};
    this.arrows = [];

    this.moot = null;
    this.mootSeq = 0;
    this.nextMootAt = 0;
    this.laws = new Set();
    this.lawHistory = [];
    this.cases = [];
    this.caseHistory = [];
    this.caseSeq = 0;
    this.accusedAt = new Map();
    this.justiceStats = { lawsPassed: 0, casesTried: 0, fines: 0, exiles: 0, bloodPrices: 0, grainShared: 0, warTax: 0 };

    this.festivals = [];
    this.festivalSeq = 0;
    this.missionarySeq = 0;
    this.marriages = [];
    this.marriageSeq = 0;
    this.marriageCheckT = 4 + this.rand() * 4;

    this.clans = CLAN_DEFS.map(def => ({
      ...def, leaderId: null, chiefId: null, kingId: null, vassalOf: null, overlordId: null,
      heirId: null, heirBasis: null, heirSince: null, regentId: null, crisis: null,
      alive: true, pop: 0, food: 0, structures: 0, feuds: new Set(), lastSiteCheck: 0,
      doctrine: null, cultName: null, festivalSeason: -1, nextFestivalAt: 0, nextMissionaryAt: 0, conversions: 0,
      doctrineStressT: 0, doctrineBountyT: 0, lastDoctrineShift: -999, doctrineSignals: null,
      guardIds: [],
    }));
    this.clanMap = Object.fromEntries(this.clans.map(c => [c.id, c]));
    this.clans.find(c => c.id === 'outlaw').hidden = true;
    this.gatherNodes();
    this.spawnInitialWorld();
    this.updateCalendar(0);
    this.updateWeather(0);
    this.truceActive = this.isTruceOfYears();
    this.log('A Cold Spring', 'Three kin-bands wake beneath the pines with nothing but cold hands and empty bellies. No fire burns yet.', 'world', true);
    if (this.truceActive) this.log('The Truce of Years', 'By ancient custom the first thirty days of the first year are a Truce of Years. Blades stay sheathed between kin-bands while the clans forage, raise shelter and reach for the First Sparks.', 'politics', false);
  }

  // ---------------------------------------------------------------------------
  // World generation
  // ---------------------------------------------------------------------------

  addResource(kind, x, z, amount, regrow) {
    x = clamp(x, -WORLD_LIMIT, WORLD_LIMIT); z = clamp(z, -WORLD_LIMIT, WORLD_LIMIT);
    this.resources.push({
      id: this.resources.length + 1, kind, x, z, y: groundHeight(x, z),
      amount, max: amount, alive: amount > 0, regrow: regrow || 0, respawn: 0,
      phase: this.rand() * 6.28, scale: 0.8 + this.rand() * 0.55,
      region: this.regionOf(x, z),
    });
  }

  regionOf(x, z) {
    if (isInNeutralBuffer(x, z, 2)) return 'neutral';
    let best = null, bestD = Infinity;
    for (const c of CLAN_DEFS) {
      if (c.id === 'outlaw') continue;
      const d = (c.center[0] - x) ** 2 + (c.center[1] - z) ** 2;
      if (d < bestD) { bestD = d; best = c.id; }
    }
    return best || 'wild';
  }

  gatherNodes() {
    const r = this.rand;
    this.resources = [];
    const add = (kind, x, z, amount, regrow) => this.addResource(kind, x, z, amount, regrow);
    const okLand = (x, z, riverGap = 3.1) => Math.hypot(x, z) < WORLD_LIMIT - 1.5 && heightAt(x, z) > 0.42 && Math.abs(x - riverX(z)) > riverGap;
    const cluster = (kind, cx, cz, minR, maxR, nodes, amount, regrow, gap = 3.1, minH = 0.42) => {
      let placed = 0, tries = 0;
      while (placed < nodes && tries++ < nodes * 18) {
        const a = r() * 6.28, rad = minR + Math.sqrt(r()) * (maxR - minR);
        const x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
        if (!okLand(x, z, gap) || heightAt(x, z) < minH) continue;
        add(kind, x, z, amount + r() * 3, regrow);
        placed++;
      }
    };
    const clans = CLAN_DEFS.filter(c => c.id !== 'outlaw');
    // Isolated heartlands: woodland, forage, stone and clay around each clan's hearth.
    for (const c of clans) {
      const [cx, cz] = c.center;
      // groves around the hearth (eastern timber gets denser woodland)
      const groveCount = c.id === 'ash' ? 9 : 7;
      for (let i = 0; i < groveCount; i++) {
        const a = (i / groveCount) * Math.PI * 2 + r() * 0.6, rad = 9 + r() * 22;
        cluster('tree', cx + Math.cos(a) * rad, cz + Math.sin(a) * rad, 1.2, 5.8, 8 + Math.floor(r() * 4), 9, 52, 3.1);
      }
      // scattered trees further out within the clan's territory
      for (let i = 0; i < 10; i++) {
        const a = r() * 6.28, rad = 24 + r() * 30;
        const x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
        if (okLand(x, z, 3.4)) add('tree', x, z, 8 + r() * 3, 52);
      }
      // berry thickets and grain patches close to the settlement
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + r() * 0.8, rad = 7 + r() * 21;
        cluster(c.id === 'red' ? 'grain' : 'berry', cx + Math.cos(a) * rad, cz + Math.sin(a) * rad, 0, 2.6, 2 + Math.floor(r() * 2), 10, c.id === 'red' ? 26 : 24, 3.2);
      }
      for (let i = 0; i < 3; i++) {
        const a = r() * 6.28, rad = 8 + r() * 20;
        cluster('berry', cx + Math.cos(a) * rad, cz + Math.sin(a) * rad, 0, 2.4, 2, 10, 24, 3.2);
      }
      // stone near every hearth-ground; northern crags and eastern slopes have extra
      for (let i = 0; i < 5; i++) {
        const a = r() * 6.28, rad = 5 + r() * 10;
        const x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
        if (okLand(x, z, 2.4)) add('stone', x, z, 8 + r() * 2, 92);
      }
    }
    // Wild woodland between the isolated hearths and around the neutral frontier.
    for (let i = 0; i < 64; i++) {
      const x = (r() - 0.5) * (WORLD_LIMIT * 1.9), z = (r() - 0.5) * (WORLD_LIMIT * 1.9);
      if (okLand(x, z, 3.4)) add('tree', x, z, 8 + r() * 3, 52);
    }
    for (let i = 0; i < 26; i++) {
      const x = (r() - 0.5) * (WORLD_LIMIT * 1.85), z = (r() - 0.5) * (WORLD_LIMIT * 1.85);
      if (okLand(x, z, 3.1)) add(r() < 0.55 ? 'berry' : 'grain', x, z, 10 + r() * 3, 25);
    }
    // clay along the winding river banks across the whole expanded valley
    for (let zz = -96; zz <= 96; zz += 12) {
      for (const side of [-1, 1]) {
        if (r() < 0.24) continue;
        const x = riverX(zz) + side * (3.3 + r() * 0.8), z = zz + (r() - 0.5) * 4;
        if (Math.hypot(x, z) < WORLD_LIMIT - 2 && heightAt(x, z) > 0.15) add('clay', x, z, 7 + r() * 2, 74);
      }
    }
    // northern crags: stone and iron lodes
    for (let i = 0; i < 14; i++) {
      const a = r() * 6.28, rad = r() * 18;
      const x = NORTHERN_CRAGS.x + Math.cos(a) * rad, z = NORTHERN_CRAGS.z + Math.sin(a) * rad;
      if (okLand(x, z, 3.2) && heightAt(x, z) > 0.55) add('stone', x, z, 10 + r() * 3, 92);
    }
    for (let i = 0; i < 11; i++) {
      const a = r() * 6.28, rad = r() * 15;
      const x = NORTHERN_CRAGS.x + Math.cos(a) * rad, z = NORTHERN_CRAGS.z + Math.sin(a) * rad;
      if (okLand(x, z, 3.2) && heightAt(x, z) > 0.62) add('iron', x, z, 7 + r() * 2, 170);
    }
    for (const [ix, iz] of [[56, 10], [50, -18], [70, 24], [-12, -50], [24, -54]]) {
      if (okLand(ix, iz, 3.2)) add('iron', ix, iz, 6 + r() * 2, 170);
    }
    // extra grain and berry patches across the south-west plains
    for (let i = 0; i < 8; i++) {
      const a = r() * 6.28, rad = 12 + r() * 34;
      const x = -58 + Math.cos(a) * rad, z = 46 + Math.sin(a) * rad;
      if (okLand(x, z, 3.2)) add(r() < 0.6 ? 'grain' : 'berry', x, z, 9 + r() * 3, 26);
    }
    // neutral stone circle rune-carved standing stones
    RUNESTONES.forEach((s, i) => {
      const rn = { id: this.resources.length + 1, kind: 'runestone', x: s.x, z: s.z, y: groundHeight(s.x, s.z), amount: Infinity, max: Infinity, alive: true, regrow: 0, respawn: 0, phase: i * 2.1, scale: 1, index: i, region: this.regionOf(s.x, s.z) };
      this.resources.push(rn);
    });
    this.runestones = this.resources.filter(r => r.kind === 'runestone');
    // wild beasts across the expanded valley, with local herds around each heartland
    this.animals = [];
    for (let i = 0; i < 30; i++) this.spawnAnimal();
    for (const c of clans) {
      for (let i = 0; i < 5; i++) this.spawnAnimal(c.center[0], c.center[1], 14, 36);
    }
  }

  spawnAnimal(cx = null, cz = null, minR = 10, maxR = WORLD_LIMIT - 18) {
    let x = 0, z = 0, tries = 0;
    do {
      if (cx != null && cz != null) {
        const a = this.rand() * 6.28, rad = minR + this.rand() * (maxR - minR);
        x = cx + Math.cos(a) * rad; z = cz + Math.sin(a) * rad;
      } else {
        const a = this.rand() * 6.28, rad = minR + this.rand() * (maxR - minR);
        x = Math.cos(a) * rad; z = Math.sin(a) * rad;
      }
      tries++;
    } while (tries < 40 && (Math.hypot(x, z) > WORLD_LIMIT - 1 || heightAt(x, z) < 0.45 || isWater(x, z) || Math.abs(x - riverX(z)) < 3.4));
    const roll = this.rand();
    const kind = roll < 0.46 ? 'boar' : roll < 0.78 ? 'deer' : 'ox';
    const hp = kind === 'ox' ? 78 : kind === 'boar' ? 42 : 30;
    this.animals.push({
      id: this.animals.length + 1 + Math.floor(this.rand() * 1000), kind, x, z, y: groundHeight(x, z),
      facing: this.rand() * 6.28, health: hp, maxHealth: hp, alive: true,
      speed: kind === 'ox' ? 0.95 : kind === 'boar' ? 1.08 : 1.3, timer: 0, tx: x, tz: z, phase: this.rand() * 6, respawn: 0, hide: kind === 'ox' ? 3 : 2,
    });
  }

  freshName(sex) {
    const r = this.rand;
    for (let tries = 0; tries < 120; tries++) {
      const first = NAME_FIRST[Math.floor(r() * NAME_FIRST.length)];
      if (!this.usedNames.has(first)) { this.usedNames.add(first); return first; }
      const name = `${first} ${NAME_EPITHET[Math.floor(r() * NAME_EPITHET.length)]}`;
      if (!this.usedNames.has(name)) { this.usedNames.add(name); return name; }
    }
    for (const first of NAME_FIRST) {
      if (!this.usedNames.has(first)) { this.usedNames.add(first); return first; }
    }
    for (const first of NAME_FIRST) {
      for (const ep of NAME_EPITHET) {
        const n = `${first} ${ep}`;
        if (!this.usedNames.has(n)) { this.usedNames.add(n); return n; }
      }
    }
    const n = `Wanderer ${this.usedNames.size + 1}`;
    this.usedNames.add(n);
    return n;
  }

  randomGenome(r = this.rand) {
    const g = (base = 0.5, spread = 0.26) => clamp(base + gauss(r) * spread, 0.05, 0.98);
    return {
      muscle: g(0.5), height: g(0.5), diseaseResist: g(0.5), metabolism: g(0.5), fertility: g(0.52),
      longevity: g(0.5), aggression: g(0.48), curiosity: g(0.5), sociability: g(0.5), dominance: g(0.48),
      greed: g(0.45), loyalty: g(0.55), coldResist: g(0.48),
    };
  }

  childGenome(ga, gb) {
    const out = {};
    for (const k of Object.keys(ga)) {
      const base = (ga[k] + gb[k]) * 0.5;
      out[k] = clamp(base + gauss(this.rand) * 0.075, 0.05, 0.98);
    }
    return out;
  }

  createAgent(opts) {
    const r = this.rand;
    const clan = this.clanMap[opts.clan] || this.clanMap.red;
    const genome = opts.genome || this.randomGenome();
    const sex = opts.sex || (r() < 0.5 ? 'f' : 'm');
    const age = opts.age != null ? opts.age : 16 + r() * 20;
    const brain = opts.brain || new Brain(false);
    const clanCenter = clan.center;
    const a = {
      id: ++this.nextAgentId || (this.nextAgentId = 1),
      name: opts.name || this.freshName(sex),
      sex, clan: clan.id, genome, brain,
      generation: opts.generation || 1,
      parents: opts.parents || [], children: [],
      x: opts.x != null ? opts.x : clanCenter[0] + (r() - 0.5) * 5,
      z: opts.z != null ? opts.z : clanCenter[1] + (r() - 0.5) * 5,
      y: 0, facing: r() * 6.28,
      age, lifespan: 68 + genome.longevity * 28 + r() * 8,
      health: 100, maxHealth: 100,
      hunger: opts.hunger != null ? opts.hunger : 15 + r() * 22,
      cold: opts.cold != null ? opts.cold : 6 + r() * 10,
      stamina: 82 + r() * 18, fear: 0,
      dominance: 20 + genome.dominance * 42 + r() * 8,
      greed: 20 + genome.greed * 45 + r() * 8,
      loyalty: 25 + genome.loyalty * 45 + r() * 8,
      inv: { food: 1 + r() * 2, wood: 0, stone: 0, iron: 0, clay: 0, hide: 0 },
      weapon: null, weaponPref: { club: 0, axe: 0, spear: 0, sword: 0 },
      armor: 0, cloak: false,
      knows: new Set(), discoveries: [], kills: 0, scars: 0, ritualCount: 0, tributes: 0,
      title: '', deadTitle: '', cult: null, outlawT: 0,
      dignity: { highKing: false, chief: false, crownHeir: false, heir: false, regent: false, claimant: false },
      unitType: null, royalTroop: false, clanRole: null, herderOf: null,
      calling: null, callingAt: null, callingSince: 0, masterMission: null,
      warbandId: null, warbandRole: null, shield: false,
      mootId: null, exiled: false, robberies: 0, festivalId: null, festivalRole: null, missionary: null,
      spouseId: null, marriageId: null, marriedAt: 0, widowedAt: 0, courtCd: 0,
      guardHolding: null, guardPost: null,
      neuralImprints: { veteran: 0, zealot: 0 }, neuralTraits: [],
      lastVeteranImprint: -999, lastZealotImprint: -999, famineStruck: false, severeFamineT: 0,
      action: 'idle', target: null, targetPoint: null, targetKey: null, order: null,
      thinkTimer: r() * 0.7, actionTimer: r() * 0.8, attackCd: 0, mateCd: 2 + r() * 8,
      pendingReward: 0, lastReward: 0, totalReward: 0, dopamine: 0, explore: 0.22,
      dead: false, deathCause: '', diedAt: 0, infection: 0, immune: 0, sickT: 0,
      phase: r() * 6.28, walkSpeed: 0, lastChoice: 0, outputScores: null,
      sensed: null, moving: false, sprinting: false, working: 0, visible: true,
      sex, bornAt: this.time, isFounder: !opts.parents,
    };
    a.id = ++this.nextAgentId || (this.nextAgentId = 1);
    if (!opts.name) a.name = this.freshName(sex);
    else this.usedNames.add(a.name);
    a.y = groundHeight(a.x, a.z);
    this.agents.push(a);
    return a;
  }

  spawnInitialWorld() {
    // Exactly 12 blank-slate kin per clan at isolated hearths: 36 souls total, capped at 96.
    for (const clan of this.clans) {
      if (clan.hidden) continue;
      const r = this.rand;
      for (let i = 0; i < START_POP_PER_CLAN; i++) {
        const sex = i % 2 === 0 ? 'f' : 'm';
        const age = i >= 10 ? 8 + r() * 3 : 15 + r() * 8;
        const ang = r() * 6.28, rad = 1.2 + r() * 3.1;
        let x = clan.center[0] + Math.cos(ang) * rad, z = clan.center[1] + Math.sin(ang) * rad;
        if (isWater(x, z)) { x += 4 * Math.sign(x - riverX(z)); }
        const a = this.createAgent({ clan: clan.id, x, z, sex, age, generation: 1, hunger: 18 + r() * 25 });
        a.inv.food = 1.5 + r() * 2;
        a.dead = false;
      }
    }
    this.agentSeq = this.agents.length;
    for (const clan of this.clans) {
      if (clan.hidden) continue;
      clan.marketId = this.placeMarketStall(clan).id;
    }
    this.assignChiefs(true);
    this.setupHoldings();
    this.setupNeutralFrontier();
    this.assignInitialStonefordGuard();
    for (const c of this.clans) {
      let pop = 0, food = 0, structures = 0;
      for (const a of this.agents) if (!a.dead && a.clan === c.id) { pop++; food += a.inv.food; }
      for (const s of this.structures) if (s.clan === c.id && s.built) structures++;
      c.pop = pop; c.food = Math.round(food); c.structures = structures;
    }
    this.rebuildSpatialGrids();
  }

  placeMarketStall(clan) {
    const r = this.rand;
    let spot = null;
    for (let tries = 0; tries < 90; tries++) {
      const a = r() * 6.28, rad = 5.6 + r() * 2.6;
      const x = clan.center[0] + Math.cos(a) * rad, z = clan.center[1] + Math.sin(a) * rad;
      if (Math.hypot(x, z) > WORLD_LIMIT - 3 || heightAt(x, z) < 0.5 || isWater(x, z)) continue;
      if (this.structures.some(s => s.clan === clan.id && Math.hypot(s.x - x, s.z - z) < 4.2)) continue;
      if (this.resources.some(n => (n.kind === 'tree' || n.kind === 'stone' || n.kind === 'iron' || n.kind === 'clay' || n.kind === 'runestone') && Math.hypot(n.x - x, n.z - z) < 2.4)) continue;
      spot = { x, z };
      break;
    }
    if (!spot) spot = { x: clan.center[0] + 5, z: clan.center[1] + 2 };
    const s = {
      id: this.structureId++, type: 'market', clan: clan.id, x: spot.x, z: spot.z, y: groundHeight(spot.x, spot.z),
      needs: {}, have: {}, built: true, progress: 1, version: 1, createdAt: this.time, workers: new Set(), near: null,
    };
    this.structures.push(s);
    return s;
  }

  setupNeutralFrontier() {
    if (this.neutralLandmarks) return;
    const mk = (type, x, z, extra = {}) => {
      const s = {
        id: this.structureId++, type, clan: 'neutral', neutral: true, owner: 'neutral',
        x, z, y: groundHeight(x, z), needs: {}, have: {}, built: true, progress: 1, version: 1,
        createdAt: this.time, workers: new Set(), near: null, ...extra,
      };
      this.structures.push(s);
      return s;
    };
    const bridge = mk('bridge', RIVER_CROSSING.x, RIVER_CROSSING.z, { bridgeAxis: 'x' });
    const market = mk('frontier_market', FRONTIER_MARKET_POS.x, FRONTIER_MARKET_POS.z);
    const circle = mk('stone_circle', NEUTRAL_STONE_CIRCLE_POS.x, NEUTRAL_STONE_CIRCLE_POS.z);
    this.neutralLandmarks = { bridgeId: bridge.id, marketId: market.id, circleId: circle.id };
    this.frontierMarket = {
      structureId: market.id, x: market.x, z: market.z, radius: 9.5,
      stock: { flint: 9, timber: 9, grain: 16, iron: 4, hide: 4 },
      trades: 0, lastTradeAt: -999, lastClan: null,
    };
    this.frontierBarters = 0;
  }

  rebuildSpatialGrids() {
    this.agentGrid.clear(); this.structureGrid.clear(); this.animalGrid.clear();
    for (const a of this.agents) if (!a.dead) this.agentGrid.insert(a, a.x, a.z);
    if (this.resourceGridCount !== this.resources.length) {
      this.resourceGrid.clear();
      for (const r of this.resources) this.resourceGrid.insert(r, r.x, r.z);
      this.resourceGridCount = this.resources.length;
    }
    for (const s of this.structures) this.structureGrid.insert(s, s.x, s.z);
    for (const an of this.animals) if (an.alive) this.animalGrid.insert(an, an.x, an.z);
  }

  clanMarket(clanId) {
    return this.structures.find(s => s.clan === clanId && s.type === 'market' && s.built) || null;
  }

  // ---------------------------------------------------------------------------
  // Logging, knowledge and environment
  // ---------------------------------------------------------------------------

  log(title, text, type = 'note', important = false) {
    const e = { id: ++this.eventId, title, text, type, important, time: this.time, day: this.day, year: this.year, season: this.season };
    this.events.push(e);
    if (this.events.length > 160) this.events.shift();
    if (this.campaign && this.campaign.startEventId != null && e.id > this.campaign.startEventId) {
      if (!this.campaign.chronicle) this.campaign.chronicle = [];
      this.campaign.chronicle.push(e);
      if (this.campaign.chronicle.length > 400) this.campaign.chronicle.shift();
    }
    return e;
  }

  first(key, fn) {
    if (this.milestones.has(key)) return false;
    this.milestones.add(key);
    fn();
    return true;
  }

  isTruceOfYears() {
    return this.day >= 1 && this.day <= TRUCE_DAYS;
  }

  updateTruceState(dt) {
    const active = this.isTruceOfYears();
    if (this.truceActive && !active && !this.truceEndedLogged) {
      this.truceEndedLogged = true;
      this.log('The Truce of Years Ends', 'The thirtieth day closes and the Truce of Years is at an end. Old oaths survive, but the clans now watch their borders with wary eyes.', 'politics', true);
    }
    this.truceActive = active;
    if (this.diplomacyTension && this.diplomacyTension.size) {
      for (const [key, value] of [...this.diplomacyTension]) {
        const next = value - dt * 0.0015;
        if (next <= 0) this.diplomacyTension.delete(key);
        else this.diplomacyTension.set(key, next);
      }
    }
  }

  updateCalendar(dt) {
    this.totalTime += dt;
    const yearLen = SEASON_LENGTH * 4;
    this.year = 1 + (this.yearBase || 0) + Math.floor(this.time / (DAY_LENGTH * 12));
    this.day = 1 + Math.floor(this.time / DAY_LENGTH);
    const seasonPos = this.totalTime % yearLen;
    this.seasonIndex = Math.floor(seasonPos / SEASON_LENGTH) % 4;
    this.season = SEASONS[this.seasonIndex];
    const dayPos = (this.totalTime % DAY_LENGTH) / DAY_LENGTH;
    this.hour = dayPos * 24;
    const h = this.hour;
    const dayF = smooth(5.4, 7.8, h) * (1 - smooth(18.2, 20.6, h));
    this.dayFactor = dayF;
    this.nightFactor = 1 - dayF;
    const winter = this.seasonIndex === 3;
    const targetSnow = winter ? 1 : 0;
    this.snowCover += (targetSnow - this.snowCover) * Math.min(1, dt * 0.22);
    this.frozen = winter && this.snowCover > 0.42;
    const temp = winter ? -6 + (1 - this.nightFactor) * 4 : this.seasonIndex === 2 ? 8 : this.seasonIndex === 1 ? 21 : 13;
    Object.assign(this.env, {
      dayFactor: this.dayFactor, nightFactor: this.nightFactor, season: this.season, seasonIndex: this.seasonIndex,
      winter, snowCover: this.snowCover, frozen: this.frozen, hour: this.hour, temp,
    });
  }

  updateWeather(dt) {
    const w = this.weather;
    w.droughtT = Math.max(0, w.droughtT - dt);
    w.bountyT = Math.max(0, w.bountyT - dt);
    w.nextChange -= dt;
    if (w.nextChange <= 0) {
      w.nextChange = 16 + this.rand() * 26;
      if (w.droughtT > 0 || this.frozen) w.precipTarget = 0;
      else {
        const bias = [0.36, 0.2, 0.46, 0.05][this.seasonIndex];
        w.precipTarget = this.rand() < bias ? 0.45 + this.rand() * 0.5 : 0;
      }
    }
    const target = w.droughtT > 0 ? 0.0 : clamp(w.precipTarget + (w.bountyT > 0 ? 0.18 : 0), 0, 1);
    w.precip += (target - w.precip) * Math.min(1, dt * 0.5);
    const rain = this.seasonIndex === 3 ? 0 : (this.frozen ? 0 : w.precip);
    const snow = this.seasonIndex === 3 ? Math.max(0.15, w.precip * 0.9 + 0.18) : 0;
    const mudTarget = clamp(w.precip * 1.15 + (this.seasonIndex === 2 ? 0.16 : 0) - (this.frozen ? 0.25 : 0), 0, 1);
    w.mud += (mudTarget - w.mud) * Math.min(1, dt * 0.35);
    this.env.rain = rain; this.env.snow = snow; this.env.mud = w.mud;
    this.env.drought = w.droughtT > 0; this.env.bounty = w.bountyT > 0;
    this.env.fog = 0.0032 + snow * 0.0038 + rain * 0.0018 + this.nightFactor * 0.0022;
    this.env.wet = rain > 0.15;
  }

  getWeatherLabel() {
    const h = this.hour;
    let tod = h < 5 ? 'Night' : h < 8 ? 'Dawn' : h < 12 ? 'Morning' : h < 17 ? 'Midday' : h < 20.5 ? 'Dusk' : 'Night';
    if (this.weather.droughtT > 0) tod = 'Drought';
    else if (this.weather.bountyT > 0) tod = 'Bounty';
    else if (this.env.snow > 0.25) tod = 'Snowfall';
    else if (this.env.rain > 0.2) tod = 'Rain';
    else if (this.weather.mud > 0.35) tod = 'Mud';
    return `${this.season} · ${tod}`;
  }

  eraInfo(silent = false) {
    let era = 0;
    if (this.knows.has('fire')) era = 1;
    if (this.knows.has('tools')) era = 2;
    if (this.knows.has('farming') || this.knows.has('pottery') || this.knows.has('hunting')) era = 3;
    if (this.knows.has('smelting') || this.knows.has('forging')) era = 4;
    if (this.knows.has('warband') || this.structures.some(s => s.type === 'keep' && s.built && !s.neutral)) era = 5;
    const prev = this.era;
    this.era = era;
    if (!silent && era > prev && this.time > 0) {
      this.eraTransitions = (this.eraTransitions || 0) + 1;
      this.log(`Era Transition — ${ERA_NAMES[era]}`, `The valley passes into a new age: ${ERA_NAMES[era]}. New works, crafts and ambitions follow the discovery, and every clan feels the change in the air.`, 'discovery', true);
    }
    return { era, name: ERA_NAMES[era] };
  }

  addReward(agent, amount, spike = false) {
    agent.pendingReward = clamp(agent.pendingReward + amount, -15, 45);
    if (spike) {
      agent.dopamine = Math.min(1, agent.dopamine + 0.9);
      agent.totalReward += Math.max(0, amount);
      this.spikeFor = agent.id;
      this.lastSpikeAt = this.time;
    }
  }

  imprintNeuralMemory(agent, kind = 'veteran') {
    if (!agent || agent.dead || !agent.brain || !agent.brain.b1) return false;
    if (!agent.neuralImprints) agent.neuralImprints = { veteran: 0, zealot: 0 };
    if (!Array.isArray(agent.neuralTraits)) agent.neuralTraits = [];
    const count = agent.neuralImprints[kind] || 0;
    if (count >= 3) return false;
    const patterns = {
      veteran: [0.62, -0.28, 0.48, -0.66, 0.78, 0.36, 0.28, 0.52, -0.18, 0.58],
      zealot: [-0.36, 0.66, -0.46, 0.58, -0.18, -0.56, 0.38, 0.48, 0.66, -0.28],
    };
    const pattern = patterns[kind] || patterns.veteran;
    const amp = kind === 'veteran' ? 0.09 : 0.095;
    // Permanent bias on all 10 recurrent hidden nodes.
    for (let i = 0; i < agent.brain.b1.length; i++) {
      agent.brain.b1[i] = clamp(agent.brain.b1[i] + pattern[i % pattern.length] * amp, -3.2, 3.2);
    }
    agent.neuralImprints[kind] = count + 1;
    const label = kind === 'veteran' ? 'Veteran' : 'Zealot';
    if (!agent.neuralTraits.includes(label)) agent.neuralTraits.push(label);
    if (kind === 'veteran') agent.lastVeteranImprint = this.time;
    else agent.lastZealotImprint = this.time;
    agent.lastImprintKind = kind;
    return true;
  }

  onCombatSurvival(agent, foe = null) {
    if (!agent || agent.dead) return false;
    if (this.time - (agent.lastVeteranImprint ?? -999) < 18) return false;
    return this.imprintNeuralMemory(agent, 'veteran');
  }

  onFamineSurvival(agent) {
    if (!agent || agent.dead) return false;
    if (this.time - (agent.lastZealotImprint ?? -999) < 18) return false;
    return this.imprintNeuralMemory(agent, 'zealot');
  }

  // ---------------------------------------------------------------------------
  // Discovery, crafting and construction
  // ---------------------------------------------------------------------------

  hasStructure(clanId, type, builtOnly = false) {
    return this.structures.some(s => s.clan === clanId && s.type === type && (!builtOnly || s.built));
  }

  activeSite(clanId) {
    const clan = this.clanMap[clanId];
    let best = null, bestD = Infinity;
    for (const s of this.structures) {
      if (s.clan !== clanId || s.built) continue;
      const d = clan ? Math.hypot(s.x - clan.center[0], s.z - clan.center[1]) : 0;
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }

  clanCorral(clanId) {
    return this.structures.find(s => s.built && s.type === 'corral' && s.clan === clanId) || null;
  }

  clanYokedOxen(clanId) {
    const c = this.clanCorral(clanId);
    return c ? Math.max(0, Math.min(2, c.oxen || 0)) : 0;
  }

  clanHaulMult(clanId) {
    let m = 1 + this.clanYokedOxen(clanId) * 0.25;
    if (this.clanKnowsInvention(clanId, 'waterwheels') && this.hasStructure(clanId, 'waterwheel', true)) m += 0.18;
    if (this.clanKnowsInvention(clanId, 'stone_roads')) m += 0.12;
    return m;
  }

  farmYieldMult(s) {
    if (!s || s.type !== 'farm') return 1;
    let m = 1;
    if (s.plough) m += 0.35;
    if (!s.royal) m += this.clanYokedOxen(s.clan) * 0.22;
    if (s.clan && this.clanMap[s.clan] && s.clan !== 'outlaw') {
      if (this.clanKnowsInvention(s.clan, 'crop_rotation')) m += 0.35;
      if (this.hasStructure(s.clan, 'mill', true)) m += 0.22;
      if (this.hasStructure(s.clan, 'waterwheel', true)) m += 0.12;
    }
    return m;
  }

  initCorral(s) {
    s.oxen = 2; s.boars = 2;
    s.breedT = 14 + this.rand() * 8;
    s.exposure = 0; s.herderId = null; s.tended = false;
  }

  pickHerder(clanId, corralId) {
    const clan = this.clanMap[clanId];
    if (!clan) return null;
    const free = [], fallback = [];
    for (const a of this.agents) {
      if (a.dead || a.clan !== clanId || a.age < 16) continue;
      if (a.id === clan.leaderId || a.id === clan.heirId || a.id === clan.regentId || a.royalTroop || a.lordOf || a.mootId || a.festivalId || a.missionary || a.guardHolding || a.calling) continue;
      if (a.clanRole === 'herder' && a.herderOf !== corralId) continue;
      if (a.warbandId) { fallback.push(a); continue; }
      free.push(a);
    }
    const pool = free.length ? free : fallback;
    if (!pool.length) return null;
    // Keep the most curious minds free for callings; steadier hands take the herd.
    pool.sort((a, b) => (a.genome.curiosity - b.genome.curiosity) || (a.id - b.id));
    const pick = pool.slice(0, Math.min(3, pool.length));
    return pick[Math.floor(this.rand() * pick.length)] || pick[0];
  }

  canSeeNearest(agent, kind, maxDist = 60) {
    return this.resourceGrid.nearest(agent.x, agent.z, maxDist, n => n.kind === kind && n.alive && n.amount > 0.05);
  }

  nearestFood(agent, maxDist = 60) {
    let best = this.resourceGrid.nearest(agent.x, agent.z, maxDist, n => n.alive && n.amount > 0.05 && (n.kind === 'berry' || n.kind === 'grain'));
    let bestD = best ? (best.x - agent.x) ** 2 + (best.z - agent.z) ** 2 : maxDist * maxDist;
    for (const s of this.structures) {
      if (!s.built || s.type !== 'farm') continue;
      const d = (s.x - agent.x) ** 2 + (s.z - agent.z) ** 2;
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }

  nextUnknownTech() {
    for (const id of TECH_ORDER) {
      if (this.knows.has(id)) continue;
      const t = TECHS[id];
      if (t.requires.every(req => this.knows.has(req))) return { id, tech: t };
    }
    return null;
  }

  techForClanNext(clanId) {
    const unk = this.nextUnknownTech();
    return unk ? unk : null;
  }

  desiredGather(agent) {
    const site = this.activeSite(agent.clan);
    const order = ['wood', 'stone', 'iron', 'clay'];
    const kindFor = { wood: 'tree', stone: 'stone', iron: 'iron', clay: 'clay' };
    // 1. Active construction site's missing materials first
    if (site) {
      for (const k of order) {
        if ((site.needs[k] || 0) > (site.have[k] || 0) && agent.inv[k] < (site.needs[k] || 0) - (site.have[k] || 0)) return { kind: kindFor[k], material: k };
      }
    }
    // 2. The next recipe that this clan can attempt
    const next = this.nextUnknownTech();
    if (next) {
      const t = next.tech;
      // if context is 'stone' and no runestone discovered? stone context is always available; just gather any needs
      if (t.needs) {
        for (const k of Object.keys(t.needs)) {
          if ((agent.inv[k] || 0) < t.needs[k]) {
            if (k === 'hide') return { kind: 'animal', material: 'hide' };
            if (kindFor[k]) return { kind: kindFor[k], material: k };
          }
        }
      }
    }
    // 3. Basic stockpile for the next structure the clan will want
    if (!this.knows.has('fire')) return { kind: 'wood', material: 'wood' };
    if (this.knows.has('tools') && !this.hasStructure(agent.clan, 'workshop', true)) return { kind: agent.inv.wood < 2 ? 'tree' : 'stone', material: agent.inv.wood < 2 ? 'wood' : 'stone' };
    // 4. otherwise hunt hide or collect clay for future recipes
    if (this.knows.has('fire') && !agent.cloak) return { kind: 'animal', material: 'hide' };
    return { kind: 'clay', material: 'clay' };
  }

  tryDiscovery(agent) {
    for (const id of TECH_ORDER) {
      if (this.knows.has(id)) continue;
      const t = TECHS[id];
      if (!t.requires.every(req => this.knows.has(req))) continue;
      const hasMats = !t.needs || Object.entries(t.needs).every(([k, n]) => (agent.inv[k] || 0) >= n);
      if (!hasMats) continue;
      let ok = true;
      if (t.context === 'fire') ok = this.nearStructure(agent, ['campfire', 'forge', 'kiln'], 7);
      else if (t.context === 'kiln') ok = this.nearStructure(agent, ['kiln', 'forge'], 8);
      else if (t.context === 'river') ok = this.worldNearestWater(agent.x, agent.z) < 80;
      else if (t.context === 'stone') ok = this.nearestRune(agent, 8) != null;
      else if (t.context === 'social') ok = this.nearClanmates(agent, 6, 1) >= 1 && this.nearStructure(agent, ['campfire', 'workshop', 'shrine'], 9);
      if (!ok) continue;
      const base = t.context === 'any' ? 0.34 : 0.28;
      const chance = base * (0.55 + agent.genome.curiosity * 0.95);
      if (this.rand() > chance) continue;
      // consume materials
      if (t.needs) for (const [k, n] of Object.entries(t.needs)) agent.inv[k] = Math.max(0, agent.inv[k] - n);
      this.discoverTech(id, agent);
      return true;
    }
    return false;
  }

  discoverTech(id, agent) {
    const t = TECHS[id];
    this.knows.add(id);
    this.knowledge.set(id, { discovererId: agent.id, discoverer: agent.name, clan: agent.clan, time: this.time, day: this.day, year: this.year });
    agent.discoveries.push({ id, time: this.time, day: this.day });
    this.log(t.title, `${agent.name} of the ${this.clanMap[agent.clan].name} discovers ${t.name}. ${t.text}`, id, true);
    this.addReward(agent, t.reward, true);
    agent.actionTimer = 0.6;
    this.eraInfo();
    // Every clan, including the discoverer's, will now want the structures unlocked by this knowledge.
    if (id === 'fire') this.log('Sparks in the Dark', 'The clans have learned to kindle flame. Huts will warm, and the night will no longer own the valley.', 'fire');
  }

  // ---------------------------------------------------------------------------
  // Scholars, callings and clan inventions
  // ---------------------------------------------------------------------------

  clanKnowsInvention(clanId, invId) {
    if (!clanId || !invId || !this.inventions) return false;
    return this.inventions.has(`${clanId}|${invId}`);
  }

  clanInventionIds(clanId) {
    const out = [];
    if (!this.inventions) return out;
    for (const id of INVENTION_ORDER) if (this.inventions.has(`${clanId}|${id}`)) out.push(id);
    return out;
  }

  availableInventionsFor(clanId) {
    const pref = CLAN_INVENTION_PREF[clanId] || INVENTION_ORDER;
    const out = [];
    for (const id of pref) {
      if (!INVENTIONS[id] || this.clanKnowsInvention(clanId, id)) continue;
      if (!INVENTIONS[id].reqTech.every(r => this.knows.has(r))) continue;
      out.push(id);
    }
    return out;
  }

  callingSite(agent) {
    if (!agent || !agent.callingAt) return null;
    const site = this.structures.find(s => s.id === agent.callingAt && s.built);
    return site && site.clan === agent.clan ? site : null;
  }

  updateCallings() {
    for (const a of this.agents) {
      if (!a.calling) continue;
      if (a.dead || a.clan === 'outlaw') { a.calling = null; a.callingAt = null; continue; }
      const cl = this.clanMap[a.clan];
      if (!cl) { a.calling = null; a.callingAt = null; continue; }
      if (a.id === cl.leaderId || a.id === cl.heirId || a.id === cl.regentId || a.lordOf || a.royalTroop) { a.calling = null; a.callingAt = null; continue; }
      const site = this.callingSite(a);
      if (!site || !(CALLING_STATIONS[a.calling] || []).includes(site.type)) { a.calling = null; a.callingAt = null; continue; }
      if (a.calling === 'scholar' && site.type !== 'library') {
        const lib = this.structures.find(s => s.built && s.clan === a.clan && s.type === 'library');
        if (lib) a.callingAt = lib.id;
      } else if (a.calling === 'healer' && site.type !== 'infirmary') {
        const inf = this.structures.find(s => s.built && s.clan === a.clan && s.type === 'infirmary');
        if (inf) a.callingAt = inf.id;
      }
    }
    for (const clan of this.clans) {
      if (clan.id === 'outlaw' || clan.hidden || (clan.pop || 0) <= 0) continue;
      const has = (t) => this.structures.some(s => s.built && s.clan === clan.id && s.type === t);
      const pop = clan.pop || 0;
      const targets = {
        scholar: (has('library') || has('keep') || has('shrine') || has('workshop')) ? (1 + (has('library') ? 1 : 0) + (pop >= 28 ? 1 : 0)) : 0,
        artisan: (has('workshop') || has('keep')) ? (1 + (pop >= 30 ? 1 : 0)) : 0,
        healer: (has('shrine') || has('keep') || has('infirmary')) ? (1 + (has('infirmary') ? 1 : 0)) : 0,
      };
      const count = { scholar: 0, artisan: 0, healer: 0 };
      for (const a of this.agents) {
        if (a.dead || a.clan !== clan.id) continue;
        if (a.calling && count[a.calling] != null) count[a.calling]++;
      }
      let pool = this.agents.filter(a =>
        !a.dead && a.clan === clan.id && a.age >= 16 && !a.calling && !a.masterMission &&
        !a.missionary && !a.warbandId && !a.mootId && !a.festivalId && !a.order && !a.royalTroop &&
        !a.herderOf && a.clanRole !== 'herder' && !a.guardHolding &&
        a.id !== clan.leaderId && a.id !== clan.heirId && a.id !== clan.regentId && !a.lordOf
      );
      if (!pool.length) continue;
      for (const role of ['scholar', 'healer', 'artisan']) {
        let slots = targets[role] - count[role];
        if (slots <= 0) continue;
        const stations = (CALLING_STATIONS[role] || [])
          .map(t => this.structures.find(s => s.built && s.clan === clan.id && s.type === t))
          .filter(Boolean);
        if (!stations.length) continue;
        while (slots > 0 && pool.length) {
          const scored = pool.map(a => {
            let sc = a.genome.curiosity * 1.6;
            if (role === 'scholar') sc += (a.discoveries?.length || 0) * 0.2 + (a.genome.sociability - 0.5) * 0.1;
            else if (role === 'artisan') sc += a.genome.muscle * 0.25 + a.genome.curiosity * 0.1;
            else sc += (1 - a.genome.aggression) * 0.25 + a.genome.loyalty * 0.2;
            return { a, sc };
          }).sort((x, y) => y.sc - x.sc);
          if (!scored.length || scored[0].a.genome.curiosity < 0.1) break;
          const chosen = scored[0].a;
          const station = stations[(count[role] + slots) % stations.length];
          chosen.calling = role; chosen.callingAt = station.id; chosen.callingSince = this.time;
          chosen.action = 'idle'; chosen.lastChoice = -1; chosen.target = null; chosen.targetKey = null; chosen.targetPoint = null;
          chosen.working = 0; chosen.thinkTimer = 0.2; chosen.moving = false; chosen.walkSpeed = 0;
          count[role]++; slots--;
          pool = pool.filter(a => a !== chosen);
          const stationName = STRUCTURES[station.type]?.name || 'the hearth';
          this.first(`calling_${role}`, () => {
            if (role === 'scholar') this.log('A Calling of Letters', `${chosen.name} of the ${clan.name} takes up the scholar’s calling at the ${stationName}. By lamplight and scraped parchment, old ideas are tested and new ones dreamed of.`, 'discovery', true);
            else if (role === 'artisan') this.log('A Calling of Craft', `${chosen.name} of the ${clan.name} takes up the artisan’s calling at the ${stationName}. Clever hands take up tools and begin to improve the work of the clan.`, 'discovery', true);
            else this.log('A Calling of Healing', `${chosen.name} of the ${clan.name} takes up the healer’s calling at the ${stationName}. Clean water, herb poultices and steady hands are readied for the sick and hurt.`, 'discovery', true);
          });
        }
      }
    }
  }

  healerTend(healer, site, dt) {
    let treated = 0;
    for (const o of this.agents) {
      if (o.dead || o === healer || o.clan !== healer.clan) continue;
      if ((o.x - site.x) ** 2 + (o.z - site.z) ** 2 > 121) continue;
      if (o.health >= o.maxHealth && o.infection <= 0) continue;
      o.health = Math.min(o.maxHealth, o.health + dt * 0.85);
      if (o.infection > 0) o.infection = Math.max(0, o.infection - dt * 0.32);
      treated++;
      if (treated >= 4) break;
    }
    if (treated > 0) {
      healer.loyalty = Math.min(100, healer.loyalty + dt * 0.06);
      this.addReward(healer, dt * 0.12);
    }
  }

  grantInvention(clanId, invId, agent = null, opts = {}) {
    const clan = this.clanMap[clanId];
    const def = INVENTIONS[invId];
    if (!clan || clan.id === 'outlaw' || !def) return false;
    const key = `${clanId}|${invId}`;
    if (this.inventions.has(key)) return false;
    const method = opts.method || 'discovered';
    const sourceClan = opts.sourceClan || clanId;
    this.inventions.set(key, {
      clanId, id: invId, at: this.time, day: this.day, year: this.year,
      by: agent ? agent.id : null, byName: agent ? agent.name : '', method, sourceClan,
    });
    const unlockLine = def.unlock ? ` ${def.unlock}.` : '';
    if (method === 'discovered') {
      if (agent && !agent.discoveries.some(d => d.id === invId)) agent.discoveries.push({ id: invId, time: this.time, day: this.day });
      const who = agent ? `${agent.name} of the ${clan.name}` : `The scholars of the ${clan.name}`;
      this.log(def.title, `${who} devises ${def.name}. ${def.text}${unlockLine}`.trim(), 'discovery', true);
      if (agent) this.addReward(agent, 36, true);
    } else {
      const src = this.clanMap[sourceClan];
      const srcName = src ? src.name : 'a neighbouring clan';
      let title, text;
      if (method === 'trade') {
        title = 'Knowledge Travels by Trade';
        text = `Traders and caravan hands bring word of ${def.name} from the ${srcName} to the ${clan.name}. Local artisans watch, ask questions, and soon try the new craft for themselves.${unlockLine}`;
      } else if (method === 'festival') {
        title = 'Learning Shared at the Feast';
        text = `Travelers and guests at the ${srcName}’s festival carry word of ${def.name} home to the ${clan.name}. Songs and stories turn to craft, and the invention takes root.${unlockLine}`;
      } else {
        title = 'A Wandering Master Teaches';
        text = `${agent ? `${agent.name} of the ${srcName}` : `A wandering master from the ${srcName}`} is welcomed in the ${clan.name} and teaches ${def.name} to its people before taking the road again.${unlockLine}`;
        if (agent && !agent.discoveries.some(d => d.id === invId)) agent.discoveries.push({ id: invId, time: this.time, day: this.day });
      }
      const first = this.first(`invention_spread_${method}`, () => {});
      this.log(title, text.trim(), 'discovery', first);
    }
    if (invId === 'crop_rotation') {
      for (const s of this.structures) if (s.clan === clanId && s.type === 'farm') s.version++;
    }
    return true;
  }

  spreadInvention(fromClanId, toClanId, method = 'trade', opts = {}) {
    const src = this.clanMap[fromClanId], dst = this.clanMap[toClanId];
    if (!src || !dst || src.id === dst.id || dst.id === 'outlaw' || dst.hidden || (dst.pop || 0) <= 0) return null;
    const missing = this.clanInventionIds(fromClanId).filter(id => !this.clanKnowsInvention(toClanId, id));
    if (!missing.length) return null;
    let invId = null;
    if (opts.inventionId && missing.includes(opts.inventionId)) invId = opts.inventionId;
    else invId = missing[Math.floor(this.rand() * missing.length) % missing.length];
    const ok = this.grantInvention(toClanId, invId, opts.agent || null, { method, sourceClan: fromClanId });
    return ok ? invId : null;
  }

  tradeSpreadTick() {
    const clans = this.clans.filter(c => c.id !== 'outlaw' && !c.hidden && (c.pop || 0) > 0);
    for (let i = 0; i < clans.length; i++) for (let j = i + 1; j < clans.length; j++) {
      const A = clans[i], B = clans[j];
      if (this.warActiveBetween(A.id, B.id)) continue;
      if (!this.hasTradePact(A.id, B.id) && this.relationOf(A.id, B.id) < 65) continue;
      if (this.rand() > 0.35) continue;
      const aToB = this.clanInventionIds(A.id).some(id => !this.clanKnowsInvention(B.id, id));
      const bToA = this.clanInventionIds(B.id).some(id => !this.clanKnowsInvention(A.id, id));
      if (aToB && (!bToA || this.rand() < 0.5)) this.spreadInvention(A.id, B.id, 'trade');
      else if (bToA) this.spreadInvention(B.id, A.id, 'trade');
    }
  }

  spreadAtFestival(fest) {
    if (!fest) return;
    const hosts = fest.kind === 'wedding' ? (fest.clans || []) : [fest.clan];
    for (const hostId of hosts) {
      if (!hostId || hostId === 'outlaw') continue;
      const known = this.clanInventionIds(hostId);
      if (!known.length) continue;
      const candidates = this.clans.filter(c =>
        c.id !== 'outlaw' && !c.hidden && c.id !== hostId && (c.pop || 0) > 0 &&
        !this.warActiveBetween(hostId, c.id) && known.some(id => !this.clanKnowsInvention(c.id, id))
      );
      if (!candidates.length) continue;
      candidates.sort((a, b) => this.relationOf(hostId, b.id) - this.relationOf(hostId, a.id));
      if (this.rand() < 0.55) this.spreadInvention(hostId, candidates[0].id, 'festival');
    }
  }

  scheduleWanderingMaster() {
    if (this.agents.filter(a => a.masterMission).length >= 2) return false;
    const clans = this.clans.filter(c => c.id !== 'outlaw' && !c.hidden && (c.pop || 0) > 0);
    const options = [];
    for (const src of clans) {
      const known = this.clanInventionIds(src.id);
      if (!known.length) continue;
      if (this.agents.some(a => a.masterMission && a.masterMission.fromClan === src.id)) continue;
      for (const dst of clans) {
        if (dst.id === src.id) continue;
        if (this.warActiveBetween(src.id, dst.id)) continue;
        if (this.feuds.has([src.id, dst.id].sort().join('|'))) continue;
        const missing = known.filter(id => !this.clanKnowsInvention(dst.id, id));
        if (!missing.length) continue;
        const rel = this.relationOf(src.id, dst.id);
        if (rel < 35) continue;
        const dist = Math.hypot(src.center[0] - dst.center[0], src.center[1] - dst.center[1]);
        options.push({ src, dst, invId: missing[Math.floor(this.rand() * missing.length) % missing.length], score: rel - dist * 0.25 + this.rand() * 20 });
      }
    }
    if (!options.length) return false;
    options.sort((a, b) => b.score - a.score);
    for (const opt of options.slice(0, 3)) {
      const pool = this.agents.filter(a =>
        !a.dead && a.clan === opt.src.id && a.age >= 16 && !a.masterMission && !a.warbandId && !a.mootId &&
        !a.festivalId && !a.missionary && !a.order && !a.royalTroop && !a.herderOf && a.clanRole !== 'herder' && !a.guardHolding &&
        a.id !== opt.src.leaderId && a.id !== opt.src.heirId && a.id !== opt.src.regentId && !a.lordOf &&
        (a.calling === 'scholar' || a.calling === 'artisan' || a.calling === 'healer' || a.genome.curiosity >= 0.55)
      );
      if (!pool.length) continue;
      pool.sort((a, b) => {
        const sa = (a.calling === 'scholar' ? 2.2 : a.calling ? 1.1 : 0) + a.genome.curiosity;
        const sb = (b.calling === 'scholar' ? 2.2 : b.calling ? 1.1 : 0) + b.genome.curiosity;
        return sb - sa;
      });
      const messenger = pool[0];
      const dest = this.structures.find(s => s.built && s.clan === opt.dst.id && ['keep', 'library', 'shrine', 'workshop'].includes(s.type));
      const tx = dest ? dest.x : opt.dst.center[0], tz = dest ? dest.z : opt.dst.center[1];
      messenger.masterMission = {
        id: ++this.masterSeq, fromClan: opt.src.id, toClan: opt.dst.id, inventionId: opt.invId,
        phase: 'travel', startedAt: this.time, tx, tz,
      };
      messenger.action = 'move'; messenger.lastChoice = -1;
      messenger.target = null; messenger.targetKey = null; messenger.targetPoint = { x: tx, z: tz };
      messenger.working = 0; messenger.thinkTimer = 999; messenger.sprinting = false; messenger.moving = false;
      this.log('A Wandering Master Sets Out', `${messenger.name} of the ${opt.src.name} takes the road for the ${opt.dst.name}, carrying the craft of ${INVENTIONS[opt.invId].name} in their pack and their memory.`, 'discovery', false);
      return true;
    }
    return false;
  }

  updateWanderingMasters(dt) {
    for (const a of this.agents) {
      const mm = a.masterMission;
      if (!mm) continue;
      if (a.dead) { a.masterMission = null; continue; }
      const fromClan = this.clanMap[mm.fromClan], toClan = this.clanMap[mm.toClan];
      if (!fromClan || !toClan || a.clan !== mm.fromClan) {
        a.masterMission = null; a.action = 'idle'; a.thinkTimer = 0.25;
        continue;
      }
      if (a.warbandId || a.mootId || a.festivalId || a.missionary) { a.moving = false; continue; }
      if (mm.phase === 'travel') {
        if (toClan.hidden || (toClan.pop || 0) <= 0 || !this.clanKnowsInvention(mm.fromClan, mm.inventionId) || this.clanKnowsInvention(mm.toClan, mm.inventionId)) {
          mm.phase = 'return';
          continue;
        }
        const dx = mm.tx - a.x, dz = mm.tz - a.z, d = Math.hypot(dx, dz);
        if (d > 2.2) {
          this.moveToward(a, mm.tx, mm.tz, 1.62, dt);
          a.action = 'move'; a.working = 0; a.sprinting = false; a.thinkTimer = 999;
        } else {
          mm.phase = 'teach'; mm.teachUntil = this.time + 5.5;
          a.moving = false; a.walkSpeed = 0; a.action = 'teach'; a.working = 0.55;
          a.targetPoint = null;
        }
        continue;
      }
      if (mm.phase === 'teach') {
        a.moving = false; a.walkSpeed = 0; a.action = 'teach'; a.working = 0.55; a.thinkTimer = 999;
        a.facing = Math.atan2(mm.tx - a.x, mm.tz - a.z);
        if (this.time >= mm.teachUntil) {
          this.spreadInvention(mm.fromClan, mm.toClan, 'wandering master', { inventionId: mm.inventionId, agent: a });
          mm.phase = 'return';
        }
        continue;
      }
      if (mm.phase === 'return') {
        const hx = fromClan.center[0], hz = fromClan.center[1];
        const dx = hx - a.x, dz = hz - a.z, d = Math.hypot(dx, dz);
        if (d > 2.5) {
          this.moveToward(a, hx, hz, 1.62, dt);
          a.action = 'move'; a.working = 0; a.sprinting = false; a.thinkTimer = 999;
        } else {
          a.masterMission = null; a.action = 'idle'; a.working = 0; a.moving = false; a.walkSpeed = 0;
          a.target = null; a.targetKey = null; a.targetPoint = null;
          a.thinkTimer = 0.2 + this.rand() * 0.25;
        }
      }
    }
  }

  updateInventions(dt) {
    this.callingT -= dt;
    if (this.callingT <= 0) { this.callingT = 2.5; this.updateCallings(); }
    for (const clan of this.clans) {
      if (clan.id === 'outlaw' || clan.hidden) continue;
      if ((clan.pop || 0) <= 0) { this.research.delete(clan.id); continue; }
      const avail = this.availableInventionsFor(clan.id);
      let r = this.research.get(clan.id);
      if (r && !avail.includes(r.id)) r = null;
      if (!r) {
        if (!avail.length) { this.research.delete(clan.id); continue; }
        r = { id: avail[0], progress: 0, bestAgentId: null };
        this.research.set(clan.id, r);
      }
      let rate = 0, best = null, bestScore = 0;
      for (const a of this.agents) {
        if (a.dead || a.clan !== clan.id || !a.calling) continue;
        if (a.warbandId || a.mootId || a.festivalId || a.missionary || a.masterMission) continue;
        const site = this.callingSite(a);
        if (!site) continue;
        const reach = (STRUCTURES[site.type]?.radius || 2.5) + 2.4;
        if (Math.hypot(a.x - site.x, a.z - site.z) > reach) continue;
        if (a.calling === 'healer') {
          this.healerTend(a, site, dt);
          rate += 0.16;
        } else {
          const roleW = a.calling === 'scholar' ? 1.0 : 0.32;
          const sc = roleW * (0.6 + a.genome.curiosity * 0.9);
          rate += sc;
          if (sc > bestScore) { bestScore = sc; best = a; }
        }
      }
      if (rate > 0) {
        const lib = this.hasStructure(clan.id, 'library', true);
        r.progress += rate * (lib ? 1.3 : 1) * dt * 1.05;
        if (best) r.bestAgentId = best.id;
        if (r.progress >= 100) {
          const credited = (r.bestAgentId ? this.agent(r.bestAgentId) : null) || best ||
            this.agents.find(x => !x.dead && x.clan === clan.id && x.calling === 'scholar') ||
            (clan.leaderId ? this.agent(clan.leaderId) : null);
          if (credited) this.grantInvention(clan.id, r.id, credited, { method: 'discovered' });
          this.research.delete(clan.id);
        }
      }
    }
    this.updateWanderingMasters(dt);
    this.masterCheckT -= dt;
    if (this.masterCheckT <= 0) { this.masterCheckT = 30 + this.rand() * 20; this.scheduleWanderingMaster(); }
    this.inventionSpreadT -= dt;
    if (this.inventionSpreadT <= 0) { this.inventionSpreadT = 35 + this.rand() * 25; this.tradeSpreadTick(); }
  }

  inventionReport() {
    const clans = this.clans.filter(c => c.id !== 'outlaw' && !c.hidden && c.pop > 0).map(c => {
      const ids = this.clanInventionIds(c.id);
      const r = this.research.get(c.id);
      const callings = { scholar: [], artisan: [], healer: [] };
      for (const a of this.agents) {
        if (a.dead || a.clan !== c.id || !a.calling || !callings[a.calling]) continue;
        const site = this.callingSite(a);
        callings[a.calling].push({ id: a.id, name: a.name, at: site ? (STRUCTURES[site.type]?.name || site.type) : '' });
      }
      const masters = this.agents
        .filter(a => !a.dead && a.masterMission && a.masterMission.fromClan === c.id)
        .map(a => ({
          id: a.id, name: a.name,
          toClan: this.clanMap[a.masterMission.toClan]?.name || '',
          invention: INVENTIONS[a.masterMission.inventionId]?.name || '',
        }));
      return {
        id: c.id, name: c.name, tint: c.tint, pop: c.pop,
        inventions: ids.map(id => ({ id, name: INVENTIONS[id].name, title: INVENTIONS[id].title })),
        knownCount: ids.length,
        research: r ? { id: r.id, name: INVENTIONS[r.id]?.name || r.id, progress: Math.min(100, Math.floor(r.progress)) } : null,
        callings: {
          scholar: callings.scholar, artisan: callings.artisan, healer: callings.healer,
          counts: { scholar: callings.scholar.length, artisan: callings.artisan.length, healer: callings.healer.length },
        },
        masters,
        structures: {
          mill: this.structures.some(s => s.clan === c.id && s.type === 'mill' && s.built),
          waterwheel: this.structures.some(s => s.clan === c.id && s.type === 'waterwheel' && s.built),
          infirmary: this.structures.some(s => s.clan === c.id && s.type === 'infirmary' && s.built),
          library: this.structures.some(s => s.clan === c.id && s.type === 'library' && s.built),
        },
      };
    });
    const totalKnown = clans.reduce((s, c) => s + c.knownCount, 0);
    const knownTypes = INVENTION_ORDER.filter(id => this.clans.some(c => this.clanKnowsInvention(c.id, id))).length;
    return {
      clans, totalKnown, knownTypes, totalTypes: INVENTION_ORDER.length,
      activeMasters: this.agents.filter(a => !a.dead && a.masterMission).length,
    };
  }

  nearStructure(agent, types, maxDist) {
    let best = null, bestD = maxDist * maxDist;
    this.structureGrid.forEachNear(agent.x, agent.z, maxDist, (s) => {
      if (!s.built || !types.includes(s.type)) return;
      const d = (s.x - agent.x) ** 2 + (s.z - agent.z) ** 2;
      if (d < bestD) { bestD = d; best = s; }
    });
    return best;
  }

  nearestRune(agent, maxDist) {
    let best = null, bestD = maxDist * maxDist;
    for (const r of this.runestones) {
      const d = (r.x - agent.x) ** 2 + (r.z - agent.z) ** 2;
      if (d < bestD) { bestD = d; best = r; }
    }
    for (const m of this.monoliths) {
      const d = (m.x - agent.x) ** 2 + (m.z - agent.z) ** 2;
      if (d < bestD) { bestD = d; best = m; }
    }
    for (const s of this.structures) {
      if (!s.built || s.type !== 'stone_circle') continue;
      const d = (s.x - agent.x) ** 2 + (s.z - agent.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = { x: s.x, z: s.z, y: s.y, kind: 'stone_circle', alive: true, amount: Infinity, max: Infinity, structureId: s.id, neutral: true };
      }
    }
    return best;
  }

  nearClanmates(agent, radius, excludeSelf = 1) {
    let count = 0;
    this.agentGrid.forEachNear(agent.x, agent.z, radius, (o) => {
      if (o === agent || o.dead || o.clan !== agent.clan) return;
      const d = (o.x - agent.x) ** 2 + (o.z - agent.z) ** 2;
      if (d < radius * radius) count++;
    });
    return Math.max(0, count - (excludeSelf ? 1 : 0));
  }

  craftEquipment(agent) {
    // Make the best tool the age allows, then consume materials and add a reward.
    const inv = agent.inv;
    let made = false;
    if (this.knows.has('forging') && inv.iron >= 2 && inv.wood >= 1 && (!agent.weapon || WEAPONS[agent.weapon].bonus < WEAPONS.sword.bonus)) {
      inv.iron -= 2; inv.wood -= 1; agent.weapon = 'sword'; agent.weaponPref.sword++; made = true;
      this.first('first_blade', () => this.log('First Iron Blade Forged', `${agent.name} hammers a red ingot into the first iron blade of the valley.`, 'iron', true));
      this.addReward(agent, 22, true);
    } else if (this.knows.has('forging') && inv.iron >= 2 && agent.armor < 1) {
      inv.iron -= 2; agent.armor = 1; made = true; this.addReward(agent, 10);
    } else if (this.knows.has('tools') && inv.wood >= 1 && inv.stone >= 1) {
      const choices = ['axe', 'spear', 'club'];
      const want = choices[Math.floor(this.rand() * choices.length)];
      if (!agent.weapon || WEAPONS[want].bonus > WEAPONS[agent.weapon].bonus) {
        inv.wood -= 1; inv.stone -= 1; agent.weapon = want; agent.weaponPref[want]++; made = true; this.addReward(agent, 4);
      }
    }
    if (this.knows.has('hunting') && inv.hide >= 1 && !agent.cloak) {
      inv.hide -= 1; agent.cloak = true; made = true; this.addReward(agent, 6);
    }
    if (made) agent.actionTimer = 0.2;
    return made;
  }

  completeStructure(s) {
    s.built = true; s.progress = 1; s.version++;
    const meta = STRUCTURES[s.type];
    const clan = this.clanMap[s.clan];
    if (s.type === 'corral') this.initCorral(s);
    this.first(`struct_${s.type}`, () => {
      this.log(meta.title, `${meta.text} (${clan.name})`, 'build', true);
      if (s.type === 'keep') this.log('Iron Crown Rising', 'Mortared stone now overlooks the valley. Whoever commands the keep commands the roads.', 'build', true);
    });
    if (s.type === 'campfire') {
      this.first('first_hearth', () => {
        this.firstHearthLogged = true;
        this.log('First Hearth Lit', `${clan.name} kindles the first hearth of the valley. Its light gathers the kin-band, keeps the dark at arm’s length, and marks the beginning of settled life.`, 'build', true);
      });
    }
    for (const a of this.agents) {
      if (a.dead || a.clan !== s.clan) continue;
      const d = (a.x - s.x) ** 2 + (a.z - s.z) ** 2;
      if (d < 144) this.addReward(a, 3.5);
    }
    if (s.type === 'shrine') {
      this.religion.rites += 3;
    }
    if (clan.leaderId) {
      const leader = this.agent(clan.leaderId);
      if (leader) this.addReward(leader, 10, true);
    }
  }

  wantedStructure(clanId) {
    const settlements = this.clanSettlements(clanId);
    const home = settlements[0];
    for (const settle of settlements) {
      const has = (t) => this.structures.some(s => s.clan === clanId && s.type === t && (s.holdId || null) === (settle.id || null));
      let type = null;
      if (settle.kind === 'wild') {
        if (this.knows.has('fire') && !has('campfire')) type = 'campfire';
        else if (this.knows.has('farming') && !has('farm')) type = 'farm';
        if (type) return { type, settlement: settle };
        continue;
      }
      if (this.knows.has('fire') && !has('campfire')) type = 'campfire';
      else if (this.knows.has('tools') && !has('workshop')) type = 'workshop';
      else if (this.knows.has('farming') && !has('farm')) type = 'farm';
      else if (this.knows.has('husbandry') && has('farm') && !has('corral')) type = 'corral';
      else if (this.knows.has('pottery') && !has('kiln')) type = 'kiln';
      else if (this.knows.has('smelting') && !has('forge')) type = 'forge';
      else if (this.knows.has('masonry') && !has('wall')) type = 'wall';
      else if (this.knows.has('faith') && this.knows.has('masonry') && !has('shrine')) type = 'shrine';
      else if (this.knows.has('forging') && this.knows.has('masonry') && has('wall') && has('shrine') && has('forge') && has('farm') && !has('keep')) type = 'keep';
      if (type) return { type, settlement: settle };
      if (settle === home) {
        if (this.clanKnowsInvention(clanId, 'mills') && !this.hasStructure(clanId, 'mill', true)) return { type: 'mill', settlement: settle };
        if (this.clanKnowsInvention(clanId, 'waterwheels') && !this.hasStructure(clanId, 'waterwheel', true)) return { type: 'waterwheel', settlement: settle };
        if (this.clanKnowsInvention(clanId, 'infirmaries') && !this.hasStructure(clanId, 'infirmary', true)) return { type: 'infirmary', settlement: settle };
        if (this.clanKnowsInvention(clanId, 'libraries') && !this.hasStructure(clanId, 'library', true)) return { type: 'library', settlement: settle };
      }
    }
    // Growth: once the core works stand, thriving clans raise extra farms for their growing numbers.
    const clan = this.clanMap[clanId];
    if (clan && (clan.pop || 0) >= 28 && this.knows.has('farming')) {
      for (const settle of this.clanSettlements(clanId)) {
        if (settle.kind === 'wild') continue;
        const farms = this.structures.filter(s => s.clan === clanId && s.type === 'farm' && (s.holdId || null) === (settle.id || null)).length;
        if (farms < 2) return { type: 'farm', settlement: settle };
      }
    }
    return null;
  }

  clanSettlements(clanId) {
    const clan = this.clanMap[clanId];
    if (!clan || clan.id === 'outlaw') return [];
    const out = [];
    const add = (x, z, id, kind) => {
      if (out.some(s => Math.hypot(s.x - x, s.z - z) < 1.5)) return;
      out.push({ x, z, id: id || null, kind: kind || 'seat' });
    };
    const homeSeat = (this.holdings || []).find(h => h.kind === 'seat' && Math.hypot(h.x - clan.center[0], h.z - clan.center[1]) < 2);
    add(clan.center[0], clan.center[1], homeSeat ? homeSeat.id : null, homeSeat ? homeSeat.kind : 'seat');
    const owned = (this.holdings || [])
      .filter(h => h.ownerClan === clanId && h.lordId && !h.crownDomain)
      .sort((a, b) => Math.hypot(a.x - clan.center[0], a.z - clan.center[1]) - Math.hypot(b.x - clan.center[0], b.z - clan.center[1]));
    for (const h of owned) add(h.x, h.z, h.id, h.kind);
    return out;
  }

  siteIsFree(x, z, radius, clanId) {
    if (Math.hypot(x, z) > WORLD_LIMIT - 1.5) return false;
    if (heightAt(x, z) < 0.5) return false;
    for (const s of this.structures) {
      if (Math.hypot(s.x - x, s.z - z) < radius + (STRUCTURES[s.type].radius || 2) + 0.25) return false;
    }
    for (const r of this.resources) {
      if (r.kind === 'tree' || r.kind === 'stone' || r.kind === 'iron' || r.kind === 'clay' || r.kind === 'runestone') {
        if (Math.hypot(r.x - x, r.z - z) < radius * 0.62) return false;
      }
    }
    for (const c of this.clans) {
      if (c.hidden || c.id === clanId) continue;
      if (Math.hypot(c.center[0] - x, c.center[1] - z) < radius + 3.5) return false;
    }
    return true;
  }

  pickSite(clan, type, settlement = null) {
    const radius = STRUCTURES[type].radius;
    const r = this.rand;
    const cx = settlement ? settlement.x : clan.center[0], cz = settlement ? settlement.z : clan.center[1];
    if (type === 'farm') {
      let best = null, bestScore = Infinity;
      for (let tries = 0; tries < 120; tries++) {
        const a = r() * 6.28, rad = 5 + r() * 17;
        const x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
        const gap = Math.abs(x - riverX(z));
        if (gap < 3.6 || !this.siteIsFree(x, z, radius, clan.id)) continue;
        const score = rad + gap * 0.5;
        if (score < bestScore) { bestScore = score; best = { x, z }; }
      }
      if (best) return best;
    }
    if (type === 'shrine') {
      let anchor = null, bestD = Infinity;
      const targets = this.monoliths.length ? [...this.monoliths, ...this.runestones] : this.runestones;
      for (const t of targets) {
        const d = (t.x - cx) ** 2 + (t.z - cz) ** 2;
        if (d < bestD) { bestD = d; anchor = t; }
      }
      if (anchor) {
        for (let tries = 0; tries < 40; tries++) {
          const a = r() * 6.28, rad = 3.4 + r() * 4.2;
          const x = anchor.x + Math.cos(a) * rad, z = anchor.z + Math.sin(a) * rad;
          if (this.siteIsFree(x, z, radius, clan.id)) return { x, z };
        }
      }
    }
    // ring search around the camp
    let fallback = null;
    for (let step = 0; step < 90; step++) {
      const ring = Math.floor(step / 10);
      const a = (step / 10) * Math.PI * 2 + r() * 0.6;
      const rad = 5.4 + ring * 2.2;
      const x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
      if (this.siteIsFree(x, z, radius, clan.id)) {
        if (type === 'campfire' && Math.hypot(x - cx, z - cz) < 6) return { x, z };
        if (!fallback || (type === 'wall' && Math.hypot(x - cx, z - cz) < 11)) fallback = { x, z };
        if (type !== 'wall') return { x, z };
      }
    }
    if (fallback) return fallback;
    for (let tries = 0; tries < 160; tries++) {
      const a = r() * 6.28, rad = 4 + r() * 20;
      const x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
      if (this.siteIsFree(x, z, radius, clan.id)) return { x, z };
    }
    for (let tries = 0; tries < 80; tries++) {
      const a = r() * 6.28, rad = 4 + r() * 14;
      const x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
      if (heightAt(x, z) > 0.35) return { x, z };
    }
    return { x: cx + 3, z: cz + 3 };
  }

  createSite(clan, type, settlement = null) {
    const meta = STRUCTURES[type];
    const spot = this.pickSite(clan, type, settlement);
    const s = {
      id: this.structureId++, type, clan: clan.id, x: spot.x, z: spot.z, y: groundHeight(spot.x, spot.z),
      holdId: settlement ? settlement.id : null,
      needs: { ...meta.needs }, have: Object.fromEntries(Object.keys(meta.needs).map(k => [k, 0])),
      built: false, progress: 0, version: 1, createdAt: this.time, workers: new Set(),
      near: null,
    };
    if (type === 'shrine') {
      const targets = this.monoliths.length ? [...this.monoliths, ...this.runestones] : this.runestones;
      let best = null, bd = 18 * 18;
      for (const t of targets) { const d = (t.x - s.x) ** 2 + (t.z - s.z) ** 2; if (d < bd) { bd = d; best = t; } }
      s.near = best;
    }
    this.structures.push(s);
    return s;
  }

  // ---------------------------------------------------------------------------
  // Agent helpers: senses, brain, drives
  // ---------------------------------------------------------------------------

  agent(id) { return this.agents.find(a => a.id === id); }
  clanOf(a) { return this.clanMap[a.clan]; }
  isHostile(a, b) {
    if (!b || b.dead || a === b) return false;
    if (a.clan === b.clan) return false;
    if (a.clan === 'outlaw' || b.clan === 'outlaw') return true;
    if (this.isTruceOfYears() && !this.warActiveBetween(a.clan, b.clan)) return false;
    const key = [a.clan, b.clan].sort().join('|');
    return this.feuds.has(key) || !!this.warActiveBetween(a.clan, b.clan);
  }
  setFeud(a, b, on, opts = {}) {
    const key = [a, b].sort().join('|');
    if (on) {
      const fresh = !this.feuds.has(key);
      if (fresh) this.feudUntil.set(key, this.time + 24 + this.rand() * 26);
      this.feuds.add(key);
      if (fresh && !opts.quiet && a !== 'outlaw' && b !== 'outlaw') {
        const ca = this.clanMap[a], cb = this.clanMap[b];
        if (ca && cb) {
          this.clanFeudsDeclared = (this.clanFeudsDeclared || 0) + 1;
          this.log('Clan Feud Declared', `The ${ca.name} and the ${cb.name} are locked in a declared feud. Old grievances harden into raids, and blood will be answered with blood until the quarrel cools.`, 'war', true);
        }
      }
    } else {
      this.feuds.delete(key);
      this.feudUntil.delete(key);
    }
  }
  updateFeuds() {
    if (!this.feudUntil.size) return;
    let ended = false;
    for (const [key, until] of [...this.feudUntil]) {
      if (this.time < until) continue;
      const [ca, cb] = key.split('|');
      this.setFeud(ca, cb, false);
      const c1 = this.clanMap[ca], c2 = this.clanMap[cb];
      if (c1 && c2 && !ended) {
        ended = true;
        this.log('Peace Is Sworn', `Bloodshed between the ${c1.name} and the ${c2.name} cools at last. Wounds are bound, grain is shared, and for a season the paths are quiet.`, 'duel', false);
      }
    }
  }

  noteBorderIncident(aClan, bClan, amount = 0.12) {
    if (!aClan || !bClan || aClan === bClan || aClan === 'outlaw' || bClan === 'outlaw') return;
    const key = [aClan, bClan].sort().join('|');
    this.diplomacyTension.set(key, clamp((this.diplomacyTension.get(key) || 0) + amount, 0, 1.2));
  }

  clanTerritoryPoints(clan) {
    const pts = [{ x: clan.center[0], z: clan.center[1] }];
    for (const h of this.holdings || []) if (h.ownerClan === clan.id) pts.push({ x: h.x, z: h.z });
    for (const s of this.structures || []) if (s.built && s.clan === clan.id) pts.push({ x: s.x, z: s.z });
    return pts;
  }

  clanNeutralPresence(clanId) {
    let n = 0;
    const r = NEUTRAL_BUFFER_RADIUS + 8;
    for (const a of this.agents) {
      if (a.dead || a.clan !== clanId) continue;
      if (Math.hypot(a.x - NEUTRAL_CENTER.x, a.z - NEUTRAL_CENTER.z) <= r) n++;
    }
    return n;
  }

  diplomacyMetrics(a, b) {
    if (!a || !b) return null;
    const key = [a.id, b.id].sort().join('|');
    const relation = this.relationOf(a.id, b.id);
    const feud = this.feuds.has(key);
    const pact = this.hasTradePact(a.id, b.id);
    const ptsA = this.clanTerritoryPoints(a), ptsB = this.clanTerritoryPoints(b);
    let minD = WORLD_RADIUS * 2;
    for (const p of ptsA) for (const q of ptsB) {
      const d = Math.hypot(p.x - q.x, p.z - q.z);
      if (d < minD) minD = d;
    }
    const borderProx = clamp01(1 - minD / 120);
    const neutralA = this.clanNeutralPresence(a.id), neutralB = this.clanNeutralPresence(b.id);
    const neutralContest = clamp01(Math.min(neutralA / 3, neutralB / 3));
    const tension = this.diplomacyTension.get(key) || 0;
    const doctrineClash = !!(a.doctrine && b.doctrine && a.doctrine !== b.doctrine);
    const borderFriction = clamp01(borderProx * 0.4 + neutralContest * 0.25 + (feud ? 0.65 : 0) + (doctrineClash ? 0.18 : 0) + tension);
    const bookA = this.tradeBook.get(a.id), bookB = this.tradeBook.get(b.id);
    let deficitOverlap = 0, totalNeed = 0;
    if (bookA && bookB) {
      for (const g of TRADE_GOODS) {
        const da = bookA.deficit?.[g] || 0, db = bookB.deficit?.[g] || 0;
        const na = bookA.need?.[g] || 1, nb = bookB.need?.[g] || 1;
        deficitOverlap += Math.min(da, db);
        totalNeed += Math.max(1, na, nb);
      }
    }
    const sharedScarcity = clamp01((deficitOverlap / Math.max(1, totalNeed)) * 1.6);
    const resourceCompetition = clamp01(sharedScarcity + neutralContest * 0.2);
    const activeWar = this.warActiveBetween(a.id, b.id);
    const warMem = this.warMemoryFor(a.id, b.id);
    const rememberedTruce = !!(warMem.remembered && warMem.truceUntil > this.time);
    const grudge = warMem.remembered ? Math.min(6, warMem.grudges || 0) : 0;
    const marriageTies = this.activeMarriagesBetween(a.id, b.id).length;
    const marriageBonus = marriageTies ? Math.min(34, 14 + marriageTies * 8) : 0;
    let score = 50 + (relation - 50) * 0.4 + (pact ? 28 : 0) + marriageBonus - (feud ? 45 : 0) - (activeWar ? 42 : 0) - grudge * 4 + (rememberedTruce ? 5 : 0) - borderFriction * 24 - resourceCompetition * 20;
    if (this.isTruceOfYears()) score += 6;
    score = clamp(score, 0, 100);
    const stance = score >= 68 ? 'Allied' : score <= 34 ? 'Hostile' : 'Neutral';
    const notes = [];
    if (activeWar) notes.push('At war for land');
    if (marriageTies) notes.push('Marriage tie');
    if (rememberedTruce) notes.push('Truce remembered');
    else if (grudge >= 1) notes.push('Old grudge');
    if (feud) notes.push('Active feud');
    if (pact) notes.push('Trade pact');
    if (doctrineClash) notes.push('Doctrine clash');
    if (borderFriction > 0.24) notes.push('Border friction');
    if (resourceCompetition > 0.24) notes.push('Resource rivalry');
    if (!notes.length) notes.push('Quiet frontier');
    return {
      key, a: a.id, b: b.id, aName: a.name, bName: b.name, aTint: a.tint, bTint: b.tint,
      stance, score: Math.round(score), relation: Math.round(relation),
      borderFriction: Math.round(borderFriction * 100), resourceCompetition: Math.round(resourceCompetition * 100),
      feud, pact, war: !!activeWar, truceRemembered: rememberedTruce, grudge,
      marriageTies, marriageBonus,
      borderDistance: Math.round(minD), note: notes.join(' · '),
    };
  }

  diplomacyReport() {
    const clans = this.clans.filter(c => c.id !== 'outlaw' && !c.hidden && c.pop > 0);
    const pairs = [];
    for (let i = 0; i < clans.length; i++) for (let j = i + 1; j < clans.length; j++) {
      const m = this.diplomacyMetrics(clans[i], clans[j]);
      if (m) pairs.push(m);
    }
    const marriages = (this.marriages || []).filter(m => m.active).map(m => {
      const fest = (this.festivals || []).find(f => f.active && f.kind === 'wedding' && f.marriageId === m.id);
      const ca = this.clanMap[m.aClan], cb = this.clanMap[m.bClan];
      return {
        id: m.id, a: m.a, b: m.b, aName: m.aName, bName: m.bName,
        aClan: m.aClan, bClan: m.bClan,
        aClanName: ca ? ca.name : (m.aClanName || m.aClan),
        bClanName: cb ? cb.name : (m.bClanName || m.bClan),
        aTint: ca ? ca.tint : '#c9a25c', bTint: cb ? cb.tint : '#c9a25c',
        since: m.at, weddingNow: !!fest,
      };
    });
    return {
      truce: this.isTruceOfYears(),
      day: this.day,
      truceDaysLeft: this.isTruceOfYears() ? Math.max(0, TRUCE_DAYS - this.day + 1) : 0,
      marriages,
      pairs,
    };
  }

  // ---------------------------------------------------------------------------
  // Marriages, weddings and house alliances
  // ---------------------------------------------------------------------------

  marriageStatus(agent) {
    if (!agent || agent.dead) return null;
    const clan = this.clanMap[agent.clan];
    if (!clan || clan.id === 'outlaw' || clan.hidden) return null;
    if (this.kingId === agent.id) return 'highKing';
    if (clan.leaderId === agent.id) return 'chief';
    if (this.holdings && this.holdings.some(h => h.lordId === agent.id)) return 'lord';
    if (this.kingHeirId === agent.id) return 'crownHeir';
    if (this.clans.some(c => c.heirId === agent.id)) return 'heir';
    if (clan.regentId === agent.id || this.kingRegentId === agent.id) return 'regent';
    return null;
  }

  marriageRank(agent) {
    const st = this.marriageStatus(agent);
    if (!st) return 0;
    if (st === 'highKing') return 5;
    if (st === 'chief') return 4;
    if (st === 'lord') return 3;
    if (st === 'crownHeir') return 2.5;
    if (st === 'heir') return 2;
    return 1.5;
  }

  isUnmarried(agent) {
    if (!agent || agent.dead) return false;
    if (agent.spouseId) {
      const s = this.agent(agent.spouseId);
      if (s && !s.dead) return false;
    }
    return !(this.marriages || []).some(m => m.active && (m.a === agent.id || m.b === agent.id));
  }

  marriageEligible(agent) {
    if (!agent || agent.dead || agent.exiled || agent.age < 16) return false;
    if (agent.clan === 'outlaw') return false;
    const clan = this.clanMap[agent.clan];
    if (!clan || clan.hidden) return false;
    if (!this.marriageStatus(agent)) return false;
    if (!this.isUnmarried(agent)) return false;
    if (agent.warbandId || agent.mootId || agent.festivalId || agent.missionary || agent.order) return false;
    return true;
  }

  closeKin(a, b) {
    if (!a || !b || a.id === b.id) return true;
    const ap = a.parents || [], bp = b.parents || [];
    if (ap.includes(b.id) || bp.includes(a.id)) return true;
    for (const p of ap) if (bp.includes(p)) return true;
    return false;
  }

  weddingSitesFor(a, b) {
    const houses = new Set([a.clan, b.clan]);
    return (this.structures || []).filter(s => s.built && !s.destroyed && !s.neutral && (s.type === 'shrine' || s.type === 'keep') && (houses.has(s.clan) || s.royal || s.clan === 'crown'));
  }

  activeMarriagesBetween(a, b) {
    if (!a || !b || a === b) return [];
    const key = [a, b].sort().join('|');
    return (this.marriages || []).filter(m => m.active && [m.aClan, m.bClan].sort().join('|') === key);
  }

  hasMarriageTie(a, b) {
    if (!a || !b || a === b) return false;
    const key = [a, b].sort().join('|');
    return (this.marriages || []).some(m => m.active && [m.aClan, m.bClan].sort().join('|') === key);
  }

  activeMarriageOf(agent) {
    if (!agent) return null;
    return (this.marriages || []).find(m => m.active && (m.a === agent.id || m.b === agent.id)) || null;
  }

  spouseOf(agent) {
    if (!agent || !agent.spouseId) return null;
    const s = this.agent(agent.spouseId);
    return s && !s.dead ? s : null;
  }

  endMarriage(m, reason = 'ended', endedBy = null) {
    if (!m || !m.active) return;
    m.active = false; m.endedAt = this.time; m.endReason = reason; m.endedBy = endedBy;
    const partners = [this.agent(m.a), this.agent(m.b)];
    for (const p of partners) {
      if (!p) continue;
      if (p.marriageId === m.id || p.spouseId === m.a || p.spouseId === m.b) {
        p.spouseId = null; p.marriageId = null;
        if (!p.dead && !p.exiled) { p.widowedAt = this.time; p.courtCd = 18 + this.rand() * 14; }
      }
    }
    if (m.festivalId && this.festivals) {
      const fest = this.festivals.find(f => f.id === m.festivalId && f.active);
      if (fest) this.endFestival(fest);
    }
    if (reason === 'death') {
      const dead = endedBy ? this.agent(endedBy) : null;
      const survivor = partners.find(p => p && p.id !== endedBy);
      if (dead && survivor) {
        const ca = this.clanMap[m.aClan], cb = this.clanMap[m.bClan];
        const houses = `${ca ? ca.name : m.aClan} and the ${cb ? cb.name : m.bClan}`;
        this.log('A Marriage Ends', `${dead.name} is dead, and the marriage tie between the ${houses} ends. ${survivor.name} is left widowed.`, 'succession', false);
      }
    }
  }

  endMarriagesWith(agent, reason = 'death') {
    if (!agent) return;
    for (const m of [...(this.marriages || [])]) {
      if (m.active && (m.a === agent.id || m.b === agent.id)) this.endMarriage(m, reason, agent.id);
    }
  }

  updateMarriages(dt) {
    if (!this.marriages) return;
    for (const a of this.agents) {
      if (a.dead) continue;
      if (a.courtCd > 0) a.courtCd = Math.max(0, a.courtCd - dt);
      if (a.spouseId) {
        const s = this.agent(a.spouseId);
        if (!s || s.dead || a.clan === 'outlaw' || s.clan === 'outlaw') {
          const m = this.marriages.find(x => x.active && (x.a === a.id || x.b === a.id));
          if (m) this.endMarriage(m, s && s.dead ? 'death' : 'ended', s && s.dead ? s.id : null);
          else { a.spouseId = null; a.marriageId = null; }
        }
      }
    }
    // A marriage tie keeps trade roads open and can bring children of both houses.
    for (const m of this.marriages) {
      if (!m.active) continue;
      const key = [m.aClan, m.bClan].sort().join('|');
      const p = this.tradePacts.get(key);
      if (!p) this.tradePacts.set(key, { since: this.time, until: this.time + PACTS_DURATION });
      else if (p.until < this.time + PACTS_DURATION * 0.75) p.until = this.time + PACTS_DURATION;
      if (m.nextChildAt == null) m.nextChildAt = this.time + 25 + this.rand() * 25;
      if (this.time >= m.nextChildAt) {
        m.nextChildAt = this.time + 40 + this.rand() * 35;
        const a = this.agent(m.a), b = this.agent(m.b);
        if (a && b && !a.dead && !b.dead && a.sex !== b.sex) {
          const mother = a.sex === 'f' ? a : b, father = a.sex === 'f' ? b : a;
          if (mother.spouseId === father.id) this.tryBirth(mother, father);
        }
      }
    }
    this.marriageCheckT -= dt;
    if (this.marriageCheckT <= 0) {
      this.marriageCheckT = 6 + this.rand() * 4;
      this.tryCourtMatches();
    }
  }

  tryCourtMatches() {
    const eligible = this.agents.filter(a => this.marriageEligible(a) && (a.courtCd || 0) <= 0);
    if (eligible.length < 2) return;
    const siteHouses = new Set();
    let royalSite = false;
    for (const s of this.structures) {
      if (!s.built || s.destroyed || s.neutral || (s.type !== 'shrine' && s.type !== 'keep')) continue;
      if (s.royal || s.clan === 'crown') royalSite = true;
      else siteHouses.add(s.clan);
    }
    if (!royalSite && siteHouses.size === 0) return;
    const hasSite = (ca, cb) => royalSite || siteHouses.has(ca) || siteHouses.has(cb);
    const pairs = [];
    for (let i = 0; i < eligible.length; i++) {
      const A = eligible[i];
      for (let j = i + 1; j < eligible.length; j++) {
        const B = eligible[j];
        if (A.sex === B.sex || A.clan === B.clan) continue;
        if (A.spouseId || B.spouseId) continue;
        if (this.warActiveBetween(A.clan, B.clan)) continue;
        if (this.closeKin(A, B)) continue;
        if (!hasSite(A.clan, B.clan)) continue;
        const rel = this.relationOf(A.clan, B.clan);
        const ties = this.activeMarriagesBetween(A.clan, B.clan).length;
        const feud = this.feuds.has([A.clan, B.clan].sort().join('|'));
        const score = (this.marriageRank(A) + this.marriageRank(B)) * 8 + rel * 0.35 + this.rand() * 35 - ties * 9 - (feud ? 8 : 0);
        pairs.push({ A, B, score });
      }
    }
    if (pairs.length) {
      pairs.sort((x, y) => y.score - x.score);
      const used = new Set();
      const clanPairs = new Set();
      let weddings = 0;
      for (const p of pairs) {
        if (weddings >= 2) break;
        if (used.has(p.A.id) || used.has(p.B.id)) continue;
        const cp = [p.A.clan, p.B.clan].sort().join('|');
        if (clanPairs.has(cp)) continue;
        if (this.holdWedding(p.A, p.B)) { used.add(p.A.id); used.add(p.B.id); clanPairs.add(cp); weddings++; }
      }
    }
    for (const a of eligible) {
      if (a.spouseId || this.activeMarriageOf(a)) continue;
      if ((a.courtCd || 0) <= 0) a.courtCd = 8 + this.rand() * 12;
    }
  }

  holdWedding(a, b) {
    if (!a || !b || a.dead || b.dead || a.sex === b.sex || a.clan === b.clan) return null;
    if (!this.isUnmarried(a) || !this.isUnmarried(b)) return null;
    if (this.warActiveBetween(a.clan, b.clan)) return null;
    const sites = this.weddingSitesFor(a, b);
    if (!sites.length) return null;
    const site = sites[Math.floor(this.rand() * sites.length) % sites.length];
    const ca = this.clanMap[a.clan], cb = this.clanMap[b.clan];
    if (!ca || !cb || ca.id === 'outlaw' || cb.id === 'outlaw') return null;
    if ((ca.pop || 0) <= 0 || (cb.pop || 0) <= 0) return null;
    const m = {
      id: ++this.marriageSeq, a: a.id, b: b.id, aName: a.name, bName: b.name,
      aClan: a.clan, bClan: b.clan, aClanName: ca.name, bClanName: cb.name,
      aRank: this.marriageStatus(a), bRank: this.marriageStatus(b),
      at: this.time, siteId: site.id, siteType: site.type, siteName: STRUCTURES[site.type]?.name || 'the holy ground',
      active: true, festivalId: null, nextChildAt: this.time + 25 + this.rand() * 25,
      endedAt: 0, endReason: null, endedBy: null,
    };
    this.marriages.push(m);
    a.spouseId = b.id; b.spouseId = a.id;
    a.marriageId = m.id; b.marriageId = m.id;
    a.marriedAt = b.marriedAt = this.time;
    a.widowedAt = b.widowedAt = 0;
    a.courtCd = b.courtCd = 0;
    this.adjustRelation(a.clan, b.clan, 18);
    this.formTradePact(a.clan, b.clan, { silent: true });
    this.setFeud(a.clan, b.clan, false, { quiet: true });
    const fest = this.startWeddingFestival(m, a, b, site);
    m.festivalId = fest ? fest.id : null;
    const hostClan = this.clanMap[fest?.clan] || ca;
    const royal = m.aRank === 'highKing' || m.bRank === 'highKing' || m.aRank === 'chief' || m.bRank === 'chief' || m.aRank === 'lord' || m.bRank === 'lord';
    const first = this.first('first_wedding', () => this.log('The First Wedding',
      `${a.name} of the ${ca.name} and ${b.name} of the ${cb.name} are wed at the ${m.siteName} of the ${hostClan.name}. Drums beat and both houses feast together. Their marriage binds the ${ca.name} and the ${cb.name} in alliance: old quarrels are set aside, trade roads open between them, and neither house may take up arms against the other while the bond stands.`,
      'politics', true));
    if (!first) {
      const sitePhrase = site.type === 'shrine' ? `at the ${m.siteName} before the standing stones` : `in the hall of the ${m.siteName}`;
      this.log(royal ? 'A Noble Marriage' : 'A Wedding Is Held',
        `${a.name} of the ${ca.name} and ${b.name} of the ${cb.name} are wed ${sitePhrase}. Feasting follows, and the marriage tie binds their houses in alliance — trade opens between them and war is laid aside while the bond holds.`,
        'politics', royal);
    }
    return m;
  }

  startWeddingFestival(m, a, b, site) {
    if (!site) return null;
    const id = ++this.festivalSeq;
    const L = FESTIVAL_LAYOUT;
    const participants = [];
    const coupleSlots = [
      { a, role: a.sex === 'f' ? 'bride' : 'groom', angle: 0.35, radius: 1.05 },
      { a: b, role: b.sex === 'f' ? 'bride' : 'groom', angle: 0.35 + Math.PI, radius: 1.05 },
    ];
    for (const cs of coupleSlots) {
      participants.push({
        id: cs.a.id, role: cs.role,
        slotX: clamp(site.x + Math.cos(cs.angle) * cs.radius, -WORLD_LIMIT, WORLD_LIMIT),
        slotZ: clamp(site.z + Math.sin(cs.angle) * cs.radius, -WORLD_LIMIT, WORLD_LIMIT),
      });
    }
    const used = new Set([a.id, b.id]);
    const pool = this.agents.filter(x =>
      !x.dead && (x.clan === m.aClan || x.clan === m.bClan) && !used.has(x.id) && x.age >= 16 &&
      !x.warbandId && !x.mootId && !x.festivalId && !x.missionary && !x.order && x.clanRole !== 'herder'
    ).sort((x, y) => (Math.hypot(x.x - site.x, x.z - site.z) - Math.hypot(y.x - site.x, y.z - site.z)) || (x.id - y.id));
    const slotSpecs = [];
    for (let i = 0; i < 2 && slotSpecs.length < pool.length; i++) slotSpecs.push({ role: 'drummer', angle: L.drumAngles[i], radius: L.drumAgentRadius });
    for (let i = 0; i < 4 && slotSpecs.length < pool.length; i++) slotSpecs.push({ role: 'dancer', angle: L.dancerAngles[i], radius: L.dancerRadius });
    for (let i = 0; i < 2 && slotSpecs.length < pool.length; i++) slotSpecs.push({ role: 'feaster', angle: L.feasterAngles[i], radius: L.feasterRadius });
    for (let i = 0; i < slotSpecs.length; i++) {
      const sp = slotSpecs[i], x = pool[i];
      participants.push({
        id: x.id, role: sp.role,
        slotX: clamp(site.x + Math.cos(sp.angle) * sp.radius, -WORLD_LIMIT, WORLD_LIMIT),
        slotZ: clamp(site.z + Math.sin(sp.angle) * sp.radius, -WORLD_LIMIT, WORLD_LIMIT),
      });
    }
    const hostClan = (site.clan === m.aClan || site.clan === m.bClan) ? site.clan : m.aClan;
    const fest = {
      id, active: true, kind: 'wedding', marriageId: m.id, couple: [a.id, b.id], clans: [m.aClan, m.bClan],
      clan: hostClan, doctrine: null, doctrineName: '', cultName: '',
      shrineId: site.id, siteType: site.type, x: site.x, z: site.z,
      name: `Wedding of ${a.name} & ${b.name}`, seasonIndex: this.seasonIndex,
      startedAt: this.time, endsAt: this.time + 18, participants,
    };
    for (const p of participants) {
      const x = this.agent(p.id);
      if (!x) continue;
      x.festivalId = id; x.festivalRole = p.role;
      x.action = 'socialize'; x.lastChoice = BRAIN_ACTIONS.indexOf('socialize');
      x.target = null; x.targetKey = null; x.targetPoint = null;
      x.working = 0; x.thinkTimer = 999; x.sprinting = false; x.moving = false; x.walkSpeed = 0;
      // Travel to the shrine or keep for the ceremony and feast.
      x.x = p.slotX; x.z = p.slotZ; x.y = groundHeight(x.x, x.z);
    }
    this.festivals.push(fest);
    this.religion.festivals = (this.religion.festivals || 0) + 1;
    return fest;
  }

  nearestHostile(agent, maxDist) {
    const sanctuaryLaw = this.hasLaw('shrine_sanctuary');
    if (sanctuaryLaw && this.inSanctuary(agent)) return null;
    let best = null, bestAdult = null, bestD = maxDist * maxDist, bestAD = maxDist * maxDist;
    this.agentGrid.forEachNear(agent.x, agent.z, maxDist, (o) => {
      if (o.dead || o === agent) return;
      if (sanctuaryLaw && this.inSanctuary(o)) return;
      if (!this.isHostile(agent, o) && !(o.action === 'attack' && o.target === agent)) return;
      const d = (o.x - agent.x) ** 2 + (o.z - agent.z) ** 2;
      if (d < bestD) { bestD = d; best = o; }
      if (o.age >= 15 && d < bestAD) { bestAD = d; bestAdult = o; }
    });
    return bestAdult || best;
  }

  nearestAnimal(agent, maxDist) {
    return this.animalGrid.nearest(agent.x, agent.z, maxDist, an => an.alive);
  }

  nearestClanmate(agent, maxDist, preferMate = false) {
    return this.agentGrid.nearest(agent.x, agent.z, maxDist, (o) => {
      if (o.dead || o === agent || o.clan !== agent.clan) return false;
      if (preferMate) {
        if (o.sex === agent.sex || o.age < 16 || agent.age < 16 || o.mateCd > 0 || agent.mateCd > 0) return false;
      }
      return true;
    });
  }

  nearestHarvestable(x, z, maxDist = 3) {
    const harvest = { tree: 1, stone: 1, iron: 1, clay: 1, berry: 1, grain: 1 };
    return this.resourceGrid.nearest(x, z, maxDist, r => harvest[r.kind] && r.alive && r.amount > 0.05);
  }

  nearestUnbuiltSite(x, z, maxDist = 6) {
    let best = null, bestD = maxDist * maxDist;
    for (const s of this.structures) {
      if (s.built) continue;
      const d = (s.x - x) ** 2 + (s.z - z) ** 2;
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }

  // ---------------------------------------------------------------------------
  // Player orders layered over the autonomous minds
  // ---------------------------------------------------------------------------

  clearOrder(agent) {
    agent.order = null;
    agent.target = null; agent.targetKey = null; agent.targetPoint = null;
    agent.action = 'idle';
    agent.lastChoice = -1;
    agent.sprinting = false;
    agent.thinkTimer = 0.05 + this.rand() * 0.15;
  }

  applyOrderStep(agent) {
    const o = agent.order;
    if (!o) return false;
    if (agent.dead) { agent.order = null; return false; }
    if (o.expiresAt && this.time > o.expiresAt) { this.clearOrder(agent); return false; }
    if (o.type === 'move') {
      const d = Math.hypot(agent.x - o.x, agent.z - o.z);
      if (d < 0.7) { this.clearOrder(agent); return false; }
      agent.action = 'move'; agent.target = null; agent.targetKey = null;
      agent.targetPoint = { x: o.x, z: o.z };
      agent.lastChoice = -1;
      agent.thinkTimer = 0.6;
      return true;
    }
    if (o.type === 'gather') {
      if (o.targetKind === 'animal') {
        const an = this.animals.find(x => x.id === o.targetId);
        if (!an || !an.alive) { this.clearOrder(agent); return false; }
        agent.action = 'gather'; agent.target = an; agent.targetKey = 'animal'; agent.targetPoint = null;
        agent.lastChoice = BRAIN_ACTIONS.indexOf('gather');
        agent.thinkTimer = 0.55;
        return true;
      }
      const node = this.resources.find(r => r.id === o.targetId);
      if (!node || !node.alive || node.amount <= 0.03 || node.kind === 'runestone') { this.clearOrder(agent); return false; }
      agent.target = node; agent.targetKey = 'resource'; agent.targetPoint = null;
      agent.action = (node.kind === 'berry' || node.kind === 'grain') ? 'forage' : 'gather';
      agent.lastChoice = BRAIN_ACTIONS.indexOf(agent.action);
      agent.thinkTimer = 0.55;
      return true;
    }
    if (o.type === 'build') {
      const site = this.structures.find(s => s.id === o.targetId && !s.built);
      if (!site) { this.clearOrder(agent); return false; }
      const missing = Object.keys(site.needs || {}).filter(k => (site.have[k] || 0) < site.needs[k] - 0.001);
      let gatherKey = null;
      for (const k of missing) {
        const goal = Math.min(site.needs[k] - site.have[k], 1.5);
        if ((agent.inv[k] || 0) < goal - 0.001) { gatherKey = k; break; }
      }
      if (gatherKey) {
        const nodeKind = { wood: 'tree', stone: 'stone', iron: 'iron', clay: 'clay' }[gatherKey];
        const node = nodeKind ? this.canSeeNearest(agent, nodeKind, 70) : null;
        if (node) {
          agent.action = 'gather'; agent.target = node; agent.targetKey = 'resource'; agent.targetPoint = null;
          agent.lastChoice = BRAIN_ACTIONS.indexOf('gather');
          agent.thinkTimer = 0.55;
          return true;
        }
        this.clearOrder(agent);
        return false;
      }
      agent.action = 'build'; agent.target = site; agent.targetKey = 'structure'; agent.targetPoint = null;
      agent.lastChoice = BRAIN_ACTIONS.indexOf('build');
      agent.thinkTimer = 0.55;
      return true;
    }
    if (o.type === 'attack') {
      let target = null;
      if (o.targetKind === 'agent') {
        target = this.agent(o.targetId);
        if (!target || target.dead) { this.clearOrder(agent); return false; }
      } else if (o.targetKind === 'animal') {
        target = this.animals.find(an => an.id === o.targetId);
        if (!target || !target.alive) { this.clearOrder(agent); return false; }
      }
      if (target) {
        agent.action = 'attack'; agent.target = target; agent.targetKey = o.targetKind; agent.targetPoint = null;
        agent.lastChoice = BRAIN_ACTIONS.indexOf('attack');
        agent.thinkTimer = 0.55;
        return true;
      }
      const foe = this.nearestHostile(agent, 8);
      if (foe) {
        agent.action = 'attack'; agent.target = foe; agent.targetKey = 'agent'; agent.targetPoint = null;
        agent.lastChoice = BRAIN_ACTIONS.indexOf('attack');
        agent.thinkTimer = 0.5;
        return true;
      }
      const d = Math.hypot(agent.x - o.x, agent.z - o.z);
      if (d < 0.75) { this.clearOrder(agent); return false; }
      agent.action = 'move'; agent.target = null; agent.targetKey = null; agent.targetPoint = { x: o.x, z: o.z };
      agent.lastChoice = -1;
      agent.thinkTimer = 0.55;
      return true;
    }
    this.clearOrder(agent);
    return false;
  }

  formationSlots(n, fx, fz, cx, cz) {
    if (n <= 1) return [this.clampWorld(cx, cz)];
    const cols = Math.ceil(Math.sqrt(n));
    const rows = Math.ceil(n / cols);
    const spacing = 1.15;
    const rx = -fz, rz = fx;
    const out = [];
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / cols), c = i % cols;
      const lateral = (c - (cols - 1) / 2) * spacing;
      const depth = ((rows - 1) / 2 - r) * spacing;
      out.push(this.clampWorld(cx + rx * lateral + fx * depth, cz + rz * lateral + fz * depth));
    }
    return out;
  }

  commandUnits(ids, type, data = {}) {
    const now = this.time;
    const plainIds = [];
    const wbSeen = new Set();
    let wbCount = 0, wbOk = false, wbMsg = '';
    for (const id of ids || []) {
      const a = this.agent(id);
      if (!a || a.dead) continue;
      if (a.warbandId) {
        const wb = this.getWarband(a.warbandId);
        if (wb) {
          if (!wbSeen.has(wb.id)) {
            wbSeen.add(wb.id);
            let handled = false;
            if (type === 'move' && data.x != null && data.z != null) {
              wb.playerControlled = true; wb.state = 'steered'; wb.steerX = data.x; wb.steerZ = data.z;
              wb.targetStructureId = null; wb.targetClan = null; wb.targetAgentId = null; wb.ram = null; wb.siegeCamp = null;
              handled = true;
            } else if (type === 'stop') {
              wb.playerControlled = true; wb.state = 'holding';
              wb.targetStructureId = null; wb.targetClan = null; wb.targetAgentId = null;
              wb.steerX = null; wb.steerZ = null; wb.ram = null; wb.siegeCamp = null;
              handled = true;
            } else if (type === 'attack') {
              if (data.targetKind === 'structure') {
                const res = this.commandWarbandSiege(wb.id, data.targetId);
                if (res.ok) handled = true; else wbMsg = res.msg;
              } else if (data.targetKind === 'agent') {
                const ta = this.agent(data.targetId);
                if (ta && !ta.dead) {
                  wb.playerControlled = true; wb.targetAgentId = data.targetId;
                  wb.targetStructureId = null; wb.targetClan = null; wb.steerX = null; wb.steerZ = null;
                  wb.ram = null; wb.siegeCamp = null;
                  if (wb.state !== 'muster') wb.state = 'march';
                  if (ta.clan !== wb.clan && ta.clan !== 'outlaw') this.setFeud(wb.clan, ta.clan, true);
                  handled = true;
                }
              } else if (data.x != null && data.z != null) {
                wb.playerControlled = true; wb.state = 'steered'; wb.steerX = data.x; wb.steerZ = data.z;
                wb.targetStructureId = null; wb.targetClan = null; wb.targetAgentId = null; wb.ram = null; wb.siegeCamp = null;
                handled = true;
              }
            }
            if (handled) { wbOk = true; wbCount += wb.members.length; }
          }
          continue;
        }
      }
      plainIds.push(a.id);
    }
    if (!plainIds.length) {
      if (wbOk) return { ok: true, count: wbCount };
      if (wbSeen.size) return { ok: false, count: 0, msg: wbMsg || 'The warband cannot obey that order' };
      return { ok: false, count: 0 };
    }
    const agents = [];
    const seen = new Set();
    for (const id of plainIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const a = this.agent(id);
      if (a && !a.dead) agents.push(a);
    }
    if (!agents.length) return { ok: false, count: 0 };
    if (type === 'stop') {
      for (const a of agents) {
        a.order = null; a.target = null; a.targetKey = null; a.targetPoint = null;
        a.action = 'idle'; a.sprinting = false; a.thinkTimer = 0.04;
      }
      return { ok: true, count: agents.length };
    }
    if (type === 'move') {
      if (data.x == null || data.z == null) return { ok: false, count: 0 };
      const sorted = agents.slice().sort((a, b) => ((b.weapon ? 1 : 0) - (a.weapon ? 1 : 0)) || (b.genome.muscle - a.genome.muscle));
      let cx = 0, cz = 0;
      for (const a of sorted) { cx += a.x; cz += a.z; }
      cx /= sorted.length; cz /= sorted.length;
      let fx = data.x - cx, fz = data.z - cz;
      const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
      const slots = this.formationSlots(sorted.length, fx, fz, data.x, data.z);
      sorted.forEach((a, i) => {
        const p = slots[i];
        a.order = { type: 'move', x: p.x, z: p.z, issuedAt: now, expiresAt: now + 65, formation: i };
        a.action = 'move'; a.target = null; a.targetKey = null; a.targetPoint = { x: p.x, z: p.z };
        a.thinkTimer = Math.min(a.thinkTimer, 0.05);
      });
      return { ok: true, count: sorted.length };
    }
    if (type === 'attack') {
      if (data.targetKind === 'structure') {
        const st = this.structures.find(s => s.id === data.targetId && s.built);
        if (!st) return { ok: false, count: 0 };
        data = { x: st.x, z: st.z };
      }
      if (data.targetKind === 'agent' || data.targetKind === 'animal') {
        const target = data.targetKind === 'agent' ? this.agent(data.targetId) : this.animals.find(an => an.id === data.targetId);
        if (!target || target.dead || (data.targetKind === 'animal' && !target.alive)) return { ok: false, count: 0 };
        agents.forEach(a => {
          a.order = { type: 'attack', targetKind: data.targetKind, targetId: data.targetId, issuedAt: now, expiresAt: now + 65 };
          a.action = 'attack'; a.target = target; a.targetKey = data.targetKind; a.targetPoint = null;
          a.thinkTimer = Math.min(a.thinkTimer, 0.05);
        });
        return { ok: true, count: agents.length };
      }
      if (data.x == null || data.z == null) return { ok: false, count: 0 };
      const sorted = agents.slice().sort((a, b) => ((b.weapon ? 1 : 0) - (a.weapon ? 1 : 0)) || (b.genome.muscle - a.genome.muscle));
      let cx = 0, cz = 0;
      for (const a of sorted) { cx += a.x; cz += a.z; }
      cx /= sorted.length; cz /= sorted.length;
      let fx = data.x - cx, fz = data.z - cz;
      const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
      const slots = this.formationSlots(sorted.length, fx, fz, data.x, data.z);
      sorted.forEach((a, i) => {
        const p = slots[i];
        a.order = { type: 'attack', targetKind: null, x: p.x, z: p.z, issuedAt: now, expiresAt: now + 70, formation: i };
        a.action = 'move'; a.target = null; a.targetKey = null; a.targetPoint = { x: p.x, z: p.z };
        a.thinkTimer = Math.min(a.thinkTimer, 0.05);
      });
      return { ok: true, count: sorted.length };
    }
    if (type === 'gather') {
      let target = null;
      if (data.targetKind === 'resource') target = this.resources.find(r => r.id === data.targetId && r.alive && r.amount > 0.05 && r.kind !== 'runestone');
      else if (data.targetKind === 'animal') target = this.animals.find(an => an.id === data.targetId && an.alive);
      else if (data.x != null && data.z != null) target = this.nearestHarvestable(data.x, data.z, data.radius || 3.2);
      if (!target) return { ok: false, count: 0 };
      const kind = target.kind === 'animal' ? 'animal' : 'resource';
      agents.forEach(a => {
        a.order = { type: 'gather', targetKind: kind, targetId: target.id, issuedAt: now, expiresAt: now + 110 };
        a.target = target; a.targetKey = kind; a.targetPoint = null;
        a.action = kind === 'animal' ? 'gather' : ((target.kind === 'berry' || target.kind === 'grain') ? 'forage' : 'gather');
        a.thinkTimer = Math.min(a.thinkTimer, 0.05);
      });
      return { ok: true, count: agents.length };
    }
    if (type === 'build') {
      let site = null;
      if (data.targetKind === 'structure') site = this.structures.find(s => s.id === data.targetId && !s.built);
      if (!site && data.x != null && data.z != null) site = this.nearestUnbuiltSite(data.x, data.z, data.radius || 7);
      if (!site) site = this.activeSite(agents[0].clan);
      if (!site) return { ok: false, count: 0 };
      agents.forEach(a => {
        a.order = { type: 'build', targetId: site.id, issuedAt: now, expiresAt: now + 300 };
        a.action = 'build'; a.target = site; a.targetKey = 'structure'; a.targetPoint = null;
        a.thinkTimer = Math.min(a.thinkTimer, 0.05);
      });
      return { ok: true, count: agents.length };
    }
    return { ok: false, count: 0 };
  }

  worldNearestWater(x, z) { return Math.abs(x - riverX(z)); }

  sense(agent) {
    const truce = this.isTruceOfYears();
    const food = this.nearestFood(agent, 28);
    const wood = this.canSeeNearest(agent, 'tree', 26);
    const stone = this.canSeeNearest(agent, 'stone', 26);
    const ore = this.canSeeNearest(agent, 'iron', 26);
    const threat = truce ? null : this.nearestHostile(agent, 13);
    const mate = this.nearestClanmate(agent, 16, true);
    const home = this.clanOf(agent);
    const homeD = home ? Math.hypot(agent.x - home.center[0], agent.z - home.center[1]) : 30;
    const waterD = this.worldNearestWater(agent.x, agent.z);
    const crowd = this.agentGrid.countNear(agent.x, agent.z, 4.5, o => !o.dead && o !== agent);
    const prox = (obj, range) => obj ? clamp(1 - Math.sqrt((obj.x - agent.x) ** 2 + (obj.z - agent.z) ** 2) / range, 0, 1) : 0;
    const inputs = new Float32Array(BRAIN_IN);
    inputs[0] = agent.hunger / 100;
    inputs[1] = agent.cold / 100;
    inputs[2] = 1 - agent.stamina / 100;
    inputs[3] = agent.fear / 100;
    inputs[4] = 1 - agent.health / 100;
    inputs[5] = agent.dominance / 100;
    inputs[6] = agent.greed / 100;
    inputs[7] = agent.loyalty / 100;
    inputs[8] = prox(food, 28);
    inputs[9] = prox(wood, 26);
    inputs[10] = prox(stone, 26);
    inputs[11] = prox(ore, 26);
    inputs[12] = truce ? 0 : prox(threat, 13);
    inputs[13] = clamp(1 - waterD / 12, 0, 1);
    inputs[14] = clamp(1 - homeD / 26, 0, 1);
    inputs[15] = this.nightFactor;
    inputs[16] = clamp(crowd / 6, 0, 1);
    inputs[17] = agent.genome.curiosity;
    agent.sensed = { food, wood, stone, ore, threat, mate, homeD, waterD, crowd, inputs };
    return agent.sensed;
  }

  actionBias(agent, s) {
    const inv = agent.inv;
    const hungry = agent.hunger / 100, cold = agent.cold / 100, tired = 1 - agent.stamina / 100;
    const sick = agent.infection > 0 ? 1 : 0;
    const site = this.activeSite(agent.clan);
    const siteNeed = site ? Object.keys(site.needs).some(k => site.have[k] < site.needs[k]) : false;
    const hasSiteMats = site ? Object.keys(site.needs).some(k => site.have[k] < site.needs[k] && inv[k] > 0.3) : false;
    let missingMats = false;
    const nextTech = this.nextUnknownTech();
    if (nextTech && nextTech.tech.needs) {
      missingMats = Object.entries(nextTech.tech.needs).some(([k, n]) => (inv[k] || 0) < n);
    }
    if (!this.knows.has('fire')) missingMats = inv.wood < 2 || inv.stone < 2;
    if (this.activeSite(agent.clan) && !hasSiteMats) missingMats = true;
    const nearFire = this.nearStructure(agent, ['campfire', 'kiln', 'forge', 'shrine'], 4.5) != null;
    const hasFireOwn = this.hasStructure(agent.clan, 'campfire', true);
    const weapon = agent.weapon ? WEAPONS[agent.weapon].bonus : 1;
    // is this agent able to try a discovery?
    let craftChance = 0;
    for (const id of TECH_ORDER) {
      if (this.knows.has(id)) continue;
      const t = TECHS[id];
      if (!t.requires.every(k => this.knows.has(k))) continue;
      const mats = !t.needs || Object.entries(t.needs).every(([k, n]) => (inv[k] || 0) >= n);
      if (!mats) continue;
      let ctx = true;
      if (t.context === 'fire') ctx = nearFire;
      else if (t.context === 'kiln') ctx = this.nearStructure(agent, ['kiln', 'forge'], 7) != null;
      else if (t.context === 'river') ctx = s.waterD < 80;
      else if (t.context === 'stone') ctx = this.nearestRune(agent, 8) != null;
      else if (t.context === 'social') ctx = this.nearClanmates(agent, 6) >= 1 && this.nearStructure(agent, ['campfire', 'workshop', 'shrine'], 9) != null;
      if (ctx) { craftChance = 1; break; }
    }
    const siteMissingGather = site && siteNeed;
    const hasGearMats = (this.knows.has('tools') && inv.wood >= 1 && inv.stone >= 1 && (!agent.weapon || weapon < 1.5)) || (this.knows.has('hunting') && inv.hide >= 1 && !agent.cloak) || (this.knows.has('forging') && inv.iron >= 2);
    const runeNear = this.nearestRune(agent, 7) != null;
    const aggr = (agent.genome.aggression + (agent.clan === 'outlaw' ? 0.25 : 0) + (this.feuds.size ? 0.15 : 0)) * (agent.age < 16 ? 0.5 : 1);
    const marketPull = this.marketDay.active && agent.clan !== 'outlaw' ? 0.62 : 0;
    const inSanctuary = this.hasLaw('shrine_sanctuary') && this.inSanctuary(agent);
    const shrineRefuge = this.hasLaw('shrine_sanctuary') && !inSanctuary ? this.nearestStructure(agent, ['shrine'], 50) : null;
    const exileNear = this.hasLaw('exile_outlaws') && agent.clan === 'outlaw' && !inSanctuary ? this.nearestClanSettlement(agent, 11) : null;
    const bloodDoc = this.doctrineOf(agent) === 'blood_sacrifice';
    const clanFest = this.festivalForClan(agent.clan);
    const frontierPull = this.frontierMarket && agent.clan !== 'outlaw' && (inv.wood > 1.2 || inv.stone > 1.2) ? 0.36 : 0;
    const bias = [
      hungry * 1.35 + (inv.food < 1 ? 0.45 : 0) + (s.food ? 0.42 : 0) + 0.14 + (agent.hunger > 70 ? 0.35 : 0), // forage
      (siteMissingGather ? 0.4 : 0) + (site && site.type === 'campfire' ? 0.3 : 0) + (missingMats ? 0.62 : 0) + (agent.greed / 100) * 0.2 + (hasSiteMats ? 0.24 : 0) + 0.1, // gather
      cold * 0.66 + tired * 0.34 + (1 - agent.health / 100) * 0.24 + (nearFire ? 0.5 : 0.04) + (hasFireOwn && !nearFire ? 0.12 : 0) - (hungry > 0.62 ? 0.45 : 0) + sick * 0.15, // rest
      (1 - agent.fear / 100) * 0.18 + agent.genome.sociability * 0.32 + (s.mate ? 0.58 : 0) + (runeNear && this.knows.has('fire') ? 0.35 : 0) + (this.nearStructure(agent, ['campfire', 'workshop', 'shrine'], 7) ? 0.22 : 0) + marketPull + (clanFest ? 0.85 : 0) + frontierPull, // socialize
      (site ? 0.86 : 0) + (hasSiteMats ? 0.6 : 0) + (siteNeed && inv.wood + inv.stone + inv.iron + inv.clay > 0 ? 0.28 : 0) + (agent.loyalty / 100 * 0.08) + (cold > 0.35 && site ? 0.12 : 0) + (site && site.type === 'campfire' ? 0.75 : 0), // build
      craftChance * 0.82 + (hasGearMats ? 0.3 : 0) + agent.genome.curiosity * 0.2 + (nearFire ? 0.08 : 0) + 0.06, // craft
      aggr * 0.62 + agent.dominance / 100 * 0.26 + (s.threat ? 0.45 : 0) + (agent.weapon ? 0.22 : 0) + (hungry > 0.55 ? 0.16 : 0) + (this.knows.has('tools') ? 0.1 : 0) + (bloodDoc ? 0.16 : 0) - (inSanctuary ? 0.9 : 0), // attack
      agent.fear / 100 * 1.05 + (s.threat ? 0.7 : 0) + (agent.health < 38 ? 0.5 : 0) + (sick ? 0.15 : 0) + (agent.clan === 'outlaw' ? 0.06 : 0) + (shrineRefuge && (agent.fear > 18 || agent.health < 70) ? 0.55 : 0) + (exileNear ? 1.35 : 0) - (bloodDoc ? 0.05 : 0), // flee
    ];
    // Truce of Years: threat is muted and daily survival, shelter and First Sparks dominate early utility.
    if (this.isTruceOfYears()) {
      bias[0] += 0.55; // forage
      bias[1] += 0.25; // gather materials for shelter and the first fire
      bias[4] += 0.68; // shelter building
      if (site && (site.type === 'campfire' || site.type === 'workshop')) bias[4] += 0.3;
      if (!this.knows.has('fire')) bias[5] += 0.7; else bias[5] += 0.16; // discovering First Sparks
      bias[6] -= 0.42; // fighting waits
      bias[7] -= 0.24;
    }
    const vet = agent.neuralImprints?.veteran || 0;
    const zeal = agent.neuralImprints?.zealot || 0;
    if (vet) { bias[6] += 0.06 * vet; bias[7] -= 0.05 * vet; }
    if (zeal) { bias[2] += 0.03 * zeal; bias[3] += 0.05 * zeal; bias[5] += 0.03 * zeal; }
    return bias;
  }

  chooseAction(agent) {
    const s = this.sense(agent);
    // Apply accumulated reward to the previous policy step.
    if (agent.pendingReward > 0.02 || agent.pendingReward < -0.02) {
      agent.brain.reinforce(agent.pendingReward);
      agent.lastReward = agent.pendingReward;
      agent.pendingReward = 0;
    }
    // Player commands are directives layered over the autonomous mind: obey until done, then resume AI.
    if (agent.order && this.applyOrderStep(agent)) return;
    // Herders keep to the pen unless hunger, cold, hurt, weariness or danger pulls them away.
    if (agent.clanRole === 'herder' && agent.clan !== 'outlaw') {
      const corral = this.clanCorral(agent.clan);
      const herd = corral ? (corral.oxen || 0) + (corral.boars || 0) : 0;
      const urgent = agent.hunger > 78 || agent.cold > 78 || agent.stamina < 16 || agent.health < 35 || (s.threat && agent.fear > 30);
      if (herd > 0 && !urgent) {
        agent.action = 'tend'; agent.lastChoice = -1;
        agent.target = corral; agent.targetKey = 'structure'; agent.targetPoint = null;
        agent.working = 0; agent.sprinting = false;
        const dist = Math.hypot(corral.x - agent.x, corral.z - agent.z);
        agent.thinkTimer = Math.min(5, Math.max(0.8, dist / 1.3) + 0.4);
        return;
      }
    }
    // Scholars, artisans and healers keep to their calling unless hunger, cold, hurt or danger pulls them away.
    if (agent.calling && !agent.masterMission && agent.clan !== 'outlaw') {
      const site = this.callingSite(agent);
      const urgent = agent.hunger > 78 || agent.cold > 78 || agent.stamina < 16 || agent.health < 35 || (s.threat && agent.fear > 30);
      if (site && !urgent) {
        agent.action = 'study'; agent.lastChoice = -1;
        agent.target = site; agent.targetKey = 'structure'; agent.targetPoint = null;
        agent.working = 0; agent.sprinting = false;
        const dist = Math.hypot(site.x - agent.x, site.z - agent.z);
        agent.thinkTimer = Math.min(6, Math.max(0.8, dist / 1.3) + 0.4);
        return;
      }
    }
    const outputs = agent.brain.forward(s.inputs);
    const bias = this.actionBias(agent, s);
    const prevIdx = BRAIN_ACTIONS.indexOf(agent.action);
    if (prevIdx >= 0) bias[prevIdx] += 0.2; // persistence: a mind stays on task for a beat
    const scores = new Array(BRAIN_OUT);
    for (let i = 0; i < BRAIN_OUT; i++) scores[i] = outputs[i] + bias[i] + (this.rand() - 0.5) * 0.22;
    agent.outputScores = scores;
    let best = 0;
    for (let i = 1; i < BRAIN_OUT; i++) if (scores[i] > scores[best]) best = i;
    // small exploratory noise early in life
    if (this.rand() < agent.explore * (0.2 + (1 - Math.min(1, agent.age / 20)) * 0.35)) best = Math.floor(this.rand() * BRAIN_OUT);
    agent.explore = Math.max(0.025, agent.explore * 0.997);
    agent.action = BRAIN_ACTIONS[best];
    agent.lastChoice = best;
    this.setupAction(agent);
    // Commit to the route long enough to actually reach a distant site or partner.
    const tp = agent.target ? this.targetPos(agent) : agent.targetPoint;
    const dist = tp ? Math.hypot(tp.x - agent.x, tp.z - agent.z) : 0;
    const walk = Math.max(0, dist / 1.4) + 0.35;
    if (agent.action === 'build') agent.thinkTimer = Math.min(22, Math.max(1.25, walk) + this.rand() * 0.3);
    else if (agent.action === 'craft' || agent.action === 'rest' || agent.action === 'socialize') agent.thinkTimer = Math.min(14, Math.max(0.75, walk) + this.rand() * 0.3);
    else if (agent.action === 'gather') agent.thinkTimer = Math.min(24, Math.max(0.9, walk) + this.rand() * 0.3);
    else if (agent.action === 'attack') agent.thinkTimer = Math.min(10, Math.max(0.8, walk) + this.rand() * 0.3);
    else agent.thinkTimer = 0.55 + this.rand() * 0.4;
  }

  clampWorld(x, z) {
    const d = Math.hypot(x, z);
    if (d > WORLD_LIMIT) { x = (x / d) * WORLD_LIMIT; z = (z / d) * WORLD_LIMIT; }
    return { x, z };
  }

  setupAction(agent) {
    const s = agent.sensed || this.sense(agent);
    agent.target = null; agent.targetPoint = null; agent.targetKey = null; agent.working = 0; agent.sprinting = false;
    switch (agent.action) {
      case 'forage': {
        const t = s.food || this.nearestFood(agent, 58);
        if (t) { agent.target = t; agent.targetKey = t.type === 'farm' ? 'structure' : 'resource'; }
        else {
          const a = this.rand() * 6.28, rad = 8 + this.rand() * 16;
          agent.targetPoint = this.clampWorld(agent.x + Math.cos(a) * rad, agent.z + Math.sin(a) * rad);
        }
        break;
      }
      case 'gather': {
        const plan = this.desiredGather(agent);
        agent.gatherPlan = plan;
        if (plan.kind === 'animal') {
          const an = s.threat && this.rand() < 0.2 ? null : this.nearestAnimal(agent, 55);
          if (an) { agent.target = an; agent.targetKey = 'animal'; }
          else {
            const berry = s.food || this.nearestFood(agent, 50);
            if (berry) { agent.target = berry; agent.targetKey = berry.type === 'farm' ? 'structure' : 'resource'; }
          }
        } else {
          const n = this.canSeeNearest(agent, plan.kind, 60);
          if (n) { agent.target = n; agent.targetKey = 'resource'; }
          else {
            const a = this.rand() * 6.28, rad = 10 + this.rand() * 14;
            agent.targetPoint = this.clampWorld(agent.x + Math.cos(a) * rad, agent.z + Math.sin(a) * rad);
          }
        }
        break;
      }
      case 'rest': {
        const fire = this.nearestWarmPlace(agent);
        if (fire) { agent.target = fire; agent.targetKey = 'structure'; }
        else { const c = this.clanOf(agent); agent.targetPoint = { x: c.center[0] + (this.rand() - 0.5) * 3, z: c.center[1] + (this.rand() - 0.5) * 3 }; }
        break;
      }
      case 'socialize': {
        const clanFest = this.festivalForClan(agent.clan);
        if (clanFest) {
          const festShrine = this.structures.find(s => s.id === clanFest.shrineId && s.built);
          if (festShrine) { agent.target = festShrine; agent.targetKey = 'structure'; break; }
        }
        if (this.frontierMarket && agent.clan !== 'outlaw') {
          const wantsBarter = agent.inv.wood > 1.2 || agent.inv.stone > 1.2 || (agent.inv.food > 2.6 && (agent.inv.wood < 1.2 || agent.inv.stone < 1.2));
          if (wantsBarter) {
            const fm = this.structures.find(s => s.id === this.frontierMarket.structureId && s.built);
            if (fm && Math.hypot(fm.x - agent.x, fm.z - agent.z) < 130 && this.rand() < 0.5) {
              agent.target = fm; agent.targetKey = 'structure'; break;
            }
          }
        }
        if (this.marketDay.active && agent.clan !== 'outlaw' && this.rand() < 0.74) {
          const market = this.nearestStructure(agent, ['market'], 70, agent.clan);
          if (market) { agent.target = market; agent.targetKey = 'structure'; break; }
        }
        let partner = s.mate || this.nearestClanmate(agent, 22, false);
        if (!partner && agent.clan === 'outlaw') partner = this.nearestClanmate(agent, 30, false); // outlaws socialize with any outlaw
        if (partner) { agent.target = partner; agent.targetKey = 'agent'; }
        else {
          const rune = this.nearestRune(agent, 40);
          if (rune && this.knows.has('fire') && this.rand() < 0.5) { agent.target = rune; agent.targetKey = 'resource'; }
          else { const c = this.clanOf(agent); agent.targetPoint = { x: c.center[0] + (this.rand() - 0.5) * 5, z: c.center[1] + (this.rand() - 0.5) * 5 }; }
        }
        break;
      }
      case 'build': {
        const site = this.activeSite(agent.clan);
        if (site) { agent.target = site; agent.targetKey = 'structure'; }
        else {
          const c = this.clanOf(agent);
          agent.targetPoint = { x: c.center[0] + (this.rand() - 0.5) * 4, z: c.center[1] + (this.rand() - 0.5) * 4 };
        }
        break;
      }
      case 'craft': {
        const next = this.nextUnknownTech();
        if (next) {
          const t = next.tech;
          if (t.context === 'fire') { const st = this.nearestStructure(agent, ['campfire', 'kiln', 'forge'], 40, agent.clan) || this.nearestStructure(agent, ['campfire', 'kiln', 'forge'], 40, null); if (st) { agent.target = st; agent.targetKey = 'structure'; } }
          else if (t.context === 'kiln') { const st = this.nearestStructure(agent, ['kiln', 'forge'], 60, agent.clan) || this.nearestStructure(agent, ['kiln', 'forge'], 60, null); if (st) { agent.target = st; agent.targetKey = 'structure'; } }
          else if (t.context === 'stone') { const r = this.nearestRune(agent, 60); if (r) { agent.target = r; agent.targetKey = r.kind === 'monolith' ? 'monolith' : 'resource'; } }
          else if (t.context === 'river') {
            if (s.waterD > 20) {
              const z = agent.z, side = agent.x > riverX(z) ? 1 : -1;
              agent.targetPoint = this.clampWorld(riverX(z + (this.rand() - 0.5) * 6) + side * 4.2, z + (this.rand() - 0.5) * 8);
            }
          } else if (t.context === 'social') {
            const st = this.nearestStructure(agent, ['campfire', 'workshop', 'shrine'], 50, agent.clan);
            if (st) { agent.target = st; agent.targetKey = 'structure'; }
          }
        }
        if (!agent.target && !agent.targetPoint) {
          const st = this.nearestStructure(agent, ['workshop', 'kiln', 'forge', 'campfire'], 45, agent.clan);
          if (st) { agent.target = st; agent.targetKey = 'structure'; }
        }
        break;
      }
      case 'attack': {
        // Prefer beasts for food/hide when unarmed or hungry; otherwise rival clans / outlaws.
        const an = this.nearestAnimal(agent, 24);
        const hostile = this.isTruceOfYears() ? null : this.nearestHostile(agent, 24);
        const wantHide = this.nextUnknownTech()?.id === 'hunting' || agent.gatherPlan?.kind === 'animal';
        const pickBeast = an && (!hostile || agent.hunger > 45 || wantHide || !this.knows.has('tools'));
        if (pickBeast) { agent.target = an; agent.targetKey = 'animal'; }
        else if (hostile) { agent.target = hostile; agent.targetKey = 'agent'; }
        else if (an) { agent.target = an; agent.targetKey = 'animal'; }
        else {
          const c = this.clanOf(agent);
          const targetClan = this.clans.find(c2 => c2.id !== agent.clan && c2.id !== 'outlaw' && !c2.hidden) || c;
          agent.targetPoint = { x: targetClan.center[0] + (this.rand() - 0.5) * 6, z: targetClan.center[1] + (this.rand() - 0.5) * 6 };
        }
        break;
      }
      case 'flee': {
        if (this.hasLaw('shrine_sanctuary')) {
          const shrine = this.nearestStructure(agent, ['shrine'], 54);
          if (shrine) {
            if (this.inSanctuary(agent)) {
              const a = agent.id * 1.7 + this.rand() * 0.3;
              agent.targetPoint = this.clampWorld(shrine.x + Math.cos(a) * 3.0, shrine.z + Math.sin(a) * 3.0);
              agent.sprinting = false;
            } else {
              const a = Math.atan2(agent.z - shrine.z, agent.x - shrine.x);
              agent.targetPoint = this.clampWorld(shrine.x + Math.cos(a) * 3.1, shrine.z + Math.sin(a) * 3.1);
              agent.sprinting = true;
            }
            break;
          }
        }
        const th = s.threat || this.nearestHostile(agent, 20);
        let dx = 0, dz = 0;
        if (th) { dx = agent.x - th.x; dz = agent.z - th.z; }
        else { const a = this.rand() * 6.28; dx = Math.cos(a); dz = Math.sin(a); }
        const len = Math.hypot(dx, dz) || 1;
        const dist = 8 + this.rand() * 8;
        const p = this.clampWorld(agent.x + (dx / len) * dist, agent.z + (dz / len) * dist);
        agent.targetPoint = p; agent.sprinting = true;
        break;
      }
      case 'tend': {
        const corral = this.clanCorral(agent.clan);
        if (corral) { agent.target = corral; agent.targetKey = 'structure'; }
        break;
      }
    }
  }

  nearestWarmPlace(agent) {
    let best = null, bestD = Infinity;
    for (const s of this.structures) {
      if (!s.built) continue;
      const warm = STRUCTURES[s.type].warm || (s.type === 'kiln' || s.type === 'forge' ? 6 : 0);
      if (!warm) continue;
      let d = (s.x - agent.x) ** 2 + (s.z - agent.z) ** 2;
      if (s.clan !== agent.clan) d *= 1.6;
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }

  nearestStructure(agent, types, maxDist, clanId = undefined) {
    let best = null, bestD = maxDist * maxDist;
    this.structureGrid.forEachNear(agent.x, agent.z, maxDist, (s) => {
      if (!s.built || !types.includes(s.type)) return;
      if (clanId != null && s.clan !== clanId) return;
      const d = (s.x - agent.x) ** 2 + (s.z - agent.z) ** 2;
      if (d < bestD) { bestD = d; best = s; }
    });
    return best;
  }

  targetPos(agent) {
    const t = agent.target;
    if (!t) return null;
    if (agent.targetKey === 'structure') return { x: t.x, z: t.z, alive: !t.built ? true : true };
    if (agent.targetKey === 'agent') return t.dead ? null : { x: t.x, z: t.z };
    if (agent.targetKey === 'animal') return t.alive ? { x: t.x, z: t.z } : null;
    if (agent.targetKey === 'monolith') return { x: t.x, z: t.z };
    return t.alive && t.amount > 0.03 ? { x: t.x, z: t.z } : null;
  }

  // ---------------------------------------------------------------------------
  // Main simulation tick
  // ---------------------------------------------------------------------------

  tick(dt) {
    let left = Math.min(dt, 0.5);
    while (left > 0) {
      const step = Math.min(left, 0.095);
      this.step(step);
      left -= step;
    }
  }

  step(dt) {
    this.time += dt;
    this.updateCalendar(dt);
    this.updateWeather(dt);
    this.updateTruceState(dt);
    for (const k of Object.keys(this.cooldowns)) this.cooldowns[k] = Math.max(0, this.cooldowns[k] - dt);
    this.updateResources(dt);
    this.updateAnimals(dt);
    this.rebuildSpatialGrids();
    this.updateAgents(dt);
    this.updateJustice(dt);
    this.updateFaith(dt);
    this.updateMarriages(dt);
    this.updateInventions(dt);
    this.updateHusbandry(dt);
    this.updateWarbands(dt);
    this.updateWars(dt);
    this.updateArrows(dt);
    this.updateClans(dt);
    this.updateTrade(dt);
    this.updateFrontierMarket(dt);
    this.updateRoyalEconomy(dt);
    this.updateHoldings(dt);
    this.updateCrises(dt);
    this.updateCampaign(dt);
    this.updatePlague(dt);
    this.updateBones(dt);
    if (this.spikeFor && this.time - this.lastSpikeAt > 1.4) this.spikeFor = 0;
    this.autoEvents(dt);
  }

  updateResources(dt) {
    const growth = this.weather.bountyT > 0 ? 1.8 : this.weather.droughtT > 0 ? 0.32 : 1;
    const winterFactor = this.seasonIndex === 3 ? 0.3 : this.seasonIndex === 2 ? 0.85 : 1;
    for (const n of this.resources) {
      if (n.kind === 'runestone') continue;
      if (!n.alive) {
        if (n.regrow > 0) {
          n.respawn -= dt * growth * (n.kind === 'berry' || n.kind === 'grain' ? winterFactor : 0.5);
          if (n.respawn <= 0 && !this.frozen) {
            n.alive = true; n.amount = n.max; n.respawn = 0;
          }
        }
      } else {
        if (n.amount < n.max && (n.kind === 'berry' || n.kind === 'grain' || n.kind === 'tree')) {
          const rate = (n.kind === 'tree' ? 0.035 : 0.09) * growth * winterFactor;
          n.amount = Math.min(n.max, n.amount + dt * rate);
        }
        if (n.kind === 'farm') n.amount = Math.min(n.max, n.amount + dt * 0.09 * growth);
      }
    }
  }

  updateAnimals(dt) {
    for (const an of this.animals) {
      if (!an.alive) {
        an.respawn -= dt;
        if (an.respawn <= 0) {
          const a = this.rand() * 6.28, rad = 12 + this.rand() * (WORLD_LIMIT - 18);
          const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
          if (!isWater(x, z) && heightAt(x, z) > 0.4) {
            Object.assign(an, { x, z, y: groundHeight(x, z), health: an.maxHealth, alive: true, timer: 0 });
          }
        }
        continue;
      }
      an.timer -= dt;
      // flee from nearby armed humans
      let scared = false;
      for (const a of this.agents) {
        if (a.dead) continue;
        const dx = an.x - a.x, dz = an.z - a.z;
        if (dx * dx + dz * dz < 7.5) {
          an.tx = an.x + dx * 2.4; an.tz = an.z + dz * 2.4; scared = true; break;
        }
      }
      if (an.timer <= 0) {
        an.timer = 1.4 + this.rand() * 3.2;
        const a = this.rand() * 6.28, rad = 3 + this.rand() * 8;
        an.tx = clamp(an.x + Math.cos(a) * rad, -WORLD_LIMIT, WORLD_LIMIT);
        an.tz = clamp(an.z + Math.sin(a) * rad, -WORLD_LIMIT, WORLD_LIMIT);
      }
      const dx = an.tx - an.x, dz = an.tz - an.z, d = Math.hypot(dx, dz);
      if (d > 0.1) {
        const sp = an.speed * (scared ? 1.08 : 0.7) * dt;
        an.x += (dx / d) * Math.min(d, sp);
        an.z += (dz / d) * Math.min(d, sp);
        an.facing = Math.atan2(dx, dz);
        an.phase += dt * (scared ? 9 : 4.5);
      }
      if (isWater(an.x, an.z) && !this.frozen) an.x += 0.06 * Math.sign(riverX(an.z) - an.x || 1);
      an.y = groundHeight(an.x, an.z);
    }
  }

  updateHusbandry(dt) {
    for (const a of this.agents) {
      if (a.clanRole !== 'herder') continue;
      const c = a.herderOf ? this.structures.find(s => s.id === a.herderOf && s.type === 'corral' && s.built) : null;
      if (a.dead || !c || c.clan !== a.clan) { a.clanRole = null; a.herderOf = null; }
    }
    const winter = this.seasonIndex === 3;
    const famine = !!this.famineActive;
    for (const s of this.structures) {
      if (!s.built) continue;
      if (s.type === 'corral') {
        if (s.oxen == null) this.initCorral(s);
        const clan = this.clanMap[s.clan];
        if (!clan || clan.id === 'outlaw') continue;
        let herder = s.herderId ? this.agent(s.herderId) : null;
        const herdTotal = (s.oxen || 0) + (s.boars || 0);
        if (herdTotal <= 0) {
          if (herder && herder.herderOf === s.id) { herder.clanRole = null; herder.herderOf = null; }
          s.herderId = null; s.tended = false; s.exposure = 0;
          continue;
        }
        const herderOk = herder && !herder.dead && herder.clan === s.clan && herder.id !== clan.leaderId && !herder.royalTroop && !herder.lordOf;
        if (!herderOk) {
          if (herder && herder.herderOf === s.id) { herder.clanRole = null; herder.herderOf = null; }
          herder = this.pickHerder(s.clan, s.id);
          if (herder) { herder.clanRole = 'herder'; herder.herderOf = s.id; }
          s.herderId = herder ? herder.id : null;
        } else if (herder.clanRole !== 'herder' || herder.herderOf !== s.id) {
          herder.clanRole = 'herder'; herder.herderOf = s.id;
        }
        const reach = (STRUCTURES.corral?.radius || 3.0) + 1.6;
        s.tended = !!(herder && !herder.dead && !herder.warbandId && herder.action === 'tend' && Math.hypot(herder.x - s.x, herder.z - s.z) <= reach);

        const cap = 8;
        if (herdTotal < cap) {
          const rate = (s.tended ? 1.35 : 0.75) * (famine ? 0.45 : 1) * (winter ? 0.65 : 1) * (1 + Math.min(2, s.oxen || 0) * 0.08);
          s.breedT = (s.breedT == null ? 14 : s.breedT) - dt * rate;
          if (s.breedT <= 0) {
            if ((s.boars || 0) < (s.oxen || 0) && (s.boars || 0) < 6) s.boars = (s.boars || 0) + 1;
            else if ((s.oxen || 0) < 4) s.oxen = (s.oxen || 0) + 1;
            else if ((s.boars || 0) < 6) s.boars = (s.boars || 0) + 1;
            s.breedT = 24 + this.rand() * 16;
            s.version++;
            this.first(`herd_birth_${s.clan}`, () => this.log('The Herd Grows', `${clan.name}’s corral grows as new stock is born and raised behind the hurdles. Soon there will be oxen to yoke and boars to keep.`, 'build', false));
          }
        }
        const severity = (winter ? 1 : 0) + (famine ? 1 : 0);
        if (severity > 0) {
          const rate = severity * (s.tended ? 0.15 : 1.0);
          s.exposure = (s.exposure || 0) + dt * rate;
          if (s.exposure >= 22) {
            s.exposure = 0;
            let lost = '';
            if ((s.oxen || 0) > 0 && ((s.boars || 0) <= 0 || this.rand() < 0.4)) { s.oxen--; lost = 'ox'; }
            else if ((s.boars || 0) > 0) { s.boars--; lost = 'boar'; }
            else if ((s.oxen || 0) > 0) { s.oxen--; lost = 'ox'; }
            if (lost) {
              s.version++;
              const remain = (s.oxen || 0) + (s.boars || 0);
              const cause = winter && famine ? 'the winter famine' : winter ? 'the winter cold' : 'the famine';
              const tail = remain > 0
                ? `${remain} beasts remain; ${s.tended ? 'the herder’s lean-to shelters the rest for now' : 'without a herder at the pen, more will follow'}.`
                : 'The pen stands empty — the herd is lost.';
              this.log('A Herd Is Lost', `An exposed ${lost === 'ox' ? 'ox' : 'boar'} dies in the ${clan.name} corral as ${cause} takes its toll. ${tail}`, 'crisis', true);
            }
          }
        } else if ((s.exposure || 0) > 0) {
          s.exposure = Math.max(0, s.exposure - dt * 0.6);
        }
      } else if (s.type === 'farm') {
        if (!s.plough && this.knows.has('husbandry') && this.knows.has('masonry')) {
          let rate = 1;
          if (!s.royal) {
            const corral = this.clanCorral(s.clan);
            const yoked = corral ? Math.min(2, corral.oxen || 0) : 0;
            if (yoked > 0) rate += yoked * 0.25;
          }
          s.ploughT = (s.ploughT || 0) + dt * rate;
          if (s.ploughT >= 16) {
            s.plough = true; s.ploughT = 16; s.version++;
            const owner = s.royal ? 'The Crown' : (this.clanMap[s.clan]?.name || 'The clan');
            const key = s.royal ? 'plough_crown' : `plough_${s.clan}`;
            this.first(key, () => this.log('The Plough Is Yoked', `${owner} fits an iron-shared plough behind yoked oxen. The old furrows are broken deeper, and the farms will yield more for it.`, 'build', true));
          }
        }
      }
    }
  }

  updateAgents(dt) {
    const frozen = this.frozen;
    // spatial-ish separation (only check near peers via simple O(n^2), n <= 70)
    for (const a of this.agents) {
      if (a.dead) continue;
      const doc = this.doctrineOf(a);
      // --- biological aging & drives ---
      a.age += dt / 60; // 1 year ≈ 60 seconds
      a.mateCd = Math.max(0, a.mateCd - dt);
      a.attackCd = Math.max(0, a.attackCd - dt);
      a.dopamine = Math.max(0, a.dopamine - dt * 0.3);
      a.fear = Math.max(0, a.fear - dt * (1.4 + a.loyalty * 0.01));
      if (doc === 'ancestor_reverence') {
        a.fear = Math.max(0, a.fear - dt * 0.55);
        if (this.nearStructure(a, ['shrine'], 9)) a.loyalty = Math.min(100, a.loyalty + dt * 0.14);
      }
      if (this.hasLaw('shrine_sanctuary') && this.inSanctuary(a)) {
        a.fear = Math.max(0, a.fear - dt * 5);
        if (a.health < a.maxHealth) a.health = Math.min(a.maxHealth, a.health + dt * 0.18);
      }
      a.working = Math.max(0, a.working - dt);
      a.sickT = Math.max(0, a.sickT - dt);
      if (a.immune > 0) a.immune = Math.max(0, a.immune - dt);

      if (a.age > a.lifespan) { this.killAgent(a, 'old age'); continue; }

      const winter = this.seasonIndex === 3;
      const wet = this.env.wet && !frozen;
      const fireNear = this.nearStructure(a, ['campfire', 'kiln', 'forge', 'shrine'], 7);
      const coldAmbient = winter ? 0.34 : this.nightFactor * 0.17 + (wet ? 0.12 : 0);
      let coldGain = coldAmbient - (fireNear ? 0.92 : 0) - (a.cloak ? 0.15 : 0) - (a.armor > 0 ? 0.05 : 0) - 0.035;
      if (a.working > 0) coldGain -= 0.06;
      if (coldGain > 0) a.cold = Math.min(100, a.cold + coldGain * dt * 3.6);
      else a.cold = Math.max(0, a.cold + coldGain * dt * 6.2);
      if (a.cold > 88) a.health -= dt * 0.55 * (1.2 - a.genome.coldResist);
      if (a.hunger >= 100) a.health -= dt * 1.35;
      const infirmaryCare = a.clan !== 'outlaw' && this.hasStructure(a.clan, 'infirmary', true);
      if (a.infection > 0) {
        a.health -= dt * (0.9 + (1 - a.genome.diseaseResist) * 1.15) * (infirmaryCare ? 0.7 : 1);
      } else if (a.hunger < 75 && a.cold < 70 && a.health < a.maxHealth) {
        a.health = Math.min(a.maxHealth, a.health + dt * (0.5 + (this.nearStructure(a, ['campfire', 'shrine'], 7) ? 0.6 : 0) + (infirmaryCare ? 0.35 : 0)));
      }
      // hunger increases faster with cold / sprinting / poor metabolism
      const hungerRate = 0.52 * (0.65 + a.genome.metabolism * 0.75) * (winter ? 1.24 : 1) * (1 + (a.action === 'flee' ? 0.5 : 0)) * (doc === 'rune_fasting' ? 0.82 : 1);
      a.hunger = Math.min(100, a.hunger + dt * hungerRate);
      if (this.famineActive) {
        if (a.hunger > 78 || a.health < 50) {
          a.famineStruck = true;
          a.severeFamineT = (a.severeFamineT || 0) + dt;
          if (a.severeFamineT >= 8) { this.onFamineSurvival(a); a.severeFamineT = 0; }
        }
      } else {
        a.severeFamineT = 0;
      }

      // --- eating from inventory when peckish ---
      if (a.inv.food > 0.05 && a.hunger > 42) {
        const bite = Math.min(a.inv.food, dt * 0.6);
        a.inv.food -= bite;
        a.hunger = Math.max(0, a.hunger - bite * 24);
        if (a.hunger < 45) this.addReward(a, 0.18);
      }

      // --- politics and status ---
      this.updateAgentStatus(a, dt, fireNear);

      // --- brain decision ---
      a.thinkTimer -= dt;
      if (!a.warbandId && !a.mootId && !a.festivalId && !a.missionary && !a.masterMission) {
        if (a.thinkTimer <= 0) {
          this.chooseAction(a);
        }

        // --- execute current action ---
        this.executeAction(a, dt, { winter, wet, frozen });
      } else {
        a.moving = false;
      }

      // --- death checks ---
      if (a.health <= 0 && !a.dead) {
        let cause = 'hunger';
        if (a.infection > 0) cause = 'plague';
        else if (a.cold > 82) cause = 'cold';
        else if (a.health <= 0 && a.scars > 5) cause = 'wounds';
        this.killAgent(a, cause);
      }
    }
  }

  updateAgentStatus(a, dt, fireNear) {
    const clan = this.clanOf(a);
    if (!clan) return;
    // Tribute: clanmates near their ruler (chief, or regent if the chief is a child) hand over food.
    const ruler = this.effectiveRuler(clan);
    if (ruler && ruler.id !== a.id && a.inv.food > 3) {
      const leader = ruler;
      if (leader && !leader.dead && leader.cult === a.cult) {
        const d2 = (a.x - leader.x) ** 2 + (a.z - leader.z) ** 2;
        if (d2 < 64 && this.rand() < dt * 0.15 && leader.dominance > 45) {
          const take = Math.min(a.inv.food * 0.09, 0.75);
          a.inv.food -= take; leader.inv.food += take; a.tributes++;
          a.loyalty = Math.min(100, a.loyalty + 0.35);
          leader.dominance = Math.min(100, leader.dominance + 0.18);
        }
      }
    }
    // Larder sharing: those who hold grain share with starving kin nearby.
    const doc = this.doctrineOf(a);
    const hearth = doc === 'hearth_hospitality';
    const sharingLaw = this.hasLaw('grain_sharing');
    const shareThreshold = sharingLaw ? 1.8 : hearth ? 4 : 8;
    if (a.inv.food > shareThreshold) {
      const shareDist2 = sharingLaw ? 24 * 24 : hearth ? 17 * 17 : 110;
      const shareHunger = sharingLaw ? 58 : hearth ? 64 : 70;
      const shareReserve = sharingLaw ? 1.2 : hearth ? 3.5 : 6;
      const shareRate = sharingLaw ? 3.0 : hearth ? 2.4 : 1.8;
      const shareOthers = (sharingLaw || hearth) && a.clan !== 'outlaw';
      for (const o of this.agents) {
        if (o.dead || o === a) continue;
        if (o.clan !== a.clan && !(shareOthers && o.clan !== 'outlaw')) continue;
        if (o.hunger < shareHunger || o.inv.food > (sharingLaw ? 4 : hearth ? 3.5 : 3)) continue;
        if ((o.x - a.x) ** 2 + (o.z - a.z) ** 2 > shareDist2) continue;
        const give = Math.min(dt * shareRate, a.inv.food - shareReserve, 4);
        if (give > 0) {
          a.inv.food -= give; o.inv.food += give;
          a.loyalty = Math.min(100, a.loyalty + dt * (sharingLaw ? 0.09 : hearth ? 0.07 : 0.05));
          if (sharingLaw) {
            o.loyalty = Math.min(100, o.loyalty + dt * 0.04);
            this.justiceStats.grainShared = (this.justiceStats.grainShared || 0) + give;
          } else if (hearth) {
            o.loyalty = Math.min(100, o.loyalty + dt * 0.03);
          }
        }
        break;
      }
    }
    // Outcasts: the starving and disloyal abandon their band. Rulers and heirs do not slip away.
    if (a.clan !== 'outlaw' && a.age > 15 && clan.leaderId !== a.id && clan.heirId !== a.id && clan.regentId !== a.id && this.kingId !== a.id && this.kingHeirId !== a.id) {
      if (a.hunger > 86 && a.loyalty < 46) a.outlawT += dt; else a.outlawT = Math.max(0, a.outlawT - dt * 0.5);
      if (a.outlawT > 11 && this.structures.length > 1 && this.knows.has('fire') && this.rand() < dt * 0.25) {
        a.clan = 'outlaw'; a.loyalty = 30; a.outlawT = 0;
        this.refreshTitles();
        if (!this.outlawLogged) {
          this.outlawLogged = true;
          this.log('Outlaws in the Dark Wood', `${a.name} abandons the ${clan.name} and slips into the woods. Starving and clanless, a bandit band begins to gather.`, 'outlaw', true);
        }
      }
    }
    // Initiative / curiosity: agents who have not yet discovered their age's craft slowly gain courage.
    if (!a.weapon && this.knows.has('tools')) {
      // nothing hardcoded; they must choose 'craft' through their policy
    }
    // Ritual participation count
    if (a.action === 'socialize') {
      const rune = this.nearestRune(a, 6.5);
      if (rune && this.knows.has('fire')) {
        a.ritualCount += dt;
        if (this.rand() < dt * 0.6) {
          this.religion.rites += this.riteRate(a);
          this.danceId = a.id;
          if (!this.knows.has('faith') && this.rand() < dt * 0.25) {
            const t = TECHS.faith;
            if (t.requires.every(req => this.knows.has(req))) {
              this.discoverTech('faith', a);
            }
          }
        }
      }
    }
    // Cult naming and doctrine adoption are handled by updateFaith once a shrine stands.
  }

  moveToward(a, tx, tz, speed, dt) {
    const dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz);
    if (d < 0.001) { a.walkSpeed = 0; return 0; }
    let sp = speed;
    if (isWater(a.x, a.z)) {
      if (this.frozen) sp *= 0.86;
      else { sp *= 0.56; a.cold = Math.min(100, a.cold + dt * 4.5); }
    }
    if (this.weather.mud > 0.25 && !this.frozen) sp *= 1 - this.weather.mud * 0.28;
    if (this.env.snow > 0.2) sp *= 0.9;
    if (a.health < 35) sp *= 0.78;
    if (a.cold > 72) sp *= 0.82;
    if (a.stamina < 18) sp *= 0.82;
    const stepLen = Math.min(d, sp * dt);
    // gentle separation from close neighbours so crowds do not stack (spatial grid query)
    let sx = 0, sz = 0, near = 0;
    this.agentGrid.forEachNear(a.x, a.z, 1.2, (o) => {
      if (o === a || o.dead || near > 5) return;
      const ox = a.x - o.x, oz = a.z - o.z, od2 = ox * ox + oz * oz;
      if (od2 > 0.0001 && od2 < 0.42) { sx += ox / od2; sz += oz / od2; near++; }
    });
    let nx = a.x + (dx / d) * stepLen + sx * dt * 0.22;
    let nz = a.z + (dz / d) * stepLen + sz * dt * 0.22;
    const p = this.clampWorld(nx, nz);
    a.x = p.x; a.z = p.z; a.y = groundHeight(a.x, a.z);
    a.facing = Math.atan2(dx, dz);
    a.walkSpeed = stepLen / Math.max(dt, 0.001);
    a.phase += dt * (3.5 + a.walkSpeed * 2.6);
    a.moving = true;
    return d;
  }

  executeAction(a, dt, env) {
    a.moving = false;
    const speedBase = (1.55 + a.genome.height * 0.45) * (0.88 + a.health / 600);
    let speed = speedBase;
    const s = a.sensed || this.sense(a);
    if (a.clan === 'outlaw' && !a.order && this.hasLaw('exile_outlaws') && !this.inSanctuary(a)) {
      const settlement = this.nearestClanSettlement(a, 9.5);
      if (settlement) {
        const dx = a.x - settlement.x, dz = a.z - settlement.z, len = Math.hypot(dx, dz) || 1;
        const tx = clamp(a.x + (dx / len) * 3.4, -WORLD_LIMIT, WORLD_LIMIT), tz = clamp(a.z + (dz / len) * 3.4, -WORLD_LIMIT, WORLD_LIMIT);
        this.moveToward(a, tx, tz, speedBase * 1.18, dt);
        a.action = 'flee'; a.working = 0; a.sprinting = false;
        return;
      }
    }
    // drop stale targets
    if (a.target) {
      if (a.targetKey === 'agent' && (a.target.dead || a.target === a)) { a.target = null; }
      else if (a.targetKey === 'animal' && !a.target.alive) { a.target = null; }
      else if (a.targetKey === 'resource' && (!a.target.alive || a.target.amount <= 0.03)) { a.target = null; }
      else if (a.targetKey === 'structure' && a.action === 'build' && a.target.built) { a.target = null; }
    }
    if (a.action === 'craft' && a.thinkTimer > 0.35) {
      // craft can be attempted without a target lock
    }
    if (a.action === 'flee') speed = speedBase * 1.42;
    else if (a.action === 'attack' && (a.targetKey === 'animal' || a.target)) speed = speedBase * 1.15;

    const dest = a.target ? this.targetPos(a) : a.targetPoint;
    if (!dest && a.action !== 'craft') {
      // nothing to go to: go home and re-think quickly
      const c = this.clanOf(a);
      if (c) this.moveToward(a, c.center[0] + Math.cos(a.id * 1.7) * 3, c.center[1] + Math.sin(a.id * 1.7) * 3, speed * 0.75, dt);
      if (a.thinkTimer > 0.25) a.thinkTimer = 0.25;
      a.stamina = Math.min(100, a.stamina + dt * 3);
      return;
    }
    const dx = dest ? dest.x - a.x : 0, dz = dest ? dest.z - a.z : 0, d = Math.hypot(dx, dz);

    switch (a.action) {
      case 'move': {
        if (a.targetPoint && d > 0.35) {
          this.moveToward(a, dest.x, dest.z, speed, dt);
          a.stamina -= dt * 1.6;
        } else {
          a.thinkTimer = Math.min(a.thinkTimer, 0.12);
        }
        break;
      }
      case 'forage': {
        const reach = a.targetKey === 'structure' ? 2.7 : 1.25;
        if (d > reach) { this.moveToward(a, dest.x, dest.z, speed, dt); a.stamina -= dt * 2.2 * (a.sprinting ? 1.8 : 1); }
        else if (a.target) {
          a.facing = Math.atan2(dx, dz);
          if (a.targetKey === 'resource') {
            const n = a.target;
            const take = Math.min(n.amount, dt * 0.95 * (0.75 + a.genome.muscle * 0.45));
            n.amount -= take; a.inv.food += take * (n.kind === 'berry' ? 1.35 : 1.15);
            if (n.amount <= 0.03) { n.alive = false; n.respawn = n.regrow; }
          } else if (a.targetKey === 'structure') {
            // farm yields grain
            const sFarm = a.target;
            if (sFarm.type === 'farm') {
              const bonus = this.weather.bountyT > 0 ? 1.5 : this.weather.droughtT > 0 ? 0.5 : 1;
              const take = dt * 0.55 * bonus * (this.seasonIndex === 3 ? 0.35 : 1) * this.farmYieldMult(sFarm);
              a.inv.food += take;
            }
          }
          a.hunger = Math.min(100, a.hunger + dt * 0.05);
          this.addReward(a, dt * 0.5);
          a.working = 0.4;
        } else {
          // reached wander point
          a.thinkTimer = Math.min(a.thinkTimer, 0.15);
        }
        break;
      }
      case 'gather': {
        if (a.targetKey === 'animal' && a.target) {
          if (d > 1.25) this.moveToward(a, dest.x, dest.z, speed * 1.12, dt);
          else {
            a.facing = Math.atan2(dx, dz); a.working = 0.4;
            if (a.attackCd <= 0) {
              a.attackCd = 0.95;
              const dmg = 3 + a.genome.muscle * 3 + (a.weapon ? WEAPONS[a.weapon].bonus * 2 : 0);
              this.damageAnimal(a.target, dmg, a);
            }
          }
        } else if (a.target && a.targetKey === 'resource') {
          if (d > 1.3) this.moveToward(a, dest.x, dest.z, speed, dt);
          else {
            const n = a.target;
            a.facing = Math.atan2(dx, dz);
            const mat = n.kind === 'tree' ? 'wood' : n.kind;
            const rate = (0.62 + a.genome.muscle * 0.5) * (this.weather.bountyT > 0 ? 1.3 : 1) * (this.knows.has('tools') ? 1.15 : 1) *
              ((n.kind === 'tree' || n.kind === 'stone' || n.kind === 'iron' || n.kind === 'clay') ? this.clanHaulMult(a.clan) : 1);
            const take = Math.min(n.amount, dt * rate);
            n.amount -= take;
            a.inv[mat] = Math.min(60, a.inv[mat] + take * (n.kind === 'tree' ? 1.35 : 1));
            if (n.amount <= 0.03) { n.alive = false; n.respawn = n.regrow; }
            this.addReward(a, dt * 0.22);
            a.working = 0.4;
            a.stamina -= dt * 2.5;
          }
        } else if (a.targetPoint) {
          if (d > 0.8) this.moveToward(a, dest.x, dest.z, speed * 0.86, dt);
          else a.thinkTimer = Math.min(a.thinkTimer, 0.2);
        } else {
          a.thinkTimer = Math.min(a.thinkTimer, 0.2);
        }
        break;
      }
      case 'rest': {
        const reach = a.targetKey === 'structure' ? (a.target.type === 'campfire' ? 2.3 : 2.8) : 0.6;
        if (d > reach) { this.moveToward(a, dest.x, dest.z, speed * 0.8, dt); }
        else {
          const warm = a.target && a.targetKey === 'structure';
          a.working = 0.5;
          a.stamina = Math.min(100, a.stamina + dt * (warm ? 17 : 9));
          a.health = Math.min(a.maxHealth, a.health + dt * (warm ? 0.65 : 0.15));
          a.cold = Math.max(0, a.cold - dt * (warm ? 13 : 1.6));
          a.hunger = Math.min(100, a.hunger + dt * 0.2);
          if (a.targetPoint) { a.sitting = true; }
          if (a.cold < 15 && a.stamina > 94 && a.health > 88 && a.thinkTimer > 0.2) a.thinkTimer = 0.25;
        }
        break;
      }
      case 'socialize': {
        if (a.targetKey === 'agent' && a.target && !a.target.dead) {
          if (d > 1.55) this.moveToward(a, dest.x, dest.z, speed * 0.95, dt);
          else {
            a.facing = Math.atan2(dx, dz); a.working = 0.35;
            this.socialInteraction(a, a.target, dt);
            if (a.thinkTimer > 0.3 && !(a.target.sex !== a.sex && a.target.age > 16 && a.age > 16)) a.thinkTimer = 0.3;
          }
        } else if (a.targetKey === 'structure' && a.target && a.target.type === 'shrine') {
          if (d > 4.4) this.moveToward(a, dest.x, dest.z, speed * 0.95, dt);
          else {
            a.facing = Math.atan2(dx, dz); a.working = 0.55;
            this.addReward(a, dt * 0.3);
            a.loyalty = Math.min(100, a.loyalty + dt * 0.12);
            this.religion.rites += dt * 0.35 * this.riteRate(a);
            a.ritualCount += dt;
            if (this.rand() < dt * 0.7) this.danceId = a.id;
            if (a.thinkTimer > 0.5) a.thinkTimer = 0.5;
          }
        } else if (a.targetKey === 'structure' && a.target && a.target.type === 'market') {
          // market-day gathering at the clan stall
          if (d > 2.5) this.moveToward(a, dest.x, dest.z, speed * 0.94, dt);
          else {
            a.facing = Math.atan2(dx, dz); a.working = 0.42;
            this.addReward(a, dt * 0.3);
            this.socialProximity(a, dt);
            if (this.rand() < dt * 0.5) this.danceId = a.id;
            if (a.thinkTimer > 0.55) a.thinkTimer = 0.55;
          }
        } else if (a.targetKey === 'resource' && a.target) {
          // ritual at a runestone
          if (d > 2.0) this.moveToward(a, dest.x, dest.z, speed * 0.92, dt);
          else {
            a.facing = Math.atan2(dx, dz); a.working = 0.6;
            this.religion.rites += dt * 0.9 * this.riteRate(a);
            a.ritualCount += dt;
            this.danceId = a.id;
            if (a.thinkTimer > 0.3) a.thinkTimer = 0.3;
            if (!this.knows.has('faith')) {
              const t = TECHS.faith;
              if (t.requires.every(req => this.knows.has(req)) && this.rand() < dt * 0.6) {
                agentTryFaith: {
                  if (TECHS.faith.requires.every(k => this.knows.has(k))) this.discoverTech('faith', a);
                }
              }
            }
          }
        } else if (a.targetPoint) {
          if (d > 0.8) this.moveToward(a, dest.x, dest.z, speed * 0.84, dt);
          else {
            // idle among neighbours: small reward for social contact, then re-think
            a.working = 0.25;
            if (this.nearClanmates(a, 5) >= 1) { this.addReward(a, dt * 0.25); a.loyalty = Math.min(100, a.loyalty + dt * 0.2); }
            this.socialProximity(a, dt);
            if (a.thinkTimer > 0.25) a.thinkTimer = 0.25;
          }
        }
        break;
      }
      case 'build': {
        const site = a.target && a.targetKey === 'structure' ? a.target : this.activeSite(a.clan);
        if (!site) { a.thinkTimer = Math.min(a.thinkTimer, 0.2); break; }
        const sdx = site.x - a.x, sdz = site.z - a.z, sd = Math.hypot(sdx, sdz);
        if (sd > 2.7) {
          this.moveToward(a, site.x, site.z, speed, dt);
        } else {
          a.facing = Math.atan2(sdx, sdz);
          a.working = 0.5;
          let deposited = false;
          for (const k of Object.keys(site.needs)) {
            const remain = site.needs[k] - site.have[k];
            if (remain > 0.001 && a.inv[k] > 0.01) {
              const give = Math.min(remain, a.inv[k], dt * 2.4 * this.clanHaulMult(a.clan));
              if (give > 0) { a.inv[k] -= give; site.have[k] += give; deposited = true; }
            }
          }
          const total = Object.values(site.needs).reduce((s, v) => s + v, 0);
          const done = Object.keys(site.needs).reduce((s, k) => s + Math.min(site.needs[k], site.have[k]), 0);
          site.progress = clamp(done / total, 0, 1);
          if (deposited) {
            a.stamina -= dt * 4;
            if (Math.floor(this.time * 2) !== Math.floor((this.time - dt) * 2)) site.version++;
            this.addReward(a, dt * 0.65);
            if (site.progress >= 0.999) {
              this.completeStructure(site);
              this.addReward(a, 2.8);
              site.version++;
              a.thinkTimer = Math.min(a.thinkTimer, 0.25);
            }
          } else {
            // empty-handed: wait briefly, then re-think
            if (a.thinkTimer > 0.3) a.thinkTimer = 0.3;
            this.addReward(a, -dt * 0.08);
          }
        }
        break;
      }
      case 'tend': {
        const corral = a.target && a.targetKey === 'structure' && a.target.type === 'corral' ? a.target : this.clanCorral(a.clan);
        if (!corral) { a.thinkTimer = Math.min(a.thinkTimer, 0.2); break; }
        const cdx = corral.x - a.x, cdz = corral.z - a.z, cd = Math.hypot(cdx, cdz);
        const reach = (STRUCTURES.corral?.radius || 3.0) + 1.4;
        if (cd > reach) {
          this.moveToward(a, corral.x, corral.z, speed * 0.86, dt);
          a.stamina -= dt * 1.2;
        } else {
          a.facing = Math.atan2(cdx, cdz);
          a.working = 0.5;
          a.stamina = Math.max(0, a.stamina - dt * 0.35);
          this.addReward(a, dt * 0.18);
          if (a.thinkTimer > 0.35) a.thinkTimer = 0.35;
        }
        break;
      }
      case 'study': {
        const site = a.target && a.targetKey === 'structure' ? a.target : this.callingSite(a);
        if (!site || !site.built) { a.thinkTimer = Math.min(a.thinkTimer, 0.25); break; }
        const reach = (STRUCTURES[site.type]?.radius || 2.5) + 1.6;
        if (d > reach) {
          this.moveToward(a, site.x, site.z, speed * 0.86, dt);
          a.stamina -= dt * 0.8;
        } else {
          a.moving = false; a.walkSpeed = 0;
          a.facing = Math.atan2(dx, dz);
          a.working = 0.55;
          a.thinkTimer = 0.45;
          this.addReward(a, dt * 0.12);
        }
        break;
      }
      case 'craft': {
        // move to context if needed
        const isNearTarget = !dest || d <= (a.targetKey === 'structure' ? 3.0 : a.targetKey === 'monolith' ? 3.2 : a.targetKey === 'resource' ? 2.2 : 0.7);
        if (!isNearTarget) { this.moveToward(a, dest.x, dest.z, speed, dt); }
        a.working = 0.45;
        a.stamina -= dt * 2.4;
        a.actionTimer -= dt;
        if (a.actionTimer <= 0) {
          a.actionTimer = 0.95 + this.rand() * 0.5;
          const discovered = this.tryDiscovery(a);
          if (!discovered) this.craftEquipment(a);
          if (a.action !== 'craft') a.thinkTimer = Math.min(a.thinkTimer, 0.25);
        }
        break;
      }
      case 'attack': {
        const t = a.target;
        if (!t) {
          if (a.targetPoint) {
            if (d > 1.2) this.moveToward(a, dest.x, dest.z, speed * 1.08, dt);
            else { a.thinkTimer = Math.min(a.thinkTimer, 0.25); this.addReward(a, -0.05); }
          } else a.thinkTimer = Math.min(a.thinkTimer, 0.2);
          break;
        }
        if (d > 1.55) { this.moveToward(a, dest.x, dest.z, speed * 1.12, dt); a.stamina -= dt * 3.2; }
        else {
          a.facing = Math.atan2(dx, dz); a.working = 0.4;
          if (a.attackCd <= 0) {
            a.attackCd = 1.25 + this.rand() * 0.35;
            a.stamina -= 3.4;
            if (a.targetKey === 'animal') {
              const dmg = 3.5 + a.genome.muscle * 3.5 + (a.weapon ? WEAPONS[a.weapon].bonus * 2 : 0);
              this.damageAnimal(t, dmg, a);
            } else if (a.targetKey === 'agent') {
              this.attackAgent(a, t);
            }
          }
          if (a.health < 30 && a.fear > 25) { a.thinkTimer = Math.min(a.thinkTimer, 0.1); }
        }
        break;
      }
      case 'flee': {
        if (a.targetPoint && d > 0.7) {
          this.moveToward(a, dest.x, dest.z, speed * 1.35, dt);
          a.stamina -= dt * 4.2;
        } else {
          a.thinkTimer = Math.min(a.thinkTimer, 0.25);
        }
        if (a.thinkTimer > 0.28 && a.fear < 12) a.thinkTimer = 0.28;
        break;
      }
      default:
        a.thinkTimer = Math.min(a.thinkTimer, 0.2);
    }
    a.stamina = clamp(a.stamina, 0, 100);
    a.sprinting = a.action === 'flee';
    if (a.thinkTimer <= 0) a.sitting = false;
  }

  socialInteraction(a, b, dt) {
    // Mating & family
    const opposite = a.sex !== b.sex && a.age > 15 && b.age > 15 && a.mateCd <= 0 && b.mateCd <= 0 && a.inv.food > 1 && b.inv.food > 1;
    if (opposite && Math.random() < dt * 1.7) {
      this.tryBirth(a.sex === 'f' ? a : b, a.sex === 'f' ? b : a);
      a.mateCd = b.mateCd = 20 + this.rand() * 16;
    }
    // Teaching: children and neighbours inherit curiosity / ritual habits.
    if (a.age < 16 && b.age > 16) { a.loyalty = Math.min(100, a.loyalty + dt * 0.25); }
    // Tribute when near a chief is handled in updateAgentStatus.
    const rune = this.nearestRune(a, 7);
    if (rune && this.knows.has('fire')) {
      this.danceId = a.id;
      a.working = 0.6;
      this.religion.rites += dt * 0.55 * this.riteRate(a);
      a.ritualCount += dt;
    }
    // A small social reward makes cooperation more likely to be reinforced.
    this.addReward(a, dt * 0.16);
  }

  socialProximity(a, dt) {
    const rune = this.nearestRune(a, 7);
    if (rune && this.knows.has('fire')) {
      this.danceId = a.id; a.working = 0.6; this.religion.rites += dt * 0.5 * this.riteRate(a); a.ritualCount += dt;
    }
  }

  spawnChild(mother, father) {
    if (this.aliveCount() >= MAX_POP) return null;
    const c = this.clanOf(mother);
    const genome = this.childGenome(mother.genome, father.genome);
    const brain = Brain.childFrom(mother.brain, father.brain, this.rand);
    const ang = this.rand() * 6.28;
    const x = clamp(mother.x + Math.cos(ang) * 0.7, -WORLD_LIMIT, WORLD_LIMIT), z = clamp(mother.z + Math.sin(ang) * 0.7, -WORLD_LIMIT, WORLD_LIMIT);
    const sex = this.rand() < 0.5 ? 'f' : 'm';
    const baby = this.createAgent({
      clan: mother.clan, x, z, sex, age: 0, genome, brain,
      generation: Math.max(mother.generation, father.generation) + 1,
      parents: [mother.id, father.id], hunger: 10 + this.rand() * 8, name: undefined,
    });
    baby.weapon = null; baby.inv.food = 0;
    mother.children.push(baby.id); father.children.push(baby.id);
    mother.health = Math.max(20, mother.health - 7);
    mother.hunger = Math.min(100, mother.hunger + 8);
    this.addReward(mother, 8, true); this.addReward(father, 6, true);
    const royalParent = (p) => p && (this.kingId === p.id || this.kingRegentId === p.id || this.clanMap[p.clan]?.leaderId === p.id || this.clanMap[p.clan]?.regentId === p.id || (p.dignity && (p.dignity.heir || p.dignity.crownHeir)));
    const royalBirth = royalParent(mother) || royalParent(father);
    const fatherClan = this.clanMap[father.clan];
    const crossHouse = !!fatherClan && father.clan !== mother.clan;
    const parentLine = crossHouse
      ? `${mother.name} of the ${c.name} and ${father.name} of the ${fatherClan.name}`
      : `${mother.name} and ${father.name} of the ${c.name}`;
    const firstBirth = this.first('first_birth', () => {});
    if (firstBirth) {
      this.log('A Child of the Kin', `${baby.name} is born to ${parentLine} — the first child of the valley, and the first born with a mind that is neither parent's.`, 'birth', true);
    } else if (royalBirth) {
      this.log('A Royal Birth', `${baby.name} is born to ${parentLine}. The clan marks the child as noble-born, and the line of succession stirs.${crossHouse ? ' Born of two houses, the child carries a claim through both parents.' : ''}`, 'birth', true);
    } else {
      this.log('A Birth in the Clan', `${baby.name} is born to ${parentLine}. Another mouth, another pair of hands.`, 'birth');
    }
    if (c.leaderId === mother.id || c.leaderId === father.id) this.declareHeirFor(c, { quiet: false });
    if (fatherClan && fatherClan.id !== c.id && fatherClan.leaderId === father.id) this.declareHeirFor(fatherClan, { quiet: false });
    if (this.kingId === mother.id || this.kingId === father.id) this.declareCrownHeir({ quiet: false });
    this.refreshTitles();
    return baby;
  }

  tryBirth(mother, father) {
    if (mother.age < 15 || mother.age > 45 || father.age < 15) return;
    if (mother.hunger > 74 || father.hunger > 80 || mother.health < 42) return;
    if (this.rand() > 0.82) return;
    this.spawnChild(mother, father);
  }

  damageAnimal(an, dmg, attacker) {
    an.health -= dmg;
    attacker.working = 0.4;
    if (an.health <= 0) {
      an.alive = false; an.respawn = 26 + this.rand() * 25;
      attacker.inv.food += (an.kind === 'ox' ? 7 : 4) + this.rand() * 2;
      attacker.inv.hide += an.hide;
      this.addReward(attacker, 2.6);
      this.blood.push({ id: this.bloodId++, x: an.x, z: an.z, r: 0.45 + this.rand() * 0.35, alpha: 0.55, born: this.time });
      this.bones.push({ id: this.boneId++, x: an.x, z: an.z, y: groundHeight(an.x, an.z), rot: this.rand() * 6.28, type: 'animal', born: this.time });
      this.first('first_hunt', () => this.log('First Blood on the Snow', `${attacker.name} brings down a wild beast with bare hands and stone. Meat and hide are shared; the hunters learn.`, 'hunt', true));
    } else {
      this.addReward(attacker, 0.35);
    }
  }

  attackAgent(a, b, scale = 1) {
    if (this.hasLaw('shrine_sanctuary') && (this.inSanctuary(a) || this.inSanctuary(b))) return;
    if (this.isTruceOfYears() && a.clan !== b.clan && a.clan !== 'outlaw' && b.clan !== 'outlaw') return;
    const w = a.weapon ? WEAPONS[a.weapon].bonus : 1;
    const base = 3.4 * (0.7 + a.genome.muscle * 0.75) * (0.7 + a.genome.height * 0.4);
    let dmg = base * w;
    if (b.age < 16) dmg *= 0.55;
    if (b.armor > 0) dmg *= 0.68;
    if (b.cloak) dmg *= 0.92;
    if (b.action === 'rest' && b.stamina < 35) dmg *= 1.12;
    // leaders & clan feuds are more vicious
    if (this.clanOf(a)?.leaderId === a.id) dmg *= 1.08;
    if (this.doctrineOf(a) === 'blood_sacrifice') dmg *= 1.12;
    dmg *= scale;
    b.health -= dmg;
    b.fear = Math.min(100, b.fear + 22 + dmg * 0.6);
    if (b.health < 55 && b.action !== 'flee') { b.fear = Math.max(b.fear, 80); b.thinkTimer = Math.min(b.thinkTimer, 0.12); }
    b.scars += 1;
    b.hunger = Math.min(100, b.hunger + 1);
    if (b.health > 0) this.onCombatSurvival(b, a);
    if (a.clan !== b.clan && a.clan !== 'outlaw' && b.clan !== 'outlaw') this.noteBorderIncident(a.clan, b.clan, 0.12);
    a.dominance = Math.min(100, a.dominance + 0.6);
    a.working = 0.42;
    this.blood.push({ id: this.bloodId++, x: b.x + (this.rand() - 0.5) * 0.4, z: b.z + (this.rand() - 0.5) * 0.4, r: 0.32 + this.rand() * 0.35, alpha: 0.58, born: this.time });
    if (this.blood.length > 95) this.blood.shift();
    this.addReward(a, 0.7);
    this.addReward(b, -1.6);
    // victim's kin may be drawn into a feud
    if (a.clan !== b.clan && a.clan !== 'outlaw' && b.clan !== 'outlaw') {
      const feudKey = [a.clan, b.clan].sort().join('|');
      if (!this.feuds.has(feudKey)) {
        this.setFeud(a.clan, b.clan, true, { quiet: true });
        const c1 = this.clanMap[a.clan], c2 = this.clanMap[b.clan];
        const logKey = `feud_kindle_${feudKey}_${Math.floor(this.time / 60)}`;
        if (c1 && c2 && !this.milestones.has(logKey)) {
          this.milestones.add(logKey);
          this.clanFeudsDeclared = (this.clanFeudsDeclared || 0) + 1;
          this.log('Clan Feud Declared', `${a.name} of the ${c1.name} strikes ${b.name} of the ${c2.name}. Old grievances are remembered, the ${c1.name} and the ${c2.name} are now in feud, and the two bands will bleed for it.`, 'war', true);
        }
      }
    }
    if (b.health <= 0) {
      this.killAgent(b, 'slain', a);
    }
  }

  aliveCount() {
    let n = 0;
    for (const a of this.agents) if (!a.dead) n++;
    return n;
  }

  killAgent(a, cause, killer = null) {
    if (a.dead) return;
    a.dead = true; a.deathCause = cause; a.health = 0; a.diedAt = this.time;
    a.working = 0; a.action = 'dead';
    if (a.spouseId || (this.marriages || []).some(m => m.active && (m.a === a.id || m.b === a.id))) this.endMarriagesWith(a, 'death');
    this.bones.push({ id: this.boneId++, x: a.x, z: a.z, y: groundHeight(a.x, a.z), rot: a.facing, type: 'human', born: this.time, clan: a.clan });
    if (this.bones.length > 70) this.bones.shift();
    if (killer) {
      killer.kills++;
      killer.dominance = Math.min(100, killer.dominance + 5);
      if (!killer.dead) this.onCombatSurvival(killer, a);
      this.addReward(killer, 6, true);
      killer.inv.food += a.inv.food * 0.6; a.inv.food *= 0.4;
      this.first('first_kill', () => this.log('The First Blood Feud', `${killer.name} kills ${a.name} of the ${this.clanMap[a.clan].name}. The valley learns that one hand can end another.`, 'war', true));
      const deadClan = this.clanMap[a.clan];
      if (this.kingId === a.id) {
        this.log('A Crown Falls', `${a.name}, High King of the valley, is slain by ${killer.name}.`, 'war', true);
      } else if (deadClan && deadClan.leaderId === a.id) {
        this.log('A Chief Falls', `${a.name}, Chief of the ${deadClan.name}, is slain by ${killer.name}. The clan looks to the heir.`, 'war', true);
      }
      if (cause === 'slain' && !killer.warbandId && !a.warbandId) {
        if (killer.clan === 'outlaw' && a.clan !== 'outlaw') {
          this.accuseAgent(killer, 'banditry', { victimName: a.name, victimClan: a.clan, detail: `slew ${a.name} of the ${this.clanMap[a.clan]?.name || 'clans'}` });
        } else if (killer.clan !== 'outlaw' && a.clan !== 'outlaw' && killer.clan !== a.clan) {
          const severity = (this.kingId === a.id || (deadClan && deadClan.leaderId === a.id)) ? 2 : 1;
          this.accuseAgent(killer, 'feud-kill', { victimName: a.name, victimClan: a.clan, severity, detail: `slew ${a.name} of the ${deadClan?.name || 'rival clan'}` });
        }
      }
    }
    // starvation / cold events occasionally
    if (cause === 'hunger' && this.time - this.lastDeathEvent > 7) {
      this.lastDeathEvent = this.time;
      this.log('The Belly Wins', `${a.name} starves. Another mouth is gone, and another lesson about the harvest is written in the mud.`, 'death');
    }
    if (a.clan === 'outlaw') { /* no clan structure */ }
    const clan = this.clanMap[a.clan];
    const isRuler = (clan && clan.leaderId === a.id) || this.kingId === a.id;
    const isRoyalKin = (clan && (clan.heirId === a.id || clan.regentId === a.id)) || this.kingHeirId === a.id || this.kingRegentId === a.id;
    if (isRuler || isRoyalKin) a.deadTitle = a.title || a.deadTitle || '';
    if (a.warbandId) this.onWarbandMemberDeath(a);
    this.handleSuccessionOnDeath(a);
    this.first('first_death', () => this.log('The First Grave', `${a.name} of the ${this.clanMap[a.clan]?.name || 'clanless'} dies (${cause}). The clan lays stones over the body and learns to mourn.`, 'death', true));
  }

  updateClans(dt) {
    // recompute population & food tallies, and choose a chief from the strongest claimant
    for (const c of this.clans) {
      let pop = 0, food = 0, structures = 0;
      for (const a of this.agents) {
        if (a.dead || a.clan !== c.id) continue;
        pop++; food += a.inv.food;
      }
      for (const s of this.structures) if (s.clan === c.id && s.built) structures++;
      c.pop = pop; c.food = Math.round(food); c.structures = structures;
      c.hidden = c.id === 'outlaw' && pop === 0;
      c.lastSiteCheck -= dt;
      if (c.id === 'outlaw' || pop === 0) continue;
      if (c.lastSiteCheck <= 0) {
        c.lastSiteCheck = 1.4;
        const site = this.activeSite(c.id);
        if (!site) {
          const want = this.wantedStructure(c.id);
          if (want) this.createSite(c, want.type, want.settlement);
        } else {
          // A new invention's home structure may be raised alongside older works at distant holdings.
          const home = this.clanSettlements(c.id)[0];
          const want = home ? this.wantedStructure(c.id) : null;
          if (want && STRUCTURES[want.type]?.invention && want.settlement &&
            (want.settlement.id || null) === (home.id || null) &&
            !this.structures.some(s => s.clan === c.id && s.type === want.type && (s.holdId || null) === (home.id || null))) {
            this.createSite(c, want.type, want.settlement);
          }
        }
      }
    }
    // chief election every second
    this.uz -= dt;
    if (this.uz <= 0) {
      this.uz = 1.1;
      this.assignChiefs(false);
      this.ensureHeirs();
      this.evaluateKingship();
      this.autoFeuds();
      this.updateFeuds();
      this.refreshTitles();
    }
  }

  // ---------------------------------------------------------------------------
  // Trade caravans, surplus ledger and market days
  // ---------------------------------------------------------------------------

  hasTradePact(a, b) {
    const p = this.tradePacts.get([a, b].sort().join('|'));
    return !!p && p.until > this.time;
  }

  relationOf(a, b) {
    return this.tradeRelations.get([a, b].sort().join('|')) ?? 50;
  }

  adjustRelation(a, b, delta) {
    if (!a || !b || a === b) return;
    const key = [a, b].sort().join('|');
    this.tradeRelations.set(key, clamp(this.relationOf(a, b) + delta, 0, 100));
  }

  formTradePact(a, b, opts = {}) {
    const key = [a, b].sort().join('|');
    const existing = this.tradePacts.get(key);
    if (existing && existing.until > this.time) { existing.until = Math.max(existing.until, this.time + PACTS_DURATION); return; }
    this.tradePacts.set(key, { since: this.time, until: this.time + PACTS_DURATION });
    const ca = this.clanMap[a], cb = this.clanMap[b];
    if (!ca || !cb || opts.silent) return;
    this.log('A Trade Pact Is Sworn', `${ca.name} and the ${cb.name} bind themselves to open stalls and safe roads. Pack-mules shall pass between them, and old quarrels are set aside while the pact holds.`, 'trade', true);
  }

  refreshTradeBook() {
    const clans = this.clans.filter(c => c.id !== 'outlaw' && !c.hidden);
    const stock = new Map();
    const totals = { food: 0, iron: 0, hide: 0 };
    let totalPop = 0;
    for (const c of clans) {
      const st = { food: 0, iron: 0, hide: 0 };
      for (const a of this.agents) {
        if (a.dead || a.clan !== c.id) continue;
        st.food += a.inv.food; st.iron += a.inv.iron; st.hide += a.inv.hide;
      }
      stock.set(c.id, st);
      totals.food += st.food; totals.iron += st.iron; totals.hide += st.hide;
      totalPop += c.pop;
    }
    const baseNeed = { food: 5, iron: 0.45, hide: 0.35 };
    for (const c of clans) {
      const st = stock.get(c.id);
      const pop = Math.max(1, c.pop);
      const prev = this.tradeBook.get(c.id) || {};
      const blank = () => ({ food: 0, iron: 0, hide: 0 });
      const entry = {
        sent: prev.sent || blank(), received: prev.received || blank(), lost: prev.lost || blank(),
        stock: {}, need: {}, surplus: {}, deficit: {}, updatedAt: this.time,
      };
      for (const g of TRADE_GOODS) {
        const avg = totalPop > 0 ? totals[g] / totalPop : 0;
        const target = Math.max(baseNeed[g], avg * 0.8);
        entry.stock[g] = st[g];
        entry.need[g] = target * pop;
        entry.surplus[g] = Math.max(0, st[g] - entry.need[g]);
        entry.deficit[g] = Math.max(0, entry.need[g] - st[g]);
      }
      this.tradeBook.set(c.id, entry);
    }
  }

  takeGoodFromClan(clanId, good, want) {
    let taken = 0;
    const holders = this.agents.filter(a => !a.dead && a.clan === clanId && a.inv[good] > 0.05).sort((a, b) => b.inv[good] - a.inv[good]);
    for (const a of holders) {
      if (taken >= want - 1e-6) break;
      const reserve = good === 'food' ? Math.min(a.inv.food, 1.2) : 0;
      const avail = Math.max(0, a.inv[good] - reserve);
      const t = Math.min(avail, want - taken);
      if (t > 0.001) { a.inv[good] -= t; taken += t; }
    }
    return taken;
  }

  giveGoodToClan(clanId, goods) {
    const targets = this.agents.filter(a => !a.dead && a.clan === clanId);
    if (!targets.length) return;
    for (const g of TRADE_GOODS) {
      const qty = goods[g] || 0;
      if (qty <= 0.001) continue;
      const share = qty / targets.length;
      for (const a of targets) a.inv[g] = Math.min(g === 'food' ? 999 : 60, a.inv[g] + share);
    }
  }

  openMarketDay() {
    const m = this.marketDay;
    m.active = true; m.startedAt = this.time; m.endsAt = this.time + MARKET_DURATION;
    m.nextAt = this.time + MARKET_INTERVAL; m.nextLaunchAt = this.time + 1.5; m.count++;
    const first = this.first('first_market_day', () => this.log('Market Day', 'Drums and hawkers call the kin-bands to their stalls. Awning cloth snaps in the wind, pack-mules are loaded with grain, iron and hides, and the valley’s paths fill with trade.', 'trade', true));
    if (!first) this.log('Market Day', 'The stalls open again. Surplus grain, iron and hides are heaped on the counters, and caravans are readied for clans whose stores run thin.', 'trade');
    this.refreshTradeBook();
    this.launchCaravans();
  }

  launchCaravans() {
    if (this.caravans.length >= 6) return;
    this.refreshTradeBook();
    const clans = this.clans.filter(c => c.id !== 'outlaw' && c.pop > 0);
    const minimums = { food: 6, iron: 1.5, hide: 1 };
    const caps = { food: 16, iron: 4, hide: 3 };
    for (const donor of clans) {
      if (this.caravans.length >= 6) break;
      const out = this.caravans.filter(c => c.from === donor.id).length;
      if (out >= 2) continue;
      const book = this.tradeBook.get(donor.id);
      if (!book) continue;
      const shippable = TRADE_GOODS.filter(g => book.surplus[g] >= minimums[g]);
      if (!shippable.length) continue;
      let best = null, bestScore = 0;
      for (const rec of clans) {
        if (rec.id === donor.id) continue;
        const key = [donor.id, rec.id].sort().join('|');
        if (this.feuds.has(key) && !this.hasTradePact(donor.id, rec.id)) continue;
        if (this.caravans.some(c => c.from === donor.id && c.to === rec.id)) continue;
        const rb = this.tradeBook.get(rec.id);
        if (!rb) continue;
        let score = 0;
        for (const g of shippable) if (rb.deficit[g] > 0.25) score += Math.min(rb.deficit[g], caps[g]);
        if (score > bestScore) { bestScore = score; best = rec; }
      }
      if (!best) continue;
      const rb = this.tradeBook.get(best.id);
      const goods = {};
      for (const g of shippable) {
        if (rb.deficit[g] <= 0.25) continue;
        const qty = Math.min(book.surplus[g], rb.deficit[g], caps[g]);
        if (qty < (g === 'food' ? 2 : 0.5)) continue;
        const taken = this.takeGoodFromClan(donor.id, g, qty);
        if (taken > 0.05) goods[g] = taken;
      }
      if (!Object.keys(goods).length) { this.refreshTradeBook(); continue; }
      for (const g of Object.keys(goods)) book.sent[g] = (book.sent[g] || 0) + goods[g];
      this.spawnCaravan(donor, best, goods);
      this.refreshTradeBook();
    }
  }

  spawnCaravan(donor, receiver, goods) {
    const fromStall = this.clanMarket(donor.id);
    const toStall = this.clanMarket(receiver.id);
    const start = fromStall ? { x: fromStall.x, z: fromStall.z } : { x: donor.center[0], z: donor.center[1] };
    const end = toStall ? { x: toStall.x, z: toStall.z } : { x: receiver.center[0], z: receiver.center[1] };
    const dx = end.x - start.x, dz = end.z - start.z, len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len, nz = dx / len;
    const wave = (this.rand() < 0.5 ? -1 : 1) * (2.2 + this.rand() * 2);
    const p1 = { x: start.x + dx * 0.3 + nx * wave, z: start.z + dz * 0.3 + nz * wave };
    const p2 = { x: start.x + dx * 0.68 + nx * wave * 0.75, z: start.z + dz * 0.68 + nz * wave * 0.75 };
    for (const p of [start, p1, p2, end]) {
      const d = Math.hypot(p.x, p.z);
      if (d > WORLD_LIMIT - 2) { p.x = (p.x / d) * (WORLD_LIMIT - 2); p.z = (p.z / d) * (WORLD_LIMIT - 2); }
    }
    const c = {
      id: this.caravanId++, from: donor.id, to: receiver.id, goods,
      x: start.x, z: start.z, y: groundHeight(start.x, start.z),
      path: [start, p1, p2, end], seg: 1, speed: 1.55 + this.rand() * 0.3,
      facing: Math.atan2(dx, dz), walkPhase: 0, createdAt: this.time, checkT: 0,
    };
    this.caravans.push(c);
    const first = this.first('first_caravan', () => this.log('The First Caravan', `Pack-mules of the ${donor.name}, laden with ${tradeGoodsText(goods)}, set out along the valley path for the ${receiver.name} stalls. Their bells can be heard long before the cart crests the rise.`, 'trade', true));
    if (!first) this.log('A Caravan Sets Out', `Mules of the ${donor.name} leave the stalls bound for the ${receiver.name}, carrying ${tradeGoodsText(goods)}.`, 'trade');
    return c;
  }

  updateTrade(dt) {
    const m = this.marketDay;
    if (!m.active && this.time >= m.nextAt) this.openMarketDay();
    else if (m.active) {
      if (this.time >= m.endsAt) {
        m.active = false;
      } else if (this.time >= m.nextLaunchAt) {
        m.nextLaunchAt = this.time + 6;
        this.launchCaravans();
      }
    }
    this.tradeT -= dt;
    if (this.tradeT <= 0) { this.tradeT = 1.5; this.refreshTradeBook(); }
    this.marketT -= dt;
    if (m.active && this.marketT <= 0) {
      this.marketT = 0.5;
      for (const a of this.agents) {
        if (a.dead || a.clan === 'outlaw') continue;
        const market = this.clanMarket(a.clan);
        if (market && (a.x - market.x) ** 2 + (a.z - market.z) ** 2 < 32) {
          a.loyalty = Math.min(100, a.loyalty + 0.25);
          this.addReward(a, 0.18);
        }
      }
    }
    this.updateCaravans(dt);
  }

  updateFrontierMarket(dt) {
    const fm = this.frontierMarket;
    if (!fm) return;
    this.frontierMarketT -= dt;
    if (this.frontierMarketT > 0) return;
    this.frontierMarketT = 0.75;
    const r2 = fm.radius * fm.radius;
    for (const a of this.agents) {
      if (a.dead || a.clan === 'outlaw') continue;
      if ((a.x - fm.x) ** 2 + (a.z - fm.z) ** 2 > r2) continue;
      let traded = false;
      // Barter surplus flint (stone) and timber (wood) into neutral market stock.
      for (const [mat, stockKey] of [['stone', 'flint'], ['wood', 'timber']]) {
        if (a.inv[mat] <= 1.1) continue;
        const qty = Math.min(1.0, a.inv[mat] - 0.6);
        if (qty <= 0.05) continue;
        a.inv[mat] -= qty;
        fm.stock[stockKey] = (fm.stock[stockKey] || 0) + qty;
        if (a.inv.food < 2.2 && (fm.stock.grain || 0) > 0.1) {
          const give = Math.min(fm.stock.grain, qty * 1.15);
          fm.stock.grain -= give; a.inv.food += give;
          a.hunger = Math.max(0, a.hunger - give * 8);
        }
        if (a.inv.iron < 0.45 && (fm.stock.iron || 0) > 0.05) {
          const give = Math.min(fm.stock.iron, qty * 0.35);
          fm.stock.iron -= give; a.inv.iron += give;
        }
        traded = true;
      }
      // Clans with surplus grain may buy flint and timber from the neutral stalls.
      if (a.inv.food > 2.7 && (a.inv.wood < 1.2 || a.inv.stone < 1.2)) {
        const qty = Math.min(0.7, a.inv.food - 1.8);
        if (qty > 0.05) {
          let bought = false;
          if (a.inv.wood < 1.2 && (fm.stock.timber || 0) > 0.08) {
            const give = Math.min(fm.stock.timber, qty * 0.8);
            fm.stock.timber -= give; a.inv.wood += give; bought = true;
          }
          if (a.inv.stone < 1.2 && (fm.stock.flint || 0) > 0.08) {
            const give = Math.min(fm.stock.flint, qty * 0.8);
            fm.stock.flint -= give; a.inv.stone += give; bought = true;
          }
          if (bought) { a.inv.food -= qty; traded = true; }
        }
      }
      if (!traded) continue;
      fm.trades++;
      this.frontierBarters = (this.frontierBarters || 0) + 1;
      fm.lastTradeAt = this.time;
      a.loyalty = Math.min(100, a.loyalty + 0.7);
      this.addReward(a, 0.75);
      if (fm.lastClan && fm.lastClan !== a.clan) this.adjustRelation(fm.lastClan, a.clan, 2.0);
      fm.lastClan = a.clan;
      this.first('frontier_barter', () => this.log('Barter at the Frontier', `${a.name} of the ${this.clanMap[a.clan]?.name || 'clans'} barters surplus flint and timber at the neutral Frontier Market beside the central crossing. The stalls belong to no banner, and dealings here are watched by all three hearths.`, 'trade', true));
    }
  }

  updateCaravans(dt) {
    for (let i = this.caravans.length - 1; i >= 0; i--) {
      const c = this.caravans[i];
      const target = c.path[c.seg];
      if (!target) { this.caravans.splice(i, 1); continue; }
      const dx = target.x - c.x, dz = target.z - c.z, d = Math.hypot(dx, dz);
      const road = (this.clanKnowsInvention(c.from, 'stone_roads') || this.clanKnowsInvention(c.to, 'stone_roads')) ? 1.22 : 1;
      const step = c.speed * dt * (this.env.mud > 0.4 ? 0.86 : 1) * road;
      if (d > 0.001) {
        c.facing = Math.atan2(dx, dz);
        const move = Math.min(d, step);
        c.x += (dx / d) * move; c.z += (dz / d) * move;
        c.walkPhase += move * 2.4;
      }
      if (c.seg >= c.path.length - 1 && d <= Math.max(step, 0.05)) {
        this.arriveCaravan(c, i);
        continue;
      }
      if (d <= Math.max(step, 0.02)) c.seg++;
      c.y = groundHeight(c.x, c.z);
      c.checkT -= dt;
      if (c.checkT <= 0) {
        c.checkT = 0.4;
        const robber = this.findCaravanRobber(c);
        if (robber && this.rand() < (robber.clan === 'outlaw' ? 0.42 : 0.32)) {
          this.robCaravan(c, robber, i);
        }
      }
    }
  }

  findCaravanRobber(c) {
    let best = null, bestD = 2.7 * 2.7;
    for (const a of this.agents) {
      if (a.dead || a.age < 14) continue;
      if (a.clan === c.from || a.clan === c.to) continue;
      let hostile = a.clan === 'outlaw';
      if (!hostile) {
        hostile = this.feuds.has([a.clan, c.from].sort().join('|')) || this.feuds.has([a.clan, c.to].sort().join('|'));
      }
      if (!hostile) continue;
      const d = (a.x - c.x) ** 2 + (a.z - c.z) ** 2;
      if (d < bestD) { bestD = d; best = a; }
    }
    return best;
  }

  robCaravan(c, robber, idx) {
    const stolen = {};
    for (const g of Object.keys(c.goods)) {
      const qty = c.goods[g];
      const keep = qty * 0.35;
      const take = Math.max(0, qty - keep);
      if (take <= 0.01) continue;
      robber.inv[g] = Math.min(g === 'food' ? 999 : 60, robber.inv[g] + take);
      stolen[g] = take;
    }
    this.caravans.splice(idx, 1);
    this.addReward(robber, 1.6);
    const fromClan = this.clanMap[c.from], toClan = this.clanMap[c.to], robberClan = this.clanMap[robber.clan];
    const book = this.tradeBook.get(c.from);
    if (book) { book.lost = book.lost || { food: 0, iron: 0, hide: 0 }; for (const g of Object.keys(stolen)) book.lost[g] = (book.lost[g] || 0) + stolen[g]; }
    if (robber.clan !== 'outlaw') {
      this.adjustRelation(c.from, robber.clan, -14);
      this.adjustRelation(c.to, robber.clan, -8);
    } else {
      robber.robberies = (robber.robberies || 0) + 1;
      this.accuseAgent(robber, 'banditry', { victimName: toClan ? toClan.name : '', victimClan: c.to || null, detail: `robbed a ${fromClan ? fromClan.name : 'valley'} pack-train` });
    }
    const who = robber.clan === 'outlaw' ? `${robber.name} and the outlaws of the dark wood` : `${robber.name} of the ${robberClan ? robberClan.name : 'rival band'}`;
    const text = `${who} fall upon the ${fromClan ? fromClan.name : 'clan'} pack-train bound for the ${toClan ? toClan.name : 'next camp'}, seizing ${tradeGoodsText(stolen)}. The rest is scattered in the mud.`;
    this.tradeHistory.unshift({ time: this.time, type: 'raid', text: `Caravan robbed: ${tradeGoodsText(stolen)} taken by ${robber.clan === 'outlaw' ? 'outlaws' : (robberClan ? robberClan.name : 'rivals')}.` });
    if (this.tradeHistory.length > 8) this.tradeHistory.length = 8;
    this.first('first_caravan_robbed', () => this.log('A Caravan Is Plundered', text, 'raid', true)) || this.log('A Caravan Is Plundered', text, 'raid');
  }

  arriveCaravan(c, idx) {
    this.caravans.splice(idx, 1);
    const fromClan = this.clanMap[c.from], toClan = this.clanMap[c.to];
    if (!fromClan || !toClan) return;
    const goodsTotal = Object.values(c.goods || {}).reduce((s, v) => s + (Number(v) || 0), 0);
    this.addTreasury(2 + goodsTotal * 0.35, 'toll');
    this.giveGoodToClan(c.to, c.goods);
    const book = this.tradeBook.get(c.to);
    if (book) { book.received = book.received || { food: 0, iron: 0, hide: 0 }; for (const g of Object.keys(c.goods)) book.received[g] = (book.received[g] || 0) + c.goods[g]; }
    this.adjustRelation(c.from, c.to, 10);
    if (this.rand() < 0.35) this.spreadInvention(c.from, c.to, 'trade');
    const key = [c.from, c.to].sort().join('|');
    const rec = this.tradeRecords.get(key) || { trades: 0, since: this.time, lastAt: 0 };
    rec.trades++; rec.lastAt = this.time;
    this.tradeRecords.set(key, rec);
    const rel = this.relationOf(c.from, c.to);
    if (!this.hasTradePact(c.from, c.to) && (rec.trades >= 2 || rel >= 72)) this.formTradePact(c.from, c.to);
    else if (this.hasTradePact(c.from, c.to)) { const p = this.tradePacts.get(key); if (p) p.until = Math.max(p.until, this.time + PACTS_DURATION); }
    this.tradeHistory.unshift({ time: this.time, type: 'trade', text: `${toClan.name} receives ${tradeGoodsText(c.goods)} from the ${fromClan.name}.` });
    if (this.tradeHistory.length > 8) this.tradeHistory.length = 8;
    const text = `Pack-mules from the ${fromClan.name} reach the ${toClan.name} stalls with ${tradeGoodsText(c.goods)}. Hands unload the cart, the ledger is marked, and the two bands part on friendlier terms.`;
    this.first('first_caravan', () => this.log('The First Caravan', text, 'trade', true)) || this.log('Caravan Arrives', text, 'trade');
  }

  tradeReport() {
    const nameOf = id => this.clanMap[id]?.name || id;
    const clans = this.clans.filter(c => c.id !== 'outlaw' && !c.hidden).map(c => {
      const b = this.tradeBook.get(c.id);
      return {
        id: c.id, name: c.name, tint: c.tint, pop: c.pop,
        hasMarket: !!this.clanMarket(c.id),
        stock: b ? b.stock : { food: 0, iron: 0, hide: 0 },
        surplus: b ? b.surplus : { food: 0, iron: 0, hide: 0 },
        deficit: b ? b.deficit : { food: 0, iron: 0, hide: 0 },
        sent: b ? b.sent : { food: 0, iron: 0, hide: 0 },
        received: b ? b.received : { food: 0, iron: 0, hide: 0 },
      };
    });
    const pacts = [];
    for (const [key, p] of this.tradePacts) {
      if (p.until <= this.time) continue;
      const [a, b] = key.split('|');
      pacts.push({ a: nameOf(a), b: nameOf(b), until: p.until });
    }
    return {
      marketDay: { active: this.marketDay.active, endsAt: this.marketDay.endsAt, nextAt: this.marketDay.nextAt, count: this.marketDay.count },
      clans,
      caravans: this.caravans.map(c => ({ id: c.id, from: nameOf(c.from), to: nameOf(c.to), goods: c.goods })),
      pacts,
      history: this.tradeHistory.slice(0, 4),
    };
  }

  // ---------------------------------------------------------------------------
  // Feudal holdings, lords and fealty
  // ---------------------------------------------------------------------------

  holdingById(id) { return this.holdingMap[id] || null; }

  holdingLordTitle(h, lord = null) {
    if (!lord && h.lordId) lord = this.agent(h.lordId);
    if (!lord) return h.kind === 'seat' ? 'Chief' : 'Lord';
    const clan = h.ownerClan ? this.clanMap[h.ownerClan] : null;
    if (h.kind === 'seat' && clan && clan.leaderId === lord.id) return `Chief of ${h.name}`;
    return `${lord.sex === 'f' ? 'Lady' : 'Lord'} of ${h.name}`;
  }

  liegeName() {
    const king = this.kingId ? this.agent(this.kingId) : null;
    return king && !king.dead ? `High King ${king.name}` : 'the High Crown';
  }

  initialHoldingLoyalty(lord) {
    return clamp(48 + (lord ? (lord.genome.loyalty - 0.5) * 30 + (lord.loyalty - 50) * 0.15 : 0) + this.rand() * 8, 32, 76);
  }

  initialHoldingAmbition(lord) {
    return clamp(22 + (lord ? lord.genome.dominance * 32 + lord.genome.greed * 22 : 15) + this.rand() * 8, 8, 82);
  }

  pickHoldingLord(clanId, excludeIds = null, usedIds = null, preferLeader = false) {
    const clan = this.clanMap[clanId];
    if (!clan) return null;
    const candidates = this.agents.filter(a => !a.dead && a.clan === clanId && a.age >= 16 && !(excludeIds && excludeIds.has(a.id)));
    if (!candidates.length) return null;
    if (preferLeader) {
      const lead = clan.leaderId ? this.agent(clan.leaderId) : null;
      if (lead && !lead.dead && lead.clan === clanId && !(excludeIds && excludeIds.has(lead.id))) return lead;
    }
    let pool = candidates.filter(a => !usedIds || !usedIds.has(a.id));
    if (!pool.length) pool = candidates;
    const notKing = pool.filter(a => a.id !== this.kingId);
    if (notKing.length) pool = notKing;
    pool.sort((a, b) => this.meritScore(b) - this.meritScore(a));
    if (!preferLeader) {
      const noble = pool.find(a => a.id !== clan.leaderId && a.id !== clan.heirId && a.id !== clan.regentId);
      if (noble) return noble;
      const notLeader = pool.find(a => a.id !== clan.leaderId);
      if (notLeader) return notLeader;
    }
    return pool[0] || null;
  }

  setupHoldings() {
    if (this.holdingsReady) return;
    const used = new Set();
    for (const def of HOLDING_DEFS) {
      const owner = def.clan ? this.clanMap[def.clan] : null;
      let lord = null;
      if (def.kind === 'seat') lord = owner && owner.leaderId ? this.agent(owner.leaderId) : null;
      if (lord && (lord.dead || lord.clan !== def.clan)) lord = null;
      if (!lord && def.clan) {
        lord = this.pickHoldingLord(def.clan, null, used, def.kind === 'seat');
        if (!lord) lord = this.pickHoldingLord(def.clan, null, null, false);
      }
      if (lord) used.add(lord.id);
      const claimed = !!def.clan;
      const h = {
        id: def.id, name: def.name, kind: def.kind, x: def.x, z: def.z,
        ownerClan: def.clan || null, lordId: lord ? lord.id : null,
        charter: false, taxRate: 1, fealty: claimed ? 'sworn' : 'unclaimed',
        loyalty: claimed ? this.initialHoldingLoyalty(lord) : 0, ambition: claimed ? this.initialHoldingAmbition(lord) : 0,
        wealth: claimed ? 9 + this.rand() * 7 : 0, fort: 0, garrison: claimed ? (def.id === 'stoneford' ? 3 : 2) : 0, muster: 0, musterUntil: 0,
        guardIds: [],
        levyCalledUntil: 0, levyReadyAt: 0, levyCount: 0, leviesRaised: 0,
        taxArrears: 0, taxesPaid: 0, lastTaxDue: 0, lastTaxPaid: 0,
        nextTaxAt: this.time + 22 + this.rand() * 10,
        nextThinkAt: this.time + 4 + this.rand() * 6,
        lastRoyalAt: this.time, refuseSince: 0, rebelSince: 0, defectAt: 0,
        crownDomain: false, lordSince: this.time, lastMusterLog: -999,
      };
      this.holdings.push(h);
      this.holdingMap[h.id] = h;
    }
    this.holdingsReady = true;
    this.lastKingIdForHoldings = this.kingId;
    this.refreshTitles();
    const ownedCount = HOLDING_DEFS.filter(d => d.clan).length;
    const openCount = HOLDING_DEFS.length - ownedCount;
    this.log('The Valley Is Divided', `${HOLDING_DEFS.length} holdings are marked across the valley — Emberhold, Dunmoor, Cinderfell, Stoneford, Frostmere and Mistwood are held by the three clans, while ${openCount} more lie open and unclaimed. Each chief or lord swears fealty to the High Crown, owing dues and warriors when the Crown calls, and any house strong enough may claim the open land.`, 'politics', true);
  }

  assignHoldingGuard(h, count = 3, opts = {}) {
    if (!h || !h.ownerClan) return 0;
    const valid = (h.guardIds || []).map(id => this.agent(id)).filter(a => a && !a.dead && a.clan === h.ownerClan);
    const need = Math.max(0, count - valid.length);
    if (need > 0) {
      const used = new Set(valid.map(a => a.id));
      const otherLords = new Set(this.holdings.filter(x => x !== h && x.lordId).map(x => x.lordId));
      const clan = this.clanMap[h.ownerClan];
      const pool = this.agents.filter(a =>
        !a.dead && a.clan === h.ownerClan && a.age >= 16 && !used.has(a.id) &&
        a.id !== clan?.leaderId && a.id !== clan?.heirId && a.id !== h.lordId && !otherLords.has(a.id) &&
        !a.warbandId && !a.mootId && !a.festivalId && !a.missionary && !a.guardHolding
      ).sort((a, b) => ((b.weapon ? 1 : 0) - (a.weapon ? 1 : 0)) || ((b.genome.muscle + b.age * 0.01) - (a.genome.muscle + a.age * 0.01)) || (a.id - b.id));
      for (const a of pool.slice(0, need)) {
        a.guardHolding = h.id;
        const ang = valid.length * 2.094 + 0.6;
        a.guardPost = { x: clamp(h.x + Math.cos(ang) * 2.2, -WORLD_LIMIT, WORLD_LIMIT), z: clamp(h.z + Math.sin(ang) * 2.2, -WORLD_LIMIT, WORLD_LIMIT) };
        if (opts.move) {
          a.x = a.guardPost.x; a.z = a.guardPost.z; a.y = groundHeight(a.x, a.z);
          a.action = 'idle'; a.moving = false; a.walkSpeed = 0; a.thinkTimer = 1.5 + this.rand();
        }
        valid.push(a);
        used.add(a.id);
      }
    }
    h.guardIds = valid.map(a => a.id);
    if (h.id === 'stoneford') h.garrison = Math.max(3, h.garrison || 0, valid.length);
    else h.garrison = Math.max(h.garrison || 0, valid.length);
    return valid.length;
  }

  assignInitialStonefordGuard() {
    const h = this.holdings.find(x => x.id === 'stoneford');
    if (!h) return 0;
    // Ash Ravens assign an immediate minimum 3-agent defensive guard to Stoneford at spawn.
    this.assignHoldingGuard(h, 3, { move: true, trait: true });
    h.initialGarrison = 3;
    h.garrison = Math.max(3, h.guardIds.length || 0);
    return h.garrison;
  }

  ensureHoldingGuards() {
    for (const h of this.holdings) {
      if (!h.guardIds || !h.guardIds.length) continue;
      const target = h.id === 'stoneford' ? 3 : h.guardIds.length;
      this.assignHoldingGuard(h, target);
    }
  }

  livingGuardCount(h) {
    if (!h || !h.guardIds) return 0;
    let n = 0;
    for (const id of h.guardIds) {
      const a = this.agent(id);
      if (a && !a.dead && a.clan === h.ownerClan) n++;
    }
    return n;
  }

  holdingTaxDue(h) {
    return (0.55 + h.wealth * 0.025 + h.fort * 0.12) * (h.taxRate || 1) * (h.charter ? 1 : 0.5) * (h.kind === 'seat' ? 1.15 : 0.85);
  }

  holdingLevyDue(h) {
    return Math.max(1, Math.floor((h.garrison || 0) * (h.charter ? 0.32 : 0.18)));
  }

  ensureHoldings(log = true) {
    if (!this.holdings || !this.holdings.length) return;
    let dirty = false;
    const assignedNow = new Set();
    for (const h of this.holdings) {
      const current = h.lordId ? this.agent(h.lordId) : null;
      if (current && !current.dead) continue;
      if (h.lordId && (!current || current.dead)) {
        if (log && current) this.log('A Lord Dies', `${current.name}, ${this.holdingLordTitle(h, current)}, has died. ${h.name} waits for a new lord to take up the seat.`, 'succession');
        h.lordId = null;
        dirty = true;
      }
      if (!h.ownerClan || h.crownDomain) continue;
      const clan = this.clanMap[h.ownerClan];
      if (!clan || clan.pop <= 0) continue;
      const used = new Set(assignedNow);
      for (const x of this.holdings) {
        if (x === h || !x.lordId) continue;
        const xl = this.agent(x.lordId);
        if (xl && !xl.dead) used.add(x.lordId);
      }
      let next = null;
      if (h.kind === 'seat' && clan.leaderId) {
        const leader = this.agent(clan.leaderId);
        if (leader && !leader.dead && leader.clan === h.ownerClan) next = leader;
      }
      if (!next) next = this.pickHoldingLord(h.ownerClan, null, used, false);
      if (next) {
        assignedNow.add(next.id);
        h.lordId = next.id;
        h.fealty = 'sworn';
        h.loyalty = this.initialHoldingLoyalty(next) + (h.charter ? 8 : 0);
        h.ambition = this.initialHoldingAmbition(next);
        h.lordSince = this.time;
        h.lastRoyalAt = this.time;
        h.refuseSince = 0; h.rebelSince = 0;
        if (log) this.log('A New Lord Is Sworn', `${next.name} takes up ${h.name} as ${this.holdingLordTitle(h, next)} and swears fealty to ${this.liegeName()}, owing dues and warriors in exchange for the holding’s protection.`, 'politics');
        dirty = true;
      }
    }
    if (dirty) this.refreshTitles();
  }

  setHoldingFealty(h, fealty, opts = {}) {
    const prev = h.fealty;
    if (prev === fealty) return;
    h.fealty = fealty;
    h.since = this.time;
    const lord = h.lordId ? this.agent(h.lordId) : null;
    const lordName = lord && !lord.dead ? lord.name : 'the lord';
    if (fealty === 'refusing') {
      h.refuseSince = this.time;
      this.log('Taxes Withheld', `${lordName} of ${h.name} refuses to pay dues to ${this.liegeName()}. Grievances go unanswered, and the holding keeps its grain and silver.`, 'politics', true);
    } else if (fealty === 'rebellious') {
      h.rebelSince = this.time;
      h.muster = Math.min(4, 1 + Math.floor((h.garrison || 2) / 4));
      h.musterUntil = this.time + 50;
      this.log('A Lord Rebels', `${lordName} of ${h.name} renounces their oath to ${this.liegeName()} and raises retainers in open revolt. Dues are withheld until the quarrel is settled or the lord is pardoned.`, 'politics', true);
    } else if (fealty === 'sworn') {
      h.refuseSince = 0; h.rebelSince = 0;
      if (!opts.quiet && (prev === 'refusing' || prev === 'rebellious' || prev === 'independent')) {
        this.log('An Oath Is Renewed', `${h.name} returns to its fealty. ${lordName} swears again to ${this.liegeName()}, and the dues of the holding resume.`, 'politics');
      }
    }
  }

  defectHolding(h) {
    const lord = h.lordId ? this.agent(h.lordId) : null;
    const oldOwner = h.ownerClan;
    const oldName = oldOwner && this.clanMap[oldOwner] ? this.clanMap[oldOwner].name : 'the Crown';
    let target = null;
    if (this.kingCrisis) {
      for (const cl of this.kingCrisis.claimants) {
        const a = this.agent(cl.id);
        if (a && !a.dead && a.clan !== oldOwner) { target = this.clanMap[a.clan]; break; }
      }
    }
    if (!target) {
      const others = this.clans.filter(c => c.id !== 'outlaw' && !c.hidden && c.pop > 0 && c.id !== oldOwner && c.leaderId && this.agent(c.leaderId) && !this.agent(c.leaderId).dead);
      others.sort((a, b) => (b.pop + b.structures * 2) - (a.pop + a.structures * 2));
      target = others[0] || null;
    }
    h.charter = false; h.taxArrears = 0; h.refuseSince = 0; h.rebelSince = 0; h.defectAt = this.time;
    h.loyalty = 58; h.lastRoyalAt = this.time;
    if (target) {
      const targetLeader = target.leaderId ? this.agent(target.leaderId) : null;
      h.ownerClan = target.id;
      h.fealty = 'sworn';
      this.log('A Lord Defects', `${lord ? lord.name : 'The lord'} of ${h.name} turns from ${oldName} and swears fealty to the ${target.name}${targetLeader ? ' and its chief ' + targetLeader.name : ''}. The holding’s banner changes, and its dues now flow to a new liege.`, 'politics', true);
    } else {
      h.fealty = 'independent';
      this.log('A Lord Renounces the Crown', `${lord ? lord.name : 'The lord'} of ${h.name} casts off all oaths. ${h.name} stands alone, paying dues to no liege and answering no levy.`, 'politics', true);
    }
    if (lord) h.ambition = clamp(h.ambition - 6, 0, 100);
    this.refreshTitles();
  }

  lordAutonomy(h, lord, neglected) {
    const owner = h.ownerClan ? this.clanMap[h.ownerClan] : null;
    let feudWith = null;
    if (owner) {
      for (const key of this.feuds) {
        const [a, b] = key.split('|');
        if (a === owner.id) { feudWith = b; break; }
        if (b === owner.id) { feudWith = a; break; }
      }
    }
    const restless = h.fealty === 'rebellious' || h.fealty === 'refusing';
    // Build: lords invest their wealth in watchtowers and stronger defenses.
    if (h.wealth >= 13 && h.fort < 3 && (this.feuds.size > 0 || h.ambition > 55 || h.fort === 0)) {
      h.wealth -= 10; h.fort += 1;
      const key = `hold_fort_${h.id}_${h.fort}`;
      if (!this.milestones.has(key)) {
        this.milestones.add(key);
        this.log('A Lord Builds', `${lord.name} of ${h.name} sets hands to ${h.fort === 1 ? 'a watchtower and palisade' : 'higher walls and a stone watch-post'}, strengthening the holding’s defenses.`, 'build');
      }
      return;
    }
    // Muster: feuds or a broken oath bring out the lord's retainers.
    if ((!h.musterUntil || h.musterUntil <= this.time) && (feudWith || restless) && (h.garrison || 0) >= 3 && this.rand() < 0.45) {
      const targetHold = feudWith ? this.holdings.find(x => x.ownerClan === feudWith && x.lordId) : null;
      const tx = targetHold ? targetHold.x : (owner ? owner.center[0] : h.x);
      const tz = targetHold ? targetHold.z : (owner ? owner.center[1] : h.z);
      const clanId = owner ? owner.id : lord.clan;
      const pool = this.agents.filter(a => !a.dead && a.clan === clanId && a.age >= 15 && !a.order && !a.warbandId && !a.mootId && !a.festivalId && !a.missionary && a.clanRole !== 'herder')
        .sort((a, b) => ((b.weapon ? 1 : 0) - (a.weapon ? 1 : 0)) || (Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(b.x - h.x, b.z - h.z)));
      const squad = pool.slice(0, Math.min(2, 1 + Math.floor((h.garrison || 3) / 4) + (restless ? 1 : 0))).map(a => a.id);
      if (!squad.length) return;
      h.muster = squad.length;
      h.musterUntil = this.time + 40;
      if (feudWith && targetHold) this.commandUnits(squad, 'attack', { x: tx, z: tz });
      else this.commandUnits(squad, 'move', { x: tx, z: tz });
      if (this.time - (h.lastMusterLog || -999) > 90) {
        h.lastMusterLog = this.time;
        this.log(restless ? 'Retainers Are Raised' : 'A Lord Musters Retainers', `${lord.name} of ${h.name} calls up ${squad.length} retainer${squad.length === 1 ? '' : 's'} to ${restless ? 'guard the holding and press the quarrel' : 'march with the clan against its rivals'}.`, 'war');
      }
    }
  }

  updateHoldings(dt) {
    if (!this.holdings || !this.holdings.length) return;
    this.holdCheckT -= dt;
    if (this.holdCheckT <= 0) {
      this.holdCheckT = 0.7;
      this.ensureHoldings(true);
      this.ensureHoldingGuards();
    }
    this.crownAutoT = (this.crownAutoT || 0) - dt;
    if (this.crownAutoT <= 0) {
      this.crownAutoT = 6;
      this.autoCrownLandRights();
    }
    if (this.kingId !== this.lastKingIdForHoldings) {
      const was = this.lastKingIdForHoldings;
      this.lastKingIdForHoldings = this.kingId;
      if (this.kingId && was !== this.kingId) {
        this.log('The Lords Swear Fealty', `With ${this.liegeName()} upon the high seat, the sworn lords and chiefs of the valley renew their oaths and their obligations of dues, levies and military service.`, 'politics');
      }
    }
    for (const h of this.holdings) {
      if (h.musterUntil && h.musterUntil <= this.time) { h.muster = 0; h.musterUntil = 0; }
      const lord = h.lordId ? this.agent(h.lordId) : null;
      if (!lord || lord.dead) {
        const guards = this.livingGuardCount(h);
        h.garrison = h.crownDomain ? 1 : Math.max(h.id === 'stoneford' ? 3 : 0, guards);
        if (h.id === 'stoneford') h.garrison = Math.max(3, h.garrison);
        if (h.crownDomain) {
          h.wealth = clamp(h.wealth + dt * 0.018, 0, 100);
          if (this.time >= (h.nextTaxAt || 0)) {
            h.nextTaxAt = this.time + HOLDING_TAX_INTERVAL + this.rand() * 6;
            const due = this.holdingTaxDue(h) * 0.5;
            const paid = Math.min(h.wealth, due);
            h.wealth -= paid; h.taxesPaid += paid; h.lastTaxDue = due; h.lastTaxPaid = paid;
            this.crownDues += paid;
            this.addTreasury(paid, 'tax');
            this.deliverHoldingGoods(h, 0.5);
          }
        }
        h.levyDue = 0;
        continue;
      }
      const owner = h.ownerClan ? this.clanMap[h.ownerClan] : null;
      const ownerHolds = owner ? Math.max(1, this.holdings.filter(x => x.ownerClan === owner.id).length) : 1;
      const sharePop = owner ? owner.pop / ownerHolds : 1.5;
      const shareStruct = owner ? owner.structures / ownerHolds : 0;
      let hasPact = false;
      if (owner) {
        for (const [key, p] of this.tradePacts) {
          if (p.until <= this.time) continue;
          const [a, b] = key.split('|');
          if (a === owner.id || b === owner.id) { hasPact = true; break; }
        }
      }
      const chartered = h.charter ? 1 : 0;
      const fealtyMult = h.fealty === 'sworn' ? 1 : h.fealty === 'refusing' ? 0.88 : h.fealty === 'rebellious' ? 0.75 : 0.85;
      const income = (0.045 + sharePop * 0.0035 + shareStruct * 0.016 + chartered * 0.022 + (hasPact ? 0.015 : 0) + (h.kind === 'town' ? 0.01 : 0)) * fealtyMult;
      h.wealth = clamp(h.wealth + dt * income, 0, 120);
      h.garrison = clamp(1 + Math.floor(h.wealth / 9) + h.fort * 2 + (h.kind === 'seat' ? 1 : 0) + chartered + Math.floor(Math.min(6, sharePop / 3)), 0, 30);
      if (h.id === 'stoneford') h.garrison = Math.max(3, h.garrison, this.livingGuardCount(h));
      if (this.time >= (h.nextTaxAt || 0)) {
        h.nextTaxAt = this.time + HOLDING_TAX_INTERVAL + this.rand() * 6;
        const warTax = this.hasLaw('war_taxes');
        const baseDue = this.holdingTaxDue(h);
        const due = baseDue * (warTax ? 1.35 : 1);
        h.lastTaxDue = due;
        if (h.fealty === 'sworn') {
          const paid = Math.min(h.wealth, due);
          h.wealth -= paid; h.taxesPaid += paid; h.lastTaxPaid = paid;
          this.crownDues += paid;
          this.addTreasury(paid, 'tax');
          this.deliverHoldingGoods(h, 1);
          h.taxArrears = Math.max(0, h.taxArrears - 0.5);
          if (warTax && paid > 0) {
            if (paid > baseDue) this.justiceStats.warTax = (this.justiceStats.warTax || 0) + (paid - baseDue);
            h.loyalty = clamp(h.loyalty - 0.6, 0, 100);
          }
        } else {
          h.lastTaxPaid = 0;
          h.taxArrears = Math.min(999, (h.taxArrears || 0) + due);
        }
      }
      const neglected = this.time - h.lastRoyalAt > HOLDING_NEGLECT_AFTER;
      const heavy = h.taxRate >= 1.5;
      const light = h.taxRate <= 0.6;
      let target = 52 + (h.charter ? 13 : 0) + (light ? 8 : heavy ? -15 : 0) + (this.kingId ? 4 : 0);
      if (neglected) target -= 17;
      if (h.fealty === 'refusing') target -= 4;
      if (h.fealty === 'rebellious') target -= 8;
      if (this.kingCrisis) target -= 5;
      if (this.hasLaw('war_taxes')) target -= 4;
      target += (lord.genome.loyalty - 0.5) * 18;
      h.loyalty = clamp(h.loyalty + clamp(target - h.loyalty, -1, 1) * dt * 0.05, 0, 100);
      const ambTarget = clamp(18 + lord.genome.dominance * 30 + lord.genome.greed * 22 + h.garrison * 1.8 + (neglected ? 12 : 0) + (h.fealty === 'rebellious' ? 8 : 0), 0, 100);
      h.ambition = clamp(h.ambition + clamp(ambTarget - h.ambition, -1, 1) * dt * 0.025, 0, 100);
      if (h.fealty === 'sworn') {
        if (h.loyalty < 36 && (heavy || neglected || h.taxArrears > 1.5 || this.kingCrisis)) this.setHoldingFealty(h, 'refusing');
      } else if (h.fealty === 'refusing') {
        if (h.loyalty > 50 && !heavy) this.setHoldingFealty(h, 'sworn');
        else if (h.loyalty < 21 || (h.loyalty < 32 && h.ambition > 70)) this.setHoldingFealty(h, 'rebellious');
      } else if (h.fealty === 'rebellious') {
        if (h.loyalty > 58) this.setHoldingFealty(h, 'sworn');
        else if (this.time - (h.rebelSince || 0) > 26 && h.ambition > 45) this.defectHolding(h);
      }
      if (this.time >= (h.nextThinkAt || 0)) {
        h.nextThinkAt = this.time + 6 + this.rand() * 7;
        this.lordAutonomy(h, lord, neglected);
      }
      h.levyDue = this.holdingLevyDue(h);
      h.levyCalled = (h.levyCalledUntil || 0) > this.time;
    }
  }

  regrantCandidates(holdId) {
    const h = this.holdingById(holdId);
    if (!h) return [];
    const seen = new Set();
    const out = [];
    const add = (a) => {
      if (!a || a.dead || a.age < 16 || a.clan === 'outlaw' || seen.has(a.id) || h.lordId === a.id) return;
      seen.add(a.id);
      const own = this.holdings.find(x => x !== h && x.lordId === a.id);
      out.push({
        id: a.id, name: a.name, clanName: this.clanMap[a.clan]?.name || '',
        holding: own ? own.name : '',
      });
    };
    for (const c of this.clans) {
      if (c.id === 'outlaw' || c.hidden) continue;
      if (c.leaderId) add(this.agent(c.leaderId));
    }
    for (const x of this.holdings) if (x.lordId) add(this.agent(x.lordId));
    out.sort((a, b) => a.clanName.localeCompare(b.clanName) || a.name.localeCompare(b.name));
    return out.slice(0, 12);
  }

  holdingReport() {
    const king = this.kingId ? this.agent(this.kingId) : null;
    const liege = king && !king.dead ? `High King ${king.name}` : 'the High Crown';
    let chartered = 0, sworn = 0, refusing = 0, rebellious = 0, crown = 0, unclaimed = 0, leviesOut = 0;
    const holdings = this.holdings.map(h => {
      const lord = h.lordId ? this.agent(h.lordId) : null;
      const aliveLord = lord && !lord.dead ? lord : null;
      const owner = h.ownerClan ? this.clanMap[h.ownerClan] : null;
      const lordClan = aliveLord ? this.clanMap[aliveLord.clan] : null;
      const activeWar = (this.wars || []).find(w => w.status === 'active' && w.defender === h.ownerClan && w.targets.includes(h.id));
      const contested = !!h.contested;
      let statusKey = 'sworn', statusLabel = 'Sworn';
      if (!h.ownerClan && !h.crownDomain && !h.lordId && h.fealty === 'unclaimed') { statusKey = 'unclaimed'; statusLabel = 'Unclaimed'; unclaimed++; }
      else if (!h.ownerClan || h.crownDomain) { statusKey = 'crown'; statusLabel = 'Crown demesne'; crown++; }
      else if (!aliveLord) { statusKey = 'vacant'; statusLabel = 'Vacant'; }
      else if (contested) { statusKey = 'contested'; statusLabel = 'Contested'; }
      else if (activeWar) { statusKey = 'besieged'; statusLabel = 'Besieged'; }
      else if (h.fealty === 'refusing') { statusKey = 'refusing'; statusLabel = 'Refuses dues'; refusing++; }
      else if (h.fealty === 'rebellious') { statusKey = 'rebel'; statusLabel = 'In revolt'; rebellious++; }
      else if (h.fealty === 'independent') { statusKey = 'independent'; statusLabel = 'Independent'; }
      else if (h.charter) { statusKey = 'chartered'; statusLabel = 'Chartered'; chartered++; sworn++; }
      else { statusKey = 'sworn'; statusLabel = 'Sworn'; sworn++; }
      const taxDue = this.holdingTaxDue(h);
      const levyDue = this.holdingLevyDue(h);
      const levyOut = Math.max(0, (h.levyCalledUntil || 0) - this.time);
      if (levyOut > 0) leviesOut++;
      const neglected = this.time - h.lastRoyalAt > HOLDING_NEGLECT_AFTER;
      let note;
      if (statusKey === 'unclaimed') note = 'Open land — no banner flies here yet. Claim it for a lord, or wait for a chiefdom to take it.';
      else if (statusKey === 'crown') note = 'Held directly by the Crown — regrant it to a lord';
      else if (statusKey === 'vacant') note = `No living lord — dues ${taxDue.toFixed(1)}, levy ${levyDue}`;
      else if (statusKey === 'contested') note = `Contested holding — held by the ${owner ? owner.name : 'occupier'}, while the ${this.clanMap[h.contestedFrom]?.name || 'old house'} still press their claim${h.contestedUntil ? ` · settles in ${Math.max(0, Math.ceil(h.contestedUntil - this.time))}s` : ''}`;
      else if (statusKey === 'besieged') note = `At war — the ${activeWar.attackerName} besiege ${h.name}; war progress ${Math.round(activeWar.progress)}%`;
      else if (statusKey === 'refusing') note = `Withholds dues · ${(h.taxArrears || 0).toFixed(1)} in arrears${neglected ? ' · neglected' : ''}`;
      else if (statusKey === 'rebel') note = `Oath broken ${Math.max(0, Math.floor(this.time - (h.rebelSince || this.time)))}s ago · ${(h.taxArrears || 0).toFixed(1)} in arrears`;
      else if (statusKey === 'independent') note = 'Sworn to no liege — pays no dues and answers no levy';
      else note = `Dues ${taxDue.toFixed(1)} · ${h.charter ? 'by charter' : 'customary'} · sworn to ${liege}${neglected ? ' · neglected' : ''}${levyOut > 0 ? ` · levy out ${Math.ceil(levyOut)}s` : ''}`;
      return {
        id: h.id, name: h.name, kind: h.kind, x: h.x, z: h.z,
        ownerId: h.ownerClan || null, ownerName: owner ? owner.name : (statusKey === 'unclaimed' ? 'Unclaimed' : 'Crown'),
        tint: owner ? owner.tint : (statusKey === 'unclaimed' ? '#8ea08a' : '#c9a25c'),
        lordId: aliveLord ? aliveLord.id : null, lordName: aliveLord ? aliveLord.name : '',
        lordTitle: aliveLord ? this.holdingLordTitle(h, aliveLord) : '',
        lordClan: lordClan ? lordClan.name : '',
        statusKey, statusLabel,
        charter: !!h.charter, taxRate: h.taxRate || 1,
        wealth: Math.round(h.wealth), garrison: h.garrison || 0, muster: h.muster || 0,
        fort: h.fort || 0, levyDue,
        loyalty: Math.round(h.loyalty), ambition: Math.round(h.ambition),
        taxDue, taxPaid: h.lastTaxPaid || 0, taxArrears: h.taxArrears || 0,
        levyOut, levyCalled: levyOut > 0,
        neglected, liege, note,
        contested, contestedUntil: h.contestedUntil || 0, warTarget: activeWar ? activeWar.id : null,
        candidates: this.regrantCandidates(h.id),
      };
    });
    return {
      kingId: this.kingId || null, kingName: king && !king.dead ? king.name : '', liege, holdings,
      summary: { total: this.holdings.length, sworn, chartered, unclaimed, refusing, rebellious, crown, dues: this.crownDues, levies: this.royalLevies, leviesOut, contested: holdings.filter(h => h.contested).length, besieged: holdings.filter(h => h.statusKey === 'besieged').length },
    };
  }

  grantHoldingCharter(holdId) {
    const h = this.holdingById(holdId);
    if (!h) return { ok: false, msg: 'Holding not found' };
    if (!h.lordId || !h.ownerClan) return { ok: false, msg: 'No lord holds this land — regrant it first' };
    const lord = this.agent(h.lordId);
    if (!lord || lord.dead) return { ok: false, msg: 'The seat is vacant' };
    if (h.charter) return { ok: false, msg: 'This holding is already chartered' };
    const was = h.fealty;
    h.charter = true;
    h.lastRoyalAt = this.time;
    h.fealty = 'sworn';
    h.refuseSince = 0; h.rebelSince = 0;
    h.muster = 0; h.musterUntil = 0;
    h.loyalty = clamp(h.loyalty + 18, 0, 100);
    this.log('A Royal Charter Is Granted', `${lord.name}, ${this.holdingLordTitle(h, lord)}, receives a royal charter confirming ${h.name} and its title in exchange for dues, levies and military service to ${this.liegeName()}.${was !== 'sworn' ? ' Old grievances are set aside and the oath is renewed.' : ' The lord’s loyalty is strengthened.'}`, 'politics', true);
    this.refreshTitles();
    return { ok: true, msg: `Charter granted to ${lord.name} of ${h.name}` };
  }

  revokeHolding(holdId) {
    const h = this.holdingById(holdId);
    if (!h) return { ok: false, msg: 'Holding not found' };
    if (!h.lordId || h.crownDomain) return { ok: false, msg: 'The Crown already holds this land' };
    const oldLord = this.agent(h.lordId);
    const oldName = oldLord && !oldLord.dead ? oldLord.name : 'its lord';
    h.lordId = null;
    h.crownDomain = true;
    h.ownerClan = null;
    h.charter = false;
    h.fealty = 'crown';
    h.loyalty = 0; h.ambition = 0;
    h.muster = 0; h.musterUntil = 0;
    h.levyCalledUntil = 0; h.levyReadyAt = 0;
    h.taxRate = 1; h.taxArrears = 0;
    h.refuseSince = 0; h.rebelSince = 0;
    h.lastRoyalAt = this.time;
    this.log('A Holding Is Revoked', `The Crown revokes ${h.name} from ${oldName}. The lord’s banner is lowered and the land passes to the Crown’s demesne until it is granted anew.`, 'politics', true);
    this.refreshTitles();
    return { ok: true, msg: `${h.name} revoked to the Crown` };
  }

  regrantHolding(holdId, lordId) {
    const h = this.holdingById(holdId);
    if (!h) return { ok: false, msg: 'Holding not found' };
    const lord = this.agent(Number(lordId));
    if (!lord || lord.dead || lord.age < 16) return { ok: false, msg: 'Choose a living lord' };
    if (lord.clan === 'outlaw') return { ok: false, msg: 'Outlaws hold no land' };
    if (h.lordId === lord.id) return { ok: false, msg: 'That lord already holds this land' };
    const oldLord = h.lordId ? this.agent(h.lordId) : null;
    const oldName = oldLord && !oldLord.dead ? oldLord.name : null;
    h.lordId = lord.id;
    h.ownerClan = lord.clan;
    h.crownDomain = false;
    h.charter = false;
    h.fealty = 'sworn';
    h.loyalty = 64;
    h.ambition = this.initialHoldingAmbition(lord);
    h.taxRate = 1;
    h.taxArrears = 0;
    h.refuseSince = 0; h.rebelSince = 0;
    h.muster = 0; h.musterUntil = 0;
    h.levyCalledUntil = 0; h.levyReadyAt = 0;
    h.lastRoyalAt = this.time;
    h.lordSince = this.time;
    this.log('A Holding Is Regranted', `${lord.name} of the ${this.clanMap[lord.clan]?.name || 'clans'} is granted ${h.name}${oldName ? `, taken from ${oldName}` : ''}. ${lord.sex === 'f' ? 'She' : 'He'} swears fealty to ${this.liegeName()} for the land, its title and its people.`, 'politics', true);
    this.refreshTitles();
    return { ok: true, msg: `${h.name} regranted to ${lord.name}` };
  }

  setHoldingTax(holdId, rate) {
    const h = this.holdingById(holdId);
    if (!h) return { ok: false, msg: 'Holding not found' };
    if (!h.lordId || !h.ownerClan) return { ok: false, msg: 'No lord rules this land' };
    const num = Number(rate);
    const snapped = num <= 0.75 ? 0.5 : num >= 1.4 ? 1.75 : 1;
    if ((h.taxRate || 1) === snapped) return { ok: true, msg: 'Tax unchanged' };
    const prev = h.taxRate || 1;
    h.taxRate = snapped;
    h.lastRoyalAt = this.time;
    if (snapped > prev) {
      h.loyalty = clamp(h.loyalty - 12, 0, 100);
      this.log('The Tax Is Raised', `Dues are raised in ${h.name}. Its lord pays more into the Crown’s coffers and grumbles about it.`, 'politics');
    } else if (snapped < prev) {
      h.loyalty = clamp(h.loyalty + 8, 0, 100);
      this.log('The Tax Is Lightened', `The Crown lightens the dues owed by ${h.name}. Its lord breathes easier — and the Crown’s coffers feel it.`, 'politics');
    }
    return { ok: true, msg: snapped >= 1.5 ? `Heavy tax set in ${h.name}` : snapped <= 0.75 ? `Low tax set in ${h.name}` : `Normal dues restored in ${h.name}` };
  }

  callHoldingLevy(holdId) {
    const h = this.holdingById(holdId);
    if (!h) return { ok: false, msg: 'Holding not found' };
    const lord = h.lordId ? this.agent(h.lordId) : null;
    if (!lord || lord.dead) return { ok: false, msg: 'No lord to answer the summons' };
    if (h.crownDomain || h.fealty === 'crown') return { ok: false, msg: 'The Crown already holds this land' };
    if (h.fealty !== 'sworn') {
      return { ok: false, msg: h.fealty === 'refusing' ? 'The lord withholds dues and will not answer' : h.fealty === 'rebellious' ? 'The lord is in revolt and will not answer' : 'This lord answers no liege' };
    }
    if (this.time < (h.levyReadyAt || 0)) return { ok: false, msg: `Levy already called (${Math.ceil(h.levyReadyAt - this.time)}s)` };
    const want = Math.max(1, Math.min(3, Math.floor((h.garrison || 2) * (h.charter ? 0.35 : 0.2))));
    const king = this.kingId ? this.agent(this.kingId) : null;
    const target = king && !king.dead ? { x: king.x, z: king.z } : { x: h.x, z: h.z };
    const pool = this.agents.filter(a => !a.dead && a.clan === lord.clan && a.age >= 15 && !a.order && !a.warbandId && !a.mootId && !a.festivalId && !a.missionary && a.clanRole !== 'herder')
      .sort((a, b) => ((b.weapon ? 1 : 0) - (a.weapon ? 1 : 0)) || (Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(b.x - h.x, b.z - h.z)));
    const chosen = pool.slice(0, want).map(a => a.id);
    if (!chosen.length) return { ok: false, msg: 'No free warriors to answer the levy' };
    this.commandUnits(chosen, 'move', { x: target.x + (this.rand() - 0.5) * 2.4, z: target.z + (this.rand() - 0.5) * 2.4 });
    h.levyCalledUntil = this.time + 38;
    h.levyReadyAt = this.time + 68;
    h.levyCount = chosen.length;
    h.leviesRaised = (h.leviesRaised || 0) + chosen.length;
    h.lastRoyalAt = this.time;
    h.loyalty = clamp(h.loyalty + 2, 0, 100);
    this.royalLevies += chosen.length;
    this.log('The Levy Is Called', `${lord.name} answers the Crown’s summons from ${h.name}. ${chosen.length} warrior${chosen.length === 1 ? '' : 's'} take up arms and march to ${king && !king.dead ? `High King ${king.name}` : `the muster at ${h.name}`}.`, 'politics', true);
    return { ok: true, msg: `${chosen.length} lev${chosen.length === 1 ? 'y musters' : 'ies muster'} from ${h.name}` };
  }

  claimHolding(holdId, lordId) {
    const h = this.holdingById(holdId);
    if (!h) return { ok: false, msg: 'Holding not found' };
    const lord = this.agent(Number(lordId));
    if (!lord || lord.dead || lord.age < 16) return { ok: false, msg: 'Choose a living lord' };
    if (lord.clan === 'outlaw') return { ok: false, msg: 'Outlaws hold no land' };
    h.lordId = lord.id;
    h.ownerClan = lord.clan;
    h.crownDomain = false;
    h.charter = false;
    h.fealty = 'sworn';
    h.loyalty = 64;
    h.ambition = this.initialHoldingAmbition(lord);
    h.taxRate = 1;
    h.taxArrears = 0;
    h.refuseSince = 0; h.rebelSince = 0;
    h.muster = 0; h.musterUntil = 0;
    h.levyCalledUntil = 0; h.levyReadyAt = 0;
    h.lastRoyalAt = this.time;
    h.lordSince = this.time;
    h.wealth = Math.max(h.wealth || 0, 6 + this.rand() * 5);
    h.garrison = Math.max(h.garrison || 0, 1);
    const clan = this.clanMap[lord.clan];
    this.log('New Land Is Claimed', `${lord.name} of the ${clan ? clan.name : 'clans'} raises a banner over ${h.name}, claiming the open country in the name of ${this.liegeName()}. Surveyors mark the bounds, and new hearths will rise there.`, 'politics', true);
    this.refreshTitles();
    return { ok: true, msg: `${h.name} claimed for ${lord.name}` };
  }

  autoCrownLandRights() {
    if (!this.holdings || !this.holdings.length) return;
    let charters = 0;
    const unclaimed = [];
    for (const h of [...this.holdings]) {
      if (!h.ownerClan && !h.crownDomain && !h.lordId && h.fealty === 'unclaimed') { unclaimed.push(h); continue; }
      if (!h.lordId || h.crownDomain) {
        if (!h.crownDomain && !h.ownerClan) continue;
        const cands = this.regrantCandidates(h.id);
        if (!cands.length) continue;
        let pick = null;
        if (h.ownerClan) pick = cands.find(c => { const a = this.agent(c.id); return a && a.clan === h.ownerClan; }) || null;
        if (!pick) pick = cands.find(c => !c.holding) || cands[0];
        if (pick) this.regrantHolding(h.id, pick.id);
        continue;
      }
      const lord = this.agent(h.lordId);
      if (!lord || lord.dead) continue;
      if (!h.charter && h.fealty === 'sworn' && this.time - (h.lordSince || 0) >= 18) {
        if (charters < 1) { this.grantHoldingCharter(h.id); charters++; }
        continue;
      }
      if (h.fealty === 'sworn' && this.time - (h.lastRoyalAt || 0) > 70) {
        h.lastRoyalAt = this.time;
      }
      if ((h.fealty === 'refusing' || h.fealty === 'rebellious') && (h.taxRate || 1) > 1) {
        this.setHoldingTax(h.id, 1);
      }
    }
    if (unclaimed.length && this.rand() < 0.1) {
      const ownedPts = [];
      for (const h of this.holdings) if (h.ownerClan && this.clanMap[h.ownerClan]) ownedPts.push({ x: h.x, z: h.z, clan: h.ownerClan });
      let pick = null, bestScore = Infinity;
      for (const h of unclaimed) {
        let d = Infinity;
        for (const p of ownedPts) d = Math.min(d, Math.hypot(p.x - h.x, p.z - h.z));
        if (!Number.isFinite(d)) d = 0;
        const score = d + this.rand() * 8;
        if (score < bestScore) { bestScore = score; pick = h; }
      }
      if (pick) {
        const claimants = this.clans.filter(c => c.id !== 'outlaw' && !c.hidden && (c.pop || 0) >= 8 && c.leaderId && this.agent(c.leaderId) && !this.agent(c.leaderId).dead);
        const ownedBy = (c) => this.holdings.filter(h => h.ownerClan === c.id).length;
        const distTo = (c) => {
          let best = Math.hypot(c.center[0] - pick.x, c.center[1] - pick.z);
          for (const h of this.holdings) if (h.ownerClan === c.id) best = Math.min(best, Math.hypot(h.x - pick.x, h.z - pick.z));
          return best;
        };
        claimants.sort((a, b) => (ownedBy(a) - ownedBy(b)) || (distTo(a) - distTo(b)));
        const c = claimants[0];
        if (c) {
          const used = new Set(this.holdings.filter(x => x.lordId).map(x => x.lordId));
          let lord = this.pickHoldingLord(c.id, null, used, false);
          if (!lord) lord = this.agent(c.leaderId);
          if (lord) this.claimHolding(pick.id, lord.id);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Royal economy: treasury, stockpiles, construction and recruitment
  // ---------------------------------------------------------------------------

  addTreasury(amount, source = 'tax') {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.treasury = Math.min(999999, (this.treasury || 0) + amount);
    if (this.royalIncome && source && this.royalIncome[source] != null) this.royalIncome[source] += amount;
  }

  addRoyalStock(kind, amount) {
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    if (!(kind in this.stock)) return 0;
    const cap = (this.stockCaps && this.stockCaps[kind]) ?? ROYAL_BASE_CAPS[kind] ?? 0;
    const cur = this.stock[kind] || 0;
    const add = Math.min(amount, Math.max(0, cap - cur));
    if (add > 0) this.stock[kind] = cur + add;
    return add;
  }

  deliverHoldingGoods(h, mult = 1) {
    const scale = mult * (0.7 + 0.3 * (h.taxRate || 1));
    this.addRoyalStock('grain', (1.2 + h.wealth * 0.03 + (h.kind === 'town' ? 0.3 : 0)) * scale);
    this.addRoyalStock('wood', (1.0 + h.wealth * 0.025) * scale);
    this.addRoyalStock('stone', (0.65 + (h.fort || 0) * 0.2 + h.wealth * 0.015) * scale);
    this.addRoyalStock('iron', (0.18 + (h.fort || 0) * 0.12 + (h.charter ? 0.12 : 0)) * scale);
  }

  computeRoyalCaps() {
    const caps = { ...ROYAL_BASE_CAPS };
    for (const s of this.structures) {
      if (!s.royal || !s.built) continue;
      const def = ROYAL_BUILDINGS[s.type];
      if (!def || !def.storage) continue;
      const lvl = s.level || 1;
      for (const [k, v] of Object.entries(def.storage)) caps[k] = (caps[k] || 0) + v * lvl;
    }
    this.stockCaps = caps;
    for (const k of Object.keys(this.stock)) this.stock[k] = Math.min(this.stock[k], caps[k] ?? this.stock[k]);
  }

  fallbackRoyalClan() {
    const king = this.kingId ? this.agent(this.kingId) : null;
    if (king && !king.dead && king.clan !== 'outlaw' && this.clanMap[king.clan] && this.clanMap[king.clan].pop > 0) return king.clan;
    const c = this.clans.find(c => c.id !== 'outlaw' && !c.hidden && c.pop > 0);
    return c ? c.id : 'red';
  }

  nearestHoldingTo(x, z) {
    let best = null, bestD = Infinity;
    for (const h of this.holdings || []) {
      const d = (h.x - x) ** 2 + (h.z - z) ** 2;
      if (d < bestD) { bestD = d; best = h; }
    }
    return best;
  }

  royalMusterPoint() {
    const royalBuilt = this.structures.filter(s => s.royal && s.built);
    const base = royalBuilt.find(s => s.type === 'keep') || royalBuilt[0] || null;
    if (base) {
      const hold = this.nearestHoldingTo(base.x, base.z);
      let clanId = hold && hold.ownerClan ? hold.ownerClan : this.fallbackRoyalClan();
      if (!this.clanMap[clanId] || clanId === 'outlaw' || this.clanMap[clanId].pop <= 0) clanId = this.fallbackRoyalClan();
      return { x: base.x, z: base.z, clanId, source: base };
    }
    const hold = (this.holdings || []).find(h => h.id === 'emberhold' && h.ownerClan) || (this.holdings || []).find(h => h.ownerClan) || null;
    if (hold) {
      let clanId = hold.ownerClan || this.fallbackRoyalClan();
      if (!this.clanMap[clanId] || clanId === 'outlaw' || this.clanMap[clanId].pop <= 0) clanId = this.fallbackRoyalClan();
      return { x: hold.x, z: hold.z, clanId, source: null };
    }
    const c = this.clanMap[this.fallbackRoyalClan()] || this.clans[0];
    return { x: c.center[0], z: c.center[1], clanId: c.id, source: null };
  }

  findRoyalMusterSpot(x, z) {
    for (let tries = 0; tries < 28; tries++) {
      const a = this.rand() * 6.283;
      const rad = 1.9 + this.rand() * 2.8;
      const p = this.clampWorld(x + Math.cos(a) * rad, z + Math.sin(a) * rad);
      if (isWater(p.x, p.z)) continue;
      if (this.structures.some(s => Math.hypot(s.x - p.x, s.z - p.z) < (STRUCTURES[s.type]?.radius || 2) + 0.45)) continue;
      return p;
    }
    return this.clampWorld(x + 1.6, z + 1.6);
  }

  canAfford(cost) {
    if (!cost) return true;
    for (const [k, v] of Object.entries(cost)) {
      if (k === 'coin') { if ((this.treasury || 0) + 1e-6 < v) return false; }
      else if ((this.stock[k] || 0) + 1e-6 < v) return false;
    }
    return true;
  }

  payCost(cost) {
    if (!this.canAfford(cost)) return false;
    for (const [k, v] of Object.entries(cost || {})) {
      if (k === 'coin') this.treasury = Math.max(0, this.treasury - v);
      else this.stock[k] = Math.max(0, (this.stock[k] || 0) - v);
    }
    return true;
  }

  refundCost(cost, frac = 0.5) {
    if (!cost) return;
    for (const [k, v] of Object.entries(cost)) {
      const amt = Math.floor(v * frac + 0.5);
      if (amt <= 0) continue;
      if (k === 'coin') this.treasury = Math.min(999999, this.treasury + amt);
      else this.addRoyalStock(k, amt);
    }
  }

  royalSiteFree(x, z, def) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    if (Math.hypot(x, z) > WORLD_LIMIT - 2.5) return false;
    if (isWater(x, z) || heightAt(x, z) < 0.42) return false;
    const radius = STRUCTURES[def.type]?.radius || 2.2;
    for (const s of this.structures) {
      const sr = STRUCTURES[s.type]?.radius || 2;
      if (Math.hypot(s.x - x, s.z - z) < radius + sr + 0.25) return false;
    }
    for (const r of this.resources) {
      if (r.kind === 'runestone') {
        if (Math.hypot(r.x - x, r.z - z) < radius + 1.2) return false;
        continue;
      }
      if ((r.kind === 'tree' || r.kind === 'stone' || r.kind === 'iron' || r.kind === 'clay') && Math.hypot(r.x - x, r.z - z) < radius * 0.7) return false;
    }
    if (this.monoliths.some(m => Math.hypot(m.x - x, m.z - z) < radius + 3)) return false;
    return true;
  }

  queueBuild(type, x, z) {
    const def = ROYAL_BUILDINGS[type];
    if (!def) return { ok: false, msg: 'Unknown structure' };
    if (this.royalBuildQueue.length >= ROYAL_QUEUE_MAX) return { ok: false, msg: 'Construction queue is full' };
    if (!this.canAfford(def.cost)) return { ok: false, msg: 'Not enough resources' };
    if (!this.royalSiteFree(x, z, def)) return { ok: false, msg: 'Cannot build there — choose open land clear of other works' };
    if (!this.payCost(def.cost)) return { ok: false, msg: 'Not enough resources' };
    const st = {
      id: this.structureId++, type: def.type, clan: 'crown', royal: true, owner: 'crown',
      x, z, y: groundHeight(x, z), needs: {}, have: {}, built: false, progress: 0, version: 1,
      createdAt: this.time, workers: new Set(), near: null, level: 1,
    };
    this.structures.push(st);
    this.royalBuildQueue.push({
      id: ++this.royalJobId, kind: 'build', type: def.id, structureId: st.id, x, z,
      cost: { ...def.cost }, duration: def.time, elapsed: 0, paused: false, level: 1,
    });
    return { ok: true, msg: `${def.name} queued for construction` };
  }

  upgradeStructure(structureId) {
    const s = this.structures.find(x => x.id === structureId && x.royal);
    if (!s || !s.built) return { ok: false, msg: 'Only a completed crown structure can be upgraded' };
    const def = ROYAL_BUILDINGS[s.type];
    if (!def) return { ok: false, msg: 'Unknown structure' };
    const lvl = s.level || 1;
    if (lvl >= def.maxLevel) return { ok: false, msg: 'Already at maximum level' };
    if (this.royalBuildQueue.length >= ROYAL_QUEUE_MAX) return { ok: false, msg: 'Construction queue is full' };
    if (this.royalBuildQueue.some(j => j.kind === 'upgrade' && j.structureId === s.id)) return { ok: false, msg: 'Already being upgraded' };
    const cost = royalUpgradeCost(def, lvl);
    if (!this.canAfford(cost)) return { ok: false, msg: 'Not enough resources' };
    if (!this.payCost(cost)) return { ok: false, msg: 'Not enough resources' };
    this.royalBuildQueue.push({
      id: ++this.royalJobId, kind: 'upgrade', type: def.id, structureId: s.id, x: s.x, z: s.z,
      cost, duration: royalUpgradeTime(def, lvl), elapsed: 0, paused: false, level: lvl + 1,
    });
    return { ok: true, msg: `${def.name} upgrade queued for level ${lvl + 1}` };
  }

  recruitUnit(type) {
    const def = ROYAL_UNITS[type];
    if (!def) return { ok: false, msg: 'Unknown unit' };
    if (this.royalTrainQueue.length >= ROYAL_QUEUE_MAX) return { ok: false, msg: 'Training queue is full' };
    if (!this.canAfford(def.cost)) return { ok: false, msg: 'Not enough resources' };
    const mp = this.royalMusterPoint();
    if (!mp) return { ok: false, msg: 'No muster ground available' };
    if (!this.payCost(def.cost)) return { ok: false, msg: 'Not enough resources' };
    this.royalTrainQueue.push({
      id: ++this.royalJobId, kind: 'train', unitType: def.id, type: def.id, x: mp.x, z: mp.z, clanId: mp.clanId,
      cost: { ...def.cost }, duration: def.time, elapsed: 0, paused: false,
    });
    return { ok: true, msg: `${def.name} queued to muster` };
  }

  toggleRoyalJob(queueName, jobId) {
    const q = queueName === 'build' ? this.royalBuildQueue : queueName === 'train' ? this.royalTrainQueue : null;
    if (!q) return { ok: false, msg: 'Unknown queue' };
    const job = q.find(j => j.id === jobId);
    if (!job) return { ok: false, msg: 'Job not found' };
    job.paused = !job.paused;
    return { ok: true, msg: job.paused ? 'Work paused' : 'Work resumed' };
  }

  cancelRoyalJob(queueName, jobId) {
    const q = queueName === 'build' ? this.royalBuildQueue : queueName === 'train' ? this.royalTrainQueue : null;
    if (!q) return { ok: false, msg: 'Unknown queue' };
    const idx = q.findIndex(j => j.id === jobId);
    if (idx < 0) return { ok: false, msg: 'Job not found' };
    const [job] = q.splice(idx, 1);
    this.refundCost(job.cost, 0.5);
    if (job.kind === 'build') {
      const si = this.structures.findIndex(s => s.id === job.structureId && s.royal && !s.built);
      if (si >= 0) this.structures.splice(si, 1);
    }
    return { ok: true, msg: job.kind === 'train' ? 'Training cancelled — half the cost returned' : 'Work cancelled — half the cost returned' };
  }

  processRoyalQueue(queue, dt, speed) {
    if (!queue.length) return;
    const head = queue[0];
    if (head.paused) return;
    if (head.kind === 'train' && this.aliveCount() >= MAX_POP + 8) return;
    head.elapsed += dt * (speed || 1);
    if (head.kind === 'build') {
      const s = this.structures.find(x => x.id === head.structureId);
      if (s) s.progress = clamp(head.elapsed / head.duration, 0, 1);
    }
    if (head.elapsed >= head.duration) {
      const done = this.completeRoyalJob(head, queue);
      if (!done) head.elapsed = head.duration;
    }
  }

  completeRoyalJob(job, queue) {
    if (job.kind === 'build') {
      queue.shift();
      const s = this.structures.find(x => x.id === job.structureId);
      if (s) { s.built = true; s.progress = 1; s.level = job.level || 1; s.version++; }
      this.computeRoyalCaps();
      const def = ROYAL_BUILDINGS[job.type];
      if (def) this.log(`${def.name} Rises`, `The Crown’s ${def.name.toLowerCase()} is completed${s ? ' on the valley floor' : ''}. Its works now feed the royal store and treasury.`, 'build');
      return true;
    }
    if (job.kind === 'upgrade') {
      queue.shift();
      const s = this.structures.find(x => x.id === job.structureId && x.royal);
      if (s) { s.level = job.level; s.version++; s.built = true; }
      this.computeRoyalCaps();
      const def = ROYAL_BUILDINGS[job.type];
      if (def && s) this.log(`${def.name} Upgraded`, `The Crown’s ${def.name.toLowerCase()} is raised to level ${s.level}. Its output and stores increase.`, 'build');
      return true;
    }
    if (job.kind === 'train') {
      const a = this.spawnRoyalUnit(job);
      if (!a) return false;
      queue.shift();
      const def = ROYAL_UNITS[job.unitType];
      if (def) {
        this.first(`royal_unit_${def.id}`, () => this.log(`The First ${def.name}`, `${a.name} is mustered as the Crown’s first ${def.name.toLowerCase()}, sworn to answer the royal summons.`, 'politics', true));
      }
      return true;
    }
    queue.shift();
    return true;
  }

  spawnRoyalUnit(job) {
    const def = ROYAL_UNITS[job.unitType];
    if (!def) return null;
    if (this.aliveCount() >= MAX_POP + 8) return null;
    let clanId = job.clanId;
    if (!clanId || clanId === 'outlaw' || !this.clanMap[clanId] || this.clanMap[clanId].pop <= 0) clanId = this.fallbackRoyalClan();
    const spot = this.findRoyalMusterSpot(job.x, job.z);
    const sex = this.rand() < 0.5 ? 'f' : 'm';
    const a = this.createAgent({
      clan: clanId, x: spot.x, z: spot.z, sex, age: 19 + this.rand() * 9,
      generation: 2, hunger: 10 + this.rand() * 12,
    });
    a.isFounder = false;
    a.royalTroop = true;
    a.unitType = def.id;
    a.weapon = def.weapon;
    a.armor = def.armor || 0;
    a.cloak = !!def.cloak;
    a.maxHealth = def.health;
    a.health = def.health;
    a.loyalty = 78 + this.rand() * 15;
    a.dominance = Math.max(48, a.dominance);
    a.inv.food = Math.max(a.inv.food, 3);
    return a;
  }

  crownBuildAnchors() {
    const out = [];
    const add = (x, z) => {
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      if (out.some(a => Math.hypot(a.x - x, a.z - z) < 3)) return;
      out.push({ x, z });
    };
    const addClanLands = (clanId) => {
      const cl = this.clanMap[clanId];
      if (!cl || cl.id === 'outlaw' || cl.hidden) return;
      add(cl.center[0], cl.center[1]);
      for (const h of this.holdings || []) if (h.ownerClan === clanId && h.lordId) add(h.x, h.z);
    };
    if (this.campaign && this.campaign.rulerClan) addClanLands(this.campaign.rulerClan);
    const king = this.kingId ? this.agent(this.kingId) : null;
    if (king && !king.dead) addClanLands(king.clan);
    for (const h of this.holdings || []) if (h.lordId && h.ownerClan) add(h.x, h.z);
    if (!out.length) {
      const mp = this.royalMusterPoint();
      if (mp) add(mp.x, mp.z);
    }
    return out;
  }

  findCrownBuildSpot(def) {
    for (const anchor of this.crownBuildAnchors()) {
      for (let ring = 0; ring < 16; ring++) {
        const rad = 4.2 + ring * 2.2;
        const slots = 8 + ring * 2;
        for (let i = 0; i < slots; i++) {
          const a = (i / slots) * Math.PI * 2 + ring * 0.37;
          const p = this.clampWorld(anchor.x + Math.cos(a) * rad, anchor.z + Math.sin(a) * rad);
          if (this.royalSiteFree(p.x, p.z, def)) return p;
        }
      }
    }
    return null;
  }

  nextCrownBuildOrder() {
    const counts = {};
    const built = this.structures.filter(s => s.royal && s.built);
    for (const s of built) counts[s.type] = (counts[s.type] || 0) + 1;
    for (const j of this.royalBuildQueue) if (j.kind === 'build') counts[j.type] = (counts[j.type] || 0) + 1;
    for (const type of ['farm', 'workshop', 'market', 'forge', 'keep']) {
      if (!counts[type] && ROYAL_BUILDINGS[type]) return { kind: 'build', type };
    }
    const upgrading = new Set(this.royalBuildQueue.filter(j => j.kind === 'upgrade').map(j => j.structureId));
    let best = null;
    for (const s of built) {
      const def = ROYAL_BUILDINGS[s.type];
      if (!def) continue;
      const lvl = s.level || 1;
      if (lvl >= def.maxLevel || upgrading.has(s.id)) continue;
      if (!best || lvl < (best.level || 1)) best = s;
    }
    if (best) return { kind: 'upgrade', structureId: best.id };
    for (const type of ['farm', 'market', 'workshop']) {
      if ((counts[type] || 0) < 2 && ROYAL_BUILDINGS[type]) return { kind: 'build', type };
    }
    return null;
  }

  autoCrownWorks(dt) {
    this.crownWorksT = (this.crownWorksT || 0) - dt;
    if (this.crownWorksT > 0) return;
    this.crownWorksT = 7 + this.rand() * 4;
    const reserve = 14 + Math.round((this.campaign?.treasuryGoal || 240) * 0.07);
    if (this.royalBuildQueue.length < ROYAL_QUEUE_MAX) {
      const order = this.nextCrownBuildOrder();
      if (order && order.kind === 'build') {
        const def = ROYAL_BUILDINGS[order.type];
        if (def && this.canAfford(def.cost) && (this.treasury || 0) >= (def.cost.coin || 0) + reserve * 0.6) {
          const spot = this.findCrownBuildSpot(def);
          if (spot) this.queueBuild(def.id, spot.x, spot.z);
        }
      } else if (order && order.kind === 'upgrade') {
        const s = this.structures.find(x => x.id === order.structureId && x.royal && x.built);
        const def = s ? ROYAL_BUILDINGS[s.type] : null;
        if (s && def) {
          const cost = royalUpgradeCost(def, s.level || 1);
          if (this.canAfford(cost) && (this.treasury || 0) >= (cost.coin || 0) + reserve * 0.6) this.upgradeStructure(s.id);
        }
      }
    }
    if (this.royalTrainQueue.length < 1) {
      const troops = this.agents.filter(a => !a.dead && a.royalTroop).length;
      if (troops < 3) {
        for (const unitType of ['levy', 'archer', 'knight']) {
          const def = ROYAL_UNITS[unitType];
          if (!def) continue;
          if (this.canAfford(def.cost) && (this.treasury || 0) >= (def.cost.coin || 0) + reserve) { this.recruitUnit(unitType); break; }
        }
      }
    }
  }

  updateRoyalEconomy(dt) {
    this.computeRoyalCaps();
    let taxRate = 0;
    const warTaxRate = this.hasLaw('war_taxes');
    for (const h of this.holdings || []) {
      if (h.crownDomain) taxRate += (this.holdingTaxDue(h) * 0.5) / (HOLDING_TAX_INTERVAL + 3);
      else if (h.fealty === 'sworn') taxRate += this.holdingTaxDue(h) * (warTaxRate ? 1.35 : 1) / (HOLDING_TAX_INTERVAL + 3);
    }
    let tollRate = 0, tradeRate = 0, buildSpeed = 1, trainSpeed = 1;
    const prod = { grain: 0, wood: 0, stone: 0, iron: 0 };
    for (const s of this.structures) {
      if (!s.built) continue;
      if (s.royal) {
        const def = ROYAL_BUILDINGS[s.type];
        if (!def) continue;
        const lvl = s.level || 1;
        if (def.produce) for (const [k, v] of Object.entries(def.produce)) prod[k] = (prod[k] || 0) + v * lvl * (s.type === 'farm' ? this.farmYieldMult(s) : 1);
        if (def.trade) tradeRate += def.trade * lvl;
        if (def.toll) tollRate += def.toll * lvl;
        if (def.buildSpeed) buildSpeed += def.buildSpeed * lvl;
        if (def.trainSpeed) trainSpeed += def.trainSpeed * lvl;
      } else if (s.type === 'market') {
        tollRate += 0.02;
      }
    }
    let pacts = 0;
    for (const [, p] of this.tradePacts) if (p.until > this.time) pacts++;
    tollRate += pacts * 0.025;
    tradeRate += pacts * 0.02;
    if (this.marketDay.active) tradeRate += 0.18;
    for (const k of Object.keys(prod)) if (prod[k] > 0) this.addRoyalStock(k, prod[k] * dt);
    const cont = (tollRate + tradeRate) * dt;
    if (cont > 0) {
      this.treasury = Math.min(999999, (this.treasury || 0) + cont);
      this.royalIncome.toll += tollRate * dt;
      this.royalIncome.trade += tradeRate * dt;
    }
    this.royalBuildSpeed = buildSpeed;
    this.royalTrainSpeed = trainSpeed;
    this.royalRates = { tax: taxRate, toll: tollRate, trade: tradeRate };
    this.processRoyalQueue(this.royalBuildQueue, dt, buildSpeed);
    this.processRoyalQueue(this.royalTrainQueue, dt, trainSpeed);
    this.autoCrownWorks(dt);
  }

  royalReport() {
    const qInfo = (q, speed) => q.map((j, idx) => {
      const active = idx === 0;
      const def = j.kind === 'train' ? ROYAL_UNITS[j.unitType] : ROYAL_BUILDINGS[j.type];
      return {
        id: j.id, kind: j.kind, type: j.type, unitType: j.unitType || null, structureId: j.structureId || null,
        level: j.level || 1, name: def ? def.name : j.type, x: j.x, z: j.z,
        paused: !!j.paused, active,
        progress: active ? clamp(j.elapsed / j.duration, 0, 1) : 0,
        elapsed: j.elapsed, duration: j.duration,
        remaining: active ? Math.max(0, (j.duration - j.elapsed) / (speed || 1)) : null,
      };
    });
    return {
      treasury: this.treasury || 0,
      stock: { ...this.stock }, caps: { ...this.stockCaps },
      rates: { ...this.royalRates }, income: { ...this.royalIncome },
      buildSpeed: this.royalBuildSpeed, trainSpeed: this.royalTrainSpeed,
      queueMax: ROYAL_QUEUE_MAX,
      buildQueue: qInfo(this.royalBuildQueue, this.royalBuildSpeed),
      trainQueue: qInfo(this.royalTrainQueue, this.royalTrainSpeed),
      structures: this.structures.filter(s => s.royal).map(s => {
        const def = ROYAL_BUILDINGS[s.type];
        return {
          id: s.id, type: s.type, name: def ? def.name : s.type,
          level: s.level || 1, maxLevel: def ? def.maxLevel : 1,
          built: !!s.built, x: s.x, z: s.z,
        };
      }).sort((a, b) => a.id - b.id),
    };
  }

  // ---------------------------------------------------------------------------
  // Dynasty, heirs, regency and succession
  // ---------------------------------------------------------------------------

  effectiveRuler(clan) {
    if (!clan) return null;
    const leader = clan.leaderId ? this.agent(clan.leaderId) : null;
    if (!leader || leader.dead) return null;
    if (leader.age < 16 && clan.regentId) {
      const regent = this.agent(clan.regentId);
      if (regent && !regent.dead) return regent;
    }
    return leader;
  }

  childCandidates(leader, clanId) {
    const out = [];
    const seen = new Set();
    const add = (cid) => {
      const a = this.agent(cid);
      if (!a || a.dead || a.exiled || a.clan === 'outlaw' || a.id === leader.id || seen.has(a.id)) return;
      seen.add(a.id);
      out.push(a);
    };
    for (const cid of leader.children || []) add(cid);
    // Children of a marriage inherit claims through both parents, whichever house they were born into.
    for (const m of this.marriages || []) {
      if (!m.active || (m.a !== leader.id && m.b !== leader.id)) continue;
      const spouse = this.agent(m.a === leader.id ? m.b : m.a);
      if (!spouse || spouse.dead) continue;
      for (const cid of spouse.children || []) {
        const c = this.agent(cid);
        if (!c || c.dead) continue;
        if ((c.parents || []).includes(leader.id) || (leader.children || []).includes(c.id)) add(cid);
      }
    }
    return out;
  }

  nobleParentCount(a) {
    let n = 0;
    for (const pid of a.parents || []) {
      const p = this.agent(pid);
      if (p && this.marriageStatus(p)) n++;
    }
    return n;
  }

  bloodKinCandidates(leader, clanId) {
    const seen = new Set([leader.id]);
    const out = [];
    const add = (a) => {
      if (a && !a.dead && a.clan === clanId && a.age >= 15 && !seen.has(a.id)) { seen.add(a.id); out.push(a); }
    };
    const parents = (leader.parents || []).map(id => this.agent(id)).filter(Boolean);
    for (const p of parents) {
      for (const sibId of p.children || []) add(this.agent(sibId));
      for (const gpId of p.parents || []) {
        const gp = this.agent(gpId);
        if (!gp) continue;
        for (const uId of gp.children || []) {
          const u = this.agent(uId);
          if (!u) continue;
          add(u);
          for (const cousinId of u.children || []) add(this.agent(cousinId));
        }
      }
    }
    return out;
  }

  meritCandidates(clanId, excludeIds = []) {
    const ex = new Set(excludeIds);
    const out = [];
    for (const a of this.agents) {
      if (!a.dead && a.clan === clanId && a.age >= 15 && !ex.has(a.id)) out.push(a);
    }
    return out;
  }

  heirScore(a) {
    if (!a || a.dead) return -Infinity;
    return (a.age >= 16 ? 140 : 0) + Math.min(a.age, 40) * 2.4 + a.dominance * 0.5 + a.genome.muscle * 26 + a.kills * 5 + a.discoveries.length * 6 + a.tributes * 0.4;
  }

  meritScore(a) {
    return a.dominance * 0.65 + a.kills * 15 + a.inv.food * 1.1 + a.genome.muscle * 24 + a.tributes * 0.7 + a.discoveries.length * 8 + a.genome.aggression * 14;
  }

  selectClanHeirFor(leader, clanId, excludeIds = []) {
    const ex = new Set(excludeIds);
    ex.add(leader.id);
    let pool = this.childCandidates(leader, clanId).filter(a => !ex.has(a.id));
    let basis = 'child';
    if (!pool.length) {
      pool = this.bloodKinCandidates(leader, clanId).filter(a => !ex.has(a.id));
      basis = 'blood kin';
    }
    if (!pool.length) {
      pool = this.meritCandidates(clanId, [...ex]).filter(a => !ex.has(a.id));
      basis = 'chosen successor';
    }
    if (!pool.length) return null;
    const claimScore = (a) => this.heirScore(a) + this.nobleParentCount(a) * 6;
    pool.sort((a, b) => claimScore(b) - claimScore(a));
    const best = pool[0];
    let label;
    if (basis === 'child') {
      label = best.age < 16 ? (pool.length > 1 ? 'eldest/strongest child heir' : 'child heir') : (pool.length > 1 ? 'strongest/eldest child' : 'only child');
      if (best.clan !== clanId) label += ' through marriage tie';
    } else if (basis === 'blood kin') label = 'nearest blood kin';
    else label = 'chosen successor';
    return { agent: best, basis, label, pool };
  }

  selectCrownHeirFor(king, excludeIds = []) {
    const ex = new Set(excludeIds);
    ex.add(king.id);
    let pool = [];
    let basis = 'child';
    const kclan = this.clanMap[king.clan];
    if (kclan && kclan.id !== 'outlaw') {
      pool = this.childCandidates(king, king.clan).filter(a => !ex.has(a.id));
      if (!pool.length) {
        pool = this.bloodKinCandidates(king, king.clan).filter(a => !ex.has(a.id));
        basis = 'blood kin';
      }
    }
    if (!pool.length) {
      basis = 'chosen successor';
      for (const a of this.agents) {
        if (a.dead || ex.has(a.id) || a.age < 15) continue;
        const cl = this.clanMap[a.clan];
        const isOtherChief = cl && cl.id !== 'outlaw' && cl.leaderId === a.id;
        const isOwnClan = a.clan === king.clan && king.clan !== 'outlaw';
        if (isOtherChief || isOwnClan) pool.push(a);
      }
    }
    if (!pool.length) return { agent: null, basis, label: basis, pool: [] };
    const score = (a) => this.heirScore(a) + (this.clanMap[a.clan]?.leaderId === a.id ? 26 : 0) + this.nobleParentCount(a) * 6;
    pool.sort((a, b) => score(b) - score(a));
    const best = pool[0];
    let label;
    if (basis === 'child') {
      label = best.age < 16 ? (pool.length > 1 ? 'eldest/strongest child heir' : 'child heir') : (pool.length > 1 ? 'strongest/eldest child' : 'only child');
      if (best.clan !== king.clan) label += ' through marriage tie';
    } else if (basis === 'blood kin') label = 'nearest blood kin';
    else label = 'chosen successor';
    return { agent: best, basis, label, pool };
  }

  declareHeirFor(clan, opts = {}) {
    if (!clan || clan.id === 'outlaw') return null;
    const leader = clan.leaderId ? this.agent(clan.leaderId) : null;
    if (!leader || leader.dead || leader.clan !== clan.id) return null;
    const sel = this.selectClanHeirFor(leader, clan.id);
    if (!sel) {
      const had = !!(clan.heirId || clan.heirBasis);
      clan.heirId = null; clan.heirBasis = null;
      if (had && !opts.quiet) this.log('No Heir Is Named', `${leader.name} of the ${clan.name} has no child, no close kin and no agreed successor. The question of who follows is left open to whoever can claim it.`, 'succession', true);
      this.refreshTitles();
      return null;
    }
    const prev = clan.heirId;
    const changed = prev !== sel.agent.id || clan.heirBasis !== sel.label;
    clan.heirId = sel.agent.id; clan.heirBasis = sel.label;
    if (changed) clan.heirSince = this.time;
    if (changed && !opts.quiet) {
      const a = sel.agent;
      const isChild = a.age < 16;
      const firstNaming = !this.milestones.has('first_heir_named');
      this.milestones.add('first_heir_named');
      this.log('An Heir Is Named', `${leader.name} of the ${clan.name} declares ${a.name}${isChild ? `, a child of ${Math.floor(a.age)},` : ''} as ${sel.label} and heir to the chiefdom.${isChild ? ' A regent will guard the child’s claim.' : ''}`, 'succession', firstNaming || isChild);
    }
    this.refreshTitles();
    return sel.agent;
  }

  declareCrownHeir(opts = {}) {
    const king = this.kingId ? this.agent(this.kingId) : null;
    if (!king || king.dead) { this.kingHeirId = null; this.kingHeirBasis = null; this.refreshTitles(); return null; }
    const sel = this.selectCrownHeirFor(king);
    if (!sel.agent) {
      this.kingHeirId = null; this.kingHeirBasis = null;
      if (!opts.quiet) this.log('The Crown Has No Heir', `${king.name}, High King, has no child, no close kin and no agreed successor. The high crown would pass to whoever can seize it.`, 'succession', true);
      this.refreshTitles();
      return null;
    }
    const prev = this.kingHeirId;
    const changed = prev !== sel.agent.id || this.kingHeirBasis !== sel.label;
    this.kingHeirId = sel.agent.id; this.kingHeirBasis = sel.label;
    if (changed) this.kingHeirSince = this.time;
    if (changed && !opts.quiet) {
      const a = sel.agent;
      const isChild = a.age < 16;
      const heirClan = this.clanMap[a.clan];
      const crossClan = heirClan && a.clan !== king.clan ? ` of the ${heirClan.name}` : '';
      this.log('The Crown’s Heir', `${king.name}, High King, names ${a.name}${crossClan}${isChild ? `, a child of ${Math.floor(a.age)},` : ''} as ${sel.label} and heir to the high crown.${isChild ? ' A regent will be named to rule until the child comes of age.' : ''}`, 'succession', true);
    }
    this.refreshTitles();
    return sel.agent;
  }

  chooseRegent(clan, heir, excludeIds = []) {
    if (!heir) return null;
    const ex = new Set(excludeIds);
    ex.add(heir.id);
    let best = null, bestScore = -Infinity;
    for (const a of this.agents) {
      if (a.dead || a.age < 16 || ex.has(a.id)) continue;
      const same = a.clan === heir.clan;
      const isParent = (heir.parents || []).includes(a.id);
      if (!same && !isParent) continue;
      const score = (isParent ? 110 : 0) + (same ? 36 : 0) + a.dominance * 0.5 + a.genome.loyalty * 30 + a.discoveries.length * 5 + this.meritScore(a) * 0.35 + (a.age > 40 ? 10 : 0);
      if (score > bestScore) { bestScore = score; best = a; }
    }
    return best;
  }

  installChief(clan, person, mode = 'inherit', opts = {}) {
    if (!clan || !person || person.dead) return false;
    const from = opts.from || null;
    const silent = !!opts.silent;
    clan.leaderId = person.id;
    clan.crisis = null;
    clan.heirId = null; clan.heirBasis = null; clan.regentId = null;
    person.clan = clan.id;
    if (clan.kingId && clan.kingId !== person.id) {
      const oldKing = this.agent(clan.kingId);
      if (!oldKing || oldKing.dead) clan.kingId = null;
    }
    if (person.age < 16) {
      const regent = this.chooseRegent(clan, person, opts.excludeIds || []);
      clan.regentId = regent ? regent.id : null;
      if (!silent) {
        if (regent) this.log('A Child-Chief and a Regent', `${person.name}, only ${Math.floor(person.age)} years old, inherits the chiefdom of the ${clan.name}${from ? ' after the death of ' + from.name : ''}. ${regent.name} is named Regent to rule in the child’s name until the age of sixteen.`, 'succession', true);
        else this.log('A Child-Chief Without a Regent', `${person.name}, only ${Math.floor(person.age)} years old, inherits the chiefdom of the ${clan.name}, but no regent can be found. The elders must guide the child as best they can.`, 'succession', true);
      }
    } else if (!silent) {
      if (mode === 'founder') {
        if (!this.first(`chief_${clan.id}`, () => this.log('A Chief Rises', `${person.name} takes command of the ${clan.name}. The strongest arm and the fullest larder now speak for the band.`, 'politics', true))) {
          this.log('A New Chief', `${person.name} takes command of the ${clan.name}, chosen by the strongest voices of the band.`, 'politics');
        }
      } else if (mode === 'usurp') {
        this.log('Usurpation', `${person.name} seizes the chiefdom of the ${clan.name} from ${from ? from.name : 'the line of the old chief'}, ending the contested succession.${from && !from.dead ? ` ${from.name} is stripped of the heir’s circlet and must kneel — or leave.` : ''}`, 'crisis', true);
      } else if (mode === 'confirm') {
        this.log('The Succession Is Settled', `${person.name} prevails in the contested succession and is confirmed Chief of the ${clan.name}. The rival claimants lay down their claims.`, 'succession', true);
      } else if (mode === 'crown') {
        this.log('A New Chief', `${person.name} also takes up the chiefdom of the ${clan.name}.`, 'succession');
      } else {
        this.log('A Chief Inherits', `${person.name} inherits the chiefdom of the ${clan.name}${from ? ' from ' + from.name : ''}. The hearths are kindled in the new chief’s name.`, 'succession', true);
      }
    }
    this.refreshTitles();
    this.declareHeirFor(clan, { quiet: silent });
    this.refreshTitles();
    return true;
  }

  installCrown(person, mode = 'inherit', opts = {}) {
    if (!person || person.dead) return false;
    const from = opts.from || null;
    const deadKing = opts.deadKing || null;
    const silent = !!opts.silent;
    this.kingId = person.id;
    this.kingCrisis = null;
    this.kingRegentId = null;
    this.crownSince = this.time;
    this.kingHeirId = null; this.kingHeirBasis = null;
    for (const c of this.clans) {
      if (c.id !== person.clan && c.kingId && c.kingId !== person.id) {
        const old = this.agent(c.kingId);
        if (!old || old.dead || c.id !== 'outlaw') c.kingId = null;
      }
    }
    const pclan = this.clanMap[person.clan];
    if (pclan) pclan.kingId = person.id;
    if (!silent) {
      if (mode === 'inherit') {
        this.log('The Crown Passes', `${person.name} inherits the high crown from ${from ? from.name : 'the late High King'}. The clan chiefs are called to renew their oaths beneath the old stones.`, 'succession', true);
      } else if (mode === 'confirm') {
        this.log('The Crown Is Confirmed', `${person.name} prevails in the contested succession and is hailed High King of the valley. The rival claimants bend the knee.`, 'succession', true);
      } else if (mode === 'usurp') {
        this.log('The Throne Is Usurped', `${person.name} wrests the high crown from ${from ? from.name : 'the heir'}${deadKing ? ' after the death of ' + deadKing.name : ''}, ending the contested succession. The valleys hold their breath.`, 'crisis', true);
      }
    }
    if (person.age < 16) {
      const regent = this.chooseRegent(pclan, person, opts.excludeIds || []);
      this.kingRegentId = regent ? regent.id : null;
      if (!silent) {
        if (regent) this.log('A Child-King and a Regent', `${person.name}, only ${Math.floor(person.age)} years old, wears the high crown. ${regent.name} is named Regent of the realm until the child comes of age.`, 'succession', true);
        else this.log('A Child-King Without a Regent', `${person.name}, only ${Math.floor(person.age)} years old, inherits the high crown, but no regent can be found. The chiefs rule by council until the child comes of age.`, 'succession', true);
      }
    }
    if (pclan && !pclan.crisis && pclan.id !== 'outlaw') {
      const l = pclan.leaderId ? this.agent(pclan.leaderId) : null;
      if (!l || l.dead) this.installChief(pclan, person, 'crown', { silent: true });
    }
    this.refreshTitles();
    this.declareCrownHeir({ quiet: silent });
    this.refreshTitles();
    return true;
  }

  crownBidPower(a) {
    const cl = this.clanMap[a.clan];
    return this.meritScore(a) + (cl && cl.leaderId === a.id ? 28 : 0) + (cl ? cl.pop * 0.8 + cl.structures * 3 : 0) + (a.age >= 16 ? 10 : -10);
  }

  crisisSupport(a, ctx) {
    const cl = this.clanMap[a.clan];
    let s = a.dominance * 0.55 + a.kills * 9 + a.genome.muscle * 20 + a.genome.aggression * 16 + a.tributes * 0.5 + Math.min(a.inv.food, 20) * 0.7 + a.age * 0.8 + this.rand() * 14;
    if (ctx.kind === 'chief') {
      s += (a.id === ctx.heirId ? 26 : 0) + (a.age >= 16 ? 14 : -12) + (cl && cl.leaderId === a.id ? 8 : 0);
    } else {
      s += (a.id === ctx.heirId ? 32 : 0) + (a.age >= 16 ? 14 : -18) + (cl ? cl.pop * 1.1 + cl.structures * 4.5 : 0) + (cl && cl.leaderId === a.id ? 18 : 0) + a.discoveries.length * 4;
    }
    return s;
  }

  chiefSuccession(clan, dead, savedHeirId) {
    const prevHeir = savedHeirId ? this.agent(savedHeirId) : null;
    const prevValid = prevHeir && !prevHeir.dead && (prevHeir.clan === clan.id || (dead.children || []).includes(prevHeir.id));
    let candidate = prevValid ? prevHeir : null;
    let basis = clan.heirBasis || 'heir';
    const declared = !!candidate;
    if (!candidate) {
      const sel = this.selectClanHeirFor(dead, clan.id);
      if (sel) { candidate = sel.agent; basis = sel.label; }
    }
    clan.heirId = null; clan.heirBasis = null; clan.regentId = null; clan.crisis = null;
    if (!candidate) {
      clan.leaderId = null;
      this.log('The Chiefdom Lies Empty', `${dead.name} of the ${clan.name} is dead with no heir of the blood and no chosen successor. The hearth cools while the elders argue.`, 'succession', true);
      this.refreshTitles();
      return;
    }
    const rivals = [];
    for (const a of this.agents) {
      if (a.dead || a.clan !== clan.id || a.id === candidate.id || a.age < 15) continue;
      rivals.push(a);
    }
    rivals.sort((a, b) => this.meritScore(b) - this.meritScore(a));
    const topRivals = rivals.slice(0, 2);
    const child = candidate.age < 16;
    let chance = 0;
    if (topRivals.length) {
      const rivalPower = this.meritScore(topRivals[0]);
      const heirPower = this.meritScore(candidate);
      if (child) chance = 0.78;
      else chance = clamp(0.24 + (rivalPower > heirPower ? (rivalPower - heirPower) * 0.006 : 0) + topRivals[0].genome.aggression * 0.22 + (declared ? 0 : 0.12), 0, 0.82);
    }
    if (topRivals.length && this.rand() < chance) {
      const claimants = [candidate, ...topRivals].map(a => ({ id: a.id, support: this.crisisSupport(a, { kind: 'chief', heirId: candidate.id, clanId: clan.id }) }));
      const crisis = {
        id: ++this.crisisSeq, kind: 'chief', clanId: clan.id, clanName: clan.name, title: clan.name,
        heirId: candidate.id, heirBasis: basis, fromId: dead.id, fromName: dead.name,
        claimants, startedAt: this.time, resolveAt: this.time + 15 + this.rand() * 10, nextDuelAt: this.time + 5 + this.rand() * 3,
      };
      clan.leaderId = null; clan.crisis = crisis; this.crises.push(crisis);
      this.log('A Succession Crisis', `${dead.name} is dead, and the ${clan.name} cannot agree who should rule. ${candidate.name}${child ? `, a child of ${Math.floor(candidate.age)},` : ''} claims the chiefdom as ${basis}; ${topRivals.map(r => r.name).join(' and ')} rise to contest it. The band arms itself for a contest of wills.`, 'crisis', true);
    } else {
      clan.leaderId = null;
      this.installChief(clan, candidate, 'inherit', { from: dead });
    }
    this.refreshTitles();
  }

  crownSuccession(dead, savedHeirId) {
    const prevHeir = savedHeirId ? this.agent(savedHeirId) : null;
    let candidate = prevHeir && !prevHeir.dead ? prevHeir : null;
    let basis = this.kingHeirBasis || 'heir';
    if (!candidate) {
      const sel = this.selectCrownHeirFor(dead);
      if (sel && sel.agent) { candidate = sel.agent; basis = sel.label; }
    }
    this.kingHeirId = null; this.kingHeirBasis = null; this.kingRegentId = null; this.kingId = null;
    for (const c of this.clans) if (c.kingId === dead.id) c.kingId = null;
    if (!candidate) {
      this.log('The High Crown Lies Empty', `${dead.name}, High King, dies without an heir. No hand is yet strong enough to claim the high crown; the clans rule themselves until one rises.`, 'crisis', true);
      this.refreshTitles();
      return;
    }
    const uniq = new Map();
    for (const c of this.clans) {
      if (c.hidden || c.id === 'outlaw' || !c.leaderId) continue;
      const a = this.agent(c.leaderId);
      if (a && !a.dead && a.id !== candidate.id && a.age >= 15) uniq.set(a.id, a);
    }
    if (candidate.clan !== dead.clan) {
      for (const a of this.agents) {
        if (!a.dead && a.clan === dead.clan && a.id !== candidate.id && a.age >= 15) uniq.set(a.id, a);
      }
    }
    const ranked = [...uniq.values()].sort((a, b) => this.crownBidPower(b) - this.crownBidPower(a));
    const topRivals = ranked.slice(0, 2);
    const child = candidate.age < 16;
    let chance = 0;
    if (topRivals.length) {
      if (child) chance = 0.86;
      else {
        const rivalPower = this.crownBidPower(topRivals[0]);
        const heirPower = this.crownBidPower(candidate);
        chance = clamp(0.26 + (rivalPower > heirPower ? (rivalPower - heirPower) * 0.008 : 0) + topRivals[0].genome.aggression * 0.2, 0, 0.86);
      }
    }
    if (topRivals.length && this.rand() < chance) {
      const claimants = [candidate, ...topRivals].map(a => ({ id: a.id, support: this.crisisSupport(a, { kind: 'crown', heirId: candidate.id }) }));
      const crisis = {
        id: ++this.crisisSeq, kind: 'crown', clanId: null, clanName: 'the High Crown', title: 'the High Crown',
        heirId: candidate.id, heirBasis: basis, fromId: dead.id, fromName: dead.name,
        claimants, startedAt: this.time, resolveAt: this.time + 18 + this.rand() * 10, nextDuelAt: this.time + 5 + this.rand() * 3,
      };
      this.kingCrisis = crisis; this.crises.push(crisis);
      this.log('The Crown Is Contested', `${dead.name}, High King, is dead. ${candidate.name}${child ? `, a child of ${Math.floor(candidate.age)},` : ''} is named heir as ${basis}, but ${topRivals.map(r => r.name + (this.clanMap[r.clan]?.leaderId === r.id ? ` of the ${this.clanMap[r.clan].name}` : '')).join(' and ')} dispute the high crown. The clans take sides; the succession hangs on the contest.`, 'crisis', true);
    } else {
      this.installCrown(candidate, 'inherit', { from: dead, deadKing: dead });
    }
    this.refreshTitles();
  }

  handleSuccessionOnDeath(dead) {
    const clan = this.clanMap[dead.clan];
    const savedChiefHeir = clan ? clan.heirId : null;
    const savedCrownHeir = this.kingHeirId;
    const wasKing = this.kingId === dead.id;
    const wasChief = !!(clan && clan.leaderId === dead.id);
    const wasRegent = (clan && clan.regentId === dead.id) || this.kingRegentId === dead.id;
    const wasHeir = (clan && clan.heirId === dead.id) || this.kingHeirId === dead.id;
    if (!wasKing && !wasChief) {
      if (wasRegent || wasHeir) this.refreshTitles();
      return;
    }
    dead.deadTitle = dead.title || dead.deadTitle || '';
    if (wasKing) {
      this.kingId = null;
      this.kingRegentId = null;
      for (const c of this.clans) if (c.kingId === dead.id) c.kingId = null;
    }
    if (wasChief) {
      clan.leaderId = null;
      clan.regentId = null;
      this.chiefSuccession(clan, dead, savedChiefHeir);
    }
    if (wasKing) this.crownSuccession(dead, savedCrownHeir);
    this.refreshTitles();
  }

  updateCrises(dt) {
    dt = dt || 0;
    const active = [];
    if (this.kingCrisis) active.push(this.kingCrisis);
    for (const c of this.clans) if (c.crisis) active.push(c.crisis);
    for (const crisis of active) {
      crisis.claimants = crisis.claimants.filter(cl => { const a = this.agent(cl.id); return a && !a.dead; });
      if (crisis.claimants.length <= 1 || this.time >= crisis.resolveAt) { this.resolveCrisis(crisis); continue; }
      if (this.time < crisis.nextDuelAt) continue;
      crisis.nextDuelAt = this.time + 4.5 + this.rand() * 3.5;
      for (const cl of crisis.claimants) {
        const a = this.agent(cl.id);
        if (!a) continue;
        cl.support = clamp(cl.support + (a.dominance - 45) * 0.085 + (a.age >= 16 ? 0.9 : -0.8) + (this.rand() - 0.5) * 4.2 + Math.min(a.inv.food, 20) * 0.08 + (a.id === crisis.heirId ? -0.35 : 0.25), 0, 240);
      }
      if (this.rand() < 0.62) this.crisisDuel(crisis);
    }
    void dt;
  }

  crisisDuel(crisis) {
    const sorted = crisis.claimants.slice().sort((a, b) => b.support - a.support);
    if (sorted.length < 2) return;
    const top = sorted[0];
    const second = sorted[1];
    let A = this.agent(top.id), B = this.agent(second.id);
    if (!A || !B || A.dead || B.dead) return;
    if (this.rand() < 0.5) { const tmp = A; A = B; B = tmp; }
    const power = (a) => a.dominance * 0.55 + a.genome.muscle * 35 + a.genome.height * 12 + (a.weapon ? WEAPONS[a.weapon].bonus * 12 : 0) + a.armor * 10 + a.kills * 1.5 + this.rand() * 22;
    const pa = power(A), pb = power(B);
    const winner = pa >= pb ? A : B, loser = pa >= pb ? B : A;
    const wc = crisis.claimants.find(c => c.id === winner.id);
    const lc = crisis.claimants.find(c => c.id === loser.id);
    if (!wc || !lc) return;
    const title = crisis.kind === 'crown' ? 'A Duel for the Crown' : 'A Duel for the Succession';
    loser.health -= 7 + this.rand() * 11; loser.scars += 1; loser.fear = Math.min(100, loser.fear + 18);
    lc.support = clamp(lc.support - (7 + this.rand() * 7), 0, 240);
    wc.support += 5 + this.rand() * 5;
    winner.dominance = Math.min(100, winner.dominance + 2);
    this.blood.push({ id: this.bloodId++, x: loser.x, z: loser.z, r: 0.28 + this.rand() * 0.25, alpha: 0.5, born: this.time });
    if (this.blood.length > 95) this.blood.shift();
    if (loser.health <= 0) {
      this.log(title, `${winner.name} strikes down ${loser.name} in a duel over ${crisis.kind === 'crown' ? 'the high crown' : 'the ' + crisis.clanName + ' chiefdom'}. The claim of ${loser.name} dies with ${loser.sex === 'f' ? 'her' : 'him'}.`, 'crisis', false);
      this.killAgent(loser, 'slain in the succession contest', winner);
    } else {
      this.log(title, `${winner.name} bests ${loser.name} before the assembled kin. ${loser.name} yields with a bloodied face; the claim is weakened but not abandoned.`, 'crisis', false);
    }
  }

  resolveCrisis(crisis) {
    if (crisis.kind === 'crown') {
      if (this.kingCrisis === crisis) this.kingCrisis = null;
    } else {
      const cl = this.clanMap[crisis.clanId];
      if (cl && cl.crisis === crisis) cl.crisis = null;
    }
    this.crises = this.crises.filter(c => c !== crisis);
    const claimants = crisis.claimants.map(cl => ({ cl, a: this.agent(cl.id) })).filter(x => x.a && !x.a.dead);
    if (!claimants.length) { this.refreshTitles(); return; }
    let winner = claimants[0], best = -Infinity;
    for (const x of claimants) {
      const score = x.cl.support + (x.a.age >= 16 ? 4 : -3) + this.crownBidPower(x.a) * 0.12 + this.rand() * 8;
      if (score > best) { best = score; winner = x; }
    }
    const win = winner.a;
    const oldHeir = this.agent(crisis.heirId);
    const wasHeir = win.id === crisis.heirId;
    const ex = crisis.claimants.map(c => c.id).filter(id => id !== win.id);
    if (crisis.kind === 'chief') {
      const clan = this.clanMap[crisis.clanId];
      this.installChief(clan, win, wasHeir ? 'confirm' : 'usurp', { from: oldHeir, excludeIds: ex });
    } else {
      this.installCrown(win, wasHeir ? 'confirm' : 'usurp', { from: oldHeir, deadKing: this.agent(crisis.fromId), excludeIds: ex });
    }
    this.refreshTitles();
  }

  ensureHeirs() {
    let dirty = false;
    for (const c of this.clans) {
      if (c.id === 'outlaw' || c.crisis) continue;
      const leader = c.leaderId ? this.agent(c.leaderId) : null;
      if (!leader || leader.dead || leader.clan !== c.id) continue;
      if (leader.age >= 16) {
        if (c.regentId) {
          const reg = this.agent(c.regentId);
          c.regentId = null;
          this.log('A Ruler Comes of Age', `${leader.name} reaches the age of sixteen and takes the chiefdom of the ${c.name} into ${leader.sex === 'f' ? 'her' : 'his'} own hands.${reg && !reg.dead ? ' The regency of ' + reg.name + ' ends.' : ''}`, 'succession', true);
          dirty = true;
        }
      } else {
        const reg = c.regentId ? this.agent(c.regentId) : null;
        if (!reg || reg.dead || c.regentId === leader.id) {
          const newReg = this.chooseRegent(c, leader);
          c.regentId = newReg ? newReg.id : null;
          if (newReg) {
            this.log('A New Regent', `${newReg.name} takes up the regency of the ${c.name} for the child-chief ${leader.name}.`, 'succession', true);
            dirty = true;
          }
        }
      }
      const heir = c.heirId ? this.agent(c.heirId) : null;
      const heirIsChild = !!(heir && (leader.children || []).includes(heir.id));
      if (!heir || heir.dead || (heir.clan !== c.id && !heirIsChild) || heir.id === leader.id || heir.id === c.regentId) {
        this.declareHeirFor(c, { quiet: false });
        dirty = true;
      }
    }
    if (this.kingId) {
      const king = this.agent(this.kingId);
      if (king && !king.dead) {
        if (king.age >= 16) {
          if (this.kingRegentId) {
            const reg = this.agent(this.kingRegentId);
            this.kingRegentId = null;
            this.log('The High King Comes of Age', `${king.name} comes of age and takes the high crown into ${king.sex === 'f' ? 'her' : 'his'} own hands.${reg && !reg.dead ? ' The regency of ' + reg.name + ' ends.' : ''}`, 'succession', true);
            dirty = true;
          }
        } else {
          const reg = this.kingRegentId ? this.agent(this.kingRegentId) : null;
          if (!reg || reg.dead || this.kingRegentId === king.id) {
            const newReg = this.chooseRegent(this.clanMap[king.clan], king);
            this.kingRegentId = newReg ? newReg.id : null;
            if (newReg) {
              this.log('A New Regent of the Realm', `${newReg.name} takes up the regency of the realm for the child High King ${king.name}.`, 'succession', true);
              dirty = true;
            }
          }
        }
        const heir = this.kingHeirId ? this.agent(this.kingHeirId) : null;
        if (!heir || heir.dead || heir.id === king.id || heir.clan === 'outlaw') {
          this.declareCrownHeir({ quiet: false });
          dirty = true;
        }
      }
    } else if (!this.kingCrisis) {
      if (this.kingHeirId || this.kingHeirBasis || this.kingRegentId) {
        this.kingHeirId = null; this.kingHeirBasis = null; this.kingRegentId = null;
        dirty = true;
      }
    }
    if (dirty) this.refreshTitles();
  }

  assignChiefs(silent = true, onlyClan = null) {
    for (const c of this.clans) {
      if (c.id === 'outlaw' || (onlyClan && c.id !== onlyClan)) continue;
      if (c.crisis) continue; // the chiefdom is being contested
      const current = c.leaderId ? this.agent(c.leaderId) : null;
      if (current && !current.dead && current.clan === c.id) continue; // inherited or established rulers keep their seat
      if (c.leaderId) {
        const old = this.agent(c.leaderId);
        if (old && old.dead) old.deadTitle = old.deadTitle || old.title || '';
      }
      let best = null, bestScore = -Infinity;
      for (const a of this.agents) {
        if (a.dead || a.clan !== c.id || a.age < 15) continue;
        const score = this.meritScore(a) + (c.leaderId === a.id ? 10 : 0);
        if (score > bestScore) { bestScore = score; best = a; }
      }
      if (best) {
        c.leaderId = null; c.regentId = null; c.heirId = null; c.heirBasis = null;
        this.installChief(c, best, 'founder', { silent });
      } else if (c.leaderId) {
        c.leaderId = null;
      }
    }
    if (!silent) this.refreshTitles();
  }

  evaluateKingship() {
    if (this.kingCrisis) return;
    if (this.kingId) {
      const k = this.agent(this.kingId);
      if (k && !k.dead) return;
      this.kingId = null;
      for (const c of this.clans) if (c.kingId === k?.id) c.kingId = null;
    }
    // A chief of a strong clan, with a keepsake of legitimacy (a shrine or keep), may claim kingship.
    const claimants = this.clans.filter(c => !c.hidden && c.id !== 'outlaw' && c.leaderId && c.pop > 0 && !c.crisis);
    claimants.sort((a, b) => (b.pop + b.structures * 3 + (b.kingId ? 5 : 0)) - (a.pop + a.structures * 3));
    // In a Crown Campaign the player's chosen house is given first claim once it is strong enough.
    if (this.campaign && !this.campaign.ended) {
      const cc = this.clanMap[this.campaign.rulerClan];
      if (cc && cc.leaderId && cc.pop > 0 && !cc.crisis) {
        const l = this.agent(cc.leaderId);
        const legit = this.structures.some(s => s.clan === cc.id && s.built && (s.type === 'shrine' || s.type === 'keep'));
        const power = l ? l.dominance + cc.structures * 7 + cc.pop * 1.2 + l.kills * 8 : 0;
        if (l && !l.dead && l.age >= 16 && legit && this.era >= 3 && power > 80) {
          const firstCrown = this.first('first_king', () => this.log('A King is Crowned', `${l.name} of the ${cc.name} is hailed High King beneath the shrine stones. Other chiefs send tribute — or sharpen their knives.`, 'politics', true));
          this.installCrown(l, 'founder', { from: null });
          if (!firstCrown) this.log('A New High King', `${l.name} of the ${cc.name} is raised to the high crown beneath the shrine stones.`, 'politics', true);
          for (const o of claimants) {
            if (o.id === cc.id) continue;
            const ol = this.agent(o.leaderId);
            if (!ol) continue;
            if (o.pop + o.structures * 2 < cc.pop + cc.structures * 3) {
              o.vassalOf = cc.id; o.overlordId = cc.id; cc.vassalOf = null;
              this.first(`vassal_${o.id}`, () => this.log('Banners Lowered', `The ${o.name} bend the knee to High King ${l.name}, promising tribute and warriors in exchange for peace.`, 'politics', true));
            }
          }
          return;
        }
      }
    }
    for (const c of claimants) {
      const l = this.agent(c.leaderId);
      if (!l || l.dead || l.age < 16) continue;
      const legit = this.structures.some(s => s.clan === c.id && s.built && (s.type === 'shrine' || s.type === 'keep'));
      const power = l.dominance + c.structures * 7 + c.pop * 1.2 + (l.kills * 8);
      if (legit && this.era >= 3 && power > 112) {
        const firstCrown = this.first('first_king', () => this.log('A King is Crowned', `${l.name} of the ${c.name} is hailed High King beneath the shrine stones. Other chiefs send tribute — or sharpen their knives.`, 'politics', true));
        this.installCrown(l, 'founder', { from: null });
        if (!firstCrown) this.log('A New High King', `${l.name} of the ${c.name} is raised to the high crown beneath the shrine stones.`, 'politics', true);
        // vassalize weaker neighbours
        for (const o of claimants) {
          if (o.id === c.id) continue;
          const ol = this.agent(o.leaderId);
          if (!ol) continue;
          if (o.pop + o.structures * 2 < c.pop + c.structures * 3) {
            o.vassalOf = c.id; o.overlordId = c.id; c.vassalOf = null;
            this.first(`vassal_${o.id}`, () => this.log('Banners Lowered', `The ${o.name} bend the knee to High King ${l.name}, promising tribute and warriors in exchange for peace.`, 'politics', true));
          }
        }
        break;
      }
    }
  }

  refreshTitles() {
    const claimants = new Set();
    if (this.kingCrisis) for (const c of this.kingCrisis.claimants) claimants.add(c.id);
    for (const cl of this.clans) if (cl.crisis) for (const c of cl.crisis.claimants) claimants.add(c.id);
    for (const a of this.agents) {
      if (!a) continue;
      const d = a.dignity || (a.dignity = {});
      if (a.dead) {
        d.highKing = d.chief = d.crownHeir = d.heir = d.regent = d.claimant = false;
        continue;
      }
      const clan = a.clan !== 'outlaw' ? this.clanMap[a.clan] : null;
      const lordHold = this.holdings && this.holdings.length ? this.holdings.find(h => h.lordId === a.id) : null;
      a.lordOf = lordHold ? lordHold.id : null;
      d.highKing = this.kingId === a.id;
      d.chief = !d.highKing && !!clan && clan.leaderId === a.id;
      d.crownHeir = !d.highKing && this.kingHeirId === a.id;
      const heirOfClan = (!d.highKing && !d.crownHeir && !d.chief) ? this.clans.find(c => c.heirId === a.id) : null;
      d.heir = !d.highKing && !d.crownHeir && !d.chief && !!heirOfClan && !!clan;
      d.regent = this.kingRegentId === a.id || (!!clan && clan.regentId === a.id);
      d.claimant = claimants.has(a.id);
      let t = '';
      if (d.highKing) t = 'High King';
      else if (d.chief) t = 'Chief';
      else if (d.crownHeir) t = 'Crown Heir';
      else if (d.regent) t = 'Regent';
      else if (d.heir) t = 'Heir';
      else if (d.claimant) t = 'Claimant';
      else if (lordHold) t = `${a.sex === 'f' ? 'Lady' : 'Lord'} of ${lordHold.name}`;
      else if (a.clan === 'outlaw') t = 'Bandit';
      a.title = t;
    }
  }

  checkKingTitles() { this.refreshTitles(); }

  autoFeuds() {
    if (this.isTruceOfYears()) return;
    // Resource pressure & faith differences slowly turn neighbours into enemies.
    const clans = this.clans.filter(c => !c.hidden && c.id !== 'outlaw' && c.pop > 0);
    for (let i = 0; i < clans.length; i++) for (let j = i + 1; j < clans.length; j++) {
      const a = clans[i], b = clans[j], key = [a.id, b.id].sort().join('|');
      if (this.feuds.has(key)) continue;
      if (this.hasTradePact(a.id, b.id)) continue;
      const leaders = [this.agent(a.leaderId), this.agent(b.leaderId)];
      if (!leaders[0] || !leaders[1]) continue;
      const aggr = (leaders[0].genome.aggression + leaders[1].genome.aggression) * 0.5;
      const hungry = (leaders[0].hunger + leaders[1].hunger) / 200;
      const monolith = this.monoliths.length > 0 && this.knows.has('faith');
      const clash = !!(a.doctrine && b.doctrine && a.doctrine !== b.doctrine);
      const pressure = this.weather.droughtT > 0 ? 0.25 : this.famineActive ? 0.22 : 0;
      const chance = dtSafe(0.0006 + aggr * 0.0009 + hungry * 0.0012 + pressure * 0.004 + (monolith ? 0.002 : 0) + (clash ? 0.0025 : 0));
      if (this.rand() < chance) {
        this.setFeud(a.id, b.id, true, { quiet: true });
        const holy = monolith || clash;
        const title = holy ? 'A Holy War' : 'Clan Feud Declared';
        const keyEvt = `auto_feud_${key}_${Math.floor(this.time / 60)}`;
        if (!this.milestones.has(keyEvt)) {
          this.milestones.add(keyEvt);
          let text;
          if (clash) {
            const da = DOCTRINES[a.doctrine], db = DOCTRINES[b.doctrine];
            text = `The ${a.name} keep ${da ? da.name : 'their own rites'} while the ${b.name} hold to ${db ? db.name : 'other rites'}. Prayers harden into curses, shrine stones are stoned, and raids begin before the week is out.`;
          } else if (monolith) {
            text = `Both the ${a.name} and the ${b.name} claim the Black Obelisk. Prayers turn to war cries; raids begin before the week is out.`;
          } else {
            text = `Hunger and pride curdle between the ${a.name} and the ${b.name}. Raids flare along the paths, and blood is answered with blood.`;
          }
          this.log(title, text, 'war', true);
          if (holy) this.religion.holyWars++;
        }
      }
    }
  }

  updatePlague(dt) {
    if (this.cooldowns.plague > 0) this.cooldowns.plague = Math.max(0, this.cooldowns.plague - dt);
    if (!this.plague.active) return;
    let infected = 0;
    for (const a of this.agents) {
      if (a.dead) continue;
      if (a.infection > 0) {
        infected++;
        a.infection -= dt * (a.clan !== 'outlaw' && this.hasStructure(a.clan, 'infirmary', true) ? 1.35 : 1);
        a.sickT = 0.2;
        if (a.infection <= 0) { a.infection = 0; a.immune = 18; a.health = Math.min(a.maxHealth, a.health + 12); }
      } else if (a.immune <= 0) {
        // contagion by proximity to the sick
        for (const b of this.agents) {
          if (b.dead || b.infection <= 0) continue;
          if (b === a) continue;
          const d = (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
          if (d < 2.8 && this.rand() < dt * 0.11 * (1.3 - a.genome.diseaseResist)) { a.infection = 14 + this.rand() * 11; a.sickT = 0.2; break; }
        }
      }
    }
    this.plague.infected = infected;
    if (infected === 0) {
      this.plague.active = false;
      this.log('The Coughing Ends', `The ${this.plague.name || 'plague'} burns itself out, leaving ${this.plague.deaths} dead and a wary quiet behind it.`, 'plague', false);
    }
  }

  updateBones(dt) {
    // fade very old decals; nothing else required
    for (const b of this.blood) if (b.alpha > 0.12) b.alpha -= dt * 0.008;
  }

  autoEvents(dt) {
    // famine surveillance
    let sumHunger = 0, n = 0;
    for (const a of this.agents) { if (!a.dead) { sumHunger += a.hunger; n++; } }
    const avg = n ? sumHunger / n : 0;
    if (avg > 68) this.famineT += dt; else this.famineT = Math.max(0, this.famineT - dt * 0.4);
    if (this.famineT > 12 && !this.famineActive && this.time - this.lastFamine > 80) {
      this.famineActive = true; this.lastFamine = this.time;
      const names = ['The Great Northern Famine', 'The Long Hunger', 'The Grey Harvest', 'The Winter of Empty Bowls'];
      const title = names[Math.floor(this.rand() * names.length)];
      this.log(`${title}`, `Hunger stalks every camp. Grain stores empty, beasts grow scarce, and the weakest begin to eye their neighbours' bowls.`, 'famine', true);
    }
    if (this.famineActive && avg < 48) {
      this.famineActive = false;
      for (const a of this.agents) {
        if (!a.dead && a.famineStruck) this.onFamineSurvival(a);
        a.famineStruck = false; a.severeFamineT = 0;
      }
      this.log('Granaries Refilled', 'The lean season breaks. Full bowls quiet old quarrels, for now.', 'famine');
    }
    // natural discoveries for law etc. through social context
    if (!this.knows.has('law') && this.knows.has('fire')) {
      for (const c of this.clans) {
        if (c.hidden || c.id === 'outlaw' || !c.leaderId) continue;
        const leader = this.agent(c.leaderId);
        if (!leader) continue;
        const social = this.nearClanmates(leader, 5) >= 1 && this.nearStructure(leader, ['campfire', 'workshop', 'shrine'], 9);
        if (social && this.rand() < dt * 0.07) {
          this.discoverTech('law', leader); break;
        }
      }
    }
    // Bounty/drought gentle auto scheduling for weather (no need to spam logs)
    if (this.plague.active) {
      this.plague.deaths = this.agents.filter(a => a.dead && a.deathCause === 'plague').length;
    }
  }

  // ---------------------------------------------------------------------------
  // Divine powers
  // ---------------------------------------------------------------------------

  powerPlague() {
    if (this.cooldowns.plague > 0) return false;
    this.cooldowns.plague = 12;
    const alive = this.agents.filter(a => !a.dead && a.infection <= 0);
    if (!alive.length) return false;
    // infect agents near the middle of the most crowded band
    const sorted = alive.slice().sort((a, b) => {
      const ca = this.clanOf(a), cb = this.clanOf(b);
      return (cb.pop + cb.structures * 2) - (ca.pop + ca.structures * 2);
    });
    let infected = 0;
    for (const a of sorted.slice(0, 4)) {
      if (a.dead) continue;
      a.infection = 16 + this.rand() * 12; a.sickT = 0.2; a.immune = 0; infected++;
    }
    if (!this.plague.active) {
      this.plague.active = true;
      this.plague.deaths = 0;
      this.plague.started = this.time;
      const titles = ['The Coughing Plague', 'The Grey Fever', 'The Wasting', 'The Shaking Sickness'];
      this.plague.name = titles[Math.floor(this.rand() * titles.length)];
      this.log(this.plague.name, `A fever takes root in ${infected} bodies. It travels by breath and touch; the clans have no remedy but distance — and they barely understand that.`, 'plague', true);
    } else {
      this.log('The Sickness Spreads', `${infected} more souls catch the ${this.plague.name}. Fear races ahead of the fever.`, 'plague');
    }
    return true;
  }

  powerDrought() {
    if (this.cooldowns.drought > 0) return false;
    this.cooldowns.drought = 8;
    this.weather.droughtT = 55;
    this.weather.precipTarget = 0;
    this.log('The Sky Closes', 'The clouds thin to a memory. Wells sink, the river shrinks, and grain patches wither under a hard white sun. Rival bands will fight over fertile banks.', 'weather', true);
    return true;
  }

  powerBounty() {
    if (this.cooldowns.bounty > 0) return false;
    this.cooldowns.bounty = 8;
    this.weather.bountyT = 50;
    this.weather.droughtT = 0;
    this.log('A Grey Bounty', 'Warm rain drifts over the valley for days. Berries swell, grain ripens, and every hidden root seems to call out to be gathered.', 'weather', true);
    return true;
  }

  powerSmite(x, z) {
    if (this.cooldowns.smite > 0) return false;
    this.cooldowns.smite = 6;
    this.lastFlash = { x, z, t: this.time };
    let struck = 0;
    for (const a of this.agents) {
      if (a.dead) continue;
      const d = (a.x - x) ** 2 + (a.z - z) ** 2;
      if (d < 9) {
        a.health -= 55 - d * 4; a.fear = Math.min(100, a.fear + 55); a.scars += 2; struck++;
        if (a.health <= 0) this.killAgent(a, 'lightning');
      }
    }
    this.log('The Sky Strikes', `A white blade of lightning splits the sky and blasts the earth${struck ? `, felling ${struck} nearby` : ''}. The clans see an omen — some will build shrines, some will blame their enemies.`, 'omen', true);
    // superstition: chance to accelerate faith discovery near stones
    if (!this.knows.has('faith') && this.knows.has('fire')) {
      const a = this.agents.find(a => !a.dead);
      if (a) { const t = TECHS.faith; if (t.requires.every(r => this.knows.has(r))) this.discoverTech('faith', a); }
    }
    return true;
  }

  placeMonolith(x, z) {
    if (this.cooldowns.monolith > 0) return false;
    this.cooldowns.monolith = 10;
    const mp = this.clampWorld(x, z); x = mp.x; z = mp.z;
    const m = { id: this.monolithId++, kind: 'monolith', x, z, y: groundHeight(x, z), amount: Infinity, alive: true, regrow: 0, respawn: 0, phase: this.rand() * 6, scale: 1.35 };
    this.monoliths.push(m);
    this.resources.push(m);
    this.log('The Black Obelisk', 'A seamless black obelisk falls from an empty sky and plants itself in the earth with a sound like a closing door. It is cold, scriptless, and utterly unbreakable. Every band wants it.', 'omen', true);
    for (const a of this.agents) {
      if (a.dead) continue;
      const d = (a.x - x) ** 2 + (a.z - z) ** 2;
      if (d < 900) a.fear = Math.min(100, a.fear + 28);
    }
    // Faith is forced by the omen; all clans now want a shrine near it.
    if (!this.knows.has('faith')) {
      const a = this.agents.find(a => !a.dead) || null;
      const t = TECHS.faith;
      if (a && t.requires.every(r => this.knows.has(r))) {
        this.knows.add('faith');
        this.knowledge.set('faith', { discovererId: a.id, discoverer: a.name, clan: a.clan, time: this.time, day: this.day, year: this.year });
        this.milestones.add('discovery_faith');
        this.log(t.title, `The black stone is read as a sign. ${t.text}`, 'faith', true);
        a.discoveries.push({ id: 'faith', time: this.time, day: this.day });
      }
    }
    for (const c of this.clans) {
      if (c.hidden || c.id === 'outlaw') continue;
      for (const o of this.clans) {
        if (o.id === c.id || o.hidden || o.id === 'outlaw') continue;
        const key = [c.id, o.id].sort().join('|');
        if (!this.feuds.has(key) && this.rand() < 0.65) this.setFeud(c.id, o.id, true);
      }
      // drop any existing shrine plan so it can be re-sited nearer the obelisk
      if (!this.hasStructure(c.id, 'shrine', true)) {
        const site = this.structures.find(s => s.clan === c.id && s.type === 'shrine' && !s.built);
        if (site) { this.structures = this.structures.filter(s => s !== site); }
      }
    }
    this.first('monolith_war', () => this.log('War for the Black Stone', 'Three banners converge on the fallen obelisk. Shrines and blood will be raised on the same ground.', 'war', true));
    this.cooldowns.monolith = 10;
    return m;
  }

  // ---------------------------------------------------------------------------
  // Warbands, field battles, battering rams and sieges
  // ---------------------------------------------------------------------------

  getWarband(id) {
    if (id == null) return null;
    return this.warbands.find(w => w.id === id && w.state !== 'disbanded') || null;
  }

  // ---------------------------------------------------------------------------
  // Wars for Land: chiefdoms declare formal wars over neighboring holdings
  // ---------------------------------------------------------------------------

  warKey(a, b) { return [a, b].sort().join('|'); }

  warActiveBetween(a, b) {
    if (!a || !b || a === b || !this.wars) return null;
    return this.wars.find(w => w.status === 'active' && ((w.attacker === a && w.defender === b) || (w.attacker === b && w.defender === a))) || null;
  }

  warMemoryFor(a, b) {
    const key = this.warKey(a, b);
    if (!this.warMemory[key]) {
      this.warMemory[key] = { houses: [a, b], wars: 0, grudges: 0, truceUntil: 0, lastOutcome: null, lastEnd: -999, remembered: false };
    }
    return this.warMemory[key];
  }

  warStrength(clanId) {
    const clan = this.clanMap[clanId];
    if (!clan || clan.pop <= 0) return 0;
    let fighters = 0;
    for (const a of this.agents) {
      if (a.dead || a.clan !== clanId || a.age < 16) continue;
      fighters += 1 + (a.weapon ? 0.45 : 0) + (a.armor ? 0.35 : 0) + (a.warbandId ? 0.5 : 0);
    }
    let land = 0;
    for (const h of this.holdings) {
      if (h.ownerClan !== clanId) continue;
      land += 2.2 + (h.garrison || 0) * 0.16 + (h.wealth || 0) * 0.016 + (h.charter ? 0.8 : 0);
    }
    return fighters + land + (clan.pop || 0) * 0.08;
  }

  warAmbition(clanId) {
    const clan = this.clanMap[clanId];
    if (!clan) return 0;
    const leader = clan.leaderId ? this.agent(clan.leaderId) : null;
    const g = leader && !leader.dead ? (leader.genome.dominance * 45 + leader.genome.greed * 45 + (leader.dominance || 0) * 0.1) : 28;
    let amb = 0, n = 0;
    for (const h of this.holdings) if (h.ownerClan === clanId) { amb += h.ambition || 0; n++; }
    return clamp(g * 0.55 + (n ? amb / n : 30) * 0.45, 0, 100);
  }

  warBorderInfo(attackerId, defenderId) {
    let best = Infinity, pairs = 0;
    for (const a of this.holdings) {
      if (a.ownerClan !== attackerId) continue;
      for (const d of this.holdings) {
        if (d.ownerClan !== defenderId) continue;
        const dist = Math.hypot(a.x - d.x, a.z - d.z);
        if (dist <= 58) pairs++;
        if (dist < best) best = dist;
      }
    }
    return { minDist: best, pairs, pressure: Number.isFinite(best) ? clamp01(1 - best / 60) + Math.min(0.35, pairs * 0.12) : 0 };
  }

  warNeighborTargets(attackerId, defenderId, maxTargets = 2) {
    const cand = [];
    for (const d of this.holdings) {
      if (d.ownerClan !== defenderId || d.contested) continue;
      let nearest = Infinity;
      for (const a of this.holdings) {
        if (a.ownerClan !== attackerId) continue;
        const dist = Math.hypot(a.x - d.x, a.z - d.z);
        if (dist < nearest) nearest = dist;
      }
      if (nearest <= 58) cand.push({ h: d, dist: nearest });
    }
    cand.sort((x, y) => x.dist - y.dist);
    return cand.slice(0, maxTargets).map(c => c.h.id);
  }

  canDeclareWar(attackerId, defenderId, opts = {}) {
    const A = this.clanMap[attackerId], D = this.clanMap[defenderId];
    if (!A || !D || A.id === 'outlaw' || D.id === 'outlaw' || A.hidden || D.hidden) return { ok: false, reason: 'invalid' };
    if (this.hasMarriageTie(attackerId, defenderId)) return { ok: false, reason: 'marriage' };
    if ((A.pop || 0) < 8 || (D.pop || 0) < 6) return { ok: false, reason: 'pop' };
    if (this.warActiveBetween(attackerId, defenderId)) return { ok: false, reason: 'already' };
    if (this.wars.some(w => w.status === 'active' && w.attacker === attackerId)) return { ok: false, reason: 'busy' };
    const mem = this.warMemoryFor(attackerId, defenderId);
    if (mem.truceUntil > this.time) return { ok: false, reason: 'truce' };
    if (!opts.ignoreEarly && this.time < 180) return { ok: false, reason: 'early' };
    const border = this.warBorderInfo(attackerId, defenderId);
    if (!Number.isFinite(border.minDist) || border.minDist > 58) return { ok: false, reason: 'border' };
    const targets = this.warNeighborTargets(attackerId, defenderId, 1);
    if (!targets.length) return { ok: false, reason: 'targets' };
    const ambition = this.warAmbition(attackerId);
    const grudge = mem.remembered ? Math.min(4, mem.grudges || 0) : 0;
    const needAmb = Math.max(26, 46 - grudge * 5 - (mem.lastOutcome === 'annexed' && mem.houses && mem.houses[0] === defenderId ? 4 : 0));
    if (ambition < needAmb) return { ok: false, reason: 'ambition' };
    const strA = this.warStrength(attackerId), strD = this.warStrength(defenderId);
    if (strA < strD * (opts.ignoreStrength ? 0.6 : 0.8)) return { ok: false, reason: 'strength' };
    return { ok: true, border, targets, ambition, strA, strD };
  }

  declareWar(attackerId, defenderId, info = null) {
    if (this.hasMarriageTie(attackerId, defenderId)) return null;
    const chk = info && info.ok ? info : this.canDeclareWar(attackerId, defenderId);
    if (!chk.ok) return null;
    const A = this.clanMap[attackerId], D = this.clanMap[defenderId];
    if (!A || !D) return null;
    const maxTargets = chk.strA > chk.strD * 1.35 ? 2 : 1;
    const targets = this.warNeighborTargets(attackerId, defenderId, maxTargets);
    if (!targets.length) return null;
    const war = {
      id: ++this.warSeq, attacker: attackerId, defender: defenderId,
      attackerName: A.name, defenderName: D.name,
      targets, progress: 18, status: 'active',
      startedAt: this.time, lastActionAt: this.time,
      captures: [], settleAt: 0, battles: 0,
      truceAtStart: this.isTruceOfYears(),
      initialAttackerHolds: this.holdings.filter(h => h.ownerClan === attackerId).length,
      initialDefenderHolds: this.holdings.filter(h => h.ownerClan === defenderId).length,
      stallT: 0, lullT: 0,
    };
    this.wars.push(war);
    for (const id of targets) {
      const h = this.holdingById(id);
      if (h) { h.warTarget = war.id; h.warAttacker = attackerId; }
    }
    this.setFeud(attackerId, defenderId, true, { quiet: true });
    const wb = this.launchWarWarband(war);
    // The defenders call their own host to meet the invaders in the field
    if (!this.warbands.some(w => w.clan === defenderId && w.state !== 'disbanded')) {
      const atkWb = wb || this.warbands.find(w => w.warId === war.id && w.clan === attackerId);
      const defWb = this.createWarband(defenderId, {
        targetAgentId: atkWb ? atkWb.leaderId : null, targetClan: attackerId,
        playerControlled: false, size: chk.strD > chk.strA ? 7 : 5, silentLog: true,
      });
      if (defWb) { defWb.warRole = 'defender'; defWb.interceptWarId = war.id; this.warbandCooldown[defenderId] = this.time + 70; }
    }
    war.warbandId = wb ? wb.id : null;
    const targetNames = targets.map(id => this.holdingById(id)?.name).filter(Boolean).join(' and ');
    this.log('War for Land Is Declared', `Ambition and border pressure boil over between the ${A.name} and the ${D.name}. ${chk.strA >= chk.strD ? 'Counting their warbands the stronger' : 'Trusting to boldness and a narrow frontier'}, the ${A.name} press a claim on ${targetNames}, and their war host marches under the clan’s war banner. The ${D.name} call their own banners to meet them.`, 'war', true);
    return war;
  }

  launchWarWarband(war) {
    if (!war || war.status !== 'active') return null;
    const holding = war.targets.map(id => this.holdingById(id)).find(h => h && h.ownerClan === war.defender && !h.contested);
    if (!holding) return null;
    if (this.warbands.some(w => w.clan === war.attacker && w.state !== 'disbanded' && w.playerControlled)) return null;
    let wb = this.warbands.find(w => w.clan === war.attacker && w.state !== 'disbanded' && w.state !== 'returning' && w.state !== 'retreating');
    if (!wb) wb = this.warbands.find(w => w.clan === war.attacker && w.state !== 'disbanded');
    if (wb) {
      wb.warId = war.id; wb.targetHoldingId = holding.id; wb.targetStructureId = null; wb.targetAgentId = null; wb.targetClan = war.defender;
      wb.steerX = null; wb.steerZ = null; wb.ram = null; wb.siegeCamp = null; wb.holdingSiege = null;
      wb.playerControlled = false; wb.defending = false; wb.warRole = 'attacker';
      if (wb.state === 'returning' || wb.state === 'retreating' || wb.state === 'holding' || wb.state === 'steered') wb.state = 'march';
    } else {
      wb = this.createWarband(war.attacker, { targetClan: war.defender, targetHoldingId: holding.id, warId: war.id, playerControlled: false, size: 6, silentLog: true });
      if (wb) wb.warRole = 'attacker';
    }
    if (wb) { wb.warId = war.id; wb.targetHoldingId = holding.id; war.warbandId = wb.id; }
    return wb;
  }

  warTakeHolding(war, h, wb, fromKeep = false) {
    if (!war || war.status !== 'active' || !h) return false;
    if (h.ownerClan !== war.defender) return false;
    const prevOwner = h.ownerClan;
    const A = this.clanMap[war.attacker];
    h.ownerClan = war.attacker;
    h.crownDomain = false; h.charter = false; h.fealty = 'sworn';
    h.contested = false; h.contestedBy = null; h.contestedFrom = null; h.contestedUntil = 0;
    h.taxArrears = 0; h.refuseSince = 0; h.rebelSince = 0; h.muster = 0; h.musterUntil = 0;
    h.lastRoyalAt = this.time; h.lordSince = this.time;
    delete h.warTarget; delete h.warAttacker;
    const newLord = A && A.leaderId ? this.agent(A.leaderId) : null;
    if (newLord && !newLord.dead && newLord.clan === war.attacker) {
      h.lordId = newLord.id;
      h.loyalty = this.initialHoldingLoyalty(newLord);
      h.ambition = this.initialHoldingAmbition(newLord);
    } else {
      const used = new Set(this.holdings.filter(x => x !== h && x.lordId).map(x => x.lordId));
      const lord = this.pickHoldingLord(war.attacker, null, used, false);
      if (lord) { h.lordId = lord.id; h.loyalty = this.initialHoldingLoyalty(lord); h.ambition = this.initialHoldingAmbition(lord); }
    }
    h.garrison = Math.max(1, Math.min(4, Math.floor((h.garrison || 2) * 0.5)));
    h.wealth = Math.max(0, (h.wealth || 0) * 0.7);
    war.captures.push({ holdingId: h.id, name: h.name, fromClan: prevOwner, toClan: war.attacker, at: this.time, fromKeep: !!fromKeep });
    war.progress = clamp(war.progress + (fromKeep ? 38 : 45), 0, 100);
    war.lastActionAt = this.time;
    const remaining = war.targets.map(id => this.holdingById(id)).filter(x => x && x.ownerClan === war.defender && !x.contested);
    if (war.progress >= 100 || !remaining.length) war.settleAt = this.time + 9;
    const defName = this.clanMap[prevOwner]?.name || 'the defenders';
    this.log('A Holding Is Taken', `${wb ? wb.name : 'The ' + (A ? A.name : 'invaders') + ' host'} breaks the defences of ${h.name}. The ${defName} banner is torn down and the ${A ? A.name : 'attacker'} war banner rises over the walls. Borders shift with the smoke, and the war for land presses on.`, 'war', true);
    this.refreshTitles();
    return true;
  }

  settleWar(war, outcomeOverride = null) {
    if (!war || war.status !== 'active') return null;
    war.status = 'ended'; war.endedAt = this.time;
    const captures = war.captures.slice();
    let outcome = outcomeOverride;
    if (!outcome) {
      if (!captures.length) outcome = 'white';
      else {
        const p = war.progress, roll = this.rand();
        if (p >= 88) outcome = 'annexed';
        else if (p >= 64) outcome = roll < 0.55 ? 'annexed' : roll < 0.86 ? 'contested' : 'returned';
        else if (p >= 44) outcome = roll < 0.32 ? 'annexed' : roll < 0.72 ? 'contested' : 'returned';
        else outcome = roll < 0.22 ? 'contested' : 'returned';
      }
    }
    war.outcome = outcome;
    const A = this.clanMap[war.attacker], D = this.clanMap[war.defender];
    const annexNames = [], returnedNames = [], contestedNames = [];
    for (const cap of captures) {
      const h = this.holdingById(cap.holdingId);
      if (!h) continue;
      if (outcome === 'annexed') {
        h.ownerClan = war.attacker; h.contested = false; h.contestedBy = null; h.contestedFrom = null; h.contestedUntil = 0; h.fealty = 'sworn';
        annexNames.push(h.name);
      } else if (outcome === 'returned') {
        const backClan = this.clanMap[cap.fromClan || war.defender];
        if (!backClan || backClan.id === 'outlaw' || (backClan.pop || 0) <= 0) {
          // The old house is gone — the land stays with its occupier
          h.ownerClan = war.attacker; h.contested = false; h.contestedBy = null; h.contestedFrom = null; h.contestedUntil = 0; h.fealty = 'sworn';
          annexNames.push(h.name);
          continue;
        }
        h.ownerClan = cap.fromClan || war.defender;
        h.contested = false; h.contestedBy = null; h.contestedFrom = null; h.contestedUntil = 0;
        h.crownDomain = false; h.charter = false; h.fealty = 'sworn';
        h.lordId = null; h.loyalty = 52; h.ambition = 25; h.lastRoyalAt = this.time; h.lordSince = this.time;
        h.wealth = Math.max(0, (h.wealth || 0) * 0.85);
        const holderClan = this.clanMap[h.ownerClan];
        const used = new Set(this.holdings.filter(x => x !== h && x.lordId).map(x => x.lordId));
        let lord = null;
        if (holderClan) {
          if (h.kind === 'seat' && holderClan.leaderId) {
            const ld = this.agent(holderClan.leaderId);
            if (ld && !ld.dead && ld.clan === h.ownerClan) lord = ld;
          }
          if (!lord) lord = this.pickHoldingLord(h.ownerClan, null, used, false);
        }
        if (lord) { h.lordId = lord.id; h.loyalty = this.initialHoldingLoyalty(lord); h.ambition = this.initialHoldingAmbition(lord); }
        returnedNames.push(h.name);
      } else if (outcome === 'contested') {
        h.ownerClan = war.attacker;
        h.contested = true; h.contestedBy = war.attacker; h.contestedFrom = war.defender;
        h.contestedSince = this.time; h.contestedUntil = this.time + 150;
        h.fealty = 'sworn'; h.loyalty = clamp((h.loyalty || 50) - 14, 10, 100);
        contestedNames.push(h.name);
      }
    }
    for (const h of this.holdings) {
      if (h.warTarget === war.id) { delete h.warTarget; delete h.warAttacker; }
    }
    const mem = this.warMemoryFor(war.attacker, war.defender);
    mem.wars++;
    mem.remembered = true;
    mem.lastEnd = this.time;
    mem.lastOutcome = outcome;
    const truceLen = outcome === 'annexed' ? 85 + this.rand() * 45 : outcome === 'contested' ? 70 + this.rand() * 35 : outcome === 'returned' ? 60 + this.rand() * 30 : 50 + this.rand() * 25;
    war.truceUntil = this.time + truceLen;
    mem.truceUntil = war.truceUntil;
    if (outcome === 'annexed') mem.grudges = Math.min(6, (mem.grudges || 0) + 2);
    else if (outcome === 'contested') mem.grudges = Math.min(6, (mem.grudges || 0) + 1);
    else if (outcome === 'returned') mem.grudges = Math.min(6, (mem.grudges || 0) + 0.5);
    this.setFeud(war.attacker, war.defender, false);
    for (const wb of [...this.warbands]) {
      if (wb.warId === war.id || wb.interceptWarId === war.id) {
        wb.warId = null; wb.interceptWarId = null; wb.targetHoldingId = null; wb.holdingSiege = null;
        wb.targetStructureId = null; wb.targetAgentId = null; wb.targetClan = null; wb.ram = null; wb.siegeCamp = null;
        if (!wb.playerControlled) wb.state = 'returning';
        else if (wb.state === 'siegeHold') wb.state = 'holding';
      }
    }
    const aName = A ? A.name : 'the attackers', dName = D ? D.name : 'the defenders';
    let title, text;
    if (outcome === 'annexed') {
      title = 'Peace Is Settled — The Land Is Annexed';
      text = `${annexNames.join(' and ')} now fly the banner of the ${aName} by the peace settlement. The ${dName} yield the conquered land, and a truce of ${Math.round(truceLen)}s is sworn. Both houses will remember this war.`;
    } else if (outcome === 'returned') {
      title = 'Peace Is Settled — The Land Is Returned';
      text = `${returnedNames.join(' and ')} are handed back to the ${dName}. The ${aName} withdraw their war host with little to show for the blood spilled. A truce is sworn, though the houses remember the quarrel.`;
    } else if (outcome === 'contested') {
      title = 'Peace Is Settled — The Land Is Contested';
      text = `${contestedNames.join(' and ')} remain in the grip of the ${aName}, but the ${dName} do not yield their claim. The holding is left contested and both houses vow to press it again. A truce is sworn and remembered.`;
    } else {
      title = 'Peace Is Settled — White Peace';
      text = `No holding changed hands. The ${aName} and the ${dName} swear a white peace after marching and watching one another across the border. Both houses remember the quarrel and the truce.`;
    }
    this.log(title, text, 'war', true);
    this.refreshTitles();
    war.progress = outcome === 'annexed' ? 100 : outcome === 'contested' ? 70 : outcome === 'returned' ? 35 : 12;
    return outcome;
  }

  updateWars(dt) {
    if (!this.wars) return;
    // Contested holdings cool off and settle quietly into their occupier's rule
    for (const h of this.holdings) {
      if (h.contested && h.contestedUntil && this.time >= h.contestedUntil) {
        const fromName = this.clanMap[h.contestedFrom]?.name || 'the old house';
        h.contested = false; h.contestedUntil = 0;
        this.log('A Contested Holding Settles', `${h.name} passes quietly into the hands of the ${this.clanMap[h.ownerClan]?.name || 'new lord'}; the bitter claim of the ${fromName} is laid aside for now.`, 'politics', false);
      }
    }
    for (const war of [...this.wars]) {
      if (war.status !== 'active') continue;
      if (war.settleAt && this.time >= war.settleAt) { this.settleWar(war); continue; }
      const remaining = war.targets.map(id => this.holdingById(id)).filter(h => h && h.ownerClan === war.defender && !h.contested);
      if (!remaining.length && war.captures.length && !war.settleAt) war.settleAt = this.time + 8;
      const activeAtk = this.warbands.some(w => w.clan === war.attacker && w.state !== 'disbanded' && w.state !== 'returning' && w.state !== 'retreating');
      if (!activeAtk) {
        const wb = this.launchWarWarband(war);
        if (!wb) {
          war.stallT = (war.stallT || 0) + dt;
          if (war.stallT > 14) { war.progress = clamp(war.progress - 10, 5, 100); this.settleWar(war, war.captures.length ? null : 'white'); continue; }
        } else { war.stallT = 0; }
      } else {
        war.stallT = 0;
        const atkWb = this.warbands.find(w => w.clan === war.attacker && w.state !== 'disbanded' && w.state !== 'returning' && w.state !== 'retreating');
        const defWb = this.warbands.find(w => w.clan === war.defender && w.interceptWarId === war.id && w.state !== 'disbanded');
        if (atkWb && defWb) {
          const ta = defWb.targetAgentId ? this.agent(defWb.targetAgentId) : null;
          if ((!ta || ta.dead) && atkWb.leaderId) {
            defWb.targetAgentId = atkWb.leaderId; defWb.targetClan = war.attacker;
            if (defWb.state === 'holding' || defWb.state === 'muster') defWb.state = 'march';
          }
        }
      }
      if (this.time - war.startedAt > 150) {
        war.progress = clamp(war.progress - dt * 1.2, 5, 100);
        if (this.time - war.startedAt > 185) { this.settleWar(war); continue; }
      }
      if (war.progress >= 100) { this.settleWar(war); continue; }
    }
    if (this.wars.some(w => w.status !== 'active' && this.time - (w.endedAt || 0) > 25)) {
      this.wars = this.wars.filter(w => w.status === 'active' || this.time - (w.endedAt || 0) <= 25);
    }
    this.warCheckT -= dt;
    if (this.warCheckT <= 0) { this.warCheckT = 4.5 + this.rand() * 2.5; this.autoDeclareWars(); }
  }

  autoDeclareWars() {
    if (!this.holdings || !this.holdings.length) return;
    if (this.time < 180) return;
    let active = this.wars.filter(w => w.status === 'active').length;
    if (active >= 2) return;
    const clans = this.clans.filter(c => c.id !== 'outlaw' && !c.hidden && (c.pop || 0) >= 8 && this.holdings.some(h => h.ownerClan === c.id));
    if (clans.length < 2) return;
    const pairs = [];
    for (const A of clans) {
      if (this.wars.some(w => w.status === 'active' && (w.attacker === A.id || w.defender === A.id))) continue;
      for (const D of clans) {
        if (D.id === A.id) continue;
        if (this.warActiveBetween(A.id, D.id)) continue;
        const chk = this.canDeclareWar(A.id, D.id);
        if (!chk.ok) continue;
        const mem = this.warMemoryFor(A.id, D.id);
        const score = chk.ambition * 0.5 + chk.border.pressure * 40 + Math.max(0, chk.strA - chk.strD) * 3 + (mem.grudges || 0) * 8 + this.rand() * 15;
        pairs.push({ A: A.id, D: D.id, score, chk });
      }
    }
    if (!pairs.length) return;
    pairs.sort((a, b) => b.score - a.score);
    const used = new Set();
    for (const p of pairs) {
      if (active >= 2) break;
      if (used.has(p.A) || used.has(p.D)) continue;
      const mem = this.warMemoryFor(p.A, p.D);
      const borderP = this.warBorderInfo(p.A, p.D);
      const chance = clamp(0.35 + p.chk.ambition / 220 + borderP.pressure * 0.35 + (mem.grudges || 0) * 0.08, 0.2, 0.9);
      if (this.rand() > chance) continue;
      const war = this.declareWar(p.A, p.D, p.chk);
      if (war) { active++; used.add(p.A); used.add(p.D); }
    }
  }

  warReport() {
    const wars = (this.wars || []).filter(w => w.status === 'active').map(w => {
      const remaining = w.targets.map(id => this.holdingById(id)).filter(h => h && h.ownerClan === w.defender && !h.contested);
      const captured = w.captures.map(c => ({ id: c.holdingId, name: c.name, at: c.at }));
      const wb = this.warbands.find(x => x.warId === w.id && x.clan === w.attacker && x.state !== 'disbanded');
      const focusHold = remaining[0] || (captured.length ? this.holdingById(captured[captured.length - 1].id) : null);
      let statusText;
      if (wb && wb.state === 'siegeHold') statusText = `Besieging ${this.holdingById(wb.targetHoldingId)?.name || 'the walls'}`;
      else if (wb && wb.state === 'march') statusText = `War host marching on ${this.holdingById(wb.targetHoldingId)?.name || remaining[0]?.name || 'the border'}`;
      else if (wb && wb.state === 'battle') statusText = 'Battle in the field';
      else if (wb && wb.state === 'muster') statusText = 'War host gathering';
      else if (captured.length) statusText = 'Holding taken — terms being weighed';
      else statusText = wb ? this.warbandStateLabel(wb, null) : 'War host mustering';
      return {
        id: w.id, status: 'active', attacker: w.attacker, defender: w.defender,
        attackerName: w.attackerName, defenderName: w.defenderName,
        attackerTint: this.clanMap[w.attacker]?.tint || '#a84338',
        defenderTint: this.clanMap[w.defender]?.tint || '#5f7287',
        progress: Math.round(clamp(w.progress, 0, 100)),
        targets: w.targets.map(id => this.holdingById(id)).filter(Boolean).map(h => ({ id: h.id, name: h.name, x: h.x, z: h.z, owner: h.ownerClan || null })),
        captured, statusText,
        focus: focusHold ? { id: focusHold.id, name: focusHold.name, x: focusHold.x, z: focusHold.z } : null,
        remaining: remaining.map(h => h.name),
        startedAt: w.startedAt, warbandId: wb ? wb.id : null,
      };
    });
    const memories = Object.entries(this.warMemory || {})
      .filter(([, m]) => m && (m.wars > 0 || m.truceUntil > this.time))
      .map(([key, m]) => {
        const [a, b] = key.split('|');
        return {
          key, a: this.clanMap[a]?.name || a, b: this.clanMap[b]?.name || b,
          truceLeft: Math.max(0, Math.ceil((m.truceUntil || 0) - this.time)),
          wars: m.wars || 0, grudges: Math.round((m.grudges || 0) * 10) / 10,
          lastOutcome: m.lastOutcome || null, inTruce: (m.truceUntil || 0) > this.time,
        };
      })
      .sort((x, y) => y.truceLeft - x.truceLeft);
    return { wars, memories };
  }

  warbandCombatScore(a) {
    return (a.weapon ? WEAPONS[a.weapon].bonus * 10 : 2) + (a.armor || 0) * 8 + a.genome.muscle * 10 + (a.dominance || 0) * 0.12 + (a.age >= 16 && a.age <= 42 ? 4 : 0);
  }

  warbandTargets(clanId) {
    const clan = this.clanMap[clanId];
    if (!clan) return [];
    const out = [];
    for (const st of this.structures) {
      if (!st.built || st.royal || st.clan === clanId || st.clan === 'crown') continue;
      const cl = this.clanMap[st.clan];
      if (!cl || cl.id === 'outlaw' || cl.hidden || cl.pop <= 0) continue;
      const meta = STRUCTURES[st.type];
      if (!meta) continue;
      const priority = st.type === 'keep' ? 0 : st.type === 'wall' ? 1 : st.type === 'campfire' ? 2 : st.type === 'market' ? 3 : 4;
      out.push({
        id: st.id, clan: st.clan, clanName: cl.name, type: st.type, name: meta.name,
        label: `${cl.name} — ${meta.name}`, priority,
        dist: Math.hypot(st.x - clan.center[0], st.z - clan.center[1]),
      });
    }
    out.sort((a, b) => a.priority - b.priority || a.dist - b.dist);
    return out;
  }

  pickAutoTarget(clanId, preferClanId = null) {
    const targets = this.warbandTargets(clanId);
    if (!targets.length) return null;
    let pool = preferClanId ? targets.filter(t => t.clan === preferClanId) : [];
    if (!pool.length) pool = targets;
    pool.sort((a, b) => a.priority - b.priority || a.dist - b.dist);
    return pool[0].id;
  }

  createWarband(clanId, opts = {}) {
    const clan = this.clanMap[clanId];
    if (!clan || clan.id === 'outlaw' || clan.hidden) return null;
    if (this.warbands.some(w => w.clan === clanId && w.state !== 'disbanded')) return null;
    const pool = this.agents.filter(a => !a.dead && a.clan === clanId && a.age >= 16 && !a.warbandId && !a.mootId && !a.festivalId && !a.missionary);
    if (pool.length < 3) return null;
    let leader = opts.leaderId ? this.agent(opts.leaderId) : null;
    if (!leader || leader.dead || leader.clan !== clanId || leader.warbandId) {
      const lc = clan.leaderId ? this.agent(clan.leaderId) : null;
      leader = lc && !lc.dead && lc.clan === clanId && !lc.warbandId ? lc : null;
    }
    if (!leader) leader = pool.slice().sort((a, b) => this.warbandCombatScore(b) - this.warbandCombatScore(a))[0];
    const maxSize = opts.size || Math.min(8, Math.max(4, Math.floor((clan.pop || pool.length) * 0.32)));
    const chosen = [leader];
    const rest = pool.filter(a => a !== leader).sort((a, b) => this.warbandCombatScore(b) - this.warbandCombatScore(a));
    for (const a of rest) { if (chosen.length >= maxSize) break; chosen.push(a); }
    if (chosen.length < 3) return null;
    const archerCount = Math.max(1, Math.min(2, Math.floor(chosen.length * 0.28)));
    const nonLeaders = chosen.filter(a => a !== leader).sort((a, b) => this.warbandCombatScore(a) - this.warbandCombatScore(b));
    const archers = new Set(nonLeaders.slice(0, archerCount));
    for (const a of chosen) {
      if (archers.has(a)) {
        a.warbandRole = 'archer';
        a.weapon = 'bow';
        a.shield = false;
      } else {
        a.warbandRole = a === leader ? 'leader' : 'shield';
        a.shield = true;
        if (!a.weapon || a.weapon === 'bow') a.weapon = 'spear';
      }
      a.warbandId = 0;
      a.order = null; a.target = null; a.targetPoint = null; a.targetKey = null;
      a.action = 'idle'; a.thinkTimer = 5; a.moving = false;
    }
    const target = opts.targetStructureId ? this.structures.find(s => s.id === opts.targetStructureId && s.built) : null;
    const holdTarget = opts.targetHoldingId ? this.holdingById(opts.targetHoldingId) : null;
    const targetClan = target ? target.clan : (holdTarget && holdTarget.ownerClan ? holdTarget.ownerClan : (opts.targetClan || null));
    let startX, startZ;
    if (typeof opts.startX === 'number' && typeof opts.startZ === 'number') {
      const sp = this.clampWorld(opts.startX, opts.startZ);
      startX = sp.x; startZ = sp.z;
    } else {
      const c = clan.center; const a = this.rand() * Math.PI * 2; const rad = 1.4 + this.rand() * 1.8;
      const sp = this.clampWorld(c[0] + Math.cos(a) * rad, c[1] + Math.sin(a) * rad);
      startX = sp.x; startZ = sp.z;
    }
    const lookX = target ? target.x : holdTarget ? holdTarget.x : (opts.steerX != null ? opts.steerX : startX + 1);
    const lookZ = target ? target.z : holdTarget ? holdTarget.z : (opts.steerZ != null ? opts.steerZ : startZ + 1);
    let facing = Math.atan2(lookX - startX, lookZ - startZ);
    if (!Number.isFinite(facing)) facing = 0;
    const wb = {
      id: ++this.warbandSeq, clan: clanId, name: `${clan.name} Warband`, leaderId: leader.id,
      members: chosen.map(a => a.id), x: startX, z: startZ, y: groundHeight(startX, startZ), facing,
      homeX: opts.homeX != null ? opts.homeX : clan.center[0], homeZ: opts.homeZ != null ? opts.homeZ : clan.center[1],
      musterX: startX, musterZ: startZ, musterUntil: this.time + (opts.quick ? 1.6 : 4.2),
      state: opts.defending ? 'holding' : (opts.state || 'muster'),
      targetStructureId: target ? target.id : null, targetClan: targetClan || null,
      targetAgentId: opts.targetAgentId || null,
      steerX: opts.steerX != null ? opts.steerX : null, steerZ: opts.steerZ != null ? opts.steerZ : null,
      playerControlled: !!opts.playerControlled, defending: !!opts.defending,
      protectStructureId: opts.protectStructureId || null, defendPostX: startX, defendPostZ: startZ,
      ram: null, siegeCamp: null, casualties: 0, created: this.time, quietT: 0,
      started: chosen.length, sacks: 0,
      warId: opts.warId || null, targetHoldingId: holdTarget ? holdTarget.id : null, holdingSiege: null,
      warRole: opts.warRole || null, interceptWarId: null,
    };
    for (const a of chosen) a.warbandId = wb.id;
    this.warbands.push(wb);
    if (targetClan && targetClan !== clanId && this.clanMap[targetClan] && targetClan !== 'outlaw') this.setFeud(clanId, targetClan, true, { quiet: !!opts.warId });
    if (opts.defending) {
      if (!opts.silentLog) this.log('The Defenders Muster', `${leader.name} of the ${clan.name} calls the able-bodied to the walls. ${chosen.length} warriors form up in shield-line and bow against the approaching host.`, 'war', true);
    } else if (!opts.silentLog) {
      const enemyName = targetClan && this.clanMap[targetClan] ? this.clanMap[targetClan].name : '';
      const targetDesc = target ? `the ${enemyName} ${STRUCTURES[target.type]?.name || 'camp'}` : holdTarget ? `the ${enemyName} holding of ${holdTarget.name}` : (opts.targetAgentId ? 'a rival host' : 'the open valley');
      this.log('A Warband Musters', `${leader.name} of the ${clan.name} raises the clan banner. ${chosen.length} armed followers gather in shield-line and bow, bound for ${targetDesc}.`, 'war', true);
    }
    this.warbandCooldown[clanId] = this.time + (opts.defending ? 35 + this.rand() * 15 : 85 + this.rand() * 25);
    return wb;
  }

  musterWarband(clanId, targetStructureId = null) {
    const clan = this.clanMap[clanId];
    if (!clan || clan.id === 'outlaw' || clan.hidden) return { ok: false, msg: 'No clan can raise that warband' };
    if (this.warbands.some(w => w.clan === clanId && w.state !== 'disbanded')) return { ok: false, msg: 'That clan already has a warband in the field' };
    if ((clan.pop || 0) < 5) return { ok: false, msg: 'Too few folk to muster a warband' };
    let tid = Number(targetStructureId) || this.pickAutoTarget(clanId);
    const target = tid ? this.structures.find(s => s.id === tid && s.built && !s.royal && s.clan !== clanId && s.clan !== 'crown' && s.clan !== 'neutral') : null;
    if (targetStructureId && !target) return { ok: false, msg: 'Choose a rival keep, palisade or camp' };
    const wb = this.createWarband(clanId, {
      targetStructureId: target ? target.id : null, targetClan: target ? target.clan : null, playerControlled: true,
    });
    if (!wb) return { ok: false, msg: 'The clan cannot raise a warband now' };
    return { ok: true, msg: `${wb.name} musters under its clan banner`, warbandId: wb.id };
  }

  commandWarbandSiege(warbandId, structureId) {
    const wb = this.getWarband(Number(warbandId));
    if (!wb) return { ok: false, msg: 'Warband not found' };
    const st = this.structures.find(s => s.id === Number(structureId) && s.built);
    if (!st) return { ok: false, msg: 'Target structure not found' };
    if (st.clan === wb.clan) return { ok: false, msg: 'That is your own holding' };
    if (st.royal || st.clan === 'crown' || !this.clanMap[st.clan]) return { ok: false, msg: 'That ground belongs to no rival clan' };
    wb.playerControlled = true;
    wb.targetStructureId = st.id; wb.targetClan = st.clan; wb.targetAgentId = null;
    wb.steerX = null; wb.steerZ = null; wb.ram = null; wb.siegeCamp = null;
    if (wb.state !== 'muster') wb.state = 'march';
    this.setFeud(wb.clan, st.clan, true);
    return { ok: true, msg: `Warband marches on the ${this.clanMap[st.clan]?.name || ''} ${STRUCTURES[st.type]?.name || 'camp'}` };
  }

  setWarbandControl(warbandId, on) {
    const wb = this.getWarband(Number(warbandId));
    if (!wb) return { ok: false, msg: 'Warband not found' };
    wb.playerControlled = !!on;
    if (!wb.playerControlled) {
      if (wb.state === 'steered' || wb.state === 'holding') {
        const tid = this.pickAutoTarget(wb.clan);
        if (tid) {
          const st = this.structures.find(s => s.id === tid);
          wb.targetStructureId = tid; wb.targetClan = st ? st.clan : null;
          wb.steerX = null; wb.steerZ = null; wb.state = 'march';
        } else wb.state = 'returning';
      }
    }
    return { ok: true, msg: wb.playerControlled ? 'You take command of the warband' : 'The warband returns to its own counsel' };
  }

  disbandWarband(warbandId) {
    const wb = this.getWarband(Number(warbandId));
    if (!wb) return { ok: false, msg: 'Warband not found' };
    if (wb.state === 'returning' || wb.state === 'retreating') return { ok: true, msg: 'The warband is already returning home' };
    wb.playerControlled = true;
    wb.state = 'returning';
    wb.targetStructureId = null; wb.targetAgentId = null; wb.steerX = null; wb.steerZ = null;
    wb.ram = null; wb.siegeCamp = null;
    return { ok: true, msg: 'The warband is ordered home' };
  }

  onWarbandMemberDeath(a) {
    const wb = this.getWarband(a.warbandId);
    if (!wb) { a.warbandId = null; return; }
    wb.casualties = (wb.casualties || 0) + 1;
    wb.members = wb.members.filter(id => id !== a.id);
    a.warbandId = null;
    if (wb.leaderId === a.id) {
      const next = wb.members.map(id => this.agent(id)).find(x => x && !x.dead);
      wb.leaderId = next ? next.id : null;
      if (next) { next.warbandRole = 'leader'; next.shield = true; }
    }
    if (wb.members.length <= Math.max(2, Math.ceil((wb.started || wb.members.length + 1) * 0.5)) && wb.state !== 'returning' && wb.state !== 'retreating' && wb.state !== 'muster') {
      wb.state = 'retreating';
      wb.targetStructureId = null; wb.targetAgentId = null; wb.ram = null; wb.siegeCamp = null;
      const clan = this.clanMap[wb.clan];
      this.log('A Warband Breaks', `${wb.name} is cut down to a handful — ${wb.casualties || 0} of its number have fallen. The survivors break off and fall back toward the ${clan ? clan.name : ''} camp.`, 'war', true);
    }
  }

  removeWarband(wb, reason = 'returned') {
    if (!wb || wb.state === 'disbanded') return;
    wb.state = 'disbanded';
    for (const id of wb.members) {
      const a = this.agent(id);
      if (a && !a.dead) {
        a.warbandId = null; a.warbandRole = null; a.order = null; a.target = null; a.targetPoint = null; a.targetKey = null;
        a.action = 'idle'; a.moving = false; a.thinkTimer = 0.05 + this.rand() * 0.15;
      }
    }
    this.warbands = this.warbands.filter(w => w !== wb);
    this.warbandCooldown[wb.clan] = Math.max(this.warbandCooldown[wb.clan] || 0, this.time + (reason === 'returned' ? 95 + this.rand() * 45 : reason === 'retreated' ? 75 + this.rand() * 30 : 95 + this.rand() * 45));
    if (reason === 'returned') this.log('The Warband Returns', `${wb.name} comes home from the wars. ${wb.casualties || 0} of its number did not return; the rest lay down shield and bow.`, 'war', false);
    else if (reason === 'retreated') this.log('The Survivors Come Home', `The broken remnants of the ${wb.name} straggle back to camp. ${wb.casualties || 0} fell, and the living will remember.`, 'war', false);
    else if (reason === 'wiped') this.log('A Warband Is Destroyed', `The ${wb.name} is destroyed to the last warrior. Its banner is trampled in the mud.`, 'war', true);
  }

  warbandSlots(wb) {
    const shield = [], archers = [];
    for (const id of wb.members) {
      const a = this.agent(id);
      if (!a || a.dead) continue;
      if (a.warbandRole === 'archer') archers.push(a); else shield.push(a);
    }
    const leader = wb.leaderId ? this.agent(wb.leaderId) : null;
    if (leader && !leader.dead) {
      const i = shield.indexOf(leader);
      if (i >= 0) shield.splice(i, 1);
      shield.splice(Math.floor(shield.length / 2), 0, leader);
    }
    const facing = wb.facing;
    const fx = Math.sin(facing), fz = Math.cos(facing);
    const rx = Math.cos(facing), rz = -Math.sin(facing);
    const out = new Map();
    const scols = shield.length <= 3 ? Math.max(1, shield.length) : Math.min(4, Math.ceil(shield.length / 2));
    shield.forEach((a, i) => {
      const row = Math.floor(i / scols), col = i % scols;
      const colsInRow = Math.min(scols, shield.length - row * scols);
      const lateral = (col - (colsInRow - 1) / 2) * 0.98;
      const forward = 1.05 - row * 0.95;
      const p = this.clampWorld(wb.x + rx * lateral + fx * forward, wb.z + rz * lateral + fz * forward);
      out.set(a.id, { x: p.x, z: p.z });
    });
    const acols = Math.min(3, Math.max(1, Math.ceil(archers.length / 2)));
    archers.forEach((a, i) => {
      const row = Math.floor(i / acols), col = i % acols;
      const colsInRow = Math.min(acols, archers.length - row * acols);
      const lateral = (col - (colsInRow - 1) / 2) * 0.95;
      const forward = -1.8 - row * 0.85;
      const p = this.clampWorld(wb.x + rx * lateral + fx * forward, wb.z + rz * lateral + fz * forward);
      out.set(a.id, { x: p.x, z: p.z });
    });
    return out;
  }

  updateWarbandFormation(wb, dt) {
    const slots = this.warbandSlots(wb);
    for (const id of wb.members) {
      const a = this.agent(id);
      if (!a || a.dead) continue;
      const slot = slots.get(id);
      if (!slot) continue;
      const dx = slot.x - a.x, dz = slot.z - a.z, dist = Math.hypot(dx, dz);
      if (dist > 0.22) {
        this.moveToward(a, slot.x, slot.z, dist > 2.5 ? 1.75 : 1.25, dt);
        a.action = 'move';
      } else {
        a.moving = false; a.walkSpeed = 0; a.facing = wb.facing; a.action = 'idle';
      }
    }
  }

  nearestWarbandFoe(a, maxDist) {
    const sanctuaryLaw = this.hasLaw('shrine_sanctuary');
    if (sanctuaryLaw && this.inSanctuary(a)) return null;
    let best = null, bestD = maxDist * maxDist;
    let bestSoldier = null, bestSD = maxDist * maxDist;
    for (const o of this.agents) {
      if (o.dead || o === a || o.age < 14 || o.clan === a.clan) continue;
      if (sanctuaryLaw && this.inSanctuary(o)) continue;
      if (!this.isHostile(a, o)) continue;
      if (o.warbandId) {
        const owb = this.getWarband(o.warbandId);
        if (owb && (owb.state === 'retreating' || owb.state === 'returning')) continue;
      }
      const d = (o.x - a.x) ** 2 + (o.z - a.z) ** 2;
      if (d < bestD) { bestD = d; best = o; }
      if (o.warbandRole !== 'leader' && d < bestSD) { bestSD = d; bestSoldier = o; }
    }
    return bestSoldier || best;
  }

  fireWarbandArrow(a, target) {
    if (this.hasLaw('shrine_sanctuary') && (this.inSanctuary(a) || this.inSanctuary(target))) return;
    const dmg = (2.6 + a.genome.muscle * 1.2) * (target.armor > 0 ? 0.72 : 1) * (target.warbandRole === 'leader' ? 0.6 : 1);
    target.health -= dmg;
    if (target.health > 0) this.onCombatSurvival(target, a);
    if (a.clan !== target.clan && a.clan !== 'outlaw' && target.clan !== 'outlaw') this.noteBorderIncident(a.clan, target.clan, 0.1);
    target.fear = Math.min(100, target.fear + 12);
    target.scars += 1;
    a.dominance = Math.min(100, a.dominance + 0.2);
    this.arrows.push({
      x0: a.x, y0: a.y + 1.45, z0: a.z, x1: target.x, y1: target.y + 1.15, z1: target.z,
      t: 0, ttl: 0.32, clan: a.clan,
    });
    if (this.arrows.length > 48) this.arrows.shift();
    if (target.health <= 0 && !target.dead) this.killAgent(target, 'slain', a);
  }

  updateWarbandCombat(wb, dt) {
    for (const id of wb.members) {
      const a = this.agent(id);
      if (!a || a.dead) continue;
      if (a.warbandRole === 'archer') {
        if (a.attackCd <= 0) {
          const enemy = this.nearestWarbandFoe(a, 11.5);
          if (enemy) {
            a.facing = Math.atan2(enemy.x - a.x, enemy.z - a.z);
            a.action = 'attack'; a.working = 0.4;
            a.attackCd = 1.4 + this.rand() * 0.5;
            this.fireWarbandArrow(a, enemy);
          }
        }
      } else {
        const enemy = this.nearestWarbandFoe(a, 2.35);
        if (enemy) {
          a.facing = Math.atan2(enemy.x - a.x, enemy.z - a.z);
          a.action = 'attack';
          if (a.attackCd <= 0) {
            a.attackCd = 1.3 + this.rand() * 0.45;
            this.attackAgent(a, enemy, enemy.warbandRole === 'leader' ? 0.25 : 0.35);
          }
        }
      }
    }
  }

  updateArrows(dt) {
    if (!this.arrows.length) return;
    for (const ar of this.arrows) ar.t += dt;
    this.arrows = this.arrows.filter(ar => ar.t < ar.ttl);
  }

  updateWarbandAnchor(wb, gx, gz, speed, dt) {
    const dx = gx - wb.x, dz = gz - wb.z, d = Math.hypot(dx, dz);
    if (d < 0.001) return 0;
    const step = Math.min(d, speed * dt);
    const wp = this.clampWorld(wb.x + (dx / d) * step, wb.z + (dz / d) * step);
    wb.x = wp.x; wb.z = wp.z;
    wb.y = groundHeight(wb.x, wb.z);
    if (d > 0.3) wb.facing = Math.atan2(dx, dz);
    return Math.max(0, d - step);
  }

  createDefenderWarband(defClanId, target, attackerWb) {
    const defClan = this.clanMap[defClanId];
    if (!defClan || defClan.id === 'outlaw' || defClan.hidden || defClan.pop < 4) return null;
    if (this.warbands.some(w => w.clan === defClanId && w.state !== 'disbanded')) return null;
    const sr = STRUCTURES[target.type]?.radius || 2.5;
    let dx = attackerWb.x - target.x, dz = attackerWb.z - target.z;
    const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
    const sp = this.clampWorld(target.x + dx * (sr + 3.0), target.z + dz * (sr + 3.0));
    const sx = sp.x, sz = sp.z;
    const wb = this.createWarband(defClanId, {
      defending: true, protectStructureId: target.id, startX: sx, startZ: sz,
      targetClan: attackerWb.clan, quick: true,
    });
    if (wb) wb.facing = Math.atan2(attackerWb.x - sx, attackerWb.z - sz);
    return wb;
  }

  beginSiege(wb, target) {
    wb.state = 'siege';
    wb.siegeX = wb.x; wb.siegeZ = wb.z;
    wb.siegeCamp = { x: wb.x, z: wb.z };
    wb.quietT = 0;
    if (!wb.ram) {
      wb.ram = (target.type === 'keep' || target.type === 'wall')
        ? { x: wb.x, z: wb.z, progress: 0, built: false, attacking: false, targetId: target.id, facing: wb.facing, swing: 0 }
        : null;
    }
    const defClanName = this.clanMap[target.clan]?.name || 'defenders';
    const targetName = STRUCTURES[target.type]?.name || 'camp';
    const leader = wb.leaderId ? this.agent(wb.leaderId) : null;
    this.log('A Siege Is Laid', `${leader && !leader.dead ? leader.name : 'The host'} of the ${this.clanMap[wb.clan]?.name || ''} closes around the ${defClanName} ${targetName}. ${wb.ram ? 'A battering ram is readied beneath wet hides and shields.' : 'Torches are readied to put the camp to the sword.'}`, 'war', true);
    if (target.type === 'keep' || target.type === 'wall') this.createDefenderWarband(target.clan, target, wb);
  }

  structureMaxHp(st) {
    const base = { campfire: 90, market: 150, workshop: 160, farm: 120, kiln: 140, forge: 170, wall: 220, shrine: 140, keep: 460 }[st.type] || 140;
    if (st.royal) return Math.round(base * (1 + 0.35 * ((st.level || 1) - 1)));
    return base;
  }

  damageStructure(st, amount, wb) {
    if (!st || st.destroyed || !wb) return;
    if (st.maxHp == null) { st.maxHp = this.structureMaxHp(st); st.hp = st.maxHp; }
    st.hp = Math.max(0, st.hp - Math.max(0, amount));
    if (st.hp <= 0) this.resolveStructureFall(st, wb);
  }

  resolveStructureFall(st, wb) {
    if (!st || st.destroyed) return;
    st.destroyed = true;
    const oldClanId = st.clan;
    const oldClan = this.clanMap[oldClanId] || null;
    const attackerId = wb.clan;
    const attackerClan = this.clanMap[attackerId] || null;
    const oldClanName = oldClan ? oldClan.name : 'the defenders';
    const attackerName = attackerClan ? attackerClan.name : 'the attackers';
    const stName = STRUCTURES[st.type]?.name || st.type;
    const idx = this.structures.indexOf(st);
    if (idx >= 0) this.structures.splice(idx, 1);
    if (st.type === 'wall') {
      this.log('A Palisade Is Broken', `${wb.name} beats down the ${oldClanName} palisade. The stakes splinter and the way to the camp lies open.`, 'war', true);
      if (!wb.defending) {
        const nextId = this.pickAutoTarget(wb.clan, oldClanId) || this.pickAutoTarget(wb.clan);
        if (nextId) {
          const next = this.structures.find(s => s.id === nextId);
          wb.targetStructureId = nextId; wb.targetClan = next ? next.clan : wb.targetClan;
          wb.state = 'march'; wb.ram = null; wb.siegeCamp = null;
        } else {
          wb.targetStructureId = null; wb.state = 'returning'; wb.ram = null; wb.siegeCamp = null;
        }
      } else { wb.state = 'holding'; wb.quietT = 0; }
      return;
    }
    if (st.type === 'keep') {
      st.destroyed = false;
      this.structures.push(st);
      st.clan = attackerId; st.owner = attackerId;
      st.maxHp = st.maxHp || this.structureMaxHp(st); st.hp = st.maxHp;
      st.version = (st.version || 1) + 1; st.capturedFrom = oldClanId;
      let transferred = null;
      if (oldClanId && attackerClan) {
        const hold = this.nearestHoldingTo(st.x, st.z);
        if (hold && hold.ownerClan === oldClanId) {
          const activeWar = this.warActiveBetween(attackerId, oldClanId);
          if (activeWar) {
            this.warTakeHolding(activeWar, hold, wb, true);
            transferred = hold;
          } else {
            hold.ownerClan = attackerId;
            const newLord = attackerClan.leaderId ? this.agent(attackerClan.leaderId) : null;
            if (newLord && newLord.clan === attackerId) {
              hold.lordId = newLord.id;
              hold.loyalty = this.initialHoldingLoyalty(newLord);
              hold.ambition = this.initialHoldingAmbition(newLord);
            }
            hold.charter = false; hold.fealty = 'sworn'; hold.crownDomain = false;
            hold.lastRoyalAt = this.time; hold.refuseSince = 0; hold.rebelSince = 0;
            transferred = hold;
          }
        }
      }
      const king = this.kingId ? this.agent(this.kingId) : null;
      const attackerIsKing = !!(king && !king.dead && king.clan === attackerId);
      let outcome = 'plunder', lootCoin = 0;
      if (attackerIsKing && oldClan && oldClan.id !== attackerId && oldClan.pop > 0) {
        oldClan.vassalOf = attackerId; oldClan.overlordId = attackerId;
        outcome = 'vassal';
      } else {
        lootCoin = Math.round(18 + (oldClan ? oldClan.pop * 1.4 : 8) + this.rand() * 10);
        this.addTreasury(lootCoin, 'toll');
        this.addRoyalStock('grain', Math.min(6, 3 + this.rand() * 3));
        this.addRoyalStock('iron', Math.min(3, 1 + this.rand() * 1.5));
        for (const h of this.holdings) if (h.ownerClan === oldClanId) { h.wealth = Math.max(0, h.wealth * 0.65); h.loyalty = clamp((h.loyalty || 0) - 12, 0, 100); }
      }
      this.setFeud(attackerId, oldClanId, false);
      if (oldClanId) {
        const defWb = this.warbands.find(w => w.clan === oldClanId && w !== wb && w.state !== 'disbanded' && (w.defending || w.state === 'siege' || w.state === 'battle' || w.state === 'holding'));
        if (defWb) { defWb.state = 'retreating'; defWb.targetStructureId = null; defWb.targetAgentId = null; defWb.ram = null; defWb.siegeCamp = null; }
        if (oldClan) {
          const home = oldClan.center;
          const retreatIds = this.agents.filter(a => !a.dead && a.clan === oldClanId && !a.warbandId && Math.hypot(a.x - st.x, a.z - st.z) < 11).slice(0, 8).map(a => a.id);
          if (retreatIds.length) this.commandUnits(retreatIds, 'move', { x: home[0], z: home[1] });
        }
      }
      wb.state = 'returning'; wb.targetStructureId = null; wb.targetAgentId = null;
      wb.steerX = null; wb.steerZ = null; wb.ram = null; wb.siegeCamp = null;
      const title = outcome === 'vassal' ? 'The Keep Falls — A Vassal Swears' : 'The Keep Falls — Plundered';
      const text = `${wb.name} storms the ${oldClanName} keep at ${transferred ? transferred.name : 'the seat'}. The defenders’ banner is torn down and raised again in the colours of the ${attackerName}. ${outcome === 'vassal' ? `The ${oldClanName} bend the knee as vassals of the ${attackerName}; their chief swears service and tribute.` : `The keep is given over to plunder: ${lootCoin} coin and stores are carried off, and the ${oldClanName} are left to bury their dead.`} ${wb.casualties || 0} of the attackers fell; the survivors retreat with the banner, and the broken defenders fall back toward their camp.`;
      this.log(title, text, 'war', true);
      this.refreshTitles();
      return;
    }
    const lootCoin = Math.round(10 + this.rand() * 8);
    this.addTreasury(lootCoin, 'toll');
    this.addRoyalStock('grain', 2 + this.rand() * 2);
    if (oldClanId) for (const h of this.holdings) if (h.ownerClan === oldClanId) { h.wealth = Math.max(0, h.wealth * 0.8); h.loyalty = clamp((h.loyalty || 0) - 6, 0, 100); }
    this.log('A Camp Is Plundered', `${wb.name} breaks the ${oldClanName} ${stName} and carries off ${lootCoin} coin and stores. Smoke rises from the ruin.`, 'war', true);
    if (!wb.defending) {
      wb.sacks = (wb.sacks || 0) + 1;
      const nextId = oldClanId && wb.sacks < 2 ? this.pickAutoTarget(wb.clan, oldClanId) : null;
      if (nextId && nextId !== st.id) {
        const next = this.structures.find(s => s.id === nextId);
        wb.targetStructureId = nextId; wb.targetClan = next ? next.clan : wb.targetClan;
        wb.state = 'march'; wb.ram = null; wb.siegeCamp = null;
      } else {
        wb.targetStructureId = null; wb.state = 'returning'; wb.ram = null; wb.siegeCamp = null;
      }
    } else { wb.state = 'holding'; wb.quietT = 0; }
  }

  autoMusterCheck() {
    for (const clan of this.clans) {
      if (clan.id === 'outlaw' || clan.hidden || clan.pop < 9) continue;
      if (this.warbands.some(w => w.clan === clan.id && w.state !== 'disbanded')) continue;
      if (this.wars.some(w => w.status === 'active' && (w.attacker === clan.id || w.defender === clan.id))) continue;
      if (this.time < (this.warbandCooldown[clan.id] || 0)) continue;
      const leader = clan.leaderId ? this.agent(clan.leaderId) : null;
      if (!leader || leader.dead) continue;
      let rivalId = null;
      for (const key of this.feuds) {
        const [a, b] = key.split('|');
        if (a === clan.id) { rivalId = b; break; }
        if (b === clan.id) { rivalId = a; break; }
      }
      const rc = rivalId ? this.clanMap[rivalId] : null;
      if (!rc || rc.id === 'outlaw' || rc.hidden || rc.pop <= 0) rivalId = null;
      const isKingClan = !!(this.kingId && this.agent(this.kingId) && this.agent(this.kingId).clan === clan.id);
      if (!rivalId && isKingClan) {
        const def = this.holdings.find(h => h.ownerClan && h.ownerClan !== clan.id && (h.fealty === 'rebellious' || h.fealty === 'refusing') && this.clanMap[h.ownerClan] && this.clanMap[h.ownerClan].pop >= 4);
        if (def) rivalId = def.ownerClan;
      }
      if (!rivalId) continue;
      if (this.rand() > 0.12) continue;
      const targetId = this.pickAutoTarget(clan.id, rivalId);
      if (!targetId) continue;
      const wb = this.createWarband(clan.id, { targetStructureId: targetId, targetClan: rivalId, playerControlled: false });
      if (wb) this.warbandCooldown[clan.id] = this.time + 110 + this.rand() * 60;
    }
  }

  updateWarbands(dt) {
    if (!this.warbands) return;
    this.warbandCheckT -= dt;
    if (this.warbandCheckT <= 0) {
      this.warbandCheckT = 1.7 + this.rand() * 0.8;
      this.autoMusterCheck();
    }
    for (const wb of [...this.warbands]) {
      if (wb.state === 'disbanded') continue;
      wb.members = wb.members.filter(id => { const a = this.agent(id); return a && !a.dead; });
      if (!wb.members.length) { this.removeWarband(wb, 'wiped'); continue; }
      let leader = wb.leaderId ? this.agent(wb.leaderId) : null;
      if (!leader || leader.dead || leader.warbandId !== wb.id) {
        const next = wb.members.map(id => this.agent(id)).find(a => a && !a.dead && (a.warbandRole === 'shield' || a.warbandRole === 'leader')) || this.agent(wb.members[0]);
        if (next) { wb.leaderId = next.id; next.warbandRole = 'leader'; next.shield = true; }
      }
      let target = wb.targetStructureId ? this.structures.find(s => s.id === wb.targetStructureId && s.built) : null;
      if (wb.targetStructureId && (!target || target.clan === wb.clan)) {
        if (!wb.defending && wb.state !== 'returning' && wb.state !== 'retreating') {
          if (!wb.playerControlled) {
            const nextId = this.pickAutoTarget(wb.clan, wb.targetClan);
            if (nextId) {
              wb.targetStructureId = nextId;
              const ns = this.structures.find(s => s.id === nextId);
              wb.targetClan = ns ? ns.clan : wb.targetClan;
              wb.ram = null; wb.siegeCamp = null; wb.state = 'march';
            } else {
              wb.targetStructureId = null; wb.targetClan = null; wb.ram = null; wb.siegeCamp = null; wb.state = 'returning';
            }
          } else {
            wb.targetStructureId = null; wb.ram = null; wb.siegeCamp = null;
            if (wb.state === 'siege') wb.state = 'holding';
          }
          target = wb.targetStructureId ? this.structures.find(s => s.id === wb.targetStructureId && s.built) : null;
        }
      }
      // Wars for Land: holdings targeted by an active war
      let holdTarget = wb.targetHoldingId ? this.holdingById(wb.targetHoldingId) : null;
      const wbWar = wb.warId ? this.wars.find(w => w.id === wb.warId && w.status === 'active') : null;
      if (wb.warId && !wbWar) {
        wb.warId = null; wb.targetHoldingId = null; wb.holdingSiege = null;
        if (wb.state === 'siegeHold') wb.state = wb.playerControlled ? 'holding' : 'returning';
        holdTarget = null;
      }
      if (holdTarget && (holdTarget.ownerClan !== wb.targetClan || holdTarget.contested)) {
        holdTarget = null;
        wb.holdingSiege = null;
        if (wbWar) {
          const nextH = wbWar.targets.map(id => this.holdingById(id)).find(h => h && h.ownerClan === wbWar.defender && !h.contested);
          if (nextH) { wb.targetHoldingId = nextH.id; holdTarget = nextH; if (wb.state === 'siegeHold' || wb.state === 'holding') wb.state = 'march'; }
          else { wb.targetHoldingId = null; if (wb.state === 'siegeHold' || wb.state === 'holding') wb.state = 'returning'; }
        } else {
          wb.targetHoldingId = null;
          if (wb.state === 'siegeHold') wb.state = wb.playerControlled ? 'holding' : 'returning';
        }
      }
      if (wb.state === 'returning' || wb.state === 'retreating') {
        const d = this.updateWarbandAnchor(wb, wb.homeX, wb.homeZ, 1.0, dt);
        this.updateWarbandFormation(wb, dt);
        if (d <= 2.6 || this.time - wb.created > 230) {
          this.removeWarband(wb, wb.state === 'retreating' ? 'retreated' : 'returned');
          continue;
        }
        continue;
      }
      if (wb.state === 'muster') {
        if (target) wb.facing = Math.atan2(target.x - wb.x, target.z - wb.z);
        else if (holdTarget) wb.facing = Math.atan2(holdTarget.x - wb.x, holdTarget.z - wb.z);
        else if (wb.steerX != null) wb.facing = Math.atan2(wb.steerX - wb.x, wb.steerZ - wb.z);
        this.updateWarbandFormation(wb, dt);
        this.updateWarbandCombat(wb, dt);
        const slots = this.warbandSlots(wb);
        let gathered = true;
        for (const id of wb.members) {
          const a = this.agent(id); const slot = slots.get(id);
          if (a && slot && Math.hypot(a.x - slot.x, a.z - slot.z) > 1.35) { gathered = false; break; }
        }
        if (this.time >= wb.musterUntil || gathered) {
          if (target && !wb.defending) wb.state = 'march';
          else if (holdTarget && !wb.defending) wb.state = 'march';
          else if (wb.targetAgentId) wb.state = 'march';
          else if (wb.steerX != null) wb.state = 'steered';
          else wb.state = 'holding';
        }
        continue;
      }
      if (wb.state === 'holding') {
        if (wb.defending) {
          let foeNear = false;
          for (const id of wb.members) {
            const a = this.agent(id);
            if (a && !a.dead && this.nearestWarbandFoe(a, 15)) { foeNear = true; break; }
          }
          if (foeNear) wb.quietT = 0; else wb.quietT += dt;
          const protect = wb.protectStructureId ? this.structures.find(s => s.id === wb.protectStructureId && s.built && s.clan === wb.clan) : null;
          if (wb.quietT > 8 || !protect) wb.state = 'returning';
        }
        this.updateWarbandFormation(wb, dt);
        this.updateWarbandCombat(wb, dt);
        continue;
      }
      if (wb.state === 'steered') {
        if (wb.steerX == null || wb.steerZ == null) { wb.state = 'holding'; continue; }
        const d = this.updateWarbandAnchor(wb, wb.steerX, wb.steerZ, 0.95, dt);
        this.updateWarbandFormation(wb, dt);
        this.updateWarbandCombat(wb, dt);
        if (d <= 0.8) { wb.state = 'holding'; wb.steerX = null; wb.steerZ = null; }
        continue;
      }
      if (wb.state === 'march') {
        let goal = null, doneAt = 0.85;
        if (target) {
          const sr = STRUCTURES[target.type]?.radius || 2.5;
          let dx = wb.x - target.x, dz = wb.z - target.z;
          let len = Math.hypot(dx, dz);
          if (len < 0.05) { dx = -Math.sin(wb.facing); dz = -Math.cos(wb.facing); len = 1; }
          const approach = sr + 4.2;
          goal = this.clampWorld(target.x + (dx / len) * approach, target.z + (dz / len) * approach);
          wb.facing = Math.atan2(target.x - wb.x, target.z - wb.z);
        } else if (holdTarget) {
          let dx = wb.x - holdTarget.x, dz = wb.z - holdTarget.z;
          let len = Math.hypot(dx, dz);
          if (len < 0.05) { dx = -Math.sin(wb.facing); dz = -Math.cos(wb.facing); len = 1; }
          goal = this.clampWorld(holdTarget.x + (dx / len) * 2.9, holdTarget.z + (dz / len) * 2.9);
          wb.facing = Math.atan2(holdTarget.x - wb.x, holdTarget.z - wb.z);
        } else if (wb.targetAgentId) {
          const ta = this.agent(wb.targetAgentId);
          if (ta && !ta.dead) { goal = { x: ta.x, z: ta.z }; wb.facing = Math.atan2(ta.x - wb.x, ta.z - wb.z); doneAt = 4.5; }
          else { wb.targetAgentId = null; wb.state = 'holding'; }
        } else if (wb.steerX != null && wb.steerZ != null) {
          goal = { x: wb.steerX, z: wb.steerZ };
        }
        if (!goal) { wb.state = 'holding'; continue; }
        const d = this.updateWarbandAnchor(wb, goal.x, goal.z, 0.95, dt);
        if (target) wb.facing = Math.atan2(target.x - wb.x, target.z - wb.z);
        else if (holdTarget) wb.facing = Math.atan2(holdTarget.x - wb.x, holdTarget.z - wb.z);
        this.updateWarbandFormation(wb, dt);
        this.updateWarbandCombat(wb, dt);
        if (target && d <= 0.85) this.beginSiege(wb, target);
        else if (!target && holdTarget && d <= 0.9) {
          wb.state = 'siegeHold';
          wb.holdingSiege = { holdingId: holdTarget.id, progress: 0 };
          this.log('A Holding Is Besieged', `${wb.name} surrounds ${holdTarget.name} and plants the war banner before its walls. The garrison stands to arms while the attackers settle in for a siege.`, 'war', false);
        } else if (!target && wb.targetAgentId && d <= doneAt) wb.state = 'battle';
        else if (!target && d <= 0.85) wb.state = 'holding';
        continue;
      }
      if (wb.state === 'siegeHold') {
        if (!holdTarget || !wbWar) { wb.state = wb.playerControlled ? 'holding' : 'returning'; wb.holdingSiege = null; continue; }
        if (!wb.holdingSiege || wb.holdingSiege.holdingId !== holdTarget.id) wb.holdingSiege = { holdingId: holdTarget.id, progress: 0 };
        wb.facing = Math.atan2(holdTarget.x - wb.x, holdTarget.z - wb.z);
        this.updateWarbandFormation(wb, dt);
        this.updateWarbandCombat(wb, dt);
        const members = wb.members.map(id => this.agent(id)).filter(a => a && !a.dead);
        const shields = members.filter(a => a.warbandRole === 'shield' || a.warbandRole === 'leader').length;
        const garrison = clamp(holdTarget.garrison || 1, 1, 24);
        const rate = (0.032 + shields * 0.0042) * clamp(1.25 - garrison * 0.028, 0.42, 1.25);
        wb.holdingSiege.progress = Math.min(1, (wb.holdingSiege.progress || 0) + dt * rate);
        wbWar.progress = clamp(wbWar.progress + dt * (0.55 + shields * 0.05), 0, 100);
        wbWar.lastActionAt = this.time;
        holdTarget.garrison = Math.max(0, (holdTarget.garrison || 1) - dt * 0.05);
        if (wb.holdingSiege.progress >= 1) {
          const taken = this.warTakeHolding(wbWar, holdTarget, wb, false);
          wb.holdingSiege = null;
          if (taken) {
            const nextH = wbWar.status === 'active' ? wbWar.targets.map(id => this.holdingById(id)).find(h => h && h.ownerClan === wbWar.defender && !h.contested) : null;
            if (wbWar.status === 'active' && nextH) {
              wb.targetHoldingId = nextH.id; wb.state = 'march';
            } else {
              wb.targetHoldingId = null;
              if (wb.playerControlled) wb.state = 'holding';
              else if (wbWar.status === 'active' && wbWar.captures.length) { wb.state = 'holding'; wb.quietT = 0; wbWar.settleAt = wbWar.settleAt || this.time + 6; }
              else wb.state = 'returning';
            }
          } else {
            wb.state = wb.playerControlled ? 'holding' : 'returning';
          }
        }
        continue;
      }
      if (wb.state === 'battle') {
        const ta = wb.targetAgentId ? this.agent(wb.targetAgentId) : null;
        if (!ta || ta.dead) { wb.targetAgentId = null; wb.state = 'holding'; }
        else {
          this.updateWarbandAnchor(wb, ta.x, ta.z, 0.85, dt);
          wb.facing = Math.atan2(ta.x - wb.x, ta.z - wb.z);
          this.updateWarbandFormation(wb, dt);
          this.updateWarbandCombat(wb, dt);
        }
        continue;
      }
      if (wb.state === 'siege') {
        if (!target) { wb.state = wb.playerControlled ? 'holding' : 'returning'; continue; }
        wb.facing = Math.atan2(target.x - wb.x, target.z - wb.z);
        this.updateWarbandFormation(wb, dt);
        this.updateWarbandCombat(wb, dt);
        if (target.type === 'keep' || target.type === 'wall') {
          if (!wb.ram) wb.ram = { x: wb.x, z: wb.z, progress: 0, built: false, attacking: false, targetId: target.id, facing: wb.facing, swing: 0 };
          if (wb.ram.progress < 1) {
            wb.ram.progress = Math.min(1, wb.ram.progress + dt / 5.5);
            if (wb.ram.progress >= 1) {
              wb.ram.built = true;
              this.log('A Battering Ram Is Ready', `${wb.name} finishes binding a heavy ram beneath wet hides. Its iron head turns toward the ${this.clanMap[target.clan]?.name || ''} ${STRUCTURES[target.type]?.name || 'wall'}.`, 'war', false);
            }
          } else {
            const sr = STRUCTURES[target.type]?.radius || 2.5;
            let dx = target.x - wb.ram.x, dz = target.z - wb.ram.z;
            let len = Math.hypot(dx, dz) || 1;
            const reach = sr + 1.45;
            if (len > reach + 0.05) {
              const step = Math.min(len - reach, 0.85 * dt);
              wb.ram.x += (dx / len) * step; wb.ram.z += (dz / len) * step;
              wb.ram.facing = Math.atan2(dx, dz);
            } else {
              wb.ram.attacking = true;
              wb.ram.facing = Math.atan2(dx, dz);
              wb.ram.swing = (wb.ram.swing || 0) + dt;
              this.damageStructure(target, 24 * dt, wb);
            }
          }
        } else {
          const shields = wb.members.map(id => this.agent(id)).filter(a => a && !a.dead && (a.warbandRole === 'shield' || a.warbandRole === 'leader')).length;
          this.damageStructure(target, (7 + shields * 1.4) * dt, wb);
        }
        continue;
      }
    }
  }

  warbandStateLabel(wb, target) {
    const holdObj = wb.targetHoldingId ? this.holdingById(wb.targetHoldingId) : null;
    const targetName = target ? `${this.clanMap[target.clan]?.name || ''} ${STRUCTURES[target.type]?.name || 'camp'}`.trim() : (holdObj ? holdObj.name : (wb.targetAgentId ? 'enemy host' : ''));
    switch (wb.state) {
      case 'muster': return wb.warId ? 'War host gathering' : 'Gathering';
      case 'march': return targetName ? `Marching on ${targetName}` : 'Marching';
      case 'siege': return `Sieging ${targetName || 'camp'}${wb.ram ? (wb.ram.built ? ' · ram at the gate' : ' · raising ram') : ''}`;
      case 'siegeHold': return `Besieging ${targetName || 'holding'}${wb.holdingSiege ? ' · ' + Math.round(clamp01(wb.holdingSiege.progress) * 100) + '%' : ''}`;
      case 'battle': return 'Fighting';
      case 'steered': return 'Marching under command';
      case 'holding': return wb.defending ? 'Holding the walls' : 'Holding';
      case 'returning': return 'Returning home';
      case 'retreating': return 'Retreating';
      default: return 'Warband';
    }
  }

  warbandReport() {
    const clans = this.clans.filter(c => c.id !== 'outlaw' && !c.hidden && c.pop > 0).map(c => {
      const wb = this.warbands.find(w => w.clan === c.id && w.state !== 'disbanded');
      const leader = c.leaderId ? this.agent(c.leaderId) : null;
      const targets = this.warbandTargets(c.id).map(t => ({ id: t.id, label: t.label }));
      let wbInfo = null;
      if (wb) {
        const members = wb.members.map(id => this.agent(id)).filter(a => a && !a.dead);
        const leaderA = wb.leaderId ? this.agent(wb.leaderId) : null;
        const target = wb.targetStructureId ? this.structures.find(s => s.id === wb.targetStructureId && s.built) : null;
        const holdTarget = wb.targetHoldingId ? this.holdingById(wb.targetHoldingId) : null;
        const warObj = wb.warId ? this.wars.find(w => w.id === wb.warId && w.status === 'active') : null;
        wbInfo = {
          id: wb.id, clan: c.id, leaderName: leaderA ? leaderA.name : '—',
          members: members.length,
          shield: members.filter(a => a.warbandRole === 'shield' || a.warbandRole === 'leader').length,
          archers: members.filter(a => a.warbandRole === 'archer').length,
          state: wb.state, stateLabel: this.warbandStateLabel(wb, target),
          targetStructureId: wb.targetStructureId || null,
          targetName: target ? `${this.clanMap[target.clan]?.name || ''} ${STRUCTURES[target.type]?.name || ''}`.trim() : (holdTarget ? `${this.clanMap[holdTarget.ownerClan]?.name || ''} holding of ${holdTarget.name}`.trim() : (wb.targetAgentId ? 'enemy host' : null)),
          targetClan: wb.targetClan || null,
          targetClanName: wb.targetClan && this.clanMap[wb.targetClan] ? this.clanMap[wb.targetClan].name : '',
          playerControlled: !!wb.playerControlled, defending: !!wb.defending,
          ramProgress: wb.ram ? wb.ram.progress : 0,
          ramBuilt: !!(wb.ram && wb.ram.built), ramAttacking: !!(wb.ram && wb.ram.attacking),
          casualties: wb.casualties || 0,
          warId: wb.warId || null,
          warName: warObj ? `${warObj.attackerName} vs ${warObj.defenderName}` : null,
          holdingSiegeProgress: wb.holdingSiege ? wb.holdingSiege.progress : 0,
          x: wb.x, z: wb.z,
        };
      }
      return {
        id: c.id, name: c.name, tint: c.tint, pop: c.pop,
        leaderName: leader && !leader.dead ? leader.name : 'No chief',
        canMuster: !wb && (c.pop || 0) >= 5 && !!(leader && !leader.dead),
        cooldown: Math.max(0, (this.warbandCooldown[c.id] || 0) - this.time),
        warband: wbInfo, targets,
      };
    });
    return { clans, warbands: clans.map(c => c.warband).filter(Boolean) };
  }

  // ---------------------------------------------------------------------------
  // Faith, doctrines, festivals and missionaries
  // ---------------------------------------------------------------------------

  doctrineOf(agent) {
    if (!agent) return null;
    const cl = agent.clan !== 'outlaw' ? this.clanMap[agent.clan] : null;
    return (cl && cl.doctrine) || agent.cult || null;
  }

  riteRate(agent) {
    return this.doctrineOf(agent) === 'rune_fasting' ? 1.5 : 1;
  }

  festivalForClan(clanId) {
    if (!clanId || !this.festivals) return null;
    return this.festivals.find(f => f.active && f.clan === clanId && f.kind !== 'wedding') || null;
  }

  adoptDoctrine(clan, doctrineId, opts = {}) {
    const def = DOCTRINES[doctrineId];
    if (!clan || clan.id === 'outlaw' || !def) return false;
    const prev = clan.doctrine;
    clan.doctrine = doctrineId;
    clan.cultName = def.cult;
    for (const a of this.agents) if (!a.dead && a.clan === clan.id) a.cult = doctrineId;
    if (!this.religion.cult) this.religion.cult = def.cult;
    clan.nextFestivalAt = Math.max(clan.nextFestivalAt || 0, this.time + 4 + this.rand() * 8);
    clan.nextMissionaryAt = Math.max(clan.nextMissionaryAt || 0, this.time + 40 + this.rand() * 30);
    if (opts.log !== false) {
      const reason = opts.reason ? ` ${opts.reason}` : '';
      const root = this.first('faith_root', () => this.log('A Faith Takes Root', `${def.cult} gathers beneath the standing stones, offering grain and whispered names to the sky. ${clan.name} takes up the doctrine of ${def.name}: ${def.summary}${reason}`, 'faith', true));
      if (!root) {
        this.log(opts.title || 'A Doctrine Is Adopted', `${clan.name} ${prev ? 'sets aside the old ways for' : 'takes up'} the doctrine of ${def.name}. ${def.summary}${reason}`, 'faith', !!opts.important);
      }
    }
    return true;
  }

  clanDoctrineSignals(clan) {
    const members = this.agents.filter(a => !a.dead && a.clan === clan.id);
    if (!members.length) return { avgCold: 0, avgHunger: 0, avgPain: 0, avgFear: 0, foodPerCapita: 0, threat: 0, winter: this.seasonIndex === 3, scarcity: false, highStress: false, surplusLowThreat: false, feudCount: 0 };
    let cold = 0, hunger = 0, pain = 0, fear = 0, food = 0;
    for (const a of members) {
      cold += a.cold; hunger += a.hunger; fear += a.fear; food += a.inv.food;
      pain += (1 - a.health / Math.max(1, a.maxHealth)) * 80 + (a.infection > 0 ? 18 : 0) + Math.min(45, (a.scars || 0) * 5);
    }
    const n = members.length;
    const avgCold = cold / n, avgHunger = hunger / n, avgPain = pain / n, avgFear = fear / n, foodPerCapita = food / n;
    let feudCount = 0;
    for (const f of this.clans) {
      if (f.id === clan.id || f.id === 'outlaw' || f.hidden) continue;
      if (this.feuds.has([clan.id, f.id].sort().join('|'))) feudCount++;
    }
    const atWar = feudCount > 0 || (this.warbands || []).some(w => w.clan === clan.id && w.state !== 'disbanded');
    const threat = clamp01(feudCount * 0.45 + (atWar ? 0.25 : 0) + avgFear / 180);
    const winter = this.seasonIndex === 3 || !!this.env.winter;
    const scarcity = (winter && (avgCold > 30 || avgHunger > 45 || foodPerCapita < 1.9)) || this.famineActive;
    const highStress = avgCold > 42 || avgHunger > 54 || avgPain > 32 || this.famineActive || (winter && (avgCold > 26 || foodPerCapita < 2.4));
    const surplusLowThreat = foodPerCapita > (this.knows.has('farming') ? 3.2 : 2.4) && avgHunger < 36 && avgFear < 35 && threat < 0.22;
    return { avgCold, avgHunger, avgPain, avgFear, foodPerCapita, threat, winter, scarcity, highStress, surplusLowThreat, feudCount };
  }

  pickDoctrineWeighted(clan, sig) {
    const used = new Set(this.clans.map(c => c.doctrine).filter(Boolean));
    const weights = { hearth_hospitality: 1, blood_sacrifice: 1, rune_fasting: 1, ancestor_reverence: 1 };
    const stress = sig.scarcity || sig.highStress;
    if (stress) {
      const coldHunger = sig.avgCold + sig.avgHunger * 0.8;
      weights.rune_fasting += coldHunger > 62 ? 4.5 : 2.2;
      weights.blood_sacrifice += (sig.avgPain > 28 || sig.threat > 0.22) ? 4.5 : 2.4;
      if (sig.scarcity) { weights.rune_fasting += 2.2; weights.blood_sacrifice += 1.7; }
    }
    if (sig.surplusLowThreat) weights.hearth_hospitality += 5.5;
    if (sig.avgFear > 45) weights.ancestor_reverence += 2.2;
    for (const id of DOCTRINE_ORDER) weights[id] *= used.has(id) ? 0.4 : 1.2;
    const total = DOCTRINE_ORDER.reduce((s, id) => s + weights[id], 0);
    let roll = this.rand() * total;
    for (const id of DOCTRINE_ORDER) {
      roll -= weights[id];
      if (roll <= 0) return id;
    }
    return DOCTRINE_ORDER[0];
  }

  considerDoctrineShift(clan, dt, sig) {
    if (!clan.doctrine) return;
    if (sig.highStress || sig.scarcity) clan.doctrineStressT = (clan.doctrineStressT || 0) + dt;
    else clan.doctrineStressT = Math.max(0, (clan.doctrineStressT || 0) - dt * 0.5);
    if (sig.surplusLowThreat) clan.doctrineBountyT = (clan.doctrineBountyT || 0) + dt;
    else clan.doctrineBountyT = Math.max(0, (clan.doctrineBountyT || 0) - dt * 0.5);
    if (this.time - (clan.lastDoctrineShift ?? -999) < 30) return;
    if (clan.doctrineStressT > 8 && clan.doctrine !== 'rune_fasting' && clan.doctrine !== 'blood_sacrifice') {
      const pick = (sig.avgPain > 28 || sig.threat > 0.25) ? 'blood_sacrifice' : 'rune_fasting';
      this.adoptDoctrine(clan, pick, { title: 'A Doctrine Shifts', reason: sig.winter ? 'Winter scarcity and biting cold drive the clan toward harder truths.' : 'Hunger, cold and hardship bend the clan’s faith toward endurance and sacrifice.' });
      clan.lastDoctrineShift = this.time;
      clan.doctrineStressT = 0; clan.doctrineBountyT = 0;
    } else if (clan.doctrineBountyT > 12 && clan.doctrine !== 'hearth_hospitality') {
      this.adoptDoctrine(clan, 'hearth_hospitality', { title: 'A Doctrine Shifts', reason: 'Full granaries, low fear and quiet borders turn the clan toward hearth hospitality.' });
      clan.lastDoctrineShift = this.time;
      clan.doctrineBountyT = 0; clan.doctrineStressT = 0;
    }
  }

  startFestival(clan, shrine) {
    const def = DOCTRINES[clan.doctrine];
    if (!def) return null;
    const feastName = SEASON_FEASTS[this.seasonIndex] || 'The Seasonal Feast';
    const pool = this.agents.filter(a => !a.dead && a.clan === clan.id && a.age >= 16 && !a.warbandId && !a.mootId && !a.festivalId && !a.missionary && !a.order && a.clanRole !== 'herder')
      .sort((a, b) => ((b.dominance + b.ritualCount * 1.5 + b.genome.sociability * 30) - (a.dominance + a.ritualCount * 1.5 + a.genome.sociability * 30)) || (a.id - b.id));
    if (!pool.length) return null;
    const L = FESTIVAL_LAYOUT;
    const slotSpecs = [];
    for (let i = 0; i < 2 && slotSpecs.length < pool.length; i++) slotSpecs.push({ role: 'drummer', angle: L.drumAngles[i], radius: L.drumAgentRadius });
    for (let i = 0; i < 4 && slotSpecs.length < pool.length; i++) slotSpecs.push({ role: 'dancer', angle: L.dancerAngles[i], radius: L.dancerRadius });
    for (let i = 0; i < 2 && slotSpecs.length < pool.length; i++) slotSpecs.push({ role: 'feaster', angle: L.feasterAngles[i], radius: L.feasterRadius });
    if (!slotSpecs.length) return null;
    const id = ++this.festivalSeq;
    const participants = slotSpecs.map((sp, i) => {
      const a = pool[i];
      return {
        id: a.id, role: sp.role,
        slotX: clamp(shrine.x + Math.cos(sp.angle) * sp.radius, -WORLD_LIMIT, WORLD_LIMIT),
        slotZ: clamp(shrine.z + Math.sin(sp.angle) * sp.radius, -WORLD_LIMIT, WORLD_LIMIT),
      };
    });
    const fest = {
      id, active: true, clan: clan.id, doctrine: clan.doctrine, doctrineName: def.name, cultName: def.cult,
      shrineId: shrine.id, x: shrine.x, z: shrine.z, name: feastName, seasonIndex: this.seasonIndex,
      startedAt: this.time, endsAt: this.time + 14, participants,
    };
    for (const p of participants) {
      const a = this.agent(p.id);
      if (!a) continue;
      a.festivalId = id; a.festivalRole = p.role;
      a.action = 'socialize'; a.lastChoice = BRAIN_ACTIONS.indexOf('socialize');
      a.target = null; a.targetKey = null; a.targetPoint = null;
      a.working = 0; a.thinkTimer = 999; a.sprinting = false;
    }
    this.festivals.push(fest);
    this.religion.festivals = (this.religion.festivals || 0) + 1;
    const text = `${clan.name} gathers around its shrine for ${feastName}, a holy day of ${def.name}. Drums beat, a feast is laid upon the boards, and dancers circle the standing stones in thanks and remembrance.`;
    const first = this.first('first_festival', () => this.log('The First Festival', text, 'faith', true));
    if (!first) this.log('A Holy Day', text, 'faith', false);
    return fest;
  }

  updateFestival(fest, dt) {
    if (!fest || !fest.active) return;
    const isWedding = fest.kind === 'wedding';
    const shrine = this.structures.find(s => s.id === fest.shrineId && s.built);
    const clan = this.clanMap[fest.clan];
    if (!shrine || !clan) { this.endFestival(fest); return; }
    if (isWedding) {
      const couple = fest.couple || [];
      const gone = couple.length < 2 || couple.some(id => { const a = this.agent(id); return !a || a.dead; });
      const homeClans = fest.clans || [];
      if (gone || !homeClans.some(id => (this.clanMap[id]?.pop || 0) > 0)) { this.endFestival(fest); return; }
    } else if (clan.pop <= 0) { this.endFestival(fest); return; }
    fest.x = shrine.x; fest.z = shrine.z;
    for (const p of fest.participants) {
      const a = this.agent(p.id);
      if (!a || a.dead || a.festivalId !== fest.id) continue;
      const dx = p.slotX - a.x, dz = p.slotZ - a.z, d = Math.hypot(dx, dz);
      if (d > 0.75) {
        this.moveToward(a, p.slotX, p.slotZ, 1.8, dt);
        a.action = 'socialize'; a.working = 0.35;
      } else {
        a.moving = false; a.walkSpeed = 0;
        a.action = 'socialize'; a.working = 0.55;
        a.facing = Math.atan2(fest.x - a.x, fest.z - a.z);
      }
      a.thinkTimer = 0.5;
      if (p.role === 'dancer' && d <= 1.2) this.danceId = a.id;
      a.hunger = Math.max(0, a.hunger - dt * 1.2);
      a.loyalty = Math.min(100, a.loyalty + dt * 0.15);
      this.addReward(a, dt * 0.2);
    }
    const festClans = isWedding ? (fest.clans || [fest.clan]) : [fest.clan];
    for (const a of this.agents) {
      if (a.dead || !festClans.includes(a.clan)) continue;
      if ((a.x - fest.x) ** 2 + (a.z - fest.z) ** 2 > 144) continue;
      a.hunger = Math.max(0, a.hunger - dt * 1.4);
      if (a.health < a.maxHealth) a.health = Math.min(a.maxHealth, a.health + dt * 0.25);
      a.loyalty = Math.min(100, a.loyalty + dt * 0.16);
      if (this.doctrineOf(a) === 'ancestor_reverence') a.loyalty = Math.min(100, a.loyalty + dt * 0.08);
    }
    const docMult = fest.doctrine === 'rune_fasting' ? 1.5 : fest.doctrine === 'blood_sacrifice' ? 1.3 : fest.doctrine === 'hearth_hospitality' ? 1.2 : 1.1;
    this.religion.rites += dt * 1.6 * docMult;
    if (this.time >= fest.endsAt) this.endFestival(fest);
  }

  endFestival(fest) {
    if (!fest || !fest.active) return;
    fest.active = false;
    for (const p of fest.participants) {
      const a = this.agent(p.id);
      if (a && a.festivalId === fest.id) {
        a.festivalId = null; a.festivalRole = null;
        if (!a.dead) {
          a.action = 'idle'; a.working = 0; a.moving = false; a.walkSpeed = 0;
          a.target = null; a.targetKey = null; a.targetPoint = null;
          a.thinkTimer = 0.2 + this.rand() * 0.3;
        }
      }
    }
    for (const a of this.agents) if (a.festivalId === fest.id) { a.festivalId = null; a.festivalRole = null; }
    if (!fest.spreadDone) { fest.spreadDone = true; this.spreadAtFestival(fest); }
    this.festivals = this.festivals.filter(f => f !== fest);
  }

  updateFaith(dt) {
    if (!this.knows.has('faith')) {
      if (this.festivals && this.festivals.length) for (const fest of [...this.festivals]) this.updateFestival(fest, dt);
      return;
    }
    for (const clan of this.clans) {
      if (clan.id === 'outlaw' || clan.hidden || clan.pop <= 0) continue;
      const signals = this.clanDoctrineSignals(clan);
      clan.doctrineSignals = signals;
      if (!clan.doctrine && this.hasStructure(clan.id, 'shrine', true)) {
        const pick = this.pickDoctrineWeighted(clan, signals);
        this.adoptDoctrine(clan, pick);
      }
      if (clan.doctrine) {
        for (const a of this.agents) if (!a.dead && a.clan === clan.id && a.cult !== clan.doctrine) a.cult = clan.doctrine;
        this.considerDoctrineShift(clan, dt, signals);
      }
    }
    for (const clan of this.clans) {
      if (clan.id === 'outlaw' || clan.hidden || clan.pop < 3 || !clan.doctrine) continue;
      const shrine = this.structures.find(s => s.built && s.type === 'shrine' && s.clan === clan.id);
      if (!shrine) continue;
      if (this.festivals.some(f => f.active && f.clan === clan.id)) continue;
      const key = this.year * 4 + this.seasonIndex;
      if (clan.festivalSeason === key) continue;
      if (this.time < (clan.nextFestivalAt || 0)) continue;
      const fest = this.startFestival(clan, shrine);
      if (fest) {
        clan.festivalSeason = key;
        clan.nextFestivalAt = this.time + SEASON_LENGTH;
      } else {
        clan.nextFestivalAt = this.time + 18;
      }
    }
    for (const fest of [...this.festivals]) this.updateFestival(fest, dt);
    this.scheduleMissionaries();
    this.updateMissionaries(dt);
  }

  scheduleMissionaries() {
    for (const clan of this.clans) {
      if (clan.id === 'outlaw' || clan.hidden || clan.pop < 4) continue;
      if (!clan.doctrine || !this.hasStructure(clan.id, 'shrine', true)) continue;
      if (this.time < (clan.nextMissionaryAt || 0)) continue;
      if (this.agents.some(a => !a.dead && a.missionary && a.missionary.fromClan === clan.id)) continue;
      if (this.agents.some(a => a.missionary && a.missionary.toClan === clan.id && a.missionary.phase === 'preach')) {
        clan.nextMissionaryAt = this.time + 20;
        continue;
      }
      let target = null, bestD = Infinity;
      for (const c of this.clans) {
        if (c.id === clan.id || c.id === 'outlaw' || c.hidden || c.pop <= 0) continue;
        if (c.doctrine === clan.doctrine) continue;
        const d = Math.hypot(c.center[0] - clan.center[0], c.center[1] - clan.center[1]);
        if (d < bestD) { bestD = d; target = c; }
      }
      if (!target) { clan.nextMissionaryAt = this.time + 35 + this.rand() * 20; continue; }
      const pool = this.agents.filter(a => !a.dead && a.clan === clan.id && a.age >= 16 && !a.warbandId && !a.mootId && !a.festivalId && !a.missionary && !a.order && a.clanRole !== 'herder' && a.id !== clan.leaderId && a.id !== this.kingId && !a.royalTroop);
      if (!pool.length) { clan.nextMissionaryAt = this.time + 18; continue; }
      pool.sort((a, b) => ((b.dominance + b.ritualCount * 2 + b.genome.sociability * 40 + b.loyalty) - (a.dominance + a.ritualCount * 2 + a.genome.sociability * 40 + a.loyalty)) || (a.id - b.id));
      const m = pool[0];
      m.missionary = { id: ++this.missionarySeq, fromClan: clan.id, toClan: target.id, doctrine: clan.doctrine, phase: 'travel', startedAt: this.time, preachUntil: 0 };
      m.action = 'move'; m.lastChoice = -1; m.target = null; m.targetKey = null; m.targetPoint = null;
      m.working = 0; m.thinkTimer = 999; m.moving = false; m.sprinting = false;
      clan.nextMissionaryAt = this.time + 85 + this.rand() * 45;
    }
  }

  updateMissionaries(dt) {
    for (const a of this.agents) {
      if (!a.missionary) continue;
      if (a.dead) { a.missionary = null; continue; }
      const ms = a.missionary;
      const fromClan = this.clanMap[ms.fromClan], toClan = this.clanMap[ms.toClan];
      if (!fromClan || !toClan || toClan.pop <= 0 || a.clan !== ms.fromClan) {
        a.missionary = null; a.action = a.dead ? 'dead' : 'idle'; a.working = 0; a.thinkTimer = 0.25;
        continue;
      }
      const targetShrine = this.structures.find(s => s.built && s.type === 'shrine' && s.clan === toClan.id) || null;
      const tx = targetShrine ? targetShrine.x : toClan.center[0];
      const tz = targetShrine ? targetShrine.z : toClan.center[1];
      const rad = targetShrine ? 3.2 : 2.6;
      const ang = (ms.id * 1.7) % 6.28;
      const pt = { x: clamp(tx + Math.cos(ang) * rad, -WORLD_LIMIT, WORLD_LIMIT), z: clamp(tz + Math.sin(ang) * rad, -WORLD_LIMIT, WORLD_LIMIT) };
      if (ms.phase === 'travel') {
        const d = Math.hypot(a.x - pt.x, a.z - pt.z);
        if (d > 0.9) {
          this.moveToward(a, pt.x, pt.z, 1.6, dt);
          a.action = 'move'; a.working = 0;
        } else {
          ms.phase = 'preach'; ms.preachUntil = this.time + 5.5;
          a.moving = false; a.walkSpeed = 0; a.action = 'preach'; a.working = 0.55;
          a.facing = Math.atan2(tx - a.x, tz - a.z);
        }
      } else if (ms.phase === 'preach') {
        a.moving = false; a.walkSpeed = 0; a.action = 'preach'; a.working = 0.55;
        a.facing = Math.atan2(tx - a.x, tz - a.z);
        this.religion.rites += dt * 0.15 * this.riteRate(a);
        if (this.time >= ms.preachUntil) {
          const def = DOCTRINES[ms.doctrine];
          let chance = 0.5 + ((a.dominance || 40) - 50) * 0.005 + (a.genome.sociability - 0.5) * 0.25;
          if (!toClan.doctrine) chance += 0.3;
          else {
            const tl = toClan.leaderId ? this.agent(toClan.leaderId) : null;
            if (tl && !tl.dead) chance -= (tl.dominance - 50) * 0.003 + (tl.genome.loyalty - 0.5) * 0.25;
            const king = this.kingId ? this.agent(this.kingId) : null;
            if (king && !king.dead && king.clan === toClan.id) chance -= 0.08;
            chance -= 0.05;
          }
          chance = clamp(chance, 0.15, 0.85);
          if (def && toClan.doctrine !== ms.doctrine && this.rand() < chance) {
            this.convertClan(toClan, ms.doctrine, a, fromClan);
          }
          ms.phase = 'return';
        }
      } else if (ms.phase === 'return') {
        const homeX = fromClan.center[0] + Math.cos(ms.id * 1.3) * 2.5;
        const homeZ = fromClan.center[1] + Math.sin(ms.id * 1.3) * 2.5;
        const d = Math.hypot(a.x - homeX, a.z - homeZ);
        if (d > 1.4) {
          this.moveToward(a, homeX, homeZ, 1.55, dt);
          a.action = 'move'; a.working = 0;
        } else {
          a.missionary = null; a.action = 'idle'; a.working = 0; a.moving = false; a.walkSpeed = 0;
          a.thinkTimer = 0.2 + this.rand() * 0.3;
        }
      }
    }
  }

  convertClan(clan, doctrineId, missionary, fromClan) {
    const def = DOCTRINES[doctrineId];
    if (!clan || clan.id === 'outlaw' || !def || clan.doctrine === doctrineId) return false;
    const old = clan.doctrine && DOCTRINES[clan.doctrine] ? DOCTRINES[clan.doctrine].name : null;
    clan.doctrine = doctrineId; clan.cultName = def.cult;
    clan.conversions = (clan.conversions || 0) + 1;
    for (const a of this.agents) if (!a.dead && a.clan === clan.id) a.cult = doctrineId;
    this.religion.conversions = (this.religion.conversions || 0) + 1;
    if (fromClan) this.adjustRelation(fromClan.id, clan.id, 10);
    for (const f of this.festivals) if (f.clan === clan.id) { f.doctrine = doctrineId; f.doctrineName = def.name; f.cultName = def.cult; }
    const mname = missionary ? missionary.name : 'A wandering preacher';
    this.log('A Clan Is Converted', `${mname} of the ${fromClan ? fromClan.name : 'faithful'} carries the word of ${def.name} to the ${clan.name}. ${old ? `They turn from the doctrine of ${old}` : 'They had followed no doctrine'} and rededicate their shrine to ${def.cult}; drums sound and offerings are laid on the stones.`, 'faith', true);
    return true;
  }

  faithReport() {
    const clans = this.clans.filter(c => c.id !== 'outlaw' && !c.hidden && c.pop > 0).map(c => {
      const def = c.doctrine ? DOCTRINES[c.doctrine] : null;
      const fest = this.festivalForClan(c.id);
      const miss = this.agents.find(a => !a.dead && a.missionary && a.missionary.fromClan === c.id) || null;
      return {
        id: c.id, name: c.name, tint: c.tint, pop: c.pop,
        doctrineId: c.doctrine || null, doctrineName: def ? def.name : '', cultName: c.cultName || '',
        doctrineSummary: def ? def.summary : '',
        festivalName: fest ? fest.name : null,
        nextFestivalIn: fest ? 0 : (c.doctrine ? Math.max(0, (c.nextFestivalAt || 0) - this.time) : null),
        missionaryName: miss ? miss.name : null,
        missionaryTo: miss && this.clanMap[miss.missionary.toClan] ? this.clanMap[miss.missionary.toClan].name : null,
        conversions: c.conversions || 0,
      };
    });
    const activeFestivals = this.festivals.filter(f => f.active).map(f => {
      const wedding = f.kind === 'wedding';
      const clanName = wedding
        ? (f.clans || []).map(id => this.clanMap[id]?.name || id).join(' & ')
        : (this.clanMap[f.clan]?.name || f.clan);
      return {
        id: f.id, clan: f.clan, clanName,
        name: f.name, x: f.x, z: f.z, doctrineName: f.doctrineName, participants: f.participants.length,
        kind: f.kind || 'festival',
      };
    });
    const missionaries = this.agents.filter(a => !a.dead && a.missionary).map(a => ({
      name: a.name,
      from: this.clanMap[a.missionary.fromClan]?.name || '',
      to: this.clanMap[a.missionary.toClan]?.name || '',
      phase: a.missionary.phase,
    }));
    return {
      faithKnown: this.knows.has('faith'),
      cult: this.religion.cult || '',
      rites: Math.floor(this.religion.rites || 0),
      holyWars: this.religion.holyWars || 0,
      conversions: this.religion.conversions || 0,
      festivalsHeld: this.religion.festivals || 0,
      clans, activeFestivals, missionaries,
    };
  }

  // ---------------------------------------------------------------------------
  // Moots, laws and justice
  // ---------------------------------------------------------------------------

  hasLaw(id) {
    return !!(this.laws && this.laws.has(id));
  }

  sanctuaryShrineAt(x, z, radius = 8.5) {
    if (!this.hasLaw('shrine_sanctuary')) return null;
    let best = null, bd = radius * radius;
    for (const s of this.structures) {
      if (!s.built || s.type !== 'shrine') continue;
      const d = (s.x - x) ** 2 + (s.z - z) ** 2;
      if (d <= bd) { bd = d; best = s; }
    }
    return best;
  }

  inSanctuary(agent, radius = 8.5) {
    if (!agent) return false;
    return !!this.sanctuaryShrineAt(agent.x, agent.z, radius);
  }

  nearestClanSettlement(agent, maxDist) {
    let best = null, bestD = maxDist * maxDist;
    for (const s of this.structures) {
      if (!s.built || s.clan === 'outlaw' || s.clan === 'neutral') continue;
      const d = (s.x - agent.x) ** 2 + (s.z - agent.z) ** 2;
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }

  accuseAgent(agent, kind, info = {}) {
    if (!agent || agent.dead || !this.knows.has('law')) return null;
    if (agent.clan === 'outlaw') kind = 'banditry';
    if (kind !== 'banditry' && kind !== 'feud-kill') kind = 'feud-kill';
    if (this.cases.some(c => c.accusedId === agent.id)) return null;
    const last = this.accusedAt.get(agent.id) || -999;
    if (this.time - last < 18) return null;
    if (this.cases.length >= 8) return null;
    const c = {
      id: ++this.caseSeq, accusedId: agent.id, accusedName: agent.name, accusedClan: agent.clan,
      kind, victimName: info.victimName || '', victimClan: info.victimClan || null,
      detail: info.detail || '', severity: info.severity || 1,
      createdAt: this.time, status: 'pending', verdict: null, judgeId: null, resolvedAt: 0,
    };
    this.cases.push(c);
    this.accusedAt.set(agent.id, this.time);
    if (!this.moot && this.knows.has('law')) {
      const when = this.time + 4;
      this.nextMootAt = this.nextMootAt > 0 ? Math.min(this.nextMootAt, when) : when;
    }
    return c;
  }

  pickMootSite() {
    const built = this.structures.filter(s => s.built && s.clan !== 'outlaw' && (s.type === 'keep' || s.type === 'workshop' || s.type === 'shrine'));
    if (built.length) {
      const king = this.kingId ? this.agent(this.kingId) : null;
      const kingClan = king && !king.dead ? king.clan : null;
      const rank = s => (s.type === 'keep' ? 0 : s.type === 'workshop' ? 1 : 2) * 2 + (kingClan && s.clan === kingClan ? 0 : 1);
      built.sort((a, b) => rank(a) - rank(b) || a.id - b.id);
      const st = built[0];
      const clanName = this.clanMap[st.clan]?.name || (st.clan === 'crown' ? 'Crown' : 'Clan');
      const name = st.type === 'keep' ? `${clanName} Keep` : st.type === 'workshop' ? `${clanName} Workshop` : `${clanName} Standing Stones`;
      return { kind: 'structure', id: st.id, type: st.type, x: st.x, z: st.z, name };
    }
    if (this.runestones && this.runestones.length) {
      let best = null, bd = Infinity;
      for (const r of this.runestones) {
        const d = r.x * r.x + r.z * r.z;
        if (d < bd) { bd = d; best = r; }
      }
      if (best) return { kind: 'runestone', id: best.id, type: 'runestone', x: best.x, z: best.z, name: 'The Standing Stones' };
    }
    return null;
  }

  findMootCircleSpot(site) {
    const baseR = (site.kind === 'structure' ? (STRUCTURES[site.type]?.radius || 2.5) : 0.9) + 3.6;
    for (let i = 0; i < 36; i++) {
      const ang = i * 2.39996 + (site.id || 0) * 0.37;
      const rad = baseR + (i % 3) * 0.7;
      const x = clamp(site.x + Math.cos(ang) * rad, -39, 39);
      const z = clamp(site.z + Math.sin(ang) * rad, -39, 39);
      if (isWater(x, z) || heightAt(x, z) < 0.35) continue;
      let ok = true;
      for (const s of this.structures) {
        if (Math.hypot(s.x - x, s.z - z) < (STRUCTURES[s.type]?.radius || 2.2) + 2.5) { ok = false; break; }
      }
      if (!ok) continue;
      for (const r of this.resources) {
        if ((r.kind === 'runestone' || r.kind === 'tree' || r.kind === 'stone' || r.kind === 'iron' || r.kind === 'clay') && Math.hypot(r.x - x, r.z - z) < (r.kind === 'runestone' ? 3.0 : 1.6)) { ok = false; break; }
      }
      if (!ok) continue;
      return { x, z };
    }
    return this.clampWorld(site.x + 4.6, site.z + 2.2);
  }

  pickMootElders(exclude) {
    const pool = this.agents.filter(a => !a.dead && a.clan !== 'outlaw' && a.age >= 30 && !a.warbandId && !a.mootId && !a.festivalId && !a.missionary && !a.royalTroop && !exclude.has(a.id));
    pool.sort((a, b) => (b.age - a.age) || (b.dominance - a.dominance) || (a.id - b.id));
    const out = [];
    const usedClans = new Set();
    for (const a of pool) {
      if (out.length >= 2) break;
      if (usedClans.has(a.clan)) continue;
      usedClans.add(a.clan); out.push(a);
    }
    for (const a of pool) {
      if (out.length >= 2) break;
      if (!out.includes(a)) out.push(a);
    }
    if (out.length < 2) {
      const fallback = this.agents.filter(a => !a.dead && a.clan !== 'outlaw' && a.age >= 20 && !a.warbandId && !a.mootId && !a.festivalId && !a.missionary && !a.royalTroop && !exclude.has(a.id) && !out.includes(a))
        .sort((a, b) => (b.age - a.age) || (b.dominance - a.dominance) || (a.id - b.id));
      for (const a of fallback) { if (out.length >= 2) break; out.push(a); }
    }
    return out;
  }

  pickMootCouncil() {
    const list = [];
    const seen = new Set();
    const add = (a, role) => {
      if (!a || a.dead || a.clan === 'outlaw' || a.warbandId || a.mootId || a.festivalId || a.missionary || seen.has(a.id)) return;
      seen.add(a.id); list.push({ id: a.id, role });
    };
    const king = this.kingId ? this.agent(this.kingId) : null;
    if (king && !king.dead) add(king, 'king');
    for (const c of this.clans) {
      if (c.id === 'outlaw' || c.hidden || c.pop <= 0) continue;
      const l = c.leaderId ? this.agent(c.leaderId) : null;
      if (l && !l.dead) add(l, 'chief');
    }
    for (const e of this.pickMootElders(seen)) add(e, 'elder');
    if (list.length < 2) {
      const extra = this.agents.filter(a => !a.dead && a.clan !== 'outlaw' && a.age >= 16 && !a.warbandId && !a.mootId && !a.festivalId && !a.missionary && !seen.has(a.id))
        .sort((a, b) => (b.dominance - a.dominance) || (a.id - b.id));
      for (const a of extra) { if (list.length >= 2) break; add(a, 'elder'); }
    }
    return list;
  }

  pickMootLeader(council) {
    const agents = council.map(p => this.agent(p.id)).filter(a => a && !a.dead);
    const king = this.kingId ? agents.find(a => a.id === this.kingId) : null;
    if (king) return king;
    const chiefs = agents.filter(a => {
      const cl = this.clanMap[a.clan];
      return cl && cl.leaderId === a.id;
    });
    chiefs.sort((a, b) => (b.age + b.dominance * 0.05) - (a.age + a.dominance * 0.05));
    if (chiefs.length) return chiefs[0];
    return agents.slice().sort((a, b) => (b.age - a.age) || (b.dominance - a.dominance))[0] || null;
  }

  chooseLawProposal() {
    const remaining = LAW_ORDER.filter(id => !this.hasLaw(id));
    if (!remaining.length) return null;
    let pop = 0, hunger = 0;
    for (const a of this.agents) { if (!a.dead) { pop++; hunger += a.hunger; } }
    const avgHunger = pop ? hunger / pop : 0;
    const outlaws = this.agents.filter(a => !a.dead && a.clan === 'outlaw').length;
    const shrine = this.structures.some(s => s.built && s.type === 'shrine');
    const war = this.feuds.size > 0 || (this.warbands && this.warbands.length > 0);
    const score = {
      grain_sharing: 2 + (this.famineActive ? 6 : 0) + (avgHunger > 48 ? 3 : 0),
      exile_outlaws: 2 + (outlaws > 0 ? 6 : 0),
      war_taxes: 2 + (war ? 5 : 0),
      shrine_sanctuary: 2 + (shrine ? 4 : 0),
    };
    remaining.sort((a, b) => score[b] - score[a] || LAW_ORDER.indexOf(a) - LAW_ORDER.indexOf(b));
    const top = score[remaining[0]];
    const tied = remaining.filter(id => score[id] === top);
    return tied[Math.floor(this.rand() * tied.length)] || tied[0];
  }

  startMoot() {
    if (this.moot) return null;
    const site = this.pickMootSite();
    if (!site) return null;
    const council = this.pickMootCouncil();
    if (council.length < 2) return null;
    const spot = this.findMootCircleSpot(site);
    const participants = council.map(p => ({ ...p }));
    const seen = new Set(participants.map(p => p.id));
    const trialIds = [];
    const pending = this.cases.filter(c => {
      const a = this.agent(c.accusedId);
      return a && !a.dead && !a.warbandId && !a.mootId && !a.festivalId && !a.missionary;
    }).sort((a, b) => a.createdAt - b.createdAt);
    for (const c of pending) {
      if (trialIds.length >= 2) break;
      trialIds.push(c.id);
      if (!seen.has(c.accusedId)) {
        seen.add(c.accusedId);
        participants.push({ id: c.accusedId, role: 'accused', caseId: c.id });
      }
    }
    const councilCount = participants.filter(p => p.role !== 'accused').length;
    let ci = 0;
    for (const p of participants) {
      if (p.role === 'accused') {
        const ang = Math.PI * 0.25 + (p.caseId % 3) * 0.7;
        p.slotX = clamp(spot.x + Math.cos(ang) * 1.2, -WORLD_LIMIT, WORLD_LIMIT);
        p.slotZ = clamp(spot.z + Math.sin(ang) * 1.2, -WORLD_LIMIT, WORLD_LIMIT);
      } else {
        const ang = (ci / Math.max(1, councilCount)) * Math.PI * 2 + 0.4;
        p.slotX = clamp(spot.x + Math.cos(ang) * 3.15, -WORLD_LIMIT, WORLD_LIMIT);
        p.slotZ = clamp(spot.z + Math.sin(ang) * 3.15, -WORLD_LIMIT, WORLD_LIMIT);
        ci++;
      }
    }
    const leader = this.pickMootLeader(council);
    const speechQueue = [];
    if (leader) speechQueue.push(leader.id);
    for (const p of council) {
      if (speechQueue.length >= 3) break;
      if (!speechQueue.includes(p.id)) speechQueue.push(p.id);
    }
    const lawId = this.chooseLawProposal();
    const moot = {
      id: ++this.mootSeq, active: true, phase: 'gather', startedAt: this.time,
      phaseStart: this.time, phaseUntil: this.time + 14,
      siteKind: site.kind, siteId: site.id, siteType: site.type, siteName: site.name,
      siteX: site.x, siteZ: site.z, x: spot.x, z: spot.z,
      judgeId: leader ? leader.id : (council[0] ? council[0].id : null),
      speakerId: null, lawId, caseIds: trialIds, currentCaseId: null, caseJudgeId: null,
      participants, councilIds: council.map(p => p.id), speechQueue, speechIndex: 0,
      closedAt: 0,
    };
    for (const p of participants) {
      const a = this.agent(p.id);
      if (!a || a.dead) continue;
      a.mootId = moot.id;
      a.action = 'moot'; a.lastChoice = -1;
      a.target = null; a.targetKey = null; a.targetPoint = null;
      a.working = 0; a.sprinting = false; a.thinkTimer = 999;
    }
    this.moot = moot;
    this.nextMootAt = 0;
    return moot;
  }

  beginMootSpeeches(moot) {
    moot.phase = 'speak';
    const alive = (moot.speechQueue || []).filter(id => {
      const a = this.agent(id);
      return a && !a.dead && a.mootId === moot.id;
    });
    const arrived = alive.filter(id => {
      const p = moot.participants.find(x => x.id === id);
      const a = this.agent(id);
      return !!(p && a && Math.hypot(a.x - p.slotX, a.z - p.slotZ) <= 1.6);
    });
    let queue = arrived.length ? arrived : alive;
    if (!queue.length) {
      queue = moot.participants.map(p => p.id).filter(id => {
        const a = this.agent(id);
        return a && !a.dead && a.mootId === moot.id;
      });
    }
    moot.speechQueue = queue;
    moot.speechIndex = 0;
    moot.speakerId = moot.speechQueue[0] || null;
    moot.phaseUntil = this.time + 2.1;
  }

  startMootCase(moot) {
    moot.currentCaseId = null;
    while (moot.caseIds && moot.caseIds.length) {
      const id = moot.caseIds.shift();
      const c = this.cases.find(x => x.id === id && x.status === 'pending');
      if (!c) continue;
      const accused = this.agent(c.accusedId);
      if (!accused || accused.dead) { this.dropCase(c); continue; }
      moot.currentCaseId = c.id;
      const judge = this.pickCaseJudge(moot, accused);
      moot.caseJudgeId = judge ? judge.id : moot.judgeId;
      moot.speakerId = moot.caseJudgeId;
      moot.phase = 'judge';
      moot.phaseUntil = this.time + 3.0;
      return true;
    }
    moot.phase = 'closing'; moot.speakerId = null; moot.phaseUntil = this.time + 1.3;
    return false;
  }

  resolveMootCase(moot) {
    const c = this.cases.find(x => x.id === moot.currentCaseId && x.status === 'pending');
    moot.currentCaseId = null;
    if (c) {
      const accused = this.agent(c.accusedId);
      if (!accused || accused.dead) this.dropCase(c);
      else {
        const judge = this.agent(moot.caseJudgeId) || this.agent(moot.judgeId);
        this.applyVerdict(c, judge, moot);
      }
    }
    this.startMootCase(moot);
  }

  updateMoot(dt) {
    const moot = this.moot;
    if (!moot || !moot.active) { this.moot = null; return; }
    let councilAlive = 0;
    for (const p of moot.participants) {
      const a = this.agent(p.id);
      if (!a || a.dead) continue;
      if (a.mootId !== moot.id) a.mootId = moot.id;
      if (moot.councilIds.includes(p.id)) councilAlive++;
      const dx = p.slotX - a.x, dz = p.slotZ - a.z, d = Math.hypot(dx, dz);
      if (d > 0.85) {
        this.moveToward(a, p.slotX, p.slotZ, 2.2, dt);
        a.action = 'moot'; a.working = 0.35;
      } else {
        a.moving = false; a.walkSpeed = 0;
        a.action = 'moot'; a.working = 0.45;
        a.facing = Math.atan2(moot.x - a.x, moot.z - a.z);
      }
      a.thinkTimer = 0.5;
    }
    if (councilAlive < 1) { this.endMoot(); return; }
    const now = this.time;
    if (moot.phase === 'gather') {
      const allArrived = moot.participants.every(p => {
        const a = this.agent(p.id);
        return !a || a.dead || Math.hypot(a.x - p.slotX, a.z - p.slotZ) <= 1.2;
      });
      if (allArrived || now >= moot.phaseUntil) this.beginMootSpeeches(moot);
    } else if (moot.phase === 'speak') {
      if (now >= moot.phaseUntil) {
        moot.speechIndex++;
        if (moot.speechIndex < moot.speechQueue.length) {
          moot.speakerId = moot.speechQueue[moot.speechIndex];
          moot.phaseUntil = now + 2.1;
        } else {
          moot.speakerId = null;
          if (moot.lawId && !this.hasLaw(moot.lawId)) this.enactLaw(moot.lawId, moot);
          this.startMootCase(moot);
        }
      }
    } else if (moot.phase === 'judge') {
      if (now >= moot.phaseUntil) this.resolveMootCase(moot);
    } else if (moot.phase === 'closing') {
      if (now >= moot.phaseUntil) this.endMoot();
    }
  }

  updateJustice(dt) {
    void dt;
    if (this.moot) { this.updateMoot(dt); return; }
    if (!this.knows.has('law')) { this.nextMootAt = 0; return; }
    if (this.cases.length) {
      this.cases = this.cases.filter(c => {
        const a = this.agent(c.accusedId);
        return a && !a.dead;
      });
    }
    if (!this.nextMootAt || this.nextMootAt <= 0) this.nextMootAt = this.time + 18 + this.rand() * 10;
    const ready = this.cases.some(c => {
      const a = this.agent(c.accusedId);
      return a && !a.dead && !a.warbandId && !a.mootId && !a.festivalId && !a.missionary;
    });
    if (ready) this.nextMootAt = Math.min(this.nextMootAt, this.time + 5);
    if (this.time >= this.nextMootAt) {
      if (!this.startMoot()) this.nextMootAt = this.time + 7 + this.rand() * 4;
    }
  }

  endMoot() {
    const moot = this.moot;
    if (!moot) return;
    for (const p of moot.participants) {
      const a = this.agent(p.id);
      if (a && a.mootId === moot.id) {
        a.mootId = null;
        a.action = a.dead ? 'dead' : 'idle';
        a.working = 0; a.moving = false; a.walkSpeed = 0;
        a.target = null; a.targetKey = null; a.targetPoint = null;
        a.thinkTimer = 0.15 + this.rand() * 0.35;
      }
    }
    for (const a of this.agents) if (a.mootId === moot.id) a.mootId = null;
    moot.active = false; moot.phase = 'ended'; moot.closedAt = this.time; moot.speakerId = null;
    this.moot = null;
    const pendingCase = this.cases.length > 0;
    const pendingLaw = LAW_ORDER.some(id => !this.hasLaw(id));
    this.nextMootAt = this.time + (pendingCase ? 22 + this.rand() * 8 : pendingLaw ? 40 + this.rand() * 18 : 85 + this.rand() * 35);
  }

  enactLaw(lawId, moot) {
    const law = LAWS[lawId];
    if (!law) return;
    this.laws.add(lawId);
    this.lawHistory.unshift({ id: lawId, name: law.name, time: this.time, day: this.day, year: this.year, siteName: moot.siteName, title: law.title });
    if (this.lawHistory.length > 12) this.lawHistory.length = 12;
    this.justiceStats.lawsPassed++;
    const judge = moot.judgeId ? this.agent(moot.judgeId) : null;
    const judgeName = judge && !judge.dead ? judge.name : 'The moot';
    this.log(law.title, `At ${moot.siteName}, before the chiefs, elders and gathered kin, ${judgeName} proclaims the law of ${law.name}: ${law.summary} ${law.effect}`, 'law', true);
  }

  pickCaseJudge(moot, accused) {
    const council = moot.councilIds || [];
    const ids = [];
    if (this.kingId != null && council.includes(this.kingId)) ids.push(this.kingId);
    for (const id of council) if (!ids.includes(id)) ids.push(id);
    for (const id of ids) {
      const a = this.agent(id);
      if (!a || a.dead || a.id === accused.id) continue;
      if (a.id === this.kingId) return a;
      const cl = this.clanMap[a.clan];
      if (cl && cl.leaderId === a.id) return a;
    }
    for (const id of council) {
      const a = this.agent(id);
      if (a && !a.dead && a.id !== accused.id) return a;
    }
    return null;
  }

  decideVerdict(c, judge, accused) {
    const isBandit = c.kind === 'banditry' || accused.clan === 'outlaw';
    const canPay = this.canAccusedPay(accused, 1.5);
    const cl = this.clanMap[accused.clan];
    const ruler = accused.id === this.kingId || !!(cl && cl.leaderId === accused.id);
    const priors = this.caseHistory.filter(x => x.accusedId === accused.id).length;
    const severity = c.severity || 1;
    const agg = judge ? judge.genome.aggression : 0.5;
    const roll = this.rand();
    if (isBandit) {
      if (this.hasLaw('exile_outlaws') || priors > 0 || agg > 0.58) return 'exile';
      if (canPay) return roll < 0.55 ? 'blood price' : 'fine';
      return agg < 0.4 ? 'fine' : 'exile';
    }
    if (ruler) {
      if (!canPay) return 'fine';
      return severity >= 2 || roll < 0.5 ? 'blood price' : 'fine';
    }
    if (!canPay) return severity >= 2 || agg > 0.55 ? 'exile' : 'fine';
    if (priors > 0 || severity >= 2) return roll < 0.65 ? 'blood price' : 'exile';
    if (agg > 0.62) return roll < 0.55 ? 'blood price' : 'fine';
    return roll < 0.5 ? 'blood price' : roll < 0.75 ? 'fine' : 'exile';
  }

  canAccusedPay(accused, need = 1.5) {
    let total = (accused.inv.food || 0) + (accused.inv.hide || 0) * 1.5;
    if (accused.clan && accused.clan !== 'outlaw') {
      for (const a of this.agents) {
        if (a.dead || a.clan !== accused.clan || a === accused) continue;
        total += Math.max(0, (a.inv.food || 0) - 0.4) + Math.max(0, a.inv.hide || 0) * 1.5;
      }
      const h = this.holdings.find(x => x.ownerClan === accused.clan);
      if (h) total += Math.max(0, h.wealth) * 0.35;
    }
    return total >= need;
  }

  takeFromAccused(accused, cost) {
    const paid = { food: 0, hide: 0, coin: 0 };
    for (const g of ['food', 'hide']) {
      let rem = cost[g] || 0;
      if (rem <= 0) continue;
      const own = Math.min(rem, Math.max(0, accused.inv[g] || 0));
      accused.inv[g] = Math.max(0, (accused.inv[g] || 0) - own);
      paid[g] += own; rem -= own;
      if (rem > 0.01 && accused.clan && accused.clan !== 'outlaw') {
        const allies = this.agents.filter(a => !a.dead && a.clan === accused.clan && a !== accused && (a.inv[g] || 0) > 0.4)
          .sort((a, b) => (b.inv[g] || 0) - (a.inv[g] || 0));
        for (const a of allies) {
          if (rem <= 0.01) break;
          const avail = Math.max(0, (a.inv[g] || 0) - 0.4);
          const t = Math.min(avail, rem);
          a.inv[g] -= t; paid[g] += t; rem -= t;
        }
      }
    }
    const shortF = Math.max(0, (cost.food || 0) - paid.food);
    const shortH = Math.max(0, (cost.hide || 0) - paid.hide);
    if (shortF + shortH > 0.05 && accused.clan && accused.clan !== 'outlaw') {
      const h = this.holdings.find(x => x.ownerClan === accused.clan);
      if (h) {
        const cover = Math.min(Math.max(0, h.wealth), shortF * 1.4 + shortH * 3.0);
        h.wealth = Math.max(0, h.wealth - cover); paid.coin += cover;
      }
    }
    return paid;
  }

  describeGoods(paid) {
    const parts = [];
    if ((paid.food || 0) >= 0.05) parts.push(`${Math.round(paid.food)} grain`);
    if ((paid.hide || 0) >= 0.05) parts.push(`${Math.round(paid.hide)} hide${Math.round(paid.hide) === 1 ? '' : 's'}`);
    if ((paid.coin || 0) >= 0.05) parts.push(`${Math.round(paid.coin)} coin of silver`);
    return parts.length ? parts.join(' and ') : 'what little they carry';
  }

  dropCase(c) {
    const idx = this.cases.indexOf(c);
    if (idx >= 0) this.cases.splice(idx, 1);
    c.status = 'dropped';
  }

  applyVerdict(c, judge, moot) {
    const idx = this.cases.indexOf(c);
    if (idx >= 0) this.cases.splice(idx, 1);
    const accused = this.agent(c.accusedId);
    if (!accused || accused.dead) { c.status = 'dropped'; return; }
    const verdict = this.decideVerdict(c, judge, accused);
    c.verdict = verdict; c.status = 'resolved'; c.resolvedAt = this.time; c.judgeId = judge ? judge.id : null;
    const judgeName = judge && !judge.dead ? judge.name : 'the moot';
    const siteName = moot ? moot.siteName : 'the moot';
    const isBandit = c.kind === 'banditry' || accused.clan === 'outlaw';
    this.justiceStats.casesTried++;
    let title = '', text = '';
    if (verdict === 'fine') {
      const paid = this.takeFromAccused(accused, { food: isBandit ? 2 : 3, hide: 1 });
      if (judge && !judge.dead) { judge.inv.food += paid.food; judge.inv.hide += paid.hide; }
      else this.addTreasury(Math.max(1, (paid.coin || 0) + paid.food * 0.8), 'toll');
      if (paid.coin > 0.05 && judge && !judge.dead) this.addTreasury(paid.coin, 'toll');
      this.justiceStats.fines++;
      title = 'The Moot Imposes a Fine';
      text = `At ${siteName}, ${judgeName} fines ${accused.name} for ${isBandit ? 'banditry' : `the killing of ${c.victimName || 'a rival'}`}. The court takes ${this.describeGoods(paid)}; the matter is settled and ${accused.name} keeps their place in the clan.`;
    } else if (verdict === 'blood price') {
      const paid = this.takeFromAccused(accused, { food: 4, hide: 1 });
      const vclanId = c.victimClan && c.victimClan !== 'outlaw' && this.clanMap[c.victimClan] && this.clanMap[c.victimClan].pop > 0 ? c.victimClan : null;
      if (vclanId) this.giveGoodToClan(vclanId, { food: paid.food, hide: paid.hide });
      else if (judge && !judge.dead) { judge.inv.food += paid.food; judge.inv.hide += paid.hide; }
      if (paid.coin > 0.05) this.addTreasury(paid.coin, 'toll');
      if (accused.clan !== 'outlaw' && vclanId && accused.clan !== vclanId) this.setFeud(accused.clan, vclanId, false);
      this.justiceStats.bloodPrices++;
      title = 'The Moot Sets a Blood Price';
      const vname = vclanId ? this.clanMap[vclanId].name : 'the court';
      text = `At ${siteName}, ${judgeName} sets a blood price for the killing of ${c.victimName || 'the dead'}. ${accused.name} pays ${this.describeGoods(paid)} to the ${vname}; the debt is answered and the feud is laid down.`;
    } else {
      title = 'The Moot Pronounces Exile';
      this.justiceStats.exiles++;
      if (accused.clan === 'outlaw') {
        text = `At ${siteName}, ${judgeName} pronounces exile upon ${accused.name} for ${isBandit ? 'banditry and robbery' : `the killing of ${c.victimName || 'a rival'}`}. Stripped of hearth and kin, the outlaw is driven beyond the valley’s bounds.`;
        this.banishAgent(accused);
      } else {
        for (const h of this.holdings) if (h.lordId === accused.id) { h.lordId = null; h.fealty = 'sworn'; }
        if (accused.clanRole === 'herder') { accused.clanRole = null; accused.herderOf = null; }
        const oldClan = this.clanMap[accused.clan];
        let wasLeader = false;
        if (oldClan && oldClan.leaderId === accused.id) {
          wasLeader = true;
          oldClan.leaderId = null; oldClan.regentId = null; oldClan.heirId = null; oldClan.crisis = null;
        }
        if (this.kingId === accused.id) this.kingId = null;
        accused.clan = 'outlaw'; accused.loyalty = 18; accused.title = ''; accused.outlawT = 0;
        this.endMarriagesWith(accused, 'exile');
        if (wasLeader) this.assignChiefs(true, oldClan.id);
        this.refreshTitles();
        text = `At ${siteName}, ${judgeName} pronounces exile upon ${accused.name} for the killing of ${c.victimName || 'a rival'}. Their name is struck from the ${oldClan ? oldClan.name : 'clan'} rolls; they are driven into the wild as an outlaw.`;
      }
    }
    this.caseHistory.unshift({
      id: c.id, accusedId: c.accusedId, accusedName: accused.name, kind: c.kind, victimName: c.victimName || '',
      verdict, verdictLabel: verdict === 'blood price' ? 'Blood Price' : verdict === 'fine' ? 'Fine' : 'Exile',
      judgeName, title, text, time: this.time, siteName,
    });
    if (this.caseHistory.length > 12) this.caseHistory.length = 12;
    this.log(title, text, 'justice', true);
  }

  banishAgent(agent) {
    if (!agent || agent.dead) return;
    if (agent.warbandId) {
      const wb = this.getWarband(agent.warbandId);
      if (wb) {
        wb.members = wb.members.filter(id => id !== agent.id);
        wb.casualties = (wb.casualties || 0) + 1;
        if (!wb.members.length) this.removeWarband(wb, 'wiped');
      }
      agent.warbandId = null;
    }
    agent.mootId = null;
    for (const h of this.holdings) if (h.lordId === agent.id) { h.lordId = null; h.fealty = 'sworn'; }
    if (agent.clanRole === 'herder') { agent.clanRole = null; agent.herderOf = null; }
    agent.dead = true; agent.exiled = true; agent.deathCause = 'exiled'; agent.health = 0; agent.diedAt = this.time;
    this.endMarriagesWith(agent, 'exile');
    agent.action = 'dead'; agent.title = ''; agent.target = null; agent.targetKey = null; agent.targetPoint = null; agent.moving = false;
    this.refreshTitles();
  }

  lawsReport() {
    const active = LAW_ORDER.filter(id => this.hasLaw(id)).map(id => {
      const law = LAWS[id];
      const rec = this.lawHistory.find(x => x.id === id);
      return { id, name: law.name, short: law.short, effect: law.effect, since: rec ? rec.time : 0, siteName: rec ? rec.siteName : '' };
    });
    const site = this.pickMootSite();
    const moot = this.moot ? {
      active: true, phase: this.moot.phase, x: this.moot.x, z: this.moot.z,
      siteName: this.moot.siteName,
      lawId: this.moot.lawId || null,
      lawName: this.moot.lawId && LAWS[this.moot.lawId] ? LAWS[this.moot.lawId].name : '',
      speakerName: this.moot.speakerId && this.agent(this.moot.speakerId) ? this.agent(this.moot.speakerId).name : '',
      judgeName: this.moot.judgeId && this.agent(this.moot.judgeId) ? this.agent(this.moot.judgeId).name : '',
      attendees: this.moot.participants.length,
      cases: this.moot.caseIds ? this.moot.caseIds.slice() : [],
    } : null;
    const pendingCases = this.cases.map(c => ({
      id: c.id, accusedName: c.accusedName, kind: c.kind,
      kindLabel: c.kind === 'banditry' ? 'Banditry' : 'Feud-killing',
      victimName: c.victimName || '', detail: c.detail || '', age: Math.max(0, this.time - c.createdAt),
    }));
    const recentVerdicts = this.caseHistory.slice(0, 4).map(v => ({ id: v.id, accusedName: v.accusedName, verdict: v.verdict, verdictLabel: v.verdictLabel, judgeName: v.judgeName, victimName: v.victimName, time: v.time }));
    const knowsLaw = this.knows.has('law');
    return {
      knowsLaw, canMoot: !!site, siteName: site ? site.name : null,
      moot, nextMootIn: !knowsLaw ? null : moot ? 0 : Math.max(0, (this.nextMootAt || (this.time + 18)) - this.time),
      laws: active,
      allLaws: LAW_ORDER.map(id => ({ id, name: LAWS[id].name, active: this.hasLaw(id) })),
      pendingCases, recentVerdicts, stats: { ...this.justiceStats },
    };
  }

  // ---------------------------------------------------------------------------
  // Crown Campaign: starting century & ruler, objectives, events & outcome
  // ---------------------------------------------------------------------------

  pickCampaignSpot(clan, type) {
    const radius = STRUCTURES[type]?.radius || 2;
    for (let ring = 0; ring < 14; ring++) {
      const rad = 5.4 + ring * 2.1;
      const slots = 8 + ring * 2;
      for (let i = 0; i < slots; i++) {
        const a = (i / slots) * Math.PI * 2 + ring * 0.41 + (clan.center[0] || 0) * 0.13;
        const x = clan.center[0] + Math.cos(a) * rad, z = clan.center[1] + Math.sin(a) * rad;
        if (Math.hypot(x, z) > WORLD_LIMIT - 2) continue;
        if (isWater(x, z) || heightAt(x, z) < 0.42) continue;
        let ok = true;
        for (const s of this.structures) {
          if (Math.hypot(s.x - x, s.z - z) < radius + (STRUCTURES[s.type]?.radius || 2) + 0.35) { ok = false; break; }
        }
        if (!ok) continue;
        for (const r of this.resources) {
          if (r.kind === 'runestone' && Math.hypot(r.x - x, r.z - z) < radius + 1.5) { ok = false; break; }
          if ((r.kind === 'tree' || r.kind === 'stone' || r.kind === 'iron' || r.kind === 'clay') && Math.hypot(r.x - x, r.z - z) < radius * 0.55) { ok = false; break; }
        }
        if (!ok) continue;
        if (this.monoliths.some(m => Math.hypot(m.x - x, m.z - z) < radius + 2.5)) continue;
        return { x, z };
      }
    }
    return { x: clan.center[0] + 3, z: clan.center[1] + 3 };
  }

  addCampaignStructure(clan, type) {
    const meta = STRUCTURES[type];
    if (!meta) return null;
    const spot = this.pickCampaignSpot(clan, type);
    const seat = (this.holdings || []).find(h => h.kind === 'seat' && Math.hypot(h.x - clan.center[0], h.z - clan.center[1]) < 2);
    const s = {
      id: this.structureId++, type, clan: clan.id, x: spot.x, z: spot.z, y: groundHeight(spot.x, spot.z),
      holdId: seat ? seat.id : null,
      needs: {}, have: {}, built: true, progress: 1, version: 1, createdAt: this.time, workers: new Set(), near: null,
    };
    if (type === 'corral') this.initCorral(s);
    if (type === 'shrine') {
      const targets = this.monoliths.length ? [...this.monoliths, ...this.runestones] : this.runestones;
      let best = null, bd = 20 * 20;
      for (const t of targets) { const d = (t.x - s.x) ** 2 + (t.z - s.z) ** 2; if (d < bd) { bd = d; best = t; } }
      s.near = best;
    }
    this.structures.push(s);
    return s;
  }

  startCampaign(opts = {}) {
    const century = CAMPAIGN_CENTURIES[opts.century] || CAMPAIGN_CENTURIES.dawn;
    let ruler = null;
    const rid = Number(opts.rulerId);
    if (Number.isFinite(rid) && rid > 0) {
      const cand = this.agent(rid);
      if (cand && !cand.dead && cand.age >= 16 && cand.clan !== 'outlaw' && this.clanMap[cand.clan]) ruler = cand;
    }
    if (!ruler && opts.rulerClan && this.clanMap[opts.rulerClan]) {
      const cw = this.clanMap[opts.rulerClan];
      const l = cw.leaderId ? this.agent(cw.leaderId) : null;
      if (l && !l.dead) ruler = l;
    }
    if (!ruler) {
      for (const cl of this.clans) {
        if (cl.id === 'outlaw' || cl.hidden) continue;
        const l = cl.leaderId ? this.agent(cl.leaderId) : null;
        if (l && !l.dead) { ruler = l; break; }
      }
    }
    if (!ruler) return null;

    const campaign = {
      active: true, ended: false, outcome: null, endReason: '',
      century: century.id, centuryName: century.name, startYear: century.year,
      rulerId: ruler.id, rulerClan: ruler.clan, rulerName: ruler.name,
      startedAt: this.time, startEventId: null,
      everCrowned: !!century.crownRuler,
      treasuryGoal: century.treasuryGoal, claimGoal: century.claimGoal,
      rivalClaimsSurvived: 0, claimsSpawned: 0, claims: [], claimSeq: 0, eventSeq: 0,
      nextEventAt: this.time + 26 + this.rand() * 12, nextClaimAt: this.time + 18 + this.rand() * 8,
      events: [], chronicle: [], lastEvent: null, headlessSince: 0,
      endedAt: 0,
    };
    this.campaign = campaign;

    this.yearBase = century.year - 1;
    this.knows = new Set(century.techs);
    this.knowledge.clear();
    this.inventions = new Map();
    this.research = new Map();
    this.callingT = 1.5 + this.rand() * 1.5;
    this.inventionSpreadT = 25 + this.rand() * 20;
    this.masterCheckT = 18 + this.rand() * 14;
    this.masterSeq = 0;
    this.eraInfo(true);
    this.moot = null;
    this.nextMootAt = 0;
    this.laws = new Set();
    this.lawHistory = [];
    this.cases = [];
    this.caseHistory = [];
    this.accusedAt = new Map();
    this.justiceStats = { lawsPassed: 0, casesTried: 0, fines: 0, exiles: 0, bloodPrices: 0, grainShared: 0, warTax: 0 };
    for (const a of this.agents) { if (a.mootId) a.mootId = null; }
    this.religion = { rites: 0, cult: null, holyWars: 0, festivals: 0, conversions: 0 };
    this.festivals = [];
    this.festivalSeq = 0;
    this.missionarySeq = 0;
    this.marriages = [];
    this.marriageSeq = 0;
    this.marriageCheckT = 4 + this.rand() * 4;
    for (const c of this.clans) {
      c.doctrine = null; c.cultName = null; c.festivalSeason = -1; c.nextFestivalAt = 0; c.nextMissionaryAt = 0; c.conversions = 0;
      c.doctrineStressT = 0; c.doctrineBountyT = 0; c.lastDoctrineShift = -999; c.doctrineSignals = null;
    }
    for (const a of this.agents) {
      a.cult = null; a.festivalId = null; a.festivalRole = null; a.missionary = null;
      a.spouseId = null; a.marriageId = null; a.marriedAt = 0; a.widowedAt = 0; a.courtCd = 0;
      a.calling = null; a.callingAt = null; a.callingSince = 0; a.masterMission = null;
    }
    this.treasury = century.treasury;
    this.stock = { ...century.stock };
    this.royalBuildQueue = [];
    this.royalTrainQueue = [];
    this.wars = [];
    this.warSeq = 0;
    this.warMemory = {};
    this.warCheckT = 5 + this.rand() * 3;
    this.computeRoyalCaps();
    for (const type of century.prebuild || []) {
      for (const cl of this.clans) {
        if (cl.id === 'outlaw' || cl.hidden) continue;
        if (!this.hasStructure(cl.id, type, true)) this.addCampaignStructure(cl, type);
      }
    }
    for (const c of this.clans) {
      let pop = 0, food = 0, structs = 0;
      for (const a of this.agents) if (!a.dead && a.clan === c.id) { pop++; food += a.inv.food; }
      for (const s of this.structures) if (s.clan === c.id && s.built) structs++;
      c.pop = pop; c.food = Math.round(food); c.structures = structs;
    }
    const rulerClan = this.clanMap[ruler.clan];
    if (rulerClan && rulerClan.leaderId !== ruler.id) this.installChief(rulerClan, ruler, 'founder', { silent: true });
    if (century.crownRuler) {
      const k = this.kingId ? this.agent(this.kingId) : null;
      if (!k || k.dead) this.installCrown(ruler, 'founder', { from: null, silent: true });
    }
    this.updateCalendar(0);
    this.truceActive = this.isTruceOfYears();
    this.truceEndedLogged = false;
    if (!this.neutralLandmarks) this.setupNeutralFrontier();
    this.ensureHoldingGuards();
    this.assignInitialStonefordGuard();
    this.rebuildSpatialGrids();
    this.refreshTitles();

    if (Array.isArray(opts.legacy) && opts.legacy.length) {
      const last = opts.legacy.slice(0, 3).map(r => `${r.rulerName || 'A nameless ruler'} of ${r.clanName || 'the valley'} (${r.outcome || 'past reign'}, ${r.centuryName || 'older days'})`).join('; ');
      this.log('The Valley Remembers', `Older chronicles survive from past reigns: ${last}.`, 'world');
    }
    campaign.startEventId = this.eventId;
    const startTitle = 'A Reign Begins';
    const startText = `${ruler.name} of the ${rulerClan ? rulerClan.name : 'valley'} begins the chronicle of this reign in ${century.name}, Year ${this.year}. ${century.crownRuler ? 'The High Crown already rests upon their brow — may they keep it.' : 'The High Crown awaits whoever can claim and hold it.'}`;
    this.log(startTitle, startText, 'politics', true);
    campaign.lastEvent = { title: startTitle, text: startText, time: this.time, type: 'politics' };
    campaign.events.unshift(campaign.lastEvent);
    return campaign;
  }

  campaignHoldsCrown() {
    const c = this.campaign;
    if (!c) return false;
    const king = this.kingId ? this.agent(this.kingId) : null;
    return !!(king && !king.dead && king.clan === c.rulerClan);
  }

  campaignHouseAlive() {
    const c = this.campaign;
    if (!c) return false;
    const clan = this.clanMap[c.rulerClan];
    if (!clan || clan.pop <= 0) return false;
    const head = clan.leaderId ? this.agent(clan.leaderId) : null;
    return !!(head && !head.dead);
  }

  campaignHasRealm() {
    const c = this.campaign;
    if (!c) return false;
    if (!this.campaignHouseAlive()) return false;
    return this.campaignHoldsCrown() || this.holdings.some(h => h.ownerClan === c.rulerClan);
  }

  campaignLog(title, text, type = 'politics', important = false) {
    const e = this.log(title, text, type, important);
    const c = this.campaign;
    if (c) {
      const ev = { title, text, time: this.time, type };
      c.lastEvent = ev;
      c.events.unshift(ev);
      if (c.events.length > 6) c.events.length = 6;
    }
    return e;
  }

  campaignObjectiveState() {
    const c = this.campaign;
    if (!c) return [];
    const holdsCrown = this.campaignHoldsCrown();
    const owned = this.holdings.filter(h => h.ownerClan === c.rulerClan).length;
    const united = holdsCrown
      ? this.holdings.filter(h => h.ownerClan === c.rulerClan || (h.charter && h.fealty === 'sworn' && h.lordId)).length
      : owned;
    const treasury = Math.floor(this.treasury || 0);
    const claims = Math.min(c.claimGoal, c.rivalClaimsSurvived || 0);
    const totalHoldings = this.holdings.length || 1;
    return [
      {
        id: 'crown', label: 'Hold the High Crown',
        desc: holdsCrown ? 'Your house wears the High Crown.' : 'Grow strong, build a shrine or keep, and be acclaimed High King.',
        progress: holdsCrown ? 1 : 0, target: 1, done: holdsCrown,
        value: holdsCrown ? 'Crowned' : (this.kingId ? 'Another house rules' : 'Crown vacant'),
      },
      {
        id: 'holdings', label: 'Unite the Holdings',
        desc: 'Own every holding, or as High King bind them by charter and sworn oath.',
        progress: Math.min(totalHoldings, united), target: totalHoldings,
        done: totalHoldings > 0 && united >= totalHoldings, value: `${Math.min(totalHoldings, united)}/${totalHoldings}`,
      },
      {
        id: 'treasury', label: 'Fill the Treasury',
        desc: `Grow the royal treasury to ${c.treasuryGoal} coin.`,
        progress: Math.min(c.treasuryGoal, treasury), target: c.treasuryGoal,
        done: treasury >= c.treasuryGoal, value: `${Math.min(treasury, c.treasuryGoal)}/${c.treasuryGoal}`,
      },
      {
        id: 'claims', label: 'Survive Rival Claims',
        desc: `Outlast ${c.claimGoal} rival claims against your house.`,
        progress: claims, target: c.claimGoal, done: claims >= c.claimGoal, value: `${claims}/${c.claimGoal}`,
      },
    ];
  }

  campaignEnd(outcome, reason) {
    const c = this.campaign;
    if (!c || c.ended) return;
    c.ended = true; c.active = false; c.outcome = outcome; c.endReason = reason; c.endedAt = this.time;
    const title = outcome === 'victory' ? 'Victory: A Crown Secured' : 'Defeat: A House Falls';
    const text = reason + (outcome === 'victory' ? ' The chronicle of this reign is sealed in gold.' : ' The chronicle records the fall of this reign.');
    this.log(title, text, outcome === 'victory' ? 'politics' : 'crisis', true);
    const ev = { title, text, time: this.time, type: outcome === 'victory' ? 'politics' : 'crisis' };
    c.lastEvent = ev;
    c.events.unshift(ev);
    if (c.events.length > 6) c.events.length = 6;
  }

  campaignCheckEnd() {
    const c = this.campaign;
    if (!c || !c.active || c.ended) return;
    const objs = this.campaignObjectiveState();
    if (objs.length && objs.every(o => o.done)) {
      this.campaignEnd('victory', `The house of ${c.rulerName} has held the High Crown, united the holdings, filled the treasury and outlasted every rival claim.`);
      return;
    }
    const clan = this.clanMap[c.rulerClan];
    const head = clan && clan.leaderId ? this.agent(clan.leaderId) : null;
    const livingHead = !!(head && !head.dead);
    const heir = clan && clan.heirId ? this.agent(clan.heirId) : null;
    const regent = clan && clan.regentId ? this.agent(clan.regentId) : null;
    const pendingSuccession = !!(clan && (clan.crisis || (heir && !heir.dead) || (regent && !regent.dead)));
    if (!clan || clan.pop <= 0) {
      this.campaignEnd('defeat', `The house of ${c.rulerName} has no living chief left to rule. Its banner falls in the valley.`);
      return;
    }
    if (!livingHead && !pendingSuccession) {
      c.headlessSince = c.headlessSince || this.time;
      if (this.time - c.headlessSince >= 4) {
        this.campaignEnd('defeat', `The house of ${c.rulerName} has no living chief left to rule. Its banner falls in the valley.`);
        return;
      }
    } else {
      c.headlessSince = 0;
    }
    const holdsCrown = this.campaignHoldsCrown();
    const ownsAny = this.holdings.some(h => h.ownerClan === c.rulerClan);
    if (!holdsCrown && !ownsAny) {
      this.campaignEnd('defeat', `The house of ${c.rulerName} holds neither land nor crown. Its banner has been torn down.`);
      return;
    }
    if (c.everCrowned && this.kingId) {
      const king = this.agent(this.kingId);
      if (king && !king.dead && king.clan !== c.rulerClan) {
        this.campaignEnd('defeat', `The High Crown has passed from the house of ${c.rulerName} to ${king.name} of the ${this.clanMap[king.clan]?.name || 'rival clans'}.`);
      }
    }
  }

  campaignSpawnRivalClaim() {
    const c = this.campaign;
    if (!c || c.ended || c.claims.length) return null;
    const candidates = [];
    for (const h of this.holdings) {
      if (!h.lordId || !h.ownerClan || h.ownerClan === c.rulerClan) continue;
      const lord = this.agent(h.lordId);
      if (!lord || lord.dead || h.fealty === 'rebellious' || h.fealty === 'independent') continue;
      candidates.push({ h, lord });
    }
    let claim = null;
    if (candidates.length) {
      candidates.sort((a, b) => ((b.h.ambition || 0) - (a.h.ambition || 0)) || ((a.h.loyalty || 50) - (b.h.loyalty || 50)));
      const pick = candidates[Math.min(candidates.length - 1, Math.floor(this.rand() * Math.min(3, candidates.length)))];
      const h = pick.h, lord = pick.lord;
      let demand, demandLabel, amount = 0, description;
      if (!h.charter) {
        demand = 'charter'; demandLabel = 'a royal charter';
        description = `${lord.name}, ${this.holdingLordTitle(h, lord)}, demands a royal charter confirming ${h.name} and its title. Their oath hangs on the answer.`;
      } else if ((h.taxRate || 1) > 0.6) {
        demand = 'tax'; demandLabel = 'lighter dues';
        description = `${lord.name} of ${h.name} demands that the Crown lighten the heavy dues on ${h.name}. Their oath hangs on the answer.`;
      } else {
        demand = 'coin'; amount = 22 + Math.floor(this.rand() * 18); demandLabel = `a tribute of ${amount} coin`;
        description = `${lord.name} of ${h.name} demands a tribute of ${amount} coin for continued loyalty. Their oath hangs on the answer.`;
      }
      claim = {
        id: ++c.claimSeq, holdingId: h.id, lordId: lord.id, lordName: lord.name, holdingName: h.name,
        demand, demandLabel, amount, description, createdAt: this.time, deadline: this.time + 42, decideAt: this.time + 10 + this.rand() * 5, isChief: false,
      };
      h.ambition = clamp((h.ambition || 0) + 6, 0, 100);
    } else {
      let rival = null;
      for (const cl of this.clans) {
        if (cl.id === 'outlaw' || cl.hidden || cl.id === c.rulerClan) continue;
        const l = cl.leaderId ? this.agent(cl.leaderId) : null;
        if (l && !l.dead) { rival = { clan: cl, lord: l }; break; }
      }
      if (!rival) return null;
      const amount = 24 + Math.floor(this.rand() * 18);
      claim = {
        id: ++c.claimSeq, holdingId: null, lordId: rival.lord.id, lordName: rival.lord.name, holdingName: rival.clan.name,
        demand: 'coin', demandLabel: `a tribute of ${amount} coin`,
        description: `${rival.lord.name}, chief of the ${rival.clan.name}, disputes your house’s pre-eminence and demands a tribute of ${amount} coin.`,
        createdAt: this.time, deadline: this.time + 42, decideAt: this.time + 10 + this.rand() * 5, isChief: true,
      };
    }
    c.claims.push(claim);
    c.claimsSpawned++;
    this.campaignLog('A Rival Claim Is Pressed', claim.description, 'crisis', true);
    return claim;
  }

  campaignSettleClaim(claim, resolution) {
    const c = this.campaign;
    if (!c) return;
    const idx = c.claims.indexOf(claim);
    if (idx < 0) return;
    c.claims.splice(idx, 1);
    const h = claim.holdingId ? this.holdingById(claim.holdingId) : null;
    const defied = resolution !== 'settled';
    if (h) {
      if (defied) {
        h.loyalty = clamp((h.loyalty || 0) - 16, 0, 100);
        h.ambition = clamp((h.ambition || 0) + 5, 0, 100);
        if (h.fealty === 'sworn') this.setHoldingFealty(h, 'refusing');
      } else {
        h.loyalty = clamp((h.loyalty || 0) + 8, 0, 100);
        h.ambition = clamp((h.ambition || 0) - 4, 0, 100);
      }
    }
    if (this.campaignHasRealm()) c.rivalClaimsSurvived = (c.rivalClaimsSurvived || 0) + 1;
    const title = resolution === 'settled' ? 'A Rival Claim Is Settled' : resolution === 'expired' ? 'A Rival Claim Expires' : 'A Rival Claim Is Defied';
    let text;
    if (resolution === 'settled') text = `${claim.lordName} is answered. The claim over ${claim.holdingName} is laid to rest, and the Crown’s authority is upheld.`;
    else if (resolution === 'expired') text = `${claim.lordName} receives no answer to the claim over ${claim.holdingName}. The lord withholds dues and nurses the grievance — but your house still rules.`;
    else text = `${claim.lordName}’s claim over ${claim.holdingName} is refused. The lord’s oath curdles toward refusal, but the Crown does not yield.`;
    this.campaignLog(title, text, defied ? 'crisis' : 'politics', true);
  }

  campaignAutoAnswerClaim(claim) {
    const c = this.campaign;
    if (!c || !claim) return;
    const h = claim.holdingId ? this.holdingById(claim.holdingId) : null;
    const lord = claim.lordId ? this.agent(claim.lordId) : null;
    let grant = false;
    if (claim.demand === 'charter') {
      grant = !!(h && lord && !lord.dead && h.lordId === lord.id && !h.charter);
    } else if (claim.demand === 'tax') {
      grant = !!(h && lord && !lord.dead && h.lordId === lord.id && (h.taxRate || 1) > 0.6);
    } else if (claim.demand === 'coin') {
      const reserve = 16 + Math.round((c.treasuryGoal || 240) * 0.08);
      grant = (this.treasury || 0) >= claim.amount + reserve;
    }
    if (grant) {
      const res = this.resolveCampaignClaim(claim.id, 'grant');
      if (res && res.ok) return;
    }
    this.campaignSettleClaim(claim, 'defied');
  }

  resolveCampaignClaim(claimId, action) {
    const c = this.campaign;
    if (!c || c.ended) return { ok: false, msg: 'No campaign is active' };
    const claim = c.claims.find(cl => cl.id === Number(claimId));
    if (!claim) return { ok: false, msg: 'That claim is no longer active' };
    if (action === 'defy') {
      this.campaignSettleClaim(claim, 'defied');
      return { ok: true, msg: 'The rival claim is defied' };
    }
    if (action !== 'grant') return { ok: false, msg: 'Unknown answer' };
    const h = claim.holdingId ? this.holdingById(claim.holdingId) : null;
    if (claim.demand === 'charter') {
      if (!h || !h.lordId) return { ok: false, msg: 'The holding has no lord to receive a charter' };
      if (!h.charter) { const res = this.grantHoldingCharter(h.id); if (!res.ok) return res; }
    } else if (claim.demand === 'tax') {
      if (!h || !h.lordId) return { ok: false, msg: 'The holding has no lord' };
      if ((h.taxRate || 1) > 0.6) { const res = this.setHoldingTax(h.id, 0.5); if (!res.ok) return res; }
    } else if (claim.demand === 'coin') {
      if ((this.treasury || 0) < claim.amount) return { ok: false, msg: `Not enough coin — ${claim.amount} needed` };
      this.treasury -= claim.amount;
      if (h) h.loyalty = clamp((h.loyalty || 0) + 8, 0, 100);
    }
    this.campaignSettleClaim(claim, 'settled');
    return { ok: true, msg: 'The rival claim is settled' };
  }

  campaignDynamicEvent() {
    const c = this.campaign;
    if (!c || c.ended) return;
    const pool = ['harvest', 'prospect', 'toll', 'frost', 'ambition'];
    let pick = pool[Math.floor(this.rand() * pool.length)];
    if (pick === 'frost' && (this.stock.grain || 0) < 15) pick = 'harvest';
    c.eventSeq++;
    if (pick === 'harvest') {
      const add = this.addRoyalStock('grain', 7 + this.rand() * 4);
      this.campaignLog('A Bountiful Harvest', `Heavy sheaves fill the royal granaries. ${Math.round(add)} grain passes into the Crown’s store.`, 'world');
      return;
    }
    if (pick === 'prospect') {
      const w = this.addRoyalStock('wood', 5), st = this.addRoyalStock('stone', 4);
      this.campaignLog('The Valley Prospers', `Carpenters and quarrymen bring timber (${Math.round(w)}) and stone (${Math.round(st)}) to the Crown’s yards.`, 'build');
      return;
    }
    if (pick === 'toll') {
      const coin = 7 + this.rand() * 7;
      this.addTreasury(coin, 'toll');
      this.campaignLog('Tolls Fill the Coffers', `Merchants and pack-mules crowd the valley roads. ${Math.round(coin)} coin in tolls reaches the treasury.`, 'trade');
      return;
    }
    if (pick === 'frost') {
      const lost = Math.min(this.stock.grain || 0, 5 + this.rand() * 4);
      this.stock.grain = Math.max(0, (this.stock.grain || 0) - lost);
      this.campaignLog('A Bitter Frost', `A hard frost bites the stores before dawn. ${Math.round(lost)} grain is lost to damp and cold.`, 'weather');
      return;
    }
    if (pick === 'ambition') {
      const holdings = this.holdings.filter(h => h.lordId && h.ownerClan && h.ownerClan !== c.rulerClan);
      if (holdings.length) {
        const h = holdings[Math.floor(this.rand() * holdings.length)];
        const lord = this.agent(h.lordId);
        if (lord) {
          h.ambition = clamp((h.ambition || 0) + 8, 0, 100);
          h.loyalty = clamp((h.loyalty || 0) - 4, 0, 100);
          this.campaignLog('A Rival Lord’s Ambition', `${lord.name} of ${h.name} watches the High Seat with growing ambition. Whispers gather in the hall.`, 'politics');
          return;
        }
      }
      const add = this.addRoyalStock('grain', 6);
      this.campaignLog('A Bountiful Harvest', `Heavy sheaves fill the royal granaries. ${Math.round(add)} grain passes into the Crown’s store.`, 'world');
    }
  }

  updateCampaign(dt) {
    const c = this.campaign;
    if (!c || c.ended) return;
    for (const claim of [...c.claims]) {
      const h = claim.holdingId ? this.holdingById(claim.holdingId) : null;
      const satisfied = h && ((claim.demand === 'charter' && h.charter) || (claim.demand === 'tax' && (h.taxRate || 1) <= 0.6));
      if (satisfied) { this.campaignSettleClaim(claim, 'settled'); continue; }
      if (this.time >= (claim.decideAt ?? claim.deadline)) { this.campaignAutoAnswerClaim(claim); continue; }
      if (this.time >= claim.deadline) this.campaignSettleClaim(claim, 'expired');
    }
    if (c.ended) return;
    if (this.campaignHoldsCrown()) c.everCrowned = true;
    if (this.time >= (c.nextEventAt || 0)) {
      c.nextEventAt = this.time + 38 + this.rand() * 20;
      this.campaignDynamicEvent();
    }
    if (c.ended) return;
    if (this.time >= (c.nextClaimAt || 0)) {
      c.nextClaimAt = this.time + 54 + this.rand() * 24;
      if (!c.claims.length) this.campaignSpawnRivalClaim();
    }
  }

  campaignStatus() {
    const c = this.campaign;
    if (!c) return { active: false, ended: false, objectives: [], claims: [], events: [] };
    const clan = this.clanMap[c.rulerClan];
    const head = clan && clan.leaderId ? this.agent(clan.leaderId) : null;
    const headAlive = head && !head.dead ? head : null;
    const king = this.kingId ? this.agent(this.kingId) : null;
    const objectives = this.campaignObjectiveState();
    const claims = c.claims.map(claim => ({
      id: claim.id, lordName: claim.lordName, holdingName: claim.holdingName,
      demand: claim.demand, demandLabel: claim.demandLabel, amount: claim.amount,
      description: claim.description, auto: true, remaining: Math.max(0, (claim.decideAt ?? claim.deadline) - this.time),
    }));
    return {
      active: !!c.active && !c.ended, ended: !!c.ended, outcome: c.outcome, endReason: c.endReason || '',
      century: c.century, centuryName: c.centuryName, startYear: c.startYear, yearNow: this.year, dayNow: this.day,
      rulerName: c.rulerName, rulerClan: c.rulerClan, rulerClanName: clan ? clan.name : '', rulerClanTint: clan ? clan.tint : '#c9a25c',
      headName: headAlive ? headAlive.name : '', currentRulerName: headAlive ? headAlive.name : c.rulerName,
      headTitle: headAlive ? (headAlive.title || 'Chief') : '',
      kingName: king && !king.dead ? king.name : '',
      kingClanName: king && !king.dead && this.clanMap[king.clan] ? this.clanMap[king.clan].name : '',
      objectives, claims, lastEvent: c.lastEvent || null, events: (c.events || []).slice(0, 4),
      rivalClaimsSurvived: c.rivalClaimsSurvived || 0, claimGoal: c.claimGoal,
      treasury: Math.floor(this.treasury || 0), treasuryGoal: c.treasuryGoal,
      startedAt: c.startedAt, chronicleCount: (c.chronicle || []).length,
    };
  }

  // ---------------------------------------------------------------------------
  // Snapshot data for HUD & inspector
  // ---------------------------------------------------------------------------

  getSummary() {
    const alive = this.agents.filter(a => !a.dead);
    const counts = {};
    for (const a of alive) counts[a.clan] = (counts[a.clan] || 0) + 1;
    const totalFood = alive.reduce((s, a) => s + a.inv.food, 0);
    const avgHunger = alive.length ? alive.reduce((s, a) => s + a.hunger, 0) / alive.length : 0;
    const avgCold = alive.length ? alive.reduce((s, a) => s + a.cold, 0) / alive.length : 0;
    const era = this.eraInfo(true);
    let skills = 0; for (const a of alive) skills += a.discoveries.length;
    return {
      pop: alive.length, counts, totalFood: Math.round(totalFood), avgHunger, avgCold,
      era, weather: this.getWeatherLabel(), weatherState: this.weather,
      day: this.day, year: this.year, time: this.time, hour: this.hour,
      infected: alive.filter(a => a.infection > 0).length,
      births: alive.filter(a => a.parents.length).length,
      techs: this.knows.size, techTotal: TECH_ORDER.length,
      structures: this.structures.filter(s => s.built).length,
      sites: this.structures.filter(s => !s.built).length,
      kingId: this.kingId || null, clanList: this.clans,
      feuds: this.feuds.size, rites: Math.floor(this.religion.rites), cult: this.religion.cult,
    };
  }

  relationLabel(a, b) {
    if (a === b) return 'Kin';
    if (a === 'outlaw' || b === 'outlaw') return 'Outlaw';
    if (this.hasMarriageTie(a, b)) return 'Marriage Alliance';
    if (this.hasTradePact(a, b)) return 'Trade Pact';
    return this.feuds.has([a, b].sort().join('|')) ? 'Feud' : 'Neutral';
  }
}

function dtSafe(v) { return v; }

function tradeGoodsText(goods) {
  const parts = [];
  for (const g of TRADE_GOODS) {
    const qty = goods[g] || 0;
    if (qty < 0.05) continue;
    const rounded = g === 'food' ? Math.round(qty) : Math.round(qty * 10) / 10;
    if (rounded <= 0) continue;
    parts.push(`${rounded} ${TRADE_LABEL[g]}`);
  }
  return parts.join(', ') || 'a light load';
}
