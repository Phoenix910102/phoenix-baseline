# v0.1.1 Measurement Integrity 方法學與協議

## 適用範圍

Phoenix Baseline v0.1.1 是 patient-led、local-first 的研究原型。以下規則描述目前軟體如何採集與整理資料，不是臨床效度、重測信度、群體常模或實驗室級計時的認證。

## 共通程序

使用者先接受「非診斷」與「本機資料」界線，再建立 `SessionContext`。它保存睡眠、完整醒來／最後進食／用藥 timestamp、咖啡因、能量、壓力、疼痛、熱不適、環境與自由註記，並衍生 `minutesSinceWake`、`minutesSinceMeal` 與 `minutesSinceMedication`。

每個模組開始前另填 `ModulePreSnapshot`，保存當下能量、壓力、疼痛、熱不適、分心與備註；量尺沒有預填中點。模組完成測量後填 `ModulePostSnapshot`，保存疲勞、費力、分心、不適與備註。前後快照使用完整 timestamp，並以 `runId`、`segmentId` 和 context ID 連回該次模組。

開始 session 時鎖定 keyboard 或 pointer 輸入及慣用手；鍵盤模式另保存使用者自陳 layout。反應模組不把 keyboard 與 pointer 混成同一分布。

## 時鐘與刺激呈現

每個事件保存 ISO 8601 `wallTime` 與 `performance.now()` 單調時間，另保存 `performance.timeOrigin` 和頁面載入週期的 `clockEpochId`。重新載入會建立新 clock epoch，因此不同 epoch 的裸 `performance.now()` 不得直接相減。

鍵盤與 pointer 事件同時保留原始 `event.timeStamp`。系統會辨認它是 time-origin-relative 或 epoch timestamp；無法合理對齊時退回 handler 的 `performance.now()`，並保留 dispatch delay 資訊。

反應任務不以 React state 更新當作刺激 onset。等待結束後，固定 DOM node 在下一個 `requestAnimationFrame` 內直接更新，保存 requested time、rAF timestamp、DOM mutation 後的 commit time、下一個 frame、frame index 與估計刷新率。反應間隔以正規化事件時間減去 presentation commit time 計算，未先四捨五入。

刷新率是由可見頁面上的 rAF intervals 估計，不等於螢幕硬體規格。rAF／DOM commit 仍不能告訴我們實體像素真正亮起的時刻；目前也沒有 photodiode、high-speed camera、response box 或跨裝置外部計時驗證。因此反應時間僅適合在同裝置、同瀏覽器、同輸入方式與相同 protocol 下作個人描述。CI 通過不構成 timing certification。

## 題本與亂數

每個 session 建立 root seed；每個模組保存 `rngSeed`、`formId`、`itemBankVersion`、`randomizationAlgorithmVersion`、`conditionOrder` 與是否可重現。foreperiod 由 seed、planned-trial ID 及 premature attempt 派生，因此補題不會無意改變後續題目的亂數流。

## 五個模組

### 1. 基礎反應與動作基線

本組依序包含：

1. 8 個短動作基線 trial；
2. 4 個簡單反應練習；
3. 48 個已呈現的正式簡單反應機會。

簡單反應的可重現 foreperiod 為 800–1800 ms，刺激後 1500 ms 無回應記為 missed。刺激呈現前的輸入記為 premature，但不消耗 planned opportunity；同一機會以新的 deterministic foreperiod 補做。Session 鎖定空白鍵或 pointer down，鍵盤 auto-repeat 不算新反應。

練習可顯示詳細回饋；正式階段只顯示中性間隔，不顯示正誤或逐題毫秒。摘要包含有效 trial 數、10/25/50/75/90 百分位、MAD、IQR、前後半變化、預按、漏答與動作基線偏移。這些都是該次瀏覽器程序中的描述統計。

### 2. 選擇反應／Go-No-Go

6 個練習後有 48 個正式 opportunity：18 左、18 右、12 No-Go。正式順序由 seed 重現，No-Go 不相鄰，同方向最多連續 3 次。foreperiod 為 500–1000 ms，刺激後 response window 為 1000 ms。

Go trial 無反應記 omission；No-Go 無反應記 correct inhibition；No-Go 按鍵記 inhibition error；方向錯誤另列 choice error。預按保留事件但補同一 planned opportunity。正式階段僅顯示中性間隔。摘要另保存 post-error slowing、repeat/switch 時間；這些指標仍須足夠有效 trial 與跨日重測才能穩定解讀。

### 3. 視覺呈現數字廣度

舊名稱「視覺工作記憶」改為「視覺呈現數字廣度」。數字可被轉成內在語音，因此此任務不能代表真正的視空間工作記憶。

順背／倒背順序由 seed 平衡；每方向先有簡短練習。數字逐一呈現，每項間隔 700 ms、可見 520 ms。正式順背從長度 3、倒背從長度 2 開始，每長度兩題；同層兩題皆錯則停止，否則增加長度。程序上限為順背 9、倒背 8，不是常模天花板。

除最高通過長度外，每題保存 seed、完整序列、答案、位置 partial credit，以及本人標記的「看錯／漏看」「知道但輸入錯」或「記憶／順序錯」。

### 4. 打字與文字形成

