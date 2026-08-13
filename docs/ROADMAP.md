# Roadmap

版本以「可驗證、可維護、資料自主」為 release gate，不以日期承諾。新增模組前，先確保既有資料知道何時、以哪個 form／seed、在哪種狀態與品質條件下產生。

## 版本順序

- **v0.1.1 — Measurement Integrity**：rAF presentation stamps、DOM event/monotonic clock 對齊、`timeOrigin`／`clockEpochId`、輸入模式鎖定、預按 replacement、正式中性回饋、deterministic forms、module pre/post、per-trial checkpoint、`awaiting-post`、typed events、IME-aware typing、audio calibration、JSONL 分析包及 legacy migration。
- **v0.2 — Paired Expression**：同 prompt 的即時口說、準備後口說、即時打字、先打字再朗讀；建立人工不流暢事件標註器。自動模型只能提出候選時間點，不作診斷。
- **v0.3 — Goal Continuity**：無／低／高負荷中斷、回到原任務、未來意圖，以及學習—自由回憶—提示—辨認—延遲提取。保存自行提示與主觀記憶判斷。
- **v0.4 — Spatial and Search**：真正的空間格點順／倒序、serial-position error、視覺搜尋 set size、目標存在／不存在、單／多特徵及視覺雜亂成本。
- **v0.5 — Math Mechanism Probe**：先以 24–36 題原創小型 Q-matrix 交叉心算／可寫步驟、限時／不限時、符號／文字、公式提供／自行提取與單／多步，再決定物理、化學擴張。
- **v0.6 — Sensory and N-of-1**：感覺／內感覺日誌、衣物、溫度與環境條件卡、條件順序平衡、washout、預先登錄及缺測處理。
- **v0.7 — Wearable and Camera Adapters**：來源、同意、演算法版本、缺值與時鐘校正；先支援可攜匯入／匯出，不建立患者資料雲。
- **v0.8 — VR Session Recorder**：只有桌面事件鏈已能穩定保存 onset → response → speech → action → quality 後，才將同一 scenario protocol 搬入 OpenXR，建立眼—頭—手—語音—場景共同時間線與暈動旗標。
- **v1.0 — Open Assessment Ecosystem**：穩定 protocol registry、外掛 SDK、schema migrations、雙語研究匯出與治理流程。

## 九日 anchor 工作流

短版 anchor 是 roadmap 內的 protocol 工作，不應誤稱 v0.1.1 已完成的功能：

- 第 1–2 日作熟悉與練習，不納入穩定基線；
- 第 3–9 日每天一至兩次 4–6 分鐘 anchor；
- anchor 目標為短反應、短選擇反應、狀態快照與未來的短 spatial task；
- Paired Expression 與 Goal Continuity 各重測約 3 次；
- Math Mechanism Probe 使用不同且版本化的 forms；
- 報告分離練習趨勢、session 間波動、session 內疲勞、時段、狀態時距、順序、form、裝置與條件。

## 持續性 release gates

- 合成資料 CI、schema／migration／round-trip 測試及資料遺失 fail-closed；
- keyboard、pointer、中文 IME、麥克風拒絕／中斷及 visibility loss 測試；
- 行動裝置與瀏覽器 timing characterization；
- 外部 timing 驗證若尚未完成，文件與 UI 必須持續明說；
- 不以 CI、demo 或單人資料宣稱臨床效度、常模或療效；
- 無障礙、威脅模型、社群維護及外部方法審查。
