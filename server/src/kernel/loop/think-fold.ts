// 思考残签折叠（T-136）：把混进正文 content 的思考文本折出。
//
// 背景（2026-11-24 生产冒烟实证，会话 bw8-s-mwtqdinp-cqe96r）：某些
// 上游中转把模型的 reasoning 并入 content 通道下发——正文开头是整段
// 内心独白（「The user's message is a bare "@" mention. I need to
// greet them and offer help.」）＋一个字面 </think> 残签，随后才是
// 回复正文。access 层只认 reasoning_content 独立字段，对 content 里
// 的字面 <think>/</think> 标签没有任何解析；loop 落账、协议桥、五
// 个消费面（TG 四面＋网页托管面）全都照单全收，于是独白直接上屏。
// 与 T-131 的分界：旁白标记管「带工具调用步的文本」，本模块管「无
// 结构标记可依的最终步文本」——模型把思考直接写进正文时，唯一可
// 依的结构就是 think 标签本身。
//
// 折叠规则（结构优先，只认标签、不猜语义）：
//  - 成对 <think>…</think>：整块折出（块内容进 think）。
//  - 落单 </think>（无对应开签）：开签必是在中转途中丢的——该签
//    之前自本条消息开头（或上一成对块结束）以来累积的全部文本视
//    为思考块折出（事故原案形态）。仅限首个落单闭签且此前没有成
//    对块完成过；再往后的落单闭签只剥签本身，不再整段转换（防
//    误伤：正文写完后偶现的残签不许把整篇正文吞进思考）。
//  - 落单 <think> 未闭合：其后全部文本是思考（思考未写完即截断）。
//  - 代码区域不许误杀：栅栏代码块（``` / ~~~）与行内代码（反引号
//    对）内的标签是字面文本，逐字保留、不触发任何折叠。
//  - 无标签时逐字返回（folded=false），正常消息零行为变化。
//  - 空正文回落：折叠后正文为空（整条消息只有思考）时不硬折——
//    只剥除散签、思考原文作正文返回（folded 仅当剥签改变了文本
//    时为 true、think 为空）。理由：空回复会污染答案缓存且用户
//    什么都看不到；此形态下模型本就没产出答案，保留原文比清空
//    更诚实。此回落只在「折完为空」时触发，事故形态（独白＋正文）
//    不受影响。
//
// 裸独白（全无标签、纯以自述推理口吻写进正文）不在本模块范围：
// 无结构可依，启发式误伤正常正文的风险不可控——已记 T-136 报告
// 待裁，本函数宁可少杀。

export interface ThinkFoldResult {
  /** 清洗后的正文（folded=false 时与入参逐字一致）。 */
  text: string;
  /** 折出的思考文本（多个思考块以空行连接；无折叠时为空串）。 */
  think: string;
  /** 是否发生折叠（含空正文回落时仅剥签的形态）。 */
  folded: boolean;
}

interface Atom {
  code: boolean;
  text: string;
}

// 标签变体（loop91 深测）：中转/弱模型常见 <think >、<think type="x">、
// </think > 与 <thinking>…</thinking> 形态，旧精确串匹配会整段泄漏
// 独白上屏。开签容忍属性，闭签只容忍空白。
const TAG_RE = /<\/?think(?:ing)?(?:\s[^>]*)?>/gi;

