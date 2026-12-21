# 📁 Admin Share Folder

從 `Lemonclff/lemons-ai-agent` (`b1.0.0-dev` 分支) 獨立抽出的輕量級專案，**僅保留登入驗證 (Login) 與共享資料夾 (Admin Share Folder)** 功能，移除所有其他量化、AI、財務、營養、語音轉文字與 Python 後端依賴。

## 功能特色

- **登入驗證 (`/login`, `/api/auth/*`)**
  - PostgreSQL `users` 資料表 + `bcryptjs` 密碼雜湊驗證（含 timing-equalizer 防時序攻擊）
  - HMAC-SHA256 無狀態 `httpOnly` Cookie (`auth_token`，7 天有效)
  - 記憶體層暴力破解防禦（同帳號失敗 5 次 / 同 IP 失敗 20 次鎖定 15 分鐘）
  - Next.js `middleware.ts` 全域路由守衛，未登入自動導向 `/login`
- **共享資料夾 (`/share`, `/api/share/*`)**
  - 僅限 Super Admin（預設 `lemon`, `lemonclf`，可透過 `SHARE_SUPER_ADMINS` 調整）存取
  - 嚴格路徑安全防護：`path.resolve` + `fs.realpath` 邊界檢查，阻擋 `..`、跨根目錄 symlink、隱藏檔、NTFS ADS (`:`) 與 Windows 保留檔名
  - 手機優先介面：網格 / 清單切換、搜尋 / 類型篩選 / 排序、拖放與多檔並行上傳（含即時 XHR 進度條與單檔上限控制）、建立資料夾、重新命名、批次刪除
  - 媒體燈箱預覽：圖片、影片、音訊、PDF 預覽，支援鍵盤與手機滑動切換
  - 串流與外部播放器：支援 `HEAD` + 4 MB 分段 `206 Partial Content` HTTP Range 串流，並提供 6 小時單檔 HMAC 簽章連結 (`?st=...`) 供 VLC / Infuse / nPlayer 直接播放（無需暴露登入 Cookie）

## 專案結構

```text
admin-share-folder/
├── app/
│   ├── api/
│   │   ├── auth/          # login, logout, me
│   │   └── share/         # 列表/CRUD (route.ts), 串流下載 (file), 簽章 (sign), 上傳 (upload)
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
│   └── create-admin.mjs   # 快速建立/更新 Admin 帳號工具
├── middleware.ts          # 路由認證守衛
└── .env.local.example     # 環境變數範本
```

## 快速開始

### 1. 安裝依賴

```bash
npm install
```

### 2. 設定環境變數

```bash
cp .env.local.example .env.local
```

編輯 `.env.local`，填入：
- `ACCESS_PASSWORD`：HMAC 簽章密鑰
- `DATABASE_URL`：PostgreSQL 連線字串（可直接沿用原本的 `ai_dashboard_db`，或新建資料庫）
- `SHARE_ROOT`：要共享的本機資料夾路徑（例如 `C:\ShareDashboard` 或 `/mnt/c/ShareDashboard`）

### 3. 初始化資料庫與建立管理員帳號（若使用全新資料庫）

```bash
psql "$DATABASE_URL" -f db/schema.sql

# 建立或重設 Super Admin 密碼
DATABASE_URL="postgresql://admin:YOUR_PW@localhost:5432/ai_dashboard_db" \
  npm run create-admin -- lemon your_password
```

### 4. 啟動服務

```bash
# 開發模式
npm run dev

# 正式環境
npm run build
npm run start
```

開啟 `http://localhost:3000`，登入後會直接進入 `/share`。

## 推送到新的 GitHub Repository

解壓後此資料夾已初始化好 Git 並完成初始 commit，只需在 GitHub 建立新 repo 後執行：

```bash
cd admin-share-folder
git remote add origin https://github.com/<你的帳號>/<新repo名稱>.git
git push -u origin main
```
