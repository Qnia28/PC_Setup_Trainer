import { numericPacked } from './cover-matrix.mjs';

export const DEFAULT_EXACT_TRIAGE_POLICY = 'P15_SEED1K';
export const DEFAULT_FAST_POLICY = 'U192_OR_D16';
export const DEFAULT_PRIMARY_ROUTING_POLICY = 'WIDE_200_112_2200';

export const EXACT_TRIAGE_POLICIES = Object.freeze({
  P15_SEED1K: Object.freeze({ maxD: 14, hardMaxD: 9, fullBudget: 100000, seedBudget: 1000 }),
});
export const FAST_BUDGET_POLICIES = Object.freeze({
  U192_OR_D16: Object.freeze({
    uThreshold: 192, dThreshold: 16, highBudget: 100000, lowBudget: 10000,
    previewBudget: 2500, graceBudget: 5000,
    previewMaxKernelEntries: 512, previewMaxCandidates: 256, previewMaxMatrixCells: 1500000,
  }),
});
const wide = Object.freeze({ minCases: 200, minSolutions: 112, minEntries: 2200 });
const large = Object.freeze({ minCases: 650, minSolutions: 105, minEntries: 6000 });
export const PRIMARY_ROUTING_POLICIES = Object.freeze({
  WIDE_200_112_2200: Object.freeze({ cpSatPrimary: wide, secondaryHard: Object.freeze([wide, large]) }),
});

const budget = [0, 0xfffffffd], threshold = [0, 0x7fffffff], depth = [-1, 0x7fffffff];
const exactFields = { maxD: depth, hardMaxD: depth, fullBudget: budget, seedBudget: budget };
const fastFields = { uThreshold: threshold, dThreshold: threshold, highBudget: budget, lowBudget: budget,
  previewBudget: budget, graceBudget: budget };

function integer(value, [min, max], name) {
  if (!Number.isInteger(value) || value < min || value > max) throw new RangeError(`invalid ${name}: expected integer ${min}..${max}`);
  return value;
}

export function validateStateBudget(value, name) {
  return integer(value, budget, name);
}

function resolvePolicy(name, value, policies, defaultName, fields) {
  if (value === undefined) return policies[defaultName];
  if (typeof value === 'string' && Object.hasOwn(policies, value)) return policies[value];
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new RangeError(`invalid ${name}: expected a registered name or a policy object`);
  }
  const resolved = { ...policies[defaultName] };
  for (const [key, field] of Object.entries(value)) {
    if (!Object.hasOwn(fields, key)) throw new RangeError(`invalid ${name} field: ${key}`);
    resolved[key] = integer(field, fields[key], `${name}.${key}`);
  }
  return resolved;
}

export function normalizeExactOptions(input) {
  const secondaryTriage = resolvePolicy('secondaryTriage', input.secondaryTriage, EXACT_TRIAGE_POLICIES, DEFAULT_EXACT_TRIAGE_POLICY, exactFields);
  const { secondaryProbeBudget, secondaryDiagnostics = false } = input;
  if (secondaryProbeBudget !== undefined) integer(secondaryProbeBudget, budget, 'secondaryProbeBudget');
  if (![false, 'timing', 'trace'].includes(secondaryDiagnostics)) throw new RangeError('secondaryDiagnostics must be false, timing or trace');
  return { secondaryTriage, secondaryProbeBudget, secondaryDiagnostics };
}

const BAND1_WORK_TARGET = 15_000_000_000;
const BAND1_MIN_STATES = 400_000;
const BAND1_MAX_STATES = 1_500_000;
const BAND2_WORK_TARGET = 110_000_000_000;
const BAND2_MIN_STATES = 400_000;
const BAND2_MAX_STATES = 3_500_000;

function workBudget(workTarget, entries, minStates, maxStates) {
  if (entries === 0) return maxStates;
  return Math.max(minStates, Math.min(maxStates, Math.floor(workTarget / entries)));
}

