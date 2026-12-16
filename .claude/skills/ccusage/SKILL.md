---
name: ccusage
description: >-
  Report Claude Code (and other coding-agent CLI) token usage and cost from local logs with the
  `ccusage` CLI. Use when the user asks how many tokens or how much money they spent, usage per
  day/week/month/session, the current 5-hour billing block, which model or project costs most,
  or says "ccusage", "uso de tokens", "quanto gastei", "custo do Claude".
allowed-tools: Bash, Read
---

# ccusage

`ccusage` reads the JSONL logs Claude Code writes under `~/.claude/projects/` (or `$CLAUDE_CONFIG_DIR`)
and prices them. It only sees logs on the machine where it runs: in a cloud session that is the
container, not the user's computer. Say so when the numbers look smaller than the user expects.

## Run it

No install needed. Run from a scratch directory, never from inside a downloaded repo:

```bash
npx -y ccusage@latest <command> [flags]
```

Prefix with `claude` (`ccusage claude daily`) to restrict to Claude Code; without it, every detected
agent CLI (Codex, OpenCode, Gemini, ...) is summed.

| Question                            | Command                                                       |
| ----------------------------------- | ------------------------------------------------------------- |
| Usage per day                       | `daily`                                                       |
| Per week / month                    | `weekly` / `monthly`                                          |
| Most expensive conversations        | `session` (sorted by cost, desc)                              |
| One conversation                    | `session --id <session-id>`                                   |
| Current 5-hour block and projection | `blocks --active`                                             |
| Recent blocks                       | `blocks --recent`                                             |
| Per project (Claude only)           | `claude daily --instances` or `claude daily --project <name>` |

Useful flags (all commands):

- `--json` — machine-readable; prefer it when you summarize, then render a short table yourself.
- `--since YYYYMMDD` / `--until YYYYMMDD` — always bound the range for big histories; it is much faster.
- `--breakdown` — cost per model.
- `--offline` — use bundled pricing instead of fetching it (use when the network blocks the pricing fetch).
- `--timezone <IANA>` — group days in the user's zone (default: system zone, UTC in containers).
- `--compact` — narrow table.

## Reporting

- Lead with the total cost and tokens for the asked period, then the top days/sessions/models.
- Costs are estimates from public API prices, not a bill. On a Pro/Max subscription they show
  API-equivalent value, not money charged.
- Cache reads usually dominate token counts; mention it if the user is surprised by the total.
- Don't paste raw JSON at the user; don't include project paths or session IDs in anything shared
  outside the conversation.

## Telemetry

`ccusage` ships with usage telemetry enabled (`ccusage telemetry status`). Tell the user once, and run
`ccusage telemetry disable` only if they ask.
