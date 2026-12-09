import { solveExactSecondaryAsync } from "./min-cover-exact-secondary.mjs";
import {primaryRequest, selectPrimaryBackend, rustQualityCoverBackend} from "./primary-backend.mjs";
import {isORToolsSupported, solveORToolsCardinalityKernel} from "./ortools-min-cover.mjs";
import { assertQualityProvider } from "./pc-wasm-abi.mjs";
import {
  isHardPrimaryKernel, prepareCoverageMatrix, primaryKernelStats,
  solvePreparedCardinalityKernel, solvePreparedRustCardinalityKernel,
} from "./highs-cardinality.mjs";
import {
  resolveFastBudgets, selectFastBudget, createFastTelemetry, exactFastFeatures,
  shortcutSecondaryDiagnostics, allowsDirectCover, resolveSecondaryPolicy, usesExactSecondary,
} from './cover-policies.mjs';
import { buildCoverResult, numericPrepared, numericPacked } from './cover-matrix.mjs';
import { WasmPcSolver } from './wasm-backend.mjs';
import { primaryKernelizePacked } from './pc-wasm-min-cover.mjs';

function candidateCountUpTo(coverage, limit) {
  const prepared = numericPrepared(coverage);
  if (prepared) return prepared.keys.length;
  const keys = new Set();
  for (const solutions of coverage.values()) {
    for (const key of solutions ?? []) {
      keys.add(key);
      if (keys.size > limit) return keys.size;
    }
  }
  return keys.size;
}

export async function minimumCoverAdaptiveAsync(coverage, {
  emitProgress = null,
  qualityFor = null,
  solver = null,
  primary: primaryOption = "auto",
  fastStateBudget, fastPolicy, fastPreviewBudget, fastGraceBudget, fastDiagnostics = false,
  tinyExactMaxCandidates = 48,
  thresholdBatch = null, transferThresholdMatrix = false,
  signal = null,
  secondary = 'quality',
  fastBudgets, secondaryTriage, secondaryProbeBudget, secondaryDiagnostics,
} = {}) {
  signal?.throwIfAborted();
  assertQualityProvider(qualityFor);
  if (!fastBudgets) secondary = resolveSecondaryPolicy(secondary, { allowRustEngine: true });
  const budgets = fastBudgets ?? resolveFastBudgets({ fastStateBudget, fastPolicy, fastPreviewBudget, fastGraceBudget });
  const requestedPrimary = primaryRequest({ primary: primaryOption });
  const tinyLimit = Math.max(0, Math.floor(Number(tinyExactMaxCandidates) || 0));
  if (allowsDirectCover(secondary) && requestedPrimary === "auto" && tinyLimit > 0 && candidateCountUpTo(coverage, tinyLimit) <= tinyLimit) {
    emitProgress?.('primary');
    const telemetry = createFastTelemetry(fastDiagnostics, budgets.policy);
    const exactStart = secondaryDiagnostics && usesExactSecondary(secondary) ? performance.now() : null;
    const start = telemetry?.begin();
    const direct = qualityFor === null
      ? solver?.minimumCoverCardinality?.(coverage)
      : solver?.minimumCover?.(coverage, { qualityFor });
    if (!direct) throw new Error("Rust minimum-cover solver is unavailable");
    telemetry?.end('tiny', start, direct);
    if (telemetry?.data.mode === 'trace') telemetry.data.exactFeatures = exactFastFeatures(prepareCoverageMatrix(coverage, qualityFor), direct.count);
    const hasQuality = qualityFor !== null;
    return buildCoverResult(direct, {
      backend: "rust",
      cardinalityBackend: hasQuality ? "rust-integrated" : "rust-cardinality",
      qualityBackend: hasQuality ? "rust-exact" : "none",
      primaryRequested: requestedPrimary, primaryResolved: "rust",
      kernelStats: { cases: null, solutions: null, entries: null },
      primarySearchedStates: direct.searchedStates ?? 0,
      qualitySearchedStates: hasQuality ? direct.searchedStates ?? 0 : 0,
      fastProbeBudget: hasQuality && secondary === 'auto' ? budgets.integrated : null,
      fastProbeStates: 0,
      fastFallback: false,
      fastDecision: hasQuality ? "tiny-legacy-exact" : "cardinality-only",
      qualityDecision: hasQuality ? "tiny-legacy-exact" : "cardinality-only",
      fastTelemetry: telemetry?.finish('tiny-legacy-exact') ?? null,
      ...(exactStart !== null ? shortcutSecondaryDiagnostics(
        { secondary, secondaryDiagnostics, secondaryTriage }, 'tiny', performance.now() - exactStart) : {}),
    });
  }
  return minimumCoverAsync(coverage, {
    emitProgress,
    qualityFor,
    solver,
    primary: requestedPrimary,
    fastBudgets: budgets, fastDiagnostics,
    secondaryTriage, secondaryProbeBudget, secondaryDiagnostics,
    thresholdBatch, transferThresholdMatrix,
    signal,
    secondary,
  });
}

