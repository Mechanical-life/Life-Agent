// 输入框提及段（T-166 一期，设计稿 composer-mention-delegation-
// design-2026-11-30）：主人亲笔在输入框里写下的 @/# 段的线上形
// 状与受理侧卫生——段由发送面（网页 composer 的选择器芯片／TG
// 网关的文本解析器，同一份段解析规则）铸造，随 run 发起载荷进
// 框架；框架只做形状卫生与登记，语义（段→ask/delegate 映射、
// 发起门档位判定）在受理与管线侧（delegation-gate）。
//
// 形状纪律（与名册快照同科）：坏条目丢弃、不许整 run 打回——
// 段缺一条只是那一段不成立（回落普通正文口径），run 本身照常。
// 段数上限与设计 §四.4 定版一致：单聊面 @＋# 合计 ≤5。

/** 一条提及段：触发符＋绑定执行者＋任务文本＋原文（审计/引用用）。 */
export interface ComposerSegment {
  /** "@"＝召唤（ask 形态）；"#"＝外包（delegate 形态）。 */
  sigil: "@" | "#";
  /** 绑定执行者 id（内部 botId／外部 ext_ ref）；TG 文本轨只有名字时缺省。 */
  targetId?: string;
  /** 绑定执行者显示名（选择器点选时的名字；TG 轨的解析键）。 */
  targetName?: string;
  /** 段的任务文本（芯片后到下一段起始/文末，首尾空白已裁）。 */
  task: string;
  /** 段的原文（触发符＋名字＋任务文本，主人亲笔逐字——档一 orderQuote 的核对底本）。 */
  raw: string;
}

/** 单条消息提及段数上限（设计 §四.4 定版）。 */
export const COMPOSER_SEGMENT_MAX = 5;

const SEGMENT_TASK_MAX_CHARS = 2_000;
const SEGMENT_RAW_MAX_CHARS = 2_200;
const SEGMENT_TARGET_ID_MAX_CHARS = 128;
const SEGMENT_TARGET_NAME_MAX_CHARS = 120;

/**
 * run 载荷里的 composerSegments 形状卫生：非数组按未传处理；
 * 逐条校验（sigil 合法、task 非空、长度封顶、控制字符清掉），
 * 坏条目丢弃；总数截到 COMPOSER_SEGMENT_MAX。返回值 undefined
 * ＝发送方没报或一条都没剩下（与未传同义，消费面按缺省走）。
 */
