// Raidscape — settings panel: audio, screen shake, control sensitivity and
// reset-save. Changes persist through RS.Save and apply live.
(function () {
  const RS = window.RS = window.RS || {};

  const el = {};
  let open = false;

  function pct(v) {
    return Math.round(Math.max(0, Math.min(1, v)) * 100);
  }

  function clampSens(v) {
    if (typeof v !== 'number' || !isFinite(v)) return 1.0;
    return Math.max(0.4, Math.min(2.0, v));
  }

  function updateVolFill() {
    if (!el.vol) return;
    el.vol.style.setProperty('--vol', el.vol.value + '%');
  }

  function updateSensFill() {
    if (!el.sens) return;
    const p = ((el.sens.value - 40) / 160) * 100;
    el.sens.style.setProperty('--sens', p + '%');
  }

  function syncUi() {
    const s = (RS.Save && RS.Save.data && RS.Save.data.settings) || {};
    const vol = (typeof s.volume === 'number' && isFinite(s.volume)) ? s.volume : RS.Audio.getVolume();
    const muted = s.muted === true || RS.Audio.isMuted();
    const shake = s.screenShake !== false;
    const sens = clampSens(s.sensitivity);
    const vp = pct(vol);
    if (el.vol) el.vol.value = String(vp);
    updateVolFill();
    if (el.volVal) el.volVal.textContent = muted ? 'MUTED' : vp + '%';
    if (el.mute) {
      el.mute.setAttribute('aria-checked', muted ? 'true' : 'false');
      el.mute.classList.toggle('on', muted);
    }
    if (el.muteState) {
      el.muteState.textContent = muted ? 'All audio is muted' : (vp === 0 ? 'Volume is at zero' : 'Sound is on');
    }
    if (el.shake) {
      el.shake.setAttribute('aria-checked', shake ? 'true' : 'false');
      el.shake.classList.toggle('on', shake);
    }
    if (el.shakeState) {
      el.shakeState.textContent = shake ? 'Hit shake and recoil are on' : 'Camera shake is disabled';
    }
    if (el.sens) el.sens.value = String(Math.round(sens * 100));
    updateSensFill();
    if (el.sensVal) el.sensVal.textContent = Math.round(sens * 100) + '%';
    if (el.card) el.card.classList.toggle('is-muted', muted);
    if (RS.LootVis && RS.LootVis.syncSettingsUi) RS.LootVis.syncSettingsUi();
  }

  function openPanel() {
    if (open || !el.modal) return;
    if (RS.Audio) RS.Audio.unlock();
    syncUi();
    open = true;
    el.modal.classList.remove('hidden');
    el.modal.setAttribute('aria-hidden', 'false');
    if (RS.Audio) RS.Audio.uiOpen();
  }

  function closePanel() {
    if (!open) return;
    open = false;
    el.modal.classList.add('hidden');
    el.modal.setAttribute('aria-hidden', 'true');
    if (RS.Audio) RS.Audio.uiClose();
  }

  function toggle() {
    if (open) closePanel();
    else openPanel();
  }

  function isOpen() {
    return open;
  }

  function confirmReset() {
    const doReset = function () {
      RS.Save.resetSave();
      if (RS.Skills && RS.Skills.refreshFromSave) RS.Skills.refreshFromSave();
      if (RS.Audio) RS.Audio.applySettings();
      syncUi();
      if (RS.Front && RS.Front.onReset) RS.Front.onReset();
      if (RS.Home && RS.Home.isOpen()) RS.Home.refresh();
      if (RS.UI && RS.UI.updateTitleCareer) RS.UI.updateTitleCareer();
    };
    if (RS.Front && RS.Front.confirm) {
      RS.Front.confirm({
        kicker: 'RESET SAVE',
        title: 'Wipe the camp?',
        body: 'This erases your bank, loadout, skills, XP, career stats and today’s contract progress. A fresh starter kit is issued. This cannot be undone.',
        okLabel: 'Reset save',
        cancelLabel: 'Keep my progress',
        danger: true,
      }, doReset);
    } else if (window.confirm('Reset your Raidscape save? Bank, skills and progress will be wiped.')) {
      doReset();
    }
  }

  function init() {
    el.modal = document.getElementById('settings-modal');
    if (!el.modal) return;
    el.card = document.getElementById('settings-card');
    el.closeBtn = document.getElementById('settings-close');
    el.vol = document.getElementById('settings-volume');
    el.volVal = document.getElementById('settings-volume-val');
    el.mute = document.getElementById('settings-mute');
    el.muteState = document.getElementById('settings-mute-state');
    el.shake = document.getElementById('settings-shake');
    el.shakeState = document.getElementById('settings-shake-state');
    el.sens = document.getElementById('settings-sens');
    el.sensVal = document.getElementById('settings-sens-val');
    el.reset = document.getElementById('settings-reset');

    if (el.closeBtn) {
      el.closeBtn.addEventListener('click', function (e) {
        e.preventDefault();
        closePanel();
      });
    }

    el.modal.addEventListener('click', function (e) {
      if (e.target === el.modal) closePanel();
    });

    if (el.vol) {
      el.vol.addEventListener('input', function () {
        const v = (Number(el.vol.value) || 0) / 100;
        if (RS.Audio) RS.Audio.setVolume(v);
        updateVolFill();
        syncUi();
      });
    }

    if (el.mute) {
      el.mute.addEventListener('click', function (e) {
        e.preventDefault();
        const wasMuted = RS.Audio.isMuted();
        RS.Audio.setMuted(!wasMuted);
        if (wasMuted && RS.Audio) RS.Audio.click();
        syncUi();
      });
    }

    if (el.shake) {
      el.shake.addEventListener('click', function (e) {
        e.preventDefault();
        const s = RS.Save.data.settings;
        s.screenShake = s.screenShake === false ? true : false;
        RS.Save.save();
        if (RS.Audio) RS.Audio.click();
        syncUi();
      });
    }

    if (el.sens) {
      el.sens.addEventListener('input', function () {
        const v = clampSens((Number(el.sens.value) || 100) / 100);
        RS.Save.data.settings.sensitivity = v;
        RS.Save.save();
        updateSensFill();
        syncUi();
      });
    }

    if (el.reset) {
      el.reset.addEventListener('click', function (e) {
        e.preventDefault();
        confirmReset();
      });
    }

    // Openers: title gear, base header gear, pause-card button.
    const openers = document.querySelectorAll('[data-settings-open]');
    for (let i = 0; i < openers.length; i++) {
      openers[i].addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        openPanel();
      });
    }

    // Capture-phase Escape so it wins over the pause menu's handler.
    window.addEventListener('keydown', function (e) {
      if (e.code !== 'Escape' && e.key !== 'Escape') return;
      if (!open) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      closePanel();
    }, true);

    syncUi();
  }

  RS.Settings = {
    init,
    open: openPanel,
    close: closePanel,
    toggle,
    isOpen,
    syncUi,
  };
})();
