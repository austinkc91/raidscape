// js/onboarding.js — First-raid guided tutorial (RS.Onboarding).
//
// Walks a brand-new raider through the four beats of a raid — move, cast or
// swing, loot, extract — with a compact OSRS-style guide card shown above the
// HUD. Each step completes the moment the raider actually does it, persists in
// the save so a death mid-tutorial resumes at the right step on the next raid,
// and the whole tutorial completes on the first successful extraction. Once
// complete it never appears again; later raids show the normal controls hint.
//
// Loaded after js/ui.js, before js/main.js. Uses RS.Save for persistence,
// RS.UI for the guide card, and hooks fired from combat.js / loot.js / main.js.
(function () {
  const RS = window.RS = window.RS || {};

  const STEPS = [
    {
      key: 'move', label: 'MOVE', icon: 'skill_agility',
      touch: 'Drag the LEFT stick to move.',
      desktop: 'Move with WASD · hold Shift to sprint.',
    },
    {
      key: 'attack', label: 'CAST', icon: 'skill_magic',
      touch: 'Right stick aims · tap ATTACK to cast.',
      desktop: 'Aim with the mouse and click to cast or swing.',
    },
    {
      key: 'loot', label: 'LOOT', icon: 'crate',
      touch: 'Tap LOOT by chests · smash barrels & crates.',
      desktop: 'Press E by chests · smash barrels and crates.',
    },
    {
      key: 'extract', label: 'EXTRACT', icon: 'disc_extraction',
      touch: 'Hold the emerald extraction ring to extract.',
      desktop: 'Hold the emerald extraction ring to extract.',
    },
  ];

  let active = false;
  let isTouch = false;
  let current = null;          // key of the step whose guide card is showing
  let spawnX = 0, spawnY = 0;
  let steps = { move: false, attack: false, loot: false, extract: false };

  function readSteps() {
    const s = (RS.Save && RS.Save.getOnboardingSteps) ? RS.Save.getOnboardingSteps() : null;
    steps = {
      move: !!(s && s.move), attack: !!(s && s.attack),
      loot: !!(s && s.loot), extract: !!(s && s.extract),
    };
    return steps;
  }

  function isComplete() {
    return !!(RS.Save && RS.Save.isOnboardingComplete && RS.Save.isOnboardingComplete());
  }

  function esc(str) {
    return String(str).replace(/[&<>"']/g, function (ch) {
      return ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;';
    });
  }

  function stepIndex(key) {
    for (let i = 0; i < STEPS.length; i++) if (STEPS[i].key === key) return i;
    return -1;
  }

  function nextPending() {
    for (let i = 0; i < STEPS.length; i++) {
      if (!steps[STEPS[i].key]) return STEPS[i];
    }
    return null;
  }

  function guideHtml(step) {
    const idx = stepIndex(step.key);
    const icon = (RS.Icons && RS.Icons.svg) ? RS.Icons.svg(step.icon) : '';
    const text = esc(isTouch ? step.touch : step.desktop);
    let dots = '';
    for (let i = 0; i < STEPS.length; i++) {
      const st = STEPS[i];
      const cls = steps[st.key] ? 'gd done' : (i === idx ? 'gd on' : 'gd');
      dots += '<i class="' + cls + '"></i>';
    }
    return '<span class="guide-ico">' + icon + '</span>' +
      '<span class="guide-txt">' +
        '<span class="guide-kicker">FIRST RAID <em>' + (idx + 1) + ' OF ' + STEPS.length + '</em></span>' +
        '<strong class="guide-text">' + text + '</strong>' +
      '</span>' +
      '<span class="guide-dots">' + dots + '</span>';
  }

  function entryFor(step) {
    return {
      html: guideHtml(step),
      guide: true,
      color: '#ffd166',
      seconds: 9999,   // persists until the raider performs the step
    };
  }

  // Begin (or resume) the guided tutorial for a raid. Returns the guide entry
  // for the first unfinished step, or null when the tutorial is complete.
  function begin(touch, player) {
    isTouch = !!touch;
    active = false;
    current = null;
    if (player) { spawnX = player.x; spawnY = player.y; }
    if (!RS.Save || !RS.Save.getOnboardingSteps) return null;
    if (isComplete()) return null;
    readSteps();
    const nx = nextPending();
    if (!nx) {
      // Every step is recorded but the completion flag wasn't set (e.g. a
      // save edited mid-migration) — finish quietly rather than looping.
      if (RS.Save.completeOnboarding) RS.Save.completeOnboarding();
      return null;
    }
    active = true;
    current = nx.key;
    return entryFor(nx);
  }

  function advance() {
    const nx = nextPending();
    if (!nx) { finish(true); return; }
    current = nx.key;
    // Defer behind a live region/discovery banner so it finishes its beat;
    // guide cards replace each other immediately.
    if (RS.UI && RS.UI.showGuideEntry) RS.UI.showGuideEntry(entryFor(nx), true);
  }

  function finish(showToast) {
    if (!active && !RS.Save) return;
    active = false;
    current = null;
    if (RS.Save && RS.Save.completeOnboarding) RS.Save.completeOnboarding();
    readSteps();
    if (showToast && RS.UI && RS.UI.showHint) {
      RS.UI.showHint('First raid tutorial complete', 4.5);
    }
  }

  // Called from combat/loot hooks. Records the step and advances the card
  // immediately if it was the step being guided.
  function markStep(key) {
    if (stepIndex(key) === -1) return false;
    if (isComplete()) return false;
    if (!RS.Save || !RS.Save.markOnboardingStep) return false;
    const changed = RS.Save.markOnboardingStep(key);
    if (!changed) return false;
    readSteps();
    if (!active) return true;
    if (key === current) advance();
    return true;
  }

  // Per-frame check while a raid is live. Detects the move step by actual
  // displacement from the deploy point (so it only completes once the raider
  // has genuinely walked, not merely nudged by a spawn snap).
  function update(dt, ctx) {
    if (!active || !ctx || !ctx.player) return;
    const p = ctx.player;
    if (!p.alive) return;
    if (!steps.move) {
      const dx = p.x - spawnX, dy = p.y - spawnY;
      if (dx * dx + dy * dy > 56 * 56) markStep('move');
    }
  }

  // Called from main.js finishRaid with the raid outcome. A successful
  // extraction completes the tutorial (marking any steps the raider skipped);
  // a death or timeout keeps the tutorial active for the next raid, resuming
  // at the first unfinished step.
  function onExtract(outcome) {
    if (!active) return;
    if (outcome === 'extracted') {
      readSteps();
      if (!steps.extract && RS.Save && RS.Save.markOnboardingStep) RS.Save.markOnboardingStep('extract');
      // Extraction ends the raid, so the completion toast is unnecessary.
      finish(false);
    } else {
      active = false;
      current = null;
    }
  }

  function isActive() { return active; }

  function reset() {
    active = false;
    current = null;
    if (RS.Save && RS.Save.resetOnboarding) RS.Save.resetOnboarding();
    readSteps();
  }

  RS.Onboarding = {
    begin: begin,
    update: update,
    markStep: markStep,
    onExtract: onExtract,
    isActive: isActive,
    isComplete: isComplete,
    reset: reset,
    steps: STEPS,
  };
})();
