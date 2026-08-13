import type {
  ClockStamp,
  ModuleId,
  TrialEvent,
  TrialEventDataMap,
  TrialEventType,
} from "../types";

const fallbackUuid = () =>
  `clock-${Date.now()}-${Math.random().toString(16).slice(2)}`;

export const CLOCK_EPOCH_ID =
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : fallbackUuid();

export const TIME_ORIGIN_MS =
  typeof performance !== "undefined" && Number.isFinite(performance.timeOrigin)
    ? performance.timeOrigin
    : Date.now();

export const nowStamp = (
  options: { eventTimestampMs?: number; frameIndex?: number } = {},
): ClockStamp => ({
  wallTime: new Date().toISOString(),
  monotonicMs:
    typeof performance !== "undefined" ? performance.now() : Date.now(),
  timeOriginMs: TIME_ORIGIN_MS,
  clockEpochId: CLOCK_EPOCH_ID,
  ...options,
});

export const makeEvent = <K extends TrialEventType>(
  sessionId: string,
  moduleId: ModuleId,
  trialIndex: number,
  type: K,
  data: TrialEventDataMap[K],
  options: {
    trialId?: string;
    eventTimestampMs?: number;
    frameIndex?: number;
    phase?: TrialEvent<K>["phase"];
  } = {},
): TrialEvent<K> => ({
  id: crypto.randomUUID(),
  sessionId,
  moduleId,
  trialIndex,
  trialId: options.trialId,
  phase:
    options.phase ??
    (type === "module_started"
      ? "setup"
      : (data as Record<string, unknown>).practice === true
        ? "practice"
        : "formal"),
  eventSchemaVersion: "1.0.0",
  type,
  ...nowStamp({
    eventTimestampMs: options.eventTimestampMs,
    frameIndex: options.frameIndex,
  }),
  data,
});

export const median = (values: number[]) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

export const percentile = (values: number[], probability: number) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * Math.min(1, Math.max(0, probability));
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
};

export const interquartileRange = (values: number[]) =>
  percentile(values, 0.75) - percentile(values, 0.25);

export const medianAbsoluteDeviation = (values: number[]) => {
  if (!values.length) return 0;
  const center = median(values);
  return median(values.map((value) => Math.abs(value - center)));
};

export const standardDeviation = (values: number[]) => {
  if (values.length < 2) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
      (values.length - 1),
  );
};

export const minutesBetween = (earlierIso: string | null, laterIso: string) => {
  if (!earlierIso) return null;
  const earlier = Date.parse(earlierIso);
  const later = Date.parse(laterIso);
  if (!Number.isFinite(earlier) || !Number.isFinite(later)) return null;
  return Math.round((later - earlier) / 60_000);
};

export const localDateTimeValue = (date = new Date()) => {
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
};

export const localInputToIso = (value: string) =>
  value ? new Date(value).toISOString() : null;
