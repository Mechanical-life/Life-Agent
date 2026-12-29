// 五官·嘴：声线目录与语言路由（语音实现批，2026-11-30）。
// 数据正本＝voice-curation-shortlist-2026-11-30.md（精选批）：
// 双包并存（v1_1 主包管中/英回落、v1_0 多语包管英主路由与
// 日/西/法/意/葡/印地），sid 是包内命名空间——路由与档案只许
// 存（包, sid）二元组，禁止裸 sid 跨包使用。本模块是那张映射
// 表的唯一代码形态：增删语言/声线只改本文件的表，不改路由
// 代码；「覆盖语言集合」由表派生（印地语若被亲听否决，删其
// 行即摘除覆盖，不动代码）。
//
// 语言分段是确定性脚本/词表启发式（零依赖）：先按文字系统切
// 段（汉字/假名/谚文/天城文/西里尔/阿拉伯/拉丁），拉丁段再用
// 变音符强提示＋功能词打分分语；分不清的拉丁段回落整条回复
// 的锚定语言（anchor＝全文字母数占优的语言），锚也不是拉丁
// 语时回落英文。短嵌入词（无功能词命中）天然回落锚语言——
// 与「整句一个声线」的旧行为一致，只有成段的外语才换声线。

/** 声线包 id：v11＝kokoro-int8-multi-lang-v1_1（现行生产主包），v10＝kokoro-int8-multi-lang-v1_0（多语包）。 */
export type VoicePackId = "v11" | "v10";

/** 框架语音语言码（与站点语言集对齐的子集＋检测可能产出的未覆盖语）。 */
export type VoiceLang =
  | "zh" | "en" | "ja" | "es" | "fr" | "it" | "pt" | "hi"
  | "ko" | "de" | "ru" | "ar" | "id" | "vi" | "und";

export interface VoiceRef {
  pack: VoicePackId;
  sid: number;
}

export interface CuratedVoice extends VoiceRef {
  /** 上游声线名（如 zf_001 / af_heart），档案 voiceId 可按名选。 */
  name: string;
  lang: VoiceLang;
  gender: "female" | "male";
  /** 该语言的 Auto 缺省声线（每语言恰一个）。 */
  auto?: boolean;
  /** 暂定接入（如印地语疑截断、待亲听裁定）：照常可选/可路由，但目录面如实标注。 */
  provisional?: boolean;
}

export interface VoiceLanguageInfo {
  lang: VoiceLang;
  label: string;
  /** sherpa --kokoro-lang 取值；英/中走 lexicon 不加此参数（精选批实测配方）。 */
  kokoroLang?: string;
  /** 整语言暂定（如印地语）。 */
  provisional?: boolean;
}

/* ================= 包表 ================= */

export const VOICE_PACKS: Record<VoicePackId, { id: VoicePackId; label: string; envModelDir: string }> = {
  v11: { id: "v11", label: "kokoro-int8-multi-lang-v1_1", envModelDir: "AF_KOKORO_MODEL_DIR" },
  v10: { id: "v10", label: "kokoro-int8-multi-lang-v1_0", envModelDir: "AF_KOKORO_MODEL_DIR_V10" },
};

/** 主包（缺省路由与 legacy 裸 sid 的归属包）。 */
export const PRIMARY_VOICE_PACK: VoicePackId = "v11";

/* ================= 语言表 ================= */

export const VOICE_LANGUAGES: VoiceLanguageInfo[] = [
  { lang: "zh", label: "中文" },
  { lang: "en", label: "English" },
  { lang: "ja", label: "日本語", kokoroLang: "ja" },
  { lang: "es", label: "Español", kokoroLang: "es" },
  { lang: "fr", label: "Français", kokoroLang: "fr" },
  { lang: "it", label: "Italiano", kokoroLang: "it" },
  { lang: "pt", label: "Português", kokoroLang: "pt-br" },
  { lang: "hi", label: "हिन्दी", kokoroLang: "hi", provisional: true },
];

