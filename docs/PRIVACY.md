# 隱私與資料自主

## 預設

- 不需帳號；沒有伺服器資料庫、分析 SDK、遙測、廣告或背景上傳。
- Session、逐試次事件與音檔留在瀏覽器 IndexedDB。
- Service worker 只快取同源靜態資源，不傳送健康資料。
- 清除網站資料會刪除紀錄；使用者應主動下載備份。

## 分層匯出

摘要 JSON 只含 context、模組摘要、品質旗標與 evidence claims。完整 ZIP 預設移除完整 keystroke events 且不含音檔；兩類敏感資料各需另外勾選。ZIP 不是匿名資料，可能包含回答文字與精細時間序列，應視為私人健康／功能紀錄。

## 公開貢獻

禁止把真實姓名、聯絡方式、診斷、病歷、藥名／劑量、錄音、影像、完整鍵擊、穿戴匯出或 session ZIP 放進 issue、PR、CI artifact 或 Git history。Bug reproduction 請使用 `examples/synthetic-session.json` 的格式生成合成資料。若不慎提交，先私下依 `SECURITY.md` 通知維護者，不要在公開 issue 重貼。

## 威脅界線

Local-first 不等於裝置加密。能登入同一個作業系統帳號、讀取瀏覽器 profile 或取得匯出 ZIP 的人，仍可能看到資料。v0.1.1 沒有端到端加密、雲端同步、多人權限或遠端刪除承諾。
