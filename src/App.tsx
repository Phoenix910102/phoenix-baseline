import { useCallback, useEffect, useRef, useState } from "react";
import { ModuleRunner } from "./modules/ModuleRunner";
import { modelDomains, moduleOrder, protocols } from "./protocols";
import {
  deleteSession,
  listSessions,
  saveCheckpointBundle,
  saveImportedPackage,
  saveSession,
  updateSession,
} from "./lib/db";
import { deriveEvidence } from "./lib/scoring";
import {
  sessionGuardMatches,
  type SessionGuard,
} from "./lib/session-guard";
import {
  downloadAnalysisZip,
  downloadSummary,
  importAnalysisZip,
} from "./lib/export";
import { captureDeviceProfile } from "./lib/device";
import { currentBuildInfo, moduleAssignmentIssue } from "./lib/migration";
import { applyVisibilityQuality } from "./lib/measurement-quality";
import { makeAssignments, randomSeed } from "./lib/randomization";
import { focusLossFlag, interruptionFlag } from "./lib/quality";
import { estimateRefreshRate } from "./lib/trial-engine";
import {
  CLOCK_EPOCH_ID,
  TIME_ORIGIN_MS,
  localInputToIso,
  minutesBetween,
  nowStamp,
} from "./lib/time";
import {
  APP_VERSION,
  PROTOCOL_VERSION,
  SCHEMA_VERSION,
  type AssessmentSession,
  type AudioArtifact,
  type ExportOptions,
  type InputProfile,
  type ModuleCheckpoint,
  type ModuleId,
  type ModulePostSnapshot,
  type ModulePreSnapshot,
  type ModuleResult,
  type QualityFlag,
  type SessionContextSnapshot,
} from "./types";

type View = "home" | "model" | "sessions" | "about";
type SessionStep =
  | "consent"
  | "context"
  | "menu"
  | "module-pre"
  | "module-active"
  | "module-post"
  | "report";

type AwaitingPostCheckpoint = Omit<ModuleCheckpoint, "status"> & {
  status: "awaiting-post";
  pendingResult: ModuleResult;
};

type FlowCheckpoint = ModuleCheckpoint | AwaitingPostCheckpoint;

const asFlowCheckpoint = (
  checkpoint: ModuleCheckpoint | undefined,
): FlowCheckpoint | undefined => checkpoint as FlowCheckpoint | undefined;

const syntheticSignals = [
  { label: "反應中位數", value: "318 ms", note: "範例資料" },
  { label: "No-Go 錯誤", value: "2 / 12", note: "範例資料" },
  { label: "口語啟動", value: "1.4 s", note: "範例資料" },
];

const freshSession = (
  flow: "full" | "single",
  modules: ModuleId[],
): AssessmentSession => {
  const now = new Date().toISOString();
  const rootRngSeed = randomSeed();
  const inputProfile: InputProfile = {
    modality: "keyboard",
    preferredHand: "unspecified",
    keyboardLayout: "pending-selection",
  };
  return {
    manifest: {
      sessionId: crypto.randomUUID(),
      appVersion: APP_VERSION,
      schemaVersion: SCHEMA_VERSION,
      protocolVersion: PROTOCOL_VERSION,
      createdAt: now,
      updatedAt: now,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      locale: navigator.language,
      userAgent: navigator.userAgent,
      revision: 0,
      rootRngSeed,
      clockEpochId: CLOCK_EPOCH_ID,
      timeOriginMs: TIME_ORIGIN_MS,
      flow,
      requestedModules: modules,
      completedModules: [],
      assignments: makeAssignments(modules, rootRngSeed),
      consent: {
        nonDiagnosticAccepted: false,
        localDataAccepted: false,
        acceptedAt: "",
      },
    },
    build: currentBuildInfo(import.meta.env.VITE_GIT_COMMIT ?? null),
    protocolSnapshot: modules.map((moduleId) => ({ ...protocols[moduleId] })),
    migrationHistory: [],
    contexts: [],
    deviceProfile: captureDeviceProfile(inputProfile),
    modules: {},
    checkpoints: {},
    artifacts: [],
    qualityFlags: [],
    metrics: [],
    claims: [],
  };
};

function Header({
  view,
  onNavigate,
}: {
  view: View;
  onNavigate: (view: View) => void;
}) {
  return (
    <header className="site-header">
      <button
        className="brand"
        type="button"
        onClick={() => onNavigate("home")}
        aria-label="Phoenix Baseline 首頁"
      >
        <span>PB</span>
        <strong>Phoenix Baseline</strong>
      </button>
      <nav aria-label="主要導覽">
        <button
          className={view === "model" ? "active" : ""}
          onClick={() => onNavigate("model")}
        >
          衡鑑模型
        </button>
        <button
          className={view === "sessions" ? "active" : ""}
          onClick={() => onNavigate("sessions")}
        >
          我的紀錄
        </button>
        <button
          className={view === "about" ? "active" : ""}
          onClick={() => onNavigate("about")}
        >
          隱私與界線
        </button>
      </nav>
      <a
        className="github-link"
        href="https://github.com/Phoenix910102/phoenix-baseline"
        target="_blank"
        rel="noreferrer"
      >
        開放原始碼 ↗
      </a>
    </header>
  );
}

function Home({
  onStart,
  onSingle,
  onNavigate,
}: {
  onStart: () => void;
  onSingle: (id: ModuleId) => void;
  onNavigate: (view: View) => void;
}) {
  return (
    <>
      <main>
        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow">PATIENT-LED · LOCAL-FIRST · N-OF-1</span>
            <h1>
              不是問「你行不行」，
              <br />
              <em>而是什麼條件讓你行得通。</em>
            </h1>
            <p>
              Phoenix Baseline
              把反應、記憶、文字、口語和當日狀態放在同一條可追溯時間線。資料留在你的裝置，結果只描述你自己的基線與波動。
            </p>
            <div className="hero-actions">
              <button
                className="primary-button"
                type="button"
                onClick={onStart}
              >
                開始完整基線 <span>約 25–40 分鐘</span>
              </button>
              <button
                className="secondary-button"
                type="button"
                onClick={() => onNavigate("model")}
              >
                先看衡鑑模型
              </button>
            </div>
            <div className="trust-row">
              <span>✓ 無需帳號</span>
              <span>✓ 不自動上傳</span>
              <span>✓ 非診斷工具</span>
            </div>
          </div>
          <div className="signal-board" aria-label="合成資料示意">
            <div className="signal-head">
              <span>SESSION / SYNTHETIC</span>
              <span className="live-chip">LOCAL</span>
            </div>
            <div className="signal-orbit">
              <span className="orbit-core">
                今天的
                <br />
                <strong>條件</strong>
              </span>
              <i className="node node-a">睡眠</i>
              <i className="node node-b">壓力</i>
              <i className="node node-c">環境</i>
              <i className="node node-d">用藥時距</i>
            </div>
            <div className="signal-list">
              {syntheticSignals.map((signal) => (
                <div key={signal.label}>
                  <span>
                    {signal.label}
                    <small>{signal.note}</small>
                  </span>
                  <strong>{signal.value}</strong>
                </div>
              ))}
            </div>
            <p>
              一個分數不夠。每個結果都要能回到原始試次、當時狀態與品質旗標。
            </p>
          </div>
        </section>

        <section className="why-section">
          <div>
            <span className="section-number">01</span>
            <h2>一次測驗，常常只拍到一次天氣。</h2>
          </div>
          <p>
            對功能容易隨睡眠、壓力、感覺負荷或表達方式改變的人，單次總分可能把「能力上限」「日常可靠度」和「受壓失效」混成一團。本專案讓使用者自己保有原始資料，跨日比較，並清楚標出還不能下的結論。
          </p>
        </section>

        <section className="modules-section">
          <div className="section-heading">
            <div>
              <span className="eyebrow">V0.1.1 / AVAILABLE NOW</span>
              <h2>五個最先有用的基線模組</h2>
            </div>
            <p>可以完整跑一輪，也可以只做今天有餘力的一組。</p>
          </div>
          <div className="module-grid">
            {moduleOrder.map((id, index) => {
              const protocol = protocols[id];
              return (
                <article className="module-card" key={id}>
                  <span className="module-index">0{index + 1}</span>
                  <div>
                    <h3>{protocol.name}</h3>
                    <p>{protocol.construct}</p>
                  </div>
                  <footer>
                    <span>{protocol.durationMinutes} 分鐘</span>
                    <button type="button" onClick={() => onSingle(id)}>
                      只做這組 →
                    </button>
                  </footer>
                </article>
              );
            })}
          </div>
        </section>

        <section className="boundary-banner">
          <div>
            <span>NOT A SCOREBOARD</span>
            <h2>不輸出 IQ、不貼診斷、不替你讀心。</h2>
          </div>
          <p>
            它輸出的是個人描述統計、品質旗標、證據來源與尚存限制。需要正式診斷時，請交由合格專業人員。
          </p>
        </section>
      </main>
      <footer className="site-footer">
        <strong>Phoenix Baseline</strong>
        <span>v0.1.1 · Apache-2.0 code · CC BY 4.0 docs</span>
        <button type="button" onClick={() => onNavigate("about")}>
          資料與臨床界線
        </button>
      </footer>
    </>
  );
}

