import { WasmPcSolver } from './wasm-backend.mjs';
import { isORToolsSupported, assertORToolsSupported } from './ortools-min-cover.mjs';
import { ExactSecondaryScheduler } from './exact-secondary-pool.mjs';
import { prepareSecondaryEngineInput, startSecondaryEngine } from './secondary-engine-runner.mjs';
import {
  decideProductProbe, EXACT_TRIAGE_POLICIES, DEFAULT_EXACT_TRIAGE_POLICY,
  resolveExactDispatchBand, createSecondaryTelemetry,
} from './cover-policies.mjs';
import { rustQualityCoverBackend } from './primary-backend.mjs';
import { buildCoverResult, computeQualityVectorCsr, coverageUniverse, numericPacked, packCoverageRows, validateCoverWitnessCsr } from './cover-matrix.mjs';
import { assertQualityProvider } from './pc-wasm-abi.mjs';

// null means no product deadline.
export const SECONDARY_CP_LIMIT_MS = null;
export function normalizeSecondary(value = 'auto') {
  const mode = String(value).trim().toLowerCase();
  if (mode === 'quality') return 'auto';
  if (mode === 'nocpsat') return 'rust';
  if (!['auto', 'rust', 'integrated', 'threshold', 'cpsat'].includes(mode)) throw new Error('invalid secondary engine: ' + value);
  return mode;
}

// Auto uses the bounded structural probe before scheduling the exact engines.
// Keep the research policy outside options so deferred Worker jobs never carry it.
export async function solveExactSecondaryAsync(coverage, options, triage) {
  const mode = normalizeSecondary(options.secondary);
  if (!options.secondaryDiagnostics || !['auto', 'rust'].includes(mode)) {
    return runExactSecondary(coverage, options, triage, mode);
  }
  const started = performance.now();
  const telemetry = options.telemetry ?? createSecondaryTelemetry(options);
  let initialQueueMs = 0;
  const result = await runExactSecondary(coverage, { ...options, telemetry }, triage, mode,
    ms => { initialQueueMs = ms; });
  const finish = value => {
    telemetry.winner = value.secondaryTrivial ? 'trivial' : value.qualityBackend === 'rust-quality-integrated' ? 'probe'
      : value.secondaryResolved === 'cpsat' ? 'cpsat' : 'threshold';
    telemetry.totalMs = (options.secondaryElapsedMs ?? 0) + performance.now() - started - initialQueueMs;
    return { ...value, secondaryTelemetry: telemetry };
  };
  return result.secondaryPending ? { secondaryPending: result.secondaryPending.then(finish) } : finish(result);
}

