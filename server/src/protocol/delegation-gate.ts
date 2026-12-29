// 发起门三档判定（T-166 一期接线；口径正本＝peer-delegation-
// design-2026-11-28 §2.2，用户 2026-11-28 23:22 拍板）：
//   档一 本轮明令直派——主人本轮亲口/亲笔点名目标与任务，免派活卡；
//   档二 自主动议（缺省）——机器人自己决定派活，照常弹卡；
//   档三 常设授权——设置面预建的 (发起 bot → 目标 bot) 授权在场，免卡。
// 外部 A2A 目标永远档二（档一对外部只免重复确认不免卡、档三不
// 对外部生效）：任务正文出我方治理面，成本敞口与内部不同构。
//
// 本服务只做「判定」：管线在开票前咨询（auto＝跳过派活卡、落
// by=delegation-gate 账），工具执行器以同一函数同一输入重算、
// 把档位与 orderQuote 写进委派记录（prepareOrder 的 initiation）
// ——判定是纯函数式派生（只读本服务登记的 run 记录），两处同
// 输入必得同结论，不存在「管线放行、记录另一档」的分叉。
//
// 防伪造（档一的命门）：模型自称 onOwnersOrder 不算数——
// orderQuote 必须逐字命中本 run 登记在案的凭据之一：
//   (a) 主人亲笔段（composer segment）：段绑定的执行者与本次
//       目标解析后一致、段任务文本与本次 task 逐字一致（空白
//       折叠口径）、引文是段原文的子串；或
//   (b) 本轮主人原话：引文逐字是本 run 的主人消息原文的子串，
//       且引文自身点到目标、逐字涵盖本次任务文本（防借真引文
//       夹带自改任务——与 (a) 同等钉死）。
// 且档一只对「登记段/原话的那个 run 本身」的调用生效（子 run
// 里的 bot 读得到根 run 的原话也不许冒用——明令是主人对当前
// 这个机器人的指令，不是全链通行证）。段按 run 登记、新 run
// 覆盖旧登记，跨轮重放自然失效。
//
// 档三的授权快照随 run 载荷喂入（站点设置面是其存储正本）；
// 判定按 (根 run 登记的快照, 调用方 bot, 解析后目标) 现查——
// 子 run 的分派同样吃授权（授权是账号级治理对象，按有序对判，
// 与根/子无关），但交接门 K-21 在受理段排在发起门之前、授权
// 不许绕门（受理判定顺序：名册→交接门→发起门→三闸）。

import type { ActorRef } from "../kernel/events.js";
import {
  sameDelegationName,
  sameTaskText,
  type ComposerSegment,
  type StandingDelegationGrant,
} from "../kernel/composer-segments.js";
import type { DelegationTargetInfo } from "../kernel/team-dispatch.js";

/** 一次 run 的发起门登记（run 受理时由装配经 onRunComposer 落记）。 */
export interface DelegationRunRecord {
  sessionId: string;
  segments?: ComposerSegment[];
  grants?: StandingDelegationGrant[];
  /** 本 run 的主人消息原文（档一 (b) 路的核对底本）。 */
  taskText?: string;
  updatedAt: number;
}

export interface DelegationGateVerdict {
  auto: boolean;
  /** auto 时的档位：1＝明令直派、3＝常设授权。非 auto 恒为 2（缺省档）。 */
  tier: 1 | 2 | 3;
  /** 档一的原话引用（落委派记录与卡面归属，供主人事后核对）。 */
  orderQuote?: string;
  /** 判定理由码（审计与测试识别用）。 */
  reason:
    | "owner-order-segment"
    | "owner-order-quote"
    | "standing-grant"
    | "external-always-card"
    | "default-card";
}

export interface DelegationGateOptions {
  /** 会话 → 链根会话（装配接 dispatcher/lineage；解析不到回 undefined 按本会话为根）。 */
  rootOf: (sessionId: string) => string | undefined;
  /** 调用者可委派目标清单（与受理段 resolveTarget 同源同判）。 */
  targetsOf: (userId: string | undefined, sessionId: string) => DelegationTargetInfo[];
  now?: () => number;
}

/** 登记保留期：与 run 账务上下文同宽限（迟到子 run 仍要解析档三快照）。 */
const RECORD_TTL_MS = 2 * 60 * 60 * 1000;

const DELEGATION_TOOLS = new Set(["delegate_to_agent", "ask_teammate"]);

