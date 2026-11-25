import { formatPieceSetForDisplay } from "../../engine/pieceDisplay";
import type { Piece } from "../../engine/types";
import { canonicalSourceSetupId, isMirroredRuntimeVariant } from "../core/setupIdentity";
import { fitsCycle3BuildPool } from "../cycle3Context";
import { cycle4ClassLabel } from "../cycle4Catalog";
import { fitsCycle4BuildPool } from "../cycle4Context";
import { fitsCycle6BuildPool } from "../cycle6Context";
import { convertCycle4NoSzOqb } from "../policy/convert/cycle4NoSzOqb";
import { convertStructured } from "../policy/convert/structured";
import { evaluateCondition } from "../policy/evaluateCondition";
import type { StructuredSelection } from "../policy/selectionIr";
import type { RecommendationCatalogSearch, SetupCandidate } from "../query";
import { catalogForBundle } from "../registry/projection";
import type { BundleOf, BundleRegistry } from "../registry/types";
import type { SetupVariant } from "../schema";
import type { QueueView } from "../view/types";
import type { RecipeBundle, RecipeRegistry } from "./recipe";
import { evaluateStructuredAnnotation } from "./structuredAnnotation";

const adaptedRegistries = new WeakMap<BundleRegistry, RecipeRegistry>();

export function adaptStageBRegistry(registry: BundleRegistry): RecipeRegistry {
  const cached = adaptedRegistries.get(registry);
  if (cached) return cached;
  const adapted = registry.flatMap<RecipeBundle>((bundle) => {
    if (!bundle.active) return [];
    if (bundle.kind === "cycle4-no-sz-oqb") return [adaptCycle4Oqb(bundle)];
    if (bundle.kind !== "structured") return [];
    switch (bundle.cycle) {
      case 1:
      case 3:
      case 4:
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
      const catalog = cycle === 3 ? policyCatalog.filter((setup) => fitsCycle3BuildPool(setup, buildPool))
        : cycle === 4 ? projected.filter((setup) => fitsCycle4BuildPool(setup, buildPool))
          : cycle === 6 ? projected.filter((setup) => fitsCycle6BuildPool(setup, buildPool)) : projected;
      const search: RecommendationCatalogSearch = {
        catalog,
        query: { ...query, next: [...view.build.searchNext] },
        placeableNextCount: view.build.placeableNextCount,
        annotate: policy ? (setup) => evaluateStructuredAnnotation(ir, setup, policyCatalog, view.windows) : undefined,
        // Positional search consumers still read the legacy policy fields during migration.
        policy,
        policyPrefix: cycle === 3 ? [...view.windows["new-bag"]!] : undefined,
        policyCatalog: cycle === 1 ? undefined : policyCatalog,
      };
      return [{
        search,
        initialEligibility: cycle === 3 ? ir.structured?.initialEligibility : undefined,
        decorate: cycle === 4 ? withReason(cycle4ClassReason(view.classKey!))
          : cycle === 6 && route ? withReason(`Classified as Cycle 6 No ${route.classKey} from the first six pieces.`)
            : undefined,
      }];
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
