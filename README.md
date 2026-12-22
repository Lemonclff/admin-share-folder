# 📁 Admin Share Folder

獨立的輕量級專案，**僅保留登入驗證（Login）與共享資料夾（Admin Share Folder）** 兩大功能，移除所有其他量化、AI、理財、營養、語音轉文字模組及 Python 後端依賴，純 Next.js 14 + PostgreSQL 即可獨立運行。

---

## ✨ 功能特色

### 1. 登入驗證（`/login`、`/api/auth/*`）
- **安全密碼驗證**：使用 PostgreSQL `users` 資料表 + `bcryptjs` 雜湊比對，內建 timing-equalizer 虛擬雜湊防止帳號列舉時序攻擊。
- **無狀態工作階段**：HMAC-SHA256 簽章 Token 存入 `httpOnly`、`SameSite=Lax` Cookie（`auth_token`，有效 7 天），每次請求以 `crypto.timingSafeEqual` 驗章。
- **暴力破解防禦**：記憶體層頻率限制，同一帳號 15 分鐘內失敗 5 次，或同一 IP 失敗 20 次即自動鎖定 15 分鐘（回傳 `429`）。
- **全域路由守衛**：`middleware.ts` 攔截所有頁面與 API，未登入自動導向 `/login`，登入後直接跳轉 `/share`。

### 2. 共享資料夾（`/share`、`/api/share/*`）
- **Super Admin 專屬權限**：僅白名單內的 Super Admin（預設 `admin`，可透過 `SHARE_SUPER_ADMINS` 自訂）可存取任何檔案 API。
- **嚴格路徑安全防護**：每個請求路徑均經過 `path.resolve` + `fs.realpath` 邊界驗證，封鎖 `..` 目錄遍歷、指向根目錄外的 symlink/junction、隱藏檔（`.` 開頭）、NTFS ADS（`:`）及 Windows 保留檔名（`CON`、`NUL` 等）；非媒體檔強制附帶 `X-Content-Type-Options: nosniff` 與 `Content-Security-Policy: sandbox`。
- **手機優先檔案管理**：支援網格／清單檢視切換、檔名即時搜尋、類型篩選（全部／圖片／影片／其他）、排序（最新／名稱／大小）、新建資料夾、重新命名、單筆與多選批次刪除。
- **串流大檔上傳（突破 Cloudflare 100 MB 限制）**：支援桌面拖放、檔案選取及手機直接開啟相機拍照／錄影，最多 2 個檔案並行串流寫入磁碟；超過 **45 MB** 的檔案自動切換為 **45 MB 分片上傳**（完成後原子改名、同名自動補 `(1)` 不覆蓋，取消時自動清理暫存分片），附即時 XHR 進度條。
- **輕量縮圖快取（`/api/share/thumb`）**：圖片網格自動壓縮快取為 `420px` JPEG（Pillow 可選），影片網格移除 `<video preload>` 避免同時搶佔上行頻寬（若本機安裝 `ffmpeg` 亦自動產生影片封面縮圖）。
- **燈箱預覽與播放器優化**：圖片支援雙擊／按鈕 `200%` 縮放；手機返回鍵同步 URL `?dir=...` 回上一層資料夾；影片支援 `HEAD` 與 **8 MB 分段 `206 Partial Content` HTTP Range 串流**、斷點續播、倍速切換（`1×/1.25×/1.5×/2×`）、`±10s` 快轉倒轉、緩衝 Loading 提示，並提供 **6 小時有效單檔 HMAC 簽章連結（`?st=...`）** 可一鍵喚起 VLC／Infuse／nPlayer 播放（無需暴露登入 Cookie）。
- **手機操作防誤觸**：影片播放與圖片放大時停用左右滑動切頁（避免拖曳進度條誤切影片）；375px 窄螢幕將改名／刪除收合進 `⋯` 選單並保留底部安全留白。

---

## 📋 系統需求

| 項目 | 最低版本 | 說明 |
|---|---|---|
| **Node.js** | `18.17+`（建議 `20 LTS`） | 執行 Next.js 14 伺服器 |
| **npm** | `9+` | 安裝套件與執行指令 |
| **PostgreSQL** | `14+` | 僅需 `users` 資料表，可沿用原有資料庫或新建 |

---

## 🚀 詳細安裝與設定步驟

### 步驟 1：取得程式碼並安裝依賴

解壓縮專案（或 clone 你的新 repo）後，進入資料夾安裝 Node.js 套件：

