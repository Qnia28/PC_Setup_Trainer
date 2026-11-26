import { deepStrictEqual, strictEqual } from "node:assert";
import { expect, it } from "vitest";
import { PIECES, type Piece } from "../../../engine/types";
import { fitsPieceMultiset, piecePairKey } from "../../core/pieces";
import { canonicalSourceSetupId, isMirroredRuntimeVariant } from "../../core/setupIdentity";
import {
  matchingCycle5AdvancedEntries, type Cycle5AdvancedPolicyBundle, type Cycle5AdvancedSetupRef,
} from "../../cycle5AdvancedPolicy";
import { fitsCycle5BuildPool } from "../../cycle5Context";
import { mirrorPiece, mirrorSetup } from "../../mirror";
import { expandEquivalentPlacementVariants } from "../../placementVariants";
import { legacyRecommendationProgram, type SetupQuery } from "../../query";
import { promotedRegistry } from "../../registry/promoted";
import type { BundleOf } from "../../registry/types";
import type { SetupVariant } from "../../schema";
import { normalizeSelectedCycle5AdvancedPolicy } from "../../selectedCycle5AdvancedPolicyAdapter";
import { queueViewFor } from "../../view/queueView";
import type { QueueView } from "../../view/types";
import { evaluateCondition, resolveWindow } from "../evaluateCondition";
import type { SelectionEntry, SelectionQueueBasis, SelectionTargetPath } from "../selectionIr";
import { convertCycle5Advanced } from "./cycle5Advanced";

type Bundle = BundleOf<"cycle5-advanced">;
type Windows = QueueView["windows"];
type Match = { entry: SelectionEntry; targets: readonly SelectionTargetPath[] };

const routes = promotedRegistry().filter((bundle) => bundle.kind === "cycle5-advanced");
const nextWindows = permutations(PIECES, 5);

it.each(routes.map((bundle) => [bundle.route!.classKey, bundle] as const))(
  "Cycle 5 %s preserves all ordered rule matches and physical BFS targets",
  (classKey, bundle) => {
    const [a, b] = [...classKey] as [Piece, Piece];
    const prepared = prepare(bundle);
    const catalogs = expandCatalog(bundle);
    const counts = { windows: 0, rules: 0, searches: 0, targets: 0 };
    for (const [hold, active] of [[a, b], [b, a]]) {
      for (const next of nextWindows) {
        const query: SetupQuery = { cycle: 5, hold, active, next, board: [] };
        const result = checkQueue(bundle, prepared, catalogs, query);
        counts.windows++;
        counts.rules += result.matches.length;
        counts.searches += Number(result.catalog !== null);
        counts.targets += result.catalog?.length ?? 0;
      }
    }
    console.info(`${classKey} ${bundle.route!.sourceDirection} ${bundle.active ? "active" : "inactive"}: ${JSON.stringify(counts)}`);
  },
  60_000,
);

it("normalizes rich Setup Test bundles and keeps runtime-disabled draft targets only without the review gate", () => {
  const from = routes.find((bundle) => bundle.route?.classKey === "IO")!;
  const query: SetupQuery = { cycle: 5, hold: "O", active: "I", next: ["T", "O", "I", "S", "Z"], board: [] };
  const setup = from.catalog.find((candidate) => fitsCycle5BuildPool(candidate, queueViewFor(query)!.build.pieces))!;
  const draft: Bundle = {
    ...from,
    active: true,
    bundleId: "draft:cycle5-stage-c",
    requireReviewed: undefined,
    catalog: [{ ...setup, reviewStatus: "draft", runtimeEligible: false }],
    // Setup Test passes rich policy through the registry before normalization.
    policy: {
      cycle: 5, classId: "oi", oqbPlans: [],
      rules: [
        { ruleId: "terminal", sourceOrder: 1, condition: { expression: "[TOI]!" }, directTwoLinePc: true },
        { ruleId: "draft-target", sourceOrder: 1, condition: { expression: "[TOI]!" }, eligibleSetupIds: [setup.id] },
      ],
    } as unknown as Cycle5AdvancedPolicyBundle,
  };
  const projected = expandCatalog(draft);
  const allowed = checkQueue(draft, prepare(draft), projected, query);
  expect(allowed.matches.map(({ entry }) => entry.id)).toEqual(["terminal", "draft-target"]);
  expect(allowed.catalog?.map(({ id }) => id)).toContain(setup.id);
  const reviewed = { ...draft, requireReviewed: true };
  expect(checkQueue(reviewed, prepare(reviewed), projected, query).catalog).toEqual([]);
  const inactive = { ...draft, active: false };
  expect(checkQueue(inactive, prepare(inactive), projected, query).catalog).toBeNull();
});

