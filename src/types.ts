import { z } from "zod";

export const APP_VERSION = "0.1.1";
export const PROTOCOL_VERSION = "0.1.1";
export const SCHEMA_VERSION = "0.2.0";
export const ITEM_BANK_VERSION = "0.1.1";
export const RANDOMIZATION_VERSION = "xmur3-mulberry32-v1";
export const SERVICE_WORKER_VERSION = "0.1.1";

export const ModuleIdSchema = z.enum([
  "simple-reaction",
  "choice-inhibition",
  "visual-memory",
  "typing-formation",
  "spoken-expression",
]);
export type ModuleId = z.infer<typeof ModuleIdSchema>;

export const InputModalitySchema = z.enum(["keyboard", "pointer"]);
export type InputModality = z.infer<typeof InputModalitySchema>;

export const InputProfileSchema = z.object({
  modality: InputModalitySchema,
  preferredHand: z.enum(["left", "right", "both", "unspecified"]),
  keyboardLayout: z.string(),
});
export type InputProfile = z.infer<typeof InputProfileSchema>;

export const DeviceProfileSchema = z.object({
  id: z.string(),
  capturedAt: z.string(),
  browser: z.string(),
  os: z.string(),
  userAgent: z.string(),
  screenWidth: z.number().nonnegative(),
  screenHeight: z.number().nonnegative(),
  devicePixelRatio: z.number().positive(),
  estimatedRefreshHz: z.number().positive().nullable(),
  refreshEstimateMethod: z.literal("raf-median-v1").nullable().optional(),
  refreshSampleCount: z.number().int().nonnegative().optional(),
  inputProfile: InputProfileSchema,
});
export type DeviceProfile = z.infer<typeof DeviceProfileSchema>;

export const ClockStampSchema = z.object({
  wallTime: z.string(),
  monotonicMs: z.number(),
  timeOriginMs: z.number(),
  clockEpochId: z.string(),
  eventTimestampMs: z.number().optional(),
  frameIndex: z.number().int().nonnegative().optional(),
});
export type ClockStamp = z.infer<typeof ClockStampSchema>;

export const QualityFlagSchema = z
  .object({
    id: z.string(),
    code: z.string(),
    severity: z.enum(["info", "warning", "invalidating"]),
    message: z.string(),
    moduleId: ModuleIdSchema.optional(),
    trialId: z.string().optional(),
    startedAtMonotonicMs: z.number().optional(),
    endedAtMonotonicMs: z.number().optional(),
  })
  .extend(ClockStampSchema.shape);
export type QualityFlag = z.infer<typeof QualityFlagSchema>;

const ScaleSchema = z.number().min(0).max(10);

export const SessionContextSnapshotSchema = z
  .object({
    id: z.string(),
    kind: z.literal("session"),
    capturedAt: z.string(),
    sleepHours: z.number().min(0).max(24),
    wakeAt: z.string().nullable(),
    lastMealAt: z.string().nullable(),
    medicationTaken: z.boolean(),
    medicationAt: z.string().nullable(),
    caffeine: z.string(),
    energy: ScaleSchema,
    stress: ScaleSchema,
    pain: ScaleSchema,
    heatDiscomfort: ScaleSchema,
    environment: z.string(),
    notes: z.string().max(1000),
    timestampQuality: z.enum(["full", "legacy-time-only"]),
    legacyTimeOfDay: z
      .object({
        wakeTime: z.string().optional(),
        lastMealTime: z.string().optional(),
        medicationTime: z.string().optional(),
      })
      .optional(),
    minutesSinceWake: z.number().nullable(),
    minutesSinceMeal: z.number().nullable(),
    minutesSinceMedication: z.number().nullable(),
  })
  .extend(ClockStampSchema.shape);
export type SessionContextSnapshot = z.infer<
  typeof SessionContextSnapshotSchema
>;