const LANG_INFO = new Map(VOICE_LANGUAGES.map((info) => [info.lang, info]));

/** 段语言 → sherpa --kokoro-lang 取值（英/中与未覆盖语回 undefined）。 */
export function kokoroLangFor(lang: VoiceLang): string | undefined {
  return LANG_INFO.get(lang)?.kokoroLang;
}

export function languageInfo(lang: VoiceLang): VoiceLanguageInfo | undefined {
  return LANG_INFO.get(lang);
}

/* ================= 精选声线表（34 个，正本见文件头） ================= */

export const CURATED_VOICES: CuratedVoice[] = [
  // 中文（v11）
  { pack: "v11", sid: 3, name: "zf_001", lang: "zh", gender: "female", auto: true },
  { pack: "v11", sid: 10, name: "zf_008", lang: "zh", gender: "female" },
  { pack: "v11", sid: 21, name: "zf_032", lang: "zh", gender: "female" },
  { pack: "v11", sid: 57, name: "zf_099", lang: "zh", gender: "female" },
  { pack: "v11", sid: 58, name: "zm_009", lang: "zh", gender: "male" },
  { pack: "v11", sid: 68, name: "zm_029", lang: "zh", gender: "male" },
  { pack: "v11", sid: 71, name: "zm_033", lang: "zh", gender: "male" },
  { pack: "v11", sid: 101, name: "zm_098", lang: "zh", gender: "male" },
  // 英文（v10 主路由，官方评级池）
  { pack: "v10", sid: 3, name: "af_heart", lang: "en", gender: "female", auto: true },
  { pack: "v10", sid: 2, name: "af_bella", lang: "en", gender: "female" },
  { pack: "v10", sid: 6, name: "af_nicole", lang: "en", gender: "female" },
  { pack: "v10", sid: 21, name: "bf_emma", lang: "en", gender: "female" },
  { pack: "v10", sid: 1, name: "af_aoede", lang: "en", gender: "female" },
  { pack: "v10", sid: 14, name: "am_fenrir", lang: "en", gender: "male" },
  { pack: "v10", sid: 16, name: "am_michael", lang: "en", gender: "male" },
  { pack: "v10", sid: 18, name: "am_puck", lang: "en", gender: "male" },
  // 日语（v10，全池 5 个）
  { pack: "v10", sid: 37, name: "jf_alpha", lang: "ja", gender: "female", auto: true },
  { pack: "v10", sid: 38, name: "jf_gongitsune", lang: "ja", gender: "female" },
  { pack: "v10", sid: 40, name: "jf_tebukuro", lang: "ja", gender: "female" },
  { pack: "v10", sid: 39, name: "jf_nezumi", lang: "ja", gender: "female" },
  { pack: "v10", sid: 41, name: "jm_kumo", lang: "ja", gender: "male" },
  // 西班牙语（v10，全池 3 个）
  { pack: "v10", sid: 28, name: "ef_dora", lang: "es", gender: "female", auto: true },
  { pack: "v10", sid: 29, name: "em_alex", lang: "es", gender: "male" },
  { pack: "v10", sid: 53, name: "em_santa", lang: "es", gender: "male" },
  // 法语（v10，全池 1 个）
  { pack: "v10", sid: 30, name: "ff_siwis", lang: "fr", gender: "female", auto: true },
  // 意大利语（v10，全池 2 个）
  { pack: "v10", sid: 35, name: "if_sara", lang: "it", gender: "female", auto: true },
  { pack: "v10", sid: 36, name: "im_nicola", lang: "it", gender: "male" },
  // 葡萄牙语（v10，全池 3 个）
  { pack: "v10", sid: 42, name: "pf_dora", lang: "pt", gender: "female", auto: true },
  { pack: "v10", sid: 43, name: "pm_alex", lang: "pt", gender: "male" },
  { pack: "v10", sid: 44, name: "pm_santa", lang: "pt", gender: "male" },
  // 印地语（v10，全池 4 个；整语暂定——疑天城文音素化截断，待亲听裁定）
  { pack: "v10", sid: 31, name: "hf_alpha", lang: "hi", gender: "female", auto: true, provisional: true },
  { pack: "v10", sid: 32, name: "hf_beta", lang: "hi", gender: "female", provisional: true },
  { pack: "v10", sid: 33, name: "hm_omega", lang: "hi", gender: "male", provisional: true },
  { pack: "v10", sid: 34, name: "hm_psi", lang: "hi", gender: "male", provisional: true },
];

