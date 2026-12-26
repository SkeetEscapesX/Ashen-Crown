// Hand-drawn isometric artwork for Solara Commons.
// All geometry is authored in tile coordinates and projected to screen-space pixels.

export const TW = 32;
export const TH = 16;
export const OX = 1000;
export const OY = 450;
export const GW = 2000;
export const GH = 1000;

export function iso(x, y, z = 0) {
  return { x: (x - y - 3) * TW, y: (x + y - 25) * TH - z };
}

function shadeCache(hex, f) {
  const key = hex + f;
  let v = shadeCache.cache[key];
  if (v) return v;
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.round(((n >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((n >> 8) & 255) * f));
  const b = Math.min(255, Math.round((n & 255) * f));
  v = `rgb(${r},${g},${b})`;
  shadeCache.cache[key] = v;
  return v;
}
shadeCache.cache = {};

export function shade(hex, f) { return shadeCache(hex, f); }

function path(ctx, pts, close = true) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  if (close) ctx.closePath();
}

function fillPoly(ctx, pts, fill, stroke, lw = 1) {
  path(ctx, pts);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke(); }
}

function curvePath(ctx, p) {
  ctx.beginPath();
  ctx.moveTo(p[0].x, p[0].y);
  for (let i = 1; i < p.length; i++) ctx.lineTo(p[i].x, p[i].y);
  ctx.closePath();
}

function rr(ctx, x, y, w, h, r) {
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

function tilePoly(ctx, tiles, fill, stroke, lw = 1, z = 0) {
  fillPoly(ctx, tiles.map(([x, y]) => iso(x, y, z)), fill, stroke, lw);
}

function tileQuad(ctx, x0, y0, x1, y1, fill, stroke, lw = 1, z = 0) {
  fillPoly(ctx, [iso(x0, y0, z), iso(x1, y0, z), iso(x1, y1, z), iso(x0, y1, z)], fill, stroke, lw);
}

function tileCircle(ctx, cx, cy, rx, ry, fill, stroke, lw = 1, z = 0, n = 30) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push(iso(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, z));
  }
  fillPoly(ctx, pts, fill, stroke, lw);
  return pts;
}

function seeded(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Ground cache — the soil cutaway, terraces, roads, beds and water.
// ---------------------------------------------------------------------------

const PLATEAU = [
  [2.2, 0], [24.8, 0], [28, 3], [28, 18], [26, 22], [3.2, 22], [0, 19.5], [0, 3.2],
];
const VISIBLE_RIM = [[28, 3], [28, 18], [26, 22], [3.2, 22], [0, 19.5], [0, 3.2]];

function drawSoil(ctx) {
  const D = 104;
  const topPts = VISIBLE_RIM.map(([x, y]) => iso(x, y, 0));
  const bottomPts = VISIBLE_RIM.map(([x, y]) => iso(x, y, -D));
  const sidePoly = [...topPts, ...[...bottomPts].reverse()];
  const topY = Math.min(...topPts.map(p => p.y));
  const botY = Math.max(...bottomPts.map(p => p.y));
  const g = ctx.createLinearGradient(0, topY, 0, botY);
  g.addColorStop(0, '#b5865c');
  g.addColorStop(0.26, '#8d624c');
  g.addColorStop(0.58, '#5f4c50');
  g.addColorStop(0.84, '#29354b');
  g.addColorStop(1, '#122237');
  path(ctx, sidePoly);
  ctx.fillStyle = g;
  ctx.fill();

  ctx.save();
  path(ctx, sidePoly);
  ctx.clip();
  // strata bands
  for (let k = 0; k < 5; k++) {
    const z = -15 - k * 18;
    const line = VISIBLE_RIM.map(([x, y]) => iso(x, y, z));
    path(ctx, line, false);
    ctx.strokeStyle = k % 2 ? 'rgba(22,25,38,0.28)' : 'rgba(255,222,174,0.16)';
    ctx.lineWidth = k === 0 ? 3.2 : 1.8;
    ctx.stroke();
  }
  // root-like threads and mineral glints
  const rand = seeded(42);
  for (let i = 0; i < 36; i++) {
    const t = rand();
    const x = 3 + t * 22;
    const p = iso(x, 22, 0);
    const len = 14 + rand() * 50;
    ctx.beginPath();
    ctx.moveTo(p.x + (rand() - 0.5) * 8, p.y + 3);
    ctx.quadraticCurveTo(p.x + (rand() - 0.5) * 18, p.y + len * 0.5, p.x + (rand() - 0.5) * 22, p.y + len);
    ctx.strokeStyle = i % 4 === 0 ? 'rgba(126,211,193,0.4)' : 'rgba(51,32,31,0.34)';
    ctx.lineWidth = i % 4 === 0 ? 1.4 : 1.9;
    ctx.stroke();
  }
  // little lit root-cellar windows set into the earth
  const cellars = [[18.6, 21.4, -34], [7.7, 21.8, -48], [24.4, 20.2, -30]];
  cellars.forEach(([x, y, z], i) => {
    const p = iso(x, y, z);
    ctx.fillStyle = 'rgba(255,205,112,0.86)';
    rr(ctx, p.x - 8, p.y - 8, 16, 11, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(28,37,47,0.75)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - 8); ctx.lineTo(p.x, p.y + 3);
    ctx.moveTo(p.x - 8, p.y - 2.5); ctx.lineTo(p.x + 8, p.y - 2.5);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(246,214,158,0.5)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(p.x - 11, p.y + 4); ctx.lineTo(p.x + 11, p.y + 4); ctx.stroke();
    if (i === 1) {
      // waterfall from the canal exit, animated ribbon is added at render time
    }
  });
  ctx.restore();

  // top lip highlight
  path(ctx, topPts, false);
  ctx.strokeStyle = 'rgba(242,219,170,0.82)';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.stroke();
  path(ctx, topPts, false);
  ctx.strokeStyle = 'rgba(255,251,234,0.36)';
  ctx.lineWidth = 1;
  ctx.translate(0, 1.2);
  ctx.stroke();
  ctx.translate(0, -1.2);
}

function drawTop(ctx) {
  const topPts = PLATEAU.map(([x, y]) => iso(x, y, 0));
  const g = ctx.createLinearGradient(-500, -420, 620, 480);
  g.addColorStop(0, '#93b66a');
  g.addColorStop(0.45, '#7da25f');
  g.addColorStop(1, '#5c8a59');
  path(ctx, topPts);
  ctx.fillStyle = g;
  ctx.fill();

  ctx.save();
  path(ctx, topPts);
  ctx.clip();

  // soft sunlight patches
  const sun1 = ctx.createRadialGradient(-240, -180, 20, -240, -180, 420);
  sun1.addColorStop(0, 'rgba(255,241,176,0.27)');
  sun1.addColorStop(1, 'rgba(255,241,176,0)');
  ctx.fillStyle = sun1;
  ctx.fillRect(-860, -460, 1800, 1000);
  const sun2 = ctx.createRadialGradient(560, 160, 20, 560, 160, 340);
  sun2.addColorStop(0, 'rgba(255,225,163,0.16)');
  sun2.addColorStop(1, 'rgba(255,225,163,0)');
  ctx.fillStyle = sun2;
  ctx.fillRect(-860, -460, 1800, 1000);

  // grass stipple
  const rand = seeded(193);
  for (let i = 0; i < 1350; i++) {
    const x = 0.6 + rand() * 26.8;
    const y = 0.6 + rand() * 20.8;
    const p = iso(x, y, 0);
    const light = rand() > 0.52;
    ctx.strokeStyle = light ? 'rgba(198,223,136,0.44)' : 'rgba(46,94,64,0.34)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + (rand() - 0.5) * 2.6, p.y - 1.2 - rand() * 2.2);
    ctx.stroke();
  }

  // flower stipple on the park lawn
  for (let i = 0; i < 90; i++) {
    const x = 10.2 + rand() * 6.2, y = 13.9 + rand() * 5.6;
    if (x > 12.1 && x < 15.2 && y > 16.3 && y < 18.4) continue;
    const p = iso(x, y, 0);
    ctx.fillStyle = ['#fff0c2', '#f4c7bd', '#ecd58f', '#d9c2ec'][Math.floor(rand() * 4)];
    ctx.beginPath(); ctx.arc(p.x, p.y - 1.3, 0.95 + rand() * 0.8, 0, 6.3); ctx.fill();
  }

  drawZones(ctx);
  drawRoads(ctx);
  drawStream(ctx);

  ctx.restore();
}

function drawZones(ctx) {
  // --- Sunwell gravel pad
  tileQuad(ctx, 18.65, 1.2, 24.98, 6.05, '#d7cfb6', 'rgba(128,120,102,0.5)', 1.4);
  for (let i = 19.4; i < 25; i += 0.9) {
    let p = iso(i, 1.4), q = iso(i, 5.9);
    ctx.strokeStyle = 'rgba(130,123,105,0.2)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
  }
  for (let j = 1.8; j < 6; j += 0.8) {
    const p = iso(18.8, j), q = iso(24.8, j);
    ctx.strokeStyle = 'rgba(130,123,105,0.2)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
  }
  // charge strip
  const a = iso(19.2, 6.0), b = iso(24.6, 6.0);
  ctx.strokeStyle = 'rgba(89,205,197,0.65)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(a.x, a.y + 2); ctx.lineTo(b.x, b.y + 2); ctx.stroke();

  // --- Heart Plaza paving
  tileQuad(ctx, 11.0, 8.2, 16.15, 12.8, '#eadcc0', '#c5ad86', 1.4);
  tileQuad(ctx, 11.18, 8.38, 15.97, 12.62, '#f0e4cc', null);
  // subtle tile seams
  ctx.save();
  tilePolyPath(ctx, [[11.1, 8.3], [16.05, 8.3], [16.05, 12.7], [11.1, 12.7]]);
  ctx.clip();
  ctx.strokeStyle = 'rgba(154,130,94,0.18)'; ctx.lineWidth = 1;
  for (let x = 11.5; x < 16; x += 0.65) {
    const p = iso(x, 8.3), q = iso(x, 12.7);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
  }
  for (let y = 8.7; y < 12.7; y += 0.65) {
    const p = iso(11.1, y), q = iso(16.05, y);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
  }
  ctx.restore();
  tileCircle(ctx, 13.58, 10.45, 1.72, 1.72, null, 'rgba(184,147,82,0.5)', 2.2, 0);
  tileCircle(ctx, 13.58, 10.45, 1.5, 1.5, 'rgba(232,212,164,0.35)', 'rgba(63,153,143,0.5)', 1.5, 0);

  // --- Civic apron
  tileQuad(ctx, 1.7, 12.0, 7.8, 13.0, '#e5d9c2', 'rgba(162,143,111,0.45)', 1.2);
  // --- Watch apron
  tileQuad(ctx, 18.45, 11.72, 25.02, 12.82, '#cec8bc', 'rgba(118,123,126,0.45)', 1.2);
  // --- Homes courtyard
  tileQuad(ctx, 19.0, 18.72, 24.7, 19.9, '#dfceb2', 'rgba(165,133,99,0.35)', 1.2);

  // --- Helios Fields crop beds
  drawCropArea(ctx, 1.45, 8.05, 1.5, 5.95, [
    'wheat', 'greens', 'tomato', 'lavender', 'greens', 'sunflower', 'tomato', 'wheat',
  ], 45);
  // narrow footpath through the field
  ctx.setLineDash([4, 4]);
  const fp1 = iso(2.2, 1.5), fp2 = iso(2.2, 5.95);
  ctx.strokeStyle = 'rgba(228,209,171,0.7)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(fp1.x, fp1.y); ctx.lineTo(fp2.x, fp2.y); ctx.stroke();
  ctx.setLineDash([]);

  // --- Seed Garden stepping path & beds (right and lower)
  tileQuad(ctx, 4.92, 14.85, 5.95, 20.05, '#decdaa', 'rgba(137,113,82,0.38)', 1);
  for (let i = 0; i < 7; i++) {
    const p = iso(5.43, 15.1 + i * 0.73, 0.5);
    ctx.fillStyle = 'rgba(247,236,209,0.8)';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, 8, 4, 0, 0, 6.3); ctx.fill();
  }
  drawCropArea(ctx, 6.15, 8.05, 15.15, 19.6, ['greens', 'herbs', 'tomato', 'carrots', 'sunflower', 'greens'], 52);
  drawCropArea(ctx, 1.95, 4.72, 17.7, 19.6, ['herbs', 'greens', 'lavender'], 58);
  // glasshouse pad
  tileQuad(ctx, 1.95, 15.05, 4.75, 17.45, '#dfd2b8', 'rgba(144,125,98,0.4)', 1.2);
  // orchard soil circles at the trees
  [[2.5, 18.7], [4.1, 19.05], [7.2, 19.15]].forEach(([x, y]) => {
    tileCircle(ctx, x, y, 0.36, 0.36, 'rgba(114,82,56,0.45)', null, 1, 0, 16);
  });

  // --- Park stepping stones
  const stones = [[13.4, 13.8], [13.35, 14.55], [13.1, 15.25], [13.4, 15.9], [14.2, 15.6], [15.05, 15.45], [15.8, 16.05], [15.45, 16.85], [15.95, 17.55], [15.85, 18.35], [15.95, 19.15]];
  stones.forEach(([x, y], i) => {
    const p = iso(x, y, 0.2);
    ctx.fillStyle = 'rgba(74,92,72,0.22)';
    ctx.beginPath(); ctx.ellipse(p.x + 1.5, p.y + 1.5, 9.5, 4.3, 0, 0, 6.3); ctx.fill();
    ctx.fillStyle = i % 2 ? '#ded1b8' : '#e8dcc4';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, 8.5, 3.8, -0.15, 0, 6.3); ctx.fill();
  });
}

