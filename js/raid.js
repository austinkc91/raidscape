// Raidscape — raid session state: timer, extraction progress, outcome.
(function () {
  const RS = window.RS = window.RS || {};
  const CFG = RS.CFG;

  function Raid(region, modifier) {
    region = region || (RS.Regions ? RS.Regions.get('isle') : null);
    modifier = modifier || (RS.Modifiers ? RS.Modifiers.get('standard') : null);
    this.region = region || null;
    this.modifier = modifier || null;
    const baseDur = region && region.duration ? region.duration : CFG.raidDuration;
    this.duration = Math.round(baseDur * (modifier ? modifier.durationMul : 1));
    this.timeLeft = this.duration;
    this.elapsed = 0;
    this.state = 'active'; // active | extracted | mia | killed
    this.kills = 0;
    this.damageDealt = 0;
    this.outcome = null;
    const zoneSrc = (region && region.zones) || RS.ZONES;
    const duration = this.duration;
    this.zones = zoneSrc.map(function (z) {
      const opensAfter = z.opensAfter || 0;
      const openAt = opensAfter > 0 ? opensAfter * duration : 0;
      return {
        id: z.id, code: z.code, name: z.name,
        x: z.x, y: z.y, radius: z.radius,
        progress: 0, inside: false, _dist: 0, _wasInside: false,
        opensAfter: opensAfter, openAt: openAt, open: openAt <= 0,
      };
    });
    this.activeZone = null; // zone currently extracting (highest progress)
    this.zone = null;       // zone used for a successful extraction
    this.distance = 0;      // world px travelled
    this._px = null;
    this._py = null;
  }

  // `indoor` is true while the raider is inside a dungeon interior: the
  // overworld extraction portals are not reachable, so progress decays and
  // no zone counts as active. Late portals still open on schedule (the timer
  // keeps running) and the raid can still end by death, timeout or extraction
  // once back outside.
  Raid.prototype.update = function (dt, player, indoor) {
    if (this.state !== 'active') return;
    this.elapsed += dt;
    this.timeLeft = Math.max(0, this.timeLeft - dt);

    if (this._px !== null) {
      this.distance += Math.hypot(player.x - this._px, player.y - this._py);
    }
    this._px = player.x;
    this._py = player.y;

    let top = null;
    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i];
      if (z.openAt > 0 && !z.open && this.elapsed >= z.openAt) z.open = true;
      z._wasInside = z.inside;
      if (indoor) {
        z._dist = 0;
        z.inside = false;
        z.progress = Math.max(0, z.progress - dt * CFG.extractDecay);
      } else {
        const d = Math.hypot(player.x - z.x, player.y - z.y);
        z._dist = d;
        // Late portals stay sealed until they open: no extraction progress can
        // accumulate while the ward is locked.
        z.inside = z.open && d <= z.radius - 8;
        if (z.inside) z.progress = Math.min(CFG.extractTime, z.progress + dt);
        else z.progress = Math.max(0, z.progress - dt * CFG.extractDecay);
      }
      if (z.progress > 0 && (!top || z.progress > top.progress)) top = z;
    }
    this.activeZone = top;

    if (!player.alive) {
      this.state = 'killed';
      this.outcome = 'killed';
      return;
    }
    if (top && top.progress >= CFG.extractTime) {
      this.state = 'extracted';
      this.outcome = 'extracted';
      this.zone = top;
      return;
    }
    if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      this.state = 'mia';
      this.outcome = 'mia';
    }
  };

  Raid.prototype.fail = function (reason) {
    if (this.state !== 'active') return;
    this.state = reason === 'killed' ? 'killed' : 'mia';
    this.outcome = this.state;
  };

  Raid.prototype.distanceMeters = function () {
    return this.distance * CFG.metersPerPx;
  };

  RS.Raid = Raid;
})();
