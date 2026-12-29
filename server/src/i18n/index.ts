import { DEFAULT_LANG307 } from "../tools/defaults307.js"; /* loop307 P1-10 */
// i18n 机制（SA 迁移批三，M-37）：SA server-i18n/i18n-slice 的
// 框架形态——词典＋语言解析＋回落纪律。口径：
//   - 解析不拒已知语种（SA 15 语清单全认），词典缺失走回落链
//     （精确 → 基础语 → en），**永不**把空串或键名漏给用户面
//     之外的地方——键缺失回落到 en 词条，en 也缺才回键名本身
//     并计入 missing 统计（内容欠账可见，不静默）；
//   - 词典覆盖 15 语全清单：en/zh 为首发（迁移批三），其余 13 语
//     于全量补迁批（T-22 / D-2）补齐，键集与 en/zh 严格对齐。

/** SA 15 语清单（解析面全认；词典覆盖见 DICTIONARIES）。 */
export const KNOWN_LANGS = [
  "en", "zh", "tw", "ja", "ko", "es", "fr", "de", "ru", "pt",
  "it", "ar", "hi", "id", "vi",
] as const;
export type KnownLang = (typeof KNOWN_LANGS)[number];

export const DEFAULT_LANG: KnownLang = DEFAULT_LANG307; /* loop307 P1-10: 一处定义 */

export type Dictionary = Readonly<Record<string, string>>;

/**
 * 语言解析：接受语言标签（zh-CN / zh_TW / en-US…）或已存偏好，
 * 归一到已知语种；认不出回 DEFAULT_LANG。tw 单列（繁体）。
 */
/* loop145: subtag-aware, mirroring the sites resolver
   (resolveTag120). The old exact-tag check read zh-Hant /
   zh-Hant-TW / zh-TW-u-… as Simplified zh, and cmn/yue/in
   fell to English — a briefing asked for in Traditional
   Chinese came back Simplified. Script wins over region
   (zh-Hans-TW is Simplified). Returns null when unknown so
   the header scan can tell "English" from "not recognised". */
function resolveTag145(tag: string): KnownLang | null {
  const parts = tag.split("-").filter(Boolean);
  if (!parts.length) return null;
  const primary = parts[0] as string;
  if (primary === "zh" || primary === "cmn" || primary === "yue") {
    if (parts.includes("hans")) return "zh";
    if (parts.includes("hant") || parts.includes("tw") || parts.includes("hk") || parts.includes("mo")) return "tw";
    return "zh";
  }
  if (primary === "tw") return "tw";
  if (primary === "in") return "id";
  return (KNOWN_LANGS as readonly string[]).includes(primary) ? (primary as KnownLang) : null;
}

export function resolveLanguage(input: string | null | undefined): KnownLang {
  if (!input) return DEFAULT_LANG;
  const tag = String(input).trim().toLowerCase().replace(/_/g, "-");
  if (!tag) return DEFAULT_LANG;
  return resolveTag145(tag) ?? DEFAULT_LANG;
}

/** Accept-Language 头解析：按 q 值顺序取第一个能归一的已知语种。 */
export function languageFromAcceptHeader(header: string | null | undefined): KnownLang {
  if (!header) return DEFAULT_LANG;
  const parts = header
    .slice(0, 2048)
    .split(",")
    .slice(0, 64)
    .map((p, i) => {
      const [tag, ...params] = p.trim().split(";");
      /* loop145: first q wins, malformed/out-of-range q drops
         the entry (sites loop120 parity) — q=1.2 used to
         outrank every honest entry. */
      let q = 1;
      let qSeen145 = false;
      for (const prm of params) {
        if (qSeen145) break;
        const m = /^\s*q\s*=\s*(0(?:\.\d{1,4})?|1(?:\.0{1,4})?)\s*$/.exec(prm);
        if (m) { q = parseFloat(m[1] as string); qSeen145 = true; }
        else if (/^\s*q\s*=/.test(prm)) { q = 0; qSeen145 = true; }
      }
      return { tag: (tag as string).trim().toLowerCase().replace(/_/g, "-"), q, i };
    })
    .filter((p) => p.tag && p.tag !== "*");
  /* loop145: q=0 is a refusal — a duplicate positive entry for
     the same resolved language must not override it. */
  const refused145 = new Set(parts.filter((p) => p.q <= 0).map((p) => resolveTag145(p.tag)).filter(Boolean));
  const cand145 = parts.filter((p) => p.q > 0).sort((a, b) => (b.q - a.q) || (a.i - b.i));
  for (const part of cand145) {
    const code145 = resolveTag145(part.tag);
    if (code145 && !refused145.has(code145)) return code145;
  }
  return DEFAULT_LANG;
}

export interface Translator {
  t(lang: string | null | undefined, key: string, vars?: Record<string, string | number>): string;
  /** 键缺失计数（内容欠账的可见面）。 */
  readonly missing: ReadonlyMap<string, number>;
  has(lang: string, key: string): boolean;
}

export function createTranslator(dictionaries: Readonly<Record<string, Dictionary>>): Translator {
  const missing = new Map<string, number>();
  const lookup = (lang: string, key: string): string | undefined => dictionaries[lang]?.[key];
  return {
    missing,
    has(lang, key) {
      return lookup(resolveLanguage(lang), key) !== undefined || lookup(DEFAULT_LANG, key) !== undefined;
    },
    t(lang, key, vars) {
      const resolved = resolveLanguage(lang);
      let text = lookup(resolved, key);
      if (text === undefined && resolved !== DEFAULT_LANG) {
        text = lookup(DEFAULT_LANG, key);
        if (text !== undefined) {
          missing.set(`${resolved}:${key}`, (missing.get(`${resolved}:${key}`) ?? 0) + 1);
        }
      }
      if (text === undefined) {
        missing.set(`${resolved}:${key}`, (missing.get(`${resolved}:${key}`) ?? 0) + 1);
        return key;
      }
      if (vars) {
        for (const [name, value] of Object.entries(vars)) {
          text = text.replaceAll(`{${name}}`, String(value));
        }
      }
      return text;
    },
  };
}

/* ---------------- 首发词典（en/zh） ---------------- */

