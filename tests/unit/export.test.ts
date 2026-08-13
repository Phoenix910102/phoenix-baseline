import { strToU8, unzipSync, zipSync } from "fflate";
import { Blob as NodeBlob } from "node:buffer";
import { describe, expect, it } from "vitest";
import {
  buildAnalysisZip,
  importAnalysisZip,
  sha256,
  stripSensitiveTyping,
} from "../../src/lib/export";
import {
  deleteSession,
  saveImportedPackage,
} from "../../src/lib/db";
import type { TrialEvent } from "../../src/types";
import { syntheticSession, syntheticTrial } from "../fixtures";

const bytesOf = (blob: Blob) =>
  new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.readAsArrayBuffer(blob);
  });

describe("analysis package", () => {
  it("contains legacy-compatible files and flattened JSONL indexes", async () => {
    const blob = await buildAnalysisZip(syntheticSession(), {
      includeAudio: false,
      includeKeystrokes: false,
    });
    const files = unzipSync(await bytesOf(blob));
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining([
        "manifest.json",
        "modules.json",
        "build.json",
        "device-profile.json",
        "protocol-snapshot.json",
        "contexts.jsonl",
        "trials.jsonl",
        "events.jsonl",
        "metrics.jsonl",
        "quality-flags.jsonl",
        "artifacts.json",
        "analysis-index.md",
        "checksums.json",
      ]),
    );
    const text = new TextDecoder().decode(files["trials.jsonl"]);
    expect(() => JSON.parse(text.trim())).not.toThrow();
  });

  it("round-trips a valid package with checksums", async () => {
    const blob = await buildAnalysisZip(syntheticSession(), {
      includeAudio: false,
      includeKeystrokes: false,
    });
    const imported = await importAnalysisZip(
      new File([blob], "analysis.zip", { type: "application/zip" }),
    );
    expect(imported.session.manifest.sessionId).toBe("synthetic-session-001");
    expect(
      imported.session.modules["simple-reaction"]?.trials,
    ).toHaveLength(1);
    expect(imported.audioArtifacts).toHaveLength(0);
  });

  it("rejects modified and undeclared package files", async () => {
    const blob = await buildAnalysisZip(syntheticSession(), {
      includeAudio: false,
      includeKeystrokes: false,
    });
    const files = unzipSync(await bytesOf(blob));
    files["modules.json"] = strToU8("{}");
    await expect(
      importAnalysisZip(
        new File([zipSync(files)], "modified.zip", {
          type: "application/zip",
        }),
      ),
    ).rejects.toThrow("校驗失敗");

    const clean = unzipSync(await bytesOf(blob));
    clean["undeclared.txt"] = strToU8("not checksummed");
    await expect(
      importAnalysisZip(
        new File([zipSync(clean)], "extra.zip", { type: "application/zip" }),
      ),
    ).rejects.toThrow("未列入校驗");
  });

  it("removes every content-bearing typing event when opt-out", () => {
    const session = syntheticSession();
    const template = session.modules["simple-reaction"]!.events[0];
    const sensitive = [
      "key_timing",
      "before_input",
      "input_delta",
      "composition_start",
      "composition_update",
      "composition_end",
      "paste",
      "answer_complete",
    ] as const;
    session.modules["typing-formation"] = {
      ...session.modules["simple-reaction"]!,
      moduleId: "typing-formation",
      randomization: {
        ...session.modules["simple-reaction"]!.randomization,
        moduleId: "typing-formation",
      },
      trials: [],
      events: sensitive.map(
        (type, index) =>
          ({
            ...template,
            id: `typing-event-${index}`,
            moduleId: "typing-formation",
            type,
            data: {},
          }) as TrialEvent,
      ),
      summary: {},
    };
    expect(stripSensitiveTyping(session).modules["typing-formation"]?.events)
      .toHaveLength(0);
  });

  it("hashes bytes deterministically", async () => {
    expect(await sha256("synthetic")).toBe(await sha256("synthetic"));
  });

  it("restores included audio with the same artifact relation and byte hash", async () => {
    const session = syntheticSession();
    session.manifest.sessionId = "synthetic-audio-session";
    const reactionResult = session.modules["simple-reaction"]!;
    reactionResult.trials = reactionResult.trials.map((trial) => ({
      ...trial,
      sessionId: session.manifest.sessionId,
    }));
    reactionResult.events = reactionResult.events.map((event) => ({
      ...event,
      sessionId: session.manifest.sessionId,
    }));
    const speechTrial = syntheticTrial({
      id: "synthetic-speech-trial",
      sessionId: session.manifest.sessionId,
      moduleId: "spoken-expression",
      protocolVersion: "0.1.1",
      formId: "spoken-expression-synthetic-form",
      condition: { phase: "formal", promptKind: "朗讀" },
      audioArtifactId: "synthetic-audio-artifact",
      artifactStatus: "recorded",
      speechOnsetMs: 350,
    });
    const metadata = {
      id: "synthetic-audio-artifact",
      sessionId: session.manifest.sessionId,
      moduleId: "spoken-expression" as const,
      trialId: speechTrial.id,
      promptId: "reading",
      status: "recorded" as const,
      mimeType: "audio/webm;codecs=opus",
      createdAt: "2026-01-01T01:02:00.000Z",
      fileName: "synthetic-audio-artifact.webm",
      deviceId: "synthetic-device-id",
      microphoneLabel: "Synthetic microphone",
      sampleRate: 48_000,
      channelCount: 1,
      codec: "opus",
      noiseFloorRms: 0.01,
      vadThresholdRms: 0.035,
      clippingRatio: 0,
      peakRms: 0.1,
      calibrationSampleCount: 25,
      durationMs: 2_000,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: false,
    };
    const assignment = {
      ...session.manifest.assignments["simple-reaction"]!,
      moduleId: "spoken-expression" as const,
      formId: "spoken-expression-synthetic-form",
    };
    session.modules["spoken-expression"] = {
      moduleId: "spoken-expression",
      runId: "speech-run",
      startedAt: "2026-01-01T01:01:00.000Z",
      completedAt: "2026-01-01T01:03:00.000Z",
      randomization: assignment,
      preSnapshotIds: ["synthetic-context"],
      postSnapshotId: null,
      contextBeforeIds: ["synthetic-context"],
      trials: [speechTrial],
      events: [],
      artifacts: [metadata],
      summary: { recordingsSaved: 1, medianSpeechOnsetMs: 350 },
    };
    session.artifacts = [metadata];
    const originalBytes = new TextEncoder().encode("synthetic audio bytes");
    await saveImportedPackage(session, [
      {
      ...metadata,
      blob: new NodeBlob([originalBytes], {
        type: metadata.mimeType,
      }) as unknown as Blob,
      },
    ]);

    const firstBlob = await buildAnalysisZip(session, {
      includeAudio: true,
      includeKeystrokes: false,
    });
    const imported = await importAnalysisZip(
      new File([firstBlob], "audio.zip", { type: "application/zip" }),
    );
    expect(imported.audioArtifacts[0]).toMatchObject({
      id: metadata.id,
      trialId: speechTrial.id,
      status: "recorded",
    });
    expect(
      await sha256(await bytesOf(imported.audioArtifacts[0].blob)),
    ).toBe(await sha256(originalBytes));

    await deleteSession(session.manifest.sessionId);
    const restored = await saveImportedPackage(
      imported.session,
      await Promise.all(
        imported.audioArtifacts.map(async (artifact) => ({
          ...artifact,
          blob: new NodeBlob([await bytesOf(artifact.blob)], {
            type: artifact.mimeType ?? "application/octet-stream",
          }) as unknown as Blob,
        })),
      ),
    );
    const secondBlob = await buildAnalysisZip(restored, {
      includeAudio: true,
      includeKeystrokes: false,
    });
    const secondFiles = unzipSync(await bytesOf(secondBlob));
    expect(
      await sha256(secondFiles[`audio/${metadata.id}.webm`]),
    ).toBe(await sha256(originalBytes));
    await deleteSession(session.manifest.sessionId);
  });
});
