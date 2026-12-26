import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';

export type MultiplayerOutcome =
  | 'ongoing'
  | 'white'
  | 'black'
  | 'red'
  | 'blue'
  | 'draw'
  | 'aborted';

export type MultiplayerGame = {
  readonly id: string;
  readonly white_id: string;
  readonly black_id: string;
  readonly red_id?: string | null;
  readonly blue_id?: string | null;
  readonly fen: string;
  readonly pgn: string;
  readonly revision: number;
  readonly turn: string;
  readonly outcome: MultiplayerOutcome;
  readonly reason: string | null;
  readonly time_control: string | null;
  readonly white_ms: number | null;
  readonly black_ms: number | null;
  readonly red_ms?: number | null;
  readonly blue_ms?: number | null;
  readonly clock_at_ms: number | null;
  readonly paused_at_ms: number | null;
  readonly draw_offer_by: string | null;
  readonly rematch_offer_by: string | null;
  readonly draw_votes?: string | null;
  readonly rematch_votes?: string | null;
  readonly rematch_of: string | null;
  readonly white_rating: string | null;
  readonly black_rating: string | null;
  readonly red_rating?: string | null;
  readonly blue_rating?: string | null;
  readonly white_rating_diff: number | null;
  readonly black_rating_diff: number | null;
  readonly red_rating_diff?: number | null;
  readonly blue_rating_diff?: number | null;
  readonly setup_ready: string | null;
  readonly turn_due_ms?: number | null;
  readonly turn_due_revision?: number | null;
  readonly stand_ins?: string | null;
  readonly stakes?: string | null;
};

export const PLAY_STAKES = ['casual', 'rated'] as const;
export type PlayStakes = (typeof PLAY_STAKES)[number];

export function stakesOf(
  of: { readonly stakes?: string | null | undefined } | null | undefined
): PlayStakes {
  return of?.stakes === 'casual' ? 'casual' : 'rated';
}

export function agreedStakes(asked: readonly PlayStakes[]): PlayStakes {
  return asked.every((stakes) => stakes === 'rated') ? 'rated' : 'casual';
}

export const MULTIPLAYER_GAME_COLUMNS = [
  'id',
  'white_id',
  'black_id',
  'red_id',
  'blue_id',
  'fen',
  'pgn',
  'revision',
  'turn',
  'outcome',
  'reason',
  'time_control',
  'white_ms',
  'black_ms',
  'red_ms',
  'blue_ms',
  'clock_at_ms',
  'paused_at_ms',
  'draw_offer_by',
  'rematch_offer_by',
  'draw_votes',
  'rematch_votes',
  'rematch_of',
  'white_rating',
  'black_rating',
  'red_rating',
  'blue_rating',
  'white_rating_diff',
  'black_rating_diff',
  'red_rating_diff',
  'blue_rating_diff',
  'setup_ready',
  'turn_due_ms',
  'turn_due_revision',
  'stand_ins',
  'stakes',
] as const;

export type MultiplayerSide = GameSide;

function storedSides(
  stored: string | null | undefined
): readonly MultiplayerSide[] {
  return (stored ?? '')
    .split(',')
    .filter((side): side is MultiplayerSide =>
      ['white', 'black', 'red', 'blue'].includes(side)
    );
}

export function setupReadySides(
  game: Pick<MultiplayerGame, 'setup_ready'>
): readonly MultiplayerSide[] {
  return storedSides(game.setup_ready);
}

export function standInSides(
  game: Pick<MultiplayerGame, 'stand_ins'>
): readonly MultiplayerSide[] {
  return storedSides(game.stand_ins);
}

export function awaitingSetups(
  game: Pick<MultiplayerGame, 'setup_ready' | 'outcome' | 'red_id' | 'blue_id'>
): boolean {
  return (
    game.outcome === 'ongoing' &&
    game.setup_ready !== null &&
    setupReadySides(game).length <
      2 + Number(Boolean(game.red_id)) + Number(Boolean(game.blue_id))
  );
}

export function bothHaveMoved(
  game: Pick<MultiplayerGame, 'revision' | 'red_id' | 'blue_id'>
): boolean {
  return (
    game.revision >=
    2 + Number(Boolean(game.red_id)) + Number(Boolean(game.blue_id))
  );
}

export function otherPerson(game: MultiplayerGame, ownerId: string): string {
  return game.white_id === ownerId ? game.black_id : game.white_id;
}

export type FinishedOutcome = Exclude<
  MultiplayerOutcome,
  'ongoing' | 'aborted'
>;

export function isFinished(
  outcome: MultiplayerOutcome
): outcome is FinishedOutcome {
  return outcome !== 'ongoing' && outcome !== 'aborted';
}

export function endMultiplayerGame(
  game: MultiplayerGame,
  outcome: Exclude<MultiplayerOutcome, 'ongoing'>,
  reason: string
): MultiplayerGame {
  return {
    ...game,
    outcome,
    reason,
    turn: '',
    draw_offer_by: '',
    draw_votes: null,
  };
}

export function requireUnfinished(game: MultiplayerGame): void {
  if (game.outcome !== 'ongoing')
    throw new MutationError('CHESS_GAME_OVER', 'The multiplayer game is over.');
}

export function matchPhase(
  game: MultiplayerGame,
  started = bothHaveMoved(game)
) {
  if (game.outcome !== 'ongoing') return 'finished';
  if (game.paused_at_ms !== null) return 'paused';
  if (awaitingSetups(game)) return 'setup';
  return started ? 'playing' : 'opening';
}

type MatchPhase = ReturnType<typeof matchPhase>;
type Exit = 'abort' | 'resign';
type Transition = {
  readonly leave: Exit | null;
  readonly deadline: 'missed' | 'flag' | null;
  readonly draw: boolean;
};

const matchTransitions = {
  setup: { leave: 'abort', deadline: 'missed', draw: true },
  opening: { leave: 'abort', deadline: 'missed', draw: true },
  playing: { leave: 'resign', deadline: 'flag', draw: true },
  paused: { leave: null, deadline: null, draw: false },
  finished: { leave: null, deadline: null, draw: false },
} as const satisfies Record<MatchPhase, Transition>;

export const EVERYONE_LEFT = 'everyone else left';

export const STAYED_AWAY = 'opponent stayed away';

export function matchActions(game: MultiplayerGame, started?: boolean) {
  return matchTransitions[matchPhase(game, started)];
}
