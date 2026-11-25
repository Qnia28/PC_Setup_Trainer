import { PIECES, type Cycle, type Piece } from "../engine/types";
import { piecePairKey } from "../setups/core/pieces";
import { cycle4ClassDescriptors } from "../setups/cycle4Catalog";
import { cycle5ClassDescriptors } from "../setups/cycle5Catalog";
import type { StructuredSetupPolicy } from "../setups/policy";
import { promotedRegistry, selectPromotedFile } from "../setups/registry/promoted";
import type { BundleClassRoute, BundleRegistry } from "../setups/registry/types";
import type { SetupVariant, TargetPlacement } from "../setups/schema";

export type SetupTestCatalogGroup = "promoted" | "draft";

export interface SetupTestCatalogDescriptor {
  id: string;
  label: string;
  cycle: Cycle;
  group: SetupTestCatalogGroup;
  variant: "general" | "qb";
  setupPath: string;
}

function requiredPolicy<T>(policy: unknown, descriptor: SetupTestCatalogDescriptor): T {
  if (!policy || typeof policy !== "object") {
    throw new Error(`${descriptor.label} requires its matching policy file.`);
  }
  return policy as T;
}

function draftClassRoutes(cycle: Cycle, path: string): BundleClassRoute[] {
  const promotedRoutes = promotedRegistry().flatMap(({ sourcePath, route }) =>
    sourcePath?.toLowerCase() === path && route ? [route] : []);
  if (promotedRoutes.length > 0) return promotedRoutes;

  if (cycle === 3) {
    const fileClass = /(?:^|[-/])extra-(o|t|i|lj|sz)(?:[-/]|$)/i.exec(path)?.[1];
    return fileClass ? [...fileClass.toUpperCase()].map((piece, index) => ({
      classKey: piece, sourceDirection: index === 0 ? "source-basis" : "horizontal-runtime-mirror",
    })) : [];
  }
  const fileClass = cycle === 4 ? /(?:^|\/)cycle-4-(no-[a-z]+)-setups\.json$/.exec(path)?.[1]
    : cycle === 5 ? /(?:^|\/)cycle-5-(?:advanced-)?([a-z]+)(?:-qb-oqb)?-setups\.json$/.exec(path)?.[1]
      : undefined;
  if (!fileClass) return [];
  const descriptors = cycle === 4 ? cycle4ClassDescriptors : cycle5ClassDescriptors;
  return descriptors.filter((descriptor) => descriptor.sourceFileClass === fileClass)
    .map((descriptor) => ({
      classKey: piecePairKey("missingPieces" in descriptor ? descriptor.missingPieces : descriptor.firstBagPieces),
      sourceDirection: descriptor.sourceDirection,
    }));
}

export function setupTestDraftRegistry(
  descriptor: SetupTestCatalogDescriptor, catalog: SetupVariant[], rawPolicy: unknown,
): BundleRegistry {
  const { cycle, setupPath, id: bundleId, variant } = descriptor;
  const path = setupPath.toLowerCase();
  const base = { bundleId, sourcePath: setupPath, active: true, reportSource: true, catalog };
  if (cycle === 2 && variant === "qb") {
    return [{ ...base, kind: "cycle2-qb", cycle, policy: requiredPolicy(rawPolicy, descriptor), includeRuntimeDisabled: true }];
  }
  if ((rawPolicy as { draftKind?: string } | null)?.draftKind === "cycle4-no-sz-staged-oqb-policy") {
    throw new Error("Select the promoted Cycle 4 No SZ OQB policy for staged recommendations.");
  }
  const routes = draftClassRoutes(cycle, path);
  const projections = routes.length > 0 ? routes : [undefined];
  if (cycle === 5 && variant === "qb") {
    return projections.map((route) => ({
      ...base, kind: "cycle5-advanced", cycle, route, policy: requiredPolicy(rawPolicy, descriptor),
    }));
  }
  if (cycle === 7 && variant === "qb") {
    return path.includes("2plus2")
      ? [{ ...base, kind: "cycle7-2plus2-qb", cycle, policy: requiredPolicy(rawPolicy, descriptor) }]
      : [{ ...base, kind: "cycle7-qb", cycle, policy: requiredPolicy(rawPolicy, descriptor) }];
  }
  if (cycle === 7 && /(?:^|[-/])4p(?:[-/]|$)/.test(path)) {
    return [{ ...base, kind: "cycle7-advanced-4p", cycle, policy: requiredPolicy(rawPolicy, descriptor), projectSource: true }];
  }
  const candidate = rawPolicy as StructuredSetupPolicy | null;
  const policy = Array.isArray(candidate?.selectionRules)
    ? { ...candidate, metrics: Array.isArray(candidate.metrics) ? candidate.metrics : [] }
    : undefined;
  return projections.map((route) => ({
    ...base, kind: "structured", cycle, route, policy, projectSource: true,
    ...(cycle === 2 && /advanced-3p/.test(path) ? { role: "advanced-3p" as const } : {}),
  }));
}

