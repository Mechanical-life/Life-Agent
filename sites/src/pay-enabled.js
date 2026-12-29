// Payment-channel "configured?" predicates for the PAGE SHELL only
// (decouple-d3, 2026-12-23). Zero imports on purpose: chrome.js ->
// upgrade-layer.js used to import waffo.js / nowpayments.js / creem.js
// just to ask whether a channel is configured, and those modules import
// shop.js, which imports chrome.js — the shell and the payment rails
// formed a 6-file import cycle (shop/chrome/upgrade-layer/waffo/
// nowpayments/shop-search-keys), so touching the shell could break
// payments at module-init time. The shell now asks this leaf instead;
// the payment modules themselves are untouched and keep their own
// predicates for checkout/webhook gating.
//
// Equivalence with the originals (unit-d3 fuzzes both sides):
//  - A boolean cfg flag wins, exactly as in waffo.js/nowpayments.js/
//    creem.js (config.js/settings.js derive those booleans).
//  - Otherwise the same field-presence test the originals run through
//    their *Settings() helpers: String(field || '') truthiness for ids
//    and keys, products.plus/pro/ultra presence. For the Waffo private
//    key the original tests normalizePem(key) truthiness; normalizePem
//    returns '' exactly when String(key || '').trim() is empty and a
//    non-empty string otherwise, so the trim test below is identical.
export function waffoCheckoutEnabled(cfg) {
  if (typeof cfg?.waffoCheckoutEnabled === 'boolean') return cfg.waffoCheckoutEnabled;
  const products = cfg?.waffoProducts || {};
  return Boolean(String(cfg?.waffoMerchantId || '') && String(cfg?.waffoPrivateKey || '').trim()
    && products.plus && products.pro && products.ultra);
}

export function nowPaymentsEnabled(cfg) {
  if (typeof cfg?.nowPaymentsEnabled === 'boolean') return cfg.nowPaymentsEnabled;
  return Boolean(String(cfg?.nowPaymentsApiKey || '') && String(cfg?.nowPaymentsIpnSecret || ''));
}

export function creemCheckoutEnabled(cfg) {
  if (typeof cfg?.creemCheckoutEnabled === 'boolean') return cfg.creemCheckoutEnabled;
  const products = cfg?.creemProducts || {};
  return Boolean(String(cfg?.creemApiKey || '') && products.plus && products.pro && products.ultra);
}
