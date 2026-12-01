import { readFileSync } from "node:fs";
import { Worker } from "node:worker_threads";
import { encoder, decoder, Field } from "tetris-fumen";
import { describe, expect, it, vi } from "vitest";
import { runWorkerRequest } from "../../../src/solver/worker-runtime.mjs";
import { runBatchWorkerRequest } from "../../../src/solver/batch-worker-runtime.mjs";

const oneOHole = Field.create();
for (let y = 0; y < 2; y += 1) {
  for (let x = 2; x < 10; x += 1) oneOHole.set(x, y, "X");
}
const pcInput = { sourceFumen: encoder.encode([{ field: oneOHole }]), pattern: "O,[TI]!", targetLines: 2 as const };

// Original rows 0 and 2 contain O's cells. I clears row 1 first, bringing
// those two rows together so O can fill the remaining two-by-two cavity.
const liftedTarget = Field.create();
for (let y = 0; y < 3; y += 1) {
  for (let x = 0; x < 10; x += 1) liftedTarget.set(x, y, y === 1 ? (x < 4 ? "I" : "X") : (x < 2 ? "O" : "X"));
}
const coverInput = { sourceFumen: encoder.encode([{ field: liftedTarget }]), pattern: "IO;OI", clear: 4, useHold: false };

interface PerSaveResult {
  results: Record<string, { minimalCount: number; success: number }>;
  fumen: string;
}

function groupedGeometries(result: PerSaveResult): Record<string, string[]> {
  const groups: Record<string, string[]> = {};
  for (const page of decoder.decode(result.fumen).slice(1)) {
    const piece = page.comment.match(/Save ([TILJSZO])/)?.[1];
    if (!piece) throw new Error("Missing per-save page label");
    const cells: string[] = [];
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 10; x += 1) cells.push(page.field.at(x, y));
    }
    (groups[piece] ??= []).push(cells.join(""));
  }
  for (const values of Object.values(groups)) values.sort();
  return groups;
}

