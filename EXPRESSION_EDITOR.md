# J-Genesis 靜態五官塑形、臉部表情與視線編輯器規格書（Phase 3 / Phase 4）

> 本文件定義 **J-Genesis｜創世・3D 建模工作室** 的靜態五官塑形（Phase 3，歸屬 `Shape`）、動態臉部表情與眼球視線系統（Phase 4，歸屬 `Expression` 與 `Gaze`）及獨立 `.jface` 格式規格。本階段（Phase 2.1）僅維持資料架構與資產盤點，不建立假控制滑桿。

---

## 一、核心架構原則：表情與五官外觀完全分離

1. **獨立資料領域**：臉部靜態五官塑形屬於 `shape`（例：眼距、鼻尖前突、眉骨高度、唇厚），臉部動態情緒屬於 `expression`，眼球注視屬於 `gaze`。
2. **無副作用疊加**：調整任何表情或歸零表情時，**絕不永久改動人物五官造型（Shape）**；反之調整五官比例後，既有表情權重仍以增量方式套用。
3. **可獨立儲存與跨角色套用**：表情資料未來可另存為獨立 `.jface` 檔，套用至任意相容模板人物，並於 Phase 7 作為動畫關鍵影格通道使用。

---

## 二、現有模型與上游資產實際盤點

### 1. 現有模型（`jg-adult-male.glb` / `jg-adult-demo.glb`）盤點結果

| 資產項目 | 現況盤點 | 缺口評估 |
|---|---|---|
| **身體／五官形態鍵（Morph Targets）** | 共 10 組，**全數為靜態體型與五官結構**（`measure-shoulder-dist-*`、`measure-upperarm-circ-*`、`l/r-eye-trans-*`、`nose-scale-depth-*`） | **目前共有 0 組臉部表情形態鍵** |
| **口腔內部結構（牙齒／舌頭）** | **已具備基礎幾何**：GLB 內已包含獨立 `MouthInterior` 網格（上排牙齒、下排牙齒、舌頭） | 目前剛性綁定於 `head` 骨骼，尚未獨立綁定下顎骨與舌骨 |
| **眼球（Eyes）與睫毛（Eyelashes）** | **已具備獨立子網格**（`Eyes`、`Eyelashes`） | 目前剛性綁定於 `head`，尚未拆出獨立 `eye.L` / `eye.R` 骨骼 |
| **下顎與舌頭骨骼** | 無（53 骨 `rig.game_engine.json` 僅至 `head`） | 缺少 `jaw` 與 `tongue00..07` 骨骼 |

### 2. 上游 MPFB2 CC0 官方可用表情資產盤點

經實際檢查上游 CC0 `makehumancommunity/mpfb2` 資產庫（`targets/expression/units/`），官方已提供 **34 組 FACS 對應表情動作單元**（涵蓋 3 種族群分類共 102 個 `.target.gz` 檔案，皆為 CC0-1.0 授權）：

- **眼部單元（6 組）**：`eye-left-closure`, `eye-right-closure`, `eye-left-opened-up`, `eye-right-opened-up`, `eye-left-slit`, `eye-right-slit`
- **眉毛單元（8 組）**：`eyebrows-left/right-down`, `eyebrows-left/right-up`, `eyebrows-left/right-inner-up`, `eyebrows-left/right-extern-up`
- **嘴部單元（12 組）**：`mouth-open`, `mouth-corner-puller`, `mouth-pursing`, `mouth-protusion`, `mouth-compression`, `mouth-depression`, `mouth-depression-retraction`, `mouth-elevation`, `mouth-eversion`, `mouth-retraction`, `mouth-upward-retraction`, `mouth-parling`, `mouth-part-later`
- **鼻部與頸肌單元（7 組）**：`nose-compression`, `nose-depression`, `nose-left/right-dilatation`, `nose-left/right-elevation`, `neck-platysma`

### 3. 缺少的表情資產、骨架與變形資料清單

為完整滿足下方 16 組快速表情與 24 組精細控制，Phase 4 建置管線需補強以下缺口：

