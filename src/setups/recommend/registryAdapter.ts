import { formatPieceSetForDisplay } from "../../engine/pieceDisplay";
import type { Piece } from "../../engine/types";
import { fitsPieceMultiset, piecePairKey, sortedSignature } from "../core/pieces";
import { canonicalSourceSetupId, isMirroredRuntimeVariant } from "../core/setupIdentity";
import { fitsCycle2BuildPool } from "../cycle2Context";
import { fitsCycle3BuildPool } from "../cycle3Context";
import { cycle4ClassLabel } from "../cycle4Catalog";
import { fitsCycle4BuildPool } from "../cycle4Context";
import { cycle5AdvancedRecommendationLabel } from "../cycle5AdvancedPolicy";
import { fitsCycle5BuildPool } from "../cycle5Context";
import { fitsCycle6BuildPool } from "../cycle6Context";
import { mirrorPiece, mirrorSetup, setupGeometryKey } from "../mirror";
import { expandEquivalentPlacementVariants } from "../placementVariants";
import { convertCycle2Qb } from "../policy/convert/cycle2Qb";
import { convertCycle4NoSzOqb } from "../policy/convert/cycle4NoSzOqb";
import { convertCycle5Advanced } from "../policy/convert/cycle5Advanced";
import { convertStructured } from "../policy/convert/structured";
import { evaluateCondition, resolveWindow } from "../policy/evaluateCondition";
import type { QueueCondition } from "../policy/queueCondition";
import type { SelectionEntry, SelectionQueueBasis, SelectionTargetPath, StructuredSelection } from "../policy/selectionIr";
import type { RecommendationCatalogSearch, SetupCandidate } from "../query";
import { catalogForBundle } from "../registry/projection";
import type { BundleOf, BundleRegistry } from "../registry/types";
import { expandBoxSetups } from "../rotation";
import type { SetupVariant } from "../schema";
import type { QueueView } from "../view/types";
import type { RecipeBundle, RecipeRegistry, TierContext, TierMatch, TierSearch } from "./recipe";
import { evaluateStructuredAnnotation } from "./structuredAnnotation";

const adaptedRegistries = new WeakMap<BundleRegistry, RecipeRegistry>();

export function adaptStageBRegistry(registry: BundleRegistry): RecipeRegistry {
  const cached = adaptedRegistries.get(registry);
  if (cached) return cached;
  const adapted = registry.flatMap<RecipeBundle>((bundle) => {
    if (!bundle.active) return [];
    if (bundle.kind === "cycle2-qb") return [adaptCycle2Qb(bundle)];
    if (bundle.kind === "cycle4-no-sz-oqb") return [adaptCycle4Oqb(bundle)];
    if (bundle.kind === "cycle5-advanced") return [adaptCycle5Advanced(bundle)];
    if (bundle.kind !== "structured") return [];
    switch (bundle.cycle) {
      case 1:
      case 2:
      case 3:
      case 4:
      case 5:
      case 6: return [adaptStructured(bundle)];
      default: return [];
    }
  });
  adaptedRegistries.set(registry, adapted);
  return adapted;
}

