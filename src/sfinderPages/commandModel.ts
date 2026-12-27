import { decoder, encoder, Field, type Page } from "tetris-fumen";
import type { QualityMode, SizeSolver } from "../solver/pc-worker-runtime.mjs";
import {
  COMMAND_FIELD_MAX_HEIGHT,
  COMMAND_FIELD_WIDTH,
  type CommandField,
} from "./commandCanvas";
import type { SfinderCommandId } from "./commands";

export { formatCalculationDuration } from "../solver/formatDuration";

export type CommandClear = 2 | 3 | 4 | 5 | 6;
export type CommandLineGroup = "2-4" | "5-6";
export type CommandQualityMode = Extract<QualityMode, "bounded" | "optimal">;
export const PER_SAVE_RESULT_ORDER = "TILJOSZ";

export interface PerSavePageGroup {
  piece: string;
  label: string;
  pages: Page[];
}

export interface SavesOutcomeRow {
  key: string;
  label: string;
  expression: string | null;
  success: number;
  total: number;
  failed: number;
  percent: number;
  failedQueues: string[];
}

export interface SavesOutcomeGroup {
  kind: "all" | "wanted";
  title: string;
  rows: SavesOutcomeRow[];
}

export function isMinimalsCommand(commandId: string): boolean {
  return commandId === "minimals" || commandId === "per_save_minimals";
}

export function defaultQualityMode(commandId: string): CommandQualityMode {
  return commandId === "per_save_minimals" ? "optimal" : "bounded";
}

export interface CommandOptions {
  wantedSave: string;
  title: string;
  sizeSolver: SizeSolver;
  quality: CommandQualityMode;
  mirror: boolean;
  blueGarbage: boolean;
}

// The solver Workers reject input keys that the command does not take.
export function commandWorkerOptions(
  commandId: SfinderCommandId,
  { wantedSave, title, sizeSolver, quality, mirror, blueGarbage }: CommandOptions,
): Partial<CommandOptions> & { mode?: "normal" } {
  switch (commandId) {
    case "chance": return {};
    case "saves": return { wantedSave };
    case "minimals": return { wantedSave, sizeSolver, quality };
    case "per_save_minimals": return { title, sizeSolver, quality };
    case "cover": return { mode: "normal", mirror };
    case "congruent_cover": return { mode: "normal", mirror, blueGarbage };
    case "congruent": return { blueGarbage };
  }
}

export function commandDisplayRows(group: CommandLineGroup): 4 | 6 {
  return group === "2-4" ? 4 : 6;
}

export function defaultClear(group: CommandLineGroup): 4 | 5 {
  return group === "2-4" ? 4 : 5;
}

export function commandClearOptions(group: CommandLineGroup): readonly CommandClear[] {
  return group === "2-4" ? [2, 3, 4] : [5, 6];
}

export function normalizeSfinderQueuePattern(pattern: string): string {
  return pattern.trim().replace(/\{([^{}]*)\}/g, (_constraint, rules: string) => {
    const normalizedRules = rules.trim().replace(
      /([TILJSZO])\s*[<>]\s*([TILJSZO])/gi,
      (_rule, earlier: string, later: string) => `${earlier.toUpperCase()}<${later.toUpperCase()}`,
    );
    return `{${normalizedRules}}`;
  });
}

export function formatRatioPercentage(ratio: number): string {
  const percent = ratio * 100;
  return `${Number.isInteger(percent) ? percent : percent.toFixed(2)}%`;
}

export function formatOutcomePercentage(percent: number, total: unknown): string {
  return total === 0 || !Number.isFinite(percent) ? "N/A" : `${Number.isInteger(percent) ? percent : percent.toFixed(2)}%`;
}

function resultRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

function resultNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function resultStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function wantedOutcomeRow(value: unknown, index: number): SavesOutcomeRow | null {
  const record = resultRecord(value);
  if (!record || typeof record.saveExpression !== "string") return null;
  const success = resultNumber(record.success);
  const total = resultNumber(record.total);
  const percent = resultNumber(record.percent);
  if (success === null || total === null || percent === null) return null;
  const label = typeof record.saveLabel === "string" && record.saveLabel
    ? record.saveLabel
    : typeof record.saveAlias === "string" && record.saveAlias
      ? record.saveAlias
      : record.saveExpression;
  return {
    key: `wanted-${index}-${record.saveExpression}`,
    label,
    expression: record.saveExpression,
    success,
    total,
    failed: resultNumber(record.failed) ?? Math.max(0, total - success),
    percent,
    failedQueues: resultStrings(record.failedQueues),
  };
}

