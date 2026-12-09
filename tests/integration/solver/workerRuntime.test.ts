import { describe, expect, it } from "vitest";
import {
  MAX_RETAINED_SOLVER_MEMORY_BYTES,
  exceedsSolverWorkerMemoryLimit,
  resultUsedHiGHS,
  shouldRecycleSolverWorkerAfterError,
  shouldRecycleSolverWorkerAfterResult,
  runWorkerRequest,
} from "../../../src/solver/worker-runtime.mjs";

const COMPLETED_ROW_PER_SAVE = "v115@9gRpDezhRpEeQ4hlg0zhBtR4gli0CeBtQ4glJeAgH";

describe("Solver Worker memory limit", () => {
  it("recycles only after retained solver memory exceeds 128 MiB", () => {
    expect(MAX_RETAINED_SOLVER_MEMORY_BYTES).toBe(128 * 1024 * 1024);
    expect(exceedsSolverWorkerMemoryLimit(MAX_RETAINED_SOLVER_MEMORY_BYTES)).toBe(false);
    expect(exceedsSolverWorkerMemoryLimit(MAX_RETAINED_SOLVER_MEMORY_BYTES + 1)).toBe(true);
  });

  it("warms the four-line WASM solver and legal-board pack without solving", async () => {
    await expect(runWorkerRequest({ kind: "warmup", input: { clear: 4 } })).resolves.toMatchObject({
      clear: 4,
      ready: true,
    });
  });

  it("warms the six-line WASM solver without solving", async () => {
    await expect(runWorkerRequest({ kind: "warmup", input: { clear: 6 } })).resolves.toMatchObject({
      clear: 6,
      ready: true,
    });
  });

  it("rejects unsupported heights", async () => {
    const request = { kind: "warmup", input: { clear: 7 } } as unknown as Parameters<typeof runWorkerRequest>[0];
    await expect(runWorkerRequest(request)).rejects.toThrow("unsupported height 7");
  });

  it("detects global and per-save HiGHS results for post-result recycling", () => {
    expect(resultUsedHiGHS({ diagnostics: { cardinalityBackend: "highs" } })).toBe(true);
    expect(resultUsedHiGHS({ diagnostics: { primaryRequested: "auto", primaryResolved: "highs" } })).toBe(true);
    expect(resultUsedHiGHS({ results: { T: { diagnostics: { cardinalityBackend: "highs" } } } })).toBe(true);
    expect(resultUsedHiGHS({ results: { T: { diagnostics: { cardinalityBackend: "kernel", primaryRequested: "highs" } } } })).toBe(false);
    expect(shouldRecycleSolverWorkerAfterResult({ diagnostics: { cardinalityBackend: "highs" } })).toBe(true);
  });

  it("keeps retry-safe Workers after ordinary request errors", () => {
    expect(shouldRecycleSolverWorkerAfterError("minimals")).toBe(false);
    expect(shouldRecycleSolverWorkerAfterError("per-save-minimals")).toBe(false);
    expect(shouldRecycleSolverWorkerAfterError("chance")).toBe(false);
  });

  it("aggregates per-save results through two exact secondary workers and remains reusable", async () => {
    const result = await runWorkerRequest({
      kind: "per-save-minimals",
      input: {
        sourceFumen: COMPLETED_ROW_PER_SAVE,
        pattern: "T,*p3",
        clear: 4,
        primary: "rust",
        secondary: "quality",
        secondaryWorkers: 2,
      },
    }) as {
      clear: number;
      total: number;
      pcSuccess: number;
      results: Record<string, { total: number; pcSuccess: number; humanQualityExact: boolean }>;
    };

    expect(result).toMatchObject({ clear: 4, total: 210, pcSuccess: 190 });
    expect(Object.keys(result.results).sort()).toEqual(["I", "J", "L", "O", "S", "T", "Z"]);
    for (const row of Object.values(result.results)) {
      expect(row).toMatchObject({ total: 210, pcSuccess: 190, humanQualityExact: true });
    }
    await expect(runWorkerRequest({ kind: "warmup", input: { clear: 4 } })).resolves.toMatchObject({
      clear: 4,
      ready: true,
    });
  });
});
