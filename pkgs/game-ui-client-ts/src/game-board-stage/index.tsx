import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { createScreenSlot } from '@pkgs/ui-root-client-ts/screen-slot';
import { createScrollStop } from '@pkgs/ui-root-client-ts/scroll-frame';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  Show,
  useContext,
} from 'solid-js';
import precision from '../game-screen/game-screen.module.css';
import { GameStageOverlayFrame } from '../game-stage-overlay/index';
import styles from '../game-ui.module.css';
import { GameBoardPreviewContext } from './board-presentation';
import componentStyles from './game-board-stage.module.css';
import { createStageRoomFit } from './room-fit';
import { createCompositeFit, createViewportSquareFit } from './viewport-fit';

export {
  GameBoardPreviewContext,
  useGameBoardPreview,
} from './board-presentation';

type Refusal = { readonly owner: object; readonly reason: string };

type RefusalDesk = {
  readonly show: (owner: object, reason: string) => void;
  readonly drop: (owner: object) => void;
};

const BoardRefusalDesk = createContext<RefusalDesk | null>(null);

function createBoardRefusals(): {
  readonly desk: RefusalDesk;
  readonly reason: Accessor<string | null>;
} {
  const [shown, setShown] = createSignal<Refusal | null>(null);
  return {
    desk: {
      show: (owner, reason) => setShown({ owner, reason }),
      drop: (owner) => setShown((now) => (now?.owner === owner ? null : now)),
    },
    reason: () => shown()?.reason ?? null,
  };
}

function DeskRefusal(props: {
  readonly desk: RefusalDesk;
  readonly reason: string;
}): JSX.Element {
  const owner = {};
  createEffect(
    () => props.reason,
    (reason) => {
      props.desk.show(owner, reason);
    }
  );
  onCleanup(() => props.desk.drop(owner));
  return null;
}

/**
 * `BoardRefusal` -- the one way a board says why a move was refused
 * (`That wall would block every path.`). Render it anywhere inside the board
 * while the refusal stands and remove it when the next move is made. On a
 * stage it is drawn in the board's feedback line, which every viewport shows
 * and a screen reader hears, never in guidance that a phone hides; outside a
 * stage it is a status line where it was written.
 *
 * @example
 * ```tsx
 * <Show when={refusal()}>{(reason) => <BoardRefusal reason={reason()} />}</Show>
 * ```
 */
export function BoardRefusal(props: { readonly reason: string }): JSX.Element {
  const desk = useContext(BoardRefusalDesk);
  return (
    <Show
      when={desk}
      fallback={
        <p class="text textCaption" role="status" data-board-refusal="">
          {props.reason}
        </p>
      }
    >
      {(found) => <DeskRefusal desk={found()} reason={props.reason} />}
    </Show>
  );
}

export type GameBoardStageProps = {
  /** Number of participants in the game, including the viewer's seat. */
  seatCount?: number | undefined;
  /**
   * Everyone at the table, as one list: side by side above the board on a
   * phone, one under another in the panel beside a wide board.
   */
  players?: JSX.Element;
  children: JSX.Element;
  /**
   * Covers the board with additional content, such as its result.
   */
  overlay?: JSX.Element | undefined;
  /**
   * A short reason for the last move, drawn on the board. It takes no
   * space, so the board stays where it was, and it is not an alert card.
   * A board's own `BoardRefusal` is drawn here too, when this is empty.
   */
  feedback?: JSX.Element | undefined;
  /** A thumbnail of the board, before there is play to show. */
  preview?: boolean | undefined;
  /** Under the thumbnail, what it is (`Board preview`). */
  previewLabel?: JSX.Element | undefined;
  /** Fit square content and its chrome on larger viewports, with a target floor. */
  viewportFit?: 'square' | undefined;
  /**
   * On one column, start at the column's edge (the game title's) instead of
   * its centre. Absent: centred.
   */
  align?: 'start' | undefined;
  /** A composite board lays out its own tools inside the fixed board area. */
  workspace?: boolean | undefined;
  /** The status and the moves, over everything; beside the board when wide. */
  information?: JSX.Element;
  /** Tools for the current position, below the board. */
  tools?: JSX.Element;
  dataSet?: ComponentDataSet | undefined;
};

function createBoardFit(
  fit: () => GameBoardStageProps['viewportFit'],
  preview: () => boolean,
  workspace: () => boolean
) {
  const [root, setRoot] = createSignal<HTMLDivElement>();
  const [surface, setSurface] = createSignal<HTMLDivElement>();
  const [content, setContent] = createSignal<HTMLDivElement>();
  const square = (): boolean => fit() === 'square' && !preview();
  const limit = createViewportSquareFit(root, square, surface, content);
  const [narrowed, setNarrowed] = createSignal(false);
  const room = createStageRoomFit(
    root,
    surface,
    createMemo(() => (workspace() ? undefined : content())),
    setNarrowed
  );
  createCompositeFit(surface, content);
  return { setRoot, setSurface, setContent, limit, room, narrowed };
}

