import { nowStamp } from "./time";
import type { ClockStamp, InputModality } from "../types";

export type TrialPhase = "practice" | "formal";
export type TrialOutcome =
  | "response"
  | "omission"
  | "correct-rejection"
  | "premature"
  | "visibility-invalidated"
  | "aborted";

export type PresentationStamp = ClockStamp & {
  requestedAtMonotonicMs: number;
  timerFiredAtMonotonicMs: number;
  presentationFrameMs: number;
  presentationCommitMs: number;
  nextFrameMs: number | null;
  estimatedRefreshHz: number | null;
};

export type NormalizedInputStamp = {
  rawEventTimestampMs: number;
  eventMonotonicMs: number;
  handlerMonotonicMs: number;
  dispatchDelayMs: number;
  timestampSource: "relative" | "epoch" | "handler-fallback";
  modality: InputModality;
  key?: string;
  code?: string;
  pointerType?: string;
  button?: number;
  repeat?: boolean;
};

export const normalizeDomEventTimestamp = (
  rawEventTimestampMs: number,
  handlerMonotonicMs: number,
  timeOriginMs = performance.timeOrigin,
) => {
  if (
    Number.isFinite(rawEventTimestampMs) &&
    Math.abs(rawEventTimestampMs - handlerMonotonicMs) < 60_000
  ) {
    return {
      eventMonotonicMs: rawEventTimestampMs,
      source: "relative" as const,
      valid: true,
    };
  }
  const epochRelative = rawEventTimestampMs - timeOriginMs;
  if (
    Number.isFinite(epochRelative) &&
    Math.abs(epochRelative - handlerMonotonicMs) < 60_000
  ) {
    return {
      eventMonotonicMs: epochRelative,
      source: "epoch" as const,
      valid: true,
    };
  }
  return {
    eventMonotonicMs: handlerMonotonicMs,
    source: "handler-fallback" as const,
    valid: false,
  };
};

export const normalizeKeyboardInput = (
  event: KeyboardEvent,
): NormalizedInputStamp => {
  const handlerMonotonicMs = performance.now();
  const normalized = normalizeDomEventTimestamp(
    event.timeStamp,
    handlerMonotonicMs,
  );
  return {
    rawEventTimestampMs: event.timeStamp,
    eventMonotonicMs: normalized.eventMonotonicMs,
    handlerMonotonicMs,
    dispatchDelayMs: Math.max(
      0,
      handlerMonotonicMs - normalized.eventMonotonicMs,
    ),
    timestampSource: normalized.source,
    modality: "keyboard",
    key: event.key,
    code: event.code,
    repeat: event.repeat,
  };
};

export const normalizePointerInput = (
  event: PointerEvent,
): NormalizedInputStamp => {
  const handlerMonotonicMs = performance.now();
  const normalized = normalizeDomEventTimestamp(
    event.timeStamp,
    handlerMonotonicMs,
  );
  return {
    rawEventTimestampMs: event.timeStamp,
    eventMonotonicMs: normalized.eventMonotonicMs,
    handlerMonotonicMs,
    dispatchDelayMs: Math.max(
      0,
      handlerMonotonicMs - normalized.eventMonotonicMs,
    ),
    timestampSource: normalized.source,
    modality: "pointer",
    pointerType: event.pointerType || "unknown",
    button: event.button,
  };
};

export const acceptsLockedInput = (
  lockedModality: InputModality,
  input: NormalizedInputStamp,
) =>
  input.modality === lockedModality &&
  !(input.modality === "keyboard" && input.repeat);

export const feedbackFor = (
  phase: TrialPhase,
  detailedMessage: string,
) => (phase === "practice" ? detailedMessage : "");

export const countsAsPresentedOpportunity = (outcome: TrialOutcome) =>
  outcome !== "premature" &&
  outcome !== "visibility-invalidated" &&
  outcome !== "aborted";

export const estimateRefreshFromIntervals = (intervals: number[]) => {
  const visible = intervals.filter(
    (interval) => Number.isFinite(interval) && interval >= 4 && interval <= 100,
  );
  if (visible.length < 10)
    return {
      estimatedRefreshHz: null,
      medianFrameMs: null,
      madFrameMs: null,
      sampleCount: visible.length,
    };
  const sorted = [...visible].sort((a, b) => a - b);
  const median = sorted.length % 2
    ? sorted[Math.floor(sorted.length / 2)]
    : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  const deviations = sorted
    .map((value) => Math.abs(value - median))
    .sort((a, b) => a - b);
  const mad = deviations.length % 2
    ? deviations[Math.floor(deviations.length / 2)]
    : (deviations[deviations.length / 2 - 1] +
        deviations[deviations.length / 2]) /
      2;
  return {
    estimatedRefreshHz: Math.round((1000 / median) * 10) / 10,
    medianFrameMs: median,
    madFrameMs: mad,
    sampleCount: visible.length,
  };
};

