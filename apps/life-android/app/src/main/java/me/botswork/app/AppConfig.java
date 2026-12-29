package me.botswork.app;

/**
 * Single home for service endpoints (open-source sync
 * convention: a fork repoints the app by editing this file
 * only). Quick-login contract (Life 2.0.26):
 *
 *  - OAuth: GET {AUTH_BASE}/oauth/app-authorize?client_id=
 *    life-android&redirect_uri=me.botswork.app://oauth/callback
 *    &state=&code_challenge=&code_challenge_method=S256&device=
 *    in the system browser (shares the browser's signed-in
 *    session; never a WebView), callback
 *    me.botswork.app://oauth/callback?code=&state= or
 *    ?error=access_denied&state=, then
 *    POST /api/app/oauth/token {code,code_verifier,
 *    redirect_uri,deviceId,deviceName}.
 *  - Magic link: POST /api/app/magic/request {email} (always
 *    ok; 501 magic_unavailable when no mail channel), emailed
 *    link lands on /app-magic and deep-links
 *    me.botswork.app://magic?t=, then
 *    POST /api/app/magic/redeem {token,deviceId,deviceName}.
 *  - Telegram: POST /api/app/telegram/start {deviceId,
 *    deviceName} -> {code,url,expiresIn} (501
 *    telegram_unavailable), poll POST /api/app/telegram/redeem
 *    {code,deviceId,deviceName} -> 202 pending / 200 session /
 *    410 expired.
 *  All session-issuing responses share the login shape:
 *  {ok,token,expiresAt,csrfToken,user} + Set-Cookie bw_session.
 *
 *  Register (Life 2.0.29, server contract pwfix1):
 *  - POST /api/app/register/code {email,password,
 *    displayName?,tos:true} (password 10..512, nickname
 *    <= 40 chars, tos must be true -- the register page has
 *    a terms checkbox and sends nothing until it is ticked)
 *    -> 200 {ok,pendingToken,expiresIn:600,resendAfter:60}.
 *    Same answer whether or not the email is already
 *    registered (decoy pending, no mail); 400 email/pw/tos/
 *    name_too_long, 429 rate_limited, 501
 *    register_unavailable (no mail channel) hides the entry.
 *    The pending payload keeps only the password hash; the
 *    password is not resent. The app keeps pendingToken
 *    (in memory only) for the verify call.
 *  - POST /api/app/register/verify {pendingToken,code,
 *    deviceId,deviceName} -> the login session shape above;
 *    400 badcode (wrong code, decoy, or registered in the
 *    meantime -- indistinguishable on purpose) / expired,
 *    429, 404/501 as above. No email field: the pending
 *    token names the registration.
 *
 *  GitHub / Google (Life 2.0.29, server contract pwfix1):
 *  the website-account app-authorize flow above plus
 *  &provider=github|google on the same URL. Signed out,
 *  the server redirects straight to /auth/<provider> with
 *  next=<app-authorize>; after the provider callback the
 *  flow returns to app-authorize signed in for consent,
 *  then the same me.botswork.app://oauth/callback?code&
 *  state deep link and POST /api/app/oauth/token PKCE
 *  exchange. An unconfigured provider falls back to the
 *  normal server login page (no dead end, no error
 *  callback); a signed-in browser ignores the parameter.
 */
public final class AppConfig {
    private AppConfig() {}

    public static final String BASE_URL = "https://botswork.me";
    public static final String AUTH_BASE = "https://auth.botswork.me";
    public static final String HOME_URL = BASE_URL + "/";

    public static final String OAUTH_CLIENT_ID = "life-android";
    public static final String OAUTH_REDIRECT_URI =
            "me.botswork.app://oauth/callback";
    public static final String OAUTH_AUTHORIZE_URL =
            AUTH_BASE + "/oauth/app-authorize";
    public static final String OAUTH_TOKEN_PATH = "/api/app/oauth/token";

    public static final String MAGIC_REQUEST_PATH = "/api/app/magic/request";
    public static final String MAGIC_REDEEM_PATH = "/api/app/magic/redeem";

    public static final String TELEGRAM_START_PATH =
            "/api/app/telegram/start";
    public static final String TELEGRAM_REDEEM_PATH =
            "/api/app/telegram/redeem";

    public static final String REGISTER_CODE_PATH =
            "/api/app/register/code";
    public static final String REGISTER_VERIFY_PATH =
            "/api/app/register/verify";

    /** Deep-link scheme shared by OAuth callback + magic link. */
    public static final String DEEP_LINK_SCHEME = "me.botswork.app";
}
