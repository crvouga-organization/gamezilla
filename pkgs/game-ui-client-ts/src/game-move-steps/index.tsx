import {
  useOptionalTimers,
  useOptionalVisibilityPort,
} from '@pkgs/clock-client-ts/solid';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Button } from '@pkgs/ui-root-client-ts/button';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
  PauseIcon,
  PlayIcon,
} from '@pkgs/ui-root-client-ts/icons';
import { createScreenSlot } from '@pkgs/ui-root-client-ts/screen-slot';
import { useSurfaceStackOptional } from '@pkgs/ui-root-client-ts/surface-stack';
import type { UiCue } from '@pkgs/ui-root-client-ts/theme-context';
import { useUiCue } from '@pkgs/ui-root-client-ts/theme-context';
import { useKeyMapShortcuts } from '@pkgs/ui-root-client-ts/use-document-shortcuts';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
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
import { GameBoardStage } from '../game-board-stage/index';
import { MoveRecord, type RecordedMove } from '../game-command/index';
import styles from '../game-screen/game-screen.module.css';
import { GameScreen, useReplayHost } from '../game-screen/index';
import { FixedGameSession } from '../game-session-layout/fixed-game-session';

export type GameMoveStep = 'first' | 'back' | 'forward' | 'last';

export type GameMoveStepsProps = {
  readonly playback?: JSX.Element;
  readonly speed?: JSX.Element;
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
      dataSet={{ testid: props.source.testIds[props.step] }}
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
      dataSet={{ testid: props.testId, 'move-steps': '' }}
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

type Position = {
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
  useReplayNavigationKeys(
    () =>
      props.source === 'replay' &&
      props.total > 0 &&
      !status?.readOnly &&
      !playback.covered(),
    (key) => {
      if (key === replayKeys.back) seekKey(props.ply - 1, 'page-back');
      if (key === replayKeys.forward) seekKey(props.ply + 1, 'page-forward');
      if (key === replayKeys.first) seekKey(0, 'page-back');
      if (key === replayKeys.last) seekKey(props.total, 'page-forward');
    }
  );
  return seek;
}

export type ReplaySpeed = 0.5 | 1 | 2;

export type ReplayPace = {
  readonly speed: () => ReplaySpeed;
  readonly change: (speed: ReplaySpeed) => void;
};

type WithPace = { readonly pace?: ReplayPace | undefined };

function createPlayback() {
  const [expected, setExpected] = createSignal<{
    ply: number;
    total: number;
  } | null>(null);
  const surfaces = useSurfaceStackOptional();
  const covered = () => (surfaces?.snapshot().length ?? 0) > 0;
  return { expected, setExpected, covered, pause: () => setExpected(null) };
}

type Playback = ReturnType<typeof createPlayback>;

type PlaybackProps = ReviewNavigation & {
  readonly speed: ReplaySpeed;
  readonly playback: Playback;
};

function useReplayPlayback(props: PlaybackProps) {
  const timers = createMemo(useOptionalTimers);
  const visibility = createMemo(useOptionalVisibilityPort);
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
  createEffect(
    () =>
      playing() && props.ply < props.total
        ? {
            ply: props.ply,
            speed: props.speed,
            timers: timers(),
            visibility: visibility(),
          }
        : null,
    (step) => {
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
        1200 / step.speed
      );
      const unsubscribe = visibility?.subscribe(() => {
        if (!visibility.isVisible()) pause();
      });
      return () => {
        timers.clearTimeout(handle);
        unsubscribe?.();
      };
    }
  );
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
      dataSet={{ testid: 'game-history-review-play' }}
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
      }}
    />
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
  props: ReviewNavigation & WithPace & { readonly playback?: Playback }
): JSX.Element {
  const { t } = useLingui();
  const playback = untrack(() => props.playback) ?? createPlayback();
  const seek = useSeek(props, playback);
  const timers = createMemo(useOptionalTimers);
  const [current, setSpeed] = createSignal<ReplaySpeed>(1);
  const speed = () => props.pace?.speed() ?? current();
  const change = (value: ReplaySpeed) =>
    (props.pace?.change ?? setSpeed)(value);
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
      onSeek={props.source === 'live' ? props.onSeek : seek}
      labels={{
        first: t`Go to the start`,
        back: t`Previous move`,
        forward: t`Next move`,
        last:
          props.source === 'live'
            ? t`Go to the latest move`
            : t`Go to the final position`,
      }}
      shortcuts={props.source === 'replay' ? replayKeys : undefined}
      testIds={stepIds(props.source === 'live')}
    />
  );
}

type ReplayProps = Position &
  WithPace & {
    readonly title: JSX.Element;
    readonly description: JSX.Element;
    readonly players: JSX.Element;
    readonly board: JSX.Element;
    readonly moves: readonly RecordedMove[];
    readonly moveHeading: string;
    readonly actions: JSX.Element;
    readonly progress: JSX.Element;
    readonly guidance: (seek: Position['onSeek']) => JSX.Element;
    readonly analysis?: (seek: Position['onSeek']) => JSX.Element;
    readonly hasReview: boolean;
  };

function SharedControls(props: { children: JSX.Element }): JSX.Element {
  const session = useSpaceSessionStatus();
  return (
    <Show when={session} keyed fallback={props.children}>
      {(current) => (
        <fieldset class={styles['sharedControls']} disabled={current.readOnly}>
          {props.children}
        </fieldset>
      )}
    </Show>
  );
}

function ReplayParticipants(props: { children: JSX.Element }): JSX.Element {
  const players = createScreenSlot(() => props.children);
  return (
    <Show when={players.present()}>
      <SharedControls>{players.content()}</SharedControls>
    </Show>
  );
}

function createPausedSeek(props: Position, playback: Playback) {
  return (ply: number) => {
    playback.pause();
    props.onSeek(ply);
  };
}

export function Replay(props: ReplayProps): JSX.Element {
  useReplayHost();
  const playback = createPlayback();
  const pausedSeek = createPausedSeek(props, playback);
  return (
    <GameScreen
      screenId="game-replay"
      title={props.title}
      subtitle={props.description}
      actions={<SharedControls>{props.actions}</SharedControls>}
    >
      <FixedGameSession
        dataSet={{ 'game-replay': 'true' }}
        status={props.progress}
        statusSpokenOnly={props.hasReview}
        companion={
          <SharedControls>{props.guidance(pausedSeek)}</SharedControls>
        }
        actions={
          <Show when={props.moves.length > 0}>
            <SharedControls>
              <ReviewMoves
                playback={playback}
                pace={props.pace}
                source="replay"
                ply={props.ply}
                total={props.moves.length}
                onSeek={props.onSeek}
              />
              {props.analysis?.(pausedSeek)}
            </SharedControls>
          </Show>
        }
        history={
          <Show when={props.moves.length > 0}>
            <MoveRecord
              source="replay"
              current={props.ply}
              moves={props.moves}
              onSelect={pausedSeek}
              heading={props.moveHeading || undefined}
              ended
              dataSet={{ testid: 'game-history-review-moves' }}
            />
          </Show>
        }
      >
        {(information) => (
          <GameBoardStage
            information={information}
            players={<ReplayParticipants>{props.players}</ReplayParticipants>}
          >
            <SharedControls>{props.board}</SharedControls>
          </GameBoardStage>
        )}
      </FixedGameSession>
    </GameScreen>
  );
}
