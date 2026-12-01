# sfinder-wasm vendor boundary

This directory isolates [`Qnia28/sfinder_wasm`](https://github.com/Qnia28/sfinder_wasm)
from QniaPC's application code so frequent solver updates remain bounded.

- `upstream/` is the byte-preserved Release 3.3.0 product dependency closure from
  the checksum-verified `D:\AI\sfinder-wasm\files\release-3.3.0` archive set
  (commit `b6119f6`), refreshed on 2026-12-01. The ZIP's complete 334-file
  inventory was verified before selecting the 313-file product/legal/metadata
  projection.
- `release-manifest.json` records source commit, entry points, dynamic dependency
  edges, per-file SHA-256 identities, archive and predecessor identities,
  exclusions, historical superseded removals and the current scope delta.
- The project-owned `.gitattributes` disables upstream text conversion so those
  byte identities survive Windows checkouts; it is not copied from the release.
- QniaPC integration instructions, release notes, changelogs, validation reports,
  README files, and end-user guide drafts from the source workspace are not part
  of the vendored snapshot.
- Runtime modules, nested Workers, browser/Node CP-SAT glue, five WASM binaries
  (including both CP-SAT variants), and the four-line legal-board pack stay in
  their upstream relative layout. No tests, benchmarks, Rust/build sources,
  scripts, user guides, or release documentation are copied.
- `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`, and all release `third_party/`
  files remain, including the corresponding Eigen source required by its MPL
  redistribution contract. These are legal payload, not runtime dependencies.
- Two pre-existing `.gitignore` files are preserved unchanged because the task
  prohibits `.gitignore` edits; they do not add build sources to the product.
- QniaPC's thin public-API adapters, persistent Worker lifecycle, 128 MiB recycle
  policy, and application request protocol live under `src/solver/`.
- Refresh only under an authorized contract: resolve the dependency closure,
  preserve legal payload and relative paths, remove investigated superseded
  artifacts, then review the narrow `src/solver/` compatibility boundary.

Release 3.3.0 project-owned code is Apache-2.0. LICENSE, NOTICE, third-party
licenses and the supplied Eigen sources are retained. Primary Auto uses Rust
or ORTools, with HiGHS for unsupported ORTools environments. Runtime errors
remain errors. ORTools uses a disposable nested Worker with two CP-SAT workers;
browser JSPI and COOP/COEP are required for that backend, but not the fallback.

Do not add QniaPC-specific behavior inside `upstream/`. This separation allows a
future upstream refresh to be reviewed as a bounded vendor diff.

Minimals and per-save minimals now accept `secondary`, defaulting to bounded
`"auto"`; use `"quality"` for complete quality/stable-ID proof. The removed
`exactHumanQuality` option throws rather than silently changing meaning. Minimum
cardinality and coverage remain exact in every mode. Release 3.2's automatic Fast
budget can change selected solutions without changing K.

`secondaryWorkers: "auto"` uses up to two request-scoped exact Workers for heavy
per-save exact work; `0..4` selects serial/explicit concurrency. Bounded `"auto"`
and `"2x2"` do not dispatch these exact-secondary jobs. Exact `"quality"` may add
one CP-SAT helper after 60 seconds; Rust continues if CP-SAT is unavailable.
Keep all new nested Worker modules when bundling. Main owns deployment/build
and caller changes; migration evidence is in
`md/handoffs/20261021/SFINDER_320_INTEGRATION.md`.

Release 3.2.1 keeps those APIs/defaults. It fixes whitespace and malformed save
expressions, original-row colored Cover targets across line clears, static
target height validation, locale-independent candidate IDs, finite Chance
percentages for an empty expanded universe, and the optional diagnostic Worker
import's Vite annotation. An engine-formatted zero for a zero denominator is
still unavailable as a project metric. Patch evidence and caller implications:
`md/handoffs/20261024/SFINDER_321_INTEGRATION.md`.

Releases 3.2.2–3.3.0 keep the Worker request formats. 3.2.2 fixes Cover,
Cover-percent, TETR.IO I kicks, fixed-queue Minimals, Fourth validation and WASM
input handling. 3.2.3 stops two- and three-row solves from fetching the four-row
legal-board pack; `src/solver/worker-runtime.mjs` follows this through
`createWasmSolver`. 3.3.0 speeds up Minimals, Saves and pattern search; a
Minimals result may pick a different minimum cover when several exist. The new
`src/cover-percent-targets.mjs` adapts py-fumen-util (MIT,
`third_party/py-fumen-util.LICENSE`).
