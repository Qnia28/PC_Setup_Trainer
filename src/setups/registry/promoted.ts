import manifest from "../../../setups/catalog-manifest.json";
import cycle4DuplicateClassIndex from "../../../setups/cycle-4-duplicate-class-index.json";
import cycle4DuplicateIPolicy from "../../../setups/cycle-4-duplicate-i-policy.json";
import cycle4DuplicateISetups from "../../../setups/cycle-4-duplicate-i-setups.json";
import cycle4DuplicateLjPolicy from "../../../setups/cycle-4-duplicate-lj-policy.json";
import cycle4DuplicateLjSetups from "../../../setups/cycle-4-duplicate-lj-setups.json";
import cycle4DuplicateOPolicy from "../../../setups/cycle-4-duplicate-o-policy.json";
import cycle4DuplicateOSetups from "../../../setups/cycle-4-duplicate-o-setups.json";
import cycle4DuplicateSzPolicy from "../../../setups/cycle-4-duplicate-sz-policy.json";
import cycle4DuplicateSzSetups from "../../../setups/cycle-4-duplicate-sz-setups.json";
import cycle4DuplicateTPolicy from "../../../setups/cycle-4-duplicate-t-policy.json";
import cycle4DuplicateTSetups from "../../../setups/cycle-4-duplicate-t-setups.json";
import noIQb from "../../../setups/QB/cycle-6-no-i-qb-setups.json";
import noIQbPolicy from "../../../setups/QB/cycle-6-no-i-qb-policy.json";
import noLjQb from "../../../setups/QB/cycle-6-no-lj-qb-setups.json";
import noLjQbPolicy from "../../../setups/QB/cycle-6-no-lj-qb-policy.json";
import noOQb from "../../../setups/QB/cycle-6-no-o-qb-setups.json";
import noOQbPolicy from "../../../setups/QB/cycle-6-no-o-qb-policy.json";
import noSzQb from "../../../setups/QB/cycle-6-no-sz-qb-setups.json";
import noSzQbPolicy from "../../../setups/QB/cycle-6-no-sz-qb-policy.json";
import noTQb from "../../../setups/QB/cycle-6-no-t-qb-setups.json";
import noTQbPolicy from "../../../setups/QB/cycle-6-no-t-qb-policy.json";
import type { Piece } from "../../engine/types";
import {
  setupPolicyForCycle, setupsForCycle, setupsForCycle2Advanced3P, setupsForCycle2General,
  setupsForCycle3Class, setupsForCycle4Class, setupsForCycle5Class, setupsForCycle6Class,
} from "../catalog";
import { cycle1AdvancedQbRegistryEntry } from "../cycle1AdvancedQbCatalog";
import { cycle2AdvancedQbRegistryEntry } from "../cycle2AdvancedQbCatalog";
import { cycle4ClassDescriptors, cycle4PiecePairKey } from "../cycle4Catalog";
import { cycle4NoSzOqbRegistryEntry } from "../cycle4NoSzOqbCatalog";
import { promotedCycle5AdvancedEntries } from "../cycle5AdvancedCatalog";
import { cycle5ClassDescriptors } from "../cycle5Catalog";
import { cycle5PiecePairKey } from "../cycle5Context";
import { cycle7Advanced4pRegistryEntry } from "../cycle7Advanced4pCatalog";
import { cycle7QbRegistryEntry } from "../cycle7QbCatalog";
import { cycle7TwoPlusTwoRegistryEntry } from "../cycle7TwoPlusTwoCatalog";
import { cycle8IoxRegistryEntries } from "../cycle8IoxCatalog";
import { cycle8LjxRegistryEntry } from "../cycle8LjxCatalog";
import { cycle8TxRegistryEntry } from "../cycle8TxCatalog";
import type { StructuredSetupPolicy } from "../policy";
import type { SetupVariant } from "../schema";
import { promotedCycle2DuplicateEntries } from "./cycle2Duplicate";
import { promotedCycle4DuplicateEntries } from "./cycle4Duplicate";
import type { BundleClassRoute, BundleOf, BundleRegistry } from "./types";

const { cycles } = manifest;

function structured(
  cycle: BundleOf<"structured">["cycle"],
  file: { setups: string; runtimeEnabled: boolean },
  catalog: readonly SetupVariant[],
  policy?: StructuredSetupPolicy,
  route?: BundleClassRoute,
): BundleOf<"structured"> {
  return {
    kind: "structured", cycle, sourcePath: file.setups, bundleId: `promoted:${file.setups}`,
    active: cycles[cycle].runtimeEnabled && file.runtimeEnabled, catalog, policy, route,
  };
}

function pieceClasses<K extends string>(
  classes: Record<K, readonly Piece[]>,
  materialize: (fileClass: K, piece: Piece, route: BundleClassRoute) => BundleOf<"structured">,
): BundleOf<"structured">[] {
  return (Object.keys(classes) as K[]).flatMap((fileClass) =>
    classes[fileClass].map((piece, index) => materialize(fileClass, piece, {
      classKey: piece,
      sourceDirection: index === 0 ? "source-basis" : "horizontal-runtime-mirror",
    })));
}

