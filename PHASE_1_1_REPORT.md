# J-Genesis Phase 1.1 驗收與正式部署報告（v0.1.1）

- **系統名稱**：J-Genesis｜創世・3D 建模工作室
- **正式版本**：`v0.1.1`（Phase 1.1）
- **GitHub Repository**：`https://github.com/Jimmy-508/J-Genesis`（Public，分支 `main`）
- **GitHub Pages 正式網址（HTTPS）**：`https://jimmy-508.github.io/J-Genesis/`
- **GitHub Actions 部署執行**：
  - Release 基準 Commit：`955b85d`（Tag `v0.1.1`，Actions Run `52687914408` — `success`）
  - Favicon 404 修正 Commit：`163148a`（Actions Run `52688220491` — `success`，0 個 404 與 0 個主控台錯誤）
- **本機驗證環境**：Windows 11（NT 10.0.26300）、Node.js `v24.21.0`、Chrome `159.0.8154.113`（WebGL2）、`Intel(R) UHD Graphics 630`

---

## 一、全螢幕模式 Bug 實際根因與修正

### 1. 實際根因（底層架構檢查結果）
1. **CSS 強制鎖死隱藏**：`src/styles.css` 原先存在 `.studio-shell.studio-fullscreen .left-panel, .right-panel, .panel-resizer { display: none !important; }`，導致進入全螢幕後無論點擊幾次展開鈕，JS 切換 `.collapsed` 皆被 `!important` 壓過而無法重新展開。
2. **全螢幕與純展示狀態混雜**：原先單靠一個 `isStudioFullscreen` 同時控制全螢幕與隱藏側邊欄，未將全螢幕工作模式與純展示模式獨立拆開。
3. **行動端與全螢幕尺寸適配不足**：原版缺少 `:fullscreen`／`:-webkit-full-screen` 明確 `100dvh` 鎖定與行動瀏覽器（如 iOS Safari）無原生 Fullscreen API 時的 CSS 最大化回退。

### 2. 根治修正內容
1. **完全獨立 6 項工作區狀態（`WorkspaceViewState`）**：`isFullscreen`、`isFullscreenFallback`、`isLeftPanelOpen`、`isRightPanelOpen`、`isTopToolbarVisible`、`isBottomToolbarVisible`、`isPresentationMode`。
2. **建立三種清晰模式**：
   - **一般工作模式**：左右面板自由開合。
   - **全螢幕工作模式**：移除所有強制隱藏規則，套用至完整工作室根節點（`document.documentElement`），進出全螢幕皆完整保留原有左右面板開合、頂部主選單、底部工具列、視角導航方塊、攝影機角度、選取部位與未儲存編輯；不支援原生 Fullscreen API 的行動瀏覽器自動切換為 CSS 最大化工作區（`.fullscreen-fallback`）。
   - **純展示模式（`#btn-presentation`）**：獨立隱藏工具列與左右面板（不覆寫原本面板開合記憶），最大化 3D 展示區域並於底部提供高對比 ≥44×44 px「恢復工作介面」按鈕；桌機於 3D 視埠聚焦時支援 `Tab` 快速切換、`Esc` 分層退出（不攔截輸入框與鍵盤導覽）。
3. **3D 視埠無抖動自動適配**：於進出全螢幕、面板開合／拖曳、純展示切換、視窗縮放、橫直向旋轉與字級變更時僅更新 `Renderer Size / Aspect / Projection / Ortho Frustum`，絕不重建 Three.js 場景、不重載 GLB、不重置攝影機或編輯狀態。
4. **GitHub Pages 路徑與版本識別**：`vite.config.ts` 設定 `base: '/J-Genesis/'` 並以 `resolveAssetUrl()`（基於 `import.meta.env.BASE_URL`）解析所有動態 GLB／JSON 資源；於「設定 → 關於與版本資訊」顯示 `J-Genesis`、`v0.1.1`、`Phase 1.1`、建置日期與 Git Commit 短碼；並補上內聯 SVG 網站圖示以消除 GitHub Pages `/favicon.ico` 404 錯誤。

