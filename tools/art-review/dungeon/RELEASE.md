# Dungeon v38 offline replay

Use clean worktrees for db3f3e06b7fea5d4d8c3cfbe688ee64717e44d37 (v37) and 81bf03427bbbf2d5420b363d851e213e9fd122ad (v38). The latter contains exactly the 14 approved dungeon files from ca11c59474d335a21fff662f49abb0b080d780a1 and the worker change. Node needs Playwright and Chromium. Set CHROME_PATH if necessary.

    node dungeon-upgrade.js /path/to/v38 /tmp/result.json /path/to/v37

One Chromium context installs v37, updates the same registration and switches offline after only the v38 cache remains. All 534 paths survive. Two new kit JPEGs join them. The script compares all 536 cached SHA-256 values with disk and requests each URL offline. For index.html it compares the cached bytes because the worker injects update code into the served document. Checks cover all 76 boot references and the approved dungeon, chest and hero hashes. See dungeon-upgrade.json for the receipt. This check covers worker behavior and payloads. Native visual, collision and performance review runs separately.

The external merge at 893815225ef33ccb36daf7db8e6cbb2e17cf4bae includes #260 and #261. Its tree 803e9aff90bce279af86f3edca5f8048f89644a3 matches the offline replay using parent b841a9ee3cb86a3c77d3fedf10f4d8a6138080b0 and the normal merge of the pinned head above. See upgrade-merged.json.
