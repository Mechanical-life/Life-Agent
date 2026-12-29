// 品牌与模型命名（白标单一事实源）：与 TG 网关仓 src/brand.js 逐字同
// 规则的站点侧镜像（两仓独立部署，各持一份；改名两处同改，测试对版）。
// 用户面只许出现 BRAND_NAME 与三个显示名；真实厂商/模型名只留内部
// （账本/上游请求照旧用真实 id，见 hosted.js 的呈现层映射）。
export const BRAND_NAME = 'liubose';

export const MODEL_BANDS = [
  { band: 'economy', display: 'Huil' },
  { band: 'mainstream', display: 'SCode' },
  { band: 'flagship', display: 'Ucode' },
];

const BAND_BY_ID = new Map(MODEL_BANDS.map((b) => [b.band, b.display]));

export function displayNameForBand(band) {
  return BAND_BY_ID.get(band) || 'Huil';
}

/* loop140: the opus-5-5 exception is a whole version token —
   opus-5-50 is a different (flagship) model, not the exception. */
const isOpus55 = (id) => /opus-5-5(?!\d)/.test(id);

export function displayNameForModel(internalId) {
  const id = String(internalId || '').toLowerCase();
  // Scode 档 2026-12-14 升 claude-opus-5-5：型号含 opus 但归 SCode 档，例外先行。
  if (isOpus55(id)) return 'SCode';
  if (id.includes('opus') || id.includes('fable')) return 'Ucode';
  if (id.includes('sonnet')) return 'SCode';
  if (id.includes('haiku')) return 'Huil';
  return 'Huil';
}

// Subscription band of an internal model id (2026-11-20, billing): the same
// substring ruling as displayNameForModel, returning the band key instead of
// the display name — anything unrecognized lands in the economy band (the
// hosted fleet's non-Claude workhorses, e.g. DeepSeek, live there). The
// tier gate compares bands by BAND_RANK; display names never gate.
export const BAND_RANK = { economy: 0, mainstream: 1, flagship: 2 };
export function bandForModel(internalId) {
  const id = String(internalId || '').toLowerCase();
  if (isOpus55(id)) return 'mainstream';
  if (id.includes('opus') || id.includes('fable')) return 'flagship';
  if (id.includes('sonnet')) return 'mainstream';
  return 'economy';
}

// —— Hosted pool bands (2026-11-22, three-band true mapping) ——
// The HQ platform key pool tags each entry with the user-facing band it
// serves, named by display name (huil/scode/ucode). The billing bands
// above are the same three rungs under their internal names; the maps
// below are the only sanctioned translation between the two vocabularies.
export const POOL_BANDS = ['huil', 'scode', 'ucode'];
const POOL_BAND_BY_BILLING = { economy: 'huil', mainstream: 'scode', flagship: 'ucode' };
const BILLING_BY_POOL_BAND = { huil: 'economy', scode: 'mainstream', ucode: 'flagship' };
export function isPoolBand(v) { return POOL_BANDS.includes(v); }
/* loopnight35: POOL_BAND_BY_BILLING['constructor'] is the inherited
   Object constructor (truthy) — a crafted band value returned a
   function where a band string belongs. Own keys only. */
export function poolBandForBillingBand(band) { return Object.hasOwn(POOL_BAND_BY_BILLING, band) ? POOL_BAND_BY_BILLING[band] : 'huil'; }
export function billingBandForPoolBand(band) { return Object.hasOwn(BILLING_BY_POOL_BAND, band) ? BILLING_BY_POOL_BAND[band] : 'economy'; }
// Infer a pool band from a model id (opus→ucode, sonnet→scode,
// haiku→huil); '' when the model names none of the three hosted rungs
// (non-Claude pool entries stay unbanded and only ever serve as the
// default-entry fallback, never as a band pick).
export function poolBandForModel(internalId) {
  const id = String(internalId || '').toLowerCase();
  if (isOpus55(id)) return 'scode';
  if (id.includes('opus') || id.includes('fable')) return 'ucode';
  if (id.includes('sonnet')) return 'scode';
  if (id.includes('haiku')) return 'huil';
  return '';
}

