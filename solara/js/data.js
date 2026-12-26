// Solara Commons — a fictional neighbourhood and its residents.
// Everything here is invented for this diorama.

export const ROLES = {
  farmer: {
    label: 'Farmer', plural: 'Farmers', color: '#7d9f4a', soft: '#e5efcf',
    lines: [
      'The tomatoes will be perfect by noon.',
      'Good soil, long shadows, an honest morning.',
      'We saved seed from last summer. It always knows this hill.',
      'The canal is running clear today.',
      'A little more compost and this bed will sing.',
      'Sun on the leaves — you can almost hear it.',
    ],
  },
  worker: {
    label: 'Worker', plural: 'Workers', color: '#d27b46', soft: '#f6e2d2',
    lines: [
      'A hinge, a bolt, a little patience.',
      'If it breaks, it is only waiting to be mended.',
      'The new awning shades the whole workshop.',
      'We build things to last three generations.',
      'Coffee first, then the turbine.',
      'Watch your fingers near the bench.',
    ],
  },
  civilian: {
    label: 'Civilian', plural: 'Civilians', color: '#4c9da2', soft: '#d8eeec',
    lines: [
      'Have you tried the spiced tea at the plaza?',
      'I could sit by this fountain all afternoon.',
      'Everything feels slower here, in a good way.',
      'The kids are building something by the pond again.',
      'I brought a book I have read three times.',
      'The evening bell is my favourite sound.',
    ],
  },
  cop: {
    label: 'Cop', plural: 'Cops', color: '#436b9e', soft: '#d7e2f1',
    lines: [
      'All quiet. The gates are open.',
      'Most of this job is listening.',
      'The night watch is a walk, not a chase.',
      'A lost child by the fountain? We will find them.',
      'Keep the bike lane clear and the day stays kind.',
      'The sunrise was early today. Thought I would say hello.',
    ],
  },
  medic: {
    label: 'Medic', plural: 'Medics', color: '#3fa998', soft: '#d3efea',
    lines: [
      'Bandage, tea, and a good night of sleep.',
      'Sit down. Let me look at that.',
      'The clinic smells of lemongrass today.',
      'Prevention is the quietest medicine.',
      'A scraped knee is a childhood tradition.',
      'Breathe in. Hold. Breathe out.',
    ],
  },
  engineer: {
    label: 'Engineer', plural: 'Engineers', color: '#d6a13b', soft: '#f5ead1',
    lines: [
      'The panels are singing at eighty-six percent.',
      'We have stored enough sun for three cloudy days.',
      'This little battery is the whole neighbourhood in a box.',
      'One more sensor and the array balances itself.',
      'Wind is just solar energy with extra steps.',
      'Look at that curve. That is a healthy grid.',
    ],
  },
  vendor: {
    label: 'Vendor', plural: 'Vendors', color: '#c5697d', soft: '#f4dce3',
    lines: [
      'Fresh from Helios Fields this morning!',
      'The flatbread is warm. Try it.',
      'Heirloom tomatoes — every one a postcard.',
      'Tea? A flower crown? A little of both?',
      'We trade in produce, stories, and exact change.',
      'Last batch of the day. Go on, take two.',
    ],
  },
  kid: {
    label: 'Kid', plural: 'Kids', color: '#a17bc4', soft: '#e9def3',
    lines: [
      'I found a frog! No, wait — that is a leaf.',
      'Race you to the big tree!',
      'Do you think the fountain talks at night?',
      'I built a whole city out of sticks.',
      'Can I have one more minute?',
      'Look how high the little kite goes!',
    ],
  },
};

export const ROLE_ORDER = ['farmer', 'worker', 'civilian', 'cop', 'medic', 'engineer', 'vendor', 'kid'];

