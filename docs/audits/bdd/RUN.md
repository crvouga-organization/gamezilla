# Local verification on 15 December 2026

This updates [repairs](REPAIRS.md). The original audit and its evidence remain a historical snapshot. The local results below apply to the working tree. Reruns replace results for a whole job, with no pass credit for an interrupted run.

## Package jobs

The [job ledger](test-run.tsv) lists every workspace `test`, `test:unit:*`, `test:contract*` and numbered `test:spec:*` script, plus four additional jobs. The ledger records script exit status separately from skipped examples. To check its coverage against the manifests, run `python3 docs/audits/bdd/verify.py --repairs`.

* PASS for all 281 numbered spec partitions. The [model observations](route-results.tsv) cover 47 of 47 routes, including the 43 repaired journeys. The report also matched 397 acceptance cases, 18 cross-context journeys and six controlled quality checks.
* PASS for 317 package jobs on Linux. Two transport disruption cases in the in-memory PubSub suite were skipped. Eight Swift clock tests ran on Linux.
* UNVERIFIED for the Apple application and Swift UI tests. Both require macOS. This run stayed local by request.
* PASS for both POSIX checks, local API health and the Storybook MCP check. Those counts may overlap package results.

## Browser checks

The browser runs use the pinned Chrome for Testing on Linux. This host blocks unprivileged browser sandboxes. A temporary local launcher used `--no-sandbox` for the isolated test browser. No repository launcher or production setting was changed for that constraint.

After the rerun, 51 focused checks passed on a build with two more layout fixes. Joining a space used to move the badge row about ten pixels when Live changed to Current. The updated Join story reproduced the movement on both phone and desktop before the fix. It now checks that a single request changes the badge while the row stays in place. A separate phone measurement showed the first alert moving 40 pixels when a second alert arrived over the command bar. The lower alert now stays put as the second one appears and disappears.

The release journeys run in three partitions with isolated fixture data and a local database. A failing partition remains FAIL even if its scenario assertions pass and only a shared resource budget fails. Focused reruns and diagnostic comparisons do not replace a standard release partition result.

### Storybook results

All 4,749 distinct Chromium cases have a passing observation across two runs. The first run of `storybook:test` with two workers had 4,695 PASS and 54 FAIL. After the fixes and a fresh build, `storybook:test --last-failed` with one worker passed all 54. The original failure IDs, rerun count and case names matched. There was no second full run on the final build.

The fixes keep player labels, clocks, rack controls and game boards within their available space. The offline chess story now supplies the connection state to the shell and verifies a move. The Pong check counts rendered text lines. Light Cycles advances simulation time explicitly once its turn queue is full. The rerun retained the CPU throttling and timing limits. Four Pong and three Sokoban timing failures cleared with one worker. Performance under concurrent load still needs confirmation.

### Release results

The most recent complete runs of `test:release-journeys:0` through `:2` recorded 51 of 51 scenarios passing. The [release ledger](release-run.tsv) identifies every example. Each row below covers one complete job, including browser cleanup. These ran separately while repairs were in progress. Peak trips are the most database round trips in a single request.

| Partition | PASS | FAIL | Requests | Peak sessions | Peak trips | Budget violations | Job |
|---|---:|---:|---:|---:|---:|---:|---|
| 0 | 18 | 0 | 2068 | 5 | 76 | 0 | PASS |
| 1 | 18 | 0 | 3041 | 8 | 79 | 0 | PASS |
| 2 | 15 | 0 | 6522 | 10 | 76 | 0 | PASS |

The previous run recorded 22 scenario failures and 31 over-budget requests, with a peak of 201 trips. The same limits apply to all 11,631 requests here. Each may use up to 80 trips, including retries, with at most 40 during any one hold. The pool allows ten simultaneous sessions, a 15-second wait and 3 ms per round trip.

The local PostgreSQL emulator can abort unrelated writes under serializable isolation. Its test link now queues competing writers while allowing concurrent reads. This changes the local contention model. Scheduled outbox work yields between deliveries and releases unused leases for the next round. Native concurrent writers need separate verification.

Browser checks still require zero cumulative layout shift and frames below 100 ms. Preloading the display font after the opening shell lets it paint sooner. Board mounting and puzzle library updates do less work. Frame times varied under load.

Numberlink verifies the offline solve after reconnecting, then closes the first device before checking the saved attempt on another. An earlier run with the first device left open recorded a Spaces footer and tab shift when the space stopped during cleanup. That concurrent case remains FAIL. These results do not establish stability with both devices left open.

## Scope of the verdict

The package results do not establish deployment readiness. [Required server comparisons](server-gaps.tsv) remain open. [Owner review](SERVER_REVIEW.md) separates local controls from missing server evidence. No production traffic, live objective window or release-engineering attestation was used. The rotating nightly stacks, the alternate full browser mode (`test:max`), random fuzz campaigns, coverage and mutation runs are separate from this local suite and were not run.
