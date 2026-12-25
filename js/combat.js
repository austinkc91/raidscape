// Raidscape — combat: spell casting, melee swings, mana abilities, enemy AI, art and telegraphs.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;
  const CFG = RS.CFG;
  const TAU = U.TAU;
  const T = RS.TILE;
  const TILE = CFG.tile;

  // Roadmap #22 — deliberate aimed shot risk window. A stationary ranger
  // steadily charges the bow; the fully charged shot trades mobility for a
  // much tighter angle and a steadier hand at identical damage/mana cost,
  // then the window must re-charge from zero.
  const MUZZLE_REACH = 44;
  const BOW_SIDE = 4;
  const AIM_READY_TIME = 0.9;   // seconds of stillness before the next shot is aimed
  const AIM_SPREAD_MUL = 0.25;  // aimed shot holds 75% tighter native spread
  // 35verdant-hushed-hunter — deliberate buildcraft alternative. A genuinely
  // charged (0.9 s), stationary, fully aimed, paid Hunter's Bow shot launches
  // with only a faint 104 px noise (vs the native 260 px), and on the first
  // genuine positive hit of that exact shot an ordinary, unaware, surviving
  // patrol victim omits only that one original camp shout. Every native
  // victim-alert semantic (alertT, lastSeen, '!' notify, attack state) stays.
  // No cooldown, no stealth, no invisibility.
  const HUSHED_LAUNCH_NOISE = 104;
  function isHushedHunterBowDef(def) {
    return !!def && (def.base || def.id) === 'hunter_bow' && def.kind === 'ranged';
  }
  // Tempered definitions are rebuilt even when only armor changes. Match
  // the full worn ID here; the weapon revision catches swaps away and back.
  function wearsWeapon(player, id) {
    const def = player.weapon && player.weapon.def;
    return !!def && def.id === id &&
      (!player.gearDefs || (player.gearDefs.weapon && player.gearDefs.weapon.id === id));
  }
  const AIM_ACC_BONUS = 0.06;   // aimed shot reads the target more accurately

  function hexA(hex, a) {
    if (typeof hex !== 'string' || hex[0] !== '#') return 'rgba(200,160,255,' + a.toFixed(3) + ')';
    let h = hex.slice(1);
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a.toFixed(3) + ')';
  }

  // 3D FX helper: emits a pooled 3D particle burst (plus an optional transient
  // flash light) in the Three.js scene. No-op when the 3D renderer isn't ready.
  function burst3D(x, y, opts) {
    if (RS.Scene3D && RS.Scene3D.ready && typeof RS.Scene3D.spawnFx === 'function') {
      RS.Scene3D.spawnFx(x, y, opts || {});
    }
  }

  // ------------------------------------------------------------ geometry
  function segCircleDist2(ax, ay, bx, by, cx, cy) {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? ((cx - ax) * dx + (cy - ay) * dy) / l2 : 0;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const px = ax + dx * t - cx, py = ay + dy * t - cy;
    return px * px + py * py;
  }

  // First parameter t in [0,1] where segment a->b enters the circle (c,r).
  // Callers pre-check that the segment intersects the circle (segCircleDist2).
  function segEntryT(ax, ay, bx, by, cx, cy, r) {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    if (l2 <= 0) return 0;
    const fx = ax - cx, fy = ay - cy;
    const qc = fx * fx + fy * fy - r * r;
    if (qc <= 0) return 0; // segment starts inside the circle
    const qb = 2 * (fx * dx + fy * dy);
    const disc = qb * qb - 4 * l2 * qc;
    if (disc < 0) return 1;
    let t = (-qb - Math.sqrt(disc)) / (2 * l2);
    if (t < 0) t = 0; else if (t > 1) t = 1;
    return t;
  }

  // Orders a hostile bolt's first physical contact between the actual player
  // and the paid follower on one frame segment (b.px,b.py -> nx,ny). Returns
  // { folT, pT }: -1 / Infinity mark "no contact". The follower must be
  // touched strictly before the player to absorb; an equal or later contact
  // leaves the hit on the player (no follower-behind-player protection).
  function hostileContactOrder(b, nx, ny, player) {
    const out = { folT: -1, pT: Infinity };
    if (RS.Followers && RS.Followers.projectileContactT) {
      out.folT = RS.Followers.projectileContactT(b, b.px, b.py, nx, ny);
    }
    if (player && player.alive) {
      const rr = CFG.combat.playerHitRadius + b.r;
      if (segCircleDist2(b.px, b.py, nx, ny, player.x, player.y) <= rr * rr) {
        out.pT = segEntryT(b.px, b.py, nx, ny, player.x, player.y, rr);
      }
    }
    return out;
  }

  function segAABB(ax, ay, bx, by, x0, y0, x1, y1) {
    const dx = bx - ax, dy = by - ay;
    let t0 = 0, t1 = 1;
    if (Math.abs(dx) < 1e-6) {
      if (ax < x0 || ax > x1) return false;
    } else {
      let ta = (x0 - ax) / dx, tb = (x1 - ax) / dx;
      if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) return false;
    }
    if (Math.abs(dy) < 1e-6) {
      if (ay < y0 || ay > y1) return false;
    } else {
      let ta = (y0 - ay) / dy, tb = (y1 - ay) / dy;
      if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) return false;
    }
    return true;
  }

  // Does the straight line cross a wall tile or a solid prop?
  // `skipBreakables` ignores smashable barrel/crate colliders so swings and
  // spells can reach a barrel/crate (the caller tests breakables separately).
  function worldSegBlocked(world, ax, ay, bx, by, skipBreakables) {
    // Fast spatial-hash path (see world.js segBlocked).
    if (world && typeof world.segBlocked === 'function') return world.segBlocked(ax, ay, bx, by, skipBreakables);
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(len / 14));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const tx = Math.floor((ax + dx * t) / TILE);
      const ty = Math.floor((ay + dy * t) / TILE);
      if (world.tileAt(tx, ty) === T.WALL) return true;
    }
    const cols = world.colliders;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (c.disabled) continue;
      if (skipBreakables && c.container && c.container.breakable) continue;
      if (c.r !== undefined) {
        if (segCircleDist2(ax, ay, bx, by, c.x, c.y) < c.r * c.r) return true;
      } else {
        if (segAABB(ax, ay, bx, by, c.x - c.w / 2, c.y - c.h / 2, c.x + c.w / 2, c.y + c.h / 2)) return true;
      }
    }
    return false;
  }

  function losClear(world, ax, ay, bx, by) {
    return !worldSegBlocked(world, ax, ay, bx, by);
  }

  // ------------------------------------------------------------ spawning
  function findFreeSpot(world, rng, r, minSpawnDist, others, minOther) {
    for (let tries = 0; tries < 200; tries++) {
      const x = 110 + rng() * (world.w - 220);
      const y = 110 + rng() * (world.h - 220);
      if (world.isBlocked(x, y, r + 14)) continue;
      // Campfires are safe rest spots: never spawn a foe on or near one.
      if (world.campfireAt && world.campfireAt(x, y, r + 30)) continue;
      if (Math.hypot(x - world.spawn.x, y - world.spawn.y) < minSpawnDist) continue;
      let ok = true;
      const zones = world.zones || RS.ZONES;
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        if (Math.hypot(x - z.x, y - z.y) < z.radius + 130) { ok = false; break; }
      }
      if (!ok) continue;
      const lairs = world.bossLairs || RS.BOSS_LAIRS || [];
      for (let i = 0; i < lairs.length; i++) {
        if (Math.hypot(x - lairs[i].x, y - lairs[i].y) < lairs[i].radius + 130) { ok = false; break; }
      }
      if (!ok) continue;
      if (others) {
        for (let i = 0; i < others.length; i++) {
          if (Math.hypot(x - others[i].x, y - others[i].y) < minOther) { ok = false; break; }
        }
      }
      if (ok) return { x: x, y: y };
    }
    return { x: world.w / 2, y: world.h / 2 };
  }

  // Dungeon room camps carry an optional `room` rect ({x0,y0,x1,y1}) on the
  // camp definition. Foes belonging to a room camp stay inside that room:
  // they never spot or chase a raider through a doorway and walk home if
  // knocked past the room bounds.
  function inCampRoom(camp, x, y) {
    const r = camp && camp.room;
    if (!r) return true;
    return x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
  }

  // Put every floor trap in a dungeon world back to its idle state.
  function resetDungeonTraps(world) {
    const traps = world && world.traps;
    if (!traps) return;
    for (let i = 0; i < traps.length; i++) {
      const tr = traps[i];
      tr.state = 'idle';
      tr.t = 0;
      tr.lit = 0;
      tr.fired = false;
    }
  }

  // Camp patrol waypoints: four open spots around the camp centre so camp
  // foes idle and wander inside their own home patch rather than roving the
  // whole map. Laid out with the camp's seed rng at spawn.
  function buildWaypoints(world, rng, x, y, r, camp) {
    const pts = [];
    if (camp) {
      const cx = camp.x, cy = camp.y;
      const maxR = Math.max(60, Math.min(camp.radius * 0.82, 260));
      const minR = Math.max(28, Math.min(camp.radius * 0.32, 90));
      const room = camp.room || null;
      const loX = room ? room.x0 + r + 14 : 90;
      const hiX = room ? room.x1 - r - 14 : world.w - 90;
      const loY = room ? room.y0 + r + 14 : 90;
      const hiY = room ? room.y1 - r - 14 : world.h - 90;
      for (let i = 0; i < 4; i++) {
        for (let tries = 0; tries < 30; tries++) {
          const a = rng() * TAU;
          const d = minR + rng() * Math.max(1, maxR - minR);
          const px = U.clamp(cx + Math.cos(a) * d, loX, Math.max(loX, hiX));
          const py = U.clamp(cy + Math.sin(a) * d, loY, Math.max(loY, hiY));
          if (world.isBlocked(px, py, r + 12)) continue;
          if (world.campfireAt && world.campfireAt(px, py, r + 20)) continue;
          if (!losClear(world, cx, cy, px, py)) continue;
          pts.push({ x: px, y: py });
          break;
        }
      }
      if (pts.length === 0) pts.push({ x: cx, y: cy });
      return pts;
    }
    for (let i = 0; i < 4; i++) {
      for (let tries = 0; tries < 30; tries++) {
        const a = rng() * TAU;
        const d = 150 + rng() * 360;
        const px = U.clamp(x + Math.cos(a) * d, 90, world.w - 90);
        const py = U.clamp(y + Math.sin(a) * d, 90, world.h - 90);
        if (world.isBlocked(px, py, r + 12)) continue;
        if (world.campfireAt && world.campfireAt(px, py, r + 20)) continue;
        if (!losClear(world, x, y, px, py)) continue;
        pts.push({ x: px, y: py });
        break;
      }
    }
    if (pts.length === 0) pts.push({ x: x, y: y });
    return pts;
  }

  // Only the physical Stormfang approach has this road. Keep the seeded
  // home waypoints intact so a blocked watch falls back to normal patrol.
  function assignTempestWatch(world, camp) {
    if (world.modifier?.id !== 'swarm' || world.region?.id !== 'storm' ||
        world.continentProfile?.id !== 'storm' || camp.id !== 'storm-camp-2' ||
        camp.x !== 24796 || camp.y !== 5020 || camp.radius !== 170 || camp.leash !== 930 ||
        camp.room || !Array.isArray(world.paths)) return;
    const elite = camp.members.find(e => e.rank === 'elite');
    const champion = camp.members.find(e => e.rank === 'champion');
    if (!elite || !champion) return;

    const home = { x: camp.x, y: camp.y };
    const east = { x: 25090.30, y: 5753.12 };
    const west = { x: 24964.63, y: 5800.71 };
    const distance = RS.ContinentRuntime?.localDistanceToPath;
    if (!distance || !world.paths.some(line => Array.isArray(line) &&
        line.every(pt => Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) &&
        distance([line], east.x, east.y) < 1 && distance([line], west.x, west.y) < 1)) return;

    // Sample the entire triangle and both spawn approaches with room for
    // the body's radius and the turn before each waypoint.
    const pad = Math.max(elite.r, champion.r) + 26;
    function clear(a, b) {
      const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 8) || 1;
      for (let i = 0; i <= steps; i++) {
        const x = a.x + (b.x - a.x) * i / steps;
        const y = a.y + (b.y - a.y) * i / steps;
        if (Math.hypot(x - home.x, y - home.y) + pad > camp.leash ||
            world.isBlocked(x, y, pad) || world.campfireAt?.(x, y, pad)) return false;
      }
      return true;
    }
    if (!clear(elite, home) || !clear(champion, home) || !clear(home, east) ||
        !clear(east, west) || !clear(west, home)) return;
    elite.tempestHomeWaypoints = elite.waypoints;
    champion.tempestHomeWaypoints = champion.waypoints;
    elite.waypoints = [home, east, west];
    champion.waypoints = [home, west, east];
  }

  // Scale a camp roster to a headcount multiplier. Boss entries (the Lich and
  // lair bosses) stay unique, while the rest are distributed proportionally
  // so Monster Swarm's +40% grows the camp without cloning bosses.
  function scaleCampRoster(roster, mul) {
    const out = [];
    if (!roster || !roster.length) return out;
    const entries = [];
    let baseTotal = 0;
    for (let i = 0; i < roster.length; i++) {
      const r = roster[i];
      const def = RS.ENEMY_TYPES[r.type];
      if (!def) continue;
      const base = Math.max(1, r.count || 1);
      entries.push({ type: r.type, base: base, boss: !!def.boss, _frac: 0, _out: 0 });
      baseTotal += base;
    }
    if (!entries.length) return out;
    const total = Math.max(1, Math.round(baseTotal * mul));
    let bossCount = 0;
    let scaleBase = 0;
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].boss) bossCount++;
      else scaleBase += entries[i].base;
    }
    const remaining = Math.max(0, total - bossCount);
    let assigned = 0;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (e.boss) { e._out = 1; continue; }
      const exact = scaleBase > 0 ? remaining * e.base / scaleBase : 0;
      const c = Math.floor(exact);
      e._out = c;
      e._frac = exact - c;
      assigned += c;
    }
    let left = remaining - assigned;
    if (left > 0) {
      const order = [];
      for (let i = 0; i < entries.length; i++) if (!entries[i].boss) order.push(i);
      order.sort(function (a, b) { return entries[b]._frac - entries[a]._frac || a - b; });
      for (let k = 0; k < order.length && left > 0; k++) {
        entries[order[k]]._out += 1;
        left--;
      }
      for (let i = 0; i < entries.length && left > 0; i++) {
        if (entries[i].boss) continue;
        entries[i]._out += 1;
        left--;
      }
    }
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (e._out > 0) out.push({ type: e.type, count: e._out });
    }
    return out;
  }

  function isHeavy(kind) {
    return kind === 'golem' || kind === 'lich' ||
      kind === 'goblin_warlord' || kind === 'elder_treant' || kind === 'wolf_matriarch' ||
      kind === 'dread_archon' || kind === 'obsidian_behemoth' || kind === 'abyssal_sovereign';
  }

  // Build a jagged polyline for lightning-chain visuals.
  function buildBoltPath(ax, ay, bx, by, rng) {
    const pts = [{ x: ax, y: ay }];
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const steps = Math.max(2, Math.min(8, Math.floor(len / 24)));
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const jitter = (rng() - 0.5) * Math.min(22, len * 0.2);
      pts.push({ x: ax + dx * t + nx * jitter, y: ay + dy * t + ny * jitter });
    }
    pts.push({ x: bx, y: by });
    return pts;
  }

  // =====================================================================
  // Camp — a placed home for a group of enemies. Camp members patrol and
  // fight around this centre, wake only their own camp-mates, give up when
  // the player is far away, and come back on a late-raid timer once cleared.
  // =====================================================================
  function Camp(def, zone, tier, duration, rng) {
    const kinds = RS.CAMP_KINDS || {};
    const kindCfg = kinds[def.kind] || kinds.camp || {};
    this.id = def.id || ((def.kind || 'camp') + '_' + Math.round(def.x) + '_' + Math.round(def.y));
    this.kind = def.kind || 'camp';
    this.label = kindCfg.label || 'Camp';
    this.name = def.name || this.label;
    this.x = def.x;
    this.y = def.y;
    this.radius = def.radius || kindCfg.radius || 180;
    this.room = def.room || null;   // dungeon room rect confinement (null outdoors)
    const rank = tier && tier.rank !== undefined ? tier.rank : 1;
    if (def.leash !== undefined) this.leash = def.leash;
    else if (this.room) this.leash = Math.hypot(this.room.x1 - this.room.x0, this.room.y1 - this.room.y0) + 100;
    else this.leash = this.radius + (kindCfg.leashPad || 620) + rank * 60;
    this.zone = zone || null;
    this.tier = tier || null;
    this.tierName = zone && zone.tier ? zone.tier : 'mid';
    this.sizeMul = kindCfg.sizeMul || 1;
    this.color = kindCfg.color || '#ffd166';
    this.members = [];
    this.spawnPlan = [];
    this.cleared = false;
    this.respawnAt = 0;
    this.respawned = 0;
    const r1 = rng ? rng() : Math.random();
    const r2 = rng ? rng() : Math.random();
    const r3 = rng ? rng() : Math.random();
    this.minRespawnFrac = 0.5 + r1 * 0.18;
    this.respawnDelay = Math.max(45, (duration || CFG.raidDuration || 600) * (0.14 + 0.03 * rank + r2 * 0.05));
    this.seed = ((r3 * 0xffffffff) >>> 0) || 1;
    this.lair = null;
    this.isBoss = false;
    this.noRespawn = !!def.noRespawn;   // dungeon interior camps never respawn
    this.isDungeonCamp = false;
    this.keyClaimed = false;   // cleared camps uncover a key stash once per raid
    this.def = def;
  }

  Camp.prototype.aliveCount = function () {
    let n = 0;
    for (let i = 0; i < this.members.length; i++) if (this.members[i].alive) n++;
    return n;
  };

  // A camp's fight stays at its camp: only its own members hear the call, and
  // only while the disturbance is within the camp's leash.
  Camp.prototype.alert = function (c, source, x, y) {
    if (this.isBoss) return;
    if (this.room && !inCampRoom(this, x, y)) return;
    if (Math.hypot(x - this.x, y - this.y) > this.leash) return;
    for (let i = 0; i < this.members.length; i++) {
      const m = this.members[i];
      if (!m.alive || m === source || m.state === 'combat') continue;
      if (this.room && !inCampRoom(this, m.x, m.y)) continue;
      if (Math.hypot(m.x - x, m.y - y) > (m.def.alertRadius || 480)) continue;
      m.state = 'combat';
      m.alertT = m.def.loseTime;
      m.lastSeenX = x;
      m.lastSeenY = y;
      m.attackCd = Math.max(m.attackCd, 0.3 + Math.random() * 0.3);
      m.wpWait = 0;
      m.alertAnimT = 0.5;
    }
  };

  // =====================================================================
  // Enemy
  // =====================================================================
  function Enemy(kind, x, y, rng, world, zone, zoneTier, camp) {
    const def = RS.ENEMY_TYPES[kind];
    this.kind = kind;
    this.def = def;
    // Encounter RNG stream this foe was spawned from. Affix rolls must use
    // it (never ambient Math.random) so a fixed deployment seed replays the
    // same elite/champion affixes.
    this.rng = rng || Math.random;
    this.region = world.region || null;
    this.regionId = this.region ? this.region.id : null;
    // Danger territory the enemy spawned in (hot zones scale health/damage
    // and raise its loot tier).
    const dz = RS.DangerZones;
    this.zone = zone || (dz && dz.at ? dz.at(world.dangerZones || RS.DANGER_ZONES, x, y) : null);
    this.zoneTier = zoneTier || (dz && dz.tierOf ? dz.tierOf(this.zone) : null);
    const zoneHp = this.zoneTier && this.zoneTier.hpMul ? this.zoneTier.hpMul : 1;
    const zoneDmg = this.zoneTier && this.zoneTier.dmgMul ? this.zoneTier.dmgMul : 1;
    const zoneLoot = this.zoneTier ? (this.zoneTier.lootTierBonus || 0) : 0;
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.r = def.r;
    this.hp = Math.max(1, Math.round(def.hp * zoneHp));
    this.maxHp = this.hp;
    // 35storm — explicit zero so a never-hit foe (e.g. a Crosswind Guard
    // deflection) reports 0 last damage instead of undefined; hit() overwrites.
    this.lastHitDamage = 0;
    this.alive = true;
    this.deadT = 0;
    this.removed = false;
    this.angle = rng() * TAU;
    this.targetAngle = this.angle;
    this.state = 'patrol'; // patrol | combat | search | returning
    // The camp this foe belongs to (null for loose enemies / legacy worlds).
    this.camp = camp || null;
    this.homeX = camp ? camp.x : x;
    this.homeY = camp ? camp.y : y;
    this.returnT = 0;
    this.lastSeenX = x;
    this.lastSeenY = y;
    this.alertT = 0;
    this.searchT = 0;
    this.hitFlash = 0;
    this.hpBarT = 0;
    this.stagger = 0;
    this.attackAnimT = 0;
    this.attackAnimKind = 'melee';
    this.alertAnimT = 0;
    this.hitAnimT = 0;
    this.knockVx = 0;
    this.knockVy = 0;
    this.flash = 0;
    this.phase = rng() * TAU;
    this.waypoints = buildWaypoints(world, rng, x, y, def.r, camp);
    this.wpIdx = 0;
    this.wpWait = rng() * 1.5;
    this.wpT = 0;
    this.stuckT = 0;
    this.stuckCount = 0;
    this.detourT = 0;
    this.detourDir = 1;
    this.orbitDir = rng() < 0.5 ? -1 : 1;
    this.orbitT = 1 + rng() * 2;
    this.attackCd = 0.5 + rng() * 0.7;
    this.burstLeft = 0;
    this.burstT = 0;
    this.rangedCd = 0.8 + rng() * 1.2;
    this.windup = -1;
    this.windupT = 0;
    this.windupX = x;
    this.windupY = y;
    this.windupAng = 0;
    this.windupDur = 0;      // extended mixed-pack telegraph (0 = native windup)
    this._pincerSide = 0;    // committed crossfire side (skeleton pincer)
    this._pincerFlipT = 0;   // side-flip cooldown (anti-thrash)
    this.coverX = 0;
    this.coverY = 0;
    this.hasCover = false;
    this.coverT = 0;
    this.coverRefX = 0;
    this.coverRefY = 0;
    this.slowT = 0;        // frost nova slow
    this.moving = false;
    this.lootTier = Math.min(4, (def.lootTier || 1) + zoneLoot);
    this.dropLoot = null;
    // Elite / champion promotion (set by Combat._spawnEnemies).
    this.rank = def.boss ? 'boss' : 'normal';
    this.affix = null;
    this.dmgMul = zoneDmg;
    this._baseDmgMul = zoneDmg;
    this.scale = def.bossScale || (def.boss ? RS.RANK_INFO.boss.scale : 1);
    this.rankLabel = def.rankLabel || (def.boss ? RS.RANK_INFO.boss.label : '');
    this.rankColor = def.rankColor || (def.boss ? RS.RANK_INFO.boss.color : '#f1e7cf');
    this.lair = null;
    this.bossPhase = 1;
    this.bossMaxPhases = (def.phases && def.phases.length) ? (def.phases.length + 1) : 1;
    this._phaseSpeedMul = 1;
    this._phaseCdMul = 1;
    this._summonCount = 0;
  }

  Enemy.prototype.promote = function (rank, affix) {
    const info = RS.RANK_INFO[rank] || RS.RANK_INFO.normal;
    this.rank = rank;
    this.affix = affix || null;
    const zt = this.zoneTier;
    const zoneHp = zt && zt.hpMul ? zt.hpMul : 1;
    const zoneDmg = zt && zt.dmgMul ? zt.dmgMul : 1;
    const zoneLoot = zt ? (zt.lootTierBonus || 0) : 0;
    const hpMul = info.hpMul * (affix && affix.hpMul ? affix.hpMul : 1) * zoneHp;
    const dmgMul = info.dmgMul * (affix && affix.dmgMul ? affix.dmgMul : 1) * zoneDmg;
    this.maxHp = Math.max(1, Math.round(this.def.hp * hpMul));
    this.hp = this.maxHp;
    this.dmgMul = dmgMul;
    this._baseDmgMul = dmgMul;
    this.scale = this.def.bossScale || info.scale;
    this.rankLabel = this.def.rankLabel || info.label;
    this.rankColor = affix ? affix.color : (this.def.rankColor || info.color);
    this.lootTier = Math.min(4, (this.def.lootTier || 1) + info.tierBonus + zoneLoot);
    if (RS.Affixes && RS.Affixes.applyToEnemy && (rank === 'elite' || rank === 'champion')) {
      RS.Affixes.applyToEnemy(this, rank, affix, this.rng);
    }
  };

  Enemy.prototype.displayName = function () {
    if (this.customName) return this.customName;
    var name = this.def.name;
    // Canonical authored regional lairs (<regionId>-boss) carry the approved
    // author identity in lair.name; every other boss keeps its native base
    // name (legacy Haven lairs, dungeon bosses, ordinary mobs).
    if (this.lair && this.lair.name && typeof this.lair.id === 'string' && /-boss$/.test(this.lair.id)) {
      name = this.lair.name;
    }
    return this.affix ? this.affix.title + ' ' + name : name;
  };

  Enemy.prototype.sees = function (p, world) {
    if (!p.alive) return false;
    // Campfires are safe rest spots: a raider resting by the fire is not
    // noticed by camp foes, so they never follow onto the warm ring.
    if (world && world.campfireAt && world.campfireAt(p.x, p.y)) return false;
    const dx = p.x - this.x, dy = p.y - this.y;
    const d = Math.hypot(dx, dy);
    const def = this.def;
    const sightMul = (RS.WorldLife ? RS.WorldLife.getEnemySightMul() : 1) * (RS.Mounts && RS.Mounts.getSightMul ? RS.Mounts.getSightMul() : 1);
    if (d > def.sight * sightMul) return false;
    // Camp foes only notice the player while they are inside their camp's
    // territory (unless drawn to a world event crater).
    if (this.camp && !this._eventTarget) {
      if (this.camp.room && !inCampRoom(this.camp, p.x, p.y)) return false;
      const pd = Math.hypot(p.x - this.camp.x, p.y - this.camp.y);
      if (pd > this.camp.leash) return false;
    }
    if (!losClear(world, this.x, this.y, p.x, p.y)) return false;
    if (d <= def.closeSense) return true;
    const diff = Math.abs(U.angleDiff(this.angle, Math.atan2(dy, dx)));
    return diff <= def.fov / 2;
  };

  Enemy.prototype.alert = function (c, x, y) {
    if (!this.alive) return;
    this.lastSeenX = x;
    this.lastSeenY = y;
    // 35verdant-hushed-hunter: a one-shot hush credit (bound to a single
    // charged Hunter Bow bolt) omits only this victim's original camp shout.
    // Consumed here exactly once; every other alert semantic stays native.
    const hushedShout = !!this._hushedCampSkip;
    this._hushedCampSkip = false;
    if (this.state === 'combat') {
      this.alertT = Math.max(this.alertT, this.def.loseTime * 0.7);
      if (this.camp && !hushedShout) this.camp.alert(c, this, x, y);
      return;
    }
    this.state = 'combat';
    this.alertT = this.def.loseTime;
    this.alertAnimT = 0.5;
    this.attackCd = Math.max(this.attackCd, 0.3 + Math.random() * 0.3);
    this.wpWait = 0;
    c._notifyAlert(this);
    // Only this enemy's own camp hears the call; neighbouring camps stay out
    // of the fight.
    if (this.camp && !hushedShout) this.camp.alert(c, this, x, y);
  };

  // Give up the chase and head home once the player is well away from the
  // camp (or the enemy itself has strayed far from it).
  Enemy.prototype.giveUpAndReturn = function () {
    this.cancelWindup();
    this.burstLeft = 0;
    this.searchT = 0;
    this.returnT = 0;
    this.stuckCount = 0;
    this.stuckT = 0;
    this.detourT = 0;
    this.coverT = 0;
    this.hasCover = false;
    this.wpWait = 0;
    this.state = 'returning';
  };

  Enemy.prototype.updateReturn = function (dt, c) {
    const camp = this.camp;
    if (!camp) {
      this.state = 'patrol';
      this.wpWait = 0.5 + Math.random() * 1.2;
      this.brake(dt, c);
      return;
    }
    let d = Math.hypot(camp.x - this.x, camp.y - this.y);
    this.returnT += dt;
    // If a returning foe has been stuck on props for a while and the camp is
    // safely off-screen from the player, quietly reset it to its camp ground.
    if (this.returnT > 14) {
      if (!c._campOnScreen(camp) && !c.world.isBlocked(camp.x, camp.y, this.r)) {
        this.x = camp.x;
        this.y = camp.y;
        this.vx = 0;
        this.vy = 0;
        this.knockVx = 0;
        this.knockVy = 0;
        d = 0;
      }
    }
    if (d <= Math.max(40, camp.radius * 0.2)) {
      this.state = 'patrol';
      this.wpIdx = this.waypoints.length ? Math.floor(Math.random() * this.waypoints.length) : 0;
      if (this.tempestHomeWaypoints) this.wpIdx = 0;
      this.wpWait = 0.5 + Math.random() * 1.4;
      this.wpT = 0;
      this.stuckCount = 0;
      this.stuckT = 0;
      this.detourT = 0;
      this.brake(dt, c);
      return;
    }
    const sp = this.def.speed * 0.72;
    this.steer(dt, c, camp.x, camp.y, sp);
    this.face(Math.atan2(this.vy, this.vx));
  };

  // Steer toward (tx,ty) at `speed` with acceleration, wall sliding and a
  // simple perpendicular detour when stuck on props. Integrates position.
  Enemy.prototype.steer = function (dt, c, tx, ty, speed) {
    const world = c.world;
    // Swamp mud drags at every monster too — the same terrain multiplier the
    // player walks under (0.58 inside Mirebog mud pools, 1 elsewhere).
    if (world && world.moveMulAt) speed *= world.moveMulAt(this.x, this.y);
    if (this.affixSpeedMul && this.affixSpeedMul !== 1) speed *= this.affixSpeedMul;
    if (this.slowT > 0) speed *= 0.62;
    let dx = tx - this.x, dy = ty - this.y;
    const dist = Math.hypot(dx, dy);
    let ux = dist > 0.001 ? dx / dist : 0;
    let uy = dist > 0.001 ? dy / dist : 0;
    if (this.detourT > 0) {
      this.detourT -= dt;
      const px = -uy * this.detourDir, py = ux * this.detourDir;
      ux = px; uy = py;
    }
    if (dist < 4) { ux = 0; uy = 0; }
    const accel = this.def.accel * dt;
    const tvx = ux * speed, tvy = uy * speed;
    this.vx = U.approach(this.vx, tvx, accel);
    this.vy = U.approach(this.vy, tvy, accel);

    const mvx = this.vx + this.knockVx;
    const mvy = this.vy + this.knockVy;
    const ox = this.x, oy = this.y;
    const fireOld = world && world.campfireAt ? world.campfireAt(this.x, this.y, this.r) : null;
    const nx = this.x + mvx * dt;
    const fireNX = world && world.campfireAt ? world.campfireAt(nx, this.y, this.r) : null;
    // Campfires are safe spots: monsters stop at the warm ring and never walk
    // onto one. If knockback pushed a foe inside, only outward steps are let
    // through so it drifts back out to the rim.
    let xOk = !world.isBlocked(nx, this.y, this.r);
    if (fireNX) {
      if (!fireOld || fireNX !== fireOld) xOk = false;
      else if (Math.hypot(nx - fireNX.x, this.y - fireNX.y) <= Math.hypot(this.x - fireOld.x, this.y - fireOld.y)) xOk = false;
    }
    if (xOk) this.x = nx;
    else { this.vx *= 0.3; this.knockVx *= 0.4; }
    const ny = this.y + mvy * dt;
    const fireNY = world && world.campfireAt ? world.campfireAt(this.x, ny, this.r) : null;
    let yOk = !world.isBlocked(this.x, ny, this.r);
    if (fireNY) {
      if (!fireOld || fireNY !== fireOld) yOk = false;
      else if (Math.hypot(this.x - fireNY.x, ny - fireNY.y) <= Math.hypot(this.x - fireOld.x, this.y - fireOld.y)) yOk = false;
    }
    if (yOk) this.y = ny;
    else { this.vy *= 0.3; this.knockVy *= 0.4; }

    const moved = Math.hypot(this.x - ox, this.y - oy);
    this.moving = moved > 8 * dt;

    // Stuck detection: only while actually trying to travel.
    if (speed > 10 && dist > 26 && moved < speed * dt * 0.25) {
      this.stuckT += dt;
      if (this.stuckT > 0.4) {
        this.stuckT = 0;
        this.detourT = 0.45;
        this.detourDir = Math.random() < 0.5 ? -1 : 1;
        this.stuckCount++;
      }
    } else {
      this.stuckT = Math.max(0, this.stuckT - dt * 2);
      if (this.stuckCount > 0 && moved > speed * dt * 0.5) this.stuckCount = 0;
    }
    this.knockVx *= Math.exp(-9 * dt);
    this.knockVy *= Math.exp(-9 * dt);
  };

  Enemy.prototype.brake = function (dt, c) {
    const world = c.world;
    this.vx = U.approach(this.vx, 0, this.def.accel * dt);
    this.vy = U.approach(this.vy, 0, this.def.accel * dt);
    const mvx = this.vx + this.knockVx, mvy = this.vy + this.knockVy;
    const nx = this.x + mvx * dt;
    if (!world.isBlocked(nx, this.y, this.r)) this.x = nx; else { this.vx = 0; this.knockVx *= 0.3; }
    const ny = this.y + mvy * dt;
    if (!world.isBlocked(this.x, ny, this.r)) this.y = ny; else { this.vy = 0; this.knockVy *= 0.3; }
    this.moving = Math.hypot(this.vx, this.vy) > 16;
    this.knockVx *= Math.exp(-9 * dt);
    this.knockVy *= Math.exp(-9 * dt);
  };

  Enemy.prototype.face = function (ang) {
    this.targetAngle = ang;
  };

  Enemy.prototype.update = function (dt, c) {
    const def = this.def;
    this.phase += dt;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 7);
    this.hpBarT = Math.max(0, this.hpBarT - dt);
    this.flash = Math.max(0, this.flash - dt * 24);
    this.slowT = Math.max(0, this.slowT - dt);
    if (this.hitAnimT > 0) this.hitAnimT = Math.max(0, this.hitAnimT - dt);
    if (this.attackAnimT > 0) this.attackAnimT = Math.max(0, this.attackAnimT - dt);
    if (this.alertAnimT > 0) this.alertAnimT = Math.max(0, this.alertAnimT - dt);
    if (!this.alive) {
      this.deadT += dt;
      if (this.deadT > 9) this.removed = true;
      return;
    }
    this.stagger = Math.max(0, this.stagger - dt);
    if (this.stagger > 0) {
      this.brake(dt, c);
      this.angle = U.smoothAngle(this.angle, this.targetAngle, def.turn * 0.35, dt);
      return;
    }
    if (this.attackCd > 0) this.attackCd -= dt;
    if (RS.Affixes && RS.Affixes.updateEnemy) RS.Affixes.updateEnemy(this, dt, c);

    // 35storm — Crosswind Guard: while the fixed warning is winding up the
    // bound storm relic guardian holds its charge — real brake, face the
    // fixed yaw and turn — instead of chasing or starting an ordinary
    // strike. After the opening it returns to this native AI untouched.
    if (RS.WorldLife && RS.WorldLife.getSirenCrosswindGuard) {
      const cwg = RS.WorldLife.getSirenCrosswindGuard(this);
      if (cwg) {
        this.brake(dt, c);
        this.face(cwg.yaw);
        this.applyTurn(dt);
        return;
      }
    }

    // Grave Raiders: gravestone.js steers them toward the gravestone (and
    // holds them while looting) unless the player is close enough to fight.
    if (this._isGraveRaider && (this._graveSeeking || this._graveHolding) && c.player) {
      const gp = c.player;
      const gd = Math.hypot(gp.x - this.x, gp.y - this.y);
      if (!(gp.alive && gd < 170 && (this.state !== 'patrol' || this.sees(gp, c.world)))) {
        if (this._graveSeeking && typeof this._graveX === 'number') {
          const gsp = this.def.speed * (this.speedMul || 1) * 0.72;
          this.steer(dt, c, this._graveX, this._graveY, gsp);
          this.face(Math.atan2(this._graveY - this.y, this._graveX - this.x));
        } else {
          this.brake(dt, c);
        }
        this.applyTurn(dt);
        return;
      }
    }

    const p = c.player;
    const world = c.world;
    const canSee = this.sees(p, world);
    if (canSee) {
      this.lastSeenX = p.x;
      this.lastSeenY = p.y;
    }
    const dx = p.x - this.x, dy = p.y - this.y;
    const dist = Math.hypot(dx, dy);

    if (this.state === 'returning') {
      if (canSee) {
        this.alert(c, p.x, p.y);
      } else {
        this.updateReturn(dt, c);
      }
      this.applyTurn(dt);
      return;
    }

    if (this.fleePlayer && p.alive && dist < 360) {
      const away = Math.atan2(this.y - p.y, this.x - p.x);
      this.steer(dt, c, this.x + Math.cos(away) * 180, this.y + Math.sin(away) * 180, def.speed * (this.speedMul || 1.25));
      this.applyTurn(dt);
      return;
    }
    if (this._eventTarget && RS.WorldLife && RS.WorldLife.getActiveEvent && !RS.WorldLife.getActiveEvent() &&
        !(this._supplyDrop && RS.RaidEvents && RS.RaidEvents.hasAttraction && RS.RaidEvents.hasAttraction())) {
      this._eventTarget = null;
    }
    if (this.state === 'patrol') {
      if (this._eventTarget) {
        const et = this._eventTarget;
        const edist = Math.hypot(et.x - this.x, et.y - this.y);
        const spdMul = (this.speedMul || 1) * (RS.WorldLife ? RS.WorldLife.getEnemySpeedMul(this) : 1);
        if (edist > 44) this.steer(dt, c, et.x, et.y, def.speed * 0.85 * spdMul);
        else this.brake(dt, c);
      } else {
        this.updatePatrol(dt, c);
      }
      if (canSee) {
        this.alert(c, p.x, p.y);
      } else if (this.camp && !this._eventTarget && (Math.hypot(this.x - this.camp.x, this.y - this.camp.y) >
          (this.tempestHomeWaypoints ? this.camp.leash - this.r : this.camp.radius + 90) ||
          (this.camp.room && !inCampRoom(this.camp, this.x, this.y)))) {
        this.giveUpAndReturn();
      }
      this.applyTurn(dt);
      return;
    }

    // Camp-bound give-up: a chasing enemy walks home once the player has
    // left the camp's territory (or, for dungeon room camps, crossed out of
    // the room's doorway), or once the enemy strays too far from it.
    if (this.camp && !this._eventTarget && this.state !== 'patrol') {
      const roomOut = this.camp.room && (!inCampRoom(this.camp, p.x, p.y) || !inCampRoom(this.camp, this.x, this.y));
      const pd = Math.hypot(p.x - this.camp.x, p.y - this.camp.y);
      const ed = Math.hypot(this.x - this.camp.x, this.y - this.camp.y);
      if (roomOut || pd > this.camp.leash || ed > this.camp.leash * 1.25) {
        this.giveUpAndReturn();
        this.applyTurn(dt);
        return;
      }
    }

    if (this.state === 'search') {
      const toLast = Math.hypot(this.lastSeenX - this.x, this.lastSeenY - this.y);
      if (toLast > 28) this.steer(dt, c, this.lastSeenX, this.lastSeenY, def.speed * 0.72);
      else this.brake(dt, c);
      this.face(Math.atan2(this.lastSeenY - this.y, this.lastSeenX - this.x) + Math.sin(this.phase * 2.2) * 1.1);
      this.searchT -= dt;
      if (canSee) {
        this.alert(c, p.x, p.y);
      } else if (this.searchT <= 0) {
        if (this.camp) {
          this.giveUpAndReturn();
        } else {
          this.state = 'patrol';
          this.wpWait = 0;
          this.stuckCount = 0;
        }
      }
      this.applyTurn(dt);
      return;
    }

    // ---- combat ----
    if (canSee) {
      this.alertT = def.loseTime;
    } else {
      this.alertT -= dt;
      if (this.alertT <= 0) {
        this.state = 'search';
        this.searchT = 2.4 + Math.random() * 1.2;
        this.cancelWindup();
        this.burstLeft = 0;
        this.applyTurn(dt);
        return;
      }
    }

    if (this.kind === 'wraith' || this.kind === 'skeleton') this.updateOrbit(dt, c, canSee, dist);
    else if (this.kind === 'cultist') this.updateCultist(dt, c, canSee, dist);
    else if (isHeavy(this.kind)) this.updateHeavy(dt, c, canSee, dist);
    else this.updateMelee(dt, c, canSee, dist);
    this.applyTurn(dt);
  };

  Enemy.prototype.applyTurn = function (dt) {
    this.angle = U.smoothAngle(this.angle, this.targetAngle, this.def.turn, dt);
  };

  Enemy.prototype.cancelWindup = function () {
    this.windup = -1;
    this.windupT = 0;
    this.windupDur = 0;
  };

  // 36fun-wayfarer-goblin-pincer: ordinary mixed goblin/skeleton camps fight
  // as a coordinated pair. Only native outdoor camp members take part: no
  // bosses, dungeon rooms, event/grave actors, affixes or unalerted partners.
  // Every other foe (solo camps, wraiths, raid elites, everything else) keeps
  // its native solo semantics untouched.
  Enemy.prototype.mixedPackPartner = function (kinds) {
    if (!this.alive || !this.camp || this.camp.room || this._eventTarget) return null;
    if (this.def.boss || this.affix) return null;
    const members = this.camp.members;
    if (!members) return null;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m === this || !m.alive || m._eventTarget || m.def.boss || m.affix) continue;
      if (kinds.indexOf(m.kind) < 0) continue;
      if (m.state === 'combat') return m;
    }
    return null;
  };

  Enemy.prototype.updatePatrol = function (dt, c) {
    const def = this.def;
    const wps = this.waypoints;
    if (!wps || wps.length === 0) { this.brake(dt, c); return; }
    const wp = wps[this.wpIdx % wps.length];
    const d = Math.hypot(wp.x - this.x, wp.y - this.y);
    if (this.wpWait > 0) {
      this.wpWait -= dt;
      this.brake(dt, c);
      this.face(this.angle + Math.sin(this.phase * 0.9) * 0.012);
      return;
    }
    // Never skip a long leg and cut across unvalidated ground.
    if (this.tempestHomeWaypoints && (this.stuckCount > 2 || this.wpT > 15)) {
      this.waypoints = this.tempestHomeWaypoints;
      this.tempestHomeWaypoints = null;
      this.giveUpAndReturn();
      return;
    }
    if (d < 26 || this.stuckCount > 2) {
      if (this.tempestHomeWaypoints) this.wpT = 0;
      this.stuckCount = 0;
      this.detourT = 0;
      this.wpIdx = (this.wpIdx + 1) % wps.length;
      this.wpWait = 0.8 + Math.random() * 1.6;
      return;
    }
    this.wpT += dt;
    if (!this.tempestHomeWaypoints && this.wpT > 9) { this.wpT = 0; this.wpIdx = (this.wpIdx + 1) % wps.length; return; }
    const sp = def.speed * (isHeavy(this.kind) ? 0.55 : 0.5);
    this.steer(dt, c, wp.x, wp.y, sp);
    this.face(Math.atan2(this.vy, this.vx));
  };

  // --- Skirmishers (wraiths & skeletons): orbit at range and cast short bursts ---
  Enemy.prototype.updateOrbit = function (dt, c, canSee, dist) {
    const def = this.def;
    const atk = def.attack;
    const p = c.player;
    this.orbitT -= dt;
    if (this.orbitT <= 0) {
      this.orbitDir = -this.orbitDir;
      this.orbitT = 1.1 + Math.random() * 1.8;
    }
    if (canSee) {
      const ang = Math.atan2(p.y - this.y, p.x - this.x);
      const want = (atk.keepMin + atk.keepMax) * 0.5;
      let tx, ty;
      // 36fun-wayfarer-goblin-pincer: a skeleton paired with a living goblin
      // vanguard deliberately holds a stable lateral crossfire slot off the
      // goblin/player axis instead of free orbiting; everyone else orbits.
      const pin = (this.kind === 'skeleton') ? this.pincerTarget(dt, c, p) : null;
      if (pin) {
        tx = pin.x;
        ty = pin.y;
      } else {
        const orbitAng = ang + Math.PI + this.orbitDir * (0.65 + (want - dist) * 0.004);
        tx = p.x + Math.cos(orbitAng) * want;
        ty = p.y + Math.sin(orbitAng) * want;
      }
      this.steer(dt, c, tx, ty, def.speed);
      this.face(ang);
      // cast bursts
      if (this.burstLeft > 0) {
        this.burstT -= dt;
        if (this.burstT <= 0) {
          this.castBolt(c, ang, atk);
          this.burstLeft--;
          this.burstT = atk.burstGap;
        }
      } else if (this.attackCd <= 0 && dist <= atk.range) {
        this.burstLeft = atk.burst;
        this.burstT = 0;
        this.attackCd = atk.cooldown * (this._phaseCdMul || 1) * (0.85 + Math.random() * 0.3);
      }
    } else {
      const d = Math.hypot(this.lastSeenX - this.x, this.lastSeenY - this.y);
      if (d > 30) {
        this.steer(dt, c, this.lastSeenX, this.lastSeenY, def.speed * 0.8);
        this.face(Math.atan2(this.vy, this.vx));
      } else {
        this.brake(dt, c);
        this.face(this.angle + this.orbitDir * dt * 1.6);
      }
      this.burstLeft = 0;
    }
  };

  // Stable lateral crossfire slot: mid-band of the skeleton's own keep range,
  // swung ~99 deg off the player->vanguard axis with a sticky side choice and
  // an alternative clear side when the first slot is blocked/leash-bound.
  Enemy.prototype.pincerTarget = function (dt, c, p) {
    const v = this.mixedPackPartner(['goblin']);
    if (!v) { this._pincerSide = 0; return null; }
    this._pincerFlipT = Math.max(0, this._pincerFlipT - dt);
    const w = c.world;
    if (!w) return null;
    const camp = this.camp;
    const a = Math.atan2(v.y - p.y, v.x - p.x);
    const theta = Math.PI * 0.55;
    const want = 150;
    const ok = (x, y) => {
      if (w.isBlocked(x, y, this.r)) return false;
      if (w.campfireAt && w.campfireAt(x, y, this.r)) return false;
      if (Math.hypot(x - camp.x, y - camp.y) > camp.leash - 20) return false;
      return true;
    };
    const side = this._pincerSide || 1;
    const trySide = (s) => {
      const x = p.x + Math.cos(a + theta * s) * want;
      const y = p.y + Math.sin(a + theta * s) * want;
      return ok(x, y) ? { x, y } : null;
    };
    let t = trySide(side);
    if (!t && this._pincerFlipT <= 0) {
      t = trySide(-side);
      if (t) { this._pincerSide = -side; this._pincerFlipT = 0.6; }
    }
    return t;
  };

  // --- Heavy constructs (golem & lich): telegraphed ground slam; lich also lobs volleys ---
  Enemy.prototype.updateHeavy = function (dt, c, canSee, dist) {
    const def = this.def;
    const atk = def.attack;
    const p = c.player;
    const sec = atk.secondary;
    if (this.rangedCd > 0) this.rangedCd -= dt;

    if (this.windup >= 0) {
      this.windupT += dt;
      // Track the player for the first part of the windup, then lock in.
      if (canSee && this.windupT <= atk.telegraphLock) {
        this.windupX = p.x;
        this.windupY = p.y;
      }
      this.windupAng = Math.atan2(this.windupY - this.y, this.windupX - this.x);
      this.face(this.windupAng);
      this.brake(dt, c);
      if (this.windupT >= atk.windup) {
        this.detonate(c);
      }
      return;
    }

    if (canSee) {
      const ang = Math.atan2(p.y - this.y, p.x - this.x);
      this.face(ang);
      const want = atk.range * 0.68;
      if (dist > want) {
        // 31boss-phase-speed-authority: the authored boss phase/enrage speed
        // multiplier applies once here; ordinary foes keep _phaseSpeedMul 1.
        this.steer(dt, c, p.x, p.y, def.speed * (this._phaseSpeedMul || 1));
      } else {
        // slow shuffling advance while the slam recharges
        const tx = p.x - Math.cos(ang) * want;
        const ty = p.y - Math.sin(ang) * want;
        this.steer(dt, c, tx, ty, def.speed * 0.55 * (this._phaseSpeedMul || 1));
      }
      // lich secondary volleys (independent of the slam cooldown)
      if (sec) {
        if (this.burstLeft > 0) {
          this.burstT -= dt;
          if (this.burstT <= 0) {
            this.castBolt(c, ang, sec);
            this.burstLeft--;
            this.burstT = sec.burstGap;
          }
        } else if (this.rangedCd <= 0 && dist <= sec.range) {
          this.burstLeft = sec.burst;
          this.burstT = 0;
          this.rangedCd = sec.cooldown * (this._phaseCdMul || 1) * (0.85 + Math.random() * 0.3);
        }
      }
      if (dist <= atk.range && this.attackCd <= 0) {
        this.windup = 0;
        this.windupT = 0;
        this.windupX = p.x;
        this.windupY = p.y;
        RS.Audio.charge();
        if (c.camera) c.camera.addShake(0.12);
      }
    } else {
      this.burstLeft = 0;
      const d = Math.hypot(this.lastSeenX - this.x, this.lastSeenY - this.y);
      if (d > 34) {
        this.steer(dt, c, this.lastSeenX, this.lastSeenY, def.speed * 0.85 * (this._phaseSpeedMul || 1));
        this.face(Math.atan2(this.vy, this.vx));
      } else {
        this.brake(dt, c);
        this.face(this.angle + Math.sin(this.phase * 1.4) * 0.02);
      }
    }
  };

  Enemy.prototype.detonate = function (c) {
    const atk = this.def.attack;
    const p = c.player;
    const tx = this.windupX, ty = this.windupY;
    this.cancelWindup();
    // 31heavy-slam-cooldown-authority: the existing positive phase (cdMul)
    // and affix (Fast cdMul) cooldown multipliers apply once to the heavy
    // normal slam recovery here; authored windup/lock/impact/damage, ordinary
    // cooldown and secondary cadence are otherwise unchanged.
    this.attackCd = atk.cooldown * (this._phaseCdMul || 1) * (this.affixCdMul || 1);
    this.burstLeft = 0;
    this.attackAnimT = 0.444;
    this.attackAnimKind = 'slam';

    // shockwave visuals — bosses get a bigger, colour-tinted blast
    const boss = !!(this.def && this.def.boss && this.kind !== 'lich');
    const fxCol = this.def && this.def.fxColor ? this.def.fxColor : '#ffd28a';
    RS.Render.spawnExplosion(tx, ty, atk.radius * (boss ? 0.72 : 0.55), true);
    RS.Render.spawnShockwave(tx, ty, atk.radius * (boss ? 1.06 : 1));
    RS.Audio.blast();
    RS.Render.hitStop(boss ? 0.12 : 0.08);
    if (c.camera) c.camera.addShake(boss ? 0.8 : 0.62);
    if (boss) {
      RS.Render.spawnSparks(tx, ty, 14, fxCol);
      RS.Render.spawnCastFlash(tx, ty, this.windupAng, 1.5, 1.2);
    }

    const sheltered = !!(c.world && c.world.campfireAt && c.world.campfireAt(p.x, p.y));
    if (p.alive && !sheltered) {
      const d = Math.hypot(p.x - tx, p.y - ty);
      if (d <= atk.radius + CFG.combat.playerHitRadius) {
        // falloff at the edge of the blast
        const fall = 1 - U.clamp((d - atk.radius * 0.5) / (atk.radius * 0.7), 0, 0.45);
        const dmg = Math.round(atk.damage * fall * this.dmgMul);
        const ang = Math.atan2(p.y - ty, p.x - tx);
        if (p.takeDamage(dmg, ang)) {
          const dealt = (p.lastDamage > 0) ? p.lastDamage : 0;
          if (dealt > 0) {
            c.spawnSplat(p, String(dealt), 'hit', !p.alive);
            if (RS.Affixes && RS.Affixes.onEnemyHitPlayer) RS.Affixes.onEnemyHitPlayer(this, dealt, c);
            RS.Render.spawnBlood(p.x, p.y, ang, 6);
            RS.Render.spawnDebris(p.x, p.y, 2, ang + Math.PI, 1);
            RS.Render.hitStop(p.alive ? 0.06 : 0.16);
            if (c.camera) {
              c.camera.addShake(p.alive ? 0.36 : 0.66);
              c.camera.kick(Math.cos(ang) * 2.6, Math.sin(ang) * 2.6);
            }
            if (c.onPlayerHit) c.onPlayerHit(dealt, tx, ty);
          } else {
            // Shield buff soaked the blast entirely: blue 0 splat + ward sparks.
            c.spawnSplat(p, '0', 'miss');
            RS.Render.spawnSparks(p.x, p.y - 10, 6, '#8fe6ff');
          }
        }
      }
    }
    // Blast also knocks loose debris around
    const smokeN = boss ? 14 : 10;
    for (let i = 0; i < smokeN; i++) {
      const a = Math.random() * TAU;
      RS.Render.spawnSmoke(tx + Math.cos(a) * atk.radius * 0.5, ty + Math.sin(a) * atk.radius * 0.5, a, 40 + Math.random() * 60);
    }
  };

  // --- Chargers (zombies, goblins, spiders, hostile scavengers): rush in and lunge ---
  Enemy.prototype.updateMelee = function (dt, c, canSee, dist) {
    const def = this.def;
    const atk = def.attack;
    const p = c.player;
    if (this.windup >= 0) {
      this.windupT += dt;
      this.brake(dt, c);
      this.face(this.windupAng);
      // Mixed-pack vanguard commits a longer readable telegraph; solo foes
      // (and every non-goblin charger) keep the native authored windup.
      const dur = this.windupDur > 0 ? this.windupDur : atk.windup;
      if (this.windupT >= dur) this.strike(c, atk);
      return;
    }
    if (canSee) {
      const ang = Math.atan2(p.y - this.y, p.x - this.x);
      this.face(ang);
      if (dist > atk.range) {
        this.steer(dt, c, p.x, p.y, def.speed);
      } else {
        this.brake(dt, c);
        if (this.attackCd <= 0) {
          this.windup = 0;
          this.windupT = 0;
          this.windupAng = ang;
          // 36fun-wayfarer-goblin-pincer: while a living skeleton partner
          // holds the crossfire, the goblin vanguard winds up ~0.55s with a
          // fixed locked aim (see strike) so a mobile player can sidestep.
          this.windupDur = (this.kind === 'goblin' && this.mixedPackPartner(['skeleton'])) ? 0.55 : 0;
          this.attackAnimT = 0.444;
          this.attackAnimKind = 'melee';
          const lunge = atk.lunge || 16;
          this.knockVx = Math.cos(ang) * lunge * 9;
          this.knockVy = Math.sin(ang) * lunge * 9;
          RS.Render.spawnCastFlash(this.x + Math.cos(ang) * this.r, this.y + Math.sin(ang) * this.r, ang, 0.55);
          RS.Audio.charge();
        }
      }
    } else {
      const d = Math.hypot(this.lastSeenX - this.x, this.lastSeenY - this.y);
      if (d > 30) {
        this.steer(dt, c, this.lastSeenX, this.lastSeenY, def.speed * 0.85);
        this.face(Math.atan2(this.vy, this.vx));
      } else {
        this.brake(dt, c);
        this.face(this.angle + Math.sin(this.phase * 2) * 0.03);
      }
    }
  };

  Enemy.prototype.strike = function (c, atk) {
    const fixedAim = this.windupDur > 0;
    this.cancelWindup();
    this.attackCd = atk.cooldown * (this.affixCdMul || 1);
    this.flash = 1;
    const p = c.player;
    const ang = Math.atan2(p.y - this.y, p.x - this.x);
    const d = Math.hypot(p.x - this.x, p.y - this.y);
    if (fixedAim) {
      // The locked telegraph resolves only along the warned direction: a
      // player who sidesteps out of the committed cone escapes the blow,
      // while a stationary in-line player is still struck. Native range,
      // LOS, accuracy, damage, cooldown and affix guards below are untouched.
      const off = Math.abs(Math.atan2(Math.sin(ang - this.windupAng), Math.cos(ang - this.windupAng)));
      if (off > 0.75) {
        c.spawnSplat(p, '0', 'miss');
        return;
      }
    }
    RS.Audio.enemyCast(false, this.kind);
    if (!p.alive) return;
    if (RS.Followers && RS.Followers.interceptEnemyStrike && RS.Followers.interceptEnemyStrike(this, c, atk)) return;
    if (d > atk.range + this.r + 26 || !losClear(c.world, this.x, this.y, p.x, p.y)) return;
    // Campfire shelter: swings at a resting raider miss harmlessly.
    if (c.world && c.world.campfireAt && c.world.campfireAt(p.x, p.y)) {
      c.spawnSplat(p, '0', 'miss');
      return;
    }
    const acc = (RS.Accuracy && RS.Accuracy.enemyHitChance)
      ? RS.Accuracy.enemyHitChance(this, p)
      : (atk.accuracy || 0.8);
    if (c.rng() > acc) {
      c.spawnSplat(p, '0', 'miss');
      return;
    }
    const wlDmgMul = RS.WorldLife ? RS.WorldLife.getEnemyDamageMul(this) : 1;
    const dmg = Math.round(atk.damage * this.dmgMul * wlDmgMul);
    const applied = p.takeDamage(dmg, ang);
    if (applied) {
      const dealt = (p.lastDamage > 0) ? p.lastDamage : 0;
      if (dealt > 0) {
        c.spawnSplat(p, String(dealt), 'hit');
        if (RS.Affixes && RS.Affixes.onEnemyHitPlayer) RS.Affixes.onEnemyHitPlayer(this, dealt, c);
        RS.Render.spawnBlood(p.x, p.y, ang, 5);
        RS.Render.spawnDebris(p.x, p.y, 1, ang + Math.PI, 1);
        RS.Render.hitStop(p.alive ? 0.05 : 0.15);
        if (c.camera) {
          c.camera.addShake(p.alive ? 0.28 : 0.55);
          c.camera.kick(Math.cos(ang) * 2.4, Math.sin(ang) * 2.4);
        }
        c.onPlayerHit(dealt, this.x, this.y);
      } else {
        // Shield buff soaked the blow entirely: blue 0 splat + ward sparks.
        c.spawnSplat(p, '0', 'miss');
        RS.Render.spawnSparks(p.x, p.y - 10, 6, '#8fe6ff');
      }
    } else {
      c.spawnSplat(p, '0', 'miss');
    }
  };

  // --- Cultists: hooded spellcasters that lob bursts and duck behind cover ---
  Enemy.prototype.updateCultist = function (dt, c, canSee, dist) {
    const def = this.def;
    const atk = def.attack;
    const p = c.player;
    const lowHp = this.hp < this.maxHp * 0.4;

    // Refresh cover choice periodically or when the player has moved on.
    this.coverT -= dt;
    const playerMoved = Math.hypot(p.x - this.coverRefX, p.y - this.coverRefY) > 110;
    if (canSee && (this.coverT <= 0 || playerMoved || !this.hasCover)) {
      this.findCover(c, lowHp);
      this.coverT = 2.2 + Math.random() * 1.2;
      this.coverRefX = p.x;
      this.coverRefY = p.y;
    }

    const cooling = this.attackCd > 0.55 && this.burstLeft <= 0;
    const wantsCover = this.hasCover && (lowHp || cooling || !canSee);

    if (canSee) {
      const ang = Math.atan2(p.y - this.y, p.x - this.x);
      if (this.burstLeft > 0) {
        // stand and cast while bursting
        this.brake(dt, c);
        this.face(ang);
      } else if (wantsCover) {
        const cd = Math.hypot(this.coverX - this.x, this.coverY - this.y);
        if (cd > 18) this.steer(dt, c, this.coverX, this.coverY, def.speed);
        else this.brake(dt, c);
        this.face(ang);
      } else {
        // hold a comfortable casting distance, strafing slightly
        const want = U.clamp((atk.keepMin + atk.keepMax) * 0.5, atk.keepMin, atk.keepMax);
        const strafe = Math.sin(this.phase * 1.3) * 0.6;
        const tx = p.x - Math.cos(ang + strafe) * want;
        const ty = p.y - Math.sin(ang + strafe) * want;
        this.steer(dt, c, tx, ty, def.speed * 0.85);
        this.face(ang);
      }
      if (this.burstLeft > 0) {
        this.burstT -= dt;
        if (this.burstT <= 0) {
          this.castBolt(c, ang, atk);
          this.burstLeft--;
          this.burstT = atk.burstGap;
        }
      } else if (this.attackCd <= 0 && dist <= atk.range) {
        this.burstLeft = atk.burst;
        this.burstT = 0;
        this.attackCd = atk.cooldown * (0.85 + Math.random() * 0.35);
      }
    } else {
      this.burstLeft = 0;
      const d = Math.hypot(this.lastSeenX - this.x, this.lastSeenY - this.y);
      if (d > 30) {
        this.steer(dt, c, this.lastSeenX, this.lastSeenY, def.speed * 0.9);
        this.face(Math.atan2(this.vy, this.vx));
      } else {
        this.brake(dt, c);
        this.face(this.angle + Math.sin(this.phase * 2) * 0.02);
      }
    }
  };

  // Pick a point on the far side of nearby cover, hidden from the player.
  Enemy.prototype.findCover = function (c, preferFar) {
    const world = c.world;
    const p = c.player;
    // Only consider props within cover-search reach of this enemy.
    const cols = (typeof world.nearColliders === 'function')
      ? world.nearColliders(this.x, this.y, 360)
      : world.colliders;
    const r = this.r;
    let best = -1e9, bx = 0, by = 0, found = false;
    const maxCheck = Math.min(cols.length, 90);
    for (let n = 0; n < maxCheck; n++) {
      const col = cols.length > 90
        ? cols[(n * 7 + ((this.phase * 13) | 0)) % cols.length]
        : cols[n];
      const extent = col.r !== undefined ? col.r : Math.max(col.w, col.h) * 0.55;
      const dEnemy = Math.hypot(col.x - this.x, col.y - this.y);
      if (dEnemy > 340 || dEnemy < 8) continue;
      const dPlayer = Math.hypot(col.x - p.x, col.y - p.y);
      if (dPlayer > 560 || dPlayer < 70) continue;
      let ux = col.x - p.x, uy = col.y - p.y;
      const ul = Math.hypot(ux, uy) || 1;
      ux /= ul; uy /= ul;
      // try two offsets around the prop so corners don't get stuck
      for (let side = -1; side <= 1; side += 2) {
        const ox = col.x + ux * (extent + r + 16) - uy * side * (extent * 0.55);
        const oy = col.y + uy * (extent + r + 16) + ux * side * (extent * 0.55);
        if (world.isBlocked(ox, oy, r + 3)) continue;
        if (losClear(world, ox, oy, p.x, p.y)) continue; // needs to actually block sight
        const dFromMe = Math.hypot(ox - this.x, oy - this.y);
        let score = -dFromMe * 0.55 - Math.abs(dPlayer - 260) * 0.25;
        if (preferFar) score += Math.min(dPlayer, 460) * 0.5;
        if (score > best) {
          best = score;
          bx = ox; by = oy; found = true;
        }
      }
    }
    if (found) {
      this.hasCover = true;
      this.coverX = bx;
      this.coverY = by;
    } else {
      this.hasCover = false;
    }
  };

  Enemy.prototype.castBolt = function (c, ang, atk) {
    const spread = (Math.random() - 0.5) * atk.spread * 2;
    const a = ang + spread;
    const reach = this.r + 12;
    const side = this.kind === 'cultist' ? 5 : (this.kind === 'lich' ? 8 : 0);
    const mx = this.x + Math.cos(ang) * reach + Math.cos(ang + Math.PI / 2) * side;
    const my = this.y + Math.sin(ang) * reach + Math.sin(ang + Math.PI / 2) * side;
    const boltAcc = (RS.Accuracy && RS.Accuracy.enemyHitChance)
      ? RS.Accuracy.enemyHitChance(this, c.player)
      : (atk.accuracy || 0.8);
    const bolt = c.spawnProjectile(1, mx, my, a, atk.boltSpeed, atk.damage * this.dmgMul, atk.boltR, 2.0, atk.glow, 0, 0, 'enemy', this.kind, boltAcc);
    if (bolt) bolt._srcEnemy = this;
    this.flash = 1;
    if (this.attackAnimT <= 0.08) {
      this.attackAnimT = 0.444;
      this.attackAnimKind = 'cast';
    }
    const dist = Math.hypot(c.player.x - this.x, c.player.y - this.y);
    RS.Audio.enemyCast(dist > 620, this.kind);
    RS.Render.spawnCastFlash(mx, my, a, this.kind === 'cultist' ? 0.7 : (this.kind === 'lich' ? 1.0 : 0.85));
    // 3D muzzle burst at the enemy's casting hand.
    const castCol = atk.glow || '#ffd166';
    burst3D(mx, my, {
      color: castCol, count: this.kind === 'lich' ? 10 : 6, speed: 140, spread: 14, height: 46, up: 70,
      flashColor: castCol, flashIntensity: 0.6, flashDist: 480, flashLife: 0.12, flashHeight: 48
    });
  };

  Enemy.prototype.hit = function (dmg, ang, c, hitX, hitY) {
    if (!this.alive) return false;
    const def = this.def;
    if (RS.Slayer && RS.Slayer.damageBonusFor) {
      const sMul = RS.Slayer.damageBonusFor(this, c && c.player);
      if (sMul > 1) dmg = Math.round(dmg * sMul);
    }
    if (RS.Affixes && RS.Affixes.absorbDamage) {
      dmg = RS.Affixes.absorbDamage(this, dmg, c, hitX, hitY);
    }
    // 31combat-overkill-actual-damage: credit only health actually removed.
    // Overkill must not store requested damage past the target's remaining
    // HP, or raid damage totals and combat XP would be inflated by HP that
    // was never there. Mitigation, ward/positive-hit gates below still key
    // off the requested dmg; only the credited removal is capped.
    this.lastHitDamage = Math.min(dmg, Math.max(0, this.hp));
    this.hp -= dmg;
    this.hitFlash = 1;
    this.hpBarT = 3.5;
    this.hitAnimT = dmg > 0 ? 0.222 : 0.1;
    c.setTarget(this);
    if (this.state !== 'combat') this.alert(c, c.player.x, c.player.y);
    else {
      this.alertT = def.loseTime;
      // 35verdant-hushed-hunter: a foe whose single camp shout was hushed on
      // its first quiet hit pays that debt on the next genuine hit — the camp
      // is re-alerted by ordinary combat, never permanently silenced.
      if (this._hushedCampDebt) {
        this._hushedCampDebt = false;
        if (this.camp) this.camp.alert(c, this, c.player.x, c.player.y);
      }
    }

    if (dmg <= 0) {
      // Shield soak: cyan ward flash only, no blood/debris or knockback.
      RS.Render.spawnSparks(hitX || this.x, (hitY || this.y) - 10, 6, '#8fe6ff');
      RS.Audio.hitArmor();
    } else {
      // 31unassisted-rival-credit: positive damage here always comes from the
      // player side (player melee/abilities/projectiles via _applyDamage,
      // followers via dealFollowerDamage, socket procs). Rival bolts and
      // rival melee subtract HP directly and never reach this path, so this
      // marker is the genuine player/follower participation flag.
      this._playerSideDamage = true;
      const knock = (c.player.weapon.def.knock || 90) * (1 - def.knockResist);
      this.knockVx += Math.cos(ang) * knock;
      this.knockVy += Math.sin(ang) * knock;
      const stagger = isHeavy(this.kind) ? 0.05 : 0.14;
      if (this.stagger < stagger) this.stagger = stagger;

      if (isHeavy(this.kind)) {
        RS.Render.spawnConstructImpact(hitX, hitY, ang);
        RS.Render.spawnSparks(hitX, hitY, def.boss ? 8 : 4, def.fxColor || '#ffd28a');
        RS.Audio.hitArmor();
        burst3D(hitX, hitY, {
          color: def.fxColor || '#ffd28a', count: def.boss ? 14 : 9, speed: 210, spread: 24,
          debris: 2, debrisColor: '#a8946c',
          flashColor: def.fxColor || '#ffd28a', flashIntensity: 0.85, flashDist: 520, flashLife: 0.16, flashHeight: 50
        });
      } else if (this.kind === 'wraith') {
        RS.Render.spawnSparks(hitX, hitY, 5, '#c9a4ff');
        RS.Render.spawnSmoke(hitX, hitY, ang, 20);
        RS.Audio.hit();
        burst3D(hitX, hitY, {
          color: '#c9a4ff', count: 9, speed: 170, spread: 20,
          flashColor: '#c9a4ff', flashIntensity: 0.7, flashDist: 480, flashLife: 0.14, flashHeight: 48
        });
      } else {
        RS.Render.spawnBlood(hitX, hitY, ang, 6);
        RS.Render.spawnDebris(hitX, hitY, 2, ang, 1);
        RS.Audio.hit();
        burst3D(hitX, hitY, {
          color: '#ff8a5c', count: 7, speed: 160, spread: 18, up: 120,
          flashColor: '#ffb066', flashIntensity: 0.5, flashDist: 420, flashLife: 0.12, flashHeight: 44
        });
      }
    }

    if (this.hp <= 0) {
      this.hp = 0;
      this.die(c, ang);
      return true;
    }
    if (this.def && this.def.boss && this.def.phases && this.def.phases.length) {
      this._checkBossPhase(c);
    }
    return false;
  };

  Enemy.prototype._checkBossPhase = function (c) {
    const phases = this.def.phases;
    if (!phases || !phases.length || !this.alive) return;
    // 31boss-fast-phase-ownership: while the enhanced boss kit is actually
    // live it exclusively owns phase/add transitions (single canonical wave,
    // tracked adds, collision-validated placement, maxLiveAdds cap). This
    // legacy 50% threshold path — including its untracked, unvalidated
    // summons — only runs as the fallback when no enhanced kit is active,
    // so a large same-frame hit crossing several thresholds can never spawn
    // duplicate adds or breach the cap.
    if (RS.Bosses && RS.Bosses.ownsPhaseTransitions && RS.Bosses.ownsPhaseTransitions(this)) return;
    const ratio = this.maxHp > 0 ? (this.hp / this.maxHp) : 1;
    while (this.bossPhase - 1 < phases.length && ratio <= phases[this.bossPhase - 1].hpRatio) {
      const ph = phases[this.bossPhase - 1];
      this.bossPhase += 1;
      if (ph.speedMul) this._phaseSpeedMul = ph.speedMul;
      if (ph.cdMul) this._phaseCdMul = ph.cdMul;
      if (ph.dmgMul) this.dmgMul = (this._baseDmgMul || 1) * ph.dmgMul;
      const col = ph.novaColor || this.def.fxColor || '#ffcf40';
      RS.Render.spawnShockwave(this.x, this.y, (this.r || 28) * 5.2);
      RS.Render.spawnSparks(this.x, this.y, 26, col);
      RS.Render.spawnFloat(ph.label || ('PHASE ' + this.bossPhase), this.x, this.y - 64, col, 17);
      if (RS.UI && RS.UI.showHint) RS.UI.showHint(this.def.name + ' — ' + (ph.label || ('Phase ' + this.bossPhase)) + '!', 3.6);
      RS.Audio.explosion(true);
      RS.Render.hitStop(0.11);
      if (c && c.camera) c.camera.addShake(0.75);

      // Radial nova burst of bolts
      const bolts = ph.novaBolts || 0;
      if (bolts > 0 && c && c.spawnProjectile) {
        const dmg = Math.round(11 * (this.dmgMul || 1));
        for (let i = 0; i < bolts; i++) {
          const a = (i / bolts) * TAU + (this.bossPhase * 0.31);
          const sx = this.x + Math.cos(a) * (this.r + 14);
          const sy = this.y + Math.sin(a) * (this.r + 14);
          c.spawnProjectile(1, sx, sy, a, 620, dmg, 4.4, 2.2, col, 0, 0, 'enemy', this.kind, 0.9);
        }
      }

      // Summon adds around the boss (capped at 4 total per encounter for smooth perf)
      if (ph.summons && ph.summons.length && c && c.enemies && this._summonCount < 4) {
        const world = c.world;
        for (let i = 0; i < ph.summons.length && this._summonCount < 4; i++) {
          const stype = ph.summons[i];
          const sdef = RS.ENEMY_TYPES[stype];
          if (!sdef) continue;
          const a = (i / ph.summons.length) * TAU + Math.random() * 0.8;
          let sx = this.x + Math.cos(a) * 105;
          let sy = this.y + Math.sin(a) * 105;
          if (world && world.isBlocked && world.isBlocked(sx, sy, sdef.r + 6)) {
            sx = this.x; sy = this.y;
          }
          const add = new Enemy(stype, sx, sy, c.rng, world, this.zone, this.zoneTier, this.camp);
          add.alert(c, c.player.x, c.player.y);
          if (this.camp && this.camp.members) this.camp.members.push(add);
          c.enemies.push(add);
          this._summonCount += 1;
          RS.Render.spawnSparks(sx, sy, 10, col);
        }
      }
    }
  };

  Enemy.prototype.die = function (c, ang) {
    this.alive = false;
    // 31unassisted-rival-credit: an NPC-only kill (zero positive player/
    // follower damage, e.g. an unassisted rival raider finishing a monster
    // far from the player) keeps world death, loot, lair clearing and NPC
    // rewards, but must not grant personal kill credit, bestiary/diary,
    // boss log, Slayer or quest progress. main.js onKill/onEnemyDeath
    // consume this flag to suppress exactly the personal hooks.
    this._unassistedNpcKill = !this._playerSideDamage;
    this.deadT = 0;
    this.hpBarT = 0;
    this.hitAnimT = 0;
    this.attackAnimT = 0;
    this.cancelWindup();
    this.burstLeft = 0;
    if (this.lair) this.lair.slain = true;
    if (c.target === this) { c.target = null; c.targetT = 0; }
    const cx = this.x, cy = this.y;
    if (this.kind === 'wraith') {
      RS.Render.spawnExplosion(cx, cy, 26, false);
      RS.Render.spawnShockwave(cx, cy, 48);
      RS.Render.spawnSparks(cx, cy, 14, '#c9a4ff');
      RS.Render.spawnDebris(cx, cy, 4, ang + Math.PI, 0);
      RS.Render.spawnSmoke(cx, cy, ang, 40);
      RS.Audio.kill();
      RS.Render.hitStop(0.055);
      if (c.camera) c.camera.addShake(0.3);
    } else if (this.kind === 'skeleton') {
      RS.Render.spawnExplosion(cx, cy, 20, false);
      RS.Render.spawnShockwave(cx, cy, 38);
      RS.Render.spawnSparks(cx, cy, 8, '#efe3c8');
      RS.Render.spawnDebris(cx, cy, 6, ang + Math.PI, 1);
      RS.Audio.kill();
      RS.Render.hitStop(0.06);
      if (c.camera) c.camera.addShake(0.24);
    } else if (this.kind === 'cultist') {
      RS.Render.spawnBlood(cx, cy, ang, 12);
      RS.Render.spawnExplosion(cx, cy, 22, false);
      RS.Render.spawnSparks(cx, cy, 5, '#ffb066');
      RS.Render.spawnDebris(cx, cy, 4, ang + Math.PI, 1);
      RS.Audio.kill();
      RS.Render.hitStop(0.065);
      if (c.camera) c.camera.addShake(0.22);
    } else if (this.kind === 'golem') {
      RS.Render.spawnExplosion(cx, cy, 70, true);
      RS.Render.spawnShockwave(cx, cy, 120);
      RS.Render.spawnSparks(cx, cy, 26, '#ffb066');
      RS.Render.spawnDebris(cx, cy, 12, ang + Math.PI, 0);
      for (let i = 0; i < 7; i++) RS.Render.spawnSmoke(cx + (Math.random() - 0.5) * 30, cy + (Math.random() - 0.5) * 30, Math.random() * TAU, 50 + Math.random() * 50);
      RS.Audio.explosion(true);
      RS.Render.hitStop(0.12);
      if (c.camera) c.camera.addShake(0.72);
    } else if (this.kind === 'lich') {
      // lich mini-boss
      RS.Render.spawnExplosion(cx, cy, 90, true);
      RS.Render.spawnShockwave(cx, cy, 150);
      RS.Render.spawnSparks(cx, cy, 30, '#c9a4ff');
      RS.Render.spawnDebris(cx, cy, 12, ang + Math.PI, 0);
      for (let i = 0; i < 8; i++) RS.Render.spawnSmoke(cx + (Math.random() - 0.5) * 40, cy + (Math.random() - 0.5) * 40, Math.random() * TAU, 55 + Math.random() * 50);
      RS.Audio.explosion(true);
      RS.Render.hitStop(0.16);
      if (c.camera) c.camera.addShake(0.85);
    } else if (this.def && this.def.boss) {
      // Whispering Woods boss: a bigger, boss-coloured send-off and a
      // triumphant float; the lair ring dims once its master falls.
      const fxCol = this.def.fxColor || '#ffcf40';
      RS.Render.spawnExplosion(cx, cy, 100, true);
      RS.Render.spawnShockwave(cx, cy, 170);
      RS.Render.spawnSparks(cx, cy, 36, fxCol);
      RS.Render.spawnDebris(cx, cy, 14, ang + Math.PI, 0);
      for (let i = 0; i < 10; i++) RS.Render.spawnSmoke(cx + (Math.random() - 0.5) * 50, cy + (Math.random() - 0.5) * 50, Math.random() * TAU, 60 + Math.random() * 60);
      RS.Audio.explosion(true);
      RS.Render.hitStop(0.18);
      if (c.camera) c.camera.addShake(0.95);
      RS.Render.spawnFloat(this.def.name.toUpperCase() + ' SLAIN', cx, cy - this.r - 36, '#ffcf40', 16);
    } else {
      // Other enemies (spiders, raiders, goblins, zombies): keep the heavier
      // send-off from the original crypt roster.
      RS.Render.spawnExplosion(cx, cy, 90, true);
      RS.Render.spawnShockwave(cx, cy, 150);
      RS.Render.spawnSparks(cx, cy, 30, '#c9a4ff');
      RS.Render.spawnDebris(cx, cy, 12, ang + Math.PI, 0);
      for (let i = 0; i < 8; i++) RS.Render.spawnSmoke(cx + (Math.random() - 0.5) * 40, cy + (Math.random() - 0.5) * 40, Math.random() * TAU, 55 + Math.random() * 50);
      RS.Audio.explosion(true);
      RS.Render.hitStop(0.16);
      if (c.camera) c.camera.addShake(0.85);
    }
    // 3D death burst: sparks, low-poly debris chunks and a warm flash light.
    if (this.kind === 'wraith') {
      burst3D(cx, cy, {
        color: '#c9a4ff', count: 32, speed: 300, spread: 32,
        debris: 4, debrisColor: '#b9a4d8',
        flashColor: '#c9a4ff', flashIntensity: 1.9, flashDist: 900, flashLife: 0.34, flashHeight: 60
      });
    } else if (this.kind === 'skeleton') {
      burst3D(cx, cy, {
        color: '#efe3c8', count: 26, speed: 270, spread: 28,
        debris: 7, debrisColor: '#d6cab0',
        flashColor: '#efe3c8', flashIntensity: 1.5, flashDist: 800, flashLife: 0.3, flashHeight: 56
      });
    } else if (this.kind === 'cultist') {
      burst3D(cx, cy, {
        color: '#ffb066', count: 24, speed: 260, spread: 26,
        debris: 5, debrisColor: '#8a6a4a',
        flashColor: '#ffb066', flashIntensity: 1.5, flashDist: 850, flashLife: 0.3, flashHeight: 54
      });
    } else if (this.kind === 'golem') {
      burst3D(cx, cy, {
        color: '#ffb066', count: 62, speed: 370, spread: 46,
        debris: 16, debrisColor: '#8a8474',
        flashColor: '#ffb066', flashIntensity: 2.7, flashDist: 1050, flashLife: 0.5, flashHeight: 70
      });
    } else if (this.kind === 'lich') {
      burst3D(cx, cy, {
        color: '#c9a4ff', count: 68, speed: 390, spread: 48,
        debris: 16, debrisColor: '#b9a4d8',
        flashColor: '#c9a4ff', flashIntensity: 2.9, flashDist: 1100, flashLife: 0.55, flashHeight: 74
      });
    } else if (this.def && this.def.boss) {
      const fxCol = this.def.fxColor || '#ffcf40';
      burst3D(cx, cy, {
        color: fxCol, count: 82, speed: 420, spread: 62,
        debris: 20, debrisColor: '#b09a6a',
        flashColor: fxCol, flashIntensity: 3.3, flashDist: 1250, flashLife: 0.65, flashHeight: 80
      });
    } else {
      burst3D(cx, cy, {
        color: '#c9a4ff', count: 60, speed: 360, spread: 46,
        debris: 16, debrisColor: '#a894c4',
        flashColor: '#c9a4ff', flashIntensity: 2.6, flashDist: 1000, flashLife: 0.5, flashHeight: 68
      });
    }
    if (!this._unassistedNpcKill) {
      RS.Render.spawnFloat('+1', cx, cy - this.r - 10, '#ffb066', 15);
      c.kills++;
      if (RS.Alchemy && RS.Alchemy.recordKill) RS.Alchemy.recordKill(this.kind, this);
    }
    const _killBiome = c?.world?.continentProfile ? c.world.biomeAt(this.x,this.y) : (RS.Biomes && RS.Biomes.at) ? RS.Biomes.at(this.x, this.y) : null;
    if (!this._unassistedNpcKill && RS.Collection && RS.Collection.onEnemyKill) RS.Collection.onEnemyKill(this, _killBiome ? _killBiome.id : null);
    if (this.def && this.def.boss) {
      // Personal boss log / pet / boss diary only on genuine participation;
      // lair, world bossSlain and hidden-exit clearing below stay unchanged.
      if (!this._unassistedNpcKill) {
        if (RS.Save && RS.Save.recordBossKill) RS.Save.recordBossKill(this.kind);
        if (RS.Collection && RS.Collection.onBossKill) RS.Collection.onBossKill(this.kind, this, c ? c.world : null);
      }
      if (c && c.world && c.world.isDungeon && c.world.isBottomFloor) {
        c.world.bossSlain = true;
        if (c.world.hiddenExit && c.world.hiddenExit.sealed) {
          c.world.hiddenExit.sealed = false;
          const cons = c.world.containers || [];
          for (let ci = 0; ci < cons.length; ci++) {
            if (cons[ci].portal && cons[ci].portalKind === 'hidden_exit') {
              cons[ci].sealed = false;
              cons[ci].locked = false;
              RS.Render.spawnSparks(cons[ci].x, cons[ci].y - 16, 26, '#6dffb3');
            }
          }
          RS.Render.spawnFloat('HIDDEN EXIT UNSEALED!', this.x, this.y - 84, '#6dffb3', 18);
          if (RS.UI && RS.UI.showHint) {
            RS.UI.showHint(this.def.name + ' slain! Extract via the Hidden Exit in the Sanctum or climb back to the entrance.', 6.5);
          }
        }
      }
    }
    c.onKill(this);
    if (RS.Affixes && RS.Affixes.onEnemyDeath) RS.Affixes.onEnemyDeath(this, c);
    // Loot hook: enemies expose their tier and drop slot.
    // Grave Raiders carry items they plundered from the player's gravestone
    // in dropLoot.items; keep those and add the normal loot roll on top.
    const _stolen = (this._isGraveRaider && this.dropLoot && Array.isArray(this.dropLoot.items))
      ? this.dropLoot.items.slice() : null;
    this.dropLoot = { tier: this.lootTier, x: cx, y: cy, kind: this.kind, claimed: false };
    if (RS.Loot && typeof RS.Loot.rollEnemyDrop === 'function') {
      this.dropLoot.items = RS.Loot.rollEnemyDrop(this);
    }
    if (_stolen && _stolen.length) {
      if (!Array.isArray(this.dropLoot.items)) this.dropLoot.items = [];
      for (let si = 0; si < _stolen.length; si++) {
        const st = _stolen[si];
        if (!st || !st.id) continue;
        let merged = false;
        for (let di = 0; di < this.dropLoot.items.length; di++) {
          if (this.dropLoot.items[di].id === st.id) {
            this.dropLoot.items[di].count = (this.dropLoot.items[di].count || 0) + (st.count || 1);
            merged = true;
            break;
          }
        }
        if (!merged) this.dropLoot.items.push({ id: st.id, count: st.count || 1 });
      }
    }
    if (typeof c.onEnemyDeath === 'function') c.onEnemyDeath(this);
  };

  // =====================================================================
  // Combat manager
  // =====================================================================
  function Combat(world, player, raid, camera, seed) {
    this.world = world;
    this.player = player;
    this.raid = raid;
    this.camera = camera;
    this.seed = seed;
    this.rng = U.mulberry32((seed ^ 0x9e3779b9) >>> 0);
    // Separate deterministic stream for camp respawn timers so camp state
    // stays stable regardless of combat roll order.
    this.campRng = U.mulberry32((seed ^ 0x51ed270b) >>> 0);
    this.camps = [];
    this.enemies = [];
    this.projectiles = [];
    this.maxProjectiles = CFG.combat.maxProjectiles;
    for (let i = 0; i < this.maxProjectiles; i++) {
      this.projectiles.push({
        active: false, owner: 0, x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0,
        life: 0, damage: 0, r: 2, color: '#fff', knock: 0, pierce: 0,
        kind: '', spell: '', _hitTargets: [],
      });
    }
    this.pcur = 0;
    this.time = 0;
    this.kills = 0;
    this.alertCd = 0;
    this.lowManaCd = 0;
    this.aimX = player.x;
    this.aimY = player.y;
    this.aimT = 0;              // roadmap #22 stationary aimed-shot charge
    this.fx = [];
    this.abilityCd = {};
    for (let i = 0; i < RS.ABILITIES.length; i++) this.abilityCd[RS.ABILITIES[i].id] = 0;
    this.onAlert = function () {};
    this.onKill = function () {};
    this.onPlayerHit = function () {};
    this.onEnemyDeath = null;
    this.onBreakable = null;   // wired in main.js: loot rolls the smash drop
    this.onAttack = null;      // wired in main.js: first-raid onboarding step
    // Target tracking for the Diablo-style target bar (hit target / hovered foe).
    this.target = null;
    this.targetT = 0;
    this.hover = null;
    // OSRS hitsplats: a small pooled set of damage / miss markers in world space.
    this.splatPool = [];
    for (let i = 0; i < 32; i++) {
      this.splatPool.push({ active: false, anchor: null, text: '', kind: 'hit', crit: false, t: 0, life: 1.5, stack: 0, seed: 0 });
    }
    this.splatCursor = 0;
    this._spawnEnemies();
  }

  Combat.prototype._spawnEnemies = function () {
    const world = this.world;
    const rng = this.rng;
    const campRng = this.campRng || rng;
    const affixes = RS.CHAMPION_AFFIXES || [];
    const pickAffix = function () { return affixes.length ? affixes[Math.floor(rng() * affixes.length)] : null; };
    const zones = world.zones || RS.ZONES;
    const dangerZones = world.dangerZones || RS.DANGER_ZONES || [];
    const mod = world.modifier || null;
    const enemyMul = mod && mod.enemyMul ? mod.enemyMul : 1;
    const modEliteBoost = !!(mod && mod.eliteBoost);
    const minSpawnDist = CFG.combat.spawnMinDist;
    const bossLairs = world.bossLairs || RS.BOSS_LAIRS || [];
    const self = this;

    const campDefs = world.mobCamps || RS.MOB_CAMPS || [];
    const campRosters = world.campRosters || RS.CAMP_ROSTERS || null;
    const duration = this.raid && this.raid.duration ? this.raid.duration : (CFG.raidDuration || 600);

    function extractionClear(px, py, pad) {
      for (let z = 0; z < zones.length; z++) {
        const zn = zones[z];
        if (Math.hypot(px - zn.x, py - zn.y) < zn.radius + pad) return false;
      }
      return true;
    }

    // Boss lairs are reserved clearings: camps never spill into them and each
    // boss is spawned separately inside its own lair camp.
    function lairClear(px, py, pad) {
      for (let i = 0; i < bossLairs.length; i++) {
        const l = bossLairs[i];
        if (Math.hypot(px - l.x, py - l.y) < l.radius + pad) return false;
      }
      return true;
    }

    // Resolve a camp's ground position. Hand-placed camp centres are almost
    // always clear, but if a wall/tree/boulder or a portal landed on one we
    // snap it to the nearest free spot inside the camp's own clearing.
    function placeCampCenter(def) {
      const r = 20;
      if (!world.isBlocked(def.x, def.y, r) &&
          extractionClear(def.x, def.y, 150) &&
          lairClear(def.x, def.y, 130) &&
          !(world.campfireAt && world.campfireAt(def.x, def.y, 150))) {
        return { x: def.x, y: def.y };
      }
      const rad = def.radius || 180;
      for (let d = 24; d <= rad; d += 16) {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * TAU + d * 0.013;
          const px = def.x + Math.cos(a) * d;
          const py = def.y + Math.sin(a) * d;
          if (px < 90 || py < 90 || px > world.w - 90 || py > world.h - 90) continue;
          if (world.isBlocked(px, py, r)) continue;
          if (!extractionClear(px, py, 150)) continue;
          if (!lairClear(px, py, 130)) continue;
          if (world.campfireAt && world.campfireAt(px, py, 150)) continue;
          return { x: px, y: py };
        }
      }
      return { x: def.x, y: def.y };
    }

    function memberSpotOk(px, py, def, camp) {
      if (px < 90 || py < 90 || px > world.w - 90 || py > world.h - 90) return false;
      if (world.isBlocked(px, py, def.r + 8)) return false;
      if (world.campfireAt && world.campfireAt(px, py, def.r + 30)) return false;
      if (Math.hypot(px - camp.x, py - camp.y) > camp.radius) return false;
      if (Math.hypot(px - world.spawn.x, py - world.spawn.y) < minSpawnDist) return false;
      if (!extractionClear(px, py, 130)) return false;
      if (!lairClear(px, py, 110)) return false;
      for (let i = 0; i < self.enemies.length; i++) {
        const e = self.enemies[i];
        if (Math.hypot(px - e.x, py - e.y) < def.r + e.r + 16) return false;
      }
      return true;
    }

    function rosterFor(def, zone, tier, camp) {
      let roster = null;
      if (def.roster && def.roster.length) {
        roster = def.roster;
      } else {
        const tierName = (zone && zone.tier) || 'mid';
        // Each biome region fields its own monsters in its camps. Biome rosters
        // take priority; region campRosters and the global table are fallbacks.
        const biome = world.biomeAt ? world.biomeAt(camp.x, camp.y) : null;
        const biomeRosters = biome && biome.campRosters ? biome.campRosters : null;
        roster = (biomeRosters && biomeRosters[tierName]) ||
                 (campRosters && campRosters[tierName]) ||
                 (RS.CAMP_ROSTERS && RS.CAMP_ROSTERS[tierName]) || null;
      }
      if (!roster || !roster.length) return [];
      const mul = (tier && tier.enemyMul ? tier.enemyMul : 1) * (camp.sizeMul || 1) * enemyMul;
      return scaleCampRoster(roster, mul);
    }

    function placeMember(def, camp) {
      // The camp leader starts on the camp ground itself.
      if (memberSpotOk(camp.x, camp.y, def, camp)) return { x: camp.x, y: camp.y };
      for (let tries = 0; tries < 60; tries++) {
        const a = rng() * TAU;
        const d = 24 + rng() * Math.max(40, camp.radius * 0.55);
        const px = camp.x + Math.cos(a) * d;
        const py = camp.y + Math.sin(a) * d;
        if (memberSpotOk(px, py, def, camp)) return { x: px, y: py };
      }
      for (let d = camp.radius * 0.9; d >= 30; d -= 14) {
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * TAU + rng() * 0.12;
          const px = camp.x + Math.cos(a) * d;
          const py = camp.y + Math.sin(a) * d;
          if (memberSpotOk(px, py, def, camp)) return { x: px, y: py };
        }
      }
      return null;
    }

    // Build and place one camp from its data record: resolve the danger tier
    // it sits in, scale the roster by tier / camp kind / modifier, and scatter
    // its members inside the camp clearing. The spawn plan is kept so a
    // cleared camp can return later with the same roster and ranks.
    function spawnCamp(def) {
      const center = placeCampCenter(def);
      const zone = RS.DangerZones && RS.DangerZones.at ? RS.DangerZones.at(dangerZones, center.x, center.y) : null;
      const tier = RS.DangerZones && RS.DangerZones.tierOf ? RS.DangerZones.tierOf(zone) : RS.ZONE_TIERS.mid;
      const campDef = Object.assign({}, def, { x: center.x, y: center.y });
      const camp = new Camp(campDef, zone, tier, duration, campRng);
      self.camps.push(camp);
      const roster = rosterFor(def, zone, tier, camp);
      const queue = [];
      let nonBossTotal = 0;
      for (let i = 0; i < roster.length; i++) {
        const r = roster[i];
        const rdef = RS.ENEMY_TYPES[r.type];
        if (!rdef) continue;
        if (!rdef.boss) nonBossTotal += r.count;
        for (let k = 0; k < r.count; k++) queue.push(r.type);
      }
      // The gradient-resolved tier carries champion/elite cuts that climb with
      // depth; Gilded Hunt stacks its own boost on top rather than replacing it.
      const champCut = Math.min(0.85, (tier.champCut || 0.16) + (modEliteBoost ? 0.12 : 0));
      const eliteCut = Math.min(0.95, (tier.eliteCut || 0.40) + (modEliteBoost ? 0.18 : 0));
      const soloEliteChance = Math.min(0.9, Math.max(tier.soloElite || 0.25, modEliteBoost ? 0.5 : 0));
      let nonBossPlaced = 0;
      for (let i = 0; i < queue.length; i++) {
        const type = queue[i];
        const edef = RS.ENEMY_TYPES[type];
        if (!edef) continue;
        const spot = placeMember(edef, camp);
        if (!spot) continue;
        let rank = 'normal';
        let affix = null;
        if (edef.boss) {
          rank = 'boss';
        } else {
          const leader = nonBossPlaced === 0;
          nonBossPlaced++;
          if (nonBossTotal >= 3) {
            if (leader) rank = 'elite';
            else {
              const roll = rng();
              if (roll < champCut) { rank = 'champion'; affix = pickAffix(); }
              else if (roll < eliteCut) rank = 'elite';
            }
          } else if (nonBossTotal === 2 && leader && rng() < soloEliteChance) {
            rank = 'elite';
          }
        }
        const en = new Enemy(type, spot.x, spot.y, rng, world, zone, tier, camp);
        if (rank === 'boss') en.promote('boss', null);
        else if (rank === 'champion') en.promote('champion', affix);
        else if (rank === 'elite') en.promote('elite', null);
        camp.members.push(en);
        camp.spawnPlan.push({ type: type, x: spot.x, y: spot.y, rank: rank, affix: affix });
        self.enemies.push(en);
      }
      assignTempestWatch(world, camp);
    }

    // Spawn one boss inside each marked lair. The boss patrols a ring inside
    // its clearing and wakes when it sees the player, fighting with the heavy
    // telegraphed slam + secondary bolt pattern. Each lair is registered as a
    // boss camp: it has no mates and never respawns.
    function spawnBosses() {
      const lairs = world.bossLairs || bossLairs;
      for (let i = 0; i < lairs.length; i++) {
        const lair = lairs[i];
        const def = RS.ENEMY_TYPES[lair.boss];
        if (!def) continue;
        let bx = lair.x, by = lair.y;
        if (world.isBlocked(bx, by, def.r + 10)) {
          let found = false;
          for (let d = 20; d <= lair.radius * 0.62 && !found; d += 16) {
            for (let k = 0; k < 16; k++) {
              const a = (k / 16) * TAU + i * 0.7;
              const px = lair.x + Math.cos(a) * d;
              const py = lair.y + Math.sin(a) * d;
              if (world.isBlocked(px, py, def.r + 10)) continue;
              bx = px; by = py; found = true; break;
            }
          }
        }
        const zone = RS.DangerZones && RS.DangerZones.at ? RS.DangerZones.at(dangerZones, bx, by) : null;
        const tier = RS.DangerZones && RS.DangerZones.tierOf ? RS.DangerZones.tierOf(zone) : RS.ZONE_TIERS.mid;
        const camp = new Camp({ id: lair.id, kind: 'lair', name: lair.name, x: lair.x, y: lair.y, radius: lair.radius }, zone, tier, duration, campRng);
        camp.isBoss = true;
        camp.lair = lair;
        self.camps.push(camp);
        const en = new Enemy(lair.boss, bx, by, rng, world, zone, tier, camp);
        en.promote('boss', null);
        en.lair = lair;
        lair.slain = false;
        // Patrol four points on a ring inside the lair clearing.
        const wps = [];
        const ringR = lair.radius * 0.42;
        for (let k = 0; k < 4; k++) {
          const a = k * (TAU / 4) + 0.55 + i * 0.4;
          let wx = lair.x + Math.cos(a) * ringR;
          let wy = lair.y + Math.sin(a) * ringR;
          if (world.isBlocked(wx, wy, def.r + 10)) { wx = lair.x; wy = lair.y; }
          wps.push({ x: wx, y: wy });
        }
        en.waypoints = wps;
        en.wpIdx = 0;
        en.wpWait = rng() * 1.5;
        camp.members.push(en);
        self.enemies.push(en);
      }
    }

    for (let i = 0; i < campDefs.length; i++) {
      spawnCamp(campDefs[i]);
    }
    spawnBosses();
  };

  // =====================================================================
  // Dungeon interiors — a cave/crypt/mine entrance swaps the active world to
  // a compact two-room DungeonWorld. The overworld state (world, enemies,
  // camps, target) is parked on `_outer` while the raider is inside so the
  // raid continues seamlessly when they leave through the exit gate.
  // =====================================================================
  Combat.prototype._spawnDungeonEnemies = function (session) {
    if (!session || session.spawned) return;
    session.spawned = true;
    const world = session.world;
    const def = session.def;
    const tier = session.tier || RS.ZONE_TIERS.mid;
    const zone = session.zone || world.zone;
    const mod = world.modifier || null;
    const enemyMul = mod && mod.enemyMul ? mod.enemyMul : 1;
    const modEliteBoost = !!(mod && mod.eliteBoost);
    const affixes = RS.CHAMPION_AFFIXES || [];
    const rng = session.rng || (session.rng = U.mulberry32((world.seed ^ 0x51ed270b) >>> 0));
    const pickAffix = function () { return affixes.length ? affixes[Math.floor(rng() * affixes.length)] : null; };
    const enemies = session.enemies || (session.enemies = []);
    const camps = session.camps || (session.camps = []);
    const scaleRosterFn = (RS.Dungeons && RS.Dungeons.scaleRoster) || scaleCampRoster;
    const duration = this.raid && this.raid.duration ? this.raid.duration : (CFG.raidDuration || 600);
    const minSpawnDist = 170;

    // Promotions climb with the dungeon tier; Gilded Hunt stacks its own
    // boost on top of the tier cuts rather than replacing them.
    const champCut = Math.min(0.85, (tier.champCut || 0.16) + (modEliteBoost ? 0.12 : 0));
    const eliteCut = Math.min(0.95, (tier.eliteCut || 0.40) + (modEliteBoost ? 0.18 : 0));
    const soloEliteChance = Math.min(0.9, Math.max(tier.soloElite || 0.25, modEliteBoost ? 0.5 : 0));

    function spotOk(px, py, edef, camp) {
      if (world.isBlocked(px, py, edef.r + 8)) return false;
      if (world.campfireAt && world.campfireAt(px, py, edef.r + 26)) return false;
      // Room camps keep their members inside their own room rect, inset by
      // the enemy's radius so it can still walk home along the doorway.
      if (camp.room) {
        const rm = camp.room, pad = edef.r + 10;
        if (px < rm.x0 + pad || px > rm.x1 - pad || py < rm.y0 + pad || py > rm.y1 - pad) return false;
      }
      if (Math.hypot(px - camp.x, py - camp.y) > camp.radius) return false;
      if (Math.hypot(px - world.spawn.x, py - world.spawn.y) < minSpawnDist) return false;
      // Never stand a foe on a floor trap plate.
      if (world.traps) {
        for (let ti = 0; ti < world.traps.length; ti++) {
          const tr = world.traps[ti];
          if (Math.hypot(px - tr.x, py - tr.y) < tr.r + edef.r + 12) return false;
        }
      }
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (Math.hypot(px - e.x, py - e.y) < edef.r + e.r + 16) return false;
      }
      return true;
    }

    function placeMember(edef, camp) {
      if (spotOk(camp.x, camp.y, edef, camp)) return { x: camp.x, y: camp.y };
      for (let tries = 0; tries < 80; tries++) {
        const a = rng() * TAU;
        const d = 20 + rng() * Math.max(40, camp.radius * 0.6);
        const px = camp.x + Math.cos(a) * d;
        const py = camp.y + Math.sin(a) * d;
        if (spotOk(px, py, edef, camp)) return { x: px, y: py };
      }
      for (let d = camp.radius * 0.95; d >= 30; d -= 12) {
        for (let k = 0; k < 28; k++) {
          const a = (k / 28) * TAU + rng() * 0.1;
          const px = camp.x + Math.cos(a) * d;
          const py = camp.y + Math.sin(a) * d;
          if (spotOk(px, py, edef, camp)) return { x: px, y: py };
        }
      }
      return null;
    }

    function spawnInteriorCamp(campDef, roster, leaderMode) {
      const camp = new Camp(campDef, zone, tier, duration, rng);
      camp.isBoss = false;
      camp.noRespawn = true;
      camp.isDungeonCamp = true;
      camp.room = campDef.room || null;
      // Each room camp's leash covers its room (the room rect itself is the
      // hard boundary that makes guards give up at the doorway).
      camp.leash = campDef.leash !== undefined ? campDef.leash :
        (camp.room ? Math.hypot(camp.room.x1 - camp.room.x0, camp.room.y1 - camp.room.y0) + 100 : 2400);
      camp.zone = zone;
      camp.tier = tier;
      camp.tierName = (zone && zone.tier) || (def.difficulty === 'hot' ? 'hot' : 'mid');
      camps.push(camp);
      const mul = (tier.enemyMul || 1) * enemyMul;
      const scaled = scaleRosterFn(roster || [], mul);
      let nonBossTotal = 0;
      let hasBoss = false;
      for (let i = 0; i < scaled.length; i++) {
        const rdef = RS.ENEMY_TYPES[scaled[i].type];
        if (!rdef) continue;
        if (rdef.boss) hasBoss = true;
        else nonBossTotal += scaled[i].count;
      }
      let nonBossPlaced = 0;
      for (let i = 0; i < scaled.length; i++) {
        const s = scaled[i];
        const edef = RS.ENEMY_TYPES[s.type];
        if (!edef) continue;
        for (let k = 0; k < s.count; k++) {
          const spot = placeMember(edef, camp);
          if (!spot) continue;
          let rank = 'normal';
          let affix = null;
          if (edef.boss) {
            rank = 'boss';
          } else {
            const leader = nonBossPlaced === 0;
            nonBossPlaced++;
            if (leader) {
              if (leaderMode === 'champion') { rank = 'champion'; affix = pickAffix(); }
              else if (leaderMode === 'elite' || hasBoss) rank = 'elite';
              else if (nonBossTotal >= 3) rank = 'elite';
              else if (rng() < soloEliteChance) rank = 'elite';
            } else if (nonBossTotal >= 3) {
              const roll = rng();
              if (roll < champCut) { rank = 'champion'; affix = pickAffix(); }
              else if (roll < eliteCut) rank = 'elite';
            } else if (nonBossTotal === 2 && rng() < soloEliteChance) {
              rank = 'elite';
            }
          }
          const en = new Enemy(s.type, spot.x, spot.y, rng, world, zone, tier, camp);
          if (rank === 'boss') en.promote('boss', null);
          else if (rank === 'champion') en.promote('champion', affix);
          else if (rank === 'elite') en.promote('elite', null);
          camp.members.push(en);
          camp.spawnPlan.push({ type: s.type, x: spot.x, y: spot.y, rank: rank, affix: affix });
          enemies.push(en);
        }
      }
    }

    // Three room camps stacked north-to-south: guard hall (south, around the
    // exit gate), vault gallery (middle) and boss sanctum (north). The sanctum
    // roster puts the dungeon boss first (so it claims the dais centre) and
    // appends its guards after it.
    const hallRoster = def.hallRoster || [];
    const galleryRoster = def.galleryRoster || [];
    const sanctumGuards = def.sanctumRoster || [];
    const sanctumRoster = [];
    let sanctumHasBoss = false;
    if (world.isBottomFloor !== false && def.boss && RS.ENEMY_TYPES[def.boss]) {
      sanctumRoster.push({ type: def.boss, count: 1 });
      sanctumHasBoss = true;
    }
    for (let i = 0; i < sanctumGuards.length; i++) {
      const d = RS.ENEMY_TYPES[sanctumGuards[i].type];
      if (d && d.boss) sanctumHasBoss = true;
      sanctumRoster.push(sanctumGuards[i]);
    }
    const hall = world.hallCamp || { x: 620, y: 1360, radius: 210, leash: 1400 };
    const gallery = world.galleryCamp || { x: 640, y: 990, radius: 200, leash: 1400 };
    const sanctum = world.sanctumCamp || { x: 1200, y: 590, radius: 230, leash: 1300 };
    spawnInteriorCamp({
      id: def.id + '_hall', kind: 'camp', name: def.name + ' Guard Hall',
      x: hall.x, y: hall.y, radius: hall.radius, room: hall.room || null, leash: hall.leash,
      noRespawn: true,
    }, hallRoster, 'elite');
    spawnInteriorCamp({
      id: def.id + '_gallery', kind: 'camp', name: def.name + ' Vault Gallery',
      x: gallery.x, y: gallery.y, radius: gallery.radius, room: gallery.room || null, leash: gallery.leash,
      noRespawn: true,
    }, galleryRoster, 'champion');
    spawnInteriorCamp({
      id: def.id + '_sanctum', kind: 'camp', name: def.name + ' Boss Sanctum',
      x: sanctum.x, y: sanctum.y, radius: sanctum.radius, room: sanctum.room || null, leash: sanctum.leash,
      noRespawn: true,
    }, sanctumRoster, sanctumHasBoss ? 'elite' : 'champion');
  };

  Combat.prototype.enterDungeonWorld = function (session, overworld) {
    if (!session) return;
    // Returning to the overworld or a previous floor reuses the same actors
    // and world object. Invalidate their marks before parking the roster.
    if (session.world !== this.world) {
      for (const enemy of this.enemies) {
        if (enemy._frostConduit) enemy._frostConduit = null;
      }
    }
    if (!this._outer) {
      this._outer = {
        world: this.world, enemies: this.enemies, camps: this.camps,
        target: this.target, hover: this.hover,
      };
    }
    this.world = session.world;
    this.enemies = session.enemies || (session.enemies = []);
    this.camps = session.camps || (session.camps = []);
    this.target = null;
    this.hover = null;
    this.targetT = 0;
    this.aimT = 0;
    for (let i = 0; i < this.projectiles.length; i++) this.projectiles[i].active = false;
    this.fx.length = 0;
    for (let i = 0; i < this.splatPool.length; i++) this.splatPool[i].active = false;
    resetDungeonTraps(this.world);
    if (!session.spawned) this._spawnDungeonEnemies(session);
  };

  Combat.prototype.exitDungeonWorld = function (session) {
    if (session && session.enemies) {
      for (let i = 0; i < session.enemies.length; i++) {
        // Frost Conduit marks are world-bound; leaving a world drops any
        // stale prime so it can never refund after enter/exit.
        session.enemies[i]._frostConduit = null;
        const e = session.enemies[i];
        if (!e.alive || e.removed) continue;
        e.giveUpAndReturn();
      }
      resetDungeonTraps(session.world);
    }
    const outer = this._outer;
    if (outer) {
      this.world = outer.world;
      this.enemies = outer.enemies;
      this.camps = outer.camps;
      this._outer = null;
    }
    this.target = null;
    this.hover = null;
    this.targetT = 0;
    this.aimT = 0;
    for (let i = 0; i < this.projectiles.length; i++) this.projectiles[i].active = false;
    this.fx.length = 0;
    for (let i = 0; i < this.splatPool.length; i++) this.splatPool[i].active = false;
  };

  Combat.prototype.setTarget = function (en) {
    if (!en || !en.alive) return;
    this.target = en;
    this.targetT = 4.0;
  };

  Combat.prototype.getTargetInfo = function () {
    let e = this.target;
    if (!e || !e.alive) e = this.hover && this.hover.alive ? this.hover : null;
    if (!e) return null;
    const info = RS.RANK_INFO[e.rank] || RS.RANK_INFO.normal;
    const affix = e.affix;
    return {
      name: e.displayName(),
      baseName: e.def.name,
      hp: Math.max(0, Math.ceil(e.hp)),
      maxHp: e.maxHp,
      frac: U.clamp(e.hp / Math.max(1, e.maxHp), 0, 1),
      rank: e.rank,
      rankLabel: e.rankLabel || info.label,
      rankColor: affix ? affix.color : (e.rankColor || info.color),
      affixTitle: affix ? affix.title : '',
      affixColor: affix ? affix.color : null,
      affixes: e.affixes || (affix ? [affix] : []),
      shieldHp: Math.max(0, Math.ceil(e.shieldHp || 0)),
      shieldMax: Math.max(0, Math.ceil(e.shieldMax || 0)),
      boss: e.rank === 'boss',
      bossPhase: e.bossPhase || 1,
      bossMaxPhases: e.bossMaxPhases || 1,
      enraged: !!e._enraged,
      enrageLeft: (e._bossEngaged && !e._enraged && e._enrageMax) ? Math.max(0, Math.ceil(e._enrageMax - (e._enrageT || 0))) : null,
      isSuperunique: !!e.isSuperunique,
      castLabel: e._activeCastT > 0 ? (e._activeCastLabel || '') : '',
    };
  };

  // ------------------------------------------------------------ hitsplats
  // Fixed hitsplat lanes around an actor (screen px). Four lanes let rapid
  // multi-hits stay readable without the blobs colliding; a lane is freed as
  // soon as its splat expires.
  var SPLAT_LANES = [[0, 0], [38, -30], [-38, -30], [0, -60]];

  Combat.prototype.spawnSplat = function (anchor, text, kind, crit) {
    if (!anchor) return;
    const used = [false, false, false, false];
    // Track the most faded (largest t) live splat on this anchor. On 5+ rapid
    // hits within the number lifetime all four lanes are busy, so the newest
    // hit replaces that splat in place: one number per lane, never hiding a
    // fresher hit behind an older blob.
    let oldestSlot = null, oldestLane = -1, oldestT = -1;
    for (let i = 0; i < this.splatPool.length; i++) {
      const s = this.splatPool[i];
      if (s.active && s.anchor === anchor) {
        const ln = s.lane | 0;
        if (ln >= 0 && ln < 4) used[ln] = true;
        // Largest t = longest-lived = closest to expiry: the right one to replace.
        if (s.t > oldestT) { oldestT = s.t; oldestSlot = s; oldestLane = ln; }
      }
    }
    let lane = -1;
    for (let l = 0; l < 4; l++) { if (!used[l]) { lane = l; break; } }
    let slot = null;
    if (lane < 0 && oldestSlot) {
      slot = oldestSlot;
      lane = (oldestLane >= 0 && oldestLane < 4) ? oldestLane : 0;
    }
    if (!slot) {
      for (let i = 0; i < this.splatPool.length; i++) {
        if (!this.splatPool[i].active) { slot = this.splatPool[i]; break; }
      }
    }
    if (!slot) {
      // Recycle the oldest active splat.
      this.splatCursor = (this.splatCursor + 1) % this.splatPool.length;
      slot = this.splatPool[this.splatCursor];
    }
    slot.active = true;
    slot.anchor = anchor;
    slot.text = String(text);
    slot.kind = kind || 'hit';
    slot.crit = !!crit;
    slot.t = 0;
    slot.life = kind === 'miss' ? 1.35 : 1.55;
    if (kind === 'miss' && RS.Juice && RS.Juice.onMiss) RS.Juice.onMiss(this.player && this.player.weapon && this.player.weapon.def ? this.player.weapon.def.kind : 'melee');
    slot.lane = lane;
    slot.stack = lane;
    slot.seed = Math.random() * TAU;
  };

  Combat.prototype.updateSplats = function (dt) {
    for (let i = 0; i < this.splatPool.length; i++) {
      const s = this.splatPool[i];
      if (!s.active) continue;
      s.t += dt;
      if (s.t >= s.life) s.active = false;
    }
  };

  Combat.prototype.drawSplats = function (ctx, time, zoom, oxArg, oyArg, viewW, viewH) {
    const z = zoom || 1;
    const cs = 1 / z;
    const W = viewW || window.innerWidth || 1280;
    const H = viewH || window.innerHeight || 800;
    const ox = oxArg || 0;
    const oy = oyArg || 0;

    this._splatRects = [];
    let anyActive = false;
    for (let i = 0; i < this.splatPool.length; i++) {
      const s = this.splatPool[i];
      if (s.active && s.anchor) { anyActive = true; break; }
    }
    if (!anyActive) return;

    // Screen-space safe area plus HUD panels (target bar, timer, orbs,
    // minimap, touch controls) so hitsplats never clip at the screen edge or
    // hide behind the elite target bar.
    const insets = (RS.UI && RS.UI.safeInsets) || { t: 0, r: 0, b: 0, l: 0 };
    let obs = [], obsN = 0;
    if (RS.UI && RS.UI.collectObstacles) {
      obsN = RS.UI.collectObstacles(W, H);
      obs = RS.UI.obstacles || [];
    }
    const half = 21;
    const edge = 8;
    const pad = 4;
    const minX = insets.l + edge + half;
    const maxX = Math.max(minX, W - insets.r - edge - half);
    const minY = insets.t + edge + half;
    const maxY = Math.max(minY, H - insets.b - edge - half);

    for (let i = 0; i < this.splatPool.length; i++) {
      const s = this.splatPool[i];
      if (!s.active || !s.anchor) continue;
      const anchor = s.anchor;
      const f = U.clamp(s.t / s.life, 0, 1);
      const pop = Math.min(1, s.t / 0.12);
      const scale = 0.62 + 0.38 * (1 - Math.pow(1 - pop, 3));
      const alpha = f > 0.72 ? 1 - (f - 0.72) / 0.28 : 1;
      // Screen-space rise: the blob floats up 10px; the lane offset keeps
      // stacked hits from overlapping.
      const rise = -10 * f;
      const lane = (s.lane >= 0 && s.lane < SPLAT_LANES.length) ? s.lane : ((s.stack | 0) % SPLAT_LANES.length);
      const lo = SPLAT_LANES[lane] || SPLAT_LANES[0];
      const ax = anchor.x;
      const s3d = !!(RS.Scene3D && RS.Scene3D.ready);

      // Anchor the splat above the actor. In 3D mode the anchor is projected
      // from the camera at the actor's head height; the blob itself stays a
      // fixed readable screen size.
      let sx, sy;
      let ayScreen = 0;
      if (s3d) {
        if (anchor instanceof Enemy) {
          const sp = RS.Scene3D.enemyScreen(anchor);
          if (!sp.ok) continue;
          // Torso height: midway between the projected head and feet, so the
          // splat never covers the health plate, elite affix pills or names.
          let torsoY = sp.headY + 24 * (anchor.scale || 1);
          const feetSp = RS.Scene3D.screenAt ? RS.Scene3D.screenAt(anchor.x, anchor.y, 0) : null;
          if (feetSp && feetSp.ok && feetSp.y > sp.headY) torsoY = sp.headY + (feetSp.y - sp.headY) * 0.5;
          sx = sp.x + lo[0];
          sy = torsoY - 8 + lo[1] + rise;
        } else if (anchor instanceof RS.Player) {
          const sp = RS.Scene3D.playerScreen(anchor);
          if (!sp.ok) continue;
          // Float the player's splat clear above the wizard's hat.
          sx = sp.x + lo[0];
          sy = sp.headY - 20 + lo[1] + rise;
        } else {
          const sp = RS.Scene3D.screenAt(anchor.x, anchor.y, (anchor.r || 15) * 0.6 + 8 + 26);
          if (!sp.ok) continue;
          sx = sp.x + lo[0];
          sy = sp.y + lo[1] + rise;
        }
      } else {
        // 2D fallback: vertical offset from the actor's feet in screen px.
        if (anchor instanceof Enemy) {
          const st = enemyArtStyle(anchor);
          const es = anchor.scale || 1;
          // Place the splat above the enemy's health bar so the two never overlap.
          const artTopScreen = st ? st.cellH * st.scale * es * z : (anchor.r || 15) * es * 1.55 * z;
          ayScreen = -artTopScreen - 34 + lo[1] + rise;
        } else if (anchor instanceof RS.Player) {
          // Float the player's splat clear above the wizard's hat so it
          // never covers the wizard.
          ayScreen = -205 * 0.72 * z - 15.5 - 6 + lo[1] + rise;
        } else {
          ayScreen = -((anchor.r || 15) * 0.6 + 8) * z - 10 + lo[1] + rise;
        }
        sx = ox + ax * z + lo[0];
        sy = oy + anchor.y * z + ayScreen;
      }

      // Offscreen anchors are culled before clamping so an offscreen enemy's
      // hitsplat never sticks onto a screen corner (e.g. the MOVE joystick).
      if (sx < -24 || sx > W + 24 || sy < -24 || sy > H + 24) continue;

      // Keep the splat clear of the viewport edges and HUD panels: nudge it
      // below panels sitting above it (like the elite target bar) and above
      // panels below it, then clamp inside the safe play area.
      let tx = U.clamp(sx, minX, maxX);
      let ty = U.clamp(sy, minY, maxY);
      const hit = half + pad;
      for (let pass = 0; pass < 4; pass++) {
        let moved = false;
        for (let k = 0; k < obsN; k++) {
          const o = obs[k];
          if (tx + hit > o.l && tx - hit < o.r && ty + hit > o.t && ty - hit < o.b) {
            const above = o.t - hit;
            const below = o.b + hit;
            const dAbove = Math.abs(ty - above);
            const dBelow = Math.abs(ty - below);
            let ny = ty;
            const canBelow = below >= minY && below <= maxY;
            const canAbove = above >= minY && above <= maxY;
            if (canBelow && (!canAbove || dBelow <= dAbove)) ny = below;
            else if (canAbove) ny = above;
            if (ny !== ty) { ty = ny; moved = true; }
          }
        }
        ty = U.clamp(ty, minY, maxY);
        if (!moved) break;
      }
      // Total screen-px offset from the anchor's screen position. sx/sy already
      // include the lane offset, so measuring from the bare anchor position
      // keeps opposite lanes (±38px) separated in the 2D fallback too.
      const dxScreen = tx - (ox + ax * z);
      const dyScreen = ty - (oy + anchor.y * z);
      // Record the drawn splat's screen rect so DOM overlays (XP popups) can
      // avoid landing on top of combat damage numbers.
      this._splatRects.push({ l: tx - 23, t: ty - 23, r: tx + 23, b: ty + 23 });

      ctx.save();
      ctx.globalAlpha = alpha;
      if (s3d) {
        // 3D: the blob is drawn in screen pixels at the projected anchor.
        ctx.translate(tx, ty);
        ctx.scale(scale, scale);
      } else {
        ctx.translate(ax, anchor.y);
        ctx.scale(cs, cs);          // drawing units below are screen px
        ctx.translate(dxScreen, dyScreen);
        ctx.scale(scale, scale);
      }

      // OSRS-style 4-lobed splat blob. Critical hits use a larger 8-point starburst.
      const isCritStar = !!s.crit && s.kind !== 'miss';
      const R = isCritStar ? 19 : 15.5;
      const drawBlob = function (radius, ox, oy) {
        ctx.beginPath();
        for (let k = 0; k <= 24; k++) {
          const a = (k / 24) * TAU;
          const rr = radius * (0.9 + 0.13 * Math.cos(a * 4));
          const x = ox + Math.cos(a) * rr, y = oy + Math.sin(a) * rr;
          if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
      };
      const drawStar = function (radius, ox, oy) {
        ctx.beginPath();
        for (let k = 0; k < 16; k++) {
          const a = -Math.PI / 2 + (k / 16) * TAU + s.seed * 0.15;
          const rr = (k % 2 === 0) ? radius : radius * 0.62;
          const x = ox + Math.cos(a) * rr, y = oy + Math.sin(a) * rr;
          if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
      };
      const drawShape = isCritStar ? drawStar : drawBlob;

      // drop shadow / outline
      ctx.fillStyle = 'rgba(12,6,2,0.6)';
      drawShape(R + 2.2, 0, 2.2); ctx.fill();
      const fill = s.kind === 'miss' ? '#3f63d2' : (s.crit ? '#e0702c' : '#c9342c');
      const hi = s.kind === 'miss' ? '#6a8cff' : (s.crit ? '#ffa14d' : '#ff6a5f');
      ctx.fillStyle = fill;
      drawShape(R, 0, 0); ctx.fill();
      ctx.strokeStyle = isCritStar ? '#ffe066' : '#2a1004';
      ctx.lineWidth = isCritStar ? 2.8 : 2.4;
      ctx.stroke();
      // inner flat highlight (top-left lobe)
      ctx.save();
      ctx.beginPath();
      drawShape(R - 3, 0, 0);
      ctx.clip();
      ctx.fillStyle = hi;
      ctx.globalAlpha *= 0.35;
      ctx.beginPath();
      ctx.ellipse(-R * 0.28, -R * 0.32, R * 0.75, R * 0.42, -0.5, 0, TAU);
      ctx.fill();
      ctx.restore();

      // number
      ctx.font = (isCritStar ? '900 19px' : ('800 ' + (s.kind === 'miss' ? '15px' : '16px'))) + ' ui-monospace, "SF Mono", Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = 'rgba(20,8,4,0.85)';
      ctx.strokeText(s.text, 0, 1);
      ctx.fillStyle = '#fff6e8';
      ctx.fillText(s.text, 0, 1);

      ctx.restore();
    }
  };

  // Screen-space rects of the hitsplats drawn on the last frame. Used by DOM
  // feedback (XP popups) to stay clear of active combat damage numbers.
  Combat.prototype.getSplatRects = function () {
    return this._splatRects || [];
  };

  // Nearest non-boss camp that a disturbance at (x,y) belongs to. Camps are
  // spaced far apart, so at most one camp owns any given spot on the map.
  Combat.prototype.campAt = function (x, y) {
    let best = null, bestD = Infinity;
    for (let i = 0; i < this.camps.length; i++) {
      const camp = this.camps[i];
      if (camp.isBoss) continue;
      const d = Math.hypot(camp.x - x, camp.y - y);
      if (d <= camp.leash && d < bestD) { best = camp; bestD = d; }
    }
    return best;
  };

  Combat.prototype.makeNoise = function (x, y, radius) {
    // Noise wakes only the camp it belongs to, and only that camp's members
    // within earshot. Neighbouring camps stay asleep, so one fight never
    // snowballs into a map-wide swarm.
    const camp = this.campAt(x, y);
    const list = this.enemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e.alive || e.isRivalRaider) continue;
      if (camp) {
        if (e.camp !== camp) continue;
      } else if (e.camp) {
        continue;
      }
      const d = Math.hypot(e.x - x, e.y - y);
      if (d > radius) continue;
      if (e.state === 'combat') {
        if (e.alertT < e.def.loseTime * 0.5) e.alertT = e.def.loseTime * 0.5;
        if (!e.sees(this.player, this.world)) {
          e.lastSeenX = x; e.lastSeenY = y;
        }
      } else if (e.state === 'returning') {
        e.state = 'combat';
        e.alertT = e.def.loseTime;
        e.lastSeenX = x;
        e.lastSeenY = y;
        e.attackCd = Math.max(e.attackCd, 0.3 + Math.random() * 0.3);
      } else {
        e.alert(this, x, y);
      }
    }
    if (RS.Raiders && RS.Raiders.onNoise) RS.Raiders.onNoise(x, y, radius, 'combat');
  };

  // Gathering noise draws nearby monsters within earshot (across camp edges),
  // making mining/woodcutting/fishing/herblore a real risk/reward choice mid-raid.
  Combat.prototype.makeGatherNoise = function (x, y, radius) {
    const r = Math.max(0, radius || 0);
    if (r <= 0) return 0;
    const list = this.enemies;
    let newlyAlerted = 0;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e.alive || e.isRivalRaider) continue;
      const d = Math.hypot(e.x - x, e.y - y);
      if (d > r) continue;
      if (e.state === 'combat') {
        if (e.alertT < e.def.loseTime * 0.5) e.alertT = e.def.loseTime * 0.5;
        if (!e.sees(this.player, this.world)) { e.lastSeenX = x; e.lastSeenY = y; }
      } else if (e.state === 'returning') {
        e.state = 'combat';
        e.alertT = e.def.loseTime;
        e.lastSeenX = x;
        e.lastSeenY = y;
        e.attackCd = Math.max(e.attackCd, 0.35 + Math.random() * 0.35);
        newlyAlerted++;
      } else {
        e.alert(this, x, y);
        newlyAlerted++;
      }
    }
    if (RS.Raiders && RS.Raiders.onNoise) RS.Raiders.onNoise(x, y, r, 'gather');
    return newlyAlerted;
  };

  // Per-frame camp upkeep: mark a camp cleared once every member is down,
  // arm its late-raid respawn timer, and bring it back when the timer has
  // elapsed while the camp is far from the player (so foes never pop in
  // near the player out of nowhere).
  Combat.prototype.updateCamps = function (dt) {
    const dur = this.raid && this.raid.duration ? this.raid.duration : CFG.raidDuration;
    for (let i = 0; i < this.camps.length; i++) {
      const camp = this.camps[i];
      if (camp.isBoss || camp.noRespawn) continue;
      if (!camp.cleared) {
        let alive = 0;
        for (let j = 0; j < camp.members.length; j++) if (camp.members[j].alive) alive++;
        if (alive === 0 && camp.spawnPlan.length > 0) {
          camp.cleared = true;
          camp.respawnAt = Math.max(this.time + camp.respawnDelay, dur * camp.minRespawnFrac);
        }
        continue;
      }
      if (camp.respawned > 0 || this.time < camp.respawnAt) continue;
      // Only return while the camp clearing is completely off-screen, so
      // respawned foes never pop in where the player can see them.
      if (this._campOnScreen(camp)) continue;
      this._respawnCamp(camp);
    }
  };

  // True while any part of the camp clearing (its centre plus radius, padded)
  // sits inside the current camera viewport.
  Combat.prototype._campOnScreen = function (camp) {
    const cam = this.camera;
    const zoom = (cam && cam.zoom) ? cam.zoom : 1;
    const cx = cam ? cam.x : this.player.x;
    const cy = cam ? cam.y : this.player.y;
    const vw = (window.innerWidth || 1280) / zoom;
    const vh = (window.innerHeight || 720) / zoom;
    const pad = (camp.radius || 190) + 60;
    return Math.abs(camp.x - cx) <= vw / 2 + pad && Math.abs(camp.y - cy) <= vh / 2 + pad;
  };

  Combat.prototype._respawnCamp = function (camp) {
    camp.cleared = false;
    camp.respawnAt = 0;
    camp.respawned++;
    camp.members = [];
    const plan = camp.spawnPlan;
    const rng = this.campRng || this.rng;
    const biome = this.world?.continentProfile ? this.world.biomeAt(camp.x,camp.y) : (RS.Biomes && RS.Biomes.at) ? RS.Biomes.at(camp.x, camp.y) : null;
    const biomeId = biome ? biome.id : 'isle';
    const isNight = !!(RS.WorldLife && RS.WorldLife.isNight && RS.WorldLife.isNight());
    for (let i = 0; i < plan.length; i++) {
      const p = plan[i];
      let kind = p.type;
      if (p.rank !== 'boss' && RS.WorldLife && RS.WorldLife.pickWeatherEnemySwap) {
        kind = RS.WorldLife.pickWeatherEnemySwap(kind, biomeId, rng);
      }
      const en = new Enemy(kind, p.x, p.y, rng, this.world, camp.zone, camp.tier, camp);
      if (p.rank === 'boss') en.promote('boss', null);
      else if (p.rank === 'champion') en.promote('champion', p.affix || null);
      else if (p.rank === 'elite' || (isNight && rng() < 0.22)) en.promote('elite', null);
      camp.members.push(en);
      this.enemies.push(en);
    }
  };

  Combat.prototype.spawnSpecialEnemy = function (kind, x, y, opts) {
    opts = opts || {};
    const rng = this.rng || Math.random;
    const en = new Enemy(kind, x, y, rng, this.world, null, null, null);
    if (opts.rank === 'boss') en.promote('boss', null);
    else if (opts.rank === 'champion') en.promote('champion', null);
    else if (opts.rank === 'elite') en.promote('elite', null);
    if (opts.hpMul) { en.maxHp = Math.round(en.maxHp * opts.hpMul); en.hp = en.maxHp; }
    if (opts.dmgMul) en.dmgMul = (en.dmgMul || 1) * opts.dmgMul;
    if (opts.speedMul) en.speedMul = opts.speedMul;
    if (opts.lootTier) en.lootTier = opts.lootTier;
    if (opts.isWorldBoss) en.isWorldBoss = true;
    if (opts.isRareSpawn) en.isRareSpawn = true;
    if (opts.rareKind) en.rareKind = opts.rareKind;
    if (opts.fleePlayer) en.fleePlayer = true;
    if (opts.name) { en.customName = opts.name; en.displayName = function () { return opts.name; }; }
    this.enemies.push(en);
    return en;
  };

  Combat.prototype._notifyAlert = function (e) {
    if (this.alertCd <= 0) {
      this.alertCd = 0.5;
      RS.Audio.alert(e.kind);
      RS.Render.spawnFloat('!', e.x, e.y - e.r - 14, '#ff6b5a', 17);
      RS.Render.spawnShockwave(e.x, e.y, 38);
    }
    this.onAlert(e);
  };

  // Spell families that use the art-pack fireball / lightning effects.
  const FIRE_SPELLS = { firebolt: 1, firestorm: 1, cinderburst: 1 };
  const LIGHTNING_SPELLS = { chainlightning: 1, thunderbolt: 1, tempestbolt: 1, stormarrow: 1 };
  function isFireSpell(spell) { return !!FIRE_SPELLS[spell]; }
  function isLightningSpell(spell) { return !!LIGHTNING_SPELLS[spell]; }

  Combat.prototype.spawnFireImpact = function (x, y, scale, life) {
    this.fx.push({ type: 'fireImpact', x: x, y: y, scale: scale || 0.95, t: 0, life: life || 0.36 });
    const s = scale || 0.95;
    burst3D(x, y, {
      color: '#ffb056', count: 18, speed: 230 * Math.min(1.6, s), spread: 28,
      flashColor: '#ffb056', flashIntensity: 1.8 * s, flashDist: 820, flashLife: 0.2, flashHeight: 40
    });
  };

  Combat.prototype.spawnLightningStrike = function (x, y, scale, life) {
    this.fx.push({ type: 'lightningStrike', x: x, y: y + 4, scale: scale || 0.5, t: 0, life: life || 0.38 });
    const s = scale || 0.5;
    burst3D(x, y, {
      color: '#ffe66a', count: 14, speed: 250, spread: 22, up: 170,
      flashColor: '#ffe66a', flashIntensity: 2.4 * s + 0.6, flashDist: 900, flashLife: 0.18, flashHeight: 56
    });
  };

  Combat.prototype.spawnProjectile = function (owner, x, y, ang, speed, damage, r, life, color, knock, pierce, kind, spell, accuracy) {
    let b = null;
    for (let k = 0; k < this.maxProjectiles; k++) {
      this.pcur = (this.pcur + 1) % this.maxProjectiles;
      const cand = this.projectiles[this.pcur];
      if (!cand.active) { b = cand; break; }
    }
    if (!b) return null;
    b.active = true;
    b.owner = owner;
    b.x = x; b.y = y; b.px = x; b.py = y;
    b.vx = Math.cos(ang) * speed;
    b.vy = Math.sin(ang) * speed;
    b.ang = ang;
    b.t = 0;
    b.life = life;
    b.damage = damage;
    b.r = r;
    b.color = color;
    b.knock = knock || 0;
    b.pierce = pierce || 0;
    b.kind = kind || '';
    b.spell = spell || '';
    b.accuracy = (typeof accuracy === 'number') ? accuracy : 1;
    b.aimed = false;            // roadmap #22: recycled bolts never inherit aim
    b.hushed = null;            // 35verdant: recycled bolts never inherit a hush credit
    // Piercing distinct-hit identities: every target this bolt has already
    // contacted, reset on each spawn so pooled reuse never inherits them.
    if (!Array.isArray(b._hitTargets)) b._hitTargets = [];
    b._hitTargets.length = 0;
    b._srcEnemy = null;
    return b;
  };

  // Shared damage application for melee, abilities and projectile hits.
  // 35verdant-hushed-hunter — eligibility gate for the one-shot hush credit.
  // Only a genuinely unaware, ordinary, ward-free patrol victim qualifies;
  // ward/boss/elite/champion/superunique/rare/rival and sighted/awake/
  // returning contacts all keep the exact native path.
  Combat.prototype._hushedShotQualifies = function (en) {
    if (!en || !en.alive) return false;
    if (en.state !== 'patrol') return false;
    if (en.sees(this.player, this.world)) return false;
    if (en.shieldHp > 0) return false;                        // ward
    if (en.def.boss || en.rank === 'boss') return false;
    if (en.rank === 'elite' || en.rank === 'champion') return false;
    if (en.rareKind || en.affix) return false;                // superunique/rare
    if (en.isRivalRaider) return false;
    return true;
  };

  // 35verdant-hushed-hunter — resolve one player-projectile contact. The hush
  // marker is a one-shot identity bound to the exact bolt, the world it was
  // launched in and the Hunter Bow worn at launch; any hit contact consumes
  // it (pool reuse clears it in spawnProjectile, gear swap breaks the weapon
  // identity check). Only a genuine positive hit on a surviving qualifying
  // victim omits that one camp shout; lethal/soaked contact replays the
  // original native camp shout.
  Combat.prototype._applyProjectileDamage = function (b, en, ang, skillId, hx, hy) {
    const token = b.hushed;
    b.hushed = null;
    if (!token || token.world !== this.world || token.weapon !== this.player.weapon ||
        !wearsWeapon(this.player, token.weaponId) || token.revision !== this.player.weaponRevision) {
      return this._applyDamage(en, b.damage, ang, skillId, hx, hy);
    }
    const quiet = this._hushedShotQualifies(en);
    if (quiet) en._hushedCampSkip = true;   // consumed exactly once by Enemy.alert
    const killed = this._applyDamage(en, b.damage, ang, skillId, hx, hy);
    if (quiet) {
      en._hushedCampSkip = false;           // safety: never leave a stale credit
      if (!killed && en.alive && en.lastHitDamage > 0) {
        // Genuine positive surviving hit: the single camp shout is omitted.
        // The authored cue text renders only here — never on launch, never
        // on a near miss. The omitted shout becomes a one-time camp debt,
        // paid by the next genuine hit on this foe (no permanent stealth).
        en._hushedCampDebt = true;
        RS.Render.spawnFloat('HUSHED SHOT', en.x, en.y - en.r - 18, '#b8d48a', 13);
      } else if (en.camp) {
        // Lethal (or otherwise non-positive) contact keeps the native shout.
        en.camp.alert(this, en, this.player.x, this.player.y);
      }
    }
    return killed;
  };

  Combat.prototype._applyDamage = function (en, dmg, ang, skillId, hx, hy, silent) {
    if (!en || !en.alive) return false;
    const p = this.player;
    const gs = (p && p.gearStats) || {};
    // Crystal Shrine's Wrath buff boosts all player damage by 25%; worn gear
    // adds its skill damage bonus on top.
    // Diary style perks key off the true cast style (ability skillId),
    // not the held weapon's kind.
    let mul = p && p.damageMul ? p.damageMul(skillId) : 1;
    if (skillId === 'melee') mul *= 1 + Math.min(0.8, gs.meleeDamageMul || 0);
    else if (skillId === 'magic') mul *= 1 + Math.min(0.8, gs.magicDamageMul || 0);
    else if (skillId === 'ranged') mul *= 1 + Math.min(0.8, gs.rangedDamageMul || 0);
    dmg = dmg * mul;
    // Roll critical hits from worn gear: +50% base crit damage plus the
    // gear's crit-damage bonus. Style-typed mastery crit (melee/ranged) is
    // credited only to the combat style it is advertised for; generic gear
    // crit applies everywhere. Earned biome diary perks (e.g. Ruined Haven's
    // +5% Critical Chance) are generic and also apply to every style. The
    // existing 0.75 / 2.0 caps still apply to the sums; with no gear crit,
    // no typed crit and no earned diary perk the chance stays 0 (no crit).
    const typedCritChance = skillId === 'melee' ? (gs.meleeCritChance || 0)
      : (skillId === 'ranged' ? (gs.rangedCritChance || 0) : 0);
    const diaryCritChance = (RS.Collection && RS.Collection.getDiaryPerks)
      ? ((RS.Collection.getDiaryPerks() || {}).critBonus || 0) : 0;
    const critChance = Math.min(0.75, (gs.critChance || 0) + typedCritChance + diaryCritChance);
    const crit = critChance > 0 && this.rng() < critChance;
    const typedCritMult = skillId === 'melee' ? (gs.meleeCritMult || 0) : 0;
    if (crit) dmg = dmg * (1.5 + Math.min(2.0, (gs.critMult || 0) + typedCritMult));
    dmg = Math.round(dmg);
    // 35storm — Crosswind Guard: while the bound storm relic guardian winds
    // up its fixed opening, frontal hits are deflected by the ward BEFORE any
    // absorb/HP/shield/XP/credit path runs — zero damage, zero marker, zero
    // regeneration reset. Side/rear hits and everything after the windup keep
    // ordinary semantics.
    if (en.rareKind === 'pact_guardian' && RS.WorldLife && RS.WorldLife.getSirenCrosswindGuard) {
      const cwg = RS.WorldLife.getSirenCrosswindGuard(en);
      if (cwg && p) {
        const toAtk = Math.atan2(p.y - en.y, p.x - en.x);
        const off = Math.atan2(Math.sin(toAtk - cwg.yaw), Math.cos(toAtk - cwg.yaw));
        if (Math.abs(off) < cwg.halfAngle) {
          if (!silent && RS.Audio && RS.Audio.hitArmor) RS.Audio.hitArmor();
          this.spawnSplat(en, '0', 'miss', false);
          return false;
        }
      }
    }
    let killed = en.hit(dmg, ang, this, hx, hy);
    const dealt = (en.lastHitDamage != null) ? Math.max(0, en.lastHitDamage) : Math.max(0, dmg);
    this.setTarget(en);
    if (dealt <= 0) {
      // Shielded enemy soaked the entire hit: blue 0 splat and no damage XP.
      this.spawnSplat(en, '0', 'miss', false);
      if (!silent && RS.Audio && RS.Audio.hitArmor) RS.Audio.hitArmor();
      return false;
    }
    this.raid.damageDealt += dealt;
    if (RS.Sockets && RS.Sockets.onPlayerHit) {
      if (RS.Sockets.onPlayerHit(this, en, dealt, ang, hx, hy)) killed = true;
    }
    if (RS.Skills) {
      const tn = RS.Skills.TUNING;
      const tier = en.lootTier || 1;
      const base = dealt * tn.damageXp + (killed ? tn.killXpPerTier * tier : 0);
      const stance = (RS.Save && RS.Save.getCombatStance) ? RS.Save.getCombatStance() : 'balanced';
      const killDefBonus = killed ? tn.killXpPerTier * tier * 0.5 : 0;
      if (skillId === 'melee') {
        if (stance === 'defence') {
          RS.Skills.addXp('attack', base * 0.25);
          RS.Skills.addXp('strength', base * 0.25);
          RS.Skills.addXp('defence', base * 0.90 + killDefBonus);
        } else if (stance === 'attack') {
          RS.Skills.addXp('attack', base * 0.85);
          RS.Skills.addXp('strength', base * 0.55);
          if (killDefBonus) RS.Skills.addXp('defence', killDefBonus * 0.5);
        } else {
          RS.Skills.addXp('attack', base * 0.48);
          RS.Skills.addXp('strength', base * 0.48);
          RS.Skills.addXp('defence', base * 0.42 + killDefBonus * 0.5);
        }
        RS.Skills.addXp('hitpoints', base * 0.35);
      } else if (skillId === 'magic') {
        if (stance === 'defence') {
          RS.Skills.addXp('magic', base * 0.35);
          RS.Skills.addXp('defence', base * 0.90 + killDefBonus);
        } else if (stance === 'attack') {
          RS.Skills.addXp('magic', base * 1.05);
          if (killDefBonus) RS.Skills.addXp('defence', killDefBonus * 0.5);
        } else {
          RS.Skills.addXp('magic', base * 0.68);
          RS.Skills.addXp('defence', base * 0.42 + killDefBonus * 0.5);
        }
        RS.Skills.addXp('hitpoints', base * 0.35);
      } else if (skillId === 'ranged') {
        if (stance === 'defence') {
          RS.Skills.addXp('ranged', base * 0.35);
          RS.Skills.addXp('defence', base * 0.90 + killDefBonus);
        } else if (stance === 'attack') {
          RS.Skills.addXp('ranged', base * 1.05);
          if (killDefBonus) RS.Skills.addXp('defence', killDefBonus * 0.5);
        } else {
          RS.Skills.addXp('ranged', base * 0.68);
          RS.Skills.addXp('defence', base * 0.42 + killDefBonus * 0.5);
        }
        RS.Skills.addXp('hitpoints', base * 0.35);
      } else {
        RS.Skills.addXp(skillId, base);
      }
    }
    RS.Render.registerHit(killed);
    this.spawnSplat(en, String(Math.round(dealt)), 'hit', crit);
    if (!killed && !silent) {
      RS.Audio.hit();
      if (RS.Juice && RS.Juice.onHit) RS.Juice.onHit({ crit: crit, kind: skillId === 'magic' ? 'magic' : (skillId === 'ranged' ? 'ranged' : 'melee') });
    }
    if (RS.Followers && RS.Followers.onPlayerDamage) RS.Followers.onPlayerDamage(en, dealt, killed);
    return killed;
  };

  Combat.prototype.castPlayerAttack = function () {
    const p = this.player;
    const w = p.weapon;
    const def = w.def;
    const gs = p.gearStats || {};
    const mstats = RS.Skills ? RS.Skills.magicStats() : { spreadMul: 1, damageMul: 1 };
    const rstats = RS.Skills ? RS.Skills.rangedStats() : { damageMul: 1, spreadMul: 1, accuracy: 0.85 };
    const accMul = def.kind === 'magic' ? mstats.spreadMul : rstats.spreadMul;
    const dmgMul = (def.kind === 'ranged' ? rstats.damageMul : (mstats.damageMul || 1)) * (RS.Enchanting ? RS.Enchanting.weaponDamageMul(def.id) : 1);
    const gearAcc = def.kind === 'ranged' ? (gs.rangedAccuracy || 0) : (gs.magicAccuracy || 0);
    const accuracy = Math.min(0.98, (def.kind === 'ranged' ? (rstats.accuracy || 0.85)
      : Math.min(0.96, 0.86 + (1 - (mstats.spreadMul || 1)) * 0.24)) + gearAcc);
    // Roadmap #22: a fully charged stationary stance makes the next bow shot
    // deliberate — 75% tighter angle, +0.06 effective accuracy, same damage,
    // same mana cost. The window is spent on release and never repeats while
    // the trigger stays held.
    const aimedShot = def.kind === 'ranged' && this._aimReady();
    // 35verdant-hushed-hunter: only a genuinely aimed, fully paid, native
    // Hunter's Bow shot carries the one-shot hush credit to its bolts.
    const hushedBow = aimedShot && isHushedHunterBowDef(def) &&
      wearsWeapon(p, def.id);
    const spread = ((def.spread || 0) + (p.moving ? (def.moveSpread || 0) : 0)) * accMul
      * (aimedShot ? AIM_SPREAD_MUL : 1);
    const bolts = def.bolts || 1;
    const aim = p.angle;
    const perp = aim + Math.PI / 2;
    const side = def.kind === 'ranged' ? BOW_SIDE : 6;
    const mx = p.x + Math.cos(aim) * MUZZLE_REACH + Math.cos(perp) * side;
    const my = p.y + Math.sin(aim) * MUZZLE_REACH + Math.sin(perp) * side;
    for (let i = 0; i < bolts; i++) {
      const boltAngle = aim + (this.rng() - 0.5) * 2 * spread;
      const bolt = this.spawnProjectile(0, mx, my, boltAngle, def.speed * (0.9 + this.rng() * 0.2), def.damage * dmgMul, def.boltR, def.range / def.speed, def.glow, (def.knock || 0) / bolts, def.pierce || 0, def.kind, def.spell, aimedShot ? Math.min(0.98, accuracy + AIM_ACC_BONUS) : accuracy);
      // Bolts spawn 44px ahead of the player, so an enemy standing closer than
      // that sits behind the spawn point and the forward flight never touches it.
      if (bolt) {
        bolt.aimed = aimedShot;
        if (hushedBow) bolt.hushed = { world: this.world, weapon: w, weaponId: def.id, revision: p.weaponRevision };
        this._hitEnemiesBeforeMuzzle(bolt, p.x, p.y, mx, my);
      }
    }
    p.mana = Math.max(0, p.mana - def.manaCost * p.manaCostMul());
    if (p.playAnim) p.playAnim('cast', 0.44);
    w.shotsFired += 1;
    if (aimedShot) {
      this.aimT = 0; // deliberate shot spent: the stance re-charges from stillness
      RS.Render.spawnFloat('AIMED SHOT!', p.x, p.y - 40, '#a9e5a0', 12);
    }
    const speedMul = 1 + Math.min(0.5, def.kind === 'ranged' ? (gs.rangedSpeedMul || 0) : (gs.magicSpeedMul || 0));
    w.cooldown = 1 / (def.fireRate * speedMul);
    w.kick = def.kick;
    w.flash = 1;
    const power = def.kick || 1;
    const mScale = 0.75 + Math.min(0.5, power * 0.12) + (bolts > 1 ? 0.1 : 0);
    RS.Render.spawnCastFlash(mx, my, aim, mScale, def.kind === 'magic' ? 2 : 0);
    // 3D muzzle burst + brief coloured light at the cast hand.
    const castCol = def.glow || '#ffd166';
    burst3D(mx, my, {
      color: castCol, count: def.kind === 'magic' ? 7 : 4, speed: 150, spread: 14, height: 38, up: 70,
      flashColor: castCol, flashIntensity: 0.8, flashDist: 520, flashLife: 0.12, flashHeight: 40
    });
    if (this.camera) {
      this.camera.addShake(0.04 + Math.min(0.24, power * 0.055));
      const kickAmt = 0.9 + power * 1.05;
      this.camera.kick(-Math.cos(aim) * kickAmt, -Math.sin(aim) * kickAmt);
    }
    RS.Audio.cast(def);
    if (def && def.kind === 'magic' && RS.Juice && RS.Juice.onSpellCast) RS.Juice.onSpellCast(def);
    // 35verdant-hushed-hunter: the charged aimed Hunter Bow shot launches
    // capped at 104 px; every other weapon/shot keeps its native noise.
    this.makeNoise(p.x, p.y, hushedBow ? Math.min(def.noise || 0, HUSHED_LAUNCH_NOISE) : (def.noise || 0));
    if (this.onAttack) this.onAttack('cast');
  };

  // Find the nearest intact barrel/crate that the segment from (ax,ay) to
  // (bx,by) touches. Returns { con, x, y, t } or null.
  Combat.prototype._findBreakableHit = function (ax, ay, bx, by, pr) {
    const list = this.world.breakables;
    if (!list || !list.length) return null;
    let best = null, bestT = Infinity;
    const dx = bx - ax, dy = by - ay;
    const segLen2 = dx * dx + dy * dy;
    const minx = Math.min(ax, bx), maxx = Math.max(ax, bx);
    const miny = Math.min(ay, by), maxy = Math.max(ay, by);
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.broken) continue;
      const rr = c.r + (pr || 0) * 0.5;
      if (c.x < minx - rr || c.x > maxx + rr || c.y < miny - rr || c.y > maxy + rr) continue;
      const fx = ax - c.x, fy = ay - c.y;
      let t;
      if (segLen2 < 1e-6) {
        if (fx * fx + fy * fy <= rr * rr) t = 0; else continue;
      } else {
        const bq = 2 * (fx * dx + fy * dy);
        const cq = fx * fx + fy * fy - rr * rr;
        const disc = bq * bq - 4 * segLen2 * cq;
        if (disc < 0) continue;
        const sq = Math.sqrt(disc);
        t = (-bq - sq) / (2 * segLen2);
        if (t < 0) t = 0;
        if (t > 1) continue;
      }
      if (t < bestT) {
        bestT = t;
        best = { con: c, x: ax + dx * t, y: ay + dy * t, t: t };
      }
    }
    return best;
  };

  // Smash a barrel or crate: debris burst, smoke, shake, audio, then hand off
  // to loot (which releases the collider, rolls the burst drop and grants XP).
  Combat.prototype._hitBreakable = function (c, ix, iy, ang) {
    if (!c || !c.breakable || c.broken) return;
    if (typeof this.onBreakable === 'function') {
      this.onBreakable(c, ix, iy, ang);
    }
    if (!c.broken) {
      c.broken = true;
      c.state = 'empty';
      c.popT = 0;
      if (c._collider) c._collider.disabled = true;
    }
    const dir = ang + Math.PI;
    RS.Render.spawnDebris(c.x, c.y, 10, dir, 2);
    RS.Render.spawnSparks(c.x, c.y, 8, '#ffcf8a');
    RS.Render.spawnShockwave(c.x, c.y, 26);
    RS.Render.spawnSmoke(c.x, c.y, ang, 30);
    RS.Render.spawnSmoke(c.x + 6, c.y - 4, ang + 1.2, 24);
    // 3D wood chunks + sparks flying out of the smashed barrel/crate.
    burst3D(c.x, c.y, {
      color: '#ffcf8a', count: 13, speed: 200, spread: 24,
      debris: 10, debrisColor: '#a8783c',
      flashColor: '#ffcf8a', flashIntensity: 0.9, flashDist: 620, flashLife: 0.18, flashHeight: 36
    });
    RS.Render.hitStop(0.05);
    RS.Audio.breakObject();
    if (this.camera) this.camera.addShake(0.28);
    RS.Render.spawnFloat('SMASHED', c.x, c.y - 34, '#ffd28a', 12);
  };

  // Smash any breakables close to a lightning arc segment.
  Combat.prototype._breakAlongSegment = function (ax, ay, bx, by, width) {
    const list = this.world.breakables;
    if (!list || !list.length) return;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.broken) continue;
      const rr = c.r + (width || 0);
      if (segCircleDist2(ax, ay, bx, by, c.x, c.y) <= rr * rr) {
        this._hitBreakable(c, c.x, c.y, Math.atan2(c.y - ay, c.x - ax));
      }
    }
  };

  Combat.prototype.performMelee = function () {
    const p = this.player;
    const w = p.weapon;
    const def = w.def;
    const gs = p.gearStats || {};
    const mstats = RS.Skills ? RS.Skills.meleeStats() : { damageMul: 1, swingMul: 1, accuracy: 0.85 };
    const aim = p.angle;
    const reach = def.reach || 96;
    const halfArc = def.arc || 0.75;
    const dmg = def.damage * mstats.damageMul * (RS.Enchanting ? RS.Enchanting.weaponDamageMul(def.id) : 1);
    const acc = Math.min(0.99, (mstats.accuracy || 0.85) + (gs.meleeAccuracy || 0));
    const fangFrostbreakReady = def.kind === 'melee' &&
      (def.base || def.id) === 'matriarch_fang' &&
      !(RS.Equipment && RS.Equipment.meetsReq && !RS.Equipment.meetsReq(def));
    let frostbreakUsed = false;
    if (p.playAnim) p.playAnim('melee', 0.44);
    w.cooldown = 1 / (def.fireRate * mstats.swingMul * (1 + Math.min(0.5, gs.meleeSpeedMul || 0)));
    w.kick = def.kick;
    w.flash = 1;
    w.shotsFired += 1;
    const list = this.enemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e.alive) continue;
      const dx = e.x - p.x, dy = e.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > reach + e.r) continue;
      const angTo = Math.atan2(dy, dx);
      if (Math.abs(U.angleDiff(aim, angTo)) > halfArc + Math.atan2(e.r, Math.max(d, 1))) continue;
      if (worldSegBlocked(this.world, p.x, p.y, e.x, e.y)) continue;
      const rollAcc = (RS.Accuracy && RS.Accuracy.playerHitChance)
        ? RS.Accuracy.playerHitChance(p, e)
        : acc;
      if (this.rng() > rollAcc) {
        this.spawnSplat(e, '0', 'miss');
        this.setTarget(e);
        continue;
      }
      const hpBefore = e.hp;
      this._applyDamage(e, dmg, angTo, 'melee', e.x, e.y, true);
      // 32adventure-fangblade-frostbreak: Matriarch's Fangblade FROSTBREAK.
      // A true positive melee HP hit from the exact boss-earned catalog blade
      // (paid socketed variants keep .base, Attack req genuinely earned) against
      // an ordinary nonboss/superunique/world-boss foe that is still winding up
      // and genuinely frost-slowed consumes that slow, cancels the one pending
      // strike via native cancelWindup and imposes the fair existing >= 0.8s
      // recovery, with one visible cue. Shared six-second Combat cooldown
      // survives native gear swaps; at most one proc per swing, never per
      // target repeat, and no extra damage/XP/loot.
      if (fangFrostbreakReady && !frostbreakUsed && e.hp < hpBefore && e.alive &&
          e.windup >= 0 && (e.slowT || 0) > 0 &&
          !(e.def && e.def.boss) && e.rank !== 'boss' && !e.isWorldBoss && !e.isSuperunique &&
          !(this._fangFrostbreakT > 0) && typeof e.cancelWindup === 'function') {
        frostbreakUsed = true;
        this._fangFrostbreakT = 6.0;
        e.slowT = 0;
        e.cancelWindup();
        e.attackCd = Math.max(e.attackCd || 0, 0.8);
        if (RS.Render) {
          RS.Render.spawnFloat('FANGBLADE FROSTBREAK', e.x, e.y - e.r - 44, '#9cc7ff', 13);
        }
      }
    }
    // Smash barrels and crates caught in the swing arc.
    const breakables = this.world.breakables;
    if (breakables && breakables.length) {
      for (let i = 0; i < breakables.length; i++) {
        const c = breakables[i];
        if (c.broken) continue;
        const dx = c.x - p.x, dy = c.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d > reach + c.r) continue;
        const angTo = Math.atan2(dy, dx);
        if (Math.abs(U.angleDiff(aim, angTo)) > halfArc + Math.atan2(c.r, Math.max(d, 1))) continue;
        if (worldSegBlocked(this.world, p.x, p.y, c.x, c.y, true)) continue;
        this._hitBreakable(c, c.x, c.y, angTo);
      }
    }
    this.fx.push({ type: 'slash', x: p.x, y: p.y, ang: aim, arc: halfArc, reach: reach, color: def.glow || '#e6dfd2', t: 0, life: 0.22 });
    RS.Audio.cast(def);
    if (this.camera) {
      const k = 0.8 + (def.kick || 0) * 0.7;
      this.camera.addShake(0.07 + (def.kick || 0) * 0.05);
      this.camera.kick(-Math.cos(aim) * k, -Math.sin(aim) * k);
    }
    this.makeNoise(p.x, p.y, def.noise || 0);
    if (this.onAttack) this.onAttack('melee');
  };

  // Follow the unspread bow heading, not the HUD's last-hit target. Free
  // aim needs a clear muzzle. With a foe in line, check cover only up to
  // first contact so a wall behind that foe cannot spoil the shot.
  Combat.prototype._clearBowAim = function (def) {
    const p = this.player;
    const dx = Math.cos(p.angle), dy = Math.sin(p.angle);
    const mx = p.x + dx * MUZZLE_REACH - dy * BOW_SIDE;
    const my = p.y + dy * MUZZLE_REACH + dx * BOW_SIDE;
    const ex = mx + dx * def.range, ey = my + dy * def.range;
    let first = Infinity, closeBlocked = false;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.alive || e.removed) continue;
      const r = e.r + def.boltR;
      if (segCircleDist2(p.x, p.y, mx, my, e.x, e.y) <= r * r) {
        if (losClear(this.world, p.x, p.y, e.x, e.y)) return true;
        closeBlocked = true;
        continue;
      }
      if (segCircleDist2(mx, my, ex, ey, e.x, e.y) <= r * r) {
        first = Math.min(first, segEntryT(mx, my, ex, ey, e.x, e.y, r));
      }
    }
    return !closeBlocked && losClear(this.world, p.x, p.y, mx, my) &&
      (first === Infinity || losClear(this.world, mx, my, mx + (ex - mx) * first, my + (ey - my) * first));
  };

  // Roadmap #22 — deliberate aimed shot risk window. Standing still with a
  // bow charges a steady aim; any movement (or holding a non-ranged weapon)
  // breaks the stance and resets it. Only a fully charged window fires an
  // aimed shot, and spending it returns the ranger to zero. The charge is
  // capped so a long pause cannot bank more than one deliberate shot.
  Combat.prototype._updateAimWindow = function (dt, def) {
    const p = this.player;
    // The walk animation ignores slow movement and knockback.
    const moved = p.x !== this.aimX || p.y !== this.aimY;
    this.aimX = p.x;
    this.aimY = p.y;
    if (!def || def.kind !== 'ranged' || moved || p.moving || !this._clearBowAim(def)) {
      this.aimT = 0;
      return;
    }
    const cur = (typeof this.aimT === 'number' && isFinite(this.aimT) && this.aimT > 0) ? this.aimT : 0;
    this.aimT = Math.min(AIM_READY_TIME, cur + Math.max(0, dt));
  };

  Combat.prototype._aimReady = function () {
    const t = this.aimT;
    return typeof t === 'number' && isFinite(t) && t >= AIM_READY_TIME - 1e-6;
  };

  Combat.prototype.updatePlayerWeapon = function (dt, input) {
    const p = this.player;
    const w = p.weapon;
    const def = w.def;
    if (!p.alive) return;
    if (this.lowManaCd > 0) this.lowManaCd -= dt;
    this._updateAimWindow(dt, def);
    const firing = input.wantFire();
    if (!firing) return;
    if (w.cooldown > 0) return;
    if (def.kind === 'melee') { this.performMelee(); return; }
    if (p.mana < def.manaCost * p.manaCostMul()) {
      RS.Audio.empty();
      if (this.lowManaCd <= 0) {
        RS.Render.spawnFloat('LOW MANA', p.x, p.y - 34, '#9fd0ff', 12);
        this.lowManaCd = 1.4;
      }
      w.cooldown = 0.25;
      return;
    }
    this.castPlayerAttack();
  };

  // ------------------------------------------------------------ abilities
  Combat.prototype.abilityInfo = function (id) {
    const unlocked = RS.Skills ? RS.Skills.abilityUnlocked(id) : false;
    let cooldown = 0, unlockLevel = 1;
    for (let i = 0; i < RS.ABILITIES.length; i++) {
      if (RS.ABILITIES[i].id === id) { cooldown = RS.ABILITIES[i].cooldown; unlockLevel = RS.ABILITIES[i].unlockLevel; break; }
    }
    const cd = this.abilityCd[id] || 0;
    return { unlocked: unlocked, cd: cd, cooldown: cooldown, frac: cooldown > 0 ? U.clamp(cd / cooldown, 0, 1) : 0, unlockLevel: unlockLevel };
  };

  Combat.prototype.tryAbility = function (id, aimOverride) {
    const def = RS.ABILITIES.find(function (a) { return a.id === id; });
    if (!def) return false;
    const p = this.player;
    if (!p.alive) return false;
    const unlocked = RS.Skills ? RS.Skills.abilityUnlocked(id) : false;
    if (!unlocked) {
      RS.Audio.deny();
      RS.Render.spawnFloat('LOCKED · MAGIC LV ' + def.unlockLevel, p.x, p.y - 36, '#ffb066', 12);
      return false;
    }
    const cd = this.abilityCd[id] || 0;
    if (cd > 0) { RS.Audio.deny(); return false; }
    const cost = def.mana * p.manaCostMul();
    if (p.mana < cost) {
      RS.Audio.empty();
      RS.Render.spawnFloat('LOW MANA', p.x, p.y - 34, '#9fd0ff', 12);
      return false;
    }
    p.mana = Math.max(0, p.mana - cost);
    this.abilityCd[id] = def.cooldown;
    if (this.onAttack) this.onAttack('ability');
    if (p.playAnim) p.playAnim('cast', 0.44);
    const aim = (typeof aimOverride === 'number' && isFinite(aimOverride)) ? aimOverride : p.angle;
    if (typeof aimOverride === 'number' && isFinite(aimOverride)) { p.angle = aim; p.targetAngle = aim; }
    const lv = RS.Skills ? RS.Skills.level('magic') : 1;

    if (id === 'blink') {
      const x0 = p.x, y0 = p.y;
      let tx = x0, ty = y0;
      for (let d = 10; d <= 190; d += 10) {
        const nx = x0 + Math.cos(aim) * d, ny = y0 + Math.sin(aim) * d;
        if (nx < 40 || ny < 40 || nx > this.world.w - 40 || ny > this.world.h - 40) break;
        if (this.world.isBlocked(nx, ny, p.r)) break;
        tx = nx; ty = ny;
      }
      p.x = tx; p.y = ty;
      p.vx = 0; p.vy = 0;
      this.fx.push({ type: 'blink', x0: x0, y0: y0, x1: tx, y1: ty, t: 0, life: 0.36, color: '#c9a4ff' });
      RS.Render.spawnShockwave(tx, ty, 48);
      RS.Render.spawnSparks(tx, ty, 8, '#c9a4ff');
      burst3D(tx, ty, {
        color: '#c9a4ff', count: 20, speed: 220, spread: 26,
        flashColor: '#c9a4ff', flashIntensity: 1.6, flashDist: 850, flashLife: 0.22, flashHeight: 56
      });
      burst3D(x0, y0, {
        color: '#c9a4ff', count: 10, speed: 160, spread: 18,
        flashColor: '#c9a4ff', flashIntensity: 0.9, flashDist: 700, flashLife: 0.18, flashHeight: 52
      });
      RS.Audio.ability('blink');
      if (this.camera) this.camera.addShake(0.28);
      return true;
    }

    if (id === 'frost_nova') {
      const radius = 172;
      const dmg = Math.round(26 + lv * 0.8);
      const list = this.enemies;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e.alive) continue;
        const d = Math.hypot(e.x - p.x, e.y - p.y);
        if (d > radius + e.r) continue;
        const ang = Math.atan2(e.y - p.y, e.x - p.x);
        const hpBefore = e.hp;
        this._applyDamage(e, dmg, ang, 'magic', e.x, e.y, true);
        // Frost Conduit: actual paid Frost Nova positive HP damage primes the
        // exact surviving enemy for 3.2s of Combat.time. The mark is bound to
        // this world object, so stale marks never survive world enter/exit.
        if (e.alive && hpBefore - e.hp > 0) {
          e._frostConduit = { until: this.time + 3.2, world: this.world };
        }
        e.slowT = Math.max(e.slowT, 3.2);
      }
      // Frost nova bursts barrels and crates within its ring.
      const brk = this.world.breakables;
      if (brk && brk.length) {
        for (let i = 0; i < brk.length; i++) {
          const c = brk[i];
          if (c.broken) continue;
          const d = Math.hypot(c.x - p.x, c.y - p.y);
          if (d > radius + c.r) continue;
          this._hitBreakable(c, c.x, c.y, Math.atan2(c.y - p.y, c.x - p.x));
        }
      }
      this.fx.push({ type: 'nova', x: p.x, y: p.y, radius: radius, t: 0, life: 0.6, color: '#9ae8ff' });
      RS.Render.spawnShockwave(p.x, p.y, radius * 0.7);
      RS.Render.spawnSparks(p.x, p.y, 12, '#9ae8ff');
      // Frost motes erupting around the wizard + cold flash light.
      burst3D(p.x, p.y, {
        color: '#9ae8ff', count: 26, speed: 330, spread: 30, height: 20,
        flashColor: '#9ae8ff', flashIntensity: 2.0, flashDist: 950, flashLife: 0.3, flashHeight: 48
      });
      RS.Audio.ability('frost_nova');
      if (this.camera) this.camera.addShake(0.45);
      this.makeNoise(p.x, p.y, 520);
      return true;
    }

    if (id === 'meteor') {
      const fall = 0.42;
      const dist = 300;
      let tx = p.x + Math.cos(aim) * dist;
      let ty = p.y + Math.sin(aim) * dist;
      tx = U.clamp(tx, 48, this.world.w - 48);
      ty = U.clamp(ty, 48, this.world.h - 48);
      const radius = 112;
      const dmg = Math.round(40 + lv * 1.2);
      this.fx.push({ type: 'meteor', x: tx, y: ty, radius: radius, dmg: dmg, t: 0, fall: fall, life: fall, exploded: false });
      this.makeNoise(tx, ty, 480);
      return true;
    }

    if (id === 'chain_lightning') {
      const dmg = Math.round(38 + lv * 1.0);
      const startX = p.x + Math.cos(aim) * 32;
      const startY = p.y + Math.sin(aim) * 32;
      const visited = [];
      const chains = [];
      let curX = startX, curY = startY;
      // Frost Conduit: a positive hit on a frost-primed foe in this world
      // returns 20% of the actual paid Chain mana (cap 10), once per cast.
      let conduitPaid = false;
      for (let c = 0; c < 4; c++) {
        let best = null, bestScore = Infinity;
        const list = this.enemies;
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          if (!e.alive) continue;
          if (visited.indexOf(e) >= 0) continue;
          const d = Math.hypot(e.x - curX, e.y - curY);
          if (c === 0) {
            if (d > 520) continue;
            const ad = Math.abs(U.angleDiff(aim, Math.atan2(e.y - p.y, e.x - p.x)));
            if (ad > 0.7) continue;
            const ax = p.x + Math.cos(aim) * 170, ay = p.y + Math.sin(aim) * 170;
            const score = Math.hypot(e.x - ax, e.y - ay);
            if (score < bestScore) { bestScore = score; best = e; }
          } else {
            if (d > 260) continue;
            if (d < bestScore) { bestScore = d; best = e; }
          }
        }
        if (!best) break;
        visited.push(best);
        chains.push(buildBoltPath(curX, curY, best.x, best.y, this.rng));
        const ang = Math.atan2(best.y - curY, best.x - curX);
        const hpBefore = best.hp;
        this._applyDamage(best, dmg, ang, 'magic', best.x, best.y, true);
        const fc = best._frostConduit;
        if (fc && fc.world === this.world && this.time <= fc.until) {
          if (hpBefore - best.hp > 0) {
            // Consume the matched positive mark; no refund on shield soak
            // (0 HP change), expired marks or a stale world.
            best._frostConduit = null;
            if (!conduitPaid) {
              conduitPaid = true;
              const refund = Math.min(10, Math.floor(cost * 0.2));
              if (refund > 0) {
                p.mana = Math.min(p.manaMax, p.mana + refund);
                RS.Render.spawnFloat('FROST CONDUIT +' + refund + ' MANA', best.x, best.y - 34, '#9ae8ff', 13);
              }
            }
          }
        }
        this.spawnLightningStrike(best.x, best.y, 0.56, 0.4);
        curX = best.x; curY = best.y;
      }
      if (chains.length === 0) {
        chains.push(buildBoltPath(startX, startY, p.x + Math.cos(aim) * 360, p.y + Math.sin(aim) * 360, this.rng));
      }
      // Lightning arcs burst barrels and crates they crackle past.
      for (let ci = 0; ci < chains.length; ci++) {
        const pts = chains[ci];
        for (let k = 0; k < pts.length - 1; k++) {
          this._breakAlongSegment(pts[k].x, pts[k].y, pts[k + 1].x, pts[k + 1].y, 14);
        }
      }
      this.fx.push({ type: 'lightning', chains: chains, t: 0, life: 0.42, color: '#ffe66a' });
      RS.Audio.ability('chain_lightning');
      if (this.camera) this.camera.addShake(0.35);
      RS.Render.hitStop(0.04);
      this.makeNoise(p.x, p.y, 560);
      return true;
    }
    return false;
  };

  // Resolve player bolts against enemies on the skipped segment from the
  // player to the muzzle, including enemies overlapping the player from behind.
  Combat.prototype._hitEnemiesBeforeMuzzle = function (b, ax, ay, bx, by) {
    if (!b || !b.active || b.owner !== 0) return;
    const enemies = this.enemies;
    const player = this.player;
    let best = null, bestD = Infinity;
    const muzzleBlocked = worldSegBlocked(this.world, ax, ay, bx, by);
    let targetBlocked = false;
    for (let e = 0; e < enemies.length; e++) {
      const en = enemies[e];
      if (!en.alive || b._hitTargets.indexOf(en) !== -1) continue;
      const rr = en.r + b.r;
      if (segCircleDist2(ax, ay, bx, by, en.x, en.y) <= rr * rr) {
        // Never resolve the close-muzzle hit through solid cover: the skipped
        // player->muzzle segment needs clear line to this target, otherwise the
        // shot fizzles into the cover instead of passing through it.
        if (worldSegBlocked(this.world, ax, ay, en.x, en.y)) { targetBlocked = true; continue; }
        const d = (en.x - ax) * (en.x - ax) + (en.y - ay) * (en.y - ay);
        if (d < bestD) { bestD = d; best = en; }
      }
    }
    if (!best) {
      if (muzzleBlocked || targetBlocked) b.active = false; // no live bolt left beyond the wall
      return;
    }
    const en = best;
    const ang = Math.atan2(b.vy, b.vx);
    const hx = en.x;
    const hy = en.y;
    const skillId = b.kind === 'ranged' ? 'ranged' : 'magic';
    let projAcc = (RS.Accuracy && RS.Accuracy.playerHitChance)
      ? RS.Accuracy.playerHitChance(player, en, skillId)
      : b.accuracy;
    if (b.aimed) projAcc = Math.min(0.98, projAcc + AIM_ACC_BONUS);
    if (this.rng() > projAcc) {
      this.spawnSplat(en, '0', 'miss');
      this.setTarget(en);
      RS.Render.spawnSmoke(en.x, en.y, ang, 10);
      b.active = false;
      b.hushed = null;            // 35verdant: a near miss consumes the credit
      return;
    }
    this._applyProjectileDamage(b, en, ang, skillId, hx, hy);
    if (b.pierce > 0 && !muzzleBlocked) {
      b.pierce -= 1;
      b._hitTargets.push(en);
    } else {
      b.active = false;
    }
  };

  Combat.prototype.updateProjectiles = function (dt) {
    const world = this.world;
    const player = this.player;
    const enemies = this.enemies;
    const shots = this.projectiles;
    for (let i = 0; i < shots.length; i++) {
      const b = shots[i];
      if (!b.active) continue;
      b.t += dt;
      b.life -= dt;
      if (b.life <= 0) {
        if (b.owner === 0 && isFireSpell(b.spell)) this.spawnFireImpact(b.x, b.y, 0.84, 0.28);
        b.active = false;
        continue;
      }
      b.px = b.x; b.py = b.y;
      const nx = b.x + b.vx * dt;
      const ny = b.y + b.vy * dt;

      // Player spells and arrows burst barrels/crates before hitting walls,
      // as long as no wall stands in front of the breakable.
      if (b.owner === 0) {
        const brkHit = this._findBreakableHit(b.px, b.py, nx, ny, b.r);
        if (brkHit && !worldSegBlocked(world, b.px, b.py, brkHit.x, brkHit.y, true)) {
          const ang = Math.atan2(b.vy, b.vx);
          if (isFireSpell(b.spell)) this.spawnFireImpact(brkHit.x, brkHit.y, 0.9, 0.3);
          else if (isLightningSpell(b.spell)) this.spawnLightningStrike(brkHit.x, brkHit.y, 0.4, 0.28);
          else RS.Render.spawnWallImpact(brkHit.x, brkHit.y, ang);
          this._hitBreakable(brkHit.con, brkHit.x, brkHit.y, ang);
          b.active = false;
          continue;
        }
      }

      // world hit (tiles + props) along the segment. Player bolts first get a
      // chance to touch an enemy: cover behind that first physical contact can
      // never nullify the hit, while cover ahead of it still blocks (resolved
      // in the owner === 0 branch below on the same segment parameter).
      if (b.owner !== 0 && worldSegBlocked(world, b.px, b.py, nx, ny)) {
        // find a reasonable impact point by stepping forward
        let ix = nx, iy = ny;
        for (let s = 1; s <= 6; s++) {
          const t = s / 6;
          const sx = b.px + (nx - b.px) * t, sy = b.py + (ny - b.py) * t;
          if (worldSegBlocked(world, b.px, b.py, sx, sy)) { ix = sx; iy = sy; break; }
        }
        RS.Render.spawnWallImpact(ix, iy, Math.atan2(b.vy, b.vx));
        RS.Render.spawnSparks(ix, iy, 3, b.color);
        if (b.owner === 0) {
          if (isFireSpell(b.spell)) this.spawnFireImpact(ix, iy, 0.98, 0.36);
          else if (isLightningSpell(b.spell)) this.spawnLightningStrike(ix, iy, 0.45, 0.32);
        }
        b.active = false;
        continue;
      }

      if (b.owner === 0) {
        // player projectile vs enemies
        // Earliest physical contact wins: a nonpiercing bolt resolves against
        // the enemy whose circle it enters first along this frame's segment,
        // not whichever roster entry happens to sort first. The wall crossing
        // is compared on the same parameter, so a wall behind the nearest
        // enemy cannot nullify the hit while a wall ahead still blocks it.
        const sdx = nx - b.px, sdy = ny - b.py;
        const wallBlocked = worldSegBlocked(world, b.px, b.py, nx, ny);
        let tWall = 1;
        if (wallBlocked) {
          let lo = 0, hi = 1;
          for (let s = 1; s <= 16; s++) {
            const t = s / 16;
            if (worldSegBlocked(world, b.px, b.py, b.px + sdx * t, b.py + sdy * t)) { hi = t; lo = t - 1 / 16; break; }
          }
          for (let k = 0; k < 6; k++) {
            const mid = (lo + hi) / 2;
            if (worldSegBlocked(world, b.px, b.py, b.px + sdx * mid, b.py + sdy * mid)) hi = mid; else lo = mid;
          }
          tWall = hi;
        }
        let best = null, bestT = Infinity;
        for (let e = 0; e < enemies.length; e++) {
          const en = enemies[e];
          if (!en.alive || b._hitTargets.indexOf(en) !== -1) continue;
          const rr = en.r + b.r;
          if (segCircleDist2(b.px, b.py, nx, ny, en.x, en.y) > rr * rr) continue;
          const t = segEntryT(b.px, b.py, nx, ny, en.x, en.y, rr);
          if (t > tWall + 1e-9) continue; // solid cover stands before this enemy
          if (b.pierce > 0) { best = en; bestT = t; break; } // pierce keeps native roster-first punch-through
          if (t < bestT) { bestT = t; best = en; }
        }
        let hitAny = false;
        if (best) {
          const en = best;
          const ang = Math.atan2(b.vy, b.vx);
          const hx = nx - Math.cos(ang) * en.r * 0.5;
          const hy = ny - Math.sin(ang) * en.r * 0.5;
          const skillId = b.kind === 'ranged' ? 'ranged' : 'magic';
          let projAcc = (RS.Accuracy && RS.Accuracy.playerHitChance)
            ? RS.Accuracy.playerHitChance(player, en, skillId)
            : b.accuracy;
          if (b.aimed) projAcc = Math.min(0.98, projAcc + AIM_ACC_BONUS);
          if (this.rng() > projAcc) {
            // Missed spell / arrow: blue OSRS 0 hitsplat over the target.
            this.spawnSplat(en, '0', 'miss');
            this.setTarget(en);
            RS.Render.spawnSmoke(nx, ny, ang, 10);
            if (isFireSpell(b.spell)) this.spawnFireImpact(nx, ny, 0.82, 0.3);
            hitAny = true;
          } else {
            if (isFireSpell(b.spell)) this.spawnFireImpact(en.x, en.y - 26, 1.06, 0.36);
            else if (isLightningSpell(b.spell)) this.spawnLightningStrike(en.x, en.y, 0.52, 0.38);
            this._applyProjectileDamage(b, en, ang, skillId, hx, hy);
            if (b.pierce > 0) {
              // Punch through: remember every pierced target so this bolt
              // never damages the same enemy twice across frames.
              b.pierce -= 1;
              b._hitTargets.push(en);
            } else {
              hitAny = true;
            }
          }
        }
        // A piercing hit can leave the bolt travelling into cover this frame.
        if (!hitAny && wallBlocked) {
          const ix = b.px + sdx * tWall, iy = b.py + sdy * tWall;
          RS.Render.spawnWallImpact(ix, iy, Math.atan2(b.vy, b.vx));
          RS.Render.spawnSparks(ix, iy, 3, b.color);
          if (isFireSpell(b.spell)) this.spawnFireImpact(ix, iy, 0.98, 0.36);
          else if (isLightningSpell(b.spell)) this.spawnLightningStrike(ix, iy, 0.45, 0.32);
          b.active = false;
          continue;
        }
        if (hitAny) { b.active = false; continue; }
      } else if (b.owner === 2) {
        // rival raider magic bolt: hits monsters (never self) and player if hostile
        let hitMob = false;
        for (let e = 0; e < enemies.length; e++) {
          const en = enemies[e];
          if (!en.alive || en === b.sourceEntity || en.isRivalRaider) continue;
          const rr = en.r + b.r;
          if (segCircleDist2(b.px, b.py, nx, ny, en.x, en.y) <= rr * rr) {
            const ang = Math.atan2(b.vy, b.vx);
            // Rival bolts also respect the native elite ward (Shielded affix)
            // like every other damage source, but this stays a rival-NPC hit:
            // no player XP, damage credit, Slayer bonus or onPlayerHit here.
            let dmg = b.damage;
            if (RS.Affixes && RS.Affixes.absorbDamage) {
              dmg = RS.Affixes.absorbDamage(en, dmg, this, nx, ny);
            }
            en.hp -= dmg;
            if (dmg > 0) { en.hitFlash = 1; en.hpBarT = 3.0; }
            if (dmg <= 0) {
              // Ward soaked the bolt entirely: zero miss splat, no fake HP damage.
              this.spawnSplat(en, '0', 'miss');
            } else {
              this.spawnSplat(en, String(Math.round(dmg)), 'hit', false);
            }
            RS.Render.spawnSparks(nx, ny, 5, b.color);
            if (en.hp <= 0) { en.hp = 0; en.die(this, ang); }
            hitMob = true;
            break;
          }
        }
        if (hitMob) { b.active = false; continue; }
        if (b.hostileToPlayer) {
          // First physical contact along the swept segment wins between the
          // actual player and the paid follower; ordinary endpoint cover
          // interception still resolves on the same parameter.
          const ord = hostileContactOrder(b, nx, ny, player);
          if (ord.folT >= 0 && ord.folT < ord.pT &&
              RS.Followers && RS.Followers.applyProjectileContact &&
              RS.Followers.applyProjectileContact(b, this)) {
            b.active = false;
            continue;
          }
        }
        if (b.hostileToPlayer && player.alive) {
          const rr = CFG.combat.playerHitRadius + b.r;
          if (segCircleDist2(b.px, b.py, nx, ny, player.x, player.y) <= rr * rr) {
            const ang = Math.atan2(b.vy, b.vx);
            if (world.campfireAt && world.campfireAt(player.x, player.y)) {
              RS.Render.spawnSparks(nx, ny, 4, '#ffb45a');
              b.active = false;
              continue;
            }
            if (this.rng() > b.accuracy) {
              this.spawnSplat(player, '0', 'miss');
              RS.Render.spawnSmoke(nx, ny, ang, 10);
            } else {
              const applied = player.takeDamage(b.damage, ang);
              if (applied) {
                const dealt = (player.lastDamage > 0) ? player.lastDamage : 0;
                if (dealt > 0) {
                  this.spawnSplat(player, String(dealt), 'hit', !player.alive);
                  if (RS.Affixes && RS.Affixes.onEnemyHitPlayer) RS.Affixes.onEnemyHitPlayer(b.sourceEntity || b._srcEnemy, dealt, this);
                  RS.Render.spawnBlood(player.x, player.y, ang, 7);
                  RS.Render.spawnDebris(player.x, player.y, 2, ang + Math.PI, 1);
                  RS.Render.hitStop(player.alive ? 0.065 : 0.16);
                  if (this.camera) {
                    this.camera.addShake(player.alive ? 0.36 : 0.7);
                    this.camera.kick(Math.cos(ang) * 3, Math.sin(ang) * 3);
                  }
                  this.onPlayerHit(dealt, b.px, b.py);
                } else {
                  // Shield buff soaked the bolt entirely: blue 0 splat + ward sparks.
                  this.spawnSplat(player, '0', 'miss');
                  RS.Render.spawnSparks(player.x, player.y - 10, 6, '#8fe6ff');
                }
              } else {
                this.spawnSplat(player, '0', 'miss');
              }
            }
            b.active = false;
            continue;
          }
        }
      } else {
        // enemy projectile vs follower or player: first physical contact on
        // the swept segment resolves first; a follower strictly behind the
        // player can never absorb an earlier player hit.
        {
          const ord = hostileContactOrder(b, nx, ny, player);
          if (ord.folT >= 0 && ord.folT < ord.pT &&
              RS.Followers && RS.Followers.applyProjectileContact &&
              RS.Followers.applyProjectileContact(b, this)) {
            b.active = false;
            continue;
          }
        }
        if (player.alive) {
          const rr = CFG.combat.playerHitRadius + b.r;
          if (segCircleDist2(b.px, b.py, nx, ny, player.x, player.y) <= rr * rr) {
            const ang = Math.atan2(b.vy, b.vx);
            // Campfire shelter: bolts fizzle over the safe fire ring.
            if (world.campfireAt && world.campfireAt(player.x, player.y)) {
              RS.Render.spawnSparks(nx, ny, 4, '#ffb45a');
              b.active = false;
              continue;
            }
            const eBoltAcc = (b._srcEnemy && RS.Accuracy && RS.Accuracy.enemyHitChance)
              ? RS.Accuracy.enemyHitChance(b._srcEnemy, player)
              : b.accuracy;
            if (this.rng() > eBoltAcc) {
              // Enemy bolt went wide: blue 0 hitsplat over the player.
              this.spawnSplat(player, '0', 'miss');
              RS.Render.spawnSmoke(nx, ny, ang, 10);
              b.active = false;
              continue;
            }
            const applied = player.takeDamage(b.damage, ang);
            if (applied) {
              const dealt = player.lastDamage;
              if (dealt > 0) {
                this.spawnSplat(player, String(dealt), 'hit', !player.alive);
                if (b._srcEnemy && RS.Affixes && RS.Affixes.onEnemyHitPlayer) {
                  RS.Affixes.onEnemyHitPlayer(b._srcEnemy, dealt, this);
                }
                RS.Render.spawnBlood(player.x, player.y, ang, 7);
                RS.Render.spawnDebris(player.x, player.y, 2, ang + Math.PI, 1);
                RS.Render.hitStop(player.alive ? 0.065 : 0.16);
                if (this.camera) {
                  this.camera.addShake(player.alive ? 0.36 : 0.7);
                  this.camera.kick(Math.cos(ang) * 3, Math.sin(ang) * 3);
                }
                this.onPlayerHit(dealt, b.px, b.py);
              } else {
                // Shield buff soaked the bolt entirely: blue 0 splat + ward sparks.
                this.spawnSplat(player, '0', 'miss');
                RS.Render.spawnSparks(player.x, player.y - 10, 6, '#8fe6ff');
              }
            } else {
              this.spawnSplat(player, '0', 'miss');
            }
            b.active = false;
            continue;
          }
        }
      }

      b.x = nx; b.y = ny;
    }
  };

  Combat.prototype.updateFx = function (dt) {
    // ability cooldowns
    for (const key in this.abilityCd) {
      if (this.abilityCd[key] > 0) this.abilityCd[key] = Math.max(0, this.abilityCd[key] - dt);
    }
    // 32adventure-fangblade-frostbreak: shared six-second per-Combat Frostbreak
    // window; purely transient, ticks on the native Combat clock and survives
    // gear swaps because it lives on this Combat, never on the weapon or save.
    if (this._fangFrostbreakT > 0) this._fangFrostbreakT = Math.max(0, this._fangFrostbreakT - dt);
    const fxList = this.fx;
    for (let i = fxList.length - 1; i >= 0; i--) {
      const fx = fxList[i];
      fx.t += dt;
      if (fx.type === 'meteor') {
        if (!fx.exploded && fx.t >= fx.fall) {
          fx.exploded = true;
          const p = this.player;
          const lv = RS.Skills ? RS.Skills.level('magic') : 1;
          const dmg = fx.dmg || Math.round(40 + lv * 1.2);
          const list = this.enemies;
          for (let k = 0; k < list.length; k++) {
            const e = list[k];
            if (!e.alive) continue;
            const d = Math.hypot(e.x - fx.x, e.y - fx.y);
            if (d > fx.radius + e.r) continue;
            const ang = Math.atan2(e.y - fx.y, e.x - fx.x);
            const hpBefore = e.hp;
            this._applyDamage(e, dmg, ang, 'magic', e.x, e.y, true);
            // 32adventure-mage-enemy-counterplay: a well-timed Meteor that
            // deals real HP damage to an ordinary heavy enemy mid heavy
            // telegraph cancels that one charge and forces a real recovery,
            // mirroring the shielded-ward shatter counter in affixes.js.
            // Bosses (lich, warlord, treant, ...) keep their scripted slams,
            // and a fully soaked ward (zero HP loss) never interrupts.
            if (e.hp < hpBefore && e.alive && e.windup >= 0 && isHeavy(e.kind) &&
                !(e.def && e.def.boss) && e.rank !== 'boss' && !e.isWorldBoss && !e.isSuperunique &&
                typeof e.cancelWindup === 'function') {
              e.cancelWindup();
              e.attackCd = Math.max(e.attackCd || 0, 0.8);
              if (RS.Render) {
                RS.Render.spawnFloat('CAST BROKEN — SLAM INTERRUPTED', e.x, e.y - e.r - 44, '#ffd166', 13);
              }
            }
          }
          // Meteor blast bursts barrels and crates in its crater.
          const brk = this.world.breakables;
          if (brk && brk.length) {
            for (let k = 0; k < brk.length; k++) {
              const c = brk[k];
              if (c.broken) continue;
              const d = Math.hypot(c.x - fx.x, c.y - fx.y);
              if (d > fx.radius + c.r) continue;
              this._hitBreakable(c, c.x, c.y, Math.atan2(c.y - fx.y, c.x - fx.x));
            }
          }
          RS.Render.spawnExplosion(fx.x, fx.y, fx.radius * 0.6, true);
          RS.Render.spawnShockwave(fx.x, fx.y, fx.radius);
          RS.Render.spawnSparks(fx.x, fx.y, 16, '#ffb056');
          RS.Render.hitStop(0.06);
          if (this.camera) this.camera.addShake(0.5);
          RS.Audio.ability('meteor');
          this.spawnFireImpact(fx.x, fx.y - 6, 1.5, 0.44);
          // 3D meteor blast: embers, flying rock chunks and a hot flash light.
          burst3D(fx.x, fx.y, {
            color: '#ffb056', count: 36, speed: 360, spread: 56, height: 28,
            debris: 14, debrisColor: '#8a8474',
            flashColor: '#ffb056', flashIntensity: 3.2, flashDist: 1100, flashLife: 0.45, flashHeight: 60
          });
          this.fx.push({ type: 'blast', x: fx.x, y: fx.y, radius: fx.radius, t: 0, life: 0.45, color: '#ffb056' });
          fxList.splice(i, 1);
          continue;
        }
      }
      if (fx.t >= fx.life) fxList.splice(i, 1);
    }
  };

  // Dungeon floor traps: idle plates arm when the raider steps onto their
  // trigger ring (a short telegraph glow), then fire once (spike pit / rune
  // ward / ember vent by entrance kind) before cooling down. Damage scales
  // with the dungeon's danger tier.
  Combat.prototype.updateTraps = function (dt) {
    const world = this.world;
    if (!world || !world.traps || !world.traps.length) return;
    const p = this.player;
    if (!p) return;
    for (let i = 0; i < world.traps.length; i++) {
      const tr = world.traps[i];
      if (tr.state === 'idle') {
        tr.t = 0; tr.lit = 0; tr.fired = false;
        if (p.alive && Math.hypot(p.x - tr.x, p.y - tr.y) <= tr.triggerR) {
          tr.state = 'arming';
          tr.t = tr.telegraph;
          if (tr.kind === 'fracture' && RS.Render && RS.Render.spawnFloat) {
            // One readable lure hint per native arming transition — never per
            // frame, and only on fracture plates.
            const hint = RS.Render.spawnFloat('LURE THE GOLEM', tr.x, tr.y - 42, tr.glow || tr.color, 12);
            // Allow for the float's fade so the final warning frame stays readable.
            if (hint) hint.life = hint.maxLife = tr.telegraph + 0.2;
          }
          if (tr.kind === 'bilge' && RS.Render && RS.Render.spawnFloat) {
            // One short readable warning per native arming transition — never
            // per frame, and only on bilge plates. It is a warning, not the
            // cue: the BILGE CURRENT! cue only ever follows an actual shove.
            const hint = RS.Render.spawnFloat('BAIT CURRENT / STEP CLEAR', tr.x, tr.y - 42, tr.glow || tr.color, 11);
            if (hint) hint.life = hint.maxLife = tr.telegraph + 0.2;
          }
        }
      } else if (tr.state === 'arming') {
        const dist = Math.hypot(p.x - tr.x, p.y - tr.y);
        if (!p.alive || dist > tr.triggerR + 24) {
          tr.state = 'idle'; tr.t = 0; tr.lit = 0; tr.fired = false;
          continue;
        }
        tr.t -= dt;
        tr.lit = U.clamp(1 - tr.t / tr.telegraph, 0, 1);
        if (tr.t <= 0) {
          tr.state = 'firing';
          tr.t = tr.fireT;
          tr.lit = 1;
          if (!tr.fired) {
            tr.fired = true;
            this._triggerTrap(tr, p);
            if (tr.kind === 'fracture') this._fracturePulse(tr, p);
            if (tr.kind === 'bilge') this._bilgeCurrent(tr, p);
          }
        }
      } else if (tr.state === 'firing') {
        tr.t -= dt;
        tr.lit = U.clamp(tr.t / tr.fireT, 0, 1);
        if (tr.t <= 0) {
          tr.state = 'cooldown';
          tr.t = tr.cooldown;
          tr.lit = 0.5;
        }
      } else if (tr.state === 'cooldown') {
        tr.t -= dt;
        tr.lit = U.clamp(tr.t / tr.cooldown, 0, 1) * 0.5;
        if (tr.t <= 0) {
          tr.state = 'idle';
          tr.t = 0;
          tr.lit = 0;
          tr.fired = false;
        }
      }
    }
  };

  Combat.prototype._triggerTrap = function (tr, p) {
    const world = this.world;
    if (!p || !p.alive) return;
    const dmgMul = world && world.tier && world.tier.dmgMul ? world.tier.dmgMul : 1;
    const dmg = Math.max(1, Math.round((tr.baseDamage || 16) * dmgMul));
    const ang = Math.atan2(p.y - tr.y, p.x - tr.x);
    // Damage only lands inside the visible attack footprint: the player's
    // actual body must overlap the authored plate radius at the moment of
    // firing, matching the drawn firing ring. The wider proximity trigger
    // ring only arms the plate; a player who stays or retreats outside the
    // glow/body overlap takes no damage and gets no hit feedback, yet the
    // trap still fires and cools down. No invisible trigger-radius reach.
    const reach = (Number(tr.r) || 0) + (Number(p.r) || 0);
    const dist = Math.hypot(p.x - tr.x, p.y - tr.y);
    const inFootprint = Number.isFinite(dist) && dist <= reach;
    const applied = inFootprint ? p.takeDamage(dmg, ang) : false;
    if (RS.Audio && RS.Audio.trapSpring) RS.Audio.trapSpring(tr.kind);
    if (applied) {
      const dealt = (p.lastDamage > 0) ? p.lastDamage : 0;
      if (dealt > 0) {
        this.spawnSplat(p, String(dealt), 'hit');
        RS.Render.spawnBlood(p.x, p.y, ang, 4);
        RS.Render.spawnDebris(p.x, p.y, 3, ang + Math.PI, 1);
        RS.Render.spawnSparks(tr.x, tr.y - 6, 10, tr.color);
        RS.Render.hitStop(p.alive ? 0.05 : 0.14);
        if (this.camera) {
          this.camera.addShake(p.alive ? 0.32 : 0.6);
          this.camera.kick(Math.cos(ang) * 2.4, Math.sin(ang) * 2.4);
        }
        if (this.onPlayerHit) this.onPlayerHit(dealt, tr.x, tr.y);
      } else {
        this.spawnSplat(p, '0', 'miss');
        RS.Render.spawnSparks(p.x, p.y - 10, 6, '#8fe6ff');
      }
    } else if (inFootprint) {
      this.spawnSplat(p, '0', 'miss');
    }
    if (RS.Render && RS.Render.spawnFloat) {
      RS.Render.spawnFloat(tr.name.toUpperCase(), tr.x, tr.y - 42, tr.color, 12);
    }
    if (RS.Scene3D && RS.Scene3D.ready && typeof RS.Scene3D.spawnFx === 'function') {
      const fx = {
        color: tr.color, count: 18, height: 14, spread: 30, speed: 110,
        up: 150, gravity: -280, sizeMin: 2.4, sizeMax: 5.4, lifeMin: 0.35, lifeMax: 0.85,
        flashColor: tr.color, flashIntensity: 1.1, flashDist: 520, flashLife: 0.24, flashHeight: 26,
      };
      if (tr.kind === 'ember') { fx.color = '#ffb066'; fx.up = 210; fx.height = 6; fx.flashColor = '#ff8a3c'; }
      else if (tr.kind === 'runes') { fx.color = '#c8a0ff'; fx.up = 90; fx.count = 14; fx.flashColor = '#b084ff'; }
      RS.Scene3D.spawnFx(tr.x, tr.y, fx);
    }
  };

  // Frozen Labyrinth fracture plates: a genuine armed pulse can break one
  // matching heavy cast. Only when the raider is alive and truly outside the
  // plate's body-damage footprint (inside, the native plate damage already
  // landed and the cast continues), and a current same-floor ordinary
  // (non-boss, non-superunique, non-world-boss) golem is still winding up a
  // heavy attack with its body genuinely overlapping the plate, the pulse
  // interrupts that one cast through the native cancelWindup, imposes the
  // fair existing >= 0.8s recovery and shows exactly one FRACTURE! cue for
  // the pulse. Called once per actual pulse (arming→firing transition), so
  // it never repeats during firing or cooldown. No damage/HP/XP/loot changes.
  Combat.prototype._fracturePulse = function (tr, p) {
    if (!p || !p.alive) return;
    const reach = (Number(tr.r) || 0) + (Number(p.r) || 0);
    const dist = Math.hypot(p.x - tr.x, p.y - tr.y);
    if (!Number.isFinite(dist) || dist <= reach) return; // inside footprint: native damage path
    const enemies = this.enemies;
    if (!enemies || !enemies.length) return;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e || !e.alive || e.removed) continue;
      if (e.kind !== 'golem') continue;
      if (!e.def || !e.def.attack || e.def.attack.kind !== 'heavy') continue;
      if (!(e.windup >= 0)) continue; // only a genuine live winding cast
      if (e.def.boss || e.rank === 'boss' || e.isWorldBoss || e.isSuperunique) continue;
      const gd = Math.hypot(e.x - tr.x, e.y - tr.y);
      if (gd > (Number(e.r) || 0) + (Number(tr.r) || 0)) continue; // body must overlap the plate
      if (typeof e.cancelWindup === 'function') e.cancelWindup();
      else { e.windup = -1; e.windupT = 0; }
      e.attackCd = Math.max(e.attackCd || 0, 0.8);
      if (RS.Render && RS.Render.spawnFloat) {
        RS.Render.spawnFloat('FRACTURE!', tr.x, tr.y - 42, tr.color, 13);
      }
      break; // exactly one matching cast per actual pulse
    }
  };

  // Sunken Fleet bilge sluices: on a genuine armed→firing transition, and
  // only when the raider is alive and truly outside the plate's body-damage
  // footprint (inside, the native plate damage already landed and the current
  // must not steal the safe-spot advantage), one eligible foe is shoved
  // outward along the mirrored x axis — west plate −x, east plate +x. The
  // shove is a native knock velocity only: coordinates are never assigned,
  // and the native collision-aware Enemy motion carries the body. Eligibility
  // is strict: ordinary normal-rank, living, same-dungeon gallery-camp melee
  // foes whose bodies genuinely overlap the plate ring; never ward/shielded,
  // boss/superunique/world-boss/rival/event foes, foes in a live windup or
  // lunge, foes under an ongoing significant knockback, or foes whose outward
  // path is blocked (sampled inside the gallery body bounds, no campfire).
  // Force respects the native knockResist and is clamped to 900 (a plain
  // spider's 0.75 resistance still yields the full 900). Exactly one
  // BILGE CURRENT! cue per actual eligible shove — never on ordinary damage,
  // cancels or ineligible plates. No HP/loot/XP/status/credit changes and no
  // safe-route guarantee: the native player damage is untouched.
  Combat.prototype._bilgeCurrent = function (tr, p) {
    if (!p || !p.alive) return;
    const reach = (Number(tr.r) || 0) + (Number(p.r) || 0);
    const dist = Math.hypot(p.x - tr.x, p.y - tr.y);
    // The extra 24 units keep the trap armed, but cannot power the current.
    if (!Number.isFinite(dist) || dist <= reach || !(dist <= tr.triggerR)) return;
    const world = this.world;
    const gallery = world && world.roomAt && world.roomAt(tr.x, tr.y);
    if (!gallery || gallery.id !== 'gallery' || !gallery.combat) return;
    const bounds = gallery.combat;
    if (world.roomAt(p.x, p.y) !== gallery ||
        p.x - p.r < bounds.x0 || p.x + p.r > bounds.x1 ||
        p.y - p.r < bounds.y0 || p.y + p.r > bounds.y1 ||
        world.isBlocked(p.x, p.y, p.r) ||
        !losClear(world, p.x, p.y, tr.x, tr.y)) return;
    const enemies = this.enemies;
    if (!enemies || !enemies.length) return;
    const dir = tr.x < 1200 ? -1 : 1; // mirror x outward: west −x, east +x
    const campId = (world.id || '') + '_gallery';
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e || !e.alive || e.removed) continue;
      if (!e.def || !e.def.attack || e.def.attack.kind !== 'melee') continue;
      if (e.rank !== 'normal') continue; // ordinary foes only — never elite/champion/boss ranks
      if (e.def.boss || e.rank === 'boss' || e.isWorldBoss || e.isSuperunique) continue;
      if (e.isRivalRaider) continue; // rivals hold their own ground
      if (e._eventTarget) continue; // event-bound foes are not shoved
      if (e.shieldHp > 0 || e._shieldArmed) continue; // warded/shielded foes hold fast
      if (e.windup >= 0) continue; // never interrupt or replace a live windup
      if (Math.hypot(e.knockVx || 0, e.knockVy || 0) > 240) continue; // ongoing significant knockback (e.g. a lunge)
      if (!e.camp || e.camp.id !== campId) continue; // same-dungeon gallery camp only
      const gd = Math.hypot(e.x - tr.x, e.y - tr.y);
      if (gd > (Number(e.r) || 0) + (Number(tr.r) || 0)) continue; // body must overlap the plate ring
      if (!losClear(world, p.x, p.y, e.x, e.y)) continue;
      // Radius-aware outward clearance before committing the shove: sample
      // the mirrored path inside the gallery body bounds in ≤8 px steps —
      // never through solid terrain or a campfire ring.
      let clear = true;
      for (let k = 0; k <= 112 && clear; k += 8) {
        const sx = e.x + dir * k;
        const band = world.roomAt ? world.roomAt(sx, e.y) : null;
        if (!band || band.id !== 'gallery' || world.isBlocked(sx, e.y, e.r) ||
            (world.campfireAt && world.campfireAt(sx, e.y, e.r))) clear = false;
      }
      if (!clear) continue;
      const resist = U.clamp(Number(e.def.knockResist) || 0, 0, 0.95);
      const force = Math.min(900, 3600 * (1 - resist));
      e.knockVx = U.clamp((e.knockVx || 0) + dir * force, -900, 900);
      // knockVy and x/y are deliberately untouched: the other axis and every
      // coordinate stay native.
      if (RS.Render && RS.Render.spawnFloat) {
        RS.Render.spawnFloat('BILGE CURRENT!', tr.x, tr.y - 42, tr.color, 13);
      }
      break; // exactly one eligible shove per actual pulse
    }
  };

  Combat.prototype.update = function (dt, input) {
    this.time += dt;
    this.alertCd = Math.max(0, this.alertCd - dt);
    // abilities queued from hotkeys / touch pad
    if (input.consumeAbility) {
      let ab;
      while ((ab = input.consumeAbility())) this.tryAbility(ab.id, ab.aim);
    }
    this.updatePlayerWeapon(dt, input);
    const list = this.enemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.removed) continue;
      e.update(dt, this);
    }
    // compact removed corpses occasionally
    if (this.enemies.length > 0 && this.time > 0) {
      let hasRemoved = false;
      for (let i = 0; i < list.length; i++) if (list[i].removed) { hasRemoved = true; break; }
      if (hasRemoved) {
        for (let i = list.length - 1; i >= 0; i--) if (list[i].removed) list.splice(i, 1);
      }
    }
    this.updateTraps(dt);
    this.updateCamps(dt);
    this.updateProjectiles(dt);
    this.updateFx(dt);
    this.updateSplats(dt);
    this.updateTarget(dt, input);
  };

  // Track the Diablo-style target bar: hovered foe under the mouse, or the last
  // foe hit / shot at (fades out after a few seconds).
  Combat.prototype.updateTarget = function (dt, input) {
    this.targetT = Math.max(0, this.targetT - dt);
    this.hover = null;
    if (input && input.mouseActive) {
      let wx, wy;
      if (RS.Scene3D && RS.Scene3D.ready) {
        const hit = RS.Scene3D.screenToWorld(input.mouse.x, input.mouse.y);
        if (hit) { wx = hit.x; wy = hit.y; }
      }
      if (wx === undefined) {
        const cam = this.camera;
        const cx = cam ? cam.x + (cam.shakeX || 0) : 0;
        const cy = cam ? cam.y + (cam.shakeY || 0) : 0;
        const zoom = (cam && cam.zoom) || 1;
        wx = cx + (input.mouse.x - window.innerWidth / 2) / zoom;
        wy = cy + (input.mouse.y - window.innerHeight / 2) / zoom;
      }
      let best = null, bestD = Infinity;
      const list = this.enemies;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e.alive || e.removed) continue;
        const d = Math.hypot(e.x - wx, e.y - wy);
        const rad = e.r * (e.scale || 1) + 10;
        if (d <= rad && d < bestD) { best = e; bestD = d; }
      }
      if (best) {
        this.hover = best;
        this.target = best;
        if (this.targetT < 1.4) this.targetT = 1.4;
      }
    }
    if (this.target && (!this.target.alive || this.targetT <= 0)) this.target = null;
  };

  Combat.prototype.aliveCount = function () {
    let n = 0;
    for (let i = 0; i < this.enemies.length; i++) if (this.enemies[i].alive) n++;
    return n;
  };

  // =====================================================================
  // Rendering — world space
  // =====================================================================
  // Telegraph colour palette per heavy kind: bosses each get their own hue so
  // the slam warning reads as "that boss is winding up".
  function telegraphPalette(e) {
    if (e.kind === 'lich') {
      return { r: 190, g: 150, b: 255, arc: '#e0c8ff', tick: 'rgba(200,160,255,0.75)', lock: '235,210,255' };
    }
    if (e.kind === 'goblin_warlord') {
      return { r: 255, g: 130, b: 76, arc: '#ffd6aa', tick: 'rgba(255,180,130,0.78)', lock: '255,224,190' };
    }
    if (e.kind === 'elder_treant') {
      return { r: 120, g: 235, b: 150, arc: '#c8ffd4', tick: 'rgba(180,255,200,0.78)', lock: '214,255,224' };
    }
    if (e.kind === 'wolf_matriarch') {
      return { r: 140, g: 200, b: 255, arc: '#d8ecff', tick: 'rgba(180,225,255,0.78)', lock: '214,238,255' };
    }
    if (e.kind === 'dread_archon') {
      return { r: 255, g: 126, b: 230, arc: '#ffc4f2', tick: 'rgba(255,170,240,0.78)', lock: '255,214,246' };
    }
    if (e.kind === 'obsidian_behemoth') {
      return { r: 255, g: 154, b: 92, arc: '#ffd0aa', tick: 'rgba(255,190,140,0.78)', lock: '255,224,198' };
    }
    if (e.kind === 'abyssal_sovereign') {
      return { r: 140, g: 255, b: 202, arc: '#c8ffe6', tick: 'rgba(170,255,215,0.78)', lock: '206,255,228' };
    }
    return { r: 255, g: 90, b: 60, arc: '#ffd08a', tick: 'rgba(255,170,120,0.75)', lock: '255,220,180' };
  }

  function drawTelegraphs(ctx, enemies, time) {
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive || !isHeavy(e.kind) || e.windup < 0) continue;
      const atk = e.def.attack;
      const frac = U.clamp(e.windupT / atk.windup, 0, 1);
      const locked = e.windupT > atk.telegraphLock;
      const x = e.windupX, y = e.windupY, R = atk.radius;
      const pal = telegraphPalette(e);
      const cR = pal.r, cG = pal.g, cB = pal.b;
      ctx.save();
      ctx.translate(x, y);
      // warning glow
      const pulse = 0.5 + 0.5 * Math.sin(time * 22);
      const g = ctx.createRadialGradient(0, 0, R * 0.15, 0, 0, R);
      g.addColorStop(0, 'rgba(' + cR + ',' + cG + ',' + cB + ',' + (0.10 + 0.20 * frac).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(' + cR + ',' + cG + ',' + cB + ',0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
      // danger zone fill grows with windup
      ctx.fillStyle = 'rgba(' + cR + ',' + cG + ',' + cB + ',' + (0.10 + 0.12 * frac * pulse).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, 0, R * frac, 0, TAU); ctx.fill();
      // progress arc
      ctx.strokeStyle = pal.arc;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, R - 6, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
      ctx.stroke();
      // crosshair ticks
      ctx.strokeStyle = pal.tick;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-10, 0); ctx.lineTo(10, 0);
      ctx.moveTo(0, -10); ctx.lineTo(0, 10);
      ctx.stroke();
      if (locked) {
        // inner "locked" ring snaps tight
        ctx.strokeStyle = 'rgba(' + pal.lock + ',' + (0.4 + 0.5 * pulse).toFixed(3) + ')';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(0, 0, R * 0.3, 0, TAU); ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawHitOverlay(ctx, e) {
    if (e.hitFlash <= 0.01) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(255,240,220,' + (0.5 * e.hitFlash).toFixed(3) + ')';
    ctx.beginPath();
    ctx.arc(0, 0, e.r + 2, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // --- Wraith: floating spectral spellcaster ---
  function drawWraith(ctx, e, time) {
    const t = time + e.phase * 3;
    const bob = Math.sin(t * 3.4) * 2.4;
    const combat = e.state === 'combat';
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.beginPath(); ctx.ellipse(2, 7, 15, 9, 0, 0, TAU); ctx.fill();
    ctx.rotate(e.angle);
    ctx.translate(0, bob * 0.4);
    // trailing cloak wisps
    for (let i = 0; i < 3; i++) {
      const w = 1 - i * 0.22;
      const sway = Math.sin(t * 4.2 + i * 1.3) * 4;
      ctx.fillStyle = 'rgba(120,84,210,' + (0.24 * w).toFixed(3) + ')';
      ctx.beginPath();
      ctx.moveTo(-6, -7 * w);
      ctx.quadraticCurveTo(-18 - 5 * w, sway - 8 * w, -28 - 6 * w, sway * 0.4);
      ctx.quadraticCurveTo(-17, sway + 8 * w, -6, 7 * w);
      ctx.closePath(); ctx.fill();
    }
    // spectral cloak body
    const bg = ctx.createLinearGradient(-16, 0, 12, 0);
    bg.addColorStop(0, 'rgba(46,32,86,0.9)');
    bg.addColorStop(0.6, '#5b3fa0');
    bg.addColorStop(1, '#8662c9');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(-16, -4);
    ctx.quadraticCurveTo(-10, -13, 0, -12.5);
    ctx.lineTo(8, -10);
    ctx.quadraticCurveTo(14, -5, 13, 0);
    ctx.quadraticCurveTo(14, 5, 8, 10);
    ctx.lineTo(0, 12.5);
    ctx.quadraticCurveTo(-10, 13, -16, 4);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(16,8,34,0.8)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // hood
    const hg = ctx.createRadialGradient(1, -3, 1, 4, 0, 10);
    hg.addColorStop(0, '#a98bff');
    hg.addColorStop(0.55, '#6b4fb3');
    hg.addColorStop(1, '#372560');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(4, 0, 9.2, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(10,4,26,0.85)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // hood rim
    ctx.strokeStyle = 'rgba(214,196,255,0.7)';
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.arc(4, 0, 7.2, -2.0, -0.6); ctx.stroke();
    ctx.beginPath(); ctx.arc(4, 0, 7.2, 0.6, 2.0); ctx.stroke();
    // face void + glowing eyes
    ctx.fillStyle = '#100828';
    ctx.beginPath(); ctx.ellipse(7.2, 0, 4.5, 5.1, 0, 0, TAU); ctx.fill();
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const eyePulse = 0.7 + 0.3 * Math.sin(t * 5.4);
    const eg = ctx.createRadialGradient(9, 0, 0.4, 9, 0, 10);
    eg.addColorStop(0, 'rgba(214,190,255,' + (0.6 * eyePulse).toFixed(3) + ')');
    eg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = eg; ctx.beginPath(); ctx.arc(9, 0, 10, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle = combat ? '#ffffff' : '#d6c8ff';
    ctx.beginPath(); ctx.ellipse(8.9, -2.3, 1.5, 1.9, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(8.9, 2.3, 1.5, 1.9, 0, 0, TAU); ctx.fill();
    // spectral hand and cast glow
    ctx.strokeStyle = 'rgba(160,126,255,0.7)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(4, 7); ctx.quadraticCurveTo(10, 9, 14, 5); ctx.stroke();
    if (e.flash > 0.01) {
      const f = Math.min(1, e.flash);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const og = ctx.createRadialGradient(17, 4, 0.5, 17, 4, 14 + 8 * f);
      og.addColorStop(0, 'rgba(255,255,255,' + (0.9 * f).toFixed(3) + ')');
      og.addColorStop(0.35, 'rgba(169,140,255,' + (0.8 * f).toFixed(3) + ')');
      og.addColorStop(1, 'rgba(120,80,255,0)');
      ctx.fillStyle = og; ctx.beginPath(); ctx.arc(17, 4, 14 + 8 * f, 0, TAU); ctx.fill();
      ctx.restore();
    }
    drawHitOverlay(ctx, e);
    ctx.restore();
  }

  // --- Skeleton: bone warrior hurling shards from a bone focus ---
  function drawSkeleton(ctx, e, time) {
    const t = time + e.phase;
    const combat = e.state === 'combat';
    const moveK = e.moving ? 1 : 0;
    const bob = Math.sin(t * 9) * 1.1 * moveK + Math.sin(t * 1.7) * 0.4;
    const swing = Math.sin(t * 9) * 5 * moveK;
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath(); ctx.ellipse(3, 7, 16, 10.5, 0, 0, TAU); ctx.fill();
    ctx.rotate(e.angle);
    ctx.translate(bob * 0.2, 0);
    // legs — bone greaves
    for (let s = -1; s <= 1; s += 2) {
      const stride = s > 0 ? swing : -swing;
      ctx.save();
      ctx.translate(stride, s * 5.8);
      ctx.fillStyle = '#241f18';
      U.roundRect(ctx, -7, -4.2, 17, 8.4, 3.6); ctx.fill();
      ctx.fillStyle = '#9c9278';
      U.roundRect(ctx, 2, -3.2, 8, 6.4, 2.6); ctx.fill();
      ctx.strokeStyle = 'rgba(10,8,5,0.8)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(4, -2.2); ctx.lineTo(8, -2.2); ctx.moveTo(4, 2.2); ctx.lineTo(8, 2.2); ctx.stroke();
      ctx.restore();
    }
    // tattered tabard at back
    ctx.fillStyle = '#3c3426';
    ctx.beginPath();
    ctx.moveTo(-13, -9); ctx.lineTo(-19 - Math.sin(t * 3) * 2, -2); ctx.lineTo(-16, 3); ctx.lineTo(-20, 9); ctx.lineTo(-10, 10); ctx.lineTo(-8, -10);
    ctx.closePath(); ctx.fill();
    // torso — bone ribcage
    const tg = ctx.createLinearGradient(-9, -11, 9, 11);
    tg.addColorStop(0, '#b7ab8c');
    tg.addColorStop(0.5, '#cbc0a4');
    tg.addColorStop(1, '#7a7060');
    ctx.fillStyle = tg;
    U.roundRect(ctx, -9, -11, 17, 22, 6.5); ctx.fill();
    ctx.strokeStyle = 'rgba(14,11,6,0.85)';
    ctx.lineWidth = 1.6;
    U.roundRect(ctx, -9, -11, 17, 22, 6.5); ctx.stroke();
    // ribs
    ctx.strokeStyle = 'rgba(40,32,20,0.8)';
    ctx.lineWidth = 1.7;
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath();
      ctx.arc(-1, k * 4.2, 7.4, -0.85, 0.85);
      ctx.stroke();
    }
    // shoulder bones
    for (let s = -1; s <= 1; s += 2) {
      ctx.fillStyle = '#e2d7bc';
      ctx.beginPath(); ctx.arc(-1, s * 9.6, 4.6, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(40,32,20,0.8)';
      ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = combat ? '#ff5a3a' : '#d9a24b';
      ctx.beginPath(); ctx.arc(-1, s * 9.6, 1.6, 0, TAU); ctx.fill();
    }
    // skull head
    ctx.fillStyle = '#15110b';
    ctx.beginPath(); ctx.arc(3, 0, 9.8, 0, TAU); ctx.fill();
    const hg = ctx.createRadialGradient(1, -3, 1, 3, 0, 9.2);
    hg.addColorStop(0, '#f4ecd4');
    hg.addColorStop(0.6, '#d9cdb0');
    hg.addColorStop(1, '#8b8068');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(3, 0, 8.4, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(30,22,12,0.85)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // brow + cheek lines
    ctx.strokeStyle = 'rgba(30,22,12,0.7)';
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-1, -5.6); ctx.quadraticCurveTo(3, -7, 7, -4.4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-1, 5.6); ctx.quadraticCurveTo(3, 7, 7, 4.4); ctx.stroke();
    // eye sockets
    ctx.fillStyle = '#0c0804';
    ctx.beginPath(); ctx.ellipse(6.2, -2.9, 2.6, 3.1, 0.35, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(6.2, 2.9, 2.6, 3.1, -0.35, 0, TAU); ctx.fill();
    // glowing embers in sockets
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const ep = 0.65 + 0.35 * Math.sin(t * 4.8);
    const eyeCol = combat ? '#ff7a3a' : '#ffc66a';
    ctx.fillStyle = eyeCol;
    ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.arc(6.5, -2.7, 1.4, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(6.5, 2.7, 1.4, 0, TAU); ctx.fill();
    const eg = ctx.createRadialGradient(6.4, 0, 0.5, 6.4, 0, 10);
    eg.addColorStop(0, 'rgba(255,160,80,' + (0.45 * ep).toFixed(3) + ')');
    eg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = eg; ctx.beginPath(); ctx.arc(6.4, 0, 10, 0, TAU); ctx.fill();
    ctx.restore();
    // jaw
    ctx.fillStyle = '#231c12';
    U.roundRect(ctx, 5.5, -3.8, 4.4, 7.6, 1.6); ctx.fill();
    ctx.strokeStyle = 'rgba(240,232,214,0.8)';
    ctx.lineWidth = 1;
    for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(6.3, k * 2.2); ctx.lineTo(9.2, k * 2.2); ctx.stroke(); }
    // bone focus club
    ctx.fillStyle = '#231c12';
    U.roundRect(ctx, 6, 7.6, 24, 4.6, 2); ctx.fill();
    ctx.fillStyle = '#e2d7bc';
    U.roundRect(ctx, 24, 5.8, 11, 8.2, 3); ctx.fill();
    ctx.strokeStyle = 'rgba(30,22,12,0.8)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.fillStyle = combat ? '#ff5a3a' : '#d9a24b';
    ctx.beginPath(); ctx.arc(29.4, 9.9, 1.6, 0, TAU); ctx.fill();
    // cast flash
    if (e.flash > 0.01) {
      const f = Math.min(1, e.flash);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const og = ctx.createRadialGradient(34, 9.9, 0.5, 34, 9.9, 12 + 8 * f);
      og.addColorStop(0, 'rgba(255,250,235,' + (0.9 * f).toFixed(3) + ')');
      og.addColorStop(0.4, 'rgba(230,215,180,' + (0.8 * f).toFixed(3) + ')');
      og.addColorStop(1, 'rgba(200,170,100,0)');
      ctx.fillStyle = og; ctx.beginPath(); ctx.arc(34, 9.9, 12 + 8 * f, 0, TAU); ctx.fill();
      ctx.restore();
    }
    drawHitOverlay(ctx, e);
    ctx.restore();
  }

  // --- Cultist: hooded crimson spellcaster ---
  function drawCultist(ctx, e, time) {
    const t = time + e.phase;
    const combat = e.state === 'combat';
    const moveK = e.moving ? 1 : 0;
    const bob = Math.sin(t * 9) * 1.1 * moveK + Math.sin(t * 1.7) * 0.4;
    const swing = Math.sin(t * 9) * 5 * moveK;
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath(); ctx.ellipse(3, 7, 16, 10.5, 0, 0, TAU); ctx.fill();
    ctx.rotate(e.angle);
    ctx.translate(bob * 0.2, 0);
    // boots / robe hem
    for (let s = -1; s <= 1; s += 2) {
      const stride = s > 0 ? swing : -swing;
      ctx.save();
      ctx.translate(stride, s * 5.8);
      ctx.fillStyle = '#1d1015';
      U.roundRect(ctx, -7, -4.2, 16, 8.4, 3.6); ctx.fill();
      ctx.fillStyle = '#482029';
      U.roundRect(ctx, 2, -3.4, 7.5, 6.8, 2.6); ctx.fill();
      ctx.restore();
    }
    // ragged cloak trailing
    ctx.fillStyle = '#3a141c';
    ctx.beginPath();
    ctx.moveTo(-13, -9);
    ctx.lineTo(-20 - Math.sin(t * 3) * 2.2, -2.4);
    ctx.lineTo(-16, 3);
    ctx.lineTo(-21, 9.6);
    ctx.lineTo(-10, 10.6);
    ctx.lineTo(-8, -10);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#5b202b';
    ctx.beginPath();
    ctx.moveTo(-12, -7);
    ctx.lineTo(-16.5, 0);
    ctx.lineTo(-12.5, 8);
    ctx.lineTo(-9, -8);
    ctx.closePath(); ctx.fill();
    // robe torso
    const tg = ctx.createLinearGradient(-9, -11, 9, 11);
    tg.addColorStop(0, '#632431');
    tg.addColorStop(0.5, '#8d3444');
    tg.addColorStop(1, '#4b1c27');
    ctx.fillStyle = tg;
    U.roundRect(ctx, -9, -11, 17, 22, 6.5); ctx.fill();
    ctx.strokeStyle = 'rgba(12,4,7,0.88)';
    ctx.lineWidth = 1.6;
    U.roundRect(ctx, -9, -11, 17, 22, 6.5); ctx.stroke();
    // crimson sash / emblem
    ctx.strokeStyle = '#e8b98b';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-8, -6); ctx.quadraticCurveTo(1, -3.5, 8, -6); ctx.stroke();
    ctx.fillStyle = combat ? '#ff6b8e' : '#d9a24b';
    ctx.beginPath(); ctx.arc(1, 1, 3.1, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(20,6,10,0.8)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // shoulder mantle
    for (let s = -1; s <= 1; s += 2) {
      ctx.fillStyle = '#2b0e14';
      ctx.beginPath(); ctx.arc(-1, s * 9.7, 5.6, 0, TAU); ctx.fill();
      ctx.fillStyle = '#5b202b';
      ctx.beginPath(); ctx.arc(-1, s * 9.7, 4.2, 0, TAU); ctx.fill();
    }
    // hood
    ctx.fillStyle = '#1e0b10';
    ctx.beginPath(); ctx.arc(3, 0, 9.7, 0, TAU); ctx.fill();
    const hg = ctx.createRadialGradient(0.5, -3.4, 1, 3, 0, 9);
    hg.addColorStop(0, '#7a2a3a');
    hg.addColorStop(1, '#3b131d');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(3, 0, 8.3, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(10,4,7,0.85)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // hood trim
    ctx.strokeStyle = '#e8b98b';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(3, 0, 6.9, -2.05, -0.55); ctx.stroke();
    ctx.beginPath(); ctx.arc(3, 0, 6.9, 0.55, 2.05); ctx.stroke();
    // shadowed face
    ctx.fillStyle = '#0c0507';
    ctx.beginPath(); ctx.ellipse(6.4, 0, 4.4, 4.8, 0, 0, TAU); ctx.fill();
    // glowing eyes
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const ep = 0.7 + 0.3 * Math.sin(t * 5.6);
    const eg = ctx.createRadialGradient(8.2, 0, 0.4, 8.2, 0, 10);
    eg.addColorStop(0, 'rgba(255,110,150,' + (0.55 * ep).toFixed(3) + ')');
    eg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = eg; ctx.beginPath(); ctx.arc(8.2, 0, 10, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle = combat ? '#ffb0c4' : '#ff8fae';
    ctx.beginPath(); ctx.ellipse(7.8, -2.1, 1.4, 1.8, 0.3, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(7.8, 2.1, 1.4, 1.8, -0.3, 0, TAU); ctx.fill();
    // arm + hand with ember charm
    ctx.strokeStyle = '#5b202b';
    ctx.lineWidth = 5.2;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-1, 9.2); ctx.lineTo(12, 6.4); ctx.stroke();
    ctx.fillStyle = '#2b0e14';
    ctx.beginPath(); ctx.arc(14, 5.8, 3.5, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#e8b98b';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(14, 5.8, 2.3, 0, TAU); ctx.stroke();
    // cast glow
    if (e.flash > 0.01) {
      const f = Math.min(1, e.flash);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const og = ctx.createRadialGradient(19, 5.8, 0.5, 19, 5.8, 12 + 8 * f);
      og.addColorStop(0, 'rgba(255,240,245,' + (0.9 * f).toFixed(3) + ')');
      og.addColorStop(0.4, 'rgba(255,107,142,' + (0.85 * f).toFixed(3) + ')');
      og.addColorStop(1, 'rgba(200,40,90,0)');
      ctx.fillStyle = og; ctx.beginPath(); ctx.arc(19, 5.8, 12 + 8 * f, 0, TAU); ctx.fill();
      ctx.restore();
    }
    drawHitOverlay(ctx, e);
    ctx.restore();
  }

  // --- Golem: hulking stone construct with a glowing rune core ---
  function drawGolem(ctx, e, time) {
    const t = time + e.phase;
    const combat = e.state === 'combat';
    const charging = e.windup >= 0;
    const frac = charging ? U.clamp(e.windupT / e.def.attack.windup, 0, 1) : 0;
    const stepBob = Math.sin(t * 4.2) * 0.8 * (e.moving ? 1 : 0.3);
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.fillStyle = 'rgba(0,0,0,0.48)';
    ctx.beginPath(); ctx.ellipse(4, 11, 27, 19, 0, 0, TAU); ctx.fill();
    ctx.rotate(e.angle);
    ctx.translate(0, stepBob);
    // heavy stone legs
    for (let s = -1; s <= 1; s += 2) {
      ctx.fillStyle = '#16130e';
      U.roundRect(ctx, -19, s * 13 - 7.5, 34, 15, 6); ctx.fill();
      const lg = ctx.createLinearGradient(0, s * 13 - 7.5, 0, s * 13 + 7.5);
      lg.addColorStop(0, '#6b6557');
      lg.addColorStop(0.55, '#514c40');
      lg.addColorStop(1, '#38342c');
      ctx.fillStyle = lg;
      U.roundRect(ctx, -17, s * 13 - 6.5, 30, 13, 5); ctx.fill();
      ctx.strokeStyle = 'rgba(12,10,7,0.85)';
      ctx.lineWidth = 1.7;
      U.roundRect(ctx, -17, s * 13 - 6.5, 30, 13, 5); ctx.stroke();
      // cracks
      ctx.strokeStyle = 'rgba(18,15,10,0.55)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-8, s * 13 - 5.4); ctx.lineTo(-4, s * 13 - 1); ctx.lineTo(-7, s * 13 + 3);
      ctx.moveTo(4, s * 13 - 4.4); ctx.lineTo(7, s * 13 + 0.4); ctx.lineTo(11, s * 13 + 2);
      ctx.stroke();
      // moss patch
      ctx.fillStyle = 'rgba(86,120,72,0.4)';
      ctx.beginPath(); ctx.ellipse(8, s * 13 + 2.6, 6, 3, 0, 0, TAU); ctx.fill();
    }
    // back rubble pack
    ctx.fillStyle = '#2e2b25';
    U.roundRect(ctx, -19, -11, 12, 22, 5); ctx.fill();
    ctx.strokeStyle = 'rgba(10,8,5,0.8)';
    ctx.lineWidth = 1.5; ctx.stroke();
    // shoulder boulders
    for (let s = -1; s <= 1; s += 2) {
      ctx.fillStyle = '#191610';
      ctx.beginPath(); ctx.arc(-3, s * 20, 11, 0, TAU); ctx.fill();
      const sg = ctx.createRadialGradient(-6, s * 20 - 3, 1, -3, s * 20, 10.5);
      sg.addColorStop(0, '#8d8673');
      sg.addColorStop(0.55, '#5c564a');
      sg.addColorStop(1, '#35312a');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(-3, s * 20, 9.6, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(10,8,5,0.88)';
      ctx.lineWidth = 1.8; ctx.stroke();
      // rune band on pauldron
      ctx.strokeStyle = charging ? '#ff8a44' : (combat ? '#ffb066' : '#9ab0c6');
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(-3, s * 20, 6.2, -0.9, 0.9); ctx.stroke();
      // moss
      ctx.fillStyle = 'rgba(86,120,72,0.32)';
      ctx.beginPath(); ctx.ellipse(-9, s * 20 + 3, 4, 2.2, 0, 0, TAU); ctx.fill();
    }
    // torso boulder
    const tg = ctx.createLinearGradient(-14, -18, 12, 18);
    tg.addColorStop(0, '#4a453a');
    tg.addColorStop(0.5, '#736c5d');
    tg.addColorStop(1, '#403c33');
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.moveTo(-15, -16);
    ctx.lineTo(5, -19);
    ctx.lineTo(14, -11);
    ctx.lineTo(14, 11);
    ctx.lineTo(5, 19);
    ctx.lineTo(-15, 16);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(10,8,5,0.92)';
    ctx.lineWidth = 2.2; ctx.stroke();
    // stone seams / cracks
    ctx.strokeStyle = 'rgba(18,15,10,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-8, -14); ctx.lineTo(-6, -4); ctx.lineTo(-9, 2); ctx.lineTo(-7, 12);
    ctx.moveTo(3, -17); ctx.lineTo(4, -6); ctx.lineTo(7, 4); ctx.lineTo(5, 16);
    ctx.stroke();
    // chest rune core
    const coreCol = charging ? '#ff5a3a' : (combat ? '#ff9a4a' : '#9bc6e6');
    const corePulse = 0.55 + 0.45 * Math.sin(t * (charging ? 20 : 4));
    const cg = ctx.createRadialGradient(8, 0, 0.5, 8, 0, 11);
    cg.addColorStop(0, '#fffdf0');
    cg.addColorStop(0.3, coreCol);
    cg.addColorStop(1, 'rgba(255,80,40,0)');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(8, 0, 11 + (charging ? 5 * frac : 0), 0, TAU); ctx.fill();
    ctx.fillStyle = charging ? '#ffe0c0' : coreCol;
    ctx.beginPath(); ctx.arc(8, 0, 4 + (charging ? 2 * frac : 0), 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(40,20,10,0.7)';
    ctx.lineWidth = 1.2; ctx.stroke();
    // outer halo
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const chalo = ctx.createRadialGradient(8, 0, 4, 8, 0, 22 + 7 * corePulse + (charging ? 12 * frac : 0));
    chalo.addColorStop(0, charging ? 'rgba(255,120,80,' + (0.34 + 0.3 * frac).toFixed(3) + ')' : (combat ? 'rgba(255,150,80,' + (0.26 * corePulse).toFixed(3) + ')' : 'rgba(130,200,240,' + (0.22 * corePulse).toFixed(3) + ')'));
    chalo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = chalo;
    ctx.beginPath(); ctx.arc(8, 0, 22 + 7 * corePulse + (charging ? 12 * frac : 0), 0, TAU); ctx.fill();
    ctx.restore();
    // head stone block with rune slit
    ctx.fillStyle = '#29251e';
    U.roundRect(ctx, 4, -7.4, 13, 14.8, 4.2); ctx.fill();
    ctx.fillStyle = '#57503f';
    U.roundRect(ctx, 6, -5.4, 9, 10.8, 3.2); ctx.fill();
    ctx.strokeStyle = 'rgba(10,8,5,0.8)';
    ctx.lineWidth = 1.4; ctx.stroke();
    const slitCol = charging ? '#ffd9a0' : (combat ? '#ff6b3a' : '#9ac9ff');
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const shalo = ctx.createRadialGradient(13.5, 0, 1, 13.5, 0, 14);
    shalo.addColorStop(0, charging ? 'rgba(255,210,150,' + (0.4 + 0.3 * frac).toFixed(3) + ')' : (combat ? 'rgba(255,90,60,' + (0.4 + 0.2 * Math.sin(t * 7)).toFixed(3) + ')' : 'rgba(130,200,255,0.3)'));
    shalo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shalo; ctx.beginPath(); ctx.arc(13.5, 0, 14, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle = slitCol;
    U.roundRect(ctx, 12, -3.2, 2.8, 6.4, 1.2); ctx.fill();
    // massive stone fist arm
    ctx.fillStyle = '#34302a';
    U.roundRect(ctx, 5, 8.6, 27, 10, 3.4); ctx.fill();
    const ag = ctx.createLinearGradient(0, 8.6, 0, 18.6);
    ag.addColorStop(0, '#7d7665');
    ag.addColorStop(1, '#4b463c');
    ctx.fillStyle = ag;
    U.roundRect(ctx, 8, 10, 22, 7.2, 2.8); ctx.fill();
    ctx.strokeStyle = 'rgba(10,8,5,0.85)';
    ctx.lineWidth = 1.5; ctx.stroke();
    // knuckle runes
    ctx.fillStyle = charging ? '#ffb066' : '#d9a24b';
    for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(22 + k * 3.4, 13.6, 1.1, 0, TAU); ctx.fill(); }
    // charging glow on fist
    if (charging) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(35, 13.6, 0, 35, 13.6, 14 + 14 * frac);
      g.addColorStop(0, 'rgba(255,200,140,' + (0.85 * frac).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,90,50,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(35, 13.6, 14 + 14 * frac, 0, TAU); ctx.fill();
      ctx.restore();
    }
    // cast glow at fist
    if (e.flash > 0.01) {
      const f = Math.min(1, e.flash);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(37, 13.6, 0.5, 37, 13.6, 11 + 8 * f);
      g.addColorStop(0, 'rgba(255,255,235,' + (0.9 * f).toFixed(3) + ')');
      g.addColorStop(0.45, 'rgba(255,160,90,' + (0.75 * f).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,80,40,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(37, 13.6, 11 + 8 * f, 0, TAU); ctx.fill();
      ctx.restore();
    }
    drawHitOverlay(ctx, e);
    ctx.restore();
  }

  // --- Lich: crowned skeletal archmage mini-boss ---
  function drawLich(ctx, e, time) {
    const t = time + e.phase * 2;
    const combat = e.state === 'combat';
    const charging = e.windup >= 0;
    const frac = charging ? U.clamp(e.windupT / e.def.attack.windup, 0, 1) : 0;
    const bob = Math.sin(t * 3.0) * 2.6;
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath(); ctx.ellipse(4, 13, 30, 21, 0, 0, TAU); ctx.fill();
    ctx.rotate(e.angle);
    ctx.translate(0, bob * 0.5);
    // trailing spectral robe wisps
    for (let i = 0; i < 4; i++) {
      const w = 1 - i * 0.18;
      const sway = Math.sin(t * 3.8 + i * 1.2) * 5;
      ctx.fillStyle = 'rgba(84,54,170,' + (0.3 * w).toFixed(3) + ')';
      ctx.beginPath();
      ctx.moveTo(-12, -10 * w);
      ctx.quadraticCurveTo(-25 - 6 * w, sway - 10 * w, -37 - 7 * w, sway * 0.4);
      ctx.quadraticCurveTo(-24, sway + 10 * w, -12, 10 * w);
      ctx.closePath(); ctx.fill();
    }
    // robe torso
    const tg = ctx.createLinearGradient(-18, 0, 14, 0);
    tg.addColorStop(0, '#20163f');
    tg.addColorStop(0.55, '#3f2b73');
    tg.addColorStop(1, '#6346a6');
    ctx.fillStyle = tg;
    U.roundRect(ctx, -18, -16, 30, 32, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(8,4,20,0.9)';
    ctx.lineWidth = 2.1;
    U.roundRect(ctx, -18, -16, 30, 32, 10); ctx.stroke();
    // robe trim gold
    ctx.strokeStyle = '#e7c27a';
    ctx.lineWidth = 1.9;
    ctx.beginPath(); ctx.moveTo(-15.4, -13.2); ctx.quadraticCurveTo(-12, 0, -15.4, 13.2); ctx.stroke();
    // chest runes
    ctx.fillStyle = '#e7c27a';
    ctx.beginPath(); ctx.arc(1, -4.4, 1.5, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(1, 4.4, 1.5, 0, TAU); ctx.fill();
    ctx.fillStyle = charging ? '#ffffff' : '#d6bfff';
    ctx.beginPath(); ctx.arc(1, 0, 2.6, 0, TAU); ctx.fill();
    // shoulders
    for (let s = -1; s <= 1; s += 2) {
      ctx.fillStyle = '#170e2e';
      ctx.beginPath(); ctx.arc(-4, s * 14.4, 7.6, 0, TAU); ctx.fill();
      const sg = ctx.createRadialGradient(-7, s * 14.4 - 2, 1, -4, s * 14.4, 7);
      sg.addColorStop(0, '#7a61c4');
      sg.addColorStop(1, '#39286c');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(-4, s * 14.4, 6.4, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#e7c27a';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(-4, s * 14.4, 5.2, 0.3, 2.8, s > 0); ctx.stroke();
    }
    // skull head
    ctx.fillStyle = '#120b24';
    ctx.beginPath(); ctx.arc(6, 0, 11, 0, TAU); ctx.fill();
    const hg = ctx.createRadialGradient(4, -4, 1, 6, 0, 10.4);
    hg.addColorStop(0, '#f0e7cf');
    hg.addColorStop(0.6, '#cbbf9f');
    hg.addColorStop(1, '#74694f');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(6, 0, 9.4, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(26,18,8,0.85)';
    ctx.lineWidth = 1.5; ctx.stroke();
    // crown of bone-gold spikes
    for (let k = 0; k < 5; k++) {
      const ca = -2.5 + k * 0.46;
      const dirx = Math.cos(ca), diry = Math.sin(ca);
      const bx = 6 + dirx * 10.2, by = diry * 10.2;
      const tanx = -diry, tany = dirx;
      const tipx = 6 + dirx * 15.8, tipy = diry * 15.8;
      ctx.fillStyle = '#e7c27a';
      ctx.beginPath();
      ctx.moveTo(bx + tanx * 2.2, by + tany * 2.2);
      ctx.lineTo(tipx, tipy);
      ctx.lineTo(bx - tanx * 2.2, by - tany * 2.2);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(80,50,10,0.8)';
      ctx.lineWidth = 1.1; ctx.stroke();
    }
    // face shadow + eye sockets
    ctx.fillStyle = '#0c0718';
    ctx.beginPath(); ctx.ellipse(9.2, 0, 4.9, 5.6, 0, 0, TAU); ctx.fill();
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const ep = 0.6 + 0.4 * Math.sin(t * (charging ? 18 : 4.6));
    const eyeCol = charging ? '#ffffff' : '#c9a4ff';
    const eg = ctx.createRadialGradient(9.4, 0, 0.5, 9.4, 0, 13 + (charging ? 5 * frac : 0));
    eg.addColorStop(0, 'rgba(200,150,255,' + (charging ? 0.8 : 0.5 * ep).toFixed(3) + ')');
    eg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = eg; ctx.beginPath(); ctx.arc(9.4, 0, 13 + (charging ? 5 * frac : 0), 0, TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle = eyeCol;
    ctx.beginPath(); ctx.ellipse(9.2, -2.9, 1.7, 2.1, 0.25, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(9.2, 2.9, 1.7, 2.1, -0.25, 0, TAU); ctx.fill();
    // jaw
    ctx.fillStyle = '#2a2112';
    U.roundRect(ctx, 8.4, -4.6, 5.2, 9.2, 1.8); ctx.fill();
    ctx.strokeStyle = 'rgba(240,232,214,0.75)';
    ctx.lineWidth = 1;
    for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(9.2, k * 2.6); ctx.lineTo(12.6, k * 2.6); ctx.stroke(); }
    // staff arm
    ctx.strokeStyle = '#2a1f4c';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-2, 11); ctx.quadraticCurveTo(8, 12.5, 16, 7.2); ctx.stroke();
    ctx.fillStyle = '#170e2e';
    ctx.beginPath(); ctx.arc(16, 6.6, 3.8, 0, TAU); ctx.fill();
    // void staff
    ctx.strokeStyle = '#241736';
    ctx.lineWidth = 4.2;
    ctx.beginPath(); ctx.moveTo(10, 9.4); ctx.lineTo(42, 7.4); ctx.stroke();
    ctx.strokeStyle = '#e7c27a';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(15, 9.1); ctx.lineTo(38, 7.6); ctx.stroke();
    ctx.strokeStyle = '#9d7d4b';
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(42, 7.4); ctx.lineTo(46.6, 2.2); ctx.moveTo(42, 7.4); ctx.lineTo(46.6, 12.2); ctx.stroke();
    // void orb at staff tip
    const orbGlow = Math.max(charging ? 0.65 + 0.35 * frac : 0.4 + 0.2 * Math.sin(t * 3.2), e.flash);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const vg = ctx.createRadialGradient(45, 7.4, 0.5, 45, 7.4, 15 + 10 * orbGlow);
    vg.addColorStop(0, 'rgba(255,255,255,' + (0.6 + 0.3 * orbGlow).toFixed(3) + ')');
    vg.addColorStop(0.35, 'rgba(180,140,255,' + (0.5 + 0.35 * orbGlow).toFixed(3) + ')');
    vg.addColorStop(1, 'rgba(90,50,200,0)');
    ctx.fillStyle = vg; ctx.beginPath(); ctx.arc(45, 7.4, 15 + 10 * orbGlow, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#dccfff';
    ctx.beginPath(); ctx.arc(45, 7.4, 3.6 + (charging ? 2.4 * frac : 0), 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(12,8,26,0.85)';
    ctx.lineWidth = 1.3; ctx.stroke();
    // halo ring while charging
    if (charging) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(200,160,255,' + (0.3 + 0.5 * frac).toFixed(3) + ')';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(3, 0, 15 + 5 * frac, 0, TAU); ctx.stroke();
      ctx.restore();
    }
    // cast flash at orb
    if (e.flash > 0.01) {
      const f = Math.min(1, e.flash);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const fg = ctx.createRadialGradient(45, 7.4, 0.5, 45, 7.4, 18 + 12 * f);
      fg.addColorStop(0, 'rgba(255,255,255,' + (0.9 * f).toFixed(3) + ')');
      fg.addColorStop(0.4, 'rgba(180,140,255,' + (0.85 * f).toFixed(3) + ')');
      fg.addColorStop(1, 'rgba(90,50,200,0)');
      ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(45, 7.4, 18 + 12 * f, 0, TAU); ctx.fill();
      ctx.restore();
    }
    drawHitOverlay(ctx, e);
    ctx.restore();
  }

  function drawHealthBar(ctx, e) {
    if (!e.alive) return;
    if (e.state !== 'combat' && e.hpBarT <= 0) return;
    const heavy = isHeavy(e.kind);
    const w = e.kind === 'lich' ? 60 : (heavy ? 46 : 32);
    const h = 5;
    const x = e.x - w / 2;
    const y = e.y - e.r - 15;
    const frac = U.clamp(e.hp / e.maxHp, 0, 1);
    ctx.save();
    ctx.fillStyle = 'rgba(8,8,16,0.84)';
    U.roundRect(ctx, x - 1.5, y - 1.5, w + 3, h + 3, 3.5); ctx.fill();
    ctx.strokeStyle = 'rgba(160,150,190,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    const fill = e.kind === 'lich' ? (frac > 0.5 ? '#c08cff' : '#ff5d5d') : (frac > 0.5 ? '#ff9a52' : '#ff5d5d');
    ctx.fillStyle = fill;
    U.roundRect(ctx, x, y, Math.max(2, w * frac), h, 2.5); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    U.roundRect(ctx, x, y, Math.max(2, w * frac), 2, 1); ctx.fill();
    // state pip above the bar
    if (e.state === 'search') {
      ctx.fillStyle = '#ffd28a';
      ctx.font = '800 12px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', e.x, y - 9);
    } else if (e.state === 'combat') {
      if (heavy) {
        ctx.fillStyle = e.kind === 'lich' ? 'rgba(200,160,255,0.95)' : 'rgba(255,110,80,0.95)';
        ctx.beginPath();
        ctx.moveTo(e.x, y - 14);
        ctx.lineTo(e.x + 5, y - 9);
        ctx.lineTo(e.x, y - 4);
        ctx.lineTo(e.x - 5, y - 9);
        ctx.closePath(); ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(255,110,80,0.9)';
        ctx.beginPath();
        ctx.moveTo(e.x, y - 13);
        ctx.lineTo(e.x + 4.5, y - 6);
        ctx.lineTo(e.x - 4.5, y - 6);
        ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawCorpse(ctx, e, time) {
    const fade = U.clamp(1 - (e.deadT - 6) / 3, 0, 1);
    ctx.save();
    ctx.globalAlpha = fade * 0.85;
    if (e.kind === 'golem') {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.angle);
      ctx.fillStyle = '#2c2820';
      U.roundRect(ctx, -22, -16, 40, 32, 9); ctx.fill();
      ctx.fillStyle = '#57503f';
      U.roundRect(ctx, -15, -11, 24, 22, 6); ctx.fill();
      ctx.fillStyle = '#0c0a07';
      ctx.beginPath(); ctx.arc(3, 2, 7, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,150,80,0.4)';
      ctx.beginPath(); ctx.arc(3, 2, 2.6, 0, TAU); ctx.fill();
      ctx.restore();
      if (e.deadT < 5 && Math.random() < 0.12) RS.Render.spawnSmoke(e.x + (Math.random() - 0.5) * 18, e.y - 6, -Math.PI / 2, 30);
    } else if (e.kind === 'lich') {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.angle + 0.5);
      ctx.fillStyle = '#261c47';
      U.roundRect(ctx, -20, -14, 36, 28, 10); ctx.fill();
      ctx.fillStyle = '#4a3782';
      U.roundRect(ctx, -12, -9, 21, 18, 6); ctx.fill();
      ctx.fillStyle = '#e7c27a';
      ctx.beginPath(); ctx.arc(1, -2, 2, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(200,160,255,0.5)';
      ctx.beginPath(); ctx.arc(4, 0, 4, 0, TAU); ctx.fill();
      ctx.restore();
      if (e.deadT < 5 && Math.random() < 0.14) RS.Render.spawnSmoke(e.x + (Math.random() - 0.5) * 20, e.y - 6, -Math.PI / 2, 34);
    } else if (e.kind === 'wraith') {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.angle + 0.8);
      ctx.fillStyle = 'rgba(90,60,170,0.75)';
      U.roundRect(ctx, -12, -8, 22, 16, 6); ctx.fill();
      ctx.fillStyle = 'rgba(180,150,255,0.5)';
      U.roundRect(ctx, -6, -4, 12, 8, 4); ctx.fill();
      ctx.restore();
    } else {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.angle + 1.1);
      if (e.kind === 'cultist') {
        ctx.fillStyle = '#3b1620';
        U.roundRect(ctx, -13, -9, 24, 18, 7); ctx.fill();
        ctx.fillStyle = '#5b202b';
        U.roundRect(ctx, -8, -6, 13, 11, 4); ctx.fill();
        ctx.fillStyle = '#e8b98b';
        ctx.beginPath(); ctx.arc(3, 0, 2, 0, TAU); ctx.fill();
      } else {
        ctx.fillStyle = '#4a4232';
        U.roundRect(ctx, -13, -9, 24, 18, 7); ctx.fill();
        ctx.fillStyle = '#d9cdb0';
        U.roundRect(ctx, -8, -6, 13, 11, 4); ctx.fill();
        ctx.fillStyle = '#241f18';
        ctx.beginPath(); ctx.arc(8, 0, 4.6, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  Combat.prototype.drawTelegraphs = function (ctx, time) {
    drawTelegraphs(ctx, this.enemies, time);
    if (RS.Bosses && RS.Bosses.draw2D) RS.Bosses.draw2D(ctx, time);
  };

  Combat.prototype.drawEnemies = function (ctx, time) {
    const list = this.enemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.removed) continue;
      if (!e.alive) { drawCorpse(ctx, e, time); continue; }
      if (e.kind === 'wraith') drawWraith(ctx, e, time);
      else if (e.kind === 'skeleton') drawSkeleton(ctx, e, time);
      else if (e.kind === 'cultist') drawCultist(ctx, e, time);
      else if (e.kind === 'golem') drawGolem(ctx, e, time);
      else drawLich(ctx, e, time);
    }
    for (let i = 0; i < list.length; i++) {
      if (!list[i].removed) drawHealthBar(ctx, list[i]);
    }
  };

  Combat.prototype.drawProjectiles = function (ctx) {
    const shots = this.projectiles;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let i = 0; i < shots.length; i++) {
      const b = shots[i];
      if (!b.active) continue;

      // Art-pack fireball for fire spells: a big painted fireball with its
      // glowing head on the projectile and a fiery trail streaming behind.
      if (b.owner === 0 && isFireSpell(b.spell) && RS.Assets && RS.Assets.hasAnim('fx-fireball-loop')) {
        const ang = Math.atan2(b.vy, b.vx);
        // Bold scale so the fireball reads clearly next to the wizard.
        const scale = 1.12 + Math.max(0, b.r - 2.6) * 0.1;
        const pulse = 0.5 + 0.5 * Math.sin(b.t * 16);
        // The painted head sits ~36px right of the strip anchor; shifting the
        // strip left by that much lands the blazing head on the projectile.
        const headOff = 36 * scale;
        // Warm bloom halo around the fireball head.
        const gr = 40 * scale + pulse * 5;
        const rg = ctx.createRadialGradient(b.x, b.y, 1, b.x, b.y, gr);
        rg.addColorStop(0, 'rgba(255,250,214,' + (0.85 + 0.1 * pulse).toFixed(3) + ')');
        rg.addColorStop(0.3, 'rgba(255,190,90,0.5)');
        rg.addColorStop(0.65, 'rgba(255,110,36,0.24)');
        rg.addColorStop(1, 'rgba(255,70,20,0)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(b.x, b.y, gr, 0, TAU);
        ctx.fill();
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(ang);
        // Soft trailing heat glow behind the painted trail.
        const tailLen = 128 * scale;
        const lg = ctx.createLinearGradient(0, 0, -tailLen, 0);
        lg.addColorStop(0, 'rgba(255,205,120,0.42)');
        lg.addColorStop(0.5, 'rgba(255,130,55,0.2)');
        lg.addColorStop(1, 'rgba(255,80,30,0)');
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.ellipse(-tailLen * 0.45, 0, tailLen * 0.55, 21 * scale, 0, 0, TAU);
        ctx.fill();
        // Animated painted fireball strip, head riding the projectile point.
        RS.Assets.drawAnim(ctx, 'fx-fireball-loop', -headOff, 0, { scale: scale, t: b.t * 1.7, rot: 0, alpha: 1 });
        ctx.restore();
        continue;
      }

      const tailX = b.x - b.vx * 0.032;
      const tailY = b.y - b.vy * 0.032;
      // soft glow halo
      const glowR = b.r * 3.4;
      const rg = ctx.createRadialGradient(b.x, b.y, 0.5, b.x, b.y, glowR);
      rg.addColorStop(0, hexA(b.color, 0.5));
      rg.addColorStop(1, hexA(b.color, 0));
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(b.x, b.y, glowR, 0, TAU); ctx.fill();
      // tail
      ctx.globalAlpha = 0.42;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.r * 1.7 + 1;
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      // bright core streak
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = '#fff6e6';
      ctx.lineWidth = Math.max(1.2, b.r * 0.8);
      ctx.beginPath();
      ctx.moveTo(b.px + (b.x - b.px) * 0.3, b.py + (b.y - b.py) * 0.3);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      // head orb
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = b.color;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 1.15, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.6, 0, TAU); ctx.fill();
    }
    ctx.restore();
  };

  Combat.prototype.drawEffects = function (ctx, time) {
    const fxList = this.fx;
    for (let i = 0; i < fxList.length; i++) {
      const fx = fxList[i];
      const f = U.clamp(fx.t / fx.life, 0, 1);
      if (fx.type === 'slash') {
        const alpha = 1 - f;
        ctx.save();
        ctx.translate(fx.x, fx.y);
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        const spread = fx.arc * 2;
        ctx.fillStyle = hexA(fx.color, alpha * 0.16);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, fx.reach, fx.ang - fx.arc, fx.ang + fx.arc);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = hexA(fx.color, alpha * 0.85);
        ctx.lineWidth = 6 * (1 - f * 0.5) + 2;
        ctx.beginPath();
        ctx.arc(0, 0, fx.reach * 0.82, fx.ang - fx.arc, fx.ang + fx.arc);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,245,230,' + (alpha * 0.75).toFixed(3) + ')';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, fx.reach, fx.ang - fx.arc * (0.4 + 0.6 * f), fx.ang + fx.arc * (0.4 + 0.6 * f));
        ctx.stroke();
        ctx.restore();
      } else if (fx.type === 'nova') {
        const ease = 1 - Math.pow(1 - f, 3);
        const r = fx.radius * (0.15 + 0.85 * ease);
        const alpha = (1 - f) * 0.85;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = hexA(fx.color, alpha);
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(fx.x, fx.y, r, 0, TAU); ctx.stroke();
        ctx.strokeStyle = 'rgba(235,250,255,' + (alpha * 0.8).toFixed(3) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(fx.x, fx.y, r * 0.86, 0, TAU); ctx.stroke();
        const rg = ctx.createRadialGradient(fx.x, fx.y, r * 0.2, fx.x, fx.y, r);
        rg.addColorStop(0, hexA(fx.color, alpha * 0.25));
        rg.addColorStop(1, hexA(fx.color, 0));
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(fx.x, fx.y, r, 0, TAU); ctx.fill();
        ctx.restore();
      } else if (fx.type === 'meteor') {
        if (fx.exploded) continue;
        const mf = U.clamp(fx.t / fx.fall, 0, 1);
        const R = fx.radius;
        const pulse = 0.5 + 0.5 * Math.sin(time * 24);
        ctx.save();
        ctx.translate(fx.x, fx.y);
        const rg = ctx.createRadialGradient(0, 0, 2, 0, 0, R);
        rg.addColorStop(0, 'rgba(255,170,80,' + (0.18 + 0.32 * mf).toFixed(3) + ')');
        rg.addColorStop(1, 'rgba(255,90,40,0)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(255,220,150,' + (0.55 + 0.35 * mf).toFixed(3) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, R * (1 - mf * 0.55), 0, TAU); ctx.stroke();
        ctx.globalCompositeOperation = 'lighter';
        const orbR = 8 + 10 * mf;
        const og = ctx.createRadialGradient(0, 0, 0.5, 0, 0, orbR * 2.2);
        og.addColorStop(0, 'rgba(255,255,230,0.9)');
        og.addColorStop(0.4, 'rgba(255,160,70,' + (0.7 * mf + 0.2).toFixed(3) + ')');
        og.addColorStop(1, 'rgba(255,80,30,0)');
        ctx.fillStyle = og;
        ctx.beginPath(); ctx.arc(0, 0, orbR * 2.2, 0, TAU); ctx.fill();
        ctx.restore();
      } else if (fx.type === 'blast') {
        const ease = 1 - Math.pow(1 - f, 3);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = hexA(fx.color, 0.8 * (1 - f));
        ctx.lineWidth = 5 * (1 - f * 0.6) + 1;
        ctx.beginPath(); ctx.arc(fx.x, fx.y, fx.radius * (0.4 + 0.6 * ease), 0, TAU); ctx.stroke();
        const rg = ctx.createRadialGradient(fx.x, fx.y, fx.radius * 0.2, fx.x, fx.y, fx.radius * ease);
        rg.addColorStop(0, hexA(fx.color, 0.25 * (1 - f)));
        rg.addColorStop(1, hexA(fx.color, 0));
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(fx.x, fx.y, fx.radius * ease, 0, TAU); ctx.fill();
        ctx.restore();
      } else if (fx.type === 'blink') {
        const alpha = 1 - f;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        ctx.strokeStyle = hexA(fx.color, alpha * 0.75);
        ctx.lineWidth = 5 * (1 - f * 0.5) + 1;
        ctx.beginPath(); ctx.moveTo(fx.x0, fx.y0); ctx.lineTo(fx.x1, fx.y1); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,250,240,' + (alpha * 0.8).toFixed(3) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(fx.x0, fx.y0); ctx.lineTo(fx.x1, fx.y1); ctx.stroke();
        ctx.beginPath(); ctx.arc(fx.x0, fx.y0, 7 * (1 - f), 0, TAU); ctx.stroke();
        ctx.restore();
      } else if (fx.type === 'fireImpact') {
        const s = fx.scale || 0.95;
        const hasArt = RS.Assets && RS.Assets.hasAnim && RS.Assets.hasAnim('fx-fireball-impact');
        const fade = 1 - f;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const gr = 52 * s + 16 * f;
        const rg = ctx.createRadialGradient(fx.x, fx.y, 2, fx.x, fx.y, gr);
        rg.addColorStop(0, 'rgba(255,244,200,' + (0.58 * fade).toFixed(3) + ')');
        rg.addColorStop(0.42, 'rgba(255,170,72,' + (0.32 * fade).toFixed(3) + ')');
        rg.addColorStop(1, 'rgba(255,90,30,0)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(fx.x, fx.y, gr, 0, TAU); ctx.fill();
        ctx.restore();
        if (hasArt) {
          RS.Assets.drawAnim(ctx, 'fx-fireball-impact', fx.x, fx.y, { scale: s, t: fx.t, alpha: fade });
        }
      } else if (fx.type === 'lightningStrike') {
        const s = fx.scale || 0.5;
        const fade = U.clamp(1 - (f - 0.7) / 0.3, 0, 1);
        if (RS.Assets && RS.Assets.hasAnim && RS.Assets.hasAnim('fx-lightning')) {
          RS.Assets.drawAnim(ctx, 'fx-lightning', fx.x, fx.y, { scale: s, t: fx.t, alpha: fade });
        } else {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = hexA('#ffe66a', 0.75 * fade);
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(fx.x + 6, fx.y - 90 * s);
          ctx.lineTo(fx.x - 5, fx.y - 45 * s);
          ctx.lineTo(fx.x + 4, fx.y - 14);
          ctx.stroke();
          ctx.restore();
        }
      } else if (fx.type === 'lightning') {
        const alpha = 1 - f;
        const flick = 0.65 + 0.35 * Math.sin(time * 55 + fx.t * 30);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let c = 0; c < fx.chains.length; c++) {
          const pts = fx.chains[c];
          if (!pts || pts.length < 2) continue;
          ctx.strokeStyle = hexA(fx.color, alpha * 0.45 * flick);
          ctx.lineWidth = 9;
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(255,255,230,' + (alpha * 0.9).toFixed(3) + ')';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  };

  // =====================================================================
  // OSRS art pass for enemies — chunky flat-shaded sprites with dark outlines.
  // Drawn in local space (facing +x) and rotated by the enemy's heading.
  // =====================================================================
  function fr(ctx, x, y, w, h, r, fill, stroke, lw) {
    U.roundRect(ctx, x, y, w, h, r);
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1.8; ctx.stroke(); }
  }
  function fc(ctx, x, y, r, fill, stroke, lw) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1.8; ctx.stroke(); }
  }
  function limb(ctx, x0, y0, x1, y1, color, lw, out) {
    ctx.lineCap = 'round';
    ctx.strokeStyle = out; ctx.lineWidth = lw + 3;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }
  function glow(ctx, x, y, r, color, alpha) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(x, y, 0.4, x, y, r);
    g.addColorStop(0, hexA(color, alpha));
    g.addColorStop(1, hexA(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.restore();
  }

  const OUT = '#1a120a';

  function osrsEnemyArt(ctx, e, time) {
    const bob = Math.sin(time * 5 + e.phase) * 1.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const kind = e.kind;

    if (kind === 'skeleton') {
      ctx.translate(0, bob);
      // legs / feet
      limb(ctx, -7, 4, -13, 4.5, '#c9c0a4', 2.6, OUT);
      limb(ctx, -7, -4, -13, -4.5, '#c9c0a4', 2.6, OUT);
      // ribcage torso
      fr(ctx, -10, -8, 17, 16, 5, '#e6dfc4', OUT, 2);
      ctx.strokeStyle = '#8f856a'; ctx.lineWidth = 1.4;
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath(); ctx.moveTo(-6, k * 3.4); ctx.lineTo(4, k * 3.4); ctx.stroke();
      }
      // arms + shield hand
      limb(ctx, 2, -7, 9, -10, '#e6dfc4', 2.8, OUT);
      limb(ctx, 2, 7, 9, 10, '#e6dfc4', 2.8, OUT);
      // skull
      fc(ctx, 8, 0, 7.2, '#efe7cd', OUT, 2);
      fc(ctx, 10.6, -2.6, 1.5, '#241a0c');
      fc(ctx, 10.6, 2.6, 1.5, '#241a0c');
      ctx.strokeStyle = '#4a3f28'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(8, 4.4); ctx.lineTo(12.4, 4.4); ctx.stroke();
      // rusty sword (forearm)
      ctx.strokeStyle = OUT; ctx.lineWidth = 5.4;
      ctx.beginPath(); ctx.moveTo(7, 10); ctx.lineTo(26, 5); ctx.stroke();
      ctx.strokeStyle = '#cbb273'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(8, 10); ctx.lineTo(25, 5.4); ctx.stroke();
      ctx.strokeStyle = '#7a5c2e'; ctx.lineWidth = 3.6;
      ctx.beginPath(); ctx.moveTo(7, 10.6); ctx.lineTo(10.4, 9.4); ctx.stroke();
      // shield on back arm
      fc(ctx, -4, -9, 5, '#8a6c3c', OUT, 2);
      fc(ctx, -4, -9, 1.8, '#c9a15a');
    } else if (kind === 'zombie') {
      ctx.translate(0, bob * 0.5);
      // legs
      limb(ctx, -6, 5, -13, 6.6, '#6a4b33', 3.4, OUT);
      limb(ctx, -6, -5, -13, -6.6, '#6a4b33', 3.4, OUT);
      // ragged torso
      fr(ctx, -10, -9, 16, 18, 5, '#6d4c33', OUT, 2);
      ctx.fillStyle = '#3c2a1c';
      ctx.beginPath(); ctx.moveTo(-10, 7); ctx.lineTo(-5, 9.5); ctx.lineTo(-2, 7.4); ctx.lineTo(2, 9.6); ctx.lineTo(6, 8.4); ctx.lineTo(6, 9); ctx.lineTo(-10, 9); ctx.closePath(); ctx.fill();
      // outstretched arms
      limb(ctx, 3, -8, 17, -6.4, '#86b47a', 3.6, OUT);
      limb(ctx, 3, 8, 17, 6.4, '#86b47a', 3.6, OUT);
      fc(ctx, 17.6, -6.2, 2.7, '#86b47a', OUT, 1.8);
      fc(ctx, 17.6, 6.2, 2.7, '#86b47a', OUT, 1.8);
      // head
      fc(ctx, 8, 0, 7.2, '#86b47a', OUT, 2);
      fc(ctx, 10.6, -2.4, 1.5, '#241a0c');
      fc(ctx, 10.6, 2.4, 1.5, '#241a0c');
      ctx.strokeStyle = '#2f3d22'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(7, 4.4); ctx.lineTo(12.2, 4.4); ctx.stroke();
    } else if (kind === 'goblin') {
      ctx.translate(0, bob);
      limb(ctx, -5, 4, -10, 5, '#6fa84a', 2.8, OUT);
      limb(ctx, -5, -4, -10, -5, '#6fa84a', 2.8, OUT);
      fr(ctx, -8, -7, 13, 14, 4, '#7c5a35', OUT, 2);
      ctx.fillStyle = '#4e3520'; ctx.fillRect(-8, 3, 13, 4);
      // head with ears
      fc(ctx, 5, 0, 6.2, '#6fa84a', OUT, 2);
      ctx.fillStyle = '#6fa84a'; ctx.strokeStyle = OUT; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(3, -5.4); ctx.lineTo(0, -9.2); ctx.lineTo(5, -6.4); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(3, 5.4); ctx.lineTo(0, 9.2); ctx.lineTo(5, 6.4); ctx.closePath(); ctx.fill(); ctx.stroke();
      fc(ctx, 8, -2.4, 1.4, '#ffe07a');
      fc(ctx, 8, 2.4, 1.4, '#ffe07a');
      ctx.strokeStyle = '#2f3d22'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(7.4, 4.2); ctx.lineTo(10.2, 4.2); ctx.stroke();
      // spiked club
      ctx.strokeStyle = OUT; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(5, 8); ctx.lineTo(23, 8); ctx.stroke();
      ctx.strokeStyle = '#8a6234'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(6, 8); ctx.lineTo(22, 8); ctx.stroke();
      fc(ctx, 23.4, 8, 3.4, '#a98048', OUT, 1.8);
    } else if (kind === 'spider') {
      ctx.translate(0, bob * 0.7);
      // 8 legs
      for (let side = -1; side <= 1; side += 2) {
        const legs = [[-4, 8, 4, 12], [0, 4, 13, 9], [7, 3, 20, 10], [10, 0, 24, 12]];
        for (let k = 0; k < legs.length; k++) {
          const L = legs[k];
          const lx = side < 0 ? -L[0] : L[0];
          const ly = side < 0 ? -L[1] : L[1];
          limb(ctx, L[0] * 0.7, side * 5, lx + 4, ly * 1.1, '#3b2d4f', 2.4, OUT);
        }
      }
      fc(ctx, -6, 0, 9.4, '#2f2540', OUT, 2);
      fc(ctx, -7, -2, 4.2, '#463860');
      fc(ctx, 6, 0, 6.6, '#413358', OUT, 2);
      fc(ctx, 10, -2.6, 1.7, '#ff5a3c');
      fc(ctx, 10, 2.6, 1.7, '#ff5a3c');
      fc(ctx, 11, 0, 1.5, '#ff5a3c');
      ctx.strokeStyle = '#d9c9ff'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(11, 3.2); ctx.lineTo(14.6, 4.6); ctx.moveTo(11, -3.2); ctx.lineTo(14.6, -4.6); ctx.stroke();
    } else if (kind === 'raider') {
      ctx.translate(0, bob);
      limb(ctx, -6, 5, -11, 5.6, '#5c4326', 3, OUT);
      limb(ctx, -6, -5, -11, -5.6, '#5c4326', 3, OUT);
      fr(ctx, -9, -9, 15, 18, 5, '#6f4e2f', OUT, 2);
      ctx.fillStyle = '#c9a15a'; ctx.fillRect(-9, 2, 15, 3);
      // hood
      fc(ctx, 7, 0, 6.6, '#4a3020', OUT, 2);
      fc(ctx, 9, 0, 4.8, '#c9a07a');
      fc(ctx, 10.6, -2, 1.3, '#241a0c');
      fc(ctx, 10.6, 2, 1.3, '#241a0c');
      // axe
      limb(ctx, 4, 9, 21, 8, '#7a5a35', 3, OUT);
      ctx.fillStyle = '#a7a8b0'; ctx.strokeStyle = OUT; ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(19, 5.2); ctx.lineTo(26, 7.8); ctx.lineTo(23.4, 11.4); ctx.lineTo(19, 10.4);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (kind === 'cultist') {
      ctx.translate(0, bob * 1.4);
      // robe skirt
      fr(ctx, -11, -9, 17, 19, 6, '#6a1f26', OUT, 2);
      ctx.fillStyle = '#8a2e36';
      ctx.beginPath(); ctx.moveTo(-11, 7); ctx.lineTo(-11, 10.6); ctx.lineTo(-6, 8.6); ctx.lineTo(-1, 10.8); ctx.lineTo(4, 9); ctx.lineTo(6, 9); ctx.lineTo(6, 7); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#d9a23c'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(-11, 4.4); ctx.lineTo(6, 4.4); ctx.stroke();
      // hood
      fc(ctx, 4, 0, 8.2, '#8a2e36', OUT, 2);
      fc(ctx, 5.4, 0, 5.2, '#2a1014');
      fc(ctx, 8, -1.6, 1.4, '#ffd36b');
      fc(ctx, 8, 1.6, 1.4, '#ffd36b');
      glow(ctx, 8, 0, 7, '#ff9a3c', 0.5 + 0.2 * Math.sin(time * 4 + e.phase));
      // staff with ember orb
      limb(ctx, 3, 8, 27, 6, '#5a3a22', 3, OUT);
      fc(ctx, 28, 6, 3.6, '#ff8c6b', OUT, 1.8);
      glow(ctx, 28, 6, 11, '#ff7a3c', 0.55 + 0.2 * Math.sin(time * 6 + e.phase));
    } else if (kind === 'wraith') {
      ctx.translate(0, bob * 1.8);
      // spectral wisp tails
      ctx.fillStyle = 'rgba(116,90,196,0.65)';
      ctx.beginPath();
      ctx.moveTo(-8, 6);
      ctx.bezierCurveTo(-16, 14, -11, 21, -16, 26);
      ctx.bezierCurveTo(-9, 23, -3, 17, -1, 10);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-7, -5);
      ctx.bezierCurveTo(-15, -12, -11, -18, -15, -23);
      ctx.bezierCurveTo(-8, -21, -2, -14, 0, -8);
      ctx.closePath(); ctx.fill();
      // cloak
      fr(ctx, -9, -11, 19, 22, 8, '#4f3a8c', OUT, 2);
      fr(ctx, -4, -7, 11, 14, 4, '#7359c9');
      // hood
      fc(ctx, 4, 0, 7.4, '#352765', OUT, 2);
      fc(ctx, 6, 0, 4.6, '#1c1436');
      const blink = 0.7 + 0.3 * Math.sin(time * 5 + e.phase);
      fc(ctx, 8.4, -1.8, 1.4, 'rgba(220,205,255,' + blink.toFixed(3) + ')');
      fc(ctx, 8.4, 1.8, 1.4, 'rgba(220,205,255,' + blink.toFixed(3) + ')');
      glow(ctx, 4, 0, 18, '#9b7cff', 0.35 + 0.15 * Math.sin(time * 3 + e.phase));
    } else if (kind === 'golem') {
      ctx.translate(0, bob * 0.3);
      // legs
      fr(ctx, -17, -14, 11, 12, 3, '#7c7765', OUT, 2.2);
      fr(ctx, -17, 2, 11, 12, 3, '#7c7765', OUT, 2.2);
      fr(ctx, -15, -12, 8, 7, 2, '#9c9682');
      fr(ctx, -15, 5, 8, 7, 2, '#9c9682');
      // arms
      fr(ctx, 2, -18, 13, 8, 3, '#8d8876', OUT, 2.2);
      fr(ctx, 2, 10, 13, 8, 3, '#8d8876', OUT, 2.2);
      fc(ctx, 17, -14, 4.6, '#a39d88', OUT, 2);
      fc(ctx, 17, 14, 4.6, '#a39d88', OUT, 2);
      // torso
      fr(ctx, -9, -14, 21, 28, 5, '#8d8876', OUT, 2.4);
      ctx.fillStyle = '#9c9682';
      ctx.beginPath(); ctx.moveTo(-9, -14); ctx.lineTo(-2, -14); ctx.lineTo(-9, -6); ctx.closePath(); ctx.fill();
      // cracks
      ctx.strokeStyle = '#4c483c'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(-5, -8); ctx.lineTo(2, -4); ctx.lineTo(-1, 2); ctx.lineTo(4, 6); ctx.stroke();
      // head
      fr(ctx, 7, -7, 13, 14, 4, '#a39d88', OUT, 2.2);
      ctx.fillStyle = '#2a261e';
      ctx.fillRect(12, -3.6, 3.4, 2.4);
      ctx.fillRect(12, 1.2, 3.4, 2.4);
      // rune core
      const p = 0.6 + 0.4 * Math.sin(time * 3 + e.phase);
      fc(ctx, 3, 0, 3.8, 'rgba(255,170,90,' + (0.6 + 0.4 * p).toFixed(3) + ')', '#3b3020', 1.6);
      glow(ctx, 3, 0, 13, '#ff9a3c', 0.3 + 0.25 * p);
    } else if (kind === 'lich') {
      ctx.translate(0, bob * 0.8);
      // ragged cloak
      ctx.fillStyle = '#2a1e50'; ctx.strokeStyle = OUT; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-10, -10); ctx.lineTo(-17, -4); ctx.lineTo(-13, -2); ctx.lineTo(-18, 5); ctx.lineTo(-12, 7);
      ctx.lineTo(-16, 14); ctx.lineTo(-8, 11); ctx.closePath(); ctx.fill(); ctx.stroke();
      fr(ctx, -10, -11, 20, 22, 7, '#3d2c6e', OUT, 2.2);
      ctx.fillStyle = '#e7c27a';
      ctx.fillRect(-10, 3.6, 20, 2.4);
      ctx.fillStyle = '#5a47a0';
      ctx.beginPath(); ctx.moveTo(-7, -7); ctx.lineTo(2, -7); ctx.lineTo(-3, 0); ctx.closePath(); ctx.fill();
      // skull + crown
      fc(ctx, 6, 0, 7.4, '#e8e0c8', OUT, 2);
      fc(ctx, 9.2, -2.6, 1.7, '#1c1436');
      fc(ctx, 9.2, 2.6, 1.7, '#1c1436');
      fc(ctx, 9.2, -2.6, 1.0, '#c7a4ff');
      fc(ctx, 9.2, 2.6, 1.0, '#c7a4ff');
      ctx.fillStyle = '#e7c27a'; ctx.strokeStyle = OUT; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -5.2); ctx.lineTo(2.6, -8.6); ctx.lineTo(4.4, -5.8); ctx.lineTo(6.4, -9.4); ctx.lineTo(8.4, -5.8);
      ctx.lineTo(10.4, -8.6); ctx.lineTo(13, -5.2); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#4a3f28'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(6, 4.4); ctx.lineTo(11.4, 4.4); ctx.stroke();
      // void staff
      limb(ctx, 4, 9, 30, 7, '#352765', 3.2, OUT);
      fc(ctx, 32, 7, 4.2, '#c9a4ff', OUT, 1.8);
      glow(ctx, 32, 7, 14, '#b48cff', 0.5 + 0.25 * Math.sin(time * 4 + e.phase));
    } else {
      ctx.translate(0, bob);
      fc(ctx, 0, 0, 10, '#6a5a48', OUT, 2);
    }
    // brief hit flash over the whole sprite
    if (e.hitFlash > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, e.hitFlash) * 0.5;
      fc(ctx, 4, 0, 21, '#fff3d6');
      ctx.restore();
    }
  }

  function osrsCorpseArt(ctx, e, time) {
    const fade = U.clamp(1 - (e.deadT - 6) / 3, 0, 1);
    ctx.save();
    ctx.globalAlpha = fade * 0.85;
    ctx.translate(e.x, e.y);
    // flat dark shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(2, 6, e.r * 1.3, e.r * 0.75, 0, 0, TAU); ctx.fill();
    ctx.rotate(e.angle + 0.6);
    const s = (e.scale || 1) * 0.92;
    ctx.scale(s, s * 0.72);
    ctx.strokeStyle = OUT; ctx.lineWidth = 2;
    if (e.kind === 'golem') {
      fr(ctx, -18, -12, 24, 18, 5, '#7c7765', OUT, 2.2);
      fr(ctx, 4, -10, 13, 14, 4, '#a39d88', OUT, 2.2);
      fc(ctx, 12, -4, 2.6, '#ffb066');
    } else if (e.kind === 'lich') {
      fr(ctx, -16, -11, 24, 20, 7, '#3d2c6e', OUT, 2.2);
      fc(ctx, 6, -2, 6.2, '#e8e0c8', OUT, 2);
      fc(ctx, 8, -2, 1.4, '#c7a4ff');
      ctx.strokeStyle = '#e7c27a'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(0, 7); ctx.lineTo(8, 7); ctx.stroke();
    } else if (e.kind === 'wraith') {
      ctx.globalAlpha *= 0.7;
      fr(ctx, -10, -8, 22, 16, 7, '#5a4499', OUT, 2);
      fc(ctx, 6, -2, 3.2, '#c7b4ff');
    } else if (e.kind === 'spider') {
      fc(ctx, -4, 0, 8, '#2f2540', OUT, 2);
      fc(ctx, 6, 0, 5, '#413358', OUT, 2);
      ctx.strokeStyle = '#3b2d4f'; ctx.lineWidth = 2.2;
      for (let k = 0; k < 3; k++) {
        ctx.beginPath(); ctx.moveTo(-8, k * 3 - 3); ctx.lineTo(-16, k * 4 - 5); ctx.stroke();
      }
    } else if (e.kind === 'cultist') {
      fr(ctx, -11, -9, 20, 16, 6, '#6a1f26', OUT, 2);
      fc(ctx, 7, -2, 4.6, '#d8b590', OUT, 1.8);
    } else if (e.kind === 'raider') {
      fr(ctx, -11, -8, 20, 15, 6, '#6f4e2f', OUT, 2);
      fc(ctx, 7, -2, 4.8, '#c9a07a', OUT, 1.8);
    } else if (e.kind === 'goblin') {
      fr(ctx, -10, -7, 17, 13, 5, '#7c5a35', OUT, 2);
      fc(ctx, 6, -1, 4.8, '#6fa84a', OUT, 1.8);
    } else if (e.kind === 'zombie') {
      fr(ctx, -11, -8, 20, 15, 5, '#6d4c33', OUT, 2);
      fc(ctx, 7, -2, 5.2, '#86b47a', OUT, 1.8);
    } else {
      fr(ctx, -11, -8, 20, 15, 5, '#e6dfc4', OUT, 2);
      fc(ctx, 7, -2, 4.8, '#efe7cd', OUT, 1.8);
      fc(ctx, 9, -3, 1.2, '#241a0c');
    }
    ctx.restore();
  }

  // ---- Art-pack enemy characters ----
  // Every enemy kind draws from the painted character strips in the pack so all
  // of them read as pack-scale painted creatures. Kinds that have no dedicated
  // art (spider, scavenger, wraith, cultist, golem, lich) borrow the closest
  // pack body and recolour it with a translucent tint overlay to give each kind
  // its own identity while keeping the painted shading and silhouettes.
  function enemyArtStyle(e) {
    if (e.kind === 'goblin_warlord') {
      // Goblin Warlord: hulking crimson war-boss on the goblin pack body.
      return { prefix: 'goblin', idleKey: 'chars/goblin-idle', idleH: 224, cellH: 141, scale: 0.94, shadowR: 30, tint: '#c23b2e', tintAlpha: 0.40 };
    }
    if (e.kind === 'elder_treant') {
      // Elder Treant: towering moss-green forest guardian on the champion frame.
      return { prefix: 'skeleton-champion', idleKey: 'chars/skeleton-champion-idle', idleH: 256, cellH: 177, scale: 1.06, shadowR: 38, tint: '#3f8f4c', tintAlpha: 0.50 };
    }
    if (e.kind === 'wolf_matriarch') {
      // Wolf Matriarch: lean ice-blue huntress on the zombie pack body.
      return { prefix: 'zombie', idleKey: 'chars/zombie-idle', idleH: 256, cellH: 187, scale: 0.98, shadowR: 32, tint: '#6f8fc4', tintAlpha: 0.48 };
    }
    if (e.kind === 'skeleton') {
      if (e.rank === 'champion') {
        return { prefix: 'skeleton-champion', idleKey: 'chars/skeleton-champion-idle', idleH: 256, cellH: 177, scale: 0.68, shadowR: 32 };
      }
      return { prefix: 'skeleton-warrior', idleKey: 'chars/skeleton-warrior-idle', idleH: 256, cellH: 168, scale: 0.68, shadowR: 28 };
    }
    if (e.kind === 'goblin') {
      return { prefix: 'goblin', idleKey: 'chars/goblin-idle', idleH: 224, cellH: 141, scale: 0.68, shadowR: 21 };
    }
    if (e.kind === 'zombie') {
      return { prefix: 'zombie', idleKey: 'chars/zombie-idle', idleH: 256, cellH: 187, scale: 0.70, shadowR: 24 };
    }
    if (e.kind === 'spider') {
      // Quick, low-slung crawler: goblin body tinted deep violet-moss.
      return { prefix: 'goblin', idleKey: 'chars/goblin-idle', idleH: 224, cellH: 141, scale: 0.70, shadowR: 22, tint: '#4a3a72', tintAlpha: 0.46 };
    }
    if (e.kind === 'raider') {
      // Hostile scavenger: ragged zombie body tinted warm amber leather.
      return { prefix: 'zombie', idleKey: 'chars/zombie-idle', idleH: 256, cellH: 187, scale: 0.72, shadowR: 26, tint: '#a86e34', tintAlpha: 0.36 };
    }
    if (e.kind === 'wraith') {
      // Hollow wraith: spectral skeleton in pale blue-violet, slightly translucent.
      return { prefix: 'skeleton-warrior', idleKey: 'chars/skeleton-warrior-idle', idleH: 256, cellH: 168, scale: 0.70, shadowR: 26, tint: '#8fa8ff', tintAlpha: 0.52, alpha: 0.86 };
    }
    if (e.kind === 'cultist') {
      // Ash cultist: hooded zombie body tinted crimson robes.
      return { prefix: 'zombie', idleKey: 'chars/zombie-idle', idleH: 256, cellH: 187, scale: 0.70, shadowR: 25, tint: '#c0392e', tintAlpha: 0.46 };
    }
    if (e.kind === 'golem') {
      // Stone golem: large champion frame tinted weathered stone grey.
      return { prefix: 'skeleton-champion', idleKey: 'chars/skeleton-champion-idle', idleH: 256, cellH: 177, scale: 0.92, shadowR: 36, tint: '#9b9587', tintAlpha: 0.5 };
    }
    if (e.kind === 'lich') {
      // Mini-boss lich: champion frame tinted royal violet.
      return { prefix: 'skeleton-champion', idleKey: 'chars/skeleton-champion-idle', idleH: 256, cellH: 177, scale: 0.92, shadowR: 36, tint: '#7a50c4', tintAlpha: 0.5 };
    }
    return null;
  }

  function enemyArtHeight(e) {
    const st = enemyArtStyle(e);
    return st ? st.cellH * st.scale * (e.scale || 1) : 0;
  }

  // Draw a pack strip frame; tinted styles use the pre-shaded cached strip so
  // the painted shading stays visible and transparent pixels stay clean.
  function drawPackFrame(ctx, st, name, scale, frame, t, alpha) {
    const A = RS.Assets;
    const opts = { scale: scale };
    if (alpha !== undefined) opts.alpha = alpha;
    if (frame !== undefined) opts.frame = frame; else opts.t = t;
    if (st.tint) return A.drawShadedAnim(ctx, name, st.tint, st.tintAlpha, 0, 0, opts);
    return A.drawAnim(ctx, name, 0, 0, opts);
  }

  function drawArtEnemy(ctx, e, st, time, s, h) {
    const A = RS.Assets;
    if (!A || !A.hasAnim) return;
    const scale = st.scale * s;
    const baseAlpha = st.alpha !== undefined ? st.alpha : 1;
    ctx.save();
    ctx.translate(e.x, e.y);

    if (!e.alive) {
      const alpha = U.clamp(1 - (e.deadT - 2.6) * 0.13, 0.22, 1) * baseAlpha;
      if (A.hasAnim(st.prefix + '-death')) {
        drawPackFrame(ctx, st, st.prefix + '-death', scale, undefined, e.deadT, alpha);
      } else if (A.hasImage(st.idleKey)) {
        const isc = scale * st.cellH / st.idleH;
        if (st.tint) A.drawShadedAsset(ctx, st.idleKey, st.tint, st.tintAlpha, 0, 0, isc, { alpha: alpha });
        else A.drawAsset(ctx, st.idleKey, 0, 0, isc, { alpha: alpha });
      }
      ctx.restore();
      return;
    }

    let animName = null;
    let frame = 0;
    let bob = 0;
    const moving = e.moving && (Math.abs(e.vx) + Math.abs(e.vy)) > 26;
    if (e.hitAnimT > 0 && A.hasAnim(st.prefix + '-hit')) {
      animName = st.prefix + '-hit';
      frame = Math.floor(Math.max(0, 0.222 - e.hitAnimT) * 9);
    } else if (e.attackAnimT > 0 && A.hasAnim(st.prefix + '-attack')) {
      animName = st.prefix + '-attack';
      frame = Math.floor(Math.max(0, 0.444 - e.attackAnimT) * 9);
    } else if (moving) {
      const dir = Math.atan2(e.vy, e.vx);
      const sn = Math.sin(dir), cs = Math.cos(dir);
      let suffix;
      if (Math.abs(sn) > 0.5) suffix = 'front';
      else suffix = cs >= 0 ? 'right' : 'left';
      const key = st.prefix + '-walk-' + suffix;
      if (A.hasAnim(key)) {
        animName = key;
        frame = Math.floor(e.phase * 8) % 4;
      }
    }

    if (animName) {
      const a = A.getAnim(animName);
      if (a) {
        frame = U.clamp(frame, 0, a.frames - 1);
        drawPackFrame(ctx, st, animName, scale, frame, undefined, baseAlpha);
      }
    } else if (A.hasImage(st.idleKey)) {
      bob = Math.sin(time * 2.4 + e.phase) * 1.2;
      ctx.translate(0, bob);
      const isc = scale * st.cellH / st.idleH;
      if (st.tint) A.drawShadedAsset(ctx, st.idleKey, st.tint, st.tintAlpha, 0, 0, isc, { alpha: baseAlpha });
      else A.drawAsset(ctx, st.idleKey, 0, 0, isc, { alpha: baseAlpha });
    } else if (A.hasAnim(st.prefix + '-walk-front')) {
      drawPackFrame(ctx, st, st.prefix + '-walk-front', scale, 0, undefined, baseAlpha);
    }

    // Hurt flash over the torso for hit feedback.
    if (e.hitFlash > 0.05) {
      const cy = -h * 0.6;
      const rr = Math.max(30, h * 0.45);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const rg = ctx.createRadialGradient(0, cy, 2, 0, cy, rr);
      rg.addColorStop(0, 'rgba(255,110,80,' + (0.42 * e.hitFlash).toFixed(3) + ')');
      rg.addColorStop(1, 'rgba(255,60,40,0)');
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(0, cy, rr, 0, TAU); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  // Small health bar over damaged enemies. Normal enemies only get the bar;
  // targeted / elite enemies are identified by the top target bar instead of
  // floating nameplates.
  function osrsHealthPlate(ctx, e, time, zoom) {
    if (!e.alive) return;
    const z = zoom || 1;
    const cs = 1 / z;
    const s = e.scale || 1;
    const showBar = e.state === 'combat' || e.hpBarT > 0;
    if (!showBar) return;
    const ranked = e.rank === 'elite' || e.rank === 'champion' || e.rank === 'boss';
    const frac = U.clamp(e.hp / Math.max(1, e.maxHp), 0, 1);
    const h = 5;
    const s3d = !!(RS.Scene3D && RS.Scene3D.ready);
    let w;
    if (s3d) {
      const sp = RS.Scene3D.enemyScreen(e);
      if (!sp.ok) return;
      const W = RS.Scene3D._w || window.innerWidth || 1280;
      const H = RS.Scene3D._h || window.innerHeight || 800;
      // Skip plates for enemies whose head is well outside the viewport.
      if (sp.x < -30 || sp.x > W + 30 || sp.headY < -20 || sp.headY > H + 60) return;
      // Bosses get a wide bar; everyone else scales gently with size.
      w = e.rank === 'boss' ? 88 : U.clamp(Math.round(44 * s), 26, 60);
      ctx.save();
      ctx.translate(sp.x, sp.headY - 12);
    } else {
      const st = enemyArtStyle(e);
      // Screen-px height of the enemy art above its feet.
      const artTopScreen = st ? st.cellH * st.scale * s * z : e.r * s * 1.55 * z;
      // The bar sits over the enemy's head at a legible fixed screen size;
      // bosses get a wider bar so their big health pool reads clearly.
      const maxW = e.rank === 'boss' ? 88 : 60;
      w = st ? U.clamp(Math.round(st.shadowR * 2.0 * s * z), 18, maxW) : U.clamp(Math.round(e.r * 2.4 * s * z), 18, maxW);
      ctx.save();
      // Convert to screen-pixel units anchored at the enemy's feet.
      ctx.translate(e.x, e.y);
      ctx.scale(cs, cs);
      ctx.translate(0, -artTopScreen - 12);
    }
    // OSRS-style dark bar with red health fill
    ctx.fillStyle = 'rgba(14,9,5,0.92)';
    U.roundRect(ctx, -w / 2 - 1.5, -1.5, w + 3, h + 3, 2); ctx.fill();
    ctx.strokeStyle = ranked ? '#c9a45a' : 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    const fillW = Math.max(1, w * frac);
    ctx.fillStyle = frac > 0.35 ? '#e0322c' : '#ff6a4a';
    U.roundRect(ctx, -w / 2, 0, fillW, h, 1.5); ctx.fill();
    ctx.fillStyle = 'rgba(255,190,160,0.5)';
    U.roundRect(ctx, -w / 2, 0, fillW, 2, 1); ctx.fill();
    if (RS.Affixes && RS.Affixes.drawPlateExtras) RS.Affixes.drawPlateExtras(ctx, e, w, h);
    ctx.restore();
  }

  // One enemy entity for the shared y-sorted scene list (shadow + body/corpse).
  Combat.prototype.drawEnemyEntity = function (ctx, e, time) {
    if (!e || e.removed) return;
    const s = e.scale || 1;
    const st = enemyArtStyle(e);
    if (st) {
      ctx.save();
      ctx.fillStyle = 'rgba(8,5,2,0.22)';
      ctx.beginPath();
      ctx.ellipse(e.x + 2, e.y + 8 * s, st.shadowR * s * 1.35, st.shadowR * s * 0.58, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(8,5,2,0.36)';
      ctx.beginPath();
      ctx.ellipse(e.x + 2, e.y + 8 * s, st.shadowR * s, st.shadowR * s * 0.44, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
      const h = st.cellH * st.scale * s;
      drawArtEnemy(ctx, e, st, time, s, h);
      if (e.alive && (e.rank === 'boss' || e.rank === 'champion')) {
        ctx.save();
        ctx.strokeStyle = hexA(e.rankColor, 0.35 + 0.2 * Math.sin(time * 4 + e.phase));
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(e.x, e.y + 10 * s, st.shadowR * s * 1.35, st.shadowR * s * 0.6, 0, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
      return;
    }

    // Procedural art enemies (spider, raider, wraith, cultist, golem, lich).
    if (!e.alive) { osrsCorpseArt(ctx, e, time); return; }
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath();
    ctx.ellipse(e.x + 2, e.y + 10 * s, e.r * s * 1.25, e.r * s * 0.62, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.rotate(e.angle);
    ctx.scale(s, s);
    osrsEnemyArt(ctx, e, time);
    ctx.restore();
    if (e.rank === 'boss' || e.rank === 'champion') {
      ctx.save();
      ctx.strokeStyle = hexA(e.rankColor, 0.35 + 0.2 * Math.sin(time * 4 + e.phase));
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(e.x, e.y + 10 * s, e.r * s * 1.4, e.r * s * 0.7, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  };

  Combat.prototype.collectEnemies = function (list, cam, viewW, viewH) {
    const cx = cam ? cam.x + (cam.shakeX || 0) : 0;
    const cy = cam ? cam.y + (cam.shakeY || 0) : 0;
    const left = cx - viewW / 2 - 130, right = cx + viewW / 2 + 130;
    const top = cy - viewH / 2 - 260, bottom = cy + viewH / 2 + 50;
    this._viewLeft = left; this._viewRight = right;
    this._viewTop = top; this._viewBottom = bottom;
    const enemies = this.enemies;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.removed) continue;
      if (e.x > left && e.x < right && e.y > top && e.y < bottom) {
        e._draw = 'enemy';
        e._sortY = e.y + 1;
        list.push(e);
      }
    }
  };

  Combat.prototype.drawEnemyOverlays = function (ctx, time, zoom, skipTelegraph) {
    // 3D mode skips the world-space drawTelegraphs pass, so boss AoE contrast
    // (dark under-ring, crimson/amber rim, emerald safe zones) is projected
    // onto this screen-space overlay instead.
    if (!skipTelegraph && RS.Scene3D && RS.Scene3D.ready && RS.Bosses && RS.Bosses.drawTelegraphOverlay) {
      RS.Bosses.drawTelegraphOverlay(ctx, time);
    }
    const list = this.enemies;
    // Cull health plates to the camera view captured by collectEnemies so
    // off-screen enemies cost nothing on large maps.
    const hasView = this._viewLeft !== undefined;
    const left = this._viewLeft, right = this._viewRight;
    const top = this._viewTop, bottom = this._viewBottom;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.removed) continue;
      if (hasView && (e.x < left || e.x > right || e.y < top || e.y > bottom)) continue;
      osrsHealthPlate(ctx, e, time, zoom);
    }
  };

  // Standalone draw (kept for compatibility): entities then health overlays.
  Combat.prototype.drawEnemies = function (ctx, time, zoom) {
    const list = this.enemies;
    for (let i = 0; i < list.length; i++) this.drawEnemyEntity(ctx, list[i], time);
    this.drawEnemyOverlays(ctx, time, zoom);
  };

  RS.Combat = Combat;
  RS.Enemy = Enemy;
  RS.CombatUtil = { worldSegBlocked: worldSegBlocked, losClear: losClear, segCircleDist2: segCircleDist2 };
})();
