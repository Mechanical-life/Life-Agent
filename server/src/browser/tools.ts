// 浏览器工具面（批 6）：七个内置工具经既有管线（校验→审批→执行）
// 接入循环。风险类按批 3 默认表：观察类 read（免审批）、act 为 write
// （走审批卡——敏感动作另在参数上以 sensitive＋label 显形于卡面）、
// login 为 external（逐次审批、永不永久放行）。
// 工具结果纪律：observe 只给裁剪树＋摘要行；extract 给确定性摘要；
// 凭据永不出现在任何参数/结果里（login 只有 ref）。
import type { ToolRegistry } from "../tools/registry.js";
import {
  ToolError,
  toolAliasFolded as alias101,
  toolBadArgs as bad101,
  toolBoolArg,
  type ToolExecutor,
} from "../tools/types.js";
import { BrowserError, type ActSpec } from "./session.js";
import type { BrowserManager } from "./manager.js";

function asBrowserError(error: unknown): never {
  if (error instanceof BrowserError) throw new ToolError(error.code, error.message);
  throw error;
}


/* loop101: browser_* parameter surface (all eight tools). Baseline
   probe (loop100 dist, fake manager capturing calls, zero network /
   zero browser): navigate link/href aliases and a missing url were
   String()-coerced and the manager was asked to open the literal
   page "undefined", url:12345 opened "12345", and timeout/newTab/
   waitUntil were silently ignored; observe/extract with a url field
   silently read the LEFTOVER page instead of the named one (the
   loop183 wrong-page trap), selector/fullPage/format/force likewise
   ignored; act action/element aliases produced an empty spec,
   kind "Click"/"tap" passed through unrecognised, type value /
   press key / select option / scroll deltaY:"600" / direction+amount
   were silently dropped (empty type, default key, no scroll),
   sensitive:"true" silently became NOT sensitive (approval-card
   downgrade), x/y coordinates silently did nothing, ref+name both
   sent silently took ref, hover passed through; login ref alias and
   a username/password pair were silently ignored and the manager
   was asked for credential "undefined"; takeover message alias was
   dropped for the default reason and a 501-char reason passed
   unbounded; effectOf showed "browser act" / credential "?" for
   alias shapes, so the approval card lied about the action.
   Aliases fold, copy-shapes fold, unknown/conflicting/out-of-range
   refuse by name BEFORE the manager is touched (zero manager calls
   on refusal), caps refuse instead of truncating, effectOf parses
   through the same normaliser so the card states the real action.
   Ordinary canonical calls reach the manager with the identical
   arguments and return identical text/details. Alias/unknown
   discipline reuses the tools/types base (toolAliasFolded), one
   copy only; no new dependency edge. */
const prop101 = (description: string): { description: string } => ({ description });

function unknown101(
  tool: string, args: Record<string, unknown>, allowed: string[],
  hints: Record<string, string> = {},
): void {
  const extra = Object.keys(args).filter(
    (k) => !allowed.includes(k) && args[k] !== undefined && args[k] !== null);
  if (!extra.length) return;
  const hint = extra.map((k) => hints[k]).filter(Boolean).join("; ");
  bad101(
    `${tool} unknown field(s) ${extra.slice(0, 8).map((k) => k.slice(0, 40)).join(", ")} — ` +
    (allowed.length ? `allowed: ${allowed.join(", ")}` : "this tool takes no arguments") +
    (hint ? ` (${hint})` : ""));
}

function text101(v: unknown, what: string, max: number): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v === "number" && Number.isFinite(v)) v = String(v);
  if (typeof v !== "string") return bad101(`${what} must be a string`);
  if (v.length > max)
    bad101(`${what} is too long (${v.length} chars, max ${max}); shorten it — over-cap values are refused, not truncated`);
  return v;
}

const bool101 = (v: unknown, what: string): boolean | undefined =>
  toolBoolArg(v, what, { zh: true, nfkc: true }); /* D79 */

