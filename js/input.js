// Raidscape — unified input: keyboard + mouse aim (desktop), twin-stick touch.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;

  const STICK_RADIUS = 54;
  const DEAD = 0.14;
  const FIRE = 0.36;

  function syncTouchClass(input) {
    if (input.usedTouch) document.body.classList.add('touch-ui');
  }

  function makeStick() {
    return { active: false, id: null, ox: 0, oy: 0, x: 0, y: 0, dx: 0, dy: 0, mag: 0 };
  }

  function Input(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouse = { x: window.innerWidth / 2 + 90, y: window.innerHeight / 2, down: false };
    const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    this.usedTouch = coarse;
    this.mouseActive = !coarse;
    syncTouchClass(this);
    this.left = makeStick();
    this.right = makeStick();
    this.interactPressed = false;
    this.healPressed = false;
    this.packPressed = false;
    this.prayerPressed = false;
    this.touchSprint = false;
    this.sprintId = null;
    this.touchAttack = false;
    this.touchAttackTap = false;
    this.attackId = null;
    this.abilityQueue = [];
    this.forcedAim = null;   // debug/staging override (see main.debugTeleport)
    this._bind();
  }

  Input.prototype._bind = function () {
    const self = this;
    const canvas = this.canvas;

    // Hybrid devices (touch + mouse): reveal touch controls on first touch.
    window.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch' && !self.usedTouch) {
        self.usedTouch = true;
        syncTouchClass(self);
      }
    }, true);

    const MOVE_KEYS = {
      KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1,
      ArrowUp: 1, ArrowLeft: 1, ArrowDown: 1, ArrowRight: 1,
    };

    window.addEventListener('keydown', function (e) {
      if (MOVE_KEYS[e.code]) {
        self.keys.add(e.code);
        e.preventDefault();
      } else if (e.code === 'KeyE' && !e.repeat) {
        self.interactPressed = true;
      } else if (e.code === 'KeyH' && !e.repeat) {
        self.healPressed = true;
      } else if (e.code === 'KeyI' && !e.repeat) {
        self.packPressed = true;
      } else if (e.code === 'KeyP' && !e.repeat) {
        self.prayerPressed = true;
      } else if (e.code === 'Digit1' && !e.repeat) {
        self.queueAbility(RS.ABILITIES[0] && RS.ABILITIES[0].id);
      } else if (e.code === 'Digit2' && !e.repeat) {
        self.queueAbility(RS.ABILITIES[1] && RS.ABILITIES[1].id);
      } else if (e.code === 'Digit3' && !e.repeat) {
        self.queueAbility(RS.ABILITIES[2] && RS.ABILITIES[2].id);
      } else if (e.code === 'Digit4' && !e.repeat) {
        self.queueAbility(RS.ABILITIES[3] && RS.ABILITIES[3].id);
      } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        self.keys.add(e.code);
      }
    });
    window.addEventListener('keyup', function (e) {
      self.keys.delete(e.code);
    });
    window.addEventListener('blur', function () {
      self.keys.clear();
      self.releaseSticks();
      self.mouse.down = false;
      self.touchSprint = false;
      self.sprintId = null;
      self.touchAttack = false;
      self.touchAttackTap = false;
      self.attackId = null;
      self.abilityQueue.length = 0;
      self.prayerPressed = false;
      if (self._syncSprintBtn) self._syncSprintBtn();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        self.keys.clear(); self.releaseSticks(); self.mouse.down = false; self.touchSprint = false;
        self.sprintId = null; self.touchAttack = false; self.touchAttackTap = false; self.attackId = null;
        if (self._syncSprintBtn) self._syncSprintBtn();
      }
    });

    // --- Sprint orb (tap toggles sprint; Shift still holds on desktop) ---
    const sprintBtn = document.getElementById('btn-sprint');
    const syncSprintBtn = function () {
      if (!sprintBtn) return;
      sprintBtn.classList.toggle('armed', !!self.touchSprint);
      sprintBtn.setAttribute('aria-pressed', self.touchSprint ? 'true' : 'false');
    };
    self._syncSprintBtn = syncSprintBtn;
    if (sprintBtn) {
      let sawPointer = false;
      const toggleSprint = function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        self.touchSprint = !self.touchSprint;
        syncSprintBtn();
      };
      sprintBtn.addEventListener('pointerdown', function (e) {
        sawPointer = true;
        toggleSprint(e);
      });
      sprintBtn.addEventListener('click', function (e) {
        e.preventDefault();
        if (sawPointer) { sawPointer = false; return; }
        toggleSprint(e);
      });
    }

    // --- Touch attack button (hold to swing / cast) ---
    const attackBtn = document.getElementById('btn-attack');
    if (attackBtn) {
      attackBtn.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        e.stopPropagation();
        self.usedTouch = true;
        self.touchAttack = true;
        self.touchAttackTap = true;
        self.attackId = e.pointerId;
        try { attackBtn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      });
      const endAttack = function (e) {
        if (self.attackId === e.pointerId) {
          self.touchAttack = false;
          self.attackId = null;
        }
      };
      attackBtn.addEventListener('pointerup', endAttack);
      attackBtn.addEventListener('pointercancel', endAttack);
      attackBtn.addEventListener('lostpointercapture', endAttack);
    }

    // --- Mouse aim ---
    window.addEventListener('mousemove', function (e) {
      if (e.pointerType === 'touch') return;
      self.mouse.x = e.clientX;
      self.mouse.y = e.clientY;
      self.mouseActive = true;
    });
    canvas.addEventListener('mousedown', function (e) {
      if (e.button === 0) self.mouse.down = true;
    });
    window.addEventListener('mouseup', function (e) {
      if (e.button === 0) self.mouse.down = false;
    });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    // --- Touch twin-stick ---
    function assignStick(x) {
      const prefLeft = x < window.innerWidth * 0.5;
      if (prefLeft) {
        if (!self.left.active) return self.left;
        if (!self.right.active) return self.right;
      } else {
        if (!self.right.active) return self.right;
        if (!self.left.active) return self.left;
      }
      return null;
    }

    function onDown(e) {
      if (e.pointerType !== 'touch') return;
      e.preventDefault();
      self.usedTouch = true;
      self.mouseActive = false;
      syncTouchClass(self);
      const s = assignStick(e.clientX);
      if (!s) return;
      s.active = true;
      s.id = e.pointerId;
      s.ox = e.clientX; s.oy = e.clientY;
      s.x = e.clientX; s.y = e.clientY;
      s.dx = 0; s.dy = 0; s.mag = 0;
    }

    function onMove(e) {
      if (e.pointerType !== 'touch') return;
      const s = (self.left.id === e.pointerId) ? self.left : (self.right.id === e.pointerId ? self.right : null);
      if (!s) return;
      e.preventDefault();
      s.x = e.clientX; s.y = e.clientY;
      s.dx = s.x - s.ox;
      s.dy = s.y - s.oy;
      s.mag = Math.hypot(s.dx, s.dy);
    }

    function onUp(e) {
      if (e.pointerType !== 'touch') return;
      if (self.left.id === e.pointerId) self._clearStick(self.left);
      if (self.right.id === e.pointerId) self._clearStick(self.right);
    }

    canvas.addEventListener('pointerdown', onDown, { passive: false });
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  Input.prototype._clearStick = function (s) {
    s.active = false; s.id = null; s.dx = 0; s.dy = 0; s.mag = 0;
  };

  Input.prototype.releaseSticks = function () {
    this._clearStick(this.left);
    this._clearStick(this.right);
  };

  Input.prototype.reset = function () {
    this.keys.clear();
    this.releaseSticks();
    this.mouse.down = false;
    this.interactPressed = false;
    this.healPressed = false;
    this.packPressed = false;
    this.prayerPressed = false;
    this.touchSprint = false;
    this.sprintId = null;
    if (this._syncSprintBtn) this._syncSprintBtn();
    this.touchAttack = false;
    this.touchAttackTap = false;
    this.attackId = null;
    this.abilityQueue.length = 0;
    this.forcedAim = null;
  };

  Input.prototype.consumeInteract = function () {
    const v = this.interactPressed;
    this.interactPressed = false;
    return v;
  };

  Input.prototype.consumeHeal = function () {
    const v = this.healPressed;
    this.healPressed = false;
    return v;
  };

  Input.prototype.consumePack = function () {
    const v = this.packPressed;
    this.packPressed = false;
    return v;
  };

  Input.prototype.queueAbility = function (id) {
    if (!id) return;
    this.abilityQueue.push(id);
  };

  Input.prototype.consumeAbility = function () {
    if (this.abilityQueue.length === 0) return null;
    return this.abilityQueue.shift();
  };

  Input.prototype.consumePrayer = function () {
    const v = this.prayerPressed;
    this.prayerPressed = false;
    return v;
  };

  // Is the attack trigger held? Desktop: left mouse. Touch: right stick pushed
  // out, or the big Attack button held.
  Input.prototype.wantFire = function () {
    if (this.touchAttack) { this.touchAttackTap = false; return true; }
    if (this.touchAttackTap) { this.touchAttackTap = false; return true; }
    if (this.right.active && this.right.mag > STICK_RADIUS * FIRE) return true;
    if (!this.usedTouch || this.mouseActive) return this.mouse.down;
    return false;
  };

  // Normalised move vector (keyboard or left stick).
  Input.prototype.getMove = function () {
    let x = 0, y = 0;
    const k = this.keys;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) y -= 1;

    const s = this.left;
    if (s.active && s.mag > STICK_RADIUS * DEAD) {
      const m = Math.min(1, s.mag / STICK_RADIUS);
      const nx = s.dx / s.mag, ny = s.dy / s.mag;
      x += nx * m; y += ny * m;
    }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x: x, y: y };
  };

  // Returns desired aim angle, or null to fall back to movement direction.
  Input.prototype.getAim = function (player, cam, W, H) {
    if (this.forcedAim != null) return this.forcedAim;
    const r = this.right;
    if (r.active && r.mag > STICK_RADIUS * DEAD) {
      return Math.atan2(r.dy, r.dx);
    }
    if (!this.usedTouch || this.mouseActive) {
      const zoom = (cam && cam.zoom) || 1;
      const wx = cam.x + (this.mouse.x - W / 2) / zoom;
      const wy = cam.y + (this.mouse.y - H / 2) / zoom;
      return Math.atan2(wy - player.y, wx - player.x);
    }
    return null;
  };

  Input.prototype.isTouchUI = function () {
    return this.usedTouch;
  };

  // Sprint is held, not toggled: Shift on desktop, hold the SPRINT button on touch.
  Input.prototype.wantSprint = function () {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint;
  };

  RS.Input = Input;
  RS.INPUT_STICK_RADIUS = STICK_RADIUS;
})();