export function savesOutcomeGroup(result: Record<string, unknown>): SavesOutcomeGroup | null {
  if (Array.isArray(result.wantedSaveResults)) {
    const rows = result.wantedSaveResults.flatMap((value, index) => {
      const row = wantedOutcomeRow(value, index);
      return row ? [row] : [];
    });
    return rows.length ? { kind: "wanted", title: "Wanted save results", rows } : null;
  }

  if (Array.isArray(result.saveResults)) {
    const rows = result.saveResults.flatMap((value, index): SavesOutcomeRow[] => {
      const record = resultRecord(value);
      if (!record || typeof record.save !== "string") return [];
      const success = resultNumber(record.success);
      const total = resultNumber(record.total);
      const percent = resultNumber(record.percent);
      if (success === null || total === null || percent === null) return [];
      return [{
        key: `save-${index}-${record.save || "none"}`,
        label: record.save ? `Save ${record.save}` : "Save none",
        expression: null,
        success,
        total,
        failed: Math.max(0, total - success),
        percent,
        failedQueues: [],
      }];
    });
    return rows.length ? { kind: "all", title: "All save outcomes", rows } : null;
  }

  const single = wantedOutcomeRow(result, 0);
  return single ? { kind: "wanted", title: "Wanted save result", rows: [single] } : null;
}

export function groupPerSavePages(pages: readonly Page[]): PerSavePageGroup[] {
  const byPiece = new Map([...PER_SAVE_RESULT_ORDER].map((piece) => [piece, [] as Page[]]));
  for (const page of pages) {
    const piece = page.comment.match(/\bSave ([TILJOSZ])\b/i)?.[1]?.toUpperCase();
    if (piece) byPiece.get(piece)?.push(page);
  }
  return [...PER_SAVE_RESULT_ORDER].flatMap((piece) => {
    const savedPages = byPiece.get(piece) ?? [];
    return savedPages.length ? [{ piece, label: `Save ${piece}`, pages: savedPages }] : [];
  });
}

export function extractFumenCode(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const direct = trimmed.match(/v11[05]@[A-Za-z0-9+/?]+/)?.[0];
  if (direct) return direct;
  try {
    const url = new URL(trimmed);
    return url.searchParams.get("d")
      ?? new URLSearchParams(url.hash.replace(/^#\??/, "")).get("d")
      ?? trimmed;
  } catch {
    return trimmed;
  }
}

function validateDisplayHeight(page: Page, displayRows: 4 | 6): void {
  for (let y = displayRows; y <= 22; y += 1) {
    for (let x = 0; x < COMMAND_FIELD_WIDTH; x += 1) {
      if (page.field.at(x, y) !== "_") {
        throw new Error(`The ${displayRows}-row input board cannot contain blocks above row ${displayRows}.`);
      }
    }
  }
}

export function fieldFromFumen(value: string, displayRows: 4 | 6): CommandField {
  const code = extractFumenCode(value);
  if (!code) throw new Error("Enter a Fumen code or URL first.");
  const page = decoder.decode(code)[0];
  if (!page) throw new Error("The Fumen contains no field page.");
  validateDisplayHeight(page, displayRows);
  const displayField = page.field.copy();
  if (page.operation) displayField.fill(page.operation, true);
  return Array.from({ length: COMMAND_FIELD_MAX_HEIGHT }, (_, y) =>
    Array.from(
      { length: COMMAND_FIELD_WIDTH },
      (_, x) => {
        if (y >= displayRows) return null;
        const cell = displayField.at(x, y);
        return cell === "_" ? null : cell;
      },
    ));
}

function fieldPage(field: CommandField, clear: CommandClear) {
  if (field.slice(clear).some((row) => row.some((cell) => cell !== null))) {
    throw new Error(`Static field contains blocks above the ${clear}L calculation boundary.`);
  }
  const fumenField = Field.create();
  for (let y = 0; y < clear; y += 1) {
    for (let x = 0; x < COMMAND_FIELD_WIDTH; x += 1) {
      const cell = field[y]?.[x];
      if (cell) fumenField.set(x, y, cell);
    }
  }
  return { field: fumenField, flags: { colorize: true } };
}

export function normalizeCommandSource(input: {
  fumen: string;
  field: CommandField;
  clear: CommandClear;
  displayRows: 4 | 6;
}): string {
  const code = extractFumenCode(input.fumen);
  if (!code) return encoder.encode([fieldPage(input.field, input.clear)]);
  const pages = decoder.decode(code);
  if (!pages.length) throw new Error("The Fumen contains no field page.");
  // Preserve operation histories and transient roofs for the engine's history rules.
  if (!pages.some((page) => page.operation)) {
    for (const page of pages) {
      for (let y = input.clear; y <= 22; y += 1) {
        for (let x = 0; x < COMMAND_FIELD_WIDTH; x += 1) {
          if (page.field.at(x, y) !== "_") {
            throw new Error(`Static field contains blocks above the ${input.clear}L calculation boundary.`);
          }
        }
      }
    }
  }
  return code;
}

export function occupiedCalculationCells(field: CommandField, clear: CommandClear): number {
  let count = 0;
  for (let y = 0; y < clear; y += 1) {
    for (let x = 0; x < COMMAND_FIELD_WIDTH; x += 1) if (field[y]?.[x]) count += 1;
  }
  return count;
}
