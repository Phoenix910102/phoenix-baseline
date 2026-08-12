import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Instruction, ModuleShell } from "../components/ModuleShell";
import { summarizeChoice, type ChoiceTrial } from "../lib/scoring";
import { makeEvent, shuffled } from "../lib/time";
import type { ModuleResult } from "../types";

type Stimulus = "left" | "right" | "nogo";
type Phase = "intro" | "waiting" | "stimulus" | "feedback";

export function ChoiceInhibition({ sessionId, onComplete, onExit }: { sessionId: string; onComplete: (result: ModuleResult) => void; onExit: () => void }) {
  const sequence = useMemo<Stimulus[]>(() => {
    const practice: Stimulus[] = ["left", "right", "nogo", "left", "right", "left"];
    const formal: Stimulus[] = [
      ...Array<Stimulus>(18).fill("left"),
      ...Array<Stimulus>(18).fill("right"),
      ...Array<Stimulus>(12).fill("nogo"),
    ];
    return [...practice, ...shuffled(formal)];
  }, []);
  const [phase, setPhase] = useState<Phase>("intro");
  const [index, setIndex] = useState(0);
  const [trials, setTrials] = useState<ChoiceTrial[]>([]);
  const [events, setEvents] = useState<ModuleResult["events"]>([]);
  const [message, setMessage] = useState("準備");
  const startedAt = useRef(new Date().toISOString());
  const stimulusAt = useRef(0);
  const timer = useRef<number | null>(null);
  const stimulus = sequence[index];

  const clearTimer = () => { if (timer.current !== null) window.clearTimeout(timer.current); };
  const finish = useCallback((nextTrials: ChoiceTrial[], nextEvents: ModuleResult["events"]) => {
    const formal = nextTrials.slice(6);
    onComplete({ moduleId: "choice-inhibition", startedAt: startedAt.current, completedAt: new Date().toISOString(), trials: formal, events: nextEvents, summary: summarizeChoice(formal) });
  }, [onComplete]);

  const queue = useCallback((nextIndex: number) => {
    clearTimer();
    setPhase("waiting");
    setMessage("先看中央");
    timer.current = window.setTimeout(() => {
      stimulusAt.current = performance.now();
      setPhase("stimulus");
      timer.current = window.setTimeout(() => {
        const currentStimulus = sequence[nextIndex];
        const trial: ChoiceTrial = { id: crypto.randomUUID(), stimulus: currentStimulus, response: null, reactionMs: null, correct: currentStimulus === "nogo", premature: false };
        const omissionEvent = makeEvent(sessionId, "choice-inhibition", nextIndex, currentStimulus === "nogo" ? "correct_inhibition" : "omission", { stimulus: currentStimulus, practice: nextIndex < 6 });
        setTrials((currentTrials) => {
          const nextTrials = [...currentTrials, trial];
          setEvents((currentEvents) => {
            const nextEvents = [...currentEvents, omissionEvent];
            timer.current = window.setTimeout(() => {
              if (nextIndex + 1 >= sequence.length) finish(nextTrials, nextEvents);
              else { setIndex(nextIndex + 1); queue(nextIndex + 1); }
            }, 380);
            return nextEvents;
          });
          setMessage(currentStimulus === "nogo" ? "很好，沒有按" : "漏答");
          setPhase("feedback");
          return nextTrials;
        });
      }, 1000);
    }, 450 + Math.random() * 450);
  }, [finish, sequence, sessionId]);

  useEffect(() => () => clearTimer(), []);

  const respond = useCallback((response: "left" | "right") => {
    if (phase !== "waiting" && phase !== "stimulus") return;
    clearTimer();
    const premature = phase === "waiting";
    const reactionMs = premature ? null : Math.round(performance.now() - stimulusAt.current);
    const correct = !premature && stimulus !== "nogo" && response === stimulus;
    const trial: ChoiceTrial = { id: crypto.randomUUID(), stimulus, response, reactionMs, correct, premature };
    const event = makeEvent(sessionId, "choice-inhibition", index, premature ? "premature_response" : "response", { stimulus, response, reactionMs, correct, practice: index < 6 });
    const nextTrials = [...trials, trial];
    const nextEvents = [...events, event];
    setTrials(nextTrials);
    setEvents(nextEvents);
    setMessage(premature ? "太早" : correct ? "正確" : stimulus === "nogo" ? "這次不該按" : "方向錯了");
    setPhase("feedback");
    timer.current = window.setTimeout(() => {
      if (index + 1 >= sequence.length) finish(nextTrials, nextEvents);
      else { setIndex(index + 1); queue(index + 1); }
    }, 380);
  }, [events, finish, index, phase, queue, sequence.length, sessionId, stimulus, trials]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        respond(event.key === "ArrowLeft" ? "left" : "right");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [respond]);

  return (
    <ModuleShell moduleId="choice-inhibition" progress={phase === "intro" ? "說明" : `${index < 6 ? "練習" : "正式"} ${index < 6 ? index + 1 : index - 5}/${index < 6 ? 6 : 48}`} onExit={onExit}>
      {phase === "intro" ? (
        <Instruction eyebrow="約 6 分鐘" title="箭頭按方向，圓形不按" body="看到左箭頭按 ←，右箭頭按 →；看到圓形時什麼都不要按。前 6 次為練習，正式共 48 次。" onStart={() => queue(0)} />
      ) : (
        <div className="choice-field">
          <div className={`choice-stimulus ${phase}`}>{phase === "stimulus" ? (stimulus === "left" ? "←" : stimulus === "right" ? "→" : "●") : "+"}</div>
          <strong aria-live="polite">{message}</strong>
          <div className="choice-buttons">
            <button type="button" onClick={() => respond("left")}>← 左</button>
            <button type="button" onClick={() => respond("right")}>右 →</button>
          </div>
        </div>
      )}
    </ModuleShell>
  );
}
