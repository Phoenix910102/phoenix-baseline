import { useEffect, useRef, useState } from "react";
import { Instruction, ModuleShell } from "../components/ModuleShell";
import { shouldStopMemoryLevel, summarizeMemory, type MemoryTrial } from "../lib/scoring";
import { makeEvent } from "../lib/time";
import type { ModuleResult } from "../types";

type Direction = "forward" | "backward";
type Phase = "intro" | "present" | "answer" | "feedback";

const digitsFor = (length: number) => Array.from({ length }, () => Math.floor(Math.random() * 9) + 1);

export function VisualMemory({ sessionId, onComplete, onExit }: { sessionId: string; onComplete: (result: ModuleResult) => void; onExit: () => void }) {
  const [phase, setPhase] = useState<Phase>("intro");
  const [direction, setDirection] = useState<Direction>("forward");
  const [length, setLength] = useState(3);
  const [attempt, setAttempt] = useState(0);
  const [sequence, setSequence] = useState<number[]>([]);
  const [visibleDigit, setVisibleDigit] = useState<number | null>(null);
  const [answer, setAnswer] = useState("");
  const [levelResults, setLevelResults] = useState<boolean[]>([]);
  const [trials, setTrials] = useState<MemoryTrial[]>([]);
  const [events, setEvents] = useState<ModuleResult["events"]>([]);
  const [message, setMessage] = useState("");
  const startedAt = useRef(new Date().toISOString());
  const answerStartedAt = useRef(0);
  const timerIds = useRef<number[]>([]);

  const clearTimers = () => { timerIds.current.forEach(window.clearTimeout); timerIds.current = []; };
  useEffect(() => () => clearTimers(), []);

  const present = (nextLength = length) => {
    clearTimers();
    const next = digitsFor(nextLength);
    setSequence(next);
    setAnswer("");
    setPhase("present");
    next.forEach((digit, index) => {
      timerIds.current.push(window.setTimeout(() => setVisibleDigit(digit), index * 700));
      timerIds.current.push(window.setTimeout(() => setVisibleDigit(null), index * 700 + 520));
    });
    timerIds.current.push(window.setTimeout(() => {
      answerStartedAt.current = performance.now();
      setPhase("answer");
    }, next.length * 700 + 180));
  };

  const finish = (nextTrials: MemoryTrial[], nextEvents: ModuleResult["events"]) => {
    onComplete({ moduleId: "visual-memory", startedAt: startedAt.current, completedAt: new Date().toISOString(), trials: nextTrials, events: nextEvents, summary: summarizeMemory(nextTrials) });
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const normalized = answer.replace(/\D/g, "");
    const expected = (direction === "forward" ? sequence : [...sequence].reverse()).join("");
    const correct = normalized === expected;
    const trial: MemoryTrial & { sequence: number[]; answer: string; answerMs: number } = {
      id: crypto.randomUUID(), direction, length, correct, sequence, answer: normalized, answerMs: Math.round(performance.now() - answerStartedAt.current),
    };
    const nextTrials = [...trials, trial];
    const nextLevel = [...levelResults, correct];
    const eventItem = makeEvent(sessionId, "visual-memory", nextTrials.length - 1, "answer", { direction, length, expected, answer: normalized, correct, answerMs: trial.answerMs });
    const nextEvents = [...events, eventItem];
    setTrials(nextTrials); setEvents(nextEvents); setLevelResults(nextLevel);
    setMessage(correct ? "正確" : `正確序列是 ${expected}`);
    setPhase("feedback");
    timerIds.current.push(window.setTimeout(() => {
      if (attempt === 0) { setAttempt(1); present(length); return; }
      const failedLevel = shouldStopMemoryLevel(nextLevel);
      if (failedLevel || length >= (direction === "forward" ? 9 : 8)) {
        if (direction === "forward") {
          setDirection("backward"); setLength(2); setAttempt(0); setLevelResults([]); present(2);
        } else finish(nextTrials, nextEvents);
      } else {
        const nextLength = length + 1;
        setLength(nextLength); setAttempt(0); setLevelResults([]); present(nextLength);
      }
    }, 800));
  };

  return (
    <ModuleShell moduleId="visual-memory" progress={phase === "intro" ? "說明" : `${direction === "forward" ? "順背" : "倒背"}｜${length} 位數｜第 ${attempt + 1}/2 題`} onExit={onExit}>
      {phase === "intro" ? (
        <Instruction eyebrow="約 5 分鐘" title="記住每一串數字" body="數字會逐一出現。順背時照原順序輸入；倒背時反過來輸入。每個長度有兩題，兩題都錯才停止該方向。" onStart={() => present(3)} />
      ) : phase === "present" ? (
        <div className="memory-display" aria-live="assertive"><span>{visibleDigit ?? "·"}</span><p>請看中央，不要先輸入</p></div>
      ) : phase === "answer" ? (
        <form className="memory-answer" onSubmit={submit}>
          <span className="eyebrow">{direction === "forward" ? "依原順序" : "倒過來"}</span>
          <h2>輸入剛才的數字</h2>
          <input autoFocus inputMode="numeric" pattern="[0-9]*" value={answer} onChange={(event) => setAnswer(event.target.value)} aria-label="數字答案" />
          <button className="primary-button" disabled={!answer} type="submit">送出答案</button>
        </form>
      ) : (
        <div className="memory-display feedback"><span>{message.startsWith("正確序列") ? "再試一次" : "✓"}</span><p>{message}</p></div>
      )}
    </ModuleShell>
  );
}
