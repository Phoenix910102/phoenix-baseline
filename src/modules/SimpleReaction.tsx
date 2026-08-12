import { useCallback, useEffect, useRef, useState } from "react";
import { Instruction, ModuleShell } from "../components/ModuleShell";
import { summarizeReaction, type ReactionTrial } from "../lib/scoring";
import { makeEvent } from "../lib/time";
import type { ModuleResult } from "../types";

type Phase = "intro" | "waiting" | "ready" | "feedback";

export function SimpleReaction({ sessionId, onComplete, onExit }: { sessionId: string; onComplete: (result: ModuleResult) => void; onExit: () => void }) {
  const [phase, setPhase] = useState<Phase>("intro");
  const [index, setIndex] = useState(0);
  const [trials, setTrials] = useState<ReactionTrial[]>([]);
  const [events, setEvents] = useState<ModuleResult["events"]>([]);
  const [message, setMessage] = useState("看到圓點就按下");
  const startedAt = useRef(new Date().toISOString());
  const stimulusAt = useRef(0);
  const timer = useRef<number | null>(null);
  const total = 27;
  const practice = index < 3;

  const clearTimer = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };

  const finish = useCallback((nextTrials: ReactionTrial[], nextEvents = events) => {
    const formal = nextTrials.slice(3);
    onComplete({
      moduleId: "simple-reaction",
      startedAt: startedAt.current,
      completedAt: new Date().toISOString(),
      trials: formal,
      events: nextEvents,
      summary: summarizeReaction(formal),
    });
  }, [events, onComplete]);

  const queueTrial = useCallback((trialIndex: number) => {
    clearTimer();
    setPhase("waiting");
    setMessage(trialIndex < 3 ? "練習：先等圓點" : "先等一下…");
    const delay = 800 + Math.random() * 1000;
    timer.current = window.setTimeout(() => {
      stimulusAt.current = performance.now();
      setPhase("ready");
      setMessage("現在！");
      timer.current = window.setTimeout(() => {
        const trial = { id: crypto.randomUUID(), reactionMs: null, premature: false, missed: true };
        const missedEvent = makeEvent(sessionId, "simple-reaction", trialIndex, "missed_response", { practice: trialIndex < 3 });
        setTrials((current) => {
          const next = [...current, trial];
          setEvents((currentEvents) => {
            const nextEvents = [...currentEvents, missedEvent];
            timer.current = window.setTimeout(() => trialIndex + 1 >= total ? finish(next, nextEvents) : (setIndex(trialIndex + 1), queueTrial(trialIndex + 1)), 500);
            return nextEvents;
          });
          setMessage("沒有偵測到反應");
          setPhase("feedback");
          return next;
        });
      }, 1500);
    }, delay);
  }, [finish, sessionId]);

  useEffect(() => () => clearTimer(), []);

  const respond = () => {
    if (phase !== "waiting" && phase !== "ready") return;
    clearTimer();
    const premature = phase === "waiting";
    const reactionMs = premature ? null : Math.round(performance.now() - stimulusAt.current);
    const trial: ReactionTrial = { id: crypto.randomUUID(), reactionMs, premature, missed: false };
    const event = makeEvent(sessionId, "simple-reaction", index, premature ? "premature_response" : "response", { reactionMs, practice });
    const nextTrials = [...trials, trial];
    const nextEvents = [...events, event];
    setTrials(nextTrials);
    setEvents(nextEvents);
    setMessage(premature ? "太早了，等圓點出現" : `${reactionMs} ms`);
    setPhase("feedback");
    timer.current = window.setTimeout(() => {
      if (index + 1 >= total) finish(nextTrials, nextEvents);
      else {
        setIndex(index + 1);
        queueTrial(index + 1);
      }
    }, 450);
  };

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.code === "Space" && phase !== "intro") {
        event.preventDefault();
        respond();
      }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  return (
    <ModuleShell moduleId="simple-reaction" progress={phase === "intro" ? "說明" : `${practice ? "練習" : "正式"} ${practice ? index + 1 : index - 2}/${practice ? 3 : 24}`} onExit={onExit}>
      {phase === "intro" ? (
        <Instruction eyebrow="約 4 分鐘" title="只等一個圓點" body="中央圓點出現後，立刻按空白鍵或點擊測驗區。等待時不要預按。前 3 次是練習，之後有 24 次正式試次。" onStart={() => queueTrial(0)} />
      ) : (
        <button className={`reaction-field ${phase}`} type="button" onPointerDown={respond} aria-label="反應測驗區">
          <span className="fixation">{phase === "ready" ? "●" : "+"}</span>
          <strong>{message}</strong>
        </button>
      )}
    </ModuleShell>
  );
}
