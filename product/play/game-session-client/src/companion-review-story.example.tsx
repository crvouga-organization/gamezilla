import { present } from '@platform/assert-shared/present';
import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type {
  CompanionWords,
  GameCompanion,
  MoveVerdict,
  ReviewedOutcome,
} from '@platform/turn-game-shared/game-companion';
import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';
import type {
  GameSide,
  RecordedMove,
  TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { HintMarks } from '@product/game-companion-client/guidance';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, untrack } from 'solid-js';
import { fn } from 'storybook/test';
import type {
  CompanionReview,
  CompanionReviewSide,
} from './companion-review-view';
import { FrameStory } from './game-frame-board.example';
import { FRAME_NO_PLAY } from './game-frame-empty';
import {
  AVERY,
  BOT,
  FRAME_OVER,
  FRAME_PLAYING,
  frameArgs,
  playSeat,
  record,
  STANDINGS,
  status,
} from './game-frame-story.example';
import type { FrameCompanion, FrameTable } from './game-frame-view-types';
import {
  type GameReplayPlayer,
  GameReplayScreenView,
} from './game-replay-screen-view';
import { useLiveCompanion } from './use-live-companion';

function reviewSides(
  game: CompanionReviewStoryGame
): readonly CompanionReviewSide[] {
  return [
    { side: 'white', name: 'You', you: true },
    { side: 'black', name: game.presentation.sideLabel('black'), you: false },
  ];
}

function seat(game: CompanionReviewStoryGame, side: GameSide) {
  return {
    sideLabel: game.presentation.sideLabel(side),
    participant: { gameId: game.presentation.id, side },
  };
}

function reviewPlayers(
  game: CompanionReviewStoryGame
): readonly GameReplayPlayer[] {
  return [
    {
      ...seat(game, 'white'),
      person: 'avery',
      plainName: 'avery',
      bot: false,
      local: false,
      winner: game.outcome === 'won',
      you: true,
    },
    {
      ...seat(game, 'black'),
      person: game.opponent?.person ?? '',
      plainName: game.opponent?.plainName ?? 'Bot (medium)',
      bot: game.opponent === undefined,
      local: false,
      winner: game.outcome === 'lost',
      you: false,
    },
  ];
}

export type CompanionReviewStoryArgs = {
  readonly ply: number;
  readonly read?: number | undefined;
  readonly report: boolean;
};

export type CompanionReviewStoryGame = {
  readonly outcome: ReviewedOutcome | null;
  readonly presentation: Pick<
    GamePresentation<JSX.Element>,
    'id' | 'sideLabel' | 'moveHeading' | 'frame'
  >;
  readonly opponent?: Pick<GameReplayPlayer, 'person' | 'plainName'>;
  readonly companion: GameCompanion;
  readonly moves: readonly RecordedMove[];
  readonly board: (shown: {
    readonly position: string;
    readonly lastAction: string | null;
    readonly suggested: string | null;
  }) => JSX.Element;
};

function readWhole(game: CompanionReviewStoryGame): readonly MoveVerdict[] {
  const reviewer = game.companion.review({
    moves: game.moves,
    viewer: 'white',
  });
  return game.moves.flatMap(() => reviewer.next() ?? []);
}

function summaryOf(
  game: CompanionReviewStoryGame,
  verdicts: readonly MoveVerdict[]
): CompanionWords {
  return verdicts.length < game.moves.length
    ? game.companion.reading('game')
    : game.companion.recap({
        id: 'game',
        viewer: 'white',
        outcome: game.outcome,
        verdicts,
      });
}

function positionAt(moves: readonly RecordedMove[], ply: number): string {
  return ply === 0
    ? present(moves[0], 'the first move').before
    : present(moves[ply - 1], 'the move shown').after;
}

function replayMoves(
  game: CompanionReviewStoryGame,
  verdicts: readonly MoveVerdict[]
) {
  const sides = new Map(verdicts.map(({ ply, side }) => [ply, side]));
  return game.moves.map((move, index) => {
    const side = move.side ?? sides.get(index + 1);
    return side === undefined
      ? { label: move.label }
      : { label: move.label, ...seat(game, side) };
  });
}

