# maaya-post-workout: set it up in the Sarvam dashboard

The coach who calls after the workout. This folder is the original and the dashboard holds a copy, as with the first agent. Do it only after the first agent has passed its real calls.

Most steps are the same as in [`agents/pre-workout/settings.md`](../pre-workout/settings.md), which says where everything is and what is still to check. This file names what differs.

- `instructions.md`: the text for the Instructions box.
- `tools.json`: the four tools, with cURL commands to paste.
- `dashboard.json`: which version is live, as for the first agent.

## 1. Before the first call

The data policy (1 day) and the secret `VOICE_HOOK_SECRET` count for the whole workspace, so they are there already. Look once more that **Voice Agents** is on **1 day**.

## 2. Make the agent

**Create from Scratch**, name it `maaya-post-workout`, and keep it a single-state agent. Make a new agent: a copy of the first one would keep variables that this one must not have.

## 3. Variables

### Input variables

| Name | Default value |
|---|---|
| `user_name` | there |
| `local_now` | none |
| `language_style` | Simple Indian English. |
| `workout_status` | none |
| `workout_summary` | none |
| `form_point` | none |
| `form_cue` | none |
| `form_trend` | none |
| `next_plan` | none |
| `next_start` | none |
| `recovery_tip` | none |
| `meal_tip` | none |
| `call_style` | normal |
| `day_name` | none |
| `short_answer` | none |
| `call_token` | none |

Turn **Include in context** on for every variable except `call_token`.

### Output variables

| Name | Data type | Values | Extraction prompt |
|---|---|---|---|
| `felt` | Enum | `easy`, `right`, `hard`, `none` | How much effort the person said the workout took. none if they did not say |
| `pain_area` | Enum | `neck`, `shoulder`, `elbow`, `wrist`, `back`, `hip`, `knee`, `ankle`, `other`, `none` | Body part the person said hurts |
| `question` | String | | A question the coach could not answer, in English. Empty if none |

## 4. Greeting and instructions

1. **Greeting:** `Hi {{user_name}}, this is Maaya. How are you after the workout?` The app sends its own greeting for each call: in English one of three in turn after a workout that is logged, one of two on a day without one, and "Is it okay to talk for a minute?" after a workout that pain ended. A short call begins with `Hi {{user_name}}, this is Maaya, your AI coach. How was your day, and which sets and reps did you do on {{day_name}}?` When nothing is logged and the coach can save it, the greeting asks whether they trained, in one of two ways.
2. **Instructions:** paste all of `instructions.md`, and check that every variable and every `tool:` name became a chip.

## 5. Settings

As for the first agent, except:

| Setting | Value |
|---|---|
| Voice | Simran - AI Companion, as for the first agent, so that it is one coach |
| Nudge quiet callers | On. After 12 seconds: `Take your time, I am listening.` After 12 more: `Shall we leave it here for today?` Then **Generate translations** |
| Max call length | 4 minutes |
| Eagerness to respond | Relaxed: the step after Balanced. People stop to think while they list their sets, and the coach must not take that for the end |
| Sound sensitivity | Medium. On a loudspeaker the coach can hear itself: if it stops in the middle of a sentence, choose the step below |
| Words while a tool runs | None, if the dashboard offers it **[check]** |

The nudges come after 12 seconds and 12 more. The slowest tool of the short call answers after about 3 seconds, so no nudge falls into it.

## 6. Tools

Add the four tools from `tools.json` as for the first agent. The addresses and the secret are the same. `call_ended` sends other fields: `felt`, `pain_area` and `question`. `save_and_advise` has a **Max wait** of 5 seconds: the app is built to answer sooner, with a fixed sentence when Sarvam 105B is slow.

## 7. Commit, connect and test

1. **Commit agent**, and note the number of the version.
2. On the site, set `SARVAM_POST_AGENT_ID` and `SARVAM_POST_AGENT_VERSION`, then `ENGINE_POST=voice_agent`, and deploy again. `VOICE_ENABLED` must be 1. The other values are shared with the first agent. `/app/lab/voice` lists by name what is missing.
3. Test (T3) with three real calls. Sign in as a sample person each time, allow calls, and log today's workout without choosing how it felt. The coach rings after about ten seconds.
   1. A normal call: say that it was hard. At once, or at most three minutes after the call, the next target is lower.
   2. Say that it was hard, then hang up. The same.
   3. Close the app in the middle of the call. The call must not show as running for more than 6 minutes.
4. For each call, note where the answer came from. The site's log has a line `"after":"call-results"` with `"from"`: `hook` is the agent's own tool, `pulled` is the question to the service, `words` is Sarvam 105B, and `nothing` means that nobody said it, or that it was lost. The third call has such a line only if the page could still tell the server that it was closing.

| Limit | Value |
|---|---|
| One call | 4 minutes |
| One person a day | 40 minutes for both calls together |

To switch only this call back to the short version, set `ENGINE_POST=scripted`. While a value is missing, over a limit, or when the service does not answer, the short version plays by itself.

## The call that saves the sets

| `call_style` | For whom |
|---|---|
| `save` | Everybody whose workout of today is not logged and has no sets in the app. The coach asks whether they trained, saves what they tell, and the workout is done |
| `short` | The sample person `after_abs_day`, whose day is already done |
| `normal` | All others, such as somebody who has just logged the workout in the app |

The call comes one hour after the start of the workout, or 45, 90 or 120 minutes after it when the person has chosen that. It also comes when they ask for it in the chat and tap the call that Maaya offers there. **Talk about it** on Home is for a workout that is done already, so it gives the normal call. A version of the agent that does not know `save` yet holds the normal call and asks them to log it in the app.

## The short call for a demo

1. Commit the agent with the new variables and the new tool **before** the app that sends them goes live, and set `SARVAM_POST_AGENT_VERSION` to that version.
2. This person has no card on the sign-in page any more. Only a request opens it: `POST /api/v1/session` with `{"persona":"after_abs_day"}`, as in `tests/e2e/short-call.spec.ts`.
3. On Home, tap **Talk about it**. The first time, agree with **Yes, call me**. It rings at once. Answer, and turn the loudspeaker on.
4. Say for example: "It was good. Three sets of 15 crunches and three planks of 30 seconds." Then: "Tired, but good."
5. For the next take, tap **Talk about it** again. Each ring forgets the numbers of the take before.

Only the person and their history are made up. The sets and reps go into the log of today's workout and stand on Home after the call. The advice comes from Sarvam 105B, and the next day, its first move and its time come from the saved plan. The app knows crunches, sit-ups, leg raises, planks and all its other moves. A move that it does not know is not saved. When someone says that something hurts, the coach goes on with "Pain", and the short call is over.

## What happens to the words

The page keeps the words of a live call only in memory and sends them once, with the end of the call. The server uses them only when the agent's notes did not come, and never saves or logs them. In a call with `call_style` `short` or `save` the agent also sends the words about the sets and the feeling to `save_and_advise`. The app reads them once with Sarvam 105B, keeps only the numbers and "easy", "right" or "hard", and never saves or logs the words.
