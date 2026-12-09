import { describe, expect, it } from "vitest";
import { SolverWorkerClient } from "../../../src/solver/worker-client.mjs";

interface WorkerRequestMessage {
  id: number;
  kind: string;
  input: unknown;
  progress?: true;
}

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  readonly requests: WorkerRequestMessage[] = [];
  terminated = false;

  postMessage(message: WorkerRequestMessage): void {
    this.requests.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  send(data: Record<string, unknown>): void {
    const request = this.requests.at(-1);
    if (!request) throw new Error("No request to answer.");
    this.onmessage?.({ data: { id: request.id, ...data } } as MessageEvent);
  }

  respond(value: unknown, recycle = false): void {
    this.send({ type: "result", value, recycle });
  }

  fail(message: string, recycle = false): void {
    this.send({ type: "error", error: { name: "Error", message }, recycle });
  }
}

function clientHarness(): { client: SolverWorkerClient; workers: FakeWorker[] } {
  const workers: FakeWorker[] = [];
  const client = new SolverWorkerClient(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker as unknown as Worker;
  });
  return { client, workers };
}

describe("SolverWorkerClient lifecycle", () => {
  it("keeps an idle Worker across cancellation and later requests", async () => {
    const { client, workers } = clientHarness();
    const firstWorker = workers[0]!;
    const first = client.request<string>("solve-one", { queue: "TILJO" });
    firstWorker.respond("first");
    await expect(first).resolves.toBe("first");

    client.cancel();
    expect(firstWorker.terminated).toBe(false);

    const second = client.request<string>("solve-one", { queue: "OJLIT" });
    expect(workers).toHaveLength(1);
    firstWorker.respond("second");
    await expect(second).resolves.toBe("second");
    client.dispose();
  });

  it("terminates an active cancelled Worker and lazily creates its replacement", async () => {
    const { client, workers } = clientHarness();
    const firstWorker = workers[0]!;
    const first = client.request<string>("solve-one", { queue: "TILJO" });
    const rejected = expect(first).rejects.toMatchObject({ name: "AbortError" });
    client.cancel();
    await rejected;
    expect(firstWorker.terminated).toBe(true);
    expect(workers).toHaveLength(1);

    const second = client.request<string>("solve-one", { queue: "OJLIT" });
    expect(workers).toHaveLength(2);
    workers[1]!.respond("second");
    await expect(second).resolves.toBe("second");
    client.dispose();
  });

  it("recycles an over-limit Worker only after returning its completed result", async () => {
    const { client, workers } = clientHarness();
    const firstWorker = workers[0]!;
    const first = client.request<string>("per-save-minimals", { queue: "TILJOSZ" });
    firstWorker.respond("complete", true);
    await expect(first).resolves.toBe("complete");
    expect(firstWorker.terminated).toBe(true);

    const second = client.request<string>("per-save-minimals", { queue: "ZSOJLIT" });
    expect(workers).toHaveLength(2);
    workers[1]!.respond("next");
    await expect(second).resolves.toBe("next");
    client.dispose();
  });

  it("recycles a Worker when the runtime explicitly requests it after an error", async () => {
    const { client, workers } = clientHarness();
    const firstWorker = workers[0]!;
    const first = client.request("minimals", { pattern: "*p7" });
    firstWorker.fail("HiGHS load failed", true);
    await expect(first).rejects.toThrow("HiGHS load failed");
    expect(firstWorker.terminated).toBe(true);

    const second = client.request<string>("minimals", { pattern: "*p7" });
    expect(workers).toHaveLength(2);
    workers[1]!.respond("recovered");
    await expect(second).resolves.toBe("recovered");
    client.dispose();
  });
});

describe("SolverWorkerClient protocol v2", () => {
  it("requests progress only with a callback and reports phases until the result", async () => {
    const { client, workers } = clientHarness();
    const worker = workers[0]!;
    const phases: unknown[] = [];
    const first = client.request<string>("chance", { pattern: "*p7" }, { onProgress: (event) => phases.push(event) });
    expect(worker.requests[0]).toMatchObject({ kind: "chance", progress: true });
    worker.send({ type: "progress", phase: "solver-ready", detail: { clear: 4 } });
    worker.send({ type: "progress", phase: "enumerate" });
    worker.respond("done");
    await expect(first).resolves.toBe("done");
    expect(phases).toEqual([{ phase: "solver-ready", detail: { clear: 4 } }, { phase: "enumerate", detail: undefined }]);

    const second = client.request<string>("chance", { pattern: "*p7" });
    expect(worker.requests[1]).not.toHaveProperty("progress");
    worker.respond("plain");
    await expect(second).resolves.toBe("plain");
    client.dispose();
  });

  it("keeps the request alive when the progress callback throws", async () => {
    const { client, workers } = clientHarness();
    const request = client.request<string>("chance", {}, { onProgress: () => { throw new Error("UI failure"); } });
    workers[0]!.send({ type: "progress", phase: "enumerate" });
    workers[0]!.respond("done");
    await expect(request).resolves.toBe("done");
    client.dispose();
  });

  it("rejects a non-function progress callback", async () => {
    const { client } = clientHarness();
    await expect(client.request("chance", {}, { onProgress: "phase" as unknown as () => void })).rejects.toBeInstanceOf(TypeError);
    client.dispose();
  });

  it("restores the error name, code and details", async () => {
    const { client, workers } = clientHarness();
    const request = client.request("minimals", {});
    workers[0]!.send({ type: "error", error: { name: "RangeError", message: "bad budget", code: "E_BUDGET", details: { field: "fastStateBudget" } } });
    await expect(request).rejects.toMatchObject({ name: "RangeError", message: "bad budget", code: "E_BUDGET", details: { field: "fastStateBudget" } });
    client.dispose();
  });

  it("treats an unknown message type as a fatal protocol error", async () => {
    const { client, workers } = clientHarness();
    const request = client.request("chance", {});
    workers[0]!.send({ ok: true, value: "v1" });
    await expect(request).rejects.toMatchObject({ name: "WorkerProtocolError" });
    expect(workers[0]!.terminated).toBe(true);
    client.dispose();
  });
});
