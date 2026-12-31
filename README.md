# J-Genesis｜創世・3D 建模工作室（v0.3.9 / Phase 3.9）

**J-Genesis（創世・3D 建模工作室）** 是一款以本機瀏覽器運算為核心的通用參數化 3D 人物建模與可動姿勢工作室，核心理念為 **「一次建模、永久保存、自由演繹、跨作品應用」**。採用 TypeScript + Vite + Three.js 與官方 MakeHuman／MPFB2 **CC0-1.0** 核心資產（含 **186 組真實解剖形態鍵包**）建置，結合遊戲創角系統的直覺部位點選、113 項真實參數化塑形、8 組精緻男女臉型預設、6 組跨性別原創 3D 髮型、三點式攝影棚半寫實賽璐璐渲染、可動人偶級全身 FK/IK 骨架編輯與 `.jmodel`／`.jpose` 永久角色資產管理，無須帳號、無須 API Key、無須雲端推論。

- **正式網站網址（HTTPS）**：https://jimmy-508.github.io/J-Genesis/
- **GitHub 儲存庫**：https://github.com/Jimmy-508/J-Genesis
- **目前版本**：`v0.3.9`（Phase 3.4–3.9 美術與解剖品質全面重整收尾：186 組官方 CC0 MPFB2 真實形態鍵、無接縫 512px 臉部與眉／鬍／體毛系統、8 組男女臉型、6 組原創 3D 髮型、三階／四階半寫實賽璐璐與 4 組攝影棚照明、Intel UHD 630 實測 `60 FPS`）

---

## 一、目前核心功能

1. **四組人體原型、113 項參數化塑形與水平封閉截面實測（Phase 3.0–3.3 新增）**
   - 支援 **4 組基礎人體原型**：1.74 m 成年男性預設（`jg-adult-male`，57 骨）、**1.63 m 成年女性新增（`jg-adult-female`，57 骨）**、1.666 m 中性保留（`jg-adult-demo`，53 骨）與自訂人體基底（`jg-custom-human`）。
   - 提供 **113 項真實幾何參數化塑形**（22 整體比例含直接公分身高輸入、6 獨立肌肉／體脂身體組成、42 局部肌群與身體特徵、43 靜態五官塑形）＋10 組內建 CC0 GPU 形態鍵；變形時 7 個網格與 57 根骨骼原點、IK 臂長與手部碰撞厚度同步更新，腳底自動貼地 `Y = 0`。
   - 即時呈現 **13 項真實尺寸量測**：含真實三角形水平切片 48 扇區積分計算之 **胸圍／腰圍／臀圍截面**、實際身高、頭身比、肩寬、臂長、腿長、手掌長、腳掌長、上臂寬、眼距、鼻尖前突（詳見 [BODY_MEASUREMENTS.md](./BODY_MEASUREMENTS.md)）。
   - 內建 **10 組參數化體型預設**、3 種基礎服裝顯示模式（短袖短褲／貼身背心短褲／基礎運動裝）、10 項獨立膚色／HSV／粗糙光澤／髮色／眉色／虹膜外觀控制（與服裝材質隔離）、單項／分類鎖定、左右對稱、確定性種子隨機生成、修改前後比較、完整參數資料表與 IndexedDB `.jmodel` 永久角色庫（詳見 [CHARACTER_LIBRARY.md](./CHARACTER_LIBRARY.md)、[MORPH_TARGETS.md](./MORPH_TARGETS.md)）。
2. **全身 57 骨姿勢編輯器與零穿模手部碰撞求解（Phase 2 / 2.2）**
   - 正式「姿勢」工作模式：支援 57 根關節獨立 FK（含 3D 旋轉控制環）、四肢解析式雙骨 IK（含極向量、共用三段關節限制與真實腳底皮膚最低點貼地）、單一 `InstancedMesh` 骨架透視、左右對稱與 L↔R 鏡像。
   - **Phase 2.2 手部幾何碰撞求解器**：獨立拇指 CMC/MCP/IP 運動學與五指掌面／相鄰膠囊／拇指外側防穿模，在各種手掌大小與 0/25/50/75/100% 連續握拳下皆維持 `0.00 mm` 掌面穿模（詳見 [PHASE_2_2_REPORT.md](./PHASE_2_2_REPORT.md)）。
