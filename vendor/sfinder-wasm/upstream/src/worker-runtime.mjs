import { calculateChance } from "./chance-feature.mjs";
import { calculateMinimalsFeature } from "./minimals-feature.mjs";
import { calculatePathFeature } from "./path-feature.mjs";
import { calculatePerSaveMinimalsFeature } from "./per-save-minimals-feature.mjs";
import { calculateSaves } from "./saves-feature.mjs";
import { solveSingleQueueFeature } from "./pc-solve.mjs";
import { keyedRetryableLoader } from "./promise-utils.mjs";
import { createWasmSolver } from "./wasm-backend.mjs";

// Latest construction attempt per height, recorded when its factory starts.
const attempts = new Map();
const solverByHeight = keyedRetryableLoader(height => {
  const attempt = createRuntimeSolver(height);
  attempts.set(height, attempt);
  return attempt;
});

async function createRuntimeSolver(height) {
  if (height <= 4) return createWasmSolver(height);
  return createWasmSolver(height, { legalDonor: await legalDonorFor(height) });
}

// Prefer the 4-line solver, then the other tall solver, so the legal pack is
// decoded once. Donors are picked synchronously from attempts that started
// earlier, so two tall solvers never wait on each other.
async function legalDonorFor(height) {
  const pending = [attempts.get(4), attempts.get(height === 5 ? 6 : 5)].filter(Boolean);
  for (const attempt of pending) {
    const donor = await attempt.catch(() => null);
    if (donor?.ptr) return donor;
  }
  return null;
}

export function getSolver(height) {
  if (!Number.isInteger(height) || height < 2 || height > 6) {
    return Promise.reject(new Error(`unsupported height ${height}`));
  }
  return solverByHeight(height);
}

export async function runWorkerRequest(request, emitProgress = null) {
  const clear = request.input?.clear ?? 4;
  const solver = await getSolver(clear);
  emitProgress?.('solver-ready', { clear });
  const input = { ...request.input, solver, emitProgress };
  emitProgress?.('enumerate');
  switch (request.kind) {
    case "path": return calculatePathFeature(input);
    case "chance": return calculateChance(input);
    case "saves": return calculateSaves(input);
    case "minimals": return calculateMinimalsFeature(input);
    case "per-save-minimals": return calculatePerSaveMinimalsFeature(input);
    case "solve-one":
    case "solve-all":
    case "per-save-all": return solveSingleQueueFeature(request.kind, input);
    default: throw new Error(`unknown request ${request.kind}`);
  }
}
