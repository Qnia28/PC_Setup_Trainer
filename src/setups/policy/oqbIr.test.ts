import { describe, expect, it } from "vitest";
import rawCycle4Policy from "../../../setups/QB/cycle-4-no-sz-oqb-policy.json";
import { promotedRegistry } from "../registry/promoted";
import { compileCycle3Oqb } from "./cycle3Oqb";
import { compileCycle4NoSzOqb } from "./cycle4NoSzOqb";
import { compileCycle5AdvancedOqb } from "./cycle5AdvancedOqb";
import { compileCycle8TxOqb } from "./cycle8TxOqb";
import type { OqbBranchOutcome, OqbCheckpoint } from "./oqbIr";

interface SourceBranch {
  continuationSetupId?: string;
  continuationSetupIds?: readonly string[];
  continuationSetupRefs?: readonly { setupId: string }[];
  postCheckpoint?: { branches: readonly SourceBranch[] };
}

interface SourcePlan {
  id: string;
  branches: readonly SourceBranch[];
}

interface BranchShape {
  refs: readonly string[];
  nested: readonly BranchShape[];
}

const rawCycle5Policies = import.meta.glob<{ entries: Array<SourcePlan & { kind: string }> }>(
  "../../../setups/QB/cycle-5-advanced-*-policy.json", { eager: true, import: "default" },
);

function sourceShape(branch: SourceBranch): BranchShape {
  return {
    refs: branch.continuationSetupRefs?.map(({ setupId }) => setupId)
      ?? branch.continuationSetupIds ?? (branch.continuationSetupId ? [branch.continuationSetupId] : []),
    nested: branch.postCheckpoint?.branches.map(sourceShape) ?? [],
  };
}

function compiledShape({ outcome }: OqbBranchOutcome): BranchShape {
  return outcome.kind === "setups" ? {
    refs: outcome.refs.map(({ setupId }) => setupId),
    nested: outcome.postCheckpoint ? outcomes(outcome.postCheckpoint).map(compiledShape) : [],
  } : { refs: [], nested: [] };
}

function outcomes({ branches, fallback }: OqbCheckpoint): readonly OqbBranchOutcome[] {
  return fallback ? [...branches, fallback] : branches;
}

