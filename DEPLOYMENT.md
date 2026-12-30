# J-Genesis 部署與 GitHub Pages 自動化發布指南

本文件說明 **J-Genesis｜創世・3D 建模工作室** 的靜態建置路徑、GitHub Actions 自動化驗證與 GitHub Pages 正式發布架構。

---

## 一、正式儲存庫與網址

- **GitHub Repository**：`https://github.com/jimmy-508/J-Genesis`（Public，預設分支 `main`）
- **GitHub Pages 正式網址（HTTPS）**：`https://jimmy-508.github.io/J-Genesis/`
- **目前發布版本**：`J-Genesis v0.1.1`（Phase 1.1）

---

## 二、Vite Subpath 與資產路徑架構

1. `vite.config.ts` 明確設定 `base: '/J-Genesis/'`，確保所有打包後的 ES Module、CSS 與靜態資產皆正確掛載於 `/J-Genesis/` 子路徑。
2. 所有動態載入資產（`jg-adult-male.template.json`、`jg-adult-male.glb`、`jg-adult-demo.template.json`、`jg-adult-demo.glb`、`example.json`、`example-neutral.json`）皆透過 `src/templates.ts` 之 `resolveAssetUrl()` 以 `import.meta.env.BASE_URL` 解析：
   - 不依賴 `localhost` 或 `127.0.0.1`。
   - 不依賴 Windows 絕對路徑。
   - 檔名嚴格符合 Linux 大小寫敏感規則（全小寫 kebab-case）。
   - 於正式網址或任何重整操作下皆無 404 錯誤。
3. 建置期由 `vite.config.ts` 注入版本常數（`__APP_VERSION__`、`__APP_PHASE__`、`__BUILD_DATE__`、`__GIT_COMMIT__`），並顯示於工作室「設定 → 關於與版本資訊」，便於桌機、平板與手機交叉比對部署版本，不佔據主要 3D 工作區。

---

## 三、GitHub Actions 自動部署流程（`.github/workflows/deploy.yml`）

每次推送至 `main` 分支（或手動觸發 `workflow_dispatch`）時，自動執行以下步驟：

1. `actions/checkout@v4` 檢出程式碼與 CC0 原型資產。
2. `actions/setup-node@v4` 安裝 Node.js `22` 並啟用 npm 快取。
3. `npm ci` 依 `package-lock.json` 安裝鎖定相依。
4. `npx tsc --noEmit` 執行 TypeScript 嚴格型別檢查。
5. `npm test` 執行全數 Vitest 單元測試（22 項）。
6. `npm run inspect:glb` 與 `npm run inspect:glb:neutral` 檢查兩套原型 GLB 結構完整性。
7. `npm run build` 建置靜態產物至 `dist/` 並核對必要資產檔案存在。
8. 僅在所有測試與檢查皆通過後，透過 `actions/configure-pages@v5`、`actions/upload-pages-artifact@v3` 與 `actions/deploy-pages@v4` 部署至 GitHub Pages。

> **權限最小化**：Workflow 僅宣告 `contents: read`、`pages: write`、`id-token: write`。

---

## 四、快取與本機資料相容性

- Vite 建置輸出之 JS / CSS 檔名均帶內容雜湊（Content Hash），每次部署更新後瀏覽器會自動載入最新程式碼束，不殘留舊版腳本。
- 目前不啟用會鎖定舊版資產的激進 Service Worker；更新網站版本時**絕不清除使用者瀏覽器內既有的 IndexedDB 專案資料**（`j-genesis-studio-db`）。

---

## 五、本機開發與預覽指令

```powershell
# 安裝相依
npm.cmd install

# 本機開發伺服器（自動開啟於 /J-Genesis/ 子路徑）
npm.cmd run dev
# -> http://127.0.0.1:5173/J-Genesis/

# 正式建置與本機預覽
npm.cmd run build
npm.cmd run preview
# -> http://127.0.0.1:4173/J-Genesis/
```
