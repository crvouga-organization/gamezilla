import { useOptionalFramePort } from '@pkgs/clock-client-ts/solid';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { bindElementTargets } from '@pkgs/ui-root-client-ts/element-targets';
import {
  HistoryIcon,
  ListChecksIcon,
  ListIcon,
} from '@pkgs/ui-root-client-ts/icons';
import {
  createMeasure,
  type MeasureTarget,
} from '@pkgs/ui-root-client-ts/measure';
import { ResponsiveSurface } from '@pkgs/ui-root-client-ts/responsive-surface';
import {
  createScreenSlot,
  useStageReady,
} from '@pkgs/ui-root-client-ts/screen-slot';
import { ScrollView } from '@pkgs/ui-root-client-ts/scroll-view';
import { useThemeLayout } from '@pkgs/ui-root-client-ts/theme-context';
import { ToastStack } from '@pkgs/ui-root-client-ts/toast-stack';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { children, createMemo, createSignal, Show, untrack } from 'solid-js';
import {
  CommandSpace,
  GameCommandBar,
  useCommandSpace,
} from '../game-action-bar/index';
import { GameActions } from '../game-section/index';
import styles from './fixed-stage.module.css';
import {
  createGameResultDialog,
  GameResultDialog,
  ShowResultButton,
} from './game-result-dialog';
import layoutStyles from './game-session-layout.module.css';
import railStyles from './side-rail.module.css';

export type GameSessionAllMoves = {
  readonly label: JSX.Element;
  readonly onPress: () => void;
  readonly testId: string;
};

export type FixedGameSessionProps = {
  readonly activity?: 'play' | 'match' | 'puzzle' | undefined;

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
  readonly initialResultDismissed?: boolean | undefined;
  readonly onResultDismissedChange?: ((dismissed: boolean) => void) | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
};

