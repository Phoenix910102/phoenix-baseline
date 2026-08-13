import type {
  AssessmentSession,
  DerivedMetric,
  EvidenceClaim,
  MetricUnit,
  ModuleId,
  ModuleResult,
  TrialEvent,
  TrialRecord,
} from "../types";
import {
  interquartileRange,
  median,
  medianAbsoluteDeviation,
  percentile,
} from "./time";

type LooseTrial = TrialRecord & Record<string, unknown>;

const value = <T>(trial: LooseTrial, key: string, fallback: T): T =>
  (trial[key] as T | undefined) ?? fallback;

const isFormal = (trial: LooseTrial) => trial.condition.phase !== "practice";
const formalTrials = (trials: LooseTrial[]) => trials.filter(isFormal);
const reactionTrials = (trials: LooseTrial[]) =>
  formalTrials(trials).filter(
    (trial) => trial.condition.task === "simple-reaction",
  );
const validReactionTrials = (trials: LooseTrial[]) =>
  reactionTrials(trials).filter(
    (trial) =>
      trial.valid &&
      typeof value<number | null>(trial, "reactionMs", null) === "number" &&
      value(trial, "timingValid", true) &&
      !value(trial, "premature", false) &&
      !value(trial, "missed", false) &&
      !trial.quality.includes("focus-lost"),
  );

const roundedMedian = (values: number[]) =>
  values.length ? Math.round(median(values)) : null;

export const summarizeReaction = (
  trials: LooseTrial[],
  events: TrialEvent[] = [],
) => {
  const formal = reactionTrials(trials);
  const valid = validReactionTrials(trials);
  const times = valid.map((trial) => value(trial, "reactionMs", 0));
  const half = Math.floor(times.length / 2);
  const firstHalf = times.slice(0, half);
  const secondHalf = times.slice(half);
  const tapping = trials
    .filter((trial) => trial.condition.task === "motor-tapping")
    .map((trial) => value<number | null>(trial, "tapOffsetMs", null))
    .filter((entry): entry is number => typeof entry === "number");
  return {
    formalPresented: formal.length,
    validTrials: valid.length,
    p10Ms: times.length ? Math.round(percentile(times, 0.1)) : null,
    p25Ms: times.length ? Math.round(percentile(times, 0.25)) : null,
    medianMs: roundedMedian(times),
    p75Ms: times.length ? Math.round(percentile(times, 0.75)) : null,
    p90Ms: times.length ? Math.round(percentile(times, 0.9)) : null,
    madMs: times.length ? Math.round(medianAbsoluteDeviation(times)) : null,
    iqrMs: times.length ? Math.round(interquartileRange(times)) : null,
    secondHalfChangeMs:
      firstHalf.length && secondHalf.length
        ? Math.round(median(secondHalf) - median(firstHalf))
        : null,
    prematureResponses: events.filter((event) => {
      const data = event.data as Record<string, unknown>;
      return event.type === "premature_response" && data.practice !== true;
    }).length,
    missedResponses: formal.filter((trial) => value(trial, "missed", false))
      .length,
    motorTapMedianOffsetMs: roundedMedian(tapping),
  };
};