/** 栅栏行判定：行首（容忍缩进）以 3+ 个 ` 或 ~ 起头。返回栅栏字符与长度。 */
function fenceOf(line: string): { ch: string; len: number } | null {
  const m = /^\s*(`{3,}|~{3,})/.exec(line);
  if (!m) return null;
  return { ch: m[1]![0]!, len: m[1]!.length };
}

/**
 * 开栅栏判定（loop91）：反引号栅栏的 info 串不许含反引号（CommonMark），
 * 含反引号的行不是栅栏、按正文/行内代码处理。
 */
function fenceOpenOf(line: string): { ch: string; len: number } | null {
  const f = fenceOf(line);
  if (!f) return null;
  if (f.ch === "`" && line.replace(/^\s*`{3,}/, "").includes("`")) return null;
  return f;
}

/**
 * 闭栅栏判定（loop91）：闭合行只许栅栏串＋空白，带 info 的 ```js 行
 * 不是闭合（旧口径误闭后把后续代码整段吞进思考）。
 */
function fenceCloseOf(line: string, fence: { ch: string; len: number }): boolean {
  const m = /^\s*(`{3,}|~{3,})[ \t]*\r?\n?$/.exec(line);
  return !!m && m[1]![0] === fence.ch && m[1]!.length >= fence.len;
}

/**
 * 把一段正文（可跨行）按行内代码（成对反引号）与 HTML 注释切成
 * prose/code 原子（loop91：行内代码可跨单换行、注释内的标签是字面
 * 文本；旧逐行切分会把跨行代码里的标签误折、把注释拆坏）。
 * 反引号串以「同长度的下一串」闭合且不许跨空行；未闭合按字面正文。
 */
function splitProseChunk(chunk: string, out: Atom[]): void {
  let i = 0;
  let proseStart = 0;
  const pushProse = (end: number) => {
    if (end > proseStart) out.push({ code: false, text: chunk.slice(proseStart, end) });
  };
  while (i < chunk.length) {
    if (chunk.startsWith("<!--", i)) {
      const closeAt = chunk.indexOf("-->", i + 4);
      const end = closeAt < 0 ? chunk.length : closeAt + 3;
      pushProse(i);
      out.push({ code: true, text: chunk.slice(i, end) });
      i = end;
      proseStart = i;
      continue;
    }
    if (chunk[i] !== "`") {
      i++;
      continue;
    }
    let openLen = 0;
    while (chunk[i + openLen] === "`") openLen++;
    let closeAt = -1;
    for (let j = i + openLen; j < chunk.length; ) {
      if (chunk[j] !== "`") {
        j++;
        continue;
      }
      let runLen = 0;
      while (chunk[j + runLen] === "`") runLen++;
      if (runLen === openLen) {
        closeAt = j;
        break;
      }
      j += runLen;
    }
    if (closeAt < 0 || /\n[ \t]*\n/.test(chunk.slice(i, closeAt))) {
      i += openLen; // 未闭合/跨空行：字面正文，继续扫。
      continue;
    }
    pushProse(i);
    out.push({ code: true, text: chunk.slice(i, closeAt + openLen) });
    i = closeAt + openLen;
    proseStart = i;
  }
  pushProse(chunk.length);
}

/** 把全文切成 code/prose 原子（拼接与原文逐字一致）。 */
function atomize(text: string): Atom[] {
  const atoms: Atom[] = [];
  const lines = text.split(/(?<=\n)/); // 保留行尾换行在前一行内
  let fence: { ch: string; len: number } | null = null;
  let fenceBuf = "";
  let proseBuf = "";
  let prevBlank = true;
  let prevIndented = false;
  const flushFence = () => {
    if (fenceBuf) atoms.push({ code: true, text: fenceBuf });
    fenceBuf = "";
  };
  const flushProse = () => {
    if (proseBuf) splitProseChunk(proseBuf, atoms);
    proseBuf = "";
  };
  for (const line of lines) {
    if (fence) {
      fenceBuf += line;
      if (fenceCloseOf(line, fence)) {
        fence = null;
        flushFence();
      }
      prevBlank = false;
      prevIndented = false;
      continue;
    }
    const f = fenceOpenOf(line);
    if (f) {
      flushProse();
      fence = f;
      fenceBuf = line;
      prevBlank = false;
      prevIndented = false;
      continue;
    }
    // 缩进代码块（loop91）：空行后 4 空格/Tab 缩进且非列表项的行是
    // 代码，标签逐字保留；列表续行不算（防误伤正文列表）。
    const indented =
      /^(?:\t| {4,})/.test(line) &&
      line.trim().length > 0 &&
      !/^\s*(?:[-*+]|\d+[.)])\s/.test(line) &&
      (prevBlank || prevIndented);
    if (indented) {
      flushProse();
      atoms.push({ code: true, text: line });
      prevBlank = false;
      prevIndented = true;
      continue;
    }
    proseBuf += line;
    prevBlank = line.trim().length === 0;
    if (!prevBlank) prevIndented = false;
  }
  flushProse();
  flushFence(); // 未闭合栅栏：余下全部按代码（与渲染器口径一致）
  return atoms;
}

