import { decoder, encoder, Field } from "tetris-fumen";
import { describe, expect, it } from "vitest";
import { runWorkerRequest, type WorkerRuntimeRequest } from "../../../src/solver/worker-runtime.mjs";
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
  it.each(["minimals", "per-save-minimals"] as const)("rejects removed exactHumanQuality for %s", async (kind) => {
    const legacy = { kind, input: { ...input, exactHumanQuality: "True" } };
    await expect(runWorkerRequest(legacy)).rejects.toThrow("exactHumanQuality is no longer supported");
  });

  it.each(["auto", "quality", "2x2", "nocpsat", "integrated", "threshold", "cpsat"] as const)(
    "preserves exact K/coverage with secondary=%s", async (secondary) => {
      const result = await runWorkerRequest({
        kind: "minimals",
        input: { ...input, primary: "rust", secondary },
      }) as { total: number; saveSuccess: number; minimalCount: number; fumen: string; humanQualityExact: boolean; diagnostics: { primaryRequested: string } };
      expect(result).toMatchObject({ total: 7, saveSuccess: 7, minimalCount: 1, diagnostics: { primaryRequested: "rust" } });
      expect(decoder.decode(result.fumen)).toHaveLength(1);
      if (secondary !== "auto" && secondary !== "2x2") expect(result.humanQualityExact).toBe(true);
    },
  );

  it("rejects unknown quality policies instead of returning an unsolved result", async () => {
    const request = { kind: "minimals", input: { ...input, secondary: "Fast" } };
    await expect(runWorkerRequest(request as WorkerRuntimeRequest)).rejects.toThrow("invalid secondary policy");
  });

  it("preserves exact chance counts and multiplicity without materializing failed queues", async () => {
    const result = await runWorkerRequest({
      kind: "chance", input: { ...input, pattern: "O,*p1;O,*p1", outputMode: "count" },
    });
    expect(result).toMatchObject({ totalExact: "14", successExact: "14", failedExact: "0" });
    expect(result).not.toHaveProperty("failedQueues");
  });

  it("preserves separate wanted-save predicates and unseen last-bag pieces", async () => {
    const result = await runWorkerRequest({ kind: "saves", input: { ...input, pattern: "[OTI]p2", wantedSave: ["T", "O"] } }) as {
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