const cycle3Classes = { o: ["O"], t: ["T"], i: ["I"], lj: ["L", "J"], sz: ["S", "Z"] } as const;
const cycle6Classes = { "no-i": ["I"], "no-lj": ["L", "J"], "no-o": ["O"], "no-sz": ["S", "Z"], "no-t": ["T"] } as const;
const cycle6QbFiles = {
  "no-i": [noIQb, noIQbPolicy],
  "no-lj": [noLjQb, noLjQbPolicy],
  "no-o": [noOQb, noOQbPolicy],
  "no-sz": [noSzQb, noSzQbPolicy],
  "no-t": [noTQb, noTQbPolicy],
} as const;

let registry: BundleRegistry | undefined;

export function promotedRegistry(): BundleRegistry {
  return registry ??= [
    structured(1, cycles[1], setupsForCycle(1)),
    cycle1AdvancedQbRegistryEntry,
    structured(2, cycles[2], setupsForCycle2General(), setupPolicyForCycle(2)),
    { ...structured(2, cycles[2].additionalCatalogs[0], setupsForCycle2Advanced3P(), setupPolicyForCycle(2)),
      role: "advanced-3p" },
    cycle2AdvancedQbRegistryEntry,
    ...promotedCycle2DuplicateEntries(cycles[2]),
    ...pieceClasses(cycle3Classes, (file, piece, route) =>
      structured(3, cycles[3].classFiles[file], setupsForCycle3Class(piece), setupPolicyForCycle(3, piece), route)),
    ...cycle4ClassDescriptors.map(({ missingPieces, sourceDirection, sourceFileClass }) =>
      structured(4, cycles[4].classFiles[sourceFileClass as keyof typeof cycles[4]["classFiles"]],
        setupsForCycle4Class(missingPieces), undefined, { classKey: cycle4PiecePairKey(missingPieces), sourceDirection })),
    ...promotedCycle4DuplicateEntries(cycles[4], {
      "cycle-4-duplicate-class-index.json": cycle4DuplicateClassIndex,
      "cycle-4-duplicate-i-policy.json": cycle4DuplicateIPolicy,
      "cycle-4-duplicate-i-setups.json": cycle4DuplicateISetups,
      "cycle-4-duplicate-lj-policy.json": cycle4DuplicateLjPolicy,
      "cycle-4-duplicate-lj-setups.json": cycle4DuplicateLjSetups,
      "cycle-4-duplicate-o-policy.json": cycle4DuplicateOPolicy,
      "cycle-4-duplicate-o-setups.json": cycle4DuplicateOSetups,
      "cycle-4-duplicate-sz-policy.json": cycle4DuplicateSzPolicy,
      "cycle-4-duplicate-sz-setups.json": cycle4DuplicateSzSetups,
      "cycle-4-duplicate-t-policy.json": cycle4DuplicateTPolicy,
      "cycle-4-duplicate-t-setups.json": cycle4DuplicateTSetups,
    }),
    cycle4NoSzOqbRegistryEntry,
    ...cycle5ClassDescriptors.map(({ firstBagPieces, sourceDirection, sourceFileClass }) =>
      structured(5, cycles[5].classFiles[sourceFileClass as keyof typeof cycles[5]["classFiles"]],
        setupsForCycle5Class(firstBagPieces), undefined, { classKey: cycle5PiecePairKey(firstBagPieces), sourceDirection })),
    ...promotedCycle5AdvancedEntries,
    ...pieceClasses(cycle6Classes, (file, piece, route) =>
      structured(6, cycles[6].classFiles[file].general, setupsForCycle6Class(piece), setupPolicyForCycle(6, piece), route)),
    ...(Object.keys(cycle6QbFiles) as Array<keyof typeof cycle6QbFiles>).map((file) => {
      const [catalog, policy] = cycle6QbFiles[file];
      return {
        ...structured(6, cycles[6].classFiles[file].qb, catalog as SetupVariant[], policy as unknown as StructuredSetupPolicy),
        projectSource: true,
      };
    }),
    structured(7, cycles[7], setupsForCycle(7), setupPolicyForCycle(7)),
    cycle7QbRegistryEntry,
    cycle7TwoPlusTwoRegistryEntry,
    cycle7Advanced4pRegistryEntry,
    cycle8IoxRegistryEntries.I, cycle8IoxRegistryEntries.O, cycle8LjxRegistryEntry, cycle8TxRegistryEntry,
  ];
}

/** A file can represent two class routes. Explicit selection changes activation, not projection. */
export function selectPromotedFile(path: string, bundleId = `promoted:${path}`): BundleRegistry {
  return promotedRegistry().filter((bundle) => bundle.sourcePath === path)
    .map((bundle) => ({
      ...bundle, bundleId, reportSource: true,
      active: bundle.kind === "cycle2-duplicate" || bundle.kind === "cycle4-duplicate"
        ? bundle.policy.reviewStatus === "reviewed" : true,
    }));
}