function tilePolyPath(ctx, tiles) {
  const pts = tiles.map(([x, y]) => iso(x, y, 0));
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

function drawCropArea(ctx, x0, x1, y0, y1, crops, seed) {
  const rand = seeded(seed);
  const rows = [];
  for (let y = y0 + 0.2; y < y1; y += 0.56) rows.push(y);
  rows.forEach((y, rowIndex) => {
    const crop = crops[rowIndex % crops.length];
    const gap = 0.09;
    tileQuad(ctx, x0, y - 0.25, x1, y + 0.25, '#906948', 'rgba(82,57,39,0.42)', 1);
    tileQuad(ctx, x0 + 0.05, y - 0.21, x1 - 0.05, y + 0.17, '#a47a52', null);
    // furrow ridge highlight
    const a = iso(x0 + 0.1, y - 0.2), b = iso(x1 - 0.1, y - 0.2);
    ctx.strokeStyle = 'rgba(226,193,144,0.34)'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    if (crop === 'greens') {
      for (let x = x0 + 0.15; x < x1 - 0.1; x += 0.24) {
        const p = iso(x, y + (rand() - 0.5) * 0.08);
        ctx.fillStyle = rand() > 0.45 ? '#5f9d4d' : '#79b35c';
        ctx.beginPath(); ctx.arc(p.x, p.y - 2.2, 2.4 + rand() * 1.2, 0, 6.3); ctx.fill();
        ctx.fillStyle = 'rgba(190,225,125,0.72)';
        ctx.beginPath(); ctx.arc(p.x - 0.7, p.y - 3.1, 1.35, 0, 6.3); ctx.fill();
      }
    } else if (crop === 'wheat') {
      for (let x = x0 + 0.12; x < x1 - 0.1; x += 0.16) {
        const p = iso(x, y + (rand() - 0.5) * 0.08);
        const h = 6 + rand() * 5;
        ctx.strokeStyle = '#c3a343'; ctx.lineWidth = 1.35;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.quadraticCurveTo(p.x + 1, p.y - h * 0.55, p.x + (rand() - 0.4) * 2.4, p.y - h); ctx.stroke();
        ctx.fillStyle = '#efd56b';
        ctx.beginPath(); ctx.ellipse(p.x + 0.6, p.y - h, 1.45, 2.8, 0.4, 0, 6.3); ctx.fill();
      }
    } else if (crop === 'tomato') {
      for (let x = x0 + 0.16; x < x1 - 0.1; x += 0.27) {
        const p = iso(x, y + (rand() - 0.5) * 0.06);
        ctx.strokeStyle = '#637b45'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - 9); ctx.stroke();
        ctx.fillStyle = '#5c9b55';
        ctx.beginPath(); ctx.ellipse(p.x - 2, p.y - 5, 2.7, 2, -0.5, 0, 6.3); ctx.fill();
        ctx.beginPath(); ctx.ellipse(p.x + 2, p.y - 6.5, 2.8, 2, 0.4, 0, 6.3); ctx.fill();
        ctx.fillStyle = rand() > 0.45 ? '#e85b4f' : '#f18a4d';
        ctx.beginPath(); ctx.arc(p.x - 1.5, p.y - 7, 1.7, 0, 6.3); ctx.fill();
        ctx.beginPath(); ctx.arc(p.x + 2.1, p.y - 4.2, 1.6, 0, 6.3); ctx.fill();
      }
    } else if (crop === 'lavender') {
      for (let x = x0 + 0.12; x < x1 - 0.1; x += 0.19) {
        const p = iso(x, y + (rand() - 0.5) * 0.07);
        const h = 6 + rand() * 4;
        ctx.strokeStyle = '#6c9b63'; ctx.lineWidth = 1.25;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + (rand() - 0.5) * 2, p.y - h); ctx.stroke();
        ctx.fillStyle = rand() > 0.4 ? '#9e84cf' : '#b699e2';
        for (let k = 0; k < 3; k++) {
          ctx.beginPath(); ctx.arc(p.x + (rand() - 0.5) * 1.8, p.y - h + k * 1.8, 1.45, 0, 6.3); ctx.fill();
        }
      }
    } else if (crop === 'sunflower') {
      for (let x = x0 + 0.22; x < x1 - 0.15; x += 0.42) {
        const p = iso(x, y + (rand() - 0.5) * 0.07);
        const h = 13 + rand() * 6;
        ctx.strokeStyle = '#5f8f50'; ctx.lineWidth = 1.7;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.quadraticCurveTo(p.x - 1.5, p.y - h * 0.5, p.x, p.y - h); ctx.stroke();
        ctx.fillStyle = '#5f9b57';
        ctx.beginPath(); ctx.ellipse(p.x - 2.6, p.y - h * 0.45, 3.2, 1.8, -0.45, 0, 6.3); ctx.fill();
        ctx.fillStyle = '#f5cc4c';
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * 6.3;
          ctx.beginPath(); ctx.ellipse(p.x + Math.cos(a) * 3.7, p.y - h + Math.sin(a) * 2.6, 2.2, 1.3, a, 0, 6.3); ctx.fill();
        }
        ctx.fillStyle = '#674a2d'; ctx.beginPath(); ctx.arc(p.x, p.y - h, 2.25, 0, 6.3); ctx.fill();
      }
    } else if (crop === 'carrots') {
      for (let x = x0 + 0.11; x < x1 - 0.1; x += 0.18) {
        const p = iso(x, y + (rand() - 0.5) * 0.06);
        ctx.strokeStyle = rand() > 0.5 ? '#4e985c' : '#6caf63'; ctx.lineWidth = 1.4;
        for (let k = -1; k <= 1; k++) {
          ctx.beginPath(); ctx.moveTo(p.x, p.y - 1.5); ctx.quadraticCurveTo(p.x + k * 2, p.y - 4, p.x + k * 3.4, p.y - 7 - rand() * 2); ctx.stroke();
        }
        ctx.fillStyle = '#e58747'; ctx.beginPath(); ctx.ellipse(p.x, p.y - 0.8, 1.7, 1.1, 0, 0, 6.3); ctx.fill();
      }
    } else { // herbs
      for (let x = x0 + 0.12; x < x1 - 0.1; x += 0.22) {
        const p = iso(x, y + (rand() - 0.5) * 0.08);
        ctx.fillStyle = rand() > 0.5 ? '#4e9561' : '#72ae63';
        ctx.beginPath(); ctx.arc(p.x - 1.4, p.y - 2.2, 1.8, 0, 6.3); ctx.fill();
        ctx.beginPath(); ctx.arc(p.x + 1.2, p.y - 3.1, 2, 0, 6.3); ctx.fill();
        ctx.fillStyle = 'rgba(224,236,160,0.68)';
        ctx.beginPath(); ctx.arc(p.x - 0.4, p.y - 3.8, 1.1, 0, 6.3); ctx.fill();
      }
    }
  });
}

function drawRoads(ctx) {
  const VX = [10, 17.4, 25.4];
  const HY = [7.2, 13.5, 20.2];
  const lane = (x0, y0, x1, y1, border, inner) => {
    tileQuad(ctx, x0, y0, x1, y1, '#b59e79', null, 1, 0.3);
    tileQuad(ctx, x0 + 0.05, y0 + 0.05, x1 - 0.05, y1 - 0.05, '#f1e6cd', null, 1, 0.5);
  };
  // vertical promenades
  VX.forEach(x => {
    const w = x === 25.4 ? 0.95 : 1.0;
    lane(x - w, 0.9, x + w, 21.5);
    // green bike lane
    const p = iso(x - w + 0.18, 0.9, 0.7), q = iso(x - w + 0.18, 21.5, 0.7);
    ctx.strokeStyle = 'rgba(78,155,133,0.65)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    // centre dashes
    const a = iso(x, 1.2, 0.7), b = iso(x, 21.3, 0.7);
    ctx.setLineDash([5, 7]);
    ctx.strokeStyle = 'rgba(183,155,103,0.58)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.setLineDash([]);
  });
  // horizontal promenades
  HY.forEach(y => {
    const w = 0.82;
    lane(0.9, y - w, 27.2, y + w);
    const p = iso(0.9, y - w + 0.15, 0.7), q = iso(27.2, y - w + 0.15, 0.7);
    ctx.strokeStyle = 'rgba(78,155,133,0.65)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    const a = iso(1.15, y, 0.7), b = iso(27.1, y, 0.7);
    ctx.setLineDash([5, 7]);
    ctx.strokeStyle = 'rgba(183,155,103,0.58)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.setLineDash([]);
    // little circular crossing markers at intersections
    VX.forEach(x => {
      const c = iso(x, y, 0.8);
      ctx.fillStyle = 'rgba(244,235,211,0.82)';
      ctx.beginPath(); ctx.ellipse(c.x, c.y, 12, 6, 0, 0, 6.3); ctx.fill();
      ctx.strokeStyle = 'rgba(176,151,105,0.5)'; ctx.lineWidth = 1.2;
      ctx.stroke();
    });
  });
  // curved corner markers at the outer corners
  const corners = [[10, 20.2], [17.4, 20.2], [25.4, 20.2]];
  corners.forEach(([x, y]) => {
    const c = iso(x, y, 0.85);
    ctx.strokeStyle = 'rgba(255,250,233,0.7)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(c.x, c.y, 14, 7, 0, 0, 6.3); ctx.stroke();
  });
}

function drawStream(ctx) {
  const pts = [[8.62, 1.1], [8.62, 3.6], [8.46, 6.2], [8.6, 9.0], [8.68, 12.2], [8.58, 15.6], [8.46, 18.8], [8.62, 22.0]];
  const w = 0.25;
  const left = pts.map(([x, y]) => iso(x - w, y, 0.7));
  const right = pts.map(([x, y]) => iso(x + w, y, 0.7));
  fillPoly(ctx, [...left, ...[...right].reverse()], '#c2d6a5', null);
  const il = pts.map(([x, y]) => iso(x - w * 0.66, y, 0.8));
  const ir = pts.map(([x, y]) => iso(x + w * 0.66, y, 0.8));
  fillPoly(ctx, [...il, ...[...ir].reverse()], '#4f9fae', null);
  const center = pts.map(([x, y]) => iso(x, y, 0.9));
  path(ctx, center, false);
  ctx.strokeStyle = 'rgba(191,242,235,0.56)'; ctx.lineWidth = 1.3; ctx.stroke();
  ctx.setLineDash([3, 8]);
  ctx.strokeStyle = 'rgba(243,255,248,0.72)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(center[0].x, center[0].y); ctx.lineTo(center[center.length - 1].x, center[center.length - 1].y); ctx.stroke();
  ctx.setLineDash([]);

  // pond in Canopy Park
  const cx = 13.62, cy = 17.35;
  tileCircle(ctx, cx, cy, 1.85, 1.52, '#bdd39c', 'rgba(77,117,77,0.5)', 1.6, 0.5);
  tileCircle(ctx, cx, cy, 1.65, 1.34, '#4e9eac', 'rgba(60,128,142,0.63)', 1.4, 0.7);
  tileCircle(ctx, cx - 0.35, cy - 0.3, 1.12, 0.85, '#73bdc2', null, 1, 0.8);
  // lily pads & reeds
  [[12.7, 17.1], [14.2, 16.9], [13.3, 17.95], [14.55, 17.85], [12.2, 18.0]].forEach(([x, y], i) => {
    const p = iso(x, y, 0.9);
    ctx.fillStyle = i % 2 ? '#6d9f5a' : '#88b669';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, 5.4, 2.6, 0.2, 0.3, 6.0); ctx.lineTo(p.x, p.y); ctx.fill();
    if (i % 2 === 0) {
      ctx.fillStyle = '#f5d3cb'; ctx.beginPath(); ctx.arc(p.x - 1.4, p.y - 1, 1.7, 0, 6.3); ctx.fill();
    }
  });
  [[11.8, 16.9], [11.92, 17.4], [15.3, 18.05], [15.1, 18.2]].forEach(([x, y], i) => {
    const p = iso(x, y, 0);
    ctx.strokeStyle = i % 2 ? '#7f9f5b' : '#668c55'; ctx.lineWidth = 1.5;
    for (let k = 0; k < 3; k++) {
      ctx.beginPath(); ctx.moveTo(p.x + k * 1.7, p.y);
      ctx.quadraticCurveTo(p.x + k * 1.7 + (k - 1), p.y - 8, p.x + k * 2.6 + (k - 1) * 2, p.y - 14); ctx.stroke();
    }
    ctx.fillStyle = '#b99368';
    ctx.beginPath(); ctx.ellipse(p.x + 2.4, p.y - 14, 1.8, 4.2, 0.2, 0, 6.3); ctx.fill();
  });

  // tiny canal side dock
  tileQuad(ctx, 8.95, 15.2, 9.3, 16.7, '#c89a66', 'rgba(86,58,36,0.5)', 1, 1.2);
}

export function buildGround(scale = 1.5) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(GW * scale);
  c.height = Math.ceil(GH * scale);
  const ctx = c.getContext('2d');
  ctx.scale(scale, scale);
  ctx.translate(OX, OY);
  // soft cloud shadow below the floating commons
  ctx.save();
  ctx.fillStyle = 'rgba(11,35,50,0.22)';
  ctx.beginPath(); ctx.ellipse(30, 505, 600, 70, 0, 0, 6.3); ctx.fill();
  ctx.restore();
  drawSoil(ctx);
  drawTop(ctx);
  return { canvas: c, x: -OX, y: -OY, w: GW, h: GH };
}

// keep the brain/point-cloud module from importing this private helper
export { seeded, rr, fillPoly };

// ---------------------------------------------------------------------------
// Isometric boxes, windows and architectural details
// ---------------------------------------------------------------------------

function box(ctx, x0, y0, x1, y1, z0, z1, pal, stroke) {
  // front face (along x at y = y1)
  fillPoly(ctx, [iso(x0, y1, z0), iso(x1, y1, z0), iso(x1, y1, z1), iso(x0, y1, z1)], pal.front, stroke, 1);
  // side face (along y at x = x1)
  fillPoly(ctx, [iso(x1, y1, z0), iso(x1, y0, z0), iso(x1, y0, z1), iso(x1, y1, z1)], pal.side, stroke, 1);
  if (pal.top) {
    fillPoly(ctx, [iso(x0, y0, z1), iso(x1, y0, z1), iso(x1, y1, z1), iso(x0, y1, z1)], pal.top, stroke, 1);
  }
}

function frontQuad(ctx, xa, xb, y, z0, z1, fill, stroke, lw = 1) {
  fillPoly(ctx, [iso(xa, y, z0), iso(xb, y, z0), iso(xb, y, z1), iso(xa, y, z1)], fill, stroke, lw);
}

function sideQuad(ctx, x, ya, yb, z0, z1, fill, stroke, lw = 1) {
  fillPoly(ctx, [iso(x, ya, z0), iso(x, yb, z0), iso(x, yb, z1), iso(x, ya, z1)], fill, stroke, lw);
}

function awning(ctx, xa, xb, y, zTop, zLow, out, colors, stripe = 0.26) {
  // sloping canopy projecting toward the viewer
  const n = Math.max(3, Math.round((xb - xa) / stripe));
  for (let i = 0; i < n; i++) {
    const ax = xa + ((xb - xa) * i) / n;
    const bx = xa + ((xb - xa) * (i + 1)) / n;
    const fill = colors[i % colors.length];
    fillPoly(ctx, [iso(ax, y, zTop), iso(bx, y, zTop), iso(bx, y + out, zLow), iso(ax, y + out, zLow)], fill, 'rgba(70,45,40,0.25)', 0.7);
  }
  // scalloped valance
  const count = Math.round((xb - xa) * 5);
  for (let i = 0; i < count; i++) {
    const ax = xa + ((xb - xa) * i) / count;
    const bx = xa + ((xb - xa) * (i + 1)) / count;
    const mid = iso((ax + bx) / 2, y + out, zLow - 2);
    const p0 = iso(ax, y + out, zLow), p1 = iso(bx, y + out, zLow);
    fillPoly(ctx, [p0, p1, mid], colors[i % colors.length], 'rgba(70,45,40,0.3)', 0.5);
  }
}

