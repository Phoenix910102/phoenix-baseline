import { protocols } from "../protocols";
import {
  APP_VERSION,
  AssessmentSessionSchema,
  PROTOCOL_VERSION,
  SCHEMA_VERSION,
  SERVICE_WORKER_VERSION,
  type AssessmentSession,
  type MetricUnit,
  type ModuleId,
  type TrialRecord,
} from "../types";

type UnknownRecord = Record<string, unknown>;

const record = (value: unknown): UnknownRecord =>
  value && typeof value === "object" ? (value as UnknownRecord) : {};

const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const string = (value: unknown, fallback = "") =>
  typeof value === "string" ? value : fallback;

const number = (value: unknown, fallback = 0) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const boolean = (value: unknown, fallback = false) =>
  typeof value === "boolean" ? value : fallback;

const legacyProtocolSnapshot = Object.values(protocols).map((protocol) => {
  const legacy = {
    "simple-reaction": {
      name: "基礎反應速度",
      procedure:
        "3 次練習後進行 24 次隨機等待刺激；每次看到圓點後按空白鍵或點擊。",
    },
    "choice-inhibition": {
      name: "選擇反應與抑制控制",
      procedure:
        "6 次練習後進行 48 次試次，其中 12 次為 No-Go；左右箭頭按對應方向，圓形不按。",
    },
    "visual-memory": {
      name: "視覺工作記憶",
      procedure:
        "依序呈現數字；先順背後倒背。每一長度兩題，兩題皆錯停止該方向。",
    },
    "typing-formation": {
      name: "打字與文字形成",
      procedure:
        "回答兩個原創開放題；事件只在指定文字框內記錄並保存在本機。",
    },
    "spoken-expression": {
      name: "朗讀與即時口語",
      procedure:
        "依序完成朗讀、熟悉概念、陌生任務與不合理話語四題；每題可錄音或跳過。",
    },
  }[protocol.id];
  return { ...protocol, ...legacy, version: "0.1.0" };
});

const legacyUnit = (label: string, unit: unknown): MetricUnit => {
  if (unit === "ms" || /ms|delay|onset/i.test(label)) return "ms";
  if (unit === "percent" || /percent|accuracy/i.test(label)) return "percent";
  if (/effort|thought|stress|energy|pain/i.test(label)) return "rating-0-10";
  if (/length|span/i.test(label)) return "digit-span";
  return "count";
};

const legacyTrial = (
  raw: unknown,
  sessionId: string,
  moduleId: ModuleId,
  trialIndex: number,
  contextBeforeId: string,
): TrialRecord => {
  const source = record(raw);
  const trialId = string(source.id, `${sessionId}:${moduleId}:legacy:${trialIndex}`);
  const reactionMs =
    typeof source.reactionMs === "number" ? source.reactionMs : null;
  return {
    ...source,
    id: trialId,
    sessionId,
    moduleId,
    protocolVersion: "0.1.0",
    formId: `${moduleId}-legacy-unseeded`,
    rngSeed: null,
    trialIndex,
    condition: {
      legacy: true,
      direction: source.direction,
      length: source.length,
      promptId: source.promptId,
    },
    stimulus: {
      legacy: true,
      value: source.stimulus ?? source.sequence ?? source.promptId,
    },
    response: {
      legacy: true,
      value: source.response ?? source.answer,
      correct: source.correct,
    },
    timing: {
      reactionMs,
    },
    quality: ["legacy-clock-unscoped", "legacy-unseeded-form"],
    contextBeforeId,
    valid: !boolean(source.premature) && !boolean(source.missed),
  };
};

const isModuleId = (value: string): value is ModuleId =>
  [
    "simple-reaction",
    "choice-inhibition",
    "visual-memory",
    "typing-formation",
    "spoken-expression",
  ].includes(value);

