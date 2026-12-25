// Raidscape — Step 28: Discovery unlocks & extraction-earned spawn points.
// - Extraction portals start undiscovered under the fog until found in-world.
// - Discovering an extraction gate and extracting through it permanently unlocks
//   a nearby drop-in spawn point (including riskier frontier & hot-zone drops).
// - Computes and renders per-biome and region discovery progress on the full
//   world map atlas.
(function () {
  const RS = window.RS = window.RS || {};

  // Visual/fog discovery radius for extraction portals so gates reveal on the
  // minimap & atlas as soon as the raider spots them in-world.
  const EXTRACTION_DISCOVER_R = 380;

  // Canonical extraction zone id mapping so alternate region gate ids
  // (e.g. foundry ash/bellows/cinder, crypts bone/silent/sunken) unlock the
  // corresponding Whispering Woods / region spawn point.
  const ZONE_ALIASES = {
    north: 'north', ash: 'north', bone: 'north',
    east: 'east', bellows: 'east', silent: 'east',
    south: 'south', cinder: 'south', sunken: 'south',
    west: 'west',
    oldwood: 'oldwood',
    emberwatch: 'emberwatch',
    duskwood: 'duskwood',
    mirefen: 'mirefen',
  };

  function canonicalZoneId(zoneId) {
    if (!zoneId) return null;
    const k = String(zoneId);
    return ZONE_ALIASES[k] || k;
  }

  // 27g: may a non-extraction caller (legacy gate proximity in worldlife.js,
  // anything else) link `spawnId`? Only ids that name a real authored spawn
  // point may be linked at all — unknown ids are refused, never recorded.
  // Ungated spawns always pass. An extraction-gated spawn passes only when
  // an extraction of its canonical zone is recorded — or it was already
  // unlocked in a legacy save, which is never re-locked. onExtract records
  // the gate id/alias BEFORE linking the spawn, so the authored extraction
  // flow always passes this guard while walk-ups, discovery, death, timeout
  // and bogus ids cannot.
  function extractionRecordedFor(spawnId) {
    const list = (RS.SpawnPoints && RS.SpawnPoints.list) || [];
    let sp = null;
    for (let i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === spawnId) { sp = list[i]; break; }
    }
    if (!sp) return false;
    if (!sp.requiresExtraction) return true;
    if (RS.Save && RS.Save.isSpawnUnlocked && RS.Save.isSpawnUnlocked(sp.id)) return true;
    const cid = canonicalZoneId(sp.requiresExtraction);
    return !!(RS.Save && RS.Save.hasExtractedZone && RS.Save.hasExtractedZone(null, cid));
  }

  // Gate -> spawn binding for existing edge spawns.
  const EXISTING_GATE_SPAWNS = {
    north:   { zoneId: 'north',   gateName: 'Moon Gate',     unlockHint: 'Find & extract at Moon Gate to unlock' },
    south:   { zoneId: 'south',   gateName: 'Ashen Gate',    unlockHint: 'Find & extract at Ashen Gate to unlock' },
    west:    { zoneId: 'west',    gateName: 'Westwood Gate', unlockHint: 'Find & extract at Westwood Gate to unlock' },
    oldwood: { zoneId: 'oldwood', gateName: 'Oldwood Gate',  unlockHint: 'Find & extract at Oldwood Gate to unlock' },
  };

  // New extraction-unlocked spawn points (frontier & risky hot-zone drops).
  const NEW_EXTRACTION_SPAWNS = [
    {
      id: 'ext_east',
      name: 'Vesper Shrine Drop',
      short: 'Vesper Shrine',
      cat: 'edge',
      catLabel: 'Edge · frontier',
      tier: 'mid',
      zoneTier: 2,
      x: 22920,
      y: 8000,
      requiresExtraction: 'east',
      extractionGateName: 'Vesper Shrine',
      unlockHint: 'Find & extract at Vesper Shrine to unlock',
      desc: 'Eastern rim by Vesper Shrine · fast access to highland ore veins and frontier camps',
      hint: 'Frontier drop · Tier 2 camps, close to Vesper Shrine & Frostpeak approaches',
    },
    {
      id: 'ext_emberwatch',
      name: 'Emberwatch Outpost',
      short: 'Emberwatch',
      cat: 'hot',
      catLabel: 'Hot zone · risky',
      tier: 'hot',
      zoneTier: 3,
      x: 20920,
      y: 7260,
      requiresExtraction: 'emberwatch',
      extractionGateName: 'Emberwatch Gate',
      unlockHint: 'Find & extract at Emberwatch Gate to unlock',
      desc: 'Risky eastern staging point near Emberwatch Gate · straight into hot eastern camps',
      hint: 'Risky drop · Tier 3 hot frontier near Emberwatch Gate & Frostpeak Ridge',
    },
    {
      id: 'ext_duskwood',
      name: 'Duskwood Ridge',
      short: 'Duskwood',
      cat: 'hot',
      catLabel: 'Hot zone · risky',
      tier: 'hot',
      zoneTier: 3,
      x: 20140,
      y: 13720,
      requiresExtraction: 'duskwood',
      extractionGateName: 'Duskwood Gate',
      unlockHint: 'Find & extract at Duskwood Gate to unlock',
      desc: 'Deep south-eastern ridge near Duskwood Gate · close to Bloodfen & Silverwater',
      hint: 'Risky drop · Tier 3 deep woods drop near Duskwood Gate & rich southern loot',
    },
    {
      id: 'ext_mirefen',
      name: 'Mirefen Landing',
      short: 'Mirefen',
      cat: 'hot',
      catLabel: 'Hot zone · risky',
      tier: 'hot',
      zoneTier: 3,
      x: 15460,
      y: 14380,
      requiresExtraction: 'mirefen',
      extractionGateName: 'Mirefen Gate',
      unlockHint: 'Find & extract at Mirefen Gate to unlock',
      desc: 'Swamp landing beside Mirefen Gate · steps away from Bloodfen Barrow hot zones',
      hint: 'Risky drop · Tier 3 bog staging point right below Bloodfen Barrow',
    },
  ];

  // Register extraction-linked spawn requirements and new drops onto RS.SPAWN_POINTS.
  var registered = false;
  function registerExtractionSpawns() {
    if (!RS.SPAWN_POINTS || !RS.SpawnPoints) return;
    const list = RS.SPAWN_POINTS;

    // Bind the 4 existing gate-edge spawns to their extraction gates.
    for (let i = 0; i < list.length; i++) {
      const sp = list[i];
      const bind = sp && EXISTING_GATE_SPAWNS[sp.id];
      if (bind && !sp.requiresExtraction) {
        sp.requiresExtraction = bind.zoneId;
        sp.extractionGateName = bind.gateName;
        sp.unlockHint = bind.unlockHint;
      }
    }

    // Append the 4 new extraction-unlocked spawns (idempotent).
    for (let i = 0; i < NEW_EXTRACTION_SPAWNS.length; i++) {
      const nsp = NEW_EXTRACTION_SPAWNS[i];
      if (!RS.SpawnPoints.has(nsp.id)) {
        list.push(nsp);
      }
    }

    // Lookup helper: extraction zone id -> linked spawn point.
    RS.SpawnPoints.forExtraction = function (zoneId) {
      const cid = canonicalZoneId(zoneId);
      if (!cid) return null;
      for (let i = 0; i < list.length; i++) {
        if (list[i].requiresExtraction === cid) return list[i];
      }
      return null;
    };

    // Wrap isUnlocked so extraction-gated spawns require either a saved spawn
    // unlock or a saved extraction through their gate.
    const prevIsUnlocked = RS.SpawnPoints.isUnlocked;
    RS.SpawnPoints.isUnlocked = function (spOrId) {
      const sp = typeof spOrId === 'string' ? this.get(spOrId) : spOrId;
      if (!sp) return true;
      if (sp.requiresExtraction) {
        if (RS.Save && RS.Save.isSpawnUnlocked && RS.Save.isSpawnUnlocked(sp.id)) return true;
        if (RS.Save && RS.Save.hasExtractedZone && RS.Save.hasExtractedZone(null, sp.requiresExtraction)) return true;
        return false;
      }
      return prevIsUnlocked ? prevIsUnlocked.call(this, sp) : true;
    };

    // 27g: guard the unlock link itself. Legacy gate proximity
    // (worldlife.js checkSpawnUnlocks) unlocks ANY nearby spawn when the
    // player walks up to a gate, extraction-gated ones included: reaching
    // Moon Gate on foot unlocked 'north' before any extraction ran, so the
    // genuine extraction summary came up empty and "extraction unlocks the
    // linked spawn, once" was violated by discovery/visit alone. Refuse those
    // unlocks here (no banner, no save write); onExtract records the
    // zone/alias first, so the authored flow is unaffected.
    if (!registered && RS.Save && RS.Save.unlockSpawn) {
      registered = true;
      const prevUnlockSpawn = RS.Save.unlockSpawn;
      RS.Save.unlockSpawn = function (id) {
        if (!extractionRecordedFor(id)) return false;
        return prevUnlockSpawn.call(this, id);
      };
    }
  }

  // True once the player has discovered this extraction gate in the world (or
  // previously extracted through it).
  function isExtractionDiscovered(zoneId, regionId) {
    if (!zoneId) return false;
    if (!RS.Save) return false;
    const reg = regionId || 'isle';
    if (RS.Save.isDiscovered && RS.Save.isDiscovered('zone:' + reg + ':' + zoneId)) return true;
    if (RS.Save.hasExtractedZone && RS.Save.hasExtractedZone(reg, zoneId)) return true;
    const cid = canonicalZoneId(zoneId);
    if (cid && reg !== 'isle' && RS.Save.isDiscovered && RS.Save.isDiscovered('zone:isle:' + cid)) return true;
    if (cid && RS.Save.hasExtractedZone && RS.Save.hasExtractedZone(null, cid)) return true;
    return false;
  }

  // Called when a raid finishes with outcome === 'extracted'.
  // Records discovery + extraction through the portal and permanently unlocks
  // the linked spawn point if not yet unlocked.
  function onExtract(raid, world, summary) {
    if (!raid || !raid.zone || !raid.zone.id) return null;
    // 27g: only a genuine portal extraction may persist anything. main.js
    // calls this only for outcome === 'extracted', and raid.js sets BOTH
    // state and outcome to 'extracted' when the timer completes at a gate.
    // killed / timed-out (MIA) raids — or mismatched pairs handed in
    // directly — must never fabricate discovery, extraction records, unlocks
    // or summary entries. Reject before any save/state mutation.
    if (raid.outcome !== 'extracted' || raid.state !== 'extracted') return null;

    // Resolve the region from the live world (raid.region as fallback) and
    // require it to be an authored region: RS.Regions.get() falls back to
    // the first region for unknown ids, so membership must be checked with
    // Regions.has() instead of trusting the returned object.
    const regionSrc = (world && world.region) || (raid && raid.region) || null;
    let regionObj = null;
    let regionId = null;
    if (regionSrc) {
      const rid = typeof regionSrc === 'string' ? regionSrc : regionSrc.id;
      if (rid && RS.Regions && RS.Regions.has && RS.Regions.has(rid)) {
        regionObj = RS.Regions.get(rid);
        regionId = rid;
      }
    }
    if (!regionId) return null; // unknown/missing region: refuse, no writes

    const zoneId = raid.zone.id;
    // The gate must be authored in THIS region's own zone list. Alternate
    // gate ids (foundry bellows, crypts silent, ...) only count inside their
    // own region; passing one under another region must not fabricate the
    // canonical unlock there. Unknown zone ids are refused the same way.
    // Canonicalisation (ZONE_ALIASES) applies strictly after this check.
    const zones = (regionObj && regionObj.zones) || [];
    let authored = false;
    for (let i = 0; i < zones.length; i++) {
      if (zones[i] && zones[i].id === zoneId) { authored = true; break; }
    }
    if (!authored) return null;

    const cid = canonicalZoneId(zoneId);
    const discKey = 'zone:' + regionId + ':' + zoneId;
    const sp = (RS.SpawnPoints && RS.SpawnPoints.forExtraction)
      ? (RS.SpawnPoints.forExtraction(zoneId) || null) : null;
    const canPersist = !!(RS.Save && RS.Save.markDiscovered && RS.Save.recordExtractionZone &&
      RS.Save.unlockSpawn && RS.Save.getExtractedZones &&
      RS.Save.txBegin && RS.Save.txCommit && RS.Save.txAbort);
    if (!canPersist) return null; // no durable path: refuse instead of faking success

    // Full progression already recorded (own gate discovery, scoped + canonical
    // extraction keys, linked spawn unlocked): the repeat of a known extraction
    // stays a strict read-only no-op. Zero writes, zero mutations, summary
    // untouched. Checked from the RAW scoped keys ONLY: hasExtractedZone's
    // legacy bare-key fallback could report true from an old bare alias alone,
    // which must never short-circuit a save whose scoped/full keys are still
    // missing — those fall through to the transaction below, which repairs the
    // scoped keys exactly once (already-unlocked spawn yields no duplicate
    // reward/summary/unlock) and makes the next repeat a true zero-write no-op.
    const ezNow = RS.Save.getExtractedZones();
    if (RS.Save.isDiscovered(discKey) &&
        ezNow[regionId + ':' + zoneId] === true &&
        ezNow[zoneId] === true &&
        (!cid || cid === zoneId || (ezNow['isle:' + cid] === true && ezNow[cid] === true)) &&
        (!sp || RS.Save.isSpawnUnlocked(sp.id))) {
      return { regionId: regionId, zoneId: zoneId, unlockedSpawn: null };
    }

    // Durable atomic progression: discovery + scoped/full extraction keys +
    // canonical alias + linked spawn must land as ONE committed write. Any
    // commit failure (quota/private mode) rolls the exact profile back, so no
    // partial marker, no false unlockedSpawn and no summary entry can survive;
    // a retry after storage recovery then grants the whole set exactly once.
    let unlockedSpawn = null;
    let committed = false;
    RS.Save.txBegin();
    try {
      RS.Save.markDiscovered(discKey);
      RS.Save.recordExtractionZone(regionId, zoneId);
      if (cid && cid !== zoneId) RS.Save.recordExtractionZone('isle', cid);
      if (sp) {
        // Recorded above first, so the 27g extractionRecordedFor guard passes
        // for this genuine flow while walk-ups/discovery/death still cannot.
        if (RS.Save.unlockSpawn(sp.id)) unlockedSpawn = sp;
      }
      // Verify the ACTUAL expected state in memory before committing, from
      // the RAW scoped keys only: hasExtractedZone's legacy bare-key fallback
      // could report true from an old bare alias alone, so a no-op scoped
      // record must never commit a false success. Every marker this extraction
      // promises must really exist, or we abort.
      const ez = RS.Save.getExtractedZones();
      const memOk = RS.Save.isDiscovered(discKey) &&
        ez[regionId + ':' + zoneId] === true &&
        ez[zoneId] === true &&
        (!cid || cid === zoneId || (ez['isle:' + cid] === true && ez[cid] === true)) &&
        (!sp || RS.Save.isSpawnUnlocked(sp.id));
      committed = memOk && RS.Save.txCommit() === true;
    } catch (e) {
      committed = false;
    }
    if (!committed) {
      try { RS.Save.txAbort(); } catch (e) { /* snapshot restore is best-effort */ }
      return null; // no durable write: no unlock claim, no summary mutation
    }

    // Only a verified durable commit may report success or touch the summary.
    if (unlockedSpawn && summary) {
      if (!summary.unlockedSpawns) summary.unlockedSpawns = [];
      summary.unlockedSpawns.push({
        id: sp.id,
        name: sp.name,
        short: sp.short || sp.name,
        gateName: raid.zone.name || sp.extractionGateName || zoneId,
        tier: sp.tier || 'safe',
      });
      if (!summary.discoveries) summary.discoveries = [];
      summary.discoveries.push({
        name: sp.name,
        xp: 0,
        coins: 0,
        spawnUnlock: sp.short || sp.name,
        gateName: raid.zone.name || sp.extractionGateName || zoneId,
      });
    }

    return { regionId: regionId, zoneId: zoneId, unlockedSpawn: unlockedSpawn };
  }

  // ----------------------------------------- per-biome & region progress
  function escHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function biomeForPoint(x, y, biomes, world) {
    if(world?.continentProfile)return world.biomeAt(x,y);
    if (RS.Biomes && RS.Biomes.at) {
      const direct = RS.Biomes.at(x, y);
      if (direct && direct.id) return direct;
    }
    // Fallback for rim gates/points just outside biome polygons: nearest biome label.
    let best = null, bestD = Infinity;
    for (let i = 0; i < biomes.length; i++) {
      const b = biomes[i];
      if (!b || !b.label) continue;
      const d = Math.hypot(x - b.label[0], y - b.label[1]);
      if (d < bestD) { bestD = d; best = b; }
    }
    return best;
  }

  function computeBiomeProgress(world) {
    const biomes = world?.continentProfile ? world.biomes : (RS.Biomes && RS.Biomes.list) ? RS.Biomes.list : [];
    const places = (RS.Discovery && RS.Discovery.placesFor && world) ? RS.Discovery.placesFor(world) : [];
    const region = (world && world.region) || {};
    const regionId = region.id || 'isle';
    const regionName = region.name || 'The Whispering Woods';

    const byId = {};
    const list = [];
    for (let i = 0; i < biomes.length; i++) {
      const b = biomes[i];
      if (!b || !b.id) continue;
      const entry = {
        id: b.id,
        name: b.name || b.id,
        short: b.short || b.name || b.id,
        color: b.labelColor || '#9fdc8a',
        biomeDiscovered: !!(RS.Save && RS.Save.isDiscovered && RS.Save.isDiscovered('biome:' + b.id)),
        discovered: 0,
        total: 0,
        pct: 0,
        extractionsDiscovered: 0,
        extractionsUsed: 0,
        extractionsTotal: 0,
      };
      byId[b.id] = entry;
      list.push(entry);
    }

    let totalDisc = 0, totalPlaces = 0;
    let extDisc = 0, extTotal = 0, extUsed = 0;
    // Native continent worlds: earned local exit checklist reads ONLY the
    // exact region-scoped durable record (regionId + ':' + zoneId). Legacy
    // bare/foreign alias fallbacks (isExtractionDiscovered) must never leak
    // a same-named gate from another region into this local tally. Read-only:
    // no Save writes, no new flags, no unlock, no teleport.
    const native = !!(world && world.continentProfile);
    const ezScoped = (native && RS.Save && RS.Save.getExtractedZones)
      ? (RS.Save.getExtractedZones() || {}) : null;
    const gateChecklist = [];

    for (let i = 0; i < places.length; i++) {
      const p = places[i];
      const isDisc = !!(RS.Save && RS.Save.isDiscovered && RS.Save.isDiscovered(p.key));
      totalPlaces++;
      if (isDisc) totalDisc++;
      if (p.kind === 'extraction') {
        extTotal++;
        let known;
        if (native) {
          const used = ezScoped[regionId + ':' + p.id] === true;
          known = isDisc || used;
          if (used) extUsed++;
          if (known) gateChecklist.push({ id: p.id, name: p.name || p.id, used: used });
        } else {
          known = isDisc || isExtractionDiscovered(p.id, regionId);
        }
        if (known) extDisc++;
      }

      let bId = p.kind === 'biome' ? p.biomeId : null;
      if (!bId) {
        const b = biomeForPoint(p.x, p.y, biomes,world);
        bId = b ? b.id : null;
      }
      const row = bId ? byId[bId] : null;
      if (row) {
        row.total++;
        if (isDisc) row.discovered++;
        if (p.kind === 'extraction') {
          row.extractionsTotal++;
          let known;
          if (native) {
            const used = ezScoped[regionId + ':' + p.id] === true;
            known = isDisc || used;
            row.extractionsUsed = (row.extractionsUsed || 0) + (used ? 1 : 0);
          } else {
            known = isDisc || isExtractionDiscovered(p.id, regionId);
          }
          if (known) row.extractionsDiscovered++;
        }
      }
    }

    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      r.pct = r.total ? Math.round((r.discovered / r.total) * 100) : 0;
    }

    // Count extraction-linked spawns unlocked vs total.
    let extSpawnsUnlocked = 0, extSpawnsTotal = 0;
    const allSpawns = world?.continentProfile ? [] : RS.SPAWN_POINTS || [];
    for (let i = 0; i < allSpawns.length; i++) {
      const sp = allSpawns[i];
      if (!sp.requiresExtraction) continue;
      extSpawnsTotal++;
      if (RS.SpawnPoints && RS.SpawnPoints.isUnlocked && RS.SpawnPoints.isUnlocked(sp)) {
        extSpawnsUnlocked++;
      }
    }

    const prog = {
      regionId: regionId,
      regionName: regionName,
      regionalSpawn: world?.continentProfile ? world.region.spawn.name : null,
      discovered: totalDisc,
      total: totalPlaces,
      pct: totalPlaces ? Math.round((totalDisc / totalPlaces) * 100) : 0,
      extractionsDiscovered: extDisc,
      extractionsTotal: extTotal,
      spawnsUnlocked: extSpawnsUnlocked,
      spawnsTotal: extSpawnsTotal,
      biomes: list,
    };
    if (native) {
      prog.extractionsUsed = extUsed;
      prog.gateChecklist = gateChecklist;
    }
    return prog;
  }

  function renderBiomeProgressHtml(world) {
    const prog = computeBiomeProgress(world);
    if (!prog || !prog.biomes.length) return '';

    let html = '<div class="map-group su-biome-prog">';
    html += '<div class="map-group-head">' +
      '<span class="map-group-name">REGION &amp; BIOME PROGRESS</span>' +
      '<span class="map-group-count">' + prog.pct + '%</span>' +
    '</div>';

    html += '<div class="su-summary-pills">' +
      '<span class="su-pill" title="Find extraction portals in-world to reveal them on the map">Gates ' + prog.extractionsDiscovered + '/' + prog.extractionsTotal + '</span>' +
      (prog.regionalSpawn ? '<span class="su-pill su-pill-spawn">Regional entry: '+escHtml(prog.regionalSpawn)+'</span>' : '<span class="su-pill su-pill-spawn" title="Extract through discovered gates to permanently unlock nearby drop points">Gate Spawns ' + prog.spawnsUnlocked + '/' + prog.spawnsTotal + '</span>') +
    '</div>';

    // Native continent worlds only: earned local exit usage + known-gate
    // checklist (actual authored names; unknown gates stay absent, count only).
    if (prog.gateChecklist) {
      html += '<div class="su-summary-pills">' +
        '<span class="su-pill" title="Gates you have actually escaped through">Escapes ' + (prog.extractionsUsed || 0) + '/' + prog.extractionsTotal + '</span>' +
      '</div>';
      if (prog.gateChecklist.length) {
        html += '<div class="su-exit-checklist">';
        for (let i = 0; i < prog.gateChecklist.length; i++) {
          const g = prog.gateChecklist[i];
          html += '<div class="su-exit-row' + (g.used ? ' used' : '') + '">' +
            '<span class="su-exit-name">' + escHtml(g.name) + '</span>' +
            '<span class="su-exit-state">' + (g.used ? 'USED' : 'NOT YET USED') + '</span>' +
          '</div>';
        }
        html += '</div>';
      }
    }

    for (let i = 0; i < prog.biomes.length; i++) {
      const b = prog.biomes[i];
      const complete = b.total > 0 && b.discovered >= b.total;
      const unseen = !b.biomeDiscovered && b.discovered === 0;
      const barCol = b.color || '#9fdc8a';
      html += '<div class="su-biome-row' + (unseen ? ' unseen' : '') + (complete ? ' complete' : '') + '" title="' +
        escHtml(b.name + ': ' + b.discovered + '/' + b.total + ' discovered (' + b.pct + '%) · ' + b.extractionsDiscovered + '/' + b.extractionsTotal + ' gates') + '">' +
        '<div class="su-biome-top">' +
          '<span class="su-biome-dot" style="background:' + escHtml(barCol) + '"></span>' +
          '<span class="su-biome-name">' + escHtml(b.name) + '</span>' +
          '<span class="su-biome-cnt">' + (complete ? '✓ ' : '') + b.discovered + '/' + b.total + '</span>' +
        '</div>' +
        '<div class="su-biome-bar"><div class="su-biome-fill" style="width:' + b.pct + '%;background:' + escHtml(barCol) + '"></div></div>' +
      '</div>';
    }
    html += '</div>';
    return html;
  }

  function injectStyles() {
    if (typeof document === 'undefined' || document.getElementById('rs-spawnunlocks-css')) return;
    const style = document.createElement('style');
    style.id = 'rs-spawnunlocks-css';
    style.textContent = [
      '.su-biome-prog { margin-bottom: 8px; padding-bottom: 6px; border-bottom: 1px solid rgba(182,150,76,0.28); }',
      '.su-summary-pills { display: flex; gap: 6px; flex-wrap: wrap; padding: 3px 4px 6px; }',
      '.su-pill { font-size: 10px; font-weight: 700; letter-spacing: 0.03em; padding: 2px 6px; border-radius: 3px; background: rgba(143,228,160,0.14); border: 1px solid rgba(143,228,160,0.38); color: #bff2c8; }',
      '.su-pill-spawn { background: rgba(108,196,255,0.14); border-color: rgba(108,196,255,0.4); color: #b8e4ff; }',
      '.su-biome-row { padding: 3px 4px 4px; }',
      '.su-biome-row.unseen { opacity: 0.58; }',
      '.su-biome-top { display: flex; align-items: center; gap: 5px; font-size: 11px; line-height: 1.25; margin-bottom: 2px; }',
      '.su-biome-dot { width: 6px; height: 6px; border-radius: 50%; flex: 0 0 auto; box-shadow: 0 0 4px rgba(0,0,0,0.5); }',
      '.su-biome-name { flex: 1 1 auto; color: #f2e5c6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.su-biome-row.complete .su-biome-cnt { color: #9fe8a8; }',
      '.su-biome-cnt { flex: 0 0 auto; font-size: 10px; font-weight: 700; color: #cbb994; font-variant-numeric: tabular-nums; }',
      '.su-exit-checklist { padding: 1px 4px 4px; }',
      '.su-exit-row { display: flex; align-items: center; gap: 5px; font-size: 10px; line-height: 1.3; }',
      '.su-exit-name { flex: 1 1 auto; color: #f2e5c6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.su-exit-state { flex: 0 0 auto; font-weight: 700; letter-spacing: 0.03em; color: #cbb994; }',
      '.su-exit-row.used .su-exit-state { color: #9fe8a8; }',
      '.su-biome-bar { height: 4px; border-radius: 2px; background: rgba(20,14,8,0.72); border: 1px solid rgba(182,150,76,0.22); overflow: hidden; }',
      '.su-biome-fill { height: 100%; border-radius: 2px; transition: width 0.25s ease; }',
      '.drop-row.locked { opacity: 0.56; cursor: not-allowed; }',
      '.drop-row.locked:hover { background: rgba(60,48,34,0.35); }',
      '.drop-risk.locked { background: rgba(90,98,110,0.3); border-color: rgba(150,160,175,0.45); color: #c4ccd6; }',
      '@media (max-height: 500px) {',
      '  .su-biome-row { padding: 2px 3px 3px; }',
      '  .su-biome-top { font-size: 10px; }',
      '  .su-summary-pills { padding: 2px 3px 4px; gap: 4px; }',
      '  .su-pill { font-size: 9px; padding: 1px 5px; }',
      '}',
    ].join('\n');
    document.head.appendChild(style);
  }

  // Run registration immediately on script load.
  registerExtractionSpawns();
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', injectStyles);
    } else {
      injectStyles();
    }
  }

  RS.SpawnUnlocks = {
    EXTRACTION_DISCOVER_R: EXTRACTION_DISCOVER_R,
    canonicalZoneId: canonicalZoneId,
    isExtractionDiscovered: isExtractionDiscovered,
    onExtract: onExtract,
    computeBiomeProgress: computeBiomeProgress,
    renderBiomeProgressHtml: renderBiomeProgressHtml,
    registerExtractionSpawns: registerExtractionSpawns,
  };
})();