function prepare(bundle: Bundle) {
  const { entries } = convertCycle5Advanced(bundle);
  const policy = normalizeSelectedCycle5AdvancedPolicy(bundle.policy, bundle.bundleId);
  const routeMirror = bundle.route?.sourceDirection === "horizontal-runtime-mirror";
  expect(entries.map(({ id, sourceOrder }) => [id, sourceOrder])).toEqual(
    [...policy.entries].sort((a, b) => a.sourceOrder - b.sourceOrder).map(({ id, sourceOrder }) => [id, sourceOrder]),
  );
  for (const [index, entry] of [...policy.entries].sort((a, b) => a.sourceOrder - b.sourceOrder).entries()) {
    const converted = entries[index];
    expect(converted.annotate?.bestsave).toBe(entry.bestsave);
    if (entry.kind === "direct") {
      expect(converted.annotate?.postBuildAvailability).toEqual(entry.postBuildAvailability);
      expect(converted.alternatives.map(({ targets }) => targets.map(({ setupId }) => setupId))).toEqual(
        entry.alternatives.flatMap(({ setupRefs }) => setupRefs.length ? setupRefs.map(({ setupId }) => [setupId]) : [[]]),
      );
    } else {
      expect(converted.then).toMatchObject({
        id: entry.id, policyKind: "cycle5-advanced", sourceOrder: entry.sourceOrder,
        initialBestsave: entry.bestsave, orientation: { kind: "selected-ref" },
        checkpoint: {
          placedCount: entry.checkpoint.placedCount, observe: { kind: "cycle5-advanced", observation: entry.observation },
        },
      });
    }
  }
  // The old planner chooses the first prefix in file order, independently of sourceOrder.
  const sourcePair = [...(bundle.route?.classKey ?? "")].map((piece) =>
    routeMirror ? mirrorPiece(piece as Piece) : piece as Piece);
  const prefix = policy.entries.flatMap((entry) => entry.kind === "direct"
    ? entry.alternatives.map(({ pattern }) => pattern) : entry.initialPatterns)
    .filter(({ scope }) => scope === "visible-seven")
    .map(({ parts }) => parts[0])
    .find((part) => part?.kind === "ordered" && part.symbols.length === 2
      && part.symbols.every((symbol) => symbol !== "X")
      && piecePairKey(part.symbols as Piece[]) === piecePairKey(sourcePair));
  return { entries, policy, routeMirror, prefix: prefix?.symbols as [Piece, Piece] | undefined };
}

function checkQueue(
  bundle: Bundle, { entries, policy, routeMirror, prefix }: ReturnType<typeof prepare>,
  projected: ReturnType<typeof expandCatalog>, query: SetupQuery,
) {
  const view = queueViewFor(query)!;
  const matches = matchingEntries(entries, view.windows);
  const actual = irCatalog(bundle, matches, projected, view.build.pieces);
  const next = legacyRecommendationProgram(query, [bundle]).next();
  const expected = !next.done && next.value.type === "search" ? next.value.search.catalog : null;
  const queue = `${query.hold}/${query.active}/${query.next.join("")}`;
  deepStrictEqual(actual?.map(({ id }) => id) ?? null, expected?.map(({ id }) => id) ?? null,
    `${bundle.bundleId} ${queue}: BFS catalog`);

  const reflect = routeMirror ? mirrorPiece : (piece: Piece) => piece;
  const [hold, active] = prefix ?? [reflect(query.hold!), reflect(query.active)];
  const legacy = matchingCycle5AdvancedEntries(policy, { hold, active, next: query.next.map(reflect) });
  deepStrictEqual(matches.map(({ entry, targets }) => ({
    id: entry.id,
    terminal: entry.directTwoLinePc === true,
    checkpoint: entry.then && [entry.then.id, entry.then.checkpoint.placedCount],
    targets: targets.map(({ setupId, direction, transform, annotate }) => [
      setupId, direction, transform, annotate?.displayHoldPiece,
    ]),
    bfs: entry.directTwoLinePc ? [] : physicalTargets(actual, targets),
  })), legacy.map(({ entry, setupRefs }) => {
    const terminal = entry.kind === "direct" && entry.directTwoLinePc === true;
    const refs: readonly Cycle5AdvancedSetupRef[] = entry.kind === "direct" ? setupRefs
      : entry.preconditionSetupId ? [{ setupId: entry.preconditionSetupId, transform: entry.preconditionTransform }] : [];
    const targets = refs.map(({ setupId, transform = "identity", displayHoldPiece }) => ({
      setupId, direction: (routeMirror !== (transform === "mirror-x") ? "mirror" : "source") as "mirror" | "source",
      transform, displayHoldPiece,
    }));
    return {
      id: entry.id, terminal,
      checkpoint: entry.kind === "oqb" ? [entry.id, entry.checkpoint.placedCount] : undefined,
      targets: targets.map(({ setupId, direction, transform, displayHoldPiece }) => [setupId, direction, transform, displayHoldPiece]),
      bfs: terminal ? [] : physicalTargets(expected, targets),
    };
  }), `${bundle.bundleId} ${queue}: ordered rules and ref paths`);
  return { matches, catalog: actual };
}

