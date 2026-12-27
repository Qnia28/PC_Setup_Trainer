import { WorkerClient } from "./worker-client.mjs";

export { WorkerClient };

export const createPcWorker = (): Worker => new Worker(
  new URL("./pc.worker.mjs", import.meta.url),
  { type: "module" },
);

export function createPcWorkerClient(): WorkerClient {
  return new WorkerClient(createPcWorker);
}
