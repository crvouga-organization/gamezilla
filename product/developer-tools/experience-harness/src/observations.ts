import { additionalPoints, type Point, point } from './focus';
export const checkpoints: Readonly<Record<string, Point>> = {
  ...additionalPoints,
  'play/tournament-history': point(
    'tournament',
    'replay',
    'The invited player rewinds a seven-move Connect Four loss, returns to the winning move and checks the archived standings.'
  ),
  'play/shareable-result': point(
    'shared-result',
    'play',
    'A guest starts a fresh game from a read-only Chess result. The device share sheet and message contents are covered separately.'
  ),
  'play/matched-game-watchers': point(
    'watchers',
    'caught-up',
    'A guest misses Black’s reply while offline. Both players and both guests show the same game, two moves and position after reconnection.'
  ),
  'play/matched-game-review': point(
    'watchers',
    'review',
    'One guest reviews e4 while the other three boards stay on e5. The live position remains the same on every device.'
  ),
  'battleship/battleship-accessibility': point(
    'fleets',
    'shot-1',
    'Keyboard fire and visibility after the first shot'
  ),
  'battleship/battleship-sinking': point(
    'sink-fleet',
    'hit-33',
    'Last occupied square of the agreed fleet'
  ),
  'battleship/battleship-health': point(
    'sink-fleet',
    'result',
    'Both captains see the result'
  ),
  'billing/billing-access-per-person': point(
    'guest-pricing',
    'gate',
    'Guest sign-in gate before checkout'
  ),
  'billing/billing-portal': point(
    'cancel-trial',
    'portal',
    'Local provider management controls'
  ),
  'billing/cancellation-feedback': point(
    'cancel-trial',
    'return',
    'Feedback is optional after cancellation'
  ),
  'billing/free-trial': point(
    'cancel-trial',
    'trial',
    'Initial trial entitlement only'
  ),
  'billing/subscription-cancellation': point(
    'cancel-trial',
    'return',
    'Access immediately after cancellation'
  ),
  'billing/subscribe': point(
    'cancel-trial',
    'subscribe',
    'Local checkout and welcome'
  ),
  'billing/open-provider-pages': point(
    'cancel-trial',
    'checkout',
    'Entry to the provider checkout'
  ),
  'chess/board-annotations': point(
    'knight-keys',
    'select',
    'Accessible legal destinations for the selected knight'
  ),
  'chess/board-options': point(
    'review-board',
    'flip',
    'Board orientation on one device'
  ),
  'chess/game-session-chess-rules': point(
    'bot-review',
    'reply',
    'Legal opening moves against the computer'
  ),
  'chess/game-session-position-draws': point(
    'stalemate',
    'result',
    'Stalemate on the matched chess board only'
  ),
  'chess/lichess-file': point(
    'catalogue-load',
    'save',
    'Lichess CSV saved to the local file store'
  ),
  'chess/lichess-history': point(
    'lichess-history',
    'replay',
    'The first move of a device copy after importing the same fixture twice'
  ),
  'chess/opening-explorer': point(
    'opening-explorer',
    'offline',
    'After e4 and c5, undo c5 offline and check that Black’s score for c5 is still visible.'
  ),
  'chess/puzzle-accessibility': point(
    'puzzle-mistake',
    'setup-move',
    'Opening move and turn announcement'
  ),
  'chess/puzzle-assistant': point(
    'puzzle-mistake',
    'error',
    'Diagnosis for a wrong move'
  ),
  'chess/puzzle-assistant-context': point(
    'puzzle-mistake',
    'retry',
    'Previous diagnosis clears on retry'
  ),
  'chess/puzzle-assistant-accessibility': point(
    'puzzle-mistake',
    'silence',
    'Muting retains the on-screen diagnosis'
  ),
  'chess/puzzle-feed': point(
    'fork-feed',
    'fork',
    'Fork filter and nonempty selection'
  ),
  'chess/puzzle-review': point(
    'puzzle-review',
    'moves',
    'Review of the completed solution'
  ),
  'chess/solve-move-rules': point(
    'puzzle-mistake',
    'choices',
    'Picking up the indicated piece by keyboard'
  ),
  'connect-four/connect-four-accessibility': point(
    'connect',
    'drop-1',
    'Keyboard column selection and drop'
  ),
  'connect-four/connect-four-health': point(
    'connect',
    'result',
    'Victory after seven moves'
  ),
  'feedback/bug-report-accessibility': point(
    'send-report',
    'deliver',
    'Keyboard submit and API acknowledgement'
  ),
  'feedback/screenshots': point(
    'send-report',
    'form',
    'Attach an actual capture of Settings'
  ),
  'feedback/debug-info': point(
    'send-report',
    'form',
    'Disclosure shown to the reporter, without reading private diagnostics'
  ),
  'feedback/delivery': point(
    'queued-report',
    'online',
    'Local API receipt after reconnecting'
  ),
  'feedback/receiving-bug-reports': point(
    'send-report',
    'deliver',
    'Receipt by the local reports endpoint'
  ),
  'feedback/reporting-a-bug-about-one-thing': point(
    'send-report',
    'write',
    'General feedback entry from Settings'
  ),
  'friends/deleted-account-friendships': point(
    'friend-deletion',
    'withdrawn',
    'Deleted friend disappears'
  ),
  'friends/first-play': point(
    'first-play',
    'introduction',
    'A suggested player receives the request after a mutual introduction'
  ),
  'friends/report-player': point(
    'report-player',
    'blocked',
    'The report is queued and the friendship ends on the second device'
  ),
  'friends/friends-health': point(
    'live',
    'list',
    'Signed-in friends list after acceptance'
  ),
  'friends/relationships-after-time-away': point(
    'friend-away',
    'sync',
    'Removal reaches the returning friend'
  ),
  'play/game-session-identity': point(
    'table-return',
    'online',
    'Returning participant retains the turn after a disconnect'
  ),
  'play/matched-game-ownership': point(
    'shared-pool',
    'mirror',
    'Same search appears on both signed-in devices'
  ),
  'play/matched-game-report': point(
    'report-opponent',
    'report',
    'One player reports the other after a resignation. The other screen keeps the same result.'
  ),
  'play/puzzle-accessibility': point(
    'puzzle-mistake',
    'error',
    'Wrong move announced to the solver'
  ),
  'play/puzzle-adding-game-choice': point(
    'catalogue-load',
    'editor',
    'Chess appears among the available catalogues'
  ),
  'play/puzzle-adding': point(
    'catalogue-load',
    'process',
    'Load and validate the source'
  ),
  'play/puzzle-attempt-resume': point(
    'puzzle-resume',
    'reload',
    'Same public puzzle identifier after reload'
  ),
  'play/puzzle-custom-play': point(
    'puzzle-feed',
    'target',
    'Adjust the custom target'
  ),
  'play/puzzle-feed-gates': point(
    'puzzle-gate',
    'locked',
    'Guest feed settings restriction'
  ),
  'play/puzzle-feed-sticks': point(
    'puzzle-feed',
    'restore',
    'Custom target after reload'
  ),
  'play/puzzle-feed': point(
    'puzzle-feed',
    'select',
    'Automatic and custom rating modes'
  ),
  'play/puzzle-file-checking': point(
    'catalogue-load',
    'available',
    'Saved source offered after rechecking'
  ),
  'play/puzzle-file-leaving': point(
    'catalogue-stay',
    'leave',
    'Navigation during an active upload'
  ),
  'play/puzzle-file-reuse': point(
    'catalogue-load',
    'available',
    'Previously saved source in the same environment'
  ),
  'play/puzzle-file-saving': point(
    'catalogue-load',
    'choose',
    'File choice is separate from saving'
  ),
  'play/puzzle-interruption-recovery': point(
    'puzzle-offline',
    'solve',
    'Finish an open puzzle offline'
  ),
  'play/puzzle-link': point(
    'puzzle-link',
    'follow',
    'Independent device opens the copied link'
  ),
  'play/puzzle-load-progress': point(
    'catalogue-load',
    'process',
    'Added and broken totals'
  ),
  'play/puzzle-load-updates': point(
    'catalogue-load',
    'replace',
    'Repeat import updates existing records'
  ),
  'play/puzzle-loading-return': point(
    'catalogue-load',
    'reload',
    'Reopen a completed load'
  ),
  'play/puzzle-offline': point(
    'puzzle-offline',
    'lose',
    'Existing board remains usable during connection loss'
  ),
  'play/puzzle-opponent': point(
    'puzzle-mistake',
    'setup-move',
    'Setup move visible on entry'
  ),
  'play/puzzle-outcome-sync': point(
    'puzzle-offline',
    'restore',
    'Local result survives reconnection'
  ),
  'play/puzzle-refusals': point(
    'puzzle-mistake',
    'choices',
    'Second hint identifies the continuation'
  ),
  'play/puzzle-review': point(
    'puzzle-review',
    'begin',
    'Start of solution history'
  ),
  'play/puzzle-stats-summary': point(
    'puzzle-stats',
    'summary',
    'New solver rating and total'
  ),
  'play/solve-move-rules': point(
    'puzzle',
    'solve',
    'Follow the hinted continuation through completion'
  ),
  'hearts/hearts-accessibility': point(
    'trick',
    'trick',
    'Next lead and remaining hand sizes'
  ),
  'hearts/hearts-scoring': point(
    'deal-score',
    'new-deal',
    'Transition after the final trick'
  ),
  'journeys/reopening': point(
    'volume',
    'restore',
    'Reopen Settings with saved preferences'
  ),
  'light-cycles/light-cycles-riders': point(
    'quad',
    'race',
    'Four riders and separate score rows'
  ),
  'light-cycles/light-cycles-crashes': point(
    'quad',
    'turn',
    'Round rollover after steering'
  ),
  'profile/account-deletion': point(
    'friend-deletion',
    'receipt',
    'Local identity deletion receipt'
  ),
  'profile/personal-data-retention': point(
    'friend-deletion',
    'withdrawn',
    'Deleted profile stays out of the reloaded friend list'
  ),
  'profile/profile-health': point(
    'privacy',
    'discoverability',
    'Signed-in privacy settings'
  ),
  'quoridor/quoridor-accessibility': point(
    'walls',
    'preview',
    'Keyboard fence preview before placement'
  ),
  'quoridor/quoridor-health': point(
    'goal-row',
    'result',
    'End of Classic with two players'
  ),
  'quoridor/quoridor-modes': point(
    'goal-row',
    'advance-1',
    'Classic starting sides and first move'
  ),
  'quoridor/quoridor-objectives': point(
    'goal-row',
    'advance-14',
    'North reaches the opposite row'
  ),
  'app-shell/screen-reader-play': point(
    'keyboard-chess',
    'reply',
    'The move field retains focus while the live region names the bot’s piece, origin and destination after e4.'
  ),
  'app-shell/accessibility': point(
    'knight-keys',
    'select',
    'Keyboard navigation and announced destinations'
  ),
  'app-shell/connection-continuity': point(
    'work-offline',
    'reload',
    'Settings usable with sync paused'
  ),
  'app-shell/interrupted-preference': point(
    'volume',
    'restore',
    'Device preferences after reopening'
  ),
  'app-shell/interruption-return': point(
    'queued-report',
    'online',
    'Feedback reaches the API after connection loss'
  ),
  'app-shell/manage': point(
    'logout-all',
    'logout',
    'Local identity after signing out everywhere'
  ),
  'app-shell/puzzle-return': point(
    'puzzle-mistake',
    'restore',
    'Wrong answer and retry survive reopening'
  ),
  'app-shell/serving-people': point(
    'diagnostics',
    'connection',
    'Visible connection diagnostics only'
  ),
  'app-shell/social-return': point(
    'remove',
    'removed',
    'Former friends can send another request'
  ),
  'app-shell/stored-files': point(
    'catalogue-stay',
    'complete',
    'Upload and recovery in the isolated file store'
  ),
  'spaces/deleted-account-spaces': point(
    'host-deletion',
    'stopped',
    'The host’s withdrawal closes the guest’s space'
  ),
  'spaces/space-unreachable': point(
    'space-links',
    'expired',
    'Revisit a stopped space'
  ),
  'word-tiles/word-tiles-endings': point(
    'six-passes',
    'pass-6',
    'Sixth consecutive pass ends the game'
  ),
  'word-tiles/word-tiles-scores': point(
    'centre-word',
    'draft',
    'Opening word score preview'
  ),
  'word-tiles/word-tiles-words': point(
    'centre-word',
    'play',
    'Accepted opening word on both boards'
  ),
};
export function observedSources(id: string) {
  return Object.entries(checkpoints)
    .filter(([, p]) => p.scenario === id)
    .map(([name]) => name);
}
