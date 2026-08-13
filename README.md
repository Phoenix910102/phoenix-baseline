# Phoenix Baseline

[繁體中文](#繁體中文) · [English](#english) · [Live demo](https://phoenix910102.github.io/phoenix-baseline/)

> Patient-led, local-first infrastructure for repeated within-person measurement. It describes observed conditions and change; it does **not** diagnose, estimate IQ, produce population percentiles, or certify hardware timing accuracy.

## 繁體中文

Phoenix Baseline 是一套以患者／自我研究者為主體的開放衡鑑框架。它不問「這個人行不行」，而是保存「人在什麼條件、什麼時間、用什麼方式比較能行得通」的可回溯證據。

v0.1.1 **Measurement Integrity** 先提高原有五模組的可解釋性，而不是急著增加更多分數：

- **基礎反應與動作基線**：8 個短動作 trial、4 個練習及 48 個實際呈現的正式機會；預按保留事件但補題。
- **選擇反應／Go-No-Go**：6 個練習及 48 個正式刺激，固定為 18 左、18 右、12 No-Go，使用受約束、可重現的順序。
- **視覺呈現數字廣度**：順背、倒背、位置 partial credit、錯誤原因及停止規則；名稱明確承認它不是真正的視空間工作記憶測驗。
- **打字與文字形成**：一題照抄基線加兩題自由回答；保存 `beforeinput`、文字 delta、全部按鍵間隔與 IME composition，首字延遲以第一個 committed mutation 為準。
- **朗讀與即時口語**：錄音先開始，完成 2.5 秒背景噪音校準後才揭示題目；保存音訊裝置資訊、候選語音活動與本人阻塞評分。

每個 session 保存完整日期時間、輸入模式及裝置概況；每個模組另有前後狀態快照。題本保存 seed、form、item-bank 版本、亂數演算法版本及條件順序。每題開始與完成時寫入 IndexedDB checkpoint；重新載入後，未完成 active trial 會明確轉成 interrupted data，而不是被當作有效結果。測量完成後先進入 `awaiting-post`，直到模組後快照保存成功才形成完成結果。瀏覽器強制關閉仍不保證最後一次非同步寫入或未完成音訊可保存。

時間敏感刺激使用下一個 `requestAnimationFrame` 直接更新固定 DOM node，並同時保存 `event.timeStamp`、`performance.now()`、`performance.timeOrigin`、`clockEpochId`、frame 與 dispatch 資訊。這提高軟體內部追溯性，但 **不是** 對實體螢幕 onset、瀏覽器毫秒誤差或輸入硬體延遲的外部認證；目前沒有 photodiode、response box 或其他實體裝置驗證。

核心不需要帳號、雲端或 OpenAI API，也不含遙測或自動上傳。摘要 JSON 不含音檔；完整 ZIP 以 JSONL 提供跨 session 分析友善的 contexts、trials、events、metrics、claims 與 quality flags。完整鍵擊事件與音檔二進位檔必須分別勾選，音檔 metadata 仍用來說明缺漏與 artifact 關係。

### 開始使用

需要 Node.js 20+ 與 pnpm：

```bash
pnpm install
pnpm run dev
pnpm run lint
pnpm test
pnpm run build
pnpm run test:e2e
```

綠色 CI 表示程式可以 lint、build 並通過現有合成測試；它不代表臨床效度、心理計量效度或外部硬體 timing 已獲驗證。

### 文件

- [完整衡鑑模型與構念表](docs/MODEL.md)
- [v0.1.1 方法與施測規則](docs/METHODS.md)
- [版本化資料模型](docs/DATA_MODEL.md)
- [隱私與資料自主](docs/PRIVACY.md)
- [臨床與證據界線](docs/CLINICAL_BOUNDARIES.md)
- [Roadmap](docs/ROADMAP.md)
- [OSS 申請敘事草案](docs/OSS_APPLICATION.md)
- [Changelog](CHANGELOG.md)
- [貢獻方式](CONTRIBUTING.md) · [安全政策](SECURITY.md)

公開 demo、測試與 issue 只能使用合成資料。請勿把真實健康、身分、錄音或鍵擊紀錄提交到 GitHub。

## English

Phoenix Baseline is patient-led infrastructure for repeated, within-person assessment. It keeps task events, context, quality flags, derived metrics, and evidence claims traceable without turning one session into a diagnosis or global ability score.

Version 0.1.1, **Measurement Integrity**, strengthens the five existing modules before adding new assessments:

- simple reaction now includes eight motor-baseline trials, four practice opportunities, and 48 presented formal opportunities, with replacement after premature responses;
- choice reaction/Go-No-Go keeps an exact 18-left, 18-right, 12-No-Go formal form with deterministic constraints;
- the former visual-working-memory module is named **visually presented digit span** to avoid claiming a spatial construct;
- typing includes one copying baseline and two free-response prompts, with `beforeinput`, text deltas, every inter-key interval, and IME-aware committed-mutation counting; and
- speech starts recording before a 2.5-second noise calibration and reveals the prompt only afterward.

The session records full timestamps, device/input context, module pre/post snapshots, deterministic form assignments, and durable trial checkpoints. Timing records include wall time, monotonic time, `performance.timeOrigin`, a per-page `clockEpochId`, DOM-event timestamps, and rAF presentation stamps. These are software provenance fields—not photodiode validation, browser-latency certification, clinical validation, or standardized psychometrics.

The core remains account-free, offline-capable, and free of telemetry or automatic upload. The analysis ZIP includes flattened JSONL streams and an analysis index. Sensitive typing events and audio bytes require separate export opt-ins. Schema `0.2.0` can conservatively migrate legacy `0.1.0` packages without inventing missing seeds or clock provenance. Incomplete legacy modules cannot resume under an empty or fabricated form; a new v0.1.1 session is required.

See the linked model, methods, data-contract, privacy, clinical-boundary, roadmap, security, contribution, and changelog documents above. Public contributions and CI fixtures must use synthetic data only.

## License

Source code is licensed under [Apache-2.0](LICENSE). Documentation and original protocol prose under `docs/` are licensed under [CC BY 4.0](docs/LICENSE.md). No trademark rights, clinical certification, timing certification, or permission to redistribute third-party protected tests is granted.
