# J-Genesis 專案與獨立角色資料格式規格（`schemaVersion: 2`）

本文件定義 **J-Genesis｜創世・3D 建模工作室** 的核心資料架構，落實「九大獨立領域分離」、「零遠端資源白名單安全驗證」、「舊版 v1 無損遷移」與「IndexedDB 本機管理／跨裝置 JSON 交換」要求。

---

## 一、九大獨立角色資料領域

在 `StudioProjectDocument`（`schemaVersion: 2`）中，所有人物屬性皆拆分至 9 個具獨立版本號的領域物件，**絕不混合為不可拆分的單一結構**：

| # | 領域鍵 | 中文名稱 | 獨立職責與不變量 | Phase 1 實作狀態 |
|---:|---|---|---|---|
| 1 | `shape` | 人物外觀 | 靜態體型與五官形態參數（`shoulderWidth`, `upperArm`, `eyeSpacing`, `noseProjection`；未來擴充全身比例與五官細調）。調整外觀時保留相容的姿勢。 | **已啟用** |
| 2 | `pose` | 骨架姿勢 | `rigId`（`jg-human-rig`）、`rigVersion`（`2.0.0`）、57 骨局部旋轉（`boneRotations`）、根位移旋轉（`rootPosition` / `rootRotation`）、骨盆重心偏移（`pelvisOffset`）、四肢 IK 狀態（`ikChains`）、關節鎖定（`jointLocks`）、對稱開關與三段活動限制（`realistic` / `stylized` / `free`）。調整姿勢絕不改動外觀。 | **已全面啟用（Phase 2 / 2.1）** |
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

## 五、本機專案與姿勢庫儲存（IndexedDB v2）

`src/storage.ts` 建立本機 IndexedDB 資料庫 `j-genesis-studio-db`（版本 `2`，自 v1 無損升級），嚴格隔離三座獨立 Object Store：

- `projects` Store：保存使用者明確點擊「儲存」或「另存新檔」之專案紀錄（含 `projectId`、`projectName`、`templateId`、`savedAt`、`document`）。
- `autosave` Store（固定鍵 `latest`）：於編輯後延遲自動寫入未完成狀態，**絕不覆蓋 `projects` Store 內使用者明確另存的版本**。
- `poses` Store（Phase 2.1 新增）：保存使用者自訂之 `.jpose` 姿勢資產（含 `poseId`、`poseName`、`rigId`、四元數旋轉、WebGL2 自動縮圖與收藏標記）。

---

## 六、獨立 `.jpose` 姿勢格式（`formatVersion: 1`｜Phase 2.1 已上線）

- 內部旋轉以單位四元數 `[x, y, z, w]` 儲存（介面自動換算為直覺角度 `°`），嚴格排除任何體型、五官、膚色與服裝欄位。
- 必備欄位：`formatVersion`, `poseId`, `poseName`, `rigId`, `rigVersion`, `boneMapping`, `localRotations`, `rootTransform`, `ikTargets`, `jointLocks`, `metadata`。
- 載入時強制檢查 `rigId === 'jg-human-rig'` 與白名單骨名；不相容骨架立即拒絕並提示，跨身高角色套用時自動等比縮放骨盆位移並略過目標模板無對應之輔助扭轉骨。

---

## 七、模組化專用副檔名生態系（詳見 [CHARACTER_ASSETS.md](./CHARACTER_ASSETS.md)）

| 副檔名 | 對應資料領域 | 狀態 |
|---|---|---|
| `.jgenesis`（現行 `.json` v2） | 完整專案（全部 9 領域） | **Phase 1 / 2 已上線** |
| `.jpose` | 獨立骨架姿勢（純四元數 `pose`） | **Phase 2.1 已上線** |
| `.jmodel` | 永久角色身分原型（`Identity + Shape + Skin + Hair`） | Phase 3 |
| `.jface` | 獨立臉部表情與視線（`expression` + `gaze`） | Phase 4 |
| `.joutfit` | 獨立服裝與配件組合（`outfit` + `material`） | Phase 5 |
| `.jmotion` | 關鍵影格動作與動畫片段（`motion`） | Phase 7 |