export function resolveExactDispatchBand(primaryHard, structure) {
  const { unforcedCandidates: u, unforcedSlots: d, entryCount: entries } = structure ?? {};
  if (!Number.isSafeInteger(u) || u < 0 || !Number.isSafeInteger(d) || d < 0 || d > u ||
      !Number.isSafeInteger(entries) || entries < 0) {
    return { band: 3, stateBudget: 10_000_000 };
  }
  if (u >= 650 && d >= 20) return { band: 0, stateBudget: 0 };
  if (u >= 350 && d >= 28) {
    return { band: 1, stateBudget: workBudget(BAND1_WORK_TARGET, entries, BAND1_MIN_STATES, BAND1_MAX_STATES) };
  }
  if (!primaryHard && (d <= 18 || (u < 350 && d < 28))) return { band: 3, stateBudget: 10_000_000 };
  return { band: 2, stateBudget: workBudget(BAND2_WORK_TARGET, entries, BAND2_MIN_STATES, BAND2_MAX_STATES) };
}

export function resolveFastPolicy(value) {
  return resolvePolicy('fastPolicy', value, FAST_BUDGET_POLICIES, DEFAULT_FAST_POLICY, fastFields);
}

export function normalizePrimary(value = 'auto') {
  if (typeof value === 'string') {
    const mode = value.trim().toLowerCase();
    if (['auto', 'rust', 'highs', 'ortools'].includes(mode)) return mode;
  }
  throw new RangeError('Invalid primary value: ' + String(value));
}

export function secondaryProbeDepth(structure) {
  const n = structure?.candidateCount, k = structure?.count, f = structure?.forcedCount;
  const valid = [n, k, f].every(Number.isInteger) && 0 <= f && f <= k && k <= n;
  return valid ? k - f : null;
}

export function decideProductProbe(primaryHard, structure, policy = EXACT_TRIAGE_POLICIES[DEFAULT_EXACT_TRIAGE_POLICY], fixedBudget) {
  const d = secondaryProbeDepth(structure);
  const validStructure = d !== null;
  const fullProbe = validStructure ? d <= (primaryHard ? policy.hardMaxD : policy.maxD) : !primaryHard;
  const probeBudget = fixedBudget ?? (fullProbe ? policy.fullBudget : validStructure ? policy.seedBudget : null);
  return Object.freeze({
    policy: DEFAULT_EXACT_TRIAGE_POLICY, primaryHard: Boolean(primaryHard), validStructure, d,
    useProbe: probeBudget > 0, probeBudget,
    reason: fixedBudget !== undefined ? 'explicit-probe-budget' : !validStructure ? 'unknown-baseline' : fullProbe ? 'p15-full-probe' : 'p15-short-seed',
  });
}

export function resolveSecondaryPolicy(secondary = 'auto', { allowRustEngine = false } = {}) {
  const mode = String(secondary).trim().toLowerCase();
  if (allowRustEngine && mode === 'rust') return 'nocpsat';
  if (!['auto', 'quality', '2x2', 'nocpsat', 'integrated', 'threshold', 'cpsat'].includes(mode)) {
    throw new Error('invalid secondary policy: ' + secondary);
  }
  return mode;
}

export function usesExactSecondary(secondary) {
  return secondary !== 'auto' && secondary !== '2x2';
}

export function allowsDirectCover(secondary) {
  return secondary === 'auto' || secondary === 'quality' || secondary === 'nocpsat' || secondary === 'rust';
}

export function resolveFastBudgets({ fastStateBudget, fastPolicy = DEFAULT_FAST_POLICY,
  fastPreviewBudget, fastGraceBudget } = {}) {
  const parameters = resolveFastPolicy(fastPolicy);
  const explicit = fastStateBudget !== undefined;
  const integrated = explicit ? validateStateBudget(fastStateBudget, 'fastStateBudget') : parameters.highBudget;
  const scaled = (cap, divisor) => {
    if (!explicit) return cap;
    if (integrated === 0) return 0;
    return Math.min(cap, Math.max(1, Math.floor(integrated / divisor)));
  };
  const preview = fastPreviewBudget === undefined ? scaled(parameters.previewBudget, 20)
    : validateStateBudget(fastPreviewBudget, 'fastPreviewBudget');
  const grace = fastGraceBudget === undefined ? scaled(parameters.graceBudget, 10)
    : validateStateBudget(fastGraceBudget, 'fastGraceBudget');
  return { policy: fastPolicy, parameters, explicit, integrated, preview, grace };
}