function pointedAt(
  ply: number,
  better: MoveVerdict['better']
): CompanionReview['pointed'] {
  return better === null
    ? null
    : { ply, label: better.label, reason: better.reason };
}

export function renderCompanionReview(
  game: CompanionReviewStoryGame,
  args: CompanionReviewStoryArgs
): JSX.Element {
  const verdicts = readWhole(game);
  const [ply, setPly] = createSignal(args.ply);
  const [pointed, point] = createSignal<MoveVerdict | null>(null);
  const better = () => pointed()?.better ?? null;
  const review = createMemo(
    (): CompanionReview => ({
      id: 'game',
      total: game.moves.length,
      verdicts: verdicts.slice(0, args.read ?? game.moves.length),
      summary: summaryOf(game, verdicts.slice(0, args.read)),
      sides: reviewSides(game),
      pointed: pointedAt(ply(), better()),
      onPoint: (verdict) => {
        point(verdict);
        if (verdict !== null) setPly(verdict.ply - 1);
      },
    })
  );
  const position = () => positionAt(game.moves, ply());
  return (
    <GameReplayScreenView
      players={reviewPlayers(game)}
      outcome={game.outcome === 'drawn' ? 'draw' : game.outcome}
      endedAt={null}
      ply={ply()}
      moves={replayMoves(game, verdicts)}
      moveHeading={game.presentation.moveHeading?.() ?? ''}
      seatStat={game.presentation.frame.seats.stat}
      position={position()}
      review={review()}
      reportOpen={args.report}
      onSeek={(next) => {
        point(null);
        setPly(next);
      }}
      onBack={() => undefined}
      board={game.board({
        get position() {
          return position();
        },
        get lastAction() {
          return game.moves[ply() - 1]?.action ?? null;
        },
        get suggested() {
          return better()?.action ?? null;
        },
      })}
    />
  );
}

export type AccompaniedGameStoryArgs = FrameCompanion['line'] & {
  readonly canHint: boolean;
  readonly onHint: () => void;
  readonly marks: readonly string[];
};

export const ACCOMPANIED_GAME_ARGS = {
  marks: [],
  canHint: true,
  onHint: fn(),
};

const WHITE = {
  sideLabel: 'White',
  participant: { gameId: games.chess, side: 'white' as const },
};
const BLACK = {
  sideLabel: 'Black',
  participant: { gameId: games.chess, side: 'black' as const },
};

export function renderAccompaniedGame(
  game: {
    readonly title: string;
    readonly moves: readonly string[];
    readonly board: JSX.Element;
  },
  companion: FrameCompanion & Partial<Pick<AccompaniedGameStoryArgs, 'marks'>>
): JSX.Element {
  return (
    <>
      <HintMarks cells={companion.marks ?? []} />
      <FrameStory
        session={frameArgs()}
        mode="vs-bot"
        stage={FRAME_PLAYING}
        changes={{
          get title() {
            return game.title;
          },
          playfield: 'square-grid',
          get status() {
            return status({ lineup: 'White: avery. Black: Bot (medium).' });
          },
          get table(): FrameTable {
            return {
              shape: 'strip',
              near: playSeat({ ...AVERY, ...WHITE }, { deciding: true }),
              others: [playSeat({ ...BOT, ...BLACK })],
            };
          },
          get play() {
            return { ...FRAME_NO_PLAY, canResign: true };
          },
          get record() {
            return { ...record(game.moves), moveHeading: '', movers: [] };
          },
          get companion() {
            return companion;
          },
          get board() {
            return game.board;
          },
        }}
      />
    </>
  );
}

export type LiveCompanionStoryGame = Omit<
  CompanionReviewStoryGame,
  'companion' | 'outcome'
> & {
  readonly title: string;
  readonly games: TurnGames;
  readonly presentation: GamePresentation<JSX.Element>;
};

export type LiveCompanionStoryArgs = {
  readonly from: number;
  readonly everyMs: number;
};

