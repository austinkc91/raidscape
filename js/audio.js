// Raidscape — synthesized WebAudio. No external audio files.
// Dark-fantasy magic sound design: arcane spells, bowstrings, blade sweeps,
// dungeon ambience and bell-like UI chimes.
(function () {
  const RS = window.RS = window.RS || {};

  let ac = null;
  let master = null;
  let limiter = null;
  let noiseBuf = null;
  let ambient = null;
  let ambientWanted = false;

  // Master volume + mute. Defaults mirror RS.Save's settings block.
  let volume = 0.7;
  let muted = false;

  // Headless / automated browsers usually have no audio output device; creating
  // an AudioContext there makes Chrome log renderer errors. Stay silent instead.
  const canAudio = (function () {
    try {
      if (navigator.webdriver) return false;
      if (/HeadlessChrome/i.test(navigator.userAgent || '')) return false;
      return true;
    } catch (e) { return false; }
  })();

  function targetGain() {
    return muted ? 0 : Math.max(0, Math.min(1, volume)) * 0.86;
  }

  function applyMaster(immediate) {
    if (!master || !ac) return;
    const g = targetGain();
    try {
      const t = ac.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      if (immediate) master.gain.setValueAtTime(g, t + 0.001);
      else master.gain.linearRampToValueAtTime(g, t + 0.12);
    } catch (e) {}
  }

  // Hidden-tab guard: while the player cannot see (or hear) the game we must
  // not wake, create or feed the audio graph. The visibility handler below
  // owns suspend/resume; SFX entry points drop silently instead.
  function isHidden() {
    try { return document.hidden === true; } catch (e) { return false; }
  }

  // resume()/suspend() are promise APIs; backgrounded-tab and iOS gesture
  // restrictions can reject them. Never let that surface as an unhandled
  // rejection from fire-and-forget gameplay calls.
  function tryResume(c) {
    if (!c) return;
    try { const p = c.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
  }
  function trySuspend(c) {
    if (!c) return;
    try { const p = c.suspend(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
  }

  function ensure() {
    if (!canAudio) return null;
    if (isHidden()) return ac || null; // no resume, no creation while hidden
    if (ac) {
      if (ac.state === 'suspended') tryResume(ac);
      return ac;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ac = new AC();
      master = ac.createGain();
      master.gain.value = targetGain();
      // Soft safety limiter between the master bus and the speakers so that
      // stacked voices (big explosions + fanfares + the ambient bed) compress
      // smoothly instead of hard-clipping the output.
      try {
        limiter = ac.createDynamicsCompressor();
        limiter.threshold.value = -8;
        limiter.knee.value = 8;
        limiter.ratio.value = 9;
        limiter.attack.value = 0.004;
        limiter.release.value = 0.16;
        master.connect(limiter);
        limiter.connect(ac.destination);
      } catch (e) {
        limiter = null;
        master.connect(ac.destination);
      }
    } catch (e) { ac = null; master = null; return null; }
    return ac;
  }

  function getNoise() {
    if (noiseBuf || !ac) return noiseBuf;
    const len = Math.floor(ac.sampleRate * 1.0);
    noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }

  function tone(freq, freq2, dur, type, vol, delay, pan) {
    if (muted) return; // silent: don't allocate nodes we can never hear
    if (isHidden()) return; // hidden tab: drop the voice, no nodes, no resume
    if (!ensure()) return;
    const t0 = ac.currentTime + (delay || 0);
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (freq2) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq2), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + Math.min(0.02, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    if (pan && ac.createStereoPanner) {
      const p = ac.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p); p.connect(master);
    } else {
      g.connect(master);
    }
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  function noise(dur, vol, freq, q, delay, sweepTo, type) {
    if (muted) return; // silent: don't allocate nodes we can never hear
    if (isHidden()) return; // hidden tab: drop the voice, no nodes, no resume
    if (!ensure()) return;
    const buf = getNoise();
    if (!buf) return;
    const t0 = ac.currentTime + (delay || 0);
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = ac.createBiquadFilter();
    f.type = type || 'bandpass';
    f.frequency.setValueAtTime(freq || 800, t0);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(40, sweepTo), t0 + dur);
    f.Q.value = q || 0.8;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + Math.min(0.03, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 0.05);
  }

  function rand(a, b) { return a + Math.random() * (b - a); }

  // ------------------------------------------------------------------ gates
  // Rapid repeat calls from different systems (loot bursts, zone-boundary
  // flicker, simultaneous world events) used to stack identical voices into a
  // loud, phasey machine-gun. Each gated sound remembers its schedule; close
  // repeats are either staggered into the next free slot (so a quick loot
  // flutter still reads as several pickups) or dropped outright (deny, long
  // fanfares). Returns the delay (seconds) for this call, or -1 to drop it.
  const gates = Object.create(null);

  function gate(key, minGap, maxBurst) {
    // Hidden requests are dropped by tone/noise anyway; reserving a slot here
    // would poison the gate and swallow the first cue after the tab returns.
    if (isHidden()) return -1;
    const now = ac ? ac.currentTime : 0;
    const g = gates[key];
    if (!g || now >= g.next) {
      gates[key] = { next: now + minGap, n: 0 };
      return 0;
    }
    if (maxBurst > 0 && g.n < maxBurst) {
      g.n++;
      const d = Math.max(0, g.next - now);
      g.next += minGap;
      return d;
    }
    return -1;
  }

  // ------------------------------------------------------------------ unlock
  // iOS only allows AudioContext creation/resume inside a user gesture. Called
  // from the global first-gesture listeners wired in main.js.
  function unlock() {
    if (isHidden()) return; // a gesture from a hidden page must not wake audio
    const c = ensure();
    if (c && c.state === 'suspended') tryResume(c);
  }

  // ---------------------------------------------------------------- background
  // Tab hidden: fade the master out and suspend the context so already
  // scheduled voices can't pile up (or drain battery) while the player is
  // away. Waking the tab resumes and restores the volume/mute-derived gain.
  let hiddenTimer = null;
  let resumeTimer = null;
  let resumeAttempts = 0;

  // suspend()/resume() settle asynchronously and iOS flips state late via
  // statechange: a suspend can land right after we became visible, or our
  // resume can be ignored. Re-check a bounded few times instead of leaving
  // the tab audible-dead — and never retry forever.
  function tryResumeWhenVisible() {
    if (resumeTimer) { clearTimeout(resumeTimer); resumeTimer = null; }
    resumeAttempts = 0;
    const attempt = function () {
      resumeTimer = null;
      if (isHidden() || !ac) return;
      if (ac.state === 'suspended') {
        tryResume(ac);
        if (resumeAttempts < 3) {
          resumeAttempts++;
          resumeTimer = setTimeout(attempt, 400);
        }
      } else if (resumeAttempts < 1) {
        // Still 'running', but a suspend() may be in flight; re-check once.
        resumeAttempts = 1;
        resumeTimer = setTimeout(attempt, 400);
      }
    };
    attempt();
  }

  function onVisibility() {
    if (!ac || !master) return;
    if (isHidden()) {
      if (hiddenTimer) clearTimeout(hiddenTimer);
      if (resumeTimer) { clearTimeout(resumeTimer); resumeTimer = null; }
      resumeAttempts = 0;
      try {
        const t = ac.currentTime;
        master.gain.cancelScheduledValues(t);
        master.gain.setValueAtTime(master.gain.value, t);
        master.gain.linearRampToValueAtTime(0, t + 0.15);
      } catch (e) {}
      hiddenTimer = setTimeout(function () {
        hiddenTimer = null;
        if (isHidden() && ac && ac.state === 'running') trySuspend(ac);
      }, 220);
    } else {
      if (hiddenTimer) { clearTimeout(hiddenTimer); hiddenTimer = null; }
      tryResumeWhenVisible();
      applyMaster(false);
      // Ambient bed that was wanted but never built (tab opened hidden, or
      // ambientStart fired while hidden) starts now that it can be heard.
      if (ambientWanted && !ambient) ambientStart();
    }
  }
  document.addEventListener('visibilitychange', onVisibility);

  function applySettings() {
    const s = RS.Save && RS.Save.data && RS.Save.data.settings;
    if (s && typeof s === 'object') {
      muted = s.muted === true;
      volume = (typeof s.volume === 'number' && isFinite(s.volume)) ? Math.max(0, Math.min(1, s.volume)) : 0.7;
    }
    if (!ensure()) return;
    applyMaster(true);
    if (ambientWanted && ambient) ambientStart();
  }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1, Number(v) || 0));
    if (RS.Save && RS.Save.data && RS.Save.data.settings) {
      RS.Save.data.settings.volume = volume;
      RS.Save.save();
    }
    ensure();
    applyMaster(false);
  }

  function setMuted(m) {
    muted = !!m;
    if (RS.Save && RS.Save.data && RS.Save.data.settings) {
      RS.Save.data.settings.muted = muted;
      RS.Save.save();
    }
    ensure();
    applyMaster(false);
  }

  function isMuted() { return muted; }
  function getVolume() { return volume; }

  // --------------------------------------------------------------------- UI
  function click() {
    // Soft bell-like tap
    tone(620, 520, 0.05, 'triangle', 0.05);
    noise(0.02, 0.02, 2600, 1.8);
  }

  function deploy() {
    // Dark portal swell with a shimmering arcane chord
    tone(140, 48, 0.46, 'triangle', 0.3);
    noise(0.38, 0.11, 420, 0.9, 0, 160, 'lowpass');
    tone(294, 294, 0.2, 'sine', 0.045, 0.06);
    tone(392, 392, 0.22, 'sine', 0.04, 0.12);
    tone(587.33, 587.33, 0.26, 'sine', 0.035, 0.18);
    noise(0.2, 0.04, 1800, 1.6, 0.1, 4200);
  }

  function step(sprint) {
    const sp = sprint ? 1 : 0;
    noise(0.07 + sp * 0.02, 0.052 + sp * 0.03, 560 + Math.random() * 220 + sp * 120, 1.15, 0, 340);
    tone(92 + Math.random() * 20, 54, 0.05, 'triangle', 0.028 + sp * 0.012);
  }

  function extractTick(frac) {
    if (muted) return;
    if (!ensure()) return;
    const d = gate('extractTick', 0.12, 0);
    if (d < 0) return;
    const f = 1 + (frac || 0) * 0.34;
    // Tiny per-beat detune so a long countdown never sounds machine-identical.
    const det = rand(0.994, 1.006);
    tone(660 * f * det, 660 * f * det, 0.07, 'triangle', 0.055, d);
    tone(990 * f * det, 990 * f * det, 0.06, 'sine', 0.04, d + 0.01);
    noise(0.04, 0.015, 1800, 2.0, d, 2600);
  }

  function extractStart() {
    if (muted) return;
    if (!ensure()) return;
    // Zone-boundary flicker used to re-trigger the riser every frame; one
    // channel-open per crossing is enough.
    const d = gate('extractStart', 0.4, 0);
    if (d < 0) return;
    tone(280, 840, 0.28, 'triangle', 0.07, d);
    tone(560, 1680, 0.32, 'sine', 0.035, d + 0.03);
    noise(0.24, 0.04, 800, 1.4, d, 3000);
    tone(880, 880, 0.2, 'sine', 0.055, d + 0.18);
    tone(1320, 1320, 0.26, 'sine', 0.035, d + 0.22);
  }

  function extracted() {
    if (muted) return;
    if (!ensure()) return;
    const d = gate('extracted', 0.5, 0);
    if (d < 0) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach(function (f, i) {
      tone(f, f, i === 3 ? 0.6 : 0.18, 'triangle', 0.16, d + i * 0.1);
      tone(f * 2, f * 2, i === 3 ? 0.5 : 0.12, 'sine', 0.05, d + i * 0.1);
    });
    tone(261.63, 261.63, 0.6, 'sine', 0.05, d + 0.05);
    noise(0.5, 0.05, 2400, 0.6, d + 0.28, 5200);
  }

  function portalOpen() {
    // Rising emerald swell: a sealed ward unlocking late in the raid. Several
    // systems (zone opens, supply drops, shrines) can fire it within the same
    // second; the fanfare is long, so close repeats are collapsed to one.
    if (muted) return;
    if (!ensure()) return;
    const d = gate('portalOpen', 0.9, 0);
    if (d < 0) return;
    tone(180, 760, 0.55, 'triangle', 0.1, d);
    tone(240, 980, 0.6, 'sine', 0.06, d + 0.04);
    tone(760, 1520, 0.42, 'sine', 0.05, d + 0.14);
    noise(0.45, 0.05, 600, 1.5, d + 0.02, 2600);
    tone(1046.5, 1046.5, 0.5, 'sine', 0.05, d + 0.3);
    tone(1318.5, 1318.5, 0.55, 'triangle', 0.035, d + 0.36);
    tone(1568, 1568, 0.6, 'sine', 0.03, d + 0.42);
  }

  function mia() {
    // Dark descending lament
    tone(220, 68, 1.0, 'triangle', 0.14);
    tone(110, 42, 1.2, 'sine', 0.2, 0.05);
    noise(0.9, 0.08, 240, 0.7, 0, 70, 'lowpass');
    tone(392, 196, 0.5, 'triangle', 0.04, 0.12);
  }

  function kia() {
    tone(180, 46, 1.3, 'triangle', 0.16);
    tone(90, 34, 1.5, 'sine', 0.24, 0.04);
    noise(1.0, 0.14, 380, 0.6, 0, 60, 'lowpass');
    tone(330, 110, 0.6, 'triangle', 0.05, 0.2);
    tone(262, 98, 0.8, 'sine', 0.07, 0.5);
  }

  // ------------------------------------------------------------ spell sounds
  // Every spell, bow and blade gets its own synthesized signature. The item
  // definition is passed in (def.spell and def.kind) so newly crafted spells
  // inherit a fitting sound without hard-coded lookups at the call site.
  function shoot(def) {
    if (!ensure()) return;
    const spell = (def && def.spell) ? String(def.spell) : '';
    const kind = (def && def.kind) ? String(def.kind) : '';

    if (spell === 'firebolt' || spell === 'cinderburst') {
      // Crackling fire: warm whoosh, ember crackles and a burning core.
      const big = spell === 'cinderburst';
      tone(big ? 190 : 240, 70, big ? 0.22 : 0.16, 'sawtooth', (big ? 0.12 : 0.09));
      noise(big ? 0.26 : 0.16, (big ? 0.2 : 0.14), 1500, 1.1, 0, 320);
      tone(big ? 520 : 380, 160, 0.08, 'sawtooth', 0.05, 0.01);
      const crackles = big ? 6 : 4;
      for (let i = 0; i < crackles; i++) {
        tone(rand(900, 1900), rand(500, 1100), 0.025, 'triangle', 0.05, rand(0.02, 0.14));
        noise(0.03, 0.04, rand(2200, 3600), 2.8, rand(0.01, 0.14), 900);
      }
      noise(big ? 0.3 : 0.18, 0.07, 300, 1.3, 0.04, 140, 'lowpass');
    } else if (spell === 'frostshard' || spell === 'frostbolt') {
      // Shimmering frost: glassy crystalline overtones with a cold gust.
      const shard = spell === 'frostshard';
      tone(shard ? 2100 : 1500, shard ? 1300 : 1150, shard ? 0.09 : 0.18, 'triangle', 0.07);
      tone(shard ? 1400 : 900, 700, 0.1, 'sine', 0.06);
      noise(shard ? 0.12 : 0.2, 0.09, 3400, 2.6, 0, 1200);
      tone(2600, 3100, 0.16, 'sine', 0.035, 0.02);
      tone(3300, 2900, 0.12, 'sine', 0.025, 0.06);
      if (shard) tone(3800, 4200, 0.06, 'sine', 0.03, 0.01);
      noise(0.22, 0.06, 420, 1.4, 0, 180, 'lowpass');
    } else if (spell === 'arcanemissile') {
      // Resonant arcane hum: a pulsing harmonic bloom around a deep core.
      tone(196, 262, 0.3, 'sine', 0.11);
      tone(392, 523, 0.26, 'triangle', 0.06, 0.01);
      tone(784, 880, 0.12, 'sine', 0.04, 0.03);
      noise(0.18, 0.05, 700, 1.8, 0, 1400);
      tone(160, 300, 0.06, 'sawtooth', 0.03, 0.01);
    } else if (spell === 'chainlightning' || spell === 'thunderbolt' || spell === 'tempestbolt') {
      // Crackling lightning: electric arcs with a thunderous low rumble.
      const tempest = spell === 'tempestbolt';
      const chain = spell === 'chainlightning';
      noise(tempest ? 0.28 : 0.16, 0.16, 2600, 2.6, 0, 700);
      tone(1800, 300, 0.09, 'sawtooth', 0.08);
      tone(220, 60, 0.14, 'sine', 0.1, 0);
      if (chain) {
        tone(2400, 900, 0.05, 'square', 0.06, 0.03);
        noise(0.07, 0.12, 3100, 3.0, 0.06, 1400);
        tone(1500, 600, 0.06, 'sawtooth', 0.06, 0.1);
      }
      if (tempest) {
        noise(0.34, 0.13, 420, 1.0, 0.02, 2400);
        tone(90, 34, 0.32, 'triangle', 0.12, 0.02);
        tone(3200, 1100, 0.12, 'square', 0.04, 0.08);
      }
    } else if (spell === 'arrow' || spell === 'moonarrow' || spell === 'stormarrow') {
      // Bowstring twang: a quick string snap with a woody lower thrum.
      const moon = spell === 'moonarrow';
      const storm = spell === 'stormarrow';
      tone(moon ? 520 : 460, moon ? 220 : 150, 0.12, 'triangle', 0.12);
      tone(720, 300, 0.07, 'sine', 0.06, 0.005);
      noise(0.05, 0.09, 1500, 1.3, 0, 500);
      tone(120, 70, 0.07, 'triangle', 0.06, 0.01);
      if (moon) {
        tone(1568, 1568, 0.2, 'sine', 0.035, 0.06);
        tone(2093, 2093, 0.22, 'sine', 0.025, 0.1);
      }
      if (storm) {
        noise(0.24, 0.09, 900, 1.4, 0.03, 2600);
        tone(1400, 2400, 0.12, 'sine', 0.03, 0.04);
      }
    } else if (kind === 'melee') {
      // Blade sweep: a cutting whoosh through the air with a faint steel glint.
      noise(0.16, 0.16, 550, 1.2, 0, 2500);
      noise(0.1, 0.08, 2200, 1.8, 0.02, 700);
      tone(420, 150, 0.12, 'triangle', 0.06, 0.01);
      tone(1800, 900, 0.04, 'sine', 0.03, 0.03);
    } else if (kind === 'ranged') {
      // Generic bowstring twang
      tone(460, 150, 0.12, 'triangle', 0.11);
      tone(720, 300, 0.07, 'sine', 0.055, 0.005);
      noise(0.05, 0.08, 1500, 1.3, 0, 500);
      tone(120, 70, 0.07, 'triangle', 0.055, 0.01);
    } else {
      // Generic arcane pulse
      tone(260, 420, 0.18, 'sine', 0.09);
      tone(520, 840, 0.14, 'triangle', 0.05, 0.01);
      noise(0.12, 0.06, 1100, 1.5, 0, 2400);
      tone(160, 90, 0.08, 'sawtooth', 0.04, 0.01);
    }
  }

  function enemyShoot(far, kind) {
    const v = far ? 0.5 : 1;
    if (kind === 'skeleton') {
      // Bone-rattle twang: dry rattling clicks leading into a brittle string snap.
      noise(0.03, 0.08 * v, 2900, 2.2, 0.01);
      noise(0.04, 0.1 * v, 2400, 2.0, 0.05, 1600);
      noise(0.04, 0.07 * v, 3200, 2.4, 0.09);
      tone(520, 250, 0.1, 'triangle', 0.07 * v, 0.03);
      tone(880, 420, 0.05, 'sawtooth', 0.04 * v, 0.05);
      noise(0.03, 0.06 * v, 1400, 1.2, 0.02, 700);
    } else if (kind === 'wraith') {
      // Whispering spectral pulse: cold breathy sweep with a hollow tone.
      noise(0.38, 0.11 * v, 1800, 2.4, 0, 500);
      tone(640, 340, 0.3, 'sine', 0.06 * v);
      tone(980, 520, 0.2, 'triangle', 0.03 * v, 0.04);
      noise(0.22, 0.05 * v, 2600, 4.0, 0.08, 1200);
    } else if (kind === 'cultist') {
      // Dark chant pulse: low throbbing incantation with a dissonant overtone.
      tone(140, 168, 0.32, 'sawtooth', 0.08 * v);
      tone(214, 202, 0.28, 'triangle', 0.05 * v, 0.02);
      tone(420, 380, 0.14, 'sine', 0.04 * v, 0.08);
      noise(0.2, 0.05 * v, 480, 2.0, 0, 240, 'lowpass');
      tone(82, 70, 0.3, 'sine', 0.07 * v, 0.01);
    } else if (kind === 'golem') {
      // Deep stone rumble cast: grinding bass with gravelly scrape.
      noise(0.32, 0.16 * v, 180, 0.9, 0, 80, 'lowpass');
      tone(72, 38, 0.34, 'sine', 0.16 * v);
      tone(128, 56, 0.24, 'triangle', 0.08 * v, 0.01);
      noise(0.18, 0.08 * v, 600, 1.1, 0.04, 220);
    } else if (kind === 'lich') {
      // Necrotic toll: a funeral bell of rot and cold decay.
      tone(164, 150, 0.7, 'sine', 0.11 * v);
      tone(328, 300, 0.5, 'sine', 0.05 * v, 0.01);
      tone(246, 230, 0.6, 'triangle', 0.06 * v, 0.02);
      tone(82, 62, 0.8, 'sawtooth', 0.06 * v, 0.02);
      noise(0.5, 0.07 * v, 520, 1.4, 0.03, 160, 'lowpass');
    } else if (kind === 'goblin_warlord') {
      // War-horn blast with a ragged goblin roar.
      tone(150, 92, 0.42, 'sawtooth', 0.12 * v);
      tone(300, 188, 0.32, 'sawtooth', 0.06 * v, 0.03);
      noise(0.38, 0.12 * v, 360, 1.3, 0, 160, 'lowpass');
      tone(110, 78, 0.5, 'triangle', 0.09 * v, 0.08);
    } else if (kind === 'elder_treant') {
      // Deep groaning bark and rustling leaves.
      tone(84, 60, 0.72, 'sine', 0.13 * v);
      tone(126, 98, 0.6, 'triangle', 0.07 * v, 0.05);
      noise(0.55, 0.08 * v, 620, 1.5, 0.04, 240, 'lowpass');
      noise(0.42, 0.04 * v, 2600, 2.4, 0.08, 900);
    } else if (kind === 'wolf_matriarch') {
      // Rising huntress howl with a throaty growl underneath.
      tone(240, 620, 0.46, 'sine', 0.1 * v);
      tone(360, 900, 0.4, 'triangle', 0.05 * v, 0.06);
      tone(120, 90, 0.55, 'sawtooth', 0.07 * v, 0.02);
      noise(0.42, 0.09 * v, 520, 1.2, 0, 200, 'lowpass');
    } else {
      // Generic hostile incantation
      noise(0.16, 0.1 * v, 900, 1.2, 0, 350);
      tone(180, 92, 0.16, 'sawtooth', 0.07 * v);
      tone(460, 300, 0.08, 'triangle', 0.04 * v, 0.02);
    }
  }

  function empty() {
    // Dry, hollow fizzle when a spell fails to form
    tone(1200, 760, 0.045, 'triangle', 0.045);
    noise(0.03, 0.05, 3000, 2.5);
  }

  function hit() {
    tone(1250, 700, 0.045, 'triangle', 0.085);
    noise(0.04, 0.07, 2800, 1.8);
  }

  function hitArmor() {
    tone(520, 340, 0.05, 'square', 0.06);
    noise(0.05, 0.08, 1700, 1.6);
    tone(1400, 900, 0.03, 'triangle', 0.04, 0.01);
  }

  function impact() {
    noise(0.035, 0.05, 3100, 2.6, 0, 1100);
    tone(980, 520, 0.03, 'triangle', 0.035);
  }

  function kill() {
    noise(0.28, 0.16, 520, 0.7, 0, 130, 'lowpass');
    tone(300, 90, 0.22, 'triangle', 0.12);
    tone(980, 1320, 0.1, 'sine', 0.045, 0.03);
    tone(1480, 1760, 0.14, 'sine', 0.025, 0.08);
  }

  function explosion(big) {
    // Fiery arcane burst with a crackling ember tail
    const d = big ? 0.7 : 0.36;
    noise(d, big ? 0.3 : 0.2, 360, 0.5, 0, 60, 'lowpass');
    tone(big ? 110 : 150, 32, d, 'sine', big ? 0.34 : 0.22);
    noise(d * 0.7, 0.1, 2400, 0.6, 0.02, 500);
    tone(1900, 640, 0.06, 'triangle', 0.04, 0.03);
  }

  function blast() {
    // Cataclysmic magical blast: deep rumble with a shimmering shockwave
    noise(0.5, 0.3, 280, 0.45, 0, 50, 'lowpass');
    tone(90, 28, 0.6, 'sine', 0.4);
    tone(220, 60, 0.2, 'sawtooth', 0.1);
    noise(0.35, 0.08, 2400, 1.2, 0.06, 5200);
  }

  function hurt() {
    noise(0.12, 0.18, 420, 0.8, 0, 160, 'lowpass');
    tone(160, 70, 0.14, 'sawtooth', 0.12);
    tone(320, 120, 0.08, 'triangle', 0.06, 0.02);
  }

  // Distinct enemy alert calls so the player can tell who spotted them.
  function alert(kind) {
    if (kind === 'skeleton') {
      // Rattling bones
      noise(0.06, 0.07, 2400, 2.2, 0.02, 1400);
      tone(640, 420, 0.07, 'triangle', 0.055, 0.04);
      noise(0.06, 0.06, 3000, 2.4, 0.1, 1700);
    } else if (kind === 'wraith') {
      // Cold whispering wail
      noise(0.36, 0.08, 1600, 3.0, 0, 500);
      tone(720, 460, 0.3, 'sine', 0.05, 0.02);
      tone(360, 240, 0.32, 'triangle', 0.045, 0.06);
    } else if (kind === 'cultist') {
      // Low chant call
      tone(196, 164, 0.28, 'sawtooth', 0.07);
      tone(294, 262, 0.24, 'triangle', 0.05, 0.03);
      noise(0.2, 0.04, 420, 1.6, 0, 180, 'lowpass');
    } else if (kind === 'golem') {
      // Rolling stone rumble
      noise(0.36, 0.11, 220, 0.8, 0, 90, 'lowpass');
      tone(96, 58, 0.34, 'triangle', 0.1);
      tone(150, 90, 0.24, 'sawtooth', 0.05, 0.05);
    } else if (kind === 'lich') {
      // Hollow funeral toll
      tone(220, 200, 0.5, 'sine', 0.06);
      tone(440, 400, 0.3, 'sine', 0.03, 0.02);
      tone(110, 86, 0.55, 'triangle', 0.055, 0.04);
    } else if (kind === 'goblin_warlord') {
      // War-horn blast with a ragged goblin roar.
      tone(150, 92, 0.42, 'sawtooth', 0.12);
      tone(300, 188, 0.32, 'sawtooth', 0.06, 0.03);
      noise(0.38, 0.12, 360, 1.3, 0, 160, 'lowpass');
      tone(110, 78, 0.5, 'triangle', 0.09, 0.08);
    } else if (kind === 'elder_treant') {
      // Deep groaning bark and rustling leaves.
      tone(84, 60, 0.72, 'sine', 0.13);
      tone(126, 98, 0.6, 'triangle', 0.07, 0.05);
      noise(0.55, 0.08, 620, 1.5, 0.04, 240, 'lowpass');
      noise(0.42, 0.04, 2600, 2.4, 0.08, 900);
    } else if (kind === 'wolf_matriarch') {
      // Rising huntress howl with a throaty growl underneath.
      tone(240, 620, 0.46, 'sine', 0.1);
      tone(360, 900, 0.4, 'triangle', 0.05, 0.06);
      tone(120, 90, 0.55, 'sawtooth', 0.07, 0.02);
      noise(0.42, 0.09, 520, 1.2, 0, 200, 'lowpass');
    } else if (kind === 'drone') {
      tone(880, 1180, 0.08, 'sine', 0.05);
      tone(1180, 1480, 0.06, 'triangle', 0.04, 0.08);
      tone(1760, 1760, 0.05, 'sine', 0.03, 0.14);
    } else if (kind === 'sentinel') {
      tone(128, 74, 0.34, 'sine', 0.09);
      tone(86, 60, 0.4, 'triangle', 0.09, 0.05);
      noise(0.32, 0.05, 240, 1.2, 0, 90, 'lowpass');
    } else if (kind === 'scavenger') {
      tone(430, 300, 0.09, 'triangle', 0.06);
      tone(300, 250, 0.11, 'sine', 0.05, 0.08);
      noise(0.1, 0.05, 760, 1.1, 0.01, 420);
    } else {
      tone(520, 720, 0.12, 'triangle', 0.05);
      tone(720, 720, 0.1, 'sine', 0.04, 0.12);
    }
  }

  function charge() {
    // Rising arcane resonance
    tone(110, 420, 1.1, 'sine', 0.07);
    tone(220, 840, 1.1, 'triangle', 0.035);
    noise(0.9, 0.03, 300, 1.5, 0, 1400);
    tone(660, 1320, 0.8, 'sine', 0.02, 0.2);
  }

  // ------------------------------------------------------------- abilities
  // Named special abilities with distinct signatures.
  function ability(id) {
    if (!ensure()) return;
    if (id === 'blink') {
      // Short arcane whoosh: displaced air and a flicker of light.
      noise(0.2, 0.15, 320, 1.5, 0, 2800);
      tone(1400, 420, 0.14, 'sine', 0.06);
      tone(520, 1600, 0.08, 'triangle', 0.05, 0.01);
      tone(2400, 3000, 0.06, 'sine', 0.03, 0.09);
    } else if (id === 'frost_nova') {
      // Icy burst: crystalline shatter expanding outward.
      noise(0.42, 0.18, 3600, 1.8, 0, 800);
      tone(180, 90, 0.3, 'sine', 0.12);
      tone(1800, 2400, 0.16, 'triangle', 0.06, 0.02);
      tone(2600, 2000, 0.22, 'sine', 0.04, 0.08);
      tone(3400, 3900, 0.1, 'sine', 0.03, 0.14);
      noise(0.2, 0.06, 900, 1.4, 0.04, 180, 'lowpass');
    } else if (id === 'meteor') {
      // Falling fire impact: descending whistle into a fiery crater blast.
      tone(900, 140, 0.35, 'sawtooth', 0.06, 0, -0.2);
      noise(0.34, 0.12, 1600, 1.2, 0, 300);
      noise(0.55, 0.28, 300, 0.5, 0.3, 70, 'lowpass');
      tone(130, 34, 0.5, 'sine', 0.24, 0.3);
      tone(240, 60, 0.2, 'sawtooth', 0.08, 0.31);
      noise(0.28, 0.1, 2400, 1.6, 0.36, 600);
      tone(1700, 700, 0.07, 'triangle', 0.04, 0.34);
    } else if (id === 'chain_lightning') {
      // Lightning surge: crackling arcs leaping outward.
      noise(0.2, 0.18, 2800, 2.8, 0, 800);
      tone(1900, 320, 0.12, 'sawtooth', 0.1);
      tone(240, 60, 0.16, 'sine', 0.12, 0.01);
      noise(0.06, 0.13, 3300, 3.0, 0.08, 1300);
      tone(1300, 480, 0.07, 'sawtooth', 0.07, 0.1);
      noise(0.06, 0.11, 2900, 3.0, 0.16, 1100);
      tone(900, 300, 0.08, 'sawtooth', 0.06, 0.19);
    } else {
      // Generic spell flourish
      noise(0.18, 0.1, 800, 1.4, 0, 2200);
      tone(300, 520, 0.14, 'sine', 0.07);
      tone(600, 900, 0.1, 'triangle', 0.04, 0.02);
    }
  }

  // Soft shimmering chime for restoring mana.
  function mana() {
    tone(784, 784, 0.22, 'sine', 0.05);
    tone(1174.66, 1174.66, 0.24, 'sine', 0.035, 0.05);
    tone(1567.98, 1567.98, 0.3, 'sine', 0.03, 0.1);
    tone(1975.53, 1975.53, 0.26, 'triangle', 0.018, 0.15);
    tone(392, 392, 0.4, 'sine', 0.03, 0);
    noise(0.3, 0.025, 4200, 1.8, 0.02, 6200);
  }

  // --- loot / inventory ---
  function uiOpen() {
    tone(440, 660, 0.08, 'triangle', 0.055);
    noise(0.05, 0.03, 2200, 1.6);
    tone(990, 990, 0.12, 'sine', 0.025, 0.05);
  }

  function uiClose() {
    tone(660, 440, 0.08, 'triangle', 0.045);
    tone(330, 330, 0.12, 'sine', 0.02, 0.04);
  }

  function searchStart() {
    tone(320, 440, 0.09, 'triangle', 0.045);
    noise(0.09, 0.05, 1100, 1.2);
  }

  function searchDone(quality) {
    tone(520, 520, 0.07, 'triangle', 0.09);
    tone(780, 780, 0.1, 'sine', 0.08, 0.07);
    tone(1040, 1040, 0.14, 'sine', 0.06, 0.15);
    noise(0.12, 0.06, 2600, 1.4, 0.02, 900);
    if (quality >= 2) {
      // Rare find sparkle: a bright ascending bell above the search chime.
      tone(1318.51, 1318.51, 0.14, 'sine', 0.055, 0.2);
      tone(1760, 1760, 0.16, 'sine', 0.045, 0.26);
      tone(2093, 2093, 0.22, 'sine', 0.035, 0.33);
    }
  }

  function pickup() {
    if (muted) return;
    if (!ensure()) return;
    // A quick loot burst staggers into tiny echoes instead of stacking
    // identical voices in the same millisecond.
    const d = gate('pickup', 0.05, 2);
    if (d < 0) return;
    tone(720, 980, 0.06, 'triangle', 0.075, d);
    noise(0.04, 0.045, 2800, 2.2, d + 0.01);
  }

  function drop() {
    tone(360, 220, 0.09, 'triangle', 0.06);
    noise(0.06, 0.05, 900, 1.2);
  }

  function equip() {
    noise(0.06, 0.08, 1900, 1.8, 0, 700);
    tone(300, 520, 0.07, 'triangle', 0.055, 0.02);
    tone(640, 640, 0.05, 'sine', 0.05, 0.08);
  }

  function deny() {
    if (muted) return;
    if (!ensure()) return;
    // Rapid invalid taps collapse into a single buzz instead of machine-gunning.
    const d = gate('deny', 0.16, 0);
    if (d < 0) return;
    tone(180, 140, 0.1, 'triangle', 0.06, d);
    tone(150, 120, 0.1, 'triangle', 0.05, d + 0.09);
  }

  // Iron key turning in a ward-lock: metallic click, then a bright released chime.
  function keyUnlock() {
    tone(1500, 920, 0.05, 'square', 0.04);
    noise(0.06, 0.055, 3100, 2.4, 0, 1300);
    tone(540, 810, 0.13, 'triangle', 0.075, 0.05);
    tone(1080, 1620, 0.16, 'sine', 0.06, 0.08);
    tone(1620, 1620, 0.24, 'sine', 0.045, 0.14);
  }

  // Smashed barrel or crate: hollow wooden thump, splinter crackle, falling shards.
  function breakObject() {
    noise(0.18, 0.2, 900, 1.1, 0, 260, 'lowpass');
    noise(0.12, 0.14, 2600, 2.0, 0.01, 700);
    tone(230, 72, 0.16, 'triangle', 0.14);
    tone(96, 48, 0.22, 'sine', 0.12, 0.02);
    noise(0.11, 0.09, 3400, 3.0, 0.07, 1500);
  }

  // Stepping into a cave, crypt or mine: a low stone rumble, a soft portal
  // whoosh and a rising warm shimmer as the dark swallows the lantern light.
  function dungeonEnter() {
    noise(0.24, 0.08, 520, 1.1, 0, 260, 'lowpass');
    tone(196, 98, 0.32, 'triangle', 0.1);
    tone(98, 65, 0.42, 'sine', 0.09, 0.04);
    tone(392, 587.33, 0.24, 'sine', 0.06, 0.1);
    tone(587.33, 880, 0.2, 'sine', 0.045, 0.18);
    noise(0.22, 0.04, 3200, 1.8, 0.12, 4800);
  }

  // Stepping back out through the dungeon exit gate: a bright ascending
  // whoosh with a warm bell as daylight and the Woods return.
  function dungeonExit() {
    noise(0.22, 0.05, 2400, 1.6, 0, 4200);
    tone(220, 440, 0.22, 'triangle', 0.08);
    tone(523.25, 783.99, 0.2, 'sine', 0.055, 0.06);
    tone(783.99, 1046.5, 0.24, 'sine', 0.05, 0.13);
    tone(1046.5, 1046.5, 0.2, 'sine', 0.035, 0.2);
  }

  // A dungeon floor trap springing: spike pit ratchets and thunks, rune wards
  // zap and chime, ember vents whoosh and crackle.
  function trapSpring(kind) {
    if (kind === 'runes') {
      noise(0.14, 0.07, 4200, 3.0, 0, 1500);
      tone(880, 440, 0.12, 'sawtooth', 0.085);
      tone(523.25, 1046.5, 0.22, 'sine', 0.075, 0.03);
      tone(1046.5, 1568, 0.2, 'triangle', 0.05, 0.09);
      noise(0.2, 0.04, 3600, 1.8, 0.08, 5400);
    } else if (kind === 'ember') {
      noise(0.22, 0.15, 700, 0.9, 0, 2300, 'lowpass');
      tone(220, 90, 0.24, 'triangle', 0.12);
      noise(0.12, 0.08, 3200, 2.0, 0.05, 900);
      tone(132, 66, 0.3, 'sine', 0.09, 0.04);
    } else {
      noise(0.14, 0.15, 2600, 2.2, 0, 900);
      noise(0.16, 0.12, 700, 1.2, 0.02, 300, 'lowpass');
      tone(170, 62, 0.2, 'triangle', 0.15);
      noise(0.1, 0.07, 3400, 3.0, 0.1, 1400);
    }
  }

  // Reading a lore journal: soft paper flutter and a warm chime, brighter on
  // the first read when XP is awarded.
  function loreRead(firstTime) {
    noise(0.14, 0.04, 2400, 1.6, 0, 4200);
    tone(392, 523.25, 0.16, 'triangle', 0.05);
    tone(523.25, 659.25, 0.18, 'sine', 0.045, 0.06);
    if (firstTime) {
      tone(783.99, 783.99, 0.22, 'sine', 0.055, 0.13);
      tone(1046.5, 1046.5, 0.3, 'sine', 0.04, 0.19);
      noise(0.2, 0.03, 3600, 1.8, 0.1, 5200);
    } else {
      tone(587.33, 587.33, 0.16, 'sine', 0.035, 0.12);
    }
  }

  // Crystal Shrine boon: warm ascending shimmer as the buff takes hold.
  function shrineBuff() {
    tone(261.63, 523.25, 0.32, 'triangle', 0.09);
    tone(523.25, 783.99, 0.34, 'sine', 0.07, 0.05);
    tone(783.99, 1046.5, 0.36, 'sine', 0.06, 0.11);
    tone(1046.5, 1568, 0.4, 'triangle', 0.05, 0.17);
    noise(0.32, 0.04, 1800, 1.4, 0.02, 4200);
    noise(0.2, 0.03, 4200, 1.8, 0.16, 6400);
  }

  function heal() {
    if (muted) return;
    if (!ensure()) return;
    // Player + follower heals can land in the same frame; keep one glow.
    const d = gate('heal', 0.2, 0);
    if (d < 0) return;
    // Warm restorative glow
    tone(420, 760, 0.16, 'sine', 0.1, d);
    tone(760, 1140, 0.2, 'triangle', 0.06, d + 0.06);
    tone(1520, 1520, 0.24, 'sine', 0.03, d + 0.1);
    noise(0.14, 0.04, 2400, 1.6, d + 0.02, 4200);
  }

  // --- skills / harvesting ---
  function levelUp() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    for (let i = 0; i < notes.length; i++) {
      tone(notes[i], notes[i], 0.18, 'triangle', 0.085, i * 0.075);
      tone(notes[i] * 2, notes[i] * 2, 0.14, 'sine', 0.035, i * 0.075 + 0.01);
    }
    tone(261.63, 261.63, 0.7, 'sine', 0.055, 0.08);
    tone(392, 392, 0.6, 'sine', 0.04, 0.12);
    tone(523.25, 523.25, 0.5, 'sine', 0.03, 0.2);
    noise(0.45, 0.05, 5200, 2.0, 0.18, 7800);
  }

  function mineStart() {
    noise(0.08, 0.07, 950, 1.6, 0, 600);
    tone(150, 110, 0.09, 'triangle', 0.05);
  }

  function mineTick() {
    noise(0.06, 0.065, 1500, 2.0, 0, 700);
    tone(220 + Math.random() * 60, 130, 0.07, 'triangle', 0.055);
  }

  function harvestDone() {
    tone(440, 660, 0.1, 'triangle', 0.075);
    tone(660, 880, 0.14, 'triangle', 0.06, 0.07);
    tone(1320, 1320, 0.16, 'sine', 0.03, 0.12);
    noise(0.1, 0.06, 1900, 1.6, 0.01, 700);
  }

  // --- crafting bench ---
  function craftStart() {
    noise(0.08, 0.07, 1500, 1.8, 0, 650);
    tone(260, 180, 0.09, 'triangle', 0.055);
    tone(520, 740, 0.12, 'triangle', 0.045, 0.05);
  }

  function craftDone() {
    noise(0.07, 0.12, 2600, 2.2, 0, 900);
    tone(190, 110, 0.1, 'triangle', 0.12);
    noise(0.12, 0.1, 900, 1.2, 0.03, 400);
    const notes = [523.25, 659.25, 783.99];
    for (let i = 0; i < notes.length; i++) {
      tone(notes[i], notes[i], 0.16, 'triangle', 0.07, 0.08 + i * 0.055);
      tone(notes[i] * 2, notes[i] * 2, 0.12, 'sine', 0.03, 0.08 + i * 0.055);
    }
    tone(1046.5, 1046.5, 0.28, 'sine', 0.03, 0.26);
  }

  // A soft arrival chime when the raider crosses into a new biome region:
  // a rising open fifth (D4 -> A4 -> D5) with a faint wind-wash.
  function regionEnter() {
    tone(293.66, 293.66, 0.55, 'sine', 0.045);
    tone(440.0, 440.0, 0.6, 'triangle', 0.03, 0.05);
    tone(587.33, 587.33, 0.7, 'sine', 0.026, 0.11);
    tone(880.0, 880.0, 0.35, 'sine', 0.014, 0.19);
    noise(0.55, 0.025, 1600, 0.9, 0.03, 340);
  }

  // First-discovery reward: a bright rising harp arpeggio (G4 -> C5 -> E5 ->
  // G5) capped by a high shimmer, distinct from the softer region arrival
  // wash so a new place reads as a reward.
  function discover() {
    tone(392.0, 392.0, 0.24, 'triangle', 0.06, 0);
    tone(523.25, 523.25, 0.28, 'triangle', 0.052, 0.06);
    tone(659.25, 659.25, 0.34, 'sine', 0.045, 0.12);
    tone(783.99, 783.99, 0.5, 'sine', 0.04, 0.19);
    tone(1174.66, 1174.66, 0.44, 'sine', 0.024, 0.27);
    noise(0.4, 0.018, 5200, 1.7, 0.06, 3800);
  }

  // The ambient bed is built once and kept alive for the page lifetime; only
  // its gain is faded in/out. (Stopping/disconnecting live nodes mid-ramp can
  // upset some WebAudio implementations.)
  function buildAmbient() {
    const bus = ac.createGain();
    bus.gain.value = 0.0001;
    bus.connect(master);

    // Low dungeon wind / mist drone: a dark minor drone breathing slowly
    const o1 = ac.createOscillator(); o1.type = 'sine'; o1.frequency.value = 38;
    const g1 = ac.createGain(); g1.gain.value = 0.055;
    o1.connect(g1); g1.connect(bus); o1.start();

    const o2 = ac.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 57.2;
    const g2 = ac.createGain(); g2.gain.value = 0.026;
    o2.connect(g2); g2.connect(bus); o2.start();

    // Slow swell on the drone so it feels like cold air moving
    const lfo = ac.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.09;
    const lfoGain = ac.createGain(); lfoGain.gain.value = 0.02;
    lfo.connect(lfoGain); lfoGain.connect(g1.gain); lfo.start();

    const buf = getNoise();
    if (buf) {
      // Filtered wind / mist: low-passed noise breathing slowly
      const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260; f.Q.value = 0.7;
      const g = ac.createGain(); g.gain.value = 0.075;
      src.connect(f); f.connect(g); g.connect(bus); src.start();

      const lfo2 = ac.createOscillator(); lfo2.type = 'sine'; lfo2.frequency.value = 0.06;
      const lg2 = ac.createGain(); lg2.gain.value = 85;
      lfo2.connect(lg2); lg2.connect(f.frequency); lfo2.start();

      // A higher, thinner mist layer: band-passed hiss drifting slowly
      const src2 = ac.createBufferSource(); src2.buffer = buf; src2.loop = true;
      const f2 = ac.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 720; f2.Q.value = 1.6;
      const g2b = ac.createGain(); g2b.gain.value = 0.018;
      src2.connect(f2); f2.connect(g2b); g2b.connect(bus); src2.start();

      const lfo3 = ac.createOscillator(); lfo3.type = 'sine'; lfo3.frequency.value = 0.045;
      const lg3 = ac.createGain(); lg3.gain.value = 160;
      lfo3.connect(lg3); lg3.connect(f2.frequency); lfo3.start();

      // Distant bell partials: a faint toll shimmering in and out of the mist
      const bellRoot = 146.83; // D3, dark and low
      const partials = [1, 2, 2.76, 4.07];
      const bellAmp = [0.014, 0.008, 0.005, 0.003];
      for (let i = 0; i < partials.length; i++) {
        const ob = ac.createOscillator(); ob.type = 'sine'; ob.frequency.value = bellRoot * partials[i];
        const gb = ac.createGain(); gb.gain.value = bellAmp[i];
        ob.connect(gb); gb.connect(bus); ob.start();
        // Each partial swells at its own slow rate, as if struck far away
        const lb = ac.createOscillator(); lb.type = 'sine'; lb.frequency.value = 0.04 + i * 0.013;
        const lg = ac.createGain(); lg.gain.value = bellAmp[i] * 0.7;
        lb.connect(lg); lg.connect(gb.gain); lb.start();
      }

      // Choir-like shimmer: a hushed minor triad with gentle vibrato
      const choir = [293.66, 349.23, 440.0]; // D4, F4, A4
      for (let i = 0; i < choir.length; i++) {
        const oc = ac.createOscillator(); oc.type = 'triangle';
        oc.frequency.value = choir[i] + (i % 2 === 0 ? 0.4 : -0.4); // slight detune
        const fc = ac.createBiquadFilter(); fc.type = 'lowpass'; fc.frequency.value = 520; fc.Q.value = 0.8;
        const gc = ac.createGain(); gc.gain.value = 0.012;
        oc.connect(fc); fc.connect(gc); gc.connect(bus); oc.start();
        // Slow breathing swell on the choir
        const lc = ac.createOscillator(); lc.type = 'sine'; lc.frequency.value = 0.052 + i * 0.017;
        const lgc = ac.createGain(); lgc.gain.value = 0.008;
        lc.connect(lgc); lgc.connect(gc.gain); lc.start();
        // Gentle pitch drift for an eerie choir shimmer
        const lcv = ac.createOscillator(); lcv.type = 'sine'; lcv.frequency.value = 0.21 + i * 0.03;
        const lvg = ac.createGain(); lvg.gain.value = 0.9;
        lcv.connect(lvg); lvg.connect(oc.frequency); lcv.start();
      }
    }
    return { bus: bus };
  }

  function ambientStart() {
    ambientWanted = true;
    if (isHidden()) return; // no hidden allocation; visibility handler rebuilds
    if (!ensure()) return;
    if (!ambient) ambient = buildAmbient();
    try {
      const t = ac.currentTime;
      const g = ambient.bus.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(Math.max(0.0001, g.value), t);
      g.linearRampToValueAtTime(0.75, t + 1.0);
    } catch (e) {}
  }

  function ambientStop() {
    ambientWanted = false;
    if (!ambient || !ac) return;
    try {
      const t = ac.currentTime;
      const g = ambient.bus.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(Math.max(0.0001, g.value), t);
      g.linearRampToValueAtTime(0.0001, t + 0.45);
    } catch (e) {}
  }

  RS.Audio = {
    unlock, click, deploy, step, extractTick, extractStart, extracted, portalOpen, mia, kia,
    shoot, enemyShoot, cast: shoot, enemyCast: enemyShoot, empty, hit, hitArmor, impact, kill,
    explosion, blast, hurt, alert, charge, ability, mana,
    uiOpen, uiClose, searchStart, searchDone, pickup, drop, equip, deny, keyUnlock, breakObject, heal,
    loreRead, shrineBuff, dungeonEnter, dungeonExit, trapSpring,
    levelUp, mineStart, mineTick, harvestDone, craftStart, craftDone, regionEnter, discover,
    ambientStart, ambientStop,
    applySettings, setVolume, setMuted, isMuted, getVolume,
  };
})();
