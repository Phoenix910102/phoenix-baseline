import { useEffect, useRef, useState } from "react";
import { Instruction, ModuleShell } from "../components/ModuleShell";
import { saveAudio } from "../lib/db";
import { makeEvent } from "../lib/time";
import { microphoneDeniedFlag } from "../lib/quality";
import type { ModuleResult, QualityFlag } from "../types";

const prompts = [
  {
    id: "reading",
    kind: "朗讀",
    title: "讀出這段文字",
    body: "有些能力不是固定的高低，而會隨睡眠、壓力、環境與表達方式改變。可靠的衡鑑，應該把這些條件一起留下來。",
  },
  {
    id: "familiar",
    kind: "熟悉概念",
    title: "解釋一件你很熟悉的事",
    body: "挑一件你很熟悉的技能或知識，用沒有背景的人也能理解的方式說明。",
  },
  {
    id: "unfamiliar",
    kind: "陌生任務",
    title: "處理一個第一次遇到的任務",
    body: "假設你要在陌生城市，用有限預算安排一天的重要行程。請說明你會先確認什麼、怎麼排序。",
  },
  {
    id: "unfair",
    kind: "不合理話語",
    title: "回應一個武斷判斷",
    body: "對方說：「你只要真的想做，就不可能一直卡住。」請說出你真正想回應的內容。",
  },
];

