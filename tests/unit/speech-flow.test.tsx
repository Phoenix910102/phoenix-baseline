import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ModuleCheckpointSchema } from "../../src/types";
import type { AudioArtifact, ModuleCheckpoint } from "../../src/types";
import { SpokenExpression } from "../../src/modules/SpokenExpression";

let analyserValue = 130;
let nextAnimationFrame: FrameRequestCallback | null = null;
const contextClose = vi.fn(async () => undefined);
const trackStop = vi.fn();

const track = {
  label: "Synthetic microphone",
  stop: trackStop,
  getSettings: () => ({
    deviceId: "synthetic-device",
    sampleRate: 48_000,
    channelCount: 1,
    echoCancellation: true,
    noiseSuppression: false,
    autoGainControl: true,
  }),
};

const mediaStream = {
  getTracks: () => [track],
  getAudioTracks: () => [track],
} as unknown as MediaStream;

class FakeAudioContext {
  state: AudioContextState = "running";
  resume = vi.fn(async () => undefined);
  close = async () => {
    this.state = "closed";
    await contextClose();
  };
  createMediaStreamSource = () => ({ connect: vi.fn(), disconnect: vi.fn() });
  createAnalyser = () => ({
    fftSize: 512,
    disconnect: vi.fn(),
    getByteTimeDomainData: (values: Uint8Array) => values.fill(analyserValue),
  });
}

class FakeMediaRecorder {
  static isTypeSupported = vi.fn(() => true);
  state: RecordingState = "inactive";
  mimeType = "audio/webm;codecs=opus";
  ondataavailable: ((event: BlobEvent) => void) | null = null;
  onstart: (() => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor() {}

  start() {
    this.state = "recording";
    this.onstart?.();
  }

  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["synthetic audio"]) } as BlobEvent);
    this.onstop?.();
  }
}

const assignment = {
  moduleId: "spoken-expression" as const,
  formId: "speech-form-a",
  rngSeed: "speech-seed",
  itemBankVersion: "0.1.1",
  randomizationAlgorithmVersion: "test-v1",
  conditionOrder: ["reading", "familiar", "unfamiliar", "unfair"],
  reproducible: true,
};

const baseProps = () => ({
  sessionId: "session-speech",
  runId: "run-speech",
  assignment,
  inputProfile: {
    modality: "keyboard" as const,
    preferredHand: "unspecified" as const,
    keyboardLayout: "test",
  },
  deviceProfile: {
    id: "device",
    capturedAt: "2026-01-01T00:00:00.000Z",
    browser: "Synthetic",
    os: "Synthetic",
    userAgent: "Synthetic",
    screenWidth: 1280,
    screenHeight: 720,
    devicePixelRatio: 1,
    estimatedRefreshHz: 60,
    inputProfile: {
      modality: "keyboard" as const,
      preferredHand: "unspecified" as const,
      keyboardLayout: "test",
    },
  },
  contextBeforeId: "speech-pre-context",
  onCheckpoint: vi.fn(async (
    checkpoint: ModuleCheckpoint,
    audioArtifacts: AudioArtifact[] = [],
  ) => {
    void checkpoint;
    void audioArtifacts;
  }),
  onComplete: vi.fn(),
  onExit: vi.fn(async () => undefined),
  onQualityFlag: vi.fn(),
});

const runAnalysisFrame = async (advanceMs = 0) => {
  if (advanceMs) await act(async () => vi.advanceTimersByTime(advanceMs));
  const callback = nextAnimationFrame;
  if (callback) {
    await act(async () => callback(performance.now()));
  }
};

const startModule = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "開始這一組" }));
    await Promise.resolve();
    await Promise.resolve();
  });
};

const checkpointWithTrial = (
  calls: Array<[ModuleCheckpoint, AudioArtifact[]?]>,
) => calls.find(([checkpoint]) => checkpoint.trials.length > 0);

