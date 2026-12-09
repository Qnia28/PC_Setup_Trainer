# sfinder-wasm vendor boundary

This directory isolates [`Qnia28/sfinder_wasm`](https://github.com/Qnia28/sfinder_wasm)
from QniaPC's application code so frequent solver updates remain bounded.

- `upstream/` is the byte-preserved Release 4.0.0 product dependency closure from
  the checksum-verified `D:\AI\sfinder-wasm\release\4.0.0` archive set
  (commit `b114501`), refreshed on 2026-12-10. The ZIP's complete 301-file
  inventory was verified before selecting the 279-file product/legal/metadata
  projection.
- `release-manifest.json` records source commit, entry points, dynamic dependency
  edges, per-file SHA-256 identities, archive and predecessor identities,
  exclusions, historical superseded removals and the current scope delta.
- The project-owned `.gitattributes` disables upstream text conversion so those
  byte identities survive Windows checkouts; it is not copied from the release.
- QniaPC integration instructions, release notes, changelogs, validation reports,
  README files, and end-user guide drafts from the source workspace are not part
  of the vendored snapshot.
- Runtime modules, nested Workers, browser/Node CP-SAT glue, four WASM binaries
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
  are dispatched by upstream `src/worker-runtime.mjs`; batch requests by
  `src/batch-worker-runtime.mjs`.
- Refresh only under an authorized contract: resolve the dependency closure,
  preserve legal payload and relative paths, remove investigated superseded
  artifacts, then review the narrow `src/solver/` compatibility boundary.

Release 4.0.0 project-owned code is Apache-2.0. LICENSE, NOTICE, third-party
licenses and the supplied Eigen and HiGHS sources are retained. Primary Auto uses
Rust or ORTools, with HiGHS for unsupported ORTools environments. Runtime errors
remain errors. Browser JSPI, SharedArrayBuffer and COOP/COEP are required for
ORTools, but not for the fallback.

Do not add QniaPC-specific behavior inside `upstream/`. This separation allows a
future upstream refresh to be reviewed as a bounded vendor diff.

Minimals and per-save minimals accept `secondary`, defaulting to bounded
`"auto"`; use `"quality"` for a complete quality proof. The removed
`exactHumanQuality` option throws rather than silently changing meaning. Minimum
cardinality and coverage remain exact in every mode. Keep all nested Worker
modules when bundling. Earlier migration evidence:
`md/handoffs/20261021/SFINDER_320_INTEGRATION.md`,
`md/handoffs/20261024/SFINDER_321_INTEGRATION.md`.

Releases 3.2.2–3.3.1 kept the Worker request formats. 3.2.3 stopped two- and
three-row solves from fetching the four-row legal-board pack. 3.3.0 sped up
Minimals, Saves and pattern search and added `src/cover-percent-targets.mjs`
(adapted from py-fumen-util, MIT). 3.3.1 reduced first-request time.

4.0.0 changes the public API; QniaPC adapts it in `src/solver/` and its callers:

- Requests and the single-queue/per-save responses use `clear` instead of
  `targetLines`. 4.0 ignores `targetLines` without an error.
- Minimals backend metadata (`cardinalityBackend`, `primaryResolved`, ...) moved
  under `diagnostics`, also per piece in per-save results.
- `secondary: "quality"` proves the optimal quality but no longer the stable-ID
  tie-break, so a different equally optimal set may be returned.
- `filterWorkers`, `singleSaveMask`, `outcomeCache`, `primaryProof` and the
  CP-SAT delay options were removed. Fast budgets must be integers in
  `0..0xfffffffd`; `0` skips the stage.
- Worker messages are v2 (`type: progress|result|error`). QniaPC's Workers and
  client follow v2 through upstream `worker-bridge.mjs`; the PC Worker adds
  `recycle: true` to a terminal message when the Worker must be replaced.
- Five- and six-row solvers share the four-row legal tables.
