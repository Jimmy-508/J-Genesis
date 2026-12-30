# J-Genesis 服裝與虛擬試衣系統規格（OUTFIT_SYSTEM.md｜Phase 5）

- **適用階段**：Phase 5 服裝配件與未來虛擬試衣擴充（本階段保留獨立資產邊界、量測介面與 `.joutfit` 資料格式）
- **核心原則**：人體（`Body`）與服裝（`Outfit`）及配件（`Accessories`）必須分離管理；切換服裝不得重置人物體型、五官或已擺好的 57 骨姿勢。

---

## 一、14 種服裝與配件分類

| 分類 | 掛載方式 | 階層順序（Layer） | 說明 |
| --- | --- | :---: | --- |
| 上衣（T 恤）、襯衫、背心 | SkinnedMesh 綁定標準 57 骨 | Layer 1–2 | 延續 Phase 0.1 `TShirt` 蒙皮轉移流程 |
| 外套、裝甲 | SkinnedMesh（附外層偏移量） | Layer 3 | 疊穿於內層上衣之外，啟用自動穿模膨脹補償 |
| 褲子 | SkinnedMesh 綁定下半身骨骼 | Layer 1–2 | 延續 Phase 0.1 `Shorts` 蒙皮與跨腿無破面結構 |
| 鞋子、手套 | SkinnedMesh 綁定腳踝／手腕＋指骨 | Layer 2 | 支援鞋跟高度補償（同步微調 `Root.y` 使鞋底貼地） |
| 帽子、眼鏡、手錶、飾品、背包、自訂配件 | **Socket Rigid Attachment**（綁定單一骨骼定位點） | Attachment | 掛載於 `head`、`hand_l/r`、`spine_03` 等標準連接點，支援位置／旋轉／縮放微調 |

---

## 二、多層穿戴、體型適應與防穿模機制

1. **多層服裝疊穿與局部隱藏（Body Occlusion Mask）**：
   - 每件服裝宣告所覆蓋的身體頂點區段（如 `chest`, `upperBack`, `thighs`），穿戴長袖或外套時於 Shader 層隱藏被完全遮蓋之底層皮膚與內衣三角形，從根本消除極端動作下的穿透且節省 GPU 繪製。
2. **體型變化即時適應**：
   - 延續 Phase 0.1 已驗證之 `build-male-prototype.mjs` 形態鍵轉移流程：服裝網格預先烘焙對應 `Body` 主要體型 Morph Targets（或於載入時透過最近鄰重心座標自動投射偏移量），使肩寬、胸圍、腰圍調整時衣服同步貼合。
3. **姿勢連動與平滑偏移**：
   - 服裝與人物共用同一組 `THREE.Skeleton` 實例，零重複骨架計算，確保在格鬥姿勢、蹲姿與高踢腿時 100% 同步連動。

---

## 三、虛擬試衣實體尺寸資料規格

為支援未來真實尺碼試穿，系統於 `BodyMeasurements` 獨立維護以下 10 項實算人體尺寸（由模型網格世界座標直接量測，單位 `mm`）：

| 尺寸項目 | 狀態 | 量測基準 |
| --- | --- | --- |
| 肩寬（`shoulderWidthMm`） | 已實作（Phase 0.1） | 左右肩峰頂點距離 |
| 胸圍（`chestCircumferenceMm`） | Phase 3/5 規劃 | 乳頭高度水平切面多邊形周長 |
| 腰圍（`waistCircumferenceMm`） | Phase 3/5 規劃 | 自然腰線水平切面周長 |
| 臀圍（`hipCircumferenceMm`） | Phase 3/5 規劃 | 臀部最豐滿水平切面周長 |
| 臂長（`armLengthMm`） | Phase 3/5 規劃 | 肩峰 → 鷹嘴突 → 腕骨折線總長 |
| 頸圍（`neckCircumferenceMm`） | Phase 3/5 規劃 | 喉結下方頸部切面周長 |
| 頭圍（`headCircumferenceMm`） | Phase 3/5 規劃 | 眉骨上方至後腦隆突水平周長 |
| 腿長（`inseamLengthMm` / `outseamMm`） | Phase 3/5 規劃 | 褲檔內長與髂嵴至腳踝外長 |
| 腳長與腳寬（`footLengthMm` / `footWidthMm`） | Phase 3/5 規劃 | 足跟至最長腳趾距離與前掌最寬距 |

### 視覺試穿 vs 精確物理版型模擬（誠實邊界區分）
- **視覺試穿（Visual Try-On｜Phase 5 目標）**：透過 SkinnedMesh 蒙皮、體型形態鍵對位與穿模遮罩，呈現服裝剪裁、版型比例、配色與動態姿勢視覺效果，適合角色創作與造型預覽。
- **精確物理版型模擬（Physical Garment Simulation｜後續研究）**：涉及布料楊氏模數、經緯紗張力、縫份版片（DXF/ASTM）與即時布料有限元素碰撞模擬，不於 Phase 5 宣稱具備成衣打版精度。

---

## 四、獨立 `.joutfit` 服裝與配件交換格式（v1 草案）

```json
{
  "formatVersion": 1,
  "outfitId": "joutfit-sport-set-01",
  "outfitName": "深科技藍運動套裝",
  "rigId": "jg-human-rig",
  "minRigVersion": "1.0.0",
  "items": [
    {
      "itemId": "tshirt-tech-blue",
      "category": "top",
      "layer": 1,
      "bindingMode": "skinned",
      "meshAsset": "./assets/outfits/tshirt_tech_blue.glb",
      "occlusionMask": ["torso_upper"],
      "materialOverrides": {
        "baseColor": "#2a3b4f",
        "roughness": 0.72
      },
      "visible": true
    }
  ],
  "accessories": [
    {
      "itemId": "watch-sport-l",
      "category": "watch",
      "bindingMode": "socket",
      "attachBone": "hand_l",
      "localOffset": [0, 0.03, 0],
      "localRotationDeg": [0, 0, 0],
      "scale": [1, 1, 1]
    }
  ],
  "license": {
    "source": "J-Genesis / MPFB2 CC0-1.0",
    "spdx": "CC0-1.0"
  }
}
```
