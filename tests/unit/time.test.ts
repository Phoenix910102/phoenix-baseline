import { describe, expect, it } from "vitest";
import {
  CLOCK_EPOCH_ID,
  TIME_ORIGIN_MS,
  median,
  minutesBetween,
  nowStamp,
} from "../../src/lib/time";

describe("clock and summary helpers", () => {
  it("uses the conventional median for even samples", () => {
    expect(median([100, 300])).toBe(200);
    expect(median([100, 200, 400, 900])).toBe(300);
  });

  it("shares a clock epoch and time origin within the current page", () => {
    const first = nowStamp();
    const second = nowStamp();
    expect(first.clockEpochId).toBe(CLOCK_EPOCH_ID);
    expect(second.clockEpochId).toBe(first.clockEpochId);
    expect(first.timeOriginMs).toBe(TIME_ORIGIN_MS);
    expect(second.timeOriginMs).toBe(first.timeOriginMs);
  });

  it("computes cross-midnight timestamp intervals and preserves missingness", () => {
    expect(
      minutesBetween(
        "2026-01-01T23:30:00+08:00",
        "2026-01-02T00:15:00+08:00",
      ),
    ).toBe(45);
    expect(minutesBetween(null, "2026-01-02T00:15:00+08:00")).toBeNull();
  });
});
