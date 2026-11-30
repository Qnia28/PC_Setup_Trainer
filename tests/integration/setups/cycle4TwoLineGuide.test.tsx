import { afterEach, expect, it, vi } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import App from "../../../src/App";
import { practiceLinkSearch } from "../../../src/practice/session";
import { drawBoard } from "../../../src/render/canvas";
import { querySetupsStagedCooperative } from "../../../src/setups/cooperativeQuery";
import type { RecommendationWorkerCommand, RecommendationWorkerMessage } from "../../../src/setups/recommendationWorkerProtocol";

vi.mock("../../../src/setups/registry/promoted", async (load) => {
  const original = await load<typeof import("../../../src/setups/registry/promoted")>();
  const registry = original.promotedRegistry().map((bundle) =>
    bundle.kind === "cycle4-duplicate" && bundle.route.classKey === "IJLOO"
      ? { ...bundle, active: true, policy: { ...bundle.policy, entries: bundle.policy.entries.filter(
        ({ sourceOrder }) => sourceOrder === 15) } }
      : bundle);
  return { ...original, promotedRegistry: () => registry };
});

vi.mock("../../../src/render/canvas", async (load) => ({
  ...await load<typeof import("../../../src/render/canvas")>(),
  drawBoard: vi.fn(),
}));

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

it("requires a manual selection and never draws the static 2L reference on the live board", async () => {
  const window = Object.assign(new EventTarget(), {
    matchMedia: () => ({ matches: false }),
    closest: () => null,
    location: { pathname: "/practice", search: practiceLinkSearch({ expression: "OIJLO/TIJLOSZ", seed: "2l" }) },
    history: { replaceState() {} },
  });
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("Worker", TestRecommendationWorker);
  const boardCanvas = {};
  await act(async () => {
    tree = create(<App mode="practice" />, {
      createNodeMock: ({ props }) => props.className === "board-canvas" ? boardCanvas : null,
    });
  });

  const root = tree!.root;
  expect(root.findAllByProps({ className: "setup-preview" })).toHaveLength(0);
  const option = root.findAllByType("button").find(button => String(button.children[0]).includes("2L → Cycle 1"))!;
  expect(option.props.className).not.toBe("selected");
  await act(async () => { option.props.onClick(); });
  expect(option.props.className).toBe("selected");
  expect(root.findByProps({ className: "setup-meta" }).children.join("")).toBe("2L 100%");
  const preview = root.findByProps({ className: "setup-preview" }).props["aria-label"];
  expect(drawBoard).toHaveBeenLastCalledWith(boardCanvas, expect.any(Object), null, false);

  await act(async () => {
    window.dispatchEvent(Object.assign(new Event("keydown"), { code: "Space" }));
    window.dispatchEvent(Object.assign(new Event("keyup"), { code: "Space" }));
  });
  expect(root.findByProps({ className: "setup-preview" }).props["aria-label"]).toBe(preview);
  expect(drawBoard).toHaveBeenLastCalledWith(boardCanvas,
    expect.objectContaining({ run: expect.objectContaining({ piecesLockedSinceLastPc: 1 }) }), null, false);
});
