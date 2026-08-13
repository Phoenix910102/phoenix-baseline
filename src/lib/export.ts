import { strToU8, unzipSync, zipSync } from "fflate";
import { protocols } from "../protocols";
import type {
  AssessmentSession,
  AudioArtifact,
  AudioArtifactMetadata,
  ExportOptions,
  TrialEvent,
  TrialRecord,
} from "../types";
import { getSessionAudio } from "./db";
import { migrateAssessmentSession } from "./migration";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const readBlob = async (blob: Blob): Promise<ArrayBuffer> => {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.readAsArrayBuffer(blob);
  });
};

const parseJson = <T>(bytes: Uint8Array | undefined, fallback: T): T =>
  bytes ? (JSON.parse(decoder.decode(bytes)) as T) : fallback;

const jsonl = (items: unknown[]) =>
  items.map((item) => JSON.stringify(item)).join("\n") + (items.length ? "\n" : "");

export const sha256 = async (value: string | Uint8Array) => {
  const bytes = typeof value === "string" ? encoder.encode(value) : value;
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new Uint8Array(bytes).buffer as ArrayBuffer,
  );
  return Array.from(new Uint8Array(hash))
    .map((part) => part.toString(16).padStart(2, "0"))
    .join("");
};

export const summaryOf = (session: AssessmentSession) => ({
  schemaVersion: session.manifest.schemaVersion,
  protocolVersion: session.manifest.protocolVersion,
  sessionId: session.manifest.sessionId,
  createdAt: session.manifest.createdAt,
  context: session.context,
  completedModules: session.manifest.completedModules,
  moduleSummaries: Object.fromEntries(
    Object.entries(session.modules)
      .filter(([, result]) => Boolean(result))
      .map(([id, result]) => [id, result?.summary]),
  ),
  qualityFlags: session.qualityFlags,
  claims: session.claims,
  notice:
    "Personal descriptive data only. Not a diagnosis, IQ score, or population percentile.",
});

const saveBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
};

export const downloadSummary = (session: AssessmentSession) => {
  saveBlob(
    new Blob([JSON.stringify(summaryOf(session), null, 2)], {
      type: "application/json",
    }),
    `phoenix-baseline-summary-${session.manifest.sessionId}.json`,
  );
};

const sensitiveTypingEvents = new Set([
  "key_timing",
  "before_input",
  "input_delta",
  "composition_start",
  "composition_update",
  "composition_end",
  "paste",
  "answer_complete",
]);

export const stripSensitiveTyping = (session: AssessmentSession) => {
  const clone = structuredClone(session);
  const typing = clone.modules["typing-formation"];
  if (typing)
    typing.events = typing.events.filter(
      (event) => !sensitiveTypingEvents.has(event.type),
    );
  const checkpoint = clone.checkpoints["typing-formation"];
  if (checkpoint)
    checkpoint.events = checkpoint.events.filter(
      (event) => !sensitiveTypingEvents.has(event.type),
    );
  return clone;
};

const uniqueById = <T extends { id: string }>(items: T[]) =>
  Array.from(new Map(items.map((item) => [item.id, item])).values());

const flattenTrials = (session: AssessmentSession): TrialRecord[] =>
  uniqueById([
    ...Object.values(session.modules).flatMap((result) => result?.trials ?? []),
    ...Object.values(session.checkpoints).flatMap(
      (checkpoint) => checkpoint?.trials ?? [],
    ),
  ]).sort((first, second) =>
    `${first.moduleId}:${first.trialIndex}:${first.id}`.localeCompare(
      `${second.moduleId}:${second.trialIndex}:${second.id}`,
    ),
  );

const flattenEvents = (session: AssessmentSession): TrialEvent[] =>
  uniqueById([
    ...Object.values(session.modules).flatMap((result) => result?.events ?? []),
    ...Object.values(session.checkpoints).flatMap(
      (checkpoint) => checkpoint?.events ?? [],
    ),
  ]).sort((first, second) => {
    if (first.clockEpochId === second.clockEpochId)
      return first.monotonicMs === second.monotonicMs
        ? first.id.localeCompare(second.id)
        : first.monotonicMs - second.monotonicMs;
    return first.wallTime === second.wallTime
      ? first.id.localeCompare(second.id)
      : first.wallTime.localeCompare(second.wallTime);
  });

