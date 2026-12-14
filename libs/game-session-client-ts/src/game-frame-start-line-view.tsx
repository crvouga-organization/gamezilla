import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import { t } from '@lingui/core/macro';
import { GameCommand } from '@pkgs/game-ui-client-ts/game-command';
import { PreparationStep } from '@pkgs/game-ui-client-ts/game-menu-screen';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { frameStartLine } from './game-frame-setup-copy';
import type { FrameStart } from './game-frame-view-types';

type Choose = (input: GameSessionInput) => Promise<void>;

type StartProps = {
  readonly start: FrameStart;
  readonly onChoose: Choose;
  readonly onReady: () => Promise<void>;
  /**
   * The viewer is the only person at the table, every other seat a bot's:
   * Start gives their readiness and starts in one press, so there is no
   * readiness to give first. Absent wherever another person plays.
   */
  readonly onStart?: (() => Promise<void>) | undefined;
  /**
   * Opens the person's private setup. While theirs is incomplete, arranging
   * it is the thing to do next, in place of a readiness they cannot give.
   */
  readonly onArrange?: (() => void) | undefined;
  /**
   * No connection: Start says what pressing it does now, so the timing
   * stays in view after the notice is dismissed.
   */
  readonly offline?: boolean | undefined;
};

function mustArrange(props: StartProps): boolean {
  const readiness = props.start.readiness;
  return (
    props.onArrange !== undefined &&
    readiness !== null &&
    !readiness.ready &&
    readiness.blocked
  );
}

function mustGetReady(start: FrameStart): boolean {
  return start.readiness !== null && !start.readiness.ready;
}

function startsAtOnce(props: StartProps): boolean {
  const { reason, readiness, canStart } = props.start;
  return (
    props.onStart !== undefined &&
    canStart &&
    readiness !== null &&
    !readiness.ready &&
    !readiness.blocked &&
    reason?.kind === 'unready' &&
    reason.count === 1
  );
}

/**
 * The person's own readiness: getting ready is the filled command while
 * they are not; taking it back is an outlined one of the same size once they are.
 */
export function FrameReadinessButton(props: StartProps): JSX.Element {
  return (
    <Show when={startsAtOnce(props) ? null : props.start.readiness}>
      {(readiness) => (
        <GameCommand
          intent="readiness"
          ready={readiness().ready}
          label={
            <Show when={readiness().ready} fallback={<Trans>I'm ready</Trans>}>
              <Trans>I'm not ready</Trans>
            </Show>
          }
          dataSet={{ testid: 'game-session-ready' }}
          disabled={!readiness().ready && readiness().blocked}
          run={() =>
            readiness().ready
              ? props.onChoose({ operation: 'unready' })
              : props.onReady()
          }
        />
      )}
    </Show>
  );
}

function StartButton(props: { readonly session: StartProps }): JSX.Element {
  return (
    <Show
      when={
        props.session.start.canStart &&
        (!mustGetReady(props.session.start) || startsAtOnce(props.session))
      }
    >
      <GameCommand
        intent="start"
        label={
          <Show
            when={props.session.offline === true}
            fallback={<Trans>Start game</Trans>}
          >
            <Trans>Start when back online</Trans>
          </Show>
        }
        dataSet={{ testid: 'game-session-start' }}
        run={() =>
          props.session.onStart?.() ??
          props.session.onChoose({ operation: 'start' })
        }
        disabled={
          props.session.start.reason !== null && !startsAtOnce(props.session)
        }
      />
    </Show>
  );
}

function ReadinessCommand(props: {
  readonly session: StartProps;
}): JSX.Element {
  return (
    <Show
      when={mustArrange(props.session)}
      fallback={
        <FrameReadinessButton
          start={props.session.start}
          onChoose={props.session.onChoose}
          onReady={props.session.onReady}
          onStart={props.session.onStart}
          onArrange={props.session.onArrange}
          offline={props.session.offline}
        />
      }
    >
      <Action
        label={<Trans>Arrange your setup</Trans>}
        run={() => props.session.onArrange?.()}
        dataSet={{ testid: 'game-session-setup-arrange' }}
      />
    </Show>
  );
}

function startLine(
  start: FrameStart,
  invitedTo?: string,
  offline?: boolean,
  atOnce?: boolean
): string {
  const reason = atOnce === true ? null : start.reason;
  if (reason === null && offline === true)
    return t`Ready to start once you're back online.`;
  if (reason?.kind === 'invitations' && invitedTo !== undefined)
    return t`Accept to play ${invitedTo}, or decline.`;
  const last =
    reason?.kind === 'unready' && reason.count === 1 && mustGetReady(start);
  if (!last) return frameStartLine(reason);
  return start.canStart
    ? t`Everyone else is in. Get ready to start.`
    : t`Everyone else is ready. Get ready to play.`;
}

type StartFacts = StartProps & {
  readonly invitedTo?: string | undefined;
  readonly watching?: boolean | undefined;
};

function StartStatus(props: { readonly session: StartFacts }): JSX.Element {
  return (
    <Show
      when={
        props.session.watching !== true &&
        !(props.session.start.hostStarts && !mustGetReady(props.session.start))
      }
      fallback={
        <>
          <Narrative
            purpose="instruction"
            update="event"
            testId="game-session-host-starts"
          >
            <Trans>Waiting for the host to start.</Trans>
          </Narrative>
          <Narrative
            purpose="metadata"
            testId="game-session-startable"
            liveValue
          >
            <Show
              when={props.session.start.reason !== null}
              fallback={<Trans>Everyone is ready.</Trans>}
            >
              {startLine(props.session.start, props.session.invitedTo)}
            </Show>
          </Narrative>
        </>
      }
    >
      <Narrative
        purpose="instruction"
        update="event"
        testId="game-session-startable"
        liveValue
      >
        {startLine(
          props.session.start,
          props.session.invitedTo,
          props.session.offline,
          startsAtOnce(props.session)
        )}
      </Narrative>
      <Show when={props.session.start.hostStarts}>
        <Narrative purpose="metadata" testId="game-session-host-starts">
          <Show
            when={mustGetReady(props.session.start)}
            fallback={<Trans>Waiting for the host to start.</Trans>}
          >
            <Trans>The host starts the game once you're ready.</Trans>
          </Show>
        </Narrative>
      </Show>
    </Show>
  );
}

/**
 * Starting the game, in the lobby's dock: why it cannot start yet (or
 * "Ready to start."), then the one thing to do next as the dock's filled
 * command, first. Arranging an incomplete private setup comes first, then
 * getting ready; once the viewer is ready Start leads, held back until the
 * game can start, and taking readiness back is the quiet command under it.
 * Start is not shown before then: one filled command, nothing inert.
 * Someone who may not start it is told the host will. A member with no
 * seat (`seat`) takes one here.
 */
export function FrameStartView(
  props: StartProps & {
    readonly seat?: JSX.Element | undefined;
    /** The side the viewer is invited to play, while they have not answered. */
    readonly invitedTo?: string | undefined;
    /**
     * The viewer only watches: no seat, no invitation, no open seat to take.
     * They are told the host moves the game on.
     */
    readonly watching?: boolean | undefined;
  }
): JSX.Element {
  return (
    <PreparationStep task="start" progress={<StartStatus session={props} />}>
      {props.seat}
      <StartButton session={props} />
      <ReadinessCommand session={props} />
    </PreparationStep>
  );
}