export const ModulePreSnapshotSchema = z
  .object({
    id: z.string(),
    kind: z.literal("module-pre"),
    sessionId: z.string(),
    moduleId: ModuleIdSchema,
    runId: z.string(),
    segmentId: z.string(),
    reason: z.enum(["start", "resume"]),
    capturedAt: z.string(),
    energy: ScaleSchema,
    stress: ScaleSchema,
    pain: ScaleSchema,
    heatDiscomfort: ScaleSchema,
    distraction: ScaleSchema,
    notes: z.string().max(500),
    minutesSinceWake: z.number().nullable(),
    minutesSinceMeal: z.number().nullable(),
    minutesSinceMedication: z.number().nullable(),
  })
  .extend(ClockStampSchema.shape);
export type ModulePreSnapshot = z.infer<typeof ModulePreSnapshotSchema>;

export const ModulePostSnapshotSchema = z
  .object({
    id: z.string(),
    kind: z.literal("module-post"),
    sessionId: z.string(),
    moduleId: ModuleIdSchema,
    runId: z.string(),
    segmentId: z.string(),
    capturedAt: z.string(),
    fatigue: ScaleSchema,
    effort: ScaleSchema,
    distraction: ScaleSchema,
    discomfort: ScaleSchema,
    notes: z.string().max(500),
    minutesSinceWake: z.number().nullable(),
    minutesSinceMeal: z.number().nullable(),
    minutesSinceMedication: z.number().nullable(),
  })
  .extend(ClockStampSchema.shape);
export type ModulePostSnapshot = z.infer<typeof ModulePostSnapshotSchema>;

export const ContextSnapshotSchema = z.discriminatedUnion("kind", [
  SessionContextSnapshotSchema,
  ModulePreSnapshotSchema,
  ModulePostSnapshotSchema,
]);
export type ContextSnapshot = z.infer<typeof ContextSnapshotSchema>;

export const TrialEventTypeSchema = z.enum([
  "module_started",
  "stimulus_requested",
  "stimulus_presented",
  "response",
  "input_modality_mismatch",
  "key_repeat_ignored",
  "premature_response",
  "missed_response",
  "correct_inhibition",
  "omission",
  "answer",
  "focus",
  "blur",
  "key_timing",
  "before_input",
  "input_delta",
  "composition_start",
  "composition_update",
  "composition_end",
  "paste",
  "answer_complete",
  "noise_calibration",
  "recording_start",
  "prompt_revealed",
  "recording_stop",
  "recording_skipped",
  "recording_interrupted",
  "microphone_denied",
  "voice_activity_unavailable",
  "self_rating",
  "frame_drop",
  "long_task",
  "checkpoint",
  "trial_interrupted",
  "legacy",
]);
export type TrialEventType = z.infer<typeof TrialEventTypeSchema>;

export type TrialEventDataMap = {
  module_started: { resumed: boolean };
  stimulus_requested: { stimulus: string; foreperiodMs?: number };
  stimulus_presented: {
    stimulus: string;
    requestedAtMonotonicMs: number;
    presentationFrameMs: number;
    estimatedRefreshHz: number | null;
    practice?: boolean;
  };
  response: {
    response: string;
    reactionMs?: number | null;
    inputModality?: InputModality;
    pointerType?: string;
    key?: string;
    correct?: boolean;
    practice?: boolean;
  };
  input_modality_mismatch: {
    expected: InputModality;
    received: InputModality;
    pointerType?: string;
    key?: string;
  };
  key_repeat_ignored: { key: string; code: string };
  premature_response: {
    inputModality: InputModality;
    pointerType?: string;
    key?: string;
    replacementRequired: true;
    practice?: boolean;
  };
  missed_response: { stimulus: string; practice?: boolean };
  correct_inhibition: { stimulus: "nogo" };
  omission: { stimulus: "left" | "right" };
  answer: Record<string, unknown>;
  focus: Record<string, never>;
  blur: Record<string, never>;
  key_timing: {
    intervalMs: number | null;
    key: string;
    code: string;
    repeat: boolean;
    composing: boolean;
  };
  before_input: {
    inputType: string;
    data: string | null;
    valueBefore: string;
    selectionStart: number | null;
    selectionEnd: number | null;
  };
  input_delta: {
    inputType: string;
    data: string | null;
    deletedText: string;
    insertedText: string;
    valueBefore: string;
    valueAfter: string;
    selectionBefore: [number | null, number | null];
    selectionAfter: [number | null, number | null];
  };
  composition_start: Record<string, never>;
  composition_update: { data: string };
  composition_end: { data: string };
  paste: { length: number };
  answer_complete: Record<string, unknown>;
  noise_calibration: { noiseFloorRms: number; thresholdRms: number };
  recording_start: Record<string, unknown>;
  prompt_revealed: { promptId: string };
  recording_stop: { durationMs: number };
  recording_skipped: { promptId: string };
  recording_interrupted: { promptId: string };
  microphone_denied: { message: string };
  voice_activity_unavailable: Record<string, never>;
  self_rating: { promptId: string; effort: number; thoughtGap: number };
  frame_drop: {
    intervalMs: number;
    expectedFrameMs: number;
    droppedFrames?: number;
  };
  long_task: { durationMs: number; startTimeMs: number };
  checkpoint: { nextTrialIndex: number };
  trial_interrupted: {
    logicalItemId: string;
    activePhase: string;
    reason: "user-exit" | "reload" | "capture-ended";
  };
  legacy: { originalType: string; originalData: Record<string, unknown> };
};

