import { describe, expect, it } from "vitest";
import { decoder, encoder, Field } from "tetris-fumen";
import { createEmptyCommandField } from "./commandCanvas";
import {
  commandDisplayRows,
  commandClearOptions,
  commandWorkerOptions,
  defaultQualityMode,
  defaultClear,
  formatCalculationDuration,
  formatRatioPercentage,
  formatOutcomePercentage,
  groupPerSavePages,
  fieldFromFumen,
  normalizeCommandSource,
  normalizeSfinderQueuePattern,
  occupiedCalculationCells,
  savesOutcomeGroup,
} from "./commandModel";

describe("sfinder command line groups", () => {
  it("defaults Minimals to bounded and Per-save minimals to optimal quality", () => {
    expect(defaultQualityMode("minimals")).toBe("bounded");
    expect(defaultQualityMode("per_save_minimals")).toBe("optimal");
  });

  it("sends each command only the options it takes", () => {
    const options = {
      wantedSave: "T", title: "Title", sizeSolver: "rust", quality: "optimal", mirror: true, blueGarbage: true,
    } as const;
    expect(commandWorkerOptions("chance", options)).toEqual({});
    expect(commandWorkerOptions("saves", options)).toEqual({ wantedSave: "T" });
    expect(commandWorkerOptions("minimals", options)).toEqual({ wantedSave: "T", sizeSolver: "rust", quality: "optimal" });
    expect(commandWorkerOptions("per_save_minimals", options)).toEqual({ title: "Title", sizeSolver: "rust", quality: "optimal" });
    expect(commandWorkerOptions("cover", options)).toEqual({ mode: "normal", mirror: true });
    expect(commandWorkerOptions("congruent_cover", options)).toEqual({ mode: "normal", mirror: true, blueGarbage: true });
    expect(commandWorkerOptions("congruent", options)).toEqual({ blueGarbage: true });
  });

  it("keeps fixed 4-row and 6-row boards with 4L and 5L defaults", () => {
    expect(commandDisplayRows("2-4")).toBe(4);
    expect(commandClearOptions("2-4")).toEqual([2, 3, 4]);
    expect(defaultClear("2-4")).toBe(4);
    expect(commandDisplayRows("5-6")).toBe(6);
    expect(commandClearOptions("5-6")).toEqual([5, 6]);
    expect(defaultClear("5-6")).toBe(5);
  });

  it("formats completed calculation time in milliseconds below ten seconds and seconds above it", () => {
    expect(formatCalculationDuration(0)).toBe("0 ms");
    expect(formatCalculationDuration(9_999)).toBe("9999 ms");
    expect(formatCalculationDuration(10_000)).toBe("10.0 s");
    expect(formatCalculationDuration(10_549)).toBe("10.5 s");
    expect(formatCalculationDuration(61_234)).toBe("61.2 s");
  });

  it("formats ratio values as percentages", () => {
    expect(formatRatioPercentage(0)).toBe("0%");
    expect(formatRatioPercentage(0.9523809524)).toBe("95.24%");
    expect(formatRatioPercentage(1)).toBe("100%");
  });

  it("maps Saves ALL output without collapsing exact save strings", () => {
    expect(savesOutcomeGroup({
      success: 1008,
      total: 1008,
      saveResults: [
        { save: "TTILSZ", success: 20, total: 1008, percent: 1.984126984 },
        { save: "TILJSZ", success: 288, total: 1008, percent: 28.571428571 },
      ],
    })).toEqual({
      kind: "all",
      title: "All save outcomes",
      rows: [
        expect.objectContaining({ label: "Save TTILSZ", success: 20, total: 1008, failed: 988 }),
        expect.objectContaining({ label: "Save TILJSZ", success: 288, total: 1008, failed: 720 }),
      ],
    });
  });

  it("keeps Saves multi-expression order, aliases, and failed queues", () => {
    const group = savesOutcomeGroup({
      total: 1008,
      wantedSaveResults: [
        { saveExpression: "^T", saveLabel: "^T", success: 288, total: 1008, failed: 720, percent: 28.5714, failedQueues: ["A"] },
        { saveExpression: "TT", saveAlias: "T>X", saveLabel: "T>X", success: 152, total: 1008, failed: 856, percent: 15.0793, failedQueues: ["B"] },
      ],
    });

    expect(group?.kind).toBe("wanted");
    expect(group?.rows.map(({ label, expression, success, failedQueues }) => ({ label, expression, success, failedQueues }))).toEqual([
      { label: "^T", expression: "^T", success: 288, failedQueues: ["A"] },
      { label: "T>X", expression: "TT", success: 152, failedQueues: ["B"] },
    ]);
  });

  it("normalizes SFinder bag-order constraints while preserving the visible expression", () => {
    expect(normalizeSfinderQueuePattern(" *!{O>T} ")).toBe("*!{O<T}");
    expect(normalizeSfinderQueuePattern("T,*p6{ O > T, L>S }")).toBe("T,*p6{O<T, L<S}");
    expect(normalizeSfinderQueuePattern("[OT]!{O<T};[SZ]!{S>Z}")).toBe("[OT]!{O<T};[SZ]!{S<Z}");
  });

  it("groups per-save pages by saved piece in PC Solver display order", () => {
    const pages = decoder.decode(encoder.encode([
      { field: Field.create(), comment: "Save Z (50.00%)" },
      { field: Field.create(), comment: "☆ Save T" },
      { field: Field.create(), comment: "Save Z (50.00%)" },
      { field: Field.create(), comment: "Save O (25.00%)" },
    ]));

    expect(groupPerSavePages(pages).map(({ piece, label, pages: savedPages }) => ({
      piece,
      label,
      count: savedPages.length,
    }))).toEqual([
      { piece: "T", label: "Save T", count: 1 },
      { piece: "O", label: "Save O", count: 1 },
      { piece: "Z", label: "Save Z", count: 2 },
    ]);
  });

  it("rejects the top displayed row when a 6-row board targets 5 lines", () => {
    const field = createEmptyCommandField();
    field[0]![0] = "X";
    field[4]![1] = "X";
    field[5]![2] = "X";

    expect(() => normalizeCommandSource({ fumen: "", field, clear: 5, displayRows: 6 })).toThrow("above the 5L");
  });

  it("rejects displayed blocks above a 2-line target", () => {
    const field = createEmptyCommandField();
    field[0]![0] = "X";
    field[1]![1] = "X";
    field[2]![2] = "X";
    field[3]![3] = "X";

    expect(() => normalizeCommandSource({ fumen: "", field, clear: 2, displayRows: 4 })).toThrow("above the 2L");
  });

  it("rejects colored static Fumen above the target instead of cropping", () => {
    const field = Field.create();
    field.set(0, 0, "T");
    field.set(1, 4, "I");
    field.set(2, 5, "O");
    const source = encoder.encode([{ field, flags: { colorize: true } }]);

    expect(() => normalizeCommandSource({
      fumen: source,
      field: createEmptyCommandField(),
      clear: 5,
      displayRows: 6,
    })).toThrow("above the 5L");
  });

  it("preserves operation histories including transient upper fields", () => {
    const field = Field.create();
    field.set(0, 5, "X");
    const source = encoder.encode([{ field, operation: { type: "O", rotation: "spawn", x: 4, y: 0 } }]);
    expect(normalizeCommandSource({ fumen: source, field: createEmptyCommandField(), clear: 4, displayRows: 4 })).toBe(source);
  });

  it("distinguishes empty-domain rates from genuine zero success", () => {
    expect(formatOutcomePercentage(0, 0)).toBe("N/A");
    expect(formatOutcomePercentage(0, 7)).toBe("0%");
    expect(formatOutcomePercentage(Number.NaN, 7)).toBe("N/A");
    expect(formatOutcomePercentage(50, 2)).toBe("50%");
  });

  it("preserves drawn colors when encoding a command field", () => {
    const field = createEmptyCommandField();
    field[0]![0] = "T";
    field[0]![1] = "O";
    field[1]![2] = "I";
    field[1]![3] = "X";

    const page = decoder.decode(normalizeCommandSource({
      fumen: "",
      field,
      clear: 4,
      displayRows: 4,
    }))[0]!;

    expect(page.field.at(0, 0)).toBe("T");
    expect(page.field.at(1, 0)).toBe("O");
    expect(page.field.at(2, 1)).toBe("I");
    expect(page.field.at(3, 1)).toBe("X");
    expect(occupiedCalculationCells(field, 4)).toBe(4);
  });

  it("keeps colored Fumen cells in the editable command field", () => {
    const sourceField = Field.create();
    sourceField.set(0, 0, "T");
    sourceField.set(1, 0, "O");
    sourceField.set(2, 1, "J");
    sourceField.set(3, 1, "X");
    const source = encoder.encode([{ field: sourceField, flags: { colorize: true } }]);

    const field = fieldFromFumen(source, 4);

    expect(field[0]!.slice(0, 4)).toEqual(["T", "O", null, null]);
    expect(field[1]!.slice(0, 4)).toEqual([null, null, "J", "X"]);
  });
});