/**
 * 英文回落声线：v10 包未配/未就绪时英文走主包的 af_sol（精选批
 * 定版回落）。只此一处回落——其余 v10 独占语言无回落，缺包即
 * 如实跳过并注明，不许拿别的包的同号 sid 硬顶（命名空间纪律）。
 */
export const EN_FALLBACK_VOICE: VoiceRef & { name: string } = { pack: "v11", sid: 1, name: "af_sol" };

const VOICE_BY_NAME = new Map(CURATED_VOICES.map((v) => [v.name.toLowerCase(), v]));
const VOICE_BY_REF = new Map(CURATED_VOICES.map((v) => [`${v.pack}:${v.sid}`, v]));

export function voiceByName(name: string): CuratedVoice | undefined {
  return VOICE_BY_NAME.get(name.trim().toLowerCase());
}

export function voiceByRef(ref: VoiceRef): CuratedVoice | undefined {
  if (ref.pack === EN_FALLBACK_VOICE.pack && ref.sid === EN_FALLBACK_VOICE.sid) {
    return { ...EN_FALLBACK_VOICE, lang: "en", gender: "female" };
  }
  return VOICE_BY_REF.get(`${ref.pack}:${ref.sid}`);
}

/** 声线的人话标识（回执/目录面共用）：精选声线给名字，其余给 ref 形。 */
export function voiceLabel(ref: VoiceRef): string {
  const curated = voiceByRef(ref);
  return curated ? curated.name : `${ref.pack}:${ref.sid}`;
}

export function voicesForLang(lang: VoiceLang): CuratedVoice[] {
  return CURATED_VOICES.filter((v) => v.lang === lang);
}

/** 该语言的 Auto 缺省声线；无覆盖回 undefined。 */
export function autoVoiceFor(lang: VoiceLang): CuratedVoice | undefined {
  return CURATED_VOICES.find((v) => v.lang === lang && v.auto);
}

/** 覆盖语言集合——由精选表派生（删表行即摘除覆盖）。 */
export function coveredLanguages(): VoiceLang[] {
  return VOICE_LANGUAGES.filter((info) => CURATED_VOICES.some((v) => v.lang === info.lang)).map((info) => info.lang);
}

/**
 * 覆盖判定＝精选表里有该语言的行（与 coveredLanguages 同源）。
 * 不挂在 Auto 标记上：摘掉某语的 auto 标记不该让它半吊子地
 * 「目录里有声线、路由却说无覆盖」——摘除覆盖的唯一动作是
 * 删该语言的行；auto 缺失时路由回落该语首个精选声线（见
 * utterance.routeSegment）。
 */
export function isCoveredLang(lang: VoiceLang): boolean {
  return CURATED_VOICES.some((v) => v.lang === lang);
}

/* ================= 包内 sid → 语言（未精选 ref 的归属判定） ================= */

// 两包的 sid 语言段（包内 README/官方映射）：选中任意 ref 时
// 据此判它「是哪种语言的声线」，只许用于同语段。
const SID_LANG_RANGES: Record<VoicePackId, [number, number, VoiceLang][]> = {
  v11: [
    [0, 2, "en"],
    [3, 102, "zh"],
  ],
  v10: [
    [0, 27, "en"],
    [28, 29, "es"],
    [30, 30, "fr"],
    [31, 34, "hi"],
    [35, 36, "it"],
    [37, 41, "ja"],
    [42, 44, "pt"],
    [45, 52, "zh"],
    [53, 53, "es"],
  ],
};

