import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import { BaselineDatabase } from "../../src/lib/db";
import {
  migrateAssessmentSession,
  moduleAssignmentIssue,
} from "../../src/lib/migration";

const databaseNames: string[] = [];

const legacySession = () => ({
  manifest: {
    sessionId: "legacy-session-001",
    schemaVersion: "0.1.0",
    protocolVersion: "0.1.0",
    createdAt: "2026-01-01T01:00:00.000Z",
    updatedAt: "2026-01-01T01:05:00.000Z",
    timezone: "Asia/Taipei",
    locale: "zh-TW",
    userAgent: "Legacy synthetic agent",
    flow: "single",
    requestedModules: ["simple-reaction"],
    completedModules: ["simple-reaction"],
    consent: {
      nonDiagnosticAccepted: true,
      localDataAccepted: true,
      acceptedAt: "2026-01-01T01:00:00.000Z",
    },
  },
  context: {
    sleepHours: 7,
    wakeTime: "08:00",
    lastMealTime: "08:30",
    medicationTaken: false,
    energy: 5,
    stress: 5,
    pain: 0,
    heatDiscomfort: 2,
    environment: "SYNTHETIC",
    notes: "SYNTHETIC LEGACY DATA",
  },
  modules: {
    "simple-reaction": {
      moduleId: "simple-reaction",
      startedAt: "2026-01-01T01:01:00.000Z",
      completedAt: "2026-01-01T01:03:00.000Z",
      trials: [
        {
          id: "legacy-trial-1",
          reactionMs: 321,
          premature: false,
          missed: false,
        },
      ],
      events: [
        {
          id: "legacy-event-1",
          trialIndex: 0,
          type: "response",
          monotonicMs: 123,
          data: { reactionMs: 321 },
        },
      ],
      summary: { validTrials: 1, medianMs: 321 },
    },
  },
  qualityFlags: [],
  metrics: [
    {
      id: "legacy-metric-1",
      moduleId: "simple-reaction",
      label: "medianMs",
      value: 321,
      unit: "ms",
      sourceTrialIds: ["legacy-trial-1"],
      algorithmVersion: "0.1.0",
    },
  ],
  claims: [],
});

afterEach(async () => {
  for (const name of databaseNames.splice(0)) await Dexie.delete(name);
});

describe("v0.1.0 migration", () => {
  it("preserves values while refusing to fabricate timestamps or random seeds", () => {
    const migrated = migrateAssessmentSession(legacySession());
    expect(migrated.manifest.schemaVersion).toBe("0.2.0");
    expect(migrated.manifest.rootRngSeed).toBeNull();
    expect(migrated.context).toMatchObject({
      wakeAt: null,
      lastMealAt: null,
      timestampQuality: "legacy-time-only",
      legacyTimeOfDay: { wakeTime: "08:00", lastMealTime: "08:30" },
    });
    expect(
      migrated.modules["simple-reaction"]?.trials[0].reactionMs,
    ).toBe(321);
    expect(migrated.metrics[0]).toMatchObject({
      value: 321,
      unit: "ms",
      algorithmVersion: "0.1.0",
      algorithmParameters: { provenance: "legacy-inferred" },
    });
    expect(
      migrated.manifest.assignments["simple-reaction"]?.reproducible,
    ).toBe(false);
  });

  it("is idempotent after the first explicit migration", () => {
    const once = migrateAssessmentSession(legacySession());
    const twice = migrateAssessmentSession(once);
    expect(twice).toEqual(once);
    expect(twice.migrationHistory).toHaveLength(1);
  });

  it("blocks unfinished legacy modules from running with empty forms", () => {
    const legacy = legacySession();
    legacy.manifest.completedModules = [];
    const migrated = migrateAssessmentSession(legacy);
    expect(moduleAssignmentIssue(migrated, "simple-reaction")).toContain(
      "不可重現",
    );
  });

  it("rejects unknown future schemas", () => {
    const future = legacySession();
    future.manifest.schemaVersion = "99.0.0";
    expect(() => migrateAssessmentSession(future)).toThrow(
      "不支援 schema 99.0.0",
    );
  });

  it("runs the same pure migration in the IndexedDB v1 to v2 upgrade", async () => {
    const name = `phoenix-baseline-migration-${crypto.randomUUID()}`;
    databaseNames.push(name);
    const legacyDb = new Dexie(name);
    legacyDb.version(1).stores({
      sessions: "id, updatedAt",
      audio: "id, sessionId, promptId, createdAt",
    });
    await legacyDb.table("sessions").put({
      id: "legacy-session-001",
      updatedAt: "2026-01-01T01:05:00.000Z",
      session: legacySession(),
    });
    legacyDb.close();

    const upgraded = new BaselineDatabase(name);
    const stored = await upgraded.sessions.get("legacy-session-001");
    expect(stored?.session.manifest.schemaVersion).toBe("0.2.0");
    expect(stored?.session.manifest.rootRngSeed).toBeNull();
    upgraded.close();
  });
});
