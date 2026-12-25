// Raidscape — player arcanist: movement, collision, aiming, mana and procedural art.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;
  const CFG = RS.CFG;
  const TAU = U.TAU;

  // Heartwood Buckler rooted guard (#24) tuning: deliberate-stillness
  // charge time, stamina cost, knockback multiplier and recovery cooldown.
  const ROOTED_STILL_NEED = 0.75;
  const ROOTED_STAMINA_COST = 12;
  const ROOTED_KB_MUL = 0.25;
  const ROOTED_CD = 6;

  // Ember Amulet earned unique burn temper (#24): while the exact boss-unique
  // amulet is genuinely worn, one truly damaging native periodic burn tick is
  // absorbed whole per EMBER_TEMPER_CD seconds of player clock. The cooldown
  // lives on the player, so swapping gear never refunds or resets it.
  const EMBER_TEMPER_CD = 12;

  // Lich Phylactery rebound (#24): when the exact boss-unique neck is worn
  // and its Magic requirement genuinely earned, a hit that
  // fully consumes an active Crystal Ward surges native mana regeneration
  // +25% for PHYLACTERY_REGEN_WINDOW s, then the power sleeps for
  // PHYLACTERY_CD s of player clock. The window and cooldown live on the
  // player, so gear swaps never refresh, double-cue or reset them.
  const PHYLACTERY_REGEN_WINDOW = 3;
  const PHYLACTERY_REGEN_MUL = 1.25;
  const PHYLACTERY_CD = 12;

  function Player(x, y, opts) {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.r = CFG.player.radius;
    this.angle = -Math.PI / 2;
    this.targetAngle = this.angle;
    this.speed = 0;
    this.moving = false;
    this.walkPhase = 0;
    this.stepTimer = 0;
    this.time = 0;

    // --- combat state ---
    const CB = CFG.combat;
    opts = opts || {};
    this.ammoCount = (typeof opts.ammoCount === 'number' && opts.ammoCount > 0) ? Math.floor(opts.ammoCount) : 0;
    // Full worn gear map (slot -> def), aggregated through RS.Equipment.
    this.gearDefs = {};
    this.weaponRevision = 0;
    this.gearAgg = null;
    this.gearStats = {};
    this.armorDef = opts.armor || null;
    this.shieldDef = null;
    this.weaponDef = opts.weapon || RS.ITEMS.staff || RS.ITEMS.wand;
    this._buildGear(opts.gearDefs || null, opts.ammoCount);
    // Milestone perk state is captured before the 28a snapshot so the deployed
    // gear share excludes Lv 50/75/99 milestone HP (earned perks are granted as
    // non-gear growth by _syncVitals, never as a gear equip delta).
    this._msSig = this._milestoneSig();
    this._msPerkHp = this._milestonePerkHp();
    // 28a: snapshot the deployed gear's vital share so the first sync frames
    // never treat deploy gear as an equip delta (deploy stays full via hp=maxHp).
    this._lastGearVitals = this._gearVitalContrib();
    const gs = this.gearStats;
    const armorHp = gs.bonusHp || 0;
    const hpSkill = RS.Skills ? RS.Skills.hitpointsStats().hpBonus : 0;
    const agi = RS.Skills ? RS.Skills.agilityStats() : { maxStamina: 100, regen: 13, sprintMul: 1.45, drain: 16 };
    this.armorHp = armorHp;
    this.maxHp = CB.playerMaxHp + armorHp + hpSkill;
    this.hp = this.maxHp;
    this.alive = true;
    this.hurtFlash = 0;

    // --- mana pool (driven by the equipped implement + Magic skill + gear) ---
    this.armorMana = gs.manaBonus || 0;
    this.magicSkill = RS.Skills ? RS.Skills.magicStats() : { manaBonus: 0, regenMul: 1, spreadMul: 1, damageMul: 1 };
    const wdef = this.weaponDef;
    this.manaMax = (wdef.manaPool || 0) + this.magicSkill.manaBonus + this.armorMana;
    this.mana = this.manaMax;
    this.weapon = {
      def: wdef,
      cooldown: 0,
      kick: 0,
      flash: 0,
      shotsFired: 0,
    };

    // --- prayer: drains while active, regenerates while resting ---
    const defLv = RS.Skills ? RS.Skills.level('defence') : 1;
    this.maxPrayer = 100 + Math.floor(defLv * 0.25) + (gs.prayerBonus || 0);
    this.prayer = this.maxPrayer;
    this.prayerOn = false;
    // Warrior timed frontal prayer shield brace (#22): a short window after
    // freshly toggling prayer on, the first frontal melee hit braced with a
    // real shield soaks 25% of post-mitigation damage for 6 extra prayer.
    this.braceWindowT = 0;   // countdown of the 0.65s fresh-toggle window
    this.braceCd = 0;        // 6s cooldown so re-toggling can't chain braces

    // Heartwood Buckler rooted guard (#24): the Elder Treant's unique buckler
    // answers deliberate stillness. With it worn, standing without movement
    // input for ROOTED_STILL_NEED s "plants" Living Roots: the next real
    // HP-reaching hit roots the hero down for ROOTED_STAMINA_COST stamina and
    // cuts that hit's knockback to ROOTED_KB_MUL, then roots stay dormant for
    // ROOTED_CD s. HP damage, prayer and Defence are never touched - a pure
    // stationary positional tradeoff, never a passive stat stack.
    this.rootedStillT = 0;   // seconds of continuous no-input stillness
    this.rootedCd = 0;       // 6s cooldown so roots cannot chain hit-to-hit
    // Ember Amulet temper (#24): bounded 12s player-clock recovery, kept on
    // the hero so unequip/re-equip cannot reset the charge.
    this._emberTemperCd = 0;
    // Lich Phylactery rebound (#24): transient 3s mana-regen surge window and
    // its own independent 12s player-clock cooldown. Pure hero state: nothing
    // is debited or credited, no Save data changes, and _buildGear never
    // touches either field so swaps cannot reset them.
    this._phylacteryRegenT = 0;
    this._phylacteryCd = 0;

    // --- stamina / sprint (Agility skill) ---
    this.maxStamina = agi.maxStamina;
    this.stamina = agi.maxStamina;
    this.sprinting = false;
    this.exhausted = false;
    this.invuln = 0;
    this.hitDir = 0;
    this.hitDirT = 0;
    this.deathT = 0;
    this.kills = 0;
    this.lastDamage = 0;

    // --- shrine buff + campfire rest state ---
    this.buff = null;
    // Separate timed Mastery Emote surge (seconds remaining). Lives apart
    // from the single shrine buff slot: neither overwrites the other.
    this.masterySurgeT = 0;
    this.atCampfire = false;
    this.restHealAcc = 0;
    this.restFloatT = 0;
    this.restEmberT = 0;

    // --- art-pack animation + knockback state ---
    this.actionAnim = null;     // 'cast' | 'melee' | null
    this.actionT = 0;
    this.actionDur = 0;
    this.hitAnimT = 0;
    this.knockVx = 0;
    this.knockVy = 0;
    this._draw = 'player';
    this._sortY = y;
  }

  // Rebuild worn-gear definitions and aggregate stats. Accepts a slot->def or
  // slot->id map; falls back to legacy weapon/armor options when absent.
  Player.prototype._buildGear = function (gearDefs, ammoCount) {
    let source = gearDefs;
    if (!source) {
      source = {};
      if (this.weaponDef) source.weapon = this.weaponDef;
      if (this.armorDef) source.body = this.armorDef;
    }
    const n = (typeof ammoCount === 'number') ? ammoCount : (source.ammo ? 1 : 0);
    const oldWeapon = this.gearDefs.weapon;
    this._gearSource = source;
    this.gearDefs = {};
    if (RS.Equipment) {
      this.gearAgg = RS.Equipment.aggregate(source, { ammoCount: n });
      this.gearDefs = this.gearAgg.pieces;
    } else {
      for (const slot in source) {
        const v = source[slot];
        const def = typeof v === 'string' ? RS.Items.get(v) : v;
        if (def) this.gearDefs[slot] = def;
      }
      this.gearAgg = { stats: {}, pieces: this.gearDefs };
    }
    this.gearStats = this.gearAgg.stats || {};
    if (this.gearDefs.body) this.armorDef = this.gearDefs.body;
    this.shieldDef = this.gearDefs.shield || null;
    this.armorHp = this.gearStats.bonusHp || 0;
    this.armorMana = this.gearStats.manaBonus || 0;
    // An in-flight shot must notice even a swap away and back between ticks.
    // Rebuilding stats or changing another slot leaves the weapon unchanged.
    const worn = this.gearDefs.weapon;
    if ((oldWeapon && oldWeapon.id) !== (worn && worn.id)) this.weaponRevision++;
    if (this.gearDefs.weapon) this.weaponDef = this.gearDefs.weapon;
    if (this.weapon && this.weapon.def !== this.weaponDef) this.weapon.def = this.weaponDef;
    // Losing warrior gear cancels the brace even if re-equipped before the next hit.
    if (this.braceWindowT > 0 && !this._hasBraceGear()) this.braceWindowT = 0;
    // Losing the Heartwood Buckler cancels the rooted charge even if it is
    // re-equipped before the next hit; the cooldown itself is never refunded.
    if (this.rootedStillT > 0 && !this._hasRootedGuardGear()) this.rootedStillT = 0;
  };

  // Swap worn gear mid-raid (equip / unequip from the pack). Recomputes the
  // aggregate, then updates the gear-derived vital caps. Equip/unequip deltas
  // never hand out free HP/mana/prayer (28a); growth from skill levels and
  // diary perks is still granted immediately (see _syncVitals).
  Player.prototype.applyGearDefs = function (gearDefs, ammoCount) {
    const n = (typeof ammoCount === 'number') ? ammoCount : this.ammoCount;
    this.ammoCount = n || 0;
    this._buildGear(gearDefs || {}, this.ammoCount);
    this._syncVitals(true);
  };

  // 28a: gear-derived share of each max vital (weapon implement + gear stats),
  // excluding skill-level contributions which are re-read live in _syncVitals.
  // Equip/unequip changes to this share must never be granted as free vitals;
  // only non-gear growth (skill levels, diary perks) is granted.
  Player.prototype._gearVitalContrib = function () {
    const gs = this.gearStats || {};
    const wd = (this.weapon && this.weapon.def) ? this.weapon.def : (this.weaponDef || {});
    // Milestone perk HP rides inside gearStats.bonusHp but is earned non-gear
    // growth; keep it out of the gear share so 28a never treats a milestone as
    // an equip delta (and never withholds milestone HP as "gear").
    const perkHp = this._msPerkHp || 0;
    return {
      hp: Math.max(0, (gs.bonusHp || 0) - perkHp),
      mana: (wd.manaPool || 0) + (gs.manaBonus || 0),
      prayer: gs.prayerBonus || 0,
    };
  };

  // Skill milestone tiers (Lv 50/75/99) folded into the aggregate by
  // RS.Enchanting. Cheap per-frame signature (integer tier per skill); the
  // heavy gear aggregate is only rebuilt when the signature actually changes.
  Player.prototype._milestoneSig = function () {
    if (!RS.Skills || !RS.Skills.level) return '';
    const order = RS.SKILL_ORDER || [];
    let s = '';
    for (let i = 0; i < order.length; i++) {
      const lv = RS.Skills.level(order[i]);
      s += lv >= 99 ? '3' : lv >= 75 ? '2' : lv >= 50 ? '1' : '0';
    }
    return s;
  };

  Player.prototype._milestonePerkHp = function () {
    if (!RS.Enchanting || !RS.Enchanting.getPerks) return 0;
    const p = RS.Enchanting.getPerks();
    return (p && p.bonusHp) || 0;
  };

  // Refresh the aggregate exactly once when milestone state changes (level-up
  // mid-raid), keeping gearDefs/ammo identical. No-op while unchanged, so this
  // stays cheap per frame.
  Player.prototype._syncMilestones = function () {
    if (!RS.Skills || !RS.Enchanting || !RS.Enchanting.getPerks) return;
    const sig = this._milestoneSig();
    if (sig === this._msSig) return;
    this._msSig = sig;
    this._msPerkHp = this._milestonePerkHp();
    if (RS.Equipment) this._buildGear(this._gearSource || {}, this.ammoCount);
  };

  Player.prototype._syncVitals = function (adjust) {
    this._syncMilestones();
    const gs = this.gearStats || {};
    const lastG = this._lastGearVitals || { hp: 0, mana: 0, prayer: 0 };
    const gNow = this._gearVitalContrib();
    const hpSkill = RS.Skills ? RS.Skills.hitpointsStats().hpBonus : 0;
    const _dp = (RS.Collection && RS.Collection.getDiaryPerks) ? RS.Collection.getDiaryPerks() : null;
    const hpMul = 1 + ((_dp && _dp.maxHpMul) || 0);
    const manaMul = 1 + ((_dp && _dp.maxManaMul) || 0);
    const wantHp = Math.round((CFG.combat.playerMaxHp + (gs.bonusHp || 0) + hpSkill) * hpMul);
    // A gear loss can hide earned growth even when the final cap falls or stays flat.
    // 28a: counterfactual cap with the PREVIOUS gear share but current non-gear
    // factors, rounded identically. When only gear changed, cfHp === maxHp so
    // the grant below is exactly 0 (no free refill, rounding-proof); when only
    // non-gear factors grew, cfHp === wantHp so growth is granted in full.
    const cfHp = Math.round((CFG.combat.playerMaxHp + lastG.hp + (this._msPerkHp || 0) + hpSkill) * hpMul);
    const hpGrant = adjust ? Math.max(0, cfHp - this.maxHp) : 0;
    if (hpGrant > 0 || wantHp < this.maxHp) {
      this.hp = Math.min(wantHp, this.hp + hpGrant);
    }
    this.maxHp = wantHp;
    this.armorHp = gs.bonusHp || 0;
    this.magicSkill = RS.Skills ? RS.Skills.magicStats() : this.magicSkill;
    const wdef = this.weapon.def || this.weaponDef;
    const wantMana = Math.round(((wdef.manaPool || 0) + this.magicSkill.manaBonus + (gs.manaBonus || 0)) * manaMul);
    // 28a: same rounded-counterfactual rule as HP (see cfHp).
    const cfMana = Math.round((lastG.mana + this.magicSkill.manaBonus) * manaMul);
    const manaGrant = adjust ? Math.max(0, cfMana - this.manaMax) : 0;
    if (manaGrant > 0 || wantMana < this.manaMax) {
      this.mana = Math.min(wantMana, this.mana + manaGrant);
    }
    this.manaMax = wantMana;
    const defLv = RS.Skills ? RS.Skills.level('defence') : 1;
    const wantPrayer = 100 + Math.floor(defLv * 0.25) + (gs.prayerBonus || 0);
    // 28a: same rounded-counterfactual rule as HP (see cfHp).
    const cfPrayer = 100 + Math.floor(defLv * 0.25) + lastG.prayer;
    const prayerGrant = adjust ? Math.max(0, cfPrayer - this.maxPrayer) : 0;
    if (prayerGrant > 0 || wantPrayer < this.maxPrayer) {
      this.prayer = Math.min(wantPrayer, this.prayer + prayerGrant);
    }
    this.maxPrayer = wantPrayer;
    this.armorMana = gs.manaBonus || 0;
    this._lastGearVitals = gNow;
  };

  Player.prototype.manaCostMul = function () {
    const r = (this.gearStats && this.gearStats.manaCostReduction) || 0;
    const _dp = (RS.Collection && RS.Collection.getDiaryPerks) ? RS.Collection.getDiaryPerks() : null;
    const diaryR = _dp && _dp.manaCostMul ? -_dp.manaCostMul : 0;
    return 1 - Math.min(0.7, r + diaryR);
  };

  Player.prototype.heal = function (amount) {
    if (!this.alive || !(amount > 0)) return 0;
    const _dp = (RS.Collection && RS.Collection.getDiaryPerks) ? RS.Collection.getDiaryPerks() : null;
    const boosted = amount * (1 + ((_dp && _dp.healMul) || 0));
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + boosted);
    return Math.round(this.hp - before);
  };

  Player.prototype.restoreMana = function (amount) {
    if (!this.alive || !(amount > 0)) return 0;
    const before = this.mana;
    this.mana = Math.min(this.manaMax, this.mana + amount);
    return Math.round(this.mana - before);
  };

  Player.prototype.updateWeaponTimers = function (dt) {
    const w = this.weapon;
    w.kick = Math.max(0, w.kick - dt * 9);
    w.flash = Math.max(0, w.flash - dt * 26);
    if (w.cooldown > 0) w.cooldown -= dt;
  };

  Player.prototype.togglePrayer = function () {
    if (!this.alive) return false;
    if (!this.prayerOn && this.prayer <= 0) return false;
    this.prayerOn = !this.prayerOn;
    // Only a fresh toggle opens the brace window; toggling off closes it.
    this.braceWindowT = this.prayerOn && this._hasBraceGear() ? 0.65 : 0;
    return true;
  };

  Player.prototype._hasBraceGear = function () {
    // weaponDef can retain the previous weapon when the slot is empty.
    if (!this.shieldDef || !this.gearDefs.weapon) return false;
    const weapon = (this.weapon && this.weapon.def) || this.weaponDef;
    return weapon.kind === 'melee';
  };

  Player.prototype._timedBraceReady = function (fromAngle) {
    if (!this._hasBraceGear()) return false;
    if (!this.prayerOn || !(this.braceWindowT > 0) || this.braceCd > 0) return false;
    if (this.prayer < 6) return false;
    // fromAngle points from the attacker toward the hero, so a frontal
    // attacker sits opposite the hero's facing (fromAngle - angle ≈ π).
    // d is the deviation from that opposite-facing point, in [-π, π).
    const TAU = Math.PI * 2;
    let d = ((fromAngle - this.angle) % TAU + TAU) % TAU - Math.PI;
    return Math.abs(d) <= Math.PI / 3;
  };

  // Heartwood Buckler rooted guard (#24): eligibility is the exact boss-unique
  // shield identity (paid socketed variants keep .base), never a generic
  // "a shield" check, so no other gear can borrow the power.
  Player.prototype._hasRootedGuardGear = function () {
    const shield = this.shieldDef;
    if (!shield) return false;
    return (shield.base || shield.id) === 'treant_heartwood';
  };

  // Ember Amulet burn temper (#24): eligibility is the exact boss-unique
  // amulet identity (paid socketed variants keep .base) actually worn at the
  // neck slot with its Defence requirement genuinely earned, so no other gear
  // and no unearned copy can borrow the temper.
  Player.prototype._hasEmberTemperGear = function () {
    const neck = this.gearDefs && this.gearDefs.neck;
    if (!neck) return false;
    if ((neck.base || neck.id) !== 'molten_amulet') return false;
    if (RS.Equipment && RS.Equipment.meetsReq && !RS.Equipment.meetsReq(neck)) return false;
    return true;
  };

  // Lich Phylactery rebound (#24): eligibility is the exact boss-unique neck
  // identity (paid socketed variants keep .base) actually worn at the neck
  // slot with its Magic 22 requirement genuinely earned, so no ordinary neck
  // and no unearned copy can borrow the rebound.
  Player.prototype._hasPhylacteryGear = function () {
    const neck = this.gearDefs && this.gearDefs.neck;
    if (!neck) return false;
    if ((neck.base || neck.id) !== 'lich_phylactery') return false;
    if (RS.Equipment && RS.Equipment.meetsReq && !RS.Equipment.meetsReq(neck)) return false;
    return true;
  };

  // Ring of Tides mana ward (#35): eligibility is the exact ring-unique
  // identity (paid socketed variants keep .base) actually worn at the ring
  // slot with its Magic 18 requirement genuinely earned, so no other ring
  // and no unearned copy can borrow the ward.
  Player.prototype._hasTideWardGear = function () {
    const ring = this.gearDefs && this.gearDefs.ring;
    if (!ring) return false;
    if ((ring.base || ring.id) !== 'ring_tide') return false;
    if (RS.Equipment && RS.Equipment.meetsReq && !RS.Equipment.meetsReq(ring)) return false;
    return true;
  };

  // Roots only answer a deliberately planted hero: 0.75s of continuous
  // stillness, off cooldown and able to pay the stamina cost. Anything else
  // (moving, brief pauses, empty stamina) keeps true normal knockback.
  Player.prototype._rootedGuardReady = function () {
    if (!this._hasRootedGuardGear()) return false;
    if (!(this.rootedStillT >= ROOTED_STILL_NEED) || this.rootedCd > 0) return false;
    return this.stamina >= ROOTED_STAMINA_COST;
  };

  // Grant a temporary shrine buff (replaces any active one).
  Player.prototype.grantBuff = function (def) {
    this.buff = {
      id: def.id, name: def.name, kind: def.kind, icon: def.icon, color: def.color,
      desc: def.desc, dur: def.dur, t: def.dur,
      shield: def.shield || 0, shieldMax: def.shield || 0,
      // Authored modifiers (e.g. Forgotten Runic Obelisk's +25% dmg / +18% speed)
      // are retained on the buff and only applied while it is active.
      dmgMul: typeof def.dmgMul === 'number' ? def.dmgMul : 0,
      speedMul: typeof def.speedMul === 'number' ? def.speedMul : 0,
    };
    return this.buff;
  };

  Player.prototype.hasBuff = function (kind) {
    return !!(this.buff && this.buff.kind === kind);
  };

  // Lv 99 Skillcape Mastery Emote: a timed +25% damage & speed surge that
  // is separate from shrine buffs. Direct set (no refresh) — the 45s emote
  // cooldown outlasts the 15s surge, so overlap cannot occur anyway.
  Player.prototype.grantMasterySurge = function (dur) {
    this.masterySurgeT = Math.max(0, dur || 0);
  };

  Player.prototype.hasMasterySurge = function () {
    return this.masterySurgeT > 0;
  };

  // style: the true attack skill of the hit ('melee'/'ranged'/'magic'),
  // e.g. an ability cast; falls back to the held weapon's kind when absent.
  Player.prototype.damageMul = function (style) {
    let mul = this.hasBuff('damage') ? 1.25 : 1;
    if (this.buff && this.buff.kind === 'arcane_blessing' && this.buff.dmgMul > 0) mul *= this.buff.dmgMul;
    if (this.hasMasterySurge()) mul *= 1.25;
    const _dp = (RS.Collection && RS.Collection.getDiaryPerks) ? RS.Collection.getDiaryPerks() : null;
    if (_dp) {
      const k = style || (this.weaponDef && this.weaponDef.kind);
      if (k === 'melee') mul *= (1 + (_dp.meleeDmgMul || 0));
      else if (k === 'ranged') mul *= (1 + (_dp.rangedDmgMul || 0));
      else mul *= (1 + (_dp.magicDmgMul || 0));
    }
    return mul;
  };

  Player.prototype.takeDamage = function (amount, fromAngle) {
    if (!this.alive || this.invuln > 0) return false;
    const defStats = RS.Skills ? RS.Skills.defenceStats() : { dr: 0, prayerDR: 0.05 };
    const gs = this.gearStats || {};
    const armorDr = (typeof gs.dr === 'number') ? gs.dr : (this.armorDef && this.armorDef.dr ? this.armorDef.dr : 0);
    const _dpDr = (RS.Collection && RS.Collection.getDiaryPerks) ? (RS.Collection.getDiaryPerks().drBonus || 0) : 0;
    const dr = Math.min(0.85, armorDr + (defStats.dr || 0) + _dpDr);
    let mult = 1 - dr;
    if (this.prayerOn) mult *= (1 - (defStats.prayerDR || 0.05));
    const final = Math.max(1, Math.round(amount * mult));

    // Crystal ward: a shield buff soaks damage before it reaches hitpoints.
    let hpDamage = final;
    let rootedGuard = false;
    let wardFullyConsumed = false;
    let wardTookHit = false;
    if (this.buff && this.buff.kind === 'shield' && this.buff.shield > 0) {
      const absorbed = Math.min(this.buff.shield, final);
      this.buff.shield -= absorbed;
      wardTookHit = absorbed > 0;
      hpDamage = final - absorbed;
      if (hpDamage <= 0) {
        RS.Render.spawnSparks(this.x, this.y - 10, 5, '#8fe6ff');
        RS.Render.spawnFloat('WARD -' + absorbed, this.x, this.y - 34, '#8fe6ff', 12);
        if (RS.Scene3D && RS.Scene3D.ready && typeof RS.Scene3D.spawnFx === 'function') {
          RS.Scene3D.spawnFx(this.x, this.y, {
            color: '#8fe6ff', count: 10, speed: 150, spread: 20, height: 40,
            flashColor: '#8fe6ff', flashIntensity: 0.7, flashDist: 600, flashLife: 0.16, flashHeight: 42
          });
        }
      }
      if (this.buff.shield <= 0) {
        this.buff = null;
        wardFullyConsumed = true;
        RS.Render.spawnFloat('WARD BROKEN', this.x, this.y - 46, '#c9b48a', 13);
      }
    }

    // Ring of Tides mana ward (#35): a genuine ring-unique wearer with prayer
    // genuinely off, no crystal ward absorption on this hit and a real raw hit
    // converts up to 30% of the post-native-DR damage at exactly 2 mana per
    // whole HP absorbed, paying only what the current mana pool affords. The
    // remaining HP damage then flows through every native consequence -
    // defence XP, knockback, audio, death - from the post-conversion value.
    // A ward-soaked hit, active prayer, a zero raw hit, unmet Magic 18 or any
    // other ring never spends mana; the cap keeps absorption below full.
    if (amount > 0 && !this.prayerOn && !wardTookHit && this._hasTideWardGear()) {
      const tideAbsorbed = Math.min(Math.floor(final * 0.30), Math.floor(this.mana / 2));
      if (tideAbsorbed > 0) {
        this.mana -= tideAbsorbed * 2;
        hpDamage = final - tideAbsorbed;
        RS.Render.spawnFloat('TIDE WARD -' + tideAbsorbed, this.x, this.y - 46, '#59c7e8', 13);
      }
    }

    // Warrior timed frontal prayer shield brace: only when the hit actually
    // reaches HP (a full crystal ward soak consumes nothing and braced
    // nothing), spends exactly 6 prayer and softens the remaining damage 25%.
    if (hpDamage > 0 && this._timedBraceReady(fromAngle)) {
      this.prayer = Math.max(0, this.prayer - 6);
      this.braceCd = 6;
      this.braceWindowT = 0;
      hpDamage = Math.max(1, Math.round(hpDamage * 0.75));
      RS.Render.spawnFloat('BRACED!', this.x, this.y - 46, '#ffd76a', 13);
    }

    // Heartwood Buckler rooted guard: a planted hero wearing the unique
    // buckler roots down on a real HP-reaching hit - exactly 12 stamina and
    // 6s of cooldown, knockback cut 75%, HP damage never softened. A full
    // crystal ward soak (hpDamage 0) or a moving hero never triggers it.
    if (hpDamage > 0 && this._rootedGuardReady()) {
      this.stamina = Math.max(0, this.stamina - ROOTED_STAMINA_COST);
      this.rootedCd = ROOTED_CD;
      this.rootedStillT = 0;
      rootedGuard = true;
      RS.Render.spawnFloat('ROOTED GUARD!', this.x, this.y - 46, '#9fe07a', 13);
    }

    this.lastDamage = hpDamage;
    this.hurtFlash = hpDamage > 0 ? 1 : 0.35;
    this.invuln = CFG.combat.hitInvuln;
    this.hitDir = fromAngle;
    this.hitDirT = 1.2;
    this.hitAnimT = hpDamage > 0 ? 0.222 : 0;
    if (hpDamage > 0) {
      if (RS.Mounts && RS.Mounts.onPlayerHit) RS.Mounts.onPlayerHit(this, hpDamage);
      this.hp = Math.max(0, this.hp - hpDamage);
      RS.Audio.hurt();
      if (RS.Skills) {
        const stance = (RS.Save && RS.Save.getCombatStance) ? RS.Save.getCombatStance() : 'balanced';
        RS.Skills.addXp('defence', hpDamage * (stance === 'defence' ? 2.6 : 1.8));
      }
      // 3D hit sparks + a brief red flash light on the wizard.
      if (RS.Scene3D && RS.Scene3D.ready && typeof RS.Scene3D.spawnFx === 'function') {
        const dying = this.hp <= 0;
        RS.Scene3D.spawnFx(this.x, this.y, {
          color: '#ff6a5a', count: dying ? 24 : 12, speed: 190, spread: 26, height: 42,
          flashColor: '#ff8a5c', flashIntensity: dying ? 1.9 : 0.85, flashDist: 700, flashLife: 0.2, flashHeight: 46
        });
      }
    }
    if (this.hp <= 0) {
      this.alive = false;
      this.deathT = 0;
      this.vx = 0;
      this.vy = 0;
      this.knockVx = 0;
      this.knockVy = 0;
      this.buff = null;
      this.atCampfire = false;
      RS.LootUI && RS.LootUI.closeLore && RS.LootUI.closeLore();
    } else if (hpDamage > 0) {
      // Knock the wizard back from the attacker, capped so it never feels floaty.
      // A rooted guard hit keeps the same force family but only 25% of it.
      const kb = U.clamp(64 + hpDamage * 4, 64, 250) * (rootedGuard ? ROOTED_KB_MUL : 1);
      this.knockVx += Math.cos(fromAngle) * kb;
      this.knockVy += Math.sin(fromAngle) * kb;
    }
    // Lich Phylactery rebound (#24): a live hero with a genuine mana deficit
    // whose active Crystal Ward was fully consumed, even with no HP damage,
    // gains +25% native mana regeneration for 3s and shows one bounded
    // cue. Full mana, a killed hero, ordinary gear, unmet requirements,
    // partial absorption, expired or replaced wards never trigger it, and no
    // damage, HP, ward, prayer or reward value changes here - only this pure
    // transient window plus the independent 12s cooldown clock.
    if (wardFullyConsumed && this.alive &&
        this.mana < this.manaMax && this._phylacteryCd <= 0 && this._hasPhylacteryGear()) {
      this._phylacteryRegenT = PHYLACTERY_REGEN_WINDOW;
      this._phylacteryCd = PHYLACTERY_CD;
      RS.Render.spawnFloat('PHYLACTERY REBOUND', this.x, this.y - 58, '#b48fe6', 13);
    }
    return true;
  };

  // Trigger a one-shot wizard animation strip ('cast' or 'melee').
  Player.prototype.playAnim = function (name, dur) {
    if (RS.Mounts && RS.Mounts.onPlayerAction) RS.Mounts.onPlayerAction();
    this.actionAnim = name;
    this.actionDur = dur || 0.44;
    this.actionT = this.actionDur;
  };

  Player.prototype.update = function (dt, input, world, cam, viewW, viewH, onStep, facingOverride) {
    this.time += dt;
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.6);
    this.invuln = Math.max(0, this.invuln - dt);
    if (this.braceWindowT > 0) {
      this.braceWindowT -= dt;
      // snap away float dust so the 0.65s window truly expires
      if (this.braceWindowT < 1e-6) this.braceWindowT = 0;
    }
    if (this.braceCd > 0) this.braceCd = Math.max(0, this.braceCd - dt);
    if (this.rootedCd > 0) this.rootedCd = Math.max(0, this.rootedCd - dt);
    if (this._emberTemperCd > 0) this._emberTemperCd = Math.max(0, this._emberTemperCd - dt);
    if (this._phylacteryRegenT > 0) this._phylacteryRegenT = Math.max(0, this._phylacteryRegenT - dt);
    if (this._phylacteryCd > 0) this._phylacteryCd = Math.max(0, this._phylacteryCd - dt);
    this.hitDirT = Math.max(0, this.hitDirT - dt);
    this.updateWeaponTimers(dt);
    if (!this.alive) {
      this.deathT += dt;
      this.vx *= Math.max(0, 1 - 6 * dt);
      this.vy *= Math.max(0, 1 - 6 * dt);
      this.knockVx = 0;
      this.knockVy = 0;
      this.actionAnim = null;
      this.actionT = 0;
      this.hitAnimT = 0;
      this.speed = 0;
      this.moving = false;
      this.sprinting = false;
      this.buff = null;
      this.masterySurgeT = 0;
      this.atCampfire = false;
      return;
    }

    // Shrine buff timer (expires gracefully, a short float tells the player).
    if (this.buff) {
      this.buff.t -= dt;
      if (this.buff.t <= 0) {
        this.buff = null;
        RS.Render.spawnFloat('BUFF FADED', this.x, this.y - 36, '#c9b48a', 12);
      }
    }

    // Mastery Emote surge timer runs independently of the shrine buff.
    if (this.masterySurgeT > 0) this.masterySurgeT = Math.max(0, this.masterySurgeT - dt);

    // One-shot animation timers (cast / melee / hit).
    if (this.actionAnim) {
      this.actionT -= dt;
      if (this.actionT <= 0) {
        this.actionAnim = null;
        this.actionT = 0;
      }
    }
    if (this.hitAnimT > 0) this.hitAnimT = Math.max(0, this.hitAnimT - dt);

    // Skill levels gained mid-raid raise max HP, mana and prayer immediately.
    if (RS.Skills) this._syncVitals(true);

    // Prayer toggle (P key / prayer orb). Drains while active, regenerates when off.
    if (input.consumePrayer && input.consumePrayer()) {
      const ok = this.togglePrayer();
      RS.Audio.click();
      if (!ok) RS.Render.spawnFloat('NO PRAYER', this.x, this.y - 34, '#9fd0ff', 12);
    }
    if (this.prayerOn) {
      this.prayer = Math.max(0, this.prayer - 1.4 * dt);
      if (this.prayer <= 0) this.prayerOn = false;
    } else if (this.prayer < this.maxPrayer) {
      this.prayer = Math.min(this.maxPrayer, this.prayer + 3.2 * dt);
    }

    // Campfire rest: standing in the warm circle of a stone-ring campfire
    // slowly restores hitpoints (with a gentle ember/float tick).
    // Earned diary perks (e.g. Mirebog easy +15% regen) amplify native
    // campfire HP and mana regen; HP still only rests at a fire, never ambient.
    const _dpRegen = (RS.Collection && RS.Collection.getDiaryPerks) ? ((RS.Collection.getDiaryPerks().regenMul) || 0) : 0;
    const _diaryRegenMul = 1 + _dpRegen;
    const cf = (world && world.campfireAt) ? world.campfireAt(this.x, this.y) : null;
    this.atCampfire = !!cf;
    if (cf) {
      if (this.hp < this.maxHp) {
        const before = this.hp;
        this.hp = Math.min(this.maxHp, this.hp + 2.4 * _diaryRegenMul * dt);
        this.restHealAcc += this.hp - before;
        this.restFloatT -= dt;
        this.restEmberT -= dt;
        if (this.restEmberT <= 0) {
          this.restEmberT = 0.32;
          RS.Render.spawnSparks(cf.x + (Math.random() - 0.5) * 30, cf.y - 12, 2, '#ffb45a');
        }
        if (this.restFloatT <= 0) {
          this.restFloatT = 0.9;
          const amt = Math.round(this.restHealAcc);
          this.restHealAcc = 0;
          if (amt > 0) RS.Render.spawnFloat('+' + amt + ' HP', this.x, this.y - 34, '#8dff8a', 12);
        }
      } else {
        this.restHealAcc = 0;
        this.restFloatT = 0;
      }
    } else {
      this.restHealAcc = 0;
      this.restFloatT = 0;
    }

    // Mana regenerates steadily from the implement's regen rate and Magic skill.
    // The Crystal Shrine's attunement buff doubles it while active; earned diary
    // regen perks amplify the whole rate multiplicatively (native 10, boosted
    // 11.5, attuned boosted 23).
    // The Lich Phylactery rebound (#24) multiplies the whole existing native
    // rate as its own independent factor; the mana cap below is unchanged.
    const regenRate = ((this.weapon.def.manaRegen || 0) * (this.magicSkill ? this.magicSkill.regenMul : 1) + ((this.gearStats && this.gearStats.manaRegenBonus) || 0)) * (this.hasBuff('mana') ? 2 : 1) * _diaryRegenMul * (this._phylacteryRegenT > 0 ? PHYLACTERY_REGEN_MUL : 1);
    if (regenRate > 0 && this.mana < this.manaMax) {
      this.mana = Math.min(this.manaMax, this.mana + regenRate * dt);
    }

    // Agility: level ups mid-raid can raise max stamina; grant the difference.
    const end = RS.Skills ? RS.Skills.agilityStats() : { maxStamina: 100, regen: 13, sprintMul: 1.45, drain: 16 };
    if (end.maxStamina !== this.maxStamina) {
      const diff = end.maxStamina - this.maxStamina;
      this.maxStamina = end.maxStamina;
      if (diff > 0) this.stamina = Math.min(this.maxStamina, this.stamina + diff);
      else this.stamina = Math.min(this.stamina, this.maxStamina);
    }
    const mv = input.getMove(cam);
    const hasInput = mv.x !== 0 || mv.y !== 0;

    // Rooted guard stillness: only counts while the Heartwood Buckler is
    // actually worn, and any movement input replants the 0.75s window, so
    // swapping to the buckler mid-stillness never grants a free trigger.
    if (hasInput || !this._hasRootedGuardGear()) this.rootedStillT = 0;
    else this.rootedStillT += dt;

    const wantSprint = hasInput && input.wantSprint && input.wantSprint();
    let sprinting = false;
    if (wantSprint && !this.exhausted && this.stamina > 0) {
      sprinting = true;
      this.stamina = Math.max(0, this.stamina - end.drain * dt);
      if (this.stamina <= 0) {
        this.exhausted = true;
        sprinting = false;
      }
    } else {
      const regen = end.regen * (hasInput ? 1 : 1.4);
      this.stamina = Math.min(this.maxStamina, this.stamina + regen * dt);
      const wake = Math.min(30, this.maxStamina * 0.22);
      if (this.exhausted && this.stamina >= wake) this.exhausted = false;
    }
    this.sprinting = sprinting;

    const terrainMul = (world && world.moveMulAt) ? world.moveMulAt(this.x, this.y) : 1;
    if (this.chillT > 0) this.chillT = Math.max(0, this.chillT - dt);
    if (this.burnT > 0) {
      this.burnT = Math.max(0, this.burnT - dt);
      this._burnTick = (this._burnTick || 0.7) - dt;
      if (this._burnTick <= 0 && this.alive) {
        this._burnTick = 0.75;
        const bDmg = Math.max(1, Math.round(this.maxHp * 0.025));
        // Ember Amulet temper (#24): only a genuinely positive native tick can
        // be absorbed, once per EMBER_TEMPER_CD player-seconds, never more than
        // one tick per burn, never on direct strikes or death novas (they do
        // not flow through here), never at the HP floor (no positive damage,
        // so nothing is consumed and no cue shows) and never a health restore.
        const real = Math.min(bDmg, Math.max(0, this.hp - 1));
        if (real > 0 && this._emberTemperCd <= 0 && this._hasEmberTemperGear()) {
          this._emberTemperCd = EMBER_TEMPER_CD;
          if (RS.Render) {
            RS.Render.spawnSparks(this.x, this.y - 10, 6, '#ffb347');
            RS.Render.spawnFloat('EMBER TEMPER', this.x, this.y - 34, '#ffb347', 11);
          }
        } else {
          this.hp = Math.max(1, this.hp - bDmg);
          if (RS.Render) {
            RS.Render.spawnSparks(this.x, this.y - 10, 4, '#ff6e3a');
            RS.Render.spawnFloat('-' + bDmg, this.x, this.y - 34, '#ff6e3a', 11);
          }
        }
      }
    }
    const chillMul = this.chillT > 0 ? 0.65 : 1;
    const gearMove = 1 + Math.min(0.35, (this.gearStats && this.gearStats.moveSpeedMul) || 0);
    const mountMul = (RS.Mounts && RS.Mounts.getSpeedMul) ? RS.Mounts.getSpeedMul(this, hasInput, wantSprint, dt) : 1;
    const _dpMove = (RS.Collection && RS.Collection.getDiaryPerks) ? (1 + (RS.Collection.getDiaryPerks().moveMul || 0)) : 1;
    const buffSpeedMul = (this.buff && this.buff.kind === 'arcane_blessing' && this.buff.speedMul > 0) ? this.buff.speedMul : 1;
    const maxSpeed = CFG.player.speed * terrainMul * gearMove * _dpMove * chillMul * (sprinting ? end.sprintMul : 1) * (this.hasBuff('speed') ? 1.25 : 1) * (this.hasMasterySurge() ? 1.25 : 1) * buffSpeedMul * mountMul;
    const tvx = mv.x * maxSpeed, tvy = mv.y * maxSpeed;
    const accel = (hasInput ? CFG.player.accel : CFG.player.friction) * dt;
    this.vx = U.approach(this.vx, tvx, accel);
    this.vy = U.approach(this.vy, tvy, accel);

    // Axis-separated collision lets the player slide along walls and props.
    // Knockback is integrated separately from input velocity so it decays
    // smoothly while still sliding along solid props.
    const kx = this.knockVx, ky = this.knockVy;
    const dx = (this.vx + kx) * dt;
    if (!world.isBlocked(this.x + dx, this.y, this.r)) {
      this.x += dx;
    } else {
      this.vx = 0;
      this.knockVx = 0;
    }
    const dy = (this.vy + ky) * dt;
    if (!world.isBlocked(this.x, this.y + dy, this.r)) {
      this.y += dy;
    } else {
      this.vy = 0;
      this.knockVy = 0;
    }
    const kdamp = Math.exp(-8 * dt);
    this.knockVx *= kdamp;
    this.knockVy *= kdamp;
    if (Math.abs(this.knockVx) < 3) this.knockVx = 0;
    if (Math.abs(this.knockVy) < 3) this.knockVy = 0;
    this._sortY = this.y;

    this.speed = Math.hypot(this.vx, this.vy);
    this.moving = this.speed > 24;

    // Facing: aim stick / mouse, otherwise movement direction. A press-drag
    // on the Attack / spell button snaps facing straight to the dragged aim so
    // the very first shot already leaves in that direction.
    // facingOverride (3D stage-2) is the SAME latched world heading the camera
    // damps toward (main.js updateCameraFacing), so the actor and the rendered
    // rig can never diverge; null/undefined keeps the legacy live getAim path
    // byte-identical (2D fallback and every other caller).
    const aim = (facingOverride != null && isFinite(facingOverride))
      ? facingOverride
      : input.getAim(this, cam, viewW, viewH);
    if (aim !== null) this.targetAngle = aim;
    else if (mv.x !== 0 || mv.y !== 0) this.targetAngle = Math.atan2(mv.y, mv.x);
    const snapAim = aim !== null && input.btnAim && input.btnAim.active && input.btnAim.engaged;
    if (snapAim) this.angle = aim;
    else this.angle = U.smoothAngle(this.angle, this.targetAngle, 18, dt);

    // Walk cycle + footsteps
    this.walkPhase += this.speed * dt * 0.05;
    if (this.moving) {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.stepTimer = 0.25 * (252 / Math.max(130, this.speed));
        if (onStep) onStep(this);
      }
    } else {
      this.stepTimer = Math.min(this.stepTimer, 0.05);
    }
  };

  // Draw a fantasy weapon/implement held ahead of the arcanist (local +x = facing).
  function drawImplement(ctx, def, glow) {
    const kind = def.kind;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (kind === 'magic') {
      const icon = def.icon || '';
      if (icon === 'orb') {
        // floating crystal orb above the open palm
        ctx.fillStyle = '#151022';
        ctx.beginPath(); ctx.ellipse(16, 4, 5.4, 4.2, 0, 0, TAU); ctx.fill();
        const og = ctx.createRadialGradient(26, 3, 0.5, 27, 3, 9);
        og.addColorStop(0, '#ffffff');
        og.addColorStop(0.3, glow);
        og.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = og;
        ctx.beginPath(); ctx.arc(27, 3, 9.5, 0, TAU); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(27, 3, 4.2, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(10,8,18,0.7)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else if (icon === 'tome') {
        // floating open grimoire
        ctx.fillStyle = '#231a38';
        U.roundRect(ctx, 22, -6.5, 15, 13, 2.2); ctx.fill();
        ctx.fillStyle = '#eadcc0';
        U.roundRect(ctx, 24.5, -4.6, 11, 9.2, 1.4); ctx.fill();
        ctx.strokeStyle = '#8b6b3d';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(30, -4.6); ctx.lineTo(30, 4.6); ctx.stroke();
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(30, 0, 2.2, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#d9a24b';
        ctx.lineWidth = 1.6;
        U.roundRect(ctx, 22, -6.5, 15, 13, 2.2); ctx.stroke();
      } else if (icon === 'wand' || icon === 'wand_glacial') {
        // short wand with a glowing tip gem
        ctx.strokeStyle = '#2b2138';
        ctx.lineWidth = 4.2;
        ctx.beginPath(); ctx.moveTo(10, 3); ctx.lineTo(30, 3); ctx.stroke();
        ctx.strokeStyle = '#8d7440';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(15, 3); ctx.lineTo(27, 3); ctx.stroke();
        ctx.globalCompositeOperation = 'lighter';
        const wg = ctx.createRadialGradient(34, 3, 0.5, 34, 3, 10);
        wg.addColorStop(0, 'rgba(255,255,255,0.9)');
        wg.addColorStop(0.35, glow);
        wg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = wg;
        ctx.beginPath(); ctx.arc(34, 3, 10, 0, TAU); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(34, 3, 3.1, 0, TAU); ctx.fill();
      } else {
        // long staff with a crystal headpiece
        ctx.strokeStyle = '#2a2136';
        ctx.lineWidth = 4.6;
        ctx.beginPath(); ctx.moveTo(4, 6); ctx.lineTo(42, 3.2); ctx.stroke();
        ctx.strokeStyle = '#a8894a';
        ctx.lineWidth = 1.7;
        ctx.beginPath(); ctx.moveTo(10, 5.4); ctx.lineTo(36, 3.5); ctx.stroke();
        // prongs
        ctx.strokeStyle = '#8c6d3a';
        ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(42, 3.2); ctx.lineTo(46.5, -1.6); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(42, 3.2); ctx.lineTo(46.5, 8); ctx.stroke();
        ctx.globalCompositeOperation = 'lighter';
        const sg = ctx.createRadialGradient(45, 3.2, 0.5, 45, 3.2, 11);
        sg.addColorStop(0, 'rgba(255,255,255,0.95)');
        sg.addColorStop(0.35, glow);
        sg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = sg;
        ctx.beginPath(); ctx.arc(45, 3.2, 11, 0, TAU); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(45, 3.2, 3.4, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(12,8,20,0.8)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    } else if (kind === 'ranged') {
      // curved bow with a mana-bound arrow nocked
      ctx.strokeStyle = '#6b5230';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(12, -12);
      ctx.quadraticCurveTo(34, 2, 12, 14);
      ctx.stroke();
      ctx.strokeStyle = '#8f7440';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(12, -12);
      ctx.quadraticCurveTo(28, 2, 12, 14);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(230,220,200,0.85)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(12, -12); ctx.lineTo(12, 14); ctx.stroke();
      // arrow
      ctx.strokeStyle = '#c7b08a';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(12, 2); ctx.lineTo(38, 2); ctx.stroke();
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.moveTo(42, 2); ctx.lineTo(35, -2.6); ctx.lineTo(35, 6.6);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(30,20,12,0.7)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(13, 2); ctx.lineTo(38, 2); ctx.stroke();
    } else {
      // melee weapon carried in the right hand, angled forward
      const icon = def.icon || '';
      ctx.translate(10, 10);
      ctx.rotate(0.12);
      if (icon === 'axe') {
        ctx.strokeStyle = '#5a4630';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(28, 0); ctx.stroke();
        ctx.fillStyle = '#d8d4cc';
        ctx.beginPath();
        ctx.moveTo(24, -9); ctx.quadraticCurveTo(35, -3, 33, 4); ctx.quadraticCurveTo(29, 6, 23, 3); ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(20,20,30,0.8)';
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.strokeStyle = glow;
        ctx.globalAlpha = 0.55;
        ctx.beginPath(); ctx.moveTo(26, -7); ctx.quadraticCurveTo(33, -2, 31, 3); ctx.stroke();
        ctx.globalAlpha = 1;
      } else if (icon === 'mace') {
        ctx.strokeStyle = '#5a4630';
        ctx.lineWidth = 3.6;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(28, 0); ctx.stroke();
        ctx.fillStyle = '#b9b2a4';
        ctx.beginPath(); ctx.arc(31, 0, 6.2, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(20,20,30,0.8)';
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(31, 0, 2.2, 0, TAU); ctx.fill();
      } else {
        ctx.strokeStyle = '#5a4630';
        ctx.lineWidth = 3.6;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(8, 0); ctx.stroke();
        ctx.fillStyle = '#7a6c52';
        ctx.fillRect(6.5, -3.4, 2.4, 6.8);
        ctx.fillStyle = '#d9d8d4';
        ctx.beginPath();
        ctx.moveTo(8.5, -2.6); ctx.lineTo(34, -1.2); ctx.lineTo(39, 0); ctx.lineTo(34, 1.2); ctx.lineTo(8.5, 2.6);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(20,20,30,0.75)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.strokeStyle = glow;
        ctx.globalAlpha = 0.6;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(33, 0); ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  }

  Player.prototype.draw = function (ctx) {
    const t = this.time;
    const moveK = Math.min(1, this.speed / 190);
    const moving = this.moving;
    const bob = moving ? Math.sin(this.walkPhase * 2) * 1.0 * moveK : Math.sin(t * 1.8) * 0.5;
    const swing = moving ? Math.sin(this.walkPhase) * 5.5 * moveK : 0;
    const wdef = this.weapon.def;
    const glow = wdef.glow || '#c9a4ff';

    ctx.save();
    ctx.translate(this.x, this.y);
    if (!this.alive) {
      const fade = Math.max(0.35, 1 - this.deathT * 0.18);
      ctx.globalAlpha = fade;
      ctx.rotate(Math.min(0.5, this.deathT * 1.6));
    }
    ctx.scale(1.15, 1.15);

    // ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.44)';
    ctx.beginPath();
    ctx.ellipse(3, 7, 20, 13.5, 0, 0, TAU);
    ctx.fill();

    ctx.rotate(this.angle);
    ctx.translate(bob - this.weapon.kick * 1.4, 0);

    // --- Boots / lower robe hem (stride along facing axis) ---
    for (let side = -1; side <= 1; side += 2) {
      const stride = side > 0 ? swing : -swing;
      ctx.save();
      ctx.translate(stride, side * 7);
      ctx.fillStyle = '#15101f';
      U.roundRect(ctx, -8.5, -5.2, 19, 10.4, 4.5);
      ctx.fill();
      ctx.fillStyle = '#3a2f55';
      U.roundRect(ctx, -7, -4.2, 14, 8.4, 3.6);
      ctx.fill();
      ctx.fillStyle = '#4d3f72';
      U.roundRect(ctx, 4, -4.6, 6.2, 9.2, 2.8);
      ctx.fill();
      ctx.strokeStyle = '#d9a24b';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(5.2, -3.2); ctx.lineTo(8.6, 3.2); ctx.stroke();
      ctx.restore();
    }

    // --- Satchel / reliquary pack behind the cloak ---
    ctx.fillStyle = '#221a33';
    U.roundRect(ctx, -21, -11.5, 15, 23, 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(8,5,14,0.85)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#35294f';
    U.roundRect(ctx, -19, -8.5, 10.5, 17, 3);
    ctx.fill();
    ctx.strokeStyle = '#d9a24b';
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-19, -2.5); ctx.lineTo(-8.5, -2.5); ctx.moveTo(-19, 2.5); ctx.lineTo(-8.5, 2.5); ctx.stroke();
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(-13.7, 0, 2.1, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath(); ctx.arc(-14.2, -0.6, 0.7, 0, TAU); ctx.fill();

    // --- Robe torso ---
    const tg = ctx.createLinearGradient(-11, 0, 12, 0);
    tg.addColorStop(0, '#241b3c');
    tg.addColorStop(0.5, '#3d305f');
    tg.addColorStop(1, '#564482');
    ctx.fillStyle = tg;
    U.roundRect(ctx, -11.5, -14.5, 22.5, 29, 9.5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(8,5,14,0.9)';
    ctx.lineWidth = 2;
    U.roundRect(ctx, -11.5, -14.5, 22.5, 29, 9.5);
    ctx.stroke();
    // armor tint (rarity colour)
    if (this.armorDef && RS.RARITY) {
      const rc = (RS.RARITY[this.armorDef.rarity] || RS.RARITY.common).color;
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = rc;
      ctx.globalAlpha = 0.20;
      U.roundRect(ctx, -9.5, -12.5, 18.5, 25, 7);
      ctx.fill();
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = rc;
      ctx.lineWidth = 1.2;
      U.roundRect(ctx, -9.5, -12.5, 18.5, 25, 7);
      ctx.stroke();
      ctx.restore();
    }
    // mantle hem and belt
    ctx.fillStyle = '#2b2145';
    U.roundRect(ctx, -11, -14.2, 10.5, 28.4, 5);
    ctx.fill();
    ctx.strokeStyle = '#d9a24b';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-8.8, -11.6); ctx.lineTo(-8.8, 11.6); ctx.stroke();
    // chest sigil
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = glow;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.moveTo(2, -4.5); ctx.lineTo(4.8, -1.4); ctx.lineTo(2, 1.6); ctx.lineTo(-0.8, -1.4);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#d9a24b';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(2, -4.5); ctx.lineTo(4.8, -1.4); ctx.lineTo(2, 1.6); ctx.lineTo(-0.8, -1.4);
    ctx.closePath(); ctx.stroke();

    // --- Shoulder mantle ---
    for (let s = -1; s <= 1; s += 2) {
      ctx.fillStyle = '#161021';
      ctx.beginPath(); ctx.arc(-1, s * 12.6, 7.4, 0, TAU); ctx.fill();
      const sg = ctx.createRadialGradient(-3, s * 12.6 - 2, 1, -1, s * 12.6, 6.8);
      sg.addColorStop(0, '#6b5896');
      sg.addColorStop(1, '#3b2f5c');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(-1, s * 12.6, 6.2, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#d9a24b';
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.arc(-1, s * 12.6, 5.2, 0.3, 2.8, s > 0); ctx.stroke();
    }

    // --- Arms (robe sleeves) ---
    ctx.strokeStyle = '#3b305c';
    ctx.lineWidth = 6.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-1, -11.6);
    ctx.quadraticCurveTo(9, -12.6, 17, 1.5);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(220,200,255,0.08)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -13.2);
    ctx.quadraticCurveTo(9, -14, 16, 0);
    ctx.stroke();
    ctx.strokeStyle = '#3b305c';
    ctx.lineWidth = 6.2;
    ctx.beginPath();
    ctx.moveTo(-1, 11.6);
    ctx.quadraticCurveTo(9, 12.4, 17, 7);
    ctx.stroke();
    // gloves / hands
    ctx.fillStyle = '#20172f';
    ctx.beginPath(); ctx.arc(16.5, 1.2, 4.2, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(8,5,14,0.8)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.fillStyle = '#20172f';
    ctx.beginPath(); ctx.arc(16.4, 7.4, 4, 0, TAU); ctx.fill();
    ctx.stroke();

    // --- Hooded head with glowing eyes ---
    ctx.fillStyle = '#110c1b';
    ctx.beginPath(); ctx.arc(4, 0, 11.4, 0, TAU); ctx.fill();
    const hg = ctx.createRadialGradient(2, -4.2, 1, 4, 0, 10.8);
    hg.addColorStop(0, '#604d8c');
    hg.addColorStop(0.55, '#3d315d');
    hg.addColorStop(1, '#211830');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(4, 0, 9.8, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(8,5,14,0.85)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // hood rim / golden band
    ctx.strokeStyle = '#d9a24b';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(4, 0, 8.2, -2.0, -0.9); ctx.stroke();
    ctx.beginPath(); ctx.arc(4, 0, 8.2, 0.9, 2.0); ctx.stroke();
    // shadowed face opening
    ctx.fillStyle = '#080512';
    ctx.beginPath(); ctx.ellipse(7.3, 0, 4.7, 5.2, 0, 0, TAU); ctx.fill();
    // glowing eyes
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const eyeGlow = 'rgba(255,210,140,0.55)';
    ctx.fillStyle = eyeGlow;
    ctx.beginPath(); ctx.arc(8.6, -2.3, 2.5, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(8.6, 2.3, 2.5, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ffdc9e';
    ctx.beginPath(); ctx.ellipse(8.9, -2.3, 1.2, 1.7, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(8.9, 2.3, 1.2, 1.7, 0, 0, TAU); ctx.fill();

    // --- Implement / weapon ---
    if (this.alive) drawImplement(ctx, wdef, glow);

    // --- Cast flash at the focus point ---
    if (this.weapon.flash > 0 && this.alive) {
      const f = Math.min(1, this.weapon.flash * 2.4);
      const fx = wdef.kind === 'magic' ? 46 : (wdef.kind === 'ranged' ? 40 : 38);
      ctx.save();
      ctx.translate(fx, wdef.kind === 'melee' ? 8 : 2);
      ctx.globalCompositeOperation = 'lighter';
      const radius = (wdef.kind === 'melee' ? 16 : 24) + 16 * f;
      const mg = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
      mg.addColorStop(0, 'rgba(255,255,240,' + (0.92 * f).toFixed(3) + ')');
      mg.addColorStop(0.35, hexA(glow, 0.72 * f));
      mg.addColorStop(1, hexA(glow, 0));
      ctx.fillStyle = mg;
      ctx.beginPath(); ctx.arc(0, 0, radius, 0, TAU); ctx.fill();
      // rune spark arcs
      ctx.strokeStyle = 'rgba(255,240,200,' + (0.8 * f).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + t * 3;
        const len = 9 + 11 * f;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 5, Math.sin(a) * 5);
        ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();

    // --- Sprint streaks (world space, behind the arcanist) ---
    if (this.sprinting && this.alive && (this.vx !== 0 || this.vy !== 0)) {
      const dir = Math.atan2(this.vy, this.vx);
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.rotate(dir);
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const ph = (t * 7 + i * 1.37) % 1;
        const off = (i - 1.5) * 9;
        const len = 15 + ph * 16;
        const a = (1 - ph) * 0.42;
        ctx.strokeStyle = 'rgba(176,150,255,' + a.toFixed(3) + ')';
        ctx.lineWidth = 2.4 - i * 0.35;
        ctx.beginPath();
        ctx.moveTo(-20 - len, off);
        ctx.lineTo(-20 - ph * 8, off);
        ctx.stroke();
      }
      ctx.restore();
    }

    // --- Hurt flash glow (world space, unrotated) ---
    if (this.hurtFlash > 0.01) {
      const a = Math.min(1, this.hurtFlash);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const hg = ctx.createRadialGradient(this.x, this.y, 4, this.x, this.y, 46);
      hg.addColorStop(0, 'rgba(255,80,70,' + (0.55 * a).toFixed(3) + ')');
      hg.addColorStop(1, 'rgba(255,60,50,0)');
      ctx.fillStyle = hg;
      ctx.beginPath(); ctx.arc(this.x, this.y, 46, 0, TAU); ctx.fill();
      ctx.restore();
    }
  };

  // Convert #rrggbb to rgba() for glow gradients.
  function hexA(hex, a) {
    if (typeof hex !== 'string' || hex[0] !== '#') return 'rgba(200,160,255,' + a.toFixed(3) + ')';
    let h = hex.slice(1);
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a.toFixed(3) + ')';
  }

  // ------------------------------------------------------------ OSRS-style art
  // Chunky, flat-shaded wizard: blocky robe, pointed hat, visible hands and a
  // simple flat-coloured implement. Replaces the elaborate gradient arcanist
  // with something that reads like an Old School RuneScape character at 64px tiles.
  const ARMOR_TINT = {
    vest: '#8a6238', rig: '#8f98a8', plates: '#4c6fa8', exo: '#7c5cc4', titan: '#d9a441',
  };

  function osrsImplement(ctx, def, glow, t, flash) {
    const OUT = '#1b1208';
    const kind = def.kind;
    const icon = def.icon || '';
    ctx.save();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = OUT;
    ctx.lineJoin = 'round';

    if (icon === 'staff' || icon === 'staff_inferno' || icon === 'staff_void' || icon === 'staff_mk2' || def.id.indexOf('staff_') === 0) {
      ctx.translate(8, 0);
      // wooden shaft
      ctx.fillStyle = '#8a5a2c';
      U.roundRect(ctx, -8, -2, 32, 4, 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#5f3b1a';
      U.roundRect(ctx, -8, 1, 32, 1.4, 0.7); ctx.fill();
      // gold collar
      ctx.fillStyle = '#e6b84f';
      U.roundRect(ctx, 20, -2.6, 4, 5.2, 1.4); ctx.fill(); ctx.stroke();
      // gem tip with flat glow halo
      const r = 4.6;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const hg = ctx.createRadialGradient(28, 0, 0.5, 28, 0, 14 + 6 * flash);
      hg.addColorStop(0, hexA(glow, 0.75));
      hg.addColorStop(1, hexA(glow, 0));
      ctx.fillStyle = hg;
      ctx.beginPath(); ctx.arc(28, 0, 14 + 6 * flash, 0, TAU); ctx.fill();
      ctx.restore();
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(28, 0, r, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath(); ctx.arc(26.8, -1.2, 1.6, 0, TAU); ctx.fill();
    } else if (icon === 'wand' || icon === 'wand_glacial' || icon === 'orb' || icon === 'orb_thunder' || icon === 'orb_mk2') {
      ctx.translate(8, 0);
      if (def.id.indexOf('orb') === 0) {
        // floating orb over an open palm
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const hg = ctx.createRadialGradient(16, 0, 1, 16, 0, 16 + 5 * flash);
        hg.addColorStop(0, hexA(glow, 0.7));
        hg.addColorStop(1, hexA(glow, 0));
        ctx.fillStyle = hg;
        ctx.beginPath(); ctx.arc(16, 0, 16 + 5 * flash, 0, TAU); ctx.fill();
        ctx.restore();
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(16, 0, 6.4, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.beginPath(); ctx.arc(14.2, -1.8, 1.8, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.ellipse(16, 0, 9.6, 3.2, t * 2.2, 0, TAU); ctx.stroke();
        ctx.strokeStyle = OUT; ctx.lineWidth = 1.8;
      } else {
        // wand: short shaft with a glowing tip
        ctx.fillStyle = '#8a5a2c';
        U.roundRect(ctx, -6, -1.8, 19, 3.6, 1.8); ctx.fill(); ctx.stroke();
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const hg = ctx.createRadialGradient(18, 0, 0.5, 18, 0, 13 + 5 * flash);
        hg.addColorStop(0, hexA(glow, 0.7));
        hg.addColorStop(1, hexA(glow, 0));
        ctx.fillStyle = hg;
        ctx.beginPath(); ctx.arc(18, 0, 13 + 5 * flash, 0, TAU); ctx.fill();
        ctx.restore();
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(18, 0, 3.6, 0, TAU); ctx.fill(); ctx.stroke();
      }
    } else if (icon === 'tome') {
      ctx.translate(8, 0);
      ctx.fillStyle = '#8b4b2a';
      U.roundRect(ctx, -6, -7, 13, 14, 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#efe0c0';
      U.roundRect(ctx, 3, -5, 4, 10, 1); ctx.fill(); ctx.stroke();
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(0, 0, 3.2, 0, TAU); ctx.fill(); ctx.stroke();
    } else if (kind === 'ranged') {
      ctx.translate(8, 0);
      ctx.strokeStyle = '#8a5a2c';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(8, -11); ctx.quadraticCurveTo(25, 0, 8, 11); ctx.stroke();
      ctx.strokeStyle = OUT; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(8, -11); ctx.quadraticCurveTo(25, 0, 8, 11); ctx.stroke();
      ctx.strokeStyle = '#e8dcc0'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(8, -10); ctx.lineTo(8, 10); ctx.stroke();
      // nocked arrow
      ctx.fillStyle = glow;
      U.roundRect(ctx, 6, -1.3, 21, 2.6, 1.3); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(26, -3.4); ctx.lineTo(31, 0); ctx.lineTo(26, 3.4); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (icon === 'scimitar') {
      ctx.translate(6, 0);
      ctx.fillStyle = '#e6b84f';
      U.roundRect(ctx, -4, -3.2, 7, 6.4, 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#b8c4d6';
      ctx.beginPath();
      ctx.moveTo(2, -2.6);
      ctx.quadraticCurveTo(18, -7.6, 30, -1.4);
      ctx.lineTo(30, 0.6);
      ctx.quadraticCurveTo(18, 3.4, 2, 2.6);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillRect(4, -1.8, 18, 1.1);
    } else if (icon === 'axe') {
      ctx.translate(4, 0);
      ctx.fillStyle = '#8a5a2c';
      U.roundRect(ctx, -7, -1.6, 28, 3.2, 1.6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#b8c4d6';
      ctx.beginPath();
      ctx.moveTo(16, -2);
      ctx.lineTo(24, -10);
      ctx.lineTo(28, -4);
      ctx.lineTo(24, 10);
      ctx.lineTo(16, 2);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.moveTo(24, -6); ctx.lineTo(26, -3); ctx.lineTo(24, 0); ctx.closePath(); ctx.fill();
    } else if (icon === 'mace') {
      ctx.translate(4, 0);
      ctx.fillStyle = '#8a5a2c';
      U.roundRect(ctx, -7, -1.6, 24, 3.2, 1.6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#b8c4d6';
      ctx.beginPath(); ctx.arc(21, 0, 5.4, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(21, 0, 2.1, 0, TAU); ctx.fill();
    } else {
      // sword
      ctx.translate(4, 0);
      ctx.fillStyle = '#e6b84f';
      U.roundRect(ctx, -5, -3.4, 7, 6.8, 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#b8c4d6';
      ctx.beginPath();
      ctx.moveTo(2, -2.4); ctx.lineTo(24, -2.4); ctx.lineTo(30, 0); ctx.lineTo(24, 2.4); ctx.lineTo(2, 2.4);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect(4, -1.6, 16, 1.2);
    }

    // cast flash at the tip of the implement
    if (flash > 0.01 && kind !== 'melee') {
      const fx = 36;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const f = Math.min(1, flash * 2.2);
      const fg = ctx.createRadialGradient(fx, 0, 1, fx, 0, 20 + 14 * f);
      fg.addColorStop(0, 'rgba(255,255,240,' + (0.9 * f).toFixed(3) + ')');
      fg.addColorStop(0.4, hexA(glow, 0.7 * f));
      fg.addColorStop(1, hexA(glow, 0));
      ctx.fillStyle = fg;
      ctx.beginPath(); ctx.arc(fx, 0, 20 + 14 * f, 0, TAU); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  const WIZARD_SCALE = 0.72;

  // Pick the walk strip from movement direction: vertical movement reads as
  // front/back, horizontal movement as right/left.
  function wizardWalkAnim(angle) {
    const sn = Math.sin(angle), cs = Math.cos(angle);
    if (Math.abs(sn) >= Math.abs(cs)) return sn >= 0 ? 'wizard-walk-front' : 'wizard-walk-back';
    return cs >= 0 ? 'wizard-walk-right' : 'wizard-walk-left';
  }

  Player.prototype.draw = function (ctx) {
    const A = RS.Assets;
    const t = this.time;
    const S = WIZARD_SCALE;
    const x = this.x, y = this.y;

    // Soft ground shadow (wizard stands upright on it).
    ctx.save();
    ctx.fillStyle = 'rgba(8,5,2,' + (this.alive ? 0.2 : 0.12).toFixed(3) + ')';
    ctx.beginPath();
    ctx.ellipse(x + 2, y + 8, 33, 13.5, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(8,5,2,' + (this.alive ? 0.36 : 0.24).toFixed(3) + ')';
    ctx.beginPath();
    ctx.ellipse(x + 2, y + 7, 23, 9.5, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(x, y);
    const artOk = !!(A && A.hasAnim && A.hasAnim('wizard-idle'));

    if (!this.alive) {
      // Death strip plays once, holds its last pose and fades out.
      if (artOk) {
        const alpha = U.clamp(1 - (this.deathT - 2.2) * 0.22, 0.35, 1);
        A.drawAnim(ctx, 'wizard-death', 0, 0, { scale: S, t: this.deathT, alpha: alpha });
      } else {
        ctx.fillStyle = '#3352ab';
        ctx.beginPath(); ctx.ellipse(0, -30, 20, 32, 0, 0, TAU); ctx.fill();
      }
      ctx.restore();
    } else {
      const moving = this.moving && (Math.abs(this.vx) + Math.abs(this.vy)) > 26;
      const bob = moving ? Math.sin(this.walkPhase * 2) * 1.3 * Math.min(1, this.speed / 190) : Math.sin(t * 1.8) * 0.8;
      ctx.translate(0, bob);

      if (artOk) {
        let animName = 'wizard-idle';
        let frame = Math.floor(t * 9) % 4;
        if (this.hitAnimT > 0) {
          animName = 'wizard-hit';
          frame = Math.floor(Math.max(0, 0.222 - this.hitAnimT) * 9);
        } else if (this.actionAnim) {
          animName = this.actionAnim === 'melee' ? 'wizard-melee' : 'wizard-cast';
          frame = Math.floor(Math.max(0, this.actionDur - this.actionT) * 9);
        } else if (moving) {
          animName = wizardWalkAnim(Math.atan2(this.vy, this.vx));
          frame = Math.floor(t * 8) % 4;
        }
        const a = A.getAnim(animName);
        if (a) {
          frame = U.clamp(frame, 0, a.frames - 1);
          A.drawAnim(ctx, animName, 0, 0, { scale: S, frame: frame });
        } else {
          A.drawAnim(ctx, 'wizard-idle', 0, 0, { scale: S, t: t });
        }
      } else {
        // Fallback flat wizard if the art pack failed to load.
        ctx.fillStyle = '#3352ab';
        ctx.beginPath(); ctx.ellipse(0, -34, 18, 36, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#e2b54b';
        ctx.fillRect(-12, -22, 24, 4);
        ctx.fillStyle = '#f0c090';
        ctx.beginPath(); ctx.arc(0, -68, 10, 0, TAU); ctx.fill();
        ctx.fillStyle = '#1f3a7a';
        ctx.beginPath(); ctx.moveTo(-10, -68); ctx.lineTo(0, -100); ctx.lineTo(10, -68); ctx.closePath(); ctx.fill();
      }

      // Cast flash at the raised staff crystal.
      if (this.weapon.flash > 0.01) {
        const glow = this.weapon.def.glow || '#c9a4ff';
        const fx = 48, fy = -96;
        const f = Math.min(1, this.weapon.flash);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(fx, fy, 1, fx, fy, 24 + 20 * f);
        g.addColorStop(0, 'rgba(255,255,240,' + (0.75 * f).toFixed(3) + ')');
        g.addColorStop(0.4, hexA(glow, 0.6 * f));
        g.addColorStop(1, hexA(glow, 0));
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(fx, fy, 24 + 20 * f, 0, TAU); ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    // Sprint dust streaks trailing behind the wizard.
    if (this.sprinting && this.alive && (this.vx !== 0 || this.vy !== 0)) {
      const dir = Math.atan2(this.vy, this.vx);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(dir);
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const ph = (t * 7 + i * 1.37) % 1;
        const off = (i - 1) * 7;
        ctx.strokeStyle = 'rgba(255,214,150,' + ((1 - ph) * 0.35).toFixed(3) + ')';
        ctx.lineWidth = 2.2 - i * 0.4;
        ctx.beginPath();
        ctx.moveTo(-22 - (10 + ph * 14), off);
        ctx.lineTo(-22 - ph * 8, off);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Hurt flash (warm red glow around the torso, unrotated).
    if (this.hurtFlash > 0.01) {
      const a = Math.min(1, this.hurtFlash);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const hg = ctx.createRadialGradient(x, y - 60, 6, x, y - 60, 76);
      hg.addColorStop(0, 'rgba(255,80,70,' + (0.45 * a).toFixed(3) + ')');
      hg.addColorStop(1, 'rgba(255,60,50,0)');
      ctx.fillStyle = hg;
      ctx.beginPath(); ctx.arc(x, y - 60, 76, 0, TAU); ctx.fill();
      ctx.restore();
    }
  };

  RS.Player = Player;
})();
