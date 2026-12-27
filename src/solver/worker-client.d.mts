export type WorkerFactory = () => Worker;

export interface WorkerProgressEvent {
  phase: string;
  detail?: unknown;
}

export interface WorkerRequestOptions {
  signal?: AbortSignal;
  onProgress?: (event: WorkerProgressEvent) => void;
}

export class WorkerClient {
  constructor(factory: WorkerFactory);
  request<T>(kind: string, input: unknown, options?: WorkerRequestOptions): Promise<T>;
  cancel(): void;
  dispose(): void;
}
