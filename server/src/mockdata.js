// 本機模擬測試用的示範資料（由 tools/gen-mock.mjs 產生，DATA_MODE=mock 時才會用到）
export const MOCK = {
 "settings": {
  "game": {
   "hpMul": 10,
   "subjectCount": 5,
   "defMul": 0.5,
   "handSize": 7,
   "handMin": 3,
   "handMax": 10,
   "turnSeconds": 20,
   "revealSeconds": 2,
   "classes": [
    "一年一班",
    "一年二班"
   ],
   "studentEmailPattern": ""
  }
 },
 "staff": {
  "admin@dev.local": {
   "email": "admin@dev.local",
   "role": "admin",
   "name": "註冊組 陳組長"
  },
  "teacher@dev.local": {
   "email": "teacher@dev.local",
   "role": "teacher",
   "name": "王老師"
  }
 },
 "grades": {
  "11201": {
   "studentNo": "11201",
   "name": "陳冠宇",
   "className": "一年一班",
   "chinese": 82,
   "english": 76,
   "math": 91,
   "total": 412,
   "avg": null,
   "exam": "第一次段考"
  },
  "11202": {
   "studentNo": "11202",
   "name": "林欣妤",
   "className": "一年一班",
   "chinese": 95,
   "english": 88,
   "math": 72,
   "total": 425,
   "avg": null,
   "exam": "第一次段考"
  },
  "11203": {
   "studentNo": "11203",
   "name": "黃柏翰",
   "className": "一年一班",
   "chinese": 68,
   "english": 72,
   "math": 85,
   "total": 371,
   "avg": null,
   "exam": "第一次段考"
  },
  "11204": {
   "studentNo": "11204",
   "name": "張詠晴",
   "className": "一年一班",
   "chinese": 88,
   "english": 94,
   "math": 66,
   "total": 402,
   "avg": null,
   "exam": "第一次段考"
  },
  "11205": {
   "studentNo": "11205",
   "name": "李承恩",
   "className": "一年一班",
   "chinese": 74,
   "english": 65,
   "math": 98,
   "total": 398,
   "avg": null,
   "exam": "第一次段考"
  },
  "11206": {
   "studentNo": "11206",
   "name": "王品妍",
   "className": "一年一班",
   "chinese": 90,
   "english": 81,
   "math": 88,
   "total": 438,
   "avg": null,
   "exam": "第一次段考"
  },
  "11251": {
   "studentNo": "11251",
   "name": "吳宥廷",
   "className": "一年二班",
   "chinese": 77,
   "english": 83,
   "math": 79,
   "total": 389,
   "avg": null,
   "exam": "第一次段考"
  },
  "11252": {
   "studentNo": "11252",
   "name": "劉語涵",
   "className": "一年二班",
   "chinese": 86,
   "english": 90,
   "math": 93,
   "total": 451,
   "avg": null,
   "exam": "第一次段考"
  },
  "11253": {
   "studentNo": "11253",
   "name": "蔡宇翔",
   "className": "一年二班",
   "chinese": 63,
   "english": 70,
   "math": 74,
   "total": 342,
   "avg": null,
   "exam": "第一次段考"
  },
  "11254": {
   "studentNo": "11254",
   "name": "楊子晴",
   "className": "一年二班",
   "chinese": 92,
   "english": 85,
   "math": 81,
   "total": 430,
   "avg": null,
   "exam": "第一次段考"
  },
  "11255": {
   "studentNo": "11255",
   "name": "許家豪",
   "className": "一年二班",
   "chinese": 71,
   "english": 78,
   "math": 95,
   "total": 405,
   "avg": null,
   "exam": "第一次段考"
  },
  "11256": {
   "studentNo": "11256",
   "name": "鄭雅婷",
   "className": "一年二班",
   "chinese": 84,
   "english": 96,
   "math": 69,
   "total": 410,
   "avg": null,
   "exam": "第一次段考"
  }
 },
 "users": {
  "dev-11201": {
   "role": "student",
   "studentNo": "11201"
  },
  "dev-11202": {
   "role": "student",
   "studentNo": "11202"
  },
  "dev-11203": {
   "role": "student",
   "studentNo": "11203"
  },
  "dev-11204": {
   "role": "student",
   "studentNo": "11204"
  },
  "dev-11205": {
   "role": "student",
   "studentNo": "11205"
  },
  "dev-11206": {
   "role": "student",
   "studentNo": "11206"
  },
  "dev-11251": {
   "role": "student",
   "studentNo": "11251"
  },
  "dev-11252": {
   "role": "student",
   "studentNo": "11252"
  },
  "dev-11253": {
   "role": "student",
   "studentNo": "11253"
  },
  "dev-11254": {
   "role": "student",
   "studentNo": "11254"
  },
  "dev-11255": {
   "role": "student",
   "studentNo": "11255"
  },
  "dev-11256": {
   "role": "student",
   "studentNo": "11256"
  }
 },
 "banks": {
  "bank_demo": {
   "name": "綜合闖關題庫（示範）",
   "subject": "綜合",
   "ownerId": "dev-teacher",
   "ownerName": "王老師",
   "createdAt": 1796518835715,
   "count": 50,
   "stars": [
    10,
    10,
    10,
    10,
    10
   ]
  },
  "bank_math": {
   "name": "數學特訓（示範）",
   "subject": "數學",
   "ownerId": "dev-teacher",
   "ownerName": "王老師",
   "createdAt": 1796518835715,
   "count": 18,
   "stars": [
    4,
    4,
    3,
    3,
    4
   ]
  }
 },
 "bankSecrets": {
  "bank_demo": {
   "ownerId": "dev-teacher",
   "questions": [
    {
     "id": "q1",
     "text": "「床前明月光」的作者是誰？",
     "options": [
      "李白",
      "杜甫",
      "白居易",
      "王維"
     ],
     "answer": 0,
     "star": 1,
     "subject": "國文",
     "explain": "出自李白〈靜夜思〉。"
    },
    {
     "id": "q2",
     "text": "3 + 5 × 2 = ？",
     "options": [
      "16",
      "13",
      "11",
      "10"
     ],
     "answer": 1,
     "star": 1,
     "subject": "數學",
     "explain": "先乘除後加減：5×2=10，3+10=13。"
    },
    {
     "id": "q3",
     "text": "英文單字 \"apple\" 的中文意思是？",
     "options": [
      "香蕉",
      "蘋果",
      "橘子",
      "葡萄"
     ],
     "answer": 1,
     "star": 1,
     "subject": "英文",
     "explain": ""
    },
    {
     "id": "q4",
     "text": "一年有幾個月？",
     "options": [
      "10",
      "11",
      "12",
      "13"
     ],
     "answer": 2,
     "star": 1,
     "subject": "數學",
     "explain": ""
    },
    {
     "id": "q5",
     "text": "水的化學式是？",
     "options": [
      "CO₂",
      "H₂O",
      "O₂",
      "NaCl"
     ],
     "answer": 1,
     "star": 1,
     "subject": "自然",
     "explain": ""
    },
    {
     "id": "q6",
     "text": "臺灣最高的山是？",
     "options": [
      "玉山",
      "雪山",
      "阿里山",
      "合歡山"
     ],
     "answer": 0,
     "star": 1,
     "subject": "社會",
     "explain": "玉山主峰約 3952 公尺。"
    },
    {
     "id": "q7",
     "text": "I ___ a student.",
     "options": [
      "am",
      "is",
      "are",
      "be"
     ],
     "answer": 0,
     "star": 1,
     "subject": "英文",
     "explain": "主詞 I 搭配 am。"
    },
    {
     "id": "q8",
     "text": "直角是幾度？",
     "options": [
      "45°",
      "90°",
      "180°",
      "360°"
     ],
     "answer": 1,
     "star": 1,
     "subject": "數學",
     "explain": ""
    },
    {
     "id": "q9",
     "text": "「三人行，必有我師焉」出自哪本書？",
     "options": [
      "論語",
      "孟子",
      "大學",
      "中庸"
     ],
     "answer": 0,
     "star": 1,
     "subject": "國文",
     "explain": ""
    },
    {
     "id": "q10",
     "text": "12 ÷ 4 = ？",
     "options": [
      "2",
      "3",
      "4",
      "6"
     ],
     "answer": 1,
     "star": 1,
     "subject": "數學",
     "explain": ""
    },
    {
     "id": "q11",
     "text": "下列哪個成語形容非常專心？",
     "options": [
      "心不在焉",
      "全神貫注",
      "三心二意",
      "東張西望"
     ],
     "answer": 1,
     "star": 2,
     "subject": "國文",
     "explain": ""
    },
    {
     "id": "q12",
     "text": "She ___ to school every day.",
     "options": [
      "go",
      "goes",
      "going",
      "gone"
     ],
     "answer": 1,
     "star": 2,
     "subject": "英文",
     "explain": "第三人稱單數現在式動詞加 -es。"
    },
    {
     "id": "q13",
     "text": "三角形的內角和是幾度？",
     "options": [
      "90°",
      "180°",
      "270°",
      "360°"
     ],
     "answer": 1,
     "star": 2,
     "subject": "數學",
     "explain": ""
    },
    {
     "id": "q14",
     "text": "植物行光合作用主要會產生哪種氣體？",
     "options": [
      "氮氣",
      "二氧化碳",
      "氧氣",
      "氫氣"
     ],
     "answer": 2,
     "star": 2,
     "subject": "自然",
     "explain": ""
    },
    {
     "id": "q15",
     "text": "2 的 5 次方是多少？",
     "options": [
      "10",
      "16",
      "25",
      "32"
     ],
     "answer": 3,
     "star": 2,
     "subject": "數學",
     "explain": "2×2×2×2×2=32。"
    },
    {
     "id": "q16",
     "text": "The opposite of \"cheap\" is ___.",
     "options": [
      "expensive",
      "small",
      "easy",
      "new"
     ],
     "answer": 0,
     "star": 2,
     "subject": "英文",
     "explain": ""
    },
    {
     "id": "q17",
     "text": "「春眠不覺曉」的下一句是？",
     "options": [
      "處處聞啼鳥",
      "夜來風雨聲",
      "花落知多少",
      "低頭思故鄉"
     ],
     "answer": 0,
     "star": 2,
     "subject": "國文",
     "explain": "孟浩然〈春曉〉。"
    },
    {
     "id": "q18",
     "text": "圓周率 π 約等於？",
     "options": [
      "2.14",
      "3.14",
      "4.13",
      "3.41"
     ],
     "answer": 1,
     "star": 2,
     "subject": "數學",
     "explain": ""
    },
    {
     "id": "q19",
     "text": "地球繞太陽公轉一圈大約需要多久？",
     "options": [
      "一天",
      "一個月",
      "一年",
      "十年"
     ],
     "answer": 2,
     "star": 2,
     "subject": "自然",
     "explain": ""
    },
    {
     "id": "q20",
     "text": "(−3) + 7 = ？",
     "options": [
      "−10",
      "−4",
      "4",
      "10"
     ],
     "answer": 2,
     "star": 2,
     "subject": "數學",
     "explain": ""
    },
    {
     "id": "q21",
     "text": "解方程式 2x + 6 = 20，x = ？",
     "options": [
      "5",
      "6",
      "7",
      "8"
     ],
     "answer": 2,
     "star": 3,
     "subject": "數學",
     "explain": "2x=14，x=7。"
    },
    {
     "id": "q22",
     "text": "If it ___ tomorrow, we will stay home.",
     "options": [
      "rain",
      "rains",
      "rained",
      "will rain"
     ],
     "answer": 1,
     "star": 3,
     "subject": "英文",
     "explain": "條件句 if 子句用現在式表未來。"
    },
    {
     "id": "q23",
     "text": "〈出師表〉的作者是？",
     "options": [
      "諸葛亮",
      "曹操",
      "司馬遷",
      "韓愈"
     ],
     "answer": 0,
     "star": 3,
     "subject": "國文",
     "explain": ""
    },
    {
     "id": "q24",
     "text": "直角三角形兩股長為 6 和 8，斜邊長為？",
     "options": [
      "9",
      "10",
      "12",
      "14"
     ],
     "answer": 1,
     "star": 3,
     "subject": "數學",
     "explain": "√(36+64)=10。"
    },
    {
     "id": "q25",
     "text": "下列哪一種動物屬於哺乳類？",
     "options": [
      "鯊魚",
      "鯨魚",
      "海龜",
      "企鵝"
     ],
     "answer": 1,
     "star": 3,
     "subject": "自然",
     "explain": ""
    },
    {
     "id": "q26",
     "text": "I have lived here ___ 2015.",
     "options": [
      "for",
      "since",
      "at",
      "during"
     ],
     "answer": 1,
     "star": 3,
     "subject": "英文",
     "explain": "現在完成式＋since＋時間點。"
    },
    {
     "id": "q27",
     "text": "「工欲善其事，必先利其器」中的「其」是什麼意思？",
     "options": [
      "他的",
      "那",
      "大概",
      "難道"
     ],
     "answer": 0,
     "star": 3,
     "subject": "國文",
     "explain": ""
    },
    {
     "id": "q28",
     "text": "某數的 25% 是 15，這個數是多少？",
     "options": [
      "45",
      "50",
      "60",
      "75"
     ],
     "answer": 2,
     "star": 3,
     "subject": "數學",
     "explain": "15÷0.25=60。"
    },
    {
     "id": "q29",
     "text": "牛頓第一運動定律又稱為？",
     "options": [
      "慣性定律",
      "作用力與反作用力定律",
      "萬有引力定律",
      "能量守恆定律"
     ],
     "answer": 0,
     "star": 3,
     "subject": "自然",
     "explain": ""
    },
    {
     "id": "q30",
     "text": "Neither Tom nor I ___ going to the party.",
     "options": [
      "am",
      "is",
      "are",
      "be"
     ],
     "answer": 0,
     "star": 3,
     "subject": "英文",
     "explain": "neither…nor 的動詞跟最靠近的主詞 I 一致。"
    },
    {
     "id": "q31",
     "text": "方程式 x² − 5x + 6 = 0 的解是？",
     "options": [
      "1 和 6",
      "2 和 3",
      "−2 和 −3",
      "−1 和 6"
     ],
     "answer": 1,
     "star": 4,
     "subject": "數學",
     "explain": "(x−2)(x−3)=0。"
    },
    {
     "id": "q32",
     "text": "Had I known the truth, I ___ differently.",
     "options": [
      "will act",
      "would act",
      "would have acted",
      "acted"
     ],
     "answer": 2,
     "star": 4,
     "subject": "英文",
     "explain": "與過去事實相反的假設語氣（倒裝）。"
    },
    {
     "id": "q33",
     "text": "下列哪一句使用了「譬喻」修辭？",
     "options": [
      "他像一陣風似地跑走了",
      "花兒對我微笑",
      "這件事難道你不知道？",
      "春天來了，春天來了"
     ],
     "answer": 0,
     "star": 4,
     "subject": "國文",
     "explain": "「像」為喻詞。"
    },
    {
     "id": "q34",
     "text": "等差數列 3, 7, 11, … 的第 10 項是？",
     "options": [
      "39",
      "40",
      "43",
      "47"
     ],
     "answer": 0,
     "star": 4,
     "subject": "數學",
     "explain": "3 + 9×4 = 39。"
    },
    {
     "id": "q35",
     "text": "化學反應中「催化劑」的作用是？",
     "options": [
      "增加產物的量",
      "改變反應速率而本身不被消耗",
      "提供反應物",
      "降低產物純度"
     ],
     "answer": 1,
     "star": 4,
     "subject": "自然",
     "explain": ""
    },
    {
     "id": "q36",
     "text": "The book, ___ cover is red, is mine.",
     "options": [
      "which",
      "that",
      "whose",
      "who"
     ],
     "answer": 2,
     "star": 4,
     "subject": "英文",
     "explain": "所有格關係代名詞 whose。"
    },
    {
     "id": "q37",
     "text": "「鞠躬盡瘁，死而後已」表達的是哪一種精神？",
     "options": [
      "忠誠盡責",
      "悲觀退縮",
      "驕傲自滿",
      "隱居避世"
     ],
     "answer": 0,
     "star": 4,
     "subject": "國文",
     "explain": ""
    },
    {
     "id": "q38",
     "text": "log₁₀ 1000 = ？",
     "options": [
      "2",
      "3",
      "10",
      "100"
     ],
     "answer": 1,
     "star": 4,
     "subject": "數學",
     "explain": "10³=1000。"
    },
    {
     "id": "q39",
     "text": "地震規模每增加 1，釋放的能量大約增加幾倍？",
     "options": [
      "2 倍",
      "10 倍",
      "32 倍",
      "100 倍"
     ],
     "answer": 2,
     "star": 4,
     "subject": "自然",
     "explain": "約 31.6 倍。"
    },
    {
     "id": "q40",
     "text": "He suggested that she ___ a doctor.",
     "options": [
      "sees",
      "see",
      "saw",
      "seeing"
     ],
     "answer": 1,
     "star": 4,
     "subject": "英文",
     "explain": "suggest that 子句用原形動詞。"
    },
    {
     "id": "q41",
     "text": "sin 30° + cos 60° = ？",
     "options": [
      "0.5",
      "1",
      "√3",
      "√3 / 2"
     ],
     "answer": 1,
     "star": 5,
     "subject": "數學",
     "explain": "0.5 + 0.5 = 1。"
    },
    {
     "id": "q42",
     "text": "函數 f(x) = x³ 的導函數 f′(x) = ？",
     "options": [
      "x²",
      "3x",
      "3x²",
      "x³ / 3"
     ],
     "answer": 2,
     "star": 5,
     "subject": "數學",
     "explain": ""
    },
    {
     "id": "q43",
     "text": "「蒹葭蒼蒼，白露為霜」出自？",
     "options": [
      "詩經",
      "楚辭",
      "樂府詩集",
      "昭明文選"
     ],
     "answer": 0,
     "star": 5,
     "subject": "國文",
     "explain": "《詩經・秦風・蒹葭》。"
    },
    {
     "id": "q44",
     "text": "Not until he came home ___ that he had lost his key.",
     "options": [
      "he realized",
      "did he realize",
      "he did realize",
      "realized he"
     ],
     "answer": 1,
     "star": 5,
     "subject": "英文",
     "explain": "Not until 放句首需倒裝。"
    },
    {
     "id": "q45",
     "text": "從 1 到 100 之間，3 的倍數共有幾個？",
     "options": [
      "30",
      "33",
      "34",
      "35"
     ],
     "answer": 1,
     "star": 5,
     "subject": "數學",
     "explain": "⌊100÷3⌋=33。"
    },
    {
     "id": "q46",
     "text": "理想氣體在定溫下，壓力變為兩倍時，體積會變成？",
     "options": [
      "兩倍",
      "不變",
      "一半",
      "四倍"
     ],
     "answer": 2,
     "star": 5,
     "subject": "自然",
     "explain": "波以耳定律 PV=定值。"
    },
    {
     "id": "q47",
     "text": "下列哪一位不屬於「唐宋古文八大家」？",
     "options": [
      "韓愈",
      "柳宗元",
      "蘇軾",
      "李白"
     ],
     "answer": 3,
     "star": 5,
     "subject": "國文",
     "explain": ""
    },
    {
     "id": "q48",
     "text": "擲兩顆公正骰子，點數和為 7 的機率是？",
     "options": [
      "1/6",
      "1/12",
      "1/36",
      "7/36"
     ],
     "answer": 0,
     "star": 5,
     "subject": "數學",
     "explain": "6 種組合 / 36 = 1/6。"
    },
    {
     "id": "q49",
     "text": "By the time we arrive, the movie ___.",
     "options": [
      "will start",
      "will have started",
      "has started",
      "started"
     ],
     "answer": 1,
     "star": 5,
     "subject": "英文",
     "explain": "未來完成式。"
    },
    {
     "id": "q50",
     "text": "提出 DNA 雙股螺旋結構模型的是？",
     "options": [
      "孟德爾",
      "達爾文",
      "華生與克里克",
      "巴斯德"
     ],
     "answer": 2,
     "star": 5,
     "subject": "自然",
     "explain": ""
    }
   ]
  },
  "bank_math": {
   "ownerId": "dev-teacher",
   "questions": [
    {
     "id": "q2",
     "text": "3 + 5 × 2 = ？",
     "options": [
      "16",
      "13",
      "11",
      "10"
     ],
     "answer": 1,
     "star": 1,
     "subject": "數學",
     "explain": "先乘除後加減：5×2=10，3+10=13。"
    },
    {
     "id": "q4",
     "text": "一年有幾個月？",
     "options": [
      "10",
      "11",
      "12",
      "13"
     ],
     "answer": 2,
     "star": 1,
     "subject": "數學",
     "explain": ""
    },
    {
     "id": "q8",
     "text": "直角是幾度？",
     "options": [
      "45°",
      "90°",
      "180°",
      "360°"
     ],
     "answer": 1,
     "star": 1,
     "subject": "數學",
     "explain": ""
    },
    {
     "id": "q10",
     "text": "12 ÷ 4 = ？",
     "options": [
      "2",
      "3",
      "4",
      "6"
     ],
     "answer": 1,
     "star": 1,
     "subject": "數學",
     "explain": ""
    },
    {
     "id": "q13",
     "text": "三角形的內角和是幾度？",
     "options": [
      "90°",
      "180°",
      "270°",
      "360°"
     ],
     "answer": 1,
     "star": 2,
     "subject": "數學",
     "explain": ""
    },
    {
     "id": "q15",
     "text": "2 的 5 次方是多少？",
     "options": [
      "10",
      "16",
      "25",
      "32"
     ],
     "answer": 3,
     "star": 2,
     "subject": "數學",
     "explain": "2×2×2×2×2=32。"
    },
    {
     "id": "q18",
     "text": "圓周率 π 約等於？",
     "options": [
      "2.14",
      "3.14",
      "4.13",
      "3.41"
     ],
     "answer": 1,
     "star": 2,
     "subject": "數學",
     "explain": ""
    },
    {
     "id": "q20",
     "text": "(−3) + 7 = ？",
     "options": [
      "−10",
      "−4",
      "4",
      "10"
     ],
     "answer": 2,
     "star": 2,
     "subject": "數學",
     "explain": ""
    },
    {
     "id": "q21",
     "text": "解方程式 2x + 6 = 20，x = ？",
     "options": [
      "5",
      "6",
      "7",
      "8"
     ],
     "answer": 2,
     "star": 3,
     "subject": "數學",
     "explain": "2x=14，x=7。"
    },
    {
     "id": "q24",
     "text": "直角三角形兩股長為 6 和 8，斜邊長為？",
     "options": [
      "9",
      "10",
      "12",
      "14"
     ],
     "answer": 1,
     "star": 3,
     "subject": "數學",
     "explain": "√(36+64)=10。"
    },
    {
     "id": "q28",
     "text": "某數的 25% 是 15，這個數是多少？",
     "options": [
      "45",
      "50",
      "60",
      "75"
     ],
     "answer": 2,
     "star": 3,
     "subject": "數學",
     "explain": "15÷0.25=60。"
    },
    {
     "id": "q31",
     "text": "方程式 x² − 5x + 6 = 0 的解是？",
     "options": [
      "1 和 6",
      "2 和 3",
      "−2 和 −3",
      "−1 和 6"
     ],
     "answer": 1,
     "star": 4,
     "subject": "數學",
     "explain": "(x−2)(x−3)=0。"
    },
    {
     "id": "q34",
     "text": "等差數列 3, 7, 11, … 的第 10 項是？",
     "options": [
      "39",
      "40",
      "43",
      "47"
     ],
     "answer": 0,
     "star": 4,
     "subject": "數學",
     "explain": "3 + 9×4 = 39。"
    },
    {
     "id": "q38",
     "text": "log₁₀ 1000 = ？",
     "options": [
      "2",
      "3",
      "10",
      "100"
     ],
     "answer": 1,
     "star": 4,
     "subject": "數學",
     "explain": "10³=1000。"
    },
    {
     "id": "q41",
     "text": "sin 30° + cos 60° = ？",
     "options": [
      "0.5",
      "1",
      "√3",
      "√3 / 2"
     ],
     "answer": 1,
     "star": 5,
     "subject": "數學",
     "explain": "0.5 + 0.5 = 1。"
    },
    {
     "id": "q42",
     "text": "函數 f(x) = x³ 的導函數 f′(x) = ？",
     "options": [
      "x²",
      "3x",
      "3x²",
      "x³ / 3"
     ],
     "answer": 2,
     "star": 5,
     "subject": "數學",
     "explain": ""
    },
    {
     "id": "q45",
     "text": "從 1 到 100 之間，3 的倍數共有幾個？",
     "options": [
      "30",
      "33",
      "34",
      "35"
     ],
     "answer": 1,
     "star": 5,
     "subject": "數學",
     "explain": "⌊100÷3⌋=33。"
    },
    {
     "id": "q48",
     "text": "擲兩顆公正骰子，點數和為 7 的機率是？",
     "options": [
      "1/6",
      "1/12",
      "1/36",
      "7/36"
     ],
     "answer": 0,
     "star": 5,
     "subject": "數學",
     "explain": "6 種組合 / 36 = 1/6。"
    }
   ]
  }
 },
 "rooms": {
  "520001": {
   "code": "520001",
   "name": "一年級綜合擂台",
   "bankId": "bank_demo",
   "bankName": "綜合闖關題庫（示範）",
   "ownerId": "dev-teacher",
   "ownerName": "王老師",
   "createdAt": 1796518835715
  },
  "520002": {
   "code": "520002",
   "name": "數學道場",
   "bankId": "bank_math",
   "bankName": "數學特訓（示範）",
   "ownerId": "dev-teacher",
   "ownerName": "王老師",
   "createdAt": 1796518835715
  }
 }
};
