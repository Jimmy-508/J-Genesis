# J-Genesis Phase 0.1 原型驗證報告

日期、環境、版本、啟動與重測指令：
- **日期**：2026-12-30（Phase 0.1 成年男性原型修訂與視覺品質改善）
- **作業系統**：Windows 11（Microsoft Windows NT 10.0.26300.0）
- **瀏覽器**：Google Chrome `159.0.8154.113`
- **GPU／WebGL**：Intel(R) UHD Graphics 630（驅動 `30.0.100.9805`，WebGL2：`ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)`）
- **Node.js / npm / Git**：Node `v24.21.0` / npm `12.0.2` / Git `2.55.0.windows.3`
- **預設新原型**：`jg-adult-male v0.1.0`（成年男性、赤足身高 **`1.7400 m`** 不含頭髮、頭身比 **`7.64`**，單位公尺，右手座標 `+Y` 上 / `+Z` 前 / `+X` 左）
- **保留舊原型**：`jg-adult-demo v0.2.0`（Phase 0 中性原型，身高 `1.6659 m`，支援頂部模板切換與舊專案自動對應載入）
- **啟動與重測指令**：`npm.cmd run build:male`、`npm.cmd run inspect:glb`、`npm.cmd run build`、`npm.cmd test`、`npm.cmd run test:e2e`、`npm.cmd run preview`

## 核心量化規格對照（新男性原型 vs 舊中性原型）

| 指標 | 舊中性原型（Phase 0：`jg-adult-demo v0.2.0`） | 新成年男性原型（Phase 0.1：`jg-adult-male v0.1.0`） |
|---|---|---|
| GLB 檔案大小 | `3.56 MB`（3,736,476 bytes） | **`3.96 MB`**（4,155,092 bytes） |
| 總頂點數 / 三角面數 | `17,598 v` / `34,412 t` | **`19,579 v` / `38,055 t`**（含 66 束立體分層短髮 `2,531 v / 4,562 t`） |
| 骨骼數量 | `53` 根（含五指三節骨） | **`53` 根**（完全相容，關節已對位 1.74 m 男性骨骼） |
| 形態鍵數量 | `10` 組 | **`10` 組**（4 組雙向控制完全保留） |
| 實際赤足身高（不含頭髮） | `1.6659 m`（7.13 頭身） | **`1.7400 m`**（`7.64` 頭身，採官方身高目標鍵校準） |
| 載入時間（斷外網重載） | `283 ms` | **`192 ms`** |
| 30 秒壓測平均 FPS / p95 幀時間 | `46.8 FPS` / `33.4 ms` | **`60.0 FPS` / `16.9 ms`**（最大單幀 `19.7 ms`，>50 ms 幀數 `0`） |
| 外部網路請求次數 / 主控台錯誤 | `0` / `0` | **`0` / `0`** |

## 驗收項目總表（TESTING.md A～H + M1～M4）

