// Raidscape — OSRS / Fantasy Parchment Cartography Engine
// Renders painted parchment topography, biome watercolor washes, stylized
// mountain ridge hachures, crisp blue rivers/lakes/coastlines, cobblestone
// & dirt road networks, ornate region banners, collision-free smart labels,
// distinct fantasy POI icons, Wilderness depth contours (Lvl 1-50 & Lvl 20
// Teleblock), interactive pinch/wheel/button zoom & drag pan, and a clean
// toggleable legend tailored for desktop and iPhone landscape (844x390).
(function () {
  'use strict';

  const RS = window.RS = window.RS || {};
  const TAU = Math.PI * 2;

  function clamp(v, a, b) {
    return v < a ? a : (v > b ? b : v);
  }

  function ptX(p) { return Array.isArray(p) ? p[0] : (p ? p.x : 0); }
  function ptY(p) { return Array.isArray(p) ? p[1] : (p ? p.y : 0); }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  // Deterministic pseudo-random for parchment grain & mountain hachures.
  function hash2(x, y) {
    let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
    n = (n ^ (n >>> 13)) * 1274126177;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }

  // Biome parchment watercolor palettes (warm, muted cartographic washes).
  const BIOME_PALETTES = {
    isle:      { fill: 'rgba(132, 152, 92, 0.34)',  stroke: 'rgba(84, 100, 56, 0.45)',  banner: '#f5e4b8', accent: '#c9a65a' },
    haven:     { fill: 'rgba(154, 168, 104, 0.32)', stroke: 'rgba(112, 118, 66, 0.44)', banner: '#fff0c2', accent: '#d8b45c' },
    woods:     { fill: 'rgba(104, 136, 78, 0.38)',  stroke: 'rgba(66, 92, 48, 0.48)',   banner: '#e4f0c8', accent: '#8cb86c' },
    pines:     { fill: 'rgba(84, 118, 86, 0.40)',   stroke: 'rgba(52, 78, 56, 0.50)',   banner: '#d6ebd8', accent: '#76ad82' },
    oldwood:   { fill: 'rgba(84, 118, 86, 0.40)',   stroke: 'rgba(52, 78, 56, 0.50)',   banner: '#d6ebd8', accent: '#76ad82' },
    highlands: { fill: 'rgba(166, 158, 146, 0.40)', stroke: 'rgba(110, 104, 96, 0.52)', banner: '#edf1f7', accent: '#a8bdd0' },
    frostpeak: { fill: 'rgba(176, 188, 198, 0.42)', stroke: 'rgba(116, 130, 144, 0.52)',banner: '#eef6ff', accent: '#9cc4e4' },
    mirebog:   { fill: 'rgba(102, 114, 82, 0.44)',  stroke: 'rgba(68, 78, 52, 0.55)',   banner: '#dce8c6', accent: '#96b472' },
    swamp:     { fill: 'rgba(102, 114, 82, 0.44)',  stroke: 'rgba(68, 78, 52, 0.55)',   banner: '#dce8c6', accent: '#96b472' },
    ruins:     { fill: 'rgba(154, 136, 104, 0.38)', stroke: 'rgba(106, 90, 64, 0.50)',  banner: '#f5e2bc', accent: '#cfa668' },
    lakeshore: { fill: 'rgba(182, 168, 126, 0.36)', stroke: 'rgba(130, 118, 82, 0.46)', banner: '#f7ecc8', accent: '#8ec4dc' },
    shore:     { fill: 'rgba(182, 168, 126, 0.36)', stroke: 'rgba(130, 118, 82, 0.46)', banner: '#f7ecc8', accent: '#8ec4dc' },
    foundry:   { fill: 'rgba(148, 96, 74, 0.38)',   stroke: 'rgba(98, 56, 42, 0.52)',   banner: '#ffd8ba', accent: '#d97c4a' },
    crypts:    { fill: 'rgba(118, 110, 132, 0.38)', stroke: 'rgba(78, 70, 92, 0.52)',   banner: '#e6dcf7', accent: '#a892d4' },
  };

  function paletteForBiome(biome, regionId) {
    const id = String((biome && biome.id) || regionId || 'isle').toLowerCase();
    for (const key in BIOME_PALETTES) {
      if (id.indexOf(key) !== -1) return BIOME_PALETTES[key];
    }
    return BIOME_PALETTES[regionId] || BIOME_PALETTES.isle;
  }

  function polyCenter(poly) {
    if (!poly || !poly.length) return { x: 0, y: 0 };
    let sx = 0, sy = 0;
    for (let i = 0; i < poly.length; i++) {
      sx += ptX(poly[i]);
      sy += ptY(poly[i]);
    }
    return { x: sx / poly.length, y: sy / poly.length };
  }

  function smoothPath(ctx, pts, mx, my) {
    if (!pts || pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(mx(ptX(pts[0])), my(ptY(pts[0])));
    if (pts.length === 2) {
      ctx.lineTo(mx(ptX(pts[1])), my(ptY(pts[1])));
      return;
    }
    for (let i = 1; i < pts.length - 1; i++) {
      const x1 = mx(ptX(pts[i])), y1 = my(ptY(pts[i]));
      const x2 = mx(ptX(pts[i + 1])), y2 = my(ptY(pts[i + 1]));
      ctx.quadraticCurveTo(x1, y1, (x1 + x2) * 0.5, (y1 + y2) * 0.5);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(mx(ptX(last)), my(ptY(last)));
  }

  // ---------------------------------------------------------------------------
  // 1. Cached Parchment Topography Sheet (per actual world object & resolution tier)
  // ---------------------------------------------------------------------------
  // Keyed by the live world object (WeakMap) so sheets never leak across seeds:
  // each world keeps at most the two fixed tiers (560/1360) and its old canvas
  // becomes garbage collectable once the world is discarded. The previous
  // region+extent+tier key let a different seeded raid reuse a preview world's
  // raw atlasSheet texture.
  const sheetCache = new WeakMap();

  function getParchmentSheet(world, targetW, targetH) {
    if (!world || !world.w || !world.h) return null;
    // Quantize resolution to 2 tiers (preview 560px, full atlas 1360px) so zoom/pan never rebuilds.
    const tierW = targetW > 640 ? 1360 : 560;
    const tierH = Math.max(120, Math.round(tierW * (world.h / world.w)));
    let byTier = sheetCache.get(world);
    if (!byTier) { byTier = Object.create(null); sheetCache.set(world, byTier); }
    if (byTier[tierW]) return byTier[tierW];

    const cv = document.createElement('canvas');
    cv.width = tierW;
    cv.height = tierH;
    const ctx = cv.getContext('2d');
    if (!ctx) return null;

    paintBaseCartography(ctx, world, 0, 0, tierW, tierH);
    byTier[tierW] = cv;
    return cv;
  }

  function paintBaseCartography(ctx, world, ox, oy, w, h) {
    const sx = w / world.w;
    const sy = h / world.h;
    const sc = Math.min(sx, sy);
    const mx = function (x) { return ox + x * sx; };
    const my = function (y) { return oy + y * sy; };
    const regId = (world.region && world.region.id) || 'isle';
    if(world.continentProfile){
      const sheet=world.atlasSheet();
      ctx.drawImage(sheet.canvas,sheet.X0,sheet.Y0,world.w*sheet.S,world.h*sheet.S,ox,oy,w,h);
      return;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, w, h);
    ctx.clip();

    // 1. Warm aged parchment base gradient
    const bg = ctx.createRadialGradient(ox + w * 0.48, oy + h * 0.46, w * 0.06, ox + w * 0.5, oy + h * 0.5, w * 0.72);
    if (regId === 'foundry') {
      bg.addColorStop(0, '#dfc79e');
      bg.addColorStop(0.65, '#cbb082');
      bg.addColorStop(1, '#a98a5b');
    } else if (regId === 'crypts') {
      bg.addColorStop(0, '#d8cfb8');
      bg.addColorStop(0.65, '#c0b49a');
      bg.addColorStop(1, '#9c8e74');
    } else {
      bg.addColorStop(0, '#ebdcb9');
      bg.addColorStop(0.58, '#dcc699');
      bg.addColorStop(1, '#bfa371');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(ox, oy, w, h);

    // 2. Blend subtle terrain texture from world.atlasSheet underneath for fidelity
    const rawSheet = world.atlasSheet ? world.atlasSheet() : (world.minimap ? {
      canvas: world.minimap, S: world.minimapS || (160 / world.w),
      X0: world.minimapX0 || 0, Y0: world.minimapY0 || 0,
    } : null);
    if (rawSheet && rawSheet.canvas) {
      ctx.save();
      ctx.globalAlpha = 0.26;
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(rawSheet.canvas, rawSheet.X0, rawSheet.Y0, world.w * rawSheet.S, world.h * rawSheet.S, ox, oy, w, h);
      ctx.restore();
    }

    // 3. Painted biome watercolor topography + soft inked contour borders
    const biomes = world.biomes || (RS.Biomes && RS.Biomes.list) || [];
    for (let i = 0; i < biomes.length; i++) {
      const b = biomes[i];
      if (!b || !b.poly || b.poly.length < 3) continue;
      const pal = paletteForBiome(b, regId);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(mx(ptX(b.poly[0])), my(ptY(b.poly[0])));
      for (let j = 1; j < b.poly.length; j++) {
        ctx.lineTo(mx(ptX(b.poly[j])), my(ptY(b.poly[j])));
      }
      ctx.closePath();
      ctx.fillStyle = pal.fill;
      ctx.fill();
      ctx.strokeStyle = pal.stroke;
      ctx.lineWidth = Math.max(0.8, 1.4 * (w / 1000));
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Subtle parchment stipple & topographic contour rings
    ctx.save();
    const step = w > 700 ? 18 : 26;
    for (let py = oy + 6; py < oy + h; py += step) {
      for (let px = ox + 6; px < ox + w; px += step) {
        const rnd = hash2(px, py);
        if (rnd > 0.62) {
          ctx.fillStyle = rnd > 0.84 ? 'rgba(92, 66, 32, 0.08)' : 'rgba(255, 248, 226, 0.09)';
          ctx.fillRect(px + rnd * 9, py + (1 - rnd) * 9, 1.6, 1.6);
        }
      }
    }
    ctx.restore();

    // 5. Crisp blue coastlines, Silverwater Lake, main River & Creeks
    drawWaterFeatures(ctx, world, mx, my, sc, w);

    // 6. Cobblestone highways & worn dirt road networks + crossroad markers
    drawRoadNetwork(ctx, world, mx, my, sc, w);

    // 7. Stylized hand-drawn mountain peaks & ridge hachure shading
    drawMountainRidges(ctx, world, mx, my, sc, w);

    // 8. Parchment vignette & subtle cartographic lat/lon rhumb grid
    ctx.save();
    ctx.globalAlpha = 0.14;
    ctx.strokeStyle = '#5c4322';
    ctx.lineWidth = Math.max(0.6, 0.85 * (w / 1000));
    ctx.beginPath();
    for (let gx = 3000; gx < world.w; gx += 3000) {
      const px = mx(gx);
      ctx.moveTo(px, oy); ctx.lineTo(px, oy + h);
    }
    for (let gy = 3000; gy < world.h; gy += 3000) {
      const py = my(gy);
      ctx.moveTo(ox, py); ctx.lineTo(ox + w, py);
    }
    ctx.stroke();
    ctx.restore();

    // Aged edge darkening (burnt parchment perimeter)
    const edge = ctx.createRadialGradient(ox + w * 0.5, oy + h * 0.5, Math.min(w, h) * 0.36, ox + w * 0.5, oy + h * 0.5, Math.max(w, h) * 0.68);
    edge.addColorStop(0, 'rgba(62, 42, 18, 0)');
    edge.addColorStop(1, 'rgba(46, 30, 12, 0.36)');
    ctx.fillStyle = edge;
    ctx.fillRect(ox, oy, w, h);

    ctx.restore();
  }

  function drawWaterFeatures(ctx, world, mx, my, sc, sheetW) {
    const lineScale = Math.max(0.65, sheetW / 1000);

    // Silverwater Lake (with shoreline sand halo, deep cerulean fill, crisp coast line & ripple strokes)
    const lake = RS.LAKE;
    if (lake && lake.rx && lake.ry) {
      const lx = mx(lake.x), ly = my(lake.y);
      const rx = lake.rx * sc, ry = lake.ry * sc;
      const sh = (lake.shore || 130) * sc;
      ctx.save();
      // Pale sand beach / coastal bank
      ctx.fillStyle = 'rgba(232, 212, 162, 0.72)';
      ctx.beginPath();
      ctx.ellipse(lx, ly, rx + sh, ry + sh, 0, 0, TAU);
      ctx.fill();

      // Shallow turquoise edge
      ctx.fillStyle = '#5fa9cc';
      ctx.beginPath();
      ctx.ellipse(lx, ly, rx, ry, 0, 0, TAU);
      ctx.fill();

      // Deeper cerulean heart
      const lg = ctx.createRadialGradient(lx - rx * 0.15, ly - ry * 0.15, rx * 0.1, lx, ly, Math.max(rx, ry));
      lg.addColorStop(0, '#2e7ba6');
      lg.addColorStop(0.7, '#4292bc');
      lg.addColorStop(1, '#70bad8');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.ellipse(lx, ly, rx * 0.94, ry * 0.94, 0, 0, TAU);
      ctx.fill();

      // Crisp inked shoreline + subtle coastal wave ripples
      ctx.strokeStyle = '#255573';
      ctx.lineWidth = 1.6 * lineScale;
      ctx.beginPath();
      ctx.ellipse(lx, ly, rx, ry, 0, 0, TAU);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(218, 244, 255, 0.48)';
      ctx.lineWidth = 0.9 * lineScale;
      ctx.setLineDash([4 * lineScale, 4 * lineScale]);
      ctx.beginPath();
      ctx.ellipse(lx, ly, rx * 0.82, ry * 0.82, 0, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Main River
    const river = RS.RIVER;
    if (river && river.points && river.points.length >= 2) {
      const rw = Math.max(4.5 * lineScale, (river.halfWidth || 150) * 2 * sc);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Sandy bank wash
      smoothPath(ctx, river.points, mx, my);
      ctx.strokeStyle = 'rgba(214, 192, 140, 0.65)';
      ctx.lineWidth = rw + 5.5 * lineScale;
      ctx.stroke();
      // Inked river coastline
      smoothPath(ctx, river.points, mx, my);
      ctx.strokeStyle = '#214d69';
      ctx.lineWidth = rw + 2.2 * lineScale;
      ctx.stroke();
      // Cerulean water body
      smoothPath(ctx, river.points, mx, my);
      ctx.strokeStyle = '#3f8fb8';
      ctx.lineWidth = rw;
      ctx.stroke();
      // Center current highlight
      smoothPath(ctx, river.points, mx, my);
      ctx.strokeStyle = 'rgba(176, 228, 248, 0.55)';
      ctx.lineWidth = Math.max(1, rw * 0.34);
      ctx.stroke();
      ctx.restore();
    }

    // Tributary Creeks
    const creeks = world.creeks || RS.CREEKS || [];
    for (let i = 0; i < creeks.length; i++) {
      const ck = creeks[i];
      if (!ck || !ck.points || ck.points.length < 2) continue;
      const cw = Math.max(2.2 * lineScale, (ck.halfWidth || 52) * 2 * sc);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      smoothPath(ctx, ck.points, mx, my);
      ctx.strokeStyle = '#24526e';
      ctx.lineWidth = cw + 1.4 * lineScale;
      ctx.stroke();
      smoothPath(ctx, ck.points, mx, my);
      ctx.strokeStyle = '#53a2c8';
      ctx.lineWidth = cw;
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawRoadNetwork(ctx, world, mx, my, sc, sheetW) {
    const lineScale = Math.max(0.65, sheetW / 1000);
    const paths = world.paths || [];
    if (!paths.length) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Outer dark ink curb (cobblestone border)
    for (let i = 0; i < paths.length; i++) {
      const pts = paths[i];
      if (!pts || pts.length < 2) continue;
      const isMain = i < 4;
      smoothPath(ctx, pts, mx, my);
      ctx.strokeStyle = isMain ? 'rgba(66, 46, 24, 0.72)' : 'rgba(84, 62, 36, 0.50)';
      ctx.lineWidth = (isMain ? 5.2 : 3.2) * lineScale;
      ctx.stroke();
    }

    // Warm stone / ochre road fill
    for (let i = 0; i < paths.length; i++) {
      const pts = paths[i];
      if (!pts || pts.length < 2) continue;
      const isMain = i < 4;
      smoothPath(ctx, pts, mx, my);
      ctx.strokeStyle = isMain ? '#d9c59b' : '#cbb07f';
      ctx.lineWidth = (isMain ? 3.2 : 1.9) * lineScale;
      ctx.stroke();
    }

    // Cobblestone / dirt centerline dashes
    ctx.setLineDash([3.5 * lineScale, 3.5 * lineScale]);
    for (let i = 0; i < paths.length; i++) {
      const pts = paths[i];
      if (!pts || pts.length < 2) continue;
      const isMain = i < 4;
      smoothPath(ctx, pts, mx, my);
      ctx.strokeStyle = isMain ? 'rgba(116, 92, 56, 0.45)' : 'rgba(128, 96, 56, 0.32)';
      ctx.lineWidth = (isMain ? 1.0 : 0.75) * lineScale;
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Bridges (main bridge + creek bridges) drawn crisp on top of water & roads
    const bridges = [];
    if (RS.BRIDGE) bridges.push(RS.BRIDGE);
    const creeks = world.creeks || RS.CREEKS || [];
    for (let i = 0; i < creeks.length; i++) {
      const bs = creeks[i] && creeks[i].bridges;
      if (bs) for (let j = 0; j < bs.length; j++) bridges.push(bs[j]);
    }
    for (let i = 0; i < bridges.length; i++) {
      const b = bridges[i];
      const bx = mx(b.x), by = my(b.y);
      const bl = Math.max(6 * lineScale, (b.length || 240) * sc);
      const bw = Math.max(3.4 * lineScale, (b.width || 110) * sc);
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(b.angle || 0);
      ctx.fillStyle = '#9e7544';
      ctx.strokeStyle = '#3b2410';
      ctx.lineWidth = 1.1 * lineScale;
      ctx.fillRect(-bl * 0.5, -bw * 0.5, bl, bw);
      ctx.strokeRect(-bl * 0.5, -bw * 0.5, bl, bw);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawPeakGlyph(ctx, px, py, size, isSnow) {
    // Classic OSRS / Tolkien-style illuminated left slope, shaded hachured right slope
    const w = size * 1.35;
    const h = size * 0.92;
    ctx.save();
    // Base shadow
    ctx.fillStyle = 'rgba(58, 40, 20, 0.24)';
    ctx.beginPath();
    ctx.ellipse(px + size * 0.18, py + h * 0.14, w * 0.62, h * 0.22, 0, 0, TAU);
    ctx.fill();

    // Left sunlit slope
    ctx.fillStyle = isSnow ? '#e4ecf2' : '#baa788';
    ctx.beginPath();
    ctx.moveTo(px, py - h);
    ctx.lineTo(px - w * 0.62, py + h * 0.12);
    ctx.lineTo(px + w * 0.06, py + h * 0.16);
    ctx.closePath();
    ctx.fill();

    // Right shaded slope
    ctx.fillStyle = isSnow ? '#8ea0b2' : '#735e45';
    ctx.beginPath();
    ctx.moveTo(px, py - h);
    ctx.lineTo(px + w * 0.06, py + h * 0.16);
    ctx.lineTo(px + w * 0.64, py + h * 0.12);
    ctx.closePath();
    ctx.fill();

    // Snow cap highlight
    if (isSnow) {
      ctx.fillStyle = '#f8fbff';
      ctx.beginPath();
      ctx.moveTo(px, py - h);
      ctx.lineTo(px - w * 0.22, py - h * 0.42);
      ctx.lineTo(px - w * 0.03, py - h * 0.50);
      ctx.lineTo(px + w * 0.16, py - h * 0.42);
      ctx.closePath();
      ctx.fill();
    }

    // Inked ridge outline & center spine
    ctx.strokeStyle = isSnow ? 'rgba(54, 66, 80, 0.85)' : 'rgba(58, 42, 24, 0.82)';
    ctx.lineWidth = Math.max(0.8, size * 0.09);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(px - w * 0.62, py + h * 0.12);
    ctx.lineTo(px, py - h);
    ctx.lineTo(px + w * 0.64, py + h * 0.12);
    ctx.moveTo(px, py - h);
    ctx.lineTo(px + w * 0.06, py + h * 0.16);
    ctx.stroke();

    // Subtle hachure ticks on shaded right slope
    ctx.strokeStyle = 'rgba(42, 28, 16, 0.45)';
    ctx.lineWidth = Math.max(0.55, size * 0.06);
    ctx.beginPath();
    for (let k = 1; k <= 3; k++) {
      const t = k / 4;
      const sx0 = px + w * 0.06 * t;
      const sy0 = py - h + h * 1.16 * t;
      ctx.moveTo(sx0, sy0);
      ctx.lineTo(sx0 + w * 0.22 * t, sy0 + h * 0.10);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawMountainRidges(ctx, world, mx, my, sc, sheetW) {
    const lineScale = Math.max(0.65, sheetW / 1000);
    const mtns = RS.Mountains;

    // 1. Stylized peak clusters from RS.Mountains.peaks
    if (mtns && mtns.peaks && mtns.peaks.length) {
      for (let i = 0; i < mtns.peaks.length; i++) {
        const pk = mtns.peaks[i];
        if (!pk || typeof pk.x !== 'number') continue;
        const px = mx(pk.x), py = my(pk.y);
        const sz = clamp(((pk.r || pk.rx || 420) * sc) * 0.55, 6 * lineScale, 20 * lineScale);
        drawPeakGlyph(ctx, px, py, sz, !!pk.snow || pk.y < 4200);
      }
    }

    // 2. Mountain ranges polylines (hachured spine + mini-peaks)
    if (mtns && mtns.ranges && mtns.ranges.length) {
      for (let i = 0; i < mtns.ranges.length; i++) {
        const rg = mtns.ranges[i];
        const pts = rg && (rg.pts || rg.points);
        if (!pts || pts.length < 2) continue;
        const isSnow = !!(rg.snow) || ptY(pts[0]) < 4200;
        for (let j = 0; j < pts.length; j++) {
          const px = mx(ptX(pts[j])), py = my(ptY(pts[j]));
          drawPeakGlyph(ctx, px, py, 9.5 * lineScale, isSnow);
        }
      }
    }

    // 3. Cliff ridges from RS.RIDGES
    const ridges = RS.RIDGES || [];
    for (let i = 0; i < ridges.length; i++) {
      const r = ridges[i];
      if (!r || !r.pts || r.pts.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = 'rgba(72, 54, 34, 0.72)';
      ctx.lineWidth = 1.6 * lineScale;
      ctx.beginPath();
      ctx.moveTo(mx(ptX(r.pts[0])), my(ptY(r.pts[0])));
      for (let j = 1; j < r.pts.length; j++) {
        ctx.lineTo(mx(ptX(r.pts[j])), my(ptY(r.pts[j])));
      }
      ctx.stroke();
      // Hachure teeth along ridge
      const p0x = mx(ptX(r.pts[0])), p0y = my(ptY(r.pts[0]));
      const p1x = mx(ptX(r.pts[r.pts.length - 1])), p1y = my(ptY(r.pts[r.pts.length - 1]));
      const dx = p1x - p0x, dy = p1y - p0y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const nTicks = Math.max(3, Math.floor(len / (6 * lineScale)));
      ctx.strokeStyle = 'rgba(72, 54, 34, 0.55)';
      ctx.lineWidth = 1.0 * lineScale;
      ctx.beginPath();
      for (let k = 1; k < nTicks; k++) {
        const t = k / nTicks;
        const tx = p0x + dx * t, ty = p0y + dy * t;
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx + nx * 4.5 * lineScale, ty + ny * 4.5 * lineScale);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Collision-Free Smart Label & Ornate Region Banner Placement
  // ---------------------------------------------------------------------------
  function rectsOverlap(a, b, pad) {
    const p = pad || 2;
    return !(a.x + a.w + p <= b.x || b.x + b.w + p <= a.x || a.y + a.h + p <= b.y || b.y + b.h + p <= a.y);
  }

  function createLabelPlacer(bounds, initialOccupied) {
    const occupied = initialOccupied ? initialOccupied.slice() : [];
    return {
      occupied: occupied,
      reserve: function (x, y, w, h) {
        occupied.push({ x: x, y: y, w: w, h: h });
      },
      tryPlace: function (cx, cy, w, h, iconR, opts) {
        const gap = (opts && opts.gap !== undefined) ? opts.gap : 4;
        const allowOverlap = !!(opts && opts.allowOverlap);
        const r = iconR || 0;
        const candidates = [
          { x: cx - w * 0.5, y: cy - r - gap - h },        // above
          { x: cx - w * 0.5, y: cy + r + gap },            // below
          { x: cx + r + gap, y: cy - h * 0.5 },            // right
          { x: cx - r - gap - w, y: cy - h * 0.5 },        // left
          { x: cx + r * 0.7 + gap, y: cy - r * 0.7 - h },  // top-right
          { x: cx - r * 0.7 - gap - w, y: cy - r * 0.7 - h }, // top-left
          { x: cx + r * 0.7 + gap, y: cy + r * 0.7 },      // bottom-right
          { x: cx - r * 0.7 - gap - w, y: cy + r * 0.7 },  // bottom-left
          { x: cx - w * 0.5, y: cy - r - gap - h * 2.1 },  // far above
          { x: cx - w * 0.5, y: cy + r + gap + h * 1.1 },  // far below
          { x: cx - w * 0.5, y: cy + r + gap + h * 2.2 },  // extra far below (clears corner buttons)
          { x: cx - w * 0.5, y: cy + r + gap + h * 3.2 },  // lowest fallback
        ];
        const minX = bounds.x + 3, minY = bounds.y + 3;
        const maxX = bounds.x + bounds.w - w - 3;
        const maxY = bounds.y + bounds.h - h - 3;

        for (let i = 0; i < candidates.length; i++) {
          const bx = clamp(candidates[i].x, minX, Math.max(minX, maxX));
          const by = clamp(candidates[i].y, minY, Math.max(minY, maxY));
          const rect = { x: bx, y: by, w: w, h: h };
          let hit = false;
          for (let j = 0; j < occupied.length; j++) {
            if (rectsOverlap(rect, occupied[j], 2)) { hit = true; break; }
          }
          if (!hit) {
            occupied.push(rect);
            return rect;
          }
        }
        if (allowOverlap) {
          const bx = clamp(cx - w * 0.5, minX, Math.max(minX, maxX));
          const by = clamp(cy - r - gap - h, minY, Math.max(minY, maxY));
          const rect = { x: bx, y: by, w: w, h: h };
          occupied.push(rect);
          return rect;
        }
        return null;
      },
    };
  }

  function drawRegionBanner(ctx, x, y, text, opts, placer) {
    const fontPx = (opts && opts.fontPx) || 10.5;
    const accent = (opts && opts.accent) || '#d4af5c';
    const textCol = (opts && opts.color) || '#fff3d1';
    const compact = !!(opts && opts.compact);

    ctx.save();
    ctx.font = '700 ' + fontPx.toFixed(1) + 'px Georgia, "Times New Roman", serif';
    const label = String(text || '').toUpperCase();
    const tw = ctx.measureText(label).width;
    const padX = compact ? 7 : 10;
    const bw = tw + padX * 2;
    const bh = Math.round(fontPx + (compact ? 6 : 8));
    const notch = compact ? 4 : 6;

    let rx = x - bw * 0.5;
    let ry = y - bh * 0.5;
    if (placer) {
      const placed = placer.tryPlace(x, y, bw + notch * 2, bh, 0, { gap: 0, allowOverlap: false });
      if (!placed) { ctx.restore(); return false; }
      rx = placed.x + notch;
      ry = placed.y;
    }

    // Ribbon swallowtail ends
    ctx.fillStyle = 'rgba(26, 18, 9, 0.86)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = compact ? 0.9 : 1.15;

    ctx.beginPath();
    ctx.moveTo(rx - notch, ry + 2);
    ctx.lineTo(rx, ry);
    ctx.lineTo(rx + bw, ry);
    ctx.lineTo(rx + bw + notch, ry + 2);
    ctx.lineTo(rx + bw + notch * 0.55, ry + bh * 0.5);
    ctx.lineTo(rx + bw + notch, ry + bh - 2);
    ctx.lineTo(rx + bw, ry + bh);
    ctx.lineTo(rx, ry + bh);
    ctx.lineTo(rx - notch, ry + bh - 2);
    ctx.lineTo(rx - notch * 0.55, ry + bh * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner gold hairline
    ctx.strokeStyle = 'rgba(255, 236, 184, 0.32)';
    ctx.lineWidth = 0.6;
    ctx.strokeRect(rx + 2, ry + 2, bw - 4, bh - 4);

    // Label text
    ctx.fillStyle = textCol;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 2;
    ctx.fillText(label, rx + bw * 0.5, ry + bh * 0.52);
    ctx.restore();
    return true;
  }

  // ---------------------------------------------------------------------------
  // 3. Distinct Cartographic POI Icons
  //    Kinds: 'city', 'village', 'dungeon', 'boss', 'waystone', 'spirit_tree',
  //           'canoe', 'extraction'
  // ---------------------------------------------------------------------------
  function drawCartoIcon(ctx, kind, px, py, r, opts) {
    const o = opts || {};
    ctx.save();
    ctx.translate(px, py);

    // Crisp dark medallion backdrop so every icon pops against parchment & fog
    const bgMap = {
      city:        { bg: '#2e210e', ring: '#ffd978', glow: 'rgba(255,217,120,0.35)' },
      village:     { bg: '#2c2214', ring: '#e8c486', glow: 'rgba(232,196,134,0.28)' },
      dungeon:     { bg: '#1e142e', ring: '#b894ff', glow: 'rgba(184,148,255,0.35)' },
      boss:        { bg: '#320d0d', ring: '#ff5a44', glow: 'rgba(255,90,68,0.45)' },
      waystone:    { bg: '#0c2432', ring: '#6fe0ff', glow: 'rgba(111,224,255,0.42)' },
      spirit_tree: { bg: '#122918', ring: '#7ff29c', glow: 'rgba(127,242,156,0.40)' },
      canoe:       { bg: '#112636', ring: '#7ccbf2', glow: 'rgba(124,203,242,0.36)' },
      extraction:  { bg: '#0f2b1c', ring: o.sealed ? '#f0c472' : '#6ef09c', glow: o.sealed ? 'rgba(240,196,114,0.32)' : 'rgba(110,240,156,0.45)' },
    };
    const st = bgMap[kind] || bgMap.village;

    if (o.selected) {
      ctx.strokeStyle = '#fff1b8';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(0, 0, r + 3.2, 0, TAU);
      ctx.stroke();
    }

    ctx.fillStyle = st.glow;
    ctx.beginPath();
    ctx.arc(0, 0, r + 2.0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = st.bg;
    ctx.strokeStyle = st.ring;
    ctx.lineWidth = Math.max(1.2, r * 0.17);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.stroke();

    const s = r * 0.56;
    ctx.fillStyle = '#fff6de';
    ctx.strokeStyle = '#fff6de';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (kind === 'city') {
      // Crenellated fortress / citadel silhouette
      ctx.fillStyle = '#ffe59c';
      ctx.fillRect(-s * 0.85, -s * 0.25, s * 1.7, s * 1.0);
      ctx.fillRect(-s * 0.9, -s * 0.78, s * 0.44, s * 0.58);
      ctx.fillRect(-s * 0.22, -s * 0.92, s * 0.44, s * 0.72);
      ctx.fillRect(s * 0.46, -s * 0.78, s * 0.44, s * 0.58);
      // Gate arch
      ctx.fillStyle = '#2e210e';
      ctx.beginPath();
      ctx.arc(0, s * 0.75, s * 0.28, Math.PI, 0);
      ctx.fill();
    } else if (kind === 'village') {
      // Pitched-roof timber cottage
      ctx.fillStyle = '#f2d39c';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.9);
      ctx.lineTo(s * 0.95, -s * 0.05);
      ctx.lineTo(-s * 0.95, -s * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff3d6';
      ctx.fillRect(-s * 0.62, -s * 0.05, s * 1.24, s * 0.85);
      ctx.fillStyle = '#3b2610';
      ctx.fillRect(-s * 0.18, s * 0.26, s * 0.36, s * 0.54);
    } else if (kind === 'dungeon') {
      // Stone cavern arch with glowing amethyst core
      ctx.strokeStyle = '#d8c2ff';
      ctx.lineWidth = Math.max(1.4, r * 0.22);
      ctx.beginPath();
      ctx.arc(0, s * 0.18, s * 0.72, Math.PI, 0);
      ctx.lineTo(s * 0.72, s * 0.82);
      ctx.moveTo(-s * 0.72, s * 0.18);
      ctx.lineTo(-s * 0.72, s * 0.82);
      ctx.stroke();
      ctx.fillStyle = '#a87bff';
      ctx.beginPath();
      ctx.arc(0, s * 0.26, s * 0.32, 0, TAU);
      ctx.fill();
    } else if (kind === 'boss') {
      // Horned skull / crimson crown
      ctx.fillStyle = o.slain ? '#9d9589' : '#ffdf9e';
      ctx.beginPath();
      ctx.arc(0, -s * 0.1, s * 0.58, 0, TAU);
      ctx.fill();
      ctx.fillRect(-s * 0.32, s * 0.28, s * 0.64, s * 0.42);
      // Horns
      ctx.strokeStyle = o.slain ? '#9d9589' : '#ff7b5e';
      ctx.lineWidth = Math.max(1.3, r * 0.18);
      ctx.beginPath();
      ctx.moveTo(-s * 0.42, -s * 0.42);
      ctx.quadraticCurveTo(-s * 0.95, -s * 0.75, -s * 0.72, -s * 1.05);
      ctx.moveTo(s * 0.42, -s * 0.42);
      ctx.quadraticCurveTo(s * 0.95, -s * 0.75, s * 0.72, -s * 1.05);
      ctx.stroke();
      // Eyes
      ctx.fillStyle = '#2d0909';
      ctx.beginPath();
      ctx.arc(-s * 0.2, -s * 0.12, s * 0.15, 0, TAU);
      ctx.arc(s * 0.2, -s * 0.12, s * 0.15, 0, TAU);
      ctx.fill();
    } else if (kind === 'waystone') {
      // Glowing cyan rune obelisk diamond
      ctx.fillStyle = o.locked ? '#8fa0ad' : '#8aeaff';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.98);
      ctx.lineTo(s * 0.65, 0);
      ctx.lineTo(0, s * 0.98);
      ctx.lineTo(-s * 0.65, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.24, 0, TAU);
      ctx.fill();
    } else if (kind === 'spirit_tree') {
      // Ancient glowing Spirit Tree (canopy + gnarled trunk + golden eyes)
      ctx.fillStyle = '#9e7242';
      ctx.fillRect(-s * 0.22, s * 0.15, s * 0.44, s * 0.75);
      ctx.fillStyle = '#6fe690';
      ctx.beginPath();
      ctx.arc(0, -s * 0.24, s * 0.68, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#fff0a6';
      ctx.beginPath();
      ctx.arc(-s * 0.2, -s * 0.22, s * 0.12, 0, TAU);
      ctx.arc(s * 0.2, -s * 0.22, s * 0.12, 0, TAU);
      ctx.fill();
    } else if (kind === 'canoe') {
      // Curved wooden canoe hull + paddle
      ctx.fillStyle = '#d99e58';
      ctx.beginPath();
      ctx.moveTo(-s * 0.95, s * 0.05);
      ctx.quadraticCurveTo(0, s * 0.85, s * 0.95, s * 0.05);
      ctx.quadraticCurveTo(0, s * 0.30, -s * 0.95, s * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#a8e2ff';
      ctx.lineWidth = Math.max(1.2, r * 0.16);
      ctx.beginPath();
      ctx.moveTo(-s * 0.55, -s * 0.68);
      ctx.lineTo(s * 0.45, s * 0.42);
      ctx.stroke();
    } else if (kind === 'extraction') {
      // Runic Extraction Gate arch
      ctx.strokeStyle = o.sealed ? '#f3cb7b' : '#80f5aa';
      ctx.lineWidth = Math.max(1.4, r * 0.22);
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.68, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = o.sealed ? '#f3cb7b' : '#d6ffe6';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.45);
      ctx.lineTo(s * 0.36, 0.08 * s);
      ctx.lineTo(-s * 0.36, 0.08 * s);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 4. Wilderness Depth Lines (Lvl 1-50 & Lvl 20 Teleblock)
  // ---------------------------------------------------------------------------
  function drawWildernessCartography(ctx, world, mx, my, mapRect, isFullMap, placer) {
    const W = RS.Wilderness;
    if (!W || !W.BOUNDS) return;
    const B = W.BOUNDS;
    const wx = mx(B.minX), wy = my(B.minY);
    const wx2 = mx(B.maxX), wy2 = my(B.ditchY);
    const ww = wx2 - wx, wh = wy2 - wy;
    if (ww <= 4 || wh <= 4) return;

    ctx.save();
    if (mapRect) {
      ctx.beginPath();
      ctx.rect(mapRect.x, mapRect.y, mapRect.w, mapRect.h);
      ctx.clip();
    }

    // Scorched crimson-ash parchment wash over the Wilderness
    const wg = ctx.createLinearGradient(0, wy2, 0, wy);
    wg.addColorStop(0, 'rgba(138, 32, 24, 0.14)');
    wg.addColorStop(0.45, 'rgba(116, 20, 22, 0.24)');
    wg.addColorStop(1, 'rgba(72, 12, 26, 0.38)');
    ctx.fillStyle = wg;
    ctx.fillRect(wx, wy, ww, wh);

    // Depth contour lines: Lvl 10, Lvl 20 (TELEBLOCK), Lvl 35 (ABYSS), Lvl 50
    const span = Math.max(1, B.ditchY - B.minY);
    const levels = isFullMap ? [10, 20, 35, 50] : [20];
    for (let i = 0; i < levels.length; i++) {
      const lv = levels[i];
      const ly = my(B.ditchY - (lv / (W.MAX_LEVEL || 50)) * span);
      const isTB = lv === (W.TELEBLOCK_LEVEL || 20);
      ctx.save();
      ctx.strokeStyle = isTB ? 'rgba(255, 198, 86, 0.88)' : 'rgba(220, 102, 86, 0.45)';
      ctx.lineWidth = isTB ? (isFullMap ? 1.8 : 1.1) : 1.0;
      ctx.setLineDash(isTB ? [6, 3] : [3, 4]);
      ctx.beginPath();
      ctx.moveTo(wx, ly);
      ctx.lineTo(wx2, ly);
      ctx.stroke();
      ctx.setLineDash([]);

      if (isFullMap && !(window.RS && RS.Wilderness && RS.Wilderness.drawMapOverlay)) {
        ctx.font = (isTB ? '700 9.5px' : '600 8.5px') + ' Georgia, serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        const tag = isTB ? 'LVL 20 · NO TELEPORT' : ('LVL ' + lv);
        const tw = ctx.measureText(tag).width + 8;
        const tx = Math.min(wx2 - 4, (mapRect ? mapRect.x + mapRect.w - 4 : wx2 - 4));
        ctx.fillStyle = isTB ? 'rgba(42, 22, 8, 0.86)' : 'rgba(34, 14, 14, 0.72)';
        roundRect(ctx, tx - tw, ly - 13, tw, 12, 2);
        ctx.fill();
        ctx.fillStyle = isTB ? '#ffd980' : '#f2a498';
        ctx.fillText(tag, tx - 4, ly - 2);
      }
      ctx.restore();
    }

    // Crimson Wilderness Ditch border (thick double-line cartographic trench)
    ctx.strokeStyle = 'rgba(225, 68, 52, 0.92)';
    ctx.lineWidth = isFullMap ? 2.4 : 1.5;
    ctx.setLineDash(isFullMap ? [7, 3] : [4, 2]);
    ctx.beginPath();
    ctx.moveTo(wx, wy);
    ctx.lineTo(wx, wy2);
    ctx.lineTo(wx2, wy2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Atlas: the oversized centred banner is replaced by RS.Wilderness's compact
    // corner badges ('WILDY 1–50' / 'L20 NO TP') so it no longer covers POI labels.
    if (isFullMap && ww > 90 && !(window.RS && RS.Wilderness && RS.Wilderness.drawMapOverlay)) {
      drawRegionBanner(ctx, wx + ww * 0.5, wy + wh * 0.22, '☠ WILDERNESS (LVL 1–50)', {
        fontPx: 10.5, accent: '#e85b4a', color: '#ffd0c6', compact: true,
      }, placer);
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 5. Overworld Travel & Settlement Overlays (Cities, Villages, Spirit Trees,
  //    Canoes, Waystones, Region Banners) for Atlas & Drop Map
  // ---------------------------------------------------------------------------
  function getSpiritTrees(world) {
    if (world && world.spiritTrees && world.spiritTrees.length) return world.spiritTrees;
    if (RS.SPIRIT_TREES && RS.SPIRIT_TREES.length) return RS.SPIRIT_TREES;
    // Canonical overworld Spirit Tree groves (Haven, Oldwood, Mirebog)
    return [
      { id: 'st_haven',   name: 'Haven Spirit Tree',   x: 11260, y: 8420 },
      { id: 'st_oldwood', name: 'Oldwood Spirit Tree', x: 3980,  y: 4120 },
      { id: 'st_mirebog', name: 'Mirebog Spirit Tree', x: 16450, y: 12350 },
    ];
  }

  function getCanoeLandings(world) {
    if (world && world.canoes && world.canoes.length) return world.canoes;
    if (RS.CANOES && RS.CANOES.length) return RS.CANOES;
    const out = [];
    const pois = RS.POIS || [];
    for (let i = 0; i < pois.length; i++) {
      if (pois[i] && pois[i].kind === 'dock') {
        out.push({ id: 'canoe_' + i, name: pois[i].name || 'Canoe Landing', x: pois[i].x, y: pois[i].y });
      }
    }
    if (!out.length) {
      if (RS.BRIDGE) out.push({ id: 'canoe_bridge', name: 'River Bridge Canoe', x: RS.BRIDGE.x + 260, y: RS.BRIDGE.y + 180 });
      if (RS.LAKE) out.push({ id: 'canoe_lake', name: 'Silverwater Canoe', x: RS.LAKE.x - RS.LAKE.rx * 0.85, y: RS.LAKE.y });
    }
    return out;
  }

  function drawAtlasCartographyOverlays(ctx, world, mx, my, mapRect, opts) {
    const o = opts || {};
    const isFullMap = o.isFullMap !== false;
    const zoom = o.zoom || 1;
    const iconBase = clamp((mapRect.w / 74) * Math.min(1.35, Math.sqrt(zoom)), isFullMap ? 6.5 : 4.6, isFullMap ? 12.5 : 7.5);
    const safe = o.labelRect || mapRect;
    const placer = o.placer || createLabelPlacer(safe, o.occupied || []);
    if(world && world.continentProfile)return placer;
    const inset = Math.max(0, Math.min(safe.x - mapRect.x, safe.y - mapRect.y));
    // Keep icons that sit just outside the cropped viewport fully inside the
    // visible sheet instead of letting the clip chop them at the map border.
    function iconPos(rawX, rawY, r) {
      if (inset <= 0) return { x: rawX, y: rawY };
      const m = r + inset;
      return {
        x: clamp(rawX, mapRect.x + m, Math.max(mapRect.x + m, mapRect.x + mapRect.w - m)),
        y: clamp(rawY, mapRect.y + m, Math.max(mapRect.y + m, mapRect.y + mapRect.h - m)),
      };
    }

    // 1. Wilderness depth contours & Lvl 20 teleblock line
    drawWildernessCartography(ctx, world, mx, my, mapRect, isFullMap, placer);

    // 2. Cities, dungeons, waystones, spirit trees & canoe landings. These are
    // placed first and reserved with the label placer so the biome banners
    // below never sit underneath a cartography icon.
    const villages = world.villages || RS.VILLAGES || [];
    for (let i = 0; i < villages.length; i++) {
      const v = villages[i];
      if (!v) continue;
      const vx = typeof v.x === 'number' ? v.x : v.cx;
      const vy = typeof v.y === 'number' ? v.y : v.cy;
      if (typeof vx !== 'number' || typeof vy !== 'number') continue;
      const rawPx = mx(vx), rawPy = my(vy);
      if (rawPx < mapRect.x - 16 || rawPx > mapRect.x + mapRect.w + 16 || rawPy < mapRect.y - 16 || rawPy > mapRect.y + mapRect.h + 16) continue;
      const isCity = !!(v.walled || v.isCity || v.id === 'haven' || v.id === 'harbor' || v.id === 'haven_crossing');
      const r = isCity ? iconBase * 1.12 : iconBase * 0.92;
      const pos = iconPos(rawPx, rawPy, r);
      drawCartoIcon(ctx, isCity ? 'city' : 'village', pos.x, pos.y, r, {});
    }

    // Haven Crossing Hub City (RS.SPAWN) if not already in villages list
    if (RS.SPAWN) {
      const rawHx = mx(RS.SPAWN.x), rawHy = my(RS.SPAWN.y);
      if (rawHx >= mapRect.x && rawHx <= mapRect.x + mapRect.w && rawHy >= mapRect.y && rawHy <= mapRect.y + mapRect.h) {
        const hr = iconBase * 1.18;
        const hp = iconPos(rawHx, rawHy, hr);
        const hx = hp.x, hy = hp.y;
        drawCartoIcon(ctx, 'city', hx, hy, hr, {});
        if (isFullMap) {
          drawRegionBanner(ctx, hx, hy - hr - 10, 'HAVEN CROSSING', {
            fontPx: 9.5, accent: '#ffd978', color: '#fff6d4', compact: true,
          }, placer);
        }
      }
    }

    // Dungeons (amethyst cavern arch)
    const dungeons = world.caves || RS.DUNGEONS || [];
    for (let i = 0; i < dungeons.length; i++) {
      const d = dungeons[i];
      if (!d || typeof d.x !== 'number') continue;
      const rawPx = mx(d.x), rawPy = my(d.y);
      if (rawPx < mapRect.x - 12 || rawPx > mapRect.x + mapRect.w + 12 || rawPy < mapRect.y - 12 || rawPy > mapRect.y + mapRect.h + 12) continue;
      const r = iconBase * 0.88;
      const pos = iconPos(rawPx, rawPy, r);
      drawCartoIcon(ctx, 'dungeon', pos.x, pos.y, r, {});
    }

    // Waystones (cyan rune obelisk)
    const shrines = (RS.WorldLife && RS.WorldLife.SHRINES) || [];
    for (let i = 0; i < shrines.length; i++) {
      const sh = shrines[i];
      if (!sh || typeof sh.x !== 'number') continue;
      const rawPx = mx(sh.x), rawPy = my(sh.y);
      if (rawPx < mapRect.x - 12 || rawPx > mapRect.x + mapRect.w + 12 || rawPy < mapRect.y - 12 || rawPy > mapRect.y + mapRect.h + 12) continue;
      const unlocked = !RS.WorldLife || !RS.WorldLife.isShrineUnlocked || RS.WorldLife.isShrineUnlocked(sh.id);
      const r = iconBase * 0.82;
      const pos = iconPos(rawPx, rawPy, r);
      drawCartoIcon(ctx, 'waystone', pos.x, pos.y, r, { locked: !unlocked });
    }

    // Spirit Trees (emerald spirit tree)
    const trees = getSpiritTrees(world);
    for (let i = 0; i < trees.length; i++) {
      const st = trees[i];
      const rawPx = mx(st.x), rawPy = my(st.y);
      if (rawPx < mapRect.x - 12 || rawPx > mapRect.x + mapRect.w + 12 || rawPy < mapRect.y - 12 || rawPy > mapRect.y + mapRect.h + 12) continue;
      const r = iconBase * 0.84;
      const pos = iconPos(rawPx, rawPy, r);
      drawCartoIcon(ctx, 'spirit_tree', pos.x, pos.y, r, {});
    }

    // Canoe Landings (wooden canoe & paddle)
    const canoes = getCanoeLandings(world);
    for (let i = 0; i < canoes.length; i++) {
      const cn = canoes[i];
      const rawPx = mx(cn.x), rawPy = my(cn.y);
      if (rawPx < mapRect.x - 12 || rawPx > mapRect.x + mapRect.w + 12 || rawPy < mapRect.y - 12 || rawPy > mapRect.y + mapRect.h + 12) continue;
      const r = iconBase * 0.80;
      const pos = iconPos(rawPx, rawPy, r);
      drawCartoIcon(ctx, 'canoe', pos.x, pos.y, r, {});
    }

    // 3. Ornate Biome / Region Banners. Drawn last so they sit above the
    // decorative cartography icons, and placed with collision avoidance
    // against reserved markers and labels so banners never sit underneath one.
    const biomes = world.biomes || (RS.Biomes && RS.Biomes.list) || [];
    const regId = (world.region && world.region.id) || 'isle';
    for (let i = 0; i < biomes.length; i++) {
      const b = biomes[i];
      if (!b || !b.poly || !b.name) continue;
      const c = polyCenter(b.poly);
      const pal = paletteForBiome(b, regId);
      const px = mx(c.x), py = my(c.y);
      if (px < mapRect.x || px > mapRect.x + mapRect.w || py < mapRect.y || py > mapRect.y + mapRect.h) continue;
      drawRegionBanner(ctx, px, py, b.short || b.name, {
        fontPx: isFullMap ? clamp(9.5 * Math.sqrt(zoom), 9, 12) : 7.5,
        accent: pal.accent,
        color: pal.banner,
        compact: !isFullMap,
      }, placer);
    }

    return placer;
  }

  // ---------------------------------------------------------------------------
  // 6. Minimap Parchment Underlay + Brass Compass Bezel
  // ---------------------------------------------------------------------------
  function drawMinimapBase(ctx, world, mmSize, x0, y0, s) {
    if (!world || world.isDungeon) return false;
    const sheet = getParchmentSheet(world, 560, Math.round(560 * (world.h / world.w)));
    if (!sheet) return false;
    ctx.save();
    ctx.drawImage(sheet, 0, 0, sheet.width, sheet.height, x0, y0, world.w * s, world.h * s);
    ctx.restore();
    return true;
  }

  function drawMinimapBezel(ctx, mmSize) {
    const cx = mmSize * 0.5, cy = mmSize * 0.5, r = mmSize * 0.5 - 1.5;
    ctx.save();
    // Subtle inner parchment ring shadow
    ctx.strokeStyle = 'rgba(36, 22, 8, 0.55)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 1.4, 0, TAU);
    ctx.stroke();

    // Brass compass ticks every 45 deg
    ctx.strokeStyle = 'rgba(232, 200, 128, 0.72)';
    ctx.lineWidth = 1.0;
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      const len = (i % 2 === 0) ? 5.2 : 3.0;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * (r - 1), cy + Math.sin(ang) * (r - 1));
      ctx.lineTo(cx + Math.cos(ang) * (r - 1 - len), cy + Math.sin(ang) * (r - 1 - len));
      ctx.stroke();
    }

    // Crisp North badge
    ctx.fillStyle = 'rgba(28, 18, 9, 0.88)';
    ctx.strokeStyle = '#d4af5c';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.arc(cx, 8.5, 6.2, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffe59c';
    ctx.font = '700 7.5px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', cx, 8.8);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 7. Interactive Atlas Viewport (Pinch Zoom, Wheel Zoom, Drag Pan, Buttons)
  // ---------------------------------------------------------------------------
  function createAtlasViewport(opts) {
    const MIN_Z = 1.0, MAX_Z = 4.0;
    let boundCanvas = null; // set by bind(); lets reset()/cancel paths restore the cursor
    const state = {
      zoom: 1.0,
      panX: 0,
      panY: 0,
      baseRect: { x: 0, y: 0, w: 100, h: 100 },
      stageW: 100,
      stageH: 100,
      dragging: false,
      moved: false,
      gestureDist: 0,
      staleClick: false, // one-shot suppression owned by a canceled gesture
      lastX: 0,
      lastY: 0,
      minZoom: 1.0,
      pinching: false,
      pinchDist: 0,
      pinchZoom: 1,
      pinchMidX: 0,
      pinchMidY: 0,
      onChange: (opts && opts.onChange) || null,
    };

    function clampPan() {
      const bw = state.baseRect.w, bh = state.baseRect.h;
      const zw = bw * state.zoom, zh = bh * state.zoom;
      const maxX = Math.max(0, (zw - bw) * 0.5 + Math.max(0, (bw - state.stageW) * 0.5));
      const maxY = Math.max(0, (zh - bh) * 0.5 + Math.max(0, (bh - state.stageH) * 0.5));
      state.panX = clamp(state.panX, -maxX, maxX);
      state.panY = clamp(state.panY, -maxY, maxY);
    }

    function setBaseRect(x, y, w, h, stageW, stageH, minZoom) {
      state.baseRect = { x: x, y: y, w: w, h: h };
      state.stageW = stageW;
      state.stageH = stageH;
      if (typeof minZoom === 'number' && minZoom > 0) {
        state.minZoom = Math.min(1, minZoom);
        if (state.zoom < state.minZoom) state.zoom = state.minZoom;
      }
      clampPan();
    }

    function canPan() {
      const zw = state.baseRect.w * state.zoom, zh = state.baseRect.h * state.zoom;
      return zw > state.stageW + 1 || zh > state.stageH + 1;
    }

    // Pan so the point (sx, sy), given in unzoomed base-rect stage coords, is centred.
    function centerOn(sx, sy) {
      state.panX = state.stageW * 0.5 - sx;
      state.panY = state.stageH * 0.5 - sy;
      clampPan();
    }

    function getMapRect() {
      const b = state.baseRect;
      const w = b.w * state.zoom;
      const h = b.h * state.zoom;
      const cx = b.x + b.w * 0.5 + state.panX;
      const cy = b.y + b.h * 0.5 + state.panY;
      return { x: cx - w * 0.5, y: cy - h * 0.5, w: w, h: h };
    }

    function zoomAt(factor, pivotX, pivotY) {
      const oldZ = state.zoom;
      const newZ = clamp(oldZ * factor, Math.min(MIN_Z, state.minZoom), MAX_Z);
      if (Math.abs(newZ - oldZ) < 0.001) return;
      const b = state.baseRect;
      const cx = b.x + b.w * 0.5 + state.panX;
      const cy = b.y + b.h * 0.5 + state.panY;
      const ratio = newZ / oldZ;
      state.panX = (cx - pivotX) * ratio + pivotX - (b.x + b.w * 0.5);
      state.panY = (cy - pivotY) * ratio + pivotY - (b.y + b.h * 0.5);
      state.zoom = newZ;
      if (newZ <= 1.01 && newZ >= 0.99) { state.zoom = 1; }
      if (!canPan()) { state.panX = 0; state.panY = 0; }
      clampPan();
      if (state.onChange) state.onChange();
    }

    function reset() {
      state.zoom = 1.0;
      state.panX = 0;
      state.panY = 0;
      // Invalidate any stale in-flight gesture. openMap() calls reset() right after
      // mapOpen=true, and closeMap() only flips mapOpen, so a drag/pinch that was
      // active when the map closed must not survive the reopen: no stale pan/zoom,
      // no stale 'grabbing' cursor. If a gesture was active, keep the click
      // suppressed (moved=true) so the click that ends the stale gesture cannot
      // phantom-select; with no gesture, clear any stale suppression so the next
      // genuine tap selects (a fresh mousedown/touchstart also resets moved).
      const hadGesture = state.dragging || state.pinching;
      state.dragging = false;
      state.pinching = false;
      state.gestureDist = 0;
      // A gesture canceled here (or earlier while the map was closed) still owns its
      // trailing click: latch a one-shot suppression that survives reopen until the
      // stale click consumes it via clearDragged() or a fresh mousedown/touchstart.
      state.staleClick = hadGesture || state.staleClick;
      state.moved = hadGesture;
      if (boundCanvas) boundCanvas.style.cursor = '';
      if (state.onChange) state.onChange();
    }

    function bind(canvasEl, stageEl, isOpenFn) {
      if (!canvasEl) return;
      boundCanvas = canvasEl;

      canvasEl.addEventListener('wheel', function (e) {
        if (isOpenFn && !isOpenFn()) return;
        e.preventDefault();
        const cr = canvasEl.getBoundingClientRect();
        const px = e.clientX - cr.left;
        const py = e.clientY - cr.top;
        const factor = e.deltaY < 0 ? 1.18 : (1 / 1.18);
        zoomAt(factor, px, py);
      }, { passive: false });

      canvasEl.addEventListener('mousedown', function (e) {
        if (isOpenFn && !isOpenFn()) return;
        if (e.button !== 0) return;
        state.dragging = true;
        state.moved = false;
        state.gestureDist = 0;
        state.staleClick = false; // fresh gesture start clears stale suppression
        state.lastX = e.clientX;
        state.lastY = e.clientY;
        if (canPan()) canvasEl.style.cursor = 'grabbing';
      });

      window.addEventListener('mousemove', function (e) {
        if (!state.dragging) return;
        if (isOpenFn && !isOpenFn()) {
          // Map closed mid-gesture: drop the drag, suppress its trailing click and
          // never let motion after reopen continue a gesture started before closing.
          state.dragging = false;
          state.gestureDist = 0;
          state.moved = true;
          state.staleClick = true;
          canvasEl.style.cursor = '';
          return;
        }
        const dx = e.clientX - state.lastX;
        const dy = e.clientY - state.lastY;
        // Cumulative gesture distance: many sub-threshold steps (slow pans) still
        // count as a drag, so the click that ends the gesture cannot select a pin.
        state.gestureDist += Math.hypot(dx, dy);
        if (state.gestureDist > 4) state.moved = true;
        if (canPan()) {
          state.panX += dx;
          state.panY += dy;
          clampPan();
          if (state.onChange) state.onChange();
        }
        state.lastX = e.clientX;
        state.lastY = e.clientY;
      });

      window.addEventListener('mouseup', function () {
        if (!state.dragging) return;
        state.dragging = false;
        canvasEl.style.cursor = canPan() ? 'grab' : '';
      });

      canvasEl.addEventListener('dblclick', function (e) {
        if (isOpenFn && !isOpenFn()) return;
        const cr = canvasEl.getBoundingClientRect();
        if (state.zoom > 1.5) reset();
        else zoomAt(2.0, e.clientX - cr.left, e.clientY - cr.top);
      });

      // Touch pinch-to-zoom & single-finger pan
      canvasEl.addEventListener('touchstart', function (e) {
        if (isOpenFn && !isOpenFn()) return;
        state.staleClick = false; // fresh gesture start clears stale suppression
        if (e.touches.length === 2) {
          e.preventDefault();
          state.pinching = true;
          state.dragging = false;
          state.moved = true;
          const t0 = e.touches[0], t1 = e.touches[1];
          state.pinchDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) || 1;
          state.pinchZoom = state.zoom;
          const cr = canvasEl.getBoundingClientRect();
          state.pinchMidX = (t0.clientX + t1.clientX) * 0.5 - cr.left;
          state.pinchMidY = (t0.clientY + t1.clientY) * 0.5 - cr.top;
        } else if (e.touches.length === 1) {
          state.dragging = true;
          state.pinching = false;
          state.moved = false;
          state.gestureDist = 0;
          state.lastX = e.touches[0].clientX;
          state.lastY = e.touches[0].clientY;
        }
      }, { passive: false });

      canvasEl.addEventListener('touchmove', function (e) {
        if (isOpenFn && !isOpenFn()) {
          // Map closed mid-gesture: same stale-input rules as the mouse path above.
          if (state.dragging || state.pinching) {
            state.dragging = false;
            state.pinching = false;
            state.gestureDist = 0;
            state.moved = true;
            state.staleClick = true;
          }
          canvasEl.style.cursor = '';
          return;
        }
        if (state.pinching && e.touches.length === 2) {
          e.preventDefault();
          const t0 = e.touches[0], t1 = e.touches[1];
          const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) || 1;
          const cr = canvasEl.getBoundingClientRect();
          const midX = (t0.clientX + t1.clientX) * 0.5 - cr.left;
          const midY = (t0.clientY + t1.clientY) * 0.5 - cr.top;
          const targetZ = clamp(state.pinchZoom * (dist / state.pinchDist), Math.min(MIN_Z, state.minZoom), MAX_Z);
          zoomAt(targetZ / state.zoom, midX, midY);
        } else if (state.dragging && e.touches.length === 1 && canPan()) {
          e.preventDefault();
          const dx = e.touches[0].clientX - state.lastX;
          const dy = e.touches[0].clientY - state.lastY;
          // Cumulative distance so slow pans of small steps still suppress the tap.
          state.gestureDist += Math.hypot(dx, dy);
          if (state.gestureDist > 5) state.moved = true;
          state.panX += dx;
          state.panY += dy;
          clampPan();
          state.lastX = e.touches[0].clientX;
          state.lastY = e.touches[0].clientY;
          if (state.onChange) state.onChange();
        }
      }, { passive: false });

      canvasEl.addEventListener('touchend', function (e) {
        if (e.touches.length < 2) state.pinching = false;
        if (e.touches.length === 0) state.dragging = false;
      });

      // A canceled touch (system gesture, scroll takeover) ends the input state and
      // suppresses any click that follows it, so it can never phantom-select a pin.
      function cancelGesture() {
        const active = state.dragging || state.pinching;
        state.dragging = false;
        state.pinching = false;
        state.gestureDist = 0;
        if (boundCanvas) boundCanvas.style.cursor = '';
        if (active) {
          state.moved = true;
          state.staleClick = true;
        }
      }
      canvasEl.addEventListener('touchcancel', cancelGesture);
      window.addEventListener('blur', cancelGesture);

      // Inject compact zoom bar (+ / - / Reset) into stageEl
      if (stageEl && !stageEl.querySelector('.map-zoom-bar')) {
        const bar = document.createElement('div');
        bar.className = 'map-zoom-bar';
        bar.setAttribute('aria-label', 'Map zoom controls');
        bar.innerHTML =
          '<button type="button" class="mzb-btn" data-zoom="in" title="Zoom in (+)">+</button>' +
          '<span class="mzb-val" id="map-zoom-val">1.0×</span>' +
          '<button type="button" class="mzb-btn" data-zoom="out" title="Zoom out (-)">−</button>' +
          '<button type="button" class="mzb-btn mzb-rst" data-zoom="reset" title="Reset view">⟲</button>';
        stageEl.appendChild(bar);
        bar.addEventListener('click', function (e) {
          const btn = e.target && e.target.closest ? e.target.closest('[data-zoom]') : null;
          if (!btn) return;
          e.preventDefault();
          e.stopPropagation();
          const act = btn.getAttribute('data-zoom');
          const b = state.baseRect;
          const cx = b.x + b.w * 0.5, cy = b.y + b.h * 0.5;
          if (act === 'in') zoomAt(1.35, cx, cy);
          else if (act === 'out') zoomAt(1 / 1.35, cx, cy);
          else if (act === 'reset') reset();
        });
      }
    }

    function updateReadout() {
      const el = document.getElementById('map-zoom-val');
      if (el) el.textContent = state.zoom.toFixed(1) + '×';
    }

    return {
      state: state,
      setBaseRect: setBaseRect,
      getMapRect: getMapRect,
      zoomAt: zoomAt,
      reset: reset,
      bind: bind,
      updateReadout: updateReadout,
      centerOn: centerOn,
      wasDragged: function () { return state.moved || state.staleClick; },
      clearDragged: function () { state.moved = false; state.staleClick = false; },
    };
  }

  // ---------------------------------------------------------------------------
  // 8. Toggleable Legend (Cleanly fits iPhone Landscape 844x390)
  // ---------------------------------------------------------------------------
  function initToggleableLegend(stageEl, legendEl, onToggle) {
    if (!stageEl || !legendEl || stageEl.querySelector('#map-legend-toggle')) return;

    // Populate extra cartography icon items into the legend grid so every icon is documented
    const grid = legendEl.querySelector('.map-legend-grid');
    if (grid && !grid.querySelector('[data-lg="waystone"]')) {
      const extras = [
        { key: 'city',        cls: 'lg-city',        label: 'City',         glyph: '🏰' },
        { key: 'waystone',    cls: 'lg-waystone',    label: 'Waystone',     glyph: '◆' },
        { key: 'spirit_tree', cls: 'lg-spirit',      label: 'Spirit Tree',  glyph: '🌳' },
        { key: 'canoe',       cls: 'lg-canoe',       label: 'Canoe',        glyph: '🛶' },
        { key: 'wildy',       cls: 'lg-wildy',       label: 'Wildy Lvl 20', glyph: '☠' },
      ];
      for (let i = 0; i < extras.length; i++) {
        const ex = extras[i];
        const row = document.createElement('div');
        row.className = 'map-legend-item';
        row.setAttribute('data-lg', ex.key);
        row.innerHTML = '<span class="lg-badge ' + ex.cls + '">' + ex.glyph + '</span><span class="lg-label">' + ex.label + '</span>';
        grid.appendChild(row);
      }
    }

    const btn = document.createElement('button');
    btn.id = 'map-legend-toggle';
    btn.type = 'button';
    btn.className = 'map-legend-toggle';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', 'map-legend');
    btn.textContent = '🗺 Legend';
    stageEl.appendChild(btn);

    function setOpen(open) {
      legendEl.classList.toggle('legend-collapsed', !open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.textContent = open ? '✕ Legend' : '🗺 Legend';
      if (onToggle) onToggle(open);
    }

    // Default collapsed on compact/iPhone-landscape viewports so the map shines unobstructed
    const isCompact = window.innerHeight <= 460 || window.innerWidth <= 900;
    setOpen(!isCompact);

    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      const nowOpen = legendEl.classList.contains('legend-collapsed');
      setOpen(nowOpen);
    });
  }

  // ---------------------------------------------------------------------------
  // Exports
  // ---------------------------------------------------------------------------
  RS.MapCartography = {
    getParchmentSheet: getParchmentSheet,
    paintBaseCartography: paintBaseCartography,
    createLabelPlacer: createLabelPlacer,
    drawRegionBanner: drawRegionBanner,
    drawCartoIcon: drawCartoIcon,
    drawWildernessCartography: drawWildernessCartography,
    drawAtlasCartographyOverlays: drawAtlasCartographyOverlays,
    drawMinimapBase: drawMinimapBase,
    drawMinimapBezel: drawMinimapBezel,
    createAtlasViewport: createAtlasViewport,
    initToggleableLegend: initToggleableLegend,
  };
})();

