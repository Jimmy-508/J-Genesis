# ARC-07 交換規格範例

依 `JGENESIS_MODEL_SPEC.md` 產出的完整範例包，數據來自 ARC-07.glb 的實際解析
（57 骨、123,900 三角面、62,624 頂點、19 個部位區域），產生方式：

```
node scripts/generate-model-spec-example.mjs [ARC-07.glb 路徑]
```

- `character.json`：含模型 SHA-256 與逐 primitive 頂點綁定。
- `skeleton.json`：57 骨 Rest 局部／世界位置。
- `regions.json`：skin weight 主導影響統計（bind space）。
- `morphs.json` / `outfit.json`：ARC-07 無 morph targets、無獨立服裝件，
  依規格以空陣列＋note 交付，不省略。
- `preview.png`：本範例未附——預覽圖由渲染端產生，不屬靜態分析輸出。
- 模型本體 `ARC-07.glb` 為本機測試資產，不隨範例入庫。