export const DISTRICTS = [
  { id: 'fields', name: 'Helios Fields', blurb: 'Terraced market garden and seed nursery.', focus: [4.8, 4.5], tone: '#8fae57',
    detail: 'Nine raised beds rotate wheat, tomatoes, greens, lavender and sunflowers with saved seed and drip irrigation drawn from the canal. The morning harvest is weighed, stacked in crates and sent up the promenade to Heart Plaza.' },
  { id: 'makers', name: 'Maker Row', blurb: 'Community workshop and repair hall.', focus: [13.6, 4.4], tone: '#cc7b4f',
    detail: 'The commons repair shop. Cargo bikes, solar awnings, pumps and lanterns are fixed here, and nothing is retired until it has been taken apart twice. The skylight and living roof keep the bench cool without a single fan.' },
  { id: 'sunwell', name: 'Sunwell Array', blurb: 'Solar garden, wind turbine and neighbourhood battery.', focus: [21.9, 4.0], tone: '#e1ad44',
    detail: 'Twelve sun-tracking panel tables, a slow wind turbine and a stack of salt-safe storage cabinets feed the street circuit. Engineers read the yield from tablets, and the little cyan vents show the battery breathing in daylight.' },
  { id: 'civic', name: 'Civic Hall', blurb: 'Clinic, reading room and town noticeboard.', focus: [4.7, 10.8], tone: '#4ea29d',
    detail: 'The tall teal roof covers two rooms that matter most: a clinic with a green-cross banner, and a quiet reading room above the noticeboard. The clock over the door is wound by hand. Medics keep their satchels stocked here.' },
  { id: 'plaza', name: 'Heart Plaza', blurb: 'Market stalls, fountain and the busiest crossing in Solara.', focus: [13.6, 10.5], tone: '#d6b35f',
    detail: 'Four striped stalls ring the mosaic fountain: produce from Helios Fields, flatbreads, spiced tea and cut flowers. Benches, solar flowers and lilting water catch the sound of every nearby conversation.' },
  { id: 'watch', name: 'Watch House', blurb: 'Neighbourhood watch, lost-property desk and first-aid post.', focus: [21.8, 10.7], tone: '#537ba6',
    detail: 'A friendly civic watch: lost kites, crossed signals and directions home. Its watchtower sends a slow beacon across the rooftops at dusk, and high-vis vests keep the patrols easy to spot in a crowd.' },
  { id: 'seed', name: 'Seed Garden', blurb: 'Glasshouse, compost rows and young orchard.', focus: [4.9, 17.4], tone: '#80a568',
    detail: 'The glasshouse stays warm through the night and opens its vents at sunrise. Beyond it sit herb beds, an orchard of young fruit trees and the compost heaps that feed the fields next door.' },
  { id: 'park', name: 'Canopy Park', blurb: 'Pond, benches and the old willow tree.', focus: [13.7, 17.2], tone: '#5d9d7f',
    detail: 'The old willow shelters the pond, its branches hanging like green curtains over the lily pads and reeds. Stepping stones connect benches, a picnic lawn and the little dock beside the canal.' },
  { id: 'homes', name: 'Lantern Homes', blurb: 'Co-op apartments with balconies, vines and rooftop gardens.', focus: [21.9, 17.4], tone: '#c68b70',
    detail: 'Two co-op blocks share a courtyard: warm plaster, timber balconies, trailing vines, laundry lines and rooftop beds. At night the lamps come on one by one and the windows turn to amber lanterns.' },
];

export const DISTRICT_MAP = Object.fromEntries(DISTRICTS.map(d => [d.id, d]));

const ROSTER = {
  farmer: [
    ['Amara Okafor', 46], ['Tomás Ibarra', 38], ['June Park', 54], ['Idris Bello', 41], ['Sora Tanabe', 29],
    ['Marisol Vega', 51], ['Elif Demir', 35], ['Kito Mwangi', 27], ['Niamh Byrne', 60], ['Ravi Solano', 43],
  ],
  worker: [
    ['Bex Moreno', 32], ['Oskar Lind', 45], ['Thandiwe Ndlovu', 37], ['Mateo Ríos', 26], ['Yuna Cho', 41],
    ['Samir Haddad', 50], ['Lotte Visser', 33], ['Dario Conti', 58], ['Nia Brooks', 24],
  ],
  civilian: [
    ['Aiko Mori', 62], ['Felix Laurent', 28], ['Priya Nair', 39], ['Jonah Reed', 18], ['Zuri Amani', 34], ['Elena Petrova', 47],
    ['Theo Mensah', 22], ['Leila Farouk', 56], ['Milo Jensen', 31], ['Safiya Rahman', 68], ['Hugo Silva', 44], ['Mei Lin', 25],
  ],
  cop: [
    ['Dana Whitfield', 44], ['Kofi Asante', 36], ['Inês Carvalho', 29], ['Bram de Vries', 52], ['Talia Moreno', 33],
  ],
  medic: [
    ['Noor Saleh', 49], ['Emeka Eze', 57], ['Celeste Tran', 30], ['Arun Patel', 40],
  ],
  engineer: [
    ['Lyra Chen', 31], ['Femi Adeyemi', 42], ['Iris Novak', 27], ['Kabir Singh', 38], ['Maren Holt', 55],
  ],
  vendor: [
    ['Rosa Delgado', 53], ['Youssef Mansour', 46], ['Poppy Clarke', 28], ['Jun Watanabe', 36],
  ],
  kid: [
    ['Wren Okafor', 10], ['Sol Ibarra', 11], ['Aya Park', 9], ['Tavi Bello', 12], ['Lumi Tanabe', 8],
  ],
};

