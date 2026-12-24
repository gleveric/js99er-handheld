#!/bin/bash
# Builds build/js99er-handheld.apk. On Debian or Ubuntu it needs Node 20+, git and:
#   apt install aapt apksigner zipalign dalvik-exchange libandroid-23-java openjdk-8-jdk-headless
set -euo pipefail
cd "$(dirname "$0")"
UPSTREAM=https://github.com/Rasmus-M/js99er-angular.git
COMMIT=e08f58938102dd2c3aca5aa973d05627632a8121   # JS99'er 18.1.1
PLATFORM=${PLATFORM:-/usr/lib/android-sdk/platforms/android-23/android.jar}
JAVAC=${JAVAC:-/usr/lib/jvm/java-8-openjdk-amd64/bin/javac}
# Android only installs an update over the old app if both are signed with the same key, so keep yours
KEYSTORE=${KEYSTORE:-$PWD/handheld.keystore}
KEYPASS=${KEYPASS:-handheld}

SRC=build/js99er
if [ ! -d $SRC/.git ]; then
    git init -q $SRC
    git -C $SRC fetch -q --depth 1 "$UPSTREAM" $COMMIT
fi
git -C $SRC checkout -q -f $COMMIT
git -C $SRC clean -fdq
git -C $SRC apply "$PWD/patches/handheld.patch"
node scripts/prepare.mjs $SRC
cp -r overlay/. $SRC/
(
    cd $SRC
    # npm ci fails here, because the upstream lock file is out of step with package.json
    [ -d node_modules ] || npm install --no-audit --no-fund
    npx ng build --configuration production
    npx asc assembly/index.ts --target release --importMemory --memoryBase 98304 --runtime stub \
        --outFile dist/browser/assets/wasm/index.wasm
)

B=build/android; rm -rf $B; mkdir -p $B/{gen,classes,assets}
cp -r $SRC/dist/browser $B/assets/www
rm -f $B/assets/www/assets/wasm/*.{wat,map,js,d.ts}
cp LICENSE NOTICE.md $B/assets/
aapt package -f -m -J $B/gen -M android/AndroidManifest.xml -S android/res -I "$PLATFORM"
"$JAVAC" -nowarn -source 1.7 -target 1.7 -bootclasspath "$PLATFORM" -encoding UTF-8 -d $B/classes \
    $(find android/java $B/gen -name '*.java')
dalvik-exchange --dex --min-sdk-version=26 --output=$B/classes.dex $B/classes
aapt package -f -M android/AndroidManifest.xml -S android/res -A $B/assets -I "$PLATFORM" -0 arsc -0 wasm -F $B/unaligned.apk
(cd $B && aapt add unaligned.apk classes.dex >/dev/null)
zipalign -f -p 4 $B/unaligned.apk $B/aligned.apk
[ -f "$KEYSTORE" ] || keytool -genkeypair -keystore "$KEYSTORE" -storepass "$KEYPASS" -alias handheld \
    -keyalg RSA -keysize 2048 -validity 20000 -dname "CN=JS99er handheld"
apksigner sign --ks "$KEYSTORE" --ks-pass "pass:$KEYPASS" --out build/js99er-handheld.apk $B/aligned.apk
apksigner verify -v build/js99er-handheld.apk | head -5
ls -la build/js99er-handheld.apk
