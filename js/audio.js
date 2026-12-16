// Raidscape — synthesized WebAudio. No external audio files.
(function () {
  const RS = window.RS = window.RS || {};

  let ac = null;
  let master = null;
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

  function ensure() {
    if (!canAudio) return null;
    if (ac) {
      if (ac.state === 'suspended') { try { ac.resume(); } catch (e) {} }
      return ac;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ac = new AC();
      master = ac.createGain();
      master.gain.value = targetGain();
      master.connect(ac.destination);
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

  // ------------------------------------------------------------------ unlock
  // iOS only allows AudioContext creation/resume inside a user gesture. Called
  // from the global first-gesture listeners wired in main.js.
  function unlock() {
    const c = ensure();
    if (c && c.state === 'suspended') {
      try { c.resume(); } catch (e) {}
    }
  }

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
    tone(520, 420, 0.05, 'square', 0.05);
    noise(0.02, 0.025, 2400, 1.5);
  }

  function deploy() {
    tone(150, 52, 0.42, 'triangle', 0.32);
    noise(0.34, 0.12, 520, 0.9, 0, 180);
    tone(880, 880, 0.07, 'square', 0.05, 0.06);
    tone(1320, 1320, 0.09, 'square', 0.045, 0.14);
  }

  function step(sprint) {
    const sp = sprint ? 1 : 0;
    noise(0.07 + sp * 0.02, 0.052 + sp * 0.03, 600 + Math.random() * 240 + sp * 120, 1.15, 0, 380);
    tone(96 + Math.random() * 22, 58, 0.05, 'triangle', 0.028 + sp * 0.012);
  }

  function extractTick(frac) {
    const f = 1 + (frac || 0) * 0.34;
    tone(660 * f, 660 * f, 0.07, 'square', 0.06);
    tone(990 * f, 990 * f, 0.05, 'sine', 0.04, 0.01);
  }

  function extractStart() {
    tone(300, 880, 0.26, 'triangle', 0.07);
    tone(600, 1760, 0.3, 'sine', 0.035, 0.03);
    noise(0.24, 0.04, 900, 1.4, 0, 3200);
    tone(880, 880, 0.18, 'sine', 0.055, 0.18);
  }

  function extracted() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach(function (f, i) {
      tone(f, f, i === 3 ? 0.6 : 0.16, 'triangle', 0.17, i * 0.1);
      tone(f * 2, f * 2, i === 3 ? 0.5 : 0.12, 'sine', 0.05, i * 0.1);
    });
    noise(0.5, 0.05, 2400, 0.6, 0.28, 5200);
  }

  function mia() {
    tone(220, 68, 1.0, 'sawtooth', 0.14);
    tone(110, 42, 1.2, 'triangle', 0.2, 0.05);
    noise(0.9, 0.08, 260, 0.7, 0, 70);
    tone(392, 196, 0.5, 'square', 0.04, 0.12);
  }

  function kia() {
    tone(180, 46, 1.3, 'sawtooth', 0.16);
    tone(90, 34, 1.5, 'triangle', 0.24, 0.04);
    noise(1.0, 0.14, 420, 0.6, 0, 60);
    tone(330, 110, 0.6, 'square', 0.05, 0.2);
    tone(262, 98, 0.8, 'triangle', 0.07, 0.5);
  }

  // ------------------------------------------------------------ weapon sounds
  // Each weapon family has a distinct synthesized signature. The weapon's
  // item definition is passed so newly crafted guns inherit a fitting sound
  // without hard-coded lookups at the call site.
  function shoot(def) {
    if (!ensure()) return;
    const id = (def && def.id) ? String(def.id) : 'rifle';
    const mk2 = /_mk2$/.test(id);
    const base = id.replace(/_mk2$/, '');
    const v = mk2 ? 1.08 : 1;

    if (base === 'rail' || base === 'helix') {
      // Arc Lance / Helix Repeater: charged capacitor zap with a bright crack.
      tone(1500 * v, 150, 0.16, 'sawtooth', 0.13 * v, 0);
      tone(92, 28, 0.2, 'sine', 0.28 * v, 0);
      tone(2300, 520, 0.05, 'square', 0.05 * v, 0.005);
      noise(0.13, 0.11 * v, 2500, 2.2, 0, 420);
      tone(640, 110, 0.24, 'sine', 0.07 * v, 0.03);
      if (base === 'helix') {
        tone(980, 1240, 0.09, 'triangle', 0.05 * v, 0.02);
      }
    } else if (base === 'shotgun' || base === 'auto_shotgun') {
      // Breacher / Jackal: heavy concussive boom with a wide low-noise bloom.
      noise(0.17, 0.32 * v, 980, 0.55, 0, 130);
      tone(118, 36, 0.2, 'sine', 0.27 * v, 0);
      noise(0.24, 0.15 * v, 520, 0.7, 0.02, 70);
      tone(330, 68, 0.07, 'sawtooth', 0.06 * v, 0.01);
      if (base === 'shotgun') {
        // pump-action rack click
        noise(0.05, 0.05, 1500, 2.4, 0.19);
        tone(420, 250, 0.05, 'square', 0.04, 0.19);
      }
    } else if (base === 'dmr' || base === 'marksman') {
      // Longshot / Longbow: sharp high crack plus a distant echo tail.
      noise(0.11, 0.28 * v, 2600, 0.7, 0, 320);
      tone(270, 44, 0.13, 'square', 0.2 * v, 0);
      tone(1700, 280, 0.06, 'sawtooth', 0.06 * v, 0.01);
      noise(0.28, 0.07 * v, 820, 0.9, 0.05, 190);
    } else if (base === 'lmg') {
      // Bulwark: deeper, chunkier automatic report.
      noise(0.11, 0.29 * v, 1300, 0.62, 0, 250);
      tone(175, 50, 0.11, 'square', 0.2 * v, 0);
      tone(140, 62, 0.09, 'triangle', 0.13 * v, 0.01);
      noise(0.06, 0.07, 2900, 2.0, 0.02);
    } else if (base === 'smg') {
      // Viper: tight, fast crack with a metallic bolt tick.
      noise(0.055, 0.21 * v, 2050 + Math.random() * 250, 0.85, 0, 560);
      tone(215, 82, 0.055, 'square', 0.14 * v, 0);
      tone(1080, 640, 0.03, 'square', 0.04 * v, 0.01);
    } else if (base === 'pistol') {
      // P-9: crisp short snap, a touch thinner than the SMG.
      noise(0.06, 0.18 * v, 1850 + Math.random() * 200, 0.75, 0, 430);
      tone(250, 74, 0.07, 'square', 0.13 * v, 0);
      tone(1250, 820, 0.025, 'square', 0.045 * v, 0.01);
    } else if (base === 'carbine') {
      // Talon: punchy semi-auto crack, tighter than the AR.
      noise(0.075, 0.24 * v, 2100, 0.7, 0, 380);
      tone(240, 66, 0.08, 'square', 0.17 * v, 0);
      tone(1150, 300, 0.04, 'sawtooth', 0.05 * v, 0.005);
    } else {
      // Ranger AR default: the classic mid-weight report.
      noise(0.085, 0.26 * v, 1500 + Math.random() * 350, 0.65, 0, 360);
      tone(190, 62, 0.09, 'square', 0.18 * v, 0);
      tone(880, 240, 0.05, 'sawtooth', 0.06 * v, 0.005);
    }
  }

  function enemyShoot(far, kind) {
    const v = far ? 0.5 : 1;
    if (kind === 'scavenger') {
      noise(0.085, 0.12 * v, 1100 + Math.random() * 180, 0.85, 0, 300);
      tone(145, 58, 0.09, 'square', 0.09 * v, 0);
    } else {
      noise(0.075, 0.10 * v, 760 + Math.random() * 180, 0.8, 0, 240);
      tone(160, 70, 0.09, 'sawtooth', 0.07 * v, 0);
      tone(520, 300, 0.04, 'square', 0.03 * v, 0.005);
    }
  }

  function empty() {
    tone(1400, 900, 0.035, 'square', 0.045);
    noise(0.03, 0.05, 3200, 2.5);
  }

  function reloadStart() {
    tone(420, 250, 0.06, 'square', 0.07);
    noise(0.05, 0.06, 1900, 2.2, 0.02);
    tone(300, 520, 0.07, 'triangle', 0.05, 0.28);
  }

  function reloadDone() {
    noise(0.05, 0.09, 2400, 2.0);
    tone(660, 990, 0.06, 'square', 0.06, 0.01);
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
    tone(980, 520, 0.03, 'square', 0.035);
  }

  function kill() {
    noise(0.28, 0.16, 520, 0.7, 0, 130);
    tone(300, 90, 0.22, 'triangle', 0.12);
    tone(980, 1320, 0.1, 'square', 0.045, 0.03);
  }

  function explosion(big) {
    const d = big ? 0.7 : 0.36;
    noise(d, big ? 0.3 : 0.2, 360, 0.5, 0, 60);
    tone(big ? 110 : 150, 32, d, 'sine', big ? 0.34 : 0.22);
    noise(d * 0.7, 0.1, 2400, 0.6, 0.02, 500);
  }

  function blast() {
    noise(0.5, 0.3, 280, 0.45, 0, 50);
    tone(90, 28, 0.6, 'sine', 0.4);
    tone(220, 60, 0.2, 'sawtooth', 0.1);
  }

  function hurt() {
    noise(0.12, 0.18, 420, 0.8, 0, 160);
    tone(160, 70, 0.14, 'square', 0.12);
    tone(320, 120, 0.08, 'triangle', 0.06, 0.02);
  }

  // Distinct enemy alert calls so the player can tell who spotted them.
  function alert(kind) {
    if (kind === 'drone') {
      tone(880, 1180, 0.08, 'square', 0.05);
      tone(1180, 1480, 0.06, 'square', 0.04, 0.08);
      tone(1760, 1760, 0.05, 'sine', 0.03, 0.14);
    } else if (kind === 'sentinel') {
      tone(128, 74, 0.34, 'sawtooth', 0.09);
      tone(86, 60, 0.4, 'triangle', 0.09, 0.05);
      noise(0.32, 0.05, 240, 1.2, 0, 90);
    } else if (kind === 'scavenger') {
      tone(430, 300, 0.09, 'sawtooth', 0.06);
      tone(300, 250, 0.11, 'square', 0.05, 0.08);
      noise(0.1, 0.05, 760, 1.1, 0.01, 420);
    } else {
      tone(520, 720, 0.12, 'square', 0.05);
      tone(720, 720, 0.1, 'square', 0.04, 0.12);
    }
  }

  function charge() {
    tone(110, 420, 1.1, 'sawtooth', 0.07);
    tone(220, 840, 1.1, 'triangle', 0.035);
    noise(0.9, 0.03, 300, 1.5, 0, 1400);
  }

  // --- loot / inventory ---
  function uiOpen() {
    tone(520, 700, 0.07, 'triangle', 0.055);
    noise(0.05, 0.03, 2200, 1.6);
  }

  function uiClose() {
    tone(560, 380, 0.07, 'triangle', 0.045);
  }

  function searchStart() {
    tone(320, 440, 0.08, 'square', 0.045);
    noise(0.09, 0.05, 1200, 1.2);
  }

  function searchDone(quality) {
    tone(520, 520, 0.06, 'triangle', 0.09);
    tone(780, 780, 0.09, 'triangle', 0.085, 0.07);
    tone(1040, 1040, 0.12, 'sine', 0.06, 0.15);
    noise(0.12, 0.06, 2600, 1.4, 0.02, 900);
    if (quality >= 2) {
      // Rare find sparkle: a bright ascending bell above the search chime.
      tone(1318, 1318, 0.12, 'sine', 0.055, 0.2);
      tone(1760, 1760, 0.14, 'sine', 0.045, 0.26);
      tone(2093, 2093, 0.2, 'sine', 0.035, 0.33);
    }
  }

  function pickup() {
    tone(720, 980, 0.06, 'triangle', 0.075);
    noise(0.04, 0.045, 2800, 2.2, 0.01);
  }

  function drop() {
    tone(360, 220, 0.09, 'triangle', 0.06);
    noise(0.06, 0.05, 900, 1.2);
  }

  function equip() {
    noise(0.06, 0.08, 1900, 1.8, 0, 700);
    tone(300, 520, 0.07, 'square', 0.055, 0.02);
    tone(640, 640, 0.05, 'triangle', 0.05, 0.08);
  }

  function deny() {
    tone(180, 140, 0.1, 'square', 0.06);
    tone(150, 120, 0.1, 'square', 0.05, 0.09);
  }

  function heal() {
    tone(420, 760, 0.16, 'sine', 0.1);
    tone(760, 1140, 0.2, 'triangle', 0.06, 0.06);
    noise(0.14, 0.04, 2400, 1.6, 0.02, 4200);
  }

  // --- skills / harvesting ---
  function levelUp() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    for (let i = 0; i < notes.length; i++) {
      tone(notes[i], notes[i], 0.16, 'triangle', 0.085, i * 0.075);
      tone(notes[i] * 2, notes[i] * 2, 0.12, 'sine', 0.035, i * 0.075 + 0.01);
    }
    tone(261.63, 261.63, 0.65, 'sine', 0.055, 0.08);
    tone(392, 392, 0.55, 'sine', 0.04, 0.12);
    noise(0.45, 0.05, 5200, 2.0, 0.18, 7800);
  }

  function mineStart() {
    noise(0.08, 0.07, 950, 1.6, 0, 600);
    tone(150, 110, 0.09, 'square', 0.05);
  }

  function mineTick() {
    noise(0.06, 0.065, 1500, 2.0, 0, 700);
    tone(220 + Math.random() * 60, 130, 0.07, 'triangle', 0.055);
  }

  function harvestDone() {
    tone(440, 660, 0.1, 'triangle', 0.075);
    tone(660, 880, 0.14, 'triangle', 0.06, 0.07);
    noise(0.1, 0.06, 1900, 1.6, 0.01, 700);
  }

  // --- crafting bench ---
  function craftStart() {
    noise(0.08, 0.07, 1500, 1.8, 0, 650);
    tone(260, 180, 0.09, 'square', 0.055);
    tone(520, 740, 0.12, 'triangle', 0.045, 0.05);
  }

  function craftDone() {
    noise(0.07, 0.12, 2600, 2.2, 0, 900);
    tone(190, 110, 0.1, 'square', 0.12);
    noise(0.12, 0.1, 900, 1.2, 0.03, 400);
    const notes = [523.25, 659.25, 783.99];
    for (let i = 0; i < notes.length; i++) {
      tone(notes[i], notes[i], 0.14, 'triangle', 0.07, 0.08 + i * 0.055);
      tone(notes[i] * 2, notes[i] * 2, 0.1, 'sine', 0.03, 0.08 + i * 0.055);
    }
  }

  // The ambient bed is built once and kept alive for the page lifetime; only
  // its gain is faded in/out. (Stopping/disconnecting live nodes mid-ramp can
  // upset some WebAudio implementations.)
  function buildAmbient() {
    const bus = ac.createGain();
    bus.gain.value = 0.0001;
    bus.connect(master);

    // Low industrial drone
    const o1 = ac.createOscillator(); o1.type = 'sine'; o1.frequency.value = 46;
    const g1 = ac.createGain(); g1.gain.value = 0.055;
    o1.connect(g1); g1.connect(bus); o1.start();

    const o2 = ac.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 69.5;
    const g2 = ac.createGain(); g2.gain.value = 0.028;
    o2.connect(g2); g2.connect(bus); o2.start();

    // Slow swell LFO on the drone
    const lfo = ac.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.11;
    const lfoGain = ac.createGain(); lfoGain.gain.value = 0.018;
    lfo.connect(lfoGain); lfoGain.connect(g1.gain); lfo.start();

    // Filtered wind / distant machinery noise
    const buf = getNoise();
    if (buf) {
      const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 190; f.Q.value = 0.6;
      const g = ac.createGain(); g.gain.value = 0.075;
      src.connect(f); f.connect(g); g.connect(bus); src.start();

      const lfo2 = ac.createOscillator(); lfo2.type = 'sine'; lfo2.frequency.value = 0.07;
      const lg2 = ac.createGain(); lg2.gain.value = 70;
      lfo2.connect(lg2); lg2.connect(f.frequency); lfo2.start();

      // A distant metallic hum drifting slightly in pitch
      const o3 = ac.createOscillator(); o3.type = 'sawtooth'; o3.frequency.value = 128;
      const f3 = ac.createBiquadFilter(); f3.type = 'bandpass'; f3.frequency.value = 260; f3.Q.value = 3;
      const g3 = ac.createGain(); g3.gain.value = 0.012;
      o3.connect(f3); f3.connect(g3); g3.connect(bus); o3.start();
      const lfo3 = ac.createOscillator(); lfo3.type = 'sine'; lfo3.frequency.value = 0.05;
      const lg3 = ac.createGain(); lg3.gain.value = 4;
      lfo3.connect(lg3); lg3.connect(o3.frequency); lfo3.start();
    }
    return { bus: bus };
  }

  function ambientStart() {
    ambientWanted = true;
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
    unlock, click, deploy, step, extractTick, extractStart, extracted, mia, kia,
    shoot, enemyShoot, empty, reloadStart, reloadDone, hit, hitArmor, impact, kill,
    explosion, blast, hurt, alert, charge,
    uiOpen, uiClose, searchStart, searchDone, pickup, drop, equip, deny, heal,
    levelUp, mineStart, mineTick, harvestDone, craftStart, craftDone,
    ambientStart, ambientStop,
    applySettings, setVolume, setMuted, isMuted, getVolume,
  };
})();
