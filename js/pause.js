// Raidscape — raid pause / menu overlay.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;

  const el = {};
  let open = false;

  function init() {
    el.menu = document.getElementById('pause-menu');
    el.btn = document.getElementById('btn-pause');
    el.resume = document.getElementById('pause-resume');
    el.abandon = document.getElementById('pause-abandon');
    el.bestiary = document.getElementById('pause-bestiary');
    el.time = document.getElementById('pause-time');
    el.kills = document.getElementById('pause-kills');
    el.haul = document.getElementById('pause-haul');
    el.hint = document.getElementById('pause-hint');
    if (!el.menu) return;

    if (el.btn) {
      el.btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        toggle();
      });
    }
    if (el.resume) {
      el.resume.addEventListener('click', function (e) {
        e.preventDefault();
        close();
      });
    }
    if (el.bestiary) {
      el.bestiary.addEventListener('click', function (e) {
        e.preventDefault();
        close();
        if (RS.Alchemy && RS.Alchemy.openBestiaryModal) RS.Alchemy.openBestiaryModal();
      });
    }
    if (el.abandon) {
      el.abandon.addEventListener('click', function (e) {
        e.preventDefault();
        const cb = RS.Pause.onAbandon;
        close();
        if (cb) cb();
      });
    }
    el.menu.addEventListener('click', function (e) {
      if (e.target === el.menu) close();
    });
    window.addEventListener('keydown', function (e) {
      if (e.code !== 'Escape' || e.defaultPrevented) return;
      if (RS.Settings && RS.Settings.isOpen && RS.Settings.isOpen()) return;
      if (isOpen()) {
        e.preventDefault();
        close();
      } else if (RS.Pause.canOpen && RS.Pause.canOpen()) {
        e.preventDefault();
        openMenu();
      }
    });
  }

  function render() {
    const info = RS.Pause.getInfo ? RS.Pause.getInfo() : null;
    if (el.time) el.time.textContent = info ? U.fmtTime(Math.max(0, info.timeLeft)) : '--:--';
    if (el.kills) el.kills.textContent = info ? String(info.kills) : '0';
    if (el.haul) el.haul.textContent = info && RS.Items ? RS.Items.fmtValue(info.value) : '0 gp';
    if (el.hint) {
      const touch = RS.Pause.isTouch ? RS.Pause.isTouch() : false;
      el.hint.textContent = touch
        ? 'Left thumb moves · Right thumb aims & casts · Hold SPRINT to run · Tap chests to loot'
        : 'WASD move · Click to cast or swing · 1–4 spells · P prayer · Shift sprint · E loot/harvest · H heal · I pack';
    }
  }

  function openMenu() {
    if (open || !el.menu) return;
    if (RS.LootUI && RS.LootUI.isOpen && RS.LootUI.isOpen()) return;
    if (RS.Settings && RS.Settings.isOpen && RS.Settings.isOpen()) return;
    open = true;
    render();
    el.menu.classList.remove('hidden');
    el.menu.setAttribute('aria-hidden', 'false');
    if (RS.Audio) { RS.Audio.unlock(); RS.Audio.uiOpen(); }
    if (RS.Pause.onOpen) RS.Pause.onOpen();
  }

  function close() {
    if (!open) return;
    open = false;
    el.menu.classList.add('hidden');
    el.menu.setAttribute('aria-hidden', 'true');
    if (RS.Audio) RS.Audio.uiClose();
    if (RS.Pause.onClose) RS.Pause.onClose();
  }

  function toggle() {
    if (open) close();
    else openMenu();
  }

  function isOpen() {
    return open;
  }

  RS.Pause = {
    init,
    open: openMenu,
    close,
    toggle,
    isOpen,
    onOpen: null,
    onClose: null,
    onAbandon: null,
    canOpen: null,
    getInfo: null,
    isTouch: null,
  };
})();