const migrateLegacy = (raw: UnknownRecord): AssessmentSession => {
  const legacyManifest = record(raw.manifest);
  const sessionId = string(legacyManifest.sessionId, "legacy-session");
  const createdAt = string(legacyManifest.createdAt, new Date(0).toISOString());
  const legacyContext = record(raw.context);
  const legacyContextId = `${sessionId}:legacy-context`;
  const clockEpochId = `${sessionId}:legacy-clock-epoch`;
  const sessionContext = Object.keys(legacyContext).length
    ? {
        id: legacyContextId,
        kind: "session" as const,
        capturedAt: createdAt,
        sleepHours: number(legacyContext.sleepHours),
        wakeAt: null,
        lastMealAt: null,
        medicationTaken: boolean(legacyContext.medicationTaken),
        medicationAt: null,
        caffeine: string(legacyContext.caffeine, "未記錄"),
        energy: number(legacyContext.energy),
        stress: number(legacyContext.stress),
        pain: number(legacyContext.pain),
        heatDiscomfort: number(legacyContext.heatDiscomfort),
        environment: string(legacyContext.environment, "未記錄"),
        notes: string(legacyContext.notes),
        timestampQuality: "legacy-time-only" as const,
        legacyTimeOfDay: {
          wakeTime: string(legacyContext.wakeTime) || undefined,
          lastMealTime: string(legacyContext.lastMealTime) || undefined,
          medicationTime: string(legacyContext.medicationTime) || undefined,
        },
        minutesSinceWake: null,
        minutesSinceMeal: null,
        minutesSinceMedication: null,
        wallTime: createdAt,
        monotonicMs: 0,
        timeOriginMs: 0,
        clockEpochId,
      }
    : undefined;

  const legacyModules = record(raw.modules);
  const modules: AssessmentSession["modules"] = {};
  for (const [key, value] of Object.entries(legacyModules)) {
    if (!isModuleId(key) || !value) continue;
    const source = record(value);
    const trials = array(source.trials).map((trial, index) =>
      legacyTrial(trial, sessionId, key, index, legacyContextId),
    );
    const events = array(source.events).map((event, index) => {
      const legacy = record(event);
      return {
        id: string(legacy.id, `${sessionId}:${key}:legacy-event:${index}`),
        sessionId,
        moduleId: key,
        trialIndex: number(legacy.trialIndex, index),
        trialId: trials[number(legacy.trialIndex, index)]?.id,
        phase: "formal" as const,
        eventSchemaVersion: "1.0.0" as const,
        type: "legacy" as const,
        wallTime: string(legacy.wallTime, createdAt),
        monotonicMs: number(legacy.monotonicMs),
        timeOriginMs: 0,
        clockEpochId,
        data: {
          originalType: string(legacy.type, "unknown"),
          originalData: record(legacy.data),
        },
      };
    });
    modules[key] = {
      moduleId: key,
      runId: `${sessionId}:${key}:legacy-run`,
      startedAt: string(source.startedAt, createdAt),
      completedAt: string(source.completedAt, createdAt),
      randomization: {
        moduleId: key,
        formId: `${key}-legacy-unseeded`,
        rngSeed: null,
        itemBankVersion: "0.1.0-legacy",
        randomizationAlgorithmVersion: "legacy-math-random-unknown",
        conditionOrder: [],
        reproducible: false,
      },
      preSnapshotIds: sessionContext ? [legacyContextId] : [],
      postSnapshotId: null,
      contextBeforeIds: sessionContext ? [legacyContextId] : [],
      trials,
      events,
      artifacts: [],
      summary: record(source.summary) as Record<
        string,
        string | number | boolean | null
      >,
    };
  }

  const requestedModules = array(legacyManifest.requestedModules)
    .map((value) => string(value))
    .filter(isModuleId);
  const completedModules = array(legacyManifest.completedModules)
    .map((value) => string(value))
    .filter(isModuleId);
  const assignments = Object.fromEntries(
    requestedModules.map((moduleId) => [
      moduleId,
      {
        moduleId,
        formId: `${moduleId}-legacy-unseeded`,
        rngSeed: null,
        itemBankVersion: "0.1.0-legacy",
        randomizationAlgorithmVersion: "legacy-math-random-unknown",
        conditionOrder: [],
        reproducible: false,
      },
    ]),
  );
  const consent = record(legacyManifest.consent);
  const qualityFlags = array(raw.qualityFlags).map((value, index) => {
    const flag = record(value);
    const moduleId = string(flag.moduleId);
    return {
      id: `${sessionId}:legacy-quality:${index}`,
      code: string(flag.code, "legacy-quality"),
      severity:
        flag.severity === "invalidating" || flag.severity === "info"
          ? flag.severity
          : ("warning" as const),
      message: string(flag.message, "Legacy quality flag"),
      moduleId: isModuleId(moduleId) ? moduleId : undefined,
      wallTime: string(flag.wallTime, createdAt),
      monotonicMs: number(flag.monotonicMs),
      timeOriginMs: 0,
      clockEpochId,
    };
  });
  qualityFlags.push({
    id: `${sessionId}:legacy-migration-warning`,
    code: "legacy-measurement-integrity-limitations",
    severity: "warning",
    message:
      "這份 v0.1.0 紀錄沒有可重現 seed、完整 timestamp、模組前後快照或可靠的跨重新載入時鐘；原始值已保留但不可假裝成 v0.1.1 測量。",
    wallTime: createdAt,
    monotonicMs: 0,
    timeOriginMs: 0,
    clockEpochId,
    moduleId: undefined,
  });

  const metrics = array(raw.metrics).map((value, index) => {
    const metric = record(value);
    const moduleId = string(metric.moduleId);
    if (!isModuleId(moduleId)) return null;
    const label = string(metric.label, `legacyMetric${index}`);
    return {
      id: string(metric.id, `${sessionId}:legacy-metric:${index}`),
      sessionId,
      moduleId,
      metricKey: `legacy.${label}`,
      constructId: `legacy.${moduleId}.${label}`,
      label,
      value: number(metric.value),
      unit: legacyUnit(label, metric.unit),
      sourceTrialIds: array(metric.sourceTrialIds).map((id) => string(id)),
      denominatorTrialIds: array(metric.sourceTrialIds).map((id) => string(id)),
      sourceEventIds: [],
      algorithmVersion: string(metric.algorithmVersion, "0.1.0-legacy"),
      algorithmParameters: { provenance: "legacy-inferred" },
    };
  }).filter((value): value is NonNullable<typeof value> => value !== null);

  const claims = array(raw.claims).map((value, index) => {
    const claim = record(value);
    const moduleId = string(claim.moduleId);
    const strength = string(claim.strength);
    return {
      id: string(claim.id, `${sessionId}:legacy-claim:${index}`),
      sessionId,
      moduleId: isModuleId(moduleId) ? moduleId : undefined,
      constructId: string(claim.constructId, "legacy.global-description"),
      statement: string(claim.statement),
      strength:
        strength === "repeated" ||
        strength === "experimental" ||
        strength === "insufficient"
          ? strength
          : ("descriptive" as const),
      metricIds: array(claim.metricIds).map((id) => string(id)),
      limitations: array(claim.limitations).map((item) => string(item)),
      generatedAt: string(claim.generatedAt, createdAt),
    };
  });

  return AssessmentSessionSchema.parse({
    manifest: {
      sessionId,
      appVersion: APP_VERSION,
      schemaVersion: SCHEMA_VERSION,
      protocolVersion: PROTOCOL_VERSION,
      createdAt,
      updatedAt: string(legacyManifest.updatedAt, createdAt),
      timezone: string(legacyManifest.timezone, "unknown"),
      locale: string(legacyManifest.locale, "unknown"),
      userAgent: string(legacyManifest.userAgent, "unknown"),
      revision: 0,
      rootRngSeed: null,
      clockEpochId,
      timeOriginMs: 0,
      flow: legacyManifest.flow === "single" ? "single" : "full",
      requestedModules,
      completedModules,
      assignments,
      consent: {
        nonDiagnosticAccepted: boolean(consent.nonDiagnosticAccepted),
        localDataAccepted: boolean(consent.localDataAccepted),
        acceptedAt: string(consent.acceptedAt, createdAt),
      },
    },
    build: {
      appVersion: "0.1.0",
      gitCommit: null,
      schemaVersion: "0.1.0",
      protocolVersion: "0.1.0",
      serviceWorkerVersion: "0.1.0",
    },
    protocolSnapshot: legacyProtocolSnapshot,
    migrationHistory: [
      {
        fromSchemaVersion: "0.1.0",
        toSchemaVersion: SCHEMA_VERSION,
        migratedAt: new Date().toISOString(),
        notes: [
          "Preserved legacy values without fabricating timestamps or random seeds.",
          "Legacy timing and prefilled state ratings remain measurement limitations.",
        ],
      },
    ],
    context: sessionContext,
    contexts: sessionContext ? [sessionContext] : [],
    deviceProfile: {
      id: `${sessionId}:legacy-device`,
      capturedAt: createdAt,
      browser: "Unknown legacy browser",
      os: "Unknown legacy OS",
      userAgent: string(legacyManifest.userAgent, "unknown"),
      screenWidth: 0,
      screenHeight: 0,
      devicePixelRatio: 1,
      estimatedRefreshHz: null,
      refreshEstimateMethod: null,
      refreshSampleCount: 0,
      inputProfile: {
        modality: "keyboard",
        preferredHand: "unspecified",
        keyboardLayout: "unknown-legacy",
      },
    },
    modules,
    checkpoints: {},
    artifacts: [],
    qualityFlags,
    metrics,
    claims,
  });
};