export const summarizeChoice = (
  trials: LooseTrial[],
  events: TrialEvent[] = [],
) => {
  const formal = formalTrials(trials);
  const go = formal.filter(
    (trial) => value<string>(trial, "stimulusType", "") !== "nogo",
  );
  const nogo = formal.filter(
    (trial) => value<string>(trial, "stimulusType", "") === "nogo",
  );
  const correctGo = go.filter(
    (trial) => trial.valid && value(trial, "correct", false),
  );
  const correctTimes = correctGo
    .filter((trial) => value(trial, "timingValid", true))
    .map((trial) => value<number | null>(trial, "reactionMs", null))
    .filter((reaction): reaction is number => typeof reaction === "number");
  const afterError: number[] = [];
  const afterCorrect: number[] = [];
  const repeatTimes: number[] = [];
  const switchTimes: number[] = [];
  for (let index = 1; index < formal.length; index += 1) {
    const current = formal[index];
    const previous = formal[index - 1];
    const currentRt = value<number | null>(current, "reactionMs", null);
    if (
      typeof currentRt !== "number" ||
      !value(current, "correct", false) ||
      !value(current, "timingValid", true) ||
      value<string>(current, "stimulusType", "") === "nogo"
    )
      continue;
    if (value(previous, "correct", false)) afterCorrect.push(currentRt);
    else afterError.push(currentRt);
    if (
      value<string>(previous, "stimulusType", "") ===
      value<string>(current, "stimulusType", "")
    )
      repeatTimes.push(currentRt);
    else if (value<string>(previous, "stimulusType", "") !== "nogo")
      switchTimes.push(currentRt);
  }
  return {
    formalPresented: formal.length,
    goAccuracyPercent: go.length
      ? Math.round((correctGo.length / go.length) * 100)
      : null,
    medianCorrectMs: roundedMedian(correctTimes),
    choiceErrors: go.filter(
      (trial) =>
        value<unknown>(trial, "responseValue", null) !== null &&
        !value(trial, "correct", false),
    ).length,
    omissions: go.filter(
      (trial) => value<unknown>(trial, "responseValue", null) === null,
    ).length,
    inhibitionErrors: nogo.filter(
      (trial) => value<unknown>(trial, "responseValue", null) !== null,
    ).length,
    prematureResponses: events.filter(
      (event) => event.type === "premature_response",
    ).length,
    postErrorSlowingMs:
      afterError.length && afterCorrect.length
        ? Math.round(median(afterError) - median(afterCorrect))
        : null,
    repeatMedianMs: roundedMedian(repeatTimes),
    switchMedianMs: roundedMedian(switchTimes),
  };
};

export const sequencePositionCredit = (expected: string, answer: string) => {
  if (!expected.length) return 0;
  let matched = 0;
  for (let index = 0; index < expected.length; index += 1)
    if (answer[index] === expected[index]) matched += 1;
  return Math.round((matched / expected.length) * 100);
};

export const summarizeMemory = (trials: LooseTrial[]) => {
  const formal = formalTrials(trials);
  const best = (direction: "forward" | "backward") =>
    Math.max(
      0,
      ...formal
        .filter(
          (trial) =>
            value<string>(trial, "direction", "") === direction &&
            value(trial, "correct", false),
        )
        .map((trial) => value(trial, "length", 0)),
    );
  const partial = formal.map((trial) =>
    value(
      trial,
      "positionCreditPercent",
      sequencePositionCredit(
        value(trial, "expected", ""),
        value(trial, "answer", ""),
      ),
    ),
  );
  return {
    forwardBestLength: best("forward"),
    backwardBestLength: best("backward"),
    totalCorrect: formal.filter((trial) => value(trial, "correct", false))
      .length,
    totalTrials: formal.length,
    meanPositionCreditPercent: partial.length
      ? Math.round(
          partial.reduce((sum, item) => sum + item, 0) / partial.length,
        )
      : null,
  };
};

export const shouldStopMemoryLevel = (results: boolean[]) =>
  results.length >= 2 && results.slice(-2).every((correct) => !correct);