function textOnFace(ctx, text, x, y, z, slope, size, color, weight = 700) {
  const p = iso(x, y, z);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.transform(1, slope, 0, 1, 0, 0);
  ctx.font = `${weight} ${size}px "Trebuchet MS", "Avenir Next", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function windowFront(ctx, xa, xb, y, z0, z1, frame, night, lit, env, glowColor = '#ffd68a') {
  const litNow = night > 0.25 && lit;
  const glass = litNow ? '#ffce74' : '#72b5b8';
  const glassLow = litNow ? '#f09c4f' : '#4d8d9d';
  const g = ctx.createLinearGradient(0, iso(xa, y, z1).y, 0, iso(xa, y, z0).y);
  g.addColorStop(0, glass);
  g.addColorStop(1, glassLow);
  frontQuad(ctx, xa, xb, y, z0, z1, g, frame, 1.4);
  // glint + mullion
  const p = iso(xa, y, z1), q = iso(xb, y, z1), r = iso(xb, y, z0);
  ctx.strokeStyle = 'rgba(230,250,240,0.55)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(p.x + 3, p.y + 3); ctx.lineTo(q.x - 4, q.y + 3); ctx.stroke();
  const midX = (xa + xb) / 2, m1 = iso(midX, y, z0), m2 = iso(midX, y, z1);
  ctx.strokeStyle = shade(frame, 0.85); ctx.lineWidth = 1.1;
  ctx.beginPath(); ctx.moveTo(m1.x, m1.y); ctx.lineTo(m2.x, m2.y); ctx.stroke();
  if (litNow && env.lights) {
    const c = iso((xa + xb) / 2, y, (z0 + z1) / 2);
    env.lights.push({ x: c.x, y: c.y, r: Math.max(22, (xb - xa) * 28), color: glowColor, strength: 0.5 });
  }
}

function windowSide(ctx, x, ya, yb, z0, z1, frame, night, lit, env, glowColor = '#ffd68a') {
  const litNow = night > 0.25 && lit;
  const glass = litNow ? '#f7c46e' : '#5596a3';
  const glassLow = litNow ? '#db914d' : '#3d7586';
  const g = ctx.createLinearGradient(0, iso(x, ya, z1).y, 0, iso(x, ya, z0).y);
  g.addColorStop(0, glass); g.addColorStop(1, glassLow);
  sideQuad(ctx, x, ya, yb, z0, z1, g, frame, 1.2);
  const midY = (ya + yb) / 2;
  ctx.strokeStyle = shade(frame, 0.82); ctx.lineWidth = 1.1;
  const a = iso(x, midY, z0), b = iso(x, midY, z1);
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  if (litNow && env.lights) {
    const c = iso(x, midY, (z0 + z1) / 2);
    env.lights.push({ x: c.x, y: c.y, r: 20, color: glowColor, strength: 0.35 });
  }
}

function doorFront(ctx, xa, xb, y, z0, z1, frame, fill, arch = true) {
  const pts = [iso(xa, y, z0), iso(xb, y, z0), iso(xb, y, z1 - (xb - xa) * 10), iso((xa + xb) / 2, y, z1), iso(xa, y, z1 - (xb - xa) * 10)];
  if (!arch) pts.splice(3, 1, iso(xb, y, z1), iso(xa, y, z1));
  fillPoly(ctx, pts, fill, frame, 1.8);
  // inset warm panel
  const ix0 = xa + (xb - xa) * 0.18, ix1 = xb - (xb - xa) * 0.18;
  fillPoly(ctx, [iso(ix0, y, z0 + 1.5), iso(ix1, y, z0 + 1.5), iso(ix1, y, z1 - (xb - xa) * 10 - 1.5), iso((xa + xb) / 2, y, z1 - 2.5), iso(ix0, y, z1 - (xb - xa) * 10 - 1.5)], 'rgba(255,220,150,0.45)', shade(frame, 0.8), 1);
  const mid = iso((xa + xb) / 2, y, z0 + 2);
  ctx.fillStyle = '#f3d58e';
  ctx.beginPath(); ctx.arc(mid.x + 1.4, mid.y - 6, 1.2, 0, 6.3); ctx.fill();
  return iso((xa + xb) / 2, y, (z0 + z1) / 2);
}

function roofGarden(ctx, x0, y0, x1, y1, z, seed, palette = ['#8fbd68', '#6d9f56', '#b4cc79']) {
  const rand = seeded(seed);
  for (let i = 0; i < 14; i++) {
    const x = x0 + rand() * (x1 - x0), y = y0 + rand() * (y1 - y0);
    const p = iso(x, y, z + 1);
    ctx.fillStyle = palette[i % palette.length];
    const r = 2.3 + rand() * 2.8;
    ctx.beginPath(); ctx.ellipse(p.x, p.y - r * 0.45, r * 1.65, r, 0, 0, 6.3); ctx.fill();
    ctx.fillStyle = 'rgba(235,233,136,0.5)';
    ctx.beginPath(); ctx.ellipse(p.x - r * 0.4, p.y - r * 0.85, r * 0.85, r * 0.55, 0, 0, 6.3); ctx.fill();
  }
}

function roofPanel(ctx, x0, y0, x1, y1, z) {
  // a tilted solar panel sitting on a roof
  const a = iso(x0, y0, z + 3), b = iso(x1, y0, z + 7), c = iso(x1, y1, z + 1), d = iso(x0, y1, z);
  fillPoly(ctx, [a, b, c, d], '#264c75', '#dfe9e8', 1.2);
  ctx.strokeStyle = 'rgba(190,222,235,0.55)'; ctx.lineWidth = 0.8;
  for (let k = 1; k < 4; k++) {
    const u = k / 4;
    const p = { x: a.x + (d.x - a.x) * u, y: a.y + (d.y - a.y) * u };
    const q = { x: b.x + (c.x - b.x) * u, y: b.y + (c.y - b.y) * u };
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
  }
  for (let k = 1; k < 3; k++) {
    const u = k / 3;
    const p = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
    const q = { x: d.x + (c.x - d.x) * u, y: d.y + (c.y - d.y) * u };
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
  }
}

function castShadow(ctx, x0, y0, x1, y1, dx = -0.55, dy = 0.38) {
  const pts = [iso(x0, y0, 0), iso(x1, y0, 0), iso(x1 + dx, y1 + dy, 0), iso(x0 + dx, y1 + dy, 0)];
  fillPoly(ctx, pts, 'rgba(24,45,50,0.17)', null);
}

function cylinder(ctx, x, y, z0, z1, r, light, mid, dark) {
  const p0 = iso(x, y, z0), p1 = iso(x, y, z1);
  const rx = r * 24, ry = r * 12;
  ctx.fillStyle = dark;
  ctx.beginPath(); ctx.ellipse(p0.x, p0.y, rx, ry, 0, 0, Math.PI); ctx.lineTo(p1.x - rx, p1.y); ctx.ellipse(p1.x, p1.y, rx, ry, 0, Math.PI, 0, true); ctx.closePath(); ctx.fill();
  const g = ctx.createLinearGradient(p0.x - rx, 0, p0.x + rx, 0);
  g.addColorStop(0, mid); g.addColorStop(0.35, light); g.addColorStop(1, mid);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(p0.x, p0.y, rx, ry, 0, 0, Math.PI); ctx.lineTo(p1.x - rx, p1.y); ctx.lineTo(p1.x + rx, p1.y); ctx.closePath(); ctx.fill();
  ctx.fillStyle = light;
  ctx.beginPath(); ctx.ellipse(p1.x, p1.y, rx, ry, 0, 0, 6.3); ctx.fill();
  ctx.strokeStyle = 'rgba(254,248,230,0.62)'; ctx.lineWidth = 1;
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Buildings
// ---------------------------------------------------------------------------

const FRAME = '#f6ecd7';

function drawWorkshop(ctx, b, t, env) {
  castShadow(ctx, b.x0, b.y0, b.x1, b.y1, -0.7, 0.42);
  const front = '#d38a63', side = '#ab6247', top = '#6c9e5f', trim = '#f3e4c7';
  box(ctx, b.x0, b.y0, b.x1, b.y1, 0, 44, { front, side, top });
  // plinth
  box(ctx, b.x0 - 0.05, b.y0 - 0.05, b.x1 + 0.05, b.y1 + 0.05, 0, 5, { front: '#b39575', side: '#8d755b', top: null });
  // timber framing on the side face
  ctx.strokeStyle = 'rgba(95,58,41,0.6)'; ctx.lineWidth = 2;
  [16, 30].forEach(z => {
    const p = iso(b.x1, b.y0, z), q = iso(b.x1, b.y1, z);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
  });
  // roof slab (living roof)
  box(ctx, b.x0 - 0.12, b.y0 - 0.12, b.x1 + 0.12, b.y1 + 0.12, 44, 48, { front: '#486b4d', side: '#3c5e45', top: '#7ca868' });
  roofGarden(ctx, b.x0 + 0.1, b.y0 + 0.1, b.x0 + 1.65, b.y1 - 0.1, 48, 41);
  roofPanel(ctx, b.x0 + 2.15, b.y0 + 0.25, b.x0 + 3.95, b.y1 - 0.15, 48);
  // skylight strip on the roof
  fillPoly(ctx, [iso(b.x0 + 4.08, b.y0 + 0.45, 49), iso(b.x0 + 4.08, b.y1 - 0.28, 49), iso(b.x0 + 4.42, b.y1 - 0.28, 49), iso(b.x0 + 4.42, b.y0 + 0.45, 49)], 'rgba(152,226,217,0.85)', '#f4ead6', 1.2);
  // roof water tank
  cylinder(ctx, b.x0 + 3.8, b.y0 + 0.85, 48, 59, 0.28, '#f0e3c9', '#caa884', '#8a6d52');
  cylinder(ctx, b.x0 + 3.1, b.y0 + 0.75, 48, 54, 0.19, '#92c9c2', '#5f9e99', '#3f7473');
  // workshop door, garage opening and awning
  const door = doorFront(ctx, 13.78, 14.72, b.y1, 0, 25, trim, '#394c50', false);
  awning(ctx, 13.55, 14.95, b.y1, 31, 27, 0.42, ['#f2e4c8', '#d37b50']);
  // warm interior glow behind garage door
  frontQuad(ctx, 13.92, 14.58, b.y1 - 0.01, 6, 23, 'rgba(249,202,112,0.52)', null);
  env.lights.push({ x: door.x, y: door.y, r: 44, color: '#ffca78', strength: 0.5, indoor: true });
  // front windows
  windowFront(ctx, b.x0 + 0.45, b.x0 + 1.35, b.y1, 17, 31, trim, env.night, true, env);
  windowFront(ctx, b.x1 - 1.5, b.x1 - 0.48, b.y1, 15, 30, trim, env.night, true, env);
  // sign board
  frontQuad(ctx, 12.35, 14.15, b.y1, 35, 41, '#3f5555', '#f1e2c6', 1.2);
  textOnFace(ctx, 'MAKER ROW', 13.25, b.y1, 37.8, 0.5, 5.6, '#f6ead1');
  // side windows
  windowSide(ctx, b.x1, b.y0 + 0.55, b.y0 + 1.5, 15, 30, trim, env.night, true, env);
  windowSide(ctx, b.x1, b.y0 + 2.0, b.y0 + 2.95, 15, 30, trim, env.night, true, env);
  // exterior bench + crates
  box(ctx, b.x0 - 0.35, b.y0 + 1.4, b.x0 + 0.1, b.y0 + 2.3, 0, 9, { front: '#a8764d', side: '#875c3a', top: '#d9b98d' });
  // little chimney steam
  for (let k = 0; k < 3; k++) {
    const f = ((t * 12 + k * 13) % 38) / 38;
    const base = iso(b.x0 + 3.8, b.y0 + 0.85, 60 + f * 24);
    ctx.fillStyle = `rgba(242,247,238,${0.25 * (1 - f)})`;
    ctx.beginPath(); ctx.arc(base.x + Math.sin(t * 1.4 + k) * 4, base.y, 3 + f * 6, 0, 6.3); ctx.fill();
  }
}

function drawCivic(ctx, b, t, env) {
  castShadow(ctx, b.x0, b.y0, b.x1, b.y1, -0.65, 0.4);
  const front = '#f2e6cc', side = '#d6c3a0', top = '#4f9790', trim = '#fff7e6';
  box(ctx, b.x0 - 0.06, b.y0 - 0.06, b.x1 + 0.06, b.y1 + 0.06, 0, 7, { front: '#c5b393', side: '#9d8b71', top: null });
  box(ctx, b.x0, b.y0, b.x1, b.y1, 7, 43, { front, side, top: null });
  // eave line
  frontQuad(ctx, b.x0, b.x1, b.y1, 39, 43, '#e8d9bd', '#bea988', 1.1);
  // roof slab
  box(ctx, b.x0 - 0.18, b.y0 - 0.18, b.x1 + 0.18, b.y1 + 0.18, 43, 47, { front: '#3f827c', side: '#336d6b', top: '#69ada0' });
  // roof ridges
  ctx.strokeStyle = 'rgba(218,237,220,0.35)'; ctx.lineWidth = 1.1;
  for (let x = b.x0 + 0.35; x < b.x1; x += 0.55) {
    const p = iso(x, b.y0 - 0.15, 47.1), q = iso(x, b.y1 + 0.15, 47.1);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
  }
  roofGarden(ctx, b.x0 + 0.2, b.y0 + 0.25, b.x0 + 2.0, b.y1 - 0.25, 47, 66, ['#9cc577', '#73a860', '#b9d58d']);
  roofPanel(ctx, b.x0 + 2.35, b.y0 + 0.35, b.x0 + 4.55, b.y1 - 0.35, 47);
  // cupola / clock
  box(ctx, b.x0 + 2.05, b.y0 + 0.6, b.x0 + 3.35, b.y0 + 1.85, 47, 56, { front: '#f0e4cb', side: '#d2bf9e', top: '#4d9088' });
  const clock = iso(b.x0 + 2.7, b.y0 + 1.85, 51.5);
  ctx.fillStyle = '#fff2c2'; ctx.beginPath(); ctx.arc(clock.x, clock.y, 4.5, 0, 6.3); ctx.fill();
  ctx.strokeStyle = '#765d44'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(clock.x, clock.y); ctx.lineTo(clock.x + 2.2, clock.y - 1.8);
  ctx.moveTo(clock.x, clock.y); ctx.lineTo(clock.x - 1.2, clock.y - 2.6); ctx.stroke();
  // flag pole
  const flagBase = iso(b.x0 + 4.95, b.y0 + 0.55, 47);
  ctx.strokeStyle = '#7e8f8b'; ctx.lineWidth = 1.7;
  ctx.beginPath(); ctx.moveTo(flagBase.x, flagBase.y); ctx.lineTo(flagBase.x, flagBase.y - 32); ctx.stroke();
  const wave = Math.sin(t * 2.4) * 1.8;
  ctx.fillStyle = '#50a59b';
  ctx.beginPath(); ctx.moveTo(flagBase.x, flagBase.y - 31);
  ctx.quadraticCurveTo(flagBase.x + 8, flagBase.y - 33 + wave, flagBase.x + 17, flagBase.y - 29 + wave);
  ctx.lineTo(flagBase.x + 15, flagBase.y - 24 + wave);
  ctx.quadraticCurveTo(flagBase.x + 8, flagBase.y - 27, flagBase.x, flagBase.y - 25);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f2c866';
  ctx.beginPath(); ctx.arc(flagBase.x + 7, flagBase.y - 28.5, 2.5, 0, 6.3); ctx.fill();
  // tall front windows and doors
  const midDoor = doorFront(ctx, 4.24, 5.02, b.y1, 7, 29, trim, '#45615e', true);
  awning(ctx, 4.05, 5.2, b.y1, 33, 30, 0.34, ['#4f9a91', '#f8edd7']);
  env.lights.push({ x: midDoor.x, y: midDoor.y, r: 46, color: '#ffd68a', strength: 0.6, indoor: true });
  windowFront(ctx, b.x0 + 0.5, b.x0 + 1.15, b.y1, 13, 32, trim, env.night, true, env);
  windowFront(ctx, b.x0 + 1.45, b.x0 + 2.1, b.y1, 13, 32, trim, env.night, false, env);
  windowFront(ctx, b.x1 - 1.55, b.x1 - 0.9, b.y1, 13, 32, trim, env.night, true, env);
  windowFront(ctx, b.x1 - 0.55, b.x1 - 0.05, b.y1, 18, 30, trim, env.night, false, env);
  // side windows
  windowSide(ctx, b.x1, b.y0 + 0.6, b.y0 + 1.35, 13, 32, trim, env.night, true, env);
  windowSide(ctx, b.x1, b.y0 + 1.75, b.y0 + 2.5, 13, 32, trim, env.night, true, env);
  // sign and sun seal
  frontQuad(ctx, 2.45, 6.85, b.y1, 36, 42, '#4b6561', '#f7ebd3', 1.2);
  textOnFace(ctx, 'CIVIC HALL', 4.65, b.y1, 38.4, 0.5, 6.2, '#f6ead4');
  const seal = iso(4.65, b.y1, 33.7);
  ctx.fillStyle = '#f0c55e'; ctx.beginPath(); ctx.arc(seal.x, seal.y, 4.3, 0, 6.3); ctx.fill();
  ctx.fillStyle = '#b57d35'; ctx.beginPath(); ctx.arc(seal.x, seal.y, 1.8, 0, 6.3); ctx.fill();
  // clinic cross banner
  frontQuad(ctx, 2.15, 2.95, b.y1, 17, 25, 'rgba(231,246,235,0.92)', '#72a999', 1.1);
  const cp = iso(2.55, b.y1, 21);
  ctx.fillStyle = '#2d9d90';
  ctx.fillRect(cp.x - 4.3, cp.y - 1.2, 8.6, 2.5); ctx.fillRect(cp.x - 1.2, cp.y - 4.3, 2.5, 8.6);
  // steps
  box(ctx, 4.0, b.y1 + 0.05, 5.25, b.y1 + 0.37, 0, 3.1, { front: '#d0bea0', side: '#ad997e', top: '#efe3cb' });
  box(ctx, 3.85, b.y1 + 0.02, 5.4, b.y1 + 0.56, 0, 1.5, { front: '#c4b295', side: '#a18e74', top: '#e5d8c1' });
  // roof shrubs on second tier
  box(ctx, b.x0 - 0.35, b.y1 - 0.4, b.x0 + 0.02, b.y1 + 0.22, 0, 17, { front: '#a38c6e', side: '#7e6b54', top: '#d0bca0' });
}

function drawWatch(ctx, b, t, env) {
  castShadow(ctx, b.x0, b.y0, b.x1, b.y1, -0.65, 0.42);
  const front = '#7395a0', side = '#507686', top = '#6fa361', trim = '#f2e8cd';
  box(ctx, b.x0 - 0.05, b.y0 - 0.05, b.x1 + 0.05, b.y1 + 0.05, 0, 6, { front: '#a79f91', side: '#80796f', top: null });
  box(ctx, b.x0, b.y0, b.x1, b.y1, 6, 37, { front, side, top: null });
  frontQuad(ctx, b.x0, b.x1, b.y1, 33, 37, '#88aab2', '#d9d5c7', 1);
  box(ctx, b.x0 - 0.16, b.y0 - 0.16, b.x1 + 0.16, b.y1 + 0.16, 37, 41, { front: '#31566a', side: '#274658', top: '#6fa264' });
  roofGarden(ctx, b.x0 + 2.1, b.y0 + 0.2, b.x1 - 0.2, b.y1 - 0.2, 41, 83, ['#8fbd6b', '#6ba05a', '#bfd57c']);
  roofPanel(ctx, b.x0 + 3.2, b.y0 + 0.3, b.x0 + 4.65, b.y1 - 0.3, 41);
  // watch tower
  box(ctx, b.x0 + 0.28, b.y0 + 0.2, b.x0 + 1.82, b.y0 + 1.6, 41, 59, { front: '#e7d8ba', side: '#c8b593', top: '#3c6572' });
  windowFront(ctx, b.x0 + 0.55, b.x0 + 1.15, b.y0 + 1.6, 48, 55, '#f4ead0', env.night, true, env);
  windowSide(ctx, b.x0 + 1.82, b.y0 + 0.55, b.y0 + 1.25, 48, 55, '#f4ead0', env.night, true, env);
  box(ctx, b.x0 + 0.14, b.y0 + 0.06, b.x0 + 1.96, b.y0 + 1.76, 59, 63, { front: '#31566a', side: '#254758', top: '#6fa163' });
  // beacon with slowly turning star
  const beacon = iso(b.x0 + 1.05, b.y0 + 0.9, 67);
  ctx.strokeStyle = '#476675'; ctx.lineWidth = 1.6;
  const bm = iso(b.x0 + 1.05, b.y0 + 0.9, 63);
  ctx.beginPath(); ctx.moveTo(bm.x, bm.y); ctx.lineTo(beacon.x, beacon.y); ctx.stroke();
  const glow = 0.55 + 0.35 * Math.sin(t * 2.2);
  ctx.fillStyle = `rgba(255,230,146,${0.62 + glow * 0.3})`;
  ctx.beginPath(); ctx.moveTo(beacon.x, beacon.y - 4.6); ctx.lineTo(beacon.x + 4.2, beacon.y); ctx.lineTo(beacon.x, beacon.y + 4.6); ctx.lineTo(beacon.x - 4.2, beacon.y); ctx.closePath(); ctx.fill();
  env.lights.push({ x: beacon.x, y: beacon.y, r: 48, color: '#ffe5a0', strength: 0.5 + glow * 0.3, indoor: true, beacon: true });
  // awning / entrance
  const door = doorFront(ctx, 21.05, 22.12, b.y1, 6, 26, trim, '#314d5d', true);
  awning(ctx, 20.78, 22.38, b.y1, 31, 27, 0.42, ['#f1c85c', '#f5ead4']);
  env.lights.push({ x: door.x, y: door.y, r: 43, color: '#ffd58a', strength: 0.55, indoor: true });
  windowFront(ctx, 19.15, 20.35, b.y1, 15, 29, trim, env.night, true, env);
  windowFront(ctx, 22.75, 23.95, b.y1, 15, 29, trim, env.night, true, env);
  windowFront(ctx, 24.05, 24.42, b.y1, 16, 28, trim, env.night, false, env);
  // side windows
  windowSide(ctx, b.x1, b.y0 + 0.45, b.y0 + 1.25, 16, 29, trim, env.night, true, env);
  windowSide(ctx, b.x1, b.y0 + 1.65, b.y0 + 2.4, 16, 29, trim, env.night, true, env);
  // sign
  frontQuad(ctx, 19.85, 23.25, b.y1, 31.8, 37, '#27475c', '#f2e4c5', 1.2);
  textOnFace(ctx, 'WATCH HOUSE', 21.55, b.y1, 34.2, 0.5, 5.7, '#f6e8ce');
  // high-vis stripe over awning line
  const stripeA = iso(b.x0 + 0.1, b.y1, 36.2), stripeB = iso(b.x0 + 0.9, b.y1, 36.2);
  ctx.strokeStyle = 'rgba(246,216,103,0.9)'; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(stripeA.x, stripeA.y); ctx.lineTo(stripeB.x, stripeB.y); ctx.stroke();
  // wall lanterns
  [[20.55, 27.5], [22.62, 27.5]].forEach(([x, z]) => {
    const p = iso(x, b.y1 + 0.13, z);
    ctx.strokeStyle = '#3b4f5e'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(p.x, p.y - 4); ctx.lineTo(p.x, p.y); ctx.stroke();
    ctx.fillStyle = '#ffe29a'; ctx.beginPath(); ctx.arc(p.x, p.y + 1.4, 2.5, 0, 6.3); ctx.fill();
    env.lights.push({ x: p.x, y: p.y + 1.4, r: 28, color: '#ffd88a', strength: 0.6 });
  });
}

function drawGreenhouse(ctx, b, t, env) {
  castShadow(ctx, b.x0, b.y0, b.x1, b.y1, -0.45, 0.35);
  const trim = '#f9f2e1';
  box(ctx, b.x0, b.y0, b.x1, b.y1, 0, 9, { front: '#eadbc0', side: '#cdb99b', top: null });
  // plants visible through the glass
  for (let i = 0; i < 11; i++) {
    const x = b.x0 + 0.28 + (i % 4) * 0.62, y = b.y0 + 0.4 + Math.floor(i / 4) * 0.62;
    const p = iso(x, y, 11);
    ctx.strokeStyle = '#538552'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(p.x, p.y + 8); ctx.lineTo(p.x, p.y - 2); ctx.stroke();
    ctx.fillStyle = i % 2 ? '#6da861' : '#84ba68';
    ctx.beginPath(); ctx.ellipse(p.x - 2.8, p.y - 1, 3.1, 2.2, -0.4, 0, 6.3); ctx.fill();
    ctx.beginPath(); ctx.ellipse(p.x + 2.8, p.y - 3, 3.1, 2.2, 0.4, 0, 6.3); ctx.fill();
    if (i % 4 === 0) { ctx.fillStyle = '#ef8e55'; ctx.beginPath(); ctx.arc(p.x + 0.7, p.y - 5, 1.9, 0, 6.3); ctx.fill(); }
  }
  // glass walls
  const glassFront = ctx.createLinearGradient(0, iso(b.x0, b.y1, 32).y, 0, iso(b.x0, b.y1, 9).y);
  glassFront.addColorStop(0, 'rgba(174,232,217,0.76)'); glassFront.addColorStop(1, 'rgba(93,171,169,0.6)');
  frontQuad(ctx, b.x0, b.x1, b.y1, 9, 30, glassFront, trim, 1.8);
  sideQuad(ctx, b.x1, b.y0, b.y1, 9, 30, 'rgba(87,157,167,0.64)', trim, 1.8);
  // mullions front
  const bays = 6;
  for (let i = 1; i < bays; i++) {
    const x = b.x0 + ((b.x1 - b.x0) * i) / bays;
    const p = iso(x, b.y1, 9), q = iso(x, b.y1, 30);
    ctx.strokeStyle = 'rgba(245,239,224,0.9)'; ctx.lineWidth = 1.35;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
  }
  const barA = iso(b.x0, b.y1, 21), barB = iso(b.x1, b.y1, 21);
  ctx.strokeStyle = 'rgba(245,239,224,0.78)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(barA.x, barA.y); ctx.lineTo(barB.x, barB.y); ctx.stroke();
  // mullions side
  for (let i = 1; i < 4; i++) {
    const y = b.y0 + ((b.y1 - b.y0) * i) / 4;
    const p = iso(b.x1, y, 9), q = iso(b.x1, y, 30);
    ctx.strokeStyle = 'rgba(233,239,228,0.82)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
  }
  // gabled glass roof, ridge along y
  const xm = (b.x0 + b.x1) / 2, zEave = 30, zRidge = 41;
  const ridge = [iso(xm, b.y0 - 0.08, zRidge), iso(xm, b.y1 + 0.08, zRidge)];
  const eR = [iso(b.x1 + 0.08, b.y1 + 0.08, zEave), iso(b.x1 + 0.08, b.y0 - 0.08, zEave)];
  const eL = [iso(b.x0 - 0.08, b.y1 + 0.08, zEave), iso(b.x0 - 0.08, b.y0 - 0.08, zEave)];
  // visible right roof slope
  fillPoly(ctx, [ridge[1], ridge[0], eR[1], eR[0]], 'rgba(155,225,212,0.5)', trim, 1.7);
  // front gable
  fillPoly(ctx, [eL[0], eR[0], ridge[1]], 'rgba(132,205,204,0.6)', trim, 1.8);
  // rib lines on roof
  for (let i = 1; i < 5; i++) {
    const f = i / 5;
    const a = { x: ridge[1].x + (eR[0].x - ridge[1].x) * f, y: ridge[1].y + (eR[0].y - ridge[1].y) * f };
    const bb = { x: ridge[0].x + (eR[1].x - ridge[0].x) * f, y: ridge[0].y + (eR[1].y - ridge[0].y) * f };
    ctx.strokeStyle = 'rgba(246,244,228,0.55)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(bb.x, bb.y); ctx.stroke();
  }
  // ridge cap
  ctx.strokeStyle = trim; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(ridge[0].x, ridge[0].y); ctx.lineTo(ridge[1].x, ridge[1].y); ctx.stroke();
  // glass glint
  ctx.strokeStyle = 'rgba(255,255,255,0.78)'; ctx.lineWidth = 1.5;
  const g1 = iso(b.x0 + 0.45, b.y1, 26), g2 = iso(b.x0 + 0.95, b.y1, 13);
  ctx.beginPath(); ctx.moveTo(g1.x, g1.y); ctx.lineTo(g2.x, g2.y); ctx.stroke();
  // hanging plant baskets
  for (let i = 0; i < 2; i++) {
    const p = iso(b.x0 + 0.45 + i * 1.5, b.y1 + 0.08, 24);
    ctx.strokeStyle = '#6e9f5e'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.bezierCurveTo(p.x - 4, p.y + 6, p.x - 1, p.y + 12, p.x + 2, p.y + 9); ctx.stroke();
    ctx.fillStyle = '#7fb164'; ctx.beginPath(); ctx.arc(p.x - 2, p.y + 2, 2.7, 0, 6.3); ctx.fill();
  }
  // base sign
  frontQuad(ctx, 2.55, 4.15, b.y1, 2.2, 7, '#486d5e', '#f3e9d0', 1.1);
  textOnFace(ctx, 'SEED HOUSE', 3.35, b.y1, 4.5, 0.5, 4.3, '#f5ecd7');
  // door frame
  const door = doorFront(ctx, 2.95, 3.72, b.y1, 0, 14, trim, '#4d7676', true);
  env.lights.push({ x: door.x, y: door.y, r: 24, color: '#f3f0b5', strength: 0.3 });
}

function drawHomeA(ctx, b, t, env) {
  castShadow(ctx, b.x0, b.y0, b.x1, b.y1, -0.68, 0.46);
  const front = '#f0ddbd', side = '#d0b693', top = '#78a55d', trim = '#fbf2df';
  box(ctx, b.x0 - 0.06, b.y0 - 0.06, b.x1 + 0.06, b.y1 + 0.06, 0, 6, { front: '#b8a68c', side: '#8e7e6b', top: null });
  box(ctx, b.x0, b.y0, b.x1, b.y1, 6, 58, { front, side, top: null });
  box(ctx, b.x0 - 0.14, b.y0 - 0.14, b.x1 + 0.14, b.y1 + 0.14, 58, 62, { front: '#597c59', side: '#476750', top: '#7ea964' });
  roofGarden(ctx, b.x0 + 0.15, b.y0 + 0.2, b.x0 + 1.25, b.y1 - 0.2, 62, 102, ['#8fbd6b', '#6da35e', '#b7d17e']);
  roofPanel(ctx, b.x0 + 1.5, b.y0 + 0.35, b.x0 + 2.15, b.y1 - 0.25, 62);
  // front windows, 2 columns x 3 floors
  const cols = [b.x0 + 0.28, b.x0 + 1.24];
  [13, 27, 41].forEach((z, row) => {
    cols.forEach((x, i) => windowFront(ctx, x, x + 0.62, b.y1, z, z + 9.5, trim, env.night, (row + i) % 2 === 0 || row === 1, env));
  });
  // front balconies (top floors), with trailing vines
  [36, 50].forEach((z, i) => {
    const y = b.y1 + 0.32;
    fillPoly(ctx, [iso(b.x0 + 0.1, b.y1, z), iso(b.x1 - 0.1, b.y1, z), iso(b.x1 - 0.1, y, z - 1.8), iso(b.x0 + 0.1, y, z - 1.8)], '#c2a888', '#89715a', 1);
    for (let x = b.x0 + 0.18; x < b.x1 - 0.12; x += 0.22) {
      const p = iso(x, y, z - 1.8), q = iso(x, y, z + 4);
      ctx.strokeStyle = 'rgba(65,88,74,0.8)'; ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    }
    const top = iso(b.x0 + 0.18, y, z + 4.1), end = iso(b.x1 - 0.14, y, z + 4.1);
    ctx.strokeStyle = '#4e6f59'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(end.x, end.y); ctx.stroke();
    for (let k = 0; k < 3; k++) {
      const p = iso(b.x0 + 0.35 + k * 0.48, y, z + 1.6);
      const sw = Math.sin(t * 1.2 + k + i) * 1.2;
      ctx.strokeStyle = '#5c9157'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.quadraticCurveTo(p.x + 3 + sw, p.y + 6, p.x + sw, p.y + 13); ctx.stroke();
      ctx.fillStyle = k % 2 ? '#8fbd68' : '#d89a6d';
      ctx.beginPath(); ctx.arc(p.x + sw * 0.6, p.y + 8, 1.8, 0, 6.3); ctx.fill();
    }
  });
  // side windows
  [13, 27, 41].forEach((z, row) => {
    windowSide(ctx, b.x1, b.y0 + 0.35, b.y0 + 0.9, z, z + 9.5, trim, env.night, row !== 1, env);
    windowSide(ctx, b.x1, b.y0 + 1.25, b.y0 + 1.8, z, z + 9.5, trim, env.night, row === 1, env);
  });
  // side balconies
  [22, 36, 50].forEach((z, i) => {
    const x = b.x1 + 0.32;
    fillPoly(ctx, [iso(b.x1, b.y0 + 0.2, z), iso(b.x1, b.y1 - 0.2, z), iso(x, b.y1 - 0.2, z - 1.8), iso(x, b.y0 + 0.2, z - 1.8)], '#b79d80', '#82705a', 1);
    for (let y = b.y0 + 0.25; y < b.y1 - 0.2; y += 0.24) {
      const p = iso(x, y, z - 1.8), q = iso(x, y, z + 3.8);
      ctx.strokeStyle = 'rgba(62,82,72,0.75)'; ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    }
    const a = iso(x, b.y0 + 0.22, z + 4), c = iso(x, b.y1 - 0.22, z + 4);
    ctx.strokeStyle = '#506e59'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.stroke();
    if (i === 1) {
      ctx.fillStyle = '#9bc177';
      for (let k = 0; k < 3; k++) {
        const p = iso(x + 0.02, b.y0 + 0.45 + k * 0.52, z + 2);
        ctx.beginPath(); ctx.arc(p.x, p.y, 2.3, 0, 6.3); ctx.fill();
      }
    }
  });
  // entrance
  const door = doorFront(ctx, b.x0 + 0.83, b.x0 + 1.42, b.y1, 6, 18, trim, '#6b5c4a', true);
  awning(ctx, b.x0 + 0.64, b.x0 + 1.6, b.y1, 21, 18.6, 0.28, ['#d98a66', '#f6ead5']);
  env.lights.push({ x: door.x, y: door.y, r: 26, color: '#ffd58a', strength: 0.4, indoor: true });
  // laundry line across front balcony
  const la = iso(b.x0 + 0.5, b.y1 + 0.3, 33), lb = iso(b.x1 - 0.25, b.y1 + 0.3, 33);
  ctx.strokeStyle = 'rgba(80,91,96,0.6)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(la.x, la.y); ctx.quadraticCurveTo((la.x + lb.x) / 2, (la.y + lb.y) / 2 + 5, lb.x, lb.y); ctx.stroke();
  ['#f3e3c2', '#e79a82', '#77aaa0'].forEach((col, k) => {
    const u = 0.25 + k * 0.24;
    const p = { x: la.x + (lb.x - la.x) * u, y: la.y + (lb.y - la.y) * u + 3.5 + Math.sin(u * Math.PI) * 2 };
    ctx.fillStyle = col;
    rr(ctx, p.x - 3.2, p.y, 6.4, 7 + k, 1.2); ctx.fill();
  });
}

function drawHomeB(ctx, b, t, env) {
  castShadow(ctx, b.x0, b.y0, b.x1, b.y1, -0.62, 0.44);
  const front = '#d98f6d', side = '#b26b54', top = '#74a05c', trim = '#f9ecd7';
  box(ctx, b.x0, b.y0, b.x1, b.y1, 0, 44, { front, side, top: null });
  box(ctx, b.x0 - 0.14, b.y0 - 0.14, b.x1 + 0.14, b.y1 + 0.14, 44, 48, { front: '#4a6856', side: '#3c574c', top: '#7ca868' });
  roofGarden(ctx, b.x0 + 0.2, b.y0 + 0.25, b.x1 - 0.25, b.y1 - 0.2, 48, 113, ['#8fbd68', '#6ea361', '#bbd281']);
  roofPanel(ctx, b.x0 + 0.35, b.y1 - 1.15, b.x0 + 1.55, b.y1 - 0.28, 48);
  // roof pergola
  const perg = iso(b.x1 - 1.3, b.y0 + 0.55, 48);
  ctx.strokeStyle = '#8d6b50'; ctx.lineWidth = 1.4;
  [[0, 0], [0.85, 0], [0.85, 0.85], [0, 0.85]].forEach(([dx, dy]) => {
    const a = iso(b.x1 - 1.3 + dx, b.y0 + 0.55 + dy, 48), c = iso(b.x1 - 1.3 + dx, b.y0 + 0.55 + dy, 58);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.stroke();
  });
  fillPoly(ctx, [iso(b.x1 - 1.45, b.y0 + 0.4, 58), iso(b.x1 - 0.35, b.y0 + 0.4, 58), iso(b.x1 - 0.35, b.y0 + 1.6, 58), iso(b.x1 - 1.45, b.y0 + 1.6, 58)], 'rgba(111,154,100,0.92)', '#66815b', 1.2);
  // windows front 2x2
  [12, 27].forEach((z, row) => {
    [b.x0 + 0.32, b.x0 + 1.25].forEach((x, i) => windowFront(ctx, x, x + 0.62, b.y1, z, z + 9.5, trim, env.night, (row + i) % 2 === 0 ? false : true, env));
  });
  [12, 27].forEach((z, row) => windowSide(ctx, b.x1, b.y0 + 0.3, b.y0 + 0.9, z, z + 9.5, trim, env.night, row === 0, env));
  // front balcony with rail and flower boxes
  const y = b.y1 + 0.32;
  fillPoly(ctx, [iso(b.x0 + 0.12, b.y1, 35), iso(b.x1 - 0.12, b.y1, 35), iso(b.x1 - 0.12, y, 33.2), iso(b.x0 + 0.12, y, 33.2)], '#bd9f82', '#856b56', 1);
  for (let x = b.x0 + 0.18; x < b.x1 - 0.14; x += 0.22) {
    const p = iso(x, y, 33.2), q = iso(x, y, 39);
    ctx.strokeStyle = 'rgba(64,82,71,0.8)'; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
  }
  for (let k = 0; k < 4; k++) {
    const p = iso(b.x0 + 0.4 + k * 0.46, y, 35.4);
    ctx.fillStyle = k % 2 ? '#efb1a5' : '#f4d287';
    ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#6f9e60'; ctx.beginPath(); ctx.arc(p.x - 1.6, p.y + 1.5, 1.7, 0, 6.3); ctx.fill();
  }
  // door + steps
  const door = doorFront(ctx, b.x0 + 0.72, b.x0 + 1.42, b.y1, 0, 15, trim, '#5b4e43', true);
  awning(ctx, b.x0 + 0.55, b.x0 + 1.6, b.y1, 20, 17, 0.3, ['#4f908b', '#f7ecd8']);
  env.lights.push({ x: door.x, y: door.y, r: 24, color: '#ffd58a', strength: 0.4, indoor: true });
}

// Public entry point for all architecture.
function drawBattery(ctx, b, t, env) {
  castShadow(ctx, b.x0, b.y0, b.x1, b.y1, -0.42, 0.32);
  // three modular storage cabinets with status vents
  for (let i = 0; i < 3; i++) {
    const x0 = b.x0 + i * 0.52, x1 = x0 + 0.44;
    box(ctx, x0, b.y0 + 0.18, x1, b.y1 - 0.18, 0, 24, { front: '#e9ecdf', side: '#c2cabf', top: '#8fb8aa' });
    frontQuad(ctx, x0 + 0.06, x1 - 0.06, b.y1 - 0.18, 5, 12, '#3f5c69', null);
    const glow = 0.5 + 0.5 * Math.sin(t * 1.6 + i * 1.3);
    frontQuad(ctx, x0 + 0.1, x1 - 0.1, b.y1 - 0.17, 14, 18, `rgba(98,239,225,${0.45 + glow * 0.5})`, null);
    frontQuad(ctx, x0 + 0.06, x1 - 0.06, b.y1 - 0.17, 20, 22, i === 1 ? '#f0c55f' : '#b6c4be', null);
  }
  // cable conduit
  ctx.strokeStyle = '#5c7275'; ctx.lineWidth = 1.6;
  const c0 = iso(b.x0 - 0.25, b.y1 - 0.2, 3), c1 = iso(b.x0 - 0.25, b.y0 + 0.3, 3);
  ctx.beginPath(); ctx.moveTo(c0.x, c0.y); ctx.lineTo(c1.x, c1.y); ctx.stroke();
}

export function drawBuilding(ctx, b, t, env) {
  switch (b.kind) {
    case 'workshop': drawWorkshop(ctx, b, t, env); break;
    case 'civic': drawCivic(ctx, b, t, env); break;
    case 'watch': drawWatch(ctx, b, t, env); break;
    case 'greenhouse': drawGreenhouse(ctx, b, t, env); break;
    case 'homeA': drawHomeA(ctx, b, t, env); break;
    case 'homeB': drawHomeB(ctx, b, t, env); break;
    case 'battery': drawBattery(ctx, b, t, env); break;
    default: break;
  }
}

// ---------------------------------------------------------------------------
// Props: trees, lamps, turbines, solar panels, stalls, fountain, benches
// ---------------------------------------------------------------------------

export function drawProp(ctx, p, t, env) {
  switch (p.kind) {
    case 'tree': drawTree(ctx, p, t, env); break;
    case 'lamp': drawLamp(ctx, p, t, env); break;
    case 'turbine': drawTurbine(ctx, p, t, env); break;
    case 'panel': drawPanel(ctx, p, t, env); break;
    case 'stall': drawStall(ctx, p, t, env); break;
    case 'fountain': drawFountain(ctx, p, t, env); break;
    case 'bench': drawBench(ctx, p, t, env); break;
    case 'solarflower': drawSolarFlower(ctx, p, t, env); break;
    default: break;
  }
}

function drawTree(ctx, p, t, env) {
  const base = iso(p.x, p.y, 0);
  const s = p.size || 1;
  const sway = Math.sin(t * 0.9 + p.seed) * 2.2 * s;
  const add = 2.2;
  ctx.save();
  ctx.translate(base.x, base.y);
  // soft shadow
  ctx.fillStyle = 'rgba(22,45,38,0.22)';
  ctx.beginPath(); ctx.ellipse(5 * s, 2, 20 * s, 8 * s, 0, 0, 6.3); ctx.fill();
  const trunkH = (p.willow ? 45 : 22 + p.seed * 8) * s;
  // trunk
  ctx.strokeStyle = p.willow ? '#6c5841' : '#7c5a3f';
  ctx.lineCap = 'round';
  ctx.lineWidth = (p.willow ? 5.8 : 3.5) * s;
  ctx.beginPath();
  ctx.moveTo(0, 2);
  ctx.quadraticCurveTo(-2 * s, -trunkH * 0.5, 1.2 * s, -trunkH);
  ctx.stroke();
  ctx.strokeStyle = '#9d7d58'; ctx.lineWidth = 1.2 * s;
  ctx.beginPath(); ctx.moveTo(-1.2 * s, -2); ctx.quadraticCurveTo(-3 * s, -trunkH * 0.45, -1.2 * s, -trunkH * 0.8); ctx.stroke();

  if (p.willow) {
    const cx = 1.2 * s + sway, cy = -trunkH - 6 * s;
    const droop = 40 * s;
    ctx.fillStyle = 'rgba(55,102,75,0.85)';
    ctx.beginPath(); ctx.ellipse(cx, cy, 32 * s, 15 * s, 0, 0, 6.3); ctx.fill();
    // hanging curtain branches
    for (let i = 0; i < 13; i++) {
      const ox = (i - 6) * 4.3 * s;
      const len = (25 + Math.sin(i * 2.3 + p.seed) * 12 + (6 - Math.abs(i - 6))) * s;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(155,192,111,0.82)' : i % 3 === 1 ? 'rgba(118,163,99,0.9)' : 'rgba(80,134,94,0.86)';
      ctx.lineWidth = (2.6 + (i % 4) * 0.45) * s;
      ctx.beginPath();
      ctx.moveTo(cx + ox * 0.7, cy)
      ctx.quadraticCurveTo(cx + ox + sway * 0.6, cy + droop * 0.44, cx + ox + Math.sin(t * 0.8 + i) * 2.4, cy + len + 8 * s);
      ctx.stroke();
      ctx.fillStyle = 'rgba(201,214,134,0.52)';
      ctx.beginPath(); ctx.arc(cx + ox + sway * 0.3, cy - 2 * s, 2.2 * s, 0, 6.3); ctx.fill();
    }
    // top crown blobs
    [[-18, -6, 16], [4, -11, 20], [21, -4, 15], [-4, 4, 14]].forEach(([dx, dy, r], i) => {
      ctx.fillStyle = ['#4e8963', '#69a572', '#84b678', '#5d9970'][i];
      ctx.beginPath(); ctx.ellipse(cx + dx * s + sway * 0.45, cy + dy * s, r * s, r * 0.66 * s, 0, 0, 6.3); ctx.fill();
    });
    [[-6, -9, 15], [11, -7, 11]].forEach(([dx, dy, r]) => {
      ctx.fillStyle = 'rgba(180,211,127,0.55)';
      ctx.beginPath(); ctx.ellipse(cx + dx * s + sway * 0.6, cy + dy * s, r * s, r * 0.5 * s, 0, 0, 6.3); ctx.fill();
    });
    // little hanging lanterns
    for (let k = 0; k < 3; k++) {
      const ox = [-13, 3, 17][k] * s, y = cy + (16 + k * 3) * s;
      ctx.fillStyle = env.night > 0.25 ? '#ffe39a' : '#f6d98d';
      ctx.beginPath(); ctx.arc(cx + ox + sway * 0.4, y, 2.1 * s, 0, 6.3); ctx.fill();
      if (env.night > 0.25 && env.lights) env.lights.push({ x: base.x + cx + ox, y: base.y + y, r: 26, color: '#ffe1a0', strength: 0.4 });
    }
  } else if (p.type === 'cypress') {
    const cx = 1.2 * s + sway * 0.5, topY = -trunkH - (p.size ? 46 : 36) * s;
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = ['#3f7657', '#578c64', '#6fa06d'][i];
      ctx.beginPath(); ctx.ellipse(cx, -trunkH + (i - 1) * 10 * s - 6 * s, (8 - i * 1.6) * s, (26 - i * 5) * s, 0, 0, 6.3); ctx.fill();
    }
    ctx.fillStyle = 'rgba(173,206,124,0.42)';
    ctx.beginPath(); ctx.ellipse(cx - 2 * s, topY + 22 * s, 3.2 * s, 12 * s, 0.1, 0, 6.3); ctx.fill();
  } else {
    const tones = p.tones || ['#3f7656', '#5a9564', '#79af6e', '#9fc97e'];
    const cx = 1.2 * s + sway, cy = -trunkH - 4 * s;
    const blobs = [[-13, 1, 14], [10, 2, 15], [0, -5, 18], [-4, 6, 13]];
    blobs.forEach(([dx, dy, r], i) => {
      ctx.fillStyle = tones[i % tones.length];
      ctx.beginPath(); ctx.ellipse(cx + dx * s, cy + dy * s, r * s, r * 0.76 * s, 0, 0, 6.3); ctx.fill();
    });
    [[-7, -9, 10], [7, -10, 12]].forEach(([dx, dy, r]) => {
      ctx.fillStyle = 'rgba(190,219,137,0.66)';
      ctx.beginPath(); ctx.ellipse(cx + dx * s + sway * 0.3, cy + dy * s, r * s, r * 0.56 * s, 0, 0, 6.3); ctx.fill();
    });
    if (p.fruit) {
      ctx.fillStyle = p.fruit;
      [[-8, 3], [4, -4], [11, 3], [-2, 9], [7, 8], [-12, -3]].forEach(([dx, dy], i) => {
        ctx.beginPath(); ctx.arc(cx + dx * s, cy + dy * s, (1.6 + (i % 2) * 0.5) * s, 0, 6.3); ctx.fill();
      });
    }
  }
  ctx.restore();
  void add;
}

function drawLamp(ctx, p, t, env) {
  const base = iso(p.x, p.y, 0);
  const height = 32;
  const sway = Math.sin(t * 0.7 + p.seed) * 1.1;
  ctx.save();
  ctx.translate(base.x, base.y);
  ctx.strokeStyle = 'rgba(22,45,40,0.2)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(3, 1, 6, 3, 0, 0, 6.3); ctx.fillStyle = 'rgba(22,45,40,0.2)'; ctx.fill();
  // slim wooden/post pole
  ctx.strokeStyle = '#586f66'; ctx.lineWidth = 2.1; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -height); ctx.stroke();
  ctx.strokeStyle = '#9aada0'; ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.moveTo(-0.7, -2); ctx.lineTo(-0.7, -height + 3); ctx.stroke();
  // little leaf-shaped solar sail
  ctx.fillStyle = '#3d6a78';
  ctx.beginPath(); ctx.ellipse(sway, -height - 3, 7, 3.2, -0.33, 0, 6.3); ctx.fill();
  ctx.strokeStyle = '#e7e2d2'; ctx.lineWidth = 1; ctx.stroke();
  // glowing pendant
  const orbY = -height + 6;
  ctx.strokeStyle = '#586f66'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(0, -height + 1); ctx.quadraticCurveTo(6, -height + 2, 7 + sway, orbY - 3); ctx.stroke();
  const isNight = env.night > 0.2;
  ctx.fillStyle = isNight ? '#ffe29a' : '#fff2c4';
  ctx.beginPath(); ctx.arc(7 + sway, orbY, 3.3, 0, 6.3); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,240,0.72)';
  ctx.beginPath(); ctx.arc(6 + sway, orbY - 1, 1.2, 0, 6.3); ctx.fill();
  if (env.lights) {
    env.lights.push({ x: base.x + 7 + sway, y: base.y + orbY, r: isNight ? 48 : 20, color: '#ffe19a', strength: isNight ? 0.75 : 0.18 });
  }
  ctx.restore();
}

function drawTurbine(ctx, p, t, env) {
  const base = iso(p.x, p.y, 0);
  const H = p.height || 98;
  ctx.save();
  ctx.translate(base.x, base.y);
  // shadow
  ctx.fillStyle = 'rgba(22,45,40,0.16)';
  ctx.beginPath(); ctx.ellipse(14, 2, 24, 7, 0, 0, 6.3); ctx.fill();
  // base skirt
  ctx.fillStyle = '#c8bfa9';
  ctx.beginPath(); ctx.ellipse(0, 0, 9, 4.5, 0, 0, 6.3); ctx.fill();
  ctx.fillStyle = 'rgba(90,125,110,0.5)';
  ctx.beginPath(); ctx.ellipse(0, -3, 9, 4.5, 0, 0, 6.3); ctx.fill();
  // tower
  const g = ctx.createLinearGradient(-4, 0, 4, 0);
  g.addColorStop(0, '#e8e5d6'); g.addColorStop(0.55, '#f8f4e7'); g.addColorStop(1, '#b5b8ad');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(-4.2, -1); ctx.lineTo(-1.7, -H); ctx.lineTo(1.7, -H); ctx.lineTo(4.2, -1); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(95,110,100,0.45)'; ctx.lineWidth = 0.9;
  ctx.beginPath(); ctx.moveTo(-2.2, -H * 0.36); ctx.lineTo(2.2, -H * 0.36); ctx.stroke();
  ctx.setLineDash([2, 4]);
  ctx.beginPath(); ctx.moveTo(0, -H + 4); ctx.lineTo(0, -6); ctx.stroke(); ctx.setLineDash([]);
  // nacelle
  ctx.save();
  ctx.translate(0, -H);
  ctx.fillStyle = '#f5f0df';
  rr(ctx, -7, -5, 14, 9, 4); ctx.fill();
  ctx.fillStyle = '#5b8a91';
  rr(ctx, 4, -3.4, 5, 5.4, 2); ctx.fill();
  // rotating blades
  const turn = t * (p.speed || 1.15) + p.seed;
  const hubX = -2;
  ctx.strokeStyle = '#e9e4d3'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
  for (let k = 0; k < 3; k++) {
    const a = turn + (k * Math.PI * 2) / 3;
    const len = 31;
    const bx = hubX + Math.cos(a) * len, by = Math.sin(a) * len;
    ctx.strokeStyle = k === 0 ? '#f7f2e3' : k === 1 ? '#d5d6ca' : '#c0c7bd';
    ctx.beginPath(); ctx.moveTo(hubX, 0); ctx.lineTo(bx, by); ctx.stroke();
  }
  ctx.fillStyle = '#f4d078';
  ctx.beginPath(); ctx.arc(hubX, 0, 3.2, 0, 6.3); ctx.fill();
  ctx.fillStyle = '#fff7dc';
  ctx.beginPath(); ctx.arc(hubX - 0.8, -0.8, 1.1, 0, 6.3); ctx.fill();
  ctx.restore();
  ctx.restore();
}

function drawPanel(ctx, p, t, env) {
  const x = p.x, y = p.y, w = p.w || 0.92, d = p.d || 0.66;
  const base = iso(x + w / 2, y + d / 2, 0);
  ctx.save();
  ctx.translate(base.x, base.y);
  ctx.fillStyle = 'rgba(32,48,64,0.2)';
  ctx.beginPath(); ctx.ellipse(0, 2, 28, 8, 0, 0, 6.3); ctx.fill();
  ctx.restore();
  // legs
  const leg = (dx, dy, z) => {
    const p0 = iso(dx, dy, 0), p1 = iso(dx, dy, z);
    ctx.strokeStyle = '#88999a'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
  };
  leg(x + 0.08, y + 0.1, 11);
  leg(x + w - 0.08, y + 0.1, 13);
  // tilted panel face
  const a = iso(x, y, 15), b = iso(x + w, y, 18), c = iso(x + w, y + d, 9), dd = iso(x, y + d, 6);
  const g = ctx.createLinearGradient(a.x, a.y, c.x, c.y);
  g.addColorStop(0, '#1d3f70'); g.addColorStop(0.5, '#376da4'); g.addColorStop(1, '#274f80');
  fillPoly(ctx, [a, b, c, dd], g, '#e0e7df', 1.6);
  // cells
  ctx.strokeStyle = 'rgba(179,221,235,0.5)'; ctx.lineWidth = 0.85;
  for (let k = 1; k < 5; k++) {
    const u = k / 5;
    const p1 = { x: a.x + (dd.x - a.x) * u, y: a.y + (dd.y - a.y) * u };
    const p2 = { x: b.x + (c.x - b.x) * u, y: b.y + (c.y - b.y) * u };
    ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
  }
  for (let k = 1; k < 3; k++) {
    const u = k / 3;
    const p1 = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
    const p2 = { x: dd.x + (c.x - dd.x) * u, y: dd.y + (c.y - dd.y) * u };
    ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
  }
  // sun glint
  const sh = (Math.sin(t * 1.5 + p.seed * 3) + 1) * 0.5;
  const gx = a.x + (b.x - a.x) * (0.2 + sh * 0.6);
  const gy = a.y + (b.y - a.y) * (0.2 + sh * 0.6);
  ctx.strokeStyle = `rgba(213,248,255,${0.25 + 0.25 * Math.sin(t * 2.2 + p.seed)})`; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(gx - 7, gy + 2); ctx.lineTo(gx + 7, gy - 2); ctx.stroke();
  // small status tick
  const sp = iso(x + w + 0.06, y + 0.15, 4);
  ctx.fillStyle = Math.sin(t * 2 + p.seed) > -0.7 ? '#62efe1' : '#2c665f';
  ctx.beginPath(); ctx.arc(sp.x, sp.y, 1.4, 0, 6.3); ctx.fill();
}

const STALL_STYLE = {
  produce: { a: '#cf665e', b: '#f4ead2', wood: '#b97a49' },
  bakery: { a: '#d79a4a', b: '#f8eed8', wood: '#a96e43' },
  tea: { a: '#3f938f', b: '#f4ead3', wood: '#b68457' },
  flowers: { a: '#b776b8', b: '#f8e1e7', wood: '#b8865c' },
};

function drawStall(ctx, p, t, env) {
  const { x, y } = p;
  const pal = STALL_STYLE[p.theme] || STALL_STYLE.produce;
  // shadow
  fillPoly(ctx, [iso(x - 0.9, y - 0.55), iso(x + 0.9, y - 0.55), iso(x + 0.65, y + 0.95), iso(x - 0.85, y + 0.95)], 'rgba(24,45,50,0.16)', null);
  // posts
  const posts = [[-0.78, -0.44], [0.78, -0.44], [0.78, 0.46], [-0.78, 0.46]];
  ctx.strokeStyle = '#806147'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
  posts.forEach(([dx, dy]) => {
    const a = iso(x + dx, y + dy, 0), b = iso(x + dx, y + dy, 35);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  });
  // counter box
  box(ctx, x - 0.72, y - 0.32, x + 0.72, y + 0.4, 0, 15, { front: pal.wood, side: shade(pal.wood, 0.76), top: '#efd8aa' });
  // front cloth swag
  frontQuad(ctx, x - 0.68, x + 0.68, y + 0.4, 4, 14, pal.a, '#f5e6ce', 0.8);
  // goods on top
  const items = [
    ['#e85e50', -0.48, 0.02], ['#f18a4c', -0.3, -0.04], ['#7dab57', -0.12, 0.03],
    ['#f2cf58', 0.14, -0.02], ['#e1bd8b', 0.32, 0.01], ['#b67e4d', 0.48, -0.04],
  ];
  items.forEach(([c, dx, dy], i) => {
    const pt = iso(x + dx, y + dy, 17.5);
    ctx.fillStyle = i % 3 === 0 ? '#e5c78f' : i % 3 === 1 ? '#b36844' : '#e9d5aa';
    ctx.beginPath(); ctx.ellipse(pt.x, pt.y + 2.5, 6.2, 2.8, 0, 0, 6.3); ctx.fill();
    ctx.fillStyle = c;
    for (let k = 0; k < 4; k++) {
      ctx.beginPath(); ctx.arc(pt.x - 3 + k * 2 + (k % 2), pt.y - 1.6 - (k % 2) * 1.5, 1.8, 0, 6.3); ctx.fill();
    }
  });
  // hanging lanterns
  [[-0.55, 0.46], [0.55, 0.46]].forEach(([dx, dy], i) => {
    const a = iso(x + dx, y + dy, 34), b = iso(x + dx, y + dy, 26);
    ctx.strokeStyle = '#705b44'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.fillStyle = env.night > .25 ? '#ffe091' : '#f7e6bd';
    ctx.beginPath(); ctx.arc(b.x, b.y + 2, 2.7, 0, 6.3); ctx.fill();
    if (env.lights) env.lights.push({ x: b.x, y: b.y + 2, r: 28, color: '#ffe1a0', strength: env.night > .25 ? .6 : .18 });
  });
  // canopy: striped gable
  const ridgeA = iso(x - 0.98, y - 0.08, 45), ridgeB = iso(x + 0.98, y - 0.08, 45);
  const frontA = iso(x - 0.98, y + 0.68, 35), frontB = iso(x + 0.98, y + 0.68, 35);
  const backA = iso(x - 0.98, y - 0.82, 35), backB = iso(x + 0.98, y - 0.82, 35);
  // left/back edge thickness
  fillPoly(ctx, [ridgeA, ridgeB, backB, backA], shade(pal.b, 0.76), 'rgba(75,58,40,0.45)', 1);
  // front striped slope
  const n = 7;
  for (let i = 0; i < n; i++) {
    const u0 = i / n, u1 = (i + 1) / n;
    const t0 = { x: ridgeA.x + (ridgeB.x - ridgeA.x) * u0, y: ridgeA.y + (ridgeB.y - ridgeA.y) * u0 };
    const t1 = { x: ridgeA.x + (ridgeB.x - ridgeA.x) * u1, y: ridgeA.y + (ridgeB.y - ridgeA.y) * u1 };
    const b0 = { x: frontA.x + (frontB.x - frontA.x) * u0, y: frontA.y + (frontB.y - frontA.y) * u0 };
    const b1 = { x: frontA.x + (frontB.x - frontA.x) * u1, y: frontA.y + (frontB.y - frontA.y) * u1 };
    fillPoly(ctx, [t0, t1, b1, b0], i % 2 ? pal.b : pal.a, 'rgba(70,48,42,0.25)', 0.7);
  }
  // valance scallops
  for (let i = 0; i < 8; i++) {
    const u0 = i / 8, u1 = (i + 1) / 8;
    const b0 = { x: frontA.x + (frontB.x - frontA.x) * u0, y: frontA.y + (frontB.y - frontA.y) * u0 };
    const b1 = { x: frontA.x + (frontB.x - frontA.x) * u1, y: frontA.y + (frontB.y - frontA.y) * u1 };
    fillPoly(ctx, [b0, b1, { x: (b0.x + b1.x) / 2, y: (b0.y + b1.y) / 2 + 3.2 }], i % 2 ? pal.b : pal.a, null);
  }
  ctx.strokeStyle = '#755c43'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(ridgeA.x, ridgeA.y); ctx.lineTo(ridgeB.x, ridgeB.y); ctx.stroke();
}

function drawBench(ctx, p, t, env) {
  // A small slatted timber bench along x.
  const { x, y } = p;
  const base = iso(x, y, 0);
  ctx.save();
  ctx.fillStyle = 'rgba(24,45,42,0.22)';
  ctx.beginPath(); ctx.ellipse(base.x + 4, base.y + 2, 22, 6, 0, 0, 6.3); ctx.fill();
  ctx.restore();
  box(ctx, x - 0.46, y - 0.12, x + 0.46, y + 0.13, 5, 7.3, { front: '#c58e59', side: '#976b45', top: '#e7bd82' });
  // seat slat lines
  ctx.strokeStyle = 'rgba(102,69,43,0.65)'; ctx.lineWidth = 0.9;
  for (let u = -0.34; u < 0.46; u += 0.24) {
    const a = iso(x + u, y - 0.12, 7.35), b = iso(x + u, y + 0.13, 7.35);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  // legs
  [[x - 0.35, y + 0.08], [x + 0.35, y + 0.08]].forEach(([lx, ly]) => {
    const a = iso(lx, ly, 0), b = iso(lx, ly, 5.2);
    ctx.strokeStyle = '#566260'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  });
  // back support along far side
  const bx = y - 0.13;
  [[x - 0.35], [x + 0.35]].forEach(([lx]) => {
    const a = iso(lx, bx, 7), b = iso(lx, bx, 19);
    ctx.strokeStyle = '#755a43'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  });
  fillPoly(ctx, [iso(x - 0.44, bx, 15.5), iso(x + 0.44, bx, 15.5), iso(x + 0.44, bx, 19), iso(x - 0.44, bx, 19)], '#cb9962', '#946943', 1);
  ctx.strokeStyle = 'rgba(102,69,43,0.6)'; ctx.lineWidth = 0.8;
  const s1 = iso(x - 0.44, bx, 17.25), s2 = iso(x + 0.44, bx, 17.25);
  ctx.beginPath(); ctx.moveTo(s1.x, s1.y); ctx.lineTo(s2.x, s2.y); ctx.stroke();
}

function drawSolarFlower(ctx, p, t, env) {
  const base = iso(p.x, p.y, 0);
  ctx.save();
  ctx.translate(base.x, base.y);
  ctx.fillStyle = 'rgba(24,45,42,0.18)';
  ctx.beginPath(); ctx.ellipse(2, 1, 10, 4, 0, 0, 6.3); ctx.fill();
  ctx.strokeStyle = '#65867d'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -29); ctx.stroke();
  ctx.save();
  ctx.translate(0, -30);
  ctx.rotate(Math.sin(t * 0.65 + p.seed) * 0.13);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + t * 0.07;
    ctx.save(); ctx.rotate(a);
    ctx.fillStyle = i % 2 ? '#284b76' : '#356893';
    ctx.beginPath(); ctx.ellipse(0, -10, 4.2, 9, 0, 0, 6.3); ctx.fill();
    ctx.strokeStyle = 'rgba(211,235,235,0.72)'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(0, -16); ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = '#ffe19a';
  ctx.beginPath(); ctx.arc(0, 0, 3.4, 0, 6.3); ctx.fill();
  ctx.restore();
  ctx.restore();
  if (env.lights) env.lights.push({ x: base.x, y: base.y - 30, r: 24, color: '#ffe6a6', strength: env.night > .25 ? .5 : .12 });
}

function drawFountain(ctx, p, t, env) {
  const { x, y } = p;
  // paved basin rim and raised bowl
  tileCircle(ctx, x, y, 1.06, 1.06, '#cab592', 'rgba(97,81,61,0.55)', 1.8, 1.5);
  tileCircle(ctx, x, y, 0.93, 0.93, '#efe3c8', '#b9a07a', 1.6, 5);
  tileCircle(ctx, x, y, 0.81, 0.81, '#4d9eae', 'rgba(64,143,155,0.8)', 1.3, 6);
  tileCircle(ctx, x - 0.12, y - 0.15, 0.56, 0.56, '#76c1c6', null, 1, 6.2);
  const c = iso(x, y, 6);
  // centre pillar
  ctx.fillStyle = '#d8c7a8';
  rr(ctx, c.x - 4.5, c.y - 14, 9, 16, 3); ctx.fill();
  ctx.fillStyle = '#f0e2c4';
  rr(ctx, c.x - 3.2, c.y - 14, 4.2, 16, 2); ctx.fill();
  ctx.fillStyle = '#cbb596';
  ctx.beginPath(); ctx.ellipse(c.x, c.y - 14, 10, 4.6, 0, 0, 6.3); ctx.fill();
  ctx.fillStyle = '#75c5c6';
  ctx.beginPath(); ctx.ellipse(c.x, c.y - 14.3, 7.4, 3.0, 0, 0, 6.3); ctx.fill();
  // animated concentric ripples
  for (let k = 0; k < 3; k++) {
    const ph = ((t * 0.28 + k / 3) % 1);
    const p0 = iso(x, y, 6.25);
    ctx.strokeStyle = `rgba(241,255,252,${0.55 * (1 - ph)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(p0.x, p0.y, 9 + ph * 22, 4.5 + ph * 11, 0, 0, 6.3); ctx.stroke();
  }
  // water jet droplets
  const jet = iso(x, y, 20);
  ctx.fillStyle = 'rgba(205,248,243,0.8)';
  rr(ctx, jet.x - 1.1, jet.y - 10, 2.2, 13, 1); ctx.fill();
  for (let k = 0; k < 10; k++) {
    const ph = ((t * 0.75 + k / 10) % 1);
    const side = (k / 10 - 0.5);
    const dx = side * 44 * ph;
    const dy = -10 * Math.sin(ph * Math.PI) + 23 * ph * ph;
    ctx.fillStyle = `rgba(224,252,247,${0.75 * (1 - ph * 0.55)})`;
    ctx.beginPath(); ctx.arc(c.x + dx, c.y - 22 + dy, 1.7 - ph * 0.5, 0, 6.3); ctx.fill();
  }
  // basin sparkles
  for (let k = 0; k < 4; k++) {
    const a = t * 0.5 + k * 1.9;
    const pp = iso(x + Math.cos(a) * 0.6, y + Math.sin(a) * 0.6, 6.4);
    ctx.fillStyle = `rgba(255,255,244,${0.32 + 0.32 * Math.sin(t * 2.4 + k)})`;
    ctx.beginPath(); ctx.arc(pp.x, pp.y, 1.15, 0, 6.3); ctx.fill();
  }
  if (env.lights) env.lights.push({ x: c.x, y: c.y - 12, r: 46, color: '#b9f1ec', strength: env.night > .25 ? .55 : .2 });
}

// ---------------------------------------------------------------------------
// Residents
// ---------------------------------------------------------------------------

function drawResidentBody(ctx, a, t, env, opts = {}) {
  const look = a.look;
  const role = a.role;
  const walking = a.state === 'walk';
  const acting = a.state === 'act';
  const sitting = a.sitting && !opts.portrait;
  const kid = role === 'kid';
  const scale = kid ? 0.8 : 1;
  const phase = a.phase || 0;
  const seed = a.seed || 0;
  const time = opts.time ?? t;

  const bounce = walking ? Math.abs(Math.sin(phase)) * 1.6 : acting ? Math.abs(Math.sin(time * 1.3 + seed)) * 0.7 : Math.sin(time * 1.1 + seed) * 0.4;
  const swing = walking ? Math.sin(phase) : 0;

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(0, -bounce);

  // limbs
  const legW = kid ? 3.0 : 3.4;
  const pants = look.pants;
  ctx.lineCap = 'round';
  if (sitting) {
    // seated legs bent toward the ground
    ctx.strokeStyle = shade(pants, 0.9); ctx.lineWidth = legW;
    ctx.beginPath(); ctx.moveTo(-2, -8); ctx.lineTo(4.2, -8); ctx.lineTo(4.2, 6.2); ctx.stroke();
    ctx.strokeStyle = pants; ctx.lineWidth = legW;
    ctx.beginPath(); ctx.moveTo(-3.3, -7); ctx.lineTo(3.2, -7); ctx.lineTo(3.2, 6.7); ctx.stroke();
    ctx.strokeStyle = '#3e3a37'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(2.4, 6.7); ctx.lineTo(7.2, 6.7); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(3.4, 6.1); ctx.lineTo(8.2, 6.1); ctx.stroke();
  } else {
    // back leg
    ctx.strokeStyle = shade(pants, 0.82); ctx.lineWidth = legW;
    const lx = -2.3 - swing * 3.1;
    ctx.beginPath(); ctx.moveTo(-1.8, -11); ctx.lineTo(lx, -1.2); ctx.stroke();
    ctx.strokeStyle = '#3f3a37'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(lx - 1.2, -0.6); ctx.lineTo(lx + 2.4, -0.3); ctx.stroke();
    // front leg
    ctx.strokeStyle = pants; ctx.lineWidth = legW;
    const rx = 2.0 + swing * 3.1;
    ctx.beginPath(); ctx.moveTo(2.1, -11); ctx.lineTo(rx, -1.2); ctx.stroke();
    ctx.strokeStyle = '#4a4440'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(rx - 1.0, -0.5); ctx.lineTo(rx + 2.9, -0.2); ctx.stroke();
  }

  // back arm for most roles
  ctx.strokeStyle = look.top; ctx.lineWidth = 3.0; ctx.lineCap = 'round';
  const backSwing = swing * 2.8;
  ctx.beginPath(); ctx.moveTo(-4.7, -21.6); ctx.lineTo(-6.2 - backSwing * 0.45, -13.8); ctx.stroke();
  ctx.strokeStyle = look.skin; ctx.lineWidth = 2.7;
  ctx.beginPath(); ctx.moveTo(-6.2 - backSwing * 0.45, -13.8); ctx.lineTo(-6.3 - backSwing, -11.5); ctx.stroke();

  // torso
  ctx.fillStyle = look.top;
  rr(ctx, -5.6, -25.6, 11.2, 15.4, 3.2); ctx.fill();
  // shirt shadow edge
  ctx.fillStyle = 'rgba(45,44,55,0.14)';
  rr(ctx, 1.6, -25.6, 4, 15.4, 3); ctx.fill();
  // hem / belt
  ctx.fillStyle = shade(pants, 0.92);
  rr(ctx, -5.4, -13.5, 10.8, 3.2, 1.4); ctx.fill();

  // role clothing and accessories
  if (role === 'farmer') {
    ctx.fillStyle = look.apron;
    rr(ctx, -4.3, -21.8, 8.6, 8.3, 1.8); ctx.fill();
    ctx.strokeStyle = look.apron; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-3.4, -22); ctx.lineTo(-3.9, -25); ctx.moveTo(3.2, -22); ctx.lineTo(3.8, -25); ctx.stroke();
    ctx.fillStyle = 'rgba(255,238,175,0.55)';
    ctx.beginPath(); ctx.arc(0.4, -16.4, 1.4, 0, 6.3); ctx.fill();
  } else if (role === 'worker') {
    ctx.fillStyle = look.apron;
    rr(ctx, -3.9, -22.4, 7.8, 8.7, 1.8); ctx.fill();
    ctx.fillStyle = 'rgba(255,238,197,0.42)';
    rr(ctx, -1.4, -21.4, 3.2, 4.2, 0.8); ctx.fill();
    // tool belt
    ctx.fillStyle = '#5b4331';
    rr(ctx, -5.5, -14, 11, 2.7, 1); ctx.fill();
    ctx.fillStyle = '#d9b35a';
    rr(ctx, 2.3, -14.4, 2.5, 4.1, 0.8); ctx.fill();
  } else if (role === 'cop') {
    // hi-vis vest panels
    ctx.fillStyle = '#f2cf68';
    ctx.beginPath(); ctx.moveTo(-5.2, -25.2); ctx.lineTo(-1.8, -25.2); ctx.lineTo(-2.4, -12); ctx.lineTo(-5.2, -12); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(5.2, -25.2); ctx.lineTo(1.9, -25.2); ctx.lineTo(2.5, -12); ctx.lineTo(5.2, -12); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e9fbff';
    ctx.fillRect(-5.2, -19.2, 3, 1.45); ctx.fillRect(2.2, -19.2, 3, 1.45);
    ctx.fillRect(-5.2, -22.4, 3, 1.25); ctx.fillRect(2.2, -22.4, 3, 1.25);
    // badge
    ctx.fillStyle = '#ffe08b';
    ctx.beginPath(); ctx.moveTo(3.5, -24.1); ctx.lineTo(4.8, -23.2); ctx.lineTo(3.6, -22.2); ctx.lineTo(2.5, -23.2); ctx.closePath(); ctx.fill();
  } else if (role === 'medic') {
    // long cream coat + teal collar + cross
    ctx.fillStyle = '#eef3e4';
    rr(ctx, -5.4, -24.6, 10.8, 14.2, 3); ctx.fill();
    ctx.fillStyle = '#4b8b8f';
    rr(ctx, -5.4, -13.6, 10.8, 3.2, 1.3); ctx.fill();
    ctx.strokeStyle = '#3ea697'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(0, -12.5); ctx.stroke();
    const cx = 3.0, cy = -18.3;
    ctx.fillStyle = '#2e9f92';
    ctx.fillRect(cx - 2.2, cy - 0.75, 4.4, 1.5); ctx.fillRect(cx - 0.75, cy - 2.2, 1.5, 4.4);
  } else if (role === 'engineer') {
    ctx.fillStyle = '#4b6474';
    rr(ctx, -4.6, -23.6, 9.2, 8.8, 1.5); ctx.fill();
    ctx.fillStyle = '#e8dcc0';
    rr(ctx, -3.6, -22.7, 2.7, 3.7, 0.7); ctx.fill();
    ctx.fillStyle = '#58dfe6';
    rr(ctx, -3.4, -22.5, 2.3, 2.1, 0.4); ctx.fill();
    ctx.fillStyle = '#ffcf62';
    rr(ctx, 2.2, -14.4, 2.8, 2.0, 0.6); ctx.fill();
  } else if (role === 'vendor') {
    ctx.fillStyle = look.apron;
    rr(ctx, -4.5, -21.5, 9, 9, 2); ctx.fill();
    ctx.strokeStyle = look.apron; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-3.1, -22); ctx.lineTo(-3.9, -25.5); ctx.moveTo(3.1, -22); ctx.lineTo(3.9, -25.5); ctx.stroke();
    ctx.fillStyle = 'rgba(255,241,210,0.52)';
    rr(ctx, 0.2, -19.3, 3.2, 4.1, 0.9); ctx.fill();
  } else if (role === 'civilian') {
    // scarf / jacket detail
    if (look.accessory === 'scarf') {
      ctx.fillStyle = look.apron;
      rr(ctx, -5.2, -26.6, 10.4, 3.2, 1.4); ctx.fill();
      ctx.fillRect(1.3, -24.2, 2.4, 6.6);
    } else {
      ctx.fillStyle = 'rgba(255,247,224,0.2)';
      rr(ctx, -4.6, -22.4, 2.2, 8.8, 1); ctx.fill(); ctx.fillStyle = 'rgba(255,247,224,0.16)';
      rr(ctx, 1.8, -23, 2.6, 9, 1); ctx.fill();
    }
  } else if (role === 'kid') {
    // playful stripe
    ctx.fillStyle = 'rgba(255,250,235,0.6)';
    rr(ctx, -5.2, -18.8, 10.4, 1.7, 0.8); ctx.fill();
    // backpack behind
    ctx.fillStyle = look.apron;
    rr(ctx, -8.2, -22.5, 4.1, 8.5, 2); ctx.fill();
    ctx.fillStyle = '#f4da76';
    rr(ctx, -7.4, -20.3, 2.2, 2.3, 0.6); ctx.fill();
  }

  // front arm + tool per role
  const shoulder = { x: 4.9, y: -21.6 };
  let hand = { x: 6.6 + swing * 2.6, y: -13.6 };
  const cycle = Math.sin(time * 2.5 + seed * 2.3);
  const cycle2 = Math.sin(time * 3.4 + seed);

  if (sitting) {
    hand = { x: 6.2, y: -15.8 };
    if (role === 'civilian' && look.accessory === 'book') addBook(ctx, hand, '#fff1cf', '#8b6a42');
  } else if (acting) {
    if (role === 'farmer') {
      const down = 0.5 + 0.5 * cycle;
      hand = { x: 8.4, y: -18 + down * 3.4 };
      addHoe(ctx, hand, down, seed);
    } else if (role === 'worker') {
      hand = { x: 8.2, y: -18.2 + cycle2 * 2.0 };
      addHammer(ctx, hand, cycle2, role);
    } else if (role === 'engineer') {
      hand = { x: 8.2, y: -18.4 };
      addTablet(ctx, hand, '#64e4e8');
    } else if (role === 'vendor') {
      if (cycle2 > 0.15) hand = { x: 7.4, y: -22 + cycle2 * 2.6 };
      else hand = { x: 7.2, y: -15.4 };
    } else if (role === 'medic') {
      hand = { x: 7.6, y: -17.8 + cycle * 1.2 };
      addMedSymbol(ctx, hand);
    } else if (role === 'cop') {
      hand = { x: 6.2, y: -20 + Math.max(0, cycle2) * 1.7 };
    } else if (role === 'kid') {
      hand = { x: 8.2, y: -20 + cycle2 * 1.5 };
      addBubble(ctx, hand, time, seed);
    } else if (role === 'civilian') {
      hand = { x: 7.2, y: -16.8 + cycle * 0.9 };
      if (look.accessory === 'book') addBook(ctx, hand, '#fff1cf', '#8b6a42');
      else if (look.accessory === 'tote') addTote(ctx, hand, look.apron);
    }
  } else {
    if (role === 'cop') {
      // radio at chest / hand on hip
      hand = { x: 7.1, y: -19.6 };
      addRadio(ctx, hand);
    } else if (role === 'engineer') {
      hand = { x: 7.6, y: -16.8 };
      addTablet(ctx, hand, '#64e4e8');
    } else if (role === 'medic') {
      hand = { x: 6.6 + swing * 1.5, y: -13.4 };
    } else if (role === 'vendor') {
      hand = { x: 6.9, y: -15.6 };
    } else if (role === 'kid') {
      hand = { x: 6.4 + swing * 2.4, y: -13.7 };
    } else if (role === 'civilian' && look.accessory === 'tote') {
      addTote(ctx, hand, look.apron);
    } else if (role === 'civilian' && look.accessory === 'book') {
      addBook(ctx, hand, '#fff1cf', '#8b6a42');
    } else if (role === 'farmer') {
      // basket on the hip
      ctx.fillStyle = '#bd8f5c'; rr(ctx, 4.0, -11.6, 6.2, 4.4, 1.2); ctx.fill();
      ctx.fillStyle = '#e8c57e'; rr(ctx, 4.2, -12.1, 5.8, 1.3, 0.5); ctx.fill();
      ctx.fillStyle = '#d96755'; ctx.beginPath(); ctx.arc(5.2, -11.2, 1.1, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#7ba259'; ctx.beginPath(); ctx.arc(7.4, -11.0, 1.2, 0, 6.3); ctx.fill();
      hand = { x: 6.4, y: -12.6 };
    } else if (role === 'worker') {
      hand = { x: 7.1, y: -14.1 };
      addHammer(ctx, hand, 0, role, true);
    }
  }

  // arm sleeve and hand
  ctx.strokeStyle = role === 'farmer' || role === 'civilian' || role === 'kid' ? look.top : (role === 'medic' ? '#eef3e4' : look.top);
  ctx.lineWidth = 3.0;
  ctx.beginPath(); ctx.moveTo(shoulder.x, shoulder.y); ctx.lineTo((shoulder.x + hand.x) / 2, (shoulder.y + hand.y) / 2 - 0.8); ctx.stroke();
  ctx.lineWidth = 2.8;
  ctx.beginPath(); ctx.moveTo((shoulder.x + hand.x) / 2, (shoulder.y + hand.y) / 2 - 0.8); ctx.lineTo(hand.x, hand.y); ctx.stroke();
  // cuff
  ctx.strokeStyle = role === 'cop' ? '#d7b65e' : role === 'medic' ? '#3fa998' : role === 'farmer' ? '#f3d984' : shade(look.top, 0.8);
  ctx.lineWidth = 1.6;
  const cuffx = shoulder.x + (hand.x - shoulder.x) * 0.84, cuffy = shoulder.y + (hand.y - shoulder.y) * 0.84;
  ctx.beginPath(); ctx.moveTo(cuffx - 1.1, cuffy - 0.5); ctx.lineTo(cuffx + 1.1, cuffy + 0.5); ctx.stroke();
  // hand
  ctx.fillStyle = look.skin;
  ctx.beginPath(); ctx.arc(hand.x, hand.y, 2.15, 0, 6.3); ctx.fill();
  if (role === 'engineer' && acting) addTablet(ctx, hand, '#64e4e8');
  if (role === 'kid' && acting && cycle2 > 0) addBubble(ctx, hand, time, seed);
  if (role === 'medic' && role === 'medic') {
    // medical satchel on opposite hip
    ctx.fillStyle = '#e9f0df'; rr(ctx, -9.0, -12.2, 4.8, 5.8, 1.5); ctx.fill();
    ctx.fillStyle = '#2d9d90';
    ctx.fillRect(-7.4, -10.3, 2.5, 0.9); ctx.fillRect(-6.65, -11.1, 0.9, 2.5);
    ctx.strokeStyle = '#cfc5ac'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-5.2, -11.6); ctx.quadraticCurveTo(-1, -18, 2.8, -20); ctx.stroke();
  }

  // neck
  ctx.fillStyle = shade(look.skin, 0.86);
  ctx.fillRect(-1.7, -26.6, 3.4, 3.1);
  // head
  const headY = -31.2;
  ctx.fillStyle = look.skin;
  ctx.beginPath(); ctx.ellipse(0.9, headY, 5.1, 5.6, 0, 0, 6.3); ctx.fill();
  // ear/back of head
  ctx.fillStyle = shade(look.skin, 0.87);
  ctx.beginPath(); ctx.ellipse(-3.7, headY + 0.4, 1.6, 2, 0, 0, 6.3); ctx.fill(); // hair shadow at back

  // hair / headwear
  const hat = look.hatType;
  if (hat === 'straw') {
    ctx.fillStyle = '#e9ce8a';
    ctx.beginPath(); ctx.ellipse(0.6, headY - 2.9, 8.4, 2.7, 0, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#f2dc9f';
    rr(ctx, -3.6, headY - 7.5, 8.3, 5.0, 2.1); ctx.fill();
    ctx.strokeStyle = '#b88f48'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-3.4, headY - 4.1); ctx.quadraticCurveTo(0.7, headY - 3.3, 4.4, headY - 4.3); ctx.stroke();
  } else if (hat === 'hard') {
    ctx.fillStyle = look.hat;
    ctx.beginPath(); ctx.ellipse(0.7, headY - 3.3, 6.4, 4.8, 0, Math.PI, 0); ctx.lineTo(7.1, headY - 3.1); ctx.lineTo(-5.7, headY - 3.1); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath(); ctx.ellipse(-0.6, headY - 5, 2.2, 1.3, -0.4, 0, 6.3); ctx.fill();
    ctx.strokeStyle = shade(look.hat, 0.78); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(0.6, headY - 3, 6.2, 1.6, 0, 0, Math.PI); ctx.stroke();
  } else if (hat === 'cap') {
    // crown
    ctx.fillStyle = look.hat;
    ctx.beginPath(); ctx.arc(0.6, headY - 1.8, 5.6, Math.PI, 2 * Math.PI); ctx.lineTo(6.2, headY - 1.8); ctx.lineTo(-5.0, headY - 1.8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = shade(look.hat, 0.8);
    ctx.beginPath(); ctx.ellipse(7.2, headY - 1.9, 4.2, 1.6, -0.12, 0, Math.PI * 2); ctx.fill();
    if (role === 'cop') {
      ctx.fillStyle = '#f4d07b';
      ctx.beginPath(); ctx.arc(1.2, headY - 4.4, 1.2, 0, 6.3); ctx.fill();
    }
  } else if (hat === 'sun') {
    ctx.fillStyle = look.hat;
    ctx.beginPath(); ctx.ellipse(0.7, headY - 2.4, 9.4, 2.7, -0.03, 0, 6.3); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0.5, headY - 4.1, 5.0, 3.7, 0, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = shade(look.hat, 0.8); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(0.6, headY - 2.8, 5.6, 1.4, 0, 0, Math.PI); ctx.stroke();
  } else if (hat === 'wrap') {
    ctx.fillStyle = look.hat;
    ctx.beginPath(); ctx.arc(0.5, headY - 1.4, 5.5, Math.PI * 0.9, Math.PI * 2.04); ctx.quadraticCurveTo(3, headY - 7.2, 5.4, headY - 2); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-4.2, headY - 2.7, 2.3, 1.4, -0.5, 0, 6.3); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-5.1, headY - 0.8, 1.6, 2.4, 0.3, 0, 6.3); ctx.fill();
  } else {
    // bare hair: side-swept cap + bun / curls
    ctx.fillStyle = look.hair;
    ctx.beginPath(); ctx.arc(0.4, headY - 1.8, 5.45, Math.PI * 0.94, Math.PI * 2.03); ctx.quadraticCurveTo(3.2, headY - 6.7, 5.1, headY - 3.2); ctx.closePath(); ctx.fill();
    if (seed % 2 > 1.0 || seed < 0.45) {
      ctx.beginPath(); ctx.arc(-4.2, headY - 3.1, 2.7, 0, 6.3); ctx.fill();
    } else if (seed > 0.5) {
      ctx.fillStyle = shade(look.hair, 0.9);
      ctx.beginPath(); ctx.ellipse(-2.3, headY - 4.7, 4.8, 2.9, 0.2, 0, 6.3); ctx.fill();
    }
  }
  // face — eye and tiny smile
  ctx.fillStyle = '#332720';
  ctx.beginPath(); ctx.arc(3.0, headY - 0.2, 0.8, 0, 6.3); ctx.fill();
  ctx.strokeStyle = 'rgba(120,65,48,0.76)'; ctx.lineWidth = 0.75; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(2.1, headY + 2.2); ctx.quadraticCurveTo(3.4, headY + 3.2, 4.6, headY + 2.0); ctx.stroke();
  // little highlight on cheek
  ctx.fillStyle = 'rgba(255,225,205,0.34)';
  ctx.beginPath(); ctx.arc(1.4, headY - 1.5, 1.3, 0, 6.3); ctx.fill();

  // accessories that sit in front of the body
  if (role === 'civilian' && look.accessory === 'tote') addTote(ctx, hand, look.apron);
  if (role === 'farmer' && !sitting && !acting) addBasket(ctx, hand);
  if (role === 'worker' && !acting && !sitting) addHammer(ctx, hand, 0, role, true);

  ctx.restore();
}