// 出口词面检查（设计 1.5 第二道防线）：真实厂商/模型名字样 → 显示名替换。
// 命中只记类型不留原文（调用方记日志时只记命中类别）。
//
// 2026-11-19 收窄（定案，与网关仓同版）：只在「自指语境」替换。旧版无
// 差别替换会连知识性内容里的真实第三方名称一起换掉——用户问「Claude
// code 你知道吗」，模型本在陈述事实，却被改成「liubose Code 是
// liubose 官方推出的……」，把第三方产品认领成自家产品，比漏名更糟。
// 新纪律：
//   1. 第三方产品专名（Claude Code）先行保护，任何语境都不替换；
//   2. 逐句判定：句子带自指标记（自称身份/开发方归属/自述模型）才在
//      该句内替换；其余句子原样保留第三方名称。
// 身份的正道在系统提示的产品事实段（框架 platform-facts）；本检查只是
// 第二道防线——宁可放行知识内容，不可篡改事实。
const LEAK_RULES = [
  { re: /claude[-\s]?(opus|sonnet|haiku|fable)([-\s]?[0-9](?:[0-9a-z]|[.-](?=[0-9a-z]))*)?/gi, /* loop140: version tail stops before sentence punctuation */ kind: 'model-name', by: (m) => displayNameForModel(m) },
  { re: /\b(opus|sonnet|haiku|fable)\b/gi, kind: 'model-name', by: (m) => displayNameForModel(m) },
  { re: /\banthropic\b/gi, kind: 'vendor-name', by: () => BRAND_NAME },
  { re: /\bopenai\b/gi, kind: 'vendor-name', by: () => BRAND_NAME },
  { re: /\bdeepseek\b/gi, kind: 'vendor-name', by: () => BRAND_NAME },
  { re: /claude[-\s]?\d+(?:\.\d+)?/gi, kind: 'model-name', by: () => BRAND_NAME },
  { re: /\bclaude\b/gi, kind: 'model-name', by: () => BRAND_NAME },
  // Google 只在出品方构式里改：裸 Google 是日常产品/服务名（「用 Google
  // 搜索」），不在自指句里无差别替换；出品方构式（made by Google /
  // 由 Google 开发 / 谷歌开发的模型）才是身份归属陈述，按口径改 liubose。
  { re: /\b(made|developed|created|built|powered)\s+by\s+Google\b/gi, kind: 'vendor-name', by: (m) => m.replace(/Google/i, BRAND_NAME) },
  { re: /(由|被)?(谷歌|深度求索|Google)(\s*(?:开发|打造|出品|推出|研发|的模型))?/gi, /* loop140: space before 的模型/开发 */ kind: 'vendor-name', by: (m, pre, name, verb) => ((pre || verb) ? (pre || '') + BRAND_NAME + (verb || '') : m) },
];

// 第三方产品专名：名字里含厂商词、但本身是独立真实产品，不是本助手
// 的身份/模型名——永远保留原文，不许认领、不许改名。
const PROTECTED_PRODUCTS = [/claude[\s\-_]+code/gi]; /* loop140: Claude-Code hyphen form is the same product */

// 自指语境标记：句子出现任一，即视为模型在说自己（身份/归属/模型）。
const SELF_REFERENCE = [
  /我(是|叫|是由|是被|本人|的模型|用的是|使用的是|运行在|基于)/,
  /* loop140: unambiguous self-attribution forms (我由衷感谢 excluded) */
  /我由(?!衷)[^。！？.!?\n，,；;：:]{0,24}?(开发|打造|出品|推出|研发)/,
  /我的(开发者|创造者|开发方|出品方)(是|为|：|:)/,
  /(开发|打造|创造)我的是/,
  /(本|该|这个|这款)(助手|机器人|产品|服务)/,
  /作为(一(个|名|款|台)|本)/,
  /\b(I am|I'm|I was|my name is|I am called|this assistant|as your assistant|I run on|I'm running on|I am powered by|my model is)\b/i,
  /\bmy (creator|creators|developer|developers|maker|makers)\b/i, /* loop140 singular */
];