export const promotedSetupTestCatalogs: SetupTestCatalogDescriptor[] = [
  ...new Map(promotedRegistry().flatMap(({ cycle, sourcePath }) =>
    cycle !== 8 && sourcePath ? [[sourcePath, {
      id: `promoted:${sourcePath}`,
      label: sourcePath.split("/").at(-1)!,
      cycle,
      group: "promoted" as const,
      variant: /(^|\/)QB\//i.test(sourcePath) || /-qb-/i.test(sourcePath) ? "qb" as const : "general" as const,
      setupPath: sourcePath,
    }] as const] : [])).values(),
].sort((left, right) => left.cycle - right.cycle || left.label.localeCompare(right.label));

function isPiece(value: unknown): value is Piece {
  return typeof value === "string" && (PIECES as readonly string[]).includes(value);
}

export async function fetchDraftSetupTestCatalogs(): Promise<SetupTestCatalogDescriptor[]> {
  const response = await fetch("/__setup_test/drafts", { headers: { accept: "application/json" } });
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) return [];
  const value = await response.json() as {
    catalogs?: Array<{ id: string; label: string; cycle: number; variant: "general" | "qb" }>;
  };
  return (value.catalogs ?? []).flatMap((catalog) => {
    if (!Number.isInteger(catalog.cycle) || catalog.cycle < 1 || catalog.cycle > 7) return [];
    return [{
      id: `draft:${catalog.id}`,
      label: catalog.label,
      cycle: catalog.cycle as Cycle,
      group: "draft" as const,
      variant: catalog.variant,
      setupPath: catalog.id,
    }];
  });
}

function normalizePlacement(value: unknown, setupId: string, index: number): TargetPlacement | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (!isPiece(record.piece) || !Array.isArray(record.cells)) return null;
  const cells = record.cells.flatMap((cell) => {
    if (!cell || typeof cell !== "object") return [];
    const { x, y } = cell as { x?: unknown; y?: unknown };
    return Number.isInteger(x) && Number.isInteger(y) ? [{ x: x as number, y: y as number }] : [];
  });
  if (cells.length !== 4) return null;
  return {
    id: typeof record.id === "string" && record.id ? record.id : `${setupId}-p${index}`,
    piece: record.piece,
    cells,
  };
}

