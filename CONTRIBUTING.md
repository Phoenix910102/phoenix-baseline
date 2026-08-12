# Contributing

歡迎協議、無障礙、測試、文件與本機資料工具貢獻。開始前請先閱讀 `docs/CLINICAL_BOUNDARIES.md` 與 `docs/PRIVACY.md`。

1. Issue 與測試只用合成資料；不可上傳真實健康紀錄、錄音、影像、鍵擊或匯出包。
2. 新構念必須填寫：測量目標、程序、混淆、最低資料、能與不能下的結論。
3. 改動 schema／protocol 要更新版本、文件、migration（如需要）與測試。
4. 新指標必須列出 source trial IDs 與 algorithm version。
5. 不得重製未授權正式量表或宣稱診斷／療效。

本機驗證：`pnpm run lint && pnpm test && pnpm run build && pnpm run test:e2e`。

提交訊息用簡短 imperative；PR 請說明風險、合成測試證據、隱私影響與回滾方式。行為準則見 `CODE_OF_CONDUCT.md`。