const EN: Dictionary = {
  "skills.enabledHeader":
    "[Enabled skills — standing procedures the user enabled for you. They are prompt-layer guidance only: they never widen your tool permissions and never waive any approval]",
  "skills.truncated": "[skill content truncated to the context budget]",
  "automation.noReplyInstruction":
    "[Automation protocol] If — and only if — this check found nothing worth reporting, make the FIRST line of your reply exactly: NO_REPLY: <one short reason>. Otherwise reply with the report itself and do not use that marker.",
  "automation.template.morningBrief": "Morning brief",
  "automation.template.inboxPatrol": "Inbox patrol",
  "automation.template.repoPatrol": "Repository patrol",
  "tasks.updated": "task list updated: {done}/{total} done",
  "briefing.title": "Morning briefing · {date}",
  "briefing.statusAlert": "Needs your attention",
  "briefing.statusAttention": "Has items to verify",
  "briefing.statusQuiet": "All quiet — nothing needs your attention",
  "briefing.scopeSince": "Activity since the last briefing ({from}); pending items are a current snapshot",
  "briefing.scopeDay": "Activity in the last 24 hours; pending items are a current snapshot",
  "briefing.pendingNone": "Pending approvals: none",
  "briefing.pendingLine": "Pending approvals: {count} ({suspended} suspended)",
  "briefing.pendingItem": "{summary} (waiting {age})",
  "briefing.moreItems": "… and {count} more",
  "briefing.ageMin": "{n} min",
  "briefing.ageHour": "{n} h",
  "briefing.ageDay": "{n} d",
  "briefing.failNone": "Scheduled task failures: none",
  "briefing.failDefinite": "Confirmed failures: {detail}",
  "briefing.failSuspect": "Suspected failures (unverified): {detail}",
  "briefing.failUnknown": "Unclassified failures: {count}",
  "briefing.memoryUnavailable": "Memory consolidation: unavailable",
  "briefing.memoryNone": "Memory consolidation: no runs in this period",
  "briefing.memoryLine": "Memory consolidation: {completed} completed · {failed} failed · {deferred} deferred",
  "briefing.memoryEntries": "Memory changes: {detail}",
  "briefing.memoryStreak": "Consolidation deferred {streak} times in a row",
  "briefing.costLine": "Usage: {runs} runs · ${spent} · {calls} model calls",
  "briefing.costCircuit": "Budget circuit-breaker trips: {count}",
  "briefing.costQuotes": "Budget quotes awaiting confirmation: {count}",
  "briefing.autoUnavailable": "Automations: unavailable",
  "briefing.autoLine": "Automations: {enabled}/{total} enabled",
  "briefing.autoOutcomes": "Automation outcomes: {detail}",
};

const ZH: Dictionary = {
  "skills.enabledHeader":
    "[已启用技能 — 这些技能是用户为你启用的操作规程；它们只是提示层规程，不扩大你的工具权限，也不免除任何审批]",
  "skills.truncated": "[技能内容已按上下文预算截断]",
  "automation.noReplyInstruction":
    "[自动化协议] 仅当本次检查确实没有值得报告的内容时，回复的第一行须恰好是：NO_REPLY: <一句简短理由>。否则直接给出报告本身，不要使用该标记。",
  "automation.template.morningBrief": "晨间简报",
  "automation.template.inboxPatrol": "收件巡逻",
  "automation.template.repoPatrol": "仓库巡逻",
  "tasks.updated": "任务清单已更新：{done}/{total} 已完成",
  "briefing.title": "晨间简报 · {date}",
  "briefing.statusAlert": "需要你处理",
  "briefing.statusAttention": "有待核事项",
  "briefing.statusQuiet": "无事——没有需要你处理的事",
  "briefing.scopeSince": "自上次简报（{from}）以来的动态；待批为当前存量快照",
  "briefing.scopeDay": "过去 24 小时的动态；待批为当前存量快照",
  "briefing.pendingNone": "待批：无",
  "briefing.pendingLine": "待批：{count} 项（其中挂起 {suspended} 项）",
  "briefing.pendingItem": "{summary}（已等 {age}）",
  "briefing.moreItems": "另有 {count} 项",
  "briefing.ageMin": "{n} 分钟",
  "briefing.ageHour": "{n} 小时",
  "briefing.ageDay": "{n} 天",
  "briefing.failNone": "定时任务失败：无",
  "briefing.failDefinite": "定案失败：{detail}",
  "briefing.failSuspect": "疑似失败（待核）：{detail}",
  "briefing.failUnknown": "未归类失败：{count} 条",
  "briefing.memoryUnavailable": "记忆巩固：不可用",
  "briefing.memoryNone": "记忆巩固：本期无轮次",
  "briefing.memoryLine": "记忆巩固：完成 {completed} 轮 · 失败 {failed} 轮 · 延期 {deferred} 轮",
  "briefing.memoryEntries": "记忆变更：{detail}",
  "briefing.memoryStreak": "巩固已连续延期 {streak} 轮",
  "briefing.costLine": "用量：运行 {runs} 次 · ${spent} · 模型调用 {calls} 次",
  "briefing.costCircuit": "预算熔断：{count} 次",
  "briefing.costQuotes": "待确认报价：{count} 份",
  "briefing.autoUnavailable": "自动化：不可用",
  "briefing.autoLine": "自动化：已启用 {enabled}/{total}",
  "briefing.autoOutcomes": "自动化裁决：{detail}",
};

/* ------------- 其余 13 语（全量补迁批 T-22 / D-2 补齐） ------------- */

const TW: Dictionary = {
  "skills.enabledHeader":
    "[已啟用技能 — 這些技能是使用者為你啟用的操作規程；它們只是提示層規程，不擴大你的工具權限，也不免除任何審批]",
  "skills.truncated": "[技能內容已按上下文預算截斷]",
  "automation.noReplyInstruction":
    "[自動化協議] 僅當本次檢查確實沒有值得報告的內容時，回覆的第一行須恰好是：NO_REPLY: <一句簡短理由>。否則直接給出報告本身，不要使用該標記。",
  "automation.template.morningBrief": "晨間簡報",
  "automation.template.inboxPatrol": "收件巡邏",
  "automation.template.repoPatrol": "倉庫巡邏",
  "tasks.updated": "任務清單已更新：{done}/{total} 已完成",
  "briefing.title": "晨間簡報 · {date}",
  "briefing.statusAlert": "需要你處理",
  "briefing.statusAttention": "有待核事項",
  "briefing.statusQuiet": "無事——沒有需要你處理的事",
  "briefing.scopeSince": "自上次簡報（{from}）以來的動態；待批為當前存量快照",
  "briefing.scopeDay": "過去 24 小時的動態；待批為當前存量快照",
  "briefing.pendingNone": "待批：無",
  "briefing.pendingLine": "待批：{count} 項（其中掛起 {suspended} 項）",
  "briefing.pendingItem": "{summary}（已等 {age}）",
  "briefing.moreItems": "另有 {count} 項",
  "briefing.ageMin": "{n} 分鐘",
  "briefing.ageHour": "{n} 小時",
  "briefing.ageDay": "{n} 天",
  "briefing.failNone": "定時任務失敗：無",
  "briefing.failDefinite": "定案失敗：{detail}",
  "briefing.failSuspect": "疑似失敗（待核）：{detail}",
  "briefing.failUnknown": "未歸類失敗：{count} 條",
  "briefing.memoryUnavailable": "記憶鞏固：不可用",
  "briefing.memoryNone": "記憶鞏固：本期無輪次",
  "briefing.memoryLine": "記憶鞏固：完成 {completed} 輪 · 失敗 {failed} 輪 · 延期 {deferred} 輪",
  "briefing.memoryEntries": "記憶變更：{detail}",
  "briefing.memoryStreak": "鞏固已連續延期 {streak} 輪",
  "briefing.costLine": "用量：運行 {runs} 次 · ${spent} · 模型調用 {calls} 次",
  "briefing.costCircuit": "預算熔斷：{count} 次",
  "briefing.costQuotes": "待確認報價：{count} 份",
  "briefing.autoUnavailable": "自動化：不可用",
  "briefing.autoLine": "自動化：已啟用 {enabled}/{total}",
  "briefing.autoOutcomes": "自動化裁決：{detail}",
};