export const migrateAssessmentSession = (raw: unknown): AssessmentSession => {
  const source = record(raw);
  const manifest = record(source.manifest);
  const version = string(manifest.schemaVersion, "0.1.0");
  if (version === SCHEMA_VERSION) return AssessmentSessionSchema.parse(source);
  if (version === "0.1.0") return migrateLegacy(source);
  throw new Error(
    `不支援 schema ${version}；請更新 Phoenix Baseline 後再匯入。`,
  );
};

export const moduleAssignmentIssue = (
  session: AssessmentSession,
  moduleId: ModuleId,
): string | null => {
  const assignment = session.manifest.assignments[moduleId];
  if (!assignment || assignment.moduleId !== moduleId)
    return "這份紀錄缺少此模組的題本設定；請建立新的 v0.1.1 session。";
  if (!assignment.reproducible || !assignment.rngSeed)
    return "這是不可重現的舊版題本，不能繼續施測；請建立新的 v0.1.1 session。";
  if (moduleId !== "simple-reaction" && assignment.conditionOrder.length === 0)
    return "這份題本沒有可執行的條件順序；請建立新的 v0.1.1 session。";
  return null;
};

export const currentBuildInfo = (gitCommit: string | null) => ({
  appVersion: APP_VERSION,
  gitCommit,
  schemaVersion: SCHEMA_VERSION,
  protocolVersion: PROTOCOL_VERSION,
  serviceWorkerVersion: SERVICE_WORKER_VERSION,
});
