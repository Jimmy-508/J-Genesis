# J-Genesis 技術架構（Phase 1.1 正式工作室與 GitHub Pages 部署）

## 一、技術棧、部署路徑與離線執行原則

- **核心框架**：原生 TypeScript 5.8 + Vite 6 + Three.js 0.174（零外部 CDN／字型依賴）。
- **部署與資產解析**：`vite.config.ts` 設定 `base: '/J-Genesis/'` 並注入建置期版本資訊（`v0.1.1` / `Phase 1.1` / 建置日期 / Git Commit 短碼）；所有動態 GLB／JSON 資源透過 `resolveAssetUrl()` 以 `import.meta.env.BASE_URL` 解析，不依賴 `localhost` 或 Windows 絕對路徑。
- **獨立工作狀態機（Phase 1.1）**：以 `WorkspaceViewState` 嚴格分離 `isFullscreen`、`isFullscreenFallback`、`isLeftPanelOpen`、`isRightPanelOpen`、`isTopToolbarVisible`、`isBottomToolbarVisible` 與 `isPresentationMode`；全螢幕模式絕不強制隱藏側邊欄或工具列，行動瀏覽器缺乏原生 Fullscreen API 時自動啟用 CSS 最大化工作區回退。
- **本機儲存**：IndexedDB（`j-genesis-studio-db`）管理專案與自動儲存、`localStorage` 記憶介面偏好；更新部署版本絕不清除使用者本機專案資料。

---

## 二、模組分層與資料流

```mermaid
flowchart TD
  UI["Studio UI & Responsive Layout (index.html / styles.css / main.ts)"] --> History["EditHistoryManager (120 steps, drag coalescing)"]
  UI --> Storage["LocalProjectStorage (IndexedDB projects + autosave)"]
  UI --> Schema["Project Schema v2 & v1 Migration (projectSchema.ts)"]
  UI --> Anatomy["Anatomy Map & Hit Classifier (anatomyMap.ts)"]
  Schema --> Rig["HumanRigController (humanRig.ts)"]
  Rig --> Measure["Real-Time Geometry Measurements (measurements.ts)"]
  Rig --> Viewport["ViewportScene (viewer.ts)"]
  Viewport --> ViewCube["3D ViewCube & Perspective/Ortho Sync"]
  Viewport --> Pick["Pointer / Touch Disambiguation & Raycasting"]
  Pick --> Anatomy
```

1. **單一狀態來源（Single Source of Truth）**：
   - 全域專案狀態為 `StudioProjectDocument`（`schemaVersion: 2`），包含九大獨立領域：`shape / pose / expression / gaze / outfit / material / rendering / motion / camera`（詳見 [PROJECT_FORMAT.md](./PROJECT_FORMAT.md)）。
   - 滑桿、數字輸入欄、復原／重做與專案載入皆經由統一狀態更新函式，並於每次 `requestAnimationFrame` 僅批次套用一次至 3D 骨架與形態鍵，杜絕累積浮點誤差與重複渲染。
2. **模板註冊表與向後相容（`src/templates.ts`）**：
   - 預設啟動載入 `jg-adult-male v0.1.0`（1.74 m 成年男性原型），並完整保留 `jg-adult-demo v0.2.0`（Phase 0 中性原型）。
   - 載入前先檢查 GLB 內所有骨骼與形態鍵綁定完整性；匯入舊版 `v1` 專案時自動辨識並無損遷移至對應模板的 `v2` 文件。
3. **直接部位選取管線（`src/humanRig.ts` + `src/anatomyMap.ts`）**：
   - 採用 Three.js `SkinnedMesh` 實時變形 Raycasting（支援蒙皮與形態鍵），命中三角形後讀取三個頂點的 `skinIndex`/`skinWeight` 找出主權重骨骼，再結合即時世界座標地標（眼部中心、頭心、肩線、胸中線、骨盆線、軀幹前後中軸）輸入純函式 `classifyHitToAnatomicalPart`。
   - 即便點選覆蓋在身體上的 `TShirt` 或 `Shorts`，仍能透過共用的 53 骨蒙皮權重精準對應至「肩膀／胸部／背部／腹部／骨盆／左腿／右腿」。
   - 選取提示採獨立非破壞性 3D 環形指示器（`JG_SelectionIndicator`），完全不修改模型原本材質。
4. **渲染與效能治理（`src/viewer.ts`）**：
   - **渲染與幾何完全分離**：三階賽璐璐（自訂 `onBeforeCompile` 硬邊階梯陰影＋Rim Light＋分層髮束高光）、素模（Clay）、線框（Wireframe）與 GPU 單指令反面外擴描邊（`MeshNormalMaterial` BackSide）切換皆不觸動幾何尺寸與骨架角度。
   - **攝影機系統**：支援透視（`PerspectiveCamera`）與正交（`OrthographicCamera`）即時無縫切換、平滑三次方緩動聚焦、與右上角 CSS 3D 視角導航方塊同步。
   - **效能防護**：
     - 視窗與面板拖曳調整僅呼叫 `resize()` 更新投影與渲染器尺寸，**絕不重建場景或重載模型資產**。
     - 四檔畫質預設（`auto / low / medium / high`）動態控制 DPR、陰影貼圖解析度與描邊。
     - 靜止超過 450 ms 自動降頻待機、切分頁時由 `visibilitychange` 暫停更新、監聽 `webglcontextlost` / `webglcontextrestored` 自動恢復。
5. **輕量歷程與跨裝置觸控隔離（`src/history.ts` + `src/viewer.ts`）**：
   - `EditHistoryManager` 僅快照純 JSON `EditableModelSnapshot`（不含 `camera`，不複製 Three.js 網格），單次滑桿拖曳以 `beginTransaction`/`commitTransaction` 合併為 1 筆紀錄，預設保留 120 步。
   - 3D 畫布與操作元件嚴格區分單擊選取（位移 ≤ 6 px）、拖曳旋轉、雙擊聚焦（間隔 ≤ 340 ms）與雙指縮放／平移；所有滑桿與可捲動面板事件不冒泡至攝影機控制。