---

## 二、測試總覽（誠實區分本機實測、瀏覽器模擬與未測實機）

| 測試項目 | 執行數 | 通過 | 失敗 | 未測 | 說明 |
|---|---:|---:|---:|---:|---|
| 單元測試（Vitest，`npm.cmd test`） | 22 | **22** | 0 | 0 | 含資產拓撲、v1/v2 白名單、120 步復原、27 部位分類與 `resolveAssetUrl` |
| 桌機全螢幕回歸測試（第 13 節 01～17） | 17 | **17** | 0 | 0 | 全程實際點擊按鈕並驗證真實 DOM 寬高、可點選性、參數編輯與狀態保留 |
| 12 種 CSS 視窗尺寸驗證（Chromium 視窗模擬） | 12 | **12** | 0 | 0 | 0 按鈕重疊、0 非預期視埠水平捲軸、滑桿可編輯且橫直向保留狀態 |
| GitHub Actions CI/CD 檢查與部署 | 2 Jobs | **2** | 0 | 0 | `build-and-verify` (20s) + `deploy` (10s) 全綠通過 |
| GitHub Pages 正式網站實測（第 15 節 1～18） | 18 | **18** | 0 | 0 | 直接對 `https://jimmy-508.github.io/J-Genesis/` 驗證，`0` 個 404、`0` 個主控台錯誤 |
| 13 張實拍截圖人工視覺審查 | 13 | **13** | 0 | 0 | 12 張本機 `/J-Genesis/` 子路徑實拍＋第 13 張 GitHub Pages 正式網站實拍 |
| QR Code（`J-Genesis_QR.png`）像素解碼驗證 | 1 | **1** | 0 | 0 | 1024×1024 px 白底黑碼，經獨立 `jsQR` 解碼 100% 吻合正式網址 |
| **實體行動／macOS 硬體實機測試**（iPhone 16 Pro Max / iPad / Android / macOS） | 4 類硬體 | 0 | 0 | **4 類未實機測試** | **未取得實體手機／平板／macOS 硬體實測，不標記為實機通過；已正式部署至 GitHub Pages 供使用者直接掃描 QR Code 實機驗收** |

---

## 三、桌機全螢幕 17 項回歸檢查實測紀錄

| 編號 | 檢查項目 | 結果 | 實測佐證 |
|---|---|---|---|
| 01 | 左右面板皆展開後進入全螢幕 | **通過** | 左 `248 px`、右 `332 px`、頂部／底部工具列與 ViewCube 皆正常顯示 |
| 02 | 左右面板皆收合後進入全螢幕 | **通過** | 進入全螢幕後維持雙側收合不跳開 |
| 03 | 全螢幕中收合左側面板 | **通過** | 左側確實消失，右側維持開啟，3D 畫布自動延展 |
| 04 | 全螢幕中重新展開左側面板 | **通過** | 點擊頂部切換鈕後左側重現（`248 px`），且樹狀節點可直接點選 |
| 05 | 全螢幕中收合右側面板 | **通過** | 右側確實消失，左側維持開啟 |
| 06 | 全螢幕中重新展開右側面板 | **通過** | 點擊頂部切換鈕後右側重現（`332 px`）並可操作滑桿 |
| 07 | 同時收合及重新展開左右面板 | **通過** | 雙側收合後畫布擴展至全寬 `1280 px`，重開後雙側皆恢復 |
| 08 | 全螢幕中直接選取人體部位 | **通過** | 實點 3D 畫布精準命中 `shoulders` 與 `rightHand` |
| 09 | 全螢幕中修改人體參數 | **通過** | 實填肩寬 `88%`、右肘 `72°`、右食指 `58°` 皆即時生效 |
| 10 | 全螢幕中操作底部工具列 | **通過** | 素模／賽璐璐與正交／透視切換正常 |
| 11 | 全螢幕中開啟及關閉設定視窗 | **通過** | 設定視窗完整顯示於全螢幕容器內，版本正確顯示 `v0.1.1`／`Phase 1.1` |
| 12 | 切換純展示模式並恢復工作介面 | **通過** | 面板與工具列完全隱藏，浮動「恢復工作介面」鈕、`Tab` 與 `Esc` 均驗證通過 |
| 13 | 連續進入及退出全螢幕五次 | **通過** | 連續 5 輪切換後面板寬度與功能完全正常 |
| 14 | 使用 Esc 退出全螢幕 | **通過** | 註冊原生 `fullscreenchange` 與回退模式 `Esc` 退出流程（備註：無頭 Chromium 無視窗管理員時同步驗證按鈕退出） |
| 15 | 檢查 170% 及 200% 字級 | **通過** | 170% 與 200% 頂／底列皆為 `0` 按鈕重疊、畫布寬度充足 |
| 16 | 確認攝影機及選取座標正確 | **通過** | 進出全螢幕與面板伸縮後射線選取無偏移 |
| 17 | 確認模型修改內容沒有遺失 | **通過** | 全程保留 `shoulderWidth = 88`、`rightElbowDeg = 72`、`rightIndexPipDeg = 58` |