本組先做一題原創照抄基線，再完成兩題自由回答；兩題自由題的次序由 seed 決定。照抄主要留下鍵盤與中文輸入法操作基線，自由回答再加入概念形成、詞彙提取與句子規劃負荷。

指定 textarea 內保存：

- 每次 `keydown` 及全部 inter-key interval；
- `beforeinput` 的 `inputType`、資料、修改前文字及 selection；
- 每次 `input` 的 inserted/deleted text、修改前後文字及 selection；
- composition start/update/end；
- paste、focus、blur 與終稿。

IME 組字中間字串仍留作事件，但字符新增、刪除及首字延遲只按最終 committed text mutation 計算，避免把一個中文字重複算成多個輸入。1000 ms 只作可重算的「長停頓」摘要閾值；原始短間隔不會在採集時丟棄。應用程式不監聽指定文字框以外的程式或頁面。完整文字輸入事件在 ZIP 匯出時預設排除，必須另行勾選。

### 5. 朗讀與即時口語

四類原創題為朗讀、熟悉概念、陌生規劃與不合理話語；順序由 seed 決定。錄音流程為：

1. 取得麥克風並啟動 `MediaRecorder`；
2. 在題目尚未揭示時收集 2.5 秒背景噪音；
3. 以 noise-floor median/MAD 建立本題 adaptive RMS threshold；
4. 保存 `prompt_revealed` 後才顯示題目並開始計算候選 speech onset；
5. 結束後關閉 `AudioContext` 與 media tracks；
6. 本人填寫費力／卡住及「腦中有答案但說不出來」程度，兩題之間不沿用預設中點。

每個 artifact 保存 trial 關聯、status、MIME/codec、sample rate、channel、裝置、noise floor、threshold、peak、clipping、校準樣本數及瀏覽器 audio processing 設定。RMS threshold 產生的只是 `candidate-only` voice-activity timeline，不是語音辨識、真正語音 onset 的人工認證或口吃事件分類。麥克風拒絕／不支援時仍可完成題目與主觀評分，並明確保存 artifact status。

## Checkpoint、中斷與模組後快照

每個完整 trial／題目後先寫入 IndexedDB checkpoint，確認成功後才前進；寫入失敗會停止下一題並產生 invalidating quality flag。Checkpoint 保存 `runId`、下一題、已完成 trials/events/artifacts、context IDs、模組狀態及 active trial。

新 trial／題目在開始等待、顯示或錄音前，會先把 `activeTrialId` 與可序列化的 pending state 寫入 checkpoint。若重新載入後發現 orphan active trial，系統不會把它當作有效完成資料，而會先建立 invalid interrupted trial／event，再以新的 module-pre segment 繼續。打字草稿會在輸入期間節流保存；口語未完成錄音只保存「音訊不可復原」的 interrupted metadata，不捏造不存在的 Blob。

使用畫面內的「儲存並離開」時，checkpoint 明確標為 `interrupted`。`pagehide` 另會嘗試 best-effort 保存，但瀏覽器可能在非同步 IndexedDB／MediaRecorder 結束前終止頁面，因此強制關閉瀏覽器、作業系統崩潰或儲存裝置故障仍可能失去最後一小段尚未 durable 的資料；這不是交易式關頁保證。續作不會把不同 clock epoch 的單調時間直接拼接。

測量完成後，結果先作為 `pendingResult` 存入 `awaiting-post` checkpoint。只有模組後快照保存成功，結果才取得 `postSnapshotId` 並列為 completed。這避免出現「結果完成但後狀態悄悄缺失」的狀況。

頁面 visibility loss 會保存起訖與受影響 trial 的 quality flag。缺值不以零填補；使用 `null`、artifact status 或明確事件表示。

舊版 `0.1.0` session 若尚有未完成模組，因為沒有可重現 seed／condition order，只能查看或匯出已保存資料；v0.1.1 不允許用空題本繼續完成它。使用者必須另開 v0.1.1 session，避免把新舊程序混成同一結果。

## 建議的九日個人基線設計

這是後續短版 anchor 的施測設計目標，**v0.1.1 尚未提供自動排程或完整 4–6 分鐘 short form**：

- 第 1–2 日：熟悉流程與練習，不納入穩定基線。
- 第 3–9 日：每天一至兩次 4–6 分鐘 anchor，時段盡量重複，也可刻意平衡早／晚條件。
- Anchor 目標包含短反應、短選擇反應、狀態快照，以及真正 spatial 模組完成後的短空間題；目前的數字廣度不能冒充 spatial anchor。
- Paired Expression 做 3 次，Goal Continuity 做 3 次；延遲提取可穿插於其他任務之間。
- Math Mechanism Probe 使用 2–3 個不同、版本化 form。

跨日報告應分開呈現練習趨勢、session 間波動、session 內疲勞、時段、睡眠／進食／用藥時距、模組順序、form、裝置與條件；不能把一條折線直接命名為能力改善或退步。

## 報告界線

只輸出個人描述統計、品質旗標、資料限制與可回溯來源。v0.1.1 不含 IQ、診斷、人口百分位、臨床 cut-off、自動治療／用藥建議，也尚未證明臨床效度或心理計量等值性。