export type TrialEvent<K extends TrialEventType = TrialEventType> = {
  id: string;
  sessionId: string;
  moduleId: ModuleId;
  trialIndex: number;
  trialId?: string;
  phase: "setup" | "practice" | "formal";
  eventSchemaVersion: "1.0.0";
  type: K;
  data: TrialEventDataMap[K];
} & ClockStamp;

const TrialEventDataSchemas: Record<TrialEventType, z.ZodType> = {
  module_started: z.object({ resumed: z.boolean() }).strict(),
  stimulus_requested: z
    .object({ stimulus: z.string(), foreperiodMs: z.number().optional() })
    .strict(),
  stimulus_presented: z
    .object({
      stimulus: z.string(),
      requestedAtMonotonicMs: z.number(),
      presentationFrameMs: z.number(),
      estimatedRefreshHz: z.number().nullable(),
      practice: z.boolean().optional(),
    })
    .strict(),
  response: z
    .object({
      response: z.string(),
      reactionMs: z.number().nullable().optional(),
      inputModality: InputModalitySchema.optional(),
      pointerType: z.string().optional(),
      key: z.string().optional(),
      correct: z.boolean().optional(),
      practice: z.boolean().optional(),
    })
    .strict(),
  input_modality_mismatch: z
    .object({
      expected: InputModalitySchema,
      received: InputModalitySchema,
      pointerType: z.string().optional(),
      key: z.string().optional(),
    })
    .strict(),
  key_repeat_ignored: z
    .object({ key: z.string(), code: z.string() })
    .strict(),
  premature_response: z
    .object({
      inputModality: InputModalitySchema,
      pointerType: z.string().optional(),
      key: z.string().optional(),
      replacementRequired: z.literal(true),
      practice: z.boolean().optional(),
    })
    .strict(),
  missed_response: z
    .object({ stimulus: z.string(), practice: z.boolean().optional() })
    .strict(),
  correct_inhibition: z.object({ stimulus: z.literal("nogo") }).strict(),
  omission: z.object({ stimulus: z.enum(["left", "right"]) }).strict(),
  answer: z
    .object({
      direction: z.enum(["forward", "backward"]),
      length: z.number().int().positive(),
      expected: z.string(),
      answer: z.string(),
      correct: z.boolean(),
      answerMs: z.number().nonnegative(),
    })
    .strict(),
  focus: z.object({}).strict(),
  blur: z.object({}).strict(),
  key_timing: z
    .object({
      intervalMs: z.number().nullable(),
      key: z.string(),
      code: z.string(),
      repeat: z.boolean(),
      composing: z.boolean(),
    })
    .strict(),
  before_input: z
    .object({
      inputType: z.string(),
      data: z.string().nullable(),
      valueBefore: z.string(),
      selectionStart: z.number().nullable(),
      selectionEnd: z.number().nullable(),
    })
    .strict(),
  input_delta: z
    .object({
      inputType: z.string(),
      data: z.string().nullable(),
      deletedText: z.string(),
      insertedText: z.string(),
      valueBefore: z.string(),
      valueAfter: z.string(),
      selectionBefore: z.tuple([z.number().nullable(), z.number().nullable()]),
      selectionAfter: z.tuple([z.number().nullable(), z.number().nullable()]),
    })
    .strict(),
  composition_start: z.object({}).strict(),
  composition_update: z.object({ data: z.string() }).strict(),
  composition_end: z.object({ data: z.string() }).strict(),
  paste: z.object({ length: z.number().int().nonnegative() }).strict(),
  answer_complete: z
    .object({
      promptId: z.string(),
      promptType: z.string(),
      durationMs: z.number().nonnegative(),
      answerLength: z.number().int().nonnegative(),
      firstCommittedInputMs: z.number().nullable(),
    })
    .strict(),
  noise_calibration: z
    .object({ noiseFloorRms: z.number(), thresholdRms: z.number() })
    .strict(),
  recording_start: z
    .object({
      promptId: z.string(),
      calibrationMs: z.number().nonnegative(),
      vadClassification: z.literal("candidate-only"),
      mimeType: z.string().nullable(),
    })
    .strict(),
  prompt_revealed: z.object({ promptId: z.string() }).strict(),
  recording_stop: z.object({ durationMs: z.number().nonnegative() }).strict(),
  recording_skipped: z.object({ promptId: z.string() }).strict(),
  recording_interrupted: z.object({ promptId: z.string() }).strict(),
  microphone_denied: z.object({ message: z.string() }).strict(),
  voice_activity_unavailable: z.object({}).strict(),
  self_rating: z
    .object({
      promptId: z.string(),
      effort: ScaleSchema,
      thoughtGap: ScaleSchema,
    })
    .strict(),
  frame_drop: z
    .object({
      intervalMs: z.number(),
      expectedFrameMs: z.number(),
      droppedFrames: z.number().int().positive().optional(),
    })
    .strict(),
  long_task: z
    .object({ durationMs: z.number(), startTimeMs: z.number() })
    .strict(),
  checkpoint: z.object({ nextTrialIndex: z.number().int().nonnegative() }).strict(),
  trial_interrupted: z
    .object({
      logicalItemId: z.string(),
      activePhase: z.string(),
      reason: z.enum(["user-exit", "reload", "capture-ended"]),
    })
    .strict(),
  legacy: z
    .object({
      originalType: z.string(),
      originalData: z.record(z.string(), z.unknown()),
    })
    .strict(),
};

