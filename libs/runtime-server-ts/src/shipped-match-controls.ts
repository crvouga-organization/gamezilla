import type { MatchControlEntry } from '@libs/game-session-server-ts/match-control-catalog';

export const SHIPPED_MATCH_CONTROLS: readonly MatchControlEntry[] = [
  { id: 'chess', namespace: '', clockChoices: true, customIncrement: true },
  { id: 'connect-four', namespace: 'connect-four/', clockChoices: true },
  {
    id: 'battleship',
    namespace: 'battleship/',
    clockChoices: true,
    presetIds: ['quick/3+2', 'salvo/5+3', 'russian/10+5', 'armada/15+10'],
  },
  { id: 'quoridor', namespace: 'quoridor/', clockChoices: true },
  { id: 'quoridor-four', namespace: 'quoridor-four/', clockChoices: true },
  { id: 'quoridor-hill', namespace: 'quoridor-hill/', clockChoices: true },
  { id: 'word-tiles', namespace: 'word-tiles/', clockChoices: true },
  { id: 'word-tiles-3', namespace: 'word-tiles-3/', clockChoices: true },
  { id: 'word-tiles-4', namespace: 'word-tiles-4/', clockChoices: true },
  { id: 'hearts', namespace: 'hearts/' },
  { id: 'pong', namespace: 'pong/' },
  { id: 'light-cycles', namespace: 'light-cycles/' },
  { id: 'light-cycles-3', namespace: 'light-cycles-3/' },
  { id: 'light-cycles-4', namespace: 'light-cycles-4/' },
] as const;