export const summarizeTyping = (trials: LooseTrial[]) => {
  const completed = formalTrials(trials);
  const validCompleted = completed.filter((trial) => trial.valid);
  const firstInputs = validCompleted
    .filter((trial) => !trial.quality.includes("interrupted-resumed"))
    .map((trial) => value<number | null>(trial, "firstInputDelayMs", null))
    .filter((entry): entry is number => typeof entry === "number");
  const copy = validCompleted.find(
    (trial) => trial.condition.promptType === "copy",
  );
  const free = validCompleted.filter(
    (trial) => trial.condition.promptType === "free",
  );
  const copyRate = copy
    ? value<number | null>(copy, "charactersPerMinute", null)
    : null;
  const freeRates = free
    .map((trial) => value<number | null>(trial, "charactersPerMinute", null))
    .filter((entry): entry is number => typeof entry === "number");
  return {
    promptsCompleted: completed.length,
    medianFirstCommittedInputMs: roundedMedian(firstInputs),
    deletions: completed.reduce(
      (sum, trial) => sum + value(trial, "deletionCount", 0),
      0,
    ),
    pastes: completed.reduce(
      (sum, trial) => sum + value(trial, "pasteCount", 0),
      0,
    ),
    longPauses: completed.reduce(
      (sum, trial) => sum + value(trial, "longPauseCount", 0),
      0,
    ),
    focusLosses: completed.reduce(
      (sum, trial) => sum + value(trial, "blurCount", 0),
      0,
    ),
    copyCharactersPerMinute:
      typeof copyRate === "number" ? Math.round(copyRate) : null,
    freeMinusCopyCharactersPerMinute:
      typeof copyRate === "number" && freeRates.length
        ? Math.round(median(freeRates) - copyRate)
        : null,
  };
};

export const summarizeSpeech = (trials: LooseTrial[]) => {
  const completed = formalTrials(trials);
  const recorded = completed.filter(
    (trial) => value<string>(trial, "artifactStatus", "") === "recorded",
  );
  const onsets = recorded
    .map((trial) => value<number | null>(trial, "speechOnsetMs", null))
    .filter((entry): entry is number => typeof entry === "number");
  const efforts = completed
    .map((trial) => value<number | null>(trial, "effort", null))
    .filter((entry): entry is number => typeof entry === "number");
  const gaps = completed
    .map((trial) => value<number | null>(trial, "thoughtGap", null))
    .filter((entry): entry is number => typeof entry === "number");
  const average = (entries: number[]) =>
    entries.length
      ? Math.round(
          (entries.reduce((sum, item) => sum + item, 0) / entries.length) * 10,
        ) / 10
      : null;
  return {
    promptsCompleted: completed.length,
    recordingsSaved: recorded.length,
    medianSpeechOnsetMs: roundedMedian(onsets),
    averageEffort: average(efforts),
    averageThoughtSpeechGap: average(gaps),
  };
};

type MetricDefinition = {
  constructId: string;
  unit: MetricUnit;
  source: (result: ModuleResult) => TrialRecord[];
  denominator?: (result: ModuleResult) => TrialRecord[];
  events?: (result: ModuleResult) => TrialEvent[];
  algorithmVersion: string;
  algorithmParameters?: DerivedMetric["algorithmParameters"];
};

const resultFormal = (result: ModuleResult) => formalTrials(result.trials);
const resultReaction = (result: ModuleResult) => reactionTrials(result.trials);
const resultValidReaction = (result: ModuleResult) =>
  validReactionTrials(result.trials);
const trialWhere = (predicate: (trial: LooseTrial) => boolean) =>
  (result: ModuleResult) => resultFormal(result).filter(predicate);

const choiceGo = trialWhere(
  (trial) => value<string>(trial, "stimulusType", "") !== "nogo",
);
const choiceNoGo = trialWhere(
  (trial) => value<string>(trial, "stimulusType", "") === "nogo",
);
const correctChoiceGo = trialWhere(
  (trial) =>
    value<string>(trial, "stimulusType", "") !== "nogo" &&
    value(trial, "correct", false),
);
const timedCorrectChoiceGo = trialWhere(
  (trial) =>
    value<string>(trial, "stimulusType", "") !== "nogo" &&
    value(trial, "correct", false) &&
    value(trial, "timingValid", true),
);

export const metricRegistry: Record<
  ModuleId,
  Record<string, MetricDefinition>