describe("promoted OQB policy IR", () => {
  const registry = promotedRegistry();

  it("converts every structured Cycle 3 staged rule and preserves its ordered outcomes", () => {
    const staged = registry.flatMap((bundle) => {
      if (bundle.kind !== "structured" || bundle.cycle !== 3) return [];
      const rules = (bundle.policy?.selectionRules ?? []).filter((rule) =>
        rule.preconditionSetupIds?.length && rule.observation.runtimeSource === "visible-next-tail-after-precondition");
      const compiled = compileCycle3Oqb(bundle);
      expect(compiled.catalog).toBe(bundle.catalog);
      expect(compiled.plans.map(({ id }) => id)).toEqual(rules.map(({ id }) => id));
      for (const [index, rule] of rules.entries()) {
        const { initial, checkpoint } = compiled.plans[index]!;
        expect(initial.map(({ setupId }) => setupId)).toEqual(rule.preconditionSetupIds);
        expect(checkpoint).toMatchObject({
          placedCount: "selected-geometry",
          observe: { kind: "cycle3-visible-next-tail", length: rule.observation.length },
          continuationSelection: "best-compatible",
        });
        expect(outcomes(checkpoint).map(compiledShape)).toEqual(
          [...rule.branches, ...(rule.default ? [rule.default] : [])].map(sourceShape),
        );
        expect(checkpoint.branches.map(({ id, when, outcome, instruction }) => [
          id, when, outcome.kind, instruction,
        ])).toEqual(rule.branches.map(({ id, when, stagedAction, instruction }) => [
          id, { kind: "sequence-condition", condition: when },
          stagedAction === "extend-setup" ? "setups" : stagedAction, instruction,
        ]));
      }
      return compiled.plans;
    });
    expect(staged.length).toBeGreaterThan(0);
  });

  it("keeps both Cycle 4 visible-piece branches, then the fallback, with first-visible preference", () => {
    const bundle = registry.find((entry) => entry.kind === "cycle4-no-sz-oqb")!;
    const { plans } = compileCycle4NoSzOqb(bundle);
    expect(plans.map(({ id }) => id)).toEqual(rawCycle4Policy.entries.map(({ id }) => id));
    for (const [index, entry] of rawCycle4Policy.entries.entries()) {
      const { checkpoint, initial, orientation } = plans[index]!;
      expect(initial).toEqual([{ setupId: entry.preconditionSetupId }]);
      expect(orientation.kind).toBe("identity");
      expect(checkpoint).toMatchObject({
        placedCount: entry.checkpoint.placedCount,
        observe: { kind: "cycle4-visible-following-bag", nextWidth: 5, skipWithHold: 1, skipWithoutHold: 2 },
        branchSelection: "all-first-visible",
        continuationSelection: "first-preferred",
        branches: entry.branches.map(({ id, piece }) => ({ id, when: { kind: "piece-visible", piece } })),
        fallback: { id: entry.fallback.id },
      });
      expect(outcomes(checkpoint).map(compiledShape)).toEqual([...entry.branches, entry.fallback].map(sourceShape));
    }
  });

  it("derives the Cycle 4 checkpoint count from the supplied precondition", () => {
    const bundle = registry.find((entry) => entry.kind === "cycle4-no-sz-oqb")!;
    const { precondition } = bundle.policy;
    const placements = precondition.placements.slice(0, 1);
    const { plans } = compileCycle4NoSzOqb({
      ...bundle,
      policy: {
        ...bundle.policy,
        precondition: { ...precondition, placements, pieceSignature: placements.map(({ piece }) => piece) },
      },
    });
    expect(plans[0]?.checkpoint.placedCount).toBe(1);
  });

  it("converts every promoted Cycle 5 OQB plan and preserves counts including nested outcomes", () => {
    const checked = new Set<string>();
    for (const bundle of registry) {
      if (bundle.kind !== "cycle5-advanced") continue;
      const rawPath = `../../../setups/${bundle.sourcePath!.replace("-setups.json", "-policy.json")}`;
      const { plans } = compileCycle5AdvancedOqb(bundle);
      const source = rawCycle5Policies[rawPath]!.entries.filter(({ kind }) => kind === "oqb");
      expect(plans.map(({ id }) => id)).toEqual(source.map(({ id }) => id));
      for (const [index, plan] of plans.entries()) {
        expect(outcomes(plan.checkpoint).map(compiledShape)).toEqual(source[index]!.branches.map(sourceShape));
      }
      checked.add(rawPath);
    }
    expect([...checked].sort()).toEqual(Object.keys(rawCycle5Policies).sort());
  });

  it("retains Cycle 5 transforms, display HOLD, bestsave, and nested single-piece actions", () => {
    let actions = 0;
    for (const bundle of registry) {
      if (bundle.kind !== "cycle5-advanced") continue;
      const { plans } = compileCycle5AdvancedOqb(bundle);
      const source = bundle.policy.entries.filter((entry) => entry.kind === "oqb");
      for (const [index, entry] of source.entries()) {
        const plan = plans[index]!;
        expect(plan.initial).toEqual([{ setupId: entry.preconditionSetupId, transform: entry.preconditionTransform }]);
        expect(plan.checkpoint.observe).toEqual({ kind: "cycle5-advanced", observation: entry.observation });
        expect(plan.orientation.kind).toBe("selected-ref");
        for (const [branchIndex, branch] of entry.branches.entries()) {
          const compiled = plan.checkpoint.branches[branchIndex]!;
          expect(compiled.id).toBe(branch.id);
          if (branch.terminal) {
            expect(compiled.outcome.kind).toBe("solve-from-precondition");
            continue;
          }
          expect(compiled.outcome).toMatchObject({
            kind: "setups",
            refs: branch.continuationSetupRefs,
            bestsave: branch.bestsave ?? entry.bestsave ?? undefined,
          });
          if (compiled.outcome.kind !== "setups" || !branch.postCheckpoint) continue;
          const nested = outcomes(compiled.outcome.postCheckpoint!);
          for (const [nestedIndex, child] of branch.postCheckpoint.branches.entries()) {
            expect(nested[nestedIndex]?.id).toBe(child.id);
            if (!child.action) continue;
            actions++;
            expect(nested[nestedIndex]?.outcome).toEqual({ kind: "place-piece", ...child.action });
          }
        }
      }
    }
    expect(actions).toBeGreaterThan(0);
  });

  it("uses the first flagged Cycle 5 nested fallback and keeps only unflagged branches in order", () => {
    const bundle = registry.find((entry) => entry.kind === "cycle5-advanced" && entry.policy.classId === "ti");
    if (bundle?.kind !== "cycle5-advanced") throw new Error("Missing the promoted Cycle 5 TI bundle.");
    const plan = bundle.policy.entries.find((entry) => entry.id === "ti5-toi-lj-slow-o");
    if (plan?.kind !== "oqb") throw new Error("Missing the promoted Cycle 5 TI OQB plan.");
    const parent = plan.branches[0]!;
    const postCheckpoint = parent.postCheckpoint!;
    const [match, fallback] = postCheckpoint.branches;
    if (!match || !fallback) throw new Error("Missing the promoted nested outcomes.");
    const laterMatch = { ...match, id: "later-match" };
    const laterFallback = { ...fallback, id: "later-fallback" };
    const copiedPlan = {
      ...plan,
      branches: [{
        ...parent,
        postCheckpoint: { ...postCheckpoint, branches: [fallback, match, laterFallback, laterMatch] },
      }, ...plan.branches.slice(1)],
    };
    const { plans } = compileCycle5AdvancedOqb({ ...bundle, policy: { ...bundle.policy, entries: [copiedPlan] } });
    const outcome = plans[0]?.checkpoint.branches[0]?.outcome;
    expect(outcome).toMatchObject({
      kind: "setups",
      postCheckpoint: {
        branches: [{ id: match.id }, { id: laterMatch.id }],
        fallback: { id: fallback.id },
      },
    });
  });

  it("preserves both Cycle 8 branch selectors and the exact-class cursor contract", () => {
    const bundle = registry.find((entry) => entry.kind === "cycle8-tx")!;
    const { plans } = compileCycle8TxOqb(bundle);
    const { oqbPlans, entries } = bundle.policy.runtimePolicy;
    expect(plans.map(({ id }) => id)).toEqual(oqbPlans.map(({ id }) => id));
    for (const [index, source] of oqbPlans.entries()) {
      const { checkpoint, initial, orientation } = plans[index]!;
      expect(initial).toEqual([{ setupId: source.preconditionSetupId }]);
      expect(orientation).toEqual({ kind: "exact-class", classes: source.exactClasses, mirroredClasses: ["T>J", "T>Z"], entries });
      expect(checkpoint).toMatchObject({
        placedCount: source.checkpoint.placedCount,
        observe: { kind: "cycle8-post-build-seven", branchObservation: source.observation },
        branchSelection: "candidate-cursor",
      });
      expect(outcomes(checkpoint).map(compiledShape)).toEqual(source.branches.map(sourceShape));
      expect(outcomes(checkpoint).map(({ id }) => id)).toEqual(source.branches.map(({ id }) => id));
      expect(checkpoint.fallback?.id).toBe(source.branches.find(({ fallback }) => fallback)?.id);
    }
  });
});
