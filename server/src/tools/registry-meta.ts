// Tool registry metadata (U0/B0 foundation, 2026-12-15): the single
// source for tool grouping/tags/formats/cost/availability/i18n keys,
// shared by the future tool centre UI, feature optionality, tool
// search and framework knowledge. No visible behaviour change: the
// registry does not mutate stored ToolDefs; catalog export joins this
// map at read time (registry.catalog()).
//
// Availability honesty: a static row may never claim "ready" or
// "configured" — registration is not usability. Rows carry
// needs_probe / needs_config / experimental; only a runtime probe
// result (deriveToolAvailability) may promote to ready/configured.
// Cost honesty: "unknown" where the upstream billing basis is not
// established in code; never guessed.
//
// i18n: nameKey/descKey are derived (tool.<name>.name / .desc), not
// stored per row, so they cannot drift. Copy for these keys does not
// exist yet in any locale; validateToolI18nKeys reports the debt
// instead of inventing translations in this batch. UI must fall back
// to the tool name / English description until keys land (U7).

import type { ToolDef } from "./types.js";
import type {
  ToolAvailability,
  ToolCategory,
  ToolCostClass,
  ToolDeclaredAvailability,
  ToolMeta,
  ToolSurface,
} from "./tool-meta.js"; /* D27 */
import { evidenceLabel311, type EvidenceLabel311 } from "./evidence311.js"; /* loop311 证据标签 */
export type { EvidenceLabel311 }; /* loop311 */
export type {
  ToolAvailability,
  ToolCategory,
  ToolCostClass,
  ToolDeclaredAvailability,
  ToolMeta,
  ToolSurface,
}; /* D27: 定义迁 tool-meta 叶，导出面不变 */

const SUBCATEGORY_PREFIX: Record<ToolCategory, string> = {
  code: "code.",
  text: "text.",
  media_read: "media.",
  generate: "generate.",
  system: "system.",
};

function row(
  category: ToolCategory,
  subcategory: string,
  tags: readonly string[],
  inputFormats: readonly string[],
  outputFormats: readonly string[],
  costClass: ToolCostClass,
  availability: ToolDeclaredAvailability,
  surface: ToolSurface,
): ToolMeta {
  return { category, subcategory, tags, inputFormats, outputFormats, costClass, availability, surface };
}

/**
 * Builtin tool metadata, keyed by registered tool name. Adding a
 * builtin tool without a row here fails the registry-meta unit test
 * (source scan), so the tool centre / framework knowledge cannot
 * silently drift. MCP/plugin tools declare ToolDef.meta instead and
 * are validated by the same validator at register time.
 */