async function runExactSecondary(coverage, options, triage, mode, recordInitialQueue) {
  const { solver, qualityFor, primary, primaryKeys, signal = null, emitProgress } = options;
  const trace = options.secondaryTrace;
  const emit = (name, details = {}) => trace?.({ name, ...details });
  if (triage?.reportExperimental && mode !== 'auto' && mode !== 'rust') {
    throw new Error('experimental triage only supports Auto/Rust policy');
  }
  signal?.throwIfAborted();
  const cpLimitMs = options.secondaryCpLimitMs === undefined ? SECONDARY_CP_LIMIT_MS : options.secondaryCpLimitMs;
  if (cpLimitMs !== null && (!Number.isFinite(cpLimitMs) || cpLimitMs <= 0)) throw new Error('invalid CP time limit');
  const batch = options.thresholdBatch;
  const scheduleThreshold = (structure, run) => {
    const submittedAt = recordInitialQueue && performance.now();
    return batch.submit({ primaryHard: options.primaryHard, d: structure?.unforcedSlots ?? 0,
      entries: structure?.entryCount ?? 0, run: (startRust, activeSignal) => {
      recordInitialQueue?.(performance.now() - submittedAt);
      return run(startRust, activeSignal);
    } });
  };
  if (mode === 'rust' || (mode === 'auto' && (!(solver instanceof WasmPcSolver) || !isORToolsSupported()))) {
    // Only Auto (quality) accepts any optimal tie; Rust (nocpsat) keeps lexicographically smallest IDs.
    const proveStableIds = mode !== 'auto';
    if (!batch) return solveExactSecondary(coverage, { ...options, proveStableIds }, triage);
    return solveExactSecondary(coverage, { ...options, proveStableIds, deferThreshold: (_context, resume, structure) =>
      scheduleThreshold(structure, startRust => startRust ? resume(seedKeys => {
        const payload = prepareSecondaryEngineInput(coverage, qualityFor, primary.count, seedKeys);
        return startRust({ ...payload, proveStableIds, transferOwnership: options.transferThresholdMatrix }).promise;
      }) : resume()) }, triage);
  }
  const format = (result, engine, probe = null, cpStarted = false, disabled = false) => {
    const probeStates = probe?.searchedStates ?? 0;
    const metadata = {
      backend: engine === 'cpsat' ? `${primary.backend}+cpsat` : undefined,
      qualityBackend: engine === 'cpsat' ? 'ortools-quality-cpsat' : engine === 'integrated' ? 'rust-quality-integrated' : disabled || options.primaryHard ? 'rust-quality-bnb' : 'rust-quality-threshold-fallback',
      qualityDecision: engine === 'cpsat' ? (mode === 'auto' ? 'late-cpsat-exact' : 'explicit-cpsat-exact')
        : engine === 'integrated' ? 'integrated-exact' : mode === 'threshold' ? 'explicit-threshold-exact' : disabled ? 'explicit-probe-disabled-threshold-exact' : options.primaryHard ? 'primary-hard-threshold-exact' : 'integrated-budget-to-threshold',
      qualitySearchedStates: probeStates + (result.searchedStates ?? 0),
    };
    return { ...formatExactSecondaryResult(result, options, metadata),
      ...(probe ? { integratedProbeStates: probeStates } : {}),
      secondaryRequested: mode, secondaryResolved: engine, secondaryCpStarted: cpStarted };
  };
  if (mode !== 'auto') {
    const { result: trivial, structure } = inspectTrivialSecondary(coverage, primary.count, qualityFor);
    if (trivial) return formatTrivialSecondary(trivial, options, structure, triage);
    if (batch && mode === 'threshold') {
      return scheduleThreshold(structure, async (startRust, activeSignal) => {
        if (!startRust) {
          const { result } = await solveExplicitSecondary(coverage, { ...options, signal: activeSignal }, { mode, cpLimitMs, emit });
          return { ...format(result, mode), secondaryStructure: structure };
        }
        emitProgress?.('secondary-solve');
        const payload = prepareSecondaryEngineInput(coverage, qualityFor, primary.count, primaryKeys);
        const result = validateCoverWitnessCsr(payload, await startRust(payload).promise);
        return { ...format(result, mode), secondaryStructure: structure };
      });
    }
    const { result, cpStarted } = await solveExplicitSecondary(coverage, options, { mode, cpLimitMs, emit });
    return { ...format(result, mode, null, cpStarted), secondaryStructure: structure };
  }
  return solveExactSecondary(coverage, { ...options, deferThreshold: (context, _resume, structure) =>
    scheduleAuto(context, structure) }, triage);

  function scheduleAuto(context, structure) {
    const probe = context.integratedProbe;
    const useProbeSeed = probe?.keys?.length === primary.count;
    const seedKeys = useProbeSeed ? probe.keys : primaryKeys;
    const seedSource = useProbeSeed ? 'probe' : 'primary';
    let payload;
    const getPayload = () => payload ??= prepareSecondaryEngineInput(coverage, qualityFor, primary.count, seedKeys);
    const { band, stateBudget } = resolveExactDispatchBand(options.primaryHard, structure);
    const directCp = stateBudget === 0;
    const submittedAt = recordInitialQueue && performance.now();
    const { telemetry } = options;
    let dispatchedAt, cpStartedAt, rustStartedAt, rustMs = null, exhaustedStates;
    if (telemetry) {
      telemetry.cp.band = band;
      telemetry.threshold.stateBudget = stateBudget;
    }
    const job = {
      entries: structure?.entryCount ?? 0, band, directCp, stateBudget,
      startRust(post, rustStateBudget) {
        if (telemetry) {
          telemetry.threshold.seedSource = seedSource;
          if (rustStateBudget !== null) telemetry.threshold.stateBudget = rustStateBudget;
        }
        emit('threshold-worker-start', {
          seedSource, seedKeys, stateBudget: rustStateBudget, cpLimitMs,
        });
        return post({ ...getPayload(), stateBudget: rustStateBudget, proveStableIds: false });
      },
      onBudgetExhausted(value) {
        exhaustedStates = value.searchedStates ?? null;
      },
      startCp(onHeartbeat) {
        emit('cp-start', { limitMs: cpLimitMs });
        if (telemetry) {
          cpStartedAt = performance.now();
          telemetry.cp.started = true;
          telemetry.cp.seedSource = seedSource;
        }
        return startSecondaryEngine('cpsat', { ...getPayload(), proveStableIds: false },
          { limitMs: cpLimitMs, signal, createWorker: options.createSecondaryWorker, onHeartbeat });
      },
      validate: value => validateCoverWitnessCsr(getPayload(), value),
      onDispatch: trace || telemetry || emitProgress ? () => {
        emitProgress?.('secondary-solve');
        if (trace || telemetry) {
          dispatchedAt = performance.now();
          recordInitialQueue?.(dispatchedAt - submittedAt);
        }
      } : undefined,
      ...(trace || telemetry ? {
        onCpOutcome(outcome) {
          emit('cp-end', outcome);
          if (telemetry) {
            telemetry.cp.outcome = outcome.kind;
            telemetry.cp.ms = performance.now() - cpStartedAt;
          }
        },
      } : {}),
      ...(telemetry ? {
        onRustActive(active) {
          if (active) {
            rustStartedAt = performance.now();
            rustMs ??= 0;
          } else {
            rustMs += performance.now() - rustStartedAt;
          }
        },
      } : {}),
    };
    if (batch) {
      const { secondaryPending } = batch.submitAuto(job);
      return { secondaryPending: secondaryPending.then(formatWinner) };
    }
    const scheduler = new ExactSecondaryScheduler('auto', signal);
    const { secondaryPending } = scheduler.submit(job);
    return scheduler.finish().then(() => secondaryPending).then(formatWinner);

    function formatWinner({ result, engine, cpStarted, cpFailure, rustFailure, stallRescued }) {
      const thresholdWon = engine === 'rust';
      const winnerStates = result.searchedStates ?? null;
      const budgetExhausted = exhaustedStates !== undefined;
      if (telemetry && engine === 'cpsat') Object.assign(telemetry.cp, {
        retries: result.retryCount, retriedStages: result.retriedStages, maxStageDetTime: result.maxStageDetTime,
      });
      if (trace) emit('engines-reaped', { winner: engine, cpStarted, cpFailure, winnerStates, ms: performance.now() - dispatchedAt });
      if (telemetry) Object.assign(telemetry.threshold, {
        started: rustMs !== null, completed: thresholdWon, budgetExhausted, ms: rustMs,
        states: budgetExhausted ? exhaustedStates : thresholdWon ? winnerStates : null,
        stallRescued,
      });
      return { ...format(result, thresholdWon ? 'threshold' : 'cpsat', probe, cpStarted, context.triageDecision?.probeBudget === 0),
        ...(rustFailure ? { secondaryRustFailure: rustFailure } : {}),
        ...(cpFailure ? { secondaryCpFailure: cpFailure } : {}) };
    }
  }
}

