# 學霸 XUEBA — 成績卡牌對戰學習平台

把學生的段考成績變成戰鬥數值，答題出牌的校園卡牌對戰網站。

## 目前版本：可試玩原型
- 純前端（HTML / CSS / JavaScript 模組），不需要安裝任何套件。
- 資料暫存在瀏覽器 `localStorage`（換電腦或清瀏覽器資料就會不見，可在「註冊組 › 資料」匯出備份）。
- 對手目前為「電腦代打」或「同一台裝置雙人輪流」；跨裝置即時連線對戰在正式版加入。

### 本機啟動
```bash
python3 -m http.server 8080   # 然後開 http://localhost:8080
```

### 試玩帳號
| 身分 | 登入方式 |
|---|---|
| 學生 | 學號 `11201`、姓名 `陳冠宇`（其他見 samples/grades_sample.csv） |
| 老師 | 「老師／註冊組」分頁選「王老師」 |
| 註冊組 | 「老師／註冊組」分頁選「註冊組 陳組長」 |

## 遊戲規則（已實作）
| 項目 | 規則 |
|---|---|
| 血量 | 段考總成績 × 10（註冊組可調倍率） |
| 攻擊力 | (國文 + 英文) ÷ 2 |
| 防禦力 | 數學 × 0.5（可調） |
| 卡牌 | 攻擊／防禦／技能，1～5 星，星級＝題目難度 |
| 出牌 | 點卡 → 四選一題目 → 答對才發動，答錯卡牌失效 |
| 攻擊 | 每回合限 1 張；傷害 = 攻擊力×攻擊星級 − 對方防禦力×對方防禦星級（沒出防禦＝0） |
| 防禦 | 擋下對手下一回合的攻擊 |
| 技能 | 下一回合生效：增援（手牌+）、干擾（對手手牌−）、治癒、強化 |
| 手牌 | 預設 7 張，技能影響後最少 3 張、最多 10 張（可調）；亂數抽牌，手上全是非攻擊牌時最後一張必為攻擊牌 |
| 時間 | 按「回合結束」後，對手有 60 秒（可調），超時視同放棄攻擊 |
| 看答案 | 每回合結束公布本回合題目的正確答案 5 秒（可調），之後才換對手 |
| 賽後回顧 | 結算畫面可看本場所有作答：答對／答錯篩選、自己選的答案、正確答案、解析 |

## 學習紀錄
每筆都記在 `logs`：登入／登出、進入教室、對戰開始與結果、**每一題**（題目、科目、星級、卡牌種類、作答選項、正解、對錯、是否超時、作答毫秒數）。
老師與註冊組可在「學習分析」依班級、教室篩選，看各星級正確率，點學生看完整歷程，並匯出 CSV。

## 匯入格式
- 成績：`學號,姓名,班級,國文,英文,數學,段考總成績,考試名稱`（見 `samples/grades_sample.csv`）
- 題庫：`題目,選項A,選項B,選項C,選項D,答案,星級,科目,解析`（見 `samples/questions_sample.csv`）
- 可直接上傳 CSV（Excel 另存「CSV UTF-8」），或從 Excel 複製貼上。

## 正式上線架構（皆用免費方案起步）
| 用途 | 服務 |
|---|---|
| 程式碼 | GitHub 私有庫 |
| 網站託管 | Cloudflare Pages（連 GitHub 自動部署） |
| 登入 | Firebase Authentication（建議學校 Google 帳號） |
| 資料庫＋即時對戰同步 | Cloud Firestore（規則見 `firestore.rules`） |
| 伺服器端邏輯（防作弊判分） | Cloudflare Workers |

> 為了防止學生從瀏覽器看到答案，正式版的「答案比對與傷害計算」要放在 Cloudflare Workers，前端只拿得到題目與選項。

### Firestore 資料結構
```
users/{uid}          role, name, studentNo?, className?
grades/{studentNo}   name, className, chinese, english, math, total, exam
settings/game        hpMul, defMul, handSize, handMin, handMax, turnSeconds, revealSeconds
banks/{bankId}       name, subject, ownerId  └ questions/{qid}  text, options[4], star, subject（答案另存於 Worker 可讀的私有集合）
rooms/{roomId}       code, name, bankId, ownerId
battles/{battleId}   playerUids[2], state（回合、血量、手牌數、計時起點）
logs/{logId}         uid, type, ts, roomId, questionId, star, cardType, chosen, correct, timeMs …
```

### 免費額度提醒
Firestore 免費版每日約 5 萬次讀取、2 萬次寫入。全校同時大量對戰時，即時同步與作答紀錄可能超過，屆時需升級 Blaze（依用量付費），會先評估再決定。
