import { numericPrepared } from "./cover-matrix.mjs";
import Highs from "./vendor/highs.mjs";
import { assertQualityProvider, requirePositiveQuality, bytesFor } from "./pc-wasm-abi.mjs";
import { retryableLoader } from "./promise-utils.mjs";
import { PRIMARY_ROUTING_POLICIES, DEFAULT_PRIMARY_ROUTING_POLICY } from './cover-policies.mjs';

// Secondary-search hardness guard evaluated on the reduced primary kernel.
// Shared by Fast direct-2x2 fallback and Exact P15_SEED1K probe cutoffs.
// Intentionally separate from primary routing:
// WIDE matches the primary CP-SAT threshold, while LARGE (650/105/6000) keeps
// tall-but-narrower kernels on primary Rust yet treats secondary search as hard.

export const loadHighs = retryableLoader(async () => {
  const wasmBinary = await bytesFor(new URL("../wasm/highs.wasm", import.meta.url));
  return Highs({ wasmBinary, print: () => {}, printErr: () => {} });
});

function variableLines(names, maxLength = 100) {
  const lines = [];
  let current = "";
  for (const name of names) {
    const next = current ? `${current} ${name}` : ` ${name}`;
    if (next.length > maxLength && current) {
      lines.push(current);
      current = ` ${name}`;
    } else current = next;
  }
  if (current) lines.push(current);
  return lines.join("\n");
}

export function prepareCoverageMatrix(coverage, qualityFor = null) {
  assertQualityProvider(qualityFor);
  if (qualityFor !== null && numericPrepared(coverage)) return numericPrepared(coverage);
  const rawCases = [];
  const keySet = new Set();
  for (const [caseId, solutions] of coverage) {
    if (!solutions?.size) continue;
    const row = [...solutions];
    for (const key of row) keySet.add(key);
    rawCases.push({ caseId, row });
  }
  const keys = [...keySet].sort();
  const keyIndex = new Map(keys.map((key, index) => [key, index]));
  const cases = new Array(rawCases.length);
  const primaryCases = new Array(rawCases.length);
  let entryCount = 0;
  let maxQuality = 0;
  for (let caseIndex = 0; caseIndex < rawCases.length; caseIndex += 1) {
    const raw = rawCases[caseIndex];
    // `coverage` rows are Sets, so key IDs are already unique. Avoid rebuilding
    // every row through a Map + sort just to deduplicate it again.
    const entries = new Array(raw.row.length);
    const ids = new Array(raw.row.length);
    let position = 0;
    for (const key of raw.row) {
      const id = keyIndex.get(key);
      const quality = qualityFor === null
        ? 0
        : requirePositiveQuality(qualityFor(key, raw.caseId), { key, caseId: raw.caseId });
      ids[position] = id;
      entries[position] = [id, quality];
      position += 1;
      if (quality > maxQuality) maxQuality = quality;
    }
    entryCount += entries.length;
    cases[caseIndex] = entries;
    primaryCases[caseIndex] = ids;
  }
  return { keys, cases, primaryCases, entryCount, maxQuality };
}

export function primaryKernelStats(kernel) {
  return {
    cases: kernel?.cases?.length ?? 0,
    solutions: kernel?.solutionIds?.length ?? 0,
    entries: kernel?.entryCount ?? kernel?.cases?.reduce((sum, row) => sum + row.length, 0) ?? 0,
    forced: kernel?.forced?.length ?? 0,
  };
}

export function isHardPrimaryKernel(kernel) {
  const stats = primaryKernelStats(kernel);
  return PRIMARY_ROUTING_POLICIES[DEFAULT_PRIMARY_ROUTING_POLICY].secondaryHard.some(rule =>
    stats.cases >= rule.minCases && stats.solutions >= rule.minSolutions && stats.entries >= rule.minEntries);
}

export function buildCardinalityLp(rawCases, solutionCount) {
  const names = Array.from({ length: solutionCount }, (_, i) => `x${i}`);
  const parts = ["Minimize", ` obj: ${names.join(" + ")}`, "Subject To"];
  for (let ci = 0; ci < rawCases.length; ci += 1) {
    const ids = rawCases[ci];
    if (!ids.length) throw new Error(`uncoverable case ${ci}`);
    parts.push(` c${ci}: ${ids.map((id) => `x${id}`).join(" + ")} >= 1`);
  }
  parts.push("Binary", variableLines(names), "End", "");
  return parts.join("\n");
}