function matchingEntries(entries: readonly SelectionEntry[], windows: Windows): Match[] {
  const byBasis = new Map<SelectionQueueBasis, Windows>();
  return entries.flatMap<Match>((entry) => {
    const seen = new Set<string>();
    let matched = false;
    const targets = entry.alternatives.flatMap((alternative) => {
      const basis = alternative.targets[0]?.queueBasis ?? alternative.queueBasis!;
      let source = byBasis.get(basis);
      if (!source) {
        source = conditionWindows(windows, basis);
        byBasis.set(basis, source);
      }
      if (evaluateCondition(alternative.when, source) !== "matched") return [];
      matched = true;
      return alternative.targets.filter((target) => {
        const key = `${target.setupId}/${target.direction}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    });
    return entry.directTwoLinePc || (matched && (targets.length || entry.then)) ? [{ entry, targets }] : [];
  });
}

function conditionWindows(windows: Windows, basis: SelectionQueueBasis): Windows {
  const reflect = basis.direction === "reflected";
  const seven = resolveWindow(windows, { base: "visible-seven" }, reflect)!;
  const observedPair = piecePairKey(seven.slice(0, 2));
  const prefix = basis.visibleSevenClassPrefixes?.find((pair) => piecePairKey(pair) === observedPair);
  return {
    "visible-seven": prefix ? [...prefix, ...seven.slice(2)] : seven,
    "new-bag": resolveWindow(windows, { base: "new-bag" }, reflect),
  };
}

function expandCatalog(bundle: Bundle) {
  const source = expandEquivalentPlacementVariants(bundle.catalog);
  return { source, mirror: source.map(mirrorSetup) };
}

function irCatalog(
  bundle: Bundle, matches: readonly Match[], projected: ReturnType<typeof expandCatalog>, pieces: readonly Piece[],
): readonly SetupVariant[] | null {
  if (!bundle.active) return null;
  const direct = matches.filter(({ entry }) => !entry.directTwoLinePc && !entry.then).flatMap(({ targets }) => targets);
  const staged = matches.filter(({ entry }) => entry.then).flatMap(({ targets }) => targets);
  if (!direct.length && !staged.length) return null;
  const basis = bundle.route?.sourceDirection === "horizontal-runtime-mirror" ? projected.mirror : projected.source;
  const catalog = new Map(basis.map((setup) => [setup.id, setup]));
  for (const target of [...direct, ...staged]) {
    for (const setup of projected[target.direction]) {
      if (binds(setup, target)) catalog.set(setup.id, setup);
    }
  }
  return [...catalog.values()].filter((setup) => {
    if (bundle.requireReviewed && (setup.reviewStatus !== "reviewed" || setup.runtimeEligible !== true)) return false;
    if (staged.some((target) => target.buildPool === "piece-multiset-only"
      && target.expectedPlacementCount === setup.placements.length && binds(setup, target))
      && fitsPieceMultiset(setup.pieceSignature, pieces)) return true;
    return direct.some((target) => binds(setup, target)) && fitsCycle5BuildPool(setup, pieces);
  });
}

type Ref = Pick<SelectionTargetPath, "setupId" | "direction">;

function binds(setup: SetupVariant, target: Ref) {
  return canonicalSourceSetupId(setup) === target.setupId
    && isMirroredRuntimeVariant(setup) === (target.direction === "mirror");
}

function physicalTargets(catalog: readonly SetupVariant[] | null, targets: readonly Ref[]) {
  return catalog?.filter((setup) => targets.some((target) => binds(setup, target)))
    .map((setup) => [setup.id, isMirroredRuntimeVariant(setup) ? "mirror" : "source"]) ?? [];
}

function permutations(pieces: readonly Piece[], length: number): Piece[][] {
  if (length === 0) return [[]];
  return pieces.flatMap((piece) => permutations(pieces.filter((other) => other !== piece), length - 1)
    .map((tail) => [piece, ...tail]));
}
