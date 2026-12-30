# J-Genesis｜創世・3D 建模工作室（v0.1.1 / Phase 1.1）

**J-Genesis（創世・3D 建模工作室）** 是一款以本機瀏覽器運算為核心的參數化 3D 人物建模工作室，採用 TypeScript + Vite + Three.js 與官方 MakeHuman／MPFB2 **CC0-1.0** 核心資產建置，結合遊戲創角系統的直覺部位點選與專業 3D 建模軟體的工作區體驗，無須帳號、無須 API Key、無須雲端推論。

- **正式網站網址（HTTPS）**：https://jimmy-508.github.io/J-Genesis/
- **GitHub 儲存庫**：https://github.com/jimmy-508/J-Genesis
- **目前版本**：`v0.1.1`（Phase 1.1 — 全螢幕工作模式修正、純展示模式、跨裝置響應式改善與 GitHub Pages 部署）

---

## 一、目前核心功能

1. **雙原型與真實參數化變形**
   - 預設載入 1.74 m 成年男性原創原型（`jg-adult-male v0.1.0`，7.64 頭身、53 根骨骼、10 組官方形態鍵、66 束分層黑色短髮、零穿模運動短袖短褲），並完整保留 Phase 0 成年中性原型（`jg-adult-demo v0.2.0`）。
   - 支援 **肩寬、上臂粗細、眼距、鼻尖前突** 四項雙向形態鍵與 **右肘、右食指中間關節** 局部骨架控制，搭配模型座標即時毫米尺寸量測。
2. **人體部位直接選取與聚焦**
   - 直接點擊 3D 人物（含穿透運動衣褲點擊肩膀、胸、背、腹、骨盆）即可定位 27 節點部位階層、顯示非破壞性 3D 選取環並同步右側參數面板；雙擊部位平滑聚焦並更新旋轉中心；點擊空白取消選取；雙擊空白恢復全身視角。
3. **三種獨立工作狀態（Phase 1.1 重點修正）**
   - **一般工作模式**：完整三欄工作室介面，左右面板自由展開／收合與拖曳調寬。
   - **全螢幕工作模式**：放大至完整螢幕顯示，**完整保留頂部主選單、底部工具列與左右面板自由展開／收合及全部編輯能力**（不支援原生 Fullscreen API 之行動瀏覽器自動切換為 CSS 最大化工作區）。
   - **純展示模式**：獨立隱藏工具列與操作面板、最大化 3D 展示區域，並提供明顯的觸控／滑鼠友善「恢復工作介面」按鈕。
4. **專業 3D 工作區與渲染風格**
   - 右上角立體 **3D 視角導航方塊（ViewCube）**、透視／正交攝影機切換、地面網格／陰影／座標軸／背景色、四檔畫質預設（`auto / low / medium / high`）。
   - 三階半寫實賽璐璐（含 Rim Light 與髮束高光）、素模、線框、可開關與可調粗細 GPU 外輪廓描邊，切換渲染樣式絕不改變模型幾何尺寸或姿勢。
5. **120 步復原／重做與九大獨立角色資料架構（`schemaVersion: 2`）**
   - 單次滑桿拖曳合併為單筆歷程、排除純攝影機移動；九大領域（`shape / pose / expression / gaze / outfit / material / rendering / motion / camera`）嚴格分離，完整相容舊版 `v1` JSON 無損遷移。
6. **6 段高可讀介面字級**：支援 `100% / 120% / 140% / 150% / 170% / 200%`，深石墨黑／科技藍／香檳金高對比設計且不單靠顏色呈現狀態。

---

## 二、桌機操作方式

- **3D 視埠**：左鍵單擊選取部位、左鍵拖曳旋轉、滾輪縮放、右鍵拖曳平移、雙擊部位聚焦、雙擊空白恢復全身。
- **快捷鍵**：
  - `Tab`：於 3D 工作區取得焦點時快速切換「純展示模式／工作介面」（輸入框與表單導覽時不攔截）。
  - `Esc`：依序關閉開啟中的對話框 → 退出純展示模式 → 退出全螢幕。
  - `Ctrl+Z` / `Cmd+Z`：復原；`Ctrl+Y` / `Ctrl+Shift+Z` / `Cmd+Shift+Z`：重做；`Ctrl+S` / `Cmd+S`：儲存至本機 IndexedDB。

---

## 三、手機及平板操作方式

- **觸控手勢**：單指輕點選取部位、單指拖曳旋轉、雙指開合縮放、雙指拖曳平移、雙點部位聚焦、雙點空白恢復全身。操作滑桿與捲動面板不會連帶轉動攝影機。
- **響應式介面**：
  - **平板橫式**：中央 3D 工作區，左右面板可獨立收合，支援觸控與相容觸控筆。
  - **平板直式／手機直式**：上方主要 3D 展示區、下方三段可拖曳參數底欄（`最小 / 中等 / 展開`）、左側滑出式模型階層抽屜，支援 `100dvh` 與 `env(safe-area-inset-*)` 安全區域，不強迫橫向使用。
  - **手機橫式**：左側主要 3D 工作區、右側可收合屬性面板。
  - 頂部提供等效觸控按鈕切換「純展示模式」與「全螢幕／最大化工作區」，完全無須實體鍵盤。

