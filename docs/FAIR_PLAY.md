# Fair play: finding players who use an engine

This is how the app finds rated matches in which a person may have had help from a computer. Serious players leave when that goes unnoticed. They also leave when honest people are accused. So every number here only decides **what a person looks at first**. Nothing acts on a player by itself.

Forged results, clocks and moves are a different problem and are not covered here.

## What exists today

| Part | Where it runs | What it does |
| --- | --- | --- |
| [Thinking times](../product/play/game-matchmaking-shared/src/rate-finished-game.ts) | Server, when a rated match ends | Stores four small numbers a side |
| [Report button](../product/play/game-matchmaking-client/src/report-opponent-view.tsx) | Finished match | Adds one row to the review list |
| [Review list](../product/play/fair-play-server/src/fair-play-queue.ts) | A script a moderator starts | Lists people, with the matches to open |
| [Engine agreement](../product/play/game-analysis-shared/src/engine-agreement.ts) | Tests and a script only | Says how close a person's moves are to an engine, for their rating |

There is no moderator screen, no automatic check and no punishment.

## Who is believed

| Evidence | Use |
| --- | --- |
| What the server recorded: moves, clocks, ratings | Counts |
| A result from a player's own device about that player | Ignored. They control it. |
| A result from the opponent's device | May raise the place in the list, later. Never proof: the opponent may dislike the player or run changed software. Nothing collects it today. |
| A report | Raises the place in the list. Several reports from one person count once. |

## Signals

### Thinking times

A person answers a forced recapture at once and thinks long about a hard choice. Somebody who types each position into another program takes about as long for both.

For each side of a finished rated match with a running clock, the server stores the number of measured turns, their median, their quartile spread `(Q3 − Q1) / (Q3 + Q1)` and the share answered within 1.5 seconds. It leaves out the first five rounds and turns in time trouble (below 20 seconds or 15% of the starting time). It stores nothing below 15 measured turns, for daily and casual matches, or when a seat changed hands.

A match is **evenly timed** when the median is at least 2 seconds, the spread at most 0.25 and at most 5% of the turns were quick. The numbers are stored, not the verdict, so the limits can change without touching old rows.

The limits come from chess. For other games the numbers are stored, and nobody has checked yet what is normal there. Treat them with more doubt.

### Engine agreement

The engine reads each position twice, for its best and its second-best move. Then:

1. Leave out the opening, known theory, forced moves, and positions that are already won or lost (a winning chance below 10% or above 90%). Below 15 remaining choices there is no score.
2. For each choice, a model says how often an honest person **of that rating** plays the engine's move, and how much winning chance they lose, given how much better the best move was than the second.
3. Compare the person with that. Both differences count in standard deviations and are joined into one number, `standsOut`. 0 is typical.
4. Add up the latest 20 matches: `Σ standsOut / √matches`. Below five matches there is no answer. From **4** on, a person should look.

