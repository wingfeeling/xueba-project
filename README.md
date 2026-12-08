# 學霸 XUEBA — 成績卡牌對戰學習平台

把學生的段考成績變成戰鬥等級，答題出牌的校園卡牌對戰網站。一個網站可以給多間學校使用，每間學校的資料完全分開。

## 帳號與權限
| 身分 | 誰建立 | 可以做什麼 |
|---|---|---|
| 超級管理員 | 第一次架設時用安裝碼（`SETUP_CODE`）建立 | 新增／停用學校、管理各校註冊組帳號 |
| 註冊組 | 超級管理員 | 本校老師與學生帳號、成績匯入、數值設定、教室、題庫、學習分析、備份 |
| 老師 | 註冊組 | 教室（可選多個題庫）、題庫、學習分析 |
| 學生 | 註冊組匯入成績時自動建立（帳號＝學號） | 對戰電腦、連線對戰、暱稱、綁定 Gmail |

- 登入：**學校代碼＋帳號＋密碼**，或綁定好的 **Gmail**（需在 `site-config.js` 填 Firebase 設定）。超級管理員登入時學校代碼留空。
- 新帳號有 8 碼初始密碼（由 `SETUP_CODE` 與帳號 ID 算出，不存在資料庫），第一次登入後必須改成自己的密碼。
- 註冊組也可以**匯入學生的初始密碼**（帳號管理 › 學生 › 🔑 匯入初始密碼，例如用生日）：密碼在註冊組的瀏覽器先加密才上傳，資料庫只存雜湊；學生用它第一次登入後一樣必須改密碼。已經改過密碼的學生預設不會被換掉（可勾選一起換）；「重設密碼」會改回系統產生的初始密碼。
- 密碼用 PBKDF2 加鹽雜湊；登入憑證只存 SHA-256；同一帳號錯 8 次鎖 10 分鐘；改密碼、重設、停用時舊的登入全部失效。
- 學生互相看到的是**暱稱**，沒有暱稱時是名字第二個字換成 ○（王小明 → 王○明）；不會看到學號。
- 學生只看到**等級**（Lv.1～10，0～9 分 Lv.1 … 90～100 分 Lv.10）。血量、攻擊力、防禦力、傷害的數字與公式只在伺服器上計算，公式說明只送給老師和註冊組。

## 架設（不用安裝 Node.js）
完整步驟見 **`deploy-guide.html`**。摘要：
1. GitHub 私有庫，網頁上傳所有檔案（確認有 `.assetsignore`）。
2. Cloudflare：Workers & Pages › 匯入 GitHub 存放庫。專案名稱 `xueba`、根目錄 `server`、建置指令 `npm run build:web`、部署指令 `npx wrangler deploy`。D1 資料庫 `xueba-db` 自動建立。
3. Cloudflare › xueba › 設定 › 變數和機密：新增「秘密」`SETUP_CODE`（至少 16 個字）。
4. 打開網站 `/#/setup` 建立超級管理員 → 登入 → 新增學校與註冊組。
5.（選用）Gmail 登入：Firebase 開啟 Google 登入、加授權網域，把設定值填進 `site-config.js`。

## 遊戲規則
| 項目 | 規則（學生看到的） | 內部計算（只有伺服器） |
|---|---|---|
| 血量 | 血條＋血量等級 | 血量科目的平均 × 10（預設：所有有分數的科目） |
| 攻擊 | 攻擊等級 | 攻擊科目的平均（預設：國文、英文） |
| 防禦 | 防禦等級 | 防禦科目的平均 × 0.5（預設：數學） |

科目由註冊組在「數值設定」勾選（全校預設），老師可以在自己的教室另外指定。平均只算有分數的科目；國語文＝國文、英語文＝英文。
| 卡牌 | 攻擊／防禦／技能，1～5 星，星級＝題目難度 | |
| 出牌 | 點卡 → 四選一 → 答對才發動；每回合限 1 張攻擊牌 | 傷害 = 攻擊力×攻擊星級 − 對方防禦力×對方防禦星級 |
| 技能 | 下一回合生效：增援、干擾、治癒、強化 | 治癒 = 攻擊力×星級；強化 = 攻擊力 +星級×10% |
| 時間 | 每回合 60 秒，回合結束公布答案 5 秒 | 註冊組可調 |
| 出題 | 答對過的題目比較少出現，答錯的題目再變多 | 每位學生每題一個熟練等級 0～5：答對 +1、答錯或時間到 −2。出現機會是沒做過題目的 100%、50%、25%、12%、6%、3%（最低 3%，不會是 0；答錯最多回到 100%）。電腦對手不影響 |

