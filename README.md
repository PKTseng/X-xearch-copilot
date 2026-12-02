# X Search Copilot

這是個人使用的 Chrome 擴充功能，可把關鍵字和篩選條件組成 X 搜尋語法。原生 HTML、CSS、JavaScript 與 Manifest V3 可直接載入，安裝時無需 Node.js 或建置步驟。

## 本機安裝

1. 下載並解壓縮專案，確認專案資料夾內直接看得到 `manifest.json`。
2. 在 Chrome 網址列輸入 `chrome://extensions`，開啟右上角的「開發人員模式」。
3. 點「載入未封裝項目」，選擇包含 `manifest.json` 的專案資料夾。
4. 從工具列的擴充功能選單開啟 X Search Copilot。更新檔案後，在擴充功能管理頁點「重新載入」，再重新整理已開啟的 X 分頁即可使用快捷鍵。[Chrome 官方安裝說明](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world)

## 使用方式

- 點工具列上的 X Search Copilot，搜尋視窗會在螢幕中央淡入。在 `https://x.com` 上也可按 `Alt + X` 開啟或關閉。
- 從「快速主題」選取 UI Design、Web UI Design、Three.js 動畫、Big Tech 軟體工程師面試或 AI／Claude／GPT，即可填入可編輯的搜尋語法。
- 輸入關鍵字並選擇篩選條件。在關鍵字欄按 `Enter`，或點「在 X 搜尋」，會關閉搜尋視窗並在原分頁開啟 X 搜尋。`Shift + Enter` 可在關鍵字欄換行，`Ctrl + Enter` 也可直接送出表單。
- 按「查看搜尋語法」可在本機預覽及複製完整語法。調整輸入或篩選會即時更新已顯示的語法。
- 貼文語言預設為英文，可切換為繁體中文或不限。每次查詢固定加上 `-lang:zh-cn`，選取繁體中文時另加 `lang:zh-tw`。X 依貼文語言分類套用篩選，混寫或辨識錯誤的貼文仍可能出現。
- 日期的結束日包含當天。排除多個詞請用逗號隔開，帶空格的詞組會視為一個片語。發布者欄位接受單一帳號。
- 重新開啟彈窗時會恢復上次的關鍵字和篩選。

OpenRouter 設定和 AI 搜尋建議已暫時隱藏。擴充功能透過 Chrome Tabs API 更新目前分頁，X 進階搜尋以瀏覽器現有的 X 登入狀態為準。[Chrome Tabs API](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-update) · [X 進階搜尋說明](https://help.x.com/en/using-x/x-advanced-search)

## 驗證結果

| 項目 | 結果 |
| --- | --- |
| Google 軟體工程師面試、System Design 面試經驗、手機遊戲、Web UI Design、Three.js 動畫、前端效能優化 | 使用模擬模型回覆驗證三種策略的請求內容、目標語言、JSON 驗證和獨立搜尋網址 |
| 本機查詢產生、即時篩選、複製、Ctrl + Enter、沿用目前分頁、還原上次輸入 | 使用模擬 Popup 和 Chrome API 驗證 |
| 螢幕置中、淡入動畫、X.com 限定的 Alt + X、Enter 同分頁搜尋 | 在獨立的 Chrome 設定檔啟動擴充功能並驗證 |
| X 網頁 | 已確認 Three.js 查詢開啟「最新」分頁並顯示結果。已用 X 官方表單核對排除詞、發布者、最低按讚、最低轉發與連結運算子 |
| 尚待實測 | 系統剪貼簿、持有有效 API Key 的 OpenRouter 連線、真實模型對六個主題的搜尋品質和策略差異，以及語言／媒體／日期等全部篩選在 X 實際結果中的效果 |

X 的「熱門」對應 Top，「最新」走網址參數 `f=live`。前往 X 查詢和檢查結果相關性是兩個獨立步驟。X 公開說明涵蓋網頁可用的功能，未逐一公開所有網頁運算子的規格。[X 搜尋說明](https://help.x.com/en/using-x/x-search) · [X 搜尋分類與排序](https://help.x.com/en/using-x/top-search-results-faqs)

如需重跑自動測試，可在專案目錄用 Node.js 26 執行 `node --test tests.mjs`。