const JA: Dictionary = {
  "skills.enabledHeader":
    "[有効なスキル — ユーザーがあなたのために有効化した標準手順です。これらはプロンプト層のガイダンスにすぎず、ツールの権限を広げたり、承認を免除したりすることはありません]",
  "skills.truncated": "[スキル内容はコンテキスト予算に合わせて切り詰められました]",
  "automation.noReplyInstruction":
    "[自動化プロトコル] 今回のチェックで報告に値する内容が本当に何もなかった場合に限り、返信の1行目をちょうど次のようにしてください：NO_REPLY: <短い理由を1つ>。それ以外の場合は報告そのものを返信し、このマーカーは使わないでください。",
  "automation.template.morningBrief": "モーニングブリーフ",
  "automation.template.inboxPatrol": "受信箱パトロール",
  "automation.template.repoPatrol": "リポジトリパトロール",
  "tasks.updated": "タスクリストを更新しました：{done}/{total} 完了",
  "briefing.title": "モーニングブリーフィング · {date}",
  "briefing.statusAlert": "対応が必要です",
  "briefing.statusAttention": "確認待ちの項目があります",
  "briefing.statusQuiet": "異常なし——対応が必要な項目はありません",
  "briefing.scopeSince": "前回のブリーフィング（{from}）以降の動き。承認待ちは現在のスナップショットです",
  "briefing.scopeDay": "過去24時間の動き。承認待ちは現在のスナップショットです",
  "briefing.pendingNone": "承認待ち：なし",
  "briefing.pendingLine": "承認待ち：{count} 件（うち保留 {suspended} 件）",
  "briefing.pendingItem": "{summary}（{age} 待機中）",
  "briefing.moreItems": "ほか {count} 件",
  "briefing.ageMin": "{n} 分",
  "briefing.ageHour": "{n} 時間",
  "briefing.ageDay": "{n} 日",
  "briefing.failNone": "スケジュールタスクの失敗：なし",
  "briefing.failDefinite": "確定した失敗：{detail}",
  "briefing.failSuspect": "疑いのある失敗（未確認）：{detail}",
  "briefing.failUnknown": "未分類の失敗：{count} 件",
  "briefing.memoryUnavailable": "メモリ整理：利用不可",
  "briefing.memoryNone": "メモリ整理：この期間の実行なし",
  "briefing.memoryLine": "メモリ整理：完了 {completed} 回 · 失敗 {failed} 回 · 延期 {deferred} 回",
  "briefing.memoryEntries": "メモリ変更：{detail}",
  "briefing.memoryStreak": "整理は {streak} 回連続で延期されています",
  "briefing.costLine": "使用量：実行 {runs} 回 · ${spent} · モデル呼び出し {calls} 回",
  "briefing.costCircuit": "予算サーキットブレーカー：{count} 回",
  "briefing.costQuotes": "確認待ちの見積もり：{count} 件",
  "briefing.autoUnavailable": "自動化：利用不可",
  "briefing.autoLine": "自動化：有効 {enabled}/{total}",
  "briefing.autoOutcomes": "自動化の結果：{detail}",
};

const KO: Dictionary = {
  "skills.enabledHeader":
    "[활성화된 스킬 — 사용자가 당신을 위해 활성화한 표준 절차입니다. 이는 프롬프트 레이어 안내일 뿐, 도구 권한을 넓히거나 어떤 승인도 면제하지 않습니다]",
  "skills.truncated": "[스킬 내용이 컨텍스트 예산에 맞게 잘렸습니다]",
  "automation.noReplyInstruction":
    "[자동화 프로토콜] 이번 점검에서 보고할 만한 내용이 정말로 없을 때에만, 답장의 첫 줄을 정확히 다음과 같이 작성하세요: NO_REPLY: <짧은 이유 하나>. 그렇지 않다면 보고 자체를 답하고 이 표시는 사용하지 마세요.",
  "automation.template.morningBrief": "모닝 브리핑",
  "automation.template.inboxPatrol": "받은편지함 순찰",
  "automation.template.repoPatrol": "저장소 순찰",
  "tasks.updated": "작업 목록이 업데이트되었습니다: {done}/{total} 완료",
  "briefing.title": "모닝 브리핑 · {date}",
  "briefing.statusAlert": "처리가 필요합니다",
  "briefing.statusAttention": "확인이 필요한 항목이 있습니다",
  "briefing.statusQuiet": "이상 없음 — 처리할 항목이 없습니다",
  "briefing.scopeSince": "지난 브리핑({from}) 이후의 활동; 승인 대기는 현재 스냅샷입니다",
  "briefing.scopeDay": "지난 24시간의 활동; 승인 대기는 현재 스냅샷입니다",
  "briefing.pendingNone": "승인 대기: 없음",
  "briefing.pendingLine": "승인 대기: {count}건 (보류 {suspended}건)",
  "briefing.pendingItem": "{summary} ({age} 대기 중)",
  "briefing.moreItems": "외 {count}건 더",
  "briefing.ageMin": "{n}분",
  "briefing.ageHour": "{n}시간",
  "briefing.ageDay": "{n}일",
  "briefing.failNone": "예약 작업 실패: 없음",
  "briefing.failDefinite": "확정된 실패: {detail}",
  "briefing.failSuspect": "의심되는 실패(미확인): {detail}",
  "briefing.failUnknown": "분류되지 않은 실패: {count}건",
  "briefing.memoryUnavailable": "메모리 정리: 사용할 수 없음",
  "briefing.memoryNone": "메모리 정리: 이 기간에 실행 없음",
  "briefing.memoryLine": "메모리 정리: 완료 {completed}회 · 실패 {failed}회 · 연기 {deferred}회",
  "briefing.memoryEntries": "메모리 변경: {detail}",
  "briefing.memoryStreak": "정리가 {streak}회 연속 연기됨",
  "briefing.costLine": "사용량: 실행 {runs}회 · ${spent} · 모델 호출 {calls}회",
  "briefing.costCircuit": "예산 서킷 브레이커: {count}회",
  "briefing.costQuotes": "확인 대기 중인 견적: {count}건",
  "briefing.autoUnavailable": "자동화: 사용할 수 없음",
  "briefing.autoLine": "자동화: 활성화 {enabled}/{total}",
  "briefing.autoOutcomes": "자동화 결과: {detail}",
};

