import type { Piece } from "../../../engine/types";
import { sortedSignature } from "../../core/pieces";
import { canonicalSourceSetupId, isMirroredRuntimeVariant } from "../../core/setupIdentity";
import { cycle7Advanced4pEntryForSetup, cycle7Advanced4pGoodCycle8Rate } from "../../cycle7Advanced4pCatalog";
import { catalogForBundle } from "../../registry/projection";
import type { BundleOf } from "../../registry/types";
import type { QueueCondition } from "../queueCondition";
import type { SelectionAlternative, SelectionPolicy, SelectionTargetPath } from "../selectionIr";

export function convertCycle7Advanced4p(bundle: BundleOf<"cycle7-advanced-4p">): SelectionPolicy {
  const { policy } = bundle;
  const { conditionalVariants, fallbackClasses } = policy.runtimePolicy;
  const excluded = new Set(conditionalVariants.filter(({ requiresOqb }) => requiresOqb)
    .flatMap(({ branches }) => branches.map(({ setupId }) => setupId)));
  const fallback = new Set(fallbackClasses.flatMap(({ classes }) =>
    classes.map((key) => sortedSignature([...key] as Piece[]))));
  return {
    entries: catalogForBundle(bundle).flatMap((setup, sourceOrder) => {
      if (excluded.has(canonicalSourceSetupId(setup))) return [];
      const rule = cycle7Advanced4pEntryForSetup(setup, policy);
      if (!rule || rule.nextBagSourcePosition !== 0 || fallback.has(sortedSignature(rule.previousBagPieces))) return [];
      const { previousBagPieces, fourthPieceFromNextBag, requiredHeldPieceAfterBuild } = rule;
      if (previousBagPieces.length !== 3 || sortedSignature(setup.pieceSignature) !==
        sortedSignature([...previousBagPieces, fourthPieceFromNextBag])) return [];

      const target: SelectionTargetPath = {
        setupId: setup.id,
        binding: "exact",
        queueBasis: { direction: "observed" },
        direction: isMirroredRuntimeVariant(setup) ? "mirror" : "source",
      };
      const build: QueueCondition = { op: "multiset", window: { base: "build" }, pieces: previousBagPieces };
      const alternatives: SelectionAlternative[] = [];
      if (requiredHeldPieceAfterBuild === null) alternatives.push({
        rank: 0,
        when: { op: "all", of: [build, {
          op: "prefix-in", window: { base: "following-bag", length: 1 }, values: [fourthPieceFromNextBag],
        }] },
        targets: [{ ...target, search: { kind: "extend-placeable-next", additional: 1 } }],
      });
      alternatives.push({
        rank: 0,
        when: { op: "all", of: [build, requiredHeldPieceAfterBuild === null ? {
          op: "prefix-in", window: { base: "following-bag", start: 1, length: 1 }, values: [fourthPieceFromNextBag],
        } : {
          op: "prefix-in", window: { base: "following-bag", length: 2 }, values: [`${requiredHeldPieceAfterBuild}${fourthPieceFromNextBag}`],
        }] },
        targets: [{ ...target, search: {
          kind: "extend-placeable-next", additional: 2, savedPieceWindow: { base: "following-bag", length: 1 },
        } }],
      });
      return [{
        id: setup.id,
        sourceOrder,
        annotate: { goodCycle8EntryRate: cycle7Advanced4pGoodCycle8Rate(setup, policy) },
        alternatives,
      }];
    }),
  };
}
