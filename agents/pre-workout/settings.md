# maaya-pre-workout: set it up in the Sarvam dashboard

This folder is the original. The dashboard holds a copy. When something changes, change it here first, then there, then commit a new version there. The steps, with the command that records the version, are in [`PROMPTS.md`](../../PROMPTS.md).

- `instructions.md`: the text for the Instructions box.
- `tools.json`: the three tools, with cURL commands to paste.
- `dashboard.json`: which version is live and which text it was made from. `pnpm prompts pre-workout 3` writes it after version 3 was committed there.
- An agent that already works on the test page only needs section 8 to go live.
- This file: every other setting, in the order to do it.

The key and variable settings marked **[seen]** were found in the dashboard. The other names were checked against [Sarvam's docs](https://docs.sarvam.ai/voice-agents/quickstart) on 26 December 2026, without opening the dashboard. **[check]** marks what the docs do not say. If a label differs, trust the screen and correct this file.

## 1. Before the first call

1. Sign in at [indus.sarvam.ai](https://indus.sarvam.ai) as an **Owner** of the organisation. Only an Owner can change the data policy.
2. Pick the organisation and the workspace in the switcher at the top of the left sidebar.
3. Go to **Settings → Workspace → Data policy**.
   - Under **Product overrides**, turn on **Voice Agents**, pick **1 day** and save. Without a period, calls are kept for ever. "No retention" is not possible for Voice Agents.
   - Leave **Public signed URLs** off.
4. Recording: every connected call is recorded by default. The docs name a setting, `enable_stitched_audio`, but not where to turn it off **[check]**. If you find a switch, turn it off. If not, the 1-day period above limits it.
5. Note the credit balance under **Settings → Billing** (**Credits Left**). Look again after the first test, to learn what a call costs. The list price is ₹3.50 a minute on pay as you go, and every call is rounded up to a whole minute.

## 2. Make the agent

1. Open [Agents](https://indus.sarvam.ai/samvaad/build/my-agents) under **Build** and choose **Create from Scratch**. Do not choose the prompt box: that lets Genie write the agent.
2. In the **···** menu choose **Edit name** and enter `maaya-pre-workout`.
3. Keep it a single-state agent. Never press **Convert to multi-state**: it cannot be undone.

## 3. Variables

Do this before the instructions, so that the names exist when you paste the text. Open the **Variables** tab.

### Input variables

| Name | Default value |
|---|---|
| `user_name` | there |
| `local_now` | none |
| `language_style` | Simple Indian English. |
| `last_status` | none |
| `last_summary` | none |
| `today_plan` | none |
| `today_start` | none |
| `form_point` | none |
| `form_cue` | none |
| `form_trend` | none |
| `meal_tip` | none |
| `stretch_tip` | none |
| `call_token` | none |

Each variable has a switch, **Include in context**. It is **off** for a new variable **[seen]**. Turn it **on** for every variable except `call_token`, or the agent does not know the values. Tools can use `call_token` with the switch off. Never write it in the instructions: a variable named there is always sent.

### Output variables

| Name | Data type | Values | Extraction prompt |
|---|---|---|---|
| `decision` | Enum | `confirmed`, `later_today`, `tomorrow`, `skipped`, `none` | The last thing the person agreed about the workout time |
| `feeling` | String | | How the person said they feel, in at most ten English words. Empty if not said |
| `pain_area` | Enum | `neck`, `shoulder`, `elbow`, `wrist`, `back`, `hip`, `knee`, `ankle`, `other`, `none` | Body part the person said hurts |

Leave the **Successful when** rule empty.

## 4. Greeting and instructions

Open the **Instruction** tab.

1. **Greeting:** `Hi {{user_name}}, this is Maaya, your AI workout coach. Is this a good time?`
   The app sends its own greeting for each call, in English one of three in turn. Whether that replaces this one is not documented **[check in the first test]**: the test page sends a Tamil greeting, so an English one means it was not replaced.
   Then press **Translations** beside the greeting and add one for each other language the agent may speak, Tamil and Hindi. Have a speaker read them.
2. **Instructions:** paste all of `instructions.md`. The box refuses to commit while the text names a tool that does not exist **[seen]**, so add the tools of section 6 before you commit in section 7.
3. Check that each `{{name}}` became a variable chip. If one stayed plain text, delete it, type `@` and pick the variable **[check: the docs show `@`, and do not say that pasted names are converted]**.
4. Do not accept Genie's suggestions. They would make the dashboard differ from this folder.

## 5. Settings

Open the **Settings** tab.

| Setting | Value |
|---|---|
| Starting language | English. The app sets the language for each call |
| Switch language during call | On |
| Languages allowed | English, Tamil, Hindi |
| Output numbers in Indic | Off |
| Voice model | Bulbul V4. V3 ended on 30 November 2026 |
| Voice | Yours to choose. Listen in Tamil and English with the play button |
| Per-language voices | Off |
| Model temperature | 0.5. Go back to 0.3 if a pain sentence or a time is ever changed |
| Knowledge bases | None |
| Let callers interrupt | On |
| Sound sensitivity | Medium |
| Eagerness to respond | Relaxed: the step after Balanced. People stop to think in the middle of a sentence |
| Background sound | No sound |
| Nudge quiet callers | On. After 12 seconds: `Take your time, I am listening.` After 12 more: `Shall we leave it here for today?` Then **Generate translations** |
| Hang up after unanswered nudges | On |
| Max call length | 3 minutes |
| Voicemail, call transfer | Off |
| Important words (Advanced) | Add one at a time: Maaya, push-up, plank, glute bridge, cat-cow, goblet squat, Warrior |
| Protect sensitive info (Advanced) | On |

The docs do not say whether the second nudge's seconds count from the first nudge or from the start of the silence **[check]**. The aim is 12 seconds, then 12 more. Test it with somebody who pauses while they think.

## 6. Tools

The app answers at the three addresses in `tools.json`. It accepts a request only with the right secret and the token of a running call. `report_pain` and `call_ended` still work for a few minutes after the call. The first voice test (T1) belongs to no call, so there every tool fails and you hear "I could not save that. You can change it in the app." That is right. The second test (T2) saves for real.

If you change a field name here, the app no longer understands it. The fields and the answers are fixed.

1. Make the secret that proves to the app that a request comes from this agent.
   1. In your own terminal, run `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`. It prints 32 random bytes as 43 letters, digits, `-` and `_`.
   2. In the dashboard, go to **Settings → Secrets** in the main menu and add it as `VOICE_HOOK_SECRET`.
   3. Keep it for step 7, where the app gets the same value. Never paste it into a tool, a prompt, a chat or this folder.
2. In the agent, open the **Tools** tab and add an **API tool** (the inline menu calls it **HTTP**) for each entry in `tools.json`:
   1. Enter the `name` and the `description`.
   2. Set **When should this tool run?** to the value of `when`.
   3. Paste the `curl` text, after replacing `YOUR_DOMAIN`. Leave `YOUR_VOICE_HOOK_SECRET` as it is.
   4. Under **Auth**, choose **bearer token** and the secret from step 1. Then delete the `Authorization` line that the paste made under **Headers**.
   5. In the body, check that `call_token` is the variable chip. If not, type `@` and pick it.
   6. For `update_workout` and `report_pain`, set the response template, **Max wait** (8 seconds) and **If it fails** from the file.
   7. For `call_ended`, replace `PICK_INTERACTION_ID` and `PICK_CALL_LENGTH`: type `@` and pick **Interaction ID** and **Call Length**. A hook that runs at the end has no response template.
3. The fields under `filled_by_the_agent` must be filled by the model during the call. The docs do not say how to mark them **[check]**. Look for a setting beside each body field, and use the text in `tools.json` as its description. If there is none, stop here and report it: the spec has another way.
4. Do not press **Test** yet. It would send a real request to the site.

## 7. Commit and connect it to the app

1. Open the version selector beside the agent's name, such as `v4 · Draft`, and choose **Commit agent**. The app can only call a committed version. Commit again after every change.
2. Collect these values:

| Name in the app | Where to find it |
|---|---|
| `SARVAM_ORG_ID` | **Settings → Organisation → General**, or the dashboard address |
| `SARVAM_WORKSPACE_ID` | **Settings → Workspace → General**, or the dashboard address |
| `SARVAM_PRE_AGENT_ID` | The agent's **···** menu, **Copy agent ID** |
| `SARVAM_PRE_AGENT_VERSION` | The number of the version you committed: 4 for `v4` |
| `SARVAM_VOICE_API_KEY` | The key list of **Voice Agents** in the dashboard, which is not **Settings → API Key** **[seen]**. Make it in the same workspace as the agent. In `.env` the name `sarvam_voice_key` works too |
| `SARVAM_API_KEY` | **Settings → API Key**. For speech, voice notes and pain in notes. Voice Agents refuse it with "Invalid API key format" **[seen]** |
| `VOICE_HOOK_SECRET` | The value you made in section 6, step 1. Exactly the same in both places |

3. Put them in the site's environment settings on Vercel, and in `.env.local` for a local run. Set `LAB_ENABLED=1` too, and leave `SARVAM_FAKE` empty. Then deploy again, or restart the local server.
4. Open `/app/lab/voice` on the phone. It lists by name anything that is still missing.
5. After T1 has passed, let real calls go live: set `ENGINE_PRE=voice_agent` and `VOICE_ENABLED=1`, and deploy again. Then run T2 on the same page. When the tests are done, set `LAB_ENABLED=0` on the site: `pnpm ready` asks for it. To switch every live call off at once, set `VOICE_ENABLED=0`: people then get the short scripted call.

| Limit | Value |
|---|---|
| One call | 3 minutes |
| One person a day | 40 minutes, so 13 calls |
| At the same moment | 4 calls |
| The whole app in one day | 300 minutes |
| The whole app, until it is changed | 1000 minutes, or `VOICE_BUILD_LIMIT_MINUTES` |

Every live call counts as 3 minutes until `call_ended` reports a shorter length. So that tool must run after every call. A call that got its line but no coach counts as 1 minute.

Over a limit, and while any value from the table above is missing, the scripted call takes over. The screen then says why, and that this call cannot hear the person.

The API docs accept an ID either as a short name or as a UUID. They do not say this for the address that opens a web call **[check]**. If the test says the voice service did not answer, try the other form.

After every new version, change `SARVAM_PRE_AGENT_VERSION` too. Otherwise the app keeps calling the old one.

## 8. From the test page to real calls: what to change, in order

For the agent that has passed T1 and has no tools yet. You need the online address of the app, with `https://`.

**In the dashboard**

1. **Data policy** (section 1): **Voice Agents** is on **1 day**. Do this first, because it does not count for earlier calls.
2. **Settings → Secrets**: add `VOICE_HOOK_SECRET` (section 6, step 1). Keep the value for step 9.
3. **Variables**: `call_token` exists, and its **Include in context** is **off**. It is on for all others. The three output variables exist.
4. **Tools**: add `update_workout`, `report_pain` and `call_ended` from `tools.json` (section 6, step 2). Put your address in the place of `YOUR_DOMAIN`, choose the secret under **Auth**, and delete the pasted `Authorization` line.
5. **Instruction**: replace the whole text with the new `instructions.md`. Check that each variable and each `tool:` name became a chip.
6. **Settings**: **Let callers interrupt** is on, **Max call length** is 3 minutes, and the languages are English, Tamil and Hindi.
7. **Commit agent**, and note the number of the new version.

**On the site**

8. Set `SARVAM_PRE_AGENT_VERSION` to that number.
9. Set `VOICE_HOOK_SECRET` to the value of step 2, `APP_ORIGIN` to the online address, and check that `SARVAM_FAKE` is empty.
10. Set `ENGINE_PRE=voice_agent` and `VOICE_ENABLED=1`, and deploy again.

**Then test**, on a computer with Google Chrome, one call at a time. Each call uses up to 3 of the voice minutes and makes its own sample person.

11. If the invite code of the site is not the local one, set `VOICE_CALLS_INVITE` in your terminal.
12. `pnpm voice:calls https://YOUR_DOMAIN later`: "Can we start one hour later?" must be answered at once, and the new time must be in the app.
13. `pnpm voice:calls https://YOUR_DOMAIN pain`: the knee is saved, and its moves are left out.
14. `pnpm voice:calls https://YOUR_DOMAIN tamil`: the same as step 12 in Tamil mixed with English.
15. In the dashboard, look at the log of one of these calls: `call_ended` must have run. Until it does, every call counts as 3 minutes.

If something is wrong, set `VOICE_ENABLED=0` and deploy again. Everybody then gets the scripted call.

The scripted call also takes over by itself when the service gives no link, does not connect within 10 seconds, or connects and the coach says nothing for 8 seconds.
