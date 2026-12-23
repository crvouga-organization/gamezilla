import type { Square } from '@platform/chess-board-core-shared/types';
import { AudioPlaybackProvider } from '@platform/sounds-client/solid';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import {
  spaceExampleChessSetup,
  spaceExampleChessSide,
  spaceExampleChessSideLook,
} from '@platform/space-ui-client/fixtures/space-example-chess';
import type { SpaceStorySeat } from '@platform/space-ui-client/fixtures/space-story-viewpoint';
import type {
  SpaceGame,
  SpaceGameAction,
  SpaceGamePlay,
  SpaceGameSeat,
  SpacePerson,
} from '@platform/space-ui-client/space-types';
import type { JSX } from '@solidjs/web';
import { BoardMotionProvider } from '../board-motion-context';
import { ChessBoard } from './index';

type ChessMoment = {
  fen: string;
  lastMove: { readonly from: Square; readonly to: Square };
  move: number;
};

const MOMENT: Readonly<Record<SpaceStorySeat, ChessMoment>> = {
  host: {
    fen: 'r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4',
    lastMove: { from: 'a7', to: 'a6' },
    move: 4,
  },
  guest: {
    fen: 'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3',
    lastMove: { from: 'f1', to: 'b5' },
    move: 3,
  },
};

const CLOCK = { White: '9:41', Black: '9:52' } as const;

function viewerId(role: SpaceStorySeat): string {
  return role === 'host' ? 'bob' : 'you';
}

export function spaceChessPeople(role: SpaceStorySeat): readonly SpacePerson[] {
  return [
    {
      id: 'bob',
      kind: 'person',
      name: 'bob',
      host: true,
      you: role === 'host',
    },
    {
      id: 'you',
      kind: 'person',
      name: 'ana',
      you: role === 'guest',
    },
  ];
}

function SpaceChessBoard(props: { role: SpaceStorySeat }): JSX.Element {
  const audio = createInMemoryAudioPlaybackPort();
  const motion = {
    animate: null,
    prefersReducedMotion: () => true,
    lowEnd: false,
    hidden: () => false,
    paintedTransform: () => '',
  };
  return (
    <AudioPlaybackProvider value={audio}>
      <BoardMotionProvider value={motion}>
        <ChessBoard
          fen={MOMENT[props.role].fen}
          lastMove={MOMENT[props.role].lastMove}
          orientation={props.role === 'host' ? 'white' : 'black'}
          highlightLastMove
          showCoordinates
          fitSquare
          sound={false}
          animations={false}
          dataSet={{ testid: 'space-chess-board' }}
        />
      </BoardMotionProvider>
    </AudioPlaybackProvider>
  );
}

function action(
  id: string,
  label: string,
  onAction: (id: string) => void,
  tone?: SpaceGameAction['tone']
): SpaceGameAction {
  return { id, label, tone, onPress: () => onAction(id) };
}

function sideToMove(role: SpaceStorySeat): 'White' | 'Black' {
  return role === 'host' ? 'White' : 'Black';
}

function seat(
  person: SpacePerson,
  role: SpaceStorySeat
): SpaceGameSeat | undefined {
  const side = spaceExampleChessSide(person);
  if (side === undefined) {
    return undefined;
  }
  return {
    color: side === 'White' ? 'player1' : 'player2',
    turn: side === sideToMove(role),
    data: {
      swatch: spaceExampleChessSideLook(side),
      value: CLOCK[side],
      description: `${side}, ${CLOCK[side]} left`,
    },
  };
}

function personActions(
  person: SpacePerson,
  role: SpaceStorySeat,
  onAction: (id: string) => void
): readonly SpaceGameAction[] {
  if (spaceExampleChessSide(person) === undefined) {
    return [];
  }
  return person.id === viewerId(role)
    ? [
        action('offerDraw', 'Offer draw', onAction),
        action('resign', 'Resign', onAction, 'destructive'),
      ]
    : [
        action('requestDraw', 'Request draw', onAction),
        action('requestTakeback', 'Request takeback', onAction),
      ];
}

export function spaceChessPlay(
  role: SpaceStorySeat,
  onAction: (id: string) => void
): SpaceGamePlay {
  return {
    status: 'Your move',
    detail: `Chess · move ${MOMENT[role].move}`,
    board: <SpaceChessBoard role={role} />,
    actions: [
      action('resign', 'Resign', onAction, 'destructive'),
      action('offerDraw', 'Offer draw', onAction),
    ],
    seat: (person) => seat(person, role),
    personActions: (person) => personActions(person, role, onAction),
  };
}

export function spaceChessGame(
  role: SpaceStorySeat,
  onAction: (id: string) => void
): SpaceGame & { play: SpaceGamePlay } {
  return { ...spaceExampleChessSetup(), play: spaceChessPlay(role, onAction) };
}
