# Dungeon v38 offline replay

Use clean worktrees for fd2c70e8abbdde46ab676e3512a9a3b44ee03e75 (v37) and b727e60b8498b8ee9b98c4747d0796f313891275 (v38). The latter contains exactly the 14 approved dungeon files from ca11c59474d335a21fff662f49abb0b080d780a1 and the worker change. Node needs Playwright and Chromium. Set CHROME_PATH if necessary.

    node dungeon-upgrade.js /path/to/v38 /tmp/result.json /path/to/v37

One Chromium context installs v37, updates the same registration and switches offline after only the v38 cache remains. All 534 paths survive. Two new kit JPEGs join them. The script compares all 536 cached SHA-256 values with disk and requests each URL offline. For index.html it compares the cached bytes because the worker injects update code into the served document. Checks cover all 76 boot references and the approved dungeon, chest and hero hashes. See dungeon-upgrade.json for the receipt. This check covers worker behavior and payloads. Native visual, collision and performance review runs separately.
