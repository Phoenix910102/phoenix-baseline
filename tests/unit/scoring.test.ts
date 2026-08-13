import { describe, expect, it } from "vitest";
import {
  deriveEvidence,
  shouldStopMemoryLevel,
  summarizeChoice,
  summarizeReaction,
  summarizeSpeech,
  summarizeTyping,
} from "../../src/lib/scoring";
import { syntheticSession, syntheticTrial } from "../fixtures";

describe("v0.1.1 scoring", () => {
  it("uses a true even median and excludes invalid reaction trials", () => {
    const summary = summarizeReaction([
      syntheticTrial({ id: "a", reactionMs: 300 }),
      syntheticTrial({ id: "b", reactionMs: 500, trialIndex: 1 }),
      syntheticTrial({
        id: "c",
        reactionMs: null,
        premature: true,
        valid: false,
        trialIndex: 2,
      }),
      syntheticTrial({
        id: "d",
        reactionMs: null,
        missed: true,
        valid: false,
        trialIndex: 3,
      }),
    ]);
    expect(summary).toMatchObject({
      validTrials: 2,
      medianMs: 400,
      missedResponses: 1,
    });
  });

  it("uses true even medians for typing and speech", () => {
    const typing = summarizeTyping([
      syntheticTrial({
        moduleId: "typing-formation",
        id: "t1",
        firstInputDelayMs: 100,
        condition: { phase: "formal", promptType: "free" },
      }),
      syntheticTrial({
        moduleId: "typing-formation",
        id: "t2",
        firstInputDelayMs: 300,
        condition: { phase: "formal", promptType: "free" },
      }),
    ]);
    const speech = summarizeSpeech([
      syntheticTrial({
        moduleId: "spoken-expression",
        id: "s1",
        artifactStatus: "recorded",
        speechOnsetMs: 200,
      }),
      syntheticTrial({
        moduleId: "spoken-expression",
        id: "s2",
        artifactStatus: "recorded",
        speechOnsetMs: 600,
      }),
    ]);
    expect(typing.medianFirstCommittedInputMs).toBe(200);
    expect(speech.medianSpeechOnsetMs).toBe(400);
  });

  it("separates choice, omission, and inhibition errors", () => {
    const choiceTrial = (overrides: Record<string, unknown>) =>
      syntheticTrial({
        moduleId: "choice-inhibition",
        condition: { phase: "formal" },
        ...overrides,
      });
    const summary = summarizeChoice([
      choiceTrial({ id: "a", stimulusType: "left", responseValue: "left", reactionMs: 300, correct: true }),
      choiceTrial({ id: "b", stimulusType: "right", responseValue: "left", reactionMs: 360, correct: false }),
      choiceTrial({ id: "c", stimulusType: "right", responseValue: null, reactionMs: null, correct: false }),
      choiceTrial({ id: "d", stimulusType: "nogo", responseValue: "left", reactionMs: 280, correct: false }),
    ]);
    expect(summary).toMatchObject({
      goAccuracyPercent: 33,
      choiceErrors: 1,
      omissions: 1,
      inhibitionErrors: 1,
    });
  });

  it("emits explicit units, source trials, and construct-scoped claims", () => {
    const session = syntheticSession();
    const derived = deriveEvidence(session);
    const median = derived.metrics.find((item) => item.metricKey === "medianMs");
    expect(median).toMatchObject({
      unit: "ms",
      sourceTrialIds: ["synthetic-trial-1"],
      denominatorTrialIds: ["synthetic-trial-1"],
      constructId: "reaction.distribution",
    });
    const claim = derived.claims.find(
      (item) => item.constructId === "reaction.distribution",
    );
    expect(claim?.metricIds).toEqual([median?.id]);
  });

  it("marks only affected construct claims insufficient for invalidating trials", () => {
    const session = syntheticSession();
    session.qualityFlags.push({
      id: "invalidating-1",
      code: "synthetic-invalid",
      severity: "invalidating",
      message: "Synthetic invalidating flag",
      moduleId: "simple-reaction",
      trialId: "synthetic-trial-1",
      wallTime: "2026-01-01T01:02:00.000Z",
      monotonicMs: 1234,
      timeOriginMs: 1_767_227_100_000,
      clockEpochId: "synthetic-clock-epoch",
    });
    const derived = deriveEvidence(session);
    expect(
      derived.claims.find(
        (item) => item.constructId === "reaction.distribution",
      )?.strength,
    ).toBe("insufficient");
    expect(
      derived.claims.find(
        (item) => item.constructId === "global.non-diagnostic-boundary",
      )?.strength,
    ).toBe("descriptive");
  });

  it("stops a memory level only after two consecutive failures", () => {
    expect(shouldStopMemoryLevel([false])).toBe(false);
    expect(shouldStopMemoryLevel([false, true])).toBe(false);
    expect(shouldStopMemoryLevel([false, false])).toBe(true);
  });
});