async function solveExplicitSecondary(coverage, options, { mode, cpLimitMs, emit }) {
  const { solver, qualityFor, primary, primaryKeys, signal } = options;
  options.emitProgress?.('secondary-solve');
  if (mode !== 'cpsat') {
    const result = solver?.minimumCoverAtCount?.(coverage, primary.count,
      { qualityFor, seedKeys: primaryKeys, integrated: mode === 'integrated' });
    const payload = prepareSecondaryEngineInput(coverage, qualityFor, primary.count, primaryKeys);
    return { result: validateCoverWitnessCsr(payload, result) };
  }

  assertORToolsSupported();
  const payload = prepareSecondaryEngineInput(coverage, qualityFor, primary.count, primaryKeys);
  emit('cp-start', { limitMs: cpLimitMs, explicit: true });
  const { proveStableIds = false } = options;
  const engine = startSecondaryEngine('cpsat', { ...payload, proveStableIds },
    { limitMs: cpLimitMs, signal, createWorker: options.createSecondaryWorker });
  let result;
  try {
    const proof = await engine.promise;
    if (!proof?.completed || !proof.qualityComplete) throw new Error('CP-SAT did not prove exact quality within its limit');
    if (proveStableIds && !proof.tieComplete) throw new Error('CP-SAT did not prove the requested stable IDs');
    result = validateCoverWitnessCsr(payload, proof);
  } finally { await engine.stop(); }
  emit('cp-end', { kind: 'EXACT', explicit: true });
  return { result, cpStarted: true };
}

function formatExactSecondaryResult(result, options, {
  backend = rustQualityCoverBackend(options.primary.backend), qualityBackend, qualityDecision,
  qualitySearchedStates = result.searchedStates ?? 0,
}) {
  return buildCoverResult(result, {
    backend, qualityBackend,
    qualitySearchedStates, fastProbeBudget: null, fastProbeStates: null, fastFallback: false,
    qualityDecision,
  }, options);
}

function formatTrivialSecondary(result, options, structure, triage) {
  const { diagnostics } = describeSecondaryTriage(options, structure, triage);
  return { ...formatExactSecondaryResult(result, options, {
    qualityBackend: 'original-row-proof', qualityDecision: 'trivial-exact',
  }), ...diagnostics };
}

