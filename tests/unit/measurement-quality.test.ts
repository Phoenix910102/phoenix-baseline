import { describe, expect, it } from "vitest";
import { applyVisibilityQuality } from "../../src/lib/measurement-quality";
import { syntheticSession, syntheticTrial } from "../fixtures";

describe("trial-scoped visibility quality", () => {
  it("invalidates only the trial whose same-epoch event interval overlaps", () => {
    const session = syntheticSession();
    const result = session.modules["simple-reaction"]!;
    const first = syntheticTrial({ id: "trial-first", trialIndex: 0 });
    const second = syntheticTrial({
      id: "trial-second",
      trialIndex: 1,
      reactionMs: 400,
    });
    const event = result.events[0];
    result.trials = [first, second];
    result.events = [
      { ...event, id: "first-start", trialId: first.id, monotonicMs: 100 },
      { ...event, id: "first-end", trialId: first.id, monotonicMs: 200 },
      { ...event, id: "second-start", trialId: second.id, monotonicMs: 300 },
      { ...event, id: "second-end", trialId: second.id, monotonicMs: 400 },
    ];
    const measured = applyVisibilityQuality(result, [
      {
        id: "focus-flag",
        code: "focus-lost",
        severity: "warning",
        message: "Synthetic focus loss",
        moduleId: "simple-reaction",
        trialId: first.id,
        startedAtMonotonicMs: 150,
        endedAtMonotonicMs: 175,
        wallTime: "2026-01-01T01:02:00.000Z",
        monotonicMs: 175,
        timeOriginMs: event.timeOriginMs,
        clockEpochId: event.clockEpochId,
      },
    ]);
    expect(measured.trials[0]).toMatchObject({
      id: first.id,
      valid: false,
      quality: ["focus-flag"],
    });
    expect(measured.trials[1]).toMatchObject({
      id: second.id,
      valid: true,
      quality: [],
    });
    expect(measured.summary.validTrials).toBe(1);
  });
});