> = {
  "simple-reaction": {
    formalPresented: { constructId: "reaction.opportunities", unit: "trial", source: resultReaction, algorithmVersion: "reaction-eligibility-v1" },
    validTrials: { constructId: "reaction.validity", unit: "trial", source: resultValidReaction, denominator: resultReaction, algorithmVersion: "reaction-eligibility-v1" },
    p10Ms: { constructId: "reaction.distribution", unit: "ms", source: resultValidReaction, algorithmVersion: "linear-percentile-v1" },
    p25Ms: { constructId: "reaction.distribution", unit: "ms", source: resultValidReaction, algorithmVersion: "linear-percentile-v1" },
    medianMs: { constructId: "reaction.distribution", unit: "ms", source: resultValidReaction, algorithmVersion: "median-v1" },
    p75Ms: { constructId: "reaction.distribution", unit: "ms", source: resultValidReaction, algorithmVersion: "linear-percentile-v1" },
    p90Ms: { constructId: "reaction.distribution", unit: "ms", source: resultValidReaction, algorithmVersion: "linear-percentile-v1" },
    madMs: { constructId: "reaction.variability", unit: "ms", source: resultValidReaction, algorithmVersion: "mad-v1" },
    iqrMs: { constructId: "reaction.variability", unit: "ms", source: resultValidReaction, algorithmVersion: "iqr-v1" },
    secondHalfChangeMs: { constructId: "reaction.within-session-change", unit: "ms", source: resultValidReaction, algorithmVersion: "half-median-difference-v1" },
    prematureResponses: { constructId: "reaction.premature", unit: "count", source: () => [], denominator: resultReaction, events: (result) => result.events.filter((event) => event.type === "premature_response"), algorithmVersion: "event-count-v1" },
    missedResponses: { constructId: "reaction.omission", unit: "count", source: trialWhere((trial) => value(trial, "missed", false)), denominator: resultReaction, algorithmVersion: "trial-count-v1" },
    motorTapMedianOffsetMs: { constructId: "motor.output-baseline", unit: "ms", source: (result) => result.trials.filter((trial) => trial.condition.task === "motor-tapping" && typeof value<number | null>(trial, "tapOffsetMs", null) === "number"), algorithmVersion: "median-v1" },
  },
  "choice-inhibition": {
    formalPresented: { constructId: "choice.opportunities", unit: "trial", source: resultFormal, algorithmVersion: "formal-trial-count-v1" },
    goAccuracyPercent: { constructId: "choice.accuracy", unit: "percent", source: correctChoiceGo, denominator: choiceGo, algorithmVersion: "proportion-v1" },
    medianCorrectMs: { constructId: "choice.speed", unit: "ms", source: timedCorrectChoiceGo, algorithmVersion: "median-v1" },
    choiceErrors: { constructId: "choice.errors", unit: "count", source: trialWhere((trial) => value<string>(trial, "stimulusType", "") !== "nogo" && value<unknown>(trial, "responseValue", null) !== null && !value(trial, "correct", false)), denominator: choiceGo, algorithmVersion: "trial-count-v1" },
    omissions: { constructId: "choice.omissions", unit: "count", source: trialWhere((trial) => value<string>(trial, "stimulusType", "") !== "nogo" && value<unknown>(trial, "responseValue", null) === null), denominator: choiceGo, algorithmVersion: "trial-count-v1" },
    inhibitionErrors: { constructId: "inhibition.errors", unit: "count", source: trialWhere((trial) => value<string>(trial, "stimulusType", "") === "nogo" && value<unknown>(trial, "responseValue", null) !== null), denominator: choiceNoGo, algorithmVersion: "trial-count-v1" },
    prematureResponses: { constructId: "choice.premature", unit: "count", source: () => [], denominator: resultFormal, events: (result) => result.events.filter((event) => event.type === "premature_response"), algorithmVersion: "event-count-v1" },
    postErrorSlowingMs: { constructId: "choice.post-error-adjustment", unit: "ms", source: resultFormal, algorithmVersion: "post-error-median-difference-v1" },
    repeatMedianMs: { constructId: "choice.repeat-switch", unit: "ms", source: resultFormal, algorithmVersion: "median-v1" },
    switchMedianMs: { constructId: "choice.repeat-switch", unit: "ms", source: resultFormal, algorithmVersion: "median-v1" },
  },
  "visual-memory": {
    forwardBestLength: { constructId: "digit-span.forward", unit: "digit-span", source: trialWhere((trial) => value<string>(trial, "direction", "") === "forward"), algorithmVersion: "highest-correct-span-v1" },
    backwardBestLength: { constructId: "digit-span.backward", unit: "digit-span", source: trialWhere((trial) => value<string>(trial, "direction", "") === "backward"), algorithmVersion: "highest-correct-span-v1" },
    totalCorrect: { constructId: "digit-span.accuracy", unit: "count", source: trialWhere((trial) => value(trial, "correct", false)), denominator: resultFormal, algorithmVersion: "trial-count-v1" },
    totalTrials: { constructId: "digit-span.opportunities", unit: "trial", source: resultFormal, algorithmVersion: "formal-trial-count-v1" },
    meanPositionCreditPercent: { constructId: "digit-span.partial-credit", unit: "percent", source: resultFormal, algorithmVersion: "serial-position-credit-v1" },
  },
  "typing-formation": {
    promptsCompleted: { constructId: "typing.opportunities", unit: "trial", source: resultFormal, algorithmVersion: "completed-prompt-count-v1" },
    medianFirstCommittedInputMs: { constructId: "typing.initiation", unit: "ms", source: trialWhere((trial) => trial.valid && !trial.quality.includes("interrupted-resumed") && typeof value<number | null>(trial, "firstInputDelayMs", null) === "number"), algorithmVersion: "median-v1" },
    deletions: { constructId: "typing.revision", unit: "count", source: resultFormal, algorithmVersion: "committed-text-delta-v1" },
    pastes: { constructId: "typing.paste", unit: "count", source: resultFormal, algorithmVersion: "input-type-count-v1" },
    longPauses: { constructId: "typing.pauses", unit: "count", source: resultFormal, algorithmVersion: "inter-input-threshold-v1", algorithmParameters: { thresholdMs: 1000 } },
    focusLosses: { constructId: "typing.focus", unit: "count", source: resultFormal, algorithmVersion: "blur-count-v1" },
    copyCharactersPerMinute: { constructId: "typing.motor-input-baseline", unit: "characters-per-minute", source: trialWhere((trial) => trial.valid && trial.condition.promptType === "copy"), algorithmVersion: "committed-character-rate-v1" },
    freeMinusCopyCharactersPerMinute: { constructId: "typing.formulation-cost", unit: "characters-per-minute", source: trialWhere((trial) => trial.valid), algorithmVersion: "paired-rate-difference-v1" },
  },
  "spoken-expression": {
    promptsCompleted: { constructId: "speech.opportunities", unit: "trial", source: resultFormal, algorithmVersion: "completed-prompt-count-v1" },
    recordingsSaved: { constructId: "speech.artifacts", unit: "count", source: trialWhere((trial) => value<string>(trial, "artifactStatus", "") === "recorded"), denominator: resultFormal, algorithmVersion: "artifact-status-count-v1" },
    medianSpeechOnsetMs: { constructId: "speech.initiation", unit: "ms", source: trialWhere((trial) => value<string>(trial, "artifactStatus", "") === "recorded" && typeof value<number | null>(trial, "speechOnsetMs", null) === "number"), algorithmVersion: "adaptive-rms-candidate-onset-v1" },
    averageEffort: { constructId: "speech.subjective-block", unit: "rating-0-10", source: trialWhere((trial) => typeof value<number | null>(trial, "effort", null) === "number"), algorithmVersion: "arithmetic-mean-v1" },
    averageThoughtSpeechGap: { constructId: "speech.thought-output-gap", unit: "rating-0-10", source: trialWhere((trial) => typeof value<number | null>(trial, "thoughtGap", null) === "number"), algorithmVersion: "arithmetic-mean-v1" },
  },
};

