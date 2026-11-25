import { expect, it } from "vitest";
import {
  cycle2AlternativeFixtures, cycle7QbRankerFixtures, dictionaryConditionTextFixtures, queueConditionFixtures,
} from "./queueCondition.fixtures";

it("gives every typed queue-policy fixture a unique id", () => {
  const ids = [
    ...queueConditionFixtures,
    ...cycle7QbRankerFixtures,
    ...cycle2AlternativeFixtures,
    ...dictionaryConditionTextFixtures,
  ].map(({ id }) => id);
  expect(ids).not.toContain("");
  expect(new Set(ids).size).toBe(ids.length);
});