function addHoe(ctx, hand, down, seed) {
  ctx.save();
  ctx.translate(hand.x, hand.y);
  ctx.rotate(-0.6 - down * 0.7);
  ctx.strokeStyle = '#8c633d'; ctx.lineWidth = 2.1; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(0, 11); ctx.stroke();
  ctx.strokeStyle = '#c9d3cc'; ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.moveTo(-1.5, 11); ctx.lineTo(5.3, 11); ctx.stroke();
  ctx.restore();
  void seed;
}

function addHammer(ctx, hand, cycle2, role, resting = false) {
  ctx.save();
  ctx.translate(hand.x, hand.y);
  ctx.rotate(resting ? 0.65 : -0.7 + cycle2 * 0.85);
  ctx.strokeStyle = '#8c633d'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(0, 7.5); ctx.stroke();
  ctx.fillStyle = '#a9b8ba';
  rr(ctx, -3.7, -9.3, 7.4, 3.7, 1.1); ctx.fill();
  ctx.fillStyle = '#f0ede0';
  rr(ctx, -3.7, -9.3, 2, 3.7, 0.8); ctx.fill();
  if (role === 'worker') {
    // tiny welding spark
    ctx.fillStyle = 'rgba(255,221,126,0.9)';
    ctx.beginPath(); ctx.arc(4.2, -8.1, 0.9 + Math.abs(cycle2) * 1.2, 0, 6.3); ctx.fill();
  }
  ctx.restore();
}

