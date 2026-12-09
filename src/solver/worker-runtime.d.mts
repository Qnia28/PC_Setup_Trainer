export type SolverPrimary = "auto" | "rust" | "highs" | "ortools";
export type SolverSecondary = "auto" | "quality" | "2x2" | "nocpsat" | "integrated" | "threshold" | "cpsat";

export interface WorkerRuntimeRequest {
  kind: "warmup" | "chance" | "saves" | "minimals" | "per-save-minimals" | "per-save-all" | "solve-one" | "solve-all";
  input: {
    sourceFumen?: string;
    pattern?: string;
    clear?: 2 | 3 | 4 | 5 | 6;
    useHold?: boolean;
    title?: string;
    wantedSave?: string | string[];
    primary?: SolverPrimary;
    secondary?: SolverSecondary;
    secondaryWorkers?: "auto" | 0 | 1 | 2 | 3 | 4;
    fastStateBudget?: number;
    fastPreviewBudget?: number;
    fastGraceBudget?: number;
    fastDiagnostics?: false | "timing" | "trace";
    outputMode?: "queues" | "count";
  };
}

export const MAX_RETAINED_SOLVER_MEMORY_BYTES: number;
export function retainedSolverMemoryBytes(): number;
export function exceedsSolverWorkerMemoryLimit(memoryBytes: number): boolean;
export function shouldRecycleSolverWorker(): boolean;
export function resultUsedHiGHS(value: unknown): boolean;
export function shouldRecycleSolverWorkerAfterResult(value: unknown): boolean;
export function shouldRecycleSolverWorkerAfterError(requestKind: WorkerRuntimeRequest["kind"]): boolean;
export type WorkerProgressEmitter = (phase: string, detail?: unknown) => void;

export function runWorkerRequest(request: WorkerRuntimeRequest, emitProgress?: WorkerProgressEmitter | null): Promise<unknown>;
