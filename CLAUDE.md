# Working in this repo

Maaya is a web app: a workout coach for beginners who calls before and after a workout. Next.js, TypeScript and pnpm, with voice and language models from Sarvam AI.

## Prompts

`PROMPTS.md` shows every text that we send to a model. **Any change of a prompt updates `PROMPTS.md` in the same commit**, whether it is in the code or at Sarvam:

- In the code: change the text, run `pnpm prompts`, and commit both.
- A voice agent (`agents/`): change the file here first and run `pnpm prompts`. After somebody has pasted it into Sarvam's dashboard, record the new version with `pnpm prompts pre-workout 3`. When it was changed in the dashboard first, bring it back into `agents/`. All steps are at the top of `PROMPTS.md`.
- A new prompt, or a new place that sends one: list it in `scripts/prompts/in-code.ts`.

Never edit `PROMPTS.md` by hand. A test fails when it is out of date.

## Android releases

The web app and the Android app have one version: `version` in `package.json`. To make a new one, raise it there, run `pnpm release:android`, and commit the new files in `releases/`. A change in `android/`, `mobile/` or `capacitor.config.json` always needs one. When they reach `main`, `.github/workflows/android-release.yml` makes the GitHub release. The steps are in `releases/README.md`.

## Facts that every change needs

- `src/domain` holds the rules and imports nothing from outside. Models and stores are behind `src/ports`, and `tests/boundary` checks who may import what.
- What a model or a person says is only data. Check it in code before it is saved or spoken. Words about pain are fixed, and no model writes them.
- Try every change with the real Sarvam: `E2E_REAL=1 pnpm test:e2e loop.spec` speaks, listens and calls for real, with the key of this machine, and `pnpm sarvam:check` calls each product. The unit tests and a browser run without `E2E_REAL` use a stand-in, so they prove nothing about Sarvam. The account takes 60 requests a minute.
- This repo is public. No keys, IDs, personal data, words of real calls or plans in it. Never print or commit a `.env` file.
- Texts are plain, simple English: short sentences, no jargon.
- Before a commit: `pnpm typecheck`, `pnpm lint` and `pnpm test`.
