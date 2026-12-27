import { loadWasmAssets } from "../../vendor/sfinder-wasm/upstream/src/pc-wasm-backend.mjs";
import { getPcSolver, runPcWorkerRequest as runUpstreamPcWorkerRequest } from "../../vendor/sfinder-wasm/upstream/src/pc-worker-runtime.mjs";

let wasmMemory;
let retainedAssetBytes = 0;

export const MAX_RETAINED_SOLVER_MEMORY_BYTES = 128 * 1024 * 1024;

export function retainedSolverMemoryBytes() {
  return (wasmMemory?.buffer?.byteLength ?? 0) + retainedAssetBytes;
}

export function exceedsSolverWorkerMemoryLimit(memoryBytes) {
  return memoryBytes > MAX_RETAINED_SOLVER_MEMORY_BYTES;
}

export function shouldRecycleSolverWorker() {
  return exceedsSolverWorkerMemoryLimit(retainedSolverMemoryBytes());
}

export function resultUsedHiGHS(value) {
  if (!value || typeof value !== "object") return false;
  if (value.diagnostics?.size?.resolved === "highs") return true;
  if (!value.results || typeof value.results !== "object") return false;
  return Object.values(value.results).some((row) => resultUsedHiGHS(row));
}

export function shouldRecycleSolverWorkerAfterResult(value) {
  return shouldRecycleSolverWorker() || resultUsedHiGHS(value);
}

export function shouldRecycleSolverWorkerAfterError(requestKind) {
  void requestKind;
  return shouldRecycleSolverWorker();
}

// Two- and three-row solvers skip the four-row legal-board pack; upstream fetches it on the first 4+ row solve.
async function loadSolver(clear) {
  const solver = await getPcSolver(clear);
  wasmMemory = solver.e.memory;
  if (clear >= 4) retainedAssetBytes = (await loadWasmAssets()).legal.byteLength;
}

export async function runPcWorkerRequest(request, emitProgress = null) {
  const clear = request.input?.clear ?? 4;
  await loadSolver(clear);
  if (request.kind === "warmup") return { clear, ready: true, memoryBytes: retainedSolverMemoryBytes() };
  return runUpstreamPcWorkerRequest(request, emitProgress);
}