export async function minimumCoverAsync(coverage, {
  emitProgress = null,
  qualityFor = null,
  solver = null,
  primary: primaryOption = "auto",
  fastStateBudget, fastPolicy, fastPreviewBudget, fastGraceBudget, fastDiagnostics = false,
  deferExactSecondary = null,
  thresholdBatch = null, transferThresholdMatrix = false,
  signal = null,
  secondary = 'auto',
  fastBudgets, secondaryTriage, secondaryProbeBudget, secondaryDiagnostics,
} = {}) {
  signal?.throwIfAborted();
  assertQualityProvider(qualityFor);
  if (!fastBudgets) secondary = resolveSecondaryPolicy(secondary, { allowRustEngine: true });
  const exact = usesExactSecondary(secondary);
  const budgets = fastBudgets ?? resolveFastBudgets({ fastStateBudget, fastPolicy, fastPreviewBudget, fastGraceBudget });
  const telemetry = createFastTelemetry(fastDiagnostics, budgets.policy);
  let stageStart = telemetry?.begin();
  emitProgress?.('primary');
  const prepared = prepareCoverageMatrix(coverage, qualityFor);
  telemetry?.end('prepare', stageStart);
  const requestedPrimary = primaryRequest({ primary: primaryOption });
  const packed = numericPacked(prepared) ?? (prepared.rawCases ? numericPacked(prepared.rawCases) : null);
  const caseCount = packed ? packed.caseCount : prepared.cases.length;
  if (!caseCount) {
    if (telemetry?.data.mode === 'trace') telemetry.data.exactFeatures = exactFastFeatures(prepared, 0);
    return buildCoverResult({ count: 0, keys: [], qualityVector: [], searchedStates: 0 }, {
      backend: "kernel", cardinalityBackend: "kernel",
      qualityBackend: qualityFor === null ? "none" : exact ? "rust-quality-bnb" : "fast-exact-probe",
      primaryRequested: requestedPrimary,
      fastProbeBudget: qualityFor !== null && secondary === 'auto' ? budgets.integrated : null,
      fastProbeStates: 0, fastFallback: false,
      fastTelemetry: telemetry?.finish('empty') ?? null,
      ...shortcutSecondaryDiagnostics({ secondary, secondaryDiagnostics, secondaryTriage }, 'empty'),
    });
  }

  stageStart = telemetry?.begin();
  const usePackedKernel = packed
    && solver instanceof WasmPcSolver
    && solver.primaryKernelize === WasmPcSolver.prototype.primaryKernelize;
  let primaryKernel = usePackedKernel
    ? primaryKernelizePacked(solver, packed, prepared.keys.length)
    : null;
  if (!primaryKernel) {
    const primaryCases = prepared.primaryCases ?? prepared.cases.map((row) => row.map(([id]) => id));
    primaryKernel = solver?.primaryKernelize?.(primaryCases, prepared.keys.length);
    if (!primaryKernel) throw new Error("Rust primary kernelization is unavailable");
  }
  const primaryHard = isHardPrimaryKernel(primaryKernel);
  if (telemetry) telemetry.data.primaryHard = primaryHard;
  const resolved = selectPrimaryBackend(primaryKernel, requestedPrimary, {
    ortoolsAvailable: isORToolsSupported(),
  });
  const kernelStats = primaryKernelStats(primaryKernel);
  const primary = resolved === "ortools"
    ? await solveORToolsCardinalityKernel(primaryKernel, { signal })
    : resolved === "highs"
      ? await solvePreparedCardinalityKernel(primaryKernel)
      : solvePreparedRustCardinalityKernel(prepared, primaryKernel, solver);
  const primaryKeys = primary.selected.map((id) => prepared.keys[id]);
  if (telemetry?.data.mode === 'trace') telemetry.data.exactFeatures = exactFastFeatures(prepared, primary.count);
  telemetry?.end('primary', stageStart, { ...primary, keys: primaryKeys });
  signal?.throwIfAborted();
  const coverContext = { primary, requestedPrimary, kernelStats };

  if (qualityFor === null) {
    return buildCoverResult({
      count: primary.count,
      keys: primaryKeys,
      qualityVector: [],
      searchedStates: primary.searchedStates ?? 0,
    }, {
      qualityBackend: "none",
      qualitySearchedStates: 0,
      fastProbeBudget: null,
      fastProbeStates: 0,
      fastFallback: false,
      fastDecision: "cardinality-only",
      qualityDecision: "cardinality-only",
    }, coverContext);
  }

  if (exact) {
    const context = { primary, primaryKeys, primaryHard, requestedPrimary, kernelStats, secondary, emitProgress,
      secondaryTriage, secondaryProbeBudget, secondaryDiagnostics };
    if (deferExactSecondary) return deferExactSecondary(prepared, context);
    return solveExactSecondaryAsync(coverage, { ...context, solver, qualityFor, signal, thresholdBatch, transferThresholdMatrix });
  }

  const explicitRefine = secondary === '2x2';
  if (explicitRefine || primaryHard) {
    emitProgress?.('secondary-solve');
    stageStart = telemetry?.begin();
    const refined = refineQuality(solver, prepared, primary.selected);
    telemetry?.end('refine', stageStart, { ...refined, keys: refined.selected.map(id => prepared.keys[id]) }, primaryKeys);
    return buildCoverResult({
      count: primary.count,
      keys: refined.selected.map((id) => prepared.keys[id]),
      qualityVector: refined.qualityVector,
      searchedStates: primary.searchedStates ?? 0,
    }, {
      qualityBackend: "fast-2x2",
      qualityExact: false,
      qualitySearchedStates: 0,
      fastProbeBudget: explicitRefine ? null : budgets.integrated,
      fastProbeStates: 0,
      fastFallback: !explicitRefine,
      fastDecision: explicitRefine ? "explicit-2x2" : "primary-hard",
      qualityRefinementPasses: refined.passes,
      fastTelemetry: telemetry?.finish(explicitRefine ? 'explicit-2x2' : 'primary-hard') ?? null,
    }, coverContext);
  }

  const session = solver?.createMinimumCoverAtCountSession?.(coverage, { qualityFor, prepared });
  const releaseProbes = () => session?.close();
  try {
    return solveFastQuality({
      prepared, coverContext, primaryKeys,
      budgets, telemetry, qualityFor, releaseProbes, solver, emitProgress,
      probeAtCount: session
        ? (count, options) => session.minimumCoverAtCount(count, options)
        : (count, options) => solver?.minimumCoverAtCount?.(coverage, count, options),
    });
  } finally {
    releaseProbes();
  }
}

