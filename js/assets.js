// Raidscape — art pack loader: manifest metadata, async image loading, anchored sprites,
// animation strip playback and additive FX helpers. Loaded before the game boots so the
// world, characters, loot and spells can all draw the painted Raidscape art pack.
(function () {
  const RS = window.RS = window.RS || {};
  const BASE = 'assets/art/';

  const ASSET_LIST = [
    {key:'tiles/ground-mossy-grass', file:'tiles/ground-mossy-grass.png', w:512, h:512, type:'tile'},
    {key:'tiles/ground-dirt-path', file:'tiles/ground-dirt-path.png', w:512, h:512, type:'tile'},
    {key:'tiles/ground-flagstone', file:'tiles/ground-flagstone.png', w:512, h:512, type:'tile'},
    {key:'props/ruin-wall-long', file:'props/ruin-wall-long.png', w:512, h:398, anchor:[255,396], type:'prop'},
    {key:'props/ruin-wall-corner', file:'props/ruin-wall-corner.png', w:398, h:512, anchor:[198,511], type:'prop'},
    {key:'props/ruin-wall-low', file:'props/ruin-wall-low.png', w:448, h:397, anchor:[223,396], type:'prop'},
    {key:'props/ruin-pillar-tall', file:'props/ruin-pillar-tall.png', w:191, h:448, anchor:[94,446], type:'prop'},
    {key:'props/ruin-pillar-short', file:'props/ruin-pillar-short.png', w:287, h:384, anchor:[139,383], type:'prop'},
    {key:'props/tree-pine', file:'props/tree-pine.png', w:225, h:512, anchor:[115,511], type:'prop'},
    {key:'props/tree-pine-2', file:'props/tree-pine-2.png', w:286, h:512, anchor:[145,510], type:'prop'},
    {key:'props/tree-oak', file:'props/tree-oak.png', w:512, h:496, anchor:[262,494], type:'prop'},
    {key:'props/tree-dead', file:'props/tree-dead.png', w:377, h:448, anchor:[187,446], type:'prop'},
    {key:'props/bush-round', file:'props/bush-round.png', w:320, h:313, anchor:[158,312], type:'prop'},
    {key:'props/grass-clump-tall', file:'props/grass-clump-tall.png', w:313, h:320, anchor:[150,318], type:'prop'},
    {key:'props/fern-clump', file:'props/fern-clump.png', w:320, h:304, anchor:[148,302], type:'prop'},
    {key:'props/flowers-white-patch', file:'props/flowers-white-patch.png', w:256, h:166, anchor:[135,165], type:'prop'},
    {key:'props/flowers-purple-patch', file:'props/flowers-purple-patch.png', w:256, h:209, anchor:[135,208], type:'prop'},
    {key:'props/campfire-stone-ring', file:'props/campfire-stone-ring.png', w:256, h:238, anchor:[127,236], type:'prop'},
    {key:'props/treasure-chest-open', file:'props/treasure-chest-open.png', w:271, h:288, anchor:[161,287], type:'prop'},
    {key:'props/treasure-chest-loot-beams', file:'props/treasure-chest-loot-beams.png', w:366, h:384, anchor:[218,383], type:'prop'},
    {key:'props/brazier', file:'props/brazier.png', w:209, h:320, anchor:[104,319], type:'prop'},
    {key:'chars/wizard-idle', file:'chars/wizard-idle.png', w:202, h:256, anchor:[79,254], type:'character'},
    {key:'chars/skeleton-warrior-idle', file:'chars/skeleton-warrior-idle.png', w:172, h:256, anchor:[114,255], type:'character'},
    {key:'chars/skeleton-champion-idle', file:'chars/skeleton-champion-idle.png', w:244, h:256, anchor:[97,255], type:'character'},
    {key:'chars/goblin-idle', file:'chars/goblin-idle.png', w:167, h:224, anchor:[95,223], type:'character'},
    {key:'chars/zombie-idle', file:'chars/zombie-idle.png', w:104, h:256, anchor:[50,255], type:'character'},
    {key:'props/rocks-mossy-boulders', file:'props/rocks-mossy-boulders.png', w:309, h:320, anchor:[164,318], type:'prop'},
    {key:'props/flowers-wild-meadow', file:'props/flowers-wild-meadow.png', w:256, h:184, anchor:[131,182], type:'prop'},
    {key:'props/decals/decal-flowers-mixed-01', file:'props/decals/decal-flowers-mixed-01.png', w:128, h:100, anchor:[61,98], type:'decal'},
    {key:'props/decals/decal-flowers-mixed-02', file:'props/decals/decal-flowers-mixed-02.png', w:128, h:98, anchor:[66,96], type:'decal'},
    {key:'props/decals/decal-flowers-mixed-03', file:'props/decals/decal-flowers-mixed-03.png', w:128, h:95, anchor:[59,93], type:'decal'},
    {key:'props/decals/decal-flowers-mixed-04', file:'props/decals/decal-flowers-mixed-04.png', w:128, h:90, anchor:[65,88], type:'decal'},
    {key:'props/decals/decal-flowers-mixed-05', file:'props/decals/decal-flowers-mixed-05.png', w:128, h:94, anchor:[65,92], type:'decal'},
    {key:'props/decals/decal-flowers-mixed-06', file:'props/decals/decal-flowers-mixed-06.png', w:128, h:95, anchor:[66,93], type:'decal'},
    {key:'props/decals/decal-flowers-mixed-07', file:'props/decals/decal-flowers-mixed-07.png', w:128, h:94, anchor:[62,92], type:'decal'},
    {key:'props/decals/decal-flowers-mixed-08', file:'props/decals/decal-flowers-mixed-08.png', w:128, h:95, anchor:[62,93], type:'decal'},
    {key:'props/decals/decal-flowers-mixed-09', file:'props/decals/decal-flowers-mixed-09.png', w:128, h:92, anchor:[62,90], type:'decal'},
    {key:'props/decals/decal-flowers-mixed-10', file:'props/decals/decal-flowers-mixed-10.png', w:128, h:99, anchor:[64,97], type:'decal'},
    {key:'props/decals/decal-flowers-mixed-11', file:'props/decals/decal-flowers-mixed-11.png', w:128, h:97, anchor:[66,95], type:'decal'},
    {key:'props/decals/decal-flowers-mixed-12', file:'props/decals/decal-flowers-mixed-12.png', w:128, h:100, anchor:[61,98], type:'decal'},
    {key:'props/decals/decal-flowers-white-01', file:'props/decals/decal-flowers-white-01.png', w:128, h:95, anchor:[60,93], type:'decal'},
    {key:'props/decals/decal-flowers-white-02', file:'props/decals/decal-flowers-white-02.png', w:128, h:88, anchor:[62,86], type:'decal'},
    {key:'props/decals/decal-flowers-white-03', file:'props/decals/decal-flowers-white-03.png', w:128, h:81, anchor:[58,79], type:'decal'},
    {key:'props/decals/decal-flowers-white-04', file:'props/decals/decal-flowers-white-04.png', w:128, h:90, anchor:[57,88], type:'decal'},
    {key:'props/decals/decal-flowers-white-05', file:'props/decals/decal-flowers-white-05.png', w:128, h:98, anchor:[58,96], type:'decal'},
    {key:'props/decals/decal-flowers-white-06', file:'props/decals/decal-flowers-white-06.png', w:128, h:86, anchor:[58,84], type:'decal'},
    {key:'props/decals/decal-flowers-white-07', file:'props/decals/decal-flowers-white-07.png', w:128, h:82, anchor:[66,80], type:'decal'},
    {key:'props/decals/decal-flowers-white-08', file:'props/decals/decal-flowers-white-08.png', w:128, h:87, anchor:[61,85], type:'decal'},
    {key:'props/decals/decal-flowers-white-09', file:'props/decals/decal-flowers-white-09.png', w:128, h:81, anchor:[62,79], type:'decal'},
    {key:'props/decals/decal-flowers-white-10', file:'props/decals/decal-flowers-white-10.png', w:128, h:103, anchor:[61,101], type:'decal'},
    {key:'props/decals/decal-flowers-white-11', file:'props/decals/decal-flowers-white-11.png', w:128, h:93, anchor:[64,91], type:'decal'},
    {key:'props/decals/decal-flowers-white-12', file:'props/decals/decal-flowers-white-12.png', w:128, h:93, anchor:[62,91], type:'decal'},
    {key:'props/decals/decal-grass-tuft-01', file:'props/decals/decal-grass-tuft-01.png', w:128, h:108, anchor:[62,106], type:'decal'},
    {key:'props/decals/decal-grass-tuft-02', file:'props/decals/decal-grass-tuft-02.png', w:128, h:122, anchor:[61,120], type:'decal'},
    {key:'props/decals/decal-grass-tuft-03', file:'props/decals/decal-grass-tuft-03.png', w:128, h:114, anchor:[63,111], type:'decal'},
    {key:'props/decals/decal-grass-tuft-04', file:'props/decals/decal-grass-tuft-04.png', w:128, h:103, anchor:[56,101], type:'decal'},
    {key:'props/decals/decal-grass-tuft-05', file:'props/decals/decal-grass-tuft-05.png', w:128, h:108, anchor:[63,106], type:'decal'},
    {key:'props/decals/decal-grass-tuft-06', file:'props/decals/decal-grass-tuft-06.png', w:128, h:102, anchor:[68,100], type:'decal'},
    {key:'props/decals/decal-grass-tuft-07', file:'props/decals/decal-grass-tuft-07.png', w:128, h:91, anchor:[68,89], type:'decal'},
    {key:'props/decals/decal-grass-tuft-08', file:'props/decals/decal-grass-tuft-08.png', w:128, h:100, anchor:[63,98], type:'decal'},
    {key:'props/decals/decal-grass-tuft-09', file:'props/decals/decal-grass-tuft-09.png', w:128, h:103, anchor:[60,101], type:'decal'},
    {key:'props/decals/decal-grass-tuft-10', file:'props/decals/decal-grass-tuft-10.png', w:128, h:100, anchor:[63,97], type:'decal'},
    {key:'props/decals/decal-grass-tuft-11', file:'props/decals/decal-grass-tuft-11.png', w:128, h:95, anchor:[69,93], type:'decal'},
    {key:'props/decals/decal-grass-tuft-12', file:'props/decals/decal-grass-tuft-12.png', w:128, h:100, anchor:[60,97], type:'decal'},
  ];

  const ANIM_LIST = [
    {name:'wizard-idle', file:'anims/wizard-idle.png', frames:4, cell_w:157, cell_h:205, anchor:[72,201], fps:9, loop:true, blend:'normal'},
    {name:'wizard-walk-back', file:'anims/wizard-walk-back.png', frames:4, cell_w:150, cell_h:204, anchor:[71,199], fps:8, loop:true, blend:'normal'},
    {name:'wizard-walk-front', file:'anims/wizard-walk-front.png', frames:4, cell_w:126, cell_h:201, anchor:[52,197], fps:8, loop:true, blend:'normal'},
    {name:'wizard-walk-right', file:'anims/wizard-walk-right.png', frames:4, cell_w:163, cell_h:207, anchor:[75,203], fps:8, loop:true, blend:'normal'},
    {name:'wizard-walk-left', file:'anims/wizard-walk-left.png', frames:4, cell_w:163, cell_h:207, anchor:[86,203], fps:8, loop:true, blend:'normal'},
    {name:'wizard-cast', file:'anims/wizard-cast.png', frames:4, cell_w:186, cell_h:210, anchor:[82,204], fps:9, loop:false, blend:'normal'},
    {name:'wizard-melee', file:'anims/wizard-melee.png', frames:4, cell_w:227, cell_h:203, anchor:[91,199], fps:9, loop:false, blend:'normal'},
    {name:'wizard-hit', file:'anims/wizard-hit.png', frames:2, cell_w:164, cell_h:206, anchor:[77,201], fps:9, loop:false, blend:'normal'},
    {name:'wizard-death', file:'anims/wizard-death.png', frames:5, cell_w:231, cell_h:215, anchor:[110,201], fps:9, loop:false, blend:'normal'},
    {name:'skeleton-warrior-walk-front', file:'anims/skeleton-warrior-walk-front.png', frames:4, cell_w:131, cell_h:168, anchor:[77,164], fps:8, loop:true, blend:'normal'},
    {name:'skeleton-warrior-walk-left', file:'anims/skeleton-warrior-walk-left.png', frames:4, cell_w:126, cell_h:171, anchor:[77,164], fps:8, loop:true, blend:'normal'},
    {name:'skeleton-warrior-walk-right', file:'anims/skeleton-warrior-walk-right.png', frames:4, cell_w:126, cell_h:171, anchor:[48,164], fps:8, loop:true, blend:'normal'},
    {name:'skeleton-warrior-attack', file:'anims/skeleton-warrior-attack.png', frames:4, cell_w:154, cell_h:179, anchor:[97,175], fps:9, loop:false, blend:'normal'},
    {name:'skeleton-warrior-hit', file:'anims/skeleton-warrior-hit.png', frames:2, cell_w:126, cell_h:167, anchor:[79,163], fps:9, loop:false, blend:'normal'},
    {name:'skeleton-warrior-death', file:'anims/skeleton-warrior-death.png', frames:5, cell_w:162, cell_h:169, anchor:[86,163], fps:9, loop:false, blend:'normal'},
    {name:'skeleton-champion-walk-front', file:'anims/skeleton-champion-walk-front.png', frames:4, cell_w:163, cell_h:177, anchor:[108,173], fps:8, loop:true, blend:'normal'},
    {name:'skeleton-champion-walk-left', file:'anims/skeleton-champion-walk-left.png', frames:4, cell_w:163, cell_h:178, anchor:[108,174], fps:8, loop:true, blend:'normal'},
    {name:'skeleton-champion-walk-right', file:'anims/skeleton-champion-walk-right.png', frames:4, cell_w:163, cell_h:178, anchor:[54,174], fps:8, loop:true, blend:'normal'},
    {name:'skeleton-champion-attack', file:'anims/skeleton-champion-attack.png', frames:4, cell_w:186, cell_h:197, anchor:[119,193], fps:9, loop:false, blend:'normal'},
    {name:'skeleton-champion-hit', file:'anims/skeleton-champion-hit.png', frames:2, cell_w:168, cell_h:179, anchor:[109,175], fps:9, loop:false, blend:'normal'},
    {name:'skeleton-champion-death', file:'anims/skeleton-champion-death.png', frames:5, cell_w:197, cell_h:180, anchor:[109,175], fps:9, loop:false, blend:'normal'},
    {name:'goblin-walk-front', file:'anims/goblin-walk-front.png', frames:4, cell_w:95, cell_h:141, anchor:[54,138], fps:8, loop:true, blend:'normal'},
    {name:'goblin-walk-left', file:'anims/goblin-walk-left.png', frames:4, cell_w:117, cell_h:142, anchor:[61,139], fps:8, loop:true, blend:'normal'},
    {name:'goblin-walk-right', file:'anims/goblin-walk-right.png', frames:4, cell_w:117, cell_h:142, anchor:[55,139], fps:8, loop:true, blend:'normal'},
    {name:'goblin-attack', file:'anims/goblin-attack.png', frames:4, cell_w:150, cell_h:163, anchor:[93,160], fps:9, loop:false, blend:'normal'},
    {name:'goblin-hit', file:'anims/goblin-hit.png', frames:2, cell_w:106, cell_h:143, anchor:[58,139], fps:9, loop:false, blend:'normal'},
    {name:'goblin-death', file:'anims/goblin-death.png', frames:5, cell_w:134, cell_h:146, anchor:[62,139], fps:9, loop:false, blend:'normal'},
    {name:'zombie-walk-front', file:'anims/zombie-walk-front.png', frames:4, cell_w:105, cell_h:187, anchor:[55,184], fps:8, loop:true, blend:'normal'},
    {name:'zombie-walk-left', file:'anims/zombie-walk-left.png', frames:4, cell_w:117, cell_h:188, anchor:[60,184], fps:8, loop:true, blend:'normal'},
    {name:'zombie-walk-right', file:'anims/zombie-walk-right.png', frames:4, cell_w:117, cell_h:188, anchor:[56,184], fps:8, loop:true, blend:'normal'},
    {name:'zombie-attack', file:'anims/zombie-attack.png', frames:4, cell_w:158, cell_h:198, anchor:[87,190], fps:9, loop:false, blend:'normal'},
    {name:'zombie-hit', file:'anims/zombie-hit.png', frames:2, cell_w:121, cell_h:188, anchor:[66,184], fps:9, loop:false, blend:'normal'},
    {name:'zombie-death', file:'anims/zombie-death.png', frames:5, cell_w:176, cell_h:197, anchor:[73,184], fps:9, loop:false, blend:'normal'},
    {name:'fx-fireball-loop', file:'anims/fx-fireball-loop.png', frames:4, cell_w:182, cell_h:94, anchor:[91,47], fps:9, loop:true, blend:'additive'},
    {name:'fx-fireball-impact', file:'anims/fx-fireball-impact.png', frames:3, cell_w:180, cell_h:174, anchor:[90,87], fps:9, loop:false, blend:'additive'},
    {name:'fx-lightning', file:'anims/fx-lightning.png', frames:4, cell_w:86, cell_h:364, anchor:[43,362], fps:9, loop:true, blend:'additive'},
    {name:'fx-levelup', file:'anims/fx-levelup.png', frames:5, cell_w:124, cell_h:224, anchor:[62,222], fps:9, loop:false, blend:'additive'},
    {name:'fx-lootbeam', file:'anims/fx-lootbeam.png', frames:4, cell_w:41, cell_h:264, anchor:[20,262], fps:9, loop:true, blend:'additive'},
  ];

  const byKey = {};
  const byName = {};
  const tintCache = {};
  let loadPromise = null;
  let ready = false;

  for (let i = 0; i < ASSET_LIST.length; i++) {
    const e = ASSET_LIST[i];
    e.img = null;
    byKey[e.key] = e;
  }
  for (let i = 0; i < ANIM_LIST.length; i++) {
    const a = ANIM_LIST[i];
    a.img = null;
    byName[a.name] = a;
  }

  function loadImage(file) {
    return new Promise(function (resolve) {
      const img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = BASE + file;
    });
  }

  function load() {
    if (loadPromise) return loadPromise;
    const jobs = [];
    for (let i = 0; i < ASSET_LIST.length; i++) {
      (function (e) {
        jobs.push(loadImage(e.file).then(function (img) { e.img = img; }));
      })(ASSET_LIST[i]);
    }
    for (let i = 0; i < ANIM_LIST.length; i++) {
      (function (a) {
        jobs.push(loadImage(a.file).then(function (img) { a.img = img; }));
      })(ANIM_LIST[i]);
    }
    loadPromise = Promise.all(jobs).then(function () {
      ready = true;
      return true;
    });
    return loadPromise;
  }

  function get(key) {
    return byKey[key] || null;
  }

  function getAnim(name) {
    return byName[name] || null;
  }

  function hasImage(key) {
    const a = byKey[key];
    return !!(a && a.img);
  }

  function hasAnim(name) {
    const a = byName[name];
    return !!(a && a.img);
  }

  function frameFor(a, opts) {
    if (opts && opts.frame !== undefined) {
      const f = opts.frame | 0;
      return f < 0 ? 0 : (f >= a.frames ? a.frames - 1 : f);
    }
    const t = (opts && opts.t) || 0;
    let f = Math.floor(t * a.fps);
    if (a.loop) {
      f = f % a.frames;
      if (f < 0) f += a.frames;
    } else {
      if (f >= a.frames) f = a.frames - 1;
      if (f < 0) f = 0;
    }
    return f;
  }

  // Draw a single-image asset (prop / character still) anchored at its base point.
  function drawAsset(ctx, key, x, y, scale, opts) {
    const a = byKey[key];
    if (!a || !a.img) return false;
    opts = opts || {};
    const s = scale || 1;
    const ax = a.anchor ? a.anchor[0] : a.w / 2;
    const ay = a.anchor ? a.anchor[1] : a.h;
    ctx.save();
    if (opts.alpha !== undefined) ctx.globalAlpha *= opts.alpha;
    if (opts.blend === 'lighter' || opts.blend === 'additive') ctx.globalCompositeOperation = 'lighter';
    ctx.translate(x, y);
    if (opts.rot) ctx.rotate(opts.rot);
    ctx.scale(s * (opts.flip ? -1 : 1), s);
    ctx.drawImage(a.img, 0, 0, a.w, a.h, -ax, -ay, a.w, a.h);
    ctx.restore();
    return true;
  }

  // Draw one frame of an animation strip anchored at its feet / effect centre.
  function drawAnim(ctx, name, x, y, opts) {
    const a = byName[name];
    if (!a || !a.img) return false;
    opts = opts || {};
    const f = frameFor(a, opts);
    const s = opts.scale || 1;
    ctx.save();
    if (opts.alpha !== undefined) ctx.globalAlpha *= opts.alpha;
    if (a.blend === 'additive' || opts.blend === 'lighter' || opts.blend === 'additive') {
      ctx.globalCompositeOperation = 'lighter';
    }
    ctx.translate(x, y);
    if (opts.rot) ctx.rotate(opts.rot);
    ctx.scale(s * (opts.flip ? -1 : 1), s);
    ctx.drawImage(a.img, f * a.cell_w, 0, a.cell_w, a.cell_h, -a.anchor[0], -a.anchor[1], a.cell_w, a.cell_h);
    ctx.restore();
    return true;
  }

  function tintedStrip(name, color) {
    const cacheKey = name + '|' + color;
    if (tintCache[cacheKey]) return tintCache[cacheKey];
    const a = byName[name];
    if (!a || !a.img) return null;
    const cv = document.createElement('canvas');
    cv.width = a.img.width;
    cv.height = a.img.height;
    const c = cv.getContext('2d');
    c.drawImage(a.img, 0, 0);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = color;
    c.fillRect(0, 0, cv.width, cv.height);
    tintCache[cacheKey] = cv;
    return cv;
  }

  // Draw an animation strip recoloured to a flat tint (used for rarity loot beams).
  function drawTintedAnim(ctx, name, color, x, y, opts) {
    const a = byName[name];
    const cv = tintedStrip(name, color);
    if (!a || !cv) return false;
    opts = opts || {};
    const f = frameFor(a, opts);
    const s = opts.scale || 1;
    ctx.save();
    if (opts.alpha !== undefined) ctx.globalAlpha *= opts.alpha;
    if (a.blend === 'additive' || opts.blend === 'lighter' || opts.blend === 'additive') {
      ctx.globalCompositeOperation = 'lighter';
    }
    ctx.translate(x, y);
    if (opts.rot) ctx.rotate(opts.rot);
    ctx.scale(s * (opts.flip ? -1 : 1), s);
    ctx.drawImage(cv, f * a.cell_w, 0, a.cell_w, a.cell_h, -a.anchor[0], -a.anchor[1], a.cell_w, a.cell_h);
    ctx.restore();
    return true;
  }

  // Build a cached sprite that keeps the painted shading and overlays a tint
  // silhouette only on the opaque pixels (source-atop), so the transparent
  // background stays clean.
  function shadedAnim(name, color, tintAlpha) {
    const cacheKey = 'shaded:' + name + '|' + color + '|' + tintAlpha;
    if (tintCache[cacheKey]) return tintCache[cacheKey];
    const a = byName[name];
    if (!a || !a.img) return null;
    const cv = document.createElement('canvas');
    cv.width = a.img.width;
    cv.height = a.img.height;
    const c = cv.getContext('2d');
    c.drawImage(a.img, 0, 0);
    const sil = tintedStrip(name, color);
    if (sil) {
      c.globalAlpha = tintAlpha;
      c.globalCompositeOperation = 'source-atop';
      c.drawImage(sil, 0, 0);
    }
    tintCache[cacheKey] = cv;
    return cv;
  }

  function shadedStill(key, color, tintAlpha) {
    const cacheKey = 'shaded-still:' + key + '|' + color + '|' + tintAlpha;
    if (tintCache[cacheKey]) return tintCache[cacheKey];
    const a = byKey[key];
    if (!a || !a.img) return null;
    const cv = document.createElement('canvas');
    cv.width = a.img.width;
    cv.height = a.img.height;
    const c = cv.getContext('2d');
    c.drawImage(a.img, 0, 0);
    c.globalAlpha = tintAlpha;
    c.globalCompositeOperation = 'source-atop';
    c.fillStyle = color;
    c.fillRect(0, 0, cv.width, cv.height);
    tintCache[cacheKey] = cv;
    return cv;
  }

  // Draw an animation strip frame with a translucent tint overlay baked onto
  // the painted art (keeps shading, cleans up transparent pixels).
  function drawShadedAnim(ctx, name, color, tintAlpha, x, y, opts) {
    const a = byName[name];
    const cv = shadedAnim(name, color, tintAlpha);
    if (!a || !cv) return false;
    opts = opts || {};
    const f = frameFor(a, opts);
    const s = opts.scale || 1;
    ctx.save();
    if (opts.alpha !== undefined) ctx.globalAlpha *= opts.alpha;
    if (a.blend === 'additive' || opts.blend === 'lighter' || opts.blend === 'additive') {
      ctx.globalCompositeOperation = 'lighter';
    }
    ctx.translate(x, y);
    if (opts.rot) ctx.rotate(opts.rot);
    ctx.scale(s * (opts.flip ? -1 : 1), s);
    ctx.drawImage(cv, f * a.cell_w, 0, a.cell_w, a.cell_h, -a.anchor[0], -a.anchor[1], a.cell_w, a.cell_h);
    ctx.restore();
    return true;
  }

  // Draw a still image with a translucent tint overlay baked onto the art.
  function drawShadedAsset(ctx, key, color, tintAlpha, x, y, scale, opts) {
    const a = byKey[key];
    const cv = shadedStill(key, color, tintAlpha);
    if (!a || !cv) return false;
    opts = opts || {};
    const s = scale || 1;
    const ax = a.anchor ? a.anchor[0] : a.w / 2;
    const ay = a.anchor ? a.anchor[1] : a.h;
    ctx.save();
    if (opts.alpha !== undefined) ctx.globalAlpha *= opts.alpha;
    ctx.translate(x, y);
    if (opts.rot) ctx.rotate(opts.rot);
    if (opts.flip) ctx.scale(-1, 1);
    ctx.scale(s, s);
    ctx.drawImage(cv, 0, 0, a.w, a.h, -ax, -ay, a.w, a.h);
    ctx.restore();
    return true;
  }

  // Draw the current frame of an idle still image scaled to match an animation cell.
  // `cellH` is the animation cell height and `idleH` the idle image's height, so the
  // standing pose lines up with the walk / attack strips at the same apparent size.
  function drawIdleStill(ctx, key, x, y, scale, opts) {
    const a = byKey[key];
    if (!a || !a.img) return false;
    opts = opts || {};
    const s = (opts.scale !== undefined ? opts.scale : scale) * (opts.heightMatch || 1);
    const ax = a.anchor ? a.anchor[0] : a.w / 2;
    const ay = a.anchor ? a.anchor[1] : a.h;
    ctx.save();
    if (opts.alpha !== undefined) ctx.globalAlpha *= opts.alpha;
    ctx.translate(x, y);
    if (opts.flip) ctx.scale(-1, 1);
    ctx.scale(s, s);
    ctx.drawImage(a.img, 0, 0, a.w, a.h, -ax, -ay, a.w, a.h);
    ctx.restore();
    return true;
  }

  RS.Assets = {
    load: load,
    get: get,
    getAnim: getAnim,
    hasImage: hasImage,
    hasAnim: hasAnim,
    drawAsset: drawAsset,
    drawAnim: drawAnim,
    drawTintedAnim: drawTintedAnim,
    drawShadedAnim: drawShadedAnim,
    drawShadedAsset: drawShadedAsset,
    drawIdleStill: drawIdleStill,
    tintedStrip: tintedStrip,
    frameFor: frameFor,
    isReady: function () { return ready; },
    keys: function () { return Object.keys(byKey); },
  };
})();
