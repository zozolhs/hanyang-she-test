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
# Signing occurs offline with the existing release key. CI never receives the key.
"$bt/zipalign" -c -p 4 "$out/aligned.apk"
"$bt/aapt2" dump badging "$out/aligned.apk" | sed -n '1,15p'
javap -c -p -classpath "$out/classes" kr.co.hanyang.ehs.MainActivity > "$out/bytecode.txt"
grep -A2 'sipush        8192' "$out/bytecode.txt" | grep -q 'android/view/Window.addFlags'
echo 'FLAG_SECURE compiled: PASS'
javap -c -p -classpath "$out/classes" 'kr.co.hanyang.ehs.MainActivity$2' > "$out/chrome-bytecode.txt" 2>/dev/null || true
# Assert the native task-close invocation exists; verify the exact exit-message guard in source.
grep -q 'finishAndRemoveTask' "$out/bytecode.txt"
grep -q 'PORTAL_EXIT_CONFIRM.equals(message)' src/kr/co/hanyang/ehs/MainActivity.java
grep -q 'return super.onJsConfirm(v,url,message,result)' src/kr/co/hanyang/ehs/MainActivity.java
echo 'Native exit routing compiled: PASS'
mkdir -p dist
cp "$out/aligned.apk" "$out/private/HanyangEHS-1.0.2-unsigned.apk"
cp "$bt/lib/apksigner.jar" "$out/private/apksigner.jar"
(cd "$out/private" && sha256sum HanyangEHS-1.0.2-unsigned.apk apksigner.jar > SHA256.txt && zip -q "$out/private.zip" HanyangEHS-1.0.2-unsigned.apk apksigner.jar SHA256.txt)
openssl cms -encrypt -binary -aes-256-cbc -in "$out/private.zip" -outform DER -out dist/HanyangEHS-private.cms delivery.crt
