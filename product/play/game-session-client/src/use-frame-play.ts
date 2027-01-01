import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { frameOffersDraws } from '@platform/turn-game-shared/game-frame';
import { rulesChooseTurn } from '@platform/turn-game-shared/matched-turns';
import {
  gameSessionAwayClaimAt,
  gameSessionCancelRefusal,
} from '@product/game-session-shared/game-session-refusal';
import {
  type GameSession,
  gameSessionAwaitingSetup,
} from '@product/game-session-shared/game-session-state';
import {
  canTakeBack,
  takebackVote,
} from '@product/game-session-shared/game-session-takeback';
import type { SessionPosition } from '@product/game-ui-client/game-activity';
import {
  useGamePresentation,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
import { useGameSideLabel } from '@product/turn-game-client/use-game-side-label';
import { type Accessor, createMemo } from 'solid-js';
import { FRAME_NO_PLAY } from './game-frame-empty';
import {
  BOARD_TEST_ID,
  type FrameBoard,
  frameActionItems,
  gameSessionDrawToAnswer,
} from './game-frame-play';
import type {
  FrameMover,
  FrameNext,
  FramePlay,
  FrameRecord,
} from './game-frame-view-types';
import { useRefusalText } from './game-session-error';
import { frameViewerHeld, usePersonName } from './game-session-status';
import { createServerTimedValue, useServerAheadMs } from './server-time';
import { inTournament } from './tournament-award';
import type { GameSessionReview } from './use-game-session-review';
import type {
  GameSessionFrameModel,
  GameSessionScreenModel,
} from './use-game-session-screen';

export function awayOpponent(
  model: GameSessionFrameModel,
  scope: 'presence' | 'play' = 'play'
): string | null {
  const game = model.current();
  const side = model.mySide();
  if (game === null || side === null) return null;
  const other = game.sides
    .filter(
      (candidate) =>
        candidate !== side &&
        (scope === 'presence' || !game.standIns.includes(candidate))
    )
    .map((candidate) => game[candidate])
    .find(
      (participant) =>
        participant.kind === 'person' &&
        model.awaySince(participant.person) !== null
    );
  return other?.person ?? null;
}

const takesDrawOffer = (game: GameSession): boolean =>
  game.status === 'active' &&
  !gameSessionAwaitingSetup(game) &&
  game.drawOfferedBy === '' &&
  !game.undoApprovals?.length &&
  game.sides.every((side) => game[side].kind === 'person');

function drawFacts(
  model: GameSessionFrameModel,
  game: GameSession,
  drawOffers: boolean
) {
  const offer = game.drawOfferedBy;
  const playing = model.mySide() !== null && model.canPlay();
  const declined = game.declinedOffers.includes(model.myId());
  const offerable = drawOffers && playing && takesDrawOffer(game);
  return {
    drawOffered: offer !== '',
    drawVotes: offer
      ? {
          agreed: new Set([offer, ...game.drawAcceptedBy]).size,
          total: game.sides.length,
        }
      : undefined,
    offerAgainLater: offerable && declined,
    canOfferDraw: offerable && !declined && !frameViewerHeld(model),
    heldOfferDraw: offerable && !declined && frameViewerHeld(model),
    canAnswerDraw: gameSessionDrawToAnswer(model),
  };
}

function useWinClaim(model: GameSessionFrameModel) {
  const ahead = useServerAheadMs();
  const deadline = createMemo(() => {
    const game = model.current();
    const side = model.mySide();
    if (
      game === null ||
      side === null ||
      !model.sharedAvailable() ||
      !model.canPlay()
    )
      return null;
    return gameSessionAwayClaimAt(game, side, model.awaySince);
  });
  const ready = createServerTimedValue(
    (now) => {
      const at = deadline();
      return at !== null && now >= at;
    },
    (due) => (due ? null : deadline())
  );
  return {
    ready,
    claimAt: (): number | null => {
      const at = deadline();
      return at === null ? null : at - ahead();
    },
  };
}

function useAwayFacts(
  model: GameSessionFrameModel
): Accessor<Pick<FramePlay, 'away' | 'canClaimWin'>> {
  const person = createMemo(() =>
    model.sharedAvailable() ? awayOpponent(model) : null
  );
  const plainName = usePersonName(() => person() ?? '');
  const claim = useWinClaim(model);
  return () => {
    const away = person();
    return {
      canClaimWin: claim.ready(),
      away:
        away === null
          ? null
          : {
              person: away,
              plainName: plainName(),
              twoSided: model.current()?.sides.length === 2,
              claimAt: claim.claimAt(),
            },
    };
  };
}

export function useFramePlay(
  model: GameSessionFrameModel,
  board: FrameBoard,
  live: Accessor<boolean>
): Accessor<FramePlay> {
  const rules = useTurnGames();
  const undo = createMemo(() => {
    const game = model.current();
    return game !== null && canTakeBack(game, model.myId(), rules);
  });
  const vote = createMemo(() => {
    const game = model.current();
    if (!game || !live() || !model.canPlay() || frameViewerHeld(model))
      return undefined;
    const undo = takebackVote(game, model.myId(), rules);
    return undo ? { ...undo, requester: game.undoApprovals?.[0] } : undefined;
  });
  const away = useAwayFacts(model);
  const offerer = createMemo(() => {
    const by = model.current()?.drawOfferedBy ?? '';
    return by === '' || by === model.myId() ? null : by;
  });
  const offererName = usePersonName(() => offerer() ?? '');
  const presentation = useGamePresentation();
  return createMemo((): FramePlay => {
    const game = model.current();
    const actions = framePlayActions(board);
    if (game === null) return { ...FRAME_NO_PLAY, ...actions };
    const by = offerer();
    const resign = frameResignFacts(model, game);
    return {
      ...drawFacts(
        model,
        game,
        frameOffersDraws(presentation(game.fen).frame, game.fen)
      ),
      drawOfferer:
        by === null ? null : { person: by, plainName: offererName() },
      ...away(),
      ...resign,
      undo: vote(),
      botTakeback: game.mode === 'vs-bot',
      canTakeBack:
        live() && model.canPlay() && undo() && !frameViewerHeld(model),
      canCancel:
        !resign.canResign && !resign.heldResign && frameCancelable(model, game),
      ...actions,
    };
  });
}

function framePlayActions(board: FrameBoard) {
  return frameActionItems(board.session()?.actions() ?? [], BOARD_TEST_ID);
}

function frameCancelable(
  model: GameSessionFrameModel,
  game: GameSession
): boolean {
  const unfinished = game.status === 'configuring' || game.status === 'active';
  return (
    unfinished &&
    (model.canCancel() || model.canPlay()) &&
    gameSessionCancelRefusal(game, model.myId()) === ''
  );
}

function frameResignFacts(
  model: GameSessionFrameModel,
  game: GameSession
): { readonly canResign: boolean; readonly heldResign: boolean } {
  const resigns =
    game.status === 'active' &&
    !gameSessionAwaitingSetup(game) &&
    model.mySide() !== null &&
    model.canPlay();
  const held = frameViewerHeld(model);
  return { canResign: resigns && !held, heldResign: resigns && held };
}

export function useFrameNext(
  model: GameSessionScreenModel
): Accessor<FrameNext> {
  const rules = useTurnGames();
  const by = usePersonName(() => model.aftermath.rematch()?.by ?? '');
  return createMemo((): FrameNext => {
    const game = model.current();
    const rematch = model.aftermath.rematch();
    return {
      plays: model.mySide() !== null || model.canCreate(),
      canCreate: model.canCreate(),
      rematch:
        rematch === null || rematch.state === 'none'
          ? null
          : { ...rematch, state: rematch.state, by: by() },
      standings: inTournament(game) ? model.openStandings : undefined,
      reviewable:
        game !== null &&
        game.moves.length > 0 &&
        rules.turnsForPosition(game.fen) !== undefined,
    };
  });
}

function useRecordMovers(review: GameSessionReview) {
  const rules = useTurnGames();
  const presentation = useGamePresentation();
  const sideLabel = useGameSideLabel();
  return createMemo((): { perTurn: number; movers: readonly FrameMover[] } => {
    const game = review.game();
    const turns = game === null ? undefined : rules.turnsForPosition(game.fen);
    if (
      game === null ||
      turns === undefined ||
      rulesChooseTurn(turns, game.fen) ||
      turns.hands !== undefined
    )
      return { perTurn: 1, movers: [] };
    const seats = game.sides.map((side) => ({
      sideLabel: sideLabel(game.fen, side),
      participant: { gameId: presentation(game.fen).id, side },
    }));
    if (seats.length === 0) return { perTurn: 1, movers: [] };
    return {
      perTurn: seats.length,
      movers: game.moves.map((_, index) => {
        assert.positiveInteger(
          seats.length,
          'alternating game must have at least one seat'
        );
        return present(seats[index % seats.length], 'the seat for this move');
      }),
    };
  });
}

export function useFrameRecord(
  model: GameSessionScreenModel,
  review: GameSessionReview
): Accessor<FrameRecord | null> {
  const rules = useTurnGames();
  const refusal = useRefusalText();
  const moves = createMemo(
    (): readonly string[] => review.game()?.moves.map((move) => move.san) ?? [],
    {
      equals: (a, b) =>
        a.length === b.length && a.every((label, index) => label === b[index]),
    }
  );
  const movers = useRecordMovers(review);
  const presentation = useGamePresentation();
  return createMemo(() => {
    if (model.current() === null) return null;
    return {
      moveHeading: presentation(review.fen()).moveHeading?.() ?? '',
      earlier: model.games().history.map((game) => game.id),
      selection: review.selection(),
      turns: rules.turnsForPosition(review.fen()) !== undefined,
      moves: moves(),
      ...movers(),
      displayedPly: review.displayedPly(),
      error: refusal(review.error()),
      history:
        model.current()?.status !== 'active' && model.openHistory !== undefined,
      outline: presentation(review.fen()).frame.outline?.(review.fen()) ?? [],
    };
  });
}

export function useFrameBoardState(
  model: GameSessionScreenModel,
  review: GameSessionReview,
  board: FrameBoard
): Accessor<SessionPosition> {
  return createMemo(() => {
    const current = model.current();
    const canMove = board.interactive();
    return {
      roundId: current?.id,
      position: review.fen(),
      status: current?.status ?? '',
      turn: current?.turn ?? '',
      outcome: current?.outcome ?? '',
      ply: current?.moves.length ?? 0,
      canMove,
    };
  });
}
