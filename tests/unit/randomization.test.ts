import { describe, expect, it } from "vitest";
import {
  digitSequence,
  foreperiodFor,
  generateChoiceOrder,
  validateChoiceOrder,
} from "../../src/lib/randomization";

describe("versioned deterministic randomization", () => {
  it("reproduces forms and foreperiods from the same seed", () => {
    expect(generateChoiceOrder("seed-a")).toEqual(
      generateChoiceOrder("seed-a"),
    );
    expect(foreperiodFor("seed-a", "formal-1", 0, 800, 1800)).toBe(
      foreperiodFor("seed-a", "formal-1", 0, 800, 1800),
    );
    expect(digitSequence("seed-a", 7)).toEqual(digitSequence("seed-a", 7));
  });

  it("maintains exact choice counts and run constraints across seeds", () => {
    for (const seed of ["one", "two", "three", "four"]) {
      const validation = validateChoiceOrder(generateChoiceOrder(seed));
      expect(validation).toMatchObject({
        valid: true,
        counts: { left: 18, right: 18, nogo: 12 },
        adjacentNoGo: false,
      });
      expect(validation.maximumDirectionRun).toBeLessThanOrEqual(3);
    }
  });
});
