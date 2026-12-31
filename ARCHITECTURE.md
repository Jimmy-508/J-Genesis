# J-Genesis 技術架構（Phase 3.3 人體參數化塑形、57 骨姿勢與獨立角色資產架構）

## 一、技術棧、部署路徑與離線執行原則

- **核心框架**：原生 TypeScript 5.8 + Vite 6 + Three.js 0.174（零外部 CDN／字型依賴）。
- **部署與資產解析**：`vite.config.ts` 設定 `base: '/J-Genesis/'` 並注入建置期版本資訊（`v0.3.3` / `Phase 3.3` / 建置日期 / Git Commit 短碼）；所有動態 GLB／JSON 資源透過 `resolveAssetUrl()` 以 `import.meta.env.BASE_URL` 解析，不依賴 `localhost` 或 Windows 絕對路徑。
- **獨立工作狀態機（Phase 1.1 / 1.2 / 2 / 3）**：嚴格分離 `WorkspaceViewState`（全螢幕／面板／純展示）與 `StudioWorkMode`（`human` 人體塑形 ↔ `pose` 全身姿勢編輯）；頂部採單行橫向滑動帶狀功能列（含 8px 滑動防誤觸守衛）；全螢幕模式絕不強制隱藏側邊欄或工具列，行動瀏覽器缺乏原生 Fullscreen API 時自動啟用 CSS 最大化工作區回退。
- **本機儲存**：IndexedDB（`j-genesis-studio-db` **v3**，無損保留並管理 `projects`、`autosave`、`poses` 與新增之 `characters` 四座 Object Store）管理專案、自動暫存、自訂姿勢與 `.jmodel` 永久角色庫，`localStorage` 記憶介面偏好；版本更新絕不清除使用者本機資料。

---

## 二、模組分層與資料流

```mermaid
flowchart TD
  UI["Studio UI & Ribbon Bar (index.html / styles.css / main.ts)"] --> History["EditHistoryManager (120 steps, drag coalescing)"]
  UI --> Storage["LocalProjectStorage (IndexedDB v3: projects + autosave + poses + characters)"]
  UI --> Schema["Project Schema v2 & v1 Migration (projectSchema.ts)"]
  UI --> SculptUI["SculptEditorController (sculptUi.ts / sculptSchema.ts)"]
  UI --> PoseUI["PoseEditorController (poseEditorUi.ts)"]
  PoseUI --> Presets["Pose & Hand Presets + .jpose Codec (posePresets.ts)"]
  PoseUI --> RigSchema["57-Bone Rig Schema & Mirroring (rigSchema.ts)"]
  Schema --> Rig["HumanRigController (humanRig.ts)"]
  Rig --> SculptEngine["ParametricSculptEngine (113 C2 Params + 57-Bone Sync)"]
  Rig --> HandSolver["HandCollisionSolver (handSolver.ts, 0.00mm Palm Guard)"]
  Rig --> IK["Analytic 2-Bone IK Solver (ikSolver.ts)"]
  Rig --> Measure["Cross-Section & Segment Measurements (measurements.ts)"]
  Rig -. "Optional Isolated Module (Spec)" .-> AdultAnatomy["Adult Anatomy Module (ADULT_ANATOMY.md)"]
  Rig --> Viewport["ViewportScene (viewer.ts)"]
  Viewport --> SkelVis["SkeletonVisualizer (InstancedMesh X-Ray + 3D Gizmo + IK Handles)"]
  Viewport --> ViewCube["3D ViewCube & Perspective/Ortho Sync"]
  Viewport --> Pick["Pointer Capture & Raycasting"]
```

1. **單一狀態來源（Single Source of Truth）**：
   - 全域專案狀態為 `StudioProjectDocument`（`schemaVersion: 2`），包含九大獨立領域：`shape / pose / expression / gaze / outfit / material / rendering / motion / camera`（詳見 [PROJECT_FORMAT.md](./PROJECT_FORMAT.md)）。
   - 滑桿、數字輸入欄、復原／重做與專案載入皆經由統一狀態更新函式，並於每次 `requestAnimationFrame` 僅批次套用一次至 3D 骨架與形態鍵，杜絕累積浮點誤差與重複渲染。
