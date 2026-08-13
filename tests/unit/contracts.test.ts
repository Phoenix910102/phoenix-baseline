import { describe, expect, it } from "vitest";
import { protocols } from "../../src/protocols";
import {
  AssessmentSessionSchema,
  AudioArtifactMetadataSchema,
  DerivedMetricSchema,
  ModuleCheckpointSchema,
  ProtocolDefinitionSchema,
  TrialEventSchema,
} from "../../src/types";
import {
  focusLossFlag,
  interruptionFlag,
  microphoneDeniedFlag,
} from "../../src/lib/quality";
import { syntheticSession } from "../fixtures";

describe("public contracts and quality flags", () => {
  it("validates every v0.1.1 protocol and a synthetic v0.2.0 session", () => {
    Object.values(protocols).forEach((protocol) =>
      expect(ProtocolDefinitionSchema.parse(protocol).version).toBe("0.1.1"),
    );
    expect(
      AssessmentSessionSchema.parse(syntheticSession()).manifest.sessionId,
    ).toBe("synthetic-session-001");
  });

  it("requires typed event provenance", () => {
    const event = syntheticSession().modules["simple-reaction"]!.events[0];
    expect(TrialEventSchema.parse(event)).toMatchObject({
      trialId: "synthetic-trial-1",
      phase: "formal",
      eventSchemaVersion: "1.0.0",
    });
    expect(() =>
      TrialEventSchema.parse({ ...event, phase: "unknown" }),
    ).toThrow();
    expect(() =>
      TrialEventSchema.parse({
        ...event,
        type: "premature_response",
        data: { reactionMs: 50 },
      }),
    ).toThrow("Payload does not match premature_response");
    expect(() =>
      TrialEventSchema.parse({
        ...event,
        moduleId: "typing-formation",
      }),
    ).toThrow("response is not valid for typing-formation");
  });

  it("validates explicit metric semantics and linked audio metadata", () => {
    const session = syntheticSession();
    expect(
      DerivedMetricSchema.parse({
        id: "m1",
        sessionId: session.manifest.sessionId,
        moduleId: "simple-reaction",
        metricKey: "reaction.median_rt",
        constructId: "reaction.distribution",
        label: "medianRt",
        value: 320,
        unit: "ms",
        sourceTrialIds: ["synthetic-trial-1"],
        denominatorTrialIds: ["synthetic-trial-1"],
        sourceEventIds: ["synthetic-event-1"],
        algorithmVersion: "median-v1",
        algorithmParameters: {},
      }).unit,
    ).toBe("ms");
    expect(() =>
      DerivedMetricSchema.parse({
        id: "m2",
        sessionId: session.manifest.sessionId,
        moduleId: "simple-reaction",
        metricKey: "medianMs",
        constructId: "reaction.distribution",
        label: "medianRt",
        value: 320,
        unit: "count",
        sourceTrialIds: ["synthetic-trial-1"],
        denominatorTrialIds: ["synthetic-trial-1"],
        sourceEventIds: [],
        algorithmVersion: "median-v1",
        algorithmParameters: {},
      }),
    ).toThrow("medianMs requires unit ms");
    expect(
      AudioArtifactMetadataSchema.parse({
        id: "a1",
        sessionId: session.manifest.sessionId,
        moduleId: "spoken-expression",
        trialId: "speech-trial-1",
        promptId: "reading",
        status: "denied",
        mimeType: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        fileName: null,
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
        durationMs: null,
        echoCancellation: null,
        noiseSuppression: null,
        autoGainControl: null,
      }).trialId,
    ).toBe("speech-trial-1");
  });

  it("creates trial-scoped flags for focus loss and interruption", () => {
    expect(focusLossFlag("simple-reaction", "t1", 10, 20)).toMatchObject({
      code: "focus-lost",
      trialId: "t1",
      startedAtMonotonicMs: 10,
      endedAtMonotonicMs: 20,
    });
    expect(interruptionFlag("visual-memory").code).toBe("module-interrupted");
    expect(microphoneDeniedFlag()).toMatchObject({
      code: "microphone-denied",
      moduleId: "spoken-expression",
    });
  });

  it("requires pendingResult only for awaiting-post checkpoints", () => {
    const session = syntheticSession();
    const result = session.modules["simple-reaction"]!;
    const base = {
      moduleId: "simple-reaction" as const,
      runId: result.runId,
      startedAt: result.startedAt,
      updatedAt: result.completedAt,
      nextTrialIndex: result.trials.length,
      contextBeforeIds: result.contextBeforeIds,
      trials: result.trials,
      events: result.events,
      artifacts: result.artifacts,
      state: {},
    };
    expect(() =>
      ModuleCheckpointSchema.parse({ ...base, status: "awaiting-post" }),
    ).toThrow("awaiting-post checkpoint requires pendingResult");
    expect(() =>
      ModuleCheckpointSchema.parse({
        ...base,
        status: "in-progress",
        pendingResult: result,
      }),
    ).toThrow("in-progress checkpoint cannot carry pendingResult");
    expect(
      ModuleCheckpointSchema.parse({
        ...base,
        status: "awaiting-post",
        pendingResult: result,
      }).status,
    ).toBe("awaiting-post");
  });

  it("rejects cross-session trial relations", () => {
    const session = syntheticSession();
    const result = session.modules["simple-reaction"]!;
    result.trials[0] = { ...result.trials[0], sessionId: "wrong-session" };
    expect(() => AssessmentSessionSchema.parse(session)).toThrow(
      "trial must belong to session",
    );
  });
});
