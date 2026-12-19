import { squareFromIndex } from '@pkgs/chess-board-core-shared-ts/geometry';
import { chessBoardLayerTestId } from '@pkgs/chess-board-core-shared-ts/probe';
import type {
  BoardOrientation,
  Piece,
  PieceType,
  Position,
  Square,
} from '@pkgs/chess-board-core-shared-ts/types';
import {
  boardThemeToCssVars,
  defaultBoardTheme,
} from '@pkgs/chess-board-root-shared-ts/board-theme';
import { defaultCursorSquare } from '@pkgs/chess-board-root-shared-ts/keyboard-nav';
import { useOptionalColorScheme } from '@pkgs/ui-root-client-ts/theme-context';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show, untrack } from 'solid-js';
import { ChessBoardBackground } from '../chess-board-background/index';
import { useBoardPx } from '../chess-board-controller';
import { ChessBoardHitGrid } from '../chess-board-hit-grid/index';
import { StaticPiece } from '../chess-board-pieces/index';
import { Coordinates } from '../chess-board-squares/index';
import styles from './chess-board.module.css';
import { ChessBoardLayout } from './layout';
import type { ChessBoardLook } from './position-policy';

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
    else cells.push(...Array.from({ length: Number(symbol) }, () => null));
  }
  return cells;
}

function SetupPieces(props: {
  testId: string;
  orientation: BoardOrientation;
  position: Position;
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

/** Place pieces without starting a game or restricting edits to legal moves. */
export function ChessSetupBoard(props: SetupProps): JSX.Element {
  const [host, setHost] = createSignal<HTMLElement>();
  const boardPx = useBoardPx(host, () => undefined);
  const orientation = () => props.orientation;
  const [cursor, setCursor] = createSignal<Square>(
    defaultCursorSquare(untrack(orientation))
  );
  const position = createMemo(() => draftPosition(props.pieces));
  const colorScheme = useOptionalColorScheme();
  const theme = createMemo(() => {
    const scheme = colorScheme?.() ?? 'dark';
    return boardThemeToCssVars(defaultBoardTheme(scheme), scheme);
  });
  return (
    <ChessBoardLayout guidance={undefined}>
      <div
        ref={setHost}
        class={`box border-2 border-solid ${styles['root']} ${styles['setup']}`}
        style={{
          ...theme(),
          width: '100%',
          'aspect-ratio': 1,
          'border-color': 'var(--chess-border)',
        }}
        data-testid={props.testId}
      >
        <ChessBoardBackground />
        <Show when={props.preferences.coordinates()}>
          <div
            class={`${styles['layer']} ${styles['squares']}`}
            aria-hidden="true"
          >
            <Coordinates orientation={props.orientation} boardPx={boardPx()} />
          </div>
        </Show>
        <SetupPieces
          testId={props.testId}
          position={position()}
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
      </div>
    </ChessBoardLayout>
  );
}
