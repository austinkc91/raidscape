// Raidscape — front end: title menu (Continue / New Game / Settings), Raid
// Select screen (regions with painted previews, risk, rewards, modifiers and
// the daily contract), confirm dialogs and the result-screen helpers.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;
  const TAU = U.TAU;

  const el = {};
  let callbacks = { goHome: null, deploy: null };
  let selectOpen = false;
  // Ephemeral, Front-local Field Hunt Guide page — never saved, reset on open/close.
  let fieldHuntPage = 0;
  let confirmCb = null;
  let confirmOpen = false;
  let atlasOpen=false, atlasController=null;
  const state = { regionId: 'isle', modifierId: 'standard', contractId: null, spawnId: 'haven' };
  // Session-scoped guard: only the first open of the session auto-focuses the
  // daily contract region. Later Back/reopen cycles must never yank an explicit
  // (or previously focused) region choice. Re-armed by authoritative resets.
  let sessionRegionFocused = false;

  // Roadmap #11: one seeded opening-rumor draft per selected region. The
  // draft survives refresh, Back/reopen and refused launches; only a
  // genuinely successful launch clears it so the next independent raid
  // draws a fresh rumor. Pure presentation state — never touches the save.
  let openingDraft = { regionId: null, seed: 0 };

  function openingPlan() {
    if (!RS.AdventureDirector || typeof RS.AdventureDirector.plan !== 'function') return null;
    if (openingDraft.regionId !== state.regionId || !openingDraft.seed) {
      let s = (Math.random() * 0x100000000) >>> 0;
      if (!s) s = 1;
      openingDraft = { regionId: state.regionId, seed: s };
    }
    try { return RS.AdventureDirector.plan(state.regionId, openingDraft.seed) || null; }
    catch (e) { return null; }
  }

  function openingRumorHtml() {
    const plan = openingPlan();
    if (!plan || !plan.opening) return '';
    const runtime = RS.ContinentRuntime;
    if (!runtime || !runtime.getProfile(state.regionId) || !runtime.gate(state.regionId).ok) return '';
    const o = plan.opening;
    return '<section class="brief-opening" data-opening-rumor="' + esc(state.regionId) + '"' +
      ' style="margin:10px 12px;padding:8px 10px;border:1px solid rgba(143,228,160,0.35);border-left:3px solid #8fe4a0;border-radius:6px;background:rgba(20,34,24,0.55);">' +
      '<span class="brief-opening-kicker" style="display:block;font-size:10px;letter-spacing:1px;opacity:0.75;">OPENING RUMOUR</span>' +
      '<strong class="brief-opening-title" style="display:block;margin:3px 0 4px;font-size:12px;line-height:1.35;color:#d9f2e0;">' + esc(o.title) + '</strong>' +
      '<span class="brief-opening-hint" style="display:block;font-size:11px;line-height:1.3;opacity:0.85;">' + esc(o.opportunity || '') + '</span>' +
      '</section>';
  }

  function currentSpawn() {
    const profile=RS.ContinentRuntime && RS.ContinentRuntime.getProfile(state.regionId);
    if(profile)return RS.Regions.get(state.regionId).spawn;
    if (RS.SpawnPoints) return RS.SpawnPoints.get(state.spawnId);
    return { id: 'haven', name: 'Haven Drop', short: 'Haven', cat: 'haven', tier: 'safe',
      x: RS.SPAWN ? RS.SPAWN.x : 11900, y: RS.SPAWN ? RS.SPAWN.y : 8000, desc: '', hint: '' };
  }

  function currentSpawnRisk() {
    if(RS.ContinentRuntime && RS.ContinentRuntime.getProfile(state.regionId))return {tier:"safe", label:"SAFE", color:"#8fe4a0"};
    if (RS.SpawnPoints) return RS.SpawnPoints.riskOf(currentSpawn());
    return { tier: 'safe', label: 'SAFE', color: '#8fe4a0' };
  }

  function titleWorld() {
    const game = window.__game;
    if (game && game.titleWorld) return game.titleWorld;
    if (game && game.world && !game.world.isDungeon) return game.world;
    return null;
  }

  // Select-screen map identity. Isle reuses the actual title world; every
  // other region generates its own native world once on the deterministic
  // title preview seed and caches it until the selection genuinely changes.
  // Pure preview: never touches saves, the title world or launch rules.
  const PREVIEW_SEED = 0xC0FFEE;
  let previewWorld = null;
  let previewRegionId = null;

  function selectedPreviewWorld() {
    const id = state.regionId;
    if (id === 'isle') {
      const tw = titleWorld();
      if (tw) return tw;
    } else if (previewWorld && previewRegionId === id) {
      return previewWorld;
    }
    if (!RS.World || !RS.World.generate || !RS.Regions || !RS.Regions.has(id)) return titleWorld();
    const w = RS.World.generate(PREVIEW_SEED, RS.Regions.get(id));
    if (id !== 'isle') { previewWorld = w; previewRegionId = id; }
    return w;
  }

  function fmtExtent(w, h) {
    if (!w || !h) return '';
    return Number(w).toLocaleString('en-US') + ' × ' + Number(h).toLocaleString('en-US');
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function fmtNum(n) {
    if (RS.Items && RS.Items.fmtValue) return RS.Items.fmtValue(n);
    return String(n) + ' gp';
  }

  function itemName(id) {
    const d = RS.ITEMS && RS.ITEMS[id];
    return d ? d.name : id;
  }

  function skillName(id) {
    const s = RS.SKILLS && RS.SKILLS[id];
    return s ? s.name : id;
  }

  function offeredContracts() {
    if (!RS.Contracts) return [];
    if (RS.Contracts.offered) return RS.Contracts.offered();
    const lead = RS.Contracts.today();
    return lead ? [lead] : [];
  }

  function currentContract() {
    const list = offeredContracts();
    for (let i = 0; i < list.length; i++) if (list[i].id === state.contractId) return list[i];
    return list[0] || null;
  }

  function ensureContractSelection() {
    const list = offeredContracts();
    if (!list.length) return;
    let found = null;
    for (let i = 0; i < list.length; i++) if (list[i].id === state.contractId) { found = list[i]; break; }
    if (!found) {
      found = list[0];
      state.contractId = found.id;
    }
    return found;
  }

  function contractXpText(contract) {
    let text = '';
    const xp = contract.rewardXp || [];
    for (let i = 0; i < xp.length; i++) {
      const r = xp[i];
      text += (text ? ' · ' : '') + '+' + r.xp + ' ' + skillName(r.skill) + ' XP';
    }
    return text;
  }

  function contractChips(contract) {
    const chips = [];
    if (contract.kind === 'harvest') {
      const b = RS.Biomes && RS.Biomes.get ? RS.Biomes.get(contract.biome) : null;
      chips.push(b ? b.name : 'Highlands');
    } else if (contract.region) {
      const r = RS.Regions.get(contract.region);
      chips.push(r ? r.name : contract.region);
    } else if (contract.kind === 'camp' && contract.campName) {
      // Camp/boss objectives only progress where that exact target is
      // authored — never advertise them as "Any region".
      chips.push(contract.campName);
    } else if (contract.kind === 'boss' && contract.bossName) {
      chips.push(contract.bossName + ' lair');
    } else {
      chips.push('Any region');
    }
    if (contract.kind === 'item') chips.push(contract.count + ' × ' + itemName(contract.item));
    else if (contract.kind === 'harvest') chips.push(contract.count + ' × ' + itemName(contract.item));
    else if (contract.kind === 'boss' && !contract.bossName) chips.push('Boss lair');
    else if (contract.kind === 'camp' && !contract.campName) chips.push('Ruined Haven camp');
    else if (contract.kind === 'unlock') chips.push('Iron Keys');
    else if (contract.kind === 'dungeon') chips.push('Sanctum boss');
    chips.push('Pays on extract');
    return chips;
  }

  // ---- objective-route authority -------------------------------------------------
  // A daily camp/boss objective is only pursuable where the selected region's
  // authored world actually contains the target: the region's own mobCamps /
  // bossLairs when it declares them, otherwise the global authored lists
  // (RS.MOB_CAMPS / RS.BOSS_LAIRS). Read-only over real data — nothing invented.
  function contractTargetName(contract) {
    if (!contract) return null;
    if (contract.kind === 'camp') return contract.campName || 'the camp';
    if (contract.kind === 'boss') return contract.bossName || 'the boss';
    return null;
  }

  function regionHasContractTarget(region, contract) {
    if (!region || !contract) return false;
    if (contract.kind === 'camp') {
      const camps = region.mobCamps || RS.MOB_CAMPS || [];
      for (let i = 0; i < camps.length; i++) if (camps[i] && camps[i].id === contract.campId) return true;
      return false;
    }
    if (contract.kind === 'boss') {
      const lairs = region.bossLairs || RS.BOSS_LAIRS || [];
      for (let i = 0; i < lairs.length; i++) if (lairs[i] && lairs[i].boss === contract.boss) return true;
      return false;
    }
    return false;
  }

  // Existing gate-legal regions that genuinely host the target, in list order.
  function legalContractRegions(contract) {
    const out = [];
    const list = (RS.Regions && RS.Regions.list) || [];
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (RS.ContinentRuntime && !RS.ContinentRuntime.gate(r.id).ok) continue;
      if (regionHasContractTarget(r, contract)) out.push(r);
    }
    return out;
  }

  // Pre-deploy truth card for the selected camp/boss daily objective. Shows
  // honest pursuit + extract-to-claim state when the selected region has the
  // target; otherwise an explicit no-target card whose only action rechecks
  // the exact contract and a real legal destination, then reuses selectRegion.
  // No deploy, no Save/modifier/contract mutation, no invented data.
  function objectiveRouteHtml() {
    if (!RS.Regions || !RS.Contracts) return '';
    const contract = currentContract();
    const target = contractTargetName(contract);
    if (!target) return '';
    const region = RS.Regions.get(state.regionId);
    const head = '<div class="brief-objective-route-head">DAILY OBJECTIVE · ' + esc(contract.title) + '</div>';
    const done = RS.Contracts.isCompletedToday(contract.id);
    if (done || regionHasContractTarget(region, contract)) {
      const note = done
        ? esc(target) + ' is handled — reward already claimed today.'
        : esc(target) + ' is present in ' + esc(region.name) + ' — pursue it and extract alive to claim the reward.';
      return '<section class="brief-objective-route" data-objective-route data-objective-contract="' + esc(contract.id) + '">' +
        head + '<div class="brief-objective-route-note">' + note + '</div></section>';
    }
    const legal = legalContractRegions(contract);
    let h = '<section class="brief-objective-route absent" data-objective-route data-objective-contract="' + esc(contract.id) + '">' +
      head +
      '<div class="brief-objective-route-note">' + esc(target) + ' is not present in ' +
      esc(region ? region.name : 'the selected region') + ' — no target here.</div>';
    if (legal.length) {
      const dest = legal[0];
      h += '<button type="button" class="brief-objective-route-go" data-objective-route-go="' + esc(dest.id) +
        '" data-objective-contract="' + esc(contract.id) + '">Route to ' + esc(dest.name) + ' — ' + esc(target) + ' confirmed</button>';
    } else {
      h += '<div class="brief-objective-route-note">No gate-legal region currently hosts this target.</div>';
    }
    return h + '</section>';
  }

  function objectiveRouteGo(destId, contractId) {
    // Live recheck: the exact contract must still be the selected daily offer,
    // and the destination must still be gate-legal with the real target present.
    const list = offeredContracts();
    let live = null;
    for (let i = 0; i < list.length; i++) if (list[i].id === contractId) { live = list[i]; break; }
    if (!live || state.contractId !== contractId || !contractTargetName(live)) {
      if (RS.Audio) RS.Audio.deny();
      if (el.dropNote) el.dropNote.textContent = 'That daily objective is no longer selected — choose it again.';
      return;
    }
    if (RS.Contracts.isCompletedToday(contractId)) {
      if (RS.Audio) RS.Audio.deny();
      renderBrief();
      return;
    }
    const dest = RS.Regions.has(destId) ? RS.Regions.get(destId) : null;
    if (!dest || !regionHasContractTarget(dest, live) ||
        (RS.ContinentRuntime && !RS.ContinentRuntime.gate(destId).ok)) {
      if (RS.Audio) RS.Audio.deny();
      if (el.dropNote) el.dropNote.textContent = 'That destination no longer hosts the objective target.';
      return;
    }
    // Existing selection path: rechecks the live gate and only moves selection.
    selectRegion(destId);
  }

  function contractAccent(contract) {
    if (contract.accent) return contract.accent;
    if (contract.region) {
      const region = RS.Regions.get(contract.region);
      return (region.theme && region.theme.preview && region.theme.preview.accent) || '#ffd166';
    }
    return '#ffd166';
  }

  // ---------------------------------------------------------- region preview
  function paintTiles(c, img, tileSize, W, H) {
    if (!img) return;
    for (let y = 0; y < H; y += tileSize) {
      for (let x = 0; x < W; x += tileSize) {
        c.drawImage(img, 0, 0, 512, 512, x, y, tileSize, tileSize);
      }
    }
  }

  function previewTintColor(region) {
    const tint = region.theme && region.theme.tint;
    return tint || null;
  }

  function drawRegionPreview(cv, region) {
    const c = cv.getContext('2d');
    if (!c) return;
    const W = cv.width, H = cv.height;
    const theme = region.theme || {};
    const rng = U.mulberry32((hashStr(region.id) ^ 0x9e3779b9) >>> 0);
    const assets = RS.Assets;
    function img(key) {
      if (!assets || !assets.get) return null;
      const a = assets.get(key);
      return a && a.img ? a.img : null;
    }
    function draw(key, x, y, scale, flip) {
      let ok = false;
      if (assets && assets.drawAsset) ok = assets.drawAsset(c, key, x, y, scale, { flip: !!flip });
      return ok;
    }

    c.clearRect(0, 0, W, H);
    c.fillStyle = theme.grassFallback || '#33472a';
    c.fillRect(0, 0, W, H);
    paintTiles(c, img('tiles/ground-mossy-grass'), 108, W, H);

    // Dirt lane across the lower ground.
    c.save();
    c.beginPath();
    c.ellipse(W * 0.5, H * 0.86, W * 0.64, H * 0.24, 0, 0, TAU);
    c.clip();
    c.fillStyle = theme.dirtFallback || '#6b5a3c';
    c.fillRect(0, 0, W, H);
    paintTiles(c, img('tiles/ground-dirt-path'), 86, W, H);
    c.restore();

    // Flagstone pad under the ruin yard.
    c.save();
    c.beginPath();
    c.ellipse(W * 0.5, H * 0.68, W * 0.25, H * 0.17, 0, 0, TAU);
    c.clip();
    c.fillStyle = theme.flagFallback || '#7b7863';
    c.fillRect(0, 0, W, H);
    paintTiles(c, img('tiles/ground-flagstone'), 70, W, H);
    c.restore();

    // Region mood tint.
    const tint = previewTintColor(region);
    if (tint) {
      c.save();
      c.fillStyle = tint;
      c.fillRect(0, 0, W, H);
      c.restore();
    }

    // Painted props, y-sorted. The layout echoes the region: rim/grove trees,
    // a ruin wall, gate pillars, a chest, a fire and a region-flavoured foe.
    const rimKinds = (theme.rimKinds || [
      { key: 'props/tree-pine' }, { key: 'props/tree-pine-2' }, { key: 'props/tree-oak' }, { key: 'props/tree-dead' },
    ]).map(function (k) { return k.key; });
    const groveKeys = (theme.groveKeys || rimKinds).slice();
    const treePool = rimKinds.concat(groveKeys);
    const treeKey = function (i) { return treePool[(i + Math.floor(rng() * treePool.length)) % treePool.length]; };

    const props = [];
    props.push({ key: treeKey(0), x: 38 + rng() * 12, y: 84 + rng() * 10, scale: 0.17 + rng() * 0.03, flip: rng() < 0.5 });
    props.push({ key: treeKey(1), x: 92 + rng() * 10, y: 72 + rng() * 8, scale: 0.15 + rng() * 0.03, flip: rng() < 0.5 });
    props.push({ key: treeKey(2), x: 300 + rng() * 12, y: 76 + rng() * 8, scale: 0.16 + rng() * 0.03, flip: rng() < 0.5 });
    props.push({ key: treeKey(3), x: 338 + rng() * 8, y: 92 + rng() * 10, scale: 0.18 + rng() * 0.03, flip: rng() < 0.5 });
    props.push({ key: treeKey(4), x: 252 + rng() * 10, y: 64 + rng() * 8, scale: 0.14 + rng() * 0.03, flip: rng() < 0.5 });

    props.push({ key: 'props/ruin-wall-long', x: W * 0.5, y: H * 0.55, scale: 0.135, flip: rng() < 0.5 });
    props.push({ key: 'props/ruin-pillar-tall', x: W * 0.5 - 66, y: H * 0.62, scale: 0.15 });
    props.push({ key: 'props/ruin-pillar-tall', x: W * 0.5 + 66, y: H * 0.62, scale: 0.15 });
    props.push({ key: 'props/treasure-chest-open', x: W * 0.5, y: H * 0.72, scale: 0.125 });
    props.push({ key: 'props/campfire-stone-ring', x: 62, y: H * 0.76, scale: 0.11 });
    props.push({ key: 'props/brazier', x: 300, y: H * 0.72, scale: 0.11 });

    // Region foe sprite + the raider.
    let foeKey = 'chars/skeleton-warrior-idle';
    if (region.id === 'foundry') foeKey = 'chars/goblin-idle';
    else if (region.id === 'isle') foeKey = 'chars/skeleton-warrior-idle';
    props.push({ key: foeKey, x: 112, y: H * 0.77, scale: 0.16, flip: region.id !== 'isle' });
    props.push({ key: 'chars/wizard-idle', x: 272, y: H * 0.78, scale: 0.16 });

    props.sort(function (a, b) { return a.y - b.y; });

    // Soft shadows under the key props.
    c.save();
    c.fillStyle = 'rgba(0,0,0,0.24)';
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      c.beginPath();
      c.ellipse(p.x, p.y + 3, 14 + p.scale * 60, 5 + p.scale * 12, 0, 0, TAU);
      c.fill();
    }
    c.restore();

    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!draw(p.key, p.x, p.y, p.scale, p.flip)) {
        // Fallback block if the art pack has not decoded yet.
        c.save();
        c.fillStyle = p.key.indexOf('tree') !== -1 ? '#3f5d33' : '#8b7f68';
        c.fillRect(p.x - 10, p.y - 34 * p.scale * 2, 20, 34 * p.scale * 2);
        c.restore();
      }
    }

    // Accent glow rim + gentle vignette so previews read as framed scenes.
    const accent = region.theme && region.theme.preview ? region.theme.preview.accent : '#ffd166';
    const vg = c.createLinearGradient(0, 0, 0, H);
    vg.addColorStop(0, 'rgba(0,0,0,0.18)');
    vg.addColorStop(0.6, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.42)');
    c.fillStyle = vg;
    c.fillRect(0, 0, W, H);
    c.save();
    c.strokeStyle = accent;
    c.globalAlpha = 0.55;
    c.lineWidth = 2;
    c.strokeRect(1, 1, W - 2, H - 2);
    c.restore();
  }

  // ------------------------------------------------------------ rendering
  function renderContract() {
    const wrap = el.contract;
    if (!wrap || !RS.Contracts) return;
    const list = offeredContracts();
    if (!list.length) { wrap.innerHTML = ''; return; }
    const selected = currentContract();
    let h = '<div class="contract-offer-head">' +
      '<span class="contract-offer-kicker">CONTRACT · PICK ONE</span>' +
      '<span class="contract-offer-day">OFFERED TODAY · ' + esc(RS.Contracts.dayKey()) + '</span>' +
    '</div><div class="contract-cards" role="radiogroup" aria-label="Offered contracts">';
    for (let i = 0; i < list.length; i++) {
      const contract = list[i];
      const isSelected = selected && selected.id === contract.id;
      const completed = RS.Contracts.isCompletedToday(contract.id);
      const accent = contractAccent(contract);
      const chips = contractChips(contract);
      let chipHtml = '';
      for (let c = 0; c < chips.length; c++) chipHtml += '<span class="contract-chip">' + esc(chips[c]) + '</span>';
      const xpText = contractXpText(contract);
      let status = 'AVAILABLE';
      let statusClass = 'open';
      if (completed) { status = 'CLAIMED TODAY'; statusClass = 'done'; }
      else if (isSelected) { status = 'SELECTED'; statusClass = 'picked'; }
      h += '<button class="contract-card' + (isSelected ? ' selected' : '') + (completed ? ' completed' : '') + '" type="button" role="radio" aria-checked="' + (isSelected ? 'true' : 'false') + '" data-contract-id="' + esc(contract.id) + '" style="--accent:' + accent + '">' +
        '<span class="contract-ico">' + RS.Icons.svg(contract.icon || 'scroll') + '</span>' +
        '<span class="contract-main">' +
          '<span class="contract-kicker">' + (contract.kind === 'item' ? 'DAILY CONTRACT' : 'OBJECTIVE') + '</span>' +
          '<span class="contract-title">' + esc(contract.title) + '</span>' +
          '<span class="contract-desc">' + esc(contract.desc) + '</span>' +
          '<span class="contract-meta">' + chipHtml + '</span>' +
        '</span>' +
        '<span class="contract-side">' +
          '<span class="contract-reward">' + fmtNum(contract.rewardCoins) + '</span>' +
          '<span class="contract-reward-xp">' + esc(xpText) + '</span>' +
          '<span class="contract-status ' + statusClass + '">' + status + '</span>' +
        '</span>' +
      '</button>';
    }
    h += '</div>';
    wrap.innerHTML = h;
  }

  function renderRegions() {
    const wrap = el.regions;
    if (!wrap || !RS.Regions) return;
    const offered = offeredContracts();
    const selectedContract = currentContract();
    const list = RS.Regions.list;
    let h = '';
    for (let i = 0; i < list.length; i++) {
      const region = list[i];
      const selected = region.id === state.regionId;
      const entry=RS.ContinentRuntime ? RS.ContinentRuntime.gate(region.id) : {ok:true};
      const rc = RS.Regions.riskClass(region);
      const accent = (region.theme && region.theme.preview && region.theme.preview.accent) || '#ffd166';
      const glow = (region.theme && region.theme.preview && region.theme.preview.glow) || 'rgba(255,209,102,.4)';
      const bonusPct = RS.Regions.rewardSummary(region, null);
      let tags = '';
      for (let t = 0; t < region.tags.length; t++) tags += '<span class="region-tag">' + esc(region.tags[t]) + '</span>';
      let pips = '';
      for (let p = 1; p <= 4; p++) pips += '<span class="risk-pip' + (p <= region.risk ? ' on' : '') + '"></span>';
      const contractHere = offered.some(function (c) { return c.region === region.id; });
      const contractPicked = selectedContract && selectedContract.region === region.id;
      h += '<button class="region-card ' + rc + (selected ? ' selected' : '') + '" type="button" role="option" data-region="' + esc(region.id) + '" aria-selected="' + (selected ? 'true' : 'false') + '" style="--accent:' + accent + ';--glow:' + glow + '">' +
        '<div class="region-preview-wrap">' +
          '<canvas class="region-preview" data-preview="' + esc(region.id) + '" width="360" height="170"></canvas>' +
          '<div class="region-badge-row">' +
            '<span class="risk-badge ' + rc + '">' + esc(region.riskLabel) + ' RISK</span>' +
            '<span class="risk-pips">' + pips + '</span>' +
          '</div>' +
          (contractHere ? '<span class="contract-pin">' + (contractPicked ? 'CONTRACT PICKED' : 'CONTRACT HERE') + '</span>' : '') +
        '</div>' +
        '<div class="region-body">' +
          '<div class="region-kicker">' + esc(entry.ok?region.kicker:entry.reason) + '</div>' +
          '<h4 class="region-name">' + esc(region.name) + '</h4>' +
          '<p class="region-desc">' + esc(region.desc) + '</p>' +
          '<div class="region-tags">' + tags + '</div>' +
          '<div class="region-facts">' +
            '<div class="rf-row"><span>Danger</span><strong>Safe spawn → Hot deep</strong></div>' +
            '<div class="rf-row"><span>Monsters</span><strong>' + esc(region.monsters) + '</strong></div>' +
            '<div class="rf-row"><span>Loot</span><strong>' + esc(region.lootLine) + '</strong></div>' +
            '<div class="rf-row"><span>Timer</span><strong>' + RS.Regions.fmtDuration(region.duration) + '</strong></div>' +
            '<div class="rf-row"><span>Rewards</span><strong class="accent">' + esc(region.rewardLine) + '</strong></div>' +
          '</div>' +
        '</div>' +
      '</button>';
    }
    wrap.innerHTML = h;
    if (el.regionCount) el.regionCount.textContent = list.length + ' regions';

    // Paint every preview canvas from the art pack.
    const canvases = wrap.querySelectorAll('.region-preview');
    for (let i = 0; i < canvases.length; i++) {
      const cv = canvases[i];
      const rid = cv.getAttribute('data-preview');
      if (RS.Regions.has(rid)) drawRegionPreview(cv, RS.Regions.get(rid));
    }
  }

  // Drop-in spawn picker: a compact map of the world (boss crowns, hot-zone
  // rings, extraction gates and spawn pins) beside the selectable drop points.
  // Edge / Haven drops show SAFE; hot-zone drops show HOT so the risk of the
  // chosen start is clear before launching.
  function renderDrop() {
    const wrap = el.dropList;
    if (!wrap || !RS.SpawnPoints) return;
    const regional=RS.ContinentRuntime && RS.ContinentRuntime.getProfile(state.regionId);
    if(el.dropMapBtn){el.dropMapBtn.textContent=regional?'CONTINENT ATLAS':'WORLD MAP';el.dropMapBtn.setAttribute('aria-label',regional?'Open continent atlas':'Open full world map');}
    if(regional){
      const selected=currentSpawn();
      wrap.innerHTML='<div class="drop-group-head haven">REGIONAL ENTRANCE</div><button class="drop-card selected wide" type="button" role="radio" aria-checked="true"><span class="drop-name">'+esc(selected.name)+'</span><span class="drop-risk safe">SAFE</span></button>';
      if(el.dropCount)el.dropCount.textContent='1 regional entrance';
      // Physical pilot regions preview their real native extent, not the
      // normalized atlas footprint, so the deploy map is never cropped.
      // The compiled profile carries its true physical extent in localBounds
      // (48000x32000 for the pilot; unchanged 24000x16000 everywhere else).
      const pb=regional.physicalBounds||(regional.localBounds&&{w:regional.localBounds[0],h:regional.localBounds[1]});
      if(el.dropNote){
        const ext=fmtExtent(pb?pb.w:0,pb?pb.h:0);
        el.dropNote.textContent='Travel to '+selected.name+' · '+RS.Regions.get(state.regionId).name+(ext?' · '+ext+' · Preview':'');
      }
      if(el.dropMap){const c=el.dropMap.getContext('2d');c.clearRect(0,0,el.dropMap.width,el.dropMap.height);
        const fake={w:pb?pb.w:RS.CFG.worldW,h:pb?pb.h:RS.CFG.worldH,paths:regional.paths,props:[],continentProfile:regional};
        const sheet=RS.ContinentRuntime.minimap(fake,Math.max(160,Math.min(el.dropMap.width,el.dropMap.height)));
        c.drawImage(sheet.canvas,(el.dropMap.width-sheet.canvas.width)/2,(el.dropMap.height-sheet.canvas.height)/2);
      }
      return;
    }
    const spawns = RS.SpawnPoints.list;
    const selected = currentSpawn();
    const groups = [
      { key: 'haven', label: 'SAFE CORE' },
      { key: 'waystone', label: 'WAYSTONES · DISCOVERED' },
      { key: 'edge', label: 'EDGE · EASY' },
      { key: 'hot', label: 'HOT ZONE · RISKY' },
    ];
    let h = '';
    let unlockedCount = 0;
    for (let i = 0; i < spawns.length; i++) {
      if (!RS.SpawnPoints.isUnlocked || RS.SpawnPoints.isUnlocked(spawns[i])) unlockedCount++;
    }
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi];
      let groupHtml = '';
      for (let i = 0; i < spawns.length; i++) {
        const sp = spawns[i];
        if (sp.cat !== g.key) continue;
        const unlocked = !RS.SpawnPoints.isUnlocked || RS.SpawnPoints.isUnlocked(sp);
        const risk = RS.SpawnPoints.riskOf(sp);
        const isSel = unlocked && sp.id === selected.id;
        const badgeText = unlocked
          ? (sp.zoneTier ? ('T' + sp.zoneTier + ' · ' + risk.label) : risk.label)
          : 'LOCKED';
        const tip = unlocked
          ? (sp.name + ' — ' + risk.label + ': ' + (sp.hint || sp.desc || ''))
          : (sp.name + ' — ' + (sp.unlockHint || 'Discover this location to unlock'));
        groupHtml += '<button class="drop-card' + (isSel ? ' selected' : '') + (!unlocked ? ' locked' : '') + (sp.cat === 'haven' ? ' wide' : '') + '" type="button" role="radio" aria-checked="' + (isSel ? 'true' : 'false') + '" aria-disabled="' + (!unlocked ? 'true' : 'false') + '" data-spawn-id="' + esc(sp.id) + '" title="' + esc(tip) + '">' +
          '<span class="drop-name">' + (unlocked ? '' : '🔒 ') + esc(sp.short || sp.name) + '</span>' +
          '<span class="drop-risk ' + (unlocked ? risk.tier : 'locked') + '">' + esc(badgeText) + '</span>' +
        '</button>';
      }
      if (!groupHtml) continue;
      h += '<div class="drop-group-head ' + g.key + '"><span>' + esc(g.label) + '</span></div>' + groupHtml;
    }
    wrap.innerHTML = h;
    if (el.dropCount) el.dropCount.textContent = unlockedCount + '/' + spawns.length + ' unlocked';
    const risk = RS.SpawnPoints.riskOf(selected);
    const world = selectedPreviewWorld();
    if (el.dropNote) {
      el.dropNote.className = 'select-drop-note risk-' + risk.tier;
      const region = RS.Regions.get(state.regionId);
      const ident = region
        ? region.name + (world ? ' · ' + fmtExtent(world.w, world.h) : '') + ' · Preview'
        : '';
      el.dropNote.innerHTML = '<strong>' + esc(selected.name) + '</strong><span class="drop-note-risk">' + esc(risk.label) + '</span><span class="drop-note-hint">' + (ident ? esc(ident) + ' — ' : '') + esc(selected.hint || selected.desc || '') + '</span>';
    }
    if (el.dropMap && RS.Discovery && RS.Discovery.drawDropMap) {
      if (world) {
        RS.Discovery.drawDropMap(el.dropMap, {
          world: world,
          spawns: spawns,
          selectedId: selected.id,
        });
      }
    }
  }

  function selectSpawn(id) {
    if (RS.SpawnPoints && !RS.SpawnPoints.has(id)) return;
    const sp = RS.SpawnPoints ? RS.SpawnPoints.get(id) : null;
    if (sp && RS.SpawnPoints.isUnlocked && !RS.SpawnPoints.isUnlocked(sp)) {
      if (RS.Audio && RS.Audio.deny) RS.Audio.deny();
      if (el.dropNote) {
        el.dropNote.className = 'select-drop-note risk-locked';
        el.dropNote.innerHTML = '<strong>🔒 ' + esc(sp.name) + '</strong><span class="drop-note-risk">LOCKED</span><span class="drop-note-hint">' + esc(sp.unlockHint || 'Discover this location in a raid to unlock') + '</span>';
      }
      return;
    }
    state.spawnId = sp ? sp.id : id;
    if (RS.Audio) RS.Audio.click();
    renderAll();
  }

  function openDropMap() {
    if(RS.ContinentRuntime?.getProfile(state.regionId)){toggleAtlas(true);return true;}
    if (!RS.Discovery || !RS.Discovery.openMap) return;
    const world = selectedPreviewWorld();
    if (!world) return;
    if (RS.Audio) { RS.Audio.unlock(); RS.Audio.click(); }
    RS.Discovery.openMap(world, null, {
      mode: 'select',
      spawnId: state.spawnId,
      onPick: function (id) { selectSpawn(id); },
    });
  }

  function modifierSummary(mod) {
    if (!mod || mod.id === 'standard') return 'No extra pressure · base rewards';
    const bits = [];
    if (mod.durationMul !== 1) bits.push((mod.durationMul < 1 ? '-' : '+') + Math.round(Math.abs(1 - mod.durationMul) * 100) + '% timer');
    if (mod.rewardMul !== 1) bits.push('+' + Math.round((mod.rewardMul - 1) * 100) + '% loot value');
    if (mod.enemyMul !== 1) bits.push('+' + Math.round((mod.enemyMul - 1) * 100) + '% hostiles');
    if (mod.eliteBoost) bits.push('more Champions & Elites');
    for (let i = 0; i < (mod.xpBonus || []).length; i++) {
      const xb = mod.xpBonus[i];
      bits.push('+' + xb.xp + ' ' + skillName(xb.skill) + ' XP');
    }
    return bits.join(' · ');
  }

  function renderModifiers() {
    const wrap = el.modifiers;
    if (!wrap || !RS.Modifiers) return;
    const list = RS.Modifiers.list;
    let h = '';
    for (let i = 0; i < list.length; i++) {
      const mod = list[i];
      const selected = mod.id === state.modifierId;
      h += '<button class="mod-card' + (selected ? ' selected' : '') + '" type="button" role="option" data-modifier="' + esc(mod.id) + '" aria-selected="' + (selected ? 'true' : 'false') + '">' +
        '<div class="mod-head"><span class="mod-name">' + esc(mod.name) + '</span><span class="mod-tag">' + esc(mod.short) + '</span></div>' +
        '<p class="mod-desc">' + esc(mod.desc) + '</p>' +
        '<div class="mod-bonus">' + esc(modifierSummary(mod)) + '</div>' +
      '</button>';
    }
    wrap.innerHTML = h;
  }

  // Expedition dispatch: truthful pre-deploy guidance for the player's actual
  // active durable campaign. Read-only over the campaign registry and Save;
  // the only action rechecks the live campaign gate and selects the real next
  // region via selectRegion — never auto-deploys, never mutates Save, and
  // never reveals stage detail beyond the banked checkpoint and next region.
  function expeditionDispatch() {
    const C = RS.ContinentCampaigns;
    if (!C || !RS.Save || !RS.Regions) return null;
    const id = RS.Save.data.activeContinentCampaign;
    if (!id) return null;
    const plan = C.get(id);
    if (!plan || !Array.isArray(plan.steps) || !plan.steps.length) return null;
    const stage = C.checkpoint(id);
    if (stage >= plan.steps.length) return null; // cleared — no stale card
    const next = plan.steps[stage];
    const region = next && RS.Regions.has(next.regionId) ? RS.Regions.get(next.regionId) : null;
    return { plan, stage, next, region, chk: C.check(id) };
  }

  function dispatchHtml(d) {
    if (!d) return '';
    let h = '<section class="brief-dispatch" data-expedition-dispatch>' +
      '<div class="brief-dispatch-head">EXPEDITION DISPATCH · ' + esc(d.plan.name) + '</div>';
    if (!d.chk.ok) {
      // Blocked: only the real gate reason. No next-stage spoiler, no action.
      return h + '<div class="brief-dispatch-note">Campaign paused. ' + esc(d.chk.reason) + '</div></section>';
    }
    h += '<div class="brief-dispatch-note">Banked checkpoint ' + d.stage + ' / ' + d.plan.steps.length + '.</div>';
    if (!d.region) {
      return h + '<div class="brief-dispatch-note">Next region unavailable right now.</div></section>';
    }
    if (state.regionId === d.next.regionId) {
      return h + '<div class="brief-dispatch-note">' + esc(d.region.name) +
        ' is already the current selection — ready when you are.</div></section>';
    }
    return h + '<div class="brief-dispatch-note">Next region: ' + esc(d.region.name) + '</div>' +
      '<button type="button" class="brief-dispatch-focus" data-expedition-focus="">Focus ' + esc(d.region.name) + '</button></section>';
  }

  function expeditionFocus() {
    const d = expeditionDispatch();
    if (!d) return;
    if (!d.chk.ok) {
      if (el.dropNote) { el.dropNote.textContent = d.chk.reason; if (RS.Audio) RS.Audio.deny(); }
      return;
    }
    if (!d.region) return;
    if (RS.Audio) RS.Audio.click();
    // selectRegion rechecks the live runtime gate and only moves the selection.
    selectRegion(d.next.regionId);
  }

  // ---- target farm guide authority -------------------------------------------------
  // Earned boss hunts point only at real material sources: the region's own
  // authored bossLairs / continentProfile dungeons when it declares them,
  // otherwise the global authored lists (RS.BOSS_LAIRS / RS.DUNGEONS) — the
  // same read-only authority the daily objective route uses. Nothing invented.
  function bossFarmSources(region, bossId) {
    if (!region || !bossId) return { lair: false, dungeon: false };
    const lairs = region.bossLairs || RS.BOSS_LAIRS || [];
    let lair = false;
    for (let i = 0; i < lairs.length; i++) if (lairs[i] && lairs[i].boss === bossId) { lair = true; break; }
    const dungeons = region.continentProfile ? region.continentProfile.dungeons : (RS.DUNGEONS || []);
    let dungeon = false;
    for (let i = 0; i < (dungeons || []).length; i++) if (dungeons[i] && dungeons[i].boss === bossId) { dungeon = true; break; }
    return { lair, dungeon };
  }

  function bossFarmPresent(region, bossId) {
    const s = bossFarmSources(region, bossId);
    return s.lair || s.dungeon;
  }

  // Existing gate-legal regions that genuinely host the boss, in list order.
  function legalFarmRegions(bossId) {
    const out = [];
    const list = (RS.Regions && RS.Regions.list) || [];
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (RS.ContinentRuntime && !RS.ContinentRuntime.gate(r.id).ok) continue;
      if (bossFarmPresent(r, bossId)) out.push(r);
    }
    return out;
  }

  // All actually earned bosses in deterministic registry order (durable Save
  // kill evidence → Alchemy.unlockStage === 2). No cap: the compact guide
  // pages through them three per page.
  function earnedFieldBossIds() {
    const ids = [];
    if (!RS.Alchemy || !RS.ENEMY_TYPES) return ids;
    for (const id in RS.ENEMY_TYPES) {
      const def = RS.ENEMY_TYPES[id];
      if (!def || !def.boss) continue;
      if (RS.Alchemy.unlockStage(id) === 2) ids.push(id);
    }
    return ids;
  }

  // Earned boss Field Notes: only bosses the player has actually killed
  // (durable Save kill evidence → Alchemy.unlockStage === 2). Names only —
  // no drop tables, weaknesses, dungeon names or other spoilers. Compact
  // three-per-page paging in registry order. The farm guide below points every earned boss either at a real
  // native source in the selected region (lair / dungeon / both) or at the
  // first existing gate-legal region that actually hosts it — never an
  // unearned target, never a false unlock and never an auto-deploy.
  function fieldNotesHtml() {
    const all = earnedFieldBossIds();
    if (!all.length) return '';
    const perPage = 3;
    const pageCount = Math.ceil(all.length / perPage);
    // Bounds recomputed from live earned evidence on every render.
    if (fieldHuntPage > pageCount - 1) fieldHuntPage = pageCount - 1;
    if (fieldHuntPage < 0) fieldHuntPage = 0;
    const ids = all.slice(fieldHuntPage * perPage, fieldHuntPage * perPage + perPage);
    const region = RS.Regions && RS.Regions.get ? RS.Regions.get(state.regionId) : null;
    let h = '<section class="brief-field-notes" data-field-notes>' +
      '<div class="brief-field-notes-head">FIELD NOTES · BOSS TACTICS REVIEWED</div>';
    for (const id of ids) {
      h += '<button type="button" class="brief-field-note" data-field-boss="' + esc(id) + '">' +
        esc(RS.ENEMY_TYPES[id].name) + '</button>';
    }
    let farm = '';
    for (const id of ids) {
      const name = esc(RS.ENEMY_TYPES[id].name);
      const src = bossFarmSources(region, id);
      if (src.lair || src.dungeon) {
        const kind = src.lair && src.dungeon ? 'both' : (src.lair ? 'lair' : 'dungeon');
        const where = kind === 'both' ? 'lair and dungeon' : (kind === 'lair' ? 'native lair' : 'dungeon');
        farm += '<div class="brief-farm-note" data-farm-boss="' + esc(id) +
          '" data-farm-source="' + kind + '">' + name + ' · hunted here — ' + where + ' present</div>';
      } else {
        const legal = legalFarmRegions(id);
        const dest = legal.length ? legal[0] : null;
        farm += '<button type="button" class="brief-farm-note" data-farm-boss="' + esc(id) + '"' +
          (dest ? ' data-farm-region="' + esc(dest.id) + '"' : ' disabled') + '>' +
          name + (dest ? ' · not here — hunt in ' + esc(dest.name) : ' · no legal region yet') + '</button>';
      }
    }
    if (farm) {
      h += '<div class="brief-farm-head">FIELD HUNT GUIDE · EARNED TARGETS</div>' + farm;
    }
    if (pageCount > 1) {
      h += '<div class="brief-field-hunt-pages">';
      if (fieldHuntPage > 0) {
        h += '<button type="button" class="brief-field-hunt-page" data-field-hunt-page="prev">Previous</button>';
      }
      if (fieldHuntPage < pageCount - 1) {
        h += '<button type="button" class="brief-field-hunt-page" data-field-hunt-page="next">Next</button>';
      }
      h += '</div>';
    }
    return h + '</section>';
  }

  // Ephemeral Field Hunt Guide paging. Revalidates against live state: the
  // select screen must still be open and the bounds recomputed from actual
  // earned evidence, so stale markup or a closed/reset screen can never page.
  // Read-only — no Save, contract, modifier or selection change, no deploy.
  function fieldHuntPageGo(dir) {
    if (!selectOpen) return;
    const total = earnedFieldBossIds().length;
    const pageCount = total ? Math.ceil(total / 3) : 0;
    if (!pageCount) { fieldHuntPage = 0; return; }
    if (fieldHuntPage > pageCount - 1) fieldHuntPage = pageCount - 1;
    if (dir === 'next' && fieldHuntPage < pageCount - 1) fieldHuntPage++;
    else if (dir === 'prev' && fieldHuntPage > 0) fieldHuntPage--;
    else return;
    if (RS.Audio) RS.Audio.click();
    renderBrief();
  }

  // Revalidates everything against live state before opening the existing
  // bestiary modal: the select screen must still be open, the key must be an
  // actual ENEMY_TYPES boss and the kill evidence must still be earned.
  // Rendered markup (stale after close/reset) is never trusted.
  function openFieldNote(bossId) {
    if (!selectOpen || !RS.ENEMY_TYPES) return;
    const def = RS.ENEMY_TYPES[bossId];
    if (!def || !def.boss) return;
    if (!RS.Alchemy || RS.Alchemy.unlockStage(bossId) !== 2) {
      if (RS.Audio) RS.Audio.deny();
      return;
    }
    if (RS.Audio) RS.Audio.click();
    RS.Alchemy.openBestiaryModal({ monsterId: bossId });
  }

  // Farm-guide route: revalidates everything against live state before moving
  // the selection — the select screen must still be open, the kill evidence
  // must still be earned, and the destination must still be a gate-legal
  // region that actually hosts the boss through a real lair/dungeon source.
  // Rendered markup (stale after close/reset) is never trusted. selectRegion
  // rechecks the gate once more and only changes the selection — no deploy,
  // no Save, contract or modifier mutation.
  function farmRouteGo(bossId, regionId) {
    if (!selectOpen) return;
    const def = RS.ENEMY_TYPES && RS.ENEMY_TYPES[bossId];
    if (!def || !def.boss) {
      if (RS.Audio) RS.Audio.deny();
      return;
    }
    if (!RS.Alchemy || RS.Alchemy.unlockStage(bossId) !== 2) {
      if (RS.Audio) RS.Audio.deny();
      return;
    }
    const region = typeof regionId === 'string' && RS.Regions && RS.Regions.has(regionId)
      ? RS.Regions.get(regionId) : null;
    if (!region || !RS.ContinentRuntime || !RS.ContinentRuntime.gate(regionId).ok || !bossFarmPresent(region, bossId)) {
      if (RS.Audio) RS.Audio.deny();
      return;
    }
    if (RS.Audio) RS.Audio.click();
    selectRegion(regionId);
  }

  function renderBrief() {
    const wrap = el.brief;
    if (!wrap || !RS.Regions) return;
    const region = RS.Regions.get(state.regionId);
    const mod = RS.Modifiers.get(state.modifierId);
    const dur = Math.round(region.duration * (mod ? mod.durationMul : 1));
    const pct = RS.Regions.rewardSummary(region, mod);
    const contract = currentContract();
    const completed = contract && RS.Contracts ? RS.Contracts.isCompletedToday(contract.id) : false;

    let enemyText = 'Normal camps';
    if (mod && mod.enemyMul !== 1) {
      enemyText = '+' + Math.round((mod.enemyMul - 1) * 100) + '% hostiles' + (mod.eliteBoost ? ' · more elites' : '');
    } else if (mod && mod.eliteBoost) {
      enemyText = 'More Champions & Elites';
    }

    const xpBits = [];
    if (region.xpMul && region.xpMul !== 1) xpBits.push('+' + Math.round((region.xpMul - 1) * 100) + '% raid XP');
    for (let i = 0; i < ((mod && mod.xpBonus) || []).length; i++) {
      const xb = mod.xpBonus[i];
      xpBits.push('+' + xb.xp + ' ' + skillName(xb.skill) + ' XP');
    }
    const xpText = xpBits.length ? xpBits.join(' · ') : 'Base raid XP';

    let contractText = '—';
    let contractTone = '';
    if (contract) {
      if (contract.kind === 'item' && contract.region !== region.id) {
        contractText = 'Needs ' + RS.Regions.get(contract.region).name + ' — switch region';
        contractTone = 'warn';
      } else if (!completed && contractTargetName(contract) && !regionHasContractTarget(region, contract)) {
        contractText = contract.short + ' — target not in ' + region.name;
        contractTone = 'warn';
      } else {
        contractText = contract.short + (completed ? ' · claimed today' : ' · pays on extract');
        contractTone = completed ? '' : 'accent';
      }
    }

    const lo = RS.Save.validateLoadout(false);
    const gear = lo.gear || {};
    let gearCount = 0;
    for (const s in gear) if (gear[s]) gearCount++;
    const wdef = gear.weapon ? RS.ITEMS[gear.weapon] : null;
    let gearText = wdef ? wdef.name : 'No weapon selected';
    if (gearCount > 1) gearText += ' · ' + gearCount + ' gear pieces';
    let medCount = 0;
    for (let i = 0; i < 2; i++) if (lo.meds[i]) medCount++;
    if (medCount) gearText += ' · ' + medCount + ' med' + (medCount === 1 ? '' : 's');
    const riskVal = RS.Save.loadoutValue(lo);

    const spawn = currentSpawn();
    const spawnRisk = currentSpawnRisk();
    let h = '<div class="brief-head"><span>RAID BRIEF</span><span class="brief-pair">' + esc(region.name) + ' · ' + esc(mod.name) + '</span></div>' +
      '<div class="brief-rows">' +
        '<div class="brief-row"><span>Risk</span><strong class="' + RS.Regions.riskClass(region) + '">' + esc(region.riskLabel) + '</strong></div>' +
        '<div class="brief-row"><span>Drop point</span><strong class="tone-' + spawnRisk.tier + '">' + esc(spawn.name) + ' · ' + esc(spawnRisk.label) + '</strong></div>' +
        '<div class="brief-row"><span>Danger</span><strong>Safe core → Hot deep</strong></div>' +
        '<div class="brief-row"><span>Timer</span><strong>' + RS.Regions.fmtDuration(dur) + '</strong></div>' +
        '<div class="brief-row"><span>Hostiles</span><strong>' + esc(enemyText) + '</strong></div>' +
        '<div class="brief-row"><span>Loot value</span><strong class="accent">' + (pct > 0 ? '+' + pct + '%' : 'Base') + '</strong></div>' +
        '<div class="brief-row"><span>Loot tier</span><strong>' + (region.tierBonus ? 'Tier +' + region.tierBonus : 'Base tier') + '</strong></div>' +
        '<div class="brief-row"><span>Skill XP</span><strong>' + esc(xpText) + '</strong></div>' +
        '<div class="brief-row"><span>Contract</span><strong class="' + contractTone + '">' + esc(contractText) + '</strong></div>' +
      '</div>' +
      openingRumorHtml() +
      '<div class="brief-loadout' + (wdef ? '' : ' missing') + '">' +
        '<div class="brief-loadout-head"><span>LOADOUT AT RISK</span><strong>' + fmtNum(riskVal) + '</strong></div>' +
        '<div class="brief-loadout-gear">' + esc(gearText) + '</div>' +
        (wdef ? '' : '<div class="brief-loadout-warn">Return to Camp to select a weapon before deploying.</div>') +
      '</div>' +
      (mod && mod.id !== 'standard' ? '<div class="brief-mod-note">' + esc(mod.desc) + '</div>' : '') +
      dispatchHtml(expeditionDispatch()) +
      objectiveRouteHtml() +
      fieldNotesHtml();
    wrap.innerHTML = h;
  }

  function updateDock() {
    if (!el.dockRegion) return;
    const region = RS.Regions.get(state.regionId);
    const mod = RS.Modifiers.get(state.modifierId);
    const contract = currentContract();
    const spawn = currentSpawn();
    const spawnRisk = currentSpawnRisk();
    const lo = RS.Save.validateLoadout(false);
    const gear = lo.gear || {};
    let pieces = 0;
    for (const s in gear) if (gear[s]) pieces++;
    const wdef = gear.weapon ? RS.ITEMS[gear.weapon] : null;
    const ready = !!wdef;
    el.dockRegion.textContent = region.name;
    el.dockMod.textContent = (mod ? mod.name : 'Standard Run').toUpperCase();
    el.dockGear.textContent = ready ? wdef.name + (pieces > 1 ? ' · ' + pieces + ' pieces' : '') : 'No weapon selected';
    el.dockGear.classList.toggle('none', !ready);
    if (el.dockSpawn) {
      el.dockSpawn.textContent = (spawn.short || spawn.name) + ' · ' + spawnRisk.label;
      el.dockSpawn.className = 'select-dock-spawn tone-' + spawnRisk.tier;
      el.dockSpawn.title = spawn.name + ' drop — ' + spawnRisk.label;
    }
    if (el.deployBtn) {
      el.deployBtn.disabled = !ready;
      el.deployBtn.classList.toggle('disabled', !ready);
      el.deployBtn.setAttribute('aria-label', ready
        ? 'Launch raid in ' + region.name + ' — drop at ' + spawn.name + ' (' + spawnRisk.label + ')' + (contract ? ' — ' + contract.short : '')
        : 'Select a weapon to launch');
    }
    if (el.deployLabel) el.deployLabel.textContent = ready ? 'Launch Raid' : 'Select weapon';
    // Amber warning when the active contract needs a different region than the one selected.
    if (el.dockWarn) {
      const conflict = !!(contract && contract.region && RS.Regions.has(contract.region) && contract.region !== state.regionId);
      if (conflict) {
        const need = RS.Regions.get(contract.region);
        el.dockWarn.textContent = '⚠ CONTRACT NEEDS ' + String(need.name || contract.region).toUpperCase();
        el.dockWarn.title = (contract.title || contract.short || 'Active contract') + ' — switch region to ' + (need.name || contract.region);
      }
      el.dockWarn.hidden = !conflict;
      el.dockWarn.classList.toggle('hidden', !conflict);
    }
    if (el.dockKicker) el.dockKicker.textContent = ready ? 'READY TO DEPLOY · ' + spawnRisk.label + ' DROP · ' + (contract ? contract.short : 'NO CONTRACT') : 'GEAR NEEDED';
  }

  function renderStats() {
    if (el.stashValue) el.stashValue.textContent = fmtNum(RS.Save.stashValue());
    if (el.atRisk) {
      const lo = RS.Save.validateLoadout(false);
      el.atRisk.textContent = fmtNum(RS.Save.loadoutValue(lo));
    }
  }

  function renderAll() {
    if (!RS.Regions) return;
    ensureContractSelection();
    renderStats();
    renderContract();
    renderRegions();
    renderDrop();
    renderModifiers();
    renderBrief();
    updateDock();
  }

  function refresh() {
    renderAll();
  }

  function toggleAtlas(show) {
    if(!el.atlasToggle || !RS.ContinentAtlas)return;
    show=!!show;
    if(!show){
      RS.ContinentAtlas.close('raid-select');
      atlasOpen=false;atlasController=null;
      el.atlasToggle.setAttribute('aria-expanded','false');return;
    }
    if(RS.UI?.isPortraitLocked?.())return;
    if(atlasOpen&&RS.ContinentAtlas.isOpen())return;
    atlasOpen=true;el.atlasToggle.setAttribute('aria-expanded','true');
    atlasController=RS.ContinentAtlas.open({
      owner:'raid-select',selectedId:state.regionId==='isle'?'haven':state.regionId,
      canEnter:id=>RS.ContinentRuntime.gate(id),
      onClose:()=>{atlasOpen=false;atlasController=null;el.atlasToggle.setAttribute('aria-expanded','false');},
      onSelect:id=>{toggleAtlas(false);selectRegion(id==='haven'?'isle':id);}
    });
  }

  // -------------------------------------------------------------- select
  // Reveal the selected region card inside the regions scroller only — never
  // scroll the page itself. Called on genuine selection changes, not on
  // unrelated renders (modifier/spawn changes, resizes).
  function revealSelectedRegion() {
    const wrap = el.regions;
    if (!wrap) return;
    const card = wrap.querySelector('[data-region="' + state.regionId + '"]');
    if (!card) return;
    const wr = wrap.getBoundingClientRect();
    const cr = card.getBoundingClientRect();
    const pad = 8;
    if (cr.top < wr.top + pad) wrap.scrollTop -= (wr.top + pad - cr.top);
    else if (cr.bottom > wr.bottom - pad) wrap.scrollTop += (cr.bottom - (wr.bottom - pad));
  }

  function selectRegion(id) {
    if (!RS.Regions.has(id)) return;
    if(RS.ContinentRuntime && !RS.ContinentRuntime.gate(id).ok) {
      if(RS.Audio)RS.Audio.deny();
      if(el.dropNote)el.dropNote.textContent=RS.ContinentRuntime.gate(id).reason;
      return;
    }
    state.regionId = id;
    if (RS.Audio) RS.Audio.click();
    renderAll();
    revealSelectedRegion();
  }

  // 35extraction — scoped focus helper for the result screen's next-realm
  // plan: works only while the chooser is actually open, rechecks the native
  // registry and gate, and never deploys. Returns true only on a real focus.
  function focusRegion(id) {
    if (!selectOpen || typeof id !== 'string') return false;
    if (!RS.Regions.has || !RS.Regions.has(id)) return false;
    if (RS.ContinentRuntime && RS.ContinentRuntime.gate && !RS.ContinentRuntime.gate(id).ok) return false;
    selectRegion(id);
    return state.regionId === id;
  }

  function selectModifier(id) {
    if (!RS.Modifiers.get(id)) return;
    state.modifierId = id;
    if (RS.Audio) RS.Audio.click();
    renderAll();
  }

  function selectContract(id) {
    const list = offeredContracts();
    let contract = null;
    for (let i = 0; i < list.length; i++) if (list[i].id === id) { contract = list[i]; break; }
    if (!contract) return;
    state.contractId = contract.id;
    if (contract.region && RS.Regions.has(contract.region)) state.regionId = contract.region;
    if (RS.Audio) RS.Audio.click();
    renderAll();
    revealSelectedRegion();
  }

  function open() {
    selectOpen = true;
    fieldHuntPage = 0; // fresh session/page state — never inherits a stale page
    toggleAtlas(false);
    if (RS.Save) RS.Save.validateLoadout(true);
    // First open of the session: auto-selecting the daily contract may focus
    // its region. Later renders must never yank an explicit region choice.
    const autoContract = ensureContractSelection();
    if (!sessionRegionFocused && autoContract && autoContract.region && RS.Regions.has(autoContract.region)) state.regionId = autoContract.region;
    sessionRegionFocused = true;
    if (RS.SpawnPoints && (!RS.SpawnPoints.has(state.spawnId) || (RS.SpawnPoints.isUnlocked && !RS.SpawnPoints.isUnlocked(state.spawnId)))) state.spawnId = RS.SpawnPoints.defaultId;
    renderAll();
    revealSelectedRegion();
    // The select screen is shown just after open(); redraw the compact drop
    // map once the canvas has real layout dimensions.
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () { if (selectOpen) { renderDrop(); revealSelectedRegion(); } });
    }
  }

  function close() {
    selectOpen = false;
    fieldHuntPage = 0; // a closed guide must not keep or reuse a page selection
    toggleAtlas(false);
    // A lifecycle screen transition must not leave a deferred confirm callback
    // armed (stale New Game / reset confirmations could then fire on another
    // screen and wipe a newer save). Invalidate it like a cancel.
    closeConfirm(false);
  }

  function isOpen() { return selectOpen; }

  // -------------------------------------------------------------- confirm
  function confirm(opts, cb) {
    opts = opts || {};
    if (!el.confirmModal) { if (cb) cb(); return; }
    el.confirmKicker.textContent = opts.kicker || 'CONFIRM';
    el.confirmTitle.textContent = opts.title || 'Are you sure?';
    el.confirmBody.textContent = opts.body || '';
    el.confirmOk.textContent = opts.okLabel || 'Confirm';
    el.confirmCancel.textContent = opts.cancelLabel || 'Cancel';
    el.confirmCard.classList.toggle('danger', !!opts.danger);
    confirmCb = cb || null;
    confirmOpen = true;
    el.confirmModal.classList.remove('hidden');
    el.confirmModal.setAttribute('aria-hidden', 'false');
    if (RS.Audio) RS.Audio.uiOpen();
  }

  function closeConfirm(confirmed) {
    if (!confirmOpen) return;
    confirmOpen = false;
    el.confirmModal.classList.add('hidden');
    el.confirmModal.setAttribute('aria-hidden', 'true');
    if (RS.Audio) RS.Audio.uiClose();
    const cb = confirmCb;
    confirmCb = null;
    if (confirmed && cb) cb();
  }

  function isConfirmOpen() { return confirmOpen; }

  function startNewGame() {
    confirm({
      kicker: 'NEW GAME',
      title: 'Start a fresh raider?',
      body: 'This wipes your current bank, loadout, skills, XP, career and today’s contract progress. A fresh starter kit will be issued.',
      okLabel: 'Start fresh',
      cancelLabel: 'Keep my save',
      danger: true,
    }, function () {
      RS.Save.resetSave();
      if (RS.Audio) RS.Audio.applySettings();
      if (RS.Settings) RS.Settings.syncUi();
      if (RS.UI) RS.UI.updateTitleCareer();
      if (RS.Home && RS.Home.isOpen()) RS.Home.refresh();
      state.regionId = 'isle';
      state.modifierId = 'standard';
      state.contractId = null;
      state.spawnId = RS.SpawnPoints ? RS.SpawnPoints.defaultId : 'haven';
      sessionRegionFocused = false;
      if (selectOpen) renderAll();
      if (callbacks.goHome) callbacks.goHome();
    });
  }

  function afterReset() {
    // Authoritative resets also invalidate any stale deferred confirmation.
    closeConfirm(false);
    state.regionId = 'isle';
    state.modifierId = 'standard';
    state.contractId = null;
    state.spawnId = RS.SpawnPoints ? RS.SpawnPoints.defaultId : 'haven';
    sessionRegionFocused = false;
    if (RS.Settings) RS.Settings.syncUi();
    if (selectOpen) renderAll();
    if (RS.UI && RS.UI.updateTitleCareer) RS.UI.updateTitleCareer();
  }

  // ---------------------------------------------------------------- init
  function init(cbs) {
    callbacks = cbs || {};
    el.regions = document.getElementById('select-regions');
    el.atlasToggle = document.getElementById('select-continent-toggle');
    if(el.atlasToggle)el.atlasToggle.addEventListener('click',()=>toggleAtlas(!atlasOpen));
    el.modifiers = document.getElementById('select-modifiers');
    el.contract = document.getElementById('select-contract');
    el.brief = document.getElementById('select-brief');
    el.dropList = document.getElementById('select-drop-list');
    el.dropMap = document.getElementById('select-drop-map');
    el.dropCount = document.getElementById('select-drop-count');
    el.dropNote = document.getElementById('select-drop-note');
    el.dropMapBtn = document.getElementById('select-drop-map-btn');
    el.regionCount = document.getElementById('select-region-count');
    el.stashValue = document.getElementById('select-stash-value');
    el.atRisk = document.getElementById('select-at-risk');
    el.backBtn = document.getElementById('select-back');
    el.deployBtn = document.getElementById('select-deploy');
    el.deployLabel = document.getElementById('select-deploy-label');
    el.dockKicker = document.getElementById('select-dock-kicker');
    el.dockRegion = document.getElementById('select-dock-region');
    el.dockMod = document.getElementById('select-dock-mod');
    el.dockSpawn = document.getElementById('select-dock-spawn');
    el.dockGear = document.getElementById('select-dock-gear');
    el.dockWarn = document.getElementById('select-dock-warn');
    el.confirmModal = document.getElementById('confirm-modal');
    el.confirmCard = el.confirmModal ? el.confirmModal.querySelector('.confirm-card') : null;
    el.confirmKicker = document.getElementById('confirm-kicker');
    el.confirmTitle = document.getElementById('confirm-title');
    el.confirmBody = document.getElementById('confirm-body');
    el.confirmOk = document.getElementById('confirm-ok');
    el.confirmCancel = document.getElementById('confirm-cancel');
    el.newGameBtn = document.getElementById('title-newgame');

    if (el.newGameBtn) {
      el.newGameBtn.addEventListener('click', function (e) {
        e.preventDefault();
        if (RS.Audio) { RS.Audio.unlock(); RS.Audio.click(); }
        startNewGame();
      });
    }

    if (el.backBtn) {
      el.backBtn.addEventListener('click', function (e) {
        e.preventDefault();
        if (RS.Audio) RS.Audio.click();
        if (callbacks.goHome) callbacks.goHome();
      });
    }

    if (el.regions) {
      el.regions.addEventListener('click', function (e) {
        const card = e.target.closest('[data-region]');
        if (!card) return;
        selectRegion(card.getAttribute('data-region'));
      });
    }

    if (el.brief) {
      el.brief.addEventListener('click', function (e) {
        const route = e.target.closest('[data-objective-route-go]');
        if (route) {
          e.preventDefault();
          objectiveRouteGo(route.getAttribute('data-objective-route-go'), route.getAttribute('data-objective-contract'));
          return;
        }
        const btn = e.target.closest('[data-expedition-focus]');
        if (btn) {
          e.preventDefault();
          expeditionFocus();
          return;
        }
        const pageBtn = e.target.closest('[data-field-hunt-page]');
        if (pageBtn) {
          e.preventDefault();
          fieldHuntPageGo(pageBtn.getAttribute('data-field-hunt-page'));
          return;
        }
        const farm = e.target.closest('[data-farm-boss][data-farm-region]');
        if (farm) {
          e.preventDefault();
          farmRouteGo(farm.getAttribute('data-farm-boss'), farm.getAttribute('data-farm-region'));
          return;
        }
        const note = e.target.closest('[data-field-boss]');
        if (!note) return;
        e.preventDefault();
        openFieldNote(note.getAttribute('data-field-boss'));
      });
    }

    if (el.modifiers) {
      el.modifiers.addEventListener('click', function (e) {
        const card = e.target.closest('[data-modifier]');
        if (!card) return;
        selectModifier(card.getAttribute('data-modifier'));
      });
    }

    if (el.contract) {
      el.contract.addEventListener('click', function (e) {
        const card = e.target.closest('[data-contract-id]');
        if (!card) return;
        selectContract(card.getAttribute('data-contract-id'));
      });
    }

    if (el.dropList) {
      el.dropList.addEventListener('click', function (e) {
        const card = e.target.closest('[data-spawn-id]');
        if (!card) return;
        selectSpawn(card.getAttribute('data-spawn-id'));
      });
    }

    if (el.dropMap) {
      el.dropMap.addEventListener('click', function (e) {
        if(RS.ContinentRuntime?.getProfile(state.regionId)){openDropMap();return;}
        if (RS.Discovery && RS.Discovery.hitDropMap) {
          const id = RS.Discovery.hitDropMap(el.dropMap, e.clientX, e.clientY);
          if (id) selectSpawn(id);
        }
      });
    }

    if (el.dropMapBtn) {
      el.dropMapBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        openDropMap();
      });
    }

    let dropResizeRaf = 0;
    function scheduleDropRedraw() {
      if (!selectOpen || dropResizeRaf) return;
      dropResizeRaf = requestAnimationFrame(function () {
        dropResizeRaf = 0;
        if (selectOpen) renderDrop();
      });
    }
    window.addEventListener('resize', scheduleDropRedraw);
    if (typeof ResizeObserver === 'function' && el.dropMap) {
      try {
        const ro = new ResizeObserver(function () { scheduleDropRedraw(); });
        ro.observe(el.dropMap.parentNode || el.dropMap);
      } catch (err) { /* window resize covers it */ }
    }

    if (el.deployBtn) {
      el.deployBtn.addEventListener('click', function () {
        if (el.deployBtn.disabled) return;
        if (RS.Audio) { RS.Audio.unlock(); RS.Audio.click(); }
        if (callbacks.deploy) {
          const deployOpts = { region: state.regionId, modifier: state.modifierId, contractId: state.contractId, spawnId: state.spawnId, strict: true };
          const launchPlan = openingPlan();
          if (launchPlan && launchPlan.seed) deployOpts.seed = launchPlan.seed;
          // Only a genuinely successful launch rerolls the rumor draft; a
          // refused launch must keep the exact displayed rumor and seed.
          if (callbacks.deploy(deployOpts) === true) openingDraft = { regionId: null, seed: 0 };
        }
      });
    }

    if (el.confirmModal) {
      el.confirmModal.addEventListener('click', function (e) {
        if (e.target === el.confirmModal) closeConfirm(false);
      });
      el.confirmOk.addEventListener('click', function () { closeConfirm(true); });
      el.confirmCancel.addEventListener('click', function () { closeConfirm(false); });
    }

    window.addEventListener('keydown', function (e) {
      if (!confirmOpen) return;
      if (e.code === 'Escape' || e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeConfirm(false);
      } else if (e.code === 'Enter' && e.target !== el.confirmCancel && e.target !== el.confirmOk) {
        e.preventDefault();
        closeConfirm(true);
      }
    }, true);
  }

  RS.Front = {
    init,
    open,
    close,
    refresh,
    renderAll,
    isOpen,
    confirm,
    closeConfirm,
    isConfirmOpen,
    afterReset,
    onReset: afterReset,
    state,
    selectSpawn,
    openDropMap,
    toggleContinentAtlas:function(){toggleAtlas(!atlasOpen);return atlasOpen;},
    currentSpawn,
    drawRegionPreview,
    focusRegion,
  };
})();