export function sidLang(pack: VoicePackId, sid: number): VoiceLang | undefined {
  for (const [lo, hi, lang] of SID_LANG_RANGES[pack]) {
    if (sid >= lo && sid <= hi) return lang;
  }
  return undefined;
}

/* ================= 档案 voiceId 解析 ================= */

export type ParsedVoiceId =
  | { kind: "auto" }
  | { kind: "voice"; voice: CuratedVoice }
  | { kind: "ref"; ref: VoiceRef }
  | { kind: "legacy"; sid: number };

/**
 * voice 档案 voiceId 的语法（builtin 档）：缺省/空＝Auto；
 * "auto"＝Auto；精选声线名（zf_001 等）＝该声线；"v11:3"/
 * "v10:37"（亦认 v1_1:/v1_0:）＝（包, sid）二元组；纯数字＝
 * legacy 裸 sid（主包 v11，生产存量档案口径）。认不出的回
 * undefined，调用方按 Auto 处理（旧行为是忽略未知串落引擎缺
 * 省 sid 0，现统一落 Auto——见实现批报告口径说明）。
 */
export function parseVoiceId(raw: string | undefined): ParsedVoiceId | undefined {
  if (typeof raw !== "string") return undefined; /* loop88: dirty stored profile values */
  const value = raw.trim();
  if (!value) return undefined;
  if (/^auto$/i.test(value)) return { kind: "auto" };
  const byName = voiceByName(value);
  if (byName) return { kind: "voice", voice: byName };
  const refMatch = /^(v11|v10|v1_1|v1_0):(\d{1,3})$/.exec(value);
  if (refMatch) {
    const pack: VoicePackId = refMatch[1] === "v10" || refMatch[1] === "v1_0" ? "v10" : "v11";
    return { kind: "ref", ref: { pack, sid: Number(refMatch[2]) } };
  }
  if (/^\d{1,3}$/.test(value)) return { kind: "legacy", sid: Number(value) };
  return undefined;
}

/* ================= 语言分段（确定性启发式） ================= */

type ScriptClass = "han" | "kana" | "hangul" | "devanagari" | "cyrillic" | "arabic" | "latin" | "neutral";

function scriptClassOf(ch: string): ScriptClass {
  const cp = ch.codePointAt(0)!;
  if ((cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0xf900 && cp <= 0xfaff)) return "han";
  if (cp >= 0x3040 && cp <= 0x30ff) return "kana";
  if ((cp >= 0xac00 && cp <= 0xd7af) || (cp >= 0x1100 && cp <= 0x11ff)) return "hangul";
  if (cp >= 0x0900 && cp <= 0x097f) return "devanagari";
  if (cp >= 0x0400 && cp <= 0x04ff) return "cyrillic";
  if ((cp >= 0x0600 && cp <= 0x06ff) || (cp >= 0x0750 && cp <= 0x077f) || (cp >= 0xfb50 && cp <= 0xfdff) || (cp >= 0xfe70 && cp <= 0xfeff)) return "arabic";
  if ((cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a) || (cp >= 0xc0 && cp <= 0x24f) || (cp >= 0x1ea0 && cp <= 0x1ef9)) return "latin";
  return "neutral";
}

const SCRIPT_LANG: Partial<Record<ScriptClass, VoiceLang>> = {
  han: "zh",
  kana: "ja",
  hangul: "ko",
  devanagari: "hi",
  cyrillic: "ru",
  arabic: "ar",
};

/**
 * 汉字 run 的语言判定（中/日共用汉字，靠与假名的关系分）：紧
 * 邻假名且短（≤5 个汉字）的 run 多半是日语汉字（日语里汉字以
 * 短词块与假名交错出现）；成段的长汉字 run 是中文句——真合
 * 成核验实锤：一句「中文引导＋日语引文」曾因「全句有假名」
 * 被整句判日语、中文段被日语声线读出。故不用「全句有无假
 * 名」的全局判据，只看本 run 的长度与邻接。
 */
const JA_HAN_RUN_MAX = 5;