function Consent({
  session,
  onAccept,
  onCancel,
}: {
  session: AssessmentSession;
  onAccept: (session: AssessmentSession) => void;
  onCancel: () => void;
}) {
  const [nonDiagnostic, setNonDiagnostic] = useState(false);
  const [localData, setLocalData] = useState(false);
  return (
    <main className="flow-page">
      <section className="consent-card">
        <span className="eyebrow">開始前，先把界線說清楚</span>
        <h1>你掌握資料，也掌握停止權。</h1>
        <div className="consent-points">
          <div>
            <strong>這不是臨床診斷</strong>
            <p>結果不等於 IQ、疾病、人格或人口百分位。</p>
          </div>
          <div>
            <strong>資料預設只在本機</strong>
            <p>沒有帳號、雲端同步或背景遙測。匯出由你主動決定。</p>
          </div>
          <div>
            <strong>可以隨時離開</strong>
            <p>模組之間會保存進度；不舒服時請直接停止。</p>
          </div>
        </div>
        <label className="check-row">
          <input
            type="checkbox"
            checked={nonDiagnostic}
            onChange={(event) => setNonDiagnostic(event.target.checked)}
          />
          <span>我理解這是研究原型，不是醫療診斷或正式心理測驗。</span>
        </label>
        <label className="check-row">
          <input
            type="checkbox"
            checked={localData}
            onChange={(event) => setLocalData(event.target.checked)}
          />
          <span>
            我理解資料會保存在這台裝置，清除瀏覽器資料可能使紀錄消失。
          </span>
        </label>
        <div className="button-row">
          <button
            className="primary-button"
            disabled={!nonDiagnostic || !localData}
            type="button"
            onClick={() =>
              onAccept({
                ...session,
                manifest: {
                  ...session.manifest,
                  consent: {
                    nonDiagnosticAccepted: true,
                    localDataAccepted: true,
                    acceptedAt: new Date().toISOString(),
                  },
                },
              })
            }
          >
            同意並繼續
          </button>
          <button className="secondary-button" type="button" onClick={onCancel}>
            返回首頁
          </button>
        </div>
      </section>
    </main>
  );
}

function ScaleField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (value: number) => void;
}) {
  return (
    <label className="scale-field">
      <span>{label}</span>
      <strong>{value === null ? "尚未選擇" : `${value}/10`}</strong>
      <select
        required
        value={value ?? ""}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        <option value="" disabled>
          請主動選擇 0–10
        </option>
        {Array.from({ length: 11 }, (_, score) => (
          <option value={score} key={score}>
            {score}
          </option>
        ))}
      </select>
    </label>
  );
}

type SessionContextDraft = {
  sleepHours: string;
  wakeLocal: string;
  lastMealLocal: string;
  medicationTaken: boolean;
  medicationLocal: string;
  caffeine: string;
  energy: number | null;
  stress: number | null;
  pain: number | null;
  heatDiscomfort: number | null;
  environment: string;
  notes: string;
  modality: InputProfile["modality"] | "";
  preferredHand: InputProfile["preferredHand"] | "";
  keyboardLayout: string;
};

