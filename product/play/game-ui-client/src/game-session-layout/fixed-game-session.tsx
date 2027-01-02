import { useOptionalFramePort } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Button } from '@platform/ui-client/button';
import { bindElementTargets } from '@platform/ui-client/element-targets';
import { createFocusTarget } from '@platform/ui-client/focus';
import {
  HistoryIcon,
  ListChecksIcon,
  ListIcon,
} from '@platform/ui-client/icons';
import { createMeasure, type MeasureTarget } from '@platform/ui-client/measure';
import { ResponsiveSurface } from '@platform/ui-client/responsive-surface';
import {
  createScreenSlot,
  useStageReady,
} from '@platform/ui-client/screen-slot';
import { createScrollStop } from '@platform/ui-client/scroll-frame';
import { ScrollView } from '@platform/ui-client/scroll-view';
import { useThemeLayout } from '@platform/ui-client/theme-context';
import { ToastStack } from '@platform/ui-client/toast-stack';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  children,
  createContext,
  createMemo,
  createSignal,
  Show,
  untrack,
  useContext,
} from 'solid-js';
import {
  CommandSpace,
  CommandStageHeight,
  GameCommandBar,
  useCommandSpace,
} from '../game-action-bar/index';
import {
  GameBoardStage,
  type GameBoardStageProps,
} from '../game-board-stage/index';
import { GameActions } from '../game-section/index';
import companionStyles from './command-bar.module.css';
import styles from './fixed-stage.module.css';
import {
  BoardReplaces,
  createGameResultDialog,
  GameResultDialog,
  ShowResultButton,
  useBoardReplaces,
  useStageInView,
} from './game-result-dialog';
import layoutStyles from './game-session-layout.module.css';
import {
  PuzzleGuidanceProvider,
  useGuidanceTarget,
} from './game-stage-guidance';
import railStyles from './side-rail.module.css';
import './compact-play.css';

type GameSessionAllMoves = {
  readonly label: JSX.Element;
  readonly onPress: () => void;
  readonly testId: string;
};

export type FixedGameSessionProps = {
  readonly activity?: 'play' | 'match' | 'puzzle' | undefined;
  /** Private setup must mount before the public board is ready. */
  readonly preparing?: boolean | undefined;

  readonly children: (information: JSX.Element) => JSX.Element;
  readonly status?: JSX.Element;
  /** The companion's words already say it: `status` is for a listener only. */
  readonly statusSpokenOnly?: boolean | undefined;
  /** The companion: over the board on a phone, heading the sidebar on a wide screen. */
  readonly companion?: JSX.Element;
  readonly history?: JSX.Element;
  readonly allMoves?: GameSessionAllMoves | undefined;
  /** A complete GameCommandBar for features with grouped actions. */
  readonly commandBar?: JSX.Element;
  readonly primaryAction?: JSX.Element;
  /**
   * The bar already holds the next step in its row: `primaryAction` is for
   * the result dialog only, so it never arrives beside or above the row and
   * moves it.
   */
  readonly primaryInResultOnly?: boolean | undefined;
  readonly actions?: JSX.Element;
  readonly notices?: JSX.Element;
  readonly sheet?: JSX.Element;
  readonly sheetActions?: JSX.Element;
  readonly dismissOnBackdrop?: boolean;
  readonly dialogLabel?: string | undefined;
  readonly detailsOnly?: boolean | undefined;
  readonly initialResultDismissed?: boolean | undefined;
  readonly onResultDismissedChange?: ((dismissed: boolean) => void) | undefined;
  /** Another modal covers the controls and temporarily hides the result dialog. */
  readonly controlsCovered?: boolean | undefined;
  /** The controls paint first: the whole stage mounts in a turn of its own. */
  readonly deferStage?: boolean | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
};

type BoardSlots = {
  information: JSX.Element;
  deferBoard: boolean;
  seatCount: number | undefined;
};

const Slots = createContext<BoardSlots>({
  information: undefined,
  deferBoard: false,
  seatCount: undefined,
});

export type GameBoardTemplateProps = Omit<FixedGameSessionProps, 'children'> & {
  /** Keep one GameBoardSurface mounted while the surrounding slots change. */
  children: JSX.Element;
  /** Reserve the compact player rail before a deferred board mounts. */
  seatCount?: number | undefined;
  /** Playfield waits for the command bar before mounting expensive game input. */
  deferBoard?: boolean | undefined;
};

/** The same stage for live games, spectators, results, review and learning.
 * Consumers own move permissions, clocks, game state and command handlers.
 * The surface can be nested inside a game's own providers.
 */