const HOME = {
  farmer: ['Helios Fields', 'Seed Garden', 'Seed Garden', 'Helios Fields', 'Lantern Homes', 'Seed Garden', 'Helios Fields', 'Helios Fields', 'Seed Garden', 'Seed Garden'],
  worker: ['Lantern Homes', 'Maker Row', 'Maker Row', 'Maker Row', 'Lantern Homes', 'Lantern Homes', 'Maker Row', 'Maker Row', 'Lantern Homes'],
  civilian: ['Lantern Homes', 'Lantern Homes', 'Lantern Homes', 'Lantern Homes', 'Canopy Park', 'Lantern Homes', 'Lantern Homes', 'Lantern Homes', 'Lantern Homes', 'Lantern Homes', 'Lantern Homes', 'Canopy Park'],
  cop: ['Watch House', 'Watch House', 'Watch House', 'Watch House', 'Watch House'],
  medic: ['Civic Hall', 'Civic Hall', 'Lantern Homes', 'Civic Hall'],
  engineer: ['Sunwell Array', 'Maker Row', 'Sunwell Array', 'Maker Row', 'Sunwell Array'],
  vendor: ['Heart Plaza', 'Heart Plaza', 'Lantern Homes', 'Heart Plaza'],
  kid: ['Lantern Homes', 'Lantern Homes', 'Lantern Homes', 'Lantern Homes', 'Lantern Homes'],
};

const SKINS = ['#f4cba4', '#d89c72', '#b87852', '#956244', '#704a33', '#f8d9be', '#c98c66', '#e6b68f'];
const HAIRS = ['#2b211b', '#523622', '#1d1a19', '#6f4526', '#b1814a', '#d3b380', '#7b7b7e', '#e5ddd0'];

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pick(seed, list) { return list[seed % list.length]; }

function makeLook(role, name) {
  const h = hash(name + role);
  const num = k => (h >>> (k % 24)) & 255;
  const skin = pick(num(0), SKINS);
  const hair = pick(num(4), HAIRS);
  const base = { skin, hair, hat: '#e8cb82', top: '#e0b55e', pants: '#4a5b63', apron: '#4b7860', accent: '#d6a13b', hatType: 'none', accessory: 'none' };
  switch (role) {
    case 'farmer':
      return { ...base, top: pick(num(1), ['#e9c15a', '#dba050', '#d2ae62', '#c78f45']), pants: pick(num(2), ['#466251', '#3d5860', '#5a5d45']), apron: pick(num(3), ['#4b7860', '#385f67', '#5c6d3d']), hat: '#e8cb82', hatType: 'straw', accessory: 'basket' };
    case 'worker':
      return { ...base, top: pick(num(1), ['#5e88a0', '#c96c48', '#778b5d', '#d4a14c']), pants: pick(num(2), ['#3e5163', '#58483a', '#374b58']), apron: pick(num(3), ['#34586d', '#765339', '#3f5e53']), hat: pick(num(5), ['#f0c644', '#e9e4d1', '#e98845']), hatType: 'hard', accessory: 'belt' };
    case 'civilian':
      return { ...base, top: pick(num(1), ['#da7c70', '#618db4', '#e3c66f', '#8b81ba', '#67a18d', '#d796b3', '#c8b28f', '#5b97a0']), pants: pick(num(2), ['#3c5472', '#56616c', '#75604e', '#476a61', '#5c4f6a']), apron: pick(num(3), ['#d6a04a', '#7e9c63', '#af7d55']), hatType: pick(num(3), ['none', 'sun', 'none', 'cap']), hat: pick(num(4), ['#ead8ad', '#a9c5b9', '#dcb37b']), accessory: pick(num(2), ['tote', 'book', 'none', 'scarf']) };
    case 'cop':
      return { ...base, top: '#3d638b', pants: '#243d59', apron: '#f1cf68', accent: '#e9fbff', hat: '#294b70', hatType: 'cap', accessory: 'badge' };
    case 'medic':
      return { ...base, top: '#eef3e4', pants: '#43757b', apron: '#3fa998', accent: '#2d9d90', hatType: 'none', accessory: 'medbag' };
    case 'engineer':
      return { ...base, top: pick(num(1), ['#e2a33d', '#e08d4f', '#cfae52']), pants: '#3c5060', apron: '#496271', accent: '#58dfe6', hat: '#f2e7ce', hatType: 'hard', accessory: 'tablet' };
    case 'vendor':
      return { ...base, top: pick(num(1), ['#f1e1bd', '#e9c7b8', '#d9e5c3']), pants: '#4c4f5a', apron: pick(num(2), ['#b65373', '#3c8685', '#c3863d', '#7b679f']), hatType: pick(num(3), ['wrap', 'sun', 'wrap']), hat: pick(num(4), ['#d88a65', '#e7c77c', '#8dab93']), accessory: 'apron' };
    case 'kid':
      return { ...base, top: pick(num(1), ['#f19d4b', '#58b9c2', '#e87f8e', '#f2d05d', '#95c45d', '#a38ad4']), pants: pick(num(2), ['#456e8b', '#6c5c70', '#3f7a6a', '#845a4b']), hatType: pick(num(3), ['none', 'sun', 'cap']), hat: pick(num(4), ['#f0d37c', '#8fc8c5', '#e9996a']), accessory: 'pack' };
    default: return base;
  }
}