function addTablet(ctx, hand, color) {
  ctx.save();
  ctx.translate(hand.x - 1, hand.y - 2.3);
  ctx.rotate(0.08);
  ctx.fillStyle = '#3c4c58'; rr(ctx, -3.6, -3.4, 8.2, 6.6, 1.2); ctx.fill();
  ctx.fillStyle = color; rr(ctx, -2.8, -2.6, 6.5, 4.8, 0.7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.7)'; rr(ctx, -2.2, -1.9, 2.6, 0.8, 0.4); ctx.fill();
  ctx.restore();
}

function addBook(ctx, hand, page, cover) {
  ctx.save(); ctx.translate(hand.x, hand.y + 1); ctx.rotate(-0.3);
  ctx.fillStyle = cover; rr(ctx, -3.8, -4, 7.6, 6.1, 1); ctx.fill();
  ctx.fillStyle = page; rr(ctx, -3.2, -3.5, 5.4, 4.8, 0.6); ctx.fill();
  ctx.restore();
}

function addTote(ctx, hand, color) {
  ctx.save(); ctx.translate(hand.x, hand.y + 5.3);
  ctx.strokeStyle = '#80684f'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(-4, -5.5); ctx.lineTo(-2.6, -1); ctx.moveTo(4, -5.5); ctx.lineTo(2.8, -1); ctx.stroke();
  ctx.fillStyle = color; rr(ctx, -5.1, -1.5, 10.2, 8.5, 1.9); ctx.fill();
  ctx.fillStyle = 'rgba(255,247,228,0.35)'; rr(ctx, -3.6, 0.1, 2.2, 4.8, 0.8); ctx.fill();
  ctx.restore();
}

