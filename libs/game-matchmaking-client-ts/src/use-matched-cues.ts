import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { awaitingSetups } from '@libs/game-matchmaking-shared-ts/game-state';
import { winnersOf } from '@libs/game-matchmaking-shared-ts/matched-outcome';
import { multiplayerOfferStatus } from '@libs/game-matchmaking-shared-ts/multiplayer-offer';
import { multiplayerSideOf } from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import {
  type GameCueEnding,
  type GameCueMoment,
  type GameCuePhase,
  IDLE_MOMENT,
} from '@pkgs/turn-game-client-ts/game-cue-moments';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import { useGameCues } from '@pkgs/turn-game-client-ts/use-game-cues';
import type { TableCue } from '@pkgs/turn-game-shared-ts/game-cue';
import type { GameArrival } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { type Accessor, createEffect, createMemo, untrack } from 'solid-js';
import type { OwnBoard } from './use-own-board';

export type SimulationReport = {
  readonly gameId: string;
  readonly position: string | null;
};

export type MatchedFacts = {
  readonly game: MultiplayerGame;
  readonly myId: string;
  readonly lastAction: string | null;
  readonly simulationPosition: string | null;
};

function phaseOf(game: MultiplayerGame): GameCuePhase {
  if (game.outcome !== 'ongoing') return 'over';
  return awaitingSetups(game) ? 'preparing' : 'playing';
}

function lossEnding(reason: string | null): GameCueEnding {
  if (reason === 'resignation') return 'resign';
  return reason === 'timeout' ? 'time-expired' : 'lose';
}

export function matchedEnding(
  game: MultiplayerGame,
  side: GameSide | null
): GameCueEnding | null {
  if (game.outcome === 'ongoing' || game.outcome === 'aborted') return null;
  if (side === null) return 'game-end';
  if (game.outcome === 'draw') return 'draw';
  return winnersOf(game.outcome).includes(side)
    ? 'win'
    : lossEnding(game.reason);
}

function matchedEndingEvent(game: MultiplayerGame): TableCue | null {
  if (game.outcome === 'ongoing' || game.outcome === 'aborted') return null;
  if (game.reason === 'checkmate') return 'checkmate';
  if (game.reason === 'stalemate') return 'stalemate';
  return null;
}

function offeredToViewer(args: {
  readonly game: MultiplayerGame;
  readonly myId: string;
  readonly offer: string | null;
  readonly votes: string | null | undefined;
  readonly open: boolean;
}): boolean {
  return (
    multiplayerOfferStatus({
      game: args.game,
      open: args.open,
      actorId: args.myId,
      offerBy: args.offer,
      votes: args.votes,
    }).state === 'answer'
  );
}

function viewerToMove(
  game: MultiplayerGame,
  myId: string,
  side: GameSide | null,
  simulated: boolean
): boolean | null {
  if (game.outcome !== 'ongoing' || side === null || simulated) return null;
  return game.turn === '' ? null : game.turn === myId;
}

export function matchedMoment(facts: MatchedFacts): GameCueMoment {
  const game = facts.game;
  const side = multiplayerSideOf(game, facts.myId);
  const simulated = facts.simulationPosition !== null;
  return {
    gameId: game.id,
    phase: phaseOf(game),
    position: facts.simulationPosition ?? game.fen,
    action: simulated ? null : facts.lastAction,
    watching: side === null,
    viewerToMove: viewerToMove(game, facts.myId, side, simulated),
    ending: matchedEnding(game, side),
    endingEvent: matchedEndingEvent(game),
    drawOffered: offeredToViewer({
      game,
      myId: facts.myId,
      offer: game.draw_offer_by,
      votes: game.draw_votes,
      open: game.outcome === 'ongoing',
    }),
    rematchOffered: offeredToViewer({
      game,
      myId: facts.myId,
      offer: game.rematch_offer_by,
      votes: game.rematch_votes,
      open: true,
    }),
    opponentAway: false,
    watchers: 0,
  };
}

export function useMatchedCues(args: {
  readonly game: Accessor<MultiplayerGame | null>;
  readonly myId: Accessor<string>;
  readonly view: OwnBoard;
  readonly simulation: Accessor<SimulationReport | null>;
}): Accessor<GameArrival | null> {
  return useGameCues(
    createMemo(() => {
      const game = args.game();
      return game === null
        ? IDLE_MOMENT
        : matchedMoment({
            game,
            myId: args.myId(),
            lastAction: args.view.moves().at(-1)?.action ?? null,
            simulationPosition:
              args.simulation()?.gameId === game.id
                ? (args.simulation()?.position ?? null)
                : null,
          });
    })
  );
}

export function useRatingChangeCue(args: {
  readonly game: Accessor<MultiplayerGame>;
  readonly myId: Accessor<string>;
}): void {
  const cues = useGameCuePort();
  createEffect(
    () => {
      const game = args.game();
      const side = multiplayerSideOf(game, args.myId());
      const diff = side === null ? null : (game[`${side}_rating_diff`] ?? null);
      return { id: game.id, diff };
    },
    (after, before) => {
      if (
        before === undefined ||
        before.id !== after.id ||
        before.diff !== null ||
        after.diff === null ||
        after.diff === 0
      )
        return;
      const delta = after.diff;
      untrack(() => cues.play(delta > 0 ? 'rating-gain' : 'rating-loss'));
    }
  );
}
