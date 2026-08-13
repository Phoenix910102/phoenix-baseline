import { useEffect, useMemo, useRef, useState } from "react";
import { Instruction, ModuleShell } from "../components/ModuleShell";
import { foreperiodFor, type ChoiceStimulus } from "../lib/randomization";
import { storageFailureFlag } from "../lib/quality";
import { summarizeChoice } from "../lib/scoring";
import {
  acceptsLockedInput,
  feedbackFor,
  normalizeKeyboardInput,
  normalizePointerInput,
  observeTimingHazards,
  presentOnNextFrame,
  type NormalizedInputStamp,
  type PresentationStamp,
} from "../lib/trial-engine";
import { makeEvent, nowStamp } from "../lib/time";
import type { ModuleCheckpoint, TrialEvent, TrialRecord } from "../types";
import {
  checkpointWasActuallyStarted,
  checkpointOf,
  isRecoveredInterruptedTrial,
  recoverOrphanActiveTrial,
  restoredNonNegativeCount,
  trialBase,
  uniqueContextIds,
  type ActiveTrialDescriptor,
  type ModuleExecutionProps,
} from "./shared";

type Phase = "intro" | "waiting" | "ready" | "interval" | "storage-error";

const PRACTICE: ChoiceStimulus[] = [
  "left",
  "right",
  "nogo",
  "left",
  "right",
  "nogo",
];

