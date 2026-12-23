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
      touch: 'Hold the emerald ring to extract — whenever you are ready.',
      desktop: 'Hold the emerald ring to extract — whenever you are ready.',
      holding: 'Keep holding… extracting. Loot stays with you.',
      returning: 'Out of the ring — step back in before progress fades.',
    },
  ];

  let active = false;
  let isTouch = false;
  let current = null;          // key of the step whose guide card is showing
  let holdState = '';          // '' idle · 'hold' in the ring · 'fade' out with residual progress
  // One-frame re-show latch: Onboarding.update runs before UI.updateHud each
  // frame, and updateHud's extraction-prompt transition calls dismissHint() on
  // the very frame the holding card appears, so a transition-only show loses
  // the card after the first frame in the ring. Re-assert once on the next
  // frame instead of re-showing every frame (no repeated animation/dismissal
  // churn; deferred banner queueing still applies).
  let holdReassert = false;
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

  // Exact onboarding-field snapshot/restore for the enclosing-transaction
  // path. Save exposes its profile via a data getter; we only ever touch the
  // onboarding subtree, so a failed/no-op/partial STAGED mutation can be
  // undone without touching — and without aborting — an unrelated enclosing
  // transaction's other fields.
  function snapshotOnboarding(S) {
    const st = S.getOnboardingSteps ? S.getOnboardingSteps() : null;
    return {
      steps: st ? { move: !!st.move, attack: !!st.attack, loot: !!st.loot, extract: !!st.extract } : null,
      completed: !!(S.isOnboardingComplete && S.isOnboardingComplete()),
    };
  }

  function restoreOnboarding(S, snap) {
    if (!snap || !S || !S.data || typeof S.data !== 'object') return;
    const d = S.data;
    if (!d.onboarding || typeof d.onboarding !== 'object') {
      d.onboarding = { completed: false, steps: { move: false, attack: false, loot: false, extract: false } };
    }
    const ob = d.onboarding;
    ob.completed = snap.completed;
    if (!ob.steps || typeof ob.steps !== 'object') {
      ob.steps = { move: false, attack: false, loot: false, extract: false };
    }
    const keys = ['move', 'attack', 'loot', 'extract'];
    for (let i = 0; i < keys.length; i++) {
      ob.steps[keys[i]] = !!(snap.steps && snap.steps[keys[i]]);
    }
  }

  // Durability gate: tutorial progress only counts once a real storage write
  // has landed. Runs the mutation inside the Save turn-in transaction
  // (txBegin/txCommit/txAbort) so the update is exactly one write, and never
  // nests inside an already-open transaction (e.g. a quest turn-in), which
  // owns its own commit. The mutate callback must verify its own effect
  // through Save's independent public getters before returning true; a
  // refused write, a silent no-op mutator or a partial state aborts the
  // profile snapshot and nothing is persisted or shown.
  //
  // When an enclosing transaction is open we may NOT commit (its snapshot
  // owns the single write) and we may NOT abort it (unrelated work). The
  // mutation is staged and its onboarding fields snapshotted: a failed
  // no-op/partial stage restores exactly those fields and declines; a
  // successful stage hands every runtime effect (readSteps/advance/toast)
  // to Save.txDefer so it only runs if the REAL outer commit lands. An
  // aborted outer commit drops the deferred effects with the rolled-back
  // profile, so runtime and storage can never diverge.
  function durableWrite(mutate, onSuccess) {
    const S = RS.Save;
    if (!S || typeof mutate !== 'function') return false;
    const runSuccess = function () {
      if (typeof onSuccess === 'function') {
        try { onSuccess(); } catch (e) { /* best-effort feedback */ }
      }
    };
    if (typeof S.txOpen === 'function' && S.txOpen()) {
      if (typeof S.txDefer !== 'function') {
        // Cannot know the outer commit outcome and cannot defer feedback:
        // decline before any durable effect can leak.
        return false;
      }
      const prev = snapshotOnboarding(S);
      let changed = false;
      try { changed = !!mutate(); } catch (e) { changed = false; }
      if (!changed) { restoreOnboarding(S, prev); return false; }
      S.txDefer(runSuccess);
      return true;
    }
    if (typeof S.txBegin !== 'function' || typeof S.txCommit !== 'function' ||
        typeof S.txAbort !== 'function') return false;
    S.txBegin();
    let changed = false;
    try { changed = !!mutate(); } catch (e) { changed = false; }
    if (!changed) { S.txAbort(); return false; }
    let committed = false;
    try { committed = !!S.txCommit(); } catch (e) { committed = false; }
    if (!committed) { S.txAbort(); return false; }
    runSuccess();
    return true;
  }

  // Completes the tutorial in ONE durable write: the extract step plus the
  // completion flag, with an exact independent postcondition read back
  // through Save's getters. Returns false (leaving profile and runtime
  // untouched) on refusal, no-op or partial state.
  function completeTutorial(onDone) {
    const S = RS.Save;
    if (!S || !S.completeOnboarding) return false;
    return durableWrite(function () {
      const before = S.getOnboardingSteps ? S.getOnboardingSteps() : null;
      if (before && !before.extract && S.markOnboardingStep) S.markOnboardingStep('extract');
      const done = !!S.completeOnboarding();
      const st = S.getOnboardingSteps ? S.getOnboardingSteps() : null;
      return done && S.isOnboardingComplete && S.isOnboardingComplete() === true &&
        !!st && st.move && st.attack && st.loot && st.extract;
    }, onDone);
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

  function stepByKey(key) {
    for (let i = 0; i < STEPS.length; i++) if (STEPS[i].key === key) return STEPS[i];
    return null;
  }

  function guideHtml(step, state) {
    const idx = stepIndex(step.key);
    const icon = (RS.Icons && RS.Icons.svg) ? RS.Icons.svg(step.icon) : '';
    let text = isTouch ? step.touch : step.desktop;
    if (state === 'hold' && step.holding) text = step.holding;
    else if (state === 'fade' && step.returning) text = step.returning;
    text = esc(text);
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

  function entryFor(step, state) {
    return {
      html: guideHtml(step, state),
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
    holdState = '';
    holdReassert = false;
    if (player) { spawnX = player.x; spawnY = player.y; }
    if (!RS.Save || !RS.Save.getOnboardingSteps) return null;
    if (isComplete()) return null;
    readSteps();
    const nx = nextPending();
    if (!nx) {
      // Every step is recorded but the completion flag wasn't set (e.g. a
      // save edited mid-migration) — finish quietly rather than looping.
      completeTutorial();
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
    // Runtime end-state and the success toast only apply once the completion
    // write actually landed (deferred when an enclosing tx owns the commit);
    // a refusal leaves the tutorial active so the next begin resumes it.
    completeTutorial(function () {
      active = false;
      current = null;
      holdState = '';
      holdReassert = false;
      readSteps();
      if (showToast && RS.UI && RS.UI.showHint) {
        RS.UI.showHint('First raid tutorial complete', 4.5);
      }
    });
  }

  // Called from combat/loot hooks. Records the step and advances the card
  // immediately if it was the step being guided.
  function markStep(key) {
    if (stepIndex(key) === -1) return false;
    if (isComplete()) return false;
    if (!RS.Save || !RS.Save.markOnboardingStep) return false;
    const changed = durableWrite(function () {
      const ok = !!RS.Save.markOnboardingStep(key);
      if (!ok) return false;
      // Independent postcondition: Save's own getter must report the step,
      // so a silent no-op mutator can never advance the guide.
      const st = RS.Save.getOnboardingSteps ? RS.Save.getOnboardingSteps() : null;
      return !!(st && st[key]);
    }, function () {
      readSteps();
      if (!active) return;
      if (key === current) advance();
    });
    if (!changed) return false;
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
    // While guiding the final step, acknowledge the extraction channel from
    // the REAL zone state (raid.activeZone), not the broad UI banner flag:
    // isExtractChanneling stays true while residual progress decays after the
    // raider steps out, which would keep a "keep holding" card up for someone
    // no longer in the ring. 'hold' while inside, 'fade' while out with
    // residual progress (same 0.02 floor as js/ui.js), plain card otherwise.
    // Transition-only, and deferred so a live region/discovery banner is never
    // replaced mid-beat (stale queued guides are dropped by showGuideEntry).
    if (current === 'extract') {
      const z = (ctx.raid && ctx.raid.activeZone) || null;
      const st = (z && z.inside) ? 'hold'
        : (z && z.progress > 0.02) ? 'fade' : '';
      if (st !== holdState) {
        holdState = st;
        holdReassert = (st === 'hold' || st === 'fade');
        const step = stepByKey('extract');
        if (step && RS.UI && RS.UI.showGuideEntry) RS.UI.showGuideEntry(entryFor(step, st), true);
      } else if (holdReassert) {
        // Survive this frame's UI.updateHud prompt-transition dismissHint()
        // (which fires after this update in the same frame). Once only.
        holdReassert = false;
        const step = stepByKey('extract');
        if (step && RS.UI && RS.UI.showGuideEntry) RS.UI.showGuideEntry(entryFor(step, st), true);
      }
    }
  }

  // Called from main.js finishRaid with the raid outcome. A successful
  // extraction completes the tutorial (marking any steps the raider skipped);
  // a death or timeout keeps the tutorial active for the next raid, resuming
  // at the first unfinished step.
  function onExtract(outcome) {
    if (!active) return;
    const wasHoldCard = holdState === 'hold' || holdState === 'fade';
    holdState = '';
    holdReassert = false;
    if (outcome === 'extracted') {
      // One durable commit covers the extract flag AND the completion flag.
      // On refusal, no-op or partial state nothing persists — including when
      // an enclosing transaction owns the commit, where a partial stage is
      // rolled back field-exactly and the runtime effects are deferred until
      // the REAL outer commit: the raid still ends (below), and the next
      // actual begin resumes the last unfinished step. Extraction ends the
      // raid, so no completion toast either way.
      completeTutorial(function () { readSteps(); });
      active = false;
      current = null;
    } else {
      active = false;
      current = null;
    }
    // The raid is over: never leave our hold/fade card class-visible on the
    // result screen (dismissHint is a no-op when no hint is up).
    if (wasHoldCard && RS.UI && RS.UI.dismissHint) RS.UI.dismissHint();
  }

  function isActive() { return active; }

  function reset() {
    active = false;
    current = null;
    holdState = '';
    holdReassert = false;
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
