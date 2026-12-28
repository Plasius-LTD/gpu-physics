# Combined P + S-direct + C-direct hardware comparison

Serve the unpacked kit on localhost with `python3 -m http.server 8765 --bind 127.0.0.1`.
Open http://127.0.0.1:8765/bracket.html on the physical device. Check
the actual renderer, nonfallback status and timestamp-query support. Keep
the tab foregrounded and run one job at a time. Save JSON after each run.

1. First five ticks compares six samples (initial plus five individual ticks).
2. Full replay runs all 29 checks and compares all 97 samples including
   positions, velocity, contact totals, edge states, active groups, metrics
   and fragments. Only dispatch counts are excluded. Both D repeats
   and K should match. The prior D full normalized digest was
   7536c11dbf0afc61f3098d076761a2b78920ab8ed9861aa4f3f914d81d5d74da.
3. Crash timing runs D, K, D through the installed benchmark, 10 warmups,
   240 measured frames and two fixed ticks per frame. Compare resident and
   readback wall times separately, including median, p95, p99 and worst.
   Check GPU timestamps when available. Target resident wall p95 under 5 ms.
4. Run chamber timing separately as a load control. Do not use a timing
   run with a fallback adapter to claim hardware performance.

The same page exposes `await window.checkBracket("early")`,
`await window.checkBracket("full")`, `await window.runBracket()` and
`await window.runBracket({scene:"closed"})`. Save the returned arrays.
The full replay does not suppress any GPU work. Use the existing isolated
missing-device and suppressed-dispatch harness with the root api.js for
those six negative controls. The standalone budget.html runs K alone.

The controls in the original isolation kit were combined by replacing
PSC's projectIslands function with S-direct's, and collisionIsland with
C-direct's. No other shader edits were made. The module passed to
createShaderModule is checked by the Node regression test. Inactive
helpers and queue construction are intentionally retained for this
comparison. This is a diagnostic candidate, not a release.

The hardware kit includes api/D.js from the archived D consumer,
api/K.js and its duplicate api.js from K's clean install. The included
tarball uses the unchanged package manifest version. Do not install
that version from the registry for this comparison.
