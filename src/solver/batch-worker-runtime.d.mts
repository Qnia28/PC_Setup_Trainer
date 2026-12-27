export interface BatchWorkerRequest {
  kind: "warmup" | "cover" | "cover-percent" | "congruent" | "congruent-cover";
  input: Record<string, unknown>;
}

export type WorkerProgressEmitter = (phase: string, detail?: unknown) => void;

export function runBatchWorkerRequest(request: BatchWorkerRequest, emitProgress?: WorkerProgressEmitter | null): Promise<unknown>;
