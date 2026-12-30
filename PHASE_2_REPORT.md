# J-Genesis Phase 2 驗收報告（v0.2.0｜全身骨架與關節姿勢編輯器）

- **版本**：`v0.2.0`（Phase 2）
- **日期**：2026-12-30
- **預設原型**：`jg-adult-male v0.1.0`（174 cm 成年男性，已升級至 `jg-human-rig v2.0.0` **57 根骨骼**）
- **相容舊原型**：`jg-adult-demo v0.2.0`（166.6 cm 成年中性，維持 53 根骨骼，已通過跨骨架姿勢轉移驗證）
- **正式部署目標**：`https://jimmy-508.github.io/J-Genesis/`

---

## 一、骨架方案評估與升級決策

| 評估方案 | 骨骼數 | 優點 | 限制與風險 | 最終採用 |
| --- | :---: | --- | --- | :---: |
| A. 維持原 MPFB2 `game_engine` | 53 | 100% 舊版相容、最輕量 | 缺少前臂／上臂漸進扭轉骨，前臂旋前／旋後容易造成手腕糖果紙扭結 | 保留於中性原型 |
| B. 切換 MPFB2 `default` 全身骨架 | 163 | 含 60+ 臉部骨與細部輔骨 | 超過部分行動裝置 WebGL Uniform 上限、與現有 53 骨命名不相容、Phase 2 尚未啟用臉部表情 | 不採用 |
| **C. 標準化 57 骨人體骨架（`jg-human-rig v2.0.0`）** | **57** | **完整保留全部 53 根原骨骼名稱與相容性，新增 4 根漸進權重扭轉骨（`upperarm_twist_l/r`、`lowerarm_twist_l/r`）＋語意映射層（`src/rigSchema.ts`）＋手指解剖掌側屈曲基底** | 腳趾僅保留前腳掌關節（`ball_l/r`），獨立十腳趾骨留待後續擴充 | **正式採用** |

### 新舊骨架差異
- **新增 4 根漸進扭轉骨**：`upperarm_twist_l`、`upperarm_twist_r`、`lowerarm_twist_l`、`lowerarm_twist_r`，以平滑函數 `smoothstep(0.15, 0.90, u) * 0.88` 分配蒙皮權重，消除前臂旋前／旋後時的手腕扭結。
- **獨立可操作關節數**：**57 / 57** 根骨骼皆具備標準化關節規格（含全身根節點 `Root` XYZ 位移與旋轉、骨盆重心位移與旋轉、脊椎三段 `spine_01..03`、頸部與頭部、雙鎖骨與雙肩、雙肘與雙前臂扭轉、雙手腕、雙手十指 30 根指骨、雙髖／雙膝／雙踝／雙前腳掌）。
- **手指解剖掌側屈曲基底**：針對 MPFB2 A-Pose 手掌朝向建立精確正交屈曲基底（依據 `jg-adult-male.template.json` 已驗證之掌側軸 `[0.5865, ±0.6052, ±0.5383]`），確保五指握拳、拇指對掌與安培右手定則均自然向掌心收攏，無背向反折。

---

## 二、Phase 2 核心實作成果

1. **正式「姿勢」工作模式（`src/poseEditorUi.ts`）**：
   - 頂部主選單點擊「姿勢」立即切換至專屬姿勢編輯面板，底部工具列新增「骨架」快速開關。
   - 姿勢資料完全獨立存於 `StudioProjectDocument.pose`（`schemaVersion 2`），切換姿勢絕不修改人物體型參數（`shape`）與即時幾何量測。
2. **非破壞式 3D 骨架視覺化與互動控制（`src/skeletonVisualizer.ts`）**：
   - 57 顆關節球採用單一 `THREE.InstancedMesh` 批次繪製（僅 2 個 Draw Call：骨骼連線 + 實例化關節球），並以 `O(1)` 讀取已更新的 `bone.matrixWorld`，完全不改動角色材質。
   - 支援骨架顯示開關、透視（X-Ray）切換、左藍／右橘／中灰／選取金／鎖定紅色彩辨識、可點擊關節球、X/Y/Z 3D 旋轉控制環（支援局部軸／世界軸切換）與 4 顆八面體 IK 目標控制點。
   - 拖曳旋轉環或 IK 控制點時於捕獲階段自動暫停 `OrbitControls` 與身體部位選取，放開後即時恢復並合併為單筆 Undo/Redo 交易。