export function ChoiceInhibition(props: ModuleExecutionProps) {
  const {
    sessionId,
    runId,
    assignment,
    inputProfile,
    deviceProfile,
    contextBeforeId,
    checkpoint,
    onCheckpoint,
    onComplete,
    onExit,
    onQualityFlag,
  } = props;
  const formal = useMemo(
    () => assignment.conditionOrder as ChoiceStimulus[],
    [assignment.conditionOrder],
  );
  const sequence = useMemo(() => [...PRACTICE, ...formal], [formal]);
  const recovery = useMemo(
    () =>
      recoverOrphanActiveTrial({
        checkpoint,
        sessionId,
        moduleId: "choice-inhibition",
        assignment,
        contextBeforeId,
      }),
    [assignment, checkpoint, contextBeforeId, sessionId],
  );
  const restoredTrials = useMemo(
    () => recovery.trials.filter((trial) => !isRecoveredInterruptedTrial(trial)),
    [recovery.trials],
  );
  const [phase, setPhase] = useState<Phase>("intro");
  const [count, setCount] = useState(restoredTrials.length);
  const [message, setMessage] = useState(
    checkpoint ? "已找到 checkpoint，可從下一個刺激繼續。" : "先看中央",
  );
  const stimulusNode = useRef<HTMLDivElement>(null);
  const trialsRef = useRef<TrialRecord[]>(recovery.trials);
  const eventsRef = useRef<TrialEvent[]>(recovery.events);
  const startedAt = useRef(checkpoint?.startedAt ?? new Date().toISOString());
  const activePhase = useRef<Phase>("intro");
  const currentTrialId = useRef<string | null>(null);
  const activeTrial = useRef<ActiveTrialDescriptor | null>(null);
  const currentStimulus = useRef<ChoiceStimulus>(sequence[count] ?? "left");
  const currentForeperiod = useRef(0);
  const presentation = useRef<PresentationStamp | null>(null);
  const timer = useRef<number | null>(null);
  const prematureAttempt = useRef(
    restoredNonNegativeCount(checkpoint?.state.prematureAttempt),
  );
  const keyArmed = useRef<Record<string, boolean>>({
    ArrowLeft: true,
    ArrowRight: true,
  });
  const disposed = useRef(false);
  const countRef = useRef(restoredTrials.length);
  const longTaskObserverSupported = useRef(false);
  const seed = assignment.rngSeed ?? assignment.formId;
  const contextBeforeIds = uniqueContextIds(checkpoint, contextBeforeId);

  const setActivePhase = (next: Phase) => {
    activePhase.current = next;
    if (activeTrial.current)
      activeTrial.current = { ...activeTrial.current, activePhase: next };
    setPhase(next);
  };
  const clearTimer = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const makeCheckpoint = (
    status: ModuleCheckpoint["status"] = "in-progress",
  ) =>
    checkpointOf({
      moduleId: "choice-inhibition",
      runId,
      status,
      startedAt: startedAt.current,
      nextTrialIndex: countRef.current,
      activeTrialId: currentTrialId.current ?? undefined,
      contextBeforeIds,
      trials: trialsRef.current,
      events: eventsRef.current,
      state: {
        prematureAttempt: prematureAttempt.current,
        plannedCount: sequence.length,
        activeTrial: activeTrial.current,
      },
    });

  const durableCheckpoint = async () => {
    try {
      await onCheckpoint(makeCheckpoint());
      return true;
    } catch {
      setActivePhase("storage-error");
      onQualityFlag(
        storageFailureFlag("choice-inhibition", currentTrialId.current ?? undefined),
      );
      return false;
    }
  };

  const finish = () => {
    onComplete({
      moduleId: "choice-inhibition",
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
      summary: summarizeChoice(
        trialsRef.current.filter(
          (trial) => !isRecoveredInterruptedTrial(trial),
        ),
        eventsRef.current,
      ),
    });
  };

  const schedule = async (opportunityIndex: number) => {
    clearTimer();
    if (opportunityIndex >= sequence.length) {
      finish();
      return;
    }
    const stimulus = sequence[opportunityIndex];
    countRef.current = opportunityIndex;
    const practice = opportunityIndex < PRACTICE.length;
    const trialId = crypto.randomUUID();
    const plannedTrialId = `${practice ? "practice" : "formal"}-${practice ? opportunityIndex : opportunityIndex - PRACTICE.length}-${stimulus}`;
    const foreperiodMs = foreperiodFor(
      seed,
      plannedTrialId,
      prematureAttempt.current,
      500,
      1000,
    );
    currentStimulus.current = stimulus;
    currentTrialId.current = trialId;
    currentForeperiod.current = foreperiodMs;
    presentation.current = null;
    const requestedAtMonotonicMs = nowStamp().monotonicMs;
    activeTrial.current = {
      trialId,
      trialIndex: opportunityIndex,
      phase: practice ? "practice" : "formal",
      activePhase: "waiting",
      logicalItemId: plannedTrialId,
      condition: {
        phase: practice ? "practice" : "formal",
        inputModality: inputProfile.modality,
        previousStimulus:
          opportunityIndex > 0 ? sequence[opportunityIndex - 1] : null,
      },
      stimulus: { type: stimulus },
      timing: { foreperiodMs, stimulusRequestedMs: requestedAtMonotonicMs },
    };
    setActivePhase("waiting");
    setMessage(practice ? "練習：先看中央" : "");
    if (stimulusNode.current) stimulusNode.current.textContent = "+";
    eventsRef.current = [
      ...eventsRef.current,
      makeEvent(
        sessionId,
        "choice-inhibition",
        opportunityIndex,
        "stimulus_requested",
        { stimulus, foreperiodMs },
        { trialId },
      ),
    ];
    if (!(await durableCheckpoint())) return;
    timer.current = window.setTimeout(async () => {
      if (!stimulusNode.current || disposed.current) return;
      const symbol = stimulus === "left" ? "←" : stimulus === "right" ? "→" : "●";
      presentation.current = await presentOnNextFrame(
        stimulusNode.current,
        symbol,
        {
          requestedAtMonotonicMs,
          estimatedRefreshHz: deviceProfile.estimatedRefreshHz,
          className: "choice-stimulus ready",
        },
      );
      if (disposed.current) return;
      eventsRef.current = [
        ...eventsRef.current,
        makeEvent(
          sessionId,
          "choice-inhibition",
          opportunityIndex,
          "stimulus_presented",
          {
            stimulus,
            requestedAtMonotonicMs,
            presentationFrameMs: presentation.current.presentationFrameMs,
            estimatedRefreshHz: deviceProfile.estimatedRefreshHz,
            practice,
          },
          { trialId, frameIndex: presentation.current.frameIndex },
        ),
      ];
      setActivePhase("ready");
      timer.current = window.setTimeout(
        () => void complete(null, opportunityIndex),
        1000,
      );
    }, foreperiodMs);
  };

  const complete = async (
    input: (NormalizedInputStamp & { responseValue: "left" | "right" }) | null,
    opportunityIndex: number,
  ) => {
    if (!presentation.current || !currentTrialId.current) return;
    clearTimer();
    const stimulus = currentStimulus.current;
    const practice = opportunityIndex < PRACTICE.length;
    const reactionMs = input
      ? input.eventMonotonicMs - presentation.current.presentationCommitMs
      : null;
    const correct =
      stimulus === "nogo"
        ? input === null
        : input?.responseValue === stimulus;
    let event: TrialEvent;
    if (input) {
      event = makeEvent(
        sessionId,
        "choice-inhibition",
        opportunityIndex,
        "response",
        {
          response: input.responseValue,
          reactionMs,
          inputModality: input.modality,
          pointerType: input.pointerType,
          key: input.key,
          correct,
          practice,
        },
        {
          trialId: currentTrialId.current,
          eventTimestampMs: input.rawEventTimestampMs,
        },
      );
    } else if (stimulus === "nogo") {
      event = makeEvent(
        sessionId,
        "choice-inhibition",
        opportunityIndex,
        "correct_inhibition",
        { stimulus: "nogo" },
        { trialId: currentTrialId.current },
      );
    } else {
      event = makeEvent(
        sessionId,
        "choice-inhibition",
        opportunityIndex,
        "omission",
        { stimulus },
        { trialId: currentTrialId.current },
      );
    }
    eventsRef.current = [...eventsRef.current, event];
    const timingHazards = eventsRef.current.filter(
      (item) =>
        item.trialId === currentTrialId.current &&
        (item.type === "frame_drop" || item.type === "long_task"),
    );
    const trial = {
      ...trialBase({
        id: currentTrialId.current,
        sessionId,
        moduleId: "choice-inhibition",
        assignment,
        trialIndex: opportunityIndex,
        contextBeforeId,
        condition: {
          phase: practice ? "practice" : "formal",
          inputModality: inputProfile.modality,
          previousStimulus:
            opportunityIndex > 0 ? sequence[opportunityIndex - 1] : null,
          longTaskObserverSupported: longTaskObserverSupported.current,
        },
        stimulus: { type: stimulus },
        response: {
          value: input?.responseValue ?? null,
          correct,
          inputModality: inputProfile.modality,
          pointerType: input?.pointerType,
          key: input?.key,
        },
        timing: {
          foreperiodMs: currentForeperiod.current,
          presentationFrameMs: presentation.current.presentationFrameMs,
          presentationCommitMs: presentation.current.presentationCommitMs,
          nextFrameMs: presentation.current.nextFrameMs ?? undefined,
          responseAtMonotonicMs: input?.eventMonotonicMs,
          eventTimestampMs: input?.rawEventTimestampMs,
          dispatchDelayMs: input?.dispatchDelayMs,
          reactionMs,
          frameIndex: presentation.current.frameIndex,
          estimatedRefreshHz: presentation.current.estimatedRefreshHz,
        },
        quality: timingHazards.map((item) => item.type),
        valid: true,
      }),
      stimulusType: stimulus,
      responseValue: input?.responseValue ?? null,
      reactionMs,
      correct,
      premature: false,
      timingValid: timingHazards.length === 0,
    };
    trialsRef.current = [...trialsRef.current, trial];
    currentTrialId.current = null;
    activeTrial.current = null;
    presentation.current = null;
    prematureAttempt.current = 0;
    setCount(opportunityIndex + 1);
    countRef.current = opportunityIndex + 1;
    const detail = input
      ? correct
        ? "正確"
        : stimulus === "nogo"
          ? "這次不該按"
          : "方向錯了"
      : stimulus === "nogo"
        ? "很好，沒有按"
        : "漏答";
    setMessage(feedbackFor(practice ? "practice" : "formal", detail));
    setActivePhase("interval");
    if (stimulusNode.current) {
      stimulusNode.current.textContent = "+";
      stimulusNode.current.className = "choice-stimulus";
    }
    if (!(await durableCheckpoint())) return;
    timer.current = window.setTimeout(
      () => void schedule(opportunityIndex + 1),
      practice ? 450 : 300,
    );
  };

  const respond = (
    input: NormalizedInputStamp,
    responseValue: "left" | "right",
  ) => {
    if (!acceptsLockedInput(inputProfile.modality, input)) {
      const practice = countRef.current < PRACTICE.length;
      eventsRef.current = [
        ...eventsRef.current,
        input.modality === "keyboard" && input.repeat
          ? makeEvent(
              sessionId,
              "choice-inhibition",
              countRef.current,
              "key_repeat_ignored",
              { key: input.key ?? "", code: input.code ?? "" },
              {
                trialId: currentTrialId.current ?? undefined,
                phase: practice ? "practice" : "formal",
              },
            )
          : makeEvent(
              sessionId,
              "choice-inhibition",
              countRef.current,
              "input_modality_mismatch",
              {
                expected: inputProfile.modality,
                received: input.modality,
                pointerType: input.pointerType,
                key: input.key,
              },
              {
                trialId: currentTrialId.current ?? undefined,
                phase: practice ? "practice" : "formal",
              },
            ),
      ];
      return;
    }
    if (activePhase.current === "waiting") {
      clearTimer();
      const opportunityIndex = countRef.current;
      const practice = opportunityIndex < PRACTICE.length;
      eventsRef.current = [
        ...eventsRef.current,
        makeEvent(
          sessionId,
          "choice-inhibition",
          opportunityIndex,
          "premature_response",
          {
            inputModality: input.modality,
            pointerType: input.pointerType,
            key: input.key,
            replacementRequired: true,
            practice,
          },
          {
            trialId: currentTrialId.current ?? undefined,
            eventTimestampMs: input.rawEventTimestampMs,
          },
        ),
      ];
      prematureAttempt.current += 1;
      currentTrialId.current = null;
      activeTrial.current = null;
      presentation.current = null;
      setMessage(feedbackFor(practice ? "practice" : "formal", "太早了"));
      setActivePhase("interval");
      void durableCheckpoint().then((saved) => {
        if (saved)
          timer.current = window.setTimeout(
            () => void schedule(opportunityIndex),
            450,
          );
      });
      return;
    }
    if (activePhase.current === "ready")
      void complete({ ...input, responseValue }, countRef.current);
  };

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        (event.code !== "ArrowLeft" && event.code !== "ArrowRight")
      )
        return;
      event.preventDefault();
      if (event.repeat) {
        respond(
          normalizeKeyboardInput(event),
          event.code === "ArrowLeft" ? "left" : "right",
        );
        return;
      }
      if (!keyArmed.current[event.code]) return;
      keyArmed.current[event.code] = false;
      respond(
        normalizeKeyboardInput(event),
        event.code === "ArrowLeft" ? "left" : "right",
      );
    };
    const keyup = (event: KeyboardEvent) => {
      if (event.code === "ArrowLeft" || event.code === "ArrowRight")
        keyArmed.current[event.code] = true;
    };
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
    return () => {
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
    };
  });

  useEffect(() => {
    const monitor = observeTimingHazards({
      estimatedRefreshHz: deviceProfile.estimatedRefreshHz,
      onFrameDrop: ({ intervalMs, expectedFrameMs, droppedFrames }) => {
        if (
          (activePhase.current !== "waiting" &&
            activePhase.current !== "ready") ||
          !currentTrialId.current
        )
          return;
        eventsRef.current = [
          ...eventsRef.current,
          makeEvent(
            sessionId,
            "choice-inhibition",
            countRef.current,
            "frame_drop",
            { intervalMs, expectedFrameMs, droppedFrames },
            {
              trialId: currentTrialId.current,
              phase:
                countRef.current < PRACTICE.length ? "practice" : "formal",
            },
          ),
        ];
      },
      onLongTask: ({ startTimeMs, durationMs }) => {
        if (
          (activePhase.current !== "waiting" &&
            activePhase.current !== "ready") ||
          !currentTrialId.current
        )
          return;
        eventsRef.current = [
          ...eventsRef.current,
          makeEvent(
            sessionId,
            "choice-inhibition",
            countRef.current,
            "long_task",
            { startTimeMs, durationMs },
            {
              trialId: currentTrialId.current,
              phase:
                countRef.current < PRACTICE.length ? "practice" : "formal",
            },
          ),
        ];
      },
    });
    longTaskObserverSupported.current = monitor.longTaskObserverSupported;
    return monitor.stop;
  }, [deviceProfile.estimatedRefreshHz, sessionId]);

  useEffect(
    () => () => {
      disposed.current = true;
      clearTimer();
    },
    [],
  );

  const start = async () => {
    disposed.current = false;
    eventsRef.current = [
      ...eventsRef.current,
      makeEvent(
        sessionId,
        "choice-inhibition",
        countRef.current,
        "module_started",
        { resumed: checkpointWasActuallyStarted(checkpoint) },
      ),
    ];
    if (!(await durableCheckpoint())) return;
    await schedule(restoredTrials.length);
  };

  const exit = async () => {
    clearTimer();
    disposed.current = true;
    if (
      currentTrialId.current &&
      activePhase.current !== "intro" &&
      activePhase.current !== "interval"
    )
      eventsRef.current = [
        ...eventsRef.current,
        makeEvent(
          sessionId,
          "choice-inhibition",
          countRef.current,
          "trial_interrupted",
          {
            logicalItemId: currentTrialId.current,
            activePhase: activePhase.current,
            reason: "user-exit",
          },
          { trialId: currentTrialId.current },
        ),
      ];
    await onExit(makeCheckpoint("interrupted"));
  };

  const progress =
    phase === "intro"
      ? "說明"
      : count < PRACTICE.length
        ? `練習 ${count}/${PRACTICE.length}`
        : `正式 ${count - PRACTICE.length}/${formal.length}`;

  return (
    <ModuleShell moduleId="choice-inhibition" progress={progress} onExit={exit}>
      {phase === "intro" ? (
        <Instruction
          eyebrow="約 7 分鐘"
          title="固定輸入、固定比例、可重現順序"
          body={`本 session 鎖定${inputProfile.modality === "keyboard" ? "方向鍵" : "畫面按鈕"}。6 次練習後有 48 個正式呈現機會（18 左、18 右、12 No-Go）；No-Go 不相鄰、同方向最多連續 3 次。預按補題，正式階段只顯示中性間隔。`}
          onStart={start}
        />
      ) : phase === "storage-error" ? (
        <div className="instruction-card">
          <span className="eyebrow">CHECKPOINT STOPPED</span>
          <h1>本機保存失敗，已停止下一題。</h1>
          <p>資料未確認寫入前不會繼續刺激。</p>
          <button className="secondary-button" type="button" onClick={exit}>
            離開
          </button>
        </div>
      ) : (
        <div className="choice-field">
          <div className="choice-stimulus" ref={stimulusNode}>
            +
          </div>
          <strong aria-live={count < PRACTICE.length ? "polite" : "off"}>
            {message || "請看中央"}
          </strong>
          <div className="choice-buttons">
            <button
              type="button"
              onPointerDown={(event) => {
                event.preventDefault();
                respond(normalizePointerInput(event.nativeEvent), "left");
              }}
            >
              ← 左
            </button>
            <button
              type="button"
              onPointerDown={(event) => {
                event.preventDefault();
                respond(normalizePointerInput(event.nativeEvent), "right");
              }}
            >
              右 →
            </button>
          </div>
        </div>
      )}
    </ModuleShell>
  );
}
