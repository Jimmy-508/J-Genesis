# J-Genesis 角色永久保存與 `.jmodel` 資產規格（CHARACTER_LIBRARY.md）

> **核心理念**：一次建模、永久保存、自由演繹、跨作品應用  
> **實作檔案**：`src/sculptSchema.ts`、`src/storage.ts`、`src/sculptUi.ts`、`src/types.ts`

---

## 1. 角色一致性與獨立資料邊界

在 J-Genesis 中，角色本體（身分、體型、五官、基礎膚色與外觀）與姿勢（`.jpose`）、未來表情（`.jface`）、服裝（`.joutfit`）及動畫（`.jmotion`）徹底分離：

- **`.jmodel`（角色外觀資產）**：僅保存 `ShapeDomain`（113 項塑形參數、鎖定狀態、對稱、隨機種子）與 `AppearanceSettings`（膚色／HSV／粗糙光澤／髮色／眉色／虹膜／服裝顯示模式），**嚴禁寫入任何骨骼姿勢旋轉或攝影機狀態**。
- **套用行為保證**：
  - 將 `.jmodel` 套用至相容角色時，自動保留目前姿勢與攝影機視角。
  - 將 `.jpose` 套用至不同 `.jmodel` 角色時，各自完整保留原始身體比例與五官外觀。
  - 若目標角色與目前基礎原型（如男／女／中性）不同，系統自動切換對應原型並保留相容資料。

---

## 2. `.jmodel` v1 JSON 檔案格式

```json
{
  "formatVersion": 1,
  "characterId": "jmodel-mk81a2-9x3c",
  "characterName": "原創格鬥家測試角色",
  "templateId": "jg-adult-male",
  "templateVersion": "0.1.0",
  "rigId": "jg-human-rig",
  "rigVersion": "2.0.0",
  "locked": true,
  "shape": {
    "version": 1,
    "params": { "shoulderWidth": 66, "upperArm": 68, "eyeSpacing": 50, "noseProjection": 50 },
    "sculpt": { "heightCm": 180, "muscleMass": 76, "jawWidth": 76 },
    "locks": { "heightCm": true },
    "symmetryEnabled": true,
    "randomSeed": 1042,
    "activePresetId": "athletic"
  },
  "appearance": {
    "skinPresetId": "tan",
    "skinHex": "#a97a58",
    "skinHueShift": 0,
    "skinSaturation": 0,
    "skinLightness": 0,
    "skinRoughness": 68,
    "skinGloss": 22,
    "hairColor": "#2b1c15",
    "eyebrowColor": "#221c18",
    "irisColor": "#4d321c",
    "garmentMode": "athleticTee"
  },
  "assetDependencies": {
    "baseAssetPath": "./assets/jg-adult-male.glb",
    "license": "CC0-1.0"
  },
  "createdAt": "2026-12-30T09:40:00.000Z",
  "updatedAt": "2026-12-30T09:40:00.000Z",
  "thumbnailDataUrl": "data:image/png;base64,..."
}
```

### 安全白名單與防呆機制（`parseAndValidateJModel`）

- 嚴格檢查頂層欄位白名單（14 個宣告欄位），拒絕任何未知欄位、遠端資源 URL 或腳本內容。
- 所有 `shape.sculpt` 數值皆經 `SCULPT_PARAM_BY_KEY` 白名單過濾與邊界夾限（clamping）。
- 匯入失敗時完整保留當前工作區作品，不破壞未儲存進度。

---

## 3. 本機離線角色庫（IndexedDB v3 `characters` Store）

- 資料庫：`j-genesis-studio-db`（版本自動由 v2 無損升級至 **v3**，100% 保留既有 `projects`、`autosave`、`poses` 資料）。
- 支援功能：
  1. **保存角色 / 鎖定原型並保存**：自動擷取 180×180 透明骨架預覽縮圖並寫入本機 IndexedDB。
  2. **鎖定原始角色**：鎖定後防止誤刪，可透過「複製副本」衍生新版本角色。
  3. **套用角色**：即時載入角色外觀且不清除目前姿勢。
  4. **恢復原始原型**：一鍵將未鎖定塑形參數歸回目前原型中立值。
  5. **匯出 / 匯入 `.jmodel`**：純資料 JSON 跨裝置離線交換。
