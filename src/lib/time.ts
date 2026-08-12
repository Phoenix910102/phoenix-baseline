import type { ModuleId, TrialEvent } from "../types";

export const nowStamp = () => ({
  wallTime: new Date().toISOString(),
  monotonicMs: performance.now(),
});

export const makeEvent = (
  sessionId: string,
  moduleId: ModuleId,
  trialIndex: number,
  type: string,
  data: Record<string, unknown> = {},
): TrialEvent => ({
  id: crypto.randomUUID(),
  sessionId,
  moduleId,
  trialIndex,
  type,
  ...nowStamp(),
  data,
});

export const median = (values: number[]) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

export const standardDeviation = (values: number[]) => {
  if (values.length < 2) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1));
};

export const shuffled = <T,>(items: T[]) => {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
};
