import { isDeepStrictEqual } from "node:util";
import { expect, it } from "vitest";
import { PIECES, type Piece } from "../../engine/types";
import { evaluateSelectionPolicy } from "../policy";
import { convertStructured } from "../policy/convert/structured";
import { catalogForBundle } from "../registry/projection";
import { promotedRegistry } from "../registry/promoted";
import type { BundleOf } from "../registry/types";
import type { QueueView } from "../view/types";
import { evaluateStructuredAnnotation } from "./structuredAnnotation";

function prefixesThrough(length: number, parent: Piece[] = []): Piece[][] {
  if (parent.length === length) return [parent];
  return [parent, ...PIECES.filter((piece) => !parent.includes(piece))
    .flatMap((piece) => prefixesThrough(length, [...parent, piece]))];
}

it("matches legacy annotations for every promoted structured setup and observed prefix", () => {
  const bundles = promotedRegistry()
    .filter((bundle): bundle is BundleOf<"structured"> => bundle.kind === "structured");
  const prefixCache = new Map<number, Piece[][]>();
  const casesByCycle = new Map<number, { setups: number; comparisons: number }>();
  for (const bundle of bundles) {
    const { cycle, policy } = bundle;
    const catalog = catalogForBundle(bundle);
    const ir = convertStructured(bundle);
    const length = Math.max(0, ...(cycle === 2 || cycle === 3 ? policy?.selectionRules ?? [] : [])
      .filter(({ observation }) => observation.runtimeSource !== "visible-next-tail-after-precondition")
      .map(({ observation }) => observation.length));
    const prefixes = prefixCache.get(length) ?? prefixesThrough(length);
    prefixCache.set(length, prefixes);
    const windowsForPrefix = (prefix: Piece[] | undefined): QueueView["windows"] => (
      cycle === 3 ? { "new-bag": prefix } : { "following-bag": prefix }
    );
    const inputs: { prefix: Piece[] | undefined; windows: QueueView["windows"] }[] = [undefined, ...prefixes].flatMap((prefix) => [
      {
        prefix: cycle === 2 || cycle === 3 ? prefix : undefined,
        windows: { ...windowsForPrefix(prefix), hold: ["T"] } satisfies QueueView["windows"],
      },
      ...(cycle === 2 ? [{ prefix: undefined, windows: { "following-bag": prefix, hold: [] } }] : []),
    ]);
    if (cycle === 6) inputs.push({ prefix: undefined, windows: { "following-bag": ["T"], hold: ["I"] } });

    for (const setup of catalog) {
      for (const { prefix, windows } of inputs) {
        const actual = evaluateStructuredAnnotation(ir, setup, catalog, windows);
        const expected = evaluateSelectionPolicy(policy, setup, catalog, prefix);
        if (!isDeepStrictEqual(actual, expected)) {
          expect(actual, `${bundle.bundleId} / ${setup.id} / ${JSON.stringify(windows)}`).toStrictEqual(expected);
        }
      }
    }
    const counts = casesByCycle.get(cycle) ?? { setups: 0, comparisons: 0 };
    counts.setups += catalog.length;
    counts.comparisons += catalog.length * inputs.length;
    casesByCycle.set(cycle, counts);
  }
  expect(casesByCycle.get(2)?.comparisons).toBeGreaterThan(0);
  expect(casesByCycle.get(3)?.comparisons).toBeGreaterThan(0);
  expect(casesByCycle.get(6)?.comparisons).toBeGreaterThan(0);
  console.info(`Structured annotation (${bundles.length} routes): ${[...casesByCycle]
    .map(([cycle, { setups, comparisons }]) => `C${cycle}: ${setups} setups × route prefixes = ${comparisons}`)
    .join("; ")}`);
}, 60_000);
