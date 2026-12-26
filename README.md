# Maaya

Powered by Sarvam AI

> Most people don't quit the gym because they're lazy. They quit because nobody notices when they stop. This coach calls you, sees how you train, and remembers your last rep.

Maaya is a workout coach for beginners, built around light equipment or none. It is a web app that is designed to:

- call you in the app before and after each workout
- build the day's workout from the equipment you have
- talk through your main mistake in the call right after, and check it again next time

## Status

Started on 25 December 2026 for the Sarvam hackathon. The design is in progress and the app is not built yet.

## Secrets

Keys stay in a local `.env` file or the host's secret store. They are never committed.

## Android app

`android/` is a small app around the live site. The coach can ring it like a phone call, also while the phone is locked. To build it you need Java 21 and the Android SDK with platform 35:

```
pnpm install
pnpm exec cap sync android
cd android && ./gradlew assembleDebug
```

Without `android/app/google-services.json` and the setting `FCM_SERVICE_ACCOUNT` it works too, but rings only while it is open.
