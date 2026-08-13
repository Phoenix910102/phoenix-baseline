import type { ModuleId, QualityFlag } from "../types";
import { nowStamp } from "./time";

const flag = (
  code: string,
  severity: QualityFlag["severity"],
  message: string,
  options: {
    moduleId?: ModuleId;
    trialId?: string;
    startedAtMonotonicMs?: number;
    endedAtMonotonicMs?: number;
  } = {},
): QualityFlag => ({
  id: crypto.randomUUID(),
  code,
  severity,
  message,
  ...options,
  ...nowStamp(),
});

export const focusLossFlag = (
  moduleId: ModuleId,
  trialId: string | undefined,
  startedAtMonotonicMs: number,
  endedAtMonotonicMs: number,
) =>
  flag(
    "focus-lost",
    "warning",
    "此 trial 的施測頁面曾失焦；其反應時間不應納入主要分布。",
    {
      moduleId,
      trialId,
      startedAtMonotonicMs,
      endedAtMonotonicMs,
    },
  );

export const microphoneDeniedFlag = (trialId?: string) =>
  flag(
    "microphone-denied",
    "warning",
    "麥克風不可用或權限被拒絕；本題沒有音檔。",
    { moduleId: "spoken-expression", trialId },
  );

export const interruptionFlag = (moduleId: ModuleId, trialId?: string) =>
  flag(
    "module-interrupted",
    "info",
    "模組在完成前中斷；已完成 trial 已保存，受污染 trial 將在續作時替換。",
    { moduleId, trialId },
  );

export const storageFailureFlag = (moduleId: ModuleId, trialId?: string) =>
  flag(
    "checkpoint-storage-failed",
    "invalidating",
    "本機 checkpoint 寫入失敗，流程已停止以避免無聲遺失資料。",
    { moduleId, trialId },
  );