---

## 四、專案資料的本機儲存說明

- 所有模型運算、IndexedDB 專案管理（`j-genesis-studio-db`）與自動暫存均**100% 留存於使用者自己的瀏覽器本機**，不上傳任何模型、參數或檔案至外部伺服器。
- 自動暫存獨立存於 `autosave` Store，**絕不覆蓋**使用者明確按下「儲存」或「另存新檔」的版本；支援隨時匯出／匯入跨裝置通用 UTF-8 JSON 專案檔。

---

## 五、本機開發、建置與測試指令

```powershell
# 1. 安裝相依套件（附 package-lock.json）
npm.cmd install

# 2. 檢查 TypeScript 型別與建置（輸出至 dist/，Base Path 為 /J-Genesis/）
npm.cmd run build

# 3. 啟動本機開發或預覽伺服器
npm.cmd run dev       # http://127.0.0.1:5173/J-Genesis/
npm.cmd run preview   # http://127.0.0.1:4173/J-Genesis/

# 4. 執行單元測試（22 項）與 GLB 結構檢查
npm.cmd test
npm.cmd run inspect:glb

# 5. 執行 Phase 1.1 完整本機回歸測試（17 項全螢幕檢查、12 種視窗尺寸、30 秒效能）
npm.cmd run test:phase1.1
```

---

## 六、GitHub Actions 自動部署方式

本儲存庫於 `.github/workflows/deploy.yml` 採用 GitHub Pages 官方 Actions 流程：每次推送至 `main` 分支（或手動觸發 `workflow_dispatch`）時自動執行 `npm ci` → `tsc --noEmit` → `npm test` → GLB 完整性驗證 → `npm run build` → 部署 `dist/` 至 GitHub Pages。測試或建置失敗時絕不覆蓋正式網站。詳見 [DEPLOYMENT.md](./DEPLOYMENT.md)。

---

## 七、模型資產與第三方授權說明

- **3D 人體底模、骨架與形態鍵資產**：取自官方 MakeHuman / MPFB2（`makehumancommunity/mpfb2`，Commit `33c2ef9af463d4e3c245026dfb5e27902584102c`）之 **CC0-1.0** 核心資產（詳見 [ASSETS.csv](./ASSETS.csv) 與 `assets/source/mpfb2/LICENSE.ASSETS.md`）。本專案**零引用**任何 MPFB2 GPLv3 程式碼，亦不取用任何商業遊戲模型或貼圖。
- **第三方程式相依**：`three`（MIT）、`vite`（MIT）、`typescript`（Apache-2.0）、`vitest`（MIT）、`playwright-core`（Apache-2.0），均明確與 CC0 資產分列於 [ASSETS.csv](./ASSETS.csv)。
- **J-Genesis 原創程式碼授權**：本專案原創程式碼目前保留所有權利，正式開源授權條款留待產品擁有者決定。

---

## 八、目前版本、已知限制與後續開發規劃

- **目前版本**：`v0.1.1`（Phase 1.1），可於工作室「設定 → 關於與版本資訊」查看目前版本、建置日期與 Git Commit 短碼。
- **目前已知限制**：
  - 現階段開放 4 項雙向體型／五官參數與 2 處局部關節（右肘／右食指），其餘部位支援選取與聚焦並明確標示尚未開放編輯。
  - 行動端實機（iPhone / iPad / Android）由使用者透過 GitHub Pages 正式網址進行實機體驗驗收。
- **後續開發規劃**（詳見 [ROADMAP.md](./ROADMAP.md)、[POSE_EDITOR.md](./POSE_EDITOR.md)、[EXPRESSION_EDITOR.md](./EXPRESSION_EDITOR.md)）：
  - **Phase 2**：全身骨架控制（擴充扭轉骨／掌骨／多段脊椎）、FK 及 IK 姿勢編輯器與姿勢資料庫。
  - **Phase 3**：全身人體比例、肌肉體型與五官精細參數。
  - **Phase 4**：獨立臉部表情編輯器與眼球視線系統。
  - **Phase 5**：獨立髮型、服裝、材質與配件替換系統。
  - **Phase 6**：透明 PNG、八向／十向／多視角批次輸出與 GLB／OBJ／STL／3MF 匯出。
  - **Phase 7**：關鍵影格動畫、補間與 Sprite Sheet 圖集。
  - **後續研究**：照片輔助建模、多視角反推參數、手機環繞錄影建模與 3D 列印檢查。
