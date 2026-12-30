# J-Genesis 實際人體尺寸與截面圍度量測演算法（BODY_MEASUREMENTS.md）

> **實作檔案**：`src/measurements.ts`  
> **驗證測試**：`tests/phase3Sculpt.test.ts`、`scripts/run-phase3-verification.mjs`

---

## 1. 設計原則

J-Genesis 嚴禁將「兩點直線寬度乘以係數」冒充為胸圍、腰圍或臀圍。所有身體圍度皆直接對當前已變形之 3D `Body` 網格執行**水平截面三角形切片與封閉外輪廓積分**，並與多段骨骼連線長度共同呈現於右側即時尺寸量測面板。

---

## 2. 水平封閉截面圍度演算法（`measureHorizontalCircumferenceMm`）

1. **切片高度定位**：
   - 優先從即時 57 根骨骼世界座標推導解剖切片高度：
     - **胸圍切片 (`chestY`)**：`spine_03` 與 `upperarm_l/r` 之間的胸廓中段平面。
     - **腰圍切片 (`waistY`)**：`pelvis` 與 `spine_02` 之間的自然最細腰線平面。
     - **臀圍切片 (`hipY`)**：`pelvis` 下緣與 `thigh_l/r` 之間的骨盆最豐滿截面。
2. **手臂排斥半徑 (`maxRadiusX`)**：
   - 在 A-Pose 下，雙手垂放於骨盆外側，若不限制橫向半徑可能誤切入手臂或手掌。演算法動態依據 `upperarm_l/r` 與 `thigh_l/r` 橫向位置設定軀幹切片包絡寬度，確保僅擷取軀幹本體交點。
3. **三角形—平面相交求點**：
   - 遍歷 `Body` 網格所有索引三角形 `(a, b, c)`，取得已套用塑形與形態鍵的即時頂點位置。
   - 若三角形跨越水平面 `y = sliceY`，線性內插求出兩條跨面邊上的精確交點 `(x, z)`。
4. **48 扇區外輪廓封閉周長積分**：
   - 計算所有交點的 `(cx, cz)` 質心，將周角 `[0, 2π)` 等分為 48 個角度扇區，每扇區取最外緣（最大半徑）交點以消除內部微凹或雜訊折返。
   - 依極角順序封閉累加相鄰扇區歐氏距離 $\sum_{i=0}^{k-1} \sqrt{(x_{i+1}-x_i)^2 + (z_{i+1}-z_i)^2}$ 並換算為毫米（mm）。

### 解析幾何準確度驗證（`tests/phase3Sculpt.test.ts`）

- 測試標的：半徑 $r = 0.16\text{ m}$ 之 64 邊形 3D 圓柱網格（解析周長 $2\pi r = 1005.31\text{ mm}$）。
- 演算法實測誤差：`< 12 mm`（`< 1.2%`），且隨 `chestWidth`、`waistWidth`、`hipSize`、`muscleMass`、`bodyFat` 變化呈現嚴格單調性。

---

## 3. 長度與地標尺寸量測項目

| 量測項目 | 欄位名稱 | 計算方式 | 單位 |
| :--- | :--- | :--- | :---: |
| 實際赤腳身高 | `heightMm` | `Body` 網格即時頂點 `maxY - minY` | mm（介面顯示 cm） |
| 頭身比例 | `headBodyRatio` | 實測身高 ÷ 實測頭高（下巴至頭頂） | 頭身 |
| 肩峰寬度 | `shoulderWidthMm` | 左右肩峰地標頂點即時 3D 歐氏距離 | mm |
| 胸圍／腰圍／臀圍 | `chest/waist/hipCircumferenceMm` | 水平三角形切片 48 扇區封閉外輪廓周長 | mm |
| 手臂長度 | `armLengthMm` | `upperarm_l → lowerarm_l → hand_l` 多段線骨長總和 | mm |
| 下肢腿長 | `legLengthMm` | 實測 `thigh_l` 髖關節高度至地面赤腳距離 | mm |
| 手掌長度 | `handLengthMm` | 腕關節至中指指尖延伸量測 | mm |
| 腳掌長度 | `footLengthMm` | `Body` 網格腳底區間（`y < 0.08m`）之 `maxZ - minZ` | mm |
| 右上臂中段寬度 | `upperArmWidthMm` | 上臂中段環頂點即時包絡直徑 | mm |
| 雙眼中心距 | `eyeSpacingMm` | 左右眼球頂點質心 3D 距離 | mm |
| 鼻尖前突 | `noseProjectionMm` | 鼻尖頂點至雙耳參考點平面前突距離 | mm |

> **附註**：體重外觀與體脂外觀僅供造型設計參考，本系統不宣稱具備醫學或生理量測精度。