const ES: Dictionary = {
  "skills.enabledHeader":
    "[Habilidades activadas — procedimientos estándar que el usuario activó para ti. Son solo orientación en la capa de prompt: nunca amplían tus permisos de herramientas ni eximen ninguna aprobación]",
  "skills.truncated": "[contenido de la habilidad truncado según el presupuesto de contexto]",
  "automation.noReplyInstruction":
    "[Protocolo de automatización] Solo si —y solo si— esta revisión no encontró nada que valga la pena informar, la PRIMERA línea de tu respuesta debe ser exactamente: NO_REPLY: <una razón breve>. En caso contrario, responde con el informe en sí y no uses ese marcador.",
  "automation.template.morningBrief": "Resumen matutino",
  "automation.template.inboxPatrol": "Patrulla de bandeja de entrada",
  "automation.template.repoPatrol": "Patrulla de repositorio",
  "tasks.updated": "lista de tareas actualizada: {done}/{total} completadas",
  "briefing.title": "Resumen matutino · {date}",
  "briefing.statusAlert": "Necesita tu atención",
  "briefing.statusAttention": "Hay elementos por verificar",
  "briefing.statusQuiet": "Todo tranquilo: nada necesita tu atención",
  "briefing.scopeSince": "Actividad desde el último resumen ({from}); los pendientes son una foto actual",
  "briefing.scopeDay": "Actividad de las últimas 24 horas; los pendientes son una foto actual",
  "briefing.pendingNone": "Aprobaciones pendientes: ninguna",
  "briefing.pendingLine": "Aprobaciones pendientes: {count} ({suspended} en espera prolongada)",
  "briefing.pendingItem": "{summary} (esperando {age})",
  "briefing.moreItems": "… y {count} más",
  "briefing.ageMin": "{n} min",
  "briefing.ageHour": "{n} h",
  "briefing.ageDay": "{n} d",
  "briefing.failNone": "Fallos de tareas programadas: ninguno",
  "briefing.failDefinite": "Fallos confirmados: {detail}",
  "briefing.failSuspect": "Fallos sospechados (sin verificar): {detail}",
  "briefing.failUnknown": "Fallos sin clasificar: {count}",
  "briefing.memoryUnavailable": "Consolidación de memoria: no disponible",
  "briefing.memoryNone": "Consolidación de memoria: sin ejecuciones en este período",
  "briefing.memoryLine": "Consolidación de memoria: {completed} completadas · {failed} fallidas · {deferred} aplazadas",
  "briefing.memoryEntries": "Cambios de memoria: {detail}",
  "briefing.memoryStreak": "Consolidación aplazada {streak} veces seguidas",
  "briefing.costLine": "Uso: {runs} ejecuciones · ${spent} · {calls} llamadas al modelo",
  "briefing.costCircuit": "Interruptor de presupuesto: {count}",
  "briefing.costQuotes": "Presupuestos por confirmar: {count}",
  "briefing.autoUnavailable": "Automatizaciones: no disponibles",
  "briefing.autoLine": "Automatizaciones: {enabled}/{total} activas",
  "briefing.autoOutcomes": "Resultados de automatización: {detail}",
};

const FR: Dictionary = {
  "skills.enabledHeader":
    "[Compétences activées — procédures standard que l'utilisateur a activées pour vous. Ce n'est qu'un guidage au niveau du prompt : elles n'élargissent jamais vos autorisations d'outils et ne dispensent d'aucune approbation]",
  "skills.truncated": "[contenu de la compétence tronqué selon le budget de contexte]",
  "automation.noReplyInstruction":
    "[Protocole d'automatisation] Si — et seulement si — cette vérification n'a rien trouvé qui mérite un rapport, la PREMIÈRE ligne de votre réponse doit être exactement : NO_REPLY: <une courte raison>. Sinon, répondez avec le rapport lui-même et n'utilisez pas ce marqueur.",
  "automation.template.morningBrief": "Briefing du matin",
  "automation.template.inboxPatrol": "Patrouille de la boîte de réception",
  "automation.template.repoPatrol": "Patrouille du dépôt",
  "tasks.updated": "liste des tâches mise à jour : {done}/{total} terminées",
  "briefing.title": "Briefing du matin · {date}",
  "briefing.statusAlert": "Nécessite votre attention",
  "briefing.statusAttention": "Des éléments sont à vérifier",
  "briefing.statusQuiet": "Tout est calme — rien ne nécessite votre attention",
  "briefing.scopeSince": "Activité depuis le dernier briefing ({from}) ; les éléments en attente sont un instantané actuel",
  "briefing.scopeDay": "Activité des dernières 24 heures ; les éléments en attente sont un instantané actuel",
  "briefing.pendingNone": "Approbations en attente : aucune",
  "briefing.pendingLine": "Approbations en attente : {count} (dont {suspended} en attente prolongée)",
  "briefing.pendingItem": "{summary} (en attente depuis {age})",
  "briefing.moreItems": "… et {count} de plus",
  "briefing.ageMin": "{n} min",
  "briefing.ageHour": "{n} h",
  "briefing.ageDay": "{n} j",
  "briefing.failNone": "Échecs de tâches planifiées : aucun",
  "briefing.failDefinite": "Échecs confirmés : {detail}",
  "briefing.failSuspect": "Échecs suspectés (non vérifiés) : {detail}",
  "briefing.failUnknown": "Échecs non classés : {count}",
  "briefing.memoryUnavailable": "Consolidation de la mémoire : indisponible",
  "briefing.memoryNone": "Consolidation de la mémoire : aucune exécution sur la période",
  "briefing.memoryLine": "Consolidation de la mémoire : {completed} terminées · {failed} échouées · {deferred} reportées",
  "briefing.memoryEntries": "Modifications de mémoire : {detail}",
  "briefing.memoryStreak": "Consolidation reportée {streak} fois de suite",
  "briefing.costLine": "Usage : {runs} exécutions · ${spent} · {calls} appels au modèle",
  "briefing.costCircuit": "Coupe-circuit budgétaire : {count}",
  "briefing.costQuotes": "Devis en attente de confirmation : {count}",
  "briefing.autoUnavailable": "Automatisations : indisponibles",
  "briefing.autoLine": "Automatisations : {enabled}/{total} actives",
  "briefing.autoOutcomes": "Résultats d'automatisation : {detail}",
};

