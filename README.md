# Maaya

**A workout coach that calls you.** For beginners who train at home with little or no equipment.

Most people don't quit the gym because they're lazy. They quit because nobody notices when they stop. Maaya notices: it rings you before the workout, and again after it.

- **Try it:** https://sarvam-maaya.vercel.app (tap "Try the demo", no account needed)
- **Android app:** [latest release](https://github.com/jaga3421/sarvam-maaya/releases/latest)

Powered by [Sarvam AI](https://www.sarvam.ai). Built for the Sarvam Year-End Hackathon, track "Hit the Gym".

<img src="public/screenshots/today.png" alt="Home of the sample person Asha: today's workout and the call before it, buttons to talk to Maaya or log the workout, and five workouts in a row" width="280"> <img src="public/screenshots/chat.png" alt="The chat with Maaya: she has turned spoken words into a card, Your sets, with the reps of three exercises, to check and save" width="280">

## What it does

- **Calls you before a workout.** The coach asks if you are ready, says what is planned, and can move the time.
- **Calls you after it.** Tell it your sets and how it felt. It saves them and says how to rest and what comes next.
- **Really rings.** By web push in the browser, and like a phone call in the Android app.
- **Talks with you any time.** Open the chat and speak. Maaya answers in words and aloud, and offers a card to save your sets, move or skip a workout, or start a call. Nothing changes until you tap it.
- **Sets up by typing or by voice.** Say your answers and see the form fill in. Correct what is wrong, and go on.
- **Plans your week** from your goal, your days and the equipment you have.
- **Shows today at a glance.** Home has today's workout and its calls, your workouts in a row, and the plan for today and tomorrow. A short tour explains it the first time.
- **Reads your papers.** Take a photo of a plan or of your body measurements, check what was read, and save it.
- **Logs by voice.** Say "squats 10, 9, 8" and see the sets before they are saved.
- **Goes hands-free.** With the phone on the floor, say "done" or "next" during a set, in English, Tamil or Hindi.
- **Is careful with pain.** When you mention pain, fixed safety advice follows. No model writes those words.
- **Knows Indian languages.** Live calls in English, Tamil and Hindi. Exercise steps in all 11 that you can choose.

Maaya is not a doctor and gives no medical advice.

**Form check with the camera: coming soon.** It is not built yet. The form notes of the sample people are made up.

## Two people to try it with

- **Asha** is about to work out: a workout later today, and a good streak.
- **Ravi** missed yesterday, and starts again today.

Both are made up. You can also tap "Set it up yourself" and go through the setup without an account.

## How it uses Sarvam

| Product | What it does here | Code |
|---|---|---|
| **Voice Agents** | The live calls before and after a workout | [`voice-agent.ts`](src/live/engines/voice-agent.ts), [`agents/`](agents) |
| **Sarvam 105B** | Answers in the chat, fills in the setup from what you say, reads workout notes, and writes the advice and ideas for a call. It runs on Token Factory, where Gemma 4 takes over when 105B gives no usable answer | [`language-model.ts`](src/adapters/sarvam/language-model.ts) |
| **Bulbul** | The coach's voice in the chat and in the short call without a live line, in English | [`speech.ts`](src/adapters/sarvam/speech.ts) |
| **Saaras** | Hears your answers in the setup and the hands-free commands | [`hearing.ts`](src/adapters/sarvam/hearing.ts) |
| **Dictate** | Writes down what you say in the chat, and turns "squats 10, 9, 8, that was hard" into sets you can check and save | [`dictate.ts`](src/adapters/sarvam/dictate.ts) |
| **Prism** | Looks in workout notes and in the chat for signs of pain or fainting that a word list misses, and then the app asks what hurts | [`pain-sense.ts`](src/adapters/sarvam/pain-sense.ts) |
| **Document AI** | Turns a photo or PDF of your own plan into a week in the app, and fills in body measurements | [`documents.ts`](src/adapters/sarvam/documents.ts) |
| **Translate** | Shows how to do a move in your language, during the workout | [`translate.ts`](src/adapters/sarvam/translate.ts), [`steps.ts`](src/services/steps.ts) |

A wrong word can hurt somebody. So the app checks each translated step, and shows English when a number, a joint or the name of a move is not right. What you say in the chat, type or photograph is saved only after you have seen it. In a live call the coach saves the sets that you tell it, and you see them in the app.

Every text we send to a model is in [`PROMPTS.md`](PROMPTS.md).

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

- **What Maaya keeps:** your answers from the setup, such as your name, date of birth, place, measurements and injuries, and your workouts, notes and calls. After a live call that includes short notes, such as how you felt. The date of birth is only for the check that you are 18 or older, and the place is only shown back to you.
- **What goes to Sarvam:** what you say, your notes, the photos you choose to send, and what the coach needs to talk with you, such as your name and your workouts. Maaya does not keep the sound or the photos, and does not keep a transcript of a live call, the setup or the chat.
- **Live calls** are recorded by the voice service. Maaya asks before the first one.
- **You can delete your data** in Settings. That does not delete what the voice service has recorded.

Keys stay in a local `.env` file or the host's secret store, and are never committed.
