# Game files

In **History and stats**, download your games for the current game and mode on this device. Open a replay’s menu to download just that game. Load older games through history first to sync records from other devices.

Bulk export includes games you played, regardless of search and Saved filters. It excludes watched games and the separate collection of public Lichess copies, which can belong to any username. Solo bot games stay in their original space. Files omit names, IDs, private hands, setup choices and revealed fleets. Dates and moves may still identify a game.

Guests can open a file in the same game’s history or paste chess PGN. Choose a game number to replay it without uploading, saving or changing results. Opening allows 8 MiB and 50,000 games, with up to 262,144 characters and 2,048 moves per game. Split larger archives at game boundaries.

## Formats

Chess uses seven-tag PGN with anonymous players, SAN, result and optional SetUp/FEN. A blank line before the next Event tag separates games. Replay keeps the main line. Bare moves work too. Chess960 games add `[Variant "Chess960"]` and their start position, and castle as O-O or O-O-O. Other variants do not open.

Other games use UTF-8 JSON Lines, one object per line. A reader can use these fields to replay a game with its matching rules.

| Field | Meaning |
| --- | --- |
| `version` | Format version, currently 1 |
| `game` | Rules ID |
| `endedAt` | UTC ISO timestamp or null |
| `result` | `won`, `draw` or `aborted` |
| `winners` | Array of winning side keys |
| `position` | Final public board text |
| `moves` | Ordered objects with a display `label` and optional public `action` string |

Reconstruct moves from the position and actions. Check the resulting position and labels before displaying them. Real-time games carry only the final state and an empty move list.

## Proposed public reads

Design only. Keep access disabled until the existing edge can reject strangers and enforce a global hard cap before any metered work, including retries, logging and cache hits. Regional limits and billing alerts alone cannot guarantee this.

- `GET /v1/players/{handle}` returns only the opted-in handle and display name. Use identical 404s for hidden and absent profiles.
- `GET /v1/players/{handle}/games` returns up to ten anonymous finished games, newest first, with an expiring opaque cursor. Require public visibility and every player’s explicit consent. Exclude restricted accounts and private spaces.
- Require short-lived client certificates issued manually. Block direct origins. Limit each developer across keys to 10 requests per minute and 1,000 per day. Cap all clients together at 100,000 per month. Recheck grants and reserve quotas atomically in existing Postgres. Fail closed on missing checks. Return 429 with Retry-After on exhaustion and revoke scrapers.
- Bound indexed scans, query time, response size and database traffic. Require private caches to revalidate. Check consent and deletion before returning a 304 for an ETag.
- At [Workers](https://developers.cloudflare.com/workers/platform/pricing/) overages ($0.30/M calls and $0.02/M CPU ms), 5 ms costs $0.0000004 including invocation. Add 32 KiB of database traffic at [PlanetScale US East](https://planetscale.com/pricing?region=us-east) $0.06/GB for about $0.00000237 per call or $0.24/month at the cap beyond fixed plans. Verify CPU, wire bytes, capacity and enforcement costs before launch.

Keep [old replays readable](EVOLUTIONARY_ARCHITECTURE.md) when changing rules or codecs.
