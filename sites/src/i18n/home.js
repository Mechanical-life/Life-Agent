// home 命名空间词典（15 语全集；en 为基准形状，zh/en 双基准，其余 13 语逐键对齐）。
// 由 T-27 词典层统一维护：页面代码只经 src/i18n.js 的 pick('home', lang) 取词，不在本文件外散写文案。
export default {
 "zh": {
  "title": "Bot Work · 框架在用户侧，数据归用户",
  "desc": "Bot Work 官网：下载框架包、用一个账号登录全线、试用自研模型公测、在官方商店购买数字商品并凭订单号查单。白皮书全文在本页。",
  "kicker": "Bot Work · 用户侧智能体框架",
  "h1": "框架在用户侧，<br>数据归用户。",
  "lede": "Bot Work 不把智能体养在平台的服务器里。它把运行时装进你自己的设备：模型、记忆与工具都在本地闭环，平台只做分发、更新与发现。",
  "ctaStart": "开始使用 →",
  "ctaPack": "下载框架包",
  "demoTag": "演示",
  "demoLive": "活卡演示",
  "demoPlaceholder": "给 Bot 派个小任务…",
  "demoSend": "派活",
  "demoNote": "交互演示：展示一次任务的执行流（计划 → 工具 → 审批 → 交付），不连接真实后端。",
  "matrixK": "站群地图",
  "matrixH": "一个品牌，全部入口",
  "matrix": [
   [
    "CHAT",
    "对话",
    "Agent 现在就能干活；自研模型已开放公测（AI 模式，带反馈入口）。与全线共用同一个 Bot Work 账号。",
    "chat"
   ],
   [
    "AUTH",
    "账号",
    "注册、登录与账号中心。一个 Bot Work 账号可以登录全部 Bot Work 站点。",
    "auth"
   ],
   [
    "BUTE",
    "节点包",
    "分发节点包的获取来源：下载、校验与安装。",
    "bute"
   ],
   [
    "HELP",
    "帮助",
    "帮助中心与在线客服。",
    "help"
   ],
   [
    "SHOP",
    "商店",
    "官方商店：数字商品在线购买；下单设 6 位查单密码，发货后凭订单号＋密码查单收货，不用登录。",
    "shop"
   ],
   [
    "MODULES",
    "自由模块",
    "主题扩散、滚动悬浮钮、分步 Sheet、玻璃着色四个可选模块，都在这一个页面里开关。",
    "modules"
   ]
  ],
  "sideWp": "白皮书",
  "sideEntries": "全部入口",
  "sideAnchors": [
   [
    "sites",
    "站群地图"
   ],
   [
    "stance",
    "立场"
   ],
   [
    "evidence",
    "证据"
   ],
   [
    "governance",
    "安全与治理"
   ],
   [
    "serial",
    "连载"
   ],
   [
    "timeline",
    "时间线"
   ]
  ],
  "stanceK": "白皮书 · 立场",
  "stanceH": "为什么把框架放到用户侧",
  "stanceP": "中心化托管的智能体把你的数据、记忆与工作流锁在别人的服务器上：平台停服或改规则，你这边就断。Bot Work 把运行时做进用户设备，平台只做分发、签名更新、账号与节点发现。治理是可替换的策略层：同一内核可装配治理全开的 Bot Work，也可装配自由度优先的姿态。",
  "arch": [
   [
    "边缘运行时",
    "装在用户设备上：本地模型接入、长程目标账本、自检修正循环、记忆核心与技能生长都在这一层闭环。"
   ],
   [
    "平台服务",
    "只做四件事：分发、签名更新、账号、节点发现。不存用户数据，不碰执行内容。"
   ],
   [
    "志愿者节点层",
    "先自有互借、后共享池：闲置设备以 Ed25519 设备身份配对入网，算力可借，边界可控。"
   ]
  ],
  "evK": "能得到什么",
  "evH": "对你有用的四件事",
  "evP": "不用先读懂技术细节，下面四件事打开就能用。",
  "evRows": [
   [
    "一个账号，全站通用",
    "对话、下载、商店共用一套账号，不用来回注册。"
   ],
   [
    "框架跑在你设备上",
    "Windows 优先，macOS 与 Linux 也能跑；模型可下到你自己的设备。"
   ],
   [
    "模型公测，可以反馈",
    "自研模型在 Chat 的 AI 侧公测，觉得不对就点反馈，好坏都收。"
   ],
   [
    "商店查单凭订单号",
    "下单时自设 6 位查单密码，游客凭订单号加密码就能查单。"
   ]
  ],
  "govK": "安全与治理",
  "govH": "边界写在系统里，不是写在宣传语里",
  "gov": [
   [
    "审批是一等公民",
    "工具按风险分级，高风险动作先出审批卡；审批语义只用大白话，不给用户看裸代码。"
   ],
   [
    "沙箱与验签",
    "技能与更新包强制验签，坏签名与版本回退攻击直接拒收；版本线只升不降。"
   ],
   [
    "两条红线",
    "评估标准永不由系统自改；权限边界永不由系统自改。这两条写进回归集，改一条，测试先红。"
   ],
   [
    "吊销即时生效",
    "设备配对一次性、双向确认；吊销无缓存窗口，立刻失效。"
   ]
  ],
  "serialK": "白皮书连载",
  "serialH": "System Card 式连载，一版一篇",
  "serial": [
   [
    "Vol. 1",
    "能力与边界",
    "框架今天能做的事：运行时地基、本地模型、目标账本与自检循环、设备配对、中继兜底与签名更新链——以及每一项的边界。",
    "本篇"
   ]
  ],
  "tlK": "时间线",
  "tlH": "里程碑",
  "tl": [
   [
    "2026-11-10",
    "Bot Work 立项",
    "用户侧框架定名 Bot Work（by Complay），二代框架升正主往用户侧演进。"
   ],
   [
    "2026-11-10",
    "框架包可用",
    "下载框架包、在自己的设备上跑起 Bot Work：本地模型、带自检的目标账本、设备配对与签名更新。"
   ],
   [
    "2026-11-11",
    "站点群正式上线",
    "账号、对话、官方商店与查单、帮助中心全部开放。"
   ]
  ],
  "endH": "把智能体装回你自己的设备",
  "endP": "注册一个 Bot Work 账号，或者先把节点包装下来跑一圈。",
  "demoSteps": [
   [
    "收到任务",
    "解析目标与边界，生成执行计划"
   ],
   [
    "调用工具",
    "在沙箱中读取文件、运行检查"
   ],
   [
    "等待审批",
    "高风险动作先出审批卡，获准才继续"
   ],
   [
    "交付结果",
    "产出自检通过，结果与轨迹一并留存"
   ]
  ],
  "demoFallbackTask": "给 Bot 派个小任务",
  "demoDefaultTask": "帮我检查这个项目的测试为什么失败"
 },
 "en": {
  "title": "Bot Work · The framework runs on your side. Your data stays yours.",
  "desc": "Bot Work home: download the framework package, sign in everywhere with one account, try the model beta, and buy digital goods in the official store with order tracking. The full whitepaper is on this page.",
  "kicker": "Bot Work · A user-side agent framework",
  "h1": "The framework runs on your side.<br>Your data stays yours.",
  "lede": "Bot Work does not keep agents on platform servers. The runtime installs onto your own devices — models, memory and tools close the loop locally. The platform only distributes, updates and discovers.",
  "ctaStart": "Get started →",
  "ctaPack": "Get the framework package",
  "demoTag": "Demo",
  "demoLive": "Live card demo",
  "demoPlaceholder": "Give the Bot a small task…",
  "demoSend": "Run",
  "demoNote": "Interactive demo: shows one task flow (plan → tools → approval → delivery). Not connected to a live backend.",
  "matrixK": "Site map",
  "matrixH": "One brand, every entrance",
  "matrix": [
   [
    "CHAT",
    "Chat",
    "Agent gets work done today; our own model is in public beta (AI mode, with feedback). One Bot Work account across all sites.",
    "chat"
   ],
   [
    "AUTH",
    "Account",
    "Sign-up, sign-in and account center. One Bot Work account signs you in to every Bot Work site.",
    "auth"
   ],
   [
    "BUTE",
    "Node Pack",
    "Where node packs are distributed: download, verify, install.",
    "bute"
   ],
   [
    "HELP",
    "Help",
    "Help center and support.",
    "help"
   ],
   [
    "SHOP",
    "Shop",
    "The official store: buy digital goods online; set a 6-digit lookup password at checkout and track/receive orders with it — no sign-in needed.",
    "shop"
   ],
   [
    "MODULES",
    "Free modules",
    "Four optional modules — theme spread, the scroll button, stepped sheets and glass tint — switched on one page.",
    "modules"
   ]
  ],
  "sideWp": "Whitepaper",
  "sideEntries": "All entrances",
  "sideAnchors": [
   [
    "sites",
    "Site map"
   ],
   [
    "stance",
    "Position"
   ],
   [
    "evidence",
    "Evidence"
   ],
   [
    "governance",
    "Safety & governance"
   ],
   [
    "serial",
    "Series"
   ],
   [
    "timeline",
    "Timeline"
   ]
  ],
  "stanceK": "Whitepaper · Position",
  "stanceH": "Why the framework belongs on the user side",
  "stanceP": "Hosted agents lock your data, memory and workflows on someone else’s servers: a shutdown or rule change cuts you off. Bot Work puts the runtime on user devices; the platform only distributes, ships signed updates, and handles accounts and node discovery. Governance is a replaceable policy layer, so one kernel can assemble into a fully governed Bot Work or a freedom-first posture.",
  "arch": [
   [
    "Edge runtime",
    "On your devices: local model access, a long-horizon goal ledger, a self-check/correction loop, a memory core and growing skills — all closed locally."
   ],
   [
    "Platform services",
    "Only four jobs: distribution, signed updates, accounts, node discovery. It stores no user data and touches no execution content."
   ],
   [
    "Volunteer node layer",
    "Mutual lending first, a shared pool later: idle devices pair in with Ed25519 device identities. Compute can be borrowed; boundaries stay enforceable."
   ]
  ],
  "evK": "What you get",
  "evH": "Four things that are useful to you",
  "evP": "No technical background needed — these four work as soon as you open them.",
  "evRows": [
   [
    "One account for the whole site",
    "Chat, downloads and the store share one account — no signing up twice."
   ],
   [
    "The framework runs on your device",
    "Windows first, macOS and Linux too; models download straight to your own device."
   ],
   [
    "Model beta, with feedback",
    "Our own model is in public beta on the AI side of Chat. If something looks off, send feedback — good or bad, we take it."
   ],
   [
    "Track store orders by order number",
    "Set a 6-digit lookup password at checkout; guests track orders with the order number plus that password."
   ]
  ],
  "govK": "Safety & governance",
  "govH": "Boundaries live in the system, not in the slogans",
  "gov": [
   [
    "Approval is a first-class citizen",
    "Tools are risk-graded; high-risk actions raise an approval card first, worded in plain language — never raw code."
   ],
   [
    "Sandbox & signature checks",
    "Skills and update packs are signature-verified; bad signatures and version-rollback attacks are refused. Versions only move up."
   ],
   [
    "Two red lines",
    "The eval standard is never rewritten by the system itself; permission boundaries are never rewritten by the system itself. Both are pinned by the regression set — change one and tests go red first."
   ],
   [
    "Revocation is instant",
    "Device pairing is single-use and mutually confirmed; revocation has no cache window and takes effect immediately."
   ]
  ],
  "serialK": "Whitepaper series",
  "serialH": "System-Card style, one volume per release",
  "serial": [
   [
    "Vol. 1",
    "Capabilities and boundaries",
    "What the framework does today: the runtime foundation, local models, the goal ledger with its self-check loop, device pairing, relay fallback and the signed update chain — and the boundary of each.",
    "This volume"
   ]
  ],
  "tlK": "Timeline",
  "tlH": "Milestones",
  "tl": [
   [
    "2026-11-10",
    "Bot Work founded",
    "The user-side framework is named Bot Work (by Complay); the second-generation framework becomes the main line and evolves toward the user side."
   ],
   [
    "2026-11-10",
    "Framework package ready",
    "Download the package and run Bot Work on your own device: local models, the goal ledger with self-check, device pairing and signed updates."
   ],
   [
    "2026-11-11",
    "Full site launch",
    "Accounts, chat, the official store with order tracking and help are all open."
   ]
  ],
  "endH": "Put the agent back on your own device",
  "endP": "Create a Bot Work account, or download the node pack and take it for a spin.",
  "demoSteps": [
   [
    "Task received",
    "Parse the goal and boundaries, build an execution plan"
   ],
   [
    "Call tools",
    "Read files and run checks inside the sandbox"
   ],
   [
    "Await approval",
    "High-risk actions raise an approval card first — nothing runs without your OK"
   ],
   [
    "Deliver result",
    "Output passes self-check; the result and its trace are kept"
   ]
  ],
  "demoFallbackTask": "Give the Bot a small task",
  "demoDefaultTask": "Help me check why this project’s tests are failing"
 },
 "tw": {
  "title": "Bot Work · 框架在你這一側運作。資料歸你所有。",
  "desc": "Bot Work 首頁：下載框架包、用一個帳號登入全線、試用自研模型公測、在官方商店購買數位商品並憑訂單編號查單。白皮書全文在本頁。",
  "kicker": "Bot Work · 使用者端智慧代理框架",
  "h1": "框架在你這一側運作。<br>資料歸你所有。",
  "lede": "Bot Work 不會把智慧代理養在平台伺服器上。執行環境會安裝到你自己的裝置上 — 模型、記憶與工具都在本機完成閉環。平台只負責發佈、更新與探索。",
  "ctaStart": "開始使用 →",
  "ctaPack": "取得框架包",
  "demoTag": "示範",
  "demoLive": "即時卡片示範",
  "demoPlaceholder": "給 Bot 一個小任務…",
  "demoSend": "執行",
  "demoNote": "互動示範：展示一次任務流程（規劃 → 工具 → 核准 → 交付）。未連接至實際後端。",
  "matrixK": "站點地圖",
  "matrixH": "一個品牌，全部入口",
  "matrix": [
   [
    "CHAT",
    "對話",
    "Agent 現在就能完成工作；我們自研的模型正在公開測試中（AI 模式，附意見回饋）。全站共用一個 Bot Work 帳號。",
    "chat"
   ],
   [
    "AUTH",
    "帳號",
    "註冊、登入與帳號中心。一個 Bot Work 帳號可以登入全部 Bot Work 站點。",
    "auth"
   ],
   [
    "BUTE",
    "節點包",
    "節點包的發佈來源：下載、驗證、安裝。",
    "bute"
   ],
   [
    "HELP",
    "幫助",
    "幫助中心與支援。",
    "help"
   ],
   [
    "SHOP",
    "商店",
    "官方商店：線上購買數位商品；結帳時設定一組 6 位數查單密碼，即可憑此追蹤／領取訂單 — 無需登入。",
    "shop"
   ],
   [
    "MODULES",
    "自由模組",
    "主題擴散、捲動懸浮鈕、分步 Sheet、玻璃著色四個可選模組，都在這一個頁面裡開關。",
    "modules"
   ]
  ],
  "sideWp": "白皮書",
  "sideEntries": "全部入口",
  "sideAnchors": [
   [
    "sites",
    "站點地圖"
   ],
   [
    "stance",
    "立場"
   ],
   [
    "evidence",
    "證據"
   ],
   [
    "governance",
    "安全與治理"
   ],
   [
    "serial",
    "系列"
   ],
   [
    "timeline",
    "時間軸"
   ]
  ],
  "stanceK": "白皮書 · 立場",
  "stanceH": "為什麼框架應該放在使用者端",
  "stanceP": "託管式智慧代理會把你的資料、記憶與工作流程鎖在別人的伺服器上：一旦停服或規則變更，你就會被切斷。Bot Work 將執行環境放在使用者裝置上；平台只負責發佈、提供簽章更新，以及處理帳號與節點探索。治理是可替換的政策層，因此同一個核心既可組裝成治理完整的 Bot Work，也可組裝成自由優先的形態。",
  "arch": [
   [
    "邊緣執行環境",
    "在你的裝置上：本機模型存取、長程目標帳本、自檢／修正迴圈、記憶核心與持續成長的技能 — 全部在本機完成閉環。"
   ],
   [
    "平台服務",
    "只做四件事：分發、簽章更新、帳號、節點探索。不存使用者資料，不碰執行內容。"
   ],
   [
    "志願者節點層",
    "先互相借用，之後再共享池：閒置裝置以 Ed25519 裝置身分配對加入。運算力可以借用；邊界仍可強制執行。"
   ]
  ],
  "evK": "能得到什麼",
  "evH": "對你有用的四件事",
  "evP": "不用先讀懂技術細節，下面四件事打開就能用。",
  "evRows": [
   [
    "一個帳號，全站通用",
    "對話、下載、商店共用一個帳號，不用來回註冊。"
   ],
   [
    "框架跑在你裝置上",
    "Windows 優先，macOS 與 Linux 也能跑；模型可下載到你自己的裝置。"
   ],
   [
    "模型公開測試，可以回饋",
    "自研模型在 Chat 的 AI 側公開測試，覺得不對就點回饋，好壞都收。"
   ],
   [
    "商店查單憑訂單號",
    "下單時自設 6 位查單密碼，訪客憑訂單號加密碼就能查單。"
   ]
  ],
  "govK": "安全與治理",
  "govH": "邊界存在於系統之中，不在口號裡",
  "gov": [
   [
    "核准是一等公民",
    "工具依風險分級；高風險動作會先跳出核准卡，並以淺白語言說明 — 絕不顯示原始程式碼。"
   ],
   [
    "沙箱與簽章檢查",
    "技能與更新包都經過簽章驗證；簽章不良與版本復原攻擊都會被拒絕。版本只能往上升級。"
   ],
   [
    "兩條紅線",
    "評估標準絕不由系統自行改寫；權限邊界絕不由系統自行改寫。兩者都由迴歸集鎖定 — 一旦變更，測試會先變紅。"
   ],
   [
    "撤銷立即生效",
    "裝置配對為單次使用且需雙方確認；撤銷沒有快取空窗期，立即生效。"
   ]
  ],
  "serialK": "白皮書系列",
  "serialH": "System-Card 風格，每個版本一冊",
  "serial": [
   [
    "Vol. 1",
    "能力與邊界",
    "框架今天能做的事：執行環境地基、本地模型、目標帳本與自檢循環、裝置配對、中繼兜底與簽章更新鏈——以及每一項的邊界。",
    "本冊"
   ]
  ],
  "tlK": "時間軸",
  "tlH": "里程碑",
  "tl": [
   [
    "2026-11-10",
    "Bot Work 成立",
    "使用者端框架定名為 Bot Work（by Complay）；第二代框架成為主線，並朝使用者端演進。"
   ],
   [
    "2026-11-10",
    "框架包可用",
    "下載框架包、在自己的裝置上跑起 Bot Work：本地模型、帶自檢的目標帳本、裝置配對與簽章更新。"
   ],
   [
    "2026-11-11",
    "站點群正式上線",
    "帳號、對話、官方商店與查單、幫助中心全部開放。"
   ]
  ],
  "endH": "把智慧代理裝回你自己的裝置",
  "endP": "建立一個 Bot Work 帳號，或下載節點包來試用看看。",
  "demoSteps": [
   [
    "已收到任務",
    "解析目標與邊界，建立執行計畫"
   ],
   [
    "呼叫工具",
    "在沙箱內讀取檔案並執行檢查"
   ],
   [
    "等待核准",
    "高風險動作會先跳出核准卡 — 未經你同意，什麼都不執行"
   ],
   [
    "交付結果",
    "產出通過自檢；結果與其軌跡都會保留"
   ]
  ],
  "demoFallbackTask": "給 Bot 一個小任務",
  "demoDefaultTask": "幫我檢查這個專案的測試為什麼失敗"
 },
 "ja": {
  "title": "Bot Work · フレームワークはあなたの側で動作します。データはあなたのものです。",
  "desc": "Bot Work ホーム：フレームワークパッケージのダウンロード、1つのアカウントで全サイトにログイン、モデルベータの試用、注文照会つき公式ストアでの購入ができます。ホワイトペーパー全文はこのページにあります。",
  "kicker": "Bot Work · ユーザー側エージェントフレームワーク",
  "h1": "フレームワークはあなたの側で動作します。<br>データはあなたのものです。",
  "lede": "Bot Work はエージェントをプラットフォームのサーバーに置きません。ランタイムはあなた自身のデバイスにインストールされ、モデル、メモリ、ツールがローカルで完結します。プラットフォームは配布、更新、発見のみを行います。",
  "ctaStart": "始める →",
  "ctaPack": "フレームワークパッケージを入手",
  "demoTag": "デモ",
  "demoLive": "ライブカードデモ",
  "demoPlaceholder": "Bot に小さなタスクを与えてください…",
  "demoSend": "実行",
  "demoNote": "インタラクティブデモ：1つのタスクフロー（計画 → ツール → 承認 → 納品）を表示します。実際のバックエンドには接続されていません。",
  "matrixK": "サイトマップ",
  "matrixH": "1つのブランド、すべての入口",
  "matrix": [
   [
    "CHAT",
    "チャット",
    "Agent は今日から仕事をこなせます。自社モデルは公開ベータ中です（AI モード、フィードバック付き）。全サイトで1つの Bot Work アカウントを使用します。",
    "chat"
   ],
   [
    "AUTH",
    "アカウント",
    "登録、ログイン、アカウントセンター。1つの Bot Work アカウントで、すべての Bot Work サイトにログインできます。",
    "auth"
   ],
   [
    "BUTE",
    "ノードパック",
    "ノードパックの配布場所：ダウンロード、検証、インストール。",
    "bute"
   ],
   [
    "HELP",
    "ヘルプ",
    "ヘルプセンターとサポート。",
    "help"
   ],
   [
    "SHOP",
    "ショップ",
    "公式ストア：デジタル商品をオンラインで購入できます。購入時に6桁の照会パスワードを設定し、ログインなしで注文の追跡と受け取りができます。",
    "shop"
   ],
   [
    "MODULES",
    "フリーモジュール",
    "テーマ拡散、スクロールボタン、ステップ式シート、ガラス着色の4つの任意モジュールを、この1ページで切り替えます。",
    "modules"
   ]
  ],
  "sideWp": "ホワイトペーパー",
  "sideEntries": "すべての入口",
  "sideAnchors": [
   [
    "sites",
    "サイトマップ"
   ],
   [
    "stance",
    "立場"
   ],
   [
    "evidence",
    "根拠"
   ],
   [
    "governance",
    "安全性とガバナンス"
   ],
   [
    "serial",
    "シリーズ"
   ],
   [
    "timeline",
    "タイムライン"
   ]
  ],
  "stanceK": "ホワイトペーパー · 立場",
  "stanceH": "フレームワークがユーザー側に属すべき理由",
  "stanceP": "ホスト型エージェントは、あなたのデータ、メモリ、ワークフローを他人のサーバーに閉じ込めます。サービス停止やルール変更で利用できなくなります。Bot Work はランタイムをユーザーのデバイスに置き、プラットフォームは配布、署名付き更新、アカウント、ノード発見のみを行います。ガバナンスは交換可能なポリシー層であり、1つのカーネルから、完全に統治された Bot Work にも、自由を優先する形態にも組み立てられます。",
  "arch": [
   [
    "エッジランタイム",
    "あなたのデバイス上：ローカルモデルへのアクセス、長期目標台帳、自己チェック／修正ループ、メモリコア、成長するスキル — すべてローカルで完結します。"
   ],
   [
    "プラットフォームサービス",
    "仕事は4つだけです：配布、署名付き更新、アカウント、ノード発見。ユーザーデータを保存せず、実行内容にも触れません。"
   ],
   [
    "ボランティアノード層",
    "まず相互貸借、後に共有プール：アイドル状態のデバイスが Ed25519 デバイス ID で参加します。計算資源は借りられますが、境界は強制できます。"
   ]
  ],
  "evK": "得られるもの",
  "evH": "あなたに役立つ4つのこと",
  "evP": "技術的な知識は不要です。下の4つは、開けばすぐに使えます。",
  "evRows": [
   [
    "1つのアカウントで全サイト共通",
    "チャット、ダウンロード、ストアは1つのアカウントで使えます。登録し直す必要はありません。"
   ],
   [
    "フレームワークはあなたのデバイスで動作",
    "Windows が最優先で、macOS と Linux にも対応。モデルは自分のデバイスに直接ダウンロードできます。"
   ],
   [
    "モデル公開ベータ、フィードバック歓迎",
    "自社モデルは Chat の AI 側で公開ベータ中です。おかしいと思ったらフィードバックを。良い点も悪い点も受け取ります。"
   ],
   [
    "注文は注文番号で照会",
    "購入時に6桁の照会パスワードを設定すれば、ログインなしで注文番号とパスワードで注文を照会できます。"
   ]
  ],
  "govK": "安全性とガバナンス",
  "govH": "境界はスローガンではなく、システムの中にあります",
  "gov": [
   [
    "承認は一級市民です",
    "ツールはリスク別に分類され、高リスクな操作ではまず平易な言葉で書かれた承認カードが表示されます。生のコードは決して表示しません。"
   ],
   [
    "サンドボックスと署名検証",
    "スキルと更新パックは署名検証されます。不正な署名やバージョンロールバック攻撃は拒否されます。バージョンは上がるだけです。"
   ],
   [
    "2つのレッドライン",
    "評価基準がシステム自体によって書き換えられることは決してありません。権限境界がシステム自体によって書き換えられることも決してありません。どちらも回帰セットで固定されており、変更すればテストが先に赤くなります。"
   ],
   [
    "失効は即時です",
    "デバイスペアリングは単回使用で相互確認が必要です。失効にキャッシュ期間はなく、直ちに効力を発します。"
   ]
  ],
  "serialK": "ホワイトペーパーシリーズ",
  "serialH": "System-Card 形式、リリースごとに1巻",
  "serial": [
   [
    "Vol. 1",
    "能力と境界",
    "フレームワークが今日できること：ランタイム基盤、ローカルモデル、自己チェックループを持つ目標台帳、デバイスペアリング、中継フォールバックと署名付き更新チェーン——そしてそれぞれの境界。",
    "本巻"
   ]
  ],
  "tlK": "タイムライン",
  "tlH": "マイルストーン",
  "tl": [
   [
    "2026-11-10",
    "Bot Work 設立",
    "ユーザー側フレームワークは Bot Work（by Complay）と名付けられました。第2世代フレームワークが主軸となり、ユーザー側へ進化します。"
   ],
   [
    "2026-11-10",
    "フレームワークパッケージ提供開始",
    "パッケージをダウンロードして自分のデバイスで Bot Work を実行：ローカルモデル、自己チェック付き目標台帳、デバイスペアリング、署名付き更新。"
   ],
   [
    "2026-11-11",
    "サイト群正式公開",
    "アカウント、チャット、注文照会つき公式ストア、ヘルプがすべて公開。"
   ]
  ],
  "endH": "エージェントをあなた自身のデバイスに戻しましょう",
  "endP": "Bot Work アカウントを作成するか、ノードパックをダウンロードして試してみてください。",
  "demoSteps": [
   [
    "タスク受信",
    "目標と境界を解析し、実行計画を構築します"
   ],
   [
    "ツールを呼び出す",
    "サンドボックス内でファイルを読み取り、チェックを実行します"
   ],
   [
    "承認待ち",
    "高リスクな操作ではまず承認カードが表示されます。あなたの許可なしには何も実行されません"
   ],
   [
    "結果を納品",
    "出力が自己チェックを通過し、結果とその履歴が保持されます"
   ]
  ],
  "demoFallbackTask": "Bot に小さなタスクを与えてください",
  "demoDefaultTask": "このプロジェクトのテストが失敗する理由を調べてください"
 },
 "ko": {
  "title": "Bot Work · 프레임워크는 사용자 측에서 실행됩니다. 데이터는 온전히 여러분의 것입니다.",
  "desc": "Bot Work 홈페이지: 프레임워크 패키지 다운로드, 하나의 계정으로 모든 사이트 로그인, 모델 베타 체험, 주문 조회가 가능한 공식 스토어 구매를 제공합니다. 백서 전문은 이 페이지에 있습니다.",
  "kicker": "Bot Work · 사용자 측 에이전트 프레임워크",
  "h1": "프레임워크는 사용자 측에서 실행됩니다.<br>데이터는 온전히 여러분의 것입니다.",
  "lede": "Bot Work는 에이전트를 플랫폼 서버에 보관하지 않습니다. 런타임은 여러분의 기기에 설치되며, 모델, 메모리, 도구가 로컬에서 완결됩니다. 플랫폼은 배포, 업데이트, 탐색만을 담당합니다.",
  "ctaStart": "시작하기 →",
  "ctaPack": "프레임워크 패키지 받기",
  "demoTag": "데모",
  "demoLive": "라이브 카드 데모",
  "demoPlaceholder": "Bot에게 작은 작업을 맡겨 보세요…",
  "demoSend": "실행",
  "demoNote": "인터랙티브 데모: 하나의 작업 흐름(계획 → 도구 → 승인 → 전달)을 보여줍니다. 실제 백엔드에 연결되어 있지 않습니다.",
  "matrixK": "사이트 맵",
  "matrixH": "하나의 브랜드, 모든 입구",
  "matrix": [
   [
    "CHAT",
    "채팅",
    "Agent가 오늘 바로 작업을 수행합니다. 자체 모델은 공개 베타(AI 모드, 피드백 제공) 중입니다. 모든 사이트에서 하나의 Bot Work 계정을 사용합니다.",
    "chat"
   ],
   [
    "AUTH",
    "계정",
    "회원가입, 로그인 및 계정 센터입니다. 하나의 Bot Work 계정으로 모든 Bot Work 사이트에 로그인할 수 있습니다.",
    "auth"
   ],
   [
    "BUTE",
    "노드 패키지",
    "노드 패키지가 배포되는 곳입니다: 다운로드, 검증, 설치를 지원합니다.",
    "bute"
   ],
   [
    "HELP",
    "도움말",
    "도움말 센터 및 고객 지원입니다.",
    "help"
   ],
   [
    "SHOP",
    "상점",
    "공식 스토어: 디지털 상품을 온라인으로 구매할 수 있습니다. 결제 시 6자리 조회 비밀번호를 설정하면 로그인 없이 주문을 조회하고 수령할 수 있습니다.",
    "shop"
   ],
   [
    "MODULES",
    "자유 모듈",
    "테마 확산, 스크롤 버튼, 단계별 시트, 유리 색상 등 4개의 선택 모듈을 이 한 페이지에서 켜고 끕니다.",
    "modules"
   ]
  ],
  "sideWp": "백서",
  "sideEntries": "모든 입구",
  "sideAnchors": [
   [
    "sites",
    "사이트 맵"
   ],
   [
    "stance",
    "입장"
   ],
   [
    "evidence",
    "근거"
   ],
   [
    "governance",
    "안전 및 거버넌스"
   ],
   [
    "serial",
    "시리즈"
   ],
   [
    "timeline",
    "타임라인"
   ]
  ],
  "stanceK": "백서 · 입장",
  "stanceH": "프레임워크가 사용자 측에 있어야 하는 이유",
  "stanceP": "호스팅형 에이전트는 여러분의 데이터, 메모리, 워크플로를 타인의 서버에 가두어 둡니다. 서비스가 종료되거나 규칙이 바뀌면 접근이 끊깁니다. Bot Work는 런타임을 사용자 기기에 두며, 플랫폼은 배포, 서명된 업데이트 제공, 계정 및 노드 탐색만을 담당합니다. 거버넌스는 교체 가능한 정책 계층이므로, 하나의 커널로 완전히 관리되는 Bot Work 자세와 자유를 우선하는 자세를 모두 구성할 수 있습니다.",
  "arch": [
   [
    "엣지 런타임",
    "여러분의 기기에서 실행됩니다: 로컬 모델 연동, 장기 목표 원장, 자가 점검/수정 루프, 메모리 코어, 성장하는 스킬이 모두 로컬에서 완결됩니다."
   ],
   [
    "플랫폼 서비스",
    "네 가지 역할만 수행합니다: 배포, 서명된 업데이트, 계정, 노드 탐색. 사용자 데이터를 저장하지 않으며 실행 내용에 관여하지 않습니다."
   ],
   [
    "자원봉사 노드 계층",
    "먼저 상호 대여, 이후에는 공유 풀로 확장합니다: 유휴 기기가 Ed25519 기기 신원으로 페어링됩니다. 연산 자원은 빌릴 수 있으나 경계는 엄격히 유지됩니다."
   ]
  ],
  "evK": "얻을 수 있는 것",
  "evH": "당신에게 유용한 네 가지",
  "evP": "기술적인 배경 지식은 필요 없습니다. 아래 네 가지는 열자마자 바로 쓸 수 있습니다.",
  "evRows": [
   [
    "하나의 계정으로 전 사이트 이용",
    "채팅, 다운로드, 상점이 하나의 계정을 공유합니다. 다시 가입할 필요가 없습니다."
   ],
   [
    "프레임워크는 여러분의 기기에서 실행",
    "Windows 우선, macOS와 Linux도 지원합니다. 모델은 여러분의 기기에 바로 다운로드됩니다."
   ],
   [
    "모델 공개 베타, 피드백 환영",
    "자체 모델이 Chat의 AI 쪽에서 공개 베타 중입니다. 이상하다고 느껴지면 피드백을 보내 주세요. 좋든 나쁘든 모두 받습니다."
   ],
   [
    "주문 번호로 상점 주문 조회",
    "결제 시 6자리 조회 비밀번호를 설정하면 로그인 없이 주문 번호와 비밀번호로 주문을 조회할 수 있습니다."
   ]
  ],
  "govK": "안전 및 거버넌스",
  "govH": "경계는 구호가 아닌 시스템에 있습니다",
  "gov": [
   [
    "승인은 일급 시민입니다",
    "도구는 위험 등급으로 분류됩니다. 고위험 작업은 먼저 승인 카드를 띄우며, 쉬운 언어로 설명합니다. 원시 코드를 그대로 보여주지 않습니다."
   ],
   [
    "샌드박스 및 서명 검증",
    "스킬과 업데이트 패키지는 서명 검증을 거칩니다. 잘못된 서명과 버전 롤백 공격은 거부됩니다. 버전은 오직 상향만 가능합니다."
   ],
   [
    "두 가지 레드라인",
    "평가 기준은 시스템 스스로 다시 쓰지 않습니다. 권한 경계 역시 시스템 스스로 다시 쓰지 않습니다. 두 가지 모두 회귀 세트로 고정되어 있어, 하나라도 변경하면 테스트가 먼저 실패합니다."
   ],
   [
    "해지는 즉시 적용됩니다",
    "기기 페어링은 일회용이며 상호 확인을 거칩니다. 해지에는 캐시 기간이 없으며 즉시 적용됩니다."
   ]
  ],
  "serialK": "백서 시리즈",
  "serialH": "System-Card 스타일, 릴리스마다 한 권",
  "serial": [
   [
    "Vol. 1",
    "역량과 경계",
    "프레임워크가 오늘 할 수 있는 일: 런타임 기반, 로컬 모델, 자가 점검 루프를 갖춘 목표 원장, 기기 페어링, 릴레이 폴백, 서명된 업데이트 체인 — 그리고 각각의 경계.",
    "이번 권"
   ]
  ],
  "tlK": "타임라인",
  "tlH": "마일스톤",
  "tl": [
   [
    "2026-11-10",
    "Bot Work 설립",
    "사용자 측 프레임워크의 이름이 Bot Work(by Complay)로 정해졌습니다. 2세대 프레임워크가 주류가 되어 사용자 측으로 진화합니다."
   ],
   [
    "2026-11-10",
    "프레임워크 패키지 사용 가능",
    "패키지를 다운로드해 내 기기에서 Bot Work 실행: 로컬 모델, 자가 점검 목표 원장, 기기 페어링, 서명된 업데이트."
   ],
   [
    "2026-11-11",
    "사이트 그룹 정식 오픈",
    "계정, 채팅, 주문 조회가 가능한 공식 스토어, 도움말이 모두 열렸습니다."
   ]
  ],
  "endH": "에이전트를 여러분의 기기로 되돌리세요",
  "endP": "Bot Work 계정을 만들거나, 노드 패키지를 다운로드해 직접 사용해 보세요.",
  "demoSteps": [
   [
    "작업 수신됨",
    "목표와 경계를 분석하고 실행 계획을 수립합니다"
   ],
   [
    "도구 호출",
    "샌드박스 안에서 파일을 읽고 검사를 실행합니다"
   ],
   [
    "승인 대기 중",
    "고위험 작업은 먼저 승인 카드를 띄웁니다 — 여러분의 승인 없이는 실행되지 않습니다"
   ],
   [
    "결과 전달",
    "결과가 자가 점검을 통과하면 결과와 실행 기록이 보관됩니다"
   ]
  ],
  "demoFallbackTask": "Bot에게 작은 작업을 맡겨 보세요",
  "demoDefaultTask": "이 프로젝트의 테스트가 실패하는 이유를 확인해 주세요"
 },
 "es": {
  "title": "Bot Work · El marco se ejecuta en tu lado. Tus datos siguen siendo tuyos.",
  "desc": "Inicio de Bot Work: descarga el paquete marco, inicia sesión en todas partes con una cuenta, prueba la beta del modelo y compra productos digitales en la tienda oficial con seguimiento de pedidos. El documento técnico completo está en esta página.",
  "kicker": "Bot Work · Un marco de agente del lado del usuario",
  "h1": "El marco se ejecuta en tu lado.<br>Tus datos siguen siendo tuyos.",
  "lede": "Bot Work no mantiene agentes en los servidores de la plataforma. El entorno de ejecución se instala en tus propios dispositivos: los modelos, la memoria y las herramientas cierran el ciclo localmente. La plataforma solo distribuye, actualiza y descubre.",
  "ctaStart": "Empezar →",
  "ctaPack": "Obtener el paquete marco",
  "demoTag": "Demostración",
  "demoLive": "Demostración de tarjeta en vivo",
  "demoPlaceholder": "Asigna una pequeña tarea al Bot…",
  "demoSend": "Ejecutar",
  "demoNote": "Demostración interactiva: muestra un flujo de tarea (plan → herramientas → aprobación → entrega). No está conectada a un backend real.",
  "matrixK": "Mapa del sitio",
  "matrixH": "Una marca, todas las entradas",
  "matrix": [
   [
    "CHAT",
    "Chat",
    "El Agent realiza trabajo hoy; nuestro propio modelo está en beta pública (modo AI, con comentarios). Una cuenta de Bot Work para todos los sitios.",
    "chat"
   ],
   [
    "AUTH",
    "Cuenta",
    "Registro, inicio de sesión y centro de cuenta. Una cuenta de Bot Work te da acceso a todos los sitios de Bot Work.",
    "auth"
   ],
   [
    "BUTE",
    "Paquete de nodo",
    "Dónde se distribuyen los paquetes de nodo: descargar, verificar, instalar.",
    "bute"
   ],
   [
    "HELP",
    "Ayuda",
    "Centro de ayuda y soporte.",
    "help"
   ],
   [
    "SHOP",
    "Tienda",
    "La tienda oficial: compra productos digitales en línea; define una contraseña de consulta de 6 dígitos al pagar y sigue/recibe pedidos con ella — sin necesidad de iniciar sesión.",
    "shop"
   ],
   [
    "MODULES",
    "Módulos libres",
    "Cuatro módulos opcionales — difusión del tema, botón de desplazamiento, hojas por pasos y tinte de cristal — en una sola página.",
    "modules"
   ]
  ],
  "sideWp": "Documento técnico",
  "sideEntries": "Todas las entradas",
  "sideAnchors": [
   [
    "sites",
    "Mapa del sitio"
   ],
   [
    "stance",
    "Posición"
   ],
   [
    "evidence",
    "Evidencia"
   ],
   [
    "governance",
    "Seguridad y gobernanza"
   ],
   [
    "serial",
    "Serie"
   ],
   [
    "timeline",
    "Cronología"
   ]
  ],
  "stanceK": "Documento técnico · Posición",
  "stanceH": "Por qué el marco pertenece al lado del usuario",
  "stanceP": "Los agentes alojados bloquean tus datos, memoria y flujos de trabajo en servidores de otra persona: un cierre o un cambio de reglas te deja fuera. Bot Work coloca el entorno de ejecución en los dispositivos del usuario; la plataforma solo distribuye, envía actualizaciones firmadas y gestiona cuentas y descubrimiento de nodos. La gobernanza es una capa de políticas reemplazable, por lo que un mismo núcleo puede ensamblarse como un Bot Work totalmente gobernado o como una postura que prioriza la libertad.",
  "arch": [
   [
    "Entorno de ejecución en el borde",
    "En tus dispositivos: acceso a modelos locales, un registro de objetivos a largo plazo, un bucle de autocomprobación/corrección, un núcleo de memoria y habilidades en crecimiento — todo cerrado localmente."
   ],
   [
    "Servicios de plataforma",
    "Solo cuatro trabajos: distribución, actualizaciones firmadas, cuentas y descubrimiento de nodos. No almacena datos de usuario y no toca el contenido de ejecución."
   ],
   [
    "Capa de nodos voluntarios",
    "Primero préstamo mutuo, después un fondo compartido: los dispositivos inactivos se emparejan con identidades de dispositivo Ed25519. La capacidad de cómputo puede prestarse; los límites siguen siendo aplicables."
   ]
  ],
  "evK": "Lo que obtienes",
  "evH": "Cuatro cosas útiles para ti",
  "evP": "No necesitas saber de tecnología: estas cuatro cosas funcionan en cuanto las abres.",
  "evRows": [
   [
    "Una cuenta para todo el sitio",
    "Chat, descargas y tienda comparten una cuenta: no hace falta registrarse dos veces."
   ],
   [
    "El marco se ejecuta en tu dispositivo",
    "Windows primero, macOS y Linux también; los modelos se descargan directamente en tu propio dispositivo."
   ],
   [
    "Modelo en beta pública, con comentarios",
    "Nuestro propio modelo está en beta pública en el lado AI de Chat. Si algo no te cuadra, envía comentarios: los aceptamos todos, buenos y malos."
   ],
   [
    "Consulta los pedidos de la tienda por número de pedido",
    "Define una contraseña de consulta de 6 dígitos al pagar; los invitados consultan pedidos con el número de pedido más esa contraseña."
   ]
  ],
  "govK": "Seguridad y gobernanza",
  "govH": "Los límites viven en el sistema, no en los eslóganes",
  "gov": [
   [
    "La aprobación es ciudadana de primera clase",
    "Las herramientas están clasificadas por riesgo; las acciones de alto riesgo presentan primero una tarjeta de aprobación, redactada en lenguaje sencillo — nunca código sin formato."
   ],
   [
    "Sandbox y comprobaciones de firma",
    "Las habilidades y los paquetes de actualización se verifican por firma; las firmas incorrectas y los ataques de reversión de versión se rechazan. Las versiones solo suben."
   ],
   [
    "Dos líneas rojas",
    "El estándar de evaluación nunca lo reescribe el propio sistema; los límites de permisos nunca los reescribe el propio sistema. Ambos están fijados por el conjunto de regresión: cambia uno y las pruebas se ponen en rojo primero."
   ],
   [
    "La revocación es instantánea",
    "El emparejamiento de dispositivos es de un solo uso y con confirmación mutua; la revocación no tiene ventana de caché y surte efecto de inmediato."
   ]
  ],
  "serialK": "Serie del documento técnico",
  "serialH": "Estilo System-Card, un volumen por versión",
  "serial": [
   [
    "Vol. 1",
    "Capacidades y límites",
    "Lo que el marco hace hoy: la base del entorno de ejecución, modelos locales, el registro de objetivos con su bucle de autocomprobación, el emparejamiento de dispositivos, el relevo de reserva y la cadena de actualizaciones firmadas — y el límite de cada uno.",
    "Este volumen"
   ]
  ],
  "tlK": "Cronología",
  "tlH": "Hitos",
  "tl": [
   [
    "2026-11-10",
    "Fundación de Bot Work",
    "El marco del lado del usuario se llama Bot Work (by Complay); el marco de segunda generación se convierte en la línea principal y evoluciona hacia el lado del usuario."
   ],
   [
    "2026-11-10",
    "Paquete marco disponible",
    "Descarga el paquete y ejecuta Bot Work en tu dispositivo: modelos locales, el registro de objetivos con autocomprobación, emparejamiento de dispositivos y actualizaciones firmadas."
   ],
   [
    "2026-11-11",
    "Lanzamiento completo de los sitios",
    "Cuentas, chat, la tienda oficial con seguimiento de pedidos y ayuda están abiertos."
   ]
  ],
  "endH": "Devuelve el agente a tu propio dispositivo",
  "endP": "Crea una cuenta de Bot Work, o descarga el paquete de nodo y pruébalo.",
  "demoSteps": [
   [
    "Tarea recibida",
    "Analizar el objetivo y los límites, crear un plan de ejecución"
   ],
   [
    "Llamar herramientas",
    "Leer archivos y ejecutar comprobaciones dentro del sandbox"
   ],
   [
    "Esperar aprobación",
    "Las acciones de alto riesgo presentan primero una tarjeta de aprobación — nada se ejecuta sin tu aprobación"
   ],
   [
    "Entregar resultado",
    "La salida supera la autocomprobación; el resultado y su rastro se conservan"
   ]
  ],
  "demoFallbackTask": "Asigna una pequeña tarea al Bot",
  "demoDefaultTask": "Ayúdame a comprobar por qué fallan las pruebas de este proyecto"
 },
 "fr": {
  "title": "Bot Work · Le framework fonctionne de votre côté. Vos données restent les vôtres.",
  "desc": "Accueil Bot Work : téléchargez le package framework, connectez-vous partout avec un seul compte, essayez la bêta du modèle et achetez des produits numériques dans la boutique officielle avec suivi de commande. Le livre blanc complet est sur cette page.",
  "kicker": "Bot Work · Un framework d’agent côté utilisateur",
  "h1": "Le framework fonctionne de votre côté.<br>Vos données restent les vôtres.",
  "lede": "Bot Work ne conserve pas les agents sur les serveurs de la plateforme. Le runtime s’installe sur vos propres appareils — modèles, mémoire et outils bouclent la boucle en local. La plateforme se contente de distribuer, de mettre à jour et de découvrir.",
  "ctaStart": "Commencer →",
  "ctaPack": "Obtenir le package framework",
  "demoTag": "Démo",
  "demoLive": "Démo de carte en direct",
  "demoPlaceholder": "Confiez une petite tâche au Bot…",
  "demoSend": "Exécuter",
  "demoNote": "Démo interactive : montre un flux de tâche (plan → outils → approbation → livraison). Non connectée à un backend réel.",
  "matrixK": "Plan du site",
  "matrixH": "Une marque, toutes les entrées",
  "matrix": [
   [
    "CHAT",
    "Discussion",
    "L’Agent accomplit le travail dès aujourd’hui ; notre propre modèle est en bêta publique (mode AI, avec retours). Un seul compte Bot Work pour tous les sites.",
    "chat"
   ],
   [
    "AUTH",
    "Compte",
    "Inscription, connexion et centre de compte. Un seul compte Bot Work vous connecte à tous les sites Bot Work.",
    "auth"
   ],
   [
    "BUTE",
    "Pack de nœud",
    "Là où les packs de nœud sont distribués : télécharger, vérifier, installer.",
    "bute"
   ],
   [
    "HELP",
    "Aide",
    "Centre d’aide et assistance.",
    "help"
   ],
   [
    "SHOP",
    "Boutique",
    "La boutique officielle : achetez des biens numériques en ligne ; définissez un mot de passe de consultation à 6 chiffres lors du paiement et suivez/recevez vos commandes avec — aucune connexion requise.",
    "shop"
   ],
   [
    "MODULES",
    "Modules libres",
    "Quatre modules optionnels — diffusion du thème, bouton de défilement, feuilles par étapes et teinte de verre — sur une seule page.",
    "modules"
   ]
  ],
  "sideWp": "Livre blanc",
  "sideEntries": "Toutes les entrées",
  "sideAnchors": [
   [
    "sites",
    "Plan du site"
   ],
   [
    "stance",
    "Position"
   ],
   [
    "evidence",
    "Preuves"
   ],
   [
    "governance",
    "Sécurité et gouvernance"
   ],
   [
    "serial",
    "Série"
   ],
   [
    "timeline",
    "Chronologie"
   ]
  ],
  "stanceK": "Livre blanc · Position",
  "stanceH": "Pourquoi le framework appartient côté utilisateur",
  "stanceP": "Les agents hébergés enferment vos données, votre mémoire et vos flux de travail sur les serveurs d’autrui : un arrêt ou un changement de règles vous coupe l’accès. Bot Work place le runtime sur les appareils des utilisateurs ; la plateforme se contente de distribuer, de livrer des mises à jour signées et de gérer les comptes et la découverte des nœuds. La gouvernance est une couche de politique remplaçable, de sorte qu’un même noyau peut s’assembler en un Bot Work entièrement gouverné ou en une posture privilégiant la liberté.",
  "arch": [
   [
    "Runtime périphérique",
    "Sur vos appareils : accès aux modèles locaux, registre d’objectifs à long terme, boucle d’autocontrôle/correction, noyau mémoire et compétences évolutives — le tout bouclé en local."
   ],
   [
    "Services de la plateforme",
    "Quatre missions seulement : distribution, mises à jour signées, comptes, découverte des nœuds. Aucune donnée utilisateur stockée, aucun contact avec le contenu d’exécution."
   ],
   [
    "Couche de nœuds bénévoles",
    "Prêt mutuel d’abord, pool partagé ensuite : les appareils inactifs s’associent avec des identités d’appareil Ed25519. La puissance de calcul peut être empruntée ; les limites restent applicables."
   ]
  ],
  "evK": "Ce que vous obtenez",
  "evH": "Quatre choses utiles pour vous",
  "evP": "Aucune connaissance technique requise : ces quatre choses fonctionnent dès que vous les ouvrez.",
  "evRows": [
   [
    "Un seul compte pour tout le site",
    "Chat, téléchargements et boutique partagent un seul compte — pas besoin de s’inscrire deux fois."
   ],
   [
    "Le cadre s’exécute sur votre appareil",
    "Windows d’abord, macOS et Linux aussi ; les modèles se téléchargent directement sur votre propre appareil."
   ],
   [
    "Modèle en bêta publique, avec retours",
    "Notre propre modèle est en bêta publique côté IA de Chat. Si quelque chose vous semble faux, envoyez un retour — bons ou mauvais, nous les prenons tous."
   ],
   [
    "Suivez les commandes par numéro de commande",
    "Définissez un mot de passe de suivi à 6 chiffres à la caisse ; les invités suivent leurs commandes avec le numéro de commande et ce mot de passe."
   ]
  ],
  "govK": "Sécurité et gouvernance",
  "govH": "Les limites vivent dans le système, pas dans les slogans",
  "gov": [
   [
    "L’approbation est citoyenne de première classe",
    "Les outils sont classés par risque ; les actions à haut risque affichent d’abord une carte d’approbation, formulée en langage clair — jamais de code brut."
   ],
   [
    "Bac à sable et vérifications de signature",
    "Les compétences et les packs de mise à jour sont vérifiés par signature ; les signatures invalides et les attaques de retour à une version antérieure sont refusées. Les versions ne font que monter."
   ],
   [
    "Deux lignes rouges",
    "La norme d’évaluation n’est jamais réécrite par le système lui-même ; les limites d’autorisation ne sont jamais réécrites par le système lui-même. Les deux sont verrouillées par l’ensemble de régression — en modifier une et les tests passent au rouge d’abord."
   ],
   [
    "La révocation est instantanée",
    "L’appairage d’appareil est à usage unique et confirmé mutuellement ; la révocation n’a aucune fenêtre de cache et prend effet immédiatement."
   ]
  ],
  "serialK": "Série du livre blanc",
  "serialH": "Style System-Card, un volume par version",
  "serial": [
   [
    "Vol. 1",
    "Capacités et limites",
    "Ce que le framework fait aujourd’hui : la base du runtime, les modèles locaux, le registre d’objectifs avec sa boucle d’auto-vérification, l’appairage d’appareils, le relais de secours et la chaîne de mises à jour signées — et la limite de chacun.",
    "Ce volume"
   ]
  ],
  "tlK": "Chronologie",
  "tlH": "Jalons",
  "tl": [
   [
    "2026-11-10",
    "Fondation de Bot Work",
    "Le framework côté utilisateur est nommé Bot Work (by Complay) ; le framework de deuxième génération devient la ligne principale et évolue vers le côté utilisateur."
   ],
   [
    "2026-11-10",
    "Package framework disponible",
    "Téléchargez le package et faites tourner Bot Work sur votre appareil : modèles locaux, registre d’objectifs avec auto-vérification, appairage d’appareils et mises à jour signées."
   ],
   [
    "2026-11-11",
    "Lancement complet des sites",
    "Comptes, chat, boutique officielle avec suivi de commande et aide sont ouverts."
   ]
  ],
  "endH": "Remettez l’agent sur votre propre appareil",
  "endP": "Créez un compte Bot Work, ou téléchargez le pack de nœud et essayez-le.",
  "demoSteps": [
   [
    "Tâche reçue",
    "Analyser l’objectif et les limites, construire un plan d’exécution"
   ],
   [
    "Appeler les outils",
    "Lire les fichiers et exécuter des vérifications dans le bac à sable"
   ],
   [
    "En attente d’approbation",
    "Les actions à haut risque affichent d’abord une carte d’approbation — rien ne s’exécute sans votre accord"
   ],
   [
    "Livrer le résultat",
    "La sortie passe l’autocontrôle ; le résultat et sa trace sont conservés"
   ]
  ],
  "demoFallbackTask": "Confiez une petite tâche au Bot",
  "demoDefaultTask": "Aidez-moi à vérifier pourquoi les tests de ce projet échouent"
 },
 "de": {
  "title": "Bot Work · Das Framework läuft auf Ihrer Seite. Ihre Daten bleiben Ihre.",
  "desc": "Bot Work-Startseite: Framework-Paket herunterladen, sich überall mit einem Konto anmelden, die Modell-Beta testen und im offiziellen Store mit Bestellverfolgung digitale Güter kaufen. Das vollständige Whitepaper steht auf dieser Seite.",
  "kicker": "Bot Work · Ein nutzerseitiges Agent-Framework",
  "h1": "Das Framework läuft auf Ihrer Seite.<br>Ihre Daten bleiben Ihre.",
  "lede": "Bot Work hält Agenten nicht auf Plattformservern. Die Runtime wird auf Ihren eigenen Geräten installiert — Modelle, Speicher und Tools schließen den Kreislauf lokal. Die Plattform übernimmt nur Verteilung, Updates und Discovery.",
  "ctaStart": "Jetzt starten →",
  "ctaPack": "Framework-Paket herunterladen",
  "demoTag": "Demo",
  "demoLive": "Live-Card-Demo",
  "demoPlaceholder": "Geben Sie dem Bot eine kleine Aufgabe…",
  "demoSend": "Ausführen",
  "demoNote": "Interaktive Demo: zeigt einen Aufgabenablauf (Planung → Tools → Freigabe → Übergabe). Nicht mit einem Live-Backend verbunden.",
  "matrixK": "Website-Übersicht",
  "matrixH": "Eine Marke, alle Zugänge",
  "matrix": [
   [
    "CHAT",
    "Chat",
    "Der Agent erledigt heute schon Arbeit; unser eigenes Modell ist in der öffentlichen Beta (AI-Modus, mit Feedback). Ein Bot Work-Konto für alle Websites.",
    "chat"
   ],
   [
    "AUTH",
    "Konto",
    "Registrierung, Anmeldung und Kontocenter. Ein Bot Work-Konto für alle Bot Work-Websites.",
    "auth"
   ],
   [
    "BUTE",
    "Node-Paket",
    "Hier werden Node-Pakete verteilt: herunterladen, verifizieren, installieren.",
    "bute"
   ],
   [
    "HELP",
    "Hilfe",
    "Hilfezentrum und Support.",
    "help"
   ],
   [
    "SHOP",
    "Shop",
    "Der offizielle Store: Digitale Güter online kaufen; beim Checkout ein 6-stelliges Abfragepasswort festlegen und Bestellungen damit verfolgen/erhalten — keine Anmeldung nötig.",
    "shop"
   ],
   [
    "MODULES",
    "Freie Module",
    "Vier optionale Module – Themen-Ausbreitung, Scroll-Button, Schritt-für-Schritt-Sheets und Glas-Tönung – auf einer Seite.",
    "modules"
   ]
  ],
  "sideWp": "Whitepaper",
  "sideEntries": "Alle Zugänge",
  "sideAnchors": [
   [
    "sites",
    "Website-Übersicht"
   ],
   [
    "stance",
    "Position"
   ],
   [
    "evidence",
    "Nachweise"
   ],
   [
    "governance",
    "Sicherheit & Governance"
   ],
   [
    "serial",
    "Serie"
   ],
   [
    "timeline",
    "Zeitverlauf"
   ]
  ],
  "stanceK": "Whitepaper · Position",
  "stanceH": "Warum das Framework auf die Nutzerseite gehört",
  "stanceP": "Gehostete Agenten sperren Ihre Daten, Ihren Speicher und Ihre Workflows auf fremden Servern ein: Eine Abschaltung oder Regeländerung trennt Sie davon. Bot Work legt die Runtime auf Nutzergeräte; die Plattform übernimmt nur Verteilung, signierte Updates sowie Konten und Node-Discovery. Governance ist eine austauschbare Policy-Ebene, sodass ein Kernel zu einem vollständig gesteuerten Bot Work oder zu einer freiheitsorientierten Haltung zusammengesetzt werden kann.",
  "arch": [
   [
    "Edge-Runtime",
    "Auf Ihren Geräten: lokaler Modellzugriff, ein Ledger für langfristige Ziele, eine Selbstprüfungs-/Korrekturschleife, ein Memory-Kern und wachsende Skills — alles lokal geschlossen."
   ],
   [
    "Plattformdienste",
    "Nur vier Aufgaben: Verteilung, signierte Updates, Konten, Node-Discovery. Sie speichert keine Nutzerdaten und berührt keine Ausführungsinhalte."
   ],
   [
    "Freiwilligen-Knoten-Ebene",
    "Zuerst gegenseitiges Ausleihen, später ein gemeinsamer Pool: Leerlaufende Geräte koppeln sich mit Ed25519-Geräteidentitäten ein. Rechenleistung kann ausgeliehen werden; Grenzen bleiben durchsetzbar."
   ]
  ],
  "evK": "Was Sie bekommen",
  "evH": "Vier Dinge, die Ihnen nützen",
  "evP": "Kein technisches Vorwissen nötig — diese vier Dinge funktionieren, sobald Sie sie öffnen.",
  "evRows": [
   [
    "Ein Konto für die ganze Website",
    "Chat, Downloads und Shop teilen ein Konto — keine doppelte Registrierung."
   ],
   [
    "Das Framework läuft auf Ihrem Gerät",
    "Windows zuerst, macOS und Linux ebenfalls; Modelle laden Sie direkt auf Ihr eigenes Gerät."
   ],
   [
    "Modell-Beta mit Feedback",
    "Unser eigenes Modell ist auf der KI-Seite von Chat in der öffentlichen Beta. Wenn etwas nicht stimmt, schicken Sie Feedback — gutes wie schlechtes, wir nehmen alles."
   ],
   [
    "Shop-Bestellungen per Bestellnummer verfolgen",
    "Legen Sie an der Kasse ein 6-stelliges Abfragepasswort fest; Gäste verfolgen Bestellungen mit Bestellnummer und Passwort."
   ]
  ],
  "govK": "Sicherheit & Governance",
  "govH": "Grenzen leben im System, nicht in Slogans",
  "gov": [
   [
    "Freigabe ist ein erstklassiges Element",
    "Tools sind nach Risiko eingestuft; risikoreiche Aktionen zeigen zuerst eine Genehmigungskarte, in einfacher Sprache formuliert — niemals als Rohcode."
   ],
   [
    "Sandbox & Signaturprüfungen",
    "Skills und Update-Pakete werden signaturgeprüft; schlechte Signaturen und Angriffe zum Versions-Rollback werden abgelehnt. Versionen bewegen sich nur aufwärts."
   ],
   [
    "Zwei rote Linien",
    "Der Eval-Standard wird niemals vom System selbst umgeschrieben; Berechtigungsgrenzen werden niemals vom System selbst umgeschrieben. Beide sind durch den Regressionssatz fixiert — ändern Sie eine davon, werden Tests zuerst rot."
   ],
   [
    "Widerruf wirkt sofort",
    "Gerätekopplung ist einmalig verwendbar und gegenseitig bestätigt; Widerruf hat kein Cache-Fenster und wirkt sofort."
   ]
  ],
  "serialK": "Whitepaper-Serie",
  "serialH": "Im System-Card-Stil, ein Band pro Release",
  "serial": [
   [
    "Vol. 1",
    "Fähigkeiten und Grenzen",
    "Was das Framework heute leistet: Runtime-Fundament, lokale Modelle, das Ziel-Ledger mit Selbstprüf-Schleife, Gerätepaarung, Relay-Fallback und die Kette signierter Updates — und die Grenze jedes Teils.",
    "Dieser Band"
   ]
  ],
  "tlK": "Zeitverlauf",
  "tlH": "Meilensteine",
  "tl": [
   [
    "2026-11-10",
    "Bot Work gegründet",
    "Das nutzerseitige Framework erhält den Namen Bot Work (by Complay); das Framework der zweiten Generation wird zur Hauptlinie und entwickelt sich zur Nutzerseite hin."
   ],
   [
    "2026-11-10",
    "Framework-Paket verfügbar",
    "Paket herunterladen und Bot Work auf dem eigenen Gerät laufen lassen: lokale Modelle, Ziel-Ledger mit Selbstprüfung, Gerätepaarung und signierte Updates."
   ],
   [
    "2026-11-11",
    "Vollständiger Website-Start",
    "Konten, Chat, der offizielle Store mit Bestellverfolgung und Hilfe sind offen."
   ]
  ],
  "endH": "Bringen Sie den Agenten zurück auf Ihr eigenes Gerät",
  "endP": "Erstellen Sie ein Bot Work-Konto oder laden Sie das Node-Paket herunter und probieren Sie es aus.",
  "demoSteps": [
   [
    "Aufgabe erhalten",
    "Ziel und Grenzen analysieren, Ausführungsplan erstellen"
   ],
   [
    "Tools aufrufen",
    "Dateien lesen und Prüfungen innerhalb der Sandbox ausführen"
   ],
   [
    "Auf Freigabe warten",
    "Risikoreiche Aktionen zeigen zuerst eine Genehmigungskarte — ohne Ihr OK läuft nichts"
   ],
   [
    "Ergebnis übergeben",
    "Ausgabe besteht die Selbstprüfung; Ergebnis und Ablaufprotokoll werden aufbewahrt"
   ]
  ],
  "demoFallbackTask": "Geben Sie dem Bot eine kleine Aufgabe",
  "demoDefaultTask": "Helfen Sie mir zu prüfen, warum die Tests dieses Projekts fehlschlagen"
 },
 "ru": {
  "title": "Bot Work · Фреймворк работает на вашей стороне. Ваши данные остаются вашими.",
  "desc": "Главная страница Bot Work: скачайте пакет фреймворка, входите везде с одним аккаунтом, попробуйте бета-версию модели и покупайте цифровые товары в официальном магазине с отслеживанием заказов. Полный текст whitepaper — на этой странице.",
  "kicker": "Bot Work · Агентный фреймворк на стороне пользователя",
  "h1": "Фреймворк работает на вашей стороне.<br>Ваши данные остаются вашими.",
  "lede": "Bot Work не держит агентов на серверах платформы. Среда выполнения устанавливается на ваши собственные устройства — модели, память и инструменты замыкают цикл локально. Платформа только распространяет, обновляет и обнаруживает.",
  "ctaStart": "Начать →",
  "ctaPack": "Получить фреймворк-пакет",
  "demoTag": "Демо",
  "demoLive": "Демо живой карточки",
  "demoPlaceholder": "Дайте Боту небольшое задание…",
  "demoSend": "Запустить",
  "demoNote": "Интерактивная демонстрация: показывает один поток задачи (план → инструменты → одобрение → доставка). Не подключено к реальному бэкенду.",
  "matrixK": "Карта сайтов",
  "matrixH": "Один бренд, все входы",
  "matrix": [
   [
    "CHAT",
    "Чат",
    "Agent выполняет работу уже сегодня; наша собственная модель находится в публичной бете (режим AI, с обратной связью). Один аккаунт Bot Work для всех сайтов.",
    "chat"
   ],
   [
    "AUTH",
    "Аккаунт",
    "Регистрация, вход и центр аккаунта. Один аккаунт Bot Work даёт вход на все сайты Bot Work.",
    "auth"
   ],
   [
    "BUTE",
    "Пакет узла",
    "Где распространяются пакеты узлов: скачивание, проверка, установка.",
    "bute"
   ],
   [
    "HELP",
    "Помощь",
    "Центр помощи и поддержка.",
    "help"
   ],
   [
    "SHOP",
    "Магазин",
    "Официальный магазин: покупайте цифровые товары онлайн; при оформлении задайте 6-значный пароль для поиска и отслеживайте/получайте заказы с его помощью — вход не требуется.",
    "shop"
   ],
   [
    "MODULES",
    "Свободные модули",
    "Четыре необязательных модуля — распространение темы, кнопка прокрутки, пошаговые листы и стеклянный оттенок — на одной странице.",
    "modules"
   ]
  ],
  "sideWp": "Whitepaper",
  "sideEntries": "Все входы",
  "sideAnchors": [
   [
    "sites",
    "Карта сайтов"
   ],
   [
    "stance",
    "Позиция"
   ],
   [
    "evidence",
    "Доказательства"
   ],
   [
    "governance",
    "Безопасность и управление"
   ],
   [
    "serial",
    "Серия"
   ],
   [
    "timeline",
    "Хронология"
   ]
  ],
  "stanceK": "Whitepaper · Позиция",
  "stanceH": "Почему фреймворк должен быть на стороне пользователя",
  "stanceP": "Размещённые агенты запирают ваши данные, память и рабочие процессы на чужих серверах: отключение или изменение правил отрежет вам доступ. Bot Work размещает среду выполнения на устройствах пользователей; платформа только распространяет, поставляет подписанные обновления и занимается аккаунтами и обнаружением узлов. Управление — это заменяемый слой политик, поэтому одно ядро может собираться в полностью управляемый Bot Work или в конфигурацию, где свобода на первом месте.",
  "arch": [
   [
    "Периферийная среда выполнения",
    "На ваших устройствах: доступ к локальным моделям, реестр долгосрочных целей, цикл самопроверки/исправления, ядро памяти и растущие навыки — всё замкнуто локально."
   ],
   [
    "Сервисы платформы",
    "Только четыре задачи: распространение, подписанные обновления, аккаунты, обнаружение узлов. Пользовательские данные не хранит и содержимое выполнения не трогает."
   ],
   [
    "Слой добровольных узлов",
    "Сначала взаимное предоставление, позже — общий пул: простаивающие устройства подключаются с идентификаторами устройств Ed25519. Вычисления можно заимствовать; границы при этом остаются контролируемыми."
   ]
  ],
  "evK": "Что вы получаете",
  "evH": "Четыре вещи, которые вам пригодятся",
  "evP": "Технические знания не нужны — эти четыре вещи работают, как только вы их откроете.",
  "evRows": [
   [
    "Один аккаунт на весь сайт",
    "Чат, загрузки и магазин используют один аккаунт — регистрироваться дважды не нужно."
   ],
   [
    "Фреймворк работает на вашем устройстве",
    "Сначала Windows, macOS и Linux тоже; модели скачиваются прямо на ваше устройство."
   ],
   [
    "Публичная бета модели, с отзывами",
    "Наша собственная модель в публичной бете на стороне ИИ в Chat. Если что-то не так — отправьте отзыв, мы принимаем и хорошие, и плохие."
   ],
   [
    "Отслеживание заказов по номеру заказа",
    "Задайте 6-значный пароль для проверки при оформлении; гости отслеживают заказы по номеру заказа и этому паролю."
   ]
  ],
  "govK": "Безопасность и управление",
  "govH": "Границы живут в системе, а не в лозунгах",
  "gov": [
   [
    "Одобрение — полноценный элемент системы",
    "Инструменты классифицированы по риску; действия с высоким риском сначала показывают карточку одобрения, сформулированную простым языком — никогда не сырой код."
   ],
   [
    "Песочница и проверка подписей",
    "Навыки и пакеты обновлений проверяются по подписи; плохие подписи и атаки отката версии отклоняются. Версии движутся только вверх."
   ],
   [
    "Две красные линии",
    "Стандарт оценки никогда не переписывается самой системой; границы разрешений никогда не переписываются самой системой. Оба закреплены регрессионным набором — измените один, и тесты сначала покраснеют."
   ],
   [
    "Отзыв происходит мгновенно",
    "Сопряжение устройств одноразовое и взаимно подтверждаемое; отзыв не имеет окна кэша и вступает в силу немедленно."
   ]
  ],
  "serialK": "Серия Whitepaper",
  "serialH": "В стиле System Card, один том на релиз",
  "serial": [
   [
    "Vol. 1",
    "Возможности и границы",
    "Что фреймворк умеет сегодня: основа среды выполнения, локальные модели, реестр целей с циклом самопроверки, сопряжение устройств, релейный резерв и цепочка подписанных обновлений — и границы каждого элемента.",
    "Этот том"
   ]
  ],
  "tlK": "Хронология",
  "tlH": "Вехи",
  "tl": [
   [
    "2026-11-10",
    "Bot Work основан",
    "Фреймворк на стороне пользователя назван Bot Work (by Complay); фреймворк второго поколения становится основной линией и эволюционирует в сторону пользователя."
   ],
   [
    "2026-11-10",
    "Пакет фреймворка доступен",
    "Скачайте пакет и запустите Bot Work на своём устройстве: локальные модели, реестр целей с самопроверкой, сопряжение устройств и подписанные обновления."
   ],
   [
    "2026-11-11",
    "Полный запуск сайтов",
    "Аккаунты, чат, официальный магазин с отслеживанием заказов и справка открыты."
   ]
  ],
  "endH": "Верните агента на ваше собственное устройство",
  "endP": "Создайте аккаунт Bot Work или скачайте пакет узла и опробуйте его.",
  "demoSteps": [
   [
    "Задача получена",
    "Разобрать цель и границы, построить план выполнения"
   ],
   [
    "Вызов инструментов",
    "Читать файлы и запускать проверки внутри песочницы"
   ],
   [
    "Ожидание одобрения",
    "Действия с высоким риском сначала показывают карточку одобрения — ничего не запускается без вашего OK"
   ],
   [
    "Доставить результат",
    "Результат проходит самопроверку; результат и его трассировка сохраняются"
   ]
  ],
  "demoFallbackTask": "Дайте Боту небольшое задание",
  "demoDefaultTask": "Помоги мне проверить, почему тесты этого проекта падают"
 },
 "pt": {
  "title": "Bot Work · A estrutura funciona do seu lado. Os seus dados continuam seus.",
  "desc": "Página inicial do Bot Work: transfira o pacote framework, inicie sessão em todo o lado com uma conta, experimente a beta do modelo e compre bens digitais na loja oficial com acompanhamento de encomendas. O whitepaper completo está nesta página.",
  "kicker": "Bot Work · Uma estrutura de agente do lado do utilizador",
  "h1": "A estrutura funciona do seu lado.<br>Os seus dados continuam seus.",
  "lede": "O Bot Work não mantém agentes nos servidores da plataforma. O runtime instala-se nos seus próprios dispositivos — modelos, memória e ferramentas fecham o ciclo localmente. A plataforma apenas distribui, atualiza e descobre.",
  "ctaStart": "Começar →",
  "ctaPack": "Obter o pacote framework",
  "demoTag": "Demonstração",
  "demoLive": "Demonstração de cartão ao vivo",
  "demoPlaceholder": "Dê ao Bot uma pequena tarefa…",
  "demoSend": "Executar",
  "demoNote": "Demonstração interativa: mostra um fluxo de tarefa (plano → ferramentas → aprovação → entrega). Não está ligado a um backend real.",
  "matrixK": "Mapa do site",
  "matrixH": "Uma marca, todas as entradas",
  "matrix": [
   [
    "CHAT",
    "Conversa",
    "O Agent já faz o trabalho hoje; o nosso próprio modelo está em beta público (modo AI, com feedback). Uma conta Bot Work para todos os sites.",
    "chat"
   ],
   [
    "AUTH",
    "Conta",
    "Registo, início de sessão e centro de conta. Uma conta Bot Work dá-lhe acesso a todos os sites Bot Work.",
    "auth"
   ],
   [
    "BUTE",
    "Pacote de Nó",
    "Onde os pacotes de nó são distribuídos: transferir, verificar, instalar.",
    "bute"
   ],
   [
    "HELP",
    "Ajuda",
    "Centro de ajuda e suporte.",
    "help"
   ],
   [
    "SHOP",
    "Loja",
    "A loja oficial: compre produtos digitais online; defina uma palavra-passe de consulta de 6 dígitos no checkout e acompanhe/receba encomendas com ela — sem necessidade de iniciar sessão.",
    "shop"
   ],
   [
    "MODULES",
    "Módulos livres",
    "Quatro módulos opcionais — difusão do tema, botão de deslocamento, folhas por passos e tom de vidro — numa só página.",
    "modules"
   ]
  ],
  "sideWp": "Whitepaper",
  "sideEntries": "Todas as entradas",
  "sideAnchors": [
   [
    "sites",
    "Mapa do site"
   ],
   [
    "stance",
    "Posição"
   ],
   [
    "evidence",
    "Evidência"
   ],
   [
    "governance",
    "Segurança e governação"
   ],
   [
    "serial",
    "Série"
   ],
   [
    "timeline",
    "Cronologia"
   ]
  ],
  "stanceK": "Whitepaper · Posição",
  "stanceH": "Porque é que a estrutura pertence ao lado do utilizador",
  "stanceP": "Os agentes alojados bloqueiam os seus dados, memória e fluxos de trabalho nos servidores de outra pessoa: um encerramento ou uma alteração de regras deixa-o de fora. O Bot Work coloca o runtime nos dispositivos do utilizador; a plataforma apenas distribui, envia atualizações assinadas e trata de contas e descoberta de nós. A governação é uma camada de política substituível, pelo que um único kernel pode montar-se num Bot Work totalmente governado ou numa postura que privilegia a liberdade.",
  "arch": [
   [
    "Runtime de borda",
    "Nos seus dispositivos: acesso a modelos locais, um registo de objetivos de longo prazo, um ciclo de autoverificação/correção, um núcleo de memória e competências em crescimento — tudo fechado localmente."
   ],
   [
    "Serviços da plataforma",
    "Apenas quatro funções: distribuição, atualizações assinadas, contas, descoberta de nós. Não armazena dados do utilizador e não toca em conteúdo de execução."
   ],
   [
    "Camada de nós voluntários",
    "Empréstimo mútuo primeiro, um pool partilhado depois: dispositivos inativos emparelham-se com identidades de dispositivo Ed25519. A capacidade de computação pode ser emprestada; os limites continuam aplicáveis."
   ]
  ],
  "evK": "O que você recebe",
  "evH": "Quatro coisas úteis para você",
  "evP": "Sem necessidade de conhecimento técnico — estas quatro coisas funcionam assim que você as abre.",
  "evRows": [
   [
    "Uma conta para todo o site",
    "Chat, downloads e loja partilham uma conta — não é preciso registar-se duas vezes."
   ],
   [
    "A estrutura corre no seu dispositivo",
    "Windows primeiro, macOS e Linux também; os modelos são transferidos diretamente para o seu dispositivo."
   ],
   [
    "Modelo em beta pública, com feedback",
    "O nosso próprio modelo está em beta pública no lado de IA do Chat. Se algo parecer errado, envie feedback — aceitamos tudo, bom ou mau."
   ],
   [
    "Acompanhe encomendas pelo número da encomenda",
    "Defina uma palavra-passe de consulta de 6 dígitos no checkout; os visitantes acompanham encomendas com o número da encomenda e essa palavra-passe."
   ]
  ],
  "govK": "Segurança e governação",
  "govH": "Os limites vivem no sistema, não nos slogans",
  "gov": [
   [
    "A aprovação é um cidadão de primeira classe",
    "As ferramentas são classificadas por risco; as ações de alto risco apresentam primeiro um cartão de aprovação, redigido em linguagem simples — nunca código em bruto."
   ],
   [
    "Sandbox e verificação de assinaturas",
    "As competências e os pacotes de atualização são verificados por assinatura; assinaturas inválidas e ataques de reversão de versão são recusados. As versões só avançam."
   ],
   [
    "Duas linhas vermelhas",
    "O padrão de avaliação nunca é reescrito pelo próprio sistema; os limites de permissão nunca são reescritos pelo próprio sistema. Ambos estão fixados pelo conjunto de regressão — altere um e os testes ficam vermelhos primeiro."
   ],
   [
    "A revogação é instantânea",
    "O emparelhamento de dispositivo é de uso único e confirmado mutuamente; a revogação não tem janela de cache e produz efeito imediato."
   ]
  ],
  "serialK": "Série do whitepaper",
  "serialH": "Estilo System-Card, um volume por lançamento",
  "serial": [
   [
    "Vol. 1",
    "Capacidades e limites",
    "O que a framework faz hoje: a base do runtime, modelos locais, o registo de objetivos com o seu ciclo de autoverificação, o emparelhamento de dispositivos, o relay de reserva e a cadeia de atualizações assinadas — e o limite de cada um.",
    "Este volume"
   ]
  ],
  "tlK": "Cronologia",
  "tlH": "Marcos",
  "tl": [
   [
    "2026-11-10",
    "Bot Work fundado",
    "A estrutura do lado do utilizador chama-se Bot Work (by Complay); a estrutura de segunda geração torna-se a linha principal e evolui para o lado do utilizador."
   ],
   [
    "2026-11-10",
    "Pacote framework disponível",
    "Transfira o pacote e execute o Bot Work no seu dispositivo: modelos locais, registo de objetivos com autoverificação, emparelhamento de dispositivos e atualizações assinadas."
   ],
   [
    "2026-11-11",
    "Lançamento completo dos sites",
    "Contas, chat, a loja oficial com acompanhamento de encomendas e ajuda estão abertos."
   ]
  ],
  "endH": "Volte a colocar o agente no seu próprio dispositivo",
  "endP": "Crie uma conta Bot Work ou transfira o pacote de nó e experimente.",
  "demoSteps": [
   [
    "Tarefa recebida",
    "Analisar o objetivo e os limites, construir um plano de execução"
   ],
   [
    "Chamar ferramentas",
    "Ler ficheiros e executar verificações dentro da sandbox"
   ],
   [
    "Aguardar aprovação",
    "As ações de alto risco apresentam primeiro um cartão de aprovação — nada é executado sem o seu OK"
   ],
   [
    "Entregar resultado",
    "O resultado passa na autoverificação; o resultado e o seu rasto são guardados"
   ]
  ],
  "demoFallbackTask": "Dê ao Bot uma pequena tarefa",
  "demoDefaultTask": "Ajude-me a verificar porque é que os testes deste projeto estão a falhar"
 },
 "it": {
  "title": "Bot Work · Il framework funziona dal tuo lato. I tuoi dati restano tuoi.",
  "desc": "Home di Bot Work: scarica il pacchetto framework, accedi ovunque con un solo account, prova la beta del modello e acquista beni digitali nello store ufficiale con tracciamento degli ordini. Il whitepaper completo è in questa pagina.",
  "kicker": "Bot Work · Un framework agente lato utente",
  "h1": "Il framework funziona dal tuo lato.<br>I tuoi dati restano tuoi.",
  "lede": "Bot Work non ospita gli agenti sui server della piattaforma. Il runtime si installa sui tuoi dispositivi — modelli, memoria e strumenti completano il ciclo in locale. La piattaforma si occupa solo di distribuzione, aggiornamenti e scoperta.",
  "ctaStart": "Inizia ora →",
  "ctaPack": "Scarica il pacchetto framework",
  "demoTag": "Demo",
  "demoLive": "Demo scheda live",
  "demoPlaceholder": "Assegna un piccolo compito al Bot…",
  "demoSend": "Esegui",
  "demoNote": "Demo interattiva: mostra un flusso di attività (pianificazione → strumenti → approvazione → consegna). Non collegata a un backend attivo.",
  "matrixK": "Mappa del sito",
  "matrixH": "Un brand, tutti gli ingressi",
  "matrix": [
   [
    "CHAT",
    "Chat",
    "L'Agent svolge già il lavoro oggi; il nostro modello proprietario è in beta pubblica (modalità AI, con feedback). Un unico account Bot Work per tutti i siti.",
    "chat"
   ],
   [
    "AUTH",
    "Account",
    "Registrazione, accesso e centro account. Un account Bot Work ti dà accesso a tutti i siti Bot Work.",
    "auth"
   ],
   [
    "BUTE",
    "Pacchetto nodo",
    "Dove vengono distribuiti i pacchetti nodo: download, verifica, installazione.",
    "bute"
   ],
   [
    "HELP",
    "Aiuto",
    "Centro assistenza e supporto.",
    "help"
   ],
   [
    "SHOP",
    "Negozio",
    "Lo store ufficiale: acquista beni digitali online; imposta una password di ricerca a 6 cifre al checkout e traccia/ricevi gli ordini con essa — senza bisogno di accedere.",
    "shop"
   ],
   [
    "MODULES",
    "Moduli liberi",
    "Quattro moduli opzionali — diffusione del tema, pulsante di scorrimento, schede a passi e tonalità vetro — in un’unica pagina.",
    "modules"
   ]
  ],
  "sideWp": "Whitepaper",
  "sideEntries": "Tutti gli accessi",
  "sideAnchors": [
   [
    "sites",
    "Mappa del sito"
   ],
   [
    "stance",
    "Posizione"
   ],
   [
    "evidence",
    "Prove"
   ],
   [
    "governance",
    "Sicurezza e governance"
   ],
   [
    "serial",
    "Serie"
   ],
   [
    "timeline",
    "Cronologia"
   ]
  ],
  "stanceK": "Whitepaper · Posizione",
  "stanceH": "Perché il framework appartiene al lato utente",
  "stanceP": "Gli agenti ospitati bloccano i tuoi dati, la tua memoria e i tuoi flussi di lavoro sui server di qualcun altro: una chiusura o un cambio di regole ti taglia fuori. Bot Work colloca il runtime sui dispositivi degli utenti; la piattaforma si limita a distribuire, inviare aggiornamenti firmati e gestire account e scoperta dei nodi. La governance è un livello di policy sostituibile, così un unico kernel può assemblarsi in un Bot Work completamente governato o in una configurazione orientata alla libertà.",
  "arch": [
   [
    "Runtime edge",
    "Sui tuoi dispositivi: accesso ai modelli locali, un registro degli obiettivi a lungo termine, un ciclo di autocontrollo/correzione, un nucleo di memoria e competenze in crescita — tutto in locale."
   ],
   [
    "Servizi della piattaforma",
    "Solo quattro compiti: distribuzione, aggiornamenti firmati, account, scoperta dei nodi. Non memorizza dati utente e non tocca i contenuti di esecuzione."
   ],
   [
    "Livello nodi volontari",
    "Prima il prestito reciproco, poi un pool condiviso: i dispositivi inattivi si collegano con identità dispositivo Ed25519. La potenza di calcolo può essere prestata; i confini restano applicabili."
   ]
  ],
  "evK": "Cosa ottieni",
  "evH": "Quattro cose utili per te",
  "evP": "Nessuna conoscenza tecnica richiesta: queste quattro cose funzionano appena le apri.",
  "evRows": [
   [
    "Un account per tutto il sito",
    "Chat, download e negozio condividono un account — niente doppia registrazione."
   ],
   [
    "Il framework gira sul tuo dispositivo",
    "Prima Windows, anche macOS e Linux; i modelli si scaricano direttamente sul tuo dispositivo."
   ],
   [
    "Modello in beta pubblica, con feedback",
    "Il nostro modello è in beta pubblica sul lato AI di Chat. Se qualcosa non torna, manda un feedback: li prendiamo tutti, belli e brutti."
   ],
   [
    "Traccia gli ordini con il numero d’ordine",
    "Imposta una password di ricerca di 6 cifre alla cassa; gli ospiti tracciano gli ordini con numero d’ordine e password."
   ]
  ],
  "govK": "Sicurezza e governance",
  "govH": "I confini vivono nel sistema, non negli slogan",
  "gov": [
   [
    "L'approvazione è cittadina di prima classe",
    "Gli strumenti sono classificati per rischio; le azioni ad alto rischio mostrano prima una scheda di approvazione, formulata in linguaggio semplice — mai codice grezzo."
   ],
   [
    "Sandbox e verifica delle firme",
    "Competenze e pacchetti di aggiornamento sono verificati tramite firma; firme non valide e attacchi di rollback di versione vengono rifiutati. Le versioni salgono solo."
   ],
   [
    "Due linee rosse",
    "Lo standard di valutazione non viene mai riscritto dal sistema stesso; i confini di autorizzazione non vengono mai riscritti dal sistema stesso. Entrambi sono fissati dal set di regressione — modificane uno e i test diventano rossi per primi."
   ],
   [
    "La revoca è immediata",
    "L'abbinamento dei dispositivi è monouso e confermato reciprocamente; la revoca non ha finestra di cache ed entra in vigore immediatamente."
   ]
  ],
  "serialK": "Serie whitepaper",
  "serialH": "In stile System Card, un volume per release",
  "serial": [
   [
    "Vol. 1",
    "Capacità e limiti",
    "Cosa fa oggi il framework: la base del runtime, i modelli locali, il registro degli obiettivi con il suo ciclo di autoverifica, l’abbinamento dei dispositivi, il relay di riserva e la catena di aggiornamenti firmati — e il limite di ciascuno.",
    "Questo volume"
   ]
  ],
  "tlK": "Cronologia",
  "tlH": "Traguardi",
  "tl": [
   [
    "2026-11-10",
    "Bot Work fondato",
    "Il framework lato utente prende il nome Bot Work (by Complay); il framework di seconda generazione diventa la linea principale ed evolve verso il lato utente."
   ],
   [
    "2026-11-10",
    "Pacchetto framework disponibile",
    "Scarica il pacchetto ed esegui Bot Work sul tuo dispositivo: modelli locali, registro degli obiettivi con autoverifica, abbinamento dispositivi e aggiornamenti firmati."
   ],
   [
    "2026-11-11",
    "Lancio completo dei siti",
    "Account, chat, lo store ufficiale con tracciamento ordini e aiuto sono aperti."
   ]
  ],
  "endH": "Rimetti l'agente sul tuo dispositivo",
  "endP": "Crea un account Bot Work oppure scarica il pacchetto nodo e provalo.",
  "demoSteps": [
   [
    "Attività ricevuta",
    "Analizza obiettivo e confini, crea un piano di esecuzione"
   ],
   [
    "Chiama strumenti",
    "Leggi file ed esegui controlli nella sandbox"
   ],
   [
    "In attesa di approvazione",
    "Le azioni ad alto rischio mostrano prima una scheda di approvazione — nulla viene eseguito senza il tuo OK"
   ],
   [
    "Consegna risultato",
    "L'output supera l'autocontrollo; il risultato e la sua traccia vengono conservati"
   ]
  ],
  "demoFallbackTask": "Assegna un piccolo compito al Bot",
  "demoDefaultTask": "Aiutami a verificare perché i test di questo progetto falliscono"
 },
 "ar": {
  "title": "Bot Work · يعمل الإطار على جانبك. وبياناتك تبقى ملكك.",
  "desc": "الصفحة الرئيسية لـ Bot Work: نزّل حزمة الإطار، وسجّل الدخول في كل مكان بحساب واحد، وجرّب النسخة التجريبية للنموذج، واشترِ السلع الرقمية من المتجر الرسمي مع تتبع الطلبات. الورقة البيضاء كاملة في هذه الصفحة.",
  "kicker": "Bot Work · إطار وكيل يعمل من جانب المستخدم",
  "h1": "يعمل الإطار على جانبك.<br>وبياناتك تبقى ملكك.",
  "lede": "لا يحتفظ Bot Work بالوكلاء على خوادم المنصة. يتم تثبيت وقت التشغيل على أجهزتك الخاصة — وتُغلق النماذج والذاكرة والأدوات الحلقة محلياً. تقتصر المنصة على التوزيع والتحديث والاكتشاف.",
  "ctaStart": "ابدأ الآن →",
  "ctaPack": "احصل على حزمة الإطار",
  "demoTag": "عرض تجريبي",
  "demoLive": "عرض تجريبي للبطاقة الحية",
  "demoPlaceholder": "امنح الروبوت مهمة صغيرة…",
  "demoSend": "نفّذ",
  "demoNote": "عرض تفاعلي: يعرض تدفق مهمة واحدة (التخطيط → الأدوات → الموافقة → التسليم). غير متصل بخادم حقيقي.",
  "matrixK": "خريطة المواقع",
  "matrixH": "علامة واحدة، كل المداخل",
  "matrix": [
   [
    "CHAT",
    "المحادثة",
    "ينجز الوكيل العمل اليوم؛ ونموذجنا الخاص في مرحلة الاختبار العام (وضع AI، مع إمكانية إرسال الملاحظات). حساب Bot Work واحد لجميع المواقع.",
    "chat"
   ],
   [
    "AUTH",
    "الحساب",
    "التسجيل وتسجيل الدخول ومركز الحساب. حساب Bot Work واحد يتيح لك تسجيل الدخول إلى جميع مواقع Bot Work.",
    "auth"
   ],
   [
    "BUTE",
    "حزمة العقدة",
    "مكان توزيع حزم العقد: التنزيل والتحقق والتثبيت.",
    "bute"
   ],
   [
    "HELP",
    "المساعدة",
    "مركز المساعدة والدعم.",
    "help"
   ],
   [
    "SHOP",
    "المتجر",
    "المتجر الرسمي: اشترِ السلع الرقمية عبر الإنترنت؛ عيّن كلمة مرور للاستعلام مكونة من 6 أرقام عند الدفع وتتبع الطلبات واستلمها بها — دون الحاجة إلى تسجيل الدخول.",
    "shop"
   ],
   [
    "MODULES",
    "وحدات حرة",
    "أربع وحدات اختيارية — انتشار السمة، وزر التمرير، والأوراق المتدرجة، وصبغة الزجاج — في صفحة واحدة.",
    "modules"
   ]
  ],
  "sideWp": "الورقة البيضاء",
  "sideEntries": "جميع المداخل",
  "sideAnchors": [
   [
    "sites",
    "خريطة المواقع"
   ],
   [
    "stance",
    "الموقف"
   ],
   [
    "evidence",
    "الأدلة"
   ],
   [
    "governance",
    "السلامة والحوكمة"
   ],
   [
    "serial",
    "السلسلة"
   ],
   [
    "timeline",
    "الخط الزمني"
   ]
  ],
  "stanceK": "الورقة البيضاء · الموقف",
  "stanceH": "لماذا ينتمي الإطار إلى جانب المستخدم",
  "stanceP": "تحبس الوكلاء المستضافة بياناتك وذاكرتك وسير عملك على خوادم شخص آخر: فإيقاف الخدمة أو تغيير القواعد يقطعك عنها. يضع Bot Work وقت التشغيل على أجهزة المستخدمين؛ وتقتصر المنصة على التوزيع وإرسال التحديثات الموقعة ومعالجة الحسابات واكتشاف العقد. الحوكمة هي طبقة سياسات قابلة للاستبدال، بحيث يمكن لنواة واحدة أن تتجمع في Bot Work خاضع للحوكمة الكاملة أو في وضع يضع الحرية أولاً.",
  "arch": [
   [
    "وقت التشغيل الطرفي",
    "على أجهزتك: الوصول إلى النماذج المحلية، ودفتر أهداف طويل الأمد، وحلقة فحص ذاتي وتصحيح، ونواة ذاكرة ومهارات متنامية — وكلها مغلقة محلياً."
   ],
   [
    "خدمات المنصة",
    "أربع مهام فقط: التوزيع، والتحديثات الموقعة، والحسابات، واكتشاف العقد. لا تخزن أي بيانات للمستخدمين ولا تمس أي محتوى تنفيذ."
   ],
   [
    "طبقة عقد المتطوعين",
    "الإعارة المتبادلة أولاً، وتجمع مشترك لاحقاً: تقترن الأجهزة الخاملة بهويات أجهزة Ed25519. يمكن استعارة الحوسبة؛ وتبقى الحدود قابلة للفرض."
   ]
  ],
  "evK": "ما الذي تحصل عليه",
  "evH": "أربعة أشياء مفيدة لك",
  "evP": "لا حاجة إلى خلفية تقنية — هذه الأشياء الأربعة تعمل فور فتحها.",
  "evRows": [
   [
    "حساب واحد لكل الموقع",
    "المحادثة والتنزيلات والمتجر تشترك في حساب واحد — لا حاجة للتسجيل مرتين."
   ],
   [
    "الإطار يعمل على جهازك",
    "ويندوز أولاً، وmacOS ولينكس أيضاً؛ تُنزَّل النماذج مباشرة إلى جهازك."
   ],
   [
    "نموذج في اختبار عام، مع ملاحظات",
    "نموذجنا الخاص في اختبار عام على جانب الذكاء الاصطناعي في المحادثة. إذا بدا شيء خاطئاً، أرسل ملاحظة — نقبلها كلها، الجيدة والسيئة."
   ],
   [
    "تتبّع طلبات المتجر برقم الطلب",
    "عيّن كلمة مرور استعلام من 6 أرقام عند الدفع؛ يتتبع الضيوف الطلبات برقم الطلب وكلمة المرور هذه."
   ]
  ],
  "govK": "السلامة والحوكمة",
  "govH": "تعيش الحدود في النظام، لا في الشعارات",
  "gov": [
   [
    "الموافقة مواطن من الدرجة الأولى",
    "الأدوات مصنفة حسب المخاطر؛ ترفع الإجراءات عالية المخاطر بطاقة موافقة أولاً، بصياغة بلغة بسيطة — وليست أبداً شيفرة خام."
   ],
   [
    "فحوص صندوق الرمل والتوقيع",
    "يتم التحقق من توقيع المهارات وحزم التحديث؛ وتُرفض التوقيعات السيئة وهجمات التراجع في الإصدار. لا تتحرك الإصدارات إلا إلى الأعلى."
   ],
   [
    "خطان أحمران",
    "لا يعيد النظام كتابة معيار التقييم بنفسه أبداً؛ ولا يعيد النظام كتابة حدود الأذونات بنفسه أبداً. كلاهما مثبت بمجموعة الانحدار — غيّر أحدهما وستحمر الاختبارات أولاً."
   ],
   [
    "الإلغاء فوري",
    "اقتران الأجهزة للاستخدام مرة واحدة ومؤكد بشكل متبادل؛ وليس للإلغاء نافذة ذاكرة مؤقتة ويسري فوراً."
   ]
  ],
  "serialK": "سلسلة الورقة البيضاء",
  "serialH": "بأسلوب System-Card، مجلد واحد لكل إصدار",
  "serial": [
   [
    "المجلد 1",
    "القدرات والحدود",
    "ما يفعله الإطار اليوم: أساس وقت التشغيل، والنماذج المحلية، وسجل الأهداف مع حلقة الفحص الذاتي، وإقران الأجهزة، والترحيل الاحتياطي، وسلسلة التحديثات الموقعة — وحدود كل منها.",
    "هذا المجلد"
   ]
  ],
  "tlK": "الخط الزمني",
  "tlH": "المعالم",
  "tl": [
   [
    "2026-11-10",
    "تأسيس Bot Work",
    "سُمي الإطار من جانب المستخدم Bot Work (by Complay)؛ ويصبح إطار الجيل الثاني هو الخط الرئيسي ويتطور نحو جانب المستخدم."
   ],
   [
    "2026-11-10",
    "حزمة الإطار متاحة",
    "نزّل الحزمة وشغّل Bot Work على جهازك: نماذج محلية، وسجل أهداف مع فحص ذاتي، وإقران الأجهزة، وتحديثات موقعة."
   ],
   [
    "2026-11-11",
    "الإطلاق الكامل للمواقع",
    "الحسابات والمحادثة والمتجر الرسمي مع تتبع الطلبات والمساعدة كلها مفتوحة."
   ]
  ],
  "endH": "أعد الوكيل إلى جهازك الخاص",
  "endP": "أنشئ حساب Bot Work، أو نزّل حزمة العقدة وجرّبها.",
  "demoSteps": [
   [
    "تم استلام المهمة",
    "حلّل الهدف والحدود، وابنِ خطة تنفيذ"
   ],
   [
    "استدعاء الأدوات",
    "اقرأ الملفات ونفّذ الفحوص داخل صندوق الرمل"
   ],
   [
    "انتظار الموافقة",
    "ترفع الإجراءات عالية المخاطر بطاقة موافقة أولاً — لا يعمل شيء دون موافقتك"
   ],
   [
    "تسليم النتيجة",
    "يجتاز الناتج الفحص الذاتي؛ ويُحتفظ بالنتيجة وتتبعها"
   ]
  ],
  "demoFallbackTask": "امنح الروبوت مهمة صغيرة",
  "demoDefaultTask": "ساعدني في التحقق من سبب فشل اختبارات هذا المشروع"
 },
 "hi": {
  "title": "Bot Work · फ्रेमवर्क आपकी तरफ़ चलता है। आपका डेटा आपका ही रहता है।",
  "desc": "Bot Work होम: फ़्रेमवर्क पैकेज डाउनलोड करें, एक अकाउंट से हर जगह साइन इन करें, मॉडल बीटा आज़माएँ, और ऑर्डर ट्रैकिंग के साथ आधिकारिक स्टोर में डिजिटल सामान खरीदें। पूरा श्वेतपत्र इस पेज पर है।",
  "kicker": "Bot Work · एक उपयोगकर्ता-पक्ष एजेंट फ्रेमवर्क",
  "h1": "फ्रेमवर्क आपकी तरफ़ चलता है।<br>आपका डेटा आपका ही रहता है।",
  "lede": "Bot Work एजेंटों को प्लेटफ़ॉर्म सर्वरों पर नहीं रखता। रनटाइम आपके अपने डिवाइसों पर इंस्टॉल होता है — मॉडल, मेमोरी और टूल स्थानीय रूप से ही पूरा चक्र पूरा करते हैं। प्लेटफ़ॉर्म केवल वितरण, अपडेट और खोज का काम करता है।",
  "ctaStart": "शुरू करें →",
  "ctaPack": "फ़्रेमवर्क पैकेज प्राप्त करें",
  "demoTag": "डेमो",
  "demoLive": "लाइव कार्ड डेमो",
  "demoPlaceholder": "Bot को एक छोटा कार्य दें…",
  "demoSend": "चलाएँ",
  "demoNote": "इंटरैक्टिव डेमो: एक कार्य प्रवाह दिखाता है (योजना → टूल → अनुमोदन → डिलीवरी)। किसी लाइव बैकएंड से जुड़ा नहीं है।",
  "matrixK": "साइट मैप",
  "matrixH": "एक ब्रांड, सभी प्रवेश द्वार",
  "matrix": [
   [
    "CHAT",
    "चैट",
    "Agent आज ही काम पूरा करता है; हमारा अपना मॉडल सार्वजनिक बीटा में है (AI मोड, फ़ीडबैक के साथ)। सभी साइटों पर एक ही Bot Work अकाउंट।",
    "chat"
   ],
   [
    "AUTH",
    "अकाउंट",
    "साइन-अप, साइन-इन और अकाउंट केंद्र। एक Bot Work अकाउंट से आप सभी Bot Work साइटों में साइन इन कर सकते हैं।",
    "auth"
   ],
   [
    "BUTE",
    "नोड पैक",
    "जहाँ नोड पैक वितरित किए जाते हैं: डाउनलोड, सत्यापन, इंस्टॉल।",
    "bute"
   ],
   [
    "HELP",
    "सहायता",
    "सहायता केंद्र और समर्थन।",
    "help"
   ],
   [
    "SHOP",
    "शॉप",
    "आधिकारिक स्टोर: डिजिटल सामान ऑनलाइन खरीदें; चेकआउट पर 6 अंकों का लुकअप पासवर्ड सेट करें और उसी से ऑर्डर ट्रैक/प्राप्त करें — साइन-इन की आवश्यकता नहीं।",
    "shop"
   ],
   [
    "MODULES",
    "मुक्त मॉड्यूल",
    "चार वैकल्पिक मॉड्यूल — थीम प्रसार, स्क्रॉल बटन, चरणबद्ध शीट और काँच रंग — एक ही पेज पर।",
    "modules"
   ]
  ],
  "sideWp": "श्वेतपत्र",
  "sideEntries": "सभी प्रवेश द्वार",
  "sideAnchors": [
   [
    "sites",
    "साइट मैप"
   ],
   [
    "stance",
    "स्थिति"
   ],
   [
    "evidence",
    "साक्ष्य"
   ],
   [
    "governance",
    "सुरक्षा और शासन"
   ],
   [
    "serial",
    "श्रृंखला"
   ],
   [
    "timeline",
    "समयरेखा"
   ]
  ],
  "stanceK": "श्वेतपत्र · स्थिति",
  "stanceH": "फ्रेमवर्क उपयोगकर्ता की तरफ़ क्यों होना चाहिए",
  "stanceP": "होस्ट किए गए एजेंट आपका डेटा, मेमोरी और वर्कफ़्लो किसी और के सर्वरों पर बंद कर देते हैं: बंद होने या नियम बदलने से आप कट जाते हैं। Bot Work रनटाइम को उपयोगकर्ता डिवाइसों पर रखता है; प्लेटफ़ॉर्म केवल वितरण, हस्ताक्षरित अपडेट भेजने, और अकाउंट व नोड खोज का काम करता है। शासन एक बदली जा सकने वाली नीति परत है, इसलिए एक ही कर्नेल पूरी तरह शासित Bot Work के रूप में या स्वतंत्रता-प्रथम रूप में जुड़ सकता है।",
  "arch": [
   [
    "एज रनटाइम",
    "आपके डिवाइसों पर: स्थानीय मॉडल एक्सेस, दीर्घकालिक लक्ष्य खाता, स्व-जाँच/सुधार चक्र, मेमोरी कोर और बढ़ते कौशल — सब कुछ स्थानीय रूप से बंद चक्र में।"
   ],
   [
    "प्लेटफ़ॉर्म सेवाएँ",
    "केवल चार काम: वितरण, हस्ताक्षरित अपडेट, अकाउंट, नोड खोज। यह कोई उपयोगकर्ता डेटा संग्रहीत नहीं करता और निष्पादन सामग्री को नहीं छूता।"
   ],
   [
    "स्वयंसेवी नोड परत",
    "पहले आपसी उधार, बाद में साझा पूल: निष्क्रिय डिवाइस Ed25519 डिवाइस पहचानों के साथ जुड़ते हैं। कंप्यूट उधार लिया जा सकता है; सीमाएँ लागू रहती हैं।"
   ]
  ],
  "evK": "आपको क्या मिलता है",
  "evH": "आपके काम की चार चीज़ें",
  "evP": "तकनीकी जानकारी की ज़रूरत नहीं — ये चारों चीज़ें खोलते ही काम करती हैं।",
  "evRows": [
   [
    "पूरी साइट के लिए एक खाता",
    "चैट, डाउनलोड और स्टोर एक ही खाता साझा करते हैं — दोबारा पंजीकरण नहीं करना पड़ता।"
   ],
   [
    "फ्रेमवर्क आपके डिवाइस पर चलता है",
    "पहले Windows, macOS और Linux भी; मॉडल सीधे आपके अपने डिवाइस पर डाउनलोड होते हैं।"
   ],
   [
    "मॉडल सार्वजनिक बीटा में, फ़ीडबैक के साथ",
    "हमारा अपना मॉडल Chat के AI हिस्से में सार्वजनिक बीटा में है। कुछ गलत लगे तो फ़ीडबैक भेजें — अच्छा हो या बुरा, हम सब लेते हैं।"
   ],
   [
    "ऑर्डर नंबर से स्टोर ऑर्डर ट्रैक करें",
    "चेकआउट पर 6 अंकों का लुकअप पासवर्ड सेट करें; अतिथि ऑर्डर नंबर और इस पासवर्ड से ऑर्डर ट्रैक कर सकते हैं।"
   ]
  ],
  "govK": "सुरक्षा और शासन",
  "govH": "सीमाएँ नारों में नहीं, सिस्टम में रहती हैं",
  "gov": [
   [
    "अनुमोदन प्रथम श्रेणी का नागरिक है",
    "टूल जोखिम के अनुसार वर्गीकृत हैं; उच्च-जोखिम कार्रवाइयों पर पहले अनुमोदन कार्ड आता है, सरल भाषा में लिखा हुआ — कभी कच्चा कोड नहीं।"
   ],
   [
    "सैंडबॉक्स और हस्ताक्षर जाँच",
    "कौशल और अपडेट पैक हस्ताक्षर-सत्यापित होते हैं; खराब हस्ताक्षर और संस्करण-रोलबैक हमले अस्वीकार कर दिए जाते हैं। संस्करण केवल ऊपर बढ़ते हैं।"
   ],
   [
    "दो लाल रेखाएँ",
    "मूल्यांकन मानक को सिस्टम स्वयं कभी पुनः नहीं लिखता; अनुमति सीमाओं को सिस्टम स्वयं कभी पुनः नहीं लिखता। दोनों रिग्रेशन सेट द्वारा पिन किए गए हैं — एक बदलें और परीक्षण पहले लाल हो जाते हैं।"
   ],
   [
    "निरस्तीकरण तुरंत होता है",
    "डिवाइस पेयरिंग एकल-उपयोग और परस्पर पुष्टि वाली है; निरस्तीकरण में कोई कैश विंडो नहीं है और यह तुरंत प्रभावी होता है।"
   ]
  ],
  "serialK": "श्वेतपत्र श्रृंखला",
  "serialH": "System-Card शैली, प्रति रिलीज़ एक खंड",
  "serial": [
   [
    "Vol. 1",
    "क्षमताएँ और सीमाएँ",
    "फ़्रेमवर्क आज क्या करता है: रनटाइम आधार, स्थानीय मॉडल, स्व-जाँच लूप वाला लक्ष्य खाता, डिवाइस पेयरिंग, रिले फ़ॉलबैक और हस्ताक्षरित अपडेट श्रृंखला — और प्रत्येक की सीमा।",
    "यह खंड"
   ]
  ],
  "tlK": "समयरेखा",
  "tlH": "मील के पत्थर",
  "tl": [
   [
    "2026-11-10",
    "Bot Work की स्थापना",
    "उपयोगकर्ता-पक्ष फ्रेमवर्क का नाम Bot Work (by Complay) रखा गया; दूसरी पीढ़ी का फ्रेमवर्क मुख्य लाइन बनता है और उपयोगकर्ता की तरफ़ विकसित होता है।"
   ],
   [
    "2026-11-10",
    "फ़्रेमवर्क पैकेज उपलब्ध",
    "पैकेज डाउनलोड करें और अपने डिवाइस पर Bot Work चलाएँ: स्थानीय मॉडल, स्व-जाँच वाला लक्ष्य खाता, डिवाइस पेयरिंग और हस्ताक्षरित अपडेट।"
   ],
   [
    "2026-11-11",
    "साइटों का पूर्ण शुभारंभ",
    "अकाउंट, चैट, ऑर्डर ट्रैकिंग वाला आधिकारिक स्टोर और सहायता सभी खुले हैं।"
   ]
  ],
  "endH": "एजेंट को अपने ही डिवाइस पर वापस रखें",
  "endP": "एक Bot Work अकाउंट बनाएँ, या नोड पैक डाउनलोड करें और इसे आज़माएँ।",
  "demoSteps": [
   [
    "कार्य प्राप्त हुआ",
    "लक्ष्य और सीमाओं को समझें, निष्पादन योजना बनाएँ"
   ],
   [
    "टूल बुलाएँ",
    "सैंडबॉक्स के अंदर फ़ाइलें पढ़ें और जाँच चलाएँ"
   ],
   [
    "अनुमोदन की प्रतीक्षा",
    "उच्च-जोखिम कार्रवाइयों पर पहले अनुमोदन कार्ड आता है — आपकी सहमति के बिना कुछ नहीं चलता"
   ],
   [
    "परिणाम दें",
    "आउटपुट स्व-जाँच पास करता है; परिणाम और उसका ट्रेस रखा जाता है"
   ]
  ],
  "demoFallbackTask": "Bot को एक छोटा कार्य दें",
  "demoDefaultTask": "यह जाँचने में मेरी मदद करें कि इस प्रोजेक्ट के परीक्षण क्यों विफल हो रहे हैं"
 },
 "id": {
  "title": "Bot Work · Kerangka kerja berjalan di sisi Anda. Data Anda tetap milik Anda.",
  "desc": "Halaman utama Bot Work: unduh paket framework, masuk di mana saja dengan satu akun, coba beta model, dan beli barang digital di toko resmi dengan pelacakan pesanan. Whitepaper lengkap ada di halaman ini.",
  "kicker": "Bot Work · Kerangka kerja agen sisi pengguna",
  "h1": "Kerangka kerja berjalan di sisi Anda.<br>Data Anda tetap milik Anda.",
  "lede": "Bot Work tidak menyimpan agen di server platform. Runtime terpasang di perangkat Anda sendiri — model, memori, dan alat menyelesaikan siklusnya secara lokal. Platform hanya mendistribusikan, memperbarui, dan menemukan.",
  "ctaStart": "Mulai →",
  "ctaPack": "Dapatkan paket framework",
  "demoTag": "Demo",
  "demoLive": "Demo kartu langsung",
  "demoPlaceholder": "Berikan tugas kecil kepada Bot…",
  "demoSend": "Jalankan",
  "demoNote": "Demo interaktif: menampilkan satu alur tugas (rencana → alat → persetujuan → pengiriman). Tidak terhubung ke backend langsung.",
  "matrixK": "Peta situs",
  "matrixH": "Satu merek, semua pintu masuk",
  "matrix": [
   [
    "CHAT",
    "Obrolan",
    "Agent menyelesaikan pekerjaan hari ini; model kami sendiri sedang dalam beta publik (mode AI, dengan umpan balik). Satu akun Bot Work untuk semua situs.",
    "chat"
   ],
   [
    "AUTH",
    "Akun",
    "Pendaftaran, masuk, dan pusat akun. Satu akun Bot Work memungkinkan Anda masuk ke semua situs Bot Work.",
    "auth"
   ],
   [
    "BUTE",
    "Paket Node",
    "Tempat paket node didistribusikan: unduh, verifikasi, pasang.",
    "bute"
   ],
   [
    "HELP",
    "Bantuan",
    "Pusat bantuan dan dukungan.",
    "help"
   ],
   [
    "SHOP",
    "Toko",
    "Toko resmi: beli barang digital secara online; tetapkan kata sandi pencarian 6 digit saat checkout dan lacak/terima pesanan dengannya — tidak perlu masuk.",
    "shop"
   ],
   [
    "MODULES",
    "Modul bebas",
    "Empat modul opsional — penyebaran tema, tombol gulir, lembar bertahap, dan warna kaca — dalam satu halaman.",
    "modules"
   ]
  ],
  "sideWp": "Whitepaper",
  "sideEntries": "Semua pintu masuk",
  "sideAnchors": [
   [
    "sites",
    "Peta situs"
   ],
   [
    "stance",
    "Posisi"
   ],
   [
    "evidence",
    "Bukti"
   ],
   [
    "governance",
    "Keamanan & tata kelola"
   ],
   [
    "serial",
    "Seri"
   ],
   [
    "timeline",
    "Linimasa"
   ]
  ],
  "stanceK": "Whitepaper · Posisi",
  "stanceH": "Mengapa kerangka kerja harus berada di sisi pengguna",
  "stanceP": "Agen yang dihosting mengunci data, memori, dan alur kerja Anda di server orang lain: penutupan atau perubahan aturan akan memutus akses Anda. Bot Work menempatkan runtime di perangkat pengguna; platform hanya mendistribusikan, mengirim pembaruan bertanda tangan, serta menangani akun dan penemuan node. Tata kelola adalah lapisan kebijakan yang dapat diganti, sehingga satu kernel dapat dirakit menjadi Bot Work yang tata kelolanya penuh atau postur yang mengutamakan kebebasan.",
  "arch": [
   [
    "Runtime edge",
    "Di perangkat Anda: akses model lokal, buku besar tujuan jangka panjang, loop pemeriksaan mandiri/koreksi, inti memori, dan keterampilan yang berkembang — semuanya tertutup secara lokal."
   ],
   [
    "Layanan platform",
    "Hanya empat tugas: distribusi, pembaruan bertanda tangan, akun, penemuan node. Tidak menyimpan data pengguna dan tidak menyentuh konten eksekusi."
   ],
   [
    "Lapisan node relawan",
    "Saling meminjam terlebih dahulu, kumpulan bersama kemudian: perangkat yang menganggur bergabung dengan identitas perangkat Ed25519. Komputasi dapat dipinjam; batasan tetap dapat ditegakkan."
   ]
  ],
  "evK": "Apa yang Anda dapatkan",
  "evH": "Empat hal yang berguna untuk Anda",
  "evP": "Tidak perlu latar belakang teknis — keempat hal ini langsung berfungsi begitu Anda membukanya.",
  "evRows": [
   [
    "Satu akun untuk seluruh situs",
    "Chat, unduhan, dan toko berbagi satu akun — tidak perlu mendaftar dua kali."
   ],
   [
    "Framework berjalan di perangkat Anda",
    "Windows dulu, macOS dan Linux juga; model diunduh langsung ke perangkat Anda sendiri."
   ],
   [
    "Model beta publik, dengan umpan balik",
    "Model kami sendiri sedang beta publik di sisi AI Chat. Jika ada yang terasa salah, kirim umpan balik — baik atau buruk, kami terima semuanya."
   ],
   [
    "Lacak pesanan toko dengan nomor pesanan",
    "Atur kata sandi pencarian 6 digit saat checkout; tamu melacak pesanan dengan nomor pesanan dan kata sandi itu."
   ]
  ],
  "govK": "Keamanan & tata kelola",
  "govH": "Batasan hidup di dalam sistem, bukan di slogan",
  "gov": [
   [
    "Persetujuan adalah prioritas utama",
    "Alat dinilai berdasarkan risiko; tindakan berisiko tinggi menampilkan kartu persetujuan terlebih dahulu, dengan bahasa yang sederhana — tidak pernah kode mentah."
   ],
   [
    "Sandbox & pemeriksaan tanda tangan",
    "Keterampilan dan paket pembaruan diverifikasi tanda tangannya; tanda tangan yang buruk dan serangan rollback versi ditolak. Versi hanya naik."
   ],
   [
    "Dua garis merah",
    "Standar evaluasi tidak pernah ditulis ulang oleh sistem itu sendiri; batasan izin tidak pernah ditulis ulang oleh sistem itu sendiri. Keduanya dipatok oleh set regresi — ubah salah satunya dan pengujian akan merah terlebih dahulu."
   ],
   [
    "Pencabutan berlaku seketika",
    "Pemasangan perangkat bersifat sekali pakai dan dikonfirmasi bersama; pencabutan tidak memiliki jendela cache dan berlaku segera."
   ]
  ],
  "serialK": "Seri whitepaper",
  "serialH": "Gaya System-Card, satu volume per rilis",
  "serial": [
   [
    "Vol. 1",
    "Kemampuan dan batas",
    "Apa yang dilakukan kerangka kerja hari ini: fondasi runtime, model lokal, buku besar tujuan dengan loop pemeriksaan mandiri, pemasangan perangkat, cadangan relay, dan rantai pembaruan bertanda tangan — serta batas masing-masing.",
    "Volume ini"
   ]
  ],
  "tlK": "Linimasa",
  "tlH": "Tonggak pencapaian",
  "tl": [
   [
    "2026-11-10",
    "Bot Work didirikan",
    "Kerangka kerja sisi pengguna diberi nama Bot Work (by Complay); kerangka kerja generasi kedua menjadi jalur utama dan berevolusi ke sisi pengguna."
   ],
   [
    "2026-11-10",
    "Paket kerangka tersedia",
    "Unduh paketnya dan jalankan Bot Work di perangkat Anda: model lokal, buku besar tujuan dengan pemeriksaan mandiri, pemasangan perangkat, dan pembaruan bertanda tangan."
   ],
   [
    "2026-11-11",
    "Peluncuran penuh situs",
    "Akun, obrolan, toko resmi dengan pelacakan pesanan, dan bantuan semuanya terbuka."
   ]
  ],
  "endH": "Kembalikan agen ke perangkat Anda sendiri",
  "endP": "Buat akun Bot Work, atau unduh paket node dan cobalah.",
  "demoSteps": [
   [
    "Tugas diterima",
    "Urai tujuan dan batasan, buat rencana eksekusi"
   ],
   [
    "Panggil alat",
    "Baca file dan jalankan pemeriksaan di dalam sandbox"
   ],
   [
    "Menunggu persetujuan",
    "Tindakan berisiko tinggi menampilkan kartu persetujuan terlebih dahulu — tidak ada yang berjalan tanpa persetujuan Anda"
   ],
   [
    "Kirim hasil",
    "Keluaran lulus pemeriksaan mandiri; hasil dan jejaknya disimpan"
   ]
  ],
  "demoFallbackTask": "Berikan tugas kecil kepada Bot",
  "demoDefaultTask": "Bantu saya memeriksa mengapa pengujian proyek ini gagal"
 },
 "vi": {
  "title": "Bot Work · Khung làm việc chạy phía bạn. Dữ liệu của bạn vẫn thuộc về bạn.",
  "desc": "Trang chủ Bot Work: tải gói framework, đăng nhập khắp nơi bằng một tài khoản, dùng thử bản beta của mô hình, và mua hàng kỹ thuật số tại cửa hàng chính thức kèm theo dõi đơn hàng. Toàn văn sách trắng có trên trang này.",
  "kicker": "Bot Work · Khung agent phía người dùng",
  "h1": "Khung làm việc chạy phía bạn.<br>Dữ liệu của bạn vẫn thuộc về bạn.",
  "lede": "Bot Work không giữ agent trên máy chủ nền tảng. Runtime được cài đặt trên thiết bị của chính bạn — mô hình, bộ nhớ và công cụ khép vòng cục bộ. Nền tảng chỉ phân phối, cập nhật và khám phá.",
  "ctaStart": "Bắt đầu →",
  "ctaPack": "Lấy gói framework",
  "demoTag": "Bản demo",
  "demoLive": "Demo thẻ trực tiếp",
  "demoPlaceholder": "Giao cho Bot một nhiệm vụ nhỏ…",
  "demoSend": "Chạy",
  "demoNote": "Demo tương tác: hiển thị một quy trình nhiệm vụ (kế hoạch → công cụ → phê duyệt → bàn giao). Không kết nối với backend trực tiếp.",
  "matrixK": "Sơ đồ trang",
  "matrixH": "Một thương hiệu, mọi lối vào",
  "matrix": [
   [
    "CHAT",
    "Trò chuyện",
    "Agent hoàn thành công việc ngay hôm nay; mô hình của chúng tôi đang ở bản beta công khai (chế độ AI, có phản hồi). Một tài khoản Bot Work cho tất cả các trang.",
    "chat"
   ],
   [
    "AUTH",
    "Tài khoản",
    "Đăng ký, đăng nhập và trung tâm tài khoản. Một tài khoản Bot Work cho phép bạn đăng nhập vào mọi trang Bot Work.",
    "auth"
   ],
   [
    "BUTE",
    "Gói nút",
    "Nơi phân phối các gói nút: tải xuống, xác minh, cài đặt.",
    "bute"
   ],
   [
    "HELP",
    "Trợ giúp",
    "Trung tâm trợ giúp và hỗ trợ.",
    "help"
   ],
   [
    "SHOP",
    "Cửa hàng",
    "Cửa hàng chính thức: mua hàng kỹ thuật số trực tuyến; đặt mật khẩu tra cứu 6 chữ số khi thanh toán và theo dõi/nhận đơn hàng bằng mật khẩu đó — không cần đăng nhập.",
    "shop"
   ],
   [
    "MODULES",
    "Mô-đun tự do",
    "Bốn mô-đun tùy chọn — lan tỏa chủ đề, nút cuộn, trang tính từng bước và sắc kính — trên một trang duy nhất.",
    "modules"
   ]
  ],
  "sideWp": "Sách trắng",
  "sideEntries": "Tất cả lối vào",
  "sideAnchors": [
   [
    "sites",
    "Sơ đồ trang"
   ],
   [
    "stance",
    "Lập trường"
   ],
   [
    "evidence",
    "Bằng chứng"
   ],
   [
    "governance",
    "An toàn & quản trị"
   ],
   [
    "serial",
    "Loạt bài"
   ],
   [
    "timeline",
    "Dòng thời gian"
   ]
  ],
  "stanceK": "Sách trắng · Lập trường",
  "stanceH": "Vì sao khung làm việc thuộc về phía người dùng",
  "stanceP": "Các agent được lưu trữ khóa dữ liệu, bộ nhớ và quy trình làm việc của bạn trên máy chủ của người khác: việc ngừng hoạt động hoặc thay đổi quy tắc sẽ cắt đứt bạn. Bot Work đặt runtime trên thiết bị của người dùng; nền tảng chỉ phân phối, gửi các bản cập nhật đã ký, và xử lý tài khoản và khám phá nút. Quản trị là một lớp chính sách có thể thay thế, vì vậy một kernel có thể lắp ráp thành một Bot Work được quản trị đầy đủ hoặc một tư thế ưu tiên tự do.",
  "arch": [
   [
    "Runtime biên",
    "Trên thiết bị của bạn: truy cập mô hình cục bộ, sổ cái mục tiêu dài hạn, vòng lặp tự kiểm tra/chỉnh sửa, lõi bộ nhớ và các kỹ năng đang phát triển — tất cả khép kín cục bộ."
   ],
   [
    "Dịch vụ nền tảng",
    "Chỉ bốn việc: phân phối, cập nhật đã ký, tài khoản, khám phá nút. Không lưu trữ dữ liệu người dùng và không chạm vào nội dung thực thi."
   ],
   [
    "Lớp nút tình nguyện",
    "Cho mượn qua lại trước, sau này là nhóm dùng chung: các thiết bị nhàn rỗi ghép nối bằng danh tính thiết bị Ed25519. Sức mạnh tính toán có thể được mượn; ranh giới vẫn có thể thực thi."
   ]
  ],
  "evK": "Bạn nhận được gì",
  "evH": "Bốn điều hữu ích cho bạn",
  "evP": "Không cần kiến thức kỹ thuật — bốn điều này dùng được ngay khi bạn mở ra.",
  "evRows": [
   [
    "Một tài khoản cho toàn bộ trang",
    "Trò chuyện, tải xuống và cửa hàng dùng chung một tài khoản — không cần đăng ký hai lần."
   ],
   [
    "Khung chạy trên thiết bị của bạn",
    "Windows trước, macOS và Linux cũng có; mô hình tải thẳng về thiết bị của bạn."
   ],
   [
    "Mô hình beta công khai, có phản hồi",
    "Mô hình của chúng tôi đang beta công khai ở phía AI của Chat. Thấy gì chưa ổn, hãy gửi phản hồi — tốt hay xấu chúng tôi đều nhận."
   ],
   [
    "Tra cứu đơn hàng bằng mã đơn",
    "Đặt mật khẩu tra cứu 6 chữ số khi thanh toán; khách tra cứu đơn bằng mã đơn và mật khẩu đó."
   ]
  ],
  "govK": "An toàn & quản trị",
  "govH": "Ranh giới nằm trong hệ thống, không nằm trong khẩu hiệu",
  "gov": [
   [
    "Phê duyệt là công dân hạng nhất",
    "Công cụ được phân loại rủi ro; các hành động rủi ro cao sẽ hiển thị thẻ phê duyệt trước, diễn đạt bằng ngôn ngữ dễ hiểu — không bao giờ là mã thô."
   ],
   [
    "Kiểm tra hộp cát & chữ ký",
    "Kỹ năng và gói cập nhật được xác minh chữ ký; chữ ký xấu và các cuộc tấn công khôi phục phiên bản bị từ chối. Phiên bản chỉ tăng lên."
   ],
   [
    "Hai lằn ranh đỏ",
    "Tiêu chuẩn đánh giá không bao giờ do chính hệ thống viết lại; ranh giới quyền không bao giờ do chính hệ thống viết lại. Cả hai đều được tập hồi quy ghim chặt — thay đổi một trong hai và kiểm thử sẽ đỏ trước."
   ],
   [
    "Thu hồi có hiệu lực ngay lập tức",
    "Ghép nối thiết bị chỉ dùng một lần và được xác nhận lẫn nhau; thu hồi không có cửa sổ bộ nhớ đệm và có hiệu lực ngay lập tức."
   ]
  ],
  "serialK": "Loạt sách trắng",
  "serialH": "Phong cách System-Card, mỗi bản phát hành một tập",
  "serial": [
   [
    "Vol. 1",
    "Năng lực và giới hạn",
    "Những gì framework làm được hôm nay: nền tảng runtime, mô hình cục bộ, sổ mục tiêu với vòng tự kiểm tra, ghép nối thiết bị, chuyển tiếp dự phòng và chuỗi cập nhật đã ký — cùng giới hạn của từng phần.",
    "Tập này"
   ]
  ],
  "tlK": "Dòng thời gian",
  "tlH": "Các mốc quan trọng",
  "tl": [
   [
    "2026-11-10",
    "Bot Work được thành lập",
    "Khung phía người dùng được đặt tên là Bot Work (by Complay); khung thế hệ thứ hai trở thành dòng chính và phát triển về phía người dùng."
   ],
   [
    "2026-11-10",
    "Gói framework đã sẵn sàng",
    "Tải gói xuống và chạy Bot Work trên thiết bị của bạn: mô hình cục bộ, sổ mục tiêu có tự kiểm tra, ghép nối thiết bị và cập nhật đã ký."
   ],
   [
    "2026-11-11",
    "Ra mắt đầy đủ các trang",
    "Tài khoản, trò chuyện, cửa hàng chính thức có theo dõi đơn hàng và trợ giúp đều đã mở."
   ]
  ],
  "endH": "Đưa agent trở lại thiết bị của chính bạn",
  "endP": "Tạo tài khoản Bot Work, hoặc tải gói nút và dùng thử.",
  "demoSteps": [
   [
    "Đã nhận nhiệm vụ",
    "Phân tích mục tiêu và ranh giới, xây dựng kế hoạch thực thi"
   ],
   [
    "Gọi công cụ",
    "Đọc tệp và chạy kiểm tra bên trong hộp cát"
   ],
   [
    "Chờ phê duyệt",
    "Các hành động rủi ro cao hiển thị thẻ phê duyệt trước — không có gì chạy khi chưa có sự đồng ý của bạn"
   ],
   [
    "Bàn giao kết quả",
    "Đầu ra vượt qua tự kiểm tra; kết quả và dấu vết của nó được lưu giữ"
   ]
  ],
  "demoFallbackTask": "Giao cho Bot một nhiệm vụ nhỏ",
  "demoDefaultTask": "Giúp tôi kiểm tra vì sao các bài kiểm thử của dự án này thất bại"
 }
}
