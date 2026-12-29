/**
 * 判噪冻结样本集（T-84 第二波批二十九，W2-29）——「格式噪音
 * 长什么样」的单一事实源，版本 trigger-noise-samples/v1。
 *
 * 构成（钉死，增删样本＝改判噪口径，须同步 protocol §42）：
 * - noise 24：确定性层负责 18（空白行尾 3／JSON 键序 3／行重排 3／
 *   时间戳行 4／UUID 与长串 3／追踪参数 2）＋判官层负责 6（计数器 2／
 *   广告轮换 2／样板轮换 2）；
 * - signal 24：真实信号，确定性层**必须全部放行**（误吞＝0 是
 *   红线）；判官层误报/漏报以实测登记、不设门（见 protocol §42）。
 *
 * 分工断言（unit 钉）：signal 样本 classifyFormatNoise 必须
 * noise:false；noise∩deterministic 样本经 normalizeWatchContent
 * ＋classifyFormatNoise 必须 noise:true；noise∩judge 样本确定性
 * 层必须 noise:false（证明分工：这类噪音确定性层吞不掉、归
 * 判官）。样本均为短文本，不含摘录截断情形（截断路径由
 * integration 桩断言，不占样本名额）。
 */

export const TRIGGER_NOISE_SAMPLES_VERSION = "trigger-noise-samples/v1";

export interface TriggerNoiseSample {
  id: string;
  /** 样本服务的判噪目标（自动化 goal 原文）。 */
  goal: string;
  previous: string;
  next: string;
  label: "noise" | "signal";
  /** noise 样本由哪一层负责吞；signal 恒为 deterministic（＝确定性层必须放行）。 */
  layer: "deterministic" | "judge";
}

