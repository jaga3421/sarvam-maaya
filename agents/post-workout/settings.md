# maaya-post-workout: set it up in the Sarvam dashboard

The coach who calls after the workout. This folder is the original and the dashboard holds a copy, as with the first agent. Do it only after the first agent has passed its real calls.

Most steps are the same as in [`agents/pre-workout/settings.md`](../pre-workout/settings.md), which says where everything is and what is still to check. This file names what differs.

- `instructions.md`: the text for the Instructions box.
- `tools.json`: the three tools, with cURL commands to paste.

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
| `call_token` | none |

Turn **Include in context** on for every variable except `call_token`.

### Output variables

| Name | Data type | Values | Extraction prompt |
|---|---|---|---|
| `felt` | Enum | `easy`, `right`, `hard`, `none` | How much effort the person said the workout took. none if they did not say |
| `pain_area` | Enum | `neck`, `shoulder`, `elbow`, `wrist`, `back`, `hip`, `knee`, `ankle`, `other`, `none` | Body part the person said hurts |
| `question` | String | | A question the coach could not answer, in English. Empty if none |

## 4. Greeting and instructions

1. **Greeting:** `Hi {{user_name}}, this is Maaya. How are you after the workout?` The app sends its own greeting for each call: this one after a workout that is logged, and "Is this a good time?" on a day without one or after a workout that pain ended.
2. **Instructions:** paste all of `instructions.md`, and check that every variable and every `tool:` name became a chip.

## 5. Settings

As for the first agent, except:

| Setting | Value |
|---|---|
| Voice | The same as the first agent, so that it is one coach |
| Nudge quiet callers | On. After 8 seconds: `Are you still there?` After 8 more: `Shall I tell you what is next?` Then **Generate translations** |
| Max call length | 4 minutes |

## 6. Tools

Add the three tools from `tools.json` as for the first agent. The addresses and the secret are the same. `call_ended` sends other fields: `felt`, `pain_area` and `question`.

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
| One person a day | 10 minutes for both calls together |

To switch only this call back to the short version, set `ENGINE_POST=scripted`. While a value is missing, over a limit, or when the service does not answer, the short version plays by itself.

## What happens to the words

The page keeps the words of a live call only in memory and sends them once, with the end of the call. The server uses them only when the agent's notes did not come, and never saves or logs them.