function addBasket(ctx, hand) {
  ctx.save(); ctx.translate(hand.x + 0.6, hand.y + 4.2);
  ctx.fillStyle = '#bd8f5c'; rr(ctx, -4.7, -1.5, 9.2, 5.4, 1.5); ctx.fill();
  ctx.strokeStyle = '#8f6b46'; ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.moveTo(-4.3, -0.4); ctx.lineTo(4.2, -0.4); ctx.moveTo(-4.2, 1.2); ctx.lineTo(4.1, 1.2); ctx.stroke();
  ctx.fillStyle = '#e39052'; ctx.beginPath(); ctx.arc(-2.2, -2, 1.2, 0, 6.3); ctx.fill();
  ctx.fillStyle = '#89b564'; ctx.beginPath(); ctx.arc(0.2, -2.3, 1.3, 0, 6.3); ctx.fill();
  ctx.fillStyle = '#d96260'; ctx.beginPath(); ctx.arc(2.4, -1.9, 1.15, 0, 6.3); ctx.fill();
  ctx.restore();
}

function addRadio(ctx, hand) {
  ctx.fillStyle = '#273d57';
  rr(ctx, hand.x - 2.2, hand.y - 1.6, 4.4, 2.4, 0.7); ctx.fill();
  ctx.strokeStyle = '#b8e5e2'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(hand.x + 1.8, hand.y - 1.5); ctx.lineTo(hand.x + 2.7, hand.y - 5.2); ctx.stroke();
  ctx.fillStyle = '#ff6c62'; ctx.beginPath(); ctx.arc(hand.x + 2.8, hand.y - 5.4, 0.75, 0, 6.3); ctx.fill();
}

