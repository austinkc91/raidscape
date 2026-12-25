/* Raidscape — dynamic raid events: supply drops (task 27).
 * Arcane supply crates drift down from the sky under a cloth canopy at random
 * open map spots mid-raid. Each drop is announced with a banner, marked on the
 * minimap/world map and with a landing ring + sky beacon, holds great loot, and
 * draws nearby camp monsters (and AI rival raiders, once present) toward it.
 * Locked vaults/keys and smashable barrels/crates are handled elsewhere (08af).
 */
(function () {
  'use strict';
  const RS = window.RS = window.RS || {};
  const U = RS.U || {};
  const TAU = Math.PI * 2;

  const FIRST_DROP_MIN = 38, FIRST_DROP_MAX = 62;   // raid seconds
  const GAP_MIN = 95, GAP_MAX = 140;
  const MAX_DROPS = 4;
  const FALL_TIME = 7.5;
  const FALL_HEIGHT = 520;
  const ATTRACT_RADIUS = 2100;
  const LANDED_LIFE = 170;   // marker fades after this if nobody loots it
  const THIEF_TRAIL_SECONDS = 25; // world-local Arcane Thief Trail lifetime

  // Route-choice supply variants: alternating per local raid drop, tinted by a
  // seed-derived parity so each raid still holds exactly two of each across
  // the four drops. No RNG draws involved — schedule and locations untouched.
  const VARIANTS = {
    wayfarer: { name: 'Wayfarer Mercy Crate', color: '#8ef0a0' },
    moonfall: { name: 'Moonfall Cache', color: '#c9a2ff' },
  };

  const state = {
    active: false,
    world: null, player: null, combat: null, lootSys: null, raid: null,
    owContainers: null, owEnemies: null,
    rng: Math.random,
    rngSeed: 0,   // exact event-stream seed for the non-consuming clone (0 = no native stream)
    rngDraws: 0,  // real draws consumed from the event stream so far
    elapsed: 0,
    nextDropAt: 0,
    dropCount: 0,
    drops: [],
    group: null,
    seq: 0,
    seedParity: 0, // derived from the raid seed; flips which variant leads
    indoor: false, // true while the frame being simulated is inside a dungeon
    incomingPending: false, // overworld cue deferred while a crate spawned underground
    pendingCueDrop: null, // drop whose deferred incoming cue is still waiting
    thiefTrail: null, // {raider, dropId, x, y, remaining} of the exact final crate looter
  };

  function clamp(v, a, b) { return U.clamp ? U.clamp(v, a, b) : Math.max(a, Math.min(b, v)); }

  function findOpenSpot(world, rng) {
    const pad = 420;
    const anchor = world.spawn || { x: world.w / 2, y: world.h / 2 };
    for (let tries = 0; tries < 90; tries++) {
      const x = pad + rng() * (world.w - pad * 2);
      const y = pad + rng() * (world.h - pad * 2);
      if (Math.hypot(x - anchor.x, y - anchor.y) < 1500) continue;
      if (world.isBlocked && world.isBlocked(x, y, 60)) continue;
      if (world.isBlocked && (world.isBlocked(x + 90, y, 30) || world.isBlocked(x - 90, y, 30) ||
          world.isBlocked(x, y + 90, 30) || world.isBlocked(x, y - 90, 30))) continue;
      if (world.campfireAt && world.campfireAt(x, y, 200)) continue;
      let nearDrop = false;
      for (let i = 0; i < state.drops.length; i++) {
        const drop = state.drops[i];
        // The seeded spot reserves space for the entire raid, even after
        // expiry. A relocated crate also needs clearance while it is live.
        const spacing = drop.originalSpot || drop;
        if (Math.hypot(spacing.x - x, spacing.y - y) < 1800 ||
            (drop.originalSpot && !drop.done && Math.hypot(drop.x - x, drop.y - y) < 1800)) {
          nearDrop = true;
          break;
        }
      }
      if (nearDrop) continue;
      return { x: x, y: y };
    }
    return null;
  }

  // ------------------------------------------------- contested first opening
  // Task 35: the naturally scheduled FIRST overworld crate may be offered as
  // an optional reachable contested opening when the original global finder
  // lands >8000u from the actual player. The move is a deterministic finite
  // sample of the player's actual legal area at 3500-8000u carrying the EXACT
  // original raw risk and chest tier, a real radius-clear direct approach and
  // an eligible existing ordinary contender inside the native attraction
  // radius. It consumes NO real RNG: the upcoming second-drop proposal window
  // is predicted with a non-consuming clone of the exact current event stream,
  // and the move only happens when the predicted legacy second selection is
  // unchanged and the moved first clears every raw proposal by >=1800. Any
  // missing authority or no qualifying spot keeps the original first.
  function eventStreamRawProposals(world) {
    if (!U.mulberry32 || !state.rngSeed || !state.rngDraws) return null;
    const c = U.mulberry32(state.rngSeed);
    for (let i = 0; i < state.rngDraws; i++) c();
    c(); // next gap draw (consumed right after the first spot)
    // First landing draws, identical order/conditionals as land():
    // coin, mana predicate (+optional quantity), prayer, restore, key.
    c(); if (c() < 0.8) c(); c(); c(); c();
    const pad = 420;
    const raw = [];
    for (let i = 0; i < 90; i++) {
      raw.push([pad + c() * (world.w - pad * 2), pad + c() * (world.h - pad * 2)]);
    }
    return raw;
  }

  // Mirrors findOpenSpot's per-proposal vetoes (spawn anchor, native padding,
  // full clearance, campfire shelter) without touching state.drops or RNG.
  function rawSpotClear(world, x, y) {
    const anchor = world.spawn || { x: world.w / 2, y: world.h / 2 };
    if (Math.hypot(x - anchor.x, y - anchor.y) < 1500) return false;
    if (world.isBlocked && (world.isBlocked(x, y, 60) || world.isBlocked(x + 90, y, 30) ||
        world.isBlocked(x - 90, y, 30) || world.isBlocked(x, y + 90, 30) || world.isBlocked(x, y - 90, 30))) return false;
    if (world.campfireAt && world.campfireAt(x, y, 200)) return false;
    return true;
  }

  function contestedFirstSpot(world, origSpot) {
    const player = state.player, lootSys = state.lootSys;
    if (!world || !player || !lootSys || !state.rngSeed) return null; // no authority
    const dist0 = Math.hypot(origSpot.x - player.x, origSpot.y - player.y);
    if (!(dist0 > 8000)) return null;
    const dz = RS.DangerZones;
    if (!dz || !dz.tierNameAt) return null;
    let origRisk = null;
    try { origRisk = dz.tierNameAt(origSpot.x, origSpot.y, world.dangerZones); } catch (e) { return null; }
    if (!origRisk || origRisk === 'safe') return null;
    const origTier = tierAt(world, origSpot.x, origSpot.y);
    const raw = eventStreamRawProposals(world);
    if (!raw) return null;
    // Keep the conservative relocation gate: the first clear proposal
    // must already clear the original anchor, which remains reserved.
    let legacySecond = null, candSecond = null;
    for (let i = 0; i < raw.length; i++) {
      const p = raw[i];
      if (!rawSpotClear(world, p[0], p[1])) continue;
      if (!candSecond) candSecond = p;
      if (Math.hypot(p[0] - origSpot.x, p[1] - origSpot.y) >= 1800) { legacySecond = p; break; }
    }
    if (!legacySecond || legacySecond !== candSecond) return null;
    // Deterministic finite golden-angle sample of the player's legal area.
    const prad = (typeof player.r === 'number' && player.r > 0) ? player.r : 24;
    const N = 360;
    const list = state.owEnemies || (state.combat && state.combat.enemies) || [];
    for (let i = 0; i < N; i++) {
      const rad = 3500 + (8000 - 3500) * (i / (N - 1));
      const ang = i * 2.399963229728653; // golden angle
      const x = player.x + Math.cos(ang) * rad, y = player.y + Math.sin(ang) * rad;
      if (x < 420 || x > world.w - 420 || y < 420 || y > world.h - 420) continue;
      if (!rawSpotClear(world, x, y)) continue;
      let risk = null;
      try { risk = dz.tierNameAt(x, y, world.dangerZones); } catch (e) { continue; }
      if (risk !== origRisk) continue;
      if (tierAt(world, x, y) !== origTier) continue;
      // Real radius-clear direct approach, sampled at <=24u with the player radius.
      const n = Math.ceil(rad / 24);
      let clear = true;
      for (let j = 0; j <= n && clear; j++) {
        const f = j / n;
        if (world.isBlocked && world.isBlocked(player.x + (x - player.x) * f, player.y + (y - player.y) * f, prad)) clear = false;
      }
      if (!clear) continue;
      // Eligible existing ordinary alive idle/patrol nonboss/nonrare monster
      // within the native attraction radius so native attraction makes real risk.
      let contenders = false;
      for (let k = 0; k < list.length; k++) {
        const en = list[k];
        if (!en || en.alive === false || en.isWorldBoss || en.isRareSpawn || (en.def && en.def.boss)) continue;
        if (en.state !== 'idle' && en.state !== 'patrol') continue;
        if (Math.hypot(en.x - x, en.y - y) < ATTRACT_RADIUS) { contenders = true; break; }
      }
      if (!contenders) continue;
      // Moved first clears every possible raw second proposal (even blocked).
      let spacing = true;
      for (let k = 0; k < raw.length; k++) {
        if (Math.hypot(raw[k][0] - x, raw[k][1] - y) < 1800) { spacing = false; break; }
      }
      if (!spacing) continue;
      return { x: x, y: y };
    }
    return null;
  }

  function tierAt(world, x, y) {
    const dz = RS.DangerZones;
    if (!dz || !dz.tierForPoint) return 2;
    try {
      const t = dz.tierForPoint(x, y, world && world.dangerZones);
      if (typeof t === 'number') return clamp(Math.round(t), 1, 4);
      if (t && typeof t.lootTierBonus === 'number') return clamp(2 + Math.round(t.lootTierBonus), 1, 4);
      if (t && typeof t.tier === 'number') return clamp(t.tier, 1, 4);
      if (t && typeof t.index === 'number') return clamp(t.index + 1, 1, 4);
    } catch (e) { /* fall through */ }
    return 2;
  }

  function banner(title, sub, color, dur) {
    if (RS.WorldLife && RS.WorldLife.showBanner) { RS.WorldLife.showBanner(title, sub, color, dur); return; }
    const el = document.getElementById('world-event-banner');
    if (!el) return;
    const tEl = el.querySelector('.web-title'), sEl = el.querySelector('.web-sub');
    if (tEl) tEl.textContent = title;
    if (sEl) sEl.textContent = sub;
    el.style.setProperty('--web-col', color);
    el.classList.remove('hidden');
    el.classList.add('show');
    setTimeout(function () { el.classList.remove('show'); el.classList.add('hidden'); }, (dur || 5) * 1000);
  }

  // Overworld incoming cue. Only valid while actually overworld: while the
  // crate spawns underground it is deferred (state.incomingPending) and fired
  // once when the player is back overworld.
  function incomingCue(drop) {
    const v = drop && drop.variantName ? VARIANTS[drop.variant] : null;
    const name = v ? v.name : 'Arcane Supply Crate';
    const sub = v
      ? (drop.variant === 'wayfarer'
          ? 'A Wayfarer Mercy Crate packed with healing bandages and mana is drifting down — marked on your map. Monsters will flock to it!'
          : 'A Moonfall Cache of storm runes and soul gems is drifting down — marked on your map. Monsters will flock to it!')
      : 'An arcane supply crate is drifting down — marked on your map. Monsters will flock to it!';
    banner(name.toUpperCase() + ' INCOMING!', sub, v ? v.color : '#7fe4ff', 6.0);
    if (RS.Audio && RS.Audio.portalOpen) RS.Audio.portalOpen();
  }

  // ------------------------------------------------------------ 3D visuals
  function mat(color, opts) {
    const o = Object.assign({ color: color, roughness: 0.8, metalness: 0.05 }, opts || {});
    return new THREE.MeshStandardMaterial(o);
  }

  function buildCrateModel() {
    const T = THREE;
    const root = new T.Group();
    const wood = mat(0x8a5a2e, { roughness: 0.82 });
    const woodDark = mat(0x5e3a1c, { roughness: 0.86 });
    const iron = mat(0x3d3a36, { roughness: 0.45, metalness: 0.55 });
    const rune = mat(0x5fd8ff, { roughness: 0.3, emissive: 0x2aa8e0, emissiveIntensity: 0.9 });

    const body = new T.Mesh(new T.BoxGeometry(62, 46, 62), wood);
    body.position.y = 23;
    body.castShadow = true; body.receiveShadow = true;
    root.add(body);
    for (let i = -1; i <= 1; i++) {
      const seam = new T.Mesh(new T.BoxGeometry(62.6, 1.6, 62.6), woodDark);
      seam.position.y = 23 + i * 13;
      root.add(seam);
    }
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {
      const post = new T.Mesh(new T.BoxGeometry(7, 48, 7), iron);
      post.position.set(c[0] * 29.5, 23, c[1] * 29.5);
      root.add(post);
    });
    [7, 39].forEach(function (yy) {
      const a = new T.Mesh(new T.BoxGeometry(64, 4.5, 64), iron);
      a.position.y = yy;
      root.add(a);
    });
    const lid = new T.Mesh(new T.BoxGeometry(66, 7, 66), woodDark);
    lid.position.y = 49;
    lid.castShadow = true;
    root.add(lid);
    const seal = new T.Mesh(new T.CylinderGeometry(9, 9, 2.2, 16), rune);
    seal.position.y = 53.4;
    root.add(seal);
    const front = new T.Mesh(new T.CylinderGeometry(8, 8, 1.6, 16), rune);
    front.rotation.x = Math.PI / 2;
    front.position.set(0, 24, 31.8);
    root.add(front);

    // Canopy: cloth dome of alternating OSRS cream / deep red panels
    const canopy = new T.Group();
    const cream = mat(0xf1e2b8, { roughness: 0.9, side: T.DoubleSide });
    const red = mat(0xb23a2e, { roughness: 0.9, side: T.DoubleSide });
    const panels = 10, R = 118;
    for (let i = 0; i < panels; i++) {
      const geo = new T.SphereGeometry(R, 6, 6, (i / panels) * TAU, TAU / panels, 0, Math.PI * 0.46);
      const m = new T.Mesh(geo, i % 2 ? red : cream);
      m.castShadow = true;
      canopy.add(m);
    }
    const rim = new T.Mesh(new T.TorusGeometry(R * 0.99, 3.2, 6, 28), woodDark);
    rim.rotation.x = Math.PI / 2;
    canopy.add(rim);
    canopy.position.y = 250;
    root.add(canopy);

    // Rigging ropes from canopy rim to crate corners
    const ropeMat = mat(0xd8c69a, { roughness: 1 });
    const ropes = [];
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {
      const top = new T.Vector3(c[0] * R * 0.7, 250, c[1] * R * 0.7);
      const bot = new T.Vector3(c[0] * 28, 52, c[1] * 28);
      const len = top.distanceTo(bot);
      const rope = new T.Mesh(new T.CylinderGeometry(1.3, 1.3, len, 5), ropeMat);
      rope.position.copy(top).add(bot).multiplyScalar(0.5);
      rope.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), top.clone().sub(bot).normalize());
      root.add(rope);
      ropes.push(rope);
    });
    root.userData.canopy = canopy;
    root.userData.ropes = ropes;
    return root;
  }

  function buildBeacon() {
    const T = THREE;
    const g = new T.Mesh(
      new T.CylinderGeometry(12, 22, 900, 18, 1, true),
      new T.MeshBasicMaterial({ color: 0x7fe4ff, transparent: true, opacity: 0.16, depthWrite: false,
        blending: T.AdditiveBlending, side: T.DoubleSide })
    );
    g.position.y = 450;
    return g;
  }

  function ensureGroup() {
    const S3 = RS.Scene3D;
    if (!window.THREE || !S3 || !S3.ready || !S3.scene) return null;
    if (!state.group) {
      state.group = new THREE.Group();
      state.group.name = 'raid-supply-drops';
    }
    if (state.group.parent !== S3.scene) S3.scene.add(state.group);
    return state.group;
  }

  function groundH(x, y) {
    const S3 = RS.Scene3D;
    return (S3 && S3.ready && S3.meshHeightRaw) ? S3.meshHeightRaw(x, y) : 0;
  }

  function disposeObj(o) {
    if (!o) return;
    if (o.parent) o.parent.remove(o);
    o.traverse(function (c) {
      if (c.geometry) c.geometry.dispose();
      if (c.material && c.material.dispose) c.material.dispose();
    });
  }

  // ------------------------------------------------------------ attraction
  function isRaider(en) {
    return !!(en && (en.isRaider || en.isAIRaider || en.isAiRaider || en.raider || en.kind === 'raider' ||
      (en.def && (en.def.raider || en.def.isRaider))));
  }

  function raiderLists(combat) {
    const out = [];
    if (combat && combat.raiders) out.push(combat.raiders);
    if (RS.AIRaiders && RS.AIRaiders.getRaiders) { try { out.push(RS.AIRaiders.getRaiders() || []); } catch (e) {} }
    if (RS.Raiders && RS.Raiders.getActive) { try { out.push(RS.Raiders.getActive() || []); } catch (e) {} }
    return out;
  }

  function attract(drop) {
    const combat = state.combat;
    let drawn = 0, raiders = 0;
    const list = state.owEnemies || (combat && combat.enemies) || [];
    for (let i = 0; i < list.length; i++) {
      const en = list[i];
      if (!en || en.alive === false || en.isWorldBoss || en.isRareSpawn || (en.def && en.def.boss)) continue;
      const raider = isRaider(en);
      const d = Math.hypot(en.x - drop.x, en.y - drop.y);
      if (d > (raider ? ATTRACT_RADIUS * 1.6 : ATTRACT_RADIUS)) continue;
      if (!raider && en.state && en.state !== 'patrol' && en.state !== 'idle') continue;
      const ang = Math.atan2(en.y - drop.y, en.x - drop.x);
      const ring = 80 + (i % 5) * 26;
      const tx = drop.x + Math.cos(ang) * ring, ty = drop.y + Math.sin(ang) * ring;
      if (raider) en.supplyDropGoal = { id: drop.id, x: tx, y: ty, until: state.elapsed + 150 };
      en._eventTarget = { x: tx, y: ty, until: state.elapsed + 150 };
      en._supplyDrop = drop.id;
      if (raider) raiders++; else drawn++;
    }
    const rl = raiderLists(combat);
    for (let L = 0; L < rl.length; L++) {
      const arr = rl[L] || [];
      for (let i = 0; i < arr.length; i++) {
        const en = arr[i];
        if (!en || en.alive === false || en.dead) continue;
        if (Math.hypot(en.x - drop.x, en.y - drop.y) > ATTRACT_RADIUS * 1.8) continue;
        en.supplyDropGoal = { id: drop.id, x: drop.x, y: drop.y, until: state.elapsed + 150 };
        en._supplyDrop = drop.id;
        // Rival raiders (task 17) roam toward goalX/goalY while goalTimer runs and
        // are not in combat, fleeing or extracting.
        if ('goalX' in en && 'goalTimer' in en && en.alive !== false &&
            en.aiState !== 'fight_player' && en.aiState !== 'flee' && en.aiState !== 'extract') {
          en.goalX = drop.x + ((i % 3) - 1) * 60;
          en.goalY = drop.y + ((i % 2) ? 60 : -60);
          en.goalTimer = Math.max(en.goalTimer || 0, 8);
        }
        raiders++;
      }
    }
    return { drawn: drawn, raiders: raiders };
  }

  function releaseAttraction(drop) {
    const combat = state.combat;
    const lists = [state.owEnemies || (combat && combat.enemies) || []].concat(raiderLists(combat));
    for (let L = 0; L < lists.length; L++) {
      const arr = lists[L] || [];
      for (let i = 0; i < arr.length; i++) {
        const en = arr[i];
        if (en && en._supplyDrop === drop.id) {
          if (en._eventTarget) en._eventTarget = null;
          en._supplyDrop = null;
          if (en.supplyDropGoal && en.supplyDropGoal.id === drop.id) en.supplyDropGoal = null;
        }
      }
    }
  }

  function anyAttracting() {
    for (let i = 0; i < state.drops.length; i++) if (!state.drops[i].done) return true;
    return false;
  }

  // The trail is cue-visible only in the overworld and only while the exact
  // actual thief is alive, present and unextracted. The countdown itself is
  // advanced every update frame (including dungeon frames) and never resets.
  function activeTrail() {
    const t = state.thiefTrail;
    if (!t || state.indoor) return null;
    const r = t.raider;
    if (!r || r.alive === false || r.removed || r.extracted) return null;
    return t;
  }

  // ------------------------------------------------------------ drops
  function spawnDrop(spot, indoor, originalSpot) {
    state.seq++;
    const drop = {
      id: state.seq, x: spot.x, y: spot.y,
      phase: 'falling', t: 0, height: FALL_HEIGHT,
      tier: clamp(Math.max(3, tierAt(state.world, spot.x, spot.y) + 1), 3, 4),
      chest: null, model: null, beacon: null, landedT: 0, done: false,
    };
    if (originalSpot && originalSpot !== spot) drop.originalSpot = originalSpot;
    state.drops.push(drop);
    state.dropCount++;
    // Deterministic alternation on the LOCAL raid dropCount plus seed parity:
    // state.seq / global counters never leak across raids into the variant.
    const vIdx = (state.dropCount - 1 + state.seedParity) & 1;
    drop.variant = vIdx === 0 ? 'wayfarer' : 'moonfall';
    drop.variantName = VARIANTS[drop.variant].name;
    const g = ensureGroup();
    if (g) {
      drop.model = buildCrateModel();
      drop.model.position.set(drop.x, groundH(drop.x, drop.y) + FALL_HEIGHT, drop.y);
      g.add(drop.model);
      drop.beacon = buildBeacon();
      drop.beacon.position.set(drop.x, groundH(drop.x, drop.y) + 450, drop.y);
      g.add(drop.beacon);
    }
    if (indoor) { // crate lands in overworld; cue waits for overworld
      state.incomingPending = true;
      state.pendingCueDrop = drop;
    } else incomingCue(drop);
    return drop;
  }

  function addStack(items, id, n) {
    if (!items || !RS.ITEMS || !RS.ITEMS[id]) return;
    for (let k = 0; k < items.length; k++) {
      if (items[k].id === id) { items[k].count = (items[k].count || 1) + n; return; }
    }
    items.push({ id: id, count: n });
  }

  function hasItem(items, id) {
    if (!items) return false;
    for (let k = 0; k < items.length; k++) if (items[k].id === id) return true;
    return false;
  }

  function land(drop, indoor) {
    drop.phase = 'landed';
    drop.height = 0;
    const lootSys = state.lootSys;
    if (lootSys && lootSys.spawnEventChest) {
      const cur = lootSys.containers;
      const swap = state.owContainers && cur !== state.owContainers;
      if (swap) lootSys.containers = state.owContainers;
      const chestName = drop.variantName || 'Arcane Supply Crate';
      let c = null;
      try { c = lootSys.spawnEventChest(drop.x, drop.y, chestName, drop.tier); }
      finally { if (swap) lootSys.containers = cur; }
      c.supplyDrop = true;
      addStack(c.items, 'coins', 180 + Math.floor(state.rng() * 220) + drop.tier * 60);
      // The legacy extra-potion/key budget draws from the SAME rng stream that
      // feeds event placement and timing, so every supply drop must make the
      // identical legacy draws in the identical order (including the conditional
      // mana quantity draw). Variant crates simply discard these now-unused
      // legacy extras in favour of their guarantees — never skip the draws.
      const legacyExtras = [];
      if (state.rng() < 0.8) legacyExtras.push({ id: 'mana_potion', n: 1 + Math.floor(state.rng() * 2) });
      if (state.rng() < 0.6) legacyExtras.push({ id: 'prayer_potion', n: 1 });
      if (state.rng() < 0.35) legacyExtras.push({ id: 'super_restore', n: 1 });
      if (state.rng() < 0.3) legacyExtras.push({ id: 'key', n: 1 });
      if (!drop.variant) {
        for (let k = 0; k < legacyExtras.length; k++) addStack(c.items, legacyExtras[k].id, legacyExtras[k].n);
      } else if (drop.variant === 'wayfarer') {
        // Mercy guarantee: one bandage and one mana potion, never duplicated
        // on top of the base table rolls.
        if (!hasItem(c.items, 'bandage')) addStack(c.items, 'bandage', 1);
        if (!hasItem(c.items, 'mana_potion')) addStack(c.items, 'mana_potion', 1);
      } else if (drop.variant === 'moonfall') {
        // Storm guarantee: one storm rune; the soul gem is the normal existing
        // one — only insert if the base rolls somehow lacked it.
        if (!hasItem(c.items, 'rune_storm')) addStack(c.items, 'rune_storm', 1);
        if (!hasItem(c.items, 'soul_gem')) addStack(c.items, 'soul_gem', 1);
      }
      drop.chest = c;
    }
    if (drop.model) {
      const canopy = drop.model.userData.canopy;
      if (canopy) canopy.visible = false;
      (drop.model.userData.ropes || []).forEach(function (r) { r.visible = false; });
      drop.model.position.set(drop.x, groundH(drop.x, drop.y), drop.y);
      drop.model.rotation.set(0, 0, 0);
      // The loot container renders its own chest; keep ours only if none spawned.
      if (drop.chest) drop.model.visible = false;
    }
    if (RS.Render && !indoor) {
      if (RS.Render.spawnShockwave) RS.Render.spawnShockwave(drop.x, drop.y, 120);
      if (RS.Render.burstEmbers) RS.Render.burstEmbers(drop.x, drop.y, 18);
      if (RS.Render.spawnSparks) RS.Render.spawnSparks(drop.x, drop.y - 10, 26, '#7fe4ff');
    }
    attract(drop);
    // The drop sim keeps running underground (the crate stays in overworld
    // containers), but overworld signals must not leak into the dungeon scene
    // even when dungeon coordinates happen to match the overworld spot.
    const near = !indoor && state.player && Math.hypot(state.player.x - drop.x, state.player.y - drop.y) < 3000;
    if (near) {
      const v = drop.variant ? VARIANTS[drop.variant] : null;
      banner((drop.variantName || 'SUPPLY CRATE').toUpperCase() + ' LANDED!',
        'Rich supplies are up for grabs — nearby monsters are converging on it!',
        v ? v.color : '#ffd966', 4.5);
    }
  }

  function finishDrop(drop) {
    drop.done = true;
    releaseAttraction(drop);
    if (drop.beacon) { disposeObj(drop.beacon); drop.beacon = null; }
    if (drop.model) { disposeObj(drop.model); drop.model = null; }
  }

  function clearAll() {
    state.thiefTrail = null;
    for (let i = 0; i < state.drops.length; i++) finishDrop(state.drops[i]);
    state.drops.length = 0;
    if (state.group) {
      while (state.group.children.length) disposeObj(state.group.children[0]);
      if (state.group.parent) state.group.parent.remove(state.group);
    }
  }

  // ------------------------------------------------------------ lifecycle
  function startRaid(opts) {
    clearAll();
    opts = opts || {};
    state.active = true;
    state.world = opts.world || null;
    state.player = opts.player || null;
    state.combat = opts.combat || null;
    state.lootSys = opts.lootSys || null;
    state.raid = opts.raid || null;
    state.owContainers = state.lootSys ? state.lootSys.containers : null;
    state.owEnemies = state.combat ? state.combat.enemies : null;
    const seed = (opts.seed || Date.now()) >>> 0;
    // Count real event-stream draws so a later first-drop relocation can clone
    // the EXACT current stream state without consuming anything. Without the
    // native PRNG there is no cloneable authority and the original stays.
    state.rngSeed = U.mulberry32 ? (seed ^ 0x27d20b5) : 0;
    state.rngDraws = 0;
    if (U.mulberry32) {
      const baseRng = U.mulberry32(state.rngSeed);
      state.rng = function () { state.rngDraws++; return baseRng(); };
    } else {
      state.rng = Math.random;
    }
    state.elapsed = 0;
    state.dropCount = 0;
    state.seedParity = (seed ^ (seed >>> 9)) & 1; // per-raid only, no RNG draw
    state.incomingPending = false;
    state.pendingCueDrop = null;
    state.nextDropAt = FIRST_DROP_MIN + state.rng() * (FIRST_DROP_MAX - FIRST_DROP_MIN);
  }

  function stopRaid() {
    state.active = false;
    state.indoor = false;
    state.incomingPending = false;
    state.pendingCueDrop = null;
    clearAll();
  }

  function update(dt, ctx) {
    if (!state.active) return;
    ctx = ctx || {};
    const world = ctx.world || state.world;
    if (world && !world.isDungeon) {
      state.world = world;
      state.lootSys = ctx.lootSys || state.lootSys;
      state.combat = ctx.combat || state.combat;
    }
    if (ctx.player) state.player = ctx.player;
    const raid = ctx.raid || state.raid;
    if (raid && raid.state && raid.state !== 'active') return;
    state.elapsed += dt;

    // Arcane Thief Trail countdown: continues across dungeon frames and
    // never resets; clears the moment the exact actual thief dies,
    // extracts or is removed, or the bounded 25s window expires.
    const tt = state.thiefTrail;
    if (tt) {
      const tr = tt.raider;
      if (!tr || tr.alive === false || tr.removed || tr.extracted) {
        state.thiefTrail = null;
      } else {
        tt.remaining -= dt;
        tt.x = tr.x;
        tt.y = tr.y;
        if (tt.remaining <= 0) state.thiefTrail = null;
      }
    }

    // Resolve the actual current world BEFORE scheduling so an underground
    // frame never announces an overworld drop into the dungeon scene.
    const indoor = !!(world && world.isDungeon);
    state.indoor = indoor;

    const ow = state.world;
    if (ow && !ow.isDungeon && state.dropCount < MAX_DROPS && state.elapsed >= state.nextDropAt) {
      // Original finder runs unchanged and consumes the original real draws.
      const found = findOpenSpot(ow, state.rng);
      let spot = found;
      // Only the naturally scheduled first normal overworld drop of this raid
      // (never dropNow/manual, never underground, never later drops) may be
      // offered as the optional reachable contested opening; the announcement,
      // cadence and every later stream position stay exactly legacy.
      if (found && !indoor && state.dropCount === 0) {
        const alt = contestedFirstSpot(ow, found);
        if (alt) spot = alt;
      }
      if (spot) spawnDrop(spot, indoor, found);
      state.nextDropAt = state.elapsed + GAP_MIN + state.rng() * (GAP_MAX - GAP_MIN);
    }

    // Deferred incoming cue: exactly once, overworld-only, for a crate that
    // spawned underground and is still active when the player returns.
    if (!indoor && state.incomingPending) {
      state.incomingPending = false;
      // Only announce the pending crate's own name while that exact drop is
      // still live; a removed/finished crate must never be announced. If it
      // is gone but another crate is live, fall back to the generic cue.
      const pend = state.pendingCueDrop;
      const pendLive = !!(pend && !pend.done && state.drops.indexOf(pend) !== -1);
      state.pendingCueDrop = null;
      if (pendLive) incomingCue(pend);
      else {
        let live = false;
        for (let i = 0; i < state.drops.length; i++) if (!state.drops[i].done) { live = true; break; }
        if (live) incomingCue(null);
      }
    }

    ensureGroup();
    if (state.group) state.group.visible = !indoor;

    for (let i = 0; i < state.drops.length; i++) {
      const d = state.drops[i];
      if (d.done) continue;
      d.t += dt;
      if (d.phase === 'falling') {
        const f = clamp(d.t / FALL_TIME, 0, 1);
        const ease = 1 - Math.pow(1 - f, 1.35);
        d.height = FALL_HEIGHT * (1 - ease);
        if (d.model) {
          const sway = Math.sin(d.t * 1.3 + d.id) * 26 * (1 - f);
          d.model.position.set(d.x + sway, groundH(d.x, d.y) + d.height, d.y + Math.cos(d.t * 1.1 + d.id) * 18 * (1 - f));
          d.model.rotation.y = Math.sin(d.t * 0.7 + d.id) * 0.35;
          d.model.rotation.z = Math.sin(d.t * 1.6 + d.id) * 0.06 * (1 - f);
        }
        if (d.beacon) d.beacon.material.opacity = 0.10 + 0.06 * (0.5 + 0.5 * Math.sin(d.t * 5));
        if (f >= 1) land(d, indoor);
      } else if (d.phase === 'landed') {
        d.landedT += dt;
        if (d.beacon) {
          d.beacon.material.opacity = 0.12 + 0.07 * (0.5 + 0.5 * Math.sin(d.landedT * 3.1));
          d.beacon.rotation.y += dt * 0.4;
        }
        d.refreshT = (d.refreshT || 0) + dt;
        if (d.refreshT >= 5) { d.refreshT = 0; attract(d); }
        const c = d.chest;
        const looted = c && c.state === 'empty';
        // A rival raider that fully loots a landed crate leaves it 'open'
        // with an empty items array (player paths use 'opened'/'empty').
        // Such an NPC-claimed crate must resolve at once instead of lingering
        // as a live drop until expiry and blocking regional travel.
        const npcClaimed = !!(c && c.state === 'open' && c.items && c.items.length === 0);
        if (looted || npcClaimed || d.landedT >= LANDED_LIFE) {
          // The NPC-completion path exposes the pursuit trail: only the exact
          // raider whose real final native loot action emptied this crate
          // (linked in raiders.js) is ever traced — never an attracted
          // bystander, a partial looter or a fabricated empty-open shape.
          if (npcClaimed && !state.thiefTrail) {
            const thief = c && c.__arcaneThief;
            if (thief && thief.alive !== false && !thief.removed && !thief.extracted) {
              state.thiefTrail = {
                raider: thief, dropId: d.id,
                x: thief.x, y: thief.y, remaining: THIEF_TRAIL_SECONDS,
              };
            }
          }
          // Scavenge XP only for real overworld loot: the player must actually
          // be in the overworld near the crate, and it is awarded exactly once.
          if (looted && !indoor && !d.xpGiven && state.player && Math.hypot(state.player.x - d.x, state.player.y - d.y) < 400 && RS.Skills && RS.Skills.addXp) {
            d.xpGiven = true;
            RS.Skills.addXp('scavenging', 40 + d.tier * 15);
          }
          finishDrop(d);
        }
      }
    }
  }

  // ------------------------------------------------------------ overlays
  function projector(W, H, cam) {
    const S3 = RS.Scene3D;
    const use3D = !!(S3 && S3.ready && S3.screenAt);
    const zoom = (cam && cam.zoom) || 1;
    const cx = cam ? cam.x + (cam.shakeX || 0) : 0;
    const cy = cam ? cam.y + (cam.shakeY || 0) : 0;
    const ox = W / 2 - cx * zoom, oy = H / 2 - cy * zoom;
    return {
      zoom: zoom,
      at: function (wx, wy, h) {
        if (use3D) { const o = S3.screenAt(wx, wy, h || 0); return (o && o.ok) ? o : null; }
        return { x: wx * zoom + ox, y: wy * zoom + oy - (h || 0) * zoom };
      },
    };
  }

  function label(ctx, text, x, y, color, size) {
    ctx.font = '700 ' + size + 'px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(8, 12, 22, 0.9)';
    ctx.fillStyle = color;
    ctx.strokeText(text, x, y);
    ctx.fillText(text, x, y);
  }

  function drawWorldMarkers(ctx, W, H, cam, time) {
    const trail = activeTrail();
    if (!state.active || (!state.drops.length && !trail)) return;
    const g = window.__game;
    if (g && g.state && g.state.insideDungeon) return;
    const P = projector(W, H, cam);
    const pulse = 0.5 + 0.5 * Math.sin((time || 0) * 4.4);
    ctx.save();
    if (trail) drawThiefWorldMarker(ctx, W, H, P, trail, pulse);
    for (let i = 0; i < state.drops.length; i++) {
      const d = state.drops[i];
      if (d.done) continue;
      const base = P.at(d.x, d.y, 4);
      if (!base) continue;
      const edge = P.at(d.x + 120, d.y, 4);
      const rx = edge ? Math.max(22, Math.abs(edge.x - base.x)) : 120 * P.zoom;
      const onScreen = base.x > -200 && base.x < W + 200 && base.y > -400 && base.y < H + 200;

      if (onScreen) {
        ctx.strokeStyle = 'rgba(127, 228, 255, ' + (0.55 + 0.3 * pulse).toFixed(3) + ')';
        ctx.lineWidth = 3;
        ctx.setLineDash([12, 9]);
        ctx.lineDashOffset = -(time || 0) * 30;
        ctx.beginPath();
        ctx.ellipse(base.x, base.y, rx, rx * 0.48, 0, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (d.phase === 'falling') {
        const crate = P.at(d.x, d.y, d.height + 30);
        if (!d.model && crate) {
          ctx.fillStyle = '#8a5a2e';
          ctx.fillRect(crate.x - 16, crate.y - 12, 32, 26);
          ctx.fillStyle = '#b23a2e';
          ctx.beginPath(); ctx.arc(crate.x, crate.y - 70, 44, Math.PI, 0); ctx.fill();
        }
        if (crate && crate.x > -100 && crate.x < W + 100 && crate.y > -300) {
          label(ctx, (d.variantName || 'SUPPLY DROP').toUpperCase(), crate.x, crate.y - 250 * Math.max(0.6, P.zoom), '#bff3ff', 14);
        }
        if (onScreen) {
          const k = 1 - d.height / FALL_HEIGHT;
          ctx.fillStyle = 'rgba(0, 0, 0, ' + (0.12 + 0.25 * k).toFixed(3) + ')';
          const sr = rx * (0.25 + 0.35 * k);
          ctx.beginPath();
          ctx.ellipse(base.x, base.y, sr, sr * 0.48, 0, 0, TAU);
          ctx.fill();
        }
      } else if (onScreen) {
        const top = P.at(d.x, d.y, 80);
        if (top) label(ctx, '✦ ' + (d.variantName || 'Arcane Supply Crate'), top.x, top.y - 22, '#ffe08a', 14);
      }

      // Off-screen pointer at the screen edge toward the drop
      if (state.player) {
        const m = 46;
        if (base.x < m || base.x > W - m || base.y < m || base.y > H - m) {
          const pp = P.at(state.player.x, state.player.y, 20) || { x: W / 2, y: H / 2 };
          const ang = Math.atan2(base.y - pp.y, base.x - pp.x);
          let ex = pp.x, ey = pp.y;
          const dx = Math.cos(ang), dy = Math.sin(ang);
          let tHit = Infinity;
          if (dx > 0) tHit = Math.min(tHit, (W - m - pp.x) / dx);
          if (dx < 0) tHit = Math.min(tHit, (m - pp.x) / dx);
          if (dy > 0) tHit = Math.min(tHit, (H - m - 30 - pp.y) / dy);
          if (dy < 0) tHit = Math.min(tHit, (m + 40 - pp.y) / dy);
          if (isFinite(tHit) && tHit > 0) { ex = pp.x + dx * tHit; ey = pp.y + dy * tHit; }
          ex = clamp(ex, m, W - m); ey = clamp(ey, m + 40, H - m - 30);
          ctx.save();
          ctx.translate(ex, ey);
          ctx.rotate(ang);
          ctx.fillStyle = 'rgba(127, 228, 255, ' + (0.75 + 0.25 * pulse).toFixed(3) + ')';
          ctx.strokeStyle = 'rgba(8, 12, 22, 0.9)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(16, 0); ctx.lineTo(-10, -11); ctx.lineTo(-5, 0); ctx.lineTo(-10, 11);
          ctx.closePath();
          ctx.fill(); ctx.stroke();
          ctx.restore();
        }
      }
    }
    ctx.restore();
  }

  // Single readable pursuit marker at the thief's CURRENT projected position
  // (never the crate origin), with an edge pointer while off-screen.
  function drawThiefWorldMarker(ctx, W, H, P, trail, pulse) {
    const r = trail.raider;
    const base = P.at(r.x, r.y, 26);
    if (!base) return;
    const m = 46;
    const onScreen = base.x > -60 && base.x < W + 60 && base.y > -60 && base.y < H + 60;
    if (onScreen) {
      ctx.strokeStyle = 'rgba(196, 132, 252, ' + (0.6 + 0.3 * pulse).toFixed(3) + ')';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 6]);
      ctx.beginPath(); ctx.arc(base.x, base.y, 26 + pulse * 5, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(140, 70, 220, 0.85)';
      ctx.beginPath();
      ctx.moveTo(base.x, base.y - 10); ctx.lineTo(base.x + 8, base.y);
      ctx.lineTo(base.x, base.y + 10); ctx.lineTo(base.x - 8, base.y);
      ctx.closePath(); ctx.fill();
      label(ctx, 'Arcane Thief Trail', base.x, base.y - 38, '#e2b8ff', 13);
      return;
    }
    if (state.player) {
      const pp = P.at(state.player.x, state.player.y, 20) || { x: W / 2, y: H / 2 };
      const ang = Math.atan2(base.y - pp.y, base.x - pp.x);
      let ex = pp.x, ey = pp.y;
      const dx = Math.cos(ang), dy = Math.sin(ang);
      let tHit = Infinity;
      if (dx > 0) tHit = Math.min(tHit, (W - m - pp.x) / dx);
      if (dx < 0) tHit = Math.min(tHit, (m - pp.x) / dx);
      if (dy > 0) tHit = Math.min(tHit, (H - m - 30 - pp.y) / dy);
      if (dy < 0) tHit = Math.min(tHit, (m + 40 - pp.y) / dy);
      if (isFinite(tHit) && tHit > 0) { ex = pp.x + dx * tHit; ey = pp.y + dy * tHit; }
      ex = clamp(ex, m, W - m); ey = clamp(ey, m + 40, H - m - 30);
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(196, 132, 252, ' + (0.7 + 0.25 * pulse).toFixed(3) + ')';
      ctx.strokeStyle = 'rgba(8, 12, 22, 0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(14, 0); ctx.lineTo(-9, -10); ctx.lineTo(-4, 0); ctx.lineTo(-9, 10);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  }

  function drawMapOverlay(c, x0, y0, s, time, isFullMap) {
    // Crate markers belong to the overworld map only — no ghost markers in dungeons.
    const trail = activeTrail();
    if (!state.active || state.indoor || (!state.drops.length && !trail)) return;
    const pulse = 0.5 + 0.5 * Math.sin((time || 0) * 4.6);
    c.save();
    for (let i = 0; i < state.drops.length; i++) {
      const d = state.drops[i];
      if (d.done) continue;
      const x = x0 + d.x * s, y = y0 + d.y * s;
      const r = (isFullMap ? 9 : 6) + pulse * 3;
      c.strokeStyle = d.phase === 'falling' ? '#7fe4ff' : '#ffe08a';
      c.lineWidth = isFullMap ? 2.4 : 1.8;
      c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke();
      const b = isFullMap ? 5 : 3.4;
      c.fillStyle = '#8a5a2e';
      c.strokeStyle = 'rgba(8, 5, 12, 0.9)';
      c.lineWidth = 1.2;
      c.fillRect(x - b, y - b, b * 2, b * 2);
      c.strokeRect(x - b, y - b, b * 2, b * 2);
      c.strokeStyle = '#7fe4ff';
      c.beginPath(); c.moveTo(x - b, y); c.lineTo(x + b, y); c.stroke();
      if (isFullMap) {
        c.font = '700 11px Georgia, serif';
        c.textAlign = 'center';
        c.fillStyle = d.phase === 'falling' ? '#7fe4ff' : '#ffe08a';
        c.strokeStyle = 'rgba(8, 5, 12, 0.92)';
        c.lineWidth = 3;
        const nm = d.variantName || (d.phase === 'falling' ? 'Supply Drop' : 'Supply Crate');
        const tag = d.phase === 'falling' ? '▼ ' + nm + ' (falling)' : '▣ ' + nm;
        c.strokeText(tag, x, y - 14);
        c.fillText(tag, x, y - 14);
      }
    }
    if (trail) {
      // One readable marker at the thief's current projected position.
      const r = trail.raider;
      const x = x0 + r.x * s, y = y0 + r.y * s;
      c.strokeStyle = '#c484fc';
      c.lineWidth = isFullMap ? 2.4 : 1.8;
      c.beginPath(); c.arc(x, y, (isFullMap ? 10 : 6) + pulse * 3, 0, TAU); c.stroke();
      c.fillStyle = '#8c46dc';
      c.beginPath();
      c.moveTo(x, y - 6); c.lineTo(x + 5, y); c.lineTo(x, y + 6); c.lineTo(x - 5, y);
      c.closePath(); c.fill();
      c.strokeStyle = 'rgba(8, 5, 12, 0.92)';
      c.lineWidth = 1.2; c.stroke();
      c.font = '700 ' + (isFullMap ? 11 : 9) + 'px Georgia, serif';
      c.textAlign = 'center';
      c.fillStyle = '#e2b8ff';
      c.strokeStyle = 'rgba(8, 5, 12, 0.92)';
      c.lineWidth = 3;
      c.strokeText('Arcane Thief Trail', x, y - 15);
      c.fillText('Arcane Thief Trail', x, y - 15);
    }
    c.restore();
  }

  function regionSwap(ctx){
    // Travel is denied while a live drop is in flight or unclaimed. The
    // shared schedule and count continue; only the native destination changes.
    // A region change permanently discards any thief trail — no ghost return.
    state.thiefTrail = null;
    state.world=ctx.world;state.player=ctx.player;state.combat=ctx.combat;state.lootSys=ctx.lootSys;
    state.owContainers=ctx.world.containers;state.owEnemies=ctx.combat.enemies;
  }
  RS.RaidEvents = {
    regionSwap,
    startRaid: startRaid,
    stopRaid: stopRaid,
    update: update,
    drawWorldMarkers: drawWorldMarkers,
    drawMapOverlay: drawMapOverlay,
    getDrops: function () { return state.drops.filter(function (d) { return !d.done; }); },
    hasAttraction: anyAttracting,
    // null, or {raider, dropId, x, y, remaining} for the exact actual rival
    // that performed the final native loot of a supply crate. Live raider
    // coordinates, bounded 25s remaining that never resets; null while the
    // cue is suppressed (dungeon), expired, cleared or the thief is gone.
    getThiefTrail: function () {
      const t = activeTrail();
      if (!t) return null;
      return { raider: t.raider, dropId: t.dropId, x: t.raider.x, y: t.raider.y, remaining: t.remaining };
    },
    dropNow: function () {
      if (!state.world) return null;
      const spot = findOpenSpot(state.world, state.rng);
      return spot ? spawnDrop(spot) : null;
    },
  };
})();
