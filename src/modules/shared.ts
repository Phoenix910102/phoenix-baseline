import {
  PROTOCOL_VERSION,
  type AudioArtifact,
  type DeviceProfile,
  type InputProfile,
  type ModuleCheckpoint,
  type ModuleId,
  type ModuleResult,
  type ProtocolAssignment,
  type QualityFlag,
  type TrialEvent,
  type TrialRecord,
} from "../types";
import { makeEvent } from "../lib/time";

export type ModuleExecutionProps = {
  sessionId: string;
  runId: string;
  assignment: ProtocolAssignment;
  inputProfile: InputProfile;
  deviceProfile: DeviceProfile;
  contextBeforeId: string;
  checkpoint?: ModuleCheckpoint;
  onCheckpoint: (
    checkpoint: ModuleCheckpoint,
    audioArtifacts?: AudioArtifact[],
  ) => Promise<void>;
  onComplete: (result: ModuleResult) => void;
  onExit: (checkpoint?: ModuleCheckpoint) => Promise<void> | void;
  onQualityFlag: (flag: QualityFlag) => void;
};

export const trialBase = (options: {
  id?: string;
  sessionId: string;
  moduleId: ModuleId;
  assignment: ProtocolAssignment;
  trialIndex: number;
  condition?: Record<string, unknown>;
  stimulus?: Record<string, unknown>;
  response?: Record<string, unknown>;
  timing?: TrialRecord["timing"];
  quality?: string[];
  contextBeforeId: string;
  valid?: boolean;
}): TrialRecord => ({
  id: options.id ?? crypto.randomUUID(),
  sessionId: options.sessionId,
  moduleId: options.moduleId,
  protocolVersion: PROTOCOL_VERSION,
  formId: options.assignment.formId,
  rngSeed: options.assignment.rngSeed,
  trialIndex: options.trialIndex,
  condition: options.condition ?? {},
  stimulus: options.stimulus ?? {},
  response: options.response ?? {},
  timing: options.timing ?? {},
  quality: options.quality ?? [],
  contextBeforeId: options.contextBeforeId,
  valid: options.valid ?? true,
});

export const checkpointOf = (options: {
  moduleId: ModuleId;
  runId: string;
  startedAt: string;
  nextTrialIndex: number;
  contextBeforeIds: string[];
  trials: TrialRecord[];
  events: TrialEvent[];
  artifacts?: ModuleCheckpoint["artifacts"];
  state: Record<string, unknown>;
  activeTrialId?: string;
  status?: ModuleCheckpoint["status"];
  pendingResult?: ModuleResult;
}): ModuleCheckpoint => ({
  moduleId: options.moduleId,
  runId: options.runId,
  status: options.status ?? "in-progress",
  startedAt: options.startedAt,
  updatedAt: new Date().toISOString(),
  nextTrialIndex: options.nextTrialIndex,
  activeTrialId: options.activeTrialId,
  contextBeforeIds: options.contextBeforeIds,
  trials: options.trials,
  events: options.events,
  artifacts: options.artifacts ?? [],
  state: options.state,
  pendingResult: options.pendingResult,
});

export const uniqueContextIds = (
  checkpoint: ModuleCheckpoint | undefined,
  current: string,
) => Array.from(new Set([...(checkpoint?.contextBeforeIds ?? []), current]));

export type ActiveTrialDescriptor = {
  trialId: string;
  trialIndex: number;
  phase: "setup" | "practice" | "formal";
  activePhase: string;
  logicalItemId: string;
  condition: Record<string, unknown>;
  stimulus: Record<string, unknown>;
  response?: Record<string, unknown>;
  timing?: TrialRecord["timing"];
};

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

export const restoredNonNegativeCount = (value: unknown) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(0, Math.floor(numeric)) : 0;
};

export const checkpointWasActuallyStarted = (
  checkpoint: ModuleCheckpoint | undefined,
) =>
  Boolean(
    checkpoint &&
      (checkpoint.activeTrialId ||
        checkpoint.trials.length ||
        checkpoint.events.length ||
        checkpoint.status === "interrupted" ||
        record(checkpoint.state.activeTrial) ||
        record(checkpoint.state.activePrompt)),
  );

