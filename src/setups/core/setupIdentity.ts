import type { SetupVariant } from "../schema";

function withoutBoxSuffix(id: string): string {
  return id.split("--box-")[0];
}

export function canonicalSetupGeometryId(id: string): string {
  return withoutBoxSuffix(id).replace(/--mirror$/, "");
}

export function canonicalSourceSetupId(setup: Pick<SetupVariant, "id" | "policySourceId">): string {
  return canonicalSetupGeometryId(setup.policySourceId ?? setup.id);
}

export function isMirroredRuntimeVariant(setup: Pick<SetupVariant, "id" | "derivedVariant">): boolean {
  return setup.derivedVariant === "mirror" || withoutBoxSuffix(setup.id).endsWith("--mirror");
}
