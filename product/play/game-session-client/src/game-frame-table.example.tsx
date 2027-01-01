import {
  frameOffersDraws,
  type GameFrameBoardProps,
} from '@platform/turn-game-shared/game-frame';
import type {
  GameBoardProps,
  GamePresentation,
} from '@platform/turn-game-shared/game-presentation';
import type {
  GameSide,
  GameWinner,
} from '@platform/turn-game-shared/game-rules';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import {
  AVERY,
  JORDAN,
  MORGAN,
  ROBIN,
} from '@product/spaces-client/spaces-story.example';
import type { JSX } from '@solidjs/web';
import { createSignal, merge, Show, untrack } from 'solid-js';
import { fn } from 'storybook/test';

import { FrameStory } from './game-frame-board.example';
import { FRAME_NO_NEXT, FRAME_NO_PLAY } from './game-frame-empty';
import { frameActionItems, useDeviceBoardProps } from './game-frame-play';

import { frameArgs, PEOPLE, record } from './game-frame-story.example';
import type {
  FrameClock,
  FrameCompanion,
  FrameConnection,
  FrameNext,
  FramePhase,
  FramePlay,
  FramePlaySeat,
  FrameRecord,
  FrameResult,
  FrameStatus,
  FrameTable,
} from './game-frame-view-types';

export type GameTablePresentation = Omit<GamePresentation<JSX.Element>, 'id'>;

export function boardArgs(
  position: string,
  overrides: Partial<GameBoardProps> = {}
): GameBoardProps {
  return {
    position,
    orientation: 'white',
    interactive: false,
    sound: false,
    syncKey: 0,
    onAction: fn(),
    testId: 'game-session-board',
    setup: null,
    hand: null,
    committed: [],
    commitment: null,
    ...overrides,
  };
}

export const BOARD_CONTROLS_EXCLUDE = [
  'simulation',
  'onAction',
  'committed',
] as const;

export type GameTableStory = {
  readonly title?: string;
  readonly mode?: 'vs-human' | 'vs-bot' | undefined;
  readonly companion?: FrameCompanion | undefined;
  readonly error?: string;
  readonly viewer?: GameSide | null;
  readonly turn?: GameSide | null;
  readonly ending?:
    | {
        readonly winner: GameWinner;
        readonly reason: string;
      }
    | undefined;
  readonly moves?: readonly string[] | undefined;
  readonly turns?: boolean;
  readonly seatedMoves?: boolean;
  readonly peopleListed?: boolean;
  readonly sending?: boolean;
  readonly timed?:
    | {
        readonly minutes: number;
        readonly increment: number;
        readonly clocks: Readonly<Partial<Record<GameSide, string>>>;
      }
    | undefined;
  readonly connection?: FrameConnection | undefined;
  readonly drawOfferedBy?: GameSide | undefined;
};

const HOLDERS = {
  white: { id: PEOPLE.avery, name: AVERY.name },
  black: { id: PEOPLE.jordan, name: JORDAN.name },
  red: { id: PEOPLE.morgan, name: MORGAN.name },
  blue: { id: PEOPLE.robin, name: ROBIN.name },
} as const satisfies Record<GameSide, { id: string; name: string }>;

type StoryBoardProps = GameBoardProps & { readonly livePosition?: string };

type TableProps = {
  readonly table: GameTableStory;
  readonly gameId: string;
  readonly game: GameTablePresentation;
  readonly sides: readonly GameSide[];
  readonly board: StoryBoardProps;
};

function viewerOf(props: TableProps): GameSide | null {
  return props.table.viewer === undefined
    ? props.board.orientation
    : props.table.viewer;
}

function seatClock(props: TableProps, side: GameSide): FrameClock | null {
  const value = props.table.timed?.clocks[side];
  if (value === undefined) return null;
  return {
    value,
    active: props.table.ending === undefined && side === props.table.turn,
  };
}

