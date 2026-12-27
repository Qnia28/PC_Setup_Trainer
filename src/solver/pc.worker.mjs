import { attachWorkerEndpoint, serializeWorkerError } from "../../vendor/sfinder-wasm/upstream/src/worker-bridge.mjs";
import {
  runPcWorkerRequest,
  shouldRecycleSolverWorkerAfterError,
  shouldRecycleSolverWorkerAfterResult,
} from "./pc-worker-runtime.mjs";

// Upstream attachRpcWorker plus QniaPC's `recycle` flag on terminal messages.
const send = await attachWorkerEndpoint(async (request) => {
  const { id } = request;
  const emitProgress = request.progress === true
    ? (phase, detail) => send({ id, type: "progress", phase, ...(detail ? { detail } : {}) })
    : null;
  try {
    const value = await runPcWorkerRequest(request, emitProgress);
    send({ id, type: "result", value, recycle: shouldRecycleSolverWorkerAfterResult(value) });
  } catch (error) {
    send({ id, type: "error", error: serializeWorkerError(error), recycle: shouldRecycleSolverWorkerAfterError(request.kind) });
  }
});