export function GameBoardTemplate(props: GameBoardTemplateProps): JSX.Element {
  return (
    <FixedGameSession
      {...props}
      dataSet={
        (props.seatCount ?? 0) >= 3
          ? { ...props.dataSet, 'seats-3plus': 'true' }
          : props.dataSet
      }
    >
      {(information) => (
        <Slots
          value={{
            information,
            get seatCount() {
              return props.seatCount;
            },
            get deferBoard() {
              return props.deferBoard === true;
            },
          }}
        >
          {props.children}
        </Slots>
      )}
    </FixedGameSession>
  );
}

const CompanionTurn = createContext<Accessor<boolean>>(() => true);

export function useCompanionTurn(): Accessor<boolean> {
  return useContext(CompanionTurn);
}

export function useBoardReady(later: Accessor<boolean>): Accessor<boolean> {
  const replaces = useBoardReplaces();
  const slots = useContext(Slots);
  return useStageReady(
    !replaces && untrack(() => slots.deferBoard || later())
      ? 'after-controls'
      : 'immediate'
  );
}

/** Players and board tools share the template grid with status and history. */
export function GameBoardSurface(
  props: Omit<GameBoardStageProps, 'information' | 'preview' | 'previewLabel'>
): JSX.Element {
  const slots = useContext(Slots);
  return (
    <GameBoardStage
      {...props}
      seatCount={props.seatCount ?? slots.seatCount}
      information={slots.information}
    />
  );
}

function HistoryStrip(props: {
  readonly history: JSX.Element;
  readonly allMoves?: GameSessionAllMoves | undefined;
}): JSX.Element {
  return (
    <div
      class={styles['strip']}
      data-game-slot="history"
      data-component="GameStageStrip"
      data-has-all-moves={props.allMoves === undefined ? undefined : 'true'}
    >
      {props.history}
      <Show when={props.allMoves}>
        {(all) => (
          <Button
            title={all().label}
            icon={ListIcon}
            variant="ghost"
            intent="primary"
            size="sm"
            onClick={() => all().onPress()}
            dataSet={{ testid: all().testId, 'all-moves': 'true' }}
          />
        )}
      </Show>
    </div>
  );
}

type StageInformationProps = {
  source: FixedGameSessionProps;
  outcome: ReturnType<typeof createScreenSlot>;
  dialog: ReturnType<typeof createGameResultDialog>;
};

function useResultTrigger(props: StageInformationProps) {
  const trigger = createFocusTarget();
  let reopened = false;
  createSteadyEffect(
    () => (props.outcome.present() ? props.dialog.open() : undefined),
    (open, wasOpen) => {
      if (open === false && reopened) trigger.focus({ preventScroll: true });
      reopened = open === true && wasOpen === false;
    }
  );
  return trigger.target;
}

function createStageStatus(props: StageInformationProps) {
  const status = createScreenSlot(() => props.source.status);
  const showResult = () => props.outcome.present() && !props.dialog.open();
  const showStatus = (): boolean =>
    ('status' in props.source &&
      props.source.activity !== 'puzzle' &&
      props.source.statusSpokenOnly !== true &&
      status.present()) ||
    showResult();
  const reserveStatus = () =>
    showStatus() ||
    (props.source.activity === 'match' && props.outcome.present());
  return { status, showResult, showStatus, reserveStatus };
}

function useStageInformation(props: StageInformationProps) {
  const turn = createStageStatus(props);
  const history = createScreenSlot(() => props.source.history);
  const hasHistory = () =>
    history.present() || props.source.allMoves !== undefined;
  const guidance = useGuidanceTarget(
    () =>
      props.source.activity === 'puzzle' &&
      !hasHistory() &&
      !turn.reserveStatus() &&
      !props.outcome.present()
  );
  const statusRoom = createMemo<boolean>(
    (before) =>
      turn.reserveStatus() ||
      (before === true && props.source.activity !== 'puzzle')
  );
  return { turn, history, hasHistory, guidance, statusRoom };
}

function StageInformation(props: StageInformationProps): JSX.Element {
  const { t } = useLingui();
  const resultTrigger = useResultTrigger(props);
  const { turn, history, hasHistory, guidance, statusRoom } =
    useStageInformation(props);
  const { status, showResult, showStatus, reserveStatus } = turn;
  return (
    <div
      ref={guidance}
      class={`${styles['information']} ${layoutStyles['band']}`}
      data-game-information
      data-has-history={hasHistory() ? 'true' : undefined}
      data-has-status={statusRoom() ? 'true' : undefined}
    >
      <HistoryStrip
        history={history.content()}
        allMoves={props.source.allMoves}
      />
      <Show when={props.source.statusSpokenOnly}>
        <div class="sr-only">{status.content()}</div>
      </Show>
      <Show when={reserveStatus()}>
        <div
          class={`${styles['status']} ${railStyles['status']}`}
          data-stage-status=""
          data-has-result={props.outcome.present() ? 'true' : undefined}
          data-component="GameStageStatus"
        >
          <Show when={showStatus()}>
            <ScrollView
              role="region"
              aria-label={t`Game status`}
              grow
              fill
              hideScrollbar
              flushEdge={false}
              edgeInset={false}
            >
              <div class={`${styles['statusLine']} ${railStyles['line']}`}>
                {props.source.statusSpokenOnly === true
                  ? null
                  : status.content()}
                <Show when={showResult()}>
                  <ShowResultButton
                    state={props.dialog}
                    focusTarget={resultTrigger}
                  />
                </Show>
              </div>
            </ScrollView>
          </Show>
        </div>
      </Show>
    </div>
  );
}

