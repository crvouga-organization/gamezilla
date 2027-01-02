import '@platform/ui-client/game-surface-tokens.css';
import { assert } from '@platform/assert-shared/singleton';
import { useOptionalColorScheme } from '@platform/ui-client/theme-context';
import { squareFromIndex } from '@product/chess-board-core-shared/geometry';
import { chessBoardLayerTestId } from '@product/chess-board-core-shared/probe';
import type {
  BoardOrientation,
  Piece,
  PieceType,
  Position,
  Square,
} from '@product/chess-board-core-shared/types';
import {
  boardThemeToCssVars,
  defaultBoardTheme,
  mergeBoardTheme,
  type PieceSetId,
} from '@product/chess-board-shared/board-theme';
import { defaultCursorSquare } from '@product/chess-board-shared/keyboard-nav';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show, untrack } from 'solid-js';
import { ChessBoardBackground } from '../chess-board-background/index';
import { useBoardPx } from '../chess-board-controller';
import { OptionalChessBoardFrame } from '../chess-board-frame/index';
import { ChessBoardHitGrid } from '../chess-board-hit-grid/index';
import { StaticPiece } from '../chess-board-pieces/index';
import { Coordinates } from '../chess-board-squares/index';
import styles from './chess-board.module.css';
import { ChessBoardLayout } from './layout';
import {
  type ChessBoardLook,
  type ChessBoardLookProps,
  chessBoardLookProps,
} from './position-policy';

type SetupProps = {
  readonly pieces: string;
  readonly orientation: BoardOrientation;
  readonly onSquare: (square: string) => void;
  readonly testId: string;
  readonly preferences: ChessBoardLook;
};

const PIECES: readonly PieceType[] = ['p', 'n', 'b', 'r', 'q', 'k'];

function draftPosition(placement: string): Position {
  const cells: (Piece | null)[] = [];
  for (const symbol of placement.split('/').reverse().join('')) {
    const type = PIECES.find((value) => value === symbol.toLowerCase());
    if (type) cells.push({ color: symbol === type ? 'b' : 'w', type });
    else {
      const emptyCount = Number(symbol);
      assert.inRange(
        emptyCount,
        0,
        8,
        'FEN empty square count must be between 0 and 8'
      );
      cells.push(...Array.from({ length: emptyCount }, () => null));
    }
  }
  return cells;
}

function SetupPieces(props: {
  testId: string;
  orientation: BoardOrientation;
  position: Position;
  pieceSet: PieceSetId;
}): JSX.Element {
  return (
    <div
      class={styles['contents']}
      aria-hidden="true"
      data-testid={chessBoardLayerTestId(props.testId, 'pieces')}
    >
      <For each={props.position}>
        {(piece, index) => (
          <Show when={piece} keyed>
            {(p) => (
              <StaticPiece
                class=""
                token="piece"
                pieceSet={props.pieceSet}
                code={`${p.color}${p.type}`}
                square={squareFromIndex(index())}
                orientation={props.orientation}
              />
            )}
          </Show>
        )}
      </For>
    </div>
  );
}

function SetupSurface(props: {
  testId: string;
  orientation: BoardOrientation;
  settings: ChessBoardLookProps;
  children: JSX.Element;
}): JSX.Element {
  const [host, setHost] = createSignal<HTMLElement>();
  const boardPx = useBoardPx(host, () => undefined);
  const colorScheme = useOptionalColorScheme();
  const theme = createMemo(() => {
    const scheme = colorScheme?.() ?? 'dark';
    return boardThemeToCssVars(
      mergeBoardTheme(defaultBoardTheme(scheme), props.settings.theme, scheme),
      scheme
    );
  });
  return (
    <div
      ref={setHost}
      data-game-surface="chess"
      class={`box border-solid ${styles['root']} ${styles['setup']}`}
      style={{
        ...theme(),
        width: '100%',
        'aspect-ratio': 1,
        'border-color': 'var(--chess-border)',
      }}
      data-testid={props.testId}
    >
      <ChessBoardBackground />
      <Show when={props.settings.showCoordinates}>
        <div
          class={`${styles['layer']} ${styles['squares']}`}
          aria-hidden="true"
        >
          <Coordinates orientation={props.orientation} boardPx={boardPx()} />
        </div>
      </Show>
      {props.children}
    </div>
  );
}

/** Place pieces without starting a game or restricting edits to legal moves. */
export function ChessSetupBoard(props: SetupProps): JSX.Element {
  const orientation = () => props.orientation;
  const [cursor, setCursor] = createSignal<Square>(
    defaultCursorSquare(untrack(orientation))
  );
  const position = createMemo(() => draftPosition(props.pieces));
  const settings = createMemo(() =>
    chessBoardLookProps(props.preferences, { animated: false, moveMs: null })
  );
  return (
    <ChessBoardLayout guidance={undefined}>
      <OptionalChessBoardFrame
        orientation={props.orientation}
        placement={
          settings().showCoordinates
            ? settings().coordinatePlacement
            : undefined
        }
      >
        <SetupSurface
          testId={props.testId}
          orientation={props.orientation}
          settings={settings()}
        >
          <SetupPieces
            testId={props.testId}
            position={position()}
            pieceSet={settings().pieceSet}
            orientation={props.orientation}
          />
          <ChessBoardHitGrid
            boardTestId={props.testId}
            orientation={props.orientation}
            direct
            interactive
            onSquareFocus={setCursor}
            onSquareActivate={(square) => {
              setCursor(square);
              props.onSquare(square);
            }}
            cursor={cursor()}
            position={position}
            selected={() => null}
            legalTargets={() => []}
            cellFeedback={() => undefined}
          />
        </SetupSurface>
      </OptionalChessBoardFrame>
    </ChessBoardLayout>
  );
}