const allowedEventModules: Partial<Record<TrialEventType, ModuleId[]>> = {
  stimulus_requested: ["simple-reaction", "choice-inhibition"],
  stimulus_presented: ["simple-reaction", "choice-inhibition"],
  response: ["simple-reaction", "choice-inhibition"],
  input_modality_mismatch: ["simple-reaction", "choice-inhibition"],
  key_repeat_ignored: ["simple-reaction", "choice-inhibition"],
  premature_response: ["simple-reaction", "choice-inhibition"],
  missed_response: ["simple-reaction"],
  correct_inhibition: ["choice-inhibition"],
  omission: ["choice-inhibition"],
  answer: ["visual-memory"],
  focus: ["typing-formation"],
  blur: ["typing-formation"],
  key_timing: ["typing-formation"],
  before_input: ["typing-formation"],
  input_delta: ["typing-formation"],
  composition_start: ["typing-formation"],
  composition_update: ["typing-formation"],
  composition_end: ["typing-formation"],
  paste: ["typing-formation"],
  answer_complete: ["typing-formation"],
  noise_calibration: ["spoken-expression"],
  recording_start: ["spoken-expression"],
  prompt_revealed: ["typing-formation", "spoken-expression"],
  recording_stop: ["spoken-expression"],
  recording_skipped: ["spoken-expression"],
  recording_interrupted: ["spoken-expression"],
  microphone_denied: ["spoken-expression"],
  voice_activity_unavailable: ["spoken-expression"],
  self_rating: ["spoken-expression"],
};

