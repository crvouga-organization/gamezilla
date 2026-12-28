import { assert } from '@platform/assert-shared/singleton';
import {
  useOptionalTimers,
  useOptionalVisibilityPort,
} from '@platform/clock-client/solid';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Button } from '@platform/ui-client/button';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
  FlagIcon,
  PauseIcon,
  PlayIcon,
} from '@platform/ui-client/icons';
import { useSurfaceStackOptional } from '@platform/ui-client/surface-stack';
import type { UiCue } from '@platform/ui-client/theme-context';
import { useUiCue } from '@platform/ui-client/theme-context';
import { useKeyMapShortcuts } from '@platform/ui-client/use-document-shortcuts';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import type { JSX } from '@solidjs/web';
import type { Accessor } from 'solid-js';
import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import { GameActionBar } from '../game-action-bar/index';

type GameMoveStep = 'first' | 'back' | 'forward' | 'last';

type GameMoveStepsProps = {
  readonly playback?: JSX.Element;
  readonly speed?: JSX.Element;
  /** A step to the next move worth a second look. */
  readonly highlight?: JSX.Element;
  readonly shortcuts?: Readonly<Record<GameMoveStep, string>> | undefined;
  /** Moves shown on the board now: 0 is the starting position. */
  readonly shown: number;
  /** Moves in the record. */
  readonly last: number;
  /** Whether the newest position is already on the board. */
  readonly atLast?: boolean | undefined;
  readonly onSeek: (ply: number) => void;
  /** Called instead of `onSeek` for the last step. */
  readonly onLast?: (() => void) | undefined;
  /** What each step is called to a screen reader. */
  readonly labels: Readonly<Record<GameMoveStep, string>>;
  readonly testIds: Readonly<Record<GameMoveStep, string>>;
  readonly testId: string;
  readonly 'aria-label': string;
};

type StepButtonProps = {
  readonly step: GameMoveStep;
  readonly source: GameMoveStepsProps;
  readonly title: string;
  readonly icon: typeof ChevronLeftIcon;
  readonly cue: UiCue;
  readonly disabled: boolean;
  readonly onPress: () => void;
};

const STEP_RANK: Readonly<Record<GameMoveStep, string>> = {
  back: '0',
  forward: '0',
  first: '4',
  last: '4',
};

function StepButton(props: StepButtonProps): JSX.Element {
  return (
    <Button
      title={props.title}
      aria-label={`${props.title} · ${props.source.labels[props.step]}`}
      aria-keyshortcuts={props.source.shortcuts?.[props.step]}
      icon={props.icon}
      variant="outline"
      intent="neutral"
      cue={props.cue}
      disabled={props.disabled}
      onClick={() => props.onPress()}
      dataSet={{
        testid: props.source.testIds[props.step],
        'bar-rank': STEP_RANK[props.step],
      }}
    />
  );
}

/**
 * `GameMoveSteps` -- the four steps through a game's record, as commands in
 * the game's own bar: to the start, one move back, one move on, and to the
 * newest position.
 */
export function GameMoveSteps(props: GameMoveStepsProps): JSX.Element {
  const { t } = useLingui();
  const atStart = (): boolean => props.shown <= 0;
  const atLast = (): boolean => props.atLast ?? props.shown >= props.last;
  const toLast = (): void => {
    if (props.onLast) props.onLast();
    else props.onSeek(props.last);
  };
  return (
    <GameActionBar
      aria-label={props['aria-label']}
      items={[]}
      dataSet={{
        testid: props.testId,
        'move-steps': '',
        'action-group': 'steps',
      }}
    >
      <StepButton
        step="first"
        source={props}
        title={t`Start`}
        icon={ChevronsLeftIcon}
        cue="page-back"
        disabled={atStart()}
        onPress={() => props.onSeek(0)}
      />
      <StepButton
        step="back"
        source={props}
        title={t`Back`}
        icon={ChevronLeftIcon}
        cue="page-back"
        disabled={atStart()}
        onPress={() => props.onSeek(props.shown - 1)}
      />
      {props.playback}
      <StepButton
        step="forward"
        source={props}
        title={t`Next`}
        icon={ChevronRightIcon}
        cue="page-forward"
        disabled={props.shown >= props.last}
        onPress={() => props.onSeek(props.shown + 1)}
      />
      {props.highlight}
      <StepButton
        step="last"
        source={props}
        title={t`End`}
        icon={ChevronsRightIcon}
        cue="page-forward"
        disabled={atLast()}
        onPress={toLast}
      />
      {props.speed}
    </GameActionBar>
  );
}

