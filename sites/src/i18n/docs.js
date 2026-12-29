// docs 命名空间词典（15 语全集；en 为基准形状，zh/en 双基准，其余 13 语逐键对齐）。
// 由 T-27 词典层统一维护：页面代码只经 src/i18n.js 的 pick('docs', lang) 取词，不在本文件外散写文案。
export default {
 "zh": {
  "metaT": "文档 · Bot Work",
  "h": "Bot Work 文档",
  "sub": "使用文档、开发者文档与 API 参考。可以先在网页上直接用，也可以按使用文档把运行时装到自己的机器上，再按需要往深处走。",
  "cols": [
   [
    "使用文档",
    "安装、配置供应商、把第一件任务跑通。面向所有用户。",
    "/guide"
   ],
   [
    "开发者文档",
    "架构、协议事件、插件与技能开发、本地模型。面向要扩展框架的人。",
    "/dev"
   ],
   [
    "API 参考",
    "BotWork 本体（协议服务器）的 HTTP＋SSE 接口，逐端点列参数与形状。",
    "/api"
   ],
   [
    "自有 API 与用量",
    "自有 API 怎么连、用量在哪里看，商店与钱包怎么算。",
    "/quota"
   ]
  ],
  "quickT": "快速开始（3 步）",
  "quick": [
   [
    "下载并安装",
    "到 下载页选「框架包下载」线与你的系统平台，下载后核对页面公布的 SHA-256 再解压运行。"
   ],
   [
    "配置一个模型",
    "给运行时进程设置 AF_VENDOR、AF_MODEL 与对应供应商的 API key（见使用文档「配置供应商」）。本地 Ollama 可免 key。"
   ],
   [
    "打开界面发任务",
    "运行时默认在本机 127.0.0.1:8787 提供界面与接口；打开它就能建会话、发任务、批审批卡。"
   ]
  ],
  "navHere": "本页",
  "guide": {
   "t": "使用文档 · Bot Work 文档",
   "h": "使用文档",
   "sub": "从装上到跑通第一件任务。",
   "blocks": [
    {
     "h": "安装三步",
     "steps": [
      [
       "下载",
       "到 下载页，按系统选对应平台的框架包。志愿者跑节点则选「节点包（志愿者）」线，两条线分开列示、各自校验。"
      ],
      [
       "校验",
       "把发布清单中的 SHA-256 与本地文件核对一致；签名校验由安装器自动完成，对不上不要装。"
      ],
      [
       "安装并配对",
       "运行安装器，用你的 Bot Work 账号完成设备配对。配对后这台设备归你的账号管理，可随时在账号中心的「登录设备」里下线。"
      ]
     ]
    },
    {
     "h": "启动运行时",
     "body": [
      "客户端装好即带运行时。手动形态（服务器或解压 botwork.zip 自行运行）用进程守护拉起协议服务器："
     ],
     "code": "pm2 start dist/src/server-main.js --name botwork\n# 或用包内 CLI 常驻：node dist/src/runtime/entry.js install && node dist/src/runtime/entry.js start",
     "list": [
      "默认监听 127.0.0.1:8787（AF_HOST / AF_PORT 可改）；浏览器打开该地址即 PWA 界面。",
      "未配置模型时服务照常启动，但发起任务会回 503 并明示 engine-unavailable——先按下一节配好供应商。",
      "数据都在本机：AF_DATA_DIR（默认 ./data）存事件日志与记忆，AF_WORKSPACE（默认 ./workspace）是任务工作区。"
     ]
    },
    {
     "h": "配置供应商",
     "body": [
      "运行时经环境变量选一家供应商与一个模型。改完重启进程生效；供应商的 API key 只写进运行时进程的环境，永不经过网页与接口传输。供应商目录现共 13 行：12 家供应商与 BotWork 自研一行。云厂商的端点与协议均已实探验证到鉴权边界，填入真实 key 即可使用（真 key 实打随凭据逐家进行）；Ollama 本地轨已通过真实调用验证："
     ],
     "table": {
      "head": [
       "供应商",
       "凭据环境变量",
       "备注"
      ],
      "rows": [
       [
        "OpenAI\nAF_VENDOR=openai",
        "OPENAI_API_KEY",
        "OpenAI 官方 API；接入已验（到鉴权边界）；真 key 实打待凭据"
       ],
       [
        "Anthropic · Claude\nAF_VENDOR=anthropic",
        "ANTHROPIC_API_KEY",
        "Anthropic 官方 API；原生 Messages API（不走兼容层）；接入已验（到鉴权边界）；真 key 实打待凭据"
       ],
       [
        "Google · Gemini\nAF_VENDOR=google",
        "GEMINI_API_KEY",
        "Google 官方 API；走 Google 官方 OpenAI 兼容端点；接入已验（到鉴权边界）；真 key 实打待凭据"
       ],
       [
        "xAI · Grok\nAF_VENDOR=xai",
        "XAI_API_KEY",
        "xAI 官方 API；接入已验（到鉴权边界）；真 key 实打待凭据"
       ],
       [
        "Mistral AI\nAF_VENDOR=mistral",
        "MISTRAL_API_KEY",
        "Mistral AI 官方 API；接入已验（到鉴权边界）；真 key 实打待凭据"
       ],
       [
        "Cohere · Command\nAF_VENDOR=cohere",
        "COHERE_API_KEY",
        "Cohere 官方 API；走 Cohere 官方兼容 API（非原生 /v2）；接入已验（到鉴权边界）；真 key 实打待凭据"
       ],
       [
        "DeepSeek（深度求索）\nAF_VENDOR=deepseek",
        "DEEPSEEK_API_KEY",
        "DeepSeek 官方 API；接入已验（到鉴权边界）；真 key 实打待凭据"
       ],
       [
        "阿里云 Alibaba Cloud · 通义千问\nAF_VENDOR=qwen",
        "DASHSCOPE_API_KEY",
        "阿里云 DashScope（通义千问）；接入已验（到鉴权边界）；真 key 实打待凭据"
       ],
       [
        "Moonshot AI · Kimi\nAF_VENDOR=kimi",
        "MOONSHOT_API_KEY",
        "Moonshot（Kimi）；接入已验（到鉴权边界）；真 key 实打待凭据"
       ],
       [
        "智谱 AI · GLM\nAF_VENDOR=glm",
        "GLM_API_KEY",
        "智谱 GLM；接入已验（到鉴权边界）；真 key 实打待凭据"
       ],
       [
        "OpenRouter（聚合）\nAF_VENDOR=openrouter",
        "OPENROUTER_API_KEY",
        "OpenRouter 聚合；接入已验（到鉴权边界）；真 key 实打待凭据"
       ],
       [
        "Ollama（本地）\nAF_VENDOR=ollama",
        "OLLAMA_API_KEY",
        "本地/局域网 Ollama；AF_TRACK 必须填 local；本地轨已实打验证；本地运行可免 key"
       ],
       [
        "BotWork（自研）\nAF_VENDOR=ollama（自研模型）",
        "—",
        "自研模型经 Ollama 本地轨托管（GGUF），无独立端点与凭据；预置（登记路径级验证已过）"
       ]
      ]
     },
     "code": "AF_VENDOR=deepseek\nAF_MODEL=deepseek-chat\nAF_TRACK=chat\nDEEPSEEK_API_KEY=<your key>",
     "list": [
      "AF_TRACK 是通道轨：云厂商用 chat；Ollama 用 local——填错轨会找不到适配器，run 直接失败并写明原因。",
      "包内 botwork.env.example 列了全部 AF_* 配置项，照着填即可。"
     ]
    },
    {
     "h": "在网页上使用（自有 API）",
     "body": [
      "不想装运行时，可以直接在网页上用：打开 botswork.me 就是对话窗口，登录你的 Bot Work 账号就能开始。任务由平台这边的 Bot Work 来跑：能读你附上的文件、能用工具干活，高风险动作一样会先弹审批卡等你确认。",
      "网页对话使用你自己连接的 API：保存一份服务商配置，或只为单个对话粘贴密钥。没有自有 API 时不能发送，页面会给出连接入口和商店入口。"
     ],
     "list": [
      "要登录才能用：未登录只能浏览公开页面，对话、上传、建机器人都要先登录。",
      "发送前先连接自有 API；用量在侧边栏底部账号卡与对话旁用量环查看。",
      "工作区存放你上传和助手保存的文件，单文件上限以页面提示为准；满了先下载需要的，再删除腾空间。",
      "文件与数据存放在平台上。若介意，可改用本地运行时，数据不离开你的机器。",
      "连不上、密钥无效或工作区满时，原因会明说——不会静默降级，也不会丢文件。"
     ]
    },
    {
     "h": "对话界面导览",
     "body": [
      "对话页就是 Bot Work 的主界面，桌面和手机是同一套布局：手机上侧边栏收成抽屉，从左上角按钮打开。"
     ],
     "steps": [
      [
       "顶栏三个按钮",
       "左边是侧边栏按钮；中间是当前机器人的头像和名字，点它会从右到左滑出你其他机器人的圆形头像，点哪个切哪个；右边的齿轮进设置。"
      ],
      [
       "侧边栏",
       "上面是会话列表：你所有机器人的会话都在一起列着，行尾标了属于哪个机器人，点一条就切过去。列表下面是前往行（文档、商店、设置）。"
      ],
      [
       "账号与用量",
       "侧边栏最底部是你的账号头像与名字，下方账号卡显示自有 API 状态与用量入口。"
      ],
      [
       "底部输入栏",
       "透明玻璃输入栏：左边回形针附文件，右边纸飞机发送。助手干活时进度会实时出现在对话里，需要你拍板的步骤会停下来等你点。"
      ]
     ]
    },
    {
     "h": "常见任务流",
     "steps": [
      [
       "发任务与审批",
       "在界面里新建会话、写下任务即可开跑。执行过程经事件流实时呈现；高风险动作（删文件、跑命令等）会先弹审批卡（中断），你点允许才继续，拒绝或超时都不会执行。"
      ],
      [
       "带附件干活",
       "点附件按钮上传文件（单个上限 10MB）。文件先暂存到运行时、拿到编号后再被任务引用；带脚本的格式只当附件下载，绝不在页面里内联打开。"
      ],
      [
       "让它记住事",
       "运行时有双层记忆：常驻记忆块与事实库。对话里值得记的事实会自动抽取入库，跨会话可召回；你可以在界面的记忆区查看与核对它记住了什么。"
      ],
      [
       "装插件扩能力",
       "插件可从链接或本地包安装。装不装得上先看签名：不在信任名单的签名会被直接拒绝；装好后还要逐项授权（grants）并启用，插件才能在会话里被调用。"
      ]
     ]
    },
    {
     "h": "常见问题",
     "list": [
      "发起任务回 503 engine-unavailable：还没配 AF_VENDOR / AF_MODEL，配好后重启运行时。",
      "Ollama 连不上：先确认本机 ollama 正在运行（默认 127.0.0.1:11434），且 AF_TRACK=local；地址不同改 AF_OLLAMA_BASE。",
      "审批卡一直没人批会怎样：默认 120 秒超时自动按拒绝处理（fail-closed），任务不会卡死；时长可经 AF_APPROVAL_TIMEOUT_MS 调整。"
     ]
    }
   ]
  },
  "quota": {
   "t": "额度与用量 · Bot Work",
   "h": "额度与用量",
   "sub": "Bot Work 不再提供托管模型和订阅套餐：对话用你自己的 API，商店照常保留。这一页说清费用归谁、用量在哪里看。",
   "blocks": [
    {
     "h": "费用归谁",
     "body": [
      "对话、工具调用等 AI 运行使用你自己连接的 API（BYOK），费用由你的服务商按其规则向你收取，Bot Work 不代收模型费，也没有积分或套餐额度。",
      "没有连接自有 API 时不能发送：页面会提示先连接，不会悄悄改用平台模型。可以在设置里保存自己的 API，也可以在商店购买 API 后按商品说明接入。"
     ]
    },
    {
     "h": "模型与上限",
     "list": [
      "可用模型取决于你连接的服务商与所选模型，Bot Work 不按档位限制模型。",
      "思考深度、工具与连接器按当前助手设置生效，与套餐无关。",
      "服务商限流、余额不足或密钥无效时，运行会停下并说明原因，不会静默换模型。",
      "用量在对话旁的用量环与完整用量页查看，口径是你自有 API 的输入/输出。",
      "商店商品、插件与钱包充值是平台收费，与模型费用分开计算。"
     ]
    },
    {
     "h": "在哪里看用量",
     "body": [
      "登录后在侧边栏底部账号卡与用量入口查看自有 API 状态；完整用量页显示本会话与累计的输入/输出。"
     ],
     "list": [
      "当前连接的服务商与模型",
      "本会话输入 / 输出用量",
      "钱包余额与商店订单"
     ]
    },
    {
     "h": "连不上或用量异常时",
     "list": [
      "检查密钥、模型名与接口地址是否正确，改完重新保存验证。",
      "到服务商处确认余额、限流与模型可用性。",
      "非自由网络下接口可能打不开，换网络后重试；草稿会保留。"
     ]
    }
   ]
  },
  "dev": {
   "t": "开发者文档 · Bot Work 文档",
   "h": "开发者文档",
   "sub": "框架的形状与扩展点。更深的实现细节见框架仓库 docs/ 各篇。",
   "blocks": [
    {
     "h": "架构总览",
     "list": [
      "内核（kernel）：Host 装配＋EventLog 事件日志。状态变更全入日志，会话状态可按日志重建——这是断线补发与崩溃恢复的根。",
      "网关（gateway）：模型调用的统一出口，管路由、计费归因与故障降级链（一家挂了轮内切下一家，并留下可见记录）。",
      "接入层（access）：十二家供应商适配器同构接入，各家的协议差（流式形状、错误码、能力声明）由适配器屏蔽；流式组装以供应商 call id 为调用身份。",
      "协议层（protocol）：HTTP＋SSE 协议服务器，把内核事件译成对齐 AG-UI 词汇的协议事件，并提供会话/run/中断/状态接口（见 API 参考）。",
      "工具体系（tools）：按风险分级；高风险动作必须经审批中断获准才执行。",
      "记忆（memory）：常驻块＋事实库双层，抽取与整合走网关调小模型，嵌入走本地 Ollama（可选）。",
      "插件（plugins）：签名信任＋授权生命周期，插件密钥由宿主代持、插件只见名字不见原文。",
      "沙箱与浏览器（sandbox / browser）：受限执行环境与带 viewer 的浏览器面，凭据在保险库、永不落盘于框架侧。"
     ]
    },
    {
     "h": "协议事件",
     "body": [
      "事件信封固定形状：{ v: 1, seq, sessionId, runId?, timestamp, type }。seq 在单会话内自 1 起单调递增，是断线补发的对齐锚。传输为 SSE：每条事件写成 id: <seq>、event: <type>、data: <envelope JSON>；断线重连时带 Last-Event-ID 头（或 ?fromSeq=）即按号补发缺口，其后转直播；无补发参数的新连接先给快照打底。连接有 15 秒心跳注释行保活。未知事件类型或不支持的协议版本会被明确拒绝，不静默错乱。"
     ],
     "table": {
      "head": [
       "事件",
       "含义"
      ],
      "rows": [
       [
        "RUN_STARTED / RUN_FINISHED / RUN_ERROR",
        "一轮任务的开始、结束与失败"
       ],
       [
        "STEP_STARTED / STEP_FINISHED",
        "单个步骤（工具步/推理步）的边界"
       ],
       [
        "TEXT_MESSAGE_START / CONTENT / END",
        "助手文本的流式三段"
       ],
       [
        "REASONING_MESSAGE_*",
        "推理内容的流式三段"
       ],
       [
        "TOOL_CALL_START / ARGS / END / RESULT",
        "工具调用的发起、参数、结束与结果"
       ],
       [
        "STATE_SNAPSHOT / STATE_DELTA",
        "共享状态全量快照与增量（JSON Merge Patch）"
       ],
       [
        "MESSAGES_SNAPSHOT",
        "消息列表快照"
       ],
       [
        "INTERRUPT_OPENED / INTERRUPT_RESOLVED",
        "中断（审批等）打开与裁决落定"
       ],
       [
        "ACTIVITY_SNAPSHOT / ACTIVITY_DELTA",
        "浏览器活卡的快照与增量"
       ]
      ]
     }
    },
    {
     "h": "中断与审批",
     "body": [
      "审批、补登录、敏感确认与浏览器接管共用同一条中断/恢复通道（kind 分别为 approval / login / sensitive-confirm / takeover）。中断打开后 run 在进程内挂起等裁决；裁决经 POST /api/interrupts/:id/resume 提交，decision 可为 approve / reject / edit（须带改后参数 editedArgs）/ confirm / cancel，可附 userSummary 说明「人做了什么」，恢复后回到同一个 run。无人裁决到截止时间自动按超时落定并 fail-closed，绝不默认放行。"
     ]
    },
    {
     "h": "插件开发",
     "list": [
      "安装三路：链接安装（url）、本地路径（path）、内联包（bundle），入口 POST /api/plugins/install。",
      "签名信任是硬门：签名者公钥须在 AF_PLUGIN_TRUSTED_KEYS（JSON：signer→Ed25519 公钥 PEM）里；缺省空名单＝一切安装拒绝，没有关闭开关。",
      "生命周期：install → grant（逐项授权，形状不对回 400）→ enable / disable → deprecate；有更新时经 review 查看、update 以 {accept} 裁决；运行期设置经 PUT settings 写入。",
      "插件拿不到宿主密钥原文：密钥以 AF_PLUGIN_SECRET_<NAME> 注入宿主，插件只按名引用、宿主代调用。"
     ]
    },
    {
     "h": "技能开发",
     "body": [
      "技能是可版本化的系统提示资产：每条技能是一段规程文本，按 bot 启用后自动进每轮的系统提示组装。组装顺序定版为：基线 → 记忆 → 技能 → 意图注记——技能是常驻规程，先于本轮的临时注记。技能提供者抛错不拦 run（该轮无技能文本照常跑）。"
     ]
    },
    {
     "h": "本地模型",
     "list": [
      "Ollama 适配器走 local 轨（AF_TRACK=local）；模型能力（是否支持工具、上下文长度等）经 Ollama 的 show 接口回读实测，不靠猜——补全型模板的模型会被判为不能派工具任务并明示。",
      "拉取管理：单飞（同时只拉一个）、进度可查、装完自动淘汰能力缓存；未装的模型不能被选用。",
      "向量嵌入：AF_EMBED_MODEL 与 AF_EMBED_DIM 都配齐才启用，记忆的语义召回才打开；不配则记忆只走原文路径，不假装有语义检索。"
     ]
    },
    {
     "h": "状态写入纪律",
     "body": [
      "客户端对会话状态只能做「预测式写入」：POST /api/sessions/:id/state 提交 JSON Patch 数组（可带 baseSeq 标明所据序号）。服务端在权威状态副本上先试算，路径不存在、补丁越界或形状不合一律 409 拒绝，并把拒绝入审计日志、广播权威快照供客户端回滚。客户端永远不需要、也不应该直接改服务端状态。"
     ]
    }
   ]
  },
  "apiref": {
   "t": "API 参考 · Bot Work 文档",
   "h": "API 参考",
   "sub": "BotWork 本体协议服务器的接口。逐端点对实现核实（框架 src/protocol/server.ts）。",
   "base": [
    "基址：你自己的运行时地址，默认 http://127.0.0.1:8787（AF_HOST / AF_PORT 可改）。请求与响应均为 JSON（事件流与文件读回除外）；错误统一形状 { error, message? } 或 { error, issues? }。",
    "鉴权：当前构建的协议 API 没有内置令牌鉴权，调用方身份由宿主装配固定——它的设计前提是只在本机回环或可信内网里访问。供应商 API key 只存在于运行时进程的环境变量，永不经这套 API 传输。需要跨网络访问时，请自行在前面加一层带鉴权的反向代理，不要把端口裸露到公网。"
   ],
   "groups": [
    {
     "h": "健康与会话",
     "rows": [
      [
       "GET",
       "/api/health",
       "存活探针。回 { status: \"ok\", protocol: 1, sessions: <current session count> }。"
      ],
      [
       "GET",
       "/api/sessions",
       "列出全部会话摘要：{ sessions: [{ id, status, runStatus?, summary?, messageCount, toolCallCount, updatedAt }] }。"
      ],
      [
       "POST",
       "/api/sessions",
       "建会话。请求体可带 { id } 自定 id（不带则服务端生成）；回 201 { id }；id 形状非法回 400 invalid-session-id。"
      ]
     ]
    },
    {
     "h": "运行与事件",
     "rows": [
      [
       "POST",
       "/api/sessions/:id/runs",
       "发起一轮任务。请求体 { task（必填）, taskKind: \"general\" | \"coding\"（缺省 general）, clientMsgId? }。回 202 { sessionId, accepted: true }。同会话已有 run 在飞回 409 run-active；未配模型引擎回 503 engine-unavailable；task 为空回 400 task-required。带 clientMsgId（≤256 字符）时按（会话, 键）幂等：重复提交回 202 { deduplicated: true, state }，不再重复开 run——同键即同一次提交，不要复用键发新任务。"
      ],
      [
       "GET",
       "/api/sessions/:id/events",
       "SSE 事件流。事件格式 id: <seq> / event: <type> / data: <envelope JSON>；带 Last-Event-ID 头或 ?fromSeq= 按号补发；无参数先发快照打底；15 秒心跳注释行。信封与事件词汇见开发者文档「协议事件」。"
      ],
      [
       "GET",
       "/api/sessions/:id/state",
       "读会话共享状态全量：{ state }。"
      ],
      [
       "POST",
       "/api/sessions/:id/state",
       "预测式状态写入。请求体 { patch: [JSON Patch 操作], baseSeq? }。成功回 200 { accepted: true }；被拒回 409 { error: \"state-write-rejected\", reason, path } 并广播权威快照；形状不合回 400 invalid-state-write。"
      ]
     ]
    },
    {
     "h": "中断（审批）",
     "rows": [
      [
       "POST",
       "/api/interrupts/:id/resume",
       "提交裁决。请求体 { decision: \"approve\" | \"reject\" | \"edit\" | \"confirm\" | \"cancel\", reason?, editedArgs?（decision=edit 时必填）, userSummary?, approver? }。成功回 200 { resolution }；形状不合回 400 invalid-resume；状态冲突回 409。超时无人裁决由服务端自动落定，不需要调用本接口。"
      ]
     ]
    },
    {
     "h": "目录与插件",
     "rows": [
      [
       "GET",
       "/api/catalog",
       "生成式 UI 组件目录：{ components: [...] }（供 render 工具与客户端渲染卡片）。"
      ],
      [
       "GET",
       "/api/plugins",
       "已装插件列表：{ plugins: [插件视图] }。插件视图含 id、name、version、state、trustTier、signer、manifestHash、description、manifest、grants、settings、source 等字段。"
      ],
      [
       "POST",
       "/api/plugins/install",
       "安装插件。请求体三选一：{ url } 链接安装 / { path } 本地安装 / { bundle } 内联包。成功回 200 { plugin }；校验不过回 422 { error, message, issues? }；三者都没给回 400 install-source-required。签名不在信任名单会被拒（fail-closed）。"
      ],
      [
       "GET",
       "/api/plugins/:id",
       "单个插件视图；不存在回 404 plugin-not-found。"
      ],
      [
       "DELETE",
       "/api/plugins/:id",
       "卸载插件，回卸载后的插件视图。"
      ],
      [
       "POST",
       "/api/plugins/:id/grant",
       "逐项授权。请求体 { grants }（缺失回 400 grants-required；形状非法回 400）。"
      ],
      [
       "POST",
       "/api/plugins/:id/enable",
       "启用插件。"
      ],
      [
       "POST",
       "/api/plugins/:id/disable",
       "停用插件。"
      ],
      [
       "POST",
       "/api/plugins/:id/deprecate",
       "标记弃用。"
      ],
      [
       "POST",
       "/api/plugins/:id/review",
       "审查待处理更新。"
      ],
      [
       "POST",
       "/api/plugins/:id/update",
       "裁决更新。请求体 { accept: true | false }。"
      ],
      [
       "PUT",
       "/api/plugins/:id/settings",
       "写插件设置。请求体 { values: {...} }（或直接给设置对象）。"
      ]
     ]
    },
    {
     "h": "记忆（只读面）",
     "rows": [
      [
       "GET",
       "/api/memory/status?botId=",
       "记忆状态与计数：{ botId, status, counts }。botId 缺省为装配的默认 bot。"
      ],
      [
       "GET",
       "/api/memory/blocks?botId=",
       "常驻记忆块：{ botId, blocks: [{ label, description, value, chars, limit, resident, updatedAt }] }。"
      ],
      [
       "GET",
       "/api/memory/facts?botId=&at=",
       "事实库当前态：{ botId, facts: [{ id, subject, predicate, object, validFrom, validTo, supersededBy, invalidatedReason, mergedFrom }], historyCount }。带 at（毫秒时间戳）则回该时点的事实态并在响应里回显 at。"
      ]
     ]
    },
    {
     "h": "上传与浏览器",
     "rows": [
      [
       "POST",
       "/api/uploads",
       "暂存一个文件。请求体为文件裸字节（不是表单），文件名经 x-file-name 头传（URL 编码），Content-Type 作为 mime。单个上限 10MB，超限回 413 upload-too-large。成功回 201 { uploadId, name, size, mime, classification }。"
      ],
      [
       "GET",
       "/api/uploads/:id",
       "按暂存时的绑定读回文件字节。图片/可读文本类内联返回，其余（活动格式、可执行体）强制 attachment 下载并带 nosniff；绑定不符与不存在同形回 404 upload-not-found。"
      ],
      [
       "GET",
       "/api/viewer/ws",
       "浏览器活卡的 WebSocket 升级端点（画面流与接管协商）；仅在装配了浏览器面时可用，普通 HTTP 请求回 501。"
      ],
      [
       "GET",
       "/",
       "PWA 壳页面（运行时自带的网页界面）。"
      ]
     ]
    }
   ],
   "note": "本页只收录协议服务器当前构建里真实存在的端点；装配未开启的面（插件/记忆/上传/浏览器）对应路径回 404 not-found，属预期行为。",
   "byok": {
    "h": "使用自己的 API",
    "body": [
     "对话使用你自己的 API：先在账号中心「我的 API」保存一份服务商配置（服务商、模型、接口地址与密钥），账号下每个助手都用它；也可以只为单个对话粘贴密钥。",
     "用哪把密钥顺序固定：单个对话粘贴的优先，其次是保存的「我的 API」。没有可用密钥时不能发送，绝不静默改用平台模型；密钥被服务商拒绝时运行停下并报错。"
    ],
    "list": [
     "保存之前会先验一遍：拿你要存的配置去问一次供应商，验不过就不保存，并把原因分开说清——地址不对或不安全、钥被拒绝、模型不在供应商的列表里、或者根本连不上。",
     "可选项共 12 个：11 家供应商的官方接口，外加一个自定义接口（填任何兼容的接口地址）。在你自己机器上跑的 Ollama 不在列表里——它在你的机器上，网站这边连不到它。",
     "钥只会被使用，不会被显示：保存之后，页面上只看得到掩码和末 4 位，完整的钥不会出现在任何页面或记录里。",
     "想换模型或供应商时，钥那一栏可以留空：留空表示沿用已经存好的钥，系统会拿它重新验一遍再保存。",
     "选择「停用并删除密钥」会同时删除配置与密钥；之后需重新连接自有 API 才能发送。没有「停用但保留」状态。"
    ]
   }
  }
 },
 "en": {
  "metaT": "Docs · Bot Work",
  "h": "Bot Work Docs",
  "sub": "User guide, developer docs and the API reference. Start right on the web, or install the runtime on your own machine with the user guide — then go deeper as needed.",
  "cols": [
   [
    "User guide",
    "Install, configure a provider, run your first task. For every user.",
    "/guide"
   ],
   [
    "Developer docs",
    "Architecture, protocol events, plugin & skill development, local models. For people extending the framework.",
    "/dev"
   ],
   [
    "API reference",
    "The BotWork runtime (protocol server) HTTP + SSE API, endpoint by endpoint with parameters and shapes.",
    "/api"
   ],
   [
    "Your own API & usage",
    "How to connect your own API, where to see usage, and how the store and wallet work.",
    "/quota"
   ]
  ],
  "quickT": "Quick start (3 steps)",
  "quick": [
   [
    "Download & install",
    "On the download page pick the “Framework package” line for your platform; verify the published SHA-256 before unpacking."
   ],
   [
    "Configure a model",
    "Set AF_VENDOR, AF_MODEL and the provider’s API key for the runtime process (see “Configure a provider” in the guide). Local Ollama needs no key."
   ],
   [
    "Open the UI and send a task",
    "The runtime serves its UI and API on 127.0.0.1:8787 by default; open it to create sessions, send tasks and decide approval cards."
   ]
  ],
  "navHere": "This page",
  "guide": {
   "t": "User Guide · Bot Work Docs",
   "h": "User Guide",
   "sub": "From install to your first completed task.",
   "blocks": [
    {
     "h": "Install in three steps",
     "steps": [
      [
       "Download",
       "On the download page, pick the framework package for your platform. Volunteers running a node pick the “Node pack (volunteers)” line instead — the two lines are listed and verified separately."
      ],
      [
       "Verify",
       "Match the SHA-256 in the release manifest against your file; signature checks run automatically in the installer. Do not install on a mismatch."
      ],
      [
       "Install & pair",
       "Run the installer and pair the device with your Bot Work account. The device is then managed under your account and can be revoked any time in Account Center → Signed-in devices."
      ]
     ]
    },
    {
     "h": "Start the runtime",
     "body": [
      "The client ships with the runtime built in. For the manual form (a server, or an unpacked botwork.zip), run the protocol server under a process guard:"
     ],
     "code": "pm2 start dist/src/server-main.js --name botwork\n# or the bundled CLI as a service: node dist/src/runtime/entry.js install && node dist/src/runtime/entry.js start",
     "list": [
      "It listens on 127.0.0.1:8787 by default (AF_HOST / AF_PORT change it); opening that address in a browser gives you the PWA UI.",
      "With no model configured the service still starts, but runs answer 503 with an explicit engine-unavailable — configure a provider first (next section).",
      "Everything stays on your machine: AF_DATA_DIR (default ./data) holds the event log and memory; AF_WORKSPACE (default ./workspace) is the task workspace."
     ]
    },
    {
     "h": "Configure a provider",
     "body": [
      "The runtime picks one provider and one model through environment variables. Restart the process after changing them. A provider’s API key goes only into the runtime process’s environment — it never travels through any web page or API. The provider directory now lists 13 rows: 12 providers plus one BotWork in-house row. Every cloud vendor’s endpoint and protocol has been probe-verified up to the authentication boundary — add a real key to use it (live verification with real keys follows per vendor as credentials arrive); the local Ollama track is already verified with real calls:"
     ],
     "table": {
      "head": [
       "Provider",
       "Credential env var",
       "Notes"
      ],
      "rows": [
       [
        "OpenAI\nAF_VENDOR=openai",
        "OPENAI_API_KEY",
        "OpenAI official API; Access verified up to the auth boundary; live key check pending credentials"
       ],
       [
        "Anthropic · Claude\nAF_VENDOR=anthropic",
        "ANTHROPIC_API_KEY",
        "Anthropic official API; Native Messages API (no compatibility layer); Access verified up to the auth boundary; live key check pending credentials"
       ],
       [
        "Google · Gemini\nAF_VENDOR=google",
        "GEMINI_API_KEY",
        "Google official API; Uses Google’s official OpenAI-compatible endpoint; Access verified up to the auth boundary; live key check pending credentials"
       ],
       [
        "xAI · Grok\nAF_VENDOR=xai",
        "XAI_API_KEY",
        "xAI official API; Access verified up to the auth boundary; live key check pending credentials"
       ],
       [
        "Mistral AI\nAF_VENDOR=mistral",
        "MISTRAL_API_KEY",
        "Mistral AI official API; Access verified up to the auth boundary; live key check pending credentials"
       ],
       [
        "Cohere · Command\nAF_VENDOR=cohere",
        "COHERE_API_KEY",
        "Cohere official API; Uses Cohere’s official compatibility API (not the native /v2 shape); Access verified up to the auth boundary; live key check pending credentials"
       ],
       [
        "DeepSeek\nAF_VENDOR=deepseek",
        "DEEPSEEK_API_KEY",
        "DeepSeek official API; Access verified up to the auth boundary; live key check pending credentials"
       ],
       [
        "Alibaba Cloud · Qwen\nAF_VENDOR=qwen",
        "DASHSCOPE_API_KEY",
        "Alibaba Cloud DashScope (Qwen); Access verified up to the auth boundary; live key check pending credentials"
       ],
       [
        "Moonshot AI · Kimi\nAF_VENDOR=kimi",
        "MOONSHOT_API_KEY",
        "Moonshot (Kimi); Access verified up to the auth boundary; live key check pending credentials"
       ],
       [
        "Zhipu AI · GLM\nAF_VENDOR=glm",
        "GLM_API_KEY",
        "Zhipu GLM; Access verified up to the auth boundary; live key check pending credentials"
       ],
       [
        "OpenRouter (aggregator)\nAF_VENDOR=openrouter",
        "OPENROUTER_API_KEY",
        "OpenRouter aggregator; Access verified up to the auth boundary; live key check pending credentials"
       ],
       [
        "Ollama (local)\nAF_VENDOR=ollama",
        "OLLAMA_API_KEY",
        "Local / LAN Ollama; AF_TRACK must be local; Local track live-verified with real calls; no key needed for local runs"
       ],
       [
        "BotWork (in-house)\nAF_VENDOR=ollama (in-house model)",
        "—",
        "In-house model hosted on the local Ollama track (GGUF); no separate endpoint or credentials. Preset — registration-path verified"
       ]
      ]
     },
     "code": "AF_VENDOR=deepseek\nAF_MODEL=deepseek-chat\nAF_TRACK=chat\nDEEPSEEK_API_KEY=<your key>",
     "list": [
      "AF_TRACK is the channel track: chat for cloud vendors, local for Ollama. A wrong track finds no adapter and the run fails with the reason written out.",
      "The bundled botwork.env.example lists every AF_* variable — fill it in as-is."
     ]
    },
    {
     "h": "Use it right on the web (your own API)",
     "body": [
      "If you don't want to install the runtime, use it on the web: open botswork.me and you land in the chat window — sign in with your Bot Work account and start. Tasks run on the platform's Bot Work: it can read the files you attach and work with tools, and high-risk actions still raise an approval card for you to decide first.",
      "Web chat runs on the API you connect: save one provider configuration, or paste a key for a single conversation. With no own API you cannot send; the page offers connect and store entries."
     ],
     "list": [
      "Sign-in required: signed-out visitors can only browse public pages — chatting, uploads and creating bots all need an account.",
      "Connect your own API before sending; usage lives in the sidebar account card and the ring beside the composer.",
      "The workspace holds files you upload and the assistant saves, with per-file limits as shown on the page; when it fills, download what you need, then delete to make room.",
      "Files and data are stored on the platform. If that matters to you, run the local runtime instead — your data never leaves your machine.",
      "Connection failures, bad keys or a full workspace are stated plainly — nothing is silently downgraded and no file is dropped."
     ]
    },
    {
     "h": "A tour of the chat window",
     "body": [
      "The chat page is Bot Work's main surface, with the same layout on desktop and phone: on a phone the sidebar becomes a drawer, opened from the button at the top left."
     ],
     "steps": [
      [
       "Three buttons in the top bar",
       "On the left, the sidebar button. In the middle, the current bot's avatar and name — tap it and your other bots' round avatars slide out from the right; tap one to switch. The gear on the right opens settings."
      ],
      [
       "The sidebar",
       "At the top is the session list: sessions from all your bots are listed together, each row tagged with the bot it belongs to — tap one to jump to it. Below the list are the go-to rows (Docs, Store, Settings)."
      ],
      [
       "Account & usage",
       "At the very bottom of the sidebar are your account avatar and name; the account card under them shows your own-API status and the usage entry."
      ],
      [
       "The input bar",
       "A transparent glass input bar: the paperclip on the left attaches files, the paper plane on the right sends. Progress streams into the conversation as the assistant works, and steps that need your call pause and wait for you."
      ]
     ]
    },
    {
     "h": "Common task flows",
     "steps": [
      [
       "Send a task, decide approvals",
       "Create a session in the UI, describe the task, and it runs. Progress streams in live; high-risk actions (deleting files, running commands, …) raise an approval card (an interrupt) first — nothing executes unless you allow it, and a rejection or a timeout never executes it."
      ],
      [
       "Work with attachments",
       "Use the attach button to upload files (10MB per file). Files are staged in the runtime and referenced by id in the task; scriptable formats are download-only and never opened inline in a page."
      ],
      [
       "Let it remember",
       "The runtime keeps two memory layers: resident blocks and a fact store. Facts worth keeping are extracted automatically and can be recalled across sessions; you can inspect what it remembers in the memory view."
      ],
      [
       "Extend it with plugins",
       "Plugins install from a link or a local package. Installation checks the signature first: a signer outside the trust list is rejected outright. After installing you still grant permissions item by item and enable the plugin before sessions can call it."
      ]
     ]
    },
    {
     "h": "Troubleshooting",
     "list": [
      "Runs answer 503 engine-unavailable: AF_VENDOR / AF_MODEL are not set yet — set them and restart the runtime.",
      "Ollama unreachable: make sure Ollama is running locally (127.0.0.1:11434 by default) and AF_TRACK=local; use AF_OLLAMA_BASE for a different address.",
      "What if nobody answers an approval card: after 120 seconds by default it resolves as a timeout and fails closed — the task never hangs forever. Tune it with AF_APPROVAL_TIMEOUT_MS."
     ]
    }
   ]
  },
  "quota": {
   "t": "Quota & usage · Bot Work",
   "h": "Quota & usage",
   "sub": "Bot Work no longer offers hosted models or subscription plans: chat runs on your own API, and the store stays. This page explains who charges what and where usage lives.",
   "blocks": [
    {
     "h": "Who charges what",
     "body": [
      "Chat and tool runs use the API you connect (BYOK). Your provider charges you under its own rules; Bot Work does not collect model fees and has no credits or plan quota.",
      "With no own API connected you cannot send: the page asks you to connect first and never silently switches to a platform model. Save your own API in settings, or buy one in the store and connect it as the product describes."
     ]
    },
    {
     "h": "Models and limits",
     "list": [
      "Available models depend on your provider and chosen model; Bot Work does not gate models by tier.",
      "Thinking depth, tools and connectors follow the current assistant’s settings, unrelated to any plan.",
      "Provider rate limits, low balance or a bad key stop the run with the reason stated — never a silent model swap.",
      "Usage shows in the ring beside the composer and on the full usage page, counted as your own API’s input/output.",
      "Store products, plugins and wallet top-ups are platform charges, separate from model fees."
     ]
    },
    {
     "h": "Where to check usage",
     "body": [
      "After signing in, the account card at the bottom of the sidebar and the usage entry show your own-API status; the full usage page shows session and total input/output."
     ],
     "list": [
      "Connected provider and model",
      "This conversation’s input / output usage",
      "Wallet balance and store orders"
     ]
    },
    {
     "h": "When it will not connect or usage looks wrong",
     "list": [
      "Check the key, model name and endpoint, then save again to re-verify.",
      "Confirm balance, rate limits and model availability with your provider.",
      "On a restricted network the endpoint may not open; retry on another network — your draft is kept."
     ]
    }
   ]
  },
  "dev": {
   "t": "Developer Docs · Bot Work Docs",
   "h": "Developer Docs",
   "sub": "The shape of the framework and its extension points. Deeper implementation notes live in the framework repo’s docs/.",
   "blocks": [
    {
     "h": "Architecture at a glance",
     "list": [
      "Kernel: Host assembly + an EventLog. Every state change lands in the log; session state can be rebuilt from it — the root of reconnect replay and crash recovery.",
      "Gateway: the single exit for model calls — routing, billing attribution and a failover chain (one vendor down, the run switches within the turn, visibly).",
      "Access: twelve provider adapters behind one shape; each vendor’s protocol quirks (stream shapes, error codes, capability claims) are absorbed by its adapter. Stream assembly keys calls by the provider’s call id.",
      "Protocol: an HTTP + SSE protocol server translating kernel events into an AG-UI-aligned event vocabulary, plus the session / run / interrupt / state endpoints (see the API reference).",
      "Tools: risk-graded; high-risk actions must pass an approval interrupt before executing.",
      "Memory: resident blocks + a fact store; extraction and consolidation call a small model through the gateway, embeddings use local Ollama (optional).",
      "Plugins: signature trust + a grants lifecycle; plugin secrets are held by the host — plugins see names, never values.",
      "Sandbox & browser: a restricted execution environment and a browser face with a viewer; credentials live in a vault and are never written to disk on the framework side."
     ]
    },
    {
     "h": "Protocol events",
     "body": [
      "The event envelope is fixed: { v: 1, seq, sessionId, runId?, timestamp, type }. seq increases monotonically within a session and anchors reconnect replay. Transport is SSE: each event is written as id: <seq>, event: <type>, data: <envelope JSON>. Reconnect with a Last-Event-ID header (or ?fromSeq=) to replay the gap, then go live; connections without a replay parameter start from a snapshot. A heartbeat comment line is written every 15 seconds. Unknown event types or unsupported protocol versions are rejected loudly, never silently mangled."
     ],
     "table": {
      "head": [
       "Event",
       "Meaning"
      ],
      "rows": [
       [
        "RUN_STARTED / RUN_FINISHED / RUN_ERROR",
        "A task run begins, ends, or fails"
       ],
       [
        "STEP_STARTED / STEP_FINISHED",
        "Boundaries of a single step (tool or reasoning)"
       ],
       [
        "TEXT_MESSAGE_START / CONTENT / END",
        "The three phases of streamed assistant text"
       ],
       [
        "REASONING_MESSAGE_*",
        "The three phases of streamed reasoning content"
       ],
       [
        "TOOL_CALL_START / ARGS / END / RESULT",
        "A tool call’s start, arguments, end and result"
       ],
       [
        "STATE_SNAPSHOT / STATE_DELTA",
        "Full shared-state snapshot and deltas (JSON Merge Patch)"
       ],
       [
        "MESSAGES_SNAPSHOT",
        "A snapshot of the message list"
       ],
       [
        "INTERRUPT_OPENED / INTERRUPT_RESOLVED",
        "An interrupt (approval, …) opens and is decided"
       ],
       [
        "ACTIVITY_SNAPSHOT / ACTIVITY_DELTA",
        "Browser live-card snapshot and deltas"
       ]
      ]
     }
    },
    {
     "h": "Interrupts & approvals",
     "body": [
      "Approvals, login prompts, sensitive confirmations and browser takeovers share one interrupt/resume channel (kinds: approval / login / sensitive-confirm / takeover). When an interrupt opens, the run suspends in-process awaiting a decision. Decisions are submitted via POST /api/interrupts/:id/resume with decision approve / reject / edit (editedArgs required) / confirm / cancel, optionally with a userSummary of what the human did; resumption returns to the same run. If nobody decides before the deadline it resolves as a timeout and fails closed — nothing is ever approved by default."
     ]
    },
    {
     "h": "Developing plugins",
     "list": [
      "Three install routes: by link (url), by local path (path), or inline bundle (bundle), all via POST /api/plugins/install.",
      "Signature trust is a hard gate: the signer’s public key must be in AF_PLUGIN_TRUSTED_KEYS (JSON: signer → Ed25519 public key PEM). The default empty list rejects every install; there is no off switch.",
      "Lifecycle: install → grant (item-by-item; a malformed grants shape returns 400) → enable / disable → deprecate; pending updates go through review, then update with {accept}; runtime settings are written via PUT settings.",
      "Plugins never see host secret values: secrets are injected into the host as AF_PLUGIN_SECRET_<NAME>; plugins reference them by name and the host calls on their behalf."
     ]
    },
    {
     "h": "Developing skills",
     "body": [
      "A skill is a versioned system-prompt asset: a procedure text that, once enabled for a bot, joins every turn’s system-prompt assembly automatically. The assembly order is fixed: baseline → memory → skills → intent note — skills are standing procedure and come before the turn’s temporary notes. A failing skill provider never blocks a run (the turn proceeds without skill text)."
     ]
    },
    {
     "h": "Local models",
     "list": [
      "The Ollama adapter runs on the local track (AF_TRACK=local). Model capabilities (tool support, context length, …) are read back from Ollama’s show endpoint and measured, not guessed — a model whose template is completion-only is judged unfit for tool tasks, with the reason stated.",
      "Pull management: single-flight (one pull at a time), progress is queryable, and the capability cache is invalidated as soon as a pull finishes. A model that is not installed cannot be selected.",
      "Vector embeddings: enabled only when both AF_EMBED_MODEL and AF_EMBED_DIM are set; semantic recall in memory turns on with them. Without them memory walks the literal path only — it never pretends to do semantic search."
     ]
    },
    {
     "h": "State-write discipline",
     "body": [
      "Clients may only write session state predictively: POST /api/sessions/:id/state with a JSON Patch array (optionally baseSeq marking the sequence it is based on). The server trial-applies the patch on a copy of the authoritative state; a missing path, an out-of-range patch or a malformed shape is rejected with 409, the rejection is written to the audit log, and the authoritative snapshot is broadcast so the client can roll back. Clients never need to — and must not — mutate server state directly."
     ]
    }
   ]
  },
  "apiref": {
   "t": "API Reference · Bot Work Docs",
   "h": "API Reference",
   "sub": "The BotWork runtime protocol server, verified endpoint by endpoint against the implementation (src/protocol/server.ts in the framework).",
   "base": [
    "Base URL: your own runtime’s address, http://127.0.0.1:8787 by default (AF_HOST / AF_PORT change it). Requests and responses are JSON (except the event stream and file downloads); errors use the shape { error, message? } or { error, issues? }.",
    "Authentication: the protocol API in the current build has no built-in token authentication; the caller identity is fixed by the host assembly. It is designed to be reached on loopback or a trusted LAN only. Provider API keys exist solely in the runtime process’s environment and never travel through this API. If you need network access, put your own authenticated reverse proxy in front — do not expose the port directly to the internet."
   ],
   "groups": [
    {
     "h": "Health & sessions",
     "rows": [
      [
       "GET",
       "/api/health",
       "Liveness probe. Returns { status: \"ok\", protocol: 1, sessions: <current session count> }."
      ],
      [
       "GET",
       "/api/sessions",
       "All session summaries: { sessions: [{ id, status, runStatus?, summary?, messageCount, toolCallCount, updatedAt }] }."
      ],
      [
       "POST",
       "/api/sessions",
       "Create a session. Body may carry { id } to choose the id (server-generated otherwise). Returns 201 { id }; a malformed id returns 400 invalid-session-id."
      ]
     ]
    },
    {
     "h": "Runs & events",
     "rows": [
      [
       "POST",
       "/api/sessions/:id/runs",
       "Start a run. Body { task (required), taskKind: \"general\" | \"coding\" (default general), clientMsgId? }. Returns 202 { sessionId, accepted: true }. A session with a run in flight returns 409 run-active; no model engine configured returns 503 engine-unavailable; an empty task returns 400 task-required. With clientMsgId (≤256 chars) submission is idempotent per (session, key): a repeat returns 202 { deduplicated: true, state } and never starts a second run — a key means one submission, do not reuse keys for new tasks."
      ],
      [
       "GET",
       "/api/sessions/:id/events",
       "The SSE event stream. Wire format: id: <seq> / event: <type> / data: <envelope JSON>. Send Last-Event-ID (or ?fromSeq=) to replay the gap; without it a snapshot is sent first. Heartbeat comment lines every 15s. Envelope and event vocabulary: see “Protocol events” in the developer docs."
      ],
      [
       "GET",
       "/api/sessions/:id/state",
       "Read the full shared session state: { state }."
      ],
      [
       "POST",
       "/api/sessions/:id/state",
       "Predictive state write. Body { patch: [JSON Patch ops], baseSeq? }. Success: 200 { accepted: true }. Rejection: 409 { error: \"state-write-rejected\", reason, path } plus an authoritative snapshot broadcast; malformed body: 400 invalid-state-write."
      ]
     ]
    },
    {
     "h": "Interrupts (approvals)",
     "rows": [
      [
       "POST",
       "/api/interrupts/:id/resume",
       "Submit a decision. Body { decision: \"approve\" | \"reject\" | \"edit\" | \"confirm\" | \"cancel\", reason?, editedArgs? (required when decision=edit), userSummary?, approver? }. Success: 200 { resolution }. Malformed: 400 invalid-resume; state conflict: 409. Timeout decisions are resolved by the server itself — no call needed."
      ]
     ]
    },
    {
     "h": "Catalog & plugins",
     "rows": [
      [
       "GET",
       "/api/catalog",
       "The generative-UI component catalog: { components: [...] } (used by the render tool and clients drawing cards)."
      ],
      [
       "GET",
       "/api/plugins",
       "Installed plugins: { plugins: [plugin view] }. A plugin view carries id, name, version, state, trustTier, signer, manifestHash, description, manifest, grants, settings, source and more."
      ],
      [
       "POST",
       "/api/plugins/install",
       "Install a plugin. Body is one of { url } (by link) / { path } (local) / { bundle } (inline). Success: 200 { plugin }. Validation failure: 422 { error, message, issues? }. None of the three given: 400 install-source-required. A signer outside the trust list is rejected (fail-closed)."
      ],
      [
       "GET",
       "/api/plugins/:id",
       "One plugin view; missing plugin: 404 plugin-not-found."
      ],
      [
       "DELETE",
       "/api/plugins/:id",
       "Uninstall; returns the plugin view after uninstall."
      ],
      [
       "POST",
       "/api/plugins/:id/grant",
       "Grant permissions item by item. Body { grants } (missing: 400 grants-required; malformed shape: 400)."
      ],
      [
       "POST",
       "/api/plugins/:id/enable",
       "Enable the plugin."
      ],
      [
       "POST",
       "/api/plugins/:id/disable",
       "Disable the plugin."
      ],
      [
       "POST",
       "/api/plugins/:id/deprecate",
       "Mark deprecated."
      ],
      [
       "POST",
       "/api/plugins/:id/review",
       "Review a pending update."
      ],
      [
       "POST",
       "/api/plugins/:id/update",
       "Decide an update. Body { accept: true | false }."
      ],
      [
       "PUT",
       "/api/plugins/:id/settings",
       "Write plugin settings. Body { values: {...} } (or the settings object directly)."
      ]
     ]
    },
    {
     "h": "Memory (read-only face)",
     "rows": [
      [
       "GET",
       "/api/memory/status?botId=",
       "Memory status and counts: { botId, status, counts }. botId defaults to the assembly’s default bot."
      ],
      [
       "GET",
       "/api/memory/blocks?botId=",
       "Resident memory blocks: { botId, blocks: [{ label, description, value, chars, limit, resident, updatedAt }] }."
      ],
      [
       "GET",
       "/api/memory/facts?botId=&at=",
       "The fact store’s current state: { botId, facts: [{ id, subject, predicate, object, validFrom, validTo, supersededBy, invalidatedReason, mergedFrom }], historyCount }. With at (millisecond timestamp) it returns the facts as of that moment and echoes at in the response."
      ]
     ]
    },
    {
     "h": "Uploads & browser",
     "rows": [
      [
       "POST",
       "/api/uploads",
       "Stage one file. The body is the raw file bytes (not a form); the file name travels in the x-file-name header (URL-encoded) and Content-Type becomes the mime. Cap is 10MB per file; over it: 413 upload-too-large. Success: 201 { uploadId, name, size, mime, classification }."
      ],
      [
       "GET",
       "/api/uploads/:id",
       "Read a staged file back under its staging binding. Images and readable text are served inline; everything else (active formats, executables) is forced to an attachment download with nosniff. A binding mismatch and a missing id return the same 404 upload-not-found."
      ],
      [
       "GET",
       "/api/viewer/ws",
       "WebSocket upgrade endpoint for the browser live card (frame stream and takeover negotiation); available only when the browser face is assembled — plain HTTP requests get 501."
      ],
      [
       "GET",
       "/",
       "The PWA shell page (the runtime’s own web UI)."
      ]
     ]
    }
   ],
   "note": "This page lists only endpoints that exist in the protocol server’s current build. Faces that are not assembled (plugins / memory / uploads / browser) answer 404 not-found on their paths — that is expected behavior.",
   "byok": {
    "h": "Use your own API",
    "body": [
     "Chat runs on your own API: save one provider configuration (provider, model, endpoint and key) under “My API” in Account Center and every bot you own uses it, or paste a key for a single conversation.",
     "Which key is used follows a fixed order: a key pasted for one conversation first, then your saved “My API”. With no usable key you cannot send — never a silent switch to a platform model; a key the provider rejects stops the run with its error."
    ],
    "list": [
     "Saving verifies first: the configuration is tried against the provider before anything is stored. If it fails, nothing is saved and the reason is stated plainly — the address is invalid or unsafe, the key was rejected, the model is not on the provider's list, or the provider cannot be reached.",
     "There are 12 choices: the official endpoints of 11 providers, plus one custom endpoint (any compatible API address). An Ollama running on your own machine is not on the list — it lives on your machine, where this site cannot reach it.",
     "Your key is only ever used, never shown: after saving, pages display only a mask and the last 4 characters, and the full key never appears on any page or in any record.",
     "To change the model or provider, you may leave the key field empty: empty means “keep the key already saved”, and it is verified again before the change is stored.",
     "Choosing “Disable and delete key” removes the configuration and key together; reconnect your own API before sending again. There is no disabled-but-kept state."
    ]
   }
  }
 },
 "tw": {
  "metaT": "文件 · Bot Work",
  "h": "Bot Work 文件",
  "sub": "使用文件、開發者文件與 API 參考。可以先在網頁上直接用，也可以按使用文件把執行環境裝到自己的機器上，再按需要往深處走。",
  "cols": [
   [
    "使用者指南",
    "安裝、設定供應商、跑通第一件任務。適合所有使用者。",
    "/guide"
   ],
   [
    "開發者文件",
    "架構、協定事件、外掛程式與技能開發、本機模型。適合要擴充框架的人。",
    "/dev"
   ],
   [
    "API 參考",
    "BotWork 執行階段（協定伺服器）的 HTTP + SSE API，逐端點列出參數與形狀。",
    "/api"
   ],
   [
    "自有 API 與用量",
    "自有 API 怎麼連、用量在哪裡看，商店與錢包怎麼算。",
    "/quota"
   ]
  ],
  "quickT": "快速開始（3 步驟）",
  "quick": [
   [
    "下載並安裝",
    "在 下載頁面選擇符合你的平台的「框架包下載」線；解壓前請核對公布的 SHA-256。"
   ],
   [
    "設定模型",
    "為執行階段程序設定 AF_VENDOR、AF_MODEL 與供應商的 API 金鑰（見指南的「設定供應商」）。本機 Ollama 無需金鑰。"
   ],
   [
    "開啟介面並送出任務",
    "執行階段預設在 127.0.0.1:8787 提供介面與 API；開啟它即可建立工作階段、送出任務並處理核准卡。"
   ]
  ],
  "navHere": "本頁",
  "guide": {
   "t": "使用者指南 · Bot Work 文件",
   "h": "使用者指南",
   "sub": "從安裝到完成第一件任務。",
   "blocks": [
    {
     "h": "三步驟安裝",
     "steps": [
      [
       "下載",
       "在 下載頁面，選擇符合你的平台的框架包。運行節點的志願者改選「節點包（志願者）」線——兩條線分開列示並各自驗證。"
      ],
      [
       "驗證",
       "將發佈清單中的 SHA-256 與你的檔案核對；簽章檢查會由安裝程式自動執行。若不一致，請勿安裝。"
      ],
      [
       "安裝並配對",
       "執行安裝程式，並用你的 Bot Work 帳號完成裝置配對。之後這台裝置即歸你的帳號管理，可隨時在帳號中心 → 已登入的裝置中撤銷。"
      ]
     ]
    },
    {
     "h": "啟動執行階段",
     "body": [
      "用戶端內建執行階段。若採手動形式（伺服器，或解壓縮後的 botwork.zip），請在程序守護下運行協定伺服器："
     ],
     "code": "pm2 start dist/src/server-main.js --name botwork\n# 或用包內 CLI 常駐：node dist/src/runtime/entry.js install && node dist/src/runtime/entry.js start",
     "list": [
      "預設監聽 127.0.0.1:8787（可用 AF_HOST / AF_PORT 變更）；在瀏覽器開啟該位址即是 PWA 介面。",
      "未設定模型時服務仍會啟動，但運行會回 503 並明確顯示 engine-unavailable——請先設定供應商（下一節）。",
      "所有資料都留在你的機器上：AF_DATA_DIR（預設 ./data）存放事件紀錄與記憶；AF_WORKSPACE（預設 ./workspace）是任務工作區。"
     ]
    },
    {
     "h": "設定供應商",
     "body": [
      "執行階段透過環境變數選一家供應商與一個模型。變更後請重新啟動程序。供應商的 API 金鑰只會寫入執行階段程序的環境——絕不會經由任何網頁或 API 傳輸。供應商目錄現共 13 行：12 家供應商與 BotWork 自研一行。雲端廠商的端點與協議均已實探驗證至憑證邊界，填入真實金鑰即可使用（真金鑰實打隨憑證逐家進行）；Ollama 本機軌已通過真實呼叫驗證："
     ],
     "table": {
      "head": [
       "供應商",
       "憑證環境變數",
       "備註"
      ],
      "rows": [
       [
        "OpenAI\nAF_VENDOR=openai",
        "OPENAI_API_KEY",
        "OpenAI 官方 API；接入已驗（至憑證邊界）；真金鑰實打待憑證"
       ],
       [
        "Anthropic · Claude\nAF_VENDOR=anthropic",
        "ANTHROPIC_API_KEY",
        "Anthropic 官方 API；原生 Messages API（不走相容層）；接入已驗（至憑證邊界）；真金鑰實打待憑證"
       ],
       [
        "Google · Gemini\nAF_VENDOR=google",
        "GEMINI_API_KEY",
        "Google 官方 API；走 Google 官方 OpenAI 相容端點；接入已驗（至憑證邊界）；真金鑰實打待憑證"
       ],
       [
        "xAI · Grok\nAF_VENDOR=xai",
        "XAI_API_KEY",
        "xAI 官方 API；接入已驗（至憑證邊界）；真金鑰實打待憑證"
       ],
       [
        "Mistral AI\nAF_VENDOR=mistral",
        "MISTRAL_API_KEY",
        "Mistral AI 官方 API；接入已驗（至憑證邊界）；真金鑰實打待憑證"
       ],
       [
        "Cohere · Command\nAF_VENDOR=cohere",
        "COHERE_API_KEY",
        "Cohere 官方 API；走 Cohere 官方相容 API（非原生 /v2）；接入已驗（至憑證邊界）；真金鑰實打待憑證"
       ],
       [
        "DeepSeek（深度求索）\nAF_VENDOR=deepseek",
        "DEEPSEEK_API_KEY",
        "DeepSeek 官方 API；接入已驗（至憑證邊界）；真金鑰實打待憑證"
       ],
       [
        "阿里雲 Alibaba Cloud · 通義千問\nAF_VENDOR=qwen",
        "DASHSCOPE_API_KEY",
        "阿里雲 DashScope（Qwen）；接入已驗（至憑證邊界）；真金鑰實打待憑證"
       ],
       [
        "Moonshot AI · Kimi\nAF_VENDOR=kimi",
        "MOONSHOT_API_KEY",
        "Moonshot（Kimi）；接入已驗（至憑證邊界）；真金鑰實打待憑證"
       ],
       [
        "智譜 AI · GLM\nAF_VENDOR=glm",
        "GLM_API_KEY",
        "Zhipu GLM；接入已驗（至憑證邊界）；真金鑰實打待憑證"
       ],
       [
        "OpenRouter（聚合）\nAF_VENDOR=openrouter",
        "OPENROUTER_API_KEY",
        "OpenRouter 聚合服務；接入已驗（至憑證邊界）；真金鑰實打待憑證"
       ],
       [
        "Ollama（本地）\nAF_VENDOR=ollama",
        "OLLAMA_API_KEY",
        "本機／區域網路 Ollama；AF_TRACK 必須填 local；本機軌已實打驗證；本機運行可免金鑰"
       ],
       [
        "BotWork（自研）\nAF_VENDOR=ollama（自研模型）",
        "—",
        "自研模型經 Ollama 本機軌託管（GGUF），無獨立端點與憑證；預置（登記路徑級驗證已過）"
       ]
      ]
     },
     "code": "AF_VENDOR=deepseek\nAF_MODEL=deepseek-chat\nAF_TRACK=chat\nDEEPSEEK_API_KEY=<your key>",
     "list": [
      "AF_TRACK 是通道軌道：雲端供應商用 chat，Ollama 用 local。軌道填錯會找不到配接器，運行會失敗並寫明原因。",
      "包內的 botwork.env.example 列出全部 AF_* 變數——照著填即可。"
     ]
    },
    {
     "h": "在網頁上使用（自有 API）",
     "body": [
      "不想裝執行環境，可以直接在網頁上用：打開 botswork.me 就是對話視窗，登入你的 Bot Work 帳號就能開始。任務由平台這邊的 Bot Work 來跑：能讀你附上的檔案、能用工具做事，高風險動作一樣會先跳出核准卡等你確認。",
      "網頁對話使用你自己連接的 API：保存一份服務商配置，或只為單個對話貼上金鑰。沒有自有 API 時不能發送，頁面會給出連接入口和商店入口。"
     ],
     "list": [
      "要登入才能用：未登入只能瀏覽公開頁面，對話、上傳、建機器人都要先登入。",
      "發送前先連接自有 API；用量在側邊欄底部帳號卡與對話旁用量環查看。",
      "工作區存放你上傳和助手保存的檔案，單檔上限以頁面提示為準；滿了先下載需要的，再刪除騰空間。",
      "檔案與資料存放在平台上。若介意，可改用本地運行時，資料不離開你的機器。",
      "連不上、金鑰無效或工作區滿時，原因會明說——不會靜默降級，也不會丟檔案。"
     ]
    },
    {
     "h": "對話介面導覽",
     "body": [
      "對話頁就是 Bot Work 的主介面，桌面和手機是同一套版面：手機上側邊欄收成抽屜，從左上角按鈕打開。"
     ],
     "steps": [
      [
       "頂欄三個按鈕",
       "左邊是側邊欄按鈕；中間是目前機器人的頭像和名字，點它會從右到左滑出你其他機器人的圓形頭像，點哪個切哪個；右邊的齒輪進設定。"
      ],
      [
       "側邊欄",
       "上面是會話列表：你所有機器人的會話都在一起列著，行尾標了屬於哪個機器人，點一條就切過去。列表下面是前往行（文件、商店、設定）。"
      ],
      [
       "帳號與用量",
       "側邊欄最底部是你的帳號頭像與名字，下方帳號卡顯示自有 API 狀態與用量入口。"
      ],
      [
       "底部輸入欄",
       "透明玻璃輸入欄：左邊迴紋針附檔案，右邊紙飛機傳送。助手做事時進度會即時出現在對話裡，需要你拍板的步驟會停下來等你點。"
      ]
     ]
    },
    {
     "h": "常見任務流程",
     "steps": [
      [
       "送出任務、決定核准",
       "在介面建立工作階段、描述任務，即可開始運行。進度即時串流呈現；高風險動作（刪除檔案、執行指令等）會先彈出核准卡（中斷）——只有你允許才會執行，拒絕或逾時都不會執行。"
      ],
      [
       "使用附件",
       "使用附件按鈕上傳檔案（每個檔案上限 10MB）。檔案先暫存於執行階段，再以 id 在任務中參照；可含指令碼的格式只能下載，絕不會在頁面中內嵌開啟。"
      ],
      [
       "讓它記住",
       "執行階段有兩層記憶：常駐區塊與事實庫。值得保留的事實會自動擷取，並可跨工作階段召回；你可以在記憶檢視中查看它記住了什麼。"
      ],
      [
       "用外掛程式擴充",
       "外掛程式可從連結或本機套件安裝。安裝時先檢查簽章：不在信任名單的簽署者會被直接拒絕。安裝後還要逐項授予權限並啟用外掛程式，工作階段才能呼叫它。"
      ]
     ]
    },
    {
     "h": "疑難排解",
     "list": [
      "運行回 503 engine-unavailable：尚未設定 AF_VENDOR / AF_MODEL——設定後重新啟動執行階段。",
      "Ollama 無法連線：請確認 Ollama 正在本機運行（預設 127.0.0.1:11434）且 AF_TRACK=local；不同位址請用 AF_OLLAMA_BASE 設定。",
      "核准卡無人回應會怎樣：預設 120 秒後會以逾時處理並採 fail-closed——任務不會永遠卡住。可用 AF_APPROVAL_TIMEOUT_MS 調整。"
     ]
    }
   ]
  },
  "quota": {
   "t": "額度與用量 · Bot Work",
   "h": "額度與用量",
   "sub": "Bot Work 不再提供託管模型和訂閱套餐：對話用你自己的 API，商店照常保留。這一頁說清費用歸誰、用量在哪裡看。",
   "blocks": [
    {
     "h": "費用歸誰",
     "body": [
      "對話、工具呼叫等 AI 運行使用你自己連接的 API（BYOK），費用由你的服務商按其規則向你收取，Bot Work 不代收模型費，也沒有積分或套餐額度。",
      "沒有連接自有 API 時不能發送：頁面會提示先連接，不會悄悄改用平台模型。可以在設定裡保存自己的 API，也可以在商店購買 API 後按商品說明接入。"
     ]
    },
    {
     "h": "模型與上限",
     "list": [
      "可用模型取決於你連接的服務商與所選模型，Bot Work 不按檔位限制模型。",
      "思考深度、工具與連接器按目前助手設定生效，與套餐無關。",
      "服務商限流、餘額不足或金鑰無效時，運行會停下並說明原因，不會靜默換模型。",
      "用量在對話旁的用量環與完整用量頁查看，口徑是你自有 API 的輸入/輸出。",
      "商店商品、外掛與錢包儲值是平台收費，與模型費用分開計算。"
     ]
    },
    {
     "h": "在哪裡看用量",
     "body": [
      "登入後在側邊欄底部帳號卡與用量入口查看自有 API 狀態；完整用量頁顯示本會話與累計的輸入/輸出。"
     ],
     "list": [
      "目前連接的服務商與模型",
      "本會話輸入 / 輸出用量",
      "錢包餘額與商店訂單"
     ]
    },
    {
     "h": "連不上或用量異常時",
     "list": [
      "檢查金鑰、模型名與介面位址是否正確，改完重新保存驗證。",
      "到服務商處確認餘額、限流與模型可用性。",
      "非自由網路下介面可能打不開，換網路後重試；草稿會保留。"
     ]
    }
   ]
  },
  "dev": {
   "t": "開發者文件 · Bot Work 文件",
   "h": "開發者文件",
   "sub": "框架的形狀與其擴充點。更深入的實作說明在框架儲存庫的 docs/ 中。",
   "blocks": [
    {
     "h": "架構一覽",
     "list": [
      "核心：Host 組裝 + EventLog。每一次狀態變更都會落入紀錄；工作階段狀態可由紀錄重建——這是重連補發與當機復原的根基。",
      "閘道：模型呼叫的唯一出口——負責路由、計費歸因與故障轉移鏈（一家供應商故障時，運行會在同一輪內切換，並留下可見紀錄）。",
      "接入：十二家供應商配接器共用同一種形狀；各家供應商的協定差異（串流形狀、錯誤碼、能力宣稱）都由其配接器吸收。串流組裝以供應商的 call id 作為呼叫鍵。",
      "協定：HTTP + SSE 協定伺服器，將核心事件轉成對齊 AG-UI 的事件詞彙，並提供工作階段／運行／中斷／狀態端點（見 API 參考）。",
      "工具：依風險分級；高風險動作必須先通過核准中斷才會執行。",
      "記憶：常駐區塊 + 事實庫；擷取與整合透過閘道呼叫小型模型，嵌入使用本機 Ollama（選用）。",
      "外掛程式：簽章信任 + 授權生命週期；外掛程式的祕密由主機保管——外掛程式只看得到名稱，看不到值。",
      "沙箱與瀏覽器：受限的執行環境與帶檢視器的瀏覽器面；憑證存放在保險庫，框架側絕不寫入磁碟。"
     ]
    },
    {
     "h": "協定事件",
     "body": [
      "事件封包固定為：{ v: 1, seq, sessionId, runId?, timestamp, type }。seq 在單一工作階段內單調遞增，是重連補發的對齊錨。傳輸採 SSE：每條事件寫成 id: <seq>、event: <type>、data: <envelope JSON>。重連時帶 Last-Event-ID 標頭（或 ?fromSeq=）即可補發缺口，之後轉為即時串流；沒有補發參數的連線會先從快照開始。每 15 秒寫入一條心跳註解行。未知事件類型或不支援的協定版本會被明確拒絕，絕不靜默錯亂。"
     ],
     "table": {
      "head": [
       "事件",
       "含義"
      ],
      "rows": [
       [
        "RUN_STARTED / RUN_FINISHED / RUN_ERROR",
        "一輪任務運行的開始、結束或失敗"
       ],
       [
        "STEP_STARTED / STEP_FINISHED",
        "單一步驟（工具或推理）的邊界"
       ],
       [
        "TEXT_MESSAGE_START / CONTENT / END",
        "助手串流文字的三個階段"
       ],
       [
        "REASONING_MESSAGE_*",
        "推理內容串流的三個階段"
       ],
       [
        "TOOL_CALL_START / ARGS / END / RESULT",
        "工具呼叫的開始、參數、結束與結果"
       ],
       [
        "STATE_SNAPSHOT / STATE_DELTA",
        "共享狀態的完整快照與增量（JSON Merge Patch）"
       ],
       [
        "MESSAGES_SNAPSHOT",
        "訊息清單快照"
       ],
       [
        "INTERRUPT_OPENED / INTERRUPT_RESOLVED",
        "中斷（核准等）開啟並被裁決"
       ],
       [
        "ACTIVITY_SNAPSHOT / ACTIVITY_DELTA",
        "瀏覽器即時卡的快照與增量"
       ]
      ]
     }
    },
    {
     "h": "中斷與核准",
     "body": [
      "核准、登入提示、敏感確認與瀏覽器接管共用同一條中斷／恢復通道（kind 分別為 approval / login / sensitive-confirm / takeover）。中斷開啟後，運行會在程序內暫停等待裁決。裁決經 POST /api/interrupts/:id/resume 送出，decision 可為 approve / reject / edit（須帶 editedArgs）/ confirm / cancel，可附 userSummary 說明使用者做了什麼；恢復後回到同一個運行。若無人在期限前裁決，會以逾時處理並採 fail-closed——絕不預設核准。"
     ]
    },
    {
     "h": "開發外掛程式",
     "list": [
      "三種安裝路徑：依連結（url）、依本機路徑（path）或內嵌包（bundle），皆經 POST /api/plugins/install。",
      "簽章信任是硬性門檻：簽署者的公開金鑰必須在 AF_PLUGIN_TRUSTED_KEYS（JSON：signer → Ed25519 公開金鑰 PEM）中。預設空名單會拒絕一切安裝；沒有關閉開關。",
      "生命週期：install → grant（逐項授權；授權形狀不合回 400）→ enable / disable → deprecate；待處理更新先經 review，再用 update 以 {accept} 裁決；運行期設定經 PUT settings 寫入。",
      "外掛程式永遠看不到主機祕密值：祕密以 AF_PLUGIN_SECRET_<NAME> 注入主機；外掛程式以名稱參照，主機代為呼叫。"
     ]
    },
    {
     "h": "開發技能",
     "body": [
      "技能是有版本控管的系統提示資產：一段程序文字，依 bot 啟用後會自動加入每一輪的系統提示組裝。組裝順序固定：基線 → 記憶 → 技能 → 意圖注記——技能是常駐程序，先於本輪的臨時注記。技能提供者失敗絕不阻擋運行（該輪會在沒有技能文字下照常進行）。"
     ]
    },
    {
     "h": "本機模型",
     "list": [
      "Ollama 配接器走本機軌道（AF_TRACK=local）。模型能力（工具支援、上下文長度等）會從 Ollama 的 show 端點回讀並實測，不靠猜測——範本僅供補全的模型會被判定不適合工具任務，並說明理由。",
      "拉取管理：單飛（同時只拉一個）、進度可查詢，拉取一完成即讓能力快取失效。未安裝的模型不能被選用。",
      "向量嵌入：僅當 AF_EMBED_MODEL 與 AF_EMBED_DIM 都設定時才啟用；記憶的語意召回隨之開啟。未設定時，記憶只走原文路徑——絕不假裝有語意搜尋。"
     ]
    },
    {
     "h": "狀態寫入紀律",
     "body": [
      "用戶端只能以預測方式寫入工作階段狀態：POST /api/sessions/:id/state 並送出 JSON Patch 陣列（可選 baseSeq 標明所依據的序號）。伺服器會先在權威狀態的複本上試行套用修補；路徑不存在、修補越界或形狀不合一律以 409 拒絕，拒絕會寫入稽核紀錄，並廣播權威快照供用戶端回復。用戶端永遠不需要——也不得——直接改動伺服器狀態。"
     ]
    }
   ]
  },
  "apiref": {
   "t": "API 參考 · Bot Work 文件",
   "h": "API 參考",
   "sub": "BotWork 執行階段協定伺服器，逐端點對照實作核實（框架中的 src/protocol/server.ts）。",
   "base": [
    "基底 URL：你自己的執行階段位址，預設 http://127.0.0.1:8787（可用 AF_HOST / AF_PORT 變更）。請求與回應皆為 JSON（事件流與檔案下載除外）；錯誤形狀為 { error, message? } 或 { error, issues? }。",
    "身分驗證：目前版本的協定 API 沒有內建權杖驗證；呼叫方身分由主機組裝固定。它的設計前提是僅在回環或可信區域網路內存取。供應商 API 金鑰僅存在於執行階段程序的環境中，絕不會經由此 API 傳輸。若需要網路存取，請自行在前面加一層帶驗證的反向代理——不要將埠直接暴露到網際網路。"
   ],
   "groups": [
    {
     "h": "健康狀態與工作階段",
     "rows": [
      [
       "GET",
       "/api/health",
       "存活探測。回傳 { status: \"ok\", protocol: 1, sessions: <current session count> }。"
      ],
      [
       "GET",
       "/api/sessions",
       "全部工作階段摘要：{ sessions: [{ id, status, runStatus?, summary?, messageCount, toolCallCount, updatedAt }] }。"
      ],
      [
       "POST",
       "/api/sessions",
       "建立工作階段。請求主體可帶 { id } 自訂 id（否則由伺服器產生）。回 201 { id }；id 形狀不合回 400 invalid-session-id。"
      ]
     ]
    },
    {
     "h": "運行與事件",
     "rows": [
      [
       "POST",
       "/api/sessions/:id/runs",
       "啟動一輪運行。請求主體 { task (required), taskKind: \"general\" | \"coding\" (default general), clientMsgId? }。回 202 { sessionId, accepted: true }。同一工作階段已有運行在進行中回 409 run-active；未設定模型引擎回 503 engine-unavailable；task 為空回 400 task-required。帶 clientMsgId（≤256 字元）時，送出以 (session, key) 為冪等：重複送出回 202 { deduplicated: true, state }，絕不會啟動第二輪運行——一個金鑰代表一次送出，請勿重用金鑰於新任務。"
      ],
      [
       "GET",
       "/api/sessions/:id/events",
       "SSE 事件流。線格式：id: <seq> / event: <type> / data: <envelope JSON>。送出 Last-Event-ID（或 ?fromSeq=）可補發缺口；未送出時會先傳送快照。每 15 秒一條心跳註解行。封包與事件詞彙：見開發者文件的「協定事件」。"
      ],
      [
       "GET",
       "/api/sessions/:id/state",
       "讀取完整的共享工作階段狀態：{ state }。"
      ],
      [
       "POST",
       "/api/sessions/:id/state",
       "預測式狀態寫入。請求主體 { patch: [JSON Patch ops], baseSeq? }。成功：200 { accepted: true }。拒絕：409 { error: \"state-write-rejected\", reason, path } 並廣播權威快照；主體形狀不合：400 invalid-state-write。"
      ]
     ]
    },
    {
     "h": "中斷（核准）",
     "rows": [
      [
       "POST",
       "/api/interrupts/:id/resume",
       "送出裁決。請求主體 { decision: \"approve\" | \"reject\" | \"edit\" | \"confirm\" | \"cancel\", reason?, editedArgs? (required when decision=edit), userSummary?, approver? }。成功：200 { resolution }。形狀不合：400 invalid-resume；狀態衝突：409。逾時裁決由伺服器自行處理——無需呼叫。"
      ]
     ]
    },
    {
     "h": "目錄與外掛程式",
     "rows": [
      [
       "GET",
       "/api/catalog",
       "生成式 UI 元件目錄：{ components: [...] }（供 render 工具與繪製卡片的用戶端使用）。"
      ],
      [
       "GET",
       "/api/plugins",
       "已安裝外掛程式：{ plugins: [plugin view] }。外掛程式檢視包含 id、name、version、state、trustTier、signer、manifestHash、description、manifest、grants、settings、source 等欄位。"
      ],
      [
       "POST",
       "/api/plugins/install",
       "安裝外掛程式。請求主體三選一：{ url }（依連結）/ { path }（本機）/ { bundle }（內嵌）。成功：200 { plugin }。驗證失敗：422 { error, message, issues? }。三者皆未給：400 install-source-required。不在信任名單的簽署者會被拒絕（fail-closed）。"
      ],
      [
       "GET",
       "/api/plugins/:id",
       "單一外掛程式檢視；外掛程式不存在：404 plugin-not-found。"
      ],
      [
       "DELETE",
       "/api/plugins/:id",
       "解除安裝；回傳解除安裝後的外掛程式檢視。"
      ],
      [
       "POST",
       "/api/plugins/:id/grant",
       "逐項授予權限。請求主體 { grants }（缺失：400 grants-required；形狀不合：400）。"
      ],
      [
       "POST",
       "/api/plugins/:id/enable",
       "啟用外掛程式。"
      ],
      [
       "POST",
       "/api/plugins/:id/disable",
       "停用外掛程式。"
      ],
      [
       "POST",
       "/api/plugins/:id/deprecate",
       "標記為棄用。"
      ],
      [
       "POST",
       "/api/plugins/:id/review",
       "審查待處理更新。"
      ],
      [
       "POST",
       "/api/plugins/:id/update",
       "裁決更新。請求主體 { accept: true | false }。"
      ],
      [
       "PUT",
       "/api/plugins/:id/settings",
       "寫入外掛程式設定。請求主體 { values: {...} }（或直接給設定物件）。"
      ]
     ]
    },
    {
     "h": "記憶（唯讀面）",
     "rows": [
      [
       "GET",
       "/api/memory/status?botId=",
       "記憶狀態與計數：{ botId, status, counts }。botId 預設為組裝的預設 bot。"
      ],
      [
       "GET",
       "/api/memory/blocks?botId=",
       "常駐記憶區塊：{ botId, blocks: [{ label, description, value, chars, limit, resident, updatedAt }] }。"
      ],
      [
       "GET",
       "/api/memory/facts?botId=&at=",
       "事實庫目前狀態：{ botId, facts: [{ id, subject, predicate, object, validFrom, validTo, supersededBy, invalidatedReason, mergedFrom }], historyCount }。帶 at（毫秒時間戳）時回傳該時點的事實，並在回應中回顯 at。"
      ]
     ]
    },
    {
     "h": "上傳與瀏覽器",
     "rows": [
      [
       "POST",
       "/api/uploads",
       "暫存一個檔案。請求主體為檔案原始位元組（不是表單）；檔案名稱以 x-file-name 標頭傳送（URL 編碼），Content-Type 作為 mime。每個檔案上限 10MB；超過：413 upload-too-large。成功：201 { uploadId, name, size, mime, classification }。"
      ],
      [
       "GET",
       "/api/uploads/:id",
       "依暫存綁定讀回已暫存檔案。圖片與可讀文字以內嵌方式提供；其他所有格式（主動格式、可執行檔）一律強制以附件下載並帶 nosniff。綁定不符與 id 不存在回傳相同的 404 upload-not-found。"
      ],
      [
       "GET",
       "/api/viewer/ws",
       "瀏覽器即時卡的 WebSocket 升級端點（畫面串流與接管協商）；僅當瀏覽器面已組裝時可用——一般 HTTP 請求回 501。"
      ],
      [
       "GET",
       "/",
       "PWA 外殼頁面（執行階段自帶的網頁介面）。"
      ]
     ]
    }
   ],
   "note": "本頁僅列出協定伺服器目前版本中存在的端點。未組裝的面（外掛程式／記憶／上傳／瀏覽器）在其路徑上回 404 not-found——這是預期行為。",
   "byok": {
    "h": "使用自己的 API",
    "body": [
     "對話使用你自己的 API：先在帳號中心「我的 API」保存一份服務商配置（服務商、模型、介面位址與金鑰），帳號下每個助手都用它；也可以只為單個對話貼上金鑰。",
     "用哪把金鑰順序固定：單個對話貼上的優先，其次是保存的「我的 API」。沒有可用金鑰時不能發送，絕不靜默改用平台模型；金鑰被服務商拒絕時運行停下並報錯。"
    ],
    "list": [
     "儲存之前會先驗一遍：拿你要存的設定去問一次供應商，驗不過就不儲存，並把原因分開說清——位址不對或不安全、鑰被拒絕、模型不在供應商的列表裡、或者根本連不上。",
     "可選項共 12 個：11 家供應商的官方介面，外加一個自訂介面（填任何相容的介面位址）。在你自己機器上跑的 Ollama 不在列表裡——它在你的機器上，網站這邊連不到它。",
     "鑰只會被使用，不會被顯示：儲存之後，頁面上只看得到遮罩和末 4 位，完整的鑰不會出現在任何頁面或記錄裡。",
     "想換模型或供應商時，鑰那一欄可以留空：留空表示沿用已經存好的鑰，系統會拿它重新驗一遍再儲存。",
     "選擇「停用並刪除金鑰」會同時刪除配置與金鑰；之後需重新連接自有 API 才能發送。沒有「停用但保留」狀態。"
    ]
   }
  }
 },
 "ja": {
  "metaT": "ドキュメント · Bot Work",
  "h": "Bot Work ドキュメント",
  "sub": "ユーザーガイド、開発者ドキュメント、API リファレンス。まずはウェブでそのまま使うことも、使用ガイドに沿ってランタイムを自分のマシンに入れることもできます。",
  "cols": [
   [
    "ユーザーガイド",
    "インストール、プロバイダーの設定、最初のタスクの実行。すべてのユーザー向けです。",
    "/guide"
   ],
   [
    "開発者ドキュメント",
    "アーキテクチャ、プロトコルイベント、プラグインとスキルの開発、ローカルモデル。フレームワークを拡張する方向けです。",
    "/dev"
   ],
   [
    "API リファレンス",
    "BotWork ランタイム（プロトコルサーバー）の HTTP + SSE API を、パラメータと形式とともにエンドポイントごとに解説します。",
    "/api"
   ],
   [
    "自分の API と使用量",
    "自分の API の接続方法、使用量の確認場所、ストアとウォレットの仕組み。",
    "/quota"
   ]
  ],
  "quickT": "クイックスタート（3ステップ）",
  "quick": [
   [
    "ダウンロードとインストール",
    "ダウンロードページで、お使いのプラットフォーム向けの「フレームワークパッケージ」ラインを選択してください。展開前に公開されている SHA-256 を確認してください。"
   ],
   [
    "モデルを設定",
    "ランタイムプロセスに AF_VENDOR、AF_MODEL とプロバイダーの API キーを設定してください（ガイドの「プロバイダーの設定」を参照）。ローカルの Ollama にはキーは不要です。"
   ],
   [
    "UI を開いてタスクを送信",
    "ランタイムはデフォルトで 127.0.0.1:8787 で UI と API を提供します。開いてセッションを作成し、タスクを送信し、承認カードを判断してください。"
   ]
  ],
  "navHere": "このページ",
  "guide": {
   "t": "ユーザーガイド · Bot Work ドキュメント",
   "h": "ユーザーガイド",
   "sub": "インストールから最初のタスク完了まで。",
   "blocks": [
    {
     "h": "3ステップでインストール",
     "steps": [
      [
       "ダウンロード",
       "ダウンロードページで、お使いのプラットフォーム向けのフレームワークパッケージを選択してください。ノードを運用するボランティアの方は代わりに「ノードパック（ボランティア）」ラインを選択してください — 2つのラインは別々に掲載され、個別に検証されます。"
      ],
      [
       "検証",
       "リリースマニフェストの SHA-256 とお使いのファイルを照合してください。署名チェックはインストーラーで自動的に実行されます。一致しない場合はインストールしないでください。"
      ],
      [
       "インストールとペアリング",
       "インストーラーを実行し、Bot Work アカウントでデバイスをペアリングしてください。デバイスはその後アカウントで管理され、アカウントセンター → ログイン中のデバイスでいつでも取り消すことができます。"
      ]
     ]
    },
    {
     "h": "ランタイムを起動",
     "body": [
      "クライアントにはランタイムが組み込まれています。手動形式（サーバー、または展開した botwork.zip）の場合は、プロセスガードの下でプロトコルサーバーを実行してください："
     ],
     "code": "pm2 start dist/src/server-main.js --name botwork\n# または同梱の CLI をサービスとして使用： node dist/src/runtime/entry.js install && node dist/src/runtime/entry.js start",
     "list": [
      "デフォルトでは 127.0.0.1:8787 でリッスンします（AF_HOST / AF_PORT で変更可能）。ブラウザでそのアドレスを開くと PWA UI が表示されます。",
      "モデルが設定されていない場合でもサービスは起動しますが、実行は 503 で明示的な engine-unavailable を返します — まずプロバイダーを設定してください（次のセクション）。",
      "すべてお使いのマシン上に残ります：AF_DATA_DIR（デフォルト ./data）にはイベントログとメモリが保持され、AF_WORKSPACE（デフォルト ./workspace）がタスクワークスペースとなります。"
     ]
    },
    {
     "h": "プロバイダーを設定",
     "body": [
      "ランタイムは環境変数を通じて1つのプロバイダーと1つのモデルを選択します。変更後はプロセスを再起動してください。プロバイダーの API キーはランタイムプロセスの環境にのみ設定されます — Web ページや API を経由することは決してありません。プロバイダーディレクトリは現在13行です：プロバイダー12社とBotWork自社開発1行。クラウド各社のエンドポイントとプロトコルは認証境界までプローブ検証済みで、実際のキーを設定すれば使用できます（実キーでの検証は認証情報の到着ごとに順次実施）。ローカルのOllamaトラックは実際の呼び出しで検証済みです："
     ],
     "table": {
      "head": [
       "プロバイダー",
       "認証情報の環境変数",
       "備考"
      ],
      "rows": [
       [
        "OpenAI\nAF_VENDOR=openai",
        "OPENAI_API_KEY",
        "OpenAI 公式 API；認証境界まで接入検証済み；実キー検証は認証情報待ち"
       ],
       [
        "Anthropic · Claude\nAF_VENDOR=anthropic",
        "ANTHROPIC_API_KEY",
        "Anthropic 公式 API；ネイティブ Messages API（互換レイヤー不使用）；認証境界まで接入検証済み；実キー検証は認証情報待ち"
       ],
       [
        "Google · Gemini\nAF_VENDOR=google",
        "GEMINI_API_KEY",
        "Google 公式 API；Google 公式の OpenAI 互換エンドポイントを使用；認証境界まで接入検証済み；実キー検証は認証情報待ち"
       ],
       [
        "xAI · Grok\nAF_VENDOR=xai",
        "XAI_API_KEY",
        "xAI 公式 API；認証境界まで接入検証済み；実キー検証は認証情報待ち"
       ],
       [
        "Mistral AI\nAF_VENDOR=mistral",
        "MISTRAL_API_KEY",
        "Mistral AI 公式 API；認証境界まで接入検証済み；実キー検証は認証情報待ち"
       ],
       [
        "Cohere · Command\nAF_VENDOR=cohere",
        "COHERE_API_KEY",
        "Cohere 公式 API；Cohere 公式の互換 API を使用（ネイティブ /v2 形式ではない）；認証境界まで接入検証済み；実キー検証は認証情報待ち"
       ],
       [
        "DeepSeek\nAF_VENDOR=deepseek",
        "DEEPSEEK_API_KEY",
        "DeepSeek 公式 API；認証境界まで接入検証済み；実キー検証は認証情報待ち"
       ],
       [
        "Alibaba Cloud · Qwen\nAF_VENDOR=qwen",
        "DASHSCOPE_API_KEY",
        "Alibaba Cloud DashScope（Qwen）；認証境界まで接入検証済み；実キー検証は認証情報待ち"
       ],
       [
        "Moonshot AI · Kimi\nAF_VENDOR=kimi",
        "MOONSHOT_API_KEY",
        "Moonshot（Kimi）；認証境界まで接入検証済み；実キー検証は認証情報待ち"
       ],
       [
        "Zhipu AI · GLM\nAF_VENDOR=glm",
        "GLM_API_KEY",
        "Zhipu GLM；認証境界まで接入検証済み；実キー検証は認証情報待ち"
       ],
       [
        "OpenRouter (aggregator)\nAF_VENDOR=openrouter",
        "OPENROUTER_API_KEY",
        "OpenRouter アグリゲーター；認証境界まで接入検証済み；実キー検証は認証情報待ち"
       ],
       [
        "Ollama (local)\nAF_VENDOR=ollama",
        "OLLAMA_API_KEY",
        "ローカル / LAN Ollama；AF_TRACK は local でなければなりません；ローカルトラックは実コールで検証済み；ローカル実行ではキー不要"
       ],
       [
        "BotWork (in-house)\nAF_VENDOR=ollama（自社モデル）",
        "—",
        "自社モデルはローカル Ollama トラックでホスト（GGUF）。独立したエンドポイントと認証情報はありません。プリセット（登録パス検証済み）"
       ]
      ]
     },
     "code": "AF_VENDOR=deepseek\nAF_MODEL=deepseek-chat\nAF_TRACK=chat\nDEEPSEEK_API_KEY=<your key>",
     "list": [
      "AF_TRACK はチャネルトラックです：クラウドベンダーには chat、Ollama には local を使用します。トラックが間違っているとアダプターが見つからず、理由が明記されて実行が失敗します。",
      "同梱の botwork.env.example にはすべての AF_* 変数が記載されています — そのまま入力してください。"
     ]
    },
    {
     "h": "Web でそのまま使う（自分の API）",
     "body": [
      "ランタイムを入れたくない場合は、ウェブでそのまま使えます。botswork.me を開くと対話ウィンドウが表示され、Bot Work アカウントでサインインすれば始められます。タスクはプラットフォーム側の Bot Work が実行します。添付ファイルを読んだりツールを使ったりでき、高リスクな操作では先に承認カードが出て、あなたの判断を待ちます。",
      "Web チャットは接続した自分の API で動きます：プロバイダー設定を保存するか、1 会話だけキーを貼ってください。未接続では送信できず、接続とストアの入口が表示されます。"
     ],
     "list": [
      "サインインが必要です。サインインしていない訪問者は公開ページの閲覧のみで、対話・アップロード・ボット作成にはアカウントが必要です。",
      "送信前に自分の API を接続してください。使用量はサイドバーのアカウントカードと入力欄横のリングで確認できます。",
      "ワークスペースにはアップロードしたファイルとアシスタントが保存したファイルが入ります。1 ファイル上限はページ表示どおりです。満杯なら必要なものをダウンロードして削除してください。",
      "ファイルとデータはプラットフォームに保存されます。気になる場合はローカル実行を使ってください。データはあなたのマシンから出ません。",
      "接続失敗・無効なキー・ワークスペース満杯は理由が明示されます。黙って劣化したりファイルが消えたりしません。"
     ]
    },
    {
     "h": "対話ウィンドウの歩き方",
     "body": [
      "対話ページが Bot Work のメイン画面です。デスクトップでもスマートフォンでも同じレイアウトで、スマートフォンではサイドバーがドロワーになり、左上のボタンから開きます。"
     ],
     "steps": [
      [
       "トップバーの 3 つのボタン",
       "左はサイドバーボタン。中央は現在のボットのアバターと名前で、タップすると他のボットの丸いアバターが右からスライドして並び、タップしたボットに切り替わります。右の歯車は設定を開きます。"
      ],
      [
       "サイドバー",
       "上部はセッション一覧です。すべてのボットのセッションがまとめて並び、各行にどのボットのものか表示されます。タップすればそのセッションへ移動します。一覧の下には移動行（ドキュメント、ストア、設定）があります。"
      ],
      [
       "アカウントと使用量",
       "サイドバーの一番下にアカウントのアバターと名前があり、その下のカードに自分の API の状態と使用量入口が表示されます。"
      ],
      [
       "入力バー",
       "透明なガラス調の入力バーです。左のクリップでファイルを添付し、右の紙飛行機で送信します。アシスタントの作業進捗は対話にリアルタイムで流れ、あなたの判断が必要なステップでは止まって待ちます。"
      ]
     ]
    },
    {
     "h": "一般的なタスクフロー",
     "steps": [
      [
       "タスクを送信し、承認を判断",
       "UI でセッションを作成し、タスクを説明すると実行が始まります。進捗はリアルタイムでストリーミングされます。高リスクな操作（ファイルの削除、コマンドの実行など）は、まず承認カード（割り込み）を表示します — 許可しない限り何も実行されず、拒否やタイムアウトでも実行されることはありません。"
      ],
      [
       "添付ファイルを扱う",
       "添付ボタンを使用してファイルをアップロードしてください（1ファイルあたり10MB）。ファイルはランタイムにステージングされ、タスクでは ID で参照されます。スクリプト可能な形式はダウンロード専用であり、ページ内でインラインで開かれることは決してありません。"
      ],
      [
       "記憶させる",
       "ランタイムには2つのメモリレイヤーがあります：常駐ブロックとファクトストアです。保持すべきファクトは自動的に抽出され、セッションをまたいで呼び出すことができます。メモリビューで何を記憶しているか確認できます。"
      ],
      [
       "プラグインで拡張",
       "プラグインはリンクまたはローカルパッケージからインストールします。インストールではまず署名がチェックされます：信頼リストにない署名者は即座に拒否されます。インストール後も、権限を項目ごとに付与し、プラグインを有効化してからでないとセッションから呼び出すことはできません。"
      ]
     ]
    },
    {
     "h": "トラブルシューティング",
     "list": [
      "実行が 503 engine-unavailable を返す場合：AF_VENDOR / AF_MODEL がまだ設定されていません — 設定してランタイムを再起動してください。",
      "Ollama に接続できない場合：Ollama がローカルで実行されていること（デフォルトでは 127.0.0.1:11434）を確認し、AF_TRACK=local にしてください。異なるアドレスの場合は AF_OLLAMA_BASE を使用してください。",
      "承認カードに誰も応答しない場合：デフォルトでは120秒後にタイムアウトとして処理され、フェイルクローズドとなります — タスクが永遠にハングすることはありません。AF_APPROVAL_TIMEOUT_MS で調整できます。"
     ]
    }
   ]
  },
  "quota": {
   "t": "クォータと使用量 · Bot Work",
   "h": "クォータと使用量",
   "sub": "Bot Work はホスト型モデルとサブスクリプションを提供しなくなりました：チャットは自分の API で動き、ストアはそのまま残ります。費用の負担先と使用量の場所を説明します。",
   "blocks": [
    {
     "h": "費用は誰に払うか",
     "body": [
      "チャットやツール実行は、あなたが接続した API（BYOK）を使います。料金はプロバイダーがその規則で請求し、Bot Work はモデル料金を徴収せず、クレジットやプラン枠もありません。",
      "自分の API が未接続では送信できません：ページは接続を促し、プラットフォームのモデルへ黙って切り替えません。設定で自分の API を保存するか、ストアで購入して商品説明どおり接続してください。"
     ]
    },
    {
     "h": "モデルと上限",
     "list": [
      "使えるモデルはプロバイダーと選択モデル次第で、Bot Work がランクで制限することはありません。",
      "思考の深さ・ツール・コネクタは現在のアシスタント設定に従い、プランとは無関係です。",
      "レート制限・残高不足・無効なキーでは実行が止まり理由が表示されます。黙ってモデルは変わりません。",
      "使用量は入力欄横のリングと使用量ページで、自分の API の入力/出力として確認できます。",
      "ストア商品・プラグイン・ウォレット入金はプラットフォーム料金で、モデル料金とは別です。"
     ]
    },
    {
     "h": "使用量の確認場所",
     "body": [
      "ログイン後、サイドバー下部のアカウントカードと使用量入口で自分の API の状態を確認できます。使用量ページには会話ごとと累計の入出力が表示されます。"
     ],
     "list": [
      "接続中のプロバイダーとモデル",
      "この会話の入力 / 出力使用量",
      "ウォレット残高とストア注文"
     ]
    },
    {
     "h": "接続できない・使用量がおかしいとき",
     "list": [
      "キー・モデル名・エンドポイントを確認し、保存し直して再検証してください。",
      "プロバイダーで残高・レート制限・モデルの可用性を確認してください。",
      "制限のあるネットワークでは開けないことがあります。別のネットワークで再試行してください。下書きは残ります。"
     ]
    }
   ]
  },
  "dev": {
   "t": "開発者ドキュメント · Bot Work ドキュメント",
   "h": "開発者ドキュメント",
   "sub": "フレームワークの形状とその拡張ポイント。より深い実装ノートはフレームワークリポジトリの docs/ にあります。",
   "blocks": [
    {
     "h": "アーキテクチャ概要",
     "list": [
      "カーネル：Host アセンブリ + EventLog。すべての状態変更はログに記録され、セッション状態はそこから再構築できます — 再接続時のリプレイとクラッシュリカバリの基盤です。",
      "ゲートウェイ：モデル呼び出しの唯一の出口です — ルーティング、課金アトリビューション、フェイルオーバーチェーン（1つのベンダーがダウンしても、実行はターン内で切り替わり、その様子が表示されます）。",
      "アクセス：1つの形状の背後にある12個のプロバイダーアダプター。各ベンダーのプロトコルの癖（ストリーム形式、エラーコード、機能主張）はアダプターが吸収します。ストリームアセンブリはプロバイダーの call id で呼び出しをキー管理します。",
      "プロトコル：カーネルイベントを AG-UI 準拠のイベント語彙に変換する HTTP + SSE プロトコルサーバーと、セッション / 実行 / 割り込み / 状態エンドポイント（API リファレンスを参照）。",
      "ツール：リスク等級付きです。高リスクな操作は実行前に承認割り込みを通過しなければなりません。",
      "メモリ：常駐ブロック + ファクトストア。抽出と統合はゲートウェイを通じて小型モデルを呼び出し、埋め込みはローカルの Ollama を使用します（任意）。",
      "プラグイン：署名信頼 + 付与ライフサイクル。プラグインのシークレットはホストが保持します — プラグインは名前のみを見て、値を見ることはありません。",
      "サンドボックスとブラウザ：制限された実行環境とビューア付きブラウザフェイス。認証情報はボールトに保存され、フレームワーク側でディスクに書き込まれることは決してありません。"
     ]
    },
    {
     "h": "プロトコルイベント",
     "body": [
      "イベントエンベロープは固定です：{ v: 1, seq, sessionId, runId?, timestamp, type }。seq はセッション内で単調に増加し、再接続時のリプレイのアンカーとなります。トランスポートは SSE です：各イベントは id: <seq>、event: <type>、data: <envelope JSON> として書き込まれます。Last-Event-ID ヘッダー（または ?fromSeq=）を使って再接続するとギャップがリプレイされ、その後ライブに移行します。リプレイパラメータのない接続はスナップショットから始まります。ハートビートコメント行は15秒ごとに書き込まれます。不明なイベントタイプやサポートされていないプロトコルバージョンは、黙って改変されることなく、明確に拒否されます。"
     ],
     "table": {
      "head": [
       "イベント",
       "意味"
      ],
      "rows": [
       [
        "RUN_STARTED / RUN_FINISHED / RUN_ERROR",
        "タスク実行の開始、終了、または失敗"
       ],
       [
        "STEP_STARTED / STEP_FINISHED",
        "単一ステップ（ツールまたは推論）の境界"
       ],
       [
        "TEXT_MESSAGE_START / CONTENT / END",
        "ストリーミングされるアシスタントテキストの3つのフェーズ"
       ],
       [
        "REASONING_MESSAGE_*",
        "ストリーミングされる推論コンテンツの3つのフェーズ"
       ],
       [
        "TOOL_CALL_START / ARGS / END / RESULT",
        "ツール呼び出しの開始、引数、終了、結果"
       ],
       [
        "STATE_SNAPSHOT / STATE_DELTA",
        "共有状態の完全なスナップショットと差分（JSON Merge Patch）"
       ],
       [
        "MESSAGES_SNAPSHOT",
        "メッセージリストのスナップショット"
       ],
       [
        "INTERRUPT_OPENED / INTERRUPT_RESOLVED",
        "割り込み（承認など）が開かれ、判断される"
       ],
       [
        "ACTIVITY_SNAPSHOT / ACTIVITY_DELTA",
        "ブラウザライブカードのスナップショットと差分"
       ]
      ]
     }
    },
    {
     "h": "割り込みと承認",
     "body": [
      "承認、ログインプロンプト、機密確認、ブラウザの乗っ取りは、1つの割り込み／再開チャネルを共有します（種類：approval / login / sensitive-confirm / takeover）。割り込みが開くと、実行は判断を待ってプロセス内で一時停止します。判断は POST /api/interrupts/:id/resume 経由で送信され、decision は approve / reject / edit（editedArgs が必須）/ confirm / cancel で、任意で人間が行った内容の userSummary を付けます。再開すると同じ実行に戻ります。期限までに誰も判断しない場合はタイムアウトとして処理され、フェイルクローズドとなります — デフォルトで承認されることは決してありません。"
     ]
    },
    {
     "h": "プラグインの開発",
     "list": [
      "インストール方法は3つあります：リンク経由（url）、ローカルパス経由（path）、インラインバンドル（bundle）で、いずれも POST /api/plugins/install 経由です。",
      "署名信頼はハードゲートです：署名者の公開鍵が AF_PLUGIN_TRUSTED_KEYS（JSON：signer → Ed25519 公開鍵 PEM）に含まれていなければなりません。デフォルトの空リストではすべてのインストールが拒否されます。オフにするスイッチはありません。",
      "ライフサイクル：install → grant（項目ごと。付与の形式が不正な場合は 400 を返します）→ enable / disable → deprecate。保留中の更新はレビューを経て、{accept} で update します。ランタイム設定は PUT settings 経由で書き込まれます。",
      "プラグインがホストのシークレット値を目にすることは決してありません：シークレットは AF_PLUGIN_SECRET_<NAME> としてホストに注入され、プラグインは名前で参照し、ホストが代わりに呼び出します。"
     ]
    },
    {
     "h": "スキルの開発",
     "body": [
      "スキルはバージョン管理されたシステムプロンプトアセットです：手順テキストであり、ボットに対して有効化されると、すべてのターンのシステムプロンプトアセンブリに自動的に組み込まれます。アセンブリ順序は固定です：baseline → memory → skills → intent note — スキルは常駐手順であり、そのターンの一時的なメモより前に来ます。スキルプロバイダーが失敗しても実行がブロックされることはありません（ターンはスキルテキストなしで続行します）。"
     ]
    },
    {
     "h": "ローカルモデル",
     "list": [
      "Ollama アダプターはローカルトラック（AF_TRACK=local）で動作します。モデルの機能（ツールサポート、コンテキスト長など）は Ollama の show エンドポイントから読み戻されて測定され、推測されることはありません — テンプレートが補完専用のモデルはツールタスクには不適格と判断され、その理由が明記されます。",
      "プル管理：シングルフライト（同時に1つのプルのみ）、進捗は照会可能で、プルが完了するとすぐに機能キャッシュが無効化されます。インストールされていないモデルは選択できません。",
      "ベクトル埋め込み：AF_EMBED_MODEL と AF_EMBED_DIM の両方が設定されている場合にのみ有効化され、メモリのセマンティックリコールがそれらとともに有効になります。それらがない場合、メモリはリテラルパスのみをたどります — セマンティック検索を装うことは決してありません。"
     ]
    },
    {
     "h": "状態書き込み規律",
     "body": [
      "クライアントはセッション状態を予測的にのみ書き込むことができます：POST /api/sessions/:id/state に JSON Patch 配列を送信します（任意で、それに基づくシーケンスを示す baseSeq を付けます）。サーバーは権威ある状態のコピーに対してパッチを試行適用します。パスが存在しない場合、範囲外のパッチ、または形式が不正な場合は 409 で拒否され、拒否は監査ログに書き込まれ、権威あるスナップショットがブロードキャストされてクライアントがロールバックできるようになります。クライアントがサーバー状態を直接変更する必要は決してなく、変更してはなりません。"
     ]
    }
   ]
  },
  "apiref": {
   "t": "API リファレンス · Bot Work ドキュメント",
   "h": "API リファレンス",
   "sub": "BotWork ランタイムプロトコルサーバーを、実装（フレームワークの src/protocol/server.ts）に対してエンドポイントごとに検証しました。",
   "base": [
    "ベース URL：お使いのランタイムのアドレスで、デフォルトでは http://127.0.0.1:8787 です（AF_HOST / AF_PORT で変更可能）。リクエストとレスポンスは JSON です（イベントストリームとファイルダウンロードを除く）。エラーは { error, message? } または { error, issues? } の形式を使用します。",
    "認証：現在のビルドのプロトコル API にはトークン認証が組み込まれていません。呼び出し元の ID はホストアセンブリによって固定されます。ループバックまたは信頼できる LAN からのみアクセスできるよう設計されています。プロバイダーの API キーはランタイムプロセスの環境にのみ存在し、この API を経由することは決してありません。ネットワークアクセスが必要な場合は、前面に独自の認証付きリバースプロキシを配置してください — ポートをインターネットに直接公開しないでください。"
   ],
   "groups": [
    {
     "h": "ヘルスとセッション",
     "rows": [
      [
       "GET",
       "/api/health",
       "存活確認プローブ。{ status: \"ok\", protocol: 1, sessions: <current session count> } を返します。"
      ],
      [
       "GET",
       "/api/sessions",
       "すべてのセッションサマリー：{ sessions: [{ id, status, runStatus?, summary?, messageCount, toolCallCount, updatedAt }] }。"
      ],
      [
       "POST",
       "/api/sessions",
       "セッションを作成します。本文に { id } を含めて ID を選択できます（指定しない場合はサーバーが生成します）。201 { id } を返します。不正な形式の ID は 400 invalid-session-id を返します。"
      ]
     ]
    },
    {
     "h": "実行とイベント",
     "rows": [
      [
       "POST",
       "/api/sessions/:id/runs",
       "実行を開始します。本文：{ task (required), taskKind: \"general\" | \"coding\" (default general), clientMsgId? }。202 { sessionId, accepted: true } を返します。実行中のセッションは 409 run-active を返します。モデルエンジンが設定されていない場合は 503 engine-unavailable を返します。空のタスクは 400 task-required を返します。clientMsgId（≤256 文字）を使用すると、送信は (session, key) ごとに冪等となります：繰り返し送信すると 202 { deduplicated: true, state } が返され、2回目の実行が開始されることは決してありません — 1つのキーは1回の送信を意味します。新しいタスクにキーを再利用しないでください。"
      ],
      [
       "GET",
       "/api/sessions/:id/events",
       "SSE イベントストリーム。ワイヤ形式：id: <seq> / event: <type> / data: <envelope JSON>。Last-Event-ID（または ?fromSeq=）を送信してギャップをリプレイします。指定しない場合はまずスナップショットが送信されます。15秒ごとにハートビートコメント行が送信されます。エンベロープとイベント語彙については、開発者ドキュメントの「プロトコルイベント」を参照してください。"
      ],
      [
       "GET",
       "/api/sessions/:id/state",
       "共有セッション状態全体を読み取ります：{ state }。"
      ],
      [
       "POST",
       "/api/sessions/:id/state",
       "予測的な状態書き込み。本文 { patch: [JSON Patch ops], baseSeq? }。成功：200 { accepted: true }。拒否：409 { error: \"state-write-rejected\", reason, path } と権威あるスナップショットのブロードキャスト。形式が不正な本文：400 invalid-state-write。"
      ]
     ]
    },
    {
     "h": "割り込み（承認）",
     "rows": [
      [
       "POST",
       "/api/interrupts/:id/resume",
       "判断を送信します。本文 { decision: \"approve\" | \"reject\" | \"edit\" | \"confirm\" | \"cancel\", reason?, editedArgs? (required when decision=edit), userSummary?, approver? }。成功：200 { resolution }。形式不正：400 invalid-resume。状態の競合：409。タイムアウトの判断はサーバー自体が処理します — 呼び出しは不要です。"
      ]
     ]
    },
    {
     "h": "カタログとプラグイン",
     "rows": [
      [
       "GET",
       "/api/catalog",
       "生成 UI コンポーネントカタログ：{ components: [...] }（render ツールとカードを描画するクライアントが使用します）。"
      ],
      [
       "GET",
       "/api/plugins",
       "インストール済みプラグイン：{ plugins: [plugin view] }。プラグインビューには id、name、version、state、trustTier、signer、manifestHash、description、manifest、grants、settings、source などが含まれます。"
      ],
      [
       "POST",
       "/api/plugins/install",
       "プラグインをインストールします。本文は { url }（リンク経由）/ { path }（ローカル）/ { bundle }（インライン）のいずれかです。成功：200 { plugin }。検証失敗：422 { error, message, issues? }。3つのいずれも指定されていない場合：400 install-source-required。信頼リストにない署名者は拒否されます（フェイルクローズド）。"
      ],
      [
       "GET",
       "/api/plugins/:id",
       "1つのプラグインビュー。プラグインが存在しない場合：404 plugin-not-found。"
      ],
      [
       "DELETE",
       "/api/plugins/:id",
       "アンインストールします。アンインストール後のプラグインビューを返します。"
      ],
      [
       "POST",
       "/api/plugins/:id/grant",
       "権限を項目ごとに付与します。本文 { grants }（不足している場合：400 grants-required。形式が不正な場合：400）。"
      ],
      [
       "POST",
       "/api/plugins/:id/enable",
       "プラグインを有効化します。"
      ],
      [
       "POST",
       "/api/plugins/:id/disable",
       "プラグインを無効化します。"
      ],
      [
       "POST",
       "/api/plugins/:id/deprecate",
       "非推奨としてマークします。"
      ],
      [
       "POST",
       "/api/plugins/:id/review",
       "保留中の更新をレビューします。"
      ],
      [
       "POST",
       "/api/plugins/:id/update",
       "更新を判断します。本文 { accept: true | false }。"
      ],
      [
       "PUT",
       "/api/plugins/:id/settings",
       "プラグイン設定を書き込みます。本文 { values: {...} }（または設定オブジェクトを直接指定）。"
      ]
     ]
    },
    {
     "h": "メモリ（読み取り専用フェイス）",
     "rows": [
      [
       "GET",
       "/api/memory/status?botId=",
       "メモリのステータスと件数：{ botId, status, counts }。botId のデフォルトはアセンブリのデフォルトボットです。"
      ],
      [
       "GET",
       "/api/memory/blocks?botId=",
       "常駐メモリブロック：{ botId, blocks: [{ label, description, value, chars, limit, resident, updatedAt }] }。"
      ],
      [
       "GET",
       "/api/memory/facts?botId=&at=",
       "ファクトストアの現在の状態：{ botId, facts: [{ id, subject, predicate, object, validFrom, validTo, supersededBy, invalidatedReason, mergedFrom }], historyCount }。at（ミリ秒タイムスタンプ）を指定すると、その時点のファクトが返され、レスポンスに at がエコーされます。"
      ]
     ]
    },
    {
     "h": "アップロードとブラウザ",
     "rows": [
      [
       "POST",
       "/api/uploads",
       "1つのファイルをステージングします。本文はファイルの生バイトです（フォームではありません）。ファイル名は x-file-name ヘッダー（URL エンコード済み）で送信され、Content-Type が mime となります。上限は1ファイルあたり10MBです。超過した場合：413 upload-too-large。成功：201 { uploadId, name, size, mime, classification }。"
      ],
      [
       "GET",
       "/api/uploads/:id",
       "ステージングバインディングの下でステージングされたファイルを読み戻します。画像と読み取り可能なテキストはインラインで提供されます。それ以外（アクティブな形式、実行ファイル）はすべて nosniff 付きで添付ファイルとして強制的にダウンロードされます。バインディングの不一致と存在しない ID はどちらも同じ 404 upload-not-found を返します。"
      ],
      [
       "GET",
       "/api/viewer/ws",
       "ブラウザライブカード用の WebSocket アップグレードエンドポイント（フレームストリームと乗っ取りネゴシエーション）。ブラウザフェイスがアセンブルされている場合にのみ利用可能です — 通常の HTTP リクエストは 501 を返します。"
      ],
      [
       "GET",
       "/",
       "PWA シェルページ（ランタイム独自の Web UI）。"
      ]
     ]
    }
   ],
   "note": "このページには、プロトコルサーバーの現在のビルドに存在するエンドポイントのみを記載しています。アセンブルされていないフェイス（plugins / memory / uploads / browser）は、そのパスに対して 404 not-found を返します — これは想定内の動作です。",
   "byok": {
    "h": "自分の API を使う",
    "body": [
     "チャットは自分の API で動きます：アカウントセンターの「My API」にプロバイダー設定（プロバイダー・モデル・エンドポイント・キー）を保存すると全ボットが使い、1 会話だけキーを貼ることもできます。",
     "使うキーの順序は固定です：会話に貼ったキーが先、次に保存した「My API」。使えるキーがなければ送信できず、プラットフォームモデルへ黙って切り替えません。キーが拒否されればエラーで止まります。"
    ],
    "list": [
     "保存前に確認します。保存しようとする設定でプロバイダーに問い合わせ、通らなければ何も保存されず、理由がはっきり示されます。アドレスが不正または安全でない、キーが拒否された、モデルがプロバイダーの一覧にない、プロバイダーに接続できない、のいずれかです。",
     "選択肢は 12 件です。11 社の公式エンドポイントと、互換性のある任意の API アドレスを入れるカスタムエンドポイント 1 件です。自分のマシンで動いている Ollama は一覧にありません。あなたのマシン上にあり、このサイトからは届かないためです。",
     "キーは使われるだけで、表示されることはありません。保存後、ページに表示されるのはマスクと末尾 4 文字だけで、完全なキーがページや記録に現れることはありません。",
     "モデルやプロバイダーを変えるときは、キー欄を空にできます。空欄は「保存済みのキーをそのまま使う」という意味で、変更を保存する前にそのキーでもう一度確認します。",
     "「無効化してキーを削除」を選ぶと設定とキーが一緒に消えます。再送信には再接続が必要です。「無効だが保持」という状態はありません。"
    ]
   }
  }
 },
 "ko": {
  "metaT": "문서 · Bot Work",
  "h": "Bot Work 문서",
  "sub": "사용자 가이드, 개발자 문서, API 참조입니다. 웹에서 바로 시작하거나, 사용자 가이드에 따라 런타임을 내 컴퓨터에 설치한 뒤 필요에 따라 더 깊이 들어갈 수 있습니다.",
  "cols": [
   [
    "사용자 가이드",
    "설치, 공급업체 구성, 첫 작업 실행까지 안내합니다. 모든 사용자를 위한 문서입니다.",
    "/guide"
   ],
   [
    "개발자 문서",
    "아키텍처, 프로토콜 이벤트, 플러그인 및 스킬 개발, 로컬 모델을 다룹니다. 프레임워크를 확장하는 분들을 위한 문서입니다.",
    "/dev"
   ],
   [
    "API 참조",
    "BotWork 런타임(프로토콜 서버)의 HTTP + SSE API를 매개변수와 형태와 함께 엔드포인트별로 설명합니다.",
    "/api"
   ],
   [
    "내 API와 사용량",
    "내 API 연결 방법, 사용량 확인 위치, 스토어와 지갑 방식.",
    "/quota"
   ]
  ],
  "quickT": "빠른 시작 (3단계)",
  "quick": [
   [
    "다운로드 및 설치",
    "다운로드 페이지에서 사용 중인 플랫폼에 맞는 “프레임워크 패키지” 라인을 선택하세요. 압축을 풀기 전에 게시된 SHA-256을 확인하세요."
   ],
   [
    "모델 구성",
    "런타임 프로세스에 AF_VENDOR, AF_MODEL 및 공급업체의 API 키를 설정하세요(가이드의 “공급업체 구성” 참조). 로컬 Ollama는 키가 필요하지 않습니다."
   ],
   [
    "UI를 열고 작업 보내기",
    "런타임은 기본적으로 127.0.0.1:8787에서 UI와 API를 제공합니다. 이를 열면 세션을 만들고, 작업을 보내고, 승인 카드를 결정할 수 있습니다."
   ]
  ],
  "navHere": "이 페이지",
  "guide": {
   "t": "사용자 가이드 · Bot Work 문서",
   "h": "사용자 가이드",
   "sub": "설치부터 첫 작업을 완료하기까지 안내합니다.",
   "blocks": [
    {
     "h": "3단계로 설치하기",
     "steps": [
      [
       "다운로드",
       "다운로드 페이지에서 사용 중인 플랫폼용 프레임워크 패키지를 선택하세요. 노드를 운영하는 자원봉사자는 대신 “노드 패키지(자원봉사자)” 라인을 선택하세요 — 두 라인은 별도로 나열되고 검증됩니다."
      ],
      [
       "검증",
       "릴리스 매니페스트의 SHA-256과 파일을 대조하세요. 서명 검사는 설치 프로그램에서 자동으로 실행됩니다. 일치하지 않으면 설치하지 마세요."
      ],
      [
       "설치 및 페어링",
       "설치 프로그램을 실행하고 Bot Work 계정으로 기기를 페어링하세요. 이후 기기는 계정에서 관리되며 계정 센터 → 로그인한 기기에서 언제든지 해지할 수 있습니다."
      ]
     ]
    },
    {
     "h": "런타임 시작",
     "body": [
      "클라이언트에는 런타임이 내장되어 있습니다. 수동 형태(서버 또는 압축을 푼 botwork.zip)의 경우 프로세스 가드 하에서 프로토콜 서버를 실행하세요:"
     ],
     "code": "pm2 start dist/src/server-main.js --name botwork\n# 또는 함께 제공되는 CLI를 서비스로 사용: node dist/src/runtime/entry.js install && node dist/src/runtime/entry.js start",
     "list": [
      "기본적으로 127.0.0.1:8787에서 수신 대기합니다 (AF_HOST / AF_PORT로 변경 가능). 브라우저에서 해당 주소를 열면 PWA UI가 표시됩니다.",
      "모델이 구성되지 않은 경우에도 서비스는 시작되지만, 실행 요청에 대해 엔진 사용 불가 사유를 명시하여 503으로 응답합니다 — 먼저 공급업체를 구성하세요(다음 섹션).",
      "모든 데이터는 사용자의 컴퓨터에 유지됩니다. AF_DATA_DIR(기본값 ./data)에는 이벤트 로그와 메모리가 보관되고, AF_WORKSPACE(기본값 ./workspace)는 작업 워크스페이스입니다."
     ]
    },
    {
     "h": "공급업체 구성",
     "body": [
      "런타임은 환경 변수를 통해 하나의 공급업체와 하나의 모델을 선택합니다. 변경 후에는 프로세스를 다시 시작하세요. 공급업체의 API 키는 런타임 프로세스의 환경에만 입력되며 웹 페이지나 API를 통해 전송되지 않습니다. 공급자 디렉터리는 이제 13개 행입니다: 공급자 12곳과 BotWork 자체 개발 1행입니다. 모든 클라우드 공급자의 엔드포인트와 프로토콜은 인증 경계까지 프로브 검증을 마쳤으며, 실제 키를 넣으면 바로 사용할 수 있습니다(실제 키 검증은 자격 증명이 도착하는 대로 공급자별로 진행). 로컬 Ollama 트랙은 실제 호출로 이미 검증되었습니다:"
     ],
     "table": {
      "head": [
       "공급업체",
       "자격 증명 환경 변수",
       "비고"
      ],
      "rows": [
       [
        "OpenAI\nAF_VENDOR=openai",
        "OPENAI_API_KEY",
        "OpenAI 공식 API; 인증 경계까지 연결 검증 완료; 실제 키 검증은 자격 증명 대기 중"
       ],
       [
        "Anthropic · Claude\nAF_VENDOR=anthropic",
        "ANTHROPIC_API_KEY",
        "Anthropic 공식 API; 네이티브 Messages API(호환 레이어 미사용); 인증 경계까지 연결 검증 완료; 실제 키 검증은 자격 증명 대기 중"
       ],
       [
        "Google · Gemini\nAF_VENDOR=google",
        "GEMINI_API_KEY",
        "Google 공식 API; Google 공식 OpenAI 호환 엔드포인트 사용; 인증 경계까지 연결 검증 완료; 실제 키 검증은 자격 증명 대기 중"
       ],
       [
        "xAI · Grok\nAF_VENDOR=xai",
        "XAI_API_KEY",
        "xAI 공식 API; 인증 경계까지 연결 검증 완료; 실제 키 검증은 자격 증명 대기 중"
       ],
       [
        "Mistral AI\nAF_VENDOR=mistral",
        "MISTRAL_API_KEY",
        "Mistral AI 공식 API; 인증 경계까지 연결 검증 완료; 실제 키 검증은 자격 증명 대기 중"
       ],
       [
        "Cohere · Command\nAF_VENDOR=cohere",
        "COHERE_API_KEY",
        "Cohere 공식 API; Cohere 공식 호환 API 사용(네이티브 /v2 형식이 아님); 인증 경계까지 연결 검증 완료; 실제 키 검증은 자격 증명 대기 중"
       ],
       [
        "DeepSeek\nAF_VENDOR=deepseek",
        "DEEPSEEK_API_KEY",
        "DeepSeek 공식 API; 인증 경계까지 연결 검증 완료; 실제 키 검증은 자격 증명 대기 중"
       ],
       [
        "Alibaba Cloud · Qwen\nAF_VENDOR=qwen",
        "DASHSCOPE_API_KEY",
        "Alibaba Cloud DashScope (Qwen); 인증 경계까지 연결 검증 완료; 실제 키 검증은 자격 증명 대기 중"
       ],
       [
        "Moonshot AI · Kimi\nAF_VENDOR=kimi",
        "MOONSHOT_API_KEY",
        "Moonshot (Kimi); 인증 경계까지 연결 검증 완료; 실제 키 검증은 자격 증명 대기 중"
       ],
       [
        "Zhipu AI · GLM\nAF_VENDOR=glm",
        "GLM_API_KEY",
        "Zhipu GLM; 인증 경계까지 연결 검증 완료; 실제 키 검증은 자격 증명 대기 중"
       ],
       [
        "OpenRouter (aggregator)\nAF_VENDOR=openrouter",
        "OPENROUTER_API_KEY",
        "OpenRouter 애그리게이터; 인증 경계까지 연결 검증 완료; 실제 키 검증은 자격 증명 대기 중"
       ],
       [
        "Ollama (local)\nAF_VENDOR=ollama",
        "OLLAMA_API_KEY",
        "로컬 / LAN Ollama; AF_TRACK은 local이어야 합니다; 로컬 트랙 실제 호출로 검증됨; 로컬 실행 시 키 불필요"
       ],
       [
        "BotWork (in-house)\nAF_VENDOR=ollama(자체 모델)",
        "—",
        "자체 모델은 로컬 Ollama 트랙에서 호스팅(GGUF)되며 별도 엔드포인트와 자격 증명이 없습니다. 프리셋 — 등록 경로 검증 완료"
       ]
      ]
     },
     "code": "AF_VENDOR=deepseek\nAF_MODEL=deepseek-chat\nAF_TRACK=chat\nDEEPSEEK_API_KEY=<your key>",
     "list": [
      "AF_TRACK은 채널 트랙입니다. 클라우드 공급업체는 chat, Ollama는 local을 사용합니다. 트랙이 잘못되면 어댑터를 찾을 수 없어 실행이 실패하고 사유가 기록됩니다.",
      "함께 제공되는 botwork.env.example에는 모든 AF_* 변수가 나열되어 있습니다 — 그대로 채워 넣으세요."
     ]
    },
    {
     "h": "웹에서 바로 사용(내 API)",
     "body": [
      "런타임을 설치하고 싶지 않다면 웹에서 바로 사용할 수 있습니다. botswork.me를 열면 대화 창이 뜨고, Bot Work 계정으로 로그인하면 시작할 수 있습니다. 작업은 플랫폼 쪽 Bot Work가 실행합니다. 첨부한 파일을 읽고 도구를 사용할 수 있으며, 위험도가 높은 작업은 먼저 승인 카드가 떠서 여러분의 결정을 기다립니다.",
      "웹 채팅은 연결한 내 API로 동작합니다. 제공업체 설정을 저장하거나 한 대화에만 키를 붙여 넣으세요. 연결이 없으면 보낼 수 없고 연결·스토어 입구가 표시됩니다."
     ],
     "list": [
      "로그인이 필요합니다. 로그인하지 않은 방문자는 공개 페이지만 볼 수 있고, 대화·업로드·봇 만들기는 계정이 필요합니다.",
      "보내기 전에 내 API를 연결하세요. 사용량은 사이드바 계정 카드와 입력창 옆 링에서 확인합니다.",
      "작업 공간에는 업로드한 파일과 어시스턴트가 저장한 파일이 들어갑니다. 파일당 한도는 페이지 표시를 따릅니다. 가득 차면 필요한 것을 내려받고 삭제하세요.",
      "파일과 데이터는 플랫폼에 저장됩니다. 신경 쓰이면 로컬 런타임을 사용하세요. 데이터가 내 기기를 떠나지 않습니다.",
      "연결 실패, 잘못된 키, 작업 공간 부족은 이유가 명확히 표시됩니다. 몰래 낮추거나 파일을 버리지 않습니다."
     ]
    },
    {
     "h": "대화 창 둘러보기",
     "body": [
      "대화 페이지가 Bot Work의 메인 화면이며, 데스크톱과 휴대폰에서 같은 레이아웃을 씁니다. 휴대폰에서는 사이드바가 서랍 형태로 바뀌어 왼쪽 위 버튼으로 엽니다."
     ],
     "steps": [
      [
       "상단 바의 버튼 세 개",
       "왼쪽은 사이드바 버튼입니다. 가운데는 현재 봇의 아바타와 이름으로, 누르면 다른 봇들의 둥근 아바타가 오른쪽에서 슬라이드되어 나오고, 누른 봇으로 전환됩니다. 오른쪽 톱니바퀴는 설정을 엽니다."
      ],
      [
       "사이드바",
       "위쪽은 세션 목록입니다. 모든 봇의 세션이 함께 나열되고, 각 행에 어느 봇의 것인지 표시됩니다. 누르면 그 세션으로 이동합니다. 목록 아래에는 이동 행(문서, 스토어, 설정)이 있습니다."
      ],
      [
       "계정 및 사용량",
       "사이드바 맨 아래에 계정 아바타와 이름이 있고, 그 아래 카드에 내 API 상태와 사용량 입구가 표시됩니다."
      ],
      [
       "입력 바",
       "투명한 유리 질감의 입력 바입니다. 왼쪽 클립으로 파일을 첨부하고, 오른쪽 종이비행기로 보냅니다. 어시스턴트가 작업하는 동안 진행 상황이 대화에 실시간으로 흐르고, 여러분의 결정이 필요한 단계에서는 멈춰서 기다립니다."
      ]
     ]
    },
    {
     "h": "일반적인 작업 흐름",
     "steps": [
      [
       "작업 보내기, 승인 결정하기",
       "UI에서 세션을 만들고 작업을 설명하면 실행됩니다. 진행 상황이 실시간으로 스트리밍됩니다. 고위험 작업(파일 삭제, 명령 실행 등)은 먼저 승인 카드(인터럽트)를 표시합니다 — 허용하지 않으면 아무것도 실행되지 않으며, 거부하거나 시간이 초과되어도 실행되지 않습니다."
      ],
      [
       "첨부 파일 작업",
       "첨부 버튼을 사용하여 파일을 업로드하세요(파일당 10MB). 파일은 런타임에 스테이징되고 작업에서 id로 참조됩니다. 스크립트 가능한 형식은 다운로드 전용이며 페이지에서 인라인으로 열리지 않습니다."
      ],
      [
       "기억하게 하기",
       "런타임은 상주 블록과 사실 저장소, 두 가지 메모리 계층을 유지합니다. 보관할 가치가 있는 사실은 자동으로 추출되어 세션 간에 불러올 수 있습니다. 메모리 보기에서 기억하고 있는 내용을 확인할 수 있습니다."
      ],
      [
       "플러그인으로 확장하기",
       "플러그인은 링크 또는 로컬 패키지에서 설치합니다. 설치 시 먼저 서명을 확인합니다. 신뢰 목록에 없는 서명자는 즉시 거부됩니다. 설치 후에도 항목별로 권한을 부여하고 플러그인을 활성화해야 세션에서 호출할 수 있습니다."
      ]
     ]
    },
    {
     "h": "문제 해결",
     "list": [
      "실행 시 503 engine-unavailable 응답: AF_VENDOR / AF_MODEL이 아직 설정되지 않았습니다 — 설정한 후 런타임을 다시 시작하세요.",
      "Ollama에 연결할 수 없음: Ollama가 로컬에서 실행 중인지(기본값 127.0.0.1:11434) 확인하고 AF_TRACK=local로 설정하세요. 다른 주소를 사용하려면 AF_OLLAMA_BASE를 사용하세요.",
      "승인 카드에 아무도 응답하지 않으면 어떻게 되나요: 기본적으로 120초 후에 시간 초과로 처리되고 안전하게 실패합니다 — 작업이 무한정 중단되지 않습니다. AF_APPROVAL_TIMEOUT_MS로 조정할 수 있습니다."
     ]
    }
   ]
  },
  "quota": {
   "t": "할당량 및 사용량 · Bot Work",
   "h": "할당량 및 사용량",
   "sub": "Bot Work는 호스팅 모델과 구독 요금제를 더 이상 제공하지 않습니다. 채팅은 내 API로 동작하고 스토어는 그대로 유지됩니다. 비용 부담과 사용량 위치를 설명합니다.",
   "blocks": [
    {
     "h": "비용은 누구에게 내나요",
     "body": [
      "채팅과 도구 실행은 연결한 API(BYOK)를 사용합니다. 요금은 제공업체가 자체 규칙으로 청구하고, Bot Work는 모델 요금을 받지 않으며 크레딧이나 요금제 한도도 없습니다.",
      "내 API가 연결되지 않으면 보낼 수 없습니다. 페이지는 연결을 안내하며 플랫폼 모델로 몰래 바꾸지 않습니다. 설정에 내 API를 저장하거나 스토어에서 구매해 상품 설명대로 연결하세요."
     ]
    },
    {
     "h": "모델과 한도",
     "list": [
      "사용 가능한 모델은 제공업체와 선택한 모델에 달렸고, Bot Work가 등급으로 제한하지 않습니다.",
      "사고 깊이, 도구, 커넥터는 현재 어시스턴트 설정을 따르며 요금제와 무관합니다.",
      "속도 제한, 잔액 부족, 잘못된 키에서는 실행이 멈추고 이유가 표시됩니다. 몰래 모델을 바꾸지 않습니다.",
      "사용량은 입력창 옆 링과 전체 사용량 페이지에서 내 API의 입력/출력으로 확인합니다.",
      "스토어 상품, 플러그인, 지갑 충전은 플랫폼 요금으로 모델 요금과 별도입니다."
     ]
    },
    {
     "h": "사용량 확인 위치",
     "body": [
      "로그인 후 사이드바 아래 계정 카드와 사용량 입구에서 내 API 상태를 확인하고, 전체 사용량 페이지에서 대화별·누적 입출력을 봅니다."
     ],
     "list": [
      "연결된 제공업체와 모델",
      "이 대화의 입력 / 출력 사용량",
      "지갑 잔액과 스토어 주문"
     ]
    },
    {
     "h": "연결이 안 되거나 사용량이 이상할 때",
     "list": [
      "키, 모델명, 엔드포인트를 확인하고 다시 저장해 재검증하세요.",
      "제공업체에서 잔액, 속도 제한, 모델 사용 가능 여부를 확인하세요.",
      "제한된 네트워크에서는 열리지 않을 수 있습니다. 다른 네트워크에서 다시 시도하세요. 초안은 유지됩니다."
     ]
    }
   ]
  },
  "dev": {
   "t": "개발자 문서 · Bot Work 문서",
   "h": "개발자 문서",
   "sub": "프레임워크의 형태와 확장 지점을 설명합니다. 더 자세한 구현 노트는 프레임워크 저장소의 docs/에 있습니다.",
   "blocks": [
    {
     "h": "아키텍처 한눈에 보기",
     "list": [
      "커널: Host 어셈블리 + EventLog입니다. 모든 상태 변경은 로그에 기록되며, 세션 상태는 로그에서 다시 구축할 수 있습니다 — 이는 재연결 재생과 충돌 복구의 근간입니다.",
      "게이트웨이: 모델 호출을 위한 단일 출구입니다 — 라우팅, 청구 귀속 및 장애 조치 체인(한 공급업체가 다운되면 실행이 턴 내에서 전환되며, 그 과정이 표시됩니다).",
      "액세스: 하나의 형태 뒤에 있는 12개의 공급업체 어댑터입니다. 각 공급업체의 프로토콜 특이사항(스트림 형태, 오류 코드, 기능 주장)은 해당 어댑터가 흡수합니다. 스트림 어셈블리는 공급업체의 call id를 기준으로 호출을 키잉합니다.",
      "프로토콜: 커널 이벤트를 AG-UI에 정렬된 이벤트 어휘로 변환하는 HTTP + SSE 프로토콜 서버이며, 세션 / 실행 / 인터럽트 / 상태 엔드포인트를 제공합니다(API 참조 참조).",
      "도구: 위험 등급이 지정됩니다. 고위험 작업은 실행 전에 승인 인터럽트를 통과해야 합니다.",
      "메모리: 상주 블록 + 사실 저장소입니다. 추출과 통합은 게이트웨이를 통해 소형 모델을 호출하고, 임베딩은 로컬 Ollama를 사용합니다(선택 사항).",
      "플러그인: 서명 신뢰 + 권한 부여 수명 주기입니다. 플러그인 비밀은 호스트가 보관합니다 — 플러그인은 이름만 보고 값은 보지 못합니다.",
      "샌드박스 및 브라우저: 제한된 실행 환경과 뷰어가 있는 브라우저 화면입니다. 자격 증명은 볼트에 보관되며 프레임워크 측에서는 디스크에 기록되지 않습니다."
     ]
    },
    {
     "h": "프로토콜 이벤트",
     "body": [
      "이벤트 봉투는 고정되어 있습니다: { v: 1, seq, sessionId, runId?, timestamp, type }. seq는 세션 내에서 단조롭게 증가하며 재연결 재생의 기준점이 됩니다. 전송은 SSE입니다. 각 이벤트는 id: <seq>, event: <type>, data: <envelope JSON> 형식으로 기록됩니다. Last-Event-ID 헤더(또는 ?fromSeq=)를 사용하여 재연결하면 간격을 재생한 후 라이브로 전환됩니다. 재생 매개변수가 없는 연결은 스냅샷부터 시작합니다. 하트비트 주석 행은 15초마다 기록됩니다. 알 수 없는 이벤트 유형이나 지원되지 않는 프로토콜 버전은 조용히 손상되지 않고 명확하게 거부됩니다."
     ],
     "table": {
      "head": [
       "이벤트",
       "의미"
      ],
      "rows": [
       [
        "RUN_STARTED / RUN_FINISHED / RUN_ERROR",
        "작업 실행이 시작, 종료 또는 실패합니다"
       ],
       [
        "STEP_STARTED / STEP_FINISHED",
        "단일 단계(도구 또는 추론)의 경계"
       ],
       [
        "TEXT_MESSAGE_START / CONTENT / END",
        "스트리밍되는 어시스턴트 텍스트의 세 단계"
       ],
       [
        "REASONING_MESSAGE_*",
        "스트리밍되는 추론 콘텐츠의 세 단계"
       ],
       [
        "TOOL_CALL_START / ARGS / END / RESULT",
        "도구 호출의 시작, 인수, 종료 및 결과"
       ],
       [
        "STATE_SNAPSHOT / STATE_DELTA",
        "전체 공유 상태 스냅샷 및 델타 (JSON Merge Patch)"
       ],
       [
        "MESSAGES_SNAPSHOT",
        "메시지 목록의 스냅샷"
       ],
       [
        "INTERRUPT_OPENED / INTERRUPT_RESOLVED",
        "인터럽트(승인 등)가 열리고 결정됩니다"
       ],
       [
        "ACTIVITY_SNAPSHOT / ACTIVITY_DELTA",
        "브라우저 라이브 카드 스냅샷 및 델타"
       ]
      ]
     }
    },
    {
     "h": "인터럽트 및 승인",
     "body": [
      "승인, 로그인 프롬프트, 민감한 확인 및 브라우저 인계는 하나의 인터럽트/재개 채널을 공유합니다 (종류: approval / login / sensitive-confirm / takeover). 인터럽트가 열리면 실행은 결정을 기다리며 프로세스 내에서 일시 중단됩니다. 결정은 POST /api/interrupts/:id/resume를 통해 decision approve / reject / edit(editedArgs 필수) / confirm / cancel로 제출되며, 선택적으로 사람이 수행한 작업을 설명하는 userSummary를 함께 제출할 수 있습니다. 재개하면 동일한 실행으로 돌아갑니다. 마감 기한 전에 아무도 결정하지 않으면 시간 초과로 처리되고 안전하게 실패합니다 — 기본적으로 승인되는 경우는 없습니다."
     ]
    },
    {
     "h": "플러그인 개발",
     "list": [
      "설치 경로는 세 가지입니다: 링크(url), 로컬 경로(path), 인라인 번들(bundle)이며, 모두 POST /api/plugins/install을 통해 이루어집니다.",
      "서명 신뢰는 엄격한 게이트입니다. 서명자의 공개 키가 AF_PLUGIN_TRUSTED_KEYS(JSON: signer → Ed25519 공개 키 PEM)에 있어야 합니다. 기본 빈 목록은 모든 설치를 거부합니다. 끌 수 있는 스위치는 없습니다.",
      "수명 주기: install → grant(항목별 부여; 잘못된 grants 형태는 400 반환) → enable / disable → deprecate; 보류 중인 업데이트는 검토를 거친 후 {accept}로 업데이트합니다. 런타임 설정은 PUT settings를 통해 기록됩니다.",
      "플러그인은 호스트 비밀 값을 볼 수 없습니다. 비밀은 AF_PLUGIN_SECRET_<NAME>으로 호스트에 주입됩니다. 플러그인은 이름으로 참조하고 호스트가 대신 호출합니다."
     ]
    },
    {
     "h": "스킬 개발",
     "body": [
      "스킬은 버전이 지정된 시스템 프롬프트 자산입니다. 봇에 대해 활성화되면 모든 턴의 시스템 프롬프트 어셈블리에 자동으로 참여하는 절차 텍스트입니다. 어셈블리 순서는 고정되어 있습니다: baseline → memory → skills → intent note — 스킬은 상시 절차이며 턴의 임시 노트보다 앞에 옵니다. 스킬 공급업체가 실패해도 실행이 차단되지 않습니다(턴은 스킬 텍스트 없이 진행됩니다)."
     ]
    },
    {
     "h": "로컬 모델",
     "list": [
      "Ollama 어댑터는 로컬 트랙(AF_TRACK=local)에서 실행됩니다. 모델 기능(도구 지원, 컨텍스트 길이 등)은 Ollama의 show 엔드포인트에서 다시 읽어 측정하며 추측하지 않습니다 — 템플릿이 완성 전용인 모델은 도구 작업에 적합하지 않은 것으로 판단되고 사유가 명시됩니다.",
      "풀 관리: 단일 비행(한 번에 하나의 풀만 수행), 진행 상황을 조회할 수 있으며, 풀이 완료되는 즉시 기능 캐시가 무효화됩니다. 설치되지 않은 모델은 선택할 수 없습니다.",
      "벡터 임베딩: AF_EMBED_MODEL과 AF_EMBED_DIM이 모두 설정된 경우에만 활성화됩니다. 메모리의 의미적 회상은 이들과 함께 켜집니다. 이들이 없으면 메모리는 리터럴 경로만 사용합니다 — 의미적 검색을 하는 척하지 않습니다."
     ]
    },
    {
     "h": "상태 쓰기 규율",
     "body": [
      "클라이언트는 세션 상태를 예측적으로만 쓸 수 있습니다: POST /api/sessions/:id/state에 JSON Patch 배열(선택적으로 기준이 되는 시퀀스를 표시하는 baseSeq 포함)을 제출합니다. 서버는 권위 있는 상태의 복사본에 패치를 시험 적용합니다. 경로가 없거나, 패치가 범위를 벗어나거나, 형태가 잘못된 경우 409로 거부되고, 거부는 감사 로그에 기록되며, 권위 있는 스냅샷이 브로드캐스트되어 클라이언트가 롤백할 수 있습니다. 클라이언트는 서버 상태를 직접 변경할 필요가 없으며, 변경해서도 안 됩니다."
     ]
    }
   ]
  },
  "apiref": {
   "t": "API 참조 · Bot Work 문서",
   "h": "API 참조",
   "sub": "BotWork 런타임 프로토콜 서버를 구현과 대조하여 엔드포인트별로 검증했습니다(프레임워크의 src/protocol/server.ts).",
   "base": [
    "Base URL: 사용 중인 런타임의 주소이며, 기본값은 http://127.0.0.1:8787입니다 (AF_HOST / AF_PORT로 변경 가능). 요청과 응답은 JSON입니다(이벤트 스트림과 파일 다운로드 제외). 오류는 { error, message? } 또는 { error, issues? } 형태를 사용합니다.",
    "인증: 현재 빌드의 프로토콜 API에는 기본 제공되는 토큰 인증이 없습니다. 호출자 신원은 호스트 어셈블리에 의해 고정됩니다. 루프백 또는 신뢰할 수 있는 LAN에서만 접근하도록 설계되었습니다. 공급업체 API 키는 런타임 프로세스의 환경에만 존재하며 이 API를 통해 전송되지 않습니다. 네트워크 접근이 필요한 경우 앞에 인증된 리버스 프록시를 직접 배치하세요 — 포트를 인터넷에 직접 노출하지 마세요."
   ],
   "groups": [
    {
     "h": "상태 및 세션",
     "rows": [
      [
       "GET",
       "/api/health",
       "활성 프로브입니다. { status: \"ok\", protocol: 1, sessions: <current session count> }를 반환합니다."
      ],
      [
       "GET",
       "/api/sessions",
       "모든 세션 요약: { sessions: [{ id, status, runStatus?, summary?, messageCount, toolCallCount, updatedAt }] }."
      ],
      [
       "POST",
       "/api/sessions",
       "세션을 만듭니다. 본문에 { id }를 포함하여 id를 선택할 수 있습니다(그렇지 않으면 서버에서 생성합니다). 201 { id }를 반환합니다. 잘못된 id는 400 invalid-session-id를 반환합니다."
      ]
     ]
    },
    {
     "h": "실행 및 이벤트",
     "rows": [
      [
       "POST",
       "/api/sessions/:id/runs",
       "실행을 시작합니다. 본문 { task (required), taskKind: \"general\" | \"coding\" (default general), clientMsgId? }. 202 { sessionId, accepted: true }를 반환합니다. 실행 중인 세션은 409 run-active를 반환합니다. 모델 엔진이 구성되지 않은 경우 503 engine-unavailable를 반환합니다. 빈 작업은 400 task-required를 반환합니다. clientMsgId(≤256자)를 사용하면 제출이 (session, key)별로 멱등성을 가집니다. 반복 제출 시 202 { deduplicated: true, state }를 반환하고 두 번째 실행을 시작하지 않습니다 — 키는 하나의 제출을 의미하므로 새 작업에 키를 재사용하지 마세요."
      ],
      [
       "GET",
       "/api/sessions/:id/events",
       "SSE 이벤트 스트림입니다. 와이어 형식: id: <seq> / event: <type> / data: <envelope JSON>. Last-Event-ID(또는 ?fromSeq=)를 보내면 간격을 재생합니다. 없으면 스냅샷이 먼저 전송됩니다. 하트비트 주석 행은 15초마다 전송됩니다. 봉투와 이벤트 어휘는 개발자 문서의 “프로토콜 이벤트”를 참조하세요."
      ],
      [
       "GET",
       "/api/sessions/:id/state",
       "전체 공유 세션 상태를 읽습니다: { state }."
      ],
      [
       "POST",
       "/api/sessions/:id/state",
       "예측적 상태 쓰기입니다. 본문 { patch: [JSON Patch ops], baseSeq? }. 성공: 200 { accepted: true }. 거부: 409 { error: \"state-write-rejected\", reason, path } 및 권위 있는 스냅샷 브로드캐스트. 잘못된 본문: 400 invalid-state-write."
      ]
     ]
    },
    {
     "h": "인터럽트 (승인)",
     "rows": [
      [
       "POST",
       "/api/interrupts/:id/resume",
       "결정을 제출합니다. 본문 { decision: \"approve\" | \"reject\" | \"edit\" | \"confirm\" | \"cancel\", reason?, editedArgs? (required when decision=edit), userSummary?, approver? }. 성공: 200 { resolution }. 잘못된 형식: 400 invalid-resume; 상태 충돌: 409. 시간 초과 결정은 서버 자체에서 처리합니다 — 호출이 필요하지 않습니다."
      ]
     ]
    },
    {
     "h": "카탈로그 및 플러그인",
     "rows": [
      [
       "GET",
       "/api/catalog",
       "생성형 UI 컴포넌트 카탈로그: { components: [...] } (렌더 도구와 카드를 그리는 클라이언트에서 사용합니다)."
      ],
      [
       "GET",
       "/api/plugins",
       "설치된 플러그인: { plugins: [plugin view] }. 플러그인 보기에는 id, name, version, state, trustTier, signer, manifestHash, description, manifest, grants, settings, source 등이 포함됩니다."
      ],
      [
       "POST",
       "/api/plugins/install",
       "플러그인을 설치합니다. 본문은 { url }(링크) / { path }(로컬) / { bundle }(인라인) 중 하나입니다. 성공: 200 { plugin }. 검증 실패: 422 { error, message, issues? }. 세 가지 중 어느 것도 제공되지 않은 경우: 400 install-source-required. 신뢰 목록에 없는 서명자는 거부됩니다(fail-closed)."
      ],
      [
       "GET",
       "/api/plugins/:id",
       "하나의 플러그인 보기입니다. 플러그인이 없으면 404 plugin-not-found를 반환합니다."
      ],
      [
       "DELETE",
       "/api/plugins/:id",
       "제거합니다. 제거 후 플러그인 보기를 반환합니다."
      ],
      [
       "POST",
       "/api/plugins/:id/grant",
       "권한을 항목별로 부여합니다. 본문 { grants } (누락 시: 400 grants-required; 잘못된 형태: 400)."
      ],
      [
       "POST",
       "/api/plugins/:id/enable",
       "플러그인을 활성화합니다."
      ],
      [
       "POST",
       "/api/plugins/:id/disable",
       "플러그인을 비활성화합니다."
      ],
      [
       "POST",
       "/api/plugins/:id/deprecate",
       "사용 중단으로 표시합니다."
      ],
      [
       "POST",
       "/api/plugins/:id/review",
       "보류 중인 업데이트를 검토합니다."
      ],
      [
       "POST",
       "/api/plugins/:id/update",
       "업데이트를 결정합니다. 본문 { accept: true | false }."
      ],
      [
       "PUT",
       "/api/plugins/:id/settings",
       "플러그인 설정을 기록합니다. 본문 { values: {...} } (또는 설정 객체 자체)."
      ]
     ]
    },
    {
     "h": "메모리 (읽기 전용 화면)",
     "rows": [
      [
       "GET",
       "/api/memory/status?botId=",
       "메모리 상태 및 개수: { botId, status, counts }. botId는 기본적으로 어셈블리의 기본 봇을 사용합니다."
      ],
      [
       "GET",
       "/api/memory/blocks?botId=",
       "상주 메모리 블록: { botId, blocks: [{ label, description, value, chars, limit, resident, updatedAt }] }."
      ],
      [
       "GET",
       "/api/memory/facts?botId=&at=",
       "사실 저장소의 현재 상태: { botId, facts: [{ id, subject, predicate, object, validFrom, validTo, supersededBy, invalidatedReason, mergedFrom }], historyCount }. at(밀리초 타임스탬프)를 사용하면 해당 시점의 사실을 반환하고 응답에 at를 에코합니다."
      ]
     ]
    },
    {
     "h": "업로드 및 브라우저",
     "rows": [
      [
       "POST",
       "/api/uploads",
       "파일 하나를 스테이징합니다. 본문은 원시 파일 바이트입니다(폼 아님). 파일 이름은 x-file-name 헤더(URL 인코딩)로 전달되고 Content-Type이 mime이 됩니다. 파일당 상한은 10MB입니다. 초과 시: 413 upload-too-large. 성공: 201 { uploadId, name, size, mime, classification }."
      ],
      [
       "GET",
       "/api/uploads/:id",
       "스테이징 바인딩 하에서 스테이징된 파일을 다시 읽습니다. 이미지와 읽을 수 있는 텍스트는 인라인으로 제공됩니다. 그 외의 모든 항목(활성 형식, 실행 파일)은 nosniff와 함께 첨부 파일 다운로드로 강제됩니다. 바인딩 불일치와 없는 id는 동일한 404 upload-not-found를 반환합니다."
      ],
      [
       "GET",
       "/api/viewer/ws",
       "브라우저 라이브 카드를 위한 WebSocket 업그레이드 엔드포인트입니다(프레임 스트림 및 인계 협상). 브라우저 화면이 어셈블된 경우에만 사용할 수 있습니다 — 일반 HTTP 요청은 501을 반환합니다."
      ],
      [
       "GET",
       "/",
       "PWA 셸 페이지입니다(런타임 자체 웹 UI)."
      ]
     ]
    }
   ],
   "note": "이 페이지에는 프로토콜 서버의 현재 빌드에 존재하는 엔드포인트만 나열되어 있습니다. 어셈블되지 않은 화면(플러그인 / 메모리 / 업로드 / 브라우저)은 해당 경로에서 404 not-found로 응답합니다 — 이는 예상된 동작입니다.",
   "byok": {
    "h": "내 API 사용",
    "body": [
     "채팅은 내 API로 동작합니다. 계정 센터의 “My API”에 제공업체 설정(제공업체, 모델, 엔드포인트, 키)을 저장하면 모든 봇이 사용하고, 한 대화에만 키를 붙여 넣을 수도 있습니다.",
     "사용 키 순서는 고정입니다. 대화에 붙인 키가 먼저, 다음이 저장한 “My API”입니다. 쓸 수 있는 키가 없으면 보낼 수 없고 플랫폼 모델로 몰래 바꾸지 않습니다. 키가 거부되면 오류와 함께 멈춥니다."
    ],
    "list": [
     "저장하기 전에 먼저 확인합니다. 저장하려는 구성으로 공급자에게 물어보고, 통과하지 못하면 아무것도 저장되지 않으며 이유가 분명히 표시됩니다. 주소가 잘못되었거나 안전하지 않음, 키가 거부됨, 모델이 공급자 목록에 없음, 공급자에 연결할 수 없음 중 하나입니다.",
     "선택지는 12개입니다. 공급자 11곳의 공식 엔드포인트와, 호환되는 API 주소를 넣는 사용자 지정 엔드포인트 1개입니다. 내 컴퓨터에서 도는 Ollama는 목록에 없습니다. 내 컴퓨터에 있어서 이 사이트가 닿을 수 없기 때문입니다.",
     "키는 사용될 뿐, 표시되지 않습니다. 저장한 뒤 페이지에는 마스크와 마지막 4자리만 보이며, 전체 키가 어떤 페이지나 기록에도 나타나지 않습니다.",
     "모델이나 공급자를 바꿀 때 키 칸을 비워 둘 수 있습니다. 비워 두면 '이미 저장된 키를 그대로 쓴다'는 뜻이며, 변경을 저장하기 전에 그 키로 다시 확인합니다.",
     "“비활성화하고 키 삭제”를 고르면 설정과 키가 함께 삭제됩니다. 다시 보내려면 재연결이 필요합니다. 비활성 상태로 보관하는 방식은 없습니다."
    ]
   }
  }
 },
 "es": {
  "metaT": "Documentación · Bot Work",
  "h": "Documentación de Bot Work",
  "sub": "Guía del usuario, documentación para desarrolladores y referencia de la API. Empieza directamente en la web o instala el entorno de ejecución en tu propia máquina con la guía del usuario, y profundiza después según lo necesites.",
  "cols": [
   [
    "Guía del usuario",
    "Instala, configura un proveedor, ejecuta tu primera tarea. Para todos los usuarios.",
    "/guide"
   ],
   [
    "Documentación para desarrolladores",
    "Arquitectura, eventos de protocolo, desarrollo de plugins y skills, modelos locales. Para quienes amplían el framework.",
    "/dev"
   ],
   [
    "Referencia de API",
    "La API HTTP + SSE del entorno de ejecución de BotWork (servidor de protocolo), endpoint por endpoint con parámetros y formas.",
    "/api"
   ],
   [
    "Tu propia API y uso",
    "Cómo conectar tu propia API, dónde ver el uso y cómo funcionan la tienda y la cartera.",
    "/quota"
   ]
  ],
  "quickT": "Inicio rápido (3 pasos)",
  "quick": [
   [
    "Descargar e instalar",
    "En la página de descargas elige la línea «Paquete marco» para tu plataforma; verifica el SHA-256 publicado antes de descomprimir."
   ],
   [
    "Configurar un modelo",
    "Establece AF_VENDOR, AF_MODEL y la clave API del proveedor para el proceso de ejecución (consulta «Configurar un proveedor» en la guía). Ollama local no necesita clave."
   ],
   [
    "Abrir la interfaz y enviar una tarea",
    "El entorno de ejecución sirve su interfaz y API en 127.0.0.1:8787 de forma predeterminada; ábrela para crear sesiones, enviar tareas y decidir tarjetas de aprobación."
   ]
  ],
  "navHere": "Esta página",
  "guide": {
   "t": "Guía del usuario · Documentación de Bot Work",
   "h": "Guía del usuario",
   "sub": "De la instalación a tu primera tarea completada.",
   "blocks": [
    {
     "h": "Instalar en tres pasos",
     "steps": [
      [
       "Descargar",
       "En la página de descargas, elige el paquete marco para tu plataforma. Los voluntarios que ejecutan un nodo eligen en su lugar la línea «Paquete de nodo (voluntarios)»: las dos líneas se enumeran y verifican por separado."
      ],
      [
       "Verificar",
       "Compara el SHA-256 del manifiesto de la versión con tu archivo; las comprobaciones de firma se ejecutan automáticamente en el instalador. No instales si no coincide."
      ],
      [
       "Instalar y emparejar",
       "Ejecuta el instalador y empareja el dispositivo con tu cuenta de Bot Work. El dispositivo queda entonces gestionado bajo tu cuenta y puede revocarse en cualquier momento en Centro de cuenta → Dispositivos con sesión iniciada."
      ]
     ]
    },
    {
     "h": "Iniciar el entorno de ejecución",
     "body": [
      "El cliente incluye el entorno de ejecución integrado. Para la forma manual (un servidor, o un botwork.zip descomprimido), ejecuta el servidor de protocolo bajo un guardián de procesos:"
     ],
     "code": "pm2 start dist/src/server-main.js --name botwork\n# o el CLI incluido como servicio: node dist/src/runtime/entry.js install && node dist/src/runtime/entry.js start",
     "list": [
      "Escucha en 127.0.0.1:8787 de forma predeterminada (AF_HOST / AF_PORT lo cambian); abrir esa dirección en un navegador te da la interfaz PWA.",
      "Sin ningún modelo configurado el servicio igualmente se inicia, pero las ejecuciones responden 503 con un engine-unavailable explícito: configura primero un proveedor (siguiente sección).",
      "Todo permanece en tu máquina: AF_DATA_DIR (predeterminado ./data) guarda el registro de eventos y la memoria; AF_WORKSPACE (predeterminado ./workspace) es el espacio de trabajo de tareas."
     ]
    },
    {
     "h": "Configurar un proveedor",
     "body": [
      "El entorno de ejecución elige un proveedor y un modelo mediante variables de entorno. Reinicia el proceso después de cambiarlas. La clave API de un proveedor va solo al entorno del proceso de ejecución: nunca viaja a través de ninguna página web ni API. El directorio de proveedores tiene ahora 13 filas: 12 proveedores y una fila propia de BotWork. El endpoint y el protocolo de cada proveedor en la nube están verificados con sondeos hasta el límite de autenticación: añade una clave real para usarlo (la verificación en vivo con claves reales avanza por proveedor a medida que llegan las credenciales); la pista local de Ollama ya está verificada con llamadas reales:"
     ],
     "table": {
      "head": [
       "Proveedor",
       "Variable de entorno de credencial",
       "Notas"
      ],
      "rows": [
       [
        "OpenAI\nAF_VENDOR=openai",
        "OPENAI_API_KEY",
        "API oficial de OpenAI; Acceso verificado hasta el límite de autenticación; verificación con clave real pendiente de credenciales"
       ],
       [
        "Anthropic · Claude\nAF_VENDOR=anthropic",
        "ANTHROPIC_API_KEY",
        "API oficial de Anthropic; API Messages nativa (sin capa de compatibilidad); Acceso verificado hasta el límite de autenticación; verificación con clave real pendiente de credenciales"
       ],
       [
        "Google · Gemini\nAF_VENDOR=google",
        "GEMINI_API_KEY",
        "API oficial de Google; Usa el endpoint oficial de Google compatible con OpenAI; Acceso verificado hasta el límite de autenticación; verificación con clave real pendiente de credenciales"
       ],
       [
        "xAI · Grok\nAF_VENDOR=xai",
        "XAI_API_KEY",
        "API oficial de xAI; Acceso verificado hasta el límite de autenticación; verificación con clave real pendiente de credenciales"
       ],
       [
        "Mistral AI\nAF_VENDOR=mistral",
        "MISTRAL_API_KEY",
        "API oficial de Mistral AI; Acceso verificado hasta el límite de autenticación; verificación con clave real pendiente de credenciales"
       ],
       [
        "Cohere · Command\nAF_VENDOR=cohere",
        "COHERE_API_KEY",
        "API oficial de Cohere; Usa la API de compatibilidad oficial de Cohere (no el formato nativo /v2); Acceso verificado hasta el límite de autenticación; verificación con clave real pendiente de credenciales"
       ],
       [
        "DeepSeek\nAF_VENDOR=deepseek",
        "DEEPSEEK_API_KEY",
        "API oficial de DeepSeek; Acceso verificado hasta el límite de autenticación; verificación con clave real pendiente de credenciales"
       ],
       [
        "Alibaba Cloud · Qwen\nAF_VENDOR=qwen",
        "DASHSCOPE_API_KEY",
        "Alibaba Cloud DashScope (Qwen); Acceso verificado hasta el límite de autenticación; verificación con clave real pendiente de credenciales"
       ],
       [
        "Moonshot AI · Kimi\nAF_VENDOR=kimi",
        "MOONSHOT_API_KEY",
        "Moonshot (Kimi); Acceso verificado hasta el límite de autenticación; verificación con clave real pendiente de credenciales"
       ],
       [
        "Zhipu AI · GLM\nAF_VENDOR=glm",
        "GLM_API_KEY",
        "Zhipu GLM; Acceso verificado hasta el límite de autenticación; verificación con clave real pendiente de credenciales"
       ],
       [
        "OpenRouter (aggregator)\nAF_VENDOR=openrouter",
        "OPENROUTER_API_KEY",
        "Agregador OpenRouter; Acceso verificado hasta el límite de autenticación; verificación con clave real pendiente de credenciales"
       ],
       [
        "Ollama (local)\nAF_VENDOR=ollama",
        "OLLAMA_API_KEY",
        "Ollama local / en LAN; AF_TRACK debe ser local; Pista local verificada con llamadas reales; sin clave para uso local"
       ],
       [
        "BotWork (in-house)\nAF_VENDOR=ollama (modelo propio)",
        "—",
        "Modelo propio alojado en la pista local de Ollama (GGUF); sin endpoint ni credenciales propios. Preajuste: ruta de registro verificada"
       ]
      ]
     },
     "code": "AF_VENDOR=deepseek\nAF_MODEL=deepseek-chat\nAF_TRACK=chat\nDEEPSEEK_API_KEY=<your key>",
     "list": [
      "AF_TRACK es la pista del canal: chat para proveedores en la nube, local para Ollama. Una pista incorrecta no encuentra ningún adaptador y la ejecución falla indicando el motivo por escrito.",
      "El archivo botwork.env.example incluido enumera todas las variables AF_*: complétalo tal cual."
     ]
    },
    {
     "h": "Úsalo en la web (tu propia API)",
     "body": [
      "Si no quieres instalar el entorno de ejecución, úsalo en la web: abre botswork.me y llegarás a la ventana de conversación; inicia sesión con tu cuenta de Bot Work y empieza. Las tareas las ejecuta el Bot Work de la plataforma: puede leer los archivos que adjuntas y trabajar con herramientas, y las acciones de alto riesgo siguen mostrando primero una tarjeta de aprobación para que decidas tú.",
      "El chat web usa la API que conectas: guarda una configuración de proveedor o pega una clave para una sola conversación. Sin tu API no puedes enviar; la página ofrece conectar y tienda."
     ],
     "list": [
      "Es necesario iniciar sesión: quien no ha iniciado sesión solo puede ver las páginas públicas; para conversar, subir archivos y crear bots hace falta una cuenta.",
      "Conecta tu API antes de enviar; el uso está en la tarjeta de cuenta lateral y en el anillo junto al cuadro de texto.",
      "El espacio de trabajo guarda archivos que subes y que guarda el asistente, con límites por archivo según la página; si se llena, descarga lo necesario y borra para hacer sitio.",
      "Archivos y datos se guardan en la plataforma. Si te importa, usa el runtime local: tus datos no salen de tu máquina.",
      "Fallos de conexión, claves inválidas o espacio lleno se indican claramente: nada se degrada en silencio ni se pierde un archivo."
     ]
    },
    {
     "h": "Un recorrido por la ventana de conversación",
     "body": [
      "La página de conversación es la superficie principal de Bot Work, con el mismo diseño en escritorio y en el teléfono: en el teléfono, la barra lateral se convierte en un cajón que se abre desde el botón de arriba a la izquierda."
     ],
     "steps": [
      [
       "Tres botones en la barra superior",
       "A la izquierda, el botón de la barra lateral. En el centro, el avatar y el nombre del bot actual: tócalo y los avatares redondos de tus otros bots se deslizarán desde la derecha; toca uno para cambiar. El engranaje de la derecha abre los ajustes."
      ],
      [
       "La barra lateral",
       "Arriba está la lista de sesiones: las sesiones de todos tus bots aparecen juntas, cada fila etiquetada con el bot al que pertenece; toca una para ir a ella. Debajo de la lista están las filas de acceso (Documentos, Tienda, Ajustes)."
      ],
      [
       "Cuenta y uso",
       "Al final de la barra lateral están tu avatar y nombre; la tarjeta bajo ellos muestra el estado de tu API y la entrada de uso."
      ],
      [
       "La barra de entrada",
       "Una barra de entrada de cristal transparente: el clip de la izquierda adjunta archivos y el avión de papel de la derecha envía. El progreso aparece en la conversación mientras el asistente trabaja, y los pasos que necesitan tu decisión se detienen a esperarte."
      ]
     ]
    },
    {
     "h": "Flujos de tareas habituales",
     "steps": [
      [
       "Enviar una tarea, decidir aprobaciones",
       "Crea una sesión en la interfaz, describe la tarea y se ejecuta. El progreso se transmite en vivo; las acciones de alto riesgo (eliminar archivos, ejecutar comandos, …) generan primero una tarjeta de aprobación (una interrupción): nada se ejecuta a menos que lo permitas, y un rechazo o un tiempo de espera agotado nunca lo ejecuta."
      ],
      [
       "Trabajar con adjuntos",
       "Usa el botón de adjuntar para subir archivos (10MB por archivo). Los archivos se preparan en el entorno de ejecución y se referencian por id en la tarea; los formatos con scripts son solo de descarga y nunca se abren en línea en una página."
      ],
      [
       "Deja que recuerde",
       "El entorno de ejecución mantiene dos capas de memoria: bloques residentes y un almacén de hechos. Los hechos que vale la pena conservar se extraen automáticamente y pueden recuperarse entre sesiones; puedes inspeccionar lo que recuerda en la vista de memoria."
      ],
      [
       "Amplíalo con plugins",
       "Los plugins se instalan desde un enlace o un paquete local. La instalación comprueba primero la firma: un firmante fuera de la lista de confianza es rechazado directamente. Tras instalarlo, aún debes conceder los permisos elemento por elemento y habilitar el plugin antes de que las sesiones puedan llamarlo."
      ]
     ]
    },
    {
     "h": "Solución de problemas",
     "list": [
      "Las ejecuciones responden 503 engine-unavailable: AF_VENDOR / AF_MODEL aún no están establecidos: establécelos y reinicia el entorno de ejecución.",
      "Ollama inalcanzable: asegúrate de que Ollama se esté ejecutando localmente (127.0.0.1:11434 de forma predeterminada) y AF_TRACK=local; usa AF_OLLAMA_BASE para una dirección diferente.",
      "Qué ocurre si nadie responde a una tarjeta de aprobación: después de 120 segundos de forma predeterminada se resuelve como tiempo de espera agotado y falla de forma cerrada: la tarea nunca se queda colgada para siempre. Ajústalo con AF_APPROVAL_TIMEOUT_MS."
     ]
    }
   ]
  },
  "quota": {
   "t": "Cuota y uso · Bot Work",
   "h": "Cuota y uso",
   "sub": "Bot Work ya no ofrece modelos alojados ni planes de suscripción: el chat usa tu propia API y la tienda se mantiene. Aquí se explica quién cobra qué y dónde está el uso.",
   "blocks": [
    {
     "h": "Quién cobra qué",
     "body": [
      "El chat y las herramientas usan la API que conectas (BYOK). Tu proveedor te cobra según sus reglas; Bot Work no cobra por modelos y no hay créditos ni cuota de plan.",
      "Sin tu API conectada no puedes enviar: la página pide conectarla y nunca cambia en silencio a un modelo de la plataforma. Guarda tu API en ajustes o compra una en la tienda y conéctala como indica el producto."
     ]
    },
    {
     "h": "Modelos y límites",
     "list": [
      "Los modelos disponibles dependen de tu proveedor y del modelo elegido; Bot Work no limita modelos por nivel.",
      "La profundidad de pensamiento, herramientas y conectores siguen los ajustes del asistente actual, sin relación con planes.",
      "Límites del proveedor, saldo bajo o clave inválida detienen la ejecución indicando el motivo, sin cambio silencioso de modelo.",
      "El uso se ve en el anillo junto al cuadro de texto y en la página completa, como entrada/salida de tu API.",
      "Productos de la tienda, plugins y recargas de cartera son cargos de la plataforma, separados del coste del modelo."
     ]
    },
    {
     "h": "Dónde consultar el uso",
     "body": [
      "Tras iniciar sesión, la tarjeta de cuenta al final de la barra lateral y la entrada de uso muestran el estado de tu API; la página completa muestra entrada/salida por conversación y total."
     ],
     "list": [
      "Proveedor y modelo conectados",
      "Uso de entrada / salida de esta conversación",
      "Saldo de cartera y pedidos de la tienda"
     ]
    },
    {
     "h": "Si no conecta o el uso se ve mal",
     "list": [
      "Revisa clave, nombre del modelo y endpoint, y guarda de nuevo para reverificar.",
      "Confirma saldo, límites y disponibilidad del modelo con tu proveedor.",
      "En una red restringida el endpoint puede no abrir; reintenta en otra red, tu borrador se conserva."
     ]
    }
   ]
  },
  "dev": {
   "t": "Documentación para desarrolladores · Documentación de Bot Work",
   "h": "Documentación para desarrolladores",
   "sub": "La forma del framework y sus puntos de extensión. Las notas de implementación más profundas están en docs/ del repositorio del framework.",
   "blocks": [
    {
     "h": "Arquitectura de un vistazo",
     "list": [
      "Kernel: ensamblaje del host + un EventLog. Todo cambio de estado llega al registro; el estado de la sesión puede reconstruirse a partir de él: la raíz de la reproducción tras reconexión y de la recuperación tras fallos.",
      "Gateway: la única salida para las llamadas al modelo: enrutamiento, atribución de facturación y una cadena de conmutación por error (si un proveedor cae, la ejecución cambia dentro del turno, de forma visible).",
      "Acceso: doce adaptadores de proveedores tras una misma forma; las particularidades de protocolo de cada proveedor (formas de flujo, códigos de error, declaraciones de capacidad) las absorbe su adaptador. El ensamblaje del flujo indexa las llamadas por el call id del proveedor.",
      "Protocolo: un servidor de protocolo HTTP + SSE que traduce los eventos del kernel a un vocabulario de eventos alineado con AG-UI, además de los endpoints de sesión / ejecución / interrupción / estado (consulta la referencia de API).",
      "Herramientas: clasificadas por riesgo; las acciones de alto riesgo deben pasar una interrupción de aprobación antes de ejecutarse.",
      "Memoria: bloques residentes + un almacén de hechos; la extracción y consolidación llaman a un modelo pequeño a través del gateway, los embeddings usan Ollama local (opcional).",
      "Plugins: confianza de firma + un ciclo de vida de concesiones; los secretos de los plugins los custodia el host: los plugins ven nombres, nunca valores.",
      "Sandbox y navegador: un entorno de ejecución restringido y una interfaz de navegador con visor; las credenciales viven en una bóveda y nunca se escriben en disco en el lado del framework."
     ]
    },
    {
     "h": "Eventos de protocolo",
     "body": [
      "El sobre del evento es fijo: { v: 1, seq, sessionId, runId?, timestamp, type }. seq aumenta de forma monótona dentro de una sesión y ancla la reproducción tras reconexión. El transporte es SSE: cada evento se escribe como id: <seq>, event: <type>, data: <envelope JSON>. Reconecta con un encabezado Last-Event-ID (o ?fromSeq=) para reproducir el hueco y luego pasar a vivo; las conexiones sin parámetro de reproducción parten de una instantánea. Se escribe una línea de comentario de latido cada 15 segundos. Los tipos de evento desconocidos o las versiones de protocolo no compatibles se rechazan de forma explícita, nunca se alteran en silencio."
     ],
     "table": {
      "head": [
       "Evento",
       "Significado"
      ],
      "rows": [
       [
        "RUN_STARTED / RUN_FINISHED / RUN_ERROR",
        "Una ejecución de tarea comienza, termina o falla"
       ],
       [
        "STEP_STARTED / STEP_FINISHED",
        "Límites de un paso individual (herramienta o razonamiento)"
       ],
       [
        "TEXT_MESSAGE_START / CONTENT / END",
        "Las tres fases del texto del asistente en flujo"
       ],
       [
        "REASONING_MESSAGE_*",
        "Las tres fases del contenido de razonamiento en flujo"
       ],
       [
        "TOOL_CALL_START / ARGS / END / RESULT",
        "El inicio, los argumentos, el fin y el resultado de una llamada a herramienta"
       ],
       [
        "STATE_SNAPSHOT / STATE_DELTA",
        "Instantánea completa del estado compartido y deltas (JSON Merge Patch)"
       ],
       [
        "MESSAGES_SNAPSHOT",
        "Una instantánea de la lista de mensajes"
       ],
       [
        "INTERRUPT_OPENED / INTERRUPT_RESOLVED",
        "Una interrupción (aprobación, …) se abre y se decide"
       ],
       [
        "ACTIVITY_SNAPSHOT / ACTIVITY_DELTA",
        "Instantánea y deltas de la tarjeta en vivo del navegador"
       ]
      ]
     }
    },
    {
     "h": "Interrupciones y aprobaciones",
     "body": [
      "Las aprobaciones, las solicitudes de inicio de sesión, las confirmaciones sensibles y las tomas de control del navegador comparten un mismo canal de interrupción/reanudación (tipos: approval / login / sensitive-confirm / takeover). Cuando se abre una interrupción, la ejecución se suspende en el proceso a la espera de una decisión. Las decisiones se envían mediante POST /api/interrupts/:id/resume con decision approve / reject / edit (editedArgs obligatorio) / confirm / cancel, opcionalmente con un userSummary de lo que hizo la persona; la reanudación vuelve a la misma ejecución. Si nadie decide antes del plazo, se resuelve como tiempo de espera agotado y falla de forma cerrada: nunca se aprueba nada por defecto."
     ]
    },
    {
     "h": "Desarrollar plugins",
     "list": [
      "Tres rutas de instalación: por enlace (url), por ruta local (path) o paquete en línea (bundle), todas mediante POST /api/plugins/install.",
      "La confianza de firma es una puerta estricta: la clave pública del firmante debe estar en AF_PLUGIN_TRUSTED_KEYS (JSON: firmante → clave pública Ed25519 en PEM). La lista vacía predeterminada rechaza toda instalación; no hay interruptor para desactivarla.",
      "Ciclo de vida: install → grant (elemento por elemento; una forma de grants mal formada devuelve 400) → enable / disable → deprecate; las actualizaciones pendientes pasan por revisión y luego se actualizan con {accept}; la configuración en tiempo de ejecución se escribe mediante PUT settings.",
      "Los plugins nunca ven los valores secretos del host: los secretos se inyectan en el host como AF_PLUGIN_SECRET_<NAME>; los plugins los referencian por nombre y el host llama en su nombre."
     ]
    },
    {
     "h": "Desarrollar skills",
     "body": [
      "Una skill es un activo de prompt de sistema versionado: un texto de procedimiento que, una vez habilitado para un bot, se une automáticamente al ensamblaje del prompt de sistema de cada turno. El orden de ensamblaje es fijo: línea base → memoria → skills → nota de intención: las skills son procedimiento permanente y van antes de las notas temporales del turno. Un proveedor de skills que falla nunca bloquea una ejecución (el turno continúa sin el texto de la skill)."
     ]
    },
    {
     "h": "Modelos locales",
     "list": [
      "El adaptador de Ollama se ejecuta en la pista local (AF_TRACK=local). Las capacidades del modelo (compatibilidad con herramientas, longitud de contexto, …) se leen desde el endpoint show de Ollama y se miden, no se adivinan: un modelo cuya plantilla es solo de completado se considera no apto para tareas con herramientas, indicando el motivo.",
      "Gestión de descargas: single-flight (una descarga a la vez), el progreso es consultable y la caché de capacidades se invalida en cuanto termina una descarga. Un modelo que no está instalado no puede seleccionarse.",
      "Embeddings vectoriales: habilitados solo cuando están establecidos tanto AF_EMBED_MODEL como AF_EMBED_DIM; con ellos se activa la recuperación semántica en memoria. Sin ellos, la memoria recorre solo la ruta literal: nunca finge hacer búsqueda semántica."
     ]
    },
    {
     "h": "Disciplina de escritura de estado",
     "body": [
      "Los clientes solo pueden escribir el estado de la sesión de forma predictiva: POST /api/sessions/:id/state con un array JSON Patch (opcionalmente baseSeq que marca la secuencia en la que se basa). El servidor aplica el parche a modo de prueba sobre una copia del estado autoritativo; una ruta ausente, un parche fuera de rango o una forma mal formada se rechazan con 409, el rechazo se escribe en el registro de auditoría y la instantánea autoritativa se difunde para que el cliente pueda revertir. Los clientes nunca necesitan —y no deben— mutar el estado del servidor directamente."
     ]
    }
   ]
  },
  "apiref": {
   "t": "Referencia de API · Documentación de Bot Work",
   "h": "Referencia de API",
   "sub": "El servidor de protocolo del entorno de ejecución de BotWork, verificado endpoint por endpoint frente a la implementación (src/protocol/server.ts en el framework).",
   "base": [
    "URL base: la dirección de tu propio entorno de ejecución, http://127.0.0.1:8787 de forma predeterminada (AF_HOST / AF_PORT la cambian). Las solicitudes y respuestas son JSON (excepto el flujo de eventos y las descargas de archivos); los errores usan la forma { error, message? } o { error, issues? }.",
    "Autenticación: la API de protocolo en la versión actual no tiene autenticación por token integrada; la identidad del llamante la fija el ensamblaje del host. Está diseñada para accederse solo desde loopback o una LAN de confianza. Las claves API de los proveedores existen únicamente en el entorno del proceso de ejecución y nunca viajan a través de esta API. Si necesitas acceso de red, coloca tu propio proxy inverso autenticado delante: no expongas el puerto directamente a internet."
   ],
   "groups": [
    {
     "h": "Salud y sesiones",
     "rows": [
      [
       "GET",
       "/api/health",
       "Sonda de actividad. Devuelve { status: \"ok\", protocol: 1, sessions: <current session count> }."
      ],
      [
       "GET",
       "/api/sessions",
       "Todos los resúmenes de sesiones: { sessions: [{ id, status, runStatus?, summary?, messageCount, toolCallCount, updatedAt }] }."
      ],
      [
       "POST",
       "/api/sessions",
       "Crea una sesión. El cuerpo puede incluir { id } para elegir el id (en caso contrario lo genera el servidor). Devuelve 201 { id }; un id mal formado devuelve 400 invalid-session-id."
      ]
     ]
    },
    {
     "h": "Ejecuciones y eventos",
     "rows": [
      [
       "POST",
       "/api/sessions/:id/runs",
       "Inicia una ejecución. Cuerpo { task (obligatorio), taskKind: \"general\" | \"coding\" (general por defecto), clientMsgId? }. Devuelve 202 { sessionId, accepted: true }. Una sesión con una ejecución en curso devuelve 409 run-active; sin motor de modelo configurado devuelve 503 engine-unavailable; una tarea vacía devuelve 400 task-required. Con clientMsgId (≤256 caracteres) el envío es idempotente por (sesión, clave): una repetición devuelve 202 { deduplicated: true, state } y nunca inicia una segunda ejecución: una clave significa un envío, no reutilices claves para tareas nuevas."
      ],
      [
       "GET",
       "/api/sessions/:id/events",
       "El flujo de eventos SSE. Formato en el cable: id: <seq> / event: <type> / data: <envelope JSON>. Envía Last-Event-ID (o ?fromSeq=) para reproducir el hueco; sin ello se envía primero una instantánea. Líneas de comentario de latido cada 15 s. Sobre y vocabulario de eventos: consulta «Eventos de protocolo» en la documentación para desarrolladores."
      ],
      [
       "GET",
       "/api/sessions/:id/state",
       "Lee el estado compartido completo de la sesión: { state }."
      ],
      [
       "POST",
       "/api/sessions/:id/state",
       "Escritura predictiva de estado. Cuerpo { patch: [operaciones JSON Patch], baseSeq? }. Éxito: 200 { accepted: true }. Rechazo: 409 { error: \"state-write-rejected\", reason, path } más una difusión de la instantánea autoritativa; cuerpo mal formado: 400 invalid-state-write."
      ]
     ]
    },
    {
     "h": "Interrupciones (aprobaciones)",
     "rows": [
      [
       "POST",
       "/api/interrupts/:id/resume",
       "Envía una decisión. Cuerpo { decision: \"approve\" | \"reject\" | \"edit\" | \"confirm\" | \"cancel\", reason?, editedArgs? (obligatorio cuando decision=edit), userSummary?, approver? }. Éxito: 200 { resolution }. Mal formado: 400 invalid-resume; conflicto de estado: 409. Las decisiones por tiempo de espera las resuelve el propio servidor: no se necesita ninguna llamada."
      ]
     ]
    },
    {
     "h": "Catálogo y plugins",
     "rows": [
      [
       "GET",
       "/api/catalog",
       "El catálogo de componentes de UI generativa: { components: [...] } (utilizado por la herramienta de renderizado y los clientes que dibujan tarjetas)."
      ],
      [
       "GET",
       "/api/plugins",
       "Plugins instalados: { plugins: [vista de plugin] }. Una vista de plugin incluye id, name, version, state, trustTier, signer, manifestHash, description, manifest, grants, settings, source y más."
      ],
      [
       "POST",
       "/api/plugins/install",
       "Instala un plugin. El cuerpo es uno de { url } (por enlace) / { path } (local) / { bundle } (en línea). Éxito: 200 { plugin }. Error de validación: 422 { error, message, issues? }. Si no se proporciona ninguno de los tres: 400 install-source-required. Un firmante fuera de la lista de confianza es rechazado (fail-closed)."
      ],
      [
       "GET",
       "/api/plugins/:id",
       "Una vista de plugin; plugin ausente: 404 plugin-not-found."
      ],
      [
       "DELETE",
       "/api/plugins/:id",
       "Desinstala; devuelve la vista del plugin tras la desinstalación."
      ],
      [
       "POST",
       "/api/plugins/:id/grant",
       "Concede permisos elemento por elemento. Cuerpo { grants } (ausente: 400 grants-required; forma mal formada: 400)."
      ],
      [
       "POST",
       "/api/plugins/:id/enable",
       "Habilita el plugin."
      ],
      [
       "POST",
       "/api/plugins/:id/disable",
       "Deshabilita el plugin."
      ],
      [
       "POST",
       "/api/plugins/:id/deprecate",
       "Marca como obsoleto."
      ],
      [
       "POST",
       "/api/plugins/:id/review",
       "Revisa una actualización pendiente."
      ],
      [
       "POST",
       "/api/plugins/:id/update",
       "Decide una actualización. Cuerpo { accept: true | false }."
      ],
      [
       "PUT",
       "/api/plugins/:id/settings",
       "Escribe la configuración del plugin. Cuerpo { values: {...} } (o el objeto de configuración directamente)."
      ]
     ]
    },
    {
     "h": "Memoria (interfaz de solo lectura)",
     "rows": [
      [
       "GET",
       "/api/memory/status?botId=",
       "Estado y recuentos de memoria: { botId, status, counts }. botId usa por defecto el bot predeterminado del ensamblaje."
      ],
      [
       "GET",
       "/api/memory/blocks?botId=",
       "Bloques de memoria residentes: { botId, blocks: [{ label, description, value, chars, limit, resident, updatedAt }] }."
      ],
      [
       "GET",
       "/api/memory/facts?botId=&at=",
       "El estado actual del almacén de hechos: { botId, facts: [{ id, subject, predicate, object, validFrom, validTo, supersededBy, invalidatedReason, mergedFrom }], historyCount }. Con at (marca de tiempo en milisegundos) devuelve los hechos en ese momento y refleja at en la respuesta."
      ]
     ]
    },
    {
     "h": "Subidas y navegador",
     "rows": [
      [
       "POST",
       "/api/uploads",
       "Prepara un archivo. El cuerpo son los bytes sin procesar del archivo (no un formulario); el nombre del archivo viaja en el encabezado x-file-name (codificado en URL) y Content-Type se convierte en el mime. El límite es de 10MB por archivo; por encima: 413 upload-too-large. Éxito: 201 { uploadId, name, size, mime, classification }."
      ],
      [
       "GET",
       "/api/uploads/:id",
       "Lee un archivo preparado bajo su vinculación de preparación. Las imágenes y el texto legible se sirven en línea; todo lo demás (formatos activos, ejecutables) se fuerza a descarga como adjunto con nosniff. Una vinculación que no coincide y un id ausente devuelven el mismo 404 upload-not-found."
      ],
      [
       "GET",
       "/api/viewer/ws",
       "Endpoint de actualización WebSocket para la tarjeta en vivo del navegador (flujo de fotogramas y negociación de control); disponible solo cuando la interfaz del navegador está ensamblada: las solicitudes HTTP simples reciben 501."
      ],
      [
       "GET",
       "/",
       "La página shell de la PWA (la propia interfaz web del entorno de ejecución)."
      ]
     ]
    }
   ],
   "note": "Esta página enumera solo los endpoints que existen en la versión actual del servidor de protocolo. Las interfaces que no están ensambladas (plugins / memoria / subidas / navegador) responden 404 not-found en sus rutas: ese es el comportamiento esperado.",
   "byok": {
    "h": "Usa tu propia API",
    "body": [
     "El chat usa tu API: guarda una configuración (proveedor, modelo, endpoint y clave) en “My API” del centro de cuenta y todos tus bots la usan, o pega una clave para una conversación.",
     "El orden de claves es fijo: primero la pegada en una conversación, luego tu “My API” guardada. Sin clave usable no puedes enviar, nunca hay cambio silencioso a un modelo de la plataforma; una clave rechazada detiene la ejecución con su error."
    ],
    "list": [
     "Al guardar, primero se verifica: la configuración se prueba contra el proveedor antes de almacenar nada. Si falla, no se guarda nada y el motivo se indica con claridad: la dirección no es válida o no es segura, la clave fue rechazada, el modelo no está en la lista del proveedor o no se puede contactar con el proveedor.",
     "Hay 12 opciones: los endpoints oficiales de 11 proveedores, más un endpoint personalizado (cualquier dirección de API compatible). Un Ollama que se ejecuta en tu propia máquina no está en la lista: vive en tu máquina, adonde este sitio no puede llegar.",
     "Tu clave solo se usa, nunca se muestra: tras guardar, las páginas muestran solo una máscara y los últimos 4 caracteres, y la clave completa no aparece en ninguna página ni en ningún registro.",
     "Para cambiar el modelo o el proveedor, puedes dejar vacío el campo de la clave: vacío significa «mantener la clave ya guardada», y se vuelve a verificar antes de almacenar el cambio.",
     "“Desactivar y eliminar clave” borra configuración y clave juntas; reconecta tu API para enviar de nuevo. No hay estado desactivado pero conservado."
    ]
   }
  }
 },
 "fr": {
  "metaT": "Documentation · Bot Work",
  "h": "Documentation Bot Work",
  "sub": "Guide d'utilisation, documentation développeur et référence de l'API. Commencez directement sur le web, ou installez l'environnement d'exécution sur votre propre machine avec le guide d'utilisation, puis allez plus loin selon vos besoins.",
  "cols": [
   [
    "Guide de l'utilisateur",
    "Installer, configurer un fournisseur, exécuter votre première tâche. Pour tous les utilisateurs.",
    "/guide"
   ],
   [
    "Documentation développeur",
    "Architecture, événements de protocole, développement de plugins et de compétences, modèles locaux. Pour les personnes qui étendent le framework.",
    "/dev"
   ],
   [
    "Référence API",
    "L'API HTTP + SSE de l'environnement d'exécution BotWork (serveur de protocole), point de terminaison par point de terminaison avec paramètres et formes.",
    "/api"
   ],
   [
    "Votre propre API et usage",
    "Comment connecter votre propre API, où voir l’usage, et comment fonctionnent boutique et portefeuille.",
    "/quota"
   ]
  ],
  "quickT": "Démarrage rapide (3 étapes)",
  "quick": [
   [
    "Télécharger et installer",
    "Sur la page de téléchargement, choisissez la ligne « Package framework » pour votre plateforme ; vérifiez le SHA-256 publié avant de décompresser."
   ],
   [
    "Configurer un modèle",
    "Définissez AF_VENDOR, AF_MODEL et la clé API du fournisseur pour le processus d'exécution (voir « Configurer un fournisseur » dans le guide). Ollama en local ne nécessite aucune clé."
   ],
   [
    "Ouvrir l'interface et envoyer une tâche",
    "L'environnement d'exécution sert son interface et son API sur 127.0.0.1:8787 par défaut ; ouvrez-la pour créer des sessions, envoyer des tâches et décider des cartes d'approbation."
   ]
  ],
  "navHere": "Cette page",
  "guide": {
   "t": "Guide de l'utilisateur · Documentation Bot Work",
   "h": "Guide de l'utilisateur",
   "sub": "De l'installation à votre première tâche accomplie.",
   "blocks": [
    {
     "h": "Installer en trois étapes",
     "steps": [
      [
       "Télécharger",
       "Sur la page de téléchargement, choisissez le package framework pour votre plateforme. Les bénévoles qui font tourner un nœud choisissent plutôt la ligne « Pack de nœud (bénévoles) » — les deux lignes sont listées et vérifiées séparément."
      ],
      [
       "Vérifier",
       "Comparez le SHA-256 du manifeste de la version avec votre fichier ; les contrôles de signature s'exécutent automatiquement dans le programme d'installation. N'installez pas en cas de non-correspondance."
      ],
      [
       "Installer et associer",
       "Lancez le programme d'installation et associez l'appareil à votre compte Bot Work. L'appareil est ensuite géré sous votre compte et peut être révoqué à tout moment dans Centre de compte → Appareils connectés."
      ]
     ]
    },
    {
     "h": "Démarrer l'environnement d'exécution",
     "body": [
      "Le client est livré avec l'environnement d'exécution intégré. Pour la forme manuelle (un serveur, ou un botwork.zip décompressé), lancez le serveur de protocole sous un gardien de processus :"
     ],
     "code": "pm2 start dist/src/server-main.js --name botwork\n# ou le CLI fourni en tant que service : node dist/src/runtime/entry.js install && node dist/src/runtime/entry.js start",
     "list": [
      "Il écoute sur 127.0.0.1:8787 par défaut (AF_HOST / AF_PORT permettent de le changer) ; ouvrir cette adresse dans un navigateur vous donne l'interface PWA.",
      "Sans modèle configuré, le service démarre quand même, mais les exécutions répondent 503 avec un engine-unavailable explicite — configurez d'abord un fournisseur (section suivante).",
      "Tout reste sur votre machine : AF_DATA_DIR (par défaut ./data) contient le journal d'événements et la mémoire ; AF_WORKSPACE (par défaut ./workspace) est l'espace de travail des tâches."
     ]
    },
    {
     "h": "Configurer un fournisseur",
     "body": [
      "L'environnement d'exécution choisit un fournisseur et un modèle via des variables d'environnement. Redémarrez le processus après les avoir modifiées. La clé API d'un fournisseur va uniquement dans l'environnement du processus d'exécution — elle ne transite jamais par une page web ou une API. Le répertoire des fournisseurs compte désormais 13 lignes : 12 fournisseurs et une ligne interne BotWork. L’endpoint et le protocole de chaque fournisseur cloud ont été vérifiés par sondes jusqu’à la frontière d’authentification — ajoutez une clé réelle pour l’utiliser (la vérification en conditions réelles suit, fournisseur par fournisseur, à mesure que les identifiants arrivent) ; la piste locale Ollama est déjà vérifiée par des appels réels :"
     ],
     "table": {
      "head": [
       "Fournisseur",
       "Variable d'environnement d'identifiant",
       "Notes"
      ],
      "rows": [
       [
        "OpenAI\nAF_VENDOR=openai",
        "OPENAI_API_KEY",
        "API officielle OpenAI; Accès vérifié jusqu’à la frontière d’authentification ; vérification avec clé réelle en attente d’identifiants"
       ],
       [
        "Anthropic · Claude\nAF_VENDOR=anthropic",
        "ANTHROPIC_API_KEY",
        "API officielle Anthropic; API Messages native (sans couche de compatibilité); Accès vérifié jusqu’à la frontière d’authentification ; vérification avec clé réelle en attente d’identifiants"
       ],
       [
        "Google · Gemini\nAF_VENDOR=google",
        "GEMINI_API_KEY",
        "API officielle Google; Utilise l’endpoint officiel de Google compatible OpenAI; Accès vérifié jusqu’à la frontière d’authentification ; vérification avec clé réelle en attente d’identifiants"
       ],
       [
        "xAI · Grok\nAF_VENDOR=xai",
        "XAI_API_KEY",
        "API officielle xAI; Accès vérifié jusqu’à la frontière d’authentification ; vérification avec clé réelle en attente d’identifiants"
       ],
       [
        "Mistral AI\nAF_VENDOR=mistral",
        "MISTRAL_API_KEY",
        "API officielle Mistral AI; Accès vérifié jusqu’à la frontière d’authentification ; vérification avec clé réelle en attente d’identifiants"
       ],
       [
        "Cohere · Command\nAF_VENDOR=cohere",
        "COHERE_API_KEY",
        "API officielle Cohere; Utilise l’API de compatibilité officielle de Cohere (pas le format natif /v2); Accès vérifié jusqu’à la frontière d’authentification ; vérification avec clé réelle en attente d’identifiants"
       ],
       [
        "DeepSeek\nAF_VENDOR=deepseek",
        "DEEPSEEK_API_KEY",
        "API officielle DeepSeek; Accès vérifié jusqu’à la frontière d’authentification ; vérification avec clé réelle en attente d’identifiants"
       ],
       [
        "Alibaba Cloud · Qwen\nAF_VENDOR=qwen",
        "DASHSCOPE_API_KEY",
        "Alibaba Cloud DashScope (Qwen); Accès vérifié jusqu’à la frontière d’authentification ; vérification avec clé réelle en attente d’identifiants"
       ],
       [
        "Moonshot AI · Kimi\nAF_VENDOR=kimi",
        "MOONSHOT_API_KEY",
        "Moonshot (Kimi); Accès vérifié jusqu’à la frontière d’authentification ; vérification avec clé réelle en attente d’identifiants"
       ],
       [
        "Zhipu AI · GLM\nAF_VENDOR=glm",
        "GLM_API_KEY",
        "Zhipu GLM; Accès vérifié jusqu’à la frontière d’authentification ; vérification avec clé réelle en attente d’identifiants"
       ],
       [
        "OpenRouter (aggregator)\nAF_VENDOR=openrouter",
        "OPENROUTER_API_KEY",
        "Agrégateur OpenRouter; Accès vérifié jusqu’à la frontière d’authentification ; vérification avec clé réelle en attente d’identifiants"
       ],
       [
        "Ollama (local)\nAF_VENDOR=ollama",
        "OLLAMA_API_KEY",
        "Ollama local / LAN ; AF_TRACK doit être local; Piste locale vérifiée par des appels réels ; aucune clé requise en local"
       ],
       [
        "BotWork (in-house)\nAF_VENDOR=ollama (modèle interne)",
        "—",
        "Modèle interne hébergé sur la piste locale Ollama (GGUF) ; pas d’endpoint ni d’identifiants propres. Préréglage — parcours d’enregistrement vérifié"
       ]
      ]
     },
     "code": "AF_VENDOR=deepseek\nAF_MODEL=deepseek-chat\nAF_TRACK=chat\nDEEPSEEK_API_KEY=<your key>",
     "list": [
      "AF_TRACK est la voie du canal : chat pour les fournisseurs cloud, local pour Ollama. Une mauvaise voie ne trouve aucun adaptateur et l'exécution échoue avec la raison écrite.",
      "Le fichier botwork.env.example fourni liste toutes les variables AF_* — remplissez-le tel quel."
     ]
    },
    {
     "h": "Utilisez-le sur le web (votre API)",
     "body": [
      "Si vous ne voulez pas installer l'environnement d'exécution, utilisez-le sur le web : ouvrez botswork.me et vous arrivez dans la fenêtre de conversation ; connectez-vous avec votre compte Bot Work et commencez. Les tâches sont exécutées par le Bot Work de la plateforme : il peut lire les fichiers que vous joignez et travailler avec des outils, et les actions à haut risque affichent toujours d'abord une carte d'approbation pour que vous décidiez.",
      "Le chat web utilise l’API que vous connectez : enregistrez une configuration fournisseur ou collez une clé pour une seule conversation. Sans votre API, pas d’envoi ; la page propose connexion et boutique."
     ],
     "list": [
      "Connexion requise : les visiteurs non connectés ne peuvent que consulter les pages publiques ; discuter, téléverser et créer des bots demandent un compte.",
      "Connectez votre API avant d’envoyer ; l’usage est dans la carte compte latérale et l’anneau près de la saisie.",
      "L’espace de travail contient les fichiers que vous téléversez et que l’assistant enregistre, limites par fichier selon la page ; plein, téléchargez l’utile puis supprimez pour faire de la place.",
      "Fichiers et données sont stockés sur la plateforme. Si cela compte pour vous, utilisez le runtime local : vos données ne quittent pas votre machine.",
      "Échecs de connexion, clés invalides ou espace plein sont indiqués clairement : rien n’est dégradé en silence, aucun fichier perdu."
     ]
    },
    {
     "h": "Visite de la fenêtre de conversation",
     "body": [
      "La page de conversation est la surface principale de Bot Work, avec la même disposition sur ordinateur et sur téléphone : sur téléphone, la barre latérale devient un tiroir qui s'ouvre depuis le bouton en haut à gauche."
     ],
     "steps": [
      [
       "Trois boutons dans la barre du haut",
       "À gauche, le bouton de la barre latérale. Au centre, l'avatar et le nom du bot actuel : touchez-le et les avatars ronds de vos autres bots glissent depuis la droite ; touchez-en un pour basculer. L'engrenage à droite ouvre les réglages."
      ],
      [
       "La barre latérale",
       "En haut se trouve la liste des sessions : les sessions de tous vos bots sont listées ensemble, chaque ligne étiquetée du bot auquel elle appartient ; touchez-en une pour y aller. Sous la liste, les lignes d'accès (Docs, Boutique, Réglages)."
      ],
      [
       "Compte et utilisation",
       "Tout en bas de la barre latérale : votre avatar et nom ; la carte dessous montre l’état de votre API et l’entrée usage."
      ],
      [
       "La barre de saisie",
       "Une barre de saisie en verre transparent : le trombone à gauche joint des fichiers, l'avion en papier à droite envoie. La progression s'affiche dans la conversation pendant que l'assistant travaille, et les étapes qui demandent votre décision se mettent en pause pour vous attendre."
      ]
     ]
    },
    {
     "h": "Flux de tâches courants",
     "steps": [
      [
       "Envoyer une tâche, décider des approbations",
       "Créez une session dans l'interface, décrivez la tâche, et elle s'exécute. La progression est diffusée en direct ; les actions à haut risque (supprimer des fichiers, exécuter des commandes, …) déclenchent d'abord une carte d'approbation (une interruption) — rien ne s'exécute sans votre autorisation, et un refus ou un délai expiré ne l'exécute jamais."
      ],
      [
       "Travailler avec des pièces jointes",
       "Utilisez le bouton de pièce jointe pour téléverser des fichiers (10MB par fichier). Les fichiers sont mis en attente dans l'environnement d'exécution et référencés par identifiant dans la tâche ; les formats scriptables sont en téléchargement uniquement et ne sont jamais ouverts en ligne dans une page."
      ],
      [
       "Le laisser mémoriser",
       "L'environnement d'exécution conserve deux couches de mémoire : des blocs résidents et un magasin de faits. Les faits dignes d'être conservés sont extraits automatiquement et peuvent être rappelés d'une session à l'autre ; vous pouvez inspecter ce qu'il mémorise dans la vue mémoire."
      ],
      [
       "L'étendre avec des plugins",
       "Les plugins s'installent à partir d'un lien ou d'un paquet local. L'installation vérifie d'abord la signature : un signataire hors de la liste de confiance est rejeté d'emblée. Après l'installation, vous accordez encore les autorisations élément par élément et activez le plugin avant que les sessions puissent l'appeler."
      ]
     ]
    },
    {
     "h": "Dépannage",
     "list": [
      "Les exécutions répondent 503 engine-unavailable : AF_VENDOR / AF_MODEL ne sont pas encore définis — définissez-les et redémarrez l'environnement d'exécution.",
      "Ollama inaccessible : assurez-vous qu'Ollama fonctionne localement (127.0.0.1:11434 par défaut) et que AF_TRACK=local ; utilisez AF_OLLAMA_BASE pour une autre adresse.",
      "Que se passe-t-il si personne ne répond à une carte d'approbation : après 120 secondes par défaut, elle se résout comme un délai expiré et échoue en mode fermé — la tâche ne reste jamais bloquée indéfiniment. Réglez-le avec AF_APPROVAL_TIMEOUT_MS."
     ]
    }
   ]
  },
  "quota": {
   "t": "Quota et utilisation · Bot Work",
   "h": "Quota et utilisation",
   "sub": "Bot Work ne propose plus de modèles hébergés ni d’abonnements : le chat utilise votre propre API et la boutique reste. Cette page explique qui facture quoi et où est l’usage.",
   "blocks": [
    {
     "h": "Qui facture quoi",
     "body": [
      "Le chat et les outils utilisent l’API que vous connectez (BYOK). Votre fournisseur vous facture selon ses règles ; Bot Work ne facture pas les modèles, sans crédits ni quota de formule.",
      "Sans votre API connectée, impossible d’envoyer : la page demande de la connecter et ne bascule jamais en silence vers un modèle de plateforme. Enregistrez votre API dans les réglages ou achetez-en une en boutique et connectez-la comme l’indique le produit."
     ]
    },
    {
     "h": "Modèles et limites",
     "list": [
      "Les modèles disponibles dépendent de votre fournisseur et du modèle choisi ; Bot Work ne les limite pas par niveau.",
      "Profondeur de réflexion, outils et connecteurs suivent les réglages de l’assistant actuel, sans rapport avec une formule.",
      "Limites du fournisseur, solde bas ou clé invalide arrêtent l’exécution en indiquant la raison, sans changement silencieux de modèle.",
      "L’usage s’affiche dans l’anneau près de la saisie et sur la page complète, en entrée/sortie de votre API.",
      "Produits boutique, plugins et recharges portefeuille sont des frais plateforme, séparés du coût du modèle."
     ]
    },
    {
     "h": "Où consulter l’utilisation",
     "body": [
      "Après connexion, la carte compte en bas de la barre latérale et l’entrée usage montrent l’état de votre API ; la page complète montre entrée/sortie par conversation et au total."
     ],
     "list": [
      "Fournisseur et modèle connectés",
      "Usage entrée / sortie de cette conversation",
      "Solde portefeuille et commandes boutique"
     ]
    },
    {
     "h": "Si ça ne connecte pas ou usage anormal",
     "list": [
      "Vérifiez clé, nom du modèle et endpoint, puis enregistrez à nouveau pour revérifier.",
      "Confirmez solde, limites et disponibilité du modèle chez votre fournisseur.",
      "Sur un réseau restreint, l’endpoint peut ne pas s’ouvrir ; réessayez sur un autre réseau, votre brouillon est conservé."
     ]
    }
   ]
  },
  "dev": {
   "t": "Documentation développeur · Documentation Bot Work",
   "h": "Documentation développeur",
   "sub": "La forme du framework et ses points d'extension. Des notes d'implémentation plus approfondies se trouvent dans le dossier docs/ du dépôt du framework.",
   "blocks": [
    {
     "h": "Architecture en un coup d'œil",
     "list": [
      "Noyau : assemblage Host + un EventLog. Chaque changement d'état atterrit dans le journal ; l'état de session peut en être reconstruit — la racine de la relecture après reconnexion et de la récupération après plantage.",
      "Passerelle : la sortie unique pour les appels au modèle — routage, attribution de facturation et chaîne de basculement (un fournisseur tombe, l'exécution bascule dans le tour, de façon visible).",
      "Accès : douze adaptateurs de fournisseurs derrière une seule forme ; les particularités de protocole de chaque fournisseur (formes de flux, codes d'erreur, déclarations de capacités) sont absorbées par son adaptateur. L'assemblage de flux indexe les appels par l'identifiant d'appel du fournisseur.",
      "Protocole : un serveur de protocole HTTP + SSE traduisant les événements du noyau en un vocabulaire d'événements aligné sur AG-UI, plus les points de terminaison session / run / interrupt / state (voir la référence API).",
      "Outils : classés par risque ; les actions à haut risque doivent passer une interruption d'approbation avant de s'exécuter.",
      "Mémoire : blocs résidents + un magasin de faits ; l'extraction et la consolidation appellent un petit modèle via la passerelle, les embeddings utilisent Ollama en local (facultatif).",
      "Plugins : confiance de signature + un cycle de vie d'autorisations ; les secrets des plugins sont détenus par l'hôte — les plugins voient des noms, jamais des valeurs.",
      "Sandbox et navigateur : un environnement d'exécution restreint et une face navigateur avec visionneuse ; les identifiants vivent dans un coffre et ne sont jamais écrits sur disque du côté du framework."
     ]
    },
    {
     "h": "Événements de protocole",
     "body": [
      "L'enveloppe d'événement est fixe : { v: 1, seq, sessionId, runId?, timestamp, type }. seq augmente de façon monotone au sein d'une session et ancre la relecture après reconnexion. Le transport est SSE : chaque événement est écrit sous la forme id: <seq>, event: <type>, data: <envelope JSON>. Reconnectez-vous avec un en-tête Last-Event-ID (ou ?fromSeq=) pour relire l'écart, puis passez en direct ; les connexions sans paramètre de relecture partent d'un instantané. Une ligne de commentaire de battement de cœur est écrite toutes les 15 secondes. Les types d'événements inconnus ou les versions de protocole non prises en charge sont rejetés bruyamment, jamais altérés silencieusement."
     ],
     "table": {
      "head": [
       "Événement",
       "Signification"
      ],
      "rows": [
       [
        "RUN_STARTED / RUN_FINISHED / RUN_ERROR",
        "Une exécution de tâche commence, se termine ou échoue"
       ],
       [
        "STEP_STARTED / STEP_FINISHED",
        "Limites d'une seule étape (outil ou raisonnement)"
       ],
       [
        "TEXT_MESSAGE_START / CONTENT / END",
        "Les trois phases du texte d'assistant diffusé"
       ],
       [
        "REASONING_MESSAGE_*",
        "Les trois phases du contenu de raisonnement diffusé"
       ],
       [
        "TOOL_CALL_START / ARGS / END / RESULT",
        "Le début, les arguments, la fin et le résultat d'un appel d'outil"
       ],
       [
        "STATE_SNAPSHOT / STATE_DELTA",
        "Instantané complet de l'état partagé et deltas (JSON Merge Patch)"
       ],
       [
        "MESSAGES_SNAPSHOT",
        "Un instantané de la liste des messages"
       ],
       [
        "INTERRUPT_OPENED / INTERRUPT_RESOLVED",
        "Une interruption (approbation, …) s'ouvre et est décidée"
       ],
       [
        "ACTIVITY_SNAPSHOT / ACTIVITY_DELTA",
        "Instantané de carte en direct du navigateur et deltas"
       ]
      ]
     }
    },
    {
     "h": "Interruptions et approbations",
     "body": [
      "Les approbations, les demandes de connexion, les confirmations sensibles et les prises de contrôle du navigateur partagent un seul canal interruption/reprise (types : approval / login / sensitive-confirm / takeover). Lorsqu'une interruption s'ouvre, l'exécution se suspend dans le processus en attendant une décision. Les décisions sont soumises via POST /api/interrupts/:id/resume avec une décision approve / reject / edit (editedArgs requis) / confirm / cancel, éventuellement accompagnée d'un userSummary de ce que l'humain a fait ; la reprise retourne à la même exécution. Si personne ne décide avant l'échéance, elle se résout comme un délai expiré et échoue en mode fermé — rien n'est jamais approuvé par défaut."
     ]
    },
    {
     "h": "Développer des plugins",
     "list": [
      "Trois voies d'installation : par lien (url), par chemin local (path), ou par paquet en ligne (bundle), toutes via POST /api/plugins/install.",
      "La confiance de signature est une porte stricte : la clé publique du signataire doit figurer dans AF_PLUGIN_TRUSTED_KEYS (JSON : signer → Ed25519 public key PEM). La liste vide par défaut rejette toute installation ; il n'y a pas d'interrupteur d'arrêt.",
      "Cycle de vie : install → grant (élément par élément ; une forme d'autorisations malformée renvoie 400) → enable / disable → deprecate ; les mises à jour en attente passent par review, puis update avec {accept} ; les paramètres d'exécution sont écrits via PUT settings.",
      "Les plugins ne voient jamais les valeurs des secrets de l'hôte : les secrets sont injectés dans l'hôte sous la forme AF_PLUGIN_SECRET_<NAME> ; les plugins les référencent par nom et l'hôte appelle en leur nom."
     ]
    },
    {
     "h": "Développer des compétences",
     "body": [
      "Une compétence est un actif de prompt système versionné : un texte de procédure qui, une fois activé pour un bot, rejoint automatiquement l'assemblage du prompt système de chaque tour. L'ordre d'assemblage est fixe : baseline → memory → skills → intent note — les compétences sont une procédure permanente et viennent avant les notes temporaires du tour. Un fournisseur de compétences défaillant ne bloque jamais une exécution (le tour se poursuit sans le texte de la compétence)."
     ]
    },
    {
     "h": "Modèles locaux",
     "list": [
      "L'adaptateur Ollama fonctionne sur la voie locale (AF_TRACK=local). Les capacités du modèle (prise en charge des outils, longueur de contexte, …) sont relues depuis le point de terminaison show d'Ollama et mesurées, non devinées — un modèle dont le gabarit est uniquement destiné à la complétion est jugé inapte aux tâches avec outils, avec la raison indiquée.",
      "Gestion des téléchargements : vol unique (un téléchargement à la fois), la progression est interrogeable, et le cache des capacités est invalidé dès qu'un téléchargement se termine. Un modèle qui n'est pas installé ne peut pas être sélectionné.",
      "Embeddings vectoriels : activés uniquement lorsque AF_EMBED_MODEL et AF_EMBED_DIM sont tous deux définis ; le rappel sémantique en mémoire s'active avec eux. Sans eux, la mémoire suit uniquement la voie littérale — elle ne prétend jamais faire de la recherche sémantique."
     ]
    },
    {
     "h": "Discipline d'écriture d'état",
     "body": [
      "Les clients ne peuvent écrire l'état de session que de façon prédictive : POST /api/sessions/:id/state avec un tableau JSON Patch (éventuellement baseSeq indiquant la séquence sur laquelle il se fonde). Le serveur applique le patch à titre d'essai sur une copie de l'état faisant autorité ; un chemin manquant, un patch hors limites ou une forme malformée est rejeté avec 409, le rejet est écrit dans le journal d'audit, et l'instantané faisant autorité est diffusé afin que le client puisse revenir en arrière. Les clients n'ont jamais besoin — et ne doivent pas — modifier directement l'état du serveur."
     ]
    }
   ]
  },
  "apiref": {
   "t": "Référence API · Documentation Bot Work",
   "h": "Référence API",
   "sub": "Le serveur de protocole de l'environnement d'exécution BotWork, vérifié point de terminaison par point de terminaison par rapport à l'implémentation (src/protocol/server.ts dans le framework).",
   "base": [
    "URL de base : l'adresse de votre propre environnement d'exécution, http://127.0.0.1:8787 par défaut (AF_HOST / AF_PORT permettent de la changer). Les requêtes et les réponses sont en JSON (sauf le flux d'événements et les téléchargements de fichiers) ; les erreurs utilisent la forme { error, message? } ou { error, issues? }.",
    "Authentification : l'API de protocole dans la version actuelle n'a pas d'authentification par jeton intégrée ; l'identité de l'appelant est fixée par l'assemblage de l'hôte. Elle est conçue pour être jointe uniquement en boucle locale ou sur un LAN de confiance. Les clés API des fournisseurs existent uniquement dans l'environnement du processus d'exécution et ne transitent jamais par cette API. Si vous avez besoin d'un accès réseau, placez votre propre proxy inverse authentifié devant — n'exposez pas le port directement à Internet."
   ],
   "groups": [
    {
     "h": "Santé et sessions",
     "rows": [
      [
       "GET",
       "/api/health",
       "Sonde de vivacité. Renvoie { status: \"ok\", protocol: 1, sessions: <current session count> }."
      ],
      [
       "GET",
       "/api/sessions",
       "Tous les résumés de sessions : { sessions: [{ id, status, runStatus?, summary?, messageCount, toolCallCount, updatedAt }] }."
      ],
      [
       "POST",
       "/api/sessions",
       "Créer une session. Le corps peut contenir { id } pour choisir l'identifiant (généré par le serveur sinon). Renvoie 201 { id } ; un identifiant malformé renvoie 400 invalid-session-id."
      ]
     ]
    },
    {
     "h": "Exécutions et événements",
     "rows": [
      [
       "POST",
       "/api/sessions/:id/runs",
       "Démarrer une exécution. Corps { task (required), taskKind: \"general\" | \"coding\" (default general), clientMsgId? }. Renvoie 202 { sessionId, accepted: true }. Une session avec une exécution en cours renvoie 409 run-active ; aucun moteur de modèle configuré renvoie 503 engine-unavailable ; une tâche vide renvoie 400 task-required. Avec clientMsgId (≤256 chars), la soumission est idempotente par (session, key) : une répétition renvoie 202 { deduplicated: true, state } et ne démarre jamais une seconde exécution — une clé signifie une soumission, ne réutilisez pas les clés pour de nouvelles tâches."
      ],
      [
       "GET",
       "/api/sessions/:id/events",
       "Le flux d'événements SSE. Format filaire : id: <seq> / event: <type> / data: <envelope JSON>. Envoyez Last-Event-ID (ou ?fromSeq=) pour relire l'écart ; sans lui, un instantané est envoyé en premier. Lignes de commentaire de battement de cœur toutes les 15s. Enveloppe et vocabulaire d'événements : voir « Événements de protocole » dans la documentation développeur."
      ],
      [
       "GET",
       "/api/sessions/:id/state",
       "Lire l'état de session partagé complet : { state }."
      ],
      [
       "POST",
       "/api/sessions/:id/state",
       "Écriture d'état prédictive. Corps { patch: [JSON Patch ops], baseSeq? }. Succès : 200 { accepted: true }. Rejet : 409 { error: \"state-write-rejected\", reason, path } plus une diffusion d'instantané faisant autorité ; corps malformé : 400 invalid-state-write."
      ]
     ]
    },
    {
     "h": "Interruptions (approbations)",
     "rows": [
      [
       "POST",
       "/api/interrupts/:id/resume",
       "Soumettre une décision. Corps { decision: \"approve\" | \"reject\" | \"edit\" | \"confirm\" | \"cancel\", reason?, editedArgs? (required when decision=edit), userSummary?, approver? }. Succès : 200 { resolution }. Malformé : 400 invalid-resume ; conflit d'état : 409. Les décisions de délai expiré sont résolues par le serveur lui-même — aucun appel nécessaire."
      ]
     ]
    },
    {
     "h": "Catalogue et plugins",
     "rows": [
      [
       "GET",
       "/api/catalog",
       "Le catalogue de composants d'interface générative : { components: [...] } (utilisé par l'outil de rendu et les clients qui dessinent des cartes)."
      ],
      [
       "GET",
       "/api/plugins",
       "Plugins installés : { plugins: [plugin view] }. Une vue de plugin contient id, name, version, state, trustTier, signer, manifestHash, description, manifest, grants, settings, source et plus."
      ],
      [
       "POST",
       "/api/plugins/install",
       "Installer un plugin. Le corps est l'un de { url } (par lien) / { path } (local) / { bundle } (en ligne). Succès : 200 { plugin }. Échec de validation : 422 { error, message, issues? }. Aucune des trois sources fournie : 400 install-source-required. Un signataire hors de la liste de confiance est rejeté (échec en mode fermé)."
      ],
      [
       "GET",
       "/api/plugins/:id",
       "Une vue de plugin ; plugin manquant : 404 plugin-not-found."
      ],
      [
       "DELETE",
       "/api/plugins/:id",
       "Désinstaller ; renvoie la vue du plugin après désinstallation."
      ],
      [
       "POST",
       "/api/plugins/:id/grant",
       "Accorder les autorisations élément par élément. Corps { grants } (manquant : 400 grants-required ; forme malformée : 400)."
      ],
      [
       "POST",
       "/api/plugins/:id/enable",
       "Activer le plugin."
      ],
      [
       "POST",
       "/api/plugins/:id/disable",
       "Désactiver le plugin."
      ],
      [
       "POST",
       "/api/plugins/:id/deprecate",
       "Marquer comme obsolète."
      ],
      [
       "POST",
       "/api/plugins/:id/review",
       "Examiner une mise à jour en attente."
      ],
      [
       "POST",
       "/api/plugins/:id/update",
       "Décider d'une mise à jour. Corps { accept: true | false }."
      ],
      [
       "PUT",
       "/api/plugins/:id/settings",
       "Écrire les paramètres du plugin. Corps { values: {...} } (ou l'objet de paramètres directement)."
      ]
     ]
    },
    {
     "h": "Mémoire (face en lecture seule)",
     "rows": [
      [
       "GET",
       "/api/memory/status?botId=",
       "Statut et compteurs de la mémoire : { botId, status, counts }. botId vaut par défaut le bot par défaut de l'assemblage."
      ],
      [
       "GET",
       "/api/memory/blocks?botId=",
       "Blocs de mémoire résidents : { botId, blocks: [{ label, description, value, chars, limit, resident, updatedAt }] }."
      ],
      [
       "GET",
       "/api/memory/facts?botId=&at=",
       "L'état actuel du magasin de faits : { botId, facts: [{ id, subject, predicate, object, validFrom, validTo, supersededBy, invalidatedReason, mergedFrom }], historyCount }. Avec at (horodatage en millisecondes), il renvoie les faits à ce moment-là et répercute at dans la réponse."
      ]
     ]
    },
    {
     "h": "Téléversements et navigateur",
     "rows": [
      [
       "POST",
       "/api/uploads",
       "Mettre un fichier en attente. Le corps est constitué des octets bruts du fichier (et non d'un formulaire) ; le nom du fichier voyage dans l'en-tête x-file-name (encodé en URL) et le Content-Type devient le type mime. Plafond de 10MB par fichier ; au-delà : 413 upload-too-large. Succès : 201 { uploadId, name, size, mime, classification }."
      ],
      [
       "GET",
       "/api/uploads/:id",
       "Relire un fichier mis en attente sous sa liaison de mise en attente. Les images et les textes lisibles sont servis en ligne ; tout le reste (formats actifs, exécutables) est forcé en téléchargement de pièce jointe avec nosniff. Une non-correspondance de liaison et un identifiant manquant renvoient le même 404 upload-not-found."
      ],
      [
       "GET",
       "/api/viewer/ws",
       "Point de terminaison de mise à niveau WebSocket pour la carte en direct du navigateur (flux d'images et négociation de prise de contrôle) ; disponible uniquement lorsque la face navigateur est assemblée — les requêtes HTTP simples reçoivent 501."
      ],
      [
       "GET",
       "/",
       "La page coquille PWA (l'interface web propre à l'environnement d'exécution)."
      ]
     ]
    }
   ],
   "note": "Cette page liste uniquement les points de terminaison qui existent dans la version actuelle du serveur de protocole. Les faces qui ne sont pas assemblées (plugins / memory / uploads / browser) répondent 404 not-found sur leurs chemins — c'est le comportement attendu.",
   "byok": {
    "h": "Utilisez votre propre API",
    "body": [
     "Le chat utilise votre API : enregistrez une configuration (fournisseur, modèle, endpoint et clé) dans « My API » du centre de compte, tous vos bots l’utilisent, ou collez une clé pour une conversation.",
     "L’ordre des clés est fixe : d’abord celle collée dans une conversation, puis votre « My API » enregistrée. Sans clé utilisable, pas d’envoi, jamais de bascule silencieuse vers un modèle plateforme ; une clé rejetée arrête l’exécution avec son erreur."
    ],
    "list": [
     "L'enregistrement vérifie d'abord : la configuration est essayée auprès du fournisseur avant que quoi que ce soit soit stocké. En cas d'échec, rien n'est enregistré et la raison est indiquée clairement — l'adresse est invalide ou dangereuse, la clé a été rejetée, le modèle n'est pas dans la liste du fournisseur, ou le fournisseur est injoignable.",
     "Il y a 12 choix : les endpoints officiels de 11 fournisseurs, plus un endpoint personnalisé (n'importe quelle adresse d'API compatible). Un Ollama qui tourne sur votre propre machine n'est pas dans la liste : il vit sur votre machine, là où ce site ne peut pas l'atteindre.",
     "Votre clé n'est jamais que utilisée, jamais affichée : après l'enregistrement, les pages n'affichent qu'un masque et les 4 derniers caractères, et la clé complète n'apparaît dans aucune page ni aucun journal.",
     "Pour changer de modèle ou de fournisseur, vous pouvez laisser le champ de la clé vide : vide signifie « garder la clé déjà enregistrée », et elle est vérifiée à nouveau avant que le changement soit stocké.",
     "« Désactiver et supprimer la clé » efface configuration et clé ensemble ; reconnectez votre API pour renvoyer. Pas d’état désactivé mais conservé."
    ]
   }
  }
 },
 "de": {
  "metaT": "Dokumentation · Bot Work",
  "h": "Bot Work-Dokumentation",
  "sub": "Benutzerhandbuch, Entwicklerdokumentation und API-Referenz. Starten Sie direkt im Web oder installieren Sie die Laufzeitumgebung mit dem Benutzerhandbuch auf Ihrem eigenen Rechner – und gehen Sie danach nach Bedarf tiefer.",
  "cols": [
   [
    "Benutzerhandbuch",
    "Installieren, einen Anbieter konfigurieren, Ihre erste Aufgabe ausführen. Für alle Benutzer.",
    "/guide"
   ],
   [
    "Entwicklerdokumentation",
    "Architektur, Protokollereignisse, Plugin- und Skill-Entwicklung, lokale Modelle. Für alle, die das Framework erweitern.",
    "/dev"
   ],
   [
    "API-Referenz",
    "Die HTTP- + SSE-API der BotWork-Laufzeitumgebung (Protokollserver), Endpunkt für Endpunkt mit Parametern und Formen.",
    "/api"
   ],
   [
    "Ihre eigene API & Nutzung",
    "Wie Sie Ihre eigene API verbinden, wo Nutzung steht und wie Shop und Wallet funktionieren.",
    "/quota"
   ]
  ],
  "quickT": "Schnellstart (3 Schritte)",
  "quick": [
   [
    "Herunterladen & installieren",
    "Wählen Sie auf der Download-Seite die Linie „Framework-Paket“ für Ihre Plattform; prüfen Sie die veröffentlichte SHA-256 vor dem Entpacken."
   ],
   [
    "Ein Modell konfigurieren",
    "Legen Sie AF_VENDOR, AF_MODEL und den API-Schlüssel des Anbieters für den Laufzeitprozess fest (siehe „Einen Anbieter konfigurieren“ im Handbuch). Lokales Ollama benötigt keinen Schlüssel."
   ],
   [
    "Die Oberfläche öffnen und eine Aufgabe senden",
    "Die Laufzeitumgebung stellt ihre Oberfläche und API standardmäßig auf 127.0.0.1:8787 bereit; öffnen Sie sie, um Sitzungen zu erstellen, Aufgaben zu senden und Genehmigungs-Karten zu entscheiden."
   ]
  ],
  "navHere": "Diese Seite",
  "guide": {
   "t": "Benutzerhandbuch · Bot Work-Dokumentation",
   "h": "Benutzerhandbuch",
   "sub": "Von der Installation bis zu Ihrer ersten abgeschlossenen Aufgabe.",
   "blocks": [
    {
     "h": "Installation in drei Schritten",
     "steps": [
      [
       "Herunterladen",
       "Wählen Sie auf der Download-Seite das Framework-Paket für Ihre Plattform. Freiwillige, die einen Node betreiben, wählen stattdessen die Linie „Node-Paket (Freiwillige)“ – die beiden Linien werden getrennt aufgeführt und geprüft."
      ],
      [
       "Prüfen",
       "Gleichen Sie die SHA-256 aus dem Release-Manifest mit Ihrer Datei ab; Signaturprüfungen laufen automatisch im Installer. Installieren Sie bei einer Abweichung nicht."
      ],
      [
       "Installieren & koppeln",
       "Führen Sie den Installer aus und koppeln Sie das Gerät mit Ihrem Bot Work-Konto. Das Gerät wird dann unter Ihrem Konto verwaltet und kann jederzeit im Kontocenter → Angemeldete Geräte widerrufen werden."
      ]
     ]
    },
    {
     "h": "Die Laufzeitumgebung starten",
     "body": [
      "Der Client wird mit integrierter Laufzeitumgebung ausgeliefert. Führen Sie für die manuelle Form (ein Server oder ein entpacktes botwork.zip) den Protokollserver unter einer Prozessüberwachung aus:"
     ],
     "code": "pm2 start dist/src/server-main.js --name botwork\n# oder die mitgelieferte CLI als Dienst: node dist/src/runtime/entry.js install && node dist/src/runtime/entry.js start",
     "list": [
      "Sie lauscht standardmäßig auf 127.0.0.1:8787 (AF_HOST / AF_PORT ändern dies); wenn Sie diese Adresse in einem Browser öffnen, erhalten Sie die PWA-Oberfläche.",
      "Ohne konfiguriertes Modell startet der Dienst trotzdem, aber Ausführungen antworten mit 503 und einem ausdrücklichen engine-unavailable – konfigurieren Sie zuerst einen Anbieter (nächster Abschnitt).",
      "Alles bleibt auf Ihrem Rechner: AF_DATA_DIR (Standard ./data) enthält das Ereignisprotokoll und den Speicher; AF_WORKSPACE (Standard ./workspace) ist der Aufgaben-Arbeitsbereich."
     ]
    },
    {
     "h": "Einen Anbieter konfigurieren",
     "body": [
      "Die Laufzeitumgebung wählt einen Anbieter und ein Modell über Umgebungsvariablen. Starten Sie den Prozess nach Änderungen neu. Der API-Schlüssel eines Anbieters gehört nur in die Umgebung des Laufzeitprozesses – er gelangt niemals über eine Webseite oder API. Das Anbieterverzeichnis umfasst jetzt 13 Zeilen: 12 Anbieter und eine BotWork-eigene Zeile. Endpunkt und Protokoll jedes Cloud-Anbieters sind per Probe bis zur Authentifizierungsgrenze verifiziert — mit einem echten Schlüssel sofort nutzbar (die Live-Prüfung mit echten Schlüsseln folgt anbieterweise, sobald Zugangsdaten vorliegen); die lokale Ollama-Spur ist bereits mit echten Aufrufen verifiziert:"
     ],
     "table": {
      "head": [
       "Anbieter",
       "Umgebungsvariable für Zugangsdaten",
       "Hinweise"
      ],
      "rows": [
       [
        "OpenAI\nAF_VENDOR=openai",
        "OPENAI_API_KEY",
        "Offizielle OpenAI-API; Zugang bis zur Authentifizierungsgrenze verifiziert; Live-Prüfung mit echtem Schlüssel wartet auf Zugangsdaten"
       ],
       [
        "Anthropic · Claude\nAF_VENDOR=anthropic",
        "ANTHROPIC_API_KEY",
        "Offizielle Anthropic-API; Native Messages API (keine Kompatibilitätsschicht); Zugang bis zur Authentifizierungsgrenze verifiziert; Live-Prüfung mit echtem Schlüssel wartet auf Zugangsdaten"
       ],
       [
        "Google · Gemini\nAF_VENDOR=google",
        "GEMINI_API_KEY",
        "Offizielle Google-API; Nutzt den offiziellen OpenAI-kompatiblen Endpunkt von Google; Zugang bis zur Authentifizierungsgrenze verifiziert; Live-Prüfung mit echtem Schlüssel wartet auf Zugangsdaten"
       ],
       [
        "xAI · Grok\nAF_VENDOR=xai",
        "XAI_API_KEY",
        "Offizielle xAI-API; Zugang bis zur Authentifizierungsgrenze verifiziert; Live-Prüfung mit echtem Schlüssel wartet auf Zugangsdaten"
       ],
       [
        "Mistral AI\nAF_VENDOR=mistral",
        "MISTRAL_API_KEY",
        "Offizielle Mistral AI-API; Zugang bis zur Authentifizierungsgrenze verifiziert; Live-Prüfung mit echtem Schlüssel wartet auf Zugangsdaten"
       ],
       [
        "Cohere · Command\nAF_VENDOR=cohere",
        "COHERE_API_KEY",
        "Offizielle Cohere-API; Nutzt die offizielle Kompatibilitäts-API von Cohere (nicht das native /v2-Format); Zugang bis zur Authentifizierungsgrenze verifiziert; Live-Prüfung mit echtem Schlüssel wartet auf Zugangsdaten"
       ],
       [
        "DeepSeek\nAF_VENDOR=deepseek",
        "DEEPSEEK_API_KEY",
        "Offizielle DeepSeek-API; Zugang bis zur Authentifizierungsgrenze verifiziert; Live-Prüfung mit echtem Schlüssel wartet auf Zugangsdaten"
       ],
       [
        "Alibaba Cloud · Qwen\nAF_VENDOR=qwen",
        "DASHSCOPE_API_KEY",
        "Alibaba Cloud DashScope (Qwen); Zugang bis zur Authentifizierungsgrenze verifiziert; Live-Prüfung mit echtem Schlüssel wartet auf Zugangsdaten"
       ],
       [
        "Moonshot AI · Kimi\nAF_VENDOR=kimi",
        "MOONSHOT_API_KEY",
        "Moonshot (Kimi); Zugang bis zur Authentifizierungsgrenze verifiziert; Live-Prüfung mit echtem Schlüssel wartet auf Zugangsdaten"
       ],
       [
        "Zhipu AI · GLM\nAF_VENDOR=glm",
        "GLM_API_KEY",
        "Zhipu GLM; Zugang bis zur Authentifizierungsgrenze verifiziert; Live-Prüfung mit echtem Schlüssel wartet auf Zugangsdaten"
       ],
       [
        "OpenRouter (aggregator)\nAF_VENDOR=openrouter",
        "OPENROUTER_API_KEY",
        "OpenRouter-Aggregator; Zugang bis zur Authentifizierungsgrenze verifiziert; Live-Prüfung mit echtem Schlüssel wartet auf Zugangsdaten"
       ],
       [
        "Ollama (local)\nAF_VENDOR=ollama",
        "OLLAMA_API_KEY",
        "Lokales / LAN-Ollama; AF_TRACK muss local sein; Lokale Spur mit echten Aufrufen verifiziert; für lokalen Betrieb kein Schlüssel nötig"
       ],
       [
        "BotWork (in-house)\nAF_VENDOR=ollama (eigenes Modell)",
        "—",
        "Eigenes Modell auf der lokalen Ollama-Spur gehostet (GGUF); kein eigener Endpunkt und keine Zugangsdaten. Voreinstellung — Registrierungspfad verifiziert"
       ]
      ]
     },
     "code": "AF_VENDOR=deepseek\nAF_MODEL=deepseek-chat\nAF_TRACK=chat\nDEEPSEEK_API_KEY=<your key>",
     "list": [
      "AF_TRACK ist die Kanalspur: chat für Cloud-Anbieter, local für Ollama. Bei einer falschen Spur wird kein Adapter gefunden und die Ausführung schlägt mit ausgeschriebener Begründung fehl.",
      "Die mitgelieferte botwork.env.example listet jede AF_*-Variable auf – füllen Sie sie unverändert aus."
     ]
    },
    {
     "h": "Direkt im Web nutzen (eigene API)",
     "body": [
      "Wenn Sie die Laufzeitumgebung nicht installieren möchten, nutzen Sie sie im Web: Öffnen Sie botswork.me, und Sie landen im Gesprächsfenster – melden Sie sich mit Ihrem Bot-Work-Konto an und legen Sie los. Die Aufgaben führt der Bot Work der Plattform aus: Er kann Ihre angehängten Dateien lesen und mit Werkzeugen arbeiten, und bei riskanten Aktionen erscheint weiterhin zuerst eine Genehmigungskarte, die Sie entscheiden.",
      "Web-Chat nutzt die API, die Sie verbinden: Anbieterkonfiguration speichern oder Schlüssel für ein Gespräch einfügen. Ohne eigene API kein Senden; die Seite bietet Verbindung und Shop."
     ],
     "list": [
      "Anmeldung erforderlich: Abgemeldete Besucher können nur öffentliche Seiten ansehen – für Gespräche, Uploads und das Erstellen von Bots ist ein Konto nötig.",
      "Verbinden Sie Ihre API vor dem Senden; Nutzung steht in der Kontokarte und im Ring neben der Eingabe.",
      "Der Arbeitsbereich enthält hochgeladene und vom Assistenten gespeicherte Dateien, Dateilimits laut Seite; voll: Nötiges herunterladen, dann löschen.",
      "Dateien und Daten liegen auf der Plattform. Wenn das zählt, nutzen Sie die lokale Runtime: Daten verlassen Ihre Maschine nicht.",
      "Verbindungsfehler, ungültige Schlüssel oder voller Arbeitsbereich werden klar genannt: nichts still verschlechtert, keine Datei verloren."
     ]
    },
    {
     "h": "Ein Rundgang durch das Gesprächsfenster",
     "body": [
      "Die Gesprächsseite ist die Hauptoberfläche von Bot Work, mit demselben Layout auf Desktop und Telefon: Auf dem Telefon wird die Seitenleiste zu einer Schublade, die sich über die Schaltfläche oben links öffnet."
     ],
     "steps": [
      [
       "Drei Schaltflächen in der oberen Leiste",
       "Links die Schaltfläche für die Seitenleiste. In der Mitte Avatar und Name des aktuellen Bots – tippen Sie darauf, und die runden Avatare Ihrer anderen Bots gleiten von rechts herein; tippen Sie einen an, um zu wechseln. Das Zahnrad rechts öffnet die Einstellungen."
      ],
      [
       "Die Seitenleiste",
       "Oben steht die Sitzungsliste: Die Sitzungen all Ihrer Bots sind gemeinsam aufgeführt, jede Zeile mit dem zugehörigen Bot beschriftet – tippen Sie eine an, um dorthin zu springen. Unter der Liste stehen die Sprungzeilen (Doku, Shop, Einstellungen)."
      ],
      [
       "Konto & Nutzung",
       "Ganz unten in der Seitenleiste sind Avatar und Name; die Karte darunter zeigt API-Status und Nutzungseintrag."
      ],
      [
       "Die Eingabeleiste",
       "Eine transparente Eingabeleiste aus Glas: Die Büroklammer links hängt Dateien an, der Papierflieger rechts sendet. Der Fortschritt strömt in das Gespräch, während der Assistent arbeitet, und Schritte, die Ihre Entscheidung brauchen, pausieren und warten auf Sie."
      ]
     ]
    },
    {
     "h": "Häufige Aufgabenabläufe",
     "steps": [
      [
       "Eine Aufgabe senden, Genehmigungen entscheiden",
       "Erstellen Sie eine Sitzung in der Oberfläche, beschreiben Sie die Aufgabe, und sie läuft. Der Fortschritt wird live gestreamt; risikoreiche Aktionen (Dateien löschen, Befehle ausführen, …) lösen zuerst eine Genehmigungs-Karte (einen Interrupt) aus – nichts wird ausgeführt, solange Sie es nicht erlauben, und eine Ablehnung oder ein Timeout führt sie niemals aus."
      ],
      [
       "Mit Anhängen arbeiten",
       "Verwenden Sie die Anhängen-Schaltfläche, um Dateien hochzuladen (10MB pro Datei). Dateien werden in der Laufzeitumgebung bereitgestellt und in der Aufgabe per ID referenziert; skriptfähige Formate sind nur zum Herunterladen bestimmt und werden niemals inline in einer Seite geöffnet."
      ],
      [
       "Sich erinnern lassen",
       "Die Laufzeitumgebung behält zwei Speicherebenen: residente Blöcke und einen Faktenspeicher. Behaltenswerte Fakten werden automatisch extrahiert und können sitzungsübergreifend abgerufen werden; in der Speicheransicht können Sie prüfen, woran sie sich erinnert."
      ],
      [
       "Mit Plugins erweitern",
       "Plugins werden über einen Link oder ein lokales Paket installiert. Die Installation prüft zuerst die Signatur: Ein Unterzeichner außerhalb der Vertrauensliste wird rundweg abgelehnt. Nach der Installation erteilen Sie weiterhin Berechtigungen einzeln und aktivieren das Plugin, bevor Sitzungen es aufrufen können."
      ]
     ]
    },
    {
     "h": "Fehlerbehebung",
     "list": [
      "Ausführungen antworten mit 503 engine-unavailable: AF_VENDOR / AF_MODEL sind noch nicht festgelegt – legen Sie sie fest und starten Sie die Laufzeitumgebung neu.",
      "Ollama nicht erreichbar: Stellen Sie sicher, dass Ollama lokal läuft (standardmäßig 127.0.0.1:11434) und AF_TRACK=local gilt; verwenden Sie AF_OLLAMA_BASE für eine andere Adresse.",
      "Was geschieht, wenn niemand eine Genehmigungs-Karte beantwortet: Nach standardmäßig 120 Sekunden wird sie als Timeout aufgelöst und schlägt geschlossen fehl – die Aufgabe hängt niemals für immer. Passen Sie dies mit AF_APPROVAL_TIMEOUT_MS an."
     ]
    }
   ]
  },
  "quota": {
   "t": "Kontingent & Nutzung · Bot Work",
   "h": "Kontingent & Nutzung",
   "sub": "Bot Work bietet keine gehosteten Modelle oder Abos mehr: Chat läuft über Ihre eigene API, der Shop bleibt. Diese Seite erklärt, wer was berechnet und wo Nutzung steht.",
   "blocks": [
    {
     "h": "Wer berechnet was",
     "body": [
      "Chat und Tools nutzen die API, die Sie verbinden (BYOK). Ihr Anbieter berechnet nach seinen Regeln; Bot Work berechnet keine Modellkosten, ohne Credits oder Tarifkontingent.",
      "Ohne verbundene eigene API können Sie nicht senden: Die Seite bittet um Verbindung und wechselt nie still zu einem Plattformmodell. Speichern Sie Ihre API in den Einstellungen oder kaufen Sie eine im Shop und verbinden Sie sie wie beschrieben."
     ]
    },
    {
     "h": "Modelle und Limits",
     "list": [
      "Verfügbare Modelle hängen von Anbieter und gewähltem Modell ab; Bot Work begrenzt Modelle nicht nach Stufe.",
      "Denktiefe, Tools und Verbinder folgen den Einstellungen des aktuellen Assistenten, unabhängig von Tarifen.",
      "Anbieterlimits, niedriges Guthaben oder ungültiger Schlüssel stoppen den Lauf mit Begründung, ohne stillen Modellwechsel.",
      "Nutzung steht im Ring neben der Eingabe und auf der Nutzungsseite, als Ein-/Ausgabe Ihrer API.",
      "Shopprodukte, Plugins und Wallet-Aufladungen sind Plattformkosten, getrennt von Modellkosten."
     ]
    },
    {
     "h": "Wo Sie die Nutzung einsehen",
     "body": [
      "Nach Anmeldung zeigen Kontokarte unten in der Seitenleiste und Nutzungseintrag den Status Ihrer API; die Nutzungsseite zeigt Ein-/Ausgabe je Gespräch und gesamt."
     ],
     "list": [
      "Verbundener Anbieter und Modell",
      "Ein-/Ausgabenutzung dieses Gesprächs",
      "Wallet-Guthaben und Shopbestellungen"
     ]
    },
    {
     "h": "Wenn Verbindung oder Nutzung nicht stimmt",
     "list": [
      "Prüfen Sie Schlüssel, Modellname und Endpunkt und speichern Sie erneut zur Prüfung.",
      "Bestätigen Sie Guthaben, Limits und Modellverfügbarkeit beim Anbieter.",
      "In eingeschränktem Netz öffnet der Endpunkt evtl. nicht; versuchen Sie ein anderes Netz, Ihr Entwurf bleibt."
     ]
    }
   ]
  },
  "dev": {
   "t": "Entwicklerdokumentation · Bot Work-Dokumentation",
   "h": "Entwicklerdokumentation",
   "sub": "Die Form des Frameworks und seine Erweiterungspunkte. Tiefere Implementierungshinweise finden sich in docs/ des Framework-Repos.",
   "blocks": [
    {
     "h": "Architektur im Überblick",
     "list": [
      "Kernel: Host-Zusammenstellung + ein EventLog. Jede Zustandsänderung landet im Protokoll; der Sitzungszustand kann daraus wiederaufgebaut werden – die Wurzel für Wiederverbindungswiedergabe und Absturzwiederherstellung.",
      "Gateway: der einzige Ausgang für Modellaufrufe – Routing, Abrechnungszuordnung und eine Failover-Kette (ein Anbieter fällt aus, die Ausführung wechselt innerhalb des Turns, sichtbar).",
      "Zugriff: zwölf Anbieteradapter hinter einer Form; die Protokolleigenheiten jedes Anbieters (Stream-Formen, Fehlercodes, Fähigkeitsangaben) werden von seinem Adapter abgefangen. Die Stream-Zusammenstellung ordnet Aufrufe über die Call-ID des Anbieters zu.",
      "Protokoll: ein HTTP- + SSE-Protokollserver, der Kernel-Ereignisse in ein an AG-UI ausgerichtetes Ereignisvokabular übersetzt, plus die Endpunkte für Sitzung / Ausführung / Interrupt / Zustand (siehe API-Referenz).",
      "Tools: nach Risiko gestuft; risikoreiche Aktionen müssen vor der Ausführung einen Genehmigungs-Interrupt durchlaufen.",
      "Speicher: residente Blöcke + ein Faktenspeicher; Extraktion und Konsolidierung rufen über das Gateway ein kleines Modell auf, Einbettungen verwenden lokales Ollama (optional).",
      "Plugins: Signaturvertrauen + ein Lebenszyklus für Berechtigungen; Plugin-Geheimnisse werden vom Host verwahrt – Plugins sehen Namen, niemals Werte.",
      "Sandbox & Browser: eine eingeschränkte Ausführungsumgebung und eine Browser-Fläche mit Viewer; Zugangsdaten liegen in einem Tresor und werden frameworkseitig niemals auf die Festplatte geschrieben."
     ]
    },
    {
     "h": "Protokollereignisse",
     "body": [
      "Der Ereignis-Umschlag ist fest: { v: 1, seq, sessionId, runId?, timestamp, type }. seq steigt innerhalb einer Sitzung monoton und verankert die Wiederverbindungswiedergabe. Der Transport ist SSE: Jedes Ereignis wird als id: <seq>, event: <type>, data: <envelope JSON> geschrieben. Verbinden Sie sich mit einem Last-Event-ID-Header (oder ?fromSeq=) erneut, um die Lücke wiederzugeben, und gehen Sie dann live; Verbindungen ohne Wiedergabeparameter starten mit einem Snapshot. Alle 15 Sekunden wird eine Heartbeat-Kommentarzeile geschrieben. Unbekannte Ereignistypen oder nicht unterstützte Protokollversionen werden lautstark abgelehnt, niemals still verstümmelt."
     ],
     "table": {
      "head": [
       "Ereignis",
       "Bedeutung"
      ],
      "rows": [
       [
        "RUN_STARTED / RUN_FINISHED / RUN_ERROR",
        "Eine Aufgabenausführung beginnt, endet oder schlägt fehl"
       ],
       [
        "STEP_STARTED / STEP_FINISHED",
        "Grenzen eines einzelnen Schritts (Tool oder Schlussfolgerung)"
       ],
       [
        "TEXT_MESSAGE_START / CONTENT / END",
        "Die drei Phasen gestreamten Assistententextes"
       ],
       [
        "REASONING_MESSAGE_*",
        "Die drei Phasen gestreamter Schlussfolgerungsinhalte"
       ],
       [
        "TOOL_CALL_START / ARGS / END / RESULT",
        "Start, Argumente, Ende und Ergebnis eines Tool-Aufrufs"
       ],
       [
        "STATE_SNAPSHOT / STATE_DELTA",
        "Vollständiger Snapshot des gemeinsamen Zustands und Deltas (JSON Merge Patch)"
       ],
       [
        "MESSAGES_SNAPSHOT",
        "Ein Snapshot der Nachrichtenliste"
       ],
       [
        "INTERRUPT_OPENED / INTERRUPT_RESOLVED",
        "Ein Interrupt (Genehmigung, …) öffnet sich und wird entschieden"
       ],
       [
        "ACTIVITY_SNAPSHOT / ACTIVITY_DELTA",
        "Snapshot und Deltas der Browser-Live-Karte"
       ]
      ]
     }
    },
    {
     "h": "Interrupts & Genehmigungen",
     "body": [
      "Genehmigungen, Anmeldeaufforderungen, sensible Bestätigungen und Browser-Übernahmen teilen sich einen Interrupt-/Fortsetzungskanal (Arten: approval / login / sensitive-confirm / takeover). Wenn sich ein Interrupt öffnet, pausiert die Ausführung im Prozess und wartet auf eine Entscheidung. Entscheidungen werden über POST /api/interrupts/:id/resume mit decision approve / reject / edit (editedArgs erforderlich) / confirm / cancel übermittelt, optional mit einer userSummary dessen, was der Mensch getan hat; die Fortsetzung kehrt zur selben Ausführung zurück. Wenn niemand vor Ablauf der Frist entscheidet, wird sie als Timeout aufgelöst und schlägt geschlossen fehl – nichts wird jemals standardmäßig genehmigt."
     ]
    },
    {
     "h": "Plugins entwickeln",
     "list": [
      "Drei Installationswege: per Link (url), per lokalem Pfad (path) oder als Inline-Bundle (bundle), alle über POST /api/plugins/install.",
      "Signaturvertrauen ist eine harte Schranke: Der öffentliche Schlüssel des Unterzeichners muss in AF_PLUGIN_TRUSTED_KEYS stehen (JSON: signer → Ed25519 public key PEM). Die standardmäßig leere Liste lehnt jede Installation ab; es gibt keinen Ausschalter.",
      "Lebenszyklus: install → grant (einzeln; eine fehlerhafte grants-Form gibt 400 zurück) → enable / disable → deprecate; ausstehende Updates durchlaufen review, dann update mit {accept}; Laufzeiteinstellungen werden per PUT settings geschrieben.",
      "Plugins sehen niemals Host-Geheimniswerte: Geheimnisse werden als AF_PLUGIN_SECRET_<NAME> in den Host eingespeist; Plugins referenzieren sie per Namen und der Host ruft in ihrem Auftrag auf."
     ]
    },
    {
     "h": "Skills entwickeln",
     "body": [
      "Ein Skill ist ein versioniertes System-Prompt-Asset: ein Verfahrenstext, der, sobald er für einen Bot aktiviert ist, automatisch an der System-Prompt-Zusammenstellung jedes Turns teilnimmt. Die Zusammenstellungsreihenfolge ist fest: baseline → memory → skills → intent note – Skills sind stehendes Verfahren und kommen vor den temporären Notizen des Turns. Ein ausfallender Skill-Anbieter blockiert eine Ausführung niemals (der Turn fährt ohne Skill-Text fort)."
     ]
    },
    {
     "h": "Lokale Modelle",
     "list": [
      "Der Ollama-Adapter läuft auf der lokalen Spur (AF_TRACK=local). Modellfähigkeiten (Tool-Unterstützung, Kontextlänge, …) werden vom show-Endpunkt von Ollama zurückgelesen und gemessen, nicht geraten – ein Modell, dessen Vorlage nur zur Vervollständigung dient, wird als ungeeignet für Tool-Aufgaben beurteilt, mit angegebener Begründung.",
      "Pull-Verwaltung: Single-Flight (ein Pull zur Zeit), der Fortschritt ist abfragbar, und der Fähigkeits-Cache wird ungültig, sobald ein Pull endet. Ein nicht installiertes Modell kann nicht ausgewählt werden.",
      "Vektor-Einbettungen: nur aktiviert, wenn sowohl AF_EMBED_MODEL als auch AF_EMBED_DIM festgelegt sind; semantischer Abruf im Speicher schaltet sich mit ihnen ein. Ohne sie geht der Speicher nur den wörtlichen Pfad – er gibt niemals vor, semantische Suche zu betreiben."
     ]
    },
    {
     "h": "Disziplin beim Schreiben von Zustand",
     "body": [
      "Clients dürfen Sitzungszustand nur prädiktiv schreiben: POST /api/sessions/:id/state mit einem JSON Patch-Array (optional baseSeq, das die Sequenz markiert, auf der es basiert). Der Server wendet den Patch probeweise auf einer Kopie des maßgeblichen Zustands an; ein fehlender Pfad, ein Patch außerhalb des Bereichs oder eine fehlerhafte Form wird mit 409 abgelehnt, die Ablehnung wird ins Audit-Protokoll geschrieben, und der maßgebliche Snapshot wird gesendet, damit der Client zurückrollen kann. Clients müssen Serverzustand niemals direkt verändern – und dürfen es auch nicht."
     ]
    }
   ]
  },
  "apiref": {
   "t": "API-Referenz · Bot Work-Dokumentation",
   "h": "API-Referenz",
   "sub": "Der Protokollserver der BotWork-Laufzeitumgebung, Endpunkt für Endpunkt gegen die Implementierung geprüft (src/protocol/server.ts im Framework).",
   "base": [
    "Basis-URL: die Adresse Ihrer eigenen Laufzeitumgebung, standardmäßig http://127.0.0.1:8787 (AF_HOST / AF_PORT ändern dies). Anfragen und Antworten sind JSON (außer dem Ereignisstrom und Dateidownloads); Fehler verwenden die Form { error, message? } oder { error, issues? }.",
    "Authentifizierung: Die Protokoll-API hat im aktuellen Build keine eingebaute Token-Authentifizierung; die Aufruferidentität wird durch die Host-Zusammenstellung festgelegt. Sie ist nur für den Zugriff über Loopback oder ein vertrauenswürdiges LAN konzipiert. API-Schlüssel von Anbietern existieren ausschließlich in der Umgebung des Laufzeitprozesses und gelangen niemals über diese API. Wenn Sie Netzwerkzugriff benötigen, stellen Sie Ihren eigenen authentifizierten Reverse-Proxy davor – setzen Sie den Port nicht direkt dem Internet aus."
   ],
   "groups": [
    {
     "h": "Betriebszustand & Sitzungen",
     "rows": [
      [
       "GET",
       "/api/health",
       "Prüfung der Betriebsbereitschaft. Gibt { status: \"ok\", protocol: 1, sessions: <current session count> } zurück."
      ],
      [
       "GET",
       "/api/sessions",
       "Alle Sitzungszusammenfassungen: { sessions: [{ id, status, runStatus?, summary?, messageCount, toolCallCount, updatedAt }] }."
      ],
      [
       "POST",
       "/api/sessions",
       "Eine Sitzung erstellen. Der Body darf { id } enthalten, um die ID zu wählen (andernfalls servergeneriert). Gibt 201 { id } zurück; eine fehlerhafte ID gibt 400 invalid-session-id zurück."
      ]
     ]
    },
    {
     "h": "Ausführungen & Ereignisse",
     "rows": [
      [
       "POST",
       "/api/sessions/:id/runs",
       "Eine Ausführung starten. Body { task (required), taskKind: \"general\" | \"coding\" (default general), clientMsgId? }. Gibt 202 { sessionId, accepted: true } zurück. Eine Sitzung mit laufender Ausführung gibt 409 run-active zurück; keine konfigurierte Modell-Engine gibt 503 engine-unavailable zurück; eine leere Aufgabe gibt 400 task-required zurück. Mit clientMsgId (≤256 Zeichen) ist die Übermittlung pro (session, key) idempotent: Eine Wiederholung gibt 202 { deduplicated: true, state } zurück und startet niemals eine zweite Ausführung – ein Schlüssel bedeutet eine Übermittlung, verwenden Sie Schlüssel nicht für neue Aufgaben wieder."
      ],
      [
       "GET",
       "/api/sessions/:id/events",
       "Der SSE-Ereignisstrom. Drahtformat: id: <seq> / event: <type> / data: <envelope JSON>. Senden Sie Last-Event-ID (oder ?fromSeq=), um die Lücke wiederzugeben; ohne sie wird zuerst ein Snapshot gesendet. Heartbeat-Kommentarzeilen alle 15s. Umschlag und Ereignisvokabular: siehe „Protokollereignisse“ in der Entwicklerdokumentation."
      ],
      [
       "GET",
       "/api/sessions/:id/state",
       "Den vollständigen gemeinsamen Sitzungszustand lesen: { state }."
      ],
      [
       "POST",
       "/api/sessions/:id/state",
       "Prädiktives Schreiben von Zustand. Body { patch: [JSON Patch ops], baseSeq? }. Erfolg: 200 { accepted: true }. Ablehnung: 409 { error: \"state-write-rejected\", reason, path } plus Sendung eines maßgeblichen Snapshots; fehlerhafter Body: 400 invalid-state-write."
      ]
     ]
    },
    {
     "h": "Interrupts (Genehmigungen)",
     "rows": [
      [
       "POST",
       "/api/interrupts/:id/resume",
       "Eine Entscheidung übermitteln. Body { decision: \"approve\" | \"reject\" | \"edit\" | \"confirm\" | \"cancel\", reason?, editedArgs? (required when decision=edit), userSummary?, approver? }. Erfolg: 200 { resolution }. Fehlerhaft: 400 invalid-resume; Zustandskonflikt: 409. Timeout-Entscheidungen werden vom Server selbst aufgelöst – kein Aufruf nötig."
      ]
     ]
    },
    {
     "h": "Katalog & Plugins",
     "rows": [
      [
       "GET",
       "/api/catalog",
       "Der Komponenten-Katalog der generativen UI: { components: [...] } (vom Render-Tool und von Clients, die Karten zeichnen, verwendet)."
      ],
      [
       "GET",
       "/api/plugins",
       "Installierte Plugins: { plugins: [plugin view] }. Eine Plugin-Ansicht enthält id, name, version, state, trustTier, signer, manifestHash, description, manifest, grants, settings, source und mehr."
      ],
      [
       "POST",
       "/api/plugins/install",
       "Ein Plugin installieren. Der Body ist eines von { url } (per Link) / { path } (lokal) / { bundle } (inline). Erfolg: 200 { plugin }. Validierungsfehler: 422 { error, message, issues? }. Keines der drei angegeben: 400 install-source-required. Ein Unterzeichner außerhalb der Vertrauensliste wird abgelehnt (fail-closed)."
      ],
      [
       "GET",
       "/api/plugins/:id",
       "Eine Plugin-Ansicht; fehlendes Plugin: 404 plugin-not-found."
      ],
      [
       "DELETE",
       "/api/plugins/:id",
       "Deinstallieren; gibt die Plugin-Ansicht nach der Deinstallation zurück."
      ],
      [
       "POST",
       "/api/plugins/:id/grant",
       "Berechtigungen einzeln erteilen. Body { grants } (fehlend: 400 grants-required; fehlerhafte Form: 400)."
      ],
      [
       "POST",
       "/api/plugins/:id/enable",
       "Das Plugin aktivieren."
      ],
      [
       "POST",
       "/api/plugins/:id/disable",
       "Das Plugin deaktivieren."
      ],
      [
       "POST",
       "/api/plugins/:id/deprecate",
       "Als veraltet markieren."
      ],
      [
       "POST",
       "/api/plugins/:id/review",
       "Ein ausstehendes Update prüfen."
      ],
      [
       "POST",
       "/api/plugins/:id/update",
       "Über ein Update entscheiden. Body { accept: true | false }."
      ],
      [
       "PUT",
       "/api/plugins/:id/settings",
       "Plugin-Einstellungen schreiben. Body { values: {...} } (oder das Einstellungsobjekt direkt)."
      ]
     ]
    },
    {
     "h": "Speicher (nur lesende Fläche)",
     "rows": [
      [
       "GET",
       "/api/memory/status?botId=",
       "Speicherstatus und Zähler: { botId, status, counts }. botId ist standardmäßig der Standard-Bot der Zusammenstellung."
      ],
      [
       "GET",
       "/api/memory/blocks?botId=",
       "Residente Speicherblöcke: { botId, blocks: [{ label, description, value, chars, limit, resident, updatedAt }] }."
      ],
      [
       "GET",
       "/api/memory/facts?botId=&at=",
       "Der aktuelle Zustand des Faktenspeichers: { botId, facts: [{ id, subject, predicate, object, validFrom, validTo, supersededBy, invalidatedReason, mergedFrom }], historyCount }. Mit at (Millisekunden-Zeitstempel) gibt er die Fakten zu diesem Zeitpunkt zurück und gibt at in der Antwort wieder."
      ]
     ]
    },
    {
     "h": "Uploads & Browser",
     "rows": [
      [
       "POST",
       "/api/uploads",
       "Eine Datei bereitstellen. Der Body ist der rohe Dateiinhalt (kein Formular); der Dateiname reist im x-file-name-Header (URL-kodiert) und Content-Type wird zum Mime-Typ. Obergrenze ist 10MB pro Datei; darüber: 413 upload-too-large. Erfolg: 201 { uploadId, name, size, mime, classification }."
      ],
      [
       "GET",
       "/api/uploads/:id",
       "Eine bereitgestellte Datei unter ihrer Bereitstellungsbindung zurücklesen. Bilder und lesbarer Text werden inline bereitgestellt; alles andere (aktive Formate, ausführbare Dateien) wird mit nosniff zu einem Anhangs-Download gezwungen. Eine Bindungsabweichung und eine fehlende ID geben dasselbe 404 upload-not-found zurück."
      ],
      [
       "GET",
       "/api/viewer/ws",
       "WebSocket-Upgrade-Endpunkt für die Browser-Live-Karte (Frame-Strom und Übernahmeverhandlung); nur verfügbar, wenn die Browser-Fläche zusammengestellt ist – reine HTTP-Anfragen erhalten 501."
      ],
      [
       "GET",
       "/",
       "Die PWA-Shell-Seite (die eigene Web-Oberfläche der Laufzeitumgebung)."
      ]
     ]
    }
   ],
   "note": "Diese Seite listet nur Endpunkte auf, die im aktuellen Build des Protokollservers existieren. Nicht zusammengestellte Flächen (Plugins / Speicher / Uploads / Browser) antworten auf ihren Pfaden mit 404 not-found – das ist erwartetes Verhalten.",
   "byok": {
    "h": "Eigene API nutzen",
    "body": [
     "Chat nutzt Ihre API: Speichern Sie eine Konfiguration (Anbieter, Modell, Endpunkt, Schlüssel) unter „My API“ im Kontocenter, alle Bots nutzen sie, oder fügen Sie einen Schlüssel für ein Gespräch ein.",
     "Schlüsselreihenfolge ist fest: zuerst eingefügter Gesprächsschlüssel, dann gespeicherte „My API“. Ohne nutzbaren Schlüssel kein Senden, nie stiller Wechsel zum Plattformmodell; abgelehnter Schlüssel stoppt mit Fehler."
    ],
    "list": [
     "Beim Speichern wird zuerst geprüft: Die Konfiguration wird beim Anbieter ausprobiert, bevor irgendetwas gespeichert wird. Schlägt das fehl, wird nichts gespeichert, und der Grund wird klar benannt – die Adresse ist ungültig oder unsicher, der Schlüssel wurde abgelehnt, das Modell steht nicht auf der Liste des Anbieters, oder der Anbieter ist nicht erreichbar.",
     "Es gibt 12 Auswahlmöglichkeiten: die offiziellen Endpunkte von 11 Anbietern plus ein benutzerdefinierter Endpunkt (jede kompatible API-Adresse). Ein Ollama, der auf Ihrem eigenen Rechner läuft, steht nicht auf der Liste – er lebt auf Ihrem Rechner, den diese Seite nicht erreichen kann.",
     "Ihr Schlüssel wird nur verwendet, niemals angezeigt: Nach dem Speichern zeigen Seiten nur eine Maske und die letzten 4 Zeichen, und der vollständige Schlüssel erscheint auf keiner Seite und in keinem Protokoll.",
     "Um Modell oder Anbieter zu wechseln, können Sie das Schlüsselfeld leer lassen: Leer bedeutet „den bereits gespeicherten Schlüssel behalten“, und er wird erneut geprüft, bevor die Änderung gespeichert wird.",
     "„Deaktivieren und Schlüssel löschen“ entfernt Konfiguration und Schlüssel zusammen; zum Senden erneut verbinden. Kein deaktiviert-aber-behalten."
    ]
   }
  }
 },
 "ru": {
  "metaT": "Документация · Bot Work",
  "h": "Документация Bot Work",
  "sub": "Руководство пользователя, документация разработчика и справочник API. Начните прямо в вебе или установите среду выполнения на свой компьютер по руководству пользователя — а дальше углубляйтесь по мере надобности.",
  "cols": [
   [
    "Руководство пользователя",
    "Установка, настройка поставщика, выполнение первой задачи. Для каждого пользователя.",
    "/guide"
   ],
   [
    "Документация для разработчиков",
    "Архитектура, события протокола, разработка плагинов и навыков, локальные модели. Для тех, кто расширяет фреймворк.",
    "/dev"
   ],
   [
    "Справочник API",
    "HTTP + SSE API среды выполнения BotWork (сервера протокола), по каждому эндпоинту с параметрами и формами.",
    "/api"
   ],
   [
    "Ваш API и использование",
    "Как подключить свой API, где смотреть использование и как работают магазин и кошелёк.",
    "/quota"
   ]
  ],
  "quickT": "Быстрый старт (3 шага)",
  "quick": [
   [
    "Скачать и установить",
    "На странице загрузки выберите линию «Фреймворк-пакет» для вашей платформы; перед распаковкой проверьте опубликованный SHA-256."
   ],
   [
    "Настроить модель",
    "Задайте AF_VENDOR, AF_MODEL и ключ API поставщика для процесса среды выполнения (см. «Настройка поставщика» в руководстве). Для локального Ollama ключ не нужен."
   ],
   [
    "Открыть интерфейс и отправить задачу",
    "Среда выполнения по умолчанию обслуживает свой интерфейс и API на 127.0.0.1:8787; откройте его, чтобы создавать сессии, отправлять задачи и принимать решения по карточкам одобрения."
   ]
  ],
  "navHere": "Эта страница",
  "guide": {
   "t": "Руководство пользователя · Документация Bot Work",
   "h": "Руководство пользователя",
   "sub": "От установки до первой завершённой задачи.",
   "blocks": [
    {
     "h": "Установка в три шага",
     "steps": [
      [
       "Скачать",
       "На странице загрузки выберите фреймворк-пакет для вашей платформы. Добровольцы, запускающие узел, вместо этого выбирают линию «Пакет узла (добровольцы)» — две линии перечислены и проверяются отдельно."
      ],
      [
       "Проверить",
       "Сопоставьте SHA-256 из манифеста релиза с вашим файлом; проверки подписи выполняются автоматически в установщике. Не устанавливайте при несоответствии."
      ],
      [
       "Установить и выполнить сопряжение",
       "Запустите установщик и выполните сопряжение устройства с вашим аккаунтом Bot Work. После этого устройство управляется под вашим аккаунтом и может быть отозвано в любой момент в Центре аккаунта → Устройства с выполненным входом."
      ]
     ]
    },
    {
     "h": "Запуск среды выполнения",
     "body": [
      "Клиент поставляется со встроенной средой выполнения. Для ручной формы (сервер или распакованный botwork.zip) запустите сервер протокола под надзором процесса:"
     ],
     "code": "pm2 start dist/src/server-main.js --name botwork\n# или CLI из комплекта в качестве сервиса: node dist/src/runtime/entry.js install && node dist/src/runtime/entry.js start",
     "list": [
      "По умолчанию он слушает 127.0.0.1:8787 (AF_HOST / AF_PORT меняют это); открытие этого адреса в браузере даёт вам интерфейс PWA.",
      "Без настроенной модели служба всё равно запускается, но запуски отвечают 503 с явным engine-unavailable — сначала настройте поставщика (следующий раздел).",
      "Всё остаётся на вашей машине: AF_DATA_DIR (по умолчанию ./data) хранит журнал событий и память; AF_WORKSPACE (по умолчанию ./workspace) — рабочее пространство задач."
     ]
    },
    {
     "h": "Настройка поставщика",
     "body": [
      "Среда выполнения выбирает одного поставщика и одну модель через переменные окружения. Перезапустите процесс после их изменения. Ключ API поставщика попадает только в окружение процесса среды выполнения — он никогда не проходит через какую-либо веб-страницу или API. В каталоге поставщиков теперь 13 строк: 12 поставщиков и одна строка собственного BotWork. Конечная точка и протокол каждого облачного поставщика проверены зондированием до границы аутентификации — добавьте реальный ключ, чтобы пользоваться (живая проверка с реальными ключами идёт по поставщикам по мере поступления учётных данных); локальный трек Ollama уже проверен реальными вызовами:"
     ],
     "table": {
      "head": [
       "Поставщик",
       "Переменная окружения с учётными данными",
       "Примечания"
      ],
      "rows": [
       [
        "OpenAI\nAF_VENDOR=openai",
        "OPENAI_API_KEY",
        "Официальный API OpenAI; Доступ проверен до границы аутентификации; живая проверка с реальным ключом — по мере поступления учётных данных"
       ],
       [
        "Anthropic · Claude\nAF_VENDOR=anthropic",
        "ANTHROPIC_API_KEY",
        "Официальный API Anthropic; Нативный Messages API (без слоя совместимости); Доступ проверен до границы аутентификации; живая проверка с реальным ключом — по мере поступления учётных данных"
       ],
       [
        "Google · Gemini\nAF_VENDOR=google",
        "GEMINI_API_KEY",
        "Официальный API Google; Используется официальный OpenAI-совместимый эндпоинт Google; Доступ проверен до границы аутентификации; живая проверка с реальным ключом — по мере поступления учётных данных"
       ],
       [
        "xAI · Grok\nAF_VENDOR=xai",
        "XAI_API_KEY",
        "Официальный API xAI; Доступ проверен до границы аутентификации; живая проверка с реальным ключом — по мере поступления учётных данных"
       ],
       [
        "Mistral AI\nAF_VENDOR=mistral",
        "MISTRAL_API_KEY",
        "Официальный API Mistral AI; Доступ проверен до границы аутентификации; живая проверка с реальным ключом — по мере поступления учётных данных"
       ],
       [
        "Cohere · Command\nAF_VENDOR=cohere",
        "COHERE_API_KEY",
        "Официальный API Cohere; Используется официальный совместимый API Cohere (не нативный формат /v2); Доступ проверен до границы аутентификации; живая проверка с реальным ключом — по мере поступления учётных данных"
       ],
       [
        "DeepSeek\nAF_VENDOR=deepseek",
        "DEEPSEEK_API_KEY",
        "Официальный API DeepSeek; Доступ проверен до границы аутентификации; живая проверка с реальным ключом — по мере поступления учётных данных"
       ],
       [
        "Alibaba Cloud · Qwen\nAF_VENDOR=qwen",
        "DASHSCOPE_API_KEY",
        "Alibaba Cloud DashScope (Qwen); Доступ проверен до границы аутентификации; живая проверка с реальным ключом — по мере поступления учётных данных"
       ],
       [
        "Moonshot AI · Kimi\nAF_VENDOR=kimi",
        "MOONSHOT_API_KEY",
        "Moonshot (Kimi); Доступ проверен до границы аутентификации; живая проверка с реальным ключом — по мере поступления учётных данных"
       ],
       [
        "Zhipu AI · GLM\nAF_VENDOR=glm",
        "GLM_API_KEY",
        "Zhipu GLM; Доступ проверен до границы аутентификации; живая проверка с реальным ключом — по мере поступления учётных данных"
       ],
       [
        "OpenRouter (aggregator)\nAF_VENDOR=openrouter",
        "OPENROUTER_API_KEY",
        "Агрегатор OpenRouter; Доступ проверен до границы аутентификации; живая проверка с реальным ключом — по мере поступления учётных данных"
       ],
       [
        "Ollama (local)\nAF_VENDOR=ollama",
        "OLLAMA_API_KEY",
        "Локальный / LAN Ollama; AF_TRACK должен быть local; Локальный трек проверен реальными вызовами; для локальной работы ключ не нужен"
       ],
       [
        "BotWork (in-house)\nAF_VENDOR=ollama (собственная модель)",
        "—",
        "Собственная модель размещена на локальном треке Ollama (GGUF); отдельного эндпоинта и учётных данных нет. Пресет — путь регистрации проверен"
       ]
      ]
     },
     "code": "AF_VENDOR=deepseek\nAF_MODEL=deepseek-chat\nAF_TRACK=chat\nDEEPSEEK_API_KEY=<your key>",
     "list": [
      "AF_TRACK — это трек канала: chat для облачных поставщиков, local для Ollama. При неверном треке адаптер не находится, и запуск завершается неудачей с изложенной причиной.",
      "Входящий в комплект botwork.env.example перечисляет каждую переменную AF_* — заполните его как есть."
     ]
    },
    {
     "h": "Используйте в вебе (свой API)",
     "body": [
      "Если вы не хотите устанавливать среду выполнения, пользуйтесь прямо в вебе: откройте botswork.me — и вы попадёте в окно разговора; войдите в свой аккаунт Bot Work и начинайте. Задачи выполняет Bot Work на стороне платформы: он может читать прикреплённые вами файлы и работать с инструментами, а для рискованных действий по-прежнему сначала показывает карточку одобрения и ждёт вашего решения.",
      "Веб-чат работает на API, который вы подключаете: сохраните конфигурацию провайдера или вставьте ключ на один разговор. Без своего API отправить нельзя; страница предлагает подключение и магазин."
     ],
     "list": [
      "Нужен вход: посетители без входа могут только просматривать публичные страницы — для разговоров, загрузок и создания ботов нужен аккаунт.",
      "Подключите API перед отправкой; использование — в карточке аккаунта и кольце у поля ввода.",
      "Рабочая область хранит загруженные вами и сохранённые помощником файлы, лимиты на файл — по странице; заполнилась: скачайте нужное и удалите.",
      "Файлы и данные хранятся на платформе. Если важно, используйте локальную среду: данные не покидают вашу машину.",
      "Ошибки подключения, неверные ключи или полная область называются прямо: ничего молча не ухудшается, файлы не теряются."
     ]
    },
    {
     "h": "Обзор окна разговора",
     "body": [
      "Страница разговора — главная поверхность Bot Work, с одинаковой компоновкой на компьютере и телефоне: на телефоне боковая панель превращается в выдвижную шторку, которая открывается кнопкой в левом верхнем углу."
     ],
     "steps": [
      [
       "Три кнопки в верхней панели",
       "Слева — кнопка боковой панели. В центре — аватар и имя текущего бота: нажмите на него, и круглые аватары ваших остальных ботов выедут справа; нажмите на любой, чтобы переключиться. Шестерёнка справа открывает настройки."
      ],
      [
       "Боковая панель",
       "Наверху — список сессий: сессии всех ваших ботов перечислены вместе, каждая строка помечена ботом, которому она принадлежит; нажмите на строку, чтобы перейти к ней. Под списком — строки перехода (Документация, Магазин, Настройки)."
      ],
      [
       "Аккаунт и использование",
       "В самом низу боковой панели аватар и имя; карточка под ними показывает статус API и вход использования."
      ],
      [
       "Панель ввода",
       "Прозрачная стеклянная панель ввода: скрепка слева прикрепляет файлы, бумажный самолётик справа отправляет. Ход работы появляется в разговоре в реальном времени, пока ассистент работает, а шаги, где нужно ваше решение, останавливаются и ждут вас."
      ]
     ]
    },
    {
     "h": "Обычные потоки задач",
     "steps": [
      [
       "Отправить задачу, принимать решения по одобрениям",
       "Создайте сессию в интерфейсе, опишите задачу, и она выполнится. Прогресс транслируется в реальном времени; высокорисковые действия (удаление файлов, выполнение команд, …) сначала выводят карточку одобрения (прерывание) — ничего не исполняется, пока вы не разрешите, а отказ или тайм-аут никогда не исполняет их."
      ],
      [
       "Работа с вложениями",
       "Используйте кнопку прикрепления для загрузки файлов (10MB на файл). Файлы размещаются в среде выполнения и ссылаются по id в задаче; форматы со скриптами доступны только для скачивания и никогда не открываются встроенно на странице."
      ],
      [
       "Позволить запоминать",
       "Среда выполнения хранит два слоя памяти: резидентные блоки и хранилище фактов. Факты, достойные сохранения, извлекаются автоматически и могут вызываться между сессиями; вы можете проверить, что она помнит, в представлении памяти."
      ],
      [
       "Расширять с помощью плагинов",
       "Плагины устанавливаются по ссылке или из локального пакета. Установка сначала проверяет подпись: подписант вне списка доверия отклоняется сразу. После установки вы всё равно предоставляете разрешения по пунктам и включаете плагин, прежде чем сессии смогут его вызывать."
      ]
     ]
    },
    {
     "h": "Устранение неполадок",
     "list": [
      "Запуски отвечают 503 engine-unavailable: AF_VENDOR / AF_MODEL ещё не заданы — задайте их и перезапустите среду выполнения.",
      "Ollama недостижим: убедитесь, что Ollama запущен локально (по умолчанию 127.0.0.1:11434) и AF_TRACK=local; используйте AF_OLLAMA_BASE для другого адреса.",
      "Что если никто не отвечает на карточку одобрения: по умолчанию через 120 секунд это разрешается как тайм-аут и закрывается с отказом — задача никогда не зависает навсегда. Настраивайте это с помощью AF_APPROVAL_TIMEOUT_MS."
     ]
    }
   ]
  },
  "quota": {
   "t": "Квота и использование · Bot Work",
   "h": "Квота и использование",
   "sub": "Bot Work больше не предлагает хостинговые модели и подписки: чат работает на вашем API, магазин сохраняется. Здесь объяснено, кто за что берёт плату и где использование.",
   "blocks": [
    {
     "h": "Кто за что берёт плату",
     "body": [
      "Чат и инструменты используют API, который вы подключаете (BYOK). Провайдер берёт плату по своим правилам; Bot Work не берёт плату за модели, кредитов и тарифных квот нет.",
      "Без подключённого своего API отправить нельзя: страница просит подключить и никогда молча не переключается на модель платформы. Сохраните API в настройках или купите в магазине и подключите по описанию товара."
     ]
    },
    {
     "h": "Модели и лимиты",
     "list": [
      "Доступные модели зависят от провайдера и выбранной модели; Bot Work не ограничивает модели по уровню.",
      "Глубина размышления, инструменты и соединители следуют настройкам текущего помощника, без связи с тарифами.",
      "Лимиты провайдера, низкий баланс или неверный ключ останавливают запуск с указанием причины, без молчаливой смены модели.",
      "Использование видно в кольце у поля ввода и на полной странице, как вход/выход вашего API.",
      "Товары магазина, плагины и пополнения кошелька — платформенные платежи, отдельно от стоимости модели."
     ]
    },
    {
     "h": "Где смотреть использование",
     "body": [
      "После входа карточка аккаунта внизу боковой панели и вход использования показывают статус вашего API; полная страница — вход/выход по разговору и всего."
     ],
     "list": [
      "Подключённые провайдер и модель",
      "Вход / выход этого разговора",
      "Баланс кошелька и заказы магазина"
     ]
    },
    {
     "h": "Если не подключается или использование странное",
     "list": [
      "Проверьте ключ, имя модели и адрес, сохраните снова для проверки.",
      "Подтвердите баланс, лимиты и доступность модели у провайдера.",
      "В ограниченной сети адрес может не открыться; попробуйте другую сеть, черновик сохранится."
     ]
    }
   ]
  },
  "dev": {
   "t": "Документация для разработчиков · Документация Bot Work",
   "h": "Документация для разработчиков",
   "sub": "Форма фреймворка и его точки расширения. Более глубокие заметки о реализации находятся в docs/ репозитория фреймворка.",
   "blocks": [
    {
     "h": "Архитектура с первого взгляда",
     "list": [
      "Ядро: сборка Host + EventLog. Каждое изменение состояния попадает в журнал; состояние сессии может быть восстановлено из него — основа повтора при переподключении и восстановления после сбоя.",
      "Шлюз: единый выход для вызовов моделей — маршрутизация, атрибуция биллинга и цепочка отказоустойчивости (один поставщик недоступен, запуск переключается в пределах хода, заметно).",
      "Доступ: двенадцать адаптеров поставщиков за одной формой; особенности протокола каждого поставщика (формы потоков, коды ошибок, заявления о возможностях) поглощаются его адаптером. Сборка потока ключит вызовы по call id поставщика.",
      "Протокол: сервер протокола HTTP + SSE, переводящий события ядра в словарь событий, согласованный с AG-UI, плюс эндпоинты сессии / запуска / прерывания / состояния (см. справочник API).",
      "Инструменты: с градацией риска; высокорисковые действия должны пройти прерывание одобрения перед исполнением.",
      "Память: резидентные блоки + хранилище фактов; извлечение и консолидация вызывают малую модель через шлюз, эмбеддинги используют локальный Ollama (необязательно).",
      "Плагины: доверие к подписи + жизненный цикл разрешений; секреты плагинов хранятся хостом — плагины видят имена, никогда значения.",
      "Песочница и браузер: ограниченная среда исполнения и браузерная поверхность с просмотрщиком; учётные данные живут в хранилище и никогда не записываются на диск на стороне фреймворка."
     ]
    },
    {
     "h": "События протокола",
     "body": [
      "Конверт события фиксирован: { v: 1, seq, sessionId, runId?, timestamp, type }. seq монотонно возрастает в пределах сессии и служит якорем для повтора при переподключении. Транспорт — SSE: каждое событие записывается как id: <seq>, event: <type>, data: <envelope JSON>. Переподключайтесь с заголовком Last-Event-ID (или ?fromSeq=), чтобы повторить разрыв, затем переходите в live; подключения без параметра повтора начинаются со снимка. Строка комментария heartbeat записывается каждые 15 секунд. Неизвестные типы событий или неподдерживаемые версии протокола отклоняются громко, никогда не искажаются молча."
     ],
     "table": {
      "head": [
       "Событие",
       "Значение"
      ],
      "rows": [
       [
        "RUN_STARTED / RUN_FINISHED / RUN_ERROR",
        "Запуск задачи начинается, заканчивается или завершается неудачей"
       ],
       [
        "STEP_STARTED / STEP_FINISHED",
        "Границы одного шага (инструмент или рассуждение)"
       ],
       [
        "TEXT_MESSAGE_START / CONTENT / END",
        "Три фазы потокового текста ассистента"
       ],
       [
        "REASONING_MESSAGE_*",
        "Три фазы потокового содержания рассуждения"
       ],
       [
        "TOOL_CALL_START / ARGS / END / RESULT",
        "Начало, аргументы, конец и результат вызова инструмента"
       ],
       [
        "STATE_SNAPSHOT / STATE_DELTA",
        "Полный снимок общего состояния и дельты (JSON Merge Patch)"
       ],
       [
        "MESSAGES_SNAPSHOT",
        "Снимок списка сообщений"
       ],
       [
        "INTERRUPT_OPENED / INTERRUPT_RESOLVED",
        "Прерывание (одобрение, …) открывается и по нему принимается решение"
       ],
       [
        "ACTIVITY_SNAPSHOT / ACTIVITY_DELTA",
        "Снимок живой карточки браузера и дельты"
       ]
      ]
     }
    },
    {
     "h": "Прерывания и одобрения",
     "body": [
      "Одобрения, запросы входа, подтверждения чувствительных действий и перехваты браузера используют один канал прерывания/возобновления (виды: approval / login / sensitive-confirm / takeover). Когда прерывание открывается, запуск приостанавливается в процессе в ожидании решения. Решения отправляются через POST /api/interrupts/:id/resume с решением approve / reject / edit (требуется editedArgs) / confirm / cancel, необязательно с userSummary того, что сделал человек; возобновление возвращается к тому же запуску. Если никто не примет решение до крайнего срока, это разрешается как тайм-аут и закрывается с отказом — ничего никогда не одобряется по умолчанию."
     ]
    },
    {
     "h": "Разработка плагинов",
     "list": [
      "Три маршрута установки: по ссылке (url), по локальному пути (path) или встроенным пакетом (bundle), все через POST /api/plugins/install.",
      "Доверие к подписи — жёсткий барьер: публичный ключ подписанта должен быть в AF_PLUGIN_TRUSTED_KEYS (JSON: signer → Ed25519 public key PEM). Пустой список по умолчанию отклоняет каждую установку; выключателя нет.",
      "Жизненный цикл: install → grant (по пунктам; неверная форма grants возвращает 400) → enable / disable → deprecate; ожидающие обновления проходят review, затем update с {accept}; настройки среды выполнения записываются через PUT settings.",
      "Плагины никогда не видят значения секретов хоста: секреты вводятся в хост как AF_PLUGIN_SECRET_<NAME>; плагины ссылаются на них по имени, и хост вызывает от их имени."
     ]
    },
    {
     "h": "Разработка навыков",
     "body": [
      "Навык — это версионированный актив системного промпта: текст процедуры, который, будучи включённым для бота, автоматически присоединяется к сборке системного промпта каждого хода. Порядок сборки фиксирован: baseline → memory → skills → intent note — навыки являются постоянной процедурой и идут перед временными заметками хода. Сбой поставщика навыка никогда не блокирует запуск (ход продолжается без текста навыка)."
     ]
    },
    {
     "h": "Локальные модели",
     "list": [
      "Адаптер Ollama работает на локальном треке (AF_TRACK=local). Возможности модели (поддержка инструментов, длина контекста, …) считываются обратно из эндпоинта show Ollama и измеряются, а не угадываются — модель, чей шаблон предназначен только для дополнения, признаётся непригодной для задач с инструментами, с указанием причины.",
      "Управление загрузкой: single-flight (одна загрузка за раз), прогресс можно запрашивать, а кэш возможностей инвалидируется, как только загрузка завершается. Модель, которая не установлена, не может быть выбрана.",
      "Векторные эмбеддинги: включены только когда заданы и AF_EMBED_MODEL, и AF_EMBED_DIM; семантический вызов в памяти включается вместе с ними. Без них память идёт только по буквальному пути — она никогда не притворяется, что выполняет семантический поиск."
     ]
    },
    {
     "h": "Дисциплина записи состояния",
     "body": [
      "Клиенты могут записывать состояние сессии только предиктивно: POST /api/sessions/:id/state с массивом JSON Patch (необязательно baseSeq, отмечающим последовательность, на которой это основано). Сервер пробно применяет патч на копии авторитетного состояния; отсутствующий путь, патч вне диапазона или неверная форма отклоняются с 409, отклонение записывается в журнал аудита, а авторитетный снимок транслируется, чтобы клиент мог откатиться. Клиентам никогда не нужно — и они не должны — напрямую изменять состояние сервера."
     ]
    }
   ]
  },
  "apiref": {
   "t": "Справочник API · Документация Bot Work",
   "h": "Справочник API",
   "sub": "Сервер протокола среды выполнения BotWork, проверенный по каждому эндпоинту относительно реализации (src/protocol/server.ts во фреймворке).",
   "base": [
    "Базовый URL: адрес вашей собственной среды выполнения, по умолчанию http://127.0.0.1:8787 (AF_HOST / AF_PORT меняют его). Запросы и ответы — JSON (кроме потока событий и скачивания файлов); ошибки используют форму { error, message? } или { error, issues? }.",
    "Аутентификация: протокольный API в текущей сборке не имеет встроенной токен-аутентификации; идентичность вызывающего фиксируется сборкой хоста. Он предназначен для доступа только по loopback или доверенной LAN. Ключи API поставщиков существуют исключительно в окружении процесса среды выполнения и никогда не проходят через этот API. Если вам нужен сетевой доступ, поставьте перед ним собственный аутентифицированный обратный прокси — не выставляйте порт напрямую в интернет."
   ],
   "groups": [
    {
     "h": "Здоровье и сессии",
     "rows": [
      [
       "GET",
       "/api/health",
       "Проверка живучести. Возвращает { status: \"ok\", protocol: 1, sessions: <current session count> }."
      ],
      [
       "GET",
       "/api/sessions",
       "Все сводки сессий: { sessions: [{ id, status, runStatus?, summary?, messageCount, toolCallCount, updatedAt }] }."
      ],
      [
       "POST",
       "/api/sessions",
       "Создать сессию. Тело может содержать { id } для выбора id (иначе генерируется сервером). Возвращает 201 { id }; неверный id возвращает 400 invalid-session-id."
      ]
     ]
    },
    {
     "h": "Запуски и события",
     "rows": [
      [
       "POST",
       "/api/sessions/:id/runs",
       "Начать запуск. Тело { task (required), taskKind: \"general\" | \"coding\" (default general), clientMsgId? }. Возвращает 202 { sessionId, accepted: true }. Сессия с выполняющимся запуском возвращает 409 run-active; отсутствие настроенного движка модели возвращает 503 engine-unavailable; пустая задача возвращает 400 task-required. С clientMsgId (≤256 символов) отправка идемпотентна по (session, key): повтор возвращает 202 { deduplicated: true, state } и никогда не запускает второй запуск — ключ означает одну отправку, не переиспользуйте ключи для новых задач."
      ],
      [
       "GET",
       "/api/sessions/:id/events",
       "Поток событий SSE. Формат на проводе: id: <seq> / event: <type> / data: <envelope JSON>. Отправьте Last-Event-ID (или ?fromSeq=), чтобы повторить разрыв; без него сначала отправляется снимок. Строки комментариев heartbeat каждые 15s. Конверт и словарь событий: см. «События протокола» в документации для разработчиков."
      ],
      [
       "GET",
       "/api/sessions/:id/state",
       "Прочитать полное общее состояние сессии: { state }."
      ],
      [
       "POST",
       "/api/sessions/:id/state",
       "Предиктивная запись состояния. Тело { patch: [JSON Patch ops], baseSeq? }. Успех: 200 { accepted: true }. Отклонение: 409 { error: \"state-write-rejected\", reason, path } плюс трансляция авторитетного снимка; неверное тело: 400 invalid-state-write."
      ]
     ]
    },
    {
     "h": "Прерывания (одобрения)",
     "rows": [
      [
       "POST",
       "/api/interrupts/:id/resume",
       "Отправить решение. Тело { decision: \"approve\" | \"reject\" | \"edit\" | \"confirm\" | \"cancel\", reason?, editedArgs? (required when decision=edit), userSummary?, approver? }. Успех: 200 { resolution }. Неверно: 400 invalid-resume; конфликт состояния: 409. Решения по тайм-ауту разрешаются самим сервером — вызов не нужен."
      ]
     ]
    },
    {
     "h": "Каталог и плагины",
     "rows": [
      [
       "GET",
       "/api/catalog",
       "Каталог компонентов генеративного интерфейса: { components: [...] } (используется инструментом рендеринга и клиентами, рисующими карточки)."
      ],
      [
       "GET",
       "/api/plugins",
       "Установленные плагины: { plugins: [plugin view] }. Представление плагина содержит id, name, version, state, trustTier, signer, manifestHash, description, manifest, grants, settings, source и многое другое."
      ],
      [
       "POST",
       "/api/plugins/install",
       "Установить плагин. Тело — одно из { url } (по ссылке) / { path } (локально) / { bundle } (встроенно). Успех: 200 { plugin }. Ошибка валидации: 422 { error, message, issues? }. Ни одно из трёх не задано: 400 install-source-required. Подписант вне списка доверия отклоняется (fail-closed)."
      ],
      [
       "GET",
       "/api/plugins/:id",
       "Одно представление плагина; отсутствующий плагин: 404 plugin-not-found."
      ],
      [
       "DELETE",
       "/api/plugins/:id",
       "Удалить; возвращает представление плагина после удаления."
      ],
      [
       "POST",
       "/api/plugins/:id/grant",
       "Предоставить разрешения по пунктам. Тело { grants } (отсутствует: 400 grants-required; неверная форма: 400)."
      ],
      [
       "POST",
       "/api/plugins/:id/enable",
       "Включить плагин."
      ],
      [
       "POST",
       "/api/plugins/:id/disable",
       "Отключить плагин."
      ],
      [
       "POST",
       "/api/plugins/:id/deprecate",
       "Пометить как устаревший."
      ],
      [
       "POST",
       "/api/plugins/:id/review",
       "Проверить ожидающее обновление."
      ],
      [
       "POST",
       "/api/plugins/:id/update",
       "Принять решение по обновлению. Тело { accept: true | false }."
      ],
      [
       "PUT",
       "/api/plugins/:id/settings",
       "Записать настройки плагина. Тело { values: {...} } (или сам объект настроек напрямую)."
      ]
     ]
    },
    {
     "h": "Память (поверхность только для чтения)",
     "rows": [
      [
       "GET",
       "/api/memory/status?botId=",
       "Статус и счётчики памяти: { botId, status, counts }. botId по умолчанию — бот сборки по умолчанию."
      ],
      [
       "GET",
       "/api/memory/blocks?botId=",
       "Резидентные блоки памяти: { botId, blocks: [{ label, description, value, chars, limit, resident, updatedAt }] }."
      ],
      [
       "GET",
       "/api/memory/facts?botId=&at=",
       "Текущее состояние хранилища фактов: { botId, facts: [{ id, subject, predicate, object, validFrom, validTo, supersededBy, invalidatedReason, mergedFrom }], historyCount }. С at (метка времени в миллисекундах) возвращает факты по состоянию на тот момент и повторяет at в ответе."
      ]
     ]
    },
    {
     "h": "Загрузки и браузер",
     "rows": [
      [
       "POST",
       "/api/uploads",
       "Разместить один файл. Тело — сырые байты файла (не форма); имя файла передаётся в заголовке x-file-name (URL-encoded), а Content-Type становится mime. Лимит — 10MB на файл; превышение: 413 upload-too-large. Успех: 201 { uploadId, name, size, mime, classification }."
      ],
      [
       "GET",
       "/api/uploads/:id",
       "Прочитать размещённый файл обратно по его привязке размещения. Изображения и читаемый текст отдаются встроенно; всё остальное (активные форматы, исполняемые файлы) принудительно скачивается как вложение с nosniff. Несоответствие привязки и отсутствующий id возвращают одинаковый 404 upload-not-found."
      ],
      [
       "GET",
       "/api/viewer/ws",
       "Эндпоинт обновления WebSocket для живой карточки браузера (поток кадров и переговоры о перехвате); доступен только когда браузерная поверхность собрана — обычные HTTP-запросы получают 501."
      ],
      [
       "GET",
       "/",
       "Страница оболочки PWA (собственный веб-интерфейс среды выполнения)."
      ]
     ]
    }
   ],
   "note": "На этой странице перечислены только эндпоинты, существующие в текущей сборке сервера протокола. Поверхности, которые не собраны (плагины / память / загрузки / браузер), отвечают 404 not-found на своих путях — это ожидаемое поведение.",
   "byok": {
    "h": "Используйте свой API",
    "body": [
     "Чат работает на вашем API: сохраните конфигурацию (провайдер, модель, адрес и ключ) в «My API» центра аккаунта — все боты будут её использовать, или вставьте ключ на один разговор.",
     "Порядок ключей фиксирован: сначала вставленный в разговор, затем сохранённый «My API». Без пригодного ключа отправить нельзя, молчаливого перехода на модель платформы нет; отклонённый ключ останавливает запуск с ошибкой."
    ],
    "list": [
     "При сохранении сначала выполняется проверка: конфигурация пробуется у провайдера до того, как что-либо будет сохранено. Если проверка не проходит, ничего не сохраняется, а причина указывается прямо — адрес недействителен или небезопасен, ключ отклонён, модели нет в списке провайдера, или провайдер недоступен.",
     "На выбор 12 вариантов: официальные endpoint'ы 11 провайдеров плюс один пользовательский endpoint (любой совместимый адрес API). Ollama, работающая на вашем собственном компьютере, в список не входит — она живёт на вашем компьютере, куда этот сайт дотянуться не может.",
     "Ваш ключ только используется и никогда не показывается: после сохранения страницы показывают лишь маску и последние 4 символа, а полный ключ не появляется ни на одной странице и ни в одной записи.",
     "Чтобы сменить модель или провайдера, поле ключа можно оставить пустым: пустое поле означает «сохранить уже сохранённый ключ», и перед записью изменения он проверяется заново.",
     "«Отключить и удалить ключ» удаляет конфигурацию и ключ вместе; для отправки подключите снова. Состояния «отключено, но сохранено» нет."
    ]
   }
  }
 },
 "pt": {
  "metaT": "Documentação · Bot Work",
  "h": "Documentação Bot Work",
  "sub": "Guia do utilizador, documentação para programadores e referência da API. Comece diretamente na web ou instale o ambiente de execução na sua própria máquina com o guia do utilizador — e aprofunde depois conforme precisar.",
  "cols": [
   [
    "Guia do utilizador",
    "Instalar, configurar um fornecedor, executar a sua primeira tarefa. Para todos os utilizadores.",
    "/guide"
   ],
   [
    "Documentação para programadores",
    "Arquitetura, eventos de protocolo, desenvolvimento de plugins e skills, modelos locais. Para quem estende a framework.",
    "/dev"
   ],
   [
    "Referência da API",
    "A API HTTP + SSE do runtime BotWork (servidor de protocolo), endpoint a endpoint, com parâmetros e formatos.",
    "/api"
   ],
   [
    "Cota e uso",
    "Como conectar sua própria API, onde ver o uso e como funcionam loja e carteira.",
    "/quota"
   ]
  ],
  "quickT": "Início rápido (3 passos)",
  "quick": [
   [
    "Transferir e instalar",
    "Na página de transferências, escolha a linha “Pacote framework” para a sua plataforma; verifique o SHA-256 publicado antes de descompactar."
   ],
   [
    "Configurar um modelo",
    "Defina AF_VENDOR, AF_MODEL e a chave de API do fornecedor para o processo do runtime (consulte “Configurar um fornecedor” no guia). O Ollama local não precisa de chave."
   ],
   [
    "Abrir a interface e enviar uma tarefa",
    "O runtime serve a sua interface e API em 127.0.0.1:8787 por predefinição; abra-o para criar sessões, enviar tarefas e decidir cartões de aprovação."
   ]
  ],
  "navHere": "Esta página",
  "guide": {
   "t": "Guia do Utilizador · Documentação Bot Work",
   "h": "Guia do Utilizador",
   "sub": "Da instalação à sua primeira tarefa concluída.",
   "blocks": [
    {
     "h": "Instalar em três passos",
     "steps": [
      [
       "Transferir",
       "Na página de transferências, escolha o pacote framework para a sua plataforma. Os voluntários que executam um nó escolhem antes a linha “Pacote de nó (voluntários)” — as duas linhas são listadas e verificadas separadamente."
      ],
      [
       "Verificar",
       "Compare o SHA-256 no manifesto da versão com o seu ficheiro; as verificações de assinatura são executadas automaticamente no instalador. Não instale se houver divergência."
      ],
      [
       "Instalar e emparelhar",
       "Execute o instalador e emparelhe o dispositivo com a sua conta Bot Work. O dispositivo passa então a ser gerido na sua conta e pode ser revogado a qualquer momento em Centro da Conta → Dispositivos com sessão iniciada."
      ]
     ]
    },
    {
     "h": "Iniciar o runtime",
     "body": [
      "O cliente inclui o runtime incorporado. Para a forma manual (um servidor, ou um botwork.zip descompactado), execute o servidor de protocolo sob um guardião de processos:"
     ],
     "code": "pm2 start dist/src/server-main.js --name botwork\n# ou o CLI incluído como serviço: node dist/src/runtime/entry.js install && node dist/src/runtime/entry.js start",
     "list": [
      "Escuta em 127.0.0.1:8787 por predefinição (AF_HOST / AF_PORT alteram-no); abrir esse endereço num navegador dá-lhe a interface PWA.",
      "Sem um modelo configurado, o serviço arranca na mesma, mas as execuções respondem 503 com um engine-unavailable explícito — configure primeiro um fornecedor (secção seguinte).",
      "Tudo permanece na sua máquina: AF_DATA_DIR (predefinição ./data) contém o registo de eventos e a memória; AF_WORKSPACE (predefinição ./workspace) é o espaço de trabalho das tarefas."
     ]
    },
    {
     "h": "Configurar um fornecedor",
     "body": [
      "O runtime escolhe um fornecedor e um modelo através de variáveis de ambiente. Reinicie o processo depois de as alterar. A chave de API de um fornecedor vai apenas para o ambiente do processo do runtime — nunca viaja através de nenhuma página web ou API. O diretório de fornecedores tem agora 13 linhas: 12 fornecedores e uma linha própria da BotWork. O endpoint e o protocolo de cada fornecedor na nuvem foram verificados por sondagem até ao limite de autenticação — adicione uma chave real para usar (a verificação ao vivo com chaves reais avança por fornecedor à medida que as credenciais chegam); a pista local Ollama já está verificada com chamadas reais:"
     ],
     "table": {
      "head": [
       "Fornecedor",
       "Variável de ambiente da credencial",
       "Notas"
      ],
      "rows": [
       [
        "OpenAI\nAF_VENDOR=openai",
        "OPENAI_API_KEY",
        "API oficial OpenAI; Acesso verificado até ao limite de autenticação; verificação com chave real aguarda credenciais"
       ],
       [
        "Anthropic · Claude\nAF_VENDOR=anthropic",
        "ANTHROPIC_API_KEY",
        "API oficial Anthropic; API Messages nativa (sem camada de compatibilidade); Acesso verificado até ao limite de autenticação; verificação com chave real aguarda credenciais"
       ],
       [
        "Google · Gemini\nAF_VENDOR=google",
        "GEMINI_API_KEY",
        "API oficial Google; Usa o endpoint oficial da Google compatível com OpenAI; Acesso verificado até ao limite de autenticação; verificação com chave real aguarda credenciais"
       ],
       [
        "xAI · Grok\nAF_VENDOR=xai",
        "XAI_API_KEY",
        "API oficial xAI; Acesso verificado até ao limite de autenticação; verificação com chave real aguarda credenciais"
       ],
       [
        "Mistral AI\nAF_VENDOR=mistral",
        "MISTRAL_API_KEY",
        "API oficial Mistral AI; Acesso verificado até ao limite de autenticação; verificação com chave real aguarda credenciais"
       ],
       [
        "Cohere · Command\nAF_VENDOR=cohere",
        "COHERE_API_KEY",
        "API oficial Cohere; Usa a API de compatibilidade oficial da Cohere (não o formato nativo /v2); Acesso verificado até ao limite de autenticação; verificação com chave real aguarda credenciais"
       ],
       [
        "DeepSeek\nAF_VENDOR=deepseek",
        "DEEPSEEK_API_KEY",
        "API oficial DeepSeek; Acesso verificado até ao limite de autenticação; verificação com chave real aguarda credenciais"
       ],
       [
        "Alibaba Cloud · Qwen\nAF_VENDOR=qwen",
        "DASHSCOPE_API_KEY",
        "Alibaba Cloud DashScope (Qwen); Acesso verificado até ao limite de autenticação; verificação com chave real aguarda credenciais"
       ],
       [
        "Moonshot AI · Kimi\nAF_VENDOR=kimi",
        "MOONSHOT_API_KEY",
        "Moonshot (Kimi); Acesso verificado até ao limite de autenticação; verificação com chave real aguarda credenciais"
       ],
       [
        "Zhipu AI · GLM\nAF_VENDOR=glm",
        "GLM_API_KEY",
        "Zhipu GLM; Acesso verificado até ao limite de autenticação; verificação com chave real aguarda credenciais"
       ],
       [
        "OpenRouter (aggregator)\nAF_VENDOR=openrouter",
        "OPENROUTER_API_KEY",
        "Agregador OpenRouter; Acesso verificado até ao limite de autenticação; verificação com chave real aguarda credenciais"
       ],
       [
        "Ollama (local)\nAF_VENDOR=ollama",
        "OLLAMA_API_KEY",
        "Ollama local / LAN; AF_TRACK deve ser local; Pista local verificada com chamadas reais; sem chave para uso local"
       ],
       [
        "BotWork (in-house)\nAF_VENDOR=ollama (modelo próprio)",
        "—",
        "Modelo próprio alojado na pista local Ollama (GGUF); sem endpoint nem credenciais próprios. Predefinição — caminho de registro verificado"
       ]
      ]
     },
     "code": "AF_VENDOR=deepseek\nAF_MODEL=deepseek-chat\nAF_TRACK=chat\nDEEPSEEK_API_KEY=<your key>",
     "list": [
      "AF_TRACK é a via do canal: chat para fornecedores na nuvem, local para Ollama. Uma via errada não encontra adaptador e a execução falha com o motivo escrito.",
      "O botwork.env.example incluído lista todas as variáveis AF_* — preencha-o tal como está."
     ]
    },
    {
     "h": "Use na web (sua própria API)",
     "body": [
      "Se não quiser instalar o ambiente de execução, use-o na web: abra botswork.me e cai na janela de conversa; inicie sessão com a sua conta Bot Work e comece. As tarefas são executadas pelo Bot Work da plataforma: pode ler os ficheiros que anexa e trabalhar com ferramentas, e as ações de alto risco continuam a mostrar primeiro um cartão de aprovação para ser você a decidir.",
      "O chat web usa a API que você conecta: salve uma configuração de provedor ou cole uma chave para uma conversa. Sem sua API não envia; a página oferece conexão e loja."
     ],
     "list": [
      "É preciso iniciar sessão: quem não tem sessão iniciada só pode ver as páginas públicas — conversar, carregar ficheiros e criar bots exigem uma conta.",
      "Conecte sua API antes de enviar; o uso fica no cartão da conta lateral e no anel ao lado da caixa de texto.",
      "O espaço de trabalho guarda arquivos que você envia e que o assistente salva, limites por arquivo conforme a página; cheio, baixe o necessário e apague para abrir espaço.",
      "Arquivos e dados ficam na plataforma. Se isso importa, use o runtime local: seus dados não saem da sua máquina.",
      "Falhas de conexão, chaves inválidas ou espaço cheio são ditos claramente: nada degrada em silêncio, nenhum arquivo se perde."
     ]
    },
    {
     "h": "Um passeio pela janela de conversa",
     "body": [
      "A página de conversa é a superfície principal do Bot Work, com o mesmo desenho no computador e no telemóvel: no telemóvel, a barra lateral torna-se uma gaveta que se abre a partir do botão no canto superior esquerdo."
     ],
     "steps": [
      [
       "Três botões na barra superior",
       "À esquerda, o botão da barra lateral. Ao centro, o avatar e o nome do bot atual — toque-lhe e os avatares redondos dos seus outros bots deslizam a partir da direita; toque num para mudar. A engrenagem à direita abre as definições."
      ],
      [
       "A barra lateral",
       "No topo está a lista de sessões: as sessões de todos os seus bots aparecem juntas, cada linha etiquetada com o bot a que pertence; toque numa para ir até ela. Abaixo da lista estão as linhas de acesso (Documentos, Loja, Definições)."
      ],
      [
       "Conta e uso",
       "No fim da barra lateral estão seu avatar e nome; o cartão abaixo mostra o estado da sua API e a entrada de uso."
      ],
      [
       "A barra de entrada",
       "Uma barra de entrada de vidro transparente: o clipe à esquerda anexa ficheiros, o avião de papel à direita envia. O progresso aparece na conversa enquanto o assistente trabalha, e os passos que precisam da sua decisão param à sua espera."
      ]
     ]
    },
    {
     "h": "Fluxos de tarefas comuns",
     "steps": [
      [
       "Enviar uma tarefa, decidir aprovações",
       "Crie uma sessão na interface, descreva a tarefa e ela é executada. O progresso é transmitido em direto; ações de alto risco (eliminar ficheiros, executar comandos, …) apresentam primeiro um cartão de aprovação (uma interrupção) — nada é executado a menos que o permita, e uma rejeição ou um tempo limite nunca o executa."
      ],
      [
       "Trabalhar com anexos",
       "Utilize o botão de anexar para carregar ficheiros (10MB por ficheiro). Os ficheiros são colocados em staging no runtime e referenciados por id na tarefa; formatos com script são apenas para transferência e nunca abertos inline numa página."
      ],
      [
       "Deixe-o recordar",
       "O runtime mantém duas camadas de memória: blocos residentes e um arquivo de factos. Os factos que vale a pena guardar são extraídos automaticamente e podem ser recordados entre sessões; pode inspecionar o que ele recorda na vista de memória."
      ],
      [
       "Estenda-o com plugins",
       "Os plugins instalam-se a partir de uma ligação ou de um pacote local. A instalação verifica primeiro a assinatura: um signatário fora da lista de confiança é rejeitado de imediato. Depois de instalar, continua a conceder permissões item a item e a ativar o plugin antes de as sessões o poderem chamar."
      ]
     ]
    },
    {
     "h": "Resolução de problemas",
     "list": [
      "As execuções respondem 503 engine-unavailable: AF_VENDOR / AF_MODEL ainda não estão definidos — defina-os e reinicie o runtime.",
      "Ollama inacessível: certifique-se de que o Ollama está a correr localmente (127.0.0.1:11434 por predefinição) e AF_TRACK=local; utilize AF_OLLAMA_BASE para um endereço diferente.",
      "E se ninguém responder a um cartão de aprovação: após 120 segundos por predefinição, resolve como tempo limite e falha de forma fechada — a tarefa nunca fica pendurada para sempre. Ajuste-o com AF_APPROVAL_TIMEOUT_MS."
     ]
    }
   ]
  },
  "quota": {
   "t": "Quota e uso · Bot Work",
   "h": "Sua própria API e uso",
   "sub": "O Bot Work não oferece mais modelos hospedados nem assinaturas: o chat usa sua própria API e a loja continua. Esta página explica quem cobra o quê e onde está o uso.",
   "blocks": [
    {
     "h": "Quem cobra o quê",
     "body": [
      "Chat e ferramentas usam a API que você conecta (BYOK). Seu provedor cobra pelas regras dele; o Bot Work não cobra por modelos, sem créditos nem cota de plano.",
      "Sem sua API conectada não dá para enviar: a página pede a conexão e nunca troca em silêncio para um modelo da plataforma. Salve sua API nas configurações ou compre na loja e conecte como o produto descreve."
     ]
    },
    {
     "h": "Modelos e limites",
     "list": [
      "Modelos disponíveis dependem do provedor e do modelo escolhido; o Bot Work não limita modelos por nível.",
      "Profundidade de pensamento, ferramentas e conectores seguem as configurações do assistente atual, sem relação com planos.",
      "Limites do provedor, saldo baixo ou chave inválida param a execução indicando o motivo, sem troca silenciosa de modelo.",
      "O uso aparece no anel ao lado da caixa de texto e na página completa, como entrada/saída da sua API.",
      "Produtos da loja, plugins e recargas da carteira são cobranças da plataforma, separadas do custo do modelo."
     ]
    },
    {
     "h": "Onde ver o uso",
     "body": [
      "Após entrar, o cartão da conta no fim da barra lateral e a entrada de uso mostram o estado da sua API; a página completa mostra entrada/saída por conversa e total."
     ],
     "list": [
      "Provedor e modelo conectados",
      "Uso de entrada / saída desta conversa",
      "Saldo da carteira e pedidos da loja"
     ]
    },
    {
     "h": "Se não conectar ou o uso parecer errado",
     "list": [
      "Confira chave, nome do modelo e endpoint, salve de novo para reverificar.",
      "Confirme saldo, limites e disponibilidade do modelo com o provedor.",
      "Em rede restrita o endpoint pode não abrir; tente outra rede, seu rascunho fica guardado."
     ]
    }
   ]
  },
  "dev": {
   "t": "Documentação para Programadores · Documentação Bot Work",
   "h": "Documentação para Programadores",
   "sub": "A forma da framework e os seus pontos de extensão. Notas de implementação mais profundas estão em docs/ no repositório da framework.",
   "blocks": [
    {
     "h": "Arquitetura num relance",
     "list": [
      "Kernel: montagem do Host + um EventLog. Todas as mudanças de estado entram no registo; o estado da sessão pode ser reconstruído a partir dele — a raiz da repetição após reconexão e da recuperação após falha.",
      "Gateway: a única saída para chamadas ao modelo — encaminhamento, atribuição de faturação e uma cadeia de failover (um fornecedor em baixo, a execução muda dentro do turno, de forma visível).",
      "Acesso: doze adaptadores de fornecedor atrás de um único formato; as particularidades de protocolo de cada fornecedor (formatos de stream, códigos de erro, declarações de capacidade) são absorvidas pelo seu adaptador. A montagem do stream identifica as chamadas pelo call id do fornecedor.",
      "Protocolo: um servidor de protocolo HTTP + SSE que traduz eventos do kernel para um vocabulário de eventos alinhado com AG-UI, além dos endpoints de sessão / execução / interrupção / estado (consulte a referência da API).",
      "Ferramentas: classificadas por risco; ações de alto risco têm de passar por uma interrupção de aprovação antes de serem executadas.",
      "Memória: blocos residentes + um arquivo de factos; a extração e a consolidação chamam um modelo pequeno através da gateway, os embeddings utilizam Ollama local (opcional).",
      "Plugins: confiança por assinatura + um ciclo de vida de concessões; os segredos dos plugins são detidos pelo host — os plugins veem nomes, nunca valores.",
      "Sandbox e navegador: um ambiente de execução restrito e uma face de navegador com um visualizador; as credenciais vivem num cofre e nunca são escritas em disco do lado da framework."
     ]
    },
    {
     "h": "Eventos de protocolo",
     "body": [
      "O envelope do evento é fixo: { v: 1, seq, sessionId, runId?, timestamp, type }. seq aumenta monotonicamente dentro de uma sessão e ancora a repetição após reconexão. O transporte é SSE: cada evento é escrito como id: <seq>, event: <type>, data: <envelope JSON>. Reconecte com um cabeçalho Last-Event-ID (ou ?fromSeq=) para repetir o intervalo em falta e depois passar a direto; ligações sem parâmetro de repetição começam a partir de um snapshot. Uma linha de comentário de heartbeat é escrita a cada 15 segundos. Tipos de evento desconhecidos ou versões de protocolo não suportadas são rejeitados de forma audível, nunca alterados silenciosamente."
     ],
     "table": {
      "head": [
       "Evento",
       "Significado"
      ],
      "rows": [
       [
        "RUN_STARTED / RUN_FINISHED / RUN_ERROR",
        "Uma execução de tarefa começa, termina ou falha"
       ],
       [
        "STEP_STARTED / STEP_FINISHED",
        "Limites de um único passo (ferramenta ou raciocínio)"
       ],
       [
        "TEXT_MESSAGE_START / CONTENT / END",
        "As três fases do texto do assistente transmitido"
       ],
       [
        "REASONING_MESSAGE_*",
        "As três fases do conteúdo de raciocínio transmitido"
       ],
       [
        "TOOL_CALL_START / ARGS / END / RESULT",
        "O início, os argumentos, o fim e o resultado de uma chamada de ferramenta"
       ],
       [
        "STATE_SNAPSHOT / STATE_DELTA",
        "Snapshot completo do estado partilhado e deltas (JSON Merge Patch)"
       ],
       [
        "MESSAGES_SNAPSHOT",
        "Um snapshot da lista de mensagens"
       ],
       [
        "INTERRUPT_OPENED / INTERRUPT_RESOLVED",
        "Uma interrupção (aprovação, …) abre e é decidida"
       ],
       [
        "ACTIVITY_SNAPSHOT / ACTIVITY_DELTA",
        "Snapshot e deltas do cartão em direto do navegador"
       ]
      ]
     }
    },
    {
     "h": "Interrupções e aprovações",
     "body": [
      "Aprovações, pedidos de início de sessão, confirmações sensíveis e tomadas de controlo do navegador partilham um canal de interrupção/retoma (tipos: approval / login / sensitive-confirm / takeover). Quando uma interrupção abre, a execução suspende em processo a aguardar uma decisão. As decisões são submetidas via POST /api/interrupts/:id/resume com decision approve / reject / edit (editedArgs obrigatório) / confirm / cancel, opcionalmente com um userSummary do que o humano fez; a retoma regressa à mesma execução. Se ninguém decidir antes do prazo, resolve como tempo limite e falha de forma fechada — nada é alguma vez aprovado por predefinição."
     ]
    },
    {
     "h": "Desenvolver plugins",
     "list": [
      "Três vias de instalação: por ligação (url), por caminho local (path) ou pacote inline (bundle), todas via POST /api/plugins/install.",
      "A confiança por assinatura é uma barreira rígida: a chave pública do signatário tem de estar em AF_PLUGIN_TRUSTED_KEYS (JSON: signatário → chave pública Ed25519 PEM). A lista vazia predefinida rejeita todas as instalações; não há interruptor de desativação.",
      "Ciclo de vida: install → grant (item a item; um formato de grants malformado devolve 400) → enable / disable → deprecate; atualizações pendentes passam por revisão e depois por update com {accept}; as definições de runtime são escritas via PUT settings.",
      "Os plugins nunca veem valores de segredos do host: os segredos são injetados no host como AF_PLUGIN_SECRET_<NAME>; os plugins referenciam-nos pelo nome e o host chama em seu nome."
     ]
    },
    {
     "h": "Desenvolver skills",
     "body": [
      "Uma skill é um ativo de prompt de sistema versionado: um texto de procedimento que, uma vez ativado para um bot, se junta automaticamente à montagem do prompt de sistema de cada turno. A ordem de montagem é fixa: baseline → memory → skills → intent note — as skills são procedimento permanente e vêm antes das notas temporárias do turno. Um fornecedor de skill que falhe nunca bloqueia uma execução (o turno prossegue sem o texto da skill)."
     ]
    },
    {
     "h": "Modelos locais",
     "list": [
      "O adaptador Ollama corre na via local (AF_TRACK=local). As capacidades do modelo (suporte a ferramentas, comprimento de contexto, …) são lidas a partir do endpoint show do Ollama e medidas, não adivinhadas — um modelo cujo template é apenas de completamento é considerado inapto para tarefas com ferramentas, com o motivo indicado.",
      "Gestão de pulls: single-flight (um pull de cada vez), o progresso pode ser consultado e a cache de capacidades é invalidada assim que um pull termina. Um modelo que não está instalado não pode ser selecionado.",
      "Embeddings vetoriais: ativados apenas quando AF_EMBED_MODEL e AF_EMBED_DIM estão ambos definidos; a recordação semântica na memória ativa-se com eles. Sem eles, a memória segue apenas o caminho literal — nunca finge fazer pesquisa semântica."
     ]
    },
    {
     "h": "Disciplina de escrita de estado",
     "body": [
      "Os clientes só podem escrever o estado da sessão de forma preditiva: POST /api/sessions/:id/state com um array JSON Patch (opcionalmente baseSeq a indicar a sequência em que se baseia). O servidor aplica o patch em regime de ensaio numa cópia do estado autoritativo; um caminho em falta, um patch fora do intervalo ou um formato malformado é rejeitado com 409, a rejeição é escrita no registo de auditoria e o snapshot autoritativo é difundido para que o cliente possa reverter. Os clientes nunca precisam de — e não devem — mutar diretamente o estado do servidor."
     ]
    }
   ]
  },
  "apiref": {
   "t": "Referência da API · Documentação Bot Work",
   "h": "Referência da API",
   "sub": "O servidor de protocolo do runtime BotWork, verificado endpoint a endpoint em relação à implementação (src/protocol/server.ts na framework).",
   "base": [
    "URL base: o endereço do seu próprio runtime, http://127.0.0.1:8787 por predefinição (AF_HOST / AF_PORT alteram-no). Pedidos e respostas são JSON (exceto o stream de eventos e as transferências de ficheiros); os erros utilizam o formato { error, message? } ou { error, issues? }.",
    "Autenticação: a API de protocolo na versão atual não tem autenticação por token incorporada; a identidade do chamador é fixada pela montagem do host. Foi concebida para ser acedida apenas em loopback ou numa LAN de confiança. As chaves de API dos fornecedores existem unicamente no ambiente do processo do runtime e nunca viajam através desta API. Se precisar de acesso em rede, coloque à frente o seu próprio proxy inverso autenticado — não exponha a porta diretamente à internet."
   ],
   "groups": [
    {
     "h": "Saúde e sessões",
     "rows": [
      [
       "GET",
       "/api/health",
       "Sonda de vivacidade. Devolve { status: \"ok\", protocol: 1, sessions: <current session count> }."
      ],
      [
       "GET",
       "/api/sessions",
       "Todos os resumos de sessão: { sessions: [{ id, status, runStatus?, summary?, messageCount, toolCallCount, updatedAt }] }."
      ],
      [
       "POST",
       "/api/sessions",
       "Criar uma sessão. O corpo pode conter { id } para escolher o id (caso contrário, gerado pelo servidor). Devolve 201 { id }; um id malformado devolve 400 invalid-session-id."
      ]
     ]
    },
    {
     "h": "Execuções e eventos",
     "rows": [
      [
       "POST",
       "/api/sessions/:id/runs",
       "Iniciar uma execução. Corpo { task (obrigatório), taskKind: \"general\" | \"coding\" (predefinição general), clientMsgId? }. Devolve 202 { sessionId, accepted: true }. Uma sessão com uma execução em curso devolve 409 run-active; nenhum motor de modelo configurado devolve 503 engine-unavailable; uma tarefa vazia devolve 400 task-required. Com clientMsgId (≤256 caracteres), a submissão é idempotente por (session, key): uma repetição devolve 202 { deduplicated: true, state } e nunca inicia uma segunda execução — uma chave significa uma submissão, não reutilize chaves para novas tarefas."
      ],
      [
       "GET",
       "/api/sessions/:id/events",
       "O stream de eventos SSE. Formato de transmissão: id: <seq> / event: <type> / data: <envelope JSON>. Envie Last-Event-ID (ou ?fromSeq=) para repetir o intervalo em falta; sem isso, é enviado primeiro um snapshot. Linhas de comentário de heartbeat a cada 15s. Envelope e vocabulário de eventos: consulte “Protocol events” na documentação para programadores."
      ],
      [
       "GET",
       "/api/sessions/:id/state",
       "Ler o estado partilhado completo da sessão: { state }."
      ],
      [
       "POST",
       "/api/sessions/:id/state",
       "Escrita preditiva de estado. Corpo { patch: [JSON Patch ops], baseSeq? }. Sucesso: 200 { accepted: true }. Rejeição: 409 { error: \"state-write-rejected\", reason, path } mais uma difusão do snapshot autoritativo; corpo malformado: 400 invalid-state-write."
      ]
     ]
    },
    {
     "h": "Interrupções (aprovações)",
     "rows": [
      [
       "POST",
       "/api/interrupts/:id/resume",
       "Submeter uma decisão. Corpo { decision: \"approve\" | \"reject\" | \"edit\" | \"confirm\" | \"cancel\", reason?, editedArgs? (obrigatório quando decision=edit), userSummary?, approver? }. Sucesso: 200 { resolution }. Malformado: 400 invalid-resume; conflito de estado: 409. As decisões por tempo limite são resolvidas pelo próprio servidor — não é necessária nenhuma chamada."
      ]
     ]
    },
    {
     "h": "Catálogo e plugins",
     "rows": [
      [
       "GET",
       "/api/catalog",
       "O catálogo de componentes de UI generativa: { components: [...] } (utilizado pela ferramenta de renderização e por clientes que desenham cartões)."
      ],
      [
       "GET",
       "/api/plugins",
       "Plugins instalados: { plugins: [plugin view] }. Uma vista de plugin contém id, name, version, state, trustTier, signer, manifestHash, description, manifest, grants, settings, source e mais."
      ],
      [
       "POST",
       "/api/plugins/install",
       "Instalar um plugin. O corpo é um de { url } (por ligação) / { path } (local) / { bundle } (inline). Sucesso: 200 { plugin }. Falha de validação: 422 { error, message, issues? }. Nenhum dos três fornecido: 400 install-source-required. Um signatário fora da lista de confiança é rejeitado (fail-closed)."
      ],
      [
       "GET",
       "/api/plugins/:id",
       "Uma vista de plugin; plugin em falta: 404 plugin-not-found."
      ],
      [
       "DELETE",
       "/api/plugins/:id",
       "Desinstalar; devolve a vista do plugin após a desinstalação."
      ],
      [
       "POST",
       "/api/plugins/:id/grant",
       "Conceder permissões item a item. Corpo { grants } (em falta: 400 grants-required; formato malformado: 400)."
      ],
      [
       "POST",
       "/api/plugins/:id/enable",
       "Ativar o plugin."
      ],
      [
       "POST",
       "/api/plugins/:id/disable",
       "Desativar o plugin."
      ],
      [
       "POST",
       "/api/plugins/:id/deprecate",
       "Marcar como obsoleto."
      ],
      [
       "POST",
       "/api/plugins/:id/review",
       "Rever uma atualização pendente."
      ],
      [
       "POST",
       "/api/plugins/:id/update",
       "Decidir uma atualização. Corpo { accept: true | false }."
      ],
      [
       "PUT",
       "/api/plugins/:id/settings",
       "Escrever as definições do plugin. Corpo { values: {...} } (ou o objeto de definições diretamente)."
      ]
     ]
    },
    {
     "h": "Memória (face só de leitura)",
     "rows": [
      [
       "GET",
       "/api/memory/status?botId=",
       "Estado e contagens da memória: { botId, status, counts }. botId assume por predefinição o bot predefinido da montagem."
      ],
      [
       "GET",
       "/api/memory/blocks?botId=",
       "Blocos de memória residentes: { botId, blocks: [{ label, description, value, chars, limit, resident, updatedAt }] }."
      ],
      [
       "GET",
       "/api/memory/facts?botId=&at=",
       "O estado atual do arquivo de factos: { botId, facts: [{ id, subject, predicate, object, validFrom, validTo, supersededBy, invalidatedReason, mergedFrom }], historyCount }. Com at (timestamp em milissegundos), devolve os factos tal como estavam nesse momento e faz eco de at na resposta."
      ]
     ]
    },
    {
     "h": "Carregamentos e navegador",
     "rows": [
      [
       "POST",
       "/api/uploads",
       "Colocar um ficheiro em staging. O corpo são os bytes brutos do ficheiro (não um formulário); o nome do ficheiro viaja no cabeçalho x-file-name (codificado em URL) e o Content-Type torna-se o mime. O limite é de 10MB por ficheiro; acima disso: 413 upload-too-large. Sucesso: 201 { uploadId, name, size, mime, classification }."
      ],
      [
       "GET",
       "/api/uploads/:id",
       "Ler de volta um ficheiro em staging sob a sua ligação de staging. Imagens e texto legível são servidos inline; tudo o resto (formatos ativos, executáveis) é forçado a transferência como anexo com nosniff. Uma divergência de ligação e um id em falta devolvem o mesmo 404 upload-not-found."
      ],
      [
       "GET",
       "/api/viewer/ws",
       "Endpoint de upgrade WebSocket para o cartão em direto do navegador (stream de frames e negociação de tomada de controlo); disponível apenas quando a face do navegador está montada — pedidos HTTP simples recebem 501."
      ],
      [
       "GET",
       "/",
       "A página shell da PWA (a própria interface web do runtime)."
      ]
     ]
    }
   ],
   "note": "Esta página lista apenas endpoints que existem na versão atual do servidor de protocolo. Faces que não estão montadas (plugins / memória / carregamentos / navegador) respondem 404 not-found nos seus caminhos — esse é o comportamento esperado.",
   "byok": {
    "h": "Use sua própria API",
    "body": [
     "O chat usa sua API: salve uma configuração (provedor, modelo, endpoint e chave) em “My API” na central da conta e todos os bots usam, ou cole uma chave para uma conversa.",
     "A ordem das chaves é fixa: primeiro a colada numa conversa, depois sua “My API” salva. Sem chave utilizável não envia, nunca troca em silêncio para modelo da plataforma; chave rejeitada para a execução com o erro."
    ],
    "list": [
     "Guardar verifica primeiro: a configuração é testada junto do fornecedor antes de qualquer coisa ser armazenada. Se falhar, nada é guardado e o motivo é indicado com clareza — o endereço é inválido ou inseguro, a chave foi rejeitada, o modelo não está na lista do fornecedor, ou o fornecedor não responde.",
     "Há 12 escolhas: os endpoints oficiais de 11 fornecedores, mais um endpoint personalizado (qualquer endereço de API compatível). Um Ollama a correr na sua própria máquina não está na lista — vive na sua máquina, onde este site não consegue chegar.",
     "A sua chave só é usada, nunca mostrada: depois de guardar, as páginas mostram apenas uma máscara e os últimos 4 caracteres, e a chave completa nunca aparece em nenhuma página nem em nenhum registo.",
     "Para mudar o modelo ou o fornecedor, pode deixar o campo da chave vazio: vazio significa «manter a chave já guardada», e ela é verificada outra vez antes de a alteração ser guardada.",
     "“Desativar e excluir chave” apaga configuração e chave juntas; reconecte sua API para enviar de novo. Não há estado desativado mas mantido."
    ]
   }
  }
 },
 "it": {
  "metaT": "Documentazione · Bot Work",
  "h": "Documentazione Bot Work",
  "sub": "Guida utente, documentazione per sviluppatori e riferimento API. Inizia subito sul web, oppure installa l'ambiente di esecuzione sulla tua macchina con la guida utente — e poi approfondisci secondo le tue esigenze.",
  "cols": [
   [
    "Guida utente",
    "Installa, configura un provider, esegui la tua prima attività. Per tutti gli utenti.",
    "/guide"
   ],
   [
    "Documentazione per sviluppatori",
    "Architettura, eventi di protocollo, sviluppo di plugin e skill, modelli locali. Per chi estende il framework.",
    "/dev"
   ],
   [
    "Riferimento API",
    "L’API HTTP + SSE del runtime BotWork (server di protocollo), endpoint per endpoint con parametri e forme.",
    "/api"
   ],
   [
    "La tua API e uso",
    "Come collegare la tua API, dove vedere l’uso e come funzionano negozio e portafoglio.",
    "/quota"
   ]
  ],
  "quickT": "Avvio rapido (3 passaggi)",
  "quick": [
   [
    "Scarica e installa",
    "Nella pagina di download scegli la linea “Pacchetto framework” per la tua piattaforma; verifica lo SHA-256 pubblicato prima di estrarre."
   ],
   [
    "Configura un modello",
    "Imposta AF_VENDOR, AF_MODEL e la chiave API del provider per il processo runtime (vedi “Configure a provider” nella guida). Ollama locale non richiede alcuna chiave."
   ],
   [
    "Apri l’interfaccia e invia un’attività",
    "Il runtime serve la sua interfaccia e API su 127.0.0.1:8787 per impostazione predefinita; aprilo per creare sessioni, inviare attività e decidere le schede di approvazione."
   ]
  ],
  "navHere": "Questa pagina",
  "guide": {
   "t": "Guida utente · Documentazione Bot Work",
   "h": "Guida utente",
   "sub": "Dall’installazione alla prima attività completata.",
   "blocks": [
    {
     "h": "Installazione in tre passaggi",
     "steps": [
      [
       "Download",
       "Nella pagina di download, scegli il pacchetto framework per la tua piattaforma. I volontari che gestiscono un nodo scelgono invece la linea “Pacchetto nodo (volontari)” — le due linee sono elencate e verificate separatamente."
      ],
      [
       "Verifica",
       "Confronta lo SHA-256 nel manifest della release con il tuo file; i controlli di firma vengono eseguiti automaticamente nel programma di installazione. Non installare in caso di mancata corrispondenza."
      ],
      [
       "Installa e associa",
       "Esegui il programma di installazione e associa il dispositivo al tuo account Bot Work. Il dispositivo viene quindi gestito con il tuo account e può essere revocato in qualsiasi momento in Centro account → Dispositivi con accesso attivo."
      ]
     ]
    },
    {
     "h": "Avvia il runtime",
     "body": [
      "Il client include il runtime integrato. Per la forma manuale (un server, o un botwork.zip estratto), esegui il server di protocollo sotto un supervisore di processi:"
     ],
     "code": "pm2 start dist/src/server-main.js --name botwork\n# oppure il CLI incluso come servizio: node dist/src/runtime/entry.js install && node dist/src/runtime/entry.js start",
     "list": [
      "Ascolta su 127.0.0.1:8787 per impostazione predefinita (AF_HOST / AF_PORT lo modificano); aprendo tale indirizzo in un browser ottieni l’interfaccia PWA.",
      "Senza alcun modello configurato il servizio si avvia comunque, ma le esecuzioni rispondono 503 con un esplicito engine-unavailable — configura prima un provider (sezione successiva).",
      "Tutto resta sulla tua macchina: AF_DATA_DIR (predefinito ./data) contiene il registro eventi e la memoria; AF_WORKSPACE (predefinito ./workspace) è l’area di lavoro delle attività."
     ]
    },
    {
     "h": "Configura un provider",
     "body": [
      "Il runtime sceglie un provider e un modello tramite variabili d’ambiente. Riavvia il processo dopo averle modificate. La chiave API di un provider va solo nell’ambiente del processo runtime — non transita mai attraverso alcuna pagina web o API. La directory dei provider conta ora 13 righe: 12 provider e una riga interna BotWork. Endpoint e protocollo di ogni provider cloud sono verificati tramite probe fino al confine di autenticazione — aggiungi una chiave reale per usarlo (la verifica live con chiavi reali procede per provider man mano che arrivano le credenziali); la pista locale Ollama è già verificata con chiamate reali:"
     ],
     "table": {
      "head": [
       "Provider",
       "Variabile d’ambiente per le credenziali",
       "Note"
      ],
      "rows": [
       [
        "OpenAI\nAF_VENDOR=openai",
        "OPENAI_API_KEY",
        "API ufficiale OpenAI; Accesso verificato fino al confine di autenticazione; verifica con chiave reale in attesa di credenziali"
       ],
       [
        "Anthropic · Claude\nAF_VENDOR=anthropic",
        "ANTHROPIC_API_KEY",
        "API ufficiale Anthropic; API Messages nativa (senza livello di compatibilità); Accesso verificato fino al confine di autenticazione; verifica con chiave reale in attesa di credenziali"
       ],
       [
        "Google · Gemini\nAF_VENDOR=google",
        "GEMINI_API_KEY",
        "API ufficiale Google; Usa l’endpoint ufficiale Google compatibile con OpenAI; Accesso verificato fino al confine di autenticazione; verifica con chiave reale in attesa di credenziali"
       ],
       [
        "xAI · Grok\nAF_VENDOR=xai",
        "XAI_API_KEY",
        "API ufficiale xAI; Accesso verificato fino al confine di autenticazione; verifica con chiave reale in attesa di credenziali"
       ],
       [
        "Mistral AI\nAF_VENDOR=mistral",
        "MISTRAL_API_KEY",
        "API ufficiale Mistral AI; Accesso verificato fino al confine di autenticazione; verifica con chiave reale in attesa di credenziali"
       ],
       [
        "Cohere · Command\nAF_VENDOR=cohere",
        "COHERE_API_KEY",
        "API ufficiale Cohere; Usa l’API di compatibilità ufficiale Cohere (non il formato nativo /v2); Accesso verificato fino al confine di autenticazione; verifica con chiave reale in attesa di credenziali"
       ],
       [
        "DeepSeek\nAF_VENDOR=deepseek",
        "DEEPSEEK_API_KEY",
        "API ufficiale DeepSeek; Accesso verificato fino al confine di autenticazione; verifica con chiave reale in attesa di credenziali"
       ],
       [
        "Alibaba Cloud · Qwen\nAF_VENDOR=qwen",
        "DASHSCOPE_API_KEY",
        "Alibaba Cloud DashScope (Qwen); Accesso verificato fino al confine di autenticazione; verifica con chiave reale in attesa di credenziali"
       ],
       [
        "Moonshot AI · Kimi\nAF_VENDOR=kimi",
        "MOONSHOT_API_KEY",
        "Moonshot (Kimi); Accesso verificato fino al confine di autenticazione; verifica con chiave reale in attesa di credenziali"
       ],
       [
        "Zhipu AI · GLM\nAF_VENDOR=glm",
        "GLM_API_KEY",
        "Zhipu GLM; Accesso verificato fino al confine di autenticazione; verifica con chiave reale in attesa di credenziali"
       ],
       [
        "OpenRouter (aggregator)\nAF_VENDOR=openrouter",
        "OPENROUTER_API_KEY",
        "Aggregatore OpenRouter; Accesso verificato fino al confine di autenticazione; verifica con chiave reale in attesa di credenziali"
       ],
       [
        "Ollama (local)\nAF_VENDOR=ollama",
        "OLLAMA_API_KEY",
        "Ollama locale / LAN; AF_TRACK deve essere local; Pista locale verificata con chiamate reali; nessuna chiave per l’uso locale"
       ],
       [
        "BotWork (in-house)\nAF_VENDOR=ollama (modello interno)",
        "—",
        "Modello interno ospitato sulla pista locale Ollama (GGUF); nessun endpoint né credenziali propri. Preimpostazione — percorso di registrazione verificato"
       ]
      ]
     },
     "code": "AF_VENDOR=deepseek\nAF_MODEL=deepseek-chat\nAF_TRACK=chat\nDEEPSEEK_API_KEY=<your key>",
     "list": [
      "AF_TRACK è il binario del canale: chat per i fornitori cloud, local per Ollama. Un binario errato non trova alcun adattatore e l’esecuzione fallisce con il motivo indicato esplicitamente.",
      "Il file botwork.env.example incluso elenca ogni variabile AF_* — compilalo così com’è."
     ]
    },
    {
     "h": "Usalo sul web (la tua API)",
     "body": [
      "Se non vuoi installare l'ambiente di esecuzione, usalo sul web: apri botswork.me e arrivi nella finestra di conversazione; accedi con il tuo account Bot Work e inizia. Le attività vengono eseguite dal Bot Work della piattaforma: può leggere i file che alleghi e lavorare con gli strumenti, e le azioni ad alto rischio mostrano comunque prima una scheda di approvazione perché sia tu a decidere.",
      "La chat web usa l’API che colleghi: salva una configurazione provider o incolla una chiave per una conversazione. Senza la tua API non invii; la pagina offre collegamento e negozio."
     ],
     "list": [
      "Serve l'accesso: i visitatori non connessi possono solo sfogliare le pagine pubbliche — per conversare, caricare file e creare bot serve un account.",
      "Collega la tua API prima di inviare; l’uso è nella scheda account laterale e nell’anello accanto alla casella.",
      "Lo spazio di lavoro contiene file che carichi e che l’assistente salva, limiti per file secondo la pagina; pieno, scarica il necessario e cancella per fare spazio.",
      "File e dati sono sulla piattaforma. Se conta per te, usa il runtime locale: i dati non lasciano la tua macchina.",
      "Errori di connessione, chiavi non valide o spazio pieno sono detti chiaramente: niente degrada in silenzio, nessun file perso."
     ]
    },
    {
     "h": "Un giro nella finestra di conversazione",
     "body": [
      "La pagina di conversazione è la superficie principale di Bot Work, con lo stesso layout su desktop e telefono: sul telefono la barra laterale diventa un cassetto che si apre dal pulsante in alto a sinistra."
     ],
     "steps": [
      [
       "Tre pulsanti nella barra superiore",
       "A sinistra, il pulsante della barra laterale. Al centro, l'avatar e il nome del bot attuale: toccalo e gli avatar rotondi degli altri tuoi bot scorrono da destra; toccane uno per cambiare. L'ingranaggio a destra apre le impostazioni."
      ],
      [
       "La barra laterale",
       "In alto c'è l'elenco delle sessioni: le sessioni di tutti i tuoi bot sono elencate insieme, ogni riga etichettata con il bot a cui appartiene; toccane una per raggiungerla. Sotto l'elenco ci sono le righe di accesso (Documenti, Negozio, Impostazioni)."
      ],
      [
       "Account e utilizzo",
       "In fondo alla barra laterale avatar e nome; la scheda sotto mostra stato API e voce uso."
      ],
      [
       "La barra di inserimento",
       "Una barra di inserimento in vetro trasparente: la graffetta a sinistra allega i file, l'aeroplanino di carta a destra invia. L'avanzamento scorre nella conversazione mentre l'assistente lavora, e i passaggi che richiedono la tua decisione si fermano ad aspettarti."
      ]
     ]
    },
    {
     "h": "Flussi di attività comuni",
     "steps": [
      [
       "Invia un’attività, decidi le approvazioni",
       "Crea una sessione nell’interfaccia, descrivi l’attività e verrà eseguita. L’avanzamento viene trasmesso in tempo reale; le azioni ad alto rischio (eliminazione di file, esecuzione di comandi, …) sollevano prima una scheda di approvazione (un interrupt) — nulla viene eseguito a meno che tu non lo consenta, e un rifiuto o un timeout non lo esegue mai."
      ],
      [
       "Lavora con gli allegati",
       "Usa il pulsante di allegato per caricare file (10MB per file). I file vengono preparati nel runtime e referenziati tramite id nell’attività; i formati con script sono solo scaricabili e non vengono mai aperti in linea in una pagina."
      ],
      [
       "Lascialo ricordare",
       "Il runtime mantiene due livelli di memoria: blocchi residenti e un archivio di fatti. I fatti degni di essere conservati vengono estratti automaticamente e possono essere richiamati tra le sessioni; puoi ispezionare ciò che ricorda nella vista memoria."
      ],
      [
       "Estendilo con i plugin",
       "I plugin si installano da un link o da un pacchetto locale. L’installazione verifica prima la firma: un firmatario al di fuori dell’elenco di fiducia viene respinto immediatamente. Dopo l’installazione devi ancora concedere le autorizzazioni voce per voce e abilitare il plugin prima che le sessioni possano richiamarlo."
      ]
     ]
    },
    {
     "h": "Risoluzione dei problemi",
     "list": [
      "Le esecuzioni rispondono 503 engine-unavailable: AF_VENDOR / AF_MODEL non sono ancora impostati — impostali e riavvia il runtime.",
      "Ollama irraggiungibile: assicurati che Ollama sia in esecuzione localmente (127.0.0.1:11434 per impostazione predefinita) e AF_TRACK=local; usa AF_OLLAMA_BASE per un indirizzo diverso.",
      "Cosa succede se nessuno risponde a una scheda di approvazione: dopo 120 secondi per impostazione predefinita si risolve come timeout e fallisce in modo chiuso — l’attività non resta mai bloccata per sempre. Regolalo con AF_APPROVAL_TIMEOUT_MS."
     ]
    }
   ]
  },
  "quota": {
   "t": "Quota e utilizzo · Bot Work",
   "h": "Quota e utilizzo",
   "sub": "Bot Work non offre più modelli ospitati né abbonamenti: la chat usa la tua API e il negozio resta. Questa pagina spiega chi addebita cosa e dove sta l’uso.",
   "blocks": [
    {
     "h": "Chi addebita cosa",
     "body": [
      "Chat e strumenti usano l’API che colleghi (BYOK). Il provider ti addebita secondo le sue regole; Bot Work non addebita modelli, senza crediti né quote di piano.",
      "Senza la tua API collegata non puoi inviare: la pagina chiede di collegarla e non passa mai in silenzio a un modello piattaforma. Salva la tua API nelle impostazioni o comprane una nel negozio e collegala come descrive il prodotto."
     ]
    },
    {
     "h": "Modelli e limiti",
     "list": [
      "I modelli disponibili dipendono da provider e modello scelto; Bot Work non li limita per livello.",
      "Profondità di pensiero, strumenti e connettori seguono le impostazioni dell’assistente attuale, senza rapporto con piani.",
      "Limiti del provider, saldo basso o chiave non valida fermano l’esecuzione indicando il motivo, senza cambio silenzioso di modello.",
      "L’uso è nell’anello accanto alla casella di testo e nella pagina completa, come ingresso/uscita della tua API.",
      "Prodotti negozio, plugin e ricariche portafoglio sono costi piattaforma, separati dal costo modello."
     ]
    },
    {
     "h": "Dove controllare l’utilizzo",
     "body": [
      "Dopo l’accesso, la scheda account in fondo alla barra laterale e la voce uso mostrano lo stato della tua API; la pagina completa mostra ingresso/uscita per conversazione e totale."
     ],
     "list": [
      "Provider e modello collegati",
      "Uso ingresso / uscita di questa conversazione",
      "Saldo portafoglio e ordini negozio"
     ]
    },
    {
     "h": "Se non si collega o l’uso sembra errato",
     "list": [
      "Controlla chiave, nome modello ed endpoint, salva di nuovo per riverificare.",
      "Conferma saldo, limiti e disponibilità modello col provider.",
      "Su rete limitata l’endpoint può non aprirsi; riprova su altra rete, la bozza resta."
     ]
    }
   ]
  },
  "dev": {
   "t": "Documentazione per sviluppatori · Documentazione Bot Work",
   "h": "Documentazione per sviluppatori",
   "sub": "La forma del framework e i suoi punti di estensione. Note di implementazione più approfondite si trovano in docs/ nel repository del framework.",
   "blocks": [
    {
     "h": "Architettura in sintesi",
     "list": [
      "Kernel: assemblaggio Host + un EventLog. Ogni modifica di stato finisce nel registro; lo stato della sessione può essere ricostruito da esso — la base per la riproduzione dopo riconnessione e il ripristino dopo arresto anomalo.",
      "Gateway: l’unica uscita per le chiamate al modello — instradamento, attribuzione della fatturazione e una catena di failover (se un fornitore è fuori servizio, l’esecuzione passa a un altro entro il turno, in modo visibile).",
      "Access: dodici adattatori provider dietro un’unica forma; le peculiarità di protocollo di ciascun fornitore (forme di streaming, codici di errore, dichiarazioni di capacità) sono assorbite dal suo adattatore. L’assemblaggio dello streaming identifica le chiamate tramite il call id del provider.",
      "Protocol: un server di protocollo HTTP + SSE che traduce gli eventi del kernel in un vocabolario di eventi allineato ad AG-UI, oltre agli endpoint session / run / interrupt / state (vedi il riferimento API).",
      "Tools: classificati per rischio; le azioni ad alto rischio devono superare un interrupt di approvazione prima dell’esecuzione.",
      "Memory: blocchi residenti + un archivio di fatti; estrazione e consolidamento richiamano un modello piccolo tramite il gateway, gli embedding usano Ollama locale (facoltativo).",
      "Plugins: fiducia nelle firme + un ciclo di vita delle concessioni; i segreti dei plugin sono detenuti dall’host — i plugin vedono i nomi, mai i valori.",
      "Sandbox & browser: un ambiente di esecuzione ristretto e un’interfaccia browser con un visualizzatore; le credenziali risiedono in un vault e non vengono mai scritte su disco lato framework."
     ]
    },
    {
     "h": "Eventi di protocollo",
     "body": [
      "L’involucro dell’evento è fisso: { v: 1, seq, sessionId, runId?, timestamp, type }. seq aumenta in modo monotono all’interno di una sessione e ancora la riproduzione dopo riconnessione. Il trasporto è SSE: ogni evento è scritto come id: <seq>, event: <type>, data: <envelope JSON>. Riconnettiti con un header Last-Event-ID (o ?fromSeq=) per riprodurre il divario, poi passa al live; le connessioni senza un parametro di riproduzione partono da uno snapshot. Una riga di commento heartbeat viene scritta ogni 15 secondi. Tipi di evento sconosciuti o versioni di protocollo non supportate vengono respinti in modo esplicito, mai alterati silenziosamente."
     ],
     "table": {
      "head": [
       "Evento",
       "Significato"
      ],
      "rows": [
       [
        "RUN_STARTED / RUN_FINISHED / RUN_ERROR",
        "Un’esecuzione di attività inizia, termina o fallisce"
       ],
       [
        "STEP_STARTED / STEP_FINISHED",
        "Confini di un singolo passaggio (strumento o ragionamento)"
       ],
       [
        "TEXT_MESSAGE_START / CONTENT / END",
        "Le tre fasi del testo dell’assistente in streaming"
       ],
       [
        "REASONING_MESSAGE_*",
        "Le tre fasi del contenuto di ragionamento in streaming"
       ],
       [
        "TOOL_CALL_START / ARGS / END / RESULT",
        "Inizio, argomenti, fine e risultato di una chiamata a uno strumento"
       ],
       [
        "STATE_SNAPSHOT / STATE_DELTA",
        "Snapshot completo dello stato condiviso e delta (JSON Merge Patch)"
       ],
       [
        "MESSAGES_SNAPSHOT",
        "Uno snapshot dell’elenco dei messaggi"
       ],
       [
        "INTERRUPT_OPENED / INTERRUPT_RESOLVED",
        "Un interrupt (approvazione, …) si apre e viene deciso"
       ],
       [
        "ACTIVITY_SNAPSHOT / ACTIVITY_DELTA",
        "Snapshot e delta della scheda live del browser"
       ]
      ]
     }
    },
    {
     "h": "Interrupt e approvazioni",
     "body": [
      "Approvazioni, richieste di accesso, conferme sensibili e takeover del browser condividono un unico canale interrupt/resume (tipi: approval / login / sensitive-confirm / takeover). Quando un interrupt si apre, l’esecuzione si sospende nel processo in attesa di una decisione. Le decisioni vengono inviate tramite POST /api/interrupts/:id/resume con decision approve / reject / edit (editedArgs richiesto) / confirm / cancel, facoltativamente con un userSummary di ciò che l’utente ha fatto; la ripresa torna alla stessa esecuzione. Se nessuno decide prima della scadenza, si risolve come timeout e fallisce in modo chiuso — nulla viene mai approvato per impostazione predefinita."
     ]
    },
    {
     "h": "Sviluppare plugin",
     "list": [
      "Tre vie di installazione: tramite link (url), tramite percorso locale (path) o bundle in linea (bundle), tutte tramite POST /api/plugins/install.",
      "La fiducia nelle firme è un cancello rigido: la chiave pubblica del firmatario deve essere in AF_PLUGIN_TRUSTED_KEYS (JSON: signer → Ed25519 public key PEM). L’elenco vuoto predefinito respinge ogni installazione; non esiste alcun interruttore di disattivazione.",
      "Ciclo di vita: install → grant (voce per voce; una forma grants malformata restituisce 400) → enable / disable → deprecate; gli aggiornamenti in sospeso passano per review, poi update con {accept}; le impostazioni runtime vengono scritte tramite PUT settings.",
      "I plugin non vedono mai i valori segreti dell’host: i segreti vengono iniettati nell’host come AF_PLUGIN_SECRET_<NAME>; i plugin li referenziano per nome e l’host chiama per loro conto."
     ]
    },
    {
     "h": "Sviluppare skill",
     "body": [
      "Una skill è una risorsa di prompt di sistema con versione: un testo di procedura che, una volta abilitato per un bot, si unisce automaticamente all’assemblaggio del prompt di sistema di ogni turno. L’ordine di assemblaggio è fisso: baseline → memory → skills → intent note — le skill sono procedure permanenti e precedono le note temporanee del turno. Un provider di skill in errore non blocca mai un’esecuzione (il turno procede senza il testo della skill)."
     ]
    },
    {
     "h": "Modelli locali",
     "list": [
      "L’adattatore Ollama funziona sul binario locale (AF_TRACK=local). Le capacità del modello (supporto agli strumenti, lunghezza del contesto, …) vengono lette dall’endpoint show di Ollama e misurate, non indovinate — un modello il cui template è solo di completamento viene giudicato inadatto alle attività con strumenti, con il motivo indicato.",
      "Gestione dei pull: single-flight (un pull alla volta), l’avanzamento è consultabile e la cache delle capacità viene invalidata non appena un pull termina. Un modello non installato non può essere selezionato.",
      "Embedding vettoriali: abilitati solo quando sono impostati entrambi AF_EMBED_MODEL e AF_EMBED_DIM; il richiamo semantico in memoria si attiva con essi. Senza di essi la memoria segue solo il percorso letterale — non finge mai di fare ricerca semantica."
     ]
    },
    {
     "h": "Disciplina di scrittura dello stato",
     "body": [
      "I client possono scrivere lo stato della sessione solo in modo predittivo: POST /api/sessions/:id/state con un array JSON Patch (facoltativamente baseSeq che indica la sequenza su cui si basa). Il server applica in prova la patch su una copia dello stato autorevole; un percorso mancante, una patch fuori intervallo o una forma malformata viene respinta con 409, il rifiuto viene scritto nel registro di audit e lo snapshot autorevole viene trasmesso in modo che il client possa eseguire il rollback. I client non devono mai — e non devono — modificare direttamente lo stato del server."
     ]
    }
   ]
  },
  "apiref": {
   "t": "Riferimento API · Documentazione Bot Work",
   "h": "Riferimento API",
   "sub": "Il server di protocollo del runtime BotWork, verificato endpoint per endpoint rispetto all’implementazione (src/protocol/server.ts nel framework).",
   "base": [
    "Base URL: l’indirizzo del tuo runtime, http://127.0.0.1:8787 per impostazione predefinita (AF_HOST / AF_PORT lo modificano). Richieste e risposte sono JSON (tranne lo stream di eventi e i download di file); gli errori usano la forma { error, message? } o { error, issues? }.",
    "Autenticazione: l’API di protocollo nella build attuale non ha autenticazione tramite token integrata; l’identità del chiamante è fissata dall’assemblaggio host. È progettata per essere raggiunta solo su loopback o su una LAN affidabile. Le chiavi API dei provider esistono esclusivamente nell’ambiente del processo runtime e non transitano mai attraverso questa API. Se hai bisogno di accesso di rete, poni davanti il tuo reverse proxy autenticato — non esporre la porta direttamente a internet."
   ],
   "groups": [
    {
     "h": "Salute e sessioni",
     "rows": [
      [
       "GET",
       "/api/health",
       "Sonda di vitalità. Restituisce { status: \"ok\", protocol: 1, sessions: <current session count> }."
      ],
      [
       "GET",
       "/api/sessions",
       "Tutti i riepiloghi delle sessioni: { sessions: [{ id, status, runStatus?, summary?, messageCount, toolCallCount, updatedAt }] }."
      ],
      [
       "POST",
       "/api/sessions",
       "Crea una sessione. Il body può contenere { id } per scegliere l’id (altrimenti generato dal server). Restituisce 201 { id }; un id malformato restituisce 400 invalid-session-id."
      ]
     ]
    },
    {
     "h": "Esecuzioni ed eventi",
     "rows": [
      [
       "POST",
       "/api/sessions/:id/runs",
       "Avvia un’esecuzione. Body { task (required), taskKind: \"general\" | \"coding\" (default general), clientMsgId? }. Restituisce 202 { sessionId, accepted: true }. Una sessione con un’esecuzione in corso restituisce 409 run-active; nessun motore modello configurato restituisce 503 engine-unavailable; un’attività vuota restituisce 400 task-required. Con clientMsgId (≤256 chars) l’invio è idempotente per (session, key): una ripetizione restituisce 202 { deduplicated: true, state } e non avvia mai una seconda esecuzione — una chiave equivale a un invio, non riutilizzare le chiavi per nuove attività."
      ],
      [
       "GET",
       "/api/sessions/:id/events",
       "Lo stream di eventi SSE. Formato wire: id: <seq> / event: <type> / data: <envelope JSON>. Invia Last-Event-ID (o ?fromSeq=) per riprodurre il divario; senza di esso viene inviato prima uno snapshot. Righe di commento heartbeat ogni 15s. Involucro e vocabolario degli eventi: vedi “Protocol events” nella documentazione per sviluppatori."
      ],
      [
       "GET",
       "/api/sessions/:id/state",
       "Legge lo stato condiviso completo della sessione: { state }."
      ],
      [
       "POST",
       "/api/sessions/:id/state",
       "Scrittura predittiva dello stato. Body { patch: [JSON Patch ops], baseSeq? }. Successo: 200 { accepted: true }. Rifiuto: 409 { error: \"state-write-rejected\", reason, path } più una trasmissione dello snapshot autorevole; body malformato: 400 invalid-state-write."
      ]
     ]
    },
    {
     "h": "Interrupt (approvazioni)",
     "rows": [
      [
       "POST",
       "/api/interrupts/:id/resume",
       "Invia una decisione. Body { decision: \"approve\" | \"reject\" | \"edit\" | \"confirm\" | \"cancel\", reason?, editedArgs? (required when decision=edit), userSummary?, approver? }. Successo: 200 { resolution }. Malformato: 400 invalid-resume; conflitto di stato: 409. Le decisioni per timeout sono risolte dal server stesso — nessuna chiamata necessaria."
      ]
     ]
    },
    {
     "h": "Catalogo e plugin",
     "rows": [
      [
       "GET",
       "/api/catalog",
       "Il catalogo dei componenti UI generativa: { components: [...] } (usato dallo strumento di rendering e dai client che disegnano schede)."
      ],
      [
       "GET",
       "/api/plugins",
       "Plugin installati: { plugins: [plugin view] }. Una vista del plugin contiene id, name, version, state, trustTier, signer, manifestHash, description, manifest, grants, settings, source e altro."
      ],
      [
       "POST",
       "/api/plugins/install",
       "Installa un plugin. Il body è uno tra { url } (tramite link) / { path } (locale) / { bundle } (in linea). Successo: 200 { plugin }. Errore di validazione: 422 { error, message, issues? }. Nessuno dei tre fornito: 400 install-source-required. Un firmatario al di fuori dell’elenco di fiducia viene respinto (fail-closed)."
      ],
      [
       "GET",
       "/api/plugins/:id",
       "Una vista del plugin; plugin mancante: 404 plugin-not-found."
      ],
      [
       "DELETE",
       "/api/plugins/:id",
       "Disinstalla; restituisce la vista del plugin dopo la disinstallazione."
      ],
      [
       "POST",
       "/api/plugins/:id/grant",
       "Concede le autorizzazioni voce per voce. Body { grants } (mancante: 400 grants-required; forma malformata: 400)."
      ],
      [
       "POST",
       "/api/plugins/:id/enable",
       "Abilita il plugin."
      ],
      [
       "POST",
       "/api/plugins/:id/disable",
       "Disabilita il plugin."
      ],
      [
       "POST",
       "/api/plugins/:id/deprecate",
       "Contrassegna come deprecato."
      ],
      [
       "POST",
       "/api/plugins/:id/review",
       "Esamina un aggiornamento in sospeso."
      ],
      [
       "POST",
       "/api/plugins/:id/update",
       "Decide un aggiornamento. Body { accept: true | false }."
      ],
      [
       "PUT",
       "/api/plugins/:id/settings",
       "Scrive le impostazioni del plugin. Body { values: {...} } (o direttamente l’oggetto settings)."
      ]
     ]
    },
    {
     "h": "Memoria (interfaccia di sola lettura)",
     "rows": [
      [
       "GET",
       "/api/memory/status?botId=",
       "Stato e conteggi della memoria: { botId, status, counts }. botId è per impostazione predefinita il bot predefinito dell’assemblaggio."
      ],
      [
       "GET",
       "/api/memory/blocks?botId=",
       "Blocchi di memoria residenti: { botId, blocks: [{ label, description, value, chars, limit, resident, updatedAt }] }."
      ],
      [
       "GET",
       "/api/memory/facts?botId=&at=",
       "Lo stato attuale dell’archivio di fatti: { botId, facts: [{ id, subject, predicate, object, validFrom, validTo, supersededBy, invalidatedReason, mergedFrom }], historyCount }. Con at (timestamp in millisecondi) restituisce i fatti a quel momento e restituisce at nella risposta."
      ]
     ]
    },
    {
     "h": "Upload e browser",
     "rows": [
      [
       "POST",
       "/api/uploads",
       "Prepara un file. Il body è costituito dai byte grezzi del file (non un form); il nome del file viaggia nell’header x-file-name (con codifica URL) e Content-Type diventa il mime. Limite di 10MB per file; oltre: 413 upload-too-large. Successo: 201 { uploadId, name, size, mime, classification }."
      ],
      [
       "GET",
       "/api/uploads/:id",
       "Rilegge un file preparato con il suo vincolo di preparazione. Immagini e testo leggibile sono serviti in linea; tutto il resto (formati attivi, eseguibili) è forzato a download come allegato con nosniff. Una mancata corrispondenza del vincolo e un id mancante restituiscono lo stesso 404 upload-not-found."
      ],
      [
       "GET",
       "/api/viewer/ws",
       "Endpoint di upgrade WebSocket per la scheda live del browser (stream di frame e negoziazione del takeover); disponibile solo quando l’interfaccia browser è assemblata — le semplici richieste HTTP ricevono 501."
      ],
      [
       "GET",
       "/",
       "La pagina shell PWA (l’interfaccia web propria del runtime)."
      ]
     ]
    }
   ],
   "note": "Questa pagina elenca solo gli endpoint esistenti nella build attuale del server di protocollo. Le interfacce non assemblate (plugins / memory / uploads / browser) rispondono 404 not-found sui loro percorsi — è il comportamento previsto.",
   "byok": {
    "h": "Usa la tua API",
    "body": [
     "La chat usa la tua API: salva una configurazione (provider, modello, endpoint e chiave) in “My API” nel centro account e tutti i bot la usano, o incolla una chiave per una conversazione.",
     "L’ordine chiavi è fisso: prima quella incollata in una conversazione, poi la “My API” salvata. Senza chiave utilizzabile non invii, mai passaggio silenzioso a modello piattaforma; chiave rifiutata ferma con errore."
    ],
    "list": [
     "Il salvataggio verifica prima: la configurazione viene provata presso il fornitore prima che qualsiasi cosa venga memorizzata. Se non passa, non viene salvato nulla e il motivo è indicato chiaramente — l'indirizzo non è valido o non è sicuro, la chiave è stata rifiutata, il modello non è nell'elenco del fornitore, oppure il fornitore non è raggiungibile.",
     "Ci sono 12 scelte: gli endpoint ufficiali di 11 fornitori, più un endpoint personalizzato (qualsiasi indirizzo API compatibile). Un Ollama in esecuzione sulla tua macchina non è nell'elenco: vive sulla tua macchina, dove questo sito non può arrivare.",
     "La tua chiave viene solo usata, mai mostrata: dopo il salvataggio, le pagine mostrano solo una maschera e gli ultimi 4 caratteri, e la chiave completa non appare in nessuna pagina né in nessun registro.",
     "Per cambiare modello o fornitore, puoi lasciare vuoto il campo della chiave: vuoto significa «mantieni la chiave già salvata», e viene verificata di nuovo prima che la modifica venga memorizzata.",
     "“Disattiva ed elimina chiave” cancella configurazione e chiave insieme; ricollega la tua API per inviare di nuovo. Nessuno stato disattivato ma conservato."
    ]
   }
  }
 },
 "ar": {
  "metaT": "المستندات · Bot Work",
  "h": "مستندات Bot Work",
  "sub": "دليل المستخدم ووثائق المطوّر ومرجع واجهة API. ابدأ مباشرة على الويب، أو ثبّت بيئة التشغيل على جهازك باستخدام دليل المستخدم — ثم تعمّق أكثر حسب حاجتك.",
  "cols": [
   [
    "دليل المستخدم",
    "التثبيت، وتهيئة موفر، وتشغيل مهمتك الأولى. لجميع المستخدمين.",
    "/guide"
   ],
   [
    "مستندات المطور",
    "البنية، وأحداث البروتوكول، وتطوير الإضافات والمهارات، والنماذج المحلية. للأشخاص الذين يوسّعون الإطار.",
    "/dev"
   ],
   [
    "مرجع API",
    "واجهة HTTP + SSE لبيئة تشغيل BotWork (خادم البروتوكول)، نقطة نهاية بنقطة نهاية مع المعلمات والأشكال.",
    "/api"
   ],
   [
    "API الخاص بك والاستخدام",
    "كيفية توصيل API الخاص بك، وأين ترى الاستخدام، وكيف يعمل المتجر والمحفظة.",
    "/quota"
   ]
  ],
  "quickT": "بدء سريع (3 خطوات)",
  "quick": [
   [
    "التنزيل والتثبيت",
    "في صفحة التنزيل اختر خط «حزمة الإطار» لمنصتك؛ تحقق من SHA-256 المنشور قبل فك الضغط."
   ],
   [
    "تهيئة نموذج",
    "عيّن AF_VENDOR وAF_MODEL ومفتاح API الخاص بالموفر لعملية بيئة التشغيل (راجع «تهيئة موفر» في الدليل). لا يحتاج Ollama المحلي إلى مفتاح."
   ],
   [
    "فتح الواجهة وإرسال مهمة",
    "تخدم بيئة التشغيل واجهتها وAPI على 127.0.0.1:8787 بشكل افتراضي؛ افتحها لإنشاء الجلسات وإرسال المهام والبت في بطاقات الموافقة."
   ]
  ],
  "navHere": "هذه الصفحة",
  "guide": {
   "t": "دليل المستخدم · مستندات Bot Work",
   "h": "دليل المستخدم",
   "sub": "من التثبيت إلى أول مهمة مكتملة.",
   "blocks": [
    {
     "h": "التثبيت في ثلاث خطوات",
     "steps": [
      [
       "التنزيل",
       "في صفحة التنزيل، اختر حزمة الإطار لمنصتك. يختار المتطوعون الذين يديرون عقدة خط «حزمة العقدة (المتطوعون)» بدلًا من ذلك — يتم إدراج الخطين والتحقق منهما بشكل منفصل."
      ],
      [
       "التحقق",
       "طابق SHA-256 الموجود في بيان الإصدار مع ملفك؛ تعمل فحوصات التوقيع تلقائيًا في المثبّت. لا تثبّت عند عدم التطابق."
      ],
      [
       "التثبيت والاقتران",
       "شغّل المثبّت واقرن الجهاز بحساب Bot Work الخاص بك. تتم إدارة الجهاز بعد ذلك ضمن حسابك ويمكن إلغاؤه في أي وقت في مركز الحساب ← الأجهزة المسجّل دخولها."
      ]
     ]
    },
    {
     "h": "بدء بيئة التشغيل",
     "body": [
      "يأتي العميل مع بيئة التشغيل مدمجة. للشكل اليدوي (خادم، أو botwork.zip بعد فك الضغط)، شغّل خادم البروتوكول تحت حارس عملية:"
     ],
     "code": "pm2 start dist/src/server-main.js --name botwork\n# أو واجهة CLI المرفقة كخدمة: node dist/src/runtime/entry.js install && node dist/src/runtime/entry.js start",
     "list": [
      "يستمع على 127.0.0.1:8787 بشكل افتراضي (يغيّره AF_HOST / AF_PORT)؛ فتح هذا العنوان في متصفح يمنحك واجهة PWA.",
      "مع عدم تهيئة أي نموذج، تبدأ الخدمة رغم ذلك، لكن عمليات التشغيل تجيب 503 مع engine-unavailable صريح — هيّئ موفرًا أولًا (القسم التالي).",
      "يبقى كل شيء على جهازك: يحتفظ AF_DATA_DIR (الافتراضي ./data) بسجل الأحداث والذاكرة؛ AF_WORKSPACE (الافتراضي ./workspace) هو مساحة عمل المهام."
     ]
    },
    {
     "h": "تهيئة موفر",
     "body": [
      "تختار بيئة التشغيل موفرًا واحدًا ونموذجًا واحدًا عبر متغيرات البيئة. أعد تشغيل العملية بعد تغييرها. يذهب مفتاح API الخاص بالموفر فقط إلى بيئة عملية بيئة التشغيل — لا ينتقل أبدًا عبر أي صفحة ويب أو API. يضم دليل الموفرين الآن 13 صفًا: 12 موفرًا وصفًا واحدًا داخليًا لـ BotWork. تم التحقق من نقطة النهاية والبروتوكول لكل موفر سحابي عبر الفحص حتى حد المصادقة — أضف مفتاحًا حقيقيًا للاستخدام (يتبع التحقق الحي بالمفاتيح الحقيقية لكل موفر عند وصول بيانات الاعتماد)؛ ومسار Ollama المحلي تم التحقق منه بالفعل بمكالمات حقيقية:"
     ],
     "table": {
      "head": [
       "الموفر",
       "متغير بيئة بيانات الاعتماد",
       "ملاحظات"
      ],
      "rows": [
       [
        "OpenAI\nAF_VENDOR=openai",
        "OPENAI_API_KEY",
        "واجهة OpenAI الرسمية؛ تم التحقق من الوصول حتى حد المصادقة؛ التحقق الحي بمفتاح حقيقي بانتظار بيانات الاعتماد"
       ],
       [
        "Anthropic · Claude\nAF_VENDOR=anthropic",
        "ANTHROPIC_API_KEY",
        "واجهة Anthropic الرسمية؛ واجهة Messages الأصلية (بدون طبقة توافق)؛ تم التحقق من الوصول حتى حد المصادقة؛ التحقق الحي بمفتاح حقيقي بانتظار بيانات الاعتماد"
       ],
       [
        "Google · Gemini\nAF_VENDOR=google",
        "GEMINI_API_KEY",
        "واجهة Google الرسمية؛ يستخدم نقطة نهاية Google الرسمية المتوافقة مع OpenAI؛ تم التحقق من الوصول حتى حد المصادقة؛ التحقق الحي بمفتاح حقيقي بانتظار بيانات الاعتماد"
       ],
       [
        "xAI · Grok\nAF_VENDOR=xai",
        "XAI_API_KEY",
        "واجهة xAI الرسمية؛ تم التحقق من الوصول حتى حد المصادقة؛ التحقق الحي بمفتاح حقيقي بانتظار بيانات الاعتماد"
       ],
       [
        "Mistral AI\nAF_VENDOR=mistral",
        "MISTRAL_API_KEY",
        "واجهة Mistral AI الرسمية؛ تم التحقق من الوصول حتى حد المصادقة؛ التحقق الحي بمفتاح حقيقي بانتظار بيانات الاعتماد"
       ],
       [
        "Cohere · Command\nAF_VENDOR=cohere",
        "COHERE_API_KEY",
        "واجهة Cohere الرسمية؛ يستخدم واجهة التوافق الرسمية من Cohere (ليست الصيغة الأصلية /v2)؛ تم التحقق من الوصول حتى حد المصادقة؛ التحقق الحي بمفتاح حقيقي بانتظار بيانات الاعتماد"
       ],
       [
        "DeepSeek\nAF_VENDOR=deepseek",
        "DEEPSEEK_API_KEY",
        "واجهة DeepSeek الرسمية؛ تم التحقق من الوصول حتى حد المصادقة؛ التحقق الحي بمفتاح حقيقي بانتظار بيانات الاعتماد"
       ],
       [
        "Alibaba Cloud · Qwen\nAF_VENDOR=qwen",
        "DASHSCOPE_API_KEY",
        "Alibaba Cloud DashScope (Qwen)؛ تم التحقق من الوصول حتى حد المصادقة؛ التحقق الحي بمفتاح حقيقي بانتظار بيانات الاعتماد"
       ],
       [
        "Moonshot AI · Kimi\nAF_VENDOR=kimi",
        "MOONSHOT_API_KEY",
        "Moonshot (Kimi)؛ تم التحقق من الوصول حتى حد المصادقة؛ التحقق الحي بمفتاح حقيقي بانتظار بيانات الاعتماد"
       ],
       [
        "Zhipu AI · GLM\nAF_VENDOR=glm",
        "GLM_API_KEY",
        "Zhipu GLM؛ تم التحقق من الوصول حتى حد المصادقة؛ التحقق الحي بمفتاح حقيقي بانتظار بيانات الاعتماد"
       ],
       [
        "OpenRouter (aggregator)\nAF_VENDOR=openrouter",
        "OPENROUTER_API_KEY",
        "مجمّع OpenRouter؛ تم التحقق من الوصول حتى حد المصادقة؛ التحقق الحي بمفتاح حقيقي بانتظار بيانات الاعتماد"
       ],
       [
        "Ollama (local)\nAF_VENDOR=ollama",
        "OLLAMA_API_KEY",
        "Ollama محلي / شبكة محلية؛ يجب أن يكون AF_TRACK بقيمة local؛ المسار المحلي تم التحقق منه بمكالمات حقيقية؛ لا حاجة لمفتاح للتشغيل المحلي"
       ],
       [
        "BotWork (in-house)\nAF_VENDOR=ollama (نموذج داخلي)",
        "—",
        "نموذج داخلي مستضاف على مسار Ollama المحلي (GGUF)؛ لا نقطة نهاية ولا بيانات اعتماد منفصلة. إعداد مسبق — تم التحقق من مسار التسجيل"
       ]
      ]
     },
     "code": "AF_VENDOR=deepseek\nAF_MODEL=deepseek-chat\nAF_TRACK=chat\nDEEPSEEK_API_KEY=<your key>",
     "list": [
      "AF_TRACK هو مسار القناة: chat للموفرين السحابيين، local لـ Ollama. لا يجد المسار الخاطئ أي محول ويفشل التشغيل مع كتابة السبب.",
      "يسرد botwork.env.example المرفق كل متغيرات AF_* — املأه كما هو."
     ]
    },
    {
     "h": "استخدمه على الويب (API الخاص بك)",
     "body": [
      "إذا كنت لا تريد تثبيت بيئة التشغيل، فاستخدمه على الويب: افتح botswork.me لتصل إلى نافذة المحادثة، وسجّل الدخول بحساب Bot Work الخاص بك وابدأ. تُنفَّذ المهام بواسطة Bot Work التابع للمنصة: يمكنه قراءة الملفات التي ترفقها والعمل بالأدوات، والإجراءات عالية الخطورة ما تزال تُظهر أولًا بطاقة موافقة لتقرر أنت.",
      "محادثة الويب تعمل بـ API الذي توصله: احفظ إعداد مزود أو الصق مفتاحًا لمحادثة واحدة. بدون API الخاص بك لا إرسال؛ تعرض الصفحة التوصيل والمتجر."
     ],
     "list": [
      "تسجيل الدخول مطلوب: الزوّار غير المسجّلين لا يمكنهم سوى تصفّح الصفحات العامة — أما المحادثة ورفع الملفات وإنشاء الروبوتات فتحتاج إلى حساب.",
      "صل API قبل الإرسال؛ الاستخدام في بطاقة الحساب الجانبية والحلقة بجانب مربع النص.",
      "مساحة العمل تحفظ الملفات التي ترفعها والتي يحفظها المساعد، حدود كل ملف حسب الصفحة؛ عند الامتلاء نزّل اللازم ثم احذف لإفساح مكان.",
      "الملفات والبيانات على المنصة. إن أهمك ذلك، استخدم التشغيل المحلي: بياناتك لا تغادر جهازك.",
      "فشل الاتصال أو مفاتيح غير صالحة أو مساحة ممتلئة تُذكر بوضوح: لا تدهور صامت ولا فقدان ملفات."
     ]
    },
    {
     "h": "جولة في نافذة المحادثة",
     "body": [
      "صفحة المحادثة هي الواجهة الرئيسية لـ Bot Work، بالتخطيط نفسه على سطح المكتب والهاتف: على الهاتف يتحوّل الشريط الجانبي إلى درج يُفتح من الزر في الأعلى."
     ],
     "steps": [
      [
       "ثلاثة أزرار في الشريط العلوي",
       "على الطرف، زر الشريط الجانبي. وفي الوسط، صورة الروبوت الحالي واسمه — انقر عليه فتنزلق الصور الدائرية لروبوتاتك الأخرى، وانقر أيًّا منها للتبديل. والترس في الطرف الآخر يفتح الإعدادات."
      ],
      [
       "الشريط الجانبي",
       "في الأعلى قائمة الجلسات: تُعرض جلسات كل روبوتاتك معًا، وكل صف مُعلَّم بالروبوت الذي يخصّه؛ انقر واحدًا للانتقال إليه. وتحت القائمة صفوف الانتقال (الوثائق، المتجر، الإعدادات)."
      ],
      [
       "الحساب والاستخدام",
       "في أسفل الشريط الجانبي صورتك واسمك؛ البطاقة تحتهما تعرض حالة API ومدخل الاستخدام."
      ],
      [
       "شريط الإدخال",
       "شريط إدخال زجاجي شفاف: مشبك الورق في أحد طرفيه يرفق الملفات، والطائرة الورقية في الطرف الآخر تُرسل. يتدفق التقدّم إلى المحادثة أثناء عمل المساعد، والخطوات التي تحتاج إلى قرارك تتوقف وتنتظرك."
      ]
     ]
    },
    {
     "h": "تدفقات المهام الشائعة",
     "steps": [
      [
       "إرسال مهمة، والبت في الموافقات",
       "أنشئ جلسة في الواجهة، وصف المهمة، وستعمل. يتدفق التقدم مباشرة؛ ترفع الإجراءات عالية المخاطر (حذف الملفات، تشغيل الأوامر، …) بطاقة موافقة (مقاطعة) أولًا — لا يتم تنفيذ أي شيء ما لم تسمح به، ولا ينفّذ الرفض أو المهلة ذلك أبدًا."
      ],
      [
       "العمل مع المرفقات",
       "استخدم زر الإرفاق لرفع الملفات (10MB لكل ملف). يتم تجهيز الملفات في بيئة التشغيل والإشارة إليها بواسطة المعرف في المهمة؛ التنسيقات القابلة للبرمجة النصية مخصصة للتنزيل فقط ولا تُفتح أبدًا بشكل مضمّن في صفحة."
      ],
      [
       "دعه يتذكر",
       "تحتفظ بيئة التشغيل بطبقتين للذاكرة: كتل مقيمة ومخزن حقائق. يتم استخراج الحقائق الجديرة بالحفظ تلقائيًا ويمكن استدعاؤها عبر الجلسات؛ يمكنك فحص ما يتذكره في عرض الذاكرة."
      ],
      [
       "توسيعه بالإضافات",
       "تثبّت الإضافات من رابط أو حزمة محلية. يفحص التثبيت التوقيع أولًا: يتم رفض الموقّع خارج قائمة الثقة بشكل قاطع. بعد التثبيت، ما زلت تمنح الأذونات عنصرًا بعنصر وتفعّل الإضافة قبل أن تتمكن الجلسات من استدعائها."
      ]
     ]
    },
    {
     "h": "استكشاف الأخطاء وإصلاحها",
     "list": [
      "تجيب عمليات التشغيل 503 engine-unavailable: لم يتم تعيين AF_VENDOR / AF_MODEL بعد — عيّنهما وأعد تشغيل بيئة التشغيل.",
      "لا يمكن الوصول إلى Ollama: تأكد من أن Ollama يعمل محليًا (127.0.0.1:11434 بشكل افتراضي) وAF_TRACK=local؛ استخدم AF_OLLAMA_BASE لعنوان مختلف.",
      "ماذا لو لم يرد أحد على بطاقة موافقة: بعد 120 ثانية بشكل افتراضي يتم حلها كمهلة وتفشل مغلقة — لا تعلق المهمة إلى الأبد أبدًا. اضبطها بواسطة AF_APPROVAL_TIMEOUT_MS."
     ]
    }
   ]
  },
  "quota": {
   "t": "الحصة والاستخدام · Bot Work",
   "h": "الحصة والاستخدام",
   "sub": "لم يعد Bot Work يقدم نماذج مستضافة أو اشتراكات: المحادثة تعمل بـ API الخاص بك، والمتجر باقٍ. تشرح هذه الصفحة من يفرض ماذا وأين الاستخدام.",
   "blocks": [
    {
     "h": "من يفرض ماذا",
     "body": [
      "المحادثة والأدوات تستخدمان API الذي توصله (BYOK). مزودك يفرض عليك وفق قواعده؛ Bot Work لا يفرض رسوم نماذج، ولا أرصدة ولا حصص خطط.",
      "بدون توصيل API الخاص بك لا يمكنك الإرسال: تطلب الصفحة التوصيل ولا تنتقل أبدًا بصمت إلى نموذج المنصة. احفظ API في الإعدادات أو اشترِ واحدًا من المتجر وصله كما يصف المنتج."
     ]
    },
    {
     "h": "النماذج والحدود",
     "list": [
      "النماذج المتاحة تعتمد على مزودك والنموذج المختار؛ Bot Work لا يحد النماذج حسب المستوى.",
      "عمق التفكير والأدوات والموصلات تتبع إعدادات المساعد الحالي، بلا علاقة بالخطط.",
      "حدود المزود أو رصيد منخفض أو مفتاح غير صالح توقف التشغيل مع ذكر السبب، دون تغيير صامت للنموذج.",
      "يظهر الاستخدام في الحلقة بجانب مربع النص وفي الصفحة الكاملة، كإدخال/إخراج API الخاص بك.",
      "منتجات المتجر والإضافات وشحن المحفظة رسوم منصة، منفصلة عن تكلفة النموذج."
     ]
    },
    {
     "h": "أين تطلع على الاستخدام",
     "body": [
      "بعد تسجيل الدخول، تظهر بطاقة الحساب أسفل الشريط الجانبي ومدخل الاستخدام حالة API؛ والصفحة الكاملة تعرض الإدخال/الإخراج لكل محادثة والمجموع."
     ],
     "list": [
      "المزود والنموذج المتصلان",
      "استخدام إدخال / إخراج هذه المحادثة",
      "رصيد المحفظة وطلبات المتجر"
     ]
    },
    {
     "h": "إذا لم يتصل أو بدا الاستخدام خاطئًا",
     "list": [
      "تحقق من المفتاح واسم النموذج والعنوان، واحفظ مجددًا لإعادة التحقق.",
      "أكد الرصيد والحدود وتوفر النموذج لدى مزودك.",
      "في شبكة مقيدة قد لا يفتح العنوان؛ أعد المحاولة على شبكة أخرى، مسودتك محفوظة."
     ]
    }
   ]
  },
  "dev": {
   "t": "مستندات المطور · مستندات Bot Work",
   "h": "مستندات المطور",
   "sub": "شكل الإطار ونقاط التوسيع الخاصة به. توجد ملاحظات تنفيذ أعمق في docs/ بمستودع الإطار.",
   "blocks": [
    {
     "h": "البنية في لمحة",
     "list": [
      "النواة: تجميع المضيف + EventLog. يصل كل تغيير في الحالة إلى السجل؛ يمكن إعادة بناء حالة الجلسة منه — وهو أساس إعادة التشغيل عند إعادة الاتصال والاسترداد بعد الأعطال.",
      "البوابة: المخرج الوحيد لاستدعاءات النموذج — التوجيه، ونسبة الفوترة، وسلسلة تحويل عند الفشل (عند تعطل موفر واحد، يتحول التشغيل داخل الجولة، بشكل مرئي).",
      "الوصول: اثنا عشر محول موفر خلف شكل واحد؛ يتم امتصاص خصوصيات بروتوكول كل موفر (أشكال البث، ورموز الأخطاء، ادعاءات القدرة) بواسطة محوله. يقوم تجميع البث بتحديد الاستدعاءات بواسطة معرف استدعاء الموفر.",
      "البروتوكول: خادم بروتوكول HTTP + SSE يترجم أحداث النواة إلى مفردات حدث متوافقة مع AG-UI، بالإضافة إلى نقاط نهاية الجلسة / التشغيل / المقاطعة / الحالة (راجع مرجع API).",
      "الأدوات: مصنفة حسب المخاطر؛ يجب أن تمر الإجراءات عالية المخاطر بمقاطعة موافقة قبل التنفيذ.",
      "الذاكرة: كتل مقيمة + مخزن حقائق؛ يستدعي الاستخراج والدمج نموذجًا صغيرًا عبر البوابة، وتستخدم التضمينات Ollama المحلي (اختياري).",
      "الإضافات: ثقة التوقيع + دورة حياة المنح؛ أسرار الإضافات يحتفظ بها المضيف — ترى الإضافات الأسماء، ولا ترى القيم أبدًا.",
      "بيئة الاختبار والمتصفح: بيئة تنفيذ مقيدة ووجه متصفح مع عارض؛ بيانات الاعتماد موجودة في خزنة ولا تُكتب أبدًا على القرص من جانب الإطار."
     ]
    },
    {
     "h": "أحداث البروتوكول",
     "body": [
      "غلاف الحدث ثابت: { v: 1, seq, sessionId, runId?, timestamp, type }. يزداد seq بشكل رتيب داخل الجلسة ويثبّت إعادة التشغيل عند إعادة الاتصال. النقل هو SSE: يُكتب كل حدث على شكل id: <seq> وevent: <type> وdata: <envelope JSON>. أعد الاتصال باستخدام ترويسة Last-Event-ID (أو ?fromSeq=) لإعادة تشغيل الفجوة، ثم انتقل إلى البث المباشر؛ تبدأ الاتصالات بدون معلمة إعادة التشغيل من لقطة. تُكتب سطر تعليق نبض كل 15 ثانية. يتم رفض أنواع الأحداث غير المعروفة أو إصدارات البروتوكول غير المدعومة بصوت عالٍ، ولا يتم تشويهها بصمت أبدًا."
     ],
     "table": {
      "head": [
       "الحدث",
       "المعنى"
      ],
      "rows": [
       [
        "RUN_STARTED / RUN_FINISHED / RUN_ERROR",
        "يبدأ تشغيل مهمة، أو ينتهي، أو يفشل"
       ],
       [
        "STEP_STARTED / STEP_FINISHED",
        "حدود خطوة واحدة (أداة أو استدلال)"
       ],
       [
        "TEXT_MESSAGE_START / CONTENT / END",
        "المراحل الثلاث لنص المساعد المتدفق"
       ],
       [
        "REASONING_MESSAGE_*",
        "المراحل الثلاث لمحتوى الاستدلال المتدفق"
       ],
       [
        "TOOL_CALL_START / ARGS / END / RESULT",
        "بداية استدعاء أداة، ووسائطه، ونهايته، ونتيجته"
       ],
       [
        "STATE_SNAPSHOT / STATE_DELTA",
        "لقطة كاملة للحالة المشتركة والفروقات (JSON Merge Patch)"
       ],
       [
        "MESSAGES_SNAPSHOT",
        "لقطة لقائمة الرسائل"
       ],
       [
        "INTERRUPT_OPENED / INTERRUPT_RESOLVED",
        "تُفتح مقاطعة (موافقة، …) ويتم البت فيها"
       ],
       [
        "ACTIVITY_SNAPSHOT / ACTIVITY_DELTA",
        "لقطة البطاقة المباشرة للمتصفح والفروقات"
       ]
      ]
     }
    },
    {
     "h": "المقاطعات والموافقات",
     "body": [
      "تتشارك الموافقات ومطالبات تسجيل الدخول والتأكيدات الحساسة وعمليات الاستيلاء على المتصفح في قناة مقاطعة/استئناف واحدة (الأنواع: approval / login / sensitive-confirm / takeover). عندما تُفتح مقاطعة، يتوقف التشغيل داخل العملية في انتظار قرار. تُقدَّم القرارات عبر POST /api/interrupts/:id/resume مع decision بقيمة approve / reject / edit (يلزم editedArgs) / confirm / cancel، اختياريًا مع userSummary لما فعله الإنسان؛ يعود الاستئناف إلى نفس التشغيل. إذا لم يبت أحد قبل الموعد النهائي، يتم حلها كمهلة وتفشل مغلقة — لا يتم اعتماد أي شيء افتراضيًا أبدًا."
     ]
    },
    {
     "h": "تطوير الإضافات",
     "list": [
      "ثلاثة مسارات للتثبيت: بواسطة رابط (url)، بواسطة مسار محلي (path)، أو حزمة مضمّنة (bundle)، كلها عبر POST /api/plugins/install.",
      "ثقة التوقيع هي بوابة صلبة: يجب أن تكون المفتاح العام للموقّع في AF_PLUGIN_TRUSTED_KEYS (JSON: signer → Ed25519 public key PEM). ترفض القائمة الفارغة الافتراضية كل تثبيت؛ لا يوجد مفتاح إيقاف.",
      "دورة الحياة: install → grant (عنصرًا بعنصر؛ يُرجع شكل grants المشوّه 400) → enable / disable → deprecate؛ تمر التحديثات المعلّقة عبر المراجعة، ثم التحديث باستخدام {accept}؛ تُكتب إعدادات بيئة التشغيل عبر PUT settings.",
      "لا ترى الإضافات أبدًا قيم أسرار المضيف: تُحقن الأسرار في المضيف على شكل AF_PLUGIN_SECRET_<NAME>؛ تشير إليها الإضافات بالاسم ويستدعيها المضيف نيابة عنها."
     ]
    },
    {
     "h": "تطوير المهارات",
     "body": [
      "المهارة هي أصل موجه نظام ذو إصدار: نص إجراء، بمجرد تفعيله لبوت، ينضم تلقائيًا إلى تجميع موجه النظام لكل جولة. ترتيب التجميع ثابت: baseline → memory → skills → intent note — المهارات هي إجراء دائم وتأتي قبل ملاحظات الجولة المؤقتة. لا يحظر موفر مهارة فاشل التشغيل أبدًا (تستمر الجولة بدون نص المهارة)."
     ]
    },
    {
     "h": "النماذج المحلية",
     "list": [
      "يعمل محول Ollama على المسار المحلي (AF_TRACK=local). تُقرأ قدرات النموذج (دعم الأدوات، طول السياق، …) مرة أخرى من نقطة نهاية show الخاصة بـ Ollama وتُقاس، لا تُخمّن — يُحكم على النموذج الذي يكون قالبه للإكمال فقط بأنه غير مناسب لمهام الأدوات، مع ذكر السبب.",
      "إدارة السحب: رحلة واحدة (سحب واحد في كل مرة)، والتقدم قابل للاستعلام، ويتم إبطال ذاكرة التخزين المؤقت للقدرة بمجرد انتهاء السحب. لا يمكن اختيار نموذج غير مثبّت.",
      "تضمينات المتجهات: تُفعّل فقط عند تعيين كل من AF_EMBED_MODEL وAF_EMBED_DIM؛ يعمل الاستدعاء الدلالي في الذاكرة معهما. بدونهما تسير الذاكرة في المسار الحرفي فقط — لا تدّعي أبدًا أنها تقوم ببحث دلالي."
     ]
    },
    {
     "h": "انضباط كتابة الحالة",
     "body": [
      "يمكن للعملاء كتابة حالة الجلسة بشكل تنبؤي فقط: POST /api/sessions/:id/state مع مصفوفة JSON Patch (اختياريًا baseSeq لتحديد التسلسل الذي تستند إليه). يطبّق الخادم التصحيح تجريبيًا على نسخة من الحالة الموثوقة؛ يتم رفض المسار المفقود أو التصحيح خارج النطاق أو الشكل المشوّه بـ 409، ويُكتب الرفض في سجل التدقيق، وتُبث اللقطة الموثوقة حتى يتمكن العميل من التراجع. لا يحتاج العملاء أبدًا إلى — ويجب ألا — يطوّروا حالة الخادم مباشرة."
     ]
    }
   ]
  },
  "apiref": {
   "t": "مرجع API · مستندات Bot Work",
   "h": "مرجع API",
   "sub": "خادم بروتوكول بيئة تشغيل BotWork، تم التحقق منه نقطة نهاية بنقطة نهاية مقابل التنفيذ (src/protocol/server.ts في الإطار).",
   "base": [
    "عنوان URL الأساسي: عنوان بيئة التشغيل الخاصة بك، http://127.0.0.1:8787 بشكل افتراضي (يغيّره AF_HOST / AF_PORT). الطلبات والردود هي JSON (باستثناء تدفق الأحداث وتنزيلات الملفات)؛ تستخدم الأخطاء الشكل { error, message? } أو { error, issues? }.",
    "المصادقة: لا تحتوي API البروتوكول في الإصدار الحالي على مصادقة رمز مدمجة؛ يتم تثبيت هوية المتصل بواسطة تجميع المضيف. وهي مصممة ليتم الوصول إليها على loopback أو شبكة محلية موثوقة فقط. توجد مفاتيح API للموفر فقط في بيئة عملية بيئة التشغيل ولا تنتقل أبدًا عبر هذه الـ API. إذا كنت بحاجة إلى الوصول عبر الشبكة، ضع وكيلًا عكسيًا مصادقًا عليه خاصًا بك في المقدمة — لا تعرّض المنفذ مباشرة للإنترنت."
   ],
   "groups": [
    {
     "h": "الصحة والجلسات",
     "rows": [
      [
       "GET",
       "/api/health",
       "فحص الحيوية. يُرجع { status: \"ok\", protocol: 1, sessions: <current session count> }."
      ],
      [
       "GET",
       "/api/sessions",
       "جميع ملخصات الجلسات: { sessions: [{ id, status, runStatus?, summary?, messageCount, toolCallCount, updatedAt }] }."
      ],
      [
       "POST",
       "/api/sessions",
       "إنشاء جلسة. قد يحمل النص { id } لاختيار المعرف (وإلا يتم إنشاؤه من الخادم). يُرجع 201 { id }؛ يُرجع المعرف المشوّه 400 invalid-session-id."
      ]
     ]
    },
    {
     "h": "عمليات التشغيل والأحداث",
     "rows": [
      [
       "POST",
       "/api/sessions/:id/runs",
       "بدء تشغيل. النص { task (required), taskKind: \"general\" | \"coding\" (default general), clientMsgId? }. يُرجع 202 { sessionId, accepted: true }. تُرجع الجلسة التي لديها تشغيل جارٍ 409 run-active؛ عدم تهيئة محرك نموذج يُرجع 503 engine-unavailable؛ المهمة الفارغة تُرجع 400 task-required. مع clientMsgId (≤256 حرفًا) يكون الإرسال متطابق النتيجة لكل (session, key): يُرجع التكرار 202 { deduplicated: true, state } ولا يبدأ تشغيلًا ثانيًا أبدًا — المفتاح يعني إرسالًا واحدًا، لا تعيد استخدام المفاتيح لمهام جديدة."
      ],
      [
       "GET",
       "/api/sessions/:id/events",
       "تدفق أحداث SSE. تنسيق السلك: id: <seq> / event: <type> / data: <envelope JSON>. أرسل Last-Event-ID (أو ?fromSeq=) لإعادة تشغيل الفجوة؛ بدونه تُرسل لقطة أولًا. سطور تعليق نبض كل 15s. الغلاف ومفردات الحدث: راجع «أحداث البروتوكول» في مستندات المطور."
      ],
      [
       "GET",
       "/api/sessions/:id/state",
       "قراءة حالة الجلسة المشتركة الكاملة: { state }."
      ],
      [
       "POST",
       "/api/sessions/:id/state",
       "كتابة حالة تنبؤية. النص { patch: [JSON Patch ops], baseSeq? }. النجاح: 200 { accepted: true }. الرفض: 409 { error: \"state-write-rejected\", reason, path } بالإضافة إلى بث لقطة موثوقة؛ النص المشوّه: 400 invalid-state-write."
      ]
     ]
    },
    {
     "h": "المقاطعات (الموافقات)",
     "rows": [
      [
       "POST",
       "/api/interrupts/:id/resume",
       "تقديم قرار. النص { decision: \"approve\" | \"reject\" | \"edit\" | \"confirm\" | \"cancel\", reason?, editedArgs? (required when decision=edit), userSummary?, approver? }. النجاح: 200 { resolution }. المشوّه: 400 invalid-resume؛ تعارض الحالة: 409. يتم حل قرارات المهلة من قبل الخادم نفسه — لا حاجة لاستدعاء."
      ]
     ]
    },
    {
     "h": "الكتالوج والإضافات",
     "rows": [
      [
       "GET",
       "/api/catalog",
       "كتالوج مكونات واجهة المستخدم التوليدية: { components: [...] } (تستخدمه أداة العرض والعملاء الذين يرسمون البطاقات)."
      ],
      [
       "GET",
       "/api/plugins",
       "الإضافات المثبتة: { plugins: [plugin view] }. يحمل عرض الإضافة id وname وversion وstate وtrustTier وsigner وmanifestHash وdescription وmanifest وgrants وsettings وsource والمزيد."
      ],
      [
       "POST",
       "/api/plugins/install",
       "تثبيت إضافة. النص هو واحد من { url } (بواسطة رابط) / { path } (محلي) / { bundle } (مضمّن). النجاح: 200 { plugin }. فشل التحقق: 422 { error, message, issues? }. عدم إعطاء أي من الثلاثة: 400 install-source-required. يتم رفض الموقّع خارج قائمة الثقة (فشل مغلق)."
      ],
      [
       "GET",
       "/api/plugins/:id",
       "عرض إضافة واحدة؛ الإضافة المفقودة: 404 plugin-not-found."
      ],
      [
       "DELETE",
       "/api/plugins/:id",
       "إلغاء التثبيت؛ يُرجع عرض الإضافة بعد إلغاء التثبيت."
      ],
      [
       "POST",
       "/api/plugins/:id/grant",
       "منح الأذونات عنصرًا بعنصر. النص { grants } (المفقود: 400 grants-required؛ الشكل المشوّه: 400)."
      ],
      [
       "POST",
       "/api/plugins/:id/enable",
       "تفعيل الإضافة."
      ],
      [
       "POST",
       "/api/plugins/:id/disable",
       "تعطيل الإضافة."
      ],
      [
       "POST",
       "/api/plugins/:id/deprecate",
       "وضع علامة مهمل."
      ],
      [
       "POST",
       "/api/plugins/:id/review",
       "مراجعة تحديث معلّق."
      ],
      [
       "POST",
       "/api/plugins/:id/update",
       "البت في تحديث. النص { accept: true | false }."
      ],
      [
       "PUT",
       "/api/plugins/:id/settings",
       "كتابة إعدادات الإضافة. النص { values: {...} } (أو كائن الإعدادات مباشرة)."
      ]
     ]
    },
    {
     "h": "الذاكرة (وجه للقراءة فقط)",
     "rows": [
      [
       "GET",
       "/api/memory/status?botId=",
       "حالة الذاكرة وأعدادها: { botId, status, counts }. قيمة botId الافتراضية هي البوت الافتراضي للتجميع."
      ],
      [
       "GET",
       "/api/memory/blocks?botId=",
       "كتل الذاكرة المقيمة: { botId, blocks: [{ label, description, value, chars, limit, resident, updatedAt }] }."
      ],
      [
       "GET",
       "/api/memory/facts?botId=&at=",
       "الحالة الحالية لمخزن الحقائق: { botId, facts: [{ id, subject, predicate, object, validFrom, validTo, supersededBy, invalidatedReason, mergedFrom }], historyCount }. مع at (طابع زمني بالمللي ثانية) يُرجع الحقائق كما كانت في تلك اللحظة ويعكس at في الرد."
      ]
     ]
    },
    {
     "h": "الرفوعات والمتصفح",
     "rows": [
      [
       "POST",
       "/api/uploads",
       "تجهيز ملف واحد. النص هو بايتات الملف الخام (ليس نموذجًا)؛ يسافر اسم الملف في ترويسة x-file-name (مشفّر بـ URL) ويصبح Content-Type هو mime. الحد هو 10MB لكل ملف؛ عند تجاوزه: 413 upload-too-large. النجاح: 201 { uploadId, name, size, mime, classification }."
      ],
      [
       "GET",
       "/api/uploads/:id",
       "قراءة ملف مجهّز مرة أخرى ضمن ربط تجهيزه. تُخدم الصور والنصوص القابلة للقراءة بشكل مضمّن؛ كل شيء آخر (التنسيقات النشطة، والتنفيذيات) يُفرض كتنزيل مرفق مع nosniff. عدم تطابق الربط والمعرف المفقود يُرجعان نفس 404 upload-not-found."
      ],
      [
       "GET",
       "/api/viewer/ws",
       "نقطة نهاية ترقية WebSocket لبطاقة المتصفح المباشرة (تدفق الإطارات والتفاوض على الاستيلاء)؛ متاحة فقط عند تجميع وجه المتصفح — تحصل طلبات HTTP العادية على 501."
      ],
      [
       "GET",
       "/",
       "صفحة غلاف PWA (واجهة الويب الخاصة ببيئة التشغيل)."
      ]
     ]
    }
   ],
   "note": "تسرد هذه الصفحة فقط نقاط النهاية الموجودة في الإصدار الحالي لخادم البروتوكول. تجيب الوجوه غير المجمّعة (الإضافات / الذاكرة / الرفوعات / المتصفح) بـ 404 not-found على مساراتها — هذا سلوك متوقع.",
   "byok": {
    "h": "استخدم API الخاص بك",
    "body": [
     "المحادثة تعمل بـ API الخاص بك: احفظ إعدادًا (مزود، نموذج، عنوان ومفتاح) في «My API» بمركز الحساب وكل روبوتاتك تستخدمه، أو الصق مفتاحًا لمحادثة واحدة.",
     "ترتيب المفاتيح ثابت: أولًا الملصق في محادثة، ثم «My API» المحفوظة. بدون مفتاح قابل للاستخدام لا إرسال، ولا انتقال صامت لنموذج منصة أبدًا؛ المفتاح المرفوض يوقف التشغيل بخطئه."
    ],
    "list": [
     "الحفظ يتحقق أولًا: يُجرَّب الإعداد لدى الموفّر قبل تخزين أي شيء. فإذا فشل، لا يُحفظ أي شيء ويُذكر السبب بوضوح — العنوان غير صالح أو غير آمن، أو رُفض المفتاح، أو النموذج ليس في قائمة الموفّر، أو تعذّر الوصول إلى الموفّر.",
     "هناك 12 خيارًا: نقاط الاتصال الرسمية لـ 11 موفّرًا، إضافة إلى نقطة اتصال مخصصة واحدة (أي عنوان API متوافق). وOllama الذي يعمل على جهازك ليس في القائمة — فهو يعيش على جهازك، حيث لا يستطيع هذا الموقع الوصول إليه.",
     "مفتاحك يُستخدم فقط ولا يُعرض أبدًا: بعد الحفظ، لا تُظهر الصفحات سوى قناع وآخر 4 أحرف، ولا يظهر المفتاح الكامل في أي صفحة أو أي سجل.",
     "لتغيير النموذج أو الموفّر، يمكنك ترك حقل المفتاح فارغًا: الفراغ يعني «الاحتفاظ بالمفتاح المحفوظ بالفعل»، ويُتحقق منه مرة أخرى قبل تخزين التغيير.",
     "«تعطيل وحذف المفتاح» يحذف الإعداد والمفتاح معًا؛ أعد توصيل API للإرسال مجددًا. لا حالة معطلة لكن محفوظة."
    ]
   }
  }
 },
 "hi": {
  "metaT": "दस्तावेज़ · Bot Work",
  "h": "Bot Work दस्तावेज़",
  "sub": "उपयोगकर्ता मार्गदर्शिका, डेवलपर दस्तावेज़ और API संदर्भ। सीधे वेब पर शुरू करें, या उपयोगकर्ता मार्गदर्शिका के साथ रनटाइम को अपनी मशीन पर स्थापित करें — फिर ज़रूरत के अनुसार और गहराई में जाएँ।",
  "cols": [
   [
    "उपयोगकर्ता मार्गदर्शिका",
    "इंस्टॉल करें, एक प्रदाता कॉन्फ़िगर करें, अपना पहला कार्य चलाएँ। हर उपयोगकर्ता के लिए।",
    "/guide"
   ],
   [
    "डेवलपर दस्तावेज़",
    "आर्किटेक्चर, प्रोटोकॉल इवेंट, प्लगिन और स्किल विकास, स्थानीय मॉडल। फ़्रेमवर्क का विस्तार करने वालों के लिए।",
    "/dev"
   ],
   [
    "API संदर्भ",
    "BotWork रनटाइम (प्रोटोकॉल सर्वर) HTTP + SSE API, पैरामीटर और आकारों के साथ एंडपॉइंट दर एंडपॉइंट।",
    "/api"
   ],
   [
    "आपकी अपनी API और उपयोग",
    "अपनी API कैसे जोड़ें, उपयोग कहाँ देखें, और स्टोर व वॉलेट कैसे काम करते हैं।",
    "/quota"
   ]
  ],
  "quickT": "त्वरित शुरुआत (3 चरण)",
  "quick": [
   [
    "डाउनलोड और इंस्टॉल करें",
    "डाउनलोड पेज पर अपने प्लेटफ़ॉर्म के लिए “फ़्रेमवर्क पैकेज” लाइन चुनें; अनपैक करने से पहले प्रकाशित SHA-256 सत्यापित करें।"
   ],
   [
    "एक मॉडल कॉन्फ़िगर करें",
    "रनटाइम प्रक्रिया के लिए AF_VENDOR, AF_MODEL और प्रदाता की API key सेट करें (मार्गदर्शिका में “Configure a provider” देखें)। स्थानीय Ollama को किसी key की आवश्यकता नहीं है।"
   ],
   [
    "UI खोलें और एक कार्य भेजें",
    "रनटाइम डिफ़ॉल्ट रूप से 127.0.0.1:8787 पर अपना UI और API प्रदान करता है; सत्र बनाने, कार्य भेजने और अनुमोदन कार्डों पर निर्णय लेने के लिए इसे खोलें।"
   ]
  ],
  "navHere": "यह पेज",
  "guide": {
   "t": "उपयोगकर्ता मार्गदर्शिका · Bot Work दस्तावेज़",
   "h": "उपयोगकर्ता मार्गदर्शिका",
   "sub": "इंस्टॉल से लेकर आपके पहले पूर्ण कार्य तक।",
   "blocks": [
    {
     "h": "तीन चरणों में इंस्टॉल करें",
     "steps": [
      [
       "डाउनलोड करें",
       "डाउनलोड पेज पर, अपने प्लेटफ़ॉर्म के लिए फ़्रेमवर्क पैकेज चुनें। नोड चलाने वाले स्वयंसेवक इसके बजाय “नोड पैकेज (स्वयंसेवक)” लाइन चुनते हैं — दोनों लाइनें अलग-अलग सूचीबद्ध और सत्यापित की जाती हैं।"
      ],
      [
       "सत्यापित करें",
       "रिलीज़ मैनिफ़ेस्ट के SHA-256 को अपनी फ़ाइल से मिलाएँ; हस्ताक्षर जाँच इंस्टॉलर में स्वचालित रूप से चलती है। मेल न खाने पर इंस्टॉल न करें।"
      ],
      [
       "इंस्टॉल और पेयर करें",
       "इंस्टॉलर चलाएँ और डिवाइस को अपने Bot Work अकाउंट से पेयर करें। इसके बाद डिवाइस आपके अकाउंट के अंतर्गत प्रबंधित होता है और अकाउंट केंद्र → साइन-इन किए गए डिवाइस में कभी भी रद्द किया जा सकता है।"
      ]
     ]
    },
    {
     "h": "रनटाइम शुरू करें",
     "body": [
      "क्लाइंट में रनटाइम अंतर्निहित आता है। मैनुअल रूप (सर्वर, या अनपैक किया गया botwork.zip) के लिए, प्रोटोकॉल सर्वर को प्रक्रिया गार्ड के अंतर्गत चलाएँ:"
     ],
     "code": "pm2 start dist/src/server-main.js --name botwork\n# या सेवा के रूप में साथ आए CLI के साथ: node dist/src/runtime/entry.js install && node dist/src/runtime/entry.js start",
     "list": [
      "यह डिफ़ॉल्ट रूप से 127.0.0.1:8787 पर सुनता है (AF_HOST / AF_PORT इसे बदलते हैं); ब्राउज़र में वह पता खोलने से आपको PWA UI मिलता है।",
      "कोई मॉडल कॉन्फ़िगर न होने पर भी सेवा शुरू हो जाती है, लेकिन रन 503 के साथ स्पष्ट engine-unavailable जवाब देते हैं — पहले एक प्रदाता कॉन्फ़िगर करें (अगला अनुभाग)।",
      "सब कुछ आपकी मशीन पर रहता है: AF_DATA_DIR (डिफ़ॉल्ट ./data) इवेंट लॉग और मेमोरी रखता है; AF_WORKSPACE (डिफ़ॉल्ट ./workspace) कार्य वर्कस्पेस है।"
     ]
    },
    {
     "h": "एक प्रदाता कॉन्फ़िगर करें",
     "body": [
      "रनटाइम पर्यावरण चरों के माध्यम से एक प्रदाता और एक मॉडल चुनता है। उन्हें बदलने के बाद प्रक्रिया पुनरारंभ करें। प्रदाता की API key केवल रनटाइम प्रक्रिया के पर्यावरण में जाती है — यह कभी किसी वेब पेज या API से नहीं गुज़रती। प्रदाता निर्देशिका में अब 13 पंक्तियाँ हैं: 12 प्रदाता और एक BotWork आंतरिक पंक्ति। प्रत्येक क्लाउड प्रदाता का endpoint और protocol प्रमाणीकरण सीमा तक probe से सत्यापित है — उपयोग के लिए असली key डालें (असली key से live सत्यापन क्रेडेंशियल आने पर प्रदाता-दर-प्रदाता आगे बढ़ेगा); स्थानीय Ollama ट्रैक असली calls से पहले ही सत्यापित है:"
     ],
     "table": {
      "head": [
       "प्रदाता",
       "क्रेडेंशियल पर्यावरण चर",
       "टिप्पणियाँ"
      ],
      "rows": [
       [
        "OpenAI\nAF_VENDOR=openai",
        "OPENAI_API_KEY",
        "OpenAI आधिकारिक API; प्रमाणीकरण सीमा तक पहुँच सत्यापित; असली key से live जाँच क्रेडेंशियल की प्रतीक्षा में"
       ],
       [
        "Anthropic · Claude\nAF_VENDOR=anthropic",
        "ANTHROPIC_API_KEY",
        "Anthropic आधिकारिक API; नेटिव Messages API (कोई compatibility layer नहीं); प्रमाणीकरण सीमा तक पहुँच सत्यापित; असली key से live जाँच क्रेडेंशियल की प्रतीक्षा में"
       ],
       [
        "Google · Gemini\nAF_VENDOR=google",
        "GEMINI_API_KEY",
        "Google आधिकारिक API; Google का आधिकारिक OpenAI-compatible endpoint उपयोग करता है; प्रमाणीकरण सीमा तक पहुँच सत्यापित; असली key से live जाँच क्रेडेंशियल की प्रतीक्षा में"
       ],
       [
        "xAI · Grok\nAF_VENDOR=xai",
        "XAI_API_KEY",
        "xAI आधिकारिक API; प्रमाणीकरण सीमा तक पहुँच सत्यापित; असली key से live जाँच क्रेडेंशियल की प्रतीक्षा में"
       ],
       [
        "Mistral AI\nAF_VENDOR=mistral",
        "MISTRAL_API_KEY",
        "Mistral AI आधिकारिक API; प्रमाणीकरण सीमा तक पहुँच सत्यापित; असली key से live जाँच क्रेडेंशियल की प्रतीक्षा में"
       ],
       [
        "Cohere · Command\nAF_VENDOR=cohere",
        "COHERE_API_KEY",
        "Cohere आधिकारिक API; Cohere की आधिकारिक compatibility API उपयोग करता है (नेटिव /v2 आकार नहीं); प्रमाणीकरण सीमा तक पहुँच सत्यापित; असली key से live जाँच क्रेडेंशियल की प्रतीक्षा में"
       ],
       [
        "DeepSeek\nAF_VENDOR=deepseek",
        "DEEPSEEK_API_KEY",
        "DeepSeek आधिकारिक API; प्रमाणीकरण सीमा तक पहुँच सत्यापित; असली key से live जाँच क्रेडेंशियल की प्रतीक्षा में"
       ],
       [
        "Alibaba Cloud · Qwen\nAF_VENDOR=qwen",
        "DASHSCOPE_API_KEY",
        "Alibaba Cloud DashScope (Qwen); प्रमाणीकरण सीमा तक पहुँच सत्यापित; असली key से live जाँच क्रेडेंशियल की प्रतीक्षा में"
       ],
       [
        "Moonshot AI · Kimi\nAF_VENDOR=kimi",
        "MOONSHOT_API_KEY",
        "Moonshot (Kimi); प्रमाणीकरण सीमा तक पहुँच सत्यापित; असली key से live जाँच क्रेडेंशियल की प्रतीक्षा में"
       ],
       [
        "Zhipu AI · GLM\nAF_VENDOR=glm",
        "GLM_API_KEY",
        "Zhipu GLM; प्रमाणीकरण सीमा तक पहुँच सत्यापित; असली key से live जाँच क्रेडेंशियल की प्रतीक्षा में"
       ],
       [
        "OpenRouter (aggregator)\nAF_VENDOR=openrouter",
        "OPENROUTER_API_KEY",
        "OpenRouter एग्रीगेटर; प्रमाणीकरण सीमा तक पहुँच सत्यापित; असली key से live जाँच क्रेडेंशियल की प्रतीक्षा में"
       ],
       [
        "Ollama (local)\nAF_VENDOR=ollama",
        "OLLAMA_API_KEY",
        "स्थानीय / LAN Ollama; AF_TRACK local होना चाहिए; स्थानीय ट्रैक असली calls से सत्यापित; स्थानीय उपयोग के लिए key आवश्यक नहीं"
       ],
       [
        "BotWork (in-house)\nAF_VENDOR=ollama (आंतरिक मॉडल)",
        "—",
        "आंतरिक मॉडल स्थानीय Ollama ट्रैक पर होस्ट (GGUF); कोई अलग endpoint या क्रेडेंशियल नहीं। प्रीसेट — पंजीकरण पथ सत्यापित"
       ]
      ]
     },
     "code": "AF_VENDOR=deepseek\nAF_MODEL=deepseek-chat\nAF_TRACK=chat\nDEEPSEEK_API_KEY=<your key>",
     "list": [
      "AF_TRACK चैनल ट्रैक है: क्लाउड विक्रेताओं के लिए chat, Ollama के लिए local। गलत ट्रैक पर कोई एडाप्टर नहीं मिलता और रन कारण लिखकर विफल हो जाता है।",
      "साथ में आई botwork.env.example सभी AF_* चरों को सूचीबद्ध करती है — इसे वैसे ही भरें।"
     ]
    },
    {
     "h": "वेब पर उपयोग करें (अपनी API)",
     "body": [
      "यदि आप रनटाइम स्थापित नहीं करना चाहते, तो इसे वेब पर उपयोग करें: botswork.me खोलें और आप वार्तालाप विंडो में पहुँच जाएँगे — अपने Bot Work खाते से साइन इन करें और शुरू करें। कार्य प्लेटफ़ॉर्म के Bot Work द्वारा चलाए जाते हैं: यह आपकी संलग्न फ़ाइलें पढ़ सकता है और टूल के साथ काम कर सकता है, और उच्च-जोखिम वाली क्रियाओं पर पहले अनुमोदन कार्ड आता है ताकि निर्णय आप करें।",
      "वेब चैट आपके जोड़े API से चलती है: प्रदाता कॉन्फ़िगरेशन सहेजें या एक बातचीत के लिए कुंजी चिपकाएँ। अपनी API बिना भेज नहीं सकते; पृष्ठ जोड़ने और स्टोर प्रवेश देता है।"
     ],
     "list": [
      "साइन-इन आवश्यक है: साइन आउट किए हुए आगंतुक केवल सार्वजनिक पृष्ठ देख सकते हैं — चैट, अपलोड और बॉट बनाने के लिए खाता चाहिए।",
      "भेजने से पहले अपनी API जोड़ें; उपयोग साइडबार खाता कार्ड और टेक्स्ट बॉक्स पास रिंग में है।",
      "कार्यक्षेत्र आपके अपलोड और सहायक द्वारा सहेजी फ़ाइलें रखता है, प्रति फ़ाइल सीमा पृष्ठ अनुसार; भर जाए तो ज़रूरी डाउनलोड कर हटाएँ।",
      "फ़ाइलें और डेटा प्लेटफ़ॉर्म पर हैं। चिंता हो तो स्थानीय रनटाइम उपयोग करें: डेटा आपकी मशीन नहीं छोड़ता।",
      "कनेक्शन विफलता, गलत कुंजी या भरा कार्यक्षेत्र स्पष्ट बताया जाता है: चुपके से गिरावट नहीं, फ़ाइल नहीं खोती।"
     ]
    },
    {
     "h": "वार्तालाप विंडो की सैर",
     "body": [
      "वार्तालाप पृष्ठ Bot Work की मुख्य सतह है, डेस्कटॉप और फ़ोन पर एक ही लेआउट के साथ: फ़ोन पर साइडबार एक ड्रॉअर बन जाता है, जो ऊपर-बाईं ओर के बटन से खुलता है।"
     ],
     "steps": [
      [
       "शीर्ष पट्टी में तीन बटन",
       "बाईं ओर साइडबार बटन। बीच में वर्तमान बॉट का अवतार और नाम — उसे टैप करें और आपके अन्य बॉट के गोल अवतार दाईं ओर से सरककर आ जाएँगे; बदलने के लिए किसी एक को टैप करें। दाईं ओर का गियर सेटिंग खोलता है।"
      ],
      [
       "साइडबार",
       "शीर्ष पर सत्र सूची है: आपके सभी बॉट के सत्र एक साथ सूचीबद्ध हैं, प्रत्येक पंक्ति पर उसके बॉट का टैग लगा है — किसी एक को टैप करके उस पर जाएँ। सूची के नीचे जाने-वाली पंक्तियाँ हैं (दस्तावेज़, स्टोर, सेटिंग)।"
      ],
      [
       "खाता और उपयोग",
       "साइडबार सबसे नीचे आपका अवतार और नाम; नीचे कार्ड API स्थिति और उपयोग प्रवेश दिखाता है।"
      ],
      [
       "इनपुट पट्टी",
       "एक पारदर्शी काँच की इनपुट पट्टी: बाईं ओर पेपरक्लिप फ़ाइलें संलग्न करता है, दाईं ओर काग़ज़ का हवाई जहाज़ भेजता है। सहायक के काम करते समय प्रगति वार्तालाप में प्रवाहित होती है, और जिन चरणों में आपके निर्णय की ज़रूरत होती है वे रुककर आपकी प्रतीक्षा करते हैं।"
      ]
     ]
    },
    {
     "h": "सामान्य कार्य प्रवाह",
     "steps": [
      [
       "एक कार्य भेजें, अनुमोदनों पर निर्णय लें",
       "UI में एक सत्र बनाएँ, कार्य का वर्णन करें, और यह चलता है। प्रगति लाइव स्ट्रीम होती है; उच्च-जोखिम कार्रवाइयाँ (फ़ाइलें हटाना, कमांड चलाना, …) पहले एक अनुमोदन कार्ड (एक इंटरप्ट) उठाती हैं — जब तक आप अनुमति नहीं देते कुछ भी निष्पादित नहीं होता, और अस्वीकृति या टाइमआउट पर यह कभी निष्पादित नहीं होता।"
      ],
      [
       "अनुलग्नकों के साथ काम करें",
       "फ़ाइलें अपलोड करने के लिए अटैच बटन का उपयोग करें (प्रति फ़ाइल 10MB)। फ़ाइलें रनटाइम में स्टेज की जाती हैं और कार्य में id द्वारा संदर्भित की जाती हैं; स्क्रिप्ट योग्य प्रारूप केवल डाउनलोड के लिए हैं और कभी किसी पेज में इनलाइन नहीं खोले जाते।"
      ],
      [
       "इसे याद रखने दें",
       "रनटाइम दो मेमोरी परतें रखता है: निवासी ब्लॉक और एक तथ्य स्टोर। रखने योग्य तथ्य स्वचालित रूप से निकाले जाते हैं और सत्रों में याद किए जा सकते हैं; आप मेमोरी दृश्य में देख सकते हैं कि यह क्या याद रखता है।"
      ],
      [
       "प्लगिन के साथ इसका विस्तार करें",
       "प्लगिन किसी लिंक या स्थानीय पैकेज से इंस्टॉल होते हैं। इंस्टॉलेशन पहले हस्ताक्षर की जाँच करता है: विश्वास सूची से बाहर का हस्ताक्षरकर्ता सीधे अस्वीकार कर दिया जाता है। इंस्टॉल करने के बाद भी आप आइटम दर आइटम अनुमतियाँ देते हैं और प्लगिन को सक्षम करते हैं, तभी सत्र इसे कॉल कर सकते हैं।"
      ]
     ]
    },
    {
     "h": "समस्या निवारण",
     "list": [
      "रन 503 engine-unavailable जवाब देते हैं: AF_VENDOR / AF_MODEL अभी सेट नहीं हैं — उन्हें सेट करें और रनटाइम पुनरारंभ करें।",
      "Ollama पहुँच योग्य नहीं: सुनिश्चित करें कि Ollama स्थानीय रूप से चल रहा है (डिफ़ॉल्ट रूप से 127.0.0.1:11434) और AF_TRACK=local है; अलग पते के लिए AF_OLLAMA_BASE का उपयोग करें।",
      "यदि कोई अनुमोदन कार्ड का जवाब न दे तो क्या होगा: डिफ़ॉल्ट रूप से 120 सेकंड के बाद यह टाइमआउट के रूप में हल हो जाता है और बंद विफल होता है — कार्य कभी हमेशा के लिए नहीं अटकता। इसे AF_APPROVAL_TIMEOUT_MS से समायोजित करें।"
     ]
    }
   ]
  },
  "quota": {
   "t": "कोटा और उपयोग · Bot Work",
   "h": "कोटा और उपयोग",
   "sub": "Bot Work अब होस्टेड मॉडल या सब्सक्रिप्शन नहीं देता: चैट आपकी अपनी API से चलती है और स्टोर बना रहता है। यह पृष्ठ बताता है कौन किसका शुल्क लेता है और उपयोग कहाँ है।",
   "blocks": [
    {
     "h": "कौन किसका शुल्क लेता है",
     "body": [
      "चैट और टूल आपके जोड़े API (BYOK) का उपयोग करते हैं। आपका प्रदाता अपने नियमों से शुल्क लेता है; Bot Work मॉडल शुल्क नहीं लेता, क्रेडिट या प्लान कोटा नहीं है।",
      "अपनी API जुड़ी न हो तो भेज नहीं सकते: पृष्ठ जोड़ने को कहता है और कभी चुपके से प्लेटफ़ॉर्म मॉडल पर नहीं जाता। सेटिंग में अपनी API सहेजें या स्टोर से खरीदकर उत्पाद विवरण अनुसार जोड़ें।"
     ]
    },
    {
     "h": "मॉडल और सीमाएँ",
     "list": [
      "उपलब्ध मॉडल आपके प्रदाता और चुने मॉडल पर निर्भर हैं; Bot Work स्तर से मॉडल सीमित नहीं करता।",
      "सोच की गहराई, टूल और कनेक्टर वर्तमान सहायक सेटिंग का पालन करते हैं, प्लान से संबंध नहीं।",
      "प्रदाता सीमा, कम शेष या गलत कुंजी कारण बताकर चलना रोकती है, चुपके से मॉडल नहीं बदलता।",
      "उपयोग टेक्स्ट बॉक्स के पास रिंग और पूरे उपयोग पृष्ठ पर आपकी API के इनपुट/आउटपुट के रूप में दिखता है।",
      "स्टोर उत्पाद, प्लगइन और वॉलेट टॉप-अप प्लेटफ़ॉर्म शुल्क हैं, मॉडल लागत से अलग।"
     ]
    },
    {
     "h": "उपयोग कहाँ देखें",
     "body": [
      "साइन इन के बाद साइडबार नीचे खाता कार्ड और उपयोग प्रवेश आपकी API स्थिति दिखाते हैं; पूरा पृष्ठ प्रति बातचीत और कुल इनपुट/आउटपुट दिखाता है।"
     ],
     "list": [
      "जुड़ा प्रदाता और मॉडल",
      "इस बातचीत का इनपुट / आउटपुट उपयोग",
      "वॉलेट शेष और स्टोर ऑर्डर"
     ]
    },
    {
     "h": "जब जुड़े नहीं या उपयोग गलत लगे",
     "list": [
      "कुंजी, मॉडल नाम और एंडपॉइंट जाँचें, फिर सहेजकर पुनः सत्यापित करें।",
      "प्रदाता से शेष, सीमा और मॉडल उपलब्धता पुष्टि करें।",
      "प्रतिबंधित नेटवर्क में एंडपॉइंट न खुले; दूसरे नेटवर्क पर पुनः प्रयास करें, ड्राफ्ट बना रहता है।"
     ]
    }
   ]
  },
  "dev": {
   "t": "डेवलपर दस्तावेज़ · Bot Work दस्तावेज़",
   "h": "डेवलपर दस्तावेज़",
   "sub": "फ़्रेमवर्क का आकार और इसके विस्तार बिंदु। गहरे कार्यान्वयन नोट फ़्रेमवर्क रिपो के docs/ में रहते हैं।",
   "blocks": [
    {
     "h": "एक नज़र में आर्किटेक्चर",
     "list": [
      "कर्नेल: Host असेंबली + एक EventLog। हर स्थिति परिवर्तन लॉग में जाता है; सत्र स्थिति इससे पुनर्निर्मित की जा सकती है — पुनः कनेक्ट रिप्ले और क्रैश रिकवरी की जड़।",
      "गेटवे: मॉडल कॉल के लिए एकमात्र निकास — रूटिंग, बिलिंग एट्रिब्यूशन और एक फ़ेलओवर श्रृंखला (एक विक्रेता डाउन, रन उसी टर्न के भीतर, दृश्य रूप से, स्विच हो जाता है)।",
      "एक्सेस: एक आकार के पीछे बारह प्रदाता एडाप्टर; प्रत्येक विक्रेता की प्रोटोकॉल विशेषताएँ (स्ट्रीम आकार, त्रुटि कोड, क्षमता दावे) उसके एडाप्टर द्वारा अवशोषित की जाती हैं। स्ट्रीम असेंबली कॉल को प्रदाता की call id से कुंजीबद्ध करती है।",
      "प्रोटोकॉल: एक HTTP + SSE प्रोटोकॉल सर्वर जो कर्नेल इवेंट को AG-UI-संरेखित इवेंट शब्दावली में अनुवाद करता है, साथ ही सत्र / रन / इंटरप्ट / स्थिति एंडपॉइंट (API संदर्भ देखें)।",
      "टूल: जोखिम-श्रेणीबद्ध; उच्च-जोखिम कार्रवाइयों को निष्पादित करने से पहले अनुमोदन इंटरप्ट से गुज़रना होगा।",
      "मेमोरी: निवासी ब्लॉक + एक तथ्य स्टोर; निष्कर्षण और समेकन गेटवे के माध्यम से एक छोटे मॉडल को कॉल करते हैं, एम्बेडिंग स्थानीय Ollama का उपयोग करती हैं (वैकल्पिक)।",
      "प्लगिन: हस्ताक्षर विश्वास + एक grants जीवनचक्र; प्लगिन रहस्य Host द्वारा रखे जाते हैं — प्लगिन नाम देखते हैं, मान कभी नहीं।",
      "सैंडबॉक्स और ब्राउज़र: एक प्रतिबंधित निष्पादन वातावरण और दर्शक के साथ एक ब्राउज़र फ़ेस; क्रेडेंशियल एक वॉल्ट में रहते हैं और फ़्रेमवर्क पक्ष पर कभी डिस्क पर नहीं लिखे जाते।"
     ]
    },
    {
     "h": "प्रोटोकॉल इवेंट",
     "body": [
      "इवेंट लिफ़ाफ़ा निश्चित है: { v: 1, seq, sessionId, runId?, timestamp, type }। seq एक सत्र के भीतर एकदिष्ट रूप से बढ़ता है और पुनः कनेक्ट रिप्ले को एंकर करता है। परिवहन SSE है: प्रत्येक इवेंट को id: <seq>, event: <type>, data: <envelope JSON> के रूप में लिखा जाता है। अंतर को रिप्ले करने के लिए Last-Event-ID हेडर (या ?fromSeq=) के साथ पुनः कनेक्ट करें, फिर लाइव हो जाएँ; रिप्ले पैरामीटर के बिना कनेक्शन स्नैपशॉट से शुरू होते हैं। हर 15 सेकंड में एक हार्टबीट टिप्पणी पंक्ति लिखी जाती है। अज्ञात इवेंट प्रकार या असमर्थित प्रोटोकॉल संस्करण ज़ोर से अस्वीकार किए जाते हैं, कभी चुपचाप विकृत नहीं किए जाते।"
     ],
     "table": {
      "head": [
       "इवेंट",
       "अर्थ"
      ],
      "rows": [
       [
        "RUN_STARTED / RUN_FINISHED / RUN_ERROR",
        "एक कार्य रन शुरू होता है, समाप्त होता है, या विफल होता है"
       ],
       [
        "STEP_STARTED / STEP_FINISHED",
        "एक एकल चरण (टूल या तर्क) की सीमाएँ"
       ],
       [
        "TEXT_MESSAGE_START / CONTENT / END",
        "स्ट्रीम की गई सहायक पाठ के तीन चरण"
       ],
       [
        "REASONING_MESSAGE_*",
        "स्ट्रीम की गई तर्क सामग्री के तीन चरण"
       ],
       [
        "TOOL_CALL_START / ARGS / END / RESULT",
        "एक टूल कॉल की शुरुआत, तर्क, अंत और परिणाम"
       ],
       [
        "STATE_SNAPSHOT / STATE_DELTA",
        "पूर्ण साझा-स्थिति स्नैपशॉट और डेल्टा (JSON Merge Patch)"
       ],
       [
        "MESSAGES_SNAPSHOT",
        "संदेश सूची का एक स्नैपशॉट"
       ],
       [
        "INTERRUPT_OPENED / INTERRUPT_RESOLVED",
        "एक इंटरप्ट (अनुमोदन, …) खुलता है और निर्णीत होता है"
       ],
       [
        "ACTIVITY_SNAPSHOT / ACTIVITY_DELTA",
        "ब्राउज़र लाइव-कार्ड स्नैपशॉट और डेल्टा"
       ]
      ]
     }
    },
    {
     "h": "इंटरप्ट और अनुमोदन",
     "body": [
      "अनुमोदन, लॉगिन संकेत, संवेदनशील पुष्टियाँ और ब्राउज़र टेकओवर एक इंटरप्ट/रिज़्यूम चैनल साझा करते हैं (प्रकार: approval / login / sensitive-confirm / takeover)। जब कोई इंटरप्ट खुलता है, तो रन निर्णय की प्रतीक्षा में प्रक्रिया के भीतर निलंबित हो जाता है। निर्णय POST /api/interrupts/:id/resume के माध्यम से decision approve / reject / edit (editedArgs आवश्यक) / confirm / cancel के साथ सबमिट किए जाते हैं, वैकल्पिक रूप से मानव ने क्या किया इसका userSummary के साथ; पुनरारंभ उसी रन पर लौटता है। यदि समय सीमा से पहले कोई निर्णय नहीं लेता तो यह टाइमआउट के रूप में हल हो जाता है और बंद विफल होता है — डिफ़ॉल्ट रूप से कभी कुछ भी अनुमोदित नहीं होता।"
     ]
    },
    {
     "h": "प्लगिन विकसित करना",
     "list": [
      "तीन इंस्टॉल मार्ग: लिंक द्वारा (url), स्थानीय पथ द्वारा (path), या इनलाइन बंडल (bundle), सभी POST /api/plugins/install के माध्यम से।",
      "हस्ताक्षर विश्वास एक कठोर गेट है: हस्ताक्षरकर्ता की सार्वजनिक कुंजी AF_PLUGIN_TRUSTED_KEYS (JSON: signer → Ed25519 सार्वजनिक कुंजी PEM) में होनी चाहिए। डिफ़ॉल्ट खाली सूची हर इंस्टॉल को अस्वीकार करती है; कोई ऑफ़ स्विच नहीं है।",
      "जीवनचक्र: install → grant (आइटम-दर-आइटम; गलत आकार का grants आकार 400 लौटाता है) → enable / disable → deprecate; लंबित अपडेट review से गुज़रते हैं, फिर {accept} के साथ update; रनटाइम सेटिंग PUT settings के माध्यम से लिखी जाती हैं।",
      "प्लगिन कभी Host रहस्य मान नहीं देखते: रहस्य Host में AF_PLUGIN_SECRET_<NAME> के रूप में इंजेक्ट किए जाते हैं; प्लगिन उन्हें नाम से संदर्भित करते हैं और Host उनकी ओर से कॉल करता है।"
     ]
    },
    {
     "h": "स्किल विकसित करना",
     "body": [
      "एक स्किल एक संस्करणित सिस्टम-प्रॉम्प्ट संपत्ति है: एक प्रक्रिया पाठ जो, किसी bot के लिए सक्षम होने पर, हर टर्न की सिस्टम-प्रॉम्प्ट असेंबली में स्वचालित रूप से शामिल हो जाता है। असेंबली क्रम निश्चित है: baseline → memory → skills → intent note — स्किल स्थायी प्रक्रिया हैं और टर्न के अस्थायी नोटों से पहले आते हैं। विफल स्किल प्रदाता कभी रन को अवरुद्ध नहीं करता (टर्न स्किल पाठ के बिना आगे बढ़ता है)।"
     ]
    },
    {
     "h": "स्थानीय मॉडल",
     "list": [
      "Ollama एडाप्टर स्थानीय ट्रैक पर चलता है (AF_TRACK=local)। मॉडल क्षमताएँ (टूल समर्थन, संदर्भ लंबाई, …) Ollama के show एंडपॉइंट से वापस पढ़ी जाती हैं और मापी जाती हैं, अनुमान नहीं लगाया जाता — जिस मॉडल का टेम्पलेट केवल-पूर्णता है उसे टूल कार्यों के लिए अनुपयुक्त माना जाता है, कारण बताया जाता है।",
      "पुल प्रबंधन: single-flight (एक समय में एक पुल), प्रगति पूछताछ योग्य है, और पुल समाप्त होते ही क्षमता कैश अमान्य हो जाता है। जो मॉडल इंस्टॉल नहीं है उसे चुना नहीं जा सकता।",
      "वेक्टर एम्बेडिंग: केवल तभी सक्षम जब AF_EMBED_MODEL और AF_EMBED_DIM दोनों सेट हों; मेमोरी में सिमेंटिक रिकॉल उनके साथ चालू होता है। उनके बिना मेमोरी केवल शाब्दिक पथ पर चलती है — यह कभी सिमेंटिक खोज करने का दिखावा नहीं करती।"
     ]
    },
    {
     "h": "स्थिति-लेखन अनुशासन",
     "body": [
      "क्लाइंट केवल पूर्वानुमानित रूप से सत्र स्थिति लिख सकते हैं: POST /api/sessions/:id/state एक JSON Patch सरणी के साथ (वैकल्पिक रूप से baseSeq उस अनुक्रम को चिह्नित करता है जिस पर यह आधारित है)। सर्वर आधिकारिक स्थिति की एक प्रति पर पैच को परीक्षण-रूप से लागू करता है; गुम पथ, सीमा से बाहर का पैच या गलत आकार 409 के साथ अस्वीकार कर दिया जाता है, अस्वीकृति ऑडिट लॉग में लिखी जाती है, और आधिकारिक स्नैपशॉट प्रसारित किया जाता है ताकि क्लाइंट रोल बैक कर सके। क्लाइंट को कभी सर्वर स्थिति को सीधे बदलने की आवश्यकता नहीं है — और उन्हें ऐसा नहीं करना चाहिए।"
     ]
    }
   ]
  },
  "apiref": {
   "t": "API संदर्भ · Bot Work दस्तावेज़",
   "h": "API संदर्भ",
   "sub": "BotWork रनटाइम प्रोटोकॉल सर्वर, कार्यान्वयन के विरुद्ध एंडपॉइंट दर एंडपॉइंट सत्यापित (फ़्रेमवर्क में src/protocol/server.ts)।",
   "base": [
    "Base URL: आपके अपने रनटाइम का पता, डिफ़ॉल्ट रूप से http://127.0.0.1:8787 (AF_HOST / AF_PORT इसे बदलते हैं)। अनुरोध और प्रतिक्रियाएँ JSON हैं (इवेंट स्ट्रीम और फ़ाइल डाउनलोड को छोड़कर); त्रुटियाँ { error, message? } या { error, issues? } आकार का उपयोग करती हैं।",
    "प्रमाणीकरण: वर्तमान बिल्ड में प्रोटोकॉल API में कोई अंतर्निहित टोकन प्रमाणीकरण नहीं है; कॉलर पहचान Host असेंबली द्वारा निश्चित की जाती है। यह केवल लूपबैक या विश्वसनीय LAN पर पहुँचने के लिए डिज़ाइन किया गया है। प्रदाता API keys केवल रनटाइम प्रक्रिया के पर्यावरण में मौजूद हैं और कभी इस API से नहीं गुज़रतीं। यदि आपको नेटवर्क पहुँच चाहिए, तो सामने अपना स्वयं का प्रमाणित रिवर्स प्रॉक्सी रखें — पोर्ट को सीधे इंटरनेट पर उजागर न करें।"
   ],
   "groups": [
    {
     "h": "स्वास्थ्य और सत्र",
     "rows": [
      [
       "GET",
       "/api/health",
       "जीवंतता जाँच। { status: \"ok\", protocol: 1, sessions: <current session count> } लौटाता है।"
      ],
      [
       "GET",
       "/api/sessions",
       "सभी सत्र सारांश: { sessions: [{ id, status, runStatus?, summary?, messageCount, toolCallCount, updatedAt }] }।"
      ],
      [
       "POST",
       "/api/sessions",
       "एक सत्र बनाएँ। Body में id चुनने के लिए { id } हो सकता है (अन्यथा सर्वर-जनित)। 201 { id } लौटाता है; गलत आकार की id 400 invalid-session-id लौटाती है।"
      ]
     ]
    },
    {
     "h": "रन और इवेंट",
     "rows": [
      [
       "POST",
       "/api/sessions/:id/runs",
       "एक रन शुरू करें। Body { task (आवश्यक), taskKind: \"general\" | \"coding\" (डिफ़ॉल्ट general), clientMsgId? }। 202 { sessionId, accepted: true } लौटाता है। रन चल रहा होने वाला सत्र 409 run-active लौटाता है; कोई मॉडल इंजन कॉन्फ़िगर न होने पर 503 engine-unavailable लौटाता है; खाली कार्य 400 task-required लौटाता है। clientMsgId (≤256 अक्षर) के साथ सबमिशन प्रति (session, key) आइडेम्पोटेंट है: दोहराव 202 { deduplicated: true, state } लौटाता है और कभी दूसरा रन शुरू नहीं करता — एक key का अर्थ है एक सबमिशन, नए कार्यों के लिए keys का पुनः उपयोग न करें।"
      ],
      [
       "GET",
       "/api/sessions/:id/events",
       "SSE इवेंट स्ट्रीम। वायर प्रारूप: id: <seq> / event: <type> / data: <envelope JSON>। अंतर को रिप्ले करने के लिए Last-Event-ID (या ?fromSeq=) भेजें; इसके बिना पहले एक स्नैपशॉट भेजा जाता है। हर 15s में हार्टबीट टिप्पणी पंक्तियाँ। लिफ़ाफ़ा और इवेंट शब्दावली: डेवलपर दस्तावेज़ों में “Protocol events” देखें।"
      ],
      [
       "GET",
       "/api/sessions/:id/state",
       "पूर्ण साझा सत्र स्थिति पढ़ें: { state }।"
      ],
      [
       "POST",
       "/api/sessions/:id/state",
       "पूर्वानुमानित स्थिति लेखन। Body { patch: [JSON Patch ops], baseSeq? }। सफलता: 200 { accepted: true }। अस्वीकृति: 409 { error: \"state-write-rejected\", reason, path } साथ ही आधिकारिक स्नैपशॉट प्रसारण; गलत आकार का body: 400 invalid-state-write।"
      ]
     ]
    },
    {
     "h": "इंटरप्ट (अनुमोदन)",
     "rows": [
      [
       "POST",
       "/api/interrupts/:id/resume",
       "एक निर्णय सबमिट करें। Body { decision: \"approve\" | \"reject\" | \"edit\" | \"confirm\" | \"cancel\", reason?, editedArgs? (decision=edit होने पर आवश्यक), userSummary?, approver? }। सफलता: 200 { resolution }। गलत आकार: 400 invalid-resume; स्थिति संघर्ष: 409। टाइमआउट निर्णय सर्वर द्वारा स्वयं हल किए जाते हैं — किसी कॉल की आवश्यकता नहीं है।"
      ]
     ]
    },
    {
     "h": "कैटलॉग और प्लगिन",
     "rows": [
      [
       "GET",
       "/api/catalog",
       "जनरेटिव-UI घटक कैटलॉग: { components: [...] } (render टूल और कार्ड बनाने वाले क्लाइंट द्वारा उपयोग किया जाता है)।"
      ],
      [
       "GET",
       "/api/plugins",
       "इंस्टॉल किए गए प्लगिन: { plugins: [plugin view] }। एक प्लगिन दृश्य में id, name, version, state, trustTier, signer, manifestHash, description, manifest, grants, settings, source और अधिक शामिल हैं।"
      ],
      [
       "POST",
       "/api/plugins/install",
       "एक प्लगिन इंस्टॉल करें। Body इनमें से एक है { url } (लिंक द्वारा) / { path } (स्थानीय) / { bundle } (इनलाइन)। सफलता: 200 { plugin }। सत्यापन विफलता: 422 { error, message, issues? }। तीनों में से कोई न दिया गया हो: 400 install-source-required। विश्वास सूची से बाहर का हस्ताक्षरकर्ता अस्वीकार कर दिया जाता है (fail-closed)।"
      ],
      [
       "GET",
       "/api/plugins/:id",
       "एक प्लगिन दृश्य; गुम प्लगिन: 404 plugin-not-found।"
      ],
      [
       "DELETE",
       "/api/plugins/:id",
       "अनइंस्टॉल करें; अनइंस्टॉल के बाद प्लगिन दृश्य लौटाता है।"
      ],
      [
       "POST",
       "/api/plugins/:id/grant",
       "आइटम दर आइटम अनुमतियाँ दें। Body { grants } (गुम: 400 grants-required; गलत आकार: 400)।"
      ],
      [
       "POST",
       "/api/plugins/:id/enable",
       "प्लगिन सक्षम करें।"
      ],
      [
       "POST",
       "/api/plugins/:id/disable",
       "प्लगिन अक्षम करें।"
      ],
      [
       "POST",
       "/api/plugins/:id/deprecate",
       "पदावनत के रूप में चिह्नित करें।"
      ],
      [
       "POST",
       "/api/plugins/:id/review",
       "लंबित अपडेट की समीक्षा करें।"
      ],
      [
       "POST",
       "/api/plugins/:id/update",
       "एक अपडेट पर निर्णय लें। Body { accept: true | false }।"
      ],
      [
       "PUT",
       "/api/plugins/:id/settings",
       "प्लगिन सेटिंग लिखें। Body { values: {...} } (या सीधे सेटिंग ऑब्जेक्ट)।"
      ]
     ]
    },
    {
     "h": "मेमोरी (केवल-पढ़ने वाला फ़ेस)",
     "rows": [
      [
       "GET",
       "/api/memory/status?botId=",
       "मेमोरी स्थिति और गणनाएँ: { botId, status, counts }। botId असेंबली के डिफ़ॉल्ट bot पर डिफ़ॉल्ट होता है।"
      ],
      [
       "GET",
       "/api/memory/blocks?botId=",
       "निवासी मेमोरी ब्लॉक: { botId, blocks: [{ label, description, value, chars, limit, resident, updatedAt }] }।"
      ],
      [
       "GET",
       "/api/memory/facts?botId=&at=",
       "तथ्य स्टोर की वर्तमान स्थिति: { botId, facts: [{ id, subject, predicate, object, validFrom, validTo, supersededBy, invalidatedReason, mergedFrom }], historyCount }। at (मिलीसेकंड टाइमस्टैम्प) के साथ यह उस क्षण के तथ्य लौटाता है और प्रतिक्रिया में at को प्रतिध्वनित करता है।"
      ]
     ]
    },
    {
     "h": "अपलोड और ब्राउज़र",
     "rows": [
      [
       "POST",
       "/api/uploads",
       "एक फ़ाइल स्टेज करें। Body कच्चे फ़ाइल बाइट हैं (फ़ॉर्म नहीं); फ़ाइल नाम x-file-name हेडर में जाता है (URL-एन्कोडेड) और Content-Type mime बन जाता है। सीमा प्रति फ़ाइल 10MB है; इससे ऊपर: 413 upload-too-large। सफलता: 201 { uploadId, name, size, mime, classification }।"
      ],
      [
       "GET",
       "/api/uploads/:id",
       "स्टेज की गई फ़ाइल को उसके स्टेजिंग बाइंडिंग के अंतर्गत वापस पढ़ें। छवियाँ और पठनीय पाठ इनलाइन प्रदान किए जाते हैं; बाकी सब (सक्रिय प्रारूप, निष्पादन योग्य) nosniff के साथ अनुलग्नक डाउनलोड के लिए बाध्य किया जाता है। बाइंडिंग बेमेल और गुम id एक ही 404 upload-not-found लौटाते हैं।"
      ],
      [
       "GET",
       "/api/viewer/ws",
       "ब्राउज़र लाइव कार्ड के लिए WebSocket अपग्रेड एंडपॉइंट (फ़्रेम स्ट्रीम और टेकओवर वार्ता); केवल तभी उपलब्ध जब ब्राउज़र फ़ेस असेंबल किया गया हो — सादे HTTP अनुरोधों को 501 मिलता है।"
      ],
      [
       "GET",
       "/",
       "PWA शेल पेज (रनटाइम का अपना वेब UI)।"
      ]
     ]
    }
   ],
   "note": "यह पेज केवल उन एंडपॉइंट को सूचीबद्ध करता है जो प्रोटोकॉल सर्वर के वर्तमान बिल्ड में मौजूद हैं। जो फ़ेस असेंबल नहीं हैं (प्लगिन / मेमोरी / अपलोड / ब्राउज़र) वे अपने पथों पर 404 not-found जवाब देते हैं — यह अपेक्षित व्यवहार है।",
   "byok": {
    "h": "अपनी API उपयोग करें",
    "body": [
     "चैट आपकी API से चलती है: खाता केंद्र में “My API” में कॉन्फ़िगरेशन (प्रदाता, मॉडल, एंडपॉइंट, कुंजी) सहेजें, सभी बॉट उपयोग करेंगे, या एक बातचीत के लिए कुंजी चिपकाएँ।",
     "कुंजी क्रम निश्चित है: पहले बातचीत में चिपकी, फिर सहेजी “My API”। उपयोग योग्य कुंजी बिना भेज नहीं सकते, प्लेटफ़ॉर्म मॉडल पर चुपके से कभी नहीं; अस्वीकृत कुंजी त्रुटि से रोकती है।"
    ],
    "list": [
     "सहेजना पहले सत्यापित करता है: कुछ भी संग्रहीत होने से पहले कॉन्फ़िगरेशन को प्रदाता के सामने आज़माया जाता है। यदि वह विफल हो, तो कुछ भी सहेजा नहीं जाता और कारण स्पष्ट बताया जाता है — पता अमान्य या असुरक्षित है, कुंजी अस्वीकार कर दी गई, मॉडल प्रदाता की सूची में नहीं है, या प्रदाता तक पहुँचा नहीं जा सकता।",
     "12 विकल्प हैं: 11 प्रदाताओं के आधिकारिक एंडपॉइंट, और एक कस्टम एंडपॉइंट (कोई भी संगत API पता)। आपकी अपनी मशीन पर चल रहा Ollama सूची में नहीं है — वह आपकी मशीन पर रहता है, जहाँ यह साइट पहुँच नहीं सकती।",
     "आपकी कुंजी केवल उपयोग होती है, कभी दिखाई नहीं देती: सहेजने के बाद, पृष्ठ केवल एक मास्क और अंतिम 4 अक्षर दिखाते हैं, और पूरी कुंजी किसी पृष्ठ या किसी रिकॉर्ड में कभी नहीं आती।",
     "मॉडल या प्रदाता बदलने के लिए, आप कुंजी वाला फ़ील्ड खाली छोड़ सकते हैं: खाली का अर्थ है «पहले से सहेजी कुंजी बनाए रखें», और परिवर्तन संग्रहीत होने से पहले उसकी फिर से जाँच की जाती है।",
     "“अक्षम कर कुंजी हटाएँ” कॉन्फ़िगरेशन और कुंजी साथ हटाता है; फिर भेजने के लिए पुनः जोड़ें। अक्षम पर रखा राज्य नहीं है।"
    ]
   }
  }
 },
 "id": {
  "metaT": "Dokumentasi · Bot Work",
  "h": "Dokumentasi Bot Work",
  "sub": "Panduan pengguna, dokumentasi pengembang, dan referensi API. Mulai langsung di web, atau pasang runtime di mesin Anda sendiri dengan panduan pengguna — lalu perdalam sesuai kebutuhan.",
  "cols": [
   [
    "Panduan pengguna",
    "Instal, konfigurasikan penyedia, jalankan tugas pertama Anda. Untuk setiap pengguna.",
    "/guide"
   ],
   [
    "Dokumentasi pengembang",
    "Arsitektur, peristiwa protokol, pengembangan plugin & skill, model lokal. Untuk orang yang memperluas framework.",
    "/dev"
   ],
   [
    "Referensi API",
    "API HTTP + SSE dari runtime BotWork (server protokol), endpoint demi endpoint beserta parameter dan bentuknya.",
    "/api"
   ],
   [
    "API Anda dan pemakaian",
    "Cara menghubungkan API Anda, di mana melihat pemakaian, dan cara toko serta dompet bekerja.",
    "/quota"
   ]
  ],
  "quickT": "Mulai cepat (3 langkah)",
  "quick": [
   [
    "Unduh & instal",
    "Di halaman unduhan pilih jalur “Paket framework” untuk platform Anda; verifikasi SHA-256 yang diterbitkan sebelum mengekstrak."
   ],
   [
    "Konfigurasikan model",
    "Tetapkan AF_VENDOR, AF_MODEL, dan kunci API penyedia untuk proses runtime (lihat “Konfigurasikan penyedia” di panduan). Ollama lokal tidak memerlukan kunci."
   ],
   [
    "Buka UI dan kirim tugas",
    "Runtime menyajikan UI dan API-nya di 127.0.0.1:8787 secara bawaan; buka alamat tersebut untuk membuat sesi, mengirim tugas, dan memutuskan kartu persetujuan."
   ]
  ],
  "navHere": "Halaman ini",
  "guide": {
   "t": "Panduan Pengguna · Dokumentasi Bot Work",
   "h": "Panduan Pengguna",
   "sub": "Dari instalasi hingga tugas pertama Anda yang selesai.",
   "blocks": [
    {
     "h": "Instal dalam tiga langkah",
     "steps": [
      [
       "Unduh",
       "Di halaman unduhan, pilih paket framework untuk platform Anda. Sukarelawan yang menjalankan node memilih jalur “Paket node (relawan)” sebagai gantinya — kedua jalur dicantumkan dan diverifikasi secara terpisah."
      ],
      [
       "Verifikasi",
       "Cocokkan SHA-256 di manifes rilis dengan file Anda; pemeriksaan tanda tangan berjalan secara otomatis di penginstal. Jangan instal jika tidak cocok."
      ],
      [
       "Instal & pasangkan",
       "Jalankan penginstal dan pasangkan perangkat dengan akun Bot Work Anda. Perangkat tersebut kemudian dikelola di bawah akun Anda dan dapat dicabut kapan saja di Pusat Akun → Perangkat yang masuk."
      ]
     ]
    },
    {
     "h": "Mulai runtime",
     "body": [
      "Klien dilengkapi dengan runtime bawaan. Untuk bentuk manual (server, atau botwork.zip yang diekstrak), jalankan server protokol di bawah penjaga proses:"
     ],
     "code": "pm2 start dist/src/server-main.js --name botwork\n# atau CLI bawaan sebagai layanan: node dist/src/runtime/entry.js install && node dist/src/runtime/entry.js start",
     "list": [
      "Secara bawaan, layanan mendengarkan di 127.0.0.1:8787 (AF_HOST / AF_PORT mengubahnya); membuka alamat tersebut di browser akan menampilkan UI PWA.",
      "Tanpa model yang dikonfigurasi, layanan tetap mulai, tetapi eksekusi menjawab 503 dengan pesan engine-unavailable yang eksplisit — konfigurasikan penyedia terlebih dahulu (bagian berikutnya).",
      "Semuanya tetap di mesin Anda: AF_DATA_DIR (bawaan ./data) menyimpan log peristiwa dan memori; AF_WORKSPACE (bawaan ./workspace) adalah ruang kerja tugas."
     ]
    },
    {
     "h": "Konfigurasikan penyedia",
     "body": [
      "Runtime memilih satu penyedia dan satu model melalui variabel lingkungan. Mulai ulang proses setelah mengubahnya. Kunci API penyedia hanya dimasukkan ke lingkungan proses runtime — kunci tersebut tidak pernah melewati halaman web atau API mana pun. Direktori penyedia kini berisi 13 baris: 12 penyedia dan satu baris internal BotWork. Endpoint dan protokol setiap penyedia cloud telah diverifikasi dengan probe hingga batas autentikasi — tambahkan kunci asli untuk menggunakannya (verifikasi langsung dengan kunci asli berjalan per penyedia seiring datangnya kredensial); jalur lokal Ollama sudah terverifikasi dengan panggilan nyata:"
     ],
     "table": {
      "head": [
       "Penyedia",
       "Variabel lingkungan kredensial",
       "Catatan"
      ],
      "rows": [
       [
        "OpenAI\nAF_VENDOR=openai",
        "OPENAI_API_KEY",
        "API resmi OpenAI; Akses terverifikasi hingga batas autentikasi; pemeriksaan kunci asli menunggu kredensial"
       ],
       [
        "Anthropic · Claude\nAF_VENDOR=anthropic",
        "ANTHROPIC_API_KEY",
        "API resmi Anthropic; Messages API asli (tanpa lapisan kompatibilitas); Akses terverifikasi hingga batas autentikasi; pemeriksaan kunci asli menunggu kredensial"
       ],
       [
        "Google · Gemini\nAF_VENDOR=google",
        "GEMINI_API_KEY",
        "API resmi Google; Menggunakan endpoint resmi Google yang kompatibel dengan OpenAI; Akses terverifikasi hingga batas autentikasi; pemeriksaan kunci asli menunggu kredensial"
       ],
       [
        "xAI · Grok\nAF_VENDOR=xai",
        "XAI_API_KEY",
        "API resmi xAI; Akses terverifikasi hingga batas autentikasi; pemeriksaan kunci asli menunggu kredensial"
       ],
       [
        "Mistral AI\nAF_VENDOR=mistral",
        "MISTRAL_API_KEY",
        "API resmi Mistral AI; Akses terverifikasi hingga batas autentikasi; pemeriksaan kunci asli menunggu kredensial"
       ],
       [
        "Cohere · Command\nAF_VENDOR=cohere",
        "COHERE_API_KEY",
        "API resmi Cohere; Menggunakan API kompatibilitas resmi Cohere (bukan format asli /v2); Akses terverifikasi hingga batas autentikasi; pemeriksaan kunci asli menunggu kredensial"
       ],
       [
        "DeepSeek\nAF_VENDOR=deepseek",
        "DEEPSEEK_API_KEY",
        "API resmi DeepSeek; Akses terverifikasi hingga batas autentikasi; pemeriksaan kunci asli menunggu kredensial"
       ],
       [
        "Alibaba Cloud · Qwen\nAF_VENDOR=qwen",
        "DASHSCOPE_API_KEY",
        "Alibaba Cloud DashScope (Qwen); Akses terverifikasi hingga batas autentikasi; pemeriksaan kunci asli menunggu kredensial"
       ],
       [
        "Moonshot AI · Kimi\nAF_VENDOR=kimi",
        "MOONSHOT_API_KEY",
        "Moonshot (Kimi); Akses terverifikasi hingga batas autentikasi; pemeriksaan kunci asli menunggu kredensial"
       ],
       [
        "Zhipu AI · GLM\nAF_VENDOR=glm",
        "GLM_API_KEY",
        "Zhipu GLM; Akses terverifikasi hingga batas autentikasi; pemeriksaan kunci asli menunggu kredensial"
       ],
       [
        "OpenRouter (aggregator)\nAF_VENDOR=openrouter",
        "OPENROUTER_API_KEY",
        "Agregator OpenRouter; Akses terverifikasi hingga batas autentikasi; pemeriksaan kunci asli menunggu kredensial"
       ],
       [
        "Ollama (local)\nAF_VENDOR=ollama",
        "OLLAMA_API_KEY",
        "Ollama lokal / LAN; AF_TRACK harus local; Jalur lokal terverifikasi dengan panggilan nyata; tidak perlu kunci untuk penggunaan lokal"
       ],
       [
        "BotWork (in-house)\nAF_VENDOR=ollama (model internal)",
        "—",
        "Model internal dihosting di jalur lokal Ollama (GGUF); tidak ada endpoint atau kredensial terpisah. Prasetel — jalur registrasi terverifikasi"
       ]
      ]
     },
     "code": "AF_VENDOR=deepseek\nAF_MODEL=deepseek-chat\nAF_TRACK=chat\nDEEPSEEK_API_KEY=<your key>",
     "list": [
      "AF_TRACK adalah jalur saluran: chat untuk vendor cloud, local untuk Ollama. Jalur yang salah tidak menemukan adaptor dan eksekusi gagal dengan alasannya dituliskan.",
      "File botwork.env.example yang disertakan mencantumkan setiap variabel AF_* — isi sesuai apa adanya."
     ]
    },
    {
     "h": "Pakai di web (API Anda)",
     "body": [
      "Jika Anda tidak ingin memasang runtime, pakailah di web: buka botswork.me dan Anda tiba di jendela percakapan — masuk dengan akun Bot Work Anda dan mulai. Tugas dijalankan oleh Bot Work milik platform: ia dapat membaca berkas yang Anda lampirkan dan bekerja dengan alat, dan tindakan berisiko tinggi tetap memunculkan kartu persetujuan terlebih dahulu agar Anda yang memutuskan.",
      "Chat web memakai API yang Anda hubungkan: simpan konfigurasi penyedia atau tempel kunci untuk satu percakapan. Tanpa API Anda tidak bisa mengirim; halaman menawarkan hubungkan dan toko."
     ],
     "list": [
      "Wajib masuk: pengunjung yang belum masuk hanya dapat menelusuri halaman publik — mengobrol, mengunggah, dan membuat bot memerlukan akun.",
      "Hubungkan API sebelum mengirim; pemakaian ada di kartu akun samping dan cincin samping kotak teks.",
      "Ruang kerja menyimpan berkas yang Anda unggah dan asisten simpan, batas per berkas menurut halaman; penuh, unduh yang perlu lalu hapus.",
      "Berkas dan data ada di platform. Jika peduli, pakai runtime lokal: data tidak meninggalkan mesin Anda.",
      "Kegagalan koneksi, kunci salah atau ruang penuh disebutkan jelas: tidak ada penurunan diam-diam, berkas tidak hilang."
     ]
    },
    {
     "h": "Tur jendela percakapan",
     "body": [
      "Halaman percakapan adalah permukaan utama Bot Work, dengan tata letak yang sama di desktop dan ponsel: di ponsel, bilah sisi menjadi laci yang dibuka dari tombol di kiri atas."
     ],
     "steps": [
      [
       "Tiga tombol di bilah atas",
       "Di kiri, tombol bilah sisi. Di tengah, avatar dan nama bot saat ini — ketuk, dan avatar bulat bot Anda yang lain akan meluncur dari kanan; ketuk satu untuk beralih. Roda gigi di kanan membuka pengaturan."
      ],
      [
       "Bilah sisi",
       "Di bagian atas ada daftar sesi: sesi dari semua bot Anda tercantum bersama, setiap baris ditandai bot pemiliknya — ketuk satu untuk melompat ke sana. Di bawah daftar ada baris pintasan (Dokumen, Toko, Pengaturan)."
      ],
      [
       "Akun & penggunaan",
       "Di paling bawah bilah sisi avatar dan nama Anda; kartu di bawahnya menunjukkan status API dan entri pemakaian."
      ],
      [
       "Bilah masukan",
       "Bilah masukan kaca transparan: penjepit kertas di kiri melampirkan berkas, pesawat kertas di kanan mengirim. Kemajuan mengalir ke percakapan saat asisten bekerja, dan langkah yang membutuhkan keputusan Anda akan berhenti dan menunggu Anda."
      ]
     ]
    },
    {
     "h": "Alur tugas umum",
     "steps": [
      [
       "Kirim tugas, putuskan persetujuan",
       "Buat sesi di UI, jelaskan tugasnya, dan tugas akan berjalan. Kemajuan mengalir secara langsung; tindakan berisiko tinggi (menghapus file, menjalankan perintah, …) terlebih dahulu memunculkan kartu persetujuan (interupsi) — tidak ada yang dieksekusi kecuali Anda mengizinkannya, dan penolakan atau waktu habis tidak pernah mengeksekusinya."
      ],
      [
       "Bekerja dengan lampiran",
       "Gunakan tombol lampirkan untuk mengunggah file (10MB per file). File disiapkan di runtime dan dirujuk berdasarkan id dalam tugas; format yang dapat diskrip hanya untuk diunduh dan tidak pernah dibuka secara inline di halaman."
      ],
      [
       "Biarkan ia mengingat",
       "Runtime menyimpan dua lapisan memori: blok residen dan penyimpanan fakta. Fakta yang layak disimpan diekstrak secara otomatis dan dapat dipanggil kembali lintas sesi; Anda dapat memeriksa apa yang diingatnya di tampilan memori."
      ],
      [
       "Perluas dengan plugin",
       "Plugin diinstal dari tautan atau paket lokal. Instalasi memeriksa tanda tangan terlebih dahulu: penanda tangan di luar daftar tepercaya ditolak langsung. Setelah menginstal, Anda masih harus memberikan izin item demi item dan mengaktifkan plugin sebelum sesi dapat memanggilnya."
      ]
     ]
    },
    {
     "h": "Pemecahan masalah",
     "list": [
      "Eksekusi menjawab 503 engine-unavailable: AF_VENDOR / AF_MODEL belum ditetapkan — tetapkan keduanya dan mulai ulang runtime.",
      "Ollama tidak dapat dijangkau: pastikan Ollama berjalan secara lokal (127.0.0.1:11434 secara bawaan) dan AF_TRACK=local; gunakan AF_OLLAMA_BASE untuk alamat yang berbeda.",
      "Bagaimana jika tidak ada yang menjawab kartu persetujuan: setelah 120 detik secara bawaan, kartu tersebut diselesaikan sebagai waktu habis dan gagal tertutup — tugas tidak pernah menggantung selamanya. Sesuaikan dengan AF_APPROVAL_TIMEOUT_MS."
     ]
    }
   ]
  },
  "quota": {
   "t": "Kuota & penggunaan · Bot Work",
   "h": "Kuota & penggunaan",
   "sub": "Bot Work tidak lagi menawarkan model terhosting atau langganan: chat memakai API Anda dan toko tetap ada. Halaman ini menjelaskan siapa menagih apa dan di mana pemakaian berada.",
   "blocks": [
    {
     "h": "Siapa menagih apa",
     "body": [
      "Chat dan alat memakai API yang Anda hubungkan (BYOK). Penyedia menagih menurut aturannya; Bot Work tidak menagih model, tanpa kredit atau kuota paket.",
      "Tanpa API Anda terhubung tidak bisa mengirim: halaman meminta menghubungkan dan tidak pernah diam-diam beralih ke model platform. Simpan API di pengaturan atau beli di toko dan hubungkan seperti dijelaskan produk."
     ]
    },
    {
     "h": "Model dan batas",
     "list": [
      "Model tersedia bergantung pada penyedia dan model pilihan; Bot Work tidak membatasi model menurut tingkat.",
      "Kedalaman berpikir, alat dan konektor mengikuti pengaturan asisten saat ini, tanpa kaitan paket.",
      "Batas penyedia, saldo rendah atau kunci salah menghentikan jalan dengan alasan, tanpa ganti model diam-diam.",
      "Pemakaian tampil di cincin samping kotak teks dan halaman lengkap, sebagai masukan/keluaran API Anda.",
      "Produk toko, plugin dan isi ulang dompet adalah biaya platform, terpisah dari biaya model."
     ]
    },
    {
     "h": "Tempat memeriksa pemakaian",
     "body": [
      "Setelah masuk, kartu akun di bawah bilah sisi dan entri pemakaian menunjukkan status API Anda; halaman lengkap menunjukkan masukan/keluaran per percakapan dan total."
     ],
     "list": [
      "Penyedia dan model terhubung",
      "Pemakaian masukan / keluaran percakapan ini",
      "Saldo dompet dan pesanan toko"
     ]
    },
    {
     "h": "Jika tidak terhubung atau pemakaian tampak salah",
     "list": [
      "Periksa kunci, nama model dan endpoint, simpan lagi untuk verifikasi ulang.",
      "Konfirmasi saldo, batas dan ketersediaan model ke penyedia.",
      "Di jaringan terbatas endpoint mungkin tidak terbuka; coba jaringan lain, draf tetap tersimpan."
     ]
    }
   ]
  },
  "dev": {
   "t": "Dokumentasi Pengembang · Dokumentasi Bot Work",
   "h": "Dokumentasi Pengembang",
   "sub": "Bentuk framework dan titik perluasannya. Catatan implementasi yang lebih mendalam ada di docs/ pada repo framework.",
   "blocks": [
    {
     "h": "Arsitektur sekilas",
     "list": [
      "Kernel: Perakitan Host + EventLog. Setiap perubahan status masuk ke log; status sesi dapat dibangun kembali darinya — akar dari pemutaran ulang saat menyambung kembali dan pemulihan dari kerusakan.",
      "Gateway: satu-satunya pintu keluar untuk panggilan model — perutean, atribusi penagihan, dan rantai failover (satu vendor mati, eksekusi beralih dalam giliran yang sama, secara terlihat).",
      "Access: dua belas adaptor penyedia di balik satu bentuk; keunikan protokol setiap vendor (bentuk stream, kode kesalahan, klaim kemampuan) diserap oleh adaptornya. Perakitan stream mengunci panggilan berdasarkan call id dari penyedia.",
      "Protocol: server protokol HTTP + SSE yang menerjemahkan peristiwa kernel menjadi kosakata peristiwa yang selaras dengan AG-UI, ditambah endpoint sesi / eksekusi / interupsi / status (lihat referensi API).",
      "Tools: bertingkat berdasarkan risiko; tindakan berisiko tinggi harus melewati interupsi persetujuan sebelum dieksekusi.",
      "Memory: blok residen + penyimpanan fakta; ekstraksi dan konsolidasi memanggil model kecil melalui gateway, embedding menggunakan Ollama lokal (opsional).",
      "Plugins: kepercayaan tanda tangan + siklus hidup pemberian izin; rahasia plugin dipegang oleh host — plugin melihat nama, tidak pernah nilainya.",
      "Sandbox & browser: lingkungan eksekusi terbatas dan antarmuka browser dengan penampil; kredensial tersimpan di vault dan tidak pernah ditulis ke disk di sisi framework."
     ]
    },
    {
     "h": "Peristiwa protokol",
     "body": [
      "Amplop peristiwa bersifat tetap: { v: 1, seq, sessionId, runId?, timestamp, type }. seq meningkat secara monoton dalam satu sesi dan menjadi jangkar pemutaran ulang saat menyambung kembali. Transportasinya adalah SSE: setiap peristiwa ditulis sebagai id: <seq>, event: <type>, data: <envelope JSON>. Sambungkan kembali dengan header Last-Event-ID (atau ?fromSeq=) untuk memutar ulang celahnya, lalu beralih ke langsung; koneksi tanpa parameter pemutaran ulang dimulai dari snapshot. Baris komentar heartbeat ditulis setiap 15 detik. Jenis peristiwa yang tidak dikenal atau versi protokol yang tidak didukung ditolak dengan jelas, tidak pernah diubah secara diam-diam."
     ],
     "table": {
      "head": [
       "Peristiwa",
       "Makna"
      ],
      "rows": [
       [
        "RUN_STARTED / RUN_FINISHED / RUN_ERROR",
        "Eksekusi tugas dimulai, berakhir, atau gagal"
       ],
       [
        "STEP_STARTED / STEP_FINISHED",
        "Batas satu langkah (alat atau penalaran)"
       ],
       [
        "TEXT_MESSAGE_START / CONTENT / END",
        "Tiga fase teks asisten yang dialirkan"
       ],
       [
        "REASONING_MESSAGE_*",
        "Tiga fase konten penalaran yang dialirkan"
       ],
       [
        "TOOL_CALL_START / ARGS / END / RESULT",
        "Awal, argumen, akhir, dan hasil panggilan alat"
       ],
       [
        "STATE_SNAPSHOT / STATE_DELTA",
        "Snapshot status bersama lengkap dan delta-nya (JSON Merge Patch)"
       ],
       [
        "MESSAGES_SNAPSHOT",
        "Snapshot daftar pesan"
       ],
       [
        "INTERRUPT_OPENED / INTERRUPT_RESOLVED",
        "Interupsi (persetujuan, …) dibuka dan diputuskan"
       ],
       [
        "ACTIVITY_SNAPSHOT / ACTIVITY_DELTA",
        "Snapshot kartu langsung browser dan delta-nya"
       ]
      ]
     }
    },
    {
     "h": "Interupsi & persetujuan",
     "body": [
      "Persetujuan, permintaan masuk, konfirmasi sensitif, dan pengambilalihan browser berbagi satu saluran interupsi/lanjut (jenis: approval / login / sensitive-confirm / takeover). Saat interupsi dibuka, eksekusi ditangguhkan dalam proses menunggu keputusan. Keputusan dikirimkan melalui POST /api/interrupts/:id/resume dengan keputusan approve / reject / edit (editedArgs wajib) / confirm / cancel, secara opsional dengan userSummary tentang apa yang dilakukan manusia; melanjutkan akan kembali ke eksekusi yang sama. Jika tidak ada yang memutuskan sebelum batas waktu, interupsi diselesaikan sebagai waktu habis dan gagal tertutup — tidak ada yang pernah disetujui secara bawaan."
     ]
    },
    {
     "h": "Mengembangkan plugin",
     "list": [
      "Tiga jalur instalasi: melalui tautan (url), melalui jalur lokal (path), atau bundel inline (bundle), semuanya melalui POST /api/plugins/install.",
      "Kepercayaan tanda tangan adalah gerbang keras: kunci publik penanda tangan harus ada di AF_PLUGIN_TRUSTED_KEYS (JSON: signer → kunci publik Ed25519 PEM). Daftar kosong bawaan menolak setiap instalasi; tidak ada sakelar untuk menonaktifkannya.",
      "Siklus hidup: install → grant (item demi item; bentuk grants yang tidak valid mengembalikan 400) → enable / disable → deprecate; pembaruan yang tertunda melewati review, lalu update dengan {accept}; pengaturan runtime ditulis melalui PUT settings.",
      "Plugin tidak pernah melihat nilai rahasia host: rahasia disuntikkan ke host sebagai AF_PLUGIN_SECRET_<NAME>; plugin merujuknya berdasarkan nama dan host melakukan panggilan atas nama mereka."
     ]
    },
    {
     "h": "Mengembangkan skill",
     "body": [
      "Skill adalah aset system-prompt berversi: teks prosedur yang, setelah diaktifkan untuk bot, bergabung ke perakitan system-prompt setiap giliran secara otomatis. Urutan perakitan bersifat tetap: baseline → memory → skills → intent note — skill adalah prosedur tetap dan berada sebelum catatan sementara giliran tersebut. Penyedia skill yang gagal tidak pernah memblokir eksekusi (giliran berlanjut tanpa teks skill)."
     ]
    },
    {
     "h": "Model lokal",
     "list": [
      "Adaptor Ollama berjalan di jalur lokal (AF_TRACK=local). Kemampuan model (dukungan alat, panjang konteks, …) dibaca kembali dari endpoint show Ollama dan diukur, bukan ditebak — model yang templatenya hanya untuk penyelesaian dinilai tidak layak untuk tugas alat, dengan alasannya dinyatakan.",
      "Manajemen pull: single-flight (satu pull dalam satu waktu), kemajuan dapat ditanyakan, dan cache kemampuan dibatalkan segera setelah pull selesai. Model yang belum terinstal tidak dapat dipilih.",
      "Embedding vektor: hanya diaktifkan ketika AF_EMBED_MODEL dan AF_EMBED_DIM keduanya ditetapkan; pemanggilan semantik dalam memori aktif bersamanya. Tanpa keduanya, memori hanya berjalan di jalur literal — ia tidak pernah berpura-pura melakukan pencarian semantik."
     ]
    },
    {
     "h": "Disiplin penulisan status",
     "body": [
      "Klien hanya boleh menulis status sesi secara prediktif: POST /api/sessions/:id/state dengan array JSON Patch (secara opsional baseSeq menandai urutan yang menjadi dasarnya). Server menerapkan patch secara percobaan pada salinan status otoritatif; jalur yang hilang, patch di luar rentang, atau bentuk yang tidak valid ditolak dengan 409, penolakan ditulis ke log audit, dan snapshot otoritatif disiarkan agar klien dapat memutar kembali. Klien tidak perlu — dan tidak boleh — mengubah status server secara langsung."
     ]
    }
   ]
  },
  "apiref": {
   "t": "Referensi API · Dokumentasi Bot Work",
   "h": "Referensi API",
   "sub": "Server protokol runtime BotWork, diverifikasi endpoint demi endpoint terhadap implementasinya (src/protocol/server.ts dalam framework).",
   "base": [
    "URL Dasar: alamat runtime Anda sendiri, http://127.0.0.1:8787 secara bawaan (AF_HOST / AF_PORT mengubahnya). Permintaan dan respons berbentuk JSON (kecuali stream peristiwa dan unduhan file); kesalahan menggunakan bentuk { error, message? } atau { error, issues? }.",
    "Autentikasi: API protokol dalam build saat ini tidak memiliki autentikasi token bawaan; identitas pemanggil ditetapkan oleh perakitan host. API ini dirancang untuk dijangkau hanya di loopback atau LAN tepercaya. Kunci API penyedia hanya ada di lingkungan proses runtime dan tidak pernah melewati API ini. Jika Anda memerlukan akses jaringan, letakkan reverse proxy terautentikasi Anda sendiri di depannya — jangan paparkan port secara langsung ke internet."
   ],
   "groups": [
    {
     "h": "Kesehatan & sesi",
     "rows": [
      [
       "GET",
       "/api/health",
       "Pemeriksaan keaktifan. Mengembalikan { status: \"ok\", protocol: 1, sessions: <current session count> }."
      ],
      [
       "GET",
       "/api/sessions",
       "Semua ringkasan sesi: { sessions: [{ id, status, runStatus?, summary?, messageCount, toolCallCount, updatedAt }] }."
      ],
      [
       "POST",
       "/api/sessions",
       "Buat sesi. Body dapat membawa { id } untuk memilih id (jika tidak, dibuat oleh server). Mengembalikan 201 { id }; id yang tidak valid mengembalikan 400 invalid-session-id."
      ]
     ]
    },
    {
     "h": "Eksekusi & peristiwa",
     "rows": [
      [
       "POST",
       "/api/sessions/:id/runs",
       "Mulai eksekusi. Body { task (required), taskKind: \"general\" | \"coding\" (default general), clientMsgId? }. Mengembalikan 202 { sessionId, accepted: true }. Sesi dengan eksekusi yang sedang berjalan mengembalikan 409 run-active; tidak ada mesin model yang dikonfigurasi mengembalikan 503 engine-unavailable; tugas kosong mengembalikan 400 task-required. Dengan clientMsgId (≤256 karakter) pengiriman bersifat idempoten per (session, key): pengulangan mengembalikan 202 { deduplicated: true, state } dan tidak pernah memulai eksekusi kedua — satu kunci berarti satu pengiriman, jangan gunakan kembali kunci untuk tugas baru."
      ],
      [
       "GET",
       "/api/sessions/:id/events",
       "Stream peristiwa SSE. Format wire: id: <seq> / event: <type> / data: <envelope JSON>. Kirim Last-Event-ID (atau ?fromSeq=) untuk memutar ulang celahnya; tanpa itu, snapshot dikirim terlebih dahulu. Baris komentar heartbeat setiap 15 detik. Amplop dan kosakata peristiwa: lihat “Peristiwa protokol” di dokumentasi pengembang."
      ],
      [
       "GET",
       "/api/sessions/:id/state",
       "Baca status sesi bersama lengkap: { state }."
      ],
      [
       "POST",
       "/api/sessions/:id/state",
       "Penulisan status prediktif. Body { patch: [JSON Patch ops], baseSeq? }. Berhasil: 200 { accepted: true }. Penolakan: 409 { error: \"state-write-rejected\", reason, path } ditambah siaran snapshot otoritatif; body tidak valid: 400 invalid-state-write."
      ]
     ]
    },
    {
     "h": "Interupsi (persetujuan)",
     "rows": [
      [
       "POST",
       "/api/interrupts/:id/resume",
       "Kirim keputusan. Body { decision: \"approve\" | \"reject\" | \"edit\" | \"confirm\" | \"cancel\", reason?, editedArgs? (required when decision=edit), userSummary?, approver? }. Berhasil: 200 { resolution }. Tidak valid: 400 invalid-resume; konflik status: 409. Keputusan waktu habis diselesaikan oleh server itu sendiri — tidak perlu panggilan."
      ]
     ]
    },
    {
     "h": "Katalog & plugin",
     "rows": [
      [
       "GET",
       "/api/catalog",
       "Katalog komponen generative-UI: { components: [...] } (digunakan oleh alat render dan klien yang menggambar kartu)."
      ],
      [
       "GET",
       "/api/plugins",
       "Plugin yang terinstal: { plugins: [plugin view] }. Tampilan plugin membawa id, name, version, state, trustTier, signer, manifestHash, description, manifest, grants, settings, source, dan lainnya."
      ],
      [
       "POST",
       "/api/plugins/install",
       "Instal plugin. Body adalah salah satu dari { url } (melalui tautan) / { path } (lokal) / { bundle } (inline). Berhasil: 200 { plugin }. Kegagalan validasi: 422 { error, message, issues? }. Tidak ada satu pun dari ketiganya: 400 install-source-required. Penanda tangan di luar daftar tepercaya ditolak (fail-closed)."
      ],
      [
       "GET",
       "/api/plugins/:id",
       "Satu tampilan plugin; plugin tidak ditemukan: 404 plugin-not-found."
      ],
      [
       "DELETE",
       "/api/plugins/:id",
       "Copot instalasi; mengembalikan tampilan plugin setelah pencopotan."
      ],
      [
       "POST",
       "/api/plugins/:id/grant",
       "Berikan izin item demi item. Body { grants } (tidak ada: 400 grants-required; bentuk tidak valid: 400)."
      ],
      [
       "POST",
       "/api/plugins/:id/enable",
       "Aktifkan plugin."
      ],
      [
       "POST",
       "/api/plugins/:id/disable",
       "Nonaktifkan plugin."
      ],
      [
       "POST",
       "/api/plugins/:id/deprecate",
       "Tandai sebagai usang."
      ],
      [
       "POST",
       "/api/plugins/:id/review",
       "Tinjau pembaruan yang tertunda."
      ],
      [
       "POST",
       "/api/plugins/:id/update",
       "Putuskan pembaruan. Body { accept: true | false }."
      ],
      [
       "PUT",
       "/api/plugins/:id/settings",
       "Tulis pengaturan plugin. Body { values: {...} } (atau objek pengaturan secara langsung)."
      ]
     ]
    },
    {
     "h": "Memori (antarmuka hanya-baca)",
     "rows": [
      [
       "GET",
       "/api/memory/status?botId=",
       "Status dan jumlah memori: { botId, status, counts }. botId secara bawaan adalah bot bawaan perakitan."
      ],
      [
       "GET",
       "/api/memory/blocks?botId=",
       "Blok memori residen: { botId, blocks: [{ label, description, value, chars, limit, resident, updatedAt }] }."
      ],
      [
       "GET",
       "/api/memory/facts?botId=&at=",
       "Status penyimpanan fakta saat ini: { botId, facts: [{ id, subject, predicate, object, validFrom, validTo, supersededBy, invalidatedReason, mergedFrom }], historyCount }. Dengan at (stempel waktu milidetik) ia mengembalikan fakta pada saat itu dan menggemakan at dalam respons."
      ]
     ]
    },
    {
     "h": "Unggahan & browser",
     "rows": [
      [
       "POST",
       "/api/uploads",
       "Siapkan satu file. Body adalah byte file mentah (bukan formulir); nama file dikirim dalam header x-file-name (terenkode URL) dan Content-Type menjadi mime. Batasnya 10MB per file; melebihinya: 413 upload-too-large. Berhasil: 201 { uploadId, name, size, mime, classification }."
      ],
      [
       "GET",
       "/api/uploads/:id",
       "Baca kembali file yang disiapkan berdasarkan ikatan persiapannya. Gambar dan teks yang dapat dibaca disajikan secara inline; semua lainnya (format aktif, executable) dipaksa menjadi unduhan lampiran dengan nosniff. Ketidakcocokan ikatan dan id yang hilang mengembalikan 404 upload-not-found yang sama."
      ],
      [
       "GET",
       "/api/viewer/ws",
       "Endpoint peningkatan WebSocket untuk kartu langsung browser (stream frame dan negosiasi pengambilalihan); hanya tersedia ketika antarmuka browser dirakit — permintaan HTTP biasa mendapatkan 501."
      ],
      [
       "GET",
       "/",
       "Halaman shell PWA (UI web milik runtime itu sendiri)."
      ]
     ]
    }
   ],
   "note": "Halaman ini hanya mencantumkan endpoint yang ada dalam build server protokol saat ini. Antarmuka yang tidak dirakit (plugins / memory / uploads / browser) menjawab 404 not-found di jalurnya — itu adalah perilaku yang diharapkan.",
   "byok": {
    "h": "Pakai API Anda",
    "body": [
     "Chat memakai API Anda: simpan konfigurasi (penyedia, model, endpoint dan kunci) di “My API” pusat akun dan semua bot memakainya, atau tempel kunci untuk satu percakapan.",
     "Urutan kunci tetap: pertama yang ditempel di percakapan, lalu “My API” tersimpan. Tanpa kunci yang bisa dipakai tidak bisa mengirim, tidak pernah beralih diam-diam ke model platform; kunci ditolak menghentikan dengan errornya."
    ],
    "list": [
     "Menyimpan berarti memverifikasi dulu: konfigurasi dicoba ke penyedia sebelum apa pun disimpan. Jika gagal, tidak ada yang disimpan dan alasannya dinyatakan dengan jelas — alamatnya tidak valid atau tidak aman, kuncinya ditolak, modelnya tidak ada di daftar penyedia, atau penyedianya tidak dapat dijangkau.",
     "Ada 12 pilihan: endpoint resmi dari 11 penyedia, ditambah satu endpoint khusus (alamat API apa pun yang kompatibel). Ollama yang berjalan di mesin Anda sendiri tidak ada dalam daftar — ia tinggal di mesin Anda, tempat situs ini tidak dapat menjangkaunya.",
     "Kunci Anda hanya dipakai, tidak pernah ditampilkan: setelah disimpan, halaman hanya menampilkan masker dan 4 karakter terakhir, dan kunci lengkap tidak pernah muncul di halaman atau catatan mana pun.",
     "Untuk mengganti model atau penyedia, Anda boleh mengosongkan kolom kunci: kosong berarti «pertahankan kunci yang sudah disimpan», dan kunci itu diverifikasi lagi sebelum perubahan disimpan.",
     "“Nonaktifkan dan hapus kunci” menghapus konfigurasi dan kunci bersama; hubungkan lagi untuk mengirim. Tidak ada keadaan nonaktif tapi disimpan."
    ]
   }
  }
 },
 "vi": {
  "metaT": "Tài liệu · Bot Work",
  "h": "Tài liệu Bot Work",
  "sub": "Hướng dẫn sử dụng, tài liệu cho nhà phát triển và tài liệu tham khảo API. Bắt đầu ngay trên web, hoặc cài môi trường chạy trên máy của bạn theo hướng dẫn sử dụng — rồi đi sâu hơn khi cần.",
  "cols": [
   [
    "Hướng dẫn người dùng",
    "Cài đặt, cấu hình nhà cung cấp, chạy nhiệm vụ đầu tiên của bạn. Dành cho mọi người dùng.",
    "/guide"
   ],
   [
    "Tài liệu cho nhà phát triển",
    "Kiến trúc, sự kiện giao thức, phát triển plugin & skill, mô hình cục bộ. Dành cho những người mở rộng framework.",
    "/dev"
   ],
   [
    "Tài liệu tham khảo API",
    "API HTTP + SSE của runtime BotWork (máy chủ giao thức), từng endpoint kèm tham số và định dạng.",
    "/api"
   ],
   [
    "API của bạn và mức dùng",
    "Cách kết nối API của bạn, xem mức dùng ở đâu, và cửa hàng cùng ví hoạt động thế nào.",
    "/quota"
   ]
  ],
  "quickT": "Bắt đầu nhanh (3 bước)",
  "quick": [
   [
    "Tải xuống & cài đặt",
    "Trên trang tải xuống, hãy chọn dòng “Gói framework” phù hợp với nền tảng của bạn; xác minh SHA-256 đã công bố trước khi giải nén."
   ],
   [
    "Cấu hình một mô hình",
    "Đặt AF_VENDOR, AF_MODEL và API key của nhà cung cấp cho tiến trình runtime (xem “Cấu hình nhà cung cấp” trong hướng dẫn). Ollama cục bộ không cần key."
   ],
   [
    "Mở giao diện và gửi một nhiệm vụ",
    "Theo mặc định, runtime phục vụ giao diện và API của nó tại 127.0.0.1:8787; hãy mở địa chỉ này để tạo phiên, gửi nhiệm vụ và quyết định các thẻ phê duyệt."
   ]
  ],
  "navHere": "Trang này",
  "guide": {
   "t": "Hướng dẫn người dùng · Tài liệu Bot Work",
   "h": "Hướng dẫn người dùng",
   "sub": "Từ cài đặt đến nhiệm vụ hoàn thành đầu tiên của bạn.",
   "blocks": [
    {
     "h": "Cài đặt trong ba bước",
     "steps": [
      [
       "Tải xuống",
       "Trên trang tải xuống, hãy chọn gói framework phù hợp với nền tảng của bạn. Các tình nguyện viên vận hành một nút thì chọn dòng “Gói nút (tình nguyện)” — hai dòng được liệt kê và xác minh riêng biệt."
      ],
      [
       "Xác minh",
       "Đối chiếu SHA-256 trong bản kê phát hành với tệp của bạn; kiểm tra chữ ký chạy tự động trong trình cài đặt. Không cài đặt nếu không khớp."
      ],
      [
       "Cài đặt & ghép nối",
       "Chạy trình cài đặt và ghép nối thiết bị với tài khoản Bot Work của bạn. Thiết bị sau đó được quản lý dưới tài khoản của bạn và có thể bị thu hồi bất cứ lúc nào trong Trung tâm tài khoản → Thiết bị đã đăng nhập."
      ]
     ]
    },
    {
     "h": "Khởi động runtime",
     "body": [
      "Máy khách được tích hợp sẵn runtime. Đối với hình thức thủ công (máy chủ, hoặc botwork.zip đã giải nén), hãy chạy máy chủ giao thức dưới một trình giám sát tiến trình:"
     ],
     "code": "pm2 start dist/src/server-main.js --name botwork\n# hoặc dùng CLI đi kèm làm dịch vụ: node dist/src/runtime/entry.js install && node dist/src/runtime/entry.js start",
     "list": [
      "Theo mặc định, nó lắng nghe tại 127.0.0.1:8787 (AF_HOST / AF_PORT thay đổi điều này); mở địa chỉ đó trong trình duyệt sẽ cho bạn giao diện PWA.",
      "Khi chưa cấu hình mô hình nào, dịch vụ vẫn khởi động, nhưng các lần chạy sẽ trả về 503 kèm thông báo rõ ràng engine-unavailable — hãy cấu hình nhà cung cấp trước (phần tiếp theo).",
      "Mọi thứ đều ở trên máy của bạn: AF_DATA_DIR (mặc định ./data) lưu nhật ký sự kiện và bộ nhớ; AF_WORKSPACE (mặc định ./workspace) là không gian làm việc của nhiệm vụ."
     ]
    },
    {
     "h": "Cấu hình nhà cung cấp",
     "body": [
      "Runtime chọn một nhà cung cấp và một mô hình thông qua các biến môi trường. Khởi động lại tiến trình sau khi thay đổi chúng. API key của nhà cung cấp chỉ đi vào môi trường của tiến trình runtime — nó không bao giờ truyền qua bất kỳ trang web hay API nào. Danh mục nhà cung cấp hiện có 13 dòng: 12 nhà cung cấp và một dòng nội bộ BotWork. Endpoint và giao thức của mỗi nhà cung cấp đám mây đã được kiểm chứng bằng probe tới ranh giới xác thực — thêm key thật để sử dụng (kiểm chứng trực tiếp bằng key thật tiến hành theo từng nhà cung cấp khi có thông tin xác thực); track Ollama cục bộ đã được kiểm chứng bằng các cuộc gọi thật:"
     ],
     "table": {
      "head": [
       "Nhà cung cấp",
       "Biến môi trường thông tin xác thực",
       "Ghi chú"
      ],
      "rows": [
       [
        "OpenAI\nAF_VENDOR=openai",
        "OPENAI_API_KEY",
        "API chính thức của OpenAI; Đã kiểm chứng truy cập tới ranh giới xác thực; kiểm chứng bằng key thật chờ thông tin xác thực"
       ],
       [
        "Anthropic · Claude\nAF_VENDOR=anthropic",
        "ANTHROPIC_API_KEY",
        "API chính thức của Anthropic; Messages API gốc (không qua lớp tương thích); Đã kiểm chứng truy cập tới ranh giới xác thực; kiểm chứng bằng key thật chờ thông tin xác thực"
       ],
       [
        "Google · Gemini\nAF_VENDOR=google",
        "GEMINI_API_KEY",
        "API chính thức của Google; Dùng endpoint chính thức của Google tương thích OpenAI; Đã kiểm chứng truy cập tới ranh giới xác thực; kiểm chứng bằng key thật chờ thông tin xác thực"
       ],
       [
        "xAI · Grok\nAF_VENDOR=xai",
        "XAI_API_KEY",
        "API chính thức của xAI; Đã kiểm chứng truy cập tới ranh giới xác thực; kiểm chứng bằng key thật chờ thông tin xác thực"
       ],
       [
        "Mistral AI\nAF_VENDOR=mistral",
        "MISTRAL_API_KEY",
        "API chính thức của Mistral AI; Đã kiểm chứng truy cập tới ranh giới xác thực; kiểm chứng bằng key thật chờ thông tin xác thực"
       ],
       [
        "Cohere · Command\nAF_VENDOR=cohere",
        "COHERE_API_KEY",
        "API chính thức của Cohere; Dùng API tương thích chính thức của Cohere (không phải định dạng gốc /v2); Đã kiểm chứng truy cập tới ranh giới xác thực; kiểm chứng bằng key thật chờ thông tin xác thực"
       ],
       [
        "DeepSeek\nAF_VENDOR=deepseek",
        "DEEPSEEK_API_KEY",
        "API chính thức của DeepSeek; Đã kiểm chứng truy cập tới ranh giới xác thực; kiểm chứng bằng key thật chờ thông tin xác thực"
       ],
       [
        "Alibaba Cloud · Qwen\nAF_VENDOR=qwen",
        "DASHSCOPE_API_KEY",
        "Alibaba Cloud DashScope (Qwen); Đã kiểm chứng truy cập tới ranh giới xác thực; kiểm chứng bằng key thật chờ thông tin xác thực"
       ],
       [
        "Moonshot AI · Kimi\nAF_VENDOR=kimi",
        "MOONSHOT_API_KEY",
        "Moonshot (Kimi); Đã kiểm chứng truy cập tới ranh giới xác thực; kiểm chứng bằng key thật chờ thông tin xác thực"
       ],
       [
        "Zhipu AI · GLM\nAF_VENDOR=glm",
        "GLM_API_KEY",
        "Zhipu GLM; Đã kiểm chứng truy cập tới ranh giới xác thực; kiểm chứng bằng key thật chờ thông tin xác thực"
       ],
       [
        "OpenRouter (aggregator)\nAF_VENDOR=openrouter",
        "OPENROUTER_API_KEY",
        "Bộ tổng hợp OpenRouter; Đã kiểm chứng truy cập tới ranh giới xác thực; kiểm chứng bằng key thật chờ thông tin xác thực"
       ],
       [
        "Ollama (local)\nAF_VENDOR=ollama",
        "OLLAMA_API_KEY",
        "Ollama cục bộ / mạng LAN; AF_TRACK phải là local; Track cục bộ đã kiểm chứng bằng cuộc gọi thật; chạy cục bộ không cần key"
       ],
       [
        "BotWork (in-house)\nAF_VENDOR=ollama (mô hình nội bộ)",
        "—",
        "Mô hình nội bộ được lưu trữ trên track Ollama cục bộ (GGUF); không có endpoint hay thông tin xác thực riêng. Đặt trước — đã kiểm chứng đường đăng ký"
       ]
      ]
     },
     "code": "AF_VENDOR=deepseek\nAF_MODEL=deepseek-chat\nAF_TRACK=chat\nDEEPSEEK_API_KEY=<your key>",
     "list": [
      "AF_TRACK là kênh theo dõi: chat cho các nhà cung cấp đám mây, local cho Ollama. Chọn sai kênh sẽ không tìm thấy adapter và lần chạy sẽ thất bại kèm lý do được ghi rõ.",
      "Tệp botwork.env.example đi kèm liệt kê mọi biến AF_* — hãy điền vào nguyên trạng."
     ]
    },
    {
     "h": "Dùng trên web (API của bạn)",
     "body": [
      "Nếu bạn không muốn cài môi trường chạy, hãy dùng ngay trên web: mở botswork.me là vào cửa sổ trò chuyện — đăng nhập bằng tài khoản Bot Work của bạn và bắt đầu. Các tác vụ do Bot Work của nền tảng chạy: nó có thể đọc các tệp bạn đính kèm và làm việc bằng công cụ, và các hành động rủi ro cao vẫn hiện thẻ phê duyệt trước để bạn quyết định.",
      "Trò chuyện web dùng API bạn kết nối: lưu cấu hình nhà cung cấp hoặc dán khóa cho một cuộc trò chuyện. Không có API của bạn thì không gửi; trang có mục kết nối và cửa hàng."
     ],
     "list": [
      "Cần đăng nhập: khách chưa đăng nhập chỉ xem được các trang công khai — trò chuyện, tải tệp lên và tạo bot đều cần tài khoản.",
      "Kết nối API trước khi gửi; mức dùng ở thẻ tài khoản bên và vòng cạnh ô nhập.",
      "Không gian làm việc giữ tệp bạn tải lên và trợ lý lưu, giới hạn mỗi tệp theo trang; đầy thì tải cái cần rồi xóa.",
      "Tệp và dữ liệu ở trên nền tảng. Nếu bạn quan tâm, dùng runtime cục bộ: dữ liệu không rời máy bạn.",
      "Lỗi kết nối, khóa sai hoặc không gian đầy được nêu rõ: không lặng lẽ giảm chất lượng, không mất tệp."
     ]
    },
    {
     "h": "Tham quan cửa sổ trò chuyện",
     "body": [
      "Trang trò chuyện là bề mặt chính của Bot Work, với cùng một bố cục trên máy tính và điện thoại: trên điện thoại, thanh bên trở thành ngăn kéo, mở từ nút ở góc trên bên trái."
     ],
     "steps": [
      [
       "Ba nút trên thanh trên cùng",
       "Bên trái là nút thanh bên. Ở giữa là ảnh đại diện và tên của bot hiện tại — chạm vào đó và các ảnh đại diện tròn của những bot khác sẽ trượt ra từ bên phải; chạm một cái để chuyển. Bánh răng ở bên phải mở cài đặt."
      ],
      [
       "Thanh bên",
       "Ở trên cùng là danh sách phiên: các phiên của mọi bot của bạn được liệt kê cùng nhau, mỗi hàng gắn thẻ bot sở hữu nó — chạm một hàng để nhảy tới đó. Dưới danh sách là các hàng điều hướng (Tài liệu, Cửa hàng, Cài đặt)."
      ],
      [
       "Tài khoản & mức dùng",
       "Cuối thanh bên là ảnh đại diện và tên; thẻ dưới hiện trạng thái API và mục mức dùng."
      ],
      [
       "Thanh nhập liệu",
       "Một thanh nhập liệu bằng kính trong suốt: chiếc kẹp giấy bên trái đính kèm tệp, chiếc máy bay giấy bên phải gửi đi. Tiến trình chảy vào cuộc trò chuyện trong lúc trợ lý làm việc, và các bước cần quyết định của bạn sẽ dừng lại chờ bạn."
      ]
     ]
    },
    {
     "h": "Các luồng nhiệm vụ phổ biến",
     "steps": [
      [
       "Gửi nhiệm vụ, quyết định phê duyệt",
       "Tạo một phiên trong giao diện, mô tả nhiệm vụ, và nhiệm vụ sẽ chạy. Tiến độ được truyền trực tiếp; các hành động rủi ro cao (xóa tệp, chạy lệnh, …) sẽ hiện thẻ phê duyệt (một interrupt) trước — không có gì được thực thi trừ khi bạn cho phép, và việc từ chối hoặc hết thời gian chờ cũng không bao giờ thực thi nó."
      ],
      [
       "Làm việc với tệp đính kèm",
       "Sử dụng nút đính kèm để tải tệp lên (10MB mỗi tệp). Tệp được lưu tạm trong runtime và được tham chiếu bằng id trong nhiệm vụ; các định dạng có thể chứa script chỉ được tải xuống và không bao giờ được mở nội tuyến trong trang."
      ],
      [
       "Để nó ghi nhớ",
       "Runtime giữ hai lớp bộ nhớ: các khối thường trú và một kho sự kiện. Các sự kiện đáng giữ được tự động trích xuất và có thể được gợi lại qua các phiên; bạn có thể kiểm tra những gì nó ghi nhớ trong chế độ xem bộ nhớ."
      ],
      [
       "Mở rộng bằng plugin",
       "Plugin được cài đặt từ một liên kết hoặc một gói cục bộ. Việc cài đặt kiểm tra chữ ký trước: chữ ký nằm ngoài danh sách tin cậy sẽ bị từ chối ngay lập tức. Sau khi cài đặt, bạn vẫn cấp quyền theo từng mục và bật plugin trước khi các phiên có thể gọi nó."
      ]
     ]
    },
    {
     "h": "Khắc phục sự cố",
     "list": [
      "Các lần chạy trả về 503 engine-unavailable: AF_VENDOR / AF_MODEL chưa được đặt — hãy đặt chúng và khởi động lại runtime.",
      "Không truy cập được Ollama: hãy đảm bảo Ollama đang chạy cục bộ (mặc định 127.0.0.1:11434) và AF_TRACK=local; sử dụng AF_OLLAMA_BASE cho một địa chỉ khác.",
      "Nếu không ai trả lời thẻ phê duyệt thì sao: theo mặc định, sau 120 giây nó sẽ được xử lý như hết thời gian chờ và đóng an toàn (fail closed) — nhiệm vụ không bao giờ bị treo mãi mãi. Điều chỉnh bằng AF_APPROVAL_TIMEOUT_MS."
     ]
    }
   ]
  },
  "quota": {
   "t": "Hạn mức & mức dùng · Bot Work",
   "h": "Hạn mức & mức dùng",
   "sub": "Bot Work không còn cung cấp mô hình lưu trữ hay gói đăng ký: trò chuyện dùng API của bạn và cửa hàng vẫn giữ. Trang này giải thích ai thu gì và mức dùng ở đâu.",
   "blocks": [
    {
     "h": "Ai thu gì",
     "body": [
      "Trò chuyện và công cụ dùng API bạn kết nối (BYOK). Nhà cung cấp thu theo quy định của họ; Bot Work không thu phí mô hình, không tín dụng hay hạn mức gói.",
      "Chưa kết nối API của bạn thì không gửi được: trang yêu cầu kết nối và không bao giờ lặng lẽ chuyển sang mô hình nền tảng. Lưu API trong cài đặt hoặc mua ở cửa hàng và kết nối như mô tả sản phẩm."
     ]
    },
    {
     "h": "Mô hình và giới hạn",
     "list": [
      "Mô hình khả dụng phụ thuộc nhà cung cấp và mô hình đã chọn; Bot Work không giới hạn mô hình theo cấp.",
      "Độ sâu suy nghĩ, công cụ và trình kết nối theo cài đặt trợ lý hiện tại, không liên quan gói.",
      "Giới hạn nhà cung cấp, số dư thấp hoặc khóa sai dừng chạy kèm lý do, không lặng lẽ đổi mô hình.",
      "Mức dùng hiện ở vòng cạnh ô nhập và trang đầy đủ, là đầu vào/đầu ra API của bạn.",
      "Sản phẩm cửa hàng, plugin và nạp ví là phí nền tảng, tách khỏi chi phí mô hình."
     ]
    },
    {
     "h": "Xem mức dùng ở đâu",
     "body": [
      "Sau khi đăng nhập, thẻ tài khoản cuối thanh bên và mục mức dùng hiện trạng thái API; trang đầy đủ hiện đầu vào/đầu ra theo cuộc trò chuyện và tổng."
     ],
     "list": [
      "Nhà cung cấp và mô hình đã kết nối",
      "Mức dùng đầu vào / đầu ra của cuộc trò chuyện này",
      "Số dư ví và đơn cửa hàng"
     ]
    },
    {
     "h": "Khi không kết nối hoặc mức dùng lạ",
     "list": [
      "Kiểm tra khóa, tên mô hình và điểm cuối, lưu lại để xác minh lại.",
      "Xác nhận số dư, giới hạn và khả dụng mô hình với nhà cung cấp.",
      "Mạng bị giới hạn có thể không mở điểm cuối; thử mạng khác, bản nháp vẫn giữ."
     ]
    }
   ]
  },
  "dev": {
   "t": "Tài liệu cho nhà phát triển · Tài liệu Bot Work",
   "h": "Tài liệu cho nhà phát triển",
   "sub": "Hình dạng của framework và các điểm mở rộng của nó. Ghi chú triển khai sâu hơn nằm trong docs/ của kho framework.",
   "blocks": [
    {
     "h": "Tổng quan kiến trúc",
     "list": [
      "Kernel: Lắp ráp Host + một EventLog. Mọi thay đổi trạng thái đều được ghi vào nhật ký; trạng thái phiên có thể được xây dựng lại từ đó — gốc rễ của phát lại khi kết nối lại và khôi phục sau sự cố.",
      "Gateway: lối ra duy nhất cho các lệnh gọi mô hình — định tuyến, ghi nhận thanh toán và một chuỗi chuyển đổi dự phòng (một nhà cung cấp ngừng hoạt động, lần chạy sẽ chuyển đổi ngay trong lượt, một cách rõ ràng).",
      "Access: mười hai adapter nhà cung cấp phía sau một hình dạng duy nhất; các đặc thù giao thức của từng nhà cung cấp (hình dạng luồng, mã lỗi, tuyên bố năng lực) được adapter của nó hấp thụ. Lắp ráp luồng khóa các lệnh gọi theo call id của nhà cung cấp.",
      "Protocol: một máy chủ giao thức HTTP + SSE dịch các sự kiện kernel thành một vốn từ sự kiện phù hợp với AG-UI, cộng với các endpoint phiên / lần chạy / interrupt / trạng thái (xem tài liệu tham khảo API).",
      "Tools: được phân cấp theo rủi ro; các hành động rủi ro cao phải vượt qua một interrupt phê duyệt trước khi thực thi.",
      "Memory: các khối thường trú + một kho sự kiện; trích xuất và hợp nhất gọi một mô hình nhỏ thông qua gateway, embedding sử dụng Ollama cục bộ (tùy chọn).",
      "Plugins: tin cậy chữ ký + một vòng đời cấp quyền; bí mật của plugin được host giữ — plugin thấy tên, không bao giờ thấy giá trị.",
      "Sandbox & browser: một môi trường thực thi bị hạn chế và một mặt trình duyệt có trình xem; thông tin xác thực sống trong một vault và không bao giờ được ghi vào đĩa ở phía framework."
     ]
    },
    {
     "h": "Sự kiện giao thức",
     "body": [
      "Phong bì sự kiện được cố định: { v: 1, seq, sessionId, runId?, timestamp, type }. seq tăng đơn điệu trong một phiên và làm neo cho phát lại khi kết nối lại. Phương tiện truyền là SSE: mỗi sự kiện được viết dưới dạng id: <seq>, event: <type>, data: <envelope JSON>. Kết nối lại bằng header Last-Event-ID (hoặc ?fromSeq=) để phát lại khoảng trống, sau đó chuyển sang trực tiếp; các kết nối không có tham số phát lại sẽ bắt đầu từ một ảnh chụp nhanh. Một dòng bình luận heartbeat được viết mỗi 15 giây. Các loại sự kiện không xác định hoặc phiên bản giao thức không được hỗ trợ sẽ bị từ chối rõ ràng, không bao giờ bị biến dạng âm thầm."
     ],
     "table": {
      "head": [
       "Sự kiện",
       "Ý nghĩa"
      ],
      "rows": [
       [
        "RUN_STARTED / RUN_FINISHED / RUN_ERROR",
        "Một lần chạy nhiệm vụ bắt đầu, kết thúc hoặc thất bại"
       ],
       [
        "STEP_STARTED / STEP_FINISHED",
        "Ranh giới của một bước đơn lẻ (công cụ hoặc suy luận)"
       ],
       [
        "TEXT_MESSAGE_START / CONTENT / END",
        "Ba giai đoạn của văn bản trợ lý được truyền phát"
       ],
       [
        "REASONING_MESSAGE_*",
        "Ba giai đoạn của nội dung suy luận được truyền phát"
       ],
       [
        "TOOL_CALL_START / ARGS / END / RESULT",
        "Bắt đầu, đối số, kết thúc và kết quả của một lệnh gọi công cụ"
       ],
       [
        "STATE_SNAPSHOT / STATE_DELTA",
        "Ảnh chụp nhanh toàn bộ trạng thái dùng chung và các delta (JSON Merge Patch)"
       ],
       [
        "MESSAGES_SNAPSHOT",
        "Một ảnh chụp nhanh của danh sách tin nhắn"
       ],
       [
        "INTERRUPT_OPENED / INTERRUPT_RESOLVED",
        "Một interrupt (phê duyệt, …) mở ra và được quyết định"
       ],
       [
        "ACTIVITY_SNAPSHOT / ACTIVITY_DELTA",
        "Ảnh chụp nhanh thẻ trực tiếp của trình duyệt và các delta"
       ]
      ]
     }
    },
    {
     "h": "Interrupt & phê duyệt",
     "body": [
      "Phê duyệt, lời nhắc đăng nhập, xác nhận nhạy cảm và tiếp quản trình duyệt dùng chung một kênh interrupt/resume (các loại: approval / login / sensitive-confirm / takeover). Khi một interrupt mở ra, lần chạy sẽ tạm dừng trong tiến trình để chờ quyết định. Quyết định được gửi qua POST /api/interrupts/:id/resume với decision approve / reject / edit (bắt buộc có editedArgs) / confirm / cancel, tùy chọn kèm userSummary về những gì con người đã làm; việc tiếp tục sẽ quay lại cùng một lần chạy. Nếu không ai quyết định trước thời hạn, nó sẽ được xử lý như hết thời gian chờ và đóng an toàn — không có gì từng được phê duyệt theo mặc định."
     ]
    },
    {
     "h": "Phát triển plugin",
     "list": [
      "Ba tuyến cài đặt: theo liên kết (url), theo đường dẫn cục bộ (path), hoặc gói nội tuyến (bundle), tất cả qua POST /api/plugins/install.",
      "Tin cậy chữ ký là một cổng cứng: khóa công khai của người ký phải nằm trong AF_PLUGIN_TRUSTED_KEYS (JSON: signer → khóa công khai Ed25519 dạng PEM). Danh sách trống mặc định từ chối mọi cài đặt; không có công tắc tắt.",
      "Vòng đời: install → grant (theo từng mục; hình dạng grants không đúng định dạng trả về 400) → enable / disable → deprecate; các cập nhật đang chờ đi qua review, sau đó update với {accept}; cài đặt runtime được ghi qua PUT settings.",
      "Plugin không bao giờ thấy giá trị bí mật của host: bí mật được tiêm vào host dưới dạng AF_PLUGIN_SECRET_<NAME>; plugin tham chiếu chúng bằng tên và host thực hiện cuộc gọi thay mặt chúng."
     ]
    },
    {
     "h": "Phát triển skill",
     "body": [
      "Một skill là một tài sản system-prompt có phiên bản: một văn bản quy trình mà, khi được bật cho một bot, sẽ tự động tham gia vào việc lắp ráp system-prompt của mọi lượt. Thứ tự lắp ráp được cố định: baseline → memory → skills → intent note — skill là quy trình thường trực và đứng trước các ghi chú tạm thời của lượt. Một nhà cung cấp skill bị lỗi không bao giờ chặn một lần chạy (lượt vẫn tiếp tục mà không có văn bản skill)."
     ]
    },
    {
     "h": "Mô hình cục bộ",
     "list": [
      "Adapter Ollama chạy trên kênh cục bộ (AF_TRACK=local). Năng lực của mô hình (hỗ trợ công cụ, độ dài ngữ cảnh, …) được đọc lại từ endpoint show của Ollama và được đo lường, không phải đoán — một mô hình mà template của nó chỉ dùng để hoàn thành (completion-only) sẽ bị đánh giá là không phù hợp cho các nhiệm vụ dùng công cụ, kèm lý do được nêu rõ.",
      "Quản lý pull: single-flight (chỉ một lần pull tại một thời điểm), tiến độ có thể truy vấn, và bộ đệm năng lực bị vô hiệu hóa ngay khi một lần pull kết thúc. Một mô hình chưa được cài đặt thì không thể được chọn.",
      "Vector embedding: chỉ được bật khi cả AF_EMBED_MODEL và AF_EMBED_DIM đều được đặt; gợi lại theo ngữ nghĩa trong bộ nhớ sẽ bật cùng với chúng. Không có chúng, bộ nhớ chỉ đi theo đường dẫn nguyên văn — nó không bao giờ giả vờ thực hiện tìm kiếm ngữ nghĩa."
     ]
    },
    {
     "h": "Kỷ luật ghi trạng thái",
     "body": [
      "Máy khách chỉ có thể ghi trạng thái phiên theo cách dự đoán: POST /api/sessions/:id/state với một mảng JSON Patch (tùy chọn baseSeq đánh dấu trình tự mà nó dựa trên). Máy chủ thử áp dụng bản vá trên một bản sao của trạng thái có thẩm quyền; một đường dẫn bị thiếu, một bản vá ngoài phạm vi hoặc một hình dạng không đúng định dạng sẽ bị từ chối với 409, việc từ chối được ghi vào nhật ký kiểm toán, và ảnh chụp nhanh có thẩm quyền được phát đi để máy khách có thể khôi phục lại. Máy khách không bao giờ cần — và không được — thay đổi trạng thái máy chủ trực tiếp."
     ]
    }
   ]
  },
  "apiref": {
   "t": "Tài liệu tham khảo API · Tài liệu Bot Work",
   "h": "Tài liệu tham khảo API",
   "sub": "Máy chủ giao thức runtime BotWork, được xác minh từng endpoint so với bản triển khai (src/protocol/server.ts trong framework).",
   "base": [
    "URL cơ sở: địa chỉ runtime của riêng bạn, mặc định http://127.0.0.1:8787 (AF_HOST / AF_PORT thay đổi điều này). Yêu cầu và phản hồi là JSON (ngoại trừ luồng sự kiện và tải tệp xuống); lỗi sử dụng hình dạng { error, message? } hoặc { error, issues? }.",
    "Xác thực: API giao thức trong bản dựng hiện tại không có xác thực token tích hợp; danh tính người gọi được cố định bởi quá trình lắp ráp host. Nó được thiết kế để chỉ có thể truy cập trên loopback hoặc một mạng LAN đáng tin cậy. API key của nhà cung cấp chỉ tồn tại trong môi trường của tiến trình runtime và không bao giờ truyền qua API này. Nếu bạn cần truy cập qua mạng, hãy đặt reverse proxy có xác thực của riêng bạn ở phía trước — không để lộ cổng trực tiếp ra internet."
   ],
   "groups": [
    {
     "h": "Kiểm tra sức khỏe & phiên",
     "rows": [
      [
       "GET",
       "/api/health",
       "Kiểm tra tính sống. Trả về { status: \"ok\", protocol: 1, sessions: <current session count> }."
      ],
      [
       "GET",
       "/api/sessions",
       "Tất cả tóm tắt phiên: { sessions: [{ id, status, runStatus?, summary?, messageCount, toolCallCount, updatedAt }] }."
      ],
      [
       "POST",
       "/api/sessions",
       "Tạo một phiên. Body có thể mang { id } để chọn id (nếu không, máy chủ sẽ tạo). Trả về 201 { id }; id không đúng định dạng trả về 400 invalid-session-id."
      ]
     ]
    },
    {
     "h": "Lần chạy & sự kiện",
     "rows": [
      [
       "POST",
       "/api/sessions/:id/runs",
       "Bắt đầu một lần chạy. Body { task (required), taskKind: \"general\" | \"coding\" (default general), clientMsgId? }. Trả về 202 { sessionId, accepted: true }. Một phiên đang có lần chạy sẽ trả về 409 run-active; chưa cấu hình engine mô hình trả về 503 engine-unavailable; nhiệm vụ rỗng trả về 400 task-required. Với clientMsgId (≤256 ký tự), việc gửi là idempotent theo (session, key): lần gửi lặp lại trả về 202 { deduplicated: true, state } và không bao giờ bắt đầu lần chạy thứ hai — một key có nghĩa là một lần gửi, đừng tái sử dụng key cho nhiệm vụ mới."
      ],
      [
       "GET",
       "/api/sessions/:id/events",
       "Luồng sự kiện SSE. Định dạng truyền: id: <seq> / event: <type> / data: <envelope JSON>. Gửi Last-Event-ID (hoặc ?fromSeq=) để phát lại khoảng trống; nếu không, một ảnh chụp nhanh sẽ được gửi trước. Dòng bình luận heartbeat mỗi 15s. Phong bì và vốn từ sự kiện: xem “Sự kiện giao thức” trong tài liệu cho nhà phát triển."
      ],
      [
       "GET",
       "/api/sessions/:id/state",
       "Đọc toàn bộ trạng thái phiên dùng chung: { state }."
      ],
      [
       "POST",
       "/api/sessions/:id/state",
       "Ghi trạng thái theo cách dự đoán. Body { patch: [JSON Patch ops], baseSeq? }. Thành công: 200 { accepted: true }. Từ chối: 409 { error: \"state-write-rejected\", reason, path } kèm phát đi ảnh chụp nhanh có thẩm quyền; body không đúng định dạng: 400 invalid-state-write."
      ]
     ]
    },
    {
     "h": "Interrupt (phê duyệt)",
     "rows": [
      [
       "POST",
       "/api/interrupts/:id/resume",
       "Gửi một quyết định. Body { decision: \"approve\" | \"reject\" | \"edit\" | \"confirm\" | \"cancel\", reason?, editedArgs? (required when decision=edit), userSummary?, approver? }. Thành công: 200 { resolution }. Không đúng định dạng: 400 invalid-resume; xung đột trạng thái: 409. Quyết định hết thời gian chờ do chính máy chủ xử lý — không cần gọi."
      ]
     ]
    },
    {
     "h": "Danh mục & plugin",
     "rows": [
      [
       "GET",
       "/api/catalog",
       "Danh mục thành phần UI tạo sinh: { components: [...] } (được công cụ render và các máy khách vẽ thẻ sử dụng)."
      ],
      [
       "GET",
       "/api/plugins",
       "Plugin đã cài đặt: { plugins: [plugin view] }. Một chế độ xem plugin mang theo id, name, version, state, trustTier, signer, manifestHash, description, manifest, grants, settings, source và nhiều hơn nữa."
      ],
      [
       "POST",
       "/api/plugins/install",
       "Cài đặt một plugin. Body là một trong { url } (theo liên kết) / { path } (cục bộ) / { bundle } (nội tuyến). Thành công: 200 { plugin }. Thất bại xác thực: 422 { error, message, issues? }. Không cung cấp cả ba: 400 install-source-required. Người ký nằm ngoài danh sách tin cậy sẽ bị từ chối (fail-closed)."
      ],
      [
       "GET",
       "/api/plugins/:id",
       "Một chế độ xem plugin; plugin bị thiếu: 404 plugin-not-found."
      ],
      [
       "DELETE",
       "/api/plugins/:id",
       "Gỡ cài đặt; trả về chế độ xem plugin sau khi gỡ cài đặt."
      ],
      [
       "POST",
       "/api/plugins/:id/grant",
       "Cấp quyền theo từng mục. Body { grants } (thiếu: 400 grants-required; hình dạng không đúng định dạng: 400)."
      ],
      [
       "POST",
       "/api/plugins/:id/enable",
       "Bật plugin."
      ],
      [
       "POST",
       "/api/plugins/:id/disable",
       "Tắt plugin."
      ],
      [
       "POST",
       "/api/plugins/:id/deprecate",
       "Đánh dấu đã lỗi thời."
      ],
      [
       "POST",
       "/api/plugins/:id/review",
       "Xem xét một cập nhật đang chờ."
      ],
      [
       "POST",
       "/api/plugins/:id/update",
       "Quyết định một cập nhật. Body { accept: true | false }."
      ],
      [
       "PUT",
       "/api/plugins/:id/settings",
       "Ghi cài đặt plugin. Body { values: {...} } (hoặc trực tiếp đối tượng cài đặt)."
      ]
     ]
    },
    {
     "h": "Bộ nhớ (mặt chỉ đọc)",
     "rows": [
      [
       "GET",
       "/api/memory/status?botId=",
       "Trạng thái bộ nhớ và số lượng: { botId, status, counts }. botId mặc định là bot mặc định của quá trình lắp ráp."
      ],
      [
       "GET",
       "/api/memory/blocks?botId=",
       "Các khối bộ nhớ thường trú: { botId, blocks: [{ label, description, value, chars, limit, resident, updatedAt }] }."
      ],
      [
       "GET",
       "/api/memory/facts?botId=&at=",
       "Trạng thái hiện tại của kho sự kiện: { botId, facts: [{ id, subject, predicate, object, validFrom, validTo, supersededBy, invalidatedReason, mergedFrom }], historyCount }. Với at (dấu thời gian mili giây), nó trả về các sự kiện tại thời điểm đó và phản hồi lại at trong phản hồi."
      ]
     ]
    },
    {
     "h": "Tải lên & trình duyệt",
     "rows": [
      [
       "POST",
       "/api/uploads",
       "Lưu tạm một tệp. Body là byte tệp thô (không phải form); tên tệp đi trong header x-file-name (đã mã hóa URL) và Content-Type trở thành mime. Giới hạn là 10MB mỗi tệp; vượt quá: 413 upload-too-large. Thành công: 201 { uploadId, name, size, mime, classification }."
      ],
      [
       "GET",
       "/api/uploads/:id",
       "Đọc lại một tệp đã lưu tạm theo ràng buộc lưu tạm của nó. Hình ảnh và văn bản có thể đọc được được phục vụ nội tuyến; mọi thứ còn lại (định dạng chủ động, tệp thực thi) bị buộc tải xuống dưới dạng tệp đính kèm với nosniff. Ràng buộc không khớp và id bị thiếu đều trả về cùng một 404 upload-not-found."
      ],
      [
       "GET",
       "/api/viewer/ws",
       "Endpoint nâng cấp WebSocket cho thẻ trực tiếp của trình duyệt (luồng khung hình và đàm phán tiếp quản); chỉ khả dụng khi mặt trình duyệt được lắp ráp — các yêu cầu HTTP thuần nhận 501."
      ],
      [
       "GET",
       "/",
       "Trang vỏ PWA (giao diện web riêng của runtime)."
      ]
     ]
    }
   ],
   "note": "Trang này chỉ liệt kê các endpoint tồn tại trong bản dựng hiện tại của máy chủ giao thức. Các mặt không được lắp ráp (plugins / memory / uploads / browser) sẽ trả lời 404 not-found trên đường dẫn của chúng — đó là hành vi dự kiến.",
   "byok": {
    "h": "Dùng API của bạn",
    "body": [
     "Trò chuyện dùng API của bạn: lưu cấu hình (nhà cung cấp, mô hình, điểm cuối và khóa) ở “My API” trong trung tâm tài khoản, mọi bot đều dùng, hoặc dán khóa cho một cuộc trò chuyện.",
     "Thứ tự khóa cố định: khóa dán trong cuộc trò chuyện trước, rồi “My API” đã lưu. Không khóa dùng được thì không gửi, không bao giờ lặng lẽ sang mô hình nền tảng; khóa bị từ chối dừng kèm lỗi."
    ],
    "list": [
     "Lưu là xác minh trước: cấu hình được thử với nhà cung cấp trước khi bất cứ thứ gì được lưu trữ. Nếu thất bại, không có gì được lưu và lý do được nêu rõ ràng — địa chỉ không hợp lệ hoặc không an toàn, khóa bị từ chối, mô hình không có trong danh sách của nhà cung cấp, hoặc không liên lạc được với nhà cung cấp.",
     "Có 12 lựa chọn: các endpoint chính thức của 11 nhà cung cấp, cộng một endpoint tùy chỉnh (bất kỳ địa chỉ API tương thích nào). Một Ollama chạy trên máy của bạn không có trong danh sách — nó nằm trên máy của bạn, nơi trang này không với tới được.",
     "Khóa của bạn chỉ được dùng, không bao giờ hiển thị: sau khi lưu, các trang chỉ hiện mặt nạ và 4 ký tự cuối, và khóa đầy đủ không bao giờ xuất hiện trên bất kỳ trang hay bản ghi nào.",
     "Để đổi mô hình hoặc nhà cung cấp, bạn có thể để trống ô khóa: để trống nghĩa là «giữ khóa đã lưu», và khóa đó được xác minh lại trước khi thay đổi được lưu trữ.",
     "“Tắt và xóa khóa” xóa cấu hình và khóa cùng nhau; kết nối lại để gửi tiếp. Không có trạng thái tắt nhưng giữ."
    ]
   }
  }
 }
};
