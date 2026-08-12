# Codex for Open Source 申請敘事草案

> 此文件是 v0.1 後的誠實申請底稿，不代表已申請或保證入選。正式送件前要更新 release、CI、demo、issue／PR 與維護紀錄。

## 可驗證 OSS 價值

Phoenix Baseline 提供可直接執行的 local-first PWA、版本化 protocol/schema、逐 trial 追溯、合成測試資料、checksum 匯出與不越界的 evidence claim 模型。其他患者社群、HCI／N-of-1 研究者與開發者可重用協議介面，而不必接受單一雲端平台。

## 患者資料自主

專案源自一種常見但易被忽略的匿名需求：一個人的表現會隨睡眠、壓力、感覺負荷、藥物時距與表達方式變動，單一總分難以說明「何時卡住、何時能做」。核心無帳號、無遙測、不自動上傳；音檔與完整鍵擊在匯出時仍需分別同意。

## 現有工具缺口

許多測驗只提供總分，許多健康 app 又把資料放在廠商雲端。兩者通常欠缺：跨模組共同時間線、可回到 trial 的結論、狀態／環境 context、明確品質旗標，以及「不能下什麼結論」的機器可讀邊界。

## 可重用協議與 schema

`ProtocolDefinition`、`SessionManifest`、`TrialEvent`、`ContextSnapshot`、`QualityFlag`、`DerivedMetric`、`EvidenceClaim` 都有 runtime validation 與版本策略。CI 僅用合成資料，讓外部貢獻者可以測試而不接觸患者紀錄。

## 持續維護責任

維護者承諾公開 roadmap、security policy、contribution guide、版本 release notes 與已知限制；優先處理資料遺失、隱私、可追溯性與臨床誤導風險。正式申請時應附上：綠色 CI、v0.1.0 release、可操作 Pages demo、至少數週維護活動與具體下一步 issue。

## 不會宣稱

不以個人診斷作為行銷證據，不誇大患者療效，不宣稱醫療認證、常模效度、高命中率或保證獲得方案資格。