// F counts DISTINCT original singleton candidates, never kernel-forced IDs.
// With proven K, F <= K. Partial observations are bounds, not exact features.
export function selectFastBudget(prepared, K, budgets) {
  const S = prepared.keys.length;
  const result = (budget, reason, visitedRows = 0, lower = 0, exact = false) => ({
    budget, reason, S, K, visitedRows, forcedLowerBound: lower, forcedUpperBound: exact ? lower : K,
    featuresComplete: exact, F: exact ? lower : null, u: exact ? S - lower : null, d: exact ? K - lower : null,
  });
  if (budgets.explicit) return result(budgets.integrated, 'explicit-budget');
  const { uThreshold: u, dThreshold: d, highBudget, lowBudget } = budgets.parameters;
  const cutoff = Math.max(S - u, K - d);
  if (cutoff < 0) return result(highBudget, 'S/K-upper-bound');
  if (cutoff >= K) return result(lowBudget, 'F<=K-bound');
  const packed = numericPacked(prepared) ?? (prepared.rawCases ? numericPacked(prepared.rawCases) : null);
  const seen = new Uint8Array(S);
  let forcedCount = 0;
  let visited = 0;
  if (packed) {
    // Production packed CSR rows have unique candidate IDs per row.
    const { caseCount, offsets, ids } = packed;
    for (let r = 0; r < caseCount; r += 1) {
      const start = offsets[r];
      if (offsets[r + 1] - start !== 1) continue;
      const id = ids[start];
      if (seen[id]) continue;
      seen[id] = 1;
      forcedCount += 1;
      if (forcedCount > cutoff) {
        return result(highBudget, 'singleton-lower-bound', r + 1, forcedCount, r + 1 === caseCount);
      }
    }
    return result(lowBudget, 'singleton-complete', caseCount, forcedCount, true);
  }
  for (const row of prepared.cases) {
    visited += 1;
    if (row.length === 1) {
      const id = row[0][0];
      if (!seen[id]) { seen[id] = 1; forcedCount += 1; }
    }
    if (forcedCount > cutoff) return result(highBudget, 'singleton-lower-bound', visited, forcedCount, visited === prepared.cases.length);
  }
  return result(lowBudget, 'singleton-complete', visited, forcedCount, true);
}

export function exactFastFeatures(prepared, K) {
  const packed = numericPacked(prepared) ?? numericPacked(prepared.rawCases);
  const forced = new Set();
  if (packed) {
    for (let row = 0; row < packed.caseCount; row++) {
      const start = packed.offsets[row];
      if (packed.offsets[row + 1] === start + 1) forced.add(packed.ids[start]);
    }
  } else {
    for (const row of prepared.cases) if (row.length === 1) forced.add(row[0][0]);
  }
  const S = prepared.keys.length, F = forced.size;
  return { S, K, F, u: S - F, d: K - F };
}

export function createFastTelemetry(mode, policy = DEFAULT_FAST_POLICY) {
  if (!mode) return null;
  const start = performance.now();
  const data = { schema: 1, policy, mode: mode === 'trace' ? 'trace' : 'timing', primaryHard: null,
    appliedBudgets: { preview: 0, integrated: 0, grace: 0 }, stages: [] };
  return {
    data,
    begin: () => performance.now(),
    end(name, start, result = null, seedKeys = null, budget = null) {
      const ms = performance.now() - start;
      if (budget !== null) data.appliedBudgets[name] = budget;
      const stage = { name, ms, budget, completed: result?.completed ?? null, states: result?.searchedStates ?? null };
      if (name === 'refine') stage.passes = result?.passes ?? null;
      if (mode === 'trace') Object.assign(stage, { inputKeys: seedKeys, keys: result?.keys ?? null,
        qualityVector: result?.qualityVector ?? null });
      data.stages.push(stage);
    },
    finish(reason) { return { ...data, reason, totalMs: performance.now() - start }; },
  };
}

