// Raidscape — loot tables, world containers, search interaction and the raid inventory.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;
  const CFG = RS.CFG;
  const TAU = U.TAU;
  const T = RS.TILE;

  const PACK_SLOTS = 14;
  const PACK_WEIGHT = 32;      // kg
  const INTERACT_REACH = 74;   // px from the player to the edge of a container
  const DROP_SEARCH_TIME = 0.5;

  // ------------------------------------------------------------ containers
  const CONTAINER_TYPES = {
    crate:  { name: 'Supply Crate',     icon: 'crate',   searchTime: 0.9,  w: 46, h: 38, r: 25, solid: true },
    locker: { name: 'Equipment Locker', icon: 'locker',  searchTime: 1.15, w: 34, h: 40, r: 23, solid: true },
    wreck:  { name: 'Wrecked Machine',  icon: 'wreckIco', searchTime: 1.5, w: 58, h: 44, r: 31, solid: true },
    drop:   { name: 'Salvage Pile',     icon: 'pile',    searchTime: DROP_SEARCH_TIME, w: 30, h: 30, r: 16, solid: false },
  };

  // Weighted tables per tier. Higher tiers hold rarer loot.
  const TABLES = {
    1: [
      ['scrap_metal', 30], ['wiring', 22], ['ammo_pistol', 10], ['ammo_smg', 9], ['ammo_rifle', 9],
      ['bandage', 9], ['ore', 7], ['biogel', 11], ['circuit', 4], ['medkit', 3],
    ],
    2: [
      ['wiring', 15], ['ore', 14], ['circuit', 14], ['scrap_metal', 9], ['biogel', 7],
      ['ammo_rifle', 10], ['ammo_shotgun', 6], ['ammo_dmr', 5],
      ['bandage', 8], ['medkit', 9], ['stim', 3], ['coolant', 6],
      ['vest', 4], ['rig', 2], ['pistol', 3], ['smg', 3], ['shotgun', 1.4], ['dmr', 1.2],
    ],
    3: [
      ['circuit', 17], ['coolant', 15], ['rare_core', 13], ['void_core', 1.4],
      ['stim', 10], ['medkit', 8], ['ammo_dmr', 6], ['ammo_lmg', 6], ['ammo_shotgun', 6], ['ammo_rail', 4],
      ['plates', 3], ['exo', 1.5], ['titan', 0.5],
      ['shotgun', 3], ['dmr', 3], ['lmg', 2], ['rail', 1.1], ['bandage', 5],
    ],
  };

  function pickWeighted(table, rng, weightMul) {
    let total = 0;
    for (let i = 0; i < table.length; i++) {
      total += table[i][1] * (weightMul ? weightMul(table[i][0]) : 1);
    }
    let r = rng() * total;
    for (let i = 0; i < table.length; i++) {
      const w = table[i][1] * (weightMul ? weightMul(table[i][0]) : 1);
      r -= w;
      if (r <= 0) return table[i][0];
    }
    return table[table.length - 1][0];
  }

  function mergeStack(list, id, count) {
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) { list[i].count += count; return; }
    }
    list.push({ id: id, count: count });
  }

  function rollItem(id, rng, tier) {
    const def = RS.ITEMS[id];
    if (!def) return 1;
    if (def.cat === 'weapon' || def.cat === 'armor') return 1;
    if (def.cat === 'consumable') return 1;
    if (def.cat === 'ammo') return 1 + (rng() < 0.4 ? 1 : 0);
    // materials
    const max = tier >= 2 ? 2 : 3;
    return 1 + Math.floor(rng() * max);
  }

  function rollFromTable(tier, rolls, rng) {
    const table = TABLES[tier] || TABLES[1];
    const items = [];
    const mul = RS.Skills ? RS.Skills.rarityWeightMul : null;
    for (let i = 0; i < rolls; i++) {
      const id = pickWeighted(table, rng, mul);
      mergeStack(items, id, rollItem(id, rng, tier));
    }
    return items;
  }

  // Roll the contents of a map container the first time it is searched.
  function rollContainer(con) {
    const rng = U.mulberry32((con.seed ^ 0x9e3779b9) >>> 0);
    const tier = con.tier || 1;
    let rolls;
    if (con.type === 'crate') rolls = tier >= 2 ? 2 + Math.floor(rng() * 3) : 2 + Math.floor(rng() * 2);
    else if (con.type === 'locker') rolls = 2 + Math.floor(rng() * 2);
    else if (con.type === 'wreck') rolls = 2 + Math.floor(rng() * 3);
    else rolls = 1 + Math.floor(rng() * 2);
    const items = rollFromTable(tier, rolls, rng);
    return items.length ? items : [{ id: 'scrap_metal', count: 1 }];
  }

  // Highest rarity tier among a container's (seeded) contents. Deterministic
  // for closed containers, so a glint can tease rare loot before it's opened.
  function ensureGlint(con) {
    if (con.glintRank !== undefined) return con;
    const items = con.items || rollContainer(con);
    let rank = 0;
    for (let i = 0; i < items.length; i++) {
      const def = RS.ITEMS[items[i].id];
      if (!def) continue;
      const r = RS.RARITY_ORDER.indexOf(def.rarity);
      if (r > rank) rank = r;
    }
    con.glintRank = rank;
    const rar = RS.RARITY[RS.RARITY_ORDER[rank]] || RS.RARITY.common;
    con.glintColor = rar.color;
    return con;
  }

  function hexA(hex, a) {
    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a.toFixed(3) + ')';
  }

  function glintStar(ctx, x, y, s, a) {
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = U.clamp(a, 0, 1);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const ang = k * Math.PI / 4;
      const rr = (k % 2 === 0) ? s : s * 0.26;
      const px = Math.cos(ang) * rr, py = Math.sin(ang) * rr;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.24, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Twinkling star glint + halo over closed containers holding rare+ loot.
  function drawLootGlint(ctx, con, time) {
    if (con.state !== 'closed' || (con.glintRank || 0) < 2) return;
    const rar = RS.RARITY[RS.RARITY_ORDER[con.glintRank]] || RS.RARITY.rare;
    const seed = con.seed % 97;
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.6 + seed * 0.11);
    const strength = con.glintRank >= 4 ? 1 : (con.glintRank === 3 ? 0.84 : 0.7);
    const hy = -con.h / 2 - 9;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const haloR = 20 + 10 * pulse * strength;
    const hg = ctx.createRadialGradient(0, hy, 1, 0, hy, haloR);
    hg.addColorStop(0, hexA(rar.color, 0.34 * strength * (0.55 + 0.45 * pulse)));
    hg.addColorStop(1, hexA(rar.color, 0));
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(0, hy, haloR, 0, TAU); ctx.fill();

    const stars = con.glintRank >= 4 ? 3 : (con.glintRank === 3 ? 2 : 1);
    for (let i = 0; i < stars; i++) {
      const ph = time * 1.9 + seed * 0.31 + i * 2.1;
      const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(ph));
      const sx = (i === 0 ? 0 : (i === 1 ? -con.w * 0.36 : con.w * 0.36));
      const sy = hy - (i === 0 ? 3 : 1) + (i === 1 ? 1 : (i === 2 ? -2 : 0));
      glintStar(ctx, sx, sy, (2.6 + 2.8 * tw) * strength, tw * strength);
    }
    ctx.restore();
  }

  // Roll an enemy's drop. Returns [{id, count}] and never an empty list.
  function rollEnemyDrop(enemy) {
    const tier = U.clamp(enemy && enemy.lootTier ? enemy.lootTier : 1, 1, 3);
    const rng = Math.random;
    let rolls;
    if (tier === 1) rolls = 1 + (rng() < 0.5 ? 1 : 0);
    else if (tier === 2) rolls = 2 + (rng() < 0.5 ? 1 : 0);
    else rolls = 3 + (rng() < 0.55 ? 1 : 0);
    const items = rollFromTable(tier, rolls, rng);
    if (!items.length) items.push({ id: 'scrap_metal', count: 1 });
    return items;
  }

  // ------------------------------------------------- container placement
  function buildMapContainers(world, seed) {
    const rng = U.mulberry32((seed ^ 0x6c8e9cf5) >>> 0);
    const TILE = CFG.tile;
    const list = [];
    world.containers = list;

    function tooClose(x, y, minD) {
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (Math.hypot(c.x - x, c.y - y) < minD) return true;
      }
      return false;
    }

    function spotOk(x, y, type, opts) {
      const d = CONTAINER_TYPES[type];
      opts = opts || {};
      const pad = opts.pad !== undefined ? opts.pad : 10;
      const r = d.r + pad;
      if (x < r + TILE || y < r + TILE || x > world.w - r - TILE || y > world.h - r - TILE) return false;
      if (world.isBlocked(x, y, r)) return false;
      for (let i = 0; i < RS.ZONES.length; i++) {
        const z = RS.ZONES[i];
        if (Math.hypot(z.x - x, z.y - y) < z.radius + 70) return false;
      }
      const sp = opts.spawnPad !== undefined ? opts.spawnPad : 130;
      if (Math.hypot(world.spawn.x - x, world.spawn.y - y) < sp) return false;
      for (let i = 0; i < world.doors.length; i++) {
        if (Math.hypot(world.doors[i].x - x, world.doors[i].y - y) < 62) return false;
      }
      if (tooClose(x, y, opts.gap || 96)) return false;
      return true;
    }

    function add(type, x, y, tier) {
      const d = CONTAINER_TYPES[type];
      const c = {
        type: type, name: d.name, icon: d.icon,
        x: x, y: y, w: d.w, h: d.h, r: d.r, solid: d.solid,
        seed: (Math.floor(rng() * 1e9)) >>> 0,
        tier: tier,
        state: 'closed',       // closed | opened | empty
        items: null,
        searchTime: d.searchTime,
        searchT: 0,
        popT: 0,
      };
      list.push(c);
      if (c.solid) {
        world.colliders.push({ x: c.x, y: c.y, w: c.w, h: c.h, br: Math.hypot(c.w, c.h) / 2 });
      }
      return c;
    }

    // 1. One supply crate near the drop point, in the open, so players learn to loot.
    for (let a = 0; a < 90; a++) {
      const ang = rng() * TAU;
      const dist = 200 + rng() * 190;
      const x = world.spawn.x + Math.cos(ang) * dist;
      const y = world.spawn.y + Math.sin(ang) * dist;
      if (!spotOk(x, y, 'crate', { pad: 8, spawnPad: 170, gap: 60 })) continue;
      const mx = world.spawn.x + Math.cos(ang) * dist * 0.55;
      const my = world.spawn.y + Math.sin(ang) * dist * 0.55;
      if (world.isBlocked(mx, my, 20)) continue;
      add('crate', x, y, 1);
      break;
    }

    // 2. Equipment lockers inside the five buildings.
    const order = RS.BUILDINGS.map(function (_, i) { return i; });
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
    }
    for (let oi = 0; oi < order.length; oi++) {
      const b = RS.BUILDINGS[order[oi]];
      let placed = false;
      for (let a = 0; a < 80 && !placed; a++) {
        const tx = b.x0 + 1 + Math.floor(rng() * Math.max(1, b.x1 - b.x0 - 1));
        const ty = b.y0 + 1 + Math.floor(rng() * Math.max(1, b.y1 - b.y0 - 1));
        if (world.tileAt(tx, ty) === T.WALL) continue;
        const x = (tx + 0.5) * TILE;
        const y = (ty + 0.5) * TILE;
        // Prefer spots tucked against a wall (still reachable from open floor).
        if (a < 40) {
          const nearWall = world.tileAt(tx - 1, ty) === T.WALL || world.tileAt(tx + 1, ty) === T.WALL ||
            world.tileAt(tx, ty - 1) === T.WALL || world.tileAt(tx, ty + 1) === T.WALL;
          if (!nearWall) continue;
        }
        if (!spotOk(x, y, 'locker', { pad: 3, gap: 86, spawnPad: 170 })) continue;
        add('locker', x, y, rng() < 0.32 ? 3 : 2);
        placed = true;
      }
    }

    function insideBuilding(x, y, pad) {
      for (let i = 0; i < RS.BUILDINGS.length; i++) {
        const b = RS.BUILDINGS[i];
        const x0 = b.x0 * TILE - pad, x1 = (b.x1 + 1) * TILE + pad;
        const y0 = b.y0 * TILE - pad, y1 = (b.y1 + 1) * TILE + pad;
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return true;
      }
      return false;
    }

    // 3. Wrecked machines out in the yards.
    for (let i = 0; i < 5; i++) {
      for (let a = 0; a < 140; a++) {
        const x = TILE * 2.6 + rng() * (world.w - TILE * 5.2);
        const y = TILE * 2.6 + rng() * (world.h - TILE * 5.2);
        if (insideBuilding(x, y, 46)) continue;
        if (!spotOk(x, y, 'wreck', { pad: 12, gap: 118, spawnPad: 320 })) continue;
        add('wreck', x, y, rng() < 0.45 ? 3 : 2);
        break;
      }
    }

    // 4. Supply crates scattered anywhere walkable.
    for (let i = 0; i < 7; i++) {
      for (let a = 0; a < 160; a++) {
        const x = TILE * 2.2 + rng() * (world.w - TILE * 4.4);
        const y = TILE * 2.2 + rng() * (world.h - TILE * 4.4);
        if (!spotOk(x, y, 'crate', { pad: 9, gap: 92, spawnPad: 120 })) continue;
        add('crate', x, y, rng() < 0.28 ? 2 : 1);
        break;
      }
    }

    return list;
  }

  // ------------------------------------------------------------ harvest nodes
  const NODE_TYPES = {
    ore:   { name: 'Ore Deposit', verb: 'MINE',    prog: 'MINING',    icon: 'ore',        item: 'ore',        yieldMin: 1, yieldMax: 2, harvestTime: 2.3, xp: 26, r: 28, w: 62, h: 50, solid: true },
    scrap: { name: 'Scrap Heap',  verb: 'SALVAGE', prog: 'SALVAGING', icon: 'scrap_metal', item: 'scrap_metal', yieldMin: 2, yieldMax: 3, harvestTime: 1.7, xp: 18, r: 24, w: 54, h: 42, solid: true },
  };

  function buildMapNodes(world, seed) {
    const rng = U.mulberry32((seed ^ 0x3a71c0de) >>> 0);
    const TILE = CFG.tile;
    const list = [];
    world.nodes = list;
    const cons = world.containers || [];

    function insideBuilding(x, y, pad) {
      for (let i = 0; i < RS.BUILDINGS.length; i++) {
        const b = RS.BUILDINGS[i];
        const x0 = b.x0 * TILE - pad, x1 = (b.x1 + 1) * TILE + pad;
        const y0 = b.y0 * TILE - pad, y1 = (b.y1 + 1) * TILE + pad;
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return true;
      }
      return false;
    }

    function tooClose(x, y, minD) {
      for (let i = 0; i < list.length; i++) {
        if (Math.hypot(list[i].x - x, list[i].y - y) < minD) return true;
      }
      for (let i = 0; i < cons.length; i++) {
        if (Math.hypot(cons[i].x - x, cons[i].y - y) < minD + 20) return true;
      }
      return false;
    }

    function spotOk(x, y, type, opts) {
      const d = NODE_TYPES[type];
      opts = opts || {};
      const pad = opts.pad !== undefined ? opts.pad : 10;
      const r = d.r + pad;
      if (x < r + TILE || y < r + TILE || x > world.w - r - TILE || y > world.h - r - TILE) return false;
      if (world.isBlocked(x, y, r)) return false;
      for (let i = 0; i < RS.ZONES.length; i++) {
        const z = RS.ZONES[i];
        if (Math.hypot(z.x - x, z.y - y) < z.radius + 70) return false;
      }
      const sp = opts.spawnPad !== undefined ? opts.spawnPad : 140;
      if (Math.hypot(world.spawn.x - x, world.spawn.y - y) < sp) return false;
      for (let i = 0; i < world.doors.length; i++) {
        if (Math.hypot(world.doors[i].x - x, world.doors[i].y - y) < 62) return false;
      }
      if (tooClose(x, y, opts.gap || 110)) return false;
      if (opts.outdoor && insideBuilding(x, y, 36)) return false;
      return true;
    }

    function add(type, x, y) {
      const d = NODE_TYPES[type];
      const n = {
        isNode: true, type: type, name: d.name, verb: d.verb, prog: d.prog,
        icon: d.icon, item: d.item,
        x: x, y: y, w: d.w, h: d.h, r: d.r,
        seed: (Math.floor(rng() * 1e9)) >>> 0,
        state: 'ready',       // ready | depleted
        harvestTime: d.harvestTime,
        xp: d.xp, yieldMin: d.yieldMin, yieldMax: d.yieldMax,
        searchT: 0, popT: 0,
      };
      list.push(n);
      world.colliders.push({ x: x, y: y, r: d.r });
      return n;
    }

    function nearSpawn(type, minD, maxD) {
      for (let a = 0; a < 140; a++) {
        const ang = rng() * TAU;
        const dist = minD + rng() * (maxD - minD);
        const x = world.spawn.x + Math.cos(ang) * dist;
        const y = world.spawn.y + Math.sin(ang) * dist;
        if (insideBuilding(x, y, 20)) continue;
        if (!spotOk(x, y, type, { pad: 8, spawnPad: 140, gap: 56 })) continue;
        const mx = world.spawn.x + Math.cos(ang) * dist * 0.55;
        const my = world.spawn.y + Math.sin(ang) * dist * 0.55;
        if (world.isBlocked(mx, my, 18)) continue;
        add(type, x, y);
        return true;
      }
      return false;
    }

    // Starter nodes right outside the drop point: one scrap heap and one ore deposit.
    nearSpawn('scrap', 170, 330);
    nearSpawn('ore', 200, 370);

    // Ore deposits out in the yards and industrial lots.
    for (let i = 0; i < 3; i++) {
      for (let a = 0; a < 180; a++) {
        const x = TILE * 2.6 + rng() * (world.w - TILE * 5.2);
        const y = TILE * 2.6 + rng() * (world.h - TILE * 5.2);
        if (insideBuilding(x, y, 40)) continue;
        if (!spotOk(x, y, 'ore', { pad: 10, gap: 120, spawnPad: 300, outdoor: true })) continue;
        add('ore', x, y);
        break;
      }
    }

    // Scrap heaps scattered across the sector.
    for (let i = 0; i < 5; i++) {
      for (let a = 0; a < 180; a++) {
        const x = TILE * 2.4 + rng() * (world.w - TILE * 4.8);
        const y = TILE * 2.4 + rng() * (world.h - TILE * 4.8);
        if (!spotOk(x, y, 'scrap', { pad: 9, gap: 108, spawnPad: 210, outdoor: true })) continue;
        add('scrap', x, y);
        break;
      }
    }

    return list;
  }

  // ------------------------------------------------------------- drawing
  function drawCrateArt(ctx, con, time) {
    const w = 46, h = 38;
    const open = con.state !== 'closed';
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    U.roundRect(ctx, -w / 2 + 5, -h / 2 + 7, w, h, 6);
    ctx.fill();

    if (open) {
      U.roundRect(ctx, -w / 2, -h / 2, w, h, 5);
      const ig = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
      ig.addColorStop(0, '#0b1016');
      ig.addColorStop(1, '#1b242e');
      ctx.fillStyle = ig;
      ctx.fill();
      ctx.strokeStyle = 'rgba(7,11,15,0.9)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(130,155,180,0.26)';
      ctx.lineWidth = 1.2;
      U.roundRect(ctx, -w / 2 + 4, -h / 2 + 4, w - 8, h - 8, 3);
      ctx.stroke();
      // lid flipped open
      ctx.save();
      ctx.translate(0, -h / 2 - 5);
      ctx.rotate(-0.06);
      U.roundRect(ctx, -w / 2, -7, w, 14, 4);
      const lg = ctx.createLinearGradient(0, -7, 0, 7);
      lg.addColorStop(0, '#63758a');
      lg.addColorStop(1, '#2a3541');
      ctx.fillStyle = lg;
      ctx.fill();
      ctx.strokeStyle = 'rgba(7,11,15,0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#e8833a';
      ctx.fillRect(-10, -2.2, 20, 4.4);
      ctx.restore();
      if (con.items && con.items.length) {
        const p = 0.5 + 0.5 * Math.sin(time * 4 + (con.seed % 50));
        ctx.fillStyle = 'rgba(255,150,70,' + (0.16 + 0.22 * p).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(-5, 3, 9 + p * 2, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,205,140,' + (0.5 + 0.4 * p).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(-5, 3, 2.4, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(6, 6, 1.8, 0, TAU); ctx.fill();
      }
    } else {
      U.roundRect(ctx, -w / 2, -h / 2, w, h, 5);
      const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
      g.addColorStop(0, '#6b7f93');
      g.addColorStop(0.45, '#42525f');
      g.addColorStop(1, '#232d37');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(7,11,15,0.92)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      U.roundRect(ctx, -w / 2 + 5, -h / 2 + 5, w - 10, h - 10, 3);
      ctx.fillStyle = 'rgba(10,15,21,0.2)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(200,220,240,0.14)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      // orange bands
      ctx.fillStyle = '#e8833a';
      U.roundRect(ctx, -w / 2 + 6, -h / 2 + 8, 4.5, h - 16, 2);
      ctx.fill();
      U.roundRect(ctx, w / 2 - 10.5, -h / 2 + 8, 4.5, h - 16, 2);
      ctx.fill();
      // latch
      U.roundRect(ctx, -7, -5.5, 14, 11, 2.5);
      ctx.fillStyle = '#1a222c';
      ctx.fill();
      ctx.strokeStyle = 'rgba(220,235,250,0.25)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#ffb066';
      ctx.beginPath(); ctx.arc(0, 0, 2.2, 0, TAU); ctx.fill();
      // rivets
      ctx.fillStyle = 'rgba(8,12,16,0.75)';
      const rp = [[-14, -11], [14, -11], [-14, 11], [14, 11]];
      for (let i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.arc(rp[i][0], rp[i][1], 1.5, 0, TAU); ctx.fill();
      }
      // LED
      const p = 0.5 + 0.5 * Math.sin(time * 3.2 + (con.seed % 60));
      ctx.fillStyle = 'rgba(95,224,160,' + (0.16 * p).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(15.5, -13.5, 6.5, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(95,224,160,' + (0.55 + 0.45 * p).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(15.5, -13.5, 2.2, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function drawLockerArt(ctx, con, time) {
    const w = 34, h = 40;
    const open = con.state !== 'closed';
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    U.roundRect(ctx, -w / 2 + 5, -h / 2 + 7, w, h, 6);
    ctx.fill();

    if (open) {
      // door swung open to the left
      ctx.save();
      ctx.translate(-w / 2 - 9, 0);
      ctx.rotate(-0.12);
      U.roundRect(ctx, -5, -h / 2 + 1, 10, h - 2, 3);
      const dg = ctx.createLinearGradient(-5, 0, 5, 0);
      dg.addColorStop(0, '#5c7064');
      dg.addColorStop(1, '#2a3832');
      ctx.fillStyle = dg;
      ctx.fill();
      ctx.strokeStyle = 'rgba(7,11,15,0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    U.roundRect(ctx, -w / 2, -h / 2, w, h, 5);
    if (open) {
      const ig = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
      ig.addColorStop(0, '#0b1015');
      ig.addColorStop(1, '#1b252b');
      ctx.fillStyle = ig;
    } else {
      const g = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
      g.addColorStop(0, '#5d7a6c');
      g.addColorStop(0.5, '#3a5047');
      g.addColorStop(1, '#1f2c27');
      ctx.fillStyle = g;
    }
    ctx.fill();
    ctx.strokeStyle = 'rgba(7,11,15,0.92)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    if (!open) {
      // door seam + handle
      ctx.strokeStyle = 'rgba(8,12,15,0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -h / 2 + 5);
      ctx.lineTo(0, h / 2 - 5);
      ctx.stroke();
      ctx.fillStyle = '#1a2328';
      U.roundRect(ctx, 3.5, -5, 3.6, 10, 1.6);
      ctx.fill();
      ctx.fillStyle = '#ffb066';
      U.roundRect(ctx, 4.4, -1.4, 1.8, 2.8, 0.8);
      ctx.fill();
      // vents
      ctx.strokeStyle = 'rgba(10,14,18,0.6)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(-w / 2 + 5, -h / 2 + 8 + i * 3.4);
        ctx.lineTo(-6, -h / 2 + 8 + i * 3.4);
        ctx.stroke();
      }
      // keypad
      ctx.fillStyle = '#161d22';
      U.roundRect(ctx, -w / 2 + 5, 8, 9, 8, 1.6);
      ctx.fill();
      const p = 0.5 + 0.5 * Math.sin(time * 3.6 + (con.seed % 40));
      ctx.fillStyle = 'rgba(95,224,160,' + (0.55 + 0.45 * p).toFixed(3) + ')';
      ctx.fillRect(-w / 2 + 7, 10.5, 5, 1.6);
      ctx.fillRect(-w / 2 + 7, 13, 3, 1.2);
      // orange band
      ctx.fillStyle = '#e8833a';
      ctx.fillRect(-w / 2 + 1.6, h / 2 - 8, w - 3.2, 3.4);
      // highlight
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      U.roundRect(ctx, -w / 2 + 3, -h / 2 + 3, w - 6, 3, 1.5);
      ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(130,155,170,0.22)';
      ctx.lineWidth = 1.2;
      U.roundRect(ctx, -w / 2 + 4, -h / 2 + 4, w - 8, h - 8, 3);
      ctx.stroke();
      if (con.items && con.items.length) {
        const p = 0.5 + 0.5 * Math.sin(time * 4 + (con.seed % 50));
        ctx.fillStyle = 'rgba(255,150,70,' + (0.16 + 0.22 * p).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(2, 1, 9 + p * 2, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,205,140,' + (0.5 + 0.4 * p).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(2, 1, 2.4, 0, TAU); ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawWreckArt(ctx, con, time) {
    const w = 58, h = 44;
    const open = con.state !== 'closed';
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    U.roundRect(ctx, -w / 2 + 7, -h / 2 + 9, w, h, 12);
    ctx.fill();

    // body
    U.roundRect(ctx, -w / 2, -h / 2, w, h, 12);
    const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, '#5a626d');
    g.addColorStop(0.5, '#363e48');
    g.addColorStop(1, '#1c232b');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(6,10,14,0.92)';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // panels / cracks
    ctx.strokeStyle = 'rgba(8,12,16,0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 8, -6); ctx.lineTo(-10, -6);
    ctx.moveTo(-w / 2 + 8, 4); ctx.lineTo(-16, 4);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(150,185,210,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(10, -h / 2 + 4); ctx.lineTo(18, -2); ctx.lineTo(12, 4);
    ctx.moveTo(18, -2); ctx.lineTo(24, -9);
    ctx.stroke();

    // hazard strip
    ctx.save();
    ctx.beginPath();
    ctx.rect(-w / 2 + 4, h / 2 - 9, 18, 5);
    ctx.clip();
    ctx.fillStyle = 'rgba(20,26,32,0.9)';
    ctx.fillRect(-w / 2 + 4, h / 2 - 9, 18, 5);
    ctx.strokeStyle = 'rgba(232,142,52,0.85)';
    ctx.lineWidth = 2.4;
    for (let i = -6; i < 24; i += 5) {
      ctx.beginPath();
      ctx.moveTo(-w / 2 + 4 + i, h / 2 - 4);
      ctx.lineTo(-w / 2 + 4 + i + 5, h / 2 - 9);
      ctx.stroke();
    }
    ctx.restore();

    // exposed core
    const cx = 6, cy = 1;
    if (open) {
      ctx.fillStyle = '#0c1116';
      ctx.beginPath(); ctx.arc(cx, cy, 11, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(120,150,175,0.35)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(cx, cy, 11, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(80,110,130,0.5)';
      ctx.beginPath(); ctx.arc(cx, cy, 3.4, 0, TAU); ctx.fill();
    } else {
      const p = 0.5 + 0.5 * Math.sin(time * 3 + (con.seed % 70));
      const rg = ctx.createRadialGradient(cx, cy, 1, cx, cy, 22);
      rg.addColorStop(0, 'rgba(255,160,80,' + (0.5 + 0.3 * p).toFixed(3) + ')');
      rg.addColorStop(1, 'rgba(255,120,50,0)');
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(cx, cy, 22, 0, TAU); ctx.fill();
      ctx.fillStyle = '#1a232b';
      ctx.beginPath(); ctx.arc(cx, cy, 11, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(232,142,52,0.85)';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(cx, cy, 8.4, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(255,180,100,' + (0.65 + 0.35 * p).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, TAU); ctx.fill();
    }

    // dangling wires
    ctx.strokeStyle = '#232c35';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 3, -h / 2 + 8);
    ctx.quadraticCurveTo(-w / 2 - 7, -h / 2 + 2, -w / 2 - 3, -h / 2 - 6);
    ctx.moveTo(-w / 2 + 1, h / 2 - 6);
    ctx.quadraticCurveTo(-w / 2 - 8, h / 2 + 1, -w / 2 - 2, h / 2 + 6);
    ctx.stroke();
    ctx.fillStyle = '#ff8a3d';
    ctx.beginPath(); ctx.arc(-w / 2 - 3, -h / 2 - 6, 1.8, 0, TAU); ctx.fill();

    if (open && con.items && con.items.length) {
      const p = 0.5 + 0.5 * Math.sin(time * 4 + (con.seed % 50));
      ctx.fillStyle = 'rgba(255,205,140,' + (0.45 + 0.4 * p).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(cx, cy, 2.4, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function drawDropArt(ctx, con, time) {
    const p = 0.5 + 0.5 * Math.sin(time * 4 + (con.seed % 30));
    ctx.save();
    // ground glow
    const rg = ctx.createRadialGradient(0, 0, 2, 0, 0, 34);
    rg.addColorStop(0, 'rgba(255,150,70,' + (0.22 + 0.14 * p).toFixed(3) + ')');
    rg.addColorStop(1, 'rgba(255,150,70,0)');
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(0, 0, 34, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,160,85,' + (0.35 + 0.35 * p).toFixed(3) + ')';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 5]);
    ctx.beginPath(); ctx.arc(0, 0, 19 + p * 2, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);

    // duffel / pile
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath(); ctx.ellipse(2, 5, 15, 10, 0.2, 0, TAU); ctx.fill();
    ctx.save();
    ctx.rotate(-0.18);
    U.roundRect(ctx, -13, -9, 26, 18, 7);
    const g = ctx.createLinearGradient(0, -9, 0, 9);
    g.addColorStop(0, '#6a6244');
    g.addColorStop(0.5, '#474332');
    g.addColorStop(1, '#25241c');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(7,11,15,0.9)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ff8a3d';
    ctx.fillRect(-2.4, -9, 4.8, 18);
    ctx.fillStyle = 'rgba(20,26,32,0.85)';
    ctx.fillRect(-9, -2, 4, 4);
    ctx.fillRect(5, -2, 4, 4);
    ctx.restore();
    // loose scrap bits
    ctx.fillStyle = '#8fa2b5';
    ctx.beginPath(); ctx.arc(-11, 9, 2.4, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(11, -8, 2, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawOreNodeArt(ctx, node, time) {
    const depleted = node.state !== 'ready';
    const t = time + (node.seed % 10);
    ctx.save();
    // ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.44)';
    ctx.beginPath(); ctx.ellipse(4, 10, 32, 20, 0, 0, TAU); ctx.fill();

    if (!depleted) {
      const p = 0.5 + 0.5 * Math.sin(t * 2.6);
      const g = ctx.createRadialGradient(0, -1, 4, 0, 0, 46);
      g.addColorStop(0, 'rgba(255,164,86,' + (0.20 + 0.17 * p).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,140,60,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, 46, 0, TAU); ctx.fill();
    }

    // rock cluster
    const rocks = [
      { x: -14, y: 6, w: 30, h: 23, r: 9, rot: -0.22, a: '#3e4d5d', b: '#1a222b' },
      { x: 13, y: 7, w: 28, h: 22, r: 8, rot: 0.28, a: '#374554', b: '#171e26' },
      { x: 0, y: -3, w: 35, h: 30, r: 11, rot: 0.04, a: '#4d5f71', b: '#212b36' },
    ];
    for (let i = 0; i < rocks.length; i++) {
      const rk = rocks[i];
      ctx.save();
      ctx.translate(rk.x, rk.y);
      ctx.rotate(rk.rot);
      const rg = ctx.createLinearGradient(-rk.w / 2, -rk.h / 2, rk.w / 2, rk.h / 2);
      rg.addColorStop(0, depleted ? '#333f4b' : rk.a);
      rg.addColorStop(1, depleted ? '#141a20' : rk.b);
      ctx.fillStyle = rg;
      U.roundRect(ctx, -rk.w / 2, -rk.h / 2, rk.w, rk.h, rk.r);
      ctx.fill();
      ctx.strokeStyle = 'rgba(7,11,15,0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
    // top facet highlight
    ctx.fillStyle = 'rgba(195,220,240,' + (depleted ? 0.05 : 0.12) + ')';
    ctx.beginPath();
    ctx.moveTo(-13, -14); ctx.lineTo(4, -19); ctx.lineTo(13, -11); ctx.lineTo(-4, -8);
    ctx.closePath(); ctx.fill();

    // cracks
    ctx.strokeStyle = 'rgba(8,12,17,0.55)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-19, 3); ctx.lineTo(-8, 7); ctx.lineTo(-2, 2);
    ctx.moveTo(9, -3); ctx.lineTo(16, 3); ctx.lineTo(23, 2);
    ctx.stroke();

    if (!depleted) {
      const pulse = 0.72 + 0.28 * Math.sin(t * 3.4);
      const shards = [
        { x: -9, y: 3, w: 9, h: 15, rot: -0.35, c: '#ffb066' },
        { x: 3, y: -1, w: 8, h: 13, rot: 0.2, c: '#ffc98a' },
        { x: 11, y: 5, w: 7, h: 11, rot: 0.55, c: '#ff9a52' },
        { x: -17, y: 8, w: 6, h: 9, rot: -0.7, c: '#ffb066' },
      ];
      for (let i = 0; i < shards.length; i++) {
        const s = shards[i];
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.rot);
        ctx.fillStyle = s.c;
        ctx.globalAlpha = pulse;
        ctx.beginPath();
        ctx.moveTo(0, -s.h);
        ctx.lineTo(s.w * 0.6, -s.h * 0.25);
        ctx.lineTo(s.w * 0.45, s.h * 0.5);
        ctx.lineTo(-s.w * 0.45, s.h * 0.5);
        ctx.lineTo(-s.w * 0.6, -s.h * 0.25);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(48,20,6,0.8)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,246,228,' + (0.5 + 0.38 * pulse).toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(0, -s.h * 0.92);
        ctx.lineTo(s.w * 0.28, -s.h * 0.2);
        ctx.lineTo(-s.w * 0.1, s.h * 0.1);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      const sp = 0.5 + 0.5 * Math.sin(t * 4.2);
      ctx.fillStyle = 'rgba(255,246,224,' + (0.35 + 0.55 * sp).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(-4, -10, 1.7 + sp * 1.3, 0, TAU); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(6,9,13,0.6)';
      ctx.beginPath(); ctx.ellipse(-9, 4, 6, 4.5, -0.4, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(5, 2, 5.5, 4, 0.3, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(13, 7, 4, 3, 0.5, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function drawScrapNodeArt(ctx, node, time) {
    const depleted = node.state !== 'ready';
    const t = time + (node.seed % 10);
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.44)';
    ctx.beginPath(); ctx.ellipse(4, 9, 30, 18, 0, 0, TAU); ctx.fill();

    if (!depleted) {
      const p = 0.5 + 0.5 * Math.sin(t * 3.1);
      const g = ctx.createRadialGradient(0, 0, 3, 0, 0, 40);
      g.addColorStop(0, 'rgba(130,200,255,' + (0.10 + 0.11 * p).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(110,170,240,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, 40, 0, TAU); ctx.fill();
    }

    function plate(x, y, w, h, rot, top) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      U.roundRect(ctx, -w / 2, -h / 2, w, h, 3);
      const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
      if (depleted) {
        g.addColorStop(0, '#4a5662'); g.addColorStop(1, '#1b222a');
      } else if (top) {
        g.addColorStop(0, '#8192a3'); g.addColorStop(0.5, '#566575'); g.addColorStop(1, '#232d38');
      } else {
        g.addColorStop(0, '#5d6c7c'); g.addColorStop(0.5, '#3d4a58'); g.addColorStop(1, '#1f2832');
      }
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(6,10,14,0.9)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = 'rgba(138,69,39,' + (depleted ? 0.35 : 0.58) + ')';
      ctx.beginPath(); ctx.ellipse(-w * 0.2, h * 0.1, w * 0.16, h * 0.26, 0.3, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(8,12,16,0.7)';
      ctx.beginPath(); ctx.arc(-w * 0.34, -h * 0.22, 1.4, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(w * 0.34, -h * 0.22, 1.4, 0, TAU); ctx.fill();
      ctx.restore();
    }

    plate(-10, 7, 30, 16, -0.35, false);
    plate(11, 8, 26, 15, 0.4, false);
    plate(0, 2, 34, 18, 0.08, true);

    if (!depleted) {
      // pipe
      ctx.save();
      ctx.translate(8, -5);
      ctx.rotate(-0.55);
      U.roundRect(ctx, -18, -4.5, 34, 9, 4.5);
      const pg = ctx.createLinearGradient(0, -4.5, 0, 4.5);
      pg.addColorStop(0, '#95a4b3'); pg.addColorStop(0.5, '#5a6876'); pg.addColorStop(1, '#2b3540');
      ctx.fillStyle = pg;
      ctx.fill();
      ctx.strokeStyle = 'rgba(6,10,14,0.9)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#2a333d';
      ctx.fillRect(-17, -5, 4, 10);
      ctx.restore();
      // gear
      ctx.save();
      ctx.translate(-8, -6);
      ctx.fillStyle = '#4a5867';
      ctx.beginPath(); ctx.arc(0, 0, 7, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(6,10,14,0.9)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.strokeStyle = '#3a4755';
      ctx.lineWidth = 2.4;
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3 + 0.3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 6.2, Math.sin(a) * 6.2);
        ctx.lineTo(Math.cos(a) * 9.2, Math.sin(a) * 9.2);
        ctx.stroke();
      }
      ctx.fillStyle = '#141b22';
      ctx.beginPath(); ctx.arc(0, 0, 2.6, 0, TAU); ctx.fill();
      ctx.restore();
      // glint
      const sp = 0.5 + 0.5 * Math.sin(t * 3.8);
      ctx.fillStyle = 'rgba(210,240,255,' + (0.35 + 0.55 * sp).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(9, -8, 1.5 + sp * 1.1, 0, TAU); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(10,14,19,0.45)';
      ctx.beginPath(); ctx.ellipse(-4, 1, 13, 6, 0.1, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function drawNodeArt(ctx, node, time) {
    if (node.type === 'ore') drawOreNodeArt(ctx, node, time);
    else drawScrapNodeArt(ctx, node, time);
  }

  function drawContainerArt(ctx, con, time) {
    switch (con.type) {
      case 'crate': return drawCrateArt(ctx, con, time);
      case 'locker': return drawLockerArt(ctx, con, time);
      case 'wreck': return drawWreckArt(ctx, con, time);
      case 'drop': return drawDropArt(ctx, con, time);
    }
  }

  // ------------------------------------------------------------ inventory
  function RaidInventory(opts) {
    opts = opts || {};
    this.slots = PACK_SLOTS;
    this.maxWeight = PACK_WEIGHT;
    this.items = [];            // backpack stacks [{id, count}]
    this.consumables = [];      // brought-in consumables [{id, count}]
    this.weaponId = opts.weaponId || 'pistol';
    this.armorId = opts.armorId || null;
    this.atRisk = opts.atRisk || 0;
    const meds = opts.meds || [];
    for (let i = 0; i < meds.length; i++) mergeStack(this.consumables, meds[i], 1);
  }

  RaidInventory.prototype.slotsUsed = function () { return this.items.length; };

  RaidInventory.prototype.weight = function () {
    let w = 0;
    for (let i = 0; i < this.items.length; i++) {
      const d = RS.ITEMS[this.items[i].id];
      if (d) w += d.weight * this.items[i].count;
    }
    return w;
  };

  RaidInventory.prototype.carriedValue = function () {
    let v = 0;
    for (let i = 0; i < this.items.length; i++) {
      const d = RS.ITEMS[this.items[i].id];
      if (d) v += d.value * this.items[i].count;
    }
    return v;
  };

  RaidInventory.prototype.consumablesValue = function () {
    let v = 0;
    for (let i = 0; i < this.consumables.length; i++) {
      const d = RS.ITEMS[this.consumables[i].id];
      if (d) v += d.value * this.consumables[i].count;
    }
    return v;
  };

  RaidInventory.prototype.count = function (list, id) {
    for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i].count;
    return 0;
  };

  // How many of `count` of item `id` can be squeezed into the backpack right now?
  RaidInventory.prototype.maxFit = function (id, count) {
    const def = RS.ITEMS[id];
    if (!def || count <= 0) return 0;
    let n = count;
    const remW = this.maxWeight - this.weight();
    if (def.weight > 0) n = Math.min(n, Math.floor((remW + 1e-6) / def.weight));
    if (n <= 0) return 0;
    const maxStack = def.maxStack || 1;
    const existing = this._stack(id);
    let room = 0;
    if (existing) room += Math.max(0, maxStack - existing.count);
    const freeSlots = this.slots - this.items.length;
    if (freeSlots > 0) room += freeSlots * maxStack;
    n = Math.min(n, room);
    return Math.max(0, n);
  };

  RaidInventory.prototype._stack = function (id) {
    for (let i = 0; i < this.items.length; i++) if (this.items[i].id === id) return this.items[i];
    return null;
  };

  // Add up to `count`; returns how many actually fit.
  RaidInventory.prototype.add = function (id, count) {
    const def = RS.ITEMS[id];
    if (!def) return 0;
    let n = this.maxFit(id, count);
    if (n <= 0) return 0;
    const maxStack = def.maxStack || 1;
    const added = n;
    // Fill existing stack first.
    let st = this._stack(id);
    if (st) {
      const take = Math.min(n, maxStack - st.count);
      st.count += take;
      n -= take;
    }
    while (n > 0 && this.items.length < this.slots) {
      const take = Math.min(n, maxStack);
      this.items.push({ id: id, count: take });
      n -= take;
    }
    return added;
  };

  // ------------------------------------------------------------- system
  function LootSystem(world, player, raid, camera, opts) {
    this.world = world;
    this.player = player;
    this.raid = raid;
    this.camera = camera;
    this.containers = world.containers || (world.containers = []);
    for (let i = 0; i < this.containers.length; i++) ensureGlint(this.containers[i]);
    this.nodes = world.nodes || (world.nodes = []);
    this.inv = new RaidInventory(opts || {});
    this.search = null;   // { c, t, time, kind: 'container' | 'node' }
    this.near = null;     // nearest interactable container / harvest node
    this.healCd = 0;
    this.lastError = '';
  }

  LootSystem.prototype.update = function (dt, input) {
    this.healCd = Math.max(0, this.healCd - dt);
    for (let i = 0; i < this.containers.length; i++) {
      const c = this.containers[i];
      if (c.popT > 0) c.popT = Math.max(0, c.popT - dt * 3);
      if (c.state === 'closed') c.searchT = 0;
    }
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.popT > 0) n.popT = Math.max(0, n.popT - dt * 3);
      if (n.state === 'ready' && !(this.search && this.search.c === n)) n.searchT = 0;
    }
    if (!this.player.alive) { this.search = null; this.near = null; return; }

    this.near = this._findNear();

    if (input.consumeInteract()) this.tryInteract();
    if (input.consumeHeal()) this.tryHeal();
    if (input.consumePack()) RS.LootUI.openBackpack(this);

    if (this.search) {
      const s = this.search;
      const c = s.c;
      const edgeDist = Math.hypot(c.x - this.player.x, c.y - this.player.y) - c.r;
      const valid = s.kind === 'node' ? c.state === 'ready' : c.state === 'closed';
      if (edgeDist > INTERACT_REACH + 28 || !valid) {
        this.cancelSearch();
      } else {
        s.t += dt;
        c.searchT = s.t;
        if (s.kind === 'node') {
          s.tickT = (s.tickT || 0) - dt;
          if (s.tickT <= 0) {
            s.tickT = 0.42;
            RS.Audio.mineTick();
            RS.Render.spawnSparks(c.x + (Math.random() - 0.5) * 26, c.y + (Math.random() - 0.5) * 14, 2, '#ffb066');
          }
        }
        if (s.t >= s.time) {
          if (s.kind === 'node') this.completeHarvest(c);
          else this.completeSearch(c);
        }
      }
    }
  };

  LootSystem.prototype._isInteractable = function (c) {
    if (c.isNode) return c.state === 'ready';
    if (c.state === 'closed') return true;
    return c.state === 'opened' && c.items && c.items.length > 0;
  };

  LootSystem.prototype._findNear = function () {
    const p = this.player;
    let best = null, bestD = 1e9;
    for (let i = 0; i < this.containers.length; i++) {
      const c = this.containers[i];
      if (!this._isInteractable(c)) continue;
      const edge = Math.hypot(c.x - p.x, c.y - p.y) - c.r;
      if (edge <= INTERACT_REACH && edge < bestD) { bestD = edge; best = c; }
    }
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (!this._isInteractable(n)) continue;
      const edge = Math.hypot(n.x - p.x, n.y - p.y) - n.r;
      if (edge <= INTERACT_REACH && edge < bestD) { bestD = edge; best = n; }
    }
    return best;
  };

  LootSystem.prototype.tryInteract = function () {
    if (this.search) { this.cancelSearch(); return; }
    const c = this.near;
    if (!c || !this.player.alive) return;
    if (c.isNode) {
      if (c.state !== 'ready') return;
      const time = c.harvestTime * RS.Skills.harvestSpeedMul();
      this.search = { c: c, t: 0, time: time, kind: 'node', tickT: 0.1 };
      c.searchT = 0;
      RS.Audio.mineStart();
      return;
    }
    if (c.state === 'opened' && c.items && c.items.length) {
      RS.Audio.uiOpen();
      RS.LootUI.openLoot(this, c);
      return;
    }
    if (c.state !== 'closed') return;
    this.search = { c: c, t: 0, time: c.searchTime * RS.Skills.scavengeSpeedMul(), kind: 'container' };
    c.searchT = 0;
    RS.Audio.searchStart();
  };

  LootSystem.prototype.cancelSearch = function () {
    if (!this.search) return;
    this.search.c.searchT = 0;
    this.search = null;
  };

  LootSystem.prototype.completeSearch = function (c) {
    this.search = null;
    if (!c.items) c.items = rollContainer(c);
    c.state = c.items.length ? 'opened' : 'empty';
    c.popT = 1;
    ensureGlint(c);
    RS.Audio.searchDone(c.glintRank || 0);
    if ((c.glintRank || 0) >= 2) {
      const col = c.glintColor || '#ffb066';
      RS.Render.spawnSparks(c.x, c.y - c.h * 0.35, 8, col);
      for (let i = 0; i < 5; i++) {
        RS.Render.spawnGlint(c.x + (Math.random() - 0.5) * c.w * 0.8, c.y - c.h * 0.4 + (Math.random() - 0.5) * 12, col);
      }
    }
    if (RS.Skills) {
      const tn = RS.Skills.TUNING;
      const tier = c.tier || 1;
      const xp = c.type === 'drop' ? tn.dropXpBase + tier * tn.dropXpPerTier : tn.scavengeXpBase + tier * tn.scavengeXpPerTier;
      RS.Skills.addXp('scavenging', xp);
    }
    if (c.items.length) {
      RS.LootUI.openLoot(this, c);
    } else {
      RS.Render.spawnFloat('EMPTY', c.x, c.y - 26, '#9fb0c2', 13);
    }
  };

  LootSystem.prototype._spawnDrop = function (x, y, items, tier) {
    const c = {
      type: 'drop', name: 'Salvage Pile', icon: 'pile',
      x: x, y: y, w: 30, h: 30, r: 16, solid: false,
      seed: (Math.floor(Math.random() * 1e9)) >>> 0,
      tier: tier || 1,
      state: 'closed',
      items: items,
      searchTime: DROP_SEARCH_TIME,
      searchT: 0,
      popT: 1,
      drop: true,
    };
    ensureGlint(c);
    this.containers.push(c);
    return c;
  };

  // Finish a harvest node: roll yield, add the Salvaging bonus, fill the pack
  // and drop anything that didn't fit as a salvage pile on the ground.
  LootSystem.prototype.completeHarvest = function (node) {
    this.search = null;
    const bonus = RS.Skills ? RS.Skills.harvestYieldBonus() : 0;
    const base = node.yieldMin + Math.floor(Math.random() * (node.yieldMax - node.yieldMin + 1));
    const total = base + bonus;
    const fit = this.inv.maxFit(node.item, total);
    if (fit <= 0) {
      node.searchT = 0;
      node.popT = 0.35;
      RS.Render.spawnFloat('PACK FULL', node.x, node.y - 32, '#ff8a8a', 13);
      RS.Audio.empty();
      return;
    }
    const added = this.inv.add(node.item, fit);
    node.state = 'depleted';
    node.searchT = 0;
    node.popT = 1;
    const leftover = total - added;
    if (leftover > 0) {
      this._spawnDrop(node.x + 28, node.y + 10, [{ id: node.item, count: leftover }], 1);
    }
    const def = RS.ITEMS[node.item];
    RS.Render.spawnFloat('+' + added + ' ' + (def ? def.name.toUpperCase() : String(node.item).toUpperCase()), node.x, node.y - 32, '#ffd28a', 13);
    RS.Render.spawnSparks(node.x, node.y, 10, '#ffb066');
    RS.Render.spawnSmoke(node.x, node.y, -Math.PI / 2, 26);
    RS.Audio.harvestDone();
    if (RS.Skills) {
      RS.Skills.addXp('salvaging', node.xp + added * RS.Skills.TUNING.salvageXpPerItem);
    }
  };

  LootSystem.prototype.onEnemyDeath = function (enemy) {
    if (!enemy || !enemy.dropLoot) return;
    let items = enemy.dropLoot.items;
    if (!items) items = rollEnemyDrop(enemy);
    if (!items.length) return;
    const c = {
      type: 'drop', name: 'Salvage Pile', icon: 'pile',
      x: enemy.x, y: enemy.y, w: 30, h: 30, r: 16, solid: false,
      seed: (Math.floor(Math.random() * 1e9)) >>> 0,
      tier: enemy.lootTier || 1,
      state: 'closed',
      items: items,
      searchTime: DROP_SEARCH_TIME,
      searchT: 0,
      popT: 1,
      drop: true,
    };
    ensureGlint(c);
    this.containers.push(c);
  };

  // --- container looting
  LootSystem.prototype.takeFromContainer = function (c, index) {
    if (!c || !c.items || index < 0 || index >= c.items.length) return 0;
    const stack = c.items[index];
    const fit = this.inv.maxFit(stack.id, stack.count);
    if (fit <= 0) return 0;
    const added = this.inv.add(stack.id, fit);
    if (added <= 0) return 0;
    stack.count -= added;
    if (stack.count <= 0) c.items.splice(index, 1);
    if (c.items.length === 0) c.state = 'empty';
    RS.Audio.pickup();
    return added;
  };

  LootSystem.prototype.takeAllFromContainer = function (c) {
    if (!c || !c.items) return 0;
    let total = 0;
    for (let i = c.items.length - 1; i >= 0; i--) {
      const stack = c.items[i];
      const fit = this.inv.maxFit(stack.id, stack.count);
      if (fit <= 0) continue;
      const added = this.inv.add(stack.id, fit);
      if (added > 0) {
        stack.count -= added;
        total += added;
        if (stack.count <= 0) c.items.splice(i, 1);
      }
    }
    if (total > 0) RS.Audio.pickup();
    if (c.items.length === 0) c.state = 'empty';
    return total;
  };

  // --- backpack management
  LootSystem.prototype.dropStack = function (index) {
    if (index < 0 || index >= this.inv.items.length) return null;
    const removed = this.inv.items.splice(index, 1)[0];
    RS.Audio.drop();
    return removed;
  };

  LootSystem.prototype._consumeFrom = function (where, index, id) {
    const list = where === 'loadout' ? this.inv.consumables : this.inv.items;
    const st = list[index];
    if (!st || st.id !== id) return false;
    st.count -= 1;
    if (st.count <= 0) list.splice(index, 1);
    return true;
  };

  // Use a consumable / ammo pack from the loadout supply or the backpack.
  LootSystem.prototype.useItem = function (where, index) {
    const list = where === 'loadout' ? this.inv.consumables : this.inv.items;
    const st = list[index];
    if (!st) return { ok: false, msg: 'Missing item' };
    const def = RS.ITEMS[st.id];
    if (!def) return { ok: false, msg: 'Unknown item' };
    const p = this.player;
    if (!p.alive) return { ok: false, msg: 'Down' };
    if (def.cat === 'consumable' && def.heal) {
      const healed = p.heal(def.heal);
      if (healed <= 0) return { ok: false, msg: 'Vitals full' };
      this._consumeFrom(where, index, st.id);
      this.healCd = 0.45;
      RS.Render.spawnFloat('+' + healed, p.x, p.y - 28, '#6fe8ab', 15);
      RS.Audio.heal();
      return { ok: true, msg: 'Healed ' + healed };
    }
    if (def.cat === 'ammo') {
      const w = p.weapon;
      if (!w || !w.def || w.def.ammo !== st.id) {
        return { ok: false, msg: 'Wrong ammo type' };
      }
      const need = w.def.reserveMax || ((w.def.reserve || 0) + (w.def.ammoPerPack || 0) * 3) || 9999;
      const room = Math.max(0, need - w.reserve);
      if (room <= 0) return { ok: false, msg: 'Reserve full' };
      const rounds = Math.min(def.rounds, room);
      w.reserve += rounds;
      this._consumeFrom(where, index, st.id);
      RS.Render.spawnFloat('+' + rounds + ' AMMO', p.x, p.y - 28, '#ffcf8a', 14);
      RS.Audio.reloadDone();
      return { ok: true, msg: '+' + rounds + ' rounds' };
    }
    return { ok: false, msg: 'Cannot use' };
  };

  LootSystem.prototype._healSources = function () {
    const out = [];
    for (let i = 0; i < this.inv.consumables.length; i++) {
      const d = RS.ITEMS[this.inv.consumables[i].id];
      if (d && d.heal) out.push({ where: 'loadout', index: i, def: d });
    }
    for (let i = 0; i < this.inv.items.length; i++) {
      const d = RS.ITEMS[this.inv.items[i].id];
      if (d && d.heal) out.push({ where: 'pack', index: i, def: d });
    }
    return out;
  };

  LootSystem.prototype.canHeal = function () {
    const p = this.player;
    if (!p.alive || p.hp >= p.maxHp) return false;
    return this._healSources().length > 0;
  };

  LootSystem.prototype.healStock = function () {
    const src = this._healSources();
    let n = 0;
    for (let i = 0; i < src.length; i++) {
      const list = src[i].where === 'loadout' ? this.inv.consumables : this.inv.items;
      n += list[src[i].index].count;
    }
    return n;
  };

  // Pick the smallest heal that covers the missing vitals; fall back to the
  // biggest available when nothing fully covers it.
  LootSystem.prototype.tryHeal = function () {
    const p = this.player;
    if (!p.alive || this.healCd > 0) return false;
    const deficit = p.maxHp - p.hp;
    if (deficit <= 0) return false;
    const src = this._healSources();
    if (!src.length) return false;
    let pick = null;
    for (let i = 0; i < src.length; i++) {
      if (src[i].def.heal >= deficit) {
        if (!pick || src[i].def.heal < pick.def.heal) pick = src[i];
      }
    }
    if (!pick) {
      for (let i = 0; i < src.length; i++) {
        if (!pick || src[i].def.heal > pick.def.heal) pick = src[i];
      }
    }
    const res = this.useItem(pick.where, pick.index);
    if (res.ok) this.healCd = 0.45;
    return res.ok;
  };

  // --- raid outcome
  LootSystem.prototype.extract = function () {
    const items = [];
    for (let i = 0; i < this.inv.items.length; i++) items.push({ id: this.inv.items[i].id, count: this.inv.items[i].count });
    for (let i = 0; i < this.inv.consumables.length; i++) items.push({ id: this.inv.consumables[i].id, count: this.inv.consumables[i].count });
    if (this.inv.weaponId) items.push({ id: this.inv.weaponId, count: 1 });
    if (this.inv.armorId) items.push({ id: this.inv.armorId, count: 1 });
    let value = 0, count = 0;
    for (let i = 0; i < items.length; i++) {
      const d = RS.ITEMS[items[i].id];
      if (!d) continue;
      value += d.value * items[i].count;
      count += items[i].count;
    }
    RS.Save.addToStash(items, true);
    return { value: value, count: count, lootValue: this.inv.carriedValue(), items: items };
  };

  LootSystem.prototype.lose = function () {
    const value = this.inv.atRisk + this.inv.carriedValue();
    let count = 0;
    for (let i = 0; i < this.inv.items.length; i++) count += this.inv.items[i].count;
    return { value: value, count: count, lootValue: this.inv.carriedValue(), items: [] };
  };

  // --- drawing (world space)
  LootSystem.prototype.draw = function (ctx, time) {
    const list = this.containers;
    // Ground pass for drops first so bags sit on top of their glow.
    ctx.save();
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.type !== 'drop') continue;
      ctx.save();
      ctx.translate(c.x, c.y);
      drawDropArt(ctx, c, time);
      drawLootGlint(ctx, c, time);
      ctx.restore();
    }
    // Bodies (containers + harvest nodes), painter-sorted by y.
    const sorted = [];
    for (let i = 0; i < list.length; i++) if (list[i].type !== 'drop') sorted.push(list[i]);
    for (let i = 0; i < this.nodes.length; i++) sorted.push(this.nodes[i]);
    sorted.sort(function (a, b) { return a.y - b.y; });
    for (let i = 0; i < sorted.length; i++) {
      const c = sorted[i];
      ctx.save();
      ctx.translate(c.x, c.y);
      if (c.popT > 0) {
        const k = c.popT;
        ctx.scale(1 + 0.06 * k, 1 + 0.06 * k);
      }
      if (c.isNode) drawNodeArt(ctx, c, time);
      else {
        drawContainerArt(ctx, c, time);
        drawLootGlint(ctx, c, time);
      }
      ctx.restore();
    }
    ctx.restore();
  };

  // Rings / progress drawn above entities.
  LootSystem.prototype.drawOverlay = function (ctx, time) {
    // Nearest interactable highlight
    const c = this.near;
    if (c && !this.search) {
      const p = 0.5 + 0.5 * Math.sin(time * 5);
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.strokeStyle = c.isNode
        ? (c.type === 'ore' ? 'rgba(255,176,102,' + (0.35 + 0.35 * p).toFixed(3) + ')' : 'rgba(140,210,255,' + (0.35 + 0.35 * p).toFixed(3) + ')')
        : 'rgba(255,160,90,' + (0.35 + 0.35 * p).toFixed(3) + ')';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -time * 22;
      ctx.beginPath();
      ctx.ellipse(0, c.h * 0.28, c.r + 14 + p * 2, (c.r + 14 + p * 2) * 0.66, 0, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    // Search / harvest progress ring above the target
    if (this.search) {
      const s = this.search;
      const sc = s.c;
      const frac = U.clamp(s.t / s.time, 0, 1);
      const ry = sc.y - sc.h / 2 - 30;
      const nodeKind = s.kind === 'node';
      ctx.save();
      ctx.translate(sc.x, ry);
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(8,12,17,0.78)';
      ctx.beginPath(); ctx.arc(0, 0, 16, 0, TAU); ctx.stroke();
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = 'rgba(150,180,210,0.28)';
      ctx.beginPath(); ctx.arc(0, 0, 16, 0, TAU); ctx.stroke();
      ctx.strokeStyle = nodeKind ? (sc.type === 'ore' ? '#ffb066' : '#7fc8ff') : '#ff9a4d';
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0, 16, -Math.PI / 2, -Math.PI / 2 + TAU * frac); ctx.stroke();
      ctx.font = '800 9px ui-monospace, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = nodeKind ? '#e6f6ff' : '#ffe4cc';
      ctx.fillText(Math.round(frac * 100) + '%', 0, 1);
      ctx.restore();
    }
  };

  LootSystem.prototype.drawMinimap = function (c, s) {
    const list = this.containers;
    for (let i = 0; i < list.length; i++) {
      const con = list[i];
      if (con.state === 'empty') continue;
      const px = con.x * s, py = con.y * s;
      if (con.type === 'drop') {
        c.fillStyle = 'rgba(255,176,102,0.95)';
        c.beginPath(); c.arc(px, py, 2, 0, TAU); c.fill();
      } else if (con.state === 'closed') {
        c.fillStyle = 'rgba(140,215,255,0.85)';
        c.fillRect(px - 1.4, py - 1.4, 2.8, 2.8);
      } else {
        c.fillStyle = 'rgba(255,176,102,0.9)';
        c.fillRect(px - 1.4, py - 1.4, 2.8, 2.8);
      }
    }
    // Harvest nodes: small diamonds (amber for ore, steel blue for scrap).
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.state !== 'ready') continue;
      const px = n.x * s, py = n.y * s;
      c.fillStyle = n.type === 'ore' ? 'rgba(255,176,102,0.95)' : 'rgba(150,215,255,0.9)';
      c.beginPath();
      c.moveTo(px, py - 2.6); c.lineTo(px + 2.2, py); c.lineTo(px, py + 2.6); c.lineTo(px - 2.2, py);
      c.closePath();
      c.fill();
    }
  };

  RS.Loot = {
    CONTAINER_TYPES,
    NODE_TYPES,
    PACK_SLOTS,
    PACK_WEIGHT,
    INTERACT_REACH,
    rollContainer,
    rollEnemyDrop,
    buildMapContainers,
    buildMapNodes,
  };
  RS.RaidInventory = RaidInventory;
  RS.LootSystem = LootSystem;
})();
