import type { AssessmentSession, DerivedMetric, EvidenceClaim, ModuleId, ModuleResult } from "../types";
import { median, standardDeviation } from "./time";

export type ReactionTrial = { id: string; reactionMs: number | null; premature: boolean; missed: boolean };
export type ChoiceTrial = { id: string; stimulus: "left" | "right" | "nogo"; response: "left" | "right" | null; reactionMs: number | null; correct: boolean; premature: boolean };
export type MemoryTrial = { id: string; direction: "forward" | "backward"; length: number; correct: boolean };

export const summarizeReaction = (trials: ReactionTrial[]) => {
  const valid = trials.filter((trial) => trial.reactionMs !== null && !trial.premature && !trial.missed);
  const times = valid.map((trial) => trial.reactionMs as number);
  return {
    validTrials: valid.length,
    medianMs: Math.round(median(times)),
    variabilityMs: Math.round(standardDeviation(times)),
    slowResponses: times.filter((time) => time > 750).length,
    prematureResponses: trials.filter((trial) => trial.premature).length,
    missedResponses: trials.filter((trial) => trial.missed).length,
  };
};

export const summarizeChoice = (trials: ChoiceTrial[]) => {
  const go = trials.filter((trial) => trial.stimulus !== "nogo");
  const nogo = trials.filter((trial) => trial.stimulus === "nogo");
  const correctTimes = go.filter((trial) => trial.correct && trial.reactionMs !== null).map((trial) => trial.reactionMs as number);
  return {
    accuracyPercent: Math.round((go.filter((trial) => trial.correct).length / Math.max(1, go.length)) * 100),
    medianCorrectMs: Math.round(median(correctTimes)),
    choiceErrors: go.filter((trial) => trial.response !== null && !trial.correct).length,
    omissions: go.filter((trial) => trial.response === null).length,
    inhibitionErrors: nogo.filter((trial) => trial.response !== null).length,
    prematureResponses: trials.filter((trial) => trial.premature).length,
  };
};

export const summarizeMemory = (trials: MemoryTrial[]) => {
  const best = (direction: MemoryTrial["direction"]) =>
    Math.max(0, ...trials.filter((trial) => trial.direction === direction && trial.correct).map((trial) => trial.length));
  return {
    forwardBestLength: best("forward"),
    backwardBestLength: best("backward"),
    totalCorrect: trials.filter((trial) => trial.correct).length,
    totalTrials: trials.length,
  };
};

export const shouldStopMemoryLevel = (results: boolean[]) => results.length >= 2 && results.slice(-2).every((correct) => !correct);

const metric = (sessionId: string, moduleId: ModuleId, label: string, value: number, unit: string, sourceTrialIds: string[]): DerivedMetric => ({
  id: crypto.randomUUID(),
  sessionId,
  moduleId,
  label,
  value,
  unit,
  sourceTrialIds,
  algorithmVersion: "0.1.0",
});

export const deriveEvidence = (session: AssessmentSession): Pick<AssessmentSession, "metrics" | "claims"> => {
  const metrics: DerivedMetric[] = [];
  Object.entries(session.modules).forEach(([id, result]) => {
    if (!result) return;
    const sourceTrialIds = (result as ModuleResult).trials
      .map((trial) => trial.id)
      .filter((trialId): trialId is string => typeof trialId === "string");
    Object.entries((result as ModuleResult).summary).forEach(([label, value]) => {
      if (typeof value === "number") metrics.push(metric(session.manifest.sessionId, id as ModuleId, label, value, label.toLowerCase().includes("ms") ? "ms" : "count", sourceTrialIds));
    });
  });
  const claims: EvidenceClaim[] = [{
    id: crypto.randomUUID(),
    sessionId: session.manifest.sessionId,
    statement: "這份結果只描述本次、這台裝置與這些條件下的表現；需要跨日重測才能討論穩定模式。",
    strength: "descriptive",
    metricIds: metrics.map((item) => item.id),
    limitations: ["沒有群體常模", "瀏覽器與輸入裝置會影響時間", "狀態因素可能改變表現"],
    generatedAt: new Date().toISOString(),
  }];
  return { metrics, claims };
};