function playSeat(props: TableProps, side: GameSide): FramePlaySeat {
  const seats = props.game.frame.seats;
  const position = props.board.position;
  return {
    side,
    sideLabel: props.game.sideLabel(side),
    holder: { kind: 'person', person: HOLDERS[side].id },
    plainName: HOLDERS[side].name,
    participant: { gameId: props.gameId, side },
    clock: seatClock(props, side),
    stat: seats.stat(position, side),
    state: seats.out(position, side) ? { kind: 'out', label: 'Out' } : null,
    standIn: false,
    committed: props.board.committed.includes(side),
    choosing: false,
    facts: seats.facts(position, side, props.board.committed),
    deciding:
      props.table.ending === undefined &&
      side === props.table.turn &&
      !(props.table.sending === true && side === viewerOf(props)),
    reclaim: false,
  };
}

function tableLineup(props: TableProps): string {
  return props.sides
    .map((side) => `${props.game.sideLabel(side)}: ${HOLDERS[side].name}.`)
    .join(' ');
}

function tableDescription(props: TableProps, own: string | null): string {
  const ending = props.table.ending;
  if (ending !== undefined)
    return props.game.endingDescription(ending.reason) ?? '';
  const turn = props.table.turn ?? null;
  return own ?? (turn === null ? '' : `${props.game.sideLabel(turn)} to move.`);
}

function tableActor(
  props: TableProps,
  viewer: GameSide | null
): FrameStatus['actor'] {
  const turn = props.table.turn ?? null;
  return props.table.ending === undefined &&
    turn === viewer &&
    props.table.sending !== true
    ? 'viewer'
    : 'none';
}

function tableStatus(props: TableProps): FrameStatus {
  const viewer = viewerOf(props);
  const own = props.game.frame.turnStatus(
    props.board.position,
    viewer,
    props.board.committed,
    (side) => HOLDERS[side].name
  );
  return {
    lineup: tableLineup(props),
    description: tableDescription(props, own),
    plainTurn:
      props.table.ending === undefined &&
      own === null &&
      (props.table.turn ?? null) !== null,
    actor: tableActor(props, viewer),
    ready: false,
    sending:
      props.table.sending === true || props.table.connection === 'waiting',
    minutes: props.table.timed?.minutes ?? 0,
    increment: props.table.timed?.increment ?? 0,
    target: props.game.frame.target?.(props.board.position),
    variant: props.game.frame.variant?.(props.board.position),
  };
}

function tableResult(
  props: TableProps,
  ending: NonNullable<GameTableStory['ending']>
): FrameResult {
  const viewer = viewerOf(props);
  const summary = props.game.frame.result(props.board.position, ending.winner);
  const winners = summary.standings
    .filter((standing) => standing.place === 1)
    .map((standing) => standing.side);
  const names = winners.map((side) => HOLDERS[side].name).join(' and ');
  const headline = (): string => {
    if (winners.length === props.sides.length) return 'The game was drawn';
    if (viewer !== null && winners.includes(viewer)) return 'You won';
    return `${names} won`;
  };
  return {
    headline: headline(),
    note: null,
    scoreLabel: summary.scoreLabel,
    standings: summary.standings.map((standing) => ({
      id: standing.side,
      place: standing.place,
      name: HOLDERS[standing.side].name,
      holder: { kind: 'person', person: HOLDERS[standing.side].id },
      score: standing.score,
      you: standing.side === viewer,
      testId: `game-session-standing-${standing.side}`,
      readiness: null,
    })),
  };
}

function tableNext(props: TableProps, viewer: GameSide | null): FrameNext {
  return {
    plays: viewer !== null,
    canCreate: true,
    reviewable: true,
    rematch:
      viewer === null
        ? null
        : {
            state: 'offer',
            by: '',
            agreed: 0,
            total: props.table.mode === 'vs-bot' ? 1 : props.sides.length,
          },
  };
}

