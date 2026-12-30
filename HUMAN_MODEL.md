# 原型、骨架與授權

[官方角色生成器問答](https://static.makehumancommunity.org/mpfb/faq/build_other_chargen.html) 明列核心底模、targets 與系統資產可用於自製角色生成器。依[授權頁](https://static.makehumancommunity.org/about/license.html)，核心資產為 CC0，MPFB 程式為 GPL，MakeHuman 程式為 AGPL。優先把工具用於離線資產製作。另行核對下載版本、附帶聲明與第三方檔案，避免把外掛程式碼當作 CC0 散布。

[形態鍵說明](https://static.makehumancommunity.org/mpfb/docs/assets/concept_targets.html) 提醒開發者一個控制可能對應多個鍵。保留鍵名、權重曲線、受影響網格和依賴條件。輸出後用同一組數值比對 Blender 與網頁畫面。

| 區域 | 檢查重點 |
|---|---|
| 頭部 | 眼球與眼眶一起移動，鼻尖前突不帶動嘴唇 |
| 肩臂 | 改肩寬後肩關節仍在肩部，屈肘不扯動胸腔 |
| 手腳 | 五指、腳趾可辨，右食指單獨彎曲，左右骨名可查 |
| 服裝 | 極值下檢查肩縫、袖口穿模，必要時提供衣物對應鍵 |
| 骨架 | 保留骨名對照、局部軸、綁定姿勢與角度限制 |

未來若更換底模拓撲，需重建形態鍵對應並提升原型版本。VRM 可作交換候選，格式本身不保證模型可自由散布。