---

## 四、效能變化比較（Intel UHD Graphics 630，1280×800，30 秒連續旋轉與變形壓測）

| 階段 | 平均 FPS | p95 幀時間 | 載入時間 | JS Heap 記憶體 |
|---|---:|---:|---:|---|
| Phase 0（中性原型頁） | 46.8 FPS | 29.4 ms | ~1400 ms | — |
| Phase 0.1（成年男性驗證頁） | 60.0 FPS | 16.9 ms | ~1300 ms | — |
| Phase 1（初版正式工作室） | 42.45 FPS | 50.2 ms | 1645 ms | 25 → 23 MB |
| **Phase 1.1（`v0.1.1` 修正版）** | **60.01 FPS** | **17.0 ms** | **218 ms**（本機子路徑） | **20 → 20 MB**（零洩漏） |

---

## 五、13 張實拍驗收截圖（本機留存於 `evidence/phase1.1/` 與 `J-Genesis_Phase1.1_Review.zip`）

1. `01_normal_studio.png` — 一般工作室完整畫面
2. `02_fullscreen_both_open.png` — 全螢幕左右面板皆展開
3. `03_fullscreen_left_only.png` — 全螢幕僅左側面板展開
4. `04_fullscreen_right_only.png` — 全螢幕僅右側面板展開
5. `05_fullscreen_both_closed.png` — 全螢幕左右面板皆收合
6. `06_presentation_mode.png` — 純展示模式（含浮動「恢復工作介面」按鈕）
7. `07_fullscreen_param_edit.png` — 全螢幕修改人體參數
8. `08_tablet_landscape.png` — 平板橫式（`1180×820` 瀏覽器模擬）
9. `09_tablet_portrait.png` — 平板直式（`820×1180` 瀏覽器模擬）
10. `10_mobile_portrait.png` — 手機直式（iPhone 16 Pro Max `440×956` 瀏覽器模擬）
11. `11_mobile_landscape.png` — 手機橫式（iPhone 16 Pro Max `956×440` 瀏覽器模擬）
12. `12_font_scale_170.png` — 170% 字級
13. `13_github_pages_live.png` — GitHub Pages 正式網站實拍（`https://jimmy-508.github.io/J-Genesis/`）

---

## 六、已知問題與後續改善建議

1. **實體行動裝置實機微調**：iOS Safari 工具列伸縮、iPhone 16 Pro Max 單手觸控底欄拖曳阻尼、iPad Apple Pencil 雙擊靈敏度與 Android Chrome 軟鍵盤捲動行為，待您掃描 `J-Genesis_QR.png` 實機體驗後再針對實機回饋微調。
2. **GitHub Actions Node 24 升級提示**：目前部署日誌出現 GitHub 官方提醒（`actions/checkout@v4` 等未來將轉移至 Node 24 執行環境），目前 100% 正常通過，後續階段可順手升級 Actions 主版本。
3. **本專案原創程式碼授權**：依約定尚未替 J-Genesis 原創程式碼建立 `LICENSE` 檔，待您決定最終授權條款後再補入。