const extensionFor = (mimeType: string | null) => {
  if (!mimeType) return "bin";
  if (mimeType.includes("ogg")) return "ogg";
  if (mimeType.includes("wav")) return "wav";
  if (mimeType.includes("mp4") || mimeType.includes("m4a")) return "m4a";
  if (mimeType.includes("mpeg")) return "mp3";
  if (mimeType.includes("webm")) return "webm";
  return "bin";
};

type ExportedArtifact = AudioArtifactMetadata & {
  included: boolean;
  path: string | null;
  byteLength: number | null;
};

const toArtifactMetadata = (
  artifact: ExportedArtifact,
): AudioArtifactMetadata => {
  const copy: Partial<ExportedArtifact> = { ...artifact };
  delete copy.included;
  delete copy.path;
  delete copy.byteLength;
  return copy as AudioArtifactMetadata;
};

const analysisIndex = (
  session: AssessmentSession,
  artifacts: ExportedArtifact[],
) => {
  const interrupted = Object.values(session.checkpoints).filter(
    (checkpoint) => checkpoint?.status === "interrupted",
  );
  const assignments = Object.values(session.manifest.assignments).filter(Boolean);
  return `# Phoenix Baseline analysis index

This package contains personal, potentially sensitive data. Keep it private.

## Session

- Session: ${session.manifest.sessionId}
- Created: ${session.manifest.createdAt}
- App / schema / protocol: ${session.build.appVersion} / ${session.manifest.schemaVersion} / ${session.manifest.protocolVersion}
- Git commit: ${session.build.gitCommit ?? "not recorded"}
- Completed modules: ${session.manifest.completedModules.join(", ") || "none"}
- Interrupted checkpoints: ${interrupted.map((item) => item?.moduleId).join(", ") || "none"}
- Quality flags: ${session.qualityFlags.length}

## Device and form comparability

- Browser / OS: ${session.deviceProfile.browser} / ${session.deviceProfile.os}
- Screen / DPR: ${session.deviceProfile.screenWidth}×${session.deviceProfile.screenHeight} / ${session.deviceProfile.devicePixelRatio}
- Estimated refresh: ${session.deviceProfile.estimatedRefreshHz ?? "not available"} Hz (${session.deviceProfile.refreshEstimateMethod ?? "method unavailable"}; ${session.deviceProfile.refreshSampleCount ?? 0} samples; software estimate, not hardware certification)
- Locked input: ${session.deviceProfile.inputProfile.modality}; hand: ${session.deviceProfile.inputProfile.preferredHand}
- Reproducible forms: ${assignments.every((item) => item?.reproducible) ? "yes" : "no or legacy"}

Do not directly compare sessions when device, input modality, protocol, form, seed status, or invalidating quality flags differ.

## Artifacts

- Recorded artifact records: ${artifacts.filter((item) => item.status === "recorded").length}
- Interrupted audio artifact records: ${artifacts.filter((item) => item.status === "interrupted").length}
- Audio files included: ${artifacts.filter((item) => item.included).length}
- Available audio omitted by export choice: ${artifacts.filter((item) => (item.status === "recorded" || item.status === "interrupted") && !item.included).length}

## Missing or limited data

${session.contexts.length ? "- Context snapshots are included." : "- No context snapshots are available."}
${interrupted.length ? "- Interrupted module data are partial and must not be treated as completed results." : "- No interrupted checkpoint is recorded."}
${session.migrationHistory.length ? "- This session contains migrated legacy data; read migrationHistory in manifest/context files." : "- No legacy migration is recorded."}

## Boundary

This package does not support diagnosis, IQ, population percentiles, treatment decisions, or hardware-verified browser timing.
`;
};

