// —— Product image rule (user ruling 2026-11-17, T-116 batch 2): three-level fallback ——
//   0. the product's own image (products.image_path, set by HQ) always wins — the T-117 section 1.1 policy;
//   1. brand icon: the product name is matched case-insensitively against BRAND_MAP keywords; a hit shows
//      that brand's icon (local file public/pimg/brands/<slug>.svg, Simple Icons CC0 glyphs, monochrome);
//   2. official-site OG image: brand matched but the icon file is missing -> the cached og:image of the
//      brand's official site (public/pimg/og/<slug>.jpg, fetched at build time by tools/fetch-product-images.mjs,
//      never hot-linked, never fetched at runtime);
//   3. the site placeholder (public/pimg/placeholder.svg) — never blank, never a broken image.
// The map below is the maintainable data table: keyword list -> brand + official site. First match wins, so
// keep more specific brands above generic ones.
// Presentation fields (user ruling 2026-11-17, T-121): c = the brand's official colour (Simple Icons hex;
// for brands Simple Icons has since dropped — deepseek / linkedin / adobe / microsoft — the hex Simple Icons
// carried for them, which matches the brand's official colour). m = how the glyph/tile pair follows the
// brand's official app icon across light and dark themes (see iconPair below); absent = the default pair. Dropping a file into public/pimg/brands/ or public/pimg/og/
// takes effect on the next process start (the available-file sets are scanned once at module load).
// HQ-side manual rebinding is a T-117 backend item; this module is the rendering-side half of that interface:
// a rebind entry would write per-product overrides that resolveProductImage consults before the name match.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BRAND_MAP = [
  { slug: 'chatgpt', brand: 'ChatGPT', keys: ['chatgpt', 'chat gpt', 'openai'], site: 'openai.com', c: '#412991', m: 'mono' },
  { slug: 'claude', brand: 'Claude', keys: ['claude', 'anthropic'], site: 'claude.com', c: '#D97757' },
  { slug: 'gemini', brand: 'Gemini', keys: ['gemini', 'veo3', 'veo 3'], site: 'gemini.google.com', c: '#8E75B2', m: 'face' },
  { slug: 'deepseek', brand: 'DeepSeek', keys: ['deepseek'], site: 'deepseek.com', c: '#5786FE' },
  { slug: 'muse', brand: 'Muse', keys: ['muse'], site: 'muse.ai', c: '#0082FB', m: 'muse' },
  { slug: 'gmail', brand: 'Gmail', keys: ['gmail', 'google mail'], site: 'mail.google.com', c: '#EA4335', m: 'face' },
  { slug: 'telegram', brand: 'Telegram', keys: ['telegram'], site: 'telegram.org', c: '#229ED9' },
  { slug: 'linkedin', brand: 'LinkedIn', keys: ['linkedin'], site: 'linkedin.com', c: '#0A66C2', m: 'tile' },
  { slug: 'spotify', brand: 'Spotify', keys: ['spotify'], site: 'spotify.com', c: '#1ED760', m: 'spotify' },
  { slug: 'netflix', brand: 'Netflix', keys: ['netflix'], site: 'netflix.com', c: '#E50914', m: 'netflix' },
  { slug: 'youtube', brand: 'YouTube', keys: ['youtube'], site: 'youtube.com', c: '#FF0000', m: 'face' },
  { slug: 'adobe', brand: 'Adobe', keys: ['adobe'], site: 'adobe.com', c: '#EB1000' },
  { slug: 'canva', brand: 'Canva', keys: ['canva'], site: 'canva.com', c: '#00C4CC', m: 'darkglyph' },
  { slug: 'notion', brand: 'Notion', keys: ['notion'], site: 'notion.com', c: '#000000', m: 'mono' },
  { slug: 'microsoft', brand: 'Microsoft', keys: ['microsoft', 'office 365', 'windows', 'copilot'], site: 'microsoft.com', c: '#5E5E5E', m: 'mono' },
  { slug: 'apple', brand: 'Apple', keys: ['apple'], site: 'apple.com', c: '#000000', m: 'mono' },
  { slug: 'zoom', brand: 'Zoom', keys: ['zoom'], site: 'zoom.us', c: '#0B5CFF', m: 'tile' },
  { slug: 'figma', brand: 'Figma', keys: ['figma'], site: 'figma.com', c: '#F24E1E', m: 'face' },
  { slug: 'github', brand: 'GitHub', keys: ['github'], site: 'github.com', c: '#181717', m: 'inv' },
  { slug: 'discord', brand: 'Discord', keys: ['discord'], site: 'discord.com', c: '#5865F2' },
  { slug: 'steam', brand: 'Steam', keys: ['steam'], site: 'store.steampowered.com', c: '#000000', m: 'steam' },
  { slug: 'capcut', brand: 'CapCut', keys: ['capcut'], site: 'capcut.com', c: '#000000', m: 'mono' },
  { slug: 'duolingo', brand: 'Duolingo', keys: ['duolingo'], site: 'duolingo.com', c: '#58CC02', m: 'darkglyph' },
  { slug: 'elevenlabs', brand: 'ElevenLabs', keys: ['elevenlabs', 'eleven labs', 'eleven reader'], site: 'elevenlabs.io', c: '#000000', m: 'mono' },
  { slug: 'nordvpn', brand: 'NordVPN', keys: ['nordvpn', 'nord vpn'], site: 'nordvpn.com', c: '#4687FF' },
  { slug: 'proton', brand: 'Proton', keys: ['proton'], site: 'proton.me', c: '#6D4AFF', m: 'tile' },
  { slug: 'jetbrains', brand: 'JetBrains', keys: ['jetbrains', 'jetbrain'], site: 'jetbrains.com', c: '#000000', m: 'mono' },
  { slug: 'coursera', brand: 'Coursera', keys: ['coursera'], site: 'coursera.org', c: '#0056D2', m: 'tile' },
  { slug: 'udemy', brand: 'Udemy', keys: ['udemy'], site: 'udemy.com', c: '#A435F0', m: 'face' },
  { slug: 'replit', brand: 'Replit', keys: ['replit'], site: 'replit.com', c: '#F26207', m: 'face' },
  { slug: 'autodesk', brand: 'Autodesk', keys: ['autodesk'], site: 'autodesk.com', c: '#000000', m: 'mono' },
  { slug: 'picsart', brand: 'Picsart', keys: ['picsart'], site: 'picsart.com', c: '#C209C1' },
  { slug: 'surfshark', brand: 'Surfshark', keys: ['surfshark'], site: 'surfshark.com', c: '#1EBFBF', m: 'darkglyph' },
  { slug: 'codex', brand: 'Codex', keys: ['codex'], site: 'openai.com/codex', c: '#000000', m: 'mono' },
  { slug: 'qwen', brand: 'Qwen', keys: ['qwen'], site: 'chat.qwen.ai', c: '#615CED' },
  { slug: 'doubao', brand: 'Doubao', keys: ['doubao'], site: 'doubao.com', c: '#4E6BFF' },
  { slug: 'glm', brand: 'GLM', keys: ['glm', 'zhipu', 'chatglm'], site: 'chatglm.cn', c: '#3859FF' },
  { slug: 'kimi', brand: 'Kimi', keys: ['kimi'], site: 'kimi.com', c: '#000000', m: 'mono' },
  { slug: 'minimax', brand: 'MiniMax', keys: ['minimax'], site: 'minimax.io', c: '#E73562' },
  { slug: 'cursor', brand: 'Cursor', keys: ['cursor'], site: 'cursor.com', c: '#000000', m: 'mono' },
  { slug: 'facebook', brand: 'Facebook', keys: ['facebook'], site: 'facebook.com', c: '#0866FF' },
  { slug: 'instagram', brand: 'Instagram', keys: ['instagram'], site: 'instagram.com', c: '#FF0069' },
  { slug: 'tiktok', brand: 'TikTok', keys: ['tiktok'], site: 'tiktok.com', c: '#000000', m: 'mono' },
  { slug: 'bitdefender', brand: 'Bitdefender', keys: ['bitdefender'], site: 'bitdefender.com', c: '#ED1C24' },
  { slug: 'crunchyroll', brand: 'Crunchyroll', keys: ['crunchyroll'], site: 'crunchyroll.com', c: '#FF5E00', m: 'darkglyph' },
  { slug: 'expressvpn', brand: 'ExpressVPN', keys: ['expressvpn', 'express vpn'], site: 'expressvpn.com', c: '#DA3940' },
  { slug: 'grammarly', brand: 'Grammarly', keys: ['grammarly'], site: 'grammarly.com', c: '#027E6F' },
  { slug: 'hostinger', brand: 'Hostinger', keys: ['hostinger'], site: 'hostinger.com', c: '#673DE6' },
  { slug: 'ilovepdf', brand: 'iLovePDF', keys: ['ilovepdf'], site: 'ilovepdf.com', c: '#E5322D' },
  { slug: 'privateinternetaccess', brand: 'Private Internet Access', keys: ['private internet access', 'pia vpn'], site: 'privateinternetaccess.com', c: '#1E811F' },
  { slug: 'primevideo', brand: 'Prime Video', keys: ['prime video', 'amazon prime'], site: 'primevideo.com', c: '#00A8E1', m: 'darkglyph' },
  { slug: 'outlook', brand: 'Outlook', keys: ['outlook', 'hotmail'], site: 'outlook.com', c: '#0072C6', m: 'tile' },
  { slug: 'google', brand: 'Google', keys: ['google'], site: 'google.com', c: '#4285F4', m: 'face' },
];

