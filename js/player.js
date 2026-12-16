// Raidscape — player operator: movement, collision, aiming and procedural art.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;
  const CFG = RS.CFG;
  const TAU = U.TAU;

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
    this.armorDef = opts.armor || null;
    const armorHp = this.armorDef && this.armorDef.bonusHp ? this.armorDef.bonusHp : 0;
    const skillHp = RS.Skills ? RS.Skills.combatHpBonus() : 0;
    this.armorHp = armorHp;
    this.maxHp = CB.playerMaxHp + armorHp + skillHp;
    this.hp = this.maxHp;
    this.alive = true;
    // Combat levels gained mid-raid also raise max HP immediately (see update).
    this.hurtFlash = 0;

    // --- stamina / sprint (Endurance skill) ---
    const end = RS.Skills ? RS.Skills.enduranceStats() : { maxStamina: 100, regen: 13, sprintMul: 1.45, drain: 16 };
    this.maxStamina = end.maxStamina;
    this.stamina = end.maxStamina;
    this.sprinting = false;
    this.exhausted = false;
    this.invuln = 0;
    this.hitDir = 0;
    this.hitDirT = 0;
    this.deathT = 0;
    this.kills = 0;
    this.lastDamage = 0;
    const wdef = opts.weapon || RS.ITEMS.rifle || RS.ITEMS.pistol;
    this.weapon = {
      def: wdef,
      mag: wdef.magSize,
      reserve: (wdef.reserve || 0) + (opts.reserveBonus || 0),
      cooldown: 0,
      reloading: false,
      reloadT: 0,
      recoil: 0,
      flash: 0,
      shotsFired: 0,
    };
  }

  Player.prototype.heal = function (amount) {
    if (!this.alive || !(amount > 0)) return 0;
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    return Math.round(this.hp - before);
  };

  Player.prototype.startReload = function () {
    const w = this.weapon;
    if (!this.alive || w.reloading) return false;
    if (w.mag >= w.def.magSize || w.reserve <= 0) return false;
    w.reloading = true;
    w.reloadT = 0;
    RS.Audio.reloadStart();
    return true;
  };

  // Returns true on the frame a reload completes.
  Player.prototype.updateWeaponTimers = function (dt) {
    const w = this.weapon;
    let done = false;
    w.recoil = Math.max(0, w.recoil - dt * 9);
    w.flash = Math.max(0, w.flash - dt * 26);
    if (w.cooldown > 0) w.cooldown -= dt;
    if (w.reloading) {
      w.reloadT += dt;
      if (w.reloadT >= w.def.reloadTime) {
        const need = w.def.magSize - w.mag;
        const take = Math.min(need, w.reserve);
        w.mag += take;
        w.reserve -= take;
        w.reloading = false;
        w.reloadT = 0;
        done = true;
        RS.Audio.reloadDone();
      }
    }
    return done;
  };

  Player.prototype.takeDamage = function (amount, fromAngle) {
    if (!this.alive || this.invuln > 0) return false;
    const dr = this.armorDef && this.armorDef.dr ? this.armorDef.dr : 0;
    const final = Math.max(1, Math.round(amount * (1 - dr)));
    this.lastDamage = final;
    this.hp = Math.max(0, this.hp - final);
    this.hurtFlash = 1;
    this.invuln = CFG.combat.hitInvuln;
    this.hitDir = fromAngle;
    this.hitDirT = 1.2;
    RS.Audio.hurt();
    if (this.hp <= 0) {
      this.alive = false;
      this.deathT = 0;
      this.vx = 0;
      this.vy = 0;
    }
    return true;
  };

  Player.prototype.update = function (dt, input, world, cam, viewW, viewH, onStep) {
    this.time += dt;
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.6);
    this.invuln = Math.max(0, this.invuln - dt);
    this.hitDirT = Math.max(0, this.hitDirT - dt);
    this.updateWeaponTimers(dt);
    if (!this.alive) {
      this.deathT += dt;
      this.vx *= Math.max(0, 1 - 6 * dt);
      this.vy *= Math.max(0, 1 - 6 * dt);
      this.speed = 0;
      this.moving = false;
      this.sprinting = false;
      return;
    }
    const mv = input.getMove();
    const hasInput = mv.x !== 0 || mv.y !== 0;

    // Combat levels gained mid-raid raise max HP immediately.
    if (RS.Skills) {
      const wantMax = CFG.combat.playerMaxHp + (this.armorHp || 0) + RS.Skills.combatHpBonus();
      if (wantMax > this.maxHp) {
        this.hp = Math.min(wantMax, this.hp + (wantMax - this.maxHp));
        this.maxHp = wantMax;
      }
    }

    // Endurance: level ups mid-raid can raise max stamina; grant the difference.
    const end = RS.Skills ? RS.Skills.enduranceStats() : { maxStamina: 100, regen: 13, sprintMul: 1.45, drain: 16 };
    if (end.maxStamina !== this.maxStamina) {
      const diff = end.maxStamina - this.maxStamina;
      this.maxStamina = end.maxStamina;
      if (diff > 0) this.stamina = Math.min(this.maxStamina, this.stamina + diff);
      else this.stamina = Math.min(this.stamina, this.maxStamina);
    }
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

    const maxSpeed = CFG.player.speed * (sprinting ? end.sprintMul : 1);
    const tvx = mv.x * maxSpeed, tvy = mv.y * maxSpeed;
    const accel = (hasInput ? CFG.player.accel : CFG.player.friction) * dt;
    this.vx = U.approach(this.vx, tvx, accel);
    this.vy = U.approach(this.vy, tvy, accel);

    // Axis-separated collision lets the player slide along walls and props.
    const nx = this.x + this.vx * dt;
    if (!world.isBlocked(nx, this.y, this.r)) this.x = nx;
    else this.vx = 0;
    const ny = this.y + this.vy * dt;
    if (!world.isBlocked(this.x, ny, this.r)) this.y = ny;
    else this.vy = 0;

    this.speed = Math.hypot(this.vx, this.vy);
    this.moving = this.speed > 24;

    // Facing: aim stick / mouse, otherwise movement direction.
    const aim = input.getAim(this, cam, viewW, viewH);
    if (aim !== null) this.targetAngle = aim;
    else if (mv.x !== 0 || mv.y !== 0) this.targetAngle = Math.atan2(mv.y, mv.x);
    this.angle = U.smoothAngle(this.angle, this.targetAngle, 18, dt);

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

  Player.prototype.draw = function (ctx) {
    const t = this.time;
    const moveK = Math.min(1, this.speed / 190);
    const moving = this.moving;
    const bob = moving ? Math.sin(this.walkPhase * 2) * 1.0 * moveK : Math.sin(t * 1.8) * 0.5;
    const swing = moving ? Math.sin(this.walkPhase) * 5.5 * moveK : 0;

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
    ctx.translate(bob - this.weapon.recoil * 1.4, 0);

    // --- Legs (stride along facing axis) ---
    for (let side = -1; side <= 1; side += 2) {
      const stride = side > 0 ? swing : -swing;
      ctx.save();
      ctx.translate(stride, side * 7);
      ctx.fillStyle = '#192027';
      U.roundRect(ctx, -8.5, -5.2, 20, 10.4, 4.5);
      ctx.fill();
      ctx.fillStyle = '#2b343f';
      U.roundRect(ctx, -6.5, -4, 12.5, 8, 3.2);
      ctx.fill();
      ctx.fillStyle = '#3d4856';
      U.roundRect(ctx, 4.5, -4.6, 6.2, 9.2, 2.8);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      U.roundRect(ctx, -5.5, -3.2, 9, 2.2, 1.1);
      ctx.fill();
      ctx.restore();
    }

    // --- Backpack (behind torso, opposite facing) ---
    ctx.fillStyle = '#202831';
    U.roundRect(ctx, -20, -11.5, 14, 23, 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(8,12,16,0.8)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#2e3844';
    U.roundRect(ctx, -18, -8.5, 9.5, 17, 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,138,61,0.95)';
    ctx.fillRect(-19.5, -2.6, 3.2, 5.2);
    ctx.fillStyle = '#161d24';
    U.roundRect(ctx, -22.5, -13.5, 5, 27, 2.5);
    ctx.fill();

    // --- Torso / armour ---
    const tg = ctx.createLinearGradient(-11, 0, 10, 0);
    tg.addColorStop(0, '#2c3642');
    tg.addColorStop(0.5, '#3e4c5d');
    tg.addColorStop(1, '#4d5e72');
    ctx.fillStyle = tg;
    U.roundRect(ctx, -11.5, -14.5, 21.5, 29, 9.5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(8,12,17,0.9)';
    ctx.lineWidth = 2;
    U.roundRect(ctx, -11.5, -14.5, 21.5, 29, 9.5);
    ctx.stroke();
    // chest rig
    ctx.fillStyle = '#28323e';
    U.roundRect(ctx, -6.5, -9.5, 11.5, 19, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();
    // armor plating tint (rarity colour)
    if (this.armorDef && RS.RARITY) {
      const rc = (RS.RARITY[this.armorDef.rarity] || RS.RARITY.common).color;
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = rc;
      ctx.globalAlpha = 0.22;
      U.roundRect(ctx, -9.5, -12.5, 18, 25, 7);
      ctx.fill();
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = rc;
      ctx.lineWidth = 1.2;
      U.roundRect(ctx, -9.5, -12.5, 18, 25, 7);
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#ff8a3d';
    U.roundRect(ctx, -6.5, -2.2, 11.5, 4.4, 1.6);
    ctx.fill();
    // mag pouches
    ctx.fillStyle = '#1d2530';
    U.roundRect(ctx, -5, 5, 3.4, 5, 1.2);
    ctx.fill();
    U.roundRect(ctx, -0.6, 5, 3.4, 5, 1.2);
    ctx.fill();

    // --- Shoulder pads ---
    for (let s = -1; s <= 1; s += 2) {
      ctx.fillStyle = '#141b23';
      ctx.beginPath(); ctx.arc(-2, s * 12.8, 7.2, 0, TAU); ctx.fill();
      const sg = ctx.createRadialGradient(-4, s * 12.8 - 2, 1, -2, s * 12.8, 6.5);
      sg.addColorStop(0, '#5d7087');
      sg.addColorStop(1, '#3d4c5e');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(-2, s * 12.8, 6, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(8,12,17,0.7)';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }

    // --- Left arm reaching to foregrip (under helmet edge) ---
    ctx.strokeStyle = '#2f3b49';
    ctx.lineWidth = 6.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-1, -11.5);
    ctx.quadraticCurveTo(11, -12.5, 22, 2.5);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -13.2);
    ctx.quadraticCurveTo(11, -14, 21, 0.6);
    ctx.stroke();

    // --- Helmet ---
    ctx.fillStyle = '#11171e';
    ctx.beginPath(); ctx.arc(3, 0, 11.2, 0, TAU); ctx.fill();
    const hg = ctx.createRadialGradient(0.5, -3.5, 1, 3, 0, 10.5);
    hg.addColorStop(0, '#7389a0');
    hg.addColorStop(0.55, '#4c5e72');
    hg.addColorStop(1, '#2a3543');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(3, 0, 9.6, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(8,12,17,0.8)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // helmet stripe
    ctx.strokeStyle = '#ff8a3d';
    ctx.lineWidth = 2.3;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-3.6, 0); ctx.lineTo(3.6, 0); ctx.stroke();
    // visor
    ctx.fillStyle = '#0b141b';
    ctx.beginPath();
    ctx.arc(3, 0, 9.6, -0.66, 0.66);
    ctx.arc(3, 0, 5.4, 0.66, -0.66, true);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,220,255,0.6)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(3, 0, 7.9, -0.42, 0.42); ctx.stroke();
    // antenna + blinker
    ctx.strokeStyle = '#7f92a6';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-4.5, -6.5); ctx.lineTo(-10, -10.5); ctx.stroke();
    ctx.fillStyle = '#ff8a3d';
    ctx.beginPath(); ctx.arc(-10.6, -10.9, 1.8, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.arc(-11.1, -11.4, 0.6, 0, TAU); ctx.fill();

    // --- Rifle ---
    ctx.fillStyle = '#151b22';
    U.roundRect(ctx, -4, 3.2, 43, 5.8, 2);
    ctx.fill();
    ctx.fillStyle = '#262f3a';
    U.roundRect(ctx, -3, 3.8, 24, 2.2, 1);
    ctx.fill();
    ctx.fillStyle = '#1f2732';
    U.roundRect(ctx, 5, 8.6, 6, 5.5, 1.5);
    ctx.fill();
    ctx.fillStyle = '#0f141a';
    U.roundRect(ctx, 38, 4.3, 9.5, 3.6, 1.6);
    ctx.fill();
    ctx.fillStyle = '#ff8a3d';
    U.roundRect(ctx, 18, 1.7, 5.5, 2.8, 1.2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(8, 4.2, 26, 0.9);

    // --- Right arm + gloves (over rifle) ---
    ctx.strokeStyle = '#364452';
    ctx.lineWidth = 6.4;
    ctx.beginPath(); ctx.moveTo(-1, 11.5); ctx.lineTo(9.5, 8); ctx.stroke();
    // orange armband
    ctx.fillStyle = '#ff8a3d';
    ctx.beginPath(); ctx.arc(3, 10.4, 3.7, 0, TAU); ctx.fill();
    ctx.fillStyle = '#222b36';
    ctx.beginPath(); ctx.arc(10.6, 7.8, 4.1, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(8,12,16,0.9)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.fillStyle = '#222b36';
    ctx.beginPath(); ctx.arc(24, 4.2, 3.9, 0, TAU); ctx.fill();
    ctx.stroke();

    // --- Muzzle flash (drawn in front of the barrel) ---
    if (this.weapon.flash > 0 && this.alive) {
      const f = Math.min(1, this.weapon.flash * 2.4);
      const len = 26 + 20 * f;
      ctx.save();
      ctx.translate(48, 6);
      ctx.globalCompositeOperation = 'lighter';
      const mg = ctx.createRadialGradient(0, 0, 0, 0, 0, 24 + 14 * f);
      mg.addColorStop(0, 'rgba(255,245,210,' + (0.95 * f).toFixed(3) + ')');
      mg.addColorStop(0.45, 'rgba(255,170,80,' + (0.7 * f).toFixed(3) + ')');
      mg.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = mg;
      ctx.beginPath(); ctx.arc(0, 0, 24 + 14 * f, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,236,190,' + (0.9 * f).toFixed(3) + ')';
      ctx.beginPath();
      ctx.moveTo(len, 0);
      ctx.lineTo(4, -6.5 * f - 2);
      ctx.lineTo(8, 0);
      ctx.lineTo(4, 6.5 * f + 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,190,110,' + (0.75 * f).toFixed(3) + ')';
      ctx.beginPath();
      ctx.moveTo(0, -2);
      ctx.lineTo(len * 0.55, -11 * f - 3);
      ctx.lineTo(10, 0);
      ctx.lineTo(len * 0.55, 11 * f + 3);
      ctx.lineTo(0, 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();

    // --- Sprint streaks (world space, behind the operator) ---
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
        ctx.strokeStyle = 'rgba(140,210,255,' + a.toFixed(3) + ')';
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

  RS.Player = Player;
})();
