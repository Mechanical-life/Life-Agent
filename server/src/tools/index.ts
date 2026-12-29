// tools 层：工具注册与三阶段调用管线（批 3）——注册表、参数校验、
// 输出纪律与 RTK 式过滤、内置工具、MCP 客户端、审批管线与装配插件。
// 执行与审批决定全程入事件日志（kernel/event-log）。

export const moduleInfo = {
  name: "tools",
  layer: "L-tools",
  responsibility: "工具注册表、三阶段调用管线、输出纪律、内置工具、MCP 客户端",
} as const;

export {
  repairToolArgs,
  formatArgRepairs,
  parseHumanNumber,
  parseHumanDurationMs,
  parseHumanDateTime,
  type ArgRepairNote,
  type ArgRepairResult,
  type ArgRepairOptions,
} from "./arg-repair.js"; /* loop298 参数修复管线 v1 */
export {
  applyAssumptionChange310,
  assumptionNote310,
  assumptionsFromArgRepairs310,
  buildAssumptionEcho310,
  mergeAssumptionsIntoClientDetails310,
  type AssumptionEcho310,
  type AssumptionInput310,
  type AssumptionItem310,
} from "./assumption310.js"; /* loop310 假设回显一键改 P2-12 */
export {
  cleanEvidence311,
  costGate311,
  evidenceLabel311,
  evidenceNote311,
  normalizeCostClass311,
  summarizeEvidence311,
  type CostGate311,
  type EvidenceCode311,
  type EvidenceInput311,
  type EvidenceLabel311,
  type EvidenceSummary311,
} from "./evidence311.js"; /* loop311 工具证据标签+成本闸门 */
export {
  validateArgs,
  stableStringify,
  subsetSchema,
  SUBSET_SCHEMA_KEYWORDS,
  SUBSET_REF_MAX_DEPTH,
  SUBSET_EXPANDED_NODE_MAX,
  type JsonSchema,
  type ValidationVerdict,
  type SchemaSubsetDegradation,
  type SubsetSchemaResult,
} from "./validate.js";
export {
  ToolError,
  type ApprovalEffect,
  type ToolCallContext,
  type ToolDef,
  type ToolExecutionRaw,
  type ToolExecutor,
  type ToolOutcome,
  type ToolOutcomeStatus,
  type ToolSource,
} from "./types.js";
export { DELEGATION_MAX_DEPTH, registerAskTeammateTool } from "./team.js";
export { registerDelegateTools, type DelegateToolsOptions } from "./team-delegate.js";
export { registerGoalTools, type GoalToolsOptions } from "./goals.js";
export {
  imageGenConfigFromEnv,
  registerImageGenTools,
  type ImageGenConfig,
  type ImageGenToolDeps,
} from "./image-gen.js";
export {
  PEER_FETCH_MAX_CONTENT_CHARS,
  PEER_FETCH_MAX_DIR_ENTRIES,
  PEER_FETCH_MAX_FILE_BYTES,
  PEER_FETCH_MAX_MESSAGE_CHARS,
  PEER_FETCH_MAX_MESSAGES,
  PEER_FETCH_MAX_SESSIONS,
  PEER_FETCH_TOOL_NAME,
  peerFetchEffect,
  registerPeerFetchTool,
  resolvePeerTarget,
  type PeerBotRef,
  type PeerFetchDeps,
  type PeerFetchDepth,
  type PeerFetchScope,
} from "./peer-fetch.js";
export { registerEyeTools, type EyeRoute, type EyeToolDeps } from "./eye.js";
export {
  classifyAgentDesktopTool,
  desktopMcpHooks,
  desktopToolClass,
  parseDesktopEnvelope,
  registerDesktopTools,
  summarizeDesktopArgs,
  verifyDesktopSnapshot,
  type DesktopExpect,
  type DesktopMcpHookDeps,
  type DesktopToolDeps,
} from "./desktop.js";
export { PHONE_ACT_WAIT_MS, registerPhoneTools, type PhoneToolDeps } from "./phone.js";
export { registerSpeakTool, type SpeakToolDeps } from "./speak.js";
export {
  AsyncToolTaskManager,
  FileAsyncToolTaskStore,
  TOOL_TASK_DEF,
  TOOL_TASK_NAME,
  handleToolTaskCall,
  renderLateResultText,
  renderRunningText,
  resolveAsyncPolicy,
  type AsyncPolicyConfig,
  type AsyncToolTaskRecord,
} from "./async-tool-tasks.js";
export {
  SessionTaskLists,
  cleanTaskList,
  registerUpdateTasksTool,
  TASKS_LIMITS,
  type SessionTask,
} from "./tasks.js";
export {
  registerDownloadLinkTool,
  DOWNLOAD_LINK_PRESENTATION,
  type DownloadLinkConfig,
} from "./download-link.js";
export {
  registerExtAppsTools,
  type ExtAppsConfig,
} from "./ext-apps.js";
export {
  registerTrendHotTool,
  normalizeTrendSource,
  TREND_SOURCES,
  type TrendHotConfig,
} from "./trend-hot.js";
export {
  registerShopProductsTool,
  toShopProductHit,
  SHOP_PRODUCTS_LIMIT,
  type ShopCatalogConfig,
  type ShopProductHit,
} from "./shop.js";
export {
  RICH_CARD_LIMITS,
  RICH_CARD_RENDERING_SURFACES,
  validateRichCard,
  type RichCard,
  type RichCardBlock,
  type RichCardFileRef,
  type RichCardImageRef,
  type RichCardVerdict,
  type ValidateRichCardOptions,
} from "./rich-card.js";
export {
  PRESENT_CARD_RUN_CAP,
  RICH_CARD_PRESENTATION,
  RICH_CARD_PRESENTATION_TEXT,
  notePresentCardSent,
  presentCardRunCount,
  presentCardRunKey,
  registerPresentCardTool,
  richCardPresentationForSurface,
} from "./present-card.js";
export { ToolRegistry, type RegisteredTool } from "./registry.js";
export {
  BUILTIN_TOOL_META,
  buildToolCatalog,
  deriveToolAvailability,
  dispatchableToolDefs,
  metaForTool,
  toolDescKey,
  toolNameKey,
  validateToolI18nKeys,
  validateToolMeta,
  type ToolAvailability,
  type ToolCatalogEntry,
  type ToolCatalogOptions,
  type ToolCategory,
  type ToolCostClass,
  type ToolDeclaredAvailability,
  type ToolMeta,
  type ToolProbeResult,
  type ToolSurface,
} from "./registry-meta.js";
export {
  OutputShaper,
  OriginalStore,
  BYPASS_PREVIEW_CHARS,
  EMPTY_OUTPUT_NOTICE,
  DEFAULT_FILTER_RULES,
  type FilterHit,
  type FilterReport,
  type FilterRule,
  type OutputShaperOptions,
  type ShapeIngest,
  type ShapedOutput,
} from "./output.js";
export { registerBuiltinTools, type BuiltinDeps } from "./builtins.js";
export { registerCodeLspTool } from "./lsp.js"; /* loopcont44 */
export { registerCapability49Tools, parseIcs49, expandIcsEvent49, expandIcsCandidates72, parseIcsDuration72, toIcs49, planPdfOp49, parsePageRange49, shapeWeather49 } from "./capability49.js"; /* loopcont49 */
export { registerCapability50Tools, parseEml, parseMbox, parseVcf, toVcf, listZip, planExtract } from "./capability50.js"; /* loopcont50 */
export { registerCapability55Tools, parseSubtitles55, renderSubtitles55, parseFeed55, convertUnit55, parseZoned55 } from "./capability55.js"; /* loop55 */
export { registerCapability56Tools, qrEncode56, qrDecodePng56, qrToPng56, qrToSvg56, wifiPayload56, classifyQrPayload56 } from "./capability56.js"; /* loop56 */
export { registerCapability59Tools, mergeBilingual59, shiftAssPreserving59, encodeEan13_59, encodeCode128_59, decodeRows59 } from "./capability59.js"; /* loop59 */
export { registerCapability61Tools, unifiedDiff61, applyPatch61, hash61, codec61, jwtDecode61, cronNext61, parseEpub61, epubChapter61 } from "./capability61.js"; /* loop61 */
export { registerCapability62Tools, queryJsonPath62, parseGeo62, trackStats62, contrast62, explainRegex62, runRegexWorker62 } from "./capability62.js"; /* loop62 */
export { registerCapability107Tools, inspectImage107, stripImage107, parseTiff107 } from "./capability107.js"; /* loop107 */
export { registerCapability108Tools, parseDate108, lunarOf108, solarFromLunar108, businessDays108 } from "./capability108.js"; /* loop108 */
export { registerCapability109Tools, analyze109, frequency109, countOccurrences109 } from "./capability109.js"; /* loop109 */
export { registerCapability110Tools, chinesePlain110, chineseAmount110, parseChinese110, toRoman110, fromRoman110, radixConvert110 } from "./capability110.js"; /* loop110 */
export { registerCapability111Tools, parseMoney111, parseRate111, loanSchedule111, compound111, goal111, effectiveRate111, nominalRate111, installment111 } from "./capability111.js"; /* loop111 */
export { registerCapability112Tools, parseTable112, parseDelimited112, sniffDelimiter112, renderTable112, cellNumber112 } from "./capability112.js"; /* loop112 */
export { registerCapability113Tools, parseIp113, formatIp113, classify113, toCidr113, rangeToCidrs113, mergeCidrs113 } from "./capability113.js"; /* loop113 */
export { registerCapability114Tools, evaluate114, parseDecimal114, formatRat114, formatVal114, stats114, split114 } from "./capability114.js"; /* loop114 */
export { registerCapability115Tools, makeRng115, shuffle115, groups115, parseDice115, rollDice115 } from "./capability115.js"; /* loop115 */
export { registerCapability116Tools, resolveZone116, formatInZone116, offsetMinutes116, wallCandidates116, meetingWindows116 } from "./capability116.js"; /* loop116 */
export { registerCapability117Tools, resolvePlace117, sunParams117, sunCrossing117, sunDay117 } from "./capability117.js"; /* loop117 */
export { registerCapability118Tools, moonPos118, phaseName118, nextPrincipal118, prevNew118, moonDay118 } from "./capability118.js"; /* loop118 */
export { registerCapability119Tools, SOLAR_TERMS119, sunLongitude119, deltaT119, termInstantNear119, yearTerms119 } from "./capability119.js"; /* loop119 */
export { registerCapability120Tools, sunPos120, compass120 } from "./capability120.js"; /* loop120 */
export { registerCapability121Tools, geoBetween121, geoDestination121 } from "./capability121.js"; /* loop121 */
export { registerCapability122Tools, sanfu122, shujiu122, ganzhiDay122 } from "./capability122.js"; /* loop122 */
export { registerCapability123Tools, festivalsInYear123, nextFestivals123 } from "./capability123.js"; /* loop123 */
export { registerCapability124Tools, fmt124 } from "./capability124.js"; /* loop124 */
export { registerCapability125Tools, fmt125 } from "./capability125.js"; /* loop125 */
export { registerCapability126Tools, fmt126 } from "./capability126.js"; /* loop126 */
export { registerCapability127Tools, fmt127 } from "./capability127.js"; /* loop127 */
export { registerCapability128Tools, fmt128 } from "./capability128.js"; /* loop128 */
export { registerCapability129Tools, fmt129 } from "./capability129.js"; /* loop129 */
export { registerCapability130Tools, fmt130 } from "./capability130.js"; /* loop130 */
export { registerCapability131Tools, fmt131 } from "./capability131.js"; /* loop131 */
export { registerCapability132Tools, fmt132 } from "./capability132.js"; /* loop132 */
export { registerCapability133Tools, fmt133 } from "./capability133.js"; /* loop133 */
export { registerCapability134Tools, fmt134 } from "./capability134.js"; /* loop134 */
export { registerCapability135Tools, fmt135 } from "./capability135.js"; /* loop135 */
export { registerCapability136Tools, fmt136 } from "./capability136.js"; /* loop136 */
export { registerCapability137Tools, fmt137 } from "./capability137.js"; /* loop137 */
export { registerCapability138Tools, fmt138 } from "./capability138.js"; /* loop138 */
export { registerCapability139Tools, fmt139 } from "./capability139.js"; /* loop139 */
export { registerCapability140Tools, fmt140 } from "./capability140.js"; /* loop140 */
export { registerCapability141Tools, fmt141 } from "./capability141.js"; /* loop141 */
export { registerCapability142Tools, fmt142 } from "./capability142.js"; /* loop142 */
export { registerCapability143Tools, fmt143 } from "./capability143.js"; /* loop143 */
export { registerCapability144Tools, fmt144 } from "./capability144.js"; /* loop144 */
export { registerCapability145Tools, fmt145 } from "./capability145.js"; /* loop145 */
export { registerCapability146Tools, fmt146 } from "./capability146.js"; /* loop146 */
export { registerCapability147Tools, fmt147 } from "./capability147.js"; /* loop147 */
export { registerCapability148Tools, fmt148 } from "./capability148.js"; /* loop148 */
export { registerCapability149Tools, fmt149 } from "./capability149.js"; /* loop149 */
export { registerCapability150Tools, fmt150 } from "./capability150.js"; /* loop150 */
export { registerCapability151Tools, fmt151 } from "./capability151.js"; /* loop151 */
export { registerCapability152Tools, fmt152 } from "./capability152.js"; /* loop152 */
export { registerCapability153Tools, fmt153 } from "./capability153.js"; /* loop153 */
export { registerCapability154Tools, fmt154 } from "./capability154.js"; /* loop154 */
export { registerCapability155Tools, fmt155 } from "./capability155.js"; /* loop155 */
export { registerCapability156Tools, fmt156 } from "./capability156.js"; /* loop156 */
export { registerCapability157Tools, fmt157 } from "./capability157.js"; /* loop157 */
export { registerCapability158Tools, fmt158 } from "./capability158.js"; /* loop158 */
export { registerCapability159Tools, fmt159 } from "./capability159.js"; /* loop159 */
export { registerCapability160Tools, fmt160 } from "./capability160.js"; /* loop160 */
export { registerCapability161Tools, fmt161 } from "./capability161.js"; /* loop161 */
export { registerCapability162Tools, fmt162 } from "./capability162.js"; /* loop162 */
export { registerCapability163Tools, fmt163 } from "./capability163.js"; /* loop163 */
export { registerCapability164Tools, fmt164 } from "./capability164.js"; /* loop164 */
export { registerCapability165Tools, fmt165 } from "./capability165.js"; /* loop165 */
export { registerCapability166Tools, fmt166 } from "./capability166.js"; /* loop166 */
export { registerCapability167Tools, fmt167 } from "./capability167.js"; /* loop167 */
export { registerCapability168Tools, fmt168 } from "./capability168.js"; /* loop168 */
export { registerCapability169Tools, fmt169 } from "./capability169.js"; /* loop169 */
export { registerCapability170Tools, fmt170 } from "./capability170.js"; /* loop170 */
export { registerCapability171Tools, fmt171 } from "./capability171.js"; /* loop171 */
export { registerCapability172Tools, fmt172 } from "./capability172.js"; /* loop172 */
export { registerCapability173Tools, fmt173 } from "./capability173.js"; /* loop173 */
export { registerCapability174Tools, fmt174 } from "./capability174.js"; /* loop174 */
export { registerCapability175Tools, fmt175 } from "./capability175.js"; /* loop175 */
export { registerCapability176Tools, fmt176 } from "./capability176.js"; /* loop176 */
export { registerCapability177Tools, fmt177 } from "./capability177.js"; /* loop177 */
export { registerCapability178Tools, fmt178 } from "./capability178.js"; /* loop178 */
export { registerCapability179Tools, fmt179 } from "./capability179.js"; /* loop179 */
export { registerCapability180Tools, fmt180 } from "./capability180.js"; /* loop180 */
export { registerCapability181Tools, fmt181 } from "./capability181.js"; /* loop181 */
export { registerCapability182Tools, fmt182 } from "./capability182.js"; /* loop182 */
export { registerCapability183Tools, fmt183 } from "./capability183.js"; /* loop183 */
export { registerCapability184Tools, fmt184 } from "./capability184.js"; /* loop184 */
export { registerCapability185Tools, fmt185 } from "./capability185.js"; /* loop185 */
export { registerCapability186Tools, fmt186 } from "./capability186.js"; /* loop186 */
export { registerCapability187Tools, fmt187 } from "./capability187.js"; /* loop187 */
export { registerCapability188Tools, fmt188 } from "./capability188.js"; /* loop188 */
export { registerCapability189Tools, fmt189 } from "./capability189.js"; /* loop189 */
export { registerCapability190Tools, fmt190 } from "./capability190.js"; /* loop190 */
export { registerCapability191Tools, fmt191 } from "./capability191.js"; /* loop191 */
export { registerCapability192Tools, fmt192 } from "./capability192.js"; /* loop192 */
export { registerCapability193Tools, fmt193 } from "./capability193.js"; /* loop193 */
export { registerCapability194Tools, fmt194 } from "./capability194.js"; /* loop194 */
export { registerCapability195Tools, fmt195 } from "./capability195.js"; /* loop195 */
export { registerCapability196Tools, fmt196 } from "./capability196.js"; /* loop196 */
export { registerCapability197Tools, fmt197 } from "./capability197.js"; /* loop197 */
export { registerCapability198Tools, fmt198 } from "./capability198.js"; /* loop198 */
export { registerCapability199Tools, fmt199 } from "./capability199.js"; /* loop199 */
export { registerCapability200Tools, fmt200 } from "./capability200.js"; /* loop200 */
export { registerCapability201Tools, fmt201 } from "./capability201.js"; /* loop201 */
export { registerCapability202Tools, fmt202 } from "./capability202.js"; /* loop202 */
export { registerCapability203Tools, fmt203 } from "./capability203.js"; /* loop203 */
export { registerCapability204Tools, fmt204 } from "./capability204.js"; /* loop204 */
export { registerCapability205Tools, fmt205 } from "./capability205.js"; /* loop205 */
export { registerCapability206Tools, fmt206 } from "./capability206.js"; /* loop206 */
export { registerCapability207Tools, fmt207 } from "./capability207.js"; /* loop207 */
export { registerCapability208Tools, fmt208 } from "./capability208.js"; /* loop208 */
export { registerCapability209Tools, fmt209 } from "./capability209.js"; /* loop209 */
export { registerCapability210Tools, fmt210 } from "./capability210.js"; /* loop210 */
export { registerCapability211Tools, fmt211 } from "./capability211.js"; /* loop211 */
export { registerCapability212Tools, fmt212 } from "./capability212.js"; /* loop212 */
export { registerCapability213Tools, fmt213 } from "./capability213.js"; /* loop213 */
export { registerCapability214Tools, fmt214 } from "./capability214.js"; /* loop214 */
export { registerCapability215Tools, fmt215 } from "./capability215.js"; /* loop215 */
export { registerCapability216Tools, fmt216 } from "./capability216.js"; /* loop216 */
export { registerCapability217Tools, fmt217 } from "./capability217.js"; /* loop217 */
export { registerCapability218Tools, fmt218 } from "./capability218.js"; /* loop218 */
export { registerCapability219Tools, fmt219 } from "./capability219.js"; /* loop219 */
export { registerCapability220Tools, fmt220 } from "./capability220.js"; /* loop220 */
export { registerCapability221Tools, fmt221 } from "./capability221.js"; /* loop221 */
export { registerCapability222Tools, fmt222 } from "./capability222.js"; /* loop222 */
export { registerCapability223Tools, fmt223 } from "./capability223.js"; /* loop223 */
export { registerCapability224Tools, fmt224 } from "./capability224.js"; /* loop224 */
export { registerCapability225Tools, fmt225 } from "./capability225.js"; /* loop225 */
export { registerCapability226Tools, fmt226 } from "./capability226.js"; /* loop226 */
export { registerCapability227Tools, fmt227 } from "./capability227.js"; /* loop227 */
export { registerCapability228Tools, fmt228 } from "./capability228.js"; /* loop228 */
export { registerCapability229Tools, fmt229 } from "./capability229.js"; /* loop229 */
export { registerCapability230Tools, fmt230 } from "./capability230.js"; /* loop230 */
export { registerCapability231Tools, fmt231 } from "./capability231.js"; /* loop231 */
export { registerCapability232Tools, fmt232 } from "./capability232.js"; /* loop232 */
export { registerCapability233Tools, fmt233 } from "./capability233.js"; /* loop233 */
export { registerCapability234Tools, fmt234 } from "./capability234.js"; /* loop234 */
export { registerCapability235Tools, fmt235 } from "./capability235.js"; /* loop235 */
export { registerCapability236Tools, fmt236 } from "./capability236.js"; /* loop236 */
export { registerCapability237Tools, fmt237 } from "./capability237.js"; /* loop237 */
export { registerCapability238Tools, fmt238 } from "./capability238.js"; /* loop238 */
export { registerCapability239Tools, fmt239 } from "./capability239.js"; /* loop239 */
export { registerCapability240Tools, fmt240 } from "./capability240.js"; /* loop240 */
export { registerCapability241Tools, fmt241 } from "./capability241.js"; /* loop241 */
export { registerCapability242Tools, fmt242 } from "./capability242.js"; /* loop242 */
export { registerCapability243Tools, fmt243 } from "./capability243.js"; /* loop243 */
export { registerCapability244Tools, fmt244 } from "./capability244.js"; /* loop244 */
export { registerCapability245Tools, fmt245 } from "./capability245.js"; /* loop245 */
export { registerCapability246Tools, fmt246 } from "./capability246.js"; /* loop246 */
export { registerCapability247Tools, fmt247 } from "./capability247.js"; /* loop247 */
export { registerCapability248Tools, fmt248 } from "./capability248.js"; /* loop248 */
export { registerCapability249Tools, fmt249 } from "./capability249.js"; /* loop249 */
export { registerCapability250Tools, fmt250 } from "./capability250.js"; /* loop250 */
export { registerCapability251Tools, fmt251 } from "./capability251.js"; /* loop251 */
export { registerCapability252Tools, fmt252 } from "./capability252.js"; /* loop252 */
export { registerCapability253Tools, fmt253 } from "./capability253.js"; /* loop253 */
export { registerCapability254Tools, fmt254 } from "./capability254.js"; /* loop254 */
export { registerCapability255Tools, fmt255 } from "./capability255.js"; /* loop255 */
export { registerCapability256Tools, fmt256 } from "./capability256.js"; /* loop256 */
export { registerCapability257Tools, fmt257 } from "./capability257.js"; /* loop257 */
export { registerCapability258Tools, fmt258 } from "./capability258.js"; /* loop258 */
export { registerCapability259Tools, fmt259 } from "./capability259.js"; /* loop259 */
export { registerCapability260Tools, fmt260 } from "./capability260.js"; /* loop260 */
export { registerCapability261Tools, fmt261 } from "./capability261.js"; /* loop261 */
export { registerCapability262Tools, fmt262 } from "./capability262.js"; /* loop262 */
export { registerCapability263Tools, fmt263 } from "./capability263.js"; /* loop263 */
export { registerCapability264Tools, fmt264 } from "./capability264.js"; /* loop264 */
export { registerCapability265Tools, fmt265 } from "./capability265.js"; /* loop265 */
export { registerCapability266Tools, fmt266 } from "./capability266.js"; /* loop266 */
export { registerCapability267Tools, fmt267 } from "./capability267.js"; /* loop267 */
export { registerCapability268Tools, fmt268 } from "./capability268.js"; /* loop268 */
export { registerCapability269Tools, fmt269 } from "./capability269.js"; /* loop269 */
export { registerCapability270Tools, fmt270 } from "./capability270.js"; /* loop270 */
export { registerCapability271Tools, fmt271 } from "./capability271.js"; /* loop271 */
export { registerCapability272Tools, fmt272 } from "./capability272.js"; /* loop272 */
export { registerCapability273Tools, fmt273 } from "./capability273.js"; /* loop273 */
export { registerCapability274Tools, fmt274 } from "./capability274.js"; /* loop274 */
export { registerCapability275Tools, fmt275 } from "./capability275.js"; /* loop275 */
export { registerCapability276Tools, fmt276 } from "./capability276.js"; /* loop276 */
export { registerCapability277Tools, fmt277 } from "./capability277.js"; /* loop277 */
export { registerCapability278Tools, fmt278 } from "./capability278.js"; /* loop278 */
export { registerCapability279Tools, fmt279 } from "./capability279.js"; /* loop279 */
export { registerCapability280Tools, fmt280 } from "./capability280.js"; /* loop280 */
export { registerCapability281Tools, fmt281 } from "./capability281.js"; /* loop281 */
export { registerCapability282Tools, fmt282 } from "./capability282.js"; /* loop282 */
export { registerCapability283Tools, fmt283 } from "./capability283.js"; /* loop283 */
export { registerCapability284Tools, fmt284 } from "./capability284.js"; /* loop284 */
export { registerCapability285Tools, fmt285 } from "./capability285.js"; /* loop285 */
export { registerCapability286Tools, fmt286 } from "./capability286.js"; /* loop286 */
export { registerCapability287Tools, fmt287 } from "./capability287.js"; /* loop287 */
export { registerCapability288Tools, fmt288 } from "./capability288.js"; /* loop288 */
export { registerCapability289Tools, fmt289 } from "./capability289.js"; /* loop289 */
export { registerCapability290Tools, fmt290 } from "./capability290.js"; /* loop290 */
export { registerCapability291Tools, fmt291 } from "./capability291.js"; /* loop291 */
export { registerCapability292Tools, fmt292 } from "./capability292.js"; /* loop292 */
export { registerCapability293Tools, fmt293 } from "./capability293.js"; /* loop293 */
export { registerCapability294Tools, fmt294 } from "./capability294.js"; /* loop294 */
export { registerCapability295Tools, fmt295 } from "./capability295.js"; /* loop295 */
export { registerCapability296Tools, fmt296 } from "./capability296.js"; /* loop296 */
export { registerCapability297Tools, fmt297 } from "./capability297.js"; /* loop297 */
export { registerFigmaReadTool, figmaPatRef44 } from "./figma.js"; /* loopcont44 */
export {
  registerChoiceTool,
  registerAskUserTool,
  normalizeChoiceOptions,
  normalizeAskQuestions,
  type ChoiceOption,
  type ChoiceToolDeps,
  type AskQuestion,
} from "./choice.js";
export { registerCreateDocumentTool, validateDocIR, scanDocSecrets, docIRToHtml, type DocIR, type DocBlock } from "./create-document.js";
export {
  PersonalStore, registerPersonalTools, handlePersonalFace, chunkText37, tokenize37, extractKbFile38, /* loopcont38 */
  normalizeDevicePayload, personalUserKey, DEVICE_KINDS, PERSONAL_TOOL_NAMES,
  type PersonalEmbedder, type KbCitation,
} from "./personal.js"; /* loopcont37 */
export {
  OutputVault,
  OUTPUT_VAULT_MAX_ENTRIES,
  OUTPUT_VAULT_MAX_BYTES,
  type OutputReadCheck,
  type OutputReadCheckInfo,
  type OutputVaultEntry,
  type OutputVaultMeta,
  type OutputVaultOptions,
} from "./output-vault.js";
export { registerOutputTools, type OutputToolsDeps } from "./output-tools.js";
export {
  McpClient,
  McpInputRequiredError,
  McpRpcError,
  StdioMcpTransport,
  HttpMcpTransport,
  LegacyHttpMcpTransport,
  ModernHttpMcpTransport,
  AutoHttpMcpTransport,
  createHttpMcpTransport,
  type McpEgressHook,
  clearMcpEraProbeCache,
  wrapUntrusted,
  registerMcpServer,
  refreshMcpServer,
  mcpToolsFingerprint,
  mcpHeaderParams,
  MCP_PROTOCOL_VERSION,
  MCP_MODERN_PROTOCOL_VERSION,
  MCP_ERA_PROTOCOL_VERSION,
  MCP_ERROR_HEADER_MISMATCH,
  MCP_ERROR_UNSUPPORTED_PROTOCOL_VERSION,
  MCP_DEFAULT_MAX_MESSAGE_BYTES,
  MCP_DEFAULT_REQUEST_TIMEOUT_MS,
  type HttpMcpTransportOptions,
  type McpCallResult,
  type McpEra,
  type McpEraSetting,
  type McpInputRequest,
  type McpRequestOptions,
  type McpSkillContent,
  type McpSkillRef,
  type McpToolInfo,
  type McpToolsChangedInfo,
  type McpTransport,
  type RegisterMcpServerOptions,
} from "./mcp.js";
export {
  ToolPipeline,
  type ApprovalDecision,
  type ApprovalGate,
  type ApprovalRequest,
  type ToolPipelineOptions,
} from "./pipeline.js";
export {
  toolsPlugin,
  type ToolsPluginHandle,
  type ToolsPluginOptions,
  type ToolsService,
} from "./plugin.js";
export {
  DEFAULT_WITHHELD_MESSAGE,
  formatWithheldMessage,
  jsonSchemaOutputGuardrail,
  runFailureOf,
  type OutputGuardrailBinding,
  type OutputGuardrailTier,
  type OutputGuardrailVerdict,
  type ToolOutputGuardrail,
  type ToolRunFailure,
  type WithheldMessageArgs,
  type WithheldMessageFormatter,
} from "./output-guard.js";
export {
  createMcpToolsChangedHandler,
  type McpToolsChangedDisposition,
  type McpToolsChangedHandlerDeps,
} from "./mcp-change-handler.js";
export {
  connectRunMcpServers,
  assertPublicMcpUrl,
  createGuardedMcpFetch,
  classifyMcpRunError,
  type ConnectRunMcpServersOptions,
  type McpRunErrorClass,
  type RunMcpConnectionSet,
  type RunMcpGrant,
  type RunMcpServerHealth,
} from "./mcp-run.js";
export { OverlayToolRegistry } from "./registry.js";
export {
  diagnoseOgPreview,
  parseOgPreview,
  registerOgPreviewTool,
  summarizeOgPreview,
  type OgFieldSource,
  type OgHtmlFetcher,
  type OgPlatform,
  type OgPlatformDiagnosis,
  type OgPreview,
  type OgPreviewToolDeps,
} from "./og-preview.js";
export {
  GITHUB_API_BASE,
  GitHubPrClient,
  GitHubPrError,
  registerGitHubPrTool,
  splitRepoSlug,
  type CreatePullRequestInput,
  type CreatedPullRequest,
  type GitHubPrClientOptions,
} from "./github-pr.js";
export {
  AUX_FETCH_DEFAULT_MAX_BYTES,
  AUX_FETCH_DEFAULT_TIMEOUT_MS,
  AUX_FETCH_MAX_BYTES,
  AUX_FETCH_MAX_REDIRECTS,
  AUX_FETCH_MAX_TIMEOUT_MS,
  AUX_TEXT_MAX_CHARS,
  AUX_TOOL_GRADES,
  auxGradeAllows,
  auxToolAllowedForActor,
  checkAuxFetchUrl,
  createFetchAuxPageFetcher,
  extractAuxPageContent,
  fetchAuxSinglePage,
  normalizeAuxUrl,
  registerAuxTools,
  saveAuxPageArtifact,
  summarizeAuxCoverage,
  type AuxFetchedPage,
  type AuxPageContent,
  type AuxPageFetcher,
  type AuxSinglePageResult,
  type AuxToolDeps,
  type AuxToolGrade,
  type AuxUrlVerdict,
} from "./aux-fetch.js";
export {
  WEB_SEARCH_DEFAULT_LIMIT,
  WEB_SEARCH_MAX_LIMIT,
  TAVILY_SEARCH_API_URL,
  TAVILY_SEARCH_DEFAULT_TIMEOUT_MS,
  createDuckDuckGoSearchProvider,
  createSearxngSearchProvider,
  createTavilySearchProvider,
  createFetchTavilySearchHttp,
  parseDuckDuckGoHtml,
  parseSearxngJson,
  parseTavilyJson,
  registerAuxSearchTools,
  type AuxSearchDeps,
  type TavilySearchHttp,
  type WebSearchProvider,
  type WebSearchResult,
} from "./aux-search.js";
export {
  AUX_PLATFORMS,
  AUX_PLATFORM_AVAILABILITY_BASIS,
  AUX_PLATFORM_COVERAGE_BASIS,
  AUX_PLATFORM_TABLE_AS_OF,
  AUX_PLATFORM_TABLE_VERSION,
  AUX_PLATFORM_UNTESTED,
  auxPlatformCoverage,
  auxPlatformGaps,
  findAuxPlatform,
  identifyAuxPlatform,
  type AuxExtractorCoverage,
  type AuxPlatformAvailability,
  type AuxPlatformAvailabilityStatus,
  type AuxPlatformCoverage,
  type AuxPlatformEntry,
  type AuxPlatformKind,
} from "./aux-platforms.js";
export {
  AUX_COOKIE_BROWSERS,
  AUX_DESCRIPTION_MAX_CHARS,
  AUX_SUBTITLE_MAX_LANGS,
  AUX_SUBTITLE_TEXT_MAX_CHARS,
  AUX_VIDEO_DEFAULT_TIMEOUT_MS,
  AUX_VIDEO_MAX_TIMEOUT_MS,
  AUX_VIDEO_PROBE_CACHE_MS,
  AUX_VIDEO_PROBE_TIMEOUT_MS,
  AUX_YTDLP_COMMON_ARGS,
  AUX_YTDLP_DEFAULT_COMMAND,
  auxSubtitleInventory,
  classifyAuxCookieFailure,
  createAuxYtdlpRunner,
  expandAuxPlaylistEntries,
  fetchAuxVideoInfo,
  normalizeAuxVideoInfo,
  parseAuxSubtitleCues,
  pickAuxAudioTrack,
  pickAuxSubtitleLangs,
  probeAuxYtdlp,
  registerAuxVideoTools,
  renderAuxSubtitleText,
  resolveAuxCookiesBrowser,
  resolveAuxYtdlpPath,
  type AuxCookieBrowser,
  type AuxCookieFailureCode,
  type AuxAudioTrack,
  type AuxPlaylistEntry,
  type AuxPlaylistExpansion,
  type AuxSubtitleCue,
  type AuxSubtitleInventory,
  type AuxVideoMetadata,
  type AuxVideoToolDeps,
  type AuxYtdlpConfig,
  type AuxYtdlpProbe,
  type AuxYtdlpRunner,
} from "./aux-video.js";
export {
  AUX_COOKIE_TOOL_NAME,
  registerAuxCookieTools,
  videoInfoWithCookiesEffect,
} from "./aux-cookies.js";
export {
  AUX_BILI_CHUNK_BYTES,
  AUX_BILI_REFERER,
  AUX_BILI_UA,
  AUX_VIDEO_PARSE_DEFAULT_MAX_BYTES,
  AUX_VIDEO_PARSE_DEFAULT_TIMEOUT_MS,
  AUX_VIDEO_PARSE_MAX_BYTES,
  AUX_VIDEO_PARSE_MAX_TIMEOUT_MS,
  AUX_VIDEO_PARSE_TOOL_NAME,
  auxBiliRangeHeader,
  auxVideoParseFormatPlans,
  buildAuxBiliInfo,
  buildAuxVideoParseArgv,
  classifyAuxBiliApiCode,
  classifyAuxBiliCdnStatus,
  classifyAuxDownloadFailure,
  createDefaultAuxBiliHttp,
  estimateAuxBiliBytes,
  extractAuxBiliBvid,
  extractAuxShareUrl,
  normalizeAuxBiliDash,
  orderAuxBiliCandidates,
  registerAuxVideoParseTools,
  resolveAuxVideoParseMaxBytes,
  resolveAuxVideoParseTimeoutMs,
  scanAuxVideoOutputDir,
  verifyAuxDownloadedContent,
  videoParseEffect,
  type AuxBiliApiClass,
  type AuxBiliCandidate,
  type AuxBiliDash,
  type AuxBiliDashStream,
  type AuxBiliHttp,
  type AuxBiliHttpRequest,
  type AuxBiliHttpResponse,
  type AuxBiliSession,
  type AuxContentVerification,
  type AuxContentVerdict,
  type AuxDownloadFailureCode,
  type AuxVideoOutputScan,
  type AuxVideoParseFormatPlan,
  type AuxVideoParseToolDeps,
} from "./aux-video-parse.js";
export {
  AUX_BATCH_DEFAULT_MAX_ITEMS,
  AUX_BATCH_DEFAULT_RATE,
  AUX_BATCH_MAX_ITEMS,
  AUX_BATCH_RATE_CAPS,
  batchCollectEffect,
  registerAuxBatchTools,
  resolveAuxBatchMaxItems,
  resolveAuxBatchRate,
  runAuxBatchSchedule,
  type AuxBatchItemResult,
  type AuxBatchRateConfig,
  type AuxBatchScheduleTask,
  type AuxBatchSettled,
  type AuxBatchToolDeps,
} from "./aux-batch.js";
export {
  AuxArchiveLedger,
  loadAuxArchiveLedger,
  persistAuxArchiveLedger,
  type AuxArchiveEntry,
  type AuxArchiveSnapshot,
} from "./aux-archive.js";
export {
  OSINT_SAME_NAME_NOTE,
  checkOsintAnchors,
  createFetchOsintProbe,
  judgeOsintSite,
  registerOsintTool,
  renderOsintReportMarkdown,
  runOsintSearch,
  summarizeOsintReport,
  type OsintAnchorProblem,
  type OsintJudgeDeps,
  type OsintProbe,
  type OsintProbeRequest,
  type OsintProbeResponse,
  type OsintReport,
  type OsintSiteResult,
  type OsintSkippedSite,
  type OsintToolDeps,
  type OsintUnknownReason,
  type OsintVerdict,
} from "./osint.js";
export {
  registerPluginMarketTools,
  type PluginMarketToolsDeps,
} from "./plugin-market.js";