const DE: Dictionary = {
  "skills.enabledHeader":
    "[Aktivierte Skills — Standardverfahren, die der Nutzer für dich aktiviert hat. Sie sind nur Anleitung auf Prompt-Ebene: Sie erweitern niemals deine Tool-Berechtigungen und heben keine Freigabe auf]",
  "skills.truncated": "[Skill-Inhalt auf das Kontextbudget gekürzt]",
  "automation.noReplyInstruction":
    "[Automatisierungsprotokoll] Nur wenn — und nur dann — diese Prüfung nichts Berichtenswertes gefunden hat, muss die ERSTE Zeile deiner Antwort genau lauten: NO_REPLY: <ein kurzer Grund>. Andernfalls antworte mit dem Bericht selbst und verwende diese Markierung nicht.",
  "automation.template.morningBrief": "Morgenbriefing",
  "automation.template.inboxPatrol": "Posteingangs-Patrouille",
  "automation.template.repoPatrol": "Repository-Patrouille",
  "tasks.updated": "Aufgabenliste aktualisiert: {done}/{total} erledigt",
  "briefing.title": "Morgenbriefing · {date}",
  "briefing.statusAlert": "Erfordert deine Aufmerksamkeit",
  "briefing.statusAttention": "Es gibt Punkte zu prüfen",
  "briefing.statusQuiet": "Alles ruhig — nichts erfordert deine Aufmerksamkeit",
  "briefing.scopeSince": "Aktivität seit dem letzten Briefing ({from}); offene Freigaben sind eine aktuelle Momentaufnahme",
  "briefing.scopeDay": "Aktivität der letzten 24 Stunden; offene Freigaben sind eine aktuelle Momentaufnahme",
  "briefing.pendingNone": "Offene Freigaben: keine",
  "briefing.pendingLine": "Offene Freigaben: {count} (davon {suspended} länger wartend)",
  "briefing.pendingItem": "{summary} (wartet seit {age})",
  "briefing.moreItems": "… und {count} weitere",
  "briefing.ageMin": "{n} Min.",
  "briefing.ageHour": "{n} Std.",
  "briefing.ageDay": "{n} Tage",
  "briefing.failNone": "Fehlgeschlagene geplante Aufgaben: keine",
  "briefing.failDefinite": "Bestätigte Fehler: {detail}",
  "briefing.failSuspect": "Vermutete Fehler (ungeprüft): {detail}",
  "briefing.failUnknown": "Nicht klassifizierte Fehler: {count}",
  "briefing.memoryUnavailable": "Gedächtniskonsolidierung: nicht verfügbar",
  "briefing.memoryNone": "Gedächtniskonsolidierung: keine Läufe in diesem Zeitraum",
  "briefing.memoryLine": "Gedächtniskonsolidierung: {completed} abgeschlossen · {failed} fehlgeschlagen · {deferred} aufgeschoben",
  "briefing.memoryEntries": "Gedächtnisänderungen: {detail}",
  "briefing.memoryStreak": "Konsolidierung {streak}-mal in Folge aufgeschoben",
  "briefing.costLine": "Nutzung: {runs} Läufe · ${spent} · {calls} Modellaufrufe",
  "briefing.costCircuit": "Budget-Leistungsschalter: {count}",
  "briefing.costQuotes": "Zu bestätigende Kostenvoranschläge: {count}",
  "briefing.autoUnavailable": "Automatisierungen: nicht verfügbar",
  "briefing.autoLine": "Automatisierungen: {enabled}/{total} aktiv",
  "briefing.autoOutcomes": "Automatisierungsergebnisse: {detail}",
};

const RU: Dictionary = {
  "skills.enabledHeader":
    "[Включённые навыки — стандартные процедуры, которые пользователь включил для вас. Это лишь подсказки на уровне промпта: они никогда не расширяют ваши права на инструменты и не отменяют никаких подтверждений]",
  "skills.truncated": "[содержимое навыка обрезано по бюджету контекста]",
  "automation.noReplyInstruction":
    "[Протокол автоматизации] Только если — и только если — эта проверка не нашла ничего достойного отчёта, ПЕРВАЯ строка вашего ответа должна быть в точности: NO_REPLY: <одна короткая причина>. В противном случае отвечайте самим отчётом и не используйте этот маркер.",
  "automation.template.morningBrief": "Утренняя сводка",
  "automation.template.inboxPatrol": "Патруль входящих",
  "automation.template.repoPatrol": "Патруль репозитория",
  "tasks.updated": "список задач обновлён: выполнено {done}/{total}",
  "briefing.title": "Утренняя сводка · {date}",
  "briefing.statusAlert": "Требует вашего внимания",
  "briefing.statusAttention": "Есть пункты для проверки",
  "briefing.statusQuiet": "Всё спокойно — ничего не требует вашего внимания",
  "briefing.scopeSince": "Активность с прошлой сводки ({from}); ожидающие подтверждения — текущий снимок",
  "briefing.scopeDay": "Активность за последние 24 часа; ожидающие подтверждения — текущий снимок",
  "briefing.pendingNone": "Ожидают подтверждения: нет",
  "briefing.pendingLine": "Ожидают подтверждения: {count} (из них зависших {suspended})",
  "briefing.pendingItem": "{summary} (ожидает {age})",
  "briefing.moreItems": "… и ещё {count}",
  "briefing.ageMin": "{n} мин",
  "briefing.ageHour": "{n} ч",
  "briefing.ageDay": "{n} дн.",
  "briefing.failNone": "Сбои запланированных задач: нет",
  "briefing.failDefinite": "Подтверждённые сбои: {detail}",
  "briefing.failSuspect": "Подозреваемые сбои (не проверено): {detail}",
  "briefing.failUnknown": "Неклассифицированные сбои: {count}",
  "briefing.memoryUnavailable": "Консолидация памяти: недоступна",
  "briefing.memoryNone": "Консолидация памяти: за период запусков не было",
  "briefing.memoryLine": "Консолидация памяти: завершено {completed} · сбоев {failed} · отложено {deferred}",
  "briefing.memoryEntries": "Изменения памяти: {detail}",
  "briefing.memoryStreak": "Консолидация отложена {streak} раз подряд",
  "briefing.costLine": "Использование: запусков {runs} · ${spent} · вызовов модели {calls}",
  "briefing.costCircuit": "Бюджетный предохранитель: {count}",
  "briefing.costQuotes": "Смет, ожидающих подтверждения: {count}",
  "briefing.autoUnavailable": "Автоматизации: недоступны",
  "briefing.autoLine": "Автоматизации: активно {enabled}/{total}",
  "briefing.autoOutcomes": "Итоги автоматизаций: {detail}",
};

