// Raidscape — sound settings panel (master volume + mute). Changes persist to
// localStorage through RS.Save, and RS.Audio applies them live.
(function () {
  const RS = window.RS = window.RS || {};

  const el = {};
  let open = false;

  function pct(v) {
    return Math.round(Math.max(0, Math.min(1, v)) * 100);
  }

  function updateSliderFill() {
    if (!el.vol) return;
    el.vol.style.setProperty('--vol', el.vol.value + '%');
  }

  function syncUi() {
    const s = (RS.Save && RS.Save.data && RS.Save.data.settings) || {};
    const vol = (typeof s.volume === 'number' && isFinite(s.volume)) ? s.volume : RS.Audio.getVolume();
    const muted = s.muted === true || RS.Audio.isMuted();
    const vp = pct(vol);
    if (el.vol) el.vol.value = String(vp);
    updateSliderFill();
    if (el.volVal) el.volVal.textContent = muted ? 'MUTED' : vp + '%';
    if (el.mute) {
      el.mute.setAttribute('aria-checked', muted ? 'true' : 'false');
      el.mute.classList.toggle('on', muted);
    }
    if (el.muteState) {
      el.muteState.textContent = muted ? 'All audio is muted' : (vp === 0 ? 'Volume is at zero' : 'Sound is on');
    }
    if (el.card) el.card.classList.toggle('is-muted', muted);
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

  function init() {
    el.modal = document.getElementById('settings-modal');
    if (!el.modal) return;
    el.card = document.getElementById('settings-card');
    el.closeBtn = document.getElementById('settings-close');
    el.vol = document.getElementById('settings-volume');
    el.volVal = document.getElementById('settings-volume-val');
    el.mute = document.getElementById('settings-mute');
    el.muteState = document.getElementById('settings-mute-state');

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
        updateSliderFill();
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