export type Position = {
  readonly ply: number;
  readonly onSeek: (ply: number) => void;
};
type ReviewNavigation = Position & { readonly total: number } & (
    | { source: 'live'; following: boolean; returnLive: () => void }
    | { source: 'replay' }
  );

const replayKeys = {
  first: 'Home',
  back: 'ArrowLeft',
  forward: 'ArrowRight',
  last: 'End',
} as const;

const navigationWidgets = [
  '[role="region"][tabindex="0"]',
  'ol[tabindex="0"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[role="radiogroup"]',
  '[role="tablist"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[role="grid"]',
  '[role="textbox"]',
  '[role="combobox"]',
  '[role="tree"]',
  '[contenteditable="plaintext-only"]',
].join(',');

function plainKey(event: KeyboardEvent) {
  return (
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.isComposing
  );
}

function navigationKey(event: KeyboardEvent) {
  if (!plainKey(event)) return null;
  return Object.values(replayKeys).find((key) => key === event.key) ?? null;
}

function navigationWidget(target: EventTarget | null) {
  return (
    target instanceof Element && target.closest(navigationWidgets) !== null
  );
}

function useReplayNavigationKeys(
  enabled: Accessor<boolean>,
  navigate: (key: NonNullable<ReturnType<typeof navigationKey>>) => void
) {
  useKeyMapShortcuts({
    enabled,
    resolve: navigationKey,
    isTargetBlocked: navigationWidget,
    onTrigger: navigate,
  });
}

function usePlaybackKey(enabled: Accessor<boolean>, toggle: () => void) {
  useKeyMapShortcuts({
    enabled,
    resolve: (event) =>
      event.key === ' ' && plainKey(event) ? 'toggle' : null,
    isTargetBlocked: (target) =>
      navigationWidget(target) ||
      (target instanceof Element &&
        target.closest(
          'button,a[href],summary,[role="button"],[role="switch"],[role="checkbox"],[role="radio"],[role="option"]'
        ) !== null),
    onTrigger: (_, repeat) => {
      if (!repeat) toggle();
    },
  });
}

function useSeek(props: ReviewNavigation, playback: Playback) {
  const status = useSpaceSessionStatus();
  const cue = useUiCue();
  const seek = (ply: number) => {
    const next = Math.min(props.total, Math.max(0, ply));
    if (status?.readOnly) return false;
    playback.pause();
    if (next === props.ply) return false;
    props.onSeek(next);
    return true;
  };
  const seekKey = (ply: number, kind: 'page-back' | 'page-forward') => {
    if (!seek(ply)) return false;
    cue(kind);
    return true;
  };
  const lastKey = () => {
    if (props.source === 'replay') return seekKey(props.total, 'page-forward');
    if (props.following) return false;
    props.returnLive();
    cue('page-forward');
    return true;
  };
  useReplayNavigationKeys(
    () => props.total > 0 && !status?.readOnly && !playback.covered(),
    (key) => {
      if (key === replayKeys.back) seekKey(props.ply - 1, 'page-back');
      if (key === replayKeys.forward) seekKey(props.ply + 1, 'page-forward');
      if (key === replayKeys.first) seekKey(0, 'page-back');
      if (key === replayKeys.last) lastKey();
    }
  );
  return seek;
}