function addMedSymbol(ctx, hand) {
  ctx.fillStyle = 'rgba(255,245,218,0.9)';
  ctx.beginPath(); ctx.arc(hand.x, hand.y, 2.4, 0, 6.3); ctx.fill();
  ctx.fillStyle = '#2e9d92';
  ctx.fillRect(hand.x - 1.4, hand.y - 0.35, 2.8, 0.85); ctx.fillRect(hand.x - 0.4, hand.y - 1.35, 0.85, 2.8); ctx.fill();
}

function addBubble(ctx, hand, time, seed) {
  const p = ((time * 0.42 + seed) % 1);
  ctx.strokeStyle = `rgba(229,250,247,${0.8 * (1 - p)})`;
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(hand.x + Math.sin(time + seed) * 4, hand.y - 4 - p * 17, 1.5 + p * 2.5, 0, 6.3); ctx.stroke();
  ctx.fillStyle = `rgba(255,255,255,${0.3 * (1 - p)})`;
  ctx.beginPath(); ctx.arc(hand.x + Math.sin(time + seed) * 4 - 0.7, hand.y - 4 - p * 17 - 0.7, 0.8, 0, 6.3); ctx.fill();
}

export function drawResident(ctx, a, t, env) {
  const p = iso(a.x, a.y, a.sitting ? 7 : 0);
  const dim = env.filter && env.filter !== 'all' && a.role !== env.filter;
  const selected = env.selected === a.id;
  const hovered = env.hover === a.id;

  ctx.save();
  ctx.translate(p.x, p.y);
  if (a.filtered || dim) ctx.globalAlpha = 0.16;

  // contact shadow
  if (!a.sitting) {
    ctx.fillStyle = 'rgba(20,40,40,0.25)';
    ctx.beginPath(); ctx.ellipse(2.5, 1.2, a.role === 'kid' ? 8 : 10, a.role === 'kid' ? 3.4 : 4.2, 0, 0, 6.3); ctx.fill();
  }

  if (selected || hovered) {
    const pulse = selected ? 0.75 + 0.25 * Math.sin(t * 3.2) : 0.7;
    ctx.strokeStyle = selected ? 'rgba(255,244,191,0.95)' : 'rgba(255,255,238,0.7)';
    ctx.lineWidth = selected ? 1.7 : 1.1;
    ctx.beginPath(); ctx.ellipse(1.5, 1.4, 13.5 + pulse * 2, 6.2 + pulse, 0, 0, 6.3); ctx.stroke();
    if (selected) {
      const markerY = -50 - Math.sin(t * 2.4) * 2.2;
      ctx.fillStyle = '#fff0b7';
      ctx.beginPath(); ctx.moveTo(1, markerY - 8); ctx.lineTo(6.6, markerY - 3); ctx.lineTo(1, markerY + 2); ctx.lineTo(-4.6, markerY - 3); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(75,62,44,0.5)'; ctx.lineWidth = 0.8; ctx.stroke();
    }
  }
  // blue shield marker for a watched cop? subtle role cue is drawn on clothing
  ctx.save();
  ctx.scale(a.facing < 0 ? -1 : 1, 1);
  drawResidentBody(ctx, a, t, env);
  ctx.restore();
  ctx.restore();
}

