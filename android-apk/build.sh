#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:?Android SDK required}}"
bt="$sdk/build-tools/35.0.0"
jar="$sdk/platforms/android-35/android.jar"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
mkdir -p "$out/classes" "$out/dex" "$out/private" "$out/generated"
"$bt/aapt2" compile --dir res -o "$out/res.zip"
"$bt/aapt2" link -I "$jar" --manifest AndroidManifest.xml --java "$out/generated" -o "$out/base.apk" "$out/res.zip"
find src "$out/generated" -name '*.java' -print0 | xargs -0 javac --release 8 -classpath "$jar" -d "$out/classes"
"$bt/d8" --min-api 26 --lib "$jar" --output "$out/dex" $(find "$out/classes" -name '*.class')
(cd "$out/dex" && zip -q -0 "$out/base.apk" classes*.dex)
"$bt/zipalign" -f -p 4 "$out/base.apk" "$out/aligned.apk"
# First internal signing identity; NEVER publish raw signing key or password.
# For subsequent versions, use the same key and increase versionCode.
if [[ -n "${EHS_KEYSTORE:-}" && -n "${EHS_SIGN_PASSWORD:-}" ]]; then
  cp "$EHS_KEYSTORE" "$out/private/hanyang-ehs-signing.p12"
  pass="$EHS_SIGN_PASSWORD"
elif [[ -z "${EHS_KEYSTORE:-}" && -z "${EHS_SIGN_PASSWORD:-}" ]]; then
  pass="$(openssl rand -hex 32)"
  echo "::add-mask::$pass"
  keytool -genkeypair -keystore "$out/private/hanyang-ehs-signing.p12" -storetype PKCS12 -storepass "$pass" -keypass "$pass" -alias hanyang-ehs -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Hanyang EHS Internal Release" >/dev/null 2>&1
else
  echo 'Both EHS_KEYSTORE and EHS_SIGN_PASSWORD are required' >&2; exit 1
fi
export EHS_INTERNAL_SIGN_PASS="$pass"
"$bt/apksigner" sign --ks "$out/private/hanyang-ehs-signing.p12" --ks-key-alias hanyang-ehs --ks-pass env:EHS_INTERNAL_SIGN_PASS --key-pass env:EHS_INTERNAL_SIGN_PASS --out "$out/private/HanyangEHS-1.0.0.apk" "$out/aligned.apk"
"$bt/apksigner" verify --verbose --print-certs "$out/private/HanyangEHS-1.0.0.apk"
"$bt/zipalign" -c -p 4 "$out/private/HanyangEHS-1.0.0.apk"
"$bt/aapt2" dump badging "$out/private/HanyangEHS-1.0.0.apk" | head -n 15
printf '%s\n' "$pass" > "$out/private/SIGNING-PASSWORD.txt"
(cd "$out/private" && sha256sum HanyangEHS-1.0.0.apk > APK-SHA256.txt && zip -q "$out/private.zip" HanyangEHS-1.0.0.apk hanyang-ehs-signing.p12 SIGNING-PASSWORD.txt APK-SHA256.txt)
mkdir -p dist
openssl cms -encrypt -binary -aes-256-cbc -in "$out/private.zip" -outform DER -out dist/HanyangEHS-private.cms delivery.crt
sha256sum "$out/private/HanyangEHS-1.0.0.apk"