export const TrialEventSchema = z
  .object({
    id: z.string(),
    sessionId: z.string(),
    moduleId: ModuleIdSchema,
    trialIndex: z.number().int().nonnegative(),
    trialId: z.string().optional(),
    phase: z.enum(["setup", "practice", "formal"]),
    eventSchemaVersion: z.literal("1.0.0"),
    type: TrialEventTypeSchema,
    data: z.record(z.string(), z.unknown()),
  })
  .extend(ClockStampSchema.shape)
  .superRefine((event, context) => {
    const payload = TrialEventDataSchemas[event.type].safeParse(event.data);
    if (!payload.success)
      context.addIssue({
        code: "custom",
        path: ["data"],
        message: `Payload does not match ${event.type}.`,
      });
    const allowed = allowedEventModules[event.type];
    if (allowed && !allowed.includes(event.moduleId))
      context.addIssue({
        code: "custom",
        path: ["moduleId"],
        message: `${event.type} is not valid for ${event.moduleId}.`,
      });
  });

export const TrialTimingSchema = z.object({
  foreperiodMs: z.number().optional(),
  stimulusRequestedMs: z.number().optional(),
  presentationFrameMs: z.number().optional(),
  presentationCommitMs: z.number().optional(),
  nextFrameMs: z.number().optional(),
  presentedAtMonotonicMs: z.number().optional(),
  responseAtMonotonicMs: z.number().optional(),
  eventTimestampMs: z.number().optional(),
  dispatchDelayMs: z.number().optional(),
  reactionMs: z.number().nullable().optional(),
  frameIndex: z.number().int().nonnegative().optional(),
  estimatedRefreshHz: z.number().positive().nullable().optional(),
});
export type TrialTiming = z.infer<typeof TrialTimingSchema>;

export const TrialRecordSchema = z
  .object({
    id: z.string(),
    sessionId: z.string(),
    moduleId: ModuleIdSchema,
    protocolVersion: z.string(),
    formId: z.string(),
    rngSeed: z.string().nullable(),
    trialIndex: z.number().int().nonnegative(),
    condition: z.record(z.string(), z.unknown()),
    stimulus: z.record(z.string(), z.unknown()),
    response: z.record(z.string(), z.unknown()),
    timing: TrialTimingSchema,
    quality: z.array(z.string()),
    contextBeforeId: z.string(),
    contextAfterId: z.string().optional(),
    valid: z.boolean(),
  })
  .passthrough();
export type TrialRecord = z.infer<typeof TrialRecordSchema>;

export const ProtocolAssignmentSchema = z.object({
  moduleId: ModuleIdSchema,
  formId: z.string(),
    rngSeed: z.string().nullable(),
  itemBankVersion: z.string(),
  randomizationAlgorithmVersion: z.string(),
  conditionOrder: z.array(z.string()),
  reproducible: z.boolean(),
});
export type ProtocolAssignment = z.infer<typeof ProtocolAssignmentSchema>;

export const AudioArtifactMetadataSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  moduleId: z.literal("spoken-expression"),
  trialId: z.string(),
  promptId: z.string(),
  status: z.enum([
    "recorded",
    "skipped",
    "denied",
    "interrupted",
    "unsupported",
    "recording-error",
    "storage-error",
  ]),
  mimeType: z.string().nullable(),
  createdAt: z.string(),
  fileName: z.string().nullable(),
  deviceId: z.string().nullable(),
  microphoneLabel: z.string().nullable(),
  sampleRate: z.number().nullable(),
  channelCount: z.number().nullable(),
  codec: z.string().nullable(),
  noiseFloorRms: z.number().nullable(),
  vadThresholdRms: z.number().nullable(),
  clippingRatio: z.number().nullable(),
  peakRms: z.number().nullable(),
  calibrationSampleCount: z.number().int().nonnegative(),
  durationMs: z.number().nonnegative().nullable(),
  echoCancellation: z.boolean().nullable(),
  noiseSuppression: z.boolean().nullable(),
  autoGainControl: z.boolean().nullable(),
});
export type AudioArtifactMetadata = z.infer<
  typeof AudioArtifactMetadataSchema