function adaptStructured(bundle: BundleOf<"structured">): RecipeBundle {
  const ir = convertStructured(bundle);
  const { cycle, policy, route } = bundle;
  return {
    ...bundle,
    prepare: ({ query, view }) => {
      const projected = catalogForBundle(bundle);
      const buildPool = [...view.build.pieces];
      const policyCatalog = cycle === 3 ? cycle3InitialCatalog(projected, ir.structured, view.windows) : projected;
      const catalog = cycle === 2 ? projected.filter((setup) => fitsCycle2BuildPool(setup, buildPool, policy))
        : cycle === 3 ? policyCatalog.filter((setup) => fitsCycle3BuildPool(setup, buildPool))
          : cycle === 4 ? projected.filter((setup) => fitsCycle4BuildPool(setup, buildPool))
          : cycle === 5 ? projected.filter((setup) => setup.cycle === 5 && fitsCycle5BuildPool(setup, buildPool))
          : cycle === 6 ? projected.filter((setup) => fitsCycle6BuildPool(setup, buildPool)) : projected;
      const following = cycle === 2 && query.hold !== null
        ? resolveWindow(view.windows, { base: "following-bag", length: 3 }) : undefined;
      const windows = cycle === 2 ? { ...view.windows, "following-bag": following } : view.windows;
      const search: RecommendationCatalogSearch = {
        catalog,
        query: { ...query, next: [...view.build.searchNext] },
        placeableNextCount: view.build.placeableNextCount,
        annotate: policy ? (setup) => evaluateStructuredAnnotation(ir, setup, policyCatalog, windows) : undefined,
        // Positional search consumers still read the legacy policy fields during migration.
        policy,
        policyPrefix: following ? [...following] : cycle === 3 ? [...view.windows["new-bag"]!] : undefined,
        policyCatalog: cycle === 1 ? undefined : policyCatalog,
      };
      return [{
        search,
        initialEligibility: cycle === 3 ? ir.structured?.initialEligibility : undefined,
        decorate: cycle === 4 ? withReason(cycle4ClassReason(view.classKey!))
          : cycle === 5 ? cycle5StandardReasons(view)
          : cycle === 6 && route ? withReason(`Classified as Cycle 6 No ${route.classKey} from the first six pieces.`)
            : undefined,
      }];
    },
  };
}

type Cycle2QbPath = {
  entry: SelectionEntry;
  target: SelectionTargetPath;
  geometries: () => readonly { setup: SetupVariant; key: string }[];
};

function adaptCycle2Qb(bundle: BundleOf<"cycle2-qb">): RecipeBundle {
  let byPool: ReturnType<typeof indexCycle2QbPaths> | undefined;
  return {
    ...bundle,
    prepare: ({ query, view }) => {
      const pool = sortedSignature(view.build.pieces);
      const paths = (byPool ??= indexCycle2QbPaths(bundle)).get(pool);
      if (!paths || !paths[0].entry.applicability!.requiredWindows!.every(({ window, distinct }) => {
        const pieces = resolveWindow(view.windows, window);
        return pieces && (!distinct || new Set(pieces).size === pieces.length);
      })) return null;
      const plan = prepareCycle2QbSearch(query, view, pool, paths);
      return plan ? [plan] : null;
    },
  };
}

function indexCycle2QbPaths(bundle: BundleOf<"cycle2-qb">) {
  const byId = new Map(bundle.catalog.map((setup) => [setup.id, setup]));
  const byPool = new Map<string, Cycle2QbPath[]>();
  for (const entry of convertCycle2Qb(bundle).entries) {
    // This converter attaches the same class/direction targets to every alternative.
    for (const target of entry.alternatives[0]?.targets ?? []) {
      const source = byId.get(target.setupId);
      if (!source || source.placements.length !== target.expectedPlacementCount) continue;
      let projected: ReturnType<Cycle2QbPath["geometries"]> | undefined;
      const path: Cycle2QbPath = {
        entry, target,
        geometries: () => projected ??= expandEquivalentPlacementVariants([source]).flatMap((setup) => expandBoxSetups([{
          ...(target.direction === "mirror" ? mirrorSetup(setup) : setup),
          recommendationGroup: `cycle2-advanced-qb:${target.setupId}`,
        }])).map((setup) => ({ setup, key: setupGeometryKey(setup) })),
      };
      for (const pool of target.applicability!.classKeys!) {
        const paths = byPool.get(pool);
        if (paths) paths.push(path);
        else byPool.set(pool, [path]);
      }
    }
  }
  return byPool;
}

