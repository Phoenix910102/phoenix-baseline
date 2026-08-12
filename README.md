# Phoenix Baseline

[繁體中文](#繁體中文) · [English](#english) · [Live demo](https://phoenix910102.github.io/phoenix-baseline/)

> Patient-led, local-first longitudinal assessment infrastructure. It describes conditions and within-person change; it does **not** diagnose, estimate IQ, or produce population percentiles.

## 繁體中文

Phoenix Baseline 是一套以患者／自我研究者為主體的開放衡鑑框架。它不問「這個人行不行」，而是保存「人在什麼條件、什麼時間、用什麼方式比較能行得通」的可回溯證據。

v0.1.0 是可操作的 local-first PWA，包含：

- 基礎反應速度：3 次練習、24 次正式刺激、預按與漏答。
- 選擇反應／Go-No-Go：6 次練習、48 次正式刺激（12 次 No-Go）。
- 視覺工作記憶：順背、倒背、自動增加長度、同層兩題皆錯停止。
- 打字與文字形成：首字延遲、停頓、刪除、貼上、組字、失焦與最終回答。
- 朗讀與即時口語：四種任務、音檔、開口延遲、粗略語音活動時間線與主觀阻塞感。
- 每輪施測前的睡眠、醒來／進食／用藥時間、咖啡因、能量、壓力、疼痛、熱不適與環境紀錄。

核心不需要帳號、雲端或 OpenAI API。Session 與音檔保存在瀏覽器 IndexedDB；應用程式不含遙測或自動上傳。摘要匯出不含音檔與完整鍵擊；完整 ZIP 也必須由使用者另行勾選這兩類敏感資料。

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

### 文件

- [完整衡鑑模型與構念表](docs/MODEL.md)
- [v0.1 方法與施測規則](docs/METHODS.md)
- [版本化資料模型](docs/DATA_MODEL.md)
- [隱私與資料自主](docs/PRIVACY.md)
- [臨床與證據界線](docs/CLINICAL_BOUNDARIES.md)
- [Roadmap](docs/ROADMAP.md)
- [OSS 申請敘事草案](docs/OSS_APPLICATION.md)
- [貢獻方式](CONTRIBUTING.md) · [安全政策](SECURITY.md)

公開 demo、測試與 issue 只能使用合成資料。請勿把真實健康、身分、錄音或鍵擊紀錄提交到 GitHub。

## English

Phoenix Baseline is patient-led infrastructure for repeated, within-person assessment. It keeps task events, context, quality flags, derived metrics, and evidence claims traceable without converting a single session into a diagnosis or global ability score.

Version 0.1.0 ships five runnable modules: simple reaction time, choice reaction/Go-No-Go, visual working memory, typing formation, and four-condition spoken expression. The core is account-free, offline-capable, and has no telemetry or automatic upload. Sensitive keystroke events and audio require separate opt-in at export time.

See the linked model, methods, data contract, privacy, clinical-boundary, roadmap, security, and contribution documents above. Public contributions must use synthetic data only.

## License

Source code is licensed under [Apache-2.0](LICENSE). Documentation and original protocol prose under `docs/` are licensed under [CC BY 4.0](docs/LICENSE.md). No trademark rights, clinical certification, or permission to redistribute third-party protected tests is granted.