// loop99: 登记表有界 + 时钟倒退宽限 + 引文/任务长度封顶（超限落
// 档二照常开卡，不静默截断后冒充核对通过）。
const RECORD_MAX = 2048;
const CLOCK_SKEW_MS = 5 * 60 * 1000;
const TASK_TEXT_MAX = 32768;
const ORDER_QUOTE_MAX = 4096;
const TASK_ARG_MAX = 20000;
const TARGET_ARG_MAX = 256;

const flatText = (s: string): string => s.replace(/\s+/g, " ").trim();

// loop99 档一 (b) 结构钉死：引文里目标名须出现在任务之前、且名与
// 任务之间只许连接词/标点（让秘书查／让秘书帮忙查／ask Alice to
// check）。旧口径只查「名是引文子串＋任务是引文子串」，主人说
// 「让小明查天气，不要删文件」时模型抽 task=删文件 也能免卡——
// 否定子句被抽成明令；短名 Al 还能蹭 Alice 的点名。间隙含实词
// （查天气，不要）或名是更长 ASCII 名的一部分（Al⊂Alice）一律
// 不算点名，落档二开卡（安全方向，合法口述形态见上）。
const NAME_TASK_GAP = /^[\s，。、:：;；,.!?！？\-—~·]*(?:去|帮忙|帮我|请|来|to|please|and|then)?[\s，。、:：;；,.!?！？\-—~·]*$/i;
const ASCII_ALNUM = /[A-Za-z0-9]/;
function quoteOrdersTask(quoteFlat: string, taskFlat: string, names: readonly string[]): boolean {
  if (!taskFlat) return false;
  const quoteLower = quoteFlat.toLowerCase();
  const lowerSameLength = quoteLower.length === quoteFlat.length;
  for (let taskAt = quoteFlat.indexOf(taskFlat); taskAt >= 0; taskAt = quoteFlat.indexOf(taskFlat, taskAt + 1)) {
    for (const rawName of names) {
      const name = flatText(rawName);
      if (!name) continue;
      const hay = lowerSameLength ? quoteLower : quoteFlat;
      const needle = lowerSameLength ? name.toLowerCase() : name;
      for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) {
        const end = at + needle.length;
        if (end > taskAt) continue;
        // ASCII 名边界：名不能是更长 ASCII 词的一部分（Al⊂Alice、
        // bot-a⊂bot-abc）；CJK 名无词界概念，靠间隙规则把关。
        if (ASCII_ALNUM.test(name[0]!) && at > 0 && ASCII_ALNUM.test(quoteFlat[at - 1]!)) continue;
        if (ASCII_ALNUM.test(name[name.length - 1]!) && end < quoteFlat.length && ASCII_ALNUM.test(quoteFlat[end]!)) continue;
        if (NAME_TASK_GAP.test(quoteFlat.slice(end, taskAt))) return true;
      }
    }
  }
  return false;
}

export class DelegationGateService {
  private readonly records = new Map<string, DelegationRunRecord>();
  private readonly rootOf: DelegationGateOptions["rootOf"];
  private readonly targetsOf: DelegationGateOptions["targetsOf"];
  private readonly now: () => number;

  constructor(options: DelegationGateOptions) {
    this.rootOf = options.rootOf;
    this.targetsOf = options.targetsOf;
    this.now = options.now ?? Date.now;
  }

  /** run 受理登记：新 run 整条覆盖本会话旧登记（段与原话按 run 铸造、跨轮不重放）。 */
  noteRun(input: {
    sessionId: string;
    segments?: ComposerSegment[];
    grants?: StandingDelegationGrant[];
    taskText?: string;
  }): void {
    // loop99: 登记即拷贝（调用方事后改数组/条目不许回写登记表，
    // 否则段/授权可在登记后被塞入伪造条目）；taskText 封顶；
    // 表有界——先清过期，仍超限丢最旧（旧口径只清过期，TTL 内
    // 灌 20000 会话全留内存）。重登记先删后设刷新淘汰序。
    this.records.delete(input.sessionId);
    this.records.set(input.sessionId, {
      sessionId: input.sessionId,
      ...(input.segments !== undefined
        ? { segments: input.segments.map((seg) => ({ ...seg })) }
        : {}),
      ...(input.grants !== undefined
        ? { grants: input.grants.map((grant) => ({ ...grant })) }
        : {}),
      ...(input.taskText !== undefined
        ? { taskText: [...input.taskText].slice(0, TASK_TEXT_MAX).join("") }
        : {}),
      updatedAt: this.now(),
    });
    if (this.records.size > 512) {
      const now = this.now();
      for (const [key, value] of this.records) {
        if (!Number.isFinite(value.updatedAt) || now - value.updatedAt > RECORD_TTL_MS) {
          this.records.delete(key);
        }
      }
      while (this.records.size > RECORD_MAX) {
        const oldest = this.records.keys().next().value as string;
        this.records.delete(oldest);
      }
    }
  }

