import { Worker } from "node:worker_threads";
import { describe, expect, it } from "vitest";

const EMPTY_TWO_LINES = "v115@vhAAgH";
const ZIS_SOLUTION = "v115@ThR4BeBtCeR4zhBtKeAgH";

type WorkerMessage = { id: number; type: string; phase?: string; detail?: unknown; value?: unknown; error?: unknown; recycle?: boolean };

async function exchange(file: string, request: Record<string, unknown>): Promise<WorkerMessage[]> {
  const worker = new Worker(new URL(`../../../src/solver/${file}`, import.meta.url), { execArgv: [] });
  try {
    return await new Promise((resolve, reject) => {
      const messages: WorkerMessage[] = [];
      worker.on("message", (message: WorkerMessage) => {
        messages.push(message);
        if (message.type !== "progress") resolve(messages);
      });
      worker.once("error", reject);
      worker.postMessage(request);
    });
  } finally {
    await worker.terminate();
  }
}

describe("QniaPC Workers speak protocol v2", () => {
  it("streams PC progress and ends with a recycle-aware result", async () => {
    const messages = await exchange("pc.worker.mjs", {
      id: 1, kind: "chance", progress: true, input: { sourceFumen: EMPTY_TWO_LINES, pattern: "OOOOO", clear: 2 },
    });
    expect(messages).toContainEqual({ id: 1, type: "progress", phase: "solver-ready", detail: { clear: 2 } });
    expect(messages.at(-1)).toMatchObject({ id: 1, type: "result", value: { total: 1, success: 1 }, recycle: false });
  });

  it("sends no progress without the opt-in flag and serializes errors", async () => {
    const messages = await exchange("pc.worker.mjs", {
      id: 2, kind: "chance", input: { sourceFumen: EMPTY_TWO_LINES, pattern: " ", clear: 2 },
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ id: 2, type: "error", error: { message: "pattern is empty" }, recycle: false });
    expect(messages[0]!.error).not.toHaveProperty("stack");
  });

  it("streams batch progress through the upstream endpoint", async () => {
    const messages = await exchange("batch.worker.mjs", {
      id: 3, kind: "cover", progress: true, input: { sourceFumen: ZIS_SOLUTION, pattern: "ZIS", clear: 4, mode: "normal", mirror: false },
    });
    expect(messages.filter(({ type }) => type === "progress").map(({ phase }) => phase)).toContain("solve");
    expect(messages.at(-1)).toMatchObject({ id: 3, type: "result", value: { covered: 1, total: 1 } });
  });
});
