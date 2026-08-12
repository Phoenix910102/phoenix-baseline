import { z } from "zod";

export const PROTOCOL_VERSION = "0.1.0";
export const SCHEMA_VERSION = "0.1.0";

export const ModuleIdSchema = z.enum([
  "simple-reaction",
  "choice-inhibition",
  "visual-memory",
  "typing-formation",
  "spoken-expression",
]);
export type ModuleId = z.infer<typeof ModuleIdSchema>;

export const QualityFlagSchema = z.object({
  code: z.string(),
  severity: z.enum(["info", "warning", "invalidating"]),
  message: z.string(),
  moduleId: ModuleIdSchema.optional(),
  wallTime: z.string(),
  monotonicMs: z.number(),
});
export type QualityFlag = z.infer<typeof QualityFlagSchema>;

export const ContextSnapshotSchema = z.object({
  sleepHours: z.number().min(0).max(24),
  wakeTime: z.string(),
  lastMealTime: z.string(),
  medicationTaken: z.boolean(),
  medicationTime: z.string().optional(),
  caffeine: z.string(),
  energy: z.number().min(0).max(10),
  stress: z.number().min(0).max(10),
  pain: z.number().min(0).max(10),
  heatDiscomfort: z.number().min(0).max(10),
  environment: z.string(),
  notes: z.string().max(1000),
});
export type ContextSnapshot = z.infer<typeof ContextSnapshotSchema>;

export const TrialEventSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  moduleId: ModuleIdSchema,
  trialIndex: z.number().int().nonnegative(),
  type: z.string(),
  wallTime: z.string(),
  monotonicMs: z.number(),
  data: z.record(z.string(), z.unknown()),
});
export type TrialEvent = z.infer<typeof TrialEventSchema>;

export const ModuleResultSchema = z.object({
  moduleId: ModuleIdSchema,
  startedAt: z.string(),
  completedAt: z.string(),
  trials: z.array(z.record(z.string(), z.unknown())),
  events: z.array(TrialEventSchema),
  summary: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
});
export type ModuleResult = z.infer<typeof ModuleResultSchema>;

export const SessionManifestSchema = z.object({
  sessionId: z.string(),
  schemaVersion: z.string(),
  protocolVersion: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  timezone: z.string(),
  locale: z.string(),
  userAgent: z.string(),
  flow: z.enum(["full", "single"]),
  requestedModules: z.array(ModuleIdSchema),
  completedModules: z.array(ModuleIdSchema),
  consent: z.object({
    nonDiagnosticAccepted: z.boolean(),
    localDataAccepted: z.boolean(),
    acceptedAt: z.string(),
  }),
});
export type SessionManifest = z.infer<typeof SessionManifestSchema>;

export const DerivedMetricSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  moduleId: ModuleIdSchema,
  label: z.string(),
  value: z.number(),
  unit: z.string(),
  sourceTrialIds: z.array(z.string()),
  algorithmVersion: z.string(),
});
export type DerivedMetric = z.infer<typeof DerivedMetricSchema>;

export const EvidenceClaimSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  statement: z.string(),
  strength: z.enum(["insufficient", "descriptive", "repeated", "experimental"]),
  metricIds: z.array(z.string()),
  limitations: z.array(z.string()),
  generatedAt: z.string(),
});
export type EvidenceClaim = z.infer<typeof EvidenceClaimSchema>;

export const AssessmentSessionSchema = z.object({
  manifest: SessionManifestSchema,
  context: ContextSnapshotSchema.optional(),
  modules: z.partialRecord(ModuleIdSchema, ModuleResultSchema),
  qualityFlags: z.array(QualityFlagSchema),
  metrics: z.array(DerivedMetricSchema),
  claims: z.array(EvidenceClaimSchema),
});
export type AssessmentSession = z.infer<typeof AssessmentSessionSchema>;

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

export type AudioArtifact = {
  id: string;
  sessionId: string;
  promptId: string;
  mimeType: string;
  blob: Blob;
  createdAt: string;
};

export type ExportOptions = {
  includeKeystrokes: boolean;
  includeAudio: boolean;
};
