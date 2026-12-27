#!/bin/bash
# Builds the Android app and puts it in releases/. Run it with `pnpm release:android`.
# The version comes from versionName in android/app/build.gradle.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f android/app/google-services.json ]; then
  echo "android/app/google-services.json is missing. Without it the app cannot ring by itself."
  exit 1
fi

version=$(sed -nE 's/^ *versionName "([0-9.]+)".*/\1/p' android/app/build.gradle)
file="maaya-$version.apk"
if [ -f "releases/$file" ]; then
  echo "releases/$file exists already. Raise versionCode and versionName in android/app/build.gradle first."
  exit 1
fi

export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
pnpm exec cap sync android
(cd android && ./gradlew assembleDebug)

cp android/app/build/outputs/apk/debug/app-debug.apk "releases/$file"
(cd releases && shasum -a 256 "$file" > "$file.sha256")
echo "Ready: releases/$file"