```bash
cd admin-share-folder
npm install
```

### 步驟 2：準備共享資料夾目錄

系統預設會讀取 `SHARE_ROOT` 指定的本機目錄（若目錄不存在，首次存取時會自動建立）：
- **Windows 原生環境**：預設為 `C:\ShareDashboard`
- **WSL2 / Linux 環境**：預設為 `/mnt/c/ShareDashboard`（對應 Windows 的 `C:\ShareDashboard`）

若使用 WSL2 且要對應 Windows 的 `C:\ShareDashboard`，可先確認目錄存在：

```bash
mkdir -p /mnt/c/ShareDashboard
```

### 步驟 3：建立並設定 `.env.local`

複製環境變數範本檔：

```bash
cp .env.local.example .env.local
```

編輯 `.env.local`，填入你的實際設定：

```env
ACCESS_PASSWORD=請改成一段夠長的隨機字串
DATABASE_URL=postgresql://admin:你的資料庫密碼@localhost:5432/ai_dashboard_db
SHARE_ROOT=/mnt/c/ShareDashboard
SHARE_MAX_UPLOAD_MB=8192
# SHARE_SUPER_ADMINS=admin
NODE_ENV=development
```

#### 環境變數完整說明

| 變數名稱 | 必填 | 預設值 | 說明 |
|---|:---:|---|---|
| `ACCESS_PASSWORD` | ✅ | — | HMAC-SHA256 登入 Cookie 與 VLC 串流連結簽章密鑰，建議用隨機 32 字元以上字串 |
| `DATABASE_URL` | ✅ | — | PostgreSQL 連線字串，格式：`postgresql://<user>:<password>@<host>:<port>/<dbname>` |
| `SHARE_ROOT` | — | Windows：`C:\ShareDashboard`<br>WSL/Linux：`/mnt/c/ShareDashboard` | 共享資料夾根目錄的絕對路徑 |
| `SHARE_MAX_UPLOAD_MB` | — | `8192`（8 GB） | 單一檔案上傳大小上限（單位：MB） |
| `SHARE_SUPER_ADMINS` | — | `admin` | 允許存取 `/share` 的 Super Admin 帳號名單（逗號分隔，不分大小寫） |
| `NODE_ENV` | — | `development` | 正式環境設為 `production`（會自動為 Cookie 加上 `Secure` 旗標，需搭配 HTTPS） |

> ⚠️ **注意**：如果你在正式環境（`npm run start` / `NODE_ENV=production`）下只用本機 `http://localhost:3000` 測試，現代瀏覽器對 `localhost` 允許 `Secure` Cookie，但若透過區網 IP 存取，請搭配 HTTPS（如 Cloudflare Tunnel 或反向代理）以確保 Cookie 正常寫入。

### 步驟 4：初始化 PostgreSQL 資料庫與建立管理員帳號

#### 情況 A：直接共用原有資料庫
只要 `.env.local` 中的 `DATABASE_URL` 指向原本的資料庫，原本的 `users` 資料表與帳號即可直接登入，**無需重新建表**。

#### 情況 B：建立全新獨立資料庫
1. 建立資料庫與使用者（以 Linux / WSL 為例）：
   ```bash
   sudo -u postgres psql <<SQL
   CREATE USER admin WITH PASSWORD 'YOUR_PASSWORD';
   CREATE DATABASE share_folder_db OWNER admin;
   GRANT ALL PRIVILEGES ON DATABASE share_folder_db TO admin;
   SQL
   sudo -u postgres psql -d share_folder_db -c "GRANT ALL ON SCHEMA public TO admin;"
   ```
2. 匯入最小化資料表結構（只有 `users` 表）：
   ```bash
   psql "postgresql://admin:YOUR_PASSWORD@localhost:5432/share_folder_db" -f db/schema.sql
   ```
3. 使用內建工具建立（或重設）Super Admin 帳號密碼：
   ```bash
   DATABASE_URL="postgresql://admin:YOUR_PASSWORD@localhost:5432/share_folder_db" \
     npm run create-admin -- admin 你的密碼
   ```
   > 帳號名稱必須在 `SHARE_SUPER_ADMINS`（預設 `admin`）名單內，登入後才能存取共享資料夾。

### 步驟 5：啟動服務

```bash
# 開發模式（支援熱重載）
npm run dev

# 正式環境（建議日常使用，效能與串流表現最佳）
npm run build
npm run start
```

