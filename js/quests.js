// Raidscape — OSRS-style Hub Town NPCs, Quest Journal, Slayer Master & Hub Shops.
(function () {
  const RS = window.RS = window.RS || {};

  // --------------------------------------------------------- Hub Town NPCs
  const NPCS = [
    {
      id: 'banker',
      name: 'Banker Aldric',
      short: 'Aldric',
      role: 'Banker',
      icon: 'crate',
      accent: '#f0b85a',
      greeting: 'Good day, adventurer. Welcome to the Bank of Haven Crossing.',
      dialogue: [
        'Every coin, blade, and rune you extract from the wilds rests safely in our iron-bound vaults.',
        'Remember: only what you equip in your Loadout is risked on a raid. Leave spare gear and XP lamps here until you need them.',
      ],
      actionLabel: 'Open Bank Vault',
      actionTab: 'stash',
    },
    {
      id: 'shopkeeper',
      name: 'Shopkeeper Bramble',
      short: 'Bramble',
      role: 'General & Rune Shop',
      icon: 'coin',
      accent: '#ffd166',
      greeting: 'Step up, step up! Fresh runes, sharp steel, and fair coin for raid salvage.',
      dialogue: [
        'Need a spare hatchet, a pocket of Fire Runes, or a hot trout before you head past the gate? I stock the lot.',
        'Bring back extra loot from the woods and I will buy it off your hands for crisp gold pieces.',
      ],
      actionLabel: 'Browse Wares',
      modal: 'shop',
    },
    {
      id: 'smith',
      name: 'Smith Thoren',
      short: 'Thoren',
      role: 'Master Smith',
      icon: 'skill_smithing',
      accent: '#ff8a4c',
      greeting: 'The anvil is hot and the bellows are singing. What are we forging today?',
      dialogue: [
        'Bring me iron bars, rune ore, and silver thread from your raids and we will turn them into proper plate and blades.',
        'Higher Smithing and Crafting levels unlock sturdier metal tiers — and if you reach Frostpeak, come ask me about the old forge.',
      ],
      actionLabel: 'Open Workbench',
      actionTab: 'craft',
    },
    {
      id: 'archivist',
      name: 'Archivist Elara',
      short: 'Elara',
      role: 'Quest Giver',
      icon: 'scroll',
      accent: '#7cc6ff',
      greeting: 'Ah, a capable raider! The island keeps its secrets, and I have commissions that need brave hands.',
      dialogue: [
        'Red titles in your Quest Journal are untouched commissions, yellow are underway, and green are etched into legend.',
        'Complete quests for Quest Points, antique XP lamps, unique relics, and attuned Waystone teleports.',
      ],
      actionLabel: 'Open Quest Journal',
      modal: 'quests',
    },
    {
      id: 'captain',
      name: 'Captain Garrick',
      short: 'Garrick',
      role: 'Watch Commander',
      icon: 'shield',
      accent: '#9fe6b8',
      greeting: 'Keep your blade keen, raider. Goblins and warlords are pressing the outer roads again.',
      dialogue: [
        'My scouts cannot hold Oldwood and the southern roads alone. Check the Quest Journal for Watch bounties.',
        'Bring down the Goblin Warlord and I will see you rewarded with silver steel from the Watch armory.',
      ],
      actionLabel: 'View Watch Quests',
      modal: 'quests',
    },
    {
      id: 'slayer',
      name: 'Slayer Master Vael',
      short: 'Vael',
      role: 'Slayer Master',
      icon: 'skill_slayer',
      accent: '#e07a5f',
      greeting: 'The Order of the Silver Fang does not hunt for coin alone. Ready for a Slayer assignment?',
      dialogue: [
        'Take a Slayer task and every matching monster you fell inside a raid grants Slayer XP and pushes you toward Slayer Points.',
        'Higher Slayer levels deal bonus damage against your assigned foes — and my reward shop carries the famed Slayer Helm.',
      ],
      actionLabel: 'Open Slayer Panel',
      modal: 'slayer',
    },
  ];

  // --------------------------------------------------------- Quests (7 multi-step)
  // Step kinds:
  //   kill_kind:    { id, kind: 'kill_kind', enemyKind, label, goal }
  //   kill_named:   { id, kind: 'kill_named', enemyKind, label, goal: 1 }
  //   reach_loc:    { id, kind: 'reach_loc', x, y, r, locName, label, goal: 1 }
  //   extract_item: { id, kind: 'extract_item', itemIds: [...], label, goal }
  //   extract_any:  { id, kind: 'extract_any', label, goal: 1 }
  const QUESTS = [
    {
      id: 'cooks_provision',
      title: "The Cook's Provision",
      difficulty: 'Novice',
      points: 1,
      giverId: 'shopkeeper',
      giverName: 'Shopkeeper Bramble',
      summary: 'Scout Silverwater Dock and bring back fresh trout for Haven Crossing.',
      dialogue: {
        intro: "My stew pot is dry and half the Watch is grumbling! Head down to Silverwater Dock on the southern shore, cast a line or raid a larder, and extract with 2 Silverwater Trout.",
        inProgress: "Still waiting on that fish, friend. Visit Silverwater Dock and extract with 2 Raw or Cooked Trout.",
        complete: "Splendid catch! That will keep Haven Crossing fed for a week. Take this gold, an antique XP lamp, and my map to the Silverwater Waystone!",
      },
      steps: [
        { id: 'visit_dock', kind: 'reach_loc', x: 18500, y: 14830, r: 480, locName: 'Silverwater Dock', label: 'Reach Silverwater Dock', goal: 1 },
        { id: 'extract_trout', kind: 'extract_item', itemIds: ['fish', 'cooked_trout'], label: 'Extract with 2 Silverwater Trout', goal: 2 },
      ],
      rewards: {
        coins: 150,
        items: [{ id: 'xp_lamp_small', count: 1 }],
        xp: [{ skill: 'fishing', amount: 250 }],
        waystone: 'ws_lake',
        waystoneName: 'Silverwater Waystone',
      },
    },
    {
      id: 'goblin_diplomacy',
      title: 'Goblin Diplomacy of Oldwood',
      difficulty: 'Novice',
      points: 1,
      giverId: 'captain',
      giverName: 'Captain Garrick',
      summary: 'Drive Crypt Goblins off the Oldwood road, inspect the Watchtower, and salvage Iron Bars.',
      dialogue: {
        intro: "Crypt Goblins have been raiding supply carts north-west of Haven. Thin their ranks by 8, check the Oldwood Watchtower, and extract with 3 Iron Bars for repairs.",
        inProgress: "The Oldwood road is still crawling with goblins. Slay 8, reach Oldwood Watchtower, and bring back 3 Iron Bars.",
        complete: "Fine work! The Watchtower signal is clear and the carts can roll again. Wear the Wayfarer's Signet with pride — and use the Lumber Waystone anytime.",
      },
      steps: [
        { id: 'kill_goblins', kind: 'kill_kind', enemyKind: 'goblin', label: 'Slay 8 Crypt Goblins', goal: 8 },
        { id: 'reach_oldwood', kind: 'reach_loc', x: 4600, y: 1500, r: 480, locName: 'Oldwood Watchtower', label: 'Reach Oldwood Watchtower', goal: 1 },
        { id: 'extract_iron', kind: 'extract_item', itemIds: ['scrap_metal'], label: 'Extract with 3 Iron Bars', goal: 3 },
      ],
      rewards: {
        coins: 300,
        items: [{ id: 'xp_lamp_small', count: 1 }, { id: 'ring_wayfarer', count: 1 }],
        xp: [{ skill: 'attack', amount: 200 }, { skill: 'agility', amount: 150 }],
        waystone: 'ws_lumber',
        waystoneName: 'Lumber Village Waystone',
      },
    },
    {
      id: 'bones_graveyard',
      title: 'Bones of the Graveyard',
      difficulty: 'Intermediate',
      points: 2,
      giverId: 'slayer',
      giverName: 'Slayer Master Vael',
      summary: 'Purge restless Crypt Skeletons, consecrate the Marsh Shrine, and recover a Soul Gem.',
      dialogue: {
        intro: "The dead will not stay buried near the western ossuary. Shatter 12 Crypt Skeletons, reach the Shrine of the Marsh, and extract with a Soul Gem so I can attune the Ossuary Waystone.",
        inProgress: "Twelve skeletons, the Shrine of the Marsh, and one Soul Gem extracted safely. Do not let the dead outlast you.",
        complete: "The Silver Fang salutes you. With this Soul Gem, the Witchlight Ossuary Waystone is attuned to your compass — and these Slayer Points are yours.",
      },
      steps: [
        { id: 'kill_skels', kind: 'kill_kind', enemyKind: 'skeleton', label: 'Slay 12 Crypt Skeletons', goal: 12 },
        { id: 'reach_marsh', kind: 'reach_loc', x: 7600, y: 10200, r: 480, locName: 'Shrine of the Marsh', label: 'Reach Shrine of the Marsh', goal: 1 },
        { id: 'extract_gem', kind: 'extract_item', itemIds: ['soul_gem'], label: 'Extract with 1 Soul Gem', goal: 1 },
      ],
      rewards: {
        coins: 500,
        items: [{ id: 'xp_lamp_medium', count: 1 }],
        xp: [{ skill: 'slayer', amount: 400 }],
        slayerPoints: 15,
        waystone: 'ws_ossuary',
        waystoneName: 'Witchlight Ossuary Waystone',
      },
    },
    {
      id: 'forge_frostpeak',
      title: 'Forge of the Frostpeak',
      difficulty: 'Intermediate',
      points: 2,
      giverId: 'smith',
      giverName: 'Smith Thoren',
      summary: 'Scout Frostpeak Watchtower, shatter Stone Golems, and extract rich Rune Ore.',
      dialogue: {
        intro: "The finest ore on this island sleeps beneath Frostpeak, guarded by ancient Stone Golems. Reach Frostpeak Watchtower, break 3 Stone Golems, and extract with 4 Rune Ore.",
        inProgress: "Frostpeak is cold and those golems hit like anvils. Bring me 4 Rune Ore after reaching the watchtower and breaking 3 golems.",
        complete: "By the dwarven hammers, look at the gleam on that Rune Ore! Take this Medium XP Lamp and my Frostpeak Pass Waystone key.",
      },
      steps: [
        { id: 'reach_frostpeak', kind: 'reach_loc', x: 17600, y: 2500, r: 480, locName: 'Frostpeak Watchtower', label: 'Reach Frostpeak Watchtower', goal: 1 },
        { id: 'kill_golems', kind: 'kill_kind', enemyKind: 'golem', label: 'Defeat 3 Stone Golems', goal: 3 },
        { id: 'extract_ore', kind: 'extract_item', itemIds: ['ore'], label: 'Extract with 4 Rune Ore', goal: 4 },
      ],
      rewards: {
        coins: 750,
        items: [{ id: 'xp_lamp_medium', count: 1 }],
        xp: [{ skill: 'smithing', amount: 350 }, { skill: 'mining', amount: 350 }],
        waystone: 'ws_frostpeak',
        waystoneName: 'Frostpeak Pass Waystone',
      },
    },
    {
      id: 'webs_mire',
      title: 'Webs of the Mire',
      difficulty: 'Intermediate',
      points: 2,
      giverId: 'archivist',
      giverName: 'Archivist Elara',
      summary: 'Clear Giant Spiders and Hollow Wraiths from Mirebog and survey the Drowned Titan.',
      dialogue: {
        intro: "My survey expedition into Mirebog turned back in terror. Clear 10 Giant Spiders and 6 Hollow Wraiths, then reach the Drowned Titan so I can finish the southern charts.",
        inProgress: "Keep a torch lit in Mirebog: 10 Giant Spiders, 6 Hollow Wraiths, and the Drowned Titan still await.",
        complete: "Incredible field notes! Take the Slayer's Talisman from our archive vault — and the Mirebog Shrine Waystone is now open to you.",
      },
      steps: [
        { id: 'kill_spiders', kind: 'kill_kind', enemyKind: 'spider', label: 'Slay 10 Giant Spiders', goal: 10 },
        { id: 'kill_wraiths', kind: 'kill_kind', enemyKind: 'wraith', label: 'Banish 6 Hollow Wraiths', goal: 6 },
        { id: 'reach_titan', kind: 'reach_loc', x: 4300, y: 12700, r: 520, locName: 'The Drowned Titan', label: 'Reach The Drowned Titan', goal: 1 },
      ],
      rewards: {
        coins: 800,
        items: [{ id: 'xp_lamp_medium', count: 1 }, { id: 'amulet_slayer', count: 1 }],
        xp: [{ skill: 'magic', amount: 350 }, { skill: 'herblore', amount: 250 }],
        waystone: 'ws_mirebog',
        waystoneName: 'Mirebog Shrine Waystone',
      },
    },
    {
      id: 'warlords_crown',
      title: "The Goblin Warlord's Crown",
      difficulty: 'Experienced',
      points: 3,
      giverId: 'captain',
      giverName: 'Captain Garrick',
      summary: 'Track down and slay the named boss Goblin Warlord, then extract alive.',
      dialogue: {
        intro: "A brutal Goblin Warlord is rallying warbands in the deep woods. Hunt him down, end his reign, and extract back to Haven Crossing alive. Succeed and the Cryptbane Silverblade is yours.",
        inProgress: "The Goblin Warlord still prowls the boss lairs. Bring him down and extract safely to claim your reward.",
        complete: "You actually felled the Warlord! Haven Crossing owes you a debt in steel and gold. Wield the Cryptbane Silverblade with honor!",
      },
      steps: [
        { id: 'kill_warlord', kind: 'kill_named', enemyKind: 'goblin_warlord', label: 'Slay the Goblin Warlord', goal: 1 },
        { id: 'extract_alive', kind: 'extract_any', label: 'Extract safely from a raid', goal: 1 },
      ],
      rewards: {
        coins: 1500,
        items: [{ id: 'xp_lamp_large', count: 1 }, { id: 'blade_cryptbane', count: 1 }],
        xp: [{ skill: 'strength', amount: 650 }, { skill: 'defence', amount: 450 }],
      },
    },
    {
      id: 'lich_phylactery',
      title: "The Lich's Phylactery",
      difficulty: 'Master',
      points: 4,
      giverId: 'archivist',
      giverName: 'Archivist Elara',
      summary: 'Break the Ash Cultists, defeat the Lich of the Hollow, and extract 2 Soul Gems.',
      dialogue: {
        intro: "Dark chanting echoes from Reliquary Fen. Cut down 8 Ash Cultists, defeat the Lich of the Hollow himself, and extract with 2 Soul Gems to seal his phylactery forever.",
        inProgress: "The Lich's curse still hangs over the isle. Defeat 8 Ash Cultists, fell the Lich of the Hollow, and extract 2 Soul Gems.",
        complete: "You have shattered the Lich's grip on the island! Accept the Adventurer's Cloak, a Large XP Lamp, and the Reliquary Sanctum Waystone.",
      },
      steps: [
        { id: 'kill_cultists', kind: 'kill_kind', enemyKind: 'cultist', label: 'Slay 8 Ash Cultists', goal: 8 },
        { id: 'kill_lich', kind: 'kill_named', enemyKind: 'lich', label: 'Defeat the Lich of the Hollow', goal: 1 },
        { id: 'extract_gems', kind: 'extract_item', itemIds: ['soul_gem'], label: 'Extract with 2 Soul Gems', goal: 2 },
      ],
      rewards: {
        coins: 2500,
        items: [{ id: 'xp_lamp_large', count: 1 }, { id: 'cape_quest', count: 1 }],
        xp: [{ skill: 'magic', amount: 900 }, { skill: 'slayer', amount: 700 }],
        slayerPoints: 25,
        waystone: 'ws_reliquary',
        waystoneName: 'Reliquary Sanctum Waystone',
      },
    },
    {
      // Veilbound Expeditions — opening chapter. Opt-in narrative commission;
      // sites are the real Druid Circle (2600,5800) and Whispering Obelisk
      // (5800,1800) in the haven world. The `requires` chain enforces the
      // circle → obelisk → alive-extraction order; rewards are deliberately
      // small: 1 QP, 180 gp, one small XP lamp — no waystone, no stat bonus.
      id: 'borrowed_dawn_lanterns',
      title: 'Lanterns Beneath the Pines',
      difficulty: 'Novice',
      points: 1,
      giverId: 'archivist',
      giverName: 'Archivist Elara',
      summary: 'Veilbound Expeditions chapter I — trace borrowed dawn-light from the Druid Circle to the Whispering Obelisk, in order, and extract alive.',
      dialogue: {
        intro: "My lanterns gutter at dawn, and the pines along the old ward-line are drinking light that was never theirs. This is Veilbound work — borrowed dawn-light, bleeding out of the Druid Circle and draining toward the Whispering Obelisk. Walk the line in order: the circle first, then the obelisk, and come back to me alive. I will not archive another missing expedition.",
        inProgress: "The ward-line still hums out of order: the Druid Circle first, then the Whispering Obelisk, and only then a safe extraction. Borrowed light must be walked home the right way round.",
        complete: "You traced the drain-line in order and carried the story back in one piece. The archive owes you — take these coins and a small lamp; its flame remembers the dawn you gave back. No ward-stone is yours for this, and no power but the truth of it.",
      },
      steps: [
        { id: 'visit_circle', kind: 'reach_loc', x: 2600, y: 5800, r: 480, locName: 'Druid Circle', label: 'Reach the Druid Circle', goal: 1 },
        { id: 'visit_obelisk', kind: 'reach_loc', x: 5800, y: 1800, r: 480, requires: 'visit_circle', locName: 'Whispering Obelisk', label: 'Reach the Whispering Obelisk', goal: 1 },
        { id: 'extract_alive', kind: 'extract_any', requires: 'visit_obelisk', label: 'Extract safely from a raid', goal: 1 },
      ],
      rewards: {
        coins: 180,
        items: [{ id: 'xp_lamp_small', count: 1 }],
      },
    },
    {
      // Veilbound Expeditions — second chapter. Gated on the actual
      // predecessor (Lanterns Beneath the Pines) via `requiresQuest`; the
      // gate is definition-level only, so the save schema is unchanged. The
      // `requires` chain enforces Hermit's Hut → Sunken Watchtower →
      // alive-extraction order at the real haven-world sites; the existing
      // legacy-location authority guard keeps foreign/continent worlds from
      // satisfying these coordinates. Rewards deliberately small: 2 QP,
      // 350 gp, one small XP lamp — no waystone, no stat bonus.
      id: 'borrowed_dawn_drowned_bell',
      title: 'The Drowned Bell',
      difficulty: 'Novice',
      points: 2,
      requiresQuest: 'borrowed_dawn_lanterns',
      giverId: 'archivist',
      giverName: 'Archivist Elara',
      summary: 'Veilbound Expeditions chapter II — follow the drowned bell-signal from the Hermit\u2019s Hut to the Sunken Watchtower, in order, and extract alive.',
      dialogue: {
        intro: "The lanterns you carried home are still ringing in my ears — and beneath the water off the Sunken Coast, a bell that drowned a century ago has begun to ring green again. The hermit at Hermit's Hut was the last to see pilgrim Eirin walk into the tide. Climb the Sunken Watchtower and read her last signal: the hut first, the tower second, and come back to me alive. I will not grieve a second pilgrim.",
        inProgress: "The bell still rings green beneath the water. The Hermit's Hut first, then the Sunken Watchtower, and only then a safe extraction — Eirin's last signal must be walked home in order.",
        complete: "Green light under the water, and Eirin's name finally at rest in the archive. You gave a drowned bell its silence back. Take these coins and a small lamp — its flame never gutters near the tide. No ward-stone for this work, only the truth of it, filed.",
      },
      steps: [
        { id: 'visit_hermit', kind: 'reach_loc', x: 2200, y: 8800, r: 480, locName: "Hermit's Hut", label: 'Reach the Hermit\u2019s Hut', goal: 1 },
        { id: 'visit_tower', kind: 'reach_loc', x: 2400, y: 13400, r: 480, requires: 'visit_hermit', locName: 'Sunken Watchtower', label: 'Reach the Sunken Watchtower', goal: 1 },
        { id: 'extract_alive', kind: 'extract_any', requires: 'visit_tower', label: 'Extract safely from a raid', goal: 1 },
      ],
      rewards: {
        coins: 350,
        items: [{ id: 'xp_lamp_small', count: 1 }],
      },
    },
    {
      // Veilbound Expeditions — the Lantern Oath fork. Two mutually
      // exclusive visible chapters (Garrick's beacon vs Elara's memory),
      // both gated on The Drowned Bell via `requiresQuest` and both tagged
      // with the same `fork` group. Accepting one is an atomic, durable
      // decision: startQuest refuses the sibling afterwards (before any
      // transaction opens, so a refused start is a pure no-op), and
      // maxQuestPoints counts the fork once. Definition-level only — the
      // save schema is unchanged and ordinary old quests are untouched.
      id: 'borrowed_dawn_break_beacon',
      title: 'Break the Dawn Beacon',
      difficulty: 'Novice',
      points: 2,
      requiresQuest: 'borrowed_dawn_drowned_bell',
      fork: 'lantern_oath',
      giverId: 'captain',
      giverName: 'Captain Garrick',
      summary: 'Lantern Oath, Garrick\u2019s vow — raise the Whispering Obelisk against the Ash cult, cut down 2 cultists at its foot, and extract alive.',
      dialogue: {
        intro: "The Drowned Bell is silent, and that silence is borrowed. The Whispering Obelisk on the high plain is the old dawn-beacon — and Ash cultists have learned to whisper its name. Climb to the obelisk, cut down 2 of its cultists at the foot, and extract alive. Swear the oath to me, and no other keeper will hear it: the beacon has one flame, and it is mine to guard.",
        inProgress: "The obelisk still whispers, and its cultists still gather. Climb to it, cut down 2 of them at its foot, and come back alive. The beacon waits on your steel, not your words.",
        complete: "Green whispering silenced, two cultists at the obelisk's foot, and you walked out alive. The dawn-beacon burns under my watch again. Take the coins and the medium lamp — rub it and remember whose oath broke the dark first.",
      },
      steps: [
        { id: 'visit_obelisk', kind: 'reach_loc', x: 5800, y: 1800, r: 480, locName: 'Whispering Obelisk', label: 'Reach the Whispering Obelisk', goal: 1 },
        { id: 'kill_cultists', kind: 'kill_kind', enemyKind: 'cultist', requires: 'visit_obelisk', label: 'Cut down Ash Cultists at the obelisk', goal: 2 },
        { id: 'extract_alive', kind: 'extract_any', requires: 'kill_cultists', label: 'Extract safely from a raid', goal: 1 },
      ],
      rewards: {
        coins: 500,
        items: [{ id: 'xp_lamp_medium', count: 1 }],
      },
    },
    {
      // The other side of the Lantern Oath fork — see borrowed_dawn_break_beacon.
      // Mutually exclusive with Garrick's vow: same `fork` group, equal
      // 2 QP / 500 gp / medium lamp, decided atomically at first acceptance.
      id: 'borrowed_dawn_remember_light',
      title: 'Remember the Light',
      difficulty: 'Novice',
      points: 2,
      requiresQuest: 'borrowed_dawn_drowned_bell',
      fork: 'lantern_oath',
      giverId: 'archivist',
      giverName: 'Archivist Elara',
      summary: 'Lantern Oath, Elara\u2019s vow — walk the old ward-line from the Druid Circle to the Whispering Obelisk, in order, and extract alive.',
      dialogue: {
        intro: "Garrick wants a beacon; I want a memory. The Druid Circle still holds the first dawn-light, and the Whispering Obelisk drank it a century ago. Walk the ward-line the old way — the circle first, then the obelisk — and extract alive, so the archive can write it down. Swear the oath to me and the oath is sealed: the lantern remembers one light at a time.",
        inProgress: "The ward-line still hums out of order: the Druid Circle first, then the Whispering Obelisk, and only then a safe extraction. Borrowed light must be remembered the right way round.",
        complete: "Circle, obelisk, and home again in one piece — the archive has its memory back. Take these coins and a medium lamp; its flame remembers the dawn you walked home. No ward-stone for this work, only the truth of it, filed.",
      },
      steps: [
        { id: 'visit_circle', kind: 'reach_loc', x: 2600, y: 5800, r: 480, locName: 'Druid Circle', label: 'Reach the Druid Circle', goal: 1 },
        { id: 'visit_obelisk', kind: 'reach_loc', x: 5800, y: 1800, r: 480, requires: 'visit_circle', locName: 'Whispering Obelisk', label: 'Reach the Whispering Obelisk', goal: 1 },
        { id: 'extract_alive', kind: 'extract_any', requires: 'visit_obelisk', label: 'Extract safely from a raid', goal: 1 },
      ],
      rewards: {
        coins: 500,
        items: [{ id: 'xp_lamp_medium', count: 1 }],
      },
    },
    {
      // Veilbound Expeditions — the Frost Vigil closing chapter. Gated on
      // EITHER Lantern Oath branch (`requiresQuestAny`): the vigil belongs
      // to whichever keeper carried the dawn-light home, so both Garrick's
      // beacon and Elara's memory unlock it. The sites are the real
      // highland POIs — Frozen Cairn Altar (19000,4800, the Scouts' vigil
      // cairn) and the Runic Monolith Ring (21600,3200, the Five-Fold Seal
      // ward) — and the `requires` chain enforces cairn → monolith →
      // alive-extraction order. Rewards deliberately modest: 2 QP, 650 gp,
      // one medium XP lamp — no waystone, no ore requirement, and the old
      // Frostpeak forge quest is untouched.
      id: 'borrowed_dawn_frost_vigil',
      title: 'Vigil of the Frostbound',
      difficulty: 'Novice',
      points: 2,
      requiresQuestAny: ['borrowed_dawn_break_beacon', 'borrowed_dawn_remember_light'],
      giverId: 'smith',
      giverName: 'Smith Thoren',
      summary: 'Veilbound Expeditions finale — keep the watch at the Frozen Cairn, read the Runic Monolith Ring ward in order, and extract alive.',
      dialogue: {
        intro: "The dawn-oath you swore burns in my forge-fire now, raider. But the old Frostpeak line has a vigil older than any oath: the Seventh Ridge Scouts fell on the high trail, and travelers still stack their cairn waist-high so the lost find their way home. Keep that watch first — then read the Five-Fold Seal at the Monolith Ring, where the runic ward still binds the ley-line. Cairn first, monolith second, and bring the story back to me alive. The mountain owes the Frostbound a keeper, and frost owes you a debt.",
        inProgress: "The cairn stands rimed and the Seal still hums under its obelisks. Walk it in order — the Frozen Cairn first, then the Runic Monolith Ring — and extract alive. A vigil half-kept is no vigil at all, and my bellows don't warm a broken ward.",
        complete: "Cairn kept, Seal read, and you walked home in one piece. The Frostbound have their keeper and the ley-line its witness — I'll forge your name into the anvil-plate beside theirs. Take these coins and a medium lamp; stoke it and remember the cold trail you kept warm.",
      },
      steps: [
        { id: 'visit_cairn', kind: 'reach_loc', x: 19000, y: 4800, r: 480, locName: 'Frozen Cairn', label: 'Keep the watch at the Frozen Cairn', goal: 1 },
        { id: 'visit_monolith', kind: 'reach_loc', x: 21600, y: 3200, r: 480, requires: 'visit_cairn', locName: 'Runic Monolith Ring', label: 'Read the ward at the Runic Monolith Ring', goal: 1 },
        { id: 'extract_alive', kind: 'extract_any', requires: 'visit_monolith', label: 'Extract safely from a raid', goal: 1 },
      ],
      rewards: {
        coins: 650,
        items: [{ id: 'xp_lamp_medium', count: 1 }],
      },
    },
    {
      // Veilbound Expeditions — the final chapter. Gated SOLELY on the
      // completed Frost Vigil via `requiresQuest`, so the finale only opens
      // for a keeper who actually kept the watch. No new boss mechanics: the
      // step credits the EXISTING 'lich' enemy kind (the same kind the legacy
      // lich_phylactery quest and the Hollow mini-boss already use — that old
      // quest is untouched), then an alive-extraction. The journal/ending
      // dialogue follows the STORED Lantern Oath branch outcome
      // (`dialogueByBranch`, resolved from durable save state by
      // questDialogue): Garrick's beacon or Elara's memory — with no recorded
      // branch the plain `dialogue` stands, never invented lore. Rewards are
      // the largest in the chain: 4 QP, 1800 gp, one large XP lamp — no
      // waystone, no stat bonus, definition-level only (save schema unchanged).
      id: 'borrowed_dawn_final_lantern',
      title: 'The Last Lantern',
      difficulty: 'Master',
      points: 4,
      requiresQuest: 'borrowed_dawn_frost_vigil',
      giverId: 'archivist',
      giverName: 'Archivist Elara',
      summary: 'Veilbound Expeditions finale — slay the Lich that hoards the last lantern of the Seventh Ridge Scouts, and extract alive.',
      dialogue: {
        intro: "The vigil is kept and the oath is sworn, raider, but one light is still out in the dark: the last lantern of the Seventh Ridge Scouts, claimed by a lich whose hoard the Hollow never gave back. Slay that lich, and extract alive with the story. The borrowed dawn does not close on an unfinished light.",
        inProgress: "The lich still guards the last lantern out on the trail. Fell it, and extract alive — no chapter of mine ends on an unfinished light.",
        complete: "The last lantern is home, and the borrowed dawn is yours to keep outright now. Take these coins and the large lamp — stoke it, and it will never need borrowing again.",
      },
      dialogueByBranch: [
        {
          quest: 'borrowed_dawn_break_beacon',
          dialogue: {
            intro: "Garrick's beacon burns under my watch now — the obelisk's flame is no longer borrowed. But every kept light casts a shadow, and the Seventh Ridge trail has one left: the scouts' last lantern, swallowed by a lich's hoard. Slay the lich that dims it, and extract alive. Beacon, vigil, lantern — the dawn-oath closes in that order.",
            inProgress: "The beacon's flame waits on the last lantern, and the lich will not let it go quietly. Fell it, then extract alive — the vigil ends where the lantern does.",
            complete: "Beacon broken, vigil kept, and the scouts' last lantern carried home out of the dark. The dawn-oath is whole now, raider — Garrick's flame, the Frostbound's keeper, and your lantern lit at the crossroads. Take these coins and the large lamp; its flame will not need borrowing ever again.",
          },
        },
        {
          quest: 'borrowed_dawn_remember_light',
          dialogue: {
            intro: "The archive holds your memory now — the ward-line walked the right way round, circle to obelisk. But one page it cannot write itself: the scouts' last lantern, swallowed by a lich's hoard on the old Frostpeak trail. Slay the lich that dims it, and extract alive. Memory and flame, both returned — then the oath is sealed for good.",
            inProgress: "The archive still has its blank page. Slay the lich that hoards the last lantern, and come home alive — the record must be written by the one who carries it out.",
            complete: "Ward-line walked, vigil kept, and the last lantern out of the lich's dark and into the archive's light. I am filing it now, raider — the first page the archive writes of its own accord. Take these coins and the large lamp; memory and flame, both kept.",
          },
        },
      ],
      steps: [
        { id: 'slay_lich', kind: 'kill_kind', enemyKind: 'lich', label: 'Slay the Lich that hoards the last lantern', goal: 1 },
        { id: 'extract_alive', kind: 'extract_any', requires: 'slay_lich', label: 'Extract safely from a raid', goal: 1 },
      ],
      rewards: {
        coins: 1800,
        items: [{ id: 'xp_lamp_large', count: 1 }],
      },
    },
    {
      // Veilbound Expeditions — Eirin's Pilgrimage. Optional standalone
      // character commission: unlocked once the OPENING chapter (Lanterns
      // Beneath the Pines) is complete via `requiresQuest`, and queued last
      // in this file purely to serialize the definitions — no further
      // gameplay prerequisite, no fork, no waystone. The `requires` chain
      // enforces Wayfarer Shrine → Shipwreck Cove → alive-extraction at the
      // real haven-world POIs (moss_wayfarer_shrine 21800,10400 and
      // shipwreck_cove 21200,14800 in world_pois.js); the existing
      // legacy-location authority guard keeps foreign/continent worlds from
      // satisfying these coordinates. Rewards deliberately small: 1 QP,
      // 240 gp, one small XP lamp — definition-level only, save schema
      // unchanged, no terrain or combat edits.
      id: 'borrowed_dawn_echoes_pilgrimage',
      title: 'Eirin\u2019s Pilgrimage',
      difficulty: 'Novice',
      points: 1,
      requiresQuest: 'borrowed_dawn_lanterns',
      giverId: 'archivist',
      giverName: 'Archivist Elara',
      summary: 'An optional Veilbound commission — walk pilgrim Eirin\u2019s route from the Moss-Draped Wayfarer Shrine to Shipwreck Cove, in order, and extract alive with the evidence of the prior lantern keeper.',
      dialogue: {
        intro: "You carried the lanterns home, so the archive will trust you with the quieter road: pilgrim Eirin\u2019s. She walked this route looking for evidence of the lantern keeper who kept the flame before hers — and the tide took her before she filed a word of it. Her echoes still cling to the places she stood. Walk them in order — the Moss-Draped Wayfarer Shrine first, then Shipwreck Cove — and come back to me alive with what she left behind. I will not shelve another pilgrim unread.",
        inProgress: "Eirin\u2019s echoes are still out on the road: the shrine first, the cove second, and only then a safe extraction. Read her trail in order and bring the keeper\u2019s evidence home to me.",
        complete: "The shrine\u2019s moss gave up her offering, the cove gave up her log, and you carried both stories out of the tide alive. The prior lantern keeper has her witness at last, and Eirin\u2019s pilgrimage ends in the archive\u2019s light instead of the sea\u2019s. Take these coins and a small lamp — it was never borrowed from her, only kept.",
      },
      steps: [
        { id: 'visit_shrine', kind: 'reach_loc', x: 21800, y: 10400, r: 480, locName: 'Moss-Draped Wayfarer Shrine', label: 'Reach the Moss-Draped Wayfarer Shrine', goal: 1 },
        { id: 'visit_cove', kind: 'reach_loc', x: 21200, y: 14800, r: 480, requires: 'visit_shrine', locName: 'Shipwreck Cove', label: 'Reach Shipwreck Cove', goal: 1 },
        { id: 'extract_alive', kind: 'extract_any', requires: 'visit_cove', label: 'Extract safely from a raid', goal: 1 },
      ],
      rewards: {
        coins: 240,
        items: [{ id: 'xp_lamp_small', count: 1 }],
      },
    },
    // Roadmap #10 — Greenwarden Lorekeeper intro commission. Genuinely
    // optional (no requiresQuest, no waystone) and genuinely completable on
    // the Verdant Marches: kill/extract steps are world-agnostic, because
    // reach_loc steps are refused on continent worlds by legacyLocationAuthority.
    // Rewards deliberately modest — one QP, 120 gp, one small lamp — no
    // inflation over the existing Novice chain, no save-schema change.
    {
      id: 'lorekeeper_verdant_tally',
      regionId: 'verdant',
      title: 'The Lorekeeper\u2019s Tally',
      difficulty: 'Novice',
      points: 1,
      giverId: 'lorekeeper',
      giverName: 'Greenwarden Lorekeeper',
      summary: 'The Greenwarden Lorekeeper asks proof of a safe hand: thin the raiders prowling the Verdant roads, then carry the tally out yourself by extracting alive.',
      dialogue: {
        intro: "So you are the new name on the Verdant road. I keep the town\u2019s tally — every raid that came home, every coin that stayed spent here. Raiders have been thinning the margins lately. Cull six of them on the open roads, then extract alive and let the ledger write your name beside a survivor\u2019s. That is the whole commission. No heroics required — heroics are how the tally grows on my side.",
        inProgress: "Six raiders on the Verdant roads, and then a live exit — the ledger only counts hands that come home. The Quartermaster\u2019s bandages are real coin; the Guide\u2019s routes are real. Walk them well.",
        complete: "Six down and you walked out under your own power — the tally keeps your name on the good side of the ledger now. Take these coins and a small lamp; the Greenwarden remembers a safe hand.",
      },
      steps: [
        { id: 'cull_raid_verdant', kind: 'kill_kind', enemyKind: 'raider', label: 'Slay 6 raiders on the Verdant roads', goal: 6 },
        { id: 'tally_extract', kind: 'extract_any', requires: 'cull_raid_verdant', label: 'Extract safely from a Verdant Marches raid', goal: 1 },
      ],
      rewards: {
        coins: 120,
        items: [{ id: 'xp_lamp_small', count: 1 }],
      },
    },
    // ── The Greenwarden saga ─ three ordered Verdant Marches chapters from
    // the Lorekeeper. Each chapter proves one real place of the march — the
    // live continent profile resolves the site, never a copied coordinate —
    // and a living return; the next chapter opens only from a finished
    // predecessor (the engine's requiresQuest gate). Rewards stay on the
    // established ladder (coins + one XP lamp per chapter): no inflation.
    {
      id: 'verdant_lorekeeper_crown',
      requiresQuest: 'lorekeeper_verdant_tally',
      regionId: 'verdant',
      title: 'The Crown\u2019s Witness',
      difficulty: 'Hard',
      points: 2,
      giverId: 'verdant:quest',
      giverName: 'Greenwarden Lorekeeper',
      summary: 'Stand beneath the eldest canopy of The Verdant Crown, then carry the witness home alive — the first truth of the Greenwarden saga.',
      dialogue: {
        intro: "So the Lanternbearers trust you this far. Then hear the first truth: The Verdant Crown — the eldest canopy in the Marches — remembers every oath sworn beneath it. Stand in its oldest light, come back alive, and the Greenwarden will owe you a story. Chapter one of three, Lanternbearer. No heroics required — the Crown has outlasted braver.",
        inProgress: "The Crown's oldest boughs wait in the Verdant Marches. Stand beneath them, then carry the witness home alive. The ledger is patient, but it does open only for survivors.",
        complete: "The Crown spoke, and you carried its voice home. The Marches do not forget a witness — nor the Lorekeeper who owes. Chapter two will find you at my desk.",
      },
      steps: [
        { id: 'crown_witness', bankOn: 'crown_return', kind: 'reach_place', placeId: 'verdant-landmark', locName: 'The Verdant Crown', r: 480, goal: 1, label: 'Stand beneath the elder canopy of The Verdant Crown' },
        { id: 'crown_return', kind: 'extract_any', requires: 'crown_witness', label: 'Extract alive from Verdant in the same raid', goal: 1 },
      ],
      rewards: {
        coins: 150,
        items: [{ id: 'xp_lamp_small', count: 1 }],
      },
    },
    {
      id: 'verdant_lorekeeper_vault',
      regionId: 'verdant',
      title: 'The Rootbound Vault',
      difficulty: 'Hard',
      points: 2,
      giverId: 'verdant:quest',
      giverName: 'Greenwarden Lorekeeper',
      requiresQuest: 'verdant_lorekeeper_crown',
      summary: 'Read the root-bound seals beneath Rootbound Sanctum with your own eyes, then return alive — the Lorekeepers\u2019 vault opens only to witnesses.',
      dialogue: {
        intro: "You witnessed the Crown, so I will show you its ledger. Beneath Rootbound Sanctum lies the Lorekeepers' vault — every root-bound secret of the Marches sealed in heartwood. Go down, read the seals with your own eyes, and return. What you learn there stays between us... unless you make me regret it.",
        inProgress: "The Rootbound Sanctum vault waits below the Marches. Descend to the seals, then bring word back alive. The vault does not reward the dead, however well-read.",
        complete: "You read the seals and lived to tell. The vault stays shut — and your name is now carved beside the Lorekeepers' own. One chapter remains, and it is the hardest to keep.",
      },
      steps: [
        { id: 'vault_seals', bankOn: 'vault_return', kind: 'enter_vault', placeId: 'verdant-dungeon', locName: 'Rootbound Secret Vault', goal: 1, label: 'Enter the Secret Vault behind Rootbound Sanctum’s rune door' },
        { id: 'vault_return', kind: 'extract_any', requires: 'vault_seals', label: 'Extract alive from Verdant in the same raid', goal: 1 },
      ],
      rewards: {
        coins: 175,
        items: [{ id: 'xp_lamp_medium', count: 1 }],
      },
    },
    {
      id: 'verdant_lorekeeper_pact',
      regionId: 'verdant',
      title: 'The Brambleheart Pact',
      difficulty: 'Hard',
      points: 3,
      giverId: 'verdant:quest',
      giverName: 'Greenwarden Lorekeeper',
      requiresQuest: 'verdant_lorekeeper_vault',
      summary: 'Witness the Marches\u2019 oldest covenant at Brambleheart\u2019s heartwood and return alive — the final chapter that pays the Greenwarden\u2019s debt.',
      dialogue: {
        intro: "Last of the three, and the hardest to keep. Brambleheart — the elder treant — holds the Marches' oldest pact: a covenant of root and lantern-light neither side may break. Walk to its heartwood, witness the pact unbroken, and return alive. Then the Greenwarden's debt is fully paid, and the Verdant Marches are yours to roam.",
        inProgress: "Brambleheart's heartwood stands at the Marches' far edge. Witness the old pact, then return alive to close the saga. It has waited centuries; it can wait one more day.",
        complete: "The pact stands, the Crown witnessed it, and the vault keeps its seals. Go freely, Lanternbearer — the Verdant Marches remember your name, and so do I.",
      },
      steps: [
        { id: 'pact_witness', bankOn: 'pact_return', kind: 'reach_place', placeId: 'verdant-boss', locName: 'Brambleheart\u2019s heartwood', r: 480, goal: 1, label: 'Witness the old pact at Brambleheart\u2019s heartwood' },
        { id: 'pact_return', kind: 'extract_any', requires: 'pact_witness', label: 'Extract alive from Verdant in the same raid', goal: 1 },
      ],
      rewards: {
        coins: 200,
        items: [{ id: 'xp_lamp_large', count: 1 }],
      },
    },
    {
      // Frostveil — Two Roads to the Lost Signal. An OPTIONAL expedition
      // choice, never an oath: no `requiresQuest`, no fork, no charge to
      // accept. Either native hot Frostveil site is enough — the shorter
      // western Aurora Monastery or the longer eastern Frostsilver Veins
      // (useful for mining loot on the same adventure) — and neither is
      // safe. The `reach_place_any` witness is transient (raidVisits) and
      // banks through the SAME onQuestExtract same-raid survival authority
      // as the Greenwarden saga: one extraction from that same Frostveil
      // raid deposits it; MIA, death, a foreign world or an active-raid API
      // call never pay. One turn-in pays once — no bonus for both roads.
      id: 'frost_lost_signal',
      regionId: 'frost',
      title: 'Two Roads to the Lost Signal',
      difficulty: 'Intermediate',
      points: 1,
      giverId: 'smith',
      giverName: 'Smith Thoren',
      summary: 'Choose one road into Frostveil — the shorter Aurora Monastery or the longer Frostsilver Veins — stand witness at either, and extract from that same raid.',
      dialogue: {
        intro: "A lost signal keeps blinking out of the Frostveil crown, and two roads reach it. The west road is shorter — Aurora Monastery, old bell-tower on the ridge. The east runs longer past the Frostsilver Veins, so miners bring ore home on the same trip. Either witness is enough; I ask for neither both nor a sworn oath. But hear this: both roads are hot country. Stand where the signal broke, then extract from that same raid — a witness carried home alive is the only proof I can forge with.",
        inProgress: "The signal still stutters beyond the ice. Either monastery bell or miner's vein will do — walk one, stand witness, and bring yourself out of that same raid alive. The Frostveil keeps the rest.",
        complete: "You stood where the signal broke and walked out of the Frostveil with it in your pack. Good steel, raider. Coins for the road and a lamp to stoke — the anvil remembers a witness who came home.",
      },
      steps: [
        { id: 'signal_witness', bankOn: 'signal_return', kind: 'reach_place_any', placeIds: ['frost-landmark', 'frost-resource'], r: 480, goal: 1, label: 'Witness the lost signal at Aurora Monastery or the Frostsilver Veins' },
        { id: 'signal_return', kind: 'extract_any', requires: 'signal_witness', label: 'Extract alive from Frostveil in the same raid', goal: 1 },
      ],
      rewards: {
        coins: 240,
        items: [{ id: 'xp_lamp_small', count: 1 }],
      },
    },
  ];

  // --------------------------------------------------------- Slayer Tasks & Shop
  const SLAYER_TASKS = [
    { id: 'slay_goblins',   kind: 'goblin',    minLv: 1,  minN: 10, maxN: 16, area: 'Outskirts & Oldwood',    label: 'Crypt Goblins',      xpPerKill: 18, bonusXp: 180, points: 10, coins: 120 },
    { id: 'slay_skeletons', kind: 'skeleton',  minLv: 1,  minN: 14, maxN: 25, area: 'Graveyard & Crypts',     label: 'Crypt Skeletons',    xpPerKill: 24, bonusXp: 280, points: 14, coins: 180 },
    { id: 'slay_zombies',   kind: 'zombie',    minLv: 1,  minN: 10, maxN: 18, area: 'Ruins & Barrows',        label: 'Hollow Zombies',     xpPerKill: 26, bonusXp: 260, points: 13, coins: 170 },
    { id: 'slay_spiders',   kind: 'spider',    minLv: 5,  minN: 12, maxN: 20, area: 'Whispering Woods & Mire',label: 'Giant Spiders',      xpPerKill: 28, bonusXp: 340, points: 16, coins: 220 },
    { id: 'slay_wraiths',   kind: 'wraith',    minLv: 10, minN: 8,  maxN: 15, area: 'Mirebog & Ossuary',      label: 'Hollow Wraiths',     xpPerKill: 38, bonusXp: 440, points: 20, coins: 300 },
    { id: 'slay_raiders',   kind: 'raider',    minLv: 10, minN: 8,  maxN: 14, area: 'Roads & Camps',          label: 'Hostile Scavengers', xpPerKill: 44, bonusXp: 480, points: 22, coins: 340 },
    { id: 'slay_cultists',  kind: 'cultist',   minLv: 15, minN: 10, maxN: 16, area: 'Shrines & Reliquary',    label: 'Ash Cultists',       xpPerKill: 52, bonusXp: 620, points: 26, coins: 420 },
    { id: 'slay_golems',    kind: 'golem',     minLv: 20, minN: 4,  maxN: 7,  area: 'Frostpeak Highlands',    label: 'Stone Golems',       xpPerKill: 110, bonusXp: 780, points: 32, coins: 580 },
    { id: 'slay_boss',      kind: 'boss',      minLv: 25, minN: 1,  maxN: 1,  area: 'Any Boss Lair',          label: 'Named Raid Boss',    xpPerKill: 450, bonusXp: 1000, points: 45, coins: 900 },
  ];

  // Optional finite elite hunt contract (Vael, Slayer Lv5+): one extra board
  // offer appended AFTER the two deterministic standard offers, never
  // replacing or inflating them. Fewer, more tactical targets: actual live
  // elite/champion ranks in ordinary camps — no bosses, superunique, world
  // bosses or unassisted NPC kills. Deliberately modest bounded reward; the
  // legacy no-argument randomized pool never sees this contract.
  const SLAYER_ELITE_OFFER = {
    id: 'slay_elites', kind: 'elite_hunt', minLv: 5,
    area: 'Elite & Champion Camps (various regions)',
    title: 'Elite & Champion Hunt', goal: 2, progress: 0,
    xpPerKill: 58, bonusXp: 240, points: 12, coins: 170,
  };

  const SLAYER_SHOP = [
    { id: 'slayer_helm',   name: 'Slayer Helm',         cost: 40, icon: 'helm',       item: { id: 'helm_slayer', count: 1 },    desc: '+32 HP, 8% DR, +6% all damage, and +15% bonus damage on active Slayer tasks.' },
    { id: 'slayer_focus',  name: 'Slayer Focus (Perm)', cost: 50, icon: 'skill_slayer', unlock: 'slayer_focus',                 desc: 'Permanent Order blessing: +15% Slayer XP from all task kills and completions.' },
    { id: 'slayer_lamp_s', name: 'Small XP Lamp',       cost: 15, icon: 'soul_gem',   item: { id: 'xp_lamp_small', count: 1 },  desc: 'Rub at Haven Crossing for +350 XP in any skill.' },
    { id: 'slayer_lamp_m', name: 'Medium XP Lamp',      cost: 35, icon: 'soul_gem',   item: { id: 'xp_lamp_medium', count: 1 }, desc: 'Rub at Haven Crossing for +900 XP in any skill.' },
    { id: 'slayer_runes',  name: 'Slayer Rune Pack',    cost: 12, icon: 'rune_fire',  items: [{ id: 'rune_fire', count: 15 }, { id: 'rune_frost', count: 15 }], desc: '15 Fire Runes + 15 Frost Runes delivered straight to your Bank.' },
    { id: 'slayer_potions',name: 'Super Restore ×2',    cost: 18, icon: 'prayer',     item: { id: 'super_restore', count: 2 },  desc: 'Two Super Restore Elixirs for deep boss raids.' },
    { id: 'slayer_bounty', name: 'Order Coin Chest',    cost: 10, icon: 'coin',       coins: 450,                               desc: 'Exchange 10 Slayer Points for 450 gp straight into your Bank.' },
  ];

  // --------------------------------------------------------- Hub Shop Catalog
  const SHOP_CATALOG = [
    // Supplies
    { id: 'buy_bandage',      cat: 'supplies', itemId: 'bandage',         qty: 3,  price: 45,  note: '3× Herbal Poultice' },
    { id: 'buy_medkit',       cat: 'supplies', itemId: 'medkit',          qty: 1,  price: 75,  note: 'Strong raid heal' },
    { id: 'buy_mana',         cat: 'supplies', itemId: 'mana_potion',     qty: 2,  price: 85,  note: '2× Magic Potion' },
    { id: 'buy_trout',        cat: 'supplies', itemId: 'cooked_trout',    qty: 2,  price: 95,  note: '2× Cooked Trout' },
    { id: 'buy_stamina',      cat: 'supplies', itemId: 'stamina_potion',  qty: 1,  price: 110, note: 'Sprint recovery' },
    { id: 'buy_prayer',       cat: 'supplies', itemId: 'prayer_potion',   qty: 1,  price: 150, note: 'Prayer restore' },
    { id: 'buy_key',          cat: 'supplies', itemId: 'key',             qty: 1,  price: 135, note: 'Opens locked chests' },
    // Elder's Ink material barter: no coins, no XP, no bonus. Spare bank
    // materials only (equipped gear never counts); inputs outweigh the scroll.
    { id: 'sage_commission',  cat: 'supplies', itemId: 'identify_scroll', qty: 1,  price: 0,
      materials: [{ id: 'ether', n: 2 }, { id: 'logs', n: 1 }],
      note: "Elder's Ink: 2× Runic Essence + 1× Pine Logs" },
    // Runes
    { id: 'buy_rune_fire',    cat: 'runes',    itemId: 'rune_fire',       qty: 10, price: 120, note: '10× Fire Rune' },
    { id: 'buy_rune_frost',   cat: 'runes',    itemId: 'rune_frost',      qty: 10, price: 120, note: '10× Frost Rune' },
    { id: 'buy_rune_storm',   cat: 'runes',    itemId: 'rune_storm',      qty: 5,  price: 160, note: '5× Storm Rune' },
    { id: 'buy_rune_void',    cat: 'runes',    itemId: 'rune_void',       qty: 5,  price: 320, note: '5× Void Rune' },
    // Gathering Tools
    { id: 'buy_bronze_pick',  cat: 'tools',    itemId: 'bronze_pickaxe',  qty: 1,  price: 60,  note: 'Basic mining pick' },
    { id: 'buy_iron_pick',    cat: 'tools',    itemId: 'iron_pickaxe',    qty: 1,  price: 220, note: 'Faster ore mining' },
    { id: 'buy_bronze_axe',   cat: 'tools',    itemId: 'bronze_hatchet',  qty: 1,  price: 60,  note: 'Basic woodcutting' },
    { id: 'buy_iron_axe',     cat: 'tools',    itemId: 'iron_hatchet',    qty: 1,  price: 220, note: 'Faster tree felling' },
    { id: 'buy_wood_rod',     cat: 'tools',    itemId: 'wooden_rod',      qty: 1,  price: 55,  note: 'Basic fishing rod' },
    { id: 'buy_fly_rod',      cat: 'tools',    itemId: 'fly_rod',         qty: 1,  price: 210, note: 'Faster shore catches' },
    { id: 'buy_bronze_sec',   cat: 'tools',    itemId: 'bronze_secateurs',qty: 1,  price: 60,  note: 'Basic herb shears' },
    { id: 'buy_iron_sec',     cat: 'tools',    itemId: 'iron_secateurs',  qty: 1,  price: 210, note: 'Better herb harvest' },
    // Basic Gear
    { id: 'buy_sword',        cat: 'gear',     itemId: 'sword',           qty: 1,  price: 140, note: 'Reliable iron blade' },
    { id: 'buy_wand',         cat: 'gear',     itemId: 'wand',            qty: 1,  price: 145, note: 'Firebolt starter wand' },
    { id: 'buy_orb',          cat: 'gear',     itemId: 'orb',             qty: 1,  price: 155, note: 'Frost shard focus' },
    { id: 'buy_shortbow',     cat: 'gear',     itemId: 'shortbow',        qty: 1,  price: 150, note: 'Ranged starter bow' },
    { id: 'buy_cape',         cat: 'gear',     itemId: 'traveler_cape',   qty: 1,  price: 95,  note: 'Light cloak' },
    { id: 'buy_amulet',       cat: 'gear',     itemId: 'amulet_power',    qty: 1,  price: 210, note: 'Balanced starter neck' },
    { id: 'buy_ring',         cat: 'gear',     itemId: 'ring_luck',       qty: 1,  price: 260, note: 'Lucky raid band' },
  ];

  // --------------------------------------------------------- Quest Logic
  function getQuestDef(id) {
    for (let i = 0; i < QUESTS.length; i++) if (QUESTS[i].id === id) return QUESTS[i];
    return null;
  }

  function rawQuest(id) {
    if (!RS.Save || !RS.Save.getQuests) return null;
    const map = RS.Save.getQuests();
    return map[id] || null;
  }

  // A visit belongs to the live raid until extraction banks both steps.
  // Ignore unpaired visit counters left by earlier saves after a loss.
  const raidVisits = new WeakMap();
  // `siteName` is optional: multi-site steps (reach_place_any) announce the
  // place actually visited; every legacy caller keeps the step's own locName.
  function witnessPlace(q, step, player, siteName) {
    const game = window.__game;
    const raid = game?.raid;
    if (!raid || raid.state !== 'active' || raid.outcome || raid.region?.id !== q.regionId ||
        game.world?.region !== raid.region || game.player !== player || !player?.alive) return;
    raidVisits.set(raid, step);
    notifyRaid('Quest location reached: ' + (siteName || step.locName) + ' (' + q.title + ')');
  }

  function onSecretVaultEntry() {
    const game = window.__game;
    if (!game?.insideDungeon || game.dungeon !== 'verdant-dungeon' ||
        game.world?.id !== 'verdant_secret_vault') return;
    const q = getQuestDef('verdant_lorekeeper_vault');
    if (questStatus(q.id) === 'in_progress') witnessPlace(q, q.steps[0], game.player);
  }

  function stepProgress(questDef, qState, step) {
    if (!qState) return 0;
    if (qState.status === 'complete') return step.goal;
    if (step.bankOn && !qState.steps?.[step.bankOn]) {
      const raid = window.__game?.raid;
      return raid && (raid.state === 'active' || raid.state === 'extracted') &&
        raidVisits.get(raid) === step ? step.goal : 0;
    }
    const v = qState.steps && typeof qState.steps[step.id] === 'number' ? qState.steps[step.id] : 0;
    return Math.min(step.goal, Math.max(0, Math.floor(v)));
  }

  // Optional per-step prerequisite (Veilbound chapter ordering): a step with
  // `requires` only advances once the named earlier step of the same quest is
  // at goal, so wrong-order site visits and premature extractions never count.
  // Legacy quests carry no `requires`, so their progression is untouched.
  function stepUnlocked(questDef, qState, step) {
    if (!step || !step.requires) return true;
    for (let i = 0; i < questDef.steps.length; i++) {
      if (questDef.steps[i].id === step.requires) {
        return stepProgress(questDef, qState, questDef.steps[i]) >= questDef.steps[i].goal;
      }
    }
    return false;
  }

  function allStepsDone(questDef, qState) {
    if (!questDef || !qState || qState.status !== 'in_progress') return false;
    for (let i = 0; i < questDef.steps.length; i++) {
      if (stepProgress(questDef, qState, questDef.steps[i]) < questDef.steps[i].goal) return false;
    }
    return true;
  }

  function questStatus(id) {
    const q = getQuestDef(id);
    if (!q) return 'not_started';
    const st = rawQuest(id);
    if (!st || st.status === 'not_started') return 'not_started';
    if (st.status === 'complete') return 'complete';
    return allStepsDone(q, st) ? 'ready' : 'in_progress';
  }

  // Exact post-state equality for single-write lifecycle transactions: a
  // stubbed, partially applied or alias-mutated setter must never count as
  // success. The expected state is captured as an immutable serialized
  // snapshot BEFORE the mutable object is handed to the setter, because
  // setQuestState stores its argument by reference (data.quests[id] =
  // stateObj) and getSlayer/saveSlayer return live objects — comparing the
  // live applied object against the live desired/task object would alias and
  // always pass, letting a wrapped setter that deletes an objective or a
  // task goal commit a false success.
  function serializedState(a) {
    try { return JSON.stringify(a); } catch (e) { return null; }
  }

  // Each lifecycle mutation below commits with its own single durable write.
  // If another Save transaction is already open, its snapshot/commit owns the
  // storage write, and a nested begin/commit here could flush a half-mutated
  // profile early — so refuse to nest instead of guessing.
  function txSlotFree() {
    return !(RS.Save.txOpen && RS.Save.txOpen());
  }

  // Veilbound chapter gates: `requiresQuest` is a single mandatory
  // predecessor; `requiresQuestAny` is an either-or list (the Frost Vigil
  // unlocks from whichever Lantern Oath branch was sworn). Pure reads used
  // by startQuest's lock and by the journal's locked-predecessor display.
  function questGateDefs(q) {
    const out = [];
    if (!q) return out;
    const ids = [];
    if (q.requiresQuest) ids.push(q.requiresQuest);
    if (Array.isArray(q.requiresQuestAny)) {
      for (let i = 0; i < q.requiresQuestAny.length; i++) {
        if (ids.indexOf(q.requiresQuestAny[i]) < 0) ids.push(q.requiresQuestAny[i]);
      }
    }
    for (let i = 0; i < ids.length; i++) {
      const d = getQuestDef(ids[i]);
      if (d) out.push(d);
    }
    return out;
  }
  function questGateLocked(q) {
    if (!q) return false;
    if (q.requiresQuest && questStatus(q.requiresQuest) !== 'complete') return true;
    if (Array.isArray(q.requiresQuestAny)) {
      for (let i = 0; i < q.requiresQuestAny.length; i++) {
        if (questStatus(q.requiresQuestAny[i]) === 'complete') return false;
      }
      return true;
    }
    return false;
  }

  function startQuest(id) {
    const q = getQuestDef(id);
    if (!q || !RS.Save) return { ok: false, msg: 'Unknown quest' };
    const cur = questStatus(id);
    if (cur !== 'not_started') return { ok: false, msg: 'Quest already started' };
    // Veilbound chapter gate: a chapter never starts before its actual
    // predecessor quest is complete. Checked before any transaction opens,
    // so a locked chapter is a pure no-op — no write, no snapshot change —
    // and the journal can surface the locked predecessor instead.
    if (q.requiresQuest && questStatus(q.requiresQuest) !== 'complete') {
      const pre = getQuestDef(q.requiresQuest);
      return { ok: false, msg: 'Locked — complete ' + (pre ? pre.title : q.requiresQuest) + ' first' };
    }
    // Either-or gate: an `requiresQuestAny` chapter opens when ANY listed
    // predecessor is complete. Same pure-no-op contract — refusal precedes
    // any transaction, so no write and no snapshot change while locked.
    if (Array.isArray(q.requiresQuestAny)) {
      let gateOpen = false;
      for (let i = 0; i < q.requiresQuestAny.length; i++) {
        if (questStatus(q.requiresQuestAny[i]) === 'complete') { gateOpen = true; break; }
      }
      if (!gateOpen) {
        const names = [];
        for (let i = 0; i < q.requiresQuestAny.length; i++) {
          const d = getQuestDef(q.requiresQuestAny[i]);
          names.push(d ? d.title : q.requiresQuestAny[i]);
        }
        return { ok: false, msg: 'Locked — complete ' + names.join(' or ') + ' first' };
      }
    }
    // Lantern Oath fork gate: the two oath quests are mutually exclusive.
    // If any sibling of the same `fork` group has been accepted (or is
    // further along), refuse here — before any transaction opens — so the
    // rejected start is a pure no-op: no storage write, no snapshot change,
    // and the durable choice made by the first acceptance is never revised.
    if (q.fork) {
      for (let i = 0; i < QUESTS.length; i++) {
        const sib = QUESTS[i];
        if (sib.id === q.id || sib.fork !== q.fork) continue;
        if (questStatus(sib.id) !== 'not_started') {
          // Truthful lock: the sworn keeper/vow (sib) is the chosen context,
          // and the refused clause names the REQUESTED quest (q) — never the
          // already-chosen one, which home.js surfaces verbatim as the hub
          // notice. Still a pure no-op: refusal precedes any transaction.
          return { ok: false, msg: 'The Lantern Oath is already sworn to ' + sib.giverName + ' (“' + sib.title + '”) — ' + q.title + ' cannot be taken as well.' };
        }
      }
    }
    if (!txSlotFree()) return { ok: false, msg: 'Quest not started — try again' };
    const steps = {};
    for (let i = 0; i < q.steps.length; i++) steps[q.steps[i].id] = 0;
    const desired = { status: 'in_progress', steps: steps };
    // Immutable expected snapshot taken before the setter can mutate it.
    const expectedState = serializedState(desired);
    // Transactional durable commit (Save.tx*): the quest marker is the only
    // write. setQuestState's internal autosave is deferred while the
    // transaction is open and txCommit performs the single observable storage
    // write; on quota refusal, a silent no-op setter or throw, txAbort
    // restores the exact pre-start profile, so a retry after storage recovery
    // starts the quest exactly once — no false success, no durable
    // "in_progress" quest missing its steps.
    const failed = function () {
      return { ok: false, msg: 'Quest not started — save failed. Try again.' };
    };
    RS.Save.txBegin();
    try {
      RS.Save.setQuestState(id, desired);
      const applied = (RS.Save.data && RS.Save.data.quests &&
        typeof RS.Save.data.quests === 'object') ? RS.Save.data.quests[id] : null;
      if (!applied || serializedState(applied) !== expectedState) throw new Error('quest state mismatch');
    } catch (err) {
      RS.Save.txAbort();
      return failed();
    }
    if (!RS.Save.txCommit()) {
      RS.Save.txAbort();
      return failed();
    }
    return { ok: true, quest: q };
  }

  function turnInQuest(id) {
    const q = getQuestDef(id);
    if (!q || !RS.Save) return { ok: false, msg: 'Unknown quest' };
    if (questStatus(id) !== 'ready') return { ok: false, msg: 'Objectives not yet complete' };
    // If another Save transaction is open, its snapshot/commit owns the single
    // durable write. A nested txBegin/txCommit here would flush a half-granted
    // profile to storage before the outer owner commits or aborts, so refuse
    // before ANY mutation: zero writes, the outer transaction's exact live and
    // disk state stay untouched until the outer owner decides.
    if (!txSlotFree()) return { ok: false, msg: 'Quest rewards busy — try again' };
    const rw = q.rewards || {};

    // Phase 1 — normalize + validate the reward plan before touching any state.
    // Save.addToStash floors counts (a 0.5/negative count is silently skipped)
    // and Skills.addXp ignores unknown skills, so anything ungrantable is
    // dropped here and never claimed in the granted list (no overstatement).
    const coinAmt = rw.coins > 0 ? Math.floor(Number(rw.coins)) : 0;
    const slayerAmt = rw.slayerPoints > 0 ? Math.floor(Number(rw.slayerPoints)) : 0;
    const itemPlan = [];
    if (Array.isArray(rw.items)) {
      for (let i = 0; i < rw.items.length; i++) {
        const it = rw.items[i];
        if (!it || !RS.ITEMS || !RS.ITEMS[it.id]) continue;
        let count = 1;
        if (it.count !== undefined && it.count !== null) {
          count = Math.floor(Number(it.count));
          if (!isFinite(count) || count < 1) continue; // ungrantable — don't claim it
        }
        itemPlan.push({ id: it.id, count: count });
      }
    }
    // Real skill XP lives in Save.data.skills[skill].xp (see Skills.addXp).
    // If that container is missing/corrupt, addXp silently returns 0 — treat
    // every XP reward as ungrantable here so we never claim XP we can't give.
    const skillsData = (RS.Save.data && RS.Save.data.skills &&
      typeof RS.Save.data.skills === 'object') ? RS.Save.data.skills : null;
    const xpPlan = [];
    if (skillsData && Array.isArray(rw.xp) && RS.Skills && RS.Skills.addXp && RS.SKILLS) {
      for (let i = 0; i < rw.xp.length; i++) {
        const x = rw.xp[i];
        if (!x || !RS.SKILLS[x.skill] || !(x.amount > 0) || !isFinite(Number(x.amount))) continue;
        xpPlan.push({ skill: x.skill, amount: x.amount });
      }
    }

    // Phase 2 — the waystone is only claimed when it is not already unlocked
    // (Save.unlockWaystone returns false for invalid/already-unlocked ids).
    // An already-unlocked waystone is skipped with no duplicate feedback and
    // never blocks the other rewards. `wsValid` mirrors Save.unlockWaystone's
    // own id validation: a valid previously-locked waystone must actually be
    // acquired inside the transaction, while an invalid id keeps the legacy
    // ungrantable-drop policy (never claimed, no abort).
    const prevWaystone = !!(rw.waystone && RS.Save.data.unlockedWaystones && RS.Save.data.unlockedWaystones[rw.waystone]);
    const wsValid = typeof rw.waystone === 'string' && !!rw.waystone && rw.waystone.length < 60;

    // Phase 3 — transactional durable commit (Save.tx*). txBegin snapshots the
    // whole profile and defers every autosave (setQuestState / unlockWaystone /
    // Skills.addXp level-up save), so no half-granted state — not even an
    // interim quest marker — can reach storage. The single txCommit write makes
    // real storage success observable; on failure or throw, txAbort restores the
    // exact pre-turn-in profile (stack identity/order, quest, slayer, waystone,
    // XP), so a retry after storage recovery grants every reward exactly once —
    // no duplicates, no losses, no durable "complete" quest missing rewards.
    const granted = [];
    const failed = function () {
      if (RS.UI && RS.UI.showHint) RS.UI.showHint('Reward delivery failed — quest not completed. Try again.', 4);
      return { ok: false, msg: 'Reward delivery failed — quest not completed' };
    };
    // Actual-credit verification inside the transaction. Every public reward
    // authority (addCoins, addToStash, setQuestState, addXp, unlockWaystone)
    // may report success while silently no-oping, so each grant is checked
    // against the real stored state — expected deltas are immutable numbers or
    // serialized snapshots captured BEFORE the mutable object reaches the
    // setter, so a wrapped/aliased setter can never pass on a same-reference
    // comparison. Any missed grant throws: txAbort rolls the whole profile
    // back (exact pre-turn-in live + disk state, zero committed writes) and
    // the quest stays uncompleted, so a retry grants everything exactly once.
    const skillXp = function (skill) {
      const d = RS.Save.data && RS.Save.data.skills;
      const s = d && d[skill];
      return (s && typeof s.xp === 'number' && isFinite(s.xp)) ? s.xp : 0;
    };
    RS.Save.txBegin();
    try {
      if (coinAmt > 0) {
        const coinsBefore = RS.Save.coins();
        RS.Save.addCoins(coinAmt, true);
        if (RS.Save.coins() !== coinsBefore + coinAmt) throw new Error('coin credit not applied');
        granted.push('+' + coinAmt + ' gp');
      }
      for (let i = 0; i < itemPlan.length; i++) {
        const it = itemPlan[i];
        const itemsBefore = RS.Save.stashCount(it.id);
        RS.Save.addToStash([{ id: it.id, count: it.count }], true);
        if (RS.Save.stashCount(it.id) !== itemsBefore + it.count) throw new Error('item credit not applied');
        granted.push((it.count > 1 ? it.count + '× ' : '') + RS.ITEMS[it.id].name);
      }
      if (slayerAmt > 0) {
        const sl = RS.Save.getSlayer();
        const ptsBefore = sl.points || 0;
        sl.points = ptsBefore + slayerAmt;
        if ((RS.Save.getSlayer().points || 0) !== ptsBefore + slayerAmt) throw new Error('slayer credit not applied');
        granted.push('+' + slayerAmt + ' Slayer Pts');
      }
      // The quest marker is set through setQuestState, which stores its
      // argument by reference; the expected marker is serialized BEFORE the
      // call and the stored result compared to that string, so an aliased or
      // partially applied marker can never count as committed.
      const steps = {};
      for (let i = 0; i < q.steps.length; i++) steps[q.steps[i].id] = q.steps[i].goal;
      const marker = { status: 'complete', steps: steps };
      const wantMarker = serializedState(marker);
      RS.Save.setQuestState(id, marker);
      const stored = RS.Save.getQuests ? RS.Save.getQuests()[id] : null;
      if (wantMarker === null || serializedState(stored) !== wantMarker) {
        throw new Error('quest marker not applied');
      }
      // Only claim the waystone when it was actually unlocked now; Save
      // rejects invalid ids and already-unlocked ones (returns false). A
      // valid previously-locked waystone that is not really held after the
      // call is a missed grant — never claim it, fail the whole turn-in.
      if (wsValid && !prevWaystone && RS.Save.unlockWaystone) {
        const unlockedNow = RS.Save.unlockWaystone(rw.waystone);
        const held = !!(RS.Save.data.unlockedWaystones && RS.Save.data.unlockedWaystones[rw.waystone]);
        if (!unlockedNow || !held) throw new Error('waystone not acquired');
        granted.push('Unlocked ' + (rw.waystoneName || rw.waystone));
      }
      // XP: Skills.addXp's return is the LEVEL result, not the XP, and it
      // applies real modifiers, the 0.1 rounding and the hard level cap — so
      // only the actually credited delta (read from the stored skill xp
      // before/after the call) may ever be reported. Zero credit is
      // legitimate only when the skill is already at the real cap (the claim
      // is then omitted entirely); a valid uncapped grant that credits
      // nothing is a silent no-op — abort instead of falsely completing.
      const maxXp = (RS.XP_TABLE && RS.XP_TABLE.length) ? RS.XP_TABLE[RS.XP_TABLE.length - 1] : null;
      for (let i = 0; i < xpPlan.length; i++) {
        const x = xpPlan[i];
        const xpBefore = skillXp(x.skill);
        RS.Skills.addXp(x.skill, x.amount);
        const xpAfter = skillXp(x.skill);
        const credited = Math.round((xpAfter - xpBefore) * 10) / 10;
        if (credited <= 0) {
          const atCap = (typeof maxXp === 'number' && isFinite(maxXp)) && xpBefore >= maxXp;
          if (!atCap) throw new Error('xp credit missing');
          continue; // legitimately capped: grant nothing, claim nothing
        }
        const sDef = RS.SKILLS[x.skill];
        granted.push('+' + credited + ' ' + (sDef ? sDef.name : x.skill) + ' XP');
      }
    } catch (err) {
      RS.Save.txAbort();
      return failed();
    }
    if (!RS.Save.txCommit()) {
      RS.Save.txAbort();
      return failed();
    }
    return { ok: true, quest: q, granted: granted };
  }

  // Branch-aware dialogue resolver (The Last Lantern finale). A quest may carry
  // `dialogueByBranch` — an ordered list of {quest, dialogue} entries tied to
  // the mutually exclusive Lantern Oath keepers. The durable save state (never
  // a mutable argument) picks the variant whose keeper quest is actually
  // complete; with no recorded branch the plain `dialogue` stands, so no
  // invented lore is ever surfaced. Pure read — no writes, no feedback.
  function questDialogue(q) {
    if (!q) return null;
    const byBranch = q.dialogueByBranch;
    if (Array.isArray(byBranch) && RS.Save && RS.Save.getQuests) {
      const map = RS.Save.getQuests() || {};
      for (let i = 0; i < byBranch.length; i++) {
        const entry = byBranch[i];
        if (!entry || !entry.quest || !entry.dialogue) continue;
        const st = map[entry.quest];
        if (st && st.status === 'complete') return entry.dialogue;
      }
    }
    return q.dialogue || null;
  }

  function questPoints() {
    let pts = 0;
    for (let i = 0; i < QUESTS.length; i++) {
      if (questStatus(QUESTS[i].id) === 'complete') pts += QUESTS[i].points;
    }
    return pts;
  }

  function maxQuestPoints() {
    // Fork groups (Lantern Oath) are mutually exclusive by design, so the
    // maximum counts each fork once — a player can never earn every listed
    // point, and the journal must not promise impossible completionism.
    let pts = 0;
    const countedFork = {};
    for (let i = 0; i < QUESTS.length; i++) {
      const q = QUESTS[i];
      if (q.fork) {
        if (countedFork[q.fork]) continue;
        countedFork[q.fork] = true;
      }
      pts += q.points;
    }
    return pts;
  }

  function readyCount() {
    let n = 0;
    for (let i = 0; i < QUESTS.length; i++) {
      if (questStatus(QUESTS[i].id) === 'ready') n++;
    }
    return n;
  }

  function activeQuests() {
    const out = [];
    for (let i = 0; i < QUESTS.length; i++) {
      const st = questStatus(QUESTS[i].id);
      if (st === 'in_progress' || st === 'ready') out.push(QUESTS[i]);
    }
    return out;
  }

  function notifyRaid(msg) {
    if (RS.UI && RS.UI.showHint) RS.UI.showHint(msg, 3.6);
  }

  function onQuestEnemyDeath(enemy, regionId) {
    if (!enemy || !RS.Save) return;
    const kind = enemy.kind || (enemy.def && enemy.def.kind) || '';
    if (!kind) return;
    let dirty = false;
    // Announcements are earned only by an ACTUAL durable write. Collect them
    // during the pass and release them after the save result is known; on a
    // quota refusal the counters roll back exactly, so the next genuine kill
    // re-earns the credit once instead of a false success leaking first.
    const pendingMsgs = [];
    const undo = []; // {qSt, key, had} — exact pre-mutation step counters
    let createdSteps = null; // quest state whose empty steps map we created
    for (let i = 0; i < QUESTS.length; i++) {
      const q = QUESTS[i];
      if (q.regionId && q.regionId !== regionId) continue;
      const qSt = rawQuest(q.id);
      if (!qSt || qSt.status !== 'in_progress') continue;
      if (!qSt.steps) { qSt.steps = {}; createdSteps = qSt; }
      // Per-quest change flag: only a quest whose own step changed on this
      // death may announce newly-ready. The aggregate `dirty` still drives the
      // single save, but must never re-announce an unrelated already-ready
      // story that merely happens to be iterated after a matching quest.
      let questChanged = false;
      for (let j = 0; j < q.steps.length; j++) {
        const s = q.steps[j];
        if ((s.kind === 'kill_kind' || s.kind === 'kill_named') && s.enemyKind === kind && stepUnlocked(q, qSt, s)) {
          const prev = stepProgress(q, qSt, s);
          if (prev < s.goal) {
            undo.push({ qSt, key: s.id, had: qSt.steps[s.id] });
            qSt.steps[s.id] = prev + 1;
            dirty = true;
            questChanged = true;
            if (prev + 1 >= s.goal) {
              pendingMsgs.push('Quest step done: ' + q.title + ' — ' + s.label);
            }
          }
        }
      }
      if (questChanged && allStepsDone(q, qSt)) {
        pendingMsgs.push('Quest ready to turn in: ' + q.title + ' (Return to ' + q.giverName + ')');
      }
    }
    if (!dirty) return;
    if (RS.Save.txOpen && RS.Save.txOpen()) {
      // An open turn-in transaction owns the single durable write (txCommit);
      // queue the announcements so they release only if that write succeeds,
      // and drop with the rolled-back profile if it aborts.
      for (let m = 0; m < pendingMsgs.length; m++) {
        const msg = pendingMsgs[m];
        RS.Save.txDefer(function () { notifyRaid(msg); });
      }
      return;
    }
    if (RS.Save.save() === false) {
      // Genuine storage refusal: restore the exact pre-kill counters (status
      // derives from steps, so it reverts too) and tell the truth instead of
      // publishing an unqualified durable success. The next matching kill is
      // an ordinary retry that writes and announces once.
      for (let u = undo.length - 1; u >= 0; u--) {
        const e = undo[u];
        if (e.had === undefined) delete e.qSt.steps[e.key];
        else e.qSt.steps[e.key] = e.had;
      }
      if (createdSteps && Object.keys(createdSteps.steps).length === 0) delete createdSteps.steps;
      notifyRaid('Quest progress not saved — storage full or unavailable. Your last kill was not recorded; defeat the target again to retry.');
    } else {
      for (let m = 0; m < pendingMsgs.length; m++) notifyRaid(pendingMsgs[m]);
    }
  }

  // Legacy Haven reach_loc steps are authored in the original world's
  // coordinate space. Native continent worlds compile their own local bounds,
  // so coincidentally matching local coordinates there must never satisfy a
  // legacy location step. Authority comes from the live game world
  // (window.__game.world, as main.js exposes it) — never from player fields.
  // With no live world context the pre-existing legitimate behavior stands.
  function legacyLocationAuthority() {
    let game = null;
    try { game = (typeof window !== 'undefined' && window.__game) || null; } catch (e) { game = null; }
    const world = game && game.world;
    if (!world) return true;
    return !world.continentProfile;
  }
  // The standing continent profile, if the player actually stands on a
  // continent world — same live-world authority as legacyLocationAuthority.
  // Greenwarden saga places resolve from the profile the world compiled,
  // never from copied coordinates or player fields.
  function liveContinentProfile() {
    let game = null;
    try { game = (typeof window !== 'undefined' && window.__game) || null; } catch (e) { game = null; }
    const world = game && game.world;
    return (world && world.continentProfile) || null;
  }
  // The live world's copy of a saga place: only the standing continent
  // profile can resolve a reach_place site, so the tracker never draws an
  // arrow toward a place the player cannot actually reach.
  function livePlaceSpot(step) {
    if (!step || !step.placeId) return null;
    const profile = liveContinentProfile();
    if (!profile || !Array.isArray(profile.places)) return null;
    const place = profile.places.find(p => p && p.id === step.placeId);
    if (!place || !Number.isFinite(place.x) || !Number.isFinite(place.y)) return null;
    return place;
  }

  // Nearest actual candidate for a reach_place_any step, resolved ONLY from
  // the live world's own continent profile (place.regionId must match the
  // quest region, coordinates must be finite). Returns {place, distance} or
  // null away from the quest's own continent — no fake arrow abroad.
  function nearestPlaceAnySpot(q, step, player) {
    if (!step || !Array.isArray(step.placeIds) || !player ||
        !Number.isFinite(player.x) || !Number.isFinite(player.y)) return null;
    const profile = liveContinentProfile();
    if (!profile || profile.id !== q.regionId || !Array.isArray(profile.places)) return null;
    let best = null, bestD = Infinity;
    for (let i = 0; i < profile.places.length; i++) {
      const p = profile.places[i];
      if (!p || p.regionId !== q.regionId || !step.placeIds.includes(p.id)) continue;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      const d = Math.hypot(player.x - p.x, player.y - p.y);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best ? { place: best, distance: bestD } : null;
  }

  // Foreign-world HUD look-ahead target: an extraction step that can genuinely
  // progress on a foreign continent world (extraction credits do not depend on
  // legacy location authority) and passes its real `requires` gate. Look-ahead
  // only ever surfaces a step onQuestExtract would credit right now; it never
  // bypasses prerequisites, so ordered Veilbound chains with locked future
  // steps correctly find nothing here and keep honest Haven guidance.
  function independentExtractStep(q, qSt) {
    for (let j = 0; j < q.steps.length; j++) {
      const s = q.steps[j];
      if (s.kind !== 'extract_item' && s.kind !== 'extract_any') continue;
      if (stepProgress(q, qSt, s) >= s.goal) continue;
      if (!stepUnlocked(q, qSt, s)) continue;
      return s;
    }
    return null;
  }

  // One-shot guard so a genuine storage refusal yields a single truthful
  // retry hint, never a hint spam on every 0.45s periodic tick.
  let locSaveWarned = false;

  function onQuestLocationCheck(player) {
    if (!player || !player.alive || !RS.Save) return;
    // Continent worlds keep live region authority with World.onRegionVisit
    // and EncounterRegistry: legacy reach_loc sites never credit there. The
    // Greenwarden saga's `reach_place` steps instead resolve against the live
    // continent profile and credit only inside their own march — a foreign
    // world, another continent or an unmatched placeId stays inert.
    const legacy = legacyLocationAuthority();
    const profile = legacy ? null : liveContinentProfile();
    if (!legacy && !profile) return;
    let dirty = false;
    // Location credit must agree with durable storage: collect the credit and
    // its announcements, then release/roll back only once the actual save
    // result is known (same transaction discipline as the kill counters).
    const undo = []; // {qSt, key, had} — exact pre-mutation step counters
    let createdSteps = null; // quest state whose empty steps map we created
    const pendingMsgs = [];
    for (let i = 0; i < QUESTS.length; i++) {
      const q = QUESTS[i];
      const qSt = rawQuest(q.id);
      if (!qSt || qSt.status !== 'in_progress') continue;
      if (!qSt.steps) { qSt.steps = {}; if (!createdSteps) createdSteps = qSt; }
      for (let j = 0; j < q.steps.length; j++) {
        const s = q.steps[j];
        if (stepProgress(q, qSt, s) >= s.goal) continue;
        if (!stepUnlocked(q, qSt, s)) continue;
        let target = null;
        if (legacy) {
          if (s.kind !== 'reach_loc') continue;
          target = { x: s.x, y: s.y, r: s.r || 450, name: s.locName || s.label };
        } else if (s.kind === 'reach_place_any') {
          // Two-roads choice: the nearest ACTUAL candidate from the live own
          // region profile decides — never copied coordinates, never a foreign
          // world. Same step object reference banks later via raidVisits.
          if (q.regionId !== profile.id) continue;
          const near = nearestPlaceAnySpot(q, s, player);
          if (!near) continue;
          target = { x: near.place.x, y: near.place.y, r: s.r || 480, name: near.place.name };
        } else {
          if (s.kind !== 'reach_place' || q.regionId !== profile.id) continue;
          const place = Array.isArray(profile.places) ? profile.places.find(p => p && p.id === s.placeId) : null;
          if (!place || place.regionId !== q.regionId) continue;
          target = { x: place.x, y: place.y, r: s.r || 450, name: s.locName || s.label };
        }
        if (!Number.isFinite(target.x) || !Number.isFinite(target.y)) continue;
        const d = Math.hypot(player.x - target.x, player.y - target.y);
        if (d <= target.r) {
          if (s.bankOn) {
            witnessPlace(q, s, player, s.kind === 'reach_place_any' ? target.name : undefined);
            continue;
          }
          undo.push({ qSt, key: s.id, had: qSt.steps[s.id] });
          qSt.steps[s.id] = s.goal;
          dirty = true;
          pendingMsgs.push('Quest location reached: ' + target.name + ' (' + q.title + ')');
          if (allStepsDone(q, qSt)) {
            pendingMsgs.push('Quest ready to turn in: ' + q.title + '!');
          }
        }
      }
    }
    if (!dirty) return;
    if (RS.Save.txOpen && RS.Save.txOpen()) {
      // An open turn-in transaction owns the single durable write (txCommit);
      // queue the announcements so they release only if that write succeeds,
      // and drop with the rolled-back profile if it aborts.
      for (let m = 0; m < pendingMsgs.length; m++) {
        const msg = pendingMsgs[m];
        RS.Save.txDefer(function () { notifyRaid(msg); });
      }
      return;
    }
    if (RS.Save.save() === false) {
      // Genuine storage refusal: restore the exact pre-visit counters (status
      // derives from steps, so it reverts too) and never publish an unqualified
      // location/ready success. The next genuine same-location callback after
      // storage recovery writes once and announces once; the refusal hint is
      // shown only once per failure episode, not every periodic tick.
      for (let u = undo.length - 1; u >= 0; u--) {
        const e = undo[u];
        if (e.had === undefined) delete e.qSt.steps[e.key];
        else e.qSt.steps[e.key] = e.had;
      }
      if (createdSteps && Object.keys(createdSteps.steps).length === 0) delete createdSteps.steps;
      if (!locSaveWarned) {
        locSaveWarned = true;
        notifyRaid('Quest location progress not saved — storage full or unavailable. Your visit was not recorded; it will retry automatically while you stay at the location.');
      }
    } else {
      locSaveWarned = false;
      for (let m = 0; m < pendingMsgs.length; m++) notifyRaid(pendingMsgs[m]);
    }
  }

  function onQuestExtract(extractedList, regionId) {
    if (!RS.Save) return;
    // An omitted region (direct/API callers) resolves from the live world —
    // the same authority the arrival tracker uses. An explicit null (an
    // extraction outside any known region) still skips every region-locked
    // quest; nothing here invents a region the world does not report.
    if (regionId === undefined) {
      let game = null;
      try { game = (typeof window !== 'undefined' && window.__game) || null; } catch (e) { game = null; }
      const live = game && game.world && game.world.region && game.world.region.id;
      regionId = typeof live === 'string' && live ? live : null;
    }
    const counts = {};
    if (Array.isArray(extractedList)) {
      for (let i = 0; i < extractedList.length; i++) {
        const it = extractedList[i];
        if (!it || !it.id) continue;
        const base = it.id.split('~')[0];
        counts[it.id] = (counts[it.id] || 0) + (it.count || 1);
        if (base !== it.id) counts[base] = (counts[base] || 0) + (it.count || 1);
      }
    }
    let dirty = false;
    for (let i = 0; i < QUESTS.length; i++) {
      const q = QUESTS[i];
      if (q.regionId && q.regionId !== regionId) continue;
      const qSt = rawQuest(q.id);
      if (!qSt || qSt.status !== 'in_progress') continue;
      if (!qSt.steps) qSt.steps = {};
      for (let j = 0; j < q.steps.length; j++) {
        const s = q.steps[j];
        const prev = stepProgress(q, qSt, s);
        if (prev >= s.goal) continue;
        if (!stepUnlocked(q, qSt, s)) continue;
        if (s.kind === 'extract_any') {
          const visit = q.steps.find(step => step.bankOn === s.id);
          if (visit) {
            const game = window.__game;
            const raid = game?.raid;
            if (raid?.state !== 'extracted' || raidVisits.get(raid) !== visit ||
                raid.region?.id !== q.regionId || game.world?.region !== raid.region ||
                game.insideDungeon || !game.player?.alive) continue;
            qSt.steps[visit.id] = visit.goal;
            // A refused outer settlement rolls back both steps and retries
            // this same raid. Keep its witness until the write succeeds.
            RS.Save.txDefer(() => raidVisits.delete(raid));
          }
          qSt.steps[s.id] = s.goal;
          dirty = true;
        } else if (s.kind === 'extract_item' && Array.isArray(s.itemIds)) {
          let total = 0;
          for (let k = 0; k < s.itemIds.length; k++) total += (counts[s.itemIds[k]] || 0);
          if (total > 0) {
            qSt.steps[s.id] = Math.min(s.goal, prev + total);
            dirty = true;
          }
        }
      }
    }
    if (dirty) RS.Save.save();
  }

  // Rub an XP Lamp from Bank for any chosen skill
  function useXpLamp(lampId, skillId) {
    if (!RS.Save || !RS.ITEMS || !RS.Skills) return { ok: false, msg: 'Unavailable' };
    const def = RS.ITEMS[lampId];
    if (!def || !def.xpLamp) return { ok: false, msg: 'Not an XP lamp' };
    if (!RS.SKILLS || !RS.SKILLS[skillId]) return { ok: false, msg: 'Choose a valid skill' };
    if (RS.Save.stashCount(lampId) < 1) return { ok: false, msg: 'No lamp in Bank' };
    // Rubbing a lamp is one atomic unit against durable storage (same
    // contract as quest turn-in): txBegin snapshots the whole profile and
    // defers every autosave (including the Skills.addXp level-up save), so no
    // half-granted state — lamp removed without XP, or XP without the lamp
    // debit — can reach storage. The single txCommit write makes real storage
    // success observable and releases any deferred level-up/popup feedback
    // only then; on failure or throw, txAbort restores the exact pre-rub
    // profile (stack identity/order, XP), so a retry after storage recovery
    // grants the XP exactly once and no false success feedback leaks out.
    const failed = function (why) {
      if (RS.UI && RS.UI.showHint) RS.UI.showHint(why, 4);
      return { ok: false, msg: why };
    };
    RS.Save.txBegin();
    let levelsGained = 0;
    try {
      RS.Save.removeFromStash(lampId, 1);
      levelsGained = RS.Skills.addXp(skillId, def.xpLamp);
    } catch (err) {
      RS.Save.txAbort();
      return failed('Lamp not used — save failed. Your Bank and XP are unchanged. Try again.');
    }
    if (!RS.Save.txCommit()) {
      RS.Save.txAbort();
      return failed('Lamp not used — save failed. Your Bank and XP are unchanged. Try again.');
    }
    return {
      ok: true,
      xp: def.xpLamp,
      skillName: RS.SKILLS[skillId].name,
      levelsGained: levelsGained,
    };
  }

  // --------------------------------------------------------- Slayer Logic
  function slayerState() {
    return RS.Save ? RS.Save.getSlayer() : { task: null, points: 0, completed: 0, streak: 0, unlocks: {} };
  }

  function slayerLevel() {
    return (RS.Skills && RS.Skills.level) ? RS.Skills.level('slayer') : 1;
  }

  // Vael's hunt board: read-only preview of the next two authentic contracts.
  // A pure function of the durable completed ledger and the native level-gated
  // pool — no clock, no rolls, no new save fields, never a write. The highest
  // eligible minLv tier is always offered (so high-level players see their true
  // ceiling), and the second slot rotates as the completed count grows, so a
  // finished hunt reshuffles at least one choice. Skips and failed assigns
  // leave completed untouched, so the displayed pair stays put for a retry.
  function slayerOffers() {
    if (!RS.Save) return [];
    const lv = slayerLevel();
    const completed = Math.max(0, Math.floor((slayerState().completed) || 0));
    const eligible = [];
    for (let i = 0; i < SLAYER_TASKS.length; i++) {
      if (lv >= SLAYER_TASKS[i].minLv) eligible.push(i);
    }
    if (!eligible.length) return [];
    const top = eligible[eligible.length - 1];
    const rest = eligible.slice(0, -1);
    const picks = [top];
    if (rest.length) picks.push(rest[completed % rest.length]);
    else if (eligible.length > 1) picks.push(eligible[0]);
    picks.sort(function (a, b) { return a - b; });
    const out = [];
    for (let k = 0; k < picks.length; k++) {
      const tpl = SLAYER_TASKS[picks[k]];
      const goal = tpl.minN + (completed % (tpl.maxN - tpl.minN + 1));
      out.push({
        id: tpl.id,
        kind: tpl.kind,
        area: tpl.area,
        label: tpl.label,
        title: 'Kill ' + goal + ' ' + tpl.label,
        goal: goal,
        progress: 0,
        xpPerKill: tpl.xpPerKill,
        bonusXp: tpl.bonusXp,
        points: tpl.points,
        coins: tpl.coins,
      });
    }
    // Optional bounded challenge appended at Lv5+; the standard pair above is
    // untouched, so the two read-only deterministic offers never change.
    if (lv >= SLAYER_ELITE_OFFER.minLv) {
      out.push({
        id: SLAYER_ELITE_OFFER.id,
        kind: SLAYER_ELITE_OFFER.kind,
        area: SLAYER_ELITE_OFFER.area,
        label: SLAYER_ELITE_OFFER.title,
        title: SLAYER_ELITE_OFFER.title,
        goal: SLAYER_ELITE_OFFER.goal,
        progress: 0,
        xpPerKill: SLAYER_ELITE_OFFER.xpPerKill,
        bonusXp: SLAYER_ELITE_OFFER.bonusXp,
        points: SLAYER_ELITE_OFFER.points,
        coins: SLAYER_ELITE_OFFER.coins,
      });
    }
    return out;
  }

  function assignSlayerTask(requestedId) {
    if (!RS.Save) return { ok: false, msg: 'No save' };
    const sl = slayerState();
    if (sl.task) return { ok: false, msg: 'Already on a Slayer task' };
    const lv = slayerLevel();
    let task;
    if (arguments.length === 0) {
      // Original legacy randomized selection — unchanged, still the fallback
      // for callers that do not pick a board offer.
      const pool = [];
      for (let i = 0; i < SLAYER_TASKS.length; i++) {
        if (lv >= SLAYER_TASKS[i].minLv) pool.push(SLAYER_TASKS[i]);
      }
      const tpl = pool[Math.floor(Math.random() * pool.length)] || SLAYER_TASKS[0];
      const goal = tpl.minN + Math.floor(Math.random() * (tpl.maxN - tpl.minN + 1));
      task = {
        id: tpl.id,
        kind: tpl.kind,
        title: 'Kill ' + goal + ' ' + tpl.label,
        area: tpl.area,
        goal: goal,
        progress: 0,
        xpPerKill: tpl.xpPerKill,
        bonusXp: tpl.bonusXp,
        points: tpl.points,
        coins: tpl.coins,
      };
    } else {
      // Explicit Vael board pick: only an id from the current offers() pair is
      // valid, and the exact displayed goal/title/terms are what get persisted.
      // Value-match against the offer list — never a prototype/property lookup —
      // so null/undefined/odd strings/locked/out-of-offer ids fail closed.
      let offer = null;
      if (typeof requestedId === 'string') {
        const offers = slayerOffers();
        for (let i = 0; i < offers.length; i++) {
          if (offers[i].id === requestedId) { offer = offers[i]; break; }
        }
      }
      if (!offer) return { ok: false, msg: 'Could not assign — that hunt is not on Vael\u2019s board. Try again.' };
      task = {
        id: offer.id,
        kind: offer.kind,
        title: offer.title,
        area: offer.area,
        goal: offer.goal,
        progress: 0,
        xpPerKill: offer.xpPerKill,
        bonusXp: offer.bonusXp,
        points: offer.points,
        coins: offer.coins,
      };
    }
    if (!txSlotFree()) return { ok: false, msg: 'No task assigned — try again' };
    // Immutable expected snapshot taken before saveSlayer can mutate it.
    const expectedTask = serializedState(task);
    // Transactional durable commit (Save.tx*): the assignment and its single
    // storage write commit together; on quota refusal, throw or a silent
    // no-op save, txAbort restores the exact pre-assign profile (no task), so
    // a retry after storage recovery assigns exactly one task. The genuine
    // task RNG/pool selection above is unchanged.
    const failed = function () {
      return { ok: false, msg: 'Task not assigned — save failed. Try again.' };
    };
    RS.Save.txBegin();
    try {
      sl.task = task;
      RS.Save.saveSlayer();
      const applied = RS.Save.getSlayer().task;
      if (!applied || serializedState(applied) !== expectedTask) throw new Error('slayer task mismatch');
    } catch (err) {
      RS.Save.txAbort();
      return failed();
    }
    if (!RS.Save.txCommit()) {
      RS.Save.txAbort();
      return failed();
    }
    return { ok: true, task: task };
  }

  function skipSlayerTask() {
    if (!RS.Save) return { ok: false, msg: 'No save' };
    const sl = slayerState();
    if (!sl.task) return { ok: false, msg: 'No active task' };
    if (!txSlotFree()) return { ok: false, msg: 'Task not skipped — try again' };
    const cost = sl.points >= 10 ? 10 : 0;
    const pointsBefore = sl.points || 0;
    // Transactional durable commit (Save.tx*): the point deduction, task
    // clear and streak reset commit as one storage write; on quota refusal,
    // throw or a silent no-op save, txAbort restores the exact pre-skip
    // profile (task, points, streak), so a retry after storage recovery
    // skips exactly once. Zero-cost skips (points < 10) are unchanged.
    const failed = function () {
      return { ok: false, msg: 'Task not skipped — save failed. Try again.' };
    };
    RS.Save.txBegin();
    try {
      if (cost > 0) sl.points -= cost;
      sl.task = null;
      sl.streak = 0;
      RS.Save.saveSlayer();
      const applied = RS.Save.getSlayer();
      if (!applied || applied.task !== null || applied.streak !== 0 ||
          (applied.points || 0) !== pointsBefore - cost) {
        throw new Error('slayer skip mismatch');
      }
    } catch (err) {
      RS.Save.txAbort();
      return failed();
    }
    if (!RS.Save.txCommit()) {
      RS.Save.txAbort();
      return failed();
    }
    return { ok: true, cost: cost };
  }

  function canClaimSlayer() {
    const sl = slayerState();
    return !!(sl.task && sl.task.progress >= sl.task.goal);
  }

  function claimSlayerTask() {
    if (!RS.Save) return { ok: false, msg: 'No save' };
    const sl = slayerState();
    if (!sl.task || sl.task.progress < sl.task.goal) return { ok: false, msg: 'Task not yet complete' };
    const t = sl.task;
    const focusMul = (sl.unlocks && sl.unlocks.slayer_focus) ? 1.15 : 1.0;
    const sStats = (RS.Skills && RS.Skills.slayerStats) ? RS.Skills.slayerStats() : { pointBonus: 0 };
    const streakBonus = ((sl.streak + 1) % 5 === 0) ? 2 : 1;
    const ptsEarned = Math.max(1, Math.round(t.points * (1 + (sStats.pointBonus || 0)) * streakBonus));
    const xpEarned = Math.round(t.bonusXp * focusMul);

    // Transactional durable commit (Save.tx*): the whole credit — points,
    // completions, streak, task clear, coin grant and Slayer XP (with its
    // level-up feedback via Skills.txDefer) — commits as one storage write.
    // On quota failure or throw, txAbort restores the exact pre-claim profile
    // so a retry after storage recovery grants the reward exactly once and no
    // success feedback leaks on failure.
    RS.Save.txBegin();
    try {
      // Verify every delivery actually landed in the live profile: a silent
      // or partial credit (e.g. a stubbed/failed addCoins) must roll the whole
      // transaction back instead of committing an empty reward.
      const coinsBefore = t.coins > 0 ? RS.Save.coins() : 0;
      const xpBefore = (RS.Skills && RS.Skills.xp && xpEarned > 0) ? RS.Skills.xp('slayer') : 0;
      sl.points = (sl.points || 0) + ptsEarned;
      sl.completed = (sl.completed || 0) + 1;
      sl.streak = (sl.streak || 0) + 1;
      sl.task = null;
      if (t.coins > 0) {
        RS.Save.addCoins(t.coins, true);
        if (RS.Save.coins() - coinsBefore !== t.coins) throw new Error('coin credit mismatch');
      }
      if (RS.Skills && RS.Skills.addXp && xpEarned > 0) {
        // Exact expected credit: claims happen at the hub where the raid XP
        // multiplier is reset to 1, so the only live scaler is the diary perk
        // (getDiaryPerks evaluates on a cold cache read). addXp caps at max
        // level and stores 0.1 granularity, so compute the exact expected XP
        // delta and require it — a silent no-op or partial (short) credit
        // rolls the whole claim back instead of committing a reduced reward.
        const dp = (RS.Collection && RS.Collection.getDiaryPerks) ? RS.Collection.getDiaryPerks() : null;
        const mult = 1 + ((dp && dp.xpMul) || 0);
        const cap = RS.Skills.xpForLevel ? RS.Skills.xpForLevel(99) : Infinity;
        const expectedXp = Math.round(Math.min(cap, xpBefore + xpEarned * mult) * 10) / 10;
        RS.Skills.addXp('slayer', xpEarned);
        const actualXp = RS.Skills.xp('slayer');
        if (Math.abs((actualXp - xpBefore) - (expectedXp - xpBefore)) > 1e-6) throw new Error('xp credit mismatch');
      }
    } catch (err) {
      RS.Save.txAbort();
      return { ok: false, msg: 'Reward delivery failed — task not claimed. Try again.' };
    }
    if (!RS.Save.txCommit()) {
      RS.Save.txAbort();
      return { ok: false, msg: 'Reward delivery failed — task not claimed. Try again.' };
    }
    return { ok: true, points: ptsEarned, xp: xpEarned, coins: t.coins || 0, streak: sl.streak, streakBonus: streakBonus > 1 };
  }

  // Finite elite-hunt duplicate guard: identity of native actors already
  // credited by THIS contract only. Populated strictly after a successful
  // transaction commit, never before — a rolled-back or refused credit (e.g.
  // a silent delegated XP no-op) must not consume the actor's legitimate
  // subsequent kill. Transient by design: WeakSet, no save fields.
  const eliteHuntCredited = new WeakSet();

  // The elite_hunt contract matches only actual ordinary live elite/champion
  // ranks of any kind — never normal ranks, bosses, superunique, world bosses
  // or unassisted NPC kills. Common kills get no progress or XP from it.
  function isEliteHuntTarget(enemy) {
    if (!enemy || enemy._unassistedNpcKill) return false;
    if (enemy.def && enemy.def.boss) return false;
    if (enemy.isWorldBoss || enemy.isSuperunique) return false;
    return enemy.rank === 'elite' || enemy.rank === 'champion';
  }

  function isSlayerTarget(enemy) {
    if (!enemy) return false;
    const sl = slayerState();
    if (!sl.task || sl.task.progress >= sl.task.goal) return false;
    if (sl.task.kind === 'elite_hunt') return isEliteHuntTarget(enemy);
    const kind = enemy.kind || (enemy.def && enemy.def.kind) || '';
    if (sl.task.kind === 'boss') return !!(enemy.def && enemy.def.boss);
    return kind === sl.task.kind;
  }

  function slayerDamageBonusFor(enemy, player) {
    if (!isSlayerTarget(enemy)) return 1.0;
    let mul = 1.0;
    if (RS.Skills && RS.Skills.slayerStats) {
      const st = RS.Skills.slayerStats();
      if (st && st.damageMul > 1) mul = st.damageMul;
    }
    // Slayer helm bonus follows the genuinely worn live raid head when a live
    // combat context is supplied (mid-raid equip/unequip changes it instantly);
    // the camp loadout is only the fallback for no-live contexts. Suffix-stripped
    // base identity keeps socketed/affixed helms ('helm_slayer~gem') counting.
    let headId = null;
    if (player) {
      const liveHead = player.gearDefs && player.gearDefs.head;
      headId = typeof liveHead === 'string' ? liveHead : (liveHead && liveHead.id) || null;
    } else {
      const lo = RS.Save && RS.Save.data && RS.Save.data.loadout;
      headId = lo && lo.gear && lo.gear.head;
    }
    const headBase = typeof headId === 'string' ? headId.split('~')[0] : '';
    if (headBase === 'helm_slayer') mul += 0.15;
    if (RS.Enchanting && RS.Enchanting.getPerks) {
      const pk = RS.Enchanting.getPerks();
      if (pk && pk.slayerTaskDamage > 0) mul += pk.slayerTaskDamage;
    }
    return mul;
  }

  function onSlayerEnemyDeath(enemy) {
    if (!isSlayerTarget(enemy) || !txSlotFree()) return;
    const sl = slayerState();
    const t = sl.task;
    if (!t || t.progress >= t.goal) return;
    const eliteHunt = t.kind === 'elite_hunt';
    if (eliteHunt) {
      // Credit only genuine native personal deaths: the actor must actually
      // be down (alive === false) and an already-credited identity for this
      // NEW contract is a duplicate-callback no-op. Ordinary contract targets
      // keep their original behavior untouched.
      if (enemy._unassistedNpcKill || enemy.alive !== false) return;
      if (eliteHuntCredited.has(enemy)) return;
    }
    const focusMul = (sl.unlocks && sl.unlocks.slayer_focus) ? 1.15 : 1.0;
    const xp = Math.round((t.xpPerKill || 20) * focusMul);
    const completes = t.progress + 1 >= t.goal;

    // Transactional atomic kill credit (Save.tx*): task progress, the real
    // Skills-authoritative Slayer XP and the single durable write commit
    // together or roll back together. addXp applies the live raid multiplier
    // and diary perk itself, caps at level 99 and stores 0.1 granularity;
    // its own level-up save auto-defers while the tx is open, so even a
    // level-up or cap-straddling completion is exactly ONE storage write.
    // On quota refusal, throw, or an incorrect delegated XP credit, txAbort
    // restores the exact pre-kill profile — progress, XP, deferred session
    // credit and feedback — so the next genuine kill re-earns the credit
    // exactly once (no phantom session, no partial state, no re-minting).
    RS.Save.txBegin();
    try {
      t.progress = Math.min(t.goal, t.progress + 1);
      // Match addXp's order: scale the award, cap the total, then round
      // to tenths. At the cap a successful kill grants exactly zero XP.
      const skills = RS.Skills;
      const scaled = xp * skills.xpMultiplier('slayer');
      const total = Math.min(skills.xpForLevel(99), skills.xp('slayer') + scaled);
      const expected = Math.round(total * 10) / 10;
      skills.addXp('slayer', xp);
      if (skills.xp('slayer') !== expected) throw new Error('slayer kill XP credit mismatch');
      if (completes) {
        // Completion hint rides the same transaction: released only after the
        // commit write actually succeeds and dropped with the rolled-back
        // profile on refusal/abort — once per task, never on a failed credit.
        RS.Save.txDefer(function () {
          notifyRaid('SLAYER TASK COMPLETE! Return to Vael at Haven Crossing for +' + t.points + ' Slayer Points!');
        });
      }
    } catch (err) {
      RS.Save.txAbort();
      return;
    }
    if (!RS.Save.txCommit()) {
      // Genuine storage refusal: restore the exact pre-kill counters and stay
      // silent — the next genuine matching kill is an ordinary retry that
      // writes, credits and announces exactly once.
      RS.Save.txAbort();
      return;
    }
    // Only a committed credit consumes the elite-hunt identity guard, so a
    // rolled-back/refused transaction never blocks a legitimate retry.
    if (eliteHunt) eliteHuntCredited.add(enemy);
  }

  function buySlayerReward(rewardId) {
    if (!RS.Save) return { ok: false, msg: 'No save' };
    let entry = null;
    for (let i = 0; i < SLAYER_SHOP.length; i++) if (SLAYER_SHOP[i].id === rewardId) { entry = SLAYER_SHOP[i]; break; }
    if (!entry) return { ok: false, msg: 'Unknown reward' };
    const sl = slayerState();
    if (entry.unlock && sl.unlocks && sl.unlocks[entry.unlock]) return { ok: false, msg: 'Already unlocked' };
    if ((sl.points || 0) < entry.cost) return { ok: false, msg: 'Need ' + entry.cost + ' Slayer Points' };

    // Transactional durable commit (Save.tx*): the exact points debit, unlock
    // flag and item/coin delivery commit as one storage write. On quota
    // failure or throw, txAbort restores the exact pre-purchase profile, so a
    // retry grants the purchase exactly once with no partial debit/credit.
    RS.Save.txBegin();
    try {
      // Verify every delivery actually landed: silent/partial item or coin
      // credit must roll back the whole purchase, not commit a silent no-op.
      const deliver = {};
      if (entry.item) deliver[entry.item.id] = (deliver[entry.item.id] || 0) + (entry.item.count || 1);
      if (Array.isArray(entry.items)) {
        for (let i = 0; i < entry.items.length; i++) {
          const x = entry.items[i];
          deliver[x.id] = (deliver[x.id] || 0) + (x.count || 1);
        }
      }
      const itemBefore = {};
      for (const id in deliver) itemBefore[id] = RS.Save.stashCount(id);
      const coinsBefore = entry.coins ? RS.Save.coins() : 0;
      sl.points -= entry.cost;
      if (entry.unlock) {
        if (!sl.unlocks) sl.unlocks = {};
        sl.unlocks[entry.unlock] = true;
      }
      if (entry.item) RS.Save.addToStash([{ id: entry.item.id, count: entry.item.count || 1 }], true);
      if (Array.isArray(entry.items)) {
        RS.Save.addToStash(entry.items.map(function (x) { return { id: x.id, count: x.count || 1 }; }), true);
      }
      if (entry.coins) {
        RS.Save.addCoins(entry.coins, true);
        if (RS.Save.coins() - coinsBefore !== entry.coins) throw new Error('coin credit mismatch');
      }
      for (const id in deliver) {
        if (RS.Save.stashCount(id) - itemBefore[id] !== deliver[id]) throw new Error('item credit mismatch');
      }
    } catch (err) {
      RS.Save.txAbort();
      return { ok: false, msg: 'Purchase failed — no points spent. Try again.' };
    }
    if (!RS.Save.txCommit()) {
      RS.Save.txAbort();
      return { ok: false, msg: 'Purchase failed — no points spent. Try again.' };
    }
    return { ok: true, entry: entry };
  }

  // --------------------------------------------------------- Hub Shop Logic
  function shopCatalog(cat) {
    const out = [];
    for (let i = 0; i < SHOP_CATALOG.length; i++) {
      const e = SHOP_CATALOG[i];
      if (!RS.ITEMS || !RS.ITEMS[e.itemId]) continue;
      if (!cat || cat === 'all' || e.cat === cat) {
        out.push(Object.assign({}, e, { def: RS.ITEMS[e.itemId] }));
      }
    }
    return out;
  }

  function buyShopEntry(entryId) {
    if (!RS.Save) return { ok: false, msg: 'No save' };
    let entry = null;
    for (let i = 0; i < SHOP_CATALOG.length; i++) if (SHOP_CATALOG[i].id === entryId) { entry = SHOP_CATALOG[i]; break; }
    if (!entry || !RS.ITEMS || !RS.ITEMS[entry.itemId]) return { ok: false, msg: 'Item unavailable' };
    if (entry.materials) return buyBarterEntry(entry);
    if (RS.Save.coins() < entry.price) return { ok: false, msg: 'Need ' + entry.price + ' gp' };

    // Transactional durable commit (Save.tx*): the exact coin debit and the
    // item grant commit as one observable storage write. On quota failure or
    // throw, txAbort restores the exact pre-purchase profile, so a retry after
    // storage recovery grants the purchase exactly once — never coins spent
    // with no goods, never a silent no-op reported as a success.
    const coinsBefore = RS.Save.coins();
    const itemBefore = RS.Save.stashCount(entry.itemId);
    RS.Save.txBegin();
    try {
      if (!RS.Save.spendCoins(entry.price, true)) throw new Error('coin debit failed');
      if (coinsBefore - RS.Save.coins() !== entry.price) throw new Error('coin debit mismatch');
      RS.Save.addToStash([{ id: entry.itemId, count: entry.qty }], true);
      if (RS.Save.stashCount(entry.itemId) - itemBefore !== entry.qty) throw new Error('item credit mismatch');
    } catch (err) {
      RS.Save.txAbort();
      return { ok: false, msg: 'Purchase failed — no coins spent. Try again.' };
    }
    if (!RS.Save.txCommit()) {
      RS.Save.txAbort();
      return { ok: false, msg: 'Purchase failed — no coins spent. Try again.' };
    }
    return { ok: true, entry: entry, name: RS.ITEMS[entry.itemId].name };
  }

  // Elder's Ink barter: exact material debits verified against immutable
  // pre-debit counts (a silent no-op debit can never pass), the scroll is
  // credited once inside the same Save.tx transaction, and any refusal,
  // short stock, mismatch or quota/throw rolls back the full profile so a
  // retry after storage recovery grants exactly once. No coins, no XP.
  // Nested-transaction safety: if another Save transaction is already open,
  // its snapshot owns the only durable write — a nested begin/commit here
  // would flush the outer profile (even half-staged mutations) early and a
  // later outer abort could never undo it. Refuse before opening any
  // transaction or touching any state; the caller retries once the outer tx
  // closes. Ordinary shop rows are deliberately untouched.
  function buyBarterEntry(entry) {
    if (!txSlotFree()) return { ok: false, msg: 'Commission busy — try again' };
    const mats = entry.materials;
    if (!Array.isArray(mats) || !mats.length) return { ok: false, msg: 'Barter unavailable' };
    const used = equippedCounts();
    const need = [];
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i];
      if (!m || typeof m.id !== 'string' || !(m.n > 0) || Math.floor(m.n) !== m.n) {
        return { ok: false, msg: 'Barter unavailable' };
      }
      if (!RS.ITEMS || !RS.ITEMS[m.id]) return { ok: false, msg: 'Barter unavailable' };
      const spare = Math.max(0, RS.Save.stashCount(m.id) - (used[m.id] || 0));
      if (spare < m.n) {
        return { ok: false, msg: 'Need ' + m.n + '× ' + RS.ITEMS[m.id].name + ' in bank' };
      }
      need.push({ id: m.id, n: m.n, before: RS.Save.stashCount(m.id) });
    }
    const itemBefore = RS.Save.stashCount(entry.itemId);
    RS.Save.txBegin();
    try {
      for (let i = 0; i < need.length; i++) {
        const m = need[i];
        if (!RS.Save.removeAnyFromStash(m.id, m.n)) throw new Error('material debit failed');
        // Trust the real bank count, never the debit return value alone.
        if (RS.Save.stashCount(m.id) !== m.before - m.n) throw new Error('material debit mismatch');
      }
      RS.Save.addToStash([{ id: entry.itemId, count: entry.qty }], true);
      if (RS.Save.stashCount(entry.itemId) - itemBefore !== entry.qty) throw new Error('item credit mismatch');
    } catch (err) {
      RS.Save.txAbort();
      return { ok: false, msg: 'Barter failed — materials kept. Try again.' };
    }
    if (!RS.Save.txCommit()) {
      RS.Save.txAbort();
      return { ok: false, msg: 'Barter failed — materials kept. Try again.' };
    }
    return { ok: true, entry: entry, name: RS.ITEMS[entry.itemId].name };
  }

  function sellPriceOf(itemId) {
    const def = RS.ITEMS && RS.ITEMS[itemId];
    if (!def || itemId === 'coins') return 0;
    const base = typeof def.value === 'number' && def.value > 0 ? def.value : 4;
    return Math.max(1, Math.floor(base * 0.6));
  }

  function equippedCounts() {
    const used = {};
    const lo = RS.Save && RS.Save.data && RS.Save.data.loadout;
    if (!lo) return used;
    if (lo.gear) {
      const keys = Object.keys(lo.gear);
      for (let i = 0; i < keys.length; i++) {
        const id = lo.gear[keys[i]];
        if (id) used[id] = (used[id] || 0) + (keys[i] === 'ammo' ? (lo.ammoCount || 1) : 1);
      }
    }
    if (Array.isArray(lo.meds)) {
      for (let i = 0; i < lo.meds.length; i++) if (lo.meds[i]) used[lo.meds[i]] = (used[lo.meds[i]] || 0) + 1;
    }
    return used;
  }

  function sellableStash() {
    if (!RS.Save || !RS.Save.data || !Array.isArray(RS.Save.data.stash)) return [];
    const used = equippedCounts();
    const out = [];
    const stash = RS.Save.data.stash;
    for (let i = 0; i < stash.length; i++) {
      const s = stash[i];
      if (!s || s.id === 'coins' || s.count <= 0) continue;
      const def = RS.ITEMS && RS.ITEMS[s.id];
      if (!def || def.xpLamp) continue;
      const spare = Math.max(0, s.count - (used[s.id] || 0));
      if (spare <= 0) continue;
      out.push({ id: s.id, def: def, count: spare, unitPrice: sellPriceOf(s.id) });
    }
    out.sort(function (a, b) { return (b.unitPrice * b.count) - (a.unitPrice * a.count); });
    return out;
  }

  function sellItem(itemId, qty) {
    if (!RS.Save) return { ok: false, msg: 'No save' };
    const list = sellableStash();
    let row = null;
    for (let i = 0; i < list.length; i++) if (list[i].id === itemId) { row = list[i]; break; }
    if (!row || row.count <= 0) return { ok: false, msg: 'Equipped or none available to sell' };
    const n = Math.min(row.count, Math.max(1, Math.floor(qty || 1)));
    const earned = n * row.unitPrice;

    // Transactional durable commit (Save.tx*): the exact spare-item debit and
    // coin credit commit as one storage write. Equipped protection above is
    // never touched; on quota failure or throw, txAbort restores the exact
    // pre-sale profile, so a retry sells exactly n spares for exactly earned
    // coins — no lost goods, no phantom coins, no false success.
    const itemBefore = RS.Save.stashCount(itemId);
    const coinsBefore = RS.Save.coins();
    RS.Save.txBegin();
    try {
      if (!RS.Save.removeFromStash(itemId, n)) throw new Error('item debit failed');
      if (itemBefore - RS.Save.stashCount(itemId) !== n) throw new Error('item debit mismatch');
      RS.Save.addCoins(earned, true);
      if (RS.Save.coins() - coinsBefore !== earned) throw new Error('coin credit mismatch');
    } catch (err) {
      RS.Save.txAbort();
      return { ok: false, msg: 'Sale failed — items kept. Try again.' };
    }
    if (!RS.Save.txCommit()) {
      RS.Save.txAbort();
      return { ok: false, msg: 'Sale failed — items kept. Try again.' };
    }
    return { ok: true, count: n, earned: earned, name: row.def.name };
  }

  // --------------------------------------------------------- Live HUD Entries
  function getHudEntries(player) {
    const rows = [];
    const sl = slayerState();
    if (sl.task) {
      const t = sl.task;
      const done = t.progress >= t.goal;
      rows.push({
        id: 'slayer_' + t.id,
        tag: 'SLAYER',
        short: t.title,
        done: done,
        meta: done ? 'TURN IN' : (t.progress + '/' + t.goal),
      });
    }
    const act = activeQuests();
    for (let i = 0; i < act.length && rows.length < 3; i++) {
      const q = act[i];
      const qSt = rawQuest(q.id);
      if (allStepsDone(q, qSt)) {
        rows.push({
          id: 'quest_' + q.id,
          tag: 'QUEST',
          short: q.title,
          done: true,
          meta: 'TURN IN',
        });
        continue;
      }
      // Show first incomplete step. In a foreign world a legacy reach_loc
      // step cannot progress; if the same quest carries a genuinely unlocked
      // independent extraction step, show that actionable step instead of the
      // unwalkable one (requires gates still enforced via stepUnlocked).
      const foreignWorld = !legacyLocationAuthority();
      let shown = null;
      for (let j = 0; j < q.steps.length; j++) {
        const s = q.steps[j];
        if (stepProgress(q, qSt, s) < s.goal) { shown = s; break; }
      }
      if (shown && foreignWorld && shown.kind === 'reach_loc' && player && RS.CFG) {
        const alt = independentExtractStep(q, qSt);
        if (alt) shown = alt;
      }
      if (shown) {
        const s = shown;
        const p = stepProgress(q, qSt, s);
        let shortText = s.label;
        let meta = s.goal > 1 ? (p + '/' + s.goal) : '';
        if (s.kind === 'reach_loc' && player && RS.CFG) {
          if (foreignWorld) {
            // Legacy reach_loc coordinates are authored in the original
            // world's space and cannot progress on foreign continent
            // worlds; a local arrow/distance there would be a false
            // direction, so show honest Haven guidance instead.
            meta = 'RETURN TO HAVEN';
          } else {
            const dM = Math.max(0, Math.round(Math.hypot(s.x - player.x, s.y - player.y) * RS.CFG.metersPerPx));
            const dirs = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
            const ang = Math.atan2(s.y - player.y, s.x - player.x);
            const dir = dirs[((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8];
            meta = dir + ' ' + dM + 'm';
          }
        } else if (s.bankOn && player && RS.CFG) {
          // Saga places resolve only from the standing continent profile;
          // anywhere else the tracker admits the site is unreachable rather
          // than drawing an arrow at coordinates the world does not contain.
          // reach_place_any names the nearest ACTUAL candidate site instead.
          const anySpot = s.kind === 'reach_place_any' ? nearestPlaceAnySpot(q, s, player) : null;
          const spot = s.kind === 'reach_place_any' ? (anySpot ? anySpot.place : null) : livePlaceSpot(s);
          if (spot) {
            if (s.kind === 'reach_place_any') shortText = spot.name;
            const dM = Math.max(0, Math.round(Math.hypot(spot.x - player.x, spot.y - player.y) * RS.CFG.metersPerPx));
            const dirs = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
            const ang = Math.atan2(spot.y - player.y, spot.x - player.x);
            const dir = dirs[((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8];
            meta = dir + ' ' + dM + 'm';
          } else if (s.kind === 'enter_vault' && window.__game?.dungeon === s.placeId) {
            meta = window.__game.world.runePuzzle?.solved ? 'ENTER ROOT DOOR' : 'LIGHT BOTH RUNES';
          } else if (s.kind === 'reach_place_any') {
            // Honest foreign guidance: no fake direction toward sites the
            // current world does not contain.
            meta = 'TRAVEL TO FROSTVEIL';
          } else {
            meta = 'TRAVEL TO VERDANT';
          }
        }
        rows.push({
          id: 'quest_' + q.id + '_' + s.id,
          tag: 'QUEST',
          short: shortText,
          done: false,
          meta: meta || 'ACTIVE',
        });
      }
    }
    return rows;
  }

  // --------------------------------------------------------- Exports
  RS.NPCS = NPCS;
  RS.Quests = {
    list: QUESTS,
    get: getQuestDef,
    raw: rawQuest,
    status: questStatus,
    stepProgress: stepProgress,
    start: startQuest,
    turnIn: turnInQuest,
    questPoints: questPoints,
    maxQuestPoints: maxQuestPoints,
    readyCount: readyCount,
    activeQuests: activeQuests,
    onEnemyDeath: onQuestEnemyDeath,
    onLocationCheck: onQuestLocationCheck,
    onExtract: onQuestExtract,
    onSecretVaultEntry,
    useXpLamp: useXpLamp,
    dialogueFor: questDialogue,
    getHudEntries: getHudEntries,
    gateQuests: questGateDefs,
    gateLocked: questGateLocked,
  };
  RS.Slayer = {
    tasks: SLAYER_TASKS,
    shop: SLAYER_SHOP,
    state: slayerState,
    offers: slayerOffers,
    assign: assignSlayerTask,
    skip: skipSlayerTask,
    canClaim: canClaimSlayer,
    claim: claimSlayerTask,
    isTarget: isSlayerTarget,
    damageBonusFor: slayerDamageBonusFor,
    onEnemyDeath: onSlayerEnemyDeath,
    buyReward: buySlayerReward,
  };
  RS.Shop = {
    catalog: shopCatalog,
    buy: buyShopEntry,
    sellPrice: sellPriceOf,
    sellableStash: sellableStash,
    sell: sellItem,
    // Spare bank count excluding equipped gear — the barter afford gate.
    spareCount: function (itemId) {
      if (!RS.Save || !RS.Save.stashCount) return 0;
      return Math.max(0, RS.Save.stashCount(itemId) - (equippedCounts()[itemId] || 0));
    },
  };
})();

