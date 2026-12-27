import { WorkerClient } from "./worker-client.mjs";

export const createBatchWorker = (): Worker => new Worker(
  new URL("./batch.worker.mjs", import.meta.url),
  { type: "module" },
);

export function createBatchWorkerClient(): WorkerClient {
  return new WorkerClient(createBatchWorker);
}