function refineQuality(solver, prepared, selected) {
  const refined = solver.refineMinimumCoverQuality?.(prepared, selected);
  if (!refined) throw new Error("Rust minimum-cover quality refinement failed");
  return refined;
}

function solveFastQuality({ prepared, coverContext, primaryKeys,
  budgets, telemetry, qualityFor, probeAtCount, releaseProbes, solver, emitProgress }) {
  const { primary, kernelStats } = coverContext;
  let stageStart;
  let budget = budgets.integrated;

  // Candidate dominance changes bounded traversal; accept only completed proof.
  const caseCount = (numericPacked(prepared) ?? (prepared.rawCases ? numericPacked(prepared.rawCases) : null))?.caseCount
    ?? prepared.cases.length;
  const limits = budgets.parameters;
  const dominancePreviewEligible = kernelStats.entries <= limits.previewMaxKernelEntries
    && prepared.keys.length <= limits.previewMaxCandidates
    && prepared.keys.length * caseCount <= limits.previewMaxMatrixCells;
  const dominancePreviewBudget = dominancePreviewEligible
    ? budgets.preview
    : null;
  stageStart = telemetry?.begin();
  if (dominancePreviewBudget > 0 || budgets.integrated > 0 || budgets.grace > 0) emitProgress?.('secondary-probe');
  const dominancePreview = dominancePreviewBudget > 0
    ? probeAtCount(primary.count, {
      qualityFor,
      seedKeys: primaryKeys,
      stateBudget: dominancePreviewBudget,
      integrated: true,
      dominance: true,
    })
    : null;
  if (dominancePreview) telemetry?.end('preview', stageStart, dominancePreview, primaryKeys, dominancePreviewBudget);
  if (dominancePreview?.completed
      && Number.isFinite(dominancePreview.count)
      && dominancePreview.count === primary.count) {
    return buildCoverResult({
      ...dominancePreview,
      searchedStates: (primary.searchedStates ?? 0) + (dominancePreview.searchedStates ?? 0),
    }, {
      backend: rustQualityCoverBackend(primary.backend),
      qualityBackend: "fast-dominance-exact",
      qualitySearchedStates: dominancePreview.searchedStates ?? 0,
      fastDominancePreviewBudget: dominancePreviewBudget,
      fastDominancePreviewStates: dominancePreview.searchedStates ?? 0,
      fastProbeBudget: budget,
      fastProbeStates: 0,
      fastFallback: false,
      fastDecision: "dominance-preview-exact",
      fastTelemetry: telemetry?.finish('dominance-preview-exact') ?? null,
    }, coverContext);
  }

  stageStart = telemetry?.begin();
  const selection = selectFastBudget(prepared, primary.count, budgets);
  budget = selection.budget;
  if (telemetry) telemetry.data.selection = selection;
  telemetry?.end('features', stageStart);
  const integratedSeedKeys = primaryKeys;
  if (telemetry) telemetry.data.previewSeedUsed = integratedSeedKeys !== primaryKeys;
  stageStart = telemetry?.begin();
  const probe = budget > 0 ? probeAtCount(primary.count, {
    qualityFor, seedKeys: integratedSeedKeys, stateBudget: budget, integrated: true,
  }) : null;
  if (probe) telemetry?.end('integrated', stageStart, probe, integratedSeedKeys, budget);
  if (probe?.completed && Number.isFinite(probe.count) && probe.count === primary.count) {
    return buildCoverResult({
      ...probe,
      searchedStates: (primary.searchedStates ?? 0) + (dominancePreview?.searchedStates ?? 0) + (probe.searchedStates ?? 0),
    }, {
      backend: rustQualityCoverBackend(primary.backend),
      qualityBackend: "fast-integrated-exact",
      qualitySearchedStates: (dominancePreview?.searchedStates ?? 0) + (probe.searchedStates ?? 0),
      fastDominancePreviewBudget: dominancePreviewBudget,
      fastDominancePreviewStates: dominancePreview?.searchedStates ?? 0,
      fastProbeBudget: budget,
      fastProbeStates: probe.searchedStates ?? 0,
      fastFallback: false,
      fastDecision: "integrated-exact",
      fastTelemetry: telemetry?.finish('integrated-exact') ?? null,
    }, coverContext);
  }

  // The integrated search and the sequential-threshold prover have very
  // different hard cases. A small bounded threshold pass can often finish
  // exactly after the integrated probe times out, and is cheaper than spending
  // the same extra states on the integrated tree. Scale the grace down when a
  // caller deliberately requests a tiny Fast budget (tests/custom callers).
  const thresholdGraceBudget = budgets.grace;
  const thresholdSeedKeys = probe?.keys?.length === primary.count ? probe.keys : integratedSeedKeys;
  stageStart = telemetry?.begin();
  const thresholdProbe = thresholdGraceBudget > 0 ? probeAtCount(primary.count, {
    qualityFor,
    seedKeys: thresholdSeedKeys,
    stateBudget: thresholdGraceBudget,
    integrated: false,
  }) : null;
  if (thresholdProbe) telemetry?.end('grace', stageStart, thresholdProbe, thresholdSeedKeys, thresholdGraceBudget);
  if (thresholdProbe?.completed
      && Number.isFinite(thresholdProbe.count)
      && thresholdProbe.count === primary.count) {
    return buildCoverResult({
      ...thresholdProbe,
      searchedStates: (primary.searchedStates ?? 0) + (dominancePreview?.searchedStates ?? 0) + (probe?.searchedStates ?? 0) + (thresholdProbe.searchedStates ?? 0),
    }, {
      backend: rustQualityCoverBackend(primary.backend),
      qualityBackend: "fast-threshold-exact",
      qualitySearchedStates: (dominancePreview?.searchedStates ?? 0) + (probe?.searchedStates ?? 0) + (thresholdProbe.searchedStates ?? 0),
      fastDominancePreviewBudget: dominancePreviewBudget,
      fastDominancePreviewStates: dominancePreview?.searchedStates ?? 0,
      fastProbeBudget: budget,
      fastProbeStates: probe?.searchedStates ?? 0,
      fastThresholdBudget: thresholdGraceBudget,
      fastThresholdStates: thresholdProbe.searchedStates ?? 0,
      fastFallback: false,
      fastDecision: "threshold-exact-after-integrated-budget",
      fastTelemetry: telemetry?.finish('threshold-exact-after-integrated-budget') ?? null,
    }, coverContext);
  }

  // Release retained WASM input before allocating the refine working set.
  emitProgress?.('secondary-solve');
  releaseProbes();
  const fallbackKeys = thresholdProbe?.keys?.length === primary.count
    ? thresholdProbe.keys
    : thresholdSeedKeys;
  const idByKey = prepared.keyIndex ?? new Map(prepared.keys.map((key, id) => [key, id]));
  const fallbackIds = fallbackKeys.map((key) => idByKey.get(key));
  if (fallbackIds.some((id) => id === undefined)) {
    throw new Error("Fast fixed-K probe returned an unknown candidate");
  }
  stageStart = telemetry?.begin();
  const refined = refineQuality(solver, prepared, fallbackIds);
  telemetry?.end('refine', stageStart, { ...refined, keys: refined.selected.map(id => prepared.keys[id]) }, fallbackKeys);
  const fallbackDecision = 'integrated-budget-exceeded';
  return buildCoverResult({
    count: primary.count,
    keys: refined.selected.map((id) => prepared.keys[id]),
    qualityVector: refined.qualityVector,
    searchedStates: (primary.searchedStates ?? 0) + (dominancePreview?.searchedStates ?? 0) + (probe?.searchedStates ?? 0) + (thresholdProbe?.searchedStates ?? 0),
  }, {
    qualityBackend: "fast-2x2",
    qualityExact: false,
    qualitySearchedStates: (dominancePreview?.searchedStates ?? 0) + (probe?.searchedStates ?? 0) + (thresholdProbe?.searchedStates ?? 0),
    fastDominancePreviewBudget: dominancePreviewBudget,
    fastDominancePreviewStates: dominancePreview?.searchedStates ?? 0,
    fastProbeBudget: budget,
    fastProbeStates: probe?.searchedStates ?? 0,
    fastThresholdBudget: thresholdGraceBudget,
    fastThresholdStates: thresholdProbe?.searchedStates ?? 0,
    fastFallback: true,
    fastDecision: fallbackDecision,
    qualityRefinementPasses: refined.passes,
    fastTelemetry: telemetry?.finish(fallbackDecision) ?? null,
  }, coverContext);
}
