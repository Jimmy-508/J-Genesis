# J-Genesis 成人人體解剖模組技術規格（ADULT_ANATOMY.md｜Phase 3.1 補充規格）

> **模組名稱**：Adult Anatomy Module（成人解剖結構獨立模組）  
> **定位與用途**：非色情、純解剖學研究、人體造型比例參考與服裝版型／虛擬試衣（特別是下身襠部結構、褲裝立襠與壓縮適配）工程用途。  
> **實作狀態**：已完成架構與資料格式規格確立（Phase 3.1 補充設計），**目前尚未提前實作無資產支撐的介面假滑桿**；現行系統維持 `v0.3.3` 穩定進度與既有功能不變。

---

## 一、核心設計原則與邊界約束

1. **僅限成年人體原型（Adult-Only Prototype Guard）**
   - 本模組嚴格綁定 `manifest.ageCategory === 'adult'` 之成年原型（現行包含 `jg-adult-male`、`jg-adult-female`、`jg-adult-demo`、`jg-custom-human`）。
   - 任何未來若擴充之非成年／通用非人原型，系統於 Schema 驗證層與載入層強制停用並拒絕掛載本模組。
2. **非色情、解剖學與服裝工程導向**
   - 僅提供標準中立解剖學參考結構與服裝設計所需之體積／輪廓比例參數，不提供任何性暗示姿勢、表情、互動或情色渲染預設。
3. **獨立解剖模型部件（Independent Modular Component）**
   - 外生殖器結構**絕不永久烘焙或合併於基礎 `Body` 網格**，而是以獨立可插拔網格部件（`AdultAnatomyMesh`）管理，與基礎人體 `Body` 保持拓撲分離與可無損卸載。
4. **預設基礎衣物覆蓋（Default Garment Coverage）**
   - 系統預設啟動、體型預設切換、隨機生成、縮圖擷取與一般建模工作流程中，一律維持基礎運動服裝（`TShirt`＋`Shorts`）完整覆蓋。
   - 僅於使用者於獨立模組面板中明確啟用「解剖參考／服裝版型檢視」時，方允許切換下身檢視狀態，且絕不自動持久化為公開預設畫面。
5. **獨立管理與零領域污染**
   - 模組介面與一般 113 項人體塑形面板（`塑形`）徹底分離；調整、啟用或停用本模組，**不得影響原有姿勢（`.jpose`）、體型（`ShapeDomain`）與服裝（`OutfitDomain`）資料**。

---

## 二、模型資產需求與授權紀律

| 資產項目 | 技術要求 | 授權與溯源規範 |
| :--- | :--- | :--- |
| **獨立部件網格（`AdultAnatomyMesh`）** | 獨立 GLB 部件或可選 Submesh（預設延遲載入），與 MPFB2 `hm08` 骨盆邊界環（Pelvic Boundary Loop）精準對位無接縫，支援 `toon3`／`clay` 渲染與描邊同步 | 優先採用 MakeHuman / MPFB2 官方 **CC0-1.0** 解剖代理資產，或乾淨室自製幾何；全數登錄於 [ASSETS.csv](./ASSETS.csv)，嚴禁混入 GPL/AGPL 程式碼或未授權模型 |
| **網格拓撲與頂點接合** | 與 `Body` 骨盆開口共用法線方向與 UV 過渡帶；當 `variant === 'none'` 時載入標準封閉骨盆基底網格，零破洞、零法線接縫 | 不更動既有 `Body` 的 13,380 頂點與 10 組 GPU 形態鍵索引 |
| **體積碰撞代理（Tailoring Proxy）** | 為每組解剖部件同步建置平滑包絡膠囊／橢球代理網格，專供下身服裝（短褲、長褲、泳裝、貼身褲）進行即時穿模距離計算與布料壓縮偏移 | 純數學／幾何代理資料，隨參數化比例即時更新 |

---

## 三、參數化定義（`AdultAnatomyParams`）

所有尺寸與比例參數均與一般 113 項塑形參數分開命名空間（儲存於 `adultAnatomy.params`），採用 `0～100` 相對中立刻度（`50` 為原型解剖中立基準）並保留選用實體毫米推算值供服裝立襠版型參考：

