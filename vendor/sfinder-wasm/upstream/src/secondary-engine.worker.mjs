import { createMinCoverWasmSolver } from './wasm-backend.mjs';
import { runPersistentThreshold, runSecondaryEngine } from './secondary-engine-task.mjs';
import { attachWorkerEndpoint } from './worker-bridge.mjs';

// A ThresholdSlot sends `module` only with its first job and reuses this solver until it terminates the Worker.
let persistentSolver;

const send = await attachWorkerEndpoint(request => {
  if (!request.persistent) {
    let heartbeatSeq = 0;
    const onHeartbeat = event => send({ heartbeat: { seq: ++heartbeatSeq, ...event } });
    void runSecondaryEngine(request, send, undefined, onHeartbeat).then(send);
    return;
  }
  // Instantiation stays outside the job's error reply: a failure surfaces as a Worker error.
  if (request.module) persistentSolver = createMinCoverWasmSolver(new WebAssembly.Instance(request.module, {}).exports);
  send(runPersistentThreshold(persistentSolver, request.payload));
});
