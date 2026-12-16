// Raidscape — synthesized WebAudio. No external audio files.
(function () {
  const RS = window.RS = window.RS || {};

  let ac = null;
  let master = null;
  let noiseBuf = null;
  let ambient = null;

  // Headless / automated browsers usually have no audio output device; creating
  // an AudioContext there makes Chrome log renderer errors. Stay silent instead.
  const canAudio = (function () {
    try {
      if (navigator.webdriver) return false;
      if (/HeadlessChrome/i.test(navigator.userAgent || '')) return false;
      return true;
    } catch (e) { return false; }
  })();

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
      master.gain.value = 0.6;
      master.connect(ac.destination);
    } catch (e) { ac = null; return null; }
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

  function tone(freq, freq2, dur, type, vol, delay) {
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
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  function noise(dur, vol, freq, q, delay, sweepTo) {
    if (!ensure()) return;
    const buf = getNoise();
    if (!buf) return;
    const t0 = ac.currentTime + (delay || 0);
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(freq || 800, t0);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t0 + dur);
    f.Q.value = q || 0.8;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + Math.min(0.03, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 0.05);
  }

  function unlock() { ensure(); }

  function click() {
    tone(520, 420, 0.05, 'square', 0.05);
  }

  function deploy() {
    tone(150, 52, 0.42, 'triangle', 0.32);
    noise(0.34, 0.12, 520, 0.9, 0, 180);
    tone(880, 880, 0.07, 'square', 0.05, 0.06);
    tone(1320, 1320, 0.09, 'square', 0.045, 0.14);
  }

  function step() {
    noise(0.075, 0.055, 640 + Math.random() * 220, 1.1, 0);
  }

  function extractTick() {
    tone(660, 660, 0.07, 'square', 0.06);
    tone(990, 990, 0.05, 'sine', 0.04, 0.01);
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

  // --- combat ---
  function shoot() {
    noise(0.085, 0.26, 1500 + Math.random() * 350, 0.65, 0, 360);
    tone(190, 62, 0.09, 'square', 0.18);
    tone(880, 240, 0.05, 'sawtooth', 0.06);
  }

  function enemyShoot(far) {
    const v = far ? 0.5 : 1;
    noise(0.09, 0.11 * v, 760 + Math.random() * 180, 0.8, 0, 220);
    tone(130, 50, 0.11, 'square', 0.1 * v);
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
  }

  function alert() {
    tone(520, 720, 0.12, 'square', 0.05);
    tone(720, 720, 0.1, 'square', 0.04, 0.12);
  }

  function charge() {
    tone(110, 420, 1.1, 'sawtooth', 0.07);
    tone(220, 840, 1.1, 'triangle', 0.035);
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

  function searchDone() {
    tone(520, 520, 0.06, 'triangle', 0.09);
    tone(780, 780, 0.09, 'triangle', 0.085, 0.07);
    tone(1040, 1040, 0.12, 'sine', 0.06, 0.15);
    noise(0.12, 0.06, 2600, 1.4, 0.02, 900);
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
    }
    return { bus: bus };
  }

  function ambientStart() {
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
    unlock, click, deploy, step, extractTick, extracted, mia, kia,
    shoot, enemyShoot, empty, reloadStart, reloadDone, hit, hitArmor, kill,
    explosion, blast, hurt, alert, charge,
    uiOpen, uiClose, searchStart, searchDone, pickup, drop, equip, deny, heal,
    levelUp, mineStart, mineTick, harvestDone, craftStart, craftDone,
    ambientStart, ambientStop,
  };
})();
