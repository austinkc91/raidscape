// Raidscape — World Biomes: smooth biome border transition bands, organic
// tree clearings, rock outcrops, fallen logs, mushroom rings, wildflower
// patches, and environmental storytelling across all 6 sunlit OSRS zones:
//   1. Wildflower Sunlit Meadows (Heartland / Ruined Haven)
//   2. Dense Ancient Oak & Pine Groves (Oldwood Pines)
//   3. Misty Moss Swamp (Mirebog)
//   4. Redrock Canyon Scrub (Eastern Canyon Escarpment)
//   5. Snow-Dusted Highland Pines (Frostpeak Foothills)
//   6. Scorched Wilderness Ashlands (Northern Wilderness past ditch y=4600)
//
// Modular helper invoked by World.prototype._generate (after WorldDensity) and
// by scene3d.js (terrainNode + buildVegScatter). Keeps roads, extraction routes,
// village gates, camps, and combat sightlines clear, and feeds all 3D flora into
// scene3d's existing chunked InstancedMesh buckets (zero extra draw calls).
(function () {
  'use strict';
  const RS = window.RS = window.RS || {};

  // ---- deterministic math & value noise (allocation-free) ----
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function smoothstep(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function hash2(x, y, s) {
    let h = Math.imul((x | 0) ^ 0x9e3779b9, 0x85ebca6b);
    h = Math.imul(h ^ ((y | 0) + (s | 0)), 0xc2b2ae35);
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }

  function vnoise(x, y, scale, seed) {
    const sx = x / scale, sy = y / scale;
    const ix = Math.floor(sx), iy = Math.floor(sy);
    const fx = sx - ix, fy = sy - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy, seed);
    const b = hash2(ix + 1, iy, seed);
    const c = hash2(ix, iy + 1, seed);
    const d = hash2(ix + 1, iy + 1, seed);
    return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
  }

  function mulberry32(a) {
    a = a >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- smooth sub-biome influence weights (0..1, noise-warped borders) ----
  // Wilderness Ashlands: north-east badlands (x >= 13200, y <= 4600) with a
  // ~520px noise-warped transition band across the Wilderness ditch.
  function ashlandWeight(x, y) {
    const n = (vnoise(x, y, 640, 811) - 0.5) * 420 + (vnoise(x, y, 260, 823) - 0.5) * 140;
    const wy = smoothstep((4720 - (y + n * 0.7)) / 680);
    const wx = smoothstep(((x + n * 0.85) - 12950) / 760);
    return wy * wx;
  }

  // Redrock Canyon Scrub: warm sunlit terracotta/ochre mesa & canyon belt
  // along the eastern escarpment (x > 17600, y 5200..12800), smoothly
  // transitioning into Heartland meadows (west), Frostpeak (north), and Shore (south).
  function redrockWeight(x, y) {
    const n = (vnoise(x, y, 720, 419) - 0.5) * 520 + (vnoise(x, y, 290, 431) - 0.5) * 160;
    const wx = smoothstep(((x + n) - 17500) / 1400);
    const wn = smoothstep(((y + n * 0.6) - 5100) / 1100);
    const ws = smoothstep((12950 - (y + n * 0.6)) / 1100);
    return wx * wn * ws;
  }

  // Snow-Dusted Highland Pines: Frostpeak Foothills north of y=5600, outside
  // the deep scorched ashlands.
  function snowHighlandWeight(x, y) {
    const n = (vnoise(x, y, 680, 613) - 0.5) * 480;
    const wy = smoothstep((5750 - (y + n * 0.75)) / 1050);
    const wx = smoothstep(((x + n * 0.65) - 9800) / 950);
    const ash = ashlandWeight(x, y);
    return clamp(wy * wx * (1 - ash * 0.92), 0, 1);
  }

  // Sunlit Wildflower Meadows: lush open glades across Heartland / Ruined Haven,
  // tapering softly into Oldwood Pines, Mirebog, Highlands, Redrock, and Shore.
  function meadowWeight(x, y) {
    const n = (vnoise(x, y, 820, 211) - 0.5) * 580 + (vnoise(x, y, 310, 227) - 0.5) * 180;
    const wx0 = smoothstep(((x + n * 0.7) - 8200) / 1200);
    const wx1 = smoothstep((18400 - (x + n * 0.7)) / 1300);
    const wy0 = smoothstep(((y + n * 0.6) - 5200) / 1100);
    const wy1 = smoothstep((12900 - (y + n * 0.6)) / 1100);
    const patch = 0.45 + 0.55 * smoothstep((vnoise(x, y, 540, 239) - 0.25) / 0.55);
    return clamp(wx0 * wx1 * wy0 * wy1 * patch, 0, 1);
  }

  // Misty Moss Swamp transition band: Mirebog interior + soft mossy fringe.
  function swampWeight(x, y) {
    const n = (vnoise(x, y, 640, 509) - 0.5) * 460;
    const wx = smoothstep((9250 - (x + n * 0.8)) / 1050);
    const wy = smoothstep(((y + n * 0.7) - 7350) / 1050);
    return wx * wy;
  }

  // ---- linear sRGB colour palette cache for terrainNode blending ----
  const _lin = {};
  function linColor(hex) {
    let c = _lin[hex];
    if (!c) {
      if (window.THREE && THREE.Color) {
        const col = new THREE.Color();
        col.setStyle(hex);
        c = [col.r, col.g, col.b];
      } else {
        const v = parseInt(hex.slice(1), 16);
        c = [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
      }
      _lin[hex] = c;
    }
    return c;
  }

  // ---- 1. Terrain Node Blending Hook (called once per vertex at load) ----
  function blendTerrainNode(x, y, tn, TILE) {
    if (!tn) return tn;
    let r = tn.r, g = tn.g, b = tn.b;

    const wAsh = ashlandWeight(x, y);
    const wRed = redrockWeight(x, y);
    const wSnow = snowHighlandWeight(x, y);
    const wMead = meadowWeight(x, y);
    const wSwamp = swampWeight(x, y);

    // Sunlit wildflower meadow pockets: warm golden-clover sunlight wash
    if (wMead > 0.04) {
      const mNoise = vnoise(x, y, 360, 271);
      const t = wMead * (0.14 + 0.16 * mNoise);
      const mc = linColor('#92c646');
      r = lerp(r, mc[0], t);
      g = lerp(g, mc[1], t);
      b = lerp(b, mc[2], t);
    }

    // Misty moss swamp border wash: rich mossy olive-emerald fringe
    if (wSwamp > 0.04 && wSwamp < 0.88) {
      const bNoise = vnoise(x, y, 340, 523);
      const band = Math.sin(wSwamp * Math.PI) * (0.20 + 0.18 * bNoise);
      const sc = linColor('#486f3e');
      r = lerp(r, sc[0], band);
      g = lerp(g, sc[1], band);
      b = lerp(b, sc[2], band);
      if (TILE && band > tn.altW && TILE.moss !== undefined) {
        tn.tile2 = TILE.moss;
        tn.altW = clamp(band * 1.15, 0, 0.78);
      }
    }

    // Redrock canyon scrub: sunlit terracotta / warm sandstone ochre + arid rock
    if (wRed > 0.04) {
      const rn = vnoise(x, y, 420, 443);
      const rn2 = vnoise(x, y, 180, 457);
      const cSoil = linColor('#b96d42');
      const cOchre = linColor('#cc8852');
      const tr = clamp(wRed * (0.58 + 0.24 * rn), 0, 0.86);
      const rr = lerp(cSoil[0], cOchre[0], rn2);
      const rg = lerp(cSoil[1], cOchre[1], rn2);
      const rb = lerp(cSoil[2], cOchre[2], rn2);
      r = lerp(r, rr, tr);
      g = lerp(g, rg, tr);
      b = lerp(b, rb, tr);
      if (TILE && wRed > 0.22) {
        const rockW = clamp(wRed * (0.45 + 0.35 * rn), 0, 0.85);
        if (rockW > tn.altW) {
          tn.tile2 = rn > 0.52 ? TILE.stone : TILE.dirt;
          tn.altW = rockW;
        }
      }
    }

    // Snow-dusted highland pine ridges: crisp frost-flecked alpine grass & snow pockets
    if (wSnow > 0.05) {
      const sn = vnoise(x, y, 390, 641);
      const snFine = vnoise(x, y, 170, 653);
      const frost = smoothstep((sn - 0.38) / 0.42) * wSnow;
      if (frost > 0.02) {
        const fc = linColor('#dbe9f5');
        const tf = clamp(frost * (0.48 + 0.24 * snFine), 0, 0.74);
        r = lerp(r, fc[0], tf);
        g = lerp(g, fc[1], tf);
        b = lerp(b, fc[2], tf);
        if (TILE && tf > tn.altW && TILE.plaster !== undefined) {
          tn.tile2 = TILE.plaster;
          tn.altW = clamp(tf * 1.1, 0, 0.82);
        }
      }
    }

    // Scorched Wilderness ashlands: smooth transition across ditch into charcoal
    // volcanic ash, scorched rust earth, and basalt stone flecks
    if (wAsh > 0.03) {
      const an = vnoise(x, y, 380, 853);
      const an2 = vnoise(x, y, 160, 863);
      const cAsh = linColor('#4d4642');
      const cChar = linColor('#3a3330');
      const cEmber = linColor('#6c4b39');
      const ar = lerp(lerp(cAsh[0], cChar[0], an), cEmber[0], smoothstep((an2 - 0.62) / 0.30) * 0.45);
      const ag = lerp(lerp(cAsh[1], cChar[1], an), cEmber[1], smoothstep((an2 - 0.62) / 0.30) * 0.45);
      const ab = lerp(lerp(cAsh[2], cChar[2], an), cEmber[2], smoothstep((an2 - 0.62) / 0.30) * 0.45);
      const ta = clamp(wAsh * (0.76 + 0.18 * an), 0, 0.92);
      r = lerp(r, ar, ta);
      g = lerp(g, ag, ta);
      b = lerp(b, ab, ta);
      if (TILE && wAsh > 0.18) {
        const ashTileW = clamp(wAsh * (0.58 + 0.32 * an), 0, 0.90);
        if (ashTileW > tn.altW) {
          tn.tile2 = an > 0.46 ? TILE.stone : TILE.mud;
          tn.altW = ashTileW;
        }
      }
    }

    tn.r = r; tn.g = g; tn.b = b;
    return tn;
  }

  // ---- 2. Smooth Flora Tint & Sub-Biome Scatter Adjustment ----
  const _tintOut = [1, 1, 1];
  function adjustVegScatter(x, z, biomeId, cat, type, baseTint, rng) {
    let r = baseTint[0], g = baseTint[1], b = baseTint[2];
    const wAsh = ashlandWeight(x, z);
    const wRed = redrockWeight(x, z);
    const wSnow = snowHighlandWeight(x, z);
    const wMead = meadowWeight(x, z);

    // Scorched Wilderness ashlands: suppress lush flowers/ferns, tint remaining
    // tufts/pebbles to charred ash & cinder-brown
    if (wAsh > 0.32) {
      if (type === 'flowerPatch' || type === 'flowerSprig' || type === 'floweringBush' || type === 'fern') {
        if (rng() < wAsh * 1.15) return null;
      }
      if (cat === 'cover' && rng() < wAsh * 0.62) return null;
      const t = clamp(wAsh * 0.85, 0, 0.85);
      r = lerp(r, 0.56, t);
      g = lerp(g, 0.50, t);
      b = lerp(b, 0.46, t);
    }

    // Redrock canyon scrub: warm arid sage & terracotta dust tint
    if (wRed > 0.15) {
      if ((type === 'fern' || type === 'reed') && rng() < wRed * 0.72) return null;
      const t = clamp(wRed * 0.65, 0, 0.65);
      r = lerp(r, 1.14, t);
      g = lerp(g, 0.86, t);
      b = lerp(b, 0.66, t);
    }

    // Snow-dusted highland pines: crisp cool frost highlight
    if (wSnow > 0.15) {
      const t = clamp(wSnow * 0.42, 0, 0.42);
      r = lerp(r, 0.96, t);
      g = lerp(g, 1.04, t);
      b = lerp(b, 1.14, t);
    }

    // Sunlit wildflower meadows: warm golden-green sunlight lift
    if (wMead > 0.20) {
      const t = clamp(wMead * 0.30, 0, 0.30);
      r = lerp(r, 1.10, t);
      g = lerp(g, 1.06, t);
      b = lerp(b, 0.86, t);
    }

    _tintOut[0] = r; _tintOut[1] = g; _tintOut[2] = b;
    return _tintOut;
  }

  // ---- 3. Placement Safety Check (preserves roads, villages, camps, sightlines) ----
  function isClear(world, x, y, colPad, roadPad) {
    const W = world.w || 24000, H = world.h || 16000;
    if (x < 340 || y < 340 || x > W - 340 || y > H - 340) return false;
    if (RS.World && RS.World.pathNear && RS.World.pathNear(x, y, roadPad || 120)) return false;
    if (world.onFlagstone && world.onFlagstone(x, y)) return false;
    if (world.riverNear && world.riverNear(x, y, 220)) return false;
    if (world.lakeNear && world.lakeNear(x, y, 160)) return false;
    if (world.nearLandmark && world.nearLandmark(x, y, 160)) return false;
    if (RS.Mountains && RS.Mountains.elevation && RS.Mountains.elevation(x, y) > 26) return false;
    if (world.spawn) {
      const dx = x - world.spawn.x, dy = y - world.spawn.y;
      if (dx * dx + dy * dy < 680 * 680) return false;
    }
    const villages = world.villages || RS.VILLAGES || [];
    for (let i = 0; i < villages.length; i++) {
      const v = villages[i];
      const rr = (v.r || 420) + 220;
      const dx = x - v.x, dy = y - v.y;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    const fields = world.fields || RS.FIELDS || [];
    for (let i = 0; i < fields.length; i++) {
      const f = fields[i];
      const rr = Math.max(f.rx || 200, f.ry || 150) + 110;
      const dx = x - f.x, dy = y - f.y;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    const zones = world.zones || [];
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      const rr = (z.radius || 84) + 170;
      const dx = x - z.x, dy = y - z.y;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    const lairs = world.bossLairs || [];
    for (let i = 0; i < lairs.length; i++) {
      const l = lairs[i];
      const rr = (l.radius || 120) + 170;
      const dx = x - l.x, dy = y - l.y;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    const camps = (world.packCamps || []).concat(world.mobCamps || []);
    for (let i = 0; i < camps.length; i++) {
      const c = camps[i];
      const rr = (c.radius || 150) + 130;
      const dx = x - c.x, dy = y - c.y;
      if (dx * dx + dy * dy < rr * rr) return false;
    }
    if (world.isBlocked && world.isBlocked(x, y, colPad || 30)) return false;
    return true;
  }

  function pickBiomeTreeSpec(x, y, biomeId, r) {
    const wAsh = ashlandWeight(x, y);
    const wRed = redrockWeight(x, y);
    const wSnow = snowHighlandWeight(x, y);

    if (wAsh > 0.35) {
      return { key: 'props/tree-dead', r: 14, s: 0.40 + r * 0.09, tint: { color: '#453b36', alpha: 0.38 } };
    }
    if (wRed > 0.38) {
      return r < 0.55
        ? { key: 'props/tree-dead', r: 13, s: 0.38 + r * 0.08, tint: { color: '#9e6c45', alpha: 0.28 } }
        : { key: 'props/tree-oak', r: 21, s: 0.39 + r * 0.07, tint: { color: '#9a8448', alpha: 0.26 } };
    }
    if (wSnow > 0.35 || biomeId === 'highlands') {
      if (r < 0.50) return { key: 'props/tree-pine-2', r: 15, s: 0.42 + r * 0.09, tint: { color: '#cde2f6', alpha: 0.36 } };
      if (r < 0.85) return { key: 'props/tree-pine', r: 12, s: 0.40 + r * 0.08, tint: { color: '#cde2f6', alpha: 0.36 } };
      return { key: 'props/tree-dead', r: 13, s: 0.39 + r * 0.07, tint: { color: '#b8cde0', alpha: 0.26 } };
    }
    if (biomeId === 'pines') {
      if (r < 0.44) return { key: 'props/tree-pine', r: 12, s: 0.41 + r * 0.09, tint: { color: '#144428', alpha: 0.22 } };
      if (r < 0.78) return { key: 'props/tree-pine-2', r: 15, s: 0.42 + r * 0.09, tint: { color: '#144428', alpha: 0.22 } };
      if (r < 0.94) return { key: 'props/tree-oak', r: 22, s: 0.44 + r * 0.08, tint: { color: '#1e5028', alpha: 0.16 } };
      return { key: 'props/tree-yew', r: 19, s: 0.42 + r * 0.06, tint: { color: '#194524', alpha: 0.18 } };
    }
    if (biomeId === 'mirebog') {
      if (r < 0.42) return { key: 'props/tree-willow', r: 18, s: 0.42 + r * 0.08, tint: { color: '#5c7238', alpha: 0.30 } };
      if (r < 0.78) return { key: 'props/tree-dead', r: 13, s: 0.40 + r * 0.08, tint: { color: '#786e3c', alpha: 0.30 } };
      return { key: 'props/tree-oak', r: 21, s: 0.42 + r * 0.07, tint: { color: '#5a6e34', alpha: 0.32 } };
    }
    if (biomeId === 'shore') {
      return r < 0.65
        ? { key: 'props/tree-oak', r: 21, s: 0.42 + r * 0.08, tint: { color: '#8ab8a8', alpha: 0.22 } }
        : { key: 'props/tree-willow', r: 18, s: 0.40 + r * 0.07, tint: { color: '#7ea898', alpha: 0.22 } };
    }
    // Heartland / Ruined Haven sunlit meadows
    if (r < 0.56) return { key: 'props/tree-oak', r: 22, s: 0.44 + r * 0.08, tint: { color: '#c8b26a', alpha: 0.12 } };
    if (r < 0.80) return { key: 'props/tree-yew', r: 19, s: 0.42 + r * 0.07, tint: { color: '#88aa4a', alpha: 0.14 } };
    if (r < 0.94) return { key: 'props/tree-pine', r: 12, s: 0.40 + r * 0.07, tint: { color: '#3b7434', alpha: 0.14 } };
    return { key: 'props/tree-magic', r: 20, s: 0.42 + r * 0.06, tint: null };
  }

  function rockTintFor(x, y, biomeId) {
    if (ashlandWeight(x, y) > 0.32) return { color: '#3b3533', alpha: 0.44 };
    if (redrockWeight(x, y) > 0.28) return { color: '#b8683e', alpha: 0.38 };
    if (snowHighlandWeight(x, y) > 0.28 || biomeId === 'highlands') return { color: '#c0d6ec', alpha: 0.30 };
    if (biomeId === 'mirebog') return { color: '#53683b', alpha: 0.32 };
    if (biomeId === 'shore') return { color: '#c8b080', alpha: 0.24 };
    return { color: '#6b864c', alpha: 0.18 };
  }

  // ---- 4. Curated Organic Tree Clearings, Outcrops, Logs & Border Transitions ----
  // Curated clearing anchors spread across the world so every journey hits
  // open sunlit glades with clear sightlines and environmental storytelling.
  const CLEARINGS = [
    // Oldwood Pines: ancient oak & pine glades with fairy mushroom rings & mossy logs
    { x: 3400,  y: 2600,  r: 175, style: 'mushroom_glade', biome: 'pines' },
    { x: 6400,  y: 2900,  r: 185, style: 'log_glade',      biome: 'pines' },
    { x: 2500,  y: 5600,  r: 170, style: 'mushroom_glade', biome: 'pines' },
    { x: 5600,  y: 5800,  r: 180, style: 'wildflower',     biome: 'pines' },
    { x: 8400,  y: 4400,  r: 175, style: 'log_glade',      biome: 'pines' },
    // Sunlit Wildflower Meadows (Heartland / Ruined Haven)
    { x: 10800, y: 6900,  r: 195, style: 'wildflower',     biome: 'ruins' },
    { x: 13800, y: 7400,  r: 190, style: 'wildflower',     biome: 'ruins' },
    { x: 15800, y: 9800,  r: 185, style: 'mushroom_glade', biome: 'ruins' },
    { x: 12200, y: 11800, r: 190, style: 'wildflower',     biome: 'ruins' },
    { x: 14600, y: 12100, r: 180, style: 'log_glade',      biome: 'ruins' },
    { x: 10100, y: 9400,  r: 175, style: 'wildflower',     biome: 'ruins' },
    // Misty Moss Swamp (Mirebog) hollows
    { x: 2600,  y: 11400, r: 170, style: 'mushroom_glade', biome: 'mirebog' },
    { x: 5800,  y: 9800,  r: 175, style: 'log_glade',      biome: 'mirebog' },
    { x: 6400,  y: 13600, r: 170, style: 'mushroom_glade', biome: 'mirebog' },
    // Snow-Dusted Highland Pine clearings
    { x: 11800, y: 2600,  r: 180, style: 'alpine_glade',   biome: 'highlands' },
    { x: 14200, y: 5000,  r: 175, style: 'alpine_glade',   biome: 'highlands' },
    // Redrock Canyon Scrub overlooks
    { x: 19400, y: 7600,  r: 185, style: 'redrock_scrub',  biome: 'ruins' },
    { x: 21200, y: 10400, r: 180, style: 'redrock_scrub',  biome: 'ruins' },
  ];

  // Key transition band anchor points along biome borders where mixed flora,
  // fallen logs, and rock outcrops stitch neighboring biomes together organically.
  const BORDER_BANDS = [
    // Wildflower meadows <-> Oldwood Pines
    { x: 8900,  y: 6500,  a: 'ruins',     b: 'pines' },
    { x: 7900,  y: 7200,  a: 'ruins',     b: 'pines' },
    { x: 9600,  y: 5200,  a: 'ruins',     b: 'pines' },
    // Oldwood Pines <-> Misty Moss Swamp
    { x: 2400,  y: 8300,  a: 'pines',     b: 'mirebog' },
    { x: 5200,  y: 7900,  a: 'pines',     b: 'mirebog' },
    // Wildflower meadows <-> Misty Moss Swamp
    { x: 8800,  y: 9600,  a: 'ruins',     b: 'mirebog' },
    { x: 8700,  y: 12200, a: 'ruins',     b: 'mirebog' },
    // Wildflower meadows <-> Snow-Dusted Highlands
    { x: 11600, y: 4950,  a: 'ruins',     b: 'highlands' },
    { x: 14400, y: 5450,  a: 'ruins',     b: 'highlands' },
    { x: 17200, y: 5850,  a: 'ruins',     b: 'highlands' },
    // Snow-Dusted Highlands <-> Scorched Wilderness Ashlands (along ditch y~4600)
    { x: 14200, y: 4550,  a: 'highlands', b: 'ashlands' },
    { x: 16800, y: 4500,  a: 'highlands', b: 'ashlands' },
    { x: 19600, y: 4550,  a: 'highlands', b: 'ashlands' },
    { x: 22000, y: 4550,  a: 'highlands', b: 'ashlands' },
    // Wildflower meadows <-> Redrock Canyon Scrub
    { x: 17900, y: 7800,  a: 'ruins',     b: 'redrock' },
    { x: 18100, y: 10200, a: 'ruins',     b: 'redrock' },
    { x: 18800, y: 12200, a: 'shore',     b: 'redrock' },
    // Wildflower meadows <-> Silverwater Shore
    { x: 14800, y: 12950, a: 'ruins',     b: 'shore' },
    { x: 17600, y: 13100, a: 'ruins',     b: 'shore' },
  ];

  function build(world, seed) {
    if (!world || world.isDungeon) return;
    seed = ((seed | 0) ^ 0x5b10e7) >>> 0;
    const rng = mulberry32(seed);
    const biomeAt = (RS.Biomes && RS.Biomes.at) ? RS.Biomes.at : function () { return { id: 'ruins' }; };

    const features = {
      clearings: [],
      mushroomRings: [],
      wildflowerMeadows: [],
      logs: [],
      outcrops: [],
      transitions: []
    };
    world._biomeFeatures = features;

    // 1. Curated Organic Tree Clearings (wide open sightline centers, natural
    //    ring of trees with opposing entry gaps, storytelling centerpiece)
    for (let i = 0; i < CLEARINGS.length; i++) {
      const c = CLEARINGS[i];
      if (!isClear(world, c.x, c.y, 38, 160)) continue;
      const b = biomeAt(c.x, c.y);
      const bid = (b && b.id) ? b.id : c.biome;
      const entryAng = rng() * Math.PI * 2;
      const treeCount = 7 + Math.floor(rng() * 4);

      for (let k = 0; k < treeCount; k++) {
        const baseA = (k / treeCount) * Math.PI * 2 + (rng() - 0.5) * 0.28;
        // Leave two wide sightline/entry gaps on opposite sides of the clearing
        const da1 = Math.abs(Math.atan2(Math.sin(baseA - entryAng), Math.cos(baseA - entryAng)));
        const da2 = Math.abs(Math.atan2(Math.sin(baseA - (entryAng + Math.PI)), Math.cos(baseA - (entryAng + Math.PI))));
        if (da1 < 0.44 || da2 < 0.44) continue;

        const rad = c.r + (rng() - 0.35) * 58;
        const tx = c.x + Math.cos(baseA) * rad;
        const ty = c.y + Math.sin(baseA) * rad;
        if (!isClear(world, tx, ty, 22, 110)) continue;

        const tk = pickBiomeTreeSpec(tx, ty, bid, rng());
        world._addTree(tk.key, tx, ty, tk.s, tk.r, rng() < 0.5, tk.tint ? { tint: tk.tint } : null);
      }

      // Storytelling centerpiece inside or along the edge of the clearing
      if (c.style === 'mushroom_glade') {
        features.mushroomRings.push({ x: c.x, y: c.y, r: 64 + rng() * 24, biome: bid });
        // Companion fallen mossy log offset to one side of the ring
        const la = entryAng + Math.PI * 0.55;
        const lx = c.x + Math.cos(la) * (c.r * 0.58);
        const ly = c.y + Math.sin(la) * (c.r * 0.58);
        if (world._addFallenLog && isClear(world, lx, ly, 24, 115)) {
          const lrot = la + Math.PI * 0.5 + (rng() - 0.5) * 0.35;
          const lscale = 0.78 + rng() * 0.22;
          world._addFallenLog(lx, ly, lscale, lrot, { tint: bid === 'mirebog' ? { color: '#586e38', alpha: 0.28 } : null });
          features.logs.push({ x: lx, y: ly, rot: lrot, scale: lscale, biome: bid });
        }
      } else if (c.style === 'log_glade') {
        const lrot = entryAng + (rng() - 0.5) * 0.5;
        const lscale = 0.86 + rng() * 0.24;
        if (world._addFallenLog) {
          world._addFallenLog(c.x, c.y, lscale, lrot, { tint: bid === 'mirebog' ? { color: '#586e38', alpha: 0.28 } : null });
          features.logs.push({ x: c.x, y: c.y, rot: lrot, scale: lscale, biome: bid });
        }
        features.wildflowerMeadows.push({ x: c.x, y: c.y, rx: c.r * 0.72, ry: c.r * 0.62, biome: bid, dense: false });
      } else if (c.style === 'wildflower') {
        features.wildflowerMeadows.push({ x: c.x, y: c.y, rx: c.r * 0.85, ry: c.r * 0.75, biome: bid, dense: true });
      } else if (c.style === 'alpine_glade' || c.style === 'redrock_scrub') {
        const ox = c.x + Math.cos(entryAng + 1.4) * (c.r * 0.45);
        const oy = c.y + Math.sin(entryAng + 1.4) * (c.r * 0.45);
        if (isClear(world, ox, oy, 28, 120)) {
          const rt = rockTintFor(ox, oy, bid);
          world._addProp('props/cliff-outcrop', ox, oy, 0.58 + rng() * 0.16, { rot: rng() * Math.PI * 2, tint: rt });
          world._addCollider({ x: ox, y: oy - 6, r: 34 });
          features.outcrops.push({ x: ox, y: oy, biome: bid, style: c.style });
        }
        features.wildflowerMeadows.push({ x: c.x, y: c.y, rx: c.r * 0.75, ry: c.r * 0.65, biome: bid, dense: false });
      }

      features.clearings.push({ x: c.x, y: c.y, r: c.r, style: c.style, biome: bid });
    }

    // 2. Biome Border Transition Groves (organic stitched borders between biomes)
    for (let i = 0; i < BORDER_BANDS.length; i++) {
      const bb = BORDER_BANDS[i];
      features.transitions.push(bb);
      const count = 4;
      for (let k = 0; k < count; k++) {
        const ang = (k / count) * Math.PI * 2 + rng() * 1.1;
        const dist = 120 + rng() * 240;
        const px = bb.x + Math.cos(ang) * dist;
        const py = bb.y + Math.sin(ang) * dist;
        if (!isClear(world, px, py, 24, 125)) continue;

        const sideBiome = (k % 2 === 0) ? bb.a : bb.b;
        if (sideBiome === 'ashlands') {
          world._addTree('props/tree-dead', px, py, 0.42 + rng() * 0.08, 14, rng() < 0.5, {
            tint: { color: '#453b36', alpha: 0.40 }
          });
        } else if (sideBiome === 'redrock') {
          const rt = { color: '#b8683e', alpha: 0.38 };
          if (k === 1) {
            world._addProp('props/cliff-outcrop', px, py, 0.55 + rng() * 0.16, { rot: rng() * Math.PI * 2, tint: rt });
            world._addCollider({ x: px, y: py - 6, r: 32 });
            features.outcrops.push({ x: px, y: py, biome: 'ruins', style: 'redrock_scrub' });
          } else {
            world._addBoulder('props/rocks-mossy-boulders', px, py, 0.40 + rng() * 0.10, rng() < 0.5, { tint: rt });
          }
        } else {
          const tk = pickBiomeTreeSpec(px, py, sideBiome, rng());
          world._addTree(tk.key, px, py, tk.s, tk.r, rng() < 0.5, tk.tint ? { tint: tk.tint } : null);
        }
      }
    }

    // 3. Distributed Environmental Storytelling: Rock Outcrops, Fallen Logs,
    //    Fairy Mushroom Rings & Wildflower Patches on a sparse macro grid
    const cell = 1550;
    const cols = Math.ceil((world.w || 24000) / cell);
    const rows = Math.ceil((world.h || 16000) / cell);

    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const cx = gx * cell + 280 + hash2(gx, gy, seed + 11) * (cell - 560);
        const cy = gy * cell + 280 + hash2(gx, gy, seed + 23) * (cell - 560);
        if (!isClear(world, cx, cy, 30, 145)) continue;

        const b = biomeAt(cx, cy);
        const bid = (b && b.id) ? b.id : 'ruins';
        const wAsh = ashlandWeight(cx, cy);
        const wRed = redrockWeight(cx, cy);
        const roll = hash2(gx, gy, seed + 37);

        if (wAsh > 0.35) {
          // Scorched Wilderness Ashlands: jagged dark basalt outcrop + charred dead tree
          if (roll < 0.55) {
            const rt = { color: '#3b3533', alpha: 0.45 };
            world._addProp('props/cliff-outcrop', cx, cy, 0.56 + roll * 0.25, { rot: roll * Math.PI * 2, tint: rt });
            world._addCollider({ x: cx, y: cy - 6, r: 34 });
            features.outcrops.push({ x: cx, y: cy, biome: bid, style: 'ashlands' });
            const bx = cx + 68, by = cy + 36;
            if (isClear(world, bx, by, 22, 115)) {
              world._addBoulder('props/rocks-mossy-boulders', bx, by, 0.38, roll < 0.3, { tint: rt });
            }
          }
          continue;
        }

        if (wRed > 0.30) {
          // Redrock Canyon Scrub: warm terracotta outcrop + flanking boulders
          if (roll < 0.62) {
            const rt = { color: '#b8683e', alpha: 0.38 };
            world._addProp('props/cliff-outcrop', cx, cy, 0.58 + roll * 0.22, { rot: roll * Math.PI * 2, tint: rt });
            world._addCollider({ x: cx, y: cy - 6, r: 34 });
            features.outcrops.push({ x: cx, y: cy, biome: bid, style: 'redrock_scrub' });
            const bx = cx - 64, by = cy + 44;
            if (isClear(world, bx, by, 22, 115)) {
              world._addBoulder('props/rocks-mossy-boulders', bx, by, 0.40, roll < 0.3, { tint: rt });
            }
          }
          continue;
        }

        if (roll < 0.24 && world._addFallenLog && (bid === 'pines' || bid === 'ruins' || bid === 'mirebog')) {
          // Fallen mossy log (micro-ecosystem dressed with mushrooms & ferns in 3D scatter)
          const lrot = hash2(gx, gy, seed + 41) * Math.PI;
          const lscale = 0.78 + hash2(gx, gy, seed + 43) * 0.24;
          world._addFallenLog(cx, cy, lscale, lrot, {
            tint: bid === 'mirebog' ? { color: '#586e38', alpha: 0.28 } : null
          });
          features.logs.push({ x: cx, y: cy, rot: lrot, scale: lscale, biome: bid });
        } else if (roll < 0.46) {
          // Biome-tinted rock outcrop + companion mossy boulder
          const rt = rockTintFor(cx, cy, bid);
          world._addProp('props/cliff-outcrop', cx, cy, 0.50 + (roll - 0.24) * 0.85, {
            rot: hash2(gx, gy, seed + 53) * Math.PI * 2,
            tint: rt
          });
          world._addCollider({ x: cx, y: cy - 6, r: 32 });
          features.outcrops.push({ x: cx, y: cy, biome: bid, style: bid });
          const bx = cx + 62, by = cy - 32;
          if (isClear(world, bx, by, 22, 115)) {
            world._addBoulder('props/rocks-mossy-boulders', bx, by, 0.36, roll < 0.35, { tint: rt });
          }
        } else if (roll < 0.68 && (bid === 'pines' || bid === 'mirebog' || bid === 'ruins')) {
          // Fairy mushroom ring tucked into a forest/bog/meadow pocket
          features.mushroomRings.push({
            x: cx, y: cy, r: 58 + hash2(gx, gy, seed + 61) * 28, biome: bid
          });
        } else if (roll < 0.90 && (bid === 'ruins' || bid === 'pines' || bid === 'shore' || bid === 'highlands')) {
          // Sunlit wildflower meadow drift
          features.wildflowerMeadows.push({
            x: cx, y: cy,
            rx: 115 + hash2(gx, gy, seed + 71) * 65,
            ry: 95 + hash2(gx, gy, seed + 73) * 55,
            biome: bid,
            dense: bid === 'ruins'
          });
        }
      }
    }
  }

  // ---- 5. 3D Instanced Flora Clusters (feeds directly into scene3d's chunked buckets) ----
  function populateFloraClusters(world, scene3d, addVeg, spotOk, VEG_TINT) {
    if (!world || world.isDungeon || !world._biomeFeatures) return;
    const f = world._biomeFeatures;
    const rng = mulberry32(((world.seed || 1337) ^ 0x6f10a3) >>> 0);
    const TAU = Math.PI * 2;

    function tintFor(x, z, bid) {
      const base = (VEG_TINT && VEG_TINT[bid]) ? VEG_TINT[bid] : [1, 1, 1];
      return adjustVegScatter(x, z, bid, 'detail', 'grassTuft', base, rng) || base;
    }

    // A. Fairy Mushroom Rings: organic broken circle of mushrooms + mossy fern accents
    for (let i = 0; i < f.mushroomRings.length; i++) {
      const mr = f.mushroomRings[i];
      const count = 9 + Math.floor(rng() * 5);
      const gapAng = rng() * TAU;
      for (let k = 0; k < count; k++) {
        const a = (k / count) * TAU + (rng() - 0.5) * 0.18;
        const da = Math.abs(Math.atan2(Math.sin(a - gapAng), Math.cos(a - gapAng)));
        if (da < 0.32) continue; // organic opening in the ring
        const rad = mr.r + (rng() - 0.5) * 14;
        const mx = mr.x + Math.cos(a) * rad;
        const mz = mr.y + Math.sin(a) * rad;
        if (!spotOk(mx, mz, mr.biome, 'detail', 'mushroom')) continue;
        const t = mr.biome === 'mirebog' ? [0.96, 1.12, 0.84] : [1.10, 1.02, 0.94];
        addVeg('mushroom', mx, mz, 0.95 + rng() * 0.65, t, rng);
        if (k % 3 === 0) {
          const fx = mr.x + Math.cos(a) * (rad + 22);
          const fz = mr.y + Math.sin(a) * (rad + 22);
          if (spotOk(fx, fz, mr.biome, 'cover', 'fern')) {
            addVeg('fern', fx, fz, 0.78 + rng() * 0.42, tintFor(fx, fz, mr.biome), rng);
          }
        }
      }
    }

    // B. Wildflower Patches: sunlit elliptical drifts of flowerPatch, flowerSprig & floweringBush
    for (let i = 0; i < f.wildflowerMeadows.length; i++) {
      const wm = f.wildflowerMeadows[i];
      const count = wm.dense ? (12 + Math.floor(rng() * 6)) : (7 + Math.floor(rng() * 5));
      for (let k = 0; k < count; k++) {
        const a = rng() * TAU;
        const d = Math.sqrt(rng());
        const fx = wm.x + Math.cos(a) * wm.rx * d;
        const fz = wm.y + Math.sin(a) * wm.ry * d;
        if (ashlandWeight(fx, fz) > 0.25) continue;
        const r = rng();
        let type = 'flowerPatch';
        let cat = 'cover';
        let sc = 0.88 + rng() * 0.42;
        if (r < 0.46) {
          type = 'flowerSprig'; cat = 'detail'; sc = 0.90 + rng() * 0.48;
        } else if (r > 0.88 && d > 0.55) {
          type = 'floweringBush'; cat = 'cover'; sc = 0.72 + rng() * 0.36;
        }
        if (!spotOk(fx, fz, wm.biome, cat, type)) continue;
        const tint = wm.biome === 'highlands'
          ? [0.96, 1.04, 1.16]
          : (r < 0.35 ? [1.14, 1.08, 0.84] : [1.08, 1.02, 1.06]);
        addVeg(type, fx, fz, sc, tint, rng);
      }
    }

    // C. Fallen Log Micro-Ecosystems: shelf mushrooms, ferns & grass clumps hugging each log
    for (let i = 0; i < f.logs.length; i++) {
      const lg = f.logs[i];
      const ca = Math.cos(lg.rot), sa = Math.sin(lg.rot);
      const nx = -sa, ny = ca;
      for (let k = 0; k < 6; k++) {
        const along = (rng() - 0.5) * 118 * lg.scale;
        const side = (k % 2 === 0 ? 1 : -1) * (24 + rng() * 18);
        const px = lg.x + ca * along + nx * side;
        const pz = lg.y + sa * along + ny * side;
        const type = k < 3 ? 'mushroom' : (k < 5 ? 'fern' : 'grassClump');
        const cat = type === 'mushroom' ? 'detail' : 'cover';
        if (!spotOk(px, pz, lg.biome, cat, type)) continue;
        const t = type === 'mushroom' ? [1.08, 1.00, 0.86] : tintFor(px, pz, lg.biome);
        addVeg(type, px, pz, type === 'mushroom' ? (0.85 + rng() * 0.55) : (0.82 + rng() * 0.38), t, rng);
      }
    }

    // D. Rock Outcrop Base Scrub: pebbles, shore rocks, and biome-appropriate tufts/bushes
    for (let i = 0; i < f.outcrops.length; i++) {
      const oc = f.outcrops[i];
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * TAU + (rng() - 0.5) * 0.4;
        const rad = 42 + rng() * 34;
        const px = oc.x + Math.cos(a) * rad;
        const pz = oc.y + Math.sin(a) * rad;
        let type = 'pebble';
        let cat = 'detail';
        let sc = 0.85 + rng() * 0.65;
        if (oc.style === 'ashlands') {
          type = k < 5 ? 'pebble' : 'shoreRock';
        } else if (oc.style === 'redrock_scrub') {
          if (k < 3) { type = 'pebble'; }
          else if (k < 5) { type = 'bush'; cat = 'cover'; sc = 0.68 + rng() * 0.34; }
          else { type = 'grassClump'; cat = 'detail'; sc = 0.72 + rng() * 0.34; }
        } else {
          if (k < 3) { type = 'pebble'; }
          else if (k < 5) { type = 'fern'; cat = 'cover'; sc = 0.78 + rng() * 0.40; }
          else { type = 'grassTuft'; cat = 'detail'; sc = 0.90 + rng() * 0.45; }
        }
        if (!spotOk(px, pz, oc.biome, cat, type)) continue;
        addVeg(type, px, pz, sc, tintFor(px, pz, oc.biome), rng);
      }
    }

    // E. Biome Border Transition Drifts: soft flora ribbons bridging neighbor biomes
    for (let i = 0; i < f.transitions.length; i++) {
      const tr = f.transitions[i];
      for (let k = 0; k < 10; k++) {
        const a = rng() * TAU;
        const rad = 40 + rng() * 260;
        const px = tr.x + Math.cos(a) * rad;
        const pz = tr.y + Math.sin(a) * rad;
        let type = 'flowerPatch', cat = 'cover', sc = 0.88 + rng() * 0.38;
        if (tr.b === 'ashlands') {
          type = k < 6 ? 'pebble' : 'grassTuft'; cat = 'detail'; sc = 0.85 + rng() * 0.55;
        } else if (tr.b === 'redrock') {
          type = k < 5 ? 'pebble' : 'bush'; cat = k < 5 ? 'detail' : 'cover'; sc = 0.75 + rng() * 0.40;
        } else if (tr.b === 'mirebog') {
          type = k < 4 ? 'reed' : (k < 7 ? 'mushroom' : 'fern');
          cat = type === 'mushroom' ? 'detail' : 'cover';
          sc = 0.88 + rng() * 0.44;
        } else if (tr.b === 'pines') {
          type = k < 5 ? 'fern' : 'flowerPatch'; cat = 'cover';
        } else if (tr.b === 'highlands') {
          type = k < 5 ? 'flowerSprig' : 'pebble'; cat = 'detail';
        }
        if (!spotOk(px, pz, tr.a, cat, type)) continue;
        addVeg(type, px, pz, sc, tintFor(px, pz, tr.a), rng);
      }
    }
  }

  RS.WorldBiomes = {
    build: build,
    blendTerrainNode: blendTerrainNode,
    adjustVegScatter: adjustVegScatter,
    populateFloraClusters: populateFloraClusters,
    ashlandWeight: ashlandWeight,
    redrockWeight: redrockWeight,
    snowHighlandWeight: snowHighlandWeight,
    meadowWeight: meadowWeight,
    swampWeight: swampWeight
  };
})();