export function drawPortrait(canvas, a, t) {
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth || 78, h = canvas.clientHeight || 94;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const bg = ctx.createLinearGradient(0, 0, w, h);
  const roleColor = a.color || '#9ab7c3';
  bg.addColorStop(0, shade(roleColor, 0.42));
  bg.addColorStop(0.62, shade(roleColor, 0.24));
  bg.addColorStop(1, '#122336');
  ctx.fillStyle = bg;
  rr(ctx, 0, 0, w, h, 14); ctx.fill();
  // little halo and ground glow
  const glow = ctx.createRadialGradient(w * 0.5, h * 0.54, 2, w * 0.5, h * 0.54, 42);
  glow.addColorStop(0, 'rgba(255,248,214,0.28)');
  glow.addColorStop(1, 'rgba(255,248,214,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
  // tiny ground ellipse
  ctx.fillStyle = 'rgba(3,14,24,0.36)';
  ctx.beginPath(); ctx.ellipse(w / 2, h - 12, 23, 5.4, 0, 0, 6.3); ctx.fill();

  ctx.save();
  ctx.translate(w / 2 - 1, h - 13);
  ctx.scale(1.72, 1.72);
  // reuse body art; use walking pose if the resident is walking, otherwise idle or act
  const fake = { ...a, sitting: false, state: a.state === 'walk' ? 'idle' : a.state, phase: a.state === 'walk' ? 0 : a.phase };
  ctx.save();
  ctx.scale(a.facing < 0 ? -1 : 1, 1);
  drawResidentBody(ctx, fake, t, { night: 0 }, { portrait: true, time: t });
  ctx.restore();
  ctx.restore();
  // clipped border frame
  ctx.strokeStyle = 'rgba(255,245,218,0.26)'; ctx.lineWidth = 1.2;
  rr(ctx, 0.6, 0.6, w - 1.2, h - 1.2, 13.4); ctx.stroke();
}

export { drawTree, drawLamp };