describe("Release 3.2.1 patch contracts", () => {
  it.each(["saves", "minimals"] as const)("treats whitespace between piece letters as one %s atom", async (kind) => {
    const result = await runWorkerRequest({ kind, input: { ...pcInput, wantedSave: " T \t I ", secondary: "quality" } });
    if (kind === "saves") expect(result).toMatchObject({ total: 2, success: 2, failed: 0 });
    else expect(result).toMatchObject({ total: 2, saveSuccess: 2, minimalCount: 1 });
    const singleOutcome = runWorkerRequest({ kind, input: {
      ...pcInput, pattern: "O,[I]!", wantedSave: " T \t I ", secondary: "quality",
    } });
    // Only I remains; the atom TI must not be reinterpreted as its last token I.
    if (kind === "saves") await expect(singleOutcome).resolves.toMatchObject({ total: 1, success: 0 });
    else await expect(singleOutcome).rejects.toThrow("no minimal");
  });

  it("preserves regex whitespace instead of stripping it", async () => {
    const result = await runWorkerRequest({ kind: "saves", input: { ...pcInput, wantedSave: ["/T I/", "/TI/"] } });
    expect(result).toMatchObject({ total: 2, wantedSaveResults: [
      { saveExpression: "/T I/", success: 0 },
      { saveExpression: "/TI/", success: 2 },
    ] });
  });

  it.each(["T&&", "||T", "T||||I", "()", "(T)I", "(T||)"])("rejects malformed Saves syntax %s", async (wantedSave) => {
    await expect(runWorkerRequest({ kind: "saves", input: { ...pcInput, wantedSave } })).rejects.toMatchObject({ name: "SyntaxError" });
  });

  it("rejects malformed Minimals syntax through the same public boundary", async () => {
    await expect(runWorkerRequest({ kind: "minimals", input: { ...pcInput, wantedSave: "T&&" } })).rejects.toMatchObject({ name: "SyntaxError" });
  });

  it.each(["variants", "coverage", "count"])("covers a colored target across a line clear in %s mode", async (outputMode) => {
    const result = await runBatchWorkerRequest({ kind: "cover", input: { ...coverInput, outputMode } });
    expect(result).toMatchObject({ total: 2, covered: 1, failed: 1 });
    if (outputMode === "count") expect(result).toMatchObject({ totalExact: "2", coveredExact: "1", failedExact: "1" });
    else expect(result).toMatchObject({ failedQueues: ["OI"] });
  });

  it.each(["coverage", "count"])("rejects cropped static target cells in %s mode", async (outputMode) => {
    await expect(runBatchWorkerRequest({ kind: "cover", input: { ...coverInput, clear: 2, outputMode } })).rejects.toThrow("exceeds 2-line batch domain");
  });

  it("reports an invalid colored-piece partition as an input error", async () => {
    const invalid = Field.create();
    invalid.set(0, 0, "O");
    await expect(runBatchWorkerRequest({ kind: "cover", input: {
      sourceFumen: encoder.encode([{ field: invalid }]), pattern: "O", clear: 2,
    } })).rejects.toThrow("no valid colored-piece partition");
  });

  it.each(["queues", "count"] as const)("returns finite Chance totals for an empty expanded universe (%s)", async (outputMode) => {
    const result = await runWorkerRequest({ kind: "chance", input: {
      ...pcInput, pattern: "[TI]!{T<I,I<T}", outputMode,
    } });
    expect(result).toMatchObject({ total: 0, success: 0, failed: 0, percent: 0 });
    if (outputMode === "count") expect(result).toMatchObject({ totalExact: "0", successExact: "0", failedExact: "0" });
  });

  it("still rejects blank Chance syntax rather than calling it an empty case universe", async () => {
    await expect(runWorkerRequest({ kind: "chance", input: { ...pcInput, pattern: " " } })).rejects.toThrow("pattern is empty");
  });

  it("selects identical per-save geometries under different locale collation", async () => {
    const request = { kind: "per-save-minimals" as const, input: {
      sourceFumen: "v115@9gRpDezhRpEeQ4hlg0zhBtR4gli0CeBtQ4glJeAgH",
      pattern: "T,*p3", targetLines: 4 as const, primary: "rust" as const,
      secondary: "quality" as const, secondaryWorkers: 0 as const,
    } };
    const reference = await runWorkerRequest(request) as PerSaveResult;
    const locale = vi.spyOn(String.prototype, "localeCompare").mockImplementation(function (this: string, other: string) {
      const left = String(this), right = String(other);
      return left < right ? 1 : left > right ? -1 : 0;
    });
    let changedLocale: PerSaveResult;
    try { changedLocale = await runWorkerRequest(request) as PerSaveResult; }
    finally { locale.mockRestore(); }
    expect(changedLocale.results).toEqual(reference.results);
    expect(groupedGeometries(changedLocale)).toEqual(groupedGeometries(reference));
  });

  it("uses canonical ASCII candidate IDs even with hostile locale collation", async () => {
    const stableURL = new URL("../../../vendor/sfinder-wasm/upstream/src/stable-key.mjs", import.meta.url).href;
    const numericURL = new URL("../../../vendor/sfinder-wasm/upstream/src/numeric-cover-data.mjs", import.meta.url).href;
    const { compareStableKeys } = await import(/* @vite-ignore */ stableURL) as { compareStableKeys: (a: string, b: string) => number };
    const { createNumericCoverage, numericPrepared } = await import(/* @vite-ignore */ numericURL) as {
      createNumericCoverage: (keys: string[], rows: Map<number, number[][]>, cases: unknown[]) => { coverage: object };
      numericPrepared: (coverage: object) => { keys: string[] };
    };
    const keys = ["b", "A", "a", "0", "_", "1"];
    const expected = ["0", "1", "A", "_", "a", "b"];
    const locale = vi.spyOn(String.prototype, "localeCompare").mockImplementation(() => { throw new Error("Locale used for candidate IDs"); });
    try {
      expect([...keys].sort(compareStableKeys)).toEqual(expected);
      const { coverage } = createNumericCoverage(keys, new Map([[0, keys.map((_, index) => [index, 1])]]), [{ caseId: 0 }]);
      expect(numericPrepared(coverage).keys).toEqual(expected);
    } finally { locale.mockRestore(); }
  });

  it("marks the optional Node diagnostic import as opaque to Vite's Worker graph", () => {
    const source = readFileSync(new URL("../../../vendor/sfinder-wasm/upstream/src/secondary-engine.worker.mjs", import.meta.url), "utf8");
    expect(source).toMatch(/import\(\/\*\s*@vite-ignore\s*\*\/\s*process\.env\.SECONDARY_MEMORY_MODULE\)/);
  });

  it("loads the secondary Worker and its optional diagnostic module through native ESM", async () => {
    const module = await WebAssembly.compile(new Uint8Array(readFileSync(new URL("../../../vendor/sfinder-wasm/upstream/wasm/pc_wasm.wasm", import.meta.url))));
    const worker = new Worker(new URL("../../../vendor/sfinder-wasm/upstream/src/secondary-engine.worker.mjs", import.meta.url), {
      execArgv: [],
      env: { ...process.env, SECONDARY_MEMORY_DIRECTORY: "diagnostic", SECONDARY_MEMORY_MODULE: new URL("./fixtures/secondaryMemoryDiagnostic.mjs", import.meta.url).href },
    });
    try {
      const result = await new Promise((resolve, reject) => {
        worker.on("message", (data: { started?: boolean; error?: { message: string }; result?: unknown }) => {
          if (data.started) return;
          if (data.error) reject(new Error(data.error.message)); else resolve(data.result);
        });
        worker.once("error", reject);
        worker.once("exit", (code) => reject(new Error(`Worker exited without result: ${code}`)));
        worker.postMessage({ engine: "threshold", module, limitMs: null, payload: {
          keys: ["a", "b", "c"], offsets: new Uint32Array([0, 2, 4, 6]),
          ids: new Uint32Array([0, 1, 1, 2, 0, 2]), qualities: new Uint32Array([1, 2, 2, 3, 1, 3]),
          count: 2, seedKeys: ["a", "b"],
        } });
      });
      expect(result).toMatchObject({ completed: true, count: 2, keys: ["b", "c"], qualityVector: [2, 3, 3] });
    } finally { await worker.terminate(); }
  });
});
