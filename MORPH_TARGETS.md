# J-Genesis 形態鍵與參數化塑形技術文件（MORPH_TARGETS.md）

> **適用版本**：`v0.3.3`（Phase 3.3）  
> **實作核心**：`src/parametricSculpt.ts`、`src/sculptSchema.ts`、`src/humanRig.ts`

---

## 1. 雙軌混合變形架構（GPU Morph Targets ＋ C² 解剖參數場）

為了兼顧 **官方 MakeHuman/MPFB2 CC0 資產真實性**、**行動裝置 WebGL2 記憶體限制** 與 **113 項獨立角色塑形自由度**，J-Genesis Phase 3 採用雙軌混合架構：

1. **第一軌：10 組內建 GPU Morph Targets（GLB 原生形態鍵）**
   - 直接烘焙於 `jg-adult-male.glb`、`jg-adult-female.glb` 與 `jg-adult-demo.glb` 的全部 7 個網格（`Body`、`Eyes`、`Eyelashes`、`MouthInterior`、`TShirt`、`Shorts`、`Hair`）：
     1. `measure-shoulder-dist-decr` / `measure-shoulder-dist-incr`（肩寬）
     2. `measure-upperarm-circ-decr` / `measure-upperarm-circ-incr`（上臂粗細）
     3. `l-eye-trans-in` / `r-eye-trans-in` / `l-eye-trans-out` / `r-eye-trans-out`（眼距）
     4. `nose-scale-depth-decr` / `nose-scale-depth-incr`（鼻尖前突）
   - 保留 100% Phase 0 / 0.1 / 1 / 2 舊版專案相容性，並搭配 `manifest.skeleton.morphJointLocalOffsets` 同步平移骨骼原點。

2. **第二軌：113 項宣告式 C² 連續解剖參數變形場（`ParametricSculptEngine`）**
   - 若將 113 組高密度位移全部烘焙為 GPU Morph Targets，單一 GLB 檔案會膨脹超過 50 MB 並超出部分行動裝置 WebGL2 `MAX_VERTEX_TEXTURE_IMAGE_UNITS` 限制。
   - J-Genesis 在模型載入時一次性快取全部 7 個網格的原始頂點緩衝與 MPFB2 蒙皮區域權重（`head`、`neck`、`torso`、`armL/R`、`handL/R`、`fingerL/R`、`legL/R`、`footL/R`），以及 57 根骨骼的世界原點座標。
   - 每當塑形參數變更時，對所有頂點與全部 57 根骨骼執行**完全相同的連續場 `deformPoint(x, y, z)`**：
     - 單次更新耗時約 `2–4 ms`，無變動（旋轉鏡頭／調整姿勢／IK 拖曳）時直接快取命中 **`0.00 ms`**。
     - 衣物、頭髮、眼球、睫毛、口腔內壁與人體皮膚保持嚴格同步位移，徹底避免衣物脫離或眼球懸浮。
     - 57 根骨骼重算父層相對位置並呼叫 `skeleton.calculateInverses()`，IK 臂展／腿長與 Phase 2.2 手部碰撞厚度係數（`palmThicknessScale`）即時同步更新。
     - 每次變形結束自動將腳底最低點對齊至 `Y = 0.000 m`。

---

## 2. 113 項參數分類清單（對應 `SCULPT_PARAM_DEFS`）

| 階段 | 分類 | 參數數量 | 代表性控制項 |
| :---: | :--- | :---: | :--- |
| `3.0` | 整體人體比例 (`proportions`) | 22 | `heightCm`（145–210cm 直接輸入）、頭身比、坐高、軀幹／頸／上下臂／大腿／小腿長、手腳大小、胸腰骨盆寬厚 |
| `3.1` | 身體組成外觀 (`composition`) | 6 | 全身肌肉量、全身體脂外觀、骨架粗細、肌肉飽滿度、肌肉線條明顯度、皮下脂肪外觀 |
| `3.1` | 頸部與肩膀 (`neckShoulder`) | 5 | 斜方肌、三角肌、肩膀厚度、平肩／斜肩輪廓、喉結突出程度 |
| `3.1` | 胸部與胸廓 (`chest`) | 9 | 胸廓大小、胸部大小／形狀／高度／間距、胸肌厚度／寬度、左胸／右胸獨立微調 |
| `3.1` | 背部與背闊肌 (`back`) | 4 | 背部厚度、背闊肌（倒三角）、肩胛輪廓、上背與下背曲度 |
| `3.1` | 腹部與腰線 (`abdomen`) | 5 | 腹部大小、腹部隆起、腹肌明顯度、腰部收窄曲線、腹外斜肌 |
| `3.1` | 手臂與肌群 (`arms`) | 5 | 上臂粗細、前臂粗細、肱二頭肌、肱三頭肌、手腕粗細 |
| `3.1` | 手掌與手指 (`hands`) | 5 | 手掌長／寬／厚、手指長／粗（連動更新 Phase 2.2 握拳碰撞求解器） |
| `3.1` | 骨盆、臀部與下肢 (`lowerBody`) | 9 | 臀部高度／突出、大腿粗細／股四頭肌、小腿粗細／腓腸肌、腳踝粗細、腳掌長／寬 |
| `3.2` | 頭型與臉型 (`headFace`) | 14 | 頭寬／頭高、前額高／突出、頭顱深度、顴骨高／寬、臉頰飽滿／凹陷、下顎寬／角、下巴長／寬／突出 |
| `3.2` | 眼睛與眼瞼 (`eyes`) | 9 | 眼睛大小／寬／高／間距／角度、眼窩深度、眼皮厚度、雙眼皮程度、虹膜大小 |
| `3.2` | 鼻子與鼻翼 (`nose`) | 8 | 鼻子大小／高度位置、鼻梁高／寬、鼻翼大小／寬、鼻尖角度、鼻尖前突 |
| `3.2` | 嘴巴與嘴唇 (`mouth`) | 7 | 嘴巴大小／高度位置、嘴唇整體／上唇／下唇厚度、嘴角靜態位置、嘴部前突 |
| `3.2` | 耳朵與耳垂 (`ears`) | 5 | 耳朵大小／高度／角度、耳垂長度、耳朵突出程度 |
| **合計** | **14 大解剖分類** | **113** | 全部對應真實 3D 幾何與 57 骨同步變形（零假滑桿） |

---

## 3. 與 Phase 4 動態表情拓撲相容性保證

- 所有靜態五官變形僅修改頂點空間座標，**不增刪頂點、不改動面索引、不破壞 MPFB2 原始邊緣環（Edge Loops）**。
- 靜態五官儲存在 `ShapeDomain`（`shape.sculpt`），未來動態表情與視線將獨立儲存於 `ExpressionDomain` 與 `GazeDomain`，表情歸零時保證 100% 恢復角色原始五官特徵。
