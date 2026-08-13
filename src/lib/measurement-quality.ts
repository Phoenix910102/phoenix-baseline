import type { ModuleResult, QualityFlag } from "../types";
import {
  summarizeChoice,
  summarizeMemory,
  summarizeReaction,
  summarizeSpeech,
  summarizeTyping,
} from "./scoring";

const summaryFor = (result: ModuleResult) => {
  if (result.moduleId === "simple-reaction")
    return summarizeReaction(
      result.trials.filter(
        (trial) => trial.condition.task === "simple-reaction",
      ),
      result.events,
    );
  if (result.moduleId === "choice-inhibition")
    return summarizeChoice(result.trials, result.events);
  if (result.moduleId === "visual-memory")
    return summarizeMemory(
      result.trials.filter((trial) => trial.condition.phase === "formal"),
    );
  if (result.moduleId === "typing-formation")
    return summarizeTyping(result.trials);
  return summarizeSpeech(result.trials.filter((trial) => trial.valid));
};

export const applyVisibilityQuality = (
  result: ModuleResult,
  flags: QualityFlag[],
): ModuleResult => {
  const focusFlags = flags.filter(
    (flag) =>
      flag.code === "focus-lost" &&
      flag.moduleId === result.moduleId &&
      flag.startedAtMonotonicMs !== undefined &&
      flag.endedAtMonotonicMs !== undefined,
  );
  if (!focusFlags.length) return result;
  const trials = result.trials.map((trial) => {
    const trialEvents = result.events.filter(
      (event) => event.trialId === trial.id,
    );
    const matchingFlags = focusFlags.filter((flag) => {
      if (flag.trialId && flag.trialId !== trial.id) return false;
      const sameEpoch = trialEvents
        .filter((event) => event.clockEpochId === flag.clockEpochId)
        .map((event) => event.monotonicMs);
      if (!sameEpoch.length) return false;
      const trialStart = Math.min(...sameEpoch);
      const trialEnd = Math.max(...sameEpoch);
      return (
        Math.max(trialStart, flag.startedAtMonotonicMs as number) <=
        Math.min(trialEnd, flag.endedAtMonotonicMs as number)
      );
    });
    if (!matchingFlags.length) return trial;
    return {
      ...trial,
      valid: false,
      quality: Array.from(
        new Set([
          ...trial.quality,
          ...matchingFlags.map((flag) => flag.id),
        ]),
      ),
    };
  });
  const next = { ...result, trials };
  return { ...next, summary: summaryFor(next) };
};
