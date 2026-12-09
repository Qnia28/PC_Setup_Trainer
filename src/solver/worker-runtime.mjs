import { loadWasmAssets } from "../../vendor/sfinder-wasm/upstream/src/wasm-backend.mjs";
import { getSolver, runWorkerRequest as runUpstreamWorkerRequest } from "../../vendor/sfinder-wasm/upstream/src/worker-runtime.mjs";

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

function backendUsesHiGHS(value) {
  return typeof value === "string" && value.toLowerCase().includes("highs");
}

export function resultUsedHiGHS(value) {
  if (!value || typeof value !== "object") return false;
  const diagnostics = value.diagnostics;
  if (diagnostics && [
    diagnostics.backend,
    diagnostics.cardinalityBackend,
    diagnostics.qualityBackend,
    diagnostics.primaryResolved,
  ].some(backendUsesHiGHS)) return true;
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
  const solver = await getSolver(clear);
  wasmMemory = solver.e.memory;
  if (clear >= 4) retainedAssetBytes = (await loadWasmAssets()).legal.byteLength;
}

export async function runWorkerRequest(request, emitProgress = null) {
  const clear = request.input?.clear ?? 4;
  await loadSolver(clear);
  if (request.kind === "warmup") return { clear, ready: true, memoryBytes: retainedSolverMemoryBytes() };
  return runUpstreamWorkerRequest(request, emitProgress);
}