function withLine(status: FrameStatus, line: string | null): FrameStatus {
  return line === null
    ? status
    : { ...status, description: line, plainTurn: false };
}

function tableRecord(props: TableProps): FrameRecord {
  const moves = props.table.moves ?? [];
  const movers = props.sides.map((side) => ({
    sideLabel: props.game.sideLabel(side),
    participant: { gameId: props.gameId, side },
  }));
  return {
    ...record(moves),
    turns: props.table.turns ?? true,
    moveHeading: props.game.moveHeading?.() ?? '',
    perTurn: props.table.seatedMoves === false ? 1 : movers.length,
    movers: moves.flatMap((_, index) => {
      if (props.table.seatedMoves === false) return [];
      const mover = movers[index % movers.length];
      return mover === undefined ? [] : [mover];
    }),
  };
}

function reviewableTable(props: TableProps, viewer: () => GameSide | null) {
  const [reviewing, setReviewing] = createSignal(false);
  return { session: sessionBoard(props, viewer, reviewing), setReviewing };
}

function tableShape(props: TableProps): FrameTable['shape'] {
  if (
    props.game.frame.playfield === 'card-table' &&
    props.table.peopleListed !== true
  )
    return 'board';
  return props.sides.length > 2 ? 'rail' : 'strip';
}

function tableDrawOffer(
  props: TableProps,
  seated: boolean
): Partial<
  Pick<FramePlay, 'drawOffered' | 'drawOfferer' | 'drawVotes' | 'canAnswerDraw'>
> {
  const by = props.table.drawOfferedBy;
  if (by === undefined) return {};
  return {
    drawOffered: true,
    drawOfferer: { person: HOLDERS[by].id, plainName: HOLDERS[by].name },
    drawVotes: { agreed: 1, total: props.sides.length },
    canAnswerDraw: seated,
  };
}

function tablePlay(
  props: TableProps,
  seated: boolean,
  actions: Parameters<typeof frameActionItems>[0]
): FramePlay {
  return {
    ...FRAME_NO_PLAY,
    ...tableDrawOffer(props, seated),
    canOfferDraw:
      seated &&
      frameOffersDraws(props.game.frame, props.board.position) &&
      props.table.drawOfferedBy === undefined,
    canResign: seated,
    ...frameActionItems(actions, props.board.testId),
  };
}

function sessionBoard(
  props: TableProps,
  viewer: () => GameSide | null,
  reviewing: () => boolean
) {
  return untrack(() => {
    const board: GameFrameBoardProps = merge(props.board, {
      get hand() {
        return reviewing() ? null : props.board.hand;
      },
      get interactive() {
        return (
          props.table.ending === undefined &&
          !reviewing() &&
          props.board.interactive
        );
      },
      get position() {
        return props.board.livePosition ?? props.board.position;
      },
      get finalPosition() {
        return (
          props.board.finalPosition ??
          (props.table.ending === undefined
            ? undefined
            : (props.board.livePosition ?? props.board.position))
        );
      },
      get viewer() {
        return viewer();
      },
      get seats() {
        return props.sides.map((side) => ({
          side,
          name: HOLDERS[side].name,
        }));
      },
    });
    return props.game.frame.createBoard(
      useDeviceBoardProps(board, () => props.game.canFlip)
    );
  });
}

function tableSeats(props: TableProps, near: GameSide): FrameTable {
  return {
    shape: tableShape(props),
    near: playSeat(props, near),
    others: props.sides
      .filter((side) => side !== near)
      .map((side) => playSeat(props, side)),
  };
}