function delta101(v: unknown, what: string): number | undefined {
  if (v === undefined) return undefined;
  let n: number;
  if (typeof v === "number" && Number.isFinite(v)) n = v;
  else if (typeof v === "string" && /^[+-]?\d+(\.\d+)?$/.test(v.normalize("NFKC").trim()))
    n = Number(v.normalize("NFKC").trim());
  else return bad101(`${what} must be a number of pixels between -100000 and 100000`);
  if (n < -100000 || n > 100000)
    bad101(`${what} must be between -100000 and 100000 pixels (got ${String(v)}); out-of-range values are refused, not clamped`);
  return n;
}

const URL_FIELDS101 = ["url", "link", "href", "address", "uri"];
function url101(args: Record<string, unknown>): string {
  unknown101("browser_navigate", args, URL_FIELDS101, {
    timeout: "navigation timing is not configurable per call; omit timeout",
    timeoutMs: "navigation timing is not configurable per call; omit timeoutMs",
    waitUntil: "the page is awaited until load automatically; omit waitUntil",
    newTab: "there is one session page, no tabs; omit newTab",
    tab: "there is one session page, no tabs; omit tab",
    headers: "custom headers are not accepted; omit headers",
    cookies: "never pass cookies to a tool call; use browser_login with a vault credentialRef on the login page",
    cookie: "never pass cookies to a tool call; use browser_login with a vault credentialRef on the login page",
    userAgent: "the browser identity is not configurable per call; omit userAgent",
    proxy: "proxy settings are not accepted per call; omit proxy",
    viewport: "the viewport is not configurable per call; omit viewport",
  });
  let raw = alias101(args, URL_FIELDS101, "url");
  if (Array.isArray(raw) && raw.length === 1) raw = raw[0];
  if (typeof raw === "object" && raw !== null) {
    const rec = raw as Record<string, unknown>;
    raw = rec.url ?? rec.link ?? rec.href;
  }
  if (raw === undefined)
    bad101(`browser_navigate needs a url (aliases: ${URL_FIELDS101.slice(1).join(", ")})`);
  let t = text101(raw, "browser_navigate url", 4096)!.trim();
  const md = /^\[[^\]]*\]\(([^()\s]+)\)$/.exec(t);
  if (md) t = md[1]!;
  else if (/^<[^<>\s]+>$/.test(t)) t = t.slice(1, -1);
  else if (/^"[^"\s]+"$/.test(t) || /^'[^'\s]+'$/.test(t) || /^`[^`\s]+`$/.test(t)) t = t.slice(1, -1);
  if (/[：／]/.test(t)) t = t.normalize("NFKC");
  t = t.replace(/[。，、；：！？]+$/, "");
  if (t && !/^[a-z][a-z0-9+.-]*:/i.test(t) && !t.startsWith("//")
      && /^[^\s/?#]+\.[^\s/?#]+(?:[/?#]\S*)?$/.test(t))
    t = `https://${t}`;
  if (!t) bad101(`browser_navigate needs a url (aliases: ${URL_FIELDS101.slice(1).join(", ")})`);
  let parsed: URL;
  try { parsed = new URL(t); }
  catch { return bad101("browser_navigate url is not a valid http/https URL; give the full page address"); }
  if (parsed.protocol === "about:") {
    if (t !== "about:blank") bad101("browser_navigate only opens http/https pages (or about:blank)");
  } else if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    bad101(`browser_navigate only opens http/https pages, not ${parsed.protocol} addresses`);
  }
  if (parsed.username || parsed.password)
    bad101("browser_navigate refuses URLs with embedded credentials — open the plain page, then use browser_login with a vault credentialRef; credentials never travel in a tool call");
  return t;
}

const NOARG_HINTS101: Record<string, Record<string, string>> = {
  browser_observe: {
    url: "observe reads the current page only — browser_navigate to the new page first, then observe",
    link: "observe reads the current page only — browser_navigate to the new page first, then observe",
    href: "observe reads the current page only — browser_navigate to the new page first, then observe",
    selector: "the whole pruned accessibility tree is returned; there is no selector filter",
    maxElements: "the tree is already pruned; there is no element cap to set",
  },
  browser_extract: {
    url: "extract reads the current page only — browser_navigate to the new page first, then extract",
    link: "extract reads the current page only — browser_navigate to the new page first, then extract",
    selector: "the whole page digest is returned; there is no selector filter",
    format: "the digest format is fixed; omit format",
    maxChars: "the digest is already bounded; omit maxChars",
  },
  browser_screenshot: {
    url: "screenshot captures the current page only — browser_navigate first, then screenshot",
    fullPage: "only the current viewport is captured; full-page capture is not supported",
    format: "screenshots are always PNG; omit format",
    quality: "screenshots are always PNG; omit quality",
    width: "the viewport size is not configurable per call; omit width",
    height: "the viewport size is not configurable per call; omit height",
    path: "the screenshot is returned as a reference; no save path is accepted",
  },
  browser_close: {
    force: "close is already unconditional; omit force",
    url: "close takes no page; omit url",
  },
};
function noArgs101(tool: string, args: Record<string, unknown>): void {
  unknown101(tool, args, [], NOARG_HINTS101[tool] ?? {});
}

