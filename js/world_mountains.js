// Raidscape — Mountain Ranges, Canyon Passes, Alpine Peaks & Ore-Ledge Overlooks.
// Extends RS.Mountains with biome-border mountain chains, navigable canyon passes
// framed by stone pass_arch gateways and trail pass_cairn beacons, towering alpine
// peaks, and high-value mining ore_ledge overlooks tucked along mountain shoulders.
// Loaded right after js/data.js so regions.js, world.js, scene3d.js and discovery.js
// all share one unified mountain/pass layout.
(function () {
  'use strict';
  const RS = window.RS = window.RS || {};
  const MT = RS.Mountains;
  if (!MT) return;

  const FOOT_PAD = MT.FOOT_PAD || 340;
  const STEP1 = MT.STEP1 || 130;
  const BENCH = MT.BENCH || 60;
  const STEP2 = MT.STEP2 || 110;
  const RIDGE_FOOT_R = 184.8;
  const PEAK_FOOT_R = 350.6;
  const PIECE_LEN = 960;

  function polySegments(pts) {
    const segs = [];
    let cum = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 1) continue;
      segs.push({
        ax: a[0], ay: a[1], bx: b[0], by: b[1], l: l, start: cum,
        ux: (b[0] - a[0]) / l, uy: (b[1] - a[1]) / l
      });
      cum += l;
    }
    return { segs: segs, total: cum };
  }

  function segAt(segs, t) {
    for (let i = 0; i < segs.length; i++) {
      if (t >= segs[i].start && t < segs[i].start + segs[i].l) return segs[i];
    }
    return segs[segs.length - 1];
  }

  function pointOnPoly(segs, total, t) {
    if (t <= 0) return [segs[0].ax, segs[0].ay];
    if (t >= total) {
      const s = segs[segs.length - 1];
      return [s.bx, s.by];
    }
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (t >= s.start && t < s.start + s.l) {
        const u = (t - s.start) / s.l;
        return [s.ax + (s.bx - s.ax) * u, s.ay + (s.by - s.ay) * u];
      }
    }
    const s = segs[segs.length - 1];
    return [s.bx, s.by];
  }

  function offsetPolyline(pts, side, offset) {
    const out = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      let nx = 0, ny = 0;
      if (i > 0) {
        const a = pts[i - 1], b = pts[i];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
        nx += side === 'left' ? uy : -uy;
        ny += side === 'left' ? -ux : ux;
      }
      if (i < n - 1) {
        const a = pts[i], b = pts[i + 1];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
        nx += side === 'left' ? uy : -uy;
        ny += side === 'left' ? -ux : ux;
      }
      const nl = Math.hypot(nx, ny) || 1;
      nx /= nl; ny /= nl;
      out.push([pts[i][0] + nx * offset, pts[i][1] + ny * offset]);
    }
    return out;
  }

  function nearestOnPoly(pts, x, y) {
    let best = Infinity, bx = 0, by = 0, ang = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0], ay = pts[i][1], cx = pts[i + 1][0], cy = pts[i + 1][1];
      const dx = cx - ax, dy = cy - ay;
      const l2 = dx * dx + dy * dy;
      let t = l2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      const px = ax + dx * t, py = ay + dy * t;
      const d = Math.hypot(px - x, py - y);
      if (d < best) { best = d; bx = px; by = py; ang = Math.atan2(dy, dx); }
    }
    return { x: bx, y: by, d: best, ang: ang };
  }

  function faceRoadRot(road, x, y) {
    const q = nearestOnPoly(road, x, y);
    const dx = q.x - x, dy = q.y - y;
    const l = Math.hypot(dx, dy) || 1;
    return Math.atan2(dx / l, -dy / l);
  }

  function prepRange(def) {
    const pp = polySegments(def.pts);
    const len = pp.total;
    const n = Math.max(1, Math.ceil(len / PIECE_LEN));
    const pieceLen = len / n;
    const pieceScale = pieceLen / PIECE_LEN;
    const footprintReach = RIDGE_FOOT_R * pieceScale;
    const foot = footprintReach + FOOT_PAD;
    const reach = foot + STEP1 + BENCH + STEP2;
    const pieces = [];
    for (let k = 0; k < n; k++) {
      const t0 = k * pieceLen, t1 = (k + 1) * pieceLen;
      const p0 = pointOnPoly(pp.segs, len, t0);
      const p1 = pointOnPoly(pp.segs, len, t1);
      const sMid = segAt(pp.segs, Math.max(0, Math.min(len - 1e-6, (t0 + t1) * 0.5)));
      const ang = Math.atan2(sMid.uy, sMid.ux);
      pieces.push({
        k: k, x: (p0[0] + p1[0]) * 0.5, y: (p0[1] + p1[1]) * 0.5,
        sx: p0[0], sy: p0[1], ex: p1[0], ey: p1[1],
        rot: ang, scale: pieceScale
      });
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < pp.segs.length; i++) {
      const s = pp.segs[i];
      if (s.ax < x0) x0 = s.ax; if (s.bx < x0) x0 = s.bx;
      if (s.ay < y0) y0 = s.ay; if (s.by < y0) y0 = s.by;
      if (s.ax > x1) x1 = s.ax; if (s.bx > x1) x1 = s.bx;
      if (s.ay > y1) y1 = s.ay; if (s.by > y1) y1 = s.by;
    }
    return {
      id: def.id, name: def.name, snow: !!def.snow, H: def.H,
      pts: def.pts, segs: pp.segs, len: len, n: n,
      pieceLen: pieceLen, pieceScale: pieceScale,
      footprintReach: footprintReach, foot: foot, reach: reach,
      pieces: pieces,
      bbox: { x0: x0 - reach, y0: y0 - reach, x1: x1 + reach, y1: y1 + reach },
      model: def.snow ? 'mountains/mountain_ridge_snow' : 'mountains/mountain_ridge'
    };
  }

  function prepPeak(def) {
    const scale = def.scale || 1;
    const footprintReach = PEAK_FOOT_R;
    const foot = footprintReach * scale + FOOT_PAD;
    const reach = foot + STEP1 + BENCH + STEP2;
    return {
      id: def.id, name: def.name, snow: !!def.snow, H: def.H,
      x: def.x, y: def.y, scale: scale,
      footprintReach: footprintReach, foot: foot, reach: reach,
      bbox: { x0: def.x - reach, y0: def.y - reach, x1: def.x + reach, y1: def.y + reach },
      model: def.snow ? 'mountains/mountain_peak_snow' : 'mountains/mountain_peak'
    };
  }

  function buildPass(def) {
    const road = def.road;
    const walls = [];
    for (let wi = 0; wi < def.walls.length; wi++) {
      const w = def.walls[wi];
      const sub = road.slice(w.from, w.to);
      const poly = offsetPolyline(sub, w.side, w.offset);
      const pp = polySegments(poly);
      const n = Math.max(1, Math.ceil(pp.total / w.authLen));
      const pieceLen = pp.total / n;
      const scale = pieceLen / w.authLen;
      const pieces = [];
      for (let k = 0; k < n; k++) {
        const t0 = k * pieceLen, t1 = (k + 1) * pieceLen;
        const p0 = pointOnPoly(pp.segs, pp.total, t0);
        const p1 = pointOnPoly(pp.segs, pp.total, t1);
        const sMid = segAt(pp.segs, Math.max(0, Math.min(pp.total - 1e-6, (t0 + t1) * 0.5)));
        const ang = Math.atan2(sMid.uy, sMid.ux);
        const rot = w.side === 'left' ? ang + Math.PI : ang;
        const cx = (p0[0] + p1[0]) * 0.5, cy = (p0[1] + p1[1]) * 0.5;
        pieces.push({
          x: cx, y: cy, sx: p0[0], sy: p0[1], ex: p1[0], ey: p1[1],
          rot: rot, scale: scale, ang: ang
        });
        MT.pads.push({
          x: cx, y: cy,
          core: pieceLen / 2 + w.footprintR * scale + 40,
          fade: 130, kind: 'wall', id: w.name
        });
      }
      walls.push({
        name: w.name, model: w.model, side: w.side, poly: poly, pieces: pieces,
        colliderR: w.footprintR * scale, colliderStep: 90, tint: w.tint || null
      });
    }
    const arches = [];
    for (let i = 0; i < def.arches.length; i++) {
      const a = def.arches[i];
      const rot = (a.rot === null || a.rot === undefined) ? nearestOnPoly(road, a.x, a.y).ang : a.rot;
      const cs = Math.cos(rot), sn = Math.sin(rot);
      const piers = [];
      for (let side = -1; side <= 1; side += 2) {
        piers.push({
          x: a.x + side * 170 * a.scale * (-sn),
          y: a.y + side * 170 * a.scale * cs,
          r: 62 * a.scale * 1.05
        });
      }
      arches.push({ model: a.model, x: a.x, y: a.y, scale: a.scale, rot: rot, piers: piers, tint: a.tint || null });
    }
    const cairns = [];
    for (let i = 0; i < def.cairns.length; i++) {
      const c = def.cairns[i];
      cairns.push({
        model: c.model, x: c.x, y: c.y, scale: c.scale,
        rot: faceRoadRot(road, c.x, c.y),
        fireH: 168 * c.scale, glowMul: c.glowMul || 1.4,
        colliderR: 86 * c.scale * 0.85
      });
    }
    const rockFaces = [];
    for (let i = 0; i < (def.rockFaces || []).length; i++) {
      const r = def.rockFaces[i];
      rockFaces.push({
        model: r.model, x: r.x, y: r.y, scale: r.scale,
        rot: faceRoadRot(road, r.x, r.y),
        colliderR: 184.6 * r.scale * 0.9, tint: r.tint || null
      });
    }
    const oreLedges = [];
    for (let i = 0; i < (def.oreLedges || []).length; i++) {
      const o = def.oreLedges[i];
      oreLedges.push({
        model: o.model, x: o.x, y: o.y, scale: o.scale,
        rot: faceRoadRot(road, o.x, o.y),
        colliderR: 133.2 * o.scale * 0.9, tint: o.tint || null
      });
    }
    const plateauLedges = [];
    for (let i = 0; i < (def.plateauLedges || []).length; i++) {
      const p = def.plateauLedges[i];
      plateauLedges.push({
        model: p.model, x: p.x, y: p.y, scale: p.scale,
        rot: 0.35 + i * 1.27,
        colliderR: 144.7 * p.scale * 0.9, tint: p.tint || null
      });
    }
    return {
      id: def.id, name: def.name, road: road,
      walls: walls, arches: arches, cairns: cairns,
      rockFaces: rockFaces, oreLedges: oreLedges, plateauLedges: plateauLedges
    };
  }

  // ==========================================================================
  // 1. BIOME-BORDER MOUNTAIN CHAINS (terraced ridge GLBs + terrain elevation)
  // Pieces near any pad or road are skipped automatically by _buildMountains,
  // carving natural gateways while framing every major biome frontier.
  // ==========================================================================
  const EXTRA_RANGES = [
    // Completes the northwest alpine rim along Oldwood Pines (west of north_wall).
    {
      id: 'oldwood_north_wall', name: 'Oldwood Crown Wall', snow: false, H: 270,
      pts: [[180, 145], [1500, 130], [2850, 150], [4500, 140], [5650, 155], [7100, 140], [8600, 150], [10250, 145]]
    },
    // North-south alpine divide framing the Oldwood Pines <-> Frostpeak Foothills border.
    {
      id: 'pinecrest_divide', name: 'Pinecrest Divide', snow: true, H: 340,
      pts: [[8050, 4150], [8850, 4220], [9550, 4250]]
    },
    // Sweeping highland escarpment framing the Frostpeak Foothills <-> Ruined Haven border.
    {
      id: 'highland_scarp_west', name: 'Highstone Escarpment', snow: false, H: 300,
      pts: [[11350, 4980], [12650, 5200], [13950, 5420]]
    },
    {
      id: 'highland_scarp_east', name: 'Emberwatch Spine', snow: true, H: 345,
      pts: [[17650, 5960], [19150, 6080], [20650, 6160], [22950, 6320]]
    },
    // Sunward eastern frontier spur above Emberwatch Gorge & Frostpeak Mine.
    {
      id: 'sunward_spur', name: 'Sunward Frontier Spur', snow: true, H: 360,
      pts: [[22150, 2750], [22650, 3850], [23150, 4950]]
    },
    // Rocky mountain bluff framing the Oldwood Pines <-> Mirebog western border.
    {
      id: 'mire_ridge_west', name: 'Westwood Cragwall', snow: false, H: 265,
      pts: [[1150, 9150], [1950, 9350], [2650, 9550]]
    },
    // Southern divide framing Mirebog <-> Ruined Haven south of The Ossuary.
    {
      id: 'mire_divide_south', name: 'Sunken Divide', snow: false, H: 260,
      pts: [[8950, 13250], [8860, 14350], [8760, 15450]]
    },
    // Coastal granite bluffs framing Ruined Haven <-> Silverwater Shore in the southeast.
    {
      id: 'silverwater_bluffs', name: 'Silverwater Headlands', snow: false, H: 280,
      pts: [[20600, 12450], [21200, 12750], [21700, 13000]]
    },
  ];

  // ==========================================================================
  // 2. ICONIC ALPINE PEAKS (craggy summit GLBs + towering terrain humps)
  // ==========================================================================
  const EXTRA_PEAKS = [
    { id: 'oldwood_spire',    name: 'Oldwood Spire',    snow: false, H: 430, x: 1650,  y: 1200,  scale: 0.96 },
    { id: 'pinecrest_horn',   name: 'Pinecrest Horn',   snow: true,  H: 470, x: 20700, y: 900,  scale: 0.95 },
    { id: 'sunward_crown',    name: 'Sunward Crown',    snow: true,  H: 510, x: 22550, y: 3850,  scale: 1.05 },
    { id: 'mirewatch_tor',    name: 'Mirewatch Tor',    snow: false, H: 410, x: 8850,  y: 14650, scale: 0.92 },
    { id: 'silverwater_head', name: 'Silverwater Head', snow: false, H: 420, x: 21100, y: 12650, scale: 0.94 },
    { id: 'ashen_tooth',      name: 'Ashen Tooth',      snow: false, H: 440, x: 13900, y: 14950, scale: 0.95 },
  ];

  // ==========================================================================
  // 3. NAVIGABLE CANYON PASSES (dual cliff_wall corridors + stone pass_arch
  //    gateways + trail pass_cairn fire beacons + tucked ore_ledge overlooks)
  // Wall offsets are 230–245 px from centerline (colliderR ~110–130), leaving
  // >= 200 px wide unobstructed navigable floor (~6.5x player diameter).
  // ==========================================================================
  const EXTRA_PASSES = [
    // Pinecrest Gap: winds east-west through the Pinecrest Divide between
    // Oldwood Pines and Frostpeak Foothills.
    {
      id: 'pinecrest_gap', name: 'Pinecrest Gap',
      road: [
        [9600, 2680], [9920, 2760], [10240, 2830], [10560, 2890],
        [10880, 2940], [11180, 2990]
      ],
      walls: [
        { name: 'Pinecrest Gap North Wall', model: 'mountains/cliff_wall_tall', side: 'left',  offset: 245, from: 1, to: 5, authLen: 540, footprintR: 130, tint: { color: '#d4dce4', alpha: 0.16 } },
        { name: 'Pinecrest Gap South Wall', model: 'mountains/cliff_wall',      side: 'right', offset: 235, from: 1, to: 5, authLen: 480, footprintR: 110, tint: { color: '#d7d1c2', alpha: 0.15 } },
      ],
      arches: [
        { model: 'mountains/pass_arch', x: 10240, y: 2830, scale: 0.92, rot: null, tint: { color: '#cfd6dc', alpha: 0.14 } },
      ],
      cairns: [
        { model: 'mountains/pass_cairn', x: 9790,  y: 2560, scale: 0.85, glowMul: 1.45 },
        { model: 'mountains/pass_cairn', x: 10740, y: 3060, scale: 0.85, glowMul: 1.45 },
      ],
      rockFaces: [],
      oreLedges: [
        { model: 'mountains/ore_ledge', x: 10080, y: 3180, scale: 0.88, tint: { color: '#cbd2d8', alpha: 0.12 } },
        { model: 'mountains/ore_ledge', x: 10860, y: 2540, scale: 0.90, tint: { color: '#cbd2d8', alpha: 0.12 } },
      ],
      plateauLedges: [
        { model: 'mountains/plateau_ledge', x: 10480, y: 3260, scale: 0.85, tint: { color: '#9ec477', alpha: 0.10 } },
      ],
    },

    // Emberwatch Gorge: dramatic alpine canyon descending from the eastern
    // Frostpeak shoulders down toward Emberwatch Gate & Ruined Haven.
    {
      id: 'emberwatch_gorge', name: 'Emberwatch Gorge',
      road: [
        [21480, 4250], [21660, 4620], [21820, 5000], [21940, 5380],
        [22020, 5780], [22060, 6180]
      ],
      walls: [
        { name: 'Emberwatch Gorge East Wall', model: 'mountains/cliff_wall_tall', side: 'left',  offset: 245, from: 1, to: 5, authLen: 540, footprintR: 130, tint: { color: '#d0dae4', alpha: 0.18 } },
        { name: 'Emberwatch Gorge West Wall', model: 'mountains/cliff_wall',      side: 'right', offset: 235, from: 1, to: 5, authLen: 480, footprintR: 110, tint: { color: '#d4cdc0', alpha: 0.16 } },
      ],
      arches: [
        { model: 'mountains/pass_arch', x: 21820, y: 5000, scale: 0.94, rot: null, tint: { color: '#ccd5de', alpha: 0.15 } },
      ],
      cairns: [
        { model: 'mountains/pass_cairn', x: 21420, y: 4460, scale: 0.88, glowMul: 1.55 },
        { model: 'mountains/pass_cairn', x: 22190, y: 5950, scale: 0.86, glowMul: 1.50 },
      ],
      rockFaces: [],
      oreLedges: [
        { model: 'mountains/ore_ledge', x: 21450, y: 5180, scale: 0.92, tint: { color: '#c8d0d8', alpha: 0.12 } },
        { model: 'mountains/ore_ledge', x: 22360, y: 4720, scale: 0.90, tint: { color: '#c8d0d8', alpha: 0.12 } },
      ],
      plateauLedges: [
        { model: 'mountains/plateau_ledge', x: 22380, y: 5560, scale: 0.86, tint: { color: '#d5e0ea', alpha: 0.12 } },
      ],
    },

    // Westwood Notch: tactical rocky canyon threading the Oldwood Pines <->
    // Mirebog border west of the main river valley.
    {
      id: 'westwood_notch', name: 'Westwood Notch',
      road: [
        [2960, 7250], [3030, 7560], [3100, 7880], [3160, 8200],
        [3220, 8520], [3280, 8820]
      ],
      walls: [
        { name: 'Westwood Notch East Wall', model: 'mountains/cliff_wall', side: 'left',  offset: 235, from: 1, to: 5, authLen: 480, footprintR: 110, tint: { color: '#c7c1b0', alpha: 0.16 } },
        { name: 'Westwood Notch West Wall', model: 'mountains/cliff_wall', side: 'right', offset: 235, from: 1, to: 5, authLen: 480, footprintR: 110, tint: { color: '#c7c1b0', alpha: 0.16 } },
      ],
      arches: [
        { model: 'mountains/pass_arch', x: 3100, y: 7880, scale: 0.90, rot: null, tint: { color: '#c4bfb0', alpha: 0.14 } },
      ],
      cairns: [
        { model: 'mountains/pass_cairn', x: 2860, y: 7410, scale: 0.84, glowMul: 1.40 },
        { model: 'mountains/pass_cairn', x: 3390, y: 8650, scale: 0.84, glowMul: 1.40 },
      ],
      rockFaces: [],
      oreLedges: [
        { model: 'mountains/ore_ledge', x: 2740, y: 8080, scale: 0.88, tint: { color: '#c4beae', alpha: 0.12 } },
        { model: 'mountains/ore_ledge', x: 3520, y: 7700, scale: 0.86, tint: { color: '#c4beae', alpha: 0.12 } },
      ],
      plateauLedges: [
        { model: 'mountains/plateau_ledge', x: 3510, y: 8340, scale: 0.84, tint: { color: '#8eb269', alpha: 0.12 } },
      ],
    },

    // Silverwater Cut: coastal granite pass descending from eastern Ruined
    // Haven down to Silverwater Shore and Duskwood Gate.
    {
      id: 'silverwater_cut', name: 'Silverwater Cut',
      road: [
        [22460, 10520], [22520, 10880], [22580, 11260], [22620, 11640],
        [22620, 12020], [22560, 12400], [22480, 12760]
      ],
      walls: [
        { name: 'Silverwater Cut East Wall', model: 'mountains/cliff_wall_tall', side: 'left',  offset: 245, from: 1, to: 6, authLen: 540, footprintR: 130, tint: { color: '#d9d0bd', alpha: 0.15 } },
        { name: 'Silverwater Cut West Wall', model: 'mountains/cliff_wall',      side: 'right', offset: 235, from: 1, to: 6, authLen: 480, footprintR: 110, tint: { color: '#d9d0bd', alpha: 0.15 } },
      ],
      arches: [
        { model: 'mountains/pass_arch', x: 22580, y: 11260, scale: 0.92, rot: null, tint: { color: '#d8cfbc', alpha: 0.14 } },
      ],
      cairns: [
        { model: 'mountains/pass_cairn', x: 22320, y: 10680, scale: 0.86, glowMul: 1.45 },
        { model: 'mountains/pass_cairn', x: 22340, y: 12580, scale: 0.86, glowMul: 1.50 },
      ],
      rockFaces: [],
      oreLedges: [
        { model: 'mountains/ore_ledge', x: 22210, y: 11520, scale: 0.90, tint: { color: '#d4cab6', alpha: 0.12 } },
        { model: 'mountains/ore_ledge', x: 22950, y: 11920, scale: 0.88, tint: { color: '#d4cab6', alpha: 0.12 } },
      ],
      plateauLedges: [
        { model: 'mountains/plateau_ledge', x: 22940, y: 10980, scale: 0.85, tint: { color: '#9ec178', alpha: 0.10 } },
      ],
    },
  ];

  // ==========================================================================
  // 4. TUCKED MOUNTAIN-SHOULDER MINING OVERLOOKS
  // Standalone high-value ore_ledge overlooks tucked along mountain shoulders
  // outside the main road ribbons, each with a clear walkable apron & cairn.
  // ==========================================================================
  const SHOULDER_OVERLOOKS = [
    {
      id: 'oldwood_crown_overlook', name: 'Oldwood Crown Ore Ledge', tier: 2,
      x: 2150, y: 950, rot: 2.35, scale: 0.90,
      apronX: 2310, apronY: 1090,
      cairn: { x: 2430, y: 980, scale: 0.72 },
      tint: { color: '#cfc8b6', alpha: 0.12 }
    },
    {
      id: 'pinecrest_north_overlook', name: 'Pinecrest Vein Overlook', tier: 3,
      x: 10400, y: 1750, rot: 2.15, scale: 0.92,
      apronX: 10560, apronY: 1870,
      cairn: { x: 10640, y: 1720, scale: 0.75 },
      tint: { color: '#d4dfe8', alpha: 0.14 }
    },
    {
      id: 'sunward_crown_overlook', name: 'Sunward Runite Ledge', tier: 3,
      x: 21980, y: 3680, rot: -1.15, scale: 0.94,
      apronX: 21800, apronY: 3790,
      cairn: { x: 21780, y: 3560, scale: 0.78 },
      tint: { color: '#d2dee8', alpha: 0.14 }
    },
    {
      id: 'highstone_scarp_overlook', name: 'Highstone Escarpment Ledge', tier: 2,
      x: 12650, y: 5660, rot: 3.05, scale: 0.88,
      apronX: 12660, apronY: 5840,
      cairn: { x: 12840, y: 5750, scale: 0.72 },
      tint: { color: '#cfc7b5', alpha: 0.12 }
    },
    {
      id: 'mirewatch_tor_overlook', name: 'Mirewatch Crag Overlook', tier: 2,
      x: 9290, y: 14280, rot: 1.90, scale: 0.88,
      apronX: 9470, apronY: 14210,
      cairn: { x: 9430, y: 14410, scale: 0.72 },
      tint: { color: '#c4bfb0', alpha: 0.12 }
    },
    {
      id: 'ashen_tooth_overlook', name: 'Ashen Tooth Mithril Ledge', tier: 3,
      x: 14350, y: 14560, rot: 0.85, scale: 0.90,
      apronX: 14520, apronY: 14440,
      cairn: { x: 14210, y: 14390, scale: 0.74 },
      tint: { color: '#d2cab8', alpha: 0.12 }
    },
  ];

  // Register new ranges, peaks and passes into RS.Mountains immediately so
  // elevation queries, PATH_LINES, regions.js, discovery.js and _buildMountains
  // all pick them up without duplicating any engine logic.
  const addedRanges = [];
  for (let i = 0; i < EXTRA_RANGES.length; i++) {
    const rg = prepRange(EXTRA_RANGES[i]);
    MT.ranges.push(rg);
    addedRanges.push(rg);
  }
  const addedPeaks = [];
  for (let i = 0; i < EXTRA_PEAKS.length; i++) {
    const pk = prepPeak(EXTRA_PEAKS[i]);
    MT.peaks.push(pk);
    addedPeaks.push(pk);
  }
  const addedPasses = [];
  for (let i = 0; i < EXTRA_PASSES.length; i++) {
    const ps = buildPass(EXTRA_PASSES[i]);
    MT.passes.push(ps);
    addedPasses.push(ps);
  }

  // Precompute canyon corridor bounding boxes for fast terrain rock shading in scene3d.js.
  const CANYON_SEGS = [];
  for (let i = 0; i < MT.passes.length; i++) {
    const rd = MT.passes[i].road;
    if (!rd || rd.length < 2) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < rd.length; k++) {
      if (rd[k][0] < x0) x0 = rd[k][0];
      if (rd[k][1] < y0) y0 = rd[k][1];
      if (rd[k][0] > x1) x1 = rd[k][0];
      if (rd[k][1] > y1) y1 = rd[k][1];
    }
    CANYON_SEGS.push({ road: rd, x0: x0 - 340, y0: y0 - 340, x1: x1 + 340, y1: y1 + 340 });
  }

  // Returns rocky canyon-floor / overlook-apron overlay strength (0..0.72) for
  // scene3d.js terrain vertex colouring so passes read as carved stone corridors.
  function canyonRockAt(x, y) {
    let best = 0;
    for (let i = 0; i < CANYON_SEGS.length; i++) {
      const cg = CANYON_SEGS[i];
      if (x < cg.x0 || x > cg.x1 || y < cg.y0 || y > cg.y1) continue;
      const q = nearestOnPoly(cg.road, x, y);
      if (q.d < 310) {
        const u = 1 - Math.max(0, (q.d - 110) / 200);
        const s = u * u * (3 - 2 * u) * 0.62;
        if (s > best) best = s;
      }
    }
    for (let i = 0; i < SHOULDER_OVERLOOKS.length; i++) {
      const ov = SHOULDER_OVERLOOKS[i];
      const d = Math.hypot(x - ov.x, y - ov.y);
      if (d < 290) {
        const u = 1 - Math.max(0, (d - 95) / 195);
        const s = u * u * (3 - 2 * u) * 0.68;
        if (s > best) best = s;
      }
    }
    return best;
  }

  // Surgical world-build hook invoked by World.prototype._generate right after
  // _buildMountains(seed). Places standalone shoulder ore_ledge overlooks and
  // guiding trail cairns while guaranteeing every apron and road stays clear.
  function build(world, seed) {
    if (!world || world.isDungeon) return;
    world.mountainOverlooks = [];
    const pathNear = (RS.World && RS.World.pathNear) ? RS.World.pathNear : function () { return false; };

    for (let i = 0; i < SHOULDER_OVERLOOKS.length; i++) {
      const ov = SHOULDER_OVERLOOKS[i];
      const colR = 133.2 * ov.scale * 0.88;
      if (!MT.padClear(ov.x, ov.y, colR + 12)) continue;
      if (pathNear(ov.x, ov.y, colR + 90)) continue;
      if (world.riverNear && world.riverNear(ov.x, ov.y, colR + 60)) continue;
      if (world.lakeNear && world.lakeNear(ov.x, ov.y, colR + 60)) continue;

      world._addProp('mountains/ore_ledge', ov.x, ov.y, ov.scale, {
        rot: ov.rot,
        tint: ov.tint || null,
        shadow: { rx: 92 * ov.scale, ry: 20, ox: 2, oy: 5, alpha: 0.30 },
      });
      world._addCollider({ x: ov.x, y: ov.y, r: colR, mt: true });
      if (world.mountainProps) {
        world.mountainProps.push({ kind: 'ore', id: ov.id, x: ov.x, y: ov.y, r: colR });
      }

      if (ov.cairn && !pathNear(ov.cairn.x, ov.cairn.y, 95) && MT.padClear(ov.cairn.x, ov.cairn.y, 70)) {
        const c = ov.cairn;
        const cColR = 86 * c.scale * 0.80;
        world._addFire('mountains/pass_cairn', c.x, c.y, c.scale, 'brazier', 1, {
          fireH: 168 * c.scale,
          glowMul: 1.35,
          rot: ov.rot + Math.PI,
          r: cColR,
          tint: { color: '#cbd4dd', alpha: 0.12 },
        });
        const cc = world.colliders[world.colliders.length - 1];
        if (cc) cc.mt = true;
        if (world.mountainProps) {
          world.mountainProps.push({ kind: 'cairn', id: ov.id, x: c.x, y: c.y, r: cColR });
        }
      }

      world.mountainOverlooks.push({
        id: ov.id, name: ov.name, tier: ov.tier,
        x: ov.x, y: ov.y, apronX: ov.apronX, apronY: ov.apronY
      });
    }
  }

  RS.WorldMountains = {
    EXTRA_RANGES: EXTRA_RANGES,
    EXTRA_PEAKS: EXTRA_PEAKS,
    EXTRA_PASSES: EXTRA_PASSES,
    SHOULDER_OVERLOOKS: SHOULDER_OVERLOOKS,
    addedRanges: addedRanges,
    addedPeaks: addedPeaks,
    addedPasses: addedPasses,
    canyonRockAt: canyonRockAt,
    build: build,
  };
})();
