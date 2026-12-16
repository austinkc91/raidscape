// Raidscape — dynamic rendering: extraction zones, fog, particles, HUD overlay.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;
  const CFG = RS.CFG;
  const TAU = U.TAU;
  const FONT_MONO = 'ui-monospace, Menlo, Consolas, monospace';
  const FONT_SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif';

  // ---------- fog-of-war / vision cone (offscreen canvas) ----------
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

  function drawFog(ctx, W, H, dpr, hx, hy) {
    if (!fctx || fogW !== W || fogH !== H || fogDpr !== dpr) resize(W, H, dpr);
    fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fctx.clearRect(0, 0, W, H);
    fctx.fillStyle = 'rgba(5, 8, 12, 0.62)';
    fctx.fillRect(0, 0, W, H);
    fctx.globalCompositeOperation = 'destination-out';
    const r = U.clamp(Math.min(W, H) * 0.74, 300, 500);
    const g = fctx.createRadialGradient(hx, hy, 0, hx, hy, r);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.42, 'rgba(0,0,0,0.94)');
    g.addColorStop(0.75, 'rgba(0,0,0,0.46)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    fctx.fillStyle = g;
    fctx.beginPath();
    fctx.arc(hx, hy, r, 0, TAU);
    fctx.fill();
    fctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(fog, 0, 0, W, H);
  }

  function drawVignette(ctx, W, H) {
    const key = W + 'x' + H;
    if (key !== vigKey || !vigGrad) {
      vigKey = key;
      vigGrad = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.36, W / 2, H / 2, Math.max(W, H) * 0.8);
      vigGrad.addColorStop(0, 'rgba(0,0,0,0)');
      vigGrad.addColorStop(1, 'rgba(0,0,0,0.56)');
    }
    ctx.fillStyle = vigGrad;
    ctx.fillRect(0, 0, W, H);
  }

  // ---------- particles (fixed pool, no per-frame allocation) ----------
  // kinds: 0 dust, 1 ember, 2 spark streak, 3 smoke, 4 flash, 5 blood, 6 shockwave ring
  const MAXP = 360;
  const parts = [];
  for (let i = 0; i < MAXP; i++) {
    parts.push({ active: false, kind: 0, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 2, alpha: 1, rot: 0, col: 0 });
  }
  let pcur = 0;

  function spawnPart(kind, x, y, vx, vy, life, size, alpha, col) {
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
      return p;
    }
    return null;
  }

  function resetParticles() {
    for (let i = 0; i < MAXP; i++) parts[i].active = false;
    for (let i = 0; i < MAXF; i++) floats[i].active = false;
    hitT = 0;
    hitKill = false;
  }

  function spawnSparks(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = 90 + Math.random() * 260;
      spawnPart(2, x, y, Math.cos(a) * sp, Math.sin(a) * sp,
        0.16 + Math.random() * 0.22, 1.4 + Math.random() * 1.4, 1, color === '#ffb066' ? 1 : 0);
    }
  }

  function spawnSmoke(x, y, ang, spd) {
    const a = ang + (Math.random() - 0.5) * 0.8;
    spawnPart(3, x, y, Math.cos(a) * spd * (0.5 + Math.random() * 0.6), Math.sin(a) * spd * (0.5 + Math.random() * 0.6),
      0.7 + Math.random() * 0.7, 7 + Math.random() * 7, 0.34);
  }

  function spawnMuzzle(x, y, ang, scale) {
    const s = scale || 1;
    spawnPart(4, x, y, Math.cos(ang) * 30 * s, Math.sin(ang) * 30 * s, 0.07, 13 * s, 0.95, ang);
    for (let i = 0; i < 2; i++) {
      const a = ang + (Math.random() - 0.5) * 0.7;
      const sp = 60 + Math.random() * 140;
      spawnPart(2, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.12 + Math.random() * 0.1, 1.2, 1, 0);
    }
    spawnPart(3, x + Math.cos(ang) * 6, y + Math.sin(ang) * 6, Math.cos(ang) * 40, Math.sin(ang) * 40, 0.45, 4.5, 0.22);
  }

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
  }

  function spawnShockwave(x, y, radius) {
    spawnPart(6, x, y, 0, 0, 0.38, radius, 0.9);
  }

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
  for (let i = 0; i < MAXF; i++) {
    floats.push({ active: false, text: '', x: 0, y: 0, vy: 0, life: 0, maxLife: 1, color: '#fff', size: 13 });
  }
  let fcur = 0;

  function spawnFloat(text, x, y, color, size) {
    for (let k = 0; k < MAXF; k++) {
      fcur = (fcur + 1) % MAXF;
      const f = floats[fcur];
      if (f.active) continue;
      f.active = true;
      f.text = text;
      f.x = x; f.y = y;
      f.vy = -42;
      f.life = 0.7; f.maxLife = 0.7;
      f.color = color || '#fff';
      f.size = size || 13;
      return f;
    }
    return null;
  }

  function drawFloats(ctx) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < MAXF; i++) {
      const f = floats[i];
      if (!f.active) continue;
      const frac = f.life / f.maxLife;
      const alpha = Math.min(1, frac * 2.2);
      const scale = 1 + (1 - frac) * 0.25;
      ctx.globalAlpha = alpha;
      ctx.font = '800 ' + Math.round(f.size * scale) + 'px ui-monospace, Menlo, Consolas, monospace';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(6,9,13,0.85)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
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
    if (hitT > 0) hitT = Math.max(0, hitT - dt);
    if (raid && raid.state === 'active') {
      for (let zi = 0; zi < raid.zones.length; zi++) {
        const z = raid.zones[zi];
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

  function drawParticles(ctx, time) {
    for (let i = 0; i < MAXP; i++) {
      const p = parts[i];
      if (!p.active) continue;
      const f = Math.max(0, p.life / p.maxLife);
      if (p.kind === 0) {
        ctx.fillStyle = 'rgba(175,196,214,' + (p.alpha * f).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.7 + 0.7 * (1 - f)), 0, TAU);
        ctx.fill();
      } else if (p.kind === 1) {
        const fl = 0.62 + 0.38 * Math.sin(time * 13 + p.rot * 7);
        const g = Math.floor(140 + 60 * fl);
        const b = Math.floor(64 + 46 * fl);
        ctx.fillStyle = 'rgba(255,' + g + ',' + b + ',' + (p.alpha * Math.min(1, f * 1.7) * fl).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.55 + 0.7 * f), 0, TAU);
        ctx.fill();
      } else if (p.kind === 2) {
        const sp = Math.hypot(p.vx, p.vy);
        const tx = sp > 1 ? p.x - (p.vx / sp) * (6 + p.size * 3) : p.x;
        const ty = sp > 1 ? p.y - (p.vy / sp) * (6 + p.size * 3) : p.y;
        ctx.strokeStyle = p.col === 1
          ? 'rgba(255,176,102,' + (p.alpha * f).toFixed(3) + ')'
          : 'rgba(255,224,160,' + (p.alpha * f).toFixed(3) + ')';
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      } else if (p.kind === 3) {
        const r = p.size * (1 + (1 - f) * 1.6);
        ctx.fillStyle = 'rgba(58,66,78,' + (p.alpha * f).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TAU);
        ctx.fill();
      } else if (p.kind === 4) {
        const r = p.size * (0.55 + 0.55 * (1 - f));
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        const a = p.alpha * f;
        g.addColorStop(0, 'rgba(255,248,225,' + (a).toFixed(3) + ')');
        g.addColorStop(0.35, 'rgba(255,190,100,' + (a * 0.85).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(255,120,50,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TAU);
        ctx.fill();
      } else if (p.kind === 5) {
        ctx.fillStyle = 'rgba(190,38,46,' + (p.alpha * Math.min(1, f * 1.6)).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.6 + 0.5 * f), 0, TAU);
        ctx.fill();
      } else if (p.kind === 6) {
        const r = p.size * (0.3 + 0.7 * (1 - f));
        ctx.strokeStyle = 'rgba(255,196,130,' + (p.alpha * f * f).toFixed(3) + ')';
        ctx.lineWidth = 2 + 7 * f;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,235,' + (p.alpha * f * f * 0.7).toFixed(3) + ')';
        ctx.lineWidth = 1 + 2 * f;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 0.86, 0, TAU);
        ctx.stroke();
      }
    }
  }

  // ---------- extraction zones (world space) ----------
  function drawZones(ctx, raid, time) {
    for (let i = 0; i < raid.zones.length; i++) {
      const z = raid.zones[i];
      const active = raid.activeZone === z;
      const seedA = (i + 1) * 1.7;
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.3 + seedA);
      ctx.save();
      ctx.translate(z.x, z.y);

      // soft glow
      const g = ctx.createRadialGradient(0, 0, z.radius * 0.3, 0, 0, z.radius * 1.28);
      g.addColorStop(0, 'rgba(255,138,61,' + (0.05 + 0.05 * pulse + (active ? 0.1 : 0)).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,138,61,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, z.radius * 1.28, 0, TAU); ctx.fill();

      // main ring
      ctx.strokeStyle = 'rgba(255,150,70,' + (0.55 + 0.3 * pulse).toFixed(3) + ')';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, z.radius, 0, TAU); ctx.stroke();

      // rotating dashed inner ring
      ctx.save();
      ctx.rotate(time * 0.4 + seedA);
      ctx.strokeStyle = 'rgba(255,190,130,' + (0.35 + 0.22 * pulse).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.setLineDash([14, 12]);
      ctx.beginPath(); ctx.arc(0, 0, z.radius - 11, 0, TAU); ctx.stroke();
      ctx.restore();

      // four corner ticks
      ctx.save();
      ctx.rotate(-time * 0.22);
      ctx.strokeStyle = 'rgba(255,170,100,0.75)';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2 + Math.PI / 4;
        ctx.beginPath();
        ctx.arc(0, 0, z.radius + 7, a - 0.16, a + 0.16);
        ctx.stroke();
      }
      ctx.restore();

      // progress fill + arc
      if (z.progress > 0) {
        const frac = Math.min(1, z.progress / CFG.extractTime);
        ctx.fillStyle = 'rgba(255,138,61,' + (0.10 + 0.18 * frac).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(0, 0, z.radius - 3, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#ffc07a';
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, z.radius, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,240,220,0.7)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, z.radius, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
        ctx.stroke();
      }

      // letter glyph
      ctx.fillStyle = 'rgba(255,160,90,' + (0.18 + 0.12 * pulse).toFixed(3) + ')';
      ctx.font = '900 72px ' + FONT_MONO;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(z.code, 0, 0);
      ctx.restore();
    }
  }

  // ---------- HUD overlay (screen space) ----------
  function distLabel(z, player) {
    const d = Math.max(0, Math.hypot(z.x - player.x, z.y - player.y) - z.radius);
    return Math.max(0, Math.round(d * CFG.metersPerPx)) + 'm';
  }

  function drawZoneTag(ctx, W, x, sy, radius, z, distText, active, topLimit) {
    const label = z.name.toUpperCase();
    ctx.font = '700 11px ' + FONT_SANS;
    const tw = ctx.measureText(label).width;
    ctx.font = '700 11px ' + FONT_MONO;
    const dw = ctx.measureText(distText).width;
    const w = 30 + tw + 8 + dw + 10;
    const h = 26;
    const bx = U.clamp(x - w / 2, 8, W - w - 8);
    // Prefer sitting above the zone; flip below when the top HUD would cover it.
    let by = sy - radius - 24 - h;
    let below = false;
    if (by < topLimit) {
      below = true;
      by = sy + radius + 16;
    }
    const px = U.clamp(x, bx + 12, bx + w - 12);
    ctx.save();
    ctx.fillStyle = 'rgba(10,15,21,0.84)';
    ctx.strokeStyle = active ? 'rgba(255,138,61,0.95)' : 'rgba(255,138,61,0.48)';
    ctx.lineWidth = 1.5;
    U.roundRect(ctx, bx, by, w, h, 7);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    if (below) {
      ctx.moveTo(px - 6, by + 1);
      ctx.lineTo(px, by - 7);
      ctx.lineTo(px + 6, by + 1);
    } else {
      ctx.moveTo(px - 6, by + h - 1);
      ctx.lineTo(px, by + h + 7);
      ctx.lineTo(px + 6, by + h - 1);
    }
    ctx.closePath();
    ctx.fill();
    const cg = ctx.createLinearGradient(0, by + 5, 0, by + 21);
    cg.addColorStop(0, '#ffa25e');
    cg.addColorStop(1, '#f07d2c');
    ctx.fillStyle = cg;
    U.roundRect(ctx, bx + 6, by + 5, 17, 16, 4);
    ctx.fill();
    ctx.fillStyle = '#1a0f06';
    ctx.font = '800 11px ' + FONT_MONO;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(z.code, bx + 14.5, by + 13.5);
    ctx.fillStyle = '#eef4fa';
    ctx.font = '700 11px ' + FONT_SANS;
    ctx.textAlign = 'left';
    ctx.fillText(label, bx + 29, by + 13.5);
    ctx.fillStyle = '#ffb066';
    ctx.font = '700 11px ' + FONT_MONO;
    ctx.textAlign = 'right';
    ctx.fillText(distText, bx + w - 9, by + 13.5);
    ctx.restore();
  }

  function drawEdgeArrow(ctx, W, H, z, sx, sy, distText, active, time, compact, bottomInset, panel) {
    const cx = W / 2, cy = H / 2;
    let dx = sx - cx, dy = sy - cy;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const l = 36, r = W - 36, t = panel.top, b = H - bottomInset;
    let s = 1e9;
    if (dx > 0.0001) s = Math.min(s, (r - cx) / dx);
    else if (dx < -0.0001) s = Math.min(s, (l - cx) / dx);
    if (dy > 0.0001) s = Math.min(s, (b - cy) / dy);
    else if (dy < -0.0001) s = Math.min(s, (t - cy) / dy);
    if (!isFinite(s) || s < 0) s = Math.min(r - cx, b - cy);
    let px = cx + dx * s, py = cy + dy * s;

    // keep clear of the top-right minimap + extraction panel and the timer
    const panelW = panel.w;
    const panelH = panel.h;
    if (px > W - panelW && py < panelH) py = panelH;
    const timerHalf = compact ? 68 : 92;
    if (py < panel.timerBottom && Math.abs(px - cx) < timerHalf + 28) py = panel.timerBottom;
    px = U.clamp(px, l, r);
    py = U.clamp(py, t, b);

    ctx.save();
    ctx.translate(px, py);
    const ang = Math.atan2(dy, dx);
    const pulse = 0.5 + 0.5 * Math.sin(time * 3 + z.x * 0.01);
    // arrow head outside badge
    ctx.save();
    ctx.rotate(ang);
    ctx.fillStyle = active ? '#ffc07a' : 'rgba(255,150,75,' + (0.78 + 0.22 * pulse).toFixed(3) + ')';
    ctx.beginPath();
    ctx.moveTo(34, 0);
    ctx.lineTo(16, -9);
    ctx.lineTo(20.5, 0);
    ctx.lineTo(16, 9);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // badge
    ctx.fillStyle = 'rgba(10,15,21,0.9)';
    ctx.beginPath(); ctx.arc(0, 0, 16, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,138,61,' + (0.55 + 0.35 * pulse).toFixed(3) + ')';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffb066';
    ctx.font = '800 13px ' + FONT_MONO;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(z.code, 0, 1);
    // distance pill, pulled inward
    const off = 40;
    ctx.font = '700 10px ' + FONT_MONO;
    const tw = ctx.measureText(distText).width + 14;
    const tx = U.clamp(-dx * off, -px + tw / 2 + 6, W - px - tw / 2 - 6);
    const ty = U.clamp(-dy * off, -py + 16, H - py - 16);
    ctx.fillStyle = 'rgba(10,15,21,0.84)';
    U.roundRect(ctx, tx - tw / 2, ty - 9, tw, 18, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,138,61,0.28)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#dbe6f0';
    ctx.font = '700 10px ' + FONT_MONO;
    ctx.fillText(distText, tx, ty + 0.5);
    ctx.restore();
  }

  function drawStick(ctx, ox, oy, stick, label, color, ghost) {
    const R = RS.INPUT_STICK_RADIUS || 54;
    ctx.save();
    ctx.globalAlpha = ghost ? 0.85 : 1;
    ctx.fillStyle = 'rgba(10,15,21,0.32)';
    ctx.beginPath(); ctx.arc(ox, oy, R + 4, 0, TAU); ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ox, oy, R, 0, TAU); ctx.stroke();
    // inner tick marks
    ctx.strokeStyle = 'rgba(220,235,250,0.16)';
    ctx.lineWidth = 1.5;
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(ox + Math.cos(a) * (R - 7), oy + Math.sin(a) * (R - 7));
      ctx.lineTo(ox + Math.cos(a) * (R - 1), oy + Math.sin(a) * (R - 1));
      ctx.stroke();
    }
    let kx = ox, ky = oy;
    if (!ghost && stick.mag > 0) {
      const m = Math.min(1, stick.mag / R);
      kx = ox + (stick.dx / stick.mag) * R * m;
      ky = oy + (stick.dy / stick.mag) * R * m;
    }
    ctx.fillStyle = ghost ? 'rgba(255,138,61,0.12)' : 'rgba(255,138,61,0.30)';
    ctx.beginPath(); ctx.arc(kx, ky, 22, 0, TAU); ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(kx, ky, 22, 0, TAU); ctx.stroke();
    if (ghost) {
      ctx.fillStyle = 'rgba(215,228,242,0.55)';
      ctx.font = '700 9.5px ' + FONT_MONO;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, ox, oy + 1);
    }
    ctx.restore();
  }

  function drawHudOverlay(ctx, W, H, dpr, raid, player, cam, input, time) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const compact = W <= 560;
    const touch = input.isTouchUI();
    const cx = cam.x + cam.shakeX, cy = cam.y + cam.shakeY;
    const ox = W / 2 - cx, oy = H / 2 - cy;
    const az = raid.activeZone;
    const extracting = !!(az && (az.inside || az.progress > 0.02));
    const short = H < 500;
    const bottomInset = touch ? Math.min(190, Math.max(96, H * 0.42)) : 78;
    const panel = compact
      ? { top: 106, w: 158, h: 206, timerBottom: 98 }
      : (short
        ? { top: 118, w: 168, h: 178, timerBottom: 84 }
        : { top: 156, w: 200, h: 234, timerBottom: 98 });

    for (let i = 0; i < raid.zones.length; i++) {
      const z = raid.zones[i];
      const sx = z.x + ox, sy = z.y + oy;
      const active = raid.activeZone === z;
      const dist = distLabel(z, player);
      const onScreen = sx > 24 && sx < W - 24 && sy > 116 && sy < H - 44;
      if (onScreen) {
        drawZoneTag(ctx, W, sx, sy, z.radius, z, dist, active, compact ? 104 : (short ? 92 : 132));
      } else if (!extracting) {
        // While extracting the prompt owns the bottom of the screen; skip arrows then.
        drawEdgeArrow(ctx, W, H, z, sx, sy, dist, active, time, compact, bottomInset, panel);
      }
    }

    if (input.isTouchUI()) {
      const bottom = H - 104;
      if (input.left.active) drawStick(ctx, input.left.ox, input.left.oy, input.left, 'MOVE', 'rgba(215,228,242,0.6)', false);
      else drawStick(ctx, 78, bottom, input.left, 'MOVE', 'rgba(215,228,242,0.28)', true);
      if (input.right.active) drawStick(ctx, input.right.ox, input.right.oy, input.right, 'AIM', 'rgba(255,150,75,0.75)', false);
      else drawStick(ctx, W - 78, bottom, input.right, 'AIM', 'rgba(255,150,75,0.42)', true);
    } else {
      // desktop crosshair
      const mx = input.mouse.x, my = input.mouse.y;
      ctx.save();
      ctx.translate(mx, my);
      ctx.strokeStyle = 'rgba(255,170,100,0.88)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(0, 0, 8, 0, TAU); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-14, 0); ctx.lineTo(-5.5, 0);
      ctx.moveTo(5.5, 0); ctx.lineTo(14, 0);
      ctx.moveTo(0, -14); ctx.lineTo(0, -5.5);
      ctx.moveTo(0, 5.5); ctx.lineTo(0, 14);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,205,155,0.95)';
      ctx.beginPath(); ctx.arc(0, 0, 1.6, 0, TAU); ctx.fill();
      ctx.restore();
    }

    // Hit marker: around the crosshair on desktop, around the operator on touch.
    if (hitT > 0) {
      const mhx = touch ? player.x + ox : input.mouse.x;
      const mhy = touch ? player.y + oy : input.mouse.y;
      const k = hitT / (hitKill ? 0.34 : 0.18);
      const spread = hitKill ? 13 : 9;
      const len = hitKill ? 8 : 6;
      ctx.save();
      ctx.translate(mhx, mhy);
      ctx.globalAlpha = Math.min(1, k * 1.4);
      ctx.strokeStyle = hitKill ? '#ff6b5a' : '#fff1d6';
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
      ctx.restore();
    }
  }

  // Red damage vignette + directional hit arc around the operator.
  function drawDamageOverlay(ctx, W, H, cam, player, time) {
    const hurt = player.hurtFlash || 0;
    const hpFrac = player.maxHp > 0 ? player.hp / player.maxHp : 0;
    const low = player.alive && hpFrac < 0.35 ? (0.35 - hpFrac) / 0.35 : 0;
    const pulse = low > 0 ? (0.55 + 0.45 * Math.sin(time * 6)) : 0;
    const a = Math.min(0.8, hurt * 0.62 + low * pulse * 0.4);
    if (a > 0.01) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.28, W / 2, H / 2, Math.max(W, H) * 0.72);
      g.addColorStop(0, 'rgba(255,40,40,0)');
      g.addColorStop(1, 'rgba(255,36,36,' + a.toFixed(3) + ')');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    if (player.hitDirT > 0 && player.alive) {
      const cx = cam.x + cam.shakeX, cy = cam.y + cam.shakeY;
      const px = W / 2 + (player.x - cx);
      const py = H / 2 + (player.y - cy);
      const k = Math.min(1, player.hitDirT / 1.2);
      // hitDir is the bullet's travel direction; the shooter is behind it.
      const ang = player.hitDir + Math.PI;
      ctx.save();
      ctx.translate(px, py);
      ctx.globalCompositeOperation = 'lighter';
      const rg = ctx.createRadialGradient(0, 0, 26, 0, 0, 58);
      rg.addColorStop(0, 'rgba(255,70,60,0)');
      rg.addColorStop(1, 'rgba(255,70,60,' + (0.5 * k).toFixed(3) + ')');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 58, ang - 0.42, ang + 0.42);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,150,120,' + (0.85 * k).toFixed(3) + ')';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, 44, ang - 0.32, ang + 0.32);
      ctx.stroke();
      ctx.restore();
    }
  }

  RS.Render = {
    resize,
    drawFog,
    drawVignette,
    drawZones,
    updateParticles,
    drawParticles,
    resetParticles,
    spawnDust,
    burstEmbers,
    spawnSparks,
    spawnSmoke,
    spawnMuzzle,
    spawnExplosion,
    spawnShockwave,
    spawnBlood,
    spawnFloat,
    drawFloats,
    registerHit,
    drawDamageOverlay,
    drawHudOverlay,
  };
})();