function HistoryStrip(props: {
  readonly history: JSX.Element;
  readonly allMoves?: GameSessionAllMoves | undefined;
}): JSX.Element {
  return (
    <div
      class={styles['strip']}
      data-game-slot="history"
      data-component="GameStageStrip"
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

function StageInformation(props: StageInformationProps): JSX.Element {
  const { t } = useLingui();
  const status = createScreenSlot(() => props.source.status);
  const history = createScreenSlot(() => props.source.history);
  const showStatus = (): boolean =>
    ('status' in props.source &&
      props.source.activity !== 'puzzle' &&
      props.source.statusSpokenOnly !== true &&
      status.present()) ||
    (props.outcome.present() && !props.dialog.open());
  const hasHistory = (): boolean =>
    history.present() || props.source.allMoves !== undefined;
  return (
    <div
      class={`${styles['information']} ${railStyles['band']}`}
      data-game-information
      data-has-history={hasHistory() ? 'true' : undefined}
      data-has-status={showStatus() ? 'true' : undefined}
    >
      <Show when={props.source.statusSpokenOnly}>
        <div class="sr-only">{status.content()}</div>
      </Show>
      <Show when={showStatus()}>
        <div
          class={`${styles['status']} ${railStyles['status']}`}
          data-stage-status=""
          data-component="GameStageStatus"
        >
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
              {props.source.statusSpokenOnly === true ? null : status.content()}
              <Show when={props.outcome.present() && !props.dialog.open()}>
                <ShowResultButton state={props.dialog} />
              </Show>
            </div>
          </ScrollView>
        </div>
      </Show>
      <HistoryStrip
        history={history.content()}
        allMoves={props.source.allMoves}
      />
    </div>
  );
}

function StageCompanion(props: {
  readonly children?: JSX.Element;
}): JSX.Element {
  const companion = createScreenSlot(() => props.children);
  return (
    <Show when={companion.present()}>
      <div
        class={styles['companion']}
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
  readonly primary: ReturnType<typeof createScreenSlot>;
  readonly sheetActions: ReturnType<typeof createScreenSlot>;
  readonly actions: JSX.Element;
  readonly alerts: JSX.Element;
};

function FixedGameSessionSheet(props: SheetSlots): JSX.Element {
  return (
    <Show when={props.outcome.present()}>
      <GameResultDialog
        state={props.dialog}
        label={props.source.dialogLabel}
        dismissOnBackdrop={props.source.dismissOnBackdrop}
        outcome={props.outcome.content()}
        alerts={<Show when={props.dialog.open()}>{props.alerts}</Show>}
        primaryAction={
          <Show when={props.dialog.open()}>
            <Show when={props.primary.present()}>
              {props.primary.content()}
            </Show>
          </Show>
        }
        actions={
          <Show when={props.dialog.open()}>
            <Show
              when={props.source.activity === 'puzzle'}
              fallback={<GameActions>{props.actions}</GameActions>}
            >
              <Show when={props.sheetActions.present()}>
                <GameActions>{props.sheetActions.content()}</GameActions>
              </Show>
            </Show>
          </Show>
        }
      />
    </Show>
  );
}

type StageControlsProps = {
  readonly commandBar?: JSX.Element;
  readonly open: boolean;
  readonly primary: ReturnType<typeof createScreenSlot> | undefined;
  readonly actions: JSX.Element;
};

function StageControls(props: StageControlsProps): JSX.Element {
  return (
    <div
      class={styles['commands']}
      data-game-slot="controls"
      data-component="GameControls"
      data-bar=""
      data-empty={props.open ? 'true' : undefined}
      aria-hidden={props.open ? 'true' : undefined}
    >
      <Show when={!props.open}>
        {props.commandBar ?? (
          <GameCommandBar
            primary={
              props.primary?.present() ? props.primary.content() : undefined
            }
          >
            <GameActions>{props.actions}</GameActions>
          </GameCommandBar>
        )}
      </Show>
    </div>
  );
}

/**
 * A game in play, never scrolled. On a wide screen the board takes all the
 * room it can and one sidebar beside it holds everything else: the companion,
 * the players, the status, the moves and the commands. On a phone they sit
 * over and under the board. The result is a dialog, and alerts float.
 */
export function FixedGameSession(props: FixedGameSessionProps): JSX.Element {
  const stage = createMeasure('resize');
  const { layout } = useThemeLayout();
  const frame = useOptionalFramePort();
  const paints = () =>
    frame?.synchronizedWithPaint ?? document.documentElement.clientWidth > 0;
  const width = () => stage.width() || (paints() ? layout().width : 0);
  return (
    <CommandSpace value={width}>
      <SessionContent session={props} target={stage.target} />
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

function SessionStage(props: StageInformationProps): JSX.Element {
  const activity = untrack(() => props.source.activity);
  const ready = useStageReady(
    activity === 'play' || activity === 'match' ? 'after-controls' : 'immediate'
  );
  return (
    <div
      class={styles['stage']}
      data-game-slot="stage"
      aria-busy={ready() ? undefined : 'true'}
    >
      <Show when={ready()}>
        {props.source.children(
          <StageInformation
            source={props.source}
            outcome={props.outcome}
            dialog={props.dialog}
          />
        )}
      </Show>
    </div>
  );
}

function SessionContent(content: {
  session: FixedGameSessionProps;
  target: MeasureTarget;
}): JSX.Element {
  const props = untrack(() => content.session);
  const space = useCommandSpace();
  const outcome = createScreenSlot(() => props.sheet);
  const dialog = sessionResult(props, outcome.present);
  const primary = createScreenSlot(() => props.primaryAction);
  const sheetActions = createScreenSlot(() => props.sheetActions);
  const actions = children(() => props.actions);
  const alerts = children(() => props.notices);
  return (
    <div
      class={`${styles['fixed']} ${layoutStyles['compactFixed']} ${railStyles['railed']}`}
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
      <StageCompanion>{props.companion}</StageCompanion>
      <SessionStage source={props} outcome={outcome} dialog={dialog} />
      <StageControls
        open={dialog.open()}
        commandBar={props.commandBar}
        primary={props.primaryInResultOnly ? undefined : primary}
        actions={actions()}
      />
      <FixedGameSessionSheet
        source={props}
        outcome={outcome}
        dialog={dialog}
        primary={primary}
        sheetActions={sheetActions}
        actions={actions()}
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
export function StageDetails(props: {
  label: string;
  testId: string;
  task?: 'history' | 'seek';
  children: JSX.Element;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const everOpened = createMemo<boolean>((was) => was === true || open());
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
          onClose={() => setOpen(false)}
        >
          {props.children}
        </ResponsiveSurface>
      </Show>
    </>
  );
}