>;
export type AudioArtifact = AudioArtifactMetadata & { blob: Blob };

export const ModuleResultSchema = z.object({
  moduleId: ModuleIdSchema,
  runId: z.string(),
  startedAt: z.string(),
  completedAt: z.string(),
  randomization: ProtocolAssignmentSchema,
  preSnapshotIds: z.array(z.string()),
  postSnapshotId: z.string().nullable(),
  contextBeforeIds: z.array(z.string()),
  contextAfterId: z.string().optional(),
  trials: z.array(TrialRecordSchema),
  events: z.array(TrialEventSchema),
  artifacts: z.array(AudioArtifactMetadataSchema),
  summary: z.record(
    z.string(),
    z.union([z.string(), z.number(), z.boolean(), z.null()]),
  ),
});
export type ModuleResult = z.infer<typeof ModuleResultSchema> & {
  events: TrialEvent[];
};

export const ModuleCheckpointSchema = z
  .object({
    moduleId: ModuleIdSchema,
    runId: z.string(),
    status: z.enum(["in-progress", "interrupted", "awaiting-post"]),
    startedAt: z.string(),
    updatedAt: z.string(),
    nextTrialIndex: z.number().int().nonnegative(),
    activeTrialId: z.string().optional(),
    contextBeforeIds: z.array(z.string()),
    trials: z.array(TrialRecordSchema),
    events: z.array(TrialEventSchema),
    artifacts: z.array(AudioArtifactMetadataSchema),
    state: z.record(z.string(), z.unknown()),
    pendingResult: z.lazy(() => ModuleResultSchema).optional(),
  })
  .superRefine((checkpoint, context) => {
    if (checkpoint.status === "awaiting-post" && !checkpoint.pendingResult)
      context.addIssue({
        code: "custom",
        path: ["pendingResult"],
        message: "awaiting-post checkpoint requires pendingResult.",
      });
    if (checkpoint.status !== "awaiting-post" && checkpoint.pendingResult)
      context.addIssue({
        code: "custom",
        path: ["pendingResult"],
        message: `${checkpoint.status} checkpoint cannot carry pendingResult.`,
      });
    if (
      checkpoint.pendingResult &&
      (checkpoint.pendingResult.moduleId !== checkpoint.moduleId ||
        checkpoint.pendingResult.runId !== checkpoint.runId)
    )
      context.addIssue({
        code: "custom",
        path: ["pendingResult"],
        message: "pendingResult must match checkpoint moduleId and runId.",
      });
  });
export type ModuleCheckpoint = z.infer<typeof ModuleCheckpointSchema> & {
  events: TrialEvent[];
};

export const SessionManifestSchema = z.object({
  sessionId: z.string(),
  appVersion: z.string(),
  schemaVersion: z.string(),
  protocolVersion: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  timezone: z.string(),
  locale: z.string(),
  userAgent: z.string(),
  revision: z.number().int().nonnegative(),
  rootRngSeed: z.string().nullable(),
  clockEpochId: z.string(),
  timeOriginMs: z.number(),
  flow: z.enum(["full", "single"]),
  requestedModules: z.array(ModuleIdSchema),
  completedModules: z.array(ModuleIdSchema),
  assignments: z.partialRecord(ModuleIdSchema, ProtocolAssignmentSchema),
  consent: z.object({
    nonDiagnosticAccepted: z.boolean(),
    localDataAccepted: z.boolean(),
    acceptedAt: z.string(),
  }),
});
export type SessionManifest = z.infer<typeof SessionManifestSchema>;

export const MetricUnitSchema = z.enum([
  "ms",
  "count",
  "percent",
  "rating-0-10",
  "digit-span",
  "trial",
  "characters-per-minute",
  "ratio",
]);
export type MetricUnit = z.infer<typeof MetricUnitSchema>;