| 缺少項目 | 具體內容 | 建議取得／建置方式 |
|---|---|---|
| **左右嘴角不對稱拆鍵** | 上游 MPFB2 嘴部單元多為左右對稱（如 `mouth-corner-puller`），無法直接做單邊冷笑／輕蔑 | 於本機建置管線以 X 軸平滑權重遮罩（`smoothstep`）將對稱嘴部單元拆分為 `*_L` 與 `*_R` 成對 Morph Targets |
| **臉頰控制形態鍵** | 缺少「臉頰上提（Cheek Raiser / AU6）」、「鼓起臉頰（Cheek Puff / AU34）」、「吸入臉頰（Cheek Suck / AU35）」 | 基於官方 CC0 底模臉頰拓撲區編寫可重現的參數化程序變形目標（或搭配官方 CC0 臉頰 sculpt target） |
| **牙齒／舌頭／下顎骨架** | 缺少 `jaw`（下顎開合、前伸、左右移動）與 `tongue00..03`（舌頭伸展／捲曲） | 自 MPFB2 CC0 `rig.default.json` 匯入 `jaw`、`tongue` 骨骼並分離 `MouthInterior` 上下齒與舌頭權重 |
| **眼球與眼瞼跟隨骨架** | 缺少 `eye.L`、`eye.R` 旋轉骨骼及眼瞼自動跟隨（Eyelid Follow） | 自 MPFB2 CC0 匯入 `eye.L/R` 骨骼，並於 `eyes` 上下轉動時微幅聯動上下眼瞼形態鍵 |
| **牙齒露齒與咬牙輔助鍵** | 強化露齒（Lip Funneler / Upper Lip Raiser）與下顎緊咬咬肌隆起 | 組合 `mouth-elevation`＋`mouth-eversion`＋咬肌局部增量鍵 |

---

## 三、快速表情規格（16 組，各 0～100 強度）

每組快速表情皆為一組經校準的 FACS 動作單元加權配方，提供 **0～100 連續強度滑桿**，並支援**多組表情同時混合**：

| 編號 | 繁體中文名稱 | 識別鍵 | 核心 FACS 動作單元組合 |
|---:|---|---|---|
| 01 | 無表情 | `neutral` | 全單元歸零（中立基準） |
| 02 | 開心 | `happy` | 嘴角上揚＋臉頰上提＋下眼瞼微瞇＋輕微張口露齒 |
| 03 | 憤怒 | `angry` | 雙眉內側下壓＋皺眉＋鼻翼擴張＋唇部緊壓／微露齒 |
| 04 | 悲傷 | `sad` | 眉毛內側上揚＋嘴角下壓＋上眼瞼微垂 |
| 05 | 驚訝 | `surprised` | 眉毛整體上揚＋睜大眼睛＋下顎打開（O 型嘴） |
| 06 | 恐懼 | `fear` | 眉內上揚併攏＋睜大眼睛＋嘴角水平向後拉伸＋下顎微張 |
| 07 | 厭惡 | `disgust` | 皺鼻＋上唇上提＋眉心下壓＋輕微瞇眼 |
| 08 | 冷笑 | `smirk` | 單側嘴角上揚＋對側微壓＋眼瞼微瞇（不對稱預設） |
| 09 | 輕蔑 | `contempt` | 單側嘴角向後拉緊＋單側眉梢微抬＋下巴微收 |
| 10 | 專注 | `focused` | 雙眉輕微下壓＋輕微瞇眼凝視＋嘴唇自然抿合 |
| 11 | 自信 | `confident` | 雙眉微揚舒展＋嘴角自然上揚＋下顎穩定 |
| 12 | 疑惑 | `confused` | 單眉上揚＋對側眉下壓＋嘴角微撇 |
| 13 | 痛苦 | `pain` | 雙眼緊閉＋雙眉深皺＋皺鼻＋嘴角後拉並露齒 |
| 14 | 疲憊 | `tired` | 上眼瞼半閉＋眉尾下垂＋嘴部微鬆微張 |
| 15 | 吶喊 | `shout` | 下顎大幅張開＋嘴角拉伸露齒＋雙眉上壓／張裂＋鼻翼擴張＋頸闊肌收緊 |
| 16 | 咬牙 | `grit` | 上下齒緊咬＋上下唇向後拉開露齒＋鼻翼微張＋下顎微前伸 |

