import { formatPieceSetForDisplay } from "../../engine/pieceDisplay";
import type { Cycle, Piece } from "../../engine/types";
import { candidateScore } from "../core/candidates";
import { fitsPieceMultiset, piecePairKey, sortedSignature } from "../core/pieces";
import { canonicalSetupGeometryId, canonicalSourceSetupId, isMirroredRuntimeVariant } from "../core/setupIdentity";
import { fitsCycle2BuildPool } from "../cycle2Context";
import { fitsCycle3BuildPool } from "../cycle3Context";
import { cycle4ClassLabel } from "../cycle4Catalog";
import { fitsCycle4BuildPool } from "../cycle4Context";
import { cycle5AdvancedRecommendationLabel } from "../cycle5AdvancedPolicy";
import { fitsCycle5BuildPool } from "../cycle5Context";
import { fitsCycle6BuildPool } from "../cycle6Context";
import { fitsCycle7BuildPool } from "../cycle7Context";
import {
  cycle8TxPostBuildPredicateMatches, cycle8TxQueueAfterBuildPlan, cycle8TxSourceQueueState, type Cycle8TxExactClass,
} from "../cycle8TxCatalog";
import { mirrorPiece, mirrorSetup } from "../mirror";
import { expandEquivalentPlacementVariants } from "../placementVariants";
import { convertCycle1AdvancedQb } from "../policy/convert/cycle1AdvancedQb";
import {
  convertCycle2Duplicate, cycle2DuplicateTargetId, projectCycle2DuplicateCatalog,
} from "../policy/convert/cycle2Duplicate";
import {
  convertCycle4Duplicate, cycle4DuplicateTargetId, projectCycle4DuplicateCatalog, type Cycle4DuplicateSelectionEntry,
} from "../policy/convert/cycle4Duplicate";
import { convertCycle4NoSzOqb } from "../policy/convert/cycle4NoSzOqb";
import { convertCycle5Advanced } from "../policy/convert/cycle5Advanced";
import { convertCycle7Advanced4p } from "../policy/convert/cycle7Advanced4p";
import { convertCycle7Qb } from "../policy/convert/cycle7Qb";
import { convertCycle7TwoPlusTwo } from "../policy/convert/cycle7TwoPlusTwo";
import { convertCycle8Iox } from "../policy/convert/cycle8Iox";
import { convertCycle8Ljx } from "../policy/convert/cycle8Ljx";
import { convertCycle8Tx } from "../policy/convert/cycle8Tx";
import { convertStructured } from "../policy/convert/structured";
import { rankCycle7Qb } from "../policy/cycle7QbRankers";
import { evaluateCondition, resolveWindow } from "../policy/evaluateCondition";
import type { OqbPlan } from "../policy/oqbIr";
import type { QueueCondition } from "../policy/queueCondition";
import type {
  SelectionApplicability, SelectionEntry, SelectionPolicy, SelectionQueueBasis, SelectionRank, SelectionTargetPath,
  StructuredSelection,
} from "../policy/selectionIr";
import type { SetupCandidate } from "../query";
import { cycle4TwoLineDestination, recommendationSetupLabel } from "../recommendationLabel";
import { catalogForBundle } from "../registry/projection";
import type { BundleOf, BundleRegistry } from "../registry/types";
import { expandBoxSetups } from "../rotation";
import type { SetupVariant } from "../schema";
import type { QueueView } from "../view/types";
import { indexCycle2QbPaths, type Cycle2QbPath } from "./classSelection";
import type { RecipeBundle, RecipeRegistry, TierContext, TierMatch, TierSearch, TierStep } from "./recipe";
import type { RecommendationCatalogSearch } from "./search";
import { evaluateStructuredAnnotation } from "./structuredAnnotation";

const adaptedRegistries = new WeakMap<BundleRegistry, RecipeRegistry>();