const SEGMENT_SCAN_MAX = 256;
const GRANT_SCAN_MAX = 1024;
/* loop141: bidi/zero-width ride the same strip as the sites copies
   (loopnight31) — a segment task/name/raw is shown on approval
   surfaces, where U+202E visually forges who/what is approved.
   ZWJ/ZWNJ stay so emoji sequences survive. */
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;
const ID_BAD = /[\s\u0000-\u001f\u007f\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/;

/* loop145: same case fold as the sites parse copies (loop144/145)
   — a fold-typed raw name (@STRASSE for Straße) is the parse
   producer shape; plain lowercase compare rejected it here too and
   the framework rewrote the owner's typed raw. */
/* loop146: CaseFolding remainder table, mirrors sites copies. */
const FOLD146: Record<string, string> = {
  "\u0149": "\u02bc\u006e", "\u01f0": "\u006a\u030c", "\u0345": "\u03b9", "\u0390": "\u03b9\u0308\u0301", "\u03b0": "\u03c5\u0308\u0301", "\u03d0": "\u03b2",
  "\u03d1": "\u03b8", "\u03d5": "\u03c6", "\u03d6": "\u03c0", "\u03f0": "\u03ba", "\u03f1": "\u03c1", "\u03f5": "\u03b5",
  "\u0587": "\u0565\u0582", "\u1c80": "\u0432", "\u1c81": "\u0434", "\u1c82": "\u043e", "\u1c83": "\u0441", "\u1c84": "\u0442",
  "\u1c85": "\u0442", "\u1c86": "\u044a", "\u1c87": "\u0463", "\u1c88": "\ua64b", "\u1e96": "\u0068\u0331", "\u1e97": "\u0074\u0308",
  "\u1e98": "\u0077\u030a", "\u1e99": "\u0079\u030a", "\u1e9a": "\u0061\u02be", "\u1e9b": "\u1e61", "\u1f50": "\u03c5\u0313", "\u1f52": "\u03c5\u0313\u0300",
  "\u1f54": "\u03c5\u0313\u0301", "\u1f56": "\u03c5\u0313\u0342", "\u1f80": "\u1f00\u03b9", "\u1f81": "\u1f01\u03b9", "\u1f82": "\u1f02\u03b9", "\u1f83": "\u1f03\u03b9",
  "\u1f84": "\u1f04\u03b9", "\u1f85": "\u1f05\u03b9", "\u1f86": "\u1f06\u03b9", "\u1f87": "\u1f07\u03b9", "\u1f90": "\u1f20\u03b9", "\u1f91": "\u1f21\u03b9",
  "\u1f92": "\u1f22\u03b9", "\u1f93": "\u1f23\u03b9", "\u1f94": "\u1f24\u03b9", "\u1f95": "\u1f25\u03b9", "\u1f96": "\u1f26\u03b9", "\u1f97": "\u1f27\u03b9",
  "\u1fa0": "\u1f60\u03b9", "\u1fa1": "\u1f61\u03b9", "\u1fa2": "\u1f62\u03b9", "\u1fa3": "\u1f63\u03b9", "\u1fa4": "\u1f64\u03b9", "\u1fa5": "\u1f65\u03b9",
  "\u1fa6": "\u1f66\u03b9", "\u1fa7": "\u1f67\u03b9", "\u1fb2": "\u1f70\u03b9", "\u1fb3": "\u03b1\u03b9", "\u1fb4": "\u03ac\u03b9", "\u1fb6": "\u03b1\u0342",
  "\u1fb7": "\u03b1\u0342\u03b9", "\u1fbe": "\u03b9", "\u1fc2": "\u1f74\u03b9", "\u1fc3": "\u03b7\u03b9", "\u1fc4": "\u03ae\u03b9", "\u1fc6": "\u03b7\u0342",
  "\u1fc7": "\u03b7\u0342\u03b9", "\u1fd2": "\u03b9\u0308\u0300", "\u1fd3": "\u03b9\u0308\u0301", "\u1fd6": "\u03b9\u0342", "\u1fd7": "\u03b9\u0308\u0342", "\u1fe2": "\u03c5\u0308\u0300",
  "\u1fe3": "\u03c5\u0308\u0301", "\u1fe4": "\u03c1\u0313", "\u1fe6": "\u03c5\u0342", "\u1fe7": "\u03c5\u0308\u0342", "\u1ff2": "\u1f7c\u03b9", "\u1ff3": "\u03c9\u03b9",
  "\u1ff4": "\u03ce\u03b9", "\u1ff6": "\u03c9\u0342", "\u1ff7": "\u03c9\u0342\u03b9", "\ufb13": "\u0574\u0576", "\ufb14": "\u0574\u0565", "\ufb15": "\u0574\u056b",
  "\ufb16": "\u057e\u0576", "\ufb17": "\u0574\u056d",
};
const FOLD146_RE = /[\u0149\u01f0\u0345\u0390\u03b0\u03d0\u03d1\u03d5\u03d6\u03f0\u03f1\u03f5\u0587\u1c80\u1c81\u1c82\u1c83\u1c84\u1c85\u1c86\u1c87\u1c88\u1e96\u1e97\u1e98\u1e99\u1e9a\u1e9b\u1f50\u1f52\u1f54\u1f56\u1f80\u1f81\u1f82\u1f83\u1f84\u1f85\u1f86\u1f87\u1f90\u1f91\u1f92\u1f93\u1f94\u1f95\u1f96\u1f97\u1fa0\u1fa1\u1fa2\u1fa3\u1fa4\u1fa5\u1fa6\u1fa7\u1fb2\u1fb3\u1fb4\u1fb6\u1fb7\u1fbe\u1fc2\u1fc3\u1fc4\u1fc6\u1fc7\u1fd2\u1fd3\u1fd6\u1fd7\u1fe2\u1fe3\u1fe4\u1fe6\u1fe7\u1ff2\u1ff3\u1ff4\u1ff6\u1ff7\ufb13\ufb14\ufb15\ufb16\ufb17]/g;
const foldName145 = (s: string): string => s.normalize("NFKC").toLowerCase() /* loop149: fullwidth name fold, mirrors sites */
  .replace(/ς/g, "σ").replace(/ß/g, "ss")
  .replace(/ﬀ/g, "ff").replace(/ﬁ/g, "fi").replace(/ﬂ/g, "fl")
  .replace(/ﬃ/g, "ffi").replace(/ﬄ/g, "ffl")
  .replace(/ﬅ/g, "st").replace(/ﬆ/g, "st")
  .replace(/ſ/g, "s").replace(/µ/g, "μ").replace(/ϲ/g, "σ")
  .replace(/i\u0307/g, "i").replace(/\u0307/g, "")
  .replace(/ı/g, "i") /* loop147: Turkish dotless i, mirrors sites fold */
  .replace(FOLD146_RE, (c) => FOLD146[c] ?? c); /* loop146 */

/* loop142: strict raw shape check (see sanitize). Name compare is
   case-insensitive (TG typed case); id-only segments may carry a
   single-token name or the resynthesized '# task' form. */
function rawMatchesSegment(
  sigil: string,
  cleanName: string,
  task: string,
  rawClean: string,
): boolean {
  const rawSigil149 = rawClean[0] === "＠" ? "@" : rawClean[0] === "＃" ? "#" : rawClean[0];
  if (!rawClean || rawSigil149 !== sigil) return false; /* loop149: fullwidth-typed raw, mirrors sites */
  if (cleanName) {
    const want = foldName145(cleanName); /* loop145 */
    if (!want) return false;
    let acc = "";
    let j = 1;
    while (j < rawClean.length && acc.length < want.length) {
      acc += foldName145(rawClean.charAt(j));
      j += 1;
      if (!want.startsWith(acc)) break;
    }
    if (acc !== want) return false;
    while (j < rawClean.length && rawClean[j] === "\u0307") j += 1;
    const rest = rawClean.slice(j);
    return /^\s/.test(rest) && rest.replace(/^\s+/, "") === task;
  }
  const rest = rawClean.slice(1);
  if (/^\s/.test(rest)) return rest.replace(/^\s+/, "") === task;
  const m = /^\S+\s+/.exec(rest);
  return !!m && rest.slice(m[0].length) === task;
}

export function sanitizeComposerSegments(
  raw: unknown,
  opts152?: { max?: number; indexSink?: number[] },
): ComposerSegment[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ComposerSegment[] = [];
  /* loop152: opts.max/indexSink mirror the sites copies (hosted
     budget allocation); default cap unchanged. */
  const max152 = opts152 && Number.isFinite(opts152.max)
    ? Math.min(SEGMENT_SCAN_MAX, Math.max(0, Math.floor(opts152.max as number)))
    : COMPOSER_SEGMENT_MAX;
  const indexSink152 = opts152 && Array.isArray(opts152.indexSink) ? opts152.indexSink : null;
  // loop93: 先截 5 条再过滤时，前 5 条坏账会把第 6 条好段挤掉
  // （坏条目丢弃纪律失效）；改为扫到凑满上限为止（扫描有界防灌）。
  for (let idx152 = 0; idx152 < Math.min(raw.length, SEGMENT_SCAN_MAX); idx152++) {
    const item: unknown = raw[idx152];
    if (out.length >= max152) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const seg = item as Record<string, unknown>;
    /* loop152: fullwidth sigil field (＠/＃ from a CJK IME)
       normalizes to ASCII, mirrors sites — the segment used to
       drop silently at this gate even though parse (loop149)
       and the $ extract (loop150) accept the fullwidth forms. */
    const sigil152 = seg.sigil === "＠" ? "@" : seg.sigil === "＃" ? "#" : seg.sigil;
    if (sigil152 !== "@" && sigil152 !== "#") continue;
    if (typeof seg.task !== "string" || seg.task.length > SEGMENT_TASK_MAX_CHARS * 4) continue; /* loop143: sites pre-bound mirror */
    const task = seg.task.replace(CONTROL_CHARS, "").trim();
    /* loop143: task cap counts codepoints like name/raw (sites mirror) */
    if (!task || [...task].length > SEGMENT_TASK_MAX_CHARS) continue;
    // loop93: targetName 先清控制字符（换行/响铃旧口径原样进段与
    // 合成 raw）；raw 须包含 task 原文才认亲笔原文，否则重合成
    // ——raw 与 task 不一致的段审计引文无从核对。截断按码点。
    /* loop143: cap the name before raw matching/resynthesis (sites
       mirror) — uncapped, it rode into the resynthesized raw over
       the raw cap and sanitize was not idempotent. */
    const cleanName = [
      ...(typeof seg.targetName === "string"
        ? seg.targetName.replace(/[\u0000-\u001f\u007f\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, "").trim() /* loop141 */
        : ""),
    ].slice(0, SEGMENT_TARGET_NAME_MAX_CHARS).join("");
    const rawClean =
      typeof seg.raw === "string" && seg.raw.trim()
        ? [...seg.raw.slice(0, SEGMENT_RAW_MAX_CHARS * 2).replace(CONTROL_CHARS, "").trim()] /* loop141: pre-bound mirror */
            .slice(0, SEGMENT_RAW_MAX_CHARS)
            .join("")
        : "";
    const segment: ComposerSegment = {
      sigil: sigil152, /* loop152: normalized */
      task,
      /* loop142: raw must be exactly sigil+name+whitespace+task
         (picker marker / TG parse slice / prior resynthesis);
         merely containing the task kept forged extra text, a
         wrong sigil, or another name in the audit/orderQuote
         base. Anything else resynthesizes from the cleaned name. */
      raw: rawMatchesSegment(sigil152, cleanName, task, rawClean)
        ? rawClean
        : `${sigil152}${cleanName} ${task}`,
    };
    if (
      typeof seg.targetId === "string" &&
      seg.targetId &&
      seg.targetId.length <= SEGMENT_TARGET_ID_MAX_CHARS &&
      !ID_BAD.test(seg.targetId) /* loop141 */
    ) {
      segment.targetId = seg.targetId;
    }
    if (cleanName) {
      segment.targetName = [...cleanName].slice(0, SEGMENT_TARGET_NAME_MAX_CHARS).join("");
    }
    // 既无 id 又无名＝绑定不到任何执行者，不成段。
    if (segment.targetId === undefined && segment.targetName === undefined) continue;
    out.push(segment);
    if (indexSink152) indexSink152.push(idx152); /* loop152 */
  }
  return out.length ? out : undefined;
}

/**
 * 常设授权（发起门档三）的线上形状：站点设置面建/撤、随 run 载
 * 荷快照喂入（与名册快照同通道同纪律：按 run 铸造、run 内不变、
 * 变更下 run 起生效）。toBotId="*"＝可派给任意兄弟（仅内部目标
 * 生效，外部目标永不吃常设授权——判定在 delegation-gate）。
 */
export interface StandingDelegationGrant {
  fromBotId: string;
  toBotId: string;
}

export const STANDING_GRANT_MAX = 64;

/** delegationGrants 载荷卫生：与段同纪律（坏条目丢弃、非数组按未传）。 */
export function sanitizeStandingDelegationGrants(raw: unknown): StandingDelegationGrant[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: StandingDelegationGrant[] = [];
  const seen = new Set<string>();
  // loop93: 同段——坏账不占名额（扫描有界）；重复授权去重；
  // 自授权与 from="*" 不是合法常设授权（"*" 只许在 to 侧）。
  for (const item of raw.slice(0, GRANT_SCAN_MAX)) {
    if (out.length >= STANDING_GRANT_MAX) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const grant = item as Record<string, unknown>;
    if (typeof grant.fromBotId !== "string" || !grant.fromBotId || grant.fromBotId.length > SEGMENT_TARGET_ID_MAX_CHARS) continue;
    if (typeof grant.toBotId !== "string" || !grant.toBotId || grant.toBotId.length > SEGMENT_TARGET_ID_MAX_CHARS) continue;
    if (ID_BAD.test(grant.fromBotId) || ID_BAD.test(grant.toBotId)) continue; /* loop141 */
    if (grant.fromBotId === "*" || grant.fromBotId === grant.toBotId) continue;
    const key = `${grant.fromBotId}\u0000${grant.toBotId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ fromBotId: grant.fromBotId, toBotId: grant.toBotId });
  }
  return out.length ? out : undefined;
}

/** 名字等值（与 resolveTarget 同判：精确、大小写不敏感、首尾空白不计）。 */
export function sameDelegationName(a: string, b: string): boolean {
  // loop93: NFKC 归一（全角名）+ 零宽字符剥除后再比——选择器铸造
  // 的名字与 TG 文本轨解析名形态差异不该绑不到人。
  const norm = (s: string) =>
    foldName145(s.normalize("NFKC").replace(/[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, "").trim()); /* loop141; loop145 fold */
  return norm(a) === norm(b);
}

/** 任务文本等值（空白折叠后逐字比对——档一核对不许靠语义近似）。 */
export function sameTaskText(a: string, b: string): boolean {
  return a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();
}