const ACT_KIND_FIELDS101 = ["kind", "action", "op"];
const ACT_REF_FIELDS101 = ["ref", "element", "elementRef", "refId", "id"];
const ACT_NAME_FIELDS101 = ["name", "elementName", "accessibleName", "ariaLabel"];
const ACT_TEXT_FIELDS101 = ["text", "value", "input", "content", "key", "option"];
const ACT_DELTA_FIELDS101 = ["deltaY", "delta", "dy", "amount", "distance", "pixels", "direction", "dir"];
const ACT_FIELDS101 = [
  ...ACT_KIND_FIELDS101, ...ACT_REF_FIELDS101, ...ACT_NAME_FIELDS101,
  ...ACT_TEXT_FIELDS101, ...ACT_DELTA_FIELDS101,
  "sensitive", "isSensitive", "label", "sensitiveLabel",
];
const ACT_KINDS101: Record<string, ActSpec["kind"]> = {
  click: "click", tap: "click", "点击": "click",
  type: "type", input: "type", fill: "type", enter_text: "type", "输入": "type",
  select: "select", choose: "select", select_option: "select", "选择": "select",
  press: "press", key: "press", keypress: "press", hotkey: "press", "按键": "press",
  scroll: "scroll", "滚动": "scroll",
};

function parseAct101(args: Record<string, unknown>): ActSpec {
  unknown101("browser_act", args, ACT_FIELDS101, {
    x: "coordinate clicking is not supported — target by ref (from browser_observe) or visible name",
    y: "coordinate clicking is not supported — target by ref (from browser_observe) or visible name",
    coordinates: "coordinate clicking is not supported — target by ref (from browser_observe) or visible name",
    selector: "CSS selectors are not accepted — target by ref (from browser_observe) or visible name",
    css: "CSS selectors are not accepted — target by ref (from browser_observe) or visible name",
    xpath: "XPath is not accepted — target by ref (from browser_observe) or visible name",
    doubleClick: "double-click is not supported; send kind click (twice if the page needs it)",
    rightClick: "right-click is not supported; send kind click",
    button: "only the primary button is supported; omit button",
    hover: "hover is not a supported action; use click/type/select/press/scroll",
    delay: "per-action delay is not configurable; omit delay",
    timeout: "per-action timeout is not configurable; omit timeout",
    url: "act works on the current page — browser_navigate to the page first",
  });
  const kindRaw = alias101(args, ACT_KIND_FIELDS101, "kind");
  if (kindRaw === undefined)
    bad101("browser_act needs a kind: click, type, select, press or scroll (alias: action)");
  const kindText = text101(kindRaw, "browser_act kind", 40)!
    .normalize("NFKC").trim().toLowerCase().replace(/[\s-]+/g, "_");
  let defaultDelta: number | undefined;
  let kind: ActSpec["kind"] | undefined = ACT_KINDS101[kindText];
  if (kindText === "scroll_down" || kindText === "下滑") { kind = "scroll"; defaultDelta = 600; }
  if (kindText === "scroll_up" || kindText === "上滑") { kind = "scroll"; defaultDelta = -600; }
  if (!kind)
    bad101(`browser_act kind ${JSON.stringify(kindText.slice(0, 40))} is not supported — use click, type, select, press or scroll`);

  const refRaw = alias101(args, ACT_REF_FIELDS101, "ref");
  let ref: string | undefined;
  if (refRaw !== undefined) {
    if (typeof refRaw === "number" && Number.isInteger(refRaw) && refRaw >= 1 && refRaw <= 999999999)
      ref = `e${refRaw}`;
    else {
      const t = text101(refRaw, "browser_act ref", 64)!.normalize("NFKC").trim()
        .replace(/^\[(.*)\]$/, "$1").trim();
      const m = /^e\s*(\d{1,9})$/i.exec(t) ?? /^(\d{1,9})$/.exec(t);
      if (!m)
        bad101(`browser_act ref ${JSON.stringify(t.slice(0, 40))} is not an observe element ref (they look like "e1") — call browser_observe and use its refs, or target by visible name`);
      ref = `e${Number(m[1])}`;
    }
  }
  const nameRaw = alias101(args, ACT_NAME_FIELDS101, "name");
  const name = nameRaw === undefined ? undefined
    : text101(nameRaw, "browser_act name", 500)!.trim() || undefined;
  if (ref && name)
    bad101("browser_act takes ref OR name, not both — send one target so the action cannot land on a different element than intended");
  if ((kind === "click" || kind === "type" || kind === "select") && !ref && !name)
    bad101(`browser_act ${kind} needs a target: ref from browser_observe (like "e1") or the element's visible name`);
  if ((kind === "press" || kind === "scroll") && (ref || name))
    bad101(kind === "press"
      ? "browser_act press sends the key to the focused element and takes no ref/name — click the field first if it needs focus"
      : "browser_act scroll scrolls the page and takes no ref/name");

  const textFields = kind === "type" ? ["text", "value", "input", "content"]
    : kind === "select" ? ["text", "value", "option"]
    : kind === "press" ? ["text", "key"] : [];
  const strayText = ACT_TEXT_FIELDS101.filter(
    (f) => !textFields.includes(f) && args[f] !== undefined && args[f] !== null);
  if (strayText.length)
    bad101(`browser_act ${kind} does not take ${strayText.join(", ")}` +
      (kind === "click" || kind === "scroll"
        ? ` — ${kind} has no text value`
        : ` — use ${textFields.join("/")}`));
  const presentText = textFields.filter((f) => args[f] !== undefined && args[f] !== null);
  const textValues = presentText.map((f) =>
    text101(args[f], `browser_act ${f}`, kind === "press" ? 64 : 20000)!);
  if (textValues.length > 1 && textValues.some((v) => v !== textValues[0]))
    bad101(`conflicting browser_act text fields ${presentText.join("/")} carry different values; send one`);
  const text = textValues[0];
  if ((kind === "type" || kind === "select") && text === undefined)
    bad101(`browser_act ${kind} needs the ${kind === "type" ? "text to type" : "option value to select"} (text/value${kind === "select" ? "/option" : "/input"}); send text:"" explicitly to clear the field`);

  const deltaPresent = ACT_DELTA_FIELDS101.filter(
    (f) => args[f] !== undefined && args[f] !== null && args[f] !== "");
  let deltaY: number | undefined;
  if (kind !== "scroll") {
    if (deltaPresent.length)
      bad101(`browser_act ${kind} does not take ${deltaPresent.join(", ")} — scroll amounts belong to kind scroll`);
  } else {
    const dirRaw = alias101(args, ["direction", "dir"], "direction");
    let dirSign: number | undefined;
    if (dirRaw !== undefined) {
      const d = text101(dirRaw, "browser_act direction", 20)!
        .normalize("NFKC").trim().toLowerCase();
      if (["down", "downward", "向下", "下"].includes(d)) dirSign = 1;
      else if (["up", "upward", "向上", "上"].includes(d)) dirSign = -1;
      else bad101(`browser_act direction ${JSON.stringify(d.slice(0, 20))} is not supported — use down or up`);
    }
    const deltaRaw = alias101(args, ["deltaY", "delta", "dy"], "deltaY");
    const amountRaw = alias101(args, ["amount", "distance", "pixels"], "amount");
    const fromDelta = delta101(deltaRaw, "browser_act deltaY");
    let fromAmount = delta101(amountRaw, "browser_act amount");
    if (fromAmount !== undefined && dirSign !== undefined)
      fromAmount = dirSign * Math.abs(fromAmount);
    if (fromDelta !== undefined && fromAmount !== undefined && fromDelta !== fromAmount)
      bad101("conflicting browser_act deltaY/amount fields carry different values; send one");
    deltaY = fromDelta ?? fromAmount;
    if (deltaY !== undefined && dirSign !== undefined && Math.sign(deltaY) !== 0
        && Math.sign(deltaY) !== dirSign && fromAmount === undefined)
      bad101("browser_act direction conflicts with the sign of deltaY; send one");
    if (deltaY === undefined && dirSign !== undefined) deltaY = dirSign * 600;
    if (deltaY === undefined) deltaY = defaultDelta;
  }

  const sensitive = bool101(
    alias101(args, ["sensitive", "isSensitive"], "sensitive"), "browser_act sensitive");
  const labelRaw = alias101(args, ["label", "sensitiveLabel"], "label");
  const label = labelRaw === undefined ? undefined
    : text101(labelRaw, "browser_act label", 120) || undefined;

  const spec: ActSpec = { kind };
  if (ref) spec.ref = ref;
  if (name) spec.name = name;
  if (text !== undefined) spec.text = text;
  if (deltaY !== undefined) spec.deltaY = deltaY;
  if (sensitive === true) spec.sensitive = true;
  if (label) spec.label = label;
  return spec;
}

