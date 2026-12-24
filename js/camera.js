// Raidscape — smooth follow camera with look-ahead, recoil kick and trauma shake.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;

  function shakeEnabled() {
    const s = RS.Save && RS.Save.data && RS.Save.data.settings;
    return !s || s.screenShake !== false;
  }

  // Gameplay zoom range (owner Dec23 #296 follow-up): the old farthest
  // zoom-out (0.7) becomes the DEFAULT and CLOSEST allowed distance; the rig
  // can now zoom further out to 0.5 (BASE_DIST 410 / 0.5 = 820 world units,
  // +40% linear span vs the old 585.7 max) while the hero stays readable.
  // 0.45 was considered but not adopted without native perf/readability proof.
  const ZOOM_MIN = 0.5;
  const ZOOM_MAX = 0.7;

  function Camera(opts) {
    this.x = 0;
    this.y = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.kickX = 0;
    this.kickY = 0;
    this.trauma = 0;
    this.zoom = 1;
    // User zoom for the 3D camera rig. Default 1 = title/legacy framing;
    // the raid camera passes { defaultZoom: 0.7 } so gameplay opens at the
    // old farthest view and can only zoom further out, never in past it.
    this.userZoom = (opts && typeof opts.defaultZoom === 'number'
      && isFinite(opts.defaultZoom) && opts.defaultZoom > 0) ? opts.defaultZoom : 1;
    // Stage-1 camera-facing foundation: applied yaw in world radians using the
    // atan2 convention (0 = +x/east, +PI/2 = +y/south; -PI/2 is the classic
    // north-up top-down view). Tracked from actor movement with shortest-arc
    // damping. facingActive stays false until stage2 Scene3D confirms the
    // rendered 3D camera really uses this orientation; while false, every
    // orientation-dependent transform here is inert (fixed-heading mapping).
    this.yaw = 0;
    this.targetYaw = 0;
    this.facingActive = false;
    // Stable movement-gesture frame (owner correction Dec23): the yaw a left
    // stick / movement-key contact latched at thumb-down. While set, movement
    // input maps against THIS yaw instead of the rotating applied yaw, so a
    // held vector stays a straight world path with no recursive camera-relative
    // feedback while the camera smoothly follows the actor behind it. Managed
    // by main.js gesture lifecycle; null = map against the applied yaw.
    this.moveFrameYaw = null;
  }

  // Facing follow rate for the exponential damp (1/s). Snappy WoW-like turn
  // without snapping; independent of the positional follow rate.
  const FACING_RATE = 6;

  Camera.prototype.snap = function (x, y, yaw) {
    this.x = x;
    this.y = y;
    this.shakeX = 0;
    this.shakeY = 0;
    this.kickX = 0;
    this.kickY = 0;
    this.trauma = 0;
    // Facing lifecycle: teleport/respawn keeps heading continuity but removes
    // damping lag (applied yaw jumps to its target instead of swinging).
    // An explicit finite yaw snaps both applied and target values; bad input
    // is ignored so state can never be poisoned.
    if (typeof yaw === 'number' && isFinite(yaw)) {
      this.yaw = yaw;
      this.targetYaw = yaw;
    } else {
      this.yaw = this.targetYaw;
    }
  };

  // Set the desired facing explicitly. Stage2 may drive this from actor.angle
  // (orientation-based facing) instead of updateFacing's movement tracking.
  // Returns the normalized target so callers can chain.
  Camera.prototype.setFacingTarget = function (yaw) {
    if (typeof yaw !== 'number' || !isFinite(yaw)) return this.targetYaw;
    // Normalize to (-PI, PI] so stored angles stay bounded.
    this.targetYaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    return this.targetYaw;
  };

  // Track the actor's MOVEMENT: target yaw = velocity direction, damped along
  // the shortest arc (never the long way round +/-PI). Idle actors hold their
  // last yaw and target (stable, no drift); aim never feeds this, so aiming
  // cannot spin the camera or player. Returns the applied yaw.
  Camera.prototype.updateFacing = function (dt, actor) {
    if (!(dt > 0)) return this.yaw;
    if (actor) {
      const vx = actor.vx || 0, vy = actor.vy || 0;
      if (vx !== 0 || vy !== 0) {
        const sp = Math.hypot(vx, vy);
        if (sp > 1e-4) this.targetYaw = Math.atan2(vy, vx);
      }
    }
    this.yaw = U.smoothAngle(this.yaw, this.targetYaw, FACING_RATE, dt);
    return this.yaw;
  };

  // Explicit screen->world VECTOR transform from the APPLIED orientation.
  // World frame is y-down (2D map convention): yaw 0 faces +x (east), +PI/2
  // faces +y (south). Screen +x = camera right, screen +y = screen-down
  // (toward the viewer). Mapping: world = dx * (-sin yaw, cos yaw) +
  // dy * (-cos yaw, -sin yaw), so pushing a stick "up" (0,-1) moves along the
  // direction the camera faces and norms are preserved. At yaw = -PI/2 this
  // is the identity, matching the legacy fixed-heading axes. Inert (returns
  // the input unchanged) while facingActive is false or the reference yaw is
  // not finite — input must not rotate while the view is fixed.
  // frameYaw: an explicit stable reference (a latched movement-gesture frame)
  // instead of the rotating applied yaw; aim keeps using the applied yaw.
  Camera.prototype.screenToWorldDir = function (dx, dy, frameYaw) {
    if (!this.facingActive) return { x: dx, y: dy };
    const yaw = (typeof frameYaw === 'number' && isFinite(frameYaw)) ? frameYaw : this.yaw;
    if (!isFinite(yaw)) return { x: dx, y: dy };
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return { x: -dx * s - dy * c, y: dx * c - dy * s };
  };

  // Zoom so the visible world is a fixed height regardless of the screen size:
  // wide framing on landscape phones, the same world band on desktop.
  Camera.prototype.zoomFor = function (viewW, viewH) {
    const target = RS.CFG.camera.viewHeight || 1050;
    return U.clamp(viewH / target, 0.28, 1.4);
  };

  Camera.prototype.clampTo = function (world, viewW, viewH) {
    this.zoom = this.zoomFor(viewW, viewH);
    const uz = this.userZoom || 1;
    const vw = viewW / this.zoom / uz, vh = viewH / this.zoom / uz;
    if (world.w <= vw) this.x = world.w / 2;
    else this.x = U.clamp(this.x, vw / 2, world.w - vw / 2);
    if (world.h <= vh) this.y = world.h / 2;
    else this.y = U.clamp(this.y, vh / 2, world.h - vh / 2);
  };

  // Multiply the user zoom (mouse wheel / pinch). Clamped to [ZOOM_MIN,
  // ZOOM_MAX]: 0.7 is the closest (old farthest framing is now the default),
  // 0.5 the furthest usable pull-out. Bad factors are ignored.
  Camera.prototype.zoomBy = function (factor) {
    if (!(factor > 0)) return this.userZoom || 1;
    this.userZoom = U.clamp((this.userZoom || 1) * factor, ZOOM_MIN, ZOOM_MAX);
    return this.userZoom;
  };

  Camera.prototype.addShake = function (amount) {
    if (!shakeEnabled()) return;
    this.trauma = Math.min(1, this.trauma + amount);
  };

  // Directional recoil impulse (pixels, decays quickly). Feels like the camera
  // nudges opposite the shot instead of just jittering in place.
  Camera.prototype.kick = function (kx, ky) {
    if (!shakeEnabled()) return;
    // The 3D camera sits closer (BASE_DIST 640 vs the legacy 2D view), so the
    // same world-unit recoil reads ~1.7x stronger on screen; damp it to keep
    // the recoil feel consistent with the old framing.
    const f = (RS.Scene3D && RS.Scene3D.ready) ? 0.6 : 1;
    this.kickX += kx * f;
    this.kickY += ky * f;
  };

  Camera.prototype.update = function (dt, target, aimAngle, lookAhead, world, viewW, viewH) {
    // Lead toward the aim direction, with a gentle velocity trail so the camera
    // glides ahead of a sprint rather than snapping behind the player.
    const tx = target.x + Math.cos(aimAngle) * lookAhead + target.vx * 0.13;
    const ty = target.y + Math.sin(aimAngle) * lookAhead + target.vy * 0.13;
    const k = 1 - Math.exp(-RS.CFG.camera.follow * dt);
    this.x += (tx - this.x) * k;
    this.y += (ty - this.y) * k;
    this.clampTo(world, viewW, viewH);

    // Recoil kick fades fast and smoothly.
    const kd = Math.exp(-12 * dt);
    this.kickX *= kd;
    this.kickY *= kd;
    if (Math.abs(this.kickX) < 0.05) this.kickX = 0;
    if (Math.abs(this.kickY) < 0.05) this.kickY = 0;

    // Shake: trauma decays, offset is trauma^2 scaled noise plus the kick.
    this.trauma = Math.max(0, this.trauma - dt * 1.8);
    // World units; the 3D camera sits closer now (BASE_DIST 640) so the shake
    // amplitude is scaled down to keep the same on-screen feel.
    const amp = shakeEnabled() ? this.trauma * this.trauma * 9 : 0;
    if (amp > 0.05) {
      this.shakeX = (Math.random() * 2 - 1) * amp + this.kickX;
      this.shakeY = (Math.random() * 2 - 1) * amp + this.kickY;
    } else {
      this.shakeX = this.kickX;
      this.shakeY = this.kickY;
    }
  };

  // Attract-mode drift used behind the title screen.
  Camera.prototype.drift = function (t, world, viewW, viewH) {
    const cx = world.w / 2;
    const cy = world.h / 2;
    this.x = cx + Math.cos(t * 0.055) * 820 + Math.sin(t * 0.021) * 160;
    this.y = cy + Math.sin(t * 0.083) * 560 + Math.cos(t * 0.034) * 120;
    this.shakeX = 0;
    this.shakeY = 0;
    this.kickX = 0;
    this.kickY = 0;
    this.clampTo(world, viewW, viewH);
  };

  RS.Camera = Camera;
})();
