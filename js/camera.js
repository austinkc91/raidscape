// Raidscape — smooth follow camera with look-ahead, recoil kick and trauma shake.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;

  function shakeEnabled() {
    const s = RS.Save && RS.Save.data && RS.Save.data.settings;
    return !s || s.screenShake !== false;
  }

  // Gameplay zoom range (owner Dec23 #296 follow-up, then #31 further
  // zoom-out, then #361 owner selection): the widest zoom-out (0.35) is the
  // fresh raid DEFAULT and furthest pull-out (BASE_DIST 410 / 0.35 ~= 1171
  // world units, +43% linear span vs the prior 0.5 bound, 2x the old 585.7
  // max) while the hero stays readable; 0.7 remains the CLOSEST allowed
  // distance. A fresh camera also resets to .35; dungeon/region snaps keep
  // the player's chosen zoom (never force .35 mid-raid).
  const ZOOM_MIN = 0.35;
  const ZOOM_MAX = 0.7;

  // Fixed north-up 3D rig constants, mirrored from scene3d.js (BASE_DIST 410,
  // PITCH 44deg, FOV 42deg) ONLY to derive the indoor ground band for the
  // native-dungeon positional clamp below. The rig itself stays untouched and
  // in scene3d.js; if these ever drift apart, the indoor clamp band is the
  // only consumer here (a wider band is always hero-safe, never offscreen).
  const RIG_BASE_DIST = 410;
  const RIG_PITCH = 44 * Math.PI / 180;
  const RIG_HALF_FOV = 21 * Math.PI / 180;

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
    // the fresh raid camera passes { defaultZoom: 0.35 } so a new raid opens
    // at the widest view and can only zoom in toward the closest 0.7. Title
    // camera (no opts) stays at 1.
    this.userZoom = (opts && typeof opts.defaultZoom === 'number'
      && isFinite(opts.defaultZoom) && opts.defaultZoom > 0) ? opts.defaultZoom : 1;
    // FIXED north-up view (owner Dec23: supersedes the turn-follow rig).
    // The rendered camera orientation is permanently -PI/2 (classic top-down,
    // atan2 convention 0 = +x/east, +PI/2 = +y/south); no left/right/aim/key
    // input may ever rotate it. targetYaw is still tracked from movement/aim
    // purely as the ACTOR facing latch shared with player.update — the 3D rig
    // and the screen->world input mapping ignore it (identity at -PI/2).
    this.yaw = -Math.PI / 2;
    this.targetYaw = -Math.PI / 2;
    this.facingActive = false;
    // Stable movement-gesture frame (owner correction Dec23): the yaw a left
    // stick / movement-key contact latched at thumb-down. While set, movement
    // input maps against THIS yaw instead of the rotating applied yaw, so a
    // held vector stays a straight world path with no recursive camera-relative
    // feedback while the camera smoothly follows the actor behind it. Managed
    // by main.js gesture lifecycle; null = map against the applied yaw.
    this.moveFrameYaw = null;
  }

  Camera.prototype.snap = function (x, y, yaw) {
    this.x = x;
    this.y = y;
    this.shakeX = 0;
    this.shakeY = 0;
    this.kickX = 0;
    this.kickY = 0;
    this.trauma = 0;
    // Teleport/respawn resets POSITION only: the view orientation is fixed
    // north-up and can never be re-oriented (the optional yaw argument is
    // kept for caller compatibility and deliberately ignored).
  };

  // Set the ACTOR facing latch explicitly (aim path). Never affects the
  // rendered camera orientation, which is fixed. Returns the normalized
  // target so callers can chain.
  Camera.prototype.setFacingTarget = function (yaw) {
    if (typeof yaw !== 'number' || !isFinite(yaw)) return this.targetYaw;
    // Normalize to (-PI, PI] so stored angles stay bounded.
    this.targetYaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    return this.targetYaw;
  };

  // Track the actor's MOVEMENT heading into targetYaw ONLY (the latch handed
  // to player.update so the rendered actor faces its movement). The applied
  // camera yaw is FIXED north-up and is never damped toward the target, so no
  // movement, aim or key input can rotate the view. Returns the fixed yaw.
  Camera.prototype.updateFacing = function (dt, actor) {
    if (!(dt > 0)) return this.yaw;
    if (actor) {
      const vx = actor.vx || 0, vy = actor.vy || 0;
      if (vx !== 0 || vy !== 0) {
        const sp = Math.hypot(vx, vy);
        if (sp > 1e-4) this.targetYaw = Math.atan2(vy, vx);
      }
    }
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
    // Native 3D indoor rooms (dungeons) are SMALLER than the 3D rig's real
    // ground footprint, so the legacy 2D-fallback math (viewHeight 1050 ->
    // ~3246x1500 "viewport") pinned the camera to the world centre and left
    // the hero completely offscreen on entry. When the actual 3D renderer is
    // ready, clamp the dungeon camera against the rig's REAL visible ground
    // band instead so the followed hero always stays on screen while room
    // edges remain reachable. The ready native OVERWORLD raid camera gets the
    // same real ground-band clamp: the legacy 2D span (~6500x3000 world units
    // at zoom .35) parked the camera thousands of units from the actual world
    // edges and put the hero offscreen there. The 2D fallback (renderer not
    // ready) and the title/attract camera keep the exact legacy clamp; yaw,
    // zoom range and input are untouched — position only.
    // Arrival preflight can stage a destination while the raid still renders the source.
    if (world && RS.Scene3D && RS.Scene3D.ready &&
        (world.isDungeon || (RS.Scene3D._renderMode === 'raid' && RS.Scene3D.world === world))) {
      const dist = RIG_BASE_DIST / uz;
      const back = dist * Math.cos(RIG_PITCH);
      const camH = dist * Math.sin(RIG_PITCH);
      // Ground y offsets from the camera target: the shallow bottom-of-frustum
      // ray lands far north (screen up), the steep top-of-frustum ray lands
      // close (screen down). Both are world-down offsets (y-down convention).
      const farOff = back - camH / Math.tan(RIG_PITCH - RIG_HALF_FOV); // negative
      const nearOff = back - camH / Math.tan(RIG_PITCH + RIG_HALF_FOV); // positive
      // Keep the followed hero (within ~lookAhead of the camera target) clear
      // of the frustum edges by a pixel-safe margin: generous at the top so
      // the hero's raised head (z=65) also stays inside the frame.
      const slack = 40 + 30 / uz;
      const yMin = this.y - nearOff + 60 + slack;
      const yMax = this.y - farOff - 100 - slack;
      const lo = U.clamp(Math.min(yMin, yMax), 0, world.h);
      const hi = U.clamp(Math.max(yMin, yMax), 0, world.h);
      this.y = (lo <= hi) ? U.clamp(this.y, lo, hi) : (lo + hi) / 2;
      // Horizontal: the followed hero is always within ~lookAhead of the
      // camera target, far inside the ground band's half width at every
      // supported zoom, so keep the camera inside the world bounds only —
      // never centre-pin it off the hero like the legacy 2D span did (dungeon
      // rooms and overworld edges alike).
      this.x = U.clamp(this.x, 0, world.w);
      return;
    }
    if (world.w <= vw) this.x = world.w / 2;
    else this.x = U.clamp(this.x, vw / 2, world.w - vw / 2);
    if (world.h <= vh) this.y = world.h / 2;
    else this.y = U.clamp(this.y, vh / 2, world.h - vh / 2);
  };

  // Multiply the user zoom (mouse wheel / pinch). Clamped to [ZOOM_MIN,
  // ZOOM_MAX]: 0.7 is the closest, 0.35 the furthest pull-out and the fresh
  // raid default. Bad factors are ignored.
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