| 參數鍵名 (`key`) | 繁體中文名稱 | 適用變體 | 範圍／中立 | 說明 |
| :--- | :--- | :---: | :---: | :--- |
| `overallScale` | 整體解剖比例 | 全部 | `0–100 (50)` | 獨立於全身 `heightCm` 的局部整體尺寸比例 |
| `lengthScale` | 長度比例 | 對應解剖型態 | `0–100 (50)` | 縱向解剖長度調整（受合理生理上下限夾限） |
| `widthScale` | 寬度／周徑比例 | 全部 | `0–100 (50)` | 橫向寬度與截面周徑調整 |
| `projectionDepth` | 前突／立體度 | 全部 | `0–100 (50)` | 骨盆前側立體突出程度（直接影響前立襠餘量） |
| `verticalOffset` | 垂直位置微調 | 全部 | `0–100 (50)` | 沿骨盆中軸之自然解剖高低位置微調 |
| `pitchAngle` | 自然傾角 | 對應解剖型態 | `0–100 (50)` | 靜止中立姿勢下的自然解剖傾斜角度 |
| `pelvicContour` | 恥骨與骨盆銜接輪廓 | 全部 | `0–100 (50)` | 骨盆下緣軟組織過渡飽滿度與平滑度 |
| `symmetryBias` | 細微自然不對稱 | 全部 | `0–100 (50)` | 保留自然解剖左右微差（預設 50 為對稱） |
| `garmentCompression` | 衣物覆蓋壓縮度 | 全部 | `0–100 (65)` | 穿著下身服裝時的軟組織自然承托與壓縮係數，供服裝適配與防穿模求解使用 |

> **安全夾限原則**：所有參數採嚴格有限數值白名單與合理人體解剖範圍夾限，不允許極端破壞網格或違反非色情用途之異常數值。

---

## 四、局部材質、膚色與體毛資料架構

對齊 [APPEARANCE_SYSTEM.md](./APPEARANCE_SYSTEM.md) 設計，確保局部外觀與全身皮膚、服裝材質獨立管理：

1. **局部皮膚材質（`AdultAnatomyMaterial`）**
   - `inheritBodySkin: boolean`（預設 `true`）：自動繼承 `MaterialDomain.appearance` 的主膚色與 HSV 設定，避免色差斷層。
   - `toneHueShift`（`-15° ~ +15°`）、`toneSaturation`（`-20 ~ +20`）、`toneLightness`（`-20 ~ +15`）：提供解剖學上自然的局部色調過渡微調。
   - `roughness`（`0–100`）、`gloss`（`0–100`）：獨立控制局部賽璐璐高光與粗糙度，絕不影響 `TShirt` 或 `Shorts` 材質。
2. **局部體毛資料架構（`PelvicHairSettings`）**
   - 與未來 Phase 5 全身 14 區毛髮系統共用統一欄位結構：
     - `enabled: boolean`（預設 `false`）
     - `styleId: string`（自然分布／修剪輪廓等款式 ID，待 Phase 5 資產補齊）
     - `density: number`（`0–100`，密度）
     - `length: number`（`0–100`，長度）
     - `thickness: number`（`0–100`，粗細）
     - `coverage: number`（`0–100`，分布範圍）
     - `inheritHairColor: boolean`（預設 `true`，可獨立指定 `customColor` HEX）

---

## 五、骨盆與人體骨架連動規格

1. **核心 57 骨蒙皮連動（強制相容現行 `.jpose`）**
   - 部件主權重綁定至 `pelvis`（骨盆），並於骨盆下緣與大腿根部過渡帶平滑混合 `thigh_l` / `thigh_r` 蒙皮權重。
   - 當角色執行 `sitting`（坐姿）、`squat`（蹲姿）、`lunge`（弓箭步）、`high-knee-lift`（抬腿）與 `side-kick`（側踢）等大幅髖關節姿勢時，隨骨盆傾角與大腿內收外展自動避讓變形，防止大腿內側穿模。
   - 當 Phase 3 `pelvisWidth`、`pelvisDepth`、`hipSize`、`heightCm`、`bodyFat` 調整時，透過 `ParametricSculptEngine` 同步重算骨盆錨點座標，絕不發生懸浮或位移偏移。
2. **可選輔助軟組織骨（Optional Additive Sub-Rig）**
   - 未來可於 `pelvis` 下選擇性掛載 1–3 根輔助定位骨（命名空間 `anatomy_root`、`anatomy_01`、`anatomy_02`），專門處理姿勢重力偏移與服裝壓縮位移。
   - **相容性保證**：此輔助骨群**不列入標準 57 骨 `jg-human-rig v2.0.0` 必填清單**；舊版 53 骨與 57 骨 `.jpose` 姿勢檔套用時完全不受影響。

---

## 六、服裝適配與穿模檢查規格

對齊 [OUTFIT_SYSTEM.md](./OUTFIT_SYSTEM.md) 與 [BODY_MEASUREMENTS.md](./BODY_MEASUREMENTS.md)：

1. **服裝覆蓋自動壓縮機制（Covered-State Auto Compression）**
   - 只要 `OutfitDomain.slots.bottom`（或內搭層）為啟用狀態，系統自動依 `garmentCompression` 與服裝布料剛性係數，將獨立解剖部件切換／壓縮至平滑服裝承托代理形狀。