### 多表情混合與衝突權重解算規則
- **軟上限飽和（Soft Clamping）**：多組快速表情同時開啟（例：開心 60 + 驚訝 50）時，各底層 AU 權重採平滑上限函數 `1 - ∏(1 - w_i)` 或權重歸一化，避免頂點累加過衝爆裂。
- **拮抗對互斥解算（Antagonist Resolution）**：
  - `閉眼` 與 `睜大眼睛` 互為拮抗：採淨差值或優先權混合，禁止同時將眼皮拉裂。
  - `嘴巴張開` 與 `抿嘴` 互為拮抗：張開權重高於閾值時自動衰減抿嘴權重。
  - `嘴角上揚` 與 `嘴角下壓` 互為拮抗：依主導權重平滑插值，避免嘴角折疊穿模。

---

## 四、精細表情與視線控制（24 項＋口腔／對稱）

支援 **左右臉獨立控制** 與 **對稱鎖定開關（Symmetry Lock）**：

| 區域 | 精細控制項目（共 24 項） |
|---|---|
| **眉毛（4）** | 眉毛內側上揚（L/R）、眉毛外側上揚（L/R）、眉毛下壓（L/R）、皺眉（眉心聚攏） |
| **眼部與視線（6）** | 睜大眼睛（L/R）、瞇眼（L/R）、閉眼（L/R）、左右眼獨立眨眼、眼球上下左右移動（Yaw/Pitch）、注視指定 3D 目標（Look-At Target） |
| **鼻部與臉頰（5）** | 皺鼻、鼻翼擴張（L/R）、臉頰上提（L/R）、鼓起臉頰（L/R）、吸入臉頰（L/R） |
| **嘴唇與下顎（9）** | 嘴角上揚（L/R）、嘴角下壓（L/R）、嘴角左右拉伸（L/R）、嘟嘴、抿嘴、露齒、嘴巴張合、下顎前伸、下顎左右移動 |
| **口腔結構預留** | 上排牙齒、下排牙齒（隨下顎聯動）、舌頭前後伸縮與捲曲、口腔內壁防穿模遮罩 |

---

## 五、靜態五官塑形規格（歸屬 `Shape`｜Phase 3）

為使每個角色具備獨一無二且可永久保存的臉部身分特徵，靜態五官獨立歸屬於 `ShapeDomain.face`，**不因表情歸零或套用 `.jface` 而被覆寫**：

| 五官區域 | 規劃參數（共 27 項，支援對稱與左右眼獨立微調） |
| --- | --- |
| 頭骨與額眉 | 頭型長寬高、額頭高度與突出程度、眉骨立體度、眉毛間距、眉毛角度 |
| 眼睛與眼瞼 | 眼睛大小、眼距（Phase 0.1 已實作）、眼睛高度、眼睛角度、眼窩深度、眼皮厚度、雙眼皮摺線、虹膜大小與顏色（左右眼支援異色瞳獨立設定）、眼睫毛長度與濃度 |
| 顴骨與臉頰 | 顴骨高度與突出度、臉頰飽滿度 |
| 鼻子 | 鼻梁高度與寬度、鼻翼大小、鼻尖前突（Phase 0.1 已實作）與鼻尖角度 |
| 嘴巴、耳朵與下顎 | 嘴巴大小、嘴唇上下厚度、靜態嘴角位置、耳朵大小與角度、下顎寬度、下巴長度與突出程度 |

---

## 六、技術實作與獨立 `.jface` 表情格式（v1 草案）

- **混合驅動管線**：採 **Morph Targets（Blend Shapes）＋ Facial Rigging（`eye.L/R`、`jaw`、`tongue`）** 混合架構，並依 **FACS（Facial Action Coding System）** 命名規範定義底層權重鍵名。
- **獨立資料保證**：靜態五官屬 `Shape`、動態表情屬 `Expression`、眼球視線屬 `Gaze`；當 `.jface` 權重全數歸零時，必須 100% 恢復角色原始靜態五官。
- **`.jface` 獨立表情檔案格式草案**：

```json
{
  "formatVersion": 1,
  "faceId": "jface-battle-grit-01",
  "faceName": "戰鬥咬牙專注",
  "rigId": "jg-human-rig",
  "minFaceSchemaVersion": 1,
  "presets": {
    "angry": 70,
    "focused": 40,
    "grit": 55
  },
  "symmetryLocked": false,
  "auWeights": {
    "AU4_browLower_L": 0.72,
    "AU4_browLower_R": 0.65,
    "AU25_lipsPart": 0.35
  },
  "gaze": {
    "mode": "angles",
    "yawDeg": 0,
    "pitchDeg": -3
  },
  "metadata": {
    "createdAt": "2026-12-30T00:00:00.000Z"
  }
}
```
