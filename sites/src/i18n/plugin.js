// Plugin market + web component copy (plugin.botswork.me). Market pages and
// the approval component page read this namespace; HQ directory strings live
// in the hq dictionary. Keep the key set identical across all 15 languages
// (the i18n shape test compares every namespace against en key-for-key).
export default {
  en: {
    market: {
      title: 'Plugin Market',
      sub: 'Plugins for Bot Work — signed, permission-declared, checked against this host before they can be installed.',
      empty: 'No plugins are listed yet.',
      by: 'by {publisher}',
      version: 'Version {v}',
      license: 'License {x}',
      tierL0: "Runs on the publisher's own server",
      tierL1: 'Runs as its own separate process',
      needsHost: 'Needs plugin host {range} — not compatible with this host yet',
      compatible: 'Compatible with this host',
      backToMarket: 'Back to the market',
      official: 'Official',
      free: 'Free',
      submitCta: 'Developers: submit your own plugin',
      searchPh: 'Search plugins by name or what they do',
      searchNoResults: 'No plugins match your search.',
      clearSearch: 'Clear search',
      hotTitle: 'Popular',
      newTitle: 'Newly listed',
      inUseCount: '{n} in use',
      viewDetails: 'View',
      loginToInstall: 'Log in to install',
      createBotFirst: 'Create a bot to install',
      installOn: 'Install on {bot}',
      compatReasons: {
        'manifest-version-unsupported': 'This plugin needs a newer plugin format than this host supports.',
        'host-range-invalid': 'This plugin declares a host version range this host cannot read.',
        'host-version-mismatch': 'This plugin needs a different plugin host version.',
        'runtime-tier-unsupported': 'This plugin runs in a mode hosted bots do not support.',
        'capability-unsupported': 'This plugin asks for a capability hosted bots do not offer.',
        'manifest-invalid': 'This plugin package did not pass validation.',
        'grant-exceeds-declaration': 'This plugin asks for more access than it declares.',
        'plugin-not-in-catalog': 'This plugin is no longer in the catalog.',
        'no-signed-bundle': 'This plugin has no signed package to install.',
      },
      categories: {
        content: 'Content',
        data: 'Data & Quotes',
        tools: 'Tools',
      },
    },
    detail: {
      permissions: 'What this plugin can do',
      permIntro: 'The publisher declares these permissions up front. Anything not listed here is not granted.',
      network: 'Network',
      networkEmpty: 'It does not connect to the network.',
      networkNote: 'It may only reach the addresses listed here; anything else is blocked.',
      secrets: 'Keys',
      secretsEmpty: 'It uses no keys.',
      secretsNote: 'Keys stay with Bot Work — the plugin never sees the key itself.',
      viaProvider: 'sent to its own endpoint',
      viaHost: 'sent by Bot Work on its behalf',
      tools: 'Host tools it may ask Bot Work to run',
      toolsEmpty: 'It cannot ask Bot Work to run any tool.',
      toolsNote: 'Tools Bot Work runs for it still go through your approval.',
      signer: 'Signed by',
      source: "Publisher's page",
      hostRange: 'Plugin host',
      installNote: 'Self-hosted: install this plugin from the package on its publisher page; the signature is verified during install.',
      notFound: 'This plugin is not listed.',
      weblinkFetchNote: 'This plugin fetches the web address you give it — that fetching is its function, and it is disclosed here rather than hidden in the domain list.',
    },
    buy: {
      backToPlugin: 'Back to the plugin',
      bundleLinkBtn: 'Create a signed download link',
      bundleLinkHint: 'This link works for up to 72 hours and only while your license is active. Paste it into your self-hosted Bot Work to install by link.',
      bundleLinkTitle: 'Your signed download link',
      buyBtn: 'Buy',
      buyPrice: 'One-time price: {price}. Yours for good, including future updates of this plugin.',
      buyTitle: 'Buy {name}',
      cancelOrder: 'Cancel this order',
      cancelNotDone150: "Order was not cancelled — it is unchanged. It may already be closed.",
      orderClosed: 'This order is closed (cancelled or expired) and can no longer be paid. Start a new order from the plugin page if you still want it.',
      continuePay: 'Continue to payment',
      getFree: 'This plugin is free. Its signed package is at:',
      getTitle: 'Get this plugin',
      hostedNote: "One-click install is open: after buying, install this plugin onto your hosted bot right from this page — or ask the assistant in the chat. You also get the license and the signed package for your self-hosted Bot Work.",
      installSteps: 'To install: in your self-hosted Bot Work, add the plugin by link and paste this address; the signature is verified during install. After a paid purchase, also paste your license key into the plugin settings.',
      licenseLabel: 'Your license key (paste it into the plugin settings):',
      loginToBuy: 'Log in to buy this plugin.',
      noChain: 'No crypto payment address is configured yet; you can pay with Stars, a bank card, or crypto assets.',
      openBot: 'Open the bot to pay',
      ownedTitle: 'You own this plugin',
      paidDone: 'Payment confirmed — your license key is on the plugin page.',
      payAddress: 'Address',
      payAmount: 'Exact amount (USD value)',
      payChainHint: 'Send the exact amount to the address below, then submit your transaction hash. A person on our team confirms it.',
      payClaimed: 'Transaction submitted — waiting for confirmation.',
      payCrypto: 'Pay with cryptocurrency',
      payCryptoHint: 'You complete the payment on the crypto payment page. After paying, come back here — this page updates once the payment lands.',
      payMemo: 'Memo',
      payStars: 'Pay with Telegram Stars',
      payStarsHint: 'This order costs {stars} Stars. Pay inside the Telegram bot:',
      payTitle: 'Payment',
      payWaiting: 'After paying, come back here — this page updates once the payment lands.',
      pendingOrder: 'You have an open order ({no}).',
      txLabel: 'Transaction hash',
      txSubmit: 'Submit transaction',
    },
    submit: {
      aiLabel: 'AI first review',
      bundleLabel: 'Plugin bundle JSON ({manifest, signature})',
      bundleUrlLabel: '…or a public https address of the bundle',
      contactLabel: 'Contact (email or Telegram)',
      errors: {
        bundle_fetch_failed: 'The bundle address could not be fetched.',
        bundle_missing_or_too_large: 'The bundle is missing or larger than 256 KB.',
        bundle_no_manifest: 'The bundle has no manifest object.',
        bundle_not_json: 'The bundle is not valid JSON.',
        daily_limit: 'Daily submission limit reached.',
        pubkey_required: 'A PEM public key is required.',
        publisher_and_contact_required: 'Publisher name and contact are required.',
        bad_fields168: "Invalid publisher name (up to 120 characters), contact (up to 200) or bundle address (up to 500), or both bundle JSON and a bundle address were given. No plugin was submitted — shorten them or give only one, then try again.",
        bad_fields169: "Invalid bundle JSON or public key. No plugin was submitted — paste them as plain text, then try again.",
        publisher_mismatch: 'The publisher name must match the manifest publisher.',
        too_fast: 'Please wait a minute between submissions.',
        too_many_pending: 'You already have 5 submissions in review.',
        unknown: "Something went wrong with that submission. Please check the bundle and try again.",
      },
      humanNoteLabel: 'Reviewer note',
      intro: 'Third-party plugins are listed for free in this first phase. Every submission passes automated screening, an AI first review, and a human final review — the AI can never publish on its own.',
      mineEmpty: 'You have not submitted anything yet.',
      mineLink: 'My submissions',
      mineTitle: 'My submissions',
      resubmitNotDone150: "Resubmission was not accepted — this submission is not waiting for fixes, or it is not yours.",
      pubkeyLabel: 'Your Ed25519 public key (PEM) used to sign the bundle',
      publisherLabel: 'Publisher name (must match the manifest)',
      resubmitBtn: 'Resubmit with fixes',
      status: {
        changes_requested: 'Changes requested',
        pending_review: 'In review',
        published: 'Published',
        rejected: 'Rejected',
        screening_failed: 'Screening failed — fix the listed problems and resubmit',
      },
      statusLabel: 'Status',
      statusUnknown: "Unknown status",
      screenKeys: {
        compat: "Compatibility",
        disclosure: "Disclosure",
        endpoint: "Endpoint reachability",
        endpoint_coverage: "Endpoint coverage",
        ownership: "Ownership",
        shape: "Manifest shape",
        signature: "Signature",
      },
      submitBtn: 'Submit for review',
      title: 'Submit a plugin',
    },
    use: {
      useTitle: 'Use {name}',
      useIntro: 'Run this plugin right here in your browser — no install needed. After installing it in your self-hosted Bot Work, the same tools work there too.',
      useNow: 'Use now',
      loginToUse: 'Log in to use',
      buyNow: 'Buy {price}',
      copyKey: 'Copy',
      needBuyT: 'This is a paid plugin',
      needBuy: 'You have not bought this plugin yet. Buy it once, and you can use it right here and in your self-hosted Bot Work.',
      runBtn: 'Run',
      resultT: 'Result',
      rateLimited: 'Too many runs in a row — wait a minute and try again.',
      fieldRequired: 'Please fill in: {field}',
      fieldInvalid: 'That value is not valid for: {field}',
      errTool: 'That tool is not available.',
      chatCtaBtn: "Open the chat and use {name}",
      chatCtaNote: "In the chat, the assistant calls this plugin's tools for you — just say what you need. You can also install it onto your hosted bot from this plugin's market page, or install the signed package in your self-hosted Bot Work.",
      chatCtaTitle: "Use it in the chat",
      chatPrefill: "Use {name}: ",
      manualTitle: "Run it manually",
      toolGeneric: "Plugin tool",
      errs: {
        algorithm: "The algorithm must be SHA-256, SHA-1 or MD5.",
        amountInvalid: "That amount is not valid.",
        cannotConvertP: "Those two units cannot be converted into each other: ",
        codec: "The codec must be one of: Base64 encode, Base64 decode, URL encode, URL decode.",
        contentRange: "The content must be between 1 and 1000 characters.",
        countRange: "The count must be a whole number between 1 and 20.",
        currencyCode: "That currency code is not valid.",
        internal: "Something went wrong inside the plugin. Please try again.",
        invalidBase64: "That is not valid Base64 input.",
        langList: "The language list could not be loaded.",
        marketDown: "The market data source is unavailable right now — please try again later.",
        modeCase: "The style must be one of: upper, lower, title, camel, snake, kebab.",
        modeJson: "The action must be: format, minify or validate.",
        noPreview: "No preview information was found on that page.",
        noPrice: "No price is available for that pair on Kraken.",
        pairInvalid: "That pair does not look right — try something like BTC/USD.",
        qrDown: "The QR code service is unavailable right now — please try again later.",
        qrStore: "The QR code could not be stored.",
        rateMissing: "No rate is available for those currencies.",
        shortAlloc: "No short code could be allocated — please try again.",
        shortCreate: "The short link could not be created.",
        shortMissing: "That short link was not found.",
        sourceLang: "That source language code is not valid.",
        targetLang: "That target language code is not valid.",
        textRequired: "Please enter the text.",
        textString: "The text must be a string.",
        textTooLong: "The text is too long (at most 5000 characters).",
        translateDown: "The translation services are unavailable right now — please try again later.",
        unavailable: "This tool is unavailable right now.",
        unitsKnown: "Both the from-unit and the to-unit must be known units.",
        unknownToolP: "Unknown tool: ",
        unknownUnitP: "Unknown unit: ",
        urlEmpty: "Please enter a web address.",
        urlInvalid: "That web address is not valid.",
        urlRequired: "Please enter a web address.",
        urlScheme: "Only http(s) addresses are allowed.",
        valueEmpty: "Please enter a value.",
        valueNumber: "The value must be a number.",
        valueParse: "That value is not a readable timestamp or date.",
        valueRange: "That value is out of range for a timestamp.",
      },
    },
    component: {
      title: 'Approval requested',
      intro: 'liubose is asking for your approval in Telegram.',
      tool: 'Action',
      effect: 'Effect',
      expires: 'This link expires at {time}.',
      approve: 'Approve',
      reject: 'Reject',
      doneApproved: 'Approved — the result has been sent back.',
      doneRejected: 'Rejected — the result has been sent back.',
      already: 'This request was already handled elsewhere.',
      expired: 'This link has expired. Ask the bot to send a fresh one.',
      invalid: 'This link is not valid.',
      failed: 'The decision could not be delivered. Go back to the chat and try again.',
      used: 'This link was already used.',
      buyIntro: 'Buy this plugin here — pay once, and this page turns into the place where you can use it right away.',
      marketIntro: 'Browse the catalog and manage what is installed on your bot — installs, disables and uninstalls happen right here.',
      loginToManage: 'Log in to see your bots and manage their plugins.',
      blockOfficial: 'Only official plugins can be installed here.',
      blockTier: 'This plugin runs as its own process and cannot be installed on a hosted bot.',
      blockHost: 'This plugin is not compatible with this host yet.',
      loginBtn: 'Log in',
      checkStatus: 'Check status',
      notAvailable: 'This plugin is no longer available for purchase.',
      goneFree: 'Good news — this plugin is now free. You can use it on its trial page:',
      useHereNote: 'You own this plugin — you can use it right here on this page.',
      botKeyNote: 'To use it inside your bot after installing, paste the license key above into the plugin settings.',
      giveAiLink: 'To finish installing in the chat, paste this signed download link to the assistant:',
      orderFailed: 'The order could not be created. Please try again.',
      txFailed: 'That transaction could not be accepted. Check the hash and try again.',
      errBadMarketAct187: "That plugin action is not valid. Nothing was changed; check it and try again.", /* loop187 */
    },    hosted: {
      title: "Install on your hosted bot",
      intro: "Pick a bot to install this plugin on. You can disable or uninstall it here at any time.",
      notOpen: "One-click install from this page is not open yet. In the chat, the assistant can install it for you — just ask.",
      noBot: "You have no hosted bot yet. Create one in the chat first, then come back to install.",
      createBot: "Open the chat",
      botFallback: "My bot",
      stateInstalled: "Installed",
      stateDisabled: "Disabled",
      stateNone: "Not installed",
      installBtn: "Install",
      uninstallBtn: "Uninstall",
      disableBtn: "Disable",
      enableBtn: "Enable",
      transferWarn: "Heads up: this plugin is currently on {bot}. Installing it here moves it to this bot.",
      mineLink: "My bot plugins",
      mineTitle: "My bot plugins",
      mineNote: "These are the plugins you installed or manage from this page. Plugins the assistant installed inside the chat are managed in the chat and are not listed here.",
      mineEmpty: "Nothing here yet. Install a plugin from its market page and it will show up here.",
      missingNote: "The framework no longer has this install (it may have been removed in the chat). Uninstall here to clear this entry.",
      entitled: "License: active",
      notEntitled: "License: no longer active — calls from the bot will be refused.",
      errBadBotAct186: "Invalid plugin action. Nothing was changed; check it and try again.",
      msg: {
        installed: "Installed. The bot can use this plugin now.",
        uninstalled: "Uninstalled.",
        disabled: "Disabled for this bot.",
        enabled: "Enabled again.",
        failed: "That did not go through. Please try again in a moment.",
        notEntitled: "This plugin needs an active license first — buy it above, then install.",
        unavailable: "This plugin cannot be installed on a hosted bot.",
      },
    },

  },
  zh: {
    market: {
      title: '插件市场',
      sub: 'Bot Work 的插件——带签名、声明权限，安装前先对本机做兼容检查。',
      empty: '目前还没有上架的插件。',
      by: '由 {publisher} 发布',
      version: '版本 {v}',
      license: '许可证 {x}',
      tierL0: '在发布者自己的服务器上运行',
      tierL1: '以独立进程运行',
      needsHost: '需要插件宿主 {range}——与本机暂不兼容',
      compatible: '与本机兼容',
      backToMarket: '返回市场',
      official: '官方',
      free: '免费',
      submitCta: '开发者：提交你自己的插件',
      searchPh: '按名称或用途搜索插件',
      searchNoResults: '没有符合搜索的插件。',
      clearSearch: '清除搜索',
      hotTitle: '热门',
      newTitle: '新上架',
      inUseCount: '{n} 人在用',
      viewDetails: '查看',
      loginToInstall: '登录后安装',
      createBotFirst: '先建机器人再安装',
      installOn: '装到 {bot}',
      compatReasons: {
        'manifest-version-unsupported': '这个插件需要的插件格式比当前宿主支持的更新。',
        'host-range-invalid': '这个插件声明的宿主版本范围无法识别。',
        'host-version-mismatch': '这个插件需要另一个版本的插件宿主。',
        'runtime-tier-unsupported': '这个插件的运行方式托管机器人不支持。',
        'capability-unsupported': '这个插件要求的能力托管机器人不提供。',
        'manifest-invalid': '这个插件包没有通过校验。',
        'grant-exceeds-declaration': '这个插件要求的权限超出了它的声明。',
        'plugin-not-in-catalog': '这个插件已不在目录中。',
        'no-signed-bundle': '这个插件没有可安装的签名包。',
      },
      categories: {
        content: '内容',
        data: '数据与行情',
        tools: '工具',
      },
    },
    detail: {
      permissions: '这个插件能做什么',
      permIntro: '这些权限由发布者事先声明。没有列在这里的，一律不授予。',
      network: '网络',
      networkEmpty: '它不联网。',
      networkNote: '它只能连接这里列出的地址，连别的会被拦下。',
      secrets: '钥匙',
      secretsEmpty: '它不用任何钥匙。',
      secretsNote: '钥匙由 Bot Work 保管，插件本身永远看不到钥匙。',
      viaProvider: '发往它自己的端点',
      viaHost: '由 Bot Work 代为发送',
      tools: '它能请 Bot Work 代跑的工具',
      toolsEmpty: '它不能请 Bot Work 代跑任何工具。',
      toolsNote: 'Bot Work 代跑的工具，照样要经过你的批准。',
      signer: '签名者',
      source: '发布者页面',
      hostRange: '插件宿主',
      installNote: '自托管：在发布者页面拿到安装包后用 Bot Work 的插件安装器安装，安装时会验签。',
      notFound: '这个插件没有上架。',
      weblinkFetchNote: '这个插件会抓取你给它的网址——抓取就是它的功能，这里明示披露，不藏在域名清单里。',
    },
    buy: {
      backToPlugin: '返回插件页',
      bundleLinkBtn: '生成签名下载链接',
      bundleLinkHint: '这个链接最长有效 72 小时，且只在许可证有效时可用。把它粘贴到自托管 Bot Work 里按链接安装。',
      bundleLinkTitle: '你的签名下载链接',
      buyBtn: '购买',
      buyPrice: '一次性价格：{price}。买断后长期可用，含这个插件的后续更新。',
      buyTitle: '购买 {name}',
      cancelOrder: '取消这笔订单',
      cancelNotDone150: "订单没有取消，状态没变。它可能已经关闭。",
      orderClosed: '这笔订单已关闭（已取消或已过期），不能再支付。如仍想购买，请回插件页重新下单。',
      continuePay: '继续支付',
      getFree: '这个插件免费，它的签名包在：',
      getTitle: '获取这个插件',
      hostedNote: "一键安装已开放：购买后，直接在本页把插件装到你的托管机器人上——也可以在对话里让助手装。许可证与签名包照样有，可用于你的自托管 Bot Work。",
      installSteps: '安装方法：在自托管的 Bot Work 里用链接添加插件并粘贴这个地址，安装时会验签。付费购买后，还需把许可证钥粘贴到插件设置里。',
      licenseLabel: '你的许可证钥（粘贴到插件设置里）：',
      loginToBuy: '登录后即可购买这个插件。',
      noChain: '加密支付地址尚未配置，可用 Stars、银行卡或加密资产付款。',
      openBot: '打开机器人支付',
      ownedTitle: '你已拥有这个插件',
      paidDone: '支付已确认——许可证钥在插件页面上。',
      payAddress: '地址',
      payAmount: '准确金额（美元计值）',
      payChainHint: '把准确金额转到下面地址，然后提交交易哈希，由我们团队人工确认。',
      payClaimed: '交易已提交——等待确认。',
      payCrypto: '加密货币支付',
      payCryptoHint: '在加密货币付款页面完成支付；到账后回到这里，本页会自动更新。',
      payMemo: '备注码',
      payStars: '用 Telegram Stars 支付',
      payStarsHint: '这笔订单需 {stars} Stars，在 Telegram 机器人里完成支付：',
      payTitle: '支付',
      payWaiting: '支付后回到这里——到账后本页会自动更新状态。',
      pendingOrder: '你有一笔未完成的订单（{no}）。',
      txLabel: '交易哈希',
      txSubmit: '提交交易',
    },
    submit: {
      aiLabel: 'AI 初审',
      bundleLabel: '插件包 JSON（{manifest, signature}）',
      bundleUrlLabel: '……或填包的公开 https 地址',
      contactLabel: '联系方式（邮箱或 Telegram）',
      errors: {
        bundle_fetch_failed: '无法抓取该包地址。',
        bundle_missing_or_too_large: '包缺失或超过 256 KB。',
        bundle_no_manifest: '包里没有 manifest 对象。',
        bundle_not_json: '包不是合法的 JSON。',
        daily_limit: '已达每日提交上限。',
        pubkey_required: '必须提供 PEM 公钥。',
        publisher_and_contact_required: '发布者名称与联系方式必填。',
        bad_fields168: "发布者名称（最多 120 字）、联系方式（最多 200 字）或 bundle 地址（最多 500 字）不合法，或 bundle JSON 与 bundle 地址同时填写，未提交任何插件。请改短或只填一项后再试。",
        bad_fields169: "bundle JSON 或公钥不合法，未提交任何插件。请以纯文本粘贴后再试。",
        publisher_mismatch: '发布者名称须与清单里的 publisher 一致。',
        too_fast: '两次提交至少间隔一分钟。',
        too_many_pending: '你已有 5 份提交在审。',
        unknown: "这次提交出了问题，请检查插件包后重试。",
      },
      humanNoteLabel: '审核意见',
      intro: '第三方插件一期免费上架。每份提交都要过自动筛查、AI 初审和人工终审——AI 永远不能单独放行。',
      mineEmpty: '你还没有提交过任何插件。',
      mineLink: '我的提交',
      mineTitle: '我的提交',
      resubmitNotDone150: "重新提交没有被接受——该提交不在待修改状态，或不是你的提交。",
      pubkeyLabel: '你用来签包的 Ed25519 公钥（PEM）',
      publisherLabel: '发布者名称（须与清单一致）',
      resubmitBtn: '修改后重新提交',
      status: {
        changes_requested: '退回补正',
        pending_review: '审核中',
        published: '已上架',
        rejected: '已驳回',
        screening_failed: '筛查未通过——按所列问题修改后重新提交',
      },
      statusLabel: '状态',
      statusUnknown: "未知状态",
      screenKeys: {
        compat: "兼容性",
        disclosure: "披露检查",
        endpoint: "端点可达性",
        endpoint_coverage: "端点覆盖声明",
        ownership: "归属",
        shape: "清单结构",
        signature: "签名",
      },
      submitBtn: '提交审核',
      title: '提交插件',
    },
    use: {
      useTitle: '使用{name}',
      useIntro: '直接在浏览器里运行这个插件，无需安装。安装到自托管 Bot Work 后，同一批工具也能在那边使用。',
      useNow: '立即使用',
      loginToUse: '登录后使用',
      buyNow: '购买 {price}',
      copyKey: '复制',
      needBuyT: '这是一个付费插件',
      needBuy: '你还没有购买这个插件。购买一次后，即可在这里和自托管 Bot Work 中使用。',
      runBtn: '运行',
      resultT: '运行结果',
      rateLimited: '运行太频繁了，请等一分钟再试。',
      fieldRequired: '请填写：{field}',
      fieldInvalid: '这个字段的值无效：{field}',
      errTool: '该工具不可用。',
      chatCtaBtn: "打开对话，使用{name}",
      chatCtaNote: "在对话里，助手会替你调用这个插件的工具——你只要说清需求即可。你也可以在本插件的市场页把它装到你的托管机器人上，或在自托管 Bot Work 里安装签名包。",
      chatCtaTitle: "在对话里使用",
      chatPrefill: "使用{name}：",
      manualTitle: "手动运行",
      toolGeneric: "插件工具",
      errs: {
        algorithm: "算法必须是 SHA-256、SHA-1 或 MD5。",
        amountInvalid: "金额不合法。",
        cannotConvertP: "这两个单位之间不能互相换算：",
        codec: "编码方式必须是以下之一：Base64 编码、Base64 解码、URL 编码、URL 解码。",
        contentRange: "内容长度须在 1 到 1000 个字符之间。",
        countRange: "数量必须是 1 到 20 之间的整数。",
        currencyCode: "币种代码不合法。",
        internal: "插件内部出了问题，请再试一次。",
        invalidBase64: "这不是合法的 Base64 输入。",
        langList: "语言列表没能加载出来。",
        marketDown: "行情数据源暂时不可用，请稍后再试。",
        modeCase: "格式必须是以下之一：全大写、全小写、首字母大写、驼峰、下划线、短横线。",
        modeJson: "操作必须是：格式化、压缩或校验。",
        noPreview: "这个页面上没有找到可预览的信息。",
        noPrice: "Kraken 上没有这个交易对的价格。",
        pairInvalid: "交易对格式不对——试试 BTC/USD 这样的写法。",
        qrDown: "二维码服务暂时不可用，请稍后再试。",
        qrStore: "二维码没能保存下来。",
        rateMissing: "这两种货币之间没有可用汇率。",
        shortAlloc: "没能分配到短链码，请再试一次。",
        shortCreate: "短链接没能创建成功。",
        shortMissing: "没有找到这个短链接。",
        sourceLang: "源语言代码不合法。",
        targetLang: "目标语言代码不合法。",
        textRequired: "请填写文本。",
        textString: "文本必须是字符串。",
        textTooLong: "文本太长了（最多 5000 个字符）。",
        translateDown: "翻译服务暂时不可用，请稍后再试。",
        unavailable: "这个工具暂时不可用。",
        unitsKnown: "源单位和目标单位都必须是已知单位。",
        unknownToolP: "未知工具：",
        unknownUnitP: "未知单位：",
        urlEmpty: "请填写网址。",
        urlInvalid: "这个网址不合法。",
        urlRequired: "请填写网址。",
        urlScheme: "只允许 http(s) 网址。",
        valueEmpty: "请填写一个值。",
        valueNumber: "数值必须是数字。",
        valueParse: "这个值不是能识别的时间戳或日期。",
        valueRange: "这个值超出了时间戳的范围。",
      },
    },
    component: {
      title: '请求批准',
      intro: 'liubose 正在 Telegram 里请你批准一件事。',
      tool: '动作',
      effect: '影响',
      expires: '这个链接将在 {time} 过期。',
      approve: '批准',
      reject: '拒绝',
      doneApproved: '已批准——结果已经送回。',
      doneRejected: '已拒绝——结果已经送回。',
      already: '这件事已经在别处处理过了。',
      expired: '这个链接已经过期。请让机器人重新发一个。',
      invalid: '这个链接无效。',
      failed: '决定没能送达。回到对话里再试一次。',
      used: '这个链接已经用过了。',
      buyIntro: '在这里购买这个插件——一次付清，这页随即变成可以直接使用它的地方。',
      marketIntro: '在这里浏览目录、管理你的机器人装了哪些插件——安装、停用、卸载都在这一页完成。',
      loginToManage: '登录后查看你的机器人并管理它们的插件。',
      blockOfficial: '这里只能安装官方插件。',
      blockTier: '这个插件以独立进程运行，无法装到托管机器人上。',
      blockHost: '这个插件暂时与本机不兼容。',
      loginBtn: '登录',
      checkStatus: '刷新状态',
      notAvailable: '这个插件已不可购买。',
      goneFree: '好消息——这个插件现在免费了，可以在它的试用页直接使用：',
      useHereNote: '你已拥有这个插件——可以直接在本页使用。',
      botKeyNote: '装进机器人后使用时，把上面的许可证钥填进插件设置里。',
      giveAiLink: '要完成对话里的安装，把这条签名下载链接发给助手：',
      orderFailed: '订单没能创建，请再试一次。',
      txFailed: '这笔交易没能受理，请核对哈希后再试。',
      errBadMarketAct187: "插件市场操作不合法，未更改任何安装状态。请检查后重试。", /* loop187 */
    },    hosted: {
      title: "安装到你的托管机器人",
      intro: "选择一个机器人来安装这个插件。之后随时可以在这里停用或卸载。",
      notOpen: "本页一键安装尚未开放。在对话里让助手帮你装即可——直接开口就行。",
      noBot: "你还没有托管机器人。先去对话里创建一个，再回来安装。",
      createBot: "打开对话",
      botFallback: "我的机器人",
      stateInstalled: "已安装",
      stateDisabled: "已停用",
      stateNone: "未安装",
      installBtn: "安装",
      uninstallBtn: "卸载",
      disableBtn: "停用",
      enableBtn: "启用",
      transferWarn: "注意：这个插件目前装在 {bot} 上。在这里安装会把它转到这个机器人。",
      mineLink: "我的机器人插件",
      mineTitle: "我的机器人插件",
      mineNote: "这里列的是你从本页安装或管理的插件。助手在对话里装的插件在对话里管理，不会列在这里。",
      mineEmpty: "这里还没有插件。去插件页安装一个，就会显示在这里。",
      missingNote: "框架侧已没有这条安装记录（可能已在对话里移除）。在这里卸载即可清掉这条记录。",
      entitled: "许可证：有效",
      notEntitled: "许可证：已失效——机器人调用会被拒绝。",
      errBadBotAct186: "插件操作不合法，未更改任何安装状态。请检查后重试。",
      msg: {
        installed: "安装好了，机器人现在可以用这个插件。",
        uninstalled: "已卸载。",
        disabled: "已为这个机器人停用。",
        enabled: "已重新启用。",
        failed: "没有成功，请稍后再试。",
        notEntitled: "这个插件需要先有有效的许可证——先在上方购买，再安装。",
        unavailable: "这个插件不能安装到托管机器人。",
      },
    },

  },
  tw: {
    market: {
      title: '外掛市集',
      sub: 'Bot Work 的外掛——帶簽章、宣告權限，安裝前先對本機做相容檢查。',
      empty: '目前還沒有上架的外掛。',
      by: '由 {publisher} 發布',
      version: '版本 {v}',
      license: '授權 {x}',
      tierL0: '在發布者自己的伺服器上執行',
      tierL1: '以獨立程序執行',
      needsHost: '需要外掛宿主 {range}——與本機暫不相容',
      compatible: '與本機相容',
      backToMarket: '返回市集',
      official: '官方',
      free: '免費',
      submitCta: '開發者：提交你自己的插件',
      searchPh: '依名稱或用途搜尋插件',
      searchNoResults: '沒有符合搜尋的插件。',
      clearSearch: '清除搜尋',
      hotTitle: '熱門',
      newTitle: '新上架',
      inUseCount: '{n} 人在用',
      viewDetails: '查看',
      loginToInstall: '登入後安裝',
      createBotFirst: '先建機器人再安裝',
      installOn: '裝到 {bot}',
      compatReasons: {
        'manifest-version-unsupported': '這個插件需要的插件格式比目前宿主支援的更新。',
        'host-range-invalid': '這個插件宣告的宿主版本範圍無法辨識。',
        'host-version-mismatch': '這個插件需要另一個版本的插件宿主。',
        'runtime-tier-unsupported': '這個插件的執行方式託管機器人不支援。',
        'capability-unsupported': '這個插件要求的能力託管機器人不提供。',
        'manifest-invalid': '這個插件包沒有通過驗證。',
        'grant-exceeds-declaration': '這個插件要求的權限超出了它的宣告。',
        'plugin-not-in-catalog': '這個插件已不在目錄中。',
        'no-signed-bundle': '這個插件沒有可安裝的簽名包。',
      },
      categories: {
        content: '內容',
        data: '資料與行情',
        tools: '工具',
      },
    },
    detail: {
      permissions: '這個外掛能做什麼',
      permIntro: '這些權限由發布者事先宣告。沒有列在這裡的，一律不授予。',
      network: '網路',
      networkEmpty: '它不連網。',
      networkNote: '它只能連接這裡列出的位址，連別的會被擋下。',
      secrets: '金鑰',
      secretsEmpty: '它不用任何金鑰。',
      secretsNote: '金鑰由 Bot Work 保管，外掛本身永遠看不到金鑰。',
      viaProvider: '送往它自己的端點',
      viaHost: '由 Bot Work 代為送出',
      tools: '它能請 Bot Work 代跑的工具',
      toolsEmpty: '它不能請 Bot Work 代跑任何工具。',
      toolsNote: 'Bot Work 代跑的工具，照樣要經過你的核准。',
      signer: '簽章者',
      source: '發布者頁面',
      hostRange: '外掛宿主',
      installNote: '自架：在發布者頁面拿到安裝包後，用 Bot Work 的外掛安裝器安裝，安裝時會驗簽。',
      notFound: '這個外掛沒有上架。',
      weblinkFetchNote: '這個插件會抓取你給它的網址——抓取就是它的功能，這裡明示揭露，不藏在網域清單裡。',
    },
    buy: {
      backToPlugin: '返回插件頁',
      bundleLinkBtn: '產生簽名下載連結',
      bundleLinkHint: '這個連結最長有效 72 小時，且只在授權有效時可用。把它貼到自託管 Bot Work 裡按連結安裝。',
      bundleLinkTitle: '你的簽名下載連結',
      buyBtn: '購買',
      buyPrice: '一次性價格：{price}。買斷後長期可用，含這個插件的後續更新。',
      buyTitle: '購買 {name}',
      cancelOrder: '取消這筆訂單',
      cancelNotDone150: "訂單沒有取消，狀態沒變。它可能已經關閉。",
      orderClosed: '這筆訂單已關閉（已取消或已過期），不能再支付。如仍想購買，請回插件頁重新下單。',
      continuePay: '繼續支付',
      getFree: '這個插件免費，它的簽名包在：',
      getTitle: '取得這個插件',
      hostedNote: "一鍵安裝已開放：購買後，直接在本頁把外掛裝到你的託管機器人上——也可以在對話裡讓助手裝。授權與簽名包照樣有，可用於你的自託管 Bot Work。",
      installSteps: '安裝方法：在自託管的 Bot Work 裡用連結新增插件並貼上這個地址，安裝時會驗簽。付費購買後，還需把授權金鑰貼到插件設定裡。',
      licenseLabel: '你的授權金鑰（貼到插件設定裡）：',
      loginToBuy: '登入後即可購買這個插件。',
      noChain: '加密支付地址尚未設定，可用 Stars、銀行卡或加密資產付款。',
      openBot: '開啟機器人支付',
      ownedTitle: '你已擁有這個插件',
      paidDone: '支付已確認——授權金鑰在插件頁面上。',
      payAddress: '地址',
      payAmount: '準確金額（美元計值）',
      payChainHint: '把準確金額轉到下面地址，然後提交交易雜湊，由我們團隊人工確認。',
      payClaimed: '交易已提交——等待確認。',
      payCrypto: '加密貨幣支付',
      payCryptoHint: '在加密貨幣付款頁面完成支付；到帳後回到這裡，本頁會自動更新。',
      payMemo: '備註碼',
      payStars: '用 Telegram Stars 支付',
      payStarsHint: '這筆訂單需 {stars} Stars，在 Telegram 機器人裡完成支付：',
      payTitle: '支付',
      payWaiting: '支付後回到這裡——到帳後本頁會自動更新狀態。',
      pendingOrder: '你有一筆未完成的訂單（{no}）。',
      txLabel: '交易雜湊',
      txSubmit: '提交交易',
    },
    submit: {
      aiLabel: 'AI 初審',
      bundleLabel: '插件包 JSON（{manifest, signature}）',
      bundleUrlLabel: '……或填包的公開 https 地址',
      contactLabel: '聯絡方式（信箱或 Telegram）',
      errors: {
        bundle_fetch_failed: '無法抓取該包地址。',
        bundle_missing_or_too_large: '包缺失或超過 256 KB。',
        bundle_no_manifest: '包裡沒有 manifest 物件。',
        bundle_not_json: '包不是合法的 JSON。',
        daily_limit: '已達每日提交上限。',
        pubkey_required: '必須提供 PEM 公鑰。',
        publisher_and_contact_required: '發布者名稱與聯絡方式必填。',
        bad_fields168: "發布者名稱（最多 120 字）、聯絡方式（最多 200 字）或 bundle 地址（最多 500 字）不合法，或 bundle JSON 與 bundle 地址同時填寫，未提交任何插件。請改短或只填一項後再試。",
        bad_fields169: "bundle JSON 或公鑰不合法，未提交任何插件。請以純文字貼上後再試。",
        publisher_mismatch: '發布者名稱須與清單裡的 publisher 一致。',
        too_fast: '兩次提交至少間隔一分鐘。',
        too_many_pending: '你已有 5 份提交在審。',
        unknown: "這次提交出了問題，請檢查插件包後重試。", /* loopcont3 */
      },
      humanNoteLabel: '審核意見',
      intro: '第三方插件一期免費上架。每份提交都要過自動篩查、AI 初審和人工終審——AI 永遠不能單獨放行。',
      mineEmpty: '你還沒有提交過任何插件。',
      mineLink: '我的提交',
      mineTitle: '我的提交',
      resubmitNotDone150: "重新提交沒有被接受——該提交不在待修改狀態，或不是你的提交。",
      pubkeyLabel: '你用來簽包的 Ed25519 公鑰（PEM）',
      publisherLabel: '發布者名稱（須與清單一致）',
      resubmitBtn: '修改後重新提交',
      status: {
        changes_requested: '退回補正',
        pending_review: '審核中',
        published: '已上架',
        rejected: '已駁回',
        screening_failed: '篩查未通過——按所列問題修改後重新提交',
      },
      statusLabel: '狀態',
      statusUnknown: "未知狀態", /* loopcont3 */
      screenKeys: {
        compat: "相容性", /* loopcont3 */
        disclosure: "披露檢查", /* loopcont3 */
        endpoint: "端點可達性", /* loopcont3 */
        endpoint_coverage: "端點覆蓋聲明", /* loopcont3 */
        ownership: "歸屬", /* loopcont3 */
        shape: "清單結構", /* loopcont3 */
        signature: "簽名", /* loopcont3 */
      },
      submitBtn: '提交審核',
      title: '提交插件',
    },
    use: {
      useTitle: "使用{name}", /* loopcont3 */
      useIntro: "直接在瀏覽器裡執行這個插件，無需安裝。安裝到自託管 Bot Work 後，同一批工具也能在那邊使用。", /* loopcont3 */
      useNow: "立即使用", /* loopcont3 */
      loginToUse: "登入後使用", /* loopcont3 */
      buyNow: "購買 {price}", /* loopcont3 */
      copyKey: "複製", /* loopcont3 */
      needBuyT: "這是一個付費插件", /* loopcont3 */
      needBuy: "你還沒有購買這個插件。購買一次後，即可在此處和自託管 Bot Work 中使用。", /* loopcont3 */
      runBtn: "執行", /* loopcont3 */
      resultT: "執行結果", /* loopcont3 */
      rateLimited: "執行太頻繁了，請等一分鐘再試。", /* loopcont3 */
      fieldRequired: "請填寫：{field}", /* loopcont3 */
      fieldInvalid: "這個欄位的值無效：{field}", /* loopcont3 */
      errTool: "該工具不可用。", /* loopcont3 */
      chatCtaBtn: "打開對話，使用{name}", /* loopcont3 */
      chatCtaNote: "在對話裡，助手會替你呼叫這個外掛的工具——你只要說清需求即可。你也可以在本外掛的市場頁把它裝到你的託管機器人上，或在自託管 Bot Work 裡安裝簽名包。",
      chatCtaTitle: "在對話裡使用", /* loopcont3 */
      chatPrefill: "使用{name}：", /* loopcont3 */
      manualTitle: "手動執行", /* loopcont3 */
      toolGeneric: "插件工具", /* loopcont3 */
      errs: {
        algorithm: "演算法必須是 SHA-256、SHA-1 或 MD5。", /* loopcont3 */
        amountInvalid: "金額不合法。", /* loopcont3 */
        cannotConvertP: "這兩個單位之間不能互相換算：", /* loopcont3 */
        codec: "編碼方式必須是以下之一：Base64 編碼、Base64 解碼、URL 編碼、URL 解碼。", /* loopcont3 */
        contentRange: "內容長度須在 1 到 1000 個字元之間。", /* loopcont3 */
        countRange: "數量必須是 1 到 20 之間的整數。", /* loopcont3 */
        currencyCode: "幣種代碼不合法。", /* loopcont3 */
        internal: "插件內部出了問題，請再試一次。", /* loopcont3 */
        invalidBase64: "這不是合法的 Base64 輸入。", /* loopcont3 */
        langList: "語言列表沒能載入出來。", /* loopcont3 */
        marketDown: "行情資料源暫時不可用，請稍後再試。", /* loopcont3 */
        modeCase: "格式必須是以下之一：全大寫、全小寫、首字母大寫、駝峰、下劃線、短橫線。", /* loopcont3 */
        modeJson: "操作必須是：格式化、壓縮或校驗。", /* loopcont3 */
        noPreview: "這個頁面上沒有找到可預覽的資訊。", /* loopcont3 */
        noPrice: "Kraken 上沒有這個交易對的價格。", /* loopcont3 */
        pairInvalid: "交易對格式不對——試試 BTC/USD 這樣的寫法。", /* loopcont3 */
        qrDown: "二維碼服務暫時不可用，請稍後再試。", /* loopcont3 */
        qrStore: "二維碼沒能保存下來。", /* loopcont3 */
        rateMissing: "這兩種貨幣之間沒有可用匯率。", /* loopcont3 */
        shortAlloc: "沒能分配到短鏈碼，請再試一次。", /* loopcont3 */
        shortCreate: "短連結沒能建立成功。", /* loopcont3 */
        shortMissing: "沒有找到這個短連結。", /* loopcont3 */
        sourceLang: "源語言代碼不合法。", /* loopcont3 */
        targetLang: "目標語言代碼不合法。", /* loopcont3 */
        textRequired: "請填寫文本。", /* loopcont3 */
        textString: "文本必須是字串。", /* loopcont3 */
        textTooLong: "文本太長了（最多 5000 個字元）。", /* loopcont3 */
        translateDown: "翻譯服務暫時不可用，請稍後再試。", /* loopcont3 */
        unavailable: "這個工具暫時不可用。", /* loopcont3 */
        unitsKnown: "源單位和目標單位都必須是已知單位。", /* loopcont3 */
        unknownToolP: "未知工具：", /* loopcont3 */
        unknownUnitP: "未知單位：", /* loopcont3 */
        urlEmpty: "請填寫網址。", /* loopcont3 */
        urlInvalid: "這個網址不合法。", /* loopcont3 */
        urlRequired: "請填寫網址。", /* loopcont3 */
        urlScheme: "只允許 http(s) 網址。", /* loopcont3 */
        valueEmpty: "請填寫一個值。", /* loopcont3 */
        valueNumber: "數值必須是數字。", /* loopcont3 */
        valueParse: "這個值不是能識別的時間戳或日期。", /* loopcont3 */
        valueRange: "這個值超出了時間戳的範圍。", /* loopcont3 */
      },
    },
    component: {
      title: '請求核准',
      intro: 'liubose 正在 Telegram 裡請你核准一件事。',
      tool: '動作',
      effect: '影響',
      expires: '這個連結將在 {time} 過期。',
      approve: '核准',
      reject: '拒絕',
      doneApproved: '已核准——結果已經送回。',
      doneRejected: '已拒絕——結果已經送回。',
      already: '這件事已經在別處處理過了。',
      expired: '這個連結已經過期。請讓機器人重新發一個。',
      invalid: '這個連結無效。',
      failed: '決定沒能送達。回到對話裡再試一次。',
      used: '這個連結已經用過了。',
      buyIntro: "在這裡購買這個插件——一次付清，這頁隨即變成可以直接使用它的地方。", /* loopcont3 */
      marketIntro: '在這裡瀏覽目錄、管理你的機器人裝了哪些插件——安裝、停用、卸載都在這一頁完成。',
      loginToManage: '登入後查看你的機器人並管理它們的插件。',
      blockOfficial: '這裡只能安裝官方插件。',
      blockTier: '這個插件以獨立程序執行，無法裝到託管機器人上。',
      blockHost: '這個插件暫時與本機不相容。',
      loginBtn: "登入", /* loopcont3 */
      checkStatus: "刷新狀態", /* loopcont3 */
      notAvailable: "這個插件已不可購買。", /* loopcont3 */
      goneFree: "好消息——這個插件現在免費了，可以在它的試用頁直接使用：", /* loopcont3 */
      useHereNote: "你已擁有這個插件——可以直接在本頁使用。", /* loopcont3 */
      botKeyNote: "裝進機器人後使用時，把上面的授權金鑰填進插件設定裡。", /* loopcont3 */
      giveAiLink: "要完成對話裡的安裝，把這條簽名下載連結發給助手：", /* loopcont3 */
      orderFailed: "訂單沒能建立，請再試一次。", /* loopcont3 */
      txFailed: "這筆交易沒能受理，請核對雜湊後再試。", /* loopcont3 */
      errBadMarketAct187: "外掛市集操作不合法，未更改任何安裝狀態。請檢查後重試。", /* loop187 */
    },    hosted: {
      title: "安裝到你的託管機器人",
      intro: "選擇一個機器人來安裝這個外掛。之後隨時可以在這裡停用或卸載。",
      notOpen: "本頁一鍵安裝尚未開放。在對話裡讓助手幫你裝即可——直接開口就行。",
      noBot: "你還沒有託管機器人。先去對話裡建立一個，再回來安裝。",
      createBot: "打開對話",
      botFallback: "我的機器人",
      stateInstalled: "已安裝",
      stateDisabled: "已停用",
      stateNone: "未安裝",
      installBtn: "安裝",
      uninstallBtn: "卸載",
      disableBtn: "停用",
      enableBtn: "啟用",
      transferWarn: "注意：這個外掛目前裝在 {bot} 上。在這裡安裝會把它轉到這個機器人。",
      mineLink: "我的機器人外掛",
      mineTitle: "我的機器人外掛",
      mineNote: "這裡列的是你從本頁安裝或管理的外掛。助手在對話裡裝的外掛在對話裡管理，不會列在這裡。",
      mineEmpty: "這裡還沒有外掛。去外掛頁安裝一個，就會顯示在這裡。",
      missingNote: "框架側已沒有這條安裝記錄（可能已在對話裡移除）。在這裡卸載即可清掉這條記錄。",
      entitled: "授權：有效",
      notEntitled: "授權：已失效——機器人呼叫會被拒絕。",
      errBadBotAct186: "外掛操作不合法，未更改任何安裝狀態。請檢查後重試。",
      msg: {
        installed: "安裝好了，機器人現在可以用這個外掛。",
        uninstalled: "已卸載。",
        disabled: "已為這個機器人停用。",
        enabled: "已重新啟用。",
        failed: "沒有成功，請稍後再試。",
        notEntitled: "這個外掛需要先有有效的授權——先在上方購買，再安裝。",
        unavailable: "這個外掛不能安裝到託管機器人。",
      },
    },

  },
  ja: {
    market: {
      title: 'プラグインマーケット',
      sub: 'Bot Work のプラグイン——署名付き、権限を明示し、インストール前にこのホストとの互換性をチェックします。',
      empty: 'まだ公開されているプラグインはありません。',
      by: '{publisher} 提供',
      version: 'バージョン {v}',
      license: 'ライセンス {x}',
      tierL0: '提供元自身のサーバーで動作',
      tierL1: '独立したプロセスとして動作',
      needsHost: 'プラグインホスト {range} が必要です — このホストにはまだ対応していません',
      compatible: 'このホストと互換性があります',
      backToMarket: 'マーケットに戻る',
      official: '公式',
      free: '無料',
      submitCta: '開発者の方へ：自分のプラグインを提出',
      searchPh: '名前や用途でプラグインを検索',
      searchNoResults: '検索に一致するプラグインはありません。',
      clearSearch: '検索をクリア',
      hotTitle: '人気',
      newTitle: '新着',
      inUseCount: '{n} 人が利用中',
      viewDetails: '見る',
      loginToInstall: 'ログインしてインストール',
      createBotFirst: '先にボットを作成',
      installOn: '{bot} にインストール',
      compatReasons: {
        'manifest-version-unsupported': 'このプラグインは、このホストより新しいプラグイン形式を必要とします。',
        'host-range-invalid': 'このプラグインのホストバージョン範囲を読み取れません。',
        'host-version-mismatch': 'このプラグインには別のプラグインホストのバージョンが必要です。',
        'runtime-tier-unsupported': 'このプラグインの実行方式はホスト型ボットでサポートされていません。',
        'capability-unsupported': 'このプラグインが求める機能はホスト型ボットでは提供されません。',
        'manifest-invalid': 'このプラグインパッケージは検証を通りませんでした。',
        'grant-exceeds-declaration': 'このプラグインは宣言を超えるアクセスを求めています。',
        'plugin-not-in-catalog': 'このプラグインはカタログにありません。',
        'no-signed-bundle': 'このプラグインにはインストールできる署名済みパッケージがありません。',
      },
      categories: {
        content: 'コンテンツ',
        data: 'データ・相場',
        tools: 'ツール',
      },
    },
    detail: {
      permissions: 'このプラグインができること',
      permIntro: 'これらの権限は提供元が事前に宣言したものです。ここにないものは許可されません。',
      network: 'ネットワーク',
      networkEmpty: 'ネットワークには接続しません。',
      networkNote: '接続できるのはここに挙げられたアドレスだけです。それ以外はブロックされます。',
      secrets: 'キー',
      secretsEmpty: 'キーは使用しません。',
      secretsNote: 'キーは Bot Work が保管し、プラグイン自体がキーを見ることはありません。',
      viaProvider: '自身のエンドポイントへ送信',
      viaHost: 'Bot Work が代わりに送信',
      tools: 'Bot Work に実行を頼めるホストツール',
      toolsEmpty: 'Bot Work にツールの実行を頼むことはできません。',
      toolsNote: 'Bot Work が代行するツールも、あなたの承認を通ります。',
      signer: '署名者',
      source: '提供元のページ',
      hostRange: 'プラグインホスト',
      installNote: 'セルフホスト：提供元のページでパッケージを入手し、Bot Work のプラグインインストーラーでインストールしてください。インストール時に署名を検証します。',
      notFound: 'このプラグインは公開されていません。',
      weblinkFetchNote: 'このプラグインは、あなたが渡したウェブアドレスを取得します——取得こそがその機能であり、ドメイン一覧に隠さずここに明示します。',
    },
    buy: {
      backToPlugin: 'プラグインに戻る',
      bundleLinkBtn: '署名付きダウンロードリンクを作成',
      bundleLinkHint: 'このリンクは最大72時間有効で、ライセンスが有効な間のみ使えます。自宅ホストのBot Workに貼り付けてリンクからインストールしてください。',
      bundleLinkTitle: '署名付きダウンロードリンク',
      buyBtn: '購入',
      buyPrice: '買い切り価格：{price}。今後のアップデートも含め、ずっと使えます。',
      buyTitle: '{name} を購入',
      cancelOrder: 'この注文をキャンセル',
      cancelNotDone150: "注文はキャンセルされませんでした。状態は変わっていません。すでに閉じている可能性があります。",
      orderClosed: 'この注文は終了しています（キャンセルまたは期限切れ）ため、支払えません。購入する場合はプラグインページから再度注文してください。',
      continuePay: '支払いへ進む',
      getFree: 'このプラグインは無料です。署名済みパッケージはこちら：',
      getTitle: 'このプラグインを入手',
      hostedNote: "ワンクリックインストールが使えます：購入後、このページから直接ホスト型ボットにインストールできます——チャットでアシスタントに頼んでもOKです。ライセンスと署名済みパッケージも従来どおり付属し、自宅ホストの Bot Work で使えます。",
      installSteps: 'インストール方法：自宅ホストのBot Workでリンクからプラグインを追加し、このアドレスを貼り付けてください。インストール時に署名が検証されます。有料購入後はライセンスキーをプラグイン設定にも貼り付けてください。',
      licenseLabel: 'ライセンスキー（プラグイン設定に貼り付け）：',
      loginToBuy: 'このプラグインを購入するにはログインしてください。',
      noChain: '暗号資産の支払いアドレスはまだ設定されていません。Stars、銀行カード、または暗号資産でお支払いいただけます。',
      openBot: 'ボットを開いて支払う',
      ownedTitle: 'このプラグインを所有しています',
      paidDone: '支払いが確認されました——ライセンスキーはプラグインページにあります。',
      payAddress: 'アドレス',
      payAmount: '正確な金額（USD換算）',
      payChainHint: '正確な金額を下のアドレスに送り、取引ハッシュを送信してください。担当者が確認します。',
      payClaimed: '取引を送信しました——確認待ちです。',
      payCrypto: '暗号資産で支払う',
      payCryptoHint: '暗号資産の支払いページで決済を完了してください。支払いが着金すると、このページは自動で更新されます。',
      payMemo: 'メモ',
      payStars: 'Telegram Starsで支払う',
      payStarsHint: 'この注文は {stars} Stars です。Telegramボット内で支払ってください：',
      payTitle: '支払い',
      payWaiting: '支払い後、ここに戻ってください——入金が確認されるとこのページが更新されます。',
      pendingOrder: '未完了の注文があります（{no}）。',
      txLabel: '取引ハッシュ',
      txSubmit: '取引を送信',
    },
    submit: {
      aiLabel: 'AI一次審査',
      bundleLabel: 'プラグインバンドル JSON（{manifest, signature}）',
      bundleUrlLabel: '…またはバンドルの公開 https アドレス',
      contactLabel: '連絡先（メールまたはTelegram）',
      errors: {
        bundle_fetch_failed: 'バンドルのアドレスを取得できませんでした。',
        bundle_missing_or_too_large: 'バンドルがありません、または256 KBを超えています。',
        bundle_no_manifest: 'バンドルに manifest オブジェクトがありません。',
        bundle_not_json: 'バンドルが有効な JSON ではありません。',
        daily_limit: '1日の提出上限に達しました。',
        pubkey_required: 'PEM公開鍵が必要です。',
        publisher_and_contact_required: '発行者名と連絡先は必須です。',
        bad_fields168: "発行者名（最大120文字）、連絡先（最大200文字）、bundleアドレス（最大500文字）のいずれかが無効か、bundle JSONとbundleアドレスの両方が入力されています。プラグインは提出されていません。短くするか、どちらか一方だけにして再試行してください。",
        bad_fields169: "bundle JSONまたは公開鍵が無効です。プラグインは提出されていません。プレーンテキストとして貼り付けて再試行してください。",
        publisher_mismatch: '発行者名はマニフェストの publisher と一致する必要があります。',
        too_fast: '提出の間隔は1分以上空けてください。',
        too_many_pending: '審査中の提出がすでに5件あります。',
        unknown: "この送信で問題が発生しました。プラグインバンドルを確認して再試行してください。", /* loopcont3 */
      },
      humanNoteLabel: '審査メモ',
      intro: 'サードパーティ製プラグインは当面無料で掲載されます。すべての提出は自動スクリーニング、AI一次審査、人による最終審査を通ります——AIが単独で公開することは決してありません。',
      mineEmpty: 'まだ何も提出していません。',
      mineLink: '自分の提出',
      mineTitle: '自分の提出',
      resubmitNotDone150: "再提出は受け付けられませんでした。この提出は修正待ちではないか、あなたのものではありません。",
      pubkeyLabel: 'バンドルの署名に使った Ed25519 公開鍵（PEM）',
      publisherLabel: '発行者名（マニフェストと一致）',
      resubmitBtn: '修正して再提出',
      status: {
        changes_requested: '修正依頼',
        pending_review: '審査中',
        published: '公開済み',
        rejected: '却下',
        screening_failed: 'スクリーニング不合格——指摘された問題を直して再提出してください',
      },
      statusLabel: 'ステータス',
      statusUnknown: "不明な状態", /* loopcont3 */
      screenKeys: {
        compat: "互換性", /* loopcont3 */
        disclosure: "開示チェック", /* loopcont3 */
        endpoint: "エンドポイント到達性", /* loopcont3 */
        endpoint_coverage: "エンドポイント網羅の宣言", /* loopcont3 */
        ownership: "所有権", /* loopcont3 */
        shape: "マニフェスト構造", /* loopcont3 */
        signature: "署名", /* loopcont3 */
      },
      submitBtn: '審査に提出',
      title: 'プラグインを提出',
    },
    use: {
      useTitle: "{name} を使う", /* loopcont3 */
      useIntro: "このプラグインはブラウザでそのまま実行できます。インストールは不要です。セルフホストの Bot Work にインストールすれば、同じツールがそちらでも使えます。", /* loopcont3 */
      useNow: "今すぐ使う", /* loopcont3 */
      loginToUse: "ログインして使う", /* loopcont3 */
      buyNow: "{price} で購入", /* loopcont3 */
      copyKey: "コピー", /* loopcont3 */
      needBuyT: "これは有料プラグインです", /* loopcont3 */
      needBuy: "このプラグインはまだ購入していません。一度購入すれば、ここでもセルフホストの Bot Work でも使えます。", /* loopcont3 */
      runBtn: "実行", /* loopcont3 */
      resultT: "結果", /* loopcont3 */
      rateLimited: "実行が多すぎます。1 分待ってから再試行してください。", /* loopcont3 */
      fieldRequired: "入力してください：{field}", /* loopcont3 */
      fieldInvalid: "この項目の値が無効です：{field}", /* loopcont3 */
      errTool: "そのツールは利用できません。", /* loopcont3 */
      chatCtaBtn: "チャットを開いて {name} を使う", /* loopcont3 */
      chatCtaNote: "チャットでは、アシスタントがこのプラグインのツールを代わりに呼び出します——やりたいことを伝えるだけです。このプラグインの市場ページからホスト型ボットにインストールすることも、自宅ホストの Bot Work に署名済みパッケージを入れることもできます。",
      chatCtaTitle: "チャットで使う", /* loopcont3 */
      chatPrefill: "{name} を使う：", /* loopcont3 */
      manualTitle: "手動で実行", /* loopcont3 */
      toolGeneric: "プラグインツール", /* loopcont3 */
      errs: {
        algorithm: "アルゴリズムは SHA-256、SHA-1、MD5 のいずれかである必要があります。", /* loopcont3 */
        amountInvalid: "その金額は無効です。", /* loopcont3 */
        cannotConvertP: "その 2 つの単位は相互に変換できません：", /* loopcont3 */
        codec: "コーデックは次のいずれかである必要があります：Base64 エンコード、Base64 デコード、URL エンコード、URL デコード。", /* loopcont3 */
        contentRange: "内容は 1〜1000 文字である必要があります。", /* loopcont3 */
        countRange: "個数は 1〜20 の整数である必要があります。", /* loopcont3 */
        currencyCode: "その通貨コードは無効です。", /* loopcont3 */
        internal: "プラグイン内部で問題が発生しました。再試行してください。", /* loopcont3 */
        invalidBase64: "有効な Base64 入力ではありません。", /* loopcont3 */
        langList: "言語リストを読み込めませんでした。", /* loopcont3 */
        marketDown: "市場データソースは現在利用できません。後でもう一度お試しください。", /* loopcont3 */
        modeCase: "スタイルは次のいずれかである必要があります：upper、lower、title、camel、snake、kebab。", /* loopcont3 */
        modeJson: "操作は format、minify、validate のいずれかである必要があります。", /* loopcont3 */
        noPreview: "そのページにプレビュー情報が見つかりませんでした。", /* loopcont3 */
        noPrice: "Kraken にはそのペアの価格がありません。", /* loopcont3 */
        pairInvalid: "そのペアの形式が正しくありません。BTC/USD のような形式をお試しください。", /* loopcont3 */
        qrDown: "QR コードサービスは現在利用できません。後でもう一度お試しください。", /* loopcont3 */
        qrStore: "QR コードを保存できませんでした。", /* loopcont3 */
        rateMissing: "その通貨間のレートがありません。", /* loopcont3 */
        shortAlloc: "短縮コードを割り当てられませんでした。再試行してください。", /* loopcont3 */
        shortCreate: "短縮リンクを作成できませんでした。", /* loopcont3 */
        shortMissing: "その短縮リンクは見つかりませんでした。", /* loopcont3 */
        sourceLang: "そのソース言語コードは無効です。", /* loopcont3 */
        targetLang: "そのターゲット言語コードは無効です。", /* loopcont3 */
        textRequired: "テキストを入力してください。", /* loopcont3 */
        textString: "テキストは文字列である必要があります。", /* loopcont3 */
        textTooLong: "テキストが長すぎます（最大 5000 文字）。", /* loopcont3 */
        translateDown: "翻訳サービスは現在利用できません。後でもう一度お試しください。", /* loopcont3 */
        unavailable: "このツールは現在利用できません。", /* loopcont3 */
        unitsKnown: "変換元と変換先の単位はどちらも既知の単位である必要があります。", /* loopcont3 */
        unknownToolP: "不明なツール：", /* loopcont3 */
        unknownUnitP: "不明な単位：", /* loopcont3 */
        urlEmpty: "Web アドレスを入力してください。", /* loopcont3 */
        urlInvalid: "その Web アドレスは無効です。", /* loopcont3 */
        urlRequired: "Web アドレスを入力してください。", /* loopcont3 */
        urlScheme: "http(s) アドレスのみ許可されています。", /* loopcont3 */
        valueEmpty: "値を入力してください。", /* loopcont3 */
        valueNumber: "値は数値である必要があります。", /* loopcont3 */
        valueParse: "その値は認識できるタイムスタンプまたは日付ではありません。", /* loopcont3 */
        valueRange: "その値はタイムスタンプの範囲外です。", /* loopcont3 */
      },
    },
    component: {
      title: '承認のリクエスト',
      intro: 'liubose が Telegram であなたの承認を求めています。',
      tool: 'アクション',
      effect: '影響',
      expires: 'このリンクは {time} に期限切れになります。',
      approve: '承認',
      reject: '拒否',
      doneApproved: '承認しました — 結果を送り返しました。',
      doneRejected: '拒否しました — 結果を送り返しました。',
      already: 'このリクエストはすでに別の場所で処理されました。',
      expired: 'このリンクは期限切れです。ボットに新しいリンクを送ってもらってください。',
      invalid: 'このリンクは無効です。',
      failed: '決定を届けられませんでした。チャットに戻ってもう一度お試しください。',
      used: 'このリンクはすでに使用されています。',
      buyIntro: "ここでこのプラグインを購入してください。一度支払えば、このページがそのまま使える場所になります。", /* loopcont3 */
      marketIntro: 'カタログを見て、あなたのボットにインストール済みのプラグインを管理できます。インストール・無効化・アンインストールはすべてここで行えます。',
      loginToManage: 'ログインすると、あなたのボットとそのプラグインを管理できます。',
      blockOfficial: 'ここでは公式プラグインのみインストールできます。',
      blockTier: 'このプラグインは独立プロセスとして動作するため、ホスト型ボットにはインストールできません。',
      blockHost: 'このプラグインはまだこのホストと互換性がありません。',
      loginBtn: "ログイン", /* loopcont3 */
      checkStatus: "状態を確認", /* loopcont3 */
      notAvailable: "このプラグインはもう購入できません。", /* loopcont3 */
      goneFree: "朗報です。このプラグインは無料になりました。試用ページでそのまま使えます：", /* loopcont3 */
      useHereNote: "このプラグインを所有しています。このページでそのまま使えます。", /* loopcont3 */
      botKeyNote: "インストール後にボット内で使うには、上記のライセンスキーをプラグイン設定に貼り付けてください。", /* loopcont3 */
      giveAiLink: "チャットでのインストールを完了するには、この署名付きダウンロードリンクをアシスタントに貼り付けてください：", /* loopcont3 */
      orderFailed: "注文を作成できませんでした。再試行してください。", /* loopcont3 */
      txFailed: "その取引は受理できませんでした。ハッシュを確認して再試行してください。", /* loopcont3 */
      errBadMarketAct187: "プラグイン市場の操作が無効です。インストール状態は変更されていません。確認して再試行してください。", /* loop187 */
    },    hosted: {
      title: "ホスト型ボットにインストール",
      intro: "このプラグインをインストールするボットを選んでください。ここでいつでも無効化やアンインストールができます。",
      notOpen: "このページからのワンクリックインストールはまだ開放されていません。チャットでアシスタントに頼めばインストールできます。",
      noBot: "ホスト型ボットがまだありません。まずチャットで作成してから、戻ってインストールしてください。",
      createBot: "チャットを開く",
      botFallback: "マイボット",
      stateInstalled: "インストール済み",
      stateDisabled: "無効化中",
      stateNone: "未インストール",
      installBtn: "インストール",
      uninstallBtn: "アンインストール",
      disableBtn: "無効化",
      enableBtn: "有効化",
      transferWarn: "注意：このプラグインは現在 {bot} に入っています。ここでインストールすると、このボットへ移ります。",
      mineLink: "ボットのプラグイン",
      mineTitle: "ボットのプラグイン",
      mineNote: "ここには、このページからインストールまたは管理しているプラグインが表示されます。アシスタントがチャット内でインストールしたプラグインはチャットで管理され、ここには表示されません。",
      mineEmpty: "まだ何もありません。プラグインのページからインストールすると、ここに表示されます。",
      missingNote: "フレームワーク側にこのインストール記録がもうありません（チャットで削除された可能性があります）。ここでアンインストールすると記録が消えます。",
      entitled: "ライセンス：有効",
      notEntitled: "ライセンス：無効——ボットからの呼び出しは拒否されます。",
      errBadBotAct186: "プラグイン操作が無効です。インストール状態は変更されていません。確認して再試行してください。",
      msg: {
        installed: "インストールしました。ボットがこのプラグインを使えます。",
        uninstalled: "アンインストールしました。",
        disabled: "このボットでは無効化しました。",
        enabled: "再び有効化しました。",
        failed: "うまくいきませんでした。しばらくしてからもう一度お試しください。",
        notEntitled: "このプラグインには有効なライセンスが先に必要です——上で購入してからインストールしてください。",
        unavailable: "このプラグインはホスト型ボットにインストールできません。",
      },
    },

  },
  ko: {
    market: {
      title: '플러그인 마켓',
      sub: 'Bot Work 플러그인 — 서명되어 있고, 권한이 선언되어 있으며, 설치 전에 이 호스트와 호환되는지 검사합니다.',
      empty: '아직 등록된 플러그인이 없습니다.',
      by: '{publisher} 제공',
      version: '버전 {v}',
      license: '라이선스 {x}',
      tierL0: '게시자 자신의 서버에서 실행',
      tierL1: '독립 프로세스로 실행',
      needsHost: '플러그인 호스트 {range} 필요 — 아직 이 호스트와 호환되지 않음',
      compatible: '이 호스트와 호환됨',
      backToMarket: '마켓으로 돌아가기',
      official: '공식',
      free: '무료',
      submitCta: '개발자: 내 플러그인 제출하기',
      searchPh: '이름이나 용도로 플러그인 검색',
      searchNoResults: '검색과 일치하는 플러그인이 없습니다.',
      clearSearch: '검색 지우기',
      hotTitle: '인기',
      newTitle: '새로 등록',
      inUseCount: '{n}명 사용 중',
      viewDetails: '보기',
      loginToInstall: '로그인 후 설치',
      createBotFirst: '먼저 봇 만들기',
      installOn: '{bot}에 설치',
      compatReasons: {
        'manifest-version-unsupported': '이 플러그인은 이 호스트보다 새로운 플러그인 형식이 필요합니다.',
        'host-range-invalid': '이 플러그인의 호스트 버전 범위를 읽을 수 없습니다.',
        'host-version-mismatch': '이 플러그인에는 다른 플러그인 호스트 버전이 필요합니다.',
        'runtime-tier-unsupported': '이 플러그인의 실행 방식은 호스팅 봇에서 지원하지 않습니다.',
        'capability-unsupported': '이 플러그인이 요구하는 기능은 호스팅 봇에서 제공하지 않습니다.',
        'manifest-invalid': '이 플러그인 패키지가 검증을 통과하지 못했습니다.',
        'grant-exceeds-declaration': '이 플러그인은 선언보다 많은 접근을 요구합니다.',
        'plugin-not-in-catalog': '이 플러그인은 카탈로그에 없습니다.',
        'no-signed-bundle': '이 플러그인에는 설치할 서명 패키지가 없습니다.',
      },
      categories: {
        content: '콘텐츠',
        data: '데이터 및 시세',
        tools: '도구',
      },
    },
    detail: {
      permissions: '이 플러그인이 할 수 있는 일',
      permIntro: '이 권한들은 게시자가 미리 선언한 것입니다. 여기에 없는 것은 부여되지 않습니다.',
      network: '네트워크',
      networkEmpty: '네트워크에 연결하지 않습니다.',
      networkNote: '여기에 나열된 주소에만 연결할 수 있고, 그 외는 차단됩니다.',
      secrets: '키',
      secretsEmpty: '키를 사용하지 않습니다.',
      secretsNote: '키는 Bot Work가 보관하며, 플러그인은 키 자체를 절대 볼 수 없습니다.',
      viaProvider: '자신의 엔드포인트로 전송',
      viaHost: 'Bot Work가 대신 전송',
      tools: 'Bot Work에 실행을 요청할 수 있는 호스트 도구',
      toolsEmpty: 'Bot Work에 어떤 도구 실행도 요청할 수 없습니다.',
      toolsNote: 'Bot Work가 대신 실행하는 도구도 당신의 승인을 거칩니다.',
      signer: '서명자',
      source: '게시자 페이지',
      hostRange: '플러그인 호스트',
      installNote: '자체 호스팅: 게시자 페이지에서 패키지를 받아 Bot Work 플러그인 설치 도구로 설치하세요. 설치할 때 서명을 검증합니다.',
      notFound: '이 플러그인은 등록되어 있지 않습니다.',
      weblinkFetchNote: '이 플러그인은 사용자가 제공한 웹 주소를 가져옵니다 — 가져오는 것이 바로 그 기능이며, 도메인 목록에 숨기지 않고 여기에 공개합니다.',
    },
    buy: {
      backToPlugin: '플러그인으로 돌아가기',
      bundleLinkBtn: '서명된 다운로드 링크 만들기',
      bundleLinkHint: '이 링크는 최대 72시간 유효하며 라이선스가 활성 상태일 때만 작동합니다. 자체 호스팅 Bot Work에 붙여넣어 링크로 설치하세요.',
      bundleLinkTitle: '서명된 다운로드 링크',
      buyBtn: '구매',
      buyPrice: '일회성 가격: {price}. 향후 업데이트를 포함해 계속 사용할 수 있습니다.',
      buyTitle: '{name} 구매',
      cancelOrder: '이 주문 취소',
      cancelNotDone150: "주문이 취소되지 않았습니다. 상태는 바뀌지 않았습니다. 이미 종료되었을 수 있습니다.",
      orderClosed: '이 주문은 종료되어(취소 또는 만료) 더 이상 결제할 수 없습니다. 구매하려면 플러그인 페이지에서 다시 주문해 주세요.',
      continuePay: '결제 계속하기',
      getFree: '이 플러그인은 무료입니다. 서명된 패키지 주소:',
      getTitle: '이 플러그인 받기',
      hostedNote: "원클릭 설치가 열렸습니다: 구매 후 이 페이지에서 바로 호스팅 봇에 설치할 수 있고, 채팅에서 어시스턴트에게 부탁해도 됩니다. 라이선스와 서명된 패키지도 그대로 제공되어 자체 호스팅 Bot Work에서 사용할 수 있습니다.",
      installSteps: '설치 방법: 자체 호스팅 Bot Work에서 링크로 플러그인을 추가하고 이 주소를 붙여넣으세요. 설치 중 서명이 검증됩니다. 유료 구매 후에는 라이선스 키를 플러그인 설정에도 붙여넣으세요.',
      licenseLabel: '라이선스 키(플러그인 설정에 붙여넣기):',
      loginToBuy: '이 플러그인을 구매하려면 로그인하세요.',
      noChain: '암호화폐 결제 주소가 아직 설정되지 않았습니다. Stars, 은행 카드 또는 암호자산으로 결제할 수 있습니다.',
      openBot: '봇을 열어 결제',
      ownedTitle: '이 플러그인을 소유하고 있습니다',
      paidDone: '결제가 확인되었습니다 — 라이선스 키는 플러그인 페이지에 있습니다.',
      payAddress: '주소',
      payAmount: '정확한 금액(USD 가치)',
      payChainHint: '아래 주소로 정확한 금액을 보낸 뒤 거래 해시를 제출하세요. 담당자가 직접 확인합니다.',
      payClaimed: '거래가 제출되었습니다 — 확인 대기 중입니다.',
      payCrypto: '암호화폐로 결제',
      payCryptoHint: '암호화폐 결제 페이지에서 결제를 완료하세요. 결제가 도착하면 이 페이지가 자동으로 업데이트됩니다.',
      payMemo: '메모',
      payStars: 'Telegram Stars로 결제',
      payStarsHint: '이 주문은 {stars} Stars입니다. Telegram 봇 안에서 결제하세요:',
      payTitle: '결제',
      payWaiting: '결제 후 여기로 돌아오세요 — 입금이 확인되면 이 페이지가 업데이트됩니다.',
      pendingOrder: '진행 중인 주문이 있습니다({no}).',
      txLabel: '거래 해시',
      txSubmit: '거래 제출',
    },
    submit: {
      aiLabel: 'AI 1차 검토',
      bundleLabel: '플러그인 번들 JSON({manifest, signature})',
      bundleUrlLabel: '…또는 번들의 공개 https 주소',
      contactLabel: '연락처(이메일 또는 Telegram)',
      errors: {
        bundle_fetch_failed: '번들 주소를 가져올 수 없습니다.',
        bundle_missing_or_too_large: '번들이 없거나 256 KB를 초과합니다.',
        bundle_no_manifest: '번들에 manifest 객체가 없습니다.',
        bundle_not_json: '번들이 유효한 JSON이 아닙니다.',
        daily_limit: '일일 제출 한도에 도달했습니다.',
        pubkey_required: 'PEM 공개 키가 필요합니다.',
        publisher_and_contact_required: '게시자 이름과 연락처가 필요합니다.',
        bad_fields168: "게시자 이름(최대 120자), 연락처(최대 200자) 또는 bundle 주소(최대 500자)가 올바르지 않거나 bundle JSON과 bundle 주소를 모두 입력했습니다. 플러그인이 제출되지 않았습니다. 줄이거나 하나만 입력한 뒤 다시 시도하세요.",
        bad_fields169: "bundle JSON 또는 공개 키가 올바르지 않습니다. 플러그인이 제출되지 않았습니다. 일반 텍스트로 붙여넣은 뒤 다시 시도하세요.",
        publisher_mismatch: '게시자 이름이 매니페스트의 publisher와 일치해야 합니다.',
        too_fast: '제출 간격은 1분 이상 두세요.',
        too_many_pending: '이미 검토 중인 제출이 5건 있습니다.',
        unknown: "제출에 문제가 생겼습니다. 플러그인 번들을 확인하고 다시 시도하세요.", /* loopcont3 */
      },
      humanNoteLabel: '검토자 메모',
      intro: '타사 플러그인은 1단계에서 무료로 등록됩니다. 모든 제출은 자동 심사, AI 1차 검토, 사람의 최종 검토를 거칩니다 — AI가 단독으로 게시할 수는 없습니다.',
      mineEmpty: '아직 제출한 것이 없습니다.',
      mineLink: '내 제출',
      mineTitle: '내 제출',
      resubmitNotDone150: "재제출이 수락되지 않았습니다. 이 제출은 수정 대기 상태가 아니거나 본인의 제출이 아닙니다.",
      pubkeyLabel: '번들 서명에 사용한 Ed25519 공개 키(PEM)',
      publisherLabel: '게시자 이름(매니페스트와 일치)',
      resubmitBtn: '수정 후 다시 제출',
      status: {
        changes_requested: '수정 요청됨',
        pending_review: '검토 중',
        published: '게시됨',
        rejected: '거부됨',
        screening_failed: '심사 실패 — 지적된 문제를 수정해 다시 제출하세요',
      },
      statusLabel: '상태',
      statusUnknown: "알 수 없는 상태", /* loopcont3 */
      screenKeys: {
        compat: "호환성", /* loopcont3 */
        disclosure: "공개 검사", /* loopcont3 */
        endpoint: "엔드포인트 도달 가능성", /* loopcont3 */
        endpoint_coverage: "엔드포인트 커버리지 선언", /* loopcont3 */
        ownership: "소유권", /* loopcont3 */
        shape: "매니페스트 구조", /* loopcont3 */
        signature: "서명", /* loopcont3 */
      },
      submitBtn: '검토 제출',
      title: '플러그인 제출',
    },
    use: {
      useTitle: "{name} 사용", /* loopcont3 */
      useIntro: "이 플러그인은 브라우저에서 바로 실행됩니다. 설치가 필요 없습니다. 셀프호스팅 Bot Work에 설치하면 같은 도구를 그곳에서도 쓸 수 있습니다.", /* loopcont3 */
      useNow: "지금 사용", /* loopcont3 */
      loginToUse: "로그인 후 사용", /* loopcont3 */
      buyNow: "{price}에 구매", /* loopcont3 */
      copyKey: "복사", /* loopcont3 */
      needBuyT: "유료 플러그인입니다", /* loopcont3 */
      needBuy: "아직 이 플러그인을 구매하지 않았습니다. 한 번 구매하면 여기서도 셀프호스팅 Bot Work에서도 사용할 수 있습니다.", /* loopcont3 */
      runBtn: "실행", /* loopcont3 */
      resultT: "결과", /* loopcont3 */
      rateLimited: "실행이 너무 잦습니다. 1분 기다렸다가 다시 시도하세요.", /* loopcont3 */
      fieldRequired: "입력하세요: {field}", /* loopcont3 */
      fieldInvalid: "이 항목의 값이 유효하지 않습니다: {field}", /* loopcont3 */
      errTool: "해당 도구를 사용할 수 없습니다.", /* loopcont3 */
      chatCtaBtn: "채팅을 열고 {name} 사용", /* loopcont3 */
      chatCtaNote: "채팅에서는 어시스턴트가 이 플러그인의 도구를 대신 호출합니다 — 원하는 것만 말씀하세요. 이 플러그인의 마켓 페이지에서 호스팅 봇에 설치하거나, 자체 호스팅 Bot Work에 서명된 패키지를 설치할 수도 있습니다.",
      chatCtaTitle: "채팅에서 사용", /* loopcont3 */
      chatPrefill: "{name} 사용: ", /* loopcont3 */
      manualTitle: "수동 실행", /* loopcont3 */
      toolGeneric: "플러그인 도구", /* loopcont3 */
      errs: {
        algorithm: "알고리즘은 SHA-256, SHA-1 또는 MD5여야 합니다.", /* loopcont3 */
        amountInvalid: "금액이 유효하지 않습니다.", /* loopcont3 */
        cannotConvertP: "두 단위는 서로 변환할 수 없습니다: ", /* loopcont3 */
        codec: "코덱은 Base64 인코딩, Base64 디코딩, URL 인코딩, URL 디코딩 중 하나여야 합니다.", /* loopcont3 */
        contentRange: "내용은 1~1000자여야 합니다.", /* loopcont3 */
        countRange: "개수는 1~20 사이의 정수여야 합니다.", /* loopcont3 */
        currencyCode: "통화 코드가 유효하지 않습니다.", /* loopcont3 */
        internal: "플러그인 내부에 문제가 생겼습니다. 다시 시도하세요.", /* loopcont3 */
        invalidBase64: "유효한 Base64 입력이 아닙니다.", /* loopcont3 */
        langList: "언어 목록을 불러오지 못했습니다.", /* loopcont3 */
        marketDown: "시세 데이터 소스를 지금 사용할 수 없습니다. 나중에 다시 시도하세요.", /* loopcont3 */
        modeCase: "스타일은 upper, lower, title, camel, snake, kebab 중 하나여야 합니다.", /* loopcont3 */
        modeJson: "작업은 format, minify 또는 validate여야 합니다.", /* loopcont3 */
        noPreview: "해당 페이지에서 미리보기 정보를 찾지 못했습니다.", /* loopcont3 */
        noPrice: "Kraken에 해당 페어의 가격이 없습니다.", /* loopcont3 */
        pairInvalid: "페어 형식이 올바르지 않습니다. BTC/USD 같은 형식을 시도하세요.", /* loopcont3 */
        qrDown: "QR 코드 서비스를 지금 사용할 수 없습니다. 나중에 다시 시도하세요.", /* loopcont3 */
        qrStore: "QR 코드를 저장하지 못했습니다.", /* loopcont3 */
        rateMissing: "두 통화 사이의 환율이 없습니다.", /* loopcont3 */
        shortAlloc: "단축 코드를 할당하지 못했습니다. 다시 시도하세요.", /* loopcont3 */
        shortCreate: "단축 링크를 만들지 못했습니다.", /* loopcont3 */
        shortMissing: "해당 단축 링크를 찾지 못했습니다.", /* loopcont3 */
        sourceLang: "원본 언어 코드가 유효하지 않습니다.", /* loopcont3 */
        targetLang: "대상 언어 코드가 유효하지 않습니다.", /* loopcont3 */
        textRequired: "텍스트를 입력하세요.", /* loopcont3 */
        textString: "텍스트는 문자열이어야 합니다.", /* loopcont3 */
        textTooLong: "텍스트가 너무 깁니다(최대 5000자).", /* loopcont3 */
        translateDown: "번역 서비스를 지금 사용할 수 없습니다. 나중에 다시 시도하세요.", /* loopcont3 */
        unavailable: "이 도구를 지금 사용할 수 없습니다.", /* loopcont3 */
        unitsKnown: "변환 전 단위와 변환 후 단위 모두 알려진 단위여야 합니다.", /* loopcont3 */
        unknownToolP: "알 수 없는 도구: ", /* loopcont3 */
        unknownUnitP: "알 수 없는 단위: ", /* loopcont3 */
        urlEmpty: "웹 주소를 입력하세요.", /* loopcont3 */
        urlInvalid: "웹 주소가 유효하지 않습니다.", /* loopcont3 */
        urlRequired: "웹 주소를 입력하세요.", /* loopcont3 */
        urlScheme: "http(s) 주소만 허용됩니다.", /* loopcont3 */
        valueEmpty: "값을 입력하세요.", /* loopcont3 */
        valueNumber: "값은 숫자여야 합니다.", /* loopcont3 */
        valueParse: "인식할 수 있는 타임스탬프나 날짜가 아닙니다.", /* loopcont3 */
        valueRange: "타임스탬프 범위를 벗어난 값입니다.", /* loopcont3 */
      },
    },
    component: {
      title: '승인 요청',
      intro: 'liubose가 Telegram에서 당신의 승인을 요청하고 있습니다.',
      tool: '동작',
      effect: '영향',
      expires: '이 링크는 {time}에 만료됩니다.',
      approve: '승인',
      reject: '거부',
      doneApproved: '승인했습니다 — 결과를 돌려보냈습니다.',
      doneRejected: '거부했습니다 — 결과를 돌려보냈습니다.',
      already: '이 요청은 이미 다른 곳에서 처리되었습니다.',
      expired: '이 링크는 만료되었습니다. 봇에게 새 링크를 보내 달라고 하세요.',
      invalid: '이 링크는 유효하지 않습니다.',
      failed: '결정을 전달하지 못했습니다. 채팅으로 돌아가 다시 시도하세요.',
      used: '이 링크는 이미 사용되었습니다.',
      buyIntro: "여기서 이 플러그인을 구매하세요. 한 번 결제하면 이 페이지가 바로 사용할 수 있는 곳이 됩니다.", /* loopcont3 */
      marketIntro: '카탈로그를 둘러보고 봇에 설치된 플러그인을 관리하세요 — 설치, 비활성화, 제거가 모두 여기서 이루어집니다.',
      loginToManage: '로그인하면 내 봇과 플러그인을 관리할 수 있습니다.',
      blockOfficial: '여기서는 공식 플러그인만 설치할 수 있습니다.',
      blockTier: '이 플러그인은 별도 프로세스로 실행되어 호스팅 봇에는 설치할 수 없습니다.',
      blockHost: '이 플러그인은 아직 이 호스트와 호환되지 않습니다.',
      loginBtn: "로그인", /* loopcont3 */
      checkStatus: "상태 확인", /* loopcont3 */
      notAvailable: "이 플러그인은 더 이상 구매할 수 없습니다.", /* loopcont3 */
      goneFree: "좋은 소식입니다. 이 플러그인은 이제 무료입니다. 체험 페이지에서 바로 사용할 수 있습니다:", /* loopcont3 */
      useHereNote: "이 플러그인을 소유하고 있습니다. 이 페이지에서 바로 사용할 수 있습니다.", /* loopcont3 */
      botKeyNote: "설치 후 봇 안에서 사용하려면 위 라이선스 키를 플러그인 설정에 붙여넣으세요.", /* loopcont3 */
      giveAiLink: "채팅에서 설치를 마치려면 이 서명된 다운로드 링크를 어시스턴트에게 붙여넣으세요:", /* loopcont3 */
      orderFailed: "주문을 만들지 못했습니다. 다시 시도하세요.", /* loopcont3 */
      txFailed: "거래를 접수하지 못했습니다. 해시를 확인하고 다시 시도하세요.", /* loopcont3 */
      errBadMarketAct187: "플러그인 마켓 작업이 올바르지 않습니다. 설치 상태가 바뀌지 않았으니 확인 후 다시 시도하세요.", /* loop187 */
    },    hosted: {
      title: "호스팅 봇에 설치",
      intro: "이 플러그인을 설치할 봇을 선택하세요. 여기에서 언제든 비활성화하거나 제거할 수 있습니다.",
      notOpen: "이 페이지에서의 원클릭 설치는 아직 열리지 않았습니다. 채팅에서 어시스턴트에게 부탁하면 설치해 드립니다.",
      noBot: "아직 호스팅 봇이 없습니다. 먼저 채팅에서 만든 뒤 돌아와 설치하세요.",
      createBot: "채팅 열기",
      botFallback: "내 봇",
      stateInstalled: "설치됨",
      stateDisabled: "비활성화됨",
      stateNone: "설치되지 않음",
      installBtn: "설치",
      uninstallBtn: "제거",
      disableBtn: "비활성화",
      enableBtn: "활성화",
      transferWarn: "참고: 이 플러그인은 현재 {bot}에 설치되어 있습니다. 여기서 설치하면 이 봇으로 옮겨집니다.",
      mineLink: "내 봇 플러그인",
      mineTitle: "내 봇 플러그인",
      mineNote: "이 페이지에서 설치하거나 관리하는 플러그인 목록입니다. 어시스턴트가 채팅 안에서 설치한 플러그인은 채팅에서 관리되며 여기에 표시되지 않습니다.",
      mineEmpty: "아직 아무것도 없습니다. 플러그인 페이지에서 설치하면 여기에 표시됩니다.",
      missingNote: "프레임워크에 이 설치 기록이 더 이상 없습니다(채팅에서 제거되었을 수 있습니다). 여기서 제거하면 이 항목이 정리됩니다.",
      entitled: "라이선스: 활성",
      notEntitled: "라이선스: 더 이상 활성이 아닙니다 — 봇의 호출이 거부됩니다.",
      errBadBotAct186: "플러그인 작업이 올바르지 않습니다. 설치 상태가 바뀌지 않았으니 확인 후 다시 시도하세요.",
      msg: {
        installed: "설치되었습니다. 이제 봇이 이 플러그인을 사용할 수 있습니다.",
        uninstalled: "제거되었습니다.",
        disabled: "이 봇에서 비활성화되었습니다.",
        enabled: "다시 활성화되었습니다.",
        failed: "처리되지 않았습니다. 잠시 후 다시 시도해 주세요.",
        notEntitled: "이 플러그인은 먼저 활성 라이선스가 필요합니다 — 위에서 구매한 뒤 설치하세요.",
        unavailable: "이 플러그인은 호스팅 봇에 설치할 수 없습니다.",
      },
    },

  },
  es: {
    market: {
      title: 'Mercado de plugins',
      sub: 'Plugins para Bot Work: firmados, con permisos declarados y comprobados contra este host antes de poder instalarse.',
      empty: 'Todavía no hay plugins publicados.',
      by: 'por {publisher}',
      version: 'Versión {v}',
      license: 'Licencia {x}',
      tierL0: 'Se ejecuta en el servidor del propio editor',
      tierL1: 'Se ejecuta como un proceso independiente',
      needsHost: 'Necesita el host de plugins {range}: aún no es compatible con este host',
      compatible: 'Compatible con este host',
      backToMarket: 'Volver al mercado',
      official: 'Oficial',
      free: 'Gratis',
      submitCta: 'Desarrolladores: enviad vuestro propio plugin',
      searchPh: 'Busca plugins por nombre o función',
      searchNoResults: 'Ningún plugin coincide con tu búsqueda.',
      clearSearch: 'Borrar búsqueda',
      hotTitle: 'Populares',
      newTitle: 'Novedades',
      inUseCount: '{n} en uso',
      viewDetails: 'Ver',
      loginToInstall: 'Inicia sesión para instalar',
      createBotFirst: 'Crea un bot para instalar',
      installOn: 'Instalar en {bot}',
      compatReasons: {
        'manifest-version-unsupported': 'Este plugin necesita un formato más nuevo del que admite este host.',
        'host-range-invalid': 'Este plugin declara un rango de versión del host que no se puede leer.',
        'host-version-mismatch': 'Este plugin necesita otra versión del host de plugins.',
        'runtime-tier-unsupported': 'Este plugin se ejecuta de un modo que los bots alojados no admiten.',
        'capability-unsupported': 'Este plugin pide una capacidad que los bots alojados no ofrecen.',
        'manifest-invalid': 'El paquete de este plugin no pasó la validación.',
        'grant-exceeds-declaration': 'Este plugin pide más acceso del que declara.',
        'plugin-not-in-catalog': 'Este plugin ya no está en el catálogo.',
        'no-signed-bundle': 'Este plugin no tiene un paquete firmado para instalar.',
      },
      categories: {
        content: 'Contenido',
        data: 'Datos y cotizaciones',
        tools: 'Herramientas',
      },
    },
    detail: {
      permissions: 'Qué puede hacer este plugin',
      permIntro: 'El editor declara estos permisos por adelantado. Lo que no aparece aquí no se concede.',
      network: 'Red',
      networkEmpty: 'No se conecta a la red.',
      networkNote: 'Solo puede llegar a las direcciones enumeradas aquí; todo lo demás se bloquea.',
      secrets: 'Claves',
      secretsEmpty: 'No usa ninguna clave.',
      secretsNote: 'Las claves las guarda Bot Work: el plugin nunca ve la clave en sí.',
      viaProvider: 'enviada a su propio endpoint',
      viaHost: 'enviada por Bot Work en su nombre',
      tools: 'Herramientas del host que puede pedir a Bot Work que ejecute',
      toolsEmpty: 'No puede pedir a Bot Work que ejecute ninguna herramienta.',
      toolsNote: 'Las herramientas que Bot Work ejecuta por él también pasan por tu aprobación.',
      signer: 'Firmado por',
      source: 'Página del editor',
      hostRange: 'Host de plugins',
      installNote: 'Autoalojado: instala este plugin desde el paquete de su página del editor; la firma se verifica durante la instalación.',
      notFound: 'Este plugin no está publicado.',
      weblinkFetchNote: 'Este plugin obtiene la dirección web que le das: obtenerla es su función, y se declara aquí en lugar de ocultarse en la lista de dominios.',
    },
    buy: {
      backToPlugin: 'Volver al plugin',
      bundleLinkBtn: 'Crear un enlace de descarga firmado',
      bundleLinkHint: 'Este enlace funciona hasta 72 horas y solo mientras tu licencia esté activa. Pégalo en tu Bot Work autohospedado para instalar por enlace.',
      bundleLinkTitle: 'Tu enlace de descarga firmado',
      buyBtn: 'Comprar',
      buyPrice: 'Precio único: {price}. Tuyo para siempre, incluidas las futuras actualizaciones de este plugin.',
      buyTitle: 'Comprar {name}',
      cancelOrder: 'Cancelar este pedido',
      cancelNotDone150: "El pedido no se canceló: no cambió. Puede que ya esté cerrado.",
      orderClosed: 'Este pedido está cerrado (cancelado o caducado) y ya no se puede pagar. Haz un pedido nuevo desde la página del complemento si aún lo quieres.',
      continuePay: 'Continuar al pago',
      getFree: 'Este plugin es gratuito. Su paquete firmado está en:',
      getTitle: 'Obtener este plugin',
      hostedNote: "La instalación con un clic ya está abierta: tras comprar, instala este complemento en tu bot alojado directamente desde esta página, o pídeselo al asistente en el chat. También recibes la licencia y el paquete firmado para tu Bot Work autohospedado.",
      installSteps: 'Para instalar: en tu Bot Work autohospedado, añade el plugin por enlace y pega esta dirección; la firma se verifica durante la instalación. Tras una compra, pega también tu clave de licencia en los ajustes del plugin.',
      licenseLabel: 'Tu clave de licencia (pégala en los ajustes del plugin):',
      loginToBuy: 'Inicia sesión para comprar este plugin.',
      noChain: 'Aún no hay ninguna dirección de pago cripto configurada; puedes pagar con Stars, una tarjeta bancaria o criptoactivos.',
      openBot: 'Abrir el bot para pagar',
      ownedTitle: 'Ya tienes este plugin',
      paidDone: 'Pago confirmado: tu clave de licencia está en la página del plugin.',
      payAddress: 'Dirección',
      payAmount: 'Importe exacto (valor en USD)',
      payChainHint: 'Envía el importe exacto a la dirección siguiente y luego envía el hash de tu transacción. Una persona de nuestro equipo lo confirma.',
      payClaimed: 'Transacción enviada: esperando confirmación.',
      payCrypto: 'Pagar con criptomonedas',
      payCryptoHint: 'Completas el pago en la página de pago con criptomonedas. Cuando el pago llegue, esta página se actualizará automáticamente.',
      payMemo: 'Memo',
      payStars: 'Pagar con Telegram Stars',
      payStarsHint: 'Este pedido cuesta {stars} Stars. Paga dentro del bot de Telegram:',
      payTitle: 'Pago',
      payWaiting: 'Después de pagar, vuelve aquí: esta página se actualiza cuando llega el pago.',
      pendingOrder: 'Tienes un pedido abierto ({no}).',
      txLabel: 'Hash de la transacción',
      txSubmit: 'Enviar transacción',
    },
    submit: {
      aiLabel: 'Primera revisión de IA',
      bundleLabel: 'JSON del paquete del plugin ({manifest, signature})',
      bundleUrlLabel: '…o una dirección https pública del paquete',
      contactLabel: 'Contacto (correo o Telegram)',
      errors: {
        bundle_fetch_failed: 'No se pudo obtener la dirección del paquete.',
        bundle_missing_or_too_large: 'Falta el paquete o supera los 256 KB.',
        bundle_no_manifest: 'El paquete no tiene un objeto manifest.',
        bundle_not_json: 'El paquete no es JSON válido.',
        daily_limit: 'Se alcanzó el límite diario de envíos.',
        pubkey_required: 'Se requiere una clave pública PEM.',
        publisher_and_contact_required: 'El nombre del editor y el contacto son obligatorios.',
        bad_fields168: "Nombre de editor no válido (hasta 120 caracteres), contacto (hasta 200) o dirección del bundle (hasta 500), o se dieron tanto el JSON del bundle como una dirección. No se envió ningún plugin; acórtalos o da solo uno e inténtalo de nuevo.",
        bad_fields169: "JSON del bundle o clave pública no válidos. No se envió ningún plugin; pégalos como texto sin formato e inténtalo de nuevo.",
        publisher_mismatch: 'El nombre del editor debe coincidir con el publisher del manifiesto.',
        too_fast: 'Espera un minuto entre envíos.',
        too_many_pending: 'Ya tienes 5 envíos en revisión.',
        unknown: "Algo salió mal con ese envío. Revisa el paquete del plugin e inténtalo de nuevo.", /* loopcont3 */
      },
      humanNoteLabel: 'Nota del revisor',
      intro: 'Los plugins de terceros se publican gratis en esta primera fase. Cada envío pasa un filtrado automático, una primera revisión de IA y una revisión final humana: la IA nunca puede publicar por sí sola.',
      mineEmpty: 'Aún no has enviado nada.',
      mineLink: 'Mis envíos',
      mineTitle: 'Mis envíos',
      resubmitNotDone150: "La reentrega no fue aceptada: esta entrega no está esperando correcciones o no es tuya.",
      pubkeyLabel: 'Tu clave pública Ed25519 (PEM) usada para firmar el paquete',
      publisherLabel: 'Nombre del editor (debe coincidir con el manifiesto)',
      resubmitBtn: 'Reenviar con correcciones',
      status: {
        changes_requested: 'Cambios solicitados',
        pending_review: 'En revisión',
        published: 'Publicado',
        rejected: 'Rechazado',
        screening_failed: 'Filtrado fallido: corrige los problemas indicados y reenvía',
      },
      statusLabel: 'Estado',
      statusUnknown: "Estado desconocido", /* loopcont3 */
      screenKeys: {
        compat: "Compatibilidad", /* loopcont3 */
        disclosure: "Divulgación", /* loopcont3 */
        endpoint: "Alcanzabilidad del endpoint", /* loopcont3 */
        endpoint_coverage: "Cobertura de endpoints", /* loopcont3 */
        ownership: "Propiedad", /* loopcont3 */
        shape: "Forma del manifiesto", /* loopcont3 */
        signature: "Firma", /* loopcont3 */
      },
      submitBtn: 'Enviar a revisión',
      title: 'Enviar un plugin',
    },
    use: {
      useTitle: "Usar {name}", /* loopcont3 */
      useIntro: "Ejecuta este plugin aquí en tu navegador, sin instalar nada. Tras instalarlo en tu Bot Work autohospedado, las mismas herramientas funcionarán allí también.", /* loopcont3 */
      useNow: "Usar ahora", /* loopcont3 */
      loginToUse: "Inicia sesión para usarlo", /* loopcont3 */
      buyNow: "Comprar {price}", /* loopcont3 */
      copyKey: "Copiar", /* loopcont3 */
      needBuyT: "Este es un plugin de pago", /* loopcont3 */
      needBuy: "Aún no has comprado este plugin. Cómpralo una vez y podrás usarlo aquí y en tu Bot Work autohospedado.", /* loopcont3 */
      runBtn: "Ejecutar", /* loopcont3 */
      resultT: "Resultado", /* loopcont3 */
      rateLimited: "Demasiadas ejecuciones seguidas: espera un minuto e inténtalo de nuevo.", /* loopcont3 */
      fieldRequired: "Completa: {field}", /* loopcont3 */
      fieldInvalid: "Ese valor no es válido para: {field}", /* loopcont3 */
      errTool: "Esa herramienta no está disponible.", /* loopcont3 */
      chatCtaBtn: "Abrir el chat y usar {name}", /* loopcont3 */
      chatCtaNote: "En el chat, el asistente llama a las herramientas de este complemento por ti: solo di lo que necesitas. También puedes instalarlo en tu bot alojado desde la página de mercado de este complemento, o instalar el paquete firmado en tu Bot Work autohospedado.",
      chatCtaTitle: "Usarlo en el chat", /* loopcont3 */
      chatPrefill: "Usar {name}: ", /* loopcont3 */
      manualTitle: "Ejecutarlo manualmente", /* loopcont3 */
      toolGeneric: "Herramienta del plugin", /* loopcont3 */
      errs: {
        algorithm: "El algoritmo debe ser SHA-256, SHA-1 o MD5.", /* loopcont3 */
        amountInvalid: "Ese importe no es válido.", /* loopcont3 */
        cannotConvertP: "Esas dos unidades no se pueden convertir entre sí: ", /* loopcont3 */
        codec: "El códec debe ser uno de: codificar Base64, decodificar Base64, codificar URL, decodificar URL.", /* loopcont3 */
        contentRange: "El contenido debe tener entre 1 y 1000 caracteres.", /* loopcont3 */
        countRange: "La cantidad debe ser un entero entre 1 y 20.", /* loopcont3 */
        currencyCode: "Ese código de moneda no es válido.", /* loopcont3 */
        internal: "Algo salió mal dentro del plugin. Inténtalo de nuevo.", /* loopcont3 */
        invalidBase64: "Eso no es una entrada Base64 válida.", /* loopcont3 */
        langList: "No se pudo cargar la lista de idiomas.", /* loopcont3 */
        marketDown: "La fuente de datos de mercado no está disponible ahora; inténtalo más tarde.", /* loopcont3 */
        modeCase: "El estilo debe ser uno de: upper, lower, title, camel, snake, kebab.", /* loopcont3 */
        modeJson: "La acción debe ser: format, minify o validate.", /* loopcont3 */
        noPreview: "No se encontró información de vista previa en esa página.", /* loopcont3 */
        noPrice: "No hay precio para ese par en Kraken.", /* loopcont3 */
        pairInvalid: "Ese par no parece correcto: prueba algo como BTC/USD.", /* loopcont3 */
        qrDown: "El servicio de códigos QR no está disponible ahora; inténtalo más tarde.", /* loopcont3 */
        qrStore: "No se pudo guardar el código QR.", /* loopcont3 */
        rateMissing: "No hay tipo de cambio para esas monedas.", /* loopcont3 */
        shortAlloc: "No se pudo asignar un código corto; inténtalo de nuevo.", /* loopcont3 */
        shortCreate: "No se pudo crear el enlace corto.", /* loopcont3 */
        shortMissing: "No se encontró ese enlace corto.", /* loopcont3 */
        sourceLang: "Ese código de idioma de origen no es válido.", /* loopcont3 */
        targetLang: "Ese código de idioma de destino no es válido.", /* loopcont3 */
        textRequired: "Escribe el texto.", /* loopcont3 */
        textString: "El texto debe ser una cadena.", /* loopcont3 */
        textTooLong: "El texto es demasiado largo (máximo 5000 caracteres).", /* loopcont3 */
        translateDown: "Los servicios de traducción no están disponibles ahora; inténtalo más tarde.", /* loopcont3 */
        unavailable: "Esta herramienta no está disponible ahora.", /* loopcont3 */
        unitsKnown: "Tanto la unidad de origen como la de destino deben ser unidades conocidas.", /* loopcont3 */
        unknownToolP: "Herramienta desconocida: ", /* loopcont3 */
        unknownUnitP: "Unidad desconocida: ", /* loopcont3 */
        urlEmpty: "Escribe una dirección web.", /* loopcont3 */
        urlInvalid: "Esa dirección web no es válida.", /* loopcont3 */
        urlRequired: "Escribe una dirección web.", /* loopcont3 */
        urlScheme: "Solo se permiten direcciones http(s).", /* loopcont3 */
        valueEmpty: "Escribe un valor.", /* loopcont3 */
        valueNumber: "El valor debe ser un número.", /* loopcont3 */
        valueParse: "Ese valor no es una marca de tiempo ni una fecha reconocible.", /* loopcont3 */
        valueRange: "Ese valor está fuera de rango para una marca de tiempo.", /* loopcont3 */
      },
    },
    component: {
      title: 'Aprobación solicitada',
      intro: 'liubose te pide tu aprobación en Telegram.',
      tool: 'Acción',
      effect: 'Efecto',
      expires: 'Este enlace caduca a las {time}.',
      approve: 'Aprobar',
      reject: 'Rechazar',
      doneApproved: 'Aprobado: el resultado se ha enviado de vuelta.',
      doneRejected: 'Rechazado: el resultado se ha enviado de vuelta.',
      already: 'Esta solicitud ya se gestionó en otro lugar.',
      expired: 'Este enlace ha caducado. Pide al bot que envíe uno nuevo.',
      invalid: 'Este enlace no es válido.',
      failed: 'No se pudo entregar la decisión. Vuelve al chat e inténtalo de nuevo.',
      used: 'Este enlace ya se utilizó.',
      buyIntro: "Compra este plugin aquí: paga una vez y esta página se convierte en el lugar donde puedes usarlo de inmediato.", /* loopcont3 */
      marketIntro: 'Explora el catálogo y gestiona lo que está instalado en tu bot: instalar, desactivar y desinstalar se hace aquí.',
      loginToManage: 'Inicia sesión para ver tus bots y gestionar sus plugins.',
      blockOfficial: 'Aquí solo se pueden instalar plugins oficiales.',
      blockTier: 'Este plugin se ejecuta como su propio proceso y no se puede instalar en un bot alojado.',
      blockHost: 'Este plugin aún no es compatible con este host.',
      loginBtn: "Iniciar sesión", /* loopcont3 */
      checkStatus: "Comprobar estado", /* loopcont3 */
      notAvailable: "Este plugin ya no está disponible para compra.", /* loopcont3 */
      goneFree: "Buenas noticias: este plugin ahora es gratis. Puedes usarlo en su página de prueba:", /* loopcont3 */
      useHereNote: "Ya tienes este plugin: puedes usarlo aquí mismo en esta página.", /* loopcont3 */
      botKeyNote: "Para usarlo dentro de tu bot tras instalarlo, pega la clave de licencia de arriba en los ajustes del plugin.", /* loopcont3 */
      giveAiLink: "Para terminar de instalarlo en el chat, pega este enlace de descarga firmado al asistente:", /* loopcont3 */
      orderFailed: "No se pudo crear el pedido. Inténtalo de nuevo.", /* loopcont3 */
      txFailed: "No se pudo aceptar esa transacción. Revisa el hash e inténtalo de nuevo.", /* loopcont3 */
      errBadMarketAct187: "Acción del mercado de complementos no válida. No se cambió ningún estado de instalación; revísala e inténtalo de nuevo.", /* loop187 */
    },    hosted: {
      title: "Instalar en tu bot alojado",
      intro: "Elige un bot para instalar este complemento. Puedes desactivarlo o desinstalarlo aquí en cualquier momento.",
      notOpen: "La instalación con un clic desde esta página aún no está abierta. En el chat, el asistente puede instalarlo por ti: solo pídelo.",
      noBot: "Aún no tienes un bot alojado. Crea uno primero en el chat y vuelve para instalar.",
      createBot: "Abrir el chat",
      botFallback: "Mi bot",
      stateInstalled: "Instalado",
      stateDisabled: "Desactivado",
      stateNone: "No instalado",
      installBtn: "Instalar",
      uninstallBtn: "Desinstalar",
      disableBtn: "Desactivar",
      enableBtn: "Activar",
      transferWarn: "Nota: este complemento está ahora en {bot}. Instalarlo aquí lo mueve a este bot.",
      mineLink: "Complementos de mis bots",
      mineTitle: "Complementos de mis bots",
      mineNote: "Estos son los complementos que instalaste o gestionas desde esta página. Los que el asistente instaló dentro del chat se gestionan en el chat y no aparecen aquí.",
      mineEmpty: "Aún no hay nada aquí. Instala un complemento desde su página del mercado y aparecerá aquí.",
      missingNote: "El marco ya no tiene esta instalación (puede haberse eliminado en el chat). Desinstala aquí para borrar esta entrada.",
      entitled: "Licencia: activa",
      notEntitled: "Licencia: ya no está activa; las llamadas del bot serán rechazadas.",
      errBadBotAct186: "Acción de complemento no válida. No se cambió ningún estado de instalación; revísala e inténtalo de nuevo.",
      msg: {
        installed: "Instalado. El bot ya puede usar este complemento.",
        uninstalled: "Desinstalado.",
        disabled: "Desactivado para este bot.",
        enabled: "Activado de nuevo.",
        failed: "No se pudo completar. Inténtalo de nuevo en un momento.",
        notEntitled: "Este complemento necesita primero una licencia activa: cómpralo arriba y luego instálalo.",
        unavailable: "Este complemento no se puede instalar en un bot alojado.",
      },
    },

  },
  fr: {
    market: {
      title: 'Marché des plugins',
      sub: 'Plugins pour Bot Work — signés, permissions déclarées, et vérifiés contre cet hôte avant de pouvoir être installés.',
      empty: "Aucun plugin n'est encore publié.",
      by: 'par {publisher}',
      version: 'Version {v}',
      license: 'Licence {x}',
      tierL0: "Tourne sur le serveur de l'éditeur",
      tierL1: 'Tourne comme un processus séparé',
      needsHost: "Nécessite l'hôte de plugins {range} — pas encore compatible avec cet hôte",
      compatible: 'Compatible avec cet hôte',
      backToMarket: 'Retour au marché',
      official: 'Officiel',
      free: 'Gratuit',
      submitCta: 'Développeurs : soumettez votre propre plugin',
      searchPh: 'Rechercher un plugin par nom ou fonction',
      searchNoResults: 'Aucun plugin ne correspond à votre recherche.',
      clearSearch: 'Effacer la recherche',
      hotTitle: 'Populaires',
      newTitle: 'Nouveautés',
      inUseCount: '{n} en usage',
      viewDetails: 'Voir',
      loginToInstall: 'Connectez-vous pour installer',
      createBotFirst: 'Créez un bot pour installer',
      installOn: 'Installer sur {bot}',
      compatReasons: {
        'manifest-version-unsupported': 'Ce plugin exige un format plus récent que celui pris en charge par cet hôte.',
        'host-range-invalid': 'Ce plugin déclare une plage de version d’hôte illisible.',
        'host-version-mismatch': 'Ce plugin exige une autre version de l’hôte de plugins.',
        'runtime-tier-unsupported': 'Ce plugin fonctionne d’une manière non prise en charge par les bots hébergés.',
        'capability-unsupported': 'Ce plugin demande une capacité que les bots hébergés n’offrent pas.',
        'manifest-invalid': 'Le paquet de ce plugin n’a pas passé la validation.',
        'grant-exceeds-declaration': 'Ce plugin demande plus d’accès qu’il n’en déclare.',
        'plugin-not-in-catalog': 'Ce plugin n’est plus au catalogue.',
        'no-signed-bundle': 'Ce plugin n’a pas de paquet signé à installer.',
      },
      categories: {
        content: 'Contenu',
        data: 'Données et cours',
        tools: 'Outils',
      },
    },
    detail: {
      permissions: 'Ce que ce plugin peut faire',
      permIntro: "L'éditeur déclare ces permissions à l'avance. Tout ce qui n'est pas listé ici n'est pas accordé.",
      network: 'Réseau',
      networkEmpty: 'Il ne se connecte pas au réseau.',
      networkNote: 'Il ne peut joindre que les adresses listées ici ; tout le reste est bloqué.',
      secrets: 'Clés',
      secretsEmpty: "Il n'utilise aucune clé.",
      secretsNote: 'Les clés restent chez Bot Work — le plugin ne voit jamais la clé elle-même.',
      viaProvider: 'envoyée à son propre endpoint',
      viaHost: 'envoyée par Bot Work en son nom',
      tools: "Outils de l'hôte qu'il peut demander à Bot Work d'exécuter",
      toolsEmpty: "Il ne peut demander à Bot Work d'exécuter aucun outil.",
      toolsNote: 'Les outils que Bot Work exécute pour lui passent aussi par votre approbation.',
      signer: 'Signé par',
      source: "Page de l'éditeur",
      hostRange: 'Hôte de plugins',
      installNote: "Auto-hébergé : installez ce plugin depuis le paquet sur la page de l'éditeur ; la signature est vérifiée pendant l'installation.",
      notFound: "Ce plugin n'est pas publié.",
      weblinkFetchNote: 'Ce plugin récupère l\'adresse web que vous lui donnez — la récupérer est sa fonction, et c\'est déclaré ici plutôt que caché dans la liste des domaines.',
    },
    buy: {
      backToPlugin: 'Retour au plugin',
      bundleLinkBtn: 'Créer un lien de téléchargement signé',
      bundleLinkHint: 'Ce lien fonctionne jusqu\'à 72 heures et seulement tant que votre licence est active. Collez-le dans votre Bot Work auto-hébergé pour installer par lien.',
      bundleLinkTitle: 'Votre lien de téléchargement signé',
      buyBtn: 'Acheter',
      buyPrice: 'Prix unique : {price}. À vous pour de bon, mises à jour futures de ce plugin incluses.',
      buyTitle: 'Acheter {name}',
      cancelOrder: 'Annuler cette commande',
      cancelNotDone150: "La commande n'a pas été annulée : elle est inchangée. Elle est peut-être déjà fermée.",
      orderClosed: 'Cette commande est fermée (annulée ou expirée) et ne peut plus être payée. Passez une nouvelle commande depuis la page du plugin si vous le souhaitez toujours.',
      continuePay: 'Continuer vers le paiement',
      getFree: 'Ce plugin est gratuit. Son paquet signé se trouve à :',
      getTitle: 'Obtenir ce plugin',
      hostedNote: "L'installation en un clic est ouverte : après l'achat, installez ce plugin sur votre bot hébergé directement depuis cette page — ou demandez à l'assistant dans le chat. Vous recevez aussi la licence et le paquet signé pour votre Bot Work auto-hébergé.",
      installSteps: 'Pour installer : dans votre Bot Work auto-hébergé, ajoutez le plugin par lien et collez cette adresse ; la signature est vérifiée pendant l\'installation. Après un achat, collez aussi votre clé de licence dans les réglages du plugin.',
      licenseLabel: 'Votre clé de licence (à coller dans les réglages du plugin) :',
      loginToBuy: 'Connectez-vous pour acheter ce plugin.',
      noChain: 'Aucune adresse de paiement crypto n\'est encore configurée ; vous pouvez payer avec Stars, une carte bancaire ou des crypto-actifs.',
      openBot: 'Ouvrir le bot pour payer',
      ownedTitle: 'Vous possédez ce plugin',
      paidDone: 'Paiement confirmé — votre clé de licence est sur la page du plugin.',
      payAddress: 'Adresse',
      payAmount: 'Montant exact (valeur en USD)',
      payChainHint: 'Envoyez le montant exact à l\'adresse ci-dessous, puis soumettez le hachage de votre transaction. Une personne de notre équipe le confirme.',
      payClaimed: 'Transaction soumise — en attente de confirmation.',
      payCrypto: 'Payer en cryptomonnaie',
      payCryptoHint: 'Vous finalisez le paiement sur la page de paiement en cryptomonnaie. Dès sa réception, cette page se mettra à jour automatiquement.',
      payMemo: 'Mémo',
      payStars: 'Payer avec Telegram Stars',
      payStarsHint: 'Cette commande coûte {stars} Stars. Payez dans le bot Telegram :',
      payTitle: 'Paiement',
      payWaiting: 'Après le paiement, revenez ici — cette page se met à jour dès que le paiement arrive.',
      pendingOrder: 'Vous avez une commande ouverte ({no}).',
      txLabel: 'Hachage de la transaction',
      txSubmit: 'Soumettre la transaction',
    },
    submit: {
      aiLabel: 'Première relecture IA',
      bundleLabel: 'JSON du paquet du plugin ({manifest, signature})',
      bundleUrlLabel: '…ou une adresse https publique du paquet',
      contactLabel: 'Contact (e-mail ou Telegram)',
      errors: {
        bundle_fetch_failed: 'L\'adresse du paquet n\'a pas pu être récupérée.',
        bundle_missing_or_too_large: 'Le paquet est absent ou dépasse 256 Ko.',
        bundle_no_manifest: 'Le paquet n\'a pas d\'objet manifest.',
        bundle_not_json: 'Le paquet n\'est pas un JSON valide.',
        daily_limit: 'Limite quotidienne de soumissions atteinte.',
        pubkey_required: 'Une clé publique PEM est requise.',
        publisher_and_contact_required: 'Le nom de l\'éditeur et le contact sont requis.',
        bad_fields168: "Nom d'éditeur invalide (120 caractères maximum), contact (200 maximum) ou adresse du bundle (500 maximum), ou JSON du bundle et adresse du bundle tous deux fournis. Aucun plugin n'a été envoyé ; raccourcissez-les ou n'en donnez qu'un, puis réessayez.",
        bad_fields169: "JSON du bundle ou clé publique invalide. Aucun plugin n'a été envoyé ; collez-les en texte brut, puis réessayez.",
        publisher_mismatch: 'Le nom de l\'éditeur doit correspondre au publisher du manifeste.',
        too_fast: 'Attendez une minute entre deux soumissions.',
        too_many_pending: 'Vous avez déjà 5 soumissions en relecture.',
        unknown: "L'envoi a échoué. Vérifiez le bundle du plugin et réessayez.", /* loopcont3 */
      },
      humanNoteLabel: 'Note du relecteur',
      intro: 'Les plugins tiers sont listés gratuitement dans cette première phase. Chaque soumission passe un filtrage automatique, une première relecture IA et une relecture finale humaine — l\'IA ne peut jamais publier seule.',
      mineEmpty: 'Vous n\'avez encore rien soumis.',
      mineLink: 'Mes soumissions',
      mineTitle: 'Mes soumissions',
      resubmitNotDone150: "La resoumission n'a pas été acceptée : cette soumission n'attend pas de corrections, ou elle ne vous appartient pas.",
      pubkeyLabel: 'Votre clé publique Ed25519 (PEM) utilisée pour signer le paquet',
      publisherLabel: 'Nom de l\'éditeur (doit correspondre au manifeste)',
      resubmitBtn: 'Renvoyer avec corrections',
      status: {
        changes_requested: 'Corrections demandées',
        pending_review: 'En relecture',
        published: 'Publié',
        rejected: 'Rejeté',
        screening_failed: 'Filtrage échoué — corrigez les problèmes listés et renvoyez',
      },
      statusLabel: 'Statut',
      statusUnknown: "État inconnu", /* loopcont3 */
      screenKeys: {
        compat: "Compatibilité", /* loopcont3 */
        disclosure: "Divulgation", /* loopcont3 */
        endpoint: "Accessibilité de l'endpoint", /* loopcont3 */
        endpoint_coverage: "Couverture des endpoints", /* loopcont3 */
        ownership: "Propriété", /* loopcont3 */
        shape: "Forme du manifeste", /* loopcont3 */
        signature: "Signature", /* loopcont3 */
      },
      submitBtn: 'Soumettre à la relecture',
      title: 'Soumettre un plugin',
    },
    use: {
      useTitle: "Utiliser {name}", /* loopcont3 */
      useIntro: "Exécutez ce plugin ici dans votre navigateur, sans installation. Après l'avoir installé dans votre Bot Work auto-hébergé, les mêmes outils y fonctionneront aussi.", /* loopcont3 */
      useNow: "Utiliser maintenant", /* loopcont3 */
      loginToUse: "Connectez-vous pour l'utiliser", /* loopcont3 */
      buyNow: "Acheter {price}", /* loopcont3 */
      copyKey: "Copier", /* loopcont3 */
      needBuyT: "Ceci est un plugin payant", /* loopcont3 */
      needBuy: "Vous n'avez pas encore acheté ce plugin. Achetez-le une fois et vous pourrez l'utiliser ici et dans votre Bot Work auto-hébergé.", /* loopcont3 */
      runBtn: "Exécuter", /* loopcont3 */
      resultT: "Résultat", /* loopcont3 */
      rateLimited: "Trop d'exécutions à la suite — attendez une minute et réessayez.", /* loopcont3 */
      fieldRequired: "Veuillez remplir : {field}", /* loopcont3 */
      fieldInvalid: "Cette valeur n'est pas valide pour : {field}", /* loopcont3 */
      errTool: "Cet outil n'est pas disponible.", /* loopcont3 */
      chatCtaBtn: "Ouvrir la discussion et utiliser {name}", /* loopcont3 */
      chatCtaNote: "Dans le chat, l'assistant appelle les outils de ce plugin pour vous — dites simplement ce qu'il vous faut. Vous pouvez aussi l'installer sur votre bot hébergé depuis la page marché de ce plugin, ou installer le paquet signé dans votre Bot Work auto-hébergé.",
      chatCtaTitle: "L'utiliser dans la discussion", /* loopcont3 */
      chatPrefill: "Utiliser {name} : ", /* loopcont3 */
      manualTitle: "L'exécuter manuellement", /* loopcont3 */
      toolGeneric: "Outil du plugin", /* loopcont3 */
      errs: {
        algorithm: "L'algorithme doit être SHA-256, SHA-1 ou MD5.", /* loopcont3 */
        amountInvalid: "Ce montant n'est pas valide.", /* loopcont3 */
        cannotConvertP: "Ces deux unités ne peuvent pas être converties l'une en l'autre : ", /* loopcont3 */
        codec: "Le codec doit être l'un de : encodage Base64, décodage Base64, encodage URL, décodage URL.", /* loopcont3 */
        contentRange: "Le contenu doit comporter entre 1 et 1000 caractères.", /* loopcont3 */
        countRange: "Le nombre doit être un entier entre 1 et 20.", /* loopcont3 */
        currencyCode: "Ce code de devise n'est pas valide.", /* loopcont3 */
        internal: "Une erreur s'est produite dans le plugin. Réessayez.", /* loopcont3 */
        invalidBase64: "Ce n'est pas une entrée Base64 valide.", /* loopcont3 */
        langList: "La liste des langues n'a pas pu être chargée.", /* loopcont3 */
        marketDown: "La source de données de marché est indisponible pour le moment — réessayez plus tard.", /* loopcont3 */
        modeCase: "Le style doit être l'un de : upper, lower, title, camel, snake, kebab.", /* loopcont3 */
        modeJson: "L'action doit être : format, minify ou validate.", /* loopcont3 */
        noPreview: "Aucune information d'aperçu n'a été trouvée sur cette page.", /* loopcont3 */
        noPrice: "Aucun prix n'est disponible pour cette paire sur Kraken.", /* loopcont3 */
        pairInvalid: "Cette paire ne semble pas correcte — essayez quelque chose comme BTC/USD.", /* loopcont3 */
        qrDown: "Le service de QR code est indisponible pour le moment — réessayez plus tard.", /* loopcont3 */
        qrStore: "Le QR code n'a pas pu être enregistré.", /* loopcont3 */
        rateMissing: "Aucun taux n'est disponible pour ces devises.", /* loopcont3 */
        shortAlloc: "Aucun code court n'a pu être attribué — réessayez.", /* loopcont3 */
        shortCreate: "Le lien court n'a pas pu être créé.", /* loopcont3 */
        shortMissing: "Ce lien court est introuvable.", /* loopcont3 */
        sourceLang: "Ce code de langue source n'est pas valide.", /* loopcont3 */
        targetLang: "Ce code de langue cible n'est pas valide.", /* loopcont3 */
        textRequired: "Veuillez saisir le texte.", /* loopcont3 */
        textString: "Le texte doit être une chaîne.", /* loopcont3 */
        textTooLong: "Le texte est trop long (5000 caractères maximum).", /* loopcont3 */
        translateDown: "Les services de traduction sont indisponibles pour le moment — réessayez plus tard.", /* loopcont3 */
        unavailable: "Cet outil est indisponible pour le moment.", /* loopcont3 */
        unitsKnown: "L'unité de départ et l'unité d'arrivée doivent toutes deux être des unités connues.", /* loopcont3 */
        unknownToolP: "Outil inconnu : ", /* loopcont3 */
        unknownUnitP: "Unité inconnue : ", /* loopcont3 */
        urlEmpty: "Veuillez saisir une adresse web.", /* loopcont3 */
        urlInvalid: "Cette adresse web n'est pas valide.", /* loopcont3 */
        urlRequired: "Veuillez saisir une adresse web.", /* loopcont3 */
        urlScheme: "Seules les adresses http(s) sont autorisées.", /* loopcont3 */
        valueEmpty: "Veuillez saisir une valeur.", /* loopcont3 */
        valueNumber: "La valeur doit être un nombre.", /* loopcont3 */
        valueParse: "Cette valeur n'est ni un horodatage ni une date reconnaissable.", /* loopcont3 */
        valueRange: "Cette valeur est hors plage pour un horodatage.", /* loopcont3 */
      },
    },
    component: {
      title: 'Approbation demandée',
      intro: 'liubose vous demande votre approbation dans Telegram.',
      tool: 'Action',
      effect: 'Effet',
      expires: 'Ce lien expire à {time}.',
      approve: 'Approuver',
      reject: 'Refuser',
      doneApproved: 'Approuvé — le résultat a été renvoyé.',
      doneRejected: 'Refusé — le résultat a été renvoyé.',
      already: 'Cette demande a déjà été traitée ailleurs.',
      expired: 'Ce lien a expiré. Demandez au bot de vous en envoyer un nouveau.',
      invalid: "Ce lien n'est pas valide.",
      failed: "La décision n'a pas pu être transmise. Retournez dans la conversation et réessayez.",
      used: 'Ce lien a déjà été utilisé.',
      buyIntro: "Achetez ce plugin ici — payez une fois et cette page devient l'endroit où vous pouvez l'utiliser immédiatement.", /* loopcont3 */
      marketIntro: 'Parcourez le catalogue et gérez ce qui est installé sur votre bot — installation, désactivation et désinstallation se font ici.',
      loginToManage: 'Connectez-vous pour voir vos bots et gérer leurs plugins.',
      blockOfficial: 'Seuls les plugins officiels peuvent être installés ici.',
      blockTier: 'Ce plugin s\'exécute comme son propre processus et ne peut pas être installé sur un bot hébergé.',
      blockHost: 'Ce plugin n\'est pas encore compatible avec cet hôte.',
      loginBtn: "Se connecter", /* loopcont3 */
      checkStatus: "Vérifier l'état", /* loopcont3 */
      notAvailable: "Ce plugin n'est plus disponible à l'achat.", /* loopcont3 */
      goneFree: "Bonne nouvelle — ce plugin est maintenant gratuit. Vous pouvez l'utiliser sur sa page d'essai :", /* loopcont3 */
      useHereNote: "Vous possédez ce plugin — vous pouvez l'utiliser ici même sur cette page.", /* loopcont3 */
      botKeyNote: "Pour l'utiliser dans votre bot après l'installation, collez la clé de licence ci-dessus dans les paramètres du plugin.", /* loopcont3 */
      giveAiLink: "Pour terminer l'installation dans la discussion, collez ce lien de téléchargement signé à l'assistant :", /* loopcont3 */
      orderFailed: "La commande n'a pas pu être créée. Réessayez.", /* loopcont3 */
      txFailed: "Cette transaction n'a pas pu être acceptée. Vérifiez le hachage et réessayez.", /* loopcont3 */
      errBadMarketAct187: "Action du marché de plugins invalide. Aucun état d'installation n'a été modifié ; vérifiez et réessayez.", /* loop187 */
    },    hosted: {
      title: "Installer sur votre bot hébergé",
      intro: "Choisissez un bot pour installer ce plugin. Vous pouvez le désactiver ou le désinstaller ici à tout moment.",
      notOpen: "L'installation en un clic depuis cette page n'est pas encore ouverte. Dans le chat, l'assistant peut l'installer pour vous — demandez simplement.",
      noBot: "Vous n'avez pas encore de bot hébergé. Créez-en un d'abord dans le chat, puis revenez installer.",
      createBot: "Ouvrir le chat",
      botFallback: "Mon bot",
      stateInstalled: "Installé",
      stateDisabled: "Désactivé",
      stateNone: "Non installé",
      installBtn: "Installer",
      uninstallBtn: "Désinstaller",
      disableBtn: "Désactiver",
      enableBtn: "Activer",
      transferWarn: "Attention : ce plugin est actuellement sur {bot}. L’installer ici le déplace vers ce bot.",
      mineLink: "Plugins de mes bots",
      mineTitle: "Plugins de mes bots",
      mineNote: "Voici les plugins que vous avez installés ou que vous gérez depuis cette page. Ceux que l'assistant a installés dans le chat se gèrent dans le chat et n'apparaissent pas ici.",
      mineEmpty: "Rien ici pour l'instant. Installez un plugin depuis sa page du marché et il apparaîtra ici.",
      missingNote: "Le framework n'a plus cette installation (elle a peut-être été retirée dans le chat). Désinstallez ici pour effacer cette entrée.",
      entitled: "Licence : active",
      notEntitled: "Licence : plus active — les appels du bot seront refusés.",
      errBadBotAct186: "Action de plugin invalide. Aucun état d'installation n'a été modifié ; vérifiez et réessayez.",
      msg: {
        installed: "Installé. Le bot peut maintenant utiliser ce plugin.",
        uninstalled: "Désinstallé.",
        disabled: "Désactivé pour ce bot.",
        enabled: "Réactivé.",
        failed: "Cela n'a pas abouti. Réessayez dans un instant.",
        notEntitled: "Ce plugin nécessite d'abord une licence active — achetez-le ci-dessus, puis installez-le.",
        unavailable: "Ce plugin ne peut pas être installé sur un bot hébergé.",
      },
    },

  },
  de: {
    market: {
      title: 'Plugin-Marktplatz',
      sub: 'Plugins für Bot Work — signiert, mit deklarierten Berechtigungen und vor der Installation gegen diesen Host geprüft.',
      empty: 'Noch sind keine Plugins gelistet.',
      by: 'von {publisher}',
      version: 'Version {v}',
      license: 'Lizenz {x}',
      tierL0: 'Läuft auf dem eigenen Server des Anbieters',
      tierL1: 'Läuft als eigener separater Prozess',
      needsHost: 'Benötigt Plugin-Host {range} — mit diesem Host noch nicht kompatibel',
      compatible: 'Mit diesem Host kompatibel',
      backToMarket: 'Zurück zum Marktplatz',
      official: 'Offiziell',
      free: 'Kostenlos',
      submitCta: 'Entwickler: eigenes Plugin einreichen',
      searchPh: 'Plugins nach Name oder Zweck suchen',
      searchNoResults: 'Keine Plugins entsprechen Ihrer Suche.',
      clearSearch: 'Suche löschen',
      hotTitle: 'Beliebt',
      newTitle: 'Neu gelistet',
      inUseCount: '{n} in Nutzung',
      viewDetails: 'Ansehen',
      loginToInstall: 'Zum Installieren anmelden',
      createBotFirst: 'Erst einen Bot erstellen',
      installOn: 'Auf {bot} installieren',
      compatReasons: {
        'manifest-version-unsupported': 'Dieses Plugin braucht ein neueres Plugin-Format, als dieser Host unterstützt.',
        'host-range-invalid': 'Dieses Plugin deklariert einen Host-Versionsbereich, der nicht lesbar ist.',
        'host-version-mismatch': 'Dieses Plugin braucht eine andere Plugin-Host-Version.',
        'runtime-tier-unsupported': 'Dieses Plugin läuft in einem Modus, den gehostete Bots nicht unterstützen.',
        'capability-unsupported': 'Dieses Plugin verlangt eine Fähigkeit, die gehostete Bots nicht bieten.',
        'manifest-invalid': 'Das Paket dieses Plugins hat die Prüfung nicht bestanden.',
        'grant-exceeds-declaration': 'Dieses Plugin verlangt mehr Zugriff, als es deklariert.',
        'plugin-not-in-catalog': 'Dieses Plugin ist nicht mehr im Katalog.',
        'no-signed-bundle': 'Dieses Plugin hat kein signiertes Paket zur Installation.',
      },
      categories: {
        content: 'Inhalte',
        data: 'Daten & Kurse',
        tools: 'Werkzeuge',
      },
    },
    detail: {
      permissions: 'Was dieses Plugin darf',
      permIntro: 'Der Anbieter deklariert diese Berechtigungen im Voraus. Was hier nicht steht, wird nicht gewährt.',
      network: 'Netzwerk',
      networkEmpty: 'Es verbindet sich nicht mit dem Netzwerk.',
      networkNote: 'Es darf nur die hier gelisteten Adressen erreichen; alles andere wird blockiert.',
      secrets: 'Schlüssel',
      secretsEmpty: 'Es verwendet keine Schlüssel.',
      secretsNote: 'Schlüssel bleiben bei Bot Work — das Plugin sieht den Schlüssel selbst nie.',
      viaProvider: 'an seinen eigenen Endpunkt gesendet',
      viaHost: 'von Bot Work in seinem Namen gesendet',
      tools: 'Host-Werkzeuge, deren Ausführung es von Bot Work erbitten kann',
      toolsEmpty: 'Es kann Bot Work um keine Werkzeugausführung bitten.',
      toolsNote: 'Werkzeuge, die Bot Work für es ausführt, laufen trotzdem über Ihre Genehmigung.',
      signer: 'Signiert von',
      source: 'Seite des Anbieters',
      hostRange: 'Plugin-Host',
      installNote: 'Selbst gehostet: Installieren Sie dieses Plugin aus dem Paket auf der Anbieterseite; die Signatur wird bei der Installation geprüft.',
      notFound: 'Dieses Plugin ist nicht gelistet.',
      weblinkFetchNote: 'Dieses Plugin ruft die Webadresse ab, die Sie ihm geben — das Abrufen ist seine Funktion und wird hier offengelegt statt in der Domainliste versteckt.',
    },
    buy: {
      backToPlugin: 'Zurück zum Plugin',
      bundleLinkBtn: 'Signierten Download-Link erstellen',
      bundleLinkHint: 'Dieser Link funktioniert bis zu 72 Stunden und nur, solange Ihre Lizenz aktiv ist. Fügen Sie ihn in Ihr selbst gehostetes Bot Work ein, um per Link zu installieren.',
      bundleLinkTitle: 'Ihr signierter Download-Link',
      buyBtn: 'Kaufen',
      buyPrice: 'Einmaliger Preis: {price}. Für immer Ihrer, inklusive künftiger Updates dieses Plugins.',
      buyTitle: '{name} kaufen',
      cancelOrder: 'Diese Bestellung abbrechen',
      cancelNotDone150: "Die Bestellung wurde nicht storniert – sie ist unverändert. Sie ist möglicherweise bereits geschlossen.",
      orderClosed: 'Diese Bestellung ist geschlossen (storniert oder abgelaufen) und kann nicht mehr bezahlt werden. Bestellen Sie bei Bedarf auf der Plugin-Seite neu.',
      continuePay: 'Weiter zur Zahlung',
      getFree: 'Dieses Plugin ist kostenlos. Sein signiertes Paket liegt unter:',
      getTitle: 'Dieses Plugin holen',
      hostedNote: "Die Ein-Klick-Installation ist geöffnet: Nach dem Kauf installierst du dieses Plugin direkt von dieser Seite auf deinem gehosteten Bot — oder du bittest den Assistenten im Chat. Lizenz und signiertes Paket für dein selbst gehostetes Bot Work sind wie immer dabei.",
      installSteps: 'Installation: Fügen Sie das Plugin in Ihrem selbst gehosteten Bot Work per Link hinzu und fügen Sie diese Adresse ein; die Signatur wird bei der Installation geprüft. Nach einem Kauf fügen Sie zusätzlich Ihren Lizenzschlüssel in die Plugin-Einstellungen ein.',
      licenseLabel: 'Ihr Lizenzschlüssel (in die Plugin-Einstellungen einfügen):',
      loginToBuy: 'Melden Sie sich an, um dieses Plugin zu kaufen.',
      noChain: 'Derzeit ist keine Krypto-Zahlungsadresse konfiguriert; Sie können mit Stars, einer Bankkarte oder Krypto-Assets bezahlen.',
      openBot: 'Bot zum Bezahlen öffnen',
      ownedTitle: 'Sie besitzen dieses Plugin',
      paidDone: 'Zahlung bestätigt — Ihr Lizenzschlüssel steht auf der Plugin-Seite.',
      payAddress: 'Adresse',
      payAmount: 'Genauer Betrag (USD-Wert)',
      payChainHint: 'Senden Sie den genauen Betrag an die Adresse unten und übermitteln Sie dann Ihren Transaktions-Hash. Eine Person aus unserem Team bestätigt ihn.',
      payClaimed: 'Transaktion übermittelt — wartet auf Bestätigung.',
      payCrypto: 'Mit Kryptowährung zahlen',
      payCryptoHint: 'Du schließt die Zahlung auf der Krypto-Zahlungsseite ab. Sobald die Zahlung eingeht, aktualisiert sich diese Seite automatisch.',
      payMemo: 'Memo',
      payStars: 'Mit Telegram Stars zahlen',
      payStarsHint: 'Diese Bestellung kostet {stars} Stars. Zahlen Sie im Telegram-Bot:',
      payTitle: 'Zahlung',
      payWaiting: 'Kommen Sie nach der Zahlung hierher zurück — diese Seite aktualisiert sich, sobald die Zahlung eingeht.',
      pendingOrder: 'Sie haben eine offene Bestellung ({no}).',
      txLabel: 'Transaktions-Hash',
      txSubmit: 'Transaktion übermitteln',
    },
    submit: {
      aiLabel: 'KI-Erstprüfung',
      bundleLabel: 'Plugin-Bundle-JSON ({manifest, signature})',
      bundleUrlLabel: '…oder eine öffentliche https-Adresse des Bundles',
      contactLabel: 'Kontakt (E-Mail oder Telegram)',
      errors: {
        bundle_fetch_failed: 'Die Bundle-Adresse konnte nicht abgerufen werden.',
        bundle_missing_or_too_large: 'Das Bundle fehlt oder ist größer als 256 KB.',
        bundle_no_manifest: 'Das Bundle hat kein manifest-Objekt.',
        bundle_not_json: 'Das Bundle ist kein gültiges JSON.',
        daily_limit: 'Tägliches Einreichungslimit erreicht.',
        pubkey_required: 'Ein PEM-öffentlicher Schlüssel ist erforderlich.',
        publisher_and_contact_required: 'Herausgebername und Kontakt sind erforderlich.',
        bad_fields168: "Ungültiger Publisher-Name (max. 120 Zeichen), Kontakt (max. 200) oder Bundle-Adresse (max. 500), oder Bundle-JSON und Bundle-Adresse wurden beide angegeben. Es wurde kein Plugin eingereicht – kürzen Sie sie oder geben Sie nur eines an und versuchen Sie es erneut.",
        bad_fields169: "Ungültiges Bundle-JSON oder ungültiger öffentlicher Schlüssel. Es wurde kein Plugin eingereicht – fügen Sie sie als Klartext ein und versuchen Sie es erneut.",
        publisher_mismatch: 'Der Herausgebername muss mit dem publisher im Manifest übereinstimmen.',
        too_fast: 'Bitte eine Minute zwischen Einreichungen warten.',
        too_many_pending: 'Sie haben bereits 5 Einreichungen in Prüfung.',
        unknown: "Bei dieser Einreichung ist etwas schiefgelaufen. Bitte prüfen Sie das Plugin-Paket und versuchen Sie es erneut.", /* loopcont3 */
      },
      humanNoteLabel: 'Prüfernotiz',
      intro: 'Plugins Dritter werden in dieser ersten Phase kostenlos gelistet. Jede Einreichung durchläuft ein automatisches Screening, eine KI-Erstprüfung und eine menschliche Endprüfung — die KI kann niemals allein veröffentlichen.',
      mineEmpty: 'Sie haben noch nichts eingereicht.',
      mineLink: 'Meine Einreichungen',
      mineTitle: 'Meine Einreichungen',
      resubmitNotDone150: "Die erneute Einreichung wurde nicht angenommen – diese Einreichung wartet nicht auf Korrekturen oder gehört nicht Ihnen.",
      pubkeyLabel: 'Ihr Ed25519-öffentlicher Schlüssel (PEM) zum Signieren des Bundles',
      publisherLabel: 'Herausgebername (muss mit dem Manifest übereinstimmen)',
      resubmitBtn: 'Mit Korrekturen erneut einreichen',
      status: {
        changes_requested: 'Änderungen angefordert',
        pending_review: 'In Prüfung',
        published: 'Veröffentlicht',
        rejected: 'Abgelehnt',
        screening_failed: 'Screening fehlgeschlagen — beheben Sie die gelisteten Probleme und reichen Sie erneut ein',
      },
      statusLabel: 'Status',
      statusUnknown: "Unbekannter Status", /* loopcont3 */
      screenKeys: {
        compat: "Kompatibilität", /* loopcont3 */
        disclosure: "Offenlegung", /* loopcont3 */
        endpoint: "Erreichbarkeit des Endpunkts", /* loopcont3 */
        endpoint_coverage: "Endpunkt-Abdeckung", /* loopcont3 */
        ownership: "Eigentum", /* loopcont3 */
        shape: "Manifest-Struktur", /* loopcont3 */
        signature: "Signatur", /* loopcont3 */
      },
      submitBtn: 'Zur Prüfung einreichen',
      title: 'Plugin einreichen',
    },
    use: {
      useTitle: "{name} verwenden", /* loopcont3 */
      useIntro: "Führen Sie dieses Plugin direkt hier im Browser aus — keine Installation nötig. Nach der Installation in Ihrem selbst gehosteten Bot Work funktionieren dieselben Tools auch dort.", /* loopcont3 */
      useNow: "Jetzt verwenden", /* loopcont3 */
      loginToUse: "Zum Verwenden anmelden", /* loopcont3 */
      buyNow: "{price} kaufen", /* loopcont3 */
      copyKey: "Kopieren", /* loopcont3 */
      needBuyT: "Dies ist ein kostenpflichtiges Plugin", /* loopcont3 */
      needBuy: "Sie haben dieses Plugin noch nicht gekauft. Kaufen Sie es einmal, dann können Sie es hier und in Ihrem selbst gehosteten Bot Work verwenden.", /* loopcont3 */
      runBtn: "Ausführen", /* loopcont3 */
      resultT: "Ergebnis", /* loopcont3 */
      rateLimited: "Zu viele Ausführungen hintereinander — warten Sie eine Minute und versuchen Sie es erneut.", /* loopcont3 */
      fieldRequired: "Bitte ausfüllen: {field}", /* loopcont3 */
      fieldInvalid: "Dieser Wert ist ungültig für: {field}", /* loopcont3 */
      errTool: "Dieses Tool ist nicht verfügbar.", /* loopcont3 */
      chatCtaBtn: "Chat öffnen und {name} verwenden", /* loopcont3 */
      chatCtaNote: "Im Chat ruft der Assistent die Werkzeuge dieses Plugins für dich auf — sag einfach, was du brauchst. Du kannst es auch von der Marktseite dieses Plugins auf deinem gehosteten Bot installieren oder das signierte Paket in deinem selbst gehosteten Bot Work einspielen.",
      chatCtaTitle: "Im Chat verwenden", /* loopcont3 */
      chatPrefill: "{name} verwenden: ", /* loopcont3 */
      manualTitle: "Manuell ausführen", /* loopcont3 */
      toolGeneric: "Plugin-Tool", /* loopcont3 */
      errs: {
        algorithm: "Der Algorithmus muss SHA-256, SHA-1 oder MD5 sein.", /* loopcont3 */
        amountInvalid: "Dieser Betrag ist ungültig.", /* loopcont3 */
        cannotConvertP: "Diese beiden Einheiten lassen sich nicht ineinander umrechnen: ", /* loopcont3 */
        codec: "Der Codec muss einer von: Base64-Kodierung, Base64-Dekodierung, URL-Kodierung, URL-Dekodierung sein.", /* loopcont3 */
        contentRange: "Der Inhalt muss zwischen 1 und 1000 Zeichen lang sein.", /* loopcont3 */
        countRange: "Die Anzahl muss eine ganze Zahl zwischen 1 und 20 sein.", /* loopcont3 */
        currencyCode: "Dieser Währungscode ist ungültig.", /* loopcont3 */
        internal: "Im Plugin ist etwas schiefgelaufen. Bitte versuchen Sie es erneut.", /* loopcont3 */
        invalidBase64: "Das ist keine gültige Base64-Eingabe.", /* loopcont3 */
        langList: "Die Sprachenliste konnte nicht geladen werden.", /* loopcont3 */
        marketDown: "Die Marktdatenquelle ist derzeit nicht verfügbar — bitte versuchen Sie es später erneut.", /* loopcont3 */
        modeCase: "Der Stil muss einer von: upper, lower, title, camel, snake, kebab sein.", /* loopcont3 */
        modeJson: "Die Aktion muss format, minify oder validate sein.", /* loopcont3 */
        noPreview: "Auf dieser Seite wurden keine Vorschauinformationen gefunden.", /* loopcont3 */
        noPrice: "Für dieses Paar gibt es auf Kraken keinen Preis.", /* loopcont3 */
        pairInvalid: "Dieses Paar sieht nicht richtig aus — versuchen Sie etwas wie BTC/USD.", /* loopcont3 */
        qrDown: "Der QR-Code-Dienst ist derzeit nicht verfügbar — bitte versuchen Sie es später erneut.", /* loopcont3 */
        qrStore: "Der QR-Code konnte nicht gespeichert werden.", /* loopcont3 */
        rateMissing: "Für diese Währungen ist kein Kurs verfügbar.", /* loopcont3 */
        shortAlloc: "Es konnte kein Kurzcode vergeben werden — bitte versuchen Sie es erneut.", /* loopcont3 */
        shortCreate: "Der Kurzlink konnte nicht erstellt werden.", /* loopcont3 */
        shortMissing: "Dieser Kurzlink wurde nicht gefunden.", /* loopcont3 */
        sourceLang: "Dieser Quellsprachcode ist ungültig.", /* loopcont3 */
        targetLang: "Dieser Zielsprachcode ist ungültig.", /* loopcont3 */
        textRequired: "Bitte geben Sie den Text ein.", /* loopcont3 */
        textString: "Der Text muss eine Zeichenkette sein.", /* loopcont3 */
        textTooLong: "Der Text ist zu lang (höchstens 5000 Zeichen).", /* loopcont3 */
        translateDown: "Die Übersetzungsdienste sind derzeit nicht verfügbar — bitte versuchen Sie es später erneut.", /* loopcont3 */
        unavailable: "Dieses Tool ist derzeit nicht verfügbar.", /* loopcont3 */
        unitsKnown: "Sowohl die Ausgangs- als auch die Zieleinheit müssen bekannte Einheiten sein.", /* loopcont3 */
        unknownToolP: "Unbekanntes Tool: ", /* loopcont3 */
        unknownUnitP: "Unbekannte Einheit: ", /* loopcont3 */
        urlEmpty: "Bitte geben Sie eine Webadresse ein.", /* loopcont3 */
        urlInvalid: "Diese Webadresse ist ungültig.", /* loopcont3 */
        urlRequired: "Bitte geben Sie eine Webadresse ein.", /* loopcont3 */
        urlScheme: "Nur http(s)-Adressen sind erlaubt.", /* loopcont3 */
        valueEmpty: "Bitte geben Sie einen Wert ein.", /* loopcont3 */
        valueNumber: "Der Wert muss eine Zahl sein.", /* loopcont3 */
        valueParse: "Dieser Wert ist kein erkennbarer Zeitstempel oder kein erkennbares Datum.", /* loopcont3 */
        valueRange: "Dieser Wert liegt außerhalb des Bereichs für einen Zeitstempel.", /* loopcont3 */
      },
    },
    component: {
      title: 'Genehmigung angefragt',
      intro: 'liubose bittet in Telegram um Ihre Genehmigung.',
      tool: 'Aktion',
      effect: 'Auswirkung',
      expires: 'Dieser Link läuft um {time} ab.',
      approve: 'Genehmigen',
      reject: 'Ablehnen',
      doneApproved: 'Genehmigt — das Ergebnis wurde zurückgesendet.',
      doneRejected: 'Abgelehnt — das Ergebnis wurde zurückgesendet.',
      already: 'Diese Anfrage wurde bereits anderswo behandelt.',
      expired: 'Dieser Link ist abgelaufen. Bitten Sie den Bot, einen neuen zu senden.',
      invalid: 'Dieser Link ist ungültig.',
      failed: 'Die Entscheidung konnte nicht zugestellt werden. Gehen Sie zurück in den Chat und versuchen Sie es erneut.',
      used: 'Dieser Link wurde bereits verwendet.',
      buyIntro: "Kaufen Sie dieses Plugin hier — einmal zahlen, und diese Seite wird zu dem Ort, an dem Sie es sofort verwenden können.", /* loopcont3 */
      marketIntro: 'Durchstöbern Sie den Katalog und verwalten Sie, was auf Ihrem Bot installiert ist — Installieren, Deaktivieren und Deinstallieren geschieht hier.',
      loginToManage: 'Melden Sie sich an, um Ihre Bots zu sehen und ihre Plugins zu verwalten.',
      blockOfficial: 'Hier können nur offizielle Plugins installiert werden.',
      blockTier: 'Dieses Plugin läuft als eigener Prozess und kann nicht auf einem gehosteten Bot installiert werden.',
      blockHost: 'Dieses Plugin ist mit diesem Host noch nicht kompatibel.',
      loginBtn: "Anmelden", /* loopcont3 */
      checkStatus: "Status prüfen", /* loopcont3 */
      notAvailable: "Dieses Plugin ist nicht mehr käuflich.", /* loopcont3 */
      goneFree: "Gute Nachricht — dieses Plugin ist jetzt kostenlos. Sie können es auf seiner Testseite verwenden:", /* loopcont3 */
      useHereNote: "Sie besitzen dieses Plugin — Sie können es direkt hier auf dieser Seite verwenden.", /* loopcont3 */
      botKeyNote: "Um es nach der Installation in Ihrem Bot zu verwenden, fügen Sie den obigen Lizenzschlüssel in die Plugin-Einstellungen ein.", /* loopcont3 */
      giveAiLink: "Um die Installation im Chat abzuschließen, fügen Sie diesen signierten Download-Link dem Assistenten ein:", /* loopcont3 */
      orderFailed: "Die Bestellung konnte nicht erstellt werden. Bitte versuchen Sie es erneut.", /* loopcont3 */
      txFailed: "Diese Transaktion konnte nicht angenommen werden. Prüfen Sie den Hash und versuchen Sie es erneut.", /* loopcont3 */
      errBadMarketAct187: "Ungültige Plugin-Markt-Aktion. Kein Installationsstatus wurde geändert – bitte prüfen und erneut versuchen.", /* loop187 */
    },    hosted: {
      title: "Auf deinem gehosteten Bot installieren",
      intro: "Wähle einen Bot, um dieses Plugin zu installieren. Du kannst es hier jederzeit deaktivieren oder deinstallieren.",
      notOpen: "Die Ein-Klick-Installation von dieser Seite ist noch nicht geöffnet. Im Chat kann der Assistent es für dich installieren — einfach fragen.",
      noBot: "Du hast noch keinen gehosteten Bot. Erstelle zuerst einen im Chat und komm dann zum Installieren zurück.",
      createBot: "Chat öffnen",
      botFallback: "Mein Bot",
      stateInstalled: "Installiert",
      stateDisabled: "Deaktiviert",
      stateNone: "Nicht installiert",
      installBtn: "Installieren",
      uninstallBtn: "Deinstallieren",
      disableBtn: "Deaktivieren",
      enableBtn: "Aktivieren",
      transferWarn: "Hinweis: Dieses Plugin ist derzeit auf {bot}. Wenn du es hier installierst, wird es auf diesen Bot verschoben.",
      mineLink: "Plugins meiner Bots",
      mineTitle: "Plugins meiner Bots",
      mineNote: "Das sind die Plugins, die du von dieser Seite installiert hast oder hier verwaltest. Plugins, die der Assistent im Chat installiert hat, werden im Chat verwaltet und stehen nicht hier.",
      mineEmpty: "Noch nichts hier. Installiere ein Plugin von seiner Marktseite, und es erscheint hier.",
      missingNote: "Das Framework hat diese Installation nicht mehr (sie wurde möglicherweise im Chat entfernt). Deinstalliere hier, um den Eintrag zu löschen.",
      entitled: "Lizenz: aktiv",
      notEntitled: "Lizenz: nicht mehr aktiv — Aufrufe des Bots werden abgelehnt.",
      errBadBotAct186: "Ungültige Plugin-Aktion. Kein Installationsstatus wurde geändert – bitte prüfen und erneut versuchen.",
      msg: {
        installed: "Installiert. Der Bot kann dieses Plugin jetzt verwenden.",
        uninstalled: "Deinstalliert.",
        disabled: "Für diesen Bot deaktiviert.",
        enabled: "Wieder aktiviert.",
        failed: "Das hat nicht geklappt. Bitte versuch es gleich noch einmal.",
        notEntitled: "Dieses Plugin braucht zuerst eine aktive Lizenz — kaufe es oben und installiere es dann.",
        unavailable: "Dieses Plugin kann nicht auf einem gehosteten Bot installiert werden.",
      },
    },

  },
  ru: {
    market: {
      title: 'Магазин плагинов',
      sub: 'Плагины для Bot Work — подписанные, с заявленными разрешениями и проверкой совместимости с этим хостом до установки.',
      empty: 'Пока нет ни одного опубликованного плагина.',
      by: 'от {publisher}',
      version: 'Версия {v}',
      license: 'Лицензия {x}',
      tierL0: 'Работает на собственном сервере издателя',
      tierL1: 'Работает как отдельный процесс',
      needsHost: 'Нужен хост плагинов {range} — с этим хостом пока не совместим',
      compatible: 'Совместим с этим хостом',
      backToMarket: 'Назад в магазин',
      official: 'Официальный',
      free: 'Бесплатно',
      submitCta: 'Разработчикам: отправьте свой плагин',
      searchPh: 'Поиск плагинов по названию или назначению',
      searchNoResults: 'Нет плагинов, соответствующих запросу.',
      clearSearch: 'Сбросить поиск',
      hotTitle: 'Популярные',
      newTitle: 'Новые',
      inUseCount: 'используют: {n}',
      viewDetails: 'Смотреть',
      loginToInstall: 'Войдите, чтобы установить',
      createBotFirst: 'Сначала создайте бота',
      installOn: 'Установить на {bot}',
      compatReasons: {
        'manifest-version-unsupported': 'Этому плагину нужен более новый формат, чем поддерживает этот хост.',
        'host-range-invalid': 'Этот плагин указывает нечитаемый диапазон версий хоста.',
        'host-version-mismatch': 'Этому плагину нужна другая версия хоста плагинов.',
        'runtime-tier-unsupported': 'Этот плагин работает в режиме, который размещённые боты не поддерживают.',
        'capability-unsupported': 'Этот плагин запрашивает возможность, которой нет у размещённых ботов.',
        'manifest-invalid': 'Пакет этого плагина не прошёл проверку.',
        'grant-exceeds-declaration': 'Этот плагин запрашивает больше доступа, чем заявляет.',
        'plugin-not-in-catalog': 'Этого плагина больше нет в каталоге.',
        'no-signed-bundle': 'У этого плагина нет подписанного пакета для установки.',
      },
      categories: {
        content: 'Контент',
        data: 'Данные и котировки',
        tools: 'Инструменты',
      },
    },
    detail: {
      permissions: 'Что может этот плагин',
      permIntro: 'Издатель заявляет эти разрешения заранее. Всё, что здесь не перечислено, не предоставляется.',
      network: 'Сеть',
      networkEmpty: 'Он не подключается к сети.',
      networkNote: 'Он может обращаться только к адресам из этого списка; остальное блокируется.',
      secrets: 'Ключи',
      secretsEmpty: 'Он не использует ключи.',
      secretsNote: 'Ключи хранятся у Bot Work — сам плагин ключ никогда не видит.',
      viaProvider: 'отправляется на его собственный эндпоинт',
      viaHost: 'отправляется Bot Work от его имени',
      tools: 'Инструменты хоста, которые он может попросить Bot Work выполнить',
      toolsEmpty: 'Он не может просить Bot Work выполнить какой-либо инструмент.',
      toolsNote: 'Инструменты, которые Bot Work выполняет за него, всё равно проходят ваше одобрение.',
      signer: 'Подписано',
      source: 'Страница издателя',
      hostRange: 'Хост плагинов',
      installNote: 'Для своего сервера: установите этот плагин из пакета на странице издателя; подпись проверяется при установке.',
      notFound: 'Этот плагин не опубликован.',
      weblinkFetchNote: 'Этот плагин загружает веб-адрес, который вы ему даёте, — загрузка и есть его функция, и это раскрыто здесь, а не спрятано в списке доменов.',
    },
    buy: {
      backToPlugin: 'Назад к плагину',
      bundleLinkBtn: 'Создать подписанную ссылку для скачивания',
      bundleLinkHint: 'Эта ссылка работает до 72 часов и только пока ваша лицензия активна. Вставьте её в свой собственный Bot Work, чтобы установить по ссылке.',
      bundleLinkTitle: 'Ваша подписанная ссылка для скачивания',
      buyBtn: 'Купить',
      buyPrice: 'Разовая цена: {price}. Ваша навсегда, включая будущие обновления этого плагина.',
      buyTitle: 'Купить {name}',
      cancelOrder: 'Отменить этот заказ',
      cancelNotDone150: "Заказ не был отменён — он не изменился. Возможно, он уже закрыт.",
      orderClosed: 'Этот заказ закрыт (отменён или истёк), оплатить его больше нельзя. Если плагин всё ещё нужен, оформите новый заказ на его странице.',
      continuePay: 'Перейти к оплате',
      getFree: 'Этот плагин бесплатен. Его подписанный пакет находится здесь:',
      getTitle: 'Получить этот плагин',
      hostedNote: "Установка в один клик открыта: после покупки установите этот плагин на вашего размещённого бота прямо с этой страницы — или попросите ассистента в чате. Лицензия и подписанный пакет для вашего собственного Bot Work прилагаются, как всегда.",
      installSteps: 'Установка: в своём собственном Bot Work добавьте плагин по ссылке и вставьте этот адрес; подпись проверяется при установке. После покупки также вставьте лицензионный ключ в настройки плагина.',
      licenseLabel: 'Ваш лицензионный ключ (вставьте его в настройки плагина):',
      loginToBuy: 'Войдите, чтобы купить этот плагин.',
      noChain: 'Сейчас не настроен ни один адрес криптоплатежа; оплатить можно через Stars, банковской картой или криптоактивами.',
      openBot: 'Открыть бота для оплаты',
      ownedTitle: 'Этот плагин у вас есть',
      paidDone: 'Платёж подтверждён — ваш лицензионный ключ на странице плагина.',
      payAddress: 'Адрес',
      payAmount: 'Точная сумма (в USD)',
      payChainHint: 'Отправьте точную сумму на адрес ниже, затем укажите хэш транзакции. Человек из нашей команды подтвердит её.',
      payClaimed: 'Транзакция отправлена — ожидается подтверждение.',
      payCrypto: 'Оплатить криптовалютой',
      payCryptoHint: 'Оплата завершается на странице криптовалютного платежа. Когда платёж поступит, эта страница обновится автоматически.',
      payMemo: 'Мемо',
      payStars: 'Оплатить через Telegram Stars',
      payStarsHint: 'Этот заказ стоит {stars} Stars. Оплатите внутри Telegram-бота:',
      payTitle: 'Оплата',
      payWaiting: 'После оплаты вернитесь сюда — страница обновится, как только платёж поступит.',
      pendingOrder: 'У вас есть открытый заказ ({no}).',
      txLabel: 'Хэш транзакции',
      txSubmit: 'Отправить транзакцию',
    },
    submit: {
      aiLabel: 'Первая проверка ИИ',
      bundleLabel: 'JSON пакета плагина ({manifest, signature})',
      bundleUrlLabel: '…или публичный https-адрес пакета',
      contactLabel: 'Контакт (email или Telegram)',
      errors: {
        bundle_fetch_failed: 'Не удалось загрузить адрес пакета.',
        bundle_missing_or_too_large: 'Пакет отсутствует или больше 256 КБ.',
        bundle_no_manifest: 'В пакете нет объекта manifest.',
        bundle_not_json: 'Пакет не является допустимым JSON.',
        daily_limit: 'Достигнут дневной лимит отправок.',
        pubkey_required: 'Требуется публичный ключ в формате PEM.',
        publisher_and_contact_required: 'Имя издателя и контакт обязательны.',
        bad_fields168: "Недопустимое имя издателя (до 120 символов), контакт (до 200) или адрес бандла (до 500), либо указаны и JSON бандла, и его адрес. Плагин не отправлен — сократите их или укажите только одно и попробуйте снова.",
        bad_fields169: "Недопустимый JSON бандла или открытый ключ. Плагин не отправлен — вставьте их обычным текстом и попробуйте снова.",
        publisher_mismatch: 'Имя издателя должно совпадать с publisher в манифесте.',
        too_fast: 'Подождите минуту между отправками.',
        too_many_pending: 'У вас уже 5 отправок на проверке.',
        unknown: "Что-то пошло не так с этой отправкой. Проверьте пакет плагина и попробуйте снова.", /* loopcont3 */
      },
      humanNoteLabel: 'Заметка проверяющего',
      intro: 'Сторонние плагины в этой первой фазе размещаются бесплатно. Каждая отправка проходит автоматический скрининг, первую проверку ИИ и финальную проверку человеком — ИИ никогда не может опубликовать сам.',
      mineEmpty: 'Вы пока ничего не отправили.',
      mineLink: 'Мои отправки',
      mineTitle: 'Мои отправки',
      resubmitNotDone150: "Повторная отправка не была принята — эта заявка не ожидает исправлений или принадлежит не вам.",
      pubkeyLabel: 'Ваш публичный ключ Ed25519 (PEM), которым подписан пакет',
      publisherLabel: 'Имя издателя (должно совпадать с манифестом)',
      resubmitBtn: 'Отправить повторно с исправлениями',
      status: {
        changes_requested: 'Запрошены изменения',
        pending_review: 'На проверке',
        published: 'Опубликовано',
        rejected: 'Отклонено',
        screening_failed: 'Скрининг не пройден — исправьте перечисленные проблемы и отправьте снова',
      },
      statusLabel: 'Статус',
      statusUnknown: "Неизвестный статус", /* loopcont3 */
      screenKeys: {
        compat: "Совместимость", /* loopcont3 */
        disclosure: "Раскрытие", /* loopcont3 */
        endpoint: "Доступность конечной точки", /* loopcont3 */
        endpoint_coverage: "Покрытие конечных точек", /* loopcont3 */
        ownership: "Владение", /* loopcont3 */
        shape: "Структура манифеста", /* loopcont3 */
        signature: "Подпись", /* loopcont3 */
      },
      submitBtn: 'Отправить на проверку',
      title: 'Отправить плагин',
    },
    use: {
      useTitle: "Использовать {name}", /* loopcont3 */
      useIntro: "Запускайте этот плагин прямо здесь, в браузере, — установка не нужна. После установки в вашем собственном Bot Work те же инструменты будут работать и там.", /* loopcont3 */
      useNow: "Использовать сейчас", /* loopcont3 */
      loginToUse: "Войдите, чтобы использовать", /* loopcont3 */
      buyNow: "Купить {price}", /* loopcont3 */
      copyKey: "Копировать", /* loopcont3 */
      needBuyT: "Это платный плагин", /* loopcont3 */
      needBuy: "Вы ещё не купили этот плагин. Купите один раз — и сможете использовать его здесь и в вашем собственном Bot Work.", /* loopcont3 */
      runBtn: "Запустить", /* loopcont3 */
      resultT: "Результат", /* loopcont3 */
      rateLimited: "Слишком много запусков подряд — подождите минуту и попробуйте снова.", /* loopcont3 */
      fieldRequired: "Заполните: {field}", /* loopcont3 */
      fieldInvalid: "Это значение недопустимо для: {field}", /* loopcont3 */
      errTool: "Этот инструмент недоступен.", /* loopcont3 */
      chatCtaBtn: "Открыть чат и использовать {name}", /* loopcont3 */
      chatCtaNote: "В чате ассистент вызывает инструменты этого плагина за вас — просто скажите, что нужно. Его также можно установить на вашего размещённого бота со страницы этого плагина на рынке или поставить подписанный пакет в ваш собственный Bot Work.",
      chatCtaTitle: "Использовать в чате", /* loopcont3 */
      chatPrefill: "Использовать {name}: ", /* loopcont3 */
      manualTitle: "Запустить вручную", /* loopcont3 */
      toolGeneric: "Инструмент плагина", /* loopcont3 */
      errs: {
        algorithm: "Алгоритм должен быть SHA-256, SHA-1 или MD5.", /* loopcont3 */
        amountInvalid: "Эта сумма недопустима.", /* loopcont3 */
        cannotConvertP: "Эти две единицы нельзя преобразовать друг в друга: ", /* loopcont3 */
        codec: "Кодек должен быть одним из: кодирование Base64, декодирование Base64, кодирование URL, декодирование URL.", /* loopcont3 */
        contentRange: "Содержимое должно быть длиной от 1 до 1000 символов.", /* loopcont3 */
        countRange: "Количество должно быть целым числом от 1 до 20.", /* loopcont3 */
        currencyCode: "Этот код валюты недопустим.", /* loopcont3 */
        internal: "Что-то пошло не так внутри плагина. Попробуйте снова.", /* loopcont3 */
        invalidBase64: "Это недопустимые данные Base64.", /* loopcont3 */
        langList: "Не удалось загрузить список языков.", /* loopcont3 */
        marketDown: "Источник рыночных данных сейчас недоступен — попробуйте позже.", /* loopcont3 */
        modeCase: "Стиль должен быть одним из: upper, lower, title, camel, snake, kebab.", /* loopcont3 */
        modeJson: "Действие должно быть: format, minify или validate.", /* loopcont3 */
        noPreview: "На этой странице не найдено информации для предпросмотра.", /* loopcont3 */
        noPrice: "На Kraken нет цены для этой пары.", /* loopcont3 */
        pairInvalid: "Эта пара выглядит неправильно — попробуйте что-то вроде BTC/USD.", /* loopcont3 */
        qrDown: "Сервис QR-кодов сейчас недоступен — попробуйте позже.", /* loopcont3 */
        qrStore: "Не удалось сохранить QR-код.", /* loopcont3 */
        rateMissing: "Для этих валют нет курса.", /* loopcont3 */
        shortAlloc: "Не удалось выделить короткий код — попробуйте снова.", /* loopcont3 */
        shortCreate: "Не удалось создать короткую ссылку.", /* loopcont3 */
        shortMissing: "Эта короткая ссылка не найдена.", /* loopcont3 */
        sourceLang: "Этот код исходного языка недопустим.", /* loopcont3 */
        targetLang: "Этот код целевого языка недопустим.", /* loopcont3 */
        textRequired: "Введите текст.", /* loopcont3 */
        textString: "Текст должен быть строкой.", /* loopcont3 */
        textTooLong: "Текст слишком длинный (максимум 5000 символов).", /* loopcont3 */
        translateDown: "Сервисы перевода сейчас недоступны — попробуйте позже.", /* loopcont3 */
        unavailable: "Этот инструмент сейчас недоступен.", /* loopcont3 */
        unitsKnown: "И исходная, и целевая единицы должны быть известными единицами.", /* loopcont3 */
        unknownToolP: "Неизвестный инструмент: ", /* loopcont3 */
        unknownUnitP: "Неизвестная единица: ", /* loopcont3 */
        urlEmpty: "Введите веб-адрес.", /* loopcont3 */
        urlInvalid: "Этот веб-адрес недопустим.", /* loopcont3 */
        urlRequired: "Введите веб-адрес.", /* loopcont3 */
        urlScheme: "Разрешены только адреса http(s).", /* loopcont3 */
        valueEmpty: "Введите значение.", /* loopcont3 */
        valueNumber: "Значение должно быть числом.", /* loopcont3 */
        valueParse: "Это значение не является распознаваемой меткой времени или датой.", /* loopcont3 */
        valueRange: "Это значение вне диапазона для метки времени.", /* loopcont3 */
      },
    },
    component: {
      title: 'Запрошено одобрение',
      intro: 'liubose просит вашего одобрения в Telegram.',
      tool: 'Действие',
      effect: 'Эффект',
      expires: 'Ссылка истекает в {time}.',
      approve: 'Одобрить',
      reject: 'Отклонить',
      doneApproved: 'Одобрено — результат отправлен обратно.',
      doneRejected: 'Отклонено — результат отправлен обратно.',
      already: 'Этот запрос уже обработан в другом месте.',
      expired: 'Срок ссылки истёк. Попросите бота прислать новую.',
      invalid: 'Эта ссылка недействительна.',
      failed: 'Не удалось доставить решение. Вернитесь в чат и попробуйте снова.',
      used: 'Эта ссылка уже использована.',
      buyIntro: "Купите этот плагин здесь — заплатите один раз, и эта страница станет местом, где им можно сразу пользоваться.", /* loopcont3 */
      marketIntro: 'Просматривайте каталог и управляйте тем, что установлено на вашем боте — установка, отключение и удаление происходят прямо здесь.',
      loginToManage: 'Войдите, чтобы видеть своих ботов и управлять их плагинами.',
      blockOfficial: 'Здесь можно устанавливать только официальные плагины.',
      blockTier: 'Этот плагин работает как отдельный процесс и не может быть установлен на размещённого бота.',
      blockHost: 'Этот плагин пока не совместим с этим хостом.',
      loginBtn: "Войти", /* loopcont3 */
      checkStatus: "Проверить статус", /* loopcont3 */
      notAvailable: "Этот плагин больше недоступен для покупки.", /* loopcont3 */
      goneFree: "Хорошая новость — этот плагин теперь бесплатный. Им можно пользоваться на его пробной странице:", /* loopcont3 */
      useHereNote: "Этот плагин у вас есть — им можно пользоваться прямо здесь, на этой странице.", /* loopcont3 */
      botKeyNote: "Чтобы использовать его внутри бота после установки, вставьте лицензионный ключ выше в настройки плагина.", /* loopcont3 */
      giveAiLink: "Чтобы завершить установку в чате, вставьте эту подписанную ссылку на загрузку ассистенту:", /* loopcont3 */
      orderFailed: "Не удалось создать заказ. Попробуйте снова.", /* loopcont3 */
      txFailed: "Эту транзакцию не удалось принять. Проверьте хэш и попробуйте снова.", /* loopcont3 */
      errBadMarketAct187: "Недопустимое действие на рынке плагинов. Состояние установки не изменено; проверьте и попробуйте снова.", /* loop187 */
    },    hosted: {
      title: "Установить на вашего размещённого бота",
      intro: "Выберите бота, чтобы установить этот плагин. Здесь его можно в любой момент отключить или удалить.",
      notOpen: "Установка в один клик с этой страницы ещё не открыта. В чате ассистент может установить его за вас — просто попросите.",
      noBot: "У вас ещё нет размещённого бота. Сначала создайте его в чате, затем вернитесь для установки.",
      createBot: "Открыть чат",
      botFallback: "Мой бот",
      stateInstalled: "Установлен",
      stateDisabled: "Отключён",
      stateNone: "Не установлен",
      installBtn: "Установить",
      uninstallBtn: "Удалить",
      disableBtn: "Отключить",
      enableBtn: "Включить",
      transferWarn: "Обратите внимание: этот плагин сейчас стоит на {bot}. Установка здесь перенесёт его на этого бота.",
      mineLink: "Плагины моих ботов",
      mineTitle: "Плагины моих ботов",
      mineNote: "Здесь плагины, которые вы установили или которыми управляете с этой страницы. Плагины, установленные ассистентом в чате, управляются в чате и здесь не показываются.",
      mineEmpty: "Пока пусто. Установите плагин со страницы рынка, и он появится здесь.",
      missingNote: "У фреймворка больше нет этой установки (возможно, её удалили в чате). Удалите здесь, чтобы очистить запись.",
      entitled: "Лицензия: активна",
      notEntitled: "Лицензия: больше не активна — вызовы бота будут отклоняться.",
      errBadBotAct186: "Недопустимое действие с плагином. Состояние установки не изменено; проверьте и попробуйте снова.",
      msg: {
        installed: "Установлено. Бот теперь может использовать этот плагин.",
        uninstalled: "Удалено.",
        disabled: "Отключено для этого бота.",
        enabled: "Снова включено.",
        failed: "Не получилось. Попробуйте ещё раз через минуту.",
        notEntitled: "Для этого плагина сначала нужна активная лицензия — купите его выше, затем устанавливайте.",
        unavailable: "Этот плагин нельзя установить на размещённого бота.",
      },
    },

  },
  pt: {
    market: {
      title: 'Mercado de plugins',
      sub: 'Plugins para o Bot Work — assinados, com permissões declaradas e verificados contra este host antes de poderem ser instalados.',
      empty: 'Ainda não há plugins listados.',
      by: 'por {publisher}',
      version: 'Versão {v}',
      license: 'Licença {x}',
      tierL0: 'Roda no servidor do próprio editor',
      tierL1: 'Roda como um processo separado',
      needsHost: 'Precisa do host de plugins {range} — ainda não é compatível com este host',
      compatible: 'Compatível com este host',
      backToMarket: 'Voltar ao mercado',
      official: 'Oficial',
      free: 'Grátis',
      submitCta: 'Programadores: submetam o vosso próprio plugin',
      searchPh: 'Pesquisar plugins por nome ou função',
      searchNoResults: 'Nenhum plugin corresponde à sua pesquisa.',
      clearSearch: 'Limpar pesquisa',
      hotTitle: 'Populares',
      newTitle: 'Novidades',
      inUseCount: '{n} em uso',
      viewDetails: 'Ver',
      loginToInstall: 'Entre para instalar',
      createBotFirst: 'Crie um bot para instalar',
      installOn: 'Instalar em {bot}',
      compatReasons: {
        'manifest-version-unsupported': 'Este plugin precisa de um formato mais novo do que este host suporta.',
        'host-range-invalid': 'Este plugin declara um intervalo de versão do host ilegível.',
        'host-version-mismatch': 'Este plugin precisa de outra versão do host de plugins.',
        'runtime-tier-unsupported': 'Este plugin roda de um modo que bots hospedados não suportam.',
        'capability-unsupported': 'Este plugin pede uma capacidade que bots hospedados não oferecem.',
        'manifest-invalid': 'O pacote deste plugin não passou na validação.',
        'grant-exceeds-declaration': 'Este plugin pede mais acesso do que declara.',
        'plugin-not-in-catalog': 'Este plugin não está mais no catálogo.',
        'no-signed-bundle': 'Este plugin não tem pacote assinado para instalar.',
      },
      categories: {
        content: 'Conteúdo',
        data: 'Dados e cotações',
        tools: 'Ferramentas',
      },
    },
    detail: {
      permissions: 'O que este plugin pode fazer',
      permIntro: 'O editor declara estas permissões antecipadamente. O que não estiver aqui não é concedido.',
      network: 'Rede',
      networkEmpty: 'Ele não se conecta à rede.',
      networkNote: 'Ele só pode alcançar os endereços listados aqui; o resto é bloqueado.',
      secrets: 'Chaves',
      secretsEmpty: 'Ele não usa chaves.',
      secretsNote: 'As chaves ficam com o Bot Work — o plugin nunca vê a chave em si.',
      viaProvider: 'enviada ao seu próprio endpoint',
      viaHost: 'enviada pelo Bot Work em seu nome',
      tools: 'Ferramentas do host que ele pode pedir ao Bot Work para executar',
      toolsEmpty: 'Ele não pode pedir ao Bot Work para executar nenhuma ferramenta.',
      toolsNote: 'As ferramentas que o Bot Work executa por ele também passam pela sua aprovação.',
      signer: 'Assinado por',
      source: 'Página do editor',
      hostRange: 'Host de plugins',
      installNote: 'Auto-hospedado: instale este plugin a partir do pacote na página do editor; a assinatura é verificada durante a instalação.',
      notFound: 'Este plugin não está listado.',
      weblinkFetchNote: 'Este plugin obtém o endereço web que lhe der — obtê-lo é a sua função, e isso é divulgado aqui em vez de escondido na lista de domínios.',
    },
    buy: {
      backToPlugin: 'Voltar ao plugin',
      bundleLinkBtn: 'Criar um link de download assinado',
      bundleLinkHint: 'Este link funciona por até 72 horas e apenas enquanto a sua licença estiver ativa. Cole-o no seu Bot Work auto-hospedado para instalar por link.',
      bundleLinkTitle: 'O seu link de download assinado',
      buyBtn: 'Comprar',
      buyPrice: 'Preço único: {price}. Seu para sempre, incluindo futuras atualizações deste plugin.',
      buyTitle: 'Comprar {name}',
      cancelOrder: 'Cancelar este pedido',
      cancelNotDone150: "O pedido não foi cancelado — ele não mudou. Pode já estar fechado.",
      orderClosed: 'Este pedido está encerrado (cancelado ou expirado) e não pode mais ser pago. Faça um novo pedido na página do plugin se ainda o quiser.',
      continuePay: 'Continuar para o pagamento',
      getFree: 'Este plugin é gratuito. O seu pacote assinado está em:',
      getTitle: 'Obter este plugin',
      hostedNote: "A instalação com um clique está aberta: depois de comprar, instale este plugin no seu bot hospedado diretamente a partir desta página — ou peça ao assistente no chat. Também recebe a licença e o pacote assinado para o seu Bot Work autohospedado.",
      installSteps: 'Para instalar: no seu Bot Work auto-hospedado, adicione o plugin por link e cole este endereço; a assinatura é verificada durante a instalação. Após uma compra, cole também a sua chave de licença nas definições do plugin.',
      licenseLabel: 'A sua chave de licença (cole-a nas definições do plugin):',
      loginToBuy: 'Inicie sessão para comprar este plugin.',
      noChain: 'De momento não há nenhum endereço de pagamento cripto configurado; pode pagar com Stars, um cartão bancário ou criptoativos.',
      openBot: 'Abrir o bot para pagar',
      ownedTitle: 'Você possui este plugin',
      paidDone: 'Pagamento confirmado — a sua chave de licença está na página do plugin.',
      payAddress: 'Endereço',
      payAmount: 'Valor exato (valor em USD)',
      payChainHint: 'Envie o valor exato para o endereço abaixo e depois submeta o hash da sua transação. Uma pessoa da nossa equipa confirma.',
      payClaimed: 'Transação submetida — a aguardar confirmação.',
      payCrypto: 'Pagar com criptomoeda',
      payCryptoHint: 'Você conclui o pagamento na página de pagamento com criptomoeda. Quando o pagamento chegar, esta página será atualizada automaticamente.',
      payMemo: 'Memo',
      payStars: 'Pagar com Telegram Stars',
      payStarsHint: 'Este pedido custa {stars} Stars. Pague dentro do bot do Telegram:',
      payTitle: 'Pagamento',
      payWaiting: 'Depois de pagar, volte aqui — esta página atualiza assim que o pagamento chegar.',
      pendingOrder: 'Tem um pedido aberto ({no}).',
      txLabel: 'Hash da transação',
      txSubmit: 'Submeter transação',
    },
    submit: {
      aiLabel: 'Primeira revisão de IA',
      bundleLabel: 'JSON do pacote do plugin ({manifest, signature})',
      bundleUrlLabel: '…ou um endereço https público do pacote',
      contactLabel: 'Contacto (email ou Telegram)',
      errors: {
        bundle_fetch_failed: 'Não foi possível obter o endereço do pacote.',
        bundle_missing_or_too_large: 'O pacote está em falta ou excede 256 KB.',
        bundle_no_manifest: 'O pacote não tem um objeto manifest.',
        bundle_not_json: 'O pacote não é JSON válido.',
        daily_limit: 'Limite diário de submissões atingido.',
        pubkey_required: 'É necessária uma chave pública PEM.',
        publisher_and_contact_required: 'O nome do editor e o contacto são obrigatórios.',
        bad_fields168: "Nome do editor inválido (até 120 caracteres), contacto (até 200) ou endereço do bundle (até 500), ou foram dados tanto o JSON do bundle como um endereço. Nenhum plugin foi enviado; encurte-os ou dê apenas um e tente novamente.",
        bad_fields169: "JSON do bundle ou chave pública inválidos. Nenhum plugin foi enviado; cole-os como texto simples e tente novamente.",
        publisher_mismatch: 'O nome do editor deve corresponder ao publisher do manifesto.',
        too_fast: 'Aguarde um minuto entre submissões.',
        too_many_pending: 'Já tem 5 submissões em revisão.',
        unknown: "Algo deu errado com esse envio. Verifique o pacote do plugin e tente novamente.", /* loopcont3 */
      },
      humanNoteLabel: 'Nota do revisor',
      intro: 'Os plugins de terceiros são listados gratuitamente nesta primeira fase. Cada submissão passa por uma triagem automática, uma primeira revisão de IA e uma revisão final humana — a IA nunca pode publicar sozinha.',
      mineEmpty: 'Ainda não submeteu nada.',
      mineLink: 'As minhas submissões',
      mineTitle: 'As minhas submissões',
      resubmitNotDone150: "O reenvio não foi aceito — esta submissão não está aguardando correções ou não é sua.",
      pubkeyLabel: 'A sua chave pública Ed25519 (PEM) usada para assinar o pacote',
      publisherLabel: 'Nome do editor (deve corresponder ao manifesto)',
      resubmitBtn: 'Resubmeter com correções',
      status: {
        changes_requested: 'Alterações solicitadas',
        pending_review: 'Em revisão',
        published: 'Publicado',
        rejected: 'Rejeitado',
        screening_failed: 'Triagem falhou — corrija os problemas listados e resubmeta',
      },
      statusLabel: 'Estado',
      statusUnknown: "Estado desconhecido", /* loopcont3 */
      screenKeys: {
        compat: "Compatibilidade", /* loopcont3 */
        disclosure: "Divulgação", /* loopcont3 */
        endpoint: "Acessibilidade do endpoint", /* loopcont3 */
        endpoint_coverage: "Cobertura de endpoints", /* loopcont3 */
        ownership: "Propriedade", /* loopcont3 */
        shape: "Forma do manifesto", /* loopcont3 */
        signature: "Assinatura", /* loopcont3 */
      },
      submitBtn: 'Submeter para revisão',
      title: 'Submeter um plugin',
    },
    use: {
      useTitle: "Usar {name}", /* loopcont3 */
      useIntro: "Execute este plugin aqui no seu navegador, sem instalar nada. Depois de instalá-lo no seu Bot Work auto-hospedado, as mesmas ferramentas funcionarão lá também.", /* loopcont3 */
      useNow: "Usar agora", /* loopcont3 */
      loginToUse: "Entre para usar", /* loopcont3 */
      buyNow: "Comprar {price}", /* loopcont3 */
      copyKey: "Copiar", /* loopcont3 */
      needBuyT: "Este é um plugin pago", /* loopcont3 */
      needBuy: "Você ainda não comprou este plugin. Compre uma vez e poderá usá-lo aqui e no seu Bot Work auto-hospedado.", /* loopcont3 */
      runBtn: "Executar", /* loopcont3 */
      resultT: "Resultado", /* loopcont3 */
      rateLimited: "Muitas execuções seguidas — aguarde um minuto e tente novamente.", /* loopcont3 */
      fieldRequired: "Preencha: {field}", /* loopcont3 */
      fieldInvalid: "Esse valor não é válido para: {field}", /* loopcont3 */
      errTool: "Essa ferramenta não está disponível.", /* loopcont3 */
      chatCtaBtn: "Abrir o chat e usar {name}", /* loopcont3 */
      chatCtaNote: "No chat, o assistente chama as ferramentas deste plugin por si — basta dizer o que precisa. Também pode instalá-lo no seu bot hospedado a partir da página de mercado deste plugin, ou instalar o pacote assinado no seu Bot Work autohospedado.",
      chatCtaTitle: "Usar no chat", /* loopcont3 */
      chatPrefill: "Usar {name}: ", /* loopcont3 */
      manualTitle: "Executar manualmente", /* loopcont3 */
      toolGeneric: "Ferramenta do plugin", /* loopcont3 */
      errs: {
        algorithm: "O algoritmo deve ser SHA-256, SHA-1 ou MD5.", /* loopcont3 */
        amountInvalid: "Esse valor não é válido.", /* loopcont3 */
        cannotConvertP: "Essas duas unidades não podem ser convertidas uma na outra: ", /* loopcont3 */
        codec: "O codec deve ser um de: codificar Base64, decodificar Base64, codificar URL, decodificar URL.", /* loopcont3 */
        contentRange: "O conteúdo deve ter entre 1 e 1000 caracteres.", /* loopcont3 */
        countRange: "A quantidade deve ser um inteiro entre 1 e 20.", /* loopcont3 */
        currencyCode: "Esse código de moeda não é válido.", /* loopcont3 */
        internal: "Algo deu errado dentro do plugin. Tente novamente.", /* loopcont3 */
        invalidBase64: "Isso não é uma entrada Base64 válida.", /* loopcont3 */
        langList: "Não foi possível carregar a lista de idiomas.", /* loopcont3 */
        marketDown: "A fonte de dados de mercado está indisponível agora — tente mais tarde.", /* loopcont3 */
        modeCase: "O estilo deve ser um de: upper, lower, title, camel, snake, kebab.", /* loopcont3 */
        modeJson: "A ação deve ser: format, minify ou validate.", /* loopcont3 */
        noPreview: "Nenhuma informação de pré-visualização foi encontrada nessa página.", /* loopcont3 */
        noPrice: "Não há preço para esse par na Kraken.", /* loopcont3 */
        pairInvalid: "Esse par não parece certo — tente algo como BTC/USD.", /* loopcont3 */
        qrDown: "O serviço de QR code está indisponível agora — tente mais tarde.", /* loopcont3 */
        qrStore: "Não foi possível guardar o QR code.", /* loopcont3 */
        rateMissing: "Não há taxa para essas moedas.", /* loopcont3 */
        shortAlloc: "Não foi possível atribuir um código curto — tente novamente.", /* loopcont3 */
        shortCreate: "Não foi possível criar o link curto.", /* loopcont3 */
        shortMissing: "Esse link curto não foi encontrado.", /* loopcont3 */
        sourceLang: "Esse código de idioma de origem não é válido.", /* loopcont3 */
        targetLang: "Esse código de idioma de destino não é válido.", /* loopcont3 */
        textRequired: "Digite o texto.", /* loopcont3 */
        textString: "O texto deve ser uma string.", /* loopcont3 */
        textTooLong: "O texto é longo demais (no máximo 5000 caracteres).", /* loopcont3 */
        translateDown: "Os serviços de tradução estão indisponíveis agora — tente mais tarde.", /* loopcont3 */
        unavailable: "Esta ferramenta está indisponível agora.", /* loopcont3 */
        unitsKnown: "Tanto a unidade de origem quanto a de destino devem ser unidades conhecidas.", /* loopcont3 */
        unknownToolP: "Ferramenta desconhecida: ", /* loopcont3 */
        unknownUnitP: "Unidade desconhecida: ", /* loopcont3 */
        urlEmpty: "Digite um endereço web.", /* loopcont3 */
        urlInvalid: "Esse endereço web não é válido.", /* loopcont3 */
        urlRequired: "Digite um endereço web.", /* loopcont3 */
        urlScheme: "Só são permitidos endereços http(s).", /* loopcont3 */
        valueEmpty: "Digite um valor.", /* loopcont3 */
        valueNumber: "O valor deve ser um número.", /* loopcont3 */
        valueParse: "Esse valor não é um carimbo de data/hora nem uma data reconhecível.", /* loopcont3 */
        valueRange: "Esse valor está fora do intervalo de um carimbo de data/hora.", /* loopcont3 */
      },
    },
    component: {
      title: 'Aprovação solicitada',
      intro: 'O liubose está pedindo sua aprovação no Telegram.',
      tool: 'Ação',
      effect: 'Efeito',
      expires: 'Este link expira às {time}.',
      approve: 'Aprovar',
      reject: 'Rejeitar',
      doneApproved: 'Aprovado — o resultado foi enviado de volta.',
      doneRejected: 'Rejeitado — o resultado foi enviado de volta.',
      already: 'Esta solicitação já foi tratada em outro lugar.',
      expired: 'Este link expirou. Peça ao bot para enviar um novo.',
      invalid: 'Este link não é válido.',
      failed: 'A decisão não pôde ser entregue. Volte ao chat e tente de novo.',
      used: 'Este link já foi usado.',
      buyIntro: "Compre este plugin aqui — pague uma vez e esta página vira o lugar onde você pode usá-lo de imediato.", /* loopcont3 */
      marketIntro: 'Navegue pelo catálogo e gerencie o que está instalado no seu bot — instalar, desativar e desinstalar acontece aqui.',
      loginToManage: 'Entre para ver seus bots e gerenciar os plugins deles.',
      blockOfficial: 'Aqui só é possível instalar plugins oficiais.',
      blockTier: 'Este plugin é executado como um processo próprio e não pode ser instalado em um bot hospedado.',
      blockHost: 'Este plugin ainda não é compatível com este host.',
      loginBtn: "Entrar", /* loopcont3 */
      checkStatus: "Verificar estado", /* loopcont3 */
      notAvailable: "Este plugin não está mais disponível para compra.", /* loopcont3 */
      goneFree: "Boa notícia — este plugin agora é gratuito. Você pode usá-lo na página de teste dele:", /* loopcont3 */
      useHereNote: "Você tem este plugin — pode usá-lo aqui mesmo nesta página.", /* loopcont3 */
      botKeyNote: "Para usá-lo dentro do seu bot depois de instalar, cole a chave de licença acima nas configurações do plugin.", /* loopcont3 */
      giveAiLink: "Para concluir a instalação no chat, cole este link de download assinado para o assistente:", /* loopcont3 */
      orderFailed: "Não foi possível criar o pedido. Tente novamente.", /* loopcont3 */
      txFailed: "Não foi possível aceitar essa transação. Verifique o hash e tente novamente.", /* loopcont3 */
      errBadMarketAct187: "Ação do mercado de plugins inválida. Nenhum estado de instalação foi alterado; verifique e tente novamente.", /* loop187 */
    },    hosted: {
      title: "Instalar no seu bot hospedado",
      intro: "Escolha um bot para instalar este plugin. Pode desativá-lo ou desinstalá-lo aqui a qualquer momento.",
      notOpen: "A instalação com um clique a partir desta página ainda não está aberta. No chat, o assistente pode instalá-lo por si — basta pedir.",
      noBot: "Ainda não tem um bot hospedado. Crie um primeiro no chat e volte para instalar.",
      createBot: "Abrir o chat",
      botFallback: "O meu bot",
      stateInstalled: "Instalado",
      stateDisabled: "Desativado",
      stateNone: "Não instalado",
      installBtn: "Instalar",
      uninstallBtn: "Desinstalar",
      disableBtn: "Desativar",
      enableBtn: "Ativar",
      transferWarn: "Nota: este plugin está atualmente em {bot}. Instalá-lo aqui move-o para este bot.",
      mineLink: "Plugins dos meus bots",
      mineTitle: "Plugins dos meus bots",
      mineNote: "Estes são os plugins que instalou ou gere a partir desta página. Os que o assistente instalou dentro do chat são geridos no chat e não aparecem aqui.",
      mineEmpty: "Ainda nada por aqui. Instale um plugin a partir da sua página no mercado e ele aparecerá aqui.",
      missingNote: "A estrutura já não tem esta instalação (pode ter sido removida no chat). Desinstale aqui para limpar este registo.",
      entitled: "Licença: ativa",
      notEntitled: "Licença: já não está ativa — as chamadas do bot serão recusadas.",
      errBadBotAct186: "Ação de plugin inválida. Nenhum estado de instalação foi alterado; verifique e tente novamente.",
      msg: {
        installed: "Instalado. O bot já pode usar este plugin.",
        uninstalled: "Desinstalado.",
        disabled: "Desativado para este bot.",
        enabled: "Ativado novamente.",
        failed: "Não foi possível. Tente novamente dentro de momentos.",
        notEntitled: "Este plugin precisa primeiro de uma licença ativa — compre-o acima e depois instale.",
        unavailable: "Este plugin não pode ser instalado num bot hospedado.",
      },
    },

  },
  it: {
    market: {
      title: 'Mercato dei plugin',
      sub: 'Plugin per Bot Work — firmati, con permessi dichiarati e verificati contro questo host prima di poter essere installati.',
      empty: 'Nessun plugin è ancora elencato.',
      by: 'di {publisher}',
      version: 'Versione {v}',
      license: 'Licenza {x}',
      tierL0: "Gira sul server dell'editore",
      tierL1: 'Gira come processo separato',
      needsHost: "Richiede l'host plugin {range} — non ancora compatibile con questo host",
      compatible: 'Compatibile con questo host',
      backToMarket: 'Torna al mercato',
      official: 'Ufficiale',
      free: 'Gratuito',
      submitCta: 'Sviluppatori: inviate il vostro plugin',
      searchPh: 'Cerca plugin per nome o funzione',
      searchNoResults: 'Nessun plugin corrisponde alla ricerca.',
      clearSearch: 'Cancella ricerca',
      hotTitle: 'Popolari',
      newTitle: 'Novità',
      inUseCount: '{n} in uso',
      viewDetails: 'Vedi',
      loginToInstall: 'Accedi per installare',
      createBotFirst: 'Crea un bot per installare',
      installOn: 'Installa su {bot}',
      compatReasons: {
        'manifest-version-unsupported': 'Questo plugin richiede un formato più recente di quello supportato da questo host.',
        'host-range-invalid': 'Questo plugin dichiara un intervallo di versione host illeggibile.',
        'host-version-mismatch': 'Questo plugin richiede un’altra versione dell’host dei plugin.',
        'runtime-tier-unsupported': 'Questo plugin gira in un modo non supportato dai bot ospitati.',
        'capability-unsupported': 'Questo plugin chiede una capacità che i bot ospitati non offrono.',
        'manifest-invalid': 'Il pacchetto di questo plugin non ha superato la convalida.',
        'grant-exceeds-declaration': 'Questo plugin chiede più accesso di quanto dichiara.',
        'plugin-not-in-catalog': 'Questo plugin non è più nel catalogo.',
        'no-signed-bundle': 'Questo plugin non ha un pacchetto firmato da installare.',
      },
      categories: {
        content: 'Contenuti',
        data: 'Dati e quotazioni',
        tools: 'Strumenti',
      },
    },
    detail: {
      permissions: 'Cosa può fare questo plugin',
      permIntro: "L'editore dichiara questi permessi in anticipo. Ciò che non è elencato qui non viene concesso.",
      network: 'Rete',
      networkEmpty: 'Non si connette alla rete.',
      networkNote: 'Può raggiungere solo gli indirizzi elencati qui; tutto il resto è bloccato.',
      secrets: 'Chiavi',
      secretsEmpty: 'Non usa chiavi.',
      secretsNote: 'Le chiavi restano a Bot Work — il plugin non vede mai la chiave stessa.',
      viaProvider: 'inviata al suo endpoint',
      viaHost: 'inviata da Bot Work per suo conto',
      tools: "Strumenti dell'host che può chiedere a Bot Work di eseguire",
      toolsEmpty: 'Non può chiedere a Bot Work di eseguire alcuno strumento.',
      toolsNote: 'Gli strumenti che Bot Work esegue per lui passano comunque dalla tua approvazione.',
      signer: 'Firmato da',
      source: "Pagina dell'editore",
      hostRange: 'Host plugin',
      installNote: "Self-hosted: installa questo plugin dal pacchetto sulla pagina dell'editore; la firma viene verificata durante l'installazione.",
      notFound: 'Questo plugin non è elencato.',
      weblinkFetchNote: 'Questo plugin recupera l\'indirizzo web che gli fornisci — recuperarlo è la sua funzione, ed è dichiarato qui invece che nascosto nell\'elenco dei domini.',
    },
    buy: {
      backToPlugin: 'Torna al plugin',
      bundleLinkBtn: 'Crea un link di download firmato',
      bundleLinkHint: 'Questo link funziona fino a 72 ore e solo finché la tua licenza è attiva. Incollalo nel tuo Bot Work self-hosted per installare tramite link.',
      bundleLinkTitle: 'Il tuo link di download firmato',
      buyBtn: 'Acquista',
      buyPrice: 'Prezzo una tantum: {price}. Tuo per sempre, inclusi i futuri aggiornamenti di questo plugin.',
      buyTitle: 'Acquista {name}',
      cancelOrder: 'Annulla questo ordine',
      cancelNotDone150: "L’ordine non è stato annullato: è invariato. Potrebbe essere già chiuso.",
      orderClosed: 'Questo ordine è chiuso (annullato o scaduto) e non può più essere pagato. Se lo desideri ancora, fai un nuovo ordine dalla pagina del plugin.',
      continuePay: 'Continua al pagamento',
      getFree: 'Questo plugin è gratuito. Il suo pacchetto firmato è qui:',
      getTitle: 'Ottieni questo plugin',
      hostedNote: "L’installazione con un clic è aperta: dopo l’acquisto, installa questo plugin sul tuo bot ospitato direttamente da questa pagina — oppure chiedi all’assistente nella chat. Ricevi anche la licenza e il pacchetto firmato per il tuo Bot Work self-hosted.",
      installSteps: 'Per installare: nel tuo Bot Work self-hosted aggiungi il plugin tramite link e incolla questo indirizzo; la firma viene verificata durante l\'installazione. Dopo un acquisto, incolla anche la tua chiave di licenza nelle impostazioni del plugin.',
      licenseLabel: 'La tua chiave di licenza (incollala nelle impostazioni del plugin):',
      loginToBuy: 'Accedi per acquistare questo plugin.',
      noChain: 'Al momento non è configurato alcun indirizzo di pagamento crypto; puoi pagare con Stars, una carta bancaria o cripto-asset.',
      openBot: 'Apri il bot per pagare',
      ownedTitle: 'Possiedi questo plugin',
      paidDone: 'Pagamento confermato — la tua chiave di licenza è nella pagina del plugin.',
      payAddress: 'Indirizzo',
      payAmount: 'Importo esatto (valore in USD)',
      payChainHint: 'Invia l\'importo esatto all\'indirizzo qui sotto, poi invia l\'hash della tua transazione. Una persona del nostro team lo conferma.',
      payClaimed: 'Transazione inviata — in attesa di conferma.',
      payCrypto: 'Paga con criptovaluta',
      payCryptoHint: 'Completi il pagamento sulla pagina di pagamento in criptovaluta. Quando il pagamento arriva, questa pagina si aggiorna automaticamente.',
      payMemo: 'Memo',
      payStars: 'Paga con Telegram Stars',
      payStarsHint: 'Questo ordine costa {stars} Stars. Paga dentro il bot Telegram:',
      payTitle: 'Pagamento',
      payWaiting: 'Dopo aver pagato, torna qui — questa pagina si aggiorna appena arriva il pagamento.',
      pendingOrder: 'Hai un ordine aperto ({no}).',
      txLabel: 'Hash della transazione',
      txSubmit: 'Invia transazione',
    },
    submit: {
      aiLabel: 'Prima revisione IA',
      bundleLabel: 'JSON del pacchetto plugin ({manifest, signature})',
      bundleUrlLabel: '…o un indirizzo https pubblico del pacchetto',
      contactLabel: 'Contatto (email o Telegram)',
      errors: {
        bundle_fetch_failed: 'Impossibile recuperare l\'indirizzo del pacchetto.',
        bundle_missing_or_too_large: 'Il pacchetto manca o supera i 256 KB.',
        bundle_no_manifest: 'Il pacchetto non ha un oggetto manifest.',
        bundle_not_json: 'Il pacchetto non è JSON valido.',
        daily_limit: 'Limite giornaliero di invii raggiunto.',
        pubkey_required: 'È richiesta una chiave pubblica PEM.',
        publisher_and_contact_required: 'Nome dell\'editore e contatto sono obbligatori.',
        bad_fields168: "Nome dell'editore non valido (fino a 120 caratteri), contatto (fino a 200) o indirizzo del bundle (fino a 500), oppure sono stati forniti sia il JSON del bundle sia un indirizzo. Nessun plugin è stato inviato; accorciali o forniscine uno solo e riprova.",
        bad_fields169: "JSON del bundle o chiave pubblica non validi. Nessun plugin è stato inviato; incollali come testo semplice e riprova.",
        publisher_mismatch: 'Il nome dell\'editore deve corrispondere al publisher del manifesto.',
        too_fast: 'Attendi un minuto tra un invio e l\'altro.',
        too_many_pending: 'Hai già 5 invii in revisione.',
        unknown: "Qualcosa è andato storto con questo invio. Controlla il pacchetto del plugin e riprova.", /* loopcont3 */
      },
      humanNoteLabel: 'Nota del revisore',
      intro: 'I plugin di terze parti sono elencati gratuitamente in questa prima fase. Ogni invio passa uno screening automatico, una prima revisione IA e una revisione finale umana — l\'IA non può mai pubblicare da sola.',
      mineEmpty: 'Non hai ancora inviato nulla.',
      mineLink: 'I miei invii',
      mineTitle: 'I miei invii',
      resubmitNotDone150: "Il reinvio non è stato accettato: questa sottomissione non è in attesa di correzioni o non è tua.",
      pubkeyLabel: 'La tua chiave pubblica Ed25519 (PEM) usata per firmare il pacchetto',
      publisherLabel: 'Nome dell\'editore (deve corrispondere al manifesto)',
      resubmitBtn: 'Reinvia con correzioni',
      status: {
        changes_requested: 'Modifiche richieste',
        pending_review: 'In revisione',
        published: 'Pubblicato',
        rejected: 'Rifiutato',
        screening_failed: 'Screening fallito — correggi i problemi elencati e reinvia',
      },
      statusLabel: 'Stato',
      statusUnknown: "Stato sconosciuto", /* loopcont3 */
      screenKeys: {
        compat: "Compatibilità", /* loopcont3 */
        disclosure: "Divulgazione", /* loopcont3 */
        endpoint: "Raggiungibilità dell'endpoint", /* loopcont3 */
        endpoint_coverage: "Copertura degli endpoint", /* loopcont3 */
        ownership: "Proprietà", /* loopcont3 */
        shape: "Forma del manifest", /* loopcont3 */
        signature: "Firma", /* loopcont3 */
      },
      submitBtn: 'Invia per la revisione',
      title: 'Invia un plugin',
    },
    use: {
      useTitle: "Usa {name}", /* loopcont3 */
      useIntro: "Esegui questo plugin qui nel browser, senza installare nulla. Dopo averlo installato nel tuo Bot Work self-hosted, gli stessi strumenti funzioneranno anche lì.", /* loopcont3 */
      useNow: "Usa ora", /* loopcont3 */
      loginToUse: "Accedi per usarlo", /* loopcont3 */
      buyNow: "Acquista {price}", /* loopcont3 */
      copyKey: "Copia", /* loopcont3 */
      needBuyT: "Questo è un plugin a pagamento", /* loopcont3 */
      needBuy: "Non hai ancora acquistato questo plugin. Acquistalo una volta e potrai usarlo qui e nel tuo Bot Work self-hosted.", /* loopcont3 */
      runBtn: "Esegui", /* loopcont3 */
      resultT: "Risultato", /* loopcont3 */
      rateLimited: "Troppe esecuzioni di fila — aspetta un minuto e riprova.", /* loopcont3 */
      fieldRequired: "Compila: {field}", /* loopcont3 */
      fieldInvalid: "Quel valore non è valido per: {field}", /* loopcont3 */
      errTool: "Quello strumento non è disponibile.", /* loopcont3 */
      chatCtaBtn: "Apri la chat e usa {name}", /* loopcont3 */
      chatCtaNote: "Nella chat, l’assistente chiama per te gli strumenti di questo plugin: basta dire cosa ti serve. Puoi anche installarlo sul tuo bot ospitato dalla pagina di mercato di questo plugin, oppure installare il pacchetto firmato nel tuo Bot Work self-hosted.",
      chatCtaTitle: "Usalo nella chat", /* loopcont3 */
      chatPrefill: "Usa {name}: ", /* loopcont3 */
      manualTitle: "Eseguilo manualmente", /* loopcont3 */
      toolGeneric: "Strumento del plugin", /* loopcont3 */
      errs: {
        algorithm: "L'algoritmo deve essere SHA-256, SHA-1 o MD5.", /* loopcont3 */
        amountInvalid: "Quell'importo non è valido.", /* loopcont3 */
        cannotConvertP: "Quelle due unità non possono essere convertite l'una nell'altra: ", /* loopcont3 */
        codec: "Il codec deve essere uno tra: codifica Base64, decodifica Base64, codifica URL, decodifica URL.", /* loopcont3 */
        contentRange: "Il contenuto deve essere tra 1 e 1000 caratteri.", /* loopcont3 */
        countRange: "La quantità deve essere un intero tra 1 e 20.", /* loopcont3 */
        currencyCode: "Quel codice valuta non è valido.", /* loopcont3 */
        internal: "Qualcosa è andato storto dentro il plugin. Riprova.", /* loopcont3 */
        invalidBase64: "Quello non è un input Base64 valido.", /* loopcont3 */
        langList: "Impossibile caricare l'elenco delle lingue.", /* loopcont3 */
        marketDown: "La fonte dei dati di mercato non è disponibile ora — riprova più tardi.", /* loopcont3 */
        modeCase: "Lo stile deve essere uno tra: upper, lower, title, camel, snake, kebab.", /* loopcont3 */
        modeJson: "L'azione deve essere: format, minify o validate.", /* loopcont3 */
        noPreview: "Nessuna informazione di anteprima trovata in quella pagina.", /* loopcont3 */
        noPrice: "Nessun prezzo disponibile per quella coppia su Kraken.", /* loopcont3 */
        pairInvalid: "Quella coppia non sembra corretta — prova qualcosa come BTC/USD.", /* loopcont3 */
        qrDown: "Il servizio QR code non è disponibile ora — riprova più tardi.", /* loopcont3 */
        qrStore: "Impossibile salvare il QR code.", /* loopcont3 */
        rateMissing: "Nessun tasso disponibile per quelle valute.", /* loopcont3 */
        shortAlloc: "Impossibile assegnare un codice breve — riprova.", /* loopcont3 */
        shortCreate: "Impossibile creare il link breve.", /* loopcont3 */
        shortMissing: "Quel link breve non è stato trovato.", /* loopcont3 */
        sourceLang: "Quel codice lingua di origine non è valido.", /* loopcont3 */
        targetLang: "Quel codice lingua di destinazione non è valido.", /* loopcont3 */
        textRequired: "Inserisci il testo.", /* loopcont3 */
        textString: "Il testo deve essere una stringa.", /* loopcont3 */
        textTooLong: "Il testo è troppo lungo (massimo 5000 caratteri).", /* loopcont3 */
        translateDown: "I servizi di traduzione non sono disponibili ora — riprova più tardi.", /* loopcont3 */
        unavailable: "Questo strumento non è disponibile ora.", /* loopcont3 */
        unitsKnown: "Sia l'unità di origine sia quella di destinazione devono essere unità note.", /* loopcont3 */
        unknownToolP: "Strumento sconosciuto: ", /* loopcont3 */
        unknownUnitP: "Unità sconosciuta: ", /* loopcont3 */
        urlEmpty: "Inserisci un indirizzo web.", /* loopcont3 */
        urlInvalid: "Quell'indirizzo web non è valido.", /* loopcont3 */
        urlRequired: "Inserisci un indirizzo web.", /* loopcont3 */
        urlScheme: "Sono consentiti solo indirizzi http(s).", /* loopcont3 */
        valueEmpty: "Inserisci un valore.", /* loopcont3 */
        valueNumber: "Il valore deve essere un numero.", /* loopcont3 */
        valueParse: "Quel valore non è un timestamp o una data riconoscibile.", /* loopcont3 */
        valueRange: "Quel valore è fuori intervallo per un timestamp.", /* loopcont3 */
      },
    },
    component: {
      title: 'Approvazione richiesta',
      intro: 'liubose ti sta chiedendo un’approvazione in Telegram.',
      tool: 'Azione',
      effect: 'Effetto',
      expires: 'Questo link scade alle {time}.',
      approve: 'Approva',
      reject: 'Rifiuta',
      doneApproved: 'Approvato — il risultato è stato rimandato.',
      doneRejected: 'Rifiutato — il risultato è stato rimandato.',
      already: 'Questa richiesta è già stata gestita altrove.',
      expired: 'Questo link è scaduto. Chiedi al bot di inviartene uno nuovo.',
      invalid: 'Questo link non è valido.',
      failed: 'Non è stato possibile recapitare la decisione. Torna nella chat e riprova.',
      used: 'Questo link è già stato usato.',
      buyIntro: "Acquista questo plugin qui — paga una volta e questa pagina diventa il posto dove puoi usarlo subito.", /* loopcont3 */
      marketIntro: 'Sfoglia il catalogo e gestisci ciò che è installato sul tuo bot: installazione, disattivazione e disinstallazione avvengono qui.',
      loginToManage: 'Accedi per vedere i tuoi bot e gestire i loro plugin.',
      blockOfficial: 'Qui si possono installare solo plugin ufficiali.',
      blockTier: 'Questo plugin viene eseguito come processo separato e non può essere installato su un bot ospitato.',
      blockHost: 'Questo plugin non è ancora compatibile con questo host.',
      loginBtn: "Accedi", /* loopcont3 */
      checkStatus: "Controlla stato", /* loopcont3 */
      notAvailable: "Questo plugin non è più disponibile per l'acquisto.", /* loopcont3 */
      goneFree: "Buone notizie — questo plugin ora è gratuito. Puoi usarlo nella sua pagina di prova:", /* loopcont3 */
      useHereNote: "Possiedi questo plugin — puoi usarlo proprio qui su questa pagina.", /* loopcont3 */
      botKeyNote: "Per usarlo dentro il tuo bot dopo l'installazione, incolla la chiave di licenza qui sopra nelle impostazioni del plugin.", /* loopcont3 */
      giveAiLink: "Per completare l'installazione nella chat, incolla questo link di download firmato all'assistente:", /* loopcont3 */
      orderFailed: "Impossibile creare l'ordine. Riprova.", /* loopcont3 */
      txFailed: "Impossibile accettare quella transazione. Controlla l'hash e riprova.", /* loopcont3 */
      errBadMarketAct187: "Azione del mercato dei plugin non valida. Nessuno stato di installazione è stato modificato; controlla e riprova.", /* loop187 */
    },    hosted: {
      title: "Installa sul tuo bot ospitato",
      intro: "Scegli un bot su cui installare questo plugin. Puoi disattivarlo o disinstallarlo qui in qualsiasi momento.",
      notOpen: "L’installazione con un clic da questa pagina non è ancora aperta. Nella chat, l’assistente può installarlo per te: basta chiedere.",
      noBot: "Non hai ancora un bot ospitato. Creane uno prima nella chat, poi torna a installare.",
      createBot: "Apri la chat",
      botFallback: "Il mio bot",
      stateInstalled: "Installato",
      stateDisabled: "Disattivato",
      stateNone: "Non installato",
      installBtn: "Installa",
      uninstallBtn: "Disinstalla",
      disableBtn: "Disattiva",
      enableBtn: "Attiva",
      transferWarn: "Nota: questo plugin è attualmente su {bot}. Installandolo qui lo sposti su questo bot.",
      mineLink: "Plugin dei miei bot",
      mineTitle: "Plugin dei miei bot",
      mineNote: "Questi sono i plugin che hai installato o che gestisci da questa pagina. Quelli installati dall’assistente nella chat si gestiscono nella chat e non compaiono qui.",
      mineEmpty: "Ancora niente qui. Installa un plugin dalla sua pagina del mercato e apparirà qui.",
      missingNote: "Il framework non ha più questa installazione (potrebbe essere stata rimossa nella chat). Disinstalla qui per eliminare questa voce.",
      entitled: "Licenza: attiva",
      notEntitled: "Licenza: non più attiva — le chiamate del bot verranno rifiutate.",
      errBadBotAct186: "Azione del plugin non valida. Nessuno stato di installazione è stato modificato; controlla e riprova.",
      msg: {
        installed: "Installato. Il bot ora può usare questo plugin.",
        uninstalled: "Disinstallato.",
        disabled: "Disattivato per questo bot.",
        enabled: "Riattivato.",
        failed: "Non è andata a buon fine. Riprova tra poco.",
        notEntitled: "Questo plugin richiede prima una licenza attiva: acquistalo qui sopra, poi installalo.",
        unavailable: "Questo plugin non può essere installato su un bot ospitato.",
      },
    },

  },
  ar: {
    market: {
      title: 'سوق الإضافات',
      sub: 'إضافات Bot Work — موقّعة، ومصرّح بأذوناتها، ويتم التحقق من توافقها مع هذا المضيف قبل تثبيتها.',
      empty: 'لا توجد إضافات مدرجة بعد.',
      by: 'من {publisher}',
      version: 'الإصدار {v}',
      license: 'الترخيص {x}',
      tierL0: 'يعمل على خادم الناشر نفسه',
      tierL1: 'يعمل كعملية منفصلة خاصة به',
      needsHost: 'يتطلب مضيف إضافات {range} — غير متوافق مع هذا المضيف بعد',
      compatible: 'متوافق مع هذا المضيف',
      backToMarket: 'عودة إلى السوق',
      official: 'رسمي',
      free: 'مجاني',
      submitCta: 'للمطورين: أرسلوا إضافتكم الخاصة',
      searchPh: 'ابحث عن الإضافات بالاسم أو الوظيفة',
      searchNoResults: 'لا توجد إضافات تطابق بحثك.',
      clearSearch: 'مسح البحث',
      hotTitle: 'الأكثر استخدامًا',
      newTitle: 'أُضيفت حديثًا',
      inUseCount: '{n} قيد الاستخدام',
      viewDetails: 'عرض',
      loginToInstall: 'سجّل الدخول للتثبيت',
      createBotFirst: 'أنشئ بوتًا للتثبيت',
      installOn: 'التثبيت على {bot}',
      compatReasons: {
        'manifest-version-unsupported': 'تحتاج هذه الإضافة إلى صيغة أحدث مما يدعمه هذا المضيف.',
        'host-range-invalid': 'تعلن هذه الإضافة نطاق إصدار مضيف لا يمكن قراءته.',
        'host-version-mismatch': 'تحتاج هذه الإضافة إلى إصدار مختلف من مضيف الإضافات.',
        'runtime-tier-unsupported': 'تعمل هذه الإضافة بوضع لا تدعمه البوتات المستضافة.',
        'capability-unsupported': 'تطلب هذه الإضافة قدرة لا توفرها البوتات المستضافة.',
        'manifest-invalid': 'لم تجتز حزمة هذه الإضافة التحقق.',
        'grant-exceeds-declaration': 'تطلب هذه الإضافة وصولًا أكثر مما تعلنه.',
        'plugin-not-in-catalog': 'لم تعد هذه الإضافة في الكتالوج.',
        'no-signed-bundle': 'ليس لهذه الإضافة حزمة موقعة للتثبيت.',
      },
      categories: {
        content: 'المحتوى',
        data: 'البيانات والأسعار',
        tools: 'الأدوات',
      },
    },
    detail: {
      permissions: 'ما الذي يمكن لهذه الإضافة فعله',
      permIntro: 'يصرّح الناشر بهذه الأذونات مسبقًا. وأي شيء غير مذكور هنا لا يُمنح.',
      network: 'الشبكة',
      networkEmpty: 'لا يتصل بالشبكة.',
      networkNote: 'يمكنه الوصول فقط إلى العناوين المذكورة هنا؛ وكل ما عداها محظور.',
      secrets: 'المفاتيح',
      secretsEmpty: 'لا يستخدم أي مفاتيح.',
      secretsNote: 'تبقى المفاتيح لدى Bot Work — فالإضافة لا ترى المفتاح نفسه أبدًا.',
      viaProvider: 'تُرسل إلى نقطته الطرفية الخاصة',
      viaHost: 'يُرسلها Bot Work نيابة عنه',
      tools: 'أدوات المضيف التي يمكنه طلب تشغيلها من Bot Work',
      toolsEmpty: 'لا يمكنه طلب تشغيل أي أداة من Bot Work.',
      toolsNote: 'الأدوات التي يشغّلها Bot Work نيابة عنه تمرّ أيضًا بموافقتك.',
      signer: 'وقّعها',
      source: 'صفحة الناشر',
      hostRange: 'مضيف الإضافات',
      installNote: 'الاستضافة الذاتية: ثبّت هذه الإضافة من الحزمة الموجودة في صفحة الناشر؛ ويتم التحقق من التوقيع أثناء التثبيت.',
      notFound: 'هذه الإضافة غير مدرجة.',
      weblinkFetchNote: 'تجلب هذه الإضافة عنوان الويب الذي تعطيها إياه — الجلب هو وظيفتها، وهو مُفصح عنه هنا بدلاً من إخفائه في قائمة النطاقات.',
    },
    buy: {
      backToPlugin: 'عودة إلى الإضافة',
      bundleLinkBtn: 'إنشاء رابط تنزيل موقّع',
      bundleLinkHint: 'يعمل هذا الرابط حتى 72 ساعة وفقط بينما ترخيصك نشط. الصقه في Bot Work المستضاف ذاتيًا لديك للتثبيت عبر الرابط.',
      bundleLinkTitle: 'رابط التنزيل الموقّع الخاص بك',
      buyBtn: 'شراء',
      buyPrice: 'سعر لمرة واحدة: {price}. لك للأبد، بما في ذلك تحديثات هذه الإضافة المستقبلية.',
      buyTitle: 'شراء {name}',
      cancelOrder: 'إلغاء هذا الطلب',
      cancelNotDone150: "لم يتم إلغاء الطلب — لم يتغير. ربما أُغلق بالفعل.",
      orderClosed: 'هذا الطلب مغلق (ملغي أو منتهٍ) ولا يمكن دفعه بعد الآن. أنشئ طلبًا جديدًا من صفحة الإضافة إذا كنت ما زلت تريده.',
      continuePay: 'متابعة الدفع',
      getFree: 'هذه الإضافة مجانية. حزمتها الموقّعة موجودة في:',
      getTitle: 'احصل على هذه الإضافة',
      hostedNote: "التثبيت بنقرة واحدة مفتوح الآن: بعد الشراء، ثبّت هذا المكوّن على البوت المستضاف مباشرة من هذه الصفحة — أو اطلب من المساعد في المحادثة. وتحصل أيضًا على الترخيص والحزمة الموقّعة لبوت Bot Work المستضاف ذاتيًا.",
      installSteps: 'للتثبيت: في Bot Work المستضاف ذاتيًا لديك، أضف الإضافة عبر رابط والصق هذا العنوان؛ يتم التحقق من التوقيع أثناء التثبيت. بعد الشراء، الصق أيضًا مفتاح الترخيص في إعدادات الإضافة.',
      licenseLabel: 'مفتاح الترخيص الخاص بك (الصقه في إعدادات الإضافة):',
      loginToBuy: 'سجّل الدخول لشراء هذه الإضافة.',
      noChain: 'لم يُضبط أي عنوان دفع بالعملات المشفرة بعد؛ يمكنك الدفع بـ Stars أو ببطاقة مصرفية أو بأصول مشفرة.',
      openBot: 'افتح البوت للدفع',
      ownedTitle: 'أنت تملك هذه الإضافة',
      paidDone: 'تم تأكيد الدفع — مفتاح الترخيص موجود في صفحة الإضافة.',
      payAddress: 'العنوان',
      payAmount: 'المبلغ الدقيق (بقيمة USD)',
      payChainHint: 'أرسل المبلغ الدقيق إلى العنوان أدناه، ثم أرسل تجزئة معاملتك. سيؤكدها شخص من فريقنا.',
      payClaimed: 'تم إرسال المعاملة — بانتظار التأكيد.',
      payCrypto: 'ادفع بالعملات المشفرة',
      payCryptoHint: 'تُكمل الدفع في صفحة الدفع بالعملات المشفرة. وعند وصول الدفع، ستتحدث هذه الصفحة تلقائيًا.',
      payMemo: 'المذكرة',
      payStars: 'ادفع بـ Telegram Stars',
      payStarsHint: 'يكلف هذا الطلب {stars} Stars. ادفع داخل بوت Telegram:',
      payTitle: 'الدفع',
      payWaiting: 'بعد الدفع، عد إلى هنا — ستتحدث هذه الصفحة بمجرد وصول الدفعة.',
      pendingOrder: 'لديك طلب مفتوح ({no}).',
      txLabel: 'تجزئة المعاملة',
      txSubmit: 'إرسال المعاملة',
    },
    submit: {
      aiLabel: 'المراجعة الأولى بالذكاء الاصطناعي',
      bundleLabel: 'JSON حزمة الإضافة ({manifest, signature})',
      bundleUrlLabel: '…أو عنوان https عام للحزمة',
      contactLabel: 'جهة الاتصال (بريد إلكتروني أو Telegram)',
      errors: {
        bundle_fetch_failed: 'تعذّر جلب عنوان الحزمة.',
        bundle_missing_or_too_large: 'الحزمة مفقودة أو أكبر من 256 KB.',
        bundle_no_manifest: 'لا تحتوي الحزمة على كائن manifest.',
        bundle_not_json: 'الحزمة ليست JSON صالحًا.',
        daily_limit: 'تم بلوغ حد الإرسال اليومي.',
        pubkey_required: 'يلزم مفتاح عام بصيغة PEM.',
        publisher_and_contact_required: 'اسم الناشر وجهة الاتصال مطلوبان.',
        bad_fields168: "اسم الناشر غير صالح (حتى 120 حرفًا) أو جهة الاتصال (حتى 200) أو عنوان الحزمة (حتى 500)، أو تم تقديم JSON الحزمة وعنوانها معًا. لم يُرسل أي ملحق؛ اختصرها أو قدّم واحدًا فقط ثم حاول مرة أخرى.",
        bad_fields169: "JSON الحزمة أو المفتاح العام غير صالح. لم يُرسل أي ملحق؛ الصقهما كنص عادي ثم حاول مرة أخرى.",
        publisher_mismatch: 'يجب أن يطابق اسم الناشر حقل publisher في البيان.',
        too_fast: 'انتظر دقيقة بين عمليات الإرسال.',
        too_many_pending: 'لديك بالفعل 5 عمليات إرسال قيد المراجعة.',
        unknown: "حدث خطأ في هذا الإرسال. تحقق من حزمة الإضافة وحاول مرة أخرى.", /* loopcont3 */
      },
      humanNoteLabel: 'ملاحظة المراجع',
      intro: 'تُدرج إضافات الطرف الثالث مجانًا في هذه المرحلة الأولى. تمر كل عملية إرسال بفحص آلي ومراجعة أولى بالذكاء الاصطناعي ومراجعة نهائية بشرية — لا يمكن للذكاء الاصطناعي أن ينشر وحده أبدًا.',
      mineEmpty: 'لم ترسل أي شيء بعد.',
      mineLink: 'عمليات الإرسال الخاصة بي',
      mineTitle: 'عمليات الإرسال الخاصة بي',
      resubmitNotDone150: "لم يتم قبول إعادة الإرسال — هذا الإرسال لا ينتظر إصلاحات أو ليس إرسالك.",
      pubkeyLabel: 'مفتاح Ed25519 العام الخاص بك (PEM) المستخدم لتوقيع الحزمة',
      publisherLabel: 'اسم الناشر (يجب أن يطابق البيان)',
      resubmitBtn: 'إعادة الإرسال مع الإصلاحات',
      status: {
        changes_requested: 'طُلبت تغييرات',
        pending_review: 'قيد المراجعة',
        published: 'منشور',
        rejected: 'مرفوض',
        screening_failed: 'فشل الفحص — أصلح المشكلات المدرجة وأعد الإرسال',
      },
      statusLabel: 'الحالة',
      statusUnknown: "حالة غير معروفة", /* loopcont3 */
      screenKeys: {
        compat: "التوافق", /* loopcont3 */
        disclosure: "الإفصاح", /* loopcont3 */
        endpoint: "قابلية الوصول إلى نقطة النهاية", /* loopcont3 */
        endpoint_coverage: "تغطية نقاط النهاية", /* loopcont3 */
        ownership: "الملكية", /* loopcont3 */
        shape: "بنية البيان", /* loopcont3 */
        signature: "التوقيع", /* loopcont3 */
      },
      submitBtn: 'إرسال للمراجعة',
      title: 'إرسال إضافة',
    },
    use: {
      useTitle: "استخدام {name}", /* loopcont3 */
      useIntro: "شغّل هذه الإضافة هنا في متصفحك دون تثبيت. بعد تثبيتها في Bot Work المستضاف ذاتيًا، ستعمل الأدوات نفسها هناك أيضًا.", /* loopcont3 */
      useNow: "استخدم الآن", /* loopcont3 */
      loginToUse: "سجّل الدخول للاستخدام", /* loopcont3 */
      buyNow: "شراء {price}", /* loopcont3 */
      copyKey: "نسخ", /* loopcont3 */
      needBuyT: "هذه إضافة مدفوعة", /* loopcont3 */
      needBuy: "لم تشترِ هذه الإضافة بعد. اشترها مرة واحدة وستتمكن من استخدامها هنا وفي Bot Work المستضاف ذاتيًا.", /* loopcont3 */
      runBtn: "تشغيل", /* loopcont3 */
      resultT: "النتيجة", /* loopcont3 */
      rateLimited: "عمليات تشغيل كثيرة متتالية — انتظر دقيقة وحاول مرة أخرى.", /* loopcont3 */
      fieldRequired: "يرجى ملء: {field}", /* loopcont3 */
      fieldInvalid: "هذه القيمة غير صالحة لـ: {field}", /* loopcont3 */
      errTool: "هذه الأداة غير متاحة.", /* loopcont3 */
      chatCtaBtn: "فتح المحادثة واستخدام {name}", /* loopcont3 */
      chatCtaNote: "في المحادثة، يستدعي المساعد أدوات هذا المكوّن نيابة عنك — فقط قل ما تحتاجه. يمكنك أيضًا تثبيته على البوت المستضاف من صفحة هذا المكوّن في السوق، أو تثبيت الحزمة الموقّعة في Bot Work المستضاف ذاتيًا.",
      chatCtaTitle: "استخدامها في المحادثة", /* loopcont3 */
      chatPrefill: "استخدام {name}: ", /* loopcont3 */
      manualTitle: "تشغيلها يدويًا", /* loopcont3 */
      toolGeneric: "أداة الإضافة", /* loopcont3 */
      errs: {
        algorithm: "يجب أن تكون الخوارزمية SHA-256 أو SHA-1 أو MD5.", /* loopcont3 */
        amountInvalid: "هذا المبلغ غير صالح.", /* loopcont3 */
        cannotConvertP: "لا يمكن تحويل هاتين الوحدتين إحداهما إلى الأخرى: ", /* loopcont3 */
        codec: "يجب أن يكون الترميز أحد: ترميز Base64، فك Base64، ترميز URL، فك URL.", /* loopcont3 */
        contentRange: "يجب أن يكون المحتوى بين 1 و1000 حرف.", /* loopcont3 */
        countRange: "يجب أن يكون العدد عددًا صحيحًا بين 1 و20.", /* loopcont3 */
        currencyCode: "رمز العملة هذا غير صالح.", /* loopcont3 */
        internal: "حدث خطأ داخل الإضافة. حاول مرة أخرى.", /* loopcont3 */
        invalidBase64: "هذا ليس إدخال Base64 صالحًا.", /* loopcont3 */
        langList: "تعذر تحميل قائمة اللغات.", /* loopcont3 */
        marketDown: "مصدر بيانات السوق غير متاح الآن — حاول لاحقًا.", /* loopcont3 */
        modeCase: "يجب أن يكون النمط أحد: upper أو lower أو title أو camel أو snake أو kebab.", /* loopcont3 */
        modeJson: "يجب أن يكون الإجراء: format أو minify أو validate.", /* loopcont3 */
        noPreview: "لم يتم العثور على معلومات معاينة في تلك الصفحة.", /* loopcont3 */
        noPrice: "لا يوجد سعر لهذا الزوج على Kraken.", /* loopcont3 */
        pairInvalid: "يبدو هذا الزوج غير صحيح — جرّب شيئًا مثل BTC/USD.", /* loopcont3 */
        qrDown: "خدمة رمز QR غير متاحة الآن — حاول لاحقًا.", /* loopcont3 */
        qrStore: "تعذر حفظ رمز QR.", /* loopcont3 */
        rateMissing: "لا يوجد سعر صرف لهاتين العملتين.", /* loopcont3 */
        shortAlloc: "تعذر تخصيص رمز قصير — حاول مرة أخرى.", /* loopcont3 */
        shortCreate: "تعذر إنشاء الرابط القصير.", /* loopcont3 */
        shortMissing: "لم يتم العثور على هذا الرابط القصير.", /* loopcont3 */
        sourceLang: "رمز لغة المصدر هذا غير صالح.", /* loopcont3 */
        targetLang: "رمز لغة الهدف هذا غير صالح.", /* loopcont3 */
        textRequired: "يرجى إدخال النص.", /* loopcont3 */
        textString: "يجب أن يكون النص سلسلة.", /* loopcont3 */
        textTooLong: "النص طويل جدًا (5000 حرف كحد أقصى).", /* loopcont3 */
        translateDown: "خدمات الترجمة غير متاحة الآن — حاول لاحقًا.", /* loopcont3 */
        unavailable: "هذه الأداة غير متاحة الآن.", /* loopcont3 */
        unitsKnown: "يجب أن تكون وحدة المصدر ووحدة الهدف كلتاهما وحدتين معروفتين.", /* loopcont3 */
        unknownToolP: "أداة غير معروفة: ", /* loopcont3 */
        unknownUnitP: "وحدة غير معروفة: ", /* loopcont3 */
        urlEmpty: "يرجى إدخال عنوان ويب.", /* loopcont3 */
        urlInvalid: "عنوان الويب هذا غير صالح.", /* loopcont3 */
        urlRequired: "يرجى إدخال عنوان ويب.", /* loopcont3 */
        urlScheme: "يُسمح بعناوين http(s) فقط.", /* loopcont3 */
        valueEmpty: "يرجى إدخال قيمة.", /* loopcont3 */
        valueNumber: "يجب أن تكون القيمة رقمًا.", /* loopcont3 */
        valueParse: "هذه القيمة ليست طابعًا زمنيًا أو تاريخًا يمكن التعرف عليه.", /* loopcont3 */
        valueRange: "هذه القيمة خارج نطاق الطابع الزمني.", /* loopcont3 */
      },
    },
    component: {
      title: 'طلب موافقة',
      intro: 'يطلب liubose موافقتك في Telegram.',
      tool: 'الإجراء',
      effect: 'الأثر',
      expires: 'تنتهي صلاحية هذا الرابط في {time}.',
      approve: 'موافقة',
      reject: 'رفض',
      doneApproved: 'تمت الموافقة — وتم إرسال النتيجة.',
      doneRejected: 'تم الرفض — وتم إرسال النتيجة.',
      already: 'تمت معالجة هذا الطلب في مكان آخر.',
      expired: 'انتهت صلاحية هذا الرابط. اطلب من البوت إرسال رابط جديد.',
      invalid: 'هذا الرابط غير صالح.',
      failed: 'تعذّر تسليم القرار. ارجع إلى المحادثة وحاول مرة أخرى.',
      used: 'تم استخدام هذا الرابط من قبل.',
      buyIntro: "اشترِ هذه الإضافة هنا — ادفع مرة واحدة وتصبح هذه الصفحة المكان الذي يمكنك استخدامها فيه فورًا.", /* loopcont3 */
      marketIntro: 'تصفح الكتالوج وأدر ما هو مثبت على البوت الخاص بك — التثبيت والتعطيل وإلغاء التثبيت تتم هنا.',
      loginToManage: 'سجّل الدخول لرؤية البوتات الخاصة بك وإدارة إضافاتها.',
      blockOfficial: 'لا يمكن تثبيت سوى الإضافات الرسمية هنا.',
      blockTier: 'تعمل هذه الإضافة كعملية مستقلة ولا يمكن تثبيتها على بوت مستضاف.',
      blockHost: 'هذه الإضافة غير متوافقة مع هذا المضيف بعد.',
      loginBtn: "تسجيل الدخول", /* loopcont3 */
      checkStatus: "التحقق من الحالة", /* loopcont3 */
      notAvailable: "لم تعد هذه الإضافة متاحة للشراء.", /* loopcont3 */
      goneFree: "خبر سار — هذه الإضافة مجانية الآن. يمكنك استخدامها في صفحة التجربة الخاصة بها:", /* loopcont3 */
      useHereNote: "أنت تملك هذه الإضافة — يمكنك استخدامها هنا في هذه الصفحة.", /* loopcont3 */
      botKeyNote: "لاستخدامها داخل البوت بعد التثبيت، الصق مفتاح الترخيص أعلاه في إعدادات الإضافة.", /* loopcont3 */
      giveAiLink: "لإكمال التثبيت في المحادثة، الصق رابط التنزيل الموقّع هذا للمساعد:", /* loopcont3 */
      orderFailed: "تعذر إنشاء الطلب. حاول مرة أخرى.", /* loopcont3 */
      txFailed: "تعذر قبول هذه المعاملة. تحقق من التجزئة وحاول مرة أخرى.", /* loopcont3 */
      errBadMarketAct187: "إجراء سوق الإضافات غير صالح. لم يتم تغيير أي حالة تثبيت؛ تحقق وحاول مرة أخرى.", /* loop187 */
    },    hosted: {
      title: "التثبيت على البوت المستضاف",
      intro: "اختر بوتًا لتثبيت هذا المكوّن. يمكنك تعطيله أو إلغاء تثبيته من هنا في أي وقت.",
      notOpen: "التثبيت بنقرة واحدة من هذه الصفحة غير مفتوح بعد. في المحادثة، يمكن للمساعد تثبيته لك — فقط اطلب ذلك.",
      noBot: "ليس لديك بوت مستضاف بعد. أنشئ واحدًا أولًا في المحادثة، ثم عد للتثبيت.",
      createBot: "فتح المحادثة",
      botFallback: "البوت الخاص بي",
      stateInstalled: "مثبّت",
      stateDisabled: "معطّل",
      stateNone: "غير مثبّت",
      installBtn: "تثبيت",
      uninstallBtn: "إلغاء التثبيت",
      disableBtn: "تعطيل",
      enableBtn: "تفعيل",
      transferWarn: "تنبيه: هذا المكوّن موجود حاليًا على {bot}. تثبيته هنا ينقله إلى هذا البوت.",
      mineLink: "مكوّنات بوتاتي",
      mineTitle: "مكوّنات بوتاتي",
      mineNote: "هذه هي المكوّنات التي ثبّتها أو تديرها من هذه الصفحة. المكوّنات التي ثبّتها المساعد داخل المحادثة تُدار في المحادثة ولا تظهر هنا.",
      mineEmpty: "لا شيء هنا بعد. ثبّت مكوّنًا من صفحته في السوق وسيظهر هنا.",
      missingNote: "لم تعد هذه التثبيتة موجودة لدى الإطار (ربما أُزيلت في المحادثة). ألغِ التثبيت هنا لمسح هذا السجل.",
      entitled: "الترخيص: نشط",
      notEntitled: "الترخيص: لم يعد نشطًا — ستُرفض مكالمات البوت.",
      errBadBotAct186: "إجراء إضافة غير صالح. لم يتم تغيير أي حالة تثبيت؛ تحقق وحاول مرة أخرى.",
      msg: {
        installed: "تم التثبيت. يمكن للبوت الآن استخدام هذا المكوّن.",
        uninstalled: "تم إلغاء التثبيت.",
        disabled: "تم التعطيل لهذا البوت.",
        enabled: "تم التفعيل من جديد.",
        failed: "لم تنجح العملية. حاول مرة أخرى بعد قليل.",
        notEntitled: "يحتاج هذا المكوّن أولًا إلى ترخيص نشط — اشترِه أعلاه ثم ثبّته.",
        unavailable: "لا يمكن تثبيت هذا المكوّن على بوت مستضاف.",
      },
    },

  },
  hi: {
    market: {
      title: 'प्लगइन बाज़ार',
      sub: 'Bot Work के प्लगइन — हस्ताक्षरित, अनुमतियाँ घोषित, और इंस्टॉल होने से पहले इस होस्ट के साथ जाँचे गए।',
      empty: 'अभी कोई प्लगइन सूचीबद्ध नहीं है।',
      by: '{publisher} द्वारा',
      version: 'संस्करण {v}',
      license: 'लाइसेंस {x}',
      tierL0: 'प्रकाशक के अपने सर्वर पर चलता है',
      tierL1: 'अपनी अलग प्रक्रिया के रूप में चलता है',
      needsHost: 'प्लगइन होस्ट {range} चाहिए — इस होस्ट के साथ अभी संगत नहीं है',
      compatible: 'इस होस्ट के साथ संगत है',
      backToMarket: 'बाज़ार पर वापस',
      official: 'आधिकारिक',
      free: 'मुफ़्त',
      submitCta: 'डेवलपर्स: अपना प्लगइन सबमिट करें',
      searchPh: 'नाम या काम से प्लगइन खोजें',
      searchNoResults: 'आपकी खोज से कोई प्लगइन नहीं मिला।',
      clearSearch: 'खोज साफ़ करें',
      hotTitle: 'लोकप्रिय',
      newTitle: 'नए जोड़े गए',
      inUseCount: '{n} उपयोग में',
      viewDetails: 'देखें',
      loginToInstall: 'इंस्टॉल करने के लिए लॉग इन करें',
      createBotFirst: 'इंस्टॉल के लिए पहले बॉट बनाएँ',
      installOn: '{bot} पर इंस्टॉल करें',
      compatReasons: {
        'manifest-version-unsupported': 'इस प्लगइन को इस होस्ट से नया प्लगइन प्रारूप चाहिए।',
        'host-range-invalid': 'यह प्लगइन होस्ट संस्करण की ऐसी सीमा बताता है जो पढ़ी नहीं जा सकती।',
        'host-version-mismatch': 'इस प्लगइन को प्लगइन होस्ट का दूसरा संस्करण चाहिए।',
        'runtime-tier-unsupported': 'यह प्लगइन ऐसे मोड में चलता है जो होस्ट किए गए बॉट समर्थित नहीं करते।',
        'capability-unsupported': 'यह प्लगइन ऐसी क्षमता माँगता है जो होस्ट किए गए बॉट नहीं देते।',
        'manifest-invalid': 'इस प्लगइन का पैकेज जाँच में पास नहीं हुआ।',
        'grant-exceeds-declaration': 'यह प्लगइन अपनी घोषणा से ज़्यादा पहुँच माँगता है।',
        'plugin-not-in-catalog': 'यह प्लगइन अब कैटलॉग में नहीं है।',
        'no-signed-bundle': 'इस प्लगइन के पास इंस्टॉल करने के लिए हस्ताक्षरित पैकेज नहीं है।',
      },
      categories: {
        content: 'सामग्री',
        data: 'डेटा और कीमतें',
        tools: 'उपकरण',
      },
    },
    detail: {
      permissions: 'यह प्लगइन क्या कर सकता है',
      permIntro: 'प्रकाशक इन अनुमतियों को पहले से घोषित करता है। जो यहाँ नहीं है, वह नहीं दी जाती।',
      network: 'नेटवर्क',
      networkEmpty: 'यह नेटवर्क से नहीं जुड़ता।',
      networkNote: 'यह केवल यहाँ सूचीबद्ध पतों तक पहुँच सकता है; बाकी सब अवरुद्ध है।',
      secrets: 'कुंजियाँ',
      secretsEmpty: 'यह कोई कुंजी उपयोग नहीं करता।',
      secretsNote: 'कुंजियाँ Bot Work के पास रहती हैं — प्लगइन कुंजी को कभी नहीं देखता।',
      viaProvider: 'उसके अपने एंडपॉइंट पर भेजी जाती है',
      viaHost: 'Bot Work उसकी ओर से भेजता है',
      tools: 'होस्ट उपकरण जिन्हें चलाने के लिए यह Bot Work से कह सकता है',
      toolsEmpty: 'यह Bot Work से कोई उपकरण चलाने को नहीं कह सकता।',
      toolsNote: 'Bot Work उसके लिए जो उपकरण चलाता है, वे भी आपकी स्वीकृति से गुज़रते हैं।',
      signer: 'हस्ताक्षरकर्ता',
      source: 'प्रकाशक का पृष्ठ',
      hostRange: 'प्लगइन होस्ट',
      installNote: 'स्व-होस्टेड: इस प्लगइन को प्रकाशक के पृष्ठ पर मौजूद पैकेज से इंस्टॉल करें; इंस्टॉल के समय हस्ताक्षर सत्यापित होता है।',
      notFound: 'यह प्लगइन सूचीबद्ध नहीं है।',
      weblinkFetchNote: 'यह प्लगइन वह वेब पता लाता है जो आप इसे देते हैं — लाना ही इसका कार्य है, और यह यहाँ प्रकट किया गया है, डोमेन सूची में छिपाया नहीं गया।',
    },
    buy: {
      backToPlugin: 'प्लगइन पर वापस जाएँ',
      bundleLinkBtn: 'हस्ताक्षरित डाउनलोड लिंक बनाएँ',
      bundleLinkHint: 'यह लिंक अधिकतम 72 घंटे तक और केवल तब तक काम करता है जब तक आपका लाइसेंस सक्रिय है। इसे अपने स्व-होस्टेड Bot Work में चिपकाकर लिंक से इंस्टॉल करें।',
      bundleLinkTitle: 'आपका हस्ताक्षरित डाउनलोड लिंक',
      buyBtn: 'खरीदें',
      buyPrice: 'एकमुश्त कीमत: {price}। हमेशा के लिए आपका, इस प्लगइन के भविष्य के अपडेट सहित।',
      buyTitle: '{name} खरीदें',
      cancelOrder: 'यह ऑर्डर रद्द करें',
      cancelNotDone150: "ऑर्डर रद्द नहीं हुआ — यह नहीं बदला। यह पहले से बंद हो सकता है।",
      orderClosed: 'यह ऑर्डर बंद है (रद्द या समाप्त) और अब इसका भुगतान नहीं हो सकता। यदि आप अभी भी चाहते हैं तो प्लगइन पेज से नया ऑर्डर करें।',
      continuePay: 'भुगतान जारी रखें',
      getFree: 'यह प्लगइन मुफ़्त है। इसका हस्ताक्षरित पैकेज यहाँ है:',
      getTitle: 'यह प्लगइन प्राप्त करें',
      hostedNote: "एक-क्लिक इंस्टॉल खुल गया है: खरीदने के बाद, इस प्लगइन को इसी पेज से सीधे अपने होस्ट किए गए बॉट पर इंस्टॉल करें — या चैट में असिस्टेंट से कहें। आपके स्वयं-होस्ट किए गए Bot Work के लिए लाइसेंस और हस्ताक्षरित पैकेज हमेशा की तरह मिलता है।",
      installSteps: 'इंस्टॉल करने के लिए: अपने स्व-होस्टेड Bot Work में लिंक से प्लगइन जोड़ें और यह पता चिपकाएँ; इंस्टॉल के दौरान हस्ताक्षर सत्यापित होता है। भुगतान वाली खरीद के बाद, अपना लाइसेंस कुंजी प्लगइन सेटिंग्स में भी चिपकाएँ।',
      licenseLabel: 'आपकी लाइसेंस कुंजी (इसे प्लगइन सेटिंग्स में चिपकाएँ):',
      loginToBuy: 'इस प्लगइन को खरीदने के लिए लॉग इन करें।',
      noChain: 'अभी कोई क्रिप्टो भुगतान पता कॉन्फ़िगर नहीं है; आप Stars, बैंक कार्ड या क्रिप्टो एसेट से भुगतान कर सकते हैं।',
      openBot: 'भुगतान के लिए बॉट खोलें',
      ownedTitle: 'यह प्लगइन आपके पास है',
      paidDone: 'भुगतान की पुष्टि हो गई — आपकी लाइसेंस कुंजी प्लगइन पेज पर है।',
      payAddress: 'पता',
      payAmount: 'सटीक राशि (USD मूल्य)',
      payChainHint: 'नीचे दिए पते पर सटीक राशि भेजें, फिर अपना लेनदेन हैश सबमिट करें। हमारी टीम का कोई व्यक्ति इसकी पुष्टि करेगा।',
      payClaimed: 'लेनदेन सबमिट किया गया — पुष्टि की प्रतीक्षा है।',
      payCrypto: 'क्रिप्टोकरेंसी से भुगतान करें',
      payCryptoHint: 'आप क्रिप्टो भुगतान पृष्ठ पर भुगतान पूरा करते हैं। भुगतान पहुँचते ही यह पृष्ठ अपने आप अपडेट हो जाएगा।',
      payMemo: 'मेमो',
      payStars: 'Telegram Stars से भुगतान करें',
      payStarsHint: 'इस ऑर्डर की कीमत {stars} Stars है। Telegram बॉट के अंदर भुगतान करें:',
      payTitle: 'भुगतान',
      payWaiting: 'भुगतान के बाद यहाँ वापस आएँ — भुगतान पहुँचते ही यह पेज अपडेट हो जाएगा।',
      pendingOrder: 'आपका एक खुला ऑर्डर है ({no})।',
      txLabel: 'लेनदेन हैश',
      txSubmit: 'लेनदेन सबमिट करें',
    },
    submit: {
      aiLabel: 'AI पहली समीक्षा',
      bundleLabel: 'प्लगइन बंडल JSON ({manifest, signature})',
      bundleUrlLabel: '…या बंडल का सार्वजनिक https पता',
      contactLabel: 'संपर्क (ईमेल या Telegram)',
      errors: {
        bundle_fetch_failed: 'बंडल पता प्राप्त नहीं किया जा सका।',
        bundle_missing_or_too_large: 'बंडल गायब है या 256 KB से बड़ा है।',
        bundle_no_manifest: 'बंडल में manifest ऑब्जेक्ट नहीं है।',
        bundle_not_json: 'बंडल मान्य JSON नहीं है।',
        daily_limit: 'दैनिक सबमिशन सीमा पहुँच गई।',
        pubkey_required: 'PEM सार्वजनिक कुंजी आवश्यक है।',
        publisher_and_contact_required: 'प्रकाशक का नाम और संपर्क आवश्यक हैं।',
        bad_fields168: "प्रकाशक का नाम अमान्य है (अधिकतम 120 वर्ण), संपर्क (अधिकतम 200) या bundle पता (अधिकतम 500), या bundle JSON और bundle पता दोनों दिए गए हैं। कोई प्लगइन जमा नहीं हुआ; उन्हें छोटा करें या केवल एक दें, फिर कोशिश करें।",
        bad_fields169: "bundle JSON या सार्वजनिक कुंजी अमान्य है। कोई प्लगइन जमा नहीं हुआ; उन्हें सादे पाठ के रूप में चिपकाकर फिर कोशिश करें।",
        publisher_mismatch: 'प्रकाशक का नाम मेनिफ़ेस्ट के publisher से मेल खाना चाहिए।',
        too_fast: 'सबमिशन के बीच एक मिनट प्रतीक्षा करें।',
        too_many_pending: 'आपके पास पहले से समीक्षा में 5 सबमिशन हैं।',
        unknown: "इस सबमिशन में कुछ गड़बड़ हुई। प्लगइन बंडल जाँचकर फिर कोशिश करें।", /* loopcont3 */
      },
      humanNoteLabel: 'समीक्षक नोट',
      intro: 'तृतीय-पक्ष प्लगइन इस पहले चरण में मुफ़्त में सूचीबद्ध होते हैं। हर सबमिशन स्वचालित स्क्रीनिंग, AI पहली समीक्षा और मानव अंतिम समीक्षा से गुज़रता है — AI कभी अकेले प्रकाशित नहीं कर सकता।',
      mineEmpty: 'आपने अभी तक कुछ सबमिट नहीं किया है।',
      mineLink: 'मेरे सबमिशन',
      mineTitle: 'मेरे सबमिशन',
      resubmitNotDone150: "पुनः सबमिशन स्वीकार नहीं हुआ — यह सबमिशन सुधार की प्रतीक्षा में नहीं है, या यह आपका नहीं है।",
      pubkeyLabel: 'बंडल पर हस्ताक्षर करने के लिए उपयोग की गई आपकी Ed25519 सार्वजनिक कुंजी (PEM)',
      publisherLabel: 'प्रकाशक का नाम (मेनिफ़ेस्ट से मेल खाना चाहिए)',
      resubmitBtn: 'सुधार के साथ फिर सबमिट करें',
      status: {
        changes_requested: 'परिवर्तन अनुरोधित',
        pending_review: 'समीक्षा में',
        published: 'प्रकाशित',
        rejected: 'अस्वीकृत',
        screening_failed: 'स्क्रीनिंग विफल — सूचीबद्ध समस्याएँ ठीक करके फिर सबमिट करें',
      },
      statusLabel: 'स्थिति',
      statusUnknown: "अज्ञात स्थिति", /* loopcont3 */
      screenKeys: {
        compat: "संगतता", /* loopcont3 */
        disclosure: "प्रकटीकरण", /* loopcont3 */
        endpoint: "एंडपॉइंट पहुँच", /* loopcont3 */
        endpoint_coverage: "एंडपॉइंट कवरेज", /* loopcont3 */
        ownership: "स्वामित्व", /* loopcont3 */
        shape: "मैनिफेस्ट संरचना", /* loopcont3 */
        signature: "हस्ताक्षर", /* loopcont3 */
      },
      submitBtn: 'समीक्षा के लिए सबमिट करें',
      title: 'प्लगइन सबमिट करें',
    },
    use: {
      useTitle: "{name} का उपयोग करें", /* loopcont3 */
      useIntro: "इस प्लगइन को यहीं अपने ब्राउज़र में चलाएँ — इंस्टॉल करने की ज़रूरत नहीं। अपने सेल्फ़-होस्टेड Bot Work में इंस्टॉल करने के बाद वही टूल वहाँ भी काम करेंगे।", /* loopcont3 */
      useNow: "अभी उपयोग करें", /* loopcont3 */
      loginToUse: "उपयोग के लिए लॉग इन करें", /* loopcont3 */
      buyNow: "{price} में खरीदें", /* loopcont3 */
      copyKey: "कॉपी करें", /* loopcont3 */
      needBuyT: "यह एक पेड प्लगइन है", /* loopcont3 */
      needBuy: "आपने अभी यह प्लगइन नहीं खरीदा है। एक बार खरीदें, फिर आप इसे यहाँ और अपने सेल्फ़-होस्टेड Bot Work में उपयोग कर सकेंगे।", /* loopcont3 */
      runBtn: "चलाएँ", /* loopcont3 */
      resultT: "परिणाम", /* loopcont3 */
      rateLimited: "लगातार बहुत बार चलाया गया — एक मिनट रुककर फिर कोशिश करें।", /* loopcont3 */
      fieldRequired: "कृपया भरें: {field}", /* loopcont3 */
      fieldInvalid: "यह मान इसके लिए मान्य नहीं है: {field}", /* loopcont3 */
      errTool: "वह टूल उपलब्ध नहीं है।", /* loopcont3 */
      chatCtaBtn: "चैट खोलकर {name} का उपयोग करें", /* loopcont3 */
      chatCtaNote: "चैट में, असिस्टेंट आपके लिए इस प्लगइन के टूल चलाता है — बस अपनी ज़रूरत बताइए। आप इसे इस प्लगइन के मार्केट पेज से अपने होस्ट किए गए बॉट पर भी इंस्टॉल कर सकते हैं, या अपने स्वयं-होस्ट किए गए Bot Work में हस्ताक्षरित पैकेज इंस्टॉल कर सकते हैं।",
      chatCtaTitle: "चैट में उपयोग करें", /* loopcont3 */
      chatPrefill: "{name} का उपयोग करें: ", /* loopcont3 */
      manualTitle: "मैन्युअल रूप से चलाएँ", /* loopcont3 */
      toolGeneric: "प्लगइन टूल", /* loopcont3 */
      errs: {
        algorithm: "एल्गोरिदम SHA-256, SHA-1 या MD5 होना चाहिए।", /* loopcont3 */
        amountInvalid: "वह राशि मान्य नहीं है।", /* loopcont3 */
        cannotConvertP: "उन दो इकाइयों को एक-दूसरे में नहीं बदला जा सकता: ", /* loopcont3 */
        codec: "कोडेक इनमें से एक होना चाहिए: Base64 एन्कोड, Base64 डिकोड, URL एन्कोड, URL डिकोड।", /* loopcont3 */
        contentRange: "सामग्री 1 से 1000 अक्षरों के बीच होनी चाहिए।", /* loopcont3 */
        countRange: "संख्या 1 से 20 के बीच पूर्णांक होनी चाहिए।", /* loopcont3 */
        currencyCode: "वह मुद्रा कोड मान्य नहीं है।", /* loopcont3 */
        internal: "प्लगइन के अंदर कुछ गड़बड़ हुई। फिर कोशिश करें।", /* loopcont3 */
        invalidBase64: "वह मान्य Base64 इनपुट नहीं है।", /* loopcont3 */
        langList: "भाषा सूची लोड नहीं हो सकी।", /* loopcont3 */
        marketDown: "बाज़ार डेटा स्रोत अभी उपलब्ध नहीं है — बाद में फिर कोशिश करें।", /* loopcont3 */
        modeCase: "शैली इनमें से एक होनी चाहिए: upper, lower, title, camel, snake, kebab।", /* loopcont3 */
        modeJson: "कार्रवाई format, minify या validate होनी चाहिए।", /* loopcont3 */
        noPreview: "उस पेज पर कोई पूर्वावलोकन जानकारी नहीं मिली।", /* loopcont3 */
        noPrice: "Kraken पर उस जोड़ी की कोई कीमत उपलब्ध नहीं है।", /* loopcont3 */
        pairInvalid: "वह जोड़ी सही नहीं लगती — BTC/USD जैसा कुछ आज़माएँ।", /* loopcont3 */
        qrDown: "QR कोड सेवा अभी उपलब्ध नहीं है — बाद में फिर कोशिश करें।", /* loopcont3 */
        qrStore: "QR कोड सहेजा नहीं जा सका।", /* loopcont3 */
        rateMissing: "उन मुद्राओं के लिए कोई दर उपलब्ध नहीं है।", /* loopcont3 */
        shortAlloc: "कोई छोटा कोड आवंटित नहीं हो सका — फिर कोशिश करें।", /* loopcont3 */
        shortCreate: "छोटा लिंक नहीं बनाया जा सका।", /* loopcont3 */
        shortMissing: "वह छोटा लिंक नहीं मिला।", /* loopcont3 */
        sourceLang: "वह स्रोत भाषा कोड मान्य नहीं है।", /* loopcont3 */
        targetLang: "वह लक्ष्य भाषा कोड मान्य नहीं है।", /* loopcont3 */
        textRequired: "कृपया पाठ दर्ज करें।", /* loopcont3 */
        textString: "पाठ एक स्ट्रिंग होना चाहिए।", /* loopcont3 */
        textTooLong: "पाठ बहुत लंबा है (अधिकतम 5000 अक्षर)।", /* loopcont3 */
        translateDown: "अनुवाद सेवाएँ अभी उपलब्ध नहीं हैं — बाद में फिर कोशिश करें।", /* loopcont3 */
        unavailable: "यह टूल अभी उपलब्ध नहीं है।", /* loopcont3 */
        unitsKnown: "स्रोत इकाई और लक्ष्य इकाई दोनों ज्ञात इकाइयाँ होनी चाहिए।", /* loopcont3 */
        unknownToolP: "अज्ञात टूल: ", /* loopcont3 */
        unknownUnitP: "अज्ञात इकाई: ", /* loopcont3 */
        urlEmpty: "कृपया वेब पता दर्ज करें।", /* loopcont3 */
        urlInvalid: "वह वेब पता मान्य नहीं है।", /* loopcont3 */
        urlRequired: "कृपया वेब पता दर्ज करें।", /* loopcont3 */
        urlScheme: "केवल http(s) पते अनुमत हैं।", /* loopcont3 */
        valueEmpty: "कृपया कोई मान दर्ज करें।", /* loopcont3 */
        valueNumber: "मान एक संख्या होना चाहिए।", /* loopcont3 */
        valueParse: "वह मान पहचाना जा सकने वाला टाइमस्टैम्प या तारीख नहीं है।", /* loopcont3 */
        valueRange: "वह मान टाइमस्टैम्प की सीमा से बाहर है।", /* loopcont3 */
      },
    },
    component: {
      title: 'स्वीकृति का अनुरोध',
      intro: 'liubose Telegram में आपकी स्वीकृति माँग रहा है।',
      tool: 'क्रिया',
      effect: 'प्रभाव',
      expires: 'यह लिंक {time} पर समाप्त होगा।',
      approve: 'स्वीकृत करें',
      reject: 'अस्वीकार करें',
      doneApproved: 'स्वीकृत — परिणाम वापस भेज दिया गया है।',
      doneRejected: 'अस्वीकृत — परिणाम वापस भेज दिया गया है।',
      already: 'यह अनुरोध पहले ही कहीं और निपटाया जा चुका है।',
      expired: 'यह लिंक समाप्त हो गया है। बॉट से नया लिंक भेजने को कहें।',
      invalid: 'यह लिंक मान्य नहीं है।',
      failed: 'निर्णय पहुँचाया नहीं जा सका। चैट पर वापस जाकर फिर कोशिश करें।',
      used: 'यह लिंक पहले ही उपयोग हो चुका है।',
      buyIntro: "यह प्लगइन यहाँ खरीदें — एक बार भुगतान करें और यह पेज वह जगह बन जाएगा जहाँ आप इसे तुरंत उपयोग कर सकते हैं।", /* loopcont3 */
      marketIntro: 'कैटलॉग देखें और अपने बॉट पर क्या इंस्टॉल है उसे प्रबंधित करें — इंस्टॉल, अक्षम और अनइंस्टॉल सब यहीं होता है।',
      loginToManage: 'अपने बॉट देखने और उनके प्लगइन प्रबंधित करने के लिए लॉग इन करें।',
      blockOfficial: 'यहाँ केवल आधिकारिक प्लगइन ही इंस्टॉल किए जा सकते हैं।',
      blockTier: 'यह प्लगइन अपनी अलग प्रक्रिया के रूप में चलता है और होस्ट किए गए बॉट पर इंस्टॉल नहीं किया जा सकता।',
      blockHost: 'यह प्लगइन अभी इस होस्ट के साथ संगत नहीं है।',
      loginBtn: "लॉग इन करें", /* loopcont3 */
      checkStatus: "स्थिति जाँचें", /* loopcont3 */
      notAvailable: "यह प्लगइन अब खरीद के लिए उपलब्ध नहीं है।", /* loopcont3 */
      goneFree: "अच्छी खबर — यह प्लगइन अब मुफ़्त है। आप इसे इसके ट्रायल पेज पर उपयोग कर सकते हैं:", /* loopcont3 */
      useHereNote: "यह प्लगइन आपके पास है — आप इसे यहीं इस पेज पर उपयोग कर सकते हैं।", /* loopcont3 */
      botKeyNote: "इंस्टॉल करने के बाद अपने बॉट के अंदर उपयोग करने के लिए, ऊपर दिया लाइसेंस कुंजी प्लगइन सेटिंग में चिपकाएँ।", /* loopcont3 */
      giveAiLink: "चैट में इंस्टॉल पूरा करने के लिए, यह हस्ताक्षरित डाउनलोड लिंक असिस्टेंट को चिपकाएँ:", /* loopcont3 */
      orderFailed: "ऑर्डर नहीं बनाया जा सका। फिर कोशिश करें।", /* loopcont3 */
      txFailed: "वह लेनदेन स्वीकार नहीं हो सका। हैश जाँचकर फिर कोशिश करें।", /* loopcont3 */
      errBadMarketAct187: "प्लगइन बाज़ार क्रिया अमान्य है। कोई इंस्टॉल स्थिति नहीं बदली गई; जाँचकर फिर कोशिश करें।", /* loop187 */
    },    hosted: {
      title: "अपने होस्ट किए गए बॉट पर इंस्टॉल करें",
      intro: "इस प्लगइन को इंस्टॉल करने के लिए एक बॉट चुनें। आप इसे यहाँ कभी भी बंद या अनइंस्टॉल कर सकते हैं।",
      notOpen: "इस पेज से एक-क्लिक इंस्टॉल अभी खुला नहीं है। चैट में, असिस्टेंट आपके लिए इसे इंस्टॉल कर सकता है — बस कहिए।",
      noBot: "आपके पास अभी कोई होस्ट किया गया बॉट नहीं है। पहले चैट में एक बनाएँ, फिर इंस्टॉल करने लौटें।",
      createBot: "चैट खोलें",
      botFallback: "मेरा बॉट",
      stateInstalled: "इंस्टॉल है",
      stateDisabled: "बंद है",
      stateNone: "इंस्टॉल नहीं है",
      installBtn: "इंस्टॉल करें",
      uninstallBtn: "अनइंस्टॉल करें",
      disableBtn: "बंद करें",
      enableBtn: "चालू करें",
      transferWarn: "ध्यान दें: यह प्लगइन अभी {bot} पर है। यहाँ इंस्टॉल करने से यह इस बॉट पर चला जाएगा।",
      mineLink: "मेरे बॉट के प्लगइन",
      mineTitle: "मेरे बॉट के प्लगइन",
      mineNote: "ये वे प्लगइन हैं जिन्हें आपने इस पेज से इंस्टॉल किया है या यहीं से प्रबंधित करते हैं। असिस्टेंट ने चैट के अंदर जो प्लगइन इंस्टॉल किए, वे चैट में प्रबंधित होते हैं और यहाँ नहीं दिखते।",
      mineEmpty: "यहाँ अभी कुछ नहीं है। किसी प्लगइन को उसके मार्केट पेज से इंस्टॉल करें, वह यहाँ दिखेगा।",
      missingNote: "फ़्रेमवर्क के पास यह इंस्टॉल अब नहीं है (शायद चैट में हटा दिया गया हो)। इस प्रविष्टि को साफ़ करने के लिए यहाँ अनइंस्टॉल करें।",
      entitled: "लाइसेंस: सक्रिय",
      notEntitled: "लाइसेंस: अब सक्रिय नहीं — बॉट की कॉल अस्वीकार कर दी जाएँगी।",
      errBadBotAct186: "प्लगइन क्रिया अमान्य है। कोई इंस्टॉल स्थिति नहीं बदली गई; जाँचकर फिर कोशिश करें।",
      msg: {
        installed: "इंस्टॉल हो गया। बॉट अब इस प्लगइन का उपयोग कर सकता है।",
        uninstalled: "अनइंस्टॉल हो गया।",
        disabled: "इस बॉट के लिए बंद कर दिया गया।",
        enabled: "फिर से चालू कर दिया गया।",
        failed: "यह नहीं हो पाया। कृपया थोड़ी देर में फिर कोशिश करें।",
        notEntitled: "इस प्लगइन के लिए पहले सक्रिय लाइसेंस चाहिए — ऊपर से खरीदें, फिर इंस्टॉल करें।",
        unavailable: "इस प्लगइन को होस्ट किए गए बॉट पर इंस्टॉल नहीं किया जा सकता।",
      },
    },

  },
  id: {
    market: {
      title: 'Pasar Plugin',
      sub: 'Plugin untuk Bot Work — ditandatangani, izin dinyatakan di muka, dan diperiksa terhadap host ini sebelum dapat dipasang.',
      empty: 'Belum ada plugin yang terdaftar.',
      by: 'oleh {publisher}',
      version: 'Versi {v}',
      license: 'Lisensi {x}',
      tierL0: 'Berjalan di server penerbit sendiri',
      tierL1: 'Berjalan sebagai proses terpisah',
      needsHost: 'Membutuhkan host plugin {range} — belum kompatibel dengan host ini',
      compatible: 'Kompatibel dengan host ini',
      backToMarket: 'Kembali ke pasar',
      official: 'Resmi',
      free: 'Gratis',
      submitCta: 'Pengembang: kirim plugin Anda sendiri',
      searchPh: 'Cari plugin berdasarkan nama atau fungsi',
      searchNoResults: 'Tidak ada plugin yang cocok dengan pencarian Anda.',
      clearSearch: 'Hapus pencarian',
      hotTitle: 'Populer',
      newTitle: 'Baru ditambahkan',
      inUseCount: '{n} digunakan',
      viewDetails: 'Lihat',
      loginToInstall: 'Masuk untuk memasang',
      createBotFirst: 'Buat bot untuk memasang',
      installOn: 'Pasang di {bot}',
      compatReasons: {
        'manifest-version-unsupported': 'Plugin ini memerlukan format yang lebih baru dari yang didukung host ini.',
        'host-range-invalid': 'Plugin ini menyatakan rentang versi host yang tidak dapat dibaca.',
        'host-version-mismatch': 'Plugin ini memerlukan versi host plugin yang berbeda.',
        'runtime-tier-unsupported': 'Plugin ini berjalan dalam mode yang tidak didukung bot terhosting.',
        'capability-unsupported': 'Plugin ini meminta kemampuan yang tidak disediakan bot terhosting.',
        'manifest-invalid': 'Paket plugin ini tidak lulus validasi.',
        'grant-exceeds-declaration': 'Plugin ini meminta akses lebih dari yang dinyatakannya.',
        'plugin-not-in-catalog': 'Plugin ini sudah tidak ada di katalog.',
        'no-signed-bundle': 'Plugin ini tidak memiliki paket bertanda tangan untuk dipasang.',
      },
      categories: {
        content: 'Konten',
        data: 'Data & Harga',
        tools: 'Alat',
      },
    },
    detail: {
      permissions: 'Apa yang bisa dilakukan plugin ini',
      permIntro: 'Penerbit menyatakan izin-izin ini di muka. Apa pun yang tidak tercantum di sini tidak diberikan.',
      network: 'Jaringan',
      networkEmpty: 'Tidak terhubung ke jaringan.',
      networkNote: 'Hanya dapat menjangkau alamat yang tercantum di sini; selain itu diblokir.',
      secrets: 'Kunci',
      secretsEmpty: 'Tidak menggunakan kunci apa pun.',
      secretsNote: 'Kunci tetap disimpan Bot Work — plugin tidak pernah melihat kuncinya sendiri.',
      viaProvider: 'dikirim ke endpoint miliknya sendiri',
      viaHost: 'dikirim oleh Bot Work atas namanya',
      tools: 'Alat host yang dapat dimintanya untuk dijalankan Bot Work',
      toolsEmpty: 'Tidak dapat meminta Bot Work menjalankan alat apa pun.',
      toolsNote: 'Alat yang dijalankan Bot Work untuknya tetap melewati persetujuan Anda.',
      signer: 'Ditandatangani oleh',
      source: 'Halaman penerbit',
      hostRange: 'Host plugin',
      installNote: 'Dihosting sendiri: pasang plugin ini dari paket di halaman penerbitnya; tanda tangan diverifikasi saat pemasangan.',
      notFound: 'Plugin ini tidak terdaftar.',
      weblinkFetchNote: 'Plugin ini mengambil alamat web yang Anda berikan — mengambilnya adalah fungsinya, dan hal itu diungkapkan di sini, bukan disembunyikan di daftar domain.',
    },
    buy: {
      backToPlugin: 'Kembali ke plugin',
      bundleLinkBtn: 'Buat tautan unduhan bertanda tangan',
      bundleLinkHint: 'Tautan ini berlaku hingga 72 jam dan hanya selama lisensi Anda aktif. Tempelkan ke Bot Work yang Anda hos sendiri untuk memasang lewat tautan.',
      bundleLinkTitle: 'Tautan unduhan bertanda tangan Anda',
      buyBtn: 'Beli',
      buyPrice: 'Harga sekali bayar: {price}. Milik Anda seterusnya, termasuk pembaruan plugin ini di masa depan.',
      buyTitle: 'Beli {name}',
      cancelOrder: 'Batalkan pesanan ini',
      cancelNotDone150: "Pesanan tidak dibatalkan — tidak berubah. Mungkin sudah ditutup.",
      orderClosed: 'Pesanan ini sudah ditutup (dibatalkan atau kedaluwarsa) dan tidak dapat dibayar lagi. Buat pesanan baru dari halaman plugin jika masih menginginkannya.',
      continuePay: 'Lanjut ke pembayaran',
      getFree: 'Plugin ini gratis. Paket bertanda tangannya ada di:',
      getTitle: 'Dapatkan plugin ini',
      hostedNote: "Pemasangan sekali klik sudah dibuka: setelah membeli, pasang plugin ini ke bot terhosting Anda langsung dari halaman ini — atau minta asisten di chat. Anda juga mendapatkan lisensi dan paket bertanda tangan untuk Bot Work yang Anda hosting sendiri.",
      installSteps: 'Cara memasang: di Bot Work yang Anda hos sendiri, tambahkan plugin lewat tautan dan tempel alamat ini; tanda tangan diverifikasi saat pemasangan. Setelah membeli, tempel juga kunci lisensi Anda di pengaturan plugin.',
      licenseLabel: 'Kunci lisensi Anda (tempel di pengaturan plugin):',
      loginToBuy: 'Masuk untuk membeli plugin ini.',
      noChain: 'Belum ada alamat pembayaran kripto yang dikonfigurasi; Anda dapat membayar dengan Stars, kartu bank, atau aset kripto.',
      openBot: 'Buka bot untuk membayar',
      ownedTitle: 'Anda memiliki plugin ini',
      paidDone: 'Pembayaran terkonfirmasi — kunci lisensi Anda ada di halaman plugin.',
      payAddress: 'Alamat',
      payAmount: 'Jumlah persis (nilai USD)',
      payChainHint: 'Kirim jumlah persis ke alamat di bawah, lalu kirimkan hash transaksi Anda. Tim kami akan mengonfirmasinya secara manual.',
      payClaimed: 'Transaksi terkirim — menunggu konfirmasi.',
      payCrypto: 'Bayar dengan kripto',
      payCryptoHint: 'Anda menyelesaikan pembayaran di halaman pembayaran kripto. Setelah pembayaran masuk, halaman ini akan diperbarui otomatis.',
      payMemo: 'Memo',
      payStars: 'Bayar dengan Telegram Stars',
      payStarsHint: 'Pesanan ini berharga {stars} Stars. Bayar di dalam bot Telegram:',
      payTitle: 'Pembayaran',
      payWaiting: 'Setelah membayar, kembali ke sini — halaman ini diperbarui begitu pembayaran masuk.',
      pendingOrder: 'Anda memiliki pesanan terbuka ({no}).',
      txLabel: 'Hash transaksi',
      txSubmit: 'Kirim transaksi',
    },
    submit: {
      aiLabel: 'Tinjauan pertama AI',
      bundleLabel: 'JSON bundel plugin ({manifest, signature})',
      bundleUrlLabel: '…atau alamat https publik dari bundel',
      contactLabel: 'Kontak (email atau Telegram)',
      errors: {
        bundle_fetch_failed: 'Alamat bundel tidak dapat diambil.',
        bundle_missing_or_too_large: 'Bundel tidak ada atau lebih besar dari 256 KB.',
        bundle_no_manifest: 'Bundel tidak memiliki objek manifest.',
        bundle_not_json: 'Bundel bukan JSON yang valid.',
        daily_limit: 'Batas pengiriman harian tercapai.',
        pubkey_required: 'Kunci publik PEM diperlukan.',
        publisher_and_contact_required: 'Nama penerbit dan kontak wajib diisi.',
        bad_fields168: "Nama penerbit tidak valid (maks. 120 karakter), kontak (maks. 200) atau alamat bundle (maks. 500), atau JSON bundle dan alamat bundle sama-sama diberikan. Tidak ada plugin yang dikirim; persingkat atau berikan satu saja, lalu coba lagi.",
        bad_fields169: "JSON bundle atau kunci publik tidak valid. Tidak ada plugin yang dikirim; tempel sebagai teks biasa, lalu coba lagi.",
        publisher_mismatch: 'Nama penerbit harus cocok dengan publisher di manifes.',
        too_fast: 'Tunggu satu menit di antara pengiriman.',
        too_many_pending: 'Anda sudah memiliki 5 pengiriman dalam tinjauan.',
        unknown: "Ada yang salah dengan kiriman itu. Periksa bundel plugin dan coba lagi.", /* loopcont3 */
      },
      humanNoteLabel: 'Catatan peninjau',
      intro: 'Plugin pihak ketiga didaftarkan gratis pada fase pertama ini. Setiap pengiriman melewati penyaringan otomatis, tinjauan pertama AI, dan tinjauan akhir manusia — AI tidak akan pernah bisa menerbitkan sendiri.',
      mineEmpty: 'Anda belum mengirim apa pun.',
      mineLink: 'Pengiriman saya',
      mineTitle: 'Pengiriman saya',
      resubmitNotDone150: "Pengiriman ulang tidak diterima — kiriman ini tidak menunggu perbaikan, atau bukan milik Anda.",
      pubkeyLabel: 'Kunci publik Ed25519 Anda (PEM) untuk menandatangani bundel',
      publisherLabel: 'Nama penerbit (harus cocok dengan manifes)',
      resubmitBtn: 'Kirim ulang dengan perbaikan',
      status: {
        changes_requested: 'Perubahan diminta',
        pending_review: 'Sedang ditinjau',
        published: 'Diterbitkan',
        rejected: 'Ditolak',
        screening_failed: 'Penyaringan gagal — perbaiki masalah yang tercantum dan kirim ulang',
      },
      statusLabel: 'Status',
      statusUnknown: "Status tidak dikenal", /* loopcont3 */
      screenKeys: {
        compat: "Kompatibilitas", /* loopcont3 */
        disclosure: "Pengungkapan", /* loopcont3 */
        endpoint: "Keterjangkauan endpoint", /* loopcont3 */
        endpoint_coverage: "Cakupan endpoint", /* loopcont3 */
        ownership: "Kepemilikan", /* loopcont3 */
        shape: "Bentuk manifes", /* loopcont3 */
        signature: "Tanda tangan", /* loopcont3 */
      },
      submitBtn: 'Kirim untuk ditinjau',
      title: 'Kirim plugin',
    },
    use: {
      useTitle: "Gunakan {name}", /* loopcont3 */
      useIntro: "Jalankan plugin ini langsung di browser Anda — tanpa instal. Setelah diinstal di Bot Work self-hosted Anda, alat yang sama juga berfungsi di sana.", /* loopcont3 */
      useNow: "Gunakan sekarang", /* loopcont3 */
      loginToUse: "Masuk untuk menggunakan", /* loopcont3 */
      buyNow: "Beli {price}", /* loopcont3 */
      copyKey: "Salin", /* loopcont3 */
      needBuyT: "Ini plugin berbayar", /* loopcont3 */
      needBuy: "Anda belum membeli plugin ini. Beli sekali, lalu Anda bisa menggunakannya di sini dan di Bot Work self-hosted Anda.", /* loopcont3 */
      runBtn: "Jalankan", /* loopcont3 */
      resultT: "Hasil", /* loopcont3 */
      rateLimited: "Terlalu banyak menjalankan berturut-turut — tunggu semenit dan coba lagi.", /* loopcont3 */
      fieldRequired: "Isi: {field}", /* loopcont3 */
      fieldInvalid: "Nilai itu tidak valid untuk: {field}", /* loopcont3 */
      errTool: "Alat itu tidak tersedia.", /* loopcont3 */
      chatCtaBtn: "Buka chat dan gunakan {name}", /* loopcont3 */
      chatCtaNote: "Di chat, asisten memanggil alat plugin ini untuk Anda — cukup katakan kebutuhan Anda. Anda juga dapat memasangnya ke bot terhosting dari halaman pasar plugin ini, atau memasang paket bertanda tangan di Bot Work yang Anda hosting sendiri.",
      chatCtaTitle: "Gunakan di chat", /* loopcont3 */
      chatPrefill: "Gunakan {name}: ", /* loopcont3 */
      manualTitle: "Jalankan manual", /* loopcont3 */
      toolGeneric: "Alat plugin", /* loopcont3 */
      errs: {
        algorithm: "Algoritme harus SHA-256, SHA-1, atau MD5.", /* loopcont3 */
        amountInvalid: "Jumlah itu tidak valid.", /* loopcont3 */
        cannotConvertP: "Kedua satuan itu tidak bisa dikonversi satu sama lain: ", /* loopcont3 */
        codec: "Codec harus salah satu dari: encode Base64, decode Base64, encode URL, decode URL.", /* loopcont3 */
        contentRange: "Konten harus antara 1 dan 1000 karakter.", /* loopcont3 */
        countRange: "Jumlah harus bilangan bulat antara 1 dan 20.", /* loopcont3 */
        currencyCode: "Kode mata uang itu tidak valid.", /* loopcont3 */
        internal: "Ada yang salah di dalam plugin. Coba lagi.", /* loopcont3 */
        invalidBase64: "Itu bukan input Base64 yang valid.", /* loopcont3 */
        langList: "Daftar bahasa tidak bisa dimuat.", /* loopcont3 */
        marketDown: "Sumber data pasar tidak tersedia saat ini — coba lagi nanti.", /* loopcont3 */
        modeCase: "Gaya harus salah satu dari: upper, lower, title, camel, snake, kebab.", /* loopcont3 */
        modeJson: "Tindakan harus: format, minify, atau validate.", /* loopcont3 */
        noPreview: "Tidak ada info pratinjau ditemukan di halaman itu.", /* loopcont3 */
        noPrice: "Tidak ada harga untuk pasangan itu di Kraken.", /* loopcont3 */
        pairInvalid: "Pasangan itu sepertinya tidak benar — coba seperti BTC/USD.", /* loopcont3 */
        qrDown: "Layanan kode QR tidak tersedia saat ini — coba lagi nanti.", /* loopcont3 */
        qrStore: "Kode QR tidak bisa disimpan.", /* loopcont3 */
        rateMissing: "Tidak ada kurs untuk mata uang itu.", /* loopcont3 */
        shortAlloc: "Kode pendek tidak bisa dialokasikan — coba lagi.", /* loopcont3 */
        shortCreate: "Tautan pendek tidak bisa dibuat.", /* loopcont3 */
        shortMissing: "Tautan pendek itu tidak ditemukan.", /* loopcont3 */
        sourceLang: "Kode bahasa sumber itu tidak valid.", /* loopcont3 */
        targetLang: "Kode bahasa target itu tidak valid.", /* loopcont3 */
        textRequired: "Masukkan teks.", /* loopcont3 */
        textString: "Teks harus berupa string.", /* loopcont3 */
        textTooLong: "Teks terlalu panjang (maksimal 5000 karakter).", /* loopcont3 */
        translateDown: "Layanan terjemahan tidak tersedia saat ini — coba lagi nanti.", /* loopcont3 */
        unavailable: "Alat ini tidak tersedia saat ini.", /* loopcont3 */
        unitsKnown: "Satuan asal dan satuan tujuan keduanya harus satuan yang dikenal.", /* loopcont3 */
        unknownToolP: "Alat tidak dikenal: ", /* loopcont3 */
        unknownUnitP: "Satuan tidak dikenal: ", /* loopcont3 */
        urlEmpty: "Masukkan alamat web.", /* loopcont3 */
        urlInvalid: "Alamat web itu tidak valid.", /* loopcont3 */
        urlRequired: "Masukkan alamat web.", /* loopcont3 */
        urlScheme: "Hanya alamat http(s) yang diizinkan.", /* loopcont3 */
        valueEmpty: "Masukkan nilai.", /* loopcont3 */
        valueNumber: "Nilai harus berupa angka.", /* loopcont3 */
        valueParse: "Nilai itu bukan cap waktu atau tanggal yang dikenali.", /* loopcont3 */
        valueRange: "Nilai itu di luar rentang cap waktu.", /* loopcont3 */
      },
    },
    component: {
      title: 'Persetujuan diminta',
      intro: 'liubose meminta persetujuan Anda di Telegram.',
      tool: 'Tindakan',
      effect: 'Dampak',
      expires: 'Tautan ini kedaluwarsa pada {time}.',
      approve: 'Setujui',
      reject: 'Tolak',
      doneApproved: 'Disetujui — hasilnya telah dikirim kembali.',
      doneRejected: 'Ditolak — hasilnya telah dikirim kembali.',
      already: 'Permintaan ini sudah ditangani di tempat lain.',
      expired: 'Tautan ini sudah kedaluwarsa. Minta bot mengirim yang baru.',
      invalid: 'Tautan ini tidak valid.',
      failed: 'Keputusan tidak dapat disampaikan. Kembali ke obrolan dan coba lagi.',
      used: 'Tautan ini sudah digunakan.',
      buyIntro: "Beli plugin ini di sini — bayar sekali dan halaman ini menjadi tempat Anda bisa langsung menggunakannya.", /* loopcont3 */
      marketIntro: 'Jelajahi katalog dan kelola apa yang terpasang di bot Anda — pasang, nonaktifkan, dan copot pemasangan dilakukan di sini.',
      loginToManage: 'Masuk untuk melihat bot Anda dan mengelola pluginnya.',
      blockOfficial: 'Hanya plugin resmi yang dapat dipasang di sini.',
      blockTier: 'Plugin ini berjalan sebagai prosesnya sendiri dan tidak dapat dipasang di bot yang dihosting.',
      blockHost: 'Plugin ini belum kompatibel dengan host ini.',
      loginBtn: "Masuk", /* loopcont3 */
      checkStatus: "Periksa status", /* loopcont3 */
      notAvailable: "Plugin ini tidak lagi tersedia untuk dibeli.", /* loopcont3 */
      goneFree: "Kabar baik — plugin ini sekarang gratis. Anda bisa menggunakannya di halaman uji cobanya:", /* loopcont3 */
      useHereNote: "Anda memiliki plugin ini — Anda bisa menggunakannya langsung di halaman ini.", /* loopcont3 */
      botKeyNote: "Untuk menggunakannya di dalam bot setelah instal, tempel kunci lisensi di atas ke pengaturan plugin.", /* loopcont3 */
      giveAiLink: "Untuk menyelesaikan instal di chat, tempel tautan unduhan bertanda tangan ini ke asisten:", /* loopcont3 */
      orderFailed: "Pesanan tidak bisa dibuat. Coba lagi.", /* loopcont3 */
      txFailed: "Transaksi itu tidak bisa diterima. Periksa hash dan coba lagi.", /* loopcont3 */
      errBadMarketAct187: "Tindakan pasar plugin tidak valid. Tidak ada status pemasangan yang diubah; periksa dan coba lagi.", /* loop187 */
    },    hosted: {
      title: "Pasang di bot terhosting Anda",
      intro: "Pilih bot untuk memasang plugin ini. Anda dapat menonaktifkan atau mencopotnya di sini kapan saja.",
      notOpen: "Pemasangan sekali klik dari halaman ini belum dibuka. Di chat, asisten dapat memasangnya untuk Anda — cukup minta saja.",
      noBot: "Anda belum memiliki bot terhosting. Buat dulu di chat, lalu kembali untuk memasang.",
      createBot: "Buka chat",
      botFallback: "Bot saya",
      stateInstalled: "Terpasang",
      stateDisabled: "Nonaktif",
      stateNone: "Belum terpasang",
      installBtn: "Pasang",
      uninstallBtn: "Copot",
      disableBtn: "Nonaktifkan",
      enableBtn: "Aktifkan",
      transferWarn: "Perhatian: plugin ini saat ini ada di {bot}. Memasangnya di sini akan memindahkannya ke bot ini.",
      mineLink: "Plugin bot saya",
      mineTitle: "Plugin bot saya",
      mineNote: "Ini adalah plugin yang Anda pasang atau kelola dari halaman ini. Plugin yang dipasang asisten di dalam chat dikelola di chat dan tidak tercantum di sini.",
      mineEmpty: "Belum ada apa-apa di sini. Pasang plugin dari halaman pasarnya dan plugin itu akan muncul di sini.",
      missingNote: "Framework tidak lagi memiliki pemasangan ini (mungkin telah dihapus di chat). Copot di sini untuk membersihkan entri ini.",
      entitled: "Lisensi: aktif",
      notEntitled: "Lisensi: tidak lagi aktif — panggilan dari bot akan ditolak.",
      errBadBotAct186: "Tindakan plugin tidak valid. Tidak ada status pemasangan yang diubah; periksa dan coba lagi.",
      msg: {
        installed: "Terpasang. Bot sekarang dapat menggunakan plugin ini.",
        uninstalled: "Dicopot.",
        disabled: "Dinonaktifkan untuk bot ini.",
        enabled: "Diaktifkan kembali.",
        failed: "Tidak berhasil. Silakan coba lagi sebentar lagi.",
        notEntitled: "Plugin ini memerlukan lisensi aktif terlebih dahulu — beli di atas, lalu pasang.",
        unavailable: "Plugin ini tidak dapat dipasang di bot terhosting.",
      },
    },

  },
  vi: {
    market: {
      title: 'Chợ plugin',
      sub: 'Plugin cho Bot Work — đã ký, khai báo quyền từ trước và được kiểm tra với máy chủ này trước khi cài đặt.',
      empty: 'Chưa có plugin nào được niêm yết.',
      by: 'bởi {publisher}',
      version: 'Phiên bản {v}',
      license: 'Giấy phép {x}',
      tierL0: 'Chạy trên máy chủ của chính nhà phát hành',
      tierL1: 'Chạy như một tiến trình riêng',
      needsHost: 'Cần máy chủ plugin {range} — chưa tương thích với máy chủ này',
      compatible: 'Tương thích với máy chủ này',
      backToMarket: 'Quay lại chợ',
      official: 'Chính thức',
      free: 'Miễn phí',
      submitCta: 'Nhà phát triển: gửi plugin của riêng bạn',
      searchPh: 'Tìm plugin theo tên hoặc công dụng',
      searchNoResults: 'Không có plugin nào khớp với tìm kiếm của bạn.',
      clearSearch: 'Xóa tìm kiếm',
      hotTitle: 'Phổ biến',
      newTitle: 'Mới đăng',
      inUseCount: '{n} đang dùng',
      viewDetails: 'Xem',
      loginToInstall: 'Đăng nhập để cài đặt',
      createBotFirst: 'Tạo bot để cài đặt',
      installOn: 'Cài lên {bot}',
      compatReasons: {
        'manifest-version-unsupported': 'Plugin này cần định dạng mới hơn định dạng máy chủ này hỗ trợ.',
        'host-range-invalid': 'Plugin này khai báo dải phiên bản máy chủ không đọc được.',
        'host-version-mismatch': 'Plugin này cần một phiên bản máy chủ plugin khác.',
        'runtime-tier-unsupported': 'Plugin này chạy ở chế độ bot lưu trữ không hỗ trợ.',
        'capability-unsupported': 'Plugin này yêu cầu khả năng bot lưu trữ không cung cấp.',
        'manifest-invalid': 'Gói plugin này không qua được kiểm tra.',
        'grant-exceeds-declaration': 'Plugin này yêu cầu quyền truy cập nhiều hơn khai báo.',
        'plugin-not-in-catalog': 'Plugin này không còn trong danh mục.',
        'no-signed-bundle': 'Plugin này không có gói đã ký để cài đặt.',
      },
      categories: {
        content: 'Nội dung',
        data: 'Dữ liệu & giá',
        tools: 'Công cụ',
      },
    },
    detail: {
      permissions: 'Plugin này có thể làm gì',
      permIntro: 'Nhà phát hành khai báo các quyền này từ trước. Những gì không có ở đây sẽ không được cấp.',
      network: 'Mạng',
      networkEmpty: 'Nó không kết nối mạng.',
      networkNote: 'Nó chỉ có thể truy cập các địa chỉ được liệt kê ở đây; mọi thứ khác đều bị chặn.',
      secrets: 'Khóa',
      secretsEmpty: 'Nó không dùng khóa nào.',
      secretsNote: 'Khóa do Bot Work giữ — plugin không bao giờ nhìn thấy khóa.',
      viaProvider: 'gửi tới endpoint của chính nó',
      viaHost: 'do Bot Work gửi thay mặt nó',
      tools: 'Công cụ máy chủ mà nó có thể nhờ Bot Work chạy',
      toolsEmpty: 'Nó không thể nhờ Bot Work chạy bất kỳ công cụ nào.',
      toolsNote: 'Các công cụ Bot Work chạy thay nó vẫn phải qua phê duyệt của bạn.',
      signer: 'Người ký',
      source: 'Trang của nhà phát hành',
      hostRange: 'Máy chủ plugin',
      installNote: 'Tự lưu trữ: cài plugin này từ gói trên trang của nhà phát hành; chữ ký được kiểm tra khi cài đặt.',
      notFound: 'Plugin này không được niêm yết.',
      weblinkFetchNote: 'Plugin này tải địa chỉ web bạn đưa cho nó — việc tải chính là chức năng của nó, và điều đó được công khai ở đây thay vì giấu trong danh sách tên miền.',
    },
    buy: {
      backToPlugin: 'Quay lại plugin',
      bundleLinkBtn: 'Tạo liên kết tải xuống đã ký',
      bundleLinkHint: 'Liên kết này hoạt động tối đa 72 giờ và chỉ khi giấy phép của bạn còn hiệu lực. Dán nó vào Bot Work tự lưu trữ của bạn để cài đặt bằng liên kết.',
      bundleLinkTitle: 'Liên kết tải xuống đã ký của bạn',
      buyBtn: 'Mua',
      buyPrice: 'Giá mua một lần: {price}. Của bạn mãi mãi, bao gồm các bản cập nhật sau này của plugin này.',
      buyTitle: 'Mua {name}',
      cancelOrder: 'Hủy đơn hàng này',
      cancelNotDone150: "Đơn hàng chưa bị hủy — nó không thay đổi. Có thể nó đã đóng.",
      orderClosed: 'Đơn hàng này đã đóng (đã hủy hoặc hết hạn) và không thể thanh toán nữa. Hãy đặt đơn mới từ trang plugin nếu bạn vẫn muốn mua.',
      continuePay: 'Tiếp tục thanh toán',
      getFree: 'Plugin này miễn phí. Gói đã ký của nó ở đây:',
      getTitle: 'Nhận plugin này',
      hostedNote: "Cài đặt một chạm đã mở: sau khi mua, hãy cài plugin này lên bot được lưu trữ của bạn ngay từ trang này — hoặc nhờ trợ lý trong cuộc trò chuyện. Bạn cũng nhận được giấy phép và gói đã ký cho Bot Work tự lưu trữ của mình.",
      installSteps: 'Cách cài đặt: trong Bot Work tự lưu trữ của bạn, thêm plugin bằng liên kết và dán địa chỉ này; chữ ký được xác minh trong khi cài đặt. Sau khi mua, hãy dán khóa giấy phép vào cài đặt plugin nữa.',
      licenseLabel: 'Khóa giấy phép của bạn (dán vào cài đặt plugin):',
      loginToBuy: 'Đăng nhập để mua plugin này.',
      noChain: 'Chưa cấu hình địa chỉ thanh toán crypto nào; bạn có thể thanh toán bằng Stars, thẻ ngân hàng hoặc tài sản tiền điện tử.',
      openBot: 'Mở bot để thanh toán',
      ownedTitle: 'Bạn sở hữu plugin này',
      paidDone: 'Thanh toán đã xác nhận — khóa giấy phép của bạn ở trang plugin.',
      payAddress: 'Địa chỉ',
      payAmount: 'Số tiền chính xác (giá trị USD)',
      payChainHint: 'Gửi đúng số tiền tới địa chỉ bên dưới, rồi gửi hash giao dịch của bạn. Một người trong đội ngũ sẽ xác nhận.',
      payClaimed: 'Đã gửi giao dịch — đang chờ xác nhận.',
      payCrypto: 'Thanh toán bằng tiền mã hóa',
      payCryptoHint: 'Bạn hoàn tất thanh toán trên trang thanh toán tiền mã hóa. Khi thanh toán đến nơi, trang này sẽ tự động cập nhật.',
      payMemo: 'Memo',
      payStars: 'Thanh toán bằng Telegram Stars',
      payStarsHint: 'Đơn hàng này tốn {stars} Stars. Thanh toán trong bot Telegram:',
      payTitle: 'Thanh toán',
      payWaiting: 'Sau khi thanh toán, quay lại đây — trang này sẽ cập nhật khi tiền về.',
      pendingOrder: 'Bạn có một đơn hàng đang mở ({no}).',
      txLabel: 'Hash giao dịch',
      txSubmit: 'Gửi giao dịch',
    },
    submit: {
      aiLabel: 'Đánh giá đầu tiên của AI',
      bundleLabel: 'JSON gói plugin ({manifest, signature})',
      bundleUrlLabel: '…hoặc địa chỉ https công khai của gói',
      contactLabel: 'Liên hệ (email hoặc Telegram)',
      errors: {
        bundle_fetch_failed: 'Không thể tải địa chỉ gói.',
        bundle_missing_or_too_large: 'Gói bị thiếu hoặc lớn hơn 256 KB.',
        bundle_no_manifest: 'Gói không có đối tượng manifest.',
        bundle_not_json: 'Gói không phải JSON hợp lệ.',
        daily_limit: 'Đã đạt giới hạn gửi hàng ngày.',
        pubkey_required: 'Cần khóa công khai PEM.',
        publisher_and_contact_required: 'Tên nhà phát hành và liên hệ là bắt buộc.',
        bad_fields168: "Tên nhà phát hành không hợp lệ (tối đa 120 ký tự), liên hệ (tối đa 200) hoặc địa chỉ bundle (tối đa 500), hoặc đã nhập cả JSON bundle và địa chỉ bundle. Chưa gửi plugin nào; hãy rút ngắn hoặc chỉ nhập một mục rồi thử lại.",
        bad_fields169: "JSON bundle hoặc khóa công khai không hợp lệ. Chưa gửi plugin nào; hãy dán dưới dạng văn bản thuần rồi thử lại.",
        publisher_mismatch: 'Tên nhà phát hành phải khớp với publisher trong bản kê.',
        too_fast: 'Vui lòng chờ một phút giữa các lần gửi.',
        too_many_pending: 'Bạn đã có 5 bài gửi đang được đánh giá.',
        unknown: "Đã xảy ra lỗi với lần gửi đó. Kiểm tra gói plugin và thử lại.", /* loopcont3 */
      },
      humanNoteLabel: 'Ghi chú của người đánh giá',
      intro: 'Plugin của bên thứ ba được niêm yết miễn phí trong giai đoạn đầu này. Mỗi bài gửi đều qua sàng lọc tự động, đánh giá đầu tiên của AI và đánh giá cuối của con người — AI không bao giờ tự xuất bản được.',
      mineEmpty: 'Bạn chưa gửi gì cả.',
      mineLink: 'Bài gửi của tôi',
      mineTitle: 'Bài gửi của tôi',
      resubmitNotDone150: "Gửi lại không được chấp nhận — bài gửi này không đang chờ sửa hoặc không phải của bạn.",
      pubkeyLabel: 'Khóa công khai Ed25519 (PEM) bạn dùng để ký gói',
      publisherLabel: 'Tên nhà phát hành (phải khớp với bản kê)',
      resubmitBtn: 'Gửi lại với bản sửa',
      status: {
        changes_requested: 'Yêu cầu thay đổi',
        pending_review: 'Đang đánh giá',
        published: 'Đã xuất bản',
        rejected: 'Bị từ chối',
        screening_failed: 'Sàng lọc thất bại — sửa các vấn đề đã liệt kê và gửi lại',
      },
      statusLabel: 'Trạng thái',
      statusUnknown: "Trạng thái không rõ", /* loopcont3 */
      screenKeys: {
        compat: "Tương thích", /* loopcont3 */
        disclosure: "Công bố", /* loopcont3 */
        endpoint: "Khả năng truy cập endpoint", /* loopcont3 */
        endpoint_coverage: "Phạm vi endpoint", /* loopcont3 */
        ownership: "Quyền sở hữu", /* loopcont3 */
        shape: "Cấu trúc manifest", /* loopcont3 */
        signature: "Chữ ký", /* loopcont3 */
      },
      submitBtn: 'Gửi để đánh giá',
      title: 'Gửi plugin',
    },
    use: {
      useTitle: "Dùng {name}", /* loopcont3 */
      useIntro: "Chạy plugin này ngay trong trình duyệt — không cần cài đặt. Sau khi cài vào Bot Work tự lưu trữ của bạn, các công cụ tương tự cũng dùng được ở đó.", /* loopcont3 */
      useNow: "Dùng ngay", /* loopcont3 */
      loginToUse: "Đăng nhập để dùng", /* loopcont3 */
      buyNow: "Mua {price}", /* loopcont3 */
      copyKey: "Sao chép", /* loopcont3 */
      needBuyT: "Đây là plugin trả phí", /* loopcont3 */
      needBuy: "Bạn chưa mua plugin này. Mua một lần và bạn có thể dùng nó ở đây và trong Bot Work tự lưu trữ của mình.", /* loopcont3 */
      runBtn: "Chạy", /* loopcont3 */
      resultT: "Kết quả", /* loopcont3 */
      rateLimited: "Chạy quá nhiều lần liên tiếp — đợi một phút rồi thử lại.", /* loopcont3 */
      fieldRequired: "Vui lòng điền: {field}", /* loopcont3 */
      fieldInvalid: "Giá trị đó không hợp lệ cho: {field}", /* loopcont3 */
      errTool: "Công cụ đó không khả dụng.", /* loopcont3 */
      chatCtaBtn: "Mở trò chuyện và dùng {name}", /* loopcont3 */
      chatCtaNote: "Trong cuộc trò chuyện, trợ lý sẽ gọi các công cụ của plugin này thay bạn — chỉ cần nói điều bạn cần. Bạn cũng có thể cài nó lên bot được lưu trữ từ trang chợ của plugin này, hoặc cài gói đã ký vào Bot Work tự lưu trữ của mình.",
      chatCtaTitle: "Dùng trong trò chuyện", /* loopcont3 */
      chatPrefill: "Dùng {name}: ", /* loopcont3 */
      manualTitle: "Chạy thủ công", /* loopcont3 */
      toolGeneric: "Công cụ plugin", /* loopcont3 */
      errs: {
        algorithm: "Thuật toán phải là SHA-256, SHA-1 hoặc MD5.", /* loopcont3 */
        amountInvalid: "Số tiền đó không hợp lệ.", /* loopcont3 */
        cannotConvertP: "Hai đơn vị đó không thể chuyển đổi lẫn nhau: ", /* loopcont3 */
        codec: "Codec phải là một trong: mã hóa Base64, giải mã Base64, mã hóa URL, giải mã URL.", /* loopcont3 */
        contentRange: "Nội dung phải từ 1 đến 1000 ký tự.", /* loopcont3 */
        countRange: "Số lượng phải là số nguyên từ 1 đến 20.", /* loopcont3 */
        currencyCode: "Mã tiền tệ đó không hợp lệ.", /* loopcont3 */
        internal: "Đã xảy ra lỗi bên trong plugin. Thử lại.", /* loopcont3 */
        invalidBase64: "Đó không phải dữ liệu Base64 hợp lệ.", /* loopcont3 */
        langList: "Không tải được danh sách ngôn ngữ.", /* loopcont3 */
        marketDown: "Nguồn dữ liệu thị trường hiện không khả dụng — thử lại sau.", /* loopcont3 */
        modeCase: "Kiểu phải là một trong: upper, lower, title, camel, snake, kebab.", /* loopcont3 */
        modeJson: "Hành động phải là: format, minify hoặc validate.", /* loopcont3 */
        noPreview: "Không tìm thấy thông tin xem trước trên trang đó.", /* loopcont3 */
        noPrice: "Không có giá cho cặp đó trên Kraken.", /* loopcont3 */
        pairInvalid: "Cặp đó trông không đúng — thử dạng như BTC/USD.", /* loopcont3 */
        qrDown: "Dịch vụ mã QR hiện không khả dụng — thử lại sau.", /* loopcont3 */
        qrStore: "Không lưu được mã QR.", /* loopcont3 */
        rateMissing: "Không có tỷ giá cho các loại tiền đó.", /* loopcont3 */
        shortAlloc: "Không cấp được mã ngắn — thử lại.", /* loopcont3 */
        shortCreate: "Không tạo được liên kết ngắn.", /* loopcont3 */
        shortMissing: "Không tìm thấy liên kết ngắn đó.", /* loopcont3 */
        sourceLang: "Mã ngôn ngữ nguồn đó không hợp lệ.", /* loopcont3 */
        targetLang: "Mã ngôn ngữ đích đó không hợp lệ.", /* loopcont3 */
        textRequired: "Vui lòng nhập văn bản.", /* loopcont3 */
        textString: "Văn bản phải là chuỗi.", /* loopcont3 */
        textTooLong: "Văn bản quá dài (tối đa 5000 ký tự).", /* loopcont3 */
        translateDown: "Dịch vụ dịch hiện không khả dụng — thử lại sau.", /* loopcont3 */
        unavailable: "Công cụ này hiện không khả dụng.", /* loopcont3 */
        unitsKnown: "Cả đơn vị nguồn và đơn vị đích đều phải là đơn vị đã biết.", /* loopcont3 */
        unknownToolP: "Công cụ không rõ: ", /* loopcont3 */
        unknownUnitP: "Đơn vị không rõ: ", /* loopcont3 */
        urlEmpty: "Vui lòng nhập địa chỉ web.", /* loopcont3 */
        urlInvalid: "Địa chỉ web đó không hợp lệ.", /* loopcont3 */
        urlRequired: "Vui lòng nhập địa chỉ web.", /* loopcont3 */
        urlScheme: "Chỉ cho phép địa chỉ http(s).", /* loopcont3 */
        valueEmpty: "Vui lòng nhập một giá trị.", /* loopcont3 */
        valueNumber: "Giá trị phải là số.", /* loopcont3 */
        valueParse: "Giá trị đó không phải dấu thời gian hoặc ngày nhận dạng được.", /* loopcont3 */
        valueRange: "Giá trị đó nằm ngoài phạm vi dấu thời gian.", /* loopcont3 */
      },
    },
    component: {
      title: 'Yêu cầu phê duyệt',
      intro: 'liubose đang xin phê duyệt của bạn trong Telegram.',
      tool: 'Hành động',
      effect: 'Tác động',
      expires: 'Liên kết này hết hạn lúc {time}.',
      approve: 'Phê duyệt',
      reject: 'Từ chối',
      doneApproved: 'Đã phê duyệt — kết quả đã được gửi lại.',
      doneRejected: 'Đã từ chối — kết quả đã được gửi lại.',
      already: 'Yêu cầu này đã được xử lý ở nơi khác.',
      expired: 'Liên kết này đã hết hạn. Hãy bảo bot gửi liên kết mới.',
      invalid: 'Liên kết này không hợp lệ.',
      failed: 'Không gửi được quyết định. Quay lại cuộc trò chuyện và thử lại.',
      used: 'Liên kết này đã được sử dụng.',
      buyIntro: "Mua plugin này tại đây — trả một lần và trang này trở thành nơi bạn có thể dùng ngay.", /* loopcont3 */
      marketIntro: 'Duyệt danh mục và quản lý những gì đã cài trên bot của bạn — cài đặt, tắt và gỡ cài đặt đều thực hiện tại đây.',
      loginToManage: 'Đăng nhập để xem các bot của bạn và quản lý plugin của chúng.',
      blockOfficial: 'Chỉ có thể cài plugin chính thức tại đây.',
      blockTier: 'Plugin này chạy như một tiến trình riêng và không thể cài trên bot được lưu trữ.',
      blockHost: 'Plugin này chưa tương thích với máy chủ này.',
      loginBtn: "Đăng nhập", /* loopcont3 */
      checkStatus: "Kiểm tra trạng thái", /* loopcont3 */
      notAvailable: "Plugin này không còn bán nữa.", /* loopcont3 */
      goneFree: "Tin tốt — plugin này giờ miễn phí. Bạn có thể dùng nó trên trang dùng thử:", /* loopcont3 */
      useHereNote: "Bạn sở hữu plugin này — bạn có thể dùng ngay trên trang này.", /* loopcont3 */
      botKeyNote: "Để dùng trong bot sau khi cài, dán khóa giấy phép ở trên vào cài đặt plugin.", /* loopcont3 */
      giveAiLink: "Để hoàn tất cài đặt trong trò chuyện, dán liên kết tải đã ký này cho trợ lý:", /* loopcont3 */
      orderFailed: "Không tạo được đơn hàng. Thử lại.", /* loopcont3 */
      txFailed: "Không chấp nhận được giao dịch đó. Kiểm tra hash và thử lại.", /* loopcont3 */
      errBadMarketAct187: "Thao tác chợ plugin không hợp lệ. Không trạng thái cài đặt nào bị thay đổi; hãy kiểm tra và thử lại.", /* loop187 */
    },    hosted: {
      title: "Cài lên bot được lưu trữ của bạn",
      intro: "Chọn một bot để cài plugin này. Bạn có thể tắt hoặc gỡ cài đặt tại đây bất cứ lúc nào.",
      notOpen: "Cài đặt một chạm từ trang này chưa mở. Trong cuộc trò chuyện, trợ lý có thể cài giúp bạn — chỉ cần nói.",
      noBot: "Bạn chưa có bot được lưu trữ nào. Hãy tạo một bot trong cuộc trò chuyện trước, rồi quay lại cài đặt.",
      createBot: "Mở cuộc trò chuyện",
      botFallback: "Bot của tôi",
      stateInstalled: "Đã cài",
      stateDisabled: "Đã tắt",
      stateNone: "Chưa cài",
      installBtn: "Cài đặt",
      uninstallBtn: "Gỡ cài đặt",
      disableBtn: "Tắt",
      enableBtn: "Bật",
      transferWarn: "Lưu ý: plugin này hiện đang ở {bot}. Cài tại đây sẽ chuyển nó sang bot này.",
      mineLink: "Plugin của các bot của tôi",
      mineTitle: "Plugin của các bot của tôi",
      mineNote: "Đây là các plugin bạn đã cài hoặc quản lý từ trang này. Plugin do trợ lý cài trong cuộc trò chuyện được quản lý trong cuộc trò chuyện và không hiện ở đây.",
      mineEmpty: "Chưa có gì ở đây. Cài một plugin từ trang chợ của nó và nó sẽ hiện ở đây.",
      missingNote: "Framework không còn bản cài này nữa (có thể đã bị gỡ trong cuộc trò chuyện). Gỡ cài đặt tại đây để xóa mục này.",
      entitled: "Giấy phép: đang hoạt động",
      notEntitled: "Giấy phép: không còn hoạt động — các lệnh gọi từ bot sẽ bị từ chối.",
      errBadBotAct186: "Thao tác plugin không hợp lệ. Không trạng thái cài đặt nào bị thay đổi; hãy kiểm tra và thử lại.",
      msg: {
        installed: "Đã cài xong. Bot giờ có thể dùng plugin này.",
        uninstalled: "Đã gỡ cài đặt.",
        disabled: "Đã tắt cho bot này.",
        enabled: "Đã bật lại.",
        failed: "Không thành công. Vui lòng thử lại sau ít phút.",
        notEntitled: "Plugin này cần giấy phép đang hoạt động trước — hãy mua ở trên, rồi cài đặt.",
        unavailable: "Plugin này không thể cài lên bot được lưu trữ.",
      },
    },

  },
};
