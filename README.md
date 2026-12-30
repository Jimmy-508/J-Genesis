# J-Genesis — Phase 0.1 成年男性人體原型驗證頁

本專案為 **J-Genesis** 的 Phase 0 / 0.1 本機 3D 人體原型技術驗證交付物，採用官方 MakeHuman / MPFB2 的 **CC0-1.0 核心資產**，以純本機 Node.js 管線可重現建置含 53 根骨骼蒙皮與 10 組官方形態鍵的 GLB 2.0 原型，並以 TypeScript + Vite + Three.js 提供可斷外網操作的驗證頁。

## Phase 0.1 核心更新重點

- **預設成年男性原型（`jg-adult-male v0.1.0`）**：結合 33 組官方 MPFB2 CC0 男性宏觀、肌肉與五官 targets，經官方解剖身高目標鍵精準校準赤足身高 **`1.7400 m`**（不含頭髮）、頭身比 **`7.64`**，呈現自然精實成年男性體態（倒三角肩腰比、胸大肌、背闊肌、腹肌、二頭／三頭／前臂與腿部線條、立體下顎與眉骨）。
- **立體分層黑色男性短髮（獨立 `Hair` 部件）**：採頭顱表面射線投影建構 66 束立體分層髮束＋自然 M 形額角／鬢角／後腦收尖底層，徹底擺脫泳帽感並零頭皮穿模，預留未來髮型／長度／顏色替換介面（`hairSlot`）。
- **徹底修正肩部俯視菱形破洞**：改以全連續 SDF 裁切並加入建置期與單元測試雙重拓撲斷言（`TShirt` 嚴格 4 條外邊界、`Shorts` 嚴格 3 條外邊界），深科技藍短袖與深灰黑短褲於肩寬 100＋上臂 32/100＋右肘 56°/86°/90° 極值俯視下皆完全密合無穿模。
- **半寫實賽璐璐渲染升級**：保留三階硬邊陰影與素模切換，新增 **可開關／可調粗細 GPU 外輪廓描邊**、**Rim Light 邊緣光** 與 **分層髮束高光**；切換渲染與描邊不影響幾何量測與姿勢。
- **多模板保留與相容載入**：完整保留 Phase 0 中性原型（`jg-adult-demo v0.2.0`），頂部可隨時切換模板；匯入舊版中性專案 JSON 時會自動切換至對應舊模板載入，不套用錯誤參數。
- **Intel UHD Graphics 630 效能優化**：採每幀 RAF 單次批次更新、骨骼反綁定快取、按需陰影更新與輕量單指令描邊著色器，30 秒連續旋轉與 6 項參數掃描壓測達成鎖定 **60.0 FPS**（`p95 = 16.9 ms`）。

## 已驗證本機環境

- **作業系統**：Windows 11（NT 10.0.26300）
- **Node.js / npm**：Node `v24.21.0` / npm `12.0.2`（附 `package-lock.json` 相依鎖檔）
- **瀏覽器**：Chrome `159.0.8154.113`（WebGL2）
- **GPU**：Intel(R) UHD Graphics 630
- **完全離線運作**：無帳號、無 API Key、無雲端推論、零外部請求。

## 目錄結構

- `assets/source/mpfb2/`：未合併之官方 MPFB2 CC0 原始核心資產（底模、53 骨骨架、蒙皮權重、10 組執行期形態鍵與 32 組男性解剖 targets，附 `LICENSE.md` 與 `LICENSE.ASSETS.md`，不含任何 GPLv3 程式碼）。
- `scripts/build-male-prototype.mjs`：Phase 0.1 成年男性 1.74 m 原型 GLB 2.0 建置與拓撲／極值間隙驗證腳本。
- `scripts/build-prototype.mjs`：保留之 Phase 0 中性原型建置腳本。
- `public/assets/jg-adult-male.glb` / `.template.json`：Phase 0.1 預設成年男性原型與綁定清單。
- `public/assets/jg-adult-demo.glb` / `.template.json`：保留之 Phase 0 中性原型與綁定清單。
- `src/`：TypeScript + Three.js 驗證頁（`templates.ts`、`humanRig.ts`、`viewer.ts`、`projectSchema.ts`、`measurements.ts`、`main.ts`、`styles.css`）。
- `tests/`：Vitest 單元測試（12 項：JSON 白名單、舊版相容、身高 1.74 m、頭身比、T-shirt 4 邊界零破洞、四組形態單調性）。
- `scripts/run-e2e-verification.mjs`：Chrome 端到端斷網、20 張實拍截圖、極值穿模與 30 秒效能壓測腳本。
- `evidence/`：20+ 張實拍截圖、結構盤點（`inspect-glb-male.json`）、自動化數據（`e2e-results.json`）與驗收報告（`evidence/REPORT.md`）。

## 安裝、建置、啟動與測試指令

> Windows PowerShell 若啟用指令碼執行原則限制，請使用 `npm.cmd`。

```powershell
# 1. 安裝本機相依套件（僅首次需要網路，之後可完全斷外網）
npm.cmd install

# 2. 重建成年男性 1.74 m 原型並進行 GLB 結構檢查
npm.cmd run build:male
npm.cmd run inspect:glb

# 3. 型別檢查與建置靜態網頁（輸出至 dist/）
npm.cmd run build

# 4. 啟動本機驗證頁（擇一）
npm.cmd run dev       # 開發模式：http://127.0.0.1:5173
npm.cmd run preview   # 建置預覽：http://127.0.0.1:4173

# 5. 執行單元測試（12 項全數通過）
npm.cmd test

# 6. 執行完整 Chrome 端到端驗證（20 張實拍截圖、極值俯視穿模與 30 秒 FPS 壓測）
npm.cmd run test:e2e
```
