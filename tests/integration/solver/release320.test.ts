import { decoder, encoder, Field } from "tetris-fumen";
import { describe, expect, it } from "vitest";
import { runPcWorkerRequest, type PcWorkerRequest } from "../../../src/solver/pc-worker-runtime.mjs";
import { runBatchWorkerRequest } from "../../../src/solver/batch-worker-runtime.mjs";

const field = Field.create();
for (let y = 0; y < 2; y += 1) {
  for (let x = 2; x < 10; x += 1) field.set(x, y, "X");
}
const sourceFumen = encoder.encode([{ field }]);
const input = { sourceFumen, pattern: "O,*p1", clear: 2 as const, useHold: true };
const target = Field.create();
for (let y = 0; y < 2; y += 1) {
  for (let x = 0; x < 2; x += 1) target.set(x, y, "O");
}
const targetFumen = encoder.encode([{ field: target }]);

describe("Release 3.2 solver boundary", () => {
  it.each([
    ["exactHumanQuality", "True", "use 'quality'"],
    ["primary", "rust", "use 'sizeSolver'"],
    ["secondary", "quality", "use 'quality'"],
  ])("rejects the 3.3.1 option %s with its replacement", async (option, value, replacement) => {
    for (const kind of ["minimals", "per-save-minimals"] as const) {
      const legacy = { kind, input: { ...input, [option]: value } } as unknown as PcWorkerRequest;
      await expect(runPcWorkerRequest(legacy)).rejects.toThrow(replacement);
    }
  });

  it.each([
    { quality: "bounded" },
    { quality: "refine" },
    { quality: "optimal" },
    { quality: "optimal", qualitySolver: "rust" },
    { quality: "optimal", qualitySolver: "integrated" },
    { quality: "optimal", qualitySolver: "threshold" },
    { quality: "optimal", qualitySolver: "cpsat" },
  ] as const)("preserves exact K/coverage with %o", async (options) => {
    const result = await runPcWorkerRequest({
      kind: "minimals",
      input: { ...input, sizeSolver: "rust", ...options },
    }) as { total: number; success: number; minimalCount: number; fumen: string; qualityProven: boolean; diagnostics: { size: { requested: string } } };
    expect(result).toMatchObject({ total: 7, success: 7, minimalCount: 1, diagnostics: { size: { requested: "rust" } } });
    expect(decoder.decode(result.fumen)).toHaveLength(1);
    if (options.quality === "optimal") expect(result.qualityProven).toBe(true);
  });

  it("rejects unknown quality modes instead of returning an unsolved result", async () => {
    const request = { kind: "minimals", input: { ...input, quality: "Fast" } };
    await expect(runPcWorkerRequest(request as unknown as PcWorkerRequest)).rejects.toThrow("invalid quality mode");
  });

  it("preserves exact chance counts and multiplicity without materializing failed queues", async () => {
    const result = await runPcWorkerRequest({
      kind: "chance", input: { ...input, pattern: "O,*p1;O,*p1", outputMode: "count" },
    });
    expect(result).toMatchObject({ totalExact: "14", successExact: "14", failedExact: "0" });
    expect(result).not.toHaveProperty("failedQueues");
  });

  it("preserves separate wanted-save predicates and unseen last-bag pieces", async () => {
    const result = await runPcWorkerRequest({ kind: "saves", input: { ...input, pattern: "[OTI]p2", wantedSave: ["T", "O"] } }) as {
      total: number; wantedSaveResults: { saveExpression: string; success: number; total: number }[];
    };
    // OT/TO/OI/IO can place O; TI/IT cannot. T is still saved in OI/IO,
    // where it is undrawn from the declared three-piece final bag.
    expect(result.total).toBe(6);
    expect(result.wantedSaveResults).toEqual([
      expect.objectContaining({ saveExpression: "T", success: 4, total: 6 }),
      expect.objectContaining({ saveExpression: "O", success: 0, total: 6 }),
    ]);
  });

  it("loads the batch WASM and preserves exact cover counts", async () => {
    await expect(runBatchWorkerRequest({ kind: "warmup", input: {} })).resolves.toMatchObject({ ready: true });
    await expect(runBatchWorkerRequest({
      kind: "cover", input: { sourceFumen: targetFumen, pattern: "O;O", clear: 2, outputMode: "count" },
    })).resolves.toMatchObject({ coveredExact: "2", totalExact: "2", failedExact: "0" });
  });

  it.each([0, 7, 2.5, "2"])("rejects invalid batch heights (%s) as errors", async (clear) => {
    await expect(runBatchWorkerRequest({ kind: "cover", input: { sourceFumen: targetFumen, pattern: "O", clear } })).rejects.toThrow();
  });
});
