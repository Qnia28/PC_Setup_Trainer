import { describe, expect, it } from "vitest";
import {
  loadSetupTestCatalog,
  normalizeSetupTestCatalog,
  promotedSetupTestCatalogs,
  setupTestDraftRegistry,
} from "./catalogSources";
import { promotedRegistry } from "../setups/registry/promoted";

describe("setup-test catalog sources", () => {
  it("preserves policy-only solution-shadow geometry during selected-bundle normalization", () => {
    const descriptor = {
      id: "draft:shadow",
      label: "shadow.json",
      cycle: 5 as const,
      group: "draft" as const,
      variant: "qb" as const,
      setupPath: "shadow.json",
    };
    const [shadow] = normalizeSetupTestCatalog([{
      id: "shadow",
      geometryKind: "solution-shadow",
      pieceSignature: ["Z"],
      placements: [{
        id: "z",
        piece: "Z",
        cells: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 1 }, { x: 5, y: 3 }],
      }],
      fumen: "v115@shadow",
      reviewStatus: "reviewed",
    }], descriptor);

    expect(shadow).toMatchObject({
      id: "shadow",
      geometryKind: "solution-shadow",
      fumen: "v115@shadow",
    });
  });

  it("lists only manifest-bound promoted setup files and groups QB files", () => {
    expect(promotedSetupTestCatalogs.length).toBeGreaterThan(0);
    expect(new Set(promotedSetupTestCatalogs.map(({ setupPath }) => setupPath)).size)
      .toBe(promotedSetupTestCatalogs.length);
    expect(promotedSetupTestCatalogs.every(({ group }) => group === "promoted")).toBe(true);
    expect(promotedSetupTestCatalogs.some(({ setupPath }) => setupPath.startsWith("cycle-8-"))).toBe(false);
    expect(promotedSetupTestCatalogs.some(({ setupPath, variant }) =>
      setupPath === "QB/cycle-7-qb-setups.json" && variant === "qb")).toBe(true);
  });

  it("keeps the selected bundle policy available for structured OQB probes", async () => {
    const descriptor = promotedSetupTestCatalogs.find(({ setupPath }) =>
      setupPath === "QB/cycle-5-advanced-oi-setups.json");
    expect(descriptor).toBeDefined();

    const [bundle] = await loadSetupTestCatalog(descriptor!);
    const policy = bundle.policy as { entries?: Array<{ kind?: string }> };

    expect(bundle.catalog.length).toBeGreaterThan(0);
    expect(policy.entries?.some(({ kind }) => kind === "oqb")).toBe(true);
    expect(bundle).toMatchObject({
      bundleId: descriptor!.id,
      kind: "cycle5-advanced",
      cycle: 5,
    });
  });

  it("classifies special recommendation stages without changing ordinary catalogs", async () => {
    const cycle2Advanced = promotedSetupTestCatalogs.find(({ setupPath }) =>
      setupPath === "cycle-2-advanced-3p-setups.json")!;
    const cycle7Advanced = promotedSetupTestCatalogs.find(({ setupPath }) =>
      setupPath === "cycle-7-4p-setups.json")!;
    expect((await loadSetupTestCatalog(cycle2Advanced))[0]).toMatchObject({
      kind: "structured",
      role: "advanced-3p",
    });
    expect((await loadSetupTestCatalog(cycle7Advanced))[0]).toMatchObject({
      kind: "cycle7-advanced-4p",
    });
  });

  it("binds selected Cycle 3 files to their saved-piece source and mirror classes", async () => {
    const extraT = promotedSetupTestCatalogs.find(({ setupPath }) =>
      setupPath === "cycle-3-extra-t-setups.json")!;
    const extraLJ = promotedSetupTestCatalogs.find(({ setupPath }) =>
      setupPath === "cycle-3-extra-lj-setups.json")!;
    expect((await loadSetupTestCatalog(extraT))[0]).toMatchObject({
      kind: "structured",
      route: { classKey: "T", sourceDirection: "source-basis" },
    });
    expect((await loadSetupTestCatalog(extraLJ)).map(({ route }) => route)).toEqual([
      { classKey: "L", sourceDirection: "source-basis" },
      { classKey: "J", sourceDirection: "horizontal-runtime-mirror" },
    ]);
  });

  it("uses the same promoted catalog for each direction and only enables inactive files on explicit selection", async () => {
    for (const path of ["cycle-4-no-ilij-setups.json", "QB/cycle-5-advanced-ilij-setups.json",
      "QB/cycle-6-no-i-qb-setups.json"]) {
      const descriptor = promotedSetupTestCatalogs.find(({ setupPath }) => setupPath === path)!;
      const promoted = promotedRegistry().filter(({ sourcePath }) => sourcePath === path);
      const selected = await loadSetupTestCatalog(descriptor);
      expect(selected).toHaveLength(path.includes("ilij") ? 2 : 1);
      for (const [index, bundle] of selected.entries()) {
        expect(bundle.route).toEqual(promoted[index].route);
        expect(bundle.catalog).toBe(promoted[index].catalog);
        expect(bundle.policy).toBe(promoted[index].policy);
        expect(bundle.active).toBe(true);
        expect(promoted[index].active).toBe(!path.includes("cycle-6"));
      }
    }
  });

  it("routes a known draft filename but leaves an unknown class unrestricted", () => {
    const descriptor = {
      id: "draft:test", cycle: 5, group: "draft", variant: "qb",
      label: "draft", setupPath: "QB/cycle-5-advanced-ilij-qb-oqb-setups.json",
    } as const;
    expect(setupTestDraftRegistry(descriptor, [], {}).map(({ route }) => route)).toEqual([
      { classKey: "IL", sourceDirection: "source-basis" },
      { classKey: "IJ", sourceDirection: "horizontal-runtime-mirror" },
    ]);
    expect(setupTestDraftRegistry({ ...descriptor, setupPath: "QB/cycle-5-advanced-new-setups.json" }, [], {}))
      .toMatchObject([{ kind: "cycle5-advanced", route: undefined }]);
    expect(setupTestDraftRegistry({
      ...descriptor, cycle: 6, variant: "general", setupPath: "cycle-6-no-lj-setups.json",
    }, [], {}).map(({ route }) => route)).toEqual([
      { classKey: "L", sourceDirection: "source-basis" },
      { classKey: "J", sourceDirection: "horizontal-runtime-mirror" },
    ]);
  });
});
