import type { Piece } from "../../../engine/types";
import { isMirroredRuntimeVariant } from "../../core/setupIdentity";
import type { SetupVariant } from "../../schema";
import type { SelectionTargetPath } from "../selectionIr";

export function cycle8ProjectedTarget(
  setup: SetupVariant,
  entry: { familyKind: NonNullable<SelectionTargetPath["family"]>; sourceOrder: number },
  exactClass: `${Piece}>${Piece}`,
  reflectQueue = false,
): SelectionTargetPath {
  return {
    setupId: setup.id,
    binding: "exact",
    applicability: { exactClasses: [exactClass] },
    direction: isMirroredRuntimeVariant(setup) ? "mirror" : "source",
    queueBasis: { direction: reflectQueue ? "reflected" : "observed" },
    family: entry.familyKind,
    sourceOrder: entry.sourceOrder,
  };
}

export function cycle8VariantClass<T extends string>(
  setup: SetupVariant,
  { sourceClass, exactClasses, mirrorMode }: { sourceClass: T; exactClasses: readonly T[]; mirrorMode: string },
): T {
  return mirrorMode === "exact-class" && isMirroredRuntimeVariant(setup)
    ? exactClasses.find((exactClass) => exactClass !== sourceClass) ?? sourceClass
    : sourceClass;
}
