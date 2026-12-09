export interface BatchWorkerRuntimeRequest {
  kind: "warmup" | "cover" | "coverpercent" | "congruent" | "congruentcover";
  input: Record<string, unknown>;
}

export type WorkerProgressEmitter = (phase: string, detail?: unknown) => void;

export function runBatchWorkerRequest(request: BatchWorkerRuntimeRequest, emitProgress?: WorkerProgressEmitter | null): Promise<unknown>;