export const BUILTIN_TOOL_META: Readonly<Record<string, ToolMeta>> = {
  action_trajectory: row("system", "system.device", ["trajectory", "audit"], [], ["text"], "free", "needs_probe", "registry"),
  action_verify: row("system", "system.device", ["verify", "audit"], ["text"], ["text"], "free", "needs_probe", "registry"),
  analyze_data: row("code", "code.data", ["csv", "table", "profile"], ["csv", "tsv", "json"], ["text"], "free", "needs_probe", "registry"),
  ask_choice: row("system", "system.interaction", ["choice", "question"], ["text"], ["text"], "free", "needs_probe", "registry"),
  ask_user: row("system", "system.interaction", ["choice", "question", "multi"], ["text"], ["text"], "free", "needs_probe", "registry"),
  ask_teammate: row("system", "system.team", ["teammate", "ask"], ["text"], ["text"], "unknown", "needs_probe", "registry"),
  batch_collect: row("text", "text.collect", ["batch", "video", "pages"], ["url"], ["file"], "unknown", "needs_probe", "registry"),
  browser_act: row("code", "code.browser", ["web", "click", "type"], ["text"], ["text"], "free", "needs_probe", "registry"),
  browser_close: row("code", "code.browser", ["web"], [], [], "free", "needs_probe", "registry"),
  browser_takeover: row("code", "code.browser", ["web", "takeover"], ["text"], ["text"], "free", "needs_probe", "registry"),
  browser_extract: row("code", "code.browser", ["web", "extract"], ["url"], ["text"], "free", "needs_probe", "registry"),
  browser_login: row("code", "code.browser", ["web", "login"], ["url"], [], "free", "needs_probe", "registry"),
  browser_navigate: row("code", "code.browser", ["web", "navigate"], ["url"], ["text"], "free", "needs_probe", "registry"),
  browser_observe: row("code", "code.browser", ["web", "accessibility"], ["url"], ["text"], "free", "needs_probe", "registry"),
  browser_screenshot: row("code", "code.browser", ["web", "screenshot"], ["url"], ["png"], "free", "needs_probe", "registry"),
  code_edit: row("code", "code.file", ["edit", "gated"], ["code"], ["file"], "free", "needs_probe", "registry"),
  code_run: row("code", "code.run", ["execute", "sandbox"], ["code"], ["text"], "free", "needs_probe", "registry"),
  convert_doc: row("generate", "generate.doc", ["convert", "pandoc"], ["md", "docx", "html"], ["docx", "pdf", "html"], "free", "needs_probe", "registry"),
  deduction_record: row("system", "system.info", ["deduction", "record"], ["text"], [], "free", "needs_probe", "loop_synthetic"),
  delegate_to_agent: row("system", "system.team", ["delegate", "subagent"], ["text"], ["text"], "unknown", "needs_probe", "registry"),
  delegation_result: row("system", "system.team", ["delegate", "result"], ["text"], ["text"], "free", "needs_probe", "registry"),
  edit_image: row("generate", "generate.image", ["image", "edit"], ["image", "text"], ["png"], "byok", "needs_config", "registry"),
  create_document: row("generate", "generate.doc", ["document", "docx", "xlsx", "pptx", "pdf"], ["text"], ["docx", "xlsx", "pptx", "pdf"], "free", "needs_probe", "registry"),
  export_analysis: row("generate", "generate.doc", ["table", "export"], ["csv", "tsv", "json"], ["xlsx", "csv", "md"], "free", "needs_probe", "registry"),
  ext_app_action: row("system", "system.device", ["external-apps", "action"], ["text"], ["text"], "free", "needs_probe", "registry"),
  ext_app_catalog: row("system", "system.device", ["external-apps", "catalog"], [], ["text"], "free", "needs_probe", "registry"),
  eye_enable_source: row("system", "system.device", ["screen", "camera", "enable"], [], ["text"], "free", "needs_probe", "registry"),
  eye_grants: row("media_read", "media.screen", ["screen", "grants"], [], ["text"], "free", "needs_probe", "registry"),
  eye_look: row("media_read", "media.screen", ["screen", "camera", "capture"], [], ["image"], "free", "needs_probe", "registry"),
  eye_look_region: row("media_read", "media.screen", ["screen", "region"], [], ["image"], "free", "needs_probe", "registry"),
  eye_release: row("media_read", "media.screen", ["screen", "buffer"], [], [], "free", "needs_probe", "registry"),
  eye_rewind: row("media_read", "media.screen", ["screen", "buffer"], [], ["image"], "free", "needs_probe", "registry"),
  eye_sources: row("media_read", "media.screen", ["screen", "camera", "sources"], [], ["text"], "free", "needs_probe", "registry"),
  eye_watch: row("media_read", "media.screen", ["screen", "watch", "continuous"], [], ["text"], "free", "experimental", "registry"),
  eye_watch_feature: row("system", "system.device", ["screen", "watch", "toggle"], [], ["text"], "free", "needs_probe", "registry"),
  eye_zoom: row("media_read", "media.screen", ["screen", "zoom"], [], ["image"], "free", "needs_probe", "registry"),
  file_delete: row("code", "code.file", ["delete", "workspace"], ["file"], [], "free", "needs_probe", "registry"),
  file_download_link: row("system", "system.share", ["download", "link"], ["file"], ["url"], "free", "needs_probe", "registry"),
  file_edit: row("code", "code.file", ["edit", "workspace"], ["text"], ["file"], "free", "needs_probe", "registry"),
  file_read: row("code", "code.file", ["read", "workspace"], ["text"], ["text"], "free", "needs_probe", "registry"),
  file_rename: row("code", "code.file", ["move", "workspace"], ["file"], ["file"], "free", "needs_probe", "registry"),
  file_undo: row("code", "code.file", ["undo", "snapshot"], ["file"], ["file"], "free", "needs_probe", "registry"),
  file_write: row("code", "code.file", ["write", "workspace"], ["text"], ["file"], "free", "needs_probe", "registry"),
  generate_image: row("generate", "generate.image", ["image", "prompt"], ["text"], ["png"], "byok", "needs_config", "registry"),
  github_create_pr: row("code", "code.git", ["github", "pull-request"], ["git"], ["url"], "free", "needs_probe", "registry"),
  goal_dispatch_step: row("system", "system.goal", ["goal", "dispatch"], ["text"], ["text"], "unknown", "needs_probe", "registry"),
  goal_plan: row("system", "system.goal", ["goal", "plan"], ["text"], ["text"], "free", "needs_probe", "registry"),
  goal_status: row("system", "system.goal", ["goal", "status"], [], ["text"], "free", "needs_probe", "registry"),
  image_info: row("media_read", "media.image", ["image", "metadata"], ["image"], ["text"], "free", "needs_probe", "registry"),
  list_dir: row("code", "code.file", ["list", "workspace"], ["directory"], ["text"], "free", "needs_probe", "registry"),
  media_probe: row("media_read", "media.image", ["media", "metadata"], ["file"], ["text"], "free", "needs_probe", "registry"),
  memory_block_append: row("system", "system.memory", ["memory", "block"], ["text"], [], "free", "needs_probe", "registry"),
  memory_block_get: row("system", "system.memory", ["memory", "block"], ["text"], ["text"], "free", "needs_probe", "registry"),
  memory_block_set: row("system", "system.memory", ["memory", "block"], ["text"], [], "free", "needs_probe", "registry"),
  memory_fact_assert: row("system", "system.memory", ["memory", "fact"], ["text"], [], "free", "needs_probe", "registry"),
  memory_fact_retract: row("system", "system.memory", ["memory", "fact"], ["text"], [], "free", "needs_probe", "registry"),
  memory_note_add: row("system", "system.memory", ["memory", "note"], ["text"], [], "free", "needs_probe", "registry"),
  memory_recall: row("system", "system.memory", ["memory", "recall"], ["text"], ["text"], "free", "needs_probe", "registry"),
  ocr_image: row("media_read", "media.image", ["ocr", "image"], ["image"], ["text"], "free", "needs_probe", "registry"),
  og_preview: row("text", "text.read", ["link", "preview"], ["url"], ["text"], "free", "needs_probe", "registry"),
  osint_username_search: row("text", "text.search", ["username", "public"], ["text"], ["text"], "free", "needs_probe", "registry"),
  output_read: row("text", "text.read", ["output", "window"], ["text"], ["text"], "free", "needs_probe", "registry"),
  output_search: row("text", "text.search", ["output", "search"], ["text"], ["text"], "free", "needs_probe", "registry"),
  package_project: row("code", "code.package", ["zip", "archive"], ["directory"], ["zip"], "free", "needs_probe", "registry"),
  peer_fetch: row("system", "system.team", ["peer", "fetch"], ["text"], ["text"], "free", "needs_probe", "registry"),
  phone_act: row("system", "system.device", ["phone", "action"], ["text"], ["text"], "free", "needs_probe", "registry"),
  platform_coverage: row("text", "text.search", ["platform", "coverage"], ["url"], ["text"], "free", "needs_probe", "registry"),
  platform_feature_info: row("system", "system.info", ["platform", "features"], ["text"], ["text"], "free", "needs_probe", "registry"),
  plugin_list_installed: row("system", "system.plugin", ["plugin", "installed"], [], ["text"], "free", "needs_probe", "registry"),
  plugin_market_browse: row("system", "system.plugin", ["plugin", "market"], [], ["text"], "free", "needs_probe", "registry"),
  plugin_market_install: row("system", "system.plugin", ["plugin", "install"], ["text"], ["text"], "free", "needs_probe", "registry"),
  plugin_market_install_with_approval: row("system", "system.plugin", ["plugin", "install", "approval"], ["text"], ["text"], "free", "needs_probe", "registry"),
  plugin_uninstall: row("system", "system.plugin", ["plugin", "uninstall"], ["text"], ["text"], "free", "needs_probe", "registry"),
  present_card: row("generate", "generate.ui", ["card", "rich"], ["json"], ["card"], "free", "needs_probe", "registry"),
  process_image: row("generate", "generate.image", ["resize", "convert"], ["image"], ["image"], "free", "needs_probe", "registry"),
  read_pdf: row("text", "text.read", ["pdf", "extract"], ["pdf"], ["text"], "free", "needs_probe", "registry"),
  render_ui: row("generate", "generate.ui", ["card", "component"], ["json"], ["card"], "free", "needs_probe", "registry"),
  research_report: row("text", "text.write", ["research", "report"], ["markdown"], ["markdown"], "free", "needs_probe", "registry"),
  search_files: row("code", "code.file", ["search", "workspace"], ["text"], ["text"], "free", "needs_probe", "registry"),
  shell_exec: row("code", "code.run", ["shell", "terminal"], ["text"], ["text"], "free", "needs_probe", "registry"),
  shop_products: row("system", "system.store", ["store", "products"], ["text"], ["card"], "free", "needs_probe", "registry"),
  social_brief: row("text", "text.write", ["social", "report"], ["markdown"], ["markdown"], "free", "needs_probe", "registry"),
  social_scan: row("text", "text.search", ["social", "research"], ["text"], ["text"], "unknown", "needs_probe", "registry"),
  speak: row("generate", "generate.audio", ["voice", "tts"], ["text"], ["audio"], "free", "needs_probe", "registry"),
  speak_stop: row("generate", "generate.audio", ["voice", "stop"], [], [], "free", "needs_probe", "registry"),
  ssh_exec: row("system", "system.device", ["ssh", "server", "diagnostic"], ["text"], ["text"], "free", "needs_probe", "registry"),
  suggest_followups: row("system", "system.interaction", ["followups", "suggestions"], ["text"], ["text"], "free", "needs_probe", "loop_synthetic"),
  tool_search: row("system", "system.discovery", ["search", "tools"], ["text"], ["text"], "free", "needs_probe", "loop_synthetic"),
  trend_hot: row("text", "text.search", ["trending", "hot", "feed"], ["text"], ["text"], "free", "needs_probe", "registry"),
  tool_task: row("system", "system.async", ["async", "task"], ["text"], ["text"], "free", "needs_probe", "registry"),
  update_tasks: row("system", "system.goal", ["tasks", "checklist"], ["text"], ["text"], "free", "needs_probe", "registry"),
  video_info: row("media_read", "media.video", ["video", "subtitles"], ["url"], ["text"], "free", "needs_probe", "registry"),
  video_info_with_cookies: row("media_read", "media.video", ["video", "cookies"], ["url"], ["text"], "free", "needs_probe", "registry"),
  video_parse: row("media_read", "media.video", ["video", "parse"], ["url"], ["text"], "free", "needs_probe", "registry"),
  view_image: row("media_read", "media.image", ["image", "vision"], ["image"], ["image"], "free", "needs_probe", "registry"),
  video_understand: row("media_read", "media.video", ["video", "frames", "subtitles"], ["video"], ["image", "text"], "free", "needs_probe", "registry"), /* loopcont40 */
  audio_edit: row("generate", "generate.audio", ["audio", "trim", "transcode"], ["audio"], ["audio"], "free", "needs_probe", "registry"), /* loopcont40 */
  code_diagnostics: row("code", "code.diagnostics", ["diagnostics", "syntax", "typecheck", "lint"], ["code"], ["text"], "free", "needs_probe", "registry"), /* loopcont43 */
  code_symbols: row("code", "code.symbols", ["symbols", "definition", "references"], ["code"], ["text"], "free", "needs_probe", "registry"), /* loopcont43 */
  compose_video: row("generate", "generate.video", ["video", "slideshow", "compose", "captions"], ["image", "audio"], ["video"], "free", "needs_probe", "registry"), /* loopcont43 */
  code_lsp: row("code", "code.lsp", ["lsp", "definition", "references", "hover", "diagnostics"], ["code"], ["text"], "free", "needs_probe", "registry"), /* loopcont44 */
  figma_read: row("media_read", "media.design", ["figma", "design", "comments"], ["url"], ["text", "image"], "byok", "needs_config", "registry"), /* loopcont44 */
  web_fetch: row("text", "text.read", ["web", "fetch"], ["url"], ["text"], "free", "needs_probe", "registry"),
  web_search: row("text", "text.search", ["web", "research"], ["text"], ["text"], "unknown", "needs_probe", "registry"),
  reminder_create: row("system", "system.personal", ["reminder", "schedule"], ["text"], ["text"], "free", "needs_probe", "registry"),
  reminder_list: row("system", "system.personal", ["reminder", "list"], [], ["text"], "free", "needs_probe", "registry"),
  reminder_update: row("system", "system.personal", ["reminder", "snooze"], ["text"], ["text"], "free", "needs_probe", "registry"),
  note_create: row("system", "system.personal", ["note", "memo"], ["text"], ["text"], "free", "needs_probe", "registry"),
  note_search: row("system", "system.personal", ["note", "search"], ["text"], ["text"], "free", "needs_probe", "registry"),
  note_update: row("system", "system.personal", ["note", "edit"], ["text"], ["text"], "free", "needs_probe", "registry"),
  todo_create: row("system", "system.personal", ["todo", "task"], ["text"], ["text"], "free", "needs_probe", "registry"),
  todo_list: row("system", "system.personal", ["todo", "list"], [], ["text"], "free", "needs_probe", "registry"),
  todo_update: row("system", "system.personal", ["todo", "done"], ["text"], ["text"], "free", "needs_probe", "registry"),
  kb_ingest: row("system", "system.knowledge", ["knowledge", "ingest", "document"], ["text"], ["text"], "free", "needs_probe", "registry"),
  kb_search: row("system", "system.knowledge", ["knowledge", "search", "citation"], ["text"], ["text"], "free", "needs_probe", "registry"),
  kb_list: row("system", "system.knowledge", ["knowledge", "list"], [], ["text"], "free", "needs_probe", "registry"),
  kb_delete: row("system", "system.knowledge", ["knowledge", "delete"], ["text"], ["text"], "free", "needs_probe", "registry"),
  hook_rule_create: row("system", "system.hooks", ["hook", "rule", "permission"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loopcont38 */
  hook_rule_list: row("system", "system.hooks", ["hook", "list"], [], ["text"], "free", "needs_probe", "registry"),
  hook_rule_update: row("system", "system.hooks", ["hook", "update"], ["text"], ["text"], "free", "needs_probe", "registry"),
  skill_load: row("system", "system.skills", ["skill", "load", "procedure"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loopcont39 */
  device_intent: row("system", "system.device", ["device", "alarm", "calendar", "clipboard", "share", "location"], ["text"], ["text"], "free", "needs_probe", "registry"),
  calendar_ics: row("system", "system.personal", ["calendar", "ics", "import", "export"], ["ics"], ["ics", "text"], "free", "needs_probe", "registry"), /* loopcont49 */
  pdf_ops: row("generate", "generate.doc", ["pdf", "merge", "split", "rotate", "extract"], ["pdf"], ["pdf"], "free", "needs_probe", "registry"), /* loopcont49 */
  weather: row("text", "text.search", ["weather", "forecast"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loopcont49 */
  mail_file: row("text", "text.read", ["mail", "email", "eml", "mbox", "attachment"], ["eml", "mbox"], ["text"], "free", "needs_probe", "registry"), /* loopcont50 */
  contact_vcard: row("system", "system.personal", ["contact", "vcard", "vcf", "address-book", "import", "export"], ["vcf"], ["vcf", "text"], "free", "needs_probe", "registry"), /* loopcont50 */
  archive_ops: row("code", "code.file", ["zip", "tar", "archive", "extract", "unzip", "compress"], ["zip", "tar", "tgz", "gz"], ["file", "text"], "free", "needs_probe", "registry"), /* loopcont50; loop59 tar */
  subtitle_ops: row("media_read", "media.video", ["subtitle", "srt", "vtt", "ass", "captions", "bilingual", "merge"], ["srt", "vtt", "ass"], ["text", "srt", "vtt", "ass"], "free", "needs_probe", "registry"), /* loop55; loop59 merge */
  feed_parse: row("text", "text.read", ["rss", "atom", "feed", "subscribe", "podcast"], ["url", "xml"], ["text"], "free", "needs_probe", "registry"), /* loop55 */
  convert_units: row("system", "system.info", ["convert", "unit", "timezone", "measure"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop55 */
  qr_code: row("media_read", "media.image", ["qr", "qrcode", "barcode", "wifi"], ["text", "png", "jpeg"] /* loop57: JPEG photo decode */, ["png", "svg", "text"], "free", "needs_probe", "registry"), /* loop56 */
  barcode: row("media_read", "media.image", ["barcode", "ean", "upc", "isbn", "code128"], ["png", "jpeg", "text"], ["svg", "text"], "free", "needs_probe", "registry"), /* loop59 */
  text_diff: row("code", "code.file", ["diff", "patch", "compare", "对比", "补丁"], ["text", "patch"], ["text", "patch", "file"], "free", "needs_probe", "registry"), /* loop61 */
  dev_util: row("system", "system.info", ["hash", "sha256", "base64", "jwt", "uuid", "cron", "哈希", "编解码"], ["text", "file"], ["text"], "free", "needs_probe", "registry"), /* loop61 */
  epub_ops: row("text", "text.read", ["epub", "ebook", "book", "电子书", "章节"], ["epub"], ["text"], "free", "needs_probe", "registry"), /* loop61 */
  json_query: row("code", "code.file", ["json", "jsonpath", "query", "查询", "提取"], ["json", "text"], ["json", "text"], "free", "needs_probe", "registry"), /* loop62 */
  geo_track: row("text", "text.read", ["gpx", "kml", "geojson", "track", "轨迹", "骑行"], ["gpx", "kml", "text"], ["text", "geojson"], "free", "needs_probe", "registry"), /* loop62 */
  color_tool: row("system", "system.info", ["color", "contrast", "wcag", "颜色", "对比度"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop62 */
  regex_test: row("code", "code.file", ["regex", "regexp", "match", "正则", "匹配"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop62 */
  image_exif: row("media_read", "media.image", ["exif", "metadata", "gps", "privacy", "strip", "photo"], ["jpeg", "png"], ["text", "jpeg", "png"], "free", "needs_probe", "registry"), /* loop107 */
  date_calc: row("system", "system.info", ["date", "calendar", "lunar", "age", "weekday"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop108 */
  text_stats: row("system", "system.info", ["text", "wordcount", "frequency", "reading"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop109 */
  number_format: row("system", "system.info", ["number", "chinese", "amount", "roman", "radix"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop110 */
  finance_calc: row("system", "system.info", ["finance", "loan", "mortgage", "interest", "compound"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop111 */
  table_ops: row("code", "code.data", ["table", "csv", "markdown", "filter", "sort"], ["csv", "tsv", "json"], ["text"], "free", "needs_probe", "registry"), /* loop112 */
  ip_calc: row("system", "system.info", ["ip", "subnet", "cidr", "ipv4", "ipv6"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop113 */
  math_calc: row("system", "system.info", ["math", "calculator", "statistics", "percent", "split"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop114 */
  random_pick: row("system", "system.info", ["random", "pick", "shuffle", "dice", "groups"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop115 */
  world_clock: row("system", "system.info", ["worldclock", "timezone", "meeting", "dst", "cities"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop116 */
  sun_times: row("system", "system.info", ["sunrise", "sunset", "daylength", "twilight", "goldenhour"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop117 */
  moon_times: row("system", "system.info", ["moonphase", "fullmoon", "moonrise", "moonset", "illumination"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop118 */
  solar_terms: row("system", "system.info", ["solarterms", "jieqi", "lichun", "equinox", "solstice"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop119 */
  sun_position: row("system", "system.info", ["sunposition", "azimuth", "altitude", "shadow", "compass"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop120 */
  geo_distance: row("system", "system.info", ["geodistance", "greatcircle", "bearing", "nearest", "midpoint"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop121 */
  almanac_periods: row("system", "system.info", ["sanfu", "shujiu", "almanac", "dogdays", "ganzhi"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop122 */
  lunar_festivals: row("system", "system.info", ["lunarfestivals", "springfestival", "midautumn", "duanwu", "countdown"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop123 */
  geometry_calc: row("system", "system.info", ["geometry", "area", "perimeter", "volume", "pythagoras"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop124 */
  energy_calc: row("system", "system.info", ["energy", "electricity", "battery", "charging", "fuel"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop125 */
  pace_calc: row("system", "system.info", ["pace", "running", "splits", "cadence", "treadmill"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop126 */
  music_calc: row("system", "system.info", ["music", "bpm", "pitch", "scale", "chord"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop127 */
  body_calc: row("system", "system.info", ["bmi", "bmr", "tdee", "nutrition", "heart-rate"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop128 */
  strength_calc: row("system", "system.info", ["strength", "1rm", "barbell", "plates", "warmup"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop129 */
  photo_calc: row("system", "system.info", ["photo", "exposure", "aperture", "shutter", "nd-filter", "depth-of-field"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop130 */
  circuit_calc: row("system", "system.info", ["circuit", "ohm", "resistor", "divider", "led", "rc", "resonance"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop131 */
  chem_calc: row("system", "system.info", ["chemistry", "molar-mass", "concentration", "dilution", "ph", "ideal-gas", "empirical-formula"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop132 */
  solid_calc: row("system", "system.info", ["solid-geometry", "frustum", "prism", "hemisphere", "spherical-cap", "segment", "torus", "ellipsoid"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop133 */
  probability_calc: row("system", "system.info", ["probability", "combinatorics", "binomial", "poisson", "hypergeometric", "normal-distribution", "expected-value", "bayes"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop134 */
  matrix_calc: row("system", "system.info", ["matrix", "vector", "determinant", "inverse", "linear-system", "rank", "dot-product", "cross-product"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop135 */
  stats_calc: row("system", "system.info", ["statistics", "t-test", "chi-square", "confidence-interval", "correlation", "regression", "anova", "sample-size"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop136 */
  home_calc: row("system", "system.info", ["renovation", "paint", "tile", "flooring", "wallpaper", "concrete", "brick", "drywall", "baseboard"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop137 */
  recipe_calc: row("system", "system.info", ["recipe", "baking", "bakers-percent", "hydration", "dough", "pan"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop138 */
  work_calc: row("system", "system.info", ["work-hours", "overtime", "shift", "timesheet", "hourly-rate"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop139 */
  tariff_calc: row("system", "system.info", ["time-of-use", "peak-valley", "electricity-tariff", "load-shift", "breakeven"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop140 */
  leave_calc: row("system", "system.info", ["annual-leave", "leave-balance", "carryover", "comp-time", "leave-days"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop141 */
  grade_calc: row("system", "system.info", ["weighted-average", "gpa", "needed-score", "grade-components", "drop-lowest"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop142 */
  shipping_calc: row("system", "system.info", ["volumetric-weight", "chargeable-weight", "carton-packing", "pallet", "freight"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop143 */
  rent_calc: row("system", "system.info", ["rent-split", "prorate", "lease-total", "rent-increase", "utility-split"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop144 */
  deal_calc: row("system", "system.info", ["discount", "threshold-deal", "coupon", "unit-price", "buy-get", "group-order-split"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop145 */
  bill_calc: row("system", "system.info", ["bill-split", "by-dish", "tip", "service-charge", "bill-budget", "cash-settle"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop146 */
  parking_calc: row("system", "system.info", ["parking-fee", "lot-compare", "monthly-pass", "parking-budget", "paid-implied", "repeat-visits"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop147 */
  taxi_calc: row("system", "system.info", ["taxi-fare", "option-compare", "pass-breakeven", "fare-budget", "paid-implied", "repeat-trips"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop148 */
  telecom_calc: row("system", "system.info", ["phone-bill", "plan-compare", "addon-breakeven", "bill-budget", "paid-implied", "multi-month"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop149 */
  transit_calc: row("system", "system.info", ["commute-cost", "scheme-compare", "pass-breakeven", "fare-budget", "paid-implied", "multi-month"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop150 */
  subscription_calc: row("system", "system.info", ["subscription-total", "period-compare", "use-breakeven", "budget-fit", "paid-implied", "renewals"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop151 */
  storage_calc: row("system", "system.info", ["raid-usable", "transfer-time", "backup-retention", "growth-full", "drive-compare", "drives-needed"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop152 */
  garden_calc: row("system", "system.info", ["soil-volume", "spacing-grid", "watering-volume", "label-dilution", "seed-quantity", "harvest-estimate"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop153 */
  pet_calc: row("system", "system.info", ["feeding-amount", "weight-change", "dose-interval", "dose-convert", "water-intake", "supplies-use"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop154 */
  print3d_calc: row("system", "system.info", ["filament-convert", "spool-prints", "print-time", "print-cost", "scale-size", "batch-schedule"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop155 */
  aquarium_calc: row("system", "system.info", ["tank-volume", "water-change", "dose-amount", "filter-flow", "stock-capacity", "substrate-amount"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop156 */
  sewing_calc: row("system", "system.info", ["fabric-cut", "shrinkage", "stitch-gauge", "yarn-amount", "button-spacing", "gather-amount"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop157 */
  coffee_calc: row("system", "system.info", ["brew-ratio", "pour-split", "extraction-yield", "dilution", "bean-supply", "cup-cost"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop158 */
  camping_calc: row("system", "system.info", ["water-supply", "food-supply", "stove-fuel", "tent-count", "pack-split", "site-cost"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop159 */
  moving_calc: row("system", "system.info", ["furniture-volume", "box-count", "weight-trips", "packing-material", "crew-cost", "transport-cost"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop160 */
  wedding_calc: row("system", "system.info", ["budget-split", "table-seating", "drink-quantity", "gift-total", "countdown-tasks", "per-guest-cost"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop161 */
  travel_calc: row("system", "system.info", ["trip-budget", "lodging-split", "fx-convert", "itinerary-time", "luggage-weight", "per-person-day"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop162 */
  baby_calc: row("system", "system.info", ["formula-amount", "diaper-amount", "feeding-total", "sleep-total", "growth-change", "baby-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop163 */
  laundry_calc: row("system", "system.info", ["load-count", "detergent-amount", "water-electric", "drying-batches", "laundry-schedule", "laundry-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop164 */
  cleaning_calc: row("system", "system.info", ["area-sessions", "solution-amount", "supplies-amount", "cleaning-time", "cleaning-frequency", "cleaning-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop165 */
  fishing_calc: row("system", "system.info", ["bait-amount", "line-amount", "tackle-amount", "fishing-time", "fishing-frequency", "fishing-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop166 */
  cycling_calc: row("system", "system.info", ["route-time", "supplies-amount", "chain-distance", "gear-development", "weekly-plan", "cycling-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop167 */
  hiking_calc: row("system", "system.info", ["route-time", "water-amount", "food-amount", "load-split", "elevation-grade", "hiking-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop168 */
  swimming_calc: row("system", "system.info", ["lap-distance", "pace-time", "weekly-amount", "supplies-amount", "lane-split", "swimming-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop169 */
  running_calc: row("system", "system.info", ["weekly-amount", "interval-amount", "longrun-share", "shoe-mileage", "supplies-amount", "running-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop170 */
  badminton_calc: row("system", "system.info", ["weekly-amount", "games-amount", "court-split", "shuttles-amount", "stringing-count", "badminton-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop171 */
  tennis_calc: row("system", "system.info", ["weekly-amount", "sets-amount", "court-split", "balls-amount", "stringing-count", "tennis-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop172 */
  golf_calc: row("system", "system.info", ["weekly-amount", "round-amount", "greenfee-split", "balls-amount", "service-count", "golf-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop173 */
  ski_calc: row("system", "system.info", ["weekly-amount", "day-amount", "liftpass-split", "supplies-amount", "service-count", "ski-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop174 */
  basketball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "courtfee-split", "supplies-amount", "service-count", "basketball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop175 */
  football_calc: row("system", "system.info", ["weekly-amount", "day-amount", "pitchfee-split", "supplies-amount", "service-count", "football-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop176 */
  volleyball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "courtfee-split", "supplies-amount", "service-count", "volleyball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop177 */
  billiards_calc: row("system", "system.info", ["weekly-amount", "day-amount", "tablefee-split", "supplies-amount", "service-count", "billiards-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop178 */
  skating_calc: row("system", "system.info", ["weekly-amount", "day-amount", "rinkfee-split", "supplies-amount", "service-count", "skating-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop179 */
  climbing_calc: row("system", "system.info", ["weekly-amount", "day-amount", "gymfee-split", "supplies-amount", "service-count", "climbing-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop180 */
  boxing_calc: row("system", "system.info", ["weekly-amount", "day-amount", "gymfee-split", "supplies-amount", "service-count", "boxing-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop181 */
  yoga_calc: row("system", "system.info", ["weekly-amount", "day-amount", "studiofee-split", "supplies-amount", "service-count", "yoga-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop182 */
  archery_calc: row("system", "system.info", ["weekly-amount", "day-amount", "rangefee-split", "supplies-amount", "service-count", "archery-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop183 */
  kayaking_calc: row("system", "system.info", ["weekly-amount", "day-amount", "boatfee-split", "supplies-amount", "service-count", "kayaking-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop184 */
  rowing_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "rowing-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop185 */
  surfing_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "surfing-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop186 */
  paddleboarding_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "paddleboarding-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop187 */
  sailing_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "sailing-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop188 */
  snorkeling_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "snorkeling-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop189 */
  freediving_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "freediving-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop190 */
  skateboarding_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "skateboarding-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop191 */
  equestrian_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "equestrian-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop192 */
  fencing_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "fencing-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop193 */
  squash_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "squash-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop194 */
  tabletennis_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "tabletennis-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop195 */
  handball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "handball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop195 */
  rugby_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "rugby-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop197 */
  bowling_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "bowling-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop198 */
  darts_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "darts-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop199 */
  orienteering_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "orienteering-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop200 */
  triathlon_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "triathlon-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop201 */
  gymnastics_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "gymnastics-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop202 */
  weightlifting_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "weightlifting-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop203 */
  baseball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "baseball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop204 */
  cricket_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "cricket-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop205 */
  hockey_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "hockey-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop206 */
  lacrosse_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "lacrosse-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop207 */
  waterpolo_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "waterpolo-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop208 */
  softball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "softball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop209 */
  frisbee_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "frisbee-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop210 */
  curling_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "curling-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop211 */
  judo_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "judo-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop212 */
  karate_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "karate-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop213 */
  taekwondo_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "taekwondo-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop214 */
  aikido_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "aikido-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop215 */
  kendo_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "kendo-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop216 */
  wushu_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "wushu-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop217 */
  capoeira_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "capoeira-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop218 */
  sambo_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "sambo-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop219 */
  kickboxing_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "kickboxing-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop220 */
  muaythai_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "muaythai-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop221 */
  mma_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "mma-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop222 */
  wrestling_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "wrestling-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop223 */
  sumo_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "sumo-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop224 */
  sanda_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "sanda-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop225 */
  wingchun_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "wingchun-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop226 */
  taichi_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "taichi-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop227 */
  qigong_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "qigong-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop228 */
  meditation_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "meditation-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop229 */
  pilates_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "pilates-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop230 */
  stretching_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "stretching-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop231 */
  calisthenics_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "calisthenics-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop232 */
  parkour_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "parkour-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop233 */
  ballet_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "ballet-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop234 */
  flamenco_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "flamenco-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop235 */
  tango_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "tango-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop236 */
  salsa_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "salsa-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop237 */
  rumba_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "rumba-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop238 */
  foxtrot_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "foxtrot-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop239 */
  waltz_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "waltz-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop240 */
  samba_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "samba-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop241 */
  bouldering_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "bouldering-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop242 */
  snowboard_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "snowboard-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop243 */
  pickleball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "pickleball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop244 */
  padel_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "padel-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop245 */
  floorball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "floorball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop246 */
  dodgeball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "dodgeball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop247 */
  korfball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "korfball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop248 */
  netball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "netball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop249 */
  tchoukball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "tchoukball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop250 */
  sepaktakraw_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "sepaktakraw-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop251 */
  fistball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "fistball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop252 */
  faustball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "faustball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop253 */
  teqball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "teqball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop254 */
  footvolley_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "footvolley-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop255 */
  kabaddi_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "kabaddi-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop256 */
  spikeball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "spikeball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop257 */
  footgolf_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "footgolf-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop258 */
  discgolf_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "discgolf-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop259 */
  croquet_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "croquet-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop260 */
  bocce_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "bocce-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop261 */
  petanque_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "petanque-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop262 */
  cornhole_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "cornhole-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop263 */
  shuffleboard_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "shuffleboard-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop264 */
  kubb_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "kubb-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop265 */
  kinball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "kinball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop266 */
  molkky_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "molkky-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop267 */
  bandy_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "bandy-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop268 */
  kickball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "kickball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop269 */
  wiffleball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "wiffleball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop270 */
  goalball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "goalball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop271 */
  boccia_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "boccia-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop272 */
  bossaball_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "bossaball-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop273 */
  futsal_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "futsal-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop274 */
  slackline_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "slackline-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop275 */
  luge_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "luge-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop276 */
  bobsleigh_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "bobsleigh-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop277 */
  biathlon_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "biathlon-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop278 */
  nordic_combined_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "nordic-combined-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop279 */
  ski_jumping_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "ski-jumping-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop280 */
  short_track_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "short-track-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop281 */
  speed_skating_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "speed-skating-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop282 */
  figure_skating_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "figure-skating-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop283 */
  skeleton_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "skeleton-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop284 */
  snowshoeing_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "snowshoeing-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop285 */
  cross_country_skiing_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "cross-country-skiing-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop286 */
  freestyle_skiing_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "freestyle-skiing-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop287 */
  alpine_skiing_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "alpine-skiing-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop288 */
  ice_climbing_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "ice-climbing-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop289 */
  paragliding_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "paragliding-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop290 */
  hang_gliding_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "hang-gliding-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop291 */
  kitesurfing_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "kitesurfing-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop292 */
  windsurfing_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "windsurfing-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop293 */
  wakeboarding_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "wakeboarding-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop294 */
  rafting_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "rafting-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop295 */
  canyoning_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "canyoning-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop296 */
  via_ferrata_calc: row("system", "system.info", ["weekly-amount", "day-amount", "equipment-split", "supplies-amount", "service-count", "via-ferrata-budget"], ["text"], ["text"], "free", "needs_probe", "registry"), /* loop297 */
};

export function toolNameKey(name: string): string {
  return `tool.${name}.name`;
}

export function toolDescKey(name: string): string {
  return `tool.${name}.desc`;
}

const CATEGORIES: ReadonlySet<string> = new Set(["code", "text", "media_read", "generate", "system"]);
const DECLARED_AVAILABILITY: ReadonlySet<string> = new Set([
  "needs_probe",
  "needs_config",
  "experimental",
]);
const COST_CLASSES: ReadonlySet<string> = new Set(["free", "metered", "byok", "unknown"]);
const SURFACES: ReadonlySet<string> = new Set(["registry", "loop_synthetic"]);
const TOKEN = /^[a-z][a-z0-9_-]*$/;

/**
 * Validate one metadata row. Returns human-readable problems (empty =
 * valid). Runtime-checked because MCP/plugin metadata arrives as JSON
 * where TS types do not apply. A declared availability of
 * ready/configured is rejected here on purpose: only a probe may
 * claim usability.
 */
export function validateToolMeta(name: string, meta: unknown): string[] {
  const problems: string[] = [];
  if (!meta || typeof meta !== "object") return [`${name}: meta missing`];
  const m = meta as Record<string, unknown>;
  if (!CATEGORIES.has(m.category as string)) {
    problems.push(`${name}: invalid category ${String(m.category)}`);
  } else if (
    typeof m.subcategory !== "string" ||
    !m.subcategory.startsWith(SUBCATEGORY_PREFIX[m.category as ToolCategory]) ||
    !TOKEN.test(m.subcategory.split(".")[1] ?? "")
  ) {
    problems.push(`${name}: subcategory ${String(m.subcategory)} does not match category ${String(m.category)}`);
  }
  for (const field of ["tags", "inputFormats", "outputFormats"] as const) {
    const v = m[field];
    if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || !TOKEN.test(x))) {
      problems.push(`${name}: ${field} must be an array of lowercase tokens`);
    } else if (new Set(v).size !== v.length) {
      problems.push(`${name}: ${field} has duplicates`);
    }
  }
  if (Array.isArray(m.tags) && m.tags.length === 0) problems.push(`${name}: tags must not be empty`);
  if (!COST_CLASSES.has(m.costClass as string)) {
    problems.push(`${name}: invalid costClass ${String(m.costClass)}`);
  }
  if (m.category === "generate" && m.costClass === "unknown") {
    problems.push(`${name}: generate tools must declare a costClass`);
  }
  if (!DECLARED_AVAILABILITY.has(m.availability as string)) {
    problems.push(
      `${name}: declared availability ${String(m.availability)} not allowed (ready/configured are probe-derived only)`,
    );
  }
  if (!SURFACES.has(m.surface as string)) {
    problems.push(`${name}: invalid surface ${String(m.surface)}`);
  }
  return problems;
}

export interface ToolProbeResult {
  state: "ok" | "needs_config" | "not_connected" | "error";
  /** ISO timestamp of the probe; required to claim ready. */
  checkedAt?: string;
  /** What was actually checked (config presence, binary, endpoint…). */
  basis?: string;
  /**
   * Ceiling for families whose prerequisite check cannot prove a
   * call will work (config present, upstream unverified): an ok
   * probe with checkedAt still derives "configured", never
   * "ready". Fresh last-success telemetry is the only promotion
   * past the cap, and the probe producer applies it explicitly.
   */
  cap?: "configured";
}

/**
 * Effective availability. Without a probe this is the declared state
 * (registered ≠ usable). "ready" requires probe ok + checkedAt and
 * no configured cap; a probe error degrades to unknown, never to
 * ready. An experimental row stays experimental however good the
 * probe is (eye_watch must never be promoted by prerequisite
 * checks alone).
 */
export function deriveToolAvailability(
  meta: ToolMeta | undefined,
  probe?: ToolProbeResult,
): ToolAvailability {
  if (!meta) return "unknown";
  if (meta.availability === "experimental") return "experimental";
  if (!probe) return meta.availability;
  if (probe.state === "ok") {
    return probe.checkedAt && probe.cap !== "configured" ? "ready" : "configured";
  }
  if (probe.state === "needs_config") return "needs_config";
  if (probe.state === "not_connected") return "not_connected";
  return "unknown";
}

export interface ToolCatalogEntry {
  name: string;
  source: ToolDef["source"];
  riskClass: ToolDef["riskClass"];
  /** false = legacy/unknown tool with no metadata row yet. */
  classified: boolean;
  category: ToolCategory | null;
  subcategory: string | null;
  tags: readonly string[];
  inputFormats: readonly string[];
  outputFormats: readonly string[];
  costClass: ToolCostClass;
  availability: ToolAvailability;
  /** loop311 证据四级+成本闸门（evidence311 派生，用户面必显；
   * 只许降级不夸大，askFirst=metered/unknown 花钱前先问）。 */
  evidence311: EvidenceLabel311;
  nameKey: string;
  descKey: string;
  /** One predicate, three consumers: disabled ⇒ hidden in UI, not
   * dispatched to the model, and not claimed by framework knowledge.
   * Unclassified legacy tools stay dispatchable (runtime unchanged)
   * but are neither shown grouped nor claimed until tagged. */
  visibleInToolCentre: boolean;
  dispatchable: boolean;
  claimable: boolean;
}

export interface ToolCatalogOptions {
  /** Tool names switched off (user/bot/session scope, resolved by caller). */
  disabled?: ReadonlySet<string>;
  /** Whole categories switched off. */
  disabledCategories?: ReadonlySet<ToolCategory>;
  probes?: ReadonlyMap<string, ToolProbeResult>;
}

/** Metadata for a def: its own declared meta wins, else builtin map. */
export function metaForTool(def: ToolDef): ToolMeta | undefined {
  if (def.meta) return def.meta;
  if (def.source === "builtin") return BUILTIN_TOOL_META[def.name];
  return undefined;
}

/**
 * Build the catalog export consumed by UI / framework knowledge /
 * tool search. Deterministic order (by name). Loop-synthetic tools
 * are not registry entries and never appear here; their rows exist
 * only so grouping/search copy has one source.
 */
export function buildToolCatalog(
  defs: readonly ToolDef[],
  options: ToolCatalogOptions = {},
): ToolCatalogEntry[] {
  const entries = defs.map((def) => {
    const meta = metaForTool(def);
    const disabled =
      (options.disabled?.has(def.name) ?? false) ||
      (meta !== undefined && (options.disabledCategories?.has(meta.category) ?? false));
    const classified = meta !== undefined;
    const probe311 = options.probes?.get(def.name);
    const availability311 = deriveToolAvailability(meta, probe311);
    return {
      name: def.name,
      source: def.source,
      riskClass: def.riskClass,
      classified,
      category: meta?.category ?? null,
      subcategory: meta?.subcategory ?? null,
      tags: meta?.tags ?? [],
      inputFormats: meta?.inputFormats ?? [],
      outputFormats: meta?.outputFormats ?? [],
      costClass: meta?.costClass ?? "unknown",
      availability: availability311,
      evidence311: evidenceLabel311({
        classified,
        availability: availability311,
        costClass: meta?.costClass ?? "unknown",
        checkedAt: probe311?.checkedAt,
        probeState: probe311?.state,
        probeCap: probe311?.cap,
      }),
      nameKey: toolNameKey(def.name),
      descKey: toolDescKey(def.name),
      visibleInToolCentre: classified && !disabled,
      dispatchable: !disabled,
      claimable: classified && !disabled,
    } satisfies ToolCatalogEntry;
  });
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

/** Defs that may be dispatched to the model under the off-switches. */
export function dispatchableToolDefs(
  defs: readonly ToolDef[],
  options: ToolCatalogOptions = {},
): ToolDef[] {
  const catalog = new Map(buildToolCatalog(defs, options).map((e) => [e.name, e]));
  return defs.filter((def) => catalog.get(def.name)?.dispatchable ?? false);
}

/**
 * Missing i18n keys per locale for the given tool names. Pure report:
 * callers decide whether missing copy blocks a UI batch (U7/U9);
 * this foundation batch invents no translations.
 */
export function validateToolI18nKeys(
  names: readonly string[],
  dictionaries: Readonly<Record<string, Readonly<Record<string, string>>>>,
): Record<string, string[]> {
  const missing: Record<string, string[]> = {};
  for (const [locale, dict] of Object.entries(dictionaries)) {
    const keys: string[] = [];
    for (const name of names) {
      for (const key of [toolNameKey(name), toolDescKey(name)]) {
        if (typeof dict[key] !== "string" || dict[key].length === 0) keys.push(key);
      }
    }
    if (keys.length > 0) missing[locale] = keys.sort();
  }
  return missing;
}

/**
 * Tools that can never be switched off per assistant (tool-wiring
 * slice 1, 2026-12-16): loop-synthetic meta tools are injected by
 * the agent loop itself, and tool_task is likewise injected as a
 * synthetic def + dispatch branch on top of its registry row, so a
 * disable could not be honoured end-to-end. Rejecting them loudly
 * beats a switch that silently does nothing.
 */
export const NON_DISABLEABLE_TOOL_NAMES: ReadonlySet<string> = new Set([
  "tool_search",
  "deduction_record",
  "suggest_followups",
  "tool_task",
]);

const DISABLED_TOOL_NAME = /^[a-z][a-z0-9_]*$/;
export const DISABLED_TOOLS_MAX = 128;

/**
 * Validate a run-body disabledTools list. Returns the deduped,
 * sorted names, or undefined when the shape is invalid (not an
 * array, over cap, non-token name, or a non-disableable meta tool)
 * so the caller can refuse the run loudly instead of silently
 * ignoring a switch the sender believes is in force. Unknown but
 * well-formed names are kept: a stored choice for a tool a newer
 * framework removed must degrade to a no-op, not fail every run.
 */
export function sanitizeDisabledToolNames(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length > DISABLED_TOOLS_MAX) return undefined;
  const out = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string" || !DISABLED_TOOL_NAME.test(item)) return undefined;
    if (NON_DISABLEABLE_TOOL_NAMES.has(item)) return undefined;
    out.add(item);
  }
  return [...out].sort();
}

/** Defs minus the per-assistant disabled set (U0 predicate, wired). */
export function filterDisabledToolDefs(
  defs: readonly ToolDef[],
  disabled: readonly string[] | undefined,
): ToolDef[] {
  if (!disabled || disabled.length === 0) return [...defs];
  return dispatchableToolDefs(defs, { disabled: new Set(disabled) });
}