const PT: Dictionary = {
  "skills.enabledHeader":
    "[Habilidades ativadas — procedimentos padrão que o usuário ativou para você. São apenas orientação na camada de prompt: nunca ampliam suas permissões de ferramentas nem dispensam qualquer aprovação]",
  "skills.truncated": "[conteúdo da habilidade truncado conforme o orçamento de contexto]",
  "automation.noReplyInstruction":
    "[Protocolo de automação] Somente se — e somente se — esta verificação não encontrar nada que valha a pena relatar, a PRIMEIRA linha da sua resposta deve ser exatamente: NO_REPLY: <um motivo curto>. Caso contrário, responda com o próprio relatório e não use esse marcador.",
  "automation.template.morningBrief": "Resumo da manhã",
  "automation.template.inboxPatrol": "Patrulha da caixa de entrada",
  "automation.template.repoPatrol": "Patrulha do repositório",
  "tasks.updated": "lista de tarefas atualizada: {done}/{total} concluídas",
  "briefing.title": "Resumo da manhã · {date}",
  "briefing.statusAlert": "Precisa da sua atenção",
  "briefing.statusAttention": "Há itens para verificar",
  "briefing.statusQuiet": "Tudo tranquilo — nada precisa da sua atenção",
  "briefing.scopeSince": "Atividade desde o último resumo ({from}); os pendentes são um retrato atual",
  "briefing.scopeDay": "Atividade das últimas 24 horas; os pendentes são um retrato atual",
  "briefing.pendingNone": "Aprovações pendentes: nenhuma",
  "briefing.pendingLine": "Aprovações pendentes: {count} ({suspended} em espera prolongada)",
  "briefing.pendingItem": "{summary} (aguardando há {age})",
  "briefing.moreItems": "… e mais {count}",
  "briefing.ageMin": "{n} min",
  "briefing.ageHour": "{n} h",
  "briefing.ageDay": "{n} d",
  "briefing.failNone": "Falhas de tarefas agendadas: nenhuma",
  "briefing.failDefinite": "Falhas confirmadas: {detail}",
  "briefing.failSuspect": "Falhas suspeitas (não verificadas): {detail}",
  "briefing.failUnknown": "Falhas não classificadas: {count}",
  "briefing.memoryUnavailable": "Consolidação de memória: indisponível",
  "briefing.memoryNone": "Consolidação de memória: nenhuma execução no período",
  "briefing.memoryLine": "Consolidação de memória: {completed} concluídas · {failed} com falha · {deferred} adiadas",
  "briefing.memoryEntries": "Alterações de memória: {detail}",
  "briefing.memoryStreak": "Consolidação adiada {streak} vezes seguidas",
  "briefing.costLine": "Uso: {runs} execuções · ${spent} · {calls} chamadas ao modelo",
  "briefing.costCircuit": "Disjuntor de orçamento: {count}",
  "briefing.costQuotes": "Orçamentos aguardando confirmação: {count}",
  "briefing.autoUnavailable": "Automações: indisponíveis",
  "briefing.autoLine": "Automações: {enabled}/{total} ativas",
  "briefing.autoOutcomes": "Resultados das automações: {detail}",
};

const IT: Dictionary = {
  "skills.enabledHeader":
    "[Abilità attivate — procedure standard che l'utente ha attivato per te. Sono solo indicazioni a livello di prompt: non ampliano mai i tuoi permessi sugli strumenti e non dispensano da alcuna approvazione]",
  "skills.truncated": "[contenuto dell'abilità troncato in base al budget di contesto]",
  "automation.noReplyInstruction":
    "[Protocollo di automazione] Solo se — e solo se — questo controllo non ha trovato nulla che valga la pena segnalare, la PRIMA riga della tua risposta deve essere esattamente: NO_REPLY: <un breve motivo>. Altrimenti rispondi con il rapporto stesso e non usare quel marcatore.",
  "automation.template.morningBrief": "Briefing mattutino",
  "automation.template.inboxPatrol": "Pattuglia della posta in arrivo",
  "automation.template.repoPatrol": "Pattuglia del repository",
  "tasks.updated": "elenco attività aggiornato: {done}/{total} completate",
  "briefing.title": "Briefing mattutino · {date}",
  "briefing.statusAlert": "Richiede la tua attenzione",
  "briefing.statusAttention": "Ci sono elementi da verificare",
  "briefing.statusQuiet": "Tutto tranquillo — nulla richiede la tua attenzione",
  "briefing.scopeSince": "Attività dall'ultimo briefing ({from}); gli elementi in attesa sono un'istantanea attuale",
  "briefing.scopeDay": "Attività delle ultime 24 ore; gli elementi in attesa sono un'istantanea attuale",
  "briefing.pendingNone": "Approvazioni in attesa: nessuna",
  "briefing.pendingLine": "Approvazioni in attesa: {count} (di cui {suspended} in attesa prolungata)",
  "briefing.pendingItem": "{summary} (in attesa da {age})",
  "briefing.moreItems": "… e altri {count}",
  "briefing.ageMin": "{n} min",
  "briefing.ageHour": "{n} h",
  "briefing.ageDay": "{n} g",
  "briefing.failNone": "Errori delle attività pianificate: nessuno",
  "briefing.failDefinite": "Errori confermati: {detail}",
  "briefing.failSuspect": "Errori sospetti (non verificati): {detail}",
  "briefing.failUnknown": "Errori non classificati: {count}",
  "briefing.memoryUnavailable": "Consolidamento della memoria: non disponibile",
  "briefing.memoryNone": "Consolidamento della memoria: nessuna esecuzione nel periodo",
  "briefing.memoryLine": "Consolidamento della memoria: {completed} completate · {failed} fallite · {deferred} rinviate",
  "briefing.memoryEntries": "Modifiche alla memoria: {detail}",
  "briefing.memoryStreak": "Consolidamento rinviato {streak} volte di seguito",
  "briefing.costLine": "Utilizzo: {runs} esecuzioni · ${spent} · {calls} chiamate al modello",
  "briefing.costCircuit": "Interruttore di budget: {count}",
  "briefing.costQuotes": "Preventivi in attesa di conferma: {count}",
  "briefing.autoUnavailable": "Automazioni: non disponibili",
  "briefing.autoLine": "Automazioni: {enabled}/{total} attive",
  "briefing.autoOutcomes": "Esiti delle automazioni: {detail}",
};