Following published work on [chess ratings from move quality](https://centaur.reading.ac.uk/19778/1/Intrinsic_Rating.pdf), it compares with people of the same rating and never uses a fixed share such as "70% engine moves". Easy positions produce that share in honest matches.

A single match never puts anybody on the list, whatever its score.

## What was measured

These numbers come from tests that run with every change: [engine agreement](../product/games/chess/chess-fair-play-shared/tests/engine-agreement.test.ts) and [thinking times](../product/play/game-session-server/tests/thinking-times-honest.test.ts). The honest matches are from the public-domain (CC0) [Lichess game database](https://database.lichess.org/), without names, in the `tests/fixtures` folder beside each test. The computers are the app's own levels, playing each other from openings of those matches. The model learned from 360 other matches.

**Engine agreement, five matches together, line at 4:**

| Who played | Listed | Highest or average score |
| --- | --- | --- |
| Honest people, rated 1000 to 2800 | **0 of 115** | highest 2.2, average −0.3 |
| Honest people, all rated 2200 or more | 0 of 40 | highest below 2 |
| The same 115 with a rating 400 points too low | 0 of 115 | highest 2.9 |
| Hard computer | 7 of 7 | average 9.8 |
| A deeper search than any level, 24,000 positions a move | 3 of 3 | average 8.1 |
| Medium computer, which errs on purpose | 2 of 4; with ten matches 2 of 2 | average 4.2 |
| Easy computer | 0 of 2 | far below 0, unlike any engine |
| The 115 people, every second real choice replaced by the engine's | 114 | average 6.0 |
| … every third | 50 | average 3.9 |
| … every fourth | 16 | average 2.9 |

**Even thinking times, one match:** 1 of 991 honest player-matches was evenly timed (0.1%). In a larger run outside the tests it was 34 of 9,517 (0.36%). A simulated relay that takes 6 ± 1.5 seconds for every move was found in 398 of 400 matches, one with 7 ± 2.5 seconds in 257, and one with 7 ± 5 seconds in 2. Three such matches of the latest 20 put a person on the list.

What these numbers don't show:

- **Zero of 115 is not zero.** The real share could be up to about 2.6% (95% confidence). That is why a person decides.
- The sample had 141 people. 26 of them got no answer, because one of their five matches had fewer than 15 real choices.
- Nobody was measured over 20 matches. A person who always plays a little closer to the engine than their rating says moves towards the line as matches add up. Measure that before anybody acts on a listed person.
- The computers share the engine that judges them, only with other budgets. An outside engine will score lower.
- The replaced choices are simulated. A real cheater picks the moment.
- The ratings are Lichess ratings. Ours have fewer players behind them and may run higher or lower.
- A few people in the honest sample may have cheated. That would make the model a little too lenient.
- The weak computer that takes half its moves from the hard one gave no answer: 19 of its 20 matches were decided before 15 real choices.

## The way to a decision

1. **Listed.** Somebody reported the person, or at least 3 of their latest 20 measured matches were evenly timed. Only the last 90 days count. The most widely reported come first.
2. **Checked.** A moderator runs the engine agreement on the person's latest rated matches and opens the matches. They look for moves that are hard to find by a person, played without the thinking they need.
3. **Decided by a person.** Never on one signal alone, never on one match, and never by somebody who played or reported the match. Two moderators must agree before anything happens to an account.
4. **Told.** Only then does the player learn of it: which matches, what kind of evidence, what follows and how to appeal.
5. **Appealed.** A moderator who had no part in the decision looks again. The player may add context, such as a new account of a strong player. If the appeal succeeds, everything is undone, and the case goes into the honest sample below, because it shows what the numbers get wrong.

**What a listed player sees: nothing.** They keep playing, pairing and gaining rating as before. The person who reported them is told only that a person will look. Neither device ever receives a report or a measurement.

Steps 3 to 5 need a place to record decisions. That doesn't exist yet. Build it before anybody acts on a listed player.

The admin dashboard has a list of reports about profiles, spaces and puzzles. Fair play reports don't go there, because three open reports in that list stop a person from contacting others, before anybody has looked. It also shows neither matches nor measurements.

## Reports

Everybody seated in a finished matched game can report an opponent, also in a casual one. An aborted match has nothing to report. A person can send 10 reports in 24 hours. Reporting the same opponent twice for one match changes nothing. There is no text field: free text invites abuse and personal data, and a moderator needs the match, not an opinion.

## Commands

```sh
# The review list. DATABASE_URL comes from the secrets runner. It only reads.
bun run --cwd product/play/fair-play-server fair-play:queue

# One player's matches from a PGN file with ratings
bun run --cwd product/games/chess/chess-fair-play-shared score:agreement matches.pgn "Player name"

# Measure again: after any change to the engine, the 3,000 positions or the rules above
cd product/games/chess/chess-fair-play-shared
bun run measure:agreement sample games.pgn sample.json
bun run measure:agreement judge sample.json judged.jsonl 0/4   # and 1/4, 2/4, 3/4 at the same time
bun run measure:agreement fit judged.jsonl                     # prints the model, writes the fixture
bun run measure:agreement clocks sample.json                   # prints the fixture of thinking times
```

To save space, the fixture holds only real choices, four characters each in base 36: the winning chance lost in thousandths (`zz` for the engine's own move) and the lead of the best move over the second. `clocks` writes two characters a turn, in seconds.

## Where it should run, and what it costs

Prices are the public ones of [Cloudflare Workers](https://developers.cloudflare.com/workers/platform/pricing/) and [Cloudflare Containers](https://developers.cloudflare.com/containers/platform/pricing/), read on 2026-12-31, and the storage price in the [cost model](../product/infrastructure/infra-cost-shared/src/infra-cost-model.ts).

| Work | Place | Cost |
| --- | --- | --- |
| Thinking times | The transaction that saves the result | No request. One `INSERT` for a rated match with something to measure, and one `SELECT` when the match was not decided in a room. Two rows, about 1 KB on disk, so about $0.13 a month for every million matches kept. |
| A report | One saved change | At most ten a person a day |
| Engine agreement, 3,000 positions a reading | A scheduled job, **only for listed people** | About 2.4 processor seconds a match, so about $0.00005. The latest 20 matches of a person cost about $0.001. |
| The same for every rated match | Not planned | About $48 for a million matches, mostly spent on people nobody doubts |
| A stronger outside engine for the final check | A container started by hand or by the job | Estimate, not measured: one second a reading and 160 readings a match cost about $0.003 |

**Decision:** engine agreement runs in a scheduled server job over listed people, outside of any player's request. Players never wait for it, and its cost follows the number of doubts, not the number of matches. The job needs no new store: the list, the moves and the ratings are in Postgres.

The same function also runs on a device. It is a generator, so a worker can do it in slices, and it takes the app's own evaluations. It is a second pass: the review a device makes after a match reads 24,000 positions once a move and doesn't ask for the second-best move. A device's result would only be a hint, so nothing sends one today.

A strong open-source engine such as Stockfish is under the GPL. Run it unchanged as its own program in the container and exchange text with it. Don't link it into the app. It needs its own model, because the numbers above belong to one engine with one budget.

## What it can't catch

- **A little help.** One or two engine moves at the right moment win a match and leave no trace in these numbers.
- **A careful cheater.** Varied thinking times pass the timing rule. A relay that drifts between 3 and 12 seconds passes most of the time.
- **Bullet**, where nobody has the time to ask an engine and everybody has even times.
- **Another engine's taste.** The app's engine is weaker than the ones cheaters use. They agree on clear moves and differ on close ones, so scores of real cheaters will be lower than the ones measured here. No outside engine was tested.
- **The difference between help and a wrong rating.** A strong player with a new account, or one who improves fast, plays better than their rating. With this engine 400 points move the score by about 0.6, with a stronger engine it will be more. Check the age and the path of the rating first.
- **Help from a person**, and somebody else playing on the account.
- **Other games.** Engine agreement exists for chess only.

## What is kept, and personal data

The new tables hold match ids, account ids, sides and the numbers above. There is nothing about devices, addresses or locations.

- Measurements and reports stay on the server. No list, no device and no other player receives them.
- Deleting an account removes its id from every measurement and from every report by or about it.
- The personal-data export lists the reports a person sent. It leaves out reports about them, because these would name the reporter, and the measurements, because these would show how to avoid the rule.

## Open decisions for the owner

- Who may see the list, and who decides. The script needs database access today.
- Whether the export may leave out the measurements. Get legal advice before the first decision about a player rests on them.
- How long to keep both tables. The list uses 90 days. Nothing deletes older rows yet.

## Next, in this order

1. A place to record decisions and appeals, in the admin dashboard next to the other reports, with two moderators for every decision.
2. Engine agreement in a scheduled job for listed people only.
3. Thinking time next to difficulty: the engine's gap says which moves were hard. Long thought on easy moves and short thought on hard ones says more than evenness alone.
4. A stronger outside engine for the final check, as a separate program.
5. Limits for each game, from its own honest matches.
