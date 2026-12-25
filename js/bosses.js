// Raidscape — Boss mechanics (telegraphed patterns, safe-spot wards, multi-phase
// transitions, add waves, enrage timers) and Rare Named Monsters (OSRS/Diablo
// superuniques with subtle announcements, unique visuals, extra mechanics and
// guaranteed high-tier drops).
(function () {
  'use strict';
  const RS = window.RS = window.RS || {};
  const U = RS.U || {
    clamp: function (v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); },
    angleDiff: function (a, b) {
      let d = (b - a + Math.PI) % (Math.PI * 2);
      if (d < 0) d += Math.PI * 2;
      return d - Math.PI;
    },
  };
  const TAU = Math.PI * 2;

  // =========================================================================
  // 1. Boss Mechanic Kits (learnable patterns, phases, adds, safe spots, enrage)
  // =========================================================================
  const BOSS_KITS = {
    goblin_warlord: {
      enrageSec: 90,
      color: '#ff8a4c',
      addTypes: ['goblin', 'raider'],
      addWaveCd: 28,
      maxLiveAdds: 3,
      phases: [
        { hpRatio: 0.70, label: 'PHASE 2: WARBAND CHARGE', speedMul: 1.15, cdMul: 0.85, dmgMul: 1.12, adds: ['goblin', 'goblin'] },
        { hpRatio: 0.35, label: 'PHASE 3: BLOODLUST RAMPAGE', speedMul: 1.28, cdMul: 0.72, dmgMul: 1.24, adds: ['raider', 'goblin'] },
      ],
      patterns: [
        { kind: 'cone', name: "WARLORD'S CLEAVE", windup: 1.15, range: 265, halfArc: 0.72, dmg: 30, color: '#ff7a3d', cd: 6.5 },
        { kind: 'clusters', name: 'SIEGE EMBERS', windup: 1.25, count: 3, p3Count: 5, radius: 74, spread: 210, dmg: 26, color: '#ff9a44', cd: 7.2 },
        { kind: 'cataclysm', minPhase: 2, name: 'IRON WAAAGH!', wardName: 'WARD STONE', windup: 2.65, range: 480, safeCount: 2, safeR: 72, dmg: 52, color: '#ff5233', cd: 16.0 },
      ],
    },
    elder_treant: {
      enrageSec: 95,
      color: '#7ee890',
      addTypes: ['spider', 'wraith'],
      addWaveCd: 30,
      maxLiveAdds: 3,
      phases: [
        { hpRatio: 0.70, label: 'PHASE 2: ROOT AWAKENING', speedMul: 1.14, cdMul: 0.84, dmgMul: 1.12, adds: ['spider', 'spider'] },
        { hpRatio: 0.35, label: 'PHASE 3: HEARTWOOD WRATH', speedMul: 1.26, cdMul: 0.74, dmgMul: 1.22, adds: ['wraith', 'spider'] },
      ],
      patterns: [
        { kind: 'donut', name: 'BRIAR RING', windup: 1.35, innerR: 118, outerR: 315, safeInner: true, dmg: 32, color: '#6ee07e', cd: 7.0 },
        { kind: 'lines', name: 'ROOT FISSURES', windup: 1.25, count: 4, p3Count: 6, length: 340, halfWidth: 26, dmg: 28, color: '#9be8a4', cd: 6.8 },
        { kind: 'cataclysm', minPhase: 2, name: 'CANOPY CRUSH', wardName: 'SUNLIT CLEARING', windup: 2.75, range: 500, safeCount: 2, safeR: 74, dmg: 54, color: '#4cd468', cd: 16.5 },
      ],
    },
    // Verdant Brambleheart — owner-approved unique signature for the Verdant
    // Marches lair 'verdant-boss' (elder_treant archetype). Identical stats,
    // phases, adds and enrage to the shared elder_treant kit; it only adds the
    // signature phase-2 ground pattern. Selected solely through
    // LAIR_SIGNATURE_KITS (see getBossKit) — the Emerald Vale / Mistfeather
    // Isle elder_treant lairs and every dungeon boss keep the legacy kit.
    verdant_brambleheart: {
      enrageSec: 95,
      color: '#7ee890',
      addTypes: ['spider', 'wraith'],
      addWaveCd: 30,
      maxLiveAdds: 3,
      phases: [
        { hpRatio: 0.70, label: 'PHASE 2: ROOT AWAKENING', speedMul: 1.14, cdMul: 0.84, dmgMul: 1.12, adds: ['spider', 'spider'] },
        { hpRatio: 0.35, label: 'PHASE 3: HEARTWOOD WRATH', speedMul: 1.26, cdMul: 0.74, dmgMul: 1.22, adds: ['wraith', 'spider'] },
      ],
      patterns: [
        { kind: 'donut', name: 'BRIAR RING', windup: 1.35, innerR: 118, outerR: 315, safeInner: true, dmg: 32, color: '#6ee07e', cd: 7.0 },
        { kind: 'lines', name: 'ROOT FISSURES', windup: 1.25, count: 4, p3Count: 6, length: 340, halfWidth: 26, dmg: 28, color: '#9be8a4', cd: 6.8 },
        { kind: 'cataclysm', minPhase: 2, name: 'CANOPY CRUSH', wardName: 'SUNLIT CLEARING', windup: 2.75, range: 500, safeCount: 2, safeR: 74, dmg: 54, color: '#4cd468', cd: 16.5 },
        // Signature: three staggered creeping-vine impact circles. minWindup 1.7
        // keeps the warning above the 1.6s fairness floor even under the enrage
        // 0.82x windup multiplier; damage lands only when each circle resolves.
        { kind: 'clusters', minPhase: 2, name: 'CREEPING VINES', windup: 1.95, minWindup: 1.7, count: 3, spread: 190, radius: 72, dmg: 28, color: '#46c96b', cd: 9.0 },
      ],
    },
    wolf_matriarch: {
      enrageSec: 85,
      color: '#88c4ff',
      addTypes: ['spider', 'skeleton'],
      addWaveCd: 26,
      maxLiveAdds: 3,
      phases: [
        { hpRatio: 0.70, label: 'PHASE 2: PACK HOWL', speedMul: 1.16, cdMul: 0.82, dmgMul: 1.14, adds: ['spider', 'spider'] },
        { hpRatio: 0.35, label: 'PHASE 3: LUNAR FRENZY', speedMul: 1.30, cdMul: 0.70, dmgMul: 1.25, adds: ['spider', 'skeleton'] },
      ],
      patterns: [
        { kind: 'cone', name: 'FROST-FANG SNAP', windup: 1.0, range: 250, halfArc: 0.62, dmg: 28, color: '#7cc4ff', cd: 5.8 },
        { kind: 'lines', name: 'MOONLIT POUNCE', windup: 1.15, count: 3, p3Count: 5, length: 330, halfWidth: 24, dmg: 26, color: '#a8d8ff', cd: 6.6 },
        { kind: 'clusters', name: 'HOWLING FROSTFALL', windup: 1.2, count: 4, p3Count: 5, radius: 68, spread: 225, dmg: 25, color: '#75b8ff', cd: 7.0 },
        { kind: 'cataclysm', minPhase: 2, name: 'BLIZZARD HOWL', wardName: 'HEARTH WARD', windup: 2.55, range: 470, safeCount: 2, safeR: 72, dmg: 50, color: '#5ca8ff', cd: 15.5 },
      ],
    },
    // Stormwing Roc — owner-approved unique signature for the Stormfang
    // Coast lair 'storm-boss' (wolf_matriarch archetype). Identical stats,
    // phases, adds and enrage to the shared wolf_matriarch kit; it only adds
    // the signature phase-2 storm annulus. Selected solely through
    // LAIR_SIGNATURE_KITS (see getBossKit) — the Frostfang/Tidewrought
    // wolf_matriarch lairs and every dungeon boss keep the legacy kit.
    stormwing_stormeye: {
      enrageSec: 85,
      color: '#88c4ff',
      addTypes: ['spider', 'skeleton'],
      addWaveCd: 26,
      maxLiveAdds: 3,
      phases: [
        { hpRatio: 0.70, label: 'PHASE 2: PACK HOWL', speedMul: 1.16, cdMul: 0.82, dmgMul: 1.14, adds: ['spider', 'spider'] },
        { hpRatio: 0.35, label: 'PHASE 3: LUNAR FRENZY', speedMul: 1.30, cdMul: 0.70, dmgMul: 1.25, adds: ['spider', 'skeleton'] },
      ],
      patterns: [
        { kind: 'cone', name: 'FROST-FANG SNAP', windup: 1.0, range: 250, halfArc: 0.62, dmg: 28, color: '#7cc4ff', cd: 5.8 },
        { kind: 'lines', name: 'MOONLIT POUNCE', windup: 1.15, count: 3, p3Count: 5, length: 330, halfWidth: 24, dmg: 26, color: '#a8d8ff', cd: 6.6 },
        { kind: 'clusters', name: 'HOWLING FROSTFALL', windup: 1.2, count: 4, p3Count: 5, radius: 68, spread: 225, dmg: 25, color: '#75b8ff', cd: 7.0 },
        { kind: 'cataclysm', minPhase: 2, name: 'BLIZZARD HOWL', wardName: 'HEARTH WARD', windup: 2.55, range: 470, safeCount: 2, safeR: 72, dmg: 50, color: '#5ca8ff', cd: 15.5 },
        // Signature: thunder-sea storm annulus with a calm eye. minWindup 1.7
        // keeps the warning above the 1.6s fairness floor even under the
        // enrage 0.82x windup multiplier (1.9 * 0.82 = 1.558 -> 1.7 floor);
        // the ring only harms the inner/outer band, never the eye.
        // drift: the Stormwing flagship — at cast time the eye drifts to a
        // deterministic terrain-legal endpoint 150-170px sideways (see
        // findStormEyeDrift); no legal path keeps the anchored ring.
        { kind: 'donut', minPhase: 2, name: 'STORM EYE — SEEK THE EYE', windup: 1.9, minWindup: 1.7, innerR: 120, outerR: 310, safeInner: true, dmg: 30, color: '#59c9ff', cd: 8.0, drift: true },
      ],
    },
    // Coral Leviathan — owner-approved unique signature for the Tidemarch
    // Isles lair 'tide-boss' (wolf_matriarch archetype). Identical stats,
    // phases, adds and enrage to the shared wolf_matriarch kit; it only adds
    // the signature phase-2 riptide surge. The inverted donut is the distinct
    // opposite of the Stormwing safe eye: the inner core is lethal and the
    // answer is to STEP OUTSIDE. Selected solely through LAIR_SIGNATURE_KITS
    // (see getBossKit) — the Frostfang wolf_matriarch lair and every dungeon
    // boss keep the legacy kit.
    coral_leviathan_riptide: {
      enrageSec: 85,
      color: '#88c4ff',
      addTypes: ['spider', 'skeleton'],
      addWaveCd: 26,
      maxLiveAdds: 3,
      phases: [
        { hpRatio: 0.70, label: 'PHASE 2: PACK HOWL', speedMul: 1.16, cdMul: 0.82, dmgMul: 1.14, adds: ['spider', 'spider'] },
        { hpRatio: 0.35, label: 'PHASE 3: LUNAR FRENZY', speedMul: 1.30, cdMul: 0.70, dmgMul: 1.25, adds: ['spider', 'skeleton'] },
      ],
      patterns: [
        { kind: 'cone', name: 'FROST-FANG SNAP', windup: 1.0, range: 250, halfArc: 0.62, dmg: 28, color: '#7cc4ff', cd: 5.8 },
        { kind: 'lines', name: 'MOONLIT POUNCE', windup: 1.15, count: 3, p3Count: 5, length: 330, halfWidth: 24, dmg: 26, color: '#a8d8ff', cd: 6.6 },
        { kind: 'clusters', name: 'HOWLING FROSTFALL', windup: 1.2, count: 4, p3Count: 5, radius: 68, spread: 225, dmg: 25, color: '#75b8ff', cd: 7.0 },
        { kind: 'cataclysm', minPhase: 2, name: 'BLIZZARD HOWL', wardName: 'HEARTH WARD', windup: 2.55, range: 470, safeCount: 2, safeR: 72, dmg: 50, color: '#5ca8ff', cd: 15.5 },
        // Signature: reef riptide surge with a lethal inward core. minWindup
        // 1.7 keeps the warning above the 1.6s fairness floor even under the
        // enrage 0.82x windup multiplier (1.9 * 0.82 = 1.558 -> 1.7 floor);
        // the surge only harms the inner core — outside the core is safe.
        { kind: 'donut', minPhase: 2, name: 'RIPTIDE SURGE — STEP OUTSIDE', windup: 1.9, minWindup: 1.7, innerR: 150, outerR: 310, safeInner: false, dmg: 28, color: '#2fd6c3', cd: 8.0, hint: 'RIPTIDE SURGE — STEP OUTSIDE! The riptide drags the lethal surge inward — get OUTSIDE the crashing core!' },
      ],
    },
    // Rime Warden — owner-approved unique signature for the Frostveil lair
    // 'frost-boss' (wolf_matriarch archetype). Identical stats, phases, adds
    // and enrage to the shared wolf_matriarch kit; it only adds the signature
    // phase-2 glacier fracture. Three static fracture lanes run parallel to
    // the cast heading, centred on the player's cast-time position: the outer
    // lanes never overlap, so the adjacent sidestep gaps are always safe —
    // the lanes never pursue or re-aim. Selected solely through
    // LAIR_SIGNATURE_KITS (see getBossKit) — the Frostfang/Tidewrought
    // wolf_matriarch lairs, dungeons and every other boss keep the legacy kit.
    rime_warden_glacier_fracture: {
      enrageSec: 85,
      color: '#88c4ff',
      addTypes: ['spider', 'skeleton'],
      addWaveCd: 26,
      maxLiveAdds: 3,
      phases: [
        { hpRatio: 0.70, label: 'PHASE 2: PACK HOWL', speedMul: 1.16, cdMul: 0.82, dmgMul: 1.14, adds: ['spider', 'spider'] },
        { hpRatio: 0.35, label: 'PHASE 3: LUNAR FRENZY', speedMul: 1.30, cdMul: 0.70, dmgMul: 1.25, adds: ['spider', 'skeleton'] },
      ],
      patterns: [
        { kind: 'cone', name: 'FROST-FANG SNAP', windup: 1.0, range: 250, halfArc: 0.62, dmg: 28, color: '#7cc4ff', cd: 5.8 },
        { kind: 'lines', name: 'MOONLIT POUNCE', windup: 1.15, count: 3, p3Count: 5, length: 330, halfWidth: 24, dmg: 26, color: '#a8d8ff', cd: 6.6 },
        { kind: 'clusters', name: 'HOWLING FROSTFALL', windup: 1.2, count: 4, p3Count: 5, radius: 68, spread: 225, dmg: 25, color: '#75b8ff', cd: 7.0 },
        { kind: 'cataclysm', minPhase: 2, name: 'BLIZZARD HOWL', wardName: 'HEARTH WARD', windup: 2.55, range: 470, safeCount: 2, safeR: 72, dmg: 50, color: '#5ca8ff', cd: 15.5 },
        // Signature: three static parallel glacier fracture lanes centred on
        // the player's cast-time position. minWindup 1.7 keeps the warning
        // above the fairness floor even under the enrage 0.82x windup
        // multiplier (1.9 * 0.82 = 1.558 -> 1.7 floor). The lanes are fixed
        // at cast time (no pursuit, no jitter); with 120 spacing and 20
        // halfWidth the adjacent gaps between lanes stay walkable.
        { kind: 'lines', layout: 'parallel', minPhase: 2, name: 'GLACIER FRACTURE — FIND A GAP', windup: 2.0, minWindup: 1.7, count: 3, spacing: 120, length: 300, halfWidth: 20, dmg: 24, color: '#bfe9ff', cd: 9.0, hint: 'GLACIER FRACTURE — FIND A GAP! Sidestep between the parallel fracture lanes!' },
      ],
    },
    lich: {
      enrageSec: 90,
      color: '#c89bff',
      addTypes: ['skeleton', 'wraith'],
      addWaveCd: 28,
      maxLiveAdds: 3,
      // #19 counterplay: the phase-2 skeleton summons are named Soul Anchors.
      // Player/follower kills of BOTH exact anchors inside the window shatter
      // the ritual and buy a short respite from new special casts only.
      ritual: { windowSec: 12, respiteSec: 5 },
      phases: [
        { hpRatio: 0.70, label: 'PHASE 2: SOUL RIFT', speedMul: 1.14, cdMul: 0.82, dmgMul: 1.14, adds: ['skeleton', 'skeleton'] },
        { hpRatio: 0.35, label: 'PHASE 3: PHYLACTERY OVERDRIVE', speedMul: 1.26, cdMul: 0.70, dmgMul: 1.26, adds: ['wraith', 'skeleton'] },
      ],
      patterns: [
        { kind: 'donut', name: 'NECROTIC NOVA', windup: 1.30, innerR: 120, outerR: 320, safeInner: true, dmg: 34, color: '#c48eff', cd: 7.0 },
        { kind: 'lines', name: 'SOUL-BEAM CROSS', windup: 1.20, count: 4, p3Count: 6, length: 360, halfWidth: 24, dmg: 30, color: '#d8b4ff', cd: 6.8 },
        { kind: 'cataclysm', minPhase: 2, name: 'SOUL HARVEST', wardName: 'RUNE SANCTUARY', windup: 2.65, range: 500, safeCount: 2, safeR: 72, dmg: 55, color: '#b46cff', cd: 16.0 },
      ],
    },
    dread_archon: {
      enrageSec: 135,
      color: '#c07aff',
      addTypes: ['wraith', 'cultist', 'skeleton'],
      addWaveCd: 26,
      maxLiveAdds: 4,
      phases: [
        { hpRatio: 0.75, label: 'PHASE 2: VOID ASCENSION', speedMul: 1.12, cdMul: 0.86, dmgMul: 1.12, adds: ['wraith', 'cultist'] },
        { hpRatio: 0.45, label: 'PHASE 3: ASTRAL RIFT', speedMul: 1.22, cdMul: 0.75, dmgMul: 1.24, adds: ['wraith', 'skeleton'] },
        { hpRatio: 0.20, label: 'PHASE 4: FINAL JUDGMENT', speedMul: 1.34, cdMul: 0.66, dmgMul: 1.36, adds: ['cultist', 'wraith'] },
      ],
      patterns: [
        { kind: 'lines', name: 'VOID RAYS', windup: 1.20, count: 6, p3Count: 8, length: 400, halfWidth: 25, dmg: 34, color: '#cc88ff', cd: 6.5 },
        { kind: 'donut', name: 'ABYSSAL COLLAPSE', windup: 1.30, innerR: 125, outerR: 340, safeInner: true, dmg: 38, color: '#a864ff', cd: 7.2 },
        { kind: 'donut', minPhase: 3, name: 'MIRROR COLLAPSE — STEP OUTSIDE', windup: 1.60, minWindup: 1.60, innerR: 130, outerR: 300, safeInner: false, dmg: 34, color: '#9adcff', cd: 8.5 },
        { kind: 'clusters', name: 'SOUL METEORS', windup: 1.25, count: 5, p3Count: 6, radius: 76, spread: 250, dmg: 32, color: '#df9eff', cd: 7.0 },
        { kind: 'cataclysm', minPhase: 2, name: 'VOID ANNIHILATION', wardName: 'SANCTUARY WARD', windup: 2.75, range: 560, safeCount: 2, safeR: 72, dmg: 64, color: '#a044ff', cd: 15.0 },
      ],
    },
    // Moonfang Colossus — owner-approved unique signature for the Aurora
    // Wilds lair 'aurora-boss' (Vault of the Northlight / dread_archon
    // archetype). Identical stats, phases, adds and enrage to the shared
    // dread_archon kit; it only appends the signature phase-2 Northlight
    // Lance. The lance is a fixed cast-time directional cone: origin and
    // heading are locked where the beam opened (the shared cone engine never
    // re-aims or re-anchors it), so a genuine continuous sidestep out of the
    // narrow wedge always dodges the resolve. Selected solely through
    // LAIR_SIGNATURE_KITS (see getBossKit) — the Starfall/Dread/Aurora
    // dungeon Archons and every other dread_archon boss keep the legacy kit.
    moonfang_northlight_lance: {
      enrageSec: 135,
      color: '#c07aff',
      addTypes: ['wraith', 'cultist', 'skeleton'],
      addWaveCd: 26,
      maxLiveAdds: 4,
      phases: [
        { hpRatio: 0.75, label: 'PHASE 2: VOID ASCENSION', speedMul: 1.12, cdMul: 0.86, dmgMul: 1.12, adds: ['wraith', 'cultist'] },
        { hpRatio: 0.45, label: 'PHASE 3: ASTRAL RIFT', speedMul: 1.22, cdMul: 0.75, dmgMul: 1.24, adds: ['wraith', 'skeleton'] },
        { hpRatio: 0.20, label: 'PHASE 4: FINAL JUDGMENT', speedMul: 1.34, cdMul: 0.66, dmgMul: 1.36, adds: ['cultist', 'wraith'] },
      ],
      patterns: [
        { kind: 'lines', name: 'VOID RAYS', windup: 1.20, count: 6, p3Count: 8, length: 400, halfWidth: 25, dmg: 34, color: '#cc88ff', cd: 6.5 },
        { kind: 'donut', name: 'ABYSSAL COLLAPSE', windup: 1.30, innerR: 125, outerR: 340, safeInner: true, dmg: 38, color: '#a864ff', cd: 7.2 },
        { kind: 'donut', minPhase: 3, name: 'MIRROR COLLAPSE — STEP OUTSIDE', windup: 1.60, minWindup: 1.60, innerR: 130, outerR: 300, safeInner: false, dmg: 34, color: '#9adcff', cd: 8.5 },
        { kind: 'clusters', name: 'SOUL METEORS', windup: 1.25, count: 5, p3Count: 6, radius: 76, spread: 250, dmg: 32, color: '#df9eff', cd: 7.0 },
        { kind: 'cataclysm', minPhase: 2, name: 'VOID ANNIHILATION', wardName: 'SANCTUARY WARD', windup: 2.75, range: 560, safeCount: 2, safeR: 72, dmg: 64, color: '#a044ff', cd: 15.0 },
        // Signature: narrow fixed-heading Northlight Lance. The long 2.1s
        // windup (minWindup 1.7 keeps the warning above the fairness floor
        // even under the enrage 0.82x multiplier) and the tight 0.42 halfArc
        // make the beam a readable sidestep duel: step perpendicular out of
        // the frozen wedge and the resolve misses entirely. The wedge opens
        // at the cast-time origin/heading and never tracks, so moving during
        // the windup cannot bait a re-aim; resolve lands once, then clears.
        { kind: 'cone', minPhase: 2, name: 'NORTHLIGHT LANCE — SIDESTEP', windup: 2.1, minWindup: 1.7, range: 360, halfArc: 0.42, dmg: 34, color: '#d9a6ff', cd: 9.0, hint: 'NORTHLIGHT LANCE — SIDESTEP! The lance locks its heading — sidestep out of the frozen wedge!' },
      ],
    },
    // Astral Sentinel — owner-approved unique signature for the Starfall
    // lair 'star-boss' (Fallen Observatory / dread_archon archetype).
    // Identical stats, phases, adds, enrage and shared pattern rotation to
    // the legacy dread_archon kit; it only appends the phase-2 signature
    // ASTRAL ORBIT — IN, THEN OUT (two-beat fixed-center donut sequence;
    // see triggerPattern + updateTelegraphs). Selected solely through
    // LAIR_SIGNATURE_KITS (see getBossKit) — Fallen Observatory, the
    // shared dungeon dread Archons and every other lair keep the legacy kit.
    starfall_astral_orbit: {
      enrageSec: 135,
      color: '#c07aff',
      addTypes: ['wraith', 'cultist', 'skeleton'],
      addWaveCd: 26,
      maxLiveAdds: 4,
      phases: [
        { hpRatio: 0.75, label: 'PHASE 2: VOID ASCENSION', speedMul: 1.12, cdMul: 0.86, dmgMul: 1.12, adds: ['wraith', 'cultist'] },
        { hpRatio: 0.45, label: 'PHASE 3: ASTRAL RIFT', speedMul: 1.22, cdMul: 0.75, dmgMul: 1.24, adds: ['wraith', 'skeleton'] },
        { hpRatio: 0.20, label: 'PHASE 4: FINAL JUDGMENT', speedMul: 1.34, cdMul: 0.66, dmgMul: 1.36, adds: ['cultist', 'wraith'] },
      ],
      patterns: [
        { kind: 'lines', name: 'VOID RAYS', windup: 1.20, count: 6, p3Count: 8, length: 400, halfWidth: 25, dmg: 34, color: '#cc88ff', cd: 6.5 },
        { kind: 'donut', name: 'ABYSSAL COLLAPSE', windup: 1.30, innerR: 125, outerR: 340, safeInner: true, dmg: 38, color: '#a864ff', cd: 7.2 },
        { kind: 'donut', minPhase: 3, name: 'MIRROR COLLAPSE — STEP OUTSIDE', windup: 1.60, minWindup: 1.60, innerR: 130, outerR: 300, safeInner: false, dmg: 34, color: '#9adcff', cd: 8.5 },
        { kind: 'clusters', name: 'SOUL METEORS', windup: 1.25, count: 5, p3Count: 6, radius: 76, spread: 250, dmg: 32, color: '#df9eff', cd: 7.0 },
        { kind: 'cataclysm', minPhase: 2, name: 'VOID ANNIHILATION', wardName: 'SANCTUARY WARD', windup: 2.75, range: 560, safeCount: 2, safeR: 72, dmg: 64, color: '#a044ff', cd: 15.0 },
        // Signature: ASTRAL ORBIT — IN, THEN OUT. Beat 1 is a safeInner void
        // ring on a FIXED cast-time center (opt-in fixedCenter, never tracks):
        // dive into the calm inner astral EYE. Only after beat 1 fully
        // resolves does beat 2 open as the inverted core on the SAME center.
        // minWindup 1.7 keeps both real warnings above the fairness floor
        // even under the enrage 0.82x multiplier; per-beat damage is clamped
        // to the inherited 38 cap; a cast-time terrain probe skips the whole
        // sequence when no genuinely pathable in→eye→out lane exists.
        { kind: 'astralOrbit', minPhase: 2, name: 'ASTRAL ORBIT — IN, THEN OUT', windup: 1.9, minWindup: 1.7, innerR: 120, outerR: 340, beat2InnerR: 130, dmg: 34, color: '#b48cff', cd: 9.0, hint: 'ASTRAL ORBIT — IN! Dive into the calm astral EYE before the void ring collapses inward!', hint2: 'ASTRAL ORBIT — OUT! The astral core has inverted — get OUTSIDE the eye!' },
      ],
    },
    obsidian_behemoth: {
      enrageSec: 140,
      color: '#ff6a38',
      addTypes: ['golem', 'cultist', 'skeleton'],
      addWaveCd: 28,
      maxLiveAdds: 4,
      phases: [
        { hpRatio: 0.75, label: 'PHASE 2: MOLTEN CRUST', speedMul: 1.12, cdMul: 0.86, dmgMul: 1.14, adds: ['cultist', 'skeleton'] },
        { hpRatio: 0.45, label: 'PHASE 3: MAGMA SURGE', speedMul: 1.24, cdMul: 0.76, dmgMul: 1.26, adds: ['cultist', 'cultist'] },
        { hpRatio: 0.20, label: 'PHASE 4: CALDERA CORE', speedMul: 1.34, cdMul: 0.68, dmgMul: 1.38, adds: ['skeleton', 'cultist'] },
      ],
      patterns: [
        { kind: 'cone', name: 'MAGMA SWEEP', windup: 1.20, range: 290, halfArc: 0.80, dmg: 38, color: '#ff6a33', cd: 6.4 },
        { kind: 'donut', name: 'TECTONIC RING', windup: 1.35, innerR: 130, outerR: 350, safeInner: true, dmg: 40, color: '#ff8a3d', cd: 7.2 },
        { kind: 'clusters', name: 'MOLTEN BOULDERS', windup: 1.25, count: 5, p3Count: 6, radius: 78, spread: 250, dmg: 34, color: '#ff5c28', cd: 7.0 },
        { kind: 'cataclysm', minPhase: 2, name: 'OBSIDIAN ERUPTION', wardName: 'SHELTER WARD', windup: 2.80, range: 560, safeCount: 2, safeR: 74, dmg: 68, color: '#ff421c', cd: 15.5 },
      ],
    },
    abyssal_sovereign: {
      enrageSec: 145,
      color: '#ff4f86',
      addTypes: ['wraith', 'raider', 'cultist'],
      addWaveCd: 25,
      maxLiveAdds: 4,
      phases: [
        { hpRatio: 0.75, label: 'PHASE 2: RIFT DOMINION', speedMul: 1.14, cdMul: 0.85, dmgMul: 1.14, adds: ['wraith', 'raider'] },
        { hpRatio: 0.45, label: 'PHASE 3: CRIMSON ECLIPSE', speedMul: 1.25, cdMul: 0.74, dmgMul: 1.28, adds: ['cultist', 'wraith'] },
        { hpRatio: 0.20, label: 'PHASE 4: SOVEREIGN UNBOUND', speedMul: 1.36, cdMul: 0.65, dmgMul: 1.42, adds: ['raider', 'wraith'] },
      ],
      patterns: [
        { kind: 'cone', name: 'ABYSSAL CLEAVE', windup: 1.10, range: 280, halfArc: 0.78, dmg: 38, color: '#ff4f86', cd: 6.0 },
        { kind: 'lines', name: 'RIFT BEAMS', windup: 1.20, count: 6, p3Count: 8, length: 420, halfWidth: 25, dmg: 36, color: '#ff6ba0', cd: 6.5 },
        { kind: 'donut', name: "SOVEREIGN'S GAZE", windup: 1.30, innerR: 125, outerR: 350, safeInner: true, dmg: 40, color: '#ff3d78', cd: 7.0 },
        { kind: 'clusters', name: 'RIFT TEARS', windup: 1.20, count: 5, p3Count: 7, radius: 74, spread: 260, dmg: 34, color: '#ff70a8', cd: 6.8 },
        { kind: 'cataclysm', minPhase: 2, name: "SOVEREIGN'S OBLIVION", wardName: 'AEGIS WARD', windup: 2.75, range: 580, safeCount: 2, safeR: 72, dmg: 70, color: '#ff2b68', cd: 14.5 },
      ],
    },
  };

  // Ashfall Ash Titan (canonical 'ash-boss' lair): the exact inherited
  // Obsidian Behemoth kit plus ONE new phase-2 signature — MOLTEN CROSS —
  // BETWEEN THE RAYS. Four fixed cardinal-relative radial magma fracture
  // rays open from the Titan through the existing radial lines engine (no
  // shared logic changes), count 4 and stable 4 in phase 3 (no p3Count).
  // Unlike the Rime Warden's pursuit-free parallel glacier lanes, this is a
  // static cross anchored on the boss: minWindup 1.7 pins the readable
  // warning floor under enrage, and the diagonal gaps between adjacent rays
  // stay legal continuous sidestep paths under the engine's existing cast
  // jitter. The shared Behemoth kit itself and every other lair/dungeon
  // fall-through remain untouched.
  BOSS_KITS.ash_titan_molten_cross = Object.assign({}, BOSS_KITS.obsidian_behemoth, {
    patterns: BOSS_KITS.obsidian_behemoth.patterns.concat([
      { kind: 'lines', minPhase: 2, name: 'MOLTEN CROSS — BETWEEN THE RAYS', windup: 2.1, minWindup: 1.7, count: 4, length: 390, halfWidth: 28, dmg: 32, color: '#ff7a2f', cd: 9.0, hint: 'MOLTEN CROSS — BETWEEN THE RAYS! Four magma rays split the mesa — slip between them!' },
    ]),
  });

  // Sunscar Scarab Sovereign (canonical 'sun-boss' lair): the exact inherited
  // shared goblin_warlord kit plus ONE new phase-2 signature — SCARAB MIRROR
  // WINGS — HOLD THE GAP. Sunlight fractures into two wing cones locked at
  // cast-time angle ±0.62rad (halfArc .36 each — combined width identical to
  // the ordinary .72 halfArc cleave) with a readable central shadow gap:
  // the player reads and HOLDS/stepped inside the gap (or retreats beyond
  // range) instead of reflexively sidestepping. minWindup 1.7 pins the fair
  // warning floor under enrage; the shared Warlord kit and every other
  // lair/dungeon fall-through remain untouched. No new reward/actor/stat.
  BOSS_KITS.sun_scarab_mirror_wings = Object.assign({}, BOSS_KITS.goblin_warlord, {
    patterns: BOSS_KITS.goblin_warlord.patterns.concat([
      { kind: 'mirrorWings', minPhase: 2, name: 'SCARAB MIRROR WINGS — HOLD THE GAP', windup: 1.85, minWindup: 1.7, range: 265, halfArc: 0.36, wingOffset: 0.62, dmg: 30, color: '#ffc94c', cd: 6.5, hint: 'SCARAB MIRROR WINGS — HOLD THE GAP! Twin sunfire wings sweep in — hold the shadow gap between them!' },
    ]),
  });

  // Region lair signature map (owner-approved): authored lair id ->
  // unique kit name. The Verdant Marches Brambleheart lair, the Stormfang
  // Coast Stormwing Roc lair, the Tidemarch Isles Coral Leviathan lair, the
  // Frostveil Rime Warden lair, the Aurora Wilds Moonfang Colossus lair, the
  // Starfall Astral Sentinel lair, the Ashfall Ash Titan lair and the Sunscar
  // Scarab Sovereign lair are signed; every other lair, dungeon boss and
  // archetype falls through to the shared kit below, so legacy behavior is
  // untouched.
  const LAIR_SIGNATURE_KITS = { 'verdant-boss': 'verdant_brambleheart', 'storm-boss': 'stormwing_stormeye', 'tide-boss': 'coral_leviathan_riptide', 'frost-boss': 'rime_warden_glacier_fracture', 'aurora-boss': 'moonfang_northlight_lance', 'star-boss': 'starfall_astral_orbit', 'ash-boss': 'ash_titan_molten_cross', 'sun-boss': 'sun_scarab_mirror_wings' };

  function getBossKit(e) {
    if (!e) return null;
    const lairSig = e.lair && LAIR_SIGNATURE_KITS[e.lair.id];
    if (lairSig && BOSS_KITS[lairSig]) return BOSS_KITS[lairSig];
    const key = e.type || e.kind;
    if (BOSS_KITS[key]) return BOSS_KITS[key];
    if (e.kind && BOSS_KITS[e.kind]) return BOSS_KITS[e.kind];
    if (e.def && e.def.boss) return BOSS_KITS.goblin_warlord;
    return null;
  }

  // =========================================================================
  // 2. Rare Named Monsters (OSRS / Diablo Superuniques)
  // =========================================================================
  const RARE_ROSTER = [
    {
      id: 'bramblemaw', name: 'Bramblemaw the Gnarled', baseKind: 'spider',
      color: '#5dff9e', auraColor: '#ffd452',
      whisper: 'A venomous rustle stirs the canopy… Bramblemaw the Gnarled lurks nearby.',
      mechanic: { kind: 'clusters', name: 'VENOM PODS', windup: 1.2, count: 3, radius: 66, spread: 180, dmg: 22, color: '#5dff9e', cd: 6.8 },
      tiers: ['safe', 'mid'],
    },
    {
      id: 'grimfang', name: 'Grimfang the Bone-Collector', baseKind: 'skeleton',
      color: '#ffe38c', auraColor: '#c9a4ff',
      whisper: 'Rattling bones echo softly… Grimfang the Bone-Collector stalks this ground.',
      mechanic: { kind: 'donut', name: 'BONE-RING CAGE', windup: 1.3, innerR: 95, outerR: 245, safeInner: true, dmg: 24, color: '#ffe38c', cd: 7.4 },
      tiers: ['safe', 'mid', 'hot'],
    },
    {
      id: 'vaelis', name: 'Pyre-Scribe Vaelis', baseKind: 'cultist',
      color: '#ff9c42', auraColor: '#ffe066',
      whisper: 'The air smells of charred parchment… Pyre-Scribe Vaelis chants nearby.',
      mechanic: { kind: 'lines', name: 'CINDER CROSS', windup: 1.2, count: 4, length: 280, halfWidth: 22, dmg: 25, color: '#ff9c42', cd: 7.0 },
      tiers: ['mid', 'hot'],
    },
    {
      id: 'kragiron', name: 'Krag-Iron the Crusher', baseKind: 'golem',
      color: '#6ce8ff', auraColor: '#ffd166',
      whisper: 'A low tremor vibrates underfoot… Krag-Iron the Crusher patrols nearby.',
      mechanic: { kind: 'donut', name: 'SEISMIC AFTERSHOCK', windup: 1.35, innerR: 105, outerR: 270, safeInner: true, dmg: 28, color: '#6ce8ff', cd: 7.6 },
      tiers: ['mid', 'hot'],
    },
    {
      id: 'skulker', name: 'Mire-Wretch Skulker', baseKind: 'goblin',
      color: '#c978ff', auraColor: '#7dffb2',
      whisper: 'A wicked cackle drifts on the breeze… Mire-Wretch Skulker is close.',
      mechanic: { kind: 'clusters', name: 'BLIGHT FLASKS', windup: 1.15, count: 3, radius: 64, spread: 175, dmg: 21, color: '#c978ff', cd: 6.4 },
      tiers: ['safe', 'mid'],
    },
    {
      id: 'korvath', name: 'Dusk-Reaver Korvath', baseKind: 'raider',
      color: '#ff6678', auraColor: '#ffd166',
      whisper: 'Steel scrapes against whetstone in the shadows… Dusk-Reaver Korvath watches.',
      mechanic: { kind: 'cone', name: 'PHANTOM CLEAVE', windup: 1.05, range: 225, halfArc: 0.68, dmg: 26, color: '#ff6678', cd: 6.2 },
      tiers: ['safe', 'mid', 'hot'],
    },
    {
      id: 'sylva', name: 'Wailing Matron Sylva', baseKind: 'wraith',
      color: '#64ffd6', auraColor: '#c8a4ff',
      whisper: 'A mournful hum chills your spine… Wailing Matron Sylva drifts nearby.',
      mechanic: { kind: 'donut', name: 'SOUL-DRAIN PULSE', windup: 1.3, innerR: 100, outerR: 260, safeInner: true, dmg: 26, color: '#64ffd6', cd: 7.2 },
      tiers: ['mid', 'hot'],
    },
    {
      id: 'morvud', name: 'Rotting Thane Morvud', baseKind: 'zombie',
      color: '#b8f25c', auraColor: '#ffd060',
      whisper: 'Foul mist pools between the stones… Rotting Thane Morvud lumbers near.',
      mechanic: { kind: 'clusters', name: 'PLAGUE ERUPTION', windup: 1.25, count: 4, radius: 68, spread: 195, dmg: 24, color: '#b8f25c', cd: 7.0 },
      tiers: ['safe', 'mid', 'hot'],
    },
    {
      id: 'malrik', name: 'Cinder-Lord Malrik', baseKind: 'cultist',
      color: '#ff5e3a', auraColor: '#ffdd66',
      whisper: 'Floating embers drift from nowhere… Cinder-Lord Malrik walks these parts.',
      mechanic: { kind: 'clusters', name: 'METEOR RAIN', windup: 1.2, count: 4, radius: 70, spread: 215, dmg: 29, color: '#ff5e3a', cd: 6.8 },
      tiers: ['hot'],
    },
    {
      id: 'vexis', name: 'Gilded-Eye Vexis', baseKind: 'wraith',
      color: '#ffd859', auraColor: '#9c7aff',
      whisper: 'A golden shimmer bends the light nearby… Gilded-Eye Vexis has manifested.',
      mechanic: { kind: 'lines', name: 'ARCANE PRISM', windup: 1.2, count: 4, length: 300, halfWidth: 22, dmg: 28, color: '#ffd859', cd: 6.8 },
      tiers: ['safe', 'mid', 'hot'],
    },
    {
      id: 'sentinel', name: 'Starless Sentinel', baseKind: 'golem',
      color: '#8fa8ff', auraColor: '#e6ecff',
      whisper: 'A hollow hush swallows the wind… Starless Sentinel stands vigil over the dark.',
      mechanic: { kind: 'lines', name: 'VOID LANCES', windup: 1.32, count: 3, length: 280, halfWidth: 22, dmg: 26, color: '#8fa8ff', cd: 7.4 },
      tiers: ['mid', 'hot'],
    },
    {
      id: 'widow', name: 'Lantern Widow', baseKind: 'spider',
      color: '#ffb84d', auraColor: '#ffe08a',
      whisper: 'Warm lantern-light flickers where no flame burns… Lantern Widow weaves her glow.',
      mechanic: { kind: 'clusters', name: 'LANTERN EMBERS', windup: 1.28, count: 3, radius: 66, spread: 180, dmg: 23, color: '#ffb84d', cd: 6.9 },
      tiers: ['safe', 'mid'],
    },
    {
      id: 'revenant', name: 'Moonlit Revenant', baseKind: 'skeleton',
      color: '#cfe6ff', auraColor: '#9db8ff',
      whisper: 'Moonlight pools on bare bone… Moonlit Revenant rises with the star-tide.',
      mechanic: { kind: 'cone', name: 'CRESCENT REAVE', windup: 1.27, range: 230, halfArc: 0.75, dmg: 25, color: '#cfe6ff', cd: 7.1 },
      tiers: ['mid', 'hot'],
    },
  ];

  // Named Superunique signature ingredient hunts: each real generated named
  // actor targets exactly one EXISTING bonus material/consumable slot from the
  // five-item catalog below — themed, not extra loot, no new items, no save
  // mutation. Unknown/non-roster actors keep the old random bonus pick.
  const SIGNATURE_LOOT = {
    bramblemaw: 'super_restore', morvud: 'super_restore', widow: 'super_restore',
    skulker: 'super_restore', kragiron: 'runite_bar', sentinel: 'runite_bar',
    grimfang: 'soul_gem', sylva: 'soul_gem', vexis: 'soul_gem', revenant: 'soul_gem',
    vaelis: 'rare_core', malrik: 'rare_core', korvath: 'cooked_shark',
  };

  // The signature item only counts when the actor is a real generated
  // superunique AND its themed material still exists in the live catalog;
  // otherwise callers must fall back to the original valid pool (no false
  // hints, no minted unknown ids).
  function signatureLootId(enemy) {
    if (!enemy || !enemy.isSuperunique || !enemy.superunique) return null;
    const id = SIGNATURE_LOOT[enemy.superunique.id];
    return (id && RS.ITEMS && RS.ITEMS[id]) ? id : null;
  }

  // =========================================================================
  // 3. Module State
  // =========================================================================
  const state = {
    active: false,
    telegraphs: [],       // active learnable boss & superunique telegraphs
    rares: [],            // { enemy, def, announced, slain }
    whisper: null,        // { text, color, t, dur }
    zoneCheckT: 0,
    visitedZones: {},
    maxRaresPerWorld: 2,
    rng: Math.random,
    respiteBosses: new Set(),
    anchorRitual: null,      // #19 Soul Anchor ritual window (lich phase 2)
  };

  function makeRng(seed) {
    let s = (seed || 0x9e3779b9) >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // =========================================================================
  // 4. Subtle Whisper Banner UI
  // =========================================================================
  function showWhisper(text, color, dur) {
    state.whisper = { text: text, color: color || '#ffd86b', t: 0, dur: Math.min(dur || 2.5, 2.5) };
    const el = document.getElementById('rare-whisper');
    if (!el) return;
    const txt = el.querySelector('.rw-text');
    if (txt) txt.textContent = text;
    el.style.setProperty('--rw-col', state.whisper.color);
    el.classList.remove('hidden');
    el.classList.add('show');
    if (RS.UI && RS.UI.layoutNotices) RS.UI.layoutNotices();
  }

  function hideWhisper() {
    state.whisper = null;
    const el = document.getElementById('rare-whisper');
    if (!el) return;
    el.classList.remove('show');
    el.classList.add('hidden');
    if (RS.UI && RS.UI.layoutNotices) RS.UI.layoutNotices();
  }

  // =========================================================================
  // 5. Boss Initialization, Multi-Phase, Adds & Enrage Timer
  // =========================================================================
  function ensureBossState(e) {
    if (!e || !e.def || !e.def.boss || e._bossKitInit) return;
    const kit = getBossKit(e);
    if (!kit) return;
    e._bossKitInit = true;
    e._bossKit = kit;
    e._bossEngaged = false;
    e._enrageMax = kit.enrageSec || 90;
    e._enrageT = 0;
    e._enraged = false;
    e._enrageWarn20 = false;
    e._enrageWarn10 = false;
    e._mechCd = 3.2 + Math.random() * 1.6;
    e._mechIdx = 0;
    e._addWaveCd = kit.addWaveCd || 28;
    e._activeCastLabel = '';
    e._activeCastT = 0;
    e._bossAddList = [];
    // Ensure bossMaxPhases reflects our enhanced phase list
    if (kit.phases && kit.phases.length + 1 > (e.bossMaxPhases || 1)) {
      e.bossMaxPhases = kit.phases.length + 1;
    }
    e._kitPhaseIdx = 0;
  }

  function spawnBossAdds(boss, types, combat, world, color) {
    if (!types || !types.length || !combat || !combat.enemies || !RS.Enemy) return;
    const kit = boss._bossKit;
    const cap = (kit && kit.maxLiveAdds) || 3;
    // Prune dead adds from tracking list
    boss._bossAddList = (boss._bossAddList || []).filter(function (a) { return a && a.alive && !a.removed; });
    if (boss._bossAddList.length >= cap) return;

    const rng = combat.rng || Math.random;
    for (let i = 0; i < types.length && boss._bossAddList.length < cap; i++) {
      const stype = types[i];
      const sdef = RS.ENEMY_TYPES && RS.ENEMY_TYPES[stype];
      if (!sdef) continue;
      // Collision-validated bounded spawn search: try the authored ring spot
      // and its opposite first, then additional angles/radii. Never place an
      // add on the boss or on another live reinforcement, and never inside a
      // blocked tile. If no actual legal site exists, skip this add (counts
      // stay consistent) and let a later natural wave retry.
      const occupied = [];
      for (let k = 0; k < combat.enemies.length; k++) {
        const m = combat.enemies[k];
        if (m && m !== boss && m.alive && !m.removed && m._isBossAdd) {
          occupied.push({ x: m.x, y: m.y, r: m.r || 0 });
        }
      }
      occupied.push({ x: boss.x, y: boss.y, r: boss.r || 0 });
      const freeAt = function (x, y) {
        if (world && world.isBlocked && world.isBlocked(x, y, sdef.r + 8)) return false;
        for (let k = 0; k < occupied.length; k++) {
          const s = occupied[k];
          if (Math.hypot(x - s.x, y - s.y) < sdef.r + s.r + 4) return false;
        }
        return true;
      };
      const a0 = (i / types.length) * TAU + Math.random() * 0.9;
      const radii = [boss.r + 78, 55, boss.r + 40];
      let sx = null, sy = null;
      for (let ri = 0; ri < radii.length && sx === null; ri++) {
        for (let k = 0; k < 16 && sx === null; k++) {
          const a = (k % 2 === 0 ? a0 : a0 + Math.PI) + Math.floor(k / 2) * (TAU / 8);
          const cx = boss.x + Math.cos(a) * radii[ri];
          const cy = boss.y + Math.sin(a) * radii[ri];
          if (freeAt(cx, cy)) { sx = cx; sy = cy; }
        }
      }
      if (sx === null) continue;
      // Correct Enemy constructor signature: (kind, x, y, rng, world, zone, zoneTier, camp)
      const add = new RS.Enemy(stype, sx, sy, rng, world, boss.zone, boss.zoneTier, boss.camp);
      add._isBossAdd = true;
      if (combat.player && add.alert) add.alert(combat, combat.player.x, combat.player.y);
      if (boss.camp && boss.camp.members) boss.camp.members.push(add);
      combat.enemies.push(add);
      boss._bossAddList.push(add);
      if (RS.Render) {
        RS.Render.spawnSparks(sx, sy, 12, color || '#ffcf40');
        RS.Render.spawnShockwave(sx, sy, 42);
      }
    }
  }

  // =========================================================================
  // 5b. Soul Anchor Ritual (#19 Lich phase-2 counterplay)
  // =========================================================================
  // The ritual is declarative: only kits carrying `ritual` (the Lich) ever
  // open it. It tracks the EXACT phase-2 summon actors — never a kind match —
  // credits only genuine player/follower deaths (combat.js _playerSideDamage
  // / _unassistedNpcKill), and grants no HP, XP, loot or enrage relief: the
  // reward is purely a brief window where no NEW boss special may cast.
  function clearAnchorRitual() {
    state.anchorRitual = null;
  }

  function beginAnchorRitual(boss, anchors, kit) {
    for (let i = 0; i < anchors.length; i++) anchors[i]._soulAnchor = true;
    const cfg = kit.ritual || {};
    state.anchorRitual = {
      boss: boss,
      anchors: anchors.slice(),
      t: 0,
      credited: 0,
      windowSec: cfg.windowSec || 12,
      respiteSec: cfg.respiteSec || 5,
    };
    const col = kit.color || '#c89bff';
    if (RS.Render) {
      RS.Render.spawnFloat('SOUL ANCHORS!', boss.x, boss.y - 92, col, 16);
      for (let i = 0; i < anchors.length; i++) {
        RS.Render.spawnSparks(anchors[i].x, anchors[i].y, 8, col);
      }
    }
    if (RS.UI && RS.UI.showHint) {
      RS.UI.showHint(boss.displayName() + ' binds two SOUL ANCHORS — shatter both before the rift seals!', 4.2);
    }
  }

  // Ritual credit runs before updateBoss applies this frame's HP transitions.
  // Use the same inclusive threshold so phase three wins on the crossing frame.
  function inSoulRift(boss, enemies) {
    return boss.alive && !boss.removed && enemies.includes(boss) &&
      boss.bossPhase === 2 && boss.maxHp > 0 &&
      boss.hp / boss.maxHp > boss._bossKit.phases[1].hpRatio;
  }

  function resetSoulRift() {
    clearAnchorRitual();
    // World swaps retain the old enemies, but the incoming ctx cannot see them.
    for (const boss of state.respiteBosses) boss._soulRespiteT = 0;
    state.respiteBosses.clear();
  }

  function updateAnchorRitual(dt, ctx) {
    const enemies = ctx.combat.enemies || [];
    // Tick even when the boss disengages or the player is out of range.
    for (const boss of state.respiteBosses) {
      boss._soulRespiteT = inSoulRift(boss, enemies) ? Math.max(0, boss._soulRespiteT - dt) : 0;
      if (!boss._soulRespiteT) state.respiteBosses.delete(boss);
    }

    const r = state.anchorRitual;
    if (!r) return;
    const boss = r.boss;
    if (!inSoulRift(boss, enemies)) {
      clearAnchorRitual();
      return;
    }
    let broken = false;
    for (let i = 0; i < r.anchors.length; i++) {
      const a = r.anchors[i];
      if (!a || a._soulAnchorCredited) continue;
      if (a.alive && !a.removed) continue;
      if (a._playerSideDamage && !a._unassistedNpcKill) {
        a._soulAnchorCredited = true;
        r.credited += 1;
        if (RS.Render) RS.Render.spawnFloat('ANCHOR SHATTERED!', a.x, a.y - 40, '#c89bff', 14);
        if (r.credited >= r.anchors.length) broken = true;
      } else {
        // Anchor lost without genuine player/follower credit: ritual fails.
        clearAnchorRitual();
        return;
      }
    }
    if (broken) {
      clearAnchorRitual();
      // Respite gates NEW special casts only (section 4 early-return);
      // normal attacks, add waves, HP and the enrage clock keep running.
      boss._soulRespiteT = r.respiteSec;
      state.respiteBosses.add(boss);
      if (RS.Render) {
        RS.Render.spawnShockwave(boss.x, boss.y, (boss.r || 28) * 4);
        RS.Render.spawnFloat('SOUL ANCHORS SHATTERED — RITUAL BROKEN!', boss.x, boss.y - 96, '#eaffd0', 18);
      }
      if (RS.UI && RS.UI.showHint) {
        RS.UI.showHint('SOUL ANCHORS SHATTERED — the Lich loses the ritual! Breather window — press the advantage!', 4.2);
      }
      if (RS.Audio && RS.Audio.explosion) RS.Audio.explosion(true);
      if (ctx.combat && ctx.combat.camera && ctx.combat.camera.addShake) ctx.combat.camera.addShake(0.5);
      return;
    }
    r.t += dt;
    if (r.t >= r.windowSec) clearAnchorRitual(); // window expired: rift seals (silent)
  }

  function updateBoss(e, dt, ctx) {
    ensureBossState(e);
    const kit = e._bossKit;
    if (!kit || !e.alive || e.removed) return;

    const p = ctx.player;
    const combat = ctx.combat;
    const world = ctx.world;
    if (!p || !p.alive) return;

    const dist = Math.hypot(p.x - e.x, p.y - e.y);
    const sees = (e.state === 'chase' || e.state === 'attack' || e.alerted || dist < (e.def.sight || 520) * 0.92);

    // Engage boss encounter once damaged or alerted nearby
    if (!e._bossEngaged && (e.hp < e.maxHp || (sees && dist < 560))) {
      e._bossEngaged = true;
    }

    if (!e._bossEngaged) return;

    // Gentle disengage decay if player flees very far away
    if (dist > 1150 && !sees) {
      e._enrageT = Math.max(0, e._enrageT - dt * 0.5);
      if (e._enrageT === 0) e._bossEngaged = false;
      return;
    }

    if (e._activeCastT > 0) {
      e._activeCastT = Math.max(0, e._activeCastT - dt);
      if (e._activeCastT === 0) e._activeCastLabel = '';
    }

    // --- 1. Multi-phase threshold transitions ---
    const ratio = e.maxHp > 0 ? (e.hp / e.maxHp) : 1;
    const phases = kit.phases || [];
    let phase2Spawned = null; // #19: exact actors of this frame's phase-2 summons
    while (e._kitPhaseIdx < phases.length && ratio <= phases[e._kitPhaseIdx].hpRatio) {
      const ph = phases[e._kitPhaseIdx];
      e._kitPhaseIdx += 1;
      const targetPhase = e._kitPhaseIdx + 1;
      if ((e.bossPhase || 1) < targetPhase) e.bossPhase = targetPhase;
      if (ph.speedMul) e._phaseSpeedMul = Math.max(e._phaseSpeedMul || 1, ph.speedMul);
      if (ph.cdMul) e._phaseCdMul = Math.min(e._phaseCdMul || 1, ph.cdMul);
      if (ph.dmgMul) e.dmgMul = Math.max(e.dmgMul || 1, (e._baseDmgMul || 1) * ph.dmgMul);

      const col = kit.color || '#ffcf40';
      if (RS.Render) {
        RS.Render.spawnShockwave(e.x, e.y, (e.r || 28) * 5.8);
        RS.Render.spawnSparks(e.x, e.y, 28, col);
        RS.Render.spawnFloat(ph.label, e.x, e.y - 72, col, 17);
      }
      if (RS.UI && RS.UI.showHint) {
        RS.UI.showHint(e.displayName() + ' — ' + ph.label + '!', 3.8);
      }
      if (RS.Audio && RS.Audio.explosion) RS.Audio.explosion(true);
      if (combat && combat.camera) combat.camera.addShake(0.65);

      if (ph.adds && ph.adds.length) {
        if (targetPhase === 2 && kit.ritual) {
          const beforeList = e._bossAddList || [];
          spawnBossAdds(e, ph.adds, combat, world, col);
          const fresh = [];
          const afterList = e._bossAddList || [];
          for (let li = 0; li < afterList.length; li++) {
            if (beforeList.indexOf(afterList[li]) === -1) fresh.push(afterList[li]);
          }
          phase2Spawned = fresh;
        } else {
          spawnBossAdds(e, ph.adds, combat, world, col);
        }
      }
      // Slight breather before next special pattern
      e._mechCd = Math.max(e._mechCd, 2.2);
    }

    // --- 1b. Soul Anchor ritual opening (ritual kits, genuine phase 2 only) ---
    // A same-hit skip straight to phase 3, or a missing/short spawn (no legal
    // site), never opens the ritual; only the exact phase-2 actors anchor it.
    if (kit.ritual && !state.anchorRitual && (e.bossPhase || 1) === 2 &&
        phase2Spawned && phase2Spawned.length >= 2) {
      beginAnchorRitual(e, phase2Spawned, kit);
    }

    // --- 2. Enrage timer ---
    if (!e._enraged) {
      e._enrageT += dt;
      const left = Math.max(0, e._enrageMax - e._enrageT);
      if (left <= 20 && !e._enrageWarn20) {
        e._enrageWarn20 = true;
        if (RS.Render) RS.Render.spawnFloat('ENRAGE IN 20s!', e.x, e.y - 68, '#ff7058', 15);
        if (RS.UI && RS.UI.showHint) RS.UI.showHint(e.displayName() + ' grows restless — Enrage in 20s!', 3.2);
      }
      if (left <= 10 && !e._enrageWarn10) {
        e._enrageWarn10 = true;
        if (RS.Render) RS.Render.spawnFloat('ENRAGE IN 10s!', e.x, e.y - 68, '#ff3d3d', 16);
      }
      if (e._enrageT >= e._enrageMax) {
        e._enraged = true;
        e.dmgMul = (e.dmgMul || 1) * 1.65;
        e._phaseSpeedMul = (e._phaseSpeedMul || 1) * 1.35;
        e._phaseCdMul = (e._phaseCdMul || 1) * 0.65;
        if (RS.Render) {
          RS.Render.spawnShockwave(e.x, e.y, 240);
          RS.Render.spawnSparks(e.x, e.y, 38, '#ff2e2e');
          RS.Render.spawnFloat('ENRAGED!', e.x, e.y - 78, '#ff3333', 20);
        }
        if (RS.UI && RS.UI.showHint) {
          RS.UI.showHint(e.displayName() + ' HAS ENRAGED! (+65% DMG, +35% SPD)', 4.5);
        }
        if (RS.Audio && RS.Audio.explosion) RS.Audio.explosion(true);
        if (combat && combat.camera) combat.camera.addShake(0.95);
      }
    }

    // --- 3. Periodic Add Waves (Phase 2+) ---
    if ((e.bossPhase || 1) >= 2 && kit.addTypes && kit.addTypes.length && dist < 760) {
      e._addWaveCd -= dt * (e._enraged ? 1.35 : 1);
      if (e._addWaveCd <= 0) {
        e._addWaveCd = (kit.addWaveCd || 28) * (e._enraged ? 0.72 : 1);
        const pick = kit.addTypes[Math.floor(Math.random() * kit.addTypes.length)];
        spawnBossAdds(e, [pick], combat, world, kit.color);
        if (RS.Render) RS.Render.spawnFloat('REINFORCEMENTS!', e.x, e.y - 54, kit.color, 13);
      }
    }

    // --- 4. Learnable Telegraphed Mechanic Rotation ---
    if (dist > 640) return;
    // Don't overlap a boss's own heavy slam windup or an existing telegraph from this boss
    if (e.windup >= 0) return;
    for (let i = 0; i < state.telegraphs.length; i++) {
      if (state.telegraphs[i].owner === e) return;
    }

    // #19 Soul Anchor respite: blocks NEW special casts only. Active
    // telegraphs still resolve; normal attacks, add waves and enrage continue.
    if ((e._soulRespiteT || 0) > 0) return;

    e._mechCd -= dt * (e._enraged ? 1.45 : (1 / (e._phaseCdMul || 1)));
    if (e._mechCd <= 0) {
      const phase = e.bossPhase || 1;
      const eligible = kit.patterns.filter(function (pat) {
        return !pat.minPhase || phase >= pat.minPhase;
      });
      if (!eligible.length) return;
      const pat = eligible[e._mechIdx % eligible.length];
      e._mechIdx += 1;
      triggerPattern(e, pat, ctx);
      const baseCd = pat.cd || 7.0;
      e._mechCd = baseCd * (e._phaseCdMul || 1) * (e._enraged ? 0.68 : 1);
    }
  }

  // =========================================================================
  // 6. Telegraph Pattern Spawning & Resolution
  // =========================================================================
  // Ward center placement. Random samples keep authored variety, but when they
  // are exhausted (or all land in walls) a bounded deterministic ring sweep
  // guarantees a genuinely clear physical center: real radius-42 center
  // clearance via world.isBlocked plus >=165 separation from existing wards.
  // Returns null only when no valid center exists at all — the caller then
  // fails safe by skipping the special instead of emitting a misleading
  // blocked/duplicate ward (boss keeps normal attacks).
  function findSafeSpotPos(boss, world, minD, maxD, existing) {
    const clear = function (x, y) {
      if (world && world.isBlocked && world.isBlocked(x, y, 42)) return false;
      for (let i = 0; i < existing.length; i++) {
        if (Math.hypot(x - existing[i].x, y - existing[i].y) < 165) return false;
      }
      return true;
    };
    for (let tries = 0; tries < 24; tries++) {
      const a = Math.random() * TAU;
      const d = minD + Math.random() * (maxD - minD);
      const x = boss.x + Math.cos(a) * d;
      const y = boss.y + Math.sin(a) * d;
      if (clear(x, y)) return { x: x, y: y };
    }
    // Bounded deterministic fallback: 9 rings x 48 angles = 432 checks max.
    for (let d = minD; d <= maxD + 0.001; d += 20) {
      for (let i = 0; i < 48; i++) {
        const a = i * TAU / 48;
        const x = boss.x + Math.cos(a) * d;
        const y = boss.y + Math.sin(a) * d;
        if (clear(x, y)) return { x: x, y: y };
      }
    }
    return null;
  }

  // Stormwing signature (Stormfang Coast 'storm-boss' lair only): the STORM
  // EYE donut does not stay anchored under the caster. At cast time a
  // deterministic sideways endpoint 150-170px perpendicular to the cast
  // heading is sampled against the actual lair: the endpoint must clear
  // solid geometry and every campfire exclusion at the player's real radius,
  // and BOTH the swept ring path (cast center -> eye) and the reach path
  // (cast-time player -> eye) must be continuously walkable. First legal
  // candidate wins, so identical cast state always yields the identical eye
  // — readable warning, skill-based reward, no luck. Returns null when
  // nothing is legal: the caller then keeps the classic anchored ring and no
  // mastery is ever possible for that cast.
  function findStormEyeDrift(boss, p, world, ang) {
    if (!world || !world.isBlocked || !world.campfireAt) return null;
    const pr = (p && p.r) || 14;
    const legal = function (x, y) {
      return !world.isBlocked(x, y, pr) && !world.campfireAt(x, y, pr);
    };
    // Continuous <=8px sampling, matching the fairness audit resolution.
    const clear = function (ax, ay, bx, by) {
      const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 8);
      for (let i = 0; i <= n; i++) {
        const t = n > 0 ? i / n : 0;
        if (!legal(ax + (bx - ax) * t, ay + (by - ay) * t)) return false;
      }
      return true;
    };
    // Deterministic sweep: both perpendicular sides, nearest-first distance.
    for (let s = 0; s < 2; s++) {
      const side = s === 0 ? Math.PI / 2 : -Math.PI / 2;
      for (let d = 150; d <= 170; d += 5) {
        const a = ang + side;
        const ex = boss.x + Math.cos(a) * d;
        const ey = boss.y + Math.sin(a) * d;
        if (!legal(ex, ey)) continue;
        if (!clear(boss.x, boss.y, ex, ey)) continue;
        if (!clear(p.x, p.y, ex, ey)) continue;
        return { sx: boss.x, sy: boss.y, ex: ex, ey: ey };
      }
    }
    return null;
  }

  function triggerPattern(e, pat, ctx) {
    const p = ctx.player;
    const world = ctx.world;
    const phase = e.bossPhase || 1;
    const ang = Math.atan2(p.y - e.y, p.x - e.x);
    const windupMul = e._enraged ? 0.82 : 1.0;
    // Patterns may pin an authored warning floor (minWindup) that enrage
    // speed-up must never shave below (Mirror Collapse fairness guarantee).
    const dur = Math.max(0.75, pat.minWindup || 0, (pat.windup || 1.2) * windupMul);
    const dmg = Math.round((pat.dmg || 26) * (e.dmgMul || 1));
    const col = pat.color || (e._bossKit && e._bossKit.color) || '#ff9a4c';

    // --- ASTRAL ORBIT — IN, THEN OUT (Starfall lair signature, phase 2+) ---
    // Two-beat sequence on ONE fixed cast-time center (fixedCenter opt-in;
    // neither beat re-anchors to the moving boss). Beat 1 is the safeInner
    // void ring — the calm inner EYE is the shelter. Beat 2 (inverted core)
    // is opened by updateTelegraphs only after this beat fully resolves.
    // Fail-safe: probe the REAL lair terrain for genuine inward→outward
    // lanes; with too few, the whole signature is skipped — no float, hint,
    // telegraph or damage. Per-beat damage is clamped to the inherited 38.
    if (pat.kind === 'astralOrbit') {
      if (!world || typeof world.isBlocked !== 'function') return;
      const probeR = (p && p.r) || 12;
      const segLegal = function (ax, ay, zx, zy) {
        for (let s = 0; s <= 40; s++) {
          const x = ax + (zx - ax) * s / 40, y = ay + (zy - ay) * s / 40;
          if (world.isBlocked(x, y, probeR)) return false;
          if (world.campfireAt && world.campfireAt(x, y, probeR)) return false;
        }
        return true;
      };
      let lanes = 0;
      for (let i = 0; i < 16 && lanes < 2; i++) {
        const a = i * Math.PI / 8, ca = Math.cos(a), sa = Math.sin(a);
        if (segLegal(e.x + ca * 220, e.y + sa * 220, e.x + ca * 92, e.y + sa * 92) &&
            segLegal(e.x + ca * 92, e.y + sa * 92, e.x + ca * 205, e.y + sa * 205)) lanes++;
      }
      if (lanes < 2) return; // no genuinely pathable in→eye→out route: skip
      const oInner = pat.innerR || 120, oOuter = pat.outerR || 340;
      const oDmg = Math.min(38, Math.round((pat.dmg || 34) * (e.dmgMul || 1)));
      e._activeCastLabel = '⚔ ASTRAL ORBIT — IN!';
      e._activeCastT = dur + 0.35;
      if (RS.Render && RS.Render.spawnFloat) RS.Render.spawnFloat(pat.name, e.x, e.y - (e.r || 24) - 26, col, 14);
      if (RS.Audio && RS.Audio.charge) RS.Audio.charge();
      if (RS.UI && RS.UI.showHint) RS.UI.showHint(pat.hint || (pat.name + ' — IN! Reach the calm astral EYE!'), dur);
      state.telegraphs.push({
        kind: 'donut', owner: e, x: e.x, y: e.y,
        innerR: oInner, outerR: oOuter, safeInner: true,
        t: 0, dur: dur, dmg: oDmg, color: col, label: pat.name,
        fixedCenter: true,
        orbit: { beat: 1, justCast: true, world: world, pat: pat, innerR: pat.beat2InnerR || 130, outerR: oOuter, dmg: oDmg, dur: dur },
      });
      return;
    }

    // --- SCARAB MIRROR WINGS — HOLD THE GAP (Sunscar lair signature, phase 2+) ---
    // Sunlight fractures into TWO fixed wing cones at cast-time angle ±0.62rad
    // (halfArc .36 each — combined total width identical to the ordinary .72
    // halfArc cleave), leaving a safe central shadow gap. Both wings reuse the
    // existing native cone renderer/resolver unchanged and share the ordinary
    // single-hit damage budget (disjoint arcs, no double hit). Fail closed:
    // probe the REAL radius-aware cast-time corridor to the gap center and to
    // both wing approaches (samples ≤12u at the player's real radius, world.
    // isBlocked + native campfire boundary) BEFORE emitting any cue, float,
    // hint or telegraph — a blocked center or either flank skips the whole
    // signature silently (boss keeps normal attacks). No reaim, no random.
    if (pat.kind === 'mirrorWings') {
      if (!world || typeof world.isBlocked !== 'function') return;
      const probeR = (p && p.r) || 12;
      const wingAng = pat.wingOffset || 0.62;
      const probeR0 = 205;
      const segLegal = function (ax, ay, zx, zy) {
        const steps = Math.max(1, Math.ceil(Math.hypot(zx - ax, zy - ay) / 12));
        for (let s = 0; s <= steps; s++) {
          const x = ax + (zx - ax) * s / steps, y = ay + (zy - ay) * s / steps;
          if (world.isBlocked(x, y, probeR)) return false;
          if (world.campfireAt && world.campfireAt(x, y, probeR)) return false;
        }
        return true;
      };
      const cx = e.x + Math.cos(ang) * probeR0, cy = e.y + Math.sin(ang) * probeR0;
      const lx = e.x + Math.cos(ang - wingAng) * probeR0, ly = e.y + Math.sin(ang - wingAng) * probeR0;
      const rx = e.x + Math.cos(ang + wingAng) * probeR0, ry = e.y + Math.sin(ang + wingAng) * probeR0;
      // Clear radial paths can still leave a wing cut off from the gap.
      if (!segLegal(e.x, e.y, cx, cy) ||
          !segLegal(e.x, e.y, lx, ly) || !segLegal(e.x, e.y, rx, ry) ||
          !segLegal(cx, cy, lx, ly) || !segLegal(cx, cy, rx, ry)) return;
      const wingDmg = Math.round((pat.dmg || 30) * (e.dmgMul || 1));
      e._activeCastLabel = '⚔ ' + pat.name;
      e._activeCastT = dur + 0.35;
      if (RS.Render && RS.Render.spawnFloat) {
        const cue = RS.Render.spawnFloat(pat.name, e.x, e.y - (e.r || 24) - 26, col, 14);
        // Discovery can replace the hint. Keep this float through the warning.
        if (cue && typeof cue === 'object') cue.life = cue.maxLife = e._activeCastT;
      }
      if (RS.Audio && RS.Audio.charge) RS.Audio.charge();
      if (RS.UI && RS.UI.showHint) RS.UI.showHint(pat.hint || (pat.name + '! Hold the shadow gap between the wings!'), dur);
      for (let wing = 0; wing < 2; wing++) {
        state.telegraphs.push({
          kind: 'cone', owner: e, x: e.x, y: e.y,
          angle: ang + (wing === 0 ? -wingAng : wingAng), halfArc: pat.halfArc || 0.36,
          range: pat.range || 265, t: 0, dur: dur, dmg: wingDmg, color: col, label: pat.name,
        });
      }
      return;
    }

    // Commit the path once before announcing the cast. Keep pat.name stable
    // for pattern identity even when the eye has a legal route.
    const drift = pat.kind === 'donut' && pat.drift ? findStormEyeDrift(e, p, world, ang) : null;
    const castName = drift ? 'STORM EYE — FOLLOW THE EYE' : pat.name;
    e._activeCastLabel = pat.kind === 'cataclysm'
      ? ('⚡ ' + pat.name + ' — SEEK ' + (pat.wardName || 'SAFE WARD') + '!')
      : ('⚔ ' + castName);
    e._activeCastT = dur + 0.35;

    if (RS.Render) {
      const cue = RS.Render.spawnFloat(castName, e.x, e.y - (e.r || 24) - 26, col, 14);
      // Discovery can replace the hint. Keep this float through the warning.
      if (drift && cue && typeof cue === 'object') cue.life = cue.maxLife = e._activeCastT;
    }
    if (RS.Audio && RS.Audio.charge) RS.Audio.charge();

    if (pat.kind === 'cone') {
      state.telegraphs.push({
        kind: 'cone', owner: e, x: e.x, y: e.y,
        angle: ang, halfArc: pat.halfArc || 0.7, range: pat.range || 260,
        t: 0, dur: dur, dmg: dmg, color: col, label: pat.name,
      });
    } else if (pat.kind === 'donut') {
      const innerR = pat.innerR || 115, outerR = pat.outerR || 310;
      // castInBand records whether the cast-time player stood in the initial
      // hazardous band — the only origin that can ever earn STORM EYE
      // MASTERY by physically reaching the moved calm eye.
      let castInBand = false;
      if (drift) {
        const d0 = Math.hypot(p.x - e.x, p.y - e.y);
        castInBand = d0 >= innerR && d0 <= outerR + 12;
        if (RS.UI && RS.UI.showHint) {
          RS.UI.showHint('FOLLOW THE EYE — the storm eye is drifting! Reach its calm center before it lands.', dur);
        }
      }
      state.telegraphs.push({
        kind: 'donut', owner: e, x: e.x, y: e.y,
        innerR: innerR, outerR: outerR,
        safeInner: pat.safeInner !== false,
        t: 0, dur: dur, dmg: dmg, color: col, label: pat.name,
        drift: drift, castInBand: castInBand,
      });
      if (pat.safeInner === false && RS.UI && RS.UI.showHint) {
        // Patterns may author a thematic hint; the default retains the exact
        // Mirror Collapse astral-core warning wording.
        RS.UI.showHint(pat.hint || (pat.name + '! The astral core is lethal — get OUTSIDE!'), dur);
      }
    } else if (pat.kind === 'lines') {
      if (pat.layout === 'parallel') {
        // Opt-in parallel layout (Rime Warden signature): three static lanes
        // along the cast heading, centred on the player's cast-time XY with
        // perpendicular offsets -spacing / 0 / +spacing. No random jitter and
        // no pursuit — lanes stay fixed where the fracture opened, so the
        // adjacent gaps are the readable sidestep answer.
        const cnt = pat.count || 3;
        const spacing = pat.spacing || 120;
        const len = pat.length || 300;
        const hw = pat.halfWidth || 20;
        const ux = Math.cos(ang), uy = Math.sin(ang);
        const qx = -uy, qy = ux;
        // Shared signature-group record: FRACTURE MASTERY is only evaluated
        // when this COMPLETE group resolves (every lane), never per lane.
        const grp = {
          total: cnt, resolved: 0, awarded: false, world: world,
          sx: p.x - ux * len / 2, sy: p.y - uy * len / 2,
          angle: ang, spacing: spacing, len: len, hw: hw,
        };
        for (let i = 0; i < cnt; i++) {
          const off = (i - (cnt - 1) / 2) * spacing;
          state.telegraphs.push({
            kind: 'line', owner: e,
            x: p.x + qx * off - ux * len / 2,
            y: p.y + qy * off - uy * len / 2,
            angle: ang, length: len, halfWidth: hw,
            t: 0, dur: dur, dmg: dmg, color: col, label: i === 0 ? pat.name : '',
            fracture: grp,
          });
        }
        if (RS.UI && RS.UI.showHint) RS.UI.showHint(pat.hint || (pat.name + '! Sidestep between the parallel fracture lanes!'), dur);
      } else {
        const cnt = (phase >= 3 && pat.p3Count) ? pat.p3Count : (pat.count || 4);
        const baseAng = ang + (Math.random() - 0.5) * 0.25;
        for (let i = 0; i < cnt; i++) {
          state.telegraphs.push({
            kind: 'line', owner: e, x: e.x, y: e.y,
            angle: baseAng + (i / cnt) * TAU,
            length: pat.length || 340, halfWidth: pat.halfWidth || 24,
            t: 0, dur: dur, dmg: dmg, color: col, label: i === 0 ? pat.name : '',
          });
        }
      }
    } else if (pat.kind === 'clusters') {
      const cnt = (phase >= 3 && pat.p3Count) ? pat.p3Count : (pat.count || 3);
      const spread = pat.spread || 200;
      for (let i = 0; i < cnt; i++) {
        let tx, ty;
        if (i === 0) {
          tx = p.x; ty = p.y;
        } else {
          const a = (i / cnt) * TAU + Math.random() * 0.9;
          const r = 65 + Math.random() * (spread - 65);
          tx = p.x + Math.cos(a) * r;
          ty = p.y + Math.sin(a) * r;
        }
        state.telegraphs.push({
          kind: 'circle', owner: e, x: tx, y: ty,
          r: pat.radius || 72,
          t: -i * 0.16, // staggered landing!
          dur: dur, dmg: dmg, color: col, label: i === 0 ? pat.name : '',
        });
      }
    } else if (pat.kind === 'cataclysm') {
      const safeSpots = [];
      const sc = pat.safeCount || 2;
      const sr = pat.safeR || 72;
      for (let i = 0; i < sc; i++) {
        const pos = findSafeSpotPos(e, world, 130, 290, safeSpots);
        if (!pos) {
          // Fail-safe without special: no valid clear pair exists, so skip the
          // cataclysm entirely rather than warn a lethal arena with fake wards.
          return;
        }
        safeSpots.push({ x: pos.x, y: pos.y, r: sr, label: pat.wardName || 'SAFE' });
      }
      // --- FROST QUENCH (canonical 'obs-boss' lair only): a genuine optional
      // once-per-actual-boss-lifetime alternative to the ordinary free Shelter
      // Ward. ONLY the obsidian_behemoth overworld lair cast of OBSIDIAN
      // ERUPTION with two real safe wards offers it, and only while this boss
      // object has not yet spent its one-shot and the real native Frost Nova
      // ability is actually unlocked. The snapshot binds the EXACT cast-time
      // world/combat/player identities and the owner's current mark reference;
      // a prior (cast-time) mark never qualifies. No new pattern/geometry,
      // stats, cooldown, reprieve, loot or damage — the generic kit, wards and
      // every other boss/dungeon fall-through stay untouched.
      const quenchReady = !!(ctx.raid && ctx.raid.state === 'active' &&
        e.lair && e.lair.id === 'obs-boss' &&
        (e.kind === 'obsidian_behemoth' || e.type === 'obsidian_behemoth') &&
        pat.name === 'OBSIDIAN ERUPTION' &&
        world && !world.isDungeon && world.region && world.region.id === 'obs' &&
        !e._frostQuenchSpent &&
        RS.Skills && RS.Skills.abilityUnlocked && RS.Skills.abilityUnlocked('frost_nova'));
      const tele = {
        kind: 'cataclysm', owner: e, x: e.x, y: e.y,
        range: pat.range || 500, safeSpots: safeSpots,
        t: 0, dur: dur, dmg: dmg, color: col, label: pat.name,
      };
      if (quenchReady) {
        tele.frostQuench = {
          owner: e, player: p, combat: ctx.combat, world: world,
          mark: e._frostConduit || null,
        };
        e._activeCastLabel = '⚡ ERUPTION — WARD / FROST QUENCH';
      }
      state.telegraphs.push(tele);
      if (RS.UI && RS.UI.showHint) {
        RS.UI.showHint(quenchReady
          ? pat.name + ' — WARD / FROST QUENCH: stand in the green ' + (pat.wardName || 'SAFE WARD') + ', or once per fight pay a close Frost Nova when ready!'
          : pat.name + ' — Stand inside the green ' + (pat.wardName || 'SAFE WARD') + '!', dur);
      }
    }
  }

  function applyMechanicDamage(p, combat, dmg, sx, sy, owner) {
    if (!p || !p.alive) return;
    if (combat && combat.world && combat.world.campfireAt && combat.world.campfireAt(p.x, p.y)) return;
    const ang = Math.atan2(p.y - sy, p.x - sx);
    if (!p.takeDamage || !p.takeDamage(dmg, ang)) return;
    const dealt = (p.lastDamage > 0) ? p.lastDamage : 0;
    if (dealt > 0) {
      if (combat && combat.spawnSplat && combat.splatPool && combat.splatPool.length) combat.spawnSplat(p, String(dealt), 'hit', !p.alive);
      if (owner && RS.Affixes && RS.Affixes.onEnemyHitPlayer) RS.Affixes.onEnemyHitPlayer(owner, dealt, combat);
      if (RS.Render) {
        RS.Render.spawnBlood(p.x, p.y, ang, 6);
        RS.Render.spawnDebris(p.x, p.y, 2, ang + Math.PI, 1);
        RS.Render.hitStop(p.alive ? 0.06 : 0.16);
      }
      if (combat && combat.camera) {
        combat.camera.addShake(p.alive ? 0.38 : 0.7);
        combat.camera.kick(Math.cos(ang) * 2.6, Math.sin(ang) * 2.6);
      }
      if (combat && combat.onPlayerHit) combat.onPlayerHit(dealt, sx, sy);
    } else {
      // Shield buff soaked the mechanic entirely: blue 0 splat + ward sparks.
      if (combat && combat.spawnSplat && combat.splatPool && combat.splatPool.length) combat.spawnSplat(p, '0', 'miss');
      if (RS.Render) RS.Render.spawnSparks(p.x, p.y - 10, 6, '#8fe6ff');
    }
  }

  function resolveTelegraph(tg, ctx) {
    const p = ctx.player;
    const combat = ctx.combat;
    if (!p || !p.alive) return;

    if (tg.kind === 'circle') {
      if (RS.Render) {
        RS.Render.spawnExplosion(tg.x, tg.y, tg.r * 0.72, true);
        RS.Render.spawnShockwave(tg.x, tg.y, tg.r);
        RS.Render.spawnSparks(tg.x, tg.y, 14, tg.color);
      }
      if (RS.Audio && RS.Audio.blast) RS.Audio.blast();
      const d = Math.hypot(p.x - tg.x, p.y - tg.y);
      if (d <= tg.r + 14) applyMechanicDamage(p, combat, tg.dmg, tg.x, tg.y, tg.owner);
    } else if (tg.kind === 'donut') {
      if (RS.Render) {
        // Shockwave must not overstate the lethal footprint: inverted rings
        // burst at the inner resolved radius, normal rings at the outer band.
        RS.Render.spawnShockwave(tg.x, tg.y, tg.safeInner ? tg.outerR : tg.innerR + 12);
        RS.Render.spawnSparks(tg.x, tg.y, 26, tg.color);
      }
      if (RS.Audio && RS.Audio.blast) RS.Audio.blast();
      if (combat && combat.camera) combat.camera.addShake(0.55);
      const d = Math.hypot(p.x - tg.x, p.y - tg.y);
      const inOuterBand = d >= tg.innerR && d <= tg.outerR + 12;
      const hit = tg.safeInner ? inOuterBand : (d <= tg.innerR + 12);
      if (hit) {
        applyMechanicDamage(p, combat, tg.dmg, tg.x, tg.y, tg.owner);
      } else if (tg.safeInner && d < tg.innerR) {
        if (RS.Render) RS.Render.spawnFloat('SAFE!', p.x, p.y - 42, '#6dffb3', 13);
      }
      // STORM EYE MASTERY (Stormwing signature): the drifting eye only pays
      // out when the SAME live cast-time player who actually stood in the
      // initial hazardous band physically reaches the moved calm eye at real
      // resolution. Retreat beyond the footprint, band/shield/i-frame
      // survival, an already-safe start, a dead or foreign owner/world, and
      // the anchored fallback never award. One bounded +2s on the boss's
      // EXISTING next-special cooldown and one cue — resolve runs once per
      // telegraph (then splices), so no HP/enrage/loot/XP side effects.
      const dr = tg.drift;
      if (dr && tg.castInBand && !dr.awarded) {
        const owner = tg.owner;
        const world = ctx.world;
        const dEye = Math.hypot(p.x - tg.x, p.y - tg.y);
        if (owner && owner.alive && !owner.removed && combat && combat.enemies.includes(owner) &&
            world && world === ctx.world && world === combat.world &&
            dEye < tg.innerR &&
            !(p.buff && p.buff.kind === 'shield' && p.buff.shield > 0) &&
            !(p.invuln > 0) &&
            !(world.campfireAt && world.campfireAt(p.x, p.y))) {
          dr.awarded = true;
          owner._mechCd = (owner._mechCd || 0) + 2;
          if (RS.UI && RS.UI.showHint) RS.UI.showHint('STORM EYE MASTERY — 2s recovery', 3.0);
        }
      }
    } else if (tg.kind === 'cone') {
      if (RS.Render) {
        const mx = tg.x + Math.cos(tg.angle) * (tg.range * 0.55);
        const my = tg.y + Math.sin(tg.angle) * (tg.range * 0.55);
        RS.Render.spawnExplosion(mx, my, tg.range * 0.35, true);
        RS.Render.spawnSparks(mx, my, 20, tg.color);
      }
      if (RS.Audio && RS.Audio.blast) RS.Audio.blast();
      if (combat && combat.camera) combat.camera.addShake(0.45);
      const dx = p.x - tg.x, dy = p.y - tg.y;
      const d = Math.hypot(dx, dy);
      if (d <= tg.range + 14) {
        const diff = Math.abs(U.angleDiff(tg.angle, Math.atan2(dy, dx)));
        if (diff <= tg.halfArc) applyMechanicDamage(p, combat, tg.dmg, tg.x, tg.y, tg.owner);
      }
    } else if (tg.kind === 'line') {
      const ex = tg.x + Math.cos(tg.angle) * tg.length;
      const ey = tg.y + Math.sin(tg.angle) * tg.length;
      if (RS.Render) {
        for (let s = 0.25; s <= 1.0; s += 0.25) {
          RS.Render.spawnSparks(tg.x + (ex - tg.x) * s, tg.y + (ey - tg.y) * s, 6, tg.color);
        }
      }
      if (tg.label && RS.Audio && RS.Audio.blast) RS.Audio.blast();
      // Point-to-segment distance
      const vx = ex - tg.x, vy = ey - tg.y;
      const len2 = vx * vx + vy * vy || 1;
      const proj = U.clamp(((p.x - tg.x) * vx + (p.y - tg.y) * vy) / len2, 0, 1);
      const cx = tg.x + vx * proj, cy = tg.y + vy * proj;
      if (Math.hypot(p.x - cx, p.y - cy) <= tg.halfWidth + 12) {
        applyMechanicDamage(p, combat, tg.dmg, cx, cy, tg.owner);
      }
      // FRACTURE MASTERY (Rime Warden signature): when the COMPLETE parallel
      // fracture group resolves, a live same-world player standing in the
      // genuine physical gap between two adjacent actual lanes — inside the
      // lanes' longitudinal bounds and outside every actual impact width —
      // earns one bounded +2s on the boss's EXISTING next-special cooldown.
      // Resolve runs once per telegraph (then splices), so cancels (owner
      // dead/removed spliced above without resolving), partial/stale groups,
      // retreat beyond the footprint, lane/shield survival and repeats never
      // award. No HP/enrage/loot/XP/reward-budget side effects.
      const fr = tg.fracture;
      if (fr && !fr.awarded) {
        fr.resolved += 1;
        if (fr.resolved >= fr.total) {
          const owner = tg.owner;
          const world = fr.world;
          if (owner && owner.alive && !owner.removed && combat.enemies.includes(owner) &&
              world && world === ctx.world && world === combat.world &&
              !(world.campfireAt && world.campfireAt(p.x, p.y))) {
            const aux = Math.cos(fr.angle), auy = Math.sin(fr.angle);
            const along = (p.x - fr.sx) * aux + (p.y - fr.sy) * auy;
            const across = -(p.x - fr.sx) * auy + (p.y - fr.sy) * aux;
            const inSpan = along >= 0 && along <= fr.len;
            let outsideAll = true, between = false;
            for (let i = 0; i < fr.total; i++) {
              const off = (i - (fr.total - 1) / 2) * fr.spacing;
              if (Math.abs(across - off) <= fr.hw + 12) outsideAll = false;
              if (i > 0) {
                const lo = (i - 1 - (fr.total - 1) / 2) * fr.spacing;
                if (across > lo && across < off) between = true;
              }
            }
            if (inSpan && outsideAll && between) {
              fr.awarded = true;
              owner._mechCd = (owner._mechCd || 0) + 2;
              if (RS.UI && RS.UI.showHint) RS.UI.showHint('FRACTURE MASTERY — 2s recovery', 3.0);
            }
          }
        }
      }
    } else if (tg.kind === 'cataclysm') {
      if (RS.Render) {
        RS.Render.spawnShockwave(tg.x, tg.y, tg.range);
        RS.Render.spawnExplosion(tg.x, tg.y, 130, true);
        RS.Render.spawnSparks(tg.x, tg.y, 44, tg.color);
      }
      if (RS.Audio && RS.Audio.explosion) RS.Audio.explosion(true);
      if (combat && combat.camera) combat.camera.addShake(0.95);
      const d = Math.hypot(p.x - tg.x, p.y - tg.y);
      if (d <= tg.range) {
        let inSafe = false;
        for (let i = 0; i < tg.safeSpots.length; i++) {
          const sp = tg.safeSpots[i];
          if (Math.hypot(p.x - sp.x, p.y - sp.y) <= sp.r + 12) { inSafe = true; break; }
        }
        if (inSafe) {
          if (RS.Render) {
            RS.Render.spawnFloat('WARDED!', p.x, p.y - 48, '#6dffb3', 16);
            RS.Render.spawnSparks(p.x, p.y, 14, '#6dffb3');
          }
          // Ward Reprieve: a surviving player genuinely standing inside this
          // currently-resolving cataclysm ward (and within its range) earns a
          // one-shot +3s breather on the boss's EXISTING next-special cooldown.
          // Resolve runs once per telegraph (then spliced), so repeats, cancels
          // (owner dead/removed), unsafe spots, retreat and unrelated attacks
          // never award. No HP/enrage/loot/XP/persistence side effects.
          const owner = tg.owner;
          if (owner && owner.alive && !owner.removed && d <= tg.range) {
            owner._mechCd = (owner._mechCd || 0) + 3;
            if (RS.UI && RS.UI.showHint) RS.UI.showHint('WARD REPRIEVE — 3s recovery', 3.0);
          }
        } else {
          applyMechanicDamage(p, combat, tg.dmg, tg.x, tg.y, tg.owner);
        }
      }
    }
  }

  function updateTelegraphs(dt, ctx) {
    for (let i = state.telegraphs.length - 1; i >= 0; i--) {
      const tg = state.telegraphs[i];
      if (tg.owner && (!tg.owner.alive || tg.owner.removed)) {
        state.telegraphs.splice(i, 1);
        continue;
      }
      if (tg.orbit) {
        if (ctx.world !== tg.orbit.world || !ctx.player || !ctx.player.alive) {
          tg.owner._activeCastT = 0;
          tg.owner._activeCastLabel = '';
          state.telegraphs.splice(i, 1);
          continue;
        }
        // updateBoss queued beat one this frame. Its warning starts now,
        // just like beat two, which is queued after resolution below.
        if (tg.orbit.justCast) {
          tg.orbit.justCast = false;
          continue;
        }
      }
      // Keep donut/cataclysm anchored to a moving boss during the warning —
      // EXCEPT the drifting Storm Eye, whose endpoint was locked at cast time
      // from real lair terrain. It eases out sideways and settles by 75% of
      // the warning; it never re-aims when the boss moves afterwards, and the
      // renderer/damage read this same moving center.
      if (tg.owner && !tg.fixedCenter && (tg.kind === 'donut' || tg.kind === 'cataclysm')) {
        if (tg.drift) {
          const f = Math.min(1, tg.t / (tg.dur * 0.75));
          const ease = f * (2 - f);
          tg.x = tg.drift.sx + (tg.drift.ex - tg.drift.sx) * ease;
          tg.y = tg.drift.sy + (tg.drift.ey - tg.drift.sy) * ease;
        } else {
          tg.x = tg.owner.x;
          tg.y = tg.owner.y;
        }
      }
      // FROST QUENCH review (obs-boss OBSIDIAN ERUPTION only): during the
      // ACTUAL live warning, if the player is genuinely threatened (inside the
      // native eruption range, outside every real safe ward and shelter, and
      // within the native close Frost radius 172+owner.r) and the owner holds
      // a FRESH surviving native Frost Conduit mark that is different from the
      // exact cast-time snapshot, in the exact same world/combat/player,
      // retire ONLY this cataclysm and commit the once-per-lifetime flag.
      // The mark itself, the native ability payment/cooldown, the normal
      // eruption resolve (free Ward +3s / original damage) and every other
      // telegraph are untouched. Expired, stale, foreign, prior or unproven
      // marks — and dead/removed owners, dead players, retreats, world or raid
      // changes — leave the original behavior fully intact.
      if (tg.frostQuench && state.active && ctx.raid && ctx.raid.state === 'active' &&
          tg.t >= 0 && tg.t < tg.dur) {
        const q = tg.frostQuench;
        const owner = tg.owner;
        const pl = ctx.player;
        const cb = ctx.combat;
        const wd = ctx.world;
        if (owner && owner === q.owner && owner.alive && !owner.removed &&
            !owner._frostQuenchSpent &&
            pl && pl === q.player && pl.alive && isFinite(pl.x) && isFinite(pl.y) &&
            cb && cb === q.combat && wd && wd === q.world && cb.world === wd &&
            !wd.isDungeon && isFinite(cb.time) && isFinite(tg.x) && isFinite(tg.y) &&
            Math.hypot(pl.x - tg.x, pl.y - tg.y) <= tg.range &&
            !(wd.campfireAt && wd.campfireAt(pl.x, pl.y, pl.r))) {
          let outsideWards = true;
          for (let s = 0; s < tg.safeSpots.length; s++) {
            const sp = tg.safeSpots[s];
            if (Math.hypot(pl.x - sp.x, pl.y - sp.y) <= sp.r + 12) { outsideWards = false; break; }
          }
          const m = owner._frostConduit;
          if (outsideWards && m && m !== q.mark && m.world === wd &&
              isFinite(m.until) && m.until > cb.time &&
              Math.hypot(pl.x - owner.x, pl.y - owner.y) <= 172 + (owner.r || 0)) {
            state.telegraphs.splice(i, 1);
            owner._frostQuenchSpent = true;
            owner._activeCastT = 0;
            owner._activeCastLabel = '';
            if (RS.UI && RS.UI.showHint) RS.UI.showHint('FROST QUENCHED — the OBSIDIAN ERUPTION is spent! (once per fight)', 3.0);
            if (RS.Render && RS.Render.spawnFloat) RS.Render.spawnFloat('QUENCHED', pl.x, pl.y - 48, '#9ae8ff', 16);
            continue;
          }
        }
      }
      tg.t += dt;
      if (tg.t >= tg.dur) {
        resolveTelegraph(tg, ctx);
        state.telegraphs.splice(i, 1);
        // ASTRAL ORBIT beat 2 opens ONLY after beat 1 fully resolved, on the
        // SAME fixed center (no re-anchor, no premature danger). Cancels with
        // the whole sequence if the owner died/was removed, the player died,
        // or the world/raid changed underneath (onWorldChange/startRaid/
        // stopRaid clear state.telegraphs outright).
        const ob = tg.orbit;
        if (ob && ob.beat === 1 && tg.owner && tg.owner.alive && !tg.owner.removed &&
            ctx.player && ctx.player.alive && ctx.world && ctx.world === ob.world) {
          tg.owner._activeCastLabel = '⚔ ASTRAL ORBIT — OUT!';
          tg.owner._activeCastT = ob.dur + 0.35;
          state.telegraphs.push({
            kind: 'donut', owner: tg.owner, x: tg.x, y: tg.y,
            innerR: ob.innerR, outerR: ob.outerR, safeInner: false,
            t: 0, dur: ob.dur, dmg: ob.dmg, color: tg.color, label: tg.label,
            fixedCenter: true, orbit: { beat: 2, world: ob.world },
          });
          if (RS.UI && RS.UI.showHint) {
            RS.UI.showHint(ob.pat.hint2 || (ob.pat.name + ' — OUT! The core inverted — get OUTSIDE!'), ob.dur);
          }
        }
      }
    }
  }

  // =========================================================================
  // 7. Rare Named Monster (Superunique) Spawning, AI & Guaranteed Drops
  // =========================================================================
  function pickRareDef(tier, rng) {
    const used = {};
    for (let i = 0; i < state.rares.length; i++) used[state.rares[i].def.id] = true;
    let pool = RARE_ROSTER.filter(function (r) {
      return !used[r.id] && (!tier || r.tiers.indexOf(tier) >= 0);
    });
    if (!pool.length) pool = RARE_ROSTER.filter(function (r) { return !used[r.id]; });
    if (!pool.length) pool = RARE_ROSTER;
    return pool[Math.floor(rng() * pool.length)];
  }

  function spawnRareAt(def, x, y, tier, combat, world) {
    if (!combat || !combat.spawnSpecialEnemy) return null;
    const tierMul = tier === 'hot' ? 1.35 : (tier === 'mid' ? 1.15 : 1.0);
    const en = combat.spawnSpecialEnemy(def.baseKind, x, y, {
      rank: 'champion',
      name: def.name,
      hpMul: 1.85 * tierMul,
      dmgMul: 1.18 * tierMul,
      speedMul: 1.08,
      lootTier: tier === 'hot' ? 4 : 3,
      isRareSpawn: true,
      rareKind: 'superunique_' + def.id,
    });
    if (!en) return null;
    en.isSuperunique = true;
    en.superunique = def;
    en.rankLabel = '★ RARE';
    en.rankColor = def.color;
    en.scale = Math.max(en.scale || 1, 1.26);
    en._rareMechCd = 4.2;
    en._activeCastLabel = '';
    en._activeCastT = 0;
    en._zoneTierKey = tier || 'mid';

    const entry = { enemy: en, def: def, announced: false, slain: false, x: x, y: y };
    state.rares.push(entry);
    return entry;
  }

  function seedWorldRares(ctx) {
    state.rares = [];
    const world = ctx.world;
    const combat = ctx.combat;
    const player = ctx.player;
    if (!world || !combat || !combat.spawnSpecialEnemy) return;

    const rng = state.rng;
    if (world.isDungeon) {
      // Dungeons: 32% chance that this descent hosts exactly one rare named
      // sighting — and only in the deep vault Gallery. The intro hall holds
      // the spawn/exit gate and the sanctum belongs to the boss, so neither
      // may ever host (or lose) a rare; a floor never exceeds one.
      if (rng() > 0.32 || state.rares.length) return;
      const rooms = world.rooms || [];
      let rm = null;
      for (let i = 0; i < rooms.length; i++) {
        if (rooms[i] && rooms[i].id === 'gallery' && rooms[i].x0 !== undefined) { rm = rooms[i]; break; }
      }
      if (!rm) return;
      const tier = (world.floorIndex || 1) >= 2 ? 'hot' : 'mid';
      const def = pickRareDef(tier, rng);
      // Actual foe footprint: champion promotion keeps the base def radius
      // (affixes only scale visuals), so the pre-spawn check matches the
      // real enemy the fixture will inspect.
      const kindDef = RS.ENEMY_TYPES && RS.ENEMY_TYPES[def.baseKind];
      const rad = (kindDef && kindDef.r) || 20;
      const pad = rad + 8;
      // Bounded, deterministic scan inside the gallery rect, inset from the
      // room edges so the silhouette never hugs a wall or doorway band.
      const x0 = rm.x0 + pad + 18, x1 = rm.x1 - pad - 18;
      const y0 = rm.y0 + pad + 18, y1 = rm.y1 - pad - 18;
      if (x1 <= x0 || y1 <= y0) return;
      const enemies = (combat && combat.enemies) || [];
      const traps = world.traps || [];
      const marks = [];
      const marksSrc = [world.exit, world.stairsUp, world.stairsDown, world.hiddenExit];
      for (let i = 0; i < marksSrc.length; i++) {
        if (marksSrc[i]) marks.push({ x: marksSrc[i].x, y: marksSrc[i].y, r: (marksSrc[i].r || 60) + 150 });
      }
      let sx = null, sy = null;
      for (let t = 0; t < 64 && sx === null; t++) {
        const cx = x0 + rng() * (x1 - x0);
        const cy = y0 + rng() * (y1 - y0);
        if (player && Math.hypot(cx - player.x, cy - player.y) < 470) continue;
        if (world.isBlocked && world.isBlocked(cx, cy, pad)) continue;
        if (world.campfireAt && world.campfireAt(cx, cy, rad)) continue;
        let ok = true;
        for (let i = 0; i < traps.length && ok; i++) {
          const tr = traps[i];
          if (tr && Math.hypot(cx - tr.x, cy - tr.y) < (tr.r || 40) + rad + 56) ok = false;
        }
        for (let i = 0; i < enemies.length && ok; i++) {
          const e = enemies[i];
          if (!e || e.removed || !e.alive) continue;
          if (Math.hypot(cx - e.x, cy - e.y) < (e.r || 20) + rad + 90) ok = false;
        }
        for (let i = 0; i < marks.length && ok; i++) {
          if (Math.hypot(cx - marks[i].x, cy - marks[i].y) < marks[i].r) ok = false;
        }
        if (ok) { sx = cx; sy = cy; }
      }
      // No legal pocket this descent → simply no sighting; never a blocked
      // spawn and never a reroll (world._raresSeeded keeps re-entry stable).
      if (sx === null) return;
      spawnRareAt(def, sx, sy, tier, combat, world);
      return;
    }

    // Overworld: roll a small chance across danger zones / regions (spawn 1–2 per raid)
    const zones = (world.dangerZones && world.dangerZones.length) ? world.dangerZones : (RS.DANGER_ZONES || []);
    const shuffled = zones.slice().sort(function () { return rng() - 0.5; });
    let spawned = 0;
    for (let i = 0; i < shuffled.length && spawned < state.maxRaresPerWorld; i++) {
      const z = shuffled[i];
      if (!z || z.id === 'haven') continue;
      // 24% per zone, or guarantee at least 1 somewhere on the map if none rolled by the last 2 zones
      const chance = (spawned === 0 && i >= shuffled.length - 2) ? 0.65 : 0.24;
      if (rng() > chance) continue;

      let sx = null, sy = null;
      for (let t = 0; t < 24; t++) {
        const a = rng() * TAU;
        const d = (z.radius || 1400) * (0.25 + rng() * 0.55);
        const cx = z.x + Math.cos(a) * d;
        const cy = z.y + Math.sin(a) * d;
        if (player && Math.hypot(cx - player.x, cy - player.y) < 1100) continue;
        if (world.isBlocked && world.isBlocked(cx, cy, 42)) continue;
        if (world.isWater && world.isWater(cx, cy)) continue;
        sx = cx; sy = cy; break;
      }
      if (sx !== null) {
        const def = pickRareDef(z.tier || 'mid', rng);
        if (spawnRareAt(def, sx, sy, z.tier || 'mid', combat, world)) spawned++;
      }
    }
  }

  function updateRares(dt, ctx) {
    const p = ctx.player;
    if (!p || !p.alive) return;

    for (let i = 0; i < state.rares.length; i++) {
      const r = state.rares[i];
      const e = r.enemy;
      if (!e || !e.alive || e.removed) {
        if (!r.slain) {
          r.slain = true;
          if (r.announced) {
            showWhisper('★ ' + r.def.name + ' vanquished — rare spoils dropped!', '#ffd86b', 4.4);
          }
        }
        continue;
      }

      const dist = Math.hypot(p.x - e.x, p.y - e.y);

      // Subtle announcement when player wanders within range
      if (!r.announced && dist < 920) {
        r.announced = true;
        e._rareDiscovered = true;
        // Truthful hunt hint only when this actual generated spawn really
        // targets its signature material (catalog row present, live drop).
        const sigId = signatureLootId(e);
        const sigName = sigId ? RS.ITEMS[sigId].name : '';
        const sigHint = sigId ? ' Its hoard gleams with ' + (/^[aeiou]/i.test(sigName) ? 'an ' : 'a ') + sigName + '.' : '';
        showWhisper('★ ' + r.def.whisper + sigHint, r.def.color, 5.6);
        if (RS.Audio && RS.Audio.discover) RS.Audio.discover();
      }

      if (e._activeCastT > 0) {
        e._activeCastT = Math.max(0, e._activeCastT - dt);
        if (e._activeCastT === 0) e._activeCastLabel = '';
      }

      // Execute superunique's extra signature mechanic while engaged
      const engaged = (e.hp < e.maxHp || dist < 440);
      if (engaged && dist < 520 && r.def.mechanic) {
        let busy = false;
        for (let k = 0; k < state.telegraphs.length; k++) {
          if (state.telegraphs[k].owner === e) { busy = true; break; }
        }
        if (!busy && e.windup < 0) {
          e._rareMechCd -= dt;
          if (e._rareMechCd <= 0) {
            triggerPattern(e, r.def.mechanic, ctx);
            e._rareMechCd = (r.def.mechanic.cd || 7.0) * (0.9 + Math.random() * 0.2);
          }
        }
      }
    }
  }

  // Guaranteed better loot for rare named monsters (called from js/loot.js)
  function enhanceRareLoot(enemy, items) {
    if (!enemy || !enemy.isSuperunique || !items) return false;
    const allItems = RS.ITEMS || {};
    const tier = enemy._zoneTierKey || 'mid';
    const roll = Math.random();
    const wantRarity = (tier === 'hot' && roll < 0.14) ? 'legendary'
      : ((tier === 'hot' ? roll < 0.58 : roll < 0.34) ? 'epic' : 'rare');

    // Collect real equippable rare/epic/legendary items dynamically
    const gearPool = [];
    const fallbackPool = [];
    const keys = Object.keys(allItems);
    for (let i = 0; i < keys.length; i++) {
      const id = keys[i];
      // Skip runtime-generated ids (socketed / unidentified variants like "x__s1_...")
      if (typeof id === 'string' && id.indexOf('__') >= 0) continue;
      const it = allItems[id];
      if (!it || !it.rarity) continue;
      // Level-99 mastery capes are progression-only claim rewards, never rare loot.
      if (it.isSkillcape) continue;
      const isGear = (it.cat === 'weapon' || it.cat === 'armour' || it.cat === 'armor' || it.slot);
      if (isGear && it.rarity === wantRarity) gearPool.push(id);
      else if (isGear && (it.rarity === 'rare' || it.rarity === 'epic')) fallbackPool.push(id);
    }

    const pool = gearPool.length ? gearPool : fallbackPool;
    let pickedId = null;
    if (pool.length) {
      pickedId = pool[Math.floor(Math.random() * pool.length)];
      items.push({ id: pickedId, count: 1 });
    }

    // Bonus high-tier crafting material / consumable
    const bonusIds = ['rare_core', 'soul_gem', 'runite_bar', 'super_restore', 'cooked_shark'].filter(function (id) {
      return !!allItems[id];
    });
    if (bonusIds.length) {
      // Keep the exact original RNG budget/draw order: this single draw is
      // always taken. A real named actor's signature themed item simply takes
      // over the slot's identity; everyone else still picks from the pool.
      const bRoll = Math.random();
      const sigId = signatureLootId(enemy);
      const bId = sigId || bonusIds[Math.floor(bRoll * bonusIds.length)];
      items.push({ id: bId, count: 1 });
    }

    // Bonus Gold Coins
    if (allItems.coins) {
      items.push({ id: 'coins', count: tier === 'hot' ? 260 : (tier === 'mid' ? 180 : 120) });
    }

    // The "vanquished — rare spoils dropped" whisper already announces this,
    // so skip the duplicate world float when that whisper fires.
    const whisperAnnounces = !!enemy._rareDiscovered;
    if (pickedId && allItems[pickedId] && RS.Render && !whisperAnnounces) {
      RS.Render.spawnFloat('★ RARE DROP: ' + allItems[pickedId].name.toUpperCase(), enemy.x, enemy.y - 58, enemy.rankColor || '#ffd859', 15);
    }
    return true;
  }

  // =========================================================================
  // 8. 3D Rendering Hook (Three.js r149 Scene3D)
  // =========================================================================
  function draw3D(s3, combat, time, dt) {
    if (!s3 || !s3.ready) return;
    const indoor = !!(s3.world && s3.world.isDungeon);
    const heightAt = function (wx, wy) {
      return indoor ? 0 : (s3.meshHeightRaw ? s3.meshHeightRaw(wx, wy) : 0);
    };

    // 1. Boss enrage auras & Superunique signature auras
    const enemies = (combat && combat.enemies) || [];
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e || !e.alive || e.removed) continue;
      if (e._soulAnchor && state.anchorRitual && state.anchorRitual.anchors.indexOf(e) !== -1) {
        // #19: highlight the EXACT live Soul Anchor actors (violet rift rings).
        const h = heightAt(e.x, e.y);
        const pulse = 0.6 + 0.4 * Math.sin(time * 6.2);
        const ar = (e.r || 18) * 1.8;
        s3.pushRing(e.x, h + 2.0, e.y, ar, '#c89bff', 0.8 + 0.3 * pulse, time * 1.1);
        s3.pushThinRing(e.x, h + 2.4, e.y, ar * 1.22, '#e2c8ff', 0.7 + 0.3 * pulse, -time * 1.5);
        s3.pushGlow(e.x, h + 1.2, e.y, ar * 1.5, '#b46cff', 0.22 + 0.1 * pulse);
      } else if (e._enraged) {
        const h = heightAt(e.x, e.y);
        const pulse = 0.6 + 0.4 * Math.sin(time * 9.5);
        const r = (e.r || 28) * 1.9;
        s3.pushRing(e.x, h + 2.2, e.y, r, '#ff2626', 0.9 + 0.45 * pulse, time * 1.4);
        s3.pushThinRing(e.x, h + 2.6, e.y, r * 1.25, '#ff6644', 0.8 + 0.35 * pulse, -time * 1.8);
        s3.pushHalo(e.x, h + 44, e.y, r * 0.9, '#ff2e2e', 0.45 + 0.25 * pulse);
      } else if (e.isSuperunique && e.superunique) {
        const h = heightAt(e.x, e.y);
        const pulse = 0.6 + 0.4 * Math.sin(time * 3.8);
        const r = (e.r || 22) * 1.75;
        s3.pushRing(e.x, h + 1.8, e.y, r, e.superunique.color, 0.72 + 0.28 * pulse, time * 0.65);
        s3.pushThinRing(e.x, h + 2.3, e.y, r * 1.28, e.superunique.auraColor || '#ffd859', 0.65 + 0.3 * pulse, -time * 0.85);
        s3.pushGlow(e.x, h + 1.4, e.y, r * 1.6, e.superunique.color, 0.24 + 0.1 * pulse);
        s3.pushHalo(e.x, h + 52, e.y, 26 + 10 * pulse, e.superunique.auraColor || '#ffd859', 0.52 + 0.2 * pulse);
      }
    }

    // 2. Active Telegraphs & Safe-Spot Wards
    for (let i = 0; i < state.telegraphs.length; i++) {
      const tg = state.telegraphs[i];
      if (tg.t < 0) continue;
      const frac = U.clamp(tg.t / Math.max(0.01, tg.dur), 0, 1);
      const pulse = 0.5 + 0.5 * Math.sin(time * 20);
      const h = heightAt(tg.x, tg.y);

      const preFlash = (tg.dur - tg.t) <= 0.25 ? (0.6 + 0.4 * Math.sin(time * 40)) : 0;
      if (tg.kind === 'circle') {
        s3.pushRing(tg.x, h + 1.6, tg.y, tg.r, tg.color, 0.75 + 0.35 * frac, 0);
        s3.pushRing(tg.x, h + 1.8, tg.y, tg.r * 1.03, '#ffb02e', 0.95 + 0.5 * preFlash, 0);
        s3.pushThinRing(tg.x, h + 2.1, tg.y, Math.max(10, tg.r * (0.15 + 0.85 * frac)), tg.color, 0.95 + 0.3 * pulse, time * 0.5);
        s3.pushGlow(tg.x, h + 1.1, tg.y, tg.r * (0.35 + 0.65 * frac), tg.color, 0.25 + 0.3 * frac);
      } else if (tg.kind === 'donut') {
        if (tg.safeInner) {
          // Outer danger ring
          s3.pushRing(tg.x, h + 1.6, tg.y, tg.outerR, tg.color, 0.82 + 0.3 * frac, time * 0.25);
          s3.pushRing(tg.x, h + 1.8, tg.y, tg.outerR * 1.03, '#ffb02e', 0.95 + 0.5 * preFlash, 0);
          s3.pushThinRing(tg.x, h + 2.0, tg.y, tg.innerR + (tg.outerR - tg.innerR) * frac, tg.color, 0.95 + 0.35 * pulse, -time * 0.4);
          // Inner SAFE ring in crisp emerald green!
          s3.pushRing(tg.x, h + 2.3, tg.y, tg.innerR, '#5effa8', 0.92 + 0.25 * pulse, -time * 0.5);
          s3.pushGlow(tg.x, h + 1.3, tg.y, tg.innerR * 0.92, '#38ff9c', 0.42 + 0.12 * pulse);
        } else {
          // Inverted mirror ring: the INNER core is the lethal zone. Draw the
          // danger at the true resolved radius (innerR + 12 collision
          // tolerance); the outer boundary stays a NEUTRAL escape cue, never
          // a hazard colour, so it cannot read as the damage edge.
          const lr = tg.innerR + 12;
          s3.pushRing(tg.x, h + 1.6, tg.y, tg.outerR, '#bfe9ff', 0.5 + 0.3 * frac, -time * 0.25);
          s3.pushGlow(tg.x, h + 1.2, tg.y, lr * (0.55 + 0.45 * frac), '#ff4d87', 0.3 + 0.3 * frac);
          s3.pushRing(tg.x, h + 2.0, tg.y, lr, '#ff4d6d', 0.9 + 0.3 * pulse, time * 0.5);
          s3.pushThinRing(tg.x, h + 2.2, tg.y, Math.max(12, lr * (1.2 - 0.6 * frac)), '#ff8aa6', 0.85, -time * 0.6);
        }
      } else if (tg.kind === 'cone') {
        // Sample glowing discs along the cone arc to make the wedge unmistakable in 3D
        const steps = 4;
        for (let s = 1; s <= steps; s++) {
          const dist = (tg.range * s) / steps;
          const arcSpan = tg.halfArc * 2;
          const samples = s + 1;
          for (let k = 0; k < samples; k++) {
            const a = tg.angle - tg.halfArc + (samples === 1 ? 0 : (arcSpan * k) / (samples - 1));
            const px = tg.x + Math.cos(a) * dist;
            const py = tg.y + Math.sin(a) * dist;
            const ph = heightAt(px, py);
            const rr = Math.max(16, (dist * arcSpan) / (samples * 1.45));
            s3.pushThinRing(px, ph + 1.9, py, rr * (0.45 + 0.55 * frac), tg.color, 0.72 + 0.35 * frac, 0);
            s3.pushGlow(px, ph + 1.2, py, rr, tg.color, 0.22 + 0.24 * frac);
          }
        }
      } else if (tg.kind === 'line') {
        const segs = 6;
        for (let s = 1; s <= segs; s++) {
          const dist = (tg.length * s) / segs;
          const px = tg.x + Math.cos(tg.angle) * dist;
          const py = tg.y + Math.sin(tg.angle) * dist;
          const ph = heightAt(px, py);
          s3.pushThinRing(px, ph + 1.9, py, tg.halfWidth * (0.55 + 0.55 * frac), tg.color, 0.8 + 0.35 * frac, 0);
          s3.pushGlow(px, ph + 1.2, py, tg.halfWidth * 1.35, tg.color, 0.24 + 0.28 * frac);
        }
      } else if (tg.kind === 'cataclysm') {
        // Arena-wide danger perimeter expanding toward outer range
        s3.pushRing(tg.x, h + 1.5, tg.y, tg.range, tg.color, 0.85 + 0.35 * pulse, time * 0.35);
        s3.pushThinRing(tg.x, h + 2.0, tg.y, Math.max(30, tg.range * frac), tg.color, 1.0 + 0.4 * pulse, -time * 0.6);
        s3.pushHalo(tg.x, h + 70, tg.y, 48 + 40 * frac, tg.color, 0.65 + 0.3 * pulse);
        // Bright emerald SAFE-SPOT WARDS!
        for (let j = 0; j < tg.safeSpots.length; j++) {
          const sp = tg.safeSpots[j];
          const sh = heightAt(sp.x, sp.y);
          s3.pushRing(sp.x, sh + 2.4, sp.y, sp.r, '#5effa8', 1.15 + 0.35 * pulse, time * 0.8);
          s3.pushThinRing(sp.x, sh + 2.8, sp.y, sp.r * 0.72, '#b8ffe0', 0.95 + 0.3 * pulse, -time * 1.1);
          s3.pushGlow(sp.x, sh + 1.5, sp.y, sp.r * 1.1, '#38ff9c', 0.6 + 0.2 * pulse);
          s3.pushHalo(sp.x, sh + 36, sp.y, 34 + 10 * pulse, '#80ffc4', 0.65 + 0.25 * pulse);
        }
      }
    }
  }


  // Screen-space contrast pass for boss AoEs in 3D mode: dark under-ring,
  // saturated crimson/amber rim (0.95 alpha), expanding fill disc with a
  // 0.25s pre-detonation flash, and bold emerald safe-zone fills.
  function groundProj(wx, wy) {
    const S3 = RS.Scene3D;
    if (!S3 || !S3.screenAt) return null;
    const p = S3.screenAt(wx, wy, 1.5);
    if (!p || !p.ok) return null;
    return { x: p.x, y: p.y };
  }
  function groundRadii(wx, wy, r) {
    const c = groundProj(wx, wy);
    if (!c) return null;
    const ax = groundProj(wx + r, wy);
    const ay = groundProj(wx, wy + r);
    let rx = ax ? Math.hypot(ax.x - c.x, ax.y - c.y) : 0;
    let ry = ay ? Math.hypot(ay.x - c.x, ay.y - c.y) : 0;
    if (!(rx > 1)) rx = r * 0.6;
    if (!(ry > 1)) ry = rx * 0.5;
    return { x: c.x, y: c.y, rx: rx, ry: ry };
  }
  function ellipsePath(ctx, g, k) {
    ctx.beginPath();
    ctx.ellipse(g.x, g.y, Math.max(1, g.rx * k), Math.max(1, g.ry * k), 0, 0, TAU);
  }
  function rimCircle(ctx, g, k, rim, flash) {
    // dark under-ring
    ellipsePath(ctx, g, k);
    ctx.globalAlpha = 0.7;
    ctx.strokeStyle = 'rgba(18, 6, 4, 0.95)';
    ctx.lineWidth = 7;
    ctx.stroke();
    // saturated outer rim
    ellipsePath(ctx, g, k);
    ctx.globalAlpha = Math.min(1, 0.95 + 0.05 * flash);
    ctx.strokeStyle = rim;
    ctx.lineWidth = 3.2 + 1.6 * flash;
    ctx.stroke();
  }
  function drawTelegraphOverlay(ctx, time) {
    if (!ctx || !state.telegraphs.length || !(RS.Scene3D && RS.Scene3D.ready)) return;
    const W = RS.Scene3D._w || window.innerWidth || 1280;
    const H = RS.Scene3D._h || window.innerHeight || 800;
    ctx.save();
    for (let i = 0; i < state.telegraphs.length; i++) {
      const tg = state.telegraphs[i];
      if (tg.t < 0) continue;
      const frac = U.clamp(tg.t / Math.max(0.01, tg.dur), 0, 1);
      const remain = tg.dur - tg.t;
      const flash = remain <= 0.25 ? (0.5 + 0.5 * Math.sin((time || 0) * 42)) : 0;
      const warm = tg.color && /^#(f|e|d)/i.test(tg.color);
      const rim = warm ? '#ff2a1a' : '#ffb000';
      const fillCol = warm ? '#ff3b1f' : '#ff9a1a';

      if (tg.kind === 'circle' || tg.kind === 'donut' || tg.kind === 'cataclysm') {
        const R = tg.kind === 'donut' ? tg.outerR : (tg.kind === 'cataclysm' ? tg.range : tg.r);
        const g = groundRadii(tg.x, tg.y, R);
        if (!g) continue;
        if (g.x < -g.rx - 20 || g.x > W + g.rx + 20 || g.y < -g.ry - 20 || g.y > H + g.ry + 20) continue;
        ctx.save();
        if (tg.kind === 'donut' && !tg.safeInner) {
          // Inverted mirror ring: danger is the INNER core only, drawn at the
          // true resolved radius (innerR + 12). The outer boundary is a
          // neutral escape cue, so skip the generic hazard rim for this ring.
          const lr = tg.innerR + 12;
          const gi = groundRadii(tg.x, tg.y, lr);
          if (gi) {
            ellipsePath(ctx, gi, Math.max(0.12, 0.55 + 0.45 * frac));
            ctx.globalAlpha = 0.26 + 0.18 * frac + 0.32 * flash;
            ctx.fillStyle = flash > 0 ? '#fff1c2' : '#c2379c';
            ctx.fill();
            ellipsePath(ctx, gi, 1);
            ctx.globalAlpha = 0.95;
            ctx.strokeStyle = '#ff4d6d';
            ctx.lineWidth = 3;
            ctx.stroke();
          }
          ctx.beginPath();
          ctx.ellipse(g.x, g.y, g.rx, g.ry, 0, 0, TAU);
          ctx.globalAlpha = 0.55;
          ctx.strokeStyle = '#bfe9ff';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
          continue;
        } else if (tg.kind === 'donut' && tg.safeInner) {
          // danger annulus, leaving the inner safe disc untouched
          const gi = groundRadii(tg.x, tg.y, tg.innerR);
          ctx.beginPath();
          ctx.ellipse(g.x, g.y, g.rx, g.ry, 0, 0, TAU);
          if (gi) ctx.ellipse(gi.x, gi.y, gi.rx, gi.ry, 0, 0, TAU, true);
          ctx.globalAlpha = 0.2 + 0.16 * frac + 0.3 * flash;
          ctx.fillStyle = fillCol;
          ctx.fill();
        } else {
          // expanding fill disc
          ellipsePath(ctx, g, Math.max(0.08, frac));
          ctx.globalAlpha = 0.22 + 0.2 * frac + 0.38 * flash;
          ctx.fillStyle = flash > 0 ? '#fff1c2' : fillCol;
          ctx.fill();
          if (tg.kind === 'cataclysm') {
            ellipsePath(ctx, g, 1);
            ctx.globalAlpha = 0.12 + 0.1 * frac;
            ctx.fillStyle = fillCol;
            ctx.fill();
          }
        }
        rimCircle(ctx, g, 1, rim, flash);
        if (tg.kind === 'donut' && tg.safeInner) {
          const gi = groundRadii(tg.x, tg.y, tg.innerR);
          if (gi) {
            ellipsePath(ctx, gi, 1);
            ctx.globalAlpha = 0.32;
            ctx.fillStyle = '#38ff9c';
            ctx.fill();
            ctx.globalAlpha = 0.95;
            ctx.strokeStyle = '#38ff9c';
            ctx.lineWidth = 3;
            ctx.stroke();
          }
        }
        if (tg.kind === 'cataclysm' && tg.safeSpots) {
          for (let j = 0; j < tg.safeSpots.length; j++) {
            const sp = tg.safeSpots[j];
            const gs = groundRadii(sp.x, sp.y, sp.r);
            if (!gs) continue;
            ellipsePath(ctx, gs, 1);
            ctx.globalAlpha = 0.32;
            ctx.fillStyle = '#38ff9c';
            ctx.fill();
            ctx.globalAlpha = 0.98;
            ctx.strokeStyle = '#38ff9c';
            ctx.lineWidth = 3.2;
            ctx.stroke();
          }
        }
        ctx.restore();
      } else if (tg.kind === 'cone') {
        const pts = [];
        const o = groundProj(tg.x, tg.y);
        if (!o) continue;
        const steps = 10;
        for (let k = 0; k <= steps; k++) {
          const a = tg.angle - tg.halfArc + (tg.halfArc * 2 * k) / steps;
          const p = groundProj(tg.x + Math.cos(a) * tg.range, tg.y + Math.sin(a) * tg.range);
          if (!p) break;
          pts.push(p);
        }
        if (pts.length < steps + 1) continue;
        const trace = function (k) {
          ctx.beginPath();
          ctx.moveTo(o.x, o.y);
          for (let q = 0; q < pts.length; q++) ctx.lineTo(o.x + (pts[q].x - o.x) * k, o.y + (pts[q].y - o.y) * k);
          ctx.closePath();
        };
        trace(Math.max(0.08, frac));
        ctx.globalAlpha = 0.2 + 0.18 * frac + 0.38 * flash;
        ctx.fillStyle = flash > 0 ? '#fff1c2' : fillCol;
        ctx.fill();
        trace(1);
        ctx.globalAlpha = 0.7; ctx.strokeStyle = 'rgba(18, 6, 4, 0.95)'; ctx.lineWidth = 7; ctx.stroke();
        trace(1);
        ctx.globalAlpha = 0.95; ctx.strokeStyle = rim; ctx.lineWidth = 3.2 + 1.6 * flash; ctx.stroke();
      } else if (tg.kind === 'line') {
        const a0 = groundProj(tg.x, tg.y);
        const a1 = groundProj(tg.x + Math.cos(tg.angle) * tg.length, tg.y + Math.sin(tg.angle) * tg.length);
        const nx = Math.cos(tg.angle + Math.PI / 2) * tg.halfWidth, ny = Math.sin(tg.angle + Math.PI / 2) * tg.halfWidth;
        const c1 = groundProj(tg.x + nx, tg.y + ny), c2 = groundProj(tg.x - nx, tg.y - ny);
        const e1 = groundProj(tg.x + Math.cos(tg.angle) * tg.length + nx, tg.y + Math.sin(tg.angle) * tg.length + ny);
        const e2 = groundProj(tg.x + Math.cos(tg.angle) * tg.length - nx, tg.y + Math.sin(tg.angle) * tg.length - ny);
        if (!a0 || !a1 || !c1 || !c2 || !e1 || !e2) continue;
        const quad = function (k) {
          const ex1 = { x: c1.x + (e1.x - c1.x) * k, y: c1.y + (e1.y - c1.y) * k };
          const ex2 = { x: c2.x + (e2.x - c2.x) * k, y: c2.y + (e2.y - c2.y) * k };
          ctx.beginPath();
          ctx.moveTo(c1.x, c1.y); ctx.lineTo(ex1.x, ex1.y); ctx.lineTo(ex2.x, ex2.y); ctx.lineTo(c2.x, c2.y);
          ctx.closePath();
        };
        quad(Math.max(0.08, frac));
        ctx.globalAlpha = 0.2 + 0.18 * frac + 0.38 * flash;
        ctx.fillStyle = flash > 0 ? '#fff1c2' : fillCol;
        ctx.fill();
        quad(1);
        ctx.globalAlpha = 0.7; ctx.strokeStyle = 'rgba(18, 6, 4, 0.95)'; ctx.lineWidth = 7; ctx.stroke();
        quad(1);
        ctx.globalAlpha = 0.95; ctx.strokeStyle = rim; ctx.lineWidth = 3 + 1.6 * flash; ctx.stroke();
      }
    }
    ctx.restore();
  }

  // =========================================================================
  // 9. 2D Canvas Fallback Rendering Hook (drawTelegraphs)
  // =========================================================================
  function draw2D(ctx, time) {
    if (!ctx || !state.telegraphs.length) return;
    ctx.save();
    for (let i = 0; i < state.telegraphs.length; i++) {
      const tg = state.telegraphs[i];
      if (tg.t < 0) continue;
      const frac = U.clamp(tg.t / Math.max(0.01, tg.dur), 0, 1);
      const pulse = 0.5 + 0.5 * Math.sin((time || 0) * 18);
      const flash2d = (tg.dur - tg.t) <= 0.25 ? (0.5 + 0.5 * Math.sin((time || 0) * 42)) : 0;
      const rim2d = (tg.color && /^#(f|e|d)/i.test(tg.color)) ? '#ff2a1a' : '#ffb000';
      // Dark under-ring + saturated rim so AoEs pop against sunlit tan roads.
      const rimStroke = function () {
        ctx.globalAlpha = 0.7; ctx.strokeStyle = 'rgba(18, 6, 4, 0.95)'; ctx.lineWidth = 7; ctx.stroke();
        ctx.globalAlpha = 0.95; ctx.strokeStyle = rim2d; ctx.lineWidth = 3.2 + 1.6 * flash2d; ctx.stroke();
      };

      if (tg.kind === 'circle') {
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, tg.r * Math.max(0.08, frac), 0, TAU);
        ctx.fillStyle = flash2d > 0 ? '#fff1c2' : tg.color;
        ctx.globalAlpha = 0.22 + 0.2 * frac + 0.38 * flash2d;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, tg.r, 0, TAU);
        rimStroke();
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, tg.r * frac, 0, TAU);
        ctx.stroke();
      } else if (tg.kind === 'donut') {
        if (tg.safeInner) {
          ctx.beginPath();
          ctx.arc(tg.x, tg.y, tg.outerR, 0, TAU);
          ctx.arc(tg.x, tg.y, tg.innerR, 0, TAU, true);
          ctx.fillStyle = tg.color;
          ctx.globalAlpha = 0.16 + 0.2 * frac;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(tg.x, tg.y, tg.outerR, 0, TAU);
          rimStroke();
          ctx.beginPath();
          ctx.arc(tg.x, tg.y, tg.innerR, 0, TAU);
          ctx.fillStyle = '#38ff9c';
          ctx.globalAlpha = 0.32;
          ctx.fill();
          ctx.globalAlpha = 0.92;
          ctx.strokeStyle = '#5effa8';
          ctx.lineWidth = 2.6;
          ctx.stroke();
        } else {
          // Inverted mirror ring: draw the lethal INNER core at the true
          // resolved radius (innerR + 12) plus a thin neutral outer exit cue.
          const lr = tg.innerR + 12;
          ctx.beginPath();
          ctx.arc(tg.x, tg.y, Math.max(10, lr * (0.6 + 0.4 * frac)), 0, TAU);
          ctx.fillStyle = flash2d > 0 ? '#fff1c2' : '#c2379c';
          ctx.globalAlpha = 0.24 + 0.2 * frac + 0.3 * flash2d;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(tg.x, tg.y, lr, 0, TAU);
          // Danger rim in the same red as the 3D/overlay hooks (not the
          // generic hazard orange, which reads as an outer-zone cue).
          ctx.globalAlpha = 0.7; ctx.strokeStyle = 'rgba(18, 6, 4, 0.95)'; ctx.lineWidth = 7; ctx.stroke();
          ctx.globalAlpha = 0.95; ctx.strokeStyle = '#ff4d6d'; ctx.lineWidth = 3.2 + 1.6 * flash2d; ctx.stroke();
          ctx.beginPath();
          ctx.arc(tg.x, tg.y, tg.outerR, 0, TAU);
          ctx.globalAlpha = 0.75;
          ctx.strokeStyle = '#bfe9ff';
          ctx.lineWidth = 2.4;
          ctx.stroke();
        }
      } else if (tg.kind === 'cone') {
        ctx.beginPath();
        ctx.moveTo(tg.x, tg.y);
        ctx.arc(tg.x, tg.y, tg.range, tg.angle - tg.halfArc, tg.angle + tg.halfArc);
        ctx.closePath();
        ctx.fillStyle = tg.color;
        ctx.globalAlpha = 0.18 + 0.22 * frac;
        ctx.fill();
        rimStroke();
      } else if (tg.kind === 'line') {
        ctx.save();
        ctx.translate(tg.x, tg.y);
        ctx.rotate(tg.angle);
        ctx.fillStyle = tg.color;
        ctx.globalAlpha = 0.18 + 0.22 * frac;
        ctx.fillRect(0, -tg.halfWidth, tg.length, tg.halfWidth * 2);
        ctx.beginPath();
        ctx.rect(0, -tg.halfWidth, tg.length, tg.halfWidth * 2);
        rimStroke();
        ctx.restore();
      } else if (tg.kind === 'cataclysm') {
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, tg.range, 0, TAU);
        ctx.fillStyle = tg.color;
        ctx.globalAlpha = 0.12 + 0.16 * frac;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, Math.max(10, tg.range * frac), 0, TAU);
        ctx.globalAlpha = 0.14 + 0.16 * frac + 0.34 * flash2d;
        ctx.fillStyle = flash2d > 0 ? '#fff1c2' : tg.color;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, tg.range, 0, TAU);
        rimStroke();
        for (let j = 0; j < tg.safeSpots.length; j++) {
          const sp = tg.safeSpots[j];
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, sp.r, 0, TAU);
          ctx.fillStyle = '#38ff9c';
          ctx.globalAlpha = 0.32;
          ctx.fill();
          ctx.globalAlpha = 0.95;
          ctx.strokeStyle = '#a8ffd6';
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.fillStyle = '#eafff4';
          ctx.font = '700 12px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('SAFE', sp.x, sp.y + 4);
        }
      }
    }
    ctx.restore();
  }

  // =========================================================================
  // 10. Lifecycle & Public API
  // =========================================================================
  function startRaid(ctx) {
    state.active = true;
    state.telegraphs = [];
    state.rares = [];
    state.visitedZones = {};
    state.zoneCheckT = 0;
    resetSoulRift();
    state.rng = makeRng((ctx && ctx.seed) || (Date.now() & 0xffffffff));
    hideWhisper();
    if (ctx) {
      seedWorldRares(ctx);
      if (ctx.world) ctx.world._raresSeeded = true;
    }
  }

  // Rebuild tracking for superuniques already living in this world's enemy list.
  function restoreWorldRares(ctx) {
    state.rares = [];
    const list = (ctx.combat && ctx.combat.enemies) || [];
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || e.removed || !e.isSuperunique || !e.superunique) continue;
      state.rares.push({ enemy: e, def: e.superunique, announced: !!e._rareDiscovered, slain: !e.alive, x: e.x, y: e.y });
    }
  }

  function onWorldChange(ctx) {
    state.telegraphs = [];
    state.rares = [];
    resetSoulRift();
    hideWhisper();
    if (ctx && ctx.world && ctx.combat) {
      // Worlds keep their enemies across dungeon enter/exit/floor swaps, so
      // only seed superuniques once per world.
      if (ctx.world._raresSeeded) {
        restoreWorldRares(ctx);
        return;
      }
      seedWorldRares(ctx);
      ctx.world._raresSeeded = true;
    }
  }

  function stopRaid() {
    state.active = false;
    state.telegraphs = [];
    state.rares = [];
    resetSoulRift();
    hideWhisper();
  }

  function update(dt, ctx) {
    if (!state.active || !ctx || !ctx.combat) return;
    if (state.whisper) {
      state.whisper.t += dt;
      if (state.whisper.t >= state.whisper.dur) hideWhisper();
    }

    updateAnchorRitual(dt, ctx);

    const list = ctx.combat.enemies || [];
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || !e.alive || e.removed) continue;
      if (e.def && e.def.boss) updateBoss(e, dt, ctx);
    }
    updateRares(dt, ctx);
    updateTelegraphs(dt, ctx);
  }

  // 31boss-fast-phase-ownership: the enhanced kit exclusively owns boss
  // phase/add transitions whenever it is actually live (raid active and a
  // kit resolves for this boss). combat.js consults this so the legacy
  // 50% threshold path never double-fires; it stays the sole fallback for
  // bosses with no enhanced kit available.
  function ownsPhaseTransitions(e) {
    if (!state.active || !e) return false;
    return !!getBossKit(e);
  }

  RS.Bosses = {
    BOSS_KITS: BOSS_KITS,
    RARE_ROSTER: RARE_ROSTER,
    ownsPhaseTransitions: ownsPhaseTransitions,
    startRaid: startRaid,
    onWorldChange: onWorldChange,
    stopRaid: stopRaid,
    update: update,
    draw3D: draw3D,
    draw2D: draw2D,
    drawTelegraphOverlay: drawTelegraphOverlay,
    enhanceRareLoot: enhanceRareLoot,
    showWhisper: showWhisper,
    getActiveRares: function () { return state.rares; },
    getTelegraphs: function () { return state.telegraphs; },
  };
})();