export type ReplaySpeed = 0.5 | 1 | 2;

export type ReplayPace = {
  readonly speed: () => ReplaySpeed;
  readonly change: (speed: ReplaySpeed) => void;
};

export type WithMoments = {
  /** Moves worth stopping at, by ply, when the game's moves are graded. */
  readonly moments?: readonly number[] | undefined;
};

export type WithPace = { readonly pace?: ReplayPace | undefined };

export function createPlayback() {
  const [expected, setExpected] = createSignal<{
    ply: number;
    total: number;
  } | null>(null);
  const surfaces = useSurfaceStackOptional();
  const covered = () => (surfaces?.snapshot().length ?? 0) > 0;
  return { expected, setExpected, covered, pause: () => setExpected(null) };
}

export type Playback = ReturnType<typeof createPlayback>;

type PlaybackProps = ReviewNavigation & {
  readonly speed: ReplaySpeed;
  readonly playback: Playback;
};

function playbackStepDelayMs(speed: number): number {
  assert.positive(speed, 'replay playback speed must be positive');
  return 1200 / speed;
}

function useNextStep(props: PlaybackProps, playing: () => boolean) {
  const timers = createMemo(useOptionalTimers);
  const visibility = createMemo(useOptionalVisibilityPort);
  return createMemo(
    () =>
      playing() && props.ply < props.total
        ? {
            ply: props.ply,
            speed: props.speed,
            timers: timers(),
            visibility: visibility(),
          }
        : null,
    {
      equals: (a, b) =>
        a?.ply === b?.ply &&
        a?.speed === b?.speed &&
        a?.timers === b?.timers &&
        a?.visibility === b?.visibility,
    }
  );
}

function useReplayPlayback(props: PlaybackProps) {
  const status = useSpaceSessionStatus();

  const { expected, setExpected, covered, pause } = untrack(
    () => props.playback
  );
  onCleanup(pause);
  const playing = () =>
    expected()?.ply === props.ply &&
    expected()?.total === props.total &&
    !status?.readOnly &&
    !covered();
  const show = (ply: number) => {
    setExpected(ply < props.total ? { ply, total: props.total } : null);
    if (ply !== props.ply) props.onSeek(ply);
  };
  const toggle = () => {
    if (status?.readOnly || props.total === 0 || covered()) return;
    if (playing()) pause();
    else show(props.ply >= props.total ? 0 : props.ply);
  };
  const next = useNextStep(props, playing);
  createEffect(next, (step) => {
    if (!step?.timers || step.visibility?.isVisible() === false) {
      pause();
      return;
    }
    const { timers, visibility } = step;
    const handle = timers.setTimeout(
      () =>
        untrack(() => {
          if (playing() && props.ply === step.ply) show(step.ply + 1);
        }),
      playbackStepDelayMs(step.speed)
    );
    const unsubscribe = visibility?.subscribe(() => {
      if (!visibility.isVisible()) pause();
    });
    return () => {
      timers.clearTimeout(handle);
      unsubscribe?.();
    };
  });
  return {
    playing,
    toggle,
    disabled: () => status?.readOnly === true || props.total === 0,
  };
}

function ReplayPlayback(props: PlaybackProps): JSX.Element {
  const { t } = useLingui();
  const { playing, toggle, disabled } = useReplayPlayback(props);
  usePlaybackKey(() => !disabled() && !props.playback.covered(), toggle);
  return (
    <Button
      title={playing() ? t`Pause` : t`Play`}
      aria-label={playing() ? t`Pause replay` : t`Play replay`}
      aria-keyshortcuts="Space"
      icon={playing() ? PauseIcon : PlayIcon}
      disabled={disabled()}
      variant="outline"
      intent="neutral"
      onClick={toggle}
      dataSet={{ testid: 'game-history-review-play', 'bar-rank': '1' }}
    />
  );
}

