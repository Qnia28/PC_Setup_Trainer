import { deepStrictEqual, strictEqual } from "node:assert";
import { it } from "vitest";
import type { Piece } from "../../../engine/types";
import { sortedSignature } from "../../core/pieces";
import {
  canonicalSetupGeometryId, canonicalSourceSetupId, isMirroredRuntimeVariant,
} from "../../core/setupIdentity";
import { cycle7QueueContext } from "../../cycle7Context";
import {
  cycle7QbCatalogForClass, cycle7QbClass, cycle7QbDisplayName, cycle7QbNextBag,
  cycle7QbPolicyEntryForSetup, cycle7QbRecommendationRank,
} from "../../cycle7QbCatalog";
import { mirrorSetup } from "../../mirror";
import { expandEquivalentPlacementVariants } from "../../placementVariants";
import { legacyRecommendationProgram, type SetupQuery } from "../../query";
import { promotedRegistry } from "../../registry/promoted";
import type { BundleOf } from "../../registry/types";
import { expandBoxSetups } from "../../rotation";
import { queueViewFor } from "../../view/queueView";
import { rankCycle7Qb } from "../cycle7QbRankers";
import { evaluateCondition, resolveWindow } from "../evaluateCondition";
import { convertCycle7Qb } from "./cycle7Qb";
import { cycle7Query, hasRequiredWindows, pieceSequences } from "./windowSamples.testUtils";

type Bundle = BundleOf<"cycle7-qb">;
const bundles = promotedRegistry().filter((bundle) => bundle.kind === "cycle7-qb");
const classes = ["LSZ", "JSZ", "ISZ", "OSZ"] as const;
const following = pieceSequences(4);

it.each(bundles)("Cycle 7 QB preserves ordered rank searches in every class and following-bag order", (bundle) => {
  const ir = convertCycle7Qb(bundle);
  const compiled = new Map(classes.map((key) => [key, projectClass(bundle, ir, key)]));
  let windows = 0;
  let searches = 0;
  let targets = 0;
  for (const key of [...classes, "IJS"] as const) {
    const prior = [...key] as Piece[];
    const blocked = [
      cycle7Query(prior, ["I", "J", "L", "O"], false),
      cycle7Query(prior, ["I", "J", "L"]),
      cycle7Query(prior, ["I", "J", "L", "L"]),
      cycle7Query([prior[0], prior[1], prior[1]], ["I", "J", "L", "O"]),
    ];
    for (const query of [...following.map((next) => cycle7Query(prior, next)), ...blocked]) {
      const context = cycle7QueueContext(query)!;
      const cls = cycle7QbClass(context.buildPieces);
      const prefix = query.hold === null ? null : cycle7QbNextBag(query.next);
      const expected = cls && prefix ? legacyTargets(bundle, cls, prefix) : [];
      const actual = irTargets(compiled, query);
      const label = `${query.hold}/${query.active}/${query.next.join("")}`;
      deepStrictEqual(actual, expected, label);

      const batches: string[][] = [];
      for (const op of resumeWithoutBfs(query, bundle)) {
        strictEqual(op.search.query, query, label);
        strictEqual(op.search.placeableNextCount, context.placeableNextCount, label);
        batches.push(op.search.catalog.map(({ id }) => id));
      }
      deepStrictEqual(batches, orderedRankIds(actual), label);
      windows++;
      searches += batches.length;
      targets += actual.length;
    }
  }
  console.info(`Cycle 7 QB ${bundle.bundleId}: ${windows} windows, ${searches} rank searches, ${targets} targets`);
}, 60_000);

it.each([
  { visible: false, next: ["T", "S", "I", "J", "O"] },
  { visible: true, next: ["T", "S", "I", "O", "J"] },
] as const)("Cycle 7 QB draft form with no predecessors matches legacy when pivot visibility is $visible", ({ visible, next }) => {
  const [bundle] = bundles;
  const form = bundle.policy.runtimePolicy!.formSelectionRules!.find(({ conditionId }) => conditionId === "ts-early")!;
  const draft: Bundle = {
    ...bundle,
    policy: { ...bundle.policy, runtimePolicy: {
      formSelectionRules: [{ ...form, allBefore: { pieces: [], pivot: "O" } }],
    } },
  };
  const key = form.priorPoolClass;
  const query = cycle7Query(["L", "S", "Z"], [...next]);
  const compiled = new Map([[key, projectClass(draft, convertCycle7Qb(draft), key)]]);
  const actual = irTargets(compiled, query);
  deepStrictEqual(actual, legacyTargets(draft, key, cycle7QbNextBag(query.next)!));
  const formIds = actual.map(({ id }) => canonicalSetupGeometryId(id))
    .filter((id) => id === form.selectSetupId || id === form.otherwiseSetupId);
  deepStrictEqual(new Set(formIds), new Set([visible ? form.selectSetupId : form.otherwiseSetupId]));
});

