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
  };

  let titleWorld = null;
  let titleCam = null;
  let titleZones = null;
  let world = null;
  let player = null;
  let camera = null;
  let raid = null;
  let combat = null;
  let input = null;
  let last = 0;

  const api = { screen: 'title', state: state };
  window.__game = api;

  function setScreen(name) {
    state.screen = name;
    api.screen = name;
    RS.UI.showScreen(name);
  }

  function resize() {
    W = Math.max(1, window.innerWidth || 375);
    H = Math.max(1, window.innerHeight || 667);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    RS.Render.resize(W, H, dpr);
  }

  // ---------------------------------------------------------------- flow
  function deploy() {
    if (state.screen === 'raid') return;
    RS.Audio.unlock();
    RS.Audio.click();
    RS.Audio.deploy();

    const seed = ((Math.random() * 0xffffffff) >>> 0) || 1;
    world = RS.World.generate(seed);
    player = new RS.Player(world.spawn.x, world.spawn.y);
    camera = new RS.Camera();
    camera.snap(player.x, player.y);
    camera.clampTo(world, W, H);
    raid = new RS.Raid();
    combat = new RS.Combat(world, player, raid, camera, seed);
    combat.onKill = function (enemy) {
      raid.kills += 1;
      player.kills += 1;
    };
    combat.onPlayerHit = function (dmg, sx, sy) {
      // small extra feedback is handled inside the combat module
    };

    state.lastBeep = 0;
    state.zonesWereInside = raid.zones.map(function () { return false; });
    input.reset();
    RS.Render.resetParticles();

    api.world = world;
    api.player = player;
    api.camera = camera;
    api.raid = raid;
    api.combat = combat;
    api.seed = seed;

    RS.UI.resetCache();
    setScreen('raid');
    RS.UI.updateHud(raid, player, world, camera, W, H, state.time, combat);
    RS.UI.showHint(
      input.isTouchUI()
        ? 'Left thumb: move  ·  Right thumb: aim & fire  ·  Reload to stay loaded'
        : 'WASD: move  ·  Mouse: aim  ·  Click: fire  ·  R: reload',
      8
    );
    RS.Audio.ambientStart();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }

  function returnToTitle() {
    RS.Audio.click();
    RS.Audio.ambientStop();
    input.reset();
    RS.Render.resetParticles();
    setScreen('title');
    RS.UI.updateTitleCareer();
  }

  function finishRaid() {
    const outcome = raid.state;
    RS.Audio.ambientStop();
    const stats = {
      distanceM: raid.distanceMeters(),
      timeLeft: raid.timeLeft,
      kills: raid.kills,
    };
    const saveData = RS.Save.recordRaid(outcome, stats);
    RS.UI.showResult(outcome, raid, saveData);
    setScreen('result');
    api.lastOutcome = outcome;
    if (outcome === 'extracted') RS.Audio.extracted();
    else if (outcome === 'killed') RS.Audio.kia();
    else RS.Audio.mia();
  }

  // -------------------------------------------------------------- update
  function onStep(p) {
    RS.Audio.step();
    const s = Math.max(1, p.speed);
    RS.Render.spawnDust(
      p.x - (p.vx / s) * 12 + (Math.random() - 0.5) * 8,
      p.y - (p.vy / s) * 12 + (Math.random() - 0.5) * 8,
      p.vx / s, p.vy / s
    );
  }

  function updateRaid(dt) {
    camera.update(dt, player, player.angle, CFG.camera.lookAhead, world, W, H);
    player.update(dt, input, world, camera, W, H, onStep);
    combat.update(dt, input);
    raid.update(dt, player);

    // zone enter bursts
    for (let i = 0; i < raid.zones.length; i++) {
      const z = raid.zones[i];
      if (z.inside && !state.zonesWereInside[i]) RS.Render.burstEmbers(z.x, z.y, 10);
      state.zonesWereInside[i] = z.inside;
    }

    // extraction countdown beeps
    const prog = raid.activeZone ? raid.activeZone.progress : 0;
    const beat = Math.floor(prog / 0.5 + 1e-6);
    if (prog > 0.001 && beat > state.lastBeep) RS.Audio.extractTick();
    state.lastBeep = prog > 0.001 ? beat : 0;

    RS.Render.updateParticles(dt, raid, state.time);
    RS.UI.tick(dt);

    if (raid.state !== 'active') {
      finishRaid();
      return;
    }
    RS.UI.updateHud(raid, player, world, camera, W, H, state.time, combat);
  }

  // -------------------------------------------------------------- render
  function renderTitle(dt) {
    state.titleTime += dt;
    titleCam.drift(state.titleTime, titleWorld, W, H);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070b10';
    ctx.fillRect(0, 0, W, H);
    const cx = titleCam.x, cy = titleCam.y;
    ctx.save();
    ctx.translate(W / 2 - cx, H / 2 - cy);
    titleWorld.draw(ctx, cx, cy, W, H);
    RS.Render.drawZones(ctx, { zones: titleZones, activeZone: null }, state.time);
    ctx.restore();
    RS.Render.drawVignette(ctx, W, H);
  }

  function renderRaid(hudVisible) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070b10';
    ctx.fillRect(0, 0, W, H);
    const cx = camera.x + camera.shakeX, cy = camera.y + camera.shakeY;
    const ox = W / 2 - cx, oy = H / 2 - cy;
    ctx.save();
    ctx.translate(ox, oy);
    world.draw(ctx, cx, cy, W, H);
    RS.Render.drawZones(ctx, raid, state.time);
    if (combat) combat.drawTelegraphs(ctx, state.time);
    RS.Render.drawParticles(ctx, state.time);
    if (combat) combat.drawEnemies(ctx, state.time);
    if (combat) combat.drawBullets(ctx);
    player.draw(ctx);
    RS.Render.drawFloats(ctx);
    ctx.restore();
    RS.Render.drawFog(ctx, W, H, dpr, player.x + ox, player.y + oy);
    RS.Render.drawVignette(ctx, W, H);
    if (hudVisible) RS.Render.drawDamageOverlay(ctx, W, H, camera, player, state.time);
    if (hudVisible) {
      RS.Render.drawHudOverlay(ctx, W, H, dpr, raid, player, camera, input, state.time);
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

    if (state.screen === 'title') {
      renderTitle(dt);
    } else if (state.screen === 'raid') {
      updateRaid(dt);
      if (state.screen === 'raid') renderRaid(true);
      else renderRaid(false);
    } else if (state.screen === 'result') {
      renderRaid(false);
    }
  }

  // ----------------------------------------------------------------- init
  function init() {
    RS.Save.load();
    RS.UI.init();
    input = new RS.Input(canvas);
    api.input = input;
    api.deploy = deploy;
    api.returnToTitle = returnToTitle;
    RS.UI.onReload = function () { input.requestReload(); };
    api.titleWorld = titleWorld = RS.World.generate(0xC0FFEE);
    titleCam = new RS.Camera();
    titleZones = RS.ZONES.map(function (z) {
      return { id: z.id, code: z.code, name: z.name, x: z.x, y: z.y, radius: z.radius, progress: 0, inside: false };
    });
    resize();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', function () { setTimeout(resize, 80); });

    RS.UI.el.deploy.addEventListener('click', deploy);
    RS.UI.el.resultReturn.addEventListener('click', returnToTitle);
    RS.UI.el.resultRedeploy.addEventListener('click', deploy);

    window.addEventListener('keydown', function (e) {
      if (e.code !== 'Enter') return;
      if (e.target && e.target.tagName === 'BUTTON') return;
      if (state.screen === 'title' || state.screen === 'result') {
        e.preventDefault();
        deploy();
      }
    });

    RS.UI.updateTitleCareer();
    RS.UI.showScreen('title');

    last = performance.now();
    requestAnimationFrame(frame);
  }

  init();
})();
