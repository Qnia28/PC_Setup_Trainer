import { afterEach, expect, it, vi } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import App from "../../../src/App";
import { practiceLinkSearch } from "../../../src/practice/session";
import { drawBoard, visibleSetupShadowCells } from "../../../src/render/canvas";
import { querySetupsStagedCooperative } from "../../../src/setups/cooperativeQuery";
import type { RecommendationWorkerCommand, RecommendationWorkerMessage } from "../../../src/setups/recommendationWorkerProtocol";

vi.mock("../../../src/render/canvas", async (load) => ({
  ...await load<typeof import("../../../src/render/canvas")>(),
  drawBoard: vi.fn(),
}));

class TestRecommendationWorker {
  onmessage: ((event: { data: RecommendationWorkerMessage }) => void) | null = null;
  postMessage(command: RecommendationWorkerCommand) {
    if (command.type !== "recommend") return;
    void querySetupsStagedCooperative(command.query, { onNode() {} }, (stage) =>
      this.onmessage?.({ data: { ...stage, type: "stage", requestId: command.requestId } }), command.registry);
  }
  terminate() {}
}

let tree: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => { tree?.unmount(); });
  tree = undefined;
  vi.unstubAllGlobals();
});

it("restores the original setup shadow on undo and enters Solve Phase after rebuilding", async () => {
  const window = Object.assign(new EventTarget(), {
    matchMedia: () => ({ matches: false }),
    closest: () => null,
    location: { pathname: "/practice", search: practiceLinkSearch({ expression: "JTILZ/OIJLSTZ", seed: "line-clear" }) },
    history: { replaceState() {} },
  });
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("Worker", TestRecommendationWorker);
  await act(async () => {
    tree = create(<App mode="practice" />, {
      createNodeMock: ({ props }) => props.className === "board-canvas" ? {} : null,
    });
  });

  const root = tree!.root;
  const heading = () => root.findByProps({ className: "guide-heading" }).findByType("h2").children.join("");
  const select = root.findAllByType("button").find((button) => button.children.includes("3L-Specific Setup"));
  if (select) await act(async () => { select.props.onClick(); });
  expect(vi.mocked(drawBoard).mock.lastCall?.[2]?.id).toBe("cycle4-no-osoz-004-f000");

  const play = (...codes: string[]) => act(async () => {
    for (const code of codes) {
      const ctrlKey = code.startsWith("Ctrl+");
      const key = ctrlKey ? code.slice(5) : code;
      window.dispatchEvent(Object.assign(new Event("keydown"), { code: key, ctrlKey }));
      window.dispatchEvent(Object.assign(new Event("keyup"), { code: key }));
    }
  });
  const shadow = (lines: number) => {
    const [, state, setup, showGuide] = vi.mocked(drawBoard).mock.lastCall!;
    expect(showGuide).toBe(true);
    expect(state.run.linesSinceLastPc).toBe(lines);
    return visibleSetupShadowCells(state, setup!);
  };

  await play("KeyC", "ArrowLeft", "ArrowLeft", "ArrowLeft", "Space", "Space");
  const before = shadow(0);
  expect(before).toHaveLength(8);
  const clear = () => play("ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "Space");
  await clear();
  expect(shadow(1)).toEqual(expect.arrayContaining([
    { cell: { x: 8, y: 0 }, piece: "Z" },
    { cell: { x: 8, y: 1 }, piece: "Z" },
    { cell: { x: 9, y: 1 }, piece: "Z" },
    { cell: { x: 9, y: 2 }, piece: "Z" },
  ]));
  expect(shadow(1)).toHaveLength(4);
  expect(heading()).not.toBe("Solve Phase");

  await play("Ctrl+KeyZ");
  expect(shadow(0)).toEqual(before);
  await clear();
  await play("ArrowUp", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "Space");
  expect(heading()).toBe("Solve Phase");
  expect(vi.mocked(drawBoard).mock.lastCall?.[3]).toBe(false);
});
