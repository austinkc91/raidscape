// Raidscape — player operator: movement, collision, aiming and procedural art.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;
  const CFG = RS.CFG;
  const TAU = U.TAU;

  function Player(x, y) {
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
  }

  Player.prototype.update = function (dt, input, world, cam, viewW, viewH, onStep) {
    this.time += dt;
    const mv = input.getMove();
    const maxSpeed = CFG.player.speed;
    const tvx = mv.x * maxSpeed, tvy = mv.y * maxSpeed;
    const accel = (mv.x !== 0 || mv.y !== 0 ? CFG.player.accel : CFG.player.friction) * dt;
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
    ctx.scale(1.15, 1.15);

    // ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.44)';
    ctx.beginPath();
    ctx.ellipse(3, 7, 20, 13.5, 0, 0, TAU);
    ctx.fill();

    ctx.rotate(this.angle);
    ctx.translate(bob, 0);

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

    ctx.restore();
  };

  RS.Player = Player;
})();