3. **姿勢資料庫與 `.jpose` 獨立交換格式（Phase 2.1 / 2.2 校正）**
   - 內建 **20 組校正後全身姿勢預設**（含精準雙手叉腰、雙手抱胸、右手摸頭、格鬥準備、左右直拳、防禦、側踢、坐蹲姿）與 **10 組左右手獨立手勢**（含區分直導線與螺線管之安培右手定則）。
   - 本機 IndexedDB 自訂姿勢庫支援自動縮圖、收藏、複製、更名、刪除與純四元數 `.jpose` 跨角色套用。
4. **人體部位直接選取、頂部單行橫向滑動帶狀功能列與三種工作狀態**
   - 直接點擊 3D 人物（含穿透衣物點擊）定位 27 節點部位階層並同步參數面板；頂部功能列改為單行橫向慣性滑動（100%～200% 字級與手機直式皆不換行、不隱藏任何按鈕）；完整支援一般工作模式、全螢幕工作模式與純展示模式。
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

## 三之二、外部模型匯入與編輯（V2.0）

可匯入 GLB/glTF 外部角色（頂部「匯入模型」或拖曳），系統逐項分析能力
（骨架相容 A–D 級、姿勢、比例塑形、局部塑形、材質、動畫）後開放對應編輯：
骨架比例（身高/肩寬/四肢/頭頸等，左右對稱或獨立）、skin weight 局部塑形
（肌肉量/體脂/各部位圍度）、逐材質外觀編輯、部位辨識與校準；全部編輯
非破壞性、隨角色庫保存，可一鍵重置回原始模型。輸出支援烘焙 GLB 與
`.jcharacter` 可編輯封裝；模型交換規格見 `JGENESIS_MODEL_SPEC.md`，
第一期匯入說明見 `EXTERNAL_MODEL_IMPORT.md`。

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

# 4. 執行單元測試（52 項）與 GLB 結構檢查（男／女／中性）
npm.cmd test
npm.cmd run inspect:glb
npm.cmd run inspect:glb:female
npm.cmd run inspect:glb:neutral

# 5. 執行各階段自動化端對端驗收
npm.cmd run test:phase2.2
npm.cmd run test:phase3.9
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

- **目前版本**：`v0.2.1`（Phase 2.1），可於工作室「設定 → 關於與版本資訊」查看目前版本、建置日期與 Git Commit 短碼。
- **目前已知限制**：
  - 體型與五官目前開放 4 項雙向參數；完整全身比例、17 肌群與靜態五官塑形詳見 [BODY_CUSTOMIZATION.md](./BODY_CUSTOMIZATION.md) 與 [EXPRESSION_EDITOR.md](./EXPRESSION_EDITOR.md)（Phase 3/4 開發）。
  - 骨架腳掌具備 `foot_l/r` 與 `ball_l/r`，獨立十腳趾骨與臉部 `eye/jaw/tongue` 骨骼預留於後續階段擴充。
  - 行動端實機（iPhone / iPad / Android）由使用者透過 GitHub Pages 正式網址進行實機體驗驗收。
- **後續開發規劃與規格文件**：
  - **Phase 3**：全身人體比例、17 肌群、體脂解耦與靜態五官精細塑形（詳見 [BODY_CUSTOMIZATION.md](./BODY_CUSTOMIZATION.md)、[CHARACTER_ASSETS.md](./CHARACTER_ASSETS.md)）。
  - **Phase 4**：獨立臉部表情編輯器、眼球視線系統與 `.jface` 格式（詳見 [EXPRESSION_EDITOR.md](./EXPRESSION_EDITOR.md)）。
  - **Phase 5**：皮膚、14 區毛髮、多圖層 UV 身體彩繪、服裝虛擬試衣與 `.joutfit`（詳見 [APPEARANCE_SYSTEM.md](./APPEARANCE_SYSTEM.md)、[OUTFIT_SYSTEM.md](./OUTFIT_SYSTEM.md)）。
  - **Phase 6**：透明 PNG、4/8/10/16/32 向多視角批次輸出與 GLB／OBJ／STL／3MF 匯出（詳見 [MULTIVIEW.md](./MULTIVIEW.md)）。
  - **Phase 7 & 後續研究**：關鍵影格 `.jmotion` 動畫、多方向 Sprite Sheet 圖集、照片／多視角／手機環繞錄影反向建模（詳見 [ROADMAP.md](./ROADMAP.md)、[MULTIVIEW.md](./MULTIVIEW.md)）。
