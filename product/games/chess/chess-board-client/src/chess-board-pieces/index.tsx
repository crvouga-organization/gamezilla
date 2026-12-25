import type { CaptureGhost } from '@pkgs/chess-board-core-shared-ts/capture-ghost';
import type { ChessPieceRow } from '@pkgs/chess-board-core-shared-ts/piece-rows';
import { chessBoardLayerTestId } from '@pkgs/chess-board-core-shared-ts/probe';
import type {
  BoardOrientation,
  PieceCode,
  Square,
} from '@pkgs/chess-board-core-shared-ts/types';
import type { MotionPolicy } from '@pkgs/chess-board-root-shared-ts/board-motion';
import type { PieceSetId } from '@pkgs/chess-board-root-shared-ts/board-theme';
import { cellTransform } from '@pkgs/chess-board-root-shared-ts/board-units';
import type { PieceAnimator } from '@pkgs/chess-board-root-shared-ts/piece-animator';
import { bumpChessBoardRender } from '@pkgs/chess-board-root-shared-ts/render-counts';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  For,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import styles from '../chess-board/chess-board.module.css';
import { figureBackground } from '../chess-board-pieces/figures';
import { HtmlPaintToken } from '../paint-token/index';

export type PremoveGhost = {
  readonly to: Square;
  readonly code: PieceCode;
};

export type ChessBoardPiecesProps = {
  readonly boardTestId: string;
  readonly orientation: Accessor<BoardOrientation>;
  readonly pieceSet?: Accessor<PieceSetId> | undefined;
  readonly rows: Accessor<readonly ChessPieceRow[]>;
  readonly captureGhost: Accessor<CaptureGhost | null>;
  readonly premoveGhosts: Accessor<readonly PremoveGhost[]>;
  readonly animator: PieceAnimator;
  readonly motion: Accessor<MotionPolicy>;
  /** The position now shown replaced the last one instead of following a move. */
  readonly replacement: () => boolean;
  /** A piece is chosen or held: a gesture is under way. */
  readonly engaged: () => boolean;
};

const PIECE_CLASS = `${styles['cell']} ${styles['piece']}`;

function Piece(props: {
  readonly row: ChessPieceRow;
  readonly rows: Accessor<readonly ChessPieceRow[]>;
  readonly orientation: Accessor<BoardOrientation>;
  readonly pieceSet: Accessor<PieceSetId>;
  readonly animator: PieceAnimator;
  readonly motion: Accessor<MotionPolicy>;
  readonly replacement: () => boolean;
}): JSX.Element {
  let el: HTMLDivElement | undefined;
  const square = createMemo(() => {
    props.rows();
    return props.row.square;
  });
  const code = createMemo(() => {
    props.rows();
    return props.row.code;
  });
  createEffect(
    () => ({
      sq: square(),
      o: props.orientation(),
      policy: untrack(props.motion),
      rows: untrack(props.rows),
      replacement: untrack(props.replacement),
    }),
    ({ sq, o, policy, rows, replacement }, prev) => {
      const node = el;
      if (node === undefined) return;
      const slide = prev?.o === o && policy.slides;
      props.animator.place(node, cellTransform(sq, o), {
        slide,
        durationMs: policy.durationMs,
        arrival: { rows, replacement },
      });
    }
  );
  onCleanup(() => {
    if (el !== undefined) props.animator.remove(el);
  });
  return (
    <div
      ref={el}
      class={PIECE_CLASS}
      data-piece={code()}
      style={{ 'background-image': figureBackground(code(), props.pieceSet()) }}
      data-piece-square={square()}
    >
      <HtmlPaintToken kind="piece" detail={code()} at={square()} />
    </div>
  );
}

export function StaticPiece(props: {
  readonly class: string;
  readonly code: PieceCode;
  readonly square: Square;
  readonly orientation: BoardOrientation;
  readonly pieceSet: PieceSetId;
  readonly token: 'piece' | 'capture-ghost' | 'premove-ghost';
}): JSX.Element {
  return (
    <div
      class={`${PIECE_CLASS} ${props.class}`}
      data-piece={props.code}
      data-piece-square={props.token === 'piece' ? props.square : undefined}
      style={{
        'background-image': figureBackground(props.code, props.pieceSet),
        transform: cellTransform(props.square, props.orientation),
      }}
    >
      <HtmlPaintToken
        kind={props.token}
        detail={props.code}
        at={props.square}
      />
    </div>
  );
}

function GhostPieces(props: {
  readonly captureGhost: Accessor<CaptureGhost | null>;
  readonly premoveGhosts: Accessor<readonly PremoveGhost[]>;
  readonly orientation: Accessor<BoardOrientation>;
  readonly pieceSet: Accessor<PieceSetId>;
}): JSX.Element {
  return (
    <>
      <Show when={props.captureGhost()}>
        {(ghost) => (
          <StaticPiece
            class={styles['captureGhost'] ?? ''}
            code={ghost().code}
            square={ghost().square}
            orientation={props.orientation()}
            pieceSet={props.pieceSet()}
            token="capture-ghost"
          />
        )}
      </Show>
      <For each={props.premoveGhosts()}>
        {(ghost) => (
          <StaticPiece
            class={styles['premoveGhost'] ?? ''}
            code={ghost.code}
            square={ghost.to}
            orientation={props.orientation()}
            pieceSet={props.pieceSet()}
            token="premove-ghost"
          />
        )}
      </For>
    </>
  );
}

export function ChessBoardPieces(props: ChessBoardPiecesProps): JSX.Element {
  bumpChessBoardRender('pieces');
  const pieceSet = (): PieceSetId => props.pieceSet?.() ?? 'carved';
  createEffect(
    () => ({ rows: props.rows(), replacement: untrack(props.replacement) }),
    (arrival) => {
      props.animator.arrive(arrival);
    }
  );
  createEffect(
    () => props.engaged(),
    (engaged) => {
      if (engaged) props.animator.interrupt();
    }
  );
  return (
    <div
      class={styles['contents']}
      aria-hidden="true"
      data-testid={chessBoardLayerTestId(props.boardTestId, 'pieces')}
    >
      <GhostPieces
        captureGhost={props.captureGhost}
        premoveGhosts={props.premoveGhosts}
        orientation={props.orientation}
        pieceSet={pieceSet}
      />
      <For each={props.rows()}>
        {(row) => (
          <Piece
            row={row}
            rows={props.rows}
            orientation={props.orientation}
            pieceSet={pieceSet}
            animator={props.animator}
            motion={props.motion}
            replacement={props.replacement}
          />
        )}
      </For>
    </div>
  );
}
