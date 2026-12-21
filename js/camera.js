// Raidscape — smooth follow camera with look-ahead, recoil kick and trauma shake.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;

  function shakeEnabled() {
    const s = RS.Save && RS.Save.data && RS.Save.data.settings;
    return !s || s.screenShake !== false;
  }

  function Camera() {
    this.x = 0;
    this.y = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.kickX = 0;
    this.kickY = 0;
    this.trauma = 0;
    this.zoom = 1;
    // User zoom for the 3D camera rig (1 = default framing, 0.7–1.85).
    this.userZoom = 1;
  }

  Camera.prototype.snap = function (x, y) {
    this.x = x;
    this.y = y;
    this.shakeX = 0;
    this.shakeY = 0;
    this.kickX = 0;
    this.kickY = 0;
    this.trauma = 0;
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

  // Multiply the user zoom (mouse wheel / pinch). Clamped so the view never
  // goes so wide the world pops in at the edges or so tight it's disorienting.
  Camera.prototype.zoomBy = function (factor) {
    if (!(factor > 0)) return this.userZoom || 1;
    this.userZoom = U.clamp((this.userZoom || 1) * factor, 0.7, 1.85);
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
