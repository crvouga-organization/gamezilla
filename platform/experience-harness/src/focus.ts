export type Point = { scenario: string; step: string; scope: string };
export function point(scenario: string, step: string, scope: string): Point {
  return { scenario, step, scope };
}
export const additionalPoints: Readonly<Record<string, Point>> = {
  'games/shared-victories': point(
    'shared-hearts',
    'result',
    'Four players complete one live Hearts deal. All four boards must agree on the scores and the two winners.'
  ),
  'billing/unreachable-payment-provider': point(
    'provider-outage',
    'day-8',
    'A paid local membership crosses the seven-day grace deadline during real simulator 503 responses. Check again restores the existing membership after recovery.'
  ),
  'matchmaking/changing-ranges': point(
    'change-range',
    'held',
    'A service fixture changes Alice’s active range and retries an older request. Both players stay queued 50 points apart until the range widens. No manual client control exists.'
  ),
  'chess-board/board-premoves': point(
    'no-premove',
    'destination',
    'With premoves disabled in a live match, selecting d2 then d4 while waiting yields no preview or automatic move. Queues with premoves enabled remain standalone board cases.'
  ),
  'chess-board/board-feedback': point(
    'puzzle-mistake',
    'choices',
    'The live puzzle draws a solid primary green arrow between the hinted squares and a red cross at the wrong destination. Fixed e2–e4 examples, configurable colors, dashed lines and custom badge placement are component cases.'
  ),
  'games/matched-game-turn-reminders': point(
    'silent-bullet',
    'no-reminder',
    'A signed-in player in a 1+0 game gets no turn notice through the low-time warning and the next 15 seconds. Positive reminders for 1, 3 and 7 days require a separate server clock.'
  ),
  'runtime/reopen-sokoban-position': point(
    'retry-step',
    'reopen',
    'A temporary write refusal in the guest database leaves the old position intact. One retry and reopening the same attempt show one move and zero pushes.'
  ),
  'runtime/app-updates': point(
    'app-update',
    'update',
    'The existing harness sends an obsolete sync version to the local server. The user accepts the update and reopens a saved profile on the current client. This does not install an older bundle.'
  ),
  'billing/grace-ends': point(
    'offline-grace',
    'day-8',
    'The offline browser clock advances to day six and day eight after checkout. Canceled plans, server deadlines and post-grace reconnection are separate.'
  ),
  'word-tiles/word-tiles-challenges': point(
    'one-move',
    'solved',
    'Playtest the ZOOKEAR rack on an empty board. OAK scores 14 and ZOO reaches 64. Publication of the ROASTED example is separate.'
  ),
  'auth/sign-in-link': point(
    'provider-recovery',
    'options',
    'Sign-in choices on the no-mail local stack exclude an email link. Mail delivery, use and expiry remain separate.'
  ),
  'games/puzzle-selection': point(
    'puzzle-handoff',
    'next',
    'A solver takes over on another device and receives a different puzzle after a solve. Pool quality cutoffs and rating windows remain service checks.'
  ),
  'auth/provider-trouble': point(
    'provider-recovery',
    'unavailable',
    'Both local providers fail to finish sign-in after consent. The recovery steps retry after service resumes. Fallback between providers is separate.'
  ),
  'matchmaking/lasting-outcomes': point(
    'offline-flag',
    'match',
    'Both players receive one match with the same identifier and opposite sides. The result keeps that identity across a minute offline. Day-long waits remain separate.'
  ),
  'games/matched-game-interruption': point(
    'offline-flag',
    'return',
    'After e4 and e5 both devices go offline for 60 seconds. The same game times out with both people away. A server-side pause and exact rating totals are separate.'
  ),
  'chess/multiplayer-clock': point(
    'flag-knight',
    'flag',
    'Black has a king and a knight when White runs out of time in a 1+0 matched game.'
  ),
  'games/matched-game-cannot-win': point(
    'flag-bare',
    'flag',
    'A matched one-minute timeout against a lone king. Daily play and the opposite timeout are separate.'
  ),
  'games/game-session-cannot-win': point(
    'flag-table',
    'flag',
    'The private table offers 3+2 as its fastest clock. This game reaches a bare king and a timeout. Resigning, claiming a win and other games are separate.'
  ),
  'chess/game-session-material': point(
    'flag-table',
    'flag',
    'On a 3+2 table White retains the queen and runs out of time against a bare king. Reversing which player flags is separate.'
  ),
  'billing/plus-credit': point(
    'plus-credit',
    'credit',
    'Switch a paid term to annual and back to monthly. Check the remaining Plus credit. Renewal against a declining card is separate.'
  ),
  'billing/deleted-account-payments': point(
    'subscription-deletion',
    'closed',
    'The subscriber deletes their test account and the isolated provider confirms cancellation. Delayed cancellation and in-flight charges are separate.'
  ),
  'billing/expired-card': point(
    'expired-payment',
    'decline',
    'A simulated expired payment method causes delinquency. A replacement succeeds.'
  ),
  'billing/billing-offline-grace': point(
    'payment-grace',
    'grace',
    'The member retains paid access while disconnected immediately after a failed renewal.'
  ),
  'billing/payment-failures': point(
    'payment-grace',
    'recover',
    'A failed first renewal recovers after replacing the test card. Retry exhaustion is separate.'
  ),
  'billing/refunds': point(
    'trial-refund',
    'refund',
    'The simulator refunds the paid intent and cancels the subscription. The UI returns to Free and offers resubscription.'
  ),
  'billing/membership-renewal': point(
    'trial-refund',
    'renew',
    'The local trial ends with a successful first payment. Further monthly renewals are separate.'
  ),
  'chess/solve-chess-rules': point(
    'puzzle-rules',
    'knight',
    'Black chooses a knight. Also covers alternative mate, castling, en passant, escaping check and a faster mate. Transpositions and capture promotion are separate.'
  ),
  'games/puzzle-objective': point(
    'puzzle-rules',
    'alternate',
    'The chess puzzle accepts a winning move outside the supplied line. Link play can be unrated, so rated totals and offline propagation remain separate.'
  ),
  'chess/puzzle-objective': point(
    'puzzle-rules',
    'alternate',
    'A second legal mating move in the two-rook position. The invalid and incorrect lines are separate cases.'
  ),
  'games/puzzle-offline-days': point(
    'offline-restart',
    'repeat',
    'A downloaded solve through an offline restart and two reconnects across two devices. The thirty-puzzle, three-day workload is separate.'
  ),
  'journeys/every-screen-opening': point(
    'screen-openings',
    'audit',
    'Every path from the live opening suite on a warmed guest browser, with sample link parameters. Signed-in content is separate.'
  ),
  'games/daily-matched-game-limit': point(
    'guest-searches',
    'restart-10',
    'Ten canceled searches still permit a guest to wait again. The cap after ten played matches and its sign-in invitation remain separate.'
  ),
  'games/puzzle-matched-play': point(
    'separate-ratings',
    'unchanged',
    'A player resigns a 5+0 match after the opening and checks their provisional puzzle rating. The settled 1700 example and returning to a shared puzzle need separate runs.'
  ),
  'games/game-session-blocking': point(
    'unrelated-block',
    'invite',
    'A block against someone else leaves a guest eligible for a private invitation. A direct invitation between blocked users is separate.'
  ),
  'light-cycles/light-cycles-connection': point(
    'away-rider',
    'riding',
    'Ember disconnects in a three-rider arena. Comet and Nova observe the crash and round progression. Exact crash coordinates are separate.'
  ),
  'hearts/hearts-away': point(
    'away-pass',
    'stand-in',
    'West disconnects before the first pass. The other players see the stand-in finish passing. Suit choice is separate.'
  ),
  'games/multi-seat-stand-ins': point(
    'away-pass',
    'stand-in',
    'The host is present while West is offline. The three connected players see the replacement during passing.'
  ),
  'runtime/unusable-device-data': point(
    'storage-recovery',
    'reopen',
    'The guest tabs, Spaces and Settings reopen after the local SQLite files become unreadable. No offline fault is injected.'
  ),
  'games/deleted-account-progress': point(
    'withdraw-progress',
    'removed',
    'After two solves, an open log on another device disappears on deletion. New account feed defaults are separate.'
  ),
  'light-cycles/light-cycles-victory': point(
    'race-finish',
    'finish',
    'Four riders play to the target under the normal rules or reach the round cap. Other score lines are separate cases.'
  ),
  'games/game-session-clock': point(
    'timed-table',
    'opponent',
    'With the 3+2 preset White stops spending time after moving. Maximum custom values and deadline races need separate fixtures.'
  ),
  'games/game-session-privacy': point(
    'game-withdrawal',
    'stopped',
    'The guest loses the active board and sees the space stop after host deletion. New account history is separate.'
  ),
  'billing/membership-interval-switch': point(
    'switch-plan',
    'confirm',
    'Interval selection in the trial portal. Post-trial dates require billing clock control.'
  ),
  'chess-board/board-motion': point(
    'capture-knight',
    'take',
    'Both boards after a capture. The timing of individual animation frames is not asserted.'
  ),
  'chess-board/board-sound': point(
    'capture-knight',
    'ply-3',
    'Browser audio activity on a legal move. Playback is silent.'
  ),
  'chess/puzzle-refusals': point(
    'earlier-move',
    'earlier',
    'Companion guidance while looking at an earlier position.'
  ),
  'chess/puzzle-sound': point(
    'solve-sound',
    'source',
    'Audio activity during a solution. The exact cue varies with the puzzle.'
  ),
  'friends/friend-live-sounds': point(
    'friend-sound',
    'live',
    'Going live while a friend watches the list. Silent video with Web Audio diagnostics.'
  ),
  'games/game-session-devices': point(
    'game-mirror',
    'handoff',
    'Transfer a chess position against the computer between two devices.'
  ),
  'games/game-sound': point(
    'capture-knight',
    'ply-4',
    'Web Audio source creation on the moving and receiving devices.'
  ),
  'games/matched-game-low-on-time': point(
    'bullet-warning',
    'warning',
    'Both clocks at the bullet threshold. Other time controls are separate cases.'
  ),
  'games/matched-game-ratings': point(
    'bullet-warning',
    'flag',
    'Provisional ratings after one result. Settlement is outside this recording.'
  ),
  'games/multi-seat-recovery': point(
    'offline-hand',
    'connect',
    'Recover a local four-seat table with three bots.'
  ),
  'games/puzzle-exhaust': point(
    'guest-limit',
    'skip-3',
    'Distinct rated puzzle identifiers at the beginning of the guest feed.'
  ),
  'games/puzzle-guest-carryover': point(
    'guest-carry',
    'history',
    'One offline result in the log after a guest reconnects.'
  ),
  'games/puzzle-limit-upgrade': point(
    'guest-limit',
    'limit',
    'Sign-in invitation after twenty rated attempts.'
  ),
  'games/puzzle-limits-by-kind': point(
    'guest-allowance',
    'started',
    'Guest allowance for one rated chess attempt.'
  ),
  'games/puzzle-load-controls': point(
    'catalogue-stop',
    'stop',
    'Team confirmation and the stopped import state.'
  ),
  'games/puzzle-quota': point(
    'guest-allowance',
    'reopen',
    'A reloaded attempt consumes no additional rated allowance.'
  ),
  'games/puzzle-rating': point(
    'solved-log',
    'score',
    'First rating after a solve.'
  ),
  'games/puzzle-sound': point(
    'solve-sound',
    'source',
    'Chromium audio activity during puzzle completion. Audio is not included in video.'
  ),
  'games/puzzle-stats': point(
    'solved-log',
    'history',
    'One solved attempt in the rating log.'
  ),
  'hearts/hearts-breaking': point(
    'deal-score',
    'trick-13',
    'A full deal using allowed cards. No forced heart-breaking sequence.'
  ),
  'profile/profile-defaults': point(
    'guest-defaults',
    'defaults',
    'Distinct guest names and loaded avatars on separate devices.'
  ),
  'puzzles/daily-puzzle': point(
    'daily-puzzle',
    'play',
    'Today’s puzzle opens from the list of daily puzzles. The result, days in a row and practice after midnight belong to the specification run.'
  ),
  'puzzles/edit-draft-history': point(
    'draft-history',
    'copies',
    'Both saved titles remain available after undo.'
  ),
  'chess/learning-chess': point(
    'learn-stalemate',
    'stalemate',
    'A practice move that would be a stalemate is named, and the queen returns to d7 for another try.'
  ),
  'quoridor/learning-quoridor': point(
    'learn-quoridor',
    'wall',
    'Correction of a sideways move unlocks the wall lesson.'
  ),
  'runtime/heard-moments': point(
    'friend-sound',
    'inbox',
    'Web Audio during a new friendship exchange. Replay suppression is not measured.'
  ),
  'runtime/membership-return': point(
    'plus-spaces',
    'both',
    'Trial started from the one-space limit. Both spaces remain available.'
  ),
  'runtime/offline-open': point(
    'offline-open',
    'preferences',
    'Reach Settings after an offline guest reopening.'
  ),
  'sokoban/check-boards': point(
    'missing-worker',
    'restore',
    'Restore the only worker and inspect the playable board.'
  ),
  'spaces/space-idle': point(
    'idle-host',
    'idle',
    'A quiet host remains in the roster after two minutes.'
  ),
};
