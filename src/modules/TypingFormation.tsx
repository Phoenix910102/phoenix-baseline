import { useEffect, useMemo, useRef, useState } from "react";
import type {
  CompositionEvent,
  FormEvent,
  KeyboardEvent,
} from "react";
import { Instruction, ModuleShell } from "../components/ModuleShell";
import { storageFailureFlag } from "../lib/quality";
import { summarizeTyping } from "../lib/scoring";
import {
  applyCommittedDelta,
  beginComposition,
  characterCount,
  charactersPerMinute,
  createTextCommitState,
  emptyTypingCounters,
  endComposition,
  interKeyInterval,
  observeTextInput,
  type TextCommitState,
  type TextSelection,
  type TypingCounters,
} from "../lib/text-input";
import { makeEvent, nowStamp } from "../lib/time";
import type {
  ModuleCheckpoint,
  TrialEvent,
  TrialEventDataMap,
  TrialEventType,
  TrialRecord,
} from "../types";
import {
  checkpointWasActuallyStarted,
  checkpointOf,
  isRecoveredInterruptedTrial,
  recoverOrphanActiveTrial,
  trialBase,
  uniqueContextIds,
  type ActiveTrialDescriptor,
  type ModuleExecutionProps,
} from "./shared";

const COPY_TEXT =
  "今天我把任務拆成小步驟，先確認目標，再留下下一步提示，最後按自己的節奏完成。";

const promptBank = {
  "copy-baseline": {
    id: "copy-baseline",
    promptType: "copy",
    title: "照抄一段文字",
    body: COPY_TEXT,
    instruction:
      "請依平常使用的中文輸入法照抄下列文字。這段主要留下鍵盤與輸入法基線，不要求刻意加速。",
  },
  "self-process": {
    id: "self-process",
    promptType: "free",
    title: "描述一次卡住又重新開始的經驗",
    body: "請寫下當時發生什麼、你腦中如何整理，以及最後怎麼往下走。內容不必完美，重點是自然形成文字。",
    instruction: "請自然回答，不必先在別處打草稿。",
  },
  "unfair-interviewer": {
    id: "unfair-interviewer",
    promptType: "free",
    title: "回應一位不合理的面試官",
    body: "面試官說：「你剛才停頓那麼久，代表你根本沒有準備吧？」請用你真正想表達的方式回應。",
    instruction: "請自然回答，不必刻意修飾成標準答案。",
  },
} as const;

type PromptId = keyof typeof promptBank;
type Phase = "intro" | "arming" | "write" | "saving" | "storage-error";

type ActivePromptState = {
  promptIndex: number;
  promptId: PromptId;
  trialId: string;
  draft: string;
  elapsedActiveMs: number;
  firstCommittedInputMs: number | null;
  inputMutationCount: number;
  insertedCharacterCount: number;
  deletedCharacterCount: number;
  keydownCount: number;
  pasteCount: number;
  blurCount: number;
  interKeyIntervalsMs: number[];
};

type TypingCheckpointState = {
  nextPromptIndex?: number;
  promptOrder?: PromptId[];
  activePrompt?: ActivePromptState | null;
};

type BeforeInputSnapshot = {
  inputType: string;
  data: string | null;
  valueBefore: string;
  selection: TextSelection;
};

const isPromptId = (value: string): value is PromptId => value in promptBank;

const restoredState = (
  checkpoint: ModuleCheckpoint | undefined,
): TypingCheckpointState =>
  (checkpoint?.state ?? {}) as TypingCheckpointState;

const finiteNumber = (value: unknown, fallback = 0) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const restoredActivePrompt = (
  value: ActivePromptState | null | undefined,
): ActivePromptState | null => {
  if (
    !value ||
    !Number.isInteger(value.promptIndex) ||
    !isPromptId(value.promptId) ||
    typeof value.trialId !== "string" ||
    typeof value.draft !== "string"
  )
    return null;
  return {
    ...value,
    elapsedActiveMs: finiteNumber(value.elapsedActiveMs),
    firstCommittedInputMs:
      typeof value.firstCommittedInputMs === "number"
        ? value.firstCommittedInputMs
        : null,
    inputMutationCount: finiteNumber(value.inputMutationCount),
    insertedCharacterCount: finiteNumber(value.insertedCharacterCount),
    deletedCharacterCount: finiteNumber(value.deletedCharacterCount),
    keydownCount: finiteNumber(value.keydownCount),
    pasteCount: finiteNumber(value.pasteCount),
    blurCount: finiteNumber(value.blurCount),
    interKeyIntervalsMs: Array.isArray(value.interKeyIntervalsMs)
      ? [...value.interKeyIntervalsMs].filter(
          (item): item is number =>
            typeof item === "number" && Number.isFinite(item) && item >= 0,
        )
      : [],
  };
};

