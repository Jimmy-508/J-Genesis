# J-Genesis 皮膚、毛髮與多圖層身體彩繪系統規格（APPEARANCE_SYSTEM.md｜Phase 5）

- **適用階段**：Phase 5 外觀與材質系統規劃（本階段僅建立資料規格、渲染管線與擴充方案，不提前建立假控制項）
- **核心原則**：所有外觀層（`Skin`、`Hair`、`BodyPaint`、`SpecialFX`）皆獨立於骨架姿勢與人物幾何形態，且須隨人體形態鍵變形與 57 骨蒙皮即時連動，**禁止使用螢幕空間貼圖取代真實 UV 貼合**。

---

## 一、皮膚材質系統（`SkinDomain`）

支援半寫實賽璐璐（3-Band Toon + Rim Light）與標準 PBR 檢視雙管線共用基礎參數：

| 分類 | 參數項目 | 技術實作方向 |
| --- | --- | --- |
| 基礎膚色 | 膚色預設（8 組自然基調）、色相（H）、彩度（S）、明度（V） | Fragment Shader HSV 偏移＋陰影帶色溫聯動 |
| 表面光學 | 粗糙度、光澤度、反射程度、皮下散射（SSS 近似紅暖過渡帶） | Toon 陰影邊緣暖色滲透（Terminator SSS Tint） |
| 肌膚微細節 | 毛孔明顯程度、皮膚微紋理細節、汗水與濕潤程度（高光銳利化） | 雙重 Tile Detail Normal + Specular Roughness 遮罩 |
| 年齡與特徵 | 成年年齡外觀、額頭皺紋、眼角皺紋、法令紋 | 區域皺紋法線遮罩（未來可與 Phase 4 表情張力連動） |
| 斑點與印記 | 雀斑密度、痣、胎記、傷疤（深度法線＋色差） | UV 空間動態合成畫布（Offscreen Canvas Texture Atlas） |

---

## 二、14 區域毛髮系統（`HairDomain`）

| 區域 | 建議幾何形式 | 可調屬性 |
| --- | --- | --- |
| 頭髮（含髮際線、鬢角） | 獨立可替換多層髮束網格（延續 Phase 0.1 `Hair` 插槽） | 款式、長度、粗細、蓬鬆度、髮流、主副色、挑染、白髮比例 |
| 眉毛、睫毛 | 獨立貼合網格／Alpha 卡片（綁定臉部蒙皮與形態鍵） | 款式、濃度、角度、弧度、顏色、白髮比例 |
| 上唇鬍、下巴鬍、落腮鬍 | 獨立臉部毛髮卡片／立體鬍型插槽 | 款式、長度、密度、捲曲度、顏色、白髮比例 |
| 胸毛、腹毛、背毛、腋毛、手臂毛、腿毛 | UV 密度遮罩＋輕量毛流法線層（兼顧行動裝置效能） | 分布樣式、密度、粗細、顏色、白髮比例 |

---

## 三、多圖層身體與臉部彩繪系統（`BodyPaintDomain`）

參考多圖層角色彩繪工作流，透過本機 **Offscreen 2D Canvas 合成至角色 Body UV Atlas（1024×1024 / 2048×2048）**，因此所有紋路 100% 跟隨身體形態鍵與 57 骨蒙皮變形！

- **支援圖層類型**：身體彩繪、臉部彩繪、刺青、傷疤、機械紋路、發光能量紋路、使用者匯入之本機透明 PNG 圖案（僅存於本機 IndexedDB，絕不上傳雲端）。
- **每圖層獨立屬性結構**：

```ts
export interface PaintLayerSpec {
  layerId: string;
  name: string;
  visible: boolean;
  order: number;
  kind: 'bodyPaint' | 'facePaint' | 'tattoo' | 'scar' | 'mechPattern' | 'emissive' | 'customPng';
  targetRegion: 'head' | 'chest' | 'back' | 'abdomen' | 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg' | 'fullBody';
  uvOffsetX: number;       // 水平位置 (-1..1)
  uvOffsetY: number;       // 垂直位置 (-1..1)
  rotationDeg: number;     // 旋轉角度 (-180..180)
  scale: number;           // 整體縮放
  scaleX: number;          // 寬度比例
  scaleY: number;          // 高度比例
  flipX: boolean;          // 水平翻轉
  flipY: boolean;          // 垂直翻轉
  opacity: number;         // 透明度 (0..1)
  hsv: [number, number, number];
  glossiness: number;      // 光澤 (0..1)
  metalness: number;       // 金屬度 (0..1)
  emissiveStrength: number;// 自發光強度 (0..3)
  assetRef?: string;       // 本機 PNG IndexedDB Blob ID
}
```

---

## 四、特殊科幻與風格化外觀預留架構

為支援格鬥／科幻／特攝原創角色創作，保留獨立插槽：
1. **機械義肢插槽**：以骨骼斷面遮罩隱藏原肢體網格（如左前臂或右小腿），掛載綁定於相同骨骼之機械零件 GLB。
2. **科幻裝甲與發光能量紋路**：透過獨立 Emissive Texture Channel 搭配可選輕量 Bloom 輸出。
3. **金屬皮膚與發光眼睛**：於 `SkinDomain` 與 `Eyes` 材質保留 `metalness` 與 `irisEmissive` Uniform，預設關閉以維持寫實膚質。
4. **獨立角色特效節點**：預留掛載於手掌／腳掌／胸口骨骼之粒子或光環節點，歸屬於 `Accessories/FX`，絕不汙染基礎角色原型。
