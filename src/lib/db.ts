import Dexie, { type EntityTable } from "dexie";
import type { AssessmentSession, AudioArtifact } from "../types";

type StoredSession = {
  id: string;
  updatedAt: string;
  session: AssessmentSession;
};

class BaselineDatabase extends Dexie {
  sessions!: EntityTable<StoredSession, "id">;
  audio!: EntityTable<AudioArtifact, "id">;

  constructor() {
    super("phoenix-baseline");
    this.version(1).stores({
      sessions: "id, updatedAt",
      audio: "id, sessionId, promptId, createdAt",
    });
  }
}

export const db = new BaselineDatabase();

export const saveSession = async (session: AssessmentSession) => {
  session.manifest.updatedAt = new Date().toISOString();
  await db.sessions.put({ id: session.manifest.sessionId, updatedAt: session.manifest.updatedAt, session });
};

export const listSessions = async () => (await db.sessions.orderBy("updatedAt").reverse().toArray()).map((record) => record.session);

export const deleteSession = async (sessionId: string) => {
  await db.transaction("rw", db.sessions, db.audio, async () => {
    await db.sessions.delete(sessionId);
    await db.audio.where("sessionId").equals(sessionId).delete();
  });
};

export const saveAudio = async (artifact: AudioArtifact) => db.audio.put(artifact);
export const getSessionAudio = async (sessionId: string) => db.audio.where("sessionId").equals(sessionId).toArray();
