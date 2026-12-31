# J-Genesis 模型交換規格（JGENESIS_MODEL_SPEC）

版本：1.0（2026-12-31，隨 V2.0 整合開發階段 E 制定）
適用：Jarvis 製作的角色模型 ⇄ J-Genesis（Aether 系統整合）雙向交換。

## 1. 目的

讓角色模型在「建模端」（Jarvis）與「工作室端」（J-Genesis）之間交換時，
不只傳幾何，還傳**身分、骨架、部位、形態、材質、服裝、地標與能力**，
使接收端能正確判定可編輯範圍、還原部位辨識結果，並避免頂點層資料
（部位遮罩、morph delta）在模型改版後錯位套用。

## 2. 交換包結構（Jarvis 資料夾）

```
<角色名>/
├─ <角色名>.glb            # 模型本體（glTF Binary；單一自洽檔案）
├─ character.json           # 身分與綁定（必填）
├─ skeleton.json            # 骨架清單與 Rest 姿勢（必填）
├─ regions.json             # 部位區域（skin weight 主導影響統計）
├─ morphs.json              # morph target 清單（無則空陣列＋note）
├─ materials.json           # 材質清單與 PBR 參數
├─ outfit.json              # 服裝槽位（無獨立服裝件則空陣列＋note）
├─ landmarks.json           # 解剖地標
├─ capabilities.json        # 逐項能力判定（full/partial/calibration/unsupported）
├─ textures/                # 外部貼圖（若 GLB 未內嵌）
├─ masks/                   # 部位遮罩圖（選填；頂點層資料優先用 regions.json）
└─ preview.png              # 預覽圖（選填；由渲染端產生）
```

每份 JSON 的正式結構由 `schemas/` 目錄的 JSON Schema（draft 2020-12）定義：
`character.schema.json`、`skeleton.schema.json`、`regions.schema.json`、
`morphs.schema.json`、`materials.schema.json`、`outfit.schema.json`、
`landmarks.schema.json`、`capabilities.schema.json`。
完整範例見 `examples/arc07/`（以 ARC-07 實際分析數據產出；不含 preview.png，
該圖由渲染端產生）。

## 3. 版本識別與相容檢查

- 每份 JSON 必含 `format`（固定字串，如 `jgenesis-character`）、`version`（整數，由 1 起）與 `characterId`。
- 接收端檢查順序：①`format` 不符 → 拒絕並說明；②`version` 高於接收端支援 → 拒絕並提示更新；
  低於或等於 → 依該版本欄位語意讀取（新版欄位皆為選填、向後相容新增）。
- 模型本體以 `character.json.source.sha256`（整檔 SHA-256）與 `byteLength` 驗證完整性；
  不符視為檔案損壞或被竄改，拒絕載入。
- `.jcharacter` 封裝（J-Genesis 匯出格式）另有自己的 manifest（format=`jcharacter`、version=1），
  內含模型 SHA-256 與大小，匯入時同樣驗證（見 `src/externalPackage.ts`）。

## 4. 頂點資料綁定（最重要）

頂點層資料（regions 統計、morph delta、遮罩）**沒有獨立意義**，必須綁定：

1. **模型版本**：`character.json.source.sha256` 指認唯一的 GLB 位元內容。
2. **Mesh / Primitive 索引**：`character.binding.meshIndex` 與 `binding.primitives[].primitiveIndex`。
3. **頂點順序與數量**：`binding.primitives[].vertexCount` 逐 primitive 記錄；
   頂點層陣列的第 i 筆永遠對應該 primitive 內的第 i 個頂點。
4. 任一項不符（hash 不同、primitive 數不同、頂點數不同）→ 頂點層資料**不得套用**，
   接收端必須重新分析（如以 skin weight 重建 regions）並在能力報告中標示。

## 5. GLB extras 攜帶識別資料（單檔交換約定）

只交換單一 GLB 時，身分識別寫入 glTF extras，接收端優先讀取：

```jsonc
// asset.extras
{
  "jgenesis": {
    "characterId": "JG-EXT-0001",
    "specVersion": 1,
    "rigFamily": "mpfb-game-rig-57",   // 骨架家族識別
    "regionsRef": "regions.json"        // 同包內的部位資料（若有）
  }
}
// 每個骨骼 node.extras（選填）
{ "jgenesis": { "region": "chest", "side": null } }
```

無 extras 時接收端退回啟發式分析（骨名比對＋IBM 檢核），能力等級依分析結果判定，
不得預設為完整支援。

## 6. 骨架約定

- 優先支援 MPFB game rig 57 骨標準命名（`Root/pelvis/spine_01…/head/五指三節/twist 骨`），
  53 骨（缺 twist 等非核心骨）可給 B 級。
- Rest 姿勢：骨骼局部位置為權威來源；Inverse Bind Matrices 應與 Rest 階層一致（偏差 ≤ 2mm 給 A 級）。
- `skeleton.json` 的 `parent` 以骨名表示（根骨為 null 或場景根名稱），
  `restWorldPosition` 為階層合成結果，供接收端快速檢核。

## 7. 部位（regions）約定

- 區域 ID 固定詞彙：`root/pelvis/waist/chest/neck/head` 與雙側
  `upperArm/forearm/hand/fingers/thigh/calf/foot_{l|r}`。
- `method` 標示產生方式：`skin-weight-dominant-influence`（自動）、`manual`（人工）、`hybrid`。
- 統計空間為 bind space；`centroid`/`bounds` 單位為公尺。
- 接收端允許人工校準覆寫（骨骼重新指定、區域強度），校準屬接收端角色資料，不回寫交換包。

## 8. 能力詞彙

逐項能力狀態四值（禁止以單一旗標概括）：

| 值 | 意義 |
|---|---|
| `full` | 完整支援 |
| `partial` | 部分支援（note 說明缺口） |
| `calibration` | 需要校準後可用 |
| `unsupported` | 尚未支援（note 說明原因） |

能力項 ID：`mesh/skeleton/pose/proportions/localSculpt/morphTargets/materials/animation/exchangeData`。

## 9. 交換流程

- **Jarvis → J-Genesis**：交付完整資料夾 → 匯入 GLB → 驗證 character.json 的 hash 與 binding →
  以 skeleton.json 檢核骨架 → 以 regions.json 初始化部位（與本機 skin weight 分析交叉驗證）→
  能力以 capabilities.json 為申報值、本機分析為實測值，兩者不符時以實測為準並註記。
- **J-Genesis → Jarvis**：匯出 `.jcharacter`（原始 GLB＋character 文件＋編輯狀態）或烘焙 GLB；
  編輯狀態（比例／局部塑形／材質覆寫／校準）格式見程式內 `ExternalEditState`（version 1），
  全部為非破壞性參數，可完整還原為原始模型。

## 10. 誠實條款

- capabilities 申報不得高於實測；模型自身的限制（如共用網格、分段剛性權重、
  貼圖式五官、無獨立眼球）應在 note 中揭露，不得以交換規格掩蓋。
- morphs/outfit 為空時以空陣列＋note 說明，不得省略檔案。
