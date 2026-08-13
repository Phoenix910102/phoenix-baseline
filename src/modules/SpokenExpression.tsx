import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Instruction, ModuleShell } from "../components/ModuleShell";
import {
  SPEECH_CALIBRATION_MS,
  adaptiveVadCalibration,
  codecFromMimeType,
  createAudioMonitor,
  extensionFromAudioMimeType,
  isVoiceActivityCandidate,
  type AdaptiveVadCalibration,
  type AudioMonitor,
} from "../lib/audio";
import { microphoneDeniedFlag, storageFailureFlag } from "../lib/quality";
import { summarizeSpeech } from "../lib/scoring";
import { makeEvent } from "../lib/time";
import type {
  AudioArtifact,
  AudioArtifactMetadata,
  ModuleCheckpoint,
  TrialEvent,
  TrialEventDataMap,
  TrialEventType,
  TrialRecord,
} from "../types";
import {
  checkpointOf,
  trialBase,
  uniqueContextIds,
  type ModuleExecutionProps,
} from "./shared";

const DEFAULT_PROMPTS = [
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
] as const;

type Prompt = (typeof DEFAULT_PROMPTS)[number];
type ArtifactStatus = AudioArtifactMetadata["status"];
type Phase =
  | "intro"
  | "ready"
  | "requesting"
  | "calibrating"
  | "recording"
  | "unrecorded"
  | "rating"
  | "storage-error";

type VadSample = {
  elapsedMs: number;
  rms: number;
  thresholdRms: number;
  active: boolean;
  clippingRatio: number;
};

type ActiveAttempt = {
  trialId: string;
  artifactId: string;
  promptIndex: number;
  prompt: Prompt;
  attemptStartedAt: string;
  attemptStartedMs: number;
  recordingStartedMs: number | null;
  promptRevealedMs: number | null;
  unrecordedStatus: "skipped" | "denied" | "unsupported" | null;
};

type PersistedAttemptState = {
  trialId: string;
  artifactId: string;
  promptIndex: number;
  promptId: string;
  attemptStartedAt: string;
  phase: Phase;
  recordingStarted: boolean;
  promptRevealed: boolean;
  unfinishedAudioDurable: false;
};

type PendingCapture = {
  metadata: AudioArtifactMetadata;
  blob: Blob | null;
  responseDurationMs: number;
  speechOnsetMs: number | null;
  activeVoiceMs: number;
  voiceActivityTimeline: VadSample[];
};

const numberSetting = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const booleanSetting = (value: unknown) =>
  typeof value === "boolean" ? value : null;

const persistedAttemptFrom = (
  value: unknown,
): Partial<PersistedAttemptState> | null =>
  value && typeof value === "object"
    ? (value as Partial<PersistedAttemptState>)
    : null;

