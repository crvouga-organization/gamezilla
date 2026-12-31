# Making bugs findable

A bug reaches a person when exploration cannot reach it, meets it too rarely or sees it without calling it wrong. Close all three gaps. Commands and findings: [testing guide](EXPLORATORY_AND_REGRESSION_TESTING.md).

## When a bug escaped

1. **Plant it** in the package's `*-defects.ts`: a changed part, or an [edit of the source](../platform/system/browser-model-harness/src/edited-source.ts) in the simulated script.
2. **Play it by hand.** If nothing fails, a rule is missing or excuses it. Check that first.
3. **Measure it.** Count scenarios until the search finds it, with several seeds.
4. **Map it.** Vary work, fault, moment and pace one at a time, then start closer, aim or list everything.
5. **Fix the cause**, keep the planted bug and look for its siblings.

## Explore less

**Remove the possibility.** Prefer one safe shape to many risky call sites.

- Work that fails once repeats itself: [until-it-works](../platform/std/async-shared/src/until-it-works.ts), `createArrival` for parts of the screen.
- Effects run for changed values, not for changed identities: [steady](../platform/std/clock-client/src/steady.ts). Lint rejects plain effects and signals that reset. Compute conditional props in the component, never in effects.
- Files arrive before the module loader sees them: [arriving-files](../platform/std/async-shared/src/arriving-files.ts). In Chromium 149 a lost `import()` stays lost.
- One message says one whole thing. A closing tab's goodbye names what it had begun, so the next tab repeats the rest.
- Only `throw explained(…)` shows a reason. Any other failure is marked `data-unexplained`.
- Waiting for a person is not a failure. Use `whilePersonDecides` and `allowDeparture`: [mutation-lifecycle](../platform/ui/ui-client/src/mutation-lifecycle.ts).
- [oldest-browsers](../apps/stack/tests/oldest-browsers.test.ts) checks the shipped app against the oldest supported browsers.

**Start where bugs live.** Begin with loaded tabs, friends in a space or a game under way.

**Aim.** Weight work beside others, commands never tried and faults that still wait. Strike amid letters: a tab closes, freezes or dies after the nth message, above all around the messages that begin or commit a change. Close or kill all other tabs at once.

**List small worlds completely.** When a bug needs one exact combination, random search is a lottery. A [sweep](../platform/testing/exploratory-testing-shared/src/exploratory-suite.ts) plays every listed scenario. [Strikes](../platform/sql/browser-database-scenarios-harness/src/strikes.ts) combines each kind of save with each way to lose a tab, at every letter and pace: 38,000 scenarios, every night. Draw what you do not list, such as the browser, independently for each case.

## Inject everything

| Parameter | Where |
|---|---|
| Start time, time zone | `startsAt`, `zone` of a scenario |
| Waits | `elapse`. Sweeps try deadlines ±1 ms |
| Speed of messages, locks, storage and starts | [pace](../platform/system/browser-model-harness/src/pace.ts). `uneven` varies each one and keeps the order of a channel |
| Display rate, phase and late frames | [realtimeDevice](../product/play/game-session-harness/src/simulation-room-presentation.ts), [harness-frames](../platform/std/clock-shared/src/harness-frames.ts) |
| App in the background, phone asleep | `putAppAway`, `phoneFallsAsleep` of every journey, [page](../platform/std/clock-shared/src/simulated-page.ts) |
| Lost, slow or missing parts of the app | [app-parts](../product/developer-tools/test-world-harness/src/app-parts.ts), input `files`, fault `filesGetLost` |
| Rooms | [room-module-changes](../product/play/game-session-harness/src/room-module-changes.ts) |
| Content | [starting-content](../product/app-shell/product-server-harness/src/starting-content.ts) fills the tables commands and questions read |

Rules for a good injection:

- Let every asynchronous step last different times. A race stays hidden while all steps take 1 ms.
- Never fix a phase. A key pressed only right after a frame hides half the bugs.
- Watch the fault. It counts as tried once it struck and ordinary work followed.
- Check that the simulated path is in use.
- A lever nobody pulls and a setting nobody reads inject nothing.
- Measure with `session.scheduler.clock`. Devices only see whole milliseconds.

## Write rules that can fail

- `everyRuleCanFail` rejects a rule without a planted bug that breaks it.
- Count how often what a rule compares has changed. In `apps/everybody` only 4 in 1,000 open answers had. [changesWhatIsShown](../product/app-shell/app-scenarios-harness/src/aimed-changes.ts) tries commands on a copy of the server and gives the one that changes the screen.
- Ask what must go on, too. `arcade.play-goes-on` finds a ball that never reaches a player.
- Say what a person notices. Excuse only what the contract allows. A broad excuse hides the bug.
- Judge calm devices strictly. Twenty seconds after the last trouble nothing may still fail, load or disagree.
- `code.nothing-fails-unseen` watches every scenario and feature: uncaught errors, rejected promises, failed assertions, warnings of libraries, effects that restart for nothing.

The [walk through the whole app](../product/journeys/wander-scenarios-harness/src/wander-invariants.ts) taps whatever is on the screen and asks:

| Rule | Broken when |
|---|---|
| `app.taps-are-answered` | A control can be tapped and does nothing people notice |
| `app.text-is-readable` | A screen shows a missing value, a failed calculation or an object of the code |
| `app.failures-are-explained` | A failure on a calm device gives no reason |
| `app.leaves-without-being-asked` | The app itself opens another page and the browser asks whether to leave |
| `app.loading-ends` | A screen keeps loading although the connection works again |
| `app.trying-again-helps` | All works again, the person tries again and still gets nothing |
| `accounts.server-knows-who-is-here` | Device and server disagree about the person |

## Keep the simulation honest

A kind simulation hides bugs. Compare timing, order and lifecycle with real browsers and write the measured fact next to the model.

- Messages of one sender arrive in order. Those of two senders overtake each other.
- Keep two of everything a rule tells apart.
- A closing tab may deliver only its first message (Firefox).
- A hidden page keeps timers on whole seconds. A frozen one keeps its locks (Chromium).
- Frame callbacks start late and workers rest. Pong looked smooth only while the simulated display was perfect.
- Times from the database are text, as the production driver hands them out.
- A person sees a page after it was drawn. Whole-app tests draw what waits before they look or act. Only `inAHurry` strikes earlier.
- A replay repeats the recorded run exactly. Keep what an app remembers in `perStart` ([fresh-start](../platform/std/cache-shared/src/fresh-start.ts)), so that every world begins fresh, and take timers and frames from the device, never from the real page.
- On a first visit the app listens through [a stand-in](../product/app-shell/app-root-client/src/deferred-sync-engine.ts). Play that start too.
- Known gap: rooms hear at once that somebody left, so races between leaving and rejoining stay hidden. `spaces/a-rejoined-tab-is-taken-for-another-device` is planted and not found yet.
- Several tasks can share one instant: [finishThisInstant](../product/developer-tools/test-world-harness/src/same-instant.ts).

## Prove it stays findable

- Say in `sources` which screens a target plays. Nobody searches a bug planted elsewhere.
- Planted bugs run nightly in `test:contract:<n>`. Give a rare one a listed sweep or a better aim.
- A sweep, `sweepSuite`, plays the correct product: on every pull request in `test`, or nightly in `test:contract:<n>` when it takes minutes. `sweptDefectSuite` finds its planted bugs with the same list.
- One case is active per rule and target. A newer case for the same claim replaces the older one.
- After tuning a search, play the correct system with new seeds. A finding there is a false alarm or a bug.
- `scenario record <group>` after adding a command, fault or rule. Coverage may only grow.