/** Fits the board and player information into the available play area. */
export function GameBoardStage(props: GameBoardStageProps): JSX.Element {
  const players = createScreenSlot(() => props.players);
  const tools = createScreenSlot(() => props.tools);
  const overlay = createScreenSlot(() => props.overlay);
  const feedback = createScreenSlot(() => props.feedback);
  const preview = (): boolean => props.preview === true;
  const workspace = (): boolean => props.workspace === true;
  const { setRoot, setSurface, setContent, limit, room, narrowed } =
    createBoardFit(() => props.viewportFit, preview, workspace);
  return (
    <div
      ref={setRoot}
      class={[
        `${styles['boardStage']} ${precision['board']}`,
        {
          [componentStyles['start'] ?? '']: props.align === 'start',
        },
      ]}
      data-preview={String(props.preview === true)}
      data-seat-count={props.seatCount}
      data-viewport-fit={props.viewportFit}
      style={{
        '--game-board-fit': limit() === undefined ? undefined : `${limit()}px`,
        '--game-board-room': room() === undefined ? undefined : `${room()}px`,
      }}
      data-game-board-stage
      data-board-narrowed={narrowed() ? 'true' : undefined}
      data-board-workspace={workspace() ? 'true' : undefined}
      {...dataAttrs({ component: 'GameBoardStage', ...props.dataSet })}
    >
      {props.information}
      <Show when={players.present()}>
        <PlayerRegion>{players.content()}</PlayerRegion>
      </Show>
      <BoardRegion
        surface={setSurface}
        content={setContent}
        preview={preview}
        overlay={overlay}
        feedback={feedback}
      >
        {props.children}
      </BoardRegion>
      <Show when={tools.present()}>
        <div class={componentStyles['tools']} data-game-tools>
          {tools.content()}
        </div>
      </Show>
      <Show when={props.preview === true && props.previewLabel}>
        <p class={`${styles['previewLabel']} text textCaption`}>
          {props.previewLabel}
        </p>
      </Show>
    </div>
  );
}

function PlayerRegion(props: { children: JSX.Element }) {
  const { t } = useLingui();
  const scroll = createScrollStop();
  return (
    <div
      class={componentStyles['players']}
      data-game-players=""
      role="region"
      aria-label={t`Players`}
      ref={scroll.ref}
      tabindex={scroll.tabIndex()}
    >
      {props.children}
    </div>
  );
}

function BoardFeedback(props: {
  feedback: ReturnType<typeof createScreenSlot>;
  refusal: () => string | null;
}): JSX.Element {
  return (
    <Show
      when={props.feedback.present()}
      fallback={
        <Show when={props.refusal()}>
          {(reason) => (
            <div
              class={`${componentStyles['feedback']} text textCaption`}
              role="status"
              data-game-board-feedback=""
              data-board-refusal=""
            >
              {reason()}
            </div>
          )}
        </Show>
      }
    >
      <div class={componentStyles['feedback']} data-game-board-feedback="">
        {props.feedback.content()}
      </div>
      <Show when={props.refusal()}>
        {(reason) => (
          <p class="sr-only" role="status" data-board-refusal="">
            {reason()}
          </p>
        )}
      </Show>
    </Show>
  );
}

function BoardRegion(props: {
  surface: (element: HTMLDivElement) => void;
  content: (element: HTMLDivElement) => void;
  preview: () => boolean;
  overlay: ReturnType<typeof createScreenSlot>;
  feedback: ReturnType<typeof createScreenSlot>;
  children: JSX.Element;
}): JSX.Element {
  const refusals = createBoardRefusals();
  const refused = (): boolean =>
    props.feedback.present() || refusals.reason() !== null;
  return (
    <div
      ref={props.surface}
      class={`${styles['board']} ${componentStyles['region']}`}
      data-game-board
      data-has-feedback={refused() ? 'true' : undefined}
    >
      <div
        ref={props.content}
        class={[
          componentStyles['content'],
          { relative: props.overlay.present() },
        ]}
        data-game-board-content
      >
        <GameBoardPreviewContext value={props.preview}>
          <BoardRefusalDesk value={refusals.desk}>
            {props.children}
          </BoardRefusalDesk>
        </GameBoardPreviewContext>
        <Show when={props.overlay.present()}>
          <GameStageOverlayFrame>
            {props.overlay.content()}
          </GameStageOverlayFrame>
        </Show>
      </div>
      <BoardFeedback feedback={props.feedback} refusal={refusals.reason} />
    </div>
  );
}

export function playfieldPlan(
  kind:
    | 'square-grid'
    | 'card-table'
    | 'board-and-rack'
    | 'board-and-reserves'
    | 'puzzle'
    | undefined
) {
  return {
    fit: kind === 'square-grid' ? ('square' as const) : undefined,
    workspace: kind !== undefined && kind !== 'square-grid',
  };
}
