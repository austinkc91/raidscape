// Raidscape — OSRS-style synthesized sound effects, unique per-skill level-up
// jingles & OSRS level-up messages, Diablo-style kill-streak / massacre combo
// feedback, and big boss/chest loot explosions with scattering items & beams.
(function () {
  const RS = window.RS = window.RS || {};
  const TAU = Math.PI * 2;

  // =========================================================================
  // 1. SYNTHESIZED OSRS / DIABLO AUDIO ENGINE (synced with RS.Audio volume)
  // =========================================================================
  let ac = null;
  let master = null;
  let noiseBuf = null;

  const canAudio = (function () {
    try {
      if (navigator.webdriver) return false;
      if (/HeadlessChrome/i.test(navigator.userAgent || '')) return false;
      return true;
    } catch (e) { return false; }
  })();

  function getMasterGain() {
    if (RS.Audio && typeof RS.Audio.isMuted === 'function' && RS.Audio.isMuted()) return 0;
    const v = (RS.Audio && typeof RS.Audio.getVolume === 'function') ? RS.Audio.getVolume() : 0.7;
    return Math.max(0, Math.min(1, v)) * 0.88;
  }

  function ensureAC() {
    if (!canAudio) return null;
    // Hidden-tab lifecycle: combat cues must never create, resume or feed an
    // AudioContext while the tab is hidden (pause policy lives in audio.js/main.js).
    if (typeof document !== 'undefined' && document.hidden) return null;
    if (ac) {
      if (ac.state === 'suspended') {
        try {
          const p = ac.resume();
          if (p && typeof p.catch === 'function') p.catch(function () {});
        } catch (e) {}
      }
      syncMasterGain();
      return ac;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ac = new AC();
      master = ac.createGain();
      master.gain.value = getMasterGain();
      master.connect(ac.destination);
    } catch (e) { ac = null; master = null; return null; }
    return ac;
  }

  // Live mute/volume sync. Settings UI muting (RS.Audio.setMuted/setVolume,
  // RS.Audio.applySettings) can flip the effective master gain while combat
  // juice sources are already scheduled on the retained context; tone()/noise()
  // early-return before ensureAC() when muted, so nothing else would ever
  // update master.gain and the lingering cascade would stay audible. Push the
  // current gain into the retained master immediately — never create/resume a
  // context or allocate nodes here (hidden-tab + mute gates stay intact).
  function syncMasterGain() {
    if (!ac || !master) return;
    try { master.gain.setValueAtTime(getMasterGain(), ac.currentTime); } catch (e) {}
  }

  // juice.js loads after audio.js (index.html), so the settings entry points
  // already exist; wrap them so every real settings path syncs the juice master.
  (function hookAudioSettings() {
    const A = RS.Audio;
    if (!A || typeof A !== 'object') return;
    ['setMuted', 'setVolume', 'applySettings'].forEach(function (k) {
      const orig = A[k];
      if (typeof orig !== 'function' || orig.__juiceSynced) return;
      const wrapped = function () {
        const r = orig.apply(this, arguments);
        try { syncMasterGain(); } catch (e) {}
        return r;
      };
      wrapped.__juiceSynced = true;
      A[k] = wrapped;
    });
  })();

  function getNoiseBuf() {
    if (noiseBuf || !ac) return noiseBuf;
    const len = Math.floor(ac.sampleRate * 1.0);
    noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }

  function tone(freq, freq2, dur, type, vol, delay, pan) {
    // Mute/zero-gain gate first: never create/resume a context or allocate nodes.
    if (getMasterGain() <= 0.0001) return;
    if (!ensureAC() || !master) return;
    const t0 = ac.currentTime + (delay || 0);
    const d = Math.max(0.015, dur || 0.08);
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type || 'triangle';
    o.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (freq2 && freq2 !== freq) {
      o.frequency.exponentialRampToValueAtTime(Math.max(20, freq2), t0 + d);
    }
    const v = Math.max(0.0002, vol || 0.05);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(v, t0 + Math.min(0.016, d * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    o.connect(g);
    if (pan && ac.createStereoPanner) {
      const p = ac.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p);
      p.connect(master);
    } else {
      g.connect(master);
    }
    o.start(t0);
    o.stop(t0 + d + 0.04);
  }

  function noise(dur, vol, freq, q, delay, sweepTo, filterType) {
    // Mute/zero-gain gate first: never create/resume a context or allocate nodes.
    if (getMasterGain() <= 0.0001) return;
    if (!ensureAC() || !master) return;
    const buf = getNoiseBuf();
    if (!buf) return;
    const t0 = ac.currentTime + (delay || 0);
    const d = Math.max(0.015, dur || 0.08);
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = ac.createBiquadFilter();
    f.type = filterType || 'bandpass';
    f.frequency.setValueAtTime(Math.max(40, freq || 1000), t0);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(40, sweepTo), t0 + d);
    f.Q.value = q || 1.0;
    const g = ac.createGain();
    const v = Math.max(0.0002, vol || 0.05);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(v, t0 + Math.min(0.02, d * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + d + 0.04);
  }

  function playNotes(notes, baseDelay, type, vol, step, dur, overtone) {
    const d0 = baseDelay || 0;
    const st = step || 0.085;
    for (let i = 0; i < notes.length; i++) {
      const f = notes[i];
      if (!f) continue;
      const nd = Array.isArray(dur) ? dur[i] : (dur || 0.22);
      const t = d0 + i * st;
      tone(f, f, nd, type || 'triangle', vol || 0.075, t);
      if (overtone) {
        tone(f * 2, f * 2, nd * 0.72, 'sine', (vol || 0.075) * 0.34, t + 0.004);
      }
    }
  }

  // --- OSRS Combat Hits, Misses & Spells ---
  let lastMissMs = 0;
  function miss(kind) {
    const now = performance.now();
    if (now - lastMissMs < 75) return;
    lastMissMs = now;
    if (kind === 'magic') {
      // Classic OSRS magic splash: watery fizzle-drop
      noise(0.11, 0.065, 2200, 1.4, 0, 520, 'bandpass');
      tone(520, 210, 0.09, 'sine', 0.055, 0);
      tone(380, 160, 0.08, 'triangle', 0.035, 0.03);
    } else if (kind === 'ranged') {
      // Light arrow whiff past leather/air
      noise(0.07, 0.05, 1900, 2.2, 0, 750, 'bandpass');
      tone(310, 180, 0.055, 'triangle', 0.035);
    } else {
      // OSRS melee 0-splat: hollow wooden/shield clink-whiff
      noise(0.06, 0.055, 1300, 2.0, 0, 620, 'bandpass');
      tone(290, 175, 0.06, 'square', 0.032);
      tone(640, 420, 0.04, 'triangle', 0.025, 0.01);
    }
  }

  let lastHitMs = 0;
  function osrsHit(opts) {
    const now = performance.now();
    if (now - lastHitMs < 40) return;
    lastHitMs = now;
    const o = opts || {};
    const crit = !!o.crit;
    const kind = o.kind || 'melee';
    const pitchJitter = 0.94 + Math.random() * 0.12;
    if (kind === 'magic') {
      tone(680 * pitchJitter, 260, 0.08, 'sine', crit ? 0.095 : 0.065);
      noise(0.06, crit ? 0.08 : 0.05, 2600, 1.6, 0, 900);
    } else if (kind === 'ranged') {
      tone(420 * pitchJitter, 150, 0.065, 'triangle', crit ? 0.095 : 0.07);
      noise(0.045, 0.065, 2100, 1.8, 0, 800);
    } else {
      // Classic OSRS sword thwack
      tone(240 * pitchJitter, 95, 0.075, 'sawtooth', crit ? 0.085 : 0.055);
      noise(0.055, crit ? 0.095 : 0.065, 1800, 1.5, 0, 640);
    }
    if (crit) {
      // Crisp crit accent chime + bass punch
      tone(150, 58, 0.11, 'sine', 0.12);
      tone(1046.5 * pitchJitter, 1396.9, 0.09, 'triangle', 0.065, 0.015);
      tone(1567.98, 2093, 0.12, 'sine', 0.04, 0.035);
    }
  }

  let lastSpellMs = 0;
  function spellCast(spellOrDef) {
    const now = performance.now();
    if (now - lastSpellMs < 55) return;
    lastSpellMs = now;
    let key = '';
    if (typeof spellOrDef === 'string') key = spellOrDef.toLowerCase();
    else if (spellOrDef && typeof spellOrDef === 'object') {
      key = String(spellOrDef.spell || spellOrDef.id || spellOrDef.name || '').toLowerCase();
    }
    if (key.indexOf('fire') >= 0 || key.indexOf('flame') >= 0 || key.indexOf('meteor') >= 0 || key.indexOf('ember') >= 0) {
      noise(0.16, 0.09, 1200, 0.9, 0, 320, 'bandpass');
      tone(220, 480, 0.11, 'sawtooth', 0.045);
      tone(520, 190, 0.14, 'triangle', 0.05, 0.03);
    } else if (key.indexOf('ice') >= 0 || key.indexOf('frost') >= 0 || key.indexOf('water') >= 0) {
      tone(1180, 1760, 0.09, 'sine', 0.055);
      tone(1568, 2349, 0.12, 'triangle', 0.04, 0.03);
      noise(0.11, 0.055, 4200, 2.5, 0.01, 1800, 'bandpass');
    } else if (key.indexOf('light') >= 0 || key.indexOf('air') >= 0 || key.indexOf('wind') >= 0 || key.indexOf('storm') >= 0) {
      noise(0.12, 0.085, 3600, 1.8, 0, 900, 'highpass');
      tone(880, 320, 0.07, 'square', 0.04);
      tone(1320, 620, 0.06, 'sawtooth', 0.035, 0.035);
    } else if (key.indexOf('earth') >= 0 || key.indexOf('stone') >= 0) {
      tone(140, 62, 0.15, 'triangle', 0.09);
      noise(0.14, 0.08, 420, 1.1, 0, 140, 'lowpass');
    } else if (key.indexOf('heal') >= 0 || key.indexOf('ward') >= 0) {
      playNotes([523.25, 659.25, 783.99, 1046.5], 0, 'sine', 0.05, 0.035, 0.18, false);
    } else {
      // Arcane / chaos / death / blood bolt
      tone(440, 880, 0.1, 'triangle', 0.055);
      tone(660, 330, 0.12, 'sine', 0.045, 0.025);
      noise(0.09, 0.04, 2400, 1.8, 0, 900);
    }
  }

  // --- OSRS / Diablo Item Drop Sounds by Rarity ---
  function rarityRankOf(r) {
    if (typeof r === 'number') return Math.max(0, Math.min(4, r | 0));
    const idx = RS.RARITY_ORDER ? RS.RARITY_ORDER.indexOf(String(r || 'common').toLowerCase()) : -1;
    return idx >= 0 ? idx : 0;
  }

  function lootDrop(rarity, delay) {
    const rank = rarityRankOf(rarity);
    const d = delay || 0;
    const pan = (Math.random() - 0.5) * 0.45;
    if (rank <= 0) {
      // Common: subtle coin/cloth clink
      tone(860 + Math.random() * 140, 620, 0.055, 'triangle', 0.04, d, pan);
      noise(0.04, 0.03, 2400, 2.2, d, 1100);
    } else if (rank === 1) {
      // Uncommon (Magic): crisp green gem double-chime
      tone(659.25, 659.25, 0.11, 'triangle', 0.06, d, pan);
      tone(830.61, 830.61, 0.15, 'sine', 0.055, d + 0.05, pan);
    } else if (rank === 2) {
      // Rare: bright sapphire triad + sparkle
      tone(587.33, 587.33, 0.14, 'triangle', 0.07, d, pan);
      tone(739.99, 739.99, 0.16, 'triangle', 0.065, d + 0.055, pan);
      tone(880.0, 880.0, 0.22, 'sine', 0.065, d + 0.11, pan);
      tone(1174.66, 1174.66, 0.28, 'sine', 0.045, d + 0.16, pan);
    } else if (rank === 3) {
      // Epic: dramatic cathedral bell arpeggio + sub pulse
      tone(130.81, 98.0, 0.26, 'sine', 0.11, d);
      playNotes([523.25, 622.25, 783.99, 1046.5, 1567.98], d + 0.02, 'triangle', 0.07, 0.06, 0.28, true);
      noise(0.22, 0.03, 4600, 1.8, d + 0.12, 2200);
    } else {
      // Legendary: iconic Diablo/OSRS legendary beam drop — resonant gong + golden fanfare!
      tone(98.0, 65.41, 0.65, 'sine', 0.18, d);
      tone(196.0, 196.0, 0.55, 'triangle', 0.1, d);
      noise(0.18, 0.08, 1200, 0.8, d, 320, 'lowpass');
      playNotes([523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98], d + 0.05, 'triangle', 0.085, 0.065, 0.42, true);
      tone(2093.0, 2093.0, 0.58, 'sine', 0.055, d + 0.42);
      noise(0.45, 0.035, 5800, 2.0, d + 0.25, 3200);
    }
  }

  // Truthful rarity cascade: `representedRanks` (optional) is the list of
  // rarity ranks actually represented by the real visible stack list. One
  // existing SFX per distinct represented rank, ascending so the highest
  // actual reward rings last, capped at the five real rarity tiers. Repeated
  // stacks/counts never spam cues and no rank is ever invented by scatter
  // RNG. Without a represented list (legacy RS.Audio.lootExplosion callers)
  // only the known maxRank cue plays — still nothing fabricated.
  function lootExplosion(maxRank, itemCount, isBoss, representedRanks) {
    // Big fountain pop + bass thump (unchanged short impact/pop)
    tone(isBoss ? 115 : 160, 42, isBoss ? 0.34 : 0.22, 'sine', isBoss ? 0.2 : 0.13);
    noise(isBoss ? 0.28 : 0.18, isBoss ? 0.12 : 0.08, 1800, 1.0, 0, 420);
    tone(360, 740, 0.12, 'triangle', 0.07, 0.02);
    // Distinct represented ranks only, ascending, highest last.
    const source = (Array.isArray(representedRanks) && representedRanks.length)
      ? representedRanks : [maxRank];
    const seen = {};
    const ordered = [];
    for (let i = 0; i < source.length; i++) {
      const r = rarityRankOf(source[i]);
      if (!seen[r]) { seen[r] = true; ordered.push(r); }
    }
    ordered.sort(function (a, b) { return a - b; });
    const cues = ordered.slice(0, 5);
    for (let i = 0; i < cues.length; i++) {
      lootDrop(cues[i], 0.07 + i * 0.075);
    }
  }

  // --- Unique OSRS-Style Level-Up Jingle Per Skill (all 16 skills!) ---
  const SKILL_JINGLES = {
    attack:       { notes: [392.00, 493.88, 587.33, 783.99, 987.77], type: 'sawtooth', step: 0.085, dur: 0.26, intro: 'blade' },
    strength:     { notes: [261.63, 329.63, 392.00, 523.25, 659.25], type: 'triangle', step: 0.095, dur: 0.30, intro: 'drum' },
    defence:      { notes: [329.63, 392.00, 493.88, 659.25, 783.99], type: 'triangle', step: 0.095, dur: 0.30, intro: 'shield' },
    hitpoints:    { notes: [349.23, 440.00, 523.25, 698.46, 880.00], type: 'sine',     step: 0.09,  dur: 0.32, intro: 'heart' },
    magic:        { notes: [440.00, 554.37, 659.25, 830.61, 1108.73, 1318.51], type: 'sine', step: 0.07, dur: 0.34, intro: 'sparkle' },
    ranged:       { notes: [493.88, 587.33, 739.99, 880.00, 1174.66], type: 'triangle', step: 0.075, dur: 0.24, intro: 'bow' },
    mining:       { notes: [293.66, 369.99, 440.00, 587.33, 739.99], type: 'triangle', step: 0.09,  dur: 0.28, intro: 'pick' },
    woodcutting:  { notes: [392.00, 440.00, 493.88, 587.33, 783.99], type: 'triangle', step: 0.085, dur: 0.26, intro: 'chop' },
    fishing:      { notes: [523.25, 587.33, 659.25, 783.99, 1046.50], type: 'sine',    step: 0.08,  dur: 0.30, intro: 'splash' },
    smithing:     { notes: [349.23, 440.00, 587.33, 698.46, 880.00], type: 'triangle', step: 0.09,  dur: 0.28, intro: 'anvil' },
    crafting:     { notes: [440.00, 493.88, 587.33, 659.25, 880.00], type: 'triangle', step: 0.075, dur: 0.24, intro: 'chisel' },
    runecrafting: { notes: [293.66, 440.00, 587.33, 880.00, 1174.66], type: 'sine',    step: 0.09,  dur: 0.38, intro: 'altar' },
    herblore:     { notes: [493.88, 622.25, 739.99, 987.77, 1244.51], type: 'sine',    step: 0.08,  dur: 0.28, intro: 'bubble' },
    scavenging:   { notes: [523.25, 659.25, 783.99, 987.77, 1318.51], type: 'triangle', step: 0.075, dur: 0.25, intro: 'coins' },
    salvaging:    { notes: [392.00, 523.25, 659.25, 783.99, 1046.50], type: 'triangle', step: 0.08,  dur: 0.25, intro: 'anvil' },
    agility:      { notes: [587.33, 659.25, 739.99, 880.00, 1174.66, 1479.98], type: 'triangle', step: 0.06, dur: 0.22, intro: 'whoosh' },
  };

  function playSkillIntro(kind) {
    if (kind === 'blade') {
      noise(0.08, 0.07, 3200, 2.2, 0, 1200);
      tone(980, 1480, 0.07, 'triangle', 0.045);
    } else if (kind === 'drum') {
      tone(130, 52, 0.14, 'sine', 0.14);
      tone(130, 52, 0.14, 'sine', 0.12, 0.11);
    } else if (kind === 'shield') {
      tone(420, 380, 0.14, 'square', 0.045);
      noise(0.07, 0.06, 1800, 2.0, 0, 900);
    } else if (kind === 'heart') {
      tone(120, 70, 0.09, 'sine', 0.11, 0);
      tone(135, 78, 0.11, 'sine', 0.1, 0.1);
    } else if (kind === 'sparkle') {
      noise(0.18, 0.04, 5200, 2.4, 0, 2800);
    } else if (kind === 'bow') {
      tone(240, 540, 0.08, 'triangle', 0.06);
    } else if (kind === 'pick' || kind === 'anvil') {
      tone(1240, 1180, 0.12, 'triangle', 0.065);
      tone(2480, 2360, 0.09, 'sine', 0.035, 0.005);
    } else if (kind === 'chop') {
      tone(180, 90, 0.08, 'triangle', 0.085);
      noise(0.07, 0.06, 950, 1.4, 0, 420);
    } else if (kind === 'splash') {
      noise(0.15, 0.055, 2400, 1.2, 0, 700);
    } else if (kind === 'altar') {
      tone(146.83, 146.83, 0.42, 'sine', 0.085);
    } else if (kind === 'bubble') {
      tone(340, 680, 0.06, 'sine', 0.055, 0);
      tone(420, 840, 0.06, 'sine', 0.05, 0.065);
    } else if (kind === 'coins') {
      tone(1318.5, 1318.5, 0.07, 'sine', 0.05, 0);
      tone(1760.0, 1760.0, 0.09, 'sine', 0.045, 0.045);
    } else if (kind === 'whoosh') {
      noise(0.13, 0.06, 1600, 1.1, 0, 3800);
    } else {
      tone(740, 920, 0.06, 'triangle', 0.045);
    }
  }

  function levelUpSkill(skillId, level) {
    const spec = SKILL_JINGLES[skillId] || SKILL_JINGLES.attack;
    playSkillIntro(spec.intro);
    // Iconic OSRS-style firework pop + rising skill fanfare
    const vol = spec.type === 'sawtooth' ? 0.055 : 0.08;
    playNotes(spec.notes, 0.09, spec.type, vol, spec.step, spec.dur, true);
    const endT = 0.09 + spec.notes.length * spec.step;
    const top = spec.notes[spec.notes.length - 1];
    // Final sustained triumph chord
    tone(top, top, 0.52, 'sine', 0.07, endT);
    tone(top * 0.5, top * 0.5, 0.52, 'triangle', 0.055, endT);
    // Extra celebratory OSRS firework crackle on milestone levels (10, 20, ..., 99)
    if (level && (level % 10 === 0 || level >= 99)) {
      tone(top * 1.5, top * 1.5, 0.62, 'sine', 0.05, endT + 0.04);
      noise(0.28, 0.05, 4800, 1.6, endT, 1600);
    }
  }

  // --- Diablo Kill-Streak & Massacre Audio ---
  function comboTick(count) {
    const scale = [392.0, 440.0, 493.88, 587.33, 659.25, 783.99, 880.0, 987.77, 1174.66];
    const idx = Math.min(scale.length - 1, Math.max(0, (count || 1) - 1));
    const f = scale[idx];
    tone(f, f * 1.03, 0.11, 'triangle', 0.065);
    tone(f * 2, f * 2, 0.08, 'sine', 0.028, 0.01);
  }

  function comboTier(tierIdx) {
    const base = 330 * Math.pow(1.12, Math.min(5, tierIdx || 0));
    tone(base * 0.5, base * 0.25, 0.22, 'sine', 0.12);
    playNotes([base, base * 1.25, base * 1.5, base * 2], 0.02, 'triangle', 0.07, 0.045, 0.22, true);
  }

  function massacreBonus(count) {
    const big = count >= 8;
    tone(196, 130.81, 0.35, 'sine', big ? 0.14 : 0.1);
    playNotes([523.25, 659.25, 783.99, 1046.5, 1318.51], 0.03, 'triangle', 0.075, 0.055, 0.28, true);
    // Coin shower cascade
    for (let i = 0; i < (big ? 6 : 4); i++) {
      tone(1568 + i * 160, 1568 + i * 160, 0.09, 'sine', 0.035, 0.18 + i * 0.045);
    }
  }

  // Attach all new synthesized sounds onto RS.Audio so any module can call them.
  if (RS.Audio) {
    RS.Audio.miss = miss;
    RS.Audio.osrsHit = osrsHit;
    RS.Audio.spellCast = spellCast;
    RS.Audio.lootDrop = lootDrop;
    RS.Audio.lootExplosion = lootExplosion;
    RS.Audio.levelUpSkill = levelUpSkill;
    RS.Audio.comboTick = comboTick;
    RS.Audio.comboTier = comboTier;
    RS.Audio.massacreBonus = massacreBonus;
  }

  // =========================================================================
  // 2. OSRS LEVEL-UP MESSAGES
  // =========================================================================
  let osrsMsg = null; // { title, body, color, t, dur }

  function articleFor(word) {
    return /^[aeiou]/i.test(String(word || '')) ? 'an' : 'a';
  }

  function formatOsrsLevelMessage(skillName, level) {
    return 'Congratulations, you just advanced ' + articleFor(skillName) + ' ' + skillName +
      ' level! Your ' + skillName + ' level is now ' + level + '.';
  }

  function onLevelUp(ev, def, bannerEl) {
    if (!ev || !def) return;
    levelUpSkill(ev.id, ev.level);
    const msg = formatOsrsLevelMessage(def.name, ev.level);
    osrsMsg = {
      title: 'LEVEL UP — ' + def.name.toUpperCase() + ' ' + ev.level,
      compactTitle: def.name.toUpperCase() + ' LEVEL ' + ev.level + '!',
      body: msg,
      unlock: ev.unlock ? ('Unlocked: ' + ev.unlock.name) : '',
      color: def.color || '#ffd166',
      t: 0,
      dur: 4.4,
    };
    if (bannerEl && bannerEl.bannerSub) {
      const extra = ev.unlock ? (' · ' + ev.unlock.name) : '';
      bannerEl.bannerSub.textContent = msg + extra;
    }
  }

  // =========================================================================
  // 3. DIABLO KILL STREAK / MASSACRE COMBO SYSTEM
  // =========================================================================
  const STREAK_TIERS = [
    { min: 3,  name: 'CHAIN KILL',   color: '#ffd166', mult: 1.20 },
    { min: 5,  name: 'MASSACRE',     color: '#ff9c47', mult: 1.40 },
    { min: 8,  name: 'SLAUGHTER',    color: '#ff6b4a', mult: 1.65 },
    { min: 12, name: 'BLOODBATH',    color: '#ff4769', mult: 1.95 },
    { min: 18, name: 'OBLITERATION', color: '#d966ff', mult: 2.25 },
    { min: 25, name: 'GODLIKE',      color: '#ffe680', mult: 2.60 },
  ];

  function tierForStreak(n) {
    let best = null, idx = -1;
    for (let i = 0; i < STREAK_TIERS.length; i++) {
      if (n >= STREAK_TIERS[i].min) { best = STREAK_TIERS[i]; idx = i; }
    }
    return { tier: best, idx: idx };
  }

  const streak = {
    count: 0,
    timer: 0,
    maxWindow: 4.6,
    tierIdx: -1,
    pop: 0,
    pulse: 0,
    best: 0,
    payout: null, // { count, tierName, color, xp, gold, t, dur }
  };

  function onKill(enemy, ctx) {
    streak.count += 1;
    const isBoss = !!(enemy && enemy.def && enemy.def.boss);
    streak.maxWindow = isBoss ? 5.8 : 4.6;
    streak.timer = streak.maxWindow;
    streak.pop = 1.0;
    streak.pulse = Math.min(1.0, 0.35 + streak.count * 0.06);
    if (streak.count > streak.best) streak.best = streak.count;

    const info = tierForStreak(streak.count);
    const tierUp = info.idx > streak.tierIdx;
    if (tierUp) {
      streak.tierIdx = info.idx;
      comboTier(info.idx);
      if (ctx && ctx.camera) ctx.camera.addShake(Math.min(0.32, 0.12 + info.idx * 0.04));
      if (RS.Render && RS.Render.spawnFloat && enemy) {
        RS.Render.spawnFloat(streak.count + 'x ' + info.tier.name + '!', enemy.x, enemy.y - 64, info.tier.color, 17);
      }
    } else if (streak.count >= 2) {
      comboTick(streak.count);
      // Per-kill world-space streak floats removed: the streak card shows the
      // count, and world floats only fire on tier-up.
    }
  }

  function settleStreak(ctx) {
    if (streak.count >= 3) {
      const info = tierForStreak(streak.count);
      const t = info.tier || STREAK_TIERS[0];
      const bonusXp = Math.round(streak.count * 12 * t.mult);
      const bonusGold = Math.round(streak.count * 6 * t.mult);
      if (RS.Skills && RS.Skills.addXp) {
        let skillId = 'attack';
        const w = ctx && ctx.player && ctx.player.weapon && ctx.player.weapon.def;
        if (w && w.kind === 'magic') skillId = 'magic';
        else if (w && w.kind === 'ranged') skillId = 'ranged';
        RS.Skills.addXp(skillId, bonusXp);
      }
      if (ctx && ctx.lootSys && ctx.lootSys.inv && typeof ctx.lootSys.inv.add === 'function' && RS.ITEMS && RS.ITEMS.coins) {
        ctx.lootSys.inv.add('coins', bonusGold);
      }
      massacreBonus(streak.count);
      streak.payout = {
        count: streak.count,
        tierName: t.name,
        color: t.color,
        xp: bonusXp,
        gold: bonusGold,
        t: 0,
        dur: 3.6,
      };
      if (RS.Render && RS.Render.spawnFloat && ctx && ctx.player) {
        RS.Render.spawnFloat(t.name + ' BONUS +' + bonusXp + ' XP', ctx.player.x, ctx.player.y - 78, t.color, 16);
      }
    }
    streak.count = 0;
    streak.timer = 0;
    streak.tierIdx = -1;
  }

  // =========================================================================
  // 4. BIG LOOT EXPLOSIONS (BOSSES & CHESTS)
  // =========================================================================
  const burstItems = []; // Physical scattering tokens with rarity beams
  const shockRings = []; // Expanding ground shockwaves
  const MAX_BURST_ITEMS = 48;

  function rarityInfo(itemId) {
    const def = RS.ITEMS && RS.ITEMS[itemId];
    const key = (def && def.rarity) ? def.rarity : 'common';
    const rank = rarityRankOf(key);
    const r = (RS.RARITY && RS.RARITY[key]) || { name: 'Common', color: '#9fb0c2' };
    return {
      key: key,
      rank: rank,
      color: r.color || '#9fb0c2',
      name: (def && def.name) ? def.name : String(itemId || 'Loot'),
    };
  }

  function triggerLootExplosion(x, y, items, opts) {
    if (!items || !items.length) return;
    const o = opts || {};
    const isBoss = !!o.boss;
    const isChest = !!o.chest;

    // Sort a shallow copy by rarity descending so the rarest drops always appear
    const sorted = items.slice().sort(function (a, b) {
      return rarityInfo(b.id).rank - rarityInfo(a.id).rank;
    });
    const maxRank = rarityInfo(sorted[0].id).rank;
    const showCount = Math.min(isBoss ? 14 : 10, sorted.length);

    // Synthesized loot fountain audio cascade: truthful schedule driven by
    // the actual represented ranks in the real visible stack list (one cue
    // per distinct rarity, ascending, highest actual reward last).
    const represented = [];
    for (let i = 0; i < showCount; i++) {
      const r = rarityInfo(sorted[i].id).rank;
      if (represented.indexOf(r) === -1) represented.push(r);
      if (represented.length >= 5) break;
    }
    lootExplosion(maxRank, showCount, isBoss, represented);

    // Shockwave rings + sparks
    const primaryCol = rarityInfo(sorted[0].id).color;
    shockRings.push({
      x: x, y: y, r: 8, maxR: isBoss ? 150 : 95,
      color: isBoss ? '#ffd166' : primaryCol,
      t: 0, dur: isBoss ? 0.65 : 0.45,
    });
    if (isBoss && maxRank >= 3) {
      shockRings.push({
        x: x, y: y, r: 4, maxR: 195,
        color: primaryCol,
        t: -0.1, dur: 0.78,
      });
    }

    if (RS.Render && RS.Render.spawnSparks) {
      RS.Render.spawnSparks(x, y - 10, isBoss ? 28 : 16, primaryCol);
      if (isBoss) RS.Render.spawnSparks(x, y - 16, 18, '#fff2b2');
    }
    if (o.camera && typeof o.camera.addShake === 'function') {
      o.camera.addShake(isBoss ? 0.34 : (maxRank >= 3 ? 0.22 : 0.12));
    }
    if (RS.Render && RS.Render.spawnFloat) {
      if (maxRank >= 4) {
        RS.Render.spawnFloat('LEGENDARY DROP!', x, y - 82, '#ffb347', 19);
      } else if (isBoss) {
        RS.Render.spawnFloat('BOSS LOOT EXPLOSION!', x, y - 78, '#ffd166', 17);
      } else if (isChest && maxRank >= 3) {
        RS.Render.spawnFloat('EPIC TREASURE!', x, y - 70, '#c07bff', 16);
      }
    }

    // Spawn physically scattering item tokens with gravity, bounces & rarity beams
    for (let i = 0; i < showCount; i++) {
      const stack = sorted[i];
      const info = rarityInfo(stack.id);
      const baseAngle = (i / showCount) * TAU + (Math.random() - 0.5) * 0.42;
      const distSpeed = (isBoss ? 72 : 54) + Math.random() * (isBoss ? 86 : 58);
      const vz = (isBoss ? 220 : 175) + Math.random() * 110 + info.rank * 22;
      const token = {
        x: x,
        y: y,
        z: 14,
        vx: Math.cos(baseAngle) * distSpeed,
        vy: Math.sin(baseAngle) * distSpeed,
        vz: vz,
        bounces: 0,
        landed: false,
        rank: info.rank,
        color: info.color,
        name: info.name,
        count: stack.count || 1,
        t: 0,
        life: 5.5 + info.rank * 1.15 + (isBoss ? 1.5 : 0),
        seed: Math.random() * TAU,
      };
      if (burstItems.length >= MAX_BURST_ITEMS) burstItems.shift();
      burstItems.push(token);
    }
  }

  function onItemDrop(x, y, items, opts) {
    if (!items || !items.length) return;
    let bestRank = 0;
    for (let i = 0; i < items.length; i++) {
      const r = rarityInfo(items[i].id).rank;
      if (r > bestRank) bestRank = r;
    }
    const o = opts || {};
    if (o.boss || o.chest || bestRank >= 2) {
      triggerLootExplosion(x, y, items, o);
    } else {
      lootDrop(bestRank, 0);
    }
  }

  // =========================================================================
  // 5. UPDATE & PROJECTION + 2D OVERLAY RENDERER
  // =========================================================================
  function projectWorld(wx, wy, wz, camera, W, H) {
    const S3 = RS.Scene3D;
    if (S3 && S3.ready && typeof S3.project === 'function') {
      const p = S3.project(wx, wy, wz || 0);
      if (p && p.ok) return { ok: true, x: p.x, y: p.y };
      return { ok: false, x: 0, y: 0 };
    }
    const zoom = (camera && camera.zoom) || 1;
    const cx = camera ? (camera.x + (camera.shakeX || 0)) : 0;
    const cy = camera ? (camera.y + (camera.shakeY || 0)) : 0;
    return {
      ok: true,
      x: W / 2 + (wx - cx) * zoom,
      y: H / 2 + (wy - cy) * zoom - (wz || 0) * zoom * 0.72,
    };
  }

  function update(dt, ctx) {
    if (!dt || dt <= 0) return;

    // Streak decay
    if (streak.count > 0) {
      streak.timer -= dt;
      if (streak.timer <= 0) settleStreak(ctx);
    }
    if (streak.pop > 0) streak.pop = Math.max(0, streak.pop - dt * 3.8);
    if (streak.pulse > 0) streak.pulse = Math.max(0, streak.pulse - dt * 1.6);

    if (streak.payout) {
      streak.payout.t += dt;
      if (streak.payout.t >= streak.payout.dur) streak.payout = null;
    }

    if (osrsMsg) {
      osrsMsg.t += dt;
      if (osrsMsg.t >= osrsMsg.dur) osrsMsg = null;
    }

    // Update shockwave rings
    for (let i = shockRings.length - 1; i >= 0; i--) {
      const s = shockRings[i];
      s.t += dt;
      if (s.t >= s.dur) shockRings.splice(i, 1);
    }

    // Update bouncing loot explosion items
    for (let i = burstItems.length - 1; i >= 0; i--) {
      const it = burstItems[i];
      it.t += dt;
      if (it.t >= it.life) {
        burstItems.splice(i, 1);
        continue;
      }
      if (!it.landed) {
        it.vz -= 560 * dt;
        it.x += it.vx * dt;
        it.y += it.vy * dt;
        it.z += it.vz * dt;
        if (it.z <= 0) {
          it.z = 0;
          if (it.bounces < 2 && Math.abs(it.vz) > 70) {
            it.bounces += 1;
            it.vz = -it.vz * 0.42;
            it.vx *= 0.52;
            it.vy *= 0.52;
            if (RS.Render && RS.Render.spawnSparks) {
              RS.Render.spawnSparks(it.x, it.y, it.rank >= 2 ? 4 : 2, it.color);
            }
          } else {
            it.landed = true;
            it.vx = 0;
            it.vy = 0;
            it.vz = 0;
          }
        }
      }
    }
  }

  function hexAlpha(hex, a) {
    const h = String(hex || '#ffffff').replace('#', '');
    if (h.length !== 6) return 'rgba(255,255,255,' + a + ')';
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a.toFixed(3) + ')';
  }

  function drawWorldFx(ctx, W, H, camera, time) {
    // 1. Expanding loot shockwave rings
    for (let i = 0; i < shockRings.length; i++) {
      const s = shockRings[i];
      if (s.t < 0) continue;
      const p = Math.min(1, s.t / s.dur);
      const ease = 1 - Math.pow(1 - p, 3);
      const rad = s.r + (s.maxR - s.r) * ease;
      const sp = projectWorld(s.x, s.y, 4, camera, W, H);
      if (!sp.ok) continue;
      const zoom = (camera && camera.zoom) || 1;
      const rx = rad * zoom * 0.85;
      const ry = rx * 0.52;
      ctx.save();
      ctx.strokeStyle = hexAlpha(s.color, (1 - p) * 0.85);
      ctx.lineWidth = Math.max(1.5, (1 - p) * 5.5);
      ctx.beginPath();
      ctx.ellipse(sp.x, sp.y, rx, ry, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Scattering loot items & Diablo vertical rarity beams
    for (let i = 0; i < burstItems.length; i++) {
      const it = burstItems[i];
      const fadeOut = it.t > it.life - 1.1 ? Math.max(0, (it.life - it.t) / 1.1) : 1;
      const sp = projectWorld(it.x, it.y, it.z + 6, camera, W, H);
      if (!sp.ok || sp.x < -80 || sp.x > W + 80 || sp.y < -180 || sp.y > H + 80) continue;
      const gp = projectWorld(it.x, it.y, 2, camera, W, H);
      const pulse = 0.5 + 0.5 * Math.sin((time || 0) * 5.0 + it.seed);

      ctx.save();
      ctx.globalAlpha = fadeOut;

      // Ground shadow & rarity halo
      if (gp.ok) {
        const shScale = Math.max(0.45, 1 - it.z / 260);
        ctx.fillStyle = 'rgba(0,0,0,0.42)';
        ctx.beginPath();
        ctx.ellipse(gp.x, gp.y, 9 * shScale, 4.5 * shScale, 0, 0, TAU);
        ctx.fill();

        if (it.rank >= 1) {
          const haloR = (10 + it.rank * 4 + pulse * 3) * shScale;
          const hg = ctx.createRadialGradient(gp.x, gp.y, 1, gp.x, gp.y, haloR);
          hg.addColorStop(0, hexAlpha(it.color, 0.55));
          hg.addColorStop(1, hexAlpha(it.color, 0));
          ctx.fillStyle = hg;
          ctx.beginPath();
          ctx.ellipse(gp.x, gp.y, haloR, haloR * 0.52, 0, 0, TAU);
          ctx.fill();
        }
      }

      // Vertical Diablo-style rarity light beam (Uncommon+ subtle, Rare/Epic/Legendary tall & radiant)
      if (it.rank >= 1 && (it.landed || it.t > 0.25)) {
        const beamH = it.rank >= 4 ? 190 : (it.rank === 3 ? 145 : (it.rank === 2 ? 105 : 54));
        const beamW = it.rank >= 4 ? 18 : (it.rank === 3 ? 13 : (it.rank === 2 ? 9 : 5));
        const bx = gp.ok ? gp.x : sp.x;
        const by = gp.ok ? gp.y : sp.y;
        const grad = ctx.createLinearGradient(bx, by, bx, by - beamH);
        grad.addColorStop(0, hexAlpha(it.color, (0.48 + 0.16 * pulse) * (it.rank >= 3 ? 1.15 : 0.9)));
        grad.addColorStop(0.55, hexAlpha(it.color, 0.22 + 0.08 * pulse));
        grad.addColorStop(1, hexAlpha(it.color, 0));
        ctx.fillStyle = grad;
        ctx.fillRect(bx - beamW * 0.5, by - beamH, beamW, beamH);

        // Bright inner core beam for Rare / Epic / Legendary
        if (it.rank >= 2) {
          const coreW = Math.max(2, beamW * 0.26);
          const cg = ctx.createLinearGradient(bx, by, bx, by - beamH * 0.85);
          cg.addColorStop(0, 'rgba(255,255,255,0.85)');
          cg.addColorStop(0.45, hexAlpha(it.color, 0.55));
          cg.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = cg;
          ctx.fillRect(bx - coreW * 0.5, by - beamH * 0.85, coreW, beamH * 0.85);
        }
      }

      // Glowing item gem/orb token
      const orbR = 4.2 + it.rank * 0.85;
      ctx.fillStyle = it.color;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, orbR, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(sp.x - orbR * 0.28, sp.y - orbR * 0.28, orbR * 0.36, 0, TAU);
      ctx.fill();

      // Floating rarity item label pill once landed for Rare / Epic / Legendary
      // When OSRS ground labels are on, the persistent lootvis labels already
      // name each drop; skip these burst pills so labels never double-draw.
      const groundLabelsOn = !!(RS.LootVis && RS.LootVis.getFlag && RS.LootVis.getFlag('groundLabels'));
      if (!groundLabelsOn && it.landed && it.rank >= 2 && it.t < it.life - 0.6) {
        const label = it.count > 1 ? (it.name + ' x' + it.count) : it.name;
        ctx.font = '700 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
        const tw = ctx.measureText(label).width;
        const pw = tw + 12;
        const ph = 18;
        const lx = sp.x - pw * 0.5;
        const ly = sp.y - 24 - (it.rank >= 4 ? 8 : 0);
        ctx.fillStyle = 'rgba(10,12,18,0.84)';
        ctx.strokeStyle = hexAlpha(it.color, 0.9);
        ctx.lineWidth = it.rank >= 4 ? 1.6 : 1.1;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(lx, ly, pw, ph, 4);
        else ctx.rect(lx, ly, pw, ph);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = it.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, sp.x, ly + ph * 0.52);
      }

      ctx.restore();
    }
  }

  function drawHud(ctx, W, H, time) {
    const compact = W < 900 || H < 460;

    // 1. Subtle screen-edge combo heat pulse on chained kills
    if (streak.pulse > 0.01 && streak.count >= 3) {
      const info = tierForStreak(streak.count);
      const col = info.tier ? info.tier.color : '#ff9c47';
      ctx.save();
      const grad = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.34, W * 0.5, H * 0.5, Math.max(W, H) * 0.66);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, hexAlpha(col, streak.pulse * 0.22));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // 2. Diablo-style Kill Streak Counter (right side, compact on iPhone landscape)
    if (streak.count >= 2) {
      const info = tierForStreak(streak.count);
      const col = info.tier ? info.tier.color : '#ffe08a';
      const tierLabel = info.tier ? info.tier.name : 'KILL STREAK';
      const frac = Math.max(0, Math.min(1, streak.timer / streak.maxWindow));
      const scale = 1 + streak.pop * 0.18;

      // Compact streak card docked top-right.
      const boxW = 98;
      const boxH = 34;
      const x = W - boxW - (compact ? 12 : 18);
      const y = 46;

      ctx.save();
      ctx.translate(x + boxW * 0.5, y + boxH * 0.5);
      ctx.scale(scale, scale);
      ctx.translate(-boxW * 0.5, -boxH * 0.5);

      ctx.fillStyle = 'rgba(14,10,16,0.82)';
      ctx.strokeStyle = hexAlpha(col, 0.85);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(0, 0, boxW, boxH, 8);
      else ctx.rect(0, 0, boxW, boxH);
      ctx.fill();
      ctx.stroke();

      // Count + Tier Name
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = col;
      ctx.font = '900 15px ui-sans-serif, system-ui, -apple-system, sans-serif';
      const cntTxt = streak.count + 'x';
      ctx.fillText(cntTxt, 8, 13);
      const cntW = ctx.measureText(cntTxt).width;

      ctx.fillStyle = '#fff5dc';
      ctx.font = '800 8.5px ui-sans-serif, system-ui, -apple-system, sans-serif';
      ctx.fillText(tierLabel, 8 + cntW + 5, 13.5, boxW - 8 - cntW - 12);

      // Decay timer bar
      const barX = 8, barY = boxH - 8, barW = boxW - 16, barH = 4;
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(barX, barY, barW, barH);
      ctx.fillStyle = col;
      ctx.fillRect(barX, barY, barW * frac, barH);

      ctx.restore();
    }

    // 3. Massacre Bonus Payout Banner
    if (streak.payout) {
      const p = streak.payout;
      const alpha = p.t < 0.25 ? (p.t / 0.25) : (p.t > p.dur - 0.5 ? Math.max(0, (p.dur - p.t) / 0.5) : 1);
      const bw = compact ? Math.min(280, W - 40) : 340;
      const bh = compact ? 46 : 54;
      const bx = (W - bw) * 0.5;
      const by = compact ? 58 : 82;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(18,12,16,0.88)';
      ctx.strokeStyle = hexAlpha(p.color, 0.92);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 9);
      else ctx.rect(bx, by, bw, bh);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = p.color;
      ctx.font = (compact ? '900 13px' : '900 15px') + ' ui-sans-serif, system-ui, -apple-system, sans-serif';
      ctx.fillText(p.tierName + ' BONUS — ' + p.count + ' KILLS!', W * 0.5, by + (compact ? 16 : 19));

      ctx.fillStyle = '#ffe9b8';
      ctx.font = (compact ? '700 11px' : '700 12px') + ' ui-monospace, "SF Mono", Menlo, monospace';
      ctx.fillText('+' + p.xp + ' XP   ·   +' + p.gold + ' GP', W * 0.5, by + (compact ? 33 : 38));
      ctx.restore();
    }

    // 4. OSRS-Style Level-Up Message Box: concise 2-line compact layout
    //    ("MAGIC LEVEL 15!" + "Unlocked: Fire Wave") inside an opaque,
    //    gold-bordered box that always fits 844x390 landscape.
    // The DOM #levelup-banner already shows this same sentence; drawing the
    // canvas box as well duplicated it across the spell bar. Only fall back to
    // the canvas box when the DOM banner is absent.
    const domLevelBanner = typeof document !== 'undefined' ? document.getElementById('levelup-banner') : null;
    if (osrsMsg && !domLevelBanner) {
      const m = osrsMsg;
      const alpha = m.t < 0.2 ? (m.t / 0.2) : (m.t > m.dur - 0.55 ? Math.max(0, (m.dur - m.t) / 0.55) : 1);
      const line1 = m.compactTitle || m.title;
      const line2 = m.unlock || '';
      const f1 = (compact ? '900 13px' : '900 15px') + ' Georgia, "Times New Roman", serif';
      const f2 = (compact ? '700 11px' : '700 12px') + ' ui-sans-serif, system-ui, -apple-system, sans-serif';
      ctx.save();
      ctx.font = f1;
      const w1 = ctx.measureText(line1).width;
      ctx.font = f2;
      const w2 = line2 ? ctx.measureText(line2).width : 0;
      const maxBw = Math.min(compact ? 320 : 420, W - 36);
      const bw = Math.min(maxBw, Math.max(150, Math.max(w1, w2) + 28));
      const bh = line2 ? (compact ? 42 : 48) : (compact ? 28 : 32);
      const bx = (W - bw) * 0.5;
      const by = H - 78 - (bh - 42 > 0 ? bh - 42 : 0);

      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(18, 13, 9, 0.96)';
      ctx.strokeStyle = '#e2b64f';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 7);
      else ctx.rect(bx, by, bw, bh);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = hexAlpha(m.color, 0.55);
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx + 2.5, by + 2.5, bw - 5, bh - 5, 5);
      else ctx.rect(bx + 2.5, by + 2.5, bw - 5, bh - 5);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffe184';
      ctx.font = f1;
      ctx.fillText(line1, W * 0.5, by + (line2 ? (compact ? 14 : 16) : bh * 0.5), bw - 18);
      if (line2) {
        ctx.fillStyle = m.color;
        ctx.font = f2;
        ctx.fillText(line2, W * 0.5, by + (compact ? 30 : 34), bw - 18);
      }
      ctx.restore();
    }
  }

  function draw(ctx, W, H, camera, time, hudVisible) {
    if (!ctx) return;
    drawWorldFx(ctx, W, H, camera, time);
    if (hudVisible !== false) drawHud(ctx, W, H, time);
  }

  function reset() {
    streak.count = 0;
    streak.timer = 0;
    streak.tierIdx = -1;
    streak.pop = 0;
    streak.pulse = 0;
    streak.payout = null;
    burstItems.length = 0;
    shockRings.length = 0;
    osrsMsg = null;
  }

  RS.Juice = {
    reset: reset,
    update: update,
    draw: draw,
    drawWorldFx: drawWorldFx,
    drawHud: drawHud,
    onKill: onKill,
    onLevelUp: onLevelUp,
    onMiss: miss,
    onHit: osrsHit,
    onSpellCast: spellCast,
    onItemDrop: onItemDrop,
    triggerLootExplosion: triggerLootExplosion,
    formatOsrsLevelMessage: formatOsrsLevelMessage,
    getStreak: function () { return streak.count; },
    getBestStreak: function () { return streak.best; },
    SKILL_JINGLES: SKILL_JINGLES,
  };
})();