function sessionAt(game: LiveCompanionStoryGame, ply: number): GameSession {
  const position = positionAt(game.moves, ply);
  return {
    ...newGameSession({ id: 'live', creator: 'avery', position }),
    mode: 'vs-bot',
    status: 'active',
    black: { kind: 'bot', person: '' },
    turn: ply % 2 === 0 ? 'white' : 'black',
    fen: position,
    moves: game.moves
      .slice(0, ply)
      .map((move) => ({ uci: move.action ?? '', san: move.label })),
  };
}

function usePlayedOut(props: {
  readonly from: number;
  readonly everyMs: number;
  readonly game: LiveCompanionStoryGame;
}) {
  const timers = useTimers();
  const [ply, setPly] = createSignal(untrack(() => props.from));
  createSteadyEffect(
    () => (ply() < props.game.moves.length ? props.everyMs : 0),
    (everyMs) => {
      if (everyMs === 0) return undefined;
      const next = timers.setInterval(
        () => setPly((now) => Math.min(now + 1, props.game.moves.length)),
        everyMs
      );
      return () => timers.clearInterval(next);
    }
  );
  return createMemo(() => sessionAt(props.game, ply()));
}

const SILENT_COMPANION: FrameCompanion = {
  line: { message: '', mood: 'thinking', thinking: true },
  canHint: false,
  onHint: () => undefined,
};

function LiveAccompaniedGame(
  props: LiveCompanionStoryArgs & { readonly game: LiveCompanionStoryGame }
): JSX.Element {
  const session = usePlayedOut(props);
  const live = useLiveCompanion(
    { current: session, mySide: () => 'white' },
    () => props.game.moves.slice(0, session().moves.length)
  );
  const board = untrack(() =>
    props.game.board({
      get position() {
        return session().fen;
      },
      get lastAction() {
        return session().moves.at(-1)?.uci ?? null;
      },
      get suggested() {
        return live.pointed();
      },
    })
  );
  const companion = createMemo(() => live.companion() ?? SILENT_COMPANION);
  return (
    <>
      {renderAccompaniedGame(
        {
          title: props.game.title,
          get moves() {
            return session().moves.map((move) => move.san);
          },
          board,
        },
        {
          get line() {
            return companion().line;
          },
          get canHint() {
            return companion().canHint;
          },
          get onHint() {
            return companion().onHint;
          },
          get marks() {
            return live.marks();
          },
        }
      )}
    </>
  );
}

export function renderLiveAccompaniedGame(
  game: LiveCompanionStoryGame,
  args: LiveCompanionStoryArgs
): JSX.Element {
  return (
    <TurnGamesProvider rules={game.games} presentations={[game.presentation]}>
      <LiveAccompaniedGame
        from={args.from}
        everyMs={args.everyMs}
        game={game}
      />
    </TurnGamesProvider>
  );
}

export function renderAccompaniedResult(
  game: CompanionReviewStoryGame & { readonly title: string },
  read: number
): JSX.Element {
  const moves = game.moves.map((move) => move.label);
  const verdicts = readWhole(game).slice(0, read);
  const companionReview: CompanionReview = {
    id: 'game',
    total: game.moves.length,
    verdicts,
    summary: summaryOf(game, verdicts),
    sides: reviewSides(game),
    pointed: null,
    onPoint: () => undefined,
  };
  return (
    <FrameStory
      session={frameArgs()}
      mode="vs-bot"
      stage={FRAME_OVER}
      changes={{
        title: game.title,
        playfield: 'square-grid',
        get status() {
          return status({
            lineup: 'White: avery. Black: Bot (medium).',
            description: 'Checkmate.',
          });
        },
        table: {
          shape: 'strip',
          near: playSeat({ ...AVERY, ...WHITE }),
          others: [playSeat({ ...BOT, ...BLACK })],
        },
        get result() {
          return {
            headline: 'You won',
            note: null,
            scoreLabel: null,
            standings: STANDINGS.map((row) =>
              row.you
                ? row
                : { ...row, name: BOT.plainName, holder: BOT.holder }
            ),
          };
        },
        record: { ...record(moves), moveHeading: '', movers: [] },
        companionReview: companionReview,
        get board() {
          return game.board({
            position: positionAt(game.moves, game.moves.length),
            lastAction: game.moves.at(-1)?.action ?? null,
            suggested: null,
          });
        },
      }}
    />
  );
}
