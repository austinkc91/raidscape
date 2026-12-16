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
    unlock, click, deploy, step, extractTick, extracted, mia,
    ambientStart, ambientStop,
  };
})();
