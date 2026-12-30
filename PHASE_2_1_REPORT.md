# J-Genesis Phase 2.1 驗收報告（v0.2.1｜姿勢資料庫與 `.jpose` 可攜式格式）

- **版本**：`v0.2.1`（Phase 2.1）
- **日期**：2026-12-30
- **正式部署目標**：`https://jimmy-508.github.io/J-Genesis/`

---

## 一、交付功能摘要

1. **內建全身姿勢預設（20 組，完整涵蓋規格要求之 18 組＋2 組專項示範）**：
   - 基本站姿與日常：自然站立、標準 A-Pose、標準 T-Pose、雙手叉腰、雙手抱胸、單手揮手、右手摸頭、食指指向、雙手握拳、坐姿。
   - 動態與教學：蹲姿、弓箭步、跑步預備、安培右手定則（教學示範）。
   - 格鬥動作：格鬥準備、左直拳、右直拳、防禦姿勢、抬腿、側踢。
   - 支援「全部／基本／動作／格鬥／自訂」分類篩選。
2. **左右手獨立手勢預設（10 組）**：
   - 自然放鬆、完全張開、握拳、比讚、食指指向、勝利手勢、OK 手勢、抓握圓柱、**安培右手定則（直導線）**、**安培右手定則（螺線管）**。
   - 每一組均可分別獨立套用至「左手」或「右手」，不互相干擾。
3. **本機 IndexedDB 自訂姿勢庫（`j-genesis-studio-db` v2 `poses` Object Store）**：
   - 非破壞式升級 IndexedDB（既有 `projects` 與 `autosave` 資料零遺失）。
   - 儲存自訂姿勢時自動隱藏骨架線並擷取 `180×180` WebGL2 縮圖（WebP Data URL）。
   - 完整支援：套用、收藏（星號排序置頂）、複製副本、重新命名、刪除、重載頁面後持久化保留。
4. **獨立 `.jpose` 姿勢交換格式（`formatVersion: 1`）**：
   - 純姿勢 JSON 資料，內部旋轉全面採用單位四元數（`[x, y, z, w]`），包含 `formatVersion`、`poseId`、`poseName`、`rigId`、`rigVersion`、`boneMapping`、`localRotations`、`rootTransform`、`ikTargets`、`jointLocks`、`metadata`。
   - 嚴格不寫入體型（`shape`）、五官、膚色、服裝等外觀資料。
   - **跨角色比例保持**：將 1.74 m 成年男性（57 骨）匯出之 `.jpose` 套用至 1.666 m 中性原型（53 骨）時，自動依身高比例縮放骨盆位移、安全略過中性骨架無對應之 4 根扭轉骨，並 100% 保留中性原型既有體型（`shoulderWidth = 30` 未被覆蓋）。
   - **不相容骨架防護**：匯入 `rigId !== 'jg-human-rig'` 之姿勢檔時立即阻擋並顯示繁體中文明確錯誤提示，保護目前作品不受損壞。

---

## 二、自動化驗收結果（8 / 8 全部通過）

執行腳本：`scripts/run-phase2-1-verification.mjs`（結果檔：`evidence/phase2/phase2-1-e2e-results.json`）

| 編號 | 驗收項目 | 結果 | 實測摘要 |
| :---: | --- | :---: | --- |
| 1 | 姿勢庫介面與預設數量 | PASS | 全身預設 `20` 組（規格 ≥ 18）、手勢預設 `10` 組 |
| 2 | 左右手勢獨立套用（含安培右手定則） | PASS | 左手勝利手勢＋右手安培右手定則直導線同步生效 |
| 3 | 自訂姿勢儲存與自動縮圖 | PASS | 成功寫入 IndexedDB 並產出 `3,611 bytes` WebGL2 縮圖 |
| 4 | 自訂姿勢收藏與複製 | PASS | 收藏置頂與副本建立正常（共 2 筆） |
| 5 | IndexedDB 自訂姿勢重載持久性 | PASS | 瀏覽器重新載入後完整保留 2 筆自訂姿勢 |
| 6 | `.jpose` 純姿勢四元數匯出 | PASS | `44` 根四元數骨骼，零體型／服裝欄位混入 |
| 7 | 跨角色套用保留原體型比例 | PASS | `jg-adult-male` → `jg-adult-demo` 套用成功，`shoulderWidth=30` 維持不變 |
| 8 | 不相容骨架 `.jpose` 安全阻擋 | PASS | 明確拒絕 `quadruped-v1` 並提示繁體中文錯誤訊息 |

- **單元測試（Vitest）**：`34 / 34` 通過
- **主控台錯誤**：`0`
- **實際驗證截圖（本機 `evidence/phase2/`）**：`17_pose_library_ui.png`、`18_cross_character_pose.png`