export function adaptRegistry(registry: BundleRegistry): RecipeRegistry {
  const cached = adaptedRegistries.get(registry);
  if (cached) return cached;
  const adapted = registry.flatMap<RecipeBundle>((bundle) => {
    if (!bundle.active) return [];
    if (bundle.kind === "cycle1-advanced-qb") return [adaptCycle1AdvancedQb(bundle)];
    if (bundle.kind === "cycle2-qb") return [adaptCycle2Qb(bundle)];
    if (bundle.kind === "cycle2-duplicate") return [adaptCycle2Duplicate(bundle)];
    if (bundle.kind === "cycle4-duplicate") return [adaptCycle4Duplicate(bundle)];
    if (bundle.kind === "cycle4-no-sz-oqb") return [adaptCycle4Oqb(bundle)];
    if (bundle.kind === "cycle5-advanced") return [adaptCycle5Advanced(bundle)];
    if (bundle.kind === "cycle7-qb") return [adaptCycle7Qb(bundle)];
    if (bundle.kind === "cycle7-2plus2-qb") return [adaptCycle7TwoPlusTwo(bundle)];
    if (bundle.kind === "cycle7-advanced-4p") return [adaptCycle7Advanced4p(bundle)];
    if (bundle.kind === "cycle8-iox") return [adaptCycle8(bundle, () => convertCycle8Iox(bundle))];
    if (bundle.kind === "cycle8-ljx") return [adaptCycle8(bundle, () => convertCycle8Ljx(bundle))];
    if (bundle.kind === "cycle8-tx") return [adaptCycle8(bundle, () => convertCycle8Tx(bundle))];
    if (bundle.kind !== "structured") return [];
    switch (bundle.cycle) {
      case 1:
      case 2:
      case 3:
      case 4:
      case 5:
      case 6:
      case 7: return [adaptStructured(bundle)];
      default: return [];
    }
  });
  adaptedRegistries.set(registry, adapted);
  return adapted;
}

function adaptCycle1AdvancedQb(bundle: BundleOf<"cycle1-advanced-qb">): RecipeBundle {
  let ir: SelectionPolicy | undefined;
  let sources: ReadonlyMap<string, SetupVariant> | undefined;
  const projections = new Map<SelectionEntry, ReturnType<typeof projectCycle1QbRefs>>();
  return {
    ...bundle,
    prepare: ({ query, view: { windows } }) => {
      const { entries } = ir ??= convertCycle1AdvancedQb(bundle);
      for (const entry of entries) {
        const alternative = entry.alternatives.find(({ when }) => evaluateCondition(when, windows) === "matched");
        if (alternative?.search?.kind !== "limited-next-window") continue;
        const path = alternative.search;
        const next = [...resolveWindow(windows, path.window)!];
        let projection = projections.get(entry);
        if (!projection) {
          sources ??= new Map(bundle.catalog.map((setup) => [setup.id, setup]));
          projection = projectCycle1QbRefs(alternative.targets, sources);
          projections.set(entry, projection);
        }
        const { catalog, refs } = projection;
        const { conditionLabel, recommendationLabel } = entry.annotate!;
        const observed = path.observationBasis === "hold-occupied" ? "NEXT[3:4]" : "NEXT[4] + inferred complement";
        return [{
          search: {
            catalog, query: { ...query, next }, placeableNextCount: next.length,
            scoreForSetup: (setup) => [
              ...(refs.get(setup)?.score ?? [Number.MAX_SAFE_INTEGER]), ...candidateScore(setup),
            ],
          },
          decorate: (candidate) => ({
            ...candidate,
            reasons: [
              `${conditionLabel} · exact ${observed} order.`,
              ...(refs.get(candidate.setup)?.fixedLeft
                ? ["Uses the source-authored fixed-left SRS exception without mirroring geometry."] : []),
              ...candidate.reasons,
            ],
            policy: { ruleId: entry.id, branchId: entry.branchId!, preferred: true },
            qbCondition: conditionLabel,
            recommendationLabel,
          }),
        }];
      }
      return null;
    },
  };
}

function projectCycle1QbRefs(
  targets: readonly SelectionTargetPath[], sources: ReadonlyMap<string, SetupVariant>,
) {
  const refs = new Map<SetupVariant, { score: readonly number[]; fixedLeft: boolean }>();
  const catalog = targets.flatMap((ref) => {
    const source = sources.get(ref.setupId);
    if (!source) return [];
    const transformed = ref.transform === "mirror-x" ? mirrorSetup(source) : source;
    const rated = { ...transformed, solveRate: ref.solveRate };
    const variants = ref.boxMode === "all-wall-minimals" ? expandBoxSetups([rated]) : [rated];
    const { rankGroup, pieceCount, itemOrder, frameOrder } = ref.cycle1RefRank!;
    const metadata = {
      score: [rankGroup, -ref.solveRate!, -pieceCount, itemOrder, frameOrder],
      fixedLeft: ref.transformException === "fixed-left-srs-exception",
    };
    for (const variant of variants) refs.set(variant, metadata);
    return variants;
  });
  return { catalog, refs };
}

