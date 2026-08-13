# 版本化資料模型 / Versioned public contracts

v0.1.1 使用 protocol `0.1.1` 與 schema `0.2.0`。Zod runtime schemas 位於 `src/types.ts`；trial events 另有 discriminated event type、event phase 與 event-schema version。

| 介面 | 用途 | 可追溯規則 |
|---|---|---|
| `BuildInfo` | app、commit、schema、protocol、service-worker 版本 | 匯出時固定建立資訊 |
| `ProtocolDefinition` | 模組目的、程序、混淆、最低證據、能與不能說 | 每個定義有獨立 `version` |
| `SessionManifest` | session、版本、時區、同意、流程、完成狀態與 assignment | 匯入前 runtime validation |
| `ProtocolAssignment` | form、seed、item bank、亂數演算法及條件順序 | 重現題本但不重建未保存的舊亂數 |
| `DeviceProfile` | browser、OS、screen、DPR、估計刷新率及輸入模式 | 裝置改變時不得靜默合併 timing |
| `ContextSnapshot` | session 背景，以及 module pre/post 狀態 | 以 ID、run、segment 與完整 timestamp 連結 |
| `TrialRecord` | condition、stimulus、response、timing、quality | 每個衍生值可回到實際 trial |
| `TrialEvent` | 呈現、回應、文字、錄音、失焦與 checkpoint 事件 | typed payload、wall/monotonic clock 及 trial ID |
| `ModuleCheckpoint` | 未完成或等待 post snapshot 的耐久進度 | `in-progress`、`interrupted`、`awaiting-post` |
| `AudioArtifactMetadata` | trial 與音檔／缺檔狀態的關聯 | `audioArtifactId` 不以檔名猜測 |
| `QualityFlag` | 影響可解讀性的區間或事件 | severity 為 info/warning/invalidating |
| `DerivedMetric` | 版本化演算法輸出 | 明列 unit、參數、source trial/event IDs |
| `EvidenceClaim` | 構念層級的人類可讀敘述與限制 | 列出 metric IDs、strength、limitations |

## 時鐘模型

所有時間事件保存：

- ISO 8601 `wallTime`；
- 同一頁面 epoch 內的 `monotonicMs`；
- `performance.timeOrigin`；
- `clockEpochId`；
- 適用時的 raw DOM `eventTimestampMs` 與 frame index。

`clockEpochId` 防止 reload 後把已重置的 `performance.now()` 誤接成同一時鐘。rAF presentation、DOM commit 與下一 frame 只提供軟體內部時間邊界，不能宣稱實體螢幕 onset 或硬體延遲已獲驗證。

## Context 與 checkpoint lifecycle

一個 session 有一份 `SessionContextSnapshot`，每次模組 run 可有一個或多個 `ModulePreSnapshot` segment，並在完成後有一份 `ModulePostSnapshot`。所有 trial 保存 `contextBeforeId`，完成結果另保存 `preSnapshotIds` 與 `postSnapshotId`。

每個 trial 在開始與完成時更新 checkpoint；開始紀錄包含 `activeTrialId` 與可序列化 pending state，讓 reload 後能把 orphan attempt 標成 invalid interrupted data：

1. `in-progress`：保存下一題及目前 durable trial/event/artifact；
2. `interrupted`：使用者離開或 capture 中斷，保留可解讀的部分資料；
3. `awaiting-post`：測量已結束，`pendingResult` 已保存，但 module-post 尚未完成；
4. post snapshot 成功後，pending result 取得 `postSnapshotId`，移入 completed modules 並清除 checkpoint。

`awaiting-post` 必須同時具有 `pendingResult`；其他狀態不得挾帶它。這項關聯由 runtime schema 與資料庫寫入檢查共同保護。`pagehide` 只能啟動 best-effort checkpoint，不構成瀏覽器終止前一定落盤的承諾。

## 完整分析 ZIP

完整分析包目前包含：

```text
manifest.json
build.json
device-profile.json
protocol-snapshot.json
context.json
contexts.jsonl
modules.json
checkpoints.json
trials.jsonl
events.jsonl
metrics.json
metrics.jsonl
claims.json
claims.jsonl
quality-flags.json
quality-flags.jsonl
artifacts.json
summary.json
analysis-index.md
README.txt
audio/                    # 只有另行勾選且存在的錄音
checksums.json
```

JSONL streams 將巢狀 session 攤平成跨日分析較方便的 contexts、trials、events、metrics、claims 與 quality flags；原始結構仍保留於 modules/checkpoints JSON。每個包內的 `analysis-index.md` 摘要該 session 的 modules、forms、裝置、音檔、中斷、版本、缺漏及不宜比較的情況。

完整文字輸入事件預設從 ZIP 排除，必須另行勾選；終稿仍屬模組結果資料。音檔二進位檔另有獨立勾選，`artifacts.json` 無論是否包含 bytes 都保留 status 與 trial 關係。匯入時逐檔檢查 SHA-256、拒絕未列入 checksum 的額外檔案，驗證 artifact 所指 trial，並把已包含的 audio 重新寫回 IndexedDB。

## Legacy migration

匯入 schema `0.1.0` 時會遷移到 `0.2.0`，保留原始值與 legacy event payload，並加上 `legacy-unseeded-form`、`legacy-clock-unscoped` 等限制。Migration 不會捏造不存在的完整 timestamps、random seed、硬體資訊或新的 metric 語意；這些 session 不能和原生 v0.1.1 session 當作完全等值 form。已完成的 legacy 資料仍可查看與匯出，但沒有可重現 assignment 的未完成 legacy 模組不得在新程序下續跑。

相容性原則：patch 可修正不改語意的錯誤；minor 可新增 optional 欄位／模組；任何破壞欄位語意或移除欄位的改動都必須提升 major schema version 並提供明確 migration。
