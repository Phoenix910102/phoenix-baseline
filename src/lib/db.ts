import Dexie, { type EntityTable } from "dexie";
import {
  AssessmentSessionSchema,
  AudioArtifactMetadataSchema,
  ModuleCheckpointSchema,
  type AssessmentSession,
  type AudioArtifact,
  type AudioArtifactMetadata,
  type ModuleCheckpoint,
  type ModuleId,
} from "../types";
import { migrateAssessmentSession } from "./migration";

type StoredSession = {
  id: string;
  updatedAt: string;
  session: AssessmentSession;
};

export class BaselineDatabase extends Dexie {
  sessions!: EntityTable<StoredSession, "id">;
  audio!: EntityTable<AudioArtifact, "id">;

  constructor(databaseName = "phoenix-baseline") {
    super(databaseName);
    this.version(1).stores({
      sessions: "id, updatedAt",
      audio: "id, sessionId, promptId, createdAt",
    });
    this.version(2)
      .stores({
        sessions: "id, updatedAt",
        audio: "id, sessionId, trialId, promptId, createdAt, status",
      })
      .upgrade(async (transaction) => {
        await transaction
          .table<StoredSession, string>("sessions")
          .toCollection()
          .modify((stored) => {
            stored.session = migrateAssessmentSession(stored.session);
            stored.updatedAt = stored.session.manifest.updatedAt;
          });
      });
  }
}

export const db = new BaselineDatabase();

const validateSession = (session: AssessmentSession): AssessmentSession =>
  AssessmentSessionSchema.parse(session) as AssessmentSession;

const validateAudioMetadata = (artifact: AudioArtifact) =>
  AudioArtifactMetadataSchema.parse(artifact);

const declaredArtifact = (
  session: AssessmentSession,
  artifact: AudioArtifactMetadata,
) => {
  const candidates = [
    ...session.artifacts,
    ...Object.values(session.checkpoints).flatMap(
      (checkpoint) => checkpoint?.artifacts ?? [],
    ),
  ];
  return candidates.find(
    (candidate) =>
      candidate.id === artifact.id &&
      candidate.sessionId === artifact.sessionId &&
      candidate.moduleId === artifact.moduleId &&
      candidate.trialId === artifact.trialId &&
      candidate.status === artifact.status,
  );
};

const withRevision = (
  session: AssessmentSession,
  revision = session.manifest.revision + 1,
): AssessmentSession => {
  const updatedAt = new Date().toISOString();
  return validateSession({
    ...session,
    manifest: {
      ...session.manifest,
      revision,
      updatedAt,
    },
  });
};

export const saveSession = async (session: AssessmentSession) =>
  db.transaction("rw", db.sessions, async () => {
    const validated = validateSession(session);
    const existing = await db.sessions.get(validated.manifest.sessionId);
    const revision = Math.max(
      validated.manifest.revision,
      existing?.session.manifest.revision ?? -1,
    ) + 1;
    const next = withRevision(validated, revision);
    await db.sessions.put({
      id: next.manifest.sessionId,
      updatedAt: next.manifest.updatedAt,
      session: next,
    });
    return next;
  });

export const updateSession = async (
  sessionId: string,
  updater: (current: AssessmentSession) => AssessmentSession,
) =>
  db.transaction("rw", db.sessions, async () => {
    const stored = await db.sessions.get(sessionId);
    if (!stored) throw new Error("找不到要更新的本機 session。");
    const current = migrateAssessmentSession(stored.session);
    const proposed = updater(current);
    if (proposed.manifest.sessionId !== sessionId)
      throw new Error("Session updater 不得改變 sessionId。");
    const next = withRevision(proposed);
    await db.sessions.put({
      id: sessionId,
      updatedAt: next.manifest.updatedAt,
      session: next,
    });
    return next;
  });

export const saveCheckpoint = async (
  sessionId: string,
  checkpoint: ModuleCheckpoint,
) => saveCheckpointBundle(sessionId, checkpoint);

