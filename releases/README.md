# Android releases

Each file here is one version of the Android app. When a new one reaches `main`, GitHub makes a release from it.

## Make a new version

1. Raise `version` in `package.json`. The web app and the Android app share it.
2. Run `pnpm release:android`. It needs `android/app/google-services.json`, which is not in git.
3. Commit the new `.apk` and `.apk.sha256`, and push to `main`.

Always build on the same computer. Android installs an update only when it is signed with the same key as the version before.

## Install

Download the `.apk` on an Android phone and open it, or use `adb install -r releases/maaya-1.3.0.apk`.

The app shows the live site, so people get most changes without installing anything. We still release both together for now, so that they always have the same version. A test checks it.