function prepareCycle2QbSearch(
  query: TierContext["query"], { windows, build }: QueueView, pool: string, paths: readonly Cycle2QbPath[],
): TierSearch | null {
  const ordered = paths.flatMap((path) => {
    const { entry, target } = path;
    const options = { reflect: target.queueBasis.direction === "reflected" };
    if (target.when && evaluateCondition(target.when, windows, options) !== "matched") return [];
    const alternatives = entry.alternatives.filter(({ when }) => evaluateCondition(when, windows, options) === "matched");
    if (!alternatives.length) return [];
    return [{
      ...path,
      rank: Math.min(...alternatives.map(({ rank }) => rank as number)),
      fallback: alternatives.every(({ fallback }) => fallback === true),
    }];
  }).sort((a, b) => a.rank - b.rank || a.entry.sourceOrder - b.entry.sourceOrder
    || a.target.setupId.localeCompare(b.target.setupId));

  const catalog: SetupVariant[] = [];
  const matches: TierMatch[] = [];
  const annotations = new Map<TierMatch, NonNullable<SelectionTargetPath["annotate"]>>();
  const seen = new Set<string>();
  for (const { entry, target, rank, fallback, geometries } of ordered) {
    for (const { setup, key } of geometries()) {
      if (seen.has(key)) continue;
      seen.add(key);
      const match: TierMatch = { setupId: setup.id, entry, rank, fallback: fallback ? true : undefined };
      catalog.push(setup);
      matches.push(match);
      annotations.set(match, target.annotate!);
    }
  }
  if (!catalog.length) return null;
  return {
    search: { catalog, query: { ...query, next: [...build.searchNext] }, placeableNextCount: build.placeableNextCount },
    matches,
    decorate: (candidate, match) => {
      const { conditionLabel, saveTargets } = annotations.get(match!)!;
      const guidance = match!.entry.annotate?.guidance;
      return {
        ...candidate,
        reasons: [
          `${pool} Cycle 2 QB · ${conditionLabel}`,
          ...(guidance ? [guidance] : []),
          "Builds only the source QB's initial 3P/4P baseline; continuation guidance is currently deferred.",
          ...candidate.reasons,
        ],
        qbCondition: conditionLabel,
        qbSaveTargets: [...saveTargets!],
      };
    },
  };
}

function cycle3InitialCatalog(
  catalog: readonly SetupVariant[],
  structured: StructuredSelection | undefined,
  windows: QueueView["windows"],
): readonly SetupVariant[] {
  if (!structured) return catalog;
  const continuationIds = new Set(structured.continuationOnlySetupIds);
  return catalog.filter((setup) => {
    const id = canonicalSourceSetupId(setup);
    if (continuationIds.has(id)) return false;
    const rules = structured.initialEligibility?.filter(({ setupIds }) => setupIds.includes(id));
    return !rules?.length || rules.some(({ when }) => evaluateCondition(when, windows, {
      reflect: isMirroredRuntimeVariant(setup),
    }) === "matched");
  });
}

function cycle4ClassReason(classKey: string): string {
  const missing = [...classKey] as Piece[];
  const label = cycle4ClassLabel(missing) ?? formatPieceSetForDisplay(missing);
  return `Classified as Cycle 4 No ${label} from the first five pieces.`;
}

function withReason(reason: string) {
  return (candidate: SetupCandidate): SetupCandidate => ({ ...candidate, reasons: [reason, ...candidate.reasons] });
}

function adaptCycle4Oqb(bundle: BundleOf<"cycle4-no-sz-oqb">): RecipeBundle {
  const [entry] = convertCycle4NoSzOqb(bundle).entries;
  const [{ targets: [target] }] = entry.alternatives;
  const precondition = bundle.catalog.find(({ id }) => id === target.setupId)!;
  return {
    ...bundle,
    prepare: ({ query, view }) => entry.applicability!.classKeys!.includes(view.classKey!) ? [{
      search: {
        catalog: [precondition],
        query: { ...query, next: [...view.build.searchNext] },
        placeableNextCount: view.build.placeableNextCount,
      },
      gate: entry.gate,
      decorate: (candidate) => ({
        ...candidate,
        reasons: ["The Cycle 4 No SZ Box is not buildable.", ...candidate.reasons],
        policy: { ruleId: entry.id, branchId: "precondition", preferred: true },
        qbCondition: entry.annotate?.conditionLabel,
      }),
    }] : null,
  };
}

