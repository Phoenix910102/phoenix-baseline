import { Blob as NodeBlob } from "node:buffer";
import { afterEach, describe, expect, it } from "vitest";
import {
  db,
  deleteSession,
  getSessionAudio,
  saveCheckpointBundle,
  saveImportedPackage,
  saveSession,
  updateSession,
} from "../../src/lib/db";
import type {
  AudioArtifact,
  AudioArtifactMetadata,
  ModuleCheckpoint,
} from "../../src/types";
import { syntheticSession, syntheticTrial } from "../fixtures";

const createdSessions: string[] = [];

afterEach(async () => {
  for (const id of createdSessions.splice(0)) await deleteSession(id);
});

const setup = async () => {
  const session = syntheticSession();
  const id = `synthetic-db-${crypto.randomUUID()}`;
  createdSessions.push(id);
  session.manifest.sessionId = id;
  session.manifest.completedModules = [];
  session.modules = {};
  session.checkpoints = {};
  const persisted = await saveSession(session);
  const trial = syntheticTrial({ sessionId: id });
  const checkpoint: ModuleCheckpoint = {
    moduleId: "simple-reaction",
    runId: "synthetic-run",
    status: "in-progress",
    startedAt: "2026-01-01T01:00:00.000Z",
    updatedAt: "2026-01-01T01:01:00.000Z",
    nextTrialIndex: 1,
    contextBeforeIds: ["synthetic-context"],
    trials: [trial],
    events: [],
    artifacts: [],
    state: { cursor: 1 },
  };
  return { id, persisted, checkpoint };
};

describe("atomic local persistence", () => {
  it("preserves a checkpoint and a concurrent quality update", async () => {
    const { id, persisted, checkpoint } = await setup();
    await Promise.all([
      saveCheckpointBundle(id, checkpoint),
      updateSession(id, (current) => ({
        ...current,
        qualityFlags: [
          ...current.qualityFlags,
          {
            id: "concurrent-flag",
            code: "synthetic-concurrent",
            severity: "warning",
            message: "Synthetic only",
            moduleId: "simple-reaction",
            wallTime: "2026-01-01T01:01:00.000Z",
            monotonicMs: 1,
            timeOriginMs: 1_767_227_100_000,
            clockEpochId: "synthetic-clock-epoch",
          },
        ],
      })),
    ]);
    const stored = await db.sessions.get(id);
    expect(stored?.session.checkpoints["simple-reaction"]?.nextTrialIndex).toBe(
      1,
    );
    expect(stored?.session.qualityFlags).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "concurrent-flag" }),
      ]),
    );
    expect(stored?.session.manifest.revision).toBe(
      persisted.manifest.revision + 2,
    );
  });

  it("writes speech audio only when its checkpoint declares the same relation", async () => {
    const { id, checkpoint } = await setup();
    await updateSession(id, (current) => ({
      ...current,
      manifest: {
        ...current.manifest,
        requestedModules: ["simple-reaction", "spoken-expression"],
        assignments: {
          ...current.manifest.assignments,
          "spoken-expression": {
            moduleId: "spoken-expression",
            formId: "spoken-expression-synthetic-form",
            rngSeed: "speech-seed",
            itemBankVersion: "0.1.1",
            randomizationAlgorithmVersion: "xmur3-mulberry32-v1",
            conditionOrder: ["reading", "familiar", "unfamiliar", "unfair"],
            reproducible: true,
          },
        },
      },
    }));
    const trial = syntheticTrial({
      id: "speech-trial",
      sessionId: id,
      moduleId: "spoken-expression",
    });
    const metadata: AudioArtifactMetadata = {
      id: "speech-artifact",
      sessionId: id,
      moduleId: "spoken-expression",
      trialId: trial.id,
      promptId: "reading",
      status: "recorded",
      mimeType: "audio/webm",
      createdAt: "2026-01-01T01:01:00.000Z",
      fileName: "speech-artifact.webm",
      deviceId: null,
      microphoneLabel: null,
      sampleRate: 48_000,
      channelCount: 1,
      codec: "opus",
      noiseFloorRms: 0.01,
      vadThresholdRms: 0.03,
      clippingRatio: 0,
      peakRms: 0.1,
      calibrationSampleCount: 25,
      durationMs: 1_000,
      echoCancellation: null,
      noiseSuppression: null,
      autoGainControl: null,
    };
    const speechCheckpoint: ModuleCheckpoint = {
      ...checkpoint,
      moduleId: "spoken-expression",
      trials: [trial],
      artifacts: [metadata],
    };
    const artifact: AudioArtifact = {
      ...metadata,
      blob: new NodeBlob(["synthetic audio"], {
        type: metadata.mimeType ?? undefined,
      }) as unknown as Blob,
    };
    await saveCheckpointBundle(id, speechCheckpoint, [artifact]);
    expect(await getSessionAudio(id)).toEqual([
      expect.objectContaining({ id: metadata.id, trialId: trial.id }),
    ]);

    await expect(
      saveCheckpointBundle(id, speechCheckpoint, [
        { ...artifact, trialId: "wrong-trial" },
      ]),
    ).rejects.toThrow("關聯不一致");
  });

  it("rejects malformed updater output before it reaches IndexedDB", async () => {
    const { id } = await setup();
    await expect(
      updateSession(id, (current) => ({
        ...current,
        manifest: { ...current.manifest, sessionId: "wrong-session" },
      })),
    ).rejects.toThrow("不得改變 sessionId");
    expect((await db.sessions.get(id))?.session.manifest.sessionId).toBe(id);
  });

  it("replaces stale audio when importing over the same session id", async () => {
    const session = syntheticSession();
    const id = `synthetic-import-${crypto.randomUUID()}`;
    createdSessions.push(id);
    session.manifest.sessionId = id;
    session.manifest.requestedModules = [];
    session.manifest.completedModules = [];
    session.manifest.assignments = {};
    session.modules = {};
    session.artifacts = [];
    await saveImportedPackage(session, []);
    await db.audio.put({
      id: "stale-audio",
      sessionId: id,
      moduleId: "spoken-expression",
      trialId: "stale-trial",
      promptId: "reading",
      status: "recorded",
      mimeType: "audio/webm",
      createdAt: "2026-01-01T01:01:00.000Z",
      fileName: "stale.webm",
      deviceId: null,
      microphoneLabel: null,
      sampleRate: null,
      channelCount: null,
      codec: null,
      noiseFloorRms: null,
      vadThresholdRms: null,
      clippingRatio: null,
      peakRms: null,
      calibrationSampleCount: 0,
      durationMs: 1,
      echoCancellation: null,
      noiseSuppression: null,
      autoGainControl: null,
      blob: new NodeBlob(["stale"]) as unknown as Blob,
    });
    expect(await getSessionAudio(id)).toHaveLength(1);
    await saveImportedPackage(session, []);
    expect(await getSessionAudio(id)).toEqual([]);
  });
});
