# J-Genesis 角色原型永久保存與資產管理架構（CHARACTER_ASSETS.md）

- **核心理念**：**一次建模、永久保存、自由演繹、跨作品應用**。
- 角色身分（`Identity`）與外觀幾何（`Shape`）建立後即成為受保護的永久角色資產，後續自由更換姿勢（`.jpose`）、表情（`.jface`）、服裝（`.joutfit`）與動畫（`.jmotion`），**絕不破壞或覆寫角色的原始身分特徵**。

---

## 一、15 項獨立資料領域分離原則

| 編號 | 領域名稱 | 所屬獨立資產 | 現行實作階段 | 跨領域不變性保證 |
| :---: | --- | --- | :---: | --- |
| 1 | `Identity` | `.jmodel` | Phase 2 規劃／專案元資料就緒 | 永久唯一 UUID，不受姿勢／服裝改動影響 |
| 2 | `Shape` | `.jmodel` | Phase 0.1／1（Phase 3 擴充） | 切換姿勢、表情、服裝、渲染時保持 100% 不變 |
| 3 | `Skeleton` | `.jmodel` | **Phase 2 已上線（57 骨 v2.0.0）** | 定義標準骨骼命名與靜止姿態長度 |
| 4 | `Pose` | **`.jpose`** | **Phase 2 / 2.1 已上線** | 純局部四元數＋根／骨盆變換，可跨體型重用 |
| 5 | `Expression` | `.jface` | Phase 4 規劃 | 歸零時完整還原靜態五官 |
| 6 | `Gaze` | `.jface` | Phase 4 規劃 | 獨立眼球注視角度與目標點 |
| 7 | `Hair` | `.jmodel` / `.joutfit` | Phase 0.1 獨立插槽就緒 | 獨立可替換網格部件 |
| 8 | `Skin` | `.jmodel` | Phase 5 規劃 | 膚色、年齡紋理與表面光學參數 |
| 9 | `BodyPaint` | `.jmodel` / `.joutfit` | Phase 5 規劃 | 多圖層 UV 彩繪／刺青／傷疤 |
| 10 | `Outfit` | `.joutfit` | Phase 5 規劃 | 獨立服裝組合，切換不重置姿勢 |
| 11 | `Accessories` | `.joutfit` | Phase 5 規劃 | 骨骼 Socket 配件 |
| 12 | `Material` | `.jmodel` / `.joutfit` | Phase 5 規劃 | 材質配色與參數覆寫 |
| 13 | `Rendering` | `.jgenesis` | **Phase 1 / 1.1 已上線** | 切換素模／賽璐璐／描邊絕不改變幾何與姿勢 |
| 14 | `Motion` | `.jmotion` | Phase 7 規劃 | 時間軸關鍵影格骨架與表情動畫 |
| 15 | `Camera` | `.jgenesis` | **Phase 1 / 1.1 已上線** | 視角移動不寫入角色編輯 Undo 歷程 |

---

## 二、角色資產必備元資料

每一筆永久角色原型（`.jmodel`）於本機 IndexedDB 與匯出檔案中皆保存：
- `characterId`（UUID v4 唯一識別碼）
- `characterName`、`authorNote`、`tags`
- `templateId` / `templateVersion`（來源基礎原型）
- `rigId` / `rigVersion`（例如 `jg-human-rig` / `2.0.0`）
- `paramSchemaVersion`（體型與五官參數版本）
- `assetDependencies`（所相依的基礎網格、髮型、貼圖與授權紀錄）
- `compatibility`（支援的最小／最大骨架與系統版本）
- `locked`（原型鎖定旗標：啟用後禁止誤改 `Shape` 與靜態五官，僅允許套用姿勢／表情／服裝）
- `createdAt`、`updatedAt`、`thumbnailDataUrl`、`revisionHistory`

---

## 三、角色版本生命週期管理（Phase 3–5 規劃介面）

1. **鎖定／解除鎖定原型**：完成原創主角定案後一鍵「鎖定原型」，進入演出模式專心擺姿勢、換表情與換裝。
2. **複製角色／另存新角色**：產生新 `characterId` 並完整複製 `Shape`＋`Skin`＋`Hair`，適合建立同宇宙系列角色。
3. **建立版本快照／還原版本／比較版本**：紀錄里程碑快照（例如 `v1 基礎定稿`、`v2 調整肩腰比例`），支援檢視參數差異表並一鍵還原。
4. **跨資產組合演繹**：對已鎖定角色直接套用任意 `.jpose`、`.jface`、`.joutfit` 與 `.jmotion`，所有檔案均先經過白名單與 `rigId` 相容性檢查。

---

## 四、J-Genesis 六大檔案格式生態系

| 副檔名 | 檔案用途 | 內含領域 | 實作狀態 |
| --- | --- | --- | :---: |
| `.jgenesis`（現行 `.json` v2） | 完整工作室場景專案 | 全部 9～15 領域完整快照 | **Phase 1 / 2 已上線** |
| `.jpose` | 獨立人體姿勢與手勢 | `Pose`（純四元數＋IK 目標＋鎖定） | **Phase 2.1 已上線** |
| `.jmodel` | 永久角色身分原型 | `Identity + Shape + Skeleton + Hair + Skin + BodyPaint` | Phase 3 實作 |
| `.jface` | 獨立臉部表情與視線 | `Expression + Gaze` | Phase 4 實作 |
| `.joutfit` | 獨立服裝與配件組合 | `Outfit + Accessories + Material` | Phase 5 實作 |
| `.jmotion` | 獨立動作關鍵影格動畫 | `Motion`（骨架＋表情時間軸曲線） | Phase 7 實作 |

所有格式均採用**純資料 UTF-8 JSON**，匯入時絕不執行任何內嵌腳本（`eval` / `Function` 零使用），並附帶版本識別與不相容明確錯誤阻擋。