export function solveExactSecondary(coverage, options, triage) {
  const { result: trivial, structure } = inspectTrivialSecondary(coverage, options.primary.count, options.qualityFor);
  if (trivial) return formatTrivialSecondary(trivial, options, structure, triage);
  const { decision, diagnostics } = describeSecondaryTriage(options, structure, triage);
  const attachStructure = result => result.secondaryPending
    ? { secondaryPending: result.secondaryPending.then(value => ({ ...value, ...diagnostics })) }
    : { ...result, ...diagnostics };
  const result = solveInspectedSecondary(coverage, options, decision, diagnostics.experimentalTriage, structure);
  return result?.then ? result.then(attachStructure) : attachStructure(result);
}

function describeSecondaryTriage(options, structure, triage) {
  const decideProbe = triage?.decideProbe ?? decideProductProbe;
  const decision = options.triageDecision ?? decideProbe(options.primaryHard, structure, options.secondaryTriage, options.secondaryProbeBudget);
  if (options.telemetry && structure) {
    options.telemetry.structure = { S: structure.candidateCount, K: structure.count, F: structure.forcedCount,
      u: structure.unforcedCandidates, d: structure.unforcedSlots, rowCount: structure.rowCount, entryCount: structure.entryCount };
  }
  options.secondaryTrace?.({ name: 'structure', ...structure, ...decision });
  return { decision, diagnostics: { secondaryStructure: structure,
    ...(triage?.reportExperimental ? { experimentalTriage: decision } : {}) } };
}

function solveInspectedSecondary(coverage, options, decision, experimentalTriage, structure) {
  const { solver, qualityFor, primary, primaryKeys, primaryHard, requestedPrimary, kernelStats,
    integratedProbe, deferThreshold } = options;
  const { secondaryTrace: trace, telemetry } = options;
  if (telemetry) telemetry.probe.budget = decision.probeBudget;
  const emit = (name, details = {}) => trace?.({ name, ...details });
  const defer = probe => deferThreshold({ primary, primaryKeys, primaryHard, requestedPrimary,
    kernelStats, integratedProbe: probe,
    triageDecision: decision,
    ...(experimentalTriage ? { experimentalTriagePolicy: experimentalTriage.policy } : {}),
    secondaryTriage: options.secondaryTriage, secondaryProbeBudget: options.secondaryProbeBudget,
    secondaryDiagnostics: options.secondaryDiagnostics,
    ...(telemetry ? { telemetry } : {}) }, execute => threshold(probe, execute), structure);

  const search = searchOptions => solver?.minimumCoverAtCount?.(coverage, primary.count, searchOptions);

  // Ordinary fixed-K quality problems are much faster with the canonical
  // integrated BestSetSearch once K is already known. Bound that first
  // attempt so pathological quality structures can fall back to the
  // sequential-threshold exact prover without sacrificing exactness.
  if (decision.useProbe) {
    const probeBudget = decision.probeBudget ?? EXACT_TRIAGE_POLICIES[DEFAULT_EXACT_TRIAGE_POLICY].fullBudget;
    emit('probe-start', { stateBudget: probeBudget, reused: integratedProbe != null });
    if (integratedProbe == null) options.emitProgress?.('secondary-probe');
    const started = (trace || telemetry) && performance.now();
    const integrated = integratedProbe ?? search({
      qualityFor, seedKeys: primaryKeys, stateBudget: probeBudget, integrated: true,
    });
    if (trace || telemetry) {
      const ms = integratedProbe && telemetry?.probe.used ? telemetry.probe.ms : performance.now() - started;
      const measurement = { completed: integrated?.completed === true, states: integrated?.searchedStates ?? null, ms };
      if (telemetry) telemetry.probe = { used: true, budget: probeBudget, ...measurement };
      emit('probe-end', { ...measurement, seedKeys: integrated?.keys ?? null });
    }
    if (integrated?.completed && Number.isFinite(integrated.count) && integrated.count === primary.count) {
      return formatExactSecondaryResult(integrated, options, {
        qualityBackend: 'rust-quality-integrated', qualityDecision: 'integrated-exact',
      });
    }
    if (deferThreshold) return defer(integrated);
    return threshold(integrated);
  }

  if (deferThreshold) return defer(undefined);
  return threshold(null);

  function threshold(probe, execute) {
    const seedKeys = probe?.keys?.length === primary.count ? probe.keys : primaryKeys;
    const seedSource = seedKeys === primaryKeys ? 'primary' : 'probe';
    if (telemetry) telemetry.threshold.seedSource = seedSource;
    emit('threshold-start', { seedSource });
    options.emitProgress?.('secondary-solve');
    const started = (trace || telemetry) && performance.now();
    const exact = execute ? execute(seedKeys) :
      search({ qualityFor, seedKeys, lockedPrefix: [],
        ...(options.proveStableIds === false ? { proveStableIds: false } : {}) })
      ?? solver?.minimumCover?.(coverage, { qualityFor });
    const finish = exact => finishThreshold(exact, probe, started);
    return exact?.then ? exact.then(finish) : finish(exact);
  }

  function finishThreshold(exact, probe, started) {
    if (!Number.isFinite(exact?.count) || exact.count !== primary.count || exact.completed === false) {
      throw new Error(`fixed-count exact quality search failed for K=${primary.count}`);
    }
    if (trace || telemetry) {
      const measurement = { completed: true, states: exact.searchedStates ?? null, ms: performance.now() - started };
      emit('threshold-end', measurement);
      if (telemetry) Object.assign(telemetry.threshold, { started: true, ...measurement });
    }
    if (!decision.useProbe) return formatExactSecondaryResult(exact, options, {
      qualityBackend: 'rust-quality-bnb',
      qualityDecision: decision.probeBudget === 0 ? 'explicit-probe-disabled-threshold-exact' : 'primary-hard-threshold-exact',
    });
    const integratedProbeStates = probe?.searchedStates ?? 0;
    return formatExactSecondaryResult({ ...exact, integratedProbeStates }, options, {
      qualityBackend: 'rust-quality-threshold-fallback', qualityDecision: 'integrated-budget-to-threshold',
      qualitySearchedStates: integratedProbeStates + (exact.searchedStates ?? 0),
    });
  }
}

