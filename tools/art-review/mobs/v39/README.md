# v39 offline test

The release head 33725694b509b766b1a6340ff07f1d7dc275fbe9 carries forward v38 main 893815225ef33ccb36daf7db8e6cbb2e17cf4bae. Its renderer, eight enemy GLBs and grain PNG match 8b4ac98bc51b10bdb4d80f2c1415698287bf18f0 byte for byte. Tree 38248c3bad2751da55238ee3482bcbfdf55a57ac.

    node mob-upgrade.js /path/to/v39 /tmp/v39-result.json /path/to/v38

Use Node with Playwright and Chromium. CHROME_PATH can override the binary. One browser context installs v38, updates the registration, waits for retirement of v38, then goes offline. All 536 old paths survive. The only new URL is assets/models/enemies/mob_grain.png. The test compares 537 cached SHA-256 values and requests all URLs offline. It checks raw index.html before runtime injection and compares fetched bytes directly for other files. The only changes allowed to old files are the eight models and js/scene3d.js. Hero, chest, dungeon and #261 loot UI hashes are pinned.

The independent reviewer approved 8b4ac98 on Metal. The strict result remains EXIT2 for resident geometry counts 198 → 164. The separate direction-aware decision was based on 180 nonenemy draw records and 129 nonenemy geometries on each side, all 16 required enemy draws and 53,300 enemy triangles. One particle count changed from five to four. Texture count went from 50 to 51, frame rate held at 59.9 FPS. Independent receipt reference supplied by reviewer is libfile_fde3_f-d5a04190f91481919840e0884087fc93_7a1cd0f07cac81918d5c6d7e07289771. The raw Metal evidence remains with that archive. The test threshold has not changed.
