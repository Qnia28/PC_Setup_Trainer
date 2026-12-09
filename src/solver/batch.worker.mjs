import { attachRpcWorker } from "../../vendor/sfinder-wasm/upstream/src/worker-bridge.mjs";
import { runBatchWorkerRequest } from "./batch-worker-runtime.mjs";

await attachRpcWorker(runBatchWorkerRequest);
