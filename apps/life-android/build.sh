#!/bin/bash
# Bot Work Android wrapper build — manual aapt2 / javac / d8, no Gradle (low RAM).
set -euo pipefail
cd "$(dirname "$0")"
# Toolchain: use your own JDK 17 / Android SDK, or drop them in
# tools/ and sdk/ next to this script (both git-ignored).
export JAVA_HOME="${JAVA_HOME:-$PWD/tools/jdk-17.0.21.1+2}"
export ANDROID_HOME="${ANDROID_HOME:-$PWD/sdk}"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/build-tools/34.0.0:$PATH"
AAPT2="$ANDROID_HOME/build-tools/34.0.0/aapt2"
# D8 from build-tools 35: 34 crashes on libv2ray go/Seq classes
D8="$ANDROID_HOME/build-tools/35.0.0/d8"
[ -x "$D8" ] || D8="$ANDROID_HOME/build-tools/34.0.0/d8"
ZIPALIGN="$ANDROID_HOME/build-tools/34.0.0/zipalign"
APKSIGNER="$ANDROID_HOME/build-tools/34.0.0/apksigner"
ANDROID_JAR="$ANDROID_HOME/platforms/android-34/android.jar"
APP="$PWD/app/src/main"
BUILD="$PWD/build"
# External dependencies are not vendored (see libs/README.md).
for dep in libs/webkit-classes.jar libs/libv2ray-classes.jar \
           libs/zxing-core-3.5.3.jar \
           app/src/main/jniLibs/arm64-v8a/libgojni.so; do
  [ -f "$PWD/$dep" ] || { echo "MISSING external dependency: $dep (see libs/README.md)"; exit 1; }
done
rm -rf "$BUILD"
mkdir -p "$BUILD/gen" "$BUILD/classes" "$BUILD/dex"

echo "== 1. aapt2 compile resources =="
"$AAPT2" compile --dir "$APP/res" -o "$BUILD/compiled.zip"

echo "== 2. aapt2 link (manifest, minSdk 24, targetSdk 34) =="
"$AAPT2" link -I "$ANDROID_JAR" \
  --manifest "$APP/AndroidManifest.xml" \
  -o "$BUILD/unsigned.apk" \
  --min-sdk-version 24 --target-sdk-version 34 \
  --java "$BUILD/gen" \
  --auto-add-overlay \
  "$BUILD/compiled.zip"

echo "== 3. javac MainActivity + R =="
find "$BUILD/gen" -name "*.java" > "$BUILD/sources.txt"
for f in MainActivity LoginActivity LifeApp CrashGuard AppConfig QuickLogin WebActivity SettingsActivity LinkRouter Ui SessionStore Api SessionRefresher BiometricGate AuthStrings QrScanActivity UpdateChecker NodeLinkParser LocalProxyServer ProxyManager ProxySettingsActivity PermissionSheet Downloads DownloadsActivity DownloadService DownloadFileProvider ExtSpaceAction FloatingAssistant FloatingBubbleService FloatingActivity FloatingSettingsActivity; do
  echo "$APP/java/me/botswork/app/$f.java" >> "$BUILD/sources.txt"
done
javac -encoding UTF-8 -source 8 -target 8 -cp "$ANDROID_JAR:$PWD/libs/webkit-classes.jar:$PWD/libs/libv2ray-classes.jar:$PWD/libs/zxing-core-3.5.3.jar" -d "$BUILD/classes" @"$BUILD/sources.txt"

echo "== 4. d8 dex =="
jar --create --file "$BUILD/classes.jar" -C "$BUILD/classes" .
"$D8" --release --output "$BUILD/dex" --lib "$ANDROID_JAR" "$BUILD/classes.jar" "$PWD/libs/webkit-classes.jar" "$PWD/libs/libv2ray-classes.jar" "$PWD/libs/zxing-core-3.5.3.jar"
ls -lh "$BUILD/dex/"

echo "== 5. add classes.dex to APK =="
cp "$BUILD/unsigned.apk" "$BUILD/unsigned-with-dex.apk"
# zip -j adds classes.dex at APK root
zip -j "$BUILD/unsigned-with-dex.apk" "$BUILD/dex/classes.dex" >/dev/null
# Xray core native lib (arm64-v8a only; geoip/geosite assets dropped,
# routing does not use geo rules). Stored path must be lib/<abi>/.
mkdir -p "$BUILD/native/lib/arm64-v8a"
cp "$APP/jniLibs/arm64-v8a/libgojni.so" "$BUILD/native/lib/arm64-v8a/"
(cd "$BUILD/native" && zip -r "$BUILD/unsigned-with-dex.apk" lib >/dev/null)

echo "== 6. zipalign =="
"$ZIPALIGN" -f -p 4 "$BUILD/unsigned-with-dex.apk" "$BUILD/aligned.apk"

echo "== 7. sign (optional, your own keystore) =="
# Signing material is never in this repository. To sign, set:
#   LIFE_KEYSTORE=/path/to/your.keystore
#   LIFE_KEY_ALIAS=<alias>            (default: botwork)
#   LIFE_KS_PASS=<store password>     (read by apksigner from env)
#   LIFE_KEY_PASS=<key password>      (defaults to LIFE_KS_PASS)
VERSION_NAME=$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' "$APP/AndroidManifest.xml" | head -1)
VERSION_CODE=$(sed -n 's/.*android:versionCode="\([^"]*\)".*/\1/p' "$APP/AndroidManifest.xml" | head -1)
OUT_APK="$PWD/Life-$VERSION_NAME.apk"
if [ -n "${LIFE_KEYSTORE:-}" ]; then
  : "${LIFE_KS_PASS:?set LIFE_KS_PASS when LIFE_KEYSTORE is set}"
  export LIFE_KEY_PASS="${LIFE_KEY_PASS:-$LIFE_KS_PASS}"
  "$APKSIGNER" sign --ks "$LIFE_KEYSTORE" \
    --ks-key-alias "${LIFE_KEY_ALIAS:-botwork}" \
    --ks-pass env:LIFE_KS_PASS --key-pass env:LIFE_KEY_PASS \
    --out "$OUT_APK" "$BUILD/aligned.apk"
  "$APKSIGNER" verify --verbose --print-certs "$OUT_APK"
else
  cp "$BUILD/aligned.apk" "$OUT_APK"
  echo "LIFE_KEYSTORE not set: $OUT_APK is UNSIGNED (not installable as an update)."
fi
BADGING=$("$AAPT2" dump badging "$OUT_APK" | sed -n '1p'); echo "$BADGING"
echo "$BADGING" | grep -q "versionCode='$VERSION_CODE' versionName='$VERSION_NAME'" || { echo "VERSION MISMATCH: manifest vs APK badging"; exit 1; }
ls -lh "$OUT_APK"
sha256sum "$OUT_APK" 2>/dev/null || shasum -a 256 "$OUT_APK"
echo "BUILD OK"