export function SpokenExpression(props: ModuleExecutionProps) {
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
  const prompts = useMemo(() => {
    const byId = new Map<string, Prompt>(
      DEFAULT_PROMPTS.map((prompt) => [prompt.id, prompt]),
    );
    const ordered = assignment.conditionOrder
      .map((id) => byId.get(id))
      .filter((prompt): prompt is Prompt => Boolean(prompt));
    return ordered.length === DEFAULT_PROMPTS.length &&
      new Set(ordered.map((prompt) => prompt.id)).size === DEFAULT_PROMPTS.length
      ? ordered
      : [...DEFAULT_PROMPTS];
  }, [assignment.conditionOrder]);
  const restoredIndex = Number(
    checkpoint?.state.promptIndex ?? checkpoint?.nextTrialIndex ?? 0,
  );
  const initialIndex = Math.min(
    Math.max(0, restoredIndex),
    prompts.length - 1,
  );
  const [phase, setPhase] = useState<Phase>("intro");
  const [index, setIndex] = useState(initialIndex);
  const [elapsed, setElapsed] = useState(0);
  const [effort, setEffort] = useState<number | null>(null);
  const [thoughtGap, setThoughtGap] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const indexRef = useRef(restoredIndex);
  const phaseRef = useRef<Phase>("intro");
  const trialsRef = useRef<TrialRecord[]>(checkpoint?.trials ?? []);
  const eventsRef = useRef<TrialEvent[]>(checkpoint?.events ?? []);
  const artifactsRef = useRef<AudioArtifactMetadata[]>(
    checkpoint?.artifacts ?? [],
  );
  const startedAt = useRef(checkpoint?.startedAt ?? new Date().toISOString());
  const contextBeforeIds = uniqueContextIds(checkpoint, contextBeforeId);
  const activeAttempt = useRef<ActiveAttempt | null>(null);
  const pendingCapture = useRef<PendingCapture | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const monitor = useRef<AudioMonitor | null>(null);
  const chunks = useRef<BlobPart[]>([]);
  const animation = useRef<number | null>(null);
  const calibrationTimer = useRef<number | null>(null);
  const elapsedInterval = useRef<number | null>(null);
  const stopResolver = useRef<(() => void) | null>(null);
  const stopPromise = useRef<Promise<void> | null>(null);
  const stopReason = useRef<"recorded" | "interrupted" | "recording-error">(
    "recorded",
  );
  const calibrationSamples = useRef<number[]>([]);
  const calibration = useRef<AdaptiveVadCalibration | null>(null);
  const firstVoiceMs = useRef<number | null>(null);
  const activeVoiceMs = useRef(0);
  const voiceTimeline = useRef<VadSample[]>([]);
  const lastAnalysisMs = useRef(0);
  const lastTimelineMs = useRef(0);
  const peakRms = useRef(0);
  const clippingTotal = useRef(0);
  const clippingSamples = useRef(0);
  const disposed = useRef(false);
  const startInFlight = useRef(false);
  const pageHideStarted = useRef(false);
  const interruptionPromise = useRef<Promise<{
    audioArtifacts: AudioArtifact[];
    trialId?: string;
  }> | null>(null);
  const bestEffortPageHide = useRef<() => void>(() => undefined);
  const priorExecution = useRef(
    Boolean(
      checkpoint &&
        (checkpoint.status === "interrupted" ||
          checkpoint.activeTrialId ||
          checkpoint.nextTrialIndex > 0 ||
          checkpoint.trials.length > 0 ||
          checkpoint.events.some((event) => event.type === "module_started")),
    ),
  );

  const setActivePhase = (next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  };

  const appendEvent = <K extends TrialEventType>(
    type: K,
    data: TrialEventDataMap[K],
    options: { trialId?: string } = {},
  ) => {
    eventsRef.current = [
      ...eventsRef.current,
      makeEvent(
        sessionId,
        "spoken-expression",
        Math.max(0, indexRef.current),
        type,
        data,
        { trialId: options.trialId ?? activeAttempt.current?.trialId },
      ),
    ];
  };

  const clearRuntimeTimers = useCallback(() => {
    if (animation.current !== null) cancelAnimationFrame(animation.current);
    if (calibrationTimer.current !== null)
      window.clearTimeout(calibrationTimer.current);
    if (elapsedInterval.current !== null)
      window.clearInterval(elapsedInterval.current);
    animation.current = null;
    calibrationTimer.current = null;
    elapsedInterval.current = null;
  }, []);

  const closeMediaResources = useCallback(async () => {
    clearRuntimeTimers();
    const currentMonitor = monitor.current;
    monitor.current = null;
    if (currentMonitor) {
      try {
        await currentMonitor.close();
      } catch {
        // The stream still must be stopped if the browser rejects close().
      }
    }
    stream.current?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    stream.current = null;
  }, [clearRuntimeTimers]);

  const resetMeasurementRefs = () => {
    chunks.current = [];
    calibrationSamples.current = [];
    calibration.current = null;
    firstVoiceMs.current = null;
    activeVoiceMs.current = 0;
    voiceTimeline.current = [];
    peakRms.current = 0;
    clippingTotal.current = 0;
    clippingSamples.current = 0;
    lastAnalysisMs.current = performance.now();
    lastTimelineMs.current = 0;
    setElapsed(0);
  };

  const settingsFor = (mediaStream: MediaStream | null) => {
    const track = mediaStream?.getAudioTracks()[0];
    const settings = track?.getSettings?.() ?? {};
    return {
      deviceId:
        typeof settings.deviceId === "string" ? settings.deviceId : null,
      microphoneLabel: track?.label || null,
      sampleRate: numberSetting(settings.sampleRate),
      channelCount: numberSetting(settings.channelCount),
      echoCancellation: booleanSetting(settings.echoCancellation),
      noiseSuppression: booleanSetting(settings.noiseSuppression),
      autoGainControl: booleanSetting(settings.autoGainControl),
    };
  };

  const metadataFor = (
    attempt: ActiveAttempt,
    status: ArtifactStatus,
    options: {
      mimeType?: string | null;
      durationMs?: number | null;
      mediaStream?: MediaStream | null;
    } = {},
  ): AudioArtifactMetadata => {
    const mimeType = options.mimeType ?? null;
    const device = settingsFor(options.mediaStream ?? stream.current);
    const currentCalibration = calibration.current;
    return {
      id: attempt.artifactId,
      sessionId,
      moduleId: "spoken-expression",
      trialId: attempt.trialId,
      promptId: attempt.prompt.id,
      status,
      mimeType,
      createdAt: new Date().toISOString(),
      fileName:
        mimeType && (status === "recorded" || status === "interrupted")
          ? `${attempt.artifactId}.${extensionFromAudioMimeType(mimeType)}`
          : null,
      ...device,
      codec: codecFromMimeType(mimeType),
      noiseFloorRms: currentCalibration?.noiseFloorRms ?? null,
      vadThresholdRms: currentCalibration?.thresholdRms ?? null,
      clippingRatio: clippingSamples.current
        ? Number((clippingTotal.current / clippingSamples.current).toFixed(6))
        : null,
      peakRms: clippingSamples.current
        ? Number(peakRms.current.toFixed(6))
        : null,
      calibrationSampleCount: currentCalibration?.sampleCount ?? 0,
      durationMs: options.durationMs ?? null,
    };
  };

  const upsertArtifact = (metadata: AudioArtifactMetadata) => {
    artifactsRef.current = [
      ...artifactsRef.current.filter((item) => item.id !== metadata.id),
      metadata,
    ];
  };

  const makeCheckpoint = (
    status: ModuleCheckpoint["status"] = "in-progress",
  ) => {
    const attempt = activeAttempt.current;
    const pendingAttempt: PersistedAttemptState | null = attempt
      ? {
          trialId: attempt.trialId,
          artifactId: attempt.artifactId,
          promptIndex: attempt.promptIndex,
          promptId: attempt.prompt.id,
          attemptStartedAt: attempt.attemptStartedAt,
          phase: phaseRef.current,
          recordingStarted: attempt.recordingStartedMs !== null,
          promptRevealed: attempt.promptRevealedMs !== null,
          // MediaRecorder chunks are memory-only until the rated trial bundle is saved.
          unfinishedAudioDurable: false,
        }
      : null;
    return checkpointOf({
      moduleId: "spoken-expression",
      runId,
      status,
      startedAt: startedAt.current,
      nextTrialIndex: Math.max(0, indexRef.current),
      activeTrialId: activeAttempt.current?.trialId,
      contextBeforeIds,
      trials: trialsRef.current,
      events: eventsRef.current,
      artifacts: artifactsRef.current,
      state: {
        promptIndex: Math.max(0, indexRef.current),
        promptCount: prompts.length,
        resumePhase: "ready",
        pendingAttempt,
      },
    });
  };

  const markAudioStorageError = (artifactIds: Set<string>) => {
    artifactsRef.current = artifactsRef.current.map((artifact) =>
      artifactIds.has(artifact.id)
        ? { ...artifact, status: "storage-error", fileName: null }
        : artifact,
    );
    trialsRef.current = trialsRef.current.map((trial) => {
      if (
        typeof trial.audioArtifactId !== "string" ||
        !artifactIds.has(trial.audioArtifactId)
      )
        return trial;
      const metadata = artifactsRef.current.find(
        (artifact) => artifact.id === trial.audioArtifactId,
      );
      return {
        ...trial,
        artifactStatus: "storage-error",
        recorded: false,
        audioMetadata: metadata ?? trial.audioMetadata,
        quality: Array.from(
          new Set([...trial.quality, "audio-storage-error"]),
        ),
        response: {
          ...trial.response,
          artifactStatus: "storage-error",
        },
      };
    });
  };

  const durableCheckpoint = async (
    audioArtifacts: AudioArtifact[] = [],
    trialId?: string,
    status: ModuleCheckpoint["status"] = "in-progress",
  ) => {
    appendEvent("checkpoint", { nextTrialIndex: indexRef.current });
    try {
      await onCheckpoint(makeCheckpoint(status), audioArtifacts);
      return true;
    } catch {
      if (audioArtifacts.length) {
        const failedIds = new Set(audioArtifacts.map((artifact) => artifact.id));
        markAudioStorageError(failedIds);
        onQualityFlag(storageFailureFlag("spoken-expression", trialId));
        try {
          await onCheckpoint(makeCheckpoint(status), []);
        } catch {
          // The no-audio fallback also failed; the UI remains fail-closed.
        }
      } else {
        onQualityFlag(storageFailureFlag("spoken-expression", trialId));
      }
      setActivePhase("storage-error");
      return false;
    }
  };

  const startAnalysisLoop = () => {
    const sample = () => {
      const currentMonitor = monitor.current;
      if (!currentMonitor || disposed.current) return;
      try {
        const measurement = currentMonitor.read();
        const now = performance.now();
        peakRms.current = Math.max(peakRms.current, measurement.rms);
        clippingTotal.current += measurement.clippingRatio;
        clippingSamples.current += 1;
        const revealAt = activeAttempt.current?.promptRevealedMs;
        if (revealAt === null || revealAt === undefined) {
          calibrationSamples.current.push(measurement.rms);
        } else if (calibration.current) {
          const active = isVoiceActivityCandidate(
            measurement.rms,
            calibration.current,
          );
          const elapsedMs = Math.max(0, Math.round(now - revealAt));
          const intervalMs = Math.min(
            100,
            Math.max(0, now - lastAnalysisMs.current),
          );
          if (active) {
            if (firstVoiceMs.current === null) firstVoiceMs.current = elapsedMs;
            activeVoiceMs.current += intervalMs;
          }
          if (elapsedMs - lastTimelineMs.current >= 100) {
            voiceTimeline.current.push({
              elapsedMs,
              rms: Number(measurement.rms.toFixed(6)),
              thresholdRms: calibration.current.thresholdRms,
              active,
              clippingRatio: Number(measurement.clippingRatio.toFixed(6)),
            });
            lastTimelineMs.current = elapsedMs;
          }
        }
        lastAnalysisMs.current = now;
        animation.current = requestAnimationFrame(sample);
      } catch {
        appendEvent("voice_activity_unavailable", {});
        animation.current = null;
      }
    };
    animation.current = requestAnimationFrame(sample);
  };

  const revealRecordedPrompt = () => {
    const attempt = activeAttempt.current;
    if (!attempt || disposed.current) return;
    calibration.current = adaptiveVadCalibration(calibrationSamples.current);
    appendEvent("noise_calibration", {
      noiseFloorRms: calibration.current.noiseFloorRms,
      thresholdRms: calibration.current.thresholdRms,
    });
    attempt.promptRevealedMs = performance.now();
    lastAnalysisMs.current = attempt.promptRevealedMs;
    appendEvent("prompt_revealed", { promptId: attempt.prompt.id });
    setElapsed(0);
    elapsedInterval.current = window.setInterval(() => {
      const revealAt = activeAttempt.current?.promptRevealedMs;
      if (revealAt !== null && revealAt !== undefined)
        setElapsed(Math.round((performance.now() - revealAt) / 1000));
    }, 250);
    setActivePhase("recording");
  };

  const finalizeStoppedRecording = async (
    mediaRecorder: MediaRecorder,
    attempt: ActiveAttempt,
  ) => {
    const now = performance.now();
    const fullDurationMs = Math.max(
      0,
      Math.round(now - (attempt.recordingStartedMs ?? attempt.attemptStartedMs)),
    );
    const responseDurationMs = Math.max(
      0,
      Math.round(now - (attempt.promptRevealedMs ?? now)),
    );
    const blob = new Blob(chunks.current, {
      type: mediaRecorder.mimeType || "audio/webm",
    });
    const intendedStatus = stopReason.current;
    const status: ArtifactStatus =
      intendedStatus === "recorded" && blob.size > 0
        ? "recorded"
        : intendedStatus === "recording-error" || blob.size === 0
          ? "recording-error"
          : "interrupted";
    const metadata = metadataFor(attempt, status, {
      mimeType: blob.type || mediaRecorder.mimeType || "audio/webm",
      durationMs: fullDurationMs,
      mediaStream: stream.current,
    });
    pendingCapture.current = {
      metadata,
      blob: blob.size ? blob : null,
      responseDurationMs,
      speechOnsetMs: firstVoiceMs.current,
      activeVoiceMs: Math.round(activeVoiceMs.current),
      voiceActivityTimeline: [...voiceTimeline.current],
    };
    recorder.current = null;
    await closeMediaResources();
    stopResolver.current?.();
    stopResolver.current = null;
    if (!disposed.current && intendedStatus === "recorded") {
      setActivePhase("rating");
    } else if (!disposed.current && intendedStatus === "recording-error") {
      if (attempt.promptRevealedMs === null) {
        attempt.promptRevealedMs = performance.now();
        appendEvent("prompt_revealed", { promptId: attempt.prompt.id });
      }
      setActivePhase("unrecorded");
    }
  };

  const stopRecorder = async (
    reason: "recorded" | "interrupted" | "recording-error",
  ) => {
    if (stopPromise.current) {
      await stopPromise.current;
      return;
    }
    stopReason.current = reason;
    const current = recorder.current;
    if (current?.state === "recording") {
      const pendingStop = new Promise<void>((resolve) => {
        stopResolver.current = resolve;
        try {
          current.stop();
        } catch {
          stopResolver.current = null;
          resolve();
        }
      });
      stopPromise.current = pendingStop;
      await pendingStop;
      stopPromise.current = null;
    } else {
      await closeMediaResources();
    }
  };

  const beginAttempt = async () => {
    if (activeAttempt.current) return null;
    const promptIndex = indexRef.current;
    const prompt = prompts[promptIndex];
    const attempt: ActiveAttempt = {
      trialId: crypto.randomUUID(),
      artifactId: crypto.randomUUID(),
      promptIndex,
      prompt,
      attemptStartedAt: new Date().toISOString(),
      attemptStartedMs: performance.now(),
      recordingStartedMs: null,
      promptRevealedMs: null,
      unrecordedStatus: null,
    };
    activeAttempt.current = attempt;
    pendingCapture.current = null;
    interruptionPromise.current = null;
    resetMeasurementRefs();
    setActivePhase("requesting");
    // The trial identity and pending-attempt state must be durable before any
    // microphone request or response capture begins.
    if (!(await durableCheckpoint([], attempt.trialId))) return null;
    return attempt;
  };

  const revealWithoutRecording = (
    attempt: ActiveAttempt,
    status: "skipped" | "denied" | "unsupported",
  ) => {
    attempt.unrecordedStatus = status;
    attempt.promptRevealedMs = performance.now();
    const metadata = metadataFor(attempt, status);
    pendingCapture.current = {
      metadata,
      blob: null,
      responseDurationMs: 0,
      speechOnsetMs: null,
      activeVoiceMs: 0,
      voiceActivityTimeline: [],
    };
    appendEvent("prompt_revealed", { promptId: attempt.prompt.id });
    setActivePhase("unrecorded");
  };

  const startRecording = async () => {
    const attempt = await beginAttempt();
    if (!attempt) return;
    try {
      if (
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined"
      ) {
        appendEvent("microphone_denied", {
          message: "MediaRecorder or getUserMedia is unavailable",
        });
        onQualityFlag(microphoneDeniedFlag(attempt.trialId));
        revealWithoutRecording(attempt, "unsupported");
        return;
      }
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      if (disposed.current) {
        mediaStream.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = mediaStream;
      const mediaRecorder = new MediaRecorder(mediaStream);
      recorder.current = mediaRecorder;
      chunks.current = [];
      try {
        monitor.current = await createAudioMonitor(mediaStream);
      } catch {
        monitor.current = null;
        appendEvent("voice_activity_unavailable", {});
      }
      if (disposed.current) {
        await closeMediaResources();
        return;
      }
      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size) chunks.current.push(event.data);
      };
      mediaRecorder.onerror = () => {
        appendEvent("recording_interrupted", {
          promptId: attempt.prompt.id,
        });
        if (mediaRecorder.state === "recording")
          void stopRecorder("recording-error");
      };
      mediaRecorder.onstop = () => {
        void finalizeStoppedRecording(mediaRecorder, attempt);
      };
      mediaRecorder.onstart = () => {
        attempt.recordingStartedMs = performance.now();
        appendEvent("recording_start", {
          promptId: attempt.prompt.id,
          calibrationMs: SPEECH_CALIBRATION_MS,
          vadClassification: "candidate-only",
          mimeType: mediaRecorder.mimeType || null,
        });
        setActivePhase("calibrating");
        if (monitor.current) startAnalysisLoop();
        calibrationTimer.current = window.setTimeout(
          revealRecordedPrompt,
          SPEECH_CALIBRATION_MS,
        );
      };
      mediaStream.getAudioTracks().forEach((track) => {
        track.onended = () => {
          if (mediaRecorder.state !== "recording") return;
          appendEvent("recording_interrupted", {
            promptId: attempt.prompt.id,
          });
          void stopRecorder("recording-error");
        };
      });
      mediaRecorder.start(250);
    } catch (error) {
      await closeMediaResources();
      appendEvent("microphone_denied", {
        message: error instanceof Error ? error.message : "unknown",
      });
      onQualityFlag(microphoneDeniedFlag(attempt.trialId));
      revealWithoutRecording(attempt, "denied");
    }
  };

  const skipRecording = async () => {
    const attempt = await beginAttempt();
    if (!attempt) return;
    appendEvent("recording_skipped", { promptId: attempt.prompt.id });
    revealWithoutRecording(attempt, "skipped");
  };

  const finishUnrecordedResponse = () => {
    const attempt = activeAttempt.current;
    const pending = pendingCapture.current;
    if (!attempt || !pending) return;
    pending.responseDurationMs = Math.max(
      0,
      Math.round(performance.now() - (attempt.promptRevealedMs ?? performance.now())),
    );
    setActivePhase("rating");
  };

  const stopRecording = () => {
    const attempt = activeAttempt.current;
    if (!attempt || phaseRef.current !== "recording") return;
    const durationMs = Math.max(
      0,
      Math.round(
        performance.now() -
          (attempt.recordingStartedMs ?? attempt.attemptStartedMs),
      ),
    );
    appendEvent("recording_stop", { durationMs });
    void stopRecorder("recorded");
  };

  const buildTrial = (
    attempt: ActiveAttempt,
    capture: PendingCapture,
    options: {
      valid: boolean;
      artifactStatus?: string;
      effort: number | null;
      thoughtGap: number | null;
      quality?: string[];
    },
  ): TrialRecord => ({
    ...trialBase({
      id: attempt.trialId,
      sessionId,
      moduleId: "spoken-expression",
      assignment,
      trialIndex: attempt.promptIndex,
      contextBeforeId,
      condition: {
        phase: "formal",
        promptKind: attempt.prompt.kind,
        calibrationMs: SPEECH_CALIBRATION_MS,
        vadClassification: "candidate-only",
      },
      stimulus: {
        promptId: attempt.prompt.id,
        title: attempt.prompt.title,
        body: attempt.prompt.body,
      },
      response: {
        effort: options.effort,
        thoughtGap: options.thoughtGap,
        artifactStatus: options.artifactStatus ?? capture.metadata.status,
      },
      timing: {
        presentationCommitMs: attempt.promptRevealedMs ?? undefined,
        reactionMs: capture.speechOnsetMs,
      },
      quality: options.quality ?? [],
      valid: options.valid,
    }),
    promptId: attempt.prompt.id,
    promptKind: attempt.prompt.kind,
    audioArtifactId: capture.metadata.id,
    audioMetadata: capture.metadata,
    artifactStatus: options.artifactStatus ?? capture.metadata.status,
    recorded: capture.metadata.status === "recorded",
    durationMs: capture.responseDurationMs,
    recordingDurationMs: capture.metadata.durationMs,
    promptRevealAtMonotonicMs: attempt.promptRevealedMs,
    speechOnsetMs: capture.speechOnsetMs,
    activeVoiceMs: capture.activeVoiceMs,
    voiceActivityTimeline: capture.voiceActivityTimeline,
    effort: options.effort,
    thoughtGap: options.thoughtGap,
  });

  const finishModule = () => {
    const validTrials = trialsRef.current.filter((trial) => trial.valid);
    onComplete({
      moduleId: "spoken-expression",
      runId,
      startedAt: startedAt.current,
      completedAt: new Date().toISOString(),
      randomization: assignment,
      preSnapshotIds: contextBeforeIds,
      postSnapshotId: null,
      contextBeforeIds,
      trials: trialsRef.current,
      events: eventsRef.current,
      artifacts: artifactsRef.current,
      summary: summarizeSpeech(validTrials),
    });
  };

  const saveRating = async () => {
    const attempt = activeAttempt.current;
    const capture = pendingCapture.current;
    if (
      !attempt ||
      !capture ||
      effort === null ||
      thoughtGap === null ||
      saving
    )
      return;
    setSaving(true);
    const metadata = capture.metadata;
    upsertArtifact(metadata);
    appendEvent("self_rating", {
      promptId: attempt.prompt.id,
      effort,
      thoughtGap,
    });
    trialsRef.current = [
      ...trialsRef.current,
      buildTrial(attempt, capture, {
        valid: true,
        artifactStatus: metadata.status,
        effort,
        thoughtGap,
      }),
    ];
    const audioArtifacts: AudioArtifact[] = capture.blob
      ? [{ ...metadata, blob: capture.blob }]
      : [];
    const nextIndex = attempt.promptIndex + 1;
    activeAttempt.current = null;
    pendingCapture.current = null;
    indexRef.current = nextIndex;
    if (!(await durableCheckpoint(audioArtifacts, attempt.trialId))) {
      setSaving(false);
      return;
    }
    if (nextIndex >= prompts.length) {
      finishModule();
      return;
    }
    setIndex(nextIndex);
    setEffort(null);
    setThoughtGap(null);
    setSaving(false);
    setActivePhase("ready");
  };

  const preserveInterruptedAttempt = (
    reason: "user-exit" | "reload" | "capture-ended" = "user-exit",
  ): Promise<{
    audioArtifacts: AudioArtifact[];
    trialId?: string;
  }> => {
    if (interruptionPromise.current) return interruptionPromise.current;
    const task = (async () => {
      const attempt = activeAttempt.current;
      if (!attempt) return { audioArtifacts: [] };
      const interruptedPhase = phaseRef.current;
      appendEvent("trial_interrupted", {
        logicalItemId: attempt.trialId,
        activePhase: interruptedPhase,
        reason,
      });
      if (
        recorder.current?.state === "recording" ||
        interruptedPhase === "calibrating" ||
        interruptedPhase === "recording"
      ) {
        appendEvent("recording_interrupted", { promptId: attempt.prompt.id });
        await stopRecorder("interrupted");
      } else {
        await closeMediaResources();
      }
      let capture = pendingCapture.current;
      if (!capture) {
        capture = {
          metadata: metadataFor(attempt, "interrupted"),
          blob: null,
          responseDurationMs: Math.max(
            0,
            Math.round(
              performance.now() -
                (attempt.promptRevealedMs ?? attempt.attemptStartedMs),
            ),
          ),
          speechOnsetMs: firstVoiceMs.current,
          activeVoiceMs: Math.round(activeVoiceMs.current),
          voiceActivityTimeline: [...voiceTimeline.current],
        };
      } else if (capture.metadata.status !== "interrupted") {
        capture = {
          ...capture,
          metadata: {
            ...capture.metadata,
            status: "interrupted",
            fileName: capture.metadata.mimeType
              ? `${capture.metadata.id}.${extensionFromAudioMimeType(capture.metadata.mimeType)}`
              : null,
          },
        };
      }
      const metadata = capture.metadata;
      upsertArtifact(metadata);
      trialsRef.current = [
        ...trialsRef.current,
        {
          ...buildTrial(attempt, capture, {
            valid: false,
            artifactStatus: "interrupted",
            effort: null,
            thoughtGap: null,
            quality: ["module-interrupted"],
          }),
          interruptedReason: reason,
          interruptedPhase,
        },
      ];
      activeAttempt.current = null;
      pendingCapture.current = null;
      return {
        audioArtifacts: capture.blob
          ? [{ ...metadata, blob: capture.blob }]
          : [],
        trialId: attempt.trialId,
      };
    })();
    interruptionPromise.current = task;
    return task;
  };

  const reconcileOrphanAttempt = () => {
    const orphanTrialId = checkpoint?.activeTrialId;
    if (
      !orphanTrialId ||
      trialsRef.current.some((trial) => trial.id === orphanTrialId)
    )
      return false;
    const persisted = persistedAttemptFrom(checkpoint.state.pendingAttempt);
    const persistedIndex = Number(persisted?.promptIndex);
    const promptIndex =
      Number.isInteger(persistedIndex) &&
      persistedIndex >= 0 &&
      persistedIndex < prompts.length
        ? persistedIndex
        : Math.min(Math.max(0, restoredIndex), prompts.length - 1);
    const prompt =
      prompts.find((item) => item.id === persisted?.promptId) ??
      prompts[promptIndex];
    const attempt: ActiveAttempt = {
      trialId: orphanTrialId,
      artifactId:
        typeof persisted?.artifactId === "string"
          ? persisted.artifactId
          : crypto.randomUUID(),
      promptIndex,
      prompt,
      attemptStartedAt:
        typeof persisted?.attemptStartedAt === "string"
          ? persisted.attemptStartedAt
          : checkpoint.updatedAt,
      // Monotonic values from a previous document epoch are not comparable.
      attemptStartedMs: performance.now(),
      recordingStartedMs: null,
      promptRevealedMs: null,
      unrecordedStatus: null,
    };
    const interruptedPhase =
      typeof persisted?.phase === "string" ? persisted.phase : "unknown";
    appendEvent(
      "trial_interrupted",
      {
        logicalItemId: orphanTrialId,
        activePhase: interruptedPhase,
        reason: "reload",
      },
      { trialId: orphanTrialId },
    );
    if (persisted?.recordingStarted)
      appendEvent(
        "recording_interrupted",
        { promptId: prompt.id },
        { trialId: orphanTrialId },
      );
    const capture: PendingCapture = {
      metadata: metadataFor(attempt, "interrupted", {
        mimeType: null,
        durationMs: null,
        mediaStream: null,
      }),
      blob: null,
      responseDurationMs: 0,
      speechOnsetMs: null,
      activeVoiceMs: 0,
      voiceActivityTimeline: [],
    };
    upsertArtifact(capture.metadata);
    const trial = buildTrial(attempt, capture, {
      valid: false,
      artifactStatus: "interrupted",
      effort: null,
      thoughtGap: null,
      quality: [
        "module-interrupted",
        "orphan-active-attempt",
        "unfinished-audio-unavailable",
      ],
    });
    trialsRef.current = [
      ...trialsRef.current,
      {
        ...trial,
        durationMs: null,
        recordingDurationMs: null,
        interruptedReason: "reload",
        interruptedPhase,
        unfinishedAudioUnavailable: true,
        response: {
          ...trial.response,
          unfinishedAudioUnavailable: true,
        },
      },
    ];
    indexRef.current = promptIndex;
    setIndex(promptIndex);
    return true;
  };

  const exit = async () => {
    setSaving(true);
    disposed.current = true;
    const interrupted = await preserveInterruptedAttempt("user-exit");
    if (
      !(await durableCheckpoint(
        interrupted.audioArtifacts,
        interrupted.trialId,
        "interrupted",
      ))
    ) {
      setSaving(false);
      return;
    }
    try {
      await onExit();
    } catch {
      onQualityFlag(storageFailureFlag("spoken-expression"));
      setActivePhase("storage-error");
      setSaving(false);
    }
  };

  useEffect(() => {
    bestEffortPageHide.current = () => {
      if (
        pageHideStarted.current ||
        (!activeAttempt.current && !priorExecution.current)
      )
        return;
      pageHideStarted.current = true;
      disposed.current = true;
      // pagehide does not give the browser a durability guarantee. Start the
      // local stop/checkpoint work immediately, but recovery still relies on the
      // already-durable pendingAttempt checkpoint if this promise is terminated.
      void (async () => {
        const interrupted = await preserveInterruptedAttempt("reload");
        appendEvent("checkpoint", { nextTrialIndex: indexRef.current });
        try {
          await onCheckpoint(
            makeCheckpoint("interrupted"),
            interrupted.audioArtifacts,
          );
        } catch {
          if (!interrupted.audioArtifacts.length) return;
          markAudioStorageError(
            new Set(interrupted.audioArtifacts.map((artifact) => artifact.id)),
          );
          try {
            await onCheckpoint(makeCheckpoint("interrupted"), []);
          } catch {
            // The pre-capture checkpoint remains the only durable recovery point.
          }
        }
      })();
    };
  });

  useEffect(() => {
    const handlePageHide = () => bestEffortPageHide.current();
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      disposed.current = true;
      const current = recorder.current;
      if (current?.state === "recording") {
        stopReason.current = "interrupted";
        try {
          current.stop();
        } catch {
          // Resources are still closed below.
        }
      }
      void closeMediaResources();
    };
  }, [closeMediaResources]);

  const start = async () => {
    if (startInFlight.current) return;
    startInFlight.current = true;
    disposed.current = false;
    pageHideStarted.current = false;
    const orphanRecovered = reconcileOrphanAttempt();
    appendEvent("module_started", { resumed: priorExecution.current });
    priorExecution.current = true;
    try {
      if (!(await durableCheckpoint([], checkpoint?.activeTrialId))) return;
      if (indexRef.current >= prompts.length) {
        finishModule();
        return;
      }
      if (orphanRecovered) {
        setEffort(null);
        setThoughtGap(null);
      }
      setActivePhase("ready");
    } finally {
      startInFlight.current = false;
    }
  };

  const prompt = prompts[index];
  const progress =
    phase === "intro" ? "說明" : `口語 ${Math.min(index + 1, prompts.length)}/${prompts.length}`;

  return (
    <ModuleShell moduleId="spoken-expression" progress={progress} onExit={exit}>
      {phase === "intro" ? (
        <Instruction
          eyebrow="約 8 分鐘"
          title="先校準，再揭示口語題目"
          body="每題會先啟動麥克風並進行 2.5 秒背景噪音校準，之後才顯示題目。自動語音活動只標示候選時間點，不是結巴診斷或精確語音起始認證。音檔仍只存在本機。"
          onStart={start}
        />
      ) : phase === "storage-error" ? (
        <div className="instruction-card">
          <span className="eyebrow">LOCAL STORAGE STOPPED</span>
          <h1>本機保存失敗，已停止下一題。</h1>
          <p>音檔或 checkpoint 未確認寫入前，不會繼續施測。</p>
          <button className="secondary-button" type="button" onClick={exit}>
            離開
          </button>
        </div>
      ) : phase === "ready" ? (
        <div className="voice-card">
          <span className="eyebrow">題目 {index + 1} 尚未揭示</span>
          <h2>準備好後，先啟動麥克風。</h2>
          <p>背景噪音校準完成前不會顯示題目內容。</p>
          <div className="button-row">
            <button className="primary-button" type="button" onClick={startRecording}>
              啟動麥克風並校準
            </button>
            <button className="secondary-button" type="button" onClick={skipRecording}>
              不錄音進行本題
            </button>
          </div>
        </div>
      ) : phase === "requesting" || phase === "calibrating" ? (
        <div className="recording-card" aria-live="polite">
          <div className="recording-dot" />
          <span className="eyebrow">
            {phase === "requesting" ? "正在取得麥克風" : "背景噪音校準 2.5 秒"}
          </span>
          <strong>題目尚未揭示</strong>
          <p>請暫時保持自然安靜；校準完成後題目才會出現。</p>
        </div>
      ) : phase === "recording" || phase === "unrecorded" ? (
        <div className="voice-card">
          <span className="eyebrow">{prompt.kind}</span>
          <h2>{prompt.title}</h2>
          <blockquote>{prompt.body}</blockquote>
          {phase === "recording" ? (
            <>
              <p>已錄音 {elapsed} 秒；請保留自然停頓，不必追求完美。</p>
              <button className="primary-button danger" type="button" onClick={stopRecording}>
                停止錄音並評分
              </button>
            </>
          ) : (
            <>
              <p>這次不會保存音檔。請自然作答，完成後再評分。</p>
              <button className="primary-button" type="button" onClick={finishUnrecordedResponse}>
                我已作答，進入評分
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="rating-card">
          <span className="eyebrow">每一題都重新評分，不預填中點</span>
          <h2>剛才說話時，你感覺如何？</h2>
          <label>
            說話費力或卡住：
            <strong>{effort === null ? "尚未評分" : `${effort}/10`}</strong>
            <select
              aria-label="說話費力或卡住"
              value={effort ?? ""}
              onChange={(event) => setEffort(Number(event.target.value))}
            >
              <option value="" disabled>請選擇 0–10</option>
              {Array.from({ length: 11 }, (_, value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <label>
            腦中有答案但說不出來：
            <strong>{thoughtGap === null ? "尚未評分" : `${thoughtGap}/10`}</strong>
            <select
              aria-label="腦中有答案但說不出來"
              value={thoughtGap ?? ""}
              onChange={(event) => setThoughtGap(Number(event.target.value))}
            >
              <option value="" disabled>請選擇 0–10</option>
              {Array.from({ length: 11 }, (_, value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <button
            className="primary-button"
            type="button"
            disabled={effort === null || thoughtGap === null || saving}
            onClick={() => void saveRating()}
          >
            {saving
              ? "正在保存…"
              : index + 1 < prompts.length
                ? "保存並下一題"
                : "完成口語組"}
          </button>
        </div>
      )}
    </ModuleShell>
  );
}