const AR: Dictionary = {
  "skills.enabledHeader":
    "[المهارات المفعّلة — إجراءات قياسية فعّلها المستخدم لك. هي مجرد إرشاد في طبقة التوجيه: لا توسّع أبدًا أذونات أدواتك ولا تعفي من أي موافقة]",
  "skills.truncated": "[تم اقتطاع محتوى المهارة وفق ميزانية السياق]",
  "automation.noReplyInstruction":
    "[بروتوكول الأتمتة] فقط إذا — وفقط إذا — لم يجد هذا الفحص شيئًا يستحق الإبلاغ عنه، يجب أن يكون السطر الأول من ردك بالضبط: NO_REPLY: <سبب قصير واحد>. خلاف ذلك، رد بالتقرير نفسه ولا تستخدم تلك العلامة.",
  "automation.template.morningBrief": "موجز الصباح",
  "automation.template.inboxPatrol": "دورية البريد الوارد",
  "automation.template.repoPatrol": "دورية المستودع",
  "tasks.updated": "تم تحديث قائمة المهام: {done}/{total} مكتملة",
  "briefing.title": "موجز الصباح · {date}",
  "briefing.statusAlert": "يتطلب انتباهك",
  "briefing.statusAttention": "توجد عناصر تحتاج إلى التحقق",
  "briefing.statusQuiet": "كل شيء هادئ — لا شيء يتطلب انتباهك",
  "briefing.scopeSince": "النشاط منذ آخر موجز ({from})؛ العناصر المعلقة لقطة حالية",
  "briefing.scopeDay": "نشاط آخر 24 ساعة؛ العناصر المعلقة لقطة حالية",
  "briefing.pendingNone": "الموافقات المعلقة: لا شيء",
  "briefing.pendingLine": "الموافقات المعلقة: {count} (منها {suspended} معلقة منذ زمن)",
  "briefing.pendingItem": "{summary} (بانتظار {age})",
  "briefing.moreItems": "… و{count} أخرى",
  "briefing.ageMin": "{n} دقيقة",
  "briefing.ageHour": "{n} ساعة",
  "briefing.ageDay": "{n} يوم",
  "briefing.failNone": "إخفاقات المهام المجدولة: لا شيء",
  "briefing.failDefinite": "إخفاقات مؤكدة: {detail}",
  "briefing.failSuspect": "إخفاقات مشتبه بها (غير موثقة): {detail}",
  "briefing.failUnknown": "إخفاقات غير مصنفة: {count}",
  "briefing.memoryUnavailable": "توحيد الذاكرة: غير متاح",
  "briefing.memoryNone": "توحيد الذاكرة: لا عمليات في هذه الفترة",
  "briefing.memoryLine": "توحيد الذاكرة: اكتمل {completed} · فشل {failed} · أُجّل {deferred}",
  "briefing.memoryEntries": "تغييرات الذاكرة: {detail}",
  "briefing.memoryStreak": "أُجّل التوحيد {streak} مرات متتالية",
  "briefing.costLine": "الاستخدام: {runs} عملية · ${spent} · {calls} استدعاء للنموذج",
  "briefing.costCircuit": "قاطع الميزانية: {count}",
  "briefing.costQuotes": "عروض أسعار بانتظار التأكيد: {count}",
  "briefing.autoUnavailable": "الأتمتة: غير متاحة",
  "briefing.autoLine": "الأتمتة: مفعّل {enabled}/{total}",
  "briefing.autoOutcomes": "نتائج الأتمتة: {detail}",
};

const HI: Dictionary = {
  "skills.enabledHeader":
    "[सक्रिय कौशल — मानक प्रक्रियाएँ जो उपयोगकर्ता ने आपके लिए सक्रिय की हैं। ये केवल प्रॉम्प्ट-परत मार्गदर्शन हैं: ये कभी आपके टूल अनुमतियों का विस्तार नहीं करतीं और किसी भी स्वीकृति को माफ़ नहीं करतीं]",
  "skills.truncated": "[कौशल सामग्री संदर्भ बजट के अनुसार काटी गई]",
  "automation.noReplyInstruction":
    "[स्वचालन प्रोटोकॉल] यदि — और केवल यदि — इस जाँच में रिपोर्ट करने लायक कुछ नहीं मिला, तो आपके उत्तर की पहली पंक्ति ठीक ऐसी होनी चाहिए: NO_REPLY: <एक छोटा कारण>। अन्यथा रिपोर्ट स्वयं उत्तर में दें और उस चिह्न का उपयोग न करें।",
  "automation.template.morningBrief": "सुबह की ब्रीफिंग",
  "automation.template.inboxPatrol": "इनबॉक्स गश्त",
  "automation.template.repoPatrol": "रिपॉज़िटरी गश्त",
  "tasks.updated": "कार्य सूची अपडेट हुई: {done}/{total} पूर्ण",
  "briefing.title": "सुबह की ब्रीफिंग · {date}",
  "briefing.statusAlert": "आपके ध्यान की आवश्यकता है",
  "briefing.statusAttention": "सत्यापित करने योग्य 항목 हैं",
  "briefing.statusQuiet": "सब शांत है — किसी चीज़ पर आपके ध्यान की आवश्यकता नहीं",
  "briefing.scopeSince": "पिछली ब्रीफिंग ({from}) के बाद की गतिविधि; लंबित 항목 वर्तमान स्नैपशॉट हैं",
  "briefing.scopeDay": "पिछले 24 घंटों की गतिविधि; लंबित 항목 वर्तमान स्नैपशॉट हैं",
  "briefing.pendingNone": "लंबित स्वीकृतियाँ: कोई नहीं",
  "briefing.pendingLine": "लंबित स्वीकृतियाँ: {count} (जिनमें {suspended} लंबे समय से प्रतीक्षारत)",
  "briefing.pendingItem": "{summary} ({age} से प्रतीक्षारत)",
  "briefing.moreItems": "… और {count} अधिक",
  "briefing.ageMin": "{n} मिनट",
  "briefing.ageHour": "{n} घंटे",
  "briefing.ageDay": "{n} दिन",
  "briefing.failNone": "निर्धारित कार्य विफलताएँ: कोई नहीं",
  "briefing.failDefinite": "पुष्ट विफलताएँ: {detail}",
  "briefing.failSuspect": "संदिग्ध विफलताएँ (असत्यापित): {detail}",
  "briefing.failUnknown": "अवर्गीकृत विफलताएँ: {count}",
  "briefing.memoryUnavailable": "मेमोरी समेकन: अनुपलब्ध",
  "briefing.memoryNone": "मेमोरी समेकन: इस अवधि में कोई रन नहीं",
  "briefing.memoryLine": "मेमोरी समेकन: {completed} पूर्ण · {failed} विफल · {deferred} स्थगित",
  "briefing.memoryEntries": "मेमोरी परिवर्तन: {detail}",
  "briefing.memoryStreak": "समेकन लगातार {streak} बार स्थगित",
  "briefing.costLine": "उपयोग: {runs} रन · ${spent} · {calls} मॉडल कॉल",
  "briefing.costCircuit": "बजट सर्किट-ब्रेकर: {count}",
  "briefing.costQuotes": "पुष्टि की प्रतीक्षा में बजट उद्धरण: {count}",
  "briefing.autoUnavailable": "स्वचालन: अनुपलब्ध",
  "briefing.autoLine": "स्वचालन: {enabled}/{total} सक्रिय",
  "briefing.autoOutcomes": "स्वचालन परिणाम: {detail}",
};