2. **自動化穿模幾何驗收條件（未來實作必測）**
   - **靜態與動態最小間隙**：在 `natural-stand`、`sitting`、`squat`、`lunge`、`combat-ready`、`side-kick` 下，計算 `AdultAnatomyMesh`（壓縮後）外表面至 `Shorts`／褲裝內表面之有號距離，要求 **`minCrotchClearanceMm >= 3.0 mm`**（零穿模、`0.00 mm` 穿透）。
   - **極值比例相容**：於 `overallScale=100`、`projectionDepth=100` 搭配 `thighThickness=90`、`bodyFat=90` 時，服裝襠部自動依代理包絡執行平滑外擴（Cloth-Fit Offset）或隱藏遮罩（Occlusion Mask），確保零破面。
   - **版型量測連動**：擴充下身試衣參考量測（前立襠長、後立襠長、襠底深度、腿根圍），供未來虛擬試衣與服裝打版使用。

---

## 七、獨立介面管理與操作流程

1. **與一般塑形面板徹底分離**
   - 不得將本模組參數混入右側預設的「塑形 (113)」一般分類清單、搜尋預設結果或一般「全部特徵隨機生成」範圍。
   - 獨立設置於受控模組入口（例如「設定 → 進階模組 → 成人解剖與下身版型模組」開啟後，方於專屬子頁顯示）。
2. **明確標示與防誤觸保護**
   - 開啟前顯示用途確認提示（僅限成年原型、解剖學與服裝設計用途）。
   - 一鍵「強制恢復基礎衣物覆蓋」安全切換鈕常駐於模組面板頂端。
   - 縮圖產生器（專案／姿勢／`.jmodel` 角色庫縮圖）預設套用基礎衣物覆蓋渲染。

---

## 八、`.jmodel` 與 `StudioProjectDocument` 相容性設計

本模組採**可選擴充領域（Optional Extension Domain）**設計，100% 向後相容現有 `.jmodel` v1 與 `StudioProjectDocument` v2：

```ts
export type AdultAnatomyVariant = 'none' | 'male-anatomy' | 'female-anatomy' | 'custom-proxy';

export interface AdultAnatomyDomain {
  version: 1;
  /** 嚴格限制僅成年原型可啟用 */
  adultPrototypeOnly: true;
  enabled: boolean;
  variant: AdultAnatomyVariant;
  /** 預設為 true；匯出與載入時維持基礎衣物覆蓋安全狀態 */
  defaultGarmentCovered: boolean;
  params: {
    overallScale: number;
    lengthScale: number;
    widthScale: number;
    projectionDepth: number;
    verticalOffset: number;
    pitchAngle: number;
    pelvicContour: number;
    symmetryBias: number;
    garmentCompression: number;
  };
  material: {
    inheritBodySkin: boolean;
    toneHueShift: number;
    toneSaturation: number;
    toneLightness: number;
    roughness: number;
    gloss: number;
  };
  pelvicHair: {
    enabled: boolean;
    styleId: string;
    density: number;
    length: number;
    thickness: number;
    coverage: number;
    inheritHairColor: boolean;
    customColor: string;
  };
}
```

### 相容性與不破壞保證

1. **舊檔向前相容**：既有的 `.jmodel` v1（無 `adultAnatomy` 欄位）載入時自動視為 `{ enabled: false, variant: 'none', defaultGarmentCovered: true }`，完全不報錯。
2. **新檔向後相容**：當使用者未啟用本模組時，匯出 `.jmodel` 可省略 `adultAnatomy` 欄位；若已啟用則序列化於獨立頂層選用欄位 `adultAnatomy`，且白名單驗證器嚴格檢查欄位型別與上下限。
3. **跨領域隔離保證**：
   - `.jpose` 姿勢檔絕不包含 `adultAnatomy` 資料。
   - 載入／修改 `adultAnatomy` 時，原有 `shape.params`、`shape.sculpt`（113 項）、`pose`（57 骨）與 `outfit` 資料維持位元級不變。

---

## 九、後續實作階段規劃（維持現行 Phase 3.3 進度）

| 子階段 | 實作內容 | 相依前置 |
| :--- | :--- | :--- |
| **Phase 3.1 補充實作（待授權排程）** | 盤點並匯入 CC0-1.0 獨立骨盆解剖部件資產與 `ASSETS.csv` 登記、實作 `AdultAnatomyController` 延遲載入與骨盆蒙皮綁定、實作 `.jmodel` `adultAnatomy` 欄位白名單驗證、實作獨立受控面板與預設衣物覆蓋守衛 | 需先取得／驗證乾淨 CC0-1.0 獨立部件幾何資產 |
| **Phase 5 服裝與毛髮整合** | 將 `garmentCompression` 與褲裝／內著多層服裝穿模檢測整合至虛擬試衣系統，並將 `pelvicHair` 納入 14 區毛髮統一渲染管線 | Phase 5 服裝與毛髮系統 |
