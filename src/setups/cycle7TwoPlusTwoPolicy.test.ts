import { describe, expect, it } from "vitest";
import type { Piece } from "../engine/types";
import { cycle7TwoPlusTwoRuntimeBundle } from "./cycle7TwoPlusTwoCatalog";
import { cycle7TwoPlusTwoLabel, cycle7TwoPlusTwoBundleValid, cycle7TwoPlusTwoRuntimeReady, type Cycle7TwoPlusTwoBundle } from "./cycle7TwoPlusTwoPolicy";

function fixture(prior: Piece[] = ["T", "I", "S"], pair: Piece[] = ["L", "S"]): Cycle7TwoPlusTwoBundle {
  const pieces = [...prior, ...pair];
  pieces.splice(pieces.indexOf("T"), 1);
  return { catalog: [{ id:"a", cycle:7, family:"cycle-7-2plus2-qb", displayName:"test", recommendationGroup:"entry",
    pieceSignature:pieces, placements:pieces.map((piece,i)=>({id:`p${i}`,piece,cells:[]})),
    reviewStatus:"reviewed",runtimeEligible:true,difficulty:3 }],
    policy:{schemaVersion:2,cycle:7,reviewStatus:"reviewed",metrics:[],selectionRules:[],
      runtimePolicy:{catalogKind:"cycle7-2plus2-qb",integrationState:"active",executable:true,setupBuildSegments:[2,2],
        requiredUnplacedPriorPiece:"T",classSelector:"exact-prior-three-multiset",pairSelector:"unordered-next-bag-first-two",ranking:"good-save-desc-then-entry-order"},
      entries:[{id:"entry",candidateSetupIds:["a"],previousBagPieces:prior,nextBagPrefixPieces:pair,goodSavePercent:57.38,order:0}] } };
}
describe("Cycle 7 2+2 exact context",()=>{
  it("formats the visible name without QB permutation notation",()=>{
    expect(cycle7TwoPlusTwoLabel(fixture(["T","I","L"],["L","J"]).policy.entries[0]))
      .toBe("TIL - LJ 2+2");
  });
  it("projects the policy label onto every promoted physical setup",()=>{
    const bundle=cycle7TwoPlusTwoRuntimeBundle();
    expect(bundle).not.toBeNull();
    const labelBySetupId=new Map(bundle!.policy.entries.flatMap(entry=>
      entry.candidateSetupIds.map(id=>[id,cycle7TwoPlusTwoLabel(entry)] as const)));
    expect(bundle!.catalog.every(setup=>setup.displayName===labelBySetupId.get(setup.id))).toBe(true);
    expect(bundle!.catalog.every(setup=>setup.displayName.endsWith(" 2+2")
      && !setup.displayName.includes("[") && !setup.displayName.includes("QB"))).toBe(true);
  });
  it("allows repeated prior and geometry pieces",()=>{
    expect(cycle7TwoPlusTwoBundleValid(fixture(["T","I","I"],["O","I"]))).toBe(true);
  });
  it("rejects a 3+1 composition, dangling refs and overlapping policy bindings",()=>{
    const b=fixture(); b.catalog[0].pieceSignature=["T","I","S","L"];
    expect(cycle7TwoPlusTwoBundleValid(b)).toBe(false);
    const c=fixture(); c.policy.entries[0].candidateSetupIds.push("missing");
    expect(cycle7TwoPlusTwoBundleValid(c)).toBe(false);
    const d=fixture();d.policy.entries.push({...d.policy.entries[0],id:"other"});
    expect(cycle7TwoPlusTwoBundleValid(d)).toBe(false);
  });
  it("requires activation, compiler, exact counts and reviewed physical candidates",()=>{
    const b=fixture(); const gate={runtimeEnabled:true,conditionCompilerReady:true,setupCount:1,logicalSetupCount:1};
    expect(cycle7TwoPlusTwoRuntimeReady(gate,b)).toBe(true);
    expect(cycle7TwoPlusTwoRuntimeReady({...gate,runtimeEnabled:false},b)).toBe(false);
    expect(cycle7TwoPlusTwoRuntimeReady({...gate,setupCount:2},b)).toBe(false);
    b.catalog[0].runtimeEligible=false;
    expect(cycle7TwoPlusTwoRuntimeReady(gate,b)).toBe(false);
  });
});
