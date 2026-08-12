import { describe, expect, it } from "vitest";
import { shouldStopMemoryLevel, summarizeChoice, summarizeReaction } from "../../src/lib/scoring";

describe("v0.1 scoring", () => {
  it("separates valid reaction trials, premature responses, and omissions", () => {
    const summary = summarizeReaction([
      { id: "a", reactionMs: 300, premature: false, missed: false },
      { id: "b", reactionMs: 500, premature: false, missed: false },
      { id: "c", reactionMs: null, premature: true, missed: false },
      { id: "d", reactionMs: null, premature: false, missed: true },
    ]);
    expect(summary).toMatchObject({ validTrials: 2, medianMs: 400, prematureResponses: 1, missedResponses: 1 });
  });

  it("separates choice, omission, and inhibition errors", () => {
    const summary = summarizeChoice([
      { id: "a", stimulus: "left", response: "left", reactionMs: 300, correct: true, premature: false },
      { id: "b", stimulus: "right", response: "left", reactionMs: 360, correct: false, premature: false },
      { id: "c", stimulus: "right", response: null, reactionMs: null, correct: false, premature: false },
      { id: "d", stimulus: "nogo", response: "left", reactionMs: 280, correct: false, premature: false },
    ]);
    expect(summary).toMatchObject({ accuracyPercent: 33, choiceErrors: 1, omissions: 1, inhibitionErrors: 1 });
  });

  it("stops a memory level only after two consecutive failures", () => {
    expect(shouldStopMemoryLevel([false])).toBe(false);
    expect(shouldStopMemoryLevel([false, true])).toBe(false);
    expect(shouldStopMemoryLevel([false, false])).toBe(true);
  });
});
