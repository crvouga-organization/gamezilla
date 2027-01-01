import { useOptionalTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Button } from '@platform/ui-client/button';
import type { FocusTarget } from '@platform/ui-client/focus';
import { CrownIcon } from '@platform/ui-client/icons';
import { ResponsiveSurface } from '@platform/ui-client/responsive-surface';
import { useSurfaceStackOptional } from '@platform/ui-client/surface-stack';
import { ToastStack } from '@platform/ui-client/toast-stack';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  createSignal,
  untrack,
  useContext,
} from 'solid-js';
import styles from './game-result-dialog.module.css';
import offerStyles from './game-result-offer.module.css';

export type GameResultDialogState = {
  readonly open: Accessor<boolean>;
  readonly close: () => void;
  readonly reopen: () => void;
};

export type GameResultDialogOptions = {
  readonly initialDismissed?: boolean | undefined;
  readonly onDismissChange?: ((dismissed: boolean) => void) | undefined;
};

export function createGameResultDialog(
  present: Accessor<boolean>,
  options?: GameResultDialogOptions
): GameResultDialogState {
  const [dismissed, setDismissed] = createSignal(
    untrack(() => options?.initialDismissed === true)
  );
  const update = (next: boolean) => {
    setDismissed(next);
    options?.onDismissChange?.(next);
  };
  createSteadyEffect(present, (now, previous) => {
    if (previous !== undefined && !now) update(false);
  });
  return {
    open: () => present() && !dismissed(),
    close: () => update(true),
    reopen: () => update(false),
  };
}

/**
 * `GameResultDialog` -- how a game ended, as a dialog over the final board
 * (centred in the screen at every width): the outcome card and what to do next
 * together, so the end of a game is an event and never a strip squeezed in
 * beside the board. The main screen's commands stay visible in their bar
 * behind the scrim while the dialog is open; closing it makes them interactive
 * again and `Show result` opens the dialog again. The board under it never
 * moves.
 */
export function GameResultDialog(props: {
  readonly state: GameResultDialogState;
  /** Accessible dialog label. Defaults to localized "Game over". */
  readonly label?: string | undefined;
  /** Whether clicking the dimmed backdrop dismisses the dialog. */
  readonly dismissOnBackdrop?: boolean | undefined;
  /** The outcome card (`GameResultCard`). */
  readonly outcome: JSX.Element;
  /** The session's alerts (a refused rematch), as toasts over the dialog. */
  readonly alerts?: JSX.Element | undefined;
  /** Promoted high-intent primary CTA above secondary actions. */
  readonly primaryAction?: JSX.Element | undefined;
  /** The next actions, moved here from the bar while the dialog is open. */
  readonly actions: JSX.Element;
  /** Quieter ways on (other options, ratings), under the commands. */
  readonly footer?: JSX.Element | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <ResponsiveSurface
      visible={props.state.open()}
      onClose={() => props.state.close()}
      label={props.label ?? t`Game over`}
      presentation="modal"
      size="small"
      cues={{ close: 'modal-close' }}
      dismissOnBackdrop={props.dismissOnBackdrop}
      closeDataSet={{ testid: 'game-result-close' }}
      dataSet={{ component: 'GameResultDialog' }}
    >
      <div class={`${styles['body']} ${offerStyles['body']}`}>
        {props.outcome}
        <ToastStack placement="dialog">{props.alerts}</ToastStack>
        <div class={styles['next']}>
          <div class={styles['primary']}>{props.primaryAction}</div>
          <div class={styles['actions']}>{props.actions}</div>
          <div class={styles['footer']}>{props.footer}</div>
        </div>
      </div>
    </ResponsiveSurface>
  );
}

/** The way back to the outcome once its dialog is closed. */
export function ShowResultButton(props: {
  readonly state: GameResultDialogState;
  readonly focusTarget?: FocusTarget | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <span {...dataAttrs({ component: 'GameShowResult' })}>
      <Button
        title={t`Show result`}
        icon={CrownIcon}
        size="sm"
        variant="ghost"
        focusTarget={props.focusTarget}
        onClick={() => props.state.reopen()}
        dataSet={{ testid: 'game-show-result' }}
      />
    </span>
  );
}

const FINAL_POSITION_MS = 600;

export function useResultReveal(
  finished: Accessor<boolean>,
  skip?: Accessor<boolean>
): Accessor<boolean> {
  const timers = useOptionalTimers();
  const [ready, setReady] = createSignal(untrack(finished));
  const phase = createMemo(() => {
    if (!finished()) return 'playing';
    return skip?.() ? 'immediate' : 'pause';
  });
  createSteadyEffect(phase, (current, previous) => {
    if (current !== 'pause' || previous !== 'playing' || !timers) {
      setReady(current !== 'playing');
      return;
    }
    const timer = timers.setTimeout(() => setReady(true), FINAL_POSITION_MS);
    return () => timers.clearTimeout(timer);
  });
  return () => finished() && ready();
}

export function useLessonResult(complete: Accessor<boolean>) {
  const hosted = useSurfaceStackOptional() !== null;
  const available = useResultReveal(() => hosted && complete());
  const state = createGameResultDialog(available);
  return { state, available };
}

type StageInView = { element: HTMLElement | null };

const InView = createContext<StageInView | null>(null);
const Replaces = createContext(false);

/**
 * Screens of one game that replace each other: play, its moves, its result.
 * The leaving screen's board stays in view until the next one is drawn.
 */
export function KeepBoardInView(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  return <InView value={{ element: null }}>{props.children}</InView>;
}

export function useStageInView(): {
  readonly leaving: readonly Node[];
  readonly show: (element: HTMLElement) => void;
} {
  const inView = useContext(InView);
  return {
    leaving: Array.from(inView?.element?.childNodes ?? []),
    show: (element) => {
      if (inView !== null) inView.element = element;
    },
  };
}

export function BoardReplaces(props: {
  readonly leaving: readonly Node[];
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Replaces value={untrack(() => props.leaving.length > 0)}>
      {props.children}
    </Replaces>
  );
}

export function useBoardReplaces(): boolean {
  return useContext(Replaces);
}