| 項目 | 結果 | 實測值、證據路徑與說明 |
|---|---|---|
| A 授權 | **通過** | 全部原始核心資產（含新增 32 組 MPFB2 官方男性宏觀／肌肉／五官 targets）與衍生 GLB／清單皆已登錄於 [ASSETS.csv](../ASSETS.csv)，全數屬官方 CC0-1.0 授權，未混入任何 GPL/AGPL 程式碼。 |
| B 全身載入與 16 視角 | **通過** | 本機 `127.0.0.1` 斷外網重載 `192 ms`、`externalRequestsCount = 0`、`consoleErrorsCount = 0`；結構盤點 [inspect-glb-male.json](./inspect-glb-male.json) 與執行期綁定檢查通過（7 件網格 / 53 骨 / 10 鍵）。完成 8 向全身、俯視、仰視、臉部、頭髮、上半身、手掌與雙足 16 張實拍（見下方清冊 01～16）。 |
| C 四組局部變形 | **通過** | 全部採模型座標（mm）即時計算，0 / 25 / 50 / 75 / 100 嚴格遞增且前後圖清晰可辨：<br>• 肩寬（`shoulderWidth`）：`507.93 → 521.43 → 534.93 → 559.83 → 584.73 mm`（[C_shoulder_0.png](./C_shoulder_0.png) / [C_shoulder_50.png](./C_shoulder_50.png) / [C_shoulder_100.png](./C_shoulder_100.png)）<br>• 上臂粗細（`upperArm`）：`62.92 → 76.27 → 89.91 → 103.73 → 117.65 mm`（[C_upperArm_0.png](./C_upperArm_0.png) / [C_upperArm_100.png](./C_upperArm_100.png)）<br>• 眼距（`eyeSpacing`）：`52.04 → 58.84 → 68.04 mm`（[C_eyeSpacing_0.png](./C_eyeSpacing_0.png) / [C_eyeSpacing_100.png](./C_eyeSpacing_100.png)）<br>• 鼻尖前突（`noseProjection`）：`106.56 → 118.26 → 126.86 mm`，改鼻尖時肩寬維持 `534.93 mm` 完全不變（[C_nose_0.png](./C_nose_0.png) / [C_nose_100.png](./C_nose_100.png)）。 |
| D 骨架連動與極值穿模矩陣 | **通過** | 通過 Phase 0 標準測試 D（`shoulderWidth=80, upperArm=80, rightElbow=90°, rightIndexPip=60°`，[D_pose_front.png](./D_pose_front.png) / [D_pose_right_hand.png](./D_pose_right_hand.png)），並額外完成 16 組肘／指角度矩陣及肩寬 100 俯視極值檢查（見 M3 詳情）：[17_shoulder_max_topdown.png](./17_shoulder_max_topdown.png)、[17b_sh100_ua32_elbow56_topdown.png](./17b_sh100_ua32_elbow56_topdown.png)、[17c_sh100_ua100_elbow86_topdown.png](./17c_sh100_ua100_elbow86_topdown.png)、[18_upperarm_max_elbow_bend.png](./18_upperarm_max_elbow_bend.png)。 |
| E 往返編輯與舊版相容 | **通過** | 載入男性 [example.json](../example.json) → 另存 [E_exported_project.json](./E_exported_project.json) → 關頁重開讀回 → 單項復原肩寬其餘五項維持 → 再編輯有效（[E_reloaded_after_shoulder_reset.png](./E_reloaded_after_shoulder_reset.png)）。另實測匯入舊版中性專案 `example-neutral.json`（`jg-adult-demo v0.2.0`），系統自動切換至相容中性模板並正確套用參數。 |
| F 異常讀檔防護 | **通過** | 錯版本（`9.9.9`）、未知模板（`jg-fake`）、超界值（`180`）與損壞 JSON 全數攔截、明確指出錯誤欄位並保留原作品（[F_invalid_json_warning.png](./F_invalid_json_warning.png)）。 |
| G 賽璐璐／素模與描邊切換 | **通過** | 三階賽璐璐＋可調描邊＋Rim Light、關閉描邊、素模三狀態切換時四項模型座標實測 100% 一致（`534.93 / 89.91 / 58.84 / 118.26 mm`），幾何與姿勢零變動：[19_clay_vs_toon3.png](./19_clay_vs_toon3.png)。 |
| H 效能（Intel UHD 630） | **通過** | `1280×800` 解析度下連續 30.01 秒同時 360° 旋轉與 6 項參數掃描：累計 `1,801` 幀、平均 **`60.0 FPS`**、`p95 = 16.9 ms`、最大單幀 `19.7 ms`、>50 ms 幀數 `0`、載入 `192 ms`、零錯誤。詳見 [e2e-results.json](./e2e-results.json)。 |
| M1～M3 男性原型、短髮與肩部穿模修正 | **通過** | • **肩部破洞根因與修正**：原 Phase 0 T-shirt 因頂部水平裁切（`y <= 5.72`）與分段不連續 SDF 切穿左右肩頂，在 `[±0.150, 1.388, 0.011]` 產生兩處 14 頂點菱形破洞（共 6 條開放邊界）。Phase 0.1 改採全連續圓領與袖口 SDF 並於建置腳本及 Vitest 單元測試強制斷言 `TShirt === 4` 條外邊界、`Shorts === 3` 條外邊界，肩寬 100 搭配上臂 32/100 與右肘 56°/86° 俯視均完全密合無穿模。<br>• **立體黑色短髮**：以頭顱精確射線投影建立 66 束分層立體深黑髮束（含髮旋覆蓋、額頭分層劉海、鬢角與後腦層次），零泳帽感且零穿模。 |