function adaptStructured(bundle: BundleOf<"structured">): RecipeBundle {
  const ir = convertStructured(bundle);
  const { cycle, policy, route } = bundle;
  const profile = structuredProfiles[cycle];
  const { fitsBuildPool, followingBagLength } = profile;
  return {
    ...bundle,
    prepare: ({ query, view }) => {
      const projected = catalogForBundle(bundle);
      const buildPool = [...view.build.pieces];
      const annotationCatalog = profile.selectAnnotationCatalog?.(projected, ir.structured, view.windows) ?? projected;
      const catalog = fitsBuildPool
        ? annotationCatalog.filter((setup) => fitsBuildPool(setup, buildPool, policy)) : annotationCatalog;
      const windows = followingBagLength === undefined ? view.windows : {
        ...view.windows,
        "following-bag": query.hold !== null
          ? resolveWindow(view.windows, { base: "following-bag", length: followingBagLength }) : undefined,
      };
      const search: RecommendationCatalogSearch = {
        catalog,
        query: { ...query, next: [...view.build.searchNext] },
        placeableNextCount: view.build.placeableNextCount,
        annotate: policy ? (setup) => evaluateStructuredAnnotation(ir, setup, annotationCatalog, windows) : undefined,
      };
      return [{
        search,
        initialEligibility: profile.useInitialEligibility ? ir.structured?.initialEligibility : undefined,
        decorate: profile.decorate?.(view, route),
      }];
    },
  };
}

interface StructuredProfile {
  fitsBuildPool?: (setup: SetupVariant, pool: Piece[], policy: BundleOf<"structured">["policy"]) => boolean;
  selectAnnotationCatalog?: typeof cycle3InitialCatalog;
  followingBagLength?: number;
  useInitialEligibility?: true;
  decorate?: (view: QueueView, route: BundleOf<"structured">["route"]) => TierSearch["decorate"];
}