const uniqueIds = (items: Array<{ id: string }>) =>
  Array.from(new Set(items.map((item) => item.id)));

const metric = (
  sessionId: string,
  moduleId: ModuleId,
  metricKey: string,
  metricValue: number,
  definition: MetricDefinition,
  result: ModuleResult,
): DerivedMetric => {
  const sources = definition.source(result);
  const denominator = definition.denominator?.(result) ?? sources;
  return {
    id: crypto.randomUUID(),
    sessionId,
    moduleId,
    metricKey,
    constructId: definition.constructId,
    label: metricKey,
    value: metricValue,
    unit: definition.unit,
    sourceTrialIds: uniqueIds(sources),
    denominatorTrialIds: uniqueIds(denominator),
    sourceEventIds: uniqueIds(definition.events?.(result) ?? []),
    algorithmVersion: definition.algorithmVersion,
    algorithmParameters: definition.algorithmParameters ?? {},
  };
};

const claimText: Record<ModuleId, string> = {
  "simple-reaction": "描述本次、同裝置與同一輸入方式下的反應資料。",
  "choice-inhibition": "描述本次選擇與抑制任務中的觀察資料。",
  "visual-memory": "描述本次視覺呈現數字廣度中的觀察資料。",
  "typing-formation": "描述指定題目中的已提交文字歷程。",
  "spoken-expression": "描述校準後的候選語音活動與本人評分。",
};

