# Sarvam Maaya

**A gym buddy that calls you.** Maaya rings you before your workout, talks with you after it, logs what you did, and helps you to keep going. She is made for beginners who train at home with little or no equipment.

We built Maaya for the **Sarvam Year-End Hackathon**, track "Hit the Gym". Her voice, her ears and her words run on [Sarvam AI](https://www.sarvam.ai).

- **Try it:** https://sarvam-maaya.vercel.app (tap "Try the demo", no account needed)
- **Android app:** [latest release](https://github.com/jaga3421/sarvam-maaya/releases/latest)

<img src="public/screenshots/today.png" alt="Home of the sample person Asha: today's workout and the call before it, buttons to talk to Maaya or log the workout, and five workouts in a row" width="280"> <img src="public/screenshots/chat.png" alt="The chat with Maaya: she has turned spoken words into a card, Your sets, with the reps of three exercises, to check and save" width="280">

## The problem

People don't quit the gym because they can't do it. They quit because nobody notices when they stop.

The first weeks are the hardest, above all for beginners. A plan and a video tell you what to do, but they don't ask where you were yesterday. What is missing is:

- **Accountability:** somebody who expects you.
- **Motivation:** a push on the days when you don't feel like it.
- **Company:** somebody to talk you through it, before and after.

In short: a gym buddy. Not everybody has one.

## How Maaya solves it

Maaya is not a trainer. She is a friend who shows up.

1. **Before the workout she calls you.** She asks if you are ready, tells you what is planned, and moves the time if you need it.
2. **During the workout she keeps you moving,** with clear steps, rest times and hands-free voice commands.
3. **After the workout she calls again.** You tell her your sets and how it felt. She logs them and says what comes next.
4. **She shows how far you have come:** your streak, your weeks and your months.
5. **She is always there.** Open the chat and talk to her about your training at any time.

## Features

- **Calls that really ring,** in the browser and like a phone call in the Android app
- **Live talks** in English, Tamil and Hindi
- **A chat with voice** that can log sets, and move or skip a workout. Nothing changes until you tap
- **Voice logging:** say "squats 10, 9, 8", check it, save it
- **Hands-free workouts:** say "done", "next" or "rest more"
- **A weekly plan** from your goal, your days and your equipment
- **Your own plan from a photo** of the paper
- **Streak with week and month view.** Tap a day to see what you did
- **Setup by voice** or by typing
- **Steps of each move** in 11 Indian languages
- **Care with pain:** fixed safety advice, never written by a model

Maaya is not a doctor and gives no medical advice.

## Sarvam APIs that we use

| Product | What it does here | Code |
|---|---|---|
| **Voice Agents** | The live calls before and after a workout | [`voice-agent.ts`](src/live/engines/voice-agent.ts), [`agents/`](agents) |
| **Sarvam 105B** | Answers in the chat, fills in the setup from what you say, reads workout notes, and writes the advice and ideas for a call. It runs on Token Factory, where Gemma 4 takes over when 105B gives no usable answer | [`language-model.ts`](src/adapters/sarvam/language-model.ts) |
| **Bulbul** | Maaya's voice in the chat and in the short call without a live line, in English | [`speech.ts`](src/adapters/sarvam/speech.ts) |
| **Saaras** | Hears your answers in the setup and the hands-free commands | [`hearing.ts`](src/adapters/sarvam/hearing.ts) |
| **Dictate** | Writes down what you say in the chat, and turns "squats 10, 9, 8, that was hard" into sets you can check and save | [`dictate.ts`](src/adapters/sarvam/dictate.ts) |
| **Prism** | Looks in workout notes and in the chat for signs of pain or fainting that a word list misses, and then the app asks what hurts | [`pain-sense.ts`](src/adapters/sarvam/pain-sense.ts) |
| **Document AI** | Turns a photo or PDF of your own plan into a week in the app, and fills in body measurements | [`documents.ts`](src/adapters/sarvam/documents.ts) |
| **Translate** | Shows how to do a move in your language, during the workout | [`translate.ts`](src/adapters/sarvam/translate.ts), [`steps.ts`](src/services/steps.ts) |

The app checks what a model says before it is saved or spoken. Every text that we send to a model is in [`PROMPTS.md`](PROMPTS.md).

## Stack

| Part | Built with |
|---|---|
| **App** | Next.js, React and TypeScript, also installable from the browser (PWA) |
| **Android** | Capacitor, with Firebase Cloud Messaging for calls that ring |
| **Voice and AI** | Sarvam AI |
| **Data and sign-in** | Supabase (Postgres, Auth, timers) |
| **Limits** | Upstash Redis |
| **Hosting** | Vercel |
| **Tests** | Vitest and Playwright |

## Planned next

We could not finish these in time:

- **Spotter:** Maaya watches a few reps through your camera at home and tells you one thing to change. A first version works on our computers. It still has to be tried with real people. Until then, the form notes of the demo people are only examples.
- **A new password by mail** when somebody forgets theirs
- **Screens in Indian languages,** and Hindi and Tamil texts checked by native speakers
- **Short calls in Tamil and Hindi.** Today only the live calls speak them

## Two people to try it with

- **Asha** is about to work out: a workout later today, and a good streak.
- **Ravi** missed yesterday, and starts again today.

Both are made up. You can also tap "Set it up yourself" and go through the setup without an account.

## Run it on your computer

You need [Node.js](https://nodejs.org) 24 or newer and [pnpm](https://pnpm.io). You need no Sarvam key for a first look.

1. Get the code:

   ```bash
   git clone https://github.com/jaga3421/sarvam-maaya.git
   cd sarvam-maaya
   pnpm install
   ```

2. Make the settings file. This also makes a random secret for the sessions:

   ```bash
   cat > .env.local <<EOF
   APP_ORIGIN=http://localhost:3000
   SESSION_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))")
   INVITE_REQUIRED=0
   SARVAM_FAKE=1
   EOF
   ```

3. Start it:

   ```bash
   pnpm dev
   ```

4. Open http://localhost:3000, tap "Try the demo", and choose Asha or Ravi.

With `SARVAM_FAKE=1`, answers from Sarvam are made up and nothing costs credit. Data stays in memory and is gone after a restart.

### With real Sarvam models

In `.env.local`, remove `SARVAM_FAKE=1` and add your key as `SARVAM_API_KEY`. This uses your Sarvam credit.

### With live calls

Live calls need two voice agents in Sarvam's dashboard and a second key for them. The steps are in [`agents/pre-workout/settings.md`](agents/pre-workout/settings.md) and [`agents/post-workout/settings.md`](agents/post-workout/settings.md). Without them, calls follow a script. A third one, in [`agents/anytime/settings.md`](agents/anytime/settings.md), adds "Call live" to the chat.

### Online

The live site runs on Vercel, with Supabase for data and timers and Upstash Redis for limits. [`.env.example`](.env.example) lists every setting, and `pnpm ready` says which ones are missing.

## Tests

```bash
pnpm typecheck
pnpm lint
pnpm test
```

`pnpm test:e2e` runs the browser tests. No test calls Sarvam or needs a key.

## How the code is built

```
src/app        pages and API routes (Next.js)
src/features   screens
src/services   what the app can do
src/domain     the rules, with nothing from outside
src/ports      what the app needs from outside
src/adapters   Sarvam, Supabase, Redis and push
src/live       calls, microphone and sound
agents         the voice agents
android        the Android app (Capacitor)
supabase       the database
```

What a model or a person says is only data. The code checks it before it is saved or spoken.

## Privacy

Please use made-up details when you try it.

- **What Maaya keeps:** your answers from the setup, such as your name, date of birth, measurements and injuries, and your workouts, notes and calls. After a live call that includes short notes, such as how you felt. The date of birth is only for the check that you are 18 or older.
- **What goes to Sarvam:** what you say, your notes, the photos you choose to send, and what Maaya needs to talk with you, such as your name and your workouts. Maaya does not keep the sound or the photos, and does not keep a transcript of a live call, the setup or the chat.
- **Live calls** are recorded by the voice service. Maaya asks before the first one.
- **You can delete your data** in Settings. That does not delete what the voice service has recorded.

Keys stay in a local `.env` file or the host's secret store, and are never committed.
