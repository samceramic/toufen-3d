# 頭份 3D 地圖

用瀏覽器開的互動 3D 場景（three.js 0.170，不需要安裝或打包）。

- `index.html`：頭份地圖，含竹南火車站、崎頂車站與子母隧道、龍鳳漁港、永和山水庫、永貞宮、苗栗縣都會區原住民族綜合服務中心與魚筌造型公園
- `xmas/`：新北歡樂耶誕城 2026
- `flower/`：彰化花海 2026

地圖的「風景 → 活動模型連結」可以走到街頭的小型模型，靠近時會出現開啟完整模型的連結。

## 用 GitHub Pages 開啟

Settings → Pages → Branch 選 `main`、資料夾選 `/ (root)` → Save，等一兩分鐘就會出現網址。

直接點兩下 `index.html` 開不起來，要經過網站（GitHub Pages 或本機伺服器，例如 `python3 -m http.server`）。

網址會是 https://samceramic.github.io/toufen-3d/

## 說明

位置依 Google 地圖與衛星圖對照，造型參考拍攝照片；沒拍到的部分是推估，不是測量圖。

右上角的線上人數透過免費的公開訊息服務（EMQX、HiveMQ 的公開 MQTT 伺服器）計算，只送出隨機代碼，不含個人資料。服務連不上時會自動隱藏。
