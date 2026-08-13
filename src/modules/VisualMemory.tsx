import { useEffect, useMemo, useRef, useState } from "react";
import { Instruction, ModuleShell } from "../components/ModuleShell";
import { deriveSeed, digitSequence } from "../lib/randomization";
import { storageFailureFlag } from "../lib/quality";
import {
  sequencePositionCredit,
  shouldStopMemoryLevel,
  summarizeMemory,
} from "../lib/scoring";
import { makeEvent } from "../lib/time";
import type {
  ModuleCheckpoint,
  TrialEvent,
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

type Direction = "forward" | "backward";
type Phase =
  | "intro"
  | "present"
  | "answer"
  | "classify"
  | "feedback"
  | "storage-error";

type Cursor = {
  directionIndex: number;
  length: number;
  attempt: number;
  levelResults: boolean[];
  practiceDone: boolean;
};

const startLength = (direction: Direction) => (direction === "forward" ? 3 : 2);
const maximumLength = (direction: Direction) => (direction === "forward" ? 9 : 8);

export function VisualMemory(props: ModuleExecutionProps) {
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
  const directions = useMemo(
    () => assignment.conditionOrder as Direction[],
    [assignment.conditionOrder],
  );
  const recovery = useMemo(
    () =>
      recoverOrphanActiveTrial({
        checkpoint,
        sessionId,
        moduleId: "visual-memory",
        assignment,
        contextBeforeId,
      }),
    [assignment, checkpoint, contextBeforeId, sessionId],
  );
  const restored = checkpoint?.state as Partial<Cursor> | undefined;
  const initialDirectionIndex = Number(restored?.directionIndex ?? 0);
  const initialDirection = directions[initialDirectionIndex] ?? "forward";
  const [phase, setPhase] = useState<Phase>("intro");
  const [cursor, setCursor] = useState<Cursor>({
    directionIndex: initialDirectionIndex,
    length: Number(restored?.length ?? startLength(initialDirection)),
    attempt: Number(restored?.attempt ?? 0),
    levelResults: Array.isArray(restored?.levelResults)
      ? (restored?.levelResults as boolean[])
      : [],
    practiceDone: Boolean(restored?.practiceDone),
  });
  const [sequence, setSequence] = useState<number[]>([]);
  const [visibleDigit, setVisibleDigit] = useState<number | null>(null);
  const [answer, setAnswer] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<TrialRecord | null>(null);
  const trialsRef = useRef<TrialRecord[]>(recovery.trials);
  const eventsRef = useRef<TrialEvent[]>(recovery.events);
  const startedAt = useRef(checkpoint?.startedAt ?? new Date().toISOString());
  const timerIds = useRef<number[]>([]);
  const answerStartedAt = useRef(0);
  const currentCursor = useRef(cursor);
  const currentTrialId = useRef<string | null>(null);
  const activeTrial = useRef<ActiveTrialDescriptor | null>(null);
  const phaseRef = useRef<Phase>("intro");
  const sequenceRef = useRef<number[]>([]);
  const answerRef = useRef("");
  const pendingRef = useRef<TrialRecord | null>(null);
  const contextBeforeIds = uniqueContextIds(checkpoint, contextBeforeId);
  const seed = assignment.rngSeed ?? assignment.formId;

  const clearTimers = () => {
    timerIds.current.forEach(window.clearTimeout);
    timerIds.current = [];
  };
  useEffect(() => () => clearTimers(), []);

  const updateCursor = (next: Cursor) => {
    currentCursor.current = next;
    setCursor(next);
  };

  const updatePhase = (next: Phase) => {
    phaseRef.current = next;
    if (activeTrial.current)
      activeTrial.current = { ...activeTrial.current, activePhase: next };
    setPhase(next);
  };

  const makeCheckpoint = (
    status: ModuleCheckpoint["status"] = "in-progress",
  ) =>
    checkpointOf({
      moduleId: "visual-memory",
      runId,
      status,
      startedAt: startedAt.current,
      nextTrialIndex: trialsRef.current.length,
      activeTrialId: currentTrialId.current ?? undefined,
      contextBeforeIds,
      trials: trialsRef.current,
      events: eventsRef.current,
      state: {
        ...currentCursor.current,
        activeTrial: activeTrial.current,
        partialTrial:
          phaseRef.current === "intro" || phaseRef.current === "feedback"
            ? null
            : {
                trialId: currentTrialId.current,
                phase: phaseRef.current,
                sequence: sequenceRef.current,
                answer: answerRef.current,
                pending: pendingRef.current,
              },
      },
    });

  const durableCheckpoint = async () => {
    try {
      await onCheckpoint(makeCheckpoint());
      return true;
    } catch {
      updatePhase("storage-error");
      onQualityFlag(storageFailureFlag("visual-memory", currentTrialId.current ?? undefined));
      return false;
    }
  };

  const finish = () =>
    onComplete({
      moduleId: "visual-memory",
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
      summary: summarizeMemory(
        trialsRef.current.filter(
          (trial) =>
            trial.condition.phase === "formal" &&
            !isRecoveredInterruptedTrial(trial),
        ),
      ),
    });

  const present = async (nextCursor: Cursor) => {
    clearTimers();
    updateCursor(nextCursor);
    const direction = directions[nextCursor.directionIndex];
    if (!direction) {
      finish();
      return;
    }
    const practice = !nextCursor.practiceDone;
    const length = practice ? 2 : nextCursor.length;
    const trialId = crypto.randomUUID();
    const itemSeed = deriveSeed(
      seed,
      `${direction}:${practice ? "practice" : length}:${nextCursor.attempt}`,
    );
    const nextSequence = digitSequence(itemSeed, length);
    currentTrialId.current = trialId;
    activeTrial.current = {
      trialId,
      trialIndex: trialsRef.current.length,
      phase: practice ? "practice" : "formal",
      activePhase: "present",
      logicalItemId: `${direction}:${practice ? "practice" : length}:${nextCursor.attempt}`,
      condition: {
        phase: practice ? "practice" : "formal",
        direction,
        length,
        attempt: nextCursor.attempt,
        directionOrder: directions,
      },
      stimulus: { sequence: nextSequence },
    };
    sequenceRef.current = nextSequence;
    setSequence(nextSequence);
    answerRef.current = "";
    setAnswer("");
    pendingRef.current = null;
    setPending(null);
    updatePhase("present");
    if (!(await durableCheckpoint())) return;
    nextSequence.forEach((digit, index) => {
      timerIds.current.push(
        window.setTimeout(() => setVisibleDigit(digit), index * 700),
      );
      timerIds.current.push(
        window.setTimeout(() => setVisibleDigit(null), index * 700 + 520),
      );
    });
    timerIds.current.push(
      window.setTimeout(() => {
        answerStartedAt.current = performance.now();
        updatePhase("answer");
      }, nextSequence.length * 700 + 180),
    );
  };

  const nextCursorAfter = (correct: boolean): Cursor | null => {
    const current = currentCursor.current;
    const direction = directions[current.directionIndex];
    if (!current.practiceDone)
      return {
        ...current,
        practiceDone: true,
        attempt: 0,
        levelResults: [],
        length: startLength(direction),
      };
    const nextLevel = [...current.levelResults, correct];
    if (current.attempt === 0)
      return { ...current, attempt: 1, levelResults: nextLevel };
    const failedLevel = shouldStopMemoryLevel(nextLevel);
    if (failedLevel || current.length >= maximumLength(direction)) {
      const nextDirectionIndex = current.directionIndex + 1;
      const nextDirection = directions[nextDirectionIndex];
      if (!nextDirection) return null;
      return {
        directionIndex: nextDirectionIndex,
        length: startLength(nextDirection),
        attempt: 0,
        levelResults: [],
        practiceDone: false,
      };
    }
    return {
      ...current,
      length: current.length + 1,
      attempt: 0,
      levelResults: [],
    };
  };

  const persistTrial = async (
    trial: TrialRecord,
    nextCursor: Cursor | null,
    feedback: string,
  ) => {
    trialsRef.current = [...trialsRef.current, trial];
    currentTrialId.current = null;
    activeTrial.current = null;
    if (nextCursor) updateCursor(nextCursor);
    setMessage(feedback);
    pendingRef.current = null;
    setPending(null);
    updatePhase("feedback");
    if (!(await durableCheckpoint())) return;
    timerIds.current.push(
      window.setTimeout(() => {
        if (nextCursor) void present(nextCursor);
        else finish();
      }, 650),
    );
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const current = currentCursor.current;
    const direction = directions[current.directionIndex];
    const practice = !current.practiceDone;
    const normalized = answer.replace(/\D/g, "");
    const expected = (
      direction === "forward" ? sequence : [...sequence].reverse()
    ).join("");
    const correct = normalized === expected;
    const answerMs = Math.round(performance.now() - answerStartedAt.current);
    const eventItem = makeEvent(
      sessionId,
      "visual-memory",
      trialsRef.current.length,
      "answer",
      {
        direction,
        length: sequence.length,
        expected,
        answer: normalized,
        correct,
        answerMs,
      },
      { trialId: currentTrialId.current ?? undefined },
    );
    eventsRef.current = [...eventsRef.current, eventItem];
    const trial = {
      ...trialBase({
        id: currentTrialId.current ?? undefined,
        sessionId,
        moduleId: "visual-memory",
        assignment,
        trialIndex: trialsRef.current.length,
        contextBeforeId,
        condition: {
          phase: practice ? "practice" : "formal",
          direction,
          length: sequence.length,
          attempt: current.attempt,
          directionOrder: directions,
        },
        stimulus: { sequence },
        response: { answer: normalized, correct },
        timing: { reactionMs: answerMs },
        valid: true,
      }),
      direction,
      length: sequence.length,
      sequence,
      expected,
      answer: normalized,
      correct,
      answerMs,
      positionCreditPercent: sequencePositionCredit(expected, normalized),
      errorCause: correct ? null : "unclassified",
    };
    const next = nextCursorAfter(correct);
    if (!correct) {
      const pendingTrial = { ...trial, _nextCursor: next };
      pendingRef.current = pendingTrial;
      setPending(pendingTrial);
      if (activeTrial.current)
        activeTrial.current = {
          ...activeTrial.current,
          activePhase: "classify",
          response: { answer: normalized, correct, answerMs },
        };
      setMessage(`正確序列是 ${expected}`);
      updatePhase("classify");
      await durableCheckpoint();
    } else await persistTrial(trial, next, practice ? "練習正確" : "");
  };

  const classify = (errorCause: "looked-wrong" | "input-error" | "memory-order") => {
    if (!pending) return;
    const next = pending._nextCursor as Cursor | null;
    const trial = { ...pending };
    delete trial._nextCursor;
    void persistTrial(
      { ...trial, errorCause },
      next,
      message,
    );
  };

  const start = async () => {
    eventsRef.current = [
      ...eventsRef.current,
      makeEvent(
        sessionId,
        "visual-memory",
        trialsRef.current.length,
        "module_started",
        { resumed: checkpointWasActuallyStarted(checkpoint) },
      ),
    ];
    if (!(await durableCheckpoint())) return;
    await present(currentCursor.current);
  };

  const exit = async () => {
    clearTimers();
    if (
      currentTrialId.current &&
      phaseRef.current !== "intro" &&
      phaseRef.current !== "feedback"
    )
      eventsRef.current = [
        ...eventsRef.current,
        makeEvent(
          sessionId,
          "visual-memory",
          trialsRef.current.length,
          "trial_interrupted",
          {
            logicalItemId: currentTrialId.current,
            activePhase: phaseRef.current,
            reason: "user-exit",
          },
          { trialId: currentTrialId.current },
        ),
      ];
    await onExit(makeCheckpoint("interrupted"));
  };

  const direction = directions[cursor.directionIndex] ?? "forward";
  return (
    <ModuleShell
      moduleId="visual-memory"
      progress={
        phase === "intro"
          ? "說明"
          : `${direction === "forward" ? "順背" : "倒背"}｜${cursor.practiceDone ? `${cursor.length} 位數 第 ${cursor.attempt + 1}/2 題` : "練習"}`
      }
      onExit={exit}
    >
      {phase === "intro" ? (
        <Instruction
          eyebrow="約 6 分鐘"
          title="視覺呈現數字廣度"
          body={`這不是一般視空間記憶測驗：數字可能被轉成內在語音。順背／倒背次序由可重現 seed 平衡；每個方向先練習，每長度兩題，兩題都錯才停止。每題保存位置 partial credit 與自陳錯誤原因。`}
          onStart={start}
        />
      ) : phase === "present" ? (
        <div className="memory-display" aria-live="assertive">
          <span>{visibleDigit ?? "·"}</span>
          <p>請看中央，不要先輸入</p>
        </div>
      ) : phase === "answer" ? (
        <form className="memory-answer" onSubmit={submit}>
          <span className="eyebrow">
            {direction === "forward" ? "依原順序" : "倒過來"}
          </span>
          <h2>輸入剛才的數字</h2>
          <input
            autoFocus
            inputMode="numeric"
            pattern="[0-9]*"
            value={answer}
            onChange={(event) => {
              answerRef.current = event.target.value;
              setAnswer(event.target.value);
            }}
            aria-label="數字答案"
          />
          <button className="primary-button" disabled={!answer} type="submit">
            送出答案
          </button>
        </form>
      ) : phase === "classify" ? (
        <div className="instruction-card">
          <span className="eyebrow">錯誤來源由本人標記</span>
          <h1>{message}</h1>
          <p>這次比較接近哪一種？這不是診斷，只是保留解讀線索。</p>
          <div className="button-row">
            <button className="secondary-button" onClick={() => classify("looked-wrong")}>
              看錯／漏看
            </button>
            <button className="secondary-button" onClick={() => classify("input-error")}>
              知道答案但輸入錯
            </button>
            <button className="secondary-button" onClick={() => classify("memory-order")}>
              記憶或順序錯
            </button>
          </div>
        </div>
      ) : phase === "storage-error" ? (
        <div className="instruction-card">
          <h1>本機保存失敗，已停止下一題。</h1>
          <button className="secondary-button" type="button" onClick={exit}>
            離開
          </button>
        </div>
      ) : (
        <div className="memory-display feedback">
          <span>{message ? "再試一次" : "✓"}</span>
          <p>{message || "已保存"}</p>
        </div>
      )}
    </ModuleShell>
  );
}
