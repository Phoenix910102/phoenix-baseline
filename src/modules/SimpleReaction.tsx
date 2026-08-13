import { useEffect, useMemo, useRef, useState } from "react";
import { Instruction, ModuleShell } from "../components/ModuleShell";
import { foreperiodFor } from "../lib/randomization";
import { storageFailureFlag } from "../lib/quality";
import { summarizeReaction } from "../lib/scoring";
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

type Phase =
  | "intro"
  | "motor-waiting"
  | "motor-ready"
  | "waiting"
  | "ready"
  | "interval"
  | "storage-error";

const PRACTICE_OPPORTUNITIES = 4;
const FORMAL_OPPORTUNITIES = 48;
const MOTOR_OPPORTUNITIES = 8;
const RESPONSE_WINDOW_MS = 1500;

export function SimpleReaction(props: ModuleExecutionProps) {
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
  const recovery = useMemo(
    () =>
      recoverOrphanActiveTrial({
        checkpoint,
        sessionId,
        moduleId: "simple-reaction",
        assignment,
        contextBeforeId,
      }),
    [assignment, checkpoint, contextBeforeId, sessionId],
  );
  const restoredMain = useMemo(
    () =>
      recovery.trials.filter(
        (trial) =>
          trial.condition.task === "simple-reaction" &&
          !isRecoveredInterruptedTrial(trial),
      ),
    [recovery.trials],
  );
  const restoredMotor = useMemo(
    () =>
      recovery.trials.filter(
        (trial) =>
          trial.condition.task === "motor-tapping" &&
          !isRecoveredInterruptedTrial(trial),
      ),
    [recovery.trials],
  );
  const [phase, setPhase] = useState<Phase>("intro");
  const [mainCount, setMainCount] = useState(restoredMain.length);
  const [motorCount, setMotorCount] = useState(restoredMotor.length);
  const [message, setMessage] = useState(
    checkpoint ? "已找到上次完成的 trial，可從下一題繼續。" : "看到圓點就按下",
  );
  const stimulusNode = useRef<HTMLSpanElement>(null);
  const trialsRef = useRef<TrialRecord[]>(recovery.trials);
  const eventsRef = useRef<TrialEvent[]>(recovery.events);
  const startedAt = useRef(checkpoint?.startedAt ?? new Date().toISOString());
  const currentTrialId = useRef<string | null>(null);
  const activeTrial = useRef<ActiveTrialDescriptor | null>(null);
  const presentation = useRef<PresentationStamp | null>(null);
  const timer = useRef<number | null>(null);
  const activePhase = useRef<Phase>("intro");
  const prematureAttempt = useRef(
    restoredNonNegativeCount(checkpoint?.state.prematureAttempt),
  );
  const currentForeperiod = useRef(0);
  const keyArmed = useRef(true);
  const disposed = useRef(false);
  const mainCountRef = useRef(restoredMain.length);
  const motorCountRef = useRef(restoredMotor.length);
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
      moduleId: "simple-reaction",
      runId,
      status,
      startedAt: startedAt.current,
      nextTrialIndex: mainCountRef.current,
      activeTrialId: currentTrialId.current ?? undefined,
      contextBeforeIds,
      trials: trialsRef.current,
      events: eventsRef.current,
      state: {
        mainOpportunityCount: mainCountRef.current,
        motorOpportunityCount: motorCountRef.current,
        prematureAttempt: prematureAttempt.current,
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
        storageFailureFlag("simple-reaction", currentTrialId.current ?? undefined),
      );
      return false;
    }
  };

  const finish = () => {
    const mainTrials = trialsRef.current.filter(
      (trial) =>
        trial.condition.task === "simple-reaction" &&
        !isRecoveredInterruptedTrial(trial),
    );
    onComplete({
      moduleId: "simple-reaction",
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
      summary: summarizeReaction(mainTrials, eventsRef.current),
    });
  };

  const scheduleMotor = async (opportunityIndex: number) => {
    clearTimer();
    if (opportunityIndex >= MOTOR_OPPORTUNITIES) {
      await scheduleMain(mainCountRef.current);
      return;
    }
    const trialId = crypto.randomUUID();
    currentTrialId.current = trialId;
    motorCountRef.current = opportunityIndex;
    activeTrial.current = {
      trialId,
      trialIndex: opportunityIndex,
      phase: "practice",
      activePhase: "motor-waiting",
      logicalItemId: `motor-${opportunityIndex}`,
      condition: { task: "motor-tapping", phase: "practice" },
      stimulus: { symbol: "circle" },
    };
    presentation.current = null;
    setActivePhase("motor-waiting");
    setMessage("跟著節奏：看到圓點就按一次");
    if (stimulusNode.current) stimulusNode.current.textContent = "+";
    if (!(await durableCheckpoint())) return;
    timer.current = window.setTimeout(async () => {
      if (!stimulusNode.current || disposed.current) return;
      const requestedAtMonotonicMs = performance.now();
      presentation.current = await presentOnNextFrame(stimulusNode.current, "●", {
        requestedAtMonotonicMs,
        estimatedRefreshHz: deviceProfile.estimatedRefreshHz,
      });
      if (disposed.current) return;
      setActivePhase("motor-ready");
      timer.current = window.setTimeout(() => {
        void completeMotor(null, opportunityIndex);
      }, RESPONSE_WINDOW_MS);
    }, 600);
  };

  const completeMotor = async (
    input: NormalizedInputStamp | null,
    opportunityIndex: number,
  ) => {
    if (!presentation.current || !currentTrialId.current) return;
    clearTimer();
    const offset = input
      ? input.eventMonotonicMs - presentation.current.presentationCommitMs
      : null;
    const trial = {
      ...trialBase({
        id: currentTrialId.current,
        sessionId,
        moduleId: "simple-reaction",
        assignment,
        trialIndex: opportunityIndex,
        contextBeforeId,
        condition: { task: "motor-tapping", phase: "practice" },
        stimulus: { symbol: "circle" },
        response: {
          value: input ? "tap" : null,
          inputModality: inputProfile.modality,
        },
        timing: {
          presentationFrameMs: presentation.current.presentationFrameMs,
          presentationCommitMs: presentation.current.presentationCommitMs,
          nextFrameMs: presentation.current.nextFrameMs ?? undefined,
          responseAtMonotonicMs: input?.eventMonotonicMs,
          eventTimestampMs: input?.rawEventTimestampMs,
          dispatchDelayMs: input?.dispatchDelayMs,
          reactionMs: offset,
          frameIndex: presentation.current.frameIndex,
          estimatedRefreshHz: presentation.current.estimatedRefreshHz,
        },
        valid: input !== null,
      }),
      tapOffsetMs: offset,
    };
    trialsRef.current = [...trialsRef.current, trial];
    currentTrialId.current = null;
    activeTrial.current = null;
    presentation.current = null;
    motorCountRef.current = opportunityIndex + 1;
    setMotorCount(opportunityIndex + 1);
    setActivePhase("interval");
    if (stimulusNode.current) stimulusNode.current.textContent = "+";
    if (!(await durableCheckpoint())) return;
    timer.current = window.setTimeout(
      () => void scheduleMotor(opportunityIndex + 1),
      350,
    );
  };

  const scheduleMain = async (opportunityIndex: number) => {
    clearTimer();
    if (opportunityIndex >= PRACTICE_OPPORTUNITIES + FORMAL_OPPORTUNITIES) {
      finish();
      return;
    }
    const trialId = crypto.randomUUID();
    mainCountRef.current = opportunityIndex;
    currentTrialId.current = trialId;
    presentation.current = null;
    const practice = opportunityIndex < PRACTICE_OPPORTUNITIES;
    const plannedTrialId = `${practice ? "practice" : "formal"}-${practice ? opportunityIndex : opportunityIndex - PRACTICE_OPPORTUNITIES}`;
    const foreperiodMs = foreperiodFor(
      seed,
      plannedTrialId,
      prematureAttempt.current,
      800,
      1800,
    );
    currentForeperiod.current = foreperiodMs;
    const requestedAtMonotonicMs = nowStamp().monotonicMs;
    activeTrial.current = {
      trialId,
      trialIndex: opportunityIndex,
      phase: practice ? "practice" : "formal",
      activePhase: "waiting",
      logicalItemId: plannedTrialId,
      condition: {
        task: "simple-reaction",
        phase: practice ? "practice" : "formal",
        inputModality: inputProfile.modality,
      },
      stimulus: { symbol: "circle" },
      timing: { foreperiodMs, stimulusRequestedMs: requestedAtMonotonicMs },
    };
    setActivePhase("waiting");
    setMessage(practice ? "練習：先等圓點" : "");
    if (stimulusNode.current) stimulusNode.current.textContent = "+";
    eventsRef.current = [
      ...eventsRef.current,
      makeEvent(
        sessionId,
        "simple-reaction",
        opportunityIndex,
        "stimulus_requested",
        { stimulus: "circle", foreperiodMs },
        { trialId },
      ),
    ];
    if (!(await durableCheckpoint())) return;
    timer.current = window.setTimeout(async () => {
      if (!stimulusNode.current || disposed.current) return;
      presentation.current = await presentOnNextFrame(stimulusNode.current, "●", {
        requestedAtMonotonicMs,
        estimatedRefreshHz: deviceProfile.estimatedRefreshHz,
      });
      if (disposed.current) return;
      eventsRef.current = [
        ...eventsRef.current,
        makeEvent(
          sessionId,
          "simple-reaction",
          opportunityIndex,
          "stimulus_presented",
          {
            stimulus: "circle",
            requestedAtMonotonicMs,
            presentationFrameMs: presentation.current.presentationFrameMs,
            estimatedRefreshHz: deviceProfile.estimatedRefreshHz,
            practice,
          },
          {
            trialId,
            frameIndex: presentation.current.frameIndex,
          },
        ),
      ];
      setActivePhase("ready");
      timer.current = window.setTimeout(() => {
        void completeMain(null, opportunityIndex, foreperiodMs);
      }, RESPONSE_WINDOW_MS);
    }, foreperiodMs);
  };

  const completeMain = async (
    input: NormalizedInputStamp | null,
    opportunityIndex: number,
    foreperiodMs: number,
  ) => {
    if (!presentation.current || !currentTrialId.current) return;
    clearTimer();
    const practice = opportunityIndex < PRACTICE_OPPORTUNITIES;
    const reactionMs = input
      ? input.eventMonotonicMs - presentation.current.presentationCommitMs
      : null;
    const event = input
      ? makeEvent(
          sessionId,
          "simple-reaction",
          opportunityIndex,
          "response",
          {
            response: "tap",
            reactionMs,
            inputModality: input.modality,
            pointerType: input.pointerType,
            key: input.key,
            practice,
          },
          {
            trialId: currentTrialId.current ?? undefined,
            eventTimestampMs: input.rawEventTimestampMs,
          },
        )
      : makeEvent(
          sessionId,
          "simple-reaction",
          opportunityIndex,
          "missed_response",
          { stimulus: "circle", practice },
          { trialId: currentTrialId.current },
        );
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
        moduleId: "simple-reaction",
        assignment,
        trialIndex: opportunityIndex,
        contextBeforeId,
        condition: {
          task: "simple-reaction",
          phase: practice ? "practice" : "formal",
          inputModality: inputProfile.modality,
          longTaskObserverSupported: longTaskObserverSupported.current,
        },
        stimulus: { symbol: "circle" },
        response: {
          value: input ? "tap" : null,
          inputModality: inputProfile.modality,
          pointerType: input?.pointerType,
          key: input?.key,
        },
        timing: {
          foreperiodMs,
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
        valid: input !== null,
      }),
      reactionMs,
      premature: false,
      missed: input === null,
      foreperiodMs,
      timingValid: timingHazards.length === 0,
    };
    trialsRef.current = [...trialsRef.current, trial];
    currentTrialId.current = null;
    activeTrial.current = null;
    presentation.current = null;
    prematureAttempt.current = 0;
    setMainCount(opportunityIndex + 1);
    mainCountRef.current = opportunityIndex + 1;
    setMessage(
      feedbackFor(
        practice ? "practice" : "formal",
        input ? `${Math.round(reactionMs ?? 0)} ms` : "沒有偵測到反應",
      ),
    );
    setActivePhase("interval");
    if (stimulusNode.current) stimulusNode.current.textContent = "+";
    if (!(await durableCheckpoint())) return;
    timer.current = window.setTimeout(
      () => void scheduleMain(opportunityIndex + 1),
      practice ? 450 : 300,
    );
  };

  const respond = (input: NormalizedInputStamp) => {
    if (!acceptsLockedInput(inputProfile.modality, input)) {
      const practice = mainCountRef.current < PRACTICE_OPPORTUNITIES;
      eventsRef.current = [
        ...eventsRef.current,
        input.modality === "keyboard" && input.repeat
          ? makeEvent(
              sessionId,
              "simple-reaction",
              mainCountRef.current,
              "key_repeat_ignored",
              { key: input.key ?? "", code: input.code ?? "" },
              {
                trialId: currentTrialId.current ?? undefined,
                phase: practice ? "practice" : "formal",
              },
            )
          : makeEvent(
              sessionId,
              "simple-reaction",
              mainCountRef.current,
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
    if (activePhase.current === "motor-ready") {
      void completeMotor(input, motorCountRef.current);
      return;
    }
    if (activePhase.current === "waiting") {
      clearTimer();
      const opportunityIndex = mainCountRef.current;
      const practice = opportunityIndex < PRACTICE_OPPORTUNITIES;
      eventsRef.current = [
        ...eventsRef.current,
        makeEvent(
          sessionId,
          "simple-reaction",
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
            () => void scheduleMain(opportunityIndex),
            500,
          );
      });
      return;
    }
    if (activePhase.current === "ready")
      void completeMain(
        input,
        mainCountRef.current,
        currentForeperiod.current,
      );
  };

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      event.preventDefault();
      if (event.repeat) {
        respond(normalizeKeyboardInput(event));
        return;
      }
      if (!keyArmed.current) return;
      keyArmed.current = false;
      respond(normalizeKeyboardInput(event));
    };
    const keyup = (event: KeyboardEvent) => {
      if (event.code === "Space") keyArmed.current = true;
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
            "simple-reaction",
            mainCountRef.current,
            "frame_drop",
            { intervalMs, expectedFrameMs, droppedFrames },
            {
              trialId: currentTrialId.current,
              phase:
                mainCountRef.current < PRACTICE_OPPORTUNITIES
                  ? "practice"
                  : "formal",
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
            "simple-reaction",
            mainCountRef.current,
            "long_task",
            { startTimeMs, durationMs },
            {
              trialId: currentTrialId.current,
              phase:
                mainCountRef.current < PRACTICE_OPPORTUNITIES
                  ? "practice"
                  : "formal",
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
        "simple-reaction",
        mainCountRef.current,
        "module_started",
        { resumed: checkpointWasActuallyStarted(checkpoint) },
      ),
    ];
    if (!(await durableCheckpoint())) return;
    if (restoredMotor.length < MOTOR_OPPORTUNITIES)
      await scheduleMotor(restoredMotor.length);
    else await scheduleMain(restoredMain.length);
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
          "simple-reaction",
          mainCountRef.current,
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

  const formalDone = Math.max(0, mainCount - PRACTICE_OPPORTUNITIES);
  const progress =
    phase === "intro"
      ? "說明"
      : motorCount < MOTOR_OPPORTUNITIES
        ? `動作基線 ${motorCount}/${MOTOR_OPPORTUNITIES}`
        : mainCount < PRACTICE_OPPORTUNITIES
          ? `練習 ${mainCount}/${PRACTICE_OPPORTUNITIES}`
          : `正式 ${formalDone}/${FORMAL_OPPORTUNITIES}`;

  return (
    <ModuleShell moduleId="simple-reaction" progress={progress} onExit={exit}>
      {phase === "intro" ? (
        <Instruction
          eyebrow="約 6 分鐘"
          title="固定一種輸入，等真正的呈現 frame"
          body={`本 session 鎖定${inputProfile.modality === "keyboard" ? "空白鍵" : "畫面點按"}。先做 8 次短動作基線，再完成 4 次練習與 48 個正式呈現機會；預按只留事件並補題。正式題不回饋正誤或毫秒數。`}
          onStart={start}
        />
      ) : phase === "storage-error" ? (
        <div className="instruction-card">
          <span className="eyebrow">CHECKPOINT STOPPED</span>
          <h1>本機保存失敗，已停止下一題。</h1>
          <p>目前畫面不會繼續，以免看起來完成卻遺失 trial。請先離開並檢查瀏覽器儲存空間。</p>
          <button className="secondary-button" type="button" onClick={exit}>
            保存現況並離開
          </button>
        </div>
      ) : (
        <button
          className={`reaction-field ${phase.includes("ready") ? "ready" : phase}`}
          type="button"
          onPointerDown={(event) => {
            event.preventDefault();
            respond(normalizePointerInput(event.nativeEvent));
          }}
          aria-label="反應測驗區"
        >
          <span className="fixation" ref={stimulusNode}>
            +
          </span>
          <strong aria-live={mainCount < PRACTICE_OPPORTUNITIES ? "polite" : "off"}>
            {message || "請看中央"}
          </strong>
        </button>
      )}
    </ModuleShell>
  );
}
