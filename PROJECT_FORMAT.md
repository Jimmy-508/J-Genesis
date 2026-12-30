# J-Genesis 專案與獨立角色資料格式規格（`schemaVersion: 2`）

本文件定義 **J-Genesis｜創世・3D 建模工作室** 的核心資料架構，落實「九大獨立領域分離」、「零遠端資源白名單安全驗證」、「舊版 v1 無損遷移」與「IndexedDB 本機管理／跨裝置 JSON 交換」要求。

---

## 一、九大獨立角色資料領域

在 `StudioProjectDocument`（`schemaVersion: 2`）中，所有人物屬性皆拆分至 9 個具獨立版本號的領域物件，**絕不混合為不可拆分的單一結構**：

| # | 領域鍵 | 中文名稱 | 獨立職責與不變量 | Phase 1 實作狀態 |
|---:|---|---|---|---|
| 1 | `shape` | 人物外觀 | 靜態體型與五官形態參數（`shoulderWidth`, `upperArm`, `eyeSpacing`, `noseProjection`；未來擴充全身比例與五官細調）。調整外觀時保留相容的姿勢。 | **已啟用** |
| 2 | `pose` | 骨架姿勢 | 骨架關節旋轉角度、活動限制模式（`realistic` / `stylized` / `free`）與未來 IK 狀態。調整姿勢不改動外觀；重置姿勢不遺失體型。 | **已啟用**（右肘／右食指＋架構就緒） |
| 3 | `expression` | 臉部表情 | 快速表情預設、對稱鎖定與 FACS 動作單元權重。調整表情**永不永久改變**人物靜態五官（`shape`）。 | **架構預留**（Phase 4 開放） |
| 4 | `gaze` | 眼球視線 | 視線模式（`neutral` / `angles` / `target`）、水平／垂直偏轉角與 3D 注視座標。 | **架構預留**（Phase 4 開放） |
| 5 | `outfit` | 服裝配件 | 上衣、下身、髮型（獨立 `hairSlot`）與配件槽位識別。切換服裝**不得重置**人物姿勢或體型。 | **架構預留**（Phase 5 開放） |
| 6 | `material` | 材質覆寫 | 面板材質屬性與自訂貼圖／色票覆寫鍵值（僅限本機資產 ID，禁止外部 URL）。 | **架構預留**（Phase 5 開放） |
| 7 | `rendering` | 渲染設定 | 渲染模式（`toon3` / `clay`）、線框、描邊開關與粗細（`0.5～3.0`）、網格／陰影／座標軸、背景色、畫質預設（`auto` / `low` / `medium` / `high`）。切換渲染**絕不改變**幾何尺寸或姿勢。 | **已啟用** |
| 8 | `motion` | 動畫資料 | 動畫片段識別、影格率（FPS）與關鍵影格序列。 | **架構預留**（Phase 7 開放） |
| 9 | `camera` | 攝影機設定 | 投影模式（`perspective` / `orthographic`）、視角預設、位置與目標點。**純攝影機移動不寫入模型 Undo/Redo 編輯歷程**。 | **已啟用** |

---

## 二、完整 `schemaVersion: 2` JSON 結構範例

```json
{
  "schemaVersion": 2,
  "projectId": "jg-m1abc2-9x4k1p",
  "projectName": "成年男性基準角色",
  "templateId": "jg-adult-male",
  "templateVersion": "0.1.0",
  "createdAt": "2026-12-30T12:00:00.000Z",
  "updatedAt": "2026-12-30T12:05:00.000Z",
  "shape": {
    "version": 1,
    "params": {
      "shoulderWidth": 50,
      "upperArm": 50,
      "eyeSpacing": 50,
      "noseProjection": 50
    }
  },
  "pose": {
    "version": 1,
    "mode": "realistic",
    "joints": {
      "rightIndexPipDeg": 0,
      "rightElbowDeg": 0
    }
  },
  "expression": {
    "version": 1,
    "preset": "neutral",
    "symmetryLocked": true,
    "weights": {}
  },
  "gaze": {
    "version": 1,
    "mode": "neutral",
    "yawDeg": 0,
    "pitchDeg": 0
  },
  "outfit": {
    "version": 1,
    "slots": {
      "top": "athletic-tee-navy",
      "bottom": "athletic-shorts-charcoal",
      "hair": "male-short-layered-01",
      "accessories": []
    }
  },
  "material": {
    "version": 1,
    "overrides": {}
  },
  "rendering": {
    "version": 1,
    "style": "toon3",
    "wireframe": false,
    "outlineEnabled": true,
    "outlineThickness": 1.4,
    "showGrid": true,
    "showShadow": true,
    "showAxes": false,
    "backgroundColor": "#1b1f28",
    "qualityPreset": "auto"
  },
  "motion": {
    "version": 1,
    "clipId": null,
    "fps": 30,
    "keyframes": []
  },
  "camera": {
    "version": 1,
    "projection": "perspective",
    "preset": "front",
    "position": [0, 0.93, 3.45],
    "target": [0, 0.88, 0.04]
  }
}
```