export const activeTrialDescriptor = (
  checkpoint: ModuleCheckpoint | undefined,
): ActiveTrialDescriptor | null => {
  if (!checkpoint) return null;
  const explicit = record(checkpoint.state.activeTrial);
  const activePrompt = record(checkpoint.state.activePrompt);
  const trialId =
    checkpoint.activeTrialId ??
    (typeof activePrompt?.trialId === "string" ? activePrompt.trialId : null);
  if (!trialId) return null;
  const source =
    explicit ??
    (checkpoint.moduleId === "typing-formation" && activePrompt
      ? {
          trialIndex: activePrompt.promptIndex,
          phase: "formal",
          activePhase: "write",
          logicalItemId: activePrompt.promptId,
          condition: {
            phase: "formal",
            promptId: activePrompt.promptId,
          },
          stimulus: { promptId: activePrompt.promptId },
          response: { ...activePrompt },
        }
      : null);
  if (!source) return null;
  const phase = source.phase;
  return {
    trialId,
    trialIndex:
      typeof source.trialIndex === "number" &&
      Number.isInteger(source.trialIndex) &&
      source.trialIndex >= 0
        ? source.trialIndex
        : checkpoint.nextTrialIndex,
    phase:
      phase === "setup" || phase === "practice" || phase === "formal"
        ? phase
        : "formal",
    activePhase:
      typeof source.activePhase === "string"
        ? source.activePhase
        : "unknown",
    logicalItemId:
      typeof source.logicalItemId === "string"
        ? source.logicalItemId
        : trialId,
    condition: record(source.condition) ?? {},
    stimulus: record(source.stimulus) ?? {},
    response: record(source.response) ?? undefined,
    timing: (record(source.timing) ?? {}) as TrialRecord["timing"],
  };
};

export const isRecoveredInterruptedTrial = (trial: TrialRecord) =>
  trial.quality.includes("orphan-active-trial");

/**
 * A checkpoint may have durably announced an active trial but not yet have a
 * completed TrialRecord. Preserve that attempt as invalid before the logical
 * item is presented again; otherwise reload silently erases an interruption.
 */
export const recoverOrphanActiveTrial = (options: {
  checkpoint: ModuleCheckpoint | undefined;
  sessionId: string;
  moduleId: ModuleId;
  assignment: ProtocolAssignment;
  contextBeforeId: string;
}): {
  trials: TrialRecord[];
  events: TrialEvent[];
  recovered: boolean;
  descriptor: ActiveTrialDescriptor | null;
} => {
  const trials = [...(options.checkpoint?.trials ?? [])];
  const events = [...(options.checkpoint?.events ?? [])];
  const descriptor = activeTrialDescriptor(options.checkpoint);
  if (
    !descriptor ||
    trials.some((trial) => trial.id === descriptor.trialId)
  )
    return { trials, events, recovered: false, descriptor };

  const interrupted = {
    ...trialBase({
      id: descriptor.trialId,
      sessionId: options.sessionId,
      moduleId: options.moduleId,
      assignment: options.assignment,
      trialIndex: descriptor.trialIndex,
      contextBeforeId: options.contextBeforeId,
      condition: descriptor.condition,
      stimulus: descriptor.stimulus,
      response: {
        ...(descriptor.response ?? {}),
        interrupted: true,
      },
      timing: descriptor.timing,
      quality: ["module-interrupted", "orphan-active-trial"],
      valid: false,
    }),
    interrupted: true,
    interruptionReason: "reload",
    activePhase: descriptor.activePhase,
  };
  const event = makeEvent(
    options.sessionId,
    options.moduleId,
    descriptor.trialIndex,
    "trial_interrupted",
    {
      logicalItemId: descriptor.logicalItemId,
      activePhase: descriptor.activePhase,
      reason: "reload",
    },
    { trialId: descriptor.trialId, phase: descriptor.phase },
  );
  return {
    trials: [...trials, interrupted],
    events: [...events, event],
    recovered: true,
    descriptor,
  };
};