## 20 張實拍驗收截圖清冊（均為實際 Chrome WebGL2 渲染）

| 編號 | 視角／主題 | 檔案路徑 |
|---|---|---|
| 01 | 正面全身 | [01_front_full.png](./01_front_full.png) |
| 02 | 左前 45 度全身 | [02_front_left_45.png](./02_front_left_45.png) |
| 03 | 左側全身 | [03_left_side.png](./03_left_side.png) |
| 04 | 左後 45 度全身 | [04_back_left_45.png](./04_back_left_45.png) |
| 05 | 背面全身 | [05_back_full.png](./05_back_full.png) |
| 06 | 右後 45 度全身 | [06_back_right_45.png](./06_back_right_45.png) |
| 07 | 右側全身 | [07_right_side.png](./07_right_side.png) |
| 08 | 右前 45 度全身 | [08_front_right_45.png](./08_front_right_45.png) |
| 09 | 俯視圖 | [09_top_down.png](./09_top_down.png) |
| 10 | 仰視圖 | [10_bottom_up.png](./10_bottom_up.png) |
| 11 | 臉部正面特寫 | [11_face_front.png](./11_face_front.png) |
| 12 | 臉部側面特寫 | [12_face_side.png](./12_face_side.png) |
| 13 | 頭髮特寫 | [13_hair_closeup.png](./13_hair_closeup.png) |
| 14 | 上半身肌肉輪廓 | [14_upper_body_muscle.png](./14_upper_body_muscle.png) |
| 15 | 手掌及手指特寫 | [15_hand_fingers.png](./15_hand_fingers.png) |
| 16 | 腳掌及腳趾特寫 | [16_feet_toes.png](./16_feet_toes.png) |
| 17 | 肩寬最大值俯視圖（另附組合 `17b`／`17c`） | [17_shoulder_max_topdown.png](./17_shoulder_max_topdown.png)、[17b_sh100_ua32_elbow56_topdown.png](./17b_sh100_ua32_elbow56_topdown.png)、[17c_sh100_ua100_elbow86_topdown.png](./17c_sh100_ua100_elbow86_topdown.png) |
| 18 | 上臂最大值及手肘彎曲圖 | [18_upperarm_max_elbow_bend.png](./18_upperarm_max_elbow_bend.png) |
| 19 | 素模與賽璐璐對照圖 | [19_clay_vs_toon3.png](./19_clay_vs_toon3.png) |
| 20 | 舊中性原型與新男性原型對照圖 | [20_neutral_vs_male.png](./20_neutral_vs_male.png) |

## 已知問題與後續改善建議

1. **肌肉法線細節貼圖**：目前肌肉線條主要靠真實幾何起伏與三階賽璐璐硬邊陰影呈現；未來在 Phase 2 / 4 可搭配輕量解剖法線／AO 貼圖，在不增加幾何面數前提下進一步強化鎖骨、腹外斜肌與前臂肌群刻畫。
2. **髮型與服裝擴充**：`Hair` 已預留獨立可替換 `hairSlot` 介面，Phase 3／7 可直接接入多款髮型 GLB、髮長縮放與髮色色盤，並將運動短袖短褲升級為可替換服裝槽位。
3. **跨模板參數遷移**：目前舊版 `jg-adult-demo v0.2.0` 專案採「自動切換回對應舊模板」策略，確保絕不套用錯誤參數；未來 Phase 2 可於正式版加入明確的「跨模板轉換確認對話框」。

是否建議進入 Phase 1 及理由：
- **技術與效能面已完全達標（A～H 與 M1～M4 全數通過、UHD 630 達 60.0 FPS）**；依本階段指示暫停於 Phase 0.1，待 Jimmy 親自於瀏覽器操作並完成視覺審查確認後再啟動 Phase 1。