- 預設啟動於 `http://localhost:3000`。
- 若本機已有其他 Next.js 服務佔用 `3000` port，可指定其他 port，例如：
  ```bash
  npx next start -p 3001
  ```

---

## 📖 使用指南

### 1. 登入與登出
- 開啟 `http://localhost:3000`（或你的網域），系統會自動導向 `/login`。
- 輸入 Super Admin 帳號密碼登入，成功後會直接進入 `/share` 共享資料夾。
- 右上角提供 **亮黃／炭黑主題切換**（自動儲存於瀏覽器）與 **登出** 按鈕。

### 2. 瀏覽、搜尋與管理檔案
- **目錄導覽**：點擊資料夾即可進入；上方麵包屑（Breadcrumb）可一鍵跳回任意上層，或按左側「向上箭頭」返回上一層。
- **檢視與排序**：可切換 **網格（縮圖）** 或 **清單** 檢視，並使用搜尋欄與「全部／圖片／影片／其他」及「最新／名稱／大小」快速過濾。
- **新建資料夾**：桌面點擊右上角「新資料夾」，手機點擊右下角浮動資料夾按鈕。
- **改名與刪除**：清單模式可直接按每列右側的編輯／刪除圖示；網格模式可先點右上角勾選圖示進入 **多選模式** 進行批次刪除，或在媒體燈箱底部操作。

### 3. 上傳檔案
- **桌面電腦**：直接將檔案拖曳到瀏覽器視窗放開，或點擊右上角「上傳」按鈕（支援一次多選）。
- **手機瀏覽器**：點擊右下角「上傳」選擇相簿／檔案，或點相機圖示直接拍照／錄影上傳。
- 上傳期間右下角會顯示即時進度佇列，可隨時點擊 `✕` 取消單一上傳任務。

### 4. 預覽媒體與使用 VLC 播放大影片 / HEVC 影片
- 點擊圖片、影片或音訊會開啟全螢幕燈箱，支援左右箭頭、鍵盤 `←` / `→` / `Esc` 與手機左右滑動切換。
- 若遇到瀏覽器無法直接解碼的影片（例如 iPhone 錄製的 **H.265 / HEVC** 或 **MKV** 檔案），燈箱會顯示提示並提供：
  - **用 VLC 播放**：在手機上直接呼叫 VLC App 串流播放。
  - **複製 VLC 連結（6h 有效）**：產生帶有時效簽章（`?st=...`）的單檔串流網址，貼到 VLC／Infuse／nPlayer 即可播放，不需在播放器內登入，且 6 小時後自動失效。
  - **下載**：直接下載原始檔案。

### 5. 手機加入主畫面（PWA）
- **iOS Safari**：開啟頁面 → 點「分享」→「加入主畫面」，即可像獨立 App 全螢幕開啟。
- **Android Chrome**：點擊右上角選單 →「安裝應用程式」或「加到主畫面」。

### 6. 透過 Cloudflare Tunnel 遠端存取（選用）
若要在外網以 HTTPS 存取（例如 `https://share.yourdomain.com`），可在 `~/.cloudflared/config.yml` 新增一組 ingress 規則指向本服務的 port：

```yaml
ingress:
  - hostname: share.yourdomain.com
    service: http://localhost:3001
  - service: http_status:404
```

### 7. 免費替代方案：透過 Tailscale 遠端存取（免網域、免開 Port）
如果沒有 Cloudflare Tunnel 或自有網域，推薦使用 **Tailscale**（免費版支援最多 100 台裝置、不限流量、無須設定路由器 Port Forwarding）：

