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
      ['bandage', 9], ['ore', 7], ['circuit', 4], ['medkit', 3],
    ],
    2: [
      ['wiring', 15], ['ore', 14], ['circuit', 14], ['scrap_metal', 9],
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

  function pickWeighted(table, rng) {
    let total = 0;
    for (let i = 0; i < table.length; i++) total += table[i][1];
    let r = rng() * total;
    for (let i = 0; i < table.length; i++) {
      r -= table[i][1];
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
    for (let i = 0; i < rolls; i++) {
      const id = pickWeighted(table, rng);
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
    this.inv = new RaidInventory(opts || {});
    this.search = null;   // { c, t }
    this.near = null;     // nearest interactable container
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
    if (!this.player.alive) { this.search = null; this.near = null; return; }

    this.near = this._findNear();

    if (input.consumeInteract()) this.tryInteract();
    if (input.consumeHeal()) this.tryHeal();
    if (input.consumePack()) RS.LootUI.openBackpack(this);

    if (this.search) {
      const c = this.search.c;
      const edgeDist = Math.hypot(c.x - this.player.x, c.y - this.player.y) - c.r;
      if (edgeDist > INTERACT_REACH + 28 || c.state !== 'closed') {
        this.cancelSearch();
      } else {
        this.search.t += dt;
        c.searchT = this.search.t;
        if (this.search.t >= c.searchTime) this.completeSearch(c);
      }
    }
  };

  LootSystem.prototype._isInteractable = function (c) {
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
    return best;
  };

  LootSystem.prototype.tryInteract = function () {
    if (this.search) { this.cancelSearch(); return; }
    const c = this.near;
    if (!c || !this.player.alive) return;
    if (c.state === 'opened' && c.items && c.items.length) {
      RS.Audio.uiOpen();
      RS.LootUI.openLoot(this, c);
      return;
    }
    if (c.state !== 'closed') return;
    this.search = { c: c, t: 0 };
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
    RS.Audio.searchDone();
    if (c.items.length) {
      RS.LootUI.openLoot(this, c);
    } else {
      RS.Render.spawnFloat('EMPTY', c.x, c.y - 26, '#9fb0c2', 13);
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
      const need = w.def.reserveMax || 9999;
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
      ctx.restore();
    }
    // Bodies, painter-sorted by y.
    const sorted = list.slice().sort(function (a, b) { return a.y - b.y; });
    for (let i = 0; i < sorted.length; i++) {
      const c = sorted[i];
      if (c.type === 'drop') continue;
      ctx.save();
      ctx.translate(c.x, c.y);
      if (c.popT > 0) {
        const k = c.popT;
        ctx.scale(1 + 0.06 * k, 1 + 0.06 * k);
      }
      drawContainerArt(ctx, c, time);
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
      ctx.strokeStyle = 'rgba(255,160,90,' + (0.35 + 0.35 * p).toFixed(3) + ')';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -time * 22;
      ctx.beginPath();
      ctx.ellipse(0, c.h * 0.28, c.r + 14 + p * 2, (c.r + 14 + p * 2) * 0.66, 0, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    // Search progress ring above the container
    if (this.search) {
      const s = this.search;
      const sc = s.c;
      const frac = U.clamp(s.t / sc.searchTime, 0, 1);
      const ry = sc.y - sc.h / 2 - 30;
      ctx.save();
      ctx.translate(sc.x, ry);
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(8,12,17,0.78)';
      ctx.beginPath(); ctx.arc(0, 0, 16, 0, TAU); ctx.stroke();
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = 'rgba(150,180,210,0.28)';
      ctx.beginPath(); ctx.arc(0, 0, 16, 0, TAU); ctx.stroke();
      ctx.strokeStyle = '#ff9a4d';
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0, 16, -Math.PI / 2, -Math.PI / 2 + TAU * frac); ctx.stroke();
      ctx.font = '800 9px ui-monospace, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffe4cc';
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
  };

  RS.Loot = {
    CONTAINER_TYPES,
    PACK_SLOTS,
    PACK_WEIGHT,
    INTERACT_REACH,
    rollContainer,
    rollEnemyDrop,
    buildMapContainers,
  };
  RS.RaidInventory = RaidInventory;
  RS.LootSystem = LootSystem;
})();