function StageCompanion(props: {
  readonly children?: JSX.Element;
}): JSX.Element {
  const companion = createScreenSlot(() => props.children);
  const scroll = createScrollStop();
  return (
    <Show when={companion.present()}>
      <div
        class={`${styles['companion']} ${companionStyles['compact']}`}
        ref={scroll.ref}
        tabindex={scroll.tabIndex()}
        data-game-slot="companion"
        data-component="GameStageCompanion"
      >
        {companion.content()}
      </div>
    </Show>
  );
}

type SheetSlots = {
  readonly source: FixedGameSessionProps;
  readonly outcome: ReturnType<typeof createScreenSlot>;
  readonly dialog: ReturnType<typeof createGameResultDialog>;
  readonly alerts: JSX.Element;
};

function FixedGameSessionSheet(props: SheetSlots): JSX.Element {
  const primary = createScreenSlot(() =>
    props.dialog.open() && !props.source.detailsOnly
      ? props.source.primaryAction
      : undefined
  );
  const sheetActions = createScreenSlot(() =>
    props.dialog.open() ? props.source.sheetActions : undefined
  );
  return (
    <Show when={props.outcome.present() && !props.source.controlsCovered}>
      <GameResultDialog
        state={props.dialog}
        label={props.source.dialogLabel}
        dismissOnBackdrop={props.source.dismissOnBackdrop}
        outcome={props.outcome.content()}
        alerts={<Show when={props.dialog.open()}>{props.alerts}</Show>}
        primaryAction={
          <Show when={primary.present()}>{primary.content()}</Show>
        }
        actions={
          <Show when={props.dialog.open() && !props.source.detailsOnly}>
            <Show
              when={
                props.source.activity === 'puzzle' || sheetActions.present()
              }
              fallback={<GameActions>{props.source.actions}</GameActions>}
            >
              <Show when={sheetActions.present()}>
                <GameActions>{sheetActions.content()}</GameActions>
              </Show>
            </Show>
          </Show>
        }
      />
    </Show>
  );
}

type StageControlsProps = {
  readonly source: FixedGameSessionProps;
  readonly covered: boolean;
  readonly includePrimary: boolean;
};

function StageControls(props: StageControlsProps): JSX.Element {
  const primary = createScreenSlot(() =>
    props.includePrimary ? props.source.primaryAction : undefined
  );
  return (
    <div
      class={styles['commands']}
      data-game-slot="controls"
      data-component="GameControls"
      data-bar=""
      data-controls-covered={
        props.source.controlsCovered ||
        ((props.source.detailsOnly || props.source.activity === 'match') &&
          props.covered)
          ? ''
          : undefined
      }
      inert={props.covered ? true : undefined}
      aria-hidden={props.covered ? 'true' : undefined}
    >
      {props.source.commandBar ?? (
        <GameCommandBar
          primary={primary.present() ? primary.content() : undefined}
        >
          <GameActions>{props.source.actions}</GameActions>
        </GameCommandBar>
      )}
    </div>
  );
}

/** Holds the fixed-stage box geometry while private match data loads. */
export function FixedStageShell(props: {
  readonly pending?: JSX.Element | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Show when={props.pending} fallback={props.children}>
      {(loading) => (
        <div
          class={`${styles['fixed']} ${layoutStyles['compactFixed']} ${railStyles['railed']} ${layoutStyles['stage']}`}
          data-game-fixed="true"
        >
          {loading()}
        </div>
      )}
    </Show>
  );
}

const TOP_BAR_ROOM = 48;

/** Players, moves and status precede the board. Commands sit below or beside it. */
export function FixedGameSession(props: FixedGameSessionProps): JSX.Element {
  const stage = createMeasure('resize');
  const { layout } = useThemeLayout();
  const frame = useOptionalFramePort();
  const paints = () =>
    frame?.synchronizedWithPaint ?? document.documentElement.clientWidth > 0;
  const width = () => stage.width() || (paints() ? layout().width : 0);
  const height = () =>
    stage.height() || (paints() ? layout().height - TOP_BAR_ROOM : 0);
  return (
    <CommandSpace value={width}>
      <CommandStageHeight value={height}>
        <SessionContent session={props} target={stage.target} />
      </CommandStageHeight>
    </CommandSpace>
  );
}

