// Raidscape — first-discovery XP, place registry, minimap markers and the full
// world-map atlas. A place pays Agility XP once (recorded in the versioned save
// by js/save.js); discovered places are marked with their icon and name on the
// minimap and in the atlas, while undiscovered ones stay hidden under the fog.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U || { clamp: function (v, a, b) { return Math.max(a, Math.min(b, v)); } };
  const TAU = Math.PI * 2;

  // ------------------------------------------------------------- categories
  const CATS = {
    biome:      { label: 'Biome',        icon: 'disc_biome',      xp: 60,  color: '#9fdc8a' },
    landmark:   { label: 'Landmark',     icon: 'disc_landmark',   xp: 75,  color: '#ffcf6b' },
    village:    { label: 'Village',      icon: 'disc_village',    xp: 110, color: '#ffd166' },
    lair:       { label: 'Boss Lair',    icon: 'disc_lair',       xp: 100, color: '#ff8a5c' },
    cave:       { label: 'Cave Entrance',icon: 'disc_cave',       xp: 70,  color: '#b9a0ff' },
    extraction: { label: 'Extraction',   icon: 'disc_extraction', xp: 50,  color: '#8fe4a0' },
  };
  const CAT_ORDER = ['biome', 'village', 'landmark', 'cave', 'lair', 'extraction'];

  // Compact labels used on the tiny minimap. The full atlas shows full names.
  const LANDMARK_SHORT = {
    tower_frostpeak: 'Frostpeak', tower_oldwood: 'Oldwood', tower_haven: 'Haven',
    tree_drowned: 'Drowned', tree_grey: 'Grey Titan',
    shrine_dawn: 'Dawn', shrine_marsh: 'Marsh', shrine_lake: 'Lake',
    fire_frostpeak: 'Frost Fire', fire_silverwater: 'Silver Fire', fire_mirefen: 'Mire Fire',
  };
  const LANDMARK_COLOR = {
    tower: '#e9d7ae', dead_tree: '#c3ddbd', shrine: '#ffd98a', signal_fire: '#ff9a4c',
  };

  const MM_LABEL_CFG = {
    labelGap: 1.2, labelPadX: 1.7, labelPadY: 0.9, pillR: 1.6,
    pillBg: 'rgba(10,7,3,0.78)', pillStroke: null, pillLine: 0.6,
  };
  const MAP_LABEL_CFG = {
    labelGap: 4.5, labelPadX: 5, labelPadY: 2.4, pillR: 3,
    pillBg: 'rgba(18,12,6,0.84)', pillStroke: 'rgba(143,123,85,0.55)', pillLine: 1,
  };

  function escHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function zoneShort(name) {
    return String(name || '').replace(/\s+(Gate|Shrine|Stair)$/i, '');
  }

  // --------------------------------------------------------------- registry
  function buildPlaces(world) {
    const out = [];
    const regionId = (world.region && world.region.id) || 'isle';

    const biomes = (RS.Biomes && RS.Biomes.list) ? RS.Biomes.list : [];
    for (let i = 0; i < biomes.length; i++) {
      const b = biomes[i];
      if (!b || !b.id || !b.label) continue;
      out.push({
        key: 'biome:' + b.id, kind: 'biome', id: b.id, regionId: regionId,
        name: b.name || b.id, short: String(b.short || b.name || b.id),
        x: b.label[0], y: b.label[1], r: 0, icon: CATS.biome.icon,
        color: b.labelColor || CATS.biome.color, xp: CATS.biome.xp,
        detect: 'biome', biomeId: b.id, ref: b,
      });
    }

    const villages = RS.VILLAGES || [];
    for (let i = 0; i < villages.length; i++) {
      const v = villages[i];
      if (!v || !v.id) continue;
      out.push({
        key: 'village:' + v.id, kind: 'village', id: v.id, regionId: regionId,
        name: v.name || v.id, short: v.short || v.name || v.id,
        x: v.x, y: v.y, r: 0, icon: CATS.village.icon,
        color: v.labelColor || CATS.village.color, xp: CATS.village.xp,
        detect: 'village', ref: v,
      });
    }

    const landmarks = RS.LANDMARKS || [];
    for (let i = 0; i < landmarks.length; i++) {
      const l = landmarks[i];
      if (!l || !l.id) continue;
      out.push({
        key: 'landmark:' + l.id, kind: 'landmark', id: l.id, regionId: regionId,
        name: l.name || l.id, short: LANDMARK_SHORT[l.id] || l.name || l.id,
        x: l.x, y: l.y, r: Math.max(120, l.clearR || 220), icon: CATS.landmark.icon,
        color: l.glow || LANDMARK_COLOR[l.kind] || CATS.landmark.color,
        xp: CATS.landmark.xp, detect: 'circle', ref: l,
      });
    }

    const lairs = world.bossLairs || RS.BOSS_LAIRS || [];
    for (let i = 0; i < lairs.length; i++) {
      const l = lairs[i];
      if (!l || !l.id) continue;
      out.push({
        key: 'lair:' + l.id, kind: 'lair', id: l.id, regionId: regionId,
        name: l.name || l.id, short: l.short || l.name || l.id,
        x: l.x, y: l.y, r: (l.radius || 560) + 12, icon: CATS.lair.icon,
        color: l.color || CATS.lair.color, xp: CATS.lair.xp, detect: 'circle', ref: l,
      });
    }

    const caves = world.caveEntrances || RS.CAVE_ENTRANCES || RS.DUNGEONS || [];
    for (let i = 0; i < caves.length; i++) {
      const d = caves[i];
      if (!d || !d.id) continue;
      out.push({
        key: 'cave:' + d.id, kind: 'cave', id: d.id, regionId: regionId,
        name: d.name || d.id, short: d.short || d.name || d.id,
        x: d.x, y: d.y, r: Math.max(140, d.clearR || 230), icon: CATS.cave.icon,
        color: d.glow || CATS.cave.color, xp: CATS.cave.xp, detect: 'circle', ref: d,
      });
    }

    const zones = world.zones || RS.ZONES || [];
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (!z || !z.id) continue;
      out.push({
        key: 'zone:' + regionId + ':' + z.id, kind: 'extraction', id: z.id, regionId: regionId,
        name: z.name || z.id, short: zoneShort(z.name || z.id),
        x: z.x, y: z.y, r: (z.radius || 84) + 10, icon: CATS.extraction.icon,
        color: CATS.extraction.color, xp: CATS.extraction.xp, detect: 'circle', ref: z,
      });
    }
    for (let i = 0; i < out.length; i++) {
      out[i].shortUpper = String(out[i].short || out[i].name || '').toUpperCase();
    }
    return out;
  }

  function placesFor(world) {
    if (!world || world.isDungeon) return [];
    if (world._discPlaces) return world._discPlaces;
    const places = buildPlaces(world);
    world._discPlaces = places;
    return places;
  }

  function findPlace(world, key) {
    const places = placesFor(world);
    for (let i = 0; i < places.length; i++) if (places[i].key === key) return places[i];
    return null;
  }

  function isBiomeDiscovered(id) {
    return !!(RS.Save && RS.Save.isDiscovered && RS.Save.isDiscovered('biome:' + id));
  }
  function isVillageDiscovered(id) {
    return !!(RS.Save && RS.Save.isDiscovered && RS.Save.isDiscovered('village:' + id));
  }

  // ------------------------------------------------------------- detection
  function reaches(place, world, player) {
    if (!place || !player) return false;
    if (place.kind === 'biome') {
      const b = (RS.Biomes && RS.Biomes.at) ? RS.Biomes.at(player.x, player.y) : null;
      return !!(b && b.id === place.biomeId);
    }
    if (place.kind === 'village') {
      if (!RS.World || !RS.World.inTown || !place.ref) return false;
      const pad = (RS.TOWN && RS.TOWN.arrivePad) || 30;
      return RS.World.inTown(place.ref, player.x, player.y, pad);
    }
    const dx = player.x - place.x, dy = player.y - place.y;
    return dx * dx + dy * dy <= place.r * place.r;
  }

  // Mark a place in the save and pay its Agility XP. Returns a discovery
  // entry only the first time; repeated visits return null.
  function award(place) {
    if (!place || !RS.Save || !RS.Save.markDiscovered) return null;
    if (!RS.Save.markDiscovered(place.key)) return null;
    const xp = Math.round(place.xp || 0);
    if (xp > 0 && RS.Skills && RS.Skills.addXp) RS.Skills.addXp('agility', xp, { xpMul: 1 });
    return {
      first: true, place: place, key: place.key, kind: place.kind,
      name: place.name, xp: xp, icon: place.icon, color: place.color,
    };
  }

  function announce(entry, player, defer) {
    if (!entry) return;
    const p = entry.place;
    if (RS.Render && RS.Render.spawnFloat && player) {
      RS.Render.spawnFloat(p.name.toUpperCase(), player.x, player.y - 56, p.color || '#ffe066', 17);
    }
    if (RS.Render && RS.Render.burstEmbers && player) RS.Render.burstEmbers(player.x, player.y - 10, 10);
    if (RS.Audio && RS.Audio.discover) RS.Audio.discover();
    if (RS.UI && RS.UI.showDiscovery) {
      RS.UI.showDiscovery({ name: p.name, icon: p.icon, xp: entry.xp, color: p.color }, 3.8, !!defer);
    }
  }

  // Used by main.js for the merged biome/town arrival banners so the
  // "You have discovered ..." message replaces the normal region banner.
  function discoverBiome(world, biome) {
    if (!biome || !biome.id) return null;
    return award(findPlace(world, 'biome:' + biome.id));
  }
  function discoverVillage(world, village) {
    if (!village || !village.id) return null;
    return award(findPlace(world, 'village:' + village.id));
  }
  function markCave(world, caveId) {
    if (!caveId) return null;
    return award(findPlace(world, 'cave:' + caveId));
  }

  // Per-frame proximity check for landmark, lair, cave, extraction (plus a
  // fallback for biome/village when main.js did not announce them). Returns
  // the entries awarded this frame (a shared empty array when nothing new).
  const NO_UPDATES = [];
  function update(world, player, state, deferFirst) {
    if (!world || !player || world.isDungeon) return NO_UPDATES;
    if (state && state.insideDungeon) return NO_UPDATES;
    if (RS.UI && RS.UI.isPortraitLocked && RS.UI.isPortraitLocked()) return NO_UPDATES;
    if (!RS.Save || !RS.Save.isDiscovered) return NO_UPDATES;
    const places = placesFor(world);
    let out = null;
    for (let i = 0; i < places.length; i++) {
      const p = places[i];
      if (RS.Save.isDiscovered(p.key)) continue;
      if (!reaches(p, world, player)) continue;
      const entry = award(p);
      if (entry) {
        if (!out) out = [];
        out.push(entry);
        // Defer behind a biome/town arrival banner shown this frame so the
        // landmark discovery does not clobber it; later discoveries in the
        // same frame queue behind the first.
        announce(entry, player, !!deferFirst || out.length > 1);
      }
    }
    return out || NO_UPDATES;
  }

  // ------------------------------------------------------------ fog snapshot
  function fogSnapshot(world) {
    if (RS.UI && RS.UI.fogFor) return RS.UI.fogFor(world);
    return null;
  }

  // ------------------------------------------------------- canvas glyph art
  function drawGlyph(ctx, kind, cx, cy, size, color) {
    const k = size / 12;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(k, k);
    ctx.translate(-12, -12);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.0;

    if (kind === 'biome') {
      ctx.beginPath();
      ctx.moveTo(2.8, 19.8); ctx.lineTo(8.8, 7.6); ctx.lineTo(13, 14);
      ctx.lineTo(15.4, 11.2); ctx.lineTo(21.2, 19.8); ctx.closePath();
      ctx.globalAlpha = 0.32; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
      ctx.beginPath(); ctx.arc(18.6, 5.4, 2.1, 0, TAU); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(7, 19.8); ctx.lineTo(8.8, 15.9); ctx.lineTo(10.6, 18.4);
      ctx.stroke();
    } else if (kind === 'landmark') {
      ctx.beginPath();
      ctx.moveTo(7.6, 21); ctx.lineTo(7.6, 6.6); ctx.lineTo(16.4, 6.6); ctx.lineTo(16.4, 21);
      ctx.moveTo(7.6, 6.6); ctx.lineTo(7.6, 3.2); ctx.lineTo(10.1, 3.2); ctx.lineTo(10.1, 4.9);
      ctx.lineTo(13.9, 4.9); ctx.lineTo(13.9, 3.2); ctx.lineTo(16.4, 3.2); ctx.lineTo(16.4, 6.6);
      ctx.stroke();
      ctx.globalAlpha = 0.5;
      ctx.fillRect(10.8, 9.6, 2.4, 2.4);
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(10.2, 21); ctx.lineTo(10.2, 17.4); ctx.lineTo(13.8, 17.4); ctx.lineTo(13.8, 21);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(16.4, 3.2); ctx.lineTo(21, 3.2); ctx.lineTo(19.7, 4.7); ctx.lineTo(21, 6.2);
      ctx.lineTo(16.4, 6.2);
      ctx.stroke();
    } else if (kind === 'village') {
      ctx.beginPath();
      ctx.moveTo(3.6, 11.6); ctx.lineTo(12, 4); ctx.lineTo(20.4, 11.6);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(6.2, 10.2); ctx.lineTo(6.2, 20.4); ctx.lineTo(17.8, 20.4); ctx.lineTo(17.8, 10.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(10, 20.4); ctx.lineTo(10, 15.2); ctx.lineTo(14, 15.2); ctx.lineTo(14, 20.4);
      ctx.stroke();
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.moveTo(9, 12.6); ctx.lineTo(10.5, 12.6);
      ctx.moveTo(13.5, 12.6); ctx.lineTo(15, 12.6);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (kind === 'lair') {
      ctx.beginPath();
      ctx.moveTo(4.2, 19.4); ctx.lineTo(5.6, 8.4); ctx.lineTo(9.6, 12); ctx.lineTo(12, 6);
      ctx.lineTo(14.4, 12); ctx.lineTo(18.4, 8.4); ctx.lineTo(19.8, 19.4); ctx.closePath();
      ctx.globalAlpha = 0.42; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(4.8, 16); ctx.lineTo(19.2, 16); ctx.stroke();
      ctx.beginPath(); ctx.arc(12, 12.7, 1.3, 0, TAU); ctx.fill();
    } else if (kind === 'cave') {
      ctx.beginPath();
      ctx.moveTo(3.8, 20.6); ctx.lineTo(3.8, 12);
      ctx.bezierCurveTo(3.8, 7.5, 7.3, 4.2, 12, 4.2);
      ctx.bezierCurveTo(16.7, 4.2, 20.2, 7.5, 20.2, 12);
      ctx.lineTo(20.2, 20.6); ctx.closePath();
      ctx.globalAlpha = 0.3; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(8.4, 20.6); ctx.lineTo(8.4, 14.4);
      ctx.bezierCurveTo(8.4, 11.9, 9.9, 10.3, 12, 10.3);
      ctx.bezierCurveTo(14.1, 10.3, 15.6, 11.9, 15.6, 14.4);
      ctx.lineTo(15.6, 20.6); ctx.closePath();
      ctx.globalAlpha = 0.55; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
    } else {
      // extraction portal
      ctx.beginPath(); ctx.arc(12, 12, 5.3, 0, TAU); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(12, 2.8); ctx.lineTo(12, 6.4);
      ctx.moveTo(12, 17.6); ctx.lineTo(12, 21.2);
      ctx.moveTo(2.8, 12); ctx.lineTo(6.4, 12);
      ctx.moveTo(17.6, 12); ctx.lineTo(21.2, 12);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(12, 8.6); ctx.lineTo(15, 12); ctx.lineTo(12, 15.4); ctx.lineTo(9, 12);
      ctx.closePath();
      ctx.globalAlpha = 0.75; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
    }
    ctx.restore();
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r || 0, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  function drawBadge(ctx, px, py, r, color, kind, opts) {
    ctx.save();
    // soft halo
    ctx.globalAlpha = 0.20;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(px, py, r + 3.4, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    // dark backing disc
    ctx.fillStyle = 'rgba(16,10,4,0.9)';
    ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = opts.badgeLine || 1.5;
    ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.stroke();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = 'rgba(255,240,200,0.65)';
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(px, py, Math.max(1, r - 1.2), 0, TAU); ctx.stroke();
    ctx.globalAlpha = 1;
    drawGlyph(ctx, kind, px, py, r * 0.65, opts.glyphColor || '#fff6dc');
    if (opts.selected) {
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(px, py, r + 3.6, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.45;
      ctx.beginPath(); ctx.arc(px, py, r + 6, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function rectOverlap(a, b) {
    const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
    return Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  }

  // Place a name pill for a marker, picking the candidate around the marker
  // that overlaps existing markers/labels the least. When `skipIfOverlap` is
  // set and the marker is not the current biome/village, the label is skipped
  // instead of overlapping (the icon badge is still drawn), keeping the tiny
  // minimap readable as more places are discovered.
  function placeLabel(ctx, mx, my, iconR, text, color, fontPx, mapRect, occupied, cfg, cur, skipIfOverlap) {
    ctx.save();
    ctx.font = '700 ' + fontPx + 'px Georgia, serif';
    const textW = ctx.measureText(text).width;
    const padX = cfg.labelPadX, padY = cfg.labelPadY;
    const w = textW + padX * 2, h = fontPx + padY * 2;
    const gap = cfg.labelGap;
    const cands = [
      { x: mx - w / 2, y: my + iconR + gap },
      { x: mx - w / 2, y: my - iconR - gap - h },
      { x: mx + iconR + gap, y: my - h / 2 },
      { x: mx - iconR - gap - w, y: my - h / 2 },
      { x: mx - w / 2, y: my + iconR + gap + h * 0.4 },
      { x: mx - w / 2, y: my - iconR - gap - h * 1.4 },
      { x: mx + iconR * 0.7, y: my + iconR * 0.7 },
      { x: mx - iconR * 0.7 - w, y: my + iconR * 0.7 },
      { x: mx + iconR * 0.7, y: my - iconR * 0.7 - h },
      { x: mx - iconR * 0.7 - w, y: my - iconR * 0.7 - h },
    ];
    const minX = mapRect.x + 2, maxX = mapRect.x + mapRect.w - 2 - w;
    const minY = mapRect.y + 2, maxY = mapRect.y + mapRect.h - 2 - h;
    let best = null, bestScore = Infinity, bestOverlap = Infinity;
    for (let i = 0; i < cands.length; i++) {
      const cnd = cands[i];
      const rect = {
        x: U.clamp(cnd.x, Math.min(minX, maxX), Math.max(minX, maxX)),
        y: U.clamp(cnd.y, Math.min(minY, maxY), Math.max(minY, maxY)),
        w: w, h: h,
      };
      let overlap = 0;
      for (let k = 0; k < occupied.length; k++) overlap += rectOverlap(rect, occupied[k]);
      // Prefer earlier candidates slightly on ties so below/above win.
      const score = overlap + i * 0.01;
      if (score < bestScore) { bestScore = score; best = rect; bestOverlap = overlap; }
    }
    if (!best) {
      best = {
        x: U.clamp(mx - w / 2, Math.min(minX, maxX), Math.max(minX, maxX)),
        y: U.clamp(my + iconR + gap, Math.min(minY, maxY), Math.max(minY, maxY)),
        w: w, h: h,
      };
      bestOverlap = 0;
    }
    ctx.restore();
    if (skipIfOverlap && !cur && bestOverlap > 0.5) return null;

    ctx.save();
    roundRectPath(ctx, best.x, best.y, best.w, best.h, cfg.pillR);
    ctx.fillStyle = cfg.pillBg;
    ctx.fill();
    if (cur) {
      ctx.strokeStyle = 'rgba(255,224,102,0.82)';
      ctx.lineWidth = cfg.pillLine || 0.8;
      ctx.stroke();
    } else if (cfg.pillStroke) {
      ctx.strokeStyle = cfg.pillStroke;
      ctx.lineWidth = cfg.pillLine || 0.8;
      ctx.stroke();
    }
    ctx.font = '700 ' + fontPx + 'px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, best.x + best.w / 2, best.y + best.h / 2 + 0.4);
    ctx.restore();
    occupied.push(best);
    return best;
  }

  function findZoneById(zones, id) {
    if (!zones) return null;
    for (let i = 0; i < zones.length; i++) if (zones[i].id === id) return zones[i];
    return null;
  }

  // ------------------------------------------------------- minimap markers
  // Drawn above the fog veil in ui.js drawMinimap. Only places recorded in the
  // save appear; undiscovered ones are never drawn. Biomes and villages use a
  // badge + short label (the plain under-fog labels are skipped by ui.js);
  // landmarks and caves get badges; lairs keep their crown and gain a label;
  // extraction rings gain a portal glyph when open and a label below.
  function drawMinimapMarkers(c, x0, y0, s, world, opts) {
    if (!c || !world || !RS.Save || !RS.Save.isDiscovered) return;
    const places = placesFor(world);
    if (!places.length) return;
    const player = opts && opts.player;
    const raid = opts && opts.raid;
    const curBiome = (player && RS.Biomes && RS.Biomes.at) ? RS.Biomes.at(player.x, player.y) : null;
    let curTownId = null;
    if (player && RS.World && RS.World.inTown) {
      const villages = RS.VILLAGES || [];
      const pad = (RS.TOWN && RS.TOWN.arrivePad) || 30;
      for (let i = 0; i < villages.length; i++) {
        if (RS.World.inTown(villages[i], player.x, player.y, pad)) { curTownId = villages[i].id; break; }
      }
    }
    const discovered = [];
    for (let i = 0; i < places.length; i++) {
      const p = places[i];
      if (RS.Save.isDiscovered(p.key)) discovered.push(p);
    }
    if (!discovered.length) return;
    function isCurrent(p) {
      if (p.kind === 'biome') return !!(curBiome && curBiome.id === p.biomeId);
      if (p.kind === 'village') return !!(curTownId && curTownId === p.id);
      return false;
    }
    discovered.sort(function (a, b) {
      const ca = isCurrent(a), cb = isCurrent(b);
      if (ca !== cb) return ca ? -1 : 1;
      return CAT_ORDER.indexOf(a.kind) - CAT_ORDER.indexOf(b.kind);
    });

    const mapRect = { x: x0, y: y0, w: world.w * s, h: world.h * s };
    const occupied = [];
    const specs = [];

    for (let i = 0; i < discovered.length; i++) {
      const p = discovered[i];
      const px = x0 + p.x * s, py = y0 + p.y * s;
      const cur = p.kind === 'biome' ? (curBiome && curBiome.id === p.biomeId) : (p.kind === 'village' && curTownId === p.id);
      if (p.kind === 'biome' || p.kind === 'village' || p.kind === 'landmark' || p.kind === 'cave') {
        const r = p.kind === 'biome' ? 5.6 : (p.kind === 'village' ? 5.3 : 4.7);
        drawBadge(c, px, py, r, p.color, p.kind, { badgeLine: 1.25, glyphColor: '#fff6dc' });
        occupied.push({ x: px - r - 0.6, y: py - r - 0.6, w: r * 2 + 1.2, h: r * 2 + 1.2 });
        specs.push({
          px: px, py: py, r: r,
          text: p.shortUpper,
          color: cur ? '#fff7dc' : (p.kind === 'biome' || p.kind === 'village' ? p.color : '#fff3d2'),
          font: p.kind === 'biome' ? (cur ? 7.7 : 6.9) : (p.kind === 'village' ? (cur ? 7.2 : 6.4) : 6.0),
          cur: cur,
        });
      } else if (p.kind === 'lair') {
        const r = 8;
        occupied.push({ x: px - r, y: py - r, w: r * 2, h: r * 2 });
        specs.push({
          px: px, py: py, r: r,
          text: p.shortUpper,
          color: '#ffe9a8', font: 6.5, cur: false,
        });
      } else if (p.kind === 'extraction') {
        const r = 6.4;
        const z = raid ? findZoneById(raid.zones, p.id) : null;
        const sealed = z && z.open === false;
        drawGlyph(c, 'extraction', px, py, 4.0, sealed ? '#d9b678' : '#eaffee');
        occupied.push({ x: px - r, y: py - r, w: r * 2, h: r * 2 });
        specs.push({
          px: px, py: py, r: r,
          text: p.shortUpper,
          color: sealed ? '#e6cf9d' : '#bff2c8', font: 6.1, cur: false,
        });
      }
    }

    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      placeLabel(c, sp.px, sp.py, sp.r, sp.text, sp.color, sp.font, mapRect, occupied, MM_LABEL_CFG, sp.cur, true);
    }
  }

  // ------------------------------------------------------------- world map
  let modal = null, stage = null, canvas = null, closeBtn = null, listEl = null;
  let countEl = null, fillEl = null, xpEl = null, titleEl = null, kickerEl = null, headIcoEl = null;
  let mapOpen = false;
  let currentWorld = null;
  let currentPlayer = null;
  let selectedKey = null;
  let mapLayout = null;
  let lastError = null;

  function layoutMap() {
    if (!stage || !canvas) return null;
    const cssW = Math.max(120, stage.clientWidth);
    const cssH = Math.max(100, stage.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    mapLayout = { cssW: cssW, cssH: cssH, dpr: dpr };
    return mapLayout;
  }

  function drawMap() {
    if (!mapOpen || !canvas || !currentWorld) return;
    const world = currentWorld;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const lay = mapLayout || layoutMap();
    if (!lay) return;
    const W = lay.cssW, H = lay.cssH, dpr = lay.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Dark parchment stage with a subtle diagonal hatch.
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#20170d');
    bg.addColorStop(0.5, '#15100a');
    bg.addColorStop(1, '#0d0905');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.globalAlpha = 0.055;
    ctx.strokeStyle = '#e0c8a0';
    ctx.lineWidth = 1;
    for (let i = -H; i < W + H; i += 22) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + H, H); ctx.stroke();
    }
    ctx.restore();

    // Fit the 3:2 world map inside the stage.
    const pad = Math.max(6, Math.min(16, Math.min(W, H) * 0.035));
    let mapW = W - pad * 2;
    let mapH = mapW * (world.h / world.w);
    const maxH = H - pad * 2;
    if (mapH > maxH) { mapH = maxH; mapW = mapH * (world.w / world.h); }
    const mapX = (W - mapW) / 2;
    const mapY = (H - mapH) / 2;
    const mapRect = { x: mapX, y: mapY, w: mapW, h: mapH };

    // Shadowed frame behind the map sheet.
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.62)';
    roundRectPath(ctx, mapX - 4, mapY - 4, mapW + 8, mapH + 8, 7);
    ctx.fill();
    ctx.restore();

    // Base terrain sheet (cropped to the world rect so it fills the sheet).
    const s = world.minimapS || (160 / world.w);
    const sx0 = world.minimapX0 || 0;
    const sy0 = world.minimapY0 !== undefined ? world.minimapY0 : 0;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    roundRectPath(ctx, mapX, mapY, mapW, mapH, 2);
    ctx.clip();
    ctx.drawImage(world.minimap, sx0, sy0, world.w * s, world.h * s, mapX, mapY, mapW, mapH);

    // Fog of war: same explored mask as the minimap. Undiscovered areas stay
    // dark; discovered markers are drawn on top afterwards.
    const fog = fogSnapshot(world);
    if (fog && fog.mask) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(fog.mask, 0, 0, fog.maskW, fog.maskH, mapX, mapY, mapW, mapH);
    }

    // Faint atlas grid lines (every 3000 world units) for a cartographic feel.
    ctx.globalAlpha = 0.13;
    ctx.strokeStyle = '#f5deb4';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let gx = 3000; gx < world.w; gx += 3000) {
      const px = mapX + (gx / world.w) * mapW;
      ctx.moveTo(px, mapY); ctx.lineTo(px, mapY + mapH);
    }
    for (let gy = 3000; gy < world.h; gy += 3000) {
      const py = mapY + (gy / world.h) * mapH;
      ctx.moveTo(mapX, py); ctx.lineTo(mapX + mapW, py);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.restore();

    // Discovered places: icon badge + full name pill. Undiscovered places are
    // not drawn at all and remain hidden under the fog sheet.
    const places = placesFor(world);
    const discovered = [];
    for (let i = 0; i < places.length; i++) {
      if (RS.Save && RS.Save.isDiscovered && RS.Save.isDiscovered(places[i].key)) discovered.push(places[i]);
    }
    discovered.sort(function (a, b) {
      return CAT_ORDER.indexOf(a.kind) - CAT_ORDER.indexOf(b.kind);
    });

    if (discovered.length) {
      const iconR = Math.max(7.5, Math.min(12.5, mapW / 68));
      const fontPx = Math.max(9.5, Math.min(12.5, mapW / 76 + 5));
      const occupied = [];
      const specs = [];
      for (let i = 0; i < discovered.length; i++) {
        const p = discovered[i];
        const px = mapX + (p.x / world.w) * mapW;
        const py = mapY + (p.y / world.h) * mapH;
        const selected = selectedKey === p.key;
        drawBadge(ctx, px, py, iconR, p.color, p.kind, {
          badgeLine: 1.8, glyphColor: '#fff6dc', selected: selected,
        });
        occupied.push({ x: px - iconR - 1.5, y: py - iconR - 1.5, w: iconR * 2 + 3, h: iconR * 2 + 3 });
        specs.push({
          px: px, py: py, r: iconR, text: p.name, color: p.color,
          font: fontPx, cur: selected,
        });
      }
      for (let i = 0; i < specs.length; i++) {
        const sp = specs[i];
        placeLabel(ctx, sp.px, sp.py, sp.r, sp.text, sp.color, sp.font, mapRect, occupied, MAP_LABEL_CFG, sp.cur);
      }
    }

    // Player arrow when the atlas is opened during a raid.
    if (currentPlayer) {
      const px = mapX + (currentPlayer.x / world.w) * mapW;
      const py = mapY + (currentPlayer.y / world.h) * mapH;
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = '#ffe066';
      ctx.beginPath(); ctx.arc(px, py, iconR0(mapW), 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.translate(px, py);
      ctx.rotate(currentPlayer.angle || 0);
      ctx.fillStyle = '#fff8dc';
      ctx.beginPath();
      ctx.moveTo(10, 0); ctx.lineTo(-6.5, -6.5); ctx.lineTo(-3.2, 0); ctx.lineTo(-6.5, 6.5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,170,70,0.95)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    // Golden frame around the sheet.
    ctx.save();
    ctx.strokeStyle = '#b6964c';
    ctx.lineWidth = 2.2;
    roundRectPath(ctx, mapX, mapY, mapW, mapH, 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,238,190,0.55)';
    ctx.lineWidth = 0.9;
    roundRectPath(ctx, mapX + 2, mapY + 2, mapW - 4, mapH - 4, 1.5);
    ctx.stroke();
    ctx.restore();

    // Corner compass rose (top-right of the stage).
    drawCompass(ctx, W - pad - 22, pad + 22, Math.max(12, Math.min(20, Math.min(W, H) * 0.045)));
  }

  function iconR0(mapW) {
    return Math.max(7.5, Math.min(12.5, mapW / 68));
  }

  function drawCompass(ctx, cx, cy, r) {
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = '#b6964c';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,238,190,0.4)';
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.7, 0, TAU); ctx.stroke();
    // Four-point star
    ctx.fillStyle = '#ffd166';
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      const len = i === 0 ? r * 0.86 : r * 0.62;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
      ctx.lineTo(cx + Math.cos(a + 0.55) * r * 0.22, cy + Math.sin(a + 0.55) * r * 0.22);
      ctx.lineTo(cx, cy);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#fff3c8';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.11, 0, TAU); ctx.fill();
    ctx.restore();
  }

  // ------------------------------------------------------------- list panel
  function refreshPanel() {
    if (!currentWorld || !countEl) return;
    const world = currentWorld;
    const places = placesFor(world);
    const region = world.region || {};
    if (titleEl) titleEl.textContent = 'WORLD MAP';
    if (kickerEl) kickerEl.textContent = 'ATLAS OF ' + String(region.name || 'THE WHISPERING WOODS').toUpperCase();

    let discovered = 0, xpTotal = 0;
    for (let i = 0; i < places.length; i++) {
      if (RS.Save.isDiscovered(places[i].key)) {
        discovered++;
        xpTotal += places[i].xp || 0;
      }
    }
    countEl.textContent = discovered + ' / ' + places.length;
    if (fillEl) fillEl.style.width = (places.length ? (discovered / places.length) * 100 : 0) + '%';
    if (xpEl) xpEl.textContent = '+' + xpTotal + ' XP';

    if (!listEl) return;
    let html = '';
    for (let c = 0; c < CAT_ORDER.length; c++) {
      const kind = CAT_ORDER[c];
      const cat = CATS[kind];
      const catPlaces = [];
      for (let i = 0; i < places.length; i++) {
        if (places[i].kind === kind && RS.Save.isDiscovered(places[i].key)) catPlaces.push(places[i]);
      }
      const totalOfKind = places.filter(function (p) { return p.kind === kind; }).length;
      if (!catPlaces.length) continue;
      catPlaces.sort(function (a, b) { return a.name.localeCompare(b.name); });
      html += '<div class="map-group">' +
        '<div class="map-group-head">' +
          '<span class="map-group-ico">' + (RS.Icons ? RS.Icons.svg(cat.icon) : '') + '</span>' +
          '<span class="map-group-name">' + escHtml(cat.label) + '</span>' +
          '<span class="map-group-count">' + catPlaces.length + ' / ' + totalOfKind + '</span>' +
        '</div>';
      for (let j = 0; j < catPlaces.length; j++) {
        const p = catPlaces[j];
        const sel = selectedKey === p.key ? ' selected' : '';
        html += '<button class="map-row' + sel + '" type="button" data-key="' + escHtml(p.key) + '">' +
          '<span class="map-row-ico" style="color:' + escHtml(p.color) + '">' + (RS.Icons ? RS.Icons.svg(p.icon) : '') + '</span>' +
          '<span class="map-row-name">' + escHtml(p.name) + '</span>' +
          '<span class="map-row-xp">+' + (p.xp || 0) + ' XP</span>' +
          '</button>';
      }
      html += '</div>';
    }
    if (!html) {
      html = '<div class="map-empty">No places discovered yet in this region.<br>Reach a landmark, village, biome, boss lair, cave entrance or extraction to mark it on the map.</div>';
    }
    listEl.innerHTML = html;
    const rows = listEl.querySelectorAll('.map-row');
    for (let i = 0; i < rows.length; i++) {
      rows[i].addEventListener('click', function () {
        const k = this.getAttribute('data-key');
        selectedKey = (selectedKey === k) ? null : k;
        refreshPanel();
        drawMap();
      });
    }
  }

  // ------------------------------------------------------------- open/close
  function openMap(worldArg, playerArg) {
    if (mapOpen) return true;
    const game = window.__game;
    const scr = game ? game.screen : null;
    if (!worldArg && scr !== 'raid' && scr !== 'base') return false;
    const world = worldArg || (game && game.world) || (game && game.titleWorld);
    const raidScreen = worldArg || scr === 'raid';
    const player = playerArg || (raidScreen && game ? game.player : null);
    if (!world || world.isDungeon || !world.minimap) return false;
    if (RS.UI && RS.UI.isPortraitLocked && RS.UI.isPortraitLocked()) return false;
    if (RS.LootUI && RS.LootUI.isOpen && RS.LootUI.isOpen()) return false;
    if (RS.Pause && RS.Pause.isOpen && RS.Pause.isOpen()) return false;
    if (RS.Settings && RS.Settings.isOpen && RS.Settings.isOpen()) return false;
    if (!modal) return false;
    if (RS.UI && RS.UI.closeZones) RS.UI.closeZones();
    if (RS.UI && RS.UI.flushFog) RS.UI.flushFog();
    if (game && game.input && game.input.reset) game.input.reset();
    mapOpen = true;
    currentWorld = world;
    currentPlayer = player || null;
    selectedKey = null;
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
    layoutMap();
    refreshPanel();
    drawMap();
    if (RS.Audio && RS.Audio.uiOpen) RS.Audio.uiOpen();
    return true;
  }

  function closeMap() {
    if (!mapOpen) return;
    mapOpen = false;
    if (modal) {
      modal.classList.add('hidden');
      modal.setAttribute('aria-hidden', 'true');
    }
    currentWorld = null;
    currentPlayer = null;
    selectedKey = null;
    if (RS.Audio && RS.Audio.uiClose) RS.Audio.uiClose();
    const game = window.__game;
    if (game && game.input && game.input.reset) game.input.reset();
  }

  function toggleMap() {
    if (mapOpen) { closeMap(); return false; }
    const game = window.__game;
    const scr = game ? game.screen : null;
    if (scr && scr !== 'raid' && scr !== 'base') return false;
    return openMap();
  }

  function isMapOpen() { return mapOpen; }

  function init() {
    modal = document.getElementById('world-map-modal');
    stage = document.getElementById('map-stage');
    canvas = document.getElementById('world-map-canvas');
    closeBtn = document.getElementById('map-close');
    listEl = document.getElementById('map-list');
    countEl = document.getElementById('map-count');
    fillEl = document.getElementById('map-progress-fill');
    xpEl = document.getElementById('map-xp-val');
    titleEl = document.getElementById('map-title');
    kickerEl = document.getElementById('map-kicker');
    headIcoEl = document.getElementById('map-head-ico');
    if (headIcoEl && RS.Icons && !headIcoEl.firstChild) headIcoEl.innerHTML = RS.Icons.svg('disc_map');
    if (closeBtn) closeBtn.addEventListener('click', function (e) { e.preventDefault(); closeMap(); });
    if (modal) modal.addEventListener('click', function (e) {
      if (e.target === modal) closeMap();
    });

    // Click / tap the minimap to open the atlas; 'M' toggles it, Esc closes.
    const mmWrap = document.getElementById('minimap-wrap');
    if (mmWrap) {
      mmWrap.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        toggleMap();
      });
    }
    const baseMapBtn = document.getElementById('base-map-btn');
    if (baseMapBtn) {
      baseMapBtn.addEventListener('click', function (e) {
        e.preventDefault();
        if (RS.Audio && RS.Audio.unlock) RS.Audio.unlock();
        openMap();
      });
    }

    window.addEventListener('keydown', function (e) {
      if (e.defaultPrevented) return;
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const isM = e.key === 'm' || e.key === 'M';
      const isEsc = e.key === 'Escape';
      if (mapOpen) {
        if (isEsc || isM) {
          e.preventDefault();
          e.stopPropagation();
          if (e.stopImmediatePropagation) e.stopImmediatePropagation();
          closeMap();
          return;
        }
        // Swallow gameplay keys while the atlas is up so the paused raid's
        // input bindings never queue moves, abilities or actions. Keep native
        // keyboard navigation for the discovered-place list (Tab / Enter /
        // Space / arrows / paging) working inside the modal.
        const key = e.key;
        const allowNative = key === 'Tab' || key === 'Enter' || key === ' ' ||
          key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight' ||
          key === 'Home' || key === 'End' || key === 'PageUp' || key === 'PageDown';
        if (!allowNative) e.preventDefault();
        e.stopPropagation();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        return;
      }
      if (isM) {
        const game = window.__game;
        const scr = game ? game.screen : null;
        if (scr === 'raid' || scr === 'base') {
          e.preventDefault();
          e.stopPropagation();
          if (e.stopImmediatePropagation) e.stopImmediatePropagation();
          toggleMap();
        }
      }
    }, true);

    window.addEventListener('resize', function () {
      if (!mapOpen) return;
      layoutMap();
      drawMap();
    });
    if (typeof ResizeObserver === 'function' && stage) {
      try {
        const ro = new ResizeObserver(function () {
          if (!mapOpen) return;
          layoutMap();
          drawMap();
        });
        ro.observe(stage);
      } catch (err) { /* resize listener covers it */ }
    }
  }

  RS.Discovery = {
    CATS: CATS,
    CAT_ORDER: CAT_ORDER,
    init: init,
    placesFor: placesFor,
    update: update,
    discoverBiome: discoverBiome,
    discoverVillage: discoverVillage,
    markCave: markCave,
    announce: announce,
    isBiomeDiscovered: isBiomeDiscovered,
    isVillageDiscovered: isVillageDiscovered,
    drawMinimapMarkers: drawMinimapMarkers,
    fogFor: fogSnapshot,
    openMap: openMap,
    closeMap: closeMap,
    toggleMap: toggleMap,
    isMapOpen: isMapOpen,
    drawMap: drawMap,
    getProgress: function (world) {
      const places = placesFor(world || currentWorld);
      let n = 0, total = 0, xp = 0;
      for (let i = 0; i < places.length; i++) {
        total++;
        if (RS.Save && RS.Save.isDiscovered && RS.Save.isDiscovered(places[i].key)) { n++; xp += places[i].xp || 0; }
      }
      return { discovered: n, total: total, xp: xp };
    },
    get lastError() { return lastError; },
  };
})();