export const buildAnalysisZip = async (
  session: AssessmentSession,
  options: ExportOptions,
) => {
  const safeSession = options.includeKeystrokes
    ? structuredClone(session)
    : stripSensitiveTyping(session);
  const files: Record<string, Uint8Array> = {};
  const localAudio = await getSessionAudio(session.manifest.sessionId);
  const audioById = new Map(localAudio.map((artifact) => [artifact.id, artifact]));
  const exportedArtifacts: ExportedArtifact[] = [];

  for (const metadata of safeSession.artifacts) {
    const stored = audioById.get(metadata.id);
    const include =
      options.includeAudio &&
      (metadata.status === "recorded" || metadata.status === "interrupted") &&
      Boolean(stored);
    const path = include
      ? `audio/${metadata.id}.${extensionFor(metadata.mimeType)}`
      : null;
    const bytes = include && stored
      ? new Uint8Array(await readBlob(stored.blob))
      : null;
    if (path && bytes) files[path] = bytes;
    exportedArtifacts.push({
      ...metadata,
      included: Boolean(path),
      path,
      byteLength: bytes?.byteLength ?? null,
    });
  }

  const trials = flattenTrials(safeSession);
  const events = flattenEvents(safeSession);
  files["manifest.json"] = strToU8(JSON.stringify(safeSession.manifest, null, 2));
  files["build.json"] = strToU8(JSON.stringify(safeSession.build, null, 2));
  files["device-profile.json"] = strToU8(
    JSON.stringify(safeSession.deviceProfile, null, 2),
  );
  files["protocol-snapshot.json"] = strToU8(
    JSON.stringify(safeSession.protocolSnapshot, null, 2),
  );
  files["context.json"] = strToU8(
    JSON.stringify(safeSession.context ?? {}, null, 2),
  );
  files["contexts.jsonl"] = strToU8(jsonl(safeSession.contexts));
  files["modules.json"] = strToU8(JSON.stringify(safeSession.modules, null, 2));
  files["checkpoints.json"] = strToU8(
    JSON.stringify(safeSession.checkpoints, null, 2),
  );
  files["trials.jsonl"] = strToU8(jsonl(trials));
  files["events.jsonl"] = strToU8(jsonl(events));
  files["metrics.json"] = strToU8(JSON.stringify(safeSession.metrics, null, 2));
  files["metrics.jsonl"] = strToU8(jsonl(safeSession.metrics));
  files["claims.json"] = strToU8(JSON.stringify(safeSession.claims, null, 2));
  files["claims.jsonl"] = strToU8(jsonl(safeSession.claims));
  files["quality-flags.json"] = strToU8(
    JSON.stringify(safeSession.qualityFlags, null, 2),
  );
  files["quality-flags.jsonl"] = strToU8(jsonl(safeSession.qualityFlags));
  files["artifacts.json"] = strToU8(
    JSON.stringify(exportedArtifacts, null, 2),
  );
  files["summary.json"] = strToU8(
    JSON.stringify(summaryOf(safeSession), null, 2),
  );
  files["analysis-index.md"] = strToU8(
    analysisIndex(safeSession, exportedArtifacts),
  );
  files["README.txt"] = strToU8(
    "Phoenix Baseline analysis package\nContains personal, potentially sensitive data. Keep it private.\nNot a diagnosis, standardized score, or hardware timing certification.\n",
  );

  const checksums: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(files))
    checksums[name] = await sha256(bytes);
  files["checksums.json"] = strToU8(JSON.stringify(checksums, null, 2));
  return new Blob([zipSync(files, { level: 6 }) as BlobPart], {
    type: "application/zip",
  });
};

export const downloadAnalysisZip = async (
  session: AssessmentSession,
  options: ExportOptions,
) => {
  const blob = await buildAnalysisZip(session, options);
  saveBlob(
    blob,
    `phoenix-baseline-analysis-${session.manifest.sessionId}.zip`,
  );
};

export type ImportedAnalysisPackage = {
  session: AssessmentSession;
  audioArtifacts: AudioArtifact[];
};