function cycle5StandardReasons({ build }: QueueView) {
  const classLabel = formatPieceSetForDisplay(build.pieces.slice(0, 2), "/");
  return (candidate: SetupCandidate): SetupCandidate => ({
    ...candidate,
    reasons: [
      `Classified as Cycle 5 ${classLabel} from HOLD + ACTIVE.`,
      ...(candidate.setup.bestsave
        ? ["The source marks this as an unconditional Bestsave setup, so it always avoids Cycle 6 No T."]
        : []),
      ...candidate.reasons,
    ],
  });
}

type Cycle5Pattern = Extract<QueueCondition, { op: "pattern" }>;
type Cycle5Path = { target: SelectionTargetPath; pattern: Cycle5Pattern };

function adaptCycle5Advanced(bundle: BundleOf<"cycle5-advanced">): RecipeBundle {
  const reflect = bundle.route?.sourceDirection === "horizontal-runtime-mirror";
  let ir: ReturnType<typeof convertCycle5Advanced> | undefined;
  let projected: ReturnType<typeof projectCycle5Advanced> | undefined;
  return {
    ...bundle,
    prepare: (context) => {
      const { entries } = ir ??= convertCycle5Advanced(bundle);
      const matches = matchCycle5ActionablePaths(entries, context.view.windows);
      if (!matches.length) return [];
      projected ??= projectCycle5Advanced(bundle.catalog, reflect);
      return [prepareCycle5Search(bundle, context, matches, projected, reflect)];
    },
  };
}

function projectCycle5Advanced(catalog: readonly SetupVariant[], reflect: boolean) {
  const source = expandEquivalentPlacementVariants(catalog);
  const mirrors = new Map<SetupVariant, SetupVariant>();
  const mirror = (setup: SetupVariant) => {
    const cached = mirrors.get(setup);
    if (cached) return cached;
    const variant = mirrorSetup(setup);
    mirrors.set(setup, variant);
    return variant;
  };
  return { source, mirror, basis: reflect ? source.map(mirror) : source };
}

function matchCycle5ActionablePaths(entries: readonly SelectionEntry[], windows: QueueView["windows"]) {
  const byBasis = new Map<SelectionQueueBasis, QueueView["windows"]>();
  return entries.flatMap((entry) => {
    if (entry.directTwoLinePc) return [];
    const paths = entry.alternatives.flatMap<Cycle5Path>(({ when, targets }) => {
      if (!targets.length || when.op !== "pattern") return [];
      const basis = targets[0].queueBasis;
      let conditionWindows = byBasis.get(basis);
      if (!conditionWindows) {
        const reflect = basis.direction === "reflected";
        const seven = resolveWindow(windows, { base: "visible-seven" }, reflect)!;
        const pair = piecePairKey(seven.slice(0, 2));
        const prefix = basis.visibleSevenClassPrefixes?.find((pieces) => piecePairKey(pieces) === pair);
        conditionWindows = {
          "visible-seven": prefix ? [...prefix, ...seven.slice(2)] : seven,
          "new-bag": resolveWindow(windows, { base: "new-bag" }, reflect),
        };
        byBasis.set(basis, conditionWindows);
      }
      return evaluateCondition(when, conditionWindows) === "matched"
        ? targets.map((target) => ({ target, pattern: when }))
        : [];
    });
    return paths.length ? [{ entry, paths }] : [];
  });
}

