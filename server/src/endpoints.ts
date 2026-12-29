// Internal endpoint constants (decouple D1, 2026-12-23): the single
// source for loopback service addresses used as code defaults in
// the framework. Operator overrides (env / injected options) still
// win everywhere they did before; these constants only replace the
// repeated literal fallbacks. Zero imports on purpose: any layer
// may import this without feeding the import SCC. The historical
// export surface (access/ollama.ts -> vendors.ts -> access/index.ts
// re-exporting OLLAMA_BASE_URL) is preserved by re-export.
export const OLLAMA_BASE_URL = "http://127.0.0.1:11434";

// Sites internal-face base URL (decouple D15, continuing D1b in
// loop58): the resolver used to live as a private closure in the
// server-main giant, so no other layer could reuse the chain
// without copying it. Env is passed in (this file stays
// zero-import); override order AF_SHOP_CATALOG_URL > BW_SITES_URL
// > default and the `||` fall-through (empty string counts as
// unset) are byte-identical to the D1b closure.
export const SITES_BASE_URL_DEFAULT = "http://127.0.0.1:8899";
export function resolveSitesBaseUrl(
  env: Readonly<Record<string, string | undefined>>,
): string {
  return env.AF_SHOP_CATALOG_URL || env.BW_SITES_URL || SITES_BASE_URL_DEFAULT;
}