---

## 三、舊版 `schemaVersion: 1` 相容與無損遷移

Phase 0 與 Phase 0.1 產出之 JSON（含 `jg-adult-male v0.1.0` 與 `jg-adult-demo v0.2.0`）採用扁平結構：

```json
{
  "schemaVersion": 1,
  "templateId": "jg-adult-demo",
  "templateVersion": "0.2.0",
  "shape": { "shoulderWidth": 50, "upperArm": 50, "eyeSpacing": 50, "noseProjection": 50 },
  "pose": { "rightIndexPipDeg": 0, "rightElbowDeg": 0 },
  "style": "toon3"
}
```

`parseAndValidateStudioProjectJson` 載入時的遷移規則：
1. 先依 `v1` 嚴格白名單驗證頂層欄位、模板清單（`TEMPLATE_REGISTRY`）、數值有限性與上下限。
2. 通過後呼叫 `migrateV1ToStudioProject`：
   - `v1.templateId` / `v1.templateVersion` → 精準對應載入原模板（**不將中性參數錯套至男性模板**）。
   - `v1.shape` → `v2.shape.params`
   - `v1.pose` → `v2.pose.joints`
   - `v1.style` → `v2.rendering.style`
   - 其餘新領域補齊該模板的安全預設值。
3. 狀態列明確顯示「已自動遷移舊版 v1 專案」。

---

## 四、安全性與嚴格白名單驗證規則

1. **純資料原則**：專案檔僅儲存可讀 JSON 數值與識別字串，**絕不執行匯入檔中的任何程式碼**。
2. **禁止遠端資源與未知欄位**：頂層與子物件皆套用白名單檢查；任何未宣告欄位（如 `remoteModelUrl`、`scriptPayload`）立即拒絕並標明失敗欄位名稱。
3. **原子性保護**：任一欄位驗證失敗（損壞 JSON、不支援版本、模板版本不符、數值 `NaN`/超界、非法樣式或描邊超界）時，**完整保留目前編輯中作品不被覆寫或清空**。

---

## 五、本機專案儲存與自動儲存隔離（IndexedDB）

`src/storage.ts` 建立本機 IndexedDB 資料庫 `j-genesis-studio-db`（版本 `1`），將使用者明確儲存與自動儲存**嚴格隔離於不同 Object Store**：

- `projects` Store：保存使用者明確點擊「儲存」或「另存新檔」之專案紀錄（含 `projectId`、`projectName`、`templateId`、`savedAt`、`document`）。
- `autosave` Store（固定鍵 `latest`）：於編輯後延遲自動寫入未完成狀態（含 `sourceProjectId`、`savedAt`、`document`）。
- **核心防覆寫保證**：自動儲存**只寫入 `autosave` Store，絕不覆蓋 `projects` Store 內使用者明確另存的版本**。重新整理頁面後，若 `autosave` 時間新於原專案，介面頂部顯示復原提示列，讓使用者明確選擇「復原未完成作品」或「略過」。

---

## 六、未來模組化專用副檔名規劃

本階段先行統一 `schemaVersion: 2` 內部領域邊界，後續階段將依各獨立領域對外提供對應副檔名（底層均為具領域驗證的 UTF-8 JSON 或本機封裝）：

| 副檔名 | 對應資料領域 | 預計導入階段 |
|---|---|---|
| `.jgenesis` | 完整專案（全部 9 領域） | Phase 1 起（現行以 `.json` 交換，格式完全相容） |
| `.jmodel` | 人物基礎外觀（`templateId` + `shape`） | Phase 3 |
| `.jpose` | 獨立骨架姿勢（`pose`） | Phase 2 |
| `.jface` | 獨立臉部表情與視線（`expression` + `gaze`） | Phase 4 |
| `.joutfit` | 獨立服裝與配件組合（`outfit` + `material`） | Phase 5 |
| `.jmotion` | 關鍵影格動作與動畫片段（`motion`） | Phase 7 |
