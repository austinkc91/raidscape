// Raidscape — dynamic rendering: rune-circle extraction zones, lantern fog,
// embers and arcane particles, HUD overlay. Dark-fantasy dungeon theme.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;
  const CFG = RS.CFG;
  const TAU = U.TAU;
  const FONT_MONO = 'Georgia, "Times New Roman", serif';
  const FONT_SANS = 'Georgia, "Times New Roman", serif';

  // Shared dash patterns keep the drawing state allocation-free per frame.
  const DASH_ZONE = [14, 12];
  const DASH_STICK = [3, 7];

  function hexA(hex, a) {
    if (typeof hex !== 'string' || hex.charAt(0) !== '#') return 'rgba(255,214,140,' + a.toFixed(3) + ')';
    let h = hex.slice(1);
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a.toFixed(3) + ')';
  }

  // ---------- fog-of-war / lantern cone (offscreen canvas) ----------
  // The crypt sits under a deep indigo night haze. The raider carries a
  // flickering lantern: a soft ambient halo around them plus a directional
  // cone that tracks their aim, revealed by erasing the darkness with
  // destination-out.
  let fog = null, fctx = null, fogW = 0, fogH = 0, fogDpr = 1;
  let vigKey = '', vigGrad = null;

  function resize(W, H, dpr) {
    fogW = W; fogH = H; fogDpr = dpr;
    if (!fog) {
      fog = document.createElement('canvas');
      fctx = fog.getContext('2d');
    }
    fog.width = Math.max(1, Math.round(W * dpr));
    fog.height = Math.max(1, Math.round(H * dpr));
    vigKey = '';
    vigGrad = null;
  }

  function drawFog(ctx, W, H, dpr, hx, hy, angle, time, lights, darkness) {
    if (!fctx || fogW !== W || fogH !== H || fogDpr !== dpr) resize(W, H, dpr);
    fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fctx.clearRect(0, 0, W, H);
    // Soft dusk haze so the painted forest stays readable in lantern light.
    // Dungeon interiors pass a deeper darkness so only the raider's lantern
    // and the fires hold back the dark.
    const darkA = (typeof darkness === 'number') ? darkness : 0.44;
    fctx.fillStyle = 'rgba(10, 7, 4, ' + darkA.toFixed(3) + ')';
    fctx.fillRect(0, 0, W, H);
    fctx.globalCompositeOperation = 'destination-out';

    const minDim = Math.min(W, H);
    // Ambient lantern halo around the raider: a broad soft pool of light.
    const r = U.clamp(minDim * 0.82, 300, 560);
    const g = fctx.createRadialGradient(hx, hy, 0, hx, hy, r);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.46, 'rgba(0,0,0,0.92)');
    g.addColorStop(0.78, 'rgba(0,0,0,0.4)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    fctx.fillStyle = g;
    fctx.beginPath();
    fctx.arc(hx, hy, r, 0, TAU);
    fctx.fill();

    // Directional lantern cone. A torch-like flicker keeps the light alive.
    // Three nested wedges give the beam soft feathered edges.
    const coneLen = U.clamp(minDim * 1.12, 340, 760);
    const flick = 0.92 + 0.06 * Math.sin(time * 9.1) * Math.sin(time * 3.7) + 0.05 * Math.sin(time * 17.3 + 0.7);
    const half = 0.34 + 0.015 * Math.sin(time * 2.3);
    fctx.save();
    fctx.translate(hx, hy);
    fctx.rotate(angle);
    function wedge(halfAng, len, a0, a1, a2) {
      const grad = fctx.createRadialGradient(0, 0, 8, 0, 0, len);
      grad.addColorStop(0, 'rgba(0,0,0,' + a0.toFixed(3) + ')');
      grad.addColorStop(0.55, 'rgba(0,0,0,' + a1.toFixed(3) + ')');
      grad.addColorStop(1, 'rgba(0,0,0,' + a2.toFixed(3) + ')');
      fctx.fillStyle = grad;
      fctx.beginPath();
      fctx.moveTo(0, 0);
      fctx.arc(0, 0, len, -halfAng, halfAng);
      fctx.closePath();
      fctx.fill();
    }
    wedge(half * 1.38, coneLen * 0.96, 0.24 * flick, 0.13 * flick, 0);
    wedge(half, coneLen, 0.56 * flick, 0.32 * flick, 0);
    wedge(half * 0.68, coneLen * 1.02, 0.80 * flick, 0.56 * flick, 0.06 * flick);
    fctx.restore();

    // Glowing spell lights punch soft holes in the haze so fireballs and
    // their impacts stay vivid even when they fly beyond the lantern cone.
    if (lights && lights.length) {
      for (let i = 0; i < lights.length; i += 3) {
        const lx = lights[i], ly = lights[i + 1], lr = lights[i + 2];
        if (lr <= 0) continue;
        const lg = fctx.createRadialGradient(lx, ly, 0, lx, ly, lr);
        lg.addColorStop(0, 'rgba(0,0,0,0.86)');
        lg.addColorStop(0.5, 'rgba(0,0,0,0.58)');
        lg.addColorStop(1, 'rgba(0,0,0,0)');
        fctx.fillStyle = lg;
        fctx.beginPath();
        fctx.arc(lx, ly, lr, 0, TAU);
        fctx.fill();
      }
    }

    fctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(fog, 0, 0, W, H);
  }

  function drawVignette(ctx, W, H) {
    const key = W + 'x' + H;
    if (key !== vigKey || !vigGrad) {
      vigKey = key;
      // Gentle edge framing only: the 3D WebGL scene underneath must stay
      // bright and saturated, so keep the corners barely dimmed.
      vigGrad = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.84);
      vigGrad.addColorStop(0, 'rgba(0,0,0,0)');
      vigGrad.addColorStop(0.74, 'rgba(28,34,22,0.02)');
      vigGrad.addColorStop(1, 'rgba(24,30,18,0.09)');
    }
    ctx.fillStyle = vigGrad;
    ctx.fillRect(0, 0, W, H);
  }

  // ---------- atmosphere (screen space): bright warm sunlit haze — a soft
  // golden sun wash from the upper right, pale drifting mist banks, golden
  // pollen/dust motes and a subtle grass-green ambient halo around the raider.
  // Deterministic and allocation-light.
  function drawAtmosphere(ctx, W, H, hx, hy, angle, time) {
    const minDim = Math.min(W, H);
    const flick = 0.94 + 0.06 * Math.sin(time * 8.3) * Math.sin(time * 3.1);

    // Warm golden sun wash from the upper right. Kept subtle (low additive
    // alpha) so it lends sunlit warmth without bleaching the 3D palette.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const sunX = W * 0.84, sunY = H * 0.06;
    const sunR = Math.max(W, H) * 0.9;
    const sg = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR);
    sg.addColorStop(0, 'rgba(255,238,178,' + (0.075 * flick).toFixed(3) + ')');
    sg.addColorStop(0.36, 'rgba(255,222,140,' + (0.032 * flick).toFixed(3) + ')');
    sg.addColorStop(1, 'rgba(255,210,120,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, W, H);

    // Soft golden light shaft in the facing direction.
    const coneLen = U.clamp(minDim * 1.15, 360, 820);
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(angle);
    const cg = ctx.createRadialGradient(0, 0, 6, 0, 0, coneLen);
    cg.addColorStop(0, 'rgba(255,232,170,' + (0.05 * flick).toFixed(3) + ')');
    cg.addColorStop(0.45, 'rgba(255,206,118,' + (0.024 * flick).toFixed(3) + ')');
    cg.addColorStop(1, 'rgba(255,190,90,0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, coneLen, -0.34, 0.34);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Grass-green ambient bounce halo around the raider.
    const haloR = 120;
    const hg = ctx.createRadialGradient(hx, hy, 4, hx, hy, haloR);
    hg.addColorStop(0, 'rgba(214,244,160,' + (0.045 * flick).toFixed(3) + ')');
    hg.addColorStop(0.5, 'rgba(150,210,110,0.022)');
    hg.addColorStop(1, 'rgba(110,170,80,0)');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(hx, hy, haloR, 0, TAU); ctx.fill();
    ctx.restore();

    // Very light drifting sunlit haze banks (barely tinted, no chalky wash).
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const bx = W * (0.22 + 0.28 * i) + Math.sin(time * (0.08 + i * 0.03) + i * 2.1) * W * 0.14;
      const by = H * (0.3 + 0.2 * i) + Math.cos(time * (0.06 + i * 0.02) + i) * H * 0.12;
      const rr = Math.max(W, H) * (0.36 + 0.05 * i);
      const fg = ctx.createRadialGradient(bx, by, 0, bx, by, rr);
      fg.addColorStop(0, 'rgba(250,248,230,0.026)');
      fg.addColorStop(0.55, 'rgba(236,242,230,0.015)');
      fg.addColorStop(1, 'rgba(226,238,228,0)');
      ctx.fillStyle = fg;
      ctx.beginPath(); ctx.arc(bx, by, rr, 0, TAU); ctx.fill();
    }
    ctx.restore();

    // Golden dust motes and pale pollen drifting in the sunlight.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const motes = 20;
    for (let i = 0; i < motes; i++) {
      const seedX = (i * 137.508 + (i * i) * 7.3 + 0.37) % 1;
      const seedY = (i * 91.71 + (i * i) * 3.1 + 0.51) % 1;
      const sp = 5 + ((i * 29) % 7) * 1.7;
      const x = ((seedX * W + Math.sin(time * 0.5 + i * 1.9) * 24 + time * 6) % W + W) % W;
      const y = ((seedY * H - time * sp) % H + H) % H;
      const tw = 0.16 + 0.16 * Math.sin(time * (1.6 + (i % 5) * 0.4) + i * 2.1);
      const sz = 1.0 + ((i * 13) % 5) * 0.36;
      ctx.fillStyle = (i % 3 === 0) ? 'rgba(255,240,190,1)' : 'rgba(255,220,150,1)';
      ctx.globalAlpha = Math.max(0, tw);
      ctx.beginPath();
      ctx.arc(x, y, sz, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  // ---------- hit-stop ----------
  // A brief freeze-frame on kills and heavy hits that sells impact without
  // stalling the render loop (visuals keep animating while gameplay pauses).
  let hitStopT = 0;
  function hitStop(seconds) {
    hitStopT = Math.max(hitStopT, seconds);
  }
  function hitStopTick(dt) {
    if (hitStopT <= 0) return false;
    hitStopT = Math.max(0, hitStopT - dt);
    return true;
  }
  function hitStopActive() { return hitStopT > 0; }
  function resetHitStop() { hitStopT = 0; }

  // ---------- particles (fixed pool, no per-frame allocation) ----------
  // kinds: 0 dust mote, 1 ember/arcane mote, 2 spark streak, 3 dark mist,
  //        4 spell flash, 5 blood, 6 rune shockwave ring, 7 stone/iron chip,
  //        8 glint star
  const MAXP = 440;
  const parts = [];
  for (let i = 0; i < MAXP; i++) {
    parts.push({ active: false, kind: 0, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 2, alpha: 1, rot: 0, col: 0, spin: 0, tint: '#ffb066' });
  }
  let pcur = 0;

  // Pooled fx-levelup art strips (golden rune column bursting at the feet).
  const MAXLU = 3;
  const lvlUps = [];
  for (let i = 0; i < MAXLU; i++) lvlUps.push({ active: false, x: 0, y: 0, t: 0, dur: 0.78 });
  let luCur = 0;

  function spawnPart(kind, x, y, vx, vy, life, size, alpha, col, spin) {
    for (let k = 0; k < MAXP; k++) {
      pcur = (pcur + 1) % MAXP;
      const p = parts[pcur];
      if (p.active) continue;
      p.active = true;
      p.kind = kind;
      p.x = x; p.y = y; p.vx = vx; p.vy = vy;
      p.life = life; p.maxLife = life;
      p.size = size; p.alpha = alpha;
      p.rot = Math.random() * TAU;
      p.col = col || 0;
      p.spin = spin || 0;
      p.tint = null;
      return p;
    }
    return null;
  }

  function resetParticles() {
    for (let i = 0; i < MAXP; i++) parts[i].active = false;
    for (let i = 0; i < MAXF; i++) floats[i].active = false;
    for (let i = 0; i < MAXLU; i++) lvlUps[i].active = false;
    hitT = 0;
    hitKill = false;
    hitStopT = 0;
  }

  // Maps optional caller colors onto the ember/arcane palette: warm gold,
  // ember orange, violet arcane or cyan arcane.
  function sparkCol(color) {
    if (color === '#ffb066') return 1;
    if (color === '#4da3ff' || color === '#c07bff') return 2;
    if (color === '#5fe0a0' || color === '#8fe4ff') return 3;
    return 0;
  }

  function spawnSparks(x, y, n, color) {
    const col = sparkCol(color);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = 90 + Math.random() * 260;
      spawnPart(2, x, y, Math.cos(a) * sp, Math.sin(a) * sp,
        0.16 + Math.random() * 0.22, 1.4 + Math.random() * 1.4, 1, col);
    }
  }

  // Directional spark fan for impacts.
  function spawnSparkFan(x, y, ang, n, color, spread) {
    const sp0 = spread || 0.9;
    const col = sparkCol(color);
    for (let i = 0; i < n; i++) {
      const a = ang + (Math.random() - 0.5) * sp0;
      const sp = 70 + Math.random() * 220;
      spawnPart(2, x, y, Math.cos(a) * sp, Math.sin(a) * sp,
        0.13 + Math.random() * 0.2, 1.3 + Math.random() * 1.3, 1, col);
    }
  }

  // Small tumbling chunks: stone chips from struck cover, dark iron shards
  // from armored foes.
  function spawnDebris(x, y, n, ang, col) {
    for (let i = 0; i < n; i++) {
      const a = ang + (Math.random() - 0.5) * 1.9;
      const sp = 60 + Math.random() * 190;
      spawnPart(7, x, y, Math.cos(a) * sp, Math.sin(a) * sp,
        0.32 + Math.random() * 0.38, 1.6 + Math.random() * 2.2, 1, col || 0, (Math.random() - 0.5) * 16);
    }
  }

  // Twinkling loot glint (4-point star) on containers with rare finds.
  function spawnGlint(x, y, color) {
    const p = spawnPart(8, x, y, (Math.random() - 0.5) * 10, -18 - Math.random() * 20,
      0.55 + Math.random() * 0.5, 3 + Math.random() * 2.4, 1, 0);
    if (p) p.tint = color;
    return p;
  }

  // Spell bolt striking stone cover.
  function spawnWallImpact(x, y, ang) {
    spawnSparkFan(x, y, ang + Math.PI, 3 + Math.floor(Math.random() * 3), '#ffd9a0', 1.2);
    spawnDebris(x, y, 2 + Math.floor(Math.random() * 2), ang + Math.PI, 1);
    spawnPart(0, x, y, Math.cos(ang + Math.PI) * 30, Math.sin(ang + Math.PI) * 30 - 8, 0.5, 5, 0.4);
    if (Math.random() < 0.55) spawnSmoke(x, y, ang + Math.PI, 24);
    if (Math.random() < 0.4) RS.Audio.impact();
  }

  // Spell striking an armored foe: ember sparks, an arcane fleck and dark shards.
  function spawnMetalImpact(x, y, ang) {
    spawnSparkFan(x, y, ang + Math.PI, 3, '#ffd28a', 1.6);
    spawnSparkFan(x, y, ang + Math.PI, 1, '#c07bff', 0.8);
    spawnDebris(x, y, 2, ang + Math.PI, 0);
  }

  // Dark mystical mist puff.
  function spawnSmoke(x, y, ang, spd) {
    const a = ang + (Math.random() - 0.5) * 0.8;
    spawnPart(3, x, y, Math.cos(a) * spd * (0.5 + Math.random() * 0.6), Math.sin(a) * spd * (0.5 + Math.random() * 0.6),
      0.7 + Math.random() * 0.7, 7 + Math.random() * 7, 0.34);
  }

  // Spell cast flash at the caster's focus point. `energy` is optional:
  // 2 or 3 shifts the flash and sparks toward violet/cyan arcane hues.
  function spawnCastFlash(x, y, ang, scale, energy) {
    const s = scale || 1;
    const e = energy || 0;
    const arcane = e >= 2;
    const flashCol = e >= 3 ? 3 : (arcane ? 2 : 0);
    const streakCol = e >= 3 ? 3 : (arcane ? 2 : 1);
    spawnPart(4, x, y, Math.cos(ang) * 30 * s, Math.sin(ang) * 30 * s, 0.07, 13 * s, 0.95, flashCol);
    for (let i = 0; i < 2; i++) {
      const a = ang + (Math.random() - 0.5) * 0.7;
      const sp = 60 + Math.random() * 140;
      spawnPart(2, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.12 + Math.random() * 0.1, 1.2, 1, streakCol);
    }
    spawnPart(3, x + Math.cos(ang) * 6, y + Math.sin(ang) * 6, Math.cos(ang) * 40, Math.sin(ang) * 40, 0.45, 4.5, 0.22);
    if (arcane) {
      // Extra arcane flecks for heavy spells.
      for (let i = 0; i < 3; i++) {
        const a = ang + (Math.random() - 0.5) * 0.9;
        const sp = 80 + Math.random() * 170;
        spawnPart(1, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.18 + Math.random() * 0.2, 1.5 + Math.random() * 1.8, 0.9, flashCol);
      }
    }
  }

  // Ember blast: gold-orange flash, embers, dark mist and stone chips.
  function spawnExplosion(x, y, radius, big) {
    spawnPart(4, x, y, 0, 0, big ? 0.22 : 0.15, radius * (big ? 1.25 : 1.05), 0.95, 0);
    spawnPart(4, x, y, 0, 0, big ? 0.34 : 0.24, radius * 0.7, 0.8, 0);
    const n = big ? 16 : 8;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = (big ? 120 : 70) + Math.random() * (big ? 260 : 170);
      spawnPart(1, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.35 + Math.random() * 0.5, 2 + Math.random() * 2.5, 0.95);
    }
    const smokeN = big ? 9 : 4;
    for (let i = 0; i < smokeN; i++) {
      const a = Math.random() * TAU;
      const d = Math.random() * radius * 0.5;
      spawnPart(3, x + Math.cos(a) * d, y + Math.sin(a) * d, Math.cos(a) * 40, Math.sin(a) * 40 - 10,
        0.7 + Math.random() * 0.8, (big ? 10 : 6) + Math.random() * 8, 0.4);
    }
    // Stone chips thrown outward on a big blast.
    if (big) {
      const dn = 8;
      for (let i = 0; i < dn; i++) {
        const a = Math.random() * TAU;
        const sp = 130 + Math.random() * 240;
        spawnPart(7, x + Math.cos(a) * radius * 0.25, y + Math.sin(a) * radius * 0.25,
          Math.cos(a) * sp, Math.sin(a) * sp, 0.55 + Math.random() * 0.5, 2 + Math.random() * 2.6, 1, 0,
          (Math.random() - 0.5) * 18);
      }
    }
  }

  // Arcane rune ring expanding from an impact.
  function spawnShockwave(x, y, radius) {
    spawnPart(6, x, y, 0, 0, 0.38, radius, 0.9);
  }

  // Deep crimson blood spray.
  function spawnBlood(x, y, ang, n) {
    for (let i = 0; i < n; i++) {
      const a = ang + (Math.random() - 0.5) * 1.5;
      const sp = 50 + Math.random() * 170;
      spawnPart(5, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.22 + Math.random() * 0.25, 1.6 + Math.random() * 2.2, 0.9);
    }
  }

  // ---------- floating combat text ----------
  const MAXF = 28;
  const floats = [];
  // Screen-space rects of floats drawn on the last frame, so DOM overlays
  // (XP popups) can stay clear of live combat text.
  const floatRects = [];
  for (let i = 0; i < MAXF; i++) {
    floats.push({ active: false, text: '', x: 0, y: 0, dx: 0, vy: 0, life: 0, maxLife: 1, color: '#fff', size: 13 });
  }
  let fcur = 0;

  function spawnFloat(text, x, y, color, size) {
    for (let k = 0; k < MAXF; k++) {
      fcur = (fcur + 1) % MAXF;
      const f = floats[fcur];
      if (f.active) continue;
      f.active = true;
      f.text = text;
      // Stagger nearby floats so combat/XP/streak text doesn't pile up on one
      // spot or on ground loot labels. Placement is solved in projected screen
      // pixels: candidate slots step up/down by a line and fan out sideways.
      let fy = y;
      let fdx = 0;
      const S3 = RS.Scene3D;
      const useScreen = !!(S3 && S3.ready && S3.screenAt);
      const proj = function (wx, wy) {
        if (!useScreen) return { x: wx, y: wy, ok: true };
        const q = S3.screenAt(wx, wy, 90);
        return q && q.ok ? { x: q.x, y: q.y, ok: true } : { x: 0, y: 0, ok: false };
      };
      const halfW = function (txt, size) { return (String(txt || '').length * (size || 13) * 0.66) / 2 + 4; };
      const myHalf = halfW(text, size);
      const lineH = Math.max(17, (size || 13) * 1.25 + 3);
      const base = proj(x, y);
      // screen px per world unit along ground y (for converting screen steps)
      let pxPerWorld = 1;
      if (useScreen && base.ok) {
        const up = proj(x, y - 16);
        if (up.ok) pxPerWorld = Math.max(0.05, Math.abs(base.y - up.y) / 16);
      }
      const clear = function (sx, sy) {
        const myTop = sy - lineH / 2, myBot = sy + lineH / 2;
        for (let j = 0; j < MAXF; j++) {
          const o = floats[j];
          if (o === f || !o.active) continue;
          const op = proj(o.x, o.y);
          if (!op.ok) continue;
          const ox = op.x + (o.dx || 0);
          const oy = op.y - (1 - o.life / o.maxLife) * 10;
          if (Math.abs(ox - sx) < myHalf + halfW(o.text, o.size) && Math.abs(oy - sy) < (lineH + Math.max(17, (o.size || 13) * 1.25 + 3)) / 2) return false;
        }
        // Floats draw above loot labels, so labels don't push floats around.
        return true;
      };
      if (base.ok && !clear(base.x, base.y)) {
        const lanes = [0, -1, 1];
        const rows = [0, -1, -2, -3, -4, -5, 1, 2, 3];
        let best = null, bestScore = Infinity;
        for (let ri = 0; ri < rows.length; ri++) {
          for (let li = 0; li < lanes.length; li++) {
            if (!rows[ri] && !lanes[li]) continue;
            const sx = base.x + lanes[li] * (myHalf * 0.9 + 14);
            const sy = base.y + rows[ri] * lineH;
            if (sx < 40 || sx > ((S3 && S3._w) || 1280) - 40) continue;
            if (!clear(sx, sy)) continue;
            const score = Math.abs(rows[ri]) * 1.0 + Math.abs(lanes[li]) * 3.0 + (rows[ri] > 0 ? 0.5 : 0);
            if (score < bestScore) { bestScore = score; best = { sx: sx, sy: sy, row: rows[ri] }; }
          }
          if (best && ri >= 2) break;
        }
        if (best) {
          fdx = best.sx - base.x;
          // Negative rows are higher on screen; smaller ground-y projects higher.
          fy = useScreen ? y + (best.row * lineH) / pxPerWorld : y + best.row * lineH;
        }
      }
      f.dx = fdx;
      f.x = x; f.y = fy;
      f.vy = -42;
      f.life = 0.7; f.maxLife = 0.7;
      f.color = color || '#fff';
      f.size = size || 13;
      return f;
    }
    return null;
  }

  function drawFloats(ctx, zoom, combat) {
    const z = zoom || 1;
    const cs = 1 / z;
    const s3d = !!(RS.Scene3D && RS.Scene3D.ready);
    const W = (RS.Scene3D && RS.Scene3D._w) || window.innerWidth || 1280;
    const H = (RS.Scene3D && RS.Scene3D._h) || window.innerHeight || 800;
    ctx.save();
    floatRects.length = 0;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Per-frame screen positions, then separate any floats that drifted onto
    // each other (they rise at slightly different rates / sizes).
    const fsx = [], fsy = [], fhw = [], fhh = [], ford = [];
    if (s3d) {
      for (let i = 0; i < MAXF; i++) {
        const f = floats[i];
        fsx[i] = 0; fsy[i] = 0; fhw[i] = 0; fhh[i] = 0;
        if (!f.active) continue;
        const sp = RS.Scene3D.screenAt(f.x, f.y, 90);
        if (!sp.ok) continue;
        const frac = f.life / f.maxLife;
        const size = f.size * (1 + (1 - frac) * 0.25);
        fsx[i] = sp.x + (f.dx || 0);
        fsy[i] = sp.y - (1 - frac) * 10;
        ctx.font = '800 ' + Math.round(size) + 'px ui-monospace, Menlo, Consolas, monospace';
        fhw[i] = ctx.measureText(String(f.text || '')).width / 2 + 4;
        fhh[i] = size * 0.62 + 2;
        ford.push(i);
      }
      // Keep floats below the top HUD band (timer / stance / whisper) and
      // below top discovery / region banners and progression toasts so combat
      // text never hides behind them.
      let topMin = 84;
      const hintEl = document.getElementById('hint');
      let hintRect = null;
      if (hintEl && !hintEl.classList.contains('hidden')) {
        const hr = hintEl.getBoundingClientRect();
        if (hr.width > 0 && hr.height > 0) {
          hintRect = { l: hr.left, t: hr.top, r: hr.right, b: hr.bottom };
          if (hr.top < H * 0.5) topMin = Math.max(topMin, hr.bottom + 4);
        }
      }
      const toastBox = document.getElementById('rs-prog-toasts');
      if (toastBox && toastBox.children && toastBox.children.length) {
        const tr = toastBox.getBoundingClientRect();
        if (tr.height > 0 && tr.top < H * 0.5) topMin = Math.max(topMin, tr.bottom + 4);
      }
      for (let a = 0; a < ford.length; a++) if (fsy[ford[a]] < topMin) fsy[ford[a]] = topMin;
      ford.sort(function (a, b) { return fsy[a] - fsy[b]; });
      // Floats must stay readable over ground loot labels: if a float lands on
      // a label, move it just above (or below) that label, then re-separate.
      const lrs = (RS.LootVis && RS.LootVis.getLootLabelRects) ? RS.LootVis.getLootLabelRects() : null;
      const hitsLabel = function (i) {
        for (let k = 0; k < lrs.length; k++) {
          const rc = lrs[k];
          if (fsx[i] + fhw[i] > rc.l - 2 && fsx[i] - fhw[i] < rc.r + 2 && fsy[i] + fhh[i] > rc.t - 2 && fsy[i] - fhh[i] < rc.b + 2) return rc;
        }
        return null;
      };
      // HUD panels and banners sit in DOM above the canvas; slide floats clear
      // of them so kill callouts, loot announcements and damage numbers never
      // clip at the minimap/timer/touch controls or hide behind a panel.
      const insets = (RS.UI && RS.UI.safeInsets) || { t: 0, r: 0, b: 0, l: 0 };
      const hudRects = [];
      if (RS.UI && RS.UI.collectObstacles) {
        const obsN = RS.UI.collectObstacles(W, H);
        const obs = RS.UI.obstacles || [];
        for (let k = 0; k < obsN; k++) hudRects.push(obs[k]);
      }
      if (toastBox && toastBox.children) {
        for (let k = 0; k < toastBox.children.length; k++) {
          const ch = toastBox.children[k];
          if (!ch || ch.classList.contains('out')) continue;
          const cr = ch.getBoundingClientRect();
          if (cr.width > 0 && cr.height > 0) hudRects.push({ l: cr.left, t: cr.top, r: cr.right, b: cr.bottom });
        }
      }
      // Active hitsplats are combat damage numbers too: keep float callouts
      // off them so the two feedback layers never stack on each other.
      if (combat && combat.getSplatRects) {
        const srs = combat.getSplatRects();
        for (let k = 0; k < srs.length; k++) hudRects.push(srs[k]);
      }
      if (hintRect) hudRects.push(hintRect);
      if (RS.Skills && RS.Skills.getPopupRects) {
        const prs = RS.Skills.getPopupRects();
        for (let k = 0; k < prs.length; k++) hudRects.push(prs[k]);
      }
      const hitsHud = function (i) {
        for (let k = 0; k < hudRects.length; k++) {
          const rc = hudRects[k];
          if (fsx[i] + fhw[i] > rc.l - 2 && fsx[i] - fhw[i] < rc.r + 2 && fsy[i] + fhh[i] > rc.t - 2 && fsy[i] - fhh[i] < rc.b + 2) return rc;
        }
        return null;
      };
      const hitsFloat = function (i) {
        for (let k = 0; k < MAXF; k++) {
          if (k === i || !floats[k].active) continue;
          if (fsx[k] === 0 && fsy[k] === 0) continue;
          if (Math.abs(fsx[i] - fsx[k]) < fhw[i] + fhw[k] && Math.abs(fsy[i] - fsy[k]) < fhh[i] + fhh[k]) return true;
        }
        return false;
      };
      const avoidHud = function () {
        if (!hudRects.length && !lrs) return;
        for (let a = 0; a < ford.length; a++) {
          const i = ford[a];
          if (!hitsHud(i) && !hitsFloat(i) && !hitsLabel(i)) continue;
          const ox = fsx[i], oy = fsy[i];
          const minX = insets.l + fhw[i] + 4;
          const maxX = Math.max(minX, W - insets.r - fhw[i] - 4);
          const minY = Math.max(topMin, insets.t + 8) + fhh[i] + 2;
          const maxY = Math.max(minY, H - insets.b - fhh[i] - 4);
          const stepY = fhh[i] * 2 + 4;
          const stepX = fhw[i] * 2 + 12;
          const cands = [];
          const add = function (x, y) {
            x = U.clamp(x, minX, maxX);
            y = U.clamp(y, minY, maxY);
            cands.push({ x: x, y: y, d: Math.abs(x - ox) + Math.abs(y - oy) });
          };
          // Try nearby slots first (above/below, then sideways), then diagonals.
          for (let ry = 1; ry <= 8; ry++) {
            add(ox, oy - ry * stepY);
            add(ox, oy + ry * stepY);
          }
          for (let cx = 1; cx <= 4; cx++) {
            add(ox - cx * stepX, oy);
            add(ox + cx * stepX, oy);
          }
          for (let ry = 1; ry <= 4; ry++) {
            for (let cx = 1; cx <= 3; cx++) {
              add(ox - cx * stepX, oy - ry * stepY);
              add(ox + cx * stepX, oy - ry * stepY);
              add(ox - cx * stepX, oy + ry * stepY);
              add(ox + cx * stepX, oy + ry * stepY);
            }
          }
          cands.sort(function (u, v) { return u.d - v.d; });
          let placed = false;
          for (let c = 0; c < cands.length && !placed; c++) {
            fsx[i] = cands[c].x; fsy[i] = cands[c].y;
            if (!hitsHud(i) && !hitsFloat(i) && !hitsLabel(i)) placed = true;
          }
          if (!placed) {
            // Last resort: scan rows top-to-bottom, columns left-to-right.
            for (let y = minY; y <= maxY && !placed; y += stepY) {
              for (let x = minX; x <= maxX && !placed; x += stepX) {
                fsx[i] = x; fsy[i] = y;
                if (!hitsHud(i) && !hitsFloat(i) && !hitsLabel(i)) placed = true;
              }
            }
          }
          if (!placed) {
            fsx[i] = U.clamp(ox, minX, maxX);
            fsy[i] = U.clamp(oy, minY, maxY);
          }
        }
      };
      const avoidLabels = function () {
        if (!lrs || !lrs.length) return;
        for (let a = 0; a < ford.length; a++) {
          const i = ford[a];
          let rc = hitsLabel(i), guard = 0;
          if (!rc) continue;
          // Prefer sliding sideways out of the loot-label column.
          const x0 = fsx[i];
          let right = x0, left = x0;
          for (let g = 0; g < 6 && hitsLabel(i); g++) {
            // extend to the right edge of the blocking label
            let rr = -Infinity, ll = Infinity;
            for (let k = 0; k < lrs.length; k++) {
              const q = lrs[k];
              if (fsy[i] + fhh[i] > q.t - 2 && fsy[i] - fhh[i] < q.b + 2) { rr = Math.max(rr, q.r); ll = Math.min(ll, q.l); }
            }
            if (rr === -Infinity) break;
            right = rr + fhw[i] + 6; left = ll - fhw[i] - 6;
            break;
          }
          const okR = right + fhw[i] < W - 30, okL = left - fhw[i] > 30;
          const cands = [];
          if (okR) cands.push(right);
          if (okL) cands.push(left);
          cands.sort(function (u, v) { return Math.abs(u - x0) - Math.abs(v - x0); });
          let placed = false;
          for (let c = 0; c < cands.length && !placed; c++) {
            fsx[i] = cands[c];
            if (!hitsLabel(i)) placed = true;
          }
          if (!placed) {
            fsx[i] = x0;
            while ((rc = hitsLabel(i)) && guard++ < 8) {
              const above = rc.t - fhh[i] - 3;
              fsy[i] = above >= topMin ? above : rc.b + fhh[i] + 3;
            }
          }
        }
      };
      avoidLabels();
      avoidHud();
      for (let pass = 0; pass < 4; pass++) {
        avoidLabels();
        avoidHud();
        for (let a = 1; a < ford.length; a++) {
          const i = ford[a];
          for (let b = 0; b < a; b++) {
            const j = ford[b];
            if (Math.abs(fsx[i] - fsx[j]) < fhw[i] + fhw[j] && Math.abs(fsy[i] - fsy[j]) < fhh[i] + fhh[j]) {
              fsy[i] = fsy[j] + fhh[i] + fhh[j] + 1;
            }
          }
        }
      }
      avoidLabels();
      avoidHud();
    }
    for (let i = 0; i < MAXF; i++) {
      const f = floats[i];
      if (!f.active) continue;
      const frac = f.life / f.maxLife;
      const alpha = Math.min(1, frac * 2.2);
      const scale = 1 + (1 - frac) * 0.25;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '800 ' + Math.round(f.size * scale) + 'px ui-monospace, Menlo, Consolas, monospace';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(8,5,18,0.86)';
      if (s3d) {
        // Project the float's world position above the terrain to screen px.
        const sp = RS.Scene3D.screenAt(f.x, f.y, 90);
        if (!sp.ok) { ctx.restore(); continue; }
        const sx = fsx[i];
        const sy = fsy[i];
        if (sx < 30 || sx > W - 30 || sy < 30 || sy > H - 20) { ctx.restore(); continue; }
        const hw = fhw[i] || (String(f.text || '').length * f.size * 0.66) / 2 + 4;
        const hh = fhh[i] || (f.size * 0.62 + 2);
        floatRects.push({ l: sx - hw, t: sy - hh, r: sx + hw, b: sy + hh });
        ctx.strokeText(f.text, sx, sy);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, sx, sy);
      } else {
        ctx.translate(f.x, f.y);
        ctx.scale(cs, cs);       // floats stay a fixed readable screen size
        ctx.strokeText(f.text, f.dx || 0, 0);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.dx || 0, 0);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // ---------- hit marker ----------
  let hitT = 0, hitKill = false;
  function registerHit(kill) {
    hitT = kill ? 0.34 : 0.18;
    hitKill = !!kill;
  }

  function spawnDust(x, y, dirX, dirY) {
    spawnPart(0, x, y,
      -dirX * 16 + (Math.random() - 0.5) * 22,
      -dirY * 16 + (Math.random() - 0.5) * 22 - 5,
      0.45 + Math.random() * 0.45,
      3 + Math.random() * 3.5,
      0.3);
  }

  function burstEmbers(x, y, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const d = Math.random() * 30;
      spawnPart(1, x + Math.cos(a) * d, y + Math.sin(a) * d,
        Math.cos(a) * (16 + Math.random() * 30),
        Math.sin(a) * (16 + Math.random() * 30) - 12,
        0.8 + Math.random() * 1.0,
        1.5 + Math.random() * 2.0,
        0.9);
    }
  }

  // Golden celebratory burst around the raider on level-up.
  function spawnLevelUpBurst(x, y) {
    for (let i = 0; i < MAXLU; i++) {
      luCur = (luCur + 1) % MAXLU;
      const lu = lvlUps[luCur];
      if (lu.active) continue;
      lu.active = true; lu.x = x; lu.y = y + 4; lu.t = 0;
      break;
    }
    spawnShockwave(x, y, 96);
    // 3D golden level-up burst + celebratory flash light.
    if (RS.Scene3D && RS.Scene3D.ready && typeof RS.Scene3D.spawnFx === 'function') {
      RS.Scene3D.spawnFx(x, y, {
        color: '#ffe08a', count: 34, speed: 300, spread: 32, height: 20, up: 130,
        flashColor: '#ffd166', flashIntensity: 2.4, flashDist: 950, flashLife: 0.5, flashHeight: 70
      });
    }
    spawnPart(6, x, y, 0, 0, 0.62, 150, 0.55);
    spawnPart(4, x, y, 0, 0, 0.28, 70, 0.85, 0);
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * TAU;
      const sp = 90 + Math.random() * 230;
      spawnPart(1, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.5 + Math.random() * 0.55, 2 + Math.random() * 2.4, 0.95);
    }
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * TAU;
      const sp = 160 + Math.random() * 200;
      spawnPart(2, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.25 + Math.random() * 0.35, 1.6 + Math.random() * 1.6, 1, 0);
    }
    // Rising golden glint stars crown the burst.
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * TAU;
      const d = 12 + Math.random() * 42;
      const p = spawnPart(8, x + Math.cos(a) * d, y + Math.sin(a) * d,
        Math.cos(a) * 30, -40 - Math.random() * 70, 0.7 + Math.random() * 0.5, 2.6 + Math.random() * 2.2, 1, 0);
      if (p) p.tint = '#ffd88a';
    }
  }

  function updateParticles(dt, raid, time) {
    for (let i = 0; i < MAXP; i++) {
      const p = parts[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { p.active = false; continue; }
      if (p.kind === 6) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 1) {
        p.vy -= 7 * dt;
        p.vx += Math.sin(time * 3.1 + p.rot) * 14 * dt;
        p.vx *= (1 - 0.5 * dt);
      } else if (p.kind === 2) {
        p.vx *= (1 - 2.8 * dt);
        p.vy *= (1 - 2.8 * dt);
      } else if (p.kind === 3) {
        p.vx *= (1 - 1.7 * dt);
        p.vy *= (1 - 1.7 * dt);
        p.vy -= 14 * dt;
      } else if (p.kind === 5) {
        p.vx *= (1 - 4 * dt);
        p.vy *= (1 - 4 * dt);
      } else if (p.kind === 4) {
        p.vx *= (1 - 5 * dt);
        p.vy *= (1 - 5 * dt);
      } else if (p.kind === 7) {
        // Debris chunks: ballistic with a hint of gravity and spin.
        p.vy += 220 * dt;
        p.vx *= (1 - 0.8 * dt);
        p.rot += p.spin * dt;
      } else if (p.kind === 8) {
        // Glint stars float upward and twinkle out.
        p.vx *= (1 - 1.8 * dt);
        p.vy *= (1 - 0.4 * dt);
      } else {
        p.vx *= (1 - 2.2 * dt);
        p.vy *= (1 - 2.2 * dt);
      }
    }
    for (let i = 0; i < MAXF; i++) {
      const f = floats[i];
      if (!f.active) continue;
      f.life -= dt;
      if (f.life <= 0) { f.active = false; continue; }
      f.y += f.vy * dt;
      f.vy *= Math.max(0, 1 - 2.4 * dt);
    }
    for (let i = 0; i < MAXLU; i++) {
      const lu = lvlUps[i];
      if (!lu.active) continue;
      lu.t += dt;
      if (lu.t >= lu.dur) lu.active = false;
    }
    if (hitT > 0) hitT = Math.max(0, hitT - dt);
    if (raid && raid.state === 'active') {
      for (let zi = 0; zi < raid.zones.length; zi++) {
        const z = raid.zones[zi];
        if (z.open === false) {
          // Locked portal: sparse amber motes drifting off the dormant seal.
          if (Math.random() < dt * 0.55) {
            const a = Math.random() * TAU;
            const rr = Math.sqrt(Math.random()) * (z.radius - 20);
            spawnPart(1, z.x + Math.cos(a) * rr, z.y + Math.sin(a) * rr,
              (Math.random() - 0.5) * 8, -10 - Math.random() * 18,
              0.9 + Math.random() * 1.0,
              1.1 + Math.random() * 1.4,
              0.55);
          }
          continue;
        }
        const rate = (z.inside ? 7 : 2.0) + (z.progress > 0 ? 4 : 0);
        if (Math.random() < dt * rate) {
          const a = Math.random() * TAU;
          const rr = Math.sqrt(Math.random()) * (z.radius - 14);
          spawnPart(1, z.x + Math.cos(a) * rr, z.y + Math.sin(a) * rr,
            (Math.random() - 0.5) * 14, -14 - Math.random() * 26,
            1.1 + Math.random() * 1.2,
            1.4 + Math.random() * 1.8,
            0.85);
        }
      }
    }
  }

  // Height above the terrain (world px) at which each particle kind floats in
  // the 3D scene.
  const PARTICLE_H = [8, 30, 30, 20, 40, 30, 3, 26, 40];

  function drawParticles(ctx, time) {
    const A = RS.Assets;
    const s3d = !!(RS.Scene3D && RS.Scene3D.ready);
    const k = s3d ? RS.Scene3D.pixelScale() : 1;
    if (A && A.hasAnim) {
      for (let i = 0; i < MAXLU; i++) {
        const lu = lvlUps[i];
        if (!lu.active || !A.hasAnim('fx-levelup')) continue;
        const fade = Math.max(0, Math.min(1, (lu.dur - lu.t) / 0.24));
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        if (s3d) {
          const sp = RS.Scene3D.screenAt(lu.x, lu.y, 60);
          if (sp.ok) {
            ctx.translate(sp.x, sp.y);
            ctx.scale(k, k);
            ctx.translate(-lu.x, -lu.y);
            A.drawAnim(ctx, 'fx-levelup', lu.x, lu.y, { scale: 0.92, t: lu.t, alpha: fade });
          }
        } else {
          A.drawAnim(ctx, 'fx-levelup', lu.x, lu.y, { scale: 0.92, t: lu.t, alpha: fade });
        }
        ctx.restore();
      }
    }
    for (let i = 0; i < MAXP; i++) {
      const p = parts[i];
      if (!p.active) continue;
      const f = Math.max(0, p.life / p.maxLife);
      if (s3d) {
        const sp = RS.Scene3D.screenAt(p.x, p.y, PARTICLE_H[p.kind] || 0);
        if (!sp.ok) continue;
        const sw = RS.Scene3D._w || window.innerWidth || 1280;
        const sh = RS.Scene3D._h || window.innerHeight || 800;
        if (sp.x < -180 || sp.x > sw + 180 || sp.y < -180 || sp.y > sh + 180) continue;
        ctx.save();
        ctx.translate(sp.x, sp.y);
        ctx.scale(k, k);
        ctx.translate(-p.x, -p.y);
      }
      if (p.kind === 0) {
        // Pale ash/dust mote.
        ctx.fillStyle = 'rgba(196,186,218,' + (p.alpha * f).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.7 + 0.7 * (1 - f)), 0, TAU);
        ctx.fill();
      } else if (p.kind === 1) {
        // Ember (gold/orange) or arcane mote (violet/cyan).
        const fl = 0.62 + 0.38 * Math.sin(time * 13 + p.rot * 7);
        let r, g, b;
        if (p.col === 1) {
          r = 255; g = Math.floor(132 + 62 * fl); b = Math.floor(52 + 42 * fl);
        } else if (p.col === 2) {
          r = Math.floor(152 + 70 * fl); g = Math.floor(124 + 76 * fl); b = 255;
        } else if (p.col === 3) {
          r = Math.floor(128 + 76 * fl); g = Math.floor(200 + 50 * fl); b = 255;
        } else {
          r = 255; g = Math.floor(176 + 56 * fl); b = Math.floor(92 + 54 * fl);
        }
        ctx.fillStyle = 'rgba(' + r + ',' + g + ',' + b + ',' + (p.alpha * Math.min(1, f * 1.7) * fl).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.55 + 0.7 * f), 0, TAU);
        ctx.fill();
      } else if (p.kind === 2) {
        // Streaking ember or arcane spark.
        const sp = Math.hypot(p.vx, p.vy);
        const tx = sp > 1 ? p.x - (p.vx / sp) * (6 + p.size * 3) : p.x;
        const ty = sp > 1 ? p.y - (p.vy / sp) * (6 + p.size * 3) : p.y;
        ctx.strokeStyle = p.col === 1
          ? 'rgba(255,172,88,' + (p.alpha * f).toFixed(3) + ')'
          : p.col === 2
            ? 'rgba(190,160,255,' + (p.alpha * f).toFixed(3) + ')'
            : p.col === 3
              ? 'rgba(150,225,255,' + (p.alpha * f).toFixed(3) + ')'
              : 'rgba(255,230,172,' + (p.alpha * f).toFixed(3) + ')';
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      } else if (p.kind === 3) {
        // Dark mystical mist puff with a faint violet inner haze.
        const r = p.size * (1 + (1 - f) * 1.6);
        const a = p.alpha * f;
        ctx.fillStyle = 'rgba(52,38,84,' + a.toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(105,78,155,' + (a * 0.4).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 0.56, 0, TAU);
        ctx.fill();
      } else if (p.kind === 4) {
        // Spell cast flash: ember-gold with a violet fringe, or violet/cyan for heavy spells.
        const r = p.size * (0.55 + 0.55 * (1 - f));
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        const a = p.alpha * f;
        if (p.col === 3) {
          g.addColorStop(0, 'rgba(240,255,255,' + a.toFixed(3) + ')');
          g.addColorStop(0.34, 'rgba(140,222,255,' + (a * 0.85).toFixed(3) + ')');
          g.addColorStop(0.72, 'rgba(150,150,255,' + (a * 0.4).toFixed(3) + ')');
          g.addColorStop(1, 'rgba(90,90,255,0)');
        } else if (p.col === 2) {
          g.addColorStop(0, 'rgba(245,240,255,' + a.toFixed(3) + ')');
          g.addColorStop(0.34, 'rgba(190,160,255,' + (a * 0.85).toFixed(3) + ')');
          g.addColorStop(0.72, 'rgba(120,210,255,' + (a * 0.4).toFixed(3) + ')');
          g.addColorStop(1, 'rgba(80,140,255,0)');
        } else {
          g.addColorStop(0, 'rgba(255,250,232,' + a.toFixed(3) + ')');
          g.addColorStop(0.34, 'rgba(255,188,100,' + (a * 0.85).toFixed(3) + ')');
          g.addColorStop(0.7, 'rgba(200,130,255,' + (a * 0.36).toFixed(3) + ')');
          g.addColorStop(1, 'rgba(130,80,255,0)');
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TAU);
        ctx.fill();
      } else if (p.kind === 5) {
        ctx.fillStyle = 'rgba(158,20,38,' + (p.alpha * Math.min(1, f * 1.6)).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.6 + 0.5 * f), 0, TAU);
        ctx.fill();
      } else if (p.kind === 6) {
        // Arcane rune ring: ember outer ring, violet-cyan inner ring and rune ticks.
        const r = p.size * (0.3 + 0.7 * (1 - f));
        const a = p.alpha * f * f;
        ctx.strokeStyle = 'rgba(255,198,132,' + a.toFixed(3) + ')';
        ctx.lineWidth = 2 + 7 * f;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(170,195,255,' + (a * 0.85).toFixed(3) + ')';
        ctx.lineWidth = 1 + 2 * f;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 0.86, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(215,195,255,' + (a * 0.7).toFixed(3) + ')';
        ctx.lineWidth = Math.max(1, 1 + f);
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const ang = p.rot + k * TAU / 8;
          const c = Math.cos(ang), s = Math.sin(ang);
          ctx.moveTo(p.x + c * r * 0.9, p.y + s * r * 0.9);
          ctx.lineTo(p.x + c * r * 0.99, p.y + s * r * 0.99);
        }
        ctx.stroke();
      } else if (p.kind === 7) {
        // Tumbling stone chip, dark iron shard or splintered wood chip.
        const s = p.size * (0.75 + 0.5 * f);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = p.alpha * Math.min(1, f * 2.2);
        ctx.fillStyle = p.col === 2 ? 'rgba(152,104,52,1)' : (p.col === 1 ? 'rgba(116,110,128,1)' : 'rgba(68,62,86,1)');
        ctx.beginPath();
        ctx.moveTo(-s, -s * 0.5);
        ctx.lineTo(s * 0.8, -s * 0.7);
        ctx.lineTo(s, s * 0.5);
        ctx.lineTo(-s * 0.6, s * 0.8);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = p.col === 2 ? 'rgba(246,208,150,0.34)' : (p.col === 1 ? 'rgba(214,200,230,0.28)' : 'rgba(255,196,130,0.24)');
        ctx.beginPath();
        ctx.moveTo(-s, -s * 0.5);
        ctx.lineTo(s * 0.8, -s * 0.7);
        ctx.lineTo(s * 0.3, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (p.kind === 8) {
        // Twinkling 4-point glint star.
        const tw = 0.72 + 0.28 * Math.sin(time * 9 + p.rot * 5);
        const s = p.size * (0.6 + 0.5 * f) * tw;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot * 0.4);
        ctx.globalCompositeOperation = 'lighter';
        const a = p.alpha * Math.min(1, f * 1.8);
        ctx.fillStyle = p.tint || '#ffd88a';
        ctx.globalAlpha = a * 0.85;
        ctx.beginPath();
        ctx.moveTo(0, -s * 1.6);
        ctx.lineTo(s * 0.32, -s * 0.32);
        ctx.lineTo(s * 1.6, 0);
        ctx.lineTo(s * 0.32, s * 0.32);
        ctx.lineTo(0, s * 1.6);
        ctx.lineTo(-s * 0.32, s * 0.32);
        ctx.lineTo(-s * 1.6, 0);
        ctx.lineTo(-s * 0.32, -s * 0.32);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = a;
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.36, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      if (s3d) ctx.restore();
    }
  }

  // Padlock emblem for sealed late-opening portals.
  function drawPortalLock(ctx, color, scale) {
    ctx.save();
    ctx.scale(scale || 1, scale || 1);
    // shackle
    ctx.strokeStyle = color;
    ctx.lineWidth = 4.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, -8, 11.5, Math.PI, 0);
    ctx.stroke();
    // body
    U.roundRect(ctx, -17, -4, 34, 26, 4.8);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,12,6,0.92)';
    ctx.lineWidth = 2.3;
    ctx.stroke();
    // keyhole
    ctx.fillStyle = 'rgba(20,12,6,0.94)';
    ctx.beginPath(); ctx.arc(0, 7, 4.1, 0, TAU); ctx.fill();
    ctx.fillRect(-1.7, 9, 3.4, 8.2);
    ctx.restore();
  }

  // Crown emblem drawn at a boss lair's centre (monochrome canvas icon, no emoji).
  function drawLairEmblem(ctx, alive, col, pulse) {
    ctx.save();
    ctx.fillStyle = 'rgba(16,10,5,0.62)';
    ctx.beginPath(); ctx.arc(0, 0, 30, 0, TAU); ctx.fill();
    ctx.strokeStyle = alive ? hexA(col, 0.72 + 0.20 * pulse) : 'rgba(160,146,122,0.6)';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(0, 0, 30, 0, TAU); ctx.stroke();
    const crownCol = alive ? col : '#a99c84';
    ctx.fillStyle = crownCol;
    ctx.strokeStyle = 'rgba(20,12,6,0.9)';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-15, 13);
    ctx.lineTo(-15, -5);
    ctx.lineTo(-8, 3);
    ctx.lineTo(0, -12);
    ctx.lineTo(8, 3);
    ctx.lineTo(15, -5);
    ctx.lineTo(15, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // crown band
    ctx.fillStyle = 'rgba(20,12,6,0.85)';
    U.roundRect(ctx, -15, 13, 30, 4.5, 1.5);
    ctx.fill();
    // gems
    ctx.fillStyle = alive ? '#fff6dc' : 'rgba(220,210,190,0.7)';
    ctx.beginPath(); ctx.arc(0, 1, 2.2, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(-8.5, 7, 1.5, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(8.5, 7, 1.5, 0, TAU); ctx.fill();
    if (!alive) {
      // Slain mark: dark slash across the crown.
      ctx.strokeStyle = 'rgba(24,16,8,0.86)';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-8, -7); ctx.lineTo(8, 8); ctx.stroke();
    }
    ctx.restore();
  }

  // Boss lairs (world space): a coloured ward ring with a crown emblem and a
  // banner. The ring pulses while the boss lives and dims to a dashed grey ring
  // once its master is slain.
  function drawLairs(ctx, lairs, time, combat, world) {
    if (RS.WorldDungeonApproaches && RS.WorldDungeonApproaches.draw2D && (world || RS._activeWorld)) {
      RS.WorldDungeonApproaches.draw2D(ctx, world || RS._activeWorld, time);
    }
    if (!lairs || !lairs.length) return;
    for (let i = 0; i < lairs.length; i++) {
      const lair = lairs[i];
      const col = lair.color || '#ffcf40';
      const alive = !lair.slain;
      const seedA = (i + 1) * 1.4;
      const pulse = 0.5 + 0.5 * Math.sin(time * (alive ? 2.0 : 1.2) + seedA);
      ctx.save();
      ctx.translate(lair.x, lair.y);

      // Soft ground aura inside/outside the ring.
      const g = ctx.createRadialGradient(0, 0, lair.radius * 0.4, 0, 0, lair.radius * 1.2);
      if (alive) {
        g.addColorStop(0, hexA(col, 0.06 + 0.04 * pulse));
        g.addColorStop(0.7, hexA(col, 0.08 + 0.05 * pulse));
        g.addColorStop(0.9, hexA(col, 0.12 + 0.06 * pulse));
        g.addColorStop(1, hexA(col, 0));
      } else {
        g.addColorStop(0, 'rgba(160,145,120,0.02)');
        g.addColorStop(0.75, 'rgba(160,145,120,0.04)');
        g.addColorStop(1, 'rgba(160,145,120,0)');
      }
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, lair.radius * 1.2, 0, TAU); ctx.fill();

      // Soft filled ring wash
      ctx.fillStyle = alive ? hexA(col, 0.05 + 0.03 * pulse) : 'rgba(140,125,100,0.03)';
      ctx.beginPath(); ctx.arc(0, 0, lair.radius, 0, TAU); ctx.fill();

      // Outer ring: solid glow when alive; dashed dim when slain.
      if (alive) {
        ctx.strokeStyle = hexA(col, 0.18 + 0.12 * pulse);
        ctx.lineWidth = 10;
        ctx.beginPath(); ctx.arc(0, 0, lair.radius, 0, TAU); ctx.stroke();
        ctx.strokeStyle = hexA(col, 0.72 + 0.22 * pulse);
        ctx.lineWidth = 3.4;
        ctx.beginPath(); ctx.arc(0, 0, lair.radius, 0, TAU); ctx.stroke();
      } else {
        ctx.save();
        ctx.setLineDash(DASH_ZONE);
        ctx.strokeStyle = 'rgba(165,150,125,0.42)';
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(0, 0, lair.radius, 0, TAU); ctx.stroke();
        ctx.restore();
      }

      // Inner ward ring: slowly rotating dashed ring in the boss colour.
      ctx.save();
      ctx.rotate(time * (alive ? 0.35 : 0.12) + seedA);
      ctx.setLineDash(DASH_ZONE);
      ctx.strokeStyle = alive ? hexA(col, 0.45 + 0.25 * pulse) : 'rgba(150,138,115,0.34)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, lair.radius - 14, 0, TAU); ctx.stroke();
      ctx.restore();

      // Orbiting boss-coloured ward ticks at the cardinal points.
      ctx.save();
      ctx.rotate(-time * (alive ? 0.2 : 0.08));
      const tickCol = alive ? hexA(col, 0.70 + 0.20 * pulse) : 'rgba(160,148,125,0.5)';
      ctx.strokeStyle = tickCol;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2 + Math.PI / 4;
        const c = Math.cos(a), s = Math.sin(a);
        ctx.beginPath();
        ctx.moveTo(c * (lair.radius + 5), s * (lair.radius + 5));
        ctx.lineTo(c * (lair.radius + 13), s * (lair.radius + 13));
        ctx.stroke();
        ctx.fillStyle = tickCol;
        ctx.beginPath();
        ctx.arc(c * (lair.radius + 16.5), s * (lair.radius + 16.5), 2.2, 0, TAU);
        ctx.fill();
      }
      ctx.restore();

      // Crown emblem at the lair centre.
      drawLairEmblem(ctx, alive, col, pulse);

      // Banner above the ring.
      const label = lair.name.toUpperCase() + (alive ? '  ·  BOSS LAIR' : '  ·  SLAIN');
      ctx.font = '700 20px ' + FONT_MONO;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(8,5,2,0.92)';
      ctx.strokeText(label, 0, -lair.radius - 28);
      ctx.fillStyle = alive ? col : '#a99c84';
      ctx.fillText(label, 0, -lair.radius - 28);

      ctx.restore();
    }
  }

  // ---------- extraction zones (world space): glowing emerald rune circles for
  // open portals, dormant amber lock rings with countdowns for late-opening
  // portals, and a rising pillar of light while extracting ----------
  function drawZones(ctx, raid, time) {
    for (let i = 0; i < raid.zones.length; i++) {
      const z = raid.zones[i];
      const open = z.open !== false;
      const active = raid.activeZone === z;
      const seedA = (i + 1) * 1.7;
      ctx.save();
      ctx.translate(z.x, z.y);

      if (!open) {
        // Sealed late portal: dormant amber ring, padlock emblem and a banner
        // counting down to the moment the ward opens. No extraction progress
        // can accumulate here while it is locked.
        const total = z.openAt || 0;
        const elapsed = raid.elapsed || 0;
        const remaining = Math.max(0, total - elapsed);
        const waitFrac = total > 0 ? U.clamp(elapsed / total, 0, 1) : 0;
        const near = remaining > 0 && remaining <= 30;
        const pulse = 0.5 + 0.5 * Math.sin(time * (near ? 6.4 : 2.1) + seedA);

        const g = ctx.createRadialGradient(0, 0, z.radius * 0.3, 0, 0, z.radius * 1.22);
        g.addColorStop(0, 'rgba(215,165,90,' + (0.04 + 0.03 * pulse + (near ? 0.04 : 0)).toFixed(3) + ')');
        g.addColorStop(0.65, 'rgba(160,120,70,' + (0.03 + 0.02 * pulse).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(120,90,50,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, 0, z.radius * 1.22, 0, TAU); ctx.fill();

        // Faint inner hexagram (sealed sigil, slow turn).
        ctx.save();
        ctx.rotate(time * 0.12 + seedA);
        ctx.strokeStyle = 'rgba(200,165,110,' + (0.14 + 0.10 * pulse).toFixed(3) + ')';
        ctx.lineWidth = 1.4;
        const sr = z.radius * 0.58;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a0 = k * TAU / 6, a1 = a0 + TAU / 3;
          ctx.moveTo(Math.cos(a0) * sr, Math.sin(a0) * sr);
          ctx.lineTo(Math.cos(a1) * sr, Math.sin(a1) * sr);
        }
        ctx.stroke();
        ctx.restore();

        // Dormant dashed outer ring (slowly turning).
        ctx.save();
        ctx.rotate(-time * 0.3 + seedA);
        ctx.setLineDash(DASH_ZONE);
        ctx.strokeStyle = 'rgba(205,170,112,' + (0.50 + 0.28 * pulse + (near ? 0.12 : 0)).toFixed(3) + ')';
        ctx.lineWidth = near ? 3.4 : 3;
        ctx.beginPath(); ctx.arc(0, 0, z.radius, 0, TAU); ctx.stroke();
        ctx.restore();

        // Inner dashed ring, counter-rotating.
        ctx.save();
        ctx.rotate(time * 0.5 + seedA);
        ctx.setLineDash(DASH_ZONE);
        ctx.strokeStyle = 'rgba(120,100,70,' + (0.35 + 0.20 * pulse).toFixed(3) + ')';
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(0, 0, z.radius - 11, 0, TAU); ctx.stroke();
        ctx.restore();

        // Countdown arc filling clockwise toward the unlock moment.
        if (waitFrac > 0) {
          ctx.strokeStyle = near ? '#ffd27a' : 'rgba(235,190,120,0.9)';
          ctx.lineWidth = 5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(0, 0, z.radius, -Math.PI / 2, -Math.PI / 2 + TAU * waitFrac);
          ctx.stroke();
        }

        // Amber rune ticks at the cardinal diagonals.
        ctx.save();
        ctx.rotate(-time * 0.16);
        ctx.strokeStyle = 'rgba(215,180,120,' + (0.40 + 0.25 * pulse).toFixed(3) + ')';
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        for (let k = 0; k < 4; k++) {
          const a = k * Math.PI / 2 + Math.PI / 4;
          const c = Math.cos(a), s = Math.sin(a);
          ctx.beginPath();
          ctx.moveTo(c * (z.radius + 5), s * (z.radius + 5));
          ctx.lineTo(c * (z.radius + 11), s * (z.radius + 11));
          ctx.stroke();
        }
        ctx.restore();

        // Padlock emblem at centre with a faint dark backing disc.
        const lockCol = near ? '#ffdc96' : '#cfb07a';
        ctx.fillStyle = 'rgba(16,10,5,' + (0.42 + 0.12 * pulse).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(0, 0, 31, 0, TAU); ctx.fill();
        ctx.strokeStyle = hexA(lockCol, 0.72 + 0.18 * pulse);
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(0, 0, 31, 0, TAU); ctx.stroke();
        drawPortalLock(ctx, lockCol, 1);

        // Banner above ring with the portal name and countdown.
        const label = z.name.toUpperCase() + '  ·  OPENS IN ' + U.fmtTime(remaining);
        ctx.font = '700 20px ' + FONT_MONO;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(8,5,2,0.92)';
        ctx.strokeText(label, 0, -z.radius - 28);
        ctx.fillStyle = near ? '#ffe4a8' : '#f2d6a2';
        ctx.fillText(label, 0, -z.radius - 28);

        ctx.restore();
        continue;
      }

      const pulse = 0.5 + 0.5 * Math.sin(time * 2.3 + seedA);

      // Soft emerald arcane glow
      const g = ctx.createRadialGradient(0, 0, z.radius * 0.3, 0, 0, z.radius * 1.28);
      g.addColorStop(0, 'rgba(130,245,165,' + (0.06 + 0.05 * pulse + (active ? 0.10 : 0)).toFixed(3) + ')');
      g.addColorStop(0.55, 'rgba(70,205,120,' + (0.05 + 0.04 * pulse + (active ? 0.08 : 0)).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(50,170,100,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, z.radius * 1.28, 0, TAU); ctx.fill();

      // Wide soft emerald halo ring
      ctx.strokeStyle = 'rgba(80,235,130,' + (0.14 + 0.10 * pulse).toFixed(3) + ')';
      ctx.lineWidth = 10;
      ctx.beginPath(); ctx.arc(0, 0, z.radius, 0, TAU); ctx.stroke();

      // Rotating hexagram sigil inscribed in the ring
      ctx.save();
      ctx.rotate(time * 0.18 + seedA);
      ctx.strokeStyle = 'rgba(160,250,185,' + (0.24 + 0.16 * pulse).toFixed(3) + ')';
      ctx.lineWidth = 1.6;
      const sr = z.radius * 0.58;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a0 = k * TAU / 6;
        const a1 = a0 + TAU / 3;
        ctx.moveTo(Math.cos(a0) * sr, Math.sin(a0) * sr);
        ctx.lineTo(Math.cos(a1) * sr, Math.sin(a1) * sr);
      }
      ctx.stroke();
      ctx.restore();

      // Main emerald rune ring
      ctx.strokeStyle = active ? 'rgba(160,255,190,' + (0.85 + 0.10 * pulse).toFixed(3) + ')' : 'rgba(95,235,145,' + (0.66 + 0.26 * pulse).toFixed(3) + ')';
      ctx.lineWidth = active ? 3.8 : 3.1;
      ctx.beginPath(); ctx.arc(0, 0, z.radius, 0, TAU); ctx.stroke();

      // Rotating dashed inner ring
      ctx.save();
      ctx.rotate(time * 0.4 + seedA);
      ctx.strokeStyle = 'rgba(175,250,190,' + (0.42 + 0.24 * pulse).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.setLineDash(DASH_ZONE);
      ctx.beginPath(); ctx.arc(0, 0, z.radius - 11, 0, TAU); ctx.stroke();
      ctx.restore();

      // Four rotating rune ticks with mint tips
      ctx.save();
      ctx.rotate(-time * 0.22);
      ctx.strokeStyle = 'rgba(145,245,170,0.85)';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2 + Math.PI / 4;
        const c = Math.cos(a), s = Math.sin(a);
        ctx.beginPath();
        ctx.moveTo(c * (z.radius + 5), s * (z.radius + 5));
        ctx.lineTo(c * (z.radius + 13), s * (z.radius + 13));
        ctx.stroke();
        ctx.fillStyle = 'rgba(230,255,200,0.9)';
        ctx.beginPath();
        ctx.arc(c * (z.radius + 16.5), s * (z.radius + 16.5), 2.1, 0, TAU);
        ctx.fill();
      }
      ctx.restore();

      // Progress fill + gold extraction arc
      if (z.progress > 0) {
        const frac = Math.min(1, z.progress / CFG.extractTime);
        ctx.fillStyle = 'rgba(255,190,90,' + (0.10 + 0.16 * frac).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(0, 0, z.radius - 3, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(100,235,150,' + (0.10 + 0.16 * frac).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(0, 0, z.radius * 0.7, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, z.radius, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(150,240,170,0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, z.radius - 3, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
        ctx.stroke();
      }

      // Glowing letter glyph: emerald halo behind a pale mint rune.
      ctx.font = '900 96px ' + FONT_MONO;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(100,235,145,' + (0.14 + 0.12 * pulse).toFixed(3) + ')';
      ctx.fillText(z.code, 0, 0);
      ctx.font = '900 72px ' + FONT_MONO;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(8,5,2,0.48)';
      ctx.strokeText(z.code, 0, 0);
      ctx.fillStyle = 'rgba(205,255,180,' + (0.88 + 0.10 * pulse).toFixed(3) + ')';
      ctx.fillText(z.code, 0, 0);

      // Extraction beam: a rising arcane pillar of light, orbiting embers and
      // expanding rune rings that ramp up while the raider holds the zone.
      const frac = U.clamp(z.progress / CFG.extractTime, 0, 1);
      const beamOn = frac > 0.005 || z.inside;
      if (beamOn) {
        const boost = 0.35 + 0.65 * frac;
        const shimmer = 0.85 + 0.15 * Math.sin(time * 11);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        // Ground halo swell: warm ember base bleeding into emerald arcane aura
        const bg = ctx.createRadialGradient(0, 0, 6, 0, 0, z.radius * 1.05);
        bg.addColorStop(0, 'rgba(255,215,160,' + (0.20 * boost * shimmer).toFixed(3) + ')');
        bg.addColorStop(0.45, 'rgba(110,235,160,' + (0.16 * boost * shimmer).toFixed(3) + ')');
        bg.addColorStop(1, 'rgba(70,190,110,0)');
        ctx.fillStyle = bg;
        ctx.beginPath(); ctx.arc(0, 0, z.radius * 1.05, 0, TAU); ctx.fill();

        // Upward arcane pillar (reads as a rising beam in top-down view)
        const h = 150 + 60 * frac;
        const pw = 24 + 10 * frac;
        const pg = ctx.createLinearGradient(0, 0, 0, -h);
        pg.addColorStop(0, 'rgba(215,245,190,' + (0.42 * boost * shimmer).toFixed(3) + ')');
        pg.addColorStop(0.4, 'rgba(90,215,150,' + (0.26 * boost * shimmer).toFixed(3) + ')');
        pg.addColorStop(1, 'rgba(60,170,100,0)');
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.moveTo(-pw * 0.5, 0);
        ctx.lineTo(-pw * 0.14, -h);
        ctx.lineTo(pw * 0.14, -h);
        ctx.lineTo(pw * 0.5, 0);
        ctx.closePath();
        ctx.fill();
        // Bright core column: warm white fading to mint green
        const pg2 = ctx.createLinearGradient(0, 0, 0, -h * 0.8);
        pg2.addColorStop(0, 'rgba(255,250,235,' + (0.5 * boost * shimmer).toFixed(3) + ')');
        pg2.addColorStop(0.6, 'rgba(225,255,200,' + (0.24 * boost * shimmer).toFixed(3) + ')');
        pg2.addColorStop(1, 'rgba(140,235,160,0)');
        ctx.fillStyle = pg2;
        ctx.beginPath();
        ctx.moveTo(-pw * 0.18, 0);
        ctx.lineTo(-pw * 0.06, -h * 0.8);
        ctx.lineTo(pw * 0.06, -h * 0.8);
        ctx.lineTo(pw * 0.18, 0);
        ctx.closePath();
        ctx.fill();

        // Expanding rune pulse rings rolling outward: emerald and warm gold
        for (let k = 0; k < 2; k++) {
          const ph = ((time * 0.9 + k * 0.5 + seedA) % 1);
          const rr = z.radius * (0.25 + ph * 0.85);
          const a = (1 - ph) * (1 - ph) * 0.5 * boost;
          ctx.strokeStyle = k === 0
            ? 'rgba(150,245,175,' + a.toFixed(3) + ')'
            : 'rgba(255,210,140,' + (a * 0.8).toFixed(3) + ')';
          ctx.lineWidth = 2.4;
          ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.stroke();
        }

        // Rising embers and arcane motes orbiting the pad, growing with progress
        const motes = 5 + Math.floor(frac * 5);
        for (let m = 0; m < motes; m++) {
          const a0 = (m / motes) * TAU + time * 0.9;
          const rr = z.radius * (0.32 + 0.5 * ((m * 37) % 10) / 10);
          const rise = ((time * 0.55 + m * 0.27) % 1);
          const mx = Math.cos(a0) * rr;
          const my = Math.sin(a0) * rr * 0.6 - rise * 70;
          const ma = (1 - rise) * boost;
          ctx.fillStyle = m % 2 === 0
            ? 'rgba(255,210,140,' + (ma * 0.9).toFixed(3) + ')'
            : 'rgba(175,250,170,' + (ma * 0.85).toFixed(3) + ')';
          ctx.beginPath();
          ctx.arc(mx, my, 1.8 + 1.4 * (1 - rise), 0, TAU);
          ctx.fill();
        }
        ctx.restore();
      }
      ctx.restore();
    }
  }

  // ---------- hot danger zones (world space): glowing orange territory rings
  // around the richest ruin pockets. The ring pulses, a dashed inner ward
  // rotates slowly and ember ticks orbit the perimeter.
  function drawHotZones(ctx, zones, time) {
    if (!zones || !zones.length) return;
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (z.tier !== 'hot') continue;
      const seedA = (i + 1) * 1.9;
      const pulse = 0.5 + 0.5 * Math.sin(time * 1.9 + seedA);
      ctx.save();
      ctx.translate(z.x, z.y);

      // Warm ground glow bleeding inside and just outside the ring.
      const g = ctx.createRadialGradient(0, 0, z.radius * 0.42, 0, 0, z.radius * 1.16);
      g.addColorStop(0, 'rgba(255,110,30,0)');
      g.addColorStop(0.68, 'rgba(255,110,30,' + (0.03 + 0.03 * pulse).toFixed(3) + ')');
      g.addColorStop(0.88, 'rgba(255,120,40,' + (0.09 + 0.06 * pulse).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,70,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, z.radius * 1.16, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,105,28,' + (0.045 + 0.025 * pulse).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, 0, z.radius, 0, TAU); ctx.fill();

      // Wide soft outer glow, then crisp orange ring.
      ctx.strokeStyle = 'rgba(255,150,60,' + (0.20 + 0.12 * pulse).toFixed(3) + ')';
      ctx.lineWidth = 11;
      ctx.beginPath(); ctx.arc(0, 0, z.radius, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,148,48,' + (0.74 + 0.22 * pulse).toFixed(3) + ')';
      ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.arc(0, 0, z.radius, 0, TAU); ctx.stroke();

      // Rotating dashed inner ward ring.
      ctx.save();
      ctx.rotate(time * 0.32 + seedA);
      ctx.strokeStyle = 'rgba(255,205,120,' + (0.34 + 0.24 * pulse).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.setLineDash([16, 22]);
      ctx.beginPath(); ctx.arc(0, 0, z.radius - 12, 0, TAU); ctx.stroke();
      ctx.restore();

      // Orbiting ember ticks around the perimeter.
      for (let k = 0; k < 8; k++) {
        const a = k * TAU / 8 + time * 0.26;
        const ex = Math.cos(a) * z.radius;
        const ey = Math.sin(a) * z.radius;
        ctx.fillStyle = 'rgba(255,' + Math.round(168 + 46 * pulse) + ',92,' + (0.55 + 0.35 * pulse).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(ex, ey, 2.4 + pulse * 1.3, 0, TAU);
        ctx.fill();
      }

      // Zone name banner floating just above the ring.
      const label = z.name.toUpperCase() + '  ·  HOT ZONE';
      ctx.font = '700 20px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(10,5,2,0.78)';
      ctx.strokeText(label, 0, -z.radius - 22);
      ctx.fillStyle = '#ffb066';
      ctx.fillText(label, 0, -z.radius - 22);
      ctx.restore();
    }
  }

  // ---------- HUD overlay (screen space) ----------
  function distLabel(z, player) {
    const d = Math.max(0, Math.hypot(z.x - player.x, z.y - player.y) - z.radius);
    return Math.max(0, Math.round(d * CFG.metersPerPx)) + 'm';
  }

  function rectHitsObstacles(x0, y0, x1, y1, obs, obsN, pad) {
    for (let i = 0; i < obsN; i++) {
      const o = obs[i];
      if (x1 > o.l - pad && x0 < o.r + pad && y1 > o.t - pad && y0 < o.b + pad) return true;
    }
    return false;
  }

  function pointInObstacles(x, y, obs, obsN, pad) {
    for (let i = 0; i < obsN; i++) {
      const o = obs[i];
      if (x > o.l - pad && x < o.r + pad && y > o.t - pad && y < o.b + pad) return true;
    }
    return false;
  }

  function drawZoneTag(ctx, W, H, x, sy, radius, z, distText, active, bounds, obs, obsN) {
    // Subtle extraction cue: a tiny rune diamond floating above the ring.
    // No panels or letter/distance pills — the glowing ring itself carries it.
    const my = sy - radius - 9;
    if (my < bounds.t + 8) return;
    ctx.save();
    ctx.translate(x, my);
    const open = z.open !== false;
    const s = active ? 1.15 : 1;
    ctx.globalAlpha = active ? 0.9 : (open ? 0.62 : 0.48);
    ctx.fillStyle = active ? '#ffd492'
      : open ? 'rgba(150,240,175,0.85)'
      : 'rgba(196,160,102,0.8)';
    ctx.beginPath();
    ctx.moveTo(0, -7 * s);
    ctx.lineTo(5.5 * s, 0);
    ctx.lineTo(0, 7 * s);
    ctx.lineTo(-5.5 * s, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = open ? 'rgba(225,255,205,0.5)' : 'rgba(230,195,130,0.42)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  // ---------- off-screen extraction pointers ----------
  // Each pointer is laid out as a full footprint (badge + arrow head + distance pill).
  // It is placed along the edge of the safe play area, pushed clear of HUD panels and
  // clear of every other pointer already placed this frame.
  const POINTER_POOL_SIZE = 8;
  const ptrPool = [];
  const placedPtrs = [];
  for (let i = 0; i < POINTER_POOL_SIZE; i++) {
    ptrPool.push({ x: 0, y: 0, dx: 0, dy: 0, tw: 0, rx0: 0, ry0: 0, rx1: 0, ry1: 0 });
    placedPtrs.push({ x0: 0, y0: 0, x1: 0, y1: 0 });
  }
  const ptrBest = { score: 0, x: 0, y: 0 };
  const ptrCand = { x: 0, y: 0 };
  const hudBounds = { l: 0, r: 0, t: 0, b: 0 };
  function computePointerExtents(p, dx, dy, tw) {
    let rx0 = -8, rx1 = 8, ry0 = -8, ry1 = 8;
    const tx = dx * 10, ty = dy * 10;
    if (tx < rx0) rx0 = tx; if (tx > rx1) rx1 = tx;
    if (ty < ry0) ry0 = ty; if (ty > ry1) ry1 = ty;
    p.rx0 = rx0; p.ry0 = ry0; p.rx1 = rx1; p.ry1 = ry1;
  }

  function pointerBlocked(p, x, y, obs, obsN, placed, placedN, pad) {
    const x0 = x + p.rx0 - pad, y0 = y + p.ry0 - pad;
    const x1 = x + p.rx1 + pad, y1 = y + p.ry1 + pad;
    for (let i = 0; i < obsN; i++) {
      const o = obs[i];
      if (x1 > o.l && x0 < o.r && y1 > o.t && y0 < o.b) return true;
    }
    for (let i = 0; i < placedN; i++) {
      const q = placed[i];
      if (x1 > q.x0 && x0 < q.x1 && y1 > q.y0 && y0 < q.y1) return true;
    }
    return false;
  }

  function testPointerCandidate(p, x, y, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN) {
    if (x < minX) x = minX; else if (x > maxX) x = maxX;
    if (y < minY) y = minY; else if (y > maxY) y = maxY;
    if (pointerBlocked(p, x, y, obs, obsN, placed, placedN, 6)) return -1;
    ptrCand.x = x; ptrCand.y = y;
    const ddx = x - ix, ddy = y - iy;
    return ddx * ddx + ddy * ddy;
  }

  function considerPointer(best, p, x, y, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN) {
    const sc = testPointerCandidate(p, x, y, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
    if (sc >= 0 && sc < best.score) {
      best.score = sc;
      best.x = ptrCand.x;
      best.y = ptrCand.y;
    }
  }

  function placePointer(p, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN) {
    if (minX > maxX) { const mx = (minX + maxX) / 2; minX = mx; maxX = mx; }
    if (minY > maxY) { const my = (minY + maxY) / 2; minY = my; maxY = my; }
    let sc = testPointerCandidate(p, ix, iy, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
    if (sc >= 0) {
      p.x = ptrCand.x; p.y = ptrCand.y;
      return;
    }
    const best = ptrBest;
    best.score = Infinity;
    best.x = U.clamp(ix, minX, maxX);
    best.y = U.clamp(iy, minY, maxY);

    // Candidates hugging obstacle edges, aligned with the ideal spot.
    const cx = U.clamp(ix, minX, maxX);
    const cy = U.clamp(iy, minY, maxY);
    for (let i = 0; i < obsN; i++) {
      const o = obs[i];
      const belowY = o.b + 6 - p.ry0;
      const aboveY = o.t - 6 - p.ry1;
      const leftX = o.l - 6 - p.rx1;
      const rightX = o.r + 6 - p.rx0;
      considerPointer(best, p, cx, belowY, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
      considerPointer(best, p, cx, aboveY, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
      considerPointer(best, p, leftX, cy, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
      considerPointer(best, p, rightX, cy, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
      considerPointer(best, p, leftX, belowY, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
      considerPointer(best, p, rightX, belowY, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
      considerPointer(best, p, leftX, aboveY, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
      considerPointer(best, p, rightX, aboveY, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
    }

    // Walk the perimeter of the playable rectangle, picking the valid spot nearest the ideal.
    const step = 8;
    for (let x = minX; x <= maxX; x += step) {
      considerPointer(best, p, x, minY, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
      considerPointer(best, p, x, maxY, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
    }
    considerPointer(best, p, maxX, minY, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
    considerPointer(best, p, maxX, maxY, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
    for (let y = minY; y <= maxY; y += step) {
      considerPointer(best, p, minX, y, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
      considerPointer(best, p, maxX, y, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
    }

    if (isFinite(best.score)) {
      p.x = best.x; p.y = best.y;
    } else {
      p.x = U.clamp(ix, minX, maxX);
      p.y = U.clamp(iy, minY, maxY);
    }
  }

  const PRIMARY_LABEL_FONT = '700 11px system-ui, -apple-system, sans-serif';
  const PRIMARY_LABEL_TOP = 10, PRIMARY_LABEL_H = 15;

  function drawEdgeArrow(ctx, W, H, z, sx, sy, distText, active, time, obs, obsN, placed, placedN, slot, primary) {
    // Small edge chevron pointing toward an off-screen extraction zone. The
    // single primary cue (pinned lastLightGate, else nearest discovered open
    // gate) additionally carries a compact horizontal name + real distance
    // badge; ordinary secondary arrows stay minimal and unlabeled.
    const cx = W / 2, cy = H / 2;
    let dx = sx - cx, dy = sy - cy;
    const len = Math.hypot(dx, dy);
    if (len < 0.001) { dx = 0; dy = -1; } else { dx /= len; dy /= len; }
    const p = ptrPool[slot % POINTER_POOL_SIZE];
    p.dx = dx; p.dy = dy;
    p.tw = 0;
    computePointerExtents(p, dx, dy, 0);

    // Primary footprint expands to include the horizontal label badge so the
    // safe placement search keeps the whole cue clear of real HUD controls,
    // safe insets and other indicators. The text itself is never rotated.
    let labelText = '';
    if (primary) {
      ctx.save();
      ctx.font = PRIMARY_LABEL_FONT;
      labelText = z.name + ' ' + distText;
      const tw = ctx.measureText(labelText).width;
      ctx.restore();
      const half = Math.max(12, tw / 2 + 8);
      if (-half < p.rx0) p.rx0 = -half;
      if (half > p.rx1) p.rx1 = half;
      if (PRIMARY_LABEL_TOP + PRIMARY_LABEL_H + 1 > p.ry1) {
        p.ry1 = PRIMARY_LABEL_TOP + PRIMARY_LABEL_H + 1;
      }
    }

    const pad = 10;
    const minX = hudBounds.l + pad - p.rx0, maxX = hudBounds.r - pad - p.rx1;
    const minY = hudBounds.t + pad - p.ry0, maxY = hudBounds.b - pad - p.ry1;
    let t = Infinity;
    if (dx > 0.0001) t = Math.min(t, (maxX - cx) / dx);
    else if (dx < -0.0001) t = Math.min(t, (minX - cx) / dx);
    if (dy > 0.0001) t = Math.min(t, (maxY - cy) / dy);
    else if (dy < -0.0001) t = Math.min(t, (minY - cy) / dy);
    if (!isFinite(t) || t < 0) t = 0;
    const ix = U.clamp(cx + dx * t, Math.min(minX, maxX), Math.max(minX, maxX));
    const iy = U.clamp(cy + dy * t, Math.min(minY, maxY), Math.max(minY, maxY));

    placePointer(p, ix, iy, minX, maxX, minY, maxY, obs, obsN, placed, placedN);
    const px = p.x, py = p.y;
    if (placedN < placed.length) {
      const q = placed[placedN];
      q.x0 = px + p.rx0; q.y0 = py + p.ry0;
      q.x1 = px + p.rx1; q.y1 = py + p.ry1;
    }

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.atan2(dy, dx));
    const pulse = 0.42 + 0.14 * Math.sin(time * 3 + z.x * 0.01);
    ctx.globalCompositeOperation = 'lighter';
    const hg = ctx.createRadialGradient(0, 0, 0, 0, 0, 14);
    hg.addColorStop(0, active ? 'rgba(255,180,90,0.32)' : 'rgba(100,235,145,0.20)');
    hg.addColorStop(1, active ? 'rgba(255,180,90,0)' : 'rgba(100,235,145,0)');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(0, 0, 14, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = active ? 0.72 : pulse;
    ctx.strokeStyle = active ? '#f5c97a' : 'rgba(160,245,185,0.85)';
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-5, -5.5);
    ctx.lineTo(5, 0);
    ctx.lineTo(-5, 5.5);
    ctx.stroke();
    ctx.restore();
    if (primary && labelText) {
      // Compact high-contrast badge: horizontal, stable alpha, >=9px type.
      ctx.save();
      ctx.translate(px, py);
      ctx.font = PRIMARY_LABEL_FONT;
      const tw = ctx.measureText(labelText).width;
      const bw = tw + 14;
      ctx.globalAlpha = 0.88;
      ctx.fillStyle = 'rgba(10,14,9,0.85)';
      ctx.fillRect(-bw / 2, PRIMARY_LABEL_TOP, bw, PRIMARY_LABEL_H);
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = active ? 'rgba(245,201,122,0.95)' : 'rgba(140,235,170,0.95)';
      ctx.lineWidth = 1;
      ctx.strokeRect(-bw / 2 + 0.5, PRIMARY_LABEL_TOP + 0.5, bw - 1, PRIMARY_LABEL_H - 1);
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = active ? '#ffe3b8' : '#e9fff0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, 0, PRIMARY_LABEL_TOP + PRIMARY_LABEL_H / 2);
      ctx.restore();
    }
    return placedN + 1;
  }

  // Low-profile bronze compass and slate thumb disc; input geometry is unchanged.
  function drawStick(ctx, ox, oy, stick, R, ghost, isMove, knobOverride) {
    const rad = R || 54;
    ctx.save();
    ctx.fillStyle = ghost ? 'rgba(19,22,15,.20)' : 'rgba(19,22,15,.42)';
    ctx.strokeStyle = ghost ? 'rgba(221,193,142,.52)' : 'rgba(236,208,155,.78)';
    ctx.lineWidth = ghost ? 1.2 : 1.65;
    ctx.beginPath(); ctx.arc(ox, oy, rad, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = ghost ? 'rgba(226,197,147,.42)' : 'rgba(236,208,155,.72)';
    for (let k = 0; k < 4; k++) {
      ctx.save(); ctx.translate(ox, oy); ctx.rotate(k * Math.PI / 2);
      ctx.beginPath(); ctx.moveTo(rad - 3, 0); ctx.lineTo(rad, -2);
      ctx.lineTo(rad + 3, 0); ctx.lineTo(rad, 2); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    let kx = ox, ky = oy;
    if (!ghost && stick.mag > 0) {
      const m = Math.min(1, stick.mag / Math.max(1, stick.radius || rad));
      kx += (stick.dx / stick.mag) * rad * m;
      ky += (stick.dy / stick.mag) * rad * m;
    }
    const knobR = knobOverride || Math.max(14, rad * 0.43);
    const g = ctx.createRadialGradient(kx - knobR * .3, ky - knobR * .3, 1, kx, ky, knobR);
    g.addColorStop(0, ghost ? 'rgba(167,151,106,.25)' : (isMove ? 'rgba(167,151,106,.72)' : 'rgba(202,133,91,.78)'));
    g.addColorStop(1, ghost ? 'rgba(10,13,10,.18)' : 'rgba(17,20,17,.89)');
    ctx.fillStyle = g;
    ctx.strokeStyle = ghost ? 'rgba(222,197,152,.39)' : 'rgba(236,208,155,.80)';
    ctx.lineWidth = 1.25;
    ctx.beginPath(); ctx.arc(kx, ky, knobR, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  // Thin gold aim line from the wizard while dragging the Attack / spell
  // button: soft ember halo, fading shaft and a small arrowhead at the tip.
  function drawAimLine(ctx, px, py, ang, len, time) {
    const ex = px + Math.cos(ang) * len;
    const ey = py + Math.sin(ang) * len;
    const pulse = 0.86 + 0.1 * Math.sin(time * 7);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,178,80,' + (0.2 * pulse).toFixed(3) + ')';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    const g = ctx.createLinearGradient(px, py, ex, ey);
    g.addColorStop(0, 'rgba(255,214,128,0.08)');
    g.addColorStop(0.3, 'rgba(255,214,128,0.62)');
    g.addColorStop(0.82, 'rgba(255,228,160,0.9)');
    g.addColorStop(1, 'rgba(255,244,214,0.96)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.9;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(ex, ey); ctx.stroke();
    const ah = Math.max(9, len * 0.14);
    ctx.strokeStyle = 'rgba(255,240,196,' + (0.95 * pulse).toFixed(3) + ')';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(ex - Math.cos(ang - 0.5) * ah, ey - Math.sin(ang - 0.5) * ah);
    ctx.lineTo(ex, ey);
    ctx.lineTo(ex - Math.cos(ang + 0.5) * ah, ey - Math.sin(ang + 0.5) * ah);
    ctx.stroke();
    // Rune seal at the cast origin.
    ctx.fillStyle = 'rgba(255,236,190,0.9)';
    ctx.beginPath(); ctx.arc(px, py, 2.6, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,214,128,0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(px, py, 5.5, 0, TAU); ctx.stroke();
    ctx.restore();
  }

  function drawHudOverlay(ctx, W, H, dpr, raid, player, cam, input, time, world) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const indoor = !!(world && world.isDungeon);
    const compact = W <= 560;
    const touch = input.isTouchUI();
    const zoom = (cam && cam.zoom) || 1;
    const cx = cam.x + cam.shakeX, cy = cam.y + cam.shakeY;
    // Screen offset so worldX maps to worldX * zoom + ox.
    const ox = W / 2 - cx * zoom, oy = H / 2 - cy * zoom;
    const az = raid.activeZone;
    const extracting = !!(az && (az.inside || az.progress > 0.02));
    const insets = RS.UI.safeInsets;
    const obsN = RS.UI.collectObstacles(W, H, touch);
    const obs = RS.UI.obstacles;
    hudBounds.l = insets.l + 8;
    hudBounds.r = W - insets.r - 8;
    hudBounds.t = insets.t + 8;
    hudBounds.b = H - insets.b - 8;
    let placedN = 0;
    let ptrSlot = 0;

    const s3d = !!(RS.Scene3D && RS.Scene3D.ready);
    // Player chest in screen px (used by the touch aim line, hit marker and
    // damage flash when the 3D scene is active).
    let chestX = W / 2, chestY = H / 2, chestOk = false;
    if (s3d && player) {
      const ps = RS.Scene3D.playerScreen(player);
      if (ps.ok) {
        chestX = ps.x;
        chestY = ps.feetY - (ps.feetY - ps.headY) * 0.5;
        chestOk = true;
      }
    }

    // Single primary offscreen cue: the explicit valid native lastLightGate
    // pin wins; otherwise the nearest discovered open gate by real center
    // distance (same estimate as the HUD distance label). Sealed and unknown
    // gates are never the primary. Drawn first so secondary arrows yield
    // footprint space to its label.
    let primaryZone = (raid.lastLightGate ? raid.lastLightGate() : null) || null;
    if (!primaryZone && player && RS.Save && RS.Save.isDiscovered && raid.region) {
      let bestD = Infinity;
      for (let i = 0; i < raid.zones.length; i++) {
        const z = raid.zones[i];
        if (z.open === false) continue;
        if (!RS.Save.isDiscovered('zone:' + raid.region.id + ':' + z.id)) continue;
        const d = Math.hypot(z.x - player.x, z.y - player.y);
        if (d < bestD) { bestD = d; primaryZone = z; }
      }
    }
    const cueZones = [];
    for (let i = 0; i < raid.zones.length; i++) {
      if (raid.zones[i] !== primaryZone) cueZones.push(raid.zones[i]);
    }
    if (primaryZone) cueZones.unshift(primaryZone);

    // Overworld extraction portals are not drawn while inside a dungeon.
    for (let i = 0; !indoor && i < cueZones.length; i++) {
      const z = cueZones[i];
      const active = raid.activeZone === z;
      const dist = distLabel(z, player);
      if (s3d) {
        const zs = RS.Scene3D.zoneScreen(z);
        if (zs.ok) {
          const sx = zs.x, sy = zs.y, zr = zs.radius;
          const onScreen = sx > hudBounds.l + 12 && sx < hudBounds.r - 12 &&
            sy > hudBounds.t + 12 && sy < hudBounds.b - 12 &&
            !pointInObstacles(sx, sy, obs, obsN, 8);
          if (onScreen) {
            drawZoneTag(ctx, W, H, sx, sy, zr, z, dist, active, hudBounds, obs, obsN);
          } else if (!extracting && z.open !== false) {
            // While extracting the prompt owns the bottom of the screen; skip arrows then.
            // Sealed late portals stay minimap-only; no off-screen pointers to a locked gate.
            // Point using the world delta so the arrow reads correctly even for
            // zones behind the camera or far off-screen.
            const dx = z.x - player.x, dy = z.y - player.y;
            placedN = drawEdgeArrow(ctx, W, H, z, W / 2 + dx * 60, H / 2 + dy * 60, dist, active, time, obs, obsN, placedPtrs, placedN, ptrSlot++, z === primaryZone);
          }
        } else if (!extracting && z.open !== false) {
          const dx = z.x - player.x, dy = z.y - player.y;
          placedN = drawEdgeArrow(ctx, W, H, z, W / 2 + dx * 60, H / 2 + dy * 60, dist, active, time, obs, obsN, placedPtrs, placedN, ptrSlot++, z === primaryZone);
        }
      } else {
        const sx = z.x * zoom + ox, sy = z.y * zoom + oy;
        const onScreen = sx > hudBounds.l + 12 && sx < hudBounds.r - 12 &&
          sy > hudBounds.t + 12 && sy < hudBounds.b - 12 &&
          !pointInObstacles(sx, sy, obs, obsN, 8);
        if (onScreen) {
          drawZoneTag(ctx, W, H, sx, sy, z.radius * zoom, z, dist, active, hudBounds, obs, obsN);
        } else if (!extracting && z.open !== false) {
          // While extracting the prompt owns the bottom of the screen; skip arrows then.
          // Sealed late portals stay minimap-only; no off-screen pointers to a locked gate.
          placedN = drawEdgeArrow(ctx, W, H, z, sx, sy, dist, active, time, obs, obsN, placedPtrs, placedN, ptrSlot++, z === primaryZone);
        }
      }
    }

    if (input.isTouchUI()) {
      const layout = RS.UI.getTouchLayout();
      const ghostR = (layout && layout.ghostR) || 56;
      if (input.left.active) drawStick(ctx, input.left.ox, input.left.oy, input.left, ghostR, false, true);
      else if (layout && layout.leftStick) drawStick(ctx, layout.leftStick.x, layout.leftStick.y, input.left, ghostR, true, true);
      if (input.right.active) drawStick(ctx, input.right.ox, input.right.oy, input.right, ghostR, false, false);
      const ba = input.btnAim;
      if (ba && ba.active) {
        // The DOM button sits above the canvas, so the stick ring is drawn
        // around the button (a little larger than it) so the thumb knob and
        // ring read clearly as the drag starts.
        let br = ghostR * 0.7;
        if (layout) {
          if (ba.kind === 'attack') br = layout.attack.r;
          else if (layout.abilities && layout.abilities.length) br = layout.abilities[0].r;
        }
        const r = br + 8;
        const knobR = Math.max(8, br * 0.34);
        drawStick(ctx, ba.cx, ba.cy, {
          dx: ba.dx, dy: ba.dy, mag: ba.mag,
          radius: RS.INPUT_STICK_RADIUS || 54,
        }, r, false, false, knobR);
        if (ba.engaged && player) {
          let px, py, len;
          if (s3d) {
            px = chestOk ? chestX : W / 2;
            py = chestOk ? chestY : H / 2;
            len = 210;
          } else {
            px = player.x * zoom + ox;
            py = player.y * zoom + oy - 85 * zoom;
            len = Math.max(84, 220 * zoom);
          }
          drawAimLine(ctx, px, py, Math.atan2(ba.dy, ba.dx), len, time);
        }
      }
    } else {
      // Desktop arcane sigil reticle
      const mx = input.mouse.x, my = input.mouse.y;
      ctx.save();
      ctx.translate(mx, my);
      // Gold OSRS crosshair: four ticks, a thin ring and a bright centre dot.
      ctx.strokeStyle = 'rgba(40,26,10,0.75)';
      ctx.lineWidth = 4.4;
      ctx.beginPath();
      ctx.moveTo(-16, 0); ctx.lineTo(-5, 0);
      ctx.moveTo(5, 0); ctx.lineTo(16, 0);
      ctx.moveTo(0, -16); ctx.lineTo(0, -5);
      ctx.moveTo(0, 5); ctx.lineTo(0, 16);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,214,128,0.95)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-16, 0); ctx.lineTo(-5, 0);
      ctx.moveTo(5, 0); ctx.lineTo(16, 0);
      ctx.moveTo(0, -16); ctx.lineTo(0, -5);
      ctx.moveTo(0, 5); ctx.lineTo(0, 16);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,236,190,0.85)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(0, 0, 4.6, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(255,236,190,0.95)';
      ctx.beginPath(); ctx.arc(0, 0, 1.7, 0, TAU); ctx.fill();
      ctx.restore();
    }

    // Hit marker: an arcane sigil burst around the reticle on desktop, around
    // the raider on touch.
    if (hitT > 0) {
      const mhx = touch ? (s3d && chestOk ? chestX : player.x * zoom + ox) : input.mouse.x;
      const mhy = touch ? (s3d && chestOk ? chestY : player.y * zoom + oy) : input.mouse.y;
      const k = hitT / (hitKill ? 0.34 : 0.18);
      const spread = hitKill ? 13 : 9;
      const len = hitKill ? 8 : 6;
      ctx.save();
      ctx.translate(mhx, mhy);
      ctx.globalAlpha = Math.min(1, k * 1.4);
      ctx.strokeStyle = hitKill ? '#ff8f4a' : '#ffe9c9';
      ctx.lineWidth = hitKill ? 2.8 : 2.2;
      ctx.lineCap = 'round';
      for (let q = 0; q < 4; q++) {
        const a = Math.PI / 4 + q * Math.PI / 2;
        const c = Math.cos(a), s = Math.sin(a);
        ctx.beginPath();
        ctx.moveTo(c * spread, s * spread);
        ctx.lineTo(c * (spread + len), s * (spread + len));
        ctx.stroke();
      }
      if (hitKill) {
        // Violet rune diamond seals the kill mark.
        const r = spread + len + 3;
        ctx.strokeStyle = 'rgba(190,165,255,0.85)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r, 0);
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Deep crimson damage vignette, low-health pulse border and directional hit arc.
  function drawDamageOverlay(ctx, W, H, cam, player, time) {
    const hurt = player.hurtFlash || 0;
    const hpFrac = player.maxHp > 0 ? player.hp / player.maxHp : 0;
    const low = player.alive && hpFrac < 0.35 ? (0.35 - hpFrac) / 0.35 : 0;
    const pulse = low > 0 ? (0.55 + 0.45 * Math.sin(time * 6)) : 0;
    const a = Math.min(0.82, hurt * 0.68 + low * pulse * 0.45);
    if (a > 0.01) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.26, W / 2, H / 2, Math.max(W, H) * 0.74);
      g.addColorStop(0, 'rgba(180,20,34,0)');
      g.addColorStop(0.72, 'rgba(176,18,32,' + (a * 0.4).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(160,14,28,' + a.toFixed(3) + ')');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    // Low-health heartbeat border: a thin pulsing crimson frame creeping in.
    if (low > 0.02) {
      const p = 0.5 + 0.5 * Math.sin(time * 6);
      const inset = 1 + 2 * (1 - p) * low;
      const ba = low * (0.35 + 0.35 * p);
      ctx.save();
      ctx.strokeStyle = 'rgba(196,28,42,' + ba.toFixed(3) + ')';
      ctx.lineWidth = 5;
      ctx.strokeRect(inset, inset, W - inset * 2, H - inset * 2);
      ctx.strokeStyle = 'rgba(255,118,98,' + (ba * 0.5).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.strokeRect(inset + 4, inset + 4, W - inset * 2 - 8, H - inset * 2 - 8);
      ctx.restore();
    }
    // Brief ember-hot flash ring on a fresh hit.
    if (hurt > 0.5) {
      const hk = (hurt - 0.5) / 0.5;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,170,130,' + (0.35 * hk).toFixed(3) + ')';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.ellipse(W / 2, H / 2, W * 0.46, H * 0.42, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    if (player.hitDirT > 0 && player.alive) {
      let px, py;
      if (RS.Scene3D && RS.Scene3D.ready) {
        const ps = RS.Scene3D.playerScreen(player);
        if (ps.ok) {
          px = ps.x;
          py = ps.feetY - (ps.feetY - ps.headY) * 0.5;
        } else {
          px = W / 2;
          py = H / 2;
        }
      } else {
        const zoom = (cam && cam.zoom) || 1;
        const cx = cam.x + cam.shakeX, cy = cam.y + cam.shakeY;
        px = W / 2 + (player.x - cx) * zoom;
        py = H / 2 + (player.y - cy) * zoom;
      }
      const k = Math.min(1, player.hitDirT / 1.2);
      // hitDir is the spell's travel direction; the attacker is behind it.
      const ang = player.hitDir + Math.PI;
      ctx.save();
      ctx.translate(px, py);
      ctx.globalCompositeOperation = 'lighter';
      const rg = ctx.createRadialGradient(0, 0, 26, 0, 0, 62);
      rg.addColorStop(0, 'rgba(190,24,36,0)');
      rg.addColorStop(1, 'rgba(190,24,36,' + (0.58 * k).toFixed(3) + ')');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 62, ang - 0.42, ang + 0.42);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,146,112,' + (0.9 * k).toFixed(3) + ')';
      ctx.lineWidth = 3.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, 46, ang - 0.32, ang + 0.32);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,230,200,' + (0.55 * k).toFixed(3) + ')';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 38, ang - 0.2, ang + 0.2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Warm additive light pools around campfires and braziers (screen space).
  // Drawn after the fog so flames push through the dusk haze; deterministic
  // flicker keeps it alive without allocations beyond the gradient.
  function drawFireGlows(ctx, W, H, dpr, world, cam, ox, oy, time, zoom) {
    if (!world || !world.fireProps) return;
    const fires = world.fireProps;
    if (!fires.length) return;
    const z = zoom || (cam && cam.zoom) || 1;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < fires.length; i++) {
      const f = fires[i];
      const sx = f.x * z + ox, sy = f.y * z + oy;
      const r = (f.smokeBig ? 128 : (f.fireType === 'campfire' ? 78 : 62)) * z;
      if (sx < -r || sx > W + r || sy < -r - 40 || sy > H + r) continue;
      const cy = f.fireType === 'campfire' ? sy - 12 * z : sy - 30 * z;
      const flick = 0.9 + 0.06 * Math.sin(time * 8.3 + i * 1.7) + 0.05 * Math.sin(time * 15.7 + i * 2.9);
      const rr = r * (0.96 + 0.04 * Math.sin(time * 5.3 + i));
      const g = ctx.createRadialGradient(sx, cy, 2, sx, cy, rr);
      g.addColorStop(0, 'rgba(255,176,80,' + (0.20 * flick).toFixed(3) + ')');
      g.addColorStop(0.32, 'rgba(255,140,52,' + (0.11 * flick).toFixed(3) + ')');
      g.addColorStop(0.68, 'rgba(220,90,30,0.05)');
      g.addColorStop(1, 'rgba(200,70,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(sx, cy, rr, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  // Soft smoke puff sprite shared by every smoke plume.
  let smokeSprite = null;
  function getSmokeSprite() {
    if (smokeSprite) return smokeSprite;
    const cv = document.createElement('canvas');
    cv.width = 96;
    cv.height = 96;
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(48, 48, 0, 48, 48, 48);
    g.addColorStop(0, 'rgba(228,220,204,0.52)');
    g.addColorStop(0.38, 'rgba(205,196,178,0.40)');
    g.addColorStop(0.72, 'rgba(170,162,148,0.18)');
    g.addColorStop(1, 'rgba(140,132,120,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(48, 48, 48, 0, TAU);
    c.fill();
    smokeSprite = cv;
    return cv;
  }

  // Landmark FX drawn after the fog so smoke plumes, shrine beacon beams,
  // cave mouth glows and watchtower beacons read from far away:
  //   - campfires/braziers flagged `smoke`/`smokeBig` puff drifting smoke
  //   - lit shrines emit a pulsing golden loot-beam column
  //   - cave mouths pulse with a soft coloured glow
  //   - watchtower crowns glow with a warm beacon halo
  function drawLandmarkFx(ctx, W, H, dpr, world, cam, ox, oy, time, zoom) {
    if (!world) return;
    const z = zoom || (cam && cam.zoom) || 1;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const fires = world.fireProps || [];
    const sprite = getSmokeSprite();
    for (let i = 0; i < fires.length; i++) {
      const f = fires[i];
      if (!f.smoke) continue;
      const sx = f.x * z + ox, sy = f.y * z + oy;
      const big = f.smokeBig;
      const plumeH = (big ? 300 : 150) * z;
      const spread = (big ? 42 : 22) * z;
      const puffs = big ? 9 : 5;
      if (sx < -140 || sx > W + 140 || sy < -plumeH - 60 || sy > H + 160 + plumeH) continue;
      const baseY = sy - (f.fireType === 'campfire' ? 18 : 38) * z;
      const seed = (f.x * 0.013 + f.y * 0.007) % 6.283;
      const speed = big ? 0.11 : 0.17;
      ctx.globalCompositeOperation = 'source-over';
      for (let k = 0; k < puffs; k++) {
        const life = (time * speed + k / puffs) % 1;
        if (life < 0.001) continue;
        const rise = life * life * 0.35 + life * 0.65;
        const drift = Math.sin(life * 3.4 + seed + k * 1.31) * spread * (0.25 + life * 0.9)
          + life * spread * 0.5;
        const r = (big ? (16 + life * 46) : (10 + life * 28)) * z;
        const fadeIn = Math.min(1, life * 6);
        const a = (1 - life) * fadeIn * (big ? 0.62 : 0.48);
        ctx.globalAlpha = a;
        ctx.drawImage(sprite, sx + drift - r, baseY - rise * plumeH - r, r * 2, r * 2);
      }
    }
    ctx.globalAlpha = 1;

    const fx = world.landmarkFx || [];
    for (let i = 0; i < fx.length; i++) {
      const e = fx[i];
      const sx = e.x * z + ox, sy = e.y * z + oy;
      const tall = e.type === 'tower' ? 620 * z : 0;
      if (sx < -220 || sx > W + 220 || sy < -480 || sy > H + 240 + tall) continue;
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.1 + i * 1.7);
      if (e.type === 'shrine') {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const poolR = 74 * z;
        const pg = ctx.createRadialGradient(sx, sy - 6 * z, 0, sx, sy - 6 * z, poolR);
        pg.addColorStop(0, hexA(e.color, 0.36 + 0.1 * pulse));
        pg.addColorStop(0.4, hexA(e.color, 0.16));
        pg.addColorStop(1, hexA(e.color, 0));
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.ellipse(sx, sy - 6 * z, poolR, poolR * 0.5, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
        const assets = RS.Assets;
        if (assets && assets.drawTintedAnim) {
          const beamBaseY = sy - 30 * z;
          ctx.save();
          ctx.globalAlpha = 0.42 + 0.18 * pulse;
          assets.drawTintedAnim(ctx, 'fx-lootbeam', e.color, sx, beamBaseY, {
            scale: 1.05 * z, t: time * 0.7 + i * 0.37, alpha: 1,
          });
          ctx.restore();
          ctx.save();
          ctx.globalAlpha = 0.32 + 0.16 * pulse;
          assets.drawTintedAnim(ctx, 'fx-lootbeam', '#fff2c4', sx, beamBaseY, {
            scale: 0.68 * z, t: time * 0.9 + 0.5 + i * 0.37, alpha: 1,
          });
          ctx.restore();
        }
      } else if (e.type === 'tower') {
        const topScreenY = (e.topY || e.y - 590) * z + oy;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const flick = 0.86 + 0.1 * Math.sin(time * 6.3 + i * 1.1) + 0.06 * Math.sin(time * 11.7 + i * 2.3);
        const haloR = 62 * z;
        const hg = ctx.createRadialGradient(sx, topScreenY, 0, sx, topScreenY, haloR);
        hg.addColorStop(0, 'rgba(255,226,150,' + (0.5 * flick).toFixed(3) + ')');
        hg.addColorStop(0.34, 'rgba(255,178,80,' + (0.24 * flick).toFixed(3) + ')');
        hg.addColorStop(1, 'rgba(255,140,40,0)');
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.arc(sx, topScreenY, haloR, 0, TAU);
        ctx.fill();
        const coreR = 17 * z;
        const cg = ctx.createRadialGradient(sx, topScreenY, 0, sx, topScreenY, coreR);
        cg.addColorStop(0, 'rgba(255,244,200,' + (0.7 * flick).toFixed(3) + ')');
        cg.addColorStop(0.5, 'rgba(255,200,110,' + (0.32 * flick).toFixed(3) + ')');
        cg.addColorStop(1, 'rgba(255,160,60,0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(sx, topScreenY, coreR, 0, TAU);
        ctx.fill();
        ctx.restore();
      } else if (e.type === 'cave') {
        // Far-visible entrance landmark: a pulsing coloured beam column rising
        // from the mouth plus a broad glow pool so the cave reads from afar.
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const poolR = 104 * z;
        const pg = ctx.createRadialGradient(sx, sy + 4 * z, 0, sx, sy + 4 * z, poolR);
        pg.addColorStop(0, hexA(e.color, 0.28 + 0.14 * pulse));
        pg.addColorStop(0.5, hexA(e.color, 0.12));
        pg.addColorStop(1, hexA(e.color, 0));
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.ellipse(sx, sy + 4 * z, poolR, poolR * 0.6, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
        const assets = RS.Assets;
        if (assets && assets.drawTintedAnim) {
          const beamBaseY = sy - 16 * z;
          ctx.save();
          ctx.globalAlpha = 0.30 + 0.16 * pulse;
          assets.drawTintedAnim(ctx, 'fx-lootbeam', e.color, sx, beamBaseY, {
            scale: 0.86 * z, t: time * 0.75 + i * 0.29, alpha: 1,
          });
          ctx.restore();
          ctx.save();
          ctx.globalAlpha = 0.24 + 0.12 * pulse;
          assets.drawTintedAnim(ctx, 'fx-lootbeam', '#fff6d8', sx, beamBaseY, {
            scale: 0.52 * z, t: time * 0.95 + 0.4 + i * 0.29, alpha: 1,
          });
          ctx.restore();
        }
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.translate(sx, sy - 56 * z);
        ctx.scale(1, 0.68);
        const glowR = 98 * z;
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, glowR);
        const a = 0.24 + 0.12 * pulse;
        g.addColorStop(0, hexA(e.color, a));
        g.addColorStop(0.55, hexA(e.color, a * 0.45));
        g.addColorStop(1, hexA(e.color, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, glowR, 0, TAU);
        ctx.fill();
        ctx.restore();
      } else if (e.type === 'exit' || e.type === 'stairs_down' || e.type === 'stairs_up' || e.type === 'hidden_exit') {
        // Dungeon portals (exit gate, stairs down/up, hidden exit): glowing beam column + label.
        const isSealedHidden = e.type === 'hidden_exit' && world.hiddenExit && world.hiddenExit.sealed;
        const beamCol = isSealedHidden ? '#6b7d75' : e.color;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const poolR = 80 * z;
        const pg = ctx.createRadialGradient(sx, sy, 0, sx, sy, poolR);
        pg.addColorStop(0, hexA(beamCol, (isSealedHidden ? 0.12 : 0.28) + 0.10 * pulse));
        pg.addColorStop(0.5, hexA(e.color, 0.12));
        pg.addColorStop(1, hexA(e.color, 0));
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.ellipse(sx, sy, poolR, poolR * 0.55, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
        const assets = RS.Assets;
        if (assets && assets.drawTintedAnim) {
          const beamBaseY = sy - 30 * z;
          ctx.save();
          ctx.globalAlpha = 0.34 + 0.16 * pulse;
          assets.drawTintedAnim(ctx, 'fx-lootbeam', e.color, sx, beamBaseY, {
            scale: 0.95 * z, t: time * 0.7 + i * 0.37, alpha: 1,
          });
          ctx.restore();
          ctx.save();
          ctx.globalAlpha = 0.28 + 0.14 * pulse;
          assets.drawTintedAnim(ctx, 'fx-lootbeam', '#fff2c4', sx, beamBaseY, {
            scale: 0.62 * z, t: time * 0.9 + 0.5 + i * 0.37, alpha: 1,
          });
          ctx.restore();
        }
        // Floating EXIT label just off the arch (screen space, on top of props
        // and actors) so the way out reads clearly from anywhere in the hall.
        const lx = sx + 120 * z, ly = sy - 130 * z;
        if (lx > 16 && lx < W - 16 && ly > 16 && ly < H - 16) {
          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = '700 12px Georgia, serif';
          ctx.lineWidth = 3.4;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = 'rgba(18,12,4,0.92)';
          const pillTxt = e.type === 'stairs_down' ? 'STAIRS DOWN'
            : (e.type === 'stairs_up' ? 'STAIRS UP'
            : (e.type === 'hidden_exit' ? (isSealedHidden ? 'SEALED EXIT' : 'HIDDEN EXIT') : 'EXIT'));
          ctx.strokeText(pillTxt, lx, ly);
          ctx.fillStyle = isSealedHidden ? '#a8b8b0' : (e.color || '#ffe9a8');
          ctx.fillText(pillTxt, lx, ly);
          ctx.restore();
        }
      }
    }
    if (RS.WorldRiskLayout && RS.WorldRiskLayout.draw2D) RS.WorldRiskLayout.draw2D(ctx, world, cam, time);
    ctx.restore();
  }

  RS.Render = {
    resize,
    drawFireGlows,
    drawLandmarkFx,
    drawFog,
    drawVignette,
    drawAtmosphere,
    drawZones,
    drawLairs,
    drawHotZones,
    updateParticles,
    drawParticles,
    resetParticles,
    spawnDust,
    burstEmbers,
    spawnLevelUpBurst,
    spawnSparks,
    spawnSparkFan,
    spawnDebris,
    spawnGlint,
    spawnWallImpact,
    spawnMetalImpact,
    spawnConstructImpact: spawnMetalImpact,
    spawnSmoke,
    spawnCastFlash,
    spawnExplosion,
    spawnShockwave,
    spawnBlood,
    spawnFloat,
    drawFloats,
    getFloatRects: function () { return floatRects; },
    registerHit,
    hitStop,
    hitStopTick,
    hitStopActive,
    resetHitStop,
    drawDamageOverlay,
    drawHudOverlay,
  };
})();