function ContextForm({
  onSubmit,
  onCancel,
}: {
  onSubmit: (
    context: SessionContextSnapshot,
    inputProfile: InputProfile,
  ) => void;
  onCancel: () => void;
}) {
  const [context, setContext] = useState<SessionContextDraft>({
    sleepHours: "",
    wakeLocal: "",
    lastMealLocal: "",
    medicationTaken: false,
    medicationLocal: "",
    caffeine: "",
    energy: null,
    stress: null,
    pain: null,
    heatDiscomfort: null,
    environment: "",
    notes: "",
    modality: "",
    preferredHand: "",
    keyboardLayout: "",
  });
  const field = <K extends keyof SessionContextDraft>(
    key: K,
    value: SessionContextDraft[K],
  ) => setContext((current) => ({ ...current, [key]: value }));

  const submit = () => {
    if (
      context.energy === null ||
      context.stress === null ||
      context.pain === null ||
      context.heatDiscomfort === null ||
      !context.modality ||
      !context.preferredHand
    )
      return;
    const stamp = nowStamp();
    const wakeAt = localInputToIso(context.wakeLocal);
    const lastMealAt = localInputToIso(context.lastMealLocal);
    const medicationAt = context.medicationTaken
      ? localInputToIso(context.medicationLocal)
      : null;
    const snapshot: SessionContextSnapshot = {
      id: crypto.randomUUID(),
      kind: "session",
      capturedAt: stamp.wallTime,
      sleepHours: Number(context.sleepHours),
      wakeAt,
      lastMealAt,
      medicationTaken: context.medicationTaken,
      medicationAt,
      caffeine: context.caffeine,
      energy: context.energy,
      stress: context.stress,
      pain: context.pain,
      heatDiscomfort: context.heatDiscomfort,
      environment: context.environment,
      notes: context.notes,
      timestampQuality: "full",
      minutesSinceWake: minutesBetween(wakeAt, stamp.wallTime),
      minutesSinceMeal: minutesBetween(lastMealAt, stamp.wallTime),
      minutesSinceMedication: minutesBetween(medicationAt, stamp.wallTime),
      ...stamp,
    };
    onSubmit(snapshot, {
      modality: context.modality,
      preferredHand: context.preferredHand,
      keyboardLayout:
        context.modality === "keyboard"
          ? context.keyboardLayout.trim() || "unknown"
          : "not-applicable",
    });
  };
  return (
    <main className="flow-page">
      <form
        className="context-card"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="context-intro">
          <span className="eyebrow">SESSION CONTEXT</span>
          <h1>先留下今天的大腦天氣。</h1>
          <p>這些條件不是你的能力分數，而是解讀結果時不可省略的座標。</p>
        </div>
        <div className="form-grid">
          <label>
            <span>昨晚睡眠（小時）</span>
            <input
              type="number"
              min="0"
              max="24"
              step="0.25"
              required
              value={context.sleepHours}
              onChange={(event) => field("sleepHours", event.target.value)}
            />
          </label>
          <label>
            <span>今天醒來時間</span>
            <input
              type="datetime-local"
              required
              value={context.wakeLocal}
              onChange={(event) => field("wakeLocal", event.target.value)}
            />
          </label>
          <label>
            <span>最後進食時間</span>
            <input
              type="datetime-local"
              required
              value={context.lastMealLocal}
              onChange={(event) => field("lastMealLocal", event.target.value)}
            />
          </label>
          <label>
            <span>咖啡因</span>
            <select
              required
              value={context.caffeine}
              onChange={(event) => field("caffeine", event.target.value)}
            >
              <option value="" disabled>
                請選擇
              </option>
              <option>無</option>
              <option>少量</option>
              <option>一杯</option>
              <option>兩杯以上</option>
            </select>
          </label>
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={context.medicationTaken}
              onChange={(event) =>
                field("medicationTaken", event.target.checked)
              }
            />
            <span>今天已服用可能影響狀態的藥物</span>
          </label>
          {context.medicationTaken && (
            <label>
              <span>服藥時間</span>
              <input
                type="datetime-local"
                required
                value={context.medicationLocal}
                onChange={(event) =>
                  field("medicationLocal", event.target.value)
                }
              />
            </label>
          )}
          <label className="wide">
            <span>環境</span>
            <select
              required
              value={context.environment}
              onChange={(event) => field("environment", event.target.value)}
            >
              <option value="" disabled>
                請選擇
              </option>
              <option>安靜室內</option>
              <option>有談話或背景聲</option>
              <option>視覺雜亂</option>
              <option>戶外或移動中</option>
              <option>其他</option>
            </select>
          </label>
          <label>
            <span>本次反應輸入方式</span>
            <select
              required
              value={context.modality}
              onChange={(event) =>
                field(
                  "modality",
                  event.target.value as InputProfile["modality"],
                )
              }
            >
              <option value="" disabled>
                請選擇並鎖定
              </option>
              <option value="keyboard">鍵盤</option>
              <option value="pointer">滑鼠／觸控</option>
            </select>
          </label>
          <label>
            <span>慣用手</span>
            <select
              required
              value={context.preferredHand}
              onChange={(event) =>
                field(
                  "preferredHand",
                  event.target.value as InputProfile["preferredHand"],
                )
              }
            >
              <option value="" disabled>
                請選擇
              </option>
              <option value="left">左手</option>
              <option value="right">右手</option>
              <option value="both">雙手</option>
              <option value="unspecified">不指定</option>
            </select>
          </label>
          {context.modality === "keyboard" && (
            <label className="wide">
              <span>鍵盤配置</span>
              <input
                required
                value={context.keyboardLayout}
                onChange={(event) =>
                  field("keyboardLayout", event.target.value)
                }
                placeholder="例如：注音／倉頡／英文 QWERTY"
              />
            </label>
          )}
        </div>
        <div className="scales">
          <ScaleField
            label="精神／能量"
            value={context.energy}
            onChange={(value) => field("energy", value)}
          />
          <ScaleField
            label="壓力"
            value={context.stress}
            onChange={(value) => field("stress", value)}
          />
          <ScaleField
            label="疼痛"
            value={context.pain}
            onChange={(value) => field("pain", value)}
          />
          <ScaleField
            label="熱不適"
            value={context.heatDiscomfort}
            onChange={(value) => field("heatDiscomfort", value)}
          />
        </div>
        <label className="notes-field">
          <span>其他可能影響今天的事（選填）</span>
          <textarea
            maxLength={1000}
            value={context.notes}
            onChange={(event) => field("notes", event.target.value)}
            placeholder="例如：剛吵完架、頭痛、房間施工、經期不適…"
          />
        </label>
        <div className="button-row">
          <button className="primary-button" type="submit">
            保存今天的狀態
          </button>
          <button className="secondary-button" type="button" onClick={onCancel}>
            稍後再做
          </button>
        </div>
      </form>
    </main>
  );
}

type ModuleSnapshotDraft = {
  energy: number | null;
  stress: number | null;
  pain: number | null;
  heatDiscomfort: number | null;
  fatigue: number | null;
  effort: number | null;
  distraction: number | null;
  discomfort: number | null;
  notes: string;
};

