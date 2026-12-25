// Raidscape — bootstrap, game loop, screen state and raid orchestration.
(function () {
  const RS = window.RS;
  const U = RS.U;
  const CFG = RS.CFG;

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  let W = 1, H = 1, dpr = 1;

  const state = {
    screen: 'title',
    time: 0,
    titleTime: 0,
    lastBeep: 0,
    zonesWereInside: [],
    zonesWereOpen: [],
    enduranceDist: 0,
    biomeId: null,
    lastBiomeAnnouncedId: null,
    lastBiomeAnnounceT: -99,
    townId: null,
    lastTownAnnouncedId: null,
    lastTownAnnounceT: -99,
    dangerTier: null,
    lastDangerAnnounced: null,
    lastDangerAnnounceT: -99,
    insideDungeon: false,
    dungeonId: null,
    dungeonName: null,
    roomId: null,
  };

  let titleWorld = null;
  let titleCam = null;
  let titleZones = null;
  let world = null;
  let overworld = null;
  let player = null;
  let camera = null;
  let raid = null;
  let realmPlanSummary = null;
  let combat = null;
  let input = null;
  let lootSys = null;
  let dungeonSession = null;
  let dungeonSessions = {};
  let regionSessions = new Map();
  let travelBusy = false;
  let last = 0;

  // Reused screen-space light list punched through the fog for fire spells.
  const fogLights = [];
  const FIRE_SPELL_NAMES = { firebolt: 1, firestorm: 1, cinderburst: 1 };

  const api = { screen: 'title', state: state, insideDungeon: false, dungeon: null };
  window.__game = api;

  function setScreen(name) {
    if (name !== 'raid') RS.UI.closeHubService?.();
    state.screen = name;
    api.screen = name;
    if (RS.Discovery && RS.Discovery.isMapOpen() && name !== 'raid' && name !== 'base') RS.Discovery.closeMap();
    RS.UI.showScreen(name);
  }

  // ------------------------------------------- landscape-only phone handling
  // Phones and narrow touch viewports are played in landscape. In portrait the
  // raid update loop freezes and the rotate overlay covers the game.
  function isTouchLike() {
    if (window.matchMedia) {
      if (window.matchMedia('(pointer: coarse)').matches) return true;
      if (window.matchMedia('(any-pointer: coarse)').matches) return true;
    }
    if ((navigator.maxTouchPoints || 0) > 0) return true;
    if ('ontouchstart' in window) return true;
    if (document.body.classList.contains('touch-ui')) return true;
    const ua = navigator.userAgent || '';
    return /iPhone|iPod|iPad|Android|Mobile/i.test(ua);
  }

  function shouldLockPortrait() {
    if (window.innerHeight <= window.innerWidth) return false;
    return isTouchLike() || window.innerWidth <= 600;
  }

  function updatePortraitLock() {
    const locked = shouldLockPortrait();
    const was = RS.UI.isPortraitLocked();
    RS.UI.setPortraitLocked(locked);
    if (locked) {
      // The world-map atlas is landscape-only like the rest of the game; fold
      // it away when the device turns upright so the rotate notice shows.
      if (RS.ContinentAtlas?.isOpen?.()) RS.ContinentAtlas.close();
      if (RS.Discovery && RS.Discovery.isMapOpen()) RS.Discovery.closeMap();
    }
    if (locked && !was) {
      RS.UI.closeZones();
      if (input) input.reset();
    }
  }

  let lastLandscapeLockTry = 0;
  function requestLandscapeLock(force) {
    if (!(isTouchLike() || window.innerWidth <= 600)) return;
    const so = window.screen && window.screen.orientation;
    if (!so || typeof so.lock !== 'function') return;
    const now = Date.now();
    if (!force && now - lastLandscapeLockTry < 1500) return;
    lastLandscapeLockTry = now;
    try {
      const p = so.lock('landscape');
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (err) {
      // Unsupported or requires fullscreen: the user rotates the device.
    }
  }

  function wireOrientationLock() {
    const onGesture = function () { requestLandscapeLock(false); };
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('touchstart', onGesture, { passive: true });
    window.addEventListener('click', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
  }

  function resize() {
    W = Math.max(1, window.innerWidth || 375);
    H = Math.max(1, window.innerHeight || 667);
    // Cap the 2D overlay (hitsplats, floats, particles, fog) lower on phones
    // than on desktop so the transparent layer stays cheap to fill alongside
    // the WebGL scene. WebGL itself caps at 1.5 on coarse pointers in scene3d.
    const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
      document.body.classList.contains('touch-ui');
    dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    RS.Render.resize(W, H, dpr);
    if (RS.Scene3D && RS.Scene3D.resize) RS.Scene3D.resize(W, H, dpr);
    RS.UI.updateLayout(W, H);
    updatePortraitLock();
    // Keep the camera zoom + bounds in sync when the window/orientation changes
    // while a raid (or the title drift) is running.
    if (camera && world) camera.clampTo(world, W, H);
    if (titleCam && titleWorld) titleCam.clampTo(titleWorld, W, H);
  }

  // ---------------------------------------------------------------- flow
  function goHome() {
    RS.Audio.click();
    RS.Audio.ambientStop();
    RS.Pause.close();
    RS.LootUI.close();
    if (RS.Settings) RS.Settings.close();
    if (RS.Discovery) RS.Discovery.closeMap();
    if (RS.Front) RS.Front.close();
    if (input) input.reset();
    RS.Render.resetParticles();
    RS.Home.show();
    setScreen('base');
  }

  function goTitle() {
    RS.Audio.click();
    RS.Audio.ambientStop();
    RS.Pause.close();
    RS.Home.hide();
    RS.LootUI.close();
    if (RS.Settings) RS.Settings.close();
    if (RS.Discovery) RS.Discovery.closeMap();
    if (RS.Front) RS.Front.close();
    if (input) input.reset();
    RS.Render.resetParticles();
    setScreen('title');
    RS.UI.updateTitleCareer();
  }

  // Resolve the current overworld at the event, including after region travel.
  function questRegion(expectedState) {
    if (state.screen !== 'raid' || state.insideDungeon || world !== overworld ||
        world.isDungeon || world.region !== raid.region || !player.alive ||
        raid.state !== expectedState || (expectedState === 'active' && raid.outcome)) return null;
    return world.region?.id;
  }

  // Nearest walkable spot to (x, y) found by scanning outward in rings.
  // A candidate must be clear at radius `r` and have breathing room (not a
  // one-cell crack), so the player can always walk away from it.
  function findClearSpawn(world, x, y, r) {
    function open(px, py) {
      if (world.isBlocked(px, py, r)) return false;
      let free = 0;
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4;
        if (!world.isBlocked(px + Math.cos(a) * 30, py + Math.sin(a) * 30, 15)) free++;
      }
      return free >= 3;
    }
    for (let ring = 24; ring <= 960; ring += 24) {
      const steps = Math.max(12, Math.round(ring / 12));
      for (let k = 0; k < steps; k++) {
        const a = (k / steps) * Math.PI * 2;
        const px = x + Math.cos(a) * ring, py = y + Math.sin(a) * ring;
        if (open(px, py)) return { x: px, y: py };
      }
    }
    for (let ring = 24; ring <= 960; ring += 24) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const px = x + Math.cos(a) * ring, py = y + Math.sin(a) * ring;
        if (!world.isBlocked(px, py, 15)) return { x: px, y: py };
      }
    }
    return { x: x, y: y };
  }

  function deploy(opts) {
    if (state.screen === 'raid') return false;
    const requested = opts && opts.region || 'isle';
    if (RS.ContinentRuntime) {
      const entry=RS.ContinentRuntime.gate(requested);
      if(!entry.ok) { if(RS.UI && RS.UI.showHint) RS.UI.showHint(entry.reason,4);return false; }
    }
    RS.Audio.unlock();
    RS.Audio.click();
    let plan = RS.Save.prepareDeploy();
    if (!plan && !(opts && opts.strict)) {
      // Programmatic / quick Redeploy with a lost or empty loadout: prefer a
      // spare weapon from the stash, otherwise issue the free fallback kit.
      if (RS.Save.hasAnyWeapon()) {
        const lo = RS.Save.autoEquip();
        if (lo.weapon) plan = RS.Save.prepareDeploy();
      } else if (RS.Save.claimEmergencyIssue()) {
        plan = RS.Save.prepareDeploy();
      }
    }
    if (!plan) { goHome(); return false; }
    RS.Audio.deploy();
    const region = RS.Regions ? RS.Regions.get((opts && opts.region) || 'isle') : null;
    const modifier = RS.Modifiers ? RS.Modifiers.get((opts && opts.modifier) || 'standard') : null;
    if (RS.Skills) {
      RS.Skills.setRaidXpMul(region && region.xpMul ? region.xpMul : 1);
      RS.Skills.startSession();
    }
    state.enduranceDist = 0;
    dungeonSession = null;
    dungeonSessions = {};
    regionSessions = new Map();travelBusy=false;
    state.insideDungeon = false;
    state.dungeonId = null;
    state.dungeonName = null;
    state.roomId = null;
    api.insideDungeon = false;
    api.dungeon = null;

    const seed = (opts && opts.seed != null)
      ? (((opts.seed >>> 0) || 1))
      : (((Math.random() * 0xffffffff) >>> 0) || 1);
    // Drop-in spawn: the chosen RS.SPAWN_POINTS entry (edge or hot-zone drop)
    // or the default Haven/RS.SPAWN. `world.spawn` is what the player starts at.
    let worldOpts = null;
    if (region && region.continentProfile) {
      worldOpts = {spawn:region.spawn};
    } else if (opts && opts.spawn && typeof opts.spawn.x === 'number' && typeof opts.spawn.y === 'number') {
      worldOpts = { spawn: opts.spawn };
    } else if (RS.SpawnPoints) {
      worldOpts = { spawn: RS.SpawnPoints.resolve(opts && opts.spawnId, region) };
    }
    world = RS.World.generate(seed, region, modifier, worldOpts || undefined);
    overworld = world;
    if(RS.ContinentTravel)RS.ContinentTravel.createGates(world,findClearSpawn);
    RS.ContinentCampaigns?.gate(world,findClearSpawn);
    if (RS.Scene3D && RS.Scene3D.setWorld) RS.Scene3D.setWorld(world);
    // Never drop the player (or the Haven Teleport tab, which lands on
    // world.spawn) inside a solid prop: if the chosen drop point is blocked,
    // ring-search outward for the nearest clear, open standing spot.
    // Checked after Scene3D.setWorld because the 3D hub props (e.g. the
    // fountain placed at the Mirebog Watchpost centre, which is the
    // ws_reliquary drop point) only register their colliders there.
    if (world && world.spawn && world.isBlocked && world.isBlocked(world.spawn.x, world.spawn.y, 22)) {
      const safe = findClearSpawn(world, world.spawn.x, world.spawn.y, 22);
      world.spawn.x = safe.x;
      world.spawn.y = safe.y;
    }
    player = new RS.Player(world.spawn.x, world.spawn.y, {
      weapon: plan.weaponDef,
      armor: plan.armorDef,
      gearDefs: plan.gearDefs,
      ammoCount: plan.ammoCount,
    });
    // Raid camera opens at the widest zoom-out (0.35) as the fresh default
    // (owner #361 .35 selection); wheel/pinch zoom in toward the closest 0.7.
    // Title camera (titleCam below) keeps its own framing at userZoom 1.
    camera = new RS.Camera({ defaultZoom: 0.35 });
    camera.snap(player.x, player.y);
    camera.clampTo(world, W, H);
    raid = new RS.Raid(region, modifier);
    raid.departureRegion=region;
    combat = new RS.Combat(world, player, raid, camera, seed);
    lootSys = new RS.LootSystem(world, player, raid, camera, {
      weaponId: plan.weaponId,
      armorId: plan.armorId,
      gearIds: plan.gearIds,
      ammoCount: plan.ammoCount,
      meds: plan.meds,
      atRisk: plan.atRisk,
    });
    lootSys.onNoise = function (x, y, radius) {
      return combat && combat.makeGatherNoise ? combat.makeGatherNoise(x, y, radius) : 0;
    };
    // Chosen raid contract: one of the three offered today (falls back to the
    // lead offered contract for programmatic / Redeploy starts).
    const offeredContracts = (RS.Contracts && RS.Contracts.offered) ? RS.Contracts.offered() : [];
    let contract = null;
    if (opts && opts.contractId) {
      for (let ci = 0; ci < offeredContracts.length; ci++) {
        if (offeredContracts[ci].id === opts.contractId) { contract = offeredContracts[ci]; break; }
      }
    }
    if (!contract) contract = offeredContracts[0] || null;
    raid.contract = contract;
    raid.contractTracker = (RS.Contracts && RS.Contracts.createTracker && contract)
      ? RS.Contracts.createTracker(contract, region ? region.id : 'isle')
      : null;
    lootSys.contractTracker = raid.contractTracker;
    state.passId = null;
    state.lairId = null;
    state.lastPassAnnouncedId = null;
    state.lastPassAnnounceT = -10;
    state.lastLairAnnouncedId = null;
    state.lastLairAnnounceT = -10;
    if (raid.initExpedition) raid.initExpedition(world, combat, lootSys, seed);
    RS.ContinentCampaigns?.restore(raid); RS.ContinentCampaigns?.syncHud(raid,world);
    api.world = world; api.combat = combat; api.lootSys = lootSys; api.player = player; api.raid = raid;
    if (RS.LootVis && RS.LootVis.resetRaid) RS.LootVis.resetRaid();
    if (RS.Discovery) {
      RS.Discovery.onAward = function (entry) {
        if (raid && raid.onPlaceDiscovered) raid.onPlaceDiscovered(entry, player);
      };
    }
    lootSys.onContainerLooted = function (c) {
      if (raid && raid.onContainerLooted) raid.onContainerLooted(c, player);
    };
    lootSys.onActivateCursedShrine = function (c) {
      if (raid && raid.activateCursedShrine) raid.activateCursedShrine(c, world, combat, lootSys, player);
    };
    combat.onKill = function (enemy) {
      // 31unassisted-rival-credit: unassisted NPC kills (rival-only) never
      // count as personal combat/raid kills; world feedback stays.
      if (!enemy || !enemy._unassistedNpcKill) {
        raid.kills += 1;
        player.kills += 1;
        if (RS.Juice && RS.Juice.onKill) RS.Juice.onKill(enemy, { player: player, camera: camera, world: world, raid: raid, lootSys: lootSys });
      }
    };
    combat.onEnemyDeath = function (enemy) {
      // Loot always drops once; world/raid clearing stays. Personal contract,
      // quest and Slayer credit is suppressed for unassisted NPC kills.
      lootSys.onEnemyDeath(enemy);
      const _personalKill = !enemy || !enemy._unassistedNpcKill;
      if (_personalKill && raid.contractTracker && raid.contractTracker.onEnemyDeath) raid.contractTracker.onEnemyDeath(enemy);
      if (raid && raid.onEnemyDeath) raid.onEnemyDeath(enemy, world, combat, lootSys, player);
      if (_personalKill && RS.Quests && RS.Quests.onEnemyDeath) RS.Quests.onEnemyDeath(enemy,
        enemy?.alive === false && enemy.regionId === world.region?.id && combat.enemies.includes(enemy) ? questRegion('active') : null);
      if (_personalKill && RS.Slayer && RS.Slayer.onEnemyDeath) RS.Slayer.onEnemyDeath(enemy);
      if(RS.ContinentCampaigns?.onDeath(raid,enemy,world,combat)){RS.ContinentCampaigns.syncHud(raid,world);RS.UI.showHint(RS.ContinentCampaigns.describe(raid),5);}
    };
    combat.onBreakable = function (c, ix, iy, ang) {
      lootSys.breakContainer(c, ix, iy, ang);
    };
    combat.onAttack = function () {
      if (RS.Onboarding) RS.Onboarding.markStep('attack');
    };
    lootSys.onLoot = function () {
      if (RS.Onboarding) RS.Onboarding.markStep('loot');
    };
    lootSys.onEnterDungeon = function (con) { if(con && con.continentTravel)travelRegion(con); else if(con?.continentCampaign){if(state.screen!=='raid'||state.insideDungeon)return;const r=RS.ContinentCampaigns.begin(raid,world,player,con);RS.UI.showHint(r.reason,5);if(r.ok)RS.ContinentCampaigns.syncHud(raid,world);} else enterDungeon(con); };
    lootSys.onExitDungeon = function (con) { exitDungeon(con); };
    lootSys.onDescendDungeon = function (con) { changeDungeonFloor(1); };
    lootSys.onAscendDungeon = function (con) { changeDungeonFloor(-1); };
    lootSys.onHiddenExitDungeon = function (con) { useHiddenExit(con); };
    lootSys.onEnterSecretDungeon = function (con) { enterSecretDungeon(con); };
    lootSys.onExitSecretDungeon = exitSecretDungeon;
    // 34adv #18: the risk lane's Rootbound Spring returns straight through the
    // vault exchange — same native swap back to the parent floor's Root Door.
    lootSys.onBranchShortcut = exitSecretDungeon;
    combat.onPlayerHit = function (dmg, sx, sy) {
      // small extra feedback is handled inside the combat module
    };

    state.lastBeep = 0;
    state.zonesWereInside = raid.zones.map(function () { return false; });
    state.zonesWereOpen = raid.zones.map(function (z) { return z.open !== false; });
    RS.Pause.close();
    if (RS.Settings) RS.Settings.close();
    if (RS.Discovery) RS.Discovery.closeMap();
    if (RS.Front) RS.Front.close();
    input.reset();
    RS.Render.resetParticles();
    RS.Home.hide();

    api.world = world;
    api.spawnPoint = world.spawn;
    api.spawnId = world.spawnId;
    api.spawnRisk = world.spawnRisk;
    api.player = player;
    api.camera = camera;
    api.raid = raid;
    api.combat = combat;
    api.loot = lootSys;
    api.lootSys = lootSys;
    api.inventory = lootSys.inv;
    api.seed = seed;
    api.contract = contract;
    api.contractTracker = raid.contractTracker;

    if (raid.contractTracker) {
      raid.contractTracker.update(0, { world: world, player: player, combat: combat, lootSys: lootSys });
    }
    RS.UI.resetCache();
    setScreen('raid');
    // 32story — immutable quest-step snapshot at successful legitimate spawn;
    // finishRaid diffs this against the final durable Save for the debrief.
    raid.storySpawnQuests = (RS.Save && RS.Save.getQuests)
      ? JSON.parse(JSON.stringify(RS.Save.getQuests()))
      : null;
    // 35extraction — detached ephemeral snapshot of installed regions whose
    // native gate is blocked at this legitimate spawn. Drives the result
    // screen's next-realm expedition plan: a region qualifies only if it was
    // blocked here and the gate is legal by the durable commit. Ephemeral:
    // never written to the Save, and never taken on a refused start.
    raid.newRealmBlockedAtStart = (function () {
      const blocked = [];
      if (RS.Regions && Array.isArray(RS.Regions.list) && RS.ContinentRuntime && RS.ContinentRuntime.getProfile) {
        for (let i = 0; i < RS.Regions.list.length; i++) {
          const r = RS.Regions.list[i];
          if (!r || typeof r.id !== 'string') continue;
          if (!RS.ContinentRuntime.getProfile(r.id)) continue; // installed regions only
          const g = RS.ContinentRuntime.gate(r.id);
          if (!g || g.ok !== true) blocked.push(r.id);
        }
      }
      return blocked;
    })();
    RS.UI.updateLayout(W, H, input.isTouchUI());
    RS.UI.updateHud(raid, player, world, camera, W, H, state.time, combat, lootSys, nearbyService());
    const spawnBiome = world.biomeAt ? world.biomeAt(player.x, player.y) : null;
    state.biomeId = spawnBiome ? spawnBiome.id : null;
    state.lastBiomeAnnouncedId = state.biomeId;
    state.lastBiomeAnnounceT = state.time;
    state.dangerTier = RS.DangerZones && RS.DangerZones.tierNameAt
      ? RS.DangerZones.tierNameAt(player.x, player.y, world.dangerZones)
      : null;
    state.lastDangerAnnounced = state.dangerTier;
    state.lastDangerAnnounceT = state.time;
    state.townId = null;
    state.lastTownAnnouncedId = null;
    state.lastTownAnnounceT = state.time;
    const controlsHint = input.isTouchUI()
      ? 'Cast spells · tap foes with Attack · smash barrels & crates · unlock chests with keys · extract'
      : 'WASD move · Click to cast/swing · 1-4 abilities · P prayer · Shift sprint · E interact · smash barrels & crates · H heal · I pack';
    // First-raid guided tutorial: returns a guide card for the first unfinished
    // step, or null once the tutorial is complete (then the plain controls hint
    // takes over). Never repeats after extraction completes it.
    const guideEntry = RS.Onboarding ? RS.Onboarding.begin(input.isTouchUI(), player) : null;
    const spawnDiscover = (RS.Discovery && spawnBiome) ? RS.Discovery.discoverBiome(world, spawnBiome) : null;
    if (spawnBiome && RS.UI.showRegionBanner) {
      if (guideEntry) RS.UI.showRegionBanner(spawnBiome, null, 0, spawnDiscover, guideEntry);
      else RS.UI.showRegionBanner(spawnBiome, controlsHint, 7, spawnDiscover);
    } else if (guideEntry) {
      RS.UI.showGuideEntry(guideEntry);
    } else {
      RS.UI.showHint(controlsHint, 7);
    }
    if (spawnDiscover) {
      RS.Render.burstEmbers(player.x, player.y - 12, 10);
      RS.Audio.discover();
    }
    if (RS.Juice && RS.Juice.reset) RS.Juice.reset();
    if (RS.WorldLife && RS.WorldLife.startRaid) {
      (RS.WorldLife.beginRegionRaid || RS.WorldLife.startRaid)({ world: world, player: player, combat: combat, lootSys: lootSys, raid: raid, seed: seed });
    }
    if (RS.Wilderness && RS.Wilderness.startRaid) {
      (RS.Wilderness.beginRegionRaid || RS.Wilderness.startRaid)({ world: world, player: player, combat: combat, lootSys: lootSys, raid: raid, seed: seed });
    }
    if (RS.Bosses && RS.Bosses.startRaid) {
      RS.Bosses.startRaid({ world: world, player: player, combat: combat, lootSys: lootSys, raid: raid, seed: seed });
    }
    if (RS.Raiders && RS.Raiders.startRaid) {
      (RS.Raiders.beginRegionRaid || RS.Raiders.startRaid)({ world: world, player: player, combat: combat, lootSys: lootSys, raid: raid, seed: seed });
    }
    if (RS.Followers && RS.Followers.startRaid) {
      RS.Followers.startRaid({ world: world, player: player, combat: combat, lootSys: lootSys, raid: raid });
    }
    if (RS.Mounts && RS.Mounts.startRaid) {
      (RS.Mounts.beginRegionRaid || RS.Mounts.startRaid)({ world: world, player: player, raid: raid });
    }
    if (RS.Collection && RS.Collection.startRaid) {
      RS.Collection.startRaid({ world: world, player: player, combat: combat, lootSys: lootSys, raid: raid });
    }
    if (RS.Gravestone && RS.Gravestone.startRaid) {
      (RS.Gravestone.beginRegionRaid || RS.Gravestone.startRaid)({ world: world, player: player, combat: combat, lootSys: lootSys, raid: raid });
    }
    if (RS.RaidEvents && RS.RaidEvents.startRaid) {
      RS.RaidEvents.startRaid({ world: world, player: player, combat: combat, lootSys: lootSys, raid: raid, seed: seed });
    }
    RS.Audio.ambientStart();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    return true;
  }

  // Authored region graph travel. Region caches are session-only: retained
  // mutable world, enemy and container identities prevent respawn farming.
  function travelRegion(portal) {
    if(travelBusy || !world || !player || !raid || !combat || !lootSys ||
       state.screen!=='raid'||state.insideDungeon||raid.state!=='active') return false;
    const service=RS.ContinentTravel;
    const check=service && service.validate(world,player,portal);
    if(!check || !check.ok){RS.UI.showHint(check?.reason||'Travel unavailable.',4);return false;}
    if(lootSys.search || RS.LootUI.isOpen() || RS.Wilderness?.isSkulled() ||
       RS.WorldLife?.isTeleporting() || RS.WorldLife?.getActiveEvent() || RS.Mounts?.isChanneling() ||
       RS.RaidEvents?.getDrops()?.length ||
       combat.enemies.some(e=>e.alive&&e.state==='combat'&&Math.hypot(e.x-player.x,e.y-player.y)<420)){
      RS.UI.showHint('Finish the current encounter or channel before travelling.',4);return false;
    }
    const dest=portal.destination,sourceId=service.id(world);
    if(sourceId===dest||!RS.Regions.has(dest)||(!regionSessions.has(dest)&&regionSessions.size>=RS.ContinentData.regionIds().length))return false;
    travelBusy=true;
    const source={
      world,overworld,regionSessions:new Map(regionSessions),
      combat:{world:combat.world,enemies:combat.enemies,camps:combat.camps,rng:combat.rng,campRng:combat.campRng,
        target:combat.target,hover:combat.hover,targetT:combat.targetT},
      raid:{region:raid.region,zones:raid.zones,objectives:raid.objectives,encounters:raid.encounters,pinnedObjectiveId:raid.pinnedObjectiveId,
        _encRng:raid._encRng,activeZone:raid.activeZone,zone:raid.zone,_px:raid._px,_py:raid._py},
      player:{x:player.x,y:player.y,vx:player.vx,vy:player.vy},
      tracking:{zonesWereInside:state.zonesWereInside,zonesWereOpen:state.zonesWereOpen,lastBeep:state.lastBeep,passId:state.passId,lairId:state.lairId,enduranceDist:state.enduranceDist},
    };
    const swapped=[];
    let committed=false;
    try{
      const nextRegion=RS.Regions.get(dest);
      let next=regionSessions.get(dest);
      if(!next){
        // Generate each kingdom once, using a stable different seed. Cache the
        // world and enemies, not a new Player, Raid, Save deployment or pack.
        const seed=service.seedFor(api.seed,dest);
        const nextWorld=RS.World.generate(seed,nextRegion,raid.modifier,{spawn:nextRegion.spawn});
        service.createGates(nextWorld,findClearSpawn);
        RS.ContinentCampaigns?.gate(nextWorld,findClearSpawn);
        const stagingCombat=new RS.Combat(nextWorld,player,raid,camera,seed);
        // #9 stage this region's genuine local encounter/objective ledger once
        // from its stable per-region seed. Chests land on the destination world
        // itself, and cached reentry restores the exact same actors, packs,
        // timers and objective identities.
        const stagingLoot={containers:nextWorld.containers||(nextWorld.containers=[])};
        const local=raid.initRegionalExpedition
          ?raid.initRegionalExpedition(nextWorld,stagingCombat,stagingLoot,seed,dest)
          :{objectives:[],encounters:[],pinnedObjectiveId:null,_encRng:raid._encRng};
        const zones=new RS.Raid(nextRegion,raid.modifier).zones;
        next={world:nextWorld,enemies:stagingCombat.enemies,camps:stagingCombat.camps,rng:stagingCombat.rng,
          campRng:stagingCombat.campRng,zones,objectives:local.objectives,encounters:local.encounters,
          pinnedObjectiveId:local.pinnedObjectiveId,encRng:local._encRng};
      }
      const nextGate=next.world.containers.find(c=>c.continentTravel&&c.destination===sourceId&&c.routeId===portal.routeId);
      if(!nextGate)throw new Error('Return gate unavailable');
      const arrival=service.arrival(next.world,nextGate,findClearSpawn,W,H,camera.zoomFor(W,H),camera.userZoom);
      if(!arrival||next.world.isBlocked(arrival.x,arrival.y,22))throw new Error('Destination landing blocked');
      // Persist the still-attached source fog before any destination HUD attach;
      // otherwise a fast crossing and extraction can lose recent discoveries.
      RS.UI.flushFog?.();
      // All preflight work completed. Scene can reject a load while the old
      // active simulation still exists, without consuming inventory or time.
      if(RS.Scene3D?.setWorld) {
        try{RS.Scene3D.setWorld(next.world);}
        catch(e){RS.Scene3D.setWorld(world);throw e;}
      }
      committed=true;
      regionSessions.set(sourceId,{world,enemies:combat.enemies,camps:combat.camps,rng:combat.rng,
        campRng:combat.campRng,zones:raid.zones,objectives:raid.objectives,encounters:raid.encounters,
        pinnedObjectiveId:raid.pinnedObjectiveId,encRng:raid._encRng});
      regionSessions.set(dest,next);
      world=overworld=next.world;api.world=world;
      combat.world=world;combat.enemies=next.enemies;combat.camps=next.camps;combat.rng=next.rng;combat.campRng=next.campRng;
      combat.target=null;combat.hover=null;combat.targetT=0;
      lootSys.setWorld(world);
      raid.region=nextRegion;raid.zones=next.zones;raid.objectives=next.objectives;raid.encounters=next.encounters;
      raid.pinnedObjectiveId=next.pinnedObjectiveId;raid._encRng=next.encRng;
      raid.activeZone=null;raid.zone=null;
      for(const z of raid.zones){z.progress=0;z.inside=false;z._wasInside=false;z.open=z.openAt<=raid.elapsed;}
      player.x=arrival.x;player.y=arrival.y;player.vx=0;player.vy=0;
      raid._px=player.x;raid._py=player.y;state.enduranceDist=raid.distance;
      state.zonesWereInside=raid.zones.map(()=>false);state.zonesWereOpen=raid.zones.map(z=>z.open);
      state.lastBeep=0;state.passId=null;state.lairId=null;
      camera.snap(player.x,player.y);camera.clampTo(world,W,H);resetInputKeepKeys();
      const ctx={world,player,combat,lootSys,raid,seed:api.seed};
      for(const m of ['WorldLife','Wilderness','Raiders','Mounts','RaidEvents','Gravestone'])
        if(RS[m]?.regionSwap){swapped.push(m);RS[m].regionSwap(ctx);}
      if(RS.Followers?.onWorldSwap)RS.Followers.onWorldSwap(world,player);
      if(RS.Bosses?.onWorldChange)RS.Bosses.onWorldChange(ctx);
      syncOverworldTracking();
      for(const shot of combat.projectiles)shot.active=false;
      for(const splat of combat.splatPool)splat.active=false;
      if(combat.fx)combat.fx.length=0;
      // A cosmetic HUD refresh cannot invalidate an otherwise complete crossing.
      try{RS.Discovery?.closeMap();RS.Render.resetParticles();RS.UI.resetCache();
        RS.UI.showRegionBanner(world.biomeAt(player.x,player.y),nextRegion.name+' · Trail crossing',5,null);
        RS.UI.updateHud(raid,player,world,camera,W,H,state.time,combat,lootSys);
      }catch(e){console.error('Trail HUD refresh failed',e);}
      // A committed crossing must credit the actual destination biome diary
      // visit here: syncOverworldTracking (shared with rollback and dungeon
      // sync) presets state.biomeId, so the per-frame biome entry block never
      // sees the arrival biome. onVisitBiome is idempotent, and a diary write
      // failure must never invalidate the completed swap.
      try{
        const arriveBiome=world.biomeAt?world.biomeAt(player.x,player.y):null;
        if(RS.Collection&&RS.Collection.onVisitBiome&&arriveBiome&&arriveBiome.id)
          RS.Collection.onVisitBiome(arriveBiome.id);
      }catch(err){console.error('Destination diary visit failed',err);}
      RS.AdventureDirector?.sync?.(0, ctx);
      return true;
    }catch(e){
      if(committed){
        world=source.world;overworld=source.overworld;api.world=world;regionSessions=source.regionSessions;
        Object.assign(combat,source.combat);Object.assign(raid,source.raid);Object.assign(player,source.player);Object.assign(state,source.tracking);
        lootSys.setWorld(world);const ctx={world,player,combat,lootSys,raid,seed:api.seed};
        for(const m of swapped.reverse())try{RS[m]?.regionSwap(ctx);}catch(err){console.error(m,'regional rollback',err);}
        try{
          if(RS.Scene3D?.setWorld)RS.Scene3D.setWorld(world);
          if(RS.Followers?.onWorldSwap)RS.Followers.onWorldSwap(world,player);
          if(RS.Bosses?.onWorldChange)RS.Bosses.onWorldChange(ctx);
          camera.snap(player.x,player.y);camera.clampTo(world,W,H);syncOverworldTracking();RS.UI.resetCache();
        }catch(err){console.error('Trail presentation rollback',err);}
      }
      console.error('Continent crossing failed',e);RS.UI.showHint('Unable to cross the trail. Try again.',4);return false;
    }
    finally{travelBusy=false;}
  }

  // -------------------------------------------------------------- dungeons
  // Keep held movement keys across the world swap so a player walking into a
  // cave mouth while holding W keeps walking inside.
  function resetInputKeepKeys() {
    if (!input) return;
    const held = input.keys ? Array.from(input.keys) : [];
    input.reset();
    for (let i = 0; i < held.length; i++) input.keys.add(held[i]);
  }

  function syncOverworldTracking() {
    const b = overworld.biomeAt ? overworld.biomeAt(player.x, player.y) : null;
    state.biomeId = b ? b.id : null;
    state.lastBiomeAnnouncedId = state.biomeId;
    state.lastBiomeAnnounceT = state.time;
    const dtier = RS.DangerZones && RS.DangerZones.tierNameAt
      ? RS.DangerZones.tierNameAt(player.x, player.y, overworld.dangerZones)
      : null;
    state.dangerTier = dtier;
    state.lastDangerAnnounced = dtier;
    state.lastDangerAnnounceT = state.time;
    state.townId = null;
    state.lastTownAnnouncedId = null;
    state.lastTownAnnounceT = state.time;
    RS.ContinentCampaigns?.syncHud(raid,world);
  }

  // Read-only presentation authority for keyed raid portals: true only when the
  // exact current overworld portal's private dungeon session has already paid
  // its unlock. Never inferred from carried key counts, and stale/foreign
  // descriptors from other worlds never match. The actual key debit policy and
  // session mutations stay solely inside enterDungeon.
  function isRaidDungeonUnlocked(con) {
    if (!con || !overworld || !RS.Dungeons) return false;
    const list = overworld.containers || [];
    if (list.indexOf(con) < 0) return false;
    if (!con.portal || !con.dungeonId) return false;
    const def = RS.Dungeons.get(con.dungeonId, overworld);
    if (!def || !def.raidKey) return false;
    const root = dungeonSessions[def.id];
    return !!(root && root.unlocked === true);
  }

  function syncDungeonWorld() {
    const ctx = { world, player, combat, lootSys, raid };
    RS.Bosses?.onWorldChange?.(ctx);
    RS.AdventureDirector?.sync?.(0, ctx);
  }

  // Step through a cave / crypt / mine entrance portal into its interior
  // dungeon. Each dungeon keeps one session per raid so cleared chests and
  // slain foes persist if the raider leaves and returns.
  function enterDungeon(con) {
    if (!con || !overworld || !player || !combat || !raid || !lootSys) return false;
    if (state.screen !== 'raid' || raid.state !== 'active') return false;
    if (state.insideDungeon) return false;
    if(overworld.continentProfile && !(overworld.containers||[]).includes(con))return false;
    const def = RS.Dungeons ? RS.Dungeons.get(con.dungeonId,overworld) : null;
    if (!def) return false;
    let root = dungeonSessions[def.id];
    if (!root) {
      root = {
        id: def.id, def: def, unlocked: !def.raidKey,
        floors: {}, currentFloor: 1,
        baseSeed: ((overworld.seed ^ 0x7f3a11c5) >>> 0) || 1,
      };
    }
    let slot = -1;
    let refundKey = null;
    let keyName;
    if (def.raidKey && !root.unlocked) {
      const keyDef = RS.ITEMS && RS.ITEMS[def.raidKey];
      keyName = keyDef ? keyDef.name : def.raidKey;
      const haveKey = lootSys && lootSys.inv ? lootSys.inv.countOf(def.raidKey) : 0;
      if (haveKey <= 0) {
        RS.Audio.deny();
        RS.Render.spawnFloat('LOCKED — NEEDS ' + keyName.toUpperCase(), player.x, player.y - 54, '#ff7b8a', 14);
        RS.UI.showHint(def.name + ' requires a ' + keyName + ' (drop from deep dungeon bosses or craft at Camp).', 5);
        return false;
      }
      // Find the carried stack, then prebuild the actual floor BEFORE the final
      // debit so a refused/throwing construction never spends the key, unlocks
      // the session or transitions.
      const pack = (lootSys.inv && lootSys.inv.items) || [];
      for (let i = 0; i < pack.length; i++) {
        if (pack[i] && pack[i].id === def.raidKey) { slot = i; break; }
      }
      if (slot < 0) {
        RS.Audio.deny();
        return false;
      }
      const stack = pack[slot];
      const count = stack.count;
      refundKey = function () {
        stack.count = count;
        if (pack[slot] !== stack) pack.splice(slot, 0, stack);
      };
    }
    // Keep a newly built floor private until every world switch succeeds.
    let session = root.floors[1];
    if (!session) {
      try {
        const dWorld = RS.Dungeons.createWorld(def, overworld, root.baseSeed, 1);
        if (!dWorld || !dWorld.spawn) return false;
        session = {
          id: def.id, def: def, floorIndex: 1, root: root, world: dWorld,
          enemies: [], camps: [], spawned: false,
          zone: dWorld.zone, tier: dWorld.tier,
          rng: U.mulberry32(((dWorld.seed ^ 0x51ed270b) >>> 0) || 1),
        };
      } catch (err) { return false; }
    }
    // Native swaps replace references and clear live effects in place. Normal
    // dungeon exit would also discard the old target and projectile activity.
    function capture(obj, fields) {
      const values = {};
      for (const field of fields) values[field] = obj[field];
      return values;
    }
    const hadOuter = Object.prototype.hasOwnProperty.call(combat, '_outer');
    const oldCombat = capture(combat, ['world', 'enemies', 'camps', '_outer', 'target', 'hover', 'targetT']);
    const effects = combat.fx && combat.fx.slice();
    const active = (combat.projectiles || []).concat(combat.splatPool || []).filter(e => e.active);
    const oldLoot = capture(lootSys, ['world', 'containers', 'nodes', 'near', 'search']);
    const searchT = oldLoot.search && oldLoot.search.c.searchT;
    const packWorld = lootSys.inv.world;
    const oldPlayer = capture(player, ['x', 'y', 'vx', 'vy', 'angle', 'targetAngle']);
    const oldCamera = capture(camera, ['x', 'y', 'shakeX', 'shakeY', 'kickX', 'kickY', 'trauma']);
    const follower = RS.Followers?.getActive?.();
    const oldFollower = follower && capture(follower, ['x', 'y', 'vx', 'vy', 'guardX', 'guardY', 'target', 'assistTarget']);
    const scene = RS.Scene3D;

    if (refundKey) {
      // Debit through the existing checked pack helper and verify the carried
      // count actually dropped by exactly 1 (guards a silent true no-op).
      const before = lootSys.inv.countOf(def.raidKey);
      let spent = false;
      try { spent = lootSys._consumeFrom('pack', slot, def.raidKey) === true; } catch (e) { spent = false; }
      const after = lootSys.inv.countOf(def.raidKey);
      if (!spent || before - after !== 1) {
        refundKey();
        RS.Audio.deny();
        RS.Render.spawnFloat('LOCKED — NEEDS ' + keyName.toUpperCase(), player.x, player.y - 54, '#ff7b8a', 14);
        return false;
      }
    }

    let sceneAttempted = false;
    try {
      world = session.world;
      api.world = world;
      if (combat.enterDungeonWorld(session, overworld) === false) throw new Error('Combat refused entry');
      if (lootSys.setWorld(world) === false) throw new Error('Loot refused entry');
      if (scene && scene.setWorld) {
        sceneAttempted = true;
        if (scene.setWorld(world) === false) throw new Error('Scene refused entry');
      }

      // Arrive at the hall's south end, facing north toward the doorway.
      player.x = session.world.spawn.x;
      player.y = session.world.spawn.y;
      player.vx = 0; player.vy = 0;
      player.angle = -Math.PI / 2;
      player.targetAngle = -Math.PI / 2;
      resetCameraFacing(player.x, player.y, player.angle);
      camera.clampTo(world, W, H);
      if (RS.Followers && RS.Followers.onWorldSwap) RS.Followers.onWorldSwap(world, player);
    } catch (err) {
      world = overworld;
      api.world = world;
      Object.assign(combat, oldCombat);
      if (!hadOuter) delete combat._outer;
      if (effects) combat.fx.splice(0, combat.fx.length, ...effects);
      for (const effect of active) effect.active = true;
      Object.assign(lootSys, oldLoot);
      lootSys.inv.world = packWorld;
      if (oldLoot.search) oldLoot.search.c.searchT = searchT;
      Object.assign(player, oldPlayer);
      Object.assign(camera, oldCamera);
      if (follower) Object.assign(follower, oldFollower);
      if (refundKey) refundKey();
      // A renderer may have cleared its old scene before rejecting the load.
      if (sceneAttempted) {
        try { scene.setWorld(world); } catch (restoreError) { console.warn('Scene restore failed', restoreError); }
      }
      return false;
    }

    dungeonSessions[def.id] = root;
    root.floors[1] = session;
    root.currentFloor = 1;
    root.unlocked = true;
    dungeonSession = session;
    resetInputKeepKeys();

    // Overworld extraction portals are out of reach indoors: clear any
    // progress that was charging on the way in and keep the travel anchor
    // at the entry point so the teleport adds no distance.
    raid._px = player.x;
    raid._py = player.y;
    state.enduranceDist = raid.distance;
    for (let i = 0; i < raid.zones.length; i++) {
      const z = raid.zones[i];
      z.progress = 0;
      z.inside = false;
      z._wasInside = false;
    }
    raid.activeZone = null;
    state.zonesWereInside = raid.zones.map(function () { return false; });
    state.lastBeep = 0;

    // Indoor biome/danger announcements are suppressed until we're back out.
    state.dangerTier = null;
    state.lastDangerAnnounced = null;
    state.lastDangerAnnounceT = -99;
    state.biomeId = null;
    state.lastBiomeAnnouncedId = null;
    state.lastBiomeAnnounceT = -99;

    state.insideDungeon = true;
    state.dungeonId = def.id;
    state.dungeonName = def.name;
    state.roomId = 'hall';
    api.insideDungeon = true;
    api.dungeon = def.id;

    const caveDisc = RS.Discovery ? RS.Discovery.markCave(overworld, def.id) : null;
    RS.Render.resetParticles();
    if (refundKey) RS.Render.spawnFloat('UNLOCKED WITH ' + keyName.toUpperCase(), player.x, player.y - 54, def.glow || '#ffcf40', 15);
    RS.Render.burstEmbers(player.x, player.y - 24, 14);
    RS.Render.spawnFloat(def.name.toUpperCase(), player.x, player.y - 70, def.glow || '#ffe066', 17);
    syncDungeonWorld();
    RS.Audio.dungeonEnter();
    RS.ContinentCampaigns?.syncHud(raid,world);
    const maxF = session.world.maxFloors || 1;
    const floorMsg = maxF > 1
      ? ('Entered ' + def.name + ' (Floor 1/' + maxF + ') — descend to Floor ' + maxF + ' for the boss & Hidden Exit, or return to Floor 1 to leave.')
      : ('Entered ' + def.name + ' — clear the guard hall, vault gallery and boss sanctum, watch the floor traps, then leave by the exit gate');
    RS.UI.showHint(floorMsg, 6);
    if (caveDisc && RS.UI.showDiscovery) {
      // Queued behind the dungeon-entry hint so the OSRS discovery banner
      // appears once the hint expires, with its Agility XP already banked.
      RS.UI.showDiscovery({ name: caveDisc.name, icon: caveDisc.icon, xp: caveDisc.xp, color: caveDisc.color }, 3.8, true);
      RS.Audio.discover();
    }
    RS.UI.resetCache();
    RS.UI.updateHud(raid, player, world, camera, W, H, state.time, combat, lootSys, nearbyService());
    return true;
  }

  // Step down or up between floors inside a multi-floor dungeon or tower.
  function changeDungeonFloor(delta) {
    if (!state.insideDungeon || !dungeonSession || !dungeonSession.root || !overworld || !player || !combat || !lootSys) return false;
    if (state.screen !== 'raid' || raid.state !== 'active') return false;
    const root = dungeonSession.root;
    const def = root.def;
    const maxF = Math.max(1, def.floors || 1);
    const nextF = Math.max(1, Math.min(maxF, (root.currentFloor || 1) + delta));
    if (nextF === root.currentFloor) return false;

    // Park current floor enemies calmly before switching floors.
    if (dungeonSession.enemies) {
      for (let i = 0; i < dungeonSession.enemies.length; i++) {
        const e = dungeonSession.enemies[i];
        if (e.alive && !e.removed && e.giveUpAndReturn) e.giveUpAndReturn();
      }
    }

    if (!root.floors[nextF]) {
      const dWorld = RS.Dungeons.createWorld(def, overworld, root.baseSeed, nextF);
      root.floors[nextF] = {
        id: def.id, def: def, floorIndex: nextF, root: root, world: dWorld,
        enemies: [], camps: [], spawned: false,
        zone: dWorld.zone, tier: dWorld.tier,
        rng: U.mulberry32(((dWorld.seed ^ 0x51ed270b) >>> 0) || 1),
      };
    }
    root.currentFloor = nextF;
    const nextSession = root.floors[nextF];
    dungeonSession = nextSession;

    world = nextSession.world;
    api.world = world;
    combat.enterDungeonWorld(nextSession, overworld);
    lootSys.setWorld(nextSession.world);
    if (RS.Scene3D && RS.Scene3D.setWorld) RS.Scene3D.setWorld(nextSession.world);

    // Descending lands at the south spawn facing north; ascending lands just south of the north stairs facing south.
    if (delta > 0) {
      player.x = world.spawn.x;
      player.y = world.spawn.y;
      player.angle = -Math.PI / 2;
      player.targetAngle = -Math.PI / 2;
      state.roomId = 'hall';
    } else {
      const sd = world.stairsDown || { x: 1200, y: 455 };
      player.x = sd.x;
      player.y = sd.y + 85;
      player.angle = Math.PI / 2;
      player.targetAngle = Math.PI / 2;
      state.roomId = 'sanctum';
    }
    player.vx = 0; player.vy = 0;
    if (RS.Followers && RS.Followers.onWorldSwap) RS.Followers.onWorldSwap(world, player);
    resetInputKeepKeys();
    raid._px = player.x;
    raid._py = player.y;
    resetCameraFacing(player.x, player.y, player.angle);
    camera.clampTo(world, W, H);

    RS.Render.resetParticles();
    RS.Render.burstEmbers(player.x, player.y - 24, 16);
    RS.ContinentCampaigns?.syncHud(raid,world);
    const label = def.short.toUpperCase() + ' — FLOOR ' + nextF + '/' + maxF;
    RS.Render.spawnFloat(label, player.x, player.y - 70, def.glow || '#ff9a5c', 17);
    syncDungeonWorld();
    if (delta > 0) RS.Audio.dungeonEnter(); else RS.Audio.dungeonExit();
    if (world.isBottomFloor) {
      RS.UI.showHint(def.name + ' Floor ' + nextF + '/' + maxF + ' (Bottom) — slay the Sanctum boss to unseal the Hidden Exit!', 5.5);
    } else {
      RS.UI.showHint(def.name + ' Floor ' + nextF + '/' + maxF + ' — tougher foes, richer chests. Extraction is only on Floor 1 or the bottom Hidden Exit.', 5);
    }
    RS.UI.resetCache();
    RS.UI.updateHud(raid, player, world, camera, W, H, state.time, combat, lootSys, nearbyService());
    return true;
  }

  // Extract straight out of the raid via the bottom floor's Hidden Exit once unsealed.
  function useHiddenExit(con) {
    if (!state.insideDungeon || !world || !raid || raid.state !== 'active') return false;
    if (con && con.sealed) {
      RS.Audio.deny();
      RS.Render.spawnFloat('SEALED — SLAY THE BOSS', player.x, player.y - 54, '#ff9a5c', 15);
      RS.UI.showHint('The Hidden Exit is sealed! Defeat the Sanctum boss to open it.', 4.5);
      return false;
    }
    RS.Render.burstEmbers(player.x, player.y - 24, 24);
    RS.Render.spawnFloat('EXTRACTED VIA HIDDEN EXIT!', player.x, player.y - 70, '#6dffb3', 18);
    raid.state = 'extracted';
    raid.outcome = 'extracted';
    raid.zone = { name: (world.name || 'Dungeon') + ' Hidden Exit' };
    finishRaid();
    return true;
  }

  // 34adv #17 — Rootbound rune mechanism: the opened Root Door steps into a
  // genuine secret vault world (RS.Dungeons.createSecretWorld). The vault is a
  // pure detour on the native floor-session machinery: no Save, inventory or
  // raid-clock writes anywhere on this path, and the Rootbound exit gate and
  // Hidden Exit keep behaving exactly as before.
  const SECRET_VAULT_SESSION_ID = 'verdant_secret_vault';

  function secretVaultRoot() {
    if (!dungeonSession || !dungeonSession.root) return null;
    const root = dungeonSession.root;
    const f1 = root.floors && root.floors[1];
    if (!f1 || !f1.world || f1.world.id !== 'verdant-dungeon' || f1.world.floorIndex !== 1) return null;
    return root;
  }

  // Nearest standable spot just outside a vault door (or beside the Root Door
  // on the parent floor), so nobody is ever dropped inside a collider.
  function landNearDoor(w, x, y) {
    const offs = [[0, 95], [0, -95], [95, 0], [-95, 0], [0, 150], [0, -150], [150, 0], [-150, 0]];
    for (let i = 0; i < offs.length; i++) {
      const px = x + offs[i][0], py = y + offs[i][1];
      if (!w.isBlocked(px, py, 16)) return { x: px, y: py };
    }
    return { x: x, y: y + 95 };
  }

  function enterSecretDungeon(con) {
    if (!state.insideDungeon || !overworld || !player || !combat || !lootSys || !raid || raid.state !== 'active') return false;
    const root = secretVaultRoot();
    if (!root || world !== root.floors[1].world || !world.runePuzzle?.solved ||
        con?.portalKind !== 'secret_enter' || con.locked || !world.containers.includes(con)) return false;
    let session = root.floors[SECRET_VAULT_SESSION_ID];
    if (!session || !session.world) {
      const sw = RS.Dungeons.createSecretWorld ? RS.Dungeons.createSecretWorld(root.floors[1].world, root.baseSeed) : null;
      if (!sw || !sw.spawn) return false;
      session = {
        id: SECRET_VAULT_SESSION_ID, def: sw.def, floorIndex: 1, root: root, world: sw,
        enemies: [], camps: [], spawned: false,
        zone: sw.zone, tier: sw.tier,
        rng: U.mulberry32(((sw.seed ^ 0x51ed270b) >>> 0) || 1),
      };
      root.floors[SECRET_VAULT_SESSION_ID] = session;
    }
    // Native swaps replace references and clear live effects in place, same
    // as a floor change; the parked vault roster comes back with the session.
    world = session.world;
    api.world = world;
    combat.enterDungeonWorld(session, overworld);
    lootSys.setWorld(world);
    if (RS.Scene3D && RS.Scene3D.setWorld) RS.Scene3D.setWorld(world);
    dungeonSession = session;
    player.x = session.world.spawn.x;
    player.y = session.world.spawn.y;
    player.vx = 0; player.vy = 0;
    player.angle = -Math.PI / 2;
    player.targetAngle = -Math.PI / 2;
    state.roomId = 'hall';
    resetInputKeepKeys();
    raid._px = player.x;
    raid._py = player.y;
    state.enduranceDist = raid.distance;
    resetCameraFacing(player.x, player.y, player.angle);
    camera.clampTo(world, W, H);
    if (RS.Followers && RS.Followers.onWorldSwap) RS.Followers.onWorldSwap(world, player);
    RS.Render.resetParticles();
    RS.Render.burstEmbers(player.x, player.y - 24, 16);
    RS.Render.spawnFloat('ROOTBOUND SECRET VAULT', player.x, player.y - 70, '#b78cff', 17);
    syncDungeonWorld();
    RS.Audio.dungeonEnter();
    RS.ContinentCampaigns?.syncHud(raid, world);
    RS.Quests?.onSecretVaultEntry?.();
    RS.UI.showHint('Rootbound Secret Vault — the Root Door behind you is the only way back. Loot fast, then return.', 5.5);
    RS.UI.resetCache();
    RS.UI.updateHud(raid, player, world, camera, W, H, state.time, combat, lootSys);
    return true;
  }

  function exitSecretDungeon() {
    if (!state.insideDungeon || !dungeonSession || !overworld || !player || !combat || !lootSys || !raid) return false;
    const session = dungeonSession;
    if (session.id !== SECRET_VAULT_SESSION_ID) return false;
    const root = session.root;
    const back = root && root.floors && root.floors[1];
    if (!back || !back.world) return false;
    // Park the vault roster calmly, then swap back onto the native floor 1.
    if (session.enemies) {
      for (let i = 0; i < session.enemies.length; i++) {
        const e = session.enemies[i];
        if (e.alive && !e.removed && e.giveUpAndReturn) e.giveUpAndReturn();
      }
    }
    combat.enterDungeonWorld(back, overworld);
    world = back.world;
    api.world = world;
    lootSys.setWorld(world);
    if (RS.Scene3D && RS.Scene3D.setWorld) RS.Scene3D.setWorld(world);
    dungeonSession = back;
    // The return portal is in vault coordinates. Land beside the parent floor's Root Door.
    const door = (back.world.containers || []).find(c => c.portalKind === 'secret_enter');
    const spot = door ? landNearDoor(world, door.x, door.y) : { x: 1200, y: 1085 };
    player.x = spot.x;
    player.y = spot.y;
    player.vx = 0; player.vy = 0;
    player.angle = Math.PI / 2;
    player.targetAngle = Math.PI / 2;
    state.roomId = 'gallery';
    resetInputKeepKeys();
    raid._px = player.x;
    raid._py = player.y;
    resetCameraFacing(player.x, player.y, player.angle);
    camera.clampTo(world, W, H);
    if (RS.Followers && RS.Followers.onWorldSwap) RS.Followers.onWorldSwap(world, player);
    RS.Render.resetParticles();
    RS.Render.burstEmbers(player.x, player.y - 24, 14);
    RS.Render.spawnFloat('BACK THROUGH THE ROOT DOOR', player.x, player.y - 70, '#8fe4b0', 15);
    syncDungeonWorld();
    RS.Audio.dungeonExit();
    RS.UI.showHint('Back in the Grotto Gallery — the Root Door stays open for this raid.', 4);
    RS.UI.resetCache();
    RS.UI.updateHud(raid, player, world, camera, W, H, state.time, combat, lootSys);
    return true;
  }

  // Leave the interior dungeon and land just outside its cave mouth.
  function exitDungeon() {
    if (!dungeonSession || !overworld || !player || !combat || !raid || !lootSys) return false;
    const session = dungeonSession;
    const def = session.def;
    combat.exitDungeonWorld(session);
    world = overworld;
    api.world = world;
    lootSys.setWorld(overworld);
    if (RS.Scene3D && RS.Scene3D.setWorld) RS.Scene3D.setWorld(overworld);
    const landing = RS.Dungeons.landingPoint(overworld, def);
    player.x = landing.x;
    player.y = landing.y;
    player.vx = 0; player.vy = 0;
    player.angle = Math.PI / 2;
    player.targetAngle = Math.PI / 2;
    if (RS.Followers && RS.Followers.onWorldSwap) RS.Followers.onWorldSwap(world, player);
    resetInputKeepKeys();
    raid._px = player.x;
    raid._py = player.y;
    state.enduranceDist = raid.distance;
    resetCameraFacing(player.x, player.y, player.angle);
    camera.clampTo(world, W, H);

    dungeonSession = null;
    state.insideDungeon = false;
    state.dungeonId = null;
    state.dungeonName = null;
    state.roomId = null;
    api.insideDungeon = false;
    api.dungeon = null;
    syncOverworldTracking();

    RS.Render.resetParticles();
    RS.Render.burstEmbers(player.x, player.y - 24, 14);
    RS.Render.spawnFloat(def.name.toUpperCase() + ' LEFT BEHIND', player.x, player.y - 70, '#ffe066', 16);
    syncDungeonWorld();
    RS.Audio.dungeonExit();
    RS.UI.showHint('Left ' + def.name + ' — back outside', 4);
    RS.UI.resetCache();
    RS.UI.updateHud(raid, player, world, camera, W, H, state.time, combat, lootSys, nearbyService());
    return true;
  }

  function debugEnterDungeon(id) {
    if (state.screen !== 'raid' || state.insideDungeon || !lootSys) return false;
    const portals = lootSys.containers || [];
    for (let i = 0; i < portals.length; i++) {
      const c = portals[i];
      if (c.portal && c.dungeonId === id) return enterDungeon(c);
    }
    return false;
  }

  function debugExitDungeon() {
    return exitDungeon();
  }

  function returnToTitle() {
    goTitle();
  }

  // Debug helper for automated checks / staging: move the raider and snap the
  // camera to the new spot. `angle` (optional) also sets the aim direction.
  function debugTeleport(x, y, angle) {
    if (!player || !world || state.screen !== 'raid') return false;
    player.x = U.clamp(x, 24, world.w - 24);
    player.y = U.clamp(y, 24, world.h - 24);
    player.vx = 0; player.vy = 0;
    if (typeof angle === 'number') {
      player.angle = angle;
      player.targetAngle = angle;
      if (input) input.forcedAim = angle;
    }
    if (camera) {
      const la = CFG.camera.lookAhead;
      camera.x = player.x + Math.cos(player.angle) * la;
      camera.y = player.y + Math.sin(player.angle) * la;
      camera.shakeX = 0; camera.shakeY = 0;
      camera.kickX = 0; camera.kickY = 0;
      camera.trauma = 0;
      camera.clampTo(world, W, H);
    }
    return true;
  }

  // Terminal raid settlement is ONE atomic durable unit: the profile, the
  // pending-raid clear and the objective-reservation release all commit
  // together or none of it lands. If storage refuses mid-settle nothing is
  // published; the latch lives on the raid object and the raid loop retries
  // on a slow tick (storage may come back) instead of hammering finishRaid
  // every frame.
  function attemptRaidSettlement() {
    if (raid && raid._settlePending && Date.now() < (raid._settleRetryAt || 0)) return;
    finishRaid();
  }

  // 34storm — the one persistent banked story reward of the Stormfang coast.
  const SIREN_TIDE_CHART_ID = (RS.Save && RS.Save.SIREN_TIDE_CHART) || 'storm_siren_tide_chart';
  function finishRaid() {
    realmPlanSummary = null;
    const outcome = raid.state;
    // 34storm — authenticate and retain the Siren's Tide Chart terminal proof
    // BEFORE WorldLife tears the raid/pact down; retention survives a refused
    // settlement so the same raid can retry and still bank exactly once.
    if (outcome === 'extracted' && RS.WorldLife && RS.WorldLife.captureSirenChartProof) {
      RS.WorldLife.captureSirenChartProof(raid);
    }
    if (RS.Juice && RS.Juice.reset) RS.Juice.reset();
    if (RS.WorldLife && RS.WorldLife.stopRaid) RS.WorldLife.stopRaid();
    if (RS.Bosses && RS.Bosses.stopRaid) RS.Bosses.stopRaid();
    if (RS.Raiders && RS.Raiders.stopRaid) RS.Raiders.stopRaid(outcome);
    if (RS.Followers && RS.Followers.stopRaid) RS.Followers.stopRaid(outcome);
    if (RS.Mounts && RS.Mounts.stopRaid) RS.Mounts.stopRaid(raid ? raid.outcome : null);
    if (RS.Collection && RS.Collection.stopRaid) RS.Collection.stopRaid();
    if (RS.Gravestone && RS.Gravestone.stopRaid) RS.Gravestone.stopRaid();
    if (RS.RaidEvents && RS.RaidEvents.stopRaid) RS.RaidEvents.stopRaid();
    RS.Audio.ambientStop();
    RS.Pause.close();
    RS.LootUI.close();
    if (RS.Settings) RS.Settings.close();
    const stats = {
      distanceM: raid.distanceMeters(),
      timeLeft: raid.timeLeft,
      kills: raid.kills,
    };
    // Extraction settlement is one atomic durable unit: txBegin snapshots the
    // profile and defers every write until the single commit below, so a
    // refused write rolls the whole settle back byte-identically. The snapshot
    // must precede lootSys.extract() (it banks the pack into data.stash).
    // Loss outcomes keep their existing best-effort persistence semantics.
    // A nested commit can succeed provisionally without writing the save.
    const rootExtraction = outcome === 'extracted' && RS.Save?.txOpen?.() === false;
    let txSettlement = false;
    if (outcome === 'extracted' && RS.Save && typeof RS.Save.txBegin === 'function') {
      txSettlement = RS.Save.txBegin() !== false;
    }
    const summary = outcome === 'extracted' ? lootSys.extract() : lootSys.lose();
    if (outcome !== 'extracted' && RS.Wilderness && RS.Wilderness.onPlayerDeath) {
      RS.Wilderness.onPlayerDeath(player, lootSys, summary);
    }
    if (RS.Wilderness && RS.Wilderness.stopRaid) RS.Wilderness.stopRaid();
    const region = raid.region || (RS.Regions ? RS.Regions.get('isle') : null);
    const departure=raid.departureRegion||region;
    const original=departure&&regionSessions.get(departure.id);
    if(original && departure.id!==region.id){raid.objectives=original.objectives;raid.encounters=original.encounters;}
    // Keep all regional progress for the debrief, independent of reward order.
    const objectiveLedger=[];
    regionSessions.forEach(function(session){
      if(session&&Array.isArray(session.objectives)&&objectiveLedger.indexOf(session.objectives)<0)
        objectiveLedger.push(session.objectives);
    });
    if(raid.objectives&&objectiveLedger.indexOf(raid.objectives)<0)objectiveLedger.push(raid.objectives);
    RS.ContinentCampaigns?.stripHud(raid);
    const mod = raid.modifier || (RS.Modifiers ? RS.Modifiers.get('standard') : null);
    summary.regionId = region ? region.id : 'isle';
    summary.regionName = region ? region.name : '';
    summary.modifierId = mod ? mod.id : 'standard';
    summary.modifierName = mod ? mod.name : '';
    summary.bonusLines = [];
    if (outcome !== 'extracted' && RS.Gravestone && RS.Gravestone.onRaidLoss) {
      RS.Gravestone.onRaidLoss(outcome, summary, {
        world: world,
        player: player,
        lootSys: lootSys,
        raid: raid,
        regionId: summary.regionId,
        regionName: summary.regionName,
      });
    }

    if (outcome === 'extracted') {
      if (RS.Quests && RS.Quests.onExtract) RS.Quests.onExtract(summary.items, questRegion('extracted'));
      const bonusLines = summary.bonusLines;
      let bonusCoins = 0;
      const rewardMul = (departure && departure.rewardMul ? departure.rewardMul : 1) *
        (mod && mod.rewardMul ? mod.rewardMul : 1);
      // 31economy — extraction loot bonus pays only on genuinely net-new loot:
      // per canonical item ID, extracted summary.items count minus the deployed
      // pendingRaid.stacks count (still committed here, cleared later), clamped
      // per ID. Items acquired during the raid count even when equipped; old
      // brought gear never counts, even when moved into the pack. Exposed once
      // as summary.acquiredLootValue for downstream consumers (Treasure Hunter);
      // no second competing formula, and summary total/loot/gear valuations
      // stay untouched.
      const extractedCounts = new Map();
      if (Array.isArray(summary.items)) {
        for (let i = 0; i < summary.items.length; i++) {
          const it = summary.items[i];
          if (!it || !it.id) continue;
          extractedCounts.set(it.id, (extractedCounts.get(it.id) || 0) + (it.count || 0));
        }
      }
      const pendingSnapshot = RS.Save && RS.Save.data ? RS.Save.data.pendingRaid : null;
      const deployedCounts = new Map();
      if (pendingSnapshot && Array.isArray(pendingSnapshot.stacks)) {
        for (let i = 0; i < pendingSnapshot.stacks.length; i++) {
          const st = pendingSnapshot.stacks[i];
          if (!st || !st.id) continue;
          deployedCounts.set(st.id, (deployedCounts.get(st.id) || 0) + (st.count || 0));
        }
      }
      let acquiredLootValue = 0;
      extractedCounts.forEach(function (count, id) {
        const net = count - (deployedCounts.get(id) || 0);
        if (net <= 0) return;
        const def = RS.ITEMS && RS.ITEMS[id];
        if (def && def.value) acquiredLootValue += net * def.value;
      });
      summary.acquiredLootValue = acquiredLootValue;
      if (rewardMul > 1 && acquiredLootValue > 0) {
        const bonus = Math.round(acquiredLootValue * (rewardMul - 1));
        if (bonus > 0) {
          bonusCoins += bonus;
          const pct = Math.round((rewardMul - 1) * 100);
          bonusLines.push({
            label: 'Loot value bonus (+' + pct + '%)',
            value: '+' + RS.Items.fmtValue(bonus),
            tone: 'accent',
          });
        }
      }
      if (mod && mod.xpBonus && mod.xpBonus.length && RS.Skills) {
        for (let i = 0; i < mod.xpBonus.length; i++) {
          const xb = mod.xpBonus[i];
          RS.Skills.addXp(xb.skill, xb.xp, { xpMul: 1 });
        }
      }
      if (RS.Contracts && RS.Save && RS.Save.recordContract) {
        const contract = raid.contract || RS.Contracts.today();
        // A storm reconnaissance only settles where the physical proof says
        // it was walked: the live route must still be the authored Siren's
        // Road fork and the extraction must happen at that route's own
        // destination (the Salt Lantern gate) in the storm region. A
        // wrong-gate or stripped-route run keeps the contract unclaimed,
        // exactly like a short walk. Ordinary contracts keep the plain
        // meets/record path untouched.
        var reconSettled = true;
        if (contract && contract.kind === 'reconnaissance') {
          reconSettled = summary.regionId === contract.region &&
            !!raid.zone && raid.zone.id === contract.destinationPlaceId;
          if (reconSettled) {
            var reconRoutes = (world && !world.isDungeon && Array.isArray(world.transitRoutes))
              ? world.transitRoutes : [];
            reconSettled = reconRoutes.some(function (r) { return r && r.id === contract.routeId; });
          }
        }
        if (contract && reconSettled && !RS.Contracts.isCompletedToday(contract.id) &&
            RS.Contracts.meets(summary, summary.regionId, contract)) {
          const ccoins = contract.rewardCoins || 0;
          bonusCoins += ccoins;
          bonusLines.push({
            label: 'Contract · ' + contract.title,
            value: '+' + RS.Items.fmtValue(ccoins),
            tone: 'accent',
          });
          if (RS.Skills && contract.rewardXp) {
            for (let i = 0; i < contract.rewardXp.length; i++) {
              const rx = contract.rewardXp[i];
              RS.Skills.addXp(rx.skill, rx.xp, { xpMul: 1 });
            }
          }
          RS.Save.recordContract(RS.Contracts.dayKey(), contract.id);
          summary.contractClaimed = contract.id;
        }
      }
      // Winners were reserved at completion, before any return crossings.
      const matRewards = [];
      for (const obj of raid.objectiveRewards.values()) {
        if (!obj) continue;
        const oc = obj.rewardCoins || 0;
        bonusCoins += oc;
        if (obj.rewardXp && RS.Skills && RS.Skills.addXp) {
          RS.Skills.addXp(obj.rewardXp.skill, obj.rewardXp.xp, { xpMul: 1 });
        }
        let matLabel = '';
        if (obj.rewardMat && obj.rewardMat.id && obj.rewardMat.count > 0) {
          matRewards.push({ id: obj.rewardMat.id, count: obj.rewardMat.count });
          const mdef = RS.ITEMS && RS.ITEMS[obj.rewardMat.id];
          matLabel = ' + ' + obj.rewardMat.count + '× ' + (mdef ? mdef.name : obj.rewardMat.id);
        }
        bonusLines.push({
          label: 'Objective · ' + obj.title,
          value: '+' + RS.Items.fmtValue(oc) + matLabel,
          tone: 'accent',
        });
      }
      if (matRewards.length && RS.Save && RS.Save.addToStash) {
        RS.Save.addToStash(matRewards, true);
      }
      if (bonusCoins > 0 && RS.Save && RS.Save.addToStash) {
        RS.Save.addToStash([{ id: 'coins', count: bonusCoins }], true);
        summary.bonusCoins = bonusCoins;
      }
      if (RS.Enchanting && RS.Enchanting.onRaidExtracted) {
        RS.Enchanting.onRaidExtracted(summary);
      }
    }
    // 34debrief — carry the genuinely paid objective identity (the reserved
    // slot winners, by object reference) before settlement clears the map.
    // The debrief must never infer paid status from reused ids/titles or
    // region order; only extracted raids pay, MIA/KIA pay nothing.
    const paidObjectiveSet = outcome === 'extracted' ? new Set() : null;
    if (paidObjectiveSet) {
      for (const obj of raid.objectiveRewards.values()) if (obj) paidObjectiveSet.add(obj);
    }
    // The reservation map is released only AFTER the durable commit below, so
    // a refused settlement keeps the earned rewards reservable for the retry.
    summary.objectives = [];
    for (let li = 0; li < objectiveLedger.length; li++) {
      const objs = objectiveLedger[li] || [];
      for (let oi = 0; oi < objs.length; oi++) {
        const o = objs[oi];
        summary.objectives.push({
          id: o.id, title: o.title, short: o.short, done: !!o.done,
          progress: o.progress || 0, goal: o.goal || 1,
          rewardCoins: o.rewardCoins || 0, rewardXp: o.rewardXp || null, rewardMat: o.rewardMat || null,
          regionId: o.regionId || summary.regionId,
          paid: !!paidObjectiveSet && paidObjectiveSet.has(o),
        });
      }
    }
    summary.discoveries = (raid.sessionDiscoveries || []).slice();
    if (outcome === 'extracted' && RS.SpawnUnlocks) {
      RS.SpawnUnlocks.onExtract(raid, world, summary);
    }
    if (outcome === 'extracted' && RS.Skills) {
      RS.Skills.addXp('agility', RS.Skills.TUNING.agilityExtractXp);
    }
    if (RS.UI && RS.UI.flushFog) RS.UI.flushFog();
    if (RS.Onboarding) RS.Onboarding.onExtract(outcome, { deferExit: txSettlement });
    // Raid finished (extract or death): drop the mid-raid recovery snapshot
    // before recordRaid() saves, so deployed gear is not restored on reload.
    if (RS.Save.clearPendingRaid) RS.Save.clearPendingRaid(true);
    // 31raid-loss-enchant-ownership — terminal MIA/KIA enchant authority. A
    // paid enchantment survives only while an actual copy is owned or
    // recoverable. Safe Pouch protection has already banked its stacks and
    // pendingRaid is settled, so check the Bank, active gravestone and saved
    // Wilderness piles for lost IDs. Genuine terminal KIA (e.g. Dungeon
    // Sanctum, where no grave or loot pile is placed) must not let a lost
    // upgrade survive or reappear on a fresh ordinary copy. The camp loadout
    // can still reference lost gear.
    if ((outcome === 'mia' || outcome === 'killed') && RS.Save && RS.Save.getEnchantLevel && RS.Save.setEnchantLevel) {
      const lostStacks = [];
      if (Array.isArray(summary.gearLost)) lostStacks.push.apply(lostStacks, summary.gearLost);
      if (Array.isArray(summary.lost)) lostStacks.push.apply(lostStacks, summary.lost);
      const lostIds = [];
      for (let li = 0; li < lostStacks.length; li++) {
        const lst = lostStacks[li];
        if (lst && lst.id && lostIds.indexOf(lst.id) < 0) lostIds.push(lst.id);
      }
      const grave = RS.Gravestone && RS.Gravestone.getActiveGravestone ? RS.Gravestone.getActiveGravestone() : null;
      const graveIds = [];
      if (grave && Array.isArray(grave.items)) {
        for (let gi = 0; gi < grave.items.length; gi++) {
          const gs = grave.items[gi];
          if (gs && gs.id && graveIds.indexOf(gs.id) < 0) graveIds.push(gs.id);
        }
      }
      const piles = RS.Save.getWildernessPiles ? RS.Save.getWildernessPiles() : [];
      for (let ei = 0; ei < lostIds.length; ei++) {
        const id = lostIds[ei];
        if (RS.Save.getEnchantLevel(id) <= 0) continue;
        if (RS.Save.stashCount && RS.Save.stashCount(id) > 0) continue; // banked spare or pouch-banked copy
        if (graveIds.indexOf(id) >= 0) continue; // still recoverable from a gravestone
        if (Array.isArray(piles) && piles.some(pile => pile && Array.isArray(pile.items) &&
          pile.items.some(item => item && item.id === id && item.count > 0))) continue;
        RS.Save.setEnchantLevel(id, 0);
      }
    }
    RS.Save.recordRaid(outcome, stats, summary);

    // 31campaign-atomic — the earned campaign checkpoint and its exact
    // one-time native reward participate in this SAME outer atomic
    // settlement: staged as deferred profile writes inside the open
    // transaction, so they become durable with — or fail with — the single
    // commit below. Nothing campaign-side is finalized, cued or debriefed
    // until the outer commit actually lands.
    let campaignResult = null;
    if (txSettlement && outcome === 'extracted' && RS.ContinentCampaigns) {
      campaignResult = RS.ContinentCampaigns.finish(raid, outcome, { join: true });
    }

    // 34storm — the Siren's Tide Chart checkpoint is staged inside this SAME
    // outer transaction, after native pack banking: a deferred profile write
    // plus readback, so it becomes durable with — or fails with — the single
    // commit below. A replay that already banked it never re-credits.
    let sirenChartStage = null;
    if (txSettlement && outcome === 'extracted' && RS.WorldLife && RS.WorldLife.getSirenChartProof &&
        RS.WorldLife.getSirenChartProof(raid) && RS.Save.isStoryCheckpointEarned &&
        !RS.Save.isStoryCheckpointEarned('storm', SIREN_TIDE_CHART_ID)) {
      RS.Save.recordStoryCheckpoint('storm', SIREN_TIDE_CHART_ID);
      const readback = RS.Save.getStoryCheckpoints('storm');
      if (Array.isArray(readback) && readback.indexOf(SIREN_TIDE_CHART_ID) >= 0) sirenChartStage = 'new';
      else sirenChartStage = 'fail'; // fail closed: the whole settle rolls back
    }

    // ── the atomic gate ── one durable write for the whole settlement. A
    // refusal aborts back to the pre-settle snapshot: nothing is published,
    // no result screen, no success feedback, no throw. The raid reservation,
    // pending raid, objective rewards and region sessions stay intact so a
    // retry after storage recovery settles exactly once.
    let settled = true;
    if (txSettlement) {
      if ((campaignResult && campaignResult.ok === false) || sirenChartStage === 'fail') {
        // A staged campaign/chart failure fails the whole settlement closed.
        RS.Save.txAbort();
        settled = false;
      } else {
        settled = RS.Save.txCommit() === true;
        if (!settled) RS.Save.txAbort();
      }
    }
    const committedExtraction = rootExtraction && txSettlement && settled && RS.Save.txOpen() === false;
    if (txSettlement && !settled) {
      if (raid) {
        raid._settlePending = true;
        raid._settleRetryAt = Date.now() + 3000;
      }
      if (RS.UI && RS.UI.showHint) {
        try {
          RS.UI.showHint('Storage refused the settlement — your progress is safe. Retrying…');
        } catch (e) { /* the cue is best-effort; the retry is the guarantee */ }
      }
      return;
    }
    if (raid) raid._settlePending = false;

    // 34storm — the debrief line is published only after the real durable
    // commit, and only when this settlement newly banked the chart. A replay
    // or a refused-then-retried settle never shows a duplicate credit.
    if (settled && sirenChartStage === 'new' && summary.bonusLines) {
      summary.bonusLines.push({ label: 'Siren’s Tide Chart', value: 'Stormfang clue banked', tone: 'accent' });
    }

    // The session XP summary is only truthful AFTER the real commit: Skills
    // defers session credit onto the outer transaction.
    const xpSummary = RS.Skills ? RS.Skills.sessionSummary() : null;
    if (RS.Skills) {
      RS.Skills.endSession();
      RS.Skills.setRaidXpMul(1);
    }
    // The campaign result is published only after the real durable commit;
    // a legacy settlement without an open transaction keeps the standalone
    // finish behavior unchanged.
    if (!campaignResult && outcome === 'extracted' && !txSettlement && RS.ContinentCampaigns) {
      campaignResult = RS.ContinentCampaigns.finish(raid, outcome);
    }
    if (campaignResult) {
      if (RS.ContinentCampaigns.finalize) RS.ContinentCampaigns.finalize(raid);
      summary.continentCampaign = campaignResult;
      if(campaignResult.ok&&campaignResult.done)summary.bonusLines.push({label:campaignResult.name,value:'Complete · '+campaignResult.reward.count+'× '+RS.ITEMS[campaignResult.reward.id].name,tone:'accent'});
    }
    // 32story — honest debrief: only positive durable story-step deltas
    // between the spawn snapshot and the final Save, stamped with the real
    // outcome. Read-only; never grants rewards or claims banked loot.
    if (raid.storySpawnQuests && RS.UI && RS.UI.storyRaidNotes) {
      summary.storyNotes = RS.UI.storyRaidNotes(raid.storySpawnQuests, RS.Save.getQuests(), outcome) || [];
    }
    // 35extraction — next-realm expedition plan. Derived only after the real
    // durable commit: installed regions whose native gate was blocked at spawn
    // but is legal now, minus the current/departure region, any transit
    // destination, explored regions and regions with an already-known authored
    // landmark. Result-local only: no Save field, no rewards, no XP, no claim
    // of a first-ever visit — MIA/killed/refused settlements offer nothing.
    if (committedExtraction && raid.state === 'extracted' && raid.outcome === 'extracted' &&
        Array.isArray(raid.newRealmBlockedAtStart)) {
      const blockedAtStart = raid.newRealmBlockedAtStart;
      const excluded = {};
      if (region && region.id) excluded[region.id] = true;
      if (departure && departure.id) excluded[departure.id] = true;
      regionSessions.forEach(function (_v, k) { if (typeof k === 'string') excluded[k] = true; });
      const order = (RS.ContinentData && RS.ContinentData.regionIds) ? RS.ContinentData.regionIds() : [];
      const plans = [];
      for (let i = 0; i < order.length; i++) {
        const id = order[i];
        if (excluded[id]) continue;
        if (blockedAtStart.indexOf(id) < 0) continue; // must have newly turned legal
        if (!RS.ContinentRuntime.getProfile || !RS.ContinentRuntime.getProfile(id)) continue;
        const g = RS.ContinentRuntime.gate(id);
        if (!g || g.ok !== true) continue;
        if (RS.Save.getExplored && RS.Save.getExplored(id)) continue;
        const def = RS.ContinentData.getRegion ? RS.ContinentData.getRegion(id) : null;
        const landmarkId = def && def.landmark ? def.landmark.id : null;
        if (landmarkId && RS.Save.isDiscovered && RS.Save.isDiscovered('landmark:' + landmarkId)) continue;
        plans.push({ id: id, name: (def && def.name) || id });
      }
      if (plans.length) {
        summary.newRealmPlans = plans;
        realmPlanSummary = summary;
      }
    }
    // Release the raid reservation only now that the settlement is durably
    // committed: a refused settle keeps the reservation, pending raid and
    // region sessions intact for the retry.
    if (raid && raid.objectiveRewards) raid.objectiveRewards.clear();
    regionSessions.clear();
    RS.UI.showResult(outcome, raid, RS.Save.data, summary, xpSummary);
    setScreen('result');
    api.lastOutcome = outcome;
    api.lastSummary = summary;
    api.lastXp = xpSummary;
    if (outcome === 'extracted') RS.Audio.extracted();
    else if (outcome === 'killed') RS.Audio.kia();
    else RS.Audio.mia();
    // The raid is frozen on the result screen; hold the wizard in a fallen
    // death-strip pose so the frozen frame reads clearly behind the summary.
    if (outcome === 'killed' && player && RS.LootVis && RS.LootVis.recordDeath) {
      RS.LootVis.recordDeath(world && world.regionId, player.x, player.y, { lostValue: (summary && summary.lostValue) || 0 });
    }
    if (outcome === 'killed' && player && !player.alive) {
      player.deathT = Math.max(player.deathT, 0.5);
    }
  }

  // -------------------------------------------------------------- update
  function onStep(p) {
    RS.Audio.step(p.sprinting);
    const a = p.angle || 0;
    const wp = p.walkPhase || 0;
    const s = Math.max(1, p.speed);
    const stride = Math.min(1.25, Math.max(0.25, p.speed / 252));
    // Dust puffs kick up at the foot that is swinging forward this step:
    // left foot is local -z, right foot +z; forward along the facing.
    const swing = Math.sin(wp);
    const side = swing > 0 ? -1 : 1;
    const fwd = 88 * Math.sin(Math.max(0.12, Math.abs(swing)) * 0.45 * stride) * 0.86;
    const fx = p.x + Math.cos(a) * fwd - side * 11 * Math.sin(a);
    const fy = p.y + Math.sin(a) * fwd + side * 11 * Math.cos(a);
    RS.Render.spawnDust(
      fx + (Math.random() - 0.5) * 6,
      fy + (Math.random() - 0.5) * 6,
      p.vx / s, p.vy / s
    );
    if (p.sprinting) {
      RS.Render.spawnDust(
        fx - Math.cos(a) * 16 + (Math.random() - 0.5) * 8,
        fy - Math.sin(a) * 16 + (Math.random() - 0.5) * 8,
        p.vx / s, p.vy / s
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Fixed north-up view (owner Dec23, rework 1): the rendered camera never
  // rotates, and NO shared facing latch sits between input and the actor.
  // Player.update derives the actor heading live every frame from
  // input.getAim(...) (forced aim / right stick / aim button / desktop
  // cursor raycast) falling back to the raw movement direction, so any
  // legal analog magnitude — a 20px stick, a keyboard sweep, a held aim —
  // turns the hero immediately, and release/cancel simply stops input
  // (the actor holds its final heading; nothing re-latches a stale one).
  // ---------------------------------------------------------------------------
  // Travel/teleport: snap the camera POSITION (orientation is fixed
  // north-up and the yaw argument is deliberately ignored by Camera.snap).
  function resetCameraFacing(x, y, yaw) {
    camera.snap(x, y, yaw);
  }

  function nearbyService() {
    if (!world.continentProfile?.hubServices || lootSys.search || lootSys.near) return null;
    return RS.AdventureDirector?.nearbyHubService?.(api);
  }

  function talkToService(service) {
    const director = RS.AdventureDirector;
    // Bind actions to this raid, even if the dialog outlives a transition.
    const args = { world, player, raid, lootSys };
    const result = director.interactHubService(service.id, args);
    if (!result.ok) return RS.UI.showHint(result.msg, 4);
    input.reset();
    RS.UI.showHubService(result, function (entryId) {
      return result.offer
        ? director.acceptHubQuest(service.id, result.offer.questId, args)
        : director.buyHubSupply(service.id, entryId, args);
    }, () => input.reset());
  }

  function updateRaid(dt) {
    if (RS.UI.hubServiceOpen?.() && (!nearbyService() || state.screen !== 'raid')) RS.UI.closeHubService();
    if (RS.LootVis && RS.LootVis.update && raid && raid.state === 'active') RS.LootVis.update(dt, raid, player, combat, world);
    if (raid.state !== 'active') {
      attemptRaidSettlement();
      return;
    }
    const paused = RS.UI.hubServiceOpen?.() || RS.LootUI.isOpen() || RS.Pause.isOpen() || (RS.Settings && RS.Settings.isOpen()) || (RS.Discovery && RS.Discovery.isMapOpen()) || RS.UI.isPortraitLocked();
    if (!paused) {
      // Hit-stop: freeze gameplay updates for a few frames while the render
      // loop keeps animating (zone beams, fog, HUD stay alive).
      const frozen = RS.Render.hitStopTick(dt);
      if (!frozen) {
        // Fixed north-up view: the camera only glides positionally; the lead
        // follows the hero's facing/aim exactly as the original fixed rig did
        // (the orientation never rotates with movement or aim).
        camera.update(dt, player, player.angle, CFG.camera.lookAhead, world, W, H);
        if (RS.Scene3D && RS.Scene3D.syncCamera) RS.Scene3D.syncCamera(camera);
        // Original live facing: NO facing override is passed, so Player.update
        // uses input.getAim (live aim) and, when no aim source is held, the
        // raw movement direction — every legal analog magnitude turns the
        // actor, and the fixed view never rotates.
        player.update(dt, input, world, camera, W, H, onStep);

        // danger gradient / biome announcements: overworld-only, since the
        // interior dungeon has no biome polygons or danger zones.
        if (!state.insideDungeon) {
          // danger gradient: announce the depth band when pushing deeper or
          // falling back to the safe outskirts (float only, so it never clobbers
          // the biome banner's follow-up hint).
          const dangerKey = RS.DangerZones && RS.DangerZones.tierNameAt
            ? RS.DangerZones.tierNameAt(player.x, player.y, world.dangerZones)
            : null;
          if (dangerKey && dangerKey !== state.dangerTier) {
            state.dangerTier = dangerKey;
            const rapidDanger = state.lastDangerAnnounced === dangerKey &&
              state.time - state.lastDangerAnnounceT < 1.5;
            if (!rapidDanger) {
              state.lastDangerAnnounced = dangerKey;
              state.lastDangerAnnounceT = state.time;
              const tdef = RS.ZONE_TIERS[dangerKey] || RS.ZONE_TIERS.mid;
              const label = dangerKey === 'safe' ? 'SAFE OUTSKIRTS'
                : (world.continentProfile ? (dangerKey==='mid'?'FRONTIER':'DEEP WILDS') : (dangerKey === 'mid' ? 'MID WOODS' : 'DEEP WOODS'));
              RS.Render.spawnFloat(label, player.x, player.y - 64, tdef.color || '#ffe066', 16);
            }
          }

          // biome region entry: announce the region name when crossing a border
          let biomeDisc = null;
          let townDisc = null;
          const biome = world.biomeAt ? world.biomeAt(player.x, player.y) : null;
          if (biome && biome.id !== state.biomeId) {
            state.biomeId = biome.id;
            // Suppress only rapid back-and-forth toggling of the same region.
            const rapidToggle = state.lastBiomeAnnouncedId === biome.id &&
              state.time - state.lastBiomeAnnounceT < 1.5;
            if (RS.UI.showRegionBanner && !rapidToggle) {
              state.lastBiomeAnnouncedId = biome.id;
              state.lastBiomeAnnounceT = state.time;
              biomeDisc = RS.Discovery ? RS.Discovery.discoverBiome(world, biome) : null;
              if (RS.Collection && RS.Collection.onVisitBiome) RS.Collection.onVisitBiome(biome.id);
              RS.UI.showRegionBanner(biome, biome.hint || null, 5.5, biomeDisc);
              RS.Render.spawnFloat(biome.name.toUpperCase(), player.x, player.y - 52, biome.labelColor || '#ffe066', 18);
              if (biomeDisc) {
                RS.Render.burstEmbers(player.x, player.y - 10, 10);
                RS.Audio.discover();
              } else {
                RS.Audio.regionEnter();
              }
            }
          }

          // Town entry: announce the walled town on arrival with its banner
          // and a floating nameplate over the cobbled square.
          const villages = world.villages || RS.VILLAGES || [];
          const arrivePad = (RS.TOWN && RS.TOWN.arrivePad) || 30;
          let townV = null;
          if (RS.World && RS.World.inTown) {
            for (let vi = 0; vi < villages.length; vi++) {
              if (RS.World.inTown(villages[vi], player.x, player.y, arrivePad)) { townV = villages[vi]; break; }
            }
          }
          const townId = townV ? townV.id : null;
          if (townId !== state.townId) {
            state.townId = townId;
            if (townV) {
              const rapidTown = state.lastTownAnnouncedId === townId &&
                state.time - state.lastTownAnnounceT < 1.5;
              if (RS.UI.showRegionBanner && !rapidTown) {
                state.lastTownAnnouncedId = townId;
                state.lastTownAnnounceT = state.time;
                townDisc = RS.Discovery ? RS.Discovery.discoverVillage(world, townV) : null;
                RS.UI.showRegionBanner(townV, townV.desc || null, 6, townDisc);
                RS.Render.spawnFloat(townV.name.toUpperCase(), player.x, player.y - 52, townV.labelColor || '#ffe066', 18);
                if (townDisc) {
                  RS.Render.burstEmbers(player.x, player.y - 10, 10);
                  RS.Audio.discover();
                } else {
                  RS.Audio.regionEnter();
                }
              }
            }
          }

          // Mountain pass entry banner + Tier 3 announcement + first discovery.
          let passDisc = null;
          const passNow = !world.continentProfile && (RS.Biomes && RS.Biomes.passAt) ? RS.Biomes.passAt(player.x, player.y) : null;
          const passId = passNow ? passNow.id : null;
          if (passId !== state.passId) {
            state.passId = passId;
            if (passNow) {
              const rapidPass = state.lastPassAnnouncedId === passId && state.time - state.lastPassAnnounceT < 2.0;
              if (RS.UI.showRegionBanner && !rapidPass) {
                state.lastPassAnnouncedId = passId;
                state.lastPassAnnounceT = state.time;
                passDisc = (RS.Discovery && RS.Discovery.discoverPass) ? RS.Discovery.discoverPass(world, passNow) : null;
                RS.UI.showRegionBanner({
                  name: passNow.name || 'Mountain Pass',
                  kicker: 'HIGHLAND PASS',
                  tier: 3,
                  labelColor: '#d6ecff',
                }, 'Tier 3 Perilous pass · rune ore ledges & highland foes ahead', 5.5, passDisc);
                if (passDisc) { RS.Render.burstEmbers(player.x, player.y - 10, 10); RS.Audio.discover(); }
                else RS.Audio.regionEnter();
              }
            }
          }

          // Boss Lair entry banner (Tier 4 Sanctum).
          const lairs = world.bossLairs || RS.BOSS_LAIRS || [];
          let lairNow = null;
          for (let li = 0; li < lairs.length; li++) {
            const l = lairs[li];
            const lr = (l.radius || 560) + 12;
            const dx = player.x - l.x, dy = player.y - l.y;
            if (dx * dx + dy * dy <= lr * lr) { lairNow = l; break; }
          }
          const lairId = lairNow ? lairNow.id : null;
          if (lairId !== state.lairId) {
            state.lairId = lairId;
            if (lairNow) {
              const rapidLair = state.lastLairAnnouncedId === lairId && state.time - state.lastLairAnnounceT < 2.0;
              if (RS.UI.showRegionBanner && !rapidLair) {
                state.lastLairAnnouncedId = lairId;
                state.lastLairAnnounceT = state.time;
                RS.UI.showRegionBanner({
                  name: (lairNow.name || 'Boss') + ' Lair',
                  kicker: 'BOSS SANCTUM',
                  tier: 4,
                  labelColor: lairNow.color || '#d48cff',
                }, 'Tier 4 Sanctum · defeat the boss for guaranteed rare loot', 5.0, null);
                RS.Audio.regionEnter();
              }
            }
          }

          // First-discovery check for landmarks, boss lairs, cave mouths and
          // extraction wards (biomes/villages/passes were awarded above on arrival).
          if (RS.Discovery) RS.Discovery.update(world, player, state, !!(biomeDisc || townDisc || passDisc));
          if (RS.Quests && RS.Quests.onLocationCheck) {
            state._questLocT = (state._questLocT || 0) + dt;
            if (state._questLocT >= 0.45) {
              state._questLocT = 0;
              RS.Quests.onLocationCheck(player);
            }
          }
        } else {
          // Interior dungeon room announcement: float the room name whenever
          // the raider crosses a doorway into a new room (hall / gallery /
          // sanctum), so entering the vault gallery or boss sanctum reads clearly.
          const room = world.roomAt ? world.roomAt(player.x, player.y) : null;
          const rid = room ? room.id : null;
          if (rid !== state.roomId) {
            const prev = state.roomId;
            state.roomId = rid;
            if (room && prev && rid !== prev) {
              RS.Render.spawnFloat(room.name.toUpperCase(), player.x, player.y - 66, room.color || '#ffd166', 16);
            }
          }
        }

        combat.update(dt, input);
        raid.update(dt, player, state.insideDungeon);
        if (RS.Onboarding) RS.Onboarding.update(dt, { player: player, raid: raid, combat: combat, lootSys: lootSys });
        if (RS.Skills) {
          const delta = raid.distance - state.enduranceDist;
          state.enduranceDist = raid.distance;
          if (delta > 0) {
            RS.Skills.addXp('agility', delta * CFG.metersPerPx * RS.Skills.TUNING.agilityXpPerMeter);
          }
        }
        const service = nearbyService();
        if (service && input.consumeInteract()) talkToService(service);
        if (lootSys) lootSys.update(dt, input);
        if (RS.WorldLife && RS.WorldLife.update) {
          RS.WorldLife.update(dt, { world: world, player: player, combat: combat, lootSys: lootSys, raid: raid });
        }
        // Wilderness Ditch warning, level/skull state and raider plunder tick.
        if (RS.Wilderness && RS.Wilderness.update) RS.Wilderness.update(dt);
        if (RS.Bosses && RS.Bosses.update) {
          RS.Bosses.update(dt, { world: world, player: player, combat: combat, lootSys: lootSys, raid: raid });
        }
        if (RS.Raiders && RS.Raiders.update) {
          RS.Raiders.update(dt, { world: world, player: player, combat: combat, lootSys: lootSys, raid: raid });
        }
        if (RS.Enchanting && RS.Enchanting.updateEmote) {
          RS.Enchanting.updateEmote(dt);
          const emBtn = document.getElementById('skillcape-emote-btn');
          if (emBtn) {
            const cape = RS.Enchanting.equippedSkillcape(player);
            emBtn.classList.toggle('hidden', !cape);
            if (cape) {
              const cd = RS.Enchanting.getEmoteCooldown();
              emBtn.textContent = cd > 0 ? ('EMOTE ' + Math.ceil(cd) + 's') : 'EMOTE';
              emBtn.disabled = cd > 0;
            }
          }
        }
        if (RS.Followers && RS.Followers.update) {
          RS.Followers.update(dt, { world: world, player: player, combat: combat, lootSys: lootSys, raid: raid });
        }
        if (RS.Mounts && RS.Mounts.update) {
          RS.Mounts.update(dt, { world: world, player: player, raid: raid });
        }
        if (RS.Collection && RS.Collection.update) {
          RS.Collection.update(dt, { world: world, player: player, combat: combat, lootSys: lootSys, raid: raid });
        }
        if (RS.Gravestone && RS.Gravestone.update) {
          RS.Gravestone.update(dt, { world: world, player: player, combat: combat, lootSys: lootSys, raid: raid });
        }
        if (RS.RaidEvents && RS.RaidEvents.update) {
          RS.RaidEvents.update(dt, { world: world, player: player, combat: combat, lootSys: lootSys, raid: raid });
        }
        // The raid itself joins the authority context so gated per-route
        // witnesses (storm reconnaissance) can read the live raid state.
        if (raid.contractTracker) {
          raid.contractTracker.update(dt, { world: world, player: player, combat: combat, lootSys: lootSys, raid: raid });
        }

        // zone enter bursts and late-portal openings
        for (let i = 0; i < raid.zones.length; i++) {
          const z = raid.zones[i];
          if (z.open && !state.zonesWereOpen[i]) {
            RS.Render.burstEmbers(z.x, z.y, 18);
            RS.Render.spawnFloat(z.name.toUpperCase() + ' OPEN', z.x, z.y - 46, '#b8ffcc', 20);
            RS.Audio.portalOpen();
            RS.UI.showHint(z.name + ' has opened — a new gate awaits', 4);
            state.zonesWereOpen[i] = true;
          }
          if (z.inside && !state.zonesWereInside[i]) {
            RS.Render.burstEmbers(z.x, z.y, 10);
            RS.Audio.extractStart();
          }
          state.zonesWereInside[i] = z.inside;
        }

        // extraction countdown beeps — pitch climbs with progress
        const prog = raid.activeZone ? raid.activeZone.progress : 0;
        const beat = Math.floor(prog / 0.5 + 1e-6);
        if (prog > 0.001 && beat > state.lastBeep) RS.Audio.extractTick(prog);
        state.lastBeep = prog > 0.001 ? beat : 0;

        RS.Render.updateParticles(dt, raid, state.time);
        if (RS.Juice && RS.Juice.update) RS.Juice.update(dt, { player: player, camera: camera, world: world, raid: raid, lootSys: lootSys });
        RS.UI.tick(dt);
      }
    }

    if (raid.state !== 'active') {
      attemptRaidSettlement();
      return;
    }
    RS.UI.updateHud(raid, player, world, camera, W, H, state.time, combat, lootSys, nearbyService());
  }

  // -------------------------------------------------------------- render
  function renderTitle(dt) {
    state.titleTime += dt;
    titleCam.drift(state.titleTime, titleWorld, W, H);
    const S3 = RS.Scene3D;
    if (S3 && S3.ready) {
      // 3D title world (terrain, props, zones, lairs, hot zones, fires).
      S3.render({
        mode: 'title', cam: titleCam, world: titleWorld,
        zones: titleZones, time: state.titleTime
      });
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      RS.Render.drawAtmosphere(ctx, W, H, W / 2, H / 2, 0, state.time);
      RS.Render.drawVignette(ctx, W, H);
      return;
    }
    // Legacy 2D fallback when WebGL is unavailable.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070b10';
    ctx.fillRect(0, 0, W, H);
    const zoom = titleCam.zoom || 1;
    const cx = titleCam.x, cy = titleCam.y;
    const ox = W / 2 - cx * zoom, oy = H / 2 - cy * zoom;
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-cx, -cy);
    titleWorld.draw(ctx, cx, cy, W / zoom, H / zoom);
    RS.Render.drawHotZones(ctx, titleWorld.dangerZones, state.time);
    RS.Render.drawLairs(ctx, titleWorld.bossLairs, state.time, null);
    RS.Render.drawZones(ctx, { zones: titleZones, activeZone: null }, state.time);
    ctx.restore();
    RS.Render.drawFireGlows(ctx, W, H, dpr, titleWorld, titleCam, ox, oy, state.time, zoom);
    RS.Render.drawLandmarkFx(ctx, W, H, dpr, titleWorld, titleCam, ox, oy, state.time, zoom);
    RS.Render.drawVignette(ctx, W, H);
  }

  function sortScene(a, b) { return a._sortY - b._sortY; }

  function renderRaid(hudVisible) {
    const S3 = RS.Scene3D;
    if (S3 && S3.ready) {
      const indoor = !!world.isDungeon;
      // 3D world: terrain, props, actors, loot, projectiles, effects, zones,
      // lairs, hot zones and fire glow pools.
      S3.render({
        mode: 'raid', cam: camera, world: world,
        player: player, combat: combat, lootSys: lootSys, raid: raid,
        zones: raid.zones, activeZone: raid.activeZone,
        time: state.time
      });

      // Transparent 2D overlay: screen-space feedback projected from the 3D
      // camera. World-space 2D draws (ground, sprites, fog, beams) are skipped.
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const zoom = camera.zoom || 1;
      const cx = camera.x + camera.shakeX, cy = camera.y + camera.shakeY;
      const ox = W / 2 - cx * zoom, oy = H / 2 - cy * zoom;

      RS.Render.drawParticles(ctx, state.time);
      // Juice loot burst FX (rings, beams, scattering items) stay on the world
      // layer, under enemy plates, hitsplats and combat floats so loot orbs
      // never obscure damage numbers or kill callouts.
      if (RS.Juice && RS.Juice.drawWorldFx) RS.Juice.drawWorldFx(ctx, W, H, camera, state.time);
      // Boss AoE telegraphs stay on the ground layer, under loot labels.
      if (RS.Bosses && RS.Bosses.drawTelegraphOverlay) RS.Bosses.drawTelegraphOverlay(ctx, state.time);
      if (RS.LootVis && RS.LootVis.drawWorldOverlay) RS.LootVis.drawWorldOverlay(ctx, W, H, camera, state.time, lootSys, player, world);
      if (lootSys) lootSys.drawOverlay(ctx, state.time, camera, W, H);
      // Enemy health plates / affix pills and hitsplats draw above ground loot
      // labels so labels never bury combat feedback.
      if (combat) combat.drawEnemyOverlays(ctx, state.time, zoom, true);
      if (combat) combat.drawSplats(ctx, state.time, zoom, ox, oy, W, H);
      RS.Render.drawFloats(ctx, zoom, combat);

      let hx = W / 2, hy = H / 2;
      if (player) {
        const ps = S3.playerScreen(player);
        if (ps.ok) {
          hx = ps.x;
          hy = ps.feetY - (ps.feetY - ps.headY) * 0.5;
        }
      }
      if (RS.WorldLife && RS.WorldLife.drawWorldMarkers) RS.WorldLife.drawWorldMarkers(ctx, W, H, camera, state.time);
      if (RS.Raiders && RS.Raiders.drawWorldMarkers) RS.Raiders.drawWorldMarkers(ctx, W, H, camera, state.time);
      if (RS.Followers && RS.Followers.draw2D) RS.Followers.draw2D(ctx, W, H, camera, state.time);
      if (RS.Mounts && RS.Mounts.drawWorldMarkers) RS.Mounts.drawWorldMarkers(ctx, W, H, camera, state.time);
      if (RS.Collection && RS.Collection.drawWorldMarkers) RS.Collection.drawWorldMarkers(ctx, W, H, camera, state.time);
    if (RS.Gravestone && RS.Gravestone.drawWorldMarkers) RS.Gravestone.drawWorldMarkers(ctx, W, H, camera, state.time);
      if (RS.WorldLife && RS.WorldLife.drawWeatherOverlay) RS.WorldLife.drawWeatherOverlay(ctx, W, H, state.time);
      if (RS.Wilderness && RS.Wilderness.drawWorldMarkers) RS.Wilderness.drawWorldMarkers(ctx, W, H, camera, state.time);
      if (RS.Wilderness && RS.Wilderness.drawOverlay) RS.Wilderness.drawOverlay(ctx, W, H, state.time);
      if (RS.RaidEvents && RS.RaidEvents.drawWorldMarkers) RS.RaidEvents.drawWorldMarkers(ctx, W, H, camera, state.time);
      RS.Render.drawAtmosphere(ctx, W, H, hx, hy, player ? player.angle : 0, state.time);
      RS.Render.drawVignette(ctx, W, H);
      if (hudVisible) RS.Render.drawDamageOverlay(ctx, W, H, camera, player, state.time);
      if (hudVisible && RS.Juice && RS.Juice.drawHud) RS.Juice.drawHud(ctx, W, H, state.time);
      if (hudVisible) {
        RS.Render.drawHudOverlay(ctx, W, H, dpr, raid, player, camera, input, state.time, world);
      }
      return;
    }

    // Legacy 2D fallback when WebGL is unavailable.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070b10';
    ctx.fillRect(0, 0, W, H);
    const zoom = camera.zoom || 1;
    const cx = camera.x + camera.shakeX, cy = camera.y + camera.shakeY;
    // Screen offset such that worldX maps to worldX * zoom + ox.
    const ox = W / 2 - cx * zoom, oy = H / 2 - cy * zoom;
    const vw = W / zoom, vh = H / zoom;
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-cx, -cy);

    // Painted ground, extraction rings, telegraphs and ambient particles sit
    // beneath the y-sorted actor layer. Dungeon interiors have no overworld
    // zones, lairs or danger rings to draw.
    const indoor = !!world.isDungeon;
    world.drawGround(ctx, cx, cy, vw, vh);
    if (!indoor) {
      RS.Render.drawHotZones(ctx, world.dangerZones, state.time);
      RS.Render.drawLairs(ctx, world.bossLairs, state.time, combat);
      RS.Render.drawZones(ctx, raid, state.time);
    }
    if (combat) combat.drawTelegraphs(ctx, state.time);
    RS.Render.drawParticles(ctx, state.time);

    // Unified depth-sorted scene: props, loot containers/nodes (plus their
    // rarity beams), enemies and the wizard share one list so overlapping art
    // layers naturally. Beams rise from the chest in depth order so a wizard
    // standing in front of a chest occludes the beam instead of being covered.
    const scene = world.beginScene(cx, cy, vw, vh);
    if (lootSys) lootSys.collectDrawables(scene, camera, vw, vh);
    if (combat) combat.collectEnemies(scene, camera, vw, vh);
    if (player) {
      player._draw = 'player';
      player._sortY = player.y;
      scene.push(player);
    }
    scene.sort(sortScene);
    for (let i = 0; i < scene.length; i++) {
      const e = scene[i];
      if (e._draw === 'prop') world.drawProp(ctx, e);
      else if (e._draw === 'loot' && lootSys) lootSys.drawEntity(ctx, e, state.time);
      else if (e._draw === 'beam' && lootSys) lootSys.drawBeamEntity(ctx, e.con, state.time);
      else if (e._draw === 'enemy' && combat) combat.drawEnemyEntity(ctx, e, state.time);
      else if (e._draw === 'player') e.draw(ctx);
    }

    if (combat) combat.drawProjectiles(ctx);
    if (combat) combat.drawEffects(ctx, state.time);
    if (combat) combat.drawEnemyOverlays(ctx, state.time, zoom);
    if (combat) combat.drawSplats(ctx, state.time, zoom, ox, oy, W, H);
    if (lootSys) lootSys.drawOverlay(ctx, state.time, camera, W, H);
    RS.Render.drawFloats(ctx, zoom, combat);
    ctx.restore();
    if (RS.LootVis && RS.LootVis.drawWorldOverlay) RS.LootVis.drawWorldOverlay(ctx, W, H, camera, state.time, lootSys, player, world);

    const px = player.x * zoom + ox, py = player.y * zoom + oy;
    fogLights.length = 0;
    if (combat) {
      const shots = combat.projectiles;
      for (let i = 0; i < shots.length; i++) {
        const b = shots[i];
        if (!b.active || b.owner !== 0 || !FIRE_SPELL_NAMES[b.spell]) continue;
        fogLights.push(b.x * zoom + ox, b.y * zoom + oy, 96 * zoom);
      }
      const fxList = combat.fx;
      for (let i = 0; i < fxList.length; i++) {
        const fx = fxList[i];
        if (fx.type !== 'fireImpact') continue;
        const f = U.clamp(fx.t / fx.life, 0, 1);
        const r = (70 * (fx.scale || 0.95) * (1 - f * 0.35)) * zoom;
        fogLights.push(fx.x * zoom + ox, fx.y * zoom + oy, r);
      }
    }
    RS.Render.drawFog(ctx, W, H, dpr, px, py, player.angle, state.time, fogLights,
      indoor ? 0.60 : undefined);
    RS.Render.drawFireGlows(ctx, W, H, dpr, world, camera, ox, oy, state.time, zoom);
    RS.Render.drawLandmarkFx(ctx, W, H, dpr, world, camera, ox, oy, state.time, zoom);
    if (RS.WorldLife && RS.WorldLife.drawWorldMarkers) RS.WorldLife.drawWorldMarkers(ctx, W, H, camera, state.time);
      if (RS.Followers && RS.Followers.draw2D) RS.Followers.draw2D(ctx, W, H, camera, state.time);
    if (RS.WorldLife && RS.WorldLife.drawWeatherOverlay) RS.WorldLife.drawWeatherOverlay(ctx, W, H, state.time);
    if (RS.RaidEvents && RS.RaidEvents.drawWorldMarkers) RS.RaidEvents.drawWorldMarkers(ctx, W, H, camera, state.time);
    RS.Render.drawAtmosphere(ctx, W, H, px, py, player.angle, state.time);
    RS.Render.drawVignette(ctx, W, H);
    if (hudVisible) RS.Render.drawDamageOverlay(ctx, W, H, camera, player, state.time);
    if (hudVisible) {
      RS.Render.drawHudOverlay(ctx, W, H, dpr, raid, player, camera, input, state.time, world);
    }
  }

  let resizeRaf = 0;
  function onResize() {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(function () {
      resizeRaf = 0;
      resize();
    });
  }

  // ---------------------------------------------------------------- loop
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000;
    last = now;
    if (!(dt > 0)) dt = 0.016;
    if (dt > 0.05) dt = 0.05;
    state.time += dt;

    let skillsDone = false;
    if (state.screen === 'title' || state.screen === 'base') {
      renderTitle(dt);
    } else if (state.screen === 'raid') {
      updateRaid(dt);
      // Flush XP popups before drawing combat floats so the float layout can
      // steer clear of newly spawned popups on the same frame (not one frame
      // late).
      if (RS.Skills) {
        const raidActive = state.screen === 'raid';
        const paused = raidActive && (RS.LootUI.isOpen() || RS.Pause.isOpen() || (RS.Settings && RS.Settings.isOpen()) || (RS.Discovery && RS.Discovery.isMapOpen()) || RS.UI.isPortraitLocked());
        RS.Skills.update(dt, {
          W: W, H: H,
          player: raidActive ? player : null,
          camera: raidActive ? camera : null,
          combat: raidActive ? combat : null,
          touch: input ? input.isTouchUI() : false,
          inRaid: raidActive,
          canPopup: raidActive && !paused && !!player && player.alive && !!raid && raid.state === 'active',
        });
        skillsDone = true;
      }
      if (state.screen === 'raid') renderRaid(true);
      else renderRaid(false);
    } else if (state.screen === 'result') {
      renderRaid(false);
    }

    // Skills: XP popups, level-up banners, and throttled saves run on every screen.
    if (RS.Skills && !skillsDone) {
      const raidActive = state.screen === 'raid';
      const paused = raidActive && (RS.LootUI.isOpen() || RS.Pause.isOpen() || (RS.Settings && RS.Settings.isOpen()) || (RS.Discovery && RS.Discovery.isMapOpen()) || RS.UI.isPortraitLocked());
      RS.Skills.update(dt, {
        W: W, H: H,
        player: raidActive ? player : null,
        camera: raidActive ? camera : null,
        combat: raidActive ? combat : null,
        touch: input ? input.isTouchUI() : false,
        inRaid: raidActive,
        canPopup: raidActive && !paused && !!player && player.alive && !!raid && raid.state === 'active',
      });
    }
  }

  // ---------------------------------------------------- touch / PWA plumbing
  // iOS Safari ignores the viewport meta for pinch-zoom and double-tap zoom in
  // some contexts, so also suppress gesture events, long-press callouts and
  // multi-touch pinch scroll at the document level. Single-finger scrolling in
  // the menu lists is preserved through CSS `touch-action: pan-y` containers.
  function suppressTouchGestures() {
    const doc = document;
    const stop = function (e) { e.preventDefault(); };
    doc.addEventListener('gesturestart', stop, { passive: false });
    doc.addEventListener('gesturechange', stop, { passive: false });
    doc.addEventListener('gestureend', stop, { passive: false });
    doc.addEventListener('contextmenu', stop);
    doc.addEventListener('dblclick', stop);
    doc.addEventListener('touchstart', function (e) {
      if (e.touches && e.touches.length > 1) e.preventDefault();
    }, { passive: false });
    doc.addEventListener('touchmove', function (e) {
      if (e.touches && e.touches.length > 1) e.preventDefault();
    }, { passive: false });
  }

  // iOS requires the AudioContext to be created/resumed inside a user gesture.
  // Unlock on the first tap, click or key press, and again when the tab wakes.
  function wireAudioUnlock() {
    const unlock = function () { RS.Audio.unlock(); };
    window.addEventListener('pointerdown', unlock, { passive: true, once: true });
    window.addEventListener('touchstart', unlock, { passive: true, once: true });
    window.addEventListener('keydown', unlock, { once: true });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) RS.Audio.unlock();
    });
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    try {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
        api.swRegistration = reg;
      }).catch(function () {
        // Registration is optional (e.g. file:// or insecure context).
        api.swRegistration = null;
      });
    } catch (err) {
      api.swRegistration = null;
    }
  }

  // ----------------------------------------------------------------- init
  function init() {
    RS.Save.load();
    RS.Skills.init();
    api.skills = RS.Skills;
    api.crafting = RS.Crafting;
    RS.UI.init();
    if (RS.Discovery && RS.Discovery.init) RS.Discovery.init();
    RS.LootUI.init();
    RS.Settings.init();
    RS.Pause.init();
    RS.Audio.applySettings();
    wireAudioUnlock();
    if (RS.Alchemy && RS.Alchemy.init) RS.Alchemy.init();
    RS.Home.init();
    if (RS.Front && RS.Front.init) RS.Front.init({ goHome: goHome, deploy: deploy });
    input = new RS.Input(canvas);
    api.input = input;
    api.deploy = deploy;
    api.debugTeleport = debugTeleport;
    api.enterDungeon = enterDungeon;
    api.isRaidDungeonUnlocked = isRaidDungeonUnlocked;
    api.exitDungeon = exitDungeon;
    api.debugEnterDungeon = debugEnterDungeon;
    api.debugExitDungeon = debugExitDungeon;
    api.dungeons = RS.Dungeons;
    if (RS.Discovery) {
      api.discovery = RS.Discovery;
      api.openWorldMap = RS.Discovery.openMap;
      api.closeWorldMap = RS.Discovery.closeMap;
      api.isWorldMapOpen = RS.Discovery.isMapOpen;
      api.toggleWorldMap = RS.Discovery.toggleMap;
    }
    api.goHome = goHome;
    api.goTitle = goTitle;
    api.returnToTitle = returnToTitle;
    api.UI = RS.UI;
    api.onboarding = RS.Onboarding;
    RS.UI.onAbility = function (id) {
      if (state.screen === 'raid' && player && player.alive && input) input.queueAbility(id);
    };
    RS.UI.onAbilityPress = function (id, node, e) {
      if (state.screen === 'raid' && player && player.alive && input) input.startAbilityDrag(id, node, e);
    };
    RS.UI.onPrayer = function () {
      if (state.screen === 'raid' && player && player.alive && input) input.prayerPressed = true;
    };
    RS.UI.onPack = function () {
      if (state.screen === 'raid' && lootSys && player && player.alive) RS.LootUI.openBackpack(lootSys);
    };
    RS.UI.onInteract = function () {
      if (state.screen !== 'raid' || !lootSys || !player?.alive || RS.UI.hubServiceOpen()) return;
      const service = nearbyService();
      if (service) talkToService(service);
      else lootSys.tryInteract();
    };
    RS.UI.onHeal = function () {
      if (state.screen === 'raid' && lootSys && player && player.alive) lootSys.tryHeal();
    };
    RS.LootUI.onClose = function () {
      if (input) input.reset();
    };
    RS.Pause.onOpen = function () { RS.UI.closeZones(); if (input) input.reset(); };
    RS.Pause.onClose = function () { if (input) input.reset(); };
    RS.Pause.canOpen = function () {
      return state.screen === 'raid' && !RS.UI.isPortraitLocked() && !(RS.LootUI && RS.LootUI.isOpen()) && !(RS.Settings && RS.Settings.isOpen()) && !(RS.Discovery && RS.Discovery.isMapOpen());
    };
    RS.Pause.isTouch = function () { return input ? input.isTouchUI() : false; };
    RS.Pause.getInfo = function () {
      if (!raid || !player || !lootSys || !lootSys.inv) return null;
      return {
        timeLeft: raid.timeLeft,
        kills: raid.kills,
        value: lootSys.inv.carriedValue(),
      };
    };
    RS.Pause.onAbandon = function () {
      if (state.screen === 'raid' && raid && raid.state === 'active') {
        raid.fail('mia');
      }
    };
    RS.Home.onDeploy = function () {
      if (RS.Front) {
        RS.Front.open();
        setScreen('select');
      } else {
        deploy({ strict: true });
      }
    };
    RS.Home.onTitle = function () { goTitle(); };

    if (RS.Scene3D && RS.Scene3D.init) RS.Scene3D.init();
    resize();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', function () {
      updatePortraitLock();
      setTimeout(function () { resize(); updatePortraitLock(); }, 80);
    });
    if (window.matchMedia) {
      const portraitQuery = window.matchMedia('(orientation: portrait)');
      if (portraitQuery.addEventListener) {
        portraitQuery.addEventListener('change', updatePortraitLock);
      } else if (portraitQuery.addListener) {
        portraitQuery.addListener(updatePortraitLock);
      }
    }

    wireOrientationLock();
    suppressTouchGestures();
    registerServiceWorker();

    RS.UI.el.deploy.addEventListener('click', function () {
      RS.Audio.unlock();
      goHome();
    });
    RS.UI.el.resultReturn.addEventListener('click', goHome);
    RS.UI.el.resultRedeploy.addEventListener('click', function () {
      RS.Audio.unlock();
      // Redeploy uses the current loadout when valid; otherwise deploy()'s
      // non-strict fallback equips a spare stash weapon or emergency issue.
      const frontState = RS.Front && RS.Front.state ? RS.Front.state : null;
      deploy(frontState ? { region: frontState.regionId, modifier: frontState.modifierId, contractId: frontState.contractId, spawnId: frontState.spawnId } : undefined);
    });
    // 35extraction — delegated next-realm plan click on the result debrief.
    // Live revalidation only: current result screen, current terminal summary,
    // the offered id, native gate still legal, region still unexplored with no
    // known landmark. Then reuse the real chooser lifecycle and focus via the
    // scoped RS.Front helper — never a deploy, and bound exactly once.
    if (RS.UI.el.resultExpedition) {
      RS.UI.el.resultExpedition.addEventListener('click', function (e) {
        const t = e && e.target;
        const btn = t && t.closest ? t.closest('[data-realm-plan]') : null;
        const id = btn && btn.getAttribute ? btn.getAttribute('data-realm-plan') : null;
        if (!id) return;
        if (state.screen !== 'result' || api.lastOutcome !== 'extracted' ||
            raid?.state !== 'extracted' || raid.outcome !== 'extracted' ||
            !realmPlanSummary || api.lastSummary !== realmPlanSummary || RS.Save.txOpen() !== false) return;
        const plans = realmPlanSummary.newRealmPlans;
        if (!Array.isArray(plans)) return;
        let known = false;
        for (let i = 0; i < plans.length; i++) if (plans[i] && plans[i].id === id) { known = true; break; }
        if (!known) return;
        if (!RS.ContinentRuntime || !RS.ContinentRuntime.getProfile || !RS.ContinentRuntime.getProfile(id)) return;
        const g = RS.ContinentRuntime.gate(id);
        if (!g || g.ok !== true) return;
        if (RS.Save.getExplored && RS.Save.getExplored(id)) return;
        const def = RS.ContinentData && RS.ContinentData.getRegion ? RS.ContinentData.getRegion(id) : null;
        const landmarkId = def && def.landmark ? def.landmark.id : null;
        if (landmarkId && RS.Save.isDiscovered && RS.Save.isDiscovered('landmark:' + landmarkId)) return;
        if (!RS.Front) return;
        if (!RS.Front.isOpen()) RS.Front.open();
        if (RS.Front.focusRegion && RS.Front.focusRegion(id) === true) setScreen('select');
      });
    }

    const emoteBtn = document.getElementById('skillcape-emote-btn');
    if (emoteBtn) {
      emoteBtn.addEventListener('click', function () {
        if (mode === 'raid' && player && RS.Enchanting) RS.Enchanting.triggerSkillcapeEmote(player);
      });
    }
    window.addEventListener('keydown', function (e) {
      if (e.code === 'KeyV' && mode === 'raid' && player && RS.Enchanting && !e.repeat) {
        RS.Enchanting.triggerSkillcapeEmote(player);
      }
      if (e.code !== 'Enter') return;
      if (e.target && e.target.tagName === 'BUTTON') return;
      if (state.screen === 'title') {
        e.preventDefault();
        RS.Audio.unlock();
        goHome();
      } else if (state.screen === 'result') {
        e.preventDefault();
        goHome();
      }
    });

    if (RS.LootVis && RS.LootVis.init) RS.LootVis.init();
    RS.UI.updateTitleCareer();
    RS.UI.showScreen('title');

    // Painted art assets must be decoded before the pre-rendered world canvas
    // is baked (scatter decals and prop sprites read from the asset pack).
    // If a file fails to load the loader resolves anyway and the procedural
    // fallbacks keep the game playable.
    function startLoop() {
      titleWorld = RS.World.generate(0xC0FFEE);
      api.titleWorld = titleWorld;
      titleCam = new RS.Camera();
      titleZones = RS.ZONES.map(function (z) {
        return {
          id: z.id, code: z.code, name: z.name, x: z.x, y: z.y, radius: z.radius,
          progress: 0, inside: false, open: true, opensAfter: 0, openAt: 0,
        };
      });
      if (RS.Scene3D && RS.Scene3D.setWorld) RS.Scene3D.setWorld(titleWorld);
      resize();
      last = performance.now();
      requestAnimationFrame(frame);
    }
    if (RS.Assets && RS.Assets.load) {
      RS.Assets.load().then(startLoop, startLoop);
    } else {
      startLoop();
    }
  }

  init();
})();