function ReplaySpeedButton(props: {
  speed: ReplaySpeed;
  change: (value: ReplaySpeed) => void;
}): JSX.Element {
  const status = useSpaceSessionStatus();
  const { t } = useLingui();
  const mark = () => (props.speed === 0.5 ? '½×' : `${props.speed}×`);
  return (
    <Button
      title={t`Speed`}
      startIcon={mark()}
      aria-label={t`${mark()} Speed · change replay speed`}
      disabled={status?.readOnly}
      variant="outline"
      intent="neutral"
      onClick={() =>
        props.change(props.speed === 2 ? 0.5 : props.speed === 1 ? 2 : 1)
      }
      dataSet={{
        testid: 'game-history-review-speed',
        'playback-speed': '',
        'bar-rank': '5',
      }}
    />
  );
}

function NextMoment(props: {
  readonly ply: number;
  readonly moments: readonly number[] | undefined;
  readonly seek: (ply: number) => void;
}): JSX.Element {
  const { t } = useLingui();
  const next = () => props.moments?.find((moment) => moment > props.ply);
  return (
    <Show when={props.moments?.length}>
      <Button
        title={t`Key move`}
        aria-label={t`Next key move`}
        icon={FlagIcon}
        variant="outline"
        intent="neutral"
        cue="page-forward"
        disabled={next() === undefined}
        onClick={() => {
          const moment = next();
          if (moment !== undefined) props.seek(moment);
        }}
        dataSet={{ testid: 'game-review-next-moment', 'bar-rank': '2' }}
      />
    </Show>
  );
}

function stepIds(live: boolean): GameMoveStepsProps['testIds'] {
  return live
    ? {
        first: 'game-session-review-first',
        back: 'game-session-review-back',
        forward: 'game-session-review-forward',
        last: 'game-session-review-live',
      }
    : {
        first: 'game-history-review-first',
        back: 'game-history-review-back',
        forward: 'game-history-review-forward',
        last: 'game-history-review-last',
      };
}

export function ReviewMoves(
  props: ReviewNavigation &
    WithPace &
    WithMoments & { readonly playback?: Playback }
): JSX.Element {
  const { t } = useLingui();
  const playback = untrack(() => props.playback) ?? createPlayback();
  const seek = useSeek(props, playback);
  const timers = createMemo(useOptionalTimers);
  const [current, setSpeed] = createSignal<ReplaySpeed>(1);
  const speed = () => props.pace?.speed() ?? current();
  const change = (value: ReplaySpeed) =>
    (props.pace?.change ?? setSpeed)(value);
  const step = (ply: number) =>
    props.source === 'live' ? props.onSeek(ply) : seek(ply);
  const canPlay = () =>
    props.source === 'replay' && timers() !== undefined && props.total > 0;
  return (
    <GameMoveSteps
      playback={
        <Show when={canPlay()}>
          <ReplayPlayback {...props} playback={playback} speed={speed()} />
        </Show>
      }
      speed={
        <Show when={canPlay()}>
          <ReplaySpeedButton speed={speed()} change={change} />
        </Show>
      }
      highlight={
        <NextMoment ply={props.ply} moments={props.moments} seek={step} />
      }
      aria-label={t`Moves`}
      testId={
        props.source === 'live'
          ? 'game-session-record-steps'
          : 'game-history-review-steps'
      }
      shown={props.ply}
      last={props.total}
      atLast={props.source === 'live' ? props.following : undefined}
      onLast={props.source === 'live' ? props.returnLive : undefined}
      onSeek={step}
      labels={{
        first: t`Go to the start`,
        back: t`Previous move`,
        forward: t`Next move`,
        last:
          props.source === 'live'
            ? t`Go to the latest move`
            : t`Go to the final position`,
      }}
      shortcuts={replayKeys}
      testIds={stepIds(props.source === 'live')}
    />
  );
}
