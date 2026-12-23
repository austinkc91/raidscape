# Articulated chest release

Head d417b66351bbe2c084026fb9cac01ef2d84e6e02 incorporates 556d6cdd1b38bb5fc8adae43381d69e59ddbbc8c and exactly the four verified db3ac4f7 chest assets. Native review was performed independently on db3ac4f7. The matched supplemental view covers the hollow cavity, bands and hinge. Combat interferes with visual review of the original timing fixture.

Use Node and Playwright with CHROME_PATH set to Chromium where necessary.

    node chest-upgrade.js CANDIDATE_d417b663 FRESH_OUTPUT.json BASE_556d6cdd

The same registration moves from v36 to v37. All 532 old URLs are retained and both chest maps are added. The test compares all 534 offline resources, the exact four approved asset digests and the corrected hero. The index digest uses the raw cached document because the served document contains an injected updater.
