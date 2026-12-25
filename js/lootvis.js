// Raidscape — loot visibility, rarity beams, OSRS ground-item labels,
// map markers (loot, threats, bosses, spotted AI raiders, extraction, gravestone)
// and custom player pings (touch + desktop).
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U || {
    clamp: function (v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); },
    roundRect: function (ctx, x, y, w, h, r) {
      r = Math.min(r || 0, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    }
  };
  const TAU = Math.PI * 2;

  const VALUE_STEPS = [0, 25, 100, 250, 500, 1000, 2500];
  const RARITY_LABELS = {
    common:    { short: 'ALL',   label: 'All',      color: '#9fb0c2' },
    uncommon:  { short: 'MAG+',  label: 'Magic+',   color: '#5fe0a0' },
    rare:      { short: 'RARE+', label: 'Rare+',    color: '#4da3ff' },
    epic:      { short: 'EPIC+', label: 'Epic+',    color: '#c07bff' },
    legendary: { short: 'LEG',   label: 'Legend',   color: '#ffb347' },
  };

  const PING_TYPES = [
    { id: 'waypoint', label: 'Waypoint', short: 'WAY', color: '#ffd166', icon: 'flag' },
    { id: 'loot',     label: 'Loot',     short: 'LOOT', color: '#5fe0a0', icon: 'gem' },
    { id: 'threat',   label: 'Threat',   short: 'WARN', color: '#ff5d5d', icon: 'warn' },
    { id: 'boss',     label: 'Boss',     short: 'BOSS', color: '#ffb347', icon: 'crown' },
    { id: 'extract',  label: 'Extract',  short: 'EXIT', color: '#8fe4a0', icon: 'portal' },
  ];
  const PING_MAP = {};
  for (let i = 0; i < PING_TYPES.length; i++) PING_MAP[PING_TYPES[i].id] = PING_TYPES[i];

  const DEFAULTS = {
    minRarity: 'common',
    minValue: 0,
    lootBeams: true,
    groundLabels: true,
    showValues: true,
    mapLoot: true,
    mapThreats: true,
    mapBosses: true,
    mapRaiders: true,
    mapExtraction: true,
    mapGravestone: true,
    mapPings: true,
  };

  const MAX_PINGS = 8;
  const PING_LIFETIME = 180;       // seconds
  const RAIDER_SPOT_DIST = 780;    // world units
  const RAIDER_LINGER = 25;        // seconds after losing sight

  // Runtime state (reset per raid for pings & spotted raiders)
  const pings = [];
  const spottedRaiders = {};       // key -> { id, x, y, name, alive, lastSeen, alerted, hpFrac, visible, worldKey }
  // World identity for raid-local markers (P160). Verdant and Ash are distinct
  // native worlds that share the same local coordinate space, and dungeon floors
  // can reuse enemy ids, so every ping and raider sighting record is bound to
  // the exact World/floor it belongs to. Keys are stable per native identity
  // (region+seed; dungeon id+floor+parent region) and memoised per world object,
  // so returning to the same cached native world restores unexpired markers.
  const worldKeyMemo = new WeakMap();
  function worldKeyOf(world) {
    if (!world || typeof world !== 'object') return null;
    let k = worldKeyMemo.get(world);
    if (k) return k;
    const rid = (world.region && world.region.id) || 'unknown';
    k = world.isDungeon
      ? 'dw:' + (world.id || 'dw') + ':f' + (world.floorIndex || 1) + ':' + rid
      : 'w:' + rid + ':' + (world.seed >>> 0);
    worldKeyMemo.set(world, k);
    return k;
  }
  function currentWorld() {
    const g = window.__game;
    return (g && g.world) || null;
  }
  let activePingType = 'waypoint';
  let pingSeq = 1;
  let lastAtlasRect = null;        // { x, y, w, h, worldW, worldH, world }
  let gravestoneVisited = false;
  let hudEl = {};
  let settingsEl = {};
  let atlasBarEl = null;
  let initialized = false;

  // ------------------------------------------------------------------ helpers
  function hexA(hex, a) {
    if (!hex || hex[0] !== '#') return 'rgba(255,215,120,' + a + ')';
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  function formatGp(v) {
    const n = Math.max(0, Math.round(v || 0));
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M gp';
    if (n >= 10000) return Math.round(n / 1000) + 'k gp';
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k gp';
    return n + ' gp';
  }

  function rarityOrder() {
    return RS.RARITY_ORDER || ['common', 'uncommon', 'rare', 'epic', 'legendary'];
  }

  function rarityRank(r) {
    const idx = rarityOrder().indexOf(r || 'common');
    return idx >= 0 ? idx : 0;
  }

  function rarityColor(r) {
    const info = RS.RARITY && RS.RARITY[r];
    return (info && info.color) || '#9fb0c2';
  }

  function itemValue(id, count) {
    const def = RS.ITEMS && RS.ITEMS[id];
    if (!def) return 0;
    const unit = typeof def.value === 'number' ? def.value : 0;
    return unit * Math.max(1, count || 1);
  }

  // ------------------------------------------------------------------ settings
  function getSettings() {
    const save = RS.Save && RS.Save.data;
    if (!save) return Object.assign({}, DEFAULTS);
    if (!save.settings) save.settings = {};
    if (!save.settings.lootVis || typeof save.settings.lootVis !== 'object') {
      save.settings.lootVis = Object.assign({}, DEFAULTS);
    }
    const lv = save.settings.lootVis;
    for (const k in DEFAULTS) {
      if (lv[k] === undefined) lv[k] = DEFAULTS[k];
    }
    if (rarityOrder().indexOf(lv.minRarity) < 0) lv.minRarity = 'common';
    if (typeof lv.minValue !== 'number' || !isFinite(lv.minValue) || lv.minValue < 0) lv.minValue = 0;
    return lv;
  }

  function getFlag(key) {
    return !!getSettings()[key];
  }

  function setSetting(key, val) {
    const lv = getSettings();
    lv[key] = val;
    if (RS.Save && RS.Save.save) RS.Save.save();
    syncSettingsUi();
    syncHudUi();
    if (RS.Discovery && RS.Discovery.isMapOpen && RS.Discovery.isMapOpen() && RS.Discovery.redrawMap) {
      RS.Discovery.redrawMap();
    }
    return lv[key];
  }

  function showToast(msg, col) {
    if (RS.Collection && RS.Collection.showToast) {
      RS.Collection.showToast('LOOT', String(msg || ''), col || '#ffd166');
    } else if (RS.UI && RS.UI.showHint) {
      RS.UI.showHint(String(msg || ''), 2);
    }
  }

  function cycleRarityFilter() {
    const order = rarityOrder();
    const lv = getSettings();
    const next = order[(order.indexOf(lv.minRarity) + 1) % order.length];
    setSetting('minRarity', next);
    const info = RARITY_LABELS[next] || { label: next, color: '#ffd166' };
    if (RS.Audio && RS.Audio.uiClick) RS.Audio.uiClick();
    showToast('Loot Filter: ' + info.label + (lv.minValue > 0 ? ' · ' + formatGp(lv.minValue) + '+' : ''), info.color);
    return next;
  }

  function toggleGroundLabels() {
    const next = !getSettings().groundLabels;
    setSetting('groundLabels', next);
    if (RS.Audio && RS.Audio.uiClick) RS.Audio.uiClick();
    showToast(next ? 'Ground Labels: ON' : 'Ground Labels: OFF', next ? '#5fe0a0' : '#9fb0c2');
    return next;
  }

  // ------------------------------------------------------------------ loot filter
  function itemPasses(item) {
    if (!item || !item.id) return false;
    const def = RS.ITEMS && RS.ITEMS[item.id];
    if (!def) return false;
    // Always show raid keys & quest items so players never miss progression drops.
    if (def.raidKey || def.questItem) return true;
    const lv = getSettings();
    const rank = rarityRank(def.rarity);
    const minRank = rarityRank(lv.minRarity);
    if (rank < minRank) return false;
    if (lv.minValue > 0) {
      const val = itemValue(item.id, item.count);
      if (val < lv.minValue) return false;
    }
    return true;
  }

  function filterItems(items) {
    if (!items || !items.length) return [];
    const grouped = {};
    const out = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!itemPasses(it)) continue;
      const def = RS.ITEMS[it.id];
      const count = Math.max(1, it.count || 1);
      if (grouped[it.id]) {
        grouped[it.id].count += count;
        grouped[it.id].value += itemValue(it.id, count);
      } else {
        const entry = {
          id: it.id,
          def: def,
          count: count,
          rank: rarityRank(def.rarity),
          value: itemValue(it.id, count),
          color: rarityColor(def.rarity),
        };
        grouped[it.id] = entry;
        out.push(entry);
      }
    }
    out.sort(function (a, b) {
      if (b.rank !== a.rank) return b.rank - a.rank;
      if (b.value !== a.value) return b.value - a.value;
      return a.def.name < b.def.name ? -1 : (a.def.name > b.def.name ? 1 : 0);
    });
    return out;
  }

  function containerSummary(con) {
    if (!con || con.broken || con.state === 'empty' || con.portal) {
      return { pass: false, bestRank: -1, color: '#9fb0c2', totalValue: 0, items: [] };
    }
    if (con.items && con.items.length) {
      const passing = filterItems(con.items);
      if (!passing.length) {
        return { pass: false, bestRank: -1, color: '#9fb0c2', totalValue: 0, items: [] };
      }
      let totalValue = 0;
      for (let i = 0; i < passing.length; i++) totalValue += passing[i].value;
      return {
        pass: true,
        bestRank: passing[0].rank,
        color: passing[0].color,
        totalValue: totalValue,
        items: passing,
      };
    }
    // Closed container whose items roll on open: check glintRank against minRarity.
    const lv = getSettings();
    const minRank = rarityRank(lv.minRarity);
    const gr = con.glintRank || 0;
    const pass = con.type === 'keycache' || con.journal || gr >= minRank;
    const rName = rarityOrder()[Math.max(0, Math.min(4, gr))] || 'common';
    return {
      pass: pass,
      bestRank: gr,
      color: rarityColor(rName),
      totalValue: 0,
      items: [],
    };
  }

  function shouldDrawBeam(con) {
    const lv = getSettings();
    if (!lv.lootBeams) return false;
    const sum = containerSummary(con);
    if (!sum.pass) return false;
    if (con.type === 'drop') return true;
    return con.state === 'open' && sum.bestRank >= 1;
  }

  // ------------------------------------------------------------------ gravestone
  function currentRegionId(world) {
    if (world && world.regionId) return world.regionId;
    if (world && world.region && world.region.id) return world.region.id;
    const g = window.__game;
    if (g && g.raid && g.raid.regionId) return g.raid.regionId;
    if (RS.Regions && RS.Regions.currentId) return RS.Regions.currentId;
    return 'whispering_woods';
  }

  function recordDeath(regionId, x, y, info) {
    const save = RS.Save && RS.Save.data;
    if (!save || typeof x !== 'number' || typeof y !== 'number') return;
    if (!save.gravestones || typeof save.gravestones !== 'object') save.gravestones = {};
    const rid = regionId || currentRegionId();
    save.gravestones[rid] = {
      regionId: rid,
      x: Math.round(x),
      y: Math.round(y),
      time: Date.now(),
      lostValue: (info && info.lostValue) || 0,
      killer: (info && info.killer) || '',
    };
    if (RS.Save && RS.Save.save) RS.Save.save();
  }

  function getGravestone(regionId) {
    const save = RS.Save && RS.Save.data;
    if (!save || !save.gravestones) return null;
    const rid = regionId || currentRegionId();
    return save.gravestones[rid] || null;
  }

  function clearGravestone(regionId) {
    const save = RS.Save && RS.Save.data;
    if (!save || !save.gravestones) return;
    const rid = regionId || currentRegionId();
    delete save.gravestones[rid];
    if (RS.Save && RS.Save.save) RS.Save.save();
  }

  // ------------------------------------------------------------------ custom pings
  function addPing(x, y, type, label, world) {
    if (typeof x !== 'number' || typeof y !== 'number') return null;
    const t = PING_MAP[type] ? type : activePingType;
    const info = PING_MAP[t] || PING_TYPES[0];
    const wkey = worldKeyOf(world === undefined ? currentWorld() : world);
    // If clicking right on top of an existing ping IN THIS WORLD, remove it
    // (toggle behavior). The same local coordinates in another realm are a
    // separate marker and never toggle the foreign one away.
    for (let i = pings.length - 1; i >= 0; i--) {
      if (pings[i].worldKey !== wkey) continue;
      if (Math.hypot(pings[i].x - x, pings[i].y - y) < 260) {
        pings.splice(i, 1);
        if (RS.Audio && RS.Audio.uiClose) RS.Audio.uiClose();
        showToast('Ping removed', '#9fb0c2');
        return null;
      }
    }
    const p = {
      id: pingSeq++,
      x: x,
      y: y,
      type: t,
      label: label || info.label,
      color: info.color,
      worldKey: wkey,
      createdAt: performance.now() / 1000,
    };
    pings.push(p);
    while (pings.length > MAX_PINGS) pings.shift();
    if (RS.Audio && RS.Audio.uiOpen) RS.Audio.uiOpen();
    showToast(info.label + ' ping placed', info.color);
    return p;
  }

  function removeNearestPing(x, y, maxDist, world) {
    const wkey = worldKeyOf(world === undefined ? currentWorld() : world);
    let best = -1, bestD = maxDist || 500;
    for (let i = 0; i < pings.length; i++) {
      if (pings[i].worldKey !== wkey) continue;
      const d = Math.hypot(pings[i].x - x, pings[i].y - y);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best >= 0) {
      pings.splice(best, 1);
      if (RS.Audio && RS.Audio.uiClose) RS.Audio.uiClose();
      showToast('Ping removed', '#9fb0c2');
      return true;
    }
    return false;
  }

  function clearPings() {
    if (!pings.length) return;
    pings.length = 0;
    if (RS.Audio && RS.Audio.uiClose) RS.Audio.uiClose();
    showToast('All pings cleared', '#9fb0c2');
    if (RS.Discovery && RS.Discovery.isMapOpen && RS.Discovery.isMapOpen() && RS.Discovery.redrawMap) {
      RS.Discovery.redrawMap();
    }
  }

  function dropQuickPing() {
    const g = window.__game;
    if (!g || g.screen !== 'raid' || !g.player) return;
    addPing(g.player.x, g.player.y, activePingType, undefined, g.world);
  }

  function resetRaid() {
    pings.length = 0;
    for (const k in spottedRaiders) delete spottedRaiders[k];
    gravestoneVisited = false;
  }

  // ------------------------------------------------------------------ update loop
  function isAiRaider(e) {
    if (!e) return false;
    if (e.type === 'raider' || e.kind === 'raider') return true;
    if (e.def && (e.def.kind === 'raider' || e.def.id === 'raider')) return true;
    return false;
  }

  function update(dt, raid, player, combat, world) {
    const now = performance.now() / 1000;
    const wkey = worldKeyOf(world);
    // Expire old custom pings (lifetime is raid-global across realms)
    for (let i = pings.length - 1; i >= 0; i--) {
      if (now - pings[i].createdAt > PING_LIFETIME) pings.splice(i, 1);
    }

    // Age every world's sightings before checking for new alerts. Only raiders
    // spotted in the current world below regain visibility.
    for (const k in spottedRaiders) {
      const rInfo = spottedRaiders[k];
      rInfo.visible = false;
      if (now - rInfo.lastSeen >= RAIDER_LINGER) delete spottedRaiders[k];
    }
    // Aggregate simultaneous new raider sightings within this one update so a
    // swarm of raiders produces a single counted HUD notice, never one toast
    // per enemy. Marker inserts/visibility/lastSeen and the settings gate are
    // untouched; only notice emission is batched.
    let newRaiderSpots = 0;
    if (combat && combat.enemies && player) {
      for (let i = 0; i < combat.enemies.length; i++) {
        const e = combat.enemies[i];
        if (!isAiRaider(e)) continue;
        // Namespace by world so equal enemy ids in different realms/floors
        // can never overwrite each other's sighting record.
        const key = (wkey || 'nw') + '|' + (e.id != null ? String(e.id) : ('r_' + i));
        if (!e.alive) {
          delete spottedRaiders[key];
          continue;
        }
        const d = Math.hypot(e.x - player.x, e.y - player.y);
        const spotted = d <= RAIDER_SPOT_DIST || e.state === 'combat';
        if (spotted) {
          const isNew = !spottedRaiders[key];
          spottedRaiders[key] = {
            id: key,
            x: e.x,
            y: e.y,
            name: (e.def && e.def.name) || 'AI Raider',
            alerted: e.state === 'combat',
            hpFrac: e.maxHp > 0 ? U.clamp(e.hp / e.maxHp, 0, 1) : 1,
            lastSeen: now,
            visible: true,
            worldKey: wkey,
          };
          if (isNew && getFlag('mapRaiders')) newRaiderSpots++;
        }
      }
      if (newRaiderSpots === 1) {
        showToast('AI Raider spotted nearby!', '#ff6b5a');
      } else if (newRaiderSpots > 1) {
        showToast(newRaiderSpots + ' AI Raiders spotted nearby!', '#ff6b5a');
      }
    }

    // Check gravestone visit
    if (player && world && !world.isDungeon && !gravestoneVisited) {
      const gs = getGravestone(currentRegionId(world));
      if (gs && Math.hypot(player.x - gs.x, player.y - gs.y) < 95) {
        gravestoneVisited = true;
        showToast('Reached your previous gravestone', '#a6e3ff');
      }
    }
  }

  // ------------------------------------------------------------------ projection helper
  function projectWorld(wx, wy, hOff, cam, W, H) {
    const S3 = RS.Scene3D;
    if (S3 && S3.ready && S3.screenAt) {
      const out = S3.screenAt(wx, wy, hOff || 0);
      if (out && out.ok) return out;
      return null;
    }
    const zoom = (cam && cam.zoom) || 1;
    const cx = cam ? cam.x + (cam.shakeX || 0) : 0;
    const cy = cam ? cam.y + (cam.shakeY || 0) : 0;
    return {
      x: (wx - cx) * zoom + W / 2,
      y: (wy - cy) * zoom + H / 2 - (hOff || 0) * zoom,
      ok: true,
    };
  }

  // ------------------------------------------------------------------ OSRS ground item labels
  // Shared across every container drawn in the same frame so label stacks from
  // clustered drops are pushed clear of each other instead of overlapping.
  let placedLootRects = [];
  let lootLabelFrame = -1;
  let lootLabelFrameSeq = 0;
  const lootLabelHits = []; // { l, t, r, b, con } screen rects for tap-to-loot

  function beginLootLabelFrame() {
    lootLabelFrameSeq++;
    lootLabelFrame = lootLabelFrameSeq;
    placedLootRects = [];
    lootLabelHits.length = 0;
  }

  function rectsOverlap(a, b, pad) {
    const p = pad || 0;
    return a.r + p > b.l && a.l - p < b.r && a.b + p > b.t && a.t - p < b.b;
  }

  function drawLootLabels(ctx, con, player, cam, viewW, viewH) {
    if (lootLabelFrame !== lootLabelFrameSeq || !placedLootRects) beginLootLabelFrame();
    const lv = getSettings();
    if (!lv.groundLabels) return;
    if (!con || con.state === 'empty' || !con.items || !con.items.length) return;
    // Only show labels on ground drops or already-opened containers
    if (con.type !== 'drop' && con.state !== 'open') return;

    const chosen = filterItems(con.items);
    if (!chosen.length) return;

    const max = Math.min(4, chosen.length);
    const zoom = (cam && cam.zoom) || 1;
    const cs = 1 / zoom;
    const W = viewW || window.innerWidth || 1280;
    const H = viewH || window.innerHeight || 800;
    const camX = cam ? cam.x + (cam.shakeX || 0) : con.x;
    const camY = cam ? cam.y + (cam.shakeY || 0) : con.y;
    const s3d = !!(RS.Scene3D && RS.Scene3D.ready && RS.Scene3D.containerScreen);

    let screenX, screenY;
    if (s3d) {
      const sp = RS.Scene3D.containerScreen(con);
      if (!sp || !sp.ok) return;
      screenX = sp.x;
      screenY = sp.y;
    } else {
      screenX = (con.x - camX) * zoom + W / 2;
      screenY = (con.y - camY) * zoom + H / 2;
    }
    if (screenX < 24 || screenX > W - 24 || screenY < 48 || screenY > H - 20) return;

    const compact = zoom < 0.55 || W < 760;
    const ph = compact ? 15 : 18;
    const step = compact ? 17 : 20;
    const padX = compact ? 14 : 18;
    const total = max * step - (step - ph);
    const t0 = s3d ? -total - 6 : (-48 * zoom - total);

    ctx.save();
    if (s3d) {
      ctx.translate(screenX, screenY);
    } else {
      ctx.translate(con.x, con.y);
      ctx.scale(cs, cs);
    }
    const fontSize = compact ? 10 : 11;
    const nameFont = '700 ' + fontSize + 'px Georgia, "Times New Roman", serif';
    const valFont = '600 ' + (fontSize - 1) + 'px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';

    const rows = [];
    let maxPw = 0;
    for (let i = 0; i < max; i++) {
      const it = chosen[i];
      const nameStr = it.def.name + (it.count > 1 ? ' ×' + it.count : '');
      const valStr = (lv.showValues && it.value > 0) ? (' (' + formatGp(it.value) + ')') : '';
      ctx.font = nameFont;
      const nw = ctx.measureText(nameStr).width;
      ctx.font = valFont;
      const vw = valStr ? ctx.measureText(valStr).width : 0;
      const gemW = it.rank >= 2 ? 10 : 0;
      const pw = Math.min(nw + vw + gemW + padX, 280);
      if (pw > maxPw) maxPw = pw;
      rows.push({ it: it, nameStr: nameStr, valStr: valStr, nw: nw, vw: vw, gemW: gemW, pw: pw });
    }

    const insets = (RS.UI && RS.UI.safeInsets) || { t: 0, r: 0, b: 0, l: 0 };
    const minX = insets.l + 8, maxX = W - insets.r - 8;
    const minY = insets.t + 8, maxY = H - insets.b - 8;
    let obs = [], obsN = 0;
    if (RS.UI && RS.UI.collectObstacles) {
      obsN = RS.UI.collectObstacles(W, H);
      obs = RS.UI.obstacles || [];
    }
    const xLo = minX - screenX + maxPw / 2;
    const xHi = maxX - screenX - maxPw / 2;
    const tLo = minY - screenY;
    const tHi = maxY - total - screenY;
    if (xLo > xHi || tLo > tHi) { ctx.restore(); return; }
    const off0 = U.clamp(0, xLo, xHi);
    const top0 = U.clamp(t0, tLo, tHi);

    let playerRect = null;
    if (player) {
      if (s3d && RS.Scene3D.playerScreen) {
        const ps = RS.Scene3D.playerScreen(player);
        if (ps && ps.ok) {
          playerRect = { l: ps.x - 32, r: ps.x + 32, t: ps.headY - 6, b: ps.feetY + 8 };
        }
      } else {
        const px = (player.x - camX) * zoom + W / 2;
        const py = (player.y - camY) * zoom + H / 2;
        const halfW = 42 * zoom;
        playerRect = { l: px - halfW, r: px + halfW, t: py - 140 * zoom, b: py + 8 * zoom };
      }
    }

    const pad = 5;
    function blocked(x0, y0, x1, y1) {
      for (let k = 0; k < obsN; k++) {
        const o = obs[k];
        if (x1 > o.l - pad && x0 < o.r + pad && y1 > o.t - pad && y0 < o.b + pad) return true;
      }
      if (playerRect && x1 > playerRect.l && x0 < playerRect.r && y1 > playerRect.t && y0 < playerRect.b) return true;
      return false;
    }

    let bestOff = off0, bestTop = top0, bestScore = Infinity, found = false;
    const maxShiftX = maxPw * 0.5 + 44;
    const maxShiftY = 82;
    function consider(off, top) {
      const x0 = screenX + off - maxPw / 2, x1 = screenX + off + maxPw / 2;
      const y0 = screenY + top, y1 = y0 + total;
      if (x0 < minX || x1 > maxX || y0 < minY || y1 > maxY) return;
      if (blocked(x0, y0, x1, y1)) return;
      if (Math.abs(off - off0) > maxShiftX || Math.abs(top - top0) > maxShiftY) return;
      const sc = Math.abs(top - top0) + Math.abs(off - off0) * 0.6;
      if (sc < bestScore) { bestScore = sc; bestOff = off; bestTop = top; found = true; }
    }

    const sideOff = maxPw * 0.5 + 16;
    const xCands = [off0, off0 - sideOff, off0 + sideOff];
    for (let xi = 0; xi < xCands.length; xi++) {
      const off = U.clamp(xCands[xi], xLo, xHi);
      const yCands = [top0, top0 - 12, top0 + 12];
      for (let yi = 0; yi < yCands.length; yi++) {
        consider(off, U.clamp(yCands[yi], tLo, tHi));
      }
    }
    if (!found) { ctx.restore(); return; }

    // Cross-container de-overlap: move this stack (up, down, then sideways)
    // until it clears every label stack already placed this frame, the HUD
    // panels / touch controls and the player. If nothing is clear the label is
    // skipped this frame rather than drawn on top of another label.
    let labelHidden = false;
    {
      const stackRect = function (off, top) {
        return { l: screenX + off - maxPw / 2, r: screenX + off + maxPw / 2, t: screenY + top, b: screenY + top + total };
      };
      const hitsPlaced = function (rc) {
        for (let k = 0; k < placedLootRects.length; k++) if (rectsOverlap(rc, placedLootRects[k], 2)) return true;
        return false;
      };
      const bad = function (off, top) {
        if (off < xLo || off > xHi || top < tLo || top > tHi) return true;
        const rc = stackRect(off, top);
        if (hitsPlaced(rc)) return true;
        return blocked(rc.l, rc.t, rc.r, rc.b);
      };
      if (bad(bestOff, bestTop)) {
        let done = false;
        const vStep = Math.max(8, step);
        for (let k = 1; k <= 24 && !done; k++) {
          const up = bestTop - k * vStep;
          if (up >= tLo && !bad(bestOff, up)) { bestTop = up; done = true; break; }
          const dn = bestTop + k * vStep;
          if (dn <= tHi && !bad(bestOff, dn)) { bestTop = dn; done = true; break; }
        }
        const colStep = maxPw * 0.5 + 10;
        for (let c = 1; c <= 6 && !done; c++) {
          const cols = [bestOff + c * colStep, bestOff - c * colStep];
          for (let ci = 0; ci < cols.length && !done; ci++) {
            const off = cols[ci];
            if (off < xLo || off > xHi) continue;
            for (let k = 0; k <= 24 && !done; k++) {
              const ups = k === 0 ? [bestTop] : [bestTop - k * vStep, bestTop + k * vStep];
              for (let ui = 0; ui < ups.length; ui++) {
                if (!bad(off, ups[ui])) { bestOff = off; bestTop = ups[ui]; done = true; break; }
              }
            }
          }
        }
        if (!done) labelHidden = true;
      }
      if (!labelHidden) placedLootRects.push(stackRect(bestOff, bestTop));
    }
    if (labelHidden) { ctx.restore(); return; }

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const it = r.it;
      const py = bestTop + i * step;
      const plateOff = U.clamp(bestOff, minX - screenX + r.pw / 2, Math.max(minX - screenX + r.pw / 2, maxX - screenX - r.pw / 2));
      const plateX = plateOff - r.pw / 2;
      const midY = py + ph / 2 + 0.5;
      lootLabelHits.push({ l: screenX + plateX, t: screenY + py, r: screenX + plateX + r.pw, b: screenY + py + ph, con: con });

      ctx.save();
      U.roundRect(ctx, plateX, py, r.pw, ph, 3.5);
      ctx.fillStyle = it.rank >= 4 ? 'rgba(26, 17, 6, 0.94)' : 'rgba(11, 9, 6, 0.91)';
      ctx.fill();
      ctx.strokeStyle = hexA(it.color, it.rank >= 3 ? 1.0 : 0.88);
      ctx.lineWidth = it.rank >= 4 ? 1.7 : 1.3;
      ctx.stroke();

      const contentW = r.gemW + r.nw + r.vw;
      let cursorX = plateOff - contentW / 2;

      if (r.gemW > 0) {
        const gx = cursorX + 3.5;
        ctx.fillStyle = it.color;
        ctx.beginPath();
        ctx.moveTo(gx, midY - 3.6);
        ctx.lineTo(gx + 3.4, midY);
        ctx.lineTo(gx, midY + 3.6);
        ctx.lineTo(gx - 3.4, midY);
        ctx.closePath();
        ctx.fill();
        cursorX += r.gemW;
      }

      ctx.textAlign = 'left';
      ctx.font = nameFont;
      ctx.strokeStyle = 'rgba(6, 4, 2, 0.92)';
      ctx.lineWidth = 2.2;
      ctx.strokeText(r.nameStr, cursorX, midY);
      ctx.fillStyle = it.color;
      ctx.fillText(r.nameStr, cursorX, midY);
      cursorX += r.nw;

      if (r.valStr) {
        ctx.font = valFont;
        ctx.strokeStyle = 'rgba(6, 4, 2, 0.92)';
        ctx.lineWidth = 2.0;
        ctx.strokeText(r.valStr, cursorX, midY);
        ctx.fillStyle = '#ffd875';
        ctx.fillText(r.valStr, cursorX, midY);
      }
      ctx.restore();
    }
    ctx.restore();
  }


  // ------------------------------------------------------------------ touch tap-to-loot on ground labels
  function lootLabelAt(x, y, slop) {
    const s = slop == null ? 6 : slop;
    for (let i = lootLabelHits.length - 1; i >= 0; i--) {
      const h = lootLabelHits[i];
      if (x >= h.l - s && x <= h.r + s && y >= h.t - s && y <= h.b + s) return h.con;
    }
    return null;
  }

  function tapLootLabel(con) {
    const g = window.__game;
    const ls = g && g.lootSys;
    if (!ls || !con || !ls.player || !ls.player.alive) return false;
    if (!g.state || g.state.screen !== 'raid') return false;
    if (ls.search) return false;
    if (con.broken || con.state === 'empty' || con.portal || con.isNode) return false;
    const reach = (RS.Loot && RS.Loot.INTERACT_REACH) || 74;
    const edge = Math.hypot(con.x - ls.player.x, con.y - ls.player.y) - (con.r || 16);
    if (edge > reach) {
      if (RS.Render && RS.Render.spawnFloat) RS.Render.spawnFloat('TOO FAR', con.x, con.y - 30, '#ffb066', 12);
      return true;
    }
    const prevNear = ls.near;
    ls.near = con;
    try { ls.tryInteract(); } finally { ls.near = prevNear; }
    return true;
  }

  (function installLabelTap() {
    if (typeof window === 'undefined' || !window.addEventListener) return;
    function raidInput() {
      const g = window.__game;
      if (!g || !g.input) return null;
      if (!g.state || g.state.screen !== 'raid') {
        g.input._clearLabelContacts();
        return null;
      }
      return g.input;
    }

    window.addEventListener('pointerdown', function (e) {
      const input = raidInput();
      if (!input) return;
      // Any additional press disqualifies the original single-finger gesture.
      input._labelTap = null;
      if (e.pointerType !== 'touch') return;
      const canvas = document.getElementById('game');
      if (!canvas) return;
      // Only actual game-canvas targets may be captured here. Real HUD targets
      // (e.g. the Attack button) must keep propagating to their native control
      // even when a stale label rectangle overlaps them.
      if (e.target !== canvas) return;
      const cr = canvas.getBoundingClientRect();
      const x = e.clientX - cr.left, y = e.clientY - cr.top;
      const con = lootLabelAt(x, y, 6);
      if (!con) return;
      // Consume overlapping label hits until all those fingers lift. None
      // may replace the first candidate or fall through to canvas onDown.
      // Secondary touches can also follow a HUD press outside touchPts.
      if (e.isPrimary !== false && input._canStartLabelGesture()) {
        input._labelTap = { id: e.pointerId, x: e.clientX, y: e.clientY, con: con };
      }
      input._labelContacts.add(e.pointerId);
      // Keep the touch from becoming a MOVE/aim stick.
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
    }, { capture: true, passive: false });
    window.addEventListener('pointermove', function (e) {
      const input = raidInput();
      const cand = input && input._labelTap;
      if (!cand || cand.id !== e.pointerId) return;
      if (e.pointerType !== 'touch') return;
      if (Math.hypot(e.clientX - cand.x, e.clientY - cand.y) <= 14) return;
      // Dragged past the tap threshold: cancel the pending loot tap and hand
      // the same pointer ID and original screen origin to the native stick.
      // This event keeps propagating so the existing native onMove drives the
      // stick from here on; no synthetic events or direct state writes.
      input._labelTap = null;
      input._labelContacts.delete(e.pointerId);
      input._handoffLabelDrag(cand.id, cand.x, cand.y);
    }, { capture: true, passive: true });

    function endLabelContact(e) {
      const input = raidInput();
      if (!input || !input._labelContacts.delete(e.pointerId)) return;
      const c = input._labelTap;
      if (!c || c.id !== e.pointerId) return;
      input._labelTap = null;
      if (e.type !== 'pointerup' || Math.hypot(e.clientX - c.x, e.clientY - c.y) > 14) return;
      tapLootLabel(c.con);
    }
    window.addEventListener('pointerup', endLabelContact, true);
    window.addEventListener('pointercancel', endLabelContact, true);
  })();

  // ------------------------------------------------------------------ 3D/2D world beams, gravestone & pings
  function drawWorldOverlay(ctx, W, H, cam, time, lootSys, player, world) {
    const lv = getSettings();
    const s3d = !!(RS.Scene3D && RS.Scene3D.ready && RS.Scene3D.screenAt);

    // 1. Colored vertical rarity beams in 3D overlay (and enhanced glows)
    if (lv.lootBeams && s3d && lootSys && lootSys.containers) {
      const list = lootSys.containers;
      const haloBases = []; // ground halo centres already drawn (dedupe clustered glare)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < list.length; i++) {
        const con = list[i];
        if (!con || con.broken || con.state === 'empty' || con.portal) continue;
        if (con.type !== 'drop' && con.state !== 'open') continue;
        if (player && Math.hypot(con.x - player.x, con.y - player.y) > 1350) continue;
        const sum = containerSummary(con);
        if (!sum.pass) continue;
        // Common beams are soft & short; Uncommon+ rise into Diablo-style pillars.
        const rank = sum.bestRank;
        if (rank < 0) continue;
        if (rank === 0 && con.type !== 'drop') continue;

        const base = projectWorld(con.x, con.y, 4, cam, W, H);
        if (!base || base.x < -60 || base.x > W + 60 || base.y < -60 || base.y > H + 120) continue;
        const beamWorldH = rank === 0 ? 52 : (rank === 1 ? 105 : (rank === 2 ? 155 : (rank === 3 ? 205 : 265)));
        const top = projectWorld(con.x, con.y, beamWorldH, cam, W, H);
        if (!top) continue;

        const pulse = 0.5 + 0.5 * Math.sin(time * (2.6 + rank * 0.45) + (con.seed || i) * 0.17);
        const col = sum.color;
        const wBase = (rank === 0 ? 6 : (8 + rank * 3.2)) + pulse * (rank >= 3 ? 3.5 : 1.5);
        const alpha = rank === 0 ? 0.24 : (0.36 + rank * 0.08 + pulse * 0.12);

        // Ground halo — skip when a halo was already drawn within 24px so
        // clustered drops don't add up into a white glare blob.
        let haloDup = false;
        for (let hk = 0; hk < haloBases.length; hk++) {
          if (Math.hypot(base.x - haloBases[hk].x, base.y - haloBases[hk].y) < 24) { haloDup = true; break; }
        }
        if (!haloDup) {
        haloBases.push({ x: base.x, y: base.y });
        const gr = ctx.createRadialGradient(base.x, base.y, 0, base.x, base.y, wBase * 2.1);
        gr.addColorStop(0, hexA(col, Math.min(0.85, alpha * 1.1)));
        gr.addColorStop(0.5, hexA(col, alpha * 0.35));
        gr.addColorStop(1, hexA(col, 0));
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.ellipse(base.x, base.y, wBase * 2.1, wBase * 0.85, 0, 0, TAU);
        ctx.fill();
        }

        // Outer beam shaft
        const lg = ctx.createLinearGradient(base.x, base.y, top.x, top.y);
        lg.addColorStop(0, hexA(col, Math.min(0.88, alpha * 1.05)));
        lg.addColorStop(0.45, hexA(col, alpha * 0.55));
        lg.addColorStop(1, hexA(col, 0));
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.moveTo(base.x - wBase * 0.65, base.y);
        ctx.lineTo(base.x + wBase * 0.65, base.y);
        ctx.lineTo(top.x + wBase * 0.22, top.y);
        ctx.lineTo(top.x - wBase * 0.22, top.y);
        ctx.closePath();
        ctx.fill();

        // Bright inner core for Rare+
        if (rank >= 2) {
          const core = ctx.createLinearGradient(base.x, base.y, top.x, top.y);
          core.addColorStop(0, 'rgba(255,252,235,' + (0.45 + 0.2 * pulse).toFixed(2) + ')');
          core.addColorStop(0.6, hexA(col, 0.35));
          core.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = core;
          ctx.beginPath();
          ctx.moveTo(base.x - wBase * 0.22, base.y);
          ctx.lineTo(base.x + wBase * 0.22, base.y);
          ctx.lineTo(top.x + 1.2, top.y);
          ctx.lineTo(top.x - 1.2, top.y);
          ctx.closePath();
          ctx.fill();
        }

        // Starburst glint for Legendary / Boss drops
        if (rank >= 4 || con.bossDrop) {
          const sx = base.x, sy = base.y - (base.y - top.y) * 0.18;
          const sr = 10 + 5 * pulse;
          ctx.strokeStyle = 'rgba(255, 245, 200, ' + (0.65 + 0.3 * pulse).toFixed(2) + ')';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(sx - sr, sy); ctx.lineTo(sx + sr, sy);
          ctx.moveTo(sx, sy - sr); ctx.lineTo(sx, sy + sr);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 2. Spectral Gravestone marker in world
    if (lv.mapGravestone && world && !world.isDungeon) {
      const gs = getGravestone(currentRegionId(world));
      if (gs && player) {
        const dist = Math.hypot(gs.x - player.x, gs.y - player.y);
        if (dist < 1800) {
          const pt = projectWorld(gs.x, gs.y, 12, cam, W, H);
          const top = projectWorld(gs.x, gs.y, 92, cam, W, H);
          if (pt && top && pt.x > -40 && pt.x < W + 40 && pt.y > -40 && pt.y < H + 40) {
            const pulse = 0.5 + 0.5 * Math.sin(time * 2.4);
            ctx.save();
            // Spectral pillar
            const lg = ctx.createLinearGradient(pt.x, pt.y, top.x, top.y);
            lg.addColorStop(0, 'rgba(130, 218, 255, 0.36)');
            lg.addColorStop(1, 'rgba(130, 218, 255, 0)');
            ctx.fillStyle = lg;
            ctx.fillRect(pt.x - 8, top.y, 16, pt.y - top.y);
            // Tombstone icon
            drawGravestoneIcon(ctx, pt.x, pt.y - 16, 11, '#a6e3ff', pulse);
            // Tag
            ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textAlign = 'center';
            const distM = Math.round(dist / 24);
            const txt = 'GRAVESTONE · ' + distM + 'm';
            const tw = ctx.measureText(txt).width + 12;
            U.roundRect(ctx, top.x - tw / 2, top.y - 12, tw, 17, 4);
            ctx.fillStyle = 'rgba(10, 16, 24, 0.88)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(155, 225, 255, 0.8)';
            ctx.lineWidth = 1.2;
            ctx.stroke();
            ctx.fillStyle = '#c8f0ff';
            ctx.fillText(txt, top.x, top.y - 3);
            ctx.restore();
          }
        }
      }
    }

    // 3. Custom Player Pings in world + off-screen directional edge arrows
    if (lv.mapPings && pings.length && player) {
      const insets = (RS.UI && RS.UI.safeInsets) || { t: 0, r: 0, b: 0, l: 0 };
      const wk = worldKeyOf(world);
      for (let i = 0; i < pings.length; i++) {
        const p = pings[i];
        if (p.worldKey !== wk) continue; // only this realm's pings beacons/arrows
        const distM = Math.round(Math.hypot(p.x - player.x, p.y - player.y) / 24);
        const base = projectWorld(p.x, p.y, 6, cam, W, H);
        const top = projectWorld(p.x, p.y, 125, cam, W, H);
        const pulse = 0.5 + 0.5 * Math.sin(time * 4.5 + p.id);
        const onScreen = base && base.x >= 24 && base.x <= W - 24 && base.y >= 36 && base.y <= H - 24;

        if (onScreen && top) {
          ctx.save();
          // Vertical beacon beam
          const lg = ctx.createLinearGradient(base.x, base.y, top.x, top.y);
          lg.addColorStop(0, hexA(p.color, 0.55));
          lg.addColorStop(1, hexA(p.color, 0));
          ctx.fillStyle = lg;
          ctx.fillRect(base.x - 5, top.y, 10, base.y - top.y);

          // Ground ring
          ctx.strokeStyle = hexA(p.color, 0.65 + 0.3 * pulse);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(base.x, base.y, 16 + pulse * 8, 7 + pulse * 3, 0, 0, TAU);
          ctx.stroke();

          // Floating badge
          drawPingBadge(ctx, top.x, top.y - 6, 9, p.color, p.type);
          ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textAlign = 'center';
          const lbl = p.label.toUpperCase() + ' · ' + distM + 'm';
          const tw = ctx.measureText(lbl).width + 12;
          U.roundRect(ctx, top.x - tw / 2, top.y - 30, tw, 16, 4);
          ctx.fillStyle = 'rgba(12, 10, 8, 0.9)';
          ctx.fill();
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.fillStyle = p.color;
          ctx.fillText(lbl, top.x, top.y - 21);
          ctx.restore();
        } else {
          // Off-screen directional pointer at screen edge
          const ang = Math.atan2(p.y - player.y, p.x - player.x);
          const padL = insets.l + 42, padR = W - insets.r - 42;
          const padT = insets.t + 54, padB = H - insets.b - 54;
          const cx = W / 2, cy = H / 2;
          const dx = Math.cos(ang), dy = Math.sin(ang);
          const tx = dx > 0 ? (padR - cx) / dx : (dx < 0 ? (padL - cx) / dx : 1e9);
          const ty = dy > 0 ? (padB - cy) / dy : (dy < 0 ? (padT - cy) / dy : 1e9);
          const tEdge = Math.min(Math.abs(tx), Math.abs(ty));
          const ex = U.clamp(cx + dx * tEdge, padL, padR);
          const ey = U.clamp(cy + dy * tEdge, padT, padB);

          ctx.save();
          ctx.translate(ex, ey);
          ctx.fillStyle = 'rgba(12, 10, 8, 0.86)';
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(0, 0, 13, 0, TAU); ctx.fill(); ctx.stroke();
          ctx.save();
          ctx.rotate(ang);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(18, 0); ctx.lineTo(11, -4.5); ctx.lineTo(11, 4.5);
          ctx.closePath(); ctx.fill();
          ctx.restore();
          ctx.font = '700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = p.color;
          ctx.fillText(distM + 'm', 0, 0.5);
          ctx.restore();
        }
      }
    }
  }

  // ------------------------------------------------------------------ marker drawing helpers
  function drawGravestoneIcon(ctx, x, y, r, color, pulse) {
    ctx.save();
    ctx.translate(x, y);
    if (pulse != null) {
      ctx.fillStyle = hexA(color, 0.16 + 0.14 * pulse);
      ctx.beginPath(); ctx.arc(0, 0, r * 1.45, 0, TAU); ctx.fill();
    }
    // Stone tomb silhouette (rounded top + base plinth)
    ctx.fillStyle = '#24303c';
    ctx.strokeStyle = color || '#a6e3ff';
    ctx.lineWidth = Math.max(1.2, r * 0.18);
    ctx.beginPath();
    ctx.moveTo(-r * 0.62, r * 0.72);
    ctx.lineTo(-r * 0.62, -r * 0.18);
    ctx.arc(0, -r * 0.18, r * 0.62, Math.PI, 0);
    ctx.lineTo(r * 0.62, r * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Base bar
    ctx.fillStyle = color || '#a6e3ff';
    ctx.fillRect(-r * 0.82, r * 0.58, r * 1.64, r * 0.24);
    // Cross engraving
    ctx.strokeStyle = '#e8f8ff';
    ctx.lineWidth = Math.max(1, r * 0.16);
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.45); ctx.lineTo(0, r * 0.26);
    ctx.moveTo(-r * 0.26, -r * 0.16); ctx.lineTo(r * 0.26, -r * 0.16);
    ctx.stroke();
    ctx.restore();
  }

  function drawRaiderIcon(ctx, x, y, r, live, alerted, pulse) {
    ctx.save();
    ctx.translate(x, y);
    const col = alerted ? '#ff4d4d' : '#ff8c42';
    ctx.globalAlpha = live ? 1.0 : 0.65;
    // Radar ring
    ctx.strokeStyle = hexA(col, live ? (0.55 + 0.4 * pulse) : 0.5);
    ctx.lineWidth = Math.max(1.2, r * 0.2);
    if (!live) ctx.setLineDash([2.5, 2]);
    ctx.beginPath(); ctx.arc(0, 0, r * (live ? (1.2 + 0.35 * pulse) : 1.15), 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    // Dark backing
    ctx.fillStyle = 'rgba(28, 10, 10, 0.9)';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.95, 0, TAU); ctx.fill();
    // Crossed blades glyph
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1.4, r * 0.24);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.48, -r * 0.48); ctx.lineTo(r * 0.48, r * 0.48);
    ctx.moveTo(r * 0.48, -r * 0.48); ctx.lineTo(-r * 0.48, r * 0.48);
    ctx.stroke();
    ctx.restore();
  }

  function drawPingBadge(ctx, x, y, r, color, type) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(14, 11, 8, 0.92)';
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.4, r * 0.2);
    ctx.beginPath();
    ctx.moveTo(0, -r); ctx.lineTo(r * 0.85, 0); ctx.lineTo(0, r); ctx.lineTo(-r * 0.85, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    if (type === 'threat') {
      ctx.fillRect(-r * 0.12, -r * 0.46, r * 0.24, r * 0.52);
      ctx.fillRect(-r * 0.12, r * 0.2, r * 0.24, r * 0.22);
    } else if (type === 'loot') {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.45); ctx.lineTo(r * 0.4, 0); ctx.lineTo(0, r * 0.45); ctx.lineTo(-r * 0.4, 0);
      ctx.closePath(); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(0, 0, r * 0.3, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------ minimap & world map overlay
  // Atlas loot-container diamonds. Atlas loot filter: 'high' (default: rare+)
  // | 'all' | 'off', cycled by the compact LOOT button in .lv-atlas-bar.
  let atlasLootMode = 'high';
  const ATLAS_LOOT_MODES = ['high', 'all', 'off'];
  function atlasLootLabel() {
    return atlasLootMode === 'high' ? 'LOOT: RARE+' : (atlasLootMode === 'all' ? 'LOOT: ALL' : 'LOOT: OFF');
  }
  function isExploredAt(world, x, y) {
    if (!world || !world.w || !world.h) return true;
    const fog = (RS.Discovery && RS.Discovery.fogFor) ? RS.Discovery.fogFor(world) : ((RS.UI && RS.UI.fogFor) ? RS.UI.fogFor(world) : null);
    if (!fog || !fog.bits || !fog.w || !fog.h) return true;
    const gx = U.clamp(Math.floor(x / world.w * fog.w), 0, fog.w - 1);
    const gy = U.clamp(Math.floor(y / world.h * fog.h), 0, fog.h - 1);
    return !!fog.bits[gy * fog.w + gx];
  }
  function drawAtlasContainers(ctx, x0, y0, s, time, state) {
    const lv = getSettings();
    const g = window.__game;
    const world = (state && state.world) || (g && g.world);
    const lootSys = (state && state.lootSys) || (g && g.lootSys);
    if (!lv.mapLoot || atlasLootMode === 'off' || !lootSys || !lootSys.containers) return;
    const occupied = state && state.occupied;
    const pulse = 0.5 + 0.5 * Math.sin((time || 0) * 4.2);
    const list = lootSys.containers;
    ctx.save();
    for (let i = 0; i < list.length; i++) {
      const con = list[i];
      if (!con || con.broken || con.state === 'empty' || con.portal) continue;
      if (atlasLootMode !== 'all' && con.type !== 'drop' && con.type !== 'keycache' && (con.glintRank || 0) < 2) continue;
      // Never reveal loot sitting under unexplored fog.
      if (!isExploredAt(world, con.x, con.y)) continue;
      const sum = containerSummary(con);
      if (!sum.pass) continue;
      if (atlasLootMode === 'high' && sum.bestRank < 2) continue;
      const px = x0 + con.x * s, py = y0 + con.y * s;
      // Loot diamonds sit under the map's banners and name pills so a dense
      // hot-zone cluster (e.g. Emberdeep/Frostpeak) never covers a label.
      if (occupied) {
        let hidden = false;
        for (let j = 0; j < occupied.length; j++) {
          const o = occupied[j];
          if (!o) continue;
          if (px >= o.x - 1 && px <= o.x + o.w + 1 && py >= o.y - 1 && py <= o.y + o.h + 1) { hidden = true; break; }
        }
        if (hidden) continue;
      }
      const r = sum.bestRank >= 4 ? 5.2 : (sum.bestRank >= 3 ? 4.3 : 3.4);
      ctx.fillStyle = hexA(sum.color, 0.25 + 0.2 * pulse);
      ctx.beginPath(); ctx.arc(px, py, r * 1.7, 0, TAU); ctx.fill();
      ctx.fillStyle = sum.color;
      ctx.strokeStyle = '#181006';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(px, py - r); ctx.lineTo(px + r, py); ctx.lineTo(px, py + r); ctx.lineTo(px - r, py);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  function drawMapOverlay(ctx, x0, y0, s, time, isAtlas, state) {
    const lv = getSettings();
    const g = window.__game;
    const world = (state && state.world) || (g && g.world);
    const raid = (state && state.raid) || (g && g.raid);
    const combat = (state && state.combat) || (g && g.combat);
    const lootSys = (state && state.lootSys) || (g && g.lootSys);
    const player = (state && state.player) || (g && g.player);
    const pulse = 0.5 + 0.5 * Math.sin((time || 0) * 4.2);

    ctx.save();

    // A. On World Map Atlas, draw filtered loot drops & valuable chests.
    // Normally drawn earlier by drawAtlasContainers (before POI labels); this
    // path only runs for callers that did not pre-draw them.
    if (isAtlas && !(state && state.skipContainers)) {
      drawAtlasContainers(ctx, x0, y0, s, time, state);
    }

    // B. On World Map Atlas, draw live threats (alerted foes & elites)
    if (isAtlas && lv.mapThreats && combat && combat.enemies) {
      for (let i = 0; i < combat.enemies.length; i++) {
        const e = combat.enemies[i];
        if (!e || !e.alive || e.lair || isAiRaider(e)) continue;
        const champion = e.rank === 'elite' || e.rank === 'champion' || e.rank === 'boss';
        const alerted = e.state === 'combat';
        if (!champion && !alerted) continue;
        const px = x0 + e.x * s, py = y0 + e.y * s;
        ctx.fillStyle = champion ? '#ffd166' : '#ff6b5a';
        ctx.strokeStyle = '#1d0a0a';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(px, py, champion ? 3.8 : 2.8, 0, TAU); ctx.fill(); ctx.stroke();
      }
    }

    // C. Spotted AI Raiders (both minimap & world map) — own world/floor only
    if (lv.mapRaiders) {
      const wk = worldKeyOf(world);
      for (const k in spottedRaiders) {
        const rInfo = spottedRaiders[k];
        if (rInfo.worldKey !== wk) continue;
        const px = x0 + rInfo.x * s, py = y0 + rInfo.y * s;
        const rad = isAtlas ? 7.5 : 4.6;
        drawRaiderIcon(ctx, px, py, rad, rInfo.visible, rInfo.alerted, pulse);
        if (isAtlas) {
          ctx.font = '700 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#ff9a85';
          ctx.fillText(rInfo.visible ? 'AI RAIDER' : 'LAST SEEN', px, py - rad - 5);
        }
      }
    }

    // D. Your Gravestone (both minimap & world map)
    // RS.Gravestone.drawMapOverlay draws the gravestone (atlas + minimap);
    // skip here so it is not drawn twice.
    const gsDrawnElsewhere = !!(RS.Gravestone && RS.Gravestone.drawMapOverlay);
    if (lv.mapGravestone && world && !world.isDungeon && !gsDrawnElsewhere) {
      const gs = getGravestone(currentRegionId(world));
      if (gs) {
        const px = x0 + gs.x * s, py = y0 + gs.y * s;
        const rad = isAtlas ? 9 : 5.4;
        drawGravestoneIcon(ctx, px, py, rad, '#a6e3ff', pulse);
        if (isAtlas) {
          ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textAlign = 'center';
          ctx.strokeStyle = 'rgba(8, 12, 18, 0.9)';
          ctx.lineWidth = 2.4;
          const lbl = 'GRAVESTONE' + (gs.lostValue > 0 ? ' (' + formatGp(gs.lostValue) + ')' : '');
          ctx.strokeText(lbl, px, py - rad - 6);
          ctx.fillStyle = '#c8f0ff';
          ctx.fillText(lbl, px, py - rad - 6);
        }
      }
    }

    // E. Custom Player Pings (both minimap & world map) — own world/floor only
    if (lv.mapPings && pings.length) {
      const wk = worldKeyOf(world);
      for (let i = 0; i < pings.length; i++) {
        const p = pings[i];
        if (p.worldKey !== wk) continue;
        const px = x0 + p.x * s, py = y0 + p.y * s;
        const rad = isAtlas ? 8.5 : 4.8;
        // Pulsing beacon ring
        ctx.strokeStyle = hexA(p.color, 0.45 + 0.45 * pulse);
        ctx.lineWidth = isAtlas ? 1.8 : 1.3;
        ctx.beginPath();
        ctx.arc(px, py, rad * (1.25 + 0.45 * pulse), 0, TAU);
        ctx.stroke();
        drawPingBadge(ctx, px, py, rad, p.color, p.type);
        if (isAtlas) {
          const distM = player ? (' · ' + Math.round(Math.hypot(p.x - player.x, p.y - player.y) / 24) + 'm') : '';
          ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textAlign = 'center';
          ctx.strokeStyle = 'rgba(10, 8, 6, 0.92)';
          ctx.lineWidth = 2.4;
          const lbl = p.label.toUpperCase() + distM;
          ctx.strokeText(lbl, px, py - rad - 6);
          ctx.fillStyle = p.color;
          ctx.fillText(lbl, px, py - rad - 6);
        }
      }
    }

    ctx.restore();
  }

  // ------------------------------------------------------------------ World Map Atlas click-to-ping
  function setAtlasRect(x, y, w, h, world) {
    if (!world || !world.w || !world.h) { lastAtlasRect = null; return; }
    lastAtlasRect = { x: x, y: y, w: w, h: h, worldW: world.w, worldH: world.h, world: world };
  }

  function onAtlasClick(cssX, cssY, isRightClick) {
    if (!lastAtlasRect) return false;
    const r = lastAtlasRect;
    if (cssX < r.x || cssX > r.x + r.w || cssY < r.y || cssY > r.y + r.h) return false;
    const wx = ((cssX - r.x) / r.w) * r.worldW;
    const wy = ((cssY - r.y) / r.h) * r.worldH;
    if (isRightClick) {
      removeNearestPing(wx, wy, 700, r.world);
    } else {
      addPing(wx, wy, activePingType, undefined, r.world);
    }
    if (RS.Discovery && RS.Discovery.redrawMap) RS.Discovery.redrawMap();
    return true;
  }

  // ------------------------------------------------------------------ DOM UI injection (Settings, HUD quick strip, Atlas ping bar)
  function injectSettingsUi() {
    const body = document.querySelector('#settings-modal .settings-body');
    if (!body || document.getElementById('lv-settings-block')) return;
    const dangerRow = body.querySelector('.settings-row-danger');

    const wrap = document.createElement('div');
    wrap.id = 'lv-settings-block';
    wrap.className = 'lv-settings-block';
    wrap.innerHTML =
      '<div class="settings-row lv-row">' +
        '<div class="settings-label-row">' +
          '<span class="settings-label">LOOT FILTER · MIN RARITY</span>' +
          '<output class="settings-value" id="lv-rarity-val">ALL</output>' +
        '</div>' +
        '<div class="lv-seg" id="lv-rarity-seg" role="radiogroup" aria-label="Minimum loot rarity">' +
          '<button type="button" class="lv-seg-btn" data-rar="common">All</button>' +
          '<button type="button" class="lv-seg-btn" data-rar="uncommon">Magic+</button>' +
          '<button type="button" class="lv-seg-btn" data-rar="rare">Rare+</button>' +
          '<button type="button" class="lv-seg-btn" data-rar="epic">Epic+</button>' +
          '<button type="button" class="lv-seg-btn" data-rar="legendary">Legend</button>' +
        '</div>' +
        '<div class="settings-label-row lv-sub-row">' +
          '<label class="settings-label" for="lv-minval-slider">MIN VALUE (GP)</label>' +
          '<output class="settings-value" id="lv-minval-out">0 gp</output>' +
        '</div>' +
        '<input id="lv-minval-slider" class="settings-slider" type="range" min="0" max="6" step="1" value="0" aria-label="Minimum loot value in gold">' +
        '<div class="settings-scale"><span>0 gp</span><span>100 gp</span><span>500 gp</span><span>2.5k gp</span></div>' +
      '</div>' +

      '<div class="settings-row lv-row">' +
        '<div class="settings-label-row"><span class="settings-label">GROUND LOOT DISPLAY</span></div>' +
        '<div class="lv-toggle-grid">' +
          '<button type="button" class="lv-chip" data-lv-key="lootBeams" aria-pressed="true">Rarity Beams</button>' +
          '<button type="button" class="lv-chip" data-lv-key="groundLabels" aria-pressed="true">Ground Labels</button>' +
          '<button type="button" class="lv-chip" data-lv-key="showValues" aria-pressed="true">Value (gp)</button>' +
        '</div>' +
      '</div>' +

      '<div class="settings-row lv-row">' +
        '<div class="settings-label-row"><span class="settings-label">MAP &amp; MINIMAP MARKERS</span></div>' +
        '<div class="lv-toggle-grid">' +
          '<button type="button" class="lv-chip" data-lv-key="mapLoot" aria-pressed="true">Loot</button>' +
          '<button type="button" class="lv-chip" data-lv-key="mapThreats" aria-pressed="true">Threats</button>' +
          '<button type="button" class="lv-chip" data-lv-key="mapBosses" aria-pressed="true">Bosses</button>' +
          '<button type="button" class="lv-chip" data-lv-key="mapRaiders" aria-pressed="true">AI Raiders</button>' +
          '<button type="button" class="lv-chip" data-lv-key="mapExtraction" aria-pressed="true">Extraction</button>' +
          '<button type="button" class="lv-chip" data-lv-key="mapGravestone" aria-pressed="true">Gravestone</button>' +
          '<button type="button" class="lv-chip" data-lv-key="mapPings" aria-pressed="true">Custom Pings</button>' +
        '</div>' +
      '</div>';

    if (dangerRow) body.insertBefore(wrap, dangerRow);
    else body.appendChild(wrap);

    settingsEl.rarityVal = document.getElementById('lv-rarity-val');
    settingsEl.rarityBtns = wrap.querySelectorAll('.lv-seg-btn');
    settingsEl.valSlider = document.getElementById('lv-minval-slider');
    settingsEl.valOut = document.getElementById('lv-minval-out');
    settingsEl.chips = wrap.querySelectorAll('.lv-chip');

    for (let i = 0; i < settingsEl.rarityBtns.length; i++) {
      settingsEl.rarityBtns[i].addEventListener('click', function () {
        const rar = this.getAttribute('data-rar');
        if (!rar) return;
        setSetting('minRarity', rar);
        if (RS.Audio && RS.Audio.uiClick) RS.Audio.uiClick();
      });
    }
    if (settingsEl.valSlider) {
      settingsEl.valSlider.addEventListener('input', function () {
        const idx = U.clamp(parseInt(this.value, 10) || 0, 0, VALUE_STEPS.length - 1);
        setSetting('minValue', VALUE_STEPS[idx]);
      });
    }
    for (let i = 0; i < settingsEl.chips.length; i++) {
      settingsEl.chips[i].addEventListener('click', function () {
        const k = this.getAttribute('data-lv-key');
        if (!k) return;
        setSetting(k, !getFlag(k));
        if (RS.Audio && RS.Audio.uiClick) RS.Audio.uiClick();
      });
    }
    syncSettingsUi();
  }

  function syncSettingsUi() {
    if (!settingsEl.rarityBtns) return;
    const lv = getSettings();
    const rInfo = RARITY_LABELS[lv.minRarity] || RARITY_LABELS.common;
    if (settingsEl.rarityVal) {
      settingsEl.rarityVal.textContent = rInfo.label.toUpperCase();
      settingsEl.rarityVal.style.color = rInfo.color;
    }
    for (let i = 0; i < settingsEl.rarityBtns.length; i++) {
      const btn = settingsEl.rarityBtns[i];
      const on = btn.getAttribute('data-rar') === lv.minRarity;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
    }
    if (settingsEl.valSlider) {
      let bestIdx = 0;
      for (let i = 0; i < VALUE_STEPS.length; i++) {
        if (VALUE_STEPS[i] <= lv.minValue) bestIdx = i;
      }
      settingsEl.valSlider.value = String(bestIdx);
    }
    if (settingsEl.valOut) {
      settingsEl.valOut.textContent = lv.minValue > 0 ? (formatGp(lv.minValue) + '+') : 'Any (0 gp)';
    }
    for (let i = 0; i < settingsEl.chips.length; i++) {
      const btn = settingsEl.chips[i];
      const k = btn.getAttribute('data-lv-key');
      const on = !!lv[k];
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function injectHudControls() {
    const mmWrap = document.getElementById('minimap-wrap');
    if (!mmWrap || !mmWrap.parentElement || document.getElementById('lv-hud-strip')) return;
    const strip = document.createElement('div');
    strip.id = 'lv-hud-strip';
    strip.className = 'lv-hud-strip';
    strip.innerHTML =
      '<button type="button" id="lv-hud-lbl" class="lv-hud-btn" title="Toggle ground item labels (L)" aria-label="Toggle ground item labels">LBL</button>' +
      '<button type="button" id="lv-hud-flt" class="lv-hud-btn" title="Cycle loot rarity filter (V)" aria-label="Cycle loot rarity filter">ALL</button>' +
      '<button type="button" id="lv-hud-ping" class="lv-hud-btn lv-hud-ping" title="Drop quick ping at your position (P)" aria-label="Drop quick map ping">PING</button>';

    mmWrap.parentElement.appendChild(strip);
    hudEl.strip = strip;
    hudEl.lbl = document.getElementById('lv-hud-lbl');
    hudEl.flt = document.getElementById('lv-hud-flt');
    hudEl.ping = document.getElementById('lv-hud-ping');

    hudEl.lbl.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      toggleGroundLabels();
    });
    hudEl.flt.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      cycleRarityFilter();
    });
    hudEl.ping.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      dropQuickPing();
    });
    syncHudUi();
  }

  function syncHudUi() {
    if (!hudEl.lbl) return;
    const lv = getSettings();
    hudEl.lbl.classList.toggle('on', !!lv.groundLabels);
    const rInfo = RARITY_LABELS[lv.minRarity] || RARITY_LABELS.common;
    hudEl.flt.textContent = rInfo.short;
    hudEl.flt.style.borderColor = rInfo.color;
    hudEl.flt.style.color = rInfo.color;
  }

  function injectAtlasPingBar() {
    const foot = document.querySelector('#world-map-modal .map-foot');
    if (!foot || !foot.parentElement || document.getElementById('lv-atlas-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'lv-atlas-bar';
    bar.className = 'lv-atlas-bar';
    let html = '<span class="lv-atlas-lbl">PING:</span>';
    for (let i = 0; i < PING_TYPES.length; i++) {
      const pt = PING_TYPES[i];
      html += '<button type="button" class="lv-atlas-btn' + (pt.id === activePingType ? ' on' : '') +
        '" data-ping="' + pt.id + '" style="--pcol:' + pt.color + '">' + pt.label + '</button>';
    }
    html += '<button type="button" class="lv-atlas-btn lv-atlas-loot' + (atlasLootMode !== 'off' ? ' on' : '') + '" id="lv-atlas-loot" title="Cycle atlas loot markers: Rare+ / All / Off">' + atlasLootLabel() + '</button>';
    html += '<button type="button" class="lv-atlas-btn lv-atlas-clear" id="lv-atlas-clear">Clear</button>';
    bar.innerHTML = html;
    foot.parentElement.insertBefore(bar, foot);
    atlasBarEl = bar;

    const btns = bar.querySelectorAll('[data-ping]');
    for (let i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        const t = this.getAttribute('data-ping');
        if (!t) return;
        activePingType = t;
        for (let j = 0; j < btns.length; j++) {
          btns[j].classList.toggle('on', btns[j].getAttribute('data-ping') === activePingType);
        }
        if (RS.Audio && RS.Audio.uiClick) RS.Audio.uiClick();
      });
    }
    const lootBtn = document.getElementById('lv-atlas-loot');
    if (lootBtn) {
      lootBtn.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        atlasLootMode = ATLAS_LOOT_MODES[(ATLAS_LOOT_MODES.indexOf(atlasLootMode) + 1) % ATLAS_LOOT_MODES.length];
        lootBtn.textContent = atlasLootLabel();
        lootBtn.classList.toggle('on', atlasLootMode !== 'off');
        if (RS.Audio && RS.Audio.uiClick) RS.Audio.uiClick();
        if (RS.Discovery && RS.Discovery.redrawMap) RS.Discovery.redrawMap();
      });
    }
    const clr = document.getElementById('lv-atlas-clear');
    if (clr) {
      clr.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        clearPings();
      });
    }
    // Update footer hint text to mention tap/click to ping
    if (foot.textContent && foot.textContent.indexOf('ping') < 0) {
      foot.innerHTML = 'Tap or click map to drop a custom ping · right-click or tap ping to remove · <kbd>M</kbd> / <kbd>Esc</kbd> closes';
    }
  }

  function bindHotkeys() {
    window.addEventListener('keydown', function (e) {
      if (e.defaultPrevented) return;
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const g = window.__game;
      if (!g || g.screen !== 'raid') return;
      if (RS.Settings && RS.Settings.isOpen && RS.Settings.isOpen()) return;
      if (RS.Discovery && RS.Discovery.isMapOpen && RS.Discovery.isMapOpen()) return;
      const k = (e.key || '').toLowerCase();
      if (k === 'l') {
        e.preventDefault();
        toggleGroundLabels();
      } else if (k === 'v') {
        e.preventDefault();
        cycleRarityFilter();
      } else if (k === 'p') {
        e.preventDefault();
        dropQuickPing();
      }
    });
  }

  function init() {
    if (initialized) return;
    initialized = true;
    injectSettingsUi();
    injectHudControls();
    injectAtlasPingBar();
    bindHotkeys();
  }

  RS.LootVis = {
    DEFAULTS: DEFAULTS,
    PING_TYPES: PING_TYPES,
    init: init,
    getSettings: getSettings,
    getFlag: getFlag,
    setSetting: setSetting,
    syncSettingsUi: syncSettingsUi,
    syncHudUi: syncHudUi,
    cycleRarityFilter: cycleRarityFilter,
    toggleGroundLabels: toggleGroundLabels,
    itemValue: itemValue,
    formatGp: formatGp,
    itemPasses: itemPasses,
    filterItems: filterItems,
    containerSummary: containerSummary,
    shouldDrawBeam: shouldDrawBeam,
    drawLootLabels: drawLootLabels,
    beginLootLabelFrame: beginLootLabelFrame,
    getLootLabelRects: function () { return placedLootRects || []; },
    lootLabelAt: lootLabelAt,
    tapLootLabel: tapLootLabel,
    drawWorldOverlay: drawWorldOverlay,
    drawMapOverlay: drawMapOverlay,
    drawAtlasContainers: drawAtlasContainers,
    setAtlasRect: setAtlasRect,
    onAtlasClick: onAtlasClick,
    recordDeath: recordDeath,
    getGravestone: getGravestone,
    clearGravestone: clearGravestone,
    addPing: addPing,
    removeNearestPing: removeNearestPing,
    clearPings: clearPings,
    dropQuickPing: dropQuickPing,
    resetRaid: resetRaid,
    update: update,
    pings: pings,
    spottedRaiders: spottedRaiders,
  };
})();