const CRED_FIELDS101 = ["credentialRef", "ref", "credential", "credential_ref", "credentialId", "vaultRef"];
function cred101(args: Record<string, unknown>): string {
  unknown101("browser_login", args, CRED_FIELDS101, {
    username: "never pass a username/password to a tool call — browser_login fills the form server-side from a vault credentialRef",
    password: "never pass a password to a tool call — browser_login fills the form server-side from a vault credentialRef",
    api_key: "never pass keys to a tool call — browser_login takes a vault credentialRef only",
    token: "never pass tokens to a tool call — browser_login takes a vault credentialRef only",
    cookie: "never pass cookies to a tool call — browser_login takes a vault credentialRef only",
    cookies: "never pass cookies to a tool call — browser_login takes a vault credentialRef only",
    domain: "the domain comes from the current page and must match the credential; omit domain",
    url: "login fills the current page — browser_navigate to the login page first",
  });
  let raw = alias101(args, CRED_FIELDS101, "credentialRef");
  if (Array.isArray(raw) && raw.length === 1) raw = raw[0];
  if (typeof raw === "object" && raw !== null) {
    const rec = raw as Record<string, unknown>;
    raw = rec.credentialRef ?? rec.ref ?? rec.id;
  }
  if (raw === undefined)
    bad101(`browser_login needs a credentialRef (the vault reference name; aliases: ${CRED_FIELDS101.slice(1).join(", ")}) — never a username/password`);
  const ref = text101(raw, "browser_login credentialRef", 200)!.trim();
  if (!ref)
    bad101("browser_login needs a credentialRef (the vault reference name) — never a username/password");
  return ref;
}

