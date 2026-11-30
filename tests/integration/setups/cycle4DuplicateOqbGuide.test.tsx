import { afterEach, expect, it, vi } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import App from "../../../src/App";
import { practiceLinkSearch } from "../../../src/practice/session";
import { querySetupsStagedCooperative } from "../../../src/setups/cooperativeQuery";
import type { RecommendationWorkerCommand, RecommendationWorkerMessage } from "../../../src/setups/recommendationWorkerProtocol";

vi.mock("../../../src/practice/session", async (load) => {
  const original = await load<typeof import("../../../src/practice/session")>();
  return { ...original, createPracticeStart: (...args: Parameters<typeof original.createPracticeStart>) => {
    const start = original.createPracticeStart(...args);
    const { hold, bag } = start.state;
    // The public practice editor starts Cycle 4 with occupied HOLD. Exercise the
    // game-supported empty start on the shared App using the same five pieces.
    return { ...start, state: { ...start.state, hold: null, bag: { ...bag, queue: [hold!, ...bag.queue] } } };
  } };
});

vi.mock("../../../src/setups/registry/promoted", async (load) => {
  const original = await load<typeof import("../../../src/setups/registry/promoted")>();
  const registry = original.promotedRegistry().map((bundle) =>
    bundle.kind === "cycle4-duplicate" && bundle.route.classKey === "IOOST"
      ? { ...bundle, active: true, policy: { ...bundle.policy, entries: bundle.policy.entries.filter(
        ({ sourceOrder }) => sourceOrder === 3) } }
      : bundle);
  return { ...original, promotedRegistry: () => registry };
});

class TestRecommendationWorker {
  onmessage: ((event: { data: RecommendationWorkerMessage }) => void) | null = null;
  postMessage(command: RecommendationWorkerCommand) {
    if (command.type !== "recommend") return;
    void querySetupsStagedCooperative(command.query, { onNode() {} }, (result) =>
      this.onmessage?.({ data: { ...result, type: "stage", requestId: command.requestId } }), command.registry);
  }
  terminate() {}
}

let tree: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => { tree?.unmount(); });
  tree = undefined;
  vi.unstubAllGlobals();
});

it("keeps the opener guide through pending and replaces it on HOLD without a second drop", async () => {
  const window = Object.assign(new EventTarget(), {
    matchMedia: () => ({ matches: false }),
    closest: () => null,
    location: { pathname: "/practice", search: practiceLinkSearch({ expression: "OOIST/TOIJLZS", seed: "oqb" }) },
    history: { replaceState() {} },
  });
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("Worker", TestRecommendationWorker);
  await act(async () => { tree = create(<App mode="practice" />); });

  const instruction = () => tree!.root.findAllByProps({ className: "policy-note" }).flatMap(({ children }) => children);
  const preview = () => tree!.root.findByProps({ className: "setup-preview" }).props["aria-label"];
  const key = (code: string, ctrlKey = false) => act(async () => {
    window.dispatchEvent(Object.assign(new Event("keydown"), { code, ctrlKey }));
    window.dispatchEvent(Object.assign(new Event("keyup"), { code }));
  });
  const original = preview();
  const dropOpener = async () => {
    for (let move = 0; move < 4; move++) await key("ArrowLeft");
    await key("Space");
    expect(preview()).toBe(original);
    expect(instruction()).toContain("Waiting for the following three pieces");
  };
  await dropOpener();
  await key("KeyC");
  expect(instruction()).toContain("Continue with the shown OQB solution.");
  expect(preview()).not.toBe(original);
  await key("KeyZ", true);
  expect(instruction()).toEqual([]);
  expect(preview()).toBe(original);
  await dropOpener();
  await key("KeyR");
  expect(instruction()).toEqual([]);
  expect(preview()).toBe(original);
});