export function normalizeSetupTestCatalog(raw: unknown, descriptor: SetupTestCatalogDescriptor): SetupVariant[] {
  const values = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { records?: unknown }).records)
      ? (raw as { records: unknown[] }).records
      : [];
  const normalized = values.flatMap((value, index) => {
    if (!value || typeof value !== "object") return [];
    const record = value as Record<string, unknown>;
    const id = typeof record.id === "string" && record.id ? record.id : `${descriptor.id}-${index}`;
    if (!Array.isArray(record.placements)) return [];
    const placements = record.placements.map((placement, placementIndex) =>
      normalizePlacement(placement, id, placementIndex));
    if (placements.some((placement) => placement === null) || placements.length < 1 || placements.length > 8) return [];
    const validPlacements = placements as TargetPlacement[];
    const signature = Array.isArray(record.pieceSignature) && record.pieceSignature.every(isPiece)
      ? record.pieceSignature as Piece[]
      : validPlacements.map(({ piece }) => piece);
    if (signature.length !== validPlacements.length) return [];
    const difficulty = typeof record.difficulty === "number"
      && Number.isInteger(record.difficulty)
      && record.difficulty >= 1
      && record.difficulty <= 5
      ? record.difficulty as 1 | 2 | 3 | 4 | 5
      : 3;
    const setup: SetupVariant = {
      id,
      cycle: descriptor.cycle,
      family: typeof record.family === "string" ? record.family : descriptor.label.replace(/-setups\.json$/i, ""),
      displayName: typeof record.displayName === "string"
        ? record.displayName
        : typeof record.name === "string" ? record.name : id,
      pieceSignature: signature,
      placements: validPlacements,
      difficulty,
      reviewStatus: record.reviewStatus === "reviewed" ? "reviewed" : "draft",
    };
    if (record.geometryKind === "solution-shadow") setup.geometryKind = "solution-shadow";
    if (typeof record.formLabel === "string") setup.formLabel = record.formLabel;
    if (record.side === "left" || record.side === "right" || record.side === "neutral") setup.side = record.side;
    if (typeof record.recommendationGroup === "string") setup.recommendationGroup = record.recommendationGroup;
    if (Array.isArray(record.equivalentPlacementVariants)) {
      setup.equivalentPlacementVariants = record.equivalentPlacementVariants.flatMap((value) => {
        if (!value || typeof value !== "object") return [];
        const variant = value as Record<string, unknown>;
        if (typeof variant.id !== "string" || !Array.isArray(variant.translations)) return [];
        const translations = variant.translations.flatMap((translation) => {
          if (!translation || typeof translation !== "object") return [];
          const item = translation as Record<string, unknown>;
          return typeof item.placementId === "string"
            && Number.isInteger(item.dx)
            && Number.isInteger(item.dy)
            ? [{ placementId: item.placementId, dx: item.dx as number, dy: item.dy as number }]
            : [];
        });
        return translations.length === variant.translations.length
          ? [{ id: variant.id, translations }]
          : [];
      });
    }
    if (typeof record.fumen === "string") setup.fumen = record.fumen;
    if (typeof record.mirrorOf === "string") setup.mirrorOf = record.mirrorOf;
    if (typeof record.mirroredVariantId === "string") setup.mirroredVariantId = record.mirroredVariantId;
    if (typeof record.solveRate === "number") setup.solveRate = record.solveRate;
    if (typeof record.mirroredSolveRate === "number") setup.mirroredSolveRate = record.mirroredSolveRate;
    if (typeof record.saves === "number") setup.saves = record.saves;
    if (typeof record.bestsave === "boolean") setup.bestsave = record.bestsave;
    if (typeof record.runtimeEligible === "boolean") setup.runtimeEligible = record.runtimeEligible;
    if (record.saveMetricKind === "percentage" || record.saveMetricKind === "project-priority") {
      setup.saveMetricKind = record.saveMetricKind;
    }
    if (typeof record.priority === "number") setup.priority = record.priority;
    return [setup];
  });
  const seenIds = new Set<string>();
  return normalized.filter(({ id }) => {
    if (seenIds.has(id)) return false;
    seenIds.add(id);
    return true;
  });
}

async function loadDraft(descriptor: SetupTestCatalogDescriptor): Promise<{ catalog: unknown; policy: unknown }> {
  const parameters = new URLSearchParams({ id: descriptor.setupPath });
  const response = await fetch(`/__setup_test/draft?${parameters}`, { headers: { accept: "application/json" } });
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
    throw new Error(`Draft catalog is unavailable: ${descriptor.label}`);
  }
  return response.json() as Promise<{ catalog: unknown; policy: unknown }>;
}

export async function loadSetupTestCatalog(descriptor: SetupTestCatalogDescriptor): Promise<BundleRegistry> {
  if (descriptor.group === "promoted") return selectPromotedFile(descriptor.setupPath, descriptor.id);
  const loaded = await loadDraft(descriptor);
  return setupTestDraftRegistry(descriptor, normalizeSetupTestCatalog(loaded.catalog, descriptor), loaded.policy);
}
