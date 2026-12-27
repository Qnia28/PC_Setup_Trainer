import { decoder } from "tetris-fumen";
import { describe, expect, it } from "vitest";
import { runBatchWorkerRequest } from "../../../src/solver/batch-worker-runtime.mjs";
import { runPcWorkerRequest } from "../../../src/solver/pc-worker-runtime.mjs";
import { commandWorkerOptions, defaultQualityMode, normalizeSfinderQueuePattern } from "../../../src/sfinderPages/commandModel";

const EMPTY_TWO_LINES = "v115@vhAAgH";
const ZIS_SOLUTION = "v115@ThR4BeBtCeR4zhBtKeAgH";
const PAGE_OPTIONS = { wantedSave: "", title: "", sizeSolver: "rust", quality: "bounded", mirror: false, blueGarbage: false } as const;

describe("public SFinder command runtimes", () => {
  it("passes SFinder-style greater-than bag-order constraints to the WASM pattern engine", async () => {
    await expect(runPcWorkerRequest({
      kind: "chance",
      input: {
        sourceFumen: EMPTY_TWO_LINES,
        pattern: normalizeSfinderQueuePattern("OOOO,[OT]!{O>T}"),
        clear: 2,
      },
    })).resolves.toMatchObject({ total: 1, success: 1, percent: 100 });
  });

  it("runs chance, saves, and minimals through the shared PC Worker runtime", async () => {
    await expect(runPcWorkerRequest({
      kind: "chance",
      input: { sourceFumen: EMPTY_TWO_LINES, pattern: "OOOOO", clear: 2 },
    })).resolves.toMatchObject({ total: 1, success: 1, percent: 100 });

    const allSaves = await runPcWorkerRequest({
      kind: "saves",
      input: { sourceFumen: EMPTY_TWO_LINES, pattern: "OOOO,[O]!", wantedSave: "", clear: 2 },
    }) as { total: number; success: number; failed: number; saveResults: Array<Record<string, unknown>> };
    expect(allSaves).toMatchObject({ total: 1, success: 1, failed: 0 });
    expect(allSaves.saveResults).toEqual([
      { save: "", success: 1, total: 1, percent: 100 },
    ]);

    const multipleSaves = await runPcWorkerRequest({
      kind: "saves",
      input: { sourceFumen: EMPTY_TWO_LINES, pattern: "OOOO,[O]!", wantedSave: "O,!O,/O{0,1}/", clear: 2 },
    }) as { wantedSaveResults: Array<Record<string, unknown>> };
    expect(multipleSaves.wantedSaveResults.map(({ saveExpression, success }) => ({ saveExpression, success }))).toEqual([
      { saveExpression: "O", success: 0 },
      { saveExpression: "!O", success: 1 },
      { saveExpression: "/O{0,1}/", success: 1 },
    ]);

    const minimals = await runPcWorkerRequest({
      kind: "minimals",
      input: {
        sourceFumen: EMPTY_TWO_LINES,
        pattern: "OOOO,[O]!",
        clear: 2,
        ...commandWorkerOptions("minimals", { ...PAGE_OPTIONS, quality: defaultQualityMode("minimals") }),
      },
    }) as {
      minimalCount: number;
      fumen: string;
      qualityProven: boolean;
      diagnostics: { size: { requested: string; resolved: string }; quality: { mode: string } };
    };
    expect(minimals.minimalCount).toBe(1);
    expect(decoder.decode(minimals.fumen)).toHaveLength(1);
    expect(minimals.diagnostics.size.resolved).toEqual(expect.any(String));
    expect(minimals.qualityProven).toBe(true);
    expect(minimals.diagnostics.size.requested).toBe("rust");
    expect(minimals.diagnostics.quality.mode).toBe("bounded");
  });

  it("runs the Per-save page's default optimal quality mode", async () => {
    const result = await runPcWorkerRequest({
      kind: "per-save-minimals",
      input: {
        sourceFumen: EMPTY_TWO_LINES,
        pattern: "OOOOO[TILJSZO]",
        clear: 2,
        ...commandWorkerOptions("per_save_minimals", { ...PAGE_OPTIONS, quality: defaultQualityMode("per_save_minimals") }),
      },
    }) as { total: number; pcSuccess: number; results: Record<string, { qualityProven: boolean; diagnostics: { quality: { mode: string } } }> };
    expect(result).toMatchObject({ total: 7, pcSuccess: 7 });
    expect(result.results.T.qualityProven).toBe(true);
    expect(result.results.T.diagnostics.quality.mode).toBe("optimal");
  });

  it("accepts the options the command pages send", async () => {
    const pc = { sourceFumen: EMPTY_TWO_LINES, clear: 2, useHold: true } as const;
    for (const [id, kind, pattern] of [
      ["chance", "chance", "OOOOO"],
      ["saves", "saves", "OOOO,[O]!"],
      ["minimals", "minimals", "OOOOO"],
      ["per_save_minimals", "per-save-minimals", "OOOOO[T]"],
    ] as const) {
      await expect(runPcWorkerRequest({ kind, input: { ...pc, pattern, ...commandWorkerOptions(id, PAGE_OPTIONS) } }), id).resolves.toMatchObject({ total: 1 });
    }
    const batch = { sourceFumen: ZIS_SOLUTION, pattern: "ZIS", clear: 4, useHold: true };
    for (const [id, kind] of [["cover", "cover"], ["congruent", "congruent"], ["congruent_cover", "congruent-cover"]] as const) {
      await expect(runBatchWorkerRequest({ kind, input: { ...batch, ...commandWorkerOptions(id, PAGE_OPTIONS) } }), id).resolves.toMatchObject({ pattern: "ZIS" });
    }
  });

  it("runs cover, congruent, and congruent cover through the browser batch runtime", async () => {
    await expect(runBatchWorkerRequest({
      kind: "cover",
      input: { sourceFumen: ZIS_SOLUTION, pattern: "ZIS", clear: 4, mode: "normal", mirror: false },
    })).resolves.toMatchObject({ covered: 1, total: 1, failed: 0 });

    const congruent = await runBatchWorkerRequest({
      kind: "congruent",
      input: { sourceFumen: ZIS_SOLUTION, pattern: "ZIS", clear: 4 },
    }) as { solutionCount: number; fumen: string };
    expect(congruent.solutionCount).toBe(1);
    expect(decoder.decode(congruent.fumen)[0]?.comment).toBe("ZIS");

    await expect(runBatchWorkerRequest({
      kind: "congruent-cover",
      input: { sourceFumen: ZIS_SOLUTION, pattern: "ZIS", clear: 4, mode: "normal", mirror: false },
    })).resolves.toMatchObject({ solutionCount: 1, covered: 1, total: 1, failed: 0 });
  });

  it("accepts the same colored solution in five-line compatibility mode", async () => {
    await expect(runBatchWorkerRequest({
      kind: "cover",
      input: { sourceFumen: ZIS_SOLUTION, pattern: "ZIS", clear: 5, mode: "normal", mirror: false },
    })).resolves.toMatchObject({ covered: 1, total: 1, failed: 0 });
  });
});