function hanRunLang(run: Run, prev: Run | undefined, next: Run | undefined): VoiceLang {
  const nearKana = prev?.cls === "kana" || next?.cls === "kana";
  if (!nearKana) return "zh";
  const hanLetters = [...run.text].filter((ch) => scriptClassOf(ch) === "han").length;
  return hanLetters <= JA_HAN_RUN_MAX ? "ja" : "zh";
}

interface Run {
  cls: ScriptClass;
  text: string;
}

/** 按文字系统切 run；中性字符（数字/标点/空白）挂前一 run，无前文时先攒着挂给后一 run。 */
function scriptRuns(text: string): Run[] {
  const runs: Run[] = [];
  let pendingNeutral = "";
  for (const ch of text) {
    const cls = scriptClassOf(ch);
    if (cls === "neutral") {
      if (runs.length) runs[runs.length - 1]!.text += ch;
      else pendingNeutral += ch;
      continue;
    }
    const last = runs[runs.length - 1];
    if (last && last.cls === cls) last.text += ch;
    else runs.push({ cls, text: pendingNeutral + ch });
    pendingNeutral = "";
  }
  if (pendingNeutral) {
    if (runs.length) runs[runs.length - 1]!.text += pendingNeutral;
    else runs.push({ cls: "neutral", text: pendingNeutral });
  }
  return runs;
}

const LATIN_LANGS: VoiceLang[] = ["en", "es", "fr", "it", "pt", "de", "id", "vi"];

// 拉丁分语功能词（只收区分度高的；跨语同形词如 de/la 不单独
// 定罪，靠总分胜出＋平局回落锚语言兜底）。
const LATIN_STOPWORDS: Partial<Record<VoiceLang, string[]>> = {
  en: ["the", "is", "are", "and", "you", "this", "that", "with", "for", "have", "not", "hello", "thanks", "please", "what", "when", "will", "from", "they", "been", "would", "there", "their", "about"],
  es: ["el", "los", "las", "que", "una", "por", "para", "con", "estoy", "hola", "gracias", "pero", "como", "más", "muy", "esto", "esta", "también", "cuando", "donde", "tiene"],
  fr: ["les", "des", "est", "je", "tu", "nous", "vous", "une", "aux", "cette", "pour", "dans", "qui", "sur", "plus", "pas", "merci", "bonjour", "avec", "être", "fait", "tout"],
  it: ["il", "lo", "gli", "che", "di", "una", "uno", "della", "del", "sono", "grazie", "ciao", "non", "come", "anche", "questo", "questa", "molto", "quando", "essere"],
  pt: ["os", "as", "que", "em", "um", "uma", "é", "do", "da", "dos", "das", "para", "com", "não", "obrigado", "olá", "você", "isso", "este", "esta", "muito", "quando"],
  de: ["der", "die", "das", "und", "ist", "ich", "nicht", "von", "zu", "den", "mit", "sich", "des", "auf", "für", "dem", "ein", "eine", "auch", "werden", "aus", "sie", "danke", "hallo"],
  id: ["yang", "dan", "di", "ke", "dari", "untuk", "dengan", "ini", "itu", "saya", "tidak", "adalah", "pada", "dalam", "akan", "bisa", "ada", "mereka", "kami", "kita", "atau", "juga", "terima", "kasih"],
  vi: ["của", "và", "là", "có", "không", "tôi", "cho", "được", "này", "một", "trong", "đã", "người", "xin", "chào", "cảm", "ơn", "bạn", "thì", "với"],
};

