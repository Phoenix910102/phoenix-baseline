import { useRef, useState } from "react";
import { Instruction, ModuleShell } from "../components/ModuleShell";
import { makeEvent } from "../lib/time";
import type { ModuleResult } from "../types";

const prompts = [
  {
    id: "self-process",
    title: "描述一次卡住又重新開始的經驗",
    body: "請寫下當時發生什麼、你腦中如何整理，以及最後怎麼往下走。內容不必完美，重點是自然形成文字。",
  },
  {
    id: "unfair-interviewer",
    title: "回應一位不合理的面試官",
    body: "面試官說：「你剛才停頓那麼久，代表你根本沒有準備吧？」請用你真正想表達的方式回應。",
  },
];

export function TypingFormation({
  sessionId,
  onComplete,
  onExit,
}: {
  sessionId: string;
  onComplete: (result: ModuleResult) => void;
  onExit: () => void;
}) {
  const [phase, setPhase] = useState<"intro" | "write">("intro");
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [trials, setTrials] = useState<Record<string, unknown>[]>([]);
  const [events, setEvents] = useState<ModuleResult["events"]>([]);
  const [composing, setComposing] = useState(false);
  const startedAt = useRef(new Date().toISOString());
  const promptStarted = useRef(0);
  const firstKeyAt = useRef<number | null>(null);
  const previousKeyAt = useRef<number | null>(null);
  const keyCount = useRef(0);
  const deletionCount = useRef(0);
  const pasteCount = useRef(0);
  const blurCount = useRef(0);
  const pauses = useRef<number[]>([]);

  const startPrompt = (promptIndex: number) => {
    setIndex(promptIndex);
    setAnswer("");
    setPhase("write");
    promptStarted.current = performance.now();
    firstKeyAt.current = null;
    previousKeyAt.current = null;
    keyCount.current = 0;
    deletionCount.current = 0;
    pasteCount.current = 0;
    blurCount.current = 0;
    pauses.current = [];
  };

  const log = (type: string, data: Record<string, unknown>) => {
    const item = makeEvent(sessionId, "typing-formation", index, type, {
      promptId: prompts[index].id,
      ...data,
    });
    setEvents((current) => [...current, item]);
  };

  const keydown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const now = performance.now();
    if (firstKeyAt.current === null) firstKeyAt.current = now;
    if (previousKeyAt.current !== null) {
      const gap = Math.round(now - previousKeyAt.current);
      if (gap >= 1000) pauses.current.push(gap);
    }
    previousKeyAt.current = now;
    keyCount.current += 1;
    if (event.key === "Backspace" || event.key === "Delete")
      deletionCount.current += 1;
    log("keystroke", {
      key: event.key,
      code: event.code,
      repeat: event.repeat,
      composing,
      cursorStart: event.currentTarget.selectionStart,
      cursorEnd: event.currentTarget.selectionEnd,
      elapsedMs: Math.round(now - promptStarted.current),
    });
  };

  const finishPrompt = () => {
    const now = performance.now();
    const trial = {
      id: crypto.randomUUID(),
      promptId: prompts[index].id,
      answer,
      durationMs: Math.round(now - promptStarted.current),
      firstKeyDelayMs:
        firstKeyAt.current === null
          ? null
          : Math.round(firstKeyAt.current - promptStarted.current),
      keyCount: keyCount.current,
      deletionCount: deletionCount.current,
      pasteCount: pasteCount.current,
      blurCount: blurCount.current,
      pauseCount: pauses.current.length,
      longestPauseMs: pauses.current.length ? Math.max(...pauses.current) : 0,
    };
    const nextTrials = [...trials, trial];
    const completionEvent = makeEvent(
      sessionId,
      "typing-formation",
      index,
      "answer_complete",
      { ...trial, answerLength: answer.length, answer: undefined },
    );
    const nextEvents = [...events, completionEvent];
    setTrials(nextTrials);
    setEvents(nextEvents);
    if (index + 1 < prompts.length) startPrompt(index + 1);
    else {
      const firstDelays = nextTrials
        .map((item) => item.firstKeyDelayMs)
        .filter((value): value is number => typeof value === "number");
      onComplete({
        moduleId: "typing-formation",
        startedAt: startedAt.current,
        completedAt: new Date().toISOString(),
        trials: nextTrials,
        events: nextEvents,
        summary: {
          promptsCompleted: nextTrials.length,
          medianFirstKeyDelayMs: firstDelays.length
            ? Math.round(
                firstDelays.sort((a, b) => a - b)[
                  Math.floor(firstDelays.length / 2)
                ],
              )
            : 0,
          deletions: nextTrials.reduce(
            (sum, item) => sum + Number(item.deletionCount),
            0,
          ),
          pastes: nextTrials.reduce(
            (sum, item) => sum + Number(item.pasteCount),
            0,
          ),
          longPauses: nextTrials.reduce(
            (sum, item) => sum + Number(item.pauseCount),
            0,
          ),
          focusLosses: nextTrials.reduce(
            (sum, item) => sum + Number(item.blurCount),
            0,
          ),
        },
      });
    }
  };

  return (
    <ModuleShell
      moduleId="typing-formation"
      progress={
        phase === "intro" ? "說明" : `文字 ${index + 1}/${prompts.length}`
      }
      onExit={onExit}
    >
      {phase === "intro" ? (
        <Instruction
          eyebrow="約 7 分鐘"
          title="讓文字照真實速度形成"
          body="這組會記錄指定文字框內的首字延遲、停頓、刪改、貼上與失焦；不會監看其他程式。完整鍵擊只有在匯出時再次勾選才會離開本機。"
          onStart={() => startPrompt(0)}
        />
      ) : (
        <div className="writing-card">
          <span className="eyebrow">題目 {index + 1}</span>
          <h2>{prompts[index].title}</h2>
          <p>{prompts[index].body}</p>
          <textarea
            autoFocus
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
            onKeyDown={keydown}
            onCompositionStart={() => {
              setComposing(true);
              log("composition_start", {});
            }}
            onCompositionEnd={() => {
              setComposing(false);
              log("composition_end", {});
            }}
            onPaste={(event) => {
              pasteCount.current += 1;
              log("paste", {
                length: event.clipboardData.getData("text").length,
              });
            }}
            onFocus={() => log("focus", {})}
            onBlur={() => {
              blurCount.current += 1;
              log("blur", {});
            }}
            placeholder="從你最想說的那一句開始…"
            aria-label="文字回答"
          />
          <div className="writing-footer">
            <span>{answer.length} 字元｜資料只存在這台裝置</span>
            <button
              className="primary-button"
              disabled={answer.trim().length < 10}
              type="button"
              onClick={finishPrompt}
            >
              {index + 1 < prompts.length ? "下一題" : "完成文字組"}
            </button>
          </div>
        </div>
      )}
    </ModuleShell>
  );
}