function prepareCycle5Search(
  bundle: BundleOf<"cycle5-advanced">,
  { query, view }: TierContext,
  matching: ReturnType<typeof matchCycle5ActionablePaths>,
  { source, mirror, basis }: ReturnType<typeof projectCycle5Advanced>,
  reflect: boolean,
): TierSearch {
  const direct = matching.filter(({ entry }) => !entry.then).flatMap(({ paths }) => paths);
  const staged = matching.filter(({ entry }) => entry.then).flatMap(({ paths }) => paths);
  const runtimeCatalog = new Map(basis.map((setup) => [setup.id, setup]));
  for (const { target } of [...direct, ...staged]) {
    // Append direct refs first, then checkpoint refs, regardless of rule priority.
    for (const setup of source) {
      if (canonicalSourceSetupId(setup) !== target.setupId) continue;
      const projected = target.direction === "mirror" ? mirror(setup) : setup;
      runtimeCatalog.set(projected.id, projected);
    }
  }
  const policyCatalog = [...runtimeCatalog.values()];
  const catalog = policyCatalog.filter((setup) => {
    if (bundle.requireReviewed && (setup.reviewStatus !== "reviewed" || setup.runtimeEligible !== true)) return false;
    if (staged.some(({ target }) => target.buildPool === "piece-multiset-only"
      && target.expectedPlacementCount === setup.placements.length && bindsCycle5Target(setup, target))
      && fitsPieceMultiset(setup.pieceSignature, view.build.pieces)) return true;
    return direct.some(({ target }) => bindsCycle5Target(setup, target)) && fitsCycle5BuildPool(setup, view.build.pieces);
  });
  const patterns = new Map<TierMatch, Cycle5Pattern>();
  const matches = matching.flatMap(({ entry, paths }) => catalog.flatMap((setup) => {
    const path = paths.find(({ target }) => bindsCycle5Target(setup, target));
    if (!path) return [];
    const match = { setupId: setup.id, entry, rank: 0 };
    patterns.set(match, path.pattern);
    return [match];
  }));
  const classPieces = view.build.pieces.slice(0, 2);
  const search: RecommendationCatalogSearch = {
    catalog,
    query: { ...query, next: [...view.build.searchNext] },
    placeableNextCount: view.build.placeableNextCount,
    policyCatalog,
  };
  return {
    search,
    matches,
    decorate: (candidate, match) => decorateCycle5Advanced(candidate, match!.entry, patterns.get(match!)!, classPieces, reflect),
  };
}

function bindsCycle5Target(setup: SetupVariant, target: SelectionTargetPath) {
  return canonicalSourceSetupId(setup) === target.setupId
    && isMirroredRuntimeVariant(setup) === (target.direction === "mirror");
}

function decorateCycle5Advanced(
  candidate: SetupCandidate,
  entry: SelectionEntry,
  pattern: Cycle5Pattern,
  classPieces: readonly Piece[],
  reflect: boolean,
): SetupCandidate {
  const { then, id } = entry;
  const { bestsave, postBuildAvailability } = entry.annotate ?? {};
  const recommendationLabel = cycle5AdvancedRecommendationLabel(classPieces, {
    scope: pattern.window.base === "visible-seven" ? "visible-seven" : "next-bag-five",
    parts: pattern.parts.map(({ kind, symbols }) => ({ kind, symbols: [...symbols] })),
  }, then ? "OQB" : "QB", reflect);
  return {
    ...candidate,
    setup: typeof bestsave === "boolean" ? { ...candidate.setup, bestsave } : candidate.setup,
    reasons: [
      ...(then ? [
        `Cycle 5 OQB precondition · ${id}`,
        `Observe the policy checkpoint after ${then.checkpoint.placedCount} placement(s).`,
      ] : [`Cycle 5 advanced queue rule · ${id}`]),
      ...candidate.reasons,
    ],
    policy: { ruleId: id, branchId: then ? "precondition" : "initial", preferred: true },
    qbCondition: id,
    ...(postBuildAvailability ? { postBuildAvailability: {
      ...postBuildAvailability,
      pieces: reflect ? postBuildAvailability.pieces.map(mirrorPiece) : [...postBuildAvailability.pieces],
      acceptedLocations: [...postBuildAvailability.acceptedLocations],
    } } : {}),
    ...(recommendationLabel ? { recommendationLabel } : {}),
  };
}