let idCounter = 0;
export const RESIDENTS = [];
for (const role of ROLE_ORDER) {
  ROSTER[role].forEach(([name, age], index) => {
    const meta = ROLES[role];
    RESIDENTS.push({
      id: idCounter++,
      name,
      role,
      age,
      home: HOME[role][index] || 'Lantern Homes',
      quote: meta.lines[index % meta.lines.length],
      look: makeLook(role, name),
      seed: (hash(name) % 10000) / 1000,
    });
  });
}

// ---- Streets and gathering places -----------------------------------------
// Roads run along x = 10, 17.4, 25.4 and y = 7.2, 13.5, 20.2.

const VERTICAL_X = [10, 17.4, 25.4];
const HORIZONTAL_Y = [7.2, 13.5, 20.2];
const X_NODES = [1.4, 2.6, 3.2, 4.0, 4.8, 5.6, 6.4, 6.9, 7.4, 8.2, 10, 11.6, 12.2, 13.4, 13.8, 15.2, 15.4, 17.4, 18.8, 19.8, 20.4, 21.2, 22.0, 22.8, 23.3, 24.2, 25.4, 26.8];
const Y_NODES = [1.2, 3.8, 5.2, 7.2, 8.6, 10.2, 10.4, 12.1, 13.5, 15.6, 16.8, 17.2, 18.8, 20.2, 21.4];

export function buildGraph() {
  const nodes = new Map();
  const add = (x, y) => {
    const key = `${x},${y}`;
    if (!nodes.has(key)) nodes.set(key, { key, x, y, edges: [] });
    return nodes.get(key);
  };
  const link = (a, b) => {
    if (!a.edges.includes(b.key)) a.edges.push(b.key);
    if (!b.edges.includes(a.key)) b.edges.push(a.key);
  };
  const horiz = HORIZONTAL_Y.map(y => X_NODES.map(x => add(x, y)));
  horiz.forEach(row => row.slice(1).forEach((n, i) => link(row[i], n)));
  VERTICAL_X.forEach(x => {
    const ys = [...new Set(Y_NODES.concat(HORIZONTAL_Y))].sort((a, b) => a - b);
    ys.slice(1).forEach((y, i) => link(add(x, ys[i]), add(x, y)));
  });
  return nodes;
}

export const GRAPH = buildGraph();

export function nearestNode(x, y) {
  let best = null, bestD = Infinity;
  for (const n of GRAPH.values()) {
    const d = (n.x - x) ** 2 + (n.y - y) ** 2;
    if (d < bestD) { bestD = d; best = n; }
  }
  return best;
}

export function pathBetween(fromKey, toKey) {
  if (fromKey === toKey) return [GRAPH.get(fromKey)];
  const prev = new Map([[fromKey, null]]);
  const queue = [fromKey];
  for (let head = 0; head < queue.length; head++) {
    const key = queue[head];
    if (key === toKey) break;
    const node = GRAPH.get(key);
    if (!node) continue;
    for (const next of node.edges) {
      if (!prev.has(next)) { prev.set(next, key); queue.push(next); }
    }
  }
  if (!prev.has(toKey)) return [GRAPH.get(fromKey), GRAPH.get(toKey)].filter(Boolean);
  const out = [];
  let cur = toKey;
  while (cur) { out.unshift(GRAPH.get(cur)); cur = prev.get(cur); }
  return out;
}