describe("spoken expression measurement flow", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    contextClose.mockClear();
    trackStop.mockClear();
    analyserValue = 130;
    nextAnimationFrame = null;
    Object.defineProperty(globalThis, "AudioContext", {
      value: FakeAudioContext,
      configurable: true,
    });
    Object.defineProperty(globalThis, "MediaRecorder", {
      value: FakeMediaRecorder,
      configurable: true,
    });
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: vi.fn(async () => mediaStream) },
      configurable: true,
    });
    Object.defineProperty(globalThis, "requestAnimationFrame", {
      value: vi.fn((callback: FrameRequestCallback) => {
        nextAnimationFrame = callback;
        return 1;
      }),
      configurable: true,
    });
    Object.defineProperty(globalThis, "cancelAnimationFrame", {
      value: vi.fn(),
      configurable: true,
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("starts recording, calibrates for 2.5 seconds, then reveals the prompt", async () => {
    const props = baseProps();
    render(<SpokenExpression {...props} />);
    await startModule();
    expect(screen.queryByText(/有些能力不是固定/)).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "啟動麥克風並校準" }));
    });
    expect(screen.getByText("題目尚未揭示")).toBeInTheDocument();
    await runAnalysisFrame();
    await runAnalysisFrame(20);
    await runAnalysisFrame(20);
    await act(async () => vi.advanceTimersByTime(2_459));
    expect(screen.queryByText(/有些能力不是固定/)).not.toBeInTheDocument();
    await act(async () => vi.advanceTimersByTime(1));
    expect(screen.getByText(/有些能力不是固定/)).toBeInTheDocument();

    analyserValue = 160;
    await runAnalysisFrame(120);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "停止錄音並評分" }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getAllByText("尚未評分")).toHaveLength(2);
    expect(contextClose).toHaveBeenCalledOnce();
    expect(trackStop).toHaveBeenCalled();
    const saveButton = screen.getByRole("button", { name: "保存並下一題" });
    expect(saveButton).toBeDisabled();
    fireEvent.change(screen.getByLabelText("說話費力或卡住"), {
      target: { value: "3" },
    });
    fireEvent.change(screen.getByLabelText("腦中有答案但說不出來"), {
      target: { value: "6" },
    });
    expect(saveButton).toBeEnabled();
    await act(async () => fireEvent.click(saveButton));

    expect(props.onCheckpoint).toHaveBeenCalledTimes(3);
    const trialBundle = checkpointWithTrial(props.onCheckpoint.mock.calls);
    expect(trialBundle).toBeDefined();
    const checkpoint = trialBundle![0];
    const bundledAudio = trialBundle![1] ?? [];
    const completedTrial = checkpoint.trials[0];
    const artifact = checkpoint.artifacts[0];
    expect(completedTrial.audioArtifactId).toBe(artifact.id);
    expect(bundledAudio).toHaveLength(1);
    expect(bundledAudio[0]).toMatchObject({
      id: artifact.id,
      trialId: completedTrial.id,
      status: "recorded",
    });
    expect(bundledAudio[0].blob).toBeInstanceOf(Blob);
    expect(completedTrial.artifactStatus).toBe("recorded");
    expect(completedTrial.speechOnsetMs).toBeGreaterThanOrEqual(100);
    expect(artifact).toMatchObject({
      status: "recorded",
      sampleRate: 48_000,
      channelCount: 1,
      calibrationSampleCount: 3,
      echoCancellation: true,
      noiseSuppression: false,
      autoGainControl: true,
    });
    const recordingStart = checkpoint.events.findIndex(
      (event: { type: string }) => event.type === "recording_start",
    );
    const promptReveal = checkpoint.events.findIndex(
      (event: { type: string }) => event.type === "prompt_revealed",
    );
    expect(recordingStart).toBeGreaterThanOrEqual(0);
    expect(promptReveal).toBeGreaterThan(recordingStart);
    expect(screen.getByText("題目 2 尚未揭示")).toBeInTheDocument();
  });

  it("stops the flow and checkpoints an explicit audio storage error", async () => {
    const props = baseProps();
    render(<SpokenExpression {...props} />);
    await startModule();
    props.onCheckpoint.mockClear();
    props.onCheckpoint
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("transaction failed"))
      .mockResolvedValueOnce(undefined);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "啟動麥克風並校準" }));
    });
    await act(async () => vi.advanceTimersByTime(2_500));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "停止錄音並評分" }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByLabelText("說話費力或卡住")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("說話費力或卡住"), {
      target: { value: "2" },
    });
    fireEvent.change(screen.getByLabelText("腦中有答案但說不出來"), {
      target: { value: "4" },
    });
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "保存並下一題" })),
    );
    expect(screen.getByText("本機保存失敗，已停止下一題。")).toBeInTheDocument();
    expect(props.onQualityFlag).toHaveBeenCalledWith(
      expect.objectContaining({ code: "checkpoint-storage-failed" }),
    );
    expect(props.onCheckpoint).toHaveBeenCalledTimes(3);
    expect(props.onCheckpoint.mock.calls[0][1]).toEqual([]);
    expect(props.onCheckpoint.mock.calls[1][1]).toHaveLength(1);
    expect(props.onCheckpoint.mock.calls[2][1]).toEqual([]);
    const checkpoint = props.onCheckpoint.mock.calls[2][0];
    expect(checkpoint.trials[0].artifactStatus).toBe("storage-error");
    expect(checkpoint.artifacts[0].status).toBe("storage-error");
  });

  it("records denial explicitly and continues without an audio artifact blob", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: vi.fn(async () => {
          throw new DOMException("denied", "NotAllowedError");
        }),
      },
      configurable: true,
    });
    const props = baseProps();
    render(<SpokenExpression {...props} />);
    await startModule();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "啟動麥克風並校準" }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByText(/有些能力不是固定/)).toBeInTheDocument();
    expect(props.onQualityFlag).toHaveBeenCalledWith(
      expect.objectContaining({ code: "microphone-denied" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "我已作答，進入評分" }));
    expect(screen.getAllByText("尚未評分")).toHaveLength(2);
    fireEvent.change(screen.getByLabelText("說話費力或卡住"), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText("腦中有答案但說不出來"), {
      target: { value: "5" },
    });
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "保存並下一題" })),
    );
    const trialBundle = checkpointWithTrial(props.onCheckpoint.mock.calls);
    expect(trialBundle).toBeDefined();
    const checkpoint = trialBundle![0];
    expect(checkpoint.artifacts[0]).toMatchObject({
      status: "denied",
      mimeType: null,
      durationMs: null,
    });
    expect(checkpoint.trials[0]).toMatchObject({
      artifactStatus: "denied",
      recorded: false,
      effort: 1,
      thoughtGap: 5,
    });
    expect(trialBundle![1]).toEqual([]);
    expect(contextClose).not.toHaveBeenCalled();
  });

  it("resumes at the checkpoint prompt rather than replaying completed prompts", async () => {
    const checkpoint = {
      moduleId: "spoken-expression",
      runId: "run-speech",
      status: "interrupted",
      startedAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:01:00.000Z",
      nextTrialIndex: 1,
      contextBeforeIds: ["speech-pre-context"],
      trials: [],
      events: [],
      artifacts: [],
      state: { promptIndex: 1 },
    } satisfies ModuleCheckpoint;
    const props = { ...baseProps(), checkpoint };
    render(<SpokenExpression {...props} />);
    await startModule();
    expect(screen.getByText("題目 2 尚未揭示")).toBeInTheDocument();
  });

  it("treats an empty App-created checkpoint as a first start", async () => {
    const checkpoint = {
      moduleId: "spoken-expression",
      runId: "run-speech",
      status: "in-progress",
      startedAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      nextTrialIndex: 0,
      contextBeforeIds: ["speech-pre-context"],
      trials: [],
      events: [],
      artifacts: [],
      state: {},
    } satisfies ModuleCheckpoint;
    const props = { ...baseProps(), checkpoint };
    render(<SpokenExpression {...props} />);
    await startModule();

    const started = props.onCheckpoint.mock.calls[0][0].events.find(
      (event) => event.type === "module_started",
    );
    expect(started?.data).toEqual({ resumed: false });
  });

  it("durably records the active trial before requesting microphone access", async () => {
    const props = baseProps();
    render(<SpokenExpression {...props} />);
    await startModule();
    props.onCheckpoint.mockClear();
    const getUserMedia = vi.mocked(navigator.mediaDevices.getUserMedia);
    let releaseCheckpoint: (() => void) | undefined;
    props.onCheckpoint.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseCheckpoint = resolve;
        }),
    );

    fireEvent.click(
      screen.getByRole("button", { name: "啟動麥克風並校準" }),
    );
    expect(props.onCheckpoint).toHaveBeenCalledOnce();
    expect(getUserMedia).not.toHaveBeenCalled();
    const preflight = props.onCheckpoint.mock.calls[0][0];
    expect(preflight.activeTrialId).toBeTruthy();
    expect(preflight.state.pendingAttempt).toMatchObject({
      trialId: preflight.activeTrialId,
      promptIndex: 0,
      promptId: "reading",
      phase: "requesting",
      recordingStarted: false,
      unfinishedAudioDurable: false,
    });

    await act(async () => {
      releaseCheckpoint?.();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it("converts an orphan active attempt into an invalid interrupted trial on resume", async () => {
    const checkpoint = {
      moduleId: "spoken-expression",
      runId: "run-speech",
      status: "interrupted",
      startedAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:01:00.000Z",
      nextTrialIndex: 0,
      activeTrialId: "orphan-speech-trial",
      contextBeforeIds: ["speech-pre-context"],
      trials: [],
      events: [],
      artifacts: [],
      state: {
        promptIndex: 0,
        pendingAttempt: {
          trialId: "orphan-speech-trial",
          artifactId: "orphan-audio-artifact",
          promptIndex: 0,
          promptId: "reading",
          attemptStartedAt: "2026-01-01T00:00:30.000Z",
          phase: "recording",
          recordingStarted: true,
          promptRevealed: true,
          unfinishedAudioDurable: false,
        },
      },
    } satisfies ModuleCheckpoint;
    const props = { ...baseProps(), checkpoint };
    render(<SpokenExpression {...props} />);
    await startModule();

    const recovered = props.onCheckpoint.mock.calls[0][0];
    expect(() => ModuleCheckpointSchema.parse(recovered)).not.toThrow();
    expect(recovered.activeTrialId).toBeUndefined();
    expect(recovered.state.pendingAttempt).toBeNull();
    expect(recovered.trials[0]).toMatchObject({
      id: "orphan-speech-trial",
      valid: false,
      audioArtifactId: "orphan-audio-artifact",
      artifactStatus: "interrupted",
      recorded: false,
      durationMs: null,
      unfinishedAudioUnavailable: true,
    });
    expect(recovered.trials[0].quality).toEqual(
      expect.arrayContaining([
        "module-interrupted",
        "orphan-active-attempt",
        "unfinished-audio-unavailable",
      ]),
    );
    expect(recovered.artifacts[0]).toMatchObject({
      id: "orphan-audio-artifact",
      status: "interrupted",
      mimeType: null,
      fileName: null,
      durationMs: null,
    });
    expect(recovered.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "trial_interrupted",
          trialId: "orphan-speech-trial",
          data: expect.objectContaining({ reason: "reload" }),
        }),
        expect.objectContaining({
          type: "recording_interrupted",
          trialId: "orphan-speech-trial",
        }),
        expect.objectContaining({
          type: "module_started",
          data: { resumed: true },
        }),
      ]),
    );
    expect(screen.getByText("題目 1 尚未揭示")).toBeInTheDocument();
  });

  it("makes a best-effort interrupted checkpoint on pagehide without claiming exit", async () => {
    const props = baseProps();
    render(<SpokenExpression {...props} />);
    await startModule();
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "啟動麥克風並校準" }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    props.onCheckpoint.mockClear();

    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(trackStop).toHaveBeenCalled();
    expect(props.onCheckpoint).toHaveBeenCalledOnce();
    const [saved, audio] = props.onCheckpoint.mock.calls[0];
    expect(saved).toMatchObject({
      status: "interrupted",
      activeTrialId: undefined,
    });
    expect(saved.trials[0]).toMatchObject({
      valid: false,
      artifactStatus: "interrupted",
      interruptedReason: "reload",
    });
    expect(saved.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "trial_interrupted",
          data: expect.objectContaining({ reason: "reload" }),
        }),
      ]),
    );
    expect(audio).toHaveLength(1);
    expect(props.onExit).not.toHaveBeenCalled();
  });
});
