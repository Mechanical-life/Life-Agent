// Tool availability probe producer (probe1, 2026-12-17).
//
// deriveToolAvailability (registry-meta.ts) has always accepted a
// probes map, but nobody produced one, so every catalog row stayed
// needs_probe ("待确认") forever. This module is the producer: it
// checks platform-level prerequisites per dependency family and
// feeds the pure derive function. It NEVER invokes a tool: the
// only operations allowed here are stat/access on binaries and
// directories, config-presence booleans supplied by the assembly,
// read-only health GETs against already-configured internal
// endpoints (remote Chrome allocator, local Ollama, sites shop
// bridge status ping), and in-memory last-success timestamps
// recorded by the pipeline. No execution entry point is imported;
// a test asserts the import allowlist.
//
// Honesty caps (spec tool-probe-switch-20261216 §2.1): families
// whose prerequisite check cannot prove a call will work are
// capped at "configured" (probe cap), families that are pure
// local/render/store work may reach "ready", eye_watch stays
// "experimental" no matter what. A capped family may still reach
// "ready" on fresh last-success telemetry (basis recent_success)
// where the family table allows it — telemetry only ever records
// that a real call already succeeded; the probe itself runs
// nothing.
//
// Per-user families (device grants, phone pairing, image backend
// verification, cookies, team roster / model line, external-app
// space) are marked scope:"user": the framework reports what it
// can prove for the requesting actor, and the sites overlay may
// downgrade (never upgrade past the cap) with account state it
// owns. Rows the framework cannot judge for this actor report
// needs_probe with basis user_overlay_required instead of a
// guessed not_connected.

