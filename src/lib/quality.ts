import type { ModuleId, QualityFlag } from "../types";

const flag = (code: string, severity: QualityFlag["severity"], message: string, moduleId?: ModuleId): QualityFlag => ({
  code,
  severity,
  message,
  moduleId,
  wallTime: new Date().toISOString(),
  monotonicMs: performance.now(),
});

export const focusLossFlag = (moduleId: ModuleId) =>
  flag("focus-lost", "warning", "施測中頁面曾失焦；反應時間需謹慎解讀。", moduleId);

export const microphoneDeniedFlag = () =>
  flag("microphone-denied", "warning", "麥克風不可用或權限被拒絕；本題沒有音檔。", "spoken-expression");

export const interruptionFlag = (moduleId: ModuleId) =>
  flag("module-interrupted", "info", "模組在完成前中斷；未完成試次不納入報告。", moduleId);
