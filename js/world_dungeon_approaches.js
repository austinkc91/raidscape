// Raidscape — Grand Dungeon Entrance Forecourts & World Boss Arena Approaches.
// Modular world-layout layer that upgrades every dungeon entrance, crypt archway,
// cavern mouth, endgame raid portal, and world boss arena approach with:
//   - Cleared staging plazas, carved stone stairways, skull/rune obelisks,
//     flickering braziers, tattered swaying banners, and biome-matched arches.
//   - Terraced boss battle rings, ruined colosseum pillars, bone trophy piles,
//     floating elemental conduits, and unobstructed approach sightlines.
//   - Crisp dungeon & boss lair markers on both minimap and full World Map atlas.
// Three.js r149 UMD compatible (global THREE, no BufferGeometryUtils,
// no InstancedMesh.computeBoundingSphere()).
(function () {
  const RS = (window.RS = window.RS || {});
  const TAU = Math.PI * 2;

  // Biome & raid architectural palettes for dungeon forecourts
  const BIOME_THEME = {
    highlands: { stone: 0x6f747d, stoneDark: 0x4b5058, trim: 0x9aa2ad, banner: 0x7a2e22, bannerTrim: 0xe6b45c },
    ruins:     { stone: 0x7a7165, stoneDark: 0x524b42, trim: 0xa69b8a, banner: 0x4e2d68, bannerTrim: 0xd9b8ff },
    mirebog:   { stone: 0x535e54, stoneDark: 0x38413a, trim: 0x7c8c7a, banner: 0x26543d, bannerTrim: 0x8fe4b0 },
    shore:     { stone: 0x7c8287, stoneDark: 0x545b61, trim: 0xa8b4bc, banner: 0x1f4e73, bannerTrim: 0x7fd4ff },
    pines:     { stone: 0x696d64, stoneDark: 0x474a43, trim: 0x8e9487, banner: 0x3d4d2c, bannerTrim: 0xffc978 },
    raid:      { stone: 0x3d3544, stoneDark: 0x251f2b, trim: 0x736382, banner: 0x6e1848, bannerTrim: 0xff7be5 },
  };

  function hexToInt(hex, fallback) {
    if (typeof hex === 'number') return hex;
    if (typeof hex === 'string') {
      const clean = hex.replace('#', '');
      const n = parseInt(clean, 16);
      if (!isNaN(n)) return n;
    }
    return fallback || 0xffcf60;
  }

  function hexA(hex, a) {
    if (RS.Utils && RS.Utils.hexA) return RS.Utils.hexA(hex, a);
    const n = hexToInt(hex, 0xffcf60);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a.toFixed(3) + ')';
  }

  function themeForDungeon(cv) {
    if (cv && cv.isRaid) return BIOME_THEME.raid;
    const b = (cv && cv.biome) || 'ruins';
    return BIOME_THEME[b] || BIOME_THEME.ruins;
  }

  // Unit vector pointing FROM the dungeon entrance OUTWARD along its incoming trail
  // (toward the approaching player). Defaults to south (0, 1).
  function dungeonApproachDir(cv) {
    if (cv && cv.trail && cv.trail.length >= 2) {
      const a = cv.trail[cv.trail.length - 2];
      const b = cv.trail[cv.trail.length - 1];
      const dx = a[0] - b[0];
      const dy = a[1] - b[1];
      const len = Math.hypot(dx, dy);
      if (len > 1) return { ax: dx / len, ay: dy / len };
    }
    return { ax: 0, ay: 1 };
  }

  // Primary approach direction for a world boss lair: points toward spawn or south
  // so players walking in from the road network get a clear, dramatic sightline.
  function bossApproachDir(lair, world) {
    const sp = (world && world.spawn) || RS.SPAWN || { x: 11900, y: 8000 };
    const dx = sp.x - lair.x;
    const dy = sp.y - lair.y;
    const len = Math.hypot(dx, dy);
    if (len > 1) return { ax: dx / len, ay: dy / len };
    return { ax: 0, ay: 1 };
  }

  function hasColliderNear(world, x, y, r) {
    const cols = world.colliders || [];
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      const cr = c.r || c.br || 24;
      const dx = x - c.x, dy = y - c.y;
      const rr = cr + r;
      if (dx * dx + dy * dy < rr * rr) return true;
    }
    return false;
  }

  function safeAddProp(world, key, x, y, scale, opts, colR) {
    if (!world || !world._addProp) return false;
    if (colR > 0 && hasColliderNear(world, x, y, colR * 0.72)) return false;
    world._addProp(key, x, y, scale, opts || {});
    if (colR > 0 && world._addCollider) {
      world._addCollider({ x: x, y: y - 4, r: colR });
    }
    return true;
  }

  function safeAddFire(world, x, y, scale, opts) {
    if (!world || !world._addFire) return false;
    if (hasColliderNear(world, x, y, 22)) return false;
    world._addFire('props/brazier', x, y, scale || 0.5, 'brazier', 1, opts || { smoke: true, glowMul: 1.35 });
    return true;
  }

  // =========================================================================
  // 1. WORLD BUILDER: Props, Braziers, Obelisks, Parapets & Colliders
  // =========================================================================
  function buildDungeonForecourtWorld(world, cv) {
    const dir = dungeonApproachDir(cv);
    const ax = dir.ax, ay = dir.ay;
    const sx = -ay, sy = ax; // perpendicular (left/right of approach)
    const ang = Math.atan2(ax, ay);
    const kind = cv.kind || 'cave';
    const isRaid = !!cv.isRaid;
    const x = cv.x, y = cv.y;

    function pt(fwd, side) {
      return { x: x + ax * fwd + sx * side, y: y + ay * fwd + sy * side };
    }

    // Twin flickering brazier avenue (inner + outer pairs, plus grand outer pair for raids)
    const brazierPairs = isRaid
      ? [[132, 118, 0.54], [228, 138, 0.52], [316, 152, 0.50]]
      : [[136, 118, 0.50], [238, 136, 0.48]];
    for (let i = 0; i < brazierPairs.length; i++) {
      const bp = brazierPairs[i];
      for (let side = -1; side <= 1; side += 2) {
        const p = pt(bp[0], side * bp[1]);
        safeAddFire(world, p.x, p.y, bp[2], { smoke: true, glowMul: isRaid ? 1.55 : 1.35 });
      }
    }

    // Flanking rune/skull obelisks or biome-matched standing pillars
    const pillarKey = (isRaid || kind === 'crypt' || kind === 'tower')
      ? 'props/wild-obelisk'
      : (kind === 'mine' ? 'props/ruin-pillar-short' : 'props/ruin-pillar-tall');
    const pillarScale = isRaid ? 0.92 : 0.78;
    for (let side = -1; side <= 1; side += 2) {
      const p = pt(188, side * 144);
      safeAddProp(world, pillarKey, p.x, p.y, pillarScale, {
        rot: ang + side * 0.15,
        shadow: { rx: 40, ry: 14, ox: 2, oy: 5, alpha: 0.34 }
      }, 24);
    }

    // Low stone forecourt parapet walls framing the cleared staging plaza
    for (let side = -1; side <= 1; side += 2) {
      const p = pt(208, side * 188);
      safeAddProp(world, 'props/ruin-wall-low', p.x, p.y, 0.62, {
        rot: ang + Math.PI * 0.5,
        shadow: { rx: 52, ry: 14, ox: 2, oy: 4, alpha: 0.3 }
      }, 24);
    }

    // Outer wayfinding signpost at the plaza mouth
    const sp = pt(isRaid ? 336 : 284, 134);
    safeAddProp(world, 'props/signpost', sp.x, sp.y, 1.0, {
      rot: ang + 0.25,
      shadow: { rx: 38, ry: 11, ox: 2, oy: 4, alpha: 0.28 }
    }, 15);

    // Kind-specific storytelling accent props (outside walk-in corridor)
    if (isRaid || kind === 'crypt' || kind === 'tower') {
      const altarP = pt(168, -196);
      safeAddProp(world, 'props/wild-bone-altar', altarP.x, altarP.y, isRaid ? 0.9 : 0.76, {
        rot: ang + 0.4,
        shadow: { rx: 56, ry: 18, ox: 2, oy: 5, alpha: 0.34 }
      }, 30);
    } else if (kind === 'mine') {
      const cartP = pt(236, -186);
      safeAddProp(world, 'props/abandoned-cart', cartP.x, cartP.y, 0.92, {
        rot: ang - 0.55,
        shadow: { rx: 72, ry: 20, ox: 3, oy: 5, alpha: 0.32 }
      }, 36);
    } else {
      for (let side = -1; side <= 1; side += 2) {
        const rockP = pt(118, side * 184);
        safeAddProp(world, 'props/rocks-mossy-boulders', rockP.x, rockP.y, 0.72, {
          rot: ang + side * 0.8,
          shadow: { rx: 56, ry: 18, ox: 2, oy: 5, alpha: 0.32 }
        }, 32);
      }
    }
  }

  function buildBossApproachWorld(world, lair) {
    const dir = bossApproachDir(lair, world);
    const ax = dir.ax, ay = dir.ay;
    const sx = -ay, sy = ax;
    const approachAng = Math.atan2(ay, ax); // angle in world (x, y) plane
    const r = lair.radius || 560;
    const bossId = lair.boss || lair.id || '';

    // 1. Ruined Colosseum perimeter ring (keeping a wide 76-deg approach sightline open!)
    const ringR = r + 48;
    const stations = 10;
    const openHalfAngle = 0.68; // ~39 deg each side = 78 deg wide clear vista
    for (let k = 0; k < stations; k++) {
      const a = (k / stations) * TAU;
      let diff = a - approachAng;
      while (diff > Math.PI) diff -= TAU;
      while (diff < -Math.PI) diff += TAU;
      if (Math.abs(diff) < openHalfAngle) continue;

      const px = lair.x + Math.cos(a) * ringR;
      const py = lair.y + Math.sin(a) * ringR;
      const tangent = a + Math.PI * 0.5;

      if (k % 3 === 0) {
        safeAddProp(world, 'props/ruin-pillar-tall', px, py, 0.92, {
          rot: tangent,
          shadow: { rx: 38, ry: 14, ox: 2, oy: 5, alpha: 0.34 }
        }, 26);
      } else if (k % 3 === 1) {
        safeAddProp(world, 'props/ruin-wall-low', px, py, 0.72, {
          rot: tangent,
          shadow: { rx: 56, ry: 15, ox: 2, oy: 5, alpha: 0.3 }
        }, 26);
      } else {
        const key = bossId === 'elder_treant' ? 'props/wild-dead-tree' : 'props/ruin-pillar-short';
        safeAddProp(world, key, px, py, bossId === 'elder_treant' ? 0.58 : 0.88, {
          rot: tangent,
          shadow: { rx: 42, ry: 14, ox: 2, oy: 5, alpha: 0.32 }
        }, 24);
      }
    }

    // 2. Dramatic Approach Gateway (flanking obelisks + roaring braziers + warning pillars)
    const gateFwd = r + 68;
    const outerFwd = r + 148;
    for (let side = -1; side <= 1; side += 2) {
      // Inner gateway obelisks
      const obx = lair.x + ax * gateFwd + sx * (side * 158);
      const oby = lair.y + ay * gateFwd + sy * (side * 158);
      safeAddProp(world, 'props/wild-obelisk', obx, oby, 0.96, {
        rot: Math.atan2(ax, ay),
        shadow: { rx: 44, ry: 15, ox: 2, oy: 6, alpha: 0.36 }
      }, 26);

      // Flanking approach braziers (clear sightline between them: 240px wide!)
      const bx = lair.x + ax * (gateFwd + 12) + sx * (side * 120);
      const by = lair.y + ay * (gateFwd + 12) + sy * (side * 120);
      safeAddFire(world, bx, by, 0.56, { smoke: true, glowMul: 1.55 });

      // Outer warning border pillars
      const wx = lair.x + ax * outerFwd + sx * (side * 144);
      const wy = lair.y + ay * outerFwd + sy * (side * 144);
      safeAddProp(world, 'props/wild-border-pillar', wx, wy, 0.86, {
        rot: Math.atan2(ax, ay),
        shadow: { rx: 32, ry: 11, ox: 2, oy: 4, alpha: 0.3 }
      }, 20);
    }

    // 3. Boss-themed perimeter dressing (bone altars / druidic shrines / trophy mounds)
    const trophyKey = bossId === 'elder_treant' ? 'props/shrine' : 'props/wild-bone-altar';
    for (let side = -1; side <= 1; side += 2) {
      const tx = lair.x + ax * (r + 54) + sx * (side * 238);
      const ty = lair.y + ay * (r + 54) + sy * (side * 238);
      safeAddProp(world, trophyKey, tx, ty, 0.84, {
        rot: Math.atan2(ax, ay) + side * 0.4,
        shadow: { rx: 56, ry: 18, ox: 2, oy: 5, alpha: 0.34 }
      }, 30);
    }

    // Rear sentinel braziers opposite the approach so the whole arena glows at dusk
    for (let side = -1; side <= 1; side += 2) {
      const rx = lair.x - ax * (r + 36) + sx * (side * 165);
      const ry = lair.y - ay * (r + 36) + sy * (side * 165);
      safeAddFire(world, rx, ry, 0.50, { smoke: true, glowMul: 1.35 });
    }
  }

  function buildWorld(world, seed) {
    if (!world || world.isDungeon) return;
    const caves = world.caveEntrances || RS.DUNGEONS || [];
    for (let i = 0; i < caves.length; i++) {
      buildDungeonForecourtWorld(world, caves[i]);
    }
    const lairs = world.bossLairs || RS.BOSS_LAIRS || [];
    for (let i = 0; i < lairs.length; i++) {
      buildBossApproachWorld(world, lairs[i]);
    }
  }

  // =========================================================================
  // 2. THREE.JS 3D PROCEDURAL LAYER (r149 UMD compatible)
  // =========================================================================
  function groundY(scene3d, x, z) {
    if (scene3d && typeof scene3d.meshHeightRaw === 'function') {
      return scene3d.meshHeightRaw(x, z);
    }
    return 0;
  }

  function addMesh(parent, geo, mat, px, py, pz, rx, ry, rz, castShadow) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px || 0, py || 0, pz || 0);
    if (rx || ry || rz) m.rotation.set(rx || 0, ry || 0, rz || 0);
    m.castShadow = !!castShadow;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  function createSharedGeos() {
    const geos = {};
    // Carved stairway steps (4 tiers)
    geos.step1 = new THREE.BoxGeometry(156, 7, 30);
    geos.step2 = new THREE.BoxGeometry(170, 5.5, 30);
    geos.step3 = new THREE.BoxGeometry(184, 4, 30);
    geos.step4 = new THREE.BoxGeometry(198, 2.5, 32);
    geos.cheek = new THREE.BoxGeometry(14, 14, 126);

    // Portal archway components
    geos.archJamb = new THREE.BoxGeometry(24, 112, 26);
    geos.archBase = new THREE.BoxGeometry(34, 14, 34);
    geos.archCap = new THREE.BoxGeometry(32, 10, 32);
    geos.archLintel = new THREE.BoxGeometry(168, 20, 30);
    geos.archKeystone = new THREE.BoxGeometry(28, 30, 34);
    geos.archGlow = new THREE.TorusGeometry(62, 3.6, 8, 24, Math.PI);
    geos.raidCrown = new THREE.TorusGeometry(78, 3.2, 8, 28, Math.PI);

    // Rune / skull obelisks
    geos.obPlinth = new THREE.BoxGeometry(28, 12, 28);
    geos.obShaft = new THREE.CylinderGeometry(7.5, 12, 74, 4);
    geos.obTip = new THREE.ConeGeometry(7.5, 18, 4);
    geos.obRuneBand = new THREE.TorusGeometry(10.2, 1.5, 6, 4);
    geos.skullHead = new THREE.SphereGeometry(6.2, 8, 7);
    geos.skullJaw = new THREE.BoxGeometry(7, 4.5, 6);

    // Tattered banners
    geos.pole = new THREE.CylinderGeometry(1.8, 2.3, 102, 6);
    geos.crossbar = new THREE.CylinderGeometry(1.4, 1.4, 30, 6);
    geos.finial = new THREE.ConeGeometry(3.5, 10, 5);
    geos.cloth = new THREE.PlaneGeometry(24, 52, 2, 4);
    geos.clothTrim = new THREE.PlaneGeometry(24.4, 6, 1, 1);

    // Ruined colosseum pillars & entablatures
    geos.colBase = new THREE.BoxGeometry(32, 10, 32);
    geos.colShaftTall = new THREE.CylinderGeometry(10.5, 12, 92, 8);
    geos.colShaftMid = new THREE.CylinderGeometry(10.8, 12, 58, 8);
    geos.colShaftStub = new THREE.CylinderGeometry(11.4, 12, 28, 8);
    geos.colCap = new THREE.BoxGeometry(30, 9, 30);
    geos.colLintel = new THREE.BoxGeometry(148, 14, 24);

    // Bone trophy piles
    geos.boneMound = new THREE.ConeGeometry(28, 16, 7);
    geos.boneRib = new THREE.CylinderGeometry(1.6, 2.0, 22, 5);

    // Floating elemental conduits
    geos.conduitBase = new THREE.CylinderGeometry(14, 20, 18, 6);
    geos.conduitCrystal = new THREE.OctahedronGeometry(13, 0);
    geos.conduitRing = new THREE.TorusGeometry(20, 1.8, 6, 18);

    // Brazier ground glow halo
    geos.glowDisc = new THREE.RingGeometry(4, 38, 16);

    return geos;
  }

  function buildDungeonForecourt3D(scene3d, root, geos, state, cv, idx) {
    const theme = themeForDungeon(cv);
    const glowHex = hexToInt(cv.glow, 0x7fd4ff);
    const isRaid = !!cv.isRaid;
    const dir = dungeonApproachDir(cv);
    const ax = dir.ax, ay = dir.ay;
    const rotY = Math.atan2(ax, ay);
    const y0 = groundY(scene3d, cv.x, cv.y);

    const g = new THREE.Group();
    g.position.set(cv.x, y0, cv.y);
    g.rotation.y = rotY;
    root.add(g);

    const matStone = new THREE.MeshStandardMaterial({ color: theme.stone, roughness: 0.9, metalness: 0.05 });
    const matDark = new THREE.MeshStandardMaterial({ color: theme.stoneDark, roughness: 0.94, metalness: 0.05 });
    const matTrim = new THREE.MeshStandardMaterial({ color: theme.trim, roughness: 0.82, metalness: 0.08 });
    const matIron = new THREE.MeshStandardMaterial({ color: 0x2b2d32, roughness: 0.55, metalness: 0.55 });
    const matBanner = new THREE.MeshStandardMaterial({
      color: theme.banner, roughness: 0.85, metalness: 0.04, side: THREE.DoubleSide
    });
    const matBannerTrim = new THREE.MeshStandardMaterial({
      color: theme.bannerTrim, roughness: 0.65, metalness: 0.2, side: THREE.DoubleSide
    });
    const matBone = new THREE.MeshStandardMaterial({ color: 0xd8cdb8, roughness: 0.82, metalness: 0.02 });
    const matGlow = new THREE.MeshBasicMaterial({
      color: glowHex, transparent: true, opacity: isRaid ? 0.88 : 0.72, side: THREE.DoubleSide
    });
    const matFireGlow = new THREE.MeshBasicMaterial({
      color: 0xff9b42, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false
    });
    state.materials.push(matStone, matDark, matTrim, matIron, matBanner, matBannerTrim, matBone, matGlow, matFireGlow);

    // 1. Carved 4-tier stone stairway leading from staging plaza up to the entrance
    addMesh(g, geos.step1, matStone, 0, 3.5, 48, 0, 0, 0, false);
    addMesh(g, geos.step2, matStone, 0, 2.75, 76, 0, 0, 0, false);
    addMesh(g, geos.step3, matDark,  0, 2.0, 104, 0, 0, 0, false);
    addMesh(g, geos.step4, matDark,  0, 1.25, 134, 0, 0, 0, false);
    // Low stone cheek-walls flanking the stairs
    addMesh(g, geos.cheek, matTrim, -86, 7, 90, 0, 0, 0, true);
    addMesh(g, geos.cheek, matTrim,  86, 7, 90, 0, 0, 0, true);

    // 2. Biome-matched Grand Portal Archway framing the entrance mouth
    const archZ = 62;
    const archScale = isRaid ? 1.16 : 1.0;
    const archGroup = new THREE.Group();
    archGroup.position.set(0, 0, archZ);
    archGroup.scale.set(archScale, archScale, archScale);
    g.add(archGroup);

    for (let side = -1; side <= 1; side += 2) {
      addMesh(archGroup, geos.archBase, matDark, side * 70, 7, 0, 0, 0, 0, true);
      addMesh(archGroup, geos.archJamb, matStone, side * 70, 62, 0, 0, 0, 0, true);
      addMesh(archGroup, geos.archCap, matTrim, side * 70, 118, 0, 0, 0, 0, true);
    }
    addMesh(archGroup, geos.archLintel, matDark, 0, 128, 0, 0, 0, 0, true);
    addMesh(archGroup, geos.archKeystone, matTrim, 0, 132, 2, 0, 0, 0, true);
    // Glowing inner portal rune arc
    const arcGlow = addMesh(archGroup, geos.archGlow, matGlow, 0, 56, 2, 0, 0, 0, false);
    state.pulses.push({ mat: matGlow, mesh: arcGlow, base: isRaid ? 0.82 : 0.66, amp: 0.22, speed: 2.2, phase: idx * 1.1 });
    if (isRaid) {
      // Double outer energy crown for Endgame Raids
      addMesh(archGroup, geos.raidCrown, matGlow, 0, 56, -2, 0, 0, 0, false);
    }

    // 3. Carved Skull / Rune Obelisks flanking the forecourt stairs
    for (let side = -1; side <= 1; side += 2) {
      const ob = new THREE.Group();
      ob.position.set(side * 124, 0, 148);
      g.add(ob);
      addMesh(ob, geos.obPlinth, matDark, 0, 6, 0, 0, 0, 0, true);
      addMesh(ob, geos.obShaft, matStone, 0, 48, 0, 0, Math.PI * 0.25, 0, true);
      addMesh(ob, geos.obTip, matTrim, 0, 94, 0, 0, Math.PI * 0.25, 0, true);
      // Glowing carved rune bands
      addMesh(ob, geos.obRuneBand, matGlow, 0, 38, 0, Math.PI * 0.5, 0, Math.PI * 0.25, false);
      addMesh(ob, geos.obRuneBand, matGlow, 0, 64, 0, Math.PI * 0.5, 0, Math.PI * 0.25, false);
      // Stylized skull crest on crypts & raids
      if (isRaid || cv.kind === 'crypt' || cv.kind === 'tower') {
        addMesh(ob, geos.skullHead, matBone, 0, 107, 0, 0, 0, 0, true);
        addMesh(ob, geos.skullJaw, matBone, 0, 101, 2.5, 0, 0, 0, false);
      }
    }

    // 4. Tattered Banners swaying along the forecourt avenue
    const bannerSpots = isRaid
      ? [[110, 114], [218, 134], [304, 148]]
      : [[108, 114], [224, 134]];
    for (let bi = 0; bi < bannerSpots.length; bi++) {
      const bs = bannerSpots[bi];
      for (let side = -1; side <= 1; side += 2) {
        const bg = new THREE.Group();
        bg.position.set(side * bs[1], 0, bs[0]);
        g.add(bg);
        addMesh(bg, geos.pole, matIron, 0, 51, 0, 0, 0, 0, true);
        addMesh(bg, geos.crossbar, matIron, 0, 94, 0, 0, 0, Math.PI * 0.5, true);
        addMesh(bg, geos.finial, matTrim, 0, 106, 0, 0, 0, 0, false);

        // Hanging cloth pivot at crossbar so it sways realistically in wind
        const pivot = new THREE.Group();
        pivot.position.set(0, 92, 0);
        bg.add(pivot);
        addMesh(pivot, geos.cloth, matBanner, 0, -26, 0, 0, 0, 0, true);
        addMesh(pivot, geos.clothTrim, matBannerTrim, 0, -8, 0.2, 0, 0, 0, false);
        addMesh(pivot, geos.clothTrim, matBannerTrim, 0, -48, 0.2, 0, 0, 0, false);
        state.banners.push({
          pivot: pivot,
          phase: idx * 1.7 + bi * 0.9 + side * 0.5,
          speed: 2.1 + (bi % 2) * 0.35
        });
      }
    }

    // 5. Flickering warm ground glow pools under the forecourt braziers
    const glowSpots = [[136, 118], [238, 136]];
    for (let gi = 0; gi < glowSpots.length; gi++) {
      for (let side = -1; side <= 1; side += 2) {
        const disc = addMesh(g, geos.glowDisc, matFireGlow, side * glowSpots[gi][1], 1.8, glowSpots[gi][0], -Math.PI * 0.5, 0, 0, false);
        state.flickers.push({ mesh: disc, mat: matFireGlow, phase: idx * 2.3 + gi * 1.5 + side });
      }
    }
  }

  function buildBossApproach3D(scene3d, root, geos, state, world, lair, idx) {
    const r = lair.radius || 560;
    const colHex = hexToInt(lair.color, 0xff6a4a);
    const dir = bossApproachDir(lair, world);
    const ax = dir.ax, ay = dir.ay;
    const rotY = Math.atan2(ax, ay);
    const y0 = groundY(scene3d, lair.x, lair.y);

    const g = new THREE.Group();
    g.position.set(lair.x, y0, lair.y);
    g.rotation.y = rotY;
    root.add(g);

    const matStone = new THREE.MeshStandardMaterial({ color: 0x6c6860, roughness: 0.92, metalness: 0.05 });
    const matDark = new THREE.MeshStandardMaterial({ color: 0x47443e, roughness: 0.95, metalness: 0.04 });
    const matBone = new THREE.MeshStandardMaterial({ color: 0xd9cfb8, roughness: 0.84, metalness: 0.02 });
    const matIron = new THREE.MeshStandardMaterial({ color: 0x2b2d32, roughness: 0.55, metalness: 0.55 });
    const matBanner = new THREE.MeshStandardMaterial({
      color: 0x5c1d18, roughness: 0.86, metalness: 0.04, side: THREE.DoubleSide
    });
    const matConduit = new THREE.MeshBasicMaterial({
      color: colHex, transparent: true, opacity: 0.86, side: THREE.DoubleSide
    });
    const matRingGlow = new THREE.MeshBasicMaterial({
      color: colHex, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false
    });
    state.materials.push(matStone, matDark, matBone, matIron, matBanner, matConduit, matRingGlow);

    // 1. Terraced 3-step Battle Ring around the arena perimeter
    const terraceGeo1 = new THREE.RingGeometry(r * 0.95, r * 1.00, 40);
    const terraceGeo2 = new THREE.RingGeometry(r * 1.00, r * 1.05, 40);
    const terraceGeo3 = new THREE.RingGeometry(r * 1.05, r * 1.09, 40);
    const runeLipGeo  = new THREE.RingGeometry(r * 0.935, r * 0.955, 48);
    state.ownGeos.push(terraceGeo1, terraceGeo2, terraceGeo3, runeLipGeo);

    addMesh(g, terraceGeo1, matStone, 0, 1.5, 0, -Math.PI * 0.5, 0, 0, false);
    addMesh(g, terraceGeo2, matDark,  0, 2.6, 0, -Math.PI * 0.5, 0, 0, false);
    addMesh(g, terraceGeo3, matStone, 0, 3.6, 0, -Math.PI * 0.5, 0, 0, false);
    const lipMesh = addMesh(g, runeLipGeo, matRingGlow, 0, 3.9, 0, -Math.PI * 0.5, 0, 0, false);
    state.pulses.push({ mat: matRingGlow, mesh: lipMesh, base: 0.32, amp: 0.16, speed: 1.8, phase: idx * 1.4, lair: lair });

    // 2. Ruined Colosseum Pillars & Broken Entablatures (leaving local +Z approach wide open!)
    const colR = r + 26;
    const colCount = 12;
    const openHalf = 0.66; // ~76 deg wide clear approach sightline along local +Z (angle 0)
    const placedAngles = [];
    for (let k = 0; k < colCount; k++) {
      // Angle around Y where 0 is local +Z (the approach sightline)
      const a = (k / colCount) * TAU;
      let diff = a;
      while (diff > Math.PI) diff -= TAU;
      if (Math.abs(diff) < openHalf) continue;

      const px = Math.sin(a) * colR;
      const pz = Math.cos(a) * colR;
      const variant = (k + idx) % 3;
      addMesh(g, geos.colBase, matDark, px, 5, pz, 0, a, 0, true);
      if (variant === 0) {
        addMesh(g, geos.colShaftTall, matStone, px, 54, pz, 0, a, 0, true);
        addMesh(g, geos.colCap, matDark, px, 102, pz, 0, a, 0, true);
        placedAngles.push({ a: a, x: px, z: pz, tall: true });
      } else if (variant === 1) {
        addMesh(g, geos.colShaftMid, matStone, px, 37, pz, 0, a, 0.04, true);
        placedAngles.push({ a: a, x: px, z: pz, tall: false });
      } else {
        addMesh(g, geos.colShaftStub, matStone, px, 22, pz, 0, a, -0.05, true);
        placedAngles.push({ a: a, x: px, z: pz, tall: false });
      }
    }
    // Span stone entablature lintels between adjacent tall columns
    for (let p = 0; p < placedAngles.length - 1; p++) {
      const a0 = placedAngles[p], a1 = placedAngles[p + 1];
      if (!a0.tall && !a1.tall) continue;
      if (Math.abs(a1.a - a0.a) > (TAU / colCount) * 1.2) continue;
      if (a0.tall && a1.tall) {
        const mx = (a0.x + a1.x) * 0.5;
        const mz = (a0.z + a1.z) * 0.5;
        const ang = Math.atan2(a1.x - a0.x, a1.z - a0.z);
        addMesh(g, geos.colLintel, matDark, mx, 111, mz, 0, ang + Math.PI * 0.5, 0, true);
      }
    }

    // 3. Four Floating Elemental Conduits at the diagonal compass corners
    const condR = r + 18;
    const condAngles = [Math.PI * 0.28, Math.PI * 0.75, -Math.PI * 0.75, -Math.PI * 0.28];
    for (let ci = 0; ci < condAngles.length; ci++) {
      const a = condAngles[ci];
      const cx = Math.sin(a) * condR;
      const cz = Math.cos(a) * condR;
      const cg = new THREE.Group();
      cg.position.set(cx, 0, cz);
      g.add(cg);

      addMesh(cg, geos.conduitBase, matDark, 0, 9, 0, 0, 0, 0, true);
      const crystal = addMesh(cg, geos.conduitCrystal, matConduit, 0, 44, 0, 0, 0, 0, false);
      const ring = addMesh(cg, geos.conduitRing, matConduit, 0, 44, 0, Math.PI * 0.35, 0, 0, false);
      state.conduits.push({
        crystal: crystal,
        ring: ring,
        baseY: 44,
        phase: idx * 2.1 + ci * 1.55,
        lair: lair
      });
    }

    // 4. Bone Trophy Piles flanking the boss approach mouth
    for (let side = -1; side <= 1; side += 2) {
      const bx = side * 148;
      const bz = r + 52;
      const bg = new THREE.Group();
      bg.position.set(bx, 0, bz);
      g.add(bg);
      addMesh(bg, geos.boneMound, matDark, 0, 8, 0, 0, 0, 0, true);
      addMesh(bg, geos.skullHead, matBone, 0, 18, 2, 0, side * 0.4, 0, true);
      addMesh(bg, geos.skullHead, matBone, side * 10, 11, 10, 0.2, -side * 0.6, 0, false);
      addMesh(bg, geos.boneRib, matBone, -8, 12, 6, 0.45, 0.2, 0.55, false);
      addMesh(bg, geos.boneRib, matBone,  9, 13, -5, -0.4, -0.3, -0.6, false);
    }

    // 5. Tall Tattered Boss Warning Banners framing the approach gateway
    for (let side = -1; side <= 1; side += 2) {
      const bg = new THREE.Group();
      bg.position.set(side * 124, 0, r + 96);
      bg.scale.set(1.12, 1.18, 1.12);
      g.add(bg);
      addMesh(bg, geos.pole, matIron, 0, 51, 0, 0, 0, 0, true);
      addMesh(bg, geos.crossbar, matIron, 0, 94, 0, 0, 0, Math.PI * 0.5, true);
      addMesh(bg, geos.finial, matConduit, 0, 106, 0, 0, 0, 0, false);
      const pivot = new THREE.Group();
      pivot.position.set(0, 92, 0);
      bg.add(pivot);
      addMesh(pivot, geos.cloth, matBanner, 0, -26, 0, 0, 0, 0, true);
      addMesh(pivot, geos.clothTrim, matConduit, 0, -10, 0.25, 0, 0, 0, false);
      state.banners.push({
        pivot: pivot,
        phase: idx * 2.4 + side * 0.8,
        speed: 2.35
      });
    }
  }

  function clear3D(scene3d) {
    if (!scene3d || !scene3d._approachState) return;
    const st = scene3d._approachState;
    if (st.root && scene3d.worldGroup) {
      scene3d.worldGroup.remove(st.root);
    }
    if (st.sharedGeos) {
      for (const k in st.sharedGeos) {
        if (st.sharedGeos[k] && st.sharedGeos[k].dispose) st.sharedGeos[k].dispose();
      }
    }
    if (st.ownGeos) {
      for (let i = 0; i < st.ownGeos.length; i++) {
        if (st.ownGeos[i] && st.ownGeos[i].dispose) st.ownGeos[i].dispose();
      }
    }
    if (st.materials) {
      for (let i = 0; i < st.materials.length; i++) {
        if (st.materials[i] && st.materials[i].dispose) st.materials[i].dispose();
      }
    }
    scene3d._approachState = null;
  }

  function build3D(scene3d, world) {
    if (!scene3d || !world || world.isDungeon || typeof THREE === 'undefined') return;
    clear3D(scene3d);

    const root = new THREE.Group();
    root.name = 'rs-dungeon-boss-approaches';
    if (scene3d.worldGroup) scene3d.worldGroup.add(root);
    else if (scene3d.scene) scene3d.scene.add(root);

    const sharedGeos = createSharedGeos();
    const state = {
      root: root,
      sharedGeos: sharedGeos,
      ownGeos: [],
      materials: [],
      banners: [],
      conduits: [],
      pulses: [],
      flickers: []
    };

    const caves = world.caveEntrances || RS.DUNGEONS || [];
    for (let i = 0; i < caves.length; i++) {
      buildDungeonForecourt3D(scene3d, root, sharedGeos, state, caves[i], i);
    }

    const lairs = world.bossLairs || RS.BOSS_LAIRS || [];
    for (let i = 0; i < lairs.length; i++) {
      buildBossApproach3D(scene3d, root, sharedGeos, state, world, lairs[i], i);
    }

    scene3d._approachState = state;
  }

  function update3D(scene3d, time) {
    const st = scene3d && scene3d._approachState;
    if (!st) return;

    // Gentle wind sway on tattered banners
    for (let i = 0; i < st.banners.length; i++) {
      const b = st.banners[i];
      b.pivot.rotation.x = 0.08 + Math.sin(time * b.speed + b.phase) * 0.14;
      b.pivot.rotation.z = Math.cos(time * (b.speed * 0.72) + b.phase) * 0.07;
    }

    // Bobbing & rotating elemental conduits around boss arenas
    for (let i = 0; i < st.conduits.length; i++) {
      const c = st.conduits[i];
      const alive = !(c.lair && c.lair.slain);
      const bob = alive ? Math.sin(time * 2.1 + c.phase) * 6.5 : -10;
      c.crystal.position.y = c.baseY + bob;
      c.crystal.rotation.y = time * (alive ? 1.15 : 0.2) + c.phase;
      c.ring.position.y = c.baseY + bob;
      c.ring.rotation.z = time * (alive ? 0.9 : 0.15) + c.phase;
      c.ring.rotation.x = Math.PI * 0.35 + Math.sin(time * 1.2 + c.phase) * 0.18;
    }

    // Pulsing portal arches & terraced arena rune lips
    for (let i = 0; i < st.pulses.length; i++) {
      const p = st.pulses[i];
      const alive = !(p.lair && p.lair.slain);
      p.mat.opacity = alive
        ? p.base + Math.sin(time * p.speed + p.phase) * p.amp
        : p.base * 0.32;
    }

    // Organic brazier ground-glow flicker
    for (let i = 0; i < st.flickers.length; i++) {
      const f = st.flickers[i];
      const fl = 0.88 + 0.12 * Math.sin(time * 9.5 + f.phase) + 0.08 * Math.sin(time * 16.3 + f.phase * 1.7);
      f.mesh.scale.set(fl, fl, 1);
    }
  }

  // =========================================================================
  // 3. 2D FALLBACK CANVAS OVERLAY (for 2D renderer mode)
  // =========================================================================
  function draw2D(ctx, world, time) {
    if (!ctx || !world || world.isDungeon) return;
    const caves = world.caveEntrances || RS.DUNGEONS || [];
    for (let i = 0; i < caves.length; i++) {
      const cv = caves[i];
      const dir = dungeonApproachDir(cv);
      const ang = Math.atan2(dir.ay, dir.ax) - Math.PI * 0.5;
      const col = cv.glow || '#7fd4ff';
      ctx.save();
      ctx.translate(cv.x, cv.y);
      ctx.rotate(ang);
      // Forecourt stone steps
      ctx.fillStyle = 'rgba(72,68,62,0.48)';
      ctx.fillRect(-82, 34, 164, 108);
      ctx.strokeStyle = 'rgba(180,170,152,0.38)';
      ctx.lineWidth = 2;
      for (let s = 0; s < 4; s++) {
        ctx.beginPath();
        ctx.moveTo(-78, 48 + s * 26);
        ctx.lineTo(78, 48 + s * 26);
        ctx.stroke();
      }
      // Glowing portal threshold
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.4 + i);
      ctx.strokeStyle = hexA(col, 0.45 + 0.3 * pulse);
      ctx.lineWidth = cv.isRaid ? 5 : 3.5;
      ctx.beginPath();
      ctx.arc(0, 56, 60, Math.PI, 0);
      ctx.stroke();
      ctx.restore();
    }
  }

  // =========================================================================
  // 4. WORLD MAP ATLAS & MINIMAP ENTRANCE MARKERS
  // =========================================================================
  function drawDungeonMarker(ctx, px, py, cv, time, isAtlas, idx) {
    const col = cv.glow || '#7fd4ff';
    const isRaid = !!cv.isRaid;
    const kind = cv.kind || 'cave';
    const pulse = 0.5 + 0.5 * Math.sin(time * (isRaid ? 3.2 : 2.1) + idx * 1.3);
    const r = isAtlas ? (isRaid ? 11.5 : 8.8) : (isRaid ? 7.6 : 5.8);

    ctx.save();
    ctx.translate(px, py);

    // Outer threat/raid halo
    if (isRaid) {
      ctx.strokeStyle = hexA(col, 0.42 + 0.36 * pulse);
      ctx.lineWidth = isAtlas ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, r + 3.2 + pulse * 1.6, 0, TAU);
      ctx.stroke();
    }

    // Dark contrast backing disc
    ctx.fillStyle = 'rgba(14,11,18,0.86)';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();

    // Coloured rim
    ctx.strokeStyle = col;
    ctx.lineWidth = isAtlas ? (isRaid ? 2.1 : 1.7) : 1.35;
    ctx.beginPath();
    ctx.arc(0, 0, r - 0.6, 0, TAU);
    ctx.stroke();

    // Kind-specific portal archway icon inside badge
    const ir = r * 0.56;
    ctx.fillStyle = col;
    ctx.strokeStyle = col;
    ctx.lineWidth = isAtlas ? 1.5 : 1.1;

    if (kind === 'tower' || isRaid) {
      // Pointed spire / diamond raid portal
      ctx.beginPath();
      ctx.moveTo(0, -ir * 1.15);
      ctx.lineTo(ir * 0.85, 0);
      ctx.lineTo(0, ir * 1.05);
      ctx.lineTo(-ir * 0.85, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#140f1a';
      ctx.beginPath();
      ctx.arc(0, 0, ir * 0.32, 0, TAU);
      ctx.fill();
    } else if (kind === 'crypt') {
      // Gothic archway with dark inner doorway
      ctx.beginPath();
      ctx.moveTo(-ir * 0.85, ir * 0.85);
      ctx.lineTo(-ir * 0.85, -ir * 0.15);
      ctx.quadraticCurveTo(0, -ir * 1.35, ir * 0.85, -ir * 0.15);
      ctx.lineTo(ir * 0.85, ir * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#120d16';
      ctx.fillRect(-ir * 0.32, -ir * 0.1, ir * 0.64, ir * 0.95);
    } else if (kind === 'mine') {
      // Timber-framed mine adit portal
      ctx.beginPath();
      ctx.moveTo(-ir * 0.9, ir * 0.85);
      ctx.lineTo(-ir * 0.72, -ir * 0.78);
      ctx.lineTo(ir * 0.72, -ir * 0.78);
      ctx.lineTo(ir * 0.9, ir * 0.85);
      ctx.closePath();
      ctx.stroke();
      ctx.fillRect(-ir * 0.42, -ir * 0.35, ir * 0.84, ir * 1.15);
    } else {
      // Rounded cavern mouth arch
      ctx.beginPath();
      ctx.arc(0, ir * 0.15, ir * 0.85, Math.PI, 0);
      ctx.lineTo(ir * 0.85, ir * 0.85);
      ctx.lineTo(-ir * 0.85, ir * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#120d16';
      ctx.beginPath();
      ctx.arc(0, ir * 0.32, ir * 0.42, Math.PI, 0);
      ctx.lineTo(ir * 0.42, ir * 0.85);
      ctx.lineTo(-ir * 0.42, ir * 0.85);
      ctx.closePath();
      ctx.fill();
    }

    // Atlas label pill omitted: the atlas already draws collision-placed dungeon
    // names for discovered caves, and this fixed pill ignored fog and overlaps.
    if (false && isAtlas) {
      const label = (cv.short || cv.name || '').toUpperCase();
      const tag = isRaid ? 'RAID' : ((cv.floors || 2) + 'F');
      const text = label + ' · ' + tag;
      ctx.font = '700 9.5px ui-sans-serif, system-ui, -apple-system, sans-serif';
      const tw = ctx.measureText(text).width;
      const pw = tw + 10;
      const ph = 14;
      const ly = r + 4;
      ctx.fillStyle = 'rgba(12,10,16,0.82)';
      ctx.strokeStyle = hexA(col, 0.72);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(-pw * 0.5, ly, pw, ph, 4) : ctx.rect(-pw * 0.5, ly, pw, ph);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isRaid ? '#ffe0fa' : '#f4efe6';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 0, ly + ph * 0.5 + 0.5);
    }

    ctx.restore();
  }

  function drawBossLairMarker(ctx, px, py, lair, s, time, isAtlas, idx) {
    const col = lair.color || '#ff6a4a';
    const slain = !!lair.slain;
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.5 + idx * 1.8);
    const arenaR = Math.max(isAtlas ? 14 : 9, (lair.radius || 560) * s);

    ctx.save();
    ctx.translate(px, py);

    // Subtle terraced arena ring outline so players see the exact boss lair footprint
    ctx.save();
    ctx.setLineDash(isAtlas ? [4, 3] : [2.5, 2]);
    ctx.strokeStyle = slain ? 'rgba(170,160,145,0.42)' : hexA(col, 0.48 + 0.25 * pulse);
    ctx.lineWidth = isAtlas ? 1.5 : 1.05;
    ctx.beginPath();
    ctx.arc(0, 0, arenaR, 0, TAU);
    ctx.stroke();
    ctx.restore();

    // Crisp boss arena badge on full World Map atlas (minimap already draws crown)
    if (isAtlas) {
      const r = 10.5;
      ctx.fillStyle = slain ? 'rgba(20,16,14,0.72)' : 'rgba(20,10,8,0.88)';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = slain ? 'rgba(176,166,150,0.7)' : col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r - 0.6, 0, TAU);
      ctx.stroke();

      // Crowned boss emblem
      ctx.fillStyle = slain ? 'rgba(185,175,160,0.8)' : '#ffe9a8';
      ctx.beginPath();
      ctx.moveTo(-4.8, 3.4);
      ctx.lineTo(-5.6, -2.2);
      ctx.lineTo(-2.1, 0.3);
      ctx.lineTo(0, -4.0);
      ctx.lineTo(2.1, 0.3);
      ctx.lineTo(5.6, -2.2);
      ctx.lineTo(4.8, 3.4);
      ctx.closePath();
      ctx.fill();

      // Boss title pill omitted on the atlas: discovery.js already places the
      // collision-aware '<BOSS> LAIR' label for the same marker.
      if (false) {
      // Boss title pill below ring
      const label = (lair.short || lair.name || 'BOSS').toUpperCase() + (slain ? ' (SLAIN)' : ' LAIR');
      ctx.font = '800 9.5px ui-sans-serif, system-ui, -apple-system, sans-serif';
      const tw = ctx.measureText(label).width;
      const pw = tw + 10;
      const ph = 14;
      const ly = Math.max(r + 5, arenaR + 3);
      ctx.fillStyle = 'rgba(18,10,8,0.84)';
      ctx.strokeStyle = slain ? 'rgba(170,160,145,0.5)' : hexA(col, 0.8);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(-pw * 0.5, ly, pw, ph, 4) : ctx.rect(-pw * 0.5, ly, pw, ph);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = slain ? '#bfb5a4' : '#ffe6b8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, ly + ph * 0.5 + 0.5);
      }
    }

    ctx.restore();
  }

  function drawMapOverlay(ctx, x0, y0, s, time, isAtlas, world) {
    if (!ctx) return;
    const w = world || RS._activeWorld || null;
    if (w && w.isDungeon) return;

    const caves = (w && w.caveEntrances) || RS.DUNGEONS || RS.CAVE_ENTRANCES || [];
    for (let i = 0; i < caves.length; i++) {
      const cv = caves[i];
      if (!cv || cv.x === undefined || cv.y === undefined) continue;
      const px = x0 + cv.x * s;
      const py = y0 + cv.y * s;
      drawDungeonMarker(ctx, px, py, cv, time || 0, !!isAtlas, i);
    }

    const lairs = (w && w.bossLairs) || RS.BOSS_LAIRS || [];
    for (let i = 0; i < lairs.length; i++) {
      const l = lairs[i];
      if (!l || l.x === undefined || l.y === undefined) continue;
      const px = x0 + l.x * s;
      const py = y0 + l.y * s;
      drawBossLairMarker(ctx, px, py, l, s, time || 0, !!isAtlas, i);
    }
  }

  RS.WorldDungeonApproaches = {
    buildWorld: buildWorld,
    build3D: build3D,
    clear3D: clear3D,
    update3D: update3D,
    draw2D: draw2D,
    drawMapOverlay: drawMapOverlay,
    dungeonApproachDir: dungeonApproachDir,
    bossApproachDir: bossApproachDir,
  };
})();