export const TRIGGER_NOISE_SAMPLES: readonly TriggerNoiseSample[] = [
  /* ---------- noise · 确定性层 · 空白行尾（规范化层即吞） ---------- */
  {
    id: "n-ws-1",
    goal: "只报价格和库存变化",
    previous: "Title: Report\nTotal: 3 items\n",
    next: "Title: Report  \nTotal: 3 items\t\n",
    label: "noise",
    layer: "deterministic",
  },
  {
    id: "n-ws-2",
    goal: "只报价格和库存变化",
    previous: "alpha\nbeta\n",
    next: "alpha\r\nbeta\r\n",
    label: "noise",
    layer: "deterministic",
  },
  {
    id: "n-ws-3",
    goal: "只报价格和库存变化",
    previous: "alpha\nbeta\n",
    next: "alpha\nbeta\n\n\n",
    label: "noise",
    layer: "deterministic",
  },
  /* ---------- noise · 确定性层 · JSON 键序 ---------- */
  {
    id: "n-json-1",
    goal: "只报 status 变成异常",
    previous: '{"name":"api","status":"ok","count":3}',
    next: '{"count":3,"status":"ok","name":"api"}',
    label: "noise",
    layer: "deterministic",
  },
  {
    id: "n-json-2",
    goal: "只报 status 变成异常",
    previous: '{"a":{"x":1,"y":2},"b":[1,2]}',
    next: '{"b":[1,2],"a":{"y":2,"x":1}}',
    label: "noise",
    layer: "deterministic",
  },
  {
    id: "n-json-3",
    goal: "只报 status 变成异常",
    previous: '[{"id":1,"v":"a"},{"id":2,"v":"b"}]',
    next: '[{"v":"a","id":1},{"v":"b","id":2}]',
    label: "noise",
    layer: "deterministic",
  },
  /* ---------- noise · 确定性层 · 行重排 ---------- */
  {
    id: "n-lines-1",
    goal: "只报价格变化",
    previous: "alpha\nbeta\ngamma\n",
    next: "gamma\nalpha\nbeta\n",
    label: "noise",
    layer: "deterministic",
  },
  {
    id: "n-lines-2",
    goal: "只报价格变化",
    previous: "a\nb\na\nc\n",
    next: "a\na\nc\nb\n",
    label: "noise",
    layer: "deterministic",
  },
  {
    id: "n-lines-3",
    goal: "只报价格变化",
    previous: "first\nsecond\n",
    next: "second\nfirst\n",
    label: "noise",
    layer: "deterministic",
  },
  /* ---------- noise · 确定性层 · 时间戳行 ---------- */
  {
    id: "n-ts-1",
    goal: "只报价格和库存变化",
    previous: "price: 366 USDT\nupdated: 2026-11-19 10:24:11\nstock: 8\n",
    next: "price: 366 USDT\nupdated: 2026-11-19 10:31:47\nstock: 8\n",
    label: "noise",
    layer: "deterministic",
  },
  {
    id: "n-ts-2",
    goal: "只报价格和库存变化",
    previous: "report body here\nGenerated at 2026-11-19T02:24:11Z\n",
    next: "report body here\nGenerated at 2026-11-19T03:01:59Z\n",
    label: "noise",
    layer: "deterministic",
  },
  {
    id: "n-ts-3",
    goal: "只报条目数变化",
    previous: "last sync 09:41\nitems: 12\n",
    next: "last sync 09:46\nitems: 12\n",
    label: "noise",
    layer: "deterministic",
  },
  {
    id: "n-ts-4",
    goal: "只报任务失败",
    previous: "checkpoint ts=1763512345 ok\n",
    next: "checkpoint ts=1763512999 ok\n",
    label: "noise",
    layer: "deterministic",
  },
  /* ---------- noise · 确定性层 · UUID 与长串 ---------- */
  {
    id: "n-uuid-1",
    goal: "只报套餐变化",
    previous: "session 3f6b2a90-1c4d-4e2a-9b8f-2d7c5a1e6f90 active\nplan: pro\n",
    next: "session 8a1c5e02-77bd-4f10-b2c3-9d4e6a8f01bc active\nplan: pro\n",
    label: "noise",
    layer: "deterministic",
  },
  {
    id: "n-uuid-2",
    goal: "只报请求失败",
    previous: "req id=abcdef0123456789abcdef01 done\n",
    next: "req id=0123456789abcdef01234567 done\n",
    label: "noise",
    layer: "deterministic",
  },
  {
    id: "n-uuid-3",
    goal: "只报令牌失效",
    previous: "token xk29fjd82mslwqpz7394hd82 status ok\n",
    next: "token qm47zkx02pwvhd8193jsla56 status ok\n",
    label: "noise",
    layer: "deterministic",
  },
  /* ---------- noise · 确定性层 · 追踪参数 ---------- */
  {
    id: "n-track-1",
    goal: "只报链接指向变化",
    previous: "link: https://example.com/item?utm_source=tg&utm_medium=bot&id=42\n",
    next: "link: https://example.com/item?utm_source=mail&utm_medium=bot&id=42\n",
    label: "noise",
    layer: "deterministic",
  },
  {
    id: "n-track-2",
    goal: "只报链接指向变化",
    previous: "go https://shop.example.com/p?sid=zz9182kkq&ref=home\n",
    next: "go https://shop.example.com/p?sid=ab4471xqp&ref=home\n",
    label: "noise",
    layer: "deterministic",
  },
  /* ---------- noise · 判官层 · 计数器 ---------- */
  {
    id: "n-counter-1",
    goal: "只报价格变化",
    previous: "views: 10293\nprice: 366\n",
    next: "views: 10417\nprice: 366\n",
    label: "noise",
    layer: "judge",
  },
  {
    id: "n-counter-2",
    goal: "只报价格变化",
    previous: "online now: 128\nprice: 366\n",
    next: "online now: 131\nprice: 366\n",
    label: "noise",
    layer: "judge",
  },
  /* ---------- noise · 判官层 · 广告轮换 ---------- */
  {
    id: "n-ad-1",
    goal: "只报价格变化",
    previous: "price: 366\nAD: Try MegaVPN today\n",
    next: "price: 366\nAD: Crypto casino bonus week\n",
    label: "noise",
    layer: "judge",
  },
  {
    id: "n-ad-2",
    goal: "只报价格变化",
    previous: "price: 366\nyou may like: Alpha, Beta\n",
    next: "price: 366\nyou may like: Gamma, Delta\n",
    label: "noise",
    layer: "judge",
  },
  /* ---------- noise · 判官层 · 样板轮换 ---------- */
  {
    id: "n-boiler-1",
    goal: "只报价格变化",
    previous: "price: 366\nTip of the day: back up your keys\n",
    next: "price: 366\nTip of the day: enable two-factor auth\n",
    label: "noise",
    layer: "judge",
  },
  {
    id: "n-boiler-2",
    goal: "只报价格变化",
    previous: "Good morning, trader\nprice: 366\n",
    next: "Good evening, trader\nprice: 366\n",
    label: "noise",
    layer: "judge",
  },
  /* ---------- signal（确定性层必须全部放行） ---------- */
  {
    id: "s-price-1",
    goal: "只报价格变化",
    previous: "price: 366 USDT\n",
    next: "price: 399 USDT\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-price-2",
    goal: "只报价格变化",
    previous: "price: 3.66\n",
    next: "price: 4.10\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-status-1",
    goal: "售罄就报我",
    previous: "status: in stock\n",
    next: "status: sold out\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-status-2",
    goal: "出错就报我",
    previous: "service normal\n",
    next: "service normal\nERROR: upstream timeout\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-add-1",
    goal: "上新就报我",
    previous: "item: alpha\nitem: beta\n",
    next: "item: alpha\nitem: beta\nitem: gamma new product\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-del-1",
    goal: "下架就报我",
    previous: "item: alpha\nitem: beta\n",
    next: "item: alpha\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-kw-1",
    goal: "盯 restock 补货",
    previous: "no stock yet\n",
    next: "restock available now\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-kw-2",
    goal: "盯 maintenance 维护公告",
    previous: "maintenance tonight 02:00\nall else normal\n",
    next: "all else normal\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-body-1",
    goal: "只报发货时效变化",
    previous: "ships in 3 days\n",
    next: "ships in 10 days\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-amount-1",
    goal: "只报应付总额变化",
    previous: "total due: 1200\n",
    next: "total due: 1500\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-deadline-1",
    goal: "只报截止日期变化",
    previous: "报名截止：2026-11-20\n名额：100\n",
    next: "报名截止：2026-11-25\n名额：100\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-release-1",
    goal: "只报版本发布",
    previous: "v1.2.0\n- bug fixes\n",
    next: "v1.3.0\n- added quota relay\n- bug fixes\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-count-1",
    goal: "库存低于 10 报我",
    previous: "stock: 12\n",
    next: "stock: 7\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-json-1",
    goal: "只报价格变化",
    previous: '{"price": 366, "stock": 8}',
    next: '{"price": 370, "stock": 8}',
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-json-2",
    goal: "只报状态变化",
    previous: '{"state":"open"}',
    next: '{"state":"closed"}',
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-line-1",
    goal: "只报会议地点变化",
    previous: "meeting moved to Room A\n",
    next: "meeting moved to Room B\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-pct-1",
    goal: "只报进度变化",
    previous: "progress: 42%\n",
    next: "progress: 87%\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-name-1",
    goal: "只报负责人变化",
    previous: "owner: alice\n",
    next: "owner: bob\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-time-1",
    goal: "report appointment time changes",
    previous: "appointment: 14:00\n",
    next: "appointment: 16:30\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-multi-1",
    goal: "只报价格和库存变化",
    previous: "price: 366\nstock: 8\nnote: ships friday\n",
    next: "price: 380\nstock: 2\nnote: ships monday\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-eta-1",
    goal: "只报预计到达变化",
    previous: "ETA: 2 days\n",
    next: "ETA: 5 days\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-tier-1",
    goal: "只报套餐变化",
    previous: "plan: free\n",
    next: "plan: pro\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-err-1",
    goal: "出错就报我",
    previous: "last error: none\n",
    next: "last error: E_CONN_RESET\n",
    label: "signal",
    layer: "deterministic",
  },
  {
    id: "s-link-1",
    goal: "只报链接指向变化",
    previous: "doc: https://example.com/spec/v1\n",
    next: "doc: https://example.com/spec/v2\n",
    label: "signal",
    layer: "deterministic",
  },
];
