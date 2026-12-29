// help 命名空间词典（15 语全集；en 为基准形状，zh/en 双基准，其余 13 语逐键对齐）。
// 由 T-27 词典层统一维护：页面代码只经 src/i18n.js 的 pick('help', lang) 取词，不在本文件外散写文案。
export default {
 "zh": {
  "t": "帮助中心 · Bot Work",
  "h": "帮助中心",
  "sub": "先看常见问题；解决不了，直接写信到客服邮箱，我们会回复。",
  "groups": [
   [
    "账号",
    [
     [
      "一个账号能登录哪些地方？",
      "一个 Bot Work 账号可以登录全部 Bot Work 站点。"
     ],
     [
      "可以用 GitHub / Google / Telegram 登录吗？",
      "用邮箱和密码登录；注册与找回密码用邮箱验证码。国际站登录页若显示 GitHub / Google / Telegram 快捷登录，也可直接用；CN 站用邮箱登录。"
     ],
     [
      "怎么退出其他设备？",
      "在账号中心的「登录设备」里，可以逐台下线，或一键退出其他全部设备。"
     ]
    ]
   ],
   [
    "下载与安装",
    [
     [
      "在哪里下载 Bot Work？",
      "在下载页。Android 与 Windows 客户端都在那里，版本与应用内检查更新一致；覆盖安装保留数据，Windows 解压后运行。"
     ],
     [
      "支持哪些系统？",
      "现在提供 Android 与 Windows；macOS、Linux 与 iOS 即将推出，做好了会出现在下载页。网页版可直接使用。"
     ]
    ]
   ],
   [
    "框架与安全",
    [
     [
      "我的数据会上传到平台吗？",
      "对话会经平台路由发送到你自己连接的 API 服务商以生成回复，你的密钥只用于向你选择的服务商发起请求。默认不使用你的对话作训练数据；只有你在账号中心开启同意后才可能用于改进，可随时关闭。私聊是端到端加密，平台读不到（见下方私聊组）。"
     ],
     [
      "高风险操作谁说了算？",
      "你。工具按风险分级，高风险动作先出审批卡，获准才执行；评估标准与权限边界永不由系统自改。"
     ]
    ]
   ],
   [
    "商店",
    [
     [
      "下单后怎么查订单、怎么收货？",
      "到商店点「查单」，输订单号和下单时自设的 6 位查单密码；订单发货后，交付内容（卡密/账号/链接）就在查单结果里，不用登录。"
     ],
     [
      "付款方式有哪些？",
      "可在订单页用银行卡或加密资产付款，Telegram 内可用 Stars；也可打开查单页按所示收款地址转账。付款确认后自动发货，交付内容直接显示在订单里。"
     ]
    ]
   ],
   [
    "私聊（端到端加密）",
    [
     [
      "私聊内容平台能看到吗？账号丢了，客服能帮我找回私聊吗？",
      "不能。私聊是端到端加密的：消息只在双方设备上解密，服务器只转交密文，平台与客服都读不到，也没有任何「帮你找回私聊」的入口。身份只靠你自备的恢复包恢复；恢复包和全部设备都丢了，身份与旧消息就永久无法恢复。"
     ],
     [
      "换手机或新设备后，为什么看不到以前的私聊？",
      "端到端加密的构造如此：每台设备有自己的密钥与会话，历史消息不会自动同步到新设备，新设备只能看它启用之后的消息。在新设备上用恢复包恢复身份、或由旧设备批准配对，即可继续收发。"
     ],
     [
      "在私聊里被骚扰或诈骗怎么办？",
      "在会话页点「举报」，勾选要提交的那几条消息并确认——只有你勾选的内容会以明文进入治理队列，其余对话平台仍然看不见。处置口径：单次举报只记录并警告，多人重复举报同一账号才升级封号。"
     ]
    ]
   ]
  ],
  "ticketT": "联系人工客服",
  "ticketP": "需要人工支持时，写信到客服邮箱（地址见上方卡片），我们按邮件回复。",
  "mailT": "客服邮箱",
  "statusT": "服务状态",
  "statusNone": "暂无数据",
  "statusUpdated": "更新于",
  "statusUp": "正常",
  "statusDown": "异常"
 },
 "en": {
  "t": "Help Center · Bot Work",
  "h": "Help Center",
  "sub": "Start with the FAQ. If that does not solve it, email support — we reply by email.",
  "groups": [
   [
    "Account",
    [
     [
      "Where can I sign in with one account?",
      "One Bot Work account signs you in to every Bot Work site."
     ],
     [
      "Can I sign in with GitHub / Google / Telegram?",
      "Sign in with email and password; registration and password reset use an email code. If the international sign-in page shows GitHub / Google / Telegram quick sign-in, you can use that too. CN sites use email sign-in."
     ],
     [
      "How do I sign out other devices?",
      "In Account Center → Signed-in devices, revoke devices one by one or sign out all others at once."
     ]
    ]
   ],
   [
    "Download & install",
    [
     [
      "Where do I download Bot Work?",
      "On the download page: the Android and Windows clients live there, with versions matching in-app update checks. Installing over keeps your data; on Windows, unzip and run."
     ],
     [
      "Which systems are supported?",
      "Android and Windows are available now; macOS, Linux and iOS are coming soon and will appear on the download page when ready. The web version works right away."
     ]
    ]
   ],
   [
    "Framework & safety",
    [
     [
      "Is my data uploaded to the platform?",
      "Your conversation is routed through the platform to the API provider you connected, to generate replies; your key is used only to call the provider you chose. By default your conversations are not used as training data — only if you turn on consent in Account Center, and you can turn it off anytime. Private chats are end-to-end encrypted and the platform cannot read them (see the private-chat group below)."
     ],
     [
      "Who decides on high-risk actions?",
      "You do. Tools are risk-graded; high-risk actions raise an approval card first. The eval standard and permission boundaries are never rewritten by the system itself."
     ]
    ]
   ],
   [
    "Store",
    [
     [
      "How do I track an order and receive my purchase?",
      "In the store, open \"Track order\" and enter your order number + the 6-digit lookup password you set at checkout. Once shipped, the delivery (keys / accounts / links) shows right there — no sign-in needed."
     ],
     [
      "Which payment methods are accepted?",
      "You can pay by bank card or crypto assets on the order page, or with Stars inside Telegram. You can also open the track-order page and transfer to the payment address shown there. Once payment is confirmed, your order ships automatically and the delivery appears right in the order."
     ]
    ]
   ],
   [
    "Direct messages (end-to-end encrypted)",
    [
     [
      "Can the platform read my DMs? If I lose account access, can support recover my chats?",
      "No. Direct messages are end-to-end encrypted: messages decrypt only on the two devices involved, the server relays ciphertext, and neither the platform nor support can read them — there is no 'recover my chats' function anywhere. Your identity is restored only with your own recovery pack; if the pack and all your devices are gone, the identity and old messages are unrecoverable for good."
     ],
     [
      "Why can't I see earlier DMs after switching phones or devices?",
      "That is how end-to-end encryption works: each device holds its own keys and sessions, history is never auto-synced to a new device, and a new device only sees messages from after it was enabled. Restore your identity on the new device with your recovery pack, or approve it from an old device, to keep chatting."
     ],
     [
      "What if someone harasses or scams me in a DM?",
      "Use 'Report' on the conversation page and tick the messages you want to submit — only the ticked messages enter the moderation queue in plaintext; the platform still cannot see the rest. Policy: a single report is recorded with a warning; repeated reports from multiple people are what escalate to a ban."
     ]
    ]
   ]
  ],
  "ticketT": "Talk to a human",
  "ticketP": "For human support, email support (address in the card above). We reply by email.",
  "mailT": "Support email",
  "statusT": "Service status",
  "statusNone": "No data yet",
  "statusUpdated": "Updated",
  "statusUp": "Up",
  "statusDown": "Down"
 },
 "tw": {
  "t": "幫助中心 · Bot Work",
  "h": "幫助中心",
  "sub": "先看常見問題；解決不了，直接寫信到客服信箱，我們會回覆。",
  "groups": [
   [
    "帳號",
    [
     [
      "一個帳號能登入哪些地方？",
      "一個 Bot Work 帳號可以登入全部 Bot Work 站點。"
     ],
     [
      "我可以用 GitHub / Google / Telegram 登入嗎？",
      "用電郵和密碼登入；註冊與找回密碼用電郵驗證碼。國際站登入頁若顯示 GitHub / Google / Telegram 快捷登入，也可直接用；CN 站用電郵登入。"
     ],
     [
      "如何登出其他裝置？",
      "在帳號中心 → 已登入裝置，逐一撤銷裝置，或一次登出所有其他裝置。"
     ]
    ]
   ],
   [
    "下載與安裝",
    [
     [
      "在哪裡下載 Bot Work？",
      "在下載頁。Android 與 Windows 用戶端都在那裡，版本與應用內檢查更新一致；覆蓋安裝保留資料，Windows 解壓後運行。"
     ],
     [
      "支援哪些系統？",
      "現在提供 Android 與 Windows；macOS、Linux 與 iOS 即將推出，做好了會出現在下載頁。網頁版可直接使用。"
     ]
    ]
   ],
   [
    "框架與安全",
    [
     [
      "我的資料會上傳到平台嗎？",
      "對話會經平台路由傳送到你自己連接的 API 服務商以生成回覆，你的金鑰只用於向你選擇的服務商發起請求。預設不使用你的對話作訓練資料；只有你在帳號中心開啟同意後才可能用於改進，可隨時關閉。私聊是端到端加密，平台讀不到（見下方私聊組）。"
     ],
     [
      "高風險動作由誰決定？",
      "由你決定。工具依風險分級；高風險動作會先跳出核准卡。評估標準與權限邊界絕不由系統自行改寫。"
     ]
    ]
   ],
   [
    "商店",
    [
     [
      "如何追蹤訂單並領取購買內容？",
      "在商店開啟「查單」，輸入你的訂單編號 + 結帳時設定的 6 位數查單密碼。出貨後，交付內容（金鑰 / 帳號 / 連結）會直接顯示在那裡 — 無需登入。"
     ],
     [
      "接受哪些付款方式？",
      "可在訂單頁用銀行卡或加密資產付款，Telegram 內可用 Stars；也可打開查單頁按所示收款地址轉帳。付款確認後自動出貨，交付內容直接顯示在訂單裡。"
     ]
    ]
   ],
   [
    "私訊（端到端加密）",
    [
     [
      "私訊內容平台能看到嗎？帳號丟了，客服能幫我找回私訊嗎？",
      "不能。私訊是端到端加密的：訊息只在雙方裝置上解密，伺服器只轉交密文，平台與客服都讀不到，也沒有任何「幫你找回私訊」的入口。身分只靠你自備的復原包復原；復原包和全部裝置都丟了，身分與舊訊息就永久無法復原。"
     ],
     [
      "換手機或新裝置後，為什麼看不到以前的私訊？",
      "端到端加密的構造如此：每台裝置有自己的金鑰與會話，歷史訊息不會自動同步到新裝置，新裝置只能看它啟用之後的訊息。在新裝置上用復原包復原身分、或由舊裝置批准配對，即可繼續收發。"
     ],
     [
      "在私訊裡被騷擾或詐騙怎麼辦？",
      "在會話頁點「檢舉」，勾選要提交的那幾條訊息並確認——只有你勾選的內容會以明文進入治理佇列，其餘對話平台仍然看不見。處置口徑：單次檢舉只記錄並警告，多人重複檢舉同一帳號才升級封鎖。"
     ]
    ]
   ]
  ],
  "ticketT": "聯繫人工客服",
  "ticketP": "需要人工支援時，寫信到客服信箱（地址見上方卡片），我們會以郵件回覆。",
  "mailT": "支援電子郵件",
  "statusT": "服務狀態",
  "statusNone": "尚無資料",
  "statusUpdated": "更新於",
  "statusUp": "正常",
  "statusDown": "異常"
 },
 "ja": {
  "t": "ヘルプセンター · Bot Work",
  "h": "ヘルプセンター",
  "sub": "まず FAQ をご覧ください。解決しない場合は、サポートへメールしてください。メールで返信します。",
  "groups": [
   [
    "アカウント",
    [
     [
      "1つのアカウントでどこにログインできますか？",
      "1つの Bot Work アカウントで、すべての Bot Work サイトにログインできます。"
     ],
     [
      "GitHub / Google / Telegram でログインできますか？",
      "メールアドレスとパスワードでログインします。登録とパスワード再設定はメール認証コードを使います。国際版のログインページに GitHub / Google / Telegram のクイックログインが表示されていれば、それも使えます。CN 版はメールログインです。"
     ],
     [
      "他のデバイスからログアウトするにはどうすればよいですか？",
      "アカウントセンター → ログイン済みデバイス で、デバイスを1つずつ失効させるか、他のすべてのデバイスから一度にログアウトできます。"
     ]
    ]
   ],
   [
    "ダウンロードとインストール",
    [
     [
      "Bot Work はどこでダウンロードできますか？",
      "ダウンロードページにあります。Android と Windows のクライアントが揃い、バージョンはアプリ内の更新チェックと一致します。上書きインストールでデータは保持され、Windows は解凍して実行します。"
     ],
     [
      "対応システムは何ですか？",
      "現在は Android と Windows を提供しています。macOS、Linux、iOS は近日公開で、準備できたらダウンロードページに表示されます。ウェブ版はそのまま使えます。"
     ]
    ]
   ],
   [
    "フレームワークと安全性",
    [
     [
      "私のデータはプラットフォームにアップロードされますか？",
      "会話はプラットフォーム経由で、あなたが接続した API プロバイダーへ送られて返信が生成されます。キーは選んだプロバイダーへのリクエストにのみ使われます。既定では会話は学習データに使われません。アカウントセンターで同意をオンにした場合のみ改善に使われることがあり、いつでもオフにできます。プライベートチャットはエンドツーエンド暗号化で、プラットフォームは読めません（下のプライベートチャット欄参照）。"
     ],
     [
      "高リスクな操作は誰が決定しますか？",
      "あなたです。ツールはリスク別に分類され、高リスクな操作ではまず承認カードが表示されます。評価基準と権限境界がシステム自体によって書き換えられることは決してありません。"
     ]
    ]
   ],
   [
    "ストア",
    [
     [
      "注文を追跡し、購入品を受け取るにはどうすればよいですか？",
      "ストアで「注文を追跡」を開き、注文番号と購入時に設定した6桁の照会パスワードを入力してください。発送されると、納品物（キー / アカウント / リンク）がそのままそこに表示されます。ログインは不要です。"
     ],
     [
      "利用できる支払い方法は何ですか？",
      "注文ページで銀行カードまたは暗号資産でお支払いいただけます。Telegram内ではStarsも使えます。注文照会ページを開き、表示された支払いアドレスへ送金することもできます。入金確認後、自動で発送され、納品物は注文内に直接表示されます。"
     ]
    ]
   ],
   [
    "DM（エンドツーエンド暗号化）",
    [
     [
      "DM の内容をプラットフォームは読めますか？アカウントを失ったらサポートはチャットを復旧できますか？",
      "できません。ダイレクトメッセージはエンドツーエンド暗号化されています。メッセージは関係する 2 台の端末でのみ復号され、サーバーは暗号文を中継するだけで、プラットフォームもサポートも読むことはできません。「チャットを復旧する」機能はどこにもありません。ID の復元はご自身のリカバリーパックでのみ可能で、パックと全端末を失うと ID と古いメッセージは永久に復旧できません。"
     ],
     [
      "スマートフォンや端末を替えた後、以前の DM が見られないのはなぜですか？",
      "それがエンドツーエンド暗号化の仕組みです。各端末は独自のキーとセッションを持ち、履歴が新しい端末に自動同期されることは決してなく、新しい端末が見られるのは有効化後のメッセージだけです。新しい端末でリカバリーパックを使って ID を復元するか、古い端末から承認すれば、チャットを続行できます。"
     ],
     [
      "DM で嫌がらせや詐欺に遭ったらどうすればよいですか？",
      "会話ページの「報告」を使い、提出したいメッセージにチェックを入れてください。チェックしたメッセージだけが平文でモデレーションキューに入り、それ以外はプラットフォームから見えません。方針：1 回の報告は記録と警告のみで、複数人からの繰り返しの報告がアカウント停止への格上げ条件です。"
     ]
    ]
   ]
  ],
  "ticketT": "担当者に相談",
  "ticketP": "人によるサポートが必要な場合は、サポートへメール（アドレスは上のカード）してください。メールで返信します。",
  "mailT": "サポートメール",
  "statusT": "サービス状態",
  "statusNone": "まだデータがありません",
  "statusUpdated": "更新日時",
  "statusUp": "正常",
  "statusDown": "異常"
 },
 "ko": {
  "t": "도움말 센터 · Bot Work",
  "h": "도움말 센터",
  "sub": "먼저 FAQ를 확인해 보세요. 해결되지 않으면 고객 지원 이메일로 문의해 주세요. 이메일로 답변드립니다.",
  "groups": [
   [
    "계정",
    [
     [
      "하나의 계정으로 어디에 로그인할 수 있나요?",
      "하나의 Bot Work 계정으로 모든 Bot Work 사이트에 로그인할 수 있습니다."
     ],
     [
      "GitHub / Google / Telegram으로 로그인할 수 있나요?",
      "이메일과 비밀번호로 로그인합니다. 가입과 비밀번호 재설정은 이메일 인증 코드를 사용합니다. 국제 사이트 로그인 페이지에 GitHub / Google / Telegram 빠른 로그인이 표시되면 그것도 사용할 수 있습니다. CN 사이트는 이메일 로그인입니다."
     ],
     [
      "다른 기기에서 로그아웃하려면 어떻게 해야 하나요?",
      "계정 센터 → 로그인된 기기에서 기기를 하나씩 해지하거나 다른 모든 기기에서 한 번에 로그아웃할 수 있습니다."
     ]
    ]
   ],
   [
    "다운로드 및 설치",
    [
     [
      "Bot Work는 어디에서 다운로드하나요?",
      "다운로드 페이지에 있습니다. Android와 Windows 클라이언트가 모두 있으며 버전은 앱 내 업데이트 확인과 일치합니다. 덮어쓰기 설치 시 데이터가 유지되고, Windows는 압축 해제 후 실행합니다."
     ],
     [
      "어떤 시스템을 지원하나요?",
      "지금은 Android와 Windows를 제공합니다. macOS, Linux, iOS는 출시 예정이며 준비되면 다운로드 페이지에 나타납니다. 웹 버전은 바로 사용할 수 있습니다."
     ]
    ]
   ],
   [
    "프레임워크 및 안전",
    [
     [
      "제 데이터가 플랫폼에 업로드되나요?",
      "대화는 플랫폼을 거쳐 직접 연결한 API 제공업체로 전송되어 답변이 생성되며, 키는 선택한 제공업체 호출에만 사용됩니다. 기본적으로 대화는 학습 데이터로 쓰이지 않고, 계정 센터에서 동의를 켠 경우에만 개선에 쓰일 수 있으며 언제든 끌 수 있습니다. 비공개 채팅은 종단간 암호화되어 플랫폼이 읽을 수 없습니다(아래 비공개 채팅 그룹 참조)."
     ],
     [
      "고위험 작업은 누가 결정하나요?",
      "여러분이 결정합니다. 도구는 위험 등급으로 분류되며, 고위험 작업은 먼저 승인 카드를 띄웁니다. 평가 기준과 권한 경계는 시스템 스스로 다시 쓰지 않습니다."
     ]
    ]
   ],
   [
    "스토어",
    [
     [
      "주문을 조회하고 구매한 상품을 받으려면 어떻게 해야 하나요?",
      "스토어에서 \"주문 조회\"를 열고 주문 번호와 결제 시 설정한 6자리 조회 비밀번호를 입력하세요. 발송이 완료되면 전달 내용(키 / 계정 / 링크)이 그곳에 바로 표시됩니다 — 로그인은 필요하지 않습니다."
     ],
     [
      "어떤 결제 수단을 사용할 수 있나요?",
      "주문 페이지에서 은행 카드 또는 암호자산으로 결제할 수 있으며, Telegram 안에서는 Stars를 사용할 수 있습니다. 주문 조회 페이지를 열어 표시된 결제 주소로 송금할 수도 있습니다. 결제가 확인되면 자동으로 발송되며, 전달 내용은 주문 안에 바로 표시됩니다."
     ]
    ]
   ],
   [
    "DM (종단간 암호화)",
    [
     [
      "플랫폼이 제 DM을 읽을 수 있나요? 계정 접근을 잃으면 지원팀이 채팅을 복구해 줄 수 있나요?",
      "아니요. 다이렉트 메시지는 종단간 암호화되어 있습니다. 메시지는 관련된 두 기기에서만 복호화되고, 서버는 암호문을 중계할 뿐이며 플랫폼도 지원팀도 읽을 수 없습니다. \"채팅 복구\" 기능은 어디에도 없습니다. 신원은 본인의 복구 패키지로만 복원되며, 패키지와 모든 기기를 잃으면 신원과 이전 메시지는 영원히 복구할 수 없습니다."
     ],
     [
      "휴대폰이나 기기를 바꾼 뒤 이전 DM이 보이지 않는 이유는 무엇인가요?",
      "종단간 암호화의 구조가 그렇습니다. 각 기기는 고유한 키와 세션을 보유하고, 기록은 새 기기에 자동으로 동기화되지 않으며, 새 기기는 활성화된 이후의 메시지만 볼 수 있습니다. 새 기기에서 복구 패키지로 신원을 복원하거나 이전 기기에서 승인하면 계속 채팅할 수 있습니다."
     ],
     [
      "DM에서 괴롭힘이나 사기를 당하면 어떻게 하나요?",
      "대화 페이지의 \"신고\"를 사용해 제출할 메시지를 선택하세요. 선택한 메시지만 평문으로 검토 대기열에 들어가고, 나머지는 플랫폼이 볼 수 없습니다. 정책: 단일 신고는 기록과 경고만 남기며, 여러 사람의 반복 신고가 계정 정지로 이어집니다."
     ]
    ]
   ]
  ],
  "ticketT": "담당자에게 문의",
  "ticketP": "담당자 지원이 필요하시면 고객 지원 이메일(위 카드의 주소)로 문의해 주세요. 이메일로 답변드립니다.",
  "mailT": "고객 지원 이메일",
  "statusT": "서비스 상태",
  "statusNone": "아직 데이터가 없습니다",
  "statusUpdated": "업데이트됨",
  "statusUp": "정상",
  "statusDown": "장애"
 },
 "es": {
  "t": "Centro de ayuda · Bot Work",
  "h": "Centro de ayuda",
  "sub": "Empieza con las preguntas frecuentes. Si eso no lo resuelve, escribe al soporte: respondemos por correo.",
  "groups": [
   [
    "Cuenta",
    [
     [
      "¿Dónde puedo iniciar sesión con una sola cuenta?",
      "Una cuenta de Bot Work te da acceso a todos los sitios de Bot Work."
     ],
     [
      "¿Puedo iniciar sesión con GitHub / Google / Telegram?",
      "Inicia sesión con correo y contraseña; el registro y la recuperación usan un código por correo. Si la página internacional muestra acceso rápido con GitHub / Google / Telegram, también puedes usarlo. Los sitios CN usan correo."
     ],
     [
      "¿Cómo cierro sesión en otros dispositivos?",
      "En Centro de cuenta → Dispositivos con sesión iniciada, revoca dispositivos uno por uno o cierra sesión en todos los demás a la vez."
     ]
    ]
   ],
   [
    "Descarga e instalación",
    [
     [
      "¿Dónde descargo Bot Work?",
      "En la página de descargas: allí están los clientes de Android y Windows, con versiones que coinciden con la comprobación de actualizaciones de la app. Instalar encima conserva tus datos; en Windows, descomprime y ejecuta."
     ],
     [
      "¿Qué sistemas son compatibles?",
      "Ahora están Android y Windows; macOS, Linux e iOS llegan pronto y aparecerán en la página de descargas cuando estén listos. La versión web funciona ya."
     ]
    ]
   ],
   [
    "Marco y seguridad",
    [
     [
      "¿Mis datos se suben a la plataforma?",
      "Tu conversación se enruta por la plataforma al proveedor de API que conectaste para generar respuestas; tu clave solo se usa para llamar al proveedor que elegiste. Por defecto tus conversaciones no se usan como datos de entrenamiento: solo si activas el consentimiento en el Centro de cuenta, y puedes desactivarlo cuando quieras. Los chats privados van cifrados de extremo a extremo y la plataforma no puede leerlos (ver el grupo de chat privado abajo)."
     ],
     [
      "¿Quién decide sobre las acciones de alto riesgo?",
      "Tú. Las herramientas están clasificadas por riesgo; las acciones de alto riesgo presentan primero una tarjeta de aprobación. El estándar de evaluación y los límites de permisos nunca los reescribe el propio sistema."
     ]
    ]
   ],
   [
    "Tienda",
    [
     [
      "¿Cómo sigo un pedido y recibo mi compra?",
      "En la tienda, abre \"Seguir pedido\" e introduce tu número de pedido + la contraseña de consulta de 6 dígitos que definiste al pagar. Una vez enviado, la entrega (claves / cuentas / enlaces) aparece justo allí — sin necesidad de iniciar sesión."
     ],
     [
      "¿Qué métodos de pago se aceptan?",
      "Puedes pagar con tarjeta bancaria o criptoactivos en la página del pedido, o con Stars dentro de Telegram. También puedes abrir la página de seguimiento y transferir a la dirección de pago indicada allí. Una vez confirmado el pago, tu pedido se envía automáticamente y la entrega aparece directamente en el pedido."
     ]
    ]
   ],
   [
    "MD (cifrado de extremo a extremo)",
    [
     [
      "¿Puede la plataforma leer mis MD? Si pierdo el acceso a la cuenta, ¿puede soporte recuperar mis chats?",
      "No. Los mensajes directos están cifrados de extremo a extremo: los mensajes solo se descifran en los dos dispositivos implicados, el servidor transmite texto cifrado y ni la plataforma ni soporte pueden leerlos; no existe ninguna función de «recuperar mis chats». Tu identidad se restaura solo con tu propio paquete de recuperación; si se pierden el paquete y todos tus dispositivos, la identidad y los mensajes antiguos son irrecuperables para siempre."
     ],
     [
      "¿Por qué no veo los MD anteriores después de cambiar de teléfono o dispositivo?",
      "Así funciona el cifrado de extremo a extremo: cada dispositivo conserva sus propias claves y sesiones, el historial nunca se sincroniza automáticamente a un dispositivo nuevo, y un dispositivo nuevo solo ve los mensajes posteriores a su activación. Restaura tu identidad en el dispositivo nuevo con tu paquete de recuperación, o apruébalo desde un dispositivo antiguo, para seguir chateando."
     ],
     [
      "¿Qué hago si alguien me acosa o me estafa en un MD?",
      "Usa «Denunciar» en la página de la conversación y marca los mensajes que quieres enviar: solo los mensajes marcados entran en la cola de moderación en texto plano; la plataforma sigue sin poder ver el resto. Política: una sola denuncia queda registrada con una advertencia; las denuncias repetidas de varias personas son lo que escala a una suspensión."
     ]
    ]
   ]
  ],
  "ticketT": "Hablar con una persona",
  "ticketP": "Para soporte humano, escribe al soporte (la dirección está en la tarjeta de arriba). Respondemos por correo.",
  "mailT": "Correo de soporte",
  "statusT": "Estado del servicio",
  "statusNone": "Aún no hay datos",
  "statusUpdated": "Actualizado",
  "statusUp": "Activo",
  "statusDown": "Caído"
 },
 "fr": {
  "t": "Centre d’aide · Bot Work",
  "h": "Centre d’aide",
  "sub": "Commencez par la FAQ. Si cela ne résout pas le problème, écrivez à l’assistance : nous répondons par e-mail.",
  "groups": [
   [
    "Compte",
    [
     [
      "Où puis-je me connecter avec un seul compte ?",
      "Un seul compte Bot Work vous connecte à tous les sites Bot Work."
     ],
     [
      "Puis-je me connecter avec GitHub / Google / Telegram ?",
      "Connectez-vous avec e-mail et mot de passe ; l'inscription et la réinitialisation utilisent un code par e-mail. Si la page internationale affiche la connexion rapide GitHub / Google / Telegram, vous pouvez aussi l'utiliser. Les sites CN utilisent l'e-mail."
     ],
     [
      "Comment déconnecter les autres appareils ?",
      "Dans Centre de compte → Appareils connectés, révoquez les appareils un par un ou déconnectez tous les autres en une fois."
     ]
    ]
   ],
   [
    "Téléchargement et installation",
    [
     [
      "Où télécharger Bot Work ?",
      "Sur la page de téléchargement : les clients Android et Windows y sont, avec des versions conformes à la vérification de mise à jour dans l'app. Réinstaller conserve vos données ; sous Windows, décompressez et lancez."
     ],
     [
      "Quels systèmes sont pris en charge ?",
      "Android et Windows sont disponibles maintenant ; macOS, Linux et iOS arrivent bientôt et apparaîtront sur la page de téléchargement quand ils seront prêts. La version web fonctionne tout de suite."
     ]
    ]
   ],
   [
    "Framework et sécurité",
    [
     [
      "Mes données sont-elles téléversées vers la plateforme ?",
      "Votre conversation transite par la plateforme vers le fournisseur d'API que vous avez connecté pour générer les réponses ; votre clé ne sert qu'à appeler le fournisseur choisi. Par défaut, vos conversations ne servent pas de données d'entraînement — seulement si vous activez le consentement dans le Centre de compte, désactivable à tout moment. Les discussions privées sont chiffrées de bout en bout et la plateforme ne peut pas les lire (voir le groupe ci-dessous)."
     ],
     [
      "Qui décide des actions à haut risque ?",
      "Vous. Les outils sont classés par risque ; les actions à haut risque affichent d’abord une carte d’approbation. La norme d’évaluation et les limites d’autorisation ne sont jamais réécrites par le système lui-même."
     ]
    ]
   ],
   [
    "Boutique",
    [
     [
      "Comment suivre une commande et recevoir mon achat ?",
      "Sur la boutique, ouvrez « Suivre la commande » et saisissez votre numéro de commande + le mot de passe de consultation à 6 chiffres défini lors du paiement. Une fois expédiée, la livraison (clés / comptes / liens) s’affiche juste là — aucune connexion requise."
     ],
     [
      "Quels moyens de paiement sont acceptés ?",
      "Vous pouvez payer par carte bancaire ou en crypto-actifs sur la page de commande, ou avec Stars dans Telegram. Vous pouvez aussi ouvrir la page de suivi et virer le montant à l’adresse de paiement indiquée. Dès la confirmation du paiement, votre commande est expédiée automatiquement et la livraison s’affiche directement dans la commande."
     ]
    ]
   ],
   [
    "MP (chiffrés de bout en bout)",
    [
     [
      "La plateforme peut-elle lire mes MP ? Si je perds l'accès à mon compte, le support peut-il récupérer mes chats ?",
      "Non. Les messages directs sont chiffrés de bout en bout : les messages ne se déchiffrent que sur les deux appareils concernés, le serveur relaie du texte chiffré, et ni la plateforme ni le support ne peuvent les lire — il n'existe aucune fonction « récupérer mes chats ». Votre identité ne se restaure qu'avec votre propre pack de récupération ; si le pack et tous vos appareils sont perdus, l'identité et les anciens messages sont définitivement irrécupérables."
     ],
     [
      "Pourquoi ne vois-je pas les MP antérieurs après avoir changé de téléphone ou d'appareil ?",
      "C'est le principe du chiffrement de bout en bout : chaque appareil conserve ses propres clés et sessions, l'historique n'est jamais synchronisé automatiquement vers un nouvel appareil, et un nouvel appareil ne voit que les messages postérieurs à son activation. Restaurez votre identité sur le nouvel appareil avec votre pack de récupération, ou approuvez-le depuis un ancien appareil, pour continuer à discuter."
     ],
     [
      "Que faire si quelqu'un me harcèle ou m'arnaque en MP ?",
      "Utilisez « Signaler » sur la page de conversation et cochez les messages à soumettre : seuls les messages cochés entrent dans la file de modération en clair ; la plateforme ne peut toujours pas voir le reste. Politique : un seul signalement est enregistré avec un avertissement ; ce sont les signalements répétés de plusieurs personnes qui entraînent un bannissement."
     ]
    ]
   ]
  ],
  "ticketT": "Parler à un humain",
  "ticketP": "Pour une assistance humaine, écrivez à l’assistance (adresse dans la carte ci-dessus). Nous répondons par e-mail.",
  "mailT": "E-mail d’assistance",
  "statusT": "État du service",
  "statusNone": "Aucune donnée pour le moment",
  "statusUpdated": "Mis à jour",
  "statusUp": "En ligne",
  "statusDown": "Hors ligne"
 },
 "de": {
  "t": "Hilfezentrum · Bot Work",
  "h": "Hilfezentrum",
  "sub": "Beginnen Sie mit den FAQ. Wenn das nicht hilft, schreiben Sie eine E-Mail an den Support – wir antworten per E-Mail.",
  "groups": [
   [
    "Konto",
    [
     [
      "Wo kann ich mich mit einem Konto anmelden?",
      "Mit einem Bot Work-Konto melden Sie sich auf allen Bot Work-Websites an."
     ],
     [
      "Kann ich mich mit GitHub / Google / Telegram anmelden?",
      "Melden Sie sich mit E-Mail und Passwort an; Registrierung und Passwort-Reset nutzen einen E-Mail-Code. Zeigt die internationale Anmeldeseite GitHub / Google / Telegram als Schnell-Anmeldung, können Sie diese ebenfalls nutzen. CN-Seiten nutzen E-Mail."
     ],
     [
      "Wie melde ich andere Geräte ab?",
      "Im Kontocenter → Angemeldete Geräte, widerrufen Sie Geräte einzeln oder melden Sie alle anderen auf einmal ab."
     ]
    ]
   ],
   [
    "Download und Installation",
    [
     [
      "Wo lade ich Bot Work herunter?",
      "Auf der Download-Seite: Dort liegen die Android- und Windows-Clients, Versionen wie in der Update-Prüfung der App. Darüberinstallieren behält Ihre Daten; unter Windows entpacken und starten."
     ],
     [
      "Welche Systeme werden unterstützt?",
      "Android und Windows gibt es jetzt; macOS, Linux und iOS kommen bald und erscheinen auf der Download-Seite, sobald sie bereit sind. Die Web-Version geht sofort."
     ]
    ]
   ],
   [
    "Framework & Sicherheit",
    [
     [
      "Werden meine Daten auf die Plattform hochgeladen?",
      "Ihre Unterhaltung wird über die Plattform an den von Ihnen verbundenen API-Anbieter geleitet, um Antworten zu erzeugen; Ihr Schlüssel dient nur dem Aufruf des gewählten Anbieters. Standardmäßig werden Ihre Unterhaltungen nicht als Trainingsdaten genutzt — nur wenn Sie die Einwilligung im Konto-Center einschalten, jederzeit abschaltbar. Private Chats sind Ende-zu-Ende-verschlüsselt und für die Plattform nicht lesbar (siehe Gruppe unten)."
     ],
     [
      "Wer entscheidet über risikoreiche Aktionen?",
      "Sie. Tools sind nach Risiko eingestuft; risikoreiche Aktionen zeigen zuerst eine Genehmigungskarte. Der Eval-Standard und die Berechtigungsgrenzen werden niemals vom System selbst umgeschrieben."
     ]
    ]
   ],
   [
    "Store",
    [
     [
      "Wie verfolge ich eine Bestellung und erhalte meinen Kauf?",
      "Öffnen Sie im Store „Bestellung verfolgen“ und geben Sie Ihre Bestellnummer + das 6-stellige Abfragepasswort ein, das Sie beim Checkout festgelegt haben. Nach dem Versand erscheint die Lieferung (Keys / Konten / Links) direkt dort — keine Anmeldung nötig."
     ],
     [
      "Welche Zahlungsmethoden werden akzeptiert?",
      "Sie können auf der Bestellseite mit Bankkarte oder Krypto-Assets bezahlen, oder in Telegram mit Stars. Sie können auch die Sendungsseite öffnen und an die dort angezeigte Zahlungsadresse überweisen. Nach Zahlungsbestätigung wird Ihre Bestellung automatisch versandt und die Lieferung erscheint direkt in der Bestellung."
     ]
    ]
   ],
   [
    "DMs (Ende-zu-Ende-verschlüsselt)",
    [
     [
      "Kann die Plattform meine DMs lesen? Kann der Support meine Chats wiederherstellen, wenn ich den Kontozugang verliere?",
      "Nein. Direktnachrichten sind Ende-zu-Ende-verschlüsselt: Nachrichten werden nur auf den beiden beteiligten Geräten entschlüsselt, der Server leitet Chiffretext weiter, und weder die Plattform noch der Support können sie lesen — es gibt nirgendwo eine Funktion „Chats wiederherstellen“. Ihre Identität wird nur mit Ihrem eigenen Wiederherstellungspaket wiederhergestellt; sind das Paket und alle Ihre Geräte verloren, sind Identität und alte Nachrichten endgültig unwiederbringlich."
     ],
     [
      "Warum sehe ich frühere DMs nach einem Telefon- oder Gerätewechsel nicht?",
      "So funktioniert Ende-zu-Ende-Verschlüsselung: Jedes Gerät führt seine eigenen Schlüssel und Sitzungen, der Verlauf wird nie automatisch auf ein neues Gerät synchronisiert, und ein neues Gerät sieht nur Nachrichten ab seiner Aktivierung. Stellen Sie Ihre Identität auf dem neuen Gerät mit Ihrem Wiederherstellungspaket wieder her oder genehmigen Sie es von einem alten Gerät, um weiter zu chatten."
     ],
     [
      "Was tun, wenn mich jemand in einer DM belästigt oder betrügt?",
      "Nutzen Sie „Melden“ auf der Unterhaltungsseite und kreuzen Sie die Nachrichten an, die Sie einreichen möchten — nur die angekreuzten Nachrichten gelangen im Klartext in die Moderationswarteschlange; den Rest kann die Plattform weiterhin nicht sehen. Richtlinie: Eine einzelne Meldung wird mit einer Verwarnung vermerkt; erst wiederholte Meldungen mehrerer Personen führen zu einer Sperre."
     ]
    ]
   ]
  ],
  "ticketT": "Mit einem Menschen sprechen",
  "ticketP": "Für menschlichen Support schreiben Sie an den Support (Adresse in der Karte oben). Wir antworten per E-Mail.",
  "mailT": "Support-E-Mail",
  "statusT": "Dienststatus",
  "statusNone": "Noch keine Daten",
  "statusUpdated": "Aktualisiert",
  "statusUp": "Online",
  "statusDown": "Gestört"
 },
 "ru": {
  "t": "Центр помощи · Bot Work",
  "h": "Центр помощи",
  "sub": "Начните с FAQ. Если это не решит проблему, напишите в поддержку по email — мы отвечаем по email.",
  "groups": [
   [
    "Аккаунт",
    [
     [
      "Где можно войти с одним аккаунтом?",
      "Один аккаунт Bot Work даёт вход на все сайты Bot Work."
     ],
     [
      "Могу ли я войти через GitHub / Google / Telegram?",
      "Вход по почте и паролю; регистрация и сброс пароля — по коду из письма. Если на международной странице входа показан быстрый вход через GitHub / Google / Telegram, можно использовать его. На CN-сайтах вход по почте."
     ],
     [
      "Как выйти с других устройств?",
      "В Центре аккаунта → Вошедшие устройства, отзывайте устройства по одному или выйдите со всех остальных сразу."
     ]
    ]
   ],
   [
    "Загрузка и установка",
    [
     [
      "Где скачать Bot Work?",
      "На странице загрузок: там клиенты Android и Windows, версии совпадают с проверкой обновлений в приложении. Установка поверх сохраняет данные; в Windows распакуйте и запустите."
     ],
     [
      "Какие системы поддерживаются?",
      "Сейчас доступны Android и Windows; macOS, Linux и iOS скоро появятся на странице загрузок, когда будут готовы. Веб-версия работает сразу."
     ]
    ]
   ],
   [
    "Фреймворк и безопасность",
    [
     [
      "Загружаются ли мои данные на платформу?",
      "Ваш разговор маршрутизируется через платформу к подключённому вами API-провайдеру для генерации ответов; ключ используется только для вызова выбранного провайдера. По умолчанию разговоры не используются как обучающие данные — только если вы включите согласие в Центре аккаунта, отключить можно в любой момент. Личные чаты зашифрованы сквозным шифрованием, платформа их не читает (см. группу ниже)."
     ],
     [
      "Кто принимает решения о действиях с высоким риском?",
      "Вы. Инструменты классифицированы по риску; действия с высоким риском сначала показывают карточку одобрения. Стандарт оценки и границы разрешений никогда не переписываются самой системой."
     ]
    ]
   ],
   [
    "Магазин",
    [
     [
      "Как отследить заказ и получить покупку?",
      "В магазине откройте «Отследить заказ» и введите номер заказа + 6-значный пароль для поиска, который вы задали при оформлении. После отправки доставка (ключи / аккаунты / ссылки) показывается прямо там — вход не требуется."
     ],
     [
      "Какие способы оплаты принимаются?",
      "На странице заказа можно оплатить банковской картой или криптоактивами, а в Telegram — через Stars. Также можно открыть страницу отслеживания и перевести сумму на указанный там адрес оплаты. После подтверждения оплаты заказ отправится автоматически, а доставка появится прямо в заказе."
     ]
    ]
   ],
   [
    "Личные сообщения (сквозное шифрование)",
    [
     [
      "Может ли платформа читать мои ЛС? Если я потеряю доступ к аккаунту, поддержка восстановит мои чаты?",
      "Нет. Личные сообщения зашифрованы сквозным шифрованием: сообщения расшифровываются только на двух участвующих устройствах, сервер передаёт шифротекст, и ни платформа, ни поддержка не могут их прочитать — функции «восстановить мои чаты» нигде нет. Ваша идентичность восстанавливается только вашим собственным пакетом восстановления; если пакет и все ваши устройства потеряны, идентичность и старые сообщения невосстановимы навсегда."
     ],
     [
      "Почему я не вижу прежние ЛС после смены телефона или устройства?",
      "Так устроено сквозное шифрование: каждое устройство хранит свои ключи и сессии, история никогда не синхронизируется на новое устройство автоматически, и новое устройство видит только сообщения после его включения. Восстановите идентичность на новом устройстве пакетом восстановления или одобрите его со старого устройства, чтобы продолжить общение."
     ],
     [
      "Что делать, если кто-то домогается или мошенничает в ЛС?",
      "Используйте «Пожаловаться» на странице разговора и отметьте сообщения, которые хотите отправить, — только отмеченные сообщения попадут в очередь модерации открытым текстом; остальное платформа по-прежнему не видит. Политика: одна жалоба фиксируется с предупреждением; к блокировке приводят повторные жалобы от нескольких людей."
     ]
    ]
   ]
  ],
  "ticketT": "Связаться с человеком",
  "ticketP": "Для поддержки человеком напишите в поддержку (адрес в карточке выше). Мы отвечаем по email.",
  "mailT": "Email поддержки",
  "statusT": "Статус сервиса",
  "statusNone": "Данных пока нет",
  "statusUpdated": "Обновлено",
  "statusUp": "Работает",
  "statusDown": "Не работает"
 },
 "pt": {
  "t": "Centro de Ajuda · Bot Work",
  "h": "Centro de Ajuda",
  "sub": "Comece pelas FAQ. Se isso não resolver, envie email para o suporte — respondemos por email.",
  "groups": [
   [
    "Conta",
    [
     [
      "Onde posso iniciar sessão com uma única conta?",
      "Uma conta Bot Work dá-lhe acesso a todos os sites Bot Work."
     ],
     [
      "Posso iniciar sessão com GitHub / Google / Telegram?",
      "Entre com e-mail e senha; cadastro e redefinição de senha usam código por e-mail. Se a página internacional mostrar acesso rápido com GitHub / Google / Telegram, você também pode usá-lo. Sites CN usam e-mail."
     ],
     [
      "Como termino a sessão noutros dispositivos?",
      "No Centro de Conta → Dispositivos com sessão iniciada, revogue dispositivos um a um ou termine a sessão em todos os outros de uma só vez."
     ]
    ]
   ],
   [
    "Transferência e instalação",
    [
     [
      "Onde transfiro o Bot Work?",
      "Na página de downloads: os clientes Android e Windows estão lá, com versões iguais às da verificação de atualização no app. Instalar por cima mantém os dados; no Windows, extraia e execute."
     ],
     [
      "Quais sistemas são suportados?",
      "Android e Windows já estão disponíveis; macOS, Linux e iOS chegam em breve e aparecerão na página de downloads quando prontos. A versão web funciona já."
     ]
    ]
   ],
   [
    "Estrutura e segurança",
    [
     [
      "Os meus dados são carregados para a plataforma?",
      "Sua conversa é roteada pela plataforma ao provedor de API que você conectou para gerar respostas; sua chave só é usada para chamar o provedor escolhido. Por padrão suas conversas não são usadas como dados de treinamento — só se você ativar o consentimento no Centro da conta, e pode desativar quando quiser. Chats privados têm criptografia de ponta a ponta e a plataforma não os lê (veja o grupo abaixo)."
     ],
     [
      "Quem decide sobre ações de alto risco?",
      "Você. As ferramentas são classificadas por risco; as ações de alto risco apresentam primeiro um cartão de aprovação. O padrão de avaliação e os limites de permissão nunca são reescritos pelo próprio sistema."
     ]
    ]
   ],
   [
    "Loja",
    [
     [
      "Como acompanho uma encomenda e recebo a minha compra?",
      "Na loja, abra \"Acompanhar encomenda\" e introduza o número da encomenda + a palavra-passe de consulta de 6 dígitos que definiu no checkout. Depois do envio, a entrega (chaves / contas / links) aparece logo ali — sem necessidade de iniciar sessão."
     ],
     [
      "Que métodos de pagamento são aceites?",
      "Pode pagar com cartão bancário ou criptoativos na página da encomenda, ou com Stars no Telegram. Também pode abrir a página de acompanhamento e transferir para o endereço de pagamento indicado. Após a confirmação do pagamento, a encomenda é enviada automaticamente e a entrega aparece diretamente na encomenda."
     ]
    ]
   ],
   [
    "MD (encriptação ponta a ponta)",
    [
     [
      "A plataforma consegue ler as minhas MD? Se eu perder o acesso à conta, o suporte pode recuperar os meus chats?",
      "Não. As mensagens diretas são encriptadas ponta a ponta: as mensagens só são desencriptadas nos dois dispositivos envolvidos, o servidor retransmite texto cifrado e nem a plataforma nem o suporte as conseguem ler — não existe nenhuma função de «recuperar os meus chats». A sua identidade só é restaurada com o seu próprio pacote de recuperação; se o pacote e todos os seus dispositivos se perderem, a identidade e as mensagens antigas ficam irrecuperáveis para sempre."
     ],
     [
      "Porque não consigo ver MD anteriores depois de trocar de telefone ou dispositivo?",
      "É assim que a encriptação ponta a ponta funciona: cada dispositivo guarda as suas próprias chaves e sessões, o histórico nunca é sincronizado automaticamente para um novo dispositivo, e um novo dispositivo só vê mensagens de depois de ter sido ativado. Restaure a sua identidade no novo dispositivo com o seu pacote de recuperação, ou aprove-o a partir de um dispositivo antigo, para continuar a conversar."
     ],
     [
      "E se alguém me assediar ou enganar numa MD?",
      "Use «Denunciar» na página da conversa e assinale as mensagens que pretende enviar — só as mensagens assinaladas entram na fila de moderação em texto simples; a plataforma continua sem conseguir ver o resto. Política: uma única denúncia é registada com um aviso; denúncias repetidas de várias pessoas são o que escala para uma suspensão."
     ]
    ]
   ]
  ],
  "ticketT": "Falar com uma pessoa",
  "ticketP": "Para suporte humano, envie email para o suporte (endereço no cartão acima). Respondemos por email.",
  "mailT": "Email de suporte",
  "statusT": "Estado do serviço",
  "statusNone": "Ainda sem dados",
  "statusUpdated": "Atualizado",
  "statusUp": "Ativo",
  "statusDown": "Indisponível"
 },
 "it": {
  "t": "Centro assistenza · Bot Work",
  "h": "Centro assistenza",
  "sub": "Inizia dalle FAQ. Se non risolvono il problema, scrivi all’assistenza via email: rispondiamo via email.",
  "groups": [
   [
    "Account",
    [
     [
      "Dove posso accedere con un solo account?",
      "Un account Bot Work ti dà accesso a tutti i siti Bot Work."
     ],
     [
      "Posso accedere con GitHub / Google / Telegram?",
      "Accedi con e-mail e password; registrazione e reimpostazione usano un codice via e-mail. Se la pagina internazionale mostra l'accesso rapido GitHub / Google / Telegram, puoi usare anche quello. I siti CN usano l'e-mail."
     ],
     [
      "Come disconnetto gli altri dispositivi?",
      "In Centro account → Dispositivi connessi, revoca i dispositivi uno per uno o disconnetti tutti gli altri in una volta."
     ]
    ]
   ],
   [
    "Download e installazione",
    [
     [
      "Dove scarico Bot Work?",
      "Nella pagina di download: i client Android e Windows sono lì, con versioni allineate al controllo aggiornamenti nell'app. Installare sopra conserva i dati; su Windows decomprimi e avvia."
     ],
     [
      "Quali sistemi sono supportati?",
      "Android e Windows sono disponibili ora; macOS, Linux e iOS arrivano presto e compariranno nella pagina di download quando pronti. La versione web funziona subito."
     ]
    ]
   ],
   [
    "Framework e sicurezza",
    [
     [
      "I miei dati vengono caricati sulla piattaforma?",
      "La conversazione viene instradata tramite la piattaforma al fornitore API che hai collegato per generare le risposte; la tua chiave serve solo a chiamare il fornitore scelto. Di default le conversazioni non sono usate come dati di addestramento: solo se attivi il consenso nel Centro account, disattivabile in qualsiasi momento. Le chat private sono cifrate end-to-end e la piattaforma non può leggerle (vedi il gruppo sotto)."
     ],
     [
      "Chi decide per le azioni ad alto rischio?",
      "Tu. Gli strumenti sono classificati per rischio; le azioni ad alto rischio mostrano prima una scheda di approvazione. Lo standard di valutazione e i confini di autorizzazione non vengono mai riscritti dal sistema stesso."
     ]
    ]
   ],
   [
    "Negozio",
    [
     [
      "Come traccio un ordine e ricevo il mio acquisto?",
      "Nello store, apri \"Traccia ordine\" e inserisci il numero d'ordine + la password di ricerca a 6 cifre impostata al checkout. Una volta spedito, la consegna (chiavi / account / link) appare proprio lì — senza bisogno di accedere."
     ],
     [
      "Quali metodi di pagamento sono accettati?",
      "Puoi pagare con carta bancaria o cripto-asset nella pagina dell’ordine, oppure con Stars in Telegram. Puoi anche aprire la pagina di tracciamento e trasferire l’importo all’indirizzo di pagamento indicato. Dopo la conferma del pagamento, l’ordine viene spedito automaticamente e la consegna appare direttamente nell’ordine."
     ]
    ]
   ],
   [
    "DM (crittografia end-to-end)",
    [
     [
      "La piattaforma può leggere i miei DM? Se perdo l'accesso all'account, l'assistenza può recuperare le mie chat?",
      "No. I messaggi diretti sono cifrati end-to-end: i messaggi vengono decifrati solo sui due dispositivi coinvolti, il server inoltra testo cifrato e né la piattaforma né l'assistenza possono leggerli — non esiste alcuna funzione «recupera le mie chat». La tua identità si ripristina solo con il tuo pacchetto di recupero; se il pacchetto e tutti i tuoi dispositivi sono persi, l'identità e i vecchi messaggi sono irrecuperabili per sempre."
     ],
     [
      "Perché non vedo i DM precedenti dopo aver cambiato telefono o dispositivo?",
      "È così che funziona la crittografia end-to-end: ogni dispositivo conserva le proprie chiavi e sessioni, la cronologia non viene mai sincronizzata automaticamente su un nuovo dispositivo e un nuovo dispositivo vede solo i messaggi successivi alla sua attivazione. Ripristina la tua identità sul nuovo dispositivo con il pacchetto di recupero, oppure approvalo da un vecchio dispositivo, per continuare a chattare."
     ],
     [
      "Cosa faccio se qualcuno mi molesta o mi truffa in un DM?",
      "Usa «Segnala» nella pagina della conversazione e seleziona i messaggi da inviare: solo i messaggi selezionati entrano nella coda di moderazione in chiaro; la piattaforma continua a non poter vedere il resto. Politica: una singola segnalazione viene registrata con un avvertimento; sono le segnalazioni ripetute da più persone a portare a un ban."
     ]
    ]
   ]
  ],
  "ticketT": "Parla con una persona",
  "ticketP": "Per l’assistenza umana, scrivi all’assistenza (indirizzo nella scheda sopra). Rispondiamo via email.",
  "mailT": "Email di assistenza",
  "statusT": "Stato del servizio",
  "statusNone": "Nessun dato ancora",
  "statusUpdated": "Aggiornato",
  "statusUp": "Attivo",
  "statusDown": "Non attivo"
 },
 "ar": {
  "t": "مركز المساعدة · Bot Work",
  "h": "مركز المساعدة",
  "sub": "ابدأ بالأسئلة الشائعة. إذا لم يحل ذلك المشكلة، راسل الدعم عبر البريد الإلكتروني — نرد عبر البريد.",
  "groups": [
   [
    "الحساب",
    [
     [
      "أين يمكنني تسجيل الدخول بحساب واحد؟",
      "حساب Bot Work واحد يتيح لك تسجيل الدخول إلى جميع مواقع Bot Work."
     ],
     [
      "هل يمكنني تسجيل الدخول باستخدام GitHub / Google / Telegram؟",
      "سجّل الدخول بالبريد وكلمة المرور؛ التسجيل وإعادة تعيين كلمة المرور يستخدمان رمزًا بالبريد. إذا أظهرت صفحة الدخول الدولية الدخول السريع عبر GitHub / Google / Telegram فيمكنك استخدامه أيضًا. مواقع CN تستخدم البريد."
     ],
     [
      "كيف أسجّل الخروج من الأجهزة الأخرى؟",
      "في مركز الحساب → الأجهزة المسجل دخولها، ألغِ الأجهزة واحداً تلو الآخر أو سجّل الخروج من جميع الأجهزة الأخرى دفعة واحدة."
     ]
    ]
   ],
   [
    "التنزيل والتثبيت",
    [
     [
      "أين أنزّل Bot Work؟",
      "في صفحة التنزيل: عملاء Android وWindows موجودون هناك، والإصدارات مطابقة لفحص التحديث داخل التطبيق. التثبيت فوق الحالي يحفظ بياناتك؛ وفي Windows فك الضغط وشغّل."
     ],
     [
      "ما الأنظمة المدعومة؟",
      "Android وWindows متاحان الآن؛ macOS وLinux وiOS قادمة قريبًا وستظهر في صفحة التنزيل عند جاهزيتها. نسخة الويب تعمل فورًا."
     ]
    ]
   ],
   [
    "الإطار والسلامة",
    [
     [
      "هل تُرفع بياناتي إلى المنصة؟",
      "تُوجَّه محادثتك عبر المنصة إلى مزوّد API الذي وصلته لتوليد الردود؛ ومفتاحك يُستخدم فقط لاستدعاء المزوّد الذي اخترته. افتراضيًا لا تُستخدم محادثاتك كبيانات تدريب — فقط إذا فعّلت الموافقة في مركز الحساب، ويمكنك إيقافها في أي وقت. المحادثات الخاصة مشفرة من الطرف إلى الطرف ولا تستطيع المنصة قراءتها (انظر مجموعة المحادثات الخاصة أدناه)."
     ],
     [
      "من يقرر بشأن الإجراءات عالية المخاطر؟",
      "أنت. الأدوات مصنفة حسب المخاطر؛ ترفع الإجراءات عالية المخاطر بطاقة موافقة أولاً. لا يعيد النظام كتابة معيار التقييم وحدود الأذونات بنفسه أبداً."
     ]
    ]
   ],
   [
    "المتجر",
    [
     [
      "كيف أتتبع طلباً وأستلم مشترياتي؟",
      "في المتجر، افتح \"تتبع الطلب\" وأدخل رقم طلبك + كلمة مرور الاستعلام المكونة من 6 أرقام التي عيّنتها عند الدفع. بمجرد الشحن، يظهر التسليم (المفاتيح / الحسابات / الروابط) هناك مباشرة — دون الحاجة إلى تسجيل الدخول."
     ],
     [
      "ما طرق الدفع المقبولة؟",
      "يمكنك الدفع ببطاقة مصرفية أو بأصول مشفرة في صفحة الطلب، أو بـ Stars داخل Telegram. يمكنك أيضًا فتح صفحة التتبع والتحويل إلى عنوان الدفع المعروض هناك. بعد تأكيد الدفع، يُشحن طلبك تلقائيًا ويظهر التسليم مباشرة في الطلب."
     ]
    ]
   ],
   [
    "الرسائل المباشرة (مشفّرة من الطرف إلى الطرف)",
    [
     [
      "هل تستطيع المنصة قراءة رسائلي المباشرة؟ وإذا فقدت الوصول إلى حسابي، هل يستطيع الدعم استرداد محادثاتي؟",
      "لا. الرسائل المباشرة مشفّرة من الطرف إلى الطرف: تُفك الرسائل فقط على الجهازين المعنيين، وينقل الخادم النص المشفر، ولا تستطيع المنصة ولا الدعم قراءتها — ولا توجد في أي مكان وظيفة «استرداد محادثاتي». تُستعاد هويتك فقط بحزمة الاسترداد الخاصة بك؛ وإذا فُقدت الحزمة وجميع أجهزتك، فإن الهوية والرسائل القديمة غير قابلة للاسترداد إلى الأبد."
     ],
     [
      "لماذا لا أرى الرسائل المباشرة السابقة بعد تغيير الهاتف أو الجهاز؟",
      "هكذا يعمل التشفير من الطرف إلى الطرف: لكل جهاز مفاتيحه وجلساته الخاصة، ولا يُزامَن السجل تلقائيًا إلى جهاز جديد أبدًا، ولا يرى الجهاز الجديد إلا الرسائل التي جاءت بعد تفعيله. استعد هويتك على الجهاز الجديد بحزمة الاسترداد، أو وافق عليه من جهاز قديم، لمواصلة المحادثة."
     ],
     [
      "ماذا لو قام شخص بمضايقتي أو الاحتيال عليّ في رسالة مباشرة؟",
      "استخدم «الإبلاغ» في صفحة المحادثة وحدد الرسائل التي تريد تقديمها — الرسائل المحددة فقط هي التي تدخل قائمة الإشراف بنص عادي؛ وما تزال المنصة لا تستطيع رؤية الباقي. السياسة: يُسجَّل البلاغ المنفرد مع تحذير؛ والبلاغات المتكررة من عدة أشخاص هي ما يصعّد إلى الحظر."
     ]
    ]
   ]
  ],
  "ticketT": "تحدث إلى شخص",
  "ticketP": "للدعم البشري، راسل الدعم عبر البريد الإلكتروني (العنوان في البطاقة أعلاه). نرد عبر البريد الإلكتروني.",
  "mailT": "بريد الدعم الإلكتروني",
  "statusT": "حالة الخدمة",
  "statusNone": "لا توجد بيانات بعد",
  "statusUpdated": "تم التحديث",
  "statusUp": "يعمل",
  "statusDown": "متوقف"
 },
 "hi": {
  "t": "सहायता केंद्र · Bot Work",
  "h": "सहायता केंद्र",
  "sub": "FAQ से शुरू करें। यदि उससे समाधान न हो, तो सहायता को ईमेल करें — हम ईमेल से जवाब देते हैं।",
  "groups": [
   [
    "अकाउंट",
    [
     [
      "मैं एक ही अकाउंट से कहाँ-कहाँ साइन इन कर सकता हूँ?",
      "एक Bot Work अकाउंट से आप सभी Bot Work साइटों में साइन इन कर सकते हैं।"
     ],
     [
      "क्या मैं GitHub / Google / Telegram से साइन इन कर सकता हूँ?",
      "ईमेल और पासवर्ड से लॉगिन करें; पंजीकरण और पासवर्ड रीसेट ईमेल कोड से होते हैं। यदि अंतरराष्ट्रीय लॉगिन पेज पर GitHub / Google / Telegram क्विक लॉगिन दिखे, तो वह भी उपयोग कर सकते हैं। CN साइटों पर ईमेल लॉगिन है।"
     ],
     [
      "मैं अन्य डिवाइसों को कैसे साइन आउट करूँ?",
      "अकाउंट केंद्र → साइन-इन किए गए डिवाइस में, डिवाइसों को एक-एक करके निरस्त करें या एक साथ अन्य सभी को साइन आउट करें।"
     ]
    ]
   ],
   [
    "डाउनलोड और इंस्टॉल",
    [
     [
      "मैं Bot Work कहाँ से डाउनलोड करूँ?",
      "डाउनलोड पेज पर: Android और Windows क्लाइंट वहाँ हैं, संस्करण ऐप के अपडेट चेक से मेल खाते हैं। ऊपर इंस्टॉल करने से डेटा बना रहता है; Windows पर अनज़िप करके चलाएँ।"
     ],
     [
      "कौन से सिस्टम समर्थित हैं?",
      "Android और Windows अभी उपलब्ध हैं; macOS, Linux और iOS जल्द आ रहे हैं और तैयार होने पर डाउनलोड पेज पर दिखेंगे। वेब संस्करण तुरंत चलता है।"
     ]
    ]
   ],
   [
    "फ्रेमवर्क और सुरक्षा",
    [
     [
      "क्या मेरा डेटा प्लेटफ़ॉर्म पर अपलोड होता है?",
      "आपकी बातचीत प्लेटफ़ॉर्म से होकर आपके जुड़े API प्रदाता तक जाती है ताकि जवाब बनें; आपकी कुंजी सिर्फ़ चुने हुए प्रदाता को कॉल करने में उपयोग होती है। डिफ़ॉल्ट रूप से आपकी बातचीत प्रशिक्षण डेटा नहीं बनती — केवल तभी जब आप अकाउंट सेंटर में सहमति चालू करें, और कभी भी बंद कर सकते हैं। निजी चैट एंड-टू-एंड एन्क्रिप्टेड हैं, प्लेटफ़ॉर्म उन्हें पढ़ नहीं सकता (नीचे निजी चैट समूह देखें)।"
     ],
     [
      "उच्च-जोखिम कार्रवाइयों पर कौन निर्णय लेता है?",
      "आप लेते हैं। टूल जोखिम के अनुसार वर्गीकृत हैं; उच्च-जोखिम कार्रवाइयों पर पहले अनुमोदन कार्ड आता है। मूल्यांकन मानक और अनुमति सीमाएँ सिस्टम स्वयं कभी पुनः नहीं लिखता।"
     ]
    ]
   ],
   [
    "स्टोर",
    [
     [
      "मैं ऑर्डर कैसे ट्रैक करूँ और अपनी खरीद कैसे प्राप्त करूँ?",
      "स्टोर पर, \"ऑर्डर ट्रैक करें\" खोलें और अपना ऑर्डर नंबर + चेकआउट पर सेट किया गया 6 अंकों का लुकअप पासवर्ड दर्ज करें। भेजे जाने के बाद, डिलीवरी (की / अकाउंट / लिंक) वहीं दिखाई देती है — साइन-इन की आवश्यकता नहीं।"
     ],
     [
      "कौन सी भुगतान विधियाँ स्वीकार की जाती हैं?",
      "आप ऑर्डर पेज पर बैंक कार्ड या क्रिप्टो एसेट से भुगतान कर सकते हैं, या Telegram में Stars से। आप ट्रैकिंग पेज खोलकर वहाँ दिखाए गए भुगतान पते पर राशि भी स्थानांतरित कर सकते हैं। भुगतान की पुष्टि होते ही आपका ऑर्डर अपने आप भेज दिया जाएगा और डिलीवरी सीधे ऑर्डर में दिखाई देगी।"
     ]
    ]
   ],
   [
    "DM (एंड-टू-एंड एन्क्रिप्टेड)",
    [
     [
      "क्या प्लेटफ़ॉर्म मेरे DM पढ़ सकता है? यदि मैं खाता पहुँच खो दूँ, तो क्या सहायता मेरी चैट बहाल कर सकती है?",
      "नहीं। डायरेक्ट संदेश एंड-टू-एंड एन्क्रिप्टेड हैं: संदेश केवल शामिल दो उपकरणों पर डिक्रिप्ट होते हैं, सर्वर सिफ़रटेक्स्ट रिले करता है, और न प्लेटफ़ॉर्म न सहायता उन्हें पढ़ सकती है — कहीं भी «मेरी चैट बहाल करें» जैसी कोई सुविधा नहीं है। आपकी पहचान केवल आपके अपने रिकवरी पैक से बहाल होती है; यदि पैक और आपके सभी उपकरण चले जाएँ, तो पहचान और पुराने संदेश हमेशा के लिए अप्राप्य हैं।"
     ],
     [
      "फोन या उपकरण बदलने के बाद मुझे पहले के DM क्यों नहीं दिखते?",
      "एंड-टू-एंड एन्क्रिप्शन इसी तरह काम करता है: प्रत्येक उपकरण अपनी कुंजियाँ और सत्र रखता है, इतिहास कभी किसी नए उपकरण में स्वतः सिंक नहीं होता, और नया उपकरण केवल सक्रिय होने के बाद के संदेश देखता है। चैट जारी रखने के लिए नए उपकरण पर अपने रिकवरी पैक से अपनी पहचान बहाल करें, या किसी पुराने उपकरण से उसे स्वीकृत करें।"
     ],
     [
      "यदि कोई DM में मुझे परेशान करे या ठगे तो क्या करूँ?",
      "बातचीत पृष्ठ पर «रिपोर्ट» का उपयोग करें और वे संदेश चुनें जिन्हें आप जमा करना चाहते हैं — केवल चुने गए संदेश सादे पाठ में मॉडरेशन कतार में जाते हैं; प्लेटफ़ॉर्म बाकी को अब भी नहीं देख सकता। नीति: एकल रिपोर्ट चेतावनी के साथ दर्ज होती है; कई लोगों की बार-बार की रिपोर्टें ही प्रतिबंध तक बढ़ती हैं।"
     ]
    ]
   ]
  ],
  "ticketT": "किसी व्यक्ति से बात करें",
  "ticketP": "मानवीय सहायता के लिए, सहायता को ईमेल करें (पता ऊपर वाले कार्ड में है)। हम ईमेल से जवाब देते हैं।",
  "mailT": "सहायता ईमेल",
  "statusT": "सेवा स्थिति",
  "statusNone": "अभी कोई डेटा नहीं",
  "statusUpdated": "अपडेट किया गया",
  "statusUp": "चालू",
  "statusDown": "बंद"
 },
 "id": {
  "t": "Pusat Bantuan · Bot Work",
  "h": "Pusat Bantuan",
  "sub": "Mulai dari FAQ. Jika itu tidak menyelesaikan masalah, kirim email ke dukungan — kami membalas melalui email.",
  "groups": [
   [
    "Akun",
    [
     [
      "Di mana saja saya bisa masuk dengan satu akun?",
      "Satu akun Bot Work memungkinkan Anda masuk ke semua situs Bot Work."
     ],
     [
      "Dapatkah saya masuk dengan GitHub / Google / Telegram?",
      "Masuk dengan email dan kata sandi; pendaftaran dan reset kata sandi memakai kode email. Jika halaman masuk internasional menampilkan masuk cepat GitHub / Google / Telegram, itu juga bisa dipakai. Situs CN memakai email."
     ],
     [
      "Bagaimana cara mengeluarkan perangkat lain?",
      "Di Pusat Akun → Perangkat yang masuk, cabut perangkat satu per satu atau keluarkan semua perangkat lain sekaligus."
     ]
    ]
   ],
   [
    "Unduh dan pasang",
    [
     [
      "Di mana saya mengunduh Bot Work?",
      "Di halaman unduhan: klien Android dan Windows ada di sana, versinya sama dengan cek pembaruan di aplikasi. Memasang di atasnya mempertahankan data; di Windows, ekstrak lalu jalankan."
     ],
     [
      "Sistem apa saja yang didukung?",
      "Android dan Windows tersedia sekarang; macOS, Linux, dan iOS segera hadir dan akan muncul di halaman unduhan saat siap. Versi web bisa langsung dipakai."
     ]
    ]
   ],
   [
    "Kerangka kerja & keamanan",
    [
     [
      "Apakah data saya diunggah ke platform?",
      "Percakapan Anda dirutekan lewat platform ke penyedia API yang Anda hubungkan untuk membuat balasan; kunci Anda hanya dipakai untuk memanggil penyedia pilihan Anda. Secara bawaan percakapan tidak dipakai sebagai data pelatihan — hanya jika Anda menyalakan persetujuan di Pusat Akun, dan bisa dimatikan kapan saja. Chat pribadi terenkripsi ujung-ke-ujung dan platform tidak bisa membacanya (lihat grup chat pribadi di bawah)."
     ],
     [
      "Siapa yang memutuskan tindakan berisiko tinggi?",
      "Anda. Alat dinilai berdasarkan risiko; tindakan berisiko tinggi menampilkan kartu persetujuan terlebih dahulu. Standar evaluasi dan batasan izin tidak pernah ditulis ulang oleh sistem itu sendiri."
     ]
    ]
   ],
   [
    "Toko",
    [
     [
      "Bagaimana cara melacak pesanan dan menerima pembelian saya?",
      "Di toko, buka \"Lacak pesanan\" dan masukkan nomor pesanan Anda + kata sandi pencarian 6 digit yang Anda tetapkan saat checkout. Setelah dikirim, pengiriman (kunci / akun / tautan) ditampilkan langsung di sana — tidak perlu masuk."
     ],
     [
      "Metode pembayaran apa saja yang diterima?",
      "Anda dapat membayar dengan kartu bank atau aset kripto di halaman pesanan, atau dengan Stars di Telegram. Anda juga dapat membuka halaman pelacakan dan mentransfer ke alamat pembayaran yang ditampilkan di sana. Setelah pembayaran terkonfirmasi, pesanan Anda dikirim secara otomatis dan pengiriman ditampilkan langsung di pesanan."
     ]
    ]
   ],
   [
    "DM (terenkripsi ujung ke ujung)",
    [
     [
      "Bisakah platform membaca DM saya? Jika saya kehilangan akses akun, dapatkah dukungan memulihkan obrolan saya?",
      "Tidak. Pesan langsung terenkripsi ujung ke ujung: pesan hanya didekripsi di dua perangkat yang terlibat, server meneruskan teks sandi, dan baik platform maupun dukungan tidak dapat membacanya — tidak ada fungsi \"pulihkan obrolan saya\" di mana pun. Identitas Anda hanya dipulihkan dengan paket pemulihan Anda sendiri; jika paket dan semua perangkat Anda hilang, identitas dan pesan lama tidak dapat dipulihkan selamanya."
     ],
     [
      "Mengapa saya tidak dapat melihat DM sebelumnya setelah mengganti ponsel atau perangkat?",
      "Begitulah cara kerja enkripsi ujung ke ujung: setiap perangkat menyimpan kunci dan sesinya sendiri, riwayat tidak pernah disinkronkan secara otomatis ke perangkat baru, dan perangkat baru hanya melihat pesan dari setelah ia diaktifkan. Pulihkan identitas Anda di perangkat baru dengan paket pemulihan Anda, atau setujui dari perangkat lama, untuk terus mengobrol."
     ],
     [
      "Bagaimana jika seseorang melecehkan atau menipu saya di DM?",
      "Gunakan \"Laporkan\" di halaman percakapan dan centang pesan yang ingin Anda kirim — hanya pesan yang dicentang yang masuk ke antrean moderasi dalam teks biasa; platform tetap tidak dapat melihat sisanya. Kebijakan: satu laporan dicatat dengan peringatan; laporan berulang dari banyak oranglah yang meningkat menjadi pemblokiran."
     ]
    ]
   ]
  ],
  "ticketT": "Bicara dengan manusia",
  "ticketP": "Untuk dukungan manusia, kirim email ke dukungan (alamat di kartu di atas). Kami membalas melalui email.",
  "mailT": "Email dukungan",
  "statusT": "Status layanan",
  "statusNone": "Belum ada data",
  "statusUpdated": "Diperbarui",
  "statusUp": "Aktif",
  "statusDown": "Gangguan"
 },
 "vi": {
  "t": "Trung tâm trợ giúp · Bot Work",
  "h": "Trung tâm trợ giúp",
  "sub": "Bắt đầu với Câu hỏi thường gặp. Nếu vẫn không giải quyết được, hãy gửi email hỗ trợ — chúng tôi trả lời qua email.",
  "groups": [
   [
    "Tài khoản",
    [
     [
      "Tôi có thể đăng nhập ở đâu với một tài khoản?",
      "Một tài khoản Bot Work cho phép bạn đăng nhập vào mọi trang Bot Work."
     ],
     [
      "Tôi có thể đăng nhập bằng GitHub / Google / Telegram không?",
      "Đăng nhập bằng email và mật khẩu; đăng ký và đặt lại mật khẩu dùng mã email. Nếu trang đăng nhập quốc tế hiển thị đăng nhập nhanh GitHub / Google / Telegram, bạn cũng có thể dùng. Trang CN dùng email."
     ],
     [
      "Làm cách nào để đăng xuất các thiết bị khác?",
      "Trong Trung tâm tài khoản → Thiết bị đã đăng nhập, thu hồi từng thiết bị hoặc đăng xuất tất cả thiết bị khác cùng một lúc."
     ]
    ]
   ],
   [
    "Tải xuống và cài đặt",
    [
     [
      "Tôi tải Bot Work ở đâu?",
      "Ở trang tải xuống: ứng dụng Android và Windows đều ở đó, phiên bản khớp với kiểm tra cập nhật trong ứng dụng. Cài đè vẫn giữ dữ liệu; trên Windows, giải nén rồi chạy."
     ],
     [
      "Những hệ thống nào được hỗ trợ?",
      "Hiện có Android và Windows; macOS, Linux và iOS sắp ra mắt và sẽ xuất hiện ở trang tải xuống khi sẵn sàng. Bản web dùng được ngay."
     ]
    ]
   ],
   [
    "Khung & an toàn",
    [
     [
      "Dữ liệu của tôi có được tải lên nền tảng không?",
      "Cuộc trò chuyện được định tuyến qua nền tảng tới nhà cung cấp API bạn đã kết nối để tạo phản hồi; khóa của bạn chỉ dùng để gọi nhà cung cấp bạn chọn. Mặc định cuộc trò chuyện không dùng làm dữ liệu huấn luyện — chỉ khi bạn bật đồng ý trong Trung tâm tài khoản, và tắt được bất cứ lúc nào. Chat riêng được mã hóa đầu-cuối, nền tảng không đọc được (xem nhóm chat riêng bên dưới)."
     ],
     [
      "Ai quyết định các hành động rủi ro cao?",
      "Bạn quyết định. Công cụ được phân loại rủi ro; các hành động rủi ro cao hiển thị thẻ phê duyệt trước. Tiêu chuẩn đánh giá và ranh giới quyền không bao giờ do chính hệ thống viết lại."
     ]
    ]
   ],
   [
    "Cửa hàng",
    [
     [
      "Làm cách nào để theo dõi đơn hàng và nhận hàng đã mua?",
      "Trong cửa hàng, mở \"Theo dõi đơn hàng\" và nhập số đơn hàng + mật khẩu tra cứu 6 chữ số bạn đã đặt khi thanh toán. Sau khi giao hàng, nội dung giao hàng (khóa / tài khoản / liên kết) hiển thị ngay tại đó — không cần đăng nhập."
     ],
     [
      "Những phương thức thanh toán nào được chấp nhận?",
      "Bạn có thể thanh toán bằng thẻ ngân hàng hoặc tài sản tiền điện tử trên trang đơn hàng, hoặc bằng Stars trong Telegram. Bạn cũng có thể mở trang theo dõi đơn và chuyển tiền đến địa chỉ thanh toán hiển thị ở đó. Sau khi thanh toán được xác nhận, đơn hàng sẽ được gửi tự động và nội dung giao hàng hiển thị ngay trong đơn hàng."
     ]
    ]
   ],
   [
    "DM (mã hóa đầu cuối)",
    [
     [
      "Nền tảng có đọc được DM của tôi không? Nếu tôi mất quyền truy cập tài khoản, bộ phận hỗ trợ có khôi phục được cuộc trò chuyện của tôi không?",
      "Không. Tin nhắn trực tiếp được mã hóa đầu cuối: tin nhắn chỉ được giải mã trên hai thiết bị liên quan, máy chủ chuyển tiếp văn bản mã hóa, và cả nền tảng lẫn bộ phận hỗ trợ đều không đọc được — không có chức năng «khôi phục cuộc trò chuyện của tôi» ở bất cứ đâu. Danh tính của bạn chỉ được khôi phục bằng gói khôi phục của chính bạn; nếu gói và mọi thiết bị của bạn đều mất, danh tính và tin nhắn cũ sẽ không thể khôi phục vĩnh viễn."
     ],
     [
      "Vì sao tôi không thấy DM trước đây sau khi đổi điện thoại hoặc thiết bị?",
      "Đó là cách mã hóa đầu cuối hoạt động: mỗi thiết bị giữ khóa và phiên của riêng mình, lịch sử không bao giờ tự động đồng bộ sang thiết bị mới, và thiết bị mới chỉ thấy tin nhắn từ sau khi nó được bật. Hãy khôi phục danh tính trên thiết bị mới bằng gói khôi phục của bạn, hoặc phê duyệt nó từ một thiết bị cũ, để tiếp tục trò chuyện."
     ],
     [
      "Nếu ai đó quấy rối hoặc lừa đảo tôi qua DM thì sao?",
      "Dùng «Báo cáo» trên trang trò chuyện và đánh dấu các tin nhắn bạn muốn nộp — chỉ những tin nhắn đã đánh dấu mới vào hàng đợi kiểm duyệt dưới dạng văn bản thuần; nền tảng vẫn không thể xem phần còn lại. Chính sách: một báo cáo đơn lẻ chỉ được ghi nhận kèm cảnh cáo; báo cáo lặp lại từ nhiều người mới leo thang thành cấm."
     ]
    ]
   ]
  ],
  "ticketT": "Nói chuyện với người thật",
  "ticketP": "Để được hỗ trợ bởi người thật, hãy gửi email hỗ trợ (địa chỉ ở thẻ phía trên). Chúng tôi trả lời qua email.",
  "mailT": "Email hỗ trợ",
  "statusT": "Trạng thái dịch vụ",
  "statusNone": "Chưa có dữ liệu",
  "statusUpdated": "Đã cập nhật",
  "statusUp": "Hoạt động",
  "statusDown": "Sự cố"
 }
};
