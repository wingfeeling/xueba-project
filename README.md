# 學霸 XUEBA — 成績卡牌對戰學習平台

把學生的段考成績變成戰鬥數值，答題出牌的校園卡牌對戰網站。

## 兩種模式
| 模式 | 什麼時候 | 資料存在哪 | 登入 |
|---|---|---|---|
| 試玩模式 | `site-config.js` 的 firebase 設定是空的 | 這台電腦的瀏覽器 | 學號＋姓名；老師／註冊組選帳號 |
| 正式模式 | 填好 `site-config.js` | Cloudflare D1，經過伺服器存取 | 學校 Google 帳號（Firebase） |

正式模式下，學生可以「🤖 對戰電腦」或「🌐 連線對戰（兩台裝置）」，兩種都在伺服器上判分，瀏覽器拿不到答案。

## 架設（不用安裝 Node.js）
完整步驟見 **`deploy-guide.html`**（用瀏覽器打開）。摘要：
1. GitHub 建立私有庫，用網頁上傳這個資料夾的所有檔案（確認有 `.assetsignore`）。
2. Firebase：只開啟 Google 登入、取得網頁設定值（不用 Firestore、不用金鑰）。
3. Cloudflare：Workers & Pages › 匯入 GitHub 存放庫。專案名稱 `xueba`、根目錄 `server`、建置指令 `npm run build:web`、部署指令 `npx wrangler deploy`。D1 資料庫 `xueba-db` 在第一次部署時自動建立，資料表由程式自動建立。
4. Cloudflare 設定變數：`ADMIN_EMAILS`（文字，第一位註冊組的信箱）。這是唯一要設定的值。
5. Firebase 授權網域加入網站網址；在 GitHub 網頁編輯 `site-config.js` 填入設定值（伺服器也從這裡讀 `projectId`）。打開 `/health` 確認。之後每次 Commit 都會自動部署。

## 遊戲規則
| 項目 | 規則 |
|---|---|
| 血量 | 段考平均 × 10（最高 1,000）。成績檔有「平均」欄就用它；沒有就用「段考總成績 ÷ 科目數」（預設 5 科，可調） |
| 攻擊力 | (國文 + 英文) ÷ 2 |
| 防禦力 | 數學 × 0.5（可調） |
| 卡牌 | 攻擊／防禦／技能，1～5 星，星級＝題目難度 |
| 出牌 | 點卡 → 四選一題目 → 答對才發動，答錯卡牌失效 |
| 攻擊 | 每回合限 1 張；傷害 = 攻擊力×攻擊星級 − 對方防禦力×對方防禦星級 |
| 防禦 | 擋下對手下一回合的攻擊 |
| 技能 | 下一回合生效：增援（手牌+）、干擾（對手手牌−）、治癒、強化 |
| 手牌 | 預設 7 張，技能影響後最少 3 張、最多 10 張（可調） |
| 時間 | 每回合 60 秒（可調），超時視同放棄攻擊 |
| 看答案 | 每回合結束公布本回合答案 5 秒（可調） |
| 賽後回顧 | 本場所有作答：答對／答錯篩選、自己選的答案、正確答案、解析 |

模擬 500 場（血量 = 平均 × 10）：平均約 12 回合、每人答約 13 題、約 7 分鐘。

## 匯入格式
- 成績：`學號,姓名,班級,國文,英文,數學,段考總成績,平均,考試名稱,信箱`（見 `samples/grades_sample.csv`；段考總成績、平均、信箱可省略）
- 題庫：`題目,選項A,選項B,選項C,選項D,答案,星級,科目,解析`（見 `samples/questions_sample.csv`）
- 可上傳 CSV（Excel 另存「CSV UTF-8」），或從 Excel 複製貼上。

## 身分判斷（正式模式）
- 註冊組／老師：`staff/{學校信箱}`，註冊組在「老師帳號」頁新增；第一位註冊組由 Cloudflare 的 `ADMIN_EMAILS` 自動建立。
- 學生：成績檔的「信箱」欄，或設定頁的「學生信箱格式」（例如 `^s(\d+)@abc\.tp\.edu\.tw$`），對應到學號後才能登入。

## 資料夾
| 位置 | 內容 |
|---|---|
| `index.html`、`js/`、`assets/`、`samples/` | 網站 |
| `site-config.js` | 網站設定（在 GitHub 網頁上直接編輯） |
| `js/repo.js` | 資料存取：試玩模式存瀏覽器、正式模式呼叫伺服器 API |
| `js/formula.js` | 數值公式（網站與伺服器共用） |
| `server/src/api.js` | 資料 API：成績、題庫、教室、帳號、設定、學習分析、備份 |
| `server/src/identity.js` | 由登入帳號判斷身分 |
| `server/src/lobby.js`、`battle.js` | 教室大廳、對戰房間（含電腦對手） |
| `server/src/engine.js` | 對戰規則（伺服器版） |
| `server/src/db.js` | Cloudflare D1 資料庫存取（資料表自動建立） |
| `server/src/fbconfig.js` | 從 site-config.js 讀 Firebase 專案 ID（驗證登入用） |
| `server/test/` | 自動測試（開發者用） |

修改 `js/` 之後，Cloudflare 部署時會自動執行 `npm run build:web` 重新打包 `js/app.bundle.js`。

## 資料結構（Cloudflare D1，只有伺服器讀寫）
資料表 `docs(col, id, data JSON)`：每種資料一個 `col`，常用查詢欄位有索引；另有 `battle_players(student_no, battle_id)`。
```
settings/game            hpMul, subjectCount, defMul, handSize, handMin, handMax, turnSeconds, revealSeconds, classes[], studentEmailPattern
staff/{信箱}             role(admin|teacher), name
grades/{學號}            name, className, chinese, english, math, total, avg, exam, email
studentEmails/{信箱}     studentNo
users/{uid}              role: student, studentNo（第一次登入時自動建立）
banks/{id}               name, subject, ownerId, ownerName, count, stars[5]（不含題目）
bankSecrets/{id}         questions[{id,text,options,answer,star,subject,explain}]
rooms/{6 位數編號}       name, bankId, bankName, ownerId, ownerName
battles/{id}             mode(ai|online), roomCode, players[], playerNos[], answers[每一題], turns, winner, endedAt…
studentStats/{學號}      battles, wins, losses, answered, correct, star1Answered…star5Correct, loginCount, lastLoginAt
logs/{id}                type(login|enter_room), ts, studentNo, roomCode…
```

## 開發者：本機模擬測試（需要 Node.js，一般使用者不需要）
```bash
cd server && npm install
npm test                 # 啟動本機伺服器 → 連線對戰 28 項 ＋ 資料 API 與對戰電腦 42 項
npm run dev              # 然後開 http://127.0.0.1:8787/?server=same-origin&auth=dev
                         # 模擬登入：學號 11201、11202…；註冊組 admin；老師 teacher
```