1. 在本機與手機／筆電安裝 [Tailscale](https://tailscale.com/download) 並登入同一個帳號。
2. 在本機執行以下指令，將 `localhost:3000` 透過 Tailscale Serve 自動轉成有效的 HTTPS 網址（解決 `NODE_ENV=production` 的 `Secure` Cookie 問題）：
   ```bash
   tailscale serve --bg 3000
   ```
3. 執行後會顯示你的專屬 HTTPS 網址（例如 `https://<你的裝置名稱>.<tailnet>.ts.net`），只要連上 Tailscale 即可在手機或外網安全存取與串流大檔。
4. 若要查看或關閉轉發：
   ```bash
   tailscale serve status
   tailscale serve --https=443 off
   ```

---

## 🔌 API 端點一覽

| 方法 | 路徑 | 權限 | 功能說明 |
|---|---|---|---|
| `POST` | `/api/auth/login` | 公開 | 驗證帳密、簽發 `auth_token` Cookie |
| `POST` | `/api/auth/logout` | 公開 | 清除 `auth_token` Cookie |
| `GET` | `/api/auth/me` | 已登入 | 取得目前登入使用者資訊與管理員狀態 |
| `GET` | `/api/share?path=...` | Super Admin | 列出指定目錄內的檔案、資料夾與統計 |
| `POST` | `/api/share` | Super Admin | 執行 `mkdir`、`rename`、`delete` 操作 |
| `HEAD` / `GET` | `/api/share/file?path=...[&download=1][&st=...]` | Super Admin 或有效 `st` 簽章 | 串流預覽（支援 4 MB 分段 Range）或下載檔案 |
| `GET` | `/api/share/sign?path=...` | Super Admin | 簽發 6 小時有效的單檔串流 Token (`st`) |
| `PUT` | `/api/share/upload?path=...&name=...` | Super Admin | 串流上傳原始檔案位元組並原子寫入磁碟 |

---

## 📁 專案結構

```text
admin-share-folder/
├── app/
│   ├── api/
│   │   ├── auth/          # login, logout, me
│   │   └── share/         # 目錄/CRUD (route.ts), 串流下載 (file), 簽章 (sign), 上傳 (upload)
│   ├── login/             # 登入頁面
│   ├── share/             # 共享資料夾主頁
│   ├── globals.css        # Lumina Neo-Brutalist 雙主題樣式
│   ├── layout.tsx         # 根版面配置
│   └── page.tsx           # 根路徑自動導向 /share
├── components/
│   ├── layout/            # LayoutShell, Navbar
│   ├── ui/                # badge, button, input, modal, toast, layout-components, effects
│   └── ThemeProvider.tsx  # 亮黃 / 炭黑主題切換
├── db/
│   └── schema.sql         # 最小化 users 資料表 DDL
├── lib/
│   ├── auth.ts            # HMAC-SHA256 Token 簽發與驗證
│   ├── db.ts              # PostgreSQL 連線池
│   ├── permissions.ts     # Super Admin 白名單檢查
│   ├── rate-limit.ts      # 登入暴力破解鎖定
│   ├── share.ts           # 路徑安全、MIME、串流簽章核心邏輯
│   └── utils.ts           # Tailwind class 合併與工具函式
├── public/                # PWA manifest 與圖示
├── scripts/
│   └── create-admin.mjs   # 建立／重設 Admin 帳號密碼工具
├── middleware.ts          # 路由認證守衛
└── .env.local.example     # 環境變數範本
```

---

## 🛠️ 常見問題排解（Troubleshooting）

- **登入成功但顯示「Admin only / 此頁面只限管理員存取」**：
  確認你登入的帳號名稱是否在 `.env.local` 的 `SHARE_SUPER_ADMINS` 名單內（未設定時預設只有 `admin`），修改 `.env.local` 後需重啟 Next.js 伺服器。
- **登入一直顯示「伺服器錯誤 (500)」**：
  檢查 PostgreSQL 服務是否已啟動、`.env.local` 的 `DATABASE_URL` 是否正確，以及 `users` 資料表是否已建立。
- **輸入錯密碼太多次被鎖定（429）**：
  等待 15 分鐘自動解鎖，或直接重啟 Next.js 伺服器即可清除記憶體中的鎖定計數。
- **在 WSL2 讀不到 Windows 檔案或顯示權限錯誤**：
  確認 `SHARE_ROOT` 使用 Linux 路徑格式（例如 `/mnt/c/ShareDashboard`，而不是 `C:\ShareDashboard`），且目標資料夾沒有被其他程式鎖定。
- **iPhone / 手機影片在瀏覽器無法播放**：
  通常是 H.265 / HEVC 編碼所致，點擊畫面上的「用 VLC 播放」或「複製 VLC 連結（6h 有效）」即可流暢播放。

---

## ☁️ 推送到新的 GitHub Repository

解壓後此資料夾已初始化好 Git（`main` 分支）並完成 commit：

```bash
# 方法 1：使用 GitHub CLI (gh) 一鍵建立並推送
cd admin-share-folder
gh repo create admin-share-folder --private --source=. --remote=origin --push

# 方法 2：先到 https://github.com/new 建立空 repo，再手動推送
cd admin-share-folder
git remote add origin https://github.com/<你的帳號>/<新repo名稱>.git
git push -u origin main
```