const typingActiveTrial = (
  active: ActivePromptState,
): ActiveTrialDescriptor => {
  const prompt = promptBank[active.promptId];
  return {
    trialId: active.trialId,
    trialIndex: active.promptIndex,
    phase: "formal",
    activePhase: "write",
    logicalItemId: active.promptId,
    condition: {
      phase: "formal",
      promptId: active.promptId,
      promptType: prompt.promptType,
      orderPosition: active.promptIndex,
    },
    stimulus: {
      promptTitle: prompt.title,
      promptBody: prompt.body,
      copyTarget: prompt.promptType === "copy" ? COPY_TEXT : null,
    },
    response: {
      draft: active.draft,
      elapsedActiveMs: active.elapsedActiveMs,
      firstCommittedInputMs: active.firstCommittedInputMs,
      inputMutationCount: active.inputMutationCount,
      insertedCharacterCount: active.insertedCharacterCount,
      deletedCharacterCount: active.deletedCharacterCount,
      keydownCount: active.keydownCount,
      pasteCount: active.pasteCount,
      blurCount: active.blurCount,
      interKeyIntervalsMs: active.interKeyIntervalsMs,
    },
  };
};

export function TypingFormation(props: ModuleExecutionProps) {
  const {
    sessionId,
    runId,
    assignment,
    contextBeforeId,
    checkpoint,
    onCheckpoint,
    onComplete,
    onExit,
    onQualityFlag,
  } = props;
  const promptOrder = useMemo<PromptId[]>(() => {
    const assigned = assignment.conditionOrder.filter(isPromptId);
    return assigned.length
      ? Array.from(new Set(assigned))
      : ["copy-baseline", "self-process", "unfair-interviewer"];
  }, [assignment.conditionOrder]);
  const stateFromCheckpoint = useMemo(
    () => restoredState(checkpoint),
    [checkpoint],
  );
  const restoredActive = useMemo(
    () => restoredActivePrompt(stateFromCheckpoint.activePrompt),
    [stateFromCheckpoint.activePrompt],
  );
  const recovery = useMemo(
    () =>
      recoverOrphanActiveTrial({
        checkpoint,
        sessionId,
        moduleId: "typing-formation",
        assignment,
        contextBeforeId,
      }),
    [assignment, checkpoint, contextBeforeId, sessionId],
  );
  const [resumedTrialId] = useState(() =>
    restoredActive && recovery.recovered ? crypto.randomUUID() : undefined,
  );
  const continuedActive: ActivePromptState | null =
    restoredActive && recovery.recovered && resumedTrialId
      ? { ...restoredActive, trialId: resumedTrialId }
      : null;
  const restoredIndex = continuedActive?.promptIndex ?? Math.min(
    Math.max(
      0,
      Math.floor(
        finiteNumber(
          stateFromCheckpoint.nextPromptIndex,
          checkpoint?.nextTrialIndex ?? checkpoint?.trials.length ?? 0,
        ),
      ),
    ),
    promptOrder.length,
  );

  const [phase, setPhase] = useState<Phase>("intro");
  const [index, setIndex] = useState(restoredIndex);
  const [answer, setAnswer] = useState(continuedActive?.draft ?? "");
  const trialsRef = useRef<TrialRecord[]>(recovery.trials);
  const eventsRef = useRef<TrialEvent[]>(recovery.events);
  const startedAt = useRef(checkpoint?.startedAt ?? new Date().toISOString());
  const contextBeforeIds = uniqueContextIds(checkpoint, contextBeforeId);
  const indexRef = useRef(restoredIndex);
  const nextPromptIndexRef = useRef(restoredIndex);
  const trialIdRef = useRef<string | undefined>(continuedActive?.trialId);
  const answerRef = useRef(continuedActive?.draft ?? "");
  const segmentStartedAt = useRef(0);
  const elapsedBeforeSegment = useRef(continuedActive?.elapsedActiveMs ?? 0);
  const previousKeyAt = useRef<number | null>(null);
  const interKeyIntervals = useRef<number[]>(
    continuedActive?.interKeyIntervalsMs ?? [],
  );
  const keydownCount = useRef(continuedActive?.keydownCount ?? 0);
  const pasteCount = useRef(continuedActive?.pasteCount ?? 0);
  const blurCount = useRef(continuedActive?.blurCount ?? 0);
  const countersRef = useRef<TypingCounters>(
    continuedActive
      ? {
          firstCommittedInputMs: continuedActive.firstCommittedInputMs,
          inputMutationCount: continuedActive.inputMutationCount,
          insertedCharacterCount: continuedActive.insertedCharacterCount,
          deletedCharacterCount: continuedActive.deletedCharacterCount,
        }
      : emptyTypingCounters(),
  );
  const textStateRef = useRef<TextCommitState>(
    createTextCommitState(continuedActive?.draft ?? ""),
  );
  const beforeInputRef = useRef<BeforeInputSnapshot | null>(null);
  const resumedPromptRef = useRef(Boolean(continuedActive));
  const phaseRef = useRef<Phase>("intro");
  const draftCheckpointTimer = useRef<number | null>(null);
  const checkpointQueue = useRef<Promise<boolean>>(Promise.resolve(true));

  const updatePhase = (next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  };

  const elapsedActiveMs = () =>
    elapsedBeforeSegment.current +
    (segmentStartedAt.current ? performance.now() - segmentStartedAt.current : 0);

  const appendEvent = <K extends TrialEventType>(
    type: K,
    data: TrialEventDataMap[K],
    options: { eventTimestampMs?: number } = {},
  ) => {
    const item = makeEvent(
      sessionId,
      "typing-formation",
      indexRef.current,
      type,
      data,
      { trialId: trialIdRef.current, ...options },
    );
    eventsRef.current = [...eventsRef.current, item];
    return item;
  };

  const resetPromptMeasurement = async (
    promptIndex: number,
    active: ActivePromptState | null,
  ) => {
    indexRef.current = promptIndex;
    nextPromptIndexRef.current = promptIndex;
    setIndex(promptIndex);
    const draft = active?.draft ?? "";
    answerRef.current = draft;
    setAnswer(draft);
    trialIdRef.current = active?.trialId ?? crypto.randomUUID();
    elapsedBeforeSegment.current = active?.elapsedActiveMs ?? 0;
    segmentStartedAt.current = 0;
    previousKeyAt.current = null;
    interKeyIntervals.current = active?.interKeyIntervalsMs ?? [];
    keydownCount.current = active?.keydownCount ?? 0;
    pasteCount.current = active?.pasteCount ?? 0;
    blurCount.current = active?.blurCount ?? 0;
    countersRef.current = active
      ? {
          firstCommittedInputMs: active.firstCommittedInputMs,
          inputMutationCount: active.inputMutationCount,
          insertedCharacterCount: active.insertedCharacterCount,
          deletedCharacterCount: active.deletedCharacterCount,
        }
      : emptyTypingCounters();
    textStateRef.current = createTextCommitState(draft);
    beforeInputRef.current = null;
    resumedPromptRef.current = Boolean(active);
    updatePhase("arming");
    const activeState = activePromptState(true);
    if (!activeState) return false;
    const saved = await durableCheckpoint(makeCheckpoint("in-progress", activeState));
    if (!saved) return false;
    segmentStartedAt.current = nowStamp().monotonicMs;
    appendEvent("prompt_revealed", {
      promptId: promptOrder[promptIndex],
    });
    updatePhase("write");
    return true;
  };

  const activePromptState = (force = false): ActivePromptState | null => {
    if (
      (!force && phaseRef.current !== "write") ||
      indexRef.current >= promptOrder.length ||
      !trialIdRef.current
    )
      return null;
    return {
      promptIndex: indexRef.current,
      promptId: promptOrder[indexRef.current],
      trialId: trialIdRef.current,
      draft: answerRef.current,
      elapsedActiveMs: elapsedActiveMs(),
      firstCommittedInputMs: countersRef.current.firstCommittedInputMs,
      inputMutationCount: countersRef.current.inputMutationCount,
      insertedCharacterCount: countersRef.current.insertedCharacterCount,
      deletedCharacterCount: countersRef.current.deletedCharacterCount,
      keydownCount: keydownCount.current,
      pasteCount: pasteCount.current,
      blurCount: blurCount.current,
      interKeyIntervalsMs: [...interKeyIntervals.current],
    };
  };

  const makeCheckpoint = (
    status: ModuleCheckpoint["status"] = "in-progress",
    active = activePromptState(),
  ) =>
    checkpointOf({
      moduleId: "typing-formation",
      runId,
      status,
      startedAt: startedAt.current,
      nextTrialIndex: nextPromptIndexRef.current,
      activeTrialId: active?.trialId,
      contextBeforeIds,
      trials: trialsRef.current,
      events: eventsRef.current,
      state: {
        nextPromptIndex: nextPromptIndexRef.current,
        promptOrder,
        activePrompt: active,
        activeTrial: active ? typingActiveTrial(active) : null,
      },
    });

  const writeCheckpoint = async (
    item: ModuleCheckpoint,
    surfaceFailure: boolean,
  ) => {
    try {
      await onCheckpoint(item);
      return true;
    } catch {
      if (surfaceFailure) {
        updatePhase("storage-error");
        onQualityFlag(
          storageFailureFlag("typing-formation", trialIdRef.current),
        );
      }
      return false;
    }
  };

  const queueCheckpoint = (
    item: ModuleCheckpoint,
    surfaceFailure: boolean,
  ) => {
    const queued = checkpointQueue.current
      .catch(() => false)
      .then(() => writeCheckpoint(item, surfaceFailure));
    checkpointQueue.current = queued;
    return queued;
  };

  const durableCheckpoint = (item: ModuleCheckpoint) =>
    queueCheckpoint(item, true);

  const clearDraftCheckpointTimer = () => {
    if (draftCheckpointTimer.current !== null)
      window.clearTimeout(draftCheckpointTimer.current);
    draftCheckpointTimer.current = null;
  };

  const scheduleDraftCheckpoint = () => {
    if (phaseRef.current !== "write") return;
    clearDraftCheckpointTimer();
    draftCheckpointTimer.current = window.setTimeout(() => {
      draftCheckpointTimer.current = null;
      if (phaseRef.current === "write")
        void durableCheckpoint(makeCheckpoint());
    }, 750);
  };

  useEffect(() => {
    const handlePageHide = () => {
      clearDraftCheckpointTimer();
      if (phaseRef.current !== "write") return;
      if (
        indexRef.current >= promptOrder.length ||
        !trialIdRef.current
      )
        return;
      const active: ActivePromptState = {
        promptIndex: indexRef.current,
        promptId: promptOrder[indexRef.current],
        trialId: trialIdRef.current,
        draft: answerRef.current,
        elapsedActiveMs:
          elapsedBeforeSegment.current +
          (segmentStartedAt.current
            ? performance.now() - segmentStartedAt.current
            : 0),
        firstCommittedInputMs: countersRef.current.firstCommittedInputMs,
        inputMutationCount: countersRef.current.inputMutationCount,
        insertedCharacterCount: countersRef.current.insertedCharacterCount,
        deletedCharacterCount: countersRef.current.deletedCharacterCount,
        keydownCount: keydownCount.current,
        pasteCount: pasteCount.current,
        blurCount: blurCount.current,
        interKeyIntervalsMs: [...interKeyIntervals.current],
      };
      const item = checkpointOf({
        moduleId: "typing-formation",
        runId,
        status: "interrupted",
        startedAt: startedAt.current,
        nextTrialIndex: nextPromptIndexRef.current,
        activeTrialId: active.trialId,
        contextBeforeIds,
        trials: trialsRef.current,
        events: eventsRef.current,
        state: {
          nextPromptIndex: nextPromptIndexRef.current,
          promptOrder,
          activePrompt: active,
          activeTrial: typingActiveTrial(active),
        },
      });
      const queued = checkpointQueue.current
        .catch(() => false)
        .then(async () => {
          try {
            await onCheckpoint(item);
            return true;
          } catch {
            return false;
          }
        });
      checkpointQueue.current = queued;
      void queued;
    };
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      clearDraftCheckpointTimer();
    };
  }, [contextBeforeIds, onCheckpoint, promptOrder, runId]);

  const finish = () =>
    onComplete({
      moduleId: "typing-formation",
      runId,
      startedAt: startedAt.current,
      completedAt: new Date().toISOString(),
      randomization: assignment,
      preSnapshotIds: contextBeforeIds,
      postSnapshotId: null,
      contextBeforeIds,
      trials: trialsRef.current,
      events: eventsRef.current,
      artifacts: [],
      summary: summarizeTyping(
        trialsRef.current.filter(
          (trial) => !isRecoveredInterruptedTrial(trial),
        ),
      ),
    });

  const start = async () => {
    appendEvent("module_started", {
      resumed: checkpointWasActuallyStarted(checkpoint),
    });
    if (restoredIndex >= promptOrder.length) {
      if (!(await durableCheckpoint(makeCheckpoint("in-progress", null)))) return;
      finish();
      return;
    }
    await resetPromptMeasurement(restoredIndex, continuedActive);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const now = performance.now();
    const intervalMs = interKeyInterval(previousKeyAt.current, now);
    previousKeyAt.current = now;
    keydownCount.current += 1;
    if (intervalMs !== null) interKeyIntervals.current.push(intervalMs);
    appendEvent(
      "key_timing",
      {
        intervalMs,
        key: event.key,
        code: event.code,
        repeat: event.repeat,
        composing:
          textStateRef.current.composing || event.nativeEvent.isComposing,
      },
      { eventTimestampMs: event.timeStamp },
    );
    scheduleDraftCheckpoint();
  };

  const handleBeforeInput = (event: FormEvent<HTMLTextAreaElement>) => {
    const native = event.nativeEvent as InputEvent;
    const item: BeforeInputSnapshot = {
      inputType: native.inputType || "unknown",
      data: typeof native.data === "string" ? native.data : null,
      valueBefore: event.currentTarget.value,
      selection: [
        event.currentTarget.selectionStart,
        event.currentTarget.selectionEnd,
      ],
    };
    beforeInputRef.current = item;
    appendEvent(
      "before_input",
      {
        inputType: item.inputType,
        data: item.data,
        valueBefore: item.valueBefore,
        selectionStart: item.selection[0],
        selectionEnd: item.selection[1],
      },
      { eventTimestampMs: event.timeStamp },
    );
  };

  const applyCommit = (delta: ReturnType<typeof observeTextInput>["committedDelta"]) => {
    countersRef.current = applyCommittedDelta(
      countersRef.current,
      delta,
      elapsedActiveMs(),
    );
  };

  const handleInput = (event: FormEvent<HTMLTextAreaElement>) => {
    const native = event.nativeEvent as InputEvent;
    const pending = beforeInputRef.current;
    const valueAfter = event.currentTarget.value;
    const selectionAfter: TextSelection = [
      event.currentTarget.selectionStart,
      event.currentTarget.selectionEnd,
    ];
    const observed = observeTextInput(textStateRef.current, valueAfter, {
      isComposing: native.isComposing,
      selectionBefore: pending?.selection,
      selectionAfter,
    });
    textStateRef.current = observed.state;
    answerRef.current = valueAfter;
    setAnswer(valueAfter);
    if (observed.rawDelta)
      appendEvent(
        "input_delta",
        {
          inputType: pending?.inputType ?? native.inputType ?? "unknown",
          data:
            pending?.data ??
            (typeof native.data === "string" ? native.data : null),
          deletedText: observed.rawDelta.deletedText,
          insertedText: observed.rawDelta.insertedText,
          valueBefore: observed.rawDelta.valueBefore,
          valueAfter: observed.rawDelta.valueAfter,
          selectionBefore: observed.rawDelta.selectionBefore,
          selectionAfter: observed.rawDelta.selectionAfter,
        },
        { eventTimestampMs: event.timeStamp },
      );
    applyCommit(observed.committedDelta);
    beforeInputRef.current = null;
    scheduleDraftCheckpoint();
  };

  const handleCompositionStart = (
    event: CompositionEvent<HTMLTextAreaElement>,
  ) => {
    textStateRef.current = beginComposition(textStateRef.current);
    appendEvent("composition_start", {}, {
      eventTimestampMs: event.timeStamp,
    });
    scheduleDraftCheckpoint();
  };

  const handleCompositionUpdate = (
    event: CompositionEvent<HTMLTextAreaElement>,
  ) => {
    appendEvent("composition_update", { data: event.data }, {
      eventTimestampMs: event.timeStamp,
    });
    scheduleDraftCheckpoint();
  };

  const handleCompositionEnd = (
    event: CompositionEvent<HTMLTextAreaElement>,
  ) => {
    const valueAfter = event.currentTarget.value;
    const selectionAfter: TextSelection = [
      event.currentTarget.selectionStart,
      event.currentTarget.selectionEnd,
    ];
    const committed = endComposition(
      textStateRef.current,
      valueAfter,
      selectionAfter,
    );
    textStateRef.current = committed.state;
    answerRef.current = valueAfter;
    setAnswer(valueAfter);
    if (committed.rawDelta)
      appendEvent(
        "input_delta",
        {
          inputType: "insertCompositionText",
          data: event.data,
          deletedText: committed.rawDelta.deletedText,
          insertedText: committed.rawDelta.insertedText,
          valueBefore: committed.rawDelta.valueBefore,
          valueAfter: committed.rawDelta.valueAfter,
          selectionBefore: committed.rawDelta.selectionBefore,
          selectionAfter: committed.rawDelta.selectionAfter,
        },
        { eventTimestampMs: event.timeStamp },
      );
    applyCommit(committed.committedDelta);
    beforeInputRef.current = null;
    appendEvent("composition_end", { data: event.data }, {
      eventTimestampMs: event.timeStamp,
    });
    scheduleDraftCheckpoint();
  };

  const finishPrompt = async () => {
    if (phaseRef.current !== "write") return;
    clearDraftCheckpointTimer();
    if (!(await checkpointQueue.current)) return;
    updatePhase("saving");
    const promptIndex = indexRef.current;
    const promptId = promptOrder[promptIndex];
    const prompt = promptBank[promptId];
    const finalAnswer = answerRef.current;
    const durationMs = Math.round(elapsedActiveMs());
    const intervals = [...interKeyIntervals.current];
    const trialId = trialIdRef.current ?? crypto.randomUUID();
    const firstInputDelayMs = countersRef.current.firstCommittedInputMs;
    const finalCharacterCount = characterCount(finalAnswer);
    const trial = {
      ...trialBase({
        id: trialId,
        sessionId,
        moduleId: "typing-formation",
        assignment,
        trialIndex: promptIndex,
        contextBeforeId,
        condition: {
          phase: "formal",
          promptId,
          promptType: prompt.promptType,
          orderPosition: promptIndex,
          resumed: resumedPromptRef.current,
        },
        stimulus: {
          promptTitle: prompt.title,
          promptBody: prompt.body,
          copyTarget: prompt.promptType === "copy" ? COPY_TEXT : null,
        },
        response: {
          answer: finalAnswer,
          finalCharacterCount,
        },
        quality: resumedPromptRef.current ? ["interrupted-resumed"] : [],
        valid: finalAnswer.trim().length >= 10,
      }),
      promptId,
      promptType: prompt.promptType,
      finalAnswer,
      durationMs,
      firstInputDelayMs,
      keydownCount: keydownCount.current,
      inputMutationCount: countersRef.current.inputMutationCount,
      insertedCharacterCount: countersRef.current.insertedCharacterCount,
      deletionCount: countersRef.current.deletedCharacterCount,
      pasteCount: pasteCount.current,
      blurCount: blurCount.current,
      interKeyIntervalsMs: intervals,
      longPauseThresholdMs: 1000,
      longPauseCount: intervals.filter((value) => value >= 1000).length,
      longestPauseMs: intervals.length ? Math.max(...intervals) : 0,
      finalCharacterCount,
      charactersPerMinute: charactersPerMinute(
        finalCharacterCount,
        durationMs,
      ),
    };
    trialsRef.current = [...trialsRef.current, trial];
    appendEvent("answer_complete", {
      promptId,
      promptType: prompt.promptType,
      durationMs,
      answerLength: finalCharacterCount,
      firstCommittedInputMs: firstInputDelayMs,
    });
    const nextPromptIndex = promptIndex + 1;
    nextPromptIndexRef.current = nextPromptIndex;
    eventsRef.current = [
      ...eventsRef.current,
      makeEvent(
        sessionId,
        "typing-formation",
        promptIndex,
        "checkpoint",
        { nextTrialIndex: nextPromptIndex },
        { trialId },
      ),
    ];
    trialIdRef.current = undefined;
    segmentStartedAt.current = 0;
    const saved = await durableCheckpoint(
      makeCheckpoint("in-progress", null),
    );
    if (!saved) return;
    if (nextPromptIndex >= promptOrder.length) finish();
    else await resetPromptMeasurement(nextPromptIndex, null);
  };

  const exit = async () => {
    clearDraftCheckpointTimer();
    await checkpointQueue.current.catch(() => false);
    if (phaseRef.current === "write" && trialIdRef.current)
      appendEvent("trial_interrupted", {
        logicalItemId: trialIdRef.current,
        activePhase: phaseRef.current,
        reason: "user-exit",
      });
    await onExit(makeCheckpoint("interrupted"));
  };

  const prompt = promptOrder[index] ? promptBank[promptOrder[index]] : null;
  return (
    <ModuleShell
      moduleId="typing-formation"
      progress={
        phase === "intro"
          ? "說明"
          : `文字 ${Math.min(index + 1, promptOrder.length)}/${promptOrder.length}`
      }
      onExit={exit}
    >
      {phase === "intro" ? (
        <Instruction
          eyebrow="約 8 分鐘"
          title="先留輸入基線，再看文字如何形成"
          body={`${checkpoint ? "已找到 checkpoint；完成的題目與目前草稿可以續作。" : "先照抄一段文字，再回答兩個開放題。"} 這組保存 beforeinput、input delta、組字事件與每個按鍵間隔；字符統計只採已提交的文字變化，避免中文 IME 被重複計數。`}
          onStart={start}
        />
      ) : phase === "arming" ? (
        <div className="instruction-card" aria-busy="true">
          <span className="eyebrow">CHECKPOINT</span>
          <h1>正在保存這題的起始狀態…</h1>
          <p>完成本機寫入後才會顯示題目並開始計時。</p>
        </div>
      ) : phase === "storage-error" ? (
        <div className="instruction-card">
          <span className="eyebrow">CHECKPOINT ERROR</span>
          <h1>本機保存失敗，已停止下一題。</h1>
          <p>資料仍留在目前頁面的記憶體中；請先不要重新整理，並嘗試儲存離開。</p>
          <button className="secondary-button" type="button" onClick={exit}>
            儲存並離開
          </button>
        </div>
      ) : prompt ? (
        <div className="writing-card" aria-busy={phase === "saving"}>
          <span className="eyebrow">
            {prompt.promptType === "copy" ? "照抄基線" : `題目 ${index + 1}`}
          </span>
          <h2>{prompt.title}</h2>
          <p>{prompt.instruction}</p>
          <blockquote>{prompt.body}</blockquote>
          <textarea
            autoFocus
            value={answer}
            onChange={(event) => {
              answerRef.current = event.target.value;
              setAnswer(event.target.value);
            }}
            onBeforeInput={handleBeforeInput}
            onInput={handleInput}
            onKeyDown={handleKeyDown}
            onCompositionStart={handleCompositionStart}
            onCompositionUpdate={handleCompositionUpdate}
            onCompositionEnd={handleCompositionEnd}
            onPaste={(event) => {
              pasteCount.current += 1;
              appendEvent(
                "paste",
                { length: event.clipboardData.getData("text").length },
                { eventTimestampMs: event.timeStamp },
              );
              scheduleDraftCheckpoint();
            }}
            onFocus={(event) => {
              appendEvent("focus", {}, { eventTimestampMs: event.timeStamp });
              scheduleDraftCheckpoint();
            }}
            onBlur={(event) => {
              blurCount.current += 1;
              appendEvent("blur", {}, { eventTimestampMs: event.timeStamp });
              clearDraftCheckpointTimer();
              void durableCheckpoint(makeCheckpoint());
            }}
            disabled={phase === "saving"}
            placeholder={
              prompt.promptType === "copy"
                ? "在這裡照抄上方文字…"
                : "從你最想說的那一句開始…"
            }
            aria-label="文字回答"
          />
          <div className="writing-footer">
            <span>{characterCount(answer)} 字元｜資料只存在這台裝置</span>
            <button
              className="primary-button"
              disabled={phase === "saving" || answer.trim().length < 10}
              type="button"
              onClick={() => void finishPrompt()}
            >
              {phase === "saving"
                ? "正在保存…"
                : index + 1 < promptOrder.length
                  ? "保存並下一題"
                  : "保存並完成文字組"}
            </button>
          </div>
        </div>
      ) : (
        <div className="instruction-card">
          <h1>題本無法載入。</h1>
          <button className="secondary-button" type="button" onClick={exit}>
            離開
          </button>
        </div>
      )}
    </ModuleShell>
  );
}
