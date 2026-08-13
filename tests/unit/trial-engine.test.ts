import { describe, expect, it } from "vitest";
import {
  acceptsLockedInput,
  countsAsPresentedOpportunity,
  detectFrameDrops,
  estimateRefreshFromIntervals,
  feedbackFor,
  normalizeDomEventTimestamp,
} from "../../src/lib/trial-engine";

describe("trial timing semantics", () => {
  it("normalizes relative and epoch DOM timestamps with an explicit fallback", () => {
    expect(normalizeDomEventTimestamp(120, 125, 1_000).source).toBe("relative");
    expect(
      normalizeDomEventTimestamp(1_700_000_000_120, 125, 1_700_000_000_000)
        .source,
    ).toBe("epoch");
    expect(
      normalizeDomEventTimestamp(Number.NaN, 125, 1_000),
    ).toMatchObject({ source: "handler-fallback", eventMonotonicMs: 125 });
  });

  it("estimates refresh and marks synthetic frame drops", () => {
    const intervals = Array.from({ length: 60 }, () => 16.67);
    const estimate = estimateRefreshFromIntervals(intervals);
    expect(estimate.estimatedRefreshHz).toBeCloseTo(60, 0);
    expect(detectFrameDrops([...intervals, 50], 16.67, 0)).toHaveLength(1);
  });

  it("keeps formal feedback neutral and premature attempts non-opportunities", () => {
    expect(feedbackFor("formal", "方向錯了")).toBe("");
    expect(feedbackFor("practice", "方向錯了")).toBe("方向錯了");
    expect(countsAsPresentedOpportunity("premature")).toBe(false);
    expect(countsAsPresentedOpportunity("response")).toBe(true);
    const attempts = [
      ...Array.from({ length: 7 }, () => "premature" as const),
      ...Array.from({ length: 48 }, () => "response" as const),
    ];
    expect(attempts.filter(countsAsPresentedOpportunity)).toHaveLength(48);
  });

  it("enforces the locked input modality and rejects key repeats", () => {
    expect(
      acceptsLockedInput("keyboard", {
        rawEventTimestampMs: 1,
        eventMonotonicMs: 1,
        handlerMonotonicMs: 1,
        dispatchDelayMs: 0,
        timestampSource: "relative",
        modality: "keyboard",
        repeat: false,
      }),
    ).toBe(true);
    expect(
      acceptsLockedInput("keyboard", {
        rawEventTimestampMs: 1,
        eventMonotonicMs: 1,
        handlerMonotonicMs: 1,
        dispatchDelayMs: 0,
        timestampSource: "relative",
        modality: "keyboard",
        repeat: true,
      }),
    ).toBe(false);
  });
});