## 匯入格式
- 成績：必要欄位只有 `學號,姓名`；`班級、考試名稱、信箱` 選填，其他欄位都當成科目（總分、平均、名次、座號、備註等自動略過），每班科目可以不同。分數只取數字部分（`58*` → 58），空白代表沒有分數。見 `samples/grades_sample.csv`
- 學生初始密碼：`學號,初始密碼`（`姓名` 可加可不加）。密碼至少 6 個字、不能和學號一樣；學生要先在成績匯入時建立帳號。
- 題庫：`題目,選項A,選項B,選項C,選項D,答案,星級,科目,解析`（見 `samples/questions_sample.csv`）
- 技能檢定學科題庫：勞動部技能檢定中心的題庫 PDF 或學科測試試題 PDF 可以直接上傳，**看圖題的圖會一起匯入**（依 PDF 版面把圖對到題目或 A～D 選項，圖存在資料庫，同一張圖只存一份）。「工作項目」當成科目；複選題不匯入；星級依題目長短自動分。從 PDF 複製貼上的文字沒有圖，看圖題會略過。匯入後在「檢視」可以按「🖼 圖」幫題目加圖、換圖。
- 現成練習題庫（「題庫管理」下方，按「＋ 加入」複製一份到全校題庫）：
  - 技能檢定學科試題（官方題目，含看圖題；`samples/banks/official-*.json`，圖在 `samples/banks/img/`）：建築製圖應用-電腦繪圖、建築製圖應用-手繪圖、汽車修護、機器腳踏車修護，各 80 題（115 年度丙級學科測試試題）。
  - 各校分享：老師在「全校題庫」按「📤 分享」，每間學校的老師、註冊組都能預覽、加入（學生看不到）。再按一次「🔄 更新分享」換成最新題目；分享者或該校註冊組可以取消分享。已經加入的學校那一份不受影響。
  - 自編練習題（`samples/banks/*.csv`）：建築製圖-手繪圖 46 題、建築製圖-電腦繪圖 44 題、共同科目（90006～90009）60 題。依學科範圍自編，不是官方題目。

## 資料夾
| 位置 | 內容 |
|---|---|
| `index.html`、`js/`、`assets/`、`samples/` | 網站（`js/app.bundle.js` 由部署時自動打包） |
| `site-config.js` | 網站設定（Gmail 登入用的 Firebase 設定） |
| `server/src/api.js` | 資料 API：登入、帳號、學校、成績、題庫、教室、學習分析、備份 |
| `server/src/session.js`、`crypto.js`、`auth.js` | 登入憑證、密碼雜湊與初始密碼、Google 憑證驗證 |
| `server/src/formula.js` | 數值公式與等級（只在伺服器） |
| `server/src/lobby.js`、`battle.js`、`engine.js` | 教室大廳、對戰房間（含電腦對手）、對戰規則 |
| `server/src/db.js` | Cloudflare D1 存取（資料表自動建立） |
| `server/test/` | 自動測試（開發者用） |

## 資料結構（Cloudflare D1，只有伺服器讀寫）
資料表 `docs(col, id, data JSON)`，另有 `battle_players(student_no, battle_id)`。
```
schools/{學校代碼}                 name, disabled
accounts/{帳號ID}                  schoolId, role(super|admin|teacher|student), username, name, nickname, studentNo, className, email, photo, pass{雜湊}, initPass{註冊組匯入的初始密碼雜湊}, resetN, sessVer
logins/{學校代碼|帳號}             accountId（同校帳號不重複）
emails/{信箱}                      accountId（Gmail 登入）
sessions/{憑證雜湊}                accountId, ver, exp, via
settings/{學校代碼}                hpMul, defMul, atkSubjects[], defSubjects[], hpSubjects[], subjects[], handSize, handMin, handMax, turnSeconds, revealSeconds, classes[]
grades/{學校代碼|學號}             scores{科目: 分數}、考試名稱（舊資料是國英數三欄，仍可讀）
banks/{id}、bankSecrets/{id}       題庫摘要／題目（含答案；題目可有 img、optImg＝圖的 SHA-256）
library/{id}、librarySecrets/{id}   現成練習題庫（各校分享，所有學校的老師看得到）
images/{SHA-256}                   題目的圖（base64）。/api/img/{SHA-256} 不用登入即可顯示；資料庫沒有時改找 samples/banks/img/
rooms/{6 位數編號}                 schoolId, name, bankIds[], bankNames[], ownerId, formula（老師自訂科目，可省略）
battles/{id}、studentStats/{學校代碼|學號}、logs/{id}
mastery/{學校代碼|學號|題庫編號}   q{題目編號: 熟練等級 1～5}（對戰結束時寫回，等級 0 不存）
```

## 開發者：本機測試（需要 Node.js，一般使用者不需要）
```bash
cd server && npm install
npm test        # 熟練度出題 12 項 → 啟動本機伺服器 → 帳號與資料 API 80 項 ＋ 連線對戰 36 項
npm run dev     # 然後開 http://127.0.0.1:8787/?auth=dev（Gmail 登入改成輸入信箱）；安裝碼見 .dev.vars.example
```

© wingfeeling