function sessionResult(props: FixedGameSessionProps, present: () => boolean) {
  return createGameResultDialog(present, {
    get initialDismissed() {
      return props.initialResultDismissed;
    },
    onDismissChange: (dismissed) => props.onResultDismissedChange?.(dismissed),
  });
}

function useSessionStageReady(source: FixedGameSessionProps) {
  const activity = untrack(() => source.activity);
  return useStageReady(
    !untrack(() => source.preparing) &&
      (activity === 'play' ||
        activity === 'match' ||
        activity === 'puzzle' ||
        untrack(() => source.deferStage) === true)
      ? 'after-controls'
      : 'immediate'
  );
}

function SessionStage(
  props: StageInformationProps & { readonly ready: boolean }
): JSX.Element {
  const { leaving, show } = useStageInView();
  return (
    <div
      ref={show}
      class={styles['stage']}
      data-game-slot="stage"
      aria-busy={props.ready ? undefined : 'true'}
      inert={props.ready ? undefined : true}
    >
      <Show when={props.ready} fallback={leaving}>
        <BoardReplaces leaving={leaving}>
          <PuzzleGuidanceProvider>
            {props.source.children(
              <StageInformation
                source={props.source}
                outcome={props.outcome}
                dialog={props.dialog}
              />
            )}
          </PuzzleGuidanceProvider>
        </BoardReplaces>
      </Show>
    </div>
  );
}

function useSessionTurns(props: FixedGameSessionProps) {
  const ready = useSessionStageReady(props);
  const companion = () =>
    props.activity !== 'puzzle' || ready() ? props.companion : undefined;
  const companionTurn = useStageReady(
    untrack(() => props.activity) === 'play' ? 'after-board' : 'immediate'
  );
  return { ready, companion, companionTurn };
}

function SessionContent(content: {
  session: FixedGameSessionProps;
  target: MeasureTarget;
}): JSX.Element {
  const props = untrack(() => content.session);
  const space = useCommandSpace();
  const outcome = createScreenSlot(() => props.sheet);
  const dialog = sessionResult(props, outcome.present);
  const alerts = children(() => props.notices);
  const covered = (): boolean =>
    dialog.open() || props.controlsCovered === true;
  const { ready, companion, companionTurn } = useSessionTurns(props);
  return (
    <div
      class={`${styles['fixed']} ${layoutStyles['compactFixed']} ${railStyles['railed']} ${layoutStyles['stage']}`}
      ref={bindElementTargets({ measureTarget: content.target })}
      data-game-fixed="true"
      data-bottom-actions={
        props.activity === 'match' ||
        (props.activity === 'play' && !space.separated())
          ? ''
          : undefined
      }
      {...dataAttrs({ component: 'GameSessionLayout', ...props.dataSet })}
    >
      <CompanionTurn value={companionTurn}>
        <StageCompanion>{companion()}</StageCompanion>
      </CompanionTurn>
      <SessionStage
        source={props}
        outcome={outcome}
        dialog={dialog}
        ready={ready()}
      />
      <StageControls
        source={props}
        covered={covered()}
        includePrimary={props.primaryInResultOnly !== true}
      />
      <FixedGameSessionSheet
        source={props}
        outcome={outcome}
        dialog={dialog}
        alerts={alerts()}
      />
      <Show when={!dialog.open()}>
        <ToastStack
          placement="above-commands"
          dataSet={{ component: 'GameSessionNotices' }}
        >
          {alerts()}
        </ToastStack>
      </Show>
    </div>
  );
}

/** Review tools and records can be opened without resizing the playing surface. */
export function StageDetails(
  props: {
    label: string;
    testId: string;
    task?: 'history' | 'seek';
  } & (
    | { children: JSX.Element }
    | { editor: (close: () => void) => JSX.Element }
  )
): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const everOpened = createMemo<boolean>((was) => was === true || open());
  const close = () => setOpen(false);
  return (
    <>
      <Button
        title={props.label}
        icon={props.task === 'seek' ? ListChecksIcon : HistoryIcon}
        size="sm"
        variant="outline"
        intent="neutral"
        aria-haspopup="dialog"
        aria-expanded={open()}
        dataSet={{ testid: props.testId }}
        onClick={() => setOpen(true)}
      />
      <Show when={everOpened()}>
        <ResponsiveSurface
          closeDataSet={{ testid: `${props.testId}-close` }}
          visible={open()}
          title={props.label}
          onClose={close}
        >
          {'editor' in props ? props.editor(close) : props.children}
        </ResponsiveSurface>
      </Show>
    </>
  );
}
