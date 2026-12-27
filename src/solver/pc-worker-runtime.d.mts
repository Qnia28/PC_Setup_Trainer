export type SizeSolver = "auto" | "rust" | "highs" | "cpsat";
export type QualityMode = "bounded" | "optimal" | "refine";
export type QualitySolver = "auto" | "rust" | "integrated" | "threshold" | "cpsat";

export interface QualityTuning {
  candidateCutoff?: number;
  slotCutoff?: number;
  highBudget?: number;
  lowBudget?: number;
  integratedBudget?: number;
  dominanceBudget?: number;
  thresholdBudget?: number;
  probeBudget?: number;
  probeFullBudget?: number;
  probeSeedBudget?: number;
  probeSlotCutoff?: number;
  probeHardSlotCutoff?: number;
}

export interface PcWorkerRequest {
  kind: "warmup" | "path" | "chance" | "saves" | "minimals" | "per-save-minimals" | "per-save-all" | "solve-one" | "solve-all";
  input: {
    sourceFumen?: string;
    pattern?: string;
    clear?: 2 | 3 | 4 | 5 | 6;
    useHold?: boolean;
    title?: string;
    wantedSave?: string | string[];
    sizeSolver?: SizeSolver;
    quality?: QualityMode;
    qualitySolver?: QualitySolver;
    qualityWorkers?: "auto" | 0 | 1 | 2 | 3 | 4;
    qualityTuning?: QualityTuning;
    telemetry?: false | "timing" | "trace";
    outputMode?: "queues" | "count";
  };
}

export const MAX_RETAINED_SOLVER_MEMORY_BYTES: number;
export function retainedSolverMemoryBytes(): number;
export function exceedsSolverWorkerMemoryLimit(memoryBytes: number): boolean;
export function shouldRecycleSolverWorker(): boolean;
export function resultUsedHiGHS(value: unknown): boolean;
export function shouldRecycleSolverWorkerAfterResult(value: unknown): boolean;
export function shouldRecycleSolverWorkerAfterError(requestKind: PcWorkerRequest["kind"]): boolean;
export type WorkerProgressEmitter = (phase: string, detail?: unknown) => void;

export function runPcWorkerRequest(request: PcWorkerRequest, emitProgress?: WorkerProgressEmitter | null): Promise<unknown>;
