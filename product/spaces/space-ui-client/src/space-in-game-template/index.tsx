import { useLingui } from '@platform/lingui-solid-client/macro';
import { Button } from '@platform/ui-client/button';
import { ResponsiveSurface } from '@platform/ui-client/responsive-surface';
import { createScrollStop } from '@platform/ui-client/scroll-frame';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { SpacePeople } from '../space-person-menu/space-people';
import {
  type SpaceScreenChrome,
  SpaceShell,
  useStageBlocked,
} from '../space-shell/index';
import type {
  SpaceGame,
  SpaceGamePlay,
  SpaceGameResult,
  SpaceInGameAside,
  SpacePerson,
  SpaceViewerCan,
} from '../space-types';
import { spaceDataSet } from '../space-types';
import { SpaceActionBar } from './space-action-bar';
import styles from './space-in-game-template.module.css';

export { SpaceActionBar, spaceActionBarSplit } from './space-action-bar';

export type SpaceInGameTemplateProps = SpaceScreenChrome & {
  /** The game being played: its `play` fills the stage. */
  game: SpaceGame & { play: SpaceGamePlay };
  /** What the viewer may do in the space. */
  can: SpaceViewerCan;
  /** Everyone in the space; the game gives each a color, turn and data. */
  people: readonly SpacePerson[];
  /**
   * The game is over: its outcome replaces the status line and its actions
   * (Rematch, Back to games) replace the game's; the board stays.
   */
  result?: SpaceGameResult | undefined;
  /** The status line's opener for the move list or the game's commands. */
  aside?: SpaceInGameAside | undefined;
  /** The action bar's More, when there are more than three actions. */
  moreTestId?: string | undefined;
  dataSet?: ComponentDataSet | undefined;
};

function AsideOpener(props: { aside: SpaceInGameAside }): JSX.Element {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <Button
        title={props.aside.label}
        intent="neutral"
        variant="ghost"
        size="sm"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        dataSet={spaceDataSet({ action: 'aside' }, props.aside.testId)}
      />
      <ResponsiveSurface
        visible={open()}
        onClose={() => setOpen(false)}
        title={props.aside.label}
        dataSet={{ component: 'SpaceInGameAside' }}
      >
        <Show when={open()}>{props.aside.content()}</Show>
      </ResponsiveSurface>
    </>
  );
}

function StatusLine(props: {
  status: string;
  detail: string | undefined;
  result: SpaceGameResult | undefined;
  aside: SpaceInGameAside | undefined;
}): JSX.Element {
  const detail = () => props.result?.detail ?? props.detail;
  return (
    <div
      class={styles['status']}
      data-result={props.result === undefined ? undefined : 'true'}
    >
      <h2 class={`text textHeading ${styles['headline']}`} aria-live="polite">
        {props.result?.status ?? props.status}
      </h2>
      <Show when={detail()}>
        {(text) => (
          <span class={`text textCaption ${styles['detail']}`}>{text()}</span>
        )}
      </Show>
      <Show when={props.aside}>
        {(aside) => <AsideOpener aside={aside()} />}
      </Show>
    </div>
  );
}

function InGameStage(props: SpaceInGameTemplateProps): JSX.Element {
  const { t } = useLingui();
  const session = useSpaceSessionStatus();
  const blocked = useStageBlocked(session);
  const scroll = createScrollStop();
  const play = () => props.game.play;
  const watching = () => session?.readOnly === true || session?.paused === true;
  const status = () => {
    if (!watching()) return play().status;
    const moving = props.people.filter((person) => play().seat?.(person)?.turn);
    const [player] = moving;
    return moving.length === 1 && player
      ? t`${player.name} to move.`
      : play().status;
  };
  const waiting = () => {
    if (session?.paused) return t`Paused`;
    if (session?.following) return t`Another device is in control.`;
    if (watching()) return t`Spectating`;
    return props.result === undefined ? play().waiting : t`The game is over`;
  };
  return (
    // The board stays outside the disabled fieldsets: a disabled fieldset
    // makes axe treat every descendant as unfocusable, so the scrollable
    // board (tabindex from createScrollStop) would fail
    // scrollable-region-focusable for read-only viewers. The people row,
    // status line and action bar are blocked instead, as before.
    <div
      class={styles['stage']}
      data-stage-blocked={blocked() ? 'true' : undefined}
    >
      <fieldset disabled={blocked()} class={styles['controls']}>
        <div class={styles['players']}>
          <SpacePeople
            people={props.people}
            can={props.can}
            phase="inGame"
            seat={play().seat}
            gameActions={play().personActions}
            onPersonAction={props.onPersonAction}
            capabilities={props.personCapabilities}
          />
        </div>
        <StatusLine
          status={status()}
          detail={play().detail}
          result={props.result}
          aside={props.aside}
        />
      </fieldset>
      <div
        class={styles['board']}
        data-space-board="true"
        role="region"
        aria-label={props.game.name}
        ref={scroll.ref}
        tabindex={scroll.tabIndex()}
      >
        {play().board}
      </div>
      <fieldset disabled={blocked()} class={styles['controls']}>
        <SpaceActionBar
          actions={watching() ? [] : (props.result?.actions ?? play().actions)}
          waiting={waiting()}
          moreTestId={props.moreTestId}
        />
      </fieldset>
    </div>
  );
}

/**
 * `SpaceInGameTemplate` -- a space while a game is played, with the game
 * as a parameter. The game supplies everything in `SpaceGame.play`: the
 * slim status line, the whole board, the action bar's actions for this
 * moment (or what the viewer waits for), each person's color, turn and
 * one number, and the actions it adds to each person's menu. The template
 * supplies the frame: the three rows, the board edge to edge in the stage,
 * the fixed action bar, and the people row with player-color rings and the
 * turn badge. Invite is hidden while a game runs.
 *
 * The session adds the `result` once the game is over (its status and next
 * actions in place of the game's), and an `aside` the status line opens
 * (the move list, commands).
 */
export function SpaceInGameTemplate(
  props: SpaceInGameTemplateProps
): JSX.Element {
  return (
    <SpaceShell
      blockStage={false}
      spaceName={props.spaceName}
      title={props.title ?? props.game.name}
      onBack={props.onBack}
      backLabel={props.backLabel}
      backDisabled={props.backDisabled}
      onMembers={props.onMembers}
      presentCount={props.presentCount}
      inviting={props.inviting}
      onActivity={props.onActivity}
      activity={props.activity}
      onSettings={props.onSettings}
      onMinimize={props.onMinimize}
      onLeave={props.onLeave}
      onStop={props.onStop}
      endActionPending={props.endActionPending}
      notice={props.notice}
      testIds={props.testIds}
      stage="fixed"
      dataSet={{
        component: 'SpaceInGameTemplate',
        game: props.game.key,
        ...props.dataSet,
      }}
    >
      <InGameStage {...props} />
    </SpaceShell>
  );
}