function projectClass(bundle: Bundle, ir: ReturnType<typeof convertCycle7Qb>, key: string) {
  const byId = new Map(bundle.catalog.map((setup) => [setup.id, setup]));
  const entriesBySource = new Map(ir.entries.flatMap((entry) =>
    entry.alternatives[0]?.targets.map(({ setupId }) => [setupId, entry] as const) ?? []));
  const projected = expandBoxSetups(ir.entries.flatMap((entry) => {
    const seen = new Set<string>();
    return entry.alternatives.flatMap(({ targets }) => targets.flatMap((target) => {
      if (!target.applicability?.classKeys?.includes(key) || seen.has(target.direction)) return [];
      seen.add(target.direction);
      const sources = expandEquivalentPlacementVariants([byId.get(target.setupId)!]);
      return target.transform === "mirror-x" ? sources.map(mirrorSetup) : sources;
    }));
  }));
  return projected.flatMap((setup) => {
    const entry = entriesBySource.get(canonicalSourceSetupId(setup));
    const direction = isMirroredRuntimeVariant(setup) ? "mirror" : "source";
    return entry ? [{ setup, entry, direction }] : [];
  });
}

function irTargets(compiled: Map<string, ReturnType<typeof projectClass>>, query: SetupQuery) {
  const view = queueViewFor(query)!;
  const key = sortedSignature(view.build.pieces);
  return (compiled.get(key) ?? []).flatMap(({ setup, entry, direction }) => {
    if (!hasRequiredWindows(entry.applicability, view.windows)) return [];
    for (const alternative of entry.alternatives) {
      const target = alternative.targets[0];
      if (target.direction !== direction || !target.applicability?.classKeys?.includes(key)
        || !hasRequiredWindows(target.applicability, view.windows)
        || (target.geometryId !== undefined && target.geometryId !== canonicalSetupGeometryId(setup.id))) continue;
      const reflect = target.queueBasis.direction === "reflected";
      if (evaluateCondition(alternative.when, view.windows, { reflect }) !== "matched") continue;
      const spec = alternative.rank;
      if (typeof spec === "number") throw new Error("Cycle 7 QB needs a ranker");
      const window = resolveWindow(view.windows, spec.window, reflect)!;
      const rank = rankCycle7Qb({ rankerId: spec.id, direction, window });
      if (rank === "ineligible") continue;
      return [{
        id: setup.id, direction, rank, displayName: target.annotate?.displayName,
        label: entry.annotate?.conditionLabel, guidance: entry.annotate?.guidance,
      }];
    }
    return [];
  });
}

function legacyTargets(bundle: Bundle, key: (typeof classes)[number], next: Piece[]) {
  return cycle7QbCatalogForClass(key, bundle).flatMap((setup) => {
    const entry = cycle7QbPolicyEntryForSetup(setup, bundle.policy)!;
    const rank = cycle7QbRecommendationRank(key, entry, next, setup, bundle.policy);
    return Number.isFinite(rank) ? [{
      id: setup.id, direction: isMirroredRuntimeVariant(setup) ? "mirror" : "source", rank,
      displayName: cycle7QbDisplayName(key, entry, setup),
      label: entry.conditionLabel, guidance: entry.runtimeDescription ?? entry.conditionLabel,
    }] : [];
  });
}

function* resumeWithoutBfs(query: SetupQuery, bundle: Bundle) {
  const program = legacyRecommendationProgram(query, [bundle]);
  for (let step = program.next(); !step.done; step = program.next([])) {
    if (step.value.type === "search") yield step.value;
  }
}

function orderedRankIds(targets: readonly { id: string; rank: number }[]) {
  const ranks = [...new Set(targets.map(({ rank }) => rank))].sort((a, b) => a - b);
  return ranks.map((rank) => targets.filter((target) => target.rank === rank).map(({ id }) => id));
}
