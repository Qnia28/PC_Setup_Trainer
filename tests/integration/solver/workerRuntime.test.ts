import { describe, expect, it } from "vitest";
import {
  MAX_RETAINED_SOLVER_MEMORY_BYTES,
  exceedsSolverWorkerMemoryLimit,
  resultUsedHiGHS,
  shouldRecycleSolverWorkerAfterError,
  shouldRecycleSolverWorkerAfterResult,
  runPcWorkerRequest,
} from "../../../src/solver/pc-worker-runtime.mjs";

const COMPLETED_ROW_PER_SAVE = "v115@9gRpDezhRpEeQ4hlg0zhBtR4gli0CeBtQ4glJeAgH";

describe("Solver Worker memory limit", () => {
  it("recycles only after retained solver memory exceeds 128 MiB", () => {
    expect(MAX_RETAINED_SOLVER_MEMORY_BYTES).toBe(128 * 1024 * 1024);
    expect(exceedsSolverWorkerMemoryLimit(MAX_RETAINED_SOLVER_MEMORY_BYTES)).toBe(false);
    expect(exceedsSolverWorkerMemoryLimit(MAX_RETAINED_SOLVER_MEMORY_BYTES + 1)).toBe(true);
  });

  it("warms the four-line WASM solver and legal-board pack without solving", async () => {
    await expect(runPcWorkerRequest({ kind: "warmup", input: { clear: 4 } })).resolves.toMatchObject({
      clear: 4,
      ready: true,
    });
  });

  it("warms the six-line WASM solver without solving", async () => {
    await expect(runPcWorkerRequest({ kind: "warmup", input: { clear: 6 } })).resolves.toMatchObject({
      clear: 6,
      ready: true,
    });
  });

  it("rejects unsupported heights", async () => {
    const request = { kind: "warmup", input: { clear: 7 } } as unknown as Parameters<typeof runPcWorkerRequest>[0];
    await expect(runPcWorkerRequest(request)).rejects.toThrow("unsupported clear height 7");
  });

  it("detects global and per-save HiGHS results for post-result recycling", () => {
    expect(resultUsedHiGHS({ diagnostics: { size: { requested: "highs", resolved: "highs" } } })).toBe(true);
    expect(resultUsedHiGHS({ diagnostics: { size: { requested: "auto", resolved: "highs" } } })).toBe(true);
    expect(resultUsedHiGHS({ results: { T: { diagnostics: { size: { requested: "auto", resolved: "highs" } } } } })).toBe(true);
    expect(resultUsedHiGHS({ results: { T: { diagnostics: { size: { requested: "highs", resolved: "kernel" } } } } })).toBe(false);
    expect(shouldRecycleSolverWorkerAfterResult({ diagnostics: { size: { requested: "auto", resolved: "highs" } } })).toBe(true);
  });

  it("keeps retry-safe Workers after ordinary request errors", () => {
    expect(shouldRecycleSolverWorkerAfterError("minimals")).toBe(false);
    expect(shouldRecycleSolverWorkerAfterError("per-save-minimals")).toBe(false);
    expect(shouldRecycleSolverWorkerAfterError("chance")).toBe(false);
  });

  it("aggregates per-save results through two optimal quality workers and remains reusable", async () => {
    const result = await runPcWorkerRequest({
      kind: "per-save-minimals",
      input: {
        sourceFumen: COMPLETED_ROW_PER_SAVE,
        pattern: "T,*p3",
        clear: 4,
        sizeSolver: "rust",
        quality: "optimal",
        qualityWorkers: 2,
      },
    }) as {
      clear: number;
      total: number;
      pcSuccess: number;
      results: Record<string, { piece: string; total: number; pcSuccess: number; qualityProven: boolean }>;
    };

    expect(result).toMatchObject({ clear: 4, total: 210, pcSuccess: 190 });
    expect(Object.keys(result.results).sort()).toEqual(["I", "J", "L", "O", "S", "T", "Z"]);
    for (const [piece, row] of Object.entries(result.results)) {
      expect(row).toMatchObject({ piece, total: 210, pcSuccess: 190, qualityProven: true });
    }
    await expect(runPcWorkerRequest({ kind: "warmup", input: { clear: 4 } })).resolves.toMatchObject({
      clear: 4,
      ready: true,
    });
  });
});