import { accessSync, constants, statSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import {
  BUILTIN_TOOL_META,
  deriveToolAvailability,
  type ToolAvailability,
  type ToolProbeResult,
} from "./registry-meta.js";
import { OLLAMA_BASE_URL } from "../endpoints.js"; // decouple D1 (pure constant, no execution entry)
import { stripTrailingSlashes } from "../runtime/strip-trailing-slashes.js"; /* D191 */
import { abortSignalTimeout } from "../runtime/abort-signal-timeout.js"; /* D204 */
import { isoFromMs } from "../runtime/iso-from-ms.js"; /* D207 */
import { promiseRace } from "../runtime/promise-race.js"; /* D222 */
import { promiseAllSettled } from "../runtime/promise-all-settled.js"; /* D226 */
import { setTimeoutValue } from "../runtime/set-timeout-value.js"; /* D254 */
import { newPromise } from "../runtime/new-promise.js"; /* D259 */

/** Platform probe cache: health checks are reused for 60s. */
export const TOOL_PROBE_CACHE_MS = 60_000;
/** UI must degrade a row to needs_probe when checkedAt is older. */
export const TOOL_PROBE_TTL_MS = 300_000;
/** Last-success telemetry counts as fresh for 24h. */
export const TOOL_PROBE_TELEMETRY_FRESH_MS = 24 * 60 * 60 * 1000;

export interface ToolProbeActor {
  userId?: string;
  botId?: string;
  /** True when the request carried a verified hosted ticket. */
  hosted: boolean;
}

export interface ToolProbeDeps {
  /** Platform workspace root (local assembly form). */
  workspaceRoot: string;
  /** Per-actor tenant workspace root; undefined = platform root. */
  workspaceRootFor: (actor: ToolProbeActor) => string | undefined;
  /** Framework data directory (store prerequisite stat). */
  dataDir: string;
  /**
   * Browser backend health: resolves "remote" (allocator /health
   * answered) or "local" (Chromium executable present), "none"
   * when neither is configured; throws when a configured remote
   * backend fails its health check. Never allocates a session.
   */
  browserHealth: () => Promise<"remote" | "local" | "none">;
  /** Local embedding (Ollama) configuration; baseUrl is internal. */
  embedding: { configured: boolean; baseUrl?: string };
  /** Search upstream configured (endpoint, Tavily, or built-in). */
  searchConfigured: boolean;
  /** GitHub token presence only — the value never reaches here. */
  githubConfigured: () => boolean;
  /** loopcont44: Figma PAT presence for this actor (value never here). */
  figmaConfiguredFor?: (actor: ToolProbeActor) => boolean | undefined;
  /**
   * Sites internal bridge (shop catalog / download link / ext
   * apps). ping is a status-only read-only GET whose body is
   * discarded by the assembly closure; the secret never reaches
   * this module.
   */
  shopBridge: { configured: boolean; ping: () => Promise<void> };
  /** Platform image backend (AF_IMAGE_*) configured. */
  imageBackendConfigured: boolean;
  /** TTS engine readiness (model files present), read-only. */
  speechReady: () => boolean;
  /** loopcont38 dictation (whisper.cpp local / user-key cloud) readiness. */
  dictationReady?: () => boolean;
  pluginMarketConfigured: boolean;
  pluginTrustConfigured: boolean;
  /** Memory service assembled in this process. */
  memoryReady: boolean;
  /** yt-dlp command override (AF_YTDLP_PATH); default "yt-dlp". */
  ytdlpCommand?: string;
  /** Dedicated ssh_exec key path — stat only, never read. */
  sshKeyPath: string;
  /**
   * Eye source grant for this actor's bot: true/false when the
   * actor identifies a bot, undefined when it cannot be judged
   * (no bot on the request) so sites must overlay.
   */
  eyeGrantFor: (actor: ToolProbeActor) => boolean | undefined;
  /** Paired active phone device for this actor, same contract. */
  phonePairedFor: (actor: ToolProbeActor) => boolean | undefined;
  /** Test seams; production uses the defaults. */
  now?: () => number;
  fetchImpl?: typeof fetch;
  pathEnv?: string;
  lastSuccessAt?: (tool: string) => number | undefined;
}

export interface ToolProbeRow {
  state: ToolAvailability;
  checkedAt: string;
  /** Machine code for what was checked; never shown raw in UI. */
  basis: string;
  /** Availability ceiling for this family, when below ready. */
  cap?: "configured" | "experimental";
  /** platform = framework-proven; user = sites overlay may refine. */
  scope: "platform" | "user";
  lastSuccessAt?: string;
}

export interface ToolProbeSnapshot {
  checkedAt: string;
  /** loopcont38 user-visible voice capability report. */
  voice?: { tts: "ready" | "not_configured"; stt: "ready" | "not_configured" };
  /** Degrade rows to needs_probe once checkedAt is this old. */
  ttlMs: number;
  tools: Record<string, ToolProbeRow>;
}

/* —— last-success telemetry (pipeline-fed, memory only) —— */

const lastSuccessByTool = new Map<string, number>();

/**
 * Record that a real tool call just succeeded. Called by the tool
 * pipeline finish point only; stores a timestamp, never args or
 * content. Unknown / non-builtin names are ignored so MCP/plugin
 * traffic cannot grow the map without bound.
 */
export function recordToolSuccess(tool: string, atMs: number = Date.now()): void {
  if (!(tool in BUILTIN_TOOL_META)) return;
  const prev = lastSuccessByTool.get(tool);
  if (prev === undefined || atMs > prev) lastSuccessByTool.set(tool, atMs);
}

export function toolLastSuccessAt(tool: string): number | undefined {
  return lastSuccessByTool.get(tool);
}

/* —— family table: every registry-surface row exactly once —— */

type Family =
  | "workspace" // local files, delete, code_edit
  | "exec" // code_run / shell_exec
  | "local_data" // analyze_data / package_project (pure TS)
  | "convert_doc" // pandoc binary
  | "python_module" // read_pdf / process_image / ocr_image
  | "media_probe" // image_info / media_probe (python stdlib)
  | "view_image"
  | "browser"
  | "github"
  | "web_read" // web_fetch / og_preview / output_*
  | "search" // web_search / social_scan
  | "osint" // osint_username_search / batch_collect
  | "platform_coverage"
  | "video" // video_info / video_parse
  | "video_cookies"
  | "image_gen"
  | "speak"
  | "render" // present_card / render_ui / research_report / social_brief
  | "memory"
  | "memory_recall"
  | "goal" // goal_plan / goal_status / update_tasks
  | "user_overlay" // team / delegation / goal_dispatch / peer_fetch
  | "ask_choice"
  | "platform_info"
  | "plugin_list"
  | "plugin_market" // browse
  | "plugin_write" // install / install_with_approval / uninstall
  | "shop"
  | "share" // file_download_link
  | "eye"
  | "eye_watch"
  | "phone"
  | "ext_app"
  | "trajectory" // action_trajectory / action_verify
  | "ssh"
  | "tool_task"
  | "ffmpeg" /* loopcont40 video_understand/audio_edit */
  | "personal" /* loopcont37 */
  | "lsp" /* loopcont44 */
  | "figma" /* loopcont44 */
  | "device_intent";

export const TOOL_PROBE_FAMILY: Readonly<Record<string, Family>> = {
  action_trajectory: "trajectory",
  action_verify: "trajectory",
  analyze_data: "local_data",
  ask_choice: "ask_choice",
  ask_user: "ask_choice", /* loopcont37 */
  ask_teammate: "user_overlay",
  batch_collect: "osint",
  browser_act: "browser",
  browser_takeover: "browser", /* loopcont37 */
  browser_close: "browser",
  browser_extract: "browser",
  browser_login: "browser",
  browser_navigate: "browser",
  browser_observe: "browser",
  browser_screenshot: "browser",
  code_edit: "workspace",
  code_run: "exec",
  convert_doc: "convert_doc",
  create_document: "local_data", /* loopcont37 */
  reminder_create: "personal", reminder_list: "personal", reminder_update: "personal",
  note_create: "personal", note_search: "personal", note_update: "personal",
  todo_create: "personal", todo_list: "personal", todo_update: "personal",
  kb_ingest: "personal", kb_search: "personal", kb_list: "personal", kb_delete: "personal",
  device_intent: "device_intent",
  hook_rule_create: "personal", hook_rule_list: "personal", hook_rule_update: "personal", /* loopcont38 */
  skill_load: "personal", /* loopcont39 */
  delegate_to_agent: "user_overlay",
  delegation_result: "user_overlay",
  edit_image: "image_gen",
  export_analysis: "local_data",
  ext_app_action: "ext_app",
  ext_app_catalog: "ext_app",
  eye_enable_source: "eye",
  eye_grants: "eye",
  eye_look: "eye",
  eye_look_region: "eye",
  eye_release: "eye",
  eye_rewind: "eye",
  eye_sources: "eye",
  eye_watch: "eye_watch",
  eye_watch_feature: "eye",
  eye_zoom: "eye",
  file_delete: "workspace",
  file_download_link: "share",
  file_edit: "workspace",
  file_read: "workspace",
  file_rename: "workspace",
  file_undo: "workspace",
  file_write: "workspace",
  generate_image: "image_gen",
  github_create_pr: "github",
  goal_dispatch_step: "user_overlay",
  goal_plan: "goal",
  goal_status: "goal",
  image_info: "media_probe",
  list_dir: "workspace",
  media_probe: "media_probe",
  memory_block_append: "memory",
  memory_block_get: "memory",
  memory_block_set: "memory",
  memory_fact_assert: "memory",
  memory_fact_retract: "memory",
  memory_note_add: "memory",
  memory_recall: "memory_recall",
  ocr_image: "python_module",
  og_preview: "web_read",
  osint_username_search: "osint",
  output_read: "web_read",
  output_search: "web_read",
  package_project: "local_data",
  peer_fetch: "user_overlay",
  phone_act: "phone",
  platform_coverage: "platform_coverage",
  platform_feature_info: "platform_info",
  plugin_list_installed: "plugin_list",
  plugin_market_browse: "plugin_market",
  plugin_market_install: "plugin_write",
  plugin_market_install_with_approval: "plugin_write",
  plugin_uninstall: "plugin_write",
  present_card: "render",
  process_image: "python_module",
  read_pdf: "python_module",
  render_ui: "render",
  research_report: "render",
  search_files: "workspace",
  shell_exec: "exec",
  shop_products: "shop",
  social_brief: "render",
  social_scan: "search",
  speak: "speak",
  speak_stop: "speak",
  ssh_exec: "ssh",
  tool_task: "tool_task",
  trend_hot: "search",
  update_tasks: "goal",
  video_info: "video",
  video_info_with_cookies: "video_cookies",
  video_parse: "video",
  view_image: "view_image",
  video_understand: "ffmpeg", audio_edit: "ffmpeg", /* loopcont40 */
  code_diagnostics: "workspace", code_symbols: "workspace", compose_video: "ffmpeg", /* loopcont43 */
  code_lsp: "lsp", figma_read: "figma", /* loopcont44 */
  calendar_ics: "personal", pdf_ops: "python_module", weather: "web_read", /* loopcont49 */
  mail_file: "local_data", contact_vcard: "local_data", archive_ops: "local_data", /* loopcont50 pure-TS file tools */
  subtitle_ops: "local_data", convert_units: "local_data", feed_parse: "web_read", /* loop55 */
  qr_code: "local_data", /* loop56 pure-TS QR encode/decode */
  barcode: "local_data", /* loop59 pure-TS 1D barcode encode/decode */
  text_diff: "local_data", dev_util: "local_data", epub_ops: "local_data", /* loop61 pure-TS deterministic */
  json_query: "local_data", geo_track: "local_data", color_tool: "local_data", regex_test: "local_data", /* loop62 pure-TS deterministic, regex in worker */
  image_exif: "local_data", /* loop107 pure-TS EXIF view/strip */
  date_calc: "local_data", /* loop108 pure-TS date/lunar math */
  text_stats: "local_data", /* loop109 pure-TS text statistics */
  number_format: "local_data", /* loop110 pure-TS number wording/radix */
  finance_calc: "local_data", /* loop111 pure-TS loan/compound/installment math */
  table_ops: "local_data", /* loop112 pure-TS inline table transform */
  ip_calc: "local_data", /* loop113 pure-TS IPv4/IPv6 subnet math */
  math_calc: "local_data", /* loop114 pure-TS exact arithmetic/statistics */
  random_pick: "local_data", /* loop115 node:crypto fair random draw/shuffle/dice */
  world_clock: "local_data", /* loop116 Intl IANA world clock/meeting windows */
  sun_times: "local_data", /* loop117 NOAA solar sunrise/sunset/twilight */
  moon_times: "local_data", /* loop118 Meeus lunar phase/moonrise/moonset */
  solar_terms: "local_data", /* loop119 Bretagnon-Simon solar longitude term instants */
  sun_position: "local_data", /* loop120 NOAA solar azimuth/altitude/shadow */
  geo_distance: "local_data", /* loop121 great-circle distance/bearing */
  almanac_periods: "local_data", /* loop122 sanfu/shujiu almanac periods */
  lunar_festivals: "local_data", /* loop123 lunar festival dates/countdown */
  geometry_calc: "local_data", /* loop124 plane/solid geometry */
  energy_calc: "local_data", /* loop125 electricity/battery/charge/fuel/ev */
  pace_calc: "local_data", /* loop126 pace/splits/race/cadence/treadmill */
  music_calc: "local_data", /* loop127 note/interval/tempo/scale/chord/transpose */
  body_calc: "local_data", /* loop128 bmi/bmr/macros/portion/water/heart_rate */
  strength_calc: "local_data", /* loop129 one_rep_max/percent/plates/warmup/volume/relative */
  photo_calc: "local_data", /* loop130 exposure/equivalent/nd_filter/depth_of_field/crop/print_size */
  circuit_calc: "local_data", /* loop131 ohm/series_parallel/resistor_code/divider/led/rc/resonance */
  chem_calc: "local_data", /* loop132 molar_mass/amount/concentration/dilution/ph/gas/empirical */
  solid_calc: "local_data", /* loop133 frustum_cone/square_frustum/regular_prism/triangular_prism/hemisphere/spherical_cap/circular_segment/torus/ellipsoid */
  probability_calc: "local_data", /* loop134 combination/permutation/binomial/poisson/hypergeometric/geometric/normal/expected_value/bayes/at_least_one/odds */
  matrix_calc: "local_data", /* loop135 multiply/add/subtract/scalar_multiply/transpose/determinant/inverse/rank/rref/solve/dot_product/cross_product/vector_norm/angle/projection */
  stats_calc: "local_data", /* loop136 t_distribution/chi_square_distribution/f_distribution/ci_mean/ci_proportion/one_sample_t/two_sample_t/paired_t/chi_square_test/correlation/linear_regression/anova_oneway/sample_size_proportion/sample_size_mean */
  home_calc: "local_data", /* loop137 paint/tile/flooring/wallpaper/concrete/brick/drywall/baseboard */
  recipe_calc: "local_data", /* loop138 scale/bakers_percent/from_percent/hydration/dough_split/pan_scale */
  work_calc: "local_data", /* loop139 duration/timesheet/pay/hourly_rate/balance */
  tariff_calc: "local_data", /* loop140 split/window/shift/compare */
  leave_calc: "local_data", /* loop141 accrual/balance/convert/span/comp */
  grade_calc: "local_data", /* loop142 weighted/gpa/needed/components/percent/drop */
  shipping_calc: "local_data", /* loop143 volumetric/parcels/carton/pallet/freight */
  rent_calc: "local_data", /* loop144 split/prorate/lease/increase/utility */
  deal_calc: "local_data", /* loop145 discount/threshold/coupon/unit_price/bundle/split_order */
  bill_calc: "local_data", /* loop146 split/items/tip/implied/budget/cash */
  parking_calc: "local_data", /* loop147 fee/compare/monthly/budget/implied/visits */
  taxi_calc: "local_data", /* loop148 fare/compare/pass/budget/implied/trips */
  telecom_calc: "local_data", /* loop149 bill/compare/addon/budget/implied/months */
  transit_calc: "local_data", /* loop150 fare/compare/pass/budget/implied/months */
  subscription_calc: "local_data", /* loop151 total/compare/breakeven/budget/implied/renewals */
  storage_calc: "local_data", /* loop152 raid/transfer/retention/growth/compare/needed */
  garden_calc: "local_data", /* loop153 soil/spacing/watering/dilution/seed/harvest */
  pet_calc: "local_data", /* loop154 food/weight/schedule/dose/water/supplies */
  print3d_calc: "local_data", /* loop155 filament/spool/time/cost/scale/batch */
  aquarium_calc: "local_data", /* loop156 volume/change/dose/flow/stock/substrate */
  sewing_calc: "local_data", /* loop157 cut/shrink/gauge/yarn/spacing/gather */
  coffee_calc: "local_data", /* loop158 ratio/pour/yield/dilute/supply/cost */
  camping_calc: "local_data", /* loop159 water/food/fuel/tent/pack/site */
  moving_calc: "local_data", /* loop160 volume/boxes/weight/packing/crew/transport */
  wedding_calc: "local_data", /* loop161 budget/seating/drinks/gifts/countdown/perguest */
  travel_calc: "local_data", /* loop162 budget/lodging/fx/itinerary/luggage/perday */
  baby_calc: "local_data", /* loop163 formula/diapers/feeding/sleep/growth/budget */
  laundry_calc: "local_data", /* loop164 loads/detergent/utilities/drying/schedule/budget */
  cleaning_calc: "local_data", /* loop165 area/solution/supplies/time/frequency/budget */
  fishing_calc: "local_data", /* loop166 bait/line/tackle/time/frequency/budget */
  cycling_calc: "local_data", /* loop167 route/supplies/chain/gear/weekly/budget */
  hiking_calc: "local_data", /* loop168 route/water/food/load/elevation/budget */
  swimming_calc: "local_data", /* loop169 distance/pace/weekly/supplies/lanes/budget */
  running_calc: "local_data", /* loop170 weekly/intervals/longrun/shoes/supplies/budget */
  badminton_calc: "local_data", /* loop171 weekly/games/court/shuttles/stringing/budget */
  tennis_calc: "local_data", /* loop172 weekly/sets/court/balls/stringing/budget */
  golf_calc: "local_data", /* loop173 weekly/round/greenfee/balls/service/budget */
  ski_calc: "local_data", /* loop174 weekly/day/liftpass/supplies/service/budget */
  basketball_calc: "local_data", /* loop175 weekly/day/courtfee/supplies/service/budget */
  football_calc: "local_data", /* loop176 weekly/day/pitchfee/supplies/service/budget */
  volleyball_calc: "local_data", /* loop177 weekly/day/courtfee/supplies/service/budget */
  billiards_calc: "local_data", /* loop178 weekly/day/tablefee/supplies/service/budget */
  skating_calc: "local_data", /* loop179 weekly/day/rinkfee/supplies/service/budget */
  climbing_calc: "local_data", /* loop180 weekly/day/gymfee/supplies/service/budget */
  boxing_calc: "local_data", /* loop181 weekly/day/gymfee/supplies/service/budget */
  yoga_calc: "local_data", /* loop182 weekly/day/studiofee/supplies/service/budget */
  archery_calc: "local_data", /* loop183 weekly/day/rangefee/supplies/service/budget */
  kayaking_calc: "local_data", /* loop184 weekly/day/boatfee/supplies/service/budget */
  rowing_calc: "local_data", /* loop185 weekly/day/equipment/supplies/service/budget */
  surfing_calc: "local_data", /* loop186 weekly/day/equipment/supplies/service/budget */
  paddleboarding_calc: "local_data", /* loop187 weekly/day/equipment/supplies/service/budget */
  sailing_calc: "local_data", /* loop188 weekly/day/equipment/supplies/service/budget */
  snorkeling_calc: "local_data", /* loop189 weekly/day/equipment/supplies/service/budget */
  freediving_calc: "local_data", /* loop190 weekly/day/equipment/supplies/service/budget */
  skateboarding_calc: "local_data", /* loop191 weekly/day/equipment/supplies/service/budget */
  equestrian_calc: "local_data", /* loop192 weekly/day/equipment/supplies/service/budget */
  fencing_calc: "local_data", /* loop193 weekly/day/equipment/supplies/service/budget */
  squash_calc: "local_data", /* loop194 weekly/day/equipment/supplies/service/budget */
  tabletennis_calc: "local_data", /* loop195 weekly/day/equipment/supplies/service/budget */
  handball_calc: "local_data", /* loop196 weekly/day/equipment/supplies/service/budget */
  rugby_calc: "local_data", /* loop197 weekly/day/equipment/supplies/service/budget */
  bowling_calc: "local_data", /* loop198 weekly/day/equipment/supplies/service/budget */
  darts_calc: "local_data", /* loop199 weekly/day/equipment/supplies/service/budget */
  orienteering_calc: "local_data", /* loop200 weekly/day/equipment/supplies/service/budget */
  triathlon_calc: "local_data", /* loop201 weekly/day/equipment/supplies/service/budget */
  gymnastics_calc: "local_data", /* loop202 weekly/day/equipment/supplies/service/budget */
  weightlifting_calc: "local_data", /* loop203 weekly/day/equipment/supplies/service/budget */
  baseball_calc: "local_data", /* loop204 weekly/day/equipment/supplies/service/budget */
  cricket_calc: "local_data", /* loop205 weekly/day/equipment/supplies/service/budget */
  hockey_calc: "local_data", /* loop206 weekly/day/equipment/supplies/service/budget */
  lacrosse_calc: "local_data", /* loop207 weekly/day/equipment/supplies/service/budget */
  waterpolo_calc: "local_data", /* loop208 weekly/day/equipment/supplies/service/budget */
  softball_calc: "local_data", /* loop209 weekly/day/equipment/supplies/service/budget */
  frisbee_calc: "local_data", /* loop210 weekly/day/equipment/supplies/service/budget */
  curling_calc: "local_data", /* loop211 weekly/day/equipment/supplies/service/budget */
  judo_calc: "local_data", /* loop212 weekly/day/equipment/supplies/service/budget */
  karate_calc: "local_data", /* loop213 weekly/day/equipment/supplies/service/budget */
  taekwondo_calc: "local_data", /* loop214 weekly/day/equipment/supplies/service/budget */
  aikido_calc: "local_data", /* loop215 weekly/day/equipment/supplies/service/budget */
  kendo_calc: "local_data", /* loop216 weekly/day/equipment/supplies/service/budget */
  wushu_calc: "local_data", /* loop217 weekly/day/equipment/supplies/service/budget */
  capoeira_calc: "local_data", /* loop218 weekly/day/equipment/supplies/service/budget */
  sambo_calc: "local_data", /* loop219 weekly/day/equipment/supplies/service/budget */
  kickboxing_calc: "local_data", /* loop220 weekly/day/equipment/supplies/service/budget */
  muaythai_calc: "local_data", /* loop221 weekly/day/equipment/supplies/service/budget */
  mma_calc: "local_data", /* loop222 weekly/day/equipment/supplies/service/budget */
  wrestling_calc: "local_data", /* loop223 weekly/day/equipment/supplies/service/budget */
  sumo_calc: "local_data", /* loop224 weekly/day/equipment/supplies/service/budget */
  sanda_calc: "local_data", /* loop225 weekly/day/equipment/supplies/service/budget */
  wingchun_calc: "local_data", /* loop226 weekly/day/equipment/supplies/service/budget */
  taichi_calc: "local_data", /* loop227 weekly/day/equipment/supplies/service/budget */
  qigong_calc: "local_data", /* loop228 weekly/day/equipment/supplies/service/budget */
  meditation_calc: "local_data", /* loop229 weekly/day/equipment/supplies/service/budget */
  pilates_calc: "local_data", /* loop230 weekly/day/equipment/supplies/service/budget */
  stretching_calc: "local_data", /* loop231 weekly/day/equipment/supplies/service/budget */
  calisthenics_calc: "local_data", /* loop232 weekly/day/equipment/supplies/service/budget */
  parkour_calc: "local_data", /* loop233 weekly/day/equipment/supplies/service/budget */
  ballet_calc: "local_data", /* loop234 weekly/day/equipment/supplies/service/budget */
  flamenco_calc: "local_data", /* loop235 weekly/day/equipment/supplies/service/budget */
  tango_calc: "local_data", /* loop236 weekly/day/equipment/supplies/service/budget */
  salsa_calc: "local_data", /* loop237 weekly/day/equipment/supplies/service/budget */
  rumba_calc: "local_data", /* loop238 weekly/day/equipment/supplies/service/budget */
  foxtrot_calc: "local_data", /* loop239 weekly/day/equipment/supplies/service/budget */
  waltz_calc: "local_data", /* loop240 weekly/day/equipment/supplies/service/budget */
  samba_calc: "local_data", /* loop241 weekly/day/equipment/supplies/service/budget */
  bouldering_calc: "local_data", /* loop242 weekly/day/equipment/supplies/service/budget */
  snowboard_calc: "local_data", /* loop243 weekly/day/equipment/supplies/service/budget */
  pickleball_calc: "local_data", /* loop244 weekly/day/equipment/supplies/service/budget */
  padel_calc: "local_data", /* loop245 weekly/day/equipment/supplies/service/budget */
  floorball_calc: "local_data", /* loop246 weekly/day/equipment/supplies/service/budget */
  dodgeball_calc: "local_data", /* loop247 weekly/day/equipment/supplies/service/budget */
  korfball_calc: "local_data", /* loop248 weekly/day/equipment/supplies/service/budget */
  netball_calc: "local_data", /* loop249 weekly/day/equipment/supplies/service/budget */
  tchoukball_calc: "local_data", /* loop250 weekly/day/equipment/supplies/service/budget */
  sepaktakraw_calc: "local_data", /* loop251 weekly/day/equipment/supplies/service/budget */
  fistball_calc: "local_data", /* loop252 weekly/day/equipment/supplies/service/budget */
  faustball_calc: "local_data", /* loop253 weekly/day/equipment/supplies/service/budget */
  teqball_calc: "local_data", /* loop254 weekly/day/equipment/supplies/service/budget */
  footvolley_calc: "local_data", /* loop255 weekly/day/equipment/supplies/service/budget */
  kabaddi_calc: "local_data", /* loop256 weekly/day/equipment/supplies/service/budget */
  spikeball_calc: "local_data", /* loop257 weekly/day/equipment/supplies/service/budget */
  footgolf_calc: "local_data", /* loop258 weekly/day/equipment/supplies/service/budget */
  discgolf_calc: "local_data", /* loop259 weekly/day/equipment/supplies/service/budget */
  croquet_calc: "local_data", /* loop260 weekly/day/equipment/supplies/service/budget */
  bocce_calc: "local_data", /* loop261 weekly/day/equipment/supplies/service/budget */
  petanque_calc: "local_data", /* loop262 weekly/day/equipment/supplies/service/budget */
  cornhole_calc: "local_data", /* loop263 weekly/day/equipment/supplies/service/budget */
  shuffleboard_calc: "local_data", /* loop264 weekly/day/equipment/supplies/service/budget */
  kubb_calc: "local_data", /* loop265 weekly/day/equipment/supplies/service/budget */
  kinball_calc: "local_data", /* loop266 weekly/day/equipment/supplies/service/budget */
  molkky_calc: "local_data", /* loop267 weekly/day/equipment/supplies/service/budget */
  bandy_calc: "local_data", /* loop268 weekly/day/equipment/supplies/service/budget */
  kickball_calc: "local_data", /* loop269 weekly/day/equipment/supplies/service/budget */
  wiffleball_calc: "local_data", /* loop270 weekly/day/equipment/supplies/service/budget */
  goalball_calc: "local_data", /* loop271 weekly/day/equipment/supplies/service/budget */
  boccia_calc: "local_data", /* loop272 weekly/day/equipment/supplies/service/budget */
  bossaball_calc: "local_data", /* loop273 weekly/day/equipment/supplies/service/budget */
  futsal_calc: "local_data", /* loop274 weekly/day/equipment/supplies/service/budget */
  slackline_calc: "local_data", /* loop275 weekly/day/equipment/supplies/service/budget */
  luge_calc: "local_data", /* loop276 weekly/day/equipment/supplies/service/budget */
  bobsleigh_calc: "local_data", /* loop277 weekly/day/equipment/supplies/service/budget */
  biathlon_calc: "local_data", /* loop278 weekly/day/equipment/supplies/service/budget */
  nordic_combined_calc: "local_data", /* loop279 weekly/day/equipment/supplies/service/budget */
  ski_jumping_calc: "local_data", /* loop280 weekly/day/equipment/supplies/service/budget */
  short_track_calc: "local_data", /* loop281 weekly/day/equipment/supplies/service/budget */
  speed_skating_calc: "local_data", /* loop282 weekly/day/equipment/supplies/service/budget */
  figure_skating_calc: "local_data", /* loop283 weekly/day/equipment/supplies/service/budget */
  skeleton_calc: "local_data", /* loop284 weekly/day/equipment/supplies/service/budget */
  snowshoeing_calc: "local_data", /* loop285 weekly/day/equipment/supplies/service/budget */
  cross_country_skiing_calc: "local_data", /* loop286 weekly/day/equipment/supplies/service/budget */
  freestyle_skiing_calc: "local_data", /* loop287 weekly/day/equipment/supplies/service/budget */
  alpine_skiing_calc: "local_data", /* loop288 weekly/day/equipment/supplies/service/budget */
  ice_climbing_calc: "local_data", /* loop289 weekly/day/equipment/supplies/service/budget */
  paragliding_calc: "local_data", /* loop290 weekly/day/equipment/supplies/service/budget */
  hang_gliding_calc: "local_data", /* loop291 weekly/day/equipment/supplies/service/budget */
  kitesurfing_calc: "local_data", /* loop292 weekly/day/equipment/supplies/service/budget */
  windsurfing_calc: "local_data", /* loop293 weekly/day/equipment/supplies/service/budget */
  wakeboarding_calc: "local_data", /* loop294 weekly/day/equipment/supplies/service/budget */
  rafting_calc: "local_data", /* loop295 weekly/day/equipment/supplies/service/budget */
  canyoning_calc: "local_data", /* loop296 weekly/day/equipment/supplies/service/budget */
  via_ferrata_calc: "local_data", /* loop297 weekly/day/equipment/supplies/service/budget */
  web_fetch: "web_read",
  web_search: "search",
};

/** Families a fresh last-success may promote configured → ready. */
const TELEMETRY_PROMOTABLE: ReadonlySet<Family> = new Set([
  "exec",
  "github",
  "search",
  "shop",
  "speak",
  "python_module",
]);

interface FamilyVerdict {
  state: "ok" | "needs_config" | "not_connected" | "error" | "needs_probe";
  basis: string;
  cap?: "configured" | "experimental";
  scope: "platform" | "user";
  /** When the underlying check ran (health rows may be cached). */
  checkedAtMs: number;
}

function binaryPresent(command: string, pathEnv: string): boolean {
  const candidates = command.includes("/")
    ? [command]
    : pathEnv
        .split(delimiter)
        .filter(Boolean)
        .map((dir) => join(dir, command));
  for (const candidate of candidates) {
    try {
      if (!statSync(candidate).isFile()) continue;
      accessSync(candidate, constants.X_OK);
      return true;
    } catch {
      // Not here / not executable: keep looking.
    }
  }
  return false;
}

function dirWritable(path: string): boolean {
  try {
    if (!statSync(path).isDirectory()) return false;
    accessSync(path, constants.W_OK | constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function filePresent(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Only loopback/private/tailnet hosts may be health-fetched. */
function isInternalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "::1") return true;
  const parts = host.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return false;
  }
  const [a, b] = parts as [number, number, number, number];
  return (
    a === 127 ||
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) || // tailnet CGNAT range
    (a === 169 && b === 254)
  );
}

interface HealthResult<T> {
  value: T;
  checkedAtMs: number;
}

/** 60s single-flight cache for the three health checks. */
class HealthCache<T> {
  private cached: HealthResult<T> | undefined;
  private inFlight: Promise<HealthResult<T>> | undefined;
  private readonly run: () => Promise<T>;
  private readonly now: () => number;

  constructor(run: () => Promise<T>, now: () => number) {
    this.run = run;
    this.now = now;
  }

  async get(): Promise<HealthResult<T>> {
    const at = this.now();
    if (this.cached && at - this.cached.checkedAtMs < TOOL_PROBE_CACHE_MS) {
      return this.cached;
    }
    if (!this.inFlight) {
      this.inFlight = this.run()
        .then((value) => {
          const result = { value, checkedAtMs: this.now() };
          this.cached = result;
          return result;
        })
        .finally(() => {
          this.inFlight = undefined;
        });
    }
    return this.inFlight;
  }
}

export interface ToolProbe {
  probe: (actor: ToolProbeActor) => Promise<ToolProbeSnapshot>;
}

export function createToolProbe(deps: ToolProbeDeps): ToolProbe {
  const now = deps.now ?? (() => Date.now());
  const fetchImpl = deps.fetchImpl ?? fetch;
  const pathEnv = deps.pathEnv ?? process.env.PATH ?? "";
  const lastSuccessAt = deps.lastSuccessAt ?? toolLastSuccessAt;

  const browserHealth = new HealthCache<"remote" | "local" | "none" | "error">(
    async () => {
      try {
        return await deps.browserHealth();
      } catch {
        return "error";
      }
    },
    now,
  );
  const embeddingHealth = new HealthCache<"ok" | "unconfigured" | "unreachable" | "skipped">(
    async () => {
      if (!deps.embedding.configured) return "unconfigured";
      const base = stripTrailingSlashes(deps.embedding.baseUrl ?? OLLAMA_BASE_URL) /* D191 */;
      let url: URL;
      try {
        url = new URL(`${base}/api/version`);
      } catch {
        return "unreachable";
      }
      // A public embedding endpoint is operator-configured for real
      // embed calls, but the probe does not add an egress surface:
      // report configured-without-health instead of fetching it.
      if (!isInternalHost(url.hostname)) return "skipped";
      try {
        const res = await fetchImpl(url.toString(), {
          method: "GET",
          signal: abortSignalTimeout(2_500),
        });
        return res.ok ? "ok" : "unreachable";
      } catch {
        return "unreachable";
      }
    },
    now,
  );
  const shopPing = new HealthCache<"ok" | "unconfigured" | "unreachable">(
    async () => {
      if (!deps.shopBridge.configured) return "unconfigured";
      try {
        await deps.shopBridge.ping();
        return "ok";
      } catch {
        return "unreachable";
      }
    },
    now,
  );

  async function verdictFor(
    family: Family,
    actor: ToolProbeActor,
    atMs: number,
  ): Promise<FamilyVerdict> {
    const ok = (
      basis: string,
      extra: Partial<FamilyVerdict> = {},
    ): FamilyVerdict => ({
      state: "ok",
      basis,
      scope: "platform",
      checkedAtMs: atMs,
      ...extra,
    });
    const fail = (
      state: FamilyVerdict["state"],
      basis: string,
      extra: Partial<FamilyVerdict> = {},
    ): FamilyVerdict => ({ state, basis, scope: "platform", checkedAtMs: atMs, ...extra });

    switch (family) {
      case "workspace": {
        const root = deps.workspaceRootFor(actor) ?? deps.workspaceRoot;
        // Tenant roots are created on first use; a writable parent
        // is the same prerequisite the guard will rely on.
        if (dirWritable(root) || dirWritable(dirname(root))) {
          return ok("workspace_writable");
        }
        return fail("needs_config", "workspace_unwritable");
      }
      case "exec": {
        // Stat only — never spawn, not even `true`. Isolation
        // binaries are the prerequisite the sandbox wraps with.
        if (binaryPresent("unshare", pathEnv)) {
          return ok("binary_present", { cap: "configured" });
        }
        return fail("needs_config", "binary_missing");
      }
      case "local_data":
      case "render":
      case "ask_choice":
      case "tool_task":
        return ok("renderer_present");
      case "platform_info":
      case "platform_coverage":
        return ok("facts_loaded");
      case "ffmpeg":
        return binaryPresent("ffmpeg", pathEnv) && binaryPresent("ffprobe", pathEnv)
          ? ok("binary_present")
          : fail("needs_config", "binary_missing");
      case "convert_doc":
        return binaryPresent("pandoc", pathEnv)
          ? ok("binary_present")
          : fail("needs_config", "binary_missing");
      case "media_probe":
        return binaryPresent("python3", pathEnv)
          ? ok("binary_present")
          : fail("needs_config", "binary_missing");
      case "python_module":
        // python3 presence does not prove PIL/pypdf/pytesseract;
        // capped at configured until a real call succeeds.
        return binaryPresent("python3", pathEnv)
          ? ok("binary_present", { cap: "configured" })
          : fail("needs_config", "binary_missing");
      case "view_image":
        // Publishing is local; whether the run model can see the
        // image is a per-run fact, so cap at configured.
        return ok("renderer_present", { cap: "configured", scope: "user" });
      case "browser": {
        /* loop56: the remote-allocator health GET carries a 10s
           leash and was the only uncapped check (embedding/shop
           cap at 2.5s) — a cold probe therefore took >8s, past the
           sites 8s fwCall leash, so the whole 128-row table landed
           as unconfirmed on first open. Race the single-flight
           health at 2.5s like the others: on timeout only the
           browser family reports needs_probe (health_pending),
           the background check keeps running and caches, and the
           next open reads it ready. Never a guessed ready. */
        const health = await promiseRace([
          browserHealth.get(),
          newPromise<null>((r) => {
            /* single deadline from probe start: the warm-up race
               already spent part of the 2.5s budget */
            const t = setTimeoutValue(() => r(null), Math.max(0, atMs + 2_500 - Date.now()));
            if (typeof t === "object" && "unref" in t) t.unref();
          }),
        ]);
        if (!health) return fail("needs_probe", "health_pending");
        if (health.value === "remote" || health.value === "local") {
          return ok("endpoint_health", { checkedAtMs: health.checkedAtMs });
        }
        if (health.value === "none") {
          return fail("needs_config", "config_missing", {
            checkedAtMs: health.checkedAtMs,
          });
        }
        return fail("error", "endpoint_health_failed", {
          checkedAtMs: health.checkedAtMs,
        });
      }
      case "github":
        return deps.githubConfigured()
          ? ok("config_present", { cap: "configured" })
          : fail("needs_config", "config_missing");
      case "lsp": {
        /* loopcont44: any allowlisted language server on PATH or
           in the tenant workspace .bin; stat only, never spawn.
           Capped configured — presence does not prove a query. */
        const root44 = deps.workspaceRootFor(actor) ?? deps.workspaceRoot;
        const bins44 = ["typescript-language-server", "pyright-langserver", "pylsp",
          "gopls", "rust-analyzer", "clangd", "lua-language-server",
          "vscode-json-language-server", "yaml-language-server", "bash-language-server"];
        /* loopcont45: at least one server (not every language);
           workspace .bin must be executable, matching lsp.ts. */
        const present44 = bins44.some((b) => binaryPresent(b, pathEnv)
          || binaryPresent(join(root44, "node_modules", ".bin", b), pathEnv));
        return present44
          ? ok("at_least_one_language_server_present", { cap: "configured" })
          : fail("needs_config", "config_missing");
      }
      case "figma": {
        const configured44 = deps.figmaConfiguredFor?.(actor);
        if (configured44 === undefined)
          return fail("needs_probe", "user_overlay_required", { scope: "user" });
        return configured44
          ? ok("config_present", { cap: "configured", scope: "user" })
          : fail("needs_config", "config_missing", { scope: "user" });
      }
      case "web_read":
        return ok("config_present");
      case "search":
        return deps.searchConfigured
          ? ok("config_present", { cap: "configured" })
          : fail("needs_config", "config_missing");
      case "osint":
        return ok("config_present", { cap: "configured" });
      case "video":
        return binaryPresent(deps.ytdlpCommand ?? "yt-dlp", pathEnv)
          ? ok("binary_present")
          : fail("needs_config", "binary_missing");
      case "video_cookies": {
        // Cookies come from a browser on the operator machine;
        // hosted tenants have no such browser by design.
        if (actor.hosted) {
          return fail("not_connected", "hosted_excluded", { scope: "user" });
        }
        if (!binaryPresent(deps.ytdlpCommand ?? "yt-dlp", pathEnv)) {
          return fail("needs_config", "binary_missing", { scope: "user" });
        }
        return ok("config_present", { cap: "configured", scope: "user" });
      }
      case "image_gen":
        // Platform backend only; the per-user verified state is a
        // sites overlay that may raise this to ready.
        return deps.imageBackendConfigured
          ? ok("config_present", { cap: "configured", scope: "user" })
          : fail("needs_config", "config_missing", { scope: "user" });
      case "speak": {
        let ready = false;
        try {
          ready = deps.speechReady();
        } catch {
          ready = false;
        }
        return ready
          ? ok("config_present", { cap: "configured" })
          : fail("needs_config", "config_missing");
      }
      case "memory":
        return deps.memoryReady && dirWritable(deps.dataDir)
          ? ok("store_ping")
          : fail("error", "store_unreachable");
      case "memory_recall": {
        if (!deps.memoryReady || !dirWritable(deps.dataDir)) {
          return fail("error", "store_unreachable");
        }
        const health = await embeddingHealth.get();
        if (health.value === "ok") {
          return ok("endpoint_health", { checkedAtMs: health.checkedAtMs });
        }
        // Resident blocks + facts still answer without vectors
        // (verified in memory/service recall), so degraded =
        // configured, never a guessed ready.
        return ok("embedding_degraded", {
          cap: "configured",
          checkedAtMs: health.checkedAtMs,
        });
      }
      case "personal": /* loopcont37 */
        return dirWritable(deps.dataDir)
          ? ok("store_ping")
          : fail("error", "store_unreachable");
      case "device_intent": /* loopcont37: card renderer present; execution needs the user's device tap */
        return ok("renderer_present", { cap: "configured", scope: "user" });
      case "goal":
      case "trajectory":
        return dirWritable(deps.dataDir)
          ? ok("store_ping")
          : fail("error", "store_unreachable");
      case "user_overlay":
        // Roster size and the target assistant's model line live
        // on the sites account side; framework cannot prove them.
        return fail("needs_probe", "user_overlay_required", { scope: "user" });
      case "plugin_list":
        return dirWritable(deps.dataDir)
          ? ok("store_ping")
          : fail("error", "store_unreachable");
      case "plugin_market":
        return deps.pluginMarketConfigured
          ? ok("config_present", { cap: "configured" })
          : fail("needs_config", "config_missing");
      case "plugin_write":
        if (!deps.pluginMarketConfigured) {
          return fail("needs_config", "config_missing");
        }
        return deps.pluginTrustConfigured
          ? ok("config_present", { cap: "configured" })
          : fail("needs_config", "config_missing");
      case "shop":
      case "share":
      case "ext_app": {
        const ping = await shopPing.get();
        const scope = family === "ext_app" ? ("user" as const) : ("platform" as const);
        if (ping.value === "unconfigured") {
          return fail("needs_config", "config_missing", {
            scope,
            checkedAtMs: ping.checkedAtMs,
          });
        }
        if (ping.value === "unreachable") {
          return fail("error", "store_ping_failed", {
            scope,
            checkedAtMs: ping.checkedAtMs,
          });
        }
        return ok("store_ping", {
          cap: "configured",
          scope,
          checkedAtMs: ping.checkedAtMs,
        });
      }
      case "eye":
      case "eye_watch": {
        const grant = deps.eyeGrantFor(actor);
        const cap = family === "eye_watch" ? ("experimental" as const) : ("configured" as const);
        if (grant === undefined) {
          return fail("needs_probe", "user_overlay_required", { cap, scope: "user" });
        }
        return grant
          ? ok("config_present", { cap, scope: "user" })
          : fail("not_connected", "not_connected", { cap, scope: "user" });
      }
      case "phone": {
        const paired = deps.phonePairedFor(actor);
        if (paired === undefined) {
          return fail("needs_probe", "user_overlay_required", {
            cap: "configured",
            scope: "user",
          });
        }
        return paired
          ? ok("config_present", { cap: "configured", scope: "user" })
          : fail("not_connected", "not_connected", {
              cap: "configured",
              scope: "user",
            });
      }
      case "ssh":
        // Pinned operator targets + dedicated key file (stat only).
        return filePresent(deps.sshKeyPath)
          ? ok("config_present", { cap: "configured" })
          : fail("needs_config", "config_missing");
    }
    // Unreachable while the family union stays exhaustive; a new
    // family without a verdict must degrade, never claim ready.
    return fail("error", "family_unmapped");
  }

  return {
    async probe(actor) {
      const atMs = now();
      /* loop54: the three health checks (browser/embedding/shop,
         2.5s leash each) used to run sequentially inside the family
         loop — a cold probe took ~8s and the tool page showed
         115/125 needs_probe (REPORT50r P2). Warm them in parallel;
         verdicts below read the single-flight caches. */
      /* loop56: warm in parallel but never let the browser
         allocator's 10s leash hold the snapshot (see verdictFor). */
      await promiseAllSettled([
        promiseRace([browserHealth.get(), newPromise((r) => {
          const t = setTimeoutValue(r, 2_500);
          if (typeof t === "object" && "unref" in t) t.unref();
        })]),
        embeddingHealth.get(),
        shopPing.get(),
      ]);
      const tools: Record<string, ToolProbeRow> = {};
      const verdicts = new Map<Family, FamilyVerdict>();
      for (const [name, meta] of Object.entries(BUILTIN_TOOL_META)) {
        if (meta.surface !== "registry") continue;
        const family = TOOL_PROBE_FAMILY[name];
        if (!family) {
          // A registry row without a family must degrade loudly,
          // never silently claim ready. The coverage test keeps
          // this unreachable in practice.
          tools[name] = {
            state: "needs_probe",
            checkedAt: isoFromMs(atMs),
            basis: "family_unmapped",
            scope: "platform",
          };
          continue;
        }
        let verdict = verdicts.get(family);
        if (!verdict) {
          verdict = await verdictFor(family, actor, atMs);
          verdicts.set(family, verdict);
        }
        const successMs = lastSuccessAt(name);
        const freshSuccess =
          successMs !== undefined && atMs - successMs <= TOOL_PROBE_TELEMETRY_FRESH_MS;
        let state: ToolAvailability;
        let basis = verdict.basis;
        if (verdict.state === "needs_probe") {
          state = meta.availability;
        } else {
          const probeResult: ToolProbeResult = {
            state: verdict.state,
            checkedAt: isoFromMs(verdict.checkedAtMs),
            basis: verdict.basis,
            ...(verdict.cap === "configured" ? { cap: "configured" as const } : {}),
          };
          state = deriveToolAvailability(meta, probeResult);
          if (
            state === "configured" &&
            freshSuccess &&
            TELEMETRY_PROMOTABLE.has(family)
          ) {
            state = "ready";
            basis = "recent_success";
          }
        }
        tools[name] = {
          state,
          checkedAt: isoFromMs(verdict.checkedAtMs),
          basis,
          ...(verdict.cap ? { cap: verdict.cap } : {}),
          scope: verdict.scope,
          ...(successMs !== undefined
            ? { lastSuccessAt: isoFromMs(successMs) }
            : {}),
        };
      }
      const voice38 = {
        tts: (() => { try { return deps.speechReady() ? "ready" as const : "not_configured" as const; } catch { return "not_configured" as const; } })(),
        stt: (() => { try { return deps.dictationReady?.() ? "ready" as const : "not_configured" as const; } catch { return "not_configured" as const; } })(),
      };
      return {
        voice: voice38, /* loopcont38 */
        checkedAt: isoFromMs(atMs),
        ttlMs: TOOL_PROBE_TTL_MS,
        tools,
      };
    },
  };
}