export const DerivedMetricSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  moduleId: ModuleIdSchema,
  metricKey: z.string(),
  constructId: z.string(),
  label: z.string(),
  value: z.number(),
  unit: MetricUnitSchema,
  sourceTrialIds: z.array(z.string()),
  denominatorTrialIds: z.array(z.string()),
  sourceEventIds: z.array(z.string()),
  algorithmVersion: z.string(),
  algorithmParameters: z.record(
    z.string(),
    z.union([z.string(), z.number(), z.boolean(), z.null()]),
  ),
}).superRefine((metric, context) => {
  if (metric.metricKey.startsWith("legacy.")) return;
  const expected = metric.metricKey.endsWith("Ms")
    ? "ms"
    : metric.metricKey.endsWith("Percent")
      ? "percent"
      : metric.metricKey.includes("CharactersPerMinute")
        ? "characters-per-minute"
        : metric.metricKey.includes("BestLength")
          ? "digit-span"
          : metric.metricKey.startsWith("average")
            ? "rating-0-10"
            : null;
  if (expected && metric.unit !== expected)
    context.addIssue({
      code: "custom",
      path: ["unit"],
      message: `${metric.metricKey} requires unit ${expected}.`,
    });
});
export type DerivedMetric = z.infer<typeof DerivedMetricSchema>;

export const EvidenceClaimSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  moduleId: ModuleIdSchema.optional(),
  constructId: z.string(),
  statement: z.string(),
  strength: z.enum([
    "insufficient",
    "descriptive",
    "repeated",
    "experimental",
  ]),
  metricIds: z.array(z.string()),
  limitations: z.array(z.string()),
  generatedAt: z.string(),
});
export type EvidenceClaim = z.infer<typeof EvidenceClaimSchema>;

export const ProtocolDefinitionSchema = z.object({
  id: ModuleIdSchema,
  version: z.string(),
  name: z.string(),
  shortName: z.string(),
  durationMinutes: z.number().positive(),
  construct: z.string(),
  procedure: z.string(),
  confounds: z.array(z.string()),
  minimumEvidence: z.string(),
  canConclude: z.string(),
  cannotConclude: z.string(),
});
export type ProtocolDefinition = z.infer<typeof ProtocolDefinitionSchema>;

export const BuildInfoSchema = z.object({
  appVersion: z.string(),
  gitCommit: z.string().nullable(),
  schemaVersion: z.string(),
  protocolVersion: z.string(),
  serviceWorkerVersion: z.string(),
});
export type BuildInfo = z.infer<typeof BuildInfoSchema>;

export const MigrationRecordSchema = z.object({
  fromSchemaVersion: z.string(),
  toSchemaVersion: z.string(),
  migratedAt: z.string(),
  notes: z.array(z.string()),
});
export type MigrationRecord = z.infer<typeof MigrationRecordSchema>;

