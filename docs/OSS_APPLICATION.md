# Codex for Open Source 申請敘事草案

> 此文件是 Phoenix Baseline 獨立 repo 的誠實申請底稿，不代表已送件、獲得方案或保證入選。正式送件前必須更新 release、CI、demo、issue／PR、維護時間與外部回饋。

## 一句話定位

Phoenix Baseline 是 patient-led、local-first 的可重現個人衡鑑基礎設施：它讓每個描述性結果回到原始 trial、狀態、題本版本、時鐘 epoch、裝置與品質限制，而不是把一次表現壓成診斷或總分。

## 可驗證 OSS 價值

專案提供可直接執行的 PWA、版本化 protocol/schema、deterministic form assignment、typed trial events、durable checkpoints、context 前後快照、構念級 metrics/claims、JSONL 分析包、checksum 匯入與保守 legacy migration。其他患者社群、HCI／N-of-1 研究者及開發者可以重用資料契約與測量工程元件，而不必依賴單一商業雲端。

v0.1.1 的價值不在增加更多測驗，而在修正會破壞解釋力的工程問題：刺激不再從 React state request 起算；輸入模式不混合；預按補題；正式 trial 不逐題訓練策略；題本與 foreperiod 可重現；module pre/post、partial checkpoint 與 artifact 關聯不再悄悄遺失。

## 患者資料自主

專案源自匿名的 lived-experience 問題：同一個人的表現可能隨睡眠、壓力、感覺負荷、藥物時距、被打斷與表達方式改變，單一總分難以說明「何時卡住、什麼條件有幫助」。這個故事只用來定義問題，不作療效證據。

核心無帳號、無遙測、不自動上傳。資料保存在 IndexedDB；摘要、完整文字事件與音檔 bytes 有不同匯出界線。公開 repo、CI、demo、issue 與 PR 禁止真實健康、錄音、身分及鍵擊資料，只能使用合成 fixture。

## 現有工具缺口

許多測驗只交付總分，許多健康 app 又要求把資料交給廠商雲端。兩者經常欠缺：跨模組共同時間線、可回到 trial 的結論、狀態／環境 context、可重現 form、耐久 partial save、artifact 關聯、品質區間，以及機器可讀的「不能下什麼結論」。

Phoenix Baseline 不宣稱瀏覽器可以取代實驗室硬體，而是把已知誤差來源變成可以檢查、比較及改進的資料。`performance.timeOrigin`、`clockEpochId`、DOM event timestamps 與 rAF presentation stamps 提高 provenance，但不是 photodiode 或 response-box 認證。

## 可重用協議與 schema

`BuildInfo`、`ProtocolDefinition`、`SessionManifest`、`ProtocolAssignment`、`DeviceProfile`、`ContextSnapshot`、`TrialRecord`、`TrialEvent`、`ModuleCheckpoint`、`AudioArtifactMetadata`、`QualityFlag`、`DerivedMetric` 及 `EvidenceClaim` 都有明確版本或 runtime validation。

完整包同時保留巢狀 session 與平坦 JSONL，另有 `analysis-index.md`、artifact metadata 和 SHA-256。Schema `0.2.0` 可載入 `0.1.0` legacy data，但會明列無 seed、無 clock scope 等限制，而非捏造完整性。

## 持續維護責任

維護順序為：

1. v0.1.1 Measurement Integrity；
2. v0.2 Paired Expression；
3. v0.3 Goal Continuity；
4. v0.4 Spatial and Search；
5. v0.5 Math Mechanism Probe。

維護者承諾公開 roadmap、security policy、contribution guide、release notes、migration 與已知限制；優先處理資料遺失、隱私、可追溯性及臨床誤導風險。正式申請應附上綠色 CI、公開 v0.1.1 release、可操作 Pages demo、具體 issues、數週以上維護活動，以及回應 review 的 commit／PR 證據。

## 申請前 gate

- main branch CI 與 Pages 部署成功；
- v0.1.1 tag/release 與 changelog 已公開；
- 合成 fixture 覆蓋 seed、預按 replacement、IME、checkpoint、audio artifact 與 ZIP round-trip；
- README 與 demo 清楚標示 local-first、non-diagnostic 及 timing 限制；
- 至少一段持續維護紀錄與外部 issue／review 回應；
- 真實個人資料未進入 GitHub history。

## 不會宣稱

不以個人診斷作為行銷證據，不誇大患者療效，不宣稱醫療認證、臨床效度、常模效度、實驗室級 timing、高命中率或保證獲得方案資格。CI 綠燈只證明目前軟體測試通過，不證明心理計量或硬體量測已被驗證。