/** 只剥除 prose 原子里的 think 标签（代码区逐字保留），拼接返回。 */
function stripTagsOnly(atoms: readonly Atom[]): string {
  let out = "";
  for (const atom of atoms) {
    if (atom.code) {
      out += atom.text;
      continue;
    }
    out += atom.text.replace(TAG_RE, "");
  }
  return out;
}

export function foldThinkResidue(text: string): ThinkFoldResult {
  if (!text) return { text, think: "", folded: false };
  const atoms = atomize(text);
  const hasTag = atoms.some((atom) => !atom.code && new RegExp(TAG_RE.source, "i").test(atom.text));
  if (!hasTag) return { text, think: "", folded: false };

  // 状态机：body/think 两条累积流；think 按块分开（块间以空行连接）。
  const bodyParts: { text: string; code: boolean }[] = [];
  const thinkBlocks: string[][] = [];
  let mode: "body" | "think" = "body";
  let tagsSeen = 0;
  let pairCompleted = false;
  let loneCloseUsed = false;

  const pushFragment = (fragment: string, code = false) => {
    if (!fragment) return;
    if (mode === "body") {
      bodyParts.push({ text: fragment, code });
    } else {
      thinkBlocks[thinkBlocks.length - 1]!.push(fragment);
    }
  };

  for (const atom of atoms) {
    if (atom.code) {
      pushFragment(atom.text, true);
      continue;
    }
    let rest = atom.text;
    for (;;) {
      const m = new RegExp(TAG_RE.source, "i").exec(rest);
      if (!m) break;
      const isOpen = !m[0].startsWith("</");
      const at = m.index;
      pushFragment(rest.slice(0, at));
      tagsSeen++;
      if (isOpen) {
        if (mode === "body") {
          mode = "think";
          thinkBlocks.push([]);
        }
        // 已在 think 内再遇开签：嵌套签直接吞掉，保持 think 态。
      } else if (mode === "think") {
        mode = "body";
        pairCompleted = true;
      } else if (!loneCloseUsed && !pairCompleted) {
        // 落单闭签（事故形态）：开签丢失，此前累积的全部「正文」
        // 其实是思考——整段移入思考块，本签之后才是正文。
        // loop91：代码原子不随落单闭签移入思考——事故独白前的代码块
        // 多半是正文示例，整段吞掉比独白残留更伤；只移最后一个代码
        // 原子之后的散文尾巴。
        let cut = 0;
        for (let i = bodyParts.length - 1; i >= 0; i--) {
          if (bodyParts[i]!.code) { cut = i + 1; break; }
        }
        const moved = bodyParts.splice(cut).map((part) => part.text);
        thinkBlocks.push(moved);
        loneCloseUsed = true;
      }
      // 其余落单闭签：只剥签（tagsSeen 已计），正文不动。
      rest = rest.slice(at + m[0].length);
    }
    pushFragment(rest);
  }

  const tidy = (s: string) => s.replace(/\n{3,}/g, "\n\n").trim();
  const body = tidy(bodyParts.map((part) => part.text).join(""));
  const think = thinkBlocks
    .map((parts) => tidy(parts.join("")))
    .filter((block) => block.length > 0)
    .join("\n\n");

  if (body.length === 0) {
    // 空正文回落：只剥签、原文作正文（见文件头口径）。
    const stripped = stripTagsOnly(atoms);
    return { text: stripped, think: "", folded: stripped !== text };
  }
  return { text: body, think, folded: tagsSeen > 0 };
}
