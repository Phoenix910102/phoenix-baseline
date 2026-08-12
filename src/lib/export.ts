import { strToU8, unzipSync, zipSync } from "fflate";
import { AssessmentSessionSchema, type AssessmentSession, type ExportOptions } from "../types";
import { getSessionAudio } from "./db";

const encoder = new TextEncoder();

const readBlob = async (blob: Blob): Promise<ArrayBuffer> => {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.readAsArrayBuffer(blob);
  });
};

export const sha256 = async (value: string | Uint8Array) => {
  const bytes = typeof value === "string" ? encoder.encode(value) : value;
  const hash = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer as ArrayBuffer);
  return Array.from(new Uint8Array(hash)).map((part) => part.toString(16).padStart(2, "0")).join("");
};

export const summaryOf = (session: AssessmentSession) => ({
  schemaVersion: session.manifest.schemaVersion,
  protocolVersion: session.manifest.protocolVersion,
  sessionId: session.manifest.sessionId,
  createdAt: session.manifest.createdAt,
  context: session.context,
  completedModules: session.manifest.completedModules,
  moduleSummaries: Object.fromEntries(
    Object.entries(session.modules).filter(([, result]) => Boolean(result)).map(([id, result]) => [id, result?.summary]),
  ),
  qualityFlags: session.qualityFlags,
  claims: session.claims,
  notice: "Personal descriptive data only. Not a diagnosis, IQ score, or population percentile.",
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
  saveBlob(new Blob([JSON.stringify(summaryOf(session), null, 2)], { type: "application/json" }), `phoenix-baseline-summary-${session.manifest.sessionId}.json`);
};

const stripSensitiveTyping = (session: AssessmentSession) => {
  const clone = structuredClone(session);
  const typing = clone.modules["typing-formation"];
  if (typing) typing.events = typing.events.filter((event) => event.type !== "keystroke");
  return clone;
};

export const buildAnalysisZip = async (session: AssessmentSession, options: ExportOptions) => {
  const safeSession = options.includeKeystrokes ? session : stripSensitiveTyping(session);
  const files: Record<string, Uint8Array> = {};
  const manifest = JSON.stringify(safeSession.manifest, null, 2);
  const context = JSON.stringify(safeSession.context ?? {}, null, 2);
  const modules = JSON.stringify(safeSession.modules, null, 2);
  const summary = JSON.stringify(summaryOf(safeSession), null, 2);
  files["manifest.json"] = strToU8(manifest);
  files["context.json"] = strToU8(context);
  files["modules.json"] = strToU8(modules);
  files["summary.json"] = strToU8(summary);
  files["quality-flags.json"] = strToU8(JSON.stringify(safeSession.qualityFlags, null, 2));
  files["metrics.json"] = strToU8(JSON.stringify(safeSession.metrics, null, 2));
  files["claims.json"] = strToU8(JSON.stringify(safeSession.claims, null, 2));
  files["README.txt"] = strToU8("Phoenix Baseline analysis package\nContains personal, potentially sensitive data. Keep it private.\nNot a diagnosis or standardized score.\n");

  if (options.includeAudio) {
    const audio = await getSessionAudio(session.manifest.sessionId);
    for (const item of audio) {
      files[`audio/${item.promptId}-${item.id}.${item.mimeType.includes("ogg") ? "ogg" : "webm"}`] = new Uint8Array(await item.blob.arrayBuffer());
    }
  }

  const checksums: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(files)) checksums[name] = await sha256(bytes);
  files["checksums.json"] = strToU8(JSON.stringify(checksums, null, 2));
  return new Blob([zipSync(files, { level: 6 }) as BlobPart], { type: "application/zip" });
};

export const downloadAnalysisZip = async (session: AssessmentSession, options: ExportOptions) => {
  const blob = await buildAnalysisZip(session, options);
  saveBlob(blob, `phoenix-baseline-analysis-${session.manifest.sessionId}.zip`);
};

export const importAnalysisZip = async (file: File) => {
  const files = unzipSync(new Uint8Array(await readBlob(file)));
  const manifest = files["manifest.json"];
  const modules = files["modules.json"];
  if (!manifest || !modules) throw new Error("這不是完整的 Phoenix Baseline 分析包。缺少 manifest 或 modules。");
  const checksumFile = files["checksums.json"];
  if (!checksumFile) throw new Error("分析包缺少 checksums.json，無法確認內容完整性。");
  const checksums = JSON.parse(new TextDecoder().decode(checksumFile)) as Record<string, string>;
  for (const [name, expected] of Object.entries(checksums)) {
    const bytes = files[name];
    if (!bytes) throw new Error(`分析包缺少已列入校驗的檔案：${name}`);
    if (await sha256(bytes) !== expected) throw new Error(`分析包校驗失敗：${name} 可能已損毀或被修改。`);
  }
  const parsedManifest = JSON.parse(new TextDecoder().decode(manifest));
  const parsedModules = JSON.parse(new TextDecoder().decode(modules));
  const context = files["context.json"] ? JSON.parse(new TextDecoder().decode(files["context.json"])) : undefined;
  const qualityFlags = files["quality-flags.json"] ? JSON.parse(new TextDecoder().decode(files["quality-flags.json"])) : [];
  const metrics = files["metrics.json"] ? JSON.parse(new TextDecoder().decode(files["metrics.json"])) : [];
  const claims = files["claims.json"] ? JSON.parse(new TextDecoder().decode(files["claims.json"])) : [];
  return AssessmentSessionSchema.parse({
    manifest: parsedManifest,
    context,
    modules: parsedModules,
    qualityFlags,
    metrics,
    claims,
  });
};
