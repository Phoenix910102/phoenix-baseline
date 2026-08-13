import { describe, expect, it } from "vitest";
import {
  checkpointWasActuallyStarted,
  recoverOrphanActiveTrial,
  restoredNonNegativeCount,
} from "../../src/modules/shared";
import type { ModuleCheckpoint, ProtocolAssignment } from "../../src/types";

const assignment: ProtocolAssignment = {
  moduleId: "simple-reaction",
  formId: "simple-form-a",
  rngSeed: "seed",
  itemBankVersion: "0.1.1",
  randomizationAlgorithmVersion: "test",
  conditionOrder: [],
  reproducible: true,
};

const checkpoint = (): ModuleCheckpoint => ({
  moduleId: "simple-reaction",
  runId: "run",
  status: "in-progress",
  startedAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  nextTrialIndex: 0,
  contextBeforeIds: ["pre"],
  trials: [],
  events: [],
  artifacts: [],
  state: {},
});

describe("module checkpoint state", () => {
  it("restores premature replacement attempts as a safe integer", () => {
    expect(restoredNonNegativeCount(3)).toBe(3);
    expect(restoredNonNegativeCount("2.9")).toBe(2);
    expect(restoredNonNegativeCount(-4)).toBe(0);
    expect(restoredNonNegativeCount("not-a-number")).toBe(0);
  });

  it("does not call a pre-snapshot-only checkpoint a resumed measurement", () => {
    expect(checkpointWasActuallyStarted(checkpoint())).toBe(false);
    expect(
      checkpointWasActuallyStarted({
        ...checkpoint(),
        events: [
          {
            id: "event",
            sessionId: "session",
            moduleId: "simple-reaction",
            trialIndex: 0,
            phase: "setup",
            eventSchemaVersion: "1.0.0",
            type: "module_started",
            wallTime: "2026-01-01T00:00:00.000Z",
            monotonicMs: 1,
            timeOriginMs: 0,
            clockEpochId: "clock",
            data: { resumed: false },
          },
        ],
      }),
    ).toBe(true);
  });

  it("turns a durable orphan active trial into invalid interrupted evidence", () => {
    const active: ModuleCheckpoint = {
      ...checkpoint(),
      activeTrialId: "active-trial",
      state: {
        activeTrial: {
          trialId: "active-trial",
          trialIndex: 0,
          phase: "formal",
          activePhase: "waiting",
          logicalItemId: "formal-0",
          condition: { phase: "formal", task: "simple-reaction" },
          stimulus: { symbol: "circle" },
        },
      },
    };
    const recovered = recoverOrphanActiveTrial({
      checkpoint: active,
      sessionId: "session",
      moduleId: "simple-reaction",
      assignment,
      contextBeforeId: "pre",
    });
    expect(recovered.recovered).toBe(true);
    expect(recovered.trials[0]).toMatchObject({
      id: "active-trial",
      valid: false,
      interrupted: true,
      quality: ["module-interrupted", "orphan-active-trial"],
    });
    expect(recovered.events[0]).toMatchObject({
      type: "trial_interrupted",
      trialId: "active-trial",
      data: { reason: "reload", activePhase: "waiting" },
    });
  });

  it("does not duplicate an active id already represented by a trial", () => {
    const first = recoverOrphanActiveTrial({
      checkpoint: {
        ...checkpoint(),
        activeTrialId: "done",
        trials: [
          {
            id: "done",
            sessionId: "session",
            moduleId: "simple-reaction",
            protocolVersion: "0.1.1",
            formId: assignment.formId,
            rngSeed: assignment.rngSeed,
            trialIndex: 0,
            condition: {},
            stimulus: {},
            response: {},
            timing: {},
            quality: [],
            contextBeforeId: "pre",
            valid: true,
          },
        ],
        state: {
          activeTrial: {
            trialId: "done",
            trialIndex: 0,
            phase: "formal",
            activePhase: "ready",
            logicalItemId: "formal-0",
            condition: {},
            stimulus: {},
          },
        },
      },
      sessionId: "session",
      moduleId: "simple-reaction",
      assignment,
      contextBeforeId: "pre",
    });
    expect(first.recovered).toBe(false);
    expect(first.trials).toHaveLength(1);
    expect(first.events).toHaveLength(0);
  });

  it("recovers a legacy typing activePrompt even without activeTrial state", () => {
    const typingAssignment: ProtocolAssignment = {
      ...assignment,
      moduleId: "typing-formation",
    };
    const recovered = recoverOrphanActiveTrial({
      checkpoint: {
        ...checkpoint(),
        moduleId: "typing-formation",
        activeTrialId: "typing-draft",
        state: {
          activePrompt: {
            promptIndex: 1,
            promptId: "self-process",
            trialId: "typing-draft",
            draft: "尚未完成的合成草稿",
            elapsedActiveMs: 1200,
          },
        },
      },
      sessionId: "session",
      moduleId: "typing-formation",
      assignment: typingAssignment,
      contextBeforeId: "pre",
    });
    expect(recovered.recovered).toBe(true);
    expect(recovered.trials[0]).toMatchObject({
      id: "typing-draft",
      moduleId: "typing-formation",
      trialIndex: 1,
      valid: false,
      response: {
        interrupted: true,
        draft: "尚未完成的合成草稿",
      },
    });
  });
});