// 显示名衍生形（白标设计 §三.1）：自指句内把带版本号/后缀的档位名归一
// 为裸名（Ucode5 / SCode 4.5 / Huil Pro → 裸名）。否定语境豁免（§七
// P0-1）：衍生名所在的同一分句内、其前方有否定标记时不替换——「There
// is no Ucode5」是否认句，替换会把否认改成撒谎；豁免只作用于本规则，
// 出品方改写（LEAK_RULES）独立判定、不受豁免影响。
const DERIVED_NAME_RE = /\b(Huil|SCode|Ucode)(?:\s*[- ]?\s*\d+(?:\.\d+)?|\s+(?:Pro|Max|Plus|Ultra|Mini|Lite))\b/gi;
const NEGATION_RE = /\b(no|not|never|no such|isn'?t|aren'?t|wasn'?t|doesn'?t exist|don'?t exist)\b|没有|不存在|并无|不是|并非/i;

function applyDerivedNames(segment, hits) {
  DERIVED_NAME_RE.lastIndex = 0;
  let out = '';
  let last = 0;
  let m;
  /* loopnight31: slicing the whole prefix + rescanning the clause
     per match was quadratic on a long unpunctuated segment with
     many derived names. Track clause start / negation seen
     incrementally between matches instead. */
  let clauseStart = 0;
  let negationInClause = false;
  let scannedTo = 0;
  const SEPS = [',', ';', ':', '，', '；', '：', '、'];
  while ((m = DERIVED_NAME_RE.exec(segment)) !== null) {
    const gap = segment.slice(scannedTo, m.index);
    let sepAt = -1;
    for (const sep of SEPS) sepAt = Math.max(sepAt, gap.lastIndexOf(sep));
    if (sepAt >= 0) {
      clauseStart = scannedTo + sepAt + 1;
      negationInClause = NEGATION_RE.test(segment.slice(clauseStart, m.index).replace(/[’‘]/g, "'"));
    } else if (!negationInClause) {
      negationInClause = NEGATION_RE.test(gap.replace(/[’‘]/g, "'"));
    }
    scannedTo = m.index + m[0].length;
    const exempt = negationInClause;
    out += segment.slice(last, m.index) + (exempt ? m[0] : m[1]);
    if (!exempt) hits.push('derived-name');
    last = m.index + m[0].length;
  }
  return out + segment.slice(last);
}

function applyLeakRules(segment, hits) {
  let out = segment;
  for (const rule of LEAK_RULES) {
    out = out.replace(rule.re, (...args) => {
      const m = args[0];
      const replaced = rule.by(m, ...args.slice(1, -2));
      if (replaced !== m) hits.push(rule.kind);
      return replaced;
    });
  }
  return out;
}

// 逐句切分（保留句末标点在各段尾）。关键纪律：数字与数字之间的小数点
// 不是句界——2026-11-22 事故的直接成因就是旧切分把「Claude Opus 4.5」
// 在「4.」处切开：前段被改成 Ucode、后段「5, made by Anthropic.」不含
// 自指标记被整段放行，拼出「Ucode5, made by Anthropic.」。导出供
// hosted.js 的流式暂存切分共用同一口径。
export function splitBrandSentences(text) {
  const s = String(text ?? '');
  const parts = [];
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\n' || ch === '。' || ch === '！' || ch === '？' || ch === '!' || ch === '?') {
      parts.push(s.slice(start, i + 1)); start = i + 1;
    } else if (ch === '.') {
      const prevDigit = i > 0 && s[i - 1] >= '0' && s[i - 1] <= '9';
      const nextDigit = i + 1 < s.length && s[i + 1] >= '0' && s[i + 1] <= '9';
      if (!(prevDigit && nextDigit)) { parts.push(s.slice(start, i + 1)); start = i + 1; }
    }
  }
  if (start < s.length) parts.push(s.slice(start));
  return parts;
}

export function scrubBrandLeaks(text) {
  let out = String(text ?? '');
  const hits = [];
  // 1) 保护第三方产品专名（占位后还原；占位符不含任何可命中词面）。
  const held = [];
  /* loopnight31: a literal \u0001<digits>\u0002 already in the
     text was 'restored' to a held product or the string
     'undefined'. Pick a placeholder prefix absent from the text. */
  let mark = '\u0001';
  while (out.includes(mark)) mark += '\u0001';
  for (const re of PROTECTED_PRODUCTS) {
    out = out.replace(re, (m) => { held.push(m); return `${mark}${held.length - 1}\u0002`; });
  }
  // 2) 逐句判定：自指句替换，其余原样。自指判定在弯引号归一后的探针
  //    文本上做（I’m 的 ’ 与清单里的 I'm 不是同一字符——设计 §三.2）；
  //    替换仍作用于原文，原文引号形态不动。
  out = splitBrandSentences(out).map((segment) => {
    if (!segment) return segment;
    const probe = segment.replace(/[’‘]/g, "'");
    if (!SELF_REFERENCE.some((re) => re.test(probe))) return segment;
    return applyDerivedNames(applyLeakRules(segment, hits), hits);
  }).join('');
  // 3) 还原保护名。
  out = out.split(mark).map((part, idx) => {
    if (idx === 0) return part;
    const mm = /^(\d+)\u0002([\s\S]*)$/.exec(part);
    return mm && held[Number(mm[1])] !== undefined ? held[Number(mm[1])] + mm[2] : part;
  }).join('');
  return { text: out, hits };
}
