# sfinder-wasm vendor boundary

This directory isolates [`Qnia28/sfinder_wasm`](https://github.com/Qnia28/sfinder_wasm)
from QniaPC's application code so frequent solver updates remain bounded.

- `upstream/` is the byte-preserved Release 4.2.1 product dependency closure from
  the checksum-verified `D:\AI\sfinder-wasm\release\4.2.1` archive set
  (commit `e035bfd`), refreshed on 2026-12-28. It replaces Release 4.2.0
  (`f18a743`). The ZIP's complete 316-file inventory was verified
  before selecting the 293-file product/legal/metadata projection.
- `release-manifest.json` records source commit, entry points, dynamic dependency
  edges, per-file SHA-256 identities, archive and predecessor identities,
  exclusions, historical superseded removals and the current scope delta.
- The project-owned `.gitattributes` disables upstream text conversion so those
  byte identities survive Windows checkouts; it is not copied from the release.
- QniaPC integration instructions, release notes, changelogs, validation reports,
  README files, and end-user guide drafts from the source workspace are not part
  of the vendored snapshot.
- Runtime modules (including the bundled `tetris-fumen`), nested Workers, browser/Node CP-SAT glue, four WASM binaries
  (PC, batch, HiGHS and CP-SAT; Node reuses the browser CP-SAT binary), and the
  four-line legal-board pack stay in their upstream relative layout. No tests,
  benchmarks, Rust/build sources, scripts, user guides, release documentation or
  upstream Worker clients are copied.
- `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`, and all release `third_party/`
  files remain, including the corresponding Eigen and HiGHS sources required for
  redistribution. These are legal payload, not runtime dependencies.
- Two pre-existing `.gitignore` files are preserved unchanged because the task
  prohibits `.gitignore` edits; they do not add build sources to the product.
- QniaPC's persistent Worker lifecycle, 128 MiB recycle policy, post-HiGHS
  recycle and Worker client live under `src/solver/`. PC requests
  are dispatched by upstream `src/pc-worker-runtime.mjs`; batch requests by
  `src/batch-worker-runtime.mjs`. The upstream Worker clients and Worker entry
  files are not vendored.
- Refresh only under an authorized contract: resolve the dependency closure,
  preserve legal payload and relative paths, remove investigated superseded
  artifacts, then review the narrow `src/solver/` compatibility boundary.

Release 4.2.1 project-owned code is Apache-2.0. LICENSE, NOTICE, third-party
licenses and the supplied Eigen and HiGHS sources are retained. Size solver Auto
starts in Rust and hands off to CP-SAT, or to HiGHS where CP-SAT is unsupported.
Runtime errors remain errors. Browser JSPI, SharedArrayBuffer and COOP/COEP are required for
CP-SAT, but not for the fallback.

Do not add QniaPC-specific behavior inside `upstream/`. This separation allows a
future upstream refresh to be reviewed as a bounded vendor diff.

Minimals and per-save minimals take `sizeSolver` and `quality` (`bounded` by
default; `optimal` proves quality). Minimum cardinality and coverage remain
exact in every mode. Keep all nested Worker modules when bundling. Earlier
migration evidence: `md/handoffs/20261021/SFINDER_320_INTEGRATION.md`,
`md/handoffs/20261024/SFINDER_321_INTEGRATION.md`.
Releases 3.2.2–3.3.1 kept the Worker request formats. 3.2.3 stopped two- and
three-row solves from fetching the four-row legal-board pack. 3.3.0 sped up
Minimals, Saves and pattern search and added `src/cover-percent-targets.mjs`
(adapted from py-fumen-util, MIT). 3.3.1 reduced first-request time.

4.0.0 changes the public API; QniaPC adapts it in `src/solver/` and its callers:

- Requests use `clear` instead of `targetLines`. The PC runtime rejects the
  3.3.1 option names with a `RangeError` naming the replacement.
- Minimals options: `primary` is `sizeSolver` (`'ortools'` is `'cpsat'`),
  `secondary` is `quality` (`bounded` / `optimal` / `refine`) plus
  `qualitySolver`, `secondaryWorkers` is `qualityWorkers`, the fast budgets are
  `qualityTuning` fields and the diagnostics flags are `telemetry`.
- Results: `humanQualityExact` is `qualityProven`, `saveSuccess` is `success`,
  Batch `count` is `solutionCount` and `coverTargets` is `targets`. Minimals
  `diagnostics` is grouped into `size`, `quality` and `telemetry`; QniaPC
  reads `size.resolved` for HiGHS recycling and the result metadata.
- Batch kinds are `cover-percent` and `congruent-cover`; `mirror` is boolean.
- Optimal quality proves the optimum but not the stable-ID tie-break, so a
  different equally optimal set may be returned.
- Worker messages are v2 (`type: progress|result|error`; progress phases
  `ready`, `enumerate`, `cover-size`, `quality-probe`, `quality-solve`,
  `solve`, `encode`). QniaPC's Workers and client follow v2 through upstream
  `worker-bridge.mjs`; the PC Worker adds `recycle: true` to a terminal message
  when the Worker must be replaced.
- Five- and six-row solvers share the four-row legal tables.

Changes from 4.0.1 to 4.2.0 that QniaPC depends on:

- The Workers reject input keys that the request kind does not take, even when
  the value is `undefined`. `commandWorkerOptions` in
  `src/sfinderPages/commandModel.ts` selects the keys per command. `minimals`
  takes no `title`.
- `useHold`, `blueGarbage` and `mirror` must be booleans.
- PC commands include the first page's locked piece, and throw `RangeError` when
  the empty cell count or the queue length cannot complete a PC.
- `tetris-fumen` is bundled under `src/vendor/tetris-fumen/`. QniaPC's own code
  still uses its npm dependency.
- After a WASM trap both runtimes discard their instances and recover.
- Not used by QniaPC: `sizeTimeLimitMs` and the Batch Worker's
  `compactCovered` transfer.

4.2.1 prefers solutions that are easier to place instead of those with the most
piece orders, so preferred solutions can differ from 4.2.0; the minimum size and
coverage do not. `playableOrderCount` is renamed `placementQuality` (4 easiest to
1 hardest). QniaPC does not display it.