  private fresh(record: DelegationRunRecord | undefined): DelegationRunRecord | undefined {
    if (!record) return undefined;
    // loop99: 时钟非有限/大倒退（age 为负超宽限）一律按过期落
    // 档二——旧口径 age 负数恒 ≤TTL，时钟回拨十年登记仍「新鲜」
    // 免卡。五分钟内 NTP 小回拨不误伤。
    const age = this.now() - record.updatedAt;
    return Number.isFinite(age) && age >= -CLOCK_SKEW_MS && age <= RECORD_TTL_MS
      ? record
      : undefined;
  }

  /**
   * 判定一次委派调用的发起门档位。只认 delegate_to_agent /
   * ask_teammate 两件工具；其余工具一律非 auto（本服务不管）。
   * 目标解析与受理段同判：清单内按 id/ref 精确或名字/别名精确
   * 命中；解析不到（未知/重名）按档二走——卡照常开，受理段的
   * 拒绝回串（含合法清单）在执行期给出，不许发起门替它吞掉。
   */
  verdict(input: {
    sessionId: string;
    actor?: ActorRef;
    toolName: string;
    args: Record<string, unknown>;
  }): DelegationGateVerdict {
    const card: DelegationGateVerdict = { auto: false, tier: 2, reason: "default-card" };
    if (!DELEGATION_TOOLS.has(input.toolName)) return card;
    const targetArg = typeof input.args.target === "string" ? input.args.target.trim() : "";
    const taskArg = typeof input.args.task === "string" ? input.args.task : "";
    if (!targetArg || !taskArg.trim()) return card;
    if (targetArg.length > TARGET_ARG_MAX || taskArg.length > TASK_ARG_MAX) return card;

    // —— 目标解析（清单同源）：命中条目定 resolvedId 与内外 ——
    // loop99: 名册回调抛错落档二开卡，不许把判定异常抛进管线
    // 拖垮整轮（fail-closed 到卡面，主人仍可裁决）。
    let targets: DelegationTargetInfo[];
    try {
      targets = this.targetsOf(input.actor?.userId, input.sessionId);
    } catch {
      return card;
    }
    if (!Array.isArray(targets)) return card;
    const byId = targets.find((entry) => entry.targetId === targetArg);
    const byName = targets.filter(
      (entry) =>
        sameDelegationName(entry.name, targetArg) ||
        (entry.alias !== undefined && sameDelegationName(entry.alias, targetArg)),
    );
    const uniqueByName = [...new Map(byName.map((entry) => [entry.targetId, entry])).values()];
    const matched = byId ?? (uniqueByName.length === 1 ? uniqueByName[0] : undefined);
    const resolvedId = matched?.targetId ?? (targetArg.startsWith("ext_") ? targetArg : undefined);
    const isExternal = resolvedId !== undefined && resolvedId.startsWith("ext_");
    if (isExternal) return { auto: false, tier: 2, reason: "external-always-card" };
    if (resolvedId === undefined) return card;

    // —— 档一：明令直派（只认登记 run 本身的调用） ——
    const own = this.fresh(this.records.get(input.sessionId));
    const onOwnersOrder = input.args.onOwnersOrder === true;
    const orderQuote =
      typeof input.args.orderQuote === "string" ? input.args.orderQuote.trim() : "";
    if (onOwnersOrder && orderQuote && orderQuote.length <= ORDER_QUOTE_MAX && own) {
      // (a) 亲笔段：段与本次调用同符同目标同任务、引文出段原文。
      const segment = (own.segments ?? []).find((seg) => {
        const sigilOk =
          (seg.sigil === "@" && input.toolName === "ask_teammate") ||
          (seg.sigil === "#" && input.toolName === "delegate_to_agent");
        if (!sigilOk) return false;
        // loop99: 只有名字绑定的段，名字在清单里折叠后必须唯一
        // 命中——ＡＢ 与 AB 两机器人同折时，绑 AB 的段不许给
        // ＡＢ 免卡（旧口径只比 matched 一家，折叠碰撞即串人）。
        const nameUnique =
          seg.targetName !== undefined &&
          new Set(
            targets
              .filter(
                (entry) =>
                  sameDelegationName(entry.name, seg.targetName!) ||
                  (entry.alias !== undefined && sameDelegationName(entry.alias, seg.targetName!)),
              )
              .map((entry) => entry.targetId),
          ).size === 1;
        const targetOk =
          (seg.targetId !== undefined && seg.targetId === resolvedId) ||
          (nameUnique &&
            matched !== undefined &&
            sameDelegationName(seg.targetName!, matched.name));
        // loop99: 引文须真引到任务（旧口径 orderQuote="#" 这种
        // 单字符子串也算逐字引文，审计账上无从核对主人原话）。
        return (
          targetOk &&
          sameTaskText(seg.task, taskArg) &&
          seg.raw.includes(orderQuote) &&
          flatText(orderQuote).includes(flatText(seg.task))
        );
      });
      if (segment) {
        return { auto: true, tier: 1, orderQuote, reason: "owner-order-segment" };
      }
      // (b) 本轮原话：引文逐字是主人本 run 消息原文的子串，且
      // 引文自身须点到目标、并逐字涵盖本次任务文本——只凭「引
      // 文出自原话」不许放行：借真引文夹带自改的任务，与 (a)
      // 的逐字钉死同罪（本批实测抓到：引文是亲笔段原文、任务
      // 被换成另一件，旧 (b) 照样免卡）。
      if (matched && own.taskText && own.taskText.includes(orderQuote)) {
        const quoteFlat = flatText(orderQuote);
        // loop99: 名须在任务之前且间隙只许连接词（见
        // quoteOrdersTask）——子串双含不算明令，否定子句抽取与
        // 短名蹭长名一律落档二。
        const taskCovered = quoteOrdersTask(quoteFlat, flatText(taskArg), [
          matched.name,
          ...(matched.alias !== undefined ? [matched.alias] : []),
          resolvedId,
        ]);
        const targetNamed = taskCovered;
        // 引文自带触发符时符定工具：主人写 @ 是召唤、写 # 是
        // 外包，形态由主人选定，不许模型借 (b) 路偷换（@ 段
        // 拿去 async 外包即此例）。
        const quoteSigil = orderQuote.startsWith("@")
          ? "@"
          : orderQuote.startsWith("#")
            ? "#"
            : undefined;
        const sigilOk =
          quoteSigil === undefined ||
          (quoteSigil === "@" && input.toolName === "ask_teammate") ||
          (quoteSigil === "#" && input.toolName === "delegate_to_agent");
        if (taskCovered && targetNamed && sigilOk) {
          return { auto: true, tier: 1, orderQuote, reason: "owner-order-quote" };
        }
      }
    }

    // —— 档三：常设授权（根 run 登记的快照，按有序对现查） ——
    let rootId = input.sessionId;
    try {
      rootId = this.rootOf(input.sessionId) ?? input.sessionId;
    } catch {
      return card;
    }
    const rootRecord = rootId === input.sessionId ? own : this.fresh(this.records.get(rootId));
    const grants = rootRecord?.grants ?? own?.grants;
    const fromBotId = input.actor?.botId;
    if (
      fromBotId &&
      grants?.some(
        (grant) =>
          grant.fromBotId === fromBotId &&
          (grant.toBotId === resolvedId || grant.toBotId === "*"),
      )
    ) {
      return { auto: true, tier: 3, reason: "standing-grant" };
    }
    return card;
  }

  /**
   * 执行器面：把判定结果折成 prepareOrder 的 initiation 入参
   * （档位＋档一引文）。与管线咨询共用 verdict 同一实现——执行
   * 器以相同入参重算，结论必一致。
   */
  initiationFor(input: {
    sessionId: string;
    actor?: ActorRef;
    toolName: string;
    args: Record<string, unknown>;
  }): { tier: 1 | 2 | 3; orderQuote?: string } {
    const verdict = this.verdict(input);
    return verdict.auto
      ? { tier: verdict.tier, ...(verdict.orderQuote ? { orderQuote: verdict.orderQuote } : {}) }
      : { tier: 2 };
  }
}
