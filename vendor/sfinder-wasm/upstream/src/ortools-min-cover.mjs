// Original sfinder-wasm adapter, Apache-2.0. Runtime notices: third_party/.
import { spawnModuleWorker } from './worker-bridge.mjs';

export const ORTOOLS_PRIMARY_PARAMETERS = Object.freeze({
  numWorkers: 2, subsolvers: Object.freeze(['max_lp']), randomSeed: 1,
  addZeroHalfCuts: false, useSatInprocessing: false,
});

export function isORToolsSupported() {
  return typeof SharedArrayBuffer === 'function'
    && typeof WebAssembly.Suspending === 'function'
    && typeof WebAssembly.promising === 'function'
    // A browser may expose SharedArrayBuffer while its context is not isolated.
    // Node has no crossOriginIsolated property and does not require COOP/COEP.
    && globalThis.crossOriginIsolated !== false;
}

export function assertORToolsSupported() {
  if (!isORToolsSupported()) {
    throw new Error('ORTools requires WebAssembly JSPI, SharedArrayBuffer and browser cross-origin isolation. Use Primary=Auto, Rust or HiGHS; in browsers enable COOP/COEP, or in Node enable --experimental-wasm-stack-switching.');
  }
}

export async function solveORToolsCardinalityKernel(kernel, { signal = null } = {}) {
  signal?.throwIfAborted();
  if (!kernel.cases.length) return {count: kernel.forced.length, selected: [...kernel.forced], backend: 'kernel', searchedStates: 0};
  assertORToolsSupported();
  let resolve, reject;
  const reply = new Promise((accept, fail) => { resolve = accept; reject = fail; });
  const worker = await spawnModuleWorker(new URL('./ortools-primary-worker.mjs', import.meta.url), {
    browserWorker: () => new Worker(new URL('./ortools-primary-worker.mjs', import.meta.url), {type: 'module'}),
    onMessage: data => data.error ? reject(new Error(data.error)) : resolve(data.result),
    onError: reject,
    onExit: code => reject(new Error('ORTools worker exited before a result: ' + code)),
    decodeErrorMessage: 'ORTools result could not be decoded',
    errorMessage: 'ORTools worker failed',
  });
  let abort;
  try {
    abort = () => reject(signal.reason ?? new Error('ORTools primary cancelled'));
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    else worker.postMessage(kernel);
    const result = await reply;
    const chosen = new Set(result.selected);
    if (result.status !== 'OPTIMAL' || result.count !== result.proofBound || chosen.size !== result.count
        || !kernel.forced.every(id => chosen.has(id))
        || !result.selected.every(id => kernel.forced.includes(id) || kernel.solutionIds.includes(id))
        || !kernel.cases.every(row => row.some(id => chosen.has(kernel.solutionIds[id])))) {
      throw new Error('ORTools returned an invalid cardinality proof or witness');
    }
    return result;
  } finally {
    signal?.removeEventListener('abort', abort);
    await worker.terminate();
  }
}