export const detectFrameDrops = (
  intervals: number[],
  medianFrameMs: number,
  madFrameMs: number,
) => {
  const threshold = Math.max(
    medianFrameMs * 1.5,
    medianFrameMs + 3 * madFrameMs,
  );
  return intervals
    .map((intervalMs, index) => ({
      index,
      intervalMs,
      droppedFrames: Math.max(0, Math.round(intervalMs / medianFrameMs) - 1),
    }))
    .filter((entry) => entry.intervalMs > threshold && entry.droppedFrames > 0);
};

export const intervalsOverlap = (
  firstStart: number,
  firstEnd: number,
  secondStart: number,
  secondEnd: number,
) => Math.max(firstStart, secondStart) <= Math.min(firstEnd, secondEnd);

export const estimateRefreshRate = async (sampleCount = 60) => {
  if (typeof requestAnimationFrame === "undefined") return null;
  const intervals: number[] = [];
  let previous: number | null = null;
  await new Promise<void>((resolve) => {
    const sample = (timestamp: number) => {
      if (document.visibilityState === "visible" && previous !== null)
        intervals.push(timestamp - previous);
      previous = timestamp;
      if (intervals.length >= sampleCount) resolve();
      else requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  return estimateRefreshFromIntervals(intervals).estimatedRefreshHz;
};

let frameIndex = 0;

export const presentOnNextFrame = (
  element: HTMLElement,
  content: string,
  options: {
    requestedAtMonotonicMs: number;
    estimatedRefreshHz: number | null;
    className?: string;
  },
) =>
  new Promise<PresentationStamp>((resolve) => {
    const timerFiredAtMonotonicMs = performance.now();
    requestAnimationFrame((presentationFrameMs) => {
      frameIndex += 1;
      element.textContent = content;
      if (options.className !== undefined)
        element.className = options.className;
      const presentationCommitMs = performance.now();
      const result: PresentationStamp = {
        ...nowStamp({ frameIndex }),
        requestedAtMonotonicMs: options.requestedAtMonotonicMs,
        timerFiredAtMonotonicMs,
        presentationFrameMs,
        presentationCommitMs,
        nextFrameMs: null,
        estimatedRefreshHz: options.estimatedRefreshHz,
      };
      requestAnimationFrame((nextFrameMs) => {
        result.nextFrameMs = nextFrameMs;
      });
      resolve(result);
    });
  });

export type TimingHazardMonitor = {
  longTaskObserverSupported: boolean;
  stop: () => void;
};

export const observeTimingHazards = (options: {
  estimatedRefreshHz: number | null;
  onFrameDrop: (entry: {
    intervalMs: number;
    expectedFrameMs: number;
    droppedFrames: number;
  }) => void;
  onLongTask: (entry: { startTimeMs: number; durationMs: number }) => void;
}): TimingHazardMonitor => {
  const expectedFrameMs = options.estimatedRefreshHz
    ? 1000 / options.estimatedRefreshHz
    : 1000 / 60;
  const thresholdMs = Math.max(expectedFrameMs * 1.5, expectedFrameMs + 6);
  let stopped = false;
  let frameRequest: number | null = null;
  let previousFrame: number | null = null;
  const frame = (timestamp: number) => {
    if (stopped) return;
    if (
      previousFrame !== null &&
      document.visibilityState === "visible" &&
      timestamp - previousFrame > thresholdMs
    ) {
      const intervalMs = timestamp - previousFrame;
      options.onFrameDrop({
        intervalMs,
        expectedFrameMs,
        droppedFrames: Math.max(
          1,
          Math.round(intervalMs / expectedFrameMs) - 1,
        ),
      });
    }
    previousFrame = timestamp;
    frameRequest = requestAnimationFrame(frame);
  };
  if (typeof requestAnimationFrame !== "undefined")
    frameRequest = requestAnimationFrame(frame);

  let observer: PerformanceObserver | null = null;
  const supportsLongTask =
    typeof PerformanceObserver !== "undefined" &&
    (PerformanceObserver.supportedEntryTypes?.includes("longtask") ?? false);
  if (supportsLongTask) {
    observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        options.onLongTask({
          startTimeMs: entry.startTime,
          durationMs: entry.duration,
        });
    });
    try {
      observer.observe({ type: "longtask", buffered: false });
    } catch {
      observer = null;
    }
  }
  return {
    longTaskObserverSupported: Boolean(observer),
    stop: () => {
      if (stopped) return;
      stopped = true;
      if (frameRequest !== null) cancelAnimationFrame(frameRequest);
      observer?.disconnect();
    },
  };
};