export const importAnalysisZip = async (
  file: File,
): Promise<ImportedAnalysisPackage> => {
  const files = unzipSync(new Uint8Array(await readBlob(file)));
  const manifest = files["manifest.json"];
  const modules = files["modules.json"];
  if (!manifest || !modules)
    throw new Error(
      "這不是完整的 Phoenix Baseline 分析包。缺少 manifest 或 modules。",
    );
  const checksumFile = files["checksums.json"];
  if (!checksumFile)
    throw new Error("分析包缺少 checksums.json，無法確認內容完整性。");
  const checksums = parseJson<Record<string, string>>(checksumFile, {});
  const actualNames = Object.keys(files).filter((name) => name !== "checksums.json");
  const declaredNames = Object.keys(checksums);
  const unlisted = actualNames.filter((name) => !declaredNames.includes(name));
  if (unlisted.length)
    throw new Error(`分析包含未列入校驗的檔案：${unlisted.join(", ")}`);
  for (const [name, expected] of Object.entries(checksums)) {
    const bytes = files[name];
    if (!bytes) throw new Error(`分析包缺少已列入校驗的檔案：${name}`);
    if ((await sha256(bytes)) !== expected)
      throw new Error(`分析包校驗失敗：${name} 可能已損毀或被修改。`);
  }

  const parsedManifest = parseJson<Record<string, unknown>>(manifest, {});
  const schemaVersion = String(parsedManifest.schemaVersion ?? "0.1.0");
  const exportedArtifacts = parseJson<ExportedArtifact[]>(
    files["artifacts.json"],
    [],
  );
  const assembled = {
    manifest: parsedManifest,
    build: parseJson(files["build.json"], undefined),
    protocolSnapshot: parseJson(
      files["protocol-snapshot.json"],
      Object.values(protocols),
    ),
    migrationHistory: [],
    context: parseJson(files["context.json"], undefined),
    contexts: parseJsonLines(files["contexts.jsonl"]),
    deviceProfile: parseJson(files["device-profile.json"], undefined),
    modules: parseJson(modules, {}),
    checkpoints: parseJson(files["checkpoints.json"], {}),
    artifacts: exportedArtifacts.map(toArtifactMetadata),
    qualityFlags: parseJson(files["quality-flags.json"], []),
    metrics: parseJson(files["metrics.json"], []),
    claims: parseJson(files["claims.json"], []),
  };
  const session = migrateAssessmentSession(
    schemaVersion === "0.1.0"
      ? {
          manifest: parsedManifest,
          context: assembled.context,
          modules: assembled.modules,
          qualityFlags: assembled.qualityFlags,
          metrics: assembled.metrics,
          claims: assembled.claims,
        }
      : assembled,
  );
  const trialsById = new Map(
    flattenTrials(session).map((trial) => [trial.id, trial]),
  );
  const artifactIds = new Set<string>();
  const audioArtifacts: AudioArtifact[] = [];
  for (const artifact of exportedArtifacts) {
    if (artifactIds.has(artifact.id))
      throw new Error(`artifact ${artifact.id} 重複。`);
    artifactIds.add(artifact.id);
    const trial = trialsById.get(artifact.trialId);
    if (!trial)
      throw new Error(`artifact ${artifact.id} 指向不存在的 trial。`);
    if (
      artifact.sessionId !== session.manifest.sessionId ||
      artifact.moduleId !== "spoken-expression" ||
      trial.sessionId !== session.manifest.sessionId ||
      trial.moduleId !== "spoken-expression"
    )
      throw new Error(`artifact ${artifact.id} 的 session/module 關聯不一致。`);
    if (!artifact.included) continue;
    if (artifact.status !== "recorded" && artifact.status !== "interrupted")
      throw new Error(`artifact ${artifact.id} 的 status 不允許包含音檔。`);
    if (!artifact.path || !files[artifact.path])
      throw new Error(`artifact ${artifact.id} 缺少已宣告的音檔。`);
    const expectedPath = `audio/${artifact.id}.${extensionFor(artifact.mimeType)}`;
    if (artifact.path !== expectedPath)
      throw new Error(`artifact ${artifact.id} 的音檔路徑不合法。`);
    audioArtifacts.push({
      id: artifact.id,
      sessionId: artifact.sessionId,
      moduleId: artifact.moduleId,
      trialId: artifact.trialId,
      promptId: artifact.promptId,
      status: artifact.status,
      mimeType: artifact.mimeType,
      createdAt: artifact.createdAt,
      fileName: artifact.fileName,
      deviceId: artifact.deviceId,
      microphoneLabel: artifact.microphoneLabel,
      sampleRate: artifact.sampleRate,
      channelCount: artifact.channelCount,
      codec: artifact.codec,
      noiseFloorRms: artifact.noiseFloorRms,
      vadThresholdRms: artifact.vadThresholdRms,
      clippingRatio: artifact.clippingRatio,
      peakRms: artifact.peakRms,
      calibrationSampleCount: artifact.calibrationSampleCount,
      durationMs: artifact.durationMs,
      echoCancellation: artifact.echoCancellation,
      noiseSuppression: artifact.noiseSuppression,
      autoGainControl: artifact.autoGainControl,
      blob: new Blob([files[artifact.path] as BlobPart], {
        type: artifact.mimeType ?? "application/octet-stream",
      }),
    });
  }
  return { session, audioArtifacts };
};

const parseJsonLines = (bytes: Uint8Array | undefined) => {
  if (!bytes) return [];
  return decoder
    .decode(bytes)
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as unknown);
};