// Only original singleton rows certify mandatory candidates. A primary kernel
// can acquire singleton rows after dominance, which is not this proof.
export function inspectTrivialSecondary(coverage, count, qualityFor) {
  assertQualityProvider(qualityFor);
  if (qualityFor === null) throw new Error('exact secondary requires a quality provider');
  const universe = coverageUniverse(coverage);
  const { keys, keyIndex, rawCases } = universe;
  if (!Number.isInteger(count) || count < 0 || count > keys.length) return { result: null, structure: null };
  const packed = numericPacked(rawCases);
  let entryCount = packed?.entryCount ?? null;
  const summarize = forcedCount => Object.freeze({
    candidateCount: keys.length, count, rowCount: rawCases.length, entryCount,
    forcedCount,
    unforcedSlots: forcedCount === null ? null : count - forcedCount,
    unforcedCandidates: forcedCount === null ? null : keys.length - forcedCount,
  });
  if (!rawCases.length) return {
    result: count === 0
      ? { count: 0, keys: [], qualityVector: [], searchedStates: 0, completed: true, secondaryTrivial: 'empty' }
      : null,
    structure: Object.freeze({ ...summarize(0), entryCount: 0 }),
  };
  let selected;
  let reason;
  let forcedCount = null;
  if (count === keys.length) {
    selected = new Set(keys.map((_, id) => id));
    reason = 'all-candidates';
  } else {
    selected = new Set();
    if (!packed) entryCount = 0;
    for (let row = 0; row < rawCases.length; row++) {
      if (packed) {
        const start = packed.offsets[row], end = packed.offsets[row + 1];
        if (start === end) return { result: null, structure: null };
        const first = packed.ids[start];
        let singleton = true;
        for (let e = start + 1; e < end; e++) {
          if (packed.ids[e] !== first) { singleton = false; break; }
        }
        if (singleton) selected.add(first);
      } else {
        entryCount += rawCases[row].row.length;
        if (rawCases[row].row.length === 1) selected.add(keyIndex.get(rawCases[row].row[0]));
      }
    }
    forcedCount = selected.size;
    if (selected.size !== count) return { result: null, structure: summarize(forcedCount) };
    reason = 'original-singletons';
  }
  const matrix = packed ?? packCoverageRows(rawCases, keyIndex, qualityFor);
  entryCount = matrix.entryCount;
  // |F| == K alone is insufficient without a feasible seed / coverage check.
  const qualityVector = computeQualityVectorCsr(matrix, selected);
  if (!qualityVector) return { result: null, structure: summarize(forcedCount) };
  // The all-candidates shortcut did not inspect singletons. Report unknown F,
  // rather than claiming every selected candidate was forced by an original row.
  return { result: { count, keys: [...selected].sort((a, b) => a - b).map(id => keys[id]),
    qualityVector, searchedStates: 0,
    completed: true, secondaryTrivial: reason }, structure: summarize(forcedCount) };
}