/** 拉丁 run 分语：强变音提示先行，其次功能词打分；无定论回 undefined（调用方回落锚语言）。 */
export function classifyLatinRun(text: string): VoiceLang | undefined {
  // 越南语专属字形（đ/ơ/ư 或 U+1EA0–1EF9 成段调号字）是最强信号
  //（ă/â/ê/ô 与葡语等重叠，不单独作据）。
  if (/[đơưĐƠƯ]/.test(text) || /[\u1ea0-\u1ef9]/.test(text)) return "vi";
  if (/ñ|¡|¿/.test(text)) return "es";
  if (/[ãõ]/.test(text)) return "pt";
  if (/ß/.test(text)) return "de";
  const words = text.toLowerCase().match(/[a-zà-öø-ÿ]+/g) ?? [];
  if (!words.length) return undefined;
  let best: VoiceLang | undefined;
  let bestScore = 0;
  let tied = false;
  for (const lang of LATIN_LANGS) {
    const stops = LATIN_STOPWORDS[lang];
    if (!stops) continue;
    const set = new Set(stops);
    let score = 0;
    for (const word of words) if (set.has(word)) score++;
    if (score > bestScore) {
      best = lang;
      bestScore = score;
      tied = false;
    } else if (score === bestScore && score > 0) {
      tied = true;
    }
  }
  return bestScore > 0 && !tied ? best : undefined;
}

export interface LanguageSegment {
  text: string;
  lang: VoiceLang;
}

/**
 * 整条文本的锚定语言：字母数占优者（拉丁 run 先按 classifyLatinRun
 * 的确定结论计票，不确定的不计）。无任何字母回 undefined。
 */
export function detectAnchorLanguage(text: string): VoiceLang | undefined {
  const runs = scriptRuns(text);
  const counts = new Map<VoiceLang, number>();
  runs.forEach((run, index) => {
    const letters = [...run.text].filter((ch) => scriptClassOf(ch) !== "neutral").length;
    if (!letters) return;
    let lang: VoiceLang | undefined;
    if (run.cls === "latin") lang = classifyLatinRun(run.text);
    else if (run.cls === "han") {
      lang = hanRunLang(run, runs[index - 1], runs[index + 1]);
    } else lang = SCRIPT_LANG[run.cls];
    if (lang) counts.set(lang, (counts.get(lang) ?? 0) + letters);
  });
  let anchor: VoiceLang | undefined;
  let max = 0;
  for (const [lang, count] of counts) {
    if (count > max) {
      anchor = lang;
      max = count;
    }
  }
  return anchor;
}

/**
 * 按语言切段（分段结果拼接恒等于原文，逐字不丢）：文字系统定
 * 段，拉丁段分语；无定论的拉丁段——短的（≤3 词且 ≤24 字母，
 * 多为专名/缩写嵌入）回落锚语言随主体读，长的回落锚语言（锚
 * 为拉丁语时）或英文；相邻同语段合并。整段只有中性字符时回
 * 一个 und 段。
 */
export function segmentByLanguage(text: string, anchor?: VoiceLang): LanguageSegment[] {
  const runs = scriptRuns(text);
  const segments: LanguageSegment[] = [];
  runs.forEach((run, index) => {
    let lang: VoiceLang;
    if (run.cls === "latin") {
      const classified = classifyLatinRun(run.text);
      if (classified) {
        lang = classified;
      } else if (anchor && isShortLatinRun(run.text)) {
        lang = anchor;
      } else {
        lang = anchor && LATIN_LANGS.includes(anchor) ? anchor : "en";
      }
    } else if (run.cls === "han") {
      lang = hanRunLang(run, runs[index - 1], runs[index + 1]);
    } else if (run.cls === "neutral") {
      lang = anchor ?? "und";
    } else {
      lang = SCRIPT_LANG[run.cls] ?? "und";
    }
    const last = segments[segments.length - 1];
    if (last && last.lang === lang) last.text += run.text;
    else segments.push({ text: run.text, lang });
  });
  return segments.length ? segments : [{ text, lang: anchor ?? "und" }];
}

/** 短拉丁 run（专名/缩写量级）：≤3 个词且 ≤24 个字母。 */
function isShortLatinRun(text: string): boolean {
  const words = text.match(/[a-zA-Zà-öø-ÿ]+/g) ?? [];
  const letters = words.reduce((sum, w) => sum + w.length, 0);
  return words.length <= 3 && letters <= 24;
}
