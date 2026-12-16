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

The latest standard runs of `test:release-journeys:0` through `:2` recorded 29 of 51 scenarios passing. The [release ledger](release-run.tsv) gives the first reported failure for each affected example. Counts below refer to the local release build, independent of the model and acceptance counts. The request limit is 80 statements and the hold limit is 40.

| Partition | PASS | FAIL | Requests over 80 | Highest violation | Job |
|---|---:|---:|---:|---:|---|
| 0 | 15 | 3 | 6 | 147 | FAIL |
| 1 | 8 | 10 | 16 | 201 | FAIL |
| 2 | 6 | 9 | 9 | 147 | FAIL |

The 22 failures break down by first reported cause. Sixteen cases had a frame of 103–161 ms. Five had layout shifts in the space membership list, the game result, or the puzzle library as packs loaded. One Numberlink authoring case timed out waiting 20 seconds for “Playtest solved”. The screen reopening sweep passed. Across the three jobs, 31 requests exceeded the database limit. These request counts can overlap failing scenarios. The final partition was restarted after SIGTERM. Only the complete run is counted.

The browser checks require zero cumulative layout shift and frames shorter than 100 ms. Keep both limits. Pinning the runner to two available cores helped with contention on this host. A failed frame still counts, including failures during cleanup. Investigate mounting a game board, worker messages and forced layout on a dedicated runner before attributing slow frames to hardware alone.

Database traces showed repeated transaction conflicts during overlapping writes. The local PostgreSQL emulator can report serialization failures even for unrelated writers. A diagnostic run of four scenarios with native PostgreSQL 18 reduced the conflicts. After combining two matchmaking reads, that comparison stayed within 79 statements per request. It used the same latency and limits, but a different database, and it still had browser failures. Recheck the full workload on both engines before changing the request path. Keep the isolation level and count all retry work.

## Scope of the verdict

The package results do not establish deployment readiness. [Required server comparisons](server-gaps.tsv) remain open. [Owner review](SERVER_REVIEW.md) separates local controls from missing server evidence. No production traffic, live objective window or release-engineering attestation was used. The rotating nightly stacks, the alternate full browser mode (`test:max`), random fuzz campaigns, coverage and mutation runs are separate from this local suite and were not run.
