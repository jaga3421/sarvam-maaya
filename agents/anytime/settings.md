# maaya-anytime: set it up in the Sarvam dashboard

Maaya for "Call live" in the chat: a person can talk to Maaya at any time. This folder is the original and the dashboard holds a copy, as with the other two agents. **It is in the dashboard as version 1**, made on 29 December 2026 by cloning `maaya-pre-workout`. Until the site knows its ID, the chat has no such button and everything else works as before.

Most steps are the same as in [`agents/pre-workout/settings.md`](../pre-workout/settings.md), which says where everything is and what is still to check. This file names what differs.

- `instructions.md`: the text for the Instructions box.
- `tools.json`: the three tools, with cURL commands to paste.
- `dashboard.json`: which version is live. It is empty until `pnpm prompts anytime 1` writes the first one.

## 1. Before the first call

The data policy (1 day) and the secret `VOICE_HOOK_SECRET` count for the whole workspace, so they are there already. Look once more that **Voice Agents** is on **1 day**.

## 2. Make the agent

In the list of agents, open the **···** menu of `maaya-pre-workout`, choose **Clone** and name it `Maaya-anytime`. The variables, the settings and the three tools with their secret come along.

## 3. Variables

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

Turn **Include in context** on for every variable except `call_token`.

### Output variables

| Name | Data type | Values | Extraction prompt |
|---|---|---|---|
| `decision` | Enum | `confirmed`, `later_today`, `tomorrow`, `skipped`, `none` | The last thing the person agreed about the workout time |
| `feeling` | String | | How the person said they feel, in at most ten English words. Empty if not said |
| `pain_area` | Enum | `neck`, `shoulder`, `elbow`, `wrist`, `back`, `hip`, `knee`, `ankle`, `other`, `none` | Body part the person said hurts |

## 4. Greeting and instructions

1. **Greeting:** `Hi {{user_name}}, this is Maaya, your AI gym buddy. What is on your mind?` The app sends its own greeting for each call: the same one, or one in Tamil or Hindi.
2. **Instructions:** paste all of `instructions.md`, and check that every variable and every `tool:` name became a chip.

## 5. Settings

As for the first agent, except:

| Setting | Value |
|---|---|
| Voice | Simran - AI Companion, as for the first agent, so that she is one person |
| Max call length | 5 minutes |

## 6. Tools

They came with the clone. `call_ended` also sends `decision` and `feeling`, as the first agent does.

## 7. Commit, connect and test

1. **Commit agent**, and note the number of the version. Run `pnpm prompts anytime 1` with that number and commit.
2. On the site, set `SARVAM_ANY_AGENT_ID` and `SARVAM_ANY_AGENT_VERSION`, and deploy again. `VOICE_ENABLED` must be 1. The other values are shared with the other agents. `pnpm ready` says when only one of the two names is there.
3. Test with one real call. Sign in as a sample person, open the chat and tap **Call live**.
   1. Ask what you do today. She answers from the plan.
   2. Ask for one hour later. The new time appears on the screen, and stands on Home after the call.
   3. Hang up. In the dashboard, look at the log of the call: `call_ended` must have run. Until it does, the call counts as 5 minutes.

| Limit | Value |
|---|---|
| One call | 5 minutes |
| One person a day | 5 live calls, and 40 minutes for all calls together |

To take the button away again, remove `SARVAM_ANY_AGENT_ID` and deploy.