export const saveCheckpointBundle = async (
  sessionId: string,
  checkpoint: ModuleCheckpoint,
  audioArtifacts: AudioArtifact[] = [],
) =>
  db.transaction("rw", db.sessions, db.audio, async () => {
    const stored = await db.sessions.get(sessionId);
    if (!stored) throw new Error("找不到要更新的本機 session。");
    const current = migrateAssessmentSession(stored.session);
    const parsedCheckpoint = ModuleCheckpointSchema.parse(
      checkpoint,
    ) as ModuleCheckpoint;
    if (!current.manifest.requestedModules.includes(parsedCheckpoint.moduleId))
      throw new Error("Checkpoint module 不屬於這份 session 的施測範圍。");
    if (current.modules[parsedCheckpoint.moduleId])
      throw new Error("已完成的模組不能再寫入 checkpoint。");
    const currentCheckpoint = current.checkpoints[parsedCheckpoint.moduleId];
    if (currentCheckpoint && currentCheckpoint.runId !== parsedCheckpoint.runId)
      throw new Error("拒絕寫入已過期 run 的 checkpoint。");
    const declaredArtifacts = new Map(
      parsedCheckpoint.artifacts.map((artifact) => [artifact.id, artifact]),
    );
    for (const artifact of audioArtifacts) {
      const metadata = validateAudioMetadata(artifact);
      const declared = declaredArtifacts.get(metadata.id);
      if (
        metadata.sessionId !== sessionId ||
        !declared ||
        declared.trialId !== metadata.trialId ||
        declared.status !== metadata.status
      )
        throw new Error("音檔 artifact 與 checkpoint 的關聯不一致。");
    }
    const next = withRevision({
      ...current,
      checkpoints: {
        ...current.checkpoints,
        [parsedCheckpoint.moduleId]: parsedCheckpoint,
      },
    });
    if (audioArtifacts.length) await db.audio.bulkPut(audioArtifacts);
    await db.sessions.put({
      id: sessionId,
      updatedAt: next.manifest.updatedAt,
      session: next,
    });
    return next;
  });

export const clearCheckpoint = async (
  sessionId: string,
  moduleId: ModuleId,
) =>
  updateSession(sessionId, (session) => {
    const checkpoints = { ...session.checkpoints };
    delete checkpoints[moduleId];
    return { ...session, checkpoints };
  });

export const listSessions = async () => {
  const records = await db.sessions.orderBy("updatedAt").reverse().toArray();
  return records.map((stored) => migrateAssessmentSession(stored.session));
};

export const deleteSession = async (sessionId: string) => {
  await db.transaction("rw", db.sessions, db.audio, async () => {
    await db.sessions.delete(sessionId);
    await db.audio.where("sessionId").equals(sessionId).delete();
  });
};

export const saveAudio = async (artifact: AudioArtifact) =>
  db.transaction("rw", db.sessions, db.audio, async () => {
    const metadata = validateAudioMetadata(artifact);
    const stored = await db.sessions.get(metadata.sessionId);
    if (!stored) throw new Error("找不到音檔所屬的本機 session。");
    const session = migrateAssessmentSession(stored.session);
    if (!declaredArtifact(session, metadata))
      throw new Error("音檔 artifact 未由 session 或 checkpoint 宣告。");
    return db.audio.put(artifact);
  });

export const getSessionAudio = async (sessionId: string) =>
  db.audio.where("sessionId").equals(sessionId).toArray();

export const saveImportedPackage = async (
  session: AssessmentSession,
  audioArtifacts: AudioArtifact[],
) => {
  const validated = validateSession(session);
  return db.transaction("rw", db.sessions, db.audio, async () => {
    const existing = await db.sessions.get(validated.manifest.sessionId);
    const revision = Math.max(
      validated.manifest.revision,
      existing?.session.manifest.revision ?? -1,
    ) + 1;
    const next = withRevision(validated, revision);
    for (const artifact of audioArtifacts) {
      const metadata = validateAudioMetadata(artifact);
      if (
        metadata.sessionId !== next.manifest.sessionId ||
        !declaredArtifact(next, metadata)
      )
        throw new Error("匯入音檔與 session artifact 的關聯不一致。");
    }
    await db.audio.where("sessionId").equals(next.manifest.sessionId).delete();
    await db.sessions.put({
      id: next.manifest.sessionId,
      updatedAt: next.manifest.updatedAt,
      session: next,
    });
    if (audioArtifacts.length) await db.audio.bulkPut(audioArtifacts);
    return next;
  });
};
