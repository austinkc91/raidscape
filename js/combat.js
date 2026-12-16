// Raidscape — combat: weapon fire, projectiles, enemy AI, enemy art and telegraphs.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;
  const CFG = RS.CFG;
  const TAU = U.TAU;
  const T = RS.TILE;
  const TILE = CFG.tile;

  // ------------------------------------------------------------ geometry
  function segCircleDist2(ax, ay, bx, by, cx, cy) {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? ((cx - ax) * dx + (cy - ay) * dy) / l2 : 0;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const px = ax + dx * t - cx, py = ay + dy * t - cy;
    return px * px + py * py;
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
  function worldSegBlocked(world, ax, ay, bx, by) {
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
      if (Math.hypot(x - world.spawn.x, y - world.spawn.y) < minSpawnDist) continue;
      let ok = true;
      for (let i = 0; i < RS.ZONES.length; i++) {
        const z = RS.ZONES[i];
        if (Math.hypot(x - z.x, y - z.y) < z.radius + 130) { ok = false; break; }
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

  function buildWaypoints(world, rng, x, y, r) {
    const pts = [];
    for (let i = 0; i < 4; i++) {
      for (let tries = 0; tries < 30; tries++) {
        const a = rng() * TAU;
        const d = 150 + rng() * 360;
        const px = U.clamp(x + Math.cos(a) * d, 90, world.w - 90);
        const py = U.clamp(y + Math.sin(a) * d, 90, world.h - 90);
        if (world.isBlocked(px, py, r + 12)) continue;
        if (!losClear(world, x, y, px, py)) continue;
        pts.push({ x: px, y: py });
        break;
      }
    }
    if (pts.length === 0) pts.push({ x: x, y: y });
    return pts;
  }

  // =====================================================================
  // Enemy
  // =====================================================================
  function Enemy(kind, x, y, rng, world) {
    const def = RS.ENEMY_TYPES[kind];
    this.kind = kind;
    this.def = def;
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.r = def.r;
    this.hp = def.hp;
    this.maxHp = def.hp;
    this.alive = true;
    this.deadT = 0;
    this.removed = false;
    this.angle = rng() * TAU;
    this.targetAngle = this.angle;
    this.state = 'patrol'; // patrol | combat | search
    this.lastSeenX = x;
    this.lastSeenY = y;
    this.alertT = 0;
    this.searchT = 0;
    this.hitFlash = 0;
    this.hpBarT = 0;
    this.stagger = 0;
    this.knockVx = 0;
    this.knockVy = 0;
    this.flash = 0;
    this.phase = rng() * TAU;
    this.waypoints = buildWaypoints(world, rng, x, y, def.r);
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
    this.windup = -1;
    this.windupT = 0;
    this.windupX = x;
    this.windupY = y;
    this.windupAng = 0;
    this.coverX = 0;
    this.coverY = 0;
    this.hasCover = false;
    this.coverT = 0;
    this.coverRefX = 0;
    this.coverRefY = 0;
    this.moving = false;
    this.lootTier = def.lootTier;
    this.dropLoot = null;
  }

  Enemy.prototype.sees = function (p, world) {
    if (!p.alive) return false;
    const dx = p.x - this.x, dy = p.y - this.y;
    const d = Math.hypot(dx, dy);
    const def = this.def;
    if (d > def.sight) return false;
    if (!losClear(world, this.x, this.y, p.x, p.y)) return false;
    if (d <= def.closeSense) return true;
    const diff = Math.abs(U.angleDiff(this.angle, Math.atan2(dy, dx)));
    return diff <= def.fov / 2;
  };

  Enemy.prototype.alert = function (c, x, y) {
    if (!this.alive) return;
    this.lastSeenX = x;
    this.lastSeenY = y;
    if (this.state === 'combat') {
      this.alertT = Math.max(this.alertT, this.def.loseTime * 0.7);
      return;
    }
    this.state = 'combat';
    this.alertT = this.def.loseTime;
    this.attackCd = Math.max(this.attackCd, 0.3 + Math.random() * 0.3);
    this.wpWait = 0;
    c._notifyAlert(this);
  };

  // Steer toward (tx,ty) at `speed` with acceleration, wall sliding and a
  // simple perpendicular detour when stuck on props. Integrates position.
  Enemy.prototype.steer = function (dt, c, tx, ty, speed) {
    const world = c.world;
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
    const nx = this.x + mvx * dt;
    if (!world.isBlocked(nx, this.y, this.r)) this.x = nx;
    else { this.vx *= 0.3; this.knockVx *= 0.4; }
    const ny = this.y + mvy * dt;
    if (!world.isBlocked(this.x, ny, this.r)) this.y = ny;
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

    const p = c.player;
    const world = c.world;
    const canSee = this.sees(p, world);
    if (canSee) {
      this.lastSeenX = p.x;
      this.lastSeenY = p.y;
    }
    const dx = p.x - this.x, dy = p.y - this.y;
    const dist = Math.hypot(dx, dy);

    if (this.state === 'patrol') {
      this.updatePatrol(dt, c);
      if (canSee) this.alert(c, p.x, p.y);
      this.applyTurn(dt);
      return;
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
        this.state = 'patrol';
        this.wpWait = 0;
        this.stuckCount = 0;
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

    if (this.kind === 'drone') this.updateDrone(dt, c, canSee, dist);
    else if (this.kind === 'scavenger') this.updateScavenger(dt, c, canSee, dist);
    else if (this.kind === 'sentinel') this.updateSentinel(dt, c, canSee, dist);
    this.applyTurn(dt);
  };

  Enemy.prototype.applyTurn = function (dt) {
    this.angle = U.smoothAngle(this.angle, this.targetAngle, this.def.turn, dt);
  };

  Enemy.prototype.cancelWindup = function () {
    this.windup = -1;
    this.windupT = 0;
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
    if (d < 26 || this.stuckCount > 2) {
      this.stuckCount = 0;
      this.detourT = 0;
      this.wpIdx = (this.wpIdx + 1) % wps.length;
      this.wpWait = 0.8 + Math.random() * 1.6;
      return;
    }
    this.wpT += dt;
    if (this.wpT > 9) { this.wpT = 0; this.wpIdx = (this.wpIdx + 1) % wps.length; return; }
    const sp = def.speed * (this.kind === 'sentinel' ? 0.55 : 0.5);
    this.steer(dt, c, wp.x, wp.y, sp);
    this.face(Math.atan2(this.vy, this.vx));
  };

  // --- Patrol Drone: fast, orbits at mid range, fires quick 2-round bursts ---
  Enemy.prototype.updateDrone = function (dt, c, canSee, dist) {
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
      const orbitAng = ang + Math.PI + this.orbitDir * (0.65 + (want - dist) * 0.004);
      const tx = p.x + Math.cos(orbitAng) * want;
      const ty = p.y + Math.sin(orbitAng) * want;
      this.steer(dt, c, tx, ty, def.speed);
      this.face(ang);
      // fire bursts
      if (this.burstLeft > 0) {
        this.burstT -= dt;
        if (this.burstT <= 0) {
          this.fireBullet(c, ang, atk);
          this.burstLeft--;
          this.burstT = atk.burstGap;
        }
      } else if (this.attackCd <= 0 && dist <= atk.range) {
        this.burstLeft = atk.burst;
        this.burstT = 0;
        this.attackCd = atk.cooldown * (0.85 + Math.random() * 0.3);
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

  // --- Sentinel: slow armored walker with a telegraphed ground slam ---
  Enemy.prototype.updateSentinel = function (dt, c, canSee, dist) {
    const def = this.def;
    const atk = def.attack;
    const p = c.player;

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
        this.steer(dt, c, p.x, p.y, def.speed);
      } else {
        // slow shuffling advance while the slam recharges
        const tx = p.x - Math.cos(ang) * want;
        const ty = p.y - Math.sin(ang) * want;
        this.steer(dt, c, tx, ty, def.speed * 0.55);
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
      const d = Math.hypot(this.lastSeenX - this.x, this.lastSeenY - this.y);
      if (d > 34) {
        this.steer(dt, c, this.lastSeenX, this.lastSeenY, def.speed * 0.85);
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
    this.attackCd = atk.cooldown;
    this.burstLeft = 0;

    // shockwave visuals
    RS.Render.spawnExplosion(tx, ty, atk.radius * 0.55, true);
    RS.Render.spawnShockwave(tx, ty, atk.radius);
    RS.Audio.blast();
    RS.Render.hitStop(0.08);
    if (c.camera) c.camera.addShake(0.62);

    if (p.alive) {
      const d = Math.hypot(p.x - tx, p.y - ty);
      if (d <= atk.radius + CFG.combat.playerHitRadius) {
        // falloff at the edge of the blast
        const fall = 1 - U.clamp((d - atk.radius * 0.5) / (atk.radius * 0.7), 0, 0.45);
        const dmg = Math.round(atk.damage * fall);
        if (p.takeDamage(dmg, Math.atan2(p.y - ty, p.x - tx))) {
          c.onPlayerHit(dmg, tx, ty);
        }
      }
    }
    // Blast also knocks loose debris around
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * TAU;
      RS.Render.spawnSmoke(tx + Math.cos(a) * atk.radius * 0.5, ty + Math.sin(a) * atk.radius * 0.5, a, 40 + Math.random() * 60);
    }
  };

  // --- Scavenger: humanoid raider that shoots bursts and ducks to cover ---
  Enemy.prototype.updateScavenger = function (dt, c, canSee, dist) {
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
        // stand and deliver while bursting
        this.brake(dt, c);
        this.face(ang);
      } else if (wantsCover) {
        const cd = Math.hypot(this.coverX - this.x, this.coverY - this.y);
        if (cd > 18) this.steer(dt, c, this.coverX, this.coverY, def.speed);
        else this.brake(dt, c);
        this.face(ang);
      } else {
        // hold a comfortable firing distance, strafing slightly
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
          this.fireBullet(c, ang, atk);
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
    const cols = world.colliders;
    const r = this.r;
    let best = -1e9, bx = 0, by = 0, found = false;
    const maxCheck = Math.min(cols.length, 90);
    for (let n = 0; n < maxCheck; n++) {
      const col = cols[(n * 7 + ((this.phase * 13) | 0)) % cols.length];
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

  Enemy.prototype.fireBullet = function (c, ang, atk) {
    const spread = (Math.random() - 0.5) * atk.spread * 2;
    const a = ang + spread;
    const muzzle = this.r + 12;
    const mx = this.x + Math.cos(ang) * muzzle + Math.cos(ang + Math.PI / 2) * (this.kind === 'scavenger' ? 5 : 0);
    const my = this.y + Math.sin(ang) * muzzle + Math.sin(ang + Math.PI / 2) * (this.kind === 'scavenger' ? 5 : 0);
    c.spawnBullet(1, mx, my, a, atk.bulletSpeed, atk.damage, atk.bulletR, 2.0, atk.tracer, 0);
    this.flash = 1;
    const dist = Math.hypot(c.player.x - this.x, c.player.y - this.y);
    RS.Audio.enemyShoot(dist > 620, this.kind);
    RS.Render.spawnMuzzle(mx, my, a, this.kind === 'scavenger' ? 0.7 : 0.85);
  };

  Enemy.prototype.hit = function (dmg, ang, c, hitX, hitY) {
    if (!this.alive) return false;
    const def = this.def;
    this.hp -= dmg;
    this.hitFlash = 1;
    this.hpBarT = 3.5;
    if (this.state !== 'combat') this.alert(c, c.player.x, c.player.y);
    else this.alertT = def.loseTime;
    const knock = (c.player.weapon.def.knock || 90) * (1 - def.knockResist);
    this.knockVx += Math.cos(ang) * knock;
    this.knockVy += Math.sin(ang) * knock;
    const stagger = this.kind === 'sentinel' ? 0.05 : 0.14;
    if (this.stagger < stagger) this.stagger = stagger;

    if (this.kind === 'sentinel' || this.kind === 'drone') {
      RS.Render.spawnMetalImpact(hitX, hitY, ang);
      RS.Render.spawnSparks(hitX, hitY, 4, '#ffd28a');
    } else {
      RS.Render.spawnBlood(hitX, hitY, ang, 6);
      RS.Render.spawnDebris(hitX, hitY, 2, ang, 1);
    }
    RS.Audio.hitArmor();

    if (this.hp <= 0) {
      this.hp = 0;
      this.die(c, ang);
      return true;
    }
    return false;
  };

  Enemy.prototype.die = function (c, ang) {
    this.alive = false;
    this.deadT = 0;
    this.hpBarT = 0;
    this.cancelWindup();
    this.burstLeft = 0;
    const cx = this.x, cy = this.y;
    if (this.kind === 'drone') {
      RS.Render.spawnExplosion(cx, cy, 26, false);
      RS.Render.spawnShockwave(cx, cy, 46);
      RS.Render.spawnSparks(cx, cy, 14, '#ffcf7a');
      RS.Render.spawnDebris(cx, cy, 6, ang + Math.PI, 0);
      RS.Render.spawnSmoke(cx, cy, ang, 40);
      RS.Audio.kill();
      RS.Render.hitStop(0.055);
      if (c.camera) c.camera.addShake(0.3);
    } else if (this.kind === 'sentinel') {
      RS.Render.spawnExplosion(cx, cy, 70, true);
      RS.Render.spawnShockwave(cx, cy, 120);
      RS.Render.spawnSparks(cx, cy, 26, '#ffb066');
      RS.Render.spawnDebris(cx, cy, 12, ang + Math.PI, 0);
      for (let i = 0; i < 7; i++) RS.Render.spawnSmoke(cx + (Math.random() - 0.5) * 30, cy + (Math.random() - 0.5) * 30, Math.random() * TAU, 50 + Math.random() * 50);
      RS.Audio.explosion(true);
      RS.Render.hitStop(0.12);
      if (c.camera) c.camera.addShake(0.72);
    } else {
      RS.Render.spawnBlood(cx, cy, ang, 12);
      RS.Render.spawnExplosion(cx, cy, 22, false);
      RS.Render.spawnSparks(cx, cy, 5, '#ffb066');
      RS.Render.spawnDebris(cx, cy, 4, ang + Math.PI, 1);
      RS.Audio.kill();
      RS.Render.hitStop(0.065);
      if (c.camera) c.camera.addShake(0.22);
    }
    RS.Render.spawnFloat('+1', cx, cy - this.r - 10, '#ffb066', 15);
    c.kills++;
    c.onKill(this);
    // Loot hook (task 03): enemies expose their tier and drop slot.
    this.dropLoot = { tier: this.lootTier, x: cx, y: cy, kind: this.kind, claimed: false };
    if (RS.Loot && typeof RS.Loot.rollEnemyDrop === 'function') {
      this.dropLoot.items = RS.Loot.rollEnemyDrop(this);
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
    this.rng = U.mulberry32((seed ^ 0x9e3779b9) >>> 0);
    this.enemies = [];
    this.bullets = [];
    this.maxBullets = CFG.combat.maxBullets;
    for (let i = 0; i < this.maxBullets; i++) {
      this.bullets.push({
        active: false, owner: 0, x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0,
        life: 0, damage: 0, r: 2, color: '#fff', knock: 0,
      });
    }
    this.bcur = 0;
    this.time = 0;
    this.kills = 0;
    this.alertCd = 0;
    this.onAlert = function () {};
    this.onKill = function () {};
    this.onPlayerHit = function () {};
    this.onEnemyDeath = null;
    this._spawnEnemies();
  }

  Combat.prototype._spawnEnemies = function () {
    const world = this.world;
    const rng = this.rng;
    const slots = [];
    for (let i = 0; i < RS.ENEMY_POPULATION.length; i++) {
      const pop = RS.ENEMY_POPULATION[i];
      for (let k = 0; k < pop.count; k++) slots.push(pop.type);
    }
    // Fisher-Yates with the raid RNG so the order mixes per seed.
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = slots[i]; slots[i] = slots[j]; slots[j] = tmp;
    }
    for (let i = 0; i < slots.length; i++) {
      const kind = slots[i];
      const def = RS.ENEMY_TYPES[kind];
      const spot = findFreeSpot(world, rng, def.r, CFG.combat.spawnMinDist, this.enemies, 96);
      this.enemies.push(new Enemy(kind, spot.x, spot.y, rng, world));
    }
  };

  Combat.prototype.makeNoise = function (x, y, radius) {
    const list = this.enemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e.alive) continue;
      const d = Math.hypot(e.x - x, e.y - y);
      if (d > radius) continue;
      if (e.state === 'combat') {
        if (e.alertT < e.def.loseTime * 0.5) e.alertT = e.def.loseTime * 0.5;
        if (!e.sees(this.player, this.world)) {
          e.lastSeenX = x; e.lastSeenY = y;
        }
      } else {
        e.alert(this, x, y);
      }
    }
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

  Combat.prototype.spawnBullet = function (owner, x, y, ang, speed, damage, r, life, color, knock, pierce) {
    let b = null;
    for (let k = 0; k < this.maxBullets; k++) {
      this.bcur = (this.bcur + 1) % this.maxBullets;
      const cand = this.bullets[this.bcur];
      if (!cand.active) { b = cand; break; }
    }
    if (!b) return null;
    b.active = true;
    b.owner = owner;
    b.x = x; b.y = y; b.px = x; b.py = y;
    b.vx = Math.cos(ang) * speed;
    b.vy = Math.sin(ang) * speed;
    b.life = life;
    b.damage = damage;
    b.r = r;
    b.color = color;
    b.knock = knock || 0;
    b.pierce = pierce || 0;
    b._lastHit = null;
    return b;
  };

  Combat.prototype.firePlayerShot = function () {
    const p = this.player;
    const w = p.weapon;
    const def = w.def;
    const accMul = RS.Skills ? RS.Skills.combatSpreadMul() : 1;
    const spread = ((def.spread || 0) + (p.moving ? (def.moveSpread || 0) : 0)) * accMul;
    const pellets = def.pellets || 1;
    // The aim angle is shared by every pellet's muzzle position and the shot
    // effects below — keep it outside the pellet loop so it is always in scope.
    const aim = p.angle;
    const perp = aim + Math.PI / 2;
    // muzzle sits at the barrel tip, slightly to the rifle's side
    const mx = p.x + Math.cos(aim) * 46 + Math.cos(perp) * 5;
    const my = p.y + Math.sin(aim) * 46 + Math.sin(perp) * 5;
    for (let i = 0; i < pellets; i++) {
      const pelletAngle = aim + (this.rng() - 0.5) * 2 * spread;
      this.spawnBullet(0, mx, my, pelletAngle, def.speed * (0.9 + this.rng() * 0.2), def.damage, def.bulletR, def.range / def.speed, def.tracer, (def.knock || 0) / pellets, def.pierce || 0);
    }
    w.mag -= 1;
    w.shotsFired += 1;
    w.cooldown = 1 / def.fireRate;
    w.recoil = def.recoil;
    w.flash = 1;
    // Weapon-specific muzzle effect: heavier guns throw bigger flash and more
    // recoil, and the Arc Lance / Helix family burns a violet energy flash.
    const wid = def.id || '';
    const energy = wid.indexOf('rail') === 0 || wid.indexOf('helix') === 0;
    const power = def.recoil || 1;
    const mScale = 0.85 + Math.min(0.5, power * 0.12) + (pellets > 1 ? 0.1 : 0);
    RS.Render.spawnMuzzle(mx, my, aim, mScale, energy ? 2 : 0);
    if (this.camera) {
      this.camera.addShake(0.045 + Math.min(0.24, power * 0.055));
      const kick = 1.0 + power * 1.15;
      this.camera.kick(-Math.cos(aim) * kick, -Math.sin(aim) * kick);
    }
    RS.Audio.shoot(def);
    this.makeNoise(p.x, p.y, def.noise || 0);
  };

  Combat.prototype.updatePlayerWeapon = function (dt, input) {
    const p = this.player;
    const w = p.weapon;
    if (!p.alive) return;
    if (input.consumeReload()) p.startReload();
    if (w.reloading) return;
    const firing = input.wantFire();
    if (!firing) return;
    if (w.mag <= 0) {
      if (w.reserve > 0) p.startReload();
      else if (w.cooldown <= 0) { RS.Audio.empty(); w.cooldown = 0.35; }
      return;
    }
    if (w.cooldown <= 0) this.firePlayerShot();
  };

  Combat.prototype.updateBullets = function (dt) {
    const world = this.world;
    const player = this.player;
    const enemies = this.enemies;
    const bullets = this.bullets;
    for (let i = 0; i < bullets.length; i++) {
      const b = bullets[i];
      if (!b.active) continue;
      b.life -= dt;
      if (b.life <= 0) { b.active = false; continue; }
      b.px = b.x; b.py = b.y;
      const nx = b.x + b.vx * dt;
      const ny = b.y + b.vy * dt;

      // world hit (tiles + props) along the segment
      if (worldSegBlocked(world, b.px, b.py, nx, ny)) {
        // find a reasonable impact point by stepping forward
        let ix = nx, iy = ny;
        for (let s = 1; s <= 6; s++) {
          const t = s / 6;
          const sx = b.px + (nx - b.px) * t, sy = b.py + (ny - b.py) * t;
          if (worldSegBlocked(world, b.px, b.py, sx, sy)) { ix = sx; iy = sy; break; }
        }
        RS.Render.spawnWallImpact(ix, iy, Math.atan2(b.vy, b.vx));
        b.active = false;
        continue;
      }

      if (b.owner === 0) {
        // player bullet vs enemies
        let hitAny = false;
        for (let e = 0; e < enemies.length; e++) {
          const en = enemies[e];
          if (!en.alive || en === b._lastHit) continue;
          const rr = en.r + b.r;
          if (segCircleDist2(b.px, b.py, nx, ny, en.x, en.y) <= rr * rr) {
            const ang = Math.atan2(b.vy, b.vx);
            const hx = nx - Math.cos(ang) * en.r * 0.5;
            const hy = ny - Math.sin(ang) * en.r * 0.5;
            const killed = en.hit(b.damage, ang, this, hx, hy);
            this.raid.damageDealt += b.damage;
            if (RS.Skills) {
              const tn = RS.Skills.TUNING;
              const tier = en.lootTier || 1;
              RS.Skills.addXp('combat', b.damage * tn.combatXpPerDamage + (killed ? tn.combatKillXpPerTier * tier : 0));
            }
            RS.Render.registerHit(killed);
            RS.Render.spawnFloat(String(b.damage), hx + (Math.random() - 0.5) * 10, hy - 12, killed ? '#ff7b6a' : '#ffe0b0', killed ? 16 : 13);
            if (!killed) RS.Audio.hit();
            if (b.pierce > 0) {
              // Punch through: remember this target so it isn't hit twice.
              b.pierce -= 1;
              b._lastHit = en;
            } else {
              hitAny = true;
            }
            break;
          }
        }
        if (hitAny) { b.active = false; continue; }
      } else {
        // enemy bullet vs player
        if (player.alive) {
          const rr = CFG.combat.playerHitRadius + b.r;
          if (segCircleDist2(b.px, b.py, nx, ny, player.x, player.y) <= rr * rr) {
            const ang = Math.atan2(b.vy, b.vx);
            const applied = player.takeDamage(b.damage, ang);
            if (applied) {
              const dealt = player.lastDamage || b.damage;
              RS.Render.spawnBlood(player.x, player.y, ang, 7);
              RS.Render.spawnDebris(player.x, player.y, 2, ang + Math.PI, 1);
              RS.Render.spawnFloat('-' + dealt, player.x + (Math.random() - 0.5) * 14, player.y - 26, '#ff6b5a', 14);
              RS.Render.hitStop(player.alive ? 0.065 : 0.16);
              if (this.camera) {
                this.camera.addShake(player.alive ? 0.36 : 0.7);
                this.camera.kick(Math.cos(ang) * 3, Math.sin(ang) * 3);
              }
              this.onPlayerHit(dealt, b.px, b.py);
            }
            b.active = false;
            continue;
          }
        }
      }

      b.x = nx; b.y = ny;
    }
  };

  Combat.prototype.update = function (dt, input) {
    this.time += dt;
    this.alertCd = Math.max(0, this.alertCd - dt);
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
    this.updateBullets(dt);
  };

  Combat.prototype.aliveCount = function () {
    let n = 0;
    for (let i = 0; i < this.enemies.length; i++) if (this.enemies[i].alive) n++;
    return n;
  };

  // =====================================================================
  // Rendering — world space
  // =====================================================================
  function drawTelegraphs(ctx, enemies, time) {
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive || e.kind !== 'sentinel' || e.windup < 0) continue;
      const atk = e.def.attack;
      const frac = U.clamp(e.windupT / atk.windup, 0, 1);
      const locked = e.windupT > atk.telegraphLock;
      const x = e.windupX, y = e.windupY, R = atk.radius;
      ctx.save();
      ctx.translate(x, y);
      // warning glow
      const pulse = 0.5 + 0.5 * Math.sin(time * 22);
      const g = ctx.createRadialGradient(0, 0, R * 0.15, 0, 0, R);
      g.addColorStop(0, 'rgba(255,90,60,' + (0.10 + 0.20 * frac).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,60,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
      // danger zone fill grows with windup
      ctx.fillStyle = 'rgba(255,90,60,' + (0.10 + 0.12 * frac * pulse).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, 0, R * frac, 0, TAU); ctx.fill();
      // outer ring
      ctx.strokeStyle = 'rgba(255,120,80,' + (0.65 + 0.3 * pulse).toFixed(3) + ')';
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 9]);
      ctx.lineDashOffset = -time * 40;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      // progress arc
      ctx.strokeStyle = '#ffd08a';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, R - 6, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
      ctx.stroke();
      // crosshair ticks
      ctx.strokeStyle = 'rgba(255,170,120,0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-10, 0); ctx.lineTo(10, 0);
      ctx.moveTo(0, -10); ctx.lineTo(0, 10);
      ctx.stroke();
      if (locked) {
        // inner "locked" ring snaps tight
        ctx.strokeStyle = 'rgba(255,220,180,' + (0.4 + 0.5 * pulse).toFixed(3) + ')';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(0, 0, R * 0.3, 0, TAU); ctx.stroke();
      }
      ctx.restore();
      // aim line from sentinel to impact point
      ctx.save();
      ctx.strokeStyle = 'rgba(255,110,70,' + (0.18 + 0.25 * frac).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 10]);
      ctx.lineDashOffset = -time * 30;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(x, y);
      ctx.stroke();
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

  function drawDrone(ctx, e, time) {
    const t = time + e.phase * 3;
    const bob = Math.sin(t * 5.2) * 2.2;
    ctx.save();
    ctx.translate(e.x, e.y);
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath(); ctx.ellipse(3, 8, 15, 9, 0, 0, TAU); ctx.fill();
    ctx.rotate(e.angle);
    ctx.translate(0, bob * 0.3);
    const combat = e.state === 'combat';

    // rotor arms
    ctx.strokeStyle = '#18202a';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-9, -8); ctx.lineTo(-16, -15);
    ctx.moveTo(-9, 8); ctx.lineTo(-16, 15);
    ctx.moveTo(8, -8); ctx.lineTo(14, -14);
    ctx.moveTo(8, 8); ctx.lineTo(14, 14);
    ctx.stroke();
    // rotors
    for (let s = 0; s < 4; s++) {
      const rx = s < 2 ? (s === 0 ? -16 : -16) : 14;
      const ry = s === 0 ? -15 : (s === 1 ? 15 : (s === 2 ? -14 : 14));
      ctx.fillStyle = 'rgba(120,150,180,0.16)';
      ctx.beginPath(); ctx.arc(rx, ry, 8.5, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(200,220,240,0.32)';
      ctx.lineWidth = 1.4;
      const ra = t * 30 + s * 1.7;
      ctx.beginPath();
      ctx.moveTo(rx + Math.cos(ra) * 8, ry + Math.sin(ra) * 8);
      ctx.lineTo(rx - Math.cos(ra) * 8, ry - Math.sin(ra) * 8);
      ctx.moveTo(rx + Math.cos(ra + 1.57) * 7, ry + Math.sin(ra + 1.57) * 7);
      ctx.lineTo(rx - Math.cos(ra + 1.57) * 7, ry - Math.sin(ra + 1.57) * 7);
      ctx.stroke();
      ctx.fillStyle = '#232c37';
      ctx.beginPath(); ctx.arc(rx, ry, 2.4, 0, TAU); ctx.fill();
    }
    // hull
    const g = ctx.createLinearGradient(-14, -10, 12, 10);
    g.addColorStop(0, '#56687c');
    g.addColorStop(0.5, '#3a4858');
    g.addColorStop(1, '#232d39');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(9, -10);
    ctx.lineTo(-10, -9);
    ctx.lineTo(-16, -4);
    ctx.lineTo(-16, 4);
    ctx.lineTo(-10, 9);
    ctx.lineTo(9, 10);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(8,12,16,0.9)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    // top plating
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    U.roundRect(ctx, -8, -7, 14, 4, 2); ctx.fill();
    // stripe
    ctx.fillStyle = combat ? '#ff7a4a' : '#ffb066';
    U.roundRect(ctx, -11, -2, 10, 4, 1.5); ctx.fill();
    // sensor eye (with a pulsing outer halo so hostile eyes read in the dark)
    const eyeCol = combat ? '#ff5a3a' : '#6fd6ff';
    const eyePulse = 0.72 + 0.28 * Math.sin(t * 4.6);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const halo = ctx.createRadialGradient(11, 0, 2, 11, 0, 17 + 5 * eyePulse);
    halo.addColorStop(0, combat ? 'rgba(255,110,70,' + (0.55 * eyePulse).toFixed(3) + ')' : 'rgba(120,210,255,' + (0.4 * eyePulse).toFixed(3) + ')');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(11, 0, 17 + 5 * eyePulse, 0, TAU); ctx.fill();
    ctx.restore();
    const eg = ctx.createRadialGradient(11, 0, 0.5, 11, 0, 8);
    eg.addColorStop(0, '#fff');
    eg.addColorStop(0.35, eyeCol);
    eg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = eg;
    ctx.beginPath(); ctx.arc(11, 0, 8, 0, TAU); ctx.fill();
    ctx.fillStyle = eyeCol;
    ctx.beginPath(); ctx.arc(11, 0, 3.2, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(12, -1, 1.1, 0, TAU); ctx.fill();
    // antenna
    ctx.strokeStyle = '#8095aa';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-10, -6); ctx.lineTo(-15, -12); ctx.stroke();
    ctx.fillStyle = combat ? '#ff5a3a' : '#ffb066';
    ctx.beginPath(); ctx.arc(-15.5, -12.5, 1.6, 0, TAU); ctx.fill();
    // chin gun
    ctx.fillStyle = '#141a21';
    U.roundRect(ctx, 6, 6.5, 14, 3.6, 1.5); ctx.fill();
    // muzzle flash
    if (e.flash > 0.01) {
      const f = Math.min(1, e.flash);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,190,120,' + (0.85 * f).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(22, 8.3, 8 * f + 3, 0, TAU); ctx.fill();
      ctx.restore();
    }
    drawHitOverlay(ctx, e);
    ctx.restore();
  }

  function drawScavenger(ctx, e, time) {
    const t = time + e.phase;
    const combat = e.state === 'combat';
    const moveK = e.moving ? 1 : 0;
    const bob = Math.sin(t * 9) * 1.1 * moveK + Math.sin(t * 1.7) * 0.4;
    const swing = Math.sin(t * 9) * 5 * moveK;
    const low = e.hp < e.maxHp * 0.4;
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath(); ctx.ellipse(3, 7, 17, 11, 0, 0, TAU); ctx.fill();
    ctx.rotate(e.angle);
    ctx.translate(bob * 0.2, 0);

    // legs
    for (let s = -1; s <= 1; s += 2) {
      const stride = s > 0 ? swing : -swing;
      ctx.save();
      ctx.translate(stride, s * 5.5);
      ctx.fillStyle = '#2a241b';
      U.roundRect(ctx, -7, -4, 17, 8, 3.5); ctx.fill();
      ctx.fillStyle = '#4a3d2c';
      U.roundRect(ctx, 2, -3.4, 7, 6.8, 2.6); ctx.fill();
      ctx.restore();
    }
    // cloak / ragged back
    ctx.fillStyle = '#3c3a2c';
    ctx.beginPath();
    ctx.moveTo(-15, -9);
    ctx.lineTo(-20 - Math.sin(t * 3) * 2, -2);
    ctx.lineTo(-17, 4);
    ctx.lineTo(-21, 10);
    ctx.lineTo(-10, 11);
    ctx.lineTo(-8, -11);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#54503a';
    ctx.beginPath();
    ctx.moveTo(-14, -7);
    ctx.lineTo(-17, 0);
    ctx.lineTo(-12, 8);
    ctx.lineTo(-9, -8);
    ctx.closePath();
    ctx.fill();
    // torso — scavenged plate
    const tg = ctx.createLinearGradient(-9, -11, 9, 11);
    tg.addColorStop(0, '#7a6a48');
    tg.addColorStop(0.5, '#9b8556');
    tg.addColorStop(1, '#5e5136');
    ctx.fillStyle = tg;
    U.roundRect(ctx, -9, -11, 17, 22, 6.5); ctx.fill();
    ctx.strokeStyle = 'rgba(10,10,8,0.85)';
    ctx.lineWidth = 1.6;
    U.roundRect(ctx, -9, -11, 17, 22, 6.5); ctx.stroke();
    // chest plate
    ctx.fillStyle = '#3a4250';
    U.roundRect(ctx, -4, -7, 10, 13, 2.5); ctx.fill();
    ctx.fillStyle = combat ? '#ff5a4a' : '#c9a25a';
    U.roundRect(ctx, -2, -2, 7, 3, 1); ctx.fill();
    // scrap pack
    ctx.fillStyle = '#2e2a22';
    U.roundRect(ctx, -17, -8, 8, 16, 3); ctx.fill();
    ctx.fillStyle = '#c9a25a';
    ctx.fillRect(-16, -2, 5, 3.4);
    // shoulder pads
    for (let s = -1; s <= 1; s += 2) {
      ctx.fillStyle = '#2f2a20';
      ctx.beginPath(); ctx.arc(-1, s * 9.5, 5.2, 0, TAU); ctx.fill();
      ctx.fillStyle = '#6d5d3e';
      ctx.beginPath(); ctx.arc(-1, s * 9.5, 3.8, 0, TAU); ctx.fill();
    }
    // hood
    ctx.fillStyle = '#2c2a20';
    ctx.beginPath(); ctx.arc(2.5, 0, 9.4, 0, TAU); ctx.fill();
    const hg = ctx.createRadialGradient(0, -3, 1, 2.5, 0, 9);
    hg.addColorStop(0, '#8c7a52');
    hg.addColorStop(1, '#3e3727');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(2.5, 0, 8, 0, TAU); ctx.fill();
    // face shadow + bandana
    ctx.fillStyle = '#15130f';
    ctx.beginPath(); ctx.arc(3, 0, 6.2, -0.8, 0.8); ctx.arc(3, 0, 3.2, 0.8, -0.8, true); ctx.closePath(); ctx.fill();
    ctx.fillStyle = low ? '#ff5a4a' : '#c2452f';
    ctx.beginPath();
    ctx.moveTo(4, -6.4); ctx.lineTo(-6 - Math.sin(t * 7) * 2, -8.5);
    ctx.lineTo(-7.5, -5.5); ctx.lineTo(-3, -4.2); ctx.lineTo(4, -2.2);
    ctx.closePath(); ctx.fill();
    // eyes — with a faint glowing halo so they catch the eye in the gloom
    const eyeGlowCol = combat ? 'rgba(255,150,90,' : 'rgba(130,205,255,';
    const eyeGlowP = 0.65 + 0.35 * Math.sin(t * 5.1);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const sgl = ctx.createRadialGradient(7.4, 0, 0.5, 7.4, 0, 9);
    sgl.addColorStop(0, eyeGlowCol + (0.5 * eyeGlowP).toFixed(3) + ')');
    sgl.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sgl;
    ctx.beginPath(); ctx.arc(7.4, 0, 9, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle = combat ? '#ffe1b0' : '#d6e8f4';
    ctx.fillRect(6.2, -2.6, 2, 1.4);
    ctx.fillRect(6.2, 1.2, 2, 1.4);
    ctx.fillStyle = combat ? '#fff7e6' : '#ffffff';
    ctx.fillRect(6.6, -2.3, 0.9, 0.8);
    ctx.fillRect(6.6, 1.5, 0.9, 0.8);
    // SMG
    ctx.fillStyle = '#171c22';
    U.roundRect(ctx, -2, 2.5, 31, 5.4, 2); ctx.fill();
    ctx.fillStyle = '#2a323d';
    U.roundRect(ctx, 0, 3.1, 16, 2.1, 1); ctx.fill();
    ctx.fillStyle = '#1d242d';
    U.roundRect(ctx, 5, 7.5, 5, 6, 1.4); ctx.fill();
    ctx.fillStyle = '#c2452f';
    U.roundRect(ctx, 14, 2.2, 4, 2.4, 1); ctx.fill();
    // arm + glove
    ctx.strokeStyle = '#6b5c3f';
    ctx.lineWidth = 5.2;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-1, 9.2); ctx.lineTo(12, 6.4); ctx.stroke();
    ctx.fillStyle = '#24211a';
    ctx.beginPath(); ctx.arc(14, 5.8, 3.4, 0, TAU); ctx.fill();
    // muzzle flash
    if (e.flash > 0.01) {
      const f = Math.min(1, e.flash);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,170,120,' + (0.9 * f).toFixed(3) + ')';
      ctx.beginPath();
      ctx.moveTo(36 + 12 * f, 5.2);
      ctx.lineTo(28, 5.2 - 5 * f);
      ctx.lineTo(30, 5.2);
      ctx.lineTo(28, 5.2 + 5 * f);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    drawHitOverlay(ctx, e);
    ctx.restore();
  }

  function drawSentinel(ctx, e, time) {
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

    // treads / heavy legs
    for (let s = -1; s <= 1; s += 2) {
      ctx.fillStyle = '#12171d';
      U.roundRect(ctx, -19, s * 13 - 7.5, 34, 15, 6); ctx.fill();
      ctx.strokeStyle = 'rgba(70,86,104,0.65)';
      ctx.lineWidth = 1.6;
      U.roundRect(ctx, -19, s * 13 - 7.5, 34, 15, 6); ctx.stroke();
      // tread ridges animated by movement
      const off = (t * 26) % 7;
      ctx.strokeStyle = 'rgba(120,140,160,0.45)';
      ctx.lineWidth = 2;
      for (let k = -16 + off; k < 12; k += 7) {
        ctx.beginPath();
        ctx.moveTo(k, s * 13 - 5.5);
        ctx.lineTo(k, s * 13 + 5.5);
        ctx.stroke();
      }
      // ankle armor
      ctx.fillStyle = '#2e3947';
      U.roundRect(ctx, 6, s * 13 - 6.5, 12, 13, 4); ctx.fill();
      ctx.fillStyle = '#3e4c5d';
      U.roundRect(ctx, 8, s * 13 - 4.5, 8, 9, 3); ctx.fill();
    }
    // hip block
    ctx.fillStyle = '#1c232c';
    U.roundRect(ctx, -16, -12, 14, 24, 5); ctx.fill();
    // shoulder pauldrons (huge)
    for (let s = -1; s <= 1; s += 2) {
      ctx.fillStyle = '#131920';
      ctx.beginPath(); ctx.arc(-3, s * 22, 11.5, 0, TAU); ctx.fill();
      const sg = ctx.createRadialGradient(-6, s * 22 - 3, 1, -3, s * 22, 10.5);
      sg.addColorStop(0, '#6a7e94');
      sg.addColorStop(0.6, '#41505f');
      sg.addColorStop(1, '#232d38');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(-3, s * 22, 9.6, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(8,11,15,0.85)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      // hazard stripe
      ctx.strokeStyle = charging ? '#ff6b4a' : '#ff9a52';
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(-3, s * 22, 6.4, -0.9, 0.9); ctx.stroke();
    }
    // torso armor
    const tg = ctx.createLinearGradient(-14, -18, 12, 18);
    tg.addColorStop(0, '#2a3542');
    tg.addColorStop(0.5, '#4a5c70');
    tg.addColorStop(1, '#2c3846');
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.moveTo(-15, -17);
    ctx.lineTo(6, -20);
    ctx.lineTo(15, -11);
    ctx.lineTo(15, 11);
    ctx.lineTo(6, 20);
    ctx.lineTo(-15, 17);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(8,11,16,0.92)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    // plate seams
    ctx.strokeStyle = 'rgba(10,14,19,0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-8, -15); ctx.lineTo(-8, 15);
    ctx.moveTo(2, -18); ctx.lineTo(2, 18);
    ctx.stroke();
    // front chest core
    const coreCol = charging ? '#ff5a3a' : (combat ? '#ff8a3d' : '#6fd6ff');
    const corePulse = 0.55 + 0.45 * Math.sin(t * (charging ? 20 : 4));
    const cg = ctx.createRadialGradient(9, 0, 0.5, 9, 0, 11);
    cg.addColorStop(0, '#ffffff');
    cg.addColorStop(0.3, coreCol);
    cg.addColorStop(1, 'rgba(255,80,40,0)');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(9, 0, 11 + (charging ? 5 * frac : 0), 0, TAU); ctx.fill();
    ctx.fillStyle = charging ? '#ffe0c0' : coreCol;
    ctx.beginPath(); ctx.arc(9, 0, 4 + (charging ? 2 * frac : 0), 0, TAU); ctx.fill();
    // pulsing outer halo — the core glows like a furnace in the dark
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const chalo = ctx.createRadialGradient(9, 0, 4, 9, 0, 22 + 7 * corePulse + (charging ? 12 * frac : 0));
    chalo.addColorStop(0, charging ? 'rgba(255,120,80,' + (0.36 + 0.3 * frac).toFixed(3) + ')' : (combat ? 'rgba(255,150,80,' + (0.3 * corePulse).toFixed(3) + ')' : 'rgba(110,205,255,' + (0.26 * corePulse).toFixed(3) + ')'));
    chalo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = chalo;
    ctx.beginPath(); ctx.arc(9, 0, 22 + 7 * corePulse + (charging ? 12 * frac : 0), 0, TAU); ctx.fill();
    ctx.restore();
    // vents
    ctx.fillStyle = '#141a21';
    for (let k = -1; k <= 1; k++) {
      U.roundRect(ctx, -13, k * 6 - 1.6, 7, 3.2, 1.2); ctx.fill();
    }
    // head / sensor slit (glowing visor bar with a halo)
    ctx.fillStyle = '#131a22';
    U.roundRect(ctx, 5, -7, 13, 14, 4); ctx.fill();
    ctx.fillStyle = '#2c3846';
    U.roundRect(ctx, 7, -5, 9, 10, 3); ctx.fill();
    const slitCol = charging ? '#ffd9a0' : (combat ? '#ff5a3a' : '#6fd6ff');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const shalo = ctx.createRadialGradient(15, 0, 1, 15, 0, 15);
    shalo.addColorStop(0, charging ? 'rgba(255,210,150,' + (0.35 + 0.3 * frac).toFixed(3) + ')' : (combat ? 'rgba(255,90,60,' + (0.45 + 0.2 * Math.sin(t * 7)).toFixed(3) + ')' : 'rgba(111,214,255,0.35)'));
    shalo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shalo;
    ctx.beginPath(); ctx.arc(15, 0, 15, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle = slitCol;
    U.roundRect(ctx, 13.5, -3.6, 3, 7.2, 1.4); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    U.roundRect(ctx, 14, -2.6, 1.5, 2.4, 0.7); ctx.fill();
    // heavy cannon arm (front right)
    ctx.fillStyle = '#1a212b';
    U.roundRect(ctx, 6, 9, 28, 9, 3); ctx.fill();
    ctx.fillStyle = '#2e3a48';
    U.roundRect(ctx, 10, 10.5, 18, 3, 1.4); ctx.fill();
    ctx.fillStyle = '#0d1218';
    U.roundRect(ctx, 31, 10, 9, 7, 2); ctx.fill();
    ctx.fillStyle = charging ? '#ff7a4a' : '#ff9a52';
    U.roundRect(ctx, 20, 8.2, 6, 2.4, 1); ctx.fill();
    // charging glow on cannon
    if (charging) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(40, 13.5, 0, 40, 13.5, 14 + 14 * frac);
      g.addColorStop(0, 'rgba(255,200,140,' + (0.85 * frac).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,90,50,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(40, 13.5, 14 + 14 * frac, 0, TAU); ctx.fill();
      ctx.restore();
    }
    drawHitOverlay(ctx, e);
    ctx.restore();
  }

  function drawHealthBar(ctx, e) {
    if (!e.alive) return;
    if (e.state !== 'combat' && e.hpBarT <= 0) return;
    const w = e.kind === 'sentinel' ? 46 : 32;
    const h = 5;
    const x = e.x - w / 2;
    const y = e.y - e.r - 15;
    const frac = U.clamp(e.hp / e.maxHp, 0, 1);
    ctx.save();
    ctx.fillStyle = 'rgba(8,12,17,0.82)';
    U.roundRect(ctx, x - 1.5, y - 1.5, w + 3, h + 3, 3.5); ctx.fill();
    ctx.strokeStyle = 'rgba(160,185,210,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = frac > 0.5 ? '#ff9a52' : '#ff5d5d';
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
    } else if (e.state === 'combat' && e.kind !== 'sentinel') {
      ctx.fillStyle = 'rgba(255,110,80,0.9)';
      ctx.beginPath();
      ctx.moveTo(e.x, y - 13);
      ctx.lineTo(e.x + 4.5, y - 6);
      ctx.lineTo(e.x - 4.5, y - 6);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  function drawCorpse(ctx, e, time) {
    const fade = U.clamp(1 - (e.deadT - 6) / 3, 0, 1);
    ctx.save();
    ctx.globalAlpha = fade * 0.85;
    if (e.kind === 'sentinel') {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.angle);
      ctx.fillStyle = '#1a222c';
      U.roundRect(ctx, -20, -14, 36, 28, 8); ctx.fill();
      ctx.fillStyle = '#2c3846';
      U.roundRect(ctx, -14, -10, 22, 20, 6); ctx.fill();
      ctx.fillStyle = '#0c1117';
      ctx.beginPath(); ctx.arc(2, 2, 7, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,120,70,0.5)';
      ctx.beginPath(); ctx.arc(2, 2, 2.4, 0, TAU); ctx.fill();
      ctx.restore();
      // smoke wisp
      if (e.deadT < 5 && Math.random() < 0.12) RS.Render.spawnSmoke(e.x + (Math.random() - 0.5) * 16, e.y - 6, -Math.PI / 2, 30);
    } else if (e.kind === 'drone') {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.angle + 0.6);
      ctx.fillStyle = '#232d39';
      U.roundRect(ctx, -11, -8, 22, 16, 5); ctx.fill();
      ctx.fillStyle = '#3a4858';
      U.roundRect(ctx, -7, -5, 12, 8, 3); ctx.fill();
      ctx.fillStyle = 'rgba(255,120,70,0.35)';
      ctx.beginPath(); ctx.arc(7, 0, 3, 0, TAU); ctx.fill();
      ctx.restore();
    } else {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.angle + 1.1);
      ctx.fillStyle = '#3e3829';
      U.roundRect(ctx, -13, -9, 24, 18, 7); ctx.fill();
      ctx.fillStyle = '#5a4e34';
      U.roundRect(ctx, -8, -6, 13, 11, 4); ctx.fill();
      ctx.fillStyle = '#24211a';
      ctx.beginPath(); ctx.arc(9, 0, 6, 0, TAU); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  Combat.prototype.drawTelegraphs = function (ctx, time) {
    drawTelegraphs(ctx, this.enemies, time);
  };

  Combat.prototype.drawEnemies = function (ctx, time) {
    const list = this.enemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.removed) continue;
      if (!e.alive) { drawCorpse(ctx, e, time); continue; }
      if (e.kind === 'drone') drawDrone(ctx, e, time);
      else if (e.kind === 'scavenger') drawScavenger(ctx, e, time);
      else drawSentinel(ctx, e, time);
    }
    for (let i = 0; i < list.length; i++) {
      if (!list[i].removed) drawHealthBar(ctx, list[i]);
    }
  };

  Combat.prototype.drawBullets = function (ctx) {
    const bullets = this.bullets;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let i = 0; i < bullets.length; i++) {
      const b = bullets[i];
      if (!b.active) continue;
      const tailX = b.x - b.vx * 0.028;
      const tailY = b.y - b.vy * 0.028;
      // tracer tail
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = b.r * 1.8 + 1;
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      // bright core
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = '#fff6e6';
      ctx.lineWidth = Math.max(1.2, b.r * 0.8);
      ctx.beginPath();
      ctx.moveTo(b.px + (b.x - b.px) * 0.3, b.py + (b.y - b.py) * 0.3);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      // glow head
      ctx.fillStyle = b.color;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 2.4, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 0.7, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  };

  RS.Combat = Combat;
  RS.Enemy = Enemy;
  RS.CombatUtil = { worldSegBlocked: worldSegBlocked, losClear: losClear, segCircleDist2: segCircleDist2 };
})();