export const deriveEvidence = (
  session: AssessmentSession,
): Pick<AssessmentSession, "metrics" | "claims"> => {
  const metrics: DerivedMetric[] = [];
  const claims: EvidenceClaim[] = [];
  for (const [key, result] of Object.entries(session.modules)) {
    if (!result) continue;
    const moduleId = key as ModuleId;
    const registry = metricRegistry[moduleId];
    const byConstruct = new Map<string, DerivedMetric[]>();
    for (const [summaryKey, summaryValue] of Object.entries(result.summary)) {
      const definition = registry[summaryKey];
      if (!definition || typeof summaryValue !== "number") continue;
      const derived = metric(
        session.manifest.sessionId,
        moduleId,
        summaryKey,
        summaryValue,
        definition,
        result,
      );
      metrics.push(derived);
      byConstruct.set(definition.constructId, [
        ...(byConstruct.get(definition.constructId) ?? []),
        derived,
      ]);
    }
    for (const [constructId, constructMetrics] of byConstruct) {
      const relevantTrials = new Set(
        constructMetrics.flatMap((item) => [
          ...item.sourceTrialIds,
          ...item.denominatorTrialIds,
        ]),
      );
      const invalidating = session.qualityFlags.filter(
        (flag) =>
          flag.moduleId === moduleId &&
          flag.severity === "invalidating" &&
          (!flag.trialId || relevantTrials.has(flag.trialId)),
      );
      claims.push({
        id: crypto.randomUUID(),
        sessionId: session.manifest.sessionId,
        moduleId,
        constructId,
        statement: `${claimText[moduleId]}構念：${constructId}。`,
        strength: invalidating.length ? "insufficient" : "descriptive",
        metricIds: constructMetrics.map((item) => item.id),
        limitations: [
          "沒有群體常模或臨床 cut-off",
          "瀏覽器呈現 frame 不是實體像素 onset 認證",
          "狀態、題本、輸入與裝置差異都必須一起解讀",
          ...invalidating.map((flag) => flag.message),
        ],
        generatedAt: new Date().toISOString(),
      });
    }
  }
  claims.push({
    id: crypto.randomUUID(),
    sessionId: session.manifest.sessionId,
    constructId: "global.non-diagnostic-boundary",
    statement:
      "所有結果只描述已測條件下的個人資料，不能換算 IQ、人口百分位或疾病診斷。",
    strength: "descriptive",
    metricIds: [],
    limitations: ["單次 session 不能建立穩定特質或因果效果"],
    generatedAt: new Date().toISOString(),
  });
  return { metrics, claims };
};