const structuredProfiles: Record<Cycle, StructuredProfile> = {
  1: {},
  2: { fitsBuildPool: fitsCycle2BuildPool, followingBagLength: 3 },
  3: {
    fitsBuildPool: fitsCycle3BuildPool,
    selectAnnotationCatalog: cycle3InitialCatalog,
    useInitialEligibility: true,
  },
  4: {
    fitsBuildPool: fitsCycle4BuildPool,
    decorate: (view) => withReason(cycle4ClassReason(view.classKey!)),
  },
  5: {
    fitsBuildPool: (setup, pool) => setup.cycle === 5 && fitsCycle5BuildPool(setup, pool),
    decorate: cycle5StandardReasons,
  },
  6: {
    fitsBuildPool: fitsCycle6BuildPool,
    decorate: (_view, route) =>
      route ? withReason(`Classified as Cycle 6 No ${route.classKey} from the first six pieces.`) : undefined,
  },
  7: { fitsBuildPool: fitsCycle7BuildPool },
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

function adaptCycle2Duplicate(bundle: BundleOf<"cycle2-duplicate">): RecipeBundle {
  let compiled: { ir: SelectionPolicy; setups: ReadonlyMap<string, SetupVariant> } | undefined;
  return {
    ...bundle,
    prepare: ({ query, view }) => {
      compiled ??= compileCycle2Duplicate(bundle);
      const { ir, setups } = compiled;
      const catalog = new Set<SetupVariant>();
      const matches: TierMatch[] = [];
      const targets = new Map<TierMatch, SelectionTargetPath>();
      // Entries are in source order, so a physical target shared by two rules keeps its earliest match.
      for (const entry of ir.entries) {
        if (!requiredWindowsVisible(entry.applicability, view.windows)) continue;
        for (const { when, fallback, targets: paths } of entry.alternatives) {
          for (const target of paths) {
            const reflect = target.queueBasis.direction === "reflected";
            if (evaluateCondition(when, view.windows, { reflect }) !== "matched") continue;
            const setup = setups.get(cycle2DuplicateTargetId(target))!;
            const match: TierMatch = { setupId: setup.id, entry, rank: 0, fallback };
            catalog.add(setup);
            matches.push(match);
            targets.set(match, target);
          }
        }
      }
      if (!catalog.size) return [];
      return [{
        search: {
          catalog: [...catalog],
          // includeAllForms keeps both authored orientations instead of pruning equal-rate mirrors.
          query: { ...query, next: [...view.build.searchNext], includeAllForms: true },
          placeableNextCount: view.build.placeableNextCount,
        },
        matches,
        initialEligibility: ir.structured?.initialEligibility,
        decorate: (candidate, match) => decorateCycle2Duplicate(candidate, match!, targets.get(match!)!, view.classKey!),
      }];
    },
  };
}

function compileCycle2Duplicate(bundle: BundleOf<"cycle2-duplicate">) {
  const ir = convertCycle2Duplicate(bundle);
  const setups = new Map(projectCycle2DuplicateCatalog(bundle, ir).map((setup) => [setup.id, setup]));
  return { ir, setups };
}

function decorateCycle2Duplicate(
  candidate: SetupCandidate, { entry }: TierMatch, { annotate }: SelectionTargetPath, pool: string,
): SetupCandidate {
  const { setup } = candidate;
  const conditionLabel = annotate?.conditionLabel;
  const saveTargets = annotate?.saveTargets;
  return {
    ...candidate,
    score: [
      setup.solveRate === undefined ? 1 : 0, -(setup.solveRate ?? 0),
      annotate?.sourceRecommended ? 0 : 1,
      setup.saves === undefined ? 1 : 0, -(setup.saves ?? 0),
      setup.difficulty,
      entry.sourceOrder,
    ],
    reasons: [`${pool} duplicate Cycle 2${conditionLabel ? ` · ${conditionLabel}` : ""}`, ...candidate.reasons],
    policy: { ruleId: entry.id, branchId: "initial", preferred: true },
    ...(conditionLabel ? { qbCondition: conditionLabel } : {}),
    ...(saveTargets ? { qbSaveTargets: [...saveTargets] } : {}),
  };
}

type Cycle4DuplicateTarget = Cycle4DuplicateSelectionEntry["alternatives"][number]["targets"][number];

function adaptCycle4Duplicate(bundle: BundleOf<"cycle4-duplicate">): RecipeBundle {
  let compiled: ReturnType<typeof compileCycle4Duplicate> | undefined;
  return {
    ...bundle,
    prepare: (context, family) => {
      const { ir, setups, constraints } = compiled ??= compileCycle4Duplicate(bundle);
      if (family === "two-line-pc") return prepareCycle4TwoLine(context, ir.entries, setups);
      const { query, view: { classKey, build, windows } } = context;
      const catalog = new Set<SetupVariant>();
      const matches: TierMatch[] = [];
      const targets = new Map<TierMatch, Cycle4DuplicateTarget>();
      for (const entry of ir.entries) {
        for (const { when, targets: paths } of entry.alternatives) {
          for (const target of paths) {
            if (target.family === "two-line-pc"
              || evaluateCondition(when, windows, { reflect: target.queueBasis.direction === "reflected" }) !== "matched") continue;
            const setup = setups.get(cycle4DuplicateTargetId(target))!;
            const constraint = constraints.get(entry.id);
            if (constraint
              ? classKey !== constraint.exactPoolSignature
                || !fitsPieceMultiset([...setup.pieceSignature, constraint.requiredSavedPiece], build.pieces)
              : !fitsPieceMultiset(setup.pieceSignature, build.pieces)) continue;
            const match: TierMatch = {
              setupId: setup.id, entry, rank: Number(target.solveRate === undefined),
              requiresUnbuildableSetupIds: entry.initialEligibility?.requiresUnbuildableSetupIds,
            };
            catalog.add(setup);
            matches.push(match);
            targets.set(match, target);
          }
        }
      }
      if (!catalog.size) return [];
      return [{
        search: {
          catalog: [...catalog],
          query: { ...query, next: [...build.searchNext], includeAllForms: true },
          placeableNextCount: build.placeableNextCount,
        },
        matches: matches.sort((a, b) => a.rank - b.rank || a.entry.sourceOrder - b.entry.sourceOrder),
        decorate: (candidate, match) => decorateCycle4Duplicate(
          candidate, match!, targets.get(match!)!, classKey!, build.placeableNextCount,
        ),
      }];
    },
  };
}

function prepareCycle4TwoLine(
  { query, view: { build, windows } }: TierContext,
  entries: readonly Cycle4DuplicateSelectionEntry[],
  setups: ReadonlyMap<string, SetupVariant>,
): TierSearch[] {
  return entries.flatMap(({ id, sourceOrder, alternatives: [{ when, targets: [target] }] }) => {
    const plan = target.annotate.cycle4TwoLinePc;
    if (target.family !== "two-line-pc" || !plan
      || evaluateCondition(when, windows, { reflect: target.queueBasis.direction === "reflected" }) !== "matched") return [];
    const setup = setups.get(cycle4DuplicateTargetId(target))!;
    const destination = cycle4TwoLineDestination(plan);
    const additional = target.search?.kind === "extend-placeable-next" ? target.search.additional : 0;
    return [{
      search: {
        catalog: [setup], query: { ...query, next: [...build.searchNext] },
        placeableNextCount: build.placeableNextCount + additional, cycle4TwoLinePc: plan,
      },
      decorate: (candidate: SetupCandidate) => ({
        ...candidate,
        cycle4TwoLinePc: plan,
        recommendationLabel: `${recommendationSetupLabel(setup.displayName)} · ${destination}`,
        autoSelect: false,
        policy: { ruleId: id, branchId: "initial", preferred: false },
        score: [sourceOrder],
        reasons: [destination, ...candidate.reasons],
      }),
    }];
  });
}

function compileCycle4Duplicate(bundle: BundleOf<"cycle4-duplicate">) {
  const ir = convertCycle4Duplicate(bundle);
  // The catalog's geometry-level rate must not reach the search's reasons before rule selection.
  const setups = new Map(projectCycle4DuplicateCatalog(bundle, ir).map((setup) =>
    [setup.id, { ...setup, solveRate: undefined }] as const));
  const constraints = new Map(ir.structured?.buildConstraints?.map((constraint) => [constraint.id, constraint]));
  return { ir, setups, constraints };
}

function decorateCycle4Duplicate(
  candidate: SetupCandidate, { entry }: TierMatch, { solveRate, annotate }: Cycle4DuplicateTarget, pool: string,
  startPlaceableNextCount: number,
): SetupCandidate {
  const { conditionLabel, sourceRecommended, computedSolveRate } = annotate;
  const { then } = entry;
  return {
    ...candidate,
    setup: { ...candidate.setup, solveRate },
    score: [Number(solveRate === undefined), -(solveRate ?? 0), sourceRecommended ? 0 : 1,
      candidate.setup.difficulty, entry.sourceOrder],
    reasons: [
      `${pool} duplicate Cycle 4${conditionLabel ? ` · ${conditionLabel}` : ""}`,
      ...(then ? ["Build the opener, then read the following three pieces after one placement."] : []),
      ...candidate.reasons,
      ...(solveRate === undefined ? [] : [`${computedSolveRate ? "SFinder-computed" : "Documented"} PC rate: ${solveRate}%.`]),
    ],
    policy: { ruleId: then?.id ?? entry.id, branchId: then ? "precondition" : "initial", preferred: true },
    ...(then && { cycle4DuplicateOqb: { startPlaceableNextCount } }),
    qbCondition: conditionLabel,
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
  const catalog = [...runtimeCatalog.values()].filter((setup) => {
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
  entry: Pick<TierMatch["entry"], "id" | "then" | "annotate">,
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

function adaptCycle7Qb(bundle: BundleOf<"cycle7-qb">): RecipeBundle {
  let ir: SelectionPolicy | undefined;
  const projected = new Map<string, ReturnType<typeof projectCycle7QbClass>>();
  return {
    ...bundle,
    prepare: ({ query, view }) => {
      const { windows, build } = view;
      const { entries } = ir ??= convertCycle7Qb(bundle);
      if (!entries.length || !requiredWindowsVisible(entries[0].applicability, windows)) return null;
      const pool = sortedSignature(build.pieces);
      let paths = projected.get(pool);
      if (!paths) {
        paths = projectCycle7QbClass(bundle, entries, pool);
        projected.set(pool, paths);
      }
      const catalog: SetupVariant[] = [];
      const matches: TierMatch[] = [];
      const displayNames = new Map<TierMatch, string>();
      for (const { setup, entry, alternatives } of paths) {
        for (const { when, rank: spec, target } of alternatives) {
          const reflect = target.queueBasis.direction === "reflected";
          if (!requiredWindowsVisible(target.applicability, windows)
            || evaluateCondition(when, windows, { reflect }) !== "matched") continue;
          const window = resolveWindow(windows, spec.window, reflect)!;
          const rank = rankCycle7Qb({ rankerId: spec.id, direction: target.direction, window });
          if (rank === "ineligible") continue;
          const match: TierMatch = { setupId: setup.id, entry, rank };
          catalog.push(setup);
          matches.push(match);
          displayNames.set(match, target.annotate!.displayName!);
          break;
        }
      }
      if (!catalog.length) return null;
      return [{
        search: { catalog, query, placeableNextCount: build.placeableNextCount },
        matches,
        decorate: (candidate, match) => ({
          ...candidate,
          setup: { ...candidate.setup, displayName: displayNames.get(match!)! },
          qbCondition: match!.entry.annotate?.conditionLabel,
          reasons: [
            `${pool} Cycle 7 QB · ${match!.entry.annotate?.guidance ?? "QB condition"}`,
            "Builds only the source QB's initial 3P baseline; continuation guidance is currently deferred.",
            ...candidate.reasons,
          ],
        }),
      }];
    },
  };
}

function requiredWindowsVisible(applicability: SelectionApplicability | undefined, windows: QueueView["windows"]) {
  return applicability?.requiredWindows?.every(({ window, distinct }) => {
    const pieces = resolveWindow(windows, window);
    return pieces !== undefined && (!distinct || new Set(pieces).size === pieces.length);
  }) ?? true;
}

function projectCycle7QbClass(bundle: BundleOf<"cycle7-qb">, entries: readonly SelectionEntry[], pool: string) {
  const sources = new Map(bundle.catalog.map((setup) => [setup.id, setup]));
  type RankedPath = { target: SelectionTargetPath; when: QueueCondition; rank: Exclude<SelectionRank, number> };
  const bySource = new Map<string, { entry: SelectionEntry; alternatives: RankedPath[] }>();
  const catalog = expandBoxSetups(entries.flatMap((entry) => {
    const alternatives = entry.alternatives.flatMap<RankedPath>(({ when, rank, targets }) =>
      typeof rank === "number" ? [] : targets
        .filter(({ applicability }) => applicability?.classKeys?.includes(pool))
        .map((target) => ({ target, when, rank })));
    const first = entry.alternatives[0].targets[0];
    if (!bySource.has(first.setupId)) bySource.set(first.setupId, { entry, alternatives });
    if (!alternatives.length) return [];
    const physical = expandEquivalentPlacementVariants([sources.get(first.setupId)!]);
    return [...new Set(alternatives.map(({ target }) => target.transform))].flatMap((transform) =>
      transform === "mirror-x" ? physical.map(mirrorSetup) : physical);
  }));
  return catalog.flatMap((setup) => {
    const source = bySource.get(canonicalSourceSetupId(setup));
    if (!source) return [];
    const direction = isMirroredRuntimeVariant(setup) ? "mirror" : "source";
    const geometry = canonicalSetupGeometryId(setup.id);
    const alternatives = source.alternatives.filter(({ target }) => target.direction === direction
      && (target.geometryId === undefined || target.geometryId === geometry));
    return alternatives.length ? [{ setup, entry: source.entry, alternatives }] : [];
  });
}

function adaptCycle7TwoPlusTwo(bundle: BundleOf<"cycle7-2plus2-qb">): RecipeBundle {
  let ir: SelectionPolicy | undefined;
  return {
    ...bundle,
    prepare: ({ query, view }) => {
      const { entries } = ir ??= convertCycle7TwoPlusTwo(bundle);
      const byId = new Map(entries.flatMap((entry) => entry.alternatives.flatMap(({ when, targets }) =>
        evaluateCondition(when, view.windows) === "matched"
          ? targets.map((target) => [target.setupId, { target, entry }] as const) : [])));
      if (!byId.size) return null;
      const catalog = bundle.catalog.filter(({ id }) => byId.has(id));
      const path = byId.get(catalog[0].id)!.target.search!;
      if (path.kind !== "extend-placeable-next") return null;
      return [{
        search: {
          catalog, query, annotate: () => null,
          placeableNextCount: view.build.placeableNextCount + path.additional,
          scoreForSetup: (setup) => {
            const { target, entry } = byId.get(setup.id)!;
            return [-target.priority!, -entry.annotate!.goodSavePercent!, entry.sourceOrder, ...candidateScore(setup)];
          },
        },
        decorate: (candidate) => {
          const { conditionLabel, displayName, recommendationLabel, goodSavePercent, autoSelect } =
            byId.get(candidate.setup.id)!.entry.annotate!;
          return {
            ...candidate,
            setup: { ...candidate.setup, displayName: displayName! },
            qbCondition: conditionLabel,
            recommendationLabel,
            goodSavePercent,
            autoSelect,
            reasons: [
              displayName!, "Cycle 7 QB: 2 prior pieces + 2 next-bag pieces; retain prior T.",
              `Source-entry Good Save: ${goodSavePercent}%.`, ...candidate.reasons,
            ],
          };
        },
      }];
    },
  };
}

function adaptCycle7Advanced4p(bundle: BundleOf<"cycle7-advanced-4p">): RecipeBundle {
  let ir: SelectionPolicy | undefined;
  let structured: SelectionPolicy | undefined;
  let byId: Map<string, SetupVariant> | undefined;
  return {
    ...bundle,
    prepare: ({ query, view }) => {
      const { windows, build } = view;
      const projected = catalogForBundle(bundle);
      byId ??= new Map(projected.map((setup) => [setup.id, setup]));
      const { entries } = ir ??= convertCycle7Advanced4p(bundle);
      const groups = new Map<number, {
        catalog: SetupVariant[];
        metadata: Map<string, { rate?: number; saved?: Piece }>;
      }>();
      for (const entry of entries) {
        const [target] = entry.alternatives.find(({ when }) => evaluateCondition(when, windows) === "matched")?.targets ?? [];
        if (target?.search?.kind !== "extend-placeable-next") continue;
        const { additional, savedPieceWindow } = target.search;
        const cap = build.placeableNextCount + additional;
        let group = groups.get(cap);
        if (!group) {
          group = { catalog: [], metadata: new Map() };
          groups.set(cap, group);
        }
        group.catalog.push(byId.get(target.setupId)!);
        group.metadata.set(target.setupId, {
          rate: entry.annotate?.goodCycle8EntryRate,
          saved: savedPieceWindow ? resolveWindow(windows, savedPieceWindow)?.[0] : undefined,
        });
      }
      if (!groups.size) return null;
      structured ??= convertStructured({ ...bundle, kind: "structured" });
      return [...groups].map(([placeableNextCount, { catalog, metadata }]) => ({
        search: {
          catalog, query: { ...query, next: [...build.searchNext] }, placeableNextCount,
          annotate: (setup) => evaluateStructuredAnnotation(structured, setup, projected, windows),
          scoreForSetup: (setup) => [-(metadata.get(setup.id)!.rate ?? 0), ...candidateScore(setup)],
        },
        decorate: (candidate) => {
          const { rate, saved } = metadata.get(candidate.setup.id)!;
          return {
            ...candidate,
            goodCycle8EntryRate: rate,
            reasons: [
              "Advanced 4P setup built from the previous bag's three pieces and the selected fourth piece.",
              ...(saved ? [`HOLD the first ${saved} from the next bag and place NEXT[1].`] : []),
              ...(rate === undefined ? [] : [`Documented good Cycle 8 entry rate: ${rate}%.`]),
              ...candidate.reasons,
            ],
          };
        },
      }));
    },
  };
}

type Cycle8Bundle = BundleOf<"cycle8-iox" | "cycle8-ljx" | "cycle8-tx">;
type ReplacementClass = `${Piece}>${Piece}`;
type Cycle8Path = TierMatch & { entry: SelectionEntry; target: SelectionTargetPath };

function adaptCycle8(bundle: Cycle8Bundle, compile: () => SelectionPolicy): RecipeBundle {
  let ir: SelectionPolicy | undefined;
  return {
    ...bundle,
    prepare: ({ query, view }, family) => {
      const { extraPiece, replacedPiece } = view.replacement!;
      const exactClass = `${extraPiece}>${replacedPiece}` as const;
      const { entries, setupCycle } = ir ??= compile();
      const paths = matchCycle8Paths(entries, exactClass, family, view.windows);
      const catalog = bundle.catalog.filter(({ id }) => paths.has(id));
      if ((family === "qb" || family === "oqb") && !catalog.length) return null;
      return [{
        search: {
          catalog, query: { ...query, next: [...view.build.searchNext] }, setupCycle,
          placeableNextCount: view.build.placeableNextCount,
          scoreForSetup: (setup) => {
            const path = paths.get(setup.id);
            const sourceOrder = path?.target.sourceOrder ?? Number.MAX_SAFE_INTEGER;
            const score = bundle.kind === "cycle8-ljx"
              ? [path?.rank ?? (family === "general-4p" ? 0 : 1),
                ...(extraPiece === "L" && setup.solveRate !== undefined ? [-setup.solveRate] : []), sourceOrder]
              : [sourceOrder];
            return [...score, ...candidateScore(setup)];
          },
        },
        matches: family === "oqb" ? [...paths.values()] : undefined,
        decorate: (candidate) => decorateCycle8(candidate, paths.get(candidate.setup.id)!, exactClass, bundle.kind, query),
      }];
    },
  };
}

function matchCycle8Paths(
  entries: readonly SelectionEntry[], exactClass: ReplacementClass, family: TierStep["family"], windows: QueueView["windows"],
) {
  const paths = new Map<string, Cycle8Path>();
  for (const entry of entries) {
    for (const { when, rank, targets } of entry.alternatives) {
      for (const target of targets) {
        if ((family !== undefined && target.family !== family) || !target.applicability?.exactClasses?.includes(exactClass)
          || evaluateCondition(when, windows, { reflect: target.queueBasis.direction === "reflected" }) !== "matched") continue;
        // Tx uses the last matching rule's metadata, without changing projected catalog order.
        paths.set(target.setupId, { setupId: target.setupId, entry, rank: rank as number, target });
      }
    }
  }
  return paths;
}

function decorateCycle8(
  candidate: SetupCandidate, { entry, target }: Cycle8Path, exactClass: ReplacementClass,
  kind: Cycle8Bundle["kind"], query: TierContext["query"],
): SetupCandidate | null {
  const { family, annotate } = target;
  if (family === "qb" || family === "oqb") {
    const { conditionLabel, recommendationLabel, postBuildHold } = annotate!;
    const reasons = family === "qb" ? [
      `Cycle 8 ${exactClass} direct QB · exact HOLD/ACTIVE/NEXT condition.`,
      ...(postBuildHold ? [`The normalized queue window preserves ${postBuildHold} in HOLD after the 3P build.`] : []),
    ] : [`Cycle 8 ${exactClass} OQB precondition · exact staged queue policy.`];
    let branchId = entry.branchId;
    if (family === "oqb") {
      const plan = entry.then!;
      const branch = selectCycle8TxBranch(plan, exactClass as Cycle8TxExactClass, query, candidate.plan);
      if (!branch && !query.includePendingOqb) return null;
      const { placedCount } = plan.checkpoint;
      branchId = query.includePendingOqb ? "precondition" : branch!.id;
      reasons.push(query.includePendingOqb ? `Observe the continuation after ${placedCount} placement(s).`
        : `Observe the selected ${branch!.id} branch after ${placedCount} placement(s).`);
    }
    return {
      ...candidate,
      reasons: [...reasons, ...candidate.reasons],
      policy: { ruleId: entry.id, branchId: branchId!, preferred: true },
      qbCondition: conditionLabel,
      recommendationLabel,
    };
  }
  const familyLabel = family === "general-3p" ? "General 3P" : family === "two-line-pc" ? "2L" : "General 4P";
  const twoLinePc = annotate?.twoLinePc;
  const direction = twoLinePc?.directions.find((item) => item.exactClass === exactClass);
  return {
    ...candidate,
    reasons: [
      `Classified as Cycle 8 ${exactClass} from the exact seven-piece replacement window.`,
      `${familyLabel} source family${kind === "cycle8-iox" ? "; ranked by source order" : ""}.`,
      ...(annotate?.sourceRecommended === false ? ["The source marks this exact class as non-recommended."] : []),
      ...(twoLinePc && direction
        ? [`2L occurs with ${twoLinePc.probabilityPercent}% source probability and proceeds to Cycle ${direction.nextCycle} ${direction.nextClass}.`]
        : []),
      ...candidate.reasons,
    ],
  };
}

function selectCycle8TxBranch(
  { checkpoint }: OqbPlan, exactClass: Cycle8TxExactClass, query: TierContext["query"], buildPlan: SetupCandidate["plan"],
) {
  const after = cycle8TxQueueAfterBuildPlan(query, buildPlan);
  if (!after || checkpoint.observe.kind !== "cycle8-post-build-seven") return undefined;
  const source = cycle8TxSourceQueueState(after, exactClass);
  const { branchObservation } = checkpoint.observe;
  return checkpoint.branches.find(({ when }) => {
    if (branchObservation.kind === "post-build-next-slot") {
      return when.kind === "piece-in" && when.pieces.includes(source.next[branchObservation.index]);
    }
    return when.kind === "cycle8-post-build" && cycle8TxPostBuildPredicateMatches(when.predicate, source);
  }) ?? checkpoint.fallback;
}
