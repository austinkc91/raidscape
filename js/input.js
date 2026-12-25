// Raidscape — unified input: keyboard + mouse aim (desktop), twin-stick touch.
(function () {
  const RS = window.RS = window.RS || {};
  const U = RS.U;

  const STICK_RADIUS = 54;
  const DEAD = 0.14;
  const FIRE = 0.36;
  // Press-drag deadzone for the Attack / spell buttons (px of thumb travel
  // before the drag starts aiming, so a sloppy tap still fires as a tap).
  const DRAG_DEAD = 12;

  function makeButtonAim() {
    return {
      active: false, id: null, kind: null, ability: null,
      ox: 0, oy: 0, cx: 0, cy: 0, dx: 0, dy: 0, mag: 0, engaged: false,
    };
  }

  function syncTouchClass(input) {
    if (input.usedTouch) document.body.classList.add('touch-ui');
  }

  function makeStick() {
    return { active: false, id: null, ox: 0, oy: 0, x: 0, y: 0, dx: 0, dy: 0, mag: 0 };
  }

  // Shared native contact acquisition: pick the stick a touch should drive
  // (preferred half first, other half as fallback). Used by the canvas
  // pointerdown path and by the deferred ground-label drag handoff.
  function assignStick(input, x) {
    const prefLeft = x < window.innerWidth * 0.5;
    if (prefLeft) {
      if (!input.left.active) return input.left;
      if (!input.right.active) return input.right;
    } else {
      if (!input.right.active) return input.right;
      if (!input.left.active) return input.left;
    }
    return null;
  }

  // Keys typed into a focused form field (bank search, settings sliders,
  // chat-like inputs) belong to that field, not the game: never preventDefault
  // and never route them to movement/abilities. Same for OS/browser modifier
  // shortcuts (cmd/ctrl/alt combos). Shift is unaffected (sprint modifier).
  function isFormFieldTarget(t) {
    if (!t) return false;
    var tag = t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (t.isContentEditable) return true;
    if (typeof t.closest === 'function') {
      try {
        return !!t.closest('input, textarea, select, [contenteditable]');
      } catch (err) { return false; }
    }
    return false;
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
    this.btnAim = makeButtonAim();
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
    // Pinch-to-zoom bookkeeping (touch): pointerId -> { x, y }.
    this.touchPts = new Map();
    // Deferred labels stay outside the native pinch/stick contacts.
    this._labelContacts = new Set();
    this._labelTap = null;
    this._pinch = { active: false, idA: null, idB: null, lastDist: 0 };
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
      if (e.metaKey || e.ctrlKey || e.altKey) return; // browser/OS shortcut
      // Focused editable fields keep their native key behavior (typing, slider
      // arrows, select navigation); gameplay hotkeys stay idle while they own
      // focus. Body/canvas focus is untouched.
      if (isFormFieldTarget(e.target) || isFormFieldTarget(document.activeElement)) return;
      if (MOVE_KEYS[e.code]) {
        self.keys.add(e.code);
        e.preventDefault();
      } else if (e.code === 'KeyE' && !e.repeat) {
        self.interactPressed = true;
      } else if (e.code === 'KeyH' && !e.repeat) {
        self.healPressed = true;
      } else if (e.code === 'KeyI' && !e.repeat) {
        self.packPressed = true;
      } else if (e.code === 'KeyN' && !e.repeat) {
        // Mount hotkey is N: M belongs to the world atlas (js/discovery.js
        // capture-intercepts M), so mount never competes with the map key.
        if (RS.Mounts && RS.Mounts.toggleMount) RS.Mounts.toggleMount();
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
      self._clearButtonDrag();
      self.mouse.down = false;
      self.touchSprint = false;
      self.sprintId = null;
      self.touchAttack = false;
      self.touchAttackTap = false;
      self.attackId = null;
      self.abilityQueue.length = 0;
      self.prayerPressed = false;
      // One-shot interact/heal/pack presses must not survive a resume either,
      // or js/loot.js consumes a stale press right after blur/return.
      self.interactPressed = false;
      self.healPressed = false;
      self.packPressed = false;
      self.touchPts.clear();
      self._clearLabelContacts();
      self._pinch.active = false; self._pinch.idA = null; self._pinch.idB = null;
      if (self._syncSprintBtn) self._syncSprintBtn();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        self.keys.clear(); self.releaseSticks(); self._clearButtonDrag(); self.mouse.down = false; self.touchSprint = false;
        self.sprintId = null; self.touchAttack = false; self.touchAttackTap = false; self.attackId = null;
        // Queued one-shot actions (same as the blur handler): pressing an
        // ability digit or prayer key just before the app backgrounds must
        // not fire after resume — iOS can keep the page visible-frozen rather
        // than blurring, so this handler is the only reset that runs.
        self.abilityQueue.length = 0;
        self.prayerPressed = false;
        self.interactPressed = false;
        self.healPressed = false;
        self.packPressed = false;
        self.touchPts.clear();
        self._clearLabelContacts();
        self._pinch.active = false; self._pinch.idA = null; self._pinch.idB = null;
        if (self._syncSprintBtn) self._syncSprintBtn();
      }
    });

    // Mouse-wheel zoom (desktop). Positive deltaY zooms out, negative zooms in.
    canvas.addEventListener('wheel', function (e) {
      if (RS.Scene3D && RS.Scene3D.ready) {
        e.preventDefault();
        let dy = e.deltaY;
        if (e.deltaMode === 1) dy *= 16;
        else if (e.deltaMode === 2) dy *= window.innerHeight || 800;
        RS.Scene3D.zoomBy(Math.exp(-dy * 0.0015));
      }
    }, { passive: false });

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

    // --- Touch attack button (hold to swing / cast; drag to aim) ---
    const attackBtn = document.getElementById('btn-attack');
    if (attackBtn) {
      attackBtn.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        e.stopPropagation();
        self.usedTouch = true;
        self.mouseActive = false;
        syncTouchClass(self);
        self.touchAttack = true;
        self.touchAttackTap = true;
        self.attackId = e.pointerId;
        self._startButtonDrag(e, 'attack', null, attackBtn);
        try { attackBtn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      });
      const endAttack = function (e) {
        if (self.attackId === e.pointerId) {
          self.touchAttack = false;
          self.attackId = null;
          if (self.btnAim.active && self.btnAim.id === e.pointerId) self._clearButtonDrag();
        }
      };
      attackBtn.addEventListener('pointerup', endAttack);
      attackBtn.addEventListener('pointercancel', endAttack);
      attackBtn.addEventListener('lostpointercapture', endAttack);
      // Fallback when setPointerCapture above fails (some WebViews/iOS
      // interrupt the capture): the release event never retargets to the
      // button, so a held attack would stick and keep firing paid shots.
      // Mirror endAttack at window level; it is guarded by attackId, so it
      // is a no-op for other pointers/ids, for an already-ended attack, and
      // harmless when the button listener already ran (event bubbles).
      window.addEventListener('pointerup', endAttack);
      window.addEventListener('pointercancel', endAttack);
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
    // Pinch-to-zoom: two touches that start close together zoom the 3D camera
    // instead of driving sticks. Touches that start far apart (the usual twin
    // sticks, left + right thumb) keep their stick behavior.
    const PINCH_MAX = 460;

    function onDown(e) {
      if (e.pointerType !== 'touch') return;
      e.preventDefault();
      self.usedTouch = true;
      self.mouseActive = false;
      syncTouchClass(self);
      self.touchPts.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (self.touchPts.size === 2) {
        let otherId = null, otherPt = null;
        self.touchPts.forEach(function (p, id) {
          if (id !== e.pointerId) { otherId = id; otherPt = p; }
        });
        if (otherPt) {
          const d = Math.hypot(e.clientX - otherPt.x, e.clientY - otherPt.y);
          if (d <= PINCH_MAX) {
            self._pinch.active = true;
            self._pinch.idA = otherId;
            self._pinch.idB = e.pointerId;
            self._pinch.lastDist = Math.max(1, d);
            self.releaseSticks();
            return;
          }
        }
      }
      if (self._pinch.active) return;

      const s = assignStick(self, e.clientX);
      if (!s) return;
      s.active = true;
      s.id = e.pointerId;
      s.ox = e.clientX; s.oy = e.clientY;
      s.x = e.clientX; s.y = e.clientY;
      s.dx = 0; s.dy = 0; s.mag = 0;
    }

    function onMove(e) {
      const b = self.btnAim;
      if (b.active && b.id === e.pointerId) {
        e.preventDefault();
        b.dx = e.clientX - b.ox;
        b.dy = e.clientY - b.oy;
        b.mag = Math.hypot(b.dx, b.dy);
        b.engaged = b.mag >= DRAG_DEAD / sensitivity();
        return;
      }
      if (e.pointerType !== 'touch') return;
      const pt = self.touchPts.get(e.pointerId);
      if (pt) { pt.x = e.clientX; pt.y = e.clientY; }
      if (self._pinch.active) {
        e.preventDefault();
        if (e.pointerId === self._pinch.idA || e.pointerId === self._pinch.idB) {
          const a = self.touchPts.get(self._pinch.idA);
          const c = self.touchPts.get(self._pinch.idB);
          if (a && c) {
            const d = Math.max(1, Math.hypot(a.x - c.x, a.y - c.y));
            const factor = d / self._pinch.lastDist;
            self._pinch.lastDist = d;
            if (RS.Scene3D && RS.Scene3D.ready) RS.Scene3D.zoomBy(factor);
          }
        }
        return;
      }
      const s = (self.left.id === e.pointerId) ? self.left : (self.right.id === e.pointerId ? self.right : null);
      if (!s) return;
      e.preventDefault();
      s.x = e.clientX; s.y = e.clientY;
      s.dx = s.x - s.ox;
      s.dy = s.y - s.oy;
      s.mag = Math.hypot(s.dx, s.dy);
    }

    function onUp(e) {
      const b = self.btnAim;
      if (b.active && b.id === e.pointerId) {
        if (e.type === 'pointerup' && b.kind === 'ability') {
          // Spell buttons cast on release: dragged direction if the thumb
          // moved past the deadzone, otherwise the normal facing/target cast.
          const aim = b.engaged ? Math.atan2(b.dy, b.dx) : null;
          self.queueAbility(b.ability, aim);
        }
        self._clearButtonDrag();
      }
      if (e.pointerType !== 'touch') return;
      self.touchPts.delete(e.pointerId);
      if (self._pinch.active && (e.pointerId === self._pinch.idA || e.pointerId === self._pinch.idB)) {
        self._pinch.active = false;
        self._pinch.idA = null;
        self._pinch.idB = null;
        self.releaseSticks();
        return;
      }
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

  // Latch the native stick to a live pointer contact. Common acquisition used
  // by the canvas onDown path and the deferred ground-label drag handoff; the
  // pointer is tracked in touchPts so the existing onMove/onUp own it from now.
  Input.prototype._acquireStick = function (pointerId, x, y) {
    const s = assignStick(this, x);
    if (!s) return null;
    s.active = true;
    s.id = pointerId;
    s.ox = x; s.oy = y;
    s.x = x; s.y = y;
    s.dx = 0; s.dy = 0; s.mag = 0;
    this.touchPts.set(pointerId, { x: x, y: y });
    return s;
  };

  // Check at label down as well as handoff. Releasing another control
  // mid-gesture must never turn a rejected label press into a tap or drag.
  Input.prototype._canStartLabelGesture = function () {
    return !this._labelContacts.size && !this.touchPts.size && !this._pinch.active &&
      !this.left.active && !this.right.active && !this.btnAim.active &&
      !this.touchAttack && this.attackId == null && !this.mouse.down;
  };

  // Scoped deferred entry for ground-label contacts (see js/lootvis.js): a
  // still-valid, unambiguous single left-half label contact that dragged past
  // the tap threshold is handed to the native stick with the same pointer ID
  // and original screen origin. Any other contact state (pinch, extra finger,
  // already-latched stick/button, right half) returns false so the caller can
  // simply drop the pending label tap without stealing existing controls.
  Input.prototype._handoffLabelDrag = function (pointerId, x, y) {
    if (x >= window.innerWidth * 0.5 || !this._canStartLabelGesture()) return false;
    return !!this._acquireStick(pointerId, x, y);
  };

  Input.prototype._clearLabelContacts = function () {
    this._labelContacts.clear();
    this._labelTap = null;
  };

  Input.prototype.releaseSticks = function () {
    this._clearStick(this.left);
    this._clearStick(this.right);
  };

  Input.prototype._startButtonDrag = function (e, kind, ability, node) {
    const b = this.btnAim;
    let cx = e.clientX, cy = e.clientY;
    if (node && node.getBoundingClientRect) {
      const r = node.getBoundingClientRect();
      cx = r.left + r.width / 2;
      cy = r.top + r.height / 2;
    }
    b.active = true;
    b.id = e.pointerId;
    b.kind = kind;
    b.ability = ability;
    b.ox = e.clientX; b.oy = e.clientY;
    b.cx = cx; b.cy = cy;
    b.dx = 0; b.dy = 0; b.mag = 0;
    b.engaged = false;
  };

  Input.prototype._clearButtonDrag = function () {
    const b = this.btnAim;
    b.active = false;
    b.id = null;
    b.kind = null;
    b.ability = null;
    b.dx = 0; b.dy = 0; b.mag = 0;
    b.engaged = false;
  };

  // Spell button press-and-drag (from js/ui.js touch spell buttons).
  Input.prototype.startAbilityDrag = function (id, node, e) {
    if (!id || !node || !e) return;
    this.usedTouch = true;
    this.mouseActive = false;
    syncTouchClass(this);
    this._startButtonDrag(e, 'ability', id, node);
    try { node.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  };

  Input.prototype.reset = function () {
    this.keys.clear();
    this.releaseSticks();
    this._clearButtonDrag();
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
    this.touchPts.clear();
    this._clearLabelContacts();
    this._pinch.active = false;
    this._pinch.idA = null;
    this._pinch.idB = null;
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

  Input.prototype.queueAbility = function (id, aim) {
    if (!id) return;
    this.abilityQueue.push({ id: id, aim: (typeof aim === 'number' && isFinite(aim)) ? aim : null });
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

  function sensitivity() {
    const s = RS.Save && RS.Save.data && RS.Save.data.settings;
    const v = s && typeof s.sensitivity === 'number' ? s.sensitivity : 1;
    return U.clamp(v, 0.4, 2.0);
  }

  // Is the attack trigger held? Desktop: left mouse. Touch: right stick pushed
  // out, or the big Attack button held / dragged.
  Input.prototype.wantFire = function () {
    if (this.touchAttack) { this.touchAttackTap = false; return true; }
    if (this.touchAttackTap) { this.touchAttackTap = false; return true; }
    if (this.right.active && this.right.mag > STICK_RADIUS * FIRE / sensitivity()) return true;
    if (!this.usedTouch || this.mouseActive) return this.mouse.down;
    return false;
  };

  // Normalised move vector (keyboard or left stick). Optional `cam` enables
  // the camera-relative transform: when cam.facingActive is true (stage2
  // Scene3D flips it only once the rendered 3D camera really uses the
  // orientation), screen axes are rotated into world axes via
  // cam.screenToWorldDir. While a movement gesture is latched
  // (cam.moveFrameYaw finite — main.js sets it from the left-stick / movement
  // key contact edge) the mapping uses that STABLE gesture frame instead of
  // the rotating camera yaw, so a held vector stays a straight world path with
  // no recursive feedback while the camera follows. Without it — or while the
  // flag is false — the legacy fixed-heading mapping is returned byte-identical.
  Input.prototype.getMove = function (cam) {
    let x = 0, y = 0;
    const k = this.keys;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) y -= 1;

    const s = this.left;
    if (s.active && s.mag > STICK_RADIUS * DEAD) {
      const m = Math.min(1, (s.mag / STICK_RADIUS) * sensitivity());
      const nx = s.dx / s.mag, ny = s.dy / s.mag;
      x += nx * m; y += ny * m;
    }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    if (cam && cam.facingActive && typeof cam.screenToWorldDir === 'function') {
      const v = cam.screenToWorldDir(x, y, cam.moveFrameYaw);
      x = v.x; y = v.y;
    }
    return { x: x, y: y };
  };

  // Returns desired aim angle, or null to fall back to movement direction.
  // Stick aims and the flat 2D fallback are rotated into world axes only when
  // the camera's rendered orientation is explicitly active; the desktop
  // Scene3D.screenToWorld raycast is a real 3D pick and stays untouched.
  Input.prototype.getAim = function (player, cam, W, H) {
    if (this.forcedAim != null) return this.forcedAim;
    const rel = function (dx, dy) {
      if (cam && cam.facingActive && typeof cam.screenToWorldDir === 'function') {
        const v = cam.screenToWorldDir(dx, dy);
        return { x: v.x, y: v.y };
      }
      return { x: dx, y: dy };
    };
    const r = this.right;
    if (r.active && r.mag > STICK_RADIUS * DEAD) {
      const v = rel(r.dx, r.dy);
      return Math.atan2(v.y, v.x);
    }
    const b = this.btnAim;
    if (b.active && b.engaged) {
      const v = rel(b.dx, b.dy);
      return Math.atan2(v.y, v.x);
    }
    if (!this.usedTouch || this.mouseActive) {
      // 3D: raycast the cursor to the ground spot under it. Fall back to the
      // flat 2D camera mapping if the 3D scene isn't available.
      let wx, wy;
      if (RS.Scene3D && RS.Scene3D.ready) {
        const hit = RS.Scene3D.screenToWorld(this.mouse.x, this.mouse.y);
        if (hit) { wx = hit.x; wy = hit.y; }
      }
      if (wx === undefined) {
        const zoom = (cam && cam.zoom) || 1;
        const v = rel(this.mouse.x - W / 2, this.mouse.y - H / 2);
        wx = cam.x + v.x / zoom;
        wy = cam.y + v.y / zoom;
      }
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