export const SPOTS = [
  { role: 'farmer', x: 2.6, y: 6.06, anchor: [2.6, 7.2], district: 'fields', task: 'tending the tomato rows', item: 'tomatoes' },
  { role: 'farmer', x: 4.8, y: 6.06, anchor: [4.8, 7.2], district: 'fields', task: 'checking the irrigation lines', item: 'water' },
  { role: 'farmer', x: 6.9, y: 6.06, anchor: [6.9, 7.2], district: 'fields', task: 'harvesting golden wheat', item: 'wheat' },
  { role: 'farmer', x: 8.05, y: 3.2, anchor: [10, 3.8], district: 'fields', task: 'pruning the bean trellises', item: 'beans' },
  { role: 'farmer', x: 3.3, y: 7.2, anchor: [3.2, 7.2], district: 'fields', task: 'turning the compost', item: 'compost' },
  { role: 'farmer', x: 5.6, y: 15.02, anchor: [5.6, 13.5], district: 'seed', task: 'sowing a new bed of greens', item: 'seedlings' },
  { role: 'farmer', x: 7.45, y: 16.2, anchor: [7.4, 13.5], district: 'seed', task: 'inspecting the orchard saplings', item: 'saplings' },
  { role: 'farmer', x: 7.45, y: 18.6, anchor: [7.4, 20.2], district: 'seed', task: 'gathering herbs for the market', item: 'herbs' },
  { role: 'farmer', x: 5.6, y: 18.3, anchor: [5.6, 20.2], district: 'seed', task: 'mulching the raised beds', item: 'mulch' },
  { role: 'farmer', x: 13.4, y: 13.5, anchor: [13.4, 13.5], district: 'plaza', task: 'delivering fresh produce to Heart Plaza', item: 'produce' },
  { role: 'worker', x: 12.2, y: 6.22, anchor: [12.2, 7.2], district: 'makers', task: 'repairing a solar awning', item: 'tools' },
  { role: 'worker', x: 13.8, y: 6.22, anchor: [13.8, 7.2], district: 'makers', task: 'shaping timber at the workbench', item: 'repair' },
  { role: 'worker', x: 15.2, y: 6.22, anchor: [15.2, 7.2], district: 'makers', task: 'welding a cargo-bike frame', item: 'repair' },
  { role: 'worker', x: 11.14, y: 3.8, anchor: [10, 3.8], district: 'makers', task: 'tuning the workshop turbine', item: 'inspection' },
  { role: 'worker', x: 16.42, y: 5.2, anchor: [17.4, 5.2], district: 'makers', task: 'unloading reclaimed parts', item: 'repair' },
  { role: 'worker', x: 20.4, y: 6.2, anchor: [20.4, 7.2], district: 'sunwell', task: 'cleaning the solar mirrors', item: 'repair' },
  { role: 'worker', x: 23.3, y: 6.2, anchor: [23.3, 7.2], district: 'sunwell', task: 'testing a battery module', item: 'inspection' },
  { role: 'worker', x: 24.84, y: 10.4, anchor: [25.4, 10.4], district: 'watch', task: 'oiling the Watch House gates', item: 'repair' },
  { role: 'worker', x: 13.4, y: 20.2, anchor: [13.4, 20.2], district: 'park', task: 'mending the footbridge railing', item: 'repair' },
  { role: 'engineer', x: 19.8, y: 6.2, anchor: [19.8, 7.2], district: 'sunwell', task: 'measuring panel output', item: 'inspection' },
  { role: 'engineer', x: 22.0, y: 6.2, anchor: [22.0, 7.2], district: 'sunwell', task: 'calibrating the grid inverter', item: 'inspection' },
  { role: 'engineer', x: 24.2, y: 6.2, anchor: [24.2, 7.2], district: 'sunwell', task: 'tracking the wind turbine', item: 'inspection' },
  { role: 'engineer', x: 24.95, y: 3.2, anchor: [25.4, 3.8], district: 'sunwell', task: 'balancing the neighbourhood battery', item: 'battery' },
  { role: 'engineer', x: 16.38, y: 4.6, anchor: [17.4, 5.2], district: 'makers', task: 'mapping energy use on a tablet', item: 'tablet' },
  { role: 'medic', x: 4.8, y: 12.65, anchor: [4.8, 13.5], district: 'civic', task: 'checking a neighbour’s bandage', item: 'firstaid' },
  { role: 'medic', x: 6.4, y: 12.65, anchor: [6.4, 13.5], district: 'civic', task: 'restocking the clinic satchel', item: 'firstaid' },
  { role: 'medic', x: 11.05, y: 11.25, anchor: [10, 12.1], district: 'plaza', task: 'running the first-aid cart', item: 'firstaid' },
  { role: 'medic', x: 14.9, y: 13.95, anchor: [13.4, 13.5], district: 'park', task: 'collecting herbal tinctures', item: 'firstaid' },
  { role: 'vendor', x: 11.62, y: 9.94, anchor: [11.6, 7.2], district: 'plaza', task: 'weighing heirloom tomatoes', stall: 'produce', item: 'produce' },
  { role: 'vendor', x: 15.36, y: 9.94, anchor: [15.2, 7.2], district: 'plaza', task: 'wrapping warm flatbreads', stall: 'bakery', item: 'flatbread' },
  { role: 'vendor', x: 15.36, y: 12.58, anchor: [15.2, 13.5], district: 'plaza', task: 'pouring spiced tea', stall: 'tea', item: 'tea' },
  { role: 'vendor', x: 11.62, y: 12.58, anchor: [10, 12.1], district: 'plaza', task: 'arranging flowers for market', stall: 'flowers', item: 'flowers' },
  { role: 'cop', x: 20.4, y: 12.55, anchor: [20.4, 13.5], district: 'watch', task: 'greeting passers-by at the Watch House', item: 'watch' },
  { role: 'cop', x: 22.8, y: 12.55, anchor: [22.8, 13.5], district: 'watch', task: 'checking the neighbourhood log', item: 'watch' },
  { role: 'cop', x: 14.6, y: 10.05, anchor: [13.4, 7.2], district: 'plaza', task: 'keeping an eye on the plaza crossing', item: 'watch' },
  { role: 'cop', x: 7.4, y: 13.5, anchor: [7.4, 13.5], district: 'civic', task: 'checking in with Civic Hall', item: 'watch' },
  { role: 'civilian', x: 12.3, y: 12.18, anchor: [12.2, 13.5], district: 'plaza', task: 'watching the fountain', sit: true },
  { role: 'civilian', x: 15.35, y: 12.05, anchor: [15.4, 13.5], district: 'plaza', task: 'sharing lunch on a bench', sit: true },
  { role: 'civilian', x: 12.1, y: 17.0, anchor: [10, 17.2], district: 'park', task: 'reading beneath the willow', sit: true },
  { role: 'civilian', x: 15.2, y: 18.9, anchor: [17.4, 18.8], district: 'park', task: 'resting beside the pond', sit: true },
  { role: 'civilian', x: 12.4, y: 10.1, anchor: [11.6, 7.2], district: 'plaza', task: 'greeting neighbours by the fountain' },
  { role: 'civilian', x: 14.6, y: 11.15, anchor: [15.2, 13.5], district: 'plaza', task: 'browsing the market stalls' },
  { role: 'civilian', x: 15.95, y: 10.65, anchor: [17.4, 10.2], district: 'plaza', task: 'picking up a repaired lamp' },
  { role: 'civilian', x: 13.1, y: 15.75, anchor: [13.4, 13.5], district: 'park', task: 'picnicking on the lawn' },
  { role: 'civilian', x: 14.7, y: 16.2, anchor: [15.2, 13.5], district: 'park', task: 'sketching the pond' },
  { role: 'kid', x: 14.3, y: 12.0, anchor: [15.2, 13.5], district: 'plaza', task: 'chasing soap bubbles near the fountain' },
  { role: 'kid', x: 12.2, y: 10.7, anchor: [11.6, 7.2], district: 'plaza', task: 'trading shiny marbles' },
  { role: 'kid', x: 12.45, y: 16.35, anchor: [10, 16.8], district: 'park', task: 'racing paper boats on the pond' },
  { role: 'kid', x: 15.4, y: 17.6, anchor: [17.4, 17.2], district: 'park', task: 'hunting for tadpoles by the reeds' },
  { role: 'kid', x: 14.8, y: 19.05, anchor: [17.4, 18.8], district: 'park', task: 'building a fort of fallen branches' },
];

export const benchSpots = SPOTS.filter(s => s.sit).map(s => [s.x, s.y]);