3. **FK 正向運動學與三種關節限制模式（`src/rigSchema.ts`）**：
   - 支援 57 根關節 XYZ 滑桿、直接數值輸入、單關節復原、局部區域姿勢復原、全身姿勢重置。
   - 內建「真實人體」、「動漫模式」、「自由模式」三種關節角度限制，並防止 `NaN`/`Infinity` 破壞模型。
   - 內建左右手整手快速控制（握拳／張開、五指張開／併攏、拇指對掌）與左右即時對稱編輯、左右姿勢鏡像（L↔R）、單關節／多關節鎖定。
4. **解析式雙骨 IK 反向運動學（`src/ikSolver.ts`）**：
   - 支援左手掌、右手掌、左腳掌、右腳掌 4 條獨立 IK 鏈，採餘弦定理解析求解（零骨骼異常拉長）。
   - 提供手肘／膝蓋極向量方向調整、手掌空間固定、腳掌地面固定（`Y ≥ restFootY`），並於不可達目標時安全夾限至 `99.2%` 肢長，杜絕反折、抖動與發散。

---

## 三、自動化驗收結果（30 / 30 全部通過）

- **單元測試（Vitest）**：`34 / 34` 通過（含 `tests/phase2Pose.test.ts` 12 項針對 57 骨規格、關節限制、扭轉四元數往復、鏡像、雙骨 IK、不可達夾限與 `.jpose` 驗證）。
- **端對端瀏覽器驗收（`scripts/run-phase2-verification.mjs`）**：**30 / 30 通過**，主控台錯誤 `0`、外部網路請求 `0`。
  - 手掌 IK 實測誤差：`0.0000 m`；腳掌 IK 實測誤差：`0.0000 m`。
  - 跨骨架姿勢轉移：`jg-adult-male`（57 骨）→ `jg-adult-demo`（53 骨）安全略過無對應之扭轉骨，並完整保留原體型（`shoulderWidth = 32` 不變）。
  - 舊版相容性：直接匯入 Phase 0.1 `example.json`（`schemaVersion: 1`），自動無損遷移至 v2 並還原 `rightElbowDeg = 70°`、`shoulderWidth = 70`。

### 效能數據（1280×800，Chrome WebGL2，動態旋轉＋關節連動）
| 測試情境 | 平均 FPS | p95 幀時間 | 狀態 |
| --- | :---: | :---: | :---: |
| 姿勢動態調整（骨架輔助關閉） | **50.34 FPS** | **33.4 ms** | 優於 40 FPS 優化目標 |
| 姿勢動態調整（57 骨透視＋3D 旋轉環全開） | **39.72 FPS** | **50.1 ms** | 優於 30 FPS 基本操作目標 |

> **測試環境誠實標註**：本階段手機（`440×956`）與平板（`1180×820`、`820×1180`）檢查皆為 **Chrome 桌面模擬視窗測試**，尚未於實體 iPhone／iPad／Android 裝置上執行實機驗收；實機操作將待 GitHub Pages 部署後由 Jimmy 進行。

---

## 四、實際渲染截圖清單（本機 `evidence/phase2/`）

所有 16 張驗收截圖皆由實際 WebGL2 3D 模型渲染並經逐張視覺檢視確認（已修正初版手指掌側屈曲軸向與雙手叉腰／抱胸／防禦手臂角度）：
- `01_natural_stand_front.png`（自然站立）
- `02_hands_on_hips.png`（雙手叉腰）
- `03_arms_crossed.png`（雙手抱胸）
- `04_touch_head_right.png`（右手摸頭）
- `05_double_fist_closeup.png`（雙手握拳特寫）
- `06_index_point.png`（單手指向）
- `07_sitting_side.png`（坐姿）
- `08_squat_side.png`（蹲姿側面）
- `09_lunge_side.png`（弓箭步側面）
- `10_combat_ready.png`（格鬥準備）
- `11_right_straight.png`（右直拳）
- `12_guard_stance.png`（防禦姿勢）
- `13_side_kick.png`（側踢）
- `14_ampere_right_hand_closeup.png`（安培右手定則特寫）
- `15_skeleton_fk_gizmo_overlay.png`（57 骨骨架透視＋3D 旋轉控制環）
- `16_hand_foot_ik_handles.png`（手掌與腳掌 IK 控制點實時求解）
