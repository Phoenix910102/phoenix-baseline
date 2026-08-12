# 版本化資料模型 / Versioned public contracts

目前 schema 與 protocol 版本皆為 `0.1.0`，Zod runtime schemas 位於 `src/types.ts`。

| 介面 | 用途 | 可追溯規則 |
|---|---|---|
| `ProtocolDefinition` | 模組目的、程序、混淆、最低證據、能與不能說 | 每個定義有獨立 `version` |
| `SessionManifest` | session、版本、時區、流程、同意與完成狀態 | 匯入前 runtime validation |
| `TrialEvent` | 回應、預按、失焦、鍵擊、錄音等事件 | `wallTime` + `monotonicMs` + trial index |
| `ContextSnapshot` | session 前的生理、用藥時距與環境狀態 | 與 session 一對一，不視為能力分數 |
| `QualityFlag` | 影響可解讀性的事件 | severity 為 info/warning/invalidating |
| `DerivedMetric` | 版本化演算法輸出 | `sourceTrialIds` 回到原始 trial |
| `EvidenceClaim` | 人類可讀結論與限制 | 列出 `metricIds`、strength、limitations |

完整 ZIP 目前含 `manifest.json`、`context.json`、`modules.json`、`summary.json`、`quality-flags.json`、`metrics.json`、`claims.json`、README 與 `checksums.json`；音檔為選填。匯入會逐檔驗證 SHA-256，任何遺失或內容變動都拒絕。

相容性原則：patch 可修正不改語意的錯誤；minor 可以新增 optional 欄位／模組；破壞欄位語意或移除欄位必須 major 版本並提供 migration。