const REASON_FIELDS101 = ["reason", "message", "prompt", "instruction", "text"];
function reason101(args: Record<string, unknown>): string {
  unknown101("browser_takeover", args, REASON_FIELDS101, {
    timeout: "the takeover wait is not configurable per call; omit timeout",
    url: "takeover hands over the current page — browser_navigate first",
  });
  const raw = alias101(args, REASON_FIELDS101, "reason");
  if (raw === undefined) return "the user needs to operate this page directly";
  return text101(raw, "browser_takeover reason", 500)!.trim()
    || "the user needs to operate this page directly";
}

export function registerBrowserTools(registry: ToolRegistry, manager: BrowserManager): void {
  const navigate: ToolExecutor = async (args, ctx) => {
    const url = url101(args);
    try {
      const result = await manager.navigate(ctx.sessionId, ctx.actor, url);
      return {
        text: `Opened ${result.url} — "${result.title}".${result.note ? `\nNote: ${result.note}` : ""}`,
        details: { url: result.url },
      };
    } catch (error) {
      return asBrowserError(error);
    }
  };
  registry.register(
    {
      name: "browser_navigate",
      description: "Open a web page (http/https) in the session's real browser — a fully rendered page you can then observe, click, type into and screenshot (not a text fetch). Starts the browser on first use. Per-turn relevance (loop179): use the browser only when THIS request needs a live web page. That an earlier turn used the browser never implies this turn should — for chat, general knowledge, or anything answerable without the web, do not call browser tools at all; the user should never have to tell you to stop browsing. When the browsing task is done or the browser will not be needed next turn, close it with browser_close instead of leaving it open. Task discipline (loop183): a NEW browsing task starts with browser_navigate to THIS task's target — never observe, extract or screenshot the leftover page from an earlier task and present it as this task's page. Only when the user is explicitly continuing the same task on the open page may you reuse it without navigating. One browsing task, one page trail: when it ends, close; the next task opens fresh. Aliases link/href/address/uri are accepted; unknown fields (timeout/newTab/headers/cookies) are refused by name.",
      parameters: {
        type: "object",
        properties: {
          url: prop101("http/https page address (aliases: link, href, address, uri)"),
          link: prop101("Alias of url"), href: prop101("Alias of url"),
          address: prop101("Alias of url"), uri: prop101("Alias of url"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "read",
    },
    navigate,
  );

  const observe: ToolExecutor = async (args, ctx) => {
    noArgs101("browser_observe", args);
    try {
      const result = await manager.observe(ctx.sessionId, ctx.actor);
      const wallNote = result.walls.loginWall
        ? "\n[login wall: a login form is present]"
        : result.walls.captchaWall
          ? "\n[captcha wall: human verification is present]"
          : "";
      return {
        text:
          `Page ${result.url} — "${result.title}" (${result.tree.elements.length} actionable elements)${wallNote}` +
          `${result.note ? `\nNote: ${result.note}` : ""}\n${result.tree.text}`,
        details: { elements: result.tree.elements.length },
      };
    } catch (error) {
      return asBrowserError(error);
    }
  };
  registry.register(
    {
      name: "browser_observe",
      description:
        "Observe the current page: pruned accessibility tree with element refs (e1, e2, …) to use with browser_act. Only inside a browsing task this request actually needs (loop183) — never call it to check on, wake or re-show a browser left open by an earlier turn, and never as the first step of a new task (navigate to the new target first). Takes no arguments — a url field is refused; navigate first, then observe.",
      parameters: { type: "object", properties: {} },
      source: "builtin",
      riskClass: "read",
    },
    observe,
  );

  const act: ToolExecutor = async (args, ctx) => {
    const spec = parseAct101(args);
    try {
      const result = await manager.act(ctx.sessionId, ctx.actor, spec);
      return {
        text:
          `Did ${result.kind} on "${result.target}"${result.cacheHit ? " (action cache hit)" : ""}. ` +
          `Now at ${result.url} — "${result.title}".${result.note ? `\nNote: ${result.note}` : ""}`,
        details: { cacheHit: result.cacheHit },
      };
    } catch (error) {
      return asBrowserError(error);
    }
  };
  registry.register(
    {
      name: "browser_act",
      description:
        "Perform one browser action: click/type/select/press/scroll. Only inside this request's browsing task (loop183); a leftover page from an earlier task is not this task's page — navigate first for a new task. Target by ref (from browser_observe) or by visible name. Set sensitive=true (and a plain-words label) for payment-like actions — those always go through an approval card. Aliases action/element/value/key/option/direction+amount are accepted; coordinates/selectors and other unknown fields are refused by name.",
      parameters: {
        type: "object",
        properties: {
          kind: prop101("click, type, select, press or scroll (alias: action; tap/input/choose/key/scroll_down/scroll_up fold)"),
          action: prop101("Alias of kind"), op: prop101("Alias of kind"),
          ref: prop101("Element ref from browser_observe, like e1 (aliases: element, elementRef, refId, id)"),
          element: prop101("Alias of ref"), elementRef: prop101("Alias of ref"),
          refId: prop101("Alias of ref"), id: prop101("Alias of ref"),
          name: prop101("Visible element name (aliases: elementName, accessibleName, ariaLabel); ref OR name, not both"),
          elementName: prop101("Alias of name"), accessibleName: prop101("Alias of name"),
          ariaLabel: prop101("Alias of name"),
          text: prop101("type: text to type (aliases: value, input, content); select: option value (aliases: value, option); press: key name (alias: key)"),
          value: prop101("Alias of text"), input: prop101("Alias of text"),
          content: prop101("Alias of text"), key: prop101("Alias of text for press"),
          option: prop101("Alias of text for select"),
          deltaY: prop101("scroll pixels, positive down (aliases: delta, dy; or amount/distance/pixels with direction down/up)"),
          delta: prop101("Alias of deltaY"), dy: prop101("Alias of deltaY"),
          amount: prop101("Scroll amount with direction"), distance: prop101("Alias of amount"),
          pixels: prop101("Alias of amount"),
          direction: prop101("down or up (alias: dir)"), dir: prop101("Alias of direction"),
          sensitive: prop101("true for payment-like actions (alias: isSensitive)"),
          isSensitive: prop101("Alias of sensitive"),
          label: prop101("Plain-words label for sensitive actions, max 120 chars (alias: sensitiveLabel)"),
          sensitiveLabel: prop101("Alias of label"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "write",
      // loopcont26: 审批卡效果显形——动作种类+目标+敏感标记；
      // type 正文永不进效果（只记长度）。
      effectOf: (args) => {
        try {
          const spec = parseAct101(args);
          return {
            kind: "external-write" as const,
            target: [
              `browser ${spec.kind}`,
              spec.name ? `"${spec.name.slice(0, 80)}"` : "",
              spec.ref ? `ref ${spec.ref}` : "",
              spec.label ? `(${spec.label.slice(0, 80)})` : "",
              spec.sensitive ? "[sensitive]" : "",
              spec.kind === "type" && spec.text !== undefined ? `(${spec.text.length} chars)` : "",
            ].filter(Boolean).join(" "),
            irreversible: spec.sensitive === true,
          };
        } catch {
          const loose = args.sensitive ?? args.isSensitive;
          const sensitive = loose === true || loose === 1
            || (typeof loose === "string" && ["true", "yes", "1", "是"].includes(loose.trim().toLowerCase()));
          const kind = typeof (args.kind ?? args.action ?? args.op) === "string"
            ? String(args.kind ?? args.action ?? args.op).slice(0, 40) : "act";
          return {
            kind: "external-write" as const,
            target: `browser ${kind}${sensitive ? " [sensitive]" : ""}`,
            irreversible: sensitive,
          };
        }
      },
    },
    act,
  );

  const extract: ToolExecutor = async (args, ctx) => {
    noArgs101("browser_extract", args);
    try {
      const result = await manager.extract(ctx.sessionId, ctx.actor);
      const fields = result.fields
        .map((field) => `- ${field.name}: ${field.value}`)
        .join("\n");
      const links = result.links
        .map((link) => `- ${link.text || "(no text)"} → ${link.href}`)
        .join("\n");
      return {
        text:
          `Extract from ${result.url} — "${result.title}"${result.note ? `\nNote: ${result.note}` : ""}\n` +
          `[text]\n${result.text}\n[fields]\n${fields || "(none)"}\n[links]\n${links || "(none)"}`,
      };
    } catch (error) {
      return asBrowserError(error);
    }
  };
  registry.register(
    {
      name: "browser_extract",
      description: "Extract a deterministic digest of the current page: text, links and form field values (password values are never returned). Only inside this request's browsing task (loop183) — extracting a leftover page from an earlier turn replays that task, it does not answer this one. Takes no arguments — a url/selector field is refused; navigate first, then extract.",
      parameters: { type: "object", properties: {} },
      source: "builtin",
      riskClass: "read",
    },
    extract,
  );

  const screenshot: ToolExecutor = async (args, ctx) => {
    noArgs101("browser_screenshot", args);
    try {
      const result = await manager.screenshot(ctx.sessionId, ctx.actor);
      return {
        text: `Screenshot captured: ${result.url} (${result.width}x${result.height}, ref ${result.ref}).${result.note ? `\nNote: ${result.note}` : ""}`,
        details: { ref: result.ref },
        // U4 图片块（正文 ref 注记行保留作降级轨）。
        contentBlocks: [{ type: "image-ref", ref: result.ref, mediaType: "image/png" }],
      };
    } catch (error) {
      return asBrowserError(error);
    }
  };
  registry.register(
    {
      name: "browser_screenshot",
      description: "Capture the current page as a screenshot attachment (returns a reference, not image data). Only inside this request's browsing task (loop183); never screenshot a leftover page to show the user a browser they did not ask for this turn. Takes no arguments — fullPage/format/url fields are refused.",
      parameters: { type: "object", properties: {} },
      source: "builtin",
      riskClass: "read",
    },
    screenshot,
  );

  const login: ToolExecutor = async (args, ctx) => {
    const credentialRef = cred101(args);
    try {
      const result = await manager.login(ctx.sessionId, ctx.actor, credentialRef);
      return {
        text:
          `Login form on ${result.domain} filled from the vault credential "${credentialRef}"` +
          `${result.submitted ? " and submitted" : ""}. Credentials were entered server-side and never shown.` +
          `${result.note ? `\nNote: ${result.note}` : ""}`,
      };
    } catch (error) {
      return asBrowserError(error);
    }
  };
  registry.register(
    {
      name: "browser_login",
      description:
        "Fill the current page's login form from a vault credential reference (server-side; the credential values are never exposed). The current page's domain must match the credential's registered domain. Only inside this request's browsing task on a page this task opened (loop184) — never to wake or reuse a browser left over from an earlier task; a new task navigates to its target first. Pass only the vault credentialRef (aliases: ref, credential) — never a username/password, which is refused by name.",
      parameters: {
        type: "object",
        properties: {
          credentialRef: prop101("Vault credential reference name (aliases: ref, credential, credential_ref, credentialId, vaultRef); never a username/password"),
          ref: prop101("Alias of credentialRef"), credential: prop101("Alias of credentialRef"),
          credential_ref: prop101("Alias of credentialRef"),
          credentialId: prop101("Alias of credentialRef"),
          vaultRef: prop101("Alias of credentialRef"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "external",
      // loopcont26: 登录审批卡显形凭据 ref（值永不出现）。
      effectOf: (args) => {
        let ref = "?";
        try { ref = cred101(args).slice(0, 80); } catch { /* card stays generic */ }
        return {
          kind: "external-write" as const,
          target: `browser login with vault credential "${ref}"`,
          irreversible: false,
        };
      },
    },
    login,
  );

  const takeover: ToolExecutor = async (args, ctx) => {
    const reason = reason101(args);
    try {
      const result = await manager.requestUserTakeover(ctx.sessionId, ctx.actor, reason);
      return {
        text: `The user took over the browser and handed it back. ${result.note} Now at ${result.url}. Continue the task from the current page state (observe first if unsure).`,
        details: { url: result.url, domain: result.domain },
      };
    } catch (error) {
      return asBrowserError(error);
    }
  };
  registry.register(
    {
      name: "browser_takeover",
      description: "Ask the user to take over the live browser themselves (login, captcha, payment confirmation, or anything only the user should do) and wait until they hand it back. Requires a live browser session from this turn's browsing task — navigate first; never use it to wake a leftover browser. The browser card stays visible in waiting state; when the user confirms, you get their summary and continue from the current page. If they cancel or it times out, the step was NOT done — say so plainly and do not pretend otherwise. Give a short plain-words reason the user will see (aliases: message, prompt, instruction).",
      parameters: {
        type: "object",
        properties: {
          reason: prop101("Why the user needs to operate the page, in plain words, max 500 chars (aliases: message, prompt, instruction, text)"),
          message: prop101("Alias of reason"), prompt: prop101("Alias of reason"),
          instruction: prop101("Alias of reason"), text: prop101("Alias of reason"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "read",
    },
    takeover,
  );

  const close: ToolExecutor = async (args, ctx) => {
    noArgs101("browser_close", args);
    await manager.closeFromBot(ctx.sessionId, ctx.actor);
    return { text: "Browser closed." };
  };
  registry.register(
    {
      name: "browser_close",
      description: "Close the session browser when the browsing task is done. Closing is the normal end of every browsing task (loop183): close instead of leaving it open for a later turn to trip over; a later task reopens fresh with browser_navigate. Takes no arguments.",
      parameters: { type: "object", properties: {} },
      source: "builtin",
      riskClass: "read",
    },
    close,
  );
}
