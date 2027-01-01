import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { createFrameResizeObserver } from '@platform/ui-client/observe-element-resize';
import { createScreenSlot } from '@platform/ui-client/screen-slot';
import { createScrollStop } from '@platform/ui-client/scroll-frame';
import { SwapText } from '@platform/ui-client/text';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  createSignal,
  onCleanup,
  Show,
  useContext,
} from 'solid-js';
import precision from '../game-screen/game-screen.module.css';
import { GameStageOverlayFrame } from '../game-stage-overlay/index';
import styles from '../game-ui.module.css';
import componentStyles from './game-board-stage.module.css';
import { createStageRoomFit } from './room-fit';
import { createCompositeFit, createViewportSquareFit } from './viewport-fit';

export const GameBoardPreviewContext = createContext<Accessor<boolean>>(
  () => false
);

export function useGameBoardPreview(): Accessor<boolean> {
  return useContext(GameBoardPreviewContext);
}

export function createBoardArrival(
  present: Accessor<boolean>
): Accessor<boolean> {
  const phase = createMemo<'empty' | 'present' | 'arrived'>((previous) => {
    if (!present()) return 'empty';
    return previous === 'empty' ? 'arrived' : (previous ?? 'present');
  });
  return () => phase() === 'arrived';
}

export type BoardRefusalProps = {
  /** Why the last press changed nothing, in words. */
  readonly reason: string;
  readonly dataSet?: ComponentDataSet | undefined;
};

type Refusal = BoardRefusalProps & { readonly owner: object };

type RefusalDesk = {
  readonly show: (refusal: Refusal) => void;
  readonly drop: (owner: object) => void;
};

const BoardRefusalDesk = createContext<RefusalDesk | null>(null);

function createBoardRefusals(): {
  readonly desk: RefusalDesk;
  readonly shown: Accessor<Refusal | null>;
} {
  const [shown, setShown] = createSignal<Refusal | null>(null);
  return {
    desk: {
      show: setShown,
      drop: (owner) => setShown((now) => (now?.owner === owner ? null : now)),
    },
    shown,
  };
}

function DeskRefusal(props: {
  readonly desk: RefusalDesk;
  readonly refusal: BoardRefusalProps;
}): JSX.Element {
  const owner = {};
  createSteadyEffect(
    () => ({
      owner,
      reason: props.refusal.reason,
      dataSet: props.refusal.dataSet,
    }),
    (refusal) => {
      props.desk.show(refusal);
    }
  );
  onCleanup(() => props.desk.drop(owner));
  return null;
}

/**
 * `BoardRefusal` -- the one way a board says why a move was refused
 * (`That wall would block every path.`). Render it anywhere inside the board
 * while the refusal stands and remove it when the next move is made. On a
 * stage the screen reader announces it in the board's feedback line. The
 * line uses the space above or below the surface when it fits. Otherwise
 * it stays away from the press it answers. Outside a stage it floats over
 * the playing surface that holds it, or stands where it was written.
 *
 * @example
 * ```tsx
 * <Show when={refusal()}>{(reason) => <BoardRefusal reason={reason()} />}</Show>
 * ```
 */