export function createSecondaryTelemetry(options, winner = null) {
  const policy = options.secondaryTriage ?? EXACT_TRIAGE_POLICIES[DEFAULT_EXACT_TRIAGE_POLICY];
  return {
    schema: 2, policy: DEFAULT_EXACT_TRIAGE_POLICY, parameters: policy, primaryHard: options.primaryHard ?? null,
    structure: null,
    probe: { used: false, budget: null, completed: false, states: null, ms: null },
    threshold: { started: false, seedSource: null, states: null, ms: null, completed: false, stateBudget: null, budgetExhausted: false,
      stallRescued: false },
    cp: { band: null, started: false, seedSource: null,
      outcome: null, ms: null, retries: null, retriedStages: null, maxStageDetTime: null },
    winner, totalMs: 0,
  };
}

// Direct and empty save groups never enter the secondary engines.
export function shortcutSecondaryDiagnostics(options, winner, ms = 0) {
  if (!options.secondaryDiagnostics || !usesExactSecondary(options.secondary) || !allowsDirectCover(options.secondary)) return {};
  const secondaryTelemetry = createSecondaryTelemetry(options, winner);
  secondaryTelemetry.totalMs = ms;
  return { secondaryTelemetry };
}

export function extractCoverOptions(input = {}) {
  if (input.exactHumanQuality !== undefined) {
    throw new Error('exactHumanQuality is no longer supported for minimals; use secondary="auto" or secondary="quality"');
  }
  const secondary = resolveSecondaryPolicy(input.secondary);
  const exact = normalizeExactOptions(input);
  const fastDiagnostics = input.fastDiagnostics ?? false;
  if (fastDiagnostics && ![true, 'timing', 'trace'].includes(fastDiagnostics)) throw new RangeError('fastDiagnostics must be false, timing or trace');
  return {
    primary: input.primary === undefined ? 'auto' : normalizePrimary(input.primary),
    secondary,
    ...(['quality', 'nocpsat'].includes(secondary) ? exact : {}),
    fastBudgets: resolveFastBudgets(input),
    fastDiagnostics,
    signal: input.signal ?? null,
  };
}

export function buildCoverDiagnostics(minimal, { defaultBackend = 'rust', primaryRequested = 'auto' } = {}) {
  const hasKernel = minimal?.minimumCoverKernelCases != null;
  return {
    backend: minimal?.backend ?? defaultBackend,
    cardinalityBackend: minimal?.cardinalityBackend ?? null,
    qualityBackend: minimal?.qualityBackend ?? null,
    primaryRequested: minimal?.primaryRequested ?? primaryRequested,
    primaryResolved: minimal?.primaryResolved ?? null,
    kernel: hasKernel ? {
      cases: minimal.minimumCoverKernelCases,
      solutions: minimal.minimumCoverKernelSolutions ?? null,
      entries: minimal.minimumCoverKernelEntries ?? null,
    } : null,
    fastDecision: minimal?.fastDecision ?? null,
    fastFallback: minimal?.fastFallback ?? false,
    fastBudgets: {
      preview: minimal?.fastDominancePreviewBudget ?? null,
      integrated: minimal?.fastProbeBudget ?? null,
      grace: minimal?.fastThresholdBudget ?? null,
    },
    fastStates: {
      preview: minimal?.fastDominancePreviewStates ?? null,
      integrated: minimal?.fastProbeStates ?? null,
      grace: minimal?.fastThresholdStates ?? null,
    },
    fastTelemetry: minimal?.fastTelemetry ?? null,
    ...(minimal?.secondaryTelemetry ? { secondaryTelemetry: minimal.secondaryTelemetry } : {}),
  };
}
