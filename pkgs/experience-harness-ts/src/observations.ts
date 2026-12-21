import { additionalPoints, type Point, point } from './focus';
export const checkpoints: Readonly<Record<string, Point>> = {
  ...additionalPoints,
  'games/matched-game-watchers': point(
    'watchers',
    'caught-up',
    'A guest misses Black’s reply while offline. Both players and both guests show the same game, two moves and position after reconnection.'
  ),
  'games/matched-game-review': point(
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
  'billing/membership-cancellation': point(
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
  'chess-board/board-annotations': point(
    'knight-keys',
    'select',
    'Accessible legal destinations for the selected knight'
  ),
  'chess-board/board-options': point(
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
  'games/game-session-identity': point(
    'table-return',
    'online',
    'Returning participant retains the turn after a disconnect'
  ),
  'games/matched-game-ownership': point(
    'shared-pool',
    'mirror',
    'Same search appears on both signed-in devices'
  ),
  'games/puzzle-accessibility': point(
    'puzzle-mistake',
    'error',
    'Wrong move announced to the solver'
  ),
  'games/puzzle-adding-game-choice': point(
    'catalogue-load',
    'editor',
    'Chess appears among the available catalogues'
  ),
  'games/puzzle-adding': point(
    'catalogue-load',
    'process',
    'Load and validate the source'
  ),
  'games/puzzle-attempt-resume': point(
    'puzzle-resume',
    'reload',
    'Same public puzzle identifier after reload'
  ),
  'games/puzzle-custom-play': point(
    'puzzle-feed',
    'target',
    'Adjust the custom target'
  ),
  'games/puzzle-feed-gates': point(
    'puzzle-gate',
    'locked',
    'Guest feed settings restriction'
  ),
  'games/puzzle-feed-sticks': point(
    'puzzle-feed',
    'restore',
    'Custom target after reload'
  ),
  'games/puzzle-feed': point(
    'puzzle-feed',
    'select',
    'Automatic and custom rating modes'
  ),
  'games/puzzle-file-checking': point(
    'catalogue-load',
    'available',
    'Saved source offered after rechecking'
  ),
  'games/puzzle-file-leaving': point(
    'catalogue-stay',
    'leave',
    'Navigation during an active upload'
  ),
  'games/puzzle-file-reuse': point(
    'catalogue-load',
    'available',
    'Previously saved source in the same environment'
  ),
  'games/puzzle-file-saving': point(
    'catalogue-load',
    'choose',
    'File choice is separate from saving'
  ),
  'games/puzzle-interruption-recovery': point(
    'puzzle-offline',
    'solve',
    'Finish an open puzzle offline'
  ),
  'games/puzzle-link': point(
    'puzzle-link',
    'follow',
    'Independent device opens the copied link'
  ),
  'games/puzzle-load-progress': point(
    'catalogue-load',
    'process',
    'Added and broken totals'
  ),
  'games/puzzle-load-updates': point(
    'catalogue-load',
    'replace',
    'Repeat import updates existing records'
  ),
  'games/puzzle-loading-return': point(
    'catalogue-load',
    'reload',
    'Reopen a completed load'
  ),
  'games/puzzle-offline': point(
    'puzzle-offline',
    'lose',
    'Existing board remains usable during connection loss'
  ),
  'games/puzzle-opponent': point(
    'puzzle-mistake',
    'setup-move',
    'Setup move visible on entry'
  ),
  'games/puzzle-outcome-sync': point(
    'puzzle-offline',
    'restore',
    'Local result survives reconnection'
  ),
  'games/puzzle-refusals': point(
    'puzzle-mistake',
    'choices',
    'Second hint identifies the continuation'
  ),
  'games/puzzle-review': point(
    'puzzle-review',
    'begin',
    'Start of solution history'
  ),
  'games/puzzle-stats-summary': point(
    'puzzle-stats',
    'summary',
    'New solver rating and total'
  ),
  'games/solve-move-rules': point(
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
  'runtime/accessibility': point(
    'knight-keys',
    'select',
    'Keyboard navigation and announced destinations'
  ),
  'runtime/connection-continuity': point(
    'work-offline',
    'reload',
    'Settings usable with sync paused'
  ),
  'runtime/interrupted-preference': point(
    'volume',
    'restore',
    'Device preferences after reopening'
  ),
  'runtime/interruption-return': point(
    'queued-report',
    'online',
    'Feedback reaches the API after connection loss'
  ),
  'runtime/manage': point(
    'logout-all',
    'logout',
    'Local identity after signing out everywhere'
  ),
  'runtime/puzzle-return': point(
    'puzzle-mistake',
    'restore',
    'Wrong answer and retry survive reopening'
  ),
  'runtime/serving-people': point(
    'diagnostics',
    'connection',
    'Visible connection diagnostics only'
  ),
  'runtime/social-return': point(
    'remove',
    'removed',
    'Former friends can send another request'
  ),
  'runtime/stored-files': point(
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