2. **模板註冊表與向後相容（`src/templates.ts`）**：
   - 登錄 4 組基礎原型：`jg-adult-male v0.1.0`（1.74 m 預設，57 骨）、`jg-adult-female v0.1.0`（1.63 m 新增，57 骨）、`jg-adult-demo v0.2.0`（1.666 m 中性保留，53 骨）與 `jg-custom-human v0.1.0`（自由基底，57 骨）。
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
5. **57 骨 FK/IK 骨架引擎與視覺化管線（Phase 2 / 2.1 新增）**：
   - `src/rigSchema.ts` 定義 `jg-human-rig v2.0.0` 全部 57 根關節之活動範圍（`realistic / stylized / free`）、縱向手臂扭轉軸與手指解剖掌側屈曲正交基底（避免五指背折與手腕扭結）。
   - `src/ikSolver.ts` 以餘弦定理實作解析式雙骨 IK（雙手掌／雙腳掌），搭配極向量方向、腳底貼地限制（`Y ≥ restFootY`）與不可達 `99.2%` 肢長安全夾限，零骨骼拉伸。
   - `src/skeletonVisualizer.ts` 以單一 `THREE.InstancedMesh` 批次繪製 57 顆關節球並採 `O(1)` 讀取 `bone.matrixWorld`（僅 2 Draw Call，確保開啟骨架透視仍維持 ~40 FPS），於 Pointer 捕獲階段隔離 3D 旋轉環與 IK 拖曳操作不與攝影機衝突。
   - `src/posePresets.ts` 管理 20 組全身預設、10 組左右手獨立手勢與 `.jpose` 純四元數跨角色序列化／驗證。
6. **輕量歷程與跨裝置觸控隔離（`src/history.ts` + `src/viewer.ts`）**：
   - `EditHistoryManager` 僅快照純 JSON `EditableModelSnapshot`（不含 `camera`，不複製 Three.js 網格），單次滑桿拖曳以 `beginTransaction`/`commitTransaction` 合併為 1 筆紀錄，預設保留 120 步。
   - 3D 畫布與操作元件嚴格區分單擊選取（位移 ≤ 6 px）、拖曳旋轉、雙擊聚焦（間隔 ≤ 340 ms）與雙指縮放／平移；所有滑桿與可捲動面板事件不冒泡至攝影機控制。
7. **Phase 3 參數化塑形、截面量測與獨立成人解剖擴充邊界**：
   - `src/parametricSculpt.ts`（113 項真實幾何參數＋57 骨原點同步）搭配 `src/measurements.ts`（水平三角形封閉截面 48 扇區圍度實測）與 `src/sculptSchema.ts`（10 組體型預設、確定性種子隨機、參數鎖定與 `.jmodel` v1 編解碼）。
   - **Adult Anatomy Module 獨立掛載邊界（規格見 [ADULT_ANATOMY.md](./ADULT_ANATOMY.md)）**：規劃為受控、延遲載入之成年原型專用選用模組，具備獨立網格部件、骨盆蒙皮連動、服裝覆蓋自動壓縮與穿模檢查，透過 `.jmodel` 選用欄位 `adultAnatomy` 擴充且與一般 113 項塑形 UI、`.jpose` 姿勢與 `OutfitDomain` 嚴格隔離。

## 附記：外部模型 V2.0 可編輯化架構（2026-12-31）

外部角色採「原始資產不可變＋參數層非破壞重算」架構，對應 V2.0 十二模組中的
Skeleton/Morph/Appearance/Asset/Export 於外部路徑的實現：

- `externalProportions.ts`：比例參數表與純函數合成器（rest→比例 transforms），
  粗細以骨骼 frame 雙軸縮放＋子骨反補償，長度以子關節 rest 位置縮放。
- `externalRegions.ts`：區域定義、skin weight 主導影響分析、校準覆寫解析。
- `externalSculpt.ts`：bind 空間徑向位移引擎（原始位置快照、全中性精確還原）。
- `externalRig.ts`（controller）：合成管線 rest→比例→姿勢 FK→接地鎖定；
  材質快照/覆寫；烘焙 GLB 匯出（重新 bind 快照）。
- `externalPackage.ts`：.jcharacter（ZIP/STORE）封裝讀寫與 SHA-256 驗證。
- 編輯狀態 `ExternalEditState`（version 1）隨角色文件保存於 IndexedDB，
  並納入外部模式的復原/重做快照。能力判定由 `externalModel.analyzeCapabilities` 逐項產出。