export function BoardRefusal(props: BoardRefusalProps): JSX.Element {
  const desk = useContext(BoardRefusalDesk);
  return (
    <Show
      when={desk}
      fallback={
        <p
          class={`${componentStyles['refusal']} text textCaption`}
          role="status"
          data-board-refusal=""
          {...dataAttrs(props.dataSet)}
        >
          <SwapText>{props.reason}</SwapText>
        </p>
      }
    >
      {(found) => <DeskRefusal desk={found()} refusal={props} />}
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
  /** Move history and game status above the board. */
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
  let latestRoom: number | undefined;
  const room = createStageRoomFit(
    root,
    surface,
    createMemo(() => (workspace() ? undefined : content())),
    {
      onNarrowed: setNarrowed,
      onLimit: (fit) => {
        latestRoom = fit;
      },
    }
  );
  createCompositeFit(surface, content, () => latestRoom);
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
      <Show when={players.present()}>
        <PlayerRegion>{players.content()}</PlayerRegion>
      </Show>
      {props.information}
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

type Press = Accessor<number | null>;

function playingSurface(region: HTMLElement): HTMLElement | undefined {
  const surfaces = region.querySelectorAll<HTMLElement>('[data-game-surface]');
  return Array.from(surfaces).find((surface) => surface.offsetHeight > 0);
}

function placeFeedback(
  region: HTMLElement,
  line: HTMLElement,
  pressed: number | null
): void {
  const surface = playingSurface(region);
  if (!surface) return;
  const frame = region.getBoundingClientRect();
  const board = surface.getBoundingClientRect();
  const above = board.top - frame.top;
  const below = frame.bottom - board.bottom;
  const height = line.getBoundingClientRect().height;
  const low =
    pressed !== null &&
    pressed > board.top + board.height / 2 &&
    pressed <= board.bottom;
  const fitsAbove = height > 0 && above >= height;
  const fitsBelow = height > 0 && below >= height;
  const top = fitsAbove === fitsBelow ? low : fitsAbove;
  const inset = (top ? above : below) - height;
  line.dataset['edge'] = top ? 'top' : 'bottom';
  line.style.setProperty(
    '--feedback-inset',
    `${Math.max(0, Math.floor(inset))}px`
  );
}

function followFeedback(line: HTMLElement, pressed: number | null) {
  const region = line.parentElement;
  const view = line.ownerDocument.defaultView;
  if (!region || !view) return undefined;
  const place = () => placeFeedback(region, line, pressed);
  place();
  const observer = createFrameResizeObserver(view, place);
  observer?.observe(region);
  observer?.observe(line);
  if (region.firstElementChild) observer?.observe(region.firstElementChild);
  return () => observer?.disconnect();
}

function FeedbackLine(props: {
  pressed: Press;
  refusal?: Refusal | undefined;
  children: JSX.Element;
}): JSX.Element {
  const [line, setLine] = createSignal<HTMLDivElement>();
  createSteadyEffect(
    () => [line(), props.refusal, props.pressed()] as const,
    ([element, , pressed]) =>
      element === undefined ? undefined : followFeedback(element, pressed)
  );
  return (
    <div
      ref={setLine}
      class={`${componentStyles['feedback']} text textCaption`}
      role={props.refusal === undefined ? undefined : 'status'}
      data-game-board-feedback=""
      data-board-refusal={props.refusal === undefined ? undefined : ''}
      {...dataAttrs(props.refusal?.dataSet)}
    >
      {props.children}
    </div>
  );
}

function BoardFeedback(props: {
  feedback: ReturnType<typeof createScreenSlot>;
  refusal: Accessor<Refusal | null>;
  pressed: Press;
}): JSX.Element {
  return (
    <Show
      when={props.feedback.present()}
      fallback={
        <Show when={props.refusal()}>
          {(refusal) => (
            <FeedbackLine pressed={props.pressed} refusal={refusal()}>
              <SwapText>{refusal().reason}</SwapText>
            </FeedbackLine>
          )}
        </Show>
      }
    >
      <FeedbackLine pressed={props.pressed}>
        {props.feedback.content()}
      </FeedbackLine>
      <Show when={props.refusal()}>
        {(refusal) => (
          <p class="sr-only" role="status" data-board-refusal="">
            {refusal().reason}
          </p>
        )}
      </Show>
    </Show>
  );
}

function createPress(): {
  readonly at: Press;
  readonly watch: (region: HTMLElement) => void;
} {
  const [at, setAt] = createSignal<number | null>(null);
  return {
    at,
    watch: (region) =>
      region.addEventListener('pointerdown', (event) => setAt(event.clientY), {
        capture: true,
        passive: true,
      }),
  };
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
  const preview = createMemo(() => props.preview());
  const press = createPress();
  const refused = (): boolean =>
    props.feedback.present() || refusals.shown() !== null;
  return (
    <div
      ref={(element) => {
        press.watch(element);
        props.surface(element);
      }}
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
        <GameBoardPreviewContext value={preview}>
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
      <BoardFeedback
        feedback={props.feedback}
        refusal={refusals.shown}
        pressed={press.at}
      />
    </div>
  );
}

export function playfieldPlan(
  kind:
    | 'square-grid'
    | 'card-table'
    | 'board-and-rack'
    | 'board-and-reserves'
    | 'arena'
    | 'puzzle'
    | undefined
) {
  return {
    fit: kind === 'square-grid' ? ('square' as const) : undefined,
    workspace: kind !== undefined && kind !== 'square-grid' && kind !== 'arena',
  };
}

export type SessionPosition = {
  readonly roundId?: string | undefined;
  readonly position: string;
  readonly status: string;
  readonly turn: string;
  readonly outcome: string;
  readonly ply: number;
  readonly canMove: boolean;
};
export type MatchPosition = {
  id: string;
  canMove: boolean;
  current: boolean;
  daily: boolean;
  revision: number;
  position: string;
  shown: string;
  outcome: string;
  reason: string;
};

export function sessionData(state: SessionPosition | undefined) {
  const testid = 'game-session-public';
  if (!state) return { testid };
  return {
    testid,
    state: JSON.stringify(state),
    fen: state.position,
    status: state.status,
    turn: state.turn,
    outcome: state.outcome,
    ply: String(state.ply),
    canmove: String(state.canMove),
  };
}

export function matchData(game: MatchPosition | undefined) {
  if (!game) return undefined;
  return {
    testid: 'multiplayer-game',
    'game-id': game.id,
    'can-move': String(game.canMove),
    'board-takes-moves': String(game.canMove && game.current),
    daily: String(game.daily),
    revision: String(game.revision),
    fen: game.position,
    'shown-position': game.shown,
    outcome: game.outcome,
    reason: game.reason,
  };
}