const PIMG_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'pimg');
const scanSet = (sub) => {
  try { return new Set(readdirSync(join(PIMG_DIR, sub))); } catch { return new Set(); }
};
const ICON_FILES = scanSet('brands');
const OG_FILES = scanSet('og');

// —— Inline glyphs (store icon fix 2026-11-19) ——
// The brand glyphs and the placeholder ship as currentColor SVGs whose colour is set by the
// tile's CSS `color`. Served through <img>, that inheritance is not honoured by iOS Safari /
// WebKit: the glyph fell back to black — wrong on light tiles, invisible on the black dark
// tiles. So the glyph levels render the SVG inline in the page instead, where currentColor
// resolves against the tile element in every browser. Only first-party files from
// public/pimg are inlined, and only when the content is a bare <svg> with no script or
// external reference; anything else keeps the <img> rendering (shop.js pimgHtml).
const readGlyph = (path, recolor = false) => {
  try {
    let s = readFileSync(path, 'utf8').trim();
    if (!/^<svg[\s>]/.test(s) || /<script|<image|href\s*=|url\s*\(/i.test(s)) return null;
    if (recolor) s = s.split('#8a8a8a').join('currentColor');
    return s;
  } catch { return null; }
};
const GLYPH_FILES = new Map();
for (const f of ICON_FILES) {
  if (!f.endsWith('.svg')) continue;
  const g = readGlyph(join(PIMG_DIR, 'brands', f));
  if (g) GLYPH_FILES.set(f, g);
}
const PLACEHOLDER_GLYPH = readGlyph(join(PIMG_DIR, 'placeholder.svg'), true);

export const PLACEHOLDER_SRC = '/pimg/placeholder.svg';

// First brand whose any keyword appears in the (lowercased) product name, or null.
export const matchBrand = (name) => {
  const n = String(name || '').toLowerCase();
  if (!n) return null;
  return BRAND_MAP.find(b => b.keys.some(k => n.includes(k))) || null;
};

// —— Dual-mode app-icon presentation (user ruling 2026-11-17, T-121) ——
// A brand glyph renders like the brand's official app icon: light themes get one glyph/tile pair,
// dark themes (dark / ink) the swapped pair. Returns { lg, lb, dg, db } = light glyph, light tile,
// dark glyph, dark tile. Modes:
//   pair (default): white glyph on the brand colour / brand-colour glyph on black.
//   mono: the official glyph is black/white only (Notion, Apple, ChatGPT, JetBrains, ElevenLabs,
//         Autodesk, Microsoft, CapCut) -> black on white / white on black.
//   inv (GitHub): white on black / black on white (GitHub's own dual-mode icon inverts this way).
//   spotify: black glyph on the brand green in both modes (Spotify's icon never inverts).
//   netflix: brand-red glyph on black in both modes.
//   face: brand-colour glyph on white / brand-colour glyph on black (Gmail, YouTube, Gemini, Figma,
//         Udemy, Replit, Google — their icons put the coloured mark on a neutral tile).
//   steam: white glyph on Steam navy (#171A21) / white glyph on black.
//   tile: white glyph on the brand colour in BOTH modes (LinkedIn, Zoom, Proton, Coursera —
//         their official tile never inverts, and the brand colour is too dark on a black tile).
//   darkglyph: black glyph on the bright brand colour / brand-colour glyph on black
//         (Canva, Duolingo, Surfshark, Crunchyroll — white on their bright brand colour
//         falls under 3:1, black on it and the colour on black both clear it).
//   muse: brand-blue glyph on black in BOTH modes — the official Muse app icon
//         (user-supplied reference 2026-11-17) is a blue script M on a black tile
//         with no separate light variant, so the pair never inverts.
export function iconPair(b) {
  const c = b.c || '#000000';
  switch (b.m) {
    case 'mono': return { lg: '#000000', lb: '#FFFFFF', dg: '#FFFFFF', db: '#000000' };
    case 'inv': return { lg: '#FFFFFF', lb: '#000000', dg: '#000000', db: '#FFFFFF' };
    case 'spotify': return { lg: '#000000', lb: c, dg: '#000000', db: c };
    case 'netflix': return { lg: c, lb: '#000000', dg: c, db: '#000000' };
    case 'face': return { lg: c, lb: '#FFFFFF', dg: c, db: '#000000' };
    case 'steam': return { lg: '#FFFFFF', lb: '#171A21', dg: '#FFFFFF', db: '#000000' };
    case 'tile': return { lg: '#FFFFFF', lb: c, dg: '#FFFFFF', db: c };
    case 'darkglyph': return { lg: '#000000', lb: c, dg: c, db: '#000000' };
    case 'muse': return { lg: c, lb: '#000000', dg: c, db: '#000000' };
    default: return { lg: '#FFFFFF', lb: c, dg: c, db: '#000000' };
  }
}

// Resolve the image for a product row: { src, kind: 'own'|'brand'|'og'|'fallback', brand?: string }
// Glyph levels (brand / fallback) also carry `glyph`: the inline SVG markup for the tile
// (see readGlyph above); photo levels (own / og) render through <img> as before.
export function resolveProductImage(p) {
  if (p?.image_path) return { src: p.image_path, kind: 'own' };
  const hit = matchBrand(p?.name);
  if (hit) {
    const icon = `${hit.slug}.svg`;
    if (ICON_FILES.has(icon)) return { src: `/pimg/brands/${icon}`, kind: 'brand', brand: hit.brand, pair: iconPair(hit), glyph: GLYPH_FILES.get(icon) || null };
    const og = `${hit.slug}.jpg`;
    if (OG_FILES.has(og)) return { src: `/pimg/og/${og}`, kind: 'og', brand: hit.brand };
  }
  // T-132 (2026-11-24): the fallback slot renders the product name's
  // initial as a letter tile (shop.js pimgHtml), not the generic
  // picture-frame glyph — on a phone that glyph reads as a broken
  // image. `glyph` stays for compatibility; `letter` is what renders.
  const letter = (Array.from(String(p?.name || '').trim())[0] || '?').toUpperCase(); /* loopnight57: emoji-first product name */
  return { src: PLACEHOLDER_SRC, kind: 'fallback', glyph: PLACEHOLDER_GLYPH, letter };
}