export function SpokenExpression({
  sessionId,
  onComplete,
  onExit,
  onQualityFlag,
}: {
  sessionId: string;
  onComplete: (result: ModuleResult) => void;
  onExit: () => void;
  onQualityFlag: (flag: QualityFlag) => void;
}) {
  const [phase, setPhase] = useState<
    "intro" | "prompt" | "recording" | "rating"
  >("intro");
  const [index, setIndex] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [effort, setEffort] = useState(5);
  const [thoughtGap, setThoughtGap] = useState(5);
  const [trials, setTrials] = useState<Record<string, unknown>[]>([]);
  const [events, setEvents] = useState<ModuleResult["events"]>([]);
  const startedAt = useRef(new Date().toISOString());
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<BlobPart[]>([]);
  const recordStarted = useRef(0);
  const recordDurationMs = useRef(0);
  const firstVoiceMs = useRef<number | null>(null);
  const activeMs = useRef(0);
  const animation = useRef<number | null>(null);
  const interval = useRef<number | null>(null);
  const pendingArtifact = useRef<{
    id: string;
    blob: Blob;
    mimeType: string;
  } | null>(null);
  const voiceTimeline = useRef<{ elapsedMs: number; active: boolean }[]>([]);

  const pushEvent = (type: string, data: Record<string, unknown>) => {
    const next = makeEvent(sessionId, "spoken-expression", index, type, {
      promptId: prompts[index].id,
      ...data,
    });
    setEvents((current) => [...current, next]);
  };

  const stopTracks = () => {
    if (animation.current !== null) cancelAnimationFrame(animation.current);
    if (interval.current !== null) clearInterval(interval.current);
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  };

  useEffect(
    () => () => {
      if (recorder.current?.state === "recording") recorder.current.stop();
      stopTracks();
    },
    [],
  );

  const monitorVoice = (mediaStream: MediaStream) => {
    try {
      const context = new AudioContext();
      const source = context.createMediaStreamSource(mediaStream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const values = new Uint8Array(analyser.fftSize);
      let previous = performance.now();
      let lastTimelineSample = 0;
      const sample = () => {
        analyser.getByteTimeDomainData(values);
        const now = performance.now();
        const rms = Math.sqrt(
          values.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0) /
            values.length,
        );
        const active = rms > 0.035;
        if (active) {
          if (firstVoiceMs.current === null)
            firstVoiceMs.current = Math.round(now - recordStarted.current);
          activeMs.current += now - previous;
        }
        const elapsedMs = Math.round(now - recordStarted.current);
        if (elapsedMs - lastTimelineSample >= 100) {
          voiceTimeline.current.push({ elapsedMs, active });
          lastTimelineSample = elapsedMs;
        }
        previous = now;
        animation.current = requestAnimationFrame(sample);
      };
      sample();
    } catch {
      pushEvent("voice_activity_unavailable", {});
    }
  };

  const startRecording = async () => {
    recordStarted.current = performance.now();
    recordDurationMs.current = 0;
    voiceTimeline.current = [];
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      const mediaRecorder = new MediaRecorder(mediaStream);
      stream.current = mediaStream;
      recorder.current = mediaRecorder;
      chunks.current = [];
      recordStarted.current = performance.now();
      firstVoiceMs.current = null;
      activeMs.current = 0;
      setElapsed(0);
      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size) chunks.current.push(event.data);
      };
      mediaRecorder.onstop = () => {
        const mimeType = mediaRecorder.mimeType || "audio/webm";
        const blob = new Blob(chunks.current, { type: mimeType });
        pendingArtifact.current = { id: crypto.randomUUID(), blob, mimeType };
        stopTracks();
        setPhase("rating");
      };
      mediaRecorder.start(250);
      monitorVoice(mediaStream);
      interval.current = window.setInterval(
        () =>
          setElapsed(
            Math.round((performance.now() - recordStarted.current) / 1000),
          ),
        250,
      );
      pushEvent("recording_start", {});
      setPhase("recording");
    } catch (error) {
      onQualityFlag(microphoneDeniedFlag());
      pushEvent("microphone_denied", {
        message: error instanceof Error ? error.message : "unknown",
      });
      pendingArtifact.current = null;
      setPhase("rating");
    }
  };

  const stopRecording = () => {
    if (recorder.current?.state === "recording") {
      recordDurationMs.current = Math.round(
        performance.now() - recordStarted.current,
      );
      pushEvent("recording_stop", { durationMs: recordDurationMs.current });
      recorder.current.stop();
    }
  };

  const saveRating = async () => {
    const prompt = prompts[index];
    if (pendingArtifact.current) {
      await saveAudio({
        ...pendingArtifact.current,
        sessionId,
        promptId: prompt.id,
        createdAt: new Date().toISOString(),
      });
    }
    const trial = {
      id: crypto.randomUUID(),
      promptId: prompt.id,
      kind: prompt.kind,
      recorded: Boolean(pendingArtifact.current),
      durationMs: recordDurationMs.current,
      firstVoiceMs: firstVoiceMs.current,
      activeVoiceMs: Math.round(activeMs.current),
      voiceActivityTimeline: voiceTimeline.current,
      effort,
      thoughtGap,
    };
    const nextTrials = [...trials, trial];
    const ratingEvent = makeEvent(
      sessionId,
      "spoken-expression",
      index,
      "self_rating",
      { promptId: prompt.id, effort, thoughtGap },
    );
    const nextEvents = [...events, ratingEvent];
    setTrials(nextTrials);
    setEvents(nextEvents);
    pendingArtifact.current = null;
    if (index + 1 < prompts.length) {
      setIndex(index + 1);
      setPhase("prompt");
    } else {
      const recorded = nextTrials.filter((item) => item.recorded);
      const onsets = recorded
        .map((item) => item.firstVoiceMs)
        .filter((value): value is number => typeof value === "number");
      onComplete({
        moduleId: "spoken-expression",
        startedAt: startedAt.current,
        completedAt: new Date().toISOString(),
        trials: nextTrials,
        events: nextEvents,
        summary: {
          promptsCompleted: nextTrials.length,
          recordingsSaved: recorded.length,
          medianSpeechOnsetMs: onsets.length
            ? Math.round(
                onsets.sort((a, b) => a - b)[Math.floor(onsets.length / 2)],
              )
            : 0,
          averageEffort:
            Math.round(
              (nextTrials.reduce((sum, item) => sum + Number(item.effort), 0) /
                nextTrials.length) *
                10,
            ) / 10,
          averageThoughtSpeechGap:
            Math.round(
              (nextTrials.reduce(
                (sum, item) => sum + Number(item.thoughtGap),
                0,
              ) /
                nextTrials.length) *
                10,
            ) / 10,
        },
      });
    }
  };

  const skip = () => {
    pendingArtifact.current = null;
    recordStarted.current = performance.now();
    recordDurationMs.current = 0;
    voiceTimeline.current = [];
    pushEvent("recording_skipped", {});
    setPhase("rating");
  };

  return (
    <ModuleShell
      moduleId="spoken-expression"
      progress={
        phase === "intro" ? "說明" : `口語 ${index + 1}/${prompts.length}`
      }
      onExit={onExit}
    >
      {phase === "intro" ? (
        <Instruction
          eyebrow="約 8 分鐘"
          title="四種說話條件，不只算流暢"
          body="音檔只存在本機；匯出時必須再次勾選才會放進分析包。語音活動時間是粗略估計，不是結巴診斷或完整逐字標註。"
          onStart={() => setPhase("prompt")}
        />
      ) : phase === "prompt" ? (
        <div className="voice-card">
          <span className="eyebrow">{prompts[index].kind}</span>
          <h2>{prompts[index].title}</h2>
          <blockquote>{prompts[index].body}</blockquote>
          <div className="button-row">
            <button
              className="primary-button"
              type="button"
              onClick={startRecording}
            >
              允許麥克風並錄音
            </button>
            <button className="secondary-button" type="button" onClick={skip}>
              不錄音，繼續
            </button>
          </div>
        </div>
      ) : phase === "recording" ? (
        <div className="recording-card">
          <div className="recording-dot" />
          <span className="eyebrow">正在錄音</span>
          <strong>{elapsed} 秒</strong>
          <p>說完後按停止。請保留自然的停頓，不必追求完美。</p>
          <button
            className="primary-button danger"
            type="button"
            onClick={stopRecording}
          >
            停止錄音
          </button>
        </div>
      ) : (
        <div className="rating-card">
          <span className="eyebrow">本人感受比自動猜測更重要</span>
          <h2>剛才說話時，你感覺如何？</h2>
          <label>
            說話費力或卡住：<strong>{effort}/10</strong>
            <input
              type="range"
              min="0"
              max="10"
              value={effort}
              onChange={(event) => setEffort(Number(event.target.value))}
            />
          </label>
          <label>
            腦中有答案但說不出來：<strong>{thoughtGap}/10</strong>
            <input
              type="range"
              min="0"
              max="10"
              value={thoughtGap}
              onChange={(event) => setThoughtGap(Number(event.target.value))}
            />
          </label>
          <button className="primary-button" type="button" onClick={saveRating}>
            {index + 1 < prompts.length ? "保存並下一題" : "完成口語組"}
          </button>
        </div>
      )}
    </ModuleShell>
  );
}