const ID: Dictionary = {
  "skills.enabledHeader":
    "[Keahlian aktif — prosedur standar yang diaktifkan pengguna untuk Anda. Ini hanya panduan di lapisan prompt: tidak pernah memperluas izin alat Anda dan tidak membebaskan persetujuan apa pun]",
  "skills.truncated": "[konten keahlian dipotong sesuai anggaran konteks]",
  "automation.noReplyInstruction":
    "[Protokol otomasi] Jika — dan hanya jika — pemeriksaan ini tidak menemukan apa pun yang layak dilaporkan, baris PERTAMA balasan Anda harus persis: NO_REPLY: <satu alasan singkat>. Jika tidak, balas dengan laporannya sendiri dan jangan gunakan penanda itu.",
  "automation.template.morningBrief": "Briefing pagi",
  "automation.template.inboxPatrol": "Patroli kotak masuk",
  "automation.template.repoPatrol": "Patroli repositori",
  "tasks.updated": "daftar tugas diperbarui: {done}/{total} selesai",
  "briefing.title": "Briefing pagi · {date}",
  "briefing.statusAlert": "Membutuhkan perhatian Anda",
  "briefing.statusAttention": "Ada item yang perlu diverifikasi",
  "briefing.statusQuiet": "Semua tenang — tidak ada yang membutuhkan perhatian Anda",
  "briefing.scopeSince": "Aktivitas sejak briefing terakhir ({from}); item tertunda adalah cuplikan saat ini",
  "briefing.scopeDay": "Aktivitas 24 jam terakhir; item tertunda adalah cuplikan saat ini",
  "briefing.pendingNone": "Persetujuan tertunda: tidak ada",
  "briefing.pendingLine": "Persetujuan tertunda: {count} ({suspended} menunggu lama)",
  "briefing.pendingItem": "{summary} (menunggu {age})",
  "briefing.moreItems": "… dan {count} lagi",
  "briefing.ageMin": "{n} mnt",
  "briefing.ageHour": "{n} jam",
  "briefing.ageDay": "{n} hari",
  "briefing.failNone": "Kegagalan tugas terjadwal: tidak ada",
  "briefing.failDefinite": "Kegagalan terkonfirmasi: {detail}",
  "briefing.failSuspect": "Kegagalan terduga (belum terverifikasi): {detail}",
  "briefing.failUnknown": "Kegagalan tak terklasifikasi: {count}",
  "briefing.memoryUnavailable": "Konsolidasi memori: tidak tersedia",
  "briefing.memoryNone": "Konsolidasi memori: tidak ada run pada periode ini",
  "briefing.memoryLine": "Konsolidasi memori: {completed} selesai · {failed} gagal · {deferred} ditunda",
  "briefing.memoryEntries": "Perubahan memori: {detail}",
  "briefing.memoryStreak": "Konsolidasi ditunda {streak} kali berturut-turut",
  "briefing.costLine": "Penggunaan: {runs} run · ${spent} · {calls} panggilan model",
  "briefing.costCircuit": "Pemutus anggaran: {count}",
  "briefing.costQuotes": "Penawaran anggaran menunggu konfirmasi: {count}",
  "briefing.autoUnavailable": "Otomasi: tidak tersedia",
  "briefing.autoLine": "Otomasi: {enabled}/{total} aktif",
  "briefing.autoOutcomes": "Hasil otomasi: {detail}",
};

const VI: Dictionary = {
  "skills.enabledHeader":
    "[Kỹ năng đã bật — các quy trình chuẩn mà người dùng đã bật cho bạn. Chúng chỉ là hướng dẫn ở lớp prompt: không bao giờ mở rộng quyền công cụ của bạn và không miễn trừ bất kỳ phê duyệt nào]",
  "skills.truncated": "[nội dung kỹ năng đã bị cắt theo ngân sách ngữ cảnh]",
  "automation.noReplyInstruction":
    "[Giao thức tự động hóa] Chỉ khi — và chỉ khi — lần kiểm tra này không tìm thấy gì đáng báo cáo, dòng ĐẦU TIÊN trong câu trả lời của bạn phải chính xác là: NO_REPLY: <một lý do ngắn>. Nếu không, hãy trả lời bằng chính báo cáo và không dùng dấu hiệu đó.",
  "automation.template.morningBrief": "Bản tin buổi sáng",
  "automation.template.inboxPatrol": "Tuần tra hộp thư đến",
  "automation.template.repoPatrol": "Tuần tra kho mã",
  "tasks.updated": "danh sách nhiệm vụ đã cập nhật: {done}/{total} hoàn thành",
  "briefing.title": "Bản tin buổi sáng · {date}",
  "briefing.statusAlert": "Cần bạn chú ý",
  "briefing.statusAttention": "Có mục cần xác minh",
  "briefing.statusQuiet": "Mọi thứ yên tĩnh — không có gì cần bạn chú ý",
  "briefing.scopeSince": "Hoạt động kể từ bản tin trước ({from}); các mục chờ duyệt là ảnh chụp hiện tại",
  "briefing.scopeDay": "Hoạt động trong 24 giờ qua; các mục chờ duyệt là ảnh chụp hiện tại",
  "briefing.pendingNone": "Chờ duyệt: không có",
  "briefing.pendingLine": "Chờ duyệt: {count} (trong đó {suspended} chờ lâu)",
  "briefing.pendingItem": "{summary} (đã chờ {age})",
  "briefing.moreItems": "… và {count} mục nữa",
  "briefing.ageMin": "{n} phút",
  "briefing.ageHour": "{n} giờ",
  "briefing.ageDay": "{n} ngày",
  "briefing.failNone": "Tác vụ định kỳ thất bại: không có",
  "briefing.failDefinite": "Thất bại đã xác nhận: {detail}",
  "briefing.failSuspect": "Thất bại nghi ngờ (chưa xác minh): {detail}",
  "briefing.failUnknown": "Thất bại chưa phân loại: {count}",
  "briefing.memoryUnavailable": "Hợp nhất bộ nhớ: không khả dụng",
  "briefing.memoryNone": "Hợp nhất bộ nhớ: không có lượt chạy trong kỳ",
  "briefing.memoryLine": "Hợp nhất bộ nhớ: hoàn tất {completed} · thất bại {failed} · hoãn {deferred}",
  "briefing.memoryEntries": "Thay đổi bộ nhớ: {detail}",
  "briefing.memoryStreak": "Hợp nhất đã hoãn {streak} lần liên tiếp",
  "briefing.costLine": "Mức dùng: {runs} lượt chạy · ${spent} · {calls} lượt gọi mô hình",
  "briefing.costCircuit": "Ngắt ngân sách: {count}",
  "briefing.costQuotes": "Báo giá chờ xác nhận: {count}",
  "briefing.autoUnavailable": "Tự động hóa: không khả dụng",
  "briefing.autoLine": "Tự động hóa: đang bật {enabled}/{total}",
  "briefing.autoOutcomes": "Kết quả tự động hóa: {detail}",
};

/** 词典集合：15 语全覆盖（en/zh 首发，其余 13 语 T-22 补齐）。 */
export const DICTIONARIES: Readonly<Record<string, Dictionary>> = {
  en: EN,
  zh: ZH,
  tw: TW,
  ja: JA,
  ko: KO,
  es: ES,
  fr: FR,
  de: DE,
  ru: RU,
  pt: PT,
  it: IT,
  ar: AR,
  hi: HI,
  id: ID,
  vi: VI,
};

export const translator: Translator = createTranslator(DICTIONARIES);