export async function solveCardinality(rawCases, solutionCount, solverOptions = {}) {
  if (rawCases.length === 0) return { count: 0, selected: [], result: null };
  const highs = await loadHighs();
  const lp = buildCardinalityLp(rawCases, solutionCount);
  const result = highs.solve(lp, {
    output_flag: false,
    random_seed: 0,
    mip_rel_gap: 0,
    ...solverOptions,
  });
  if (result.Status !== "Optimal") throw new Error(`HiGHS cardinality status: ${result.Status}`);
  const selected = [];
  for (let i = 0; i < solutionCount; i += 1) {
    if (Number(result.Columns[`x${i}`]?.Primal ?? 0) > 0.5) selected.push(i);
  }
  const chosen = new Set(selected);
  if (selected.length !== Math.round(result.ObjectiveValue)
      || !rawCases.every((row) => row.some((id) => chosen.has(id)))) {
    throw new Error("HiGHS cardinality witness does not cover the original matrix");
  }
  return { count: Math.round(result.ObjectiveValue), selected, result };
}

export async function solvePreparedCardinalityKernel(kernel, options = {}) {
  if (!kernel.cases.length) {
    return { count: kernel.forced.length, selected: kernel.forced, kernel, result: null, backend: "kernel" };
  }
  const solved = await solveCardinality(kernel.cases, kernel.solutionIds.length, options);
  const selected = [...kernel.forced, ...solved.selected.map((id) => kernel.solutionIds[id])]
    .sort((a, b) => a - b);
  return { count: selected.length, selected, kernel, result: solved.result, backend: "highs" };
}

export function solvePreparedRustCardinalityKernel(prepared, kernel, solver = null) {
  if (!kernel.cases.length) {
    return { count: kernel.forced.length, selected: kernel.forced, kernel, searchedStates: 0, backend: "kernel" };
  }

  // The primary kernel is already a compact numeric-ID matrix. Pass it directly
  // to WASM instead of rebuilding string-key Maps/Sets and then converting them
  // back to numeric CSR in the backend.
  const numeric = solver?.minimumCoverCardinalityIds?.(kernel.cases, kernel.solutionIds.length);
  if (numeric) {
    if (!Number.isFinite(numeric.count)) throw new Error("Rust cardinality-only kernel solve failed");
    const selected = [...kernel.forced];
    for (const localId of numeric.selectedIds) {
      const originalId = kernel.solutionIds[localId];
      if (originalId === undefined) throw new Error(`Rust kernel result contains an unknown candidate ID: ${localId}`);
      selected.push(originalId);
    }
    selected.sort((a, b) => a - b);
    return {
      count: selected.length,
      selected,
      kernel,
      searchedStates: numeric.searchedStates ?? 0,
      backend: "rust",
    };
  }

  // Custom solvers may expose the string-key cardinality API.
  const kernelKeys = kernel.solutionIds.map((id) => prepared.keys[id]);
  const coverage = new Map();
  for (let ci = 0; ci < kernel.cases.length; ci += 1) {
    coverage.set(ci, new Set(kernel.cases[ci].map((id) => kernelKeys[id])));
  }
  const solved = solver?.minimumCoverCardinality?.(coverage);
  if (!Number.isFinite(solved?.count)) throw new Error("Rust cardinality-only kernel solve failed");
  const remap = new Map(kernelKeys.map((key, id) => [key, kernel.solutionIds[id]]));
  const selected = [...kernel.forced];
  for (const key of solved.keys) {
    const id = remap.get(key);
    if (id === undefined) throw new Error(`Rust kernel result contains an unknown candidate: ${key}`);
    selected.push(id);
  }
  selected.sort((a, b) => a - b);
  return {
    count: selected.length,
    selected,
    kernel,
    searchedStates: solved.searchedStates ?? 0,
    backend: "rust",
  };
}