export const AssessmentSessionSchema = z
  .object({
    manifest: SessionManifestSchema,
    build: BuildInfoSchema,
    protocolSnapshot: z.array(ProtocolDefinitionSchema),
    migrationHistory: z.array(MigrationRecordSchema),
    context: SessionContextSnapshotSchema.optional(),
    contexts: z.array(ContextSnapshotSchema),
    deviceProfile: DeviceProfileSchema,
    modules: z.partialRecord(ModuleIdSchema, ModuleResultSchema),
    checkpoints: z.partialRecord(ModuleIdSchema, ModuleCheckpointSchema),
    artifacts: z.array(AudioArtifactMetadataSchema),
    qualityFlags: z.array(QualityFlagSchema),
    metrics: z.array(DerivedMetricSchema),
    claims: z.array(EvidenceClaimSchema),
  })
  .superRefine((session, context) => {
    const sessionId = session.manifest.sessionId;
    const issue = (path: (string | number)[], message: string) =>
      context.addIssue({ code: "custom", path, message });
    const validatePayload = (
      moduleId: ModuleId,
      runId: string,
      trials: TrialRecord[],
      events: TrialEvent[],
      artifacts: AudioArtifactMetadata[],
      path: (string | number)[],
    ) => {
      const trialIds = new Set(trials.map((trial) => trial.id));
      trials.forEach((trial, index) => {
        if (trial.sessionId !== sessionId || trial.moduleId !== moduleId)
          issue(
            [...path, "trials", index],
            `trial must belong to session ${sessionId} and module ${moduleId}.`,
          );
      });
      events.forEach((event, index) => {
        if (event.sessionId !== sessionId || event.moduleId !== moduleId)
          issue(
            [...path, "events", index],
            `event must belong to session ${sessionId} and module ${moduleId}.`,
          );
      });
      artifacts.forEach((artifact, index) => {
        if (
          artifact.sessionId !== sessionId ||
          artifact.moduleId !== moduleId ||
          !trialIds.has(artifact.trialId)
        )
          issue(
            [...path, "artifacts", index],
            `artifact must belong to a trial in session ${sessionId} and module ${moduleId}.`,
          );
      });
      if (!runId) issue([...path, "runId"], "runId cannot be empty.");
    };

    for (const [key, assignment] of Object.entries(
      session.manifest.assignments,
    ))
      if (assignment && assignment.moduleId !== key)
        issue(
          ["manifest", "assignments", key],
          "assignment key must match moduleId.",
        );

    for (const [key, result] of Object.entries(session.modules)) {
      if (!result) continue;
      const moduleId = key as ModuleId;
      if (result.moduleId !== moduleId)
        issue(["modules", key, "moduleId"], "module key must match moduleId.");
      if (result.randomization.moduleId !== moduleId)
        issue(
          ["modules", key, "randomization", "moduleId"],
          "result randomization must match moduleId.",
        );
      validatePayload(
        moduleId,
        result.runId,
        result.trials,
        result.events,
        result.artifacts,
        ["modules", key],
      );
    }

    for (const [key, checkpoint] of Object.entries(session.checkpoints)) {
      if (!checkpoint) continue;
      const moduleId = key as ModuleId;
      if (checkpoint.moduleId !== moduleId)
        issue(
          ["checkpoints", key, "moduleId"],
          "checkpoint key must match moduleId.",
        );
      validatePayload(
        moduleId,
        checkpoint.runId,
        checkpoint.trials,
        checkpoint.events,
        checkpoint.artifacts,
        ["checkpoints", key],
      );
      if (checkpoint.pendingResult) {
        const pending = checkpoint.pendingResult;
        const sameIds = (left: { id: string }[], right: { id: string }[]) =>
          left.length === right.length &&
          left.every((item, index) => item.id === right[index]?.id);
        if (
          !sameIds(checkpoint.trials, pending.trials) ||
          !sameIds(checkpoint.events, pending.events) ||
          !sameIds(checkpoint.artifacts, pending.artifacts)
        )
          issue(
            ["checkpoints", key, "pendingResult"],
            "awaiting-post checkpoint and pendingResult payloads must match.",
          );
      }
    }

    session.contexts.forEach((snapshot, index) => {
      if (snapshot.kind !== "session" && snapshot.sessionId !== sessionId)
        issue(
          ["contexts", index, "sessionId"],
          "module snapshot must belong to the enclosing session.",
        );
    });

    session.manifest.completedModules.forEach((moduleId, index) => {
      if (!session.modules[moduleId])
        issue(
          ["manifest", "completedModules", index],
          "completed module must have a finalized module result.",
        );
    });

    const finalizedArtifacts = new Map(
      Object.values(session.modules)
        .filter((result): result is ModuleResult => Boolean(result))
        .flatMap((result) => result.artifacts)
        .map((artifact) => [artifact.id, artifact]),
    );
    session.artifacts.forEach((artifact, index) => {
      const finalized = finalizedArtifacts.get(artifact.id);
      if (
        !finalized ||
        artifact.sessionId !== sessionId ||
        finalized.trialId !== artifact.trialId ||
        finalized.status !== artifact.status
      )
        issue(
          ["artifacts", index],
          "session artifact must match a finalized module artifact.",
        );
    });
  });
export type AssessmentSession = z.infer<typeof AssessmentSessionSchema> & {
  modules: Partial<Record<ModuleId, ModuleResult>>;
  checkpoints: Partial<Record<ModuleId, ModuleCheckpoint>>;
};

export type ExportOptions = {
  includeKeystrokes: boolean;
  includeAudio: boolean;
};