function tableDetails(props: TableProps) {
  return {
    get title() {
      return props.table.title ?? props.game.name();
    },
    get goal() {
      return props.game.goal?.();
    },
    get ruleReminder() {
      return props.game.ruleReminder?.(props.board.position);
    },
    get error() {
      return props.table.error ?? '';
    },
    get playfield() {
      return props.game.frame.playfield;
    },
    get canFlip() {
      return props.game.canFlip;
    },
    get connection() {
      return props.table.connection ?? 'online';
    },
    get companion() {
      return props.table.companion;
    },
  };
}
function GameFrameTable(props: TableProps): JSX.Element {
  const device = useSpaceSessionStatus();
  const viewer = (): GameSide | null => viewerOf(props);
  const { session, setReviewing } = reviewableTable(props, viewer);
  const near = (): GameSide => viewer() ?? props.board.orientation;
  const over = (): boolean => props.table.ending !== undefined;
  const seated = (): boolean => viewer() !== null && !over();
  const phase = (): FramePhase => (over() ? 'completed' : 'active');
  return (
    <FrameStory
      gameId={props.gameId}
      session={frameArgs()}
      mode={props.table.mode}
      stage={tableDetails(props)}
      changes={{
        get phase() {
          return phase();
        },
        get viewerSide() {
          return viewer();
        },
        get status() {
          return withLine(
            tableStatus(props),
            over() ? null : (session.line?.() ?? null)
          );
        },
        get table() {
          return tableSeats(props, near());
        },
        get play() {
          return tablePlay(props, seated(), session.actions());
        },
        get result() {
          return props.table.ending === undefined
            ? null
            : tableResult(props, props.table.ending);
        },
        get next() {
          return over() ? tableNext(props, viewer()) : FRAME_NO_NEXT;
        },
        get record() {
          return tableRecord(props);
        },
        onReviewing: setReviewing,
        get board() {
          return (
            <>
              <session.Board />
              <Show when={!device?.readOnly && session.controls}>
                {(controls) => controls()()}
              </Show>
            </>
          );
        },
      }}
    />
  );
}

export function renderGameTable(
  game: {
    readonly gameId: string;
    readonly presentation: GameTablePresentation;
  },
  sides: readonly GameSide[],
  args: StoryBoardProps,
  context: {
    readonly parameters: Readonly<Record<string, unknown>> & {
      readonly table?: GameTableStory;
    };
  }
): JSX.Element {
  const table = context.parameters.table ?? {};
  return (
    <GameFrameTable
      gameId={game.gameId}
      game={game.presentation}
      sides={sides}
      board={args}
      table={table}
    />
  );
}

export { createConfirmedSimulationFixture } from './confirmed-simulation.example';
export { ArenaSetup, GameSetupPlace } from './game-setup-place.example';

const MAX_LABEL_TEXT_NODES = 10_000;

type TextLine = { top: number; bottom: number };

function sameTextLine(line: TextLine, rect: DOMRect): boolean {
  const middle = (rect.top + rect.bottom) / 2;
  const lineMiddle = (line.top + line.bottom) / 2;
  return (
    (middle > line.top && middle < line.bottom) ||
    (lineMiddle > rect.top && lineMiddle < rect.bottom)
  );
}

function addTextLines(doc: Document, node: Node, lines: TextLine[]): void {
  const range = doc.createRange();
  range.selectNodeContents(node);
  for (const rect of range.getClientRects()) {
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (lines.some((line) => sameTextLine(line, rect))) continue;
    lines.push({ top: rect.top, bottom: rect.bottom });
  }
}

export function textLineTops(label: Element): Set<number> {
  const doc = label.ownerDocument;
  const walker = doc.createTreeWalker(label, NodeFilter.SHOW_TEXT);
  const lines: TextLine[] = [];
  for (let visited = 0; visited < MAX_LABEL_TEXT_NODES; visited++) {
    const node = walker.nextNode();
    if (node === null)
      return new Set(lines.map((line) => Math.round(line.top)));
    addTextLines(doc, node, lines);
  }
  throw new RangeError(
    `label has more than ${MAX_LABEL_TEXT_NODES} text nodes`
  );
}

export { GameFrameOptions } from './game-frame-options';
