// Raidscape — OSRS-style accuracy rolls, per-style gear attack/defence
// bonuses (stab/slash/crush/magic/ranged), and Diablo-style elite/champion
// monster affixes (Fast, Fire-Enchanted, Frozen, Teleporter, Vampiric,
// Shielded, Extra Health, Hushbound). Classic script on window.RS.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U || {};
  const TAU = Math.PI * 2;

  // ============================================================
  // 1. OSRS COMBAT STYLES & PER-STYLE GEAR BONUSES
  // ============================================================
  const STYLES = ['stab', 'slash', 'crush', 'magic', 'ranged'];
  const STYLE_LABELS = {
    stab: 'Stab',
    slash: 'Slash',
    crush: 'Crush',
    magic: 'Magic',
    ranged: 'Ranged',
  };
  const STYLE_SHORT = {
    stab: 'STB',
    slash: 'SLS',
    crush: 'CRS',
    magic: 'MAG',
    ranged: 'RNG',
  };

  const RARITY_TIER = {
    common: 1,
    uncommon: 2,
    rare: 3,
    epic: 4,
    legendary: 5,
  };

  function emptyBonuses() {
    return {
      atk: { stab: 0, slash: 0, crush: 0, magic: 0, ranged: 0 },
      def: { stab: 0, slash: 0, crush: 0, magic: 0, ranged: 0 },
    };
  }

  // Classify a weapon's OSRS combat style from its kind and name/id.
  function weaponStyle(def) {
    if (!def) return 'crush';
    if (def.combatStyle && STYLE_LABELS[def.combatStyle]) return def.combatStyle;
    if (def.kind === 'magic') return 'magic';
    if (def.kind === 'ranged') return 'ranged';
    const tag = ((def.id || '') + ' ' + (def.name || '')).toLowerCase();
    if (/dagger|spear|rapier|lance|pike|hasta|dirk|stiletto|halberd/.test(tag)) return 'stab';
    if (/mace|hammer|maul|club|flail|staff|cudgel|warhammer|sceptre|scepter/.test(tag)) return 'crush';
    return 'slash';
  }

  // Compute deterministic OSRS-style attack & defence bonuses for any gear item.
  // Respects explicit def.atkBonuses / def.defBonuses if present, otherwise
  // derives authentic values from slot, rarity, damage/dr/accuracy stats, and
  // material archetype (plate vs leather/hide vs robes).
  function computeItemStyleBonuses(def) {
    const out = emptyBonuses();
    if (!def) return out;
    if (def.cat !== 'weapon' && def.cat !== 'armor' && def.cat !== 'ammo') return out;

    if (def.atkBonuses) {
      for (let i = 0; i < STYLES.length; i++) {
        const s = STYLES[i];
        if (typeof def.atkBonuses[s] === 'number') out.atk[s] = Math.round(def.atkBonuses[s]);
      }
    }
    if (def.defBonuses) {
      for (let i = 0; i < STYLES.length; i++) {
        const s = STYLES[i];
        if (typeof def.defBonuses[s] === 'number') out.def[s] = Math.round(def.defBonuses[s]);
      }
    }
    if (def.atkBonuses || def.defBonuses) return out;

    const rTier = RARITY_TIER[def.rarity] || 1;
    const mk = def.mk || 0;
    const scale = rTier * 8 + mk * 5;
    const tag = ((def.id || '') + ' ' + (def.name || '')).toLowerCase();
    const slot = def.slot || (def.cat === 'weapon' ? 'weapon' : (def.cat === 'ammo' ? 'ammo' : 'body'));

    if (def.cat === 'weapon') {
      const style = weaponStyle(def);
      const dmg = (def.damage || 10) * (def.bolts || 1);
      const power = Math.round(scale + dmg * 0.55);
      if (style === 'stab') {
        out.atk.stab = Math.round(power * 1.15);
        out.atk.slash = Math.round(power * 0.65);
        out.atk.crush = Math.round(power * 0.25);
        out.def.stab = Math.round(rTier * 2);
      } else if (style === 'slash') {
        out.atk.slash = Math.round(power * 1.15);
        out.atk.stab = Math.round(power * 0.45);
        out.atk.crush = Math.round(power * 0.30);
        out.def.slash = Math.round(rTier * 2);
      } else if (style === 'crush') {
        out.atk.crush = Math.round(power * 1.15);
        out.atk.stab = Math.round(power * 0.20);
        out.atk.slash = Math.round(power * 0.35);
        out.def.crush = Math.round(rTier * 2);
      } else if (style === 'magic') {
        out.atk.magic = Math.round(power * 1.10 + (def.magicAccuracy || 0) * 80);
        out.atk.crush = Math.round(rTier * 3);
        out.def.magic = Math.round(rTier * 3 + 2);
      } else if (style === 'ranged') {
        out.atk.ranged = Math.round(power * 1.15 + (def.rangedAccuracy || 0) * 80);
      }
      return out;
    }

    if (def.cat === 'ammo') {
      // Establish the real ammo identity BEFORE the magic-name heuristic:
      // arrows/bolts are ranged gear (ranged stats or arrow/bolt naming) even
      // when a tier name like "Rune Arrows" collides with rune naming, while
      // true magic runes carry magic stats or rune-style naming.
      const isRangedAmmo = (def.rangedAccuracy || 0) > 0 || (def.rangedDamageMul || 0) > 0 ||
        /arrow|bolt|dart|javelin/.test(tag);
      const isMagicAmmo = (def.magicAccuracy || 0) > 0 || (def.magicDamageMul || 0) > 0 ||
        /rune|orb|shard|mana|arcane|fire|frost|soul/.test(tag);
      if (isMagicAmmo && !isRangedAmmo) {
        out.atk.magic = Math.round(4 + rTier * 4);
      } else {
        out.atk.ranged = Math.round(6 + rTier * 6 + (def.rangedAccuracy || 0) * 60);
      }
      return out;
    }

    // Armour & accessories: slot weight + archetype (plate / leather / robe / accessory).
    const slotW = {
      body: 1.35,
      shield: 1.15,
      legs: 1.05,
      head: 0.78,
      boots: 0.55,
      gloves: 0.55,
      cape: 0.50,
      neck: 0.55,
      ring: 0.45,
    }[slot] || 0.65;

    const isRobe = /robe|cowl|hat|hood|wizard|mage|mystic|arcane|cloth|vestment|tome|focus|orb|shroud|silk|mantle|grimoire/.test(tag) ||
      ((def.magicDamageMul || 0) + (def.magicAccuracy || 0) + (def.manaBonus || 0) * 0.004 > 0.04 && (def.dr || 0) < 0.09);
    const isHide = !isRobe && (/leather|hide|dhide|chaps|coif|ranger|hunter|vambrace|scout|stalker|fur|pelt|snakeskin/.test(tag) ||
      ((def.rangedDamageMul || 0) + (def.rangedAccuracy || 0) > 0.02));
    const isAccessory = slot === 'neck' || slot === 'ring' || slot === 'cape';

    const drPower = Math.round(((def.dr || 0) * 180 + rTier * 7 + mk * 4) * slotW);

    if (isAccessory) {
      const accBase = Math.round((rTier * 4 + mk * 3) * slotW);
      out.def.stab = accBase;
      out.def.slash = accBase;
      out.def.crush = accBase;
      out.def.magic = accBase + Math.round((def.magicAccuracy || 0) * 40);
      out.def.ranged = accBase;
      if ((def.meleeAccuracy || 0) > 0 || (def.meleeDamageMul || 0) > 0 || /warrior|berserk|fury|might|str|power/.test(tag)) {
        out.atk.stab = accBase;
        out.atk.slash = accBase + 2;
        out.atk.crush = accBase;
      }
      if ((def.magicAccuracy || 0) > 0 || (def.magicDamageMul || 0) > 0 || /arcane|mage|seer|occult|sorcer/.test(tag)) {
        out.atk.magic = accBase + 4;
      }
      if ((def.rangedAccuracy || 0) > 0 || (def.rangedDamageMul || 0) > 0 || /archer|ranger|eagle|hawk/.test(tag)) {
        out.atk.ranged = accBase + 4;
      }
      if (out.atk.stab === 0 && out.atk.magic === 0 && out.atk.ranged === 0) {
        out.atk.stab = Math.max(1, Math.round(accBase * 0.6));
        out.atk.slash = Math.max(1, Math.round(accBase * 0.6));
        out.atk.crush = Math.max(1, Math.round(accBase * 0.6));
        out.atk.magic = Math.max(1, Math.round(accBase * 0.6));
        out.atk.ranged = Math.max(1, Math.round(accBase * 0.6));
      }
    } else if (isRobe) {
      // Wizard robes: high magic attack & magic defence, light melee defence.
      out.atk.magic = Math.max(2, Math.round((rTier * 5 + mk * 3) * slotW));
      out.def.magic = Math.max(4, Math.round(drPower * 1.15 + rTier * 4 * slotW));
      out.def.stab = Math.max(1, Math.round(drPower * 0.30));
      out.def.slash = Math.max(1, Math.round(drPower * 0.30));
      out.def.crush = Math.max(1, Math.round(drPower * 0.35));
      out.def.ranged = Math.max(1, Math.round(drPower * 0.25));
    } else if (isHide) {
      // Dragonhide / leather: strong ranged attack & magic/ranged def, moderate melee def.
      out.atk.ranged = Math.max(2, Math.round((rTier * 5 + mk * 3) * slotW));
      out.def.magic = Math.max(4, Math.round(drPower * 1.05));
      out.def.ranged = Math.max(4, Math.round(drPower * 0.95));
      out.def.stab = Math.max(2, Math.round(drPower * 0.70));
      out.def.slash = Math.max(2, Math.round(drPower * 0.65));
      out.def.crush = Math.max(2, Math.round(drPower * 0.72));
    } else {
      // Plate / metal armour: strong stab/slash/crush/ranged def, weak magic def (OSRS triangle!).
      out.def.stab = Math.max(4, Math.round(drPower * 1.15));
      out.def.slash = Math.max(4, Math.round(drPower * 1.20));
      out.def.crush = Math.max(3, Math.round(drPower * 0.95));
      out.def.ranged = Math.max(4, Math.round(drPower * 1.10));
      out.def.magic = -Math.max(1, Math.round(rTier * 2 * slotW));
      if (slot === 'gloves' || slot === 'boots' || slot === 'shield') {
        out.atk.stab = Math.round(rTier * 1.5);
        out.atk.slash = Math.round(rTier * 1.5);
        out.atk.crush = Math.round(rTier * 1.5);
      }
    }

    return out;
  }

  // Attach derived style bonuses onto all RS.ITEMS definitions once.
  function decorateItems() {
    if (!RS.ITEMS) return;
    for (const id in RS.ITEMS) {
      const def = RS.ITEMS[id];
      if (!def || def._styleDecorated) continue;
      if (def.cat === 'weapon' || def.cat === 'armor' || def.cat === 'ammo') {
        const b = computeItemStyleBonuses(def);
        def.atkBonuses = b.atk;
        def.defBonuses = b.def;
        if (def.cat === 'weapon') def.combatStyle = weaponStyle(def);
      }
      def._styleDecorated = true;
    }
  }

  // Aggregate total worn style attack & defence bonuses from a gear map or Player.
  function aggregateStyleBonuses(gearOrPlayer) {
    decorateItems();
    const out = emptyBonuses();
    let pieces = null;
    if (gearOrPlayer && gearOrPlayer.gearAgg && gearOrPlayer.gearAgg.pieces) {
      pieces = gearOrPlayer.gearAgg.pieces;
    } else if (gearOrPlayer && gearOrPlayer.pieces) {
      pieces = gearOrPlayer.pieces;
    } else if (gearOrPlayer && typeof gearOrPlayer === 'object') {
      pieces = gearOrPlayer;
    }
    if (!pieces) return out;
    for (const slot in pieces) {
      const v = pieces[slot];
      const def = typeof v === 'string' ? (RS.ITEMS && RS.ITEMS[v]) : v;
      if (!def) continue;
      const b = def.atkBonuses && def.defBonuses ? { atk: def.atkBonuses, def: def.defBonuses } : computeItemStyleBonuses(def);
      for (let i = 0; i < STYLES.length; i++) {
        const s = STYLES[i];
        out.atk[s] += b.atk[s] || 0;
        out.def[s] += b.def[s] || 0;
      }
    }
    return out;
  }

  // Format a concise style bonus string for item sheets / summaries.
  function formatBonusMap(map) {
    const parts = [];
    for (let i = 0; i < STYLES.length; i++) {
      const s = STYLES[i];
      const v = map[s] || 0;
      if (v !== 0) parts.push(STYLE_SHORT[s] + ' ' + (v > 0 ? '+' : '') + v);
    }
    return parts.join(' · ');
  }

  function itemStyleRows(def) {
    decorateItems();
    if (!def || (!def.atkBonuses && !def.defBonuses)) return [];
    const rows = [];
    if (def.cat === 'weapon') {
      rows.push(['Attack style', STYLE_LABELS[weaponStyle(def)] || 'Slash']);
    }
    const atkStr = def.atkBonuses ? formatBonusMap(def.atkBonuses) : '';
    const defStr = def.defBonuses ? formatBonusMap(def.defBonuses) : '';
    if (atkStr) rows.push(['Attack bonuses', atkStr]);
    if (defStr) rows.push(['Defence bonuses', defStr]);
    return rows;
  }

  // ============================================================
  // 2. OSRS ACCURACY ROLL FORMULA (PLAYER, ENEMIES & AI RAIDERS)
  // ============================================================
  // Per-enemy combat stats (levels + style attack/defence bonuses).
  const ENEMY_COMBAT_PROFILES = {
    goblin:   { atkLv: 6,  magLv: 1,  rngLv: 1,  defLv: 3,  style: 'slash',  atkBonus: 4,  def: { stab: 0,  slash: 2,  crush: 0,  magic: -6, ranged: 0 } },
    spider:   { atkLv: 8,  magLv: 1,  rngLv: 1,  defLv: 5,  style: 'stab',   atkBonus: 6,  def: { stab: 2,  slash: 4,  crush: -6, magic: 2,  ranged: 4 } },
    zombie:   { atkLv: 12, magLv: 1,  rngLv: 1,  defLv: 9,  style: 'crush',  atkBonus: 8,  def: { stab: 6,  slash: 4,  crush: 10, magic: -8, ranged: 6 } },
    skeleton: { atkLv: 16, magLv: 1,  rngLv: 18, defLv: 15, style: 'ranged', atkBonus: 14, def: { stab: 18, slash: 12, crush: -10, magic: 4, ranged: 16 } },
    wraith:   { atkLv: 18, magLv: 22, rngLv: 1,  defLv: 18, style: 'magic',  atkBonus: 18, def: { stab: 22, slash: 22, crush: 22, magic: -8, ranged: 18 } },
    raider:   { atkLv: 26, magLv: 10, rngLv: 16, defLv: 24, style: 'slash',  atkBonus: 26, def: { stab: 18, slash: 22, crush: 16, magic: 8,  ranged: 18 } },
    cultist:  { atkLv: 14, magLv: 28, rngLv: 1,  defLv: 20, style: 'magic',  atkBonus: 26, def: { stab: 6,  slash: 4,  crush: 8,  magic: 28, ranged: 2 } },
    golem:    { atkLv: 32, magLv: 1,  rngLv: 1,  defLv: 36, style: 'crush',  atkBonus: 32, def: { stab: 36, slash: 40, crush: 8,  magic: -8, ranged: 34 } },
    lich:     { atkLv: 24, magLv: 42, rngLv: 1,  defLv: 34, style: 'magic',  atkBonus: 40, def: { stab: 20, slash: 18, crush: 22, magic: 36, ranged: 14 } },
  };

  function enemyProfile(enemy) {
    if (!enemy) return ENEMY_COMBAT_PROFILES.goblin;
    const base = ENEMY_COMBAT_PROFILES[enemy.kind] || {
      atkLv: enemy.def && enemy.def.boss ? 48 : 22,
      magLv: enemy.def && enemy.def.boss ? 45 : 18,
      rngLv: enemy.def && enemy.def.boss ? 40 : 14,
      defLv: enemy.def && enemy.def.boss ? 44 : 20,
      style: (enemy.def && enemy.def.attack && enemy.def.attack.kind === 'ranged')
        ? (enemy.kind === 'skeleton' ? 'ranged' : 'magic')
        : 'crush',
      atkBonus: enemy.def && enemy.def.boss ? 44 : 20,
      def: { stab: 18, slash: 18, crush: 18, magic: 14, ranged: 18 },
    };
    const tierMul = enemy.zoneTier && enemy.zoneTier.dmgMul ? Math.max(0.85, Math.min(1.65, enemy.zoneTier.dmgMul)) : 1;
    const rankMul = enemy.rank === 'boss' ? 1.35 : (enemy.rank === 'champion' ? 1.22 : (enemy.rank === 'elite' ? 1.12 : 1));
    const mul = tierMul * rankMul;
    return {
      atkLv: Math.round(base.atkLv * mul),
      magLv: Math.round(base.magLv * mul),
      rngLv: Math.round(base.rngLv * mul),
      defLv: Math.round(base.defLv * mul),
      style: base.style,
      atkBonus: Math.round(base.atkBonus * mul),
      def: {
        stab: Math.round(base.def.stab * mul),
        slash: Math.round(base.def.slash * mul),
        crush: Math.round(base.def.crush * mul),
        magic: Math.round(base.def.magic * mul),
        ranged: Math.round(base.def.ranged * mul),
      },
    };
  }

  // Core OSRS accuracy probability from attack roll vs defence roll.
  function osrsHitChance(atkRoll, defRoll) {
    const a = Math.max(1, atkRoll);
    const d = Math.max(1, defRoll);
    const raw = a > d
      ? 1 - (d + 2) / (2 * (a + 1))
      : a / (2 * (d + 1));
    return Math.max(0.08, Math.min(0.96, raw));
  }

  // Player attacking an enemy (or hostile AI raider).
  function playerHitChance(player, enemy, styleOverride) {
    decorateItems();
    const wdef = player && player.weapon ? player.weapon.def : null;
    const style = styleOverride || weaponStyle(wdef);
    const bonuses = aggregateStyleBonuses(player);
    const gs = (player && player.gearStats) || {};
    const stance = (RS.Save && RS.Save.getCombatStance) ? RS.Save.getCombatStance() : 'balanced';

    const skillLv = function (id) {
      return (RS.Skills && RS.Skills.level) ? RS.Skills.level(id) : 1;
    };

    let effAtkLv;
    let gearPctBonus = 0;
    if (style === 'magic') {
      effAtkLv = skillLv('magic') + 8;
      gearPctBonus = gs.magicAccuracy || 0;
    } else if (style === 'ranged') {
      effAtkLv = skillLv('ranged') + (stance === 'attack' ? 3 : 1) + 8;
      gearPctBonus = gs.rangedAccuracy || 0;
    } else {
      const stanceBonus = stance === 'attack' ? 3 : (stance === 'balanced' ? 1 : 0);
      effAtkLv = skillLv('attack') + stanceBonus + 8;
      gearPctBonus = gs.meleeAccuracy || 0;
    }

    // Prayer boost if protect/might active.
    const prayMul = (player && player.prayerOn) ? 1.08 : 1.0;
    const styleAtkBonus = bonuses.atk[style] || 0;
    const atkRoll = Math.round(effAtkLv * (styleAtkBonus + 64) * (1 + gearPctBonus * 0.65) * prayMul);

    const ep = enemyProfile(enemy);
    const effDefLv = (style === 'magic' ? Math.round(ep.defLv * 0.5 + ep.magLv * 0.5) : ep.defLv) + 8;
    const defBonus = (ep.def && typeof ep.def[style] === 'number') ? ep.def[style] : 10;
    const defRoll = Math.round(effDefLv * (defBonus + 64));

    return osrsHitChance(atkRoll, defRoll);
  }

  // Enemy or AI raider attacking the player.
  function enemyHitChance(enemy, player, styleOverride) {
    decorateItems();
    const ep = enemyProfile(enemy);
    const style = styleOverride || ep.style || 'slash';
    const effAtkLv = (style === 'magic' ? ep.magLv : (style === 'ranged' ? ep.rngLv : ep.atkLv)) + 8;
    const atkRoll = Math.round(effAtkLv * (ep.atkBonus + 64));

    const bonuses = aggregateStyleBonuses(player);
    const stance = (RS.Save && RS.Save.getCombatStance) ? RS.Save.getCombatStance() : 'balanced';
    const skillLv = function (id) {
      return (RS.Skills && RS.Skills.level) ? RS.Skills.level(id) : 1;
    };
    const defLv = skillLv('defence');
    const magLv = skillLv('magic');
    const stanceDef = stance === 'defence' ? 3 : (stance === 'balanced' ? 1 : 0);
    // OSRS magic defence uses 70% Magic + 30% Defence.
    const baseDefLv = style === 'magic' ? Math.round(magLv * 0.7 + defLv * 0.3) : defLv;
    const effDefLv = baseDefLv + stanceDef + 8;
    const styleDefBonus = bonuses.def[style] || 0;
    const prayDefMul = (player && player.prayerOn) ? 1.15 : 1.0;
    const defRoll = Math.round(effDefLv * (styleDefBonus + 64) * prayDefMul);

    return osrsHitChance(atkRoll, defRoll);
  }

  function rollHit(chance, rng) {
    const r = typeof rng === 'function' ? rng() : Math.random();
    return r <= chance;
  }

  // ============================================================
  // 3. DIABLO-STYLE ELITE & CHAMPION AFFIXES
  // ============================================================
  const ELITE_AFFIXES = [
    {
      id: 'fast',
      title: 'Fast',
      short: 'FAST',
      color: '#ffe066',
      rarity: 'uncommon',
      hpMul: 1.0,
      dmgMul: 1.05,
      speedMul: 1.38,
      cdMul: 0.72,
      desc: 'Moves and attacks significantly faster.',
    },
    {
      id: 'fire',
      title: 'Fire-Enchanted',
      short: 'FIRE',
      color: '#ff6e3a',
      rarity: 'rare',
      hpMul: 1.08,
      dmgMul: 1.20,
      desc: 'Scorches on hit and explodes in flames on death.',
    },
    {
      id: 'frozen',
      title: 'Frozen',
      short: 'FROZEN',
      color: '#6ee2ff',
      rarity: 'rare',
      hpMul: 1.10,
      dmgMul: 1.08,
      desc: 'Chills targets on hit and pulses frost rings.',
    },
    {
      id: 'teleporter',
      title: 'Teleporter',
      short: 'BLINK',
      color: '#c98cff',
      rarity: 'epic',
      hpMul: 1.05,
      dmgMul: 1.10,
      desc: 'Blinks behind or beside its target during combat.',
    },
    {
      id: 'vampiric',
      title: 'Vampiric',
      short: 'VAMP',
      color: '#f05685',
      rarity: 'epic',
      hpMul: 1.10,
      dmgMul: 1.12,
      desc: 'Drains life to heal itself on every hit.',
    },
    {
      id: 'shielded',
      title: 'Shielded',
      short: 'SHIELD',
      color: '#5ce1e6',
      rarity: 'rare',
      hpMul: 1.0,
      dmgMul: 1.05,
      shieldFrac: 0.38,
      desc: 'Protected by a regenerating arcane barrier.',
    },
    {
      id: 'extra_health',
      title: 'Extra Health',
      short: 'JUGGERNAUT',
      color: '#7be882',
      rarity: 'uncommon',
      hpMul: 1.65,
      dmgMul: 1.05,
      scaleMul: 1.08,
      desc: 'Massive health pool and heavy knockback resistance.',
    },
    {
      id: 'hushbound',
      title: 'Hushbound',
      short: 'HUSH',
      color: '#b48cff',
      rarity: 'epic',
      hpMul: 1.06,
      dmgMul: 1.08,
      desc: 'Scribes a hushbound rune: after a brief warning it siphons up to 6 mana from anyone caught inside. Step away, break sight or shelter at a campfire to dodge it.',
    },
  ];

  const AFFIX_BY_ID = {};
  for (let i = 0; i < ELITE_AFFIXES.length; i++) {
    AFFIX_BY_ID[ELITE_AFFIXES[i].id] = ELITE_AFFIXES[i];
  }

  function hasAffix(enemy, id) {
    if (!enemy || !enemy.affixes || !enemy.affixes.length) return false;
    for (let i = 0; i < enemy.affixes.length; i++) {
      if (enemy.affixes[i].id === id) return true;
    }
    return false;
  }

  // Pick N distinct affixes using rng.
  function rollAffixes(count, rng, seedAffix) {
    const r = typeof rng === 'function' ? rng : Math.random;
    const out = [];
    const used = {};
    if (seedAffix && seedAffix.id && AFFIX_BY_ID[seedAffix.id]) {
      out.push(AFFIX_BY_ID[seedAffix.id]);
      used[seedAffix.id] = true;
    }
    let guard = 0;
    while (out.length < count && guard < 30) {
      guard++;
      const pick = ELITE_AFFIXES[Math.floor(r() * ELITE_AFFIXES.length)];
      if (!used[pick.id]) {
        used[pick.id] = true;
        out.push(pick);
      }
    }
    return out;
  }

  // Apply elite/champion affixes to a promoted Enemy.
  function applyToEnemy(enemy, rank, affixArg, rng) {
    if (!enemy) return;
    if (rank) enemy.rank = rank;
    let list = [];
    if (Array.isArray(affixArg) && affixArg.length) {
      for (let i = 0; i < affixArg.length; i++) {
        const a = typeof affixArg[i] === 'string' ? AFFIX_BY_ID[affixArg[i]] : affixArg[i];
        if (a) list.push(a);
      }
    } else if (rank === 'champion') {
      list = rollAffixes(2, rng, affixArg);
    } else if (rank === 'elite') {
      list = rollAffixes(1, rng, affixArg);
    }

    enemy.affixes = list;
    enemy.affix = list[0] || null;
    enemy.affixSpeedMul = 1;
    enemy.affixCdMul = 1;
    enemy.shieldMax = 0;
    enemy.shieldHp = 0;
    enemy._shieldRegenCd = 0;
    enemy._blinkCd = 3.0;
    enemy._frostPulseCd = 4.2;
    enemy._fastTrailCd = 0;
    enemy._hushWarnCd = 0; // first Hushbound rune as soon as combat starts
    enemy._hushT = -1; // -1 = idle, >0 = armed rune countdown

    let hpMul = 1;
    let dmgMul = 1;
    let scaleMul = 1;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.hpMul) hpMul *= a.hpMul;
      if (a.dmgMul) dmgMul *= a.dmgMul;
      if (a.speedMul) enemy.affixSpeedMul *= a.speedMul;
      if (a.cdMul) enemy.affixCdMul *= a.cdMul;
      if (a.scaleMul) scaleMul *= a.scaleMul;
    }

    // Apply multipliers on top of Enemy.promote base values.
    // Note: Enemy.promote already multiplied by affix.hpMul/dmgMul for list[0],
    // so only multiply by remaining affixes' hpMul/dmgMul to avoid double-counting.
    let extraHp = hpMul;
    let extraDmg = dmgMul;
    if (affixArg && !Array.isArray(affixArg) && list[0] && list[0] === affixArg) {
      extraHp /= (affixArg.hpMul || 1);
      extraDmg /= (affixArg.dmgMul || 1);
    }
    if (Math.abs(extraHp - 1) > 0.001) {
      enemy.maxHp = Math.max(1, Math.round(enemy.maxHp * extraHp));
      enemy.hp = enemy.maxHp;
    }
    if (Math.abs(extraDmg - 1) > 0.001) {
      enemy.dmgMul *= extraDmg;
      enemy._baseDmgMul = enemy.dmgMul;
    }
    if (scaleMul !== 1) {
      enemy.scale = (enemy.scale || 1) * scaleMul;
    }

    // Shielded affix: arcane barrier equal to 38% of max HP.
    if (hasAffix(enemy, 'shielded')) {
      enemy.shieldMax = Math.max(12, Math.round(enemy.maxHp * 0.38));
      enemy.shieldHp = enemy.shieldMax;
      // Shieldbreaker opening: a fully charged ward is "armed". Only an armed
      // ward that is truly shattered by a real hit can interrupt a charging
      // ordinary enemy's pending strike. Partially regenerated slivers stay disarmed.
      enemy._shieldArmed = true;
    }

    // Distinct Diablo-style name colors:
    // Elites = bright sapphire blue (#6bb8ff), Champions = rare gold (#ffd166).
    if (rank === 'elite') {
      enemy.rankColor = '#6bb8ff';
    } else if (rank === 'champion') {
      enemy.rankColor = '#ffd166';
    }
  }

  function rearmBloodsealIfExpired(enemy) {
    if (enemy._bloodsealShown && !(enemy.slowT > 0)) enemy._bloodsealShown = false;
  }

  // Per-frame affix behavior update for an alive Enemy in combat.
  function updateEnemy(enemy, dt, combat) {
    if (!enemy || !enemy.alive || !enemy.affixes || !enemy.affixes.length) return;
    const p = combat && combat.player;
    const world = combat && combat.world;

    rearmBloodsealIfExpired(enemy);

    // 1. Shielded: regenerate barrier after 6s without taking a hit.
    if (enemy.shieldMax > 0) {
      if (enemy._shieldRegenCd > 0) {
        enemy._shieldRegenCd -= dt;
      } else if (enemy.shieldHp < enemy.shieldMax) {
        const regen = enemy.shieldMax * 0.16 * dt;
        enemy.shieldHp = Math.min(enemy.shieldMax, enemy.shieldHp + regen);
        // Natural full regeneration re-arms the Shieldbreaker opening; a
        // partial sliver must never falsely re-arm it.
        if (enemy.shieldHp >= enemy.shieldMax) enemy._shieldArmed = true;
      }
    }

    if (enemy.state !== 'combat' || !p || !p.alive) {
      // Hushbound: breaking combat or losing the target cancels an armed rune.
      if (enemy._hushT > 0) enemy._hushT = -1;
      return;
    }

    const dx = p.x - enemy.x;
    const dy = p.y - enemy.y;
    const dist = Math.hypot(dx, dy);

    // 2. Fast: golden motion sparks while chasing.
    if (hasAffix(enemy, 'fast') && enemy.moving) {
      enemy._fastTrailCd -= dt;
      if (enemy._fastTrailCd <= 0) {
        enemy._fastTrailCd = 0.22;
        if (RS.Render && RS.Render.spawnSparks) {
          RS.Render.spawnSparks(enemy.x, enemy.y - 6, 2, '#ffe066');
        }
      }
    }

    // 3. Teleporter: blink to a clear flanking spot near the player every ~5.5s.
    if (hasAffix(enemy, 'teleporter')) {
      enemy._blinkCd -= dt;
      if (enemy._blinkCd <= 0 && dist > 110 && dist < 540 && enemy.windup < 0 &&
          !(world && world.campfireAt && world.campfireAt(p.x, p.y))) {
        const baseAng = Math.atan2(dy, dx) + Math.PI + (Math.random() - 0.5) * 1.4;
        const targetDist = 88 + Math.random() * 48;
        let bx = p.x + Math.cos(baseAng) * targetDist;
        let by = p.y + Math.sin(baseAng) * targetDist;
        // Campfires are safe spots: the same native boundary Enemy.steer
        // honors — a blink destination may not sit inside any campfire safe
        // rest radius expanded by this enemy's own radius, sheltered player
        // or not. Check every primary and fallback destination, never just
        // the first legal-looking one.
        const spotOk = (sx, sy) => !!(world && !world.isBlocked(sx, sy, enemy.r + 4) &&
          !(world.campfireAt && world.campfireAt(sx, sy, enemy.r)));
        let ok = spotOk(bx, by);
        if (!ok && world) {
          for (let tries = 0; tries < 6; tries++) {
            const a = Math.random() * TAU;
            bx = p.x + Math.cos(a) * 100;
            by = p.y + Math.sin(a) * 100;
            if (spotOk(bx, by)) { ok = true; break; }
          }
        }
        if (ok) {
          if (RS.Render) {
            RS.Render.spawnSparks(enemy.x, enemy.y - 10, 10, '#c98cff');
            RS.Render.spawnSmoke(enemy.x, enemy.y, baseAng, 16);
          }
          enemy.x = bx;
          enemy.y = by;
          enemy.vx = 0;
          enemy.vy = 0;
          enemy.angle = Math.atan2(p.y - by, p.x - bx);
          enemy.targetAngle = enemy.angle;
          enemy.attackCd = Math.max(enemy.attackCd, 0.45); // fair reaction window
          if (RS.Render) {
            RS.Render.spawnSparks(bx, by - 10, 12, '#c98cff');
            RS.Render.spawnFloat('BLINK!', bx, by - enemy.r - 24, '#c98cff', 11);
          }
          if (RS.Audio && RS.Audio.enemyCast) RS.Audio.enemyCast(false, 'wraith');
          enemy._blinkCd = 5.2 + Math.random() * 1.8;
        } else {
          enemy._blinkCd = 1.5;
        }
      }
    }

    // 4. Frozen: periodic frost pulse that chills nearby players.
    if (hasAffix(enemy, 'frozen')) {
      enemy._frostPulseCd -= dt;
      if (enemy._frostPulseCd <= 0 && dist < 210) {
        enemy._frostPulseCd = 5.0 + Math.random() * 1.5;
        if (RS.Render) {
          RS.Render.spawnShockwave(enemy.x, enemy.y, 130);
          RS.Render.spawnSparks(enemy.x, enemy.y - 8, 14, '#6ee2ff');
        }
        if (dist < 145) {
          // Native campfire safe shelter also blocks this frost pulse chill;
          // the ring VFX and pulse timer still run as canonical behavior.
          const sheltered = !!(world && world.campfireAt && world.campfireAt(p.x, p.y));
          if (!sheltered) {
            p.chillT = Math.max(p.chillT || 0, 2.4);
            if (RS.Render) RS.Render.spawnFloat('CHILLED!', p.x, p.y - 36, '#6ee2ff', 12);
          }
        }
      }
    }

    // 5. Hushbound: warn with a rune every >=8s during combat; 1.2s later a
    //    player still within 130 (same world, in sight, not sheltered at a
    //    campfire) loses at most 6 current mana. One pulse per warning, never
    //    repeats, never negative, no HP/inventory side effects.
    if (hasAffix(enemy, 'hushbound')) {
      if (enemy._hushT > 0) {
        enemy._hushT -= dt;
        if (enemy._hushT <= 0) {
          enemy._hushT = -1;
          // Stale-rune guard: if the actual combat clock moved past the 1.2s
          // dodge window (plus one tick of slack) or ran backwards while the
          // rune was armed, cancel silently — no shockwave, no drain. The
          // next warning still lands >=8s out via _hushWarnCd.
          const nowT = (combat && typeof combat.time === 'number') ? combat.time : null;
          const stale = enemy._hushArmT != null && nowT != null &&
            (nowT < enemy._hushArmT || nowT - enemy._hushArmT > 1.2 + 0.5);
          const sameWorld = !world || !enemy.world || enemy.world === world;
          const sheltered = !!(world && world.campfireAt && world.campfireAt(p.x, p.y, 24));
          const sight = (world && RS.CombatUtil && RS.CombatUtil.losClear)
            ? RS.CombatUtil.losClear(world, enemy.x, enemy.y, p.x, p.y)
            : true;
          if (!stale && RS.Render && RS.Render.spawnShockwave) {
            RS.Render.spawnShockwave(enemy.x, enemy.y, 130);
          }
          if (!stale && sameWorld && p.alive && dist <= 130 && !sheltered && sight) {
            const drain = Math.min(6, Math.max(0, p.mana || 0));
            if (drain > 0) {
              p.mana = Math.max(0, (p.mana || 0) - drain);
              if (RS.Render) {
                RS.Render.spawnSparks(p.x, p.y - 10, 10, '#b48cff');
                RS.Render.spawnFloat('-' + drain + ' MANA', p.x, p.y - 40, '#b48cff', 12);
              }
            }
          }
        }
      } else {
        enemy._hushWarnCd = (enemy._hushWarnCd || 0) - dt;
        if (enemy._hushWarnCd <= 0) {
          enemy._hushWarnCd = 8 + Math.random() * 2; // next warning >= 8s away
          enemy._hushT = 1.2; // dodge window before the rune fires
          // Anchor the rune to the real combat clock so a countdown left
          // pending across a session switch (e.g. a dungeon visit, where the
          // clock keeps advancing while this enemy gets no ticks) is stale.
          enemy._hushArmT = (combat && typeof combat.time === 'number') ? combat.time : null;
          if (RS.Render) {
            RS.Render.spawnFloat('HUSHBOUND RUNE — MOVE AWAY', p.x, p.y - 44, '#b48cff', 12);
          }
          if (RS.UI && RS.UI.showHint) RS.UI.showHint('HUSHBOUND RUNE — MOVE AWAY', 3);
        }
      }
    }
  }

  // Intercept incoming damage on a Shielded enemy. Returns remaining HP damage.
  function absorbDamage(enemy, dmg, combat, hitX, hitY) {
    if (!enemy) return dmg;
    // Stagger can skip updateEnemy on the frame slowT expires. Sapphire and
    // Frost Nova both hit before applying slowT, even on unshielded targets.
    rearmBloodsealIfExpired(enemy);
    if (!(enemy.shieldMax > 0)) return dmg;
    enemy._shieldRegenCd = 6.0;
    if (enemy.shieldHp <= 0) return dmg;
    const absorbed = Math.min(enemy.shieldHp, dmg);
    enemy.shieldHp -= absorbed;
    const rem = Math.max(0, Math.round(dmg - absorbed));
    if (RS.Render) {
      RS.Render.spawnSparks(hitX || enemy.x, (hitY || enemy.y) - 10, 7, '#5ce1e6');
      if (enemy.shieldHp <= 0) {
        RS.Render.spawnFloat('SHIELD BROKEN', enemy.x, enemy.y - enemy.r - 28, '#5ce1e6', 12);
      }
    }
    // Shieldbreaker opening: a real hit that fully shatters an armed ward while
    // an ordinary (non-boss/superunique) enemy is mid windup cancels that one
    // pending strike once and imposes a normal >= 0.8s attack cooldown.
    if (enemy.shieldHp <= 0 && enemy._shieldArmed) {
      enemy._shieldArmed = false;
      const ordinary = !enemy.isSuperunique && !(enemy.def && enemy.def.boss);
      if (ordinary && enemy.windup >= 0 && typeof enemy.cancelWindup === 'function') {
        enemy.cancelWindup();
        enemy.attackCd = Math.max(enemy.attackCd || 0, 0.8);
        if (RS.Render) {
          RS.Render.spawnFloat('SHATTER — STRIKE INTERRUPTED', enemy.x, enemy.y - enemy.r - 44, '#ffd166', 13);
        }
      }
    }
    return rem;
  }

  // Called when an affixed enemy lands a damaging hit on the player.
  function onEnemyHitPlayer(enemy, dealt, combat) {
    if (!enemy || !enemy.affixes || !enemy.affixes.length || dealt <= 0) return;
    const p = combat && combat.player;
    if (!p) return;

    // Vampiric: heal enemy for 45% of damage dealt. While the enemy is
    // actually frost-chilled (frost-family slowT positive), an ordinary live
    // elite/champion positive HP strike suppresses only its own lifesteal and
    // shows one visible BLOODSEAL cue per continuous chill window; repeats in
    // the same window are silent. Named bosses, superunique and world-boss
    // lifesteal stay fully independent of the tactical debuff.
    if (hasAffix(enemy, 'vampiric') && enemy.alive && enemy.hp < enemy.maxHp) {
      const frostChilled = (enemy.slowT || 0) > 0 &&
        !enemy.isSuperunique && !enemy.isWorldBoss &&
        !(enemy.def && enemy.def.boss);
      if (frostChilled) {
        if (!enemy._bloodsealShown) {
          enemy._bloodsealShown = true;
          if (RS.Render && RS.Render.spawnFloat) {
            RS.Render.spawnFloat('BLOODSEAL — LIFESTEAL SEALED', enemy.x, enemy.y - enemy.r - 44, '#6bb8ff', 12);
          }
        }
      } else {
        // Landing a genuine unchilled hit proves any prior chill has lapsed;
        // re-arm so a later fresh chill can cue once again.
        enemy._bloodsealShown = false;
        const heal = Math.max(2, Math.round(dealt * 0.45));
        enemy.hp = Math.min(enemy.maxHp, enemy.hp + heal);
        if (RS.Render) {
          RS.Render.spawnSparks(enemy.x, enemy.y - 10, 6, '#f05685');
          RS.Render.spawnFloat('+' + heal, enemy.x, enemy.y - enemy.r - 24, '#f05685', 12);
        }
      }
    }

    // Frozen: chill/slow the player for 2.2s.
    if (hasAffix(enemy, 'frozen')) {
      p.chillT = Math.max(p.chillT || 0, 2.2);
      if (RS.Render) {
        RS.Render.spawnSparks(p.x, p.y - 10, 6, '#6ee2ff');
      }
    }

    // Fire-Enchanted: apply brief burn DoT (3 ticks of small scorch damage).
    if (hasAffix(enemy, 'fire')) {
      p.burnT = Math.max(p.burnT || 0, 2.6);
      p._burnTick = p._burnTick || 0.7;
      if (RS.Render) {
        RS.Render.spawnSparks(p.x, p.y - 10, 8, '#ff6e3a');
      }
    }
  }

  // Called when an affixed enemy dies.
  function onEnemyDeath(enemy, combat) {
    if (!enemy || !enemy.affixes || !enemy.affixes.length) return;
    const p = combat && combat.player;
    const world = combat && combat.world;

    // Fire-Enchanted: fiery death nova that damages nearby player!
    if (hasAffix(enemy, 'fire')) {
      if (RS.Render) {
        RS.Render.spawnExplosion(enemy.x, enemy.y, 75, true);
        RS.Render.spawnShockwave(enemy.x, enemy.y, 125);
        RS.Render.spawnSparks(enemy.x, enemy.y - 10, 22, '#ff6e3a');
        RS.Render.spawnFloat('FIRE NOVA!', enemy.x, enemy.y - enemy.r - 28, '#ff6e3a', 14);
      }
      if (RS.Audio && RS.Audio.explosion) RS.Audio.explosion(false);
      if (combat && combat.camera) combat.camera.addShake(0.45);
      if (p && p.alive) {
        const d = Math.hypot(p.x - enemy.x, p.y - enemy.y);
        // Native campfire safe shelter blocks the fire nova HP damage; the
        // explosion VFX/sound still play as canonical affix behavior.
        const sheltered = !!(world && world.campfireAt && world.campfireAt(p.x, p.y));
        if (d < 130 && !sheltered) {
          const ang = Math.atan2(p.y - enemy.y, p.x - enemy.x);
          const dmg = Math.max(6, Math.round(10 * (enemy.dmgMul || 1)));
          const applied = p.takeDamage(dmg, ang);
          if (applied) {
            if (p.lastDamage > 0) {
              if (combat.spawnSplat) combat.spawnSplat(p, String(p.lastDamage), 'hit', !p.alive);
            } else {
              if (combat.spawnSplat) combat.spawnSplat(p, '0', 'miss');
              RS.Render.spawnSparks(p.x, p.y - 10, 6, '#8fe6ff');
            }
          }
        }
      }
    }
  }

  // Upgraded loot bonus for elites & champions with affixes.
  function lootBonusFor(enemy) {
    if (!enemy) return { extraRolls: 0, tierBump: 0, coinBonus: 0 };
    const nAffix = enemy.affixes ? enemy.affixes.length : (enemy.affix ? 1 : 0);
    if (enemy.rank === 'champion') {
      return { extraRolls: 2 + Math.max(0, nAffix - 1), tierBump: 1, coinBonus: 45 };
    }
    if (enemy.rank === 'elite') {
      return { extraRolls: 1, tierBump: nAffix > 0 ? 0.55 : 0.35, coinBonus: 20 };
    }
    return { extraRolls: 0, tierBump: 0, coinBonus: 0 };
  }

  // Helper to draw affix name plate, badges & shield bar inside osrsHealthPlate.
  // Called with ctx already translated to the health bar's origin (0, 0).
  function drawPlateExtras(ctx, e, w, h) {
    if (!e) return;
    // Shield bar sitting directly above HP bar.
    if (e.shieldMax > 0 && e.shieldHp > 0) {
      const sFrac = Math.max(0, Math.min(1, e.shieldHp / e.shieldMax));
      const sh = 3;
      ctx.fillStyle = 'rgba(8,18,24,0.9)';
      ctx.fillRect(-w / 2 - 1, -sh - 3, w + 2, sh + 2);
      ctx.fillStyle = '#5ce1e6';
      ctx.fillRect(-w / 2, -sh - 2, Math.max(1, w * sFrac), sh);
    }

    const ranked = e.rank === 'elite' || e.rank === 'champion' || e.rank === 'boss';
    if (!ranked) return;

    const topY = (e.shieldMax > 0 && e.shieldHp > 0) ? -10 : -5;
    const affixes = (e.affixes && e.affixes.length) ? e.affixes : (e.affix ? [e.affix] : []);

    // Affix badge pills above the HP bar.
    if (affixes.length) {
      ctx.save();
      ctx.font = '800 8.5px ui-monospace, "SF Mono", Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // Each affix gets its own color-coded pill, laid out side by side.
      const py = topY - 8;
      const gap = 3;
      const pills = [];
      let rowW = 0;
      for (let ai = 0; ai < affixes.length; ai++) {
        const a = affixes[ai] || {};
        const txt = a.short || (a.title ? a.title.toUpperCase() : '?');
        const pw = Math.min(80, ctx.measureText(txt).width + 9);
        pills.push({ txt: txt, w: pw, color: a.color || e.rankColor || '#ffd166' });
        rowW += pw + (ai > 0 ? gap : 0);
      }
      let px = -rowW / 2;
      ctx.lineWidth = 1;
      for (let pi = 0; pi < pills.length; pi++) {
        const pl = pills[pi];
        ctx.fillStyle = 'rgba(12,8,14,0.86)';
        ctx.beginPath();
        if (U.roundRect) U.roundRect(ctx, px, py - 6, pl.w, 12, 3);
        else ctx.rect(px, py - 6, pl.w, 12);
        ctx.fill();
        ctx.strokeStyle = pl.color;
        ctx.stroke();
        ctx.fillStyle = pl.color;
        ctx.fillText(pl.txt, px + pl.w / 2, py + 0.5, pl.w - 4);
        px += pl.w + gap;
      }
      ctx.restore();
    }

    // Colored elite/champion name above badges.
    const nameY = affixes.length ? topY - 21 : topY - 8;
    ctx.save();
    ctx.font = '700 10px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = 'rgba(10,6,2,0.9)';
    const name = e.displayName ? e.displayName() : (e.def ? e.def.name : '');
    ctx.strokeText(name, 0, nameY);
    ctx.fillStyle = e.rankColor || '#ffd166';
    ctx.fillText(name, 0, nameY);
    ctx.restore();
  }

  // Decorate items immediately if RS.ITEMS is already loaded.
  decorateItems();

  RS.Accuracy = {
    STYLES: STYLES,
    STYLE_LABELS: STYLE_LABELS,
    STYLE_SHORT: STYLE_SHORT,
    weaponStyle: weaponStyle,
    decorateItems: decorateItems,
    computeItemStyleBonuses: computeItemStyleBonuses,
    aggregateStyleBonuses: aggregateStyleBonuses,
    formatBonusMap: formatBonusMap,
    itemStyleRows: itemStyleRows,
    enemyProfile: enemyProfile,
    osrsHitChance: osrsHitChance,
    playerHitChance: playerHitChance,
    enemyHitChance: enemyHitChance,
    rollHit: rollHit,
  };

  RS.Affixes = {
    LIST: ELITE_AFFIXES,
    BY_ID: AFFIX_BY_ID,
    hasAffix: hasAffix,
    rollAffixes: rollAffixes,
    applyToEnemy: applyToEnemy,
    updateEnemy: updateEnemy,
    absorbDamage: absorbDamage,
    onEnemyHitPlayer: onEnemyHitPlayer,
    onEnemyDeath: onEnemyDeath,
    lootBonusFor: lootBonusFor,
    drawPlateExtras: drawPlateExtras,
  };

  // Keep RS.CHAMPION_AFFIXES synced with the rich Diablo-style affix pool.
  RS.CHAMPION_AFFIXES = ELITE_AFFIXES;
})();