function ModuleSnapshotForm({
  kind,
  sessionId,
  moduleId,
  runId,
  segmentId,
  reason,
  context,
  onSubmit,
  onCancel,
}: {
  kind: "pre" | "post";
  sessionId: string;
  moduleId: ModuleId;
  runId: string;
  segmentId: string;
  reason: "start" | "resume";
  context: SessionContextSnapshot;
  onSubmit: (
    snapshot: ModulePreSnapshot | ModulePostSnapshot,
  ) => Promise<void> | void;
  onCancel: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [draft, setDraft] = useState<ModuleSnapshotDraft>({
    energy: null,
    stress: null,
    pain: null,
    heatDiscomfort: null,
    fatigue: null,
    effort: null,
    distraction: null,
    discomfort: null,
    notes: "",
  });
  const field = <K extends keyof ModuleSnapshotDraft>(
    key: K,
    value: ModuleSnapshotDraft[K],
  ) => setDraft((current) => ({ ...current, [key]: value }));
  const required =
    kind === "pre"
      ? [
          draft.energy,
          draft.stress,
          draft.pain,
          draft.heatDiscomfort,
          draft.distraction,
        ]
      : [
          draft.fatigue,
          draft.effort,
          draft.distraction,
          draft.discomfort,
        ];

  const submit = async () => {
    if (submittingRef.current || required.some((value) => value === null))
      return;
    submittingRef.current = true;
    setSubmitting(true);
    const stamp = nowStamp();
    const intervals = {
      minutesSinceWake: minutesBetween(context.wakeAt, stamp.wallTime),
      minutesSinceMeal: minutesBetween(context.lastMealAt, stamp.wallTime),
      minutesSinceMedication: minutesBetween(
        context.medicationAt,
        stamp.wallTime,
      ),
    };
    try {
      if (kind === "pre") {
        await onSubmit({
          id: crypto.randomUUID(),
          kind: "module-pre",
          sessionId,
          moduleId,
          runId,
          segmentId,
          reason,
          capturedAt: stamp.wallTime,
          energy: draft.energy as number,
          stress: draft.stress as number,
          pain: draft.pain as number,
          heatDiscomfort: draft.heatDiscomfort as number,
          distraction: draft.distraction as number,
          notes: draft.notes,
          ...intervals,
          ...stamp,
        });
      } else {
        await onSubmit({
          id: crypto.randomUUID(),
          kind: "module-post",
          sessionId,
          moduleId,
          runId,
          segmentId,
          capturedAt: stamp.wallTime,
          fatigue: draft.fatigue as number,
          effort: draft.effort as number,
          distraction: draft.distraction as number,
          discomfort: draft.discomfort as number,
          notes: draft.notes,
          ...intervals,
          ...stamp,
        });
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <main className="flow-page">
      <form
        className="context-card"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="context-intro">
          <span className="eyebrow">
            {kind === "pre" ? "MODULE PRE-SNAPSHOT" : "MODULE POST-SNAPSHOT"}
          </span>
          <h1>
            {kind === "pre"
              ? `${protocols[moduleId].shortName}開始前，快速定位現在狀態。`
              : "這一組完成後，留下剛才的負荷。"}
          </h1>
          <p>量尺不預填；每一格都需要由你主動選擇。</p>
        </div>
        <div className="scales">
          {kind === "pre" ? (
            <>
              <ScaleField label="精神／能量" value={draft.energy} onChange={(value) => field("energy", value)} />
              <ScaleField label="壓力" value={draft.stress} onChange={(value) => field("stress", value)} />
              <ScaleField label="疼痛" value={draft.pain} onChange={(value) => field("pain", value)} />
              <ScaleField label="熱不適" value={draft.heatDiscomfort} onChange={(value) => field("heatDiscomfort", value)} />
              <ScaleField label="目前分心" value={draft.distraction} onChange={(value) => field("distraction", value)} />
            </>
          ) : (
            <>
              <ScaleField label="疲勞" value={draft.fatigue} onChange={(value) => field("fatigue", value)} />
              <ScaleField label="費力程度" value={draft.effort} onChange={(value) => field("effort", value)} />
              <ScaleField label="分心程度" value={draft.distraction} onChange={(value) => field("distraction", value)} />
              <ScaleField label="整體不適" value={draft.discomfort} onChange={(value) => field("discomfort", value)} />
            </>
          )}
        </div>
        <label className="notes-field">
          <span>補充（選填）</span>
          <textarea
            maxLength={500}
            value={draft.notes}
            onChange={(event) => field("notes", event.target.value)}
          />
        </label>
        <div className="button-row">
          <button className="primary-button" type="submit" disabled={submitting}>
            {submitting
              ? "正在保存…"
              : kind === "pre"
                ? "保存並開始模組"
                : "保存並完成這一組"}
          </button>
          <button
            className="secondary-button"
            type="button"
            onClick={onCancel}
            disabled={submitting}
          >
            稍後再做
          </button>
        </div>
      </form>
    </main>
  );
}

function SessionMenu({
  session,
  notice,
  onStart,
  onReport,
  onPause,
}: {
  session: AssessmentSession;
  notice?: string;
  onStart: (id: ModuleId) => void;
  onReport: () => void;
  onPause: () => void;
}) {
  const complete = session.manifest.completedModules;
  const remaining = session.manifest.requestedModules.filter(
    (id) => !complete.includes(id),
  );
  const blockedModules = remaining.filter((id) =>
    Boolean(moduleAssignmentIssue(session, id)),
  );
  return (
    <main className="flow-page">
      <section className="session-menu">
        <div className="session-menu-head">
          <div>
            <span className="eyebrow">進度已保存在這台裝置</span>
            <h1>
              {remaining.length ? "選擇下一組，或先休息。" : "這一輪已完成。"}
            </h1>
          </div>
          <span className="completion-ring">
            {complete.length}/{session.manifest.requestedModules.length}
            <small>完成</small>
          </span>
        </div>
        {(notice || blockedModules.length > 0) && (
          <div className="evidence-box muted" role="status">
            <strong>這份紀錄需要注意</strong>
            <p>
              {notice ||
                "舊版或不完整題本不能繼續施測。既有結果仍可查看；若要施測未完成模組，請返回首頁建立新的 v0.1.1 session。"}
            </p>
          </div>
        )}
        <div className="session-module-list">
          {session.manifest.requestedModules.map((id) => {
            const assignmentIssue = moduleAssignmentIssue(session, id);
            return (
              <div className={complete.includes(id) ? "done" : ""} key={id}>
                <span>{complete.includes(id) ? "✓" : "○"}</span>
                <div>
                  <strong>{protocols[id].name}</strong>
                  <small>
                    {assignmentIssue ?? `${protocols[id].durationMinutes} 分鐘`}
                  </small>
                </div>
                {complete.includes(id) ? (
                  <em>已完成</em>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(assignmentIssue)}
                    onClick={() => onStart(id)}
                  >
                    {assignmentIssue
                      ? "需建立新 session"
                      : session.checkpoints[id]?.status === "interrupted"
                        ? "重新快照並繼續"
                        : "開始"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <div className="button-row">
          {complete.length > 0 && (
            <button className="primary-button" type="button" onClick={onReport}>
              查看目前報告
            </button>
          )}
          <button className="secondary-button" type="button" onClick={onPause}>
            回首頁，稍後繼續
          </button>
        </div>
      </section>
    </main>
  );
}

function Report({
  session,
  onBack,
}: {
  session: AssessmentSession;
  onBack: () => void;
}) {
  const [options, setOptions] = useState<ExportOptions>({
    includeKeystrokes: false,
    includeAudio: false,
  });
  const [exporting, setExporting] = useState(false);
  const moduleResults = session.manifest.completedModules
    .map((id) => ({ id, result: session.modules[id] }))
    .filter((item) => item.result);
  const fullExport = async () => {
    setExporting(true);
    try {
      await downloadAnalysisZip(session, options);
    } finally {
      setExporting(false);
    }
  };
  return (
    <main className="report-page">
      <section className="report-hero">
        <span className="eyebrow">PERSONAL DESCRIPTIVE REPORT</span>
        <h1>
          這是一次狀態切片，
          <br />
          不是你的上限或標籤。
        </h1>
        <p>
          {new Date(session.manifest.createdAt).toLocaleString("zh-TW")} ·{" "}
          {session.manifest.completedModules.length} 個模組 ·{" "}
          {session.qualityFlags.length} 個品質旗標
        </p>
      </section>
      <section className="report-grid">
        {moduleResults.map(({ id, result }) => (
          <article key={id}>
            <header>
              <span>{protocols[id].shortName}</span>
              <h2>{protocols[id].name}</h2>
            </header>
            <dl>
              {Object.entries(result!.summary).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{String(value)}</dd>
                </div>
              ))}
            </dl>
            <p>{protocols[id].canConclude}</p>
          </article>
        ))}
      </section>
      {session.qualityFlags.length > 0 && (
        <section className="quality-section">
          <h2>品質旗標</h2>
          {session.qualityFlags.map((flag, index) => (
            <div key={`${flag.code}-${index}`}>
              <strong>
                {flag.severity === "invalidating" ? "需重測" : "解讀注意"}
              </strong>
              <span>{flag.message}</span>
            </div>
          ))}
        </section>
      )}
      <section className="evidence-section">
        <h2>現在可以說什麼？</h2>
        <div className="evidence-box">
          <strong>描述性證據</strong>
          <p>
            {session.claims[0]?.statement ?? "這份結果只描述本次條件下的表現。"}
          </p>
        </div>
        <div className="evidence-box muted">
          <strong>還不能說</strong>
          <p>
            不能由單次資料診斷疾病、換算 IQ／百分位，或把狀態波動當成固定能力。
          </p>
        </div>
      </section>
      <section className="export-card">
        <div>
          <span className="eyebrow">你決定什麼可以離開這台裝置</span>
          <h2>下載自己的資料</h2>
          <p>摘要包不含音檔與完整鍵擊。完整分析包可由你額外勾選敏感內容。</p>
        </div>
        <div className="export-controls">
          <label>
            <input
              type="checkbox"
              checked={options.includeKeystrokes}
              onChange={(event) =>
                setOptions((current) => ({
                  ...current,
                  includeKeystrokes: event.target.checked,
                }))
              }
            />
            在完整包中加入完整鍵擊事件
          </label>
          <label>
            <input
              type="checkbox"
              checked={options.includeAudio}
              onChange={(event) =>
                setOptions((current) => ({
                  ...current,
                  includeAudio: event.target.checked,
                }))
              }
            />
            在完整包中加入錄音檔
          </label>
          <div className="button-row">
            <button
              className="secondary-button"
              type="button"
              onClick={() => downloadSummary(session)}
            >
              下載摘要 JSON
            </button>
            <button
              className="primary-button"
              type="button"
              disabled={exporting}
              onClick={fullExport}
            >
              {exporting ? "正在封裝…" : "下載完整 ZIP"}
            </button>
          </div>
        </div>
      </section>
      <button
        className="text-button report-back"
        type="button"
        onClick={onBack}
      >
        ← 回到模組選單
      </button>
    </main>
  );
}

function ModelPage({ onSingle }: { onSingle: (id: ModuleId) => void }) {
  return (
    <main className="content-page">
      <section className="page-intro">
        <span className="eyebrow">THE WHOLE MODEL</span>
        <h1>衡鑑的是「人 × 條件 × 時間」，不是一張總分。</h1>
        <p>
          完整模型將認知、表達、數理、感覺、身體與環境拆開，再以可追溯證據整合。v0.1.1
          是第一個可運作切片。
        </p>
      </section>
      <section className="roadmap-grid">
        {modelDomains.map((domain) => (
          <article className={domain.status} key={domain.phase}>
            <span>{domain.phase}</span>
            <h2>{domain.title}</h2>
            <p>{domain.body}</p>
            <em>{domain.status === "available" ? "現在可用" : "規劃中"}</em>
          </article>
        ))}
      </section>
      <section className="construct-section">
        <div className="section-heading">
          <div>
            <span className="eyebrow">CONSTRUCT TABLE · V0.1.1</span>
            <h2>每個模組都先寫清楚能說與不能說什麼</h2>
          </div>
        </div>
        <div className="construct-table">
          {moduleOrder.map((id) => {
            const protocol = protocols[id];
            return (
              <details key={id}>
                <summary>
                  <span>{protocol.shortName}</span>
                  <strong>{protocol.name}</strong>
                  <em>{protocol.durationMinutes} 分鐘</em>
                </summary>
                <div className="construct-detail">
                  <dl>
                    <div>
                      <dt>測量目標</dt>
                      <dd>{protocol.construct}</dd>
                    </div>
                    <div>
                      <dt>施測方式</dt>
                      <dd>{protocol.procedure}</dd>
                    </div>
                    <div>
                      <dt>混淆因素</dt>
                      <dd>{protocol.confounds.join("、")}</dd>
                    </div>
                    <div>
                      <dt>最低證據</dt>
                      <dd>{protocol.minimumEvidence}</dd>
                    </div>
                    <div>
                      <dt>可以說</dt>
                      <dd>{protocol.canConclude}</dd>
                    </div>
                    <div>
                      <dt>不能說</dt>
                      <dd>{protocol.cannotConclude}</dd>
                    </div>
                  </dl>
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={() => onSingle(id)}
                  >
                    只做這一組
                  </button>
                </div>
              </details>
            );
          })}
        </div>
      </section>
    </main>
  );
}

function AboutPage() {
  return (
    <main className="content-page">
      <section className="page-intro">
        <span className="eyebrow">PRIVACY & CLINICAL BOUNDARIES</span>
        <h1>開放的是方法，不是你的病歷。</h1>
        <p>
          原始資料預設只在瀏覽器的 IndexedDB；公開 repo、測試與 demo
          只使用合成資料。
        </p>
      </section>
      <section className="principles-grid">
        <article>
          <span>01</span>
          <h2>資料自主</h2>
          <p>
            沒有帳號、雲端同步或背景遙測。資料只有在你主動下載後才會離開這台裝置。
          </p>
        </article>
        <article>
          <span>02</span>
          <h2>可追溯</h2>
          <p>
            事件同時保存牆上時間與單調時鐘；衍生指標標記演算法版本與證據來源。
          </p>
        </article>
        <article>
          <span>03</span>
          <h2>非診斷</h2>
          <p>不仿製受保護量表、不提供 IQ、人口百分位或自動疾病判定。</p>
        </article>
        <article>
          <span>04</span>
          <h2>不替你讀心</h2>
          <p>
            心率、語音、表情與鍵擊只能作為情境證據，不能直接被翻譯成人格、焦慮或說謊。
          </p>
        </article>
      </section>
      <section className="boundary-copy">
        <h2>需要正式協助時</h2>
        <p>
          Phoenix Baseline
          可以協助整理問題、狀態與跨日資料，但不能取代心理師、醫師、語言治療師、職能治療師或其他合格專業人員。若測驗引發明顯不適，請停止並尋求適合的支持。
        </p>
      </section>
    </main>
  );
}

function SessionsPage({
  sessions,
  onResume,
  onDelete,
  onImport,
}: {
  sessions: AssessmentSession[];
  onResume: (session: AssessmentSession) => void;
  onDelete: (id: string) => void;
  onImport: (file: File) => void;
}) {
  return (
    <main className="content-page">
      <section className="page-intro compact">
        <span className="eyebrow">LOCAL SESSIONS</span>
        <h1>我的紀錄</h1>
        <p>所有紀錄都只列自這台裝置。請定期匯出備份。</p>
        <label className="import-button">
          匯入完整分析包
          <input
            type="file"
            accept=".zip,application/zip"
            onChange={(event) =>
              event.target.files?.[0] && onImport(event.target.files[0])
            }
          />
        </label>
      </section>
      <section className="sessions-list">
        {sessions.length === 0 ? (
          <div className="empty-state">
            <strong>還沒有本機紀錄</strong>
            <p>完成第一個模組後，進度會出現在這裡。</p>
          </div>
        ) : (
          sessions.map((session) => (
            <article key={session.manifest.sessionId}>
              <div>
                <span>
                  {new Date(session.manifest.createdAt).toLocaleDateString(
                    "zh-TW",
                  )}
                </span>
                <h2>
                  {session.manifest.completedModules.length}/
                  {session.manifest.requestedModules.length} 個模組完成
                </h2>
                <p>
                  {session.context
                    ? `睡眠 ${session.context.sleepHours} 小時 · 能量 ${session.context.energy}/10 · 壓力 ${session.context.stress}/10`
                    : "尚未填寫 session 狀態"}
                </p>
              </div>
              <div className="session-actions">
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => onResume(session)}
                >
                  繼續／查看
                </button>
                <button
                  className="text-button danger-text"
                  type="button"
                  onClick={() => onDelete(session.manifest.sessionId)}
                >
                  刪除
                </button>
              </div>
            </article>
          ))
        )}
      </section>
    </main>
  );
}

export default function App() {
  const [view, setView] = useState<View>("home");
  const [session, setSession] = useState<AssessmentSession | null>(null);
  const [step, setStep] = useState<SessionStep>("consent");
  const [activeModule, setActiveModule] = useState<ModuleId | null>(null);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [activeSegmentId, setActiveSegmentId] = useState<string | null>(null);
  const [activePreSnapshotId, setActivePreSnapshotId] = useState<string | null>(
    null,
  );
  const [preReason, setPreReason] = useState<"start" | "resume">("start");
  const [sessions, setSessions] = useState<AssessmentSession[]>([]);
  const [notice, setNotice] = useState("");
  const sessionRef = useRef<AssessmentSession | null>(null);
  const activeModuleRef = useRef<ModuleId | null>(null);
  const activeRunIdRef = useRef<string | null>(null);
  const flowGenerationRef = useRef(0);
  const interruptingRef = useRef<string | null>(null);

  const advanceFlow = useCallback(() => {
    flowGenerationRef.current += 1;
    interruptingRef.current = null;
  }, []);
  const activateModule = useCallback(
    (moduleId: ModuleId, runId: string, segmentId: string) => {
      activeModuleRef.current = moduleId;
      activeRunIdRef.current = runId;
      setActiveModule(moduleId);
      setActiveRunId(runId);
      setActiveSegmentId(segmentId);
    },
    [],
  );
  const clearActiveModule = useCallback(() => {
    activeModuleRef.current = null;
    activeRunIdRef.current = null;
    setActiveModule(null);
    setActiveRunId(null);
    setActiveSegmentId(null);
    setActivePreSnapshotId(null);
  }, []);
  const guardFor = useCallback(
    (sessionId: string, moduleId?: ModuleId, runId?: string): SessionGuard => ({
      sessionId,
      generation: flowGenerationRef.current,
      moduleId,
      runId,
    }),
    [],
  );
  const guardIsCurrent = useCallback((guard: SessionGuard) => {
    const current = sessionRef.current;
    return sessionGuardMatches(guard, {
      sessionId: current?.manifest.sessionId ?? null,
      generation: flowGenerationRef.current,
      moduleId: activeModuleRef.current,
      runId: activeRunIdRef.current,
    });
  }, []);

  const adoptSession = useCallback(
    (next: AssessmentSession, guard?: SessionGuard) => {
      if (guard && !guardIsCurrent(guard)) return false;
      const current = sessionRef.current;
      if (!current || current.manifest.sessionId !== next.manifest.sessionId)
        return false;
      if (current.manifest.revision > next.manifest.revision) return false;
      sessionRef.current = next;
      setSession(next);
      return true;
    },
    [guardIsCurrent],
  );

  const refreshSessions = useCallback(
    async () => setSessions(await listSessions()),
    [],
  );
  const addQualityFlag = useCallback(
    (flag: QualityFlag) => {
      const current = sessionRef.current;
      if (!current) return;
      const guardedModule = flag.moduleId ?? activeModuleRef.current ?? undefined;
      const guardedRun =
        guardedModule === activeModuleRef.current
          ? activeRunIdRef.current ?? undefined
          : undefined;
      const guard = guardFor(
        current.manifest.sessionId,
        guardedModule,
        guardedRun,
      );
      void updateSession(current.manifest.sessionId, (latest) => ({
        ...latest,
        qualityFlags: [...latest.qualityFlags, flag],
      }))
        .then((next) => adoptSession(next, guard))
        .catch(() => setNotice("品質旗標未能寫入本機。"));
    },
    [adoptSession, guardFor],
  );
  useEffect(() => {
    void refreshSessions();
  }, [refreshSessions]);

  useEffect(() => {
    if (!activeModule || step !== "module-active") return;
    let hiddenAt: number | null = null;
    let affectedTrialId: string | undefined;
    const finishInterval = () => {
      if (hiddenAt === null) return;
      const endedAt = performance.now();
      addQualityFlag(
        focusLossFlag(
          activeModule,
          affectedTrialId,
          hiddenAt,
          Math.max(hiddenAt, endedAt),
        ),
      );
      hiddenAt = null;
      affectedTrialId = undefined;
    };
    const visibility = () => {
      if (document.visibilityState === "hidden" && hiddenAt === null) {
        hiddenAt = performance.now();
        affectedTrialId =
          sessionRef.current?.checkpoints[activeModule]?.activeTrialId;
      } else if (document.visibilityState === "visible") finishInterval();
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      finishInterval();
    };
  }, [activeModule, step, addQualityFlag]);

  const start = (flow: "full" | "single", modules: ModuleId[]) => {
    const next = freshSession(flow, modules);
    advanceFlow();
    clearActiveModule();
    sessionRef.current = next;
    setSession(next);
    setStep("consent");
    setNotice("");
  };
  const startFull = () => start("full", moduleOrder);
  const startSingle = (id: ModuleId) => start("single", [id]);
  const accept = async (next: AssessmentSession) => {
    const guard = guardFor(next.manifest.sessionId);
    try {
      const persisted = await saveSession(next);
      if (adoptSession(persisted, guard)) setStep("context");
      void refreshSessions();
    } catch {
      setNotice("無法建立本機 session，尚未開始施測。請檢查瀏覽器儲存空間。");
    }
  };

  const saveContext = async (
    context: SessionContextSnapshot,
    inputProfile: InputProfile,
  ) => {
    const current = sessionRef.current;
    if (!current) return;
    const guard = guardFor(current.manifest.sessionId);
    try {
      const estimatedRefreshHz = await estimateRefreshRate(45).catch(
        () => null,
      );
      if (!guardIsCurrent(guard)) return;
      const persisted = await updateSession(
        current.manifest.sessionId,
        (latest) => ({
          ...latest,
          context,
          contexts: [
            ...latest.contexts.filter((item) => item.kind !== "session"),
            context,
          ],
          deviceProfile: captureDeviceProfile(
            inputProfile,
            estimatedRefreshHz,
          ),
        }),
      );
      if (adoptSession(persisted, guard)) setStep("menu");
      void refreshSessions();
    } catch {
      setNotice("Session 狀態未能保存，流程尚未開始。");
    }
  };

  const beginModule = (moduleId: ModuleId) => {
    const current = sessionRef.current;
    if (!current) return;
    const assignmentIssue = moduleAssignmentIssue(current, moduleId);
    if (assignmentIssue) {
      setNotice(assignmentIssue);
      setStep("menu");
      return;
    }
    const checkpoint = asFlowCheckpoint(current.checkpoints[moduleId]);
    if (checkpoint?.status === "awaiting-post" && !checkpoint.pendingResult) {
      clearActiveModule();
      setNotice(
        "等待 post snapshot 的資料已損壞，無法安全完成；請保留或匯出既有紀錄，並建立新的 session。",
      );
      setStep("menu");
      return;
    }
    advanceFlow();
    setNotice("");
    if (checkpoint?.status === "awaiting-post" && checkpoint.pendingResult) {
      const latestPre = [...current.contexts]
        .reverse()
        .find(
          (item) =>
            item.kind === "module-pre" &&
            item.moduleId === moduleId &&
            item.runId === checkpoint.runId,
        );
      activateModule(
        moduleId,
        checkpoint.runId,
        latestPre?.kind === "module-pre"
          ? latestPre.segmentId
          : crypto.randomUUID(),
      );
      setStep("module-post");
      return;
    }
    activateModule(
      moduleId,
      checkpoint?.runId ?? crypto.randomUUID(),
      crypto.randomUUID(),
    );
    setActivePreSnapshotId(null);
    setPreReason(checkpoint ? "resume" : "start");
    setStep("module-pre");
  };

  const saveModulePre = async (snapshot: ModulePreSnapshot) => {
    const current = sessionRef.current;
    if (!current || !activeModule || !activeRunId) return;
    const moduleId = activeModule;
    const runId = activeRunId;
    const guard = guardFor(current.manifest.sessionId, moduleId, runId);
    if (
      snapshot.sessionId !== current.manifest.sessionId ||
      snapshot.moduleId !== moduleId ||
      snapshot.runId !== runId
    ) {
      setNotice("模組前狀態與目前 session/run 不一致，已拒絕保存。");
      return;
    }
    try {
      const persisted = await updateSession(
        current.manifest.sessionId,
        (latest) => {
          const previous = latest.checkpoints[moduleId];
          if (previous && previous.runId !== runId)
            throw new Error("模組 run 已變更，拒絕過期的 pre snapshot。");
          const checkpoint: ModuleCheckpoint = previous
            ? {
                ...previous,
                runId,
                status: "in-progress",
                updatedAt: snapshot.capturedAt,
                contextBeforeIds: Array.from(
                  new Set([...previous.contextBeforeIds, snapshot.id]),
                ),
                pendingResult: undefined,
              }
            : {
                moduleId,
                runId,
                status: "in-progress",
                startedAt: snapshot.capturedAt,
                updatedAt: snapshot.capturedAt,
                nextTrialIndex: 0,
                contextBeforeIds: [snapshot.id],
                trials: [],
                events: [],
                artifacts: [],
                state: {},
              };
          return {
            ...latest,
            contexts: [...latest.contexts, snapshot],
            checkpoints: {
              ...latest.checkpoints,
              [moduleId]: checkpoint,
            },
          };
        },
      );
      if (adoptSession(persisted, guard)) {
        setActivePreSnapshotId(snapshot.id);
        setStep("module-active");
      }
    } catch {
      setNotice("模組前狀態未能保存，因此尚未開始刺激。");
    }
  };

  const checkpointModule = useCallback(
    async (
      checkpoint: ModuleCheckpoint,
      audioArtifacts: AudioArtifact[] = [],
    ) => {
      const current = sessionRef.current;
      if (!current) throw new Error("Session is not active.");
      const guard = guardFor(
        current.manifest.sessionId,
        checkpoint.moduleId,
        checkpoint.runId,
      );
      if (!guardIsCurrent(guard))
        throw new Error("拒絕寫入已離開或已更換 run 的 checkpoint。");
      const persisted = await saveCheckpointBundle(
        current.manifest.sessionId,
        checkpoint,
        audioArtifacts,
      );
      adoptSession(persisted, guard);
    },
    [adoptSession, guardFor, guardIsCurrent],
  );

  const completeModuleCandidate = useCallback(
    async (result: ModuleResult) => {
      const current = sessionRef.current;
      if (!current) return;
      const guard = guardFor(
        current.manifest.sessionId,
        result.moduleId,
        result.runId,
      );
      if (!guardIsCurrent(guard)) return;
      try {
        const persisted = await updateSession(
          current.manifest.sessionId,
          (latest) => {
            const measured = applyVisibilityQuality(result, latest.qualityFlags);
            const previous = latest.checkpoints[measured.moduleId];
            if (!previous || previous.runId !== measured.runId)
              throw new Error("模組 run 已變更，拒絕過期的完成結果。");
            const awaiting: ModuleCheckpoint = {
              moduleId: measured.moduleId,
              runId: measured.runId,
              status: "awaiting-post",
              startedAt: previous?.startedAt ?? measured.startedAt,
              updatedAt: new Date().toISOString(),
              nextTrialIndex: measured.trials.length,
              contextBeforeIds: measured.contextBeforeIds,
              trials: measured.trials,
              events: measured.events,
              artifacts: measured.artifacts,
              state: previous?.state ?? {},
              pendingResult: measured,
            };
            return {
              ...latest,
              checkpoints: {
                ...latest.checkpoints,
                [measured.moduleId]: awaiting,
              },
            };
          },
        );
        if (adoptSession(persisted, guard)) setStep("module-post");
      } catch {
        setNotice("完成結果未能進入 post snapshot；checkpoint 已停止前進。");
      }
    },
    [adoptSession, guardFor, guardIsCurrent],
  );

  const saveModulePost = async (snapshot: ModulePostSnapshot) => {
    const current = sessionRef.current;
    if (!current || !activeModule || !activeRunId) return;
    const moduleId = activeModule;
    const runId = activeRunId;
    const guard = guardFor(current.manifest.sessionId, moduleId, runId);
    if (
      snapshot.sessionId !== current.manifest.sessionId ||
      snapshot.moduleId !== moduleId ||
      snapshot.runId !== runId
    ) {
      setNotice("模組後狀態與目前 session/run 不一致，已拒絕保存。");
      return;
    }
    try {
      const persisted = await updateSession(
        current.manifest.sessionId,
        (latest) => {
          const checkpoint = asFlowCheckpoint(
            latest.checkpoints[moduleId],
          );
          if (
            checkpoint?.status !== "awaiting-post" ||
            !checkpoint.pendingResult ||
            checkpoint.runId !== runId
          )
            throw new Error("找不到等待 post snapshot 的模組結果。");
          const measured = applyVisibilityQuality(
            checkpoint.pendingResult,
            latest.qualityFlags,
          );
          const result: ModuleResult = {
            ...measured,
            postSnapshotId: snapshot.id,
            contextAfterId: snapshot.id,
            trials: measured.trials.map((trial) => ({
              ...trial,
              contextAfterId: snapshot.id,
            })),
          };
          const checkpoints = { ...latest.checkpoints };
          delete checkpoints[moduleId];
          const completedModules = Array.from(
            new Set([...latest.manifest.completedModules, moduleId]),
          );
          const artifactMap = new Map(
            [...latest.artifacts, ...result.artifacts].map((artifact) => [
              artifact.id,
              artifact,
            ]),
          );
          const base: AssessmentSession = {
            ...latest,
            manifest: { ...latest.manifest, completedModules },
            contexts: [...latest.contexts, snapshot],
            modules: { ...latest.modules, [moduleId]: result },
            checkpoints,
            artifacts: [...artifactMap.values()],
          };
          return { ...base, ...deriveEvidence(base) };
        },
      );
      if (!adoptSession(persisted, guard)) return;
      const finished = persisted.manifest.requestedModules.every((moduleId) =>
        persisted.manifest.completedModules.includes(moduleId),
      );
      advanceFlow();
      clearActiveModule();
      setStep(finished ? "report" : "menu");
      void refreshSessions();
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "模組後狀態未能保存。",
      );
    }
  };

  const interruptModule = useCallback(
    async (checkpoint?: ModuleCheckpoint) => {
      const current = sessionRef.current;
      const moduleId = checkpoint?.moduleId ?? activeModuleRef.current;
      const runId = checkpoint?.runId ?? activeRunIdRef.current;
      if (!current || !moduleId || !runId) return;
      const interruptKey = `${current.manifest.sessionId}:${moduleId}:${runId}:${flowGenerationRef.current}`;
      if (interruptingRef.current === interruptKey) return;
      const guard = guardFor(current.manifest.sessionId, moduleId, runId);
      if (!guardIsCurrent(guard)) return;
      interruptingRef.current = interruptKey;
      try {
        const persisted = await updateSession(
          current.manifest.sessionId,
          (latest) => {
            const previous = checkpoint ?? latest.checkpoints[moduleId];
            if (!previous) return latest;
            if (previous.runId !== runId)
              throw new Error("模組 run 已變更，拒絕過期的中斷結果。");
            const interrupted: ModuleCheckpoint = {
              ...previous,
              status: "interrupted",
              updatedAt: new Date().toISOString(),
              pendingResult: undefined,
            };
            return {
              ...latest,
              checkpoints: {
                ...latest.checkpoints,
                [moduleId]: interrupted,
              },
              qualityFlags: [
                ...latest.qualityFlags,
                interruptionFlag(moduleId, interrupted.activeTrialId),
              ],
            };
          },
        );
        if (!adoptSession(persisted, guard)) return;
        advanceFlow();
        sessionRef.current = null;
        setSession(null);
        clearActiveModule();
        setView("home");
        void refreshSessions();
      } catch {
        if (interruptingRef.current === interruptKey)
          interruptingRef.current = null;
        setNotice("中斷 checkpoint 未能保存；請勿關閉頁面並再試一次。");
      }
    },
    [
      adoptSession,
      advanceFlow,
      clearActiveModule,
      guardFor,
      guardIsCurrent,
      refreshSessions,
    ],
  );

  const pause = () => {
    advanceFlow();
    sessionRef.current = null;
    setSession(null);
    clearActiveModule();
    setView("home");
    void refreshSessions();
  };

  const resume = (item: AssessmentSession) => {
    advanceFlow();
    clearActiveModule();
    sessionRef.current = item;
    setSession(item);
    const awaiting = Object.entries(item.checkpoints).find(
      ([, checkpoint]) => checkpoint?.status === "awaiting-post",
    );
    if (awaiting) {
      const [moduleId, rawCheckpoint] = awaiting as [
        ModuleId,
        ModuleCheckpoint,
      ];
      const checkpoint = asFlowCheckpoint(rawCheckpoint);
      if (!checkpoint?.pendingResult) {
        setNotice(
          "等待 post snapshot 的 checkpoint 缺少完成結果，已回到模組選單；請勿繼續這個損壞的 run。",
        );
        setStep("menu");
        setView("home");
        return;
      }
      const latestPre = [...item.contexts]
        .reverse()
        .find(
          (context) =>
            context.kind === "module-pre" &&
            context.moduleId === moduleId &&
            context.runId === checkpoint?.runId,
        );
      activateModule(
        moduleId,
        checkpoint.runId,
        latestPre?.kind === "module-pre"
          ? latestPre.segmentId
          : crypto.randomUUID(),
      );
      setStep("module-post");
    } else if (!item.manifest.consent.nonDiagnosticAccepted) {
      setStep("consent");
    } else if (!item.context) {
      setStep("context");
    } else {
      const finished = item.manifest.requestedModules.every((moduleId) =>
        item.manifest.completedModules.includes(moduleId),
      );
      setStep(finished ? "report" : "menu");
    }
    setView("home");
  };
  const remove = async (id: string) => {
    if (!window.confirm("確定刪除這份本機紀錄與相關錄音？此動作無法復原。"))
      return;
    await deleteSession(id);
    refreshSessions();
  };
  const importFile = async (file: File) => {
    try {
      const imported = await importAnalysisZip(file);
      await saveImportedPackage(imported.session, imported.audioArtifacts);
      setNotice("分析包已匯入這台裝置。");
      void refreshSessions();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "匯入失敗");
    }
  };

  let shell = null;
  if (session) {
    if (
      activeModule &&
      activeRunId &&
      activeSegmentId &&
      step === "module-pre" &&
      session.context
    )
      shell = (
        <ModuleSnapshotForm
          key={`pre-${activeRunId}-${activeSegmentId}`}
          kind="pre"
          sessionId={session.manifest.sessionId}
          moduleId={activeModule}
          runId={activeRunId}
          segmentId={activeSegmentId}
          reason={preReason}
          context={session.context}
          onSubmit={(snapshot) =>
            snapshot.kind === "module-pre"
              ? saveModulePre(snapshot)
              : Promise.resolve()
          }
          onCancel={() => {
            advanceFlow();
            clearActiveModule();
            setStep("menu");
          }}
        />
      );
    else if (
      activeModule &&
      activeRunId &&
      activePreSnapshotId &&
      step === "module-active"
    ) {
      const assignment = session.manifest.assignments[activeModule];
      if (!assignment || moduleAssignmentIssue(session, activeModule))
        shell = (
          <main className="flow-page">
            <section className="consent-card">
              <h1>這份 session 缺少可重現題本設定。</h1>
              <p>為避免產生不可追溯 trial，這個模組沒有啟動。</p>
              <button className="secondary-button" onClick={pause}>
                返回首頁
              </button>
            </section>
          </main>
        );
      else
        shell = (
          <ModuleRunner
            moduleId={activeModule}
            sessionId={session.manifest.sessionId}
            runId={activeRunId}
            assignment={assignment}
            inputProfile={session.deviceProfile.inputProfile}
            deviceProfile={session.deviceProfile}
            contextBeforeId={activePreSnapshotId}
            checkpoint={session.checkpoints[activeModule]}
            onCheckpoint={checkpointModule}
            onComplete={(result) => void completeModuleCandidate(result)}
            onExit={interruptModule}
            onQualityFlag={addQualityFlag}
          />
        );
    } else if (
      activeModule &&
      activeRunId &&
      activeSegmentId &&
      step === "module-post" &&
      session.context
    )
      shell = (
        <ModuleSnapshotForm
          key={`post-${activeRunId}-${activeSegmentId}`}
          kind="post"
          sessionId={session.manifest.sessionId}
          moduleId={activeModule}
          runId={activeRunId}
          segmentId={activeSegmentId}
          reason="resume"
          context={session.context}
          onSubmit={(snapshot) =>
            snapshot.kind === "module-post"
              ? saveModulePost(snapshot)
              : Promise.resolve()
          }
          onCancel={pause}
        />
      );
    else if (step === "consent")
      shell = <Consent session={session} onAccept={accept} onCancel={pause} />;
    else if (step === "context")
      shell = <ContextForm onSubmit={saveContext} onCancel={pause} />;
    else if (step === "report")
      shell = <Report session={session} onBack={() => setStep("menu")} />;
    else
      shell = (
        <SessionMenu
          session={session}
          notice={notice}
          onStart={beginModule}
          onReport={() => setStep("report")}
          onPause={pause}
        />
      );
  }

  if (shell) return shell;
  return (
    <div className="app-shell">
      <Header view={view} onNavigate={setView} />
      {notice && (
        <button className="notice" type="button" onClick={() => setNotice("")}>
          {notice} ×
        </button>
      )}
      {view === "home" && (
        <Home onStart={startFull} onSingle={startSingle} onNavigate={setView} />
      )}
      {view === "model" && <ModelPage onSingle={startSingle} />}
      {view === "sessions" && (
        <SessionsPage
          sessions={sessions}
          onResume={resume}
          onDelete={remove}
          onImport={importFile}
        />
      )}
      {view === "about" && <AboutPage />}
    </div>
  );
}
