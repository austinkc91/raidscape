// Raidscape — AI rival raiders (Arc Raiders-style roaming adventurers).
// OSRS-named rival raiders with visible gear tiers, distinct archetypes
// (Cautious Looter, Aggressive Hunter, Boss Camper), dynamic hostile/neutral/
// flee attitudes, noise investigation, boss third-partying, monster combat,
// chest & drop-pile scavenging (including Wilderness player drops), extraction
// runs, and full equipped-gear + loot-bag drops on death.
(function () {
  'use strict';
  const RS = window.RS = window.RS || {};
  const TAU = Math.PI * 2;
  const WILDY_DROP_KEY = 'raidscape_wildy_drop_v1';

  // ---- OSRS rival raider names (no guns, pure Gielinor / Arc Raiders vibe)
  const RAIDER_NAMES = [
    'Zezima_99', 'Durial321', 'B0aty_HC', 'Vannaka', 'ElvargSlayer',
    'MithrilMitch', 'RuniteRory', 'WildyWanda', 'LumbryLooter', 'VarrockVex',
    'FaladorFinn', 'EdgevilleEd', 'BarrowsBram', 'SaradominSam', 'ZamorakZed',
    'GuthixGail', 'KeldagrimKid', 'AlKharidAsh', 'CatherbyCal', 'DraynorDax',
    'ArdougneArt', 'MorytaniaMae', 'FremennikFay', 'CanifisCole',
  ];

  // ---- Visible gear tiers (1..5), melee & mage loadouts using real RS.ITEMS IDs
  const GEAR_TIERS = {
    1: {
      tier: 1,
      label: 'Iron',
      color: '#c29b70',
      hp: 105,
      dmg: 14,
      speed: 148,
      combatLv: [14, 24],
      power: 28,
      bagCap: 6,
      targetValue: 320,
      heals: 1,
      healAmt: 34,
      healName: 'Trout',
      melee: {
        weapon: 'sword',
        head: 'iron_helm',
        body: 'iron_platebody',
        legs: 'iron_platelegs',
        shield: 'iron_shield',
        cape: 'traveler_cape',
        consumables: [{ id: 'cooked_trout', count: 2 }, { id: 'bandage', count: 1 }],
      },
      mage: {
        weapon: 'wand',
        head: 'mystic_hood',
        body: 'mystic_robe',
        legs: 'mystic_robelegs',
        gloves: 'mystic_gloves',
        boots: 'mystic_boots',
        cape: 'traveler_cape',
        spell: 'fire',
        boltColor: '#ff9640',
        consumables: [{ id: 'rune_fire', count: 18 }, { id: 'cooked_trout', count: 2 }],
      },
    },
    2: {
      tier: 2,
      label: 'Steel',
      color: '#b4c6d8',
      hp: 145,
      dmg: 20,
      speed: 158,
      combatLv: [26, 38],
      power: 46,
      bagCap: 8,
      targetValue: 540,
      heals: 1,
      healAmt: 46,
      healName: 'Salmon',
      melee: {
        weapon: 'axe',
        head: 'steel_helm',
        body: 'steel_platebody',
        legs: 'steel_platelegs',
        shield: 'steel_shield',
        cape: 'scout_cape',
        neck: 'amulet_power',
        consumables: [{ id: 'cooked_salmon', count: 2 }, { id: 'medkit', count: 1 }],
      },
      mage: {
        weapon: 'wand_glacial',
        head: 'arcane_hood',
        body: 'arcane_robe',
        legs: 'arcane_robelegs',
        gloves: 'arcane_gloves',
        boots: 'arcane_boots',
        cape: 'scout_cape',
        ring: 'ring_sage',
        spell: 'frost',
        boltColor: '#82e4ff',
        consumables: [{ id: 'rune_frost', count: 24 }, { id: 'mana_potion', count: 1 }, { id: 'cooked_salmon', count: 1 }],
      },
    },
    3: {
      tier: 3,
      label: 'Mithril',
      color: '#73b3ff',
      hp: 195,
      dmg: 27,
      speed: 168,
      combatLv: [40, 54],
      power: 68,
      bagCap: 10,
      targetValue: 880,
      heals: 2,
      healAmt: 58,
      healName: 'Salmon',
      melee: {
        weapon: 'scimitar',
        head: 'mithril_helm',
        body: 'mithril_platebody',
        legs: 'mithril_platelegs',
        shield: 'mithril_shield',
        gloves: 'mithril_gauntlets',
        boots: 'mithril_boots',
        cape: 'warden_cape',
        neck: 'amulet_glory',
        ring: 'ring_might',
        consumables: [{ id: 'cooked_salmon', count: 2 }, { id: 'medkit', count: 1 }],
      },
      mage: {
        weapon: 'tome_ruin',
        head: 'lunar_hood',
        body: 'lunar_robe',
        legs: 'lunar_robelegs',
        gloves: 'lunar_gloves',
        boots: 'lunar_boots',
        cape: 'seer_cape',
        neck: 'amulet_arcane',
        ring: 'ring_sage',
        spell: 'storm',
        boltColor: '#b78aff',
        consumables: [{ id: 'rune_storm', count: 28 }, { id: 'greater_mana', count: 1 }, { id: 'cooked_salmon', count: 2 }],
      },
    },
    4: {
      tier: 4,
      label: 'Rune',
      color: '#4de4d0',
      hp: 255,
      dmg: 35,
      speed: 176,
      combatLv: [56, 72],
      power: 94,
      bagCap: 12,
      targetValue: 1350,
      heals: 2,
      healAmt: 76,
      healName: 'Shark',
      melee: {
        weapon: 'mace',
        head: 'rune_helm',
        body: 'rune_platebody',
        legs: 'rune_platelegs',
        shield: 'rune_shield',
        gloves: 'rune_gauntlets',
        boots: 'rune_boots',
        cape: 'warden_cape',
        neck: 'amulet_fury',
        ring: 'ring_ward',
        consumables: [{ id: 'cooked_shark', count: 2 }, { id: 'medkit', count: 1 }],
      },
      mage: {
        weapon: 'staff_inferno',
        head: 'astral_hood',
        body: 'astral_robe',
        legs: 'astral_robelegs',
        gloves: 'astral_gloves',
        boots: 'astral_boots',
        cape: 'seer_cape',
        neck: 'amulet_arcane',
        ring: 'ring_tide',
        spell: 'fire',
        boltColor: '#ff7043',
        consumables: [{ id: 'rune_void', count: 26 }, { id: 'greater_mana', count: 1 }, { id: 'cooked_shark', count: 2 }],
      },
    },
    5: {
      tier: 5,
      label: 'Dragon',
      color: '#ff6d5e',
      hp: 325,
      dmg: 44,
      speed: 184,
      combatLv: [76, 92],
      power: 126,
      bagCap: 14,
      targetValue: 2100,
      heals: 2,
      healAmt: 95,
      healName: 'Shark',
      melee: {
        weapon: 'scimitar',
        head: 'dragon_helm',
        body: 'dragon_platebody',
        legs: 'dragon_platelegs',
        shield: 'dragon_shield',
        gloves: 'dragon_gauntlets',
        boots: 'dragon_boots',
        cape: 'dragonscale_cape',
        neck: 'amulet_warden',
        ring: 'ring_ward',
        consumables: [{ id: 'cooked_shark', count: 3 }, { id: 'stim', count: 1 }],
      },
      mage: {
        weapon: 'staff_void',
        head: 'void_hood',
        body: 'void_robe',
        legs: 'void_robelegs',
        gloves: 'void_gloves',
        boots: 'void_boots',
        cape: 'dragonscale_cape',
        neck: 'amulet_arcane',
        ring: 'archon_signet',
        spell: 'void',
        boltColor: '#d27cff',
        consumables: [{ id: 'rune_void', count: 32 }, { id: 'super_restore', count: 1 }, { id: 'cooked_shark', count: 2 }],
      },
    },
  };

  // ---- Archetypes
  const ARCHETYPES = {
    cautious_looter: {
      id: 'cautious_looter',
      label: 'Looter',
      short: 'LOOT',
      color: '#ffd166',
      aggroRatio: 0.72,      // attacks player only if noticeably stronger
      fleeRatio: 1.08,       // flees if player is stronger and close
      fleeHpFrac: 0.42,
      noiseInterest: 0.25,   // mostly avoids gunfights / loud fights
      sightRange: 540,
      lootBias: 1.5,
      extractFill: 0.68,
    },
    aggressive_hunter: {
      id: 'aggressive_hunter',
      label: 'Hunter',
      short: 'HUNT',
      color: '#ff6b5a',
      aggroRatio: 1.48,      // hunts player unless vastly outgeared
      fleeRatio: 1.78,
      fleeHpFrac: 0.22,
      noiseInterest: 1.0,    // rushes toward combat & gathering noise
      sightRange: 660,
      lootBias: 0.9,
      extractFill: 0.92,
    },
    boss_camper: {
      id: 'boss_camper',
      label: 'Boss Camper',
      short: 'CAMP',
      color: '#c98aff',
      aggroRatio: 1.28,
      fleeRatio: 1.62,
      fleeHpFrac: 0.26,
      noiseInterest: 0.85,   // reacts strongly near boss lairs
      sightRange: 640,
      lootBias: 1.15,
      extractFill: 0.78,
    },
  };

  const BARKS = {
    hostile: ['Drop the loot!', 'Easy target!', 'Your gear is mine!', 'Stand and fight!'],
    neutral: ['Just passing through.', 'Keep moving.', 'Plenty of loot for both of us.'],
    flee: ['Too hot — falling back!', 'Not worth dying for!', 'Catch you later!'],
    thirdParty: ['Nice boss kill — mine now!', 'Thanks for softening it up!', 'Third-party time!'],
    loot: ['Ooh, shiny!', 'Yoink!', 'Good haul!', 'Left this behind? Mine!'],
    wildyLoot: ['Found a fallen raider\'s pack!', 'Free Wilderness loot!'],
    extract: ['Bag\'s full — heading out!', 'Extracting with the haul!', 'Portal\'s open, out of here!'],
    noise: ['Hear that fight?', 'Someone\'s swinging nearby...', 'Sounds like a score!'],
    heal: ['*munches ', '*sips '],
    goal: ['Their caravan — we want it too!', 'That bounty has our name on it!', 'Contested ground — move!'],
  };

  // Roadmap #15: roaming rivals pursue the SAME live expedition targets the
  // player tracks (guarded caravan coffer, cursed shrine chest, roaming
  // bounty). Pursuit range is generous but finite — rivals only genuinely
  // contest expeditions they can actually reach, never a fake global chase.
  const EXPEDITION_PURSUE_RANGE = 1600;
  // Matches the native fight_monster engagement band so a goal-acquired
  // guardian never immediately drops out of the fight state.
  const EXPEDITION_ENGAGE_RANGE = 680;

  const state = {
    active: false,
    world: null,
    player: null,
    combat: null,
    lootSys: null,
    raid: null,
    rng: Math.random,
    raiders: [],
    usedNames: {},
    spawnTimer: 0,
    maxRaiders: 6,
    extractedCount: 0,
    slainCount: 0,
    wildyContainer: null,
  };

  function makeRng(seed) {
    let a = (seed >>> 0) || 1337;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pick(arr, rng) {
    return arr[Math.floor((rng || state.rng)() * arr.length)];
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function itemValue(id, count) {
    const it = RS.ITEMS && RS.ITEMS[id];
    return (it && it.value ? it.value : 15) * (count || 1);
  }

  function mergeBagItem(bag, id, count) {
    if (!id || !count || !(RS.ITEMS && RS.ITEMS[id])) return;
    const def = RS.ITEMS[id];
    const maxStack = def.maxStack || 1;
    if (maxStack > 1) {
      for (let i = 0; i < bag.length; i++) {
        if (bag[i].id === id && bag[i].count < maxStack) {
          const add = Math.min(count, maxStack - bag[i].count);
          bag[i].count += add;
          count -= add;
          if (count <= 0) return;
        }
      }
    }
    while (count > 0) {
      const add = Math.min(count, maxStack);
      bag.push({ id: id, count: add });
      count -= add;
    }
  }

  function calcBagValue(bag) {
    let total = 0;
    for (let i = 0; i < bag.length; i++) {
      total += itemValue(bag[i].id, bag[i].count);
    }
    return total;
  }

  function estimatePlayerPower(player) {
    if (!player) return 45;
    let p = 24;
    if (RS.Skills && RS.Skills.combatLevel) {
      p += RS.Skills.combatLevel() * 0.95;
    }
    p += ((player.maxHp || 100) - 100) * 0.35;
    if (player.gear && typeof player.gear === 'object') {
      const tierScore = {
        bronze: 3, leather: 3, mystic: 4, iron: 5, studded: 6,
        steel: 8, arcane: 9, mithril: 12, lunar: 13, dragonhide: 13,
        adamant: 16, astral: 17, ranger: 17, rune: 20, dragon: 26, void: 26,
      };
      for (const slot in player.gear) {
        const it = player.gear[slot];
        if (!it) continue;
        const id = typeof it === 'string' ? it : it.id;
        const def = RS.ITEMS && RS.ITEMS[id];
        if (def && def.tier && tierScore[def.tier]) {
          p += tierScore[def.tier] * 0.55;
        }
      }
    }
    const hpFrac = clamp((player.hp || 1) / Math.max(1, player.maxHp || 100), 0.2, 1);
    return p * (0.65 + 0.35 * hpFrac);
  }

  function estimateRaiderPower(r) {
    const hpFrac = clamp(r.hp / Math.max(1, r.maxHp), 0.2, 1);
    return r.basePower * (0.62 + 0.38 * hpFrac);
  }

  function isHotOrWildy(world, x, y) {
    if (!world) return false;
    const dz = RS.DangerZones;
    if (dz && dz.at) {
      const z = dz.at(world.dangerZones || RS.DANGER_ZONES, x, y);
      if (z && (z.tier === 'hot' || z.id === 'wilderness' || (z.lootTierBonus || 0) >= 2)) return true;
    }
    return false;
  }

  function findValidSpot(world, cx, cy, minR, maxR, rng) {
    const w = world.w || 24000;
    const h = world.h || 16000;
    for (let tries = 0; tries < 80; tries++) {
      const ang = rng() * TAU;
      const dist = minR + rng() * Math.max(60, maxR - minR);
      const x = clamp(cx + Math.cos(ang) * dist, 520, w - 520);
      const y = clamp(cy + Math.sin(ang) * dist, 520, h - 520);
      if (world.isBlocked && world.isBlocked(x, y, 42)) continue;
      if (world.riverNear && world.riverNear(x, y, 48) && !(world.onBridge && world.onBridge(x, y, 16))) continue;
      if (world.lakeNear && world.lakeNear(x, y, 48)) continue;
      if (world.campfireAt && world.campfireAt(x, y, 220)) continue;
      return { x: x, y: y };
    }
    return { x: clamp(cx, 600, w - 600), y: clamp(cy, 600, h - 600) };
  }

  // Restoration-path guard: findValidSpot's clamped fallback can still be an
  // impassable tile (e.g. fully blocked world), so re-check the final chosen
  // position with the world's real blocker/river/lake/campfire tests before
  // committing a saved fallen pack to it.
  function restSpotOpen(world, x, y) {
    if (world.isBlocked && world.isBlocked(x, y, 42)) return false;
    if (world.riverNear && world.riverNear(x, y, 48) && !(world.onBridge && world.onBridge(x, y, 16))) return false;
    if (world.lakeNear && world.lakeNear(x, y, 48)) return false;
    if (world.campfireAt && world.campfireAt(x, y, 220)) return false;
    return true;
  }

  function pickUniqueName(rng) {
    for (let tries = 0; tries < 40; tries++) {
      const n = pick(RAIDER_NAMES, rng);
      if (!state.usedNames[n]) {
        state.usedNames[n] = true;
        return n;
      }
    }
    return 'Raider_' + Math.floor(100 + rng() * 899);
  }

  function say(raider, text, color) {
    if (!raider || !raider.alive) return;
    raider.barkText = text;
    raider.barkColor = color || '#ffe9b8';
    raider.barkT = 3.2;
  }

  function buildEquippedGearList(tierDef, style) {
    const spec = style === 'mage' ? tierDef.mage : tierDef.melee;
    const gear = [];
    const slots = ['weapon', 'head', 'body', 'legs', 'shield', 'gloves', 'boots', 'cape', 'neck', 'ring'];
    for (let i = 0; i < slots.length; i++) {
      const id = spec[slots[i]];
      if (id && RS.ITEMS && RS.ITEMS[id]) {
        gear.push({ id: id, count: 1, slot: slots[i] });
      }
    }
    return gear;
  }

  function buildFullDropItems(raider) {
    const items = [];
    // 1. Full equipped gear
    for (let i = 0; i < raider.equippedGear.length; i++) {
      mergeBagItem(items, raider.equippedGear[i].id, raider.equippedGear[i].count || 1);
    }
    // 2. Remaining supplies
    for (let i = 0; i < raider.supplies.length; i++) {
      mergeBagItem(items, raider.supplies[i].id, raider.supplies[i].count || 1);
    }
    // 3. Everything they looted from chests, monsters, and scavenged piles
    for (let i = 0; i < raider.bag.length; i++) {
      mergeBagItem(items, raider.bag[i].id, raider.bag[i].count || 1);
    }
    // 4. Pocket coins scaled to tier
    mergeBagItem(items, 'coins', Math.round((40 + raider.gearTier * 55) * (0.8 + state.rng() * 0.5)));
    return items;
  }

  // ---- Create a single Rival Raider (augmented RS.Enemy so combat, targeting,
  //      hitsplats, knockback, slow, abilities & 3D GLB rendering all work!)
  function spawnRivalRaider(opts) {
    const world = state.world;
    const combat = state.combat;
    const rng = state.rng;
    if (!world || !combat || !combat.enemies || !RS.Enemy) return null;

    const archetypeId = (opts && opts.archetype) || pick(['cautious_looter', 'aggressive_hunter', 'boss_camper'], rng);
    const arch = ARCHETYPES[archetypeId] || ARCHETYPES.cautious_looter;
    const style = (opts && opts.style) || (rng() < 0.42 ? 'mage' : 'melee');
    const tierNum = clamp((opts && opts.tier) || 2, 1, 5);
    const tierDef = GEAR_TIERS[tierNum] || GEAR_TIERS[2];

    const sx = opts && opts.x != null ? opts.x : (world.w || 24000) * 0.5;
    const sy = opts && opts.y != null ? opts.y : (world.h || 16000) * 0.5;
    const spot = findValidSpot(world, sx, sy, 30, 180, rng);
    // Fail-closed placement: if every bounded local sample and the clamped
    // fallback are unusable (real collider / river / lake / campfire), skip
    // this spawn entirely — no Enemy, no name reservation, no list mutation.
    // The manager's periodic retry will attempt again on a later tick.
    if (!restSpotOpen(world, spot.x, spot.y)) return null;

    // Use real rigged GLB humanoids: 'cultist' for mage raiders, 'raider' for melee raiders
    const baseKind = style === 'mage' ? 'cultist' : 'raider';
    const e = new RS.Enemy(baseKind, spot.x, spot.y, rng, world, null, null, null);

    // Override enemy stats cleanly for this rival raider's gear tier
    const name = pickUniqueName(rng);
    const lv = Math.round(tierDef.combatLv[0] + rng() * (tierDef.combatLv[1] - tierDef.combatLv[0]));
    e.isRivalRaider = true;
    e.raiderName = name;
    e.customName = name + ' [' + tierDef.label + ']';
    e.archetype = arch;
    e.style = style;
    e.gearTier = tierNum;
    e.tierDef = tierDef;
    e.combatLevel = lv;
    e.basePower = tierDef.power;
    e.scale = 1.04 + tierNum * 0.025;
    e.r = 22;
    e.hp = tierDef.hp;
    e.maxHp = tierDef.hp;
    e.dmgMul = 1;
    e._baseDmgMul = 1;
    e.rank = tierNum >= 4 ? 'elite' : 'normal';
    e.rankLabel = tierDef.label + ' ' + arch.label;
    e.rankColor = tierDef.color;
    e.lootTier = clamp(tierNum, 1, 4);
    e.shieldMax = 0;
    e.shieldHp = 0;
    e.camp = null;

    // Gear & loot bag
    e.equippedGear = buildEquippedGearList(tierDef, style);
    e.supplies = [];
    const spec = style === 'mage' ? tierDef.mage : tierDef.melee;
    if (spec.consumables) {
      for (let i = 0; i < spec.consumables.length; i++) {
        e.supplies.push({ id: spec.consumables[i].id, count: spec.consumables[i].count });
      }
    }
    e.bag = [];
    // Seed 1-2 starter finds so even early-raid kills feel rewarding
    const starterPool = tierNum >= 4
      ? ['runite_ore', 'coolant', 'circuit', 'key']
      : (tierNum >= 2 ? ['mithril_ore', 'ore', 'wiring', 'circuit'] : ['scrap_metal', 'wiring', 'ore']);
    mergeBagItem(e.bag, pick(starterPool, rng), 1 + Math.floor(rng() * 2));

    // AI brain state
    e.attitude = archetypeId === 'aggressive_hunter' ? 'hostile' : 'neutral'; // hostile | neutral | fleeing
    e.provoked = false;
    // Stormfang wary truce: ephemeral player-assist recognition (never saved).
    e.stormTruceT = 0;       // seconds of remaining truce (max 18), expires natively
    e.stormAidWatch = null;  // live observation of the engaged target's player-side marker
    e.stormTruceUsed = false; // one-shot guard: once per rival per raid, survives region cache
    e.aiState = archetypeId === 'boss_camper' ? 'camp_boss' : 'roam'; // roam | loot | fight_monster | fight_player | flee | extract | investigate | camp_boss
    e.goalX = spot.x;
    e.goalY = spot.y;
    e.goalTimer = 0;
    e.targetContainer = null;
    e.lootProgress = 0;
    e.lootDuration = 2.0;
    e.targetMonster = null;
    e.targetExtract = null;
    e.extractProgress = 0;
    e.extractDuration = 6.0;
    e.campLair = (opts && opts.lair) || null;
    e.healsLeft = tierDef.heals;
    e.healCd = 0;
    e.atkCd = 0.6;
    e.noiseX = 0;
    e.noiseY = 0;
    e.noiseT = 0;
    e.barkText = '';
    e.barkColor = '#ffe9b8';
    e.barkT = 0;
    e.monsterHitCd = 0;
    e.extracted = false;

    // Own-property hooks so Combat calls our raider logic without modifying core Enemy.prototype!
    e.displayName = function () {
      return this.raiderName + ' (Lv ' + this.combatLevel + ' · ' + this.tierDef.label + ')';
    };

    const baseHit = RS.Enemy.prototype.hit;
    e.hit = function (dmg, ang, c, hitX, hitY) {
      if (!this.alive) return false;
      // Provocation can switch a neutral channeler to fight or flee before damage lands.
      const satchelChannel = liveSatchelChannel(this);
      this.provoked = true;
      // Native provocation instantly ends any earned wary truce (below logic untouched).
      if (this.stormTruceT > 0 || this.stormAidWatch) {
        this.stormTruceT = 0;
        this.stormAidWatch = null;
      }
      // Flip neutral -> hostile (or flee if outmatched / low HP)
      if (this.attitude === 'neutral') {
        const pPow = estimatePlayerPower(c.player);
        const rPow = estimateRaiderPower(this);
        if (this.hp - dmg < this.maxHp * this.archetype.fleeHpFrac || pPow > rPow * this.archetype.fleeRatio) {
          this.attitude = 'fleeing';
          this.aiState = 'flee';
          say(this, pick(BARKS.flee), '#6ef2d6');
        } else {
          this.attitude = 'hostile';
          this.aiState = 'fight_player';
          say(this, pick(BARKS.hostile), '#ff8578');
        }
      }
      // Cancel active looting/extraction if damaged
      if (this.aiState === 'extract') {
        this.extractProgress = Math.max(0, this.extractProgress - 1.4);
      }
      if (this.aiState === 'loot') {
        this.lootProgress = 0;
        this.targetContainer = null;
      }
      const killed = baseHit.call(this, dmg, ang, c, hitX, hitY);
      // Genuine surviving player-side hit of >= 20% max HP on a channeled
      // loaded rival spills one chest-derived stack. Lethal hits keep the
      // native single death pack untouched (no duplicate parcel).
      if (!killed && this.alive && satchelChannel &&
          this.lastHitDamage >= Math.ceil(this.maxHp * 0.2)) {
        trySpillSatchel(this, satchelChannel, c);
      }
      return killed;
    };

    const baseDie = RS.Enemy.prototype.die;
    e.die = function (c, ang) {
      if (!this.alive) return;
      // Prepare full gear + bag drop BEFORE baseDie calls c.onKill(this) -> lootSys.onEnemyDeath(this)
      const fullItems = buildFullDropItems(this);
      const packName = this.raiderName + '\'s Pack';
      // Temporarily override onKill? No — baseDie sets this.dropLoot AFTER c.onKill(this)!
      // Let's check: baseDie calls c.onKill(this) then sets this.dropLoot, and lootSys.onEnemyDeath is called from c.onKill or main!
      // Set customDropItems so our loot hook uses it cleanly.
      this._raiderDropItems = fullItems;
      this._raiderDropName = packName;
      state.slainCount++;
      baseDie.call(this, c, ang);
      // Ensure dropLoot carries the full gear + bag in case lootSys reads it post-die
      this.dropLoot = {
        tier: Math.max(2, Math.min(4, this.gearTier)),
        x: this.x,
        y: this.y,
        kind: 'rival_raider',
        items: fullItems,
        name: packName,
        claimed: false,
      };
      RS.Render.spawnFloat(this.raiderName.toUpperCase() + ' SLAIN!', this.x, this.y - 46, this.tierDef.color, 15);
      // Spawn the drop directly if LootSystem hasn't already spawned it from onKill
      if (state.lootSys && !this._raiderDropSpawned) {
        this._raiderDropSpawned = true;
        state.lootSys._spawnDrop(this.x, this.y, fullItems, Math.min(4, this.gearTier), packName);
      }
    };

    e.update = function (dt, c) {
      updateRivalRaider(this, dt, c);
    };

    combat.enemies.push(e);
    state.raiders.push(e);
    return e;
  }

  // ---- Helper: find nearest lootable chest or dropped pile
  function findBestLootTarget(r, maxDist) {
    const ls = state.lootSys;
    if (!ls || !ls.containers) return null;
    let best = null;
    let bestScore = -1;
    const cons = ls.containers;
    for (let i = 0; i < cons.length; i++) {
      const c = cons[i];
      if (!c || c.broken || c.portal || c.cursedShrine || c.locked) continue;
      if (c.state === 'open' && (!c.items || c.items.length === 0)) continue;
      if (c.state !== 'closed' && !c.drop) continue;
      if (!c.items && c.state !== 'closed') continue;
      const d = Math.hypot(c.x - r.x, c.y - r.y);
      if (d > maxDist) continue;
      // Prefer dropped piles (player leftovers, monster kills, Wilderness drops!) and high-tier chests
      let val = (c.tier || 1) * 140;
      if (c.drop) val += 260;
      if (c.wildyDrop) val += 520;
      if (c.bossDrop) val += 650;
      const score = (val * r.archetype.lootBias) / (180 + d);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  // ---- Roadmap #15: real expedition competing goals --------------------
  // The live raid ledger (raid.encounters) is the single source of truth for
  // what a genuine expedition target is. A goal is only ever "active" while
  // its real actors are real: guards/wave enemies/bounty actually alive for
  // the fight stage, or the actual coffer actually unlocked-and-lootable for
  // the loot stage. No minted targets, no predicted markers.
  function expeditionRegionId() {
    const w = state.world;
    return (w && w.region && w.region.id) ||
      (w && w.continentProfile && w.continentProfile.id) || 'isle';
  }

  function containerLootable(con) {
    return !!con && !con.locked && !con.broken && con.state === 'closed' &&
      (!con.items || con.items.length > 0 || con.guaranteedItems || con.extraRolls ||
        con.tier > 0);
  }

  function liveExpeditionGoals(r) {
    const raid = state.raid;
    if (!raid || !raid.encounters || !raid.encounters.length) return [];
    const out = [];
    const encs = raid.encounters;
    for (let i = 0; i < encs.length; i++) {
      const enc = encs[i];
      if (!enc || enc.done) continue;
      let stage = null;
      if (enc.kind === 'caravan') {
        const guards = [];
        const roster = enc.guards || [];
        for (let g = 0; g < roster.length; g++) {
          if (roster[g] && roster[g].alive && !roster[g].removed) guards.push(roster[g]);
        }
        if (guards.length) stage = { monsters: guards, container: null };
        else if (containerLootable(enc.chest)) stage = { monsters: [], container: enc.chest };
      } else if (enc.kind === 'shrine') {
        const wave = [];
        const roster = enc.waveEnemies || [];
        for (let g = 0; g < roster.length; g++) {
          if (roster[g] && roster[g].alive && !roster[g].removed) wave.push(roster[g]);
        }
        if (wave.length) stage = { monsters: wave, container: null };
        else if (containerLootable(enc.rewardChest)) stage = { monsters: [], container: enc.rewardChest };
      } else if (enc.kind === 'bounty') {
        if (enc.enemy && enc.enemy.alive && !enc.enemy.removed) {
          stage = { monsters: [enc.enemy], container: null };
        }
      }
      if (!stage) continue;
      const d = Math.hypot((enc.x || 0) - r.x, (enc.y || 0) - r.y);
      if (d > EXPEDITION_PURSUE_RANGE) continue;
      out.push({ enc: enc, stage: stage, dist: d });
    }
    out.sort(function (a, b) { return a.dist - b.dist; });
    return out;
  }

  // Roadmap #15: rivals contest the SAME expeditions the player tracks, so
  // every live ledger encounter must appear in the native objective ledger.
  // This mirrors the exact objective shapes raid.js generateExpedition pushes
  // (same ids, reward slots and payout profiles) and only fills the slot the
  // seeded shrine/caravan/bounty choice left untracked. Completion stays
  // entirely player-driven through Raid.onEnemyDeath / onContainerLooted;
  // the shared reward slots still dedupe, so no bonus is ever doubled.
  function ensureExpeditionObjectives() {
    const raid = state.raid;
    if (!raid || !raid.encounters || !raid.objectives) return;
    const rid = expeditionRegionId();
    for (let i = 0; i < raid.encounters.length; i++) {
      const enc = raid.encounters[i];
      if (!enc || enc.done) continue;
      let tracked = false;
      for (let j = 0; j < raid.objectives.length; j++) {
        if (raid.objectives[j] && raid.objectives[j].encounterId === enc.id) { tracked = true; break; }
      }
      if (tracked) continue;
      const tier = enc.tier || 2;
      let obj = null;
      if (enc.kind === 'caravan') {
        obj = { id: 'obj_caravan', rewardSlot: 'encounter', kind: 'encounter',
          encounterId: enc.id, title: 'Plunder the ' + (enc.short || 'caravan'),
          short: enc.short || 'caravan', targetX: enc.x, targetY: enc.y,
          progress: 0, goal: 1, done: false, tier: tier, regionId: rid,
          rewardCoins: 220 + tier * 50,
          rewardXp: { skill: 'scavenging', xp: 100 + tier * 20 },
          rewardMat: { id: 'ore', count: 3 } };
      } else if (enc.kind === 'shrine') {
        obj = { id: 'obj_shrine', rewardSlot: 'encounter', kind: 'encounter',
          encounterId: enc.id, title: 'Purify the ' + (enc.short || 'shrine'),
          short: enc.short || 'shrine', targetX: enc.x, targetY: enc.y,
          progress: 0, goal: 1, done: false, tier: tier, regionId: rid,
          rewardCoins: 240 + tier * 50,
          rewardXp: { skill: 'magic', xp: 110 + tier * 20 },
          rewardMat: { id: 'soul_gem', count: 1 } };
      } else if (enc.kind === 'bounty') {
        obj = { id: 'obj_bounty', rewardSlot: 'exploration', kind: 'encounter',
          encounterId: enc.id, title: 'Hunt ' + (enc.name || 'the bounty'),
          short: 'Hunt ' + (enc.short || enc.name || 'bounty'),
          targetX: enc.x, targetY: enc.y, progress: 0, goal: 1, done: false,
          tier: tier, regionId: rid, rewardCoins: 280 + tier * 60,
          rewardXp: { skill: 'defence', xp: 130 },
          rewardMat: { id: 'soul_gem', count: 1 } };
      }
      if (obj) raid.objectives.push(obj);
    }
  }

  // ---- Helper: find nearest open extraction zone
  function findNearestExtract(r) {
    const raid = state.raid;
    if (!raid || !raid.zones || !raid.zones.length) return null;
    let best = null;
    let bestD = Infinity;
    for (let i = 0; i < raid.zones.length; i++) {
      const z = raid.zones[i];
      if (z.open === false) continue;
      const d = Math.hypot(z.x - r.x, z.y - r.y);
      if (d < bestD) { bestD = d; best = z; }
    }
    // Fallback to any zone if none open yet
    if (!best) best = raid.zones[0];
    return best;
  }

  // ---- Loaded Rival — Spill Satchel -------------------------------------
  // A rival that genuinely looted an ordinary container may be struck mid-
  // extraction so one highest-value chest-derived bag stack lands in one
  // native ordinary parcel. Only units this rival actually took from an
  // ordinary chest are ever eligible (never seeded starter units), the move
  // commits only after the native parcel verifiably exists, and refusal
  // leaves the bag and the once-per-rival opportunity untouched.
  function satchelOrdinarySource(con) {
    return !!(con && !con.drop && !con.supplyDrop && !con.wildernessPileId &&
      !con.journal && !con.portal && !con.broken && !con.isNode && !con.locked &&
      !con.vaultBonus && !con.starterCache && !con.verdantJournalVault &&
      !con.bossDrop && !con.wildyDrop && con.type !== 'keycache');
  }

  // Highest-value chest-derived stack still present in the live bag,
  // capped by the real bag units. Deterministic: insertion order, strict >.
  function satchelCandidates(r) {
    const acq = r && r._satchelFrom;
    if (!acq || !r.bag || !r.bag.length) return null;
    let best = null;
    for (const id in acq) {
      const have = acq[id] || 0;
      if (have <= 0) continue;
      let units = 0;
      for (let i = 0; i < r.bag.length; i++) {
        if (r.bag[i].id === id) units += r.bag[i].count;
      }
      const moved = Math.min(have, units);
      if (moved <= 0) continue;
      const val = itemValue(id, moved);
      if (!best || val > best.val) best = { id: id, units: moved, val: val };
    }
    return best;
  }

  function inRaiderExtractRange(r, zone) {
    return Math.hypot(zone.x - r.x, zone.y - r.y) <= (zone.r || 95) * 0.7;
  }

  function currentOpenExtract(r, zone) {
    return zone && zone === r.targetExtract && zone.open && state.raid &&
      state.raid.state === 'active' && state.raid.zones && state.raid.zones.includes(zone);
  }

  // The cue and hit must agree even when progress lingers outside the portal.
  function liveSatchelChannel(r) {
    if (!r || !r.alive || r.removed || r.extracted || r._satchelSpilled ||
        r.aiState !== 'extract' || !(r.extractProgress > 0 && r.extractProgress < r.extractDuration)) return null;
    const zone = r.targetExtract;
    return currentOpenExtract(r, zone) && inRaiderExtractRange(r, zone) ? zone : null;
  }

  function satchelOpportunity(r) {
    return !!(liveSatchelChannel(r) && satchelCandidates(r));
  }

  // Deterministic bounded sampling near the rival: a legal, unsheltered,
  // line-of-sight point inside the 80u recovery window.
  function satchelDropPoint(r) {
    const world = state.world;
    if (!world) return null;
    const rng = state.rng || Math.random;
    const CU = RS.CombatUtil;
    for (let tries = 0; tries < 64; tries++) {
      const ang = rng() * TAU;
      const dist = 32 + rng() * 44; // 32..76, inside the 80u window
      const x = r.x + Math.cos(ang) * dist;
      const y = r.y + Math.sin(ang) * dist;
      if (world.isBlocked && world.isBlocked(x, y, 16)) continue;
      if (world.campfireAt && world.campfireAt(x, y, 16)) continue;
      if (world.riverNear && world.riverNear(x, y, 24) &&
          !(world.onBridge && world.onBridge(x, y, 16))) continue;
      if (world.lakeNear && world.lakeNear(x, y, 24)) continue;
      if (CU && CU.losClear && !CU.losClear(world, r.x, r.y, x, y)) continue;
      return { x: x, y: y };
    }
    return null;
  }

  // Commit path: one native noXp parcel, verified in the same realm's
  // roster with the exact stack, then the bag units move. Any refusal
  // (no parcel, mismatch, unsafe spot) returns false without mutating the
  // bag and without consuming the once-per-rival-lifetime opportunity.
  function trySpillSatchel(r, zone, c) {
    if (!r || !r.alive || r.removed || r._satchelSpilled) return false;
    if (!state.active || !state.world || !state.raid || !state.combat || !state.lootSys) return false;
    if (c !== state.combat || c.raid !== state.raid || c.player !== state.player) return false;
    if (c.world !== state.world || state.lootSys.world !== state.world) return false;
    if (state.raiders.indexOf(r) < 0) return false;
    if (!currentOpenExtract(r, zone)) return false;
    const cand = satchelCandidates(r);
    if (!cand) return false;
    const pt = satchelDropPoint(r);
    if (!pt) return false;
    const ls = state.lootSys;
    // Like a player drop, _spawnDrop can append before a visual hook throws.
    const before = ls.containers.length;
    let con;
    try {
      con = ls._spawnDrop(pt.x, pt.y, [{ id: cand.id, count: cand.units }],
        Math.min(4, r.gearTier || 2), r.raiderName + ' Spilled Satchel', true);
    } catch (err) {
      con = null;
    }
    if (!con || !con.drop || !con.playerDropped || ls.containers.length !== before + 1 ||
        ls.containers[before] !== con || !con.items || con.items.length !== 1 ||
        !con.items[0] || con.items[0].id !== cand.id || con.items[0].count !== cand.units) {
      ls.containers.splice(before);
      return false;
    }
    // Parcel verified: move the exact units out of the live bag (never
    // clones, never lost: the parcel is the moved stack itself).
    let left = cand.units;
    for (let i = r.bag.length - 1; i >= 0 && left > 0; i--) {
      if (r.bag[i].id !== cand.id) continue;
      const take = Math.min(left, r.bag[i].count);
      r.bag[i].count -= take;
      left -= take;
      if (r.bag[i].count <= 0) r.bag.splice(i, 1);
    }
    const acq = r._satchelFrom || {};
    acq[cand.id] = Math.max(0, (acq[cand.id] || 0) - cand.units);
    r._satchelSpilled = true; // once per rival lifetime (per raid object)
    say(r, 'Me satchel — it\'s spilling!', '#ffd166');
    if (RS.Render && RS.Render.spawnFloat) {
      RS.Render.spawnFloat('SPILL SATCHEL', r.x, r.y - 44, '#ffd166', 12);
    }
    return true;
  }

  // ---- Helper: find a nearby non-raider monster to fight
  function findNearbyMonster(r, maxDist) {
    const list = state.combat ? state.combat.enemies : [];
    let best = null;
    let bestD = maxDist;
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (!m || !m.alive || m.removed || m === r || m.isRivalRaider) continue;
      // Don't solo world bosses unless high tier
      if (m.def && m.def.boss && r.gearTier < 4) continue;
      const d = Math.hypot(m.x - r.x, m.y - r.y);
      if (d < bestD) { bestD = d; best = m; }
    }
    return best;
  }

  // ---- Helper: check if a boss near this camper is being fought or wounded
  function checkBossThirdParty(r) {
    const list = state.combat ? state.combat.enemies : [];
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!b || !b.alive || !b.def || !b.def.boss) continue;
      const d = Math.hypot(b.x - r.x, b.y - r.y);
      if (d > 1400) continue;
      const wounded = b.hp < b.maxHp * 0.78;
      const activeFight = b.state === 'combat';
      if (wounded || activeFight) {
        const p = state.player;
        if (p && p.alive && Math.hypot(p.x - b.x, p.y - b.y) < 950) {
          return { boss: b, x: p.x, y: p.y };
        }
      }
    }
    return null;
  }

  // ---- Raider attacks a monster (real damage + hitsplats + mutual fightback!)
  function attackMonster(r, m, c) {
    if (!m || !m.alive) return;
    const ang = Math.atan2(m.y - r.y, m.x - r.x);
    r.face(ang);
    if (r.style === 'mage') {
      r.attackAnimT = 0.44;
      r.attackAnimKind = 'cast';
      const spec = r.tierDef.mage;
      const b = c.spawnProjectile(2, r.x + Math.cos(ang) * 18, r.y + Math.sin(ang) * 18,
        ang, 470, r.tierDef.dmg, 8, 1.35, spec.boltColor || '#ff9640', 40, 0, 'magic', spec.spell || 'fire', 0.88);
      if (b) { b.sourceEntity = r; b.hostileToPlayer = (r.attitude === 'hostile'); }
      r.atkCd = 1.15 + state.rng() * 0.35;
    } else {
      r.attackAnimT = 0.42;
      r.attackAnimKind = 'melee';
      const dmg = Math.max(4, Math.round(r.tierDef.dmg * (0.85 + state.rng() * 0.35)));
      // Native elite ward absorbs first (same canonical path as Enemy.hit),
      // then only the unabsorbed remainder lands on real HP.
      let applied = dmg;
      if (RS.Affixes && RS.Affixes.absorbDamage) applied = RS.Affixes.absorbDamage(m, dmg, c, m.x, m.y);
      if (applied > 0) {
        m.hp -= applied;
        m.hitFlash = 1;
        m.hpBarT = 3.0;
        m.hitAnimT = 0.2;
        c.spawnSplat(m, String(applied), 'hit', false);
        RS.Render.spawnSparks(m.x, m.y - 8, 5, r.tierDef.color);
      } else {
        // Fully soaked by the ward: blue 0 splat, no raw-damage hitsplat.
        m.hitAnimT = 0.1;
        c.spawnSplat(m, '0', 'miss', false);
      }
      if (m.hp <= 0) {
        m.hp = 0;
        m.die(c, ang);
      }
      r.atkCd = 0.95 + state.rng() * 0.3;
    }
  }

  // ---- Raider attacks the player (fair, telegraphed melee or magic bolt)
  function attackPlayer(r, p, c) {
    if (!p || !p.alive) return;
    // Campfire safe zone protects the player just like normal enemies
    if (c.world && c.world.campfireAt && c.world.campfireAt(p.x, p.y)) return;
    const ang = Math.atan2(p.y - r.y, p.x - r.x);
    r.face(ang);
    if (r.style === 'mage') {
      r.attackAnimT = 0.44;
      r.attackAnimKind = 'cast';
      const spec = r.tierDef.mage;
      const b = c.spawnProjectile(2, r.x + Math.cos(ang) * 18, r.y + Math.sin(ang) * 18,
        ang, 445, Math.round(r.tierDef.dmg * 0.85), 8, 1.45, spec.boltColor || '#ff9640', 45, 0, 'magic', spec.spell || 'fire', 0.82);
      if (b) { b.sourceEntity = r; b.hostileToPlayer = true; }
      r.atkCd = 1.25 + state.rng() * 0.4;
    } else {
      r.attackAnimT = 0.42;
      r.attackAnimKind = 'melee';
      const dist = Math.hypot(p.x - r.x, p.y - r.y);
      if (dist <= 78) {
        if (state.rng() < 0.82) {
          const dmg = Math.max(5, Math.round(r.tierDef.dmg * (0.78 + state.rng() * 0.32)));
          if (RS.Followers && RS.Followers.interceptEnemyStrike && RS.Followers.interceptEnemyStrike(r, c, { range: 78, damage: dmg })) {
            r.atkCd = 1.08 + state.rng() * 0.32;
            return;
          }
          const applied = p.takeDamage(dmg, ang);
          if (applied) {
            const dealt = (p.lastDamage > 0) ? p.lastDamage : 0;
            if (dealt > 0) {
              c.spawnSplat(p, String(dealt), 'hit', !p.alive);
              if (RS.Affixes && RS.Affixes.onEnemyHitPlayer) RS.Affixes.onEnemyHitPlayer(r, dealt, c);
              RS.Render.spawnBlood(p.x, p.y, ang, 7);
              RS.Render.spawnDebris(p.x, p.y, 1, ang + Math.PI, 1);
              RS.Render.hitStop(p.alive ? 0.05 : 0.15);
              if (c.camera) {
                c.camera.addShake(p.alive ? 0.28 : 0.65);
                c.camera.kick(Math.cos(ang) * 2.4, Math.sin(ang) * 2.4);
              }
              if (c.onPlayerHit) c.onPlayerHit(dealt, r.x, r.y);
            } else {
              c.spawnSplat(p, '0', 'miss');
              RS.Render.spawnSparks(p.x, p.y - 10, 6, '#8fe6ff');
            }
          }
        } else {
          c.spawnSplat(p, '0', 'miss');
        }
      }
      r.atkCd = 1.08 + state.rng() * 0.32;
    }
  }

  // ---- Raider drinks food/potion mid-fight (visible, limited charges)
  function tryRaiderHeal(r, c) {
    if (r.healsLeft <= 0 || r.healCd > 0) return false;
    if (r.hp > r.maxHp * 0.48) return false;
    r.healsLeft--;
    r.healCd = 9.5;
    const heal = Math.min(r.maxHp - r.hp, r.tierDef.healAmt);
    r.hp += heal;
    c.spawnSplat(r, '+' + Math.round(heal), 'heal', false);
    RS.Render.spawnSparks(r.x, r.y - 12, 8, '#72f09a');
    say(r, '*eats ' + r.tierDef.healName + '*', '#8ef5a8');
    // Consume one supply if present
    for (let i = 0; i < r.supplies.length; i++) {
      if (r.supplies[i].id.indexOf('cooked_') === 0 || r.supplies[i].id === 'medkit' || r.supplies[i].id === 'bandage') {
        r.supplies[i].count--;
        if (r.supplies[i].count <= 0) r.supplies.splice(i, 1);
        break;
      }
    }
    return true;
  }

  function lootPathClear(world, r, con) {
    if (!world || !RS.CombatUtil || !RS.CombatUtil.losClear) return true;
    const col = con._collider;
    if (!col || col.disabled || col.container !== con) {
      return RS.CombatUtil.losClear(world, r.x, r.y, con.x, con.y);
    }
    // Solid chests have a centered box. Trace to just outside its near face
    // because the world counts even a segment ending on the face as blocked.
    const dx = r.x - col.x, dy = r.y - col.y;
    const scale = Math.max(Math.abs(dx) / (col.w / 2), Math.abs(dy) / (col.h / 2));
    if (scale <= 1) return false;
    const t = Math.min(1, 1 / scale + 1e-6);
    return RS.CombatUtil.losClear(world, r.x, r.y, col.x + dx * t, col.y + dy * t);
  }

  // ---- Complete looting a container or dropped pile
  function finishLootingContainer(r, con) {
    if (!con) return;
    const ls = state.lootSys;
    if (!con.items && con.state === 'closed' && RS.Loot && RS.Loot.rollContainer) {
      con.items = RS.Loot.rollContainer(con);
    }
    let took = 0;
    if (con.items && con.items.length) {
      // Take up to 4 items per search (prioritizing highest value)
      con.items.sort(function (a, b) { return itemValue(b.id, b.count) - itemValue(a.id, a.count); });
      const takeN = Math.min(con.items.length, Math.max(1, r.tierDef.bagCap - r.bag.length + 2));
      const satchelSrc = satchelOrdinarySource(con);
      for (let i = 0; i < takeN; i++) {
        const it = con.items.shift();
        if (it) {
          mergeBagItem(r.bag, it.id, it.count || 1);
          took++;
          if (satchelSrc) {
            // Loaded Rival: chest-derived units only; starter bag seeds are
            // never registered here and so can never be spilled.
            if (!r._satchelFrom) r._satchelFrom = {};
            r._satchelFrom[it.id] = (r._satchelFrom[it.id] || 0) + (it.count || 1);
          }
        }
      }
    }
    if (con.drop) {
      if (!con.items || con.items.length === 0) {
        con.state = 'open';
        if (ls && ls.containers) {
          const idx = ls.containers.indexOf(con);
          if (idx >= 0) ls.containers.splice(idx, 1);
        }
      }
    } else {
      con.state = 'open';
    }
    if (took > 0) {
      RS.Render.spawnSparks(con.x, con.y - 6, 8, '#ffd166');
      say(r, con.wildyDrop ? pick(BARKS.wildyLoot) : pick(BARKS.loot), '#ffe08a');
      // Arcane Thief Trail: when this exact successful native loot action is
      // the FINAL one that empties an Arcane supply crate, link this live
      // actual raider to the crate so RaidEvents' NPC-completion path can
      // expose the short world-local pursuit trail. Bystanders, partial
      // looters and fake shapes are never linked.
      if (con.supplyDrop && (!con.items || con.items.length === 0)) {
        con.__arcaneThief = r;
      }
    }
    // Roadmap #15: a successful native search of the rival's own expedition
    // target resolves that specific goal. Player-ledger completion remains
    // exclusively Raid.onContainerLooted's authority — rival looting never
    // touches raid.objectives here.
    if (r.expeditionGoal && r.expeditionGoal.target === con && took > 0) {
      r.expeditionGoal.resolved = true;
    }
    r.targetContainer = null;
    r.lootProgress = 0;
  }

  // Roadmap #15: public read-only view of the rival's current contested
  // expedition goal; null when none is live or the goal was resolved.
  function getExpeditionGoal(r) {
    const g = r && r.expeditionGoal;
    if (!g || g.resolved || !g.enc || g.enc.done) return null;
    return { regionId: g.regionId, kind: g.kind, encounterId: g.encounterId, target: g.target };
  }

  // ---- Core Rival Raider per-frame AI update
  function updateRivalRaider(r, dt, c) {
    // A watch lasts one update. Only continued monster combat can renew it,
    // even if roaming would immediately select the very same monster.
    const watch = r.stormAidWatch;
    r.stormAidWatch = null;
    if (!r.alive) {
      r.deadT += dt;
      if (r.deadT > 16) r.removed = true;
      return;
    }

    // Decay timers & knockback
    r.hitFlash = Math.max(0, r.hitFlash - dt * 5);
    r.hpBarT = Math.max(0, r.hpBarT - dt);
    r.hitAnimT = Math.max(0, r.hitAnimT - dt);
    r.attackAnimT = Math.max(0, r.attackAnimT - dt);
    r.alertAnimT = Math.max(0, r.alertAnimT - dt);
    r.stagger = Math.max(0, r.stagger - dt);
    r.slowT = Math.max(0, r.slowT - dt);
    r.atkCd = Math.max(0, r.atkCd - dt);
    r.healCd = Math.max(0, r.healCd - dt);
    r.barkT = Math.max(0, r.barkT - dt);
    r.goalTimer = Math.max(0, r.goalTimer - dt);
    r.noiseT = Math.max(0, r.noiseT - dt);
    r.monsterHitCd = Math.max(0, r.monsterHitCd - dt);
    r.stormTruceT = Math.max(0, (r.stormTruceT || 0) - dt);

    // Apply knockback
    if (Math.hypot(r.knockVx, r.knockVy) > 4) {
      const nx = r.x + r.knockVx * dt;
      const ny = r.y + r.knockVy * dt;
      if (!c.world || !c.world.isBlocked || !c.world.isBlocked(nx, ny, r.r)) {
        r.x = nx; r.y = ny;
      }
      const damp = Math.exp(-10 * dt);
      r.knockVx *= damp; r.knockVy *= damp;
    }

    if (r.stagger > 0) {
      r.brake(dt, c);
      r.applyTurn(dt);
      return;
    }

    const p = c.player;
    const world = c.world;
    const pDist = p && p.alive ? Math.hypot(p.x - r.x, p.y - r.y) : 99999;
    const canSeePlayer = p && p.alive && pDist <= r.archetype.sightRange &&
      !(world && world.campfireAt && world.campfireAt(p.x, p.y)) &&
      (!RS.CombatUtil || RS.CombatUtil.losClear(world, r.x, r.y, p.x, p.y));

    const speedMul = r.slowT > 0 ? 0.55 : 1.0;
    const moveSpeed = r.tierDef.speed * speedMul;

    // 1. Mid-fight healing check
    tryRaiderHeal(r, c);

    // Resolve native flight after healing and before crediting assistance.
    const pPow = canSeePlayer && estimatePlayerPower(p);
    const rPow = canSeePlayer && estimateRaiderPower(r);
    const shouldFlee = canSeePlayer && (r.hp < r.maxHp * r.archetype.fleeHpFrac ||
      (!r.provoked && pPow > rPow * r.archetype.fleeRatio));

    const tm = r.targetMonster;
    const canWatch = state.active && state.world === world && world.region && world.region.id === 'storm' &&
      !world.isDungeon && !r.removed && r.archetype.id === 'cautious_looter' &&
      r.aiState === 'fight_monster' && tm && tm.alive && !tm.removed &&
      r.attitude === 'neutral' && !r.provoked && !shouldFlee && !r.stormTruceUsed;
    // Only the first player-side hit since observation can earn a truce.
    if (canWatch && watch && watch.target === tm && tm._playerSideDamage && canSeePlayer &&
        Math.hypot(tm.x - r.x, tm.y - r.y) <= 680 && r.stormTruceT <= 0 &&
        tm.lastHitDamage >= Math.max(5, Math.ceil(tm.maxHp * 0.2))) {
      r.stormTruceT = 18;
      r.stormTruceUsed = true;
      say(r, 'Thanks for the help. Truce, for now.', '#9fe8ff');
    }

    // 2. Dynamic attitude evaluation when seeing the player
    if (canSeePlayer) {
      if (shouldFlee) {
        if (r.attitude !== 'fleeing') {
          r.attitude = 'fleeing';
          r.aiState = 'flee';
          say(r, pick(BARKS.flee), '#6ef2d6');
        }
      } else if (r.provoked || r.attitude === 'hostile' || pPow <= rPow * r.archetype.aggroRatio) {
        // An earned wary truce only suppresses opportunistic hostility; provoked
        // aggression and the low-HP flee branch above remain fully native.
        const stormTruceHolds = r.stormTruceT > 0 && !r.provoked;
        if (!stormTruceHolds && r.attitude !== 'hostile' && (r.provoked || r.archetype.id === 'aggressive_hunter' || pDist < 360)) {
          r.attitude = 'hostile';
          r.aiState = 'fight_player';
          r.alertAnimT = 0.45;
          say(r, pick(BARKS.hostile), '#ff8578');
        }
      } else if (r.attitude === 'neutral' && pDist < 260 && r.barkT <= 0) {
        say(r, pick(BARKS.neutral), '#ffe599');
      }
    }

    // 3. Boss Camper third-party check!
    if (r.archetype.id === 'boss_camper' && r.attitude !== 'fleeing' && r.aiState !== 'extract') {
      const tp = checkBossThirdParty(r);
      if (tp && r.aiState !== 'fight_player') {
        r.attitude = 'hostile';
        r.aiState = 'fight_player';
        r.goalX = tp.x;
        r.goalY = tp.y;
        say(r, pick(BARKS.thirdParty), '#d89eff');
      }
    }

    // 4. Bag fullness / late-raid extraction trigger
    const bagVal = calcBagValue(r.bag);
    const bagFull = r.bag.length >= Math.round(r.tierDef.bagCap * r.archetype.extractFill) ||
      bagVal >= r.tierDef.targetValue;
    const lowTime = state.raid && state.raid.timeLeft > 0 && state.raid.timeLeft < 130;
    if ((bagFull || lowTime) && r.aiState !== 'extract' && r.aiState !== 'fight_player' && r.aiState !== 'flee') {
      const ez = findNearestExtract(r);
      if (ez) {
        r.targetExtract = ez;
        r.aiState = 'extract';
        r.extractProgress = 0;
        say(r, pick(BARKS.extract), '#7ef7b0');
      }
    }

    // Sync Combat state field so minimap/animations reflect combat posture
    r.state = (r.aiState === 'fight_player' || r.aiState === 'fight_monster') ? 'combat' : 'patrol';

    // ---- STATE MACHINE ----

    // STATE: FLEE
    if (r.aiState === 'flee') {
      if (pDist > 920 || !p || !p.alive) {
        r.attitude = r.archetype.id === 'aggressive_hunter' ? 'hostile' : 'neutral';
        r.aiState = bagFull ? 'extract' : 'roam';
        r.goalTimer = 0;
      } else {
        const awayAng = Math.atan2(r.y - p.y, r.x - p.x);
        const fx = clamp(r.x + Math.cos(awayAng) * 420, 480, (world.w || 24000) - 480);
        const fy = clamp(r.y + Math.sin(awayAng) * 420, 480, (world.h || 16000) - 480);
        r.steer(dt, c, fx, fy, moveSpeed * 1.12);
        r.applyTurn(dt);
        return;
      }
    }

    // STATE: FIGHT PLAYER
    if (r.aiState === 'fight_player') {
      if (!p || !p.alive || pDist > 1050 || (world && world.campfireAt && world.campfireAt(p.x, p.y))) {
        r.aiState = bagFull ? 'extract' : 'roam';
        r.goalTimer = 0;
      } else if (r.hp < r.maxHp * r.archetype.fleeHpFrac && r.healsLeft <= 0) {
        r.attitude = 'fleeing';
        r.aiState = 'flee';
        say(r, pick(BARKS.flee), '#6ef2d6');
      } else {
        const desiredDist = r.style === 'mage' ? 270 : 54;
        const angToP = Math.atan2(p.y - r.y, p.x - r.x);
        if (pDist > desiredDist + 30 || !canSeePlayer) {
          r.steer(dt, c, p.x, p.y, moveSpeed * 1.04);
        } else if (r.style === 'mage' && pDist < 170) {
          // Kite backwards gently
          r.steer(dt, c, r.x - Math.cos(angToP) * 180, r.y - Math.sin(angToP) * 180, moveSpeed * 0.92);
        } else {
          // Strafe orbit
          r.orbitT -= dt;
          if (r.orbitT <= 0) { r.orbitDir = -r.orbitDir; r.orbitT = 1.1 + state.rng() * 1.4; }
          const strafeAng = angToP + r.orbitDir * (Math.PI * 0.5);
          r.steer(dt, c, r.x + Math.cos(strafeAng) * 120, r.y + Math.sin(strafeAng) * 120, moveSpeed * 0.85);
        }
        r.face(angToP);
        r.applyTurn(dt);
        if (canSeePlayer && r.atkCd <= 0) {
          if (r.style === 'mage' && pDist <= 480) attackPlayer(r, p, c);
          else if (r.style === 'melee' && pDist <= 76) attackPlayer(r, p, c);
        }
        return;
      }
    }

    // STATE: EXTRACT
    if (r.aiState === 'extract') {
      const ez = r.targetExtract || findNearestExtract(r);
      if (!ez) {
        r.aiState = 'roam';
      } else {
        r.targetExtract = ez;
        if (!inRaiderExtractRange(r, ez)) {
          r.steer(dt, c, ez.x, ez.y, moveSpeed * 1.05);
          r.applyTurn(dt);
          return;
        }
        // Inside extraction portal: channel!
        r.brake(dt, c);
        r.extractProgress += dt;
        if (r.extractProgress >= r.extractDuration) {
          // Raider extracted cleanly!
          r.extracted = true;
          r.alive = false;
          r.removed = true;
          state.extractedCount++;
          RS.Render.spawnShockwave(r.x, r.y, 90);
          RS.Render.spawnSparks(r.x, r.y - 16, 22, '#7ef7b0');
          RS.Render.spawnFloat(r.raiderName + ' EXTRACTED', r.x, r.y - 40, '#7ef7b0', 13);
        }
        return;
      }
    }

    // STATE: FIGHT MONSTER
    if (r.aiState === 'fight_monster') {
      const m = r.targetMonster;
      if (!m || !m.alive || m.removed || Math.hypot(m.x - r.x, m.y - r.y) > 680) {
        r.targetMonster = null;
        r.aiState = 'roam';
      } else {
        const md = Math.hypot(m.x - r.x, m.y - r.y);
        const desired = r.style === 'mage' ? 240 : 50;
        const angM = Math.atan2(m.y - r.y, m.x - r.x);
        // Native LOS to the target — same helper the player fight uses. A real
        // solid collider between the two hides the monster completely.
        const mLos = !world || !RS.CombatUtil || !RS.CombatUtil.losClear ||
          RS.CombatUtil.losClear(world, r.x, r.y, m.x, m.y);
        if (md > desired + 24 || !mLos) {
          // Blocked by cover: keep pressing with collision-aware steering
          // (wall slide + stuck detour) instead of standing idle in range.
          r.steer(dt, c, m.x, m.y, moveSpeed);
        } else {
          r.brake(dt, c);
        }
        r.face(angM);
        r.applyTurn(dt);
        if (mLos && r.atkCd <= 0 && md <= (r.style === 'mage' ? 430 : 72)) {
          attackMonster(r, m, c);
        }
        // Monster fights back fairly when in close range (and in sight)
        if (mLos && md < 88 && r.monsterHitCd <= 0) {
          r.monsterHitCd = 1.65 + state.rng() * 0.6;
          const mDmg = Math.max(4, Math.round(((m.def && m.def.attack && m.def.attack.damage) || 12) * 0.6));
          r.hp -= mDmg;
          r.hitFlash = 0.7;
          r.hpBarT = 2.5;
          c.spawnSplat(r, String(mDmg), 'hit', false);
          if (r.hp <= 0) {
            r.hp = 0;
            r.die(c, angM + Math.PI);
          }
        }
        if (canWatch && r.alive && m.alive && !m.removed && !m._playerSideDamage) {
          r.stormAidWatch = watch && watch.target === m ? watch : { target: m };
        }
        return;
      }
    }

    // STATE: LOOT CHEST / DROPPED PILE
    if (r.aiState === 'loot') {
      const con = r.targetContainer;
      if (!con || con.broken || (con.state === 'open' && !con.drop) ||
          (con.drop && (!con.items || con.items.length === 0))) {
        r.targetContainer = null;
        r.lootProgress = 0;
        r.aiState = 'roam';
      } else {
        const cd = Math.hypot(con.x - r.x, con.y - r.y);
        // Check if a monster is right on top of the chest blocking us
        const blocker = findNearbyMonster(r, 220);
        if (blocker && cd > 90) {
          r.targetMonster = blocker;
          r.aiState = 'fight_monster';
          return;
        }
        if (cd > 64) {
          r.steer(dt, c, con.x, con.y, moveSpeed);
          r.applyTurn(dt);
          return;
        }
        r.brake(dt, c);
        r.face(Math.atan2(con.y - r.y, con.x - r.x));
        r.applyTurn(dt);
        if (!lootPathClear(world, r, con)) {
          // Hold position against the obstruction: no progress, no theft.
          return;
        }
        r.lootProgress += dt;
        if (r.lootProgress >= r.lootDuration) {
          // Re-validate the live target and LOS at the moment of transfer so
          // a wall that appears mid-search cannot yield a through-wall theft.
          const live = r.targetContainer;
          const stillValid = live === con && !con.broken &&
            !(con.state === 'open' && !con.drop) &&
            !(con.drop && (!con.items || con.items.length === 0));
          if (stillValid && lootPathClear(world, r, con)) {
            finishLootingContainer(r, con);
            r.aiState = 'roam';
          }
        }
        return;
      }
    }

    // STATE: INVESTIGATE NOISE
    if (r.aiState === 'investigate') {
      const nd = Math.hypot(r.noiseX - r.x, r.noiseY - r.y);
      if (r.noiseT <= 0 || nd < 110) {
        r.aiState = 'roam';
      } else {
        r.steer(dt, c, r.noiseX, r.noiseY, moveSpeed * 1.04);
        r.applyTurn(dt);
        return;
      }
    }

    // STATE: CAMP BOSS (Boss Camper patrols near assigned boss lair)
    if (r.aiState === 'camp_boss' && r.campLair) {
      // Grab any nearby loot pile or fight nearby stray monster
      const nearLoot = findBestLootTarget(r, 520);
      if (nearLoot) {
        r.targetContainer = nearLoot;
        r.lootProgress = 0;
        r.aiState = 'loot';
        return;
      }
      const ld = Math.hypot(r.goalX - r.x, r.goalY - r.y);
      if (r.goalTimer <= 0 || ld < 75) {
        const spot = findValidSpot(world, r.campLair.x, r.campLair.y, 260, 560, state.rng);
        r.goalX = spot.x;
        r.goalY = spot.y;
        r.goalTimer = 6 + state.rng() * 6;
      }
      r.steer(dt, c, r.goalX, r.goalY, moveSpeed * 0.78);
      r.applyTurn(dt);
      return;
    }

    // STATE: ROAM (pick chests, dropped piles, monsters, or new map waypoints)
    // Roadmap #15: contested expedition goals take priority over generic
    // wander loot — a rival that can genuinely reach a live caravan/shrine/
    // bounty competes for it: fight the real guard roster, then claim the
    // real coffer once it unlocks. Boss campers stay bound to their lair.
    if (r.archetype.id !== 'boss_camper') {
      const goals = liveExpeditionGoals(r);
      if (goals.length) {
        const g = goals[0];
        const enc = g.enc;
        // The goal's target is always the expedition's real prize (coffer/
        // reward chest/bounty prey) — the fight stage is the means, not the end.
        const prize = g.stage.container ||
          (enc.kind === 'caravan' ? enc.chest :
            enc.kind === 'shrine' ? enc.rewardChest : (enc.enemy || null));
        r.expeditionGoal = {
          enc: enc, regionId: expeditionRegionId(), kind: enc.kind,
          encounterId: enc.id, target: prize, resolved: false,
        };
        if (g.stage.container) {
          r.targetContainer = g.stage.container;
          r.lootProgress = 0;
          r.aiState = 'loot';
          return;
        }
        let best = null, bestD = EXPEDITION_ENGAGE_RANGE;
        for (let gi = 0; gi < g.stage.monsters.length; gi++) {
          const m = g.stage.monsters[gi];
          const md = Math.hypot(m.x - r.x, m.y - r.y);
          if (md < bestD) { bestD = md; best = m; }
        }
        if (best) {
          r.targetMonster = best;
          r.aiState = 'fight_monster';
          if (r.barkT <= 0) say(r, pick(BARKS.goal), '#ffd599');
          return;
        }
        // Guardians still alive but out of reach: real approach steering
        // toward the actual encounter — never a teleport, never a fake chase.
        r.goalX = enc.x;
        r.goalY = enc.y;
        r.goalTimer = 6;
        r.steer(dt, c, enc.x, enc.y, moveSpeed);
        r.applyTurn(dt);
        return;
      }
      r.expeditionGoal = null;
    }
    const lootTarget = findBestLootTarget(r, 820);
    if (lootTarget) {
      r.targetContainer = lootTarget;
      r.lootProgress = 0;
      r.aiState = 'loot';
      return;
    }

    const mob = findNearbyMonster(r, r.archetype.id === 'aggressive_hunter' ? 380 : 210);
    if (mob && (r.archetype.id !== 'cautious_looter' || Math.hypot(mob.x - r.x, mob.y - r.y) < 160)) {
      r.targetMonster = mob;
      r.aiState = 'fight_monster';
      return;
    }

    const gd = Math.hypot(r.goalX - r.x, r.goalY - r.y);
    if (r.goalTimer <= 0 || gd < 90) {
      const spot = findValidSpot(world, r.x, r.y, 500, 1800, state.rng);
      r.goalX = spot.x;
      r.goalY = spot.y;
      r.goalTimer = 8 + state.rng() * 8;
    }
    r.steer(dt, c, r.goalX, r.goalY, moveSpeed * 0.85);
    r.applyTurn(dt);
  }

  // ---- React to combat or gathering noise
  function onNoise(x, y, radius, kind) {
    if (!state.active || !state.raiders.length) return;
    const earMul = kind === 'gather' ? 1.15 : 1.55;
    for (let i = 0; i < state.raiders.length; i++) {
      const r = state.raiders[i];
      if (!r || !r.alive || r.removed) continue;
      if (r.aiState === 'fight_player' || r.aiState === 'flee' || r.aiState === 'extract') continue;
      const d = Math.hypot(r.x - x, r.y - y);
      if (d > Math.max(460, (radius || 400) * earMul)) continue;
      if (state.rng() > r.archetype.noiseInterest) continue;
      // Cautious looter steers away from loud fights if outgeared
      if (r.archetype.id === 'cautious_looter' && kind !== 'gather') {
        const away = Math.atan2(r.y - y, r.x - x);
        r.goalX = clamp(r.x + Math.cos(away) * 650, 500, ((state.world && state.world.w) || 24000) - 500);
        r.goalY = clamp(r.y + Math.sin(away) * 650, 500, ((state.world && state.world.h) || 16000) - 500);
        r.goalTimer = 7;
        continue;
      }
      r.noiseX = x;
      r.noiseY = y;
      r.noiseT = 9.0;
      r.stormAidWatch = null;
      r.aiState = 'investigate';
      if (r.barkT <= 0) say(r, pick(BARKS.noise), '#ffd599');
    }
  }

  // ---- Wilderness / Hot-Zone player death drop persistence
  function saveWildernessDrop(player, lootSys, world) {
    try {
      if (!player || !lootSys || !lootSys.inv || !world || world.isDungeon) return;
      if (!isHotOrWildy(world, player.x, player.y)) return;
      const dropped = [];
      const invItems = lootSys.inv.items || [];
      for (let i = 0; i < invItems.length && dropped.length < 10; i++) {
        if (invItems[i] && invItems[i].id) {
          dropped.push({ id: invItems[i].id, count: invItems[i].count || 1 });
        }
      }
      if (!dropped.length) return;
      const payload = {
        x: Math.round(player.x),
        y: Math.round(player.y),
        regionId: (world.region && world.region.id) || 'isle',
        items: dropped,
        at: Date.now(),
      };
      window.localStorage.setItem(WILDY_DROP_KEY, JSON.stringify(payload));
    } catch (_) {}
  }

  const FALLEN_PACK_NAME = 'Your Fallen Pack (Wilderness)';

  // _spawnDrop pushes its container onto lootSys.containers before running
  // Juice/effects, so a throw after publication (or a failed key removal)
  // would leave a live pack that the saved payload could duplicate on the
  // next raid. Roll back only what this attempt appended.
  function rollbackFallenPack(lootSys, beforeLen) {
    try {
      const list = lootSys && lootSys.containers;
      if (!Array.isArray(list) || list.length <= beforeLen) return;
      for (let i = list.length - 1; i >= beforeLen; i--) {
        if (list[i] && list[i].name === FALLEN_PACK_NAME) list.splice(i, 1);
      }
    } catch (_) {}
  }

  function spawnSavedWildernessDrop(world, lootSys) {
    try {
      if (!world || world.isDungeon || !lootSys || !lootSys._spawnDrop) return;
      const raw = window.localStorage.getItem(WILDY_DROP_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      // Validate the entire payload before locating or mutating storage: a
      // wrong-region raid, malformed payload or failed spawn must retain the
      // pack for its home region.
      if (!data || typeof data !== 'object' || !Array.isArray(data.items) ||
          !data.items.length) return;
      if (world.region && data.regionId && world.region.id !== data.regionId) return;
      // Real finite numbers only: global isFinite() coerces null/"1400".
      if (typeof data.x !== 'number' || typeof data.y !== 'number' ||
          !isFinite(data.x) || !isFinite(data.y)) return;
      // Every item must be a known id (base or real affix/variant id present
      // in RS.ITEMS) with a finite positive integer count. Any invalid entry
      // rejects the whole payload; never filter a corrupt item and clear key.
      const catalog = RS.ITEMS;
      for (let i = 0; i < data.items.length; i++) {
        const it = data.items[i];
        if (!it || typeof it !== 'object' || typeof it.id !== 'string' ||
            !catalog || !Object.prototype.hasOwnProperty.call(catalog, it.id)) return;
        const n = it.count;
        if (typeof n !== 'number' || !isFinite(n) || n <= 0 || n !== Math.floor(n)) return;
      }
      const spot = findValidSpot(world, data.x, data.y, 10, 80, state.rng);
      // No reachable position: keep the payload for a future raid, spawn none.
      if (!restSpotOpen(world, spot.x, spot.y)) return;
      const beforeLen = Array.isArray(lootSys.containers) ? lootSys.containers.length : 0;
      try {
        const c = lootSys._spawnDrop(spot.x, spot.y, data.items, 4, FALLEN_PACK_NAME);
        if (!c) return; // null spawn: payload stays saved
        // Commit only after the key removal succeeds; on failure roll the
        // pack back so a retry cannot publish a duplicate.
        window.localStorage.removeItem(WILDY_DROP_KEY);
        c.wildyDrop = true;
        state.wildyContainer = c;
      } catch (e) {
        rollbackFallenPack(lootSys, beforeLen);
        throw e;
      }
    } catch (_) {}
  }

  // ---- Start raid: populate overworld with balanced rival raiders
  function startRaid(ctx) {
    stopRaid();
    if (!ctx || !ctx.world || ctx.world.isDungeon) return;
    state.active = true;
    state.world = ctx.world;
    state.player = ctx.player;
    state.combat = ctx.combat;
    state.lootSys = ctx.lootSys;
    state.raid = ctx.raid;
    state.rng = makeRng(((ctx.seed || 42) ^ 0x51a7c9e3) >>> 0);
    state.raiders = [];
    state.usedNames = {};
    state.spawnTimer = 45;
    state.extractedCount = 0;
    state.slainCount = 0;
    state.wildyContainer = null;
    // Roadmap #15: every live ledger encounter (guarded caravan, cursed
    // shrine, roaming bounty) is a real competing goal for rivals AND for the
    // player, so the native objective ledger tracks each one exactly once.
    ensureExpeditionObjectives();

    // Spawn any previous Wilderness death drop so both player and rival raiders can race for it!
    spawnSavedWildernessDrop(ctx.world, ctx.lootSys);

    const world = ctx.world;
    const p = ctx.player;
    const w = world.w || 24000;
    const h = world.h || 16000;
    const lairs = world.bossLairs || RS.BOSS_LAIRS || [];

    // 1. Spawn 2 Boss Campers near distinct boss lairs
    for (let i = 0; i < Math.min(2, lairs.length); i++) {
      const lair = lairs[Math.floor((i * 1.5 + state.rng()) % lairs.length)];
      if (!lair) continue;
      if (p && Math.hypot(lair.x - p.x, lair.y - p.y) < 950) continue;
      const tier = state.rng() < 0.35 ? 5 : 4;
      spawnRivalRaider({
        archetype: 'boss_camper',
        tier: tier,
        x: lair.x + (state.rng() - 0.5) * 420,
        y: lair.y + (state.rng() - 0.5) * 420,
        lair: lair,
      });
    }

    // 2. Spawn 2 Aggressive Hunters in Mid/Hot areas
    for (let i = 0; i < 2; i++) {
      let sx = w * (0.25 + state.rng() * 0.55);
      let sy = h * (0.2 + state.rng() * 0.6);
      if (p && Math.hypot(sx - p.x, sy - p.y) < 1100) {
        sx = clamp(p.x + (i === 0 ? 1500 : -1500), 800, w - 800);
      }
      const tier = isHotOrWildy(world, sx, sy) ? (state.rng() < 0.4 ? 4 : 3) : (state.rng() < 0.5 ? 3 : 2);
      spawnRivalRaider({
        archetype: 'aggressive_hunter',
        tier: tier,
        x: sx,
        y: sy,
      });
    }

    // 3. Spawn 2 Cautious Looters roaming Safe/Mid areas
    for (let i = 0; i < 2; i++) {
      let sx = w * (0.18 + state.rng() * 0.64);
      let sy = h * (0.18 + state.rng() * 0.64);
      if (p && Math.hypot(sx - p.x, sy - p.y) < 900) {
        sy = clamp(p.y + (i === 0 ? 1200 : -1200), 800, h - 800);
      }
      spawnRivalRaider({
        archetype: 'cautious_looter',
        tier: state.rng() < 0.5 ? 1 : 2,
        x: sx,
        y: sy,
      });
    }
  }

  function stopRaid(outcome) {
    if (state.active && outcome && outcome !== 'extracted') {
      saveWildernessDrop(state.player, state.lootSys, state.world);
    }
    state.active = false;
    state.raiders = [];
    state.world = null;
    state.player = null;
    state.combat = null;
    state.lootSys = null;
    state.raid = null;
  }

  // ---- Per-frame manager upkeep (prune dead/extracted, trickle replacement raiders)
  function update(dt, ctx) {
    if (!state.active) return;
    if (ctx && ctx.world && ctx.world.isDungeon) return;

    let alive = 0;
    for (let i = state.raiders.length - 1; i >= 0; i--) {
      const r = state.raiders[i];
      if (!r || r.removed) {
        state.raiders.splice(i, 1);
      } else if (r.alive) {
        alive++;
      }
    }

    // Occasionally bring in a fresh rival raider from afar if slots opened up and >2.5 min remain
    if (alive < state.maxRaiders && state.raid && (state.raid.timeLeft || 0) > 150) {
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) {
        state.spawnTimer = 65 + state.rng() * 45;
        const p = state.player;
        const w = (state.world && state.world.w) || 24000;
        const h = (state.world && state.world.h) || 16000;
        const ang = state.rng() * TAU;
        const dist = 1600 + state.rng() * 1400;
        const sx = clamp((p ? p.x : w * 0.5) + Math.cos(ang) * dist, 700, w - 700);
        const sy = clamp((p ? p.y : h * 0.5) + Math.sin(ang) * dist, 700, h - 700);
        const archId = pick(['cautious_looter', 'aggressive_hunter', 'boss_camper'], state.rng);
        const tier = isHotOrWildy(state.world, sx, sy) ? (state.rng() < 0.45 ? 4 : 3) : (state.rng() < 0.5 ? 2 : 3);
        spawnRivalRaider({ archetype: archId, tier: tier, x: sx, y: sy });
      }
    }
  }

  // ---- World-space 2D markers (OSRS nameplate, gear tier, attitude, progress rings, barks)
  function drawWorldMarkers(ctx, W, H, cam, time) {
    if (!state.active || !state.raiders.length || (state.world && state.world.isDungeon)) return;
    const S3 = RS.Scene3D;
    const use3D = !!(S3 && S3.ready && S3.screenAt);
    const zoom = (cam && cam.zoom) || 1;
    const cx = cam ? cam.x + (cam.shakeX || 0) : 0;
    const cy = cam ? cam.y + (cam.shakeY || 0) : 0;
    const ox = W / 2 - cx * zoom;
    const oy = H / 2 - cy * zoom;

    function proj(wx, wy, hOff) {
      if (use3D) {
        const out = S3.screenAt(wx, wy, hOff || 0);
        return (out && out.ok) ? out : null;
      }
      return { x: wx * zoom + ox, y: wy * zoom + oy - (hOff || 0) * zoom };
    }

    ctx.save();
    for (let i = 0; i < state.raiders.length; i++) {
      const r = state.raiders[i];
      if (!r || !r.alive || r.removed) continue;
      if (state.player && Math.hypot(state.player.x - r.x, state.player.y - r.y) > 1350) continue;
      const head = proj(r.x, r.y, 88 * (r.scale || 1));
      if (!head || head.x < -120 || head.x > W + 120 || head.y < -80 || head.y > H + 80) continue;

      const attColor = r.attitude === 'hostile' ? '#ff6b5a'
        : (r.attitude === 'fleeing' ? '#6ef2d6' : '#ffd166');
      const attIcon = r.attitude === 'hostile' ? '☠'
        : (r.attitude === 'fleeing' ? '»' : '◉');

      // Compact OSRS nameplate pill (safe for iPhone landscape)
      const label = attIcon + ' ' + r.raiderName + ' · Lv ' + r.combatLevel + ' ' + r.tierDef.label;
      ctx.font = '700 10.5px system-ui, -apple-system, sans-serif';
      const tw = ctx.measureText(label).width;
      const pw = tw + 14;
      const ph = 18;
      const px = head.x - pw / 2;
      const py = head.y - ph - 8;

      ctx.fillStyle = 'rgba(14, 12, 18, 0.78)';
      ctx.strokeStyle = attColor;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(px, py, pw, ph, 5);
      else ctx.rect(px, py, pw, ph);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = r.tierDef.color;
      ctx.fillText(label, head.x, py + ph * 0.52);

      // HP bar (always shown if hurt or hostile)
      if (r.hp < r.maxHp || r.attitude === 'hostile') {
        const bw = 54, bh = 5;
        const bx = head.x - bw / 2;
        const by = py + ph + 3;
        const frac = clamp(r.hp / Math.max(1, r.maxHp), 0, 1);
        ctx.fillStyle = 'rgba(10, 10, 14, 0.85)';
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        ctx.fillStyle = frac > 0.45 ? '#5be37d' : (frac > 0.22 ? '#ffb84d' : '#ff5555');
        ctx.fillRect(bx, by, Math.round(bw * frac), bh);
      }

      // Looting / Extracting channel bar
      if (r.aiState === 'loot' && r.lootProgress > 0) {
        const frac = clamp(r.lootProgress / r.lootDuration, 0, 1);
        const bw = 48, bx = head.x - bw / 2, by = py - 9;
        ctx.fillStyle = 'rgba(10,10,14,0.8)';
        ctx.fillRect(bx, by, bw, 4);
        ctx.fillStyle = '#ffd166';
        ctx.fillRect(bx, by, bw * frac, 4);
      } else if (r.aiState === 'extract' && r.extractProgress > 0) {
        const frac = clamp(r.extractProgress / r.extractDuration, 0, 1);
        const foot = proj(r.x, r.y, 4);
        if (foot) {
          ctx.strokeStyle = '#7ef7b0';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(foot.x, foot.y, 24, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
          ctx.stroke();
        }
      }

      // Loaded Rival: actionable spill-satchel cue on a channeling loaded
      // rival (gone once the opportunity is spent or the channel breaks).
      if (satchelOpportunity(r)) {
        ctx.font = '700 10px system-ui, -apple-system, sans-serif';
        const sw = ctx.measureText('SPILL SATCHEL').width + 12;
        // Share the nameplate row on the roomier side, leaving speech above
        // and keeping the badge away from the outer HUD on landscape screens.
        const sideX = head.x < W / 2 ? px + pw + 5 : px - sw - 5;
        const fits = sideX >= 4 && sideX + sw <= W - 4;
        const sx = fits ? sideX : clamp(head.x - sw / 2, 4, W - sw - 4);
        const sy = fits ? py + (ph - 14) / 2 : py + ph + 12;
        ctx.fillStyle = 'rgba(14, 12, 18, 0.78)';
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(sx, sy, sw, 14, 4);
        else ctx.rect(sx, sy, sw, 14);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffd166';
        ctx.fillText('SPILL SATCHEL', sx + sw / 2, sy + 7.5);
      }

      // Brief OSRS overhead speech bark
      if (r.barkT > 0 && r.barkText) {
        const alpha = clamp(r.barkT / 0.6, 0, 1);
        ctx.globalAlpha = alpha;
        ctx.font = '700 11px Georgia, serif';
        ctx.fillStyle = '#120e08';
        ctx.fillText(r.barkText, head.x + 1, py - 11);
        ctx.fillStyle = r.barkColor || '#fff099';
        ctx.fillText(r.barkText, head.x, py - 12);
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  }

  // ---- Minimap icons (distinct diamond markers for rival raiders)
  function drawMinimap(c, x0, y0, s, time) {
    if (!state.active || !state.raiders.length || (state.world && state.world.isDungeon)) return;
    c.save();
    for (let i = 0; i < state.raiders.length; i++) {
      const r = state.raiders[i];
      if (!r || !r.alive || r.removed) continue;
      const px = x0 + r.x * s;
      const py = y0 + r.y * s;
      const pulse = 0.5 + 0.5 * Math.sin(time * 6 + i * 1.7);
      const col = r.aiState === 'extract' ? '#7ef7b0'
        : (r.attitude === 'hostile' ? '#ff5555'
        : (r.attitude === 'fleeing' ? '#6ef2d6' : '#ffd166'));
      // Soft pulsing halo for hostile or extracting raiders
      if (r.attitude === 'hostile' || r.aiState === 'extract') {
        c.fillStyle = r.aiState === 'extract'
          ? 'rgba(126,247,176,' + (0.25 + 0.25 * pulse).toFixed(3) + ')'
          : 'rgba(255,85,85,' + (0.28 + 0.28 * pulse).toFixed(3) + ')';
        c.beginPath();
        c.arc(px, py, 4.4 + pulse * 1.6, 0, TAU);
        c.fill();
      }
      // Crisp diamond marker so rival raiders read apart from monster dots
      c.fillStyle = col;
      c.strokeStyle = '#140f18';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(px, py - 3.6);
      c.lineTo(px + 3.2, py);
      c.lineTo(px, py + 3.6);
      c.lineTo(px - 3.2, py);
      c.closePath();
      c.fill();
      c.stroke();
    }
    c.restore();
  }

  let regionCache=new WeakMap();
  function regionSwap(ctx) {
    if(state.world){
      // Leaving a region ends any live wary truce/observation so returning never
      // carries stale safety; the one-shot stormTruceUsed guard rides along.
      for (let i=0;i<state.raiders.length;i++){
        const rc=state.raiders[i];
        if(rc){rc.stormTruceT=0;rc.stormAidWatch=null;}
      }
      regionCache.set(state.world,Object.assign({},state));
    }
    const totals={slainCount:state.slainCount,extractedCount:state.extractedCount};
    const saved=regionCache.get(ctx.world);
    if(saved){Object.assign(state,saved,{player:ctx.player,combat:ctx.combat,lootSys:ctx.lootSys,raid:ctx.raid});ensureExpeditionObjectives();}
    else startRaid(ctx);
    Object.assign(state,totals);
  }
  function beginRegionRaid(ctx) {regionCache=new WeakMap();startRaid(ctx);}
  RS.Raiders = {
    regionSwap,beginRegionRaid,
    startRaid: startRaid,
    stopRaid: stopRaid,
    update: update,
    onNoise: onNoise,
    drawWorldMarkers: drawWorldMarkers,
    drawMinimap: drawMinimap,
    spawnRivalRaider: spawnRivalRaider,
    getExpeditionGoal: getExpeditionGoal,
    getActive: function () { return state.raiders; },
    getStats: function () {
      return {
        active: state.raiders.filter(function (r) { return r && r.alive; }).length,
        slain: state.slainCount,
        extracted: state.extractedCount,
      };
    },
  };
})();
