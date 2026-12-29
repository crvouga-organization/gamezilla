import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { GameCommand } from '@product/game-ui-client/game-command';
import { PreparationStep } from '@product/game-ui-client/game-menu-screen';

import type { JSX } from '@solidjs/web';
import { createUniqueId, Show } from 'solid-js';
import { frameStartLine } from './game-frame-setup-copy';
import type { FrameStart } from './game-frame-view-types';

type Choose = (input: GameSessionInput) => Promise<void>;

type StartProps = {
  readonly start: FrameStart;
  readonly onChoose: Choose;
  readonly onReady: () => Promise<void>;
  /** Start can also confirm the host's own readiness when everyone else is ready. */
  readonly onStart?: (() => Promise<void>) | undefined;
  /**
   * No connection: Start says what pressing it does now, so the timing
   * stays in view after the notice is dismissed.
   */
  readonly offline?: boolean | undefined;
  readonly inviting?: boolean | undefined;
};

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

function FrameReadinessButton(
  props: StartProps & { reasonId: string }
): JSX.Element {
  return (
    <Show when={startsAtOnce(props) ? null : props.start.readiness}>
      {(readiness) => (
        <GameCommand
          intent="readiness"
          ready={readiness().ready}
          quiet={props.inviting}
          label={readiness().ready ? t`I'm not ready` : t`I'm ready`}
          dataSet={{ testid: 'game-session-ready' }}
          describedBy={
            !readiness().ready && readiness().blocked
              ? props.reasonId
              : undefined
          }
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

function StartButton(props: {
  readonly session: StartProps;
  readonly reasonId: string;
}): JSX.Element {
  const disabled = () =>
    props.session.start.reason !== null && !startsAtOnce(props.session);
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
        disabled={disabled()}
        describedBy={disabled() ? props.reasonId : undefined}
      />
    </Show>
  );
}

type StartFacts = StartProps & {
  readonly news?: JSX.Element | undefined;
  readonly explained?: boolean | undefined;
  readonly watching?: boolean | undefined;
};

function startLine(session: StartFacts): string | null {
  const { start } = session;
  if (session.explained === true || startsAtOnce(session)) return null;
  if (!mustGetReady(start)) return frameStartLine(start.reason);
  return start.readiness?.blocked === true
    ? t`Finish your private setup to get ready.`
    : null;
}

function StartStatus(props: {
  readonly session: StartFacts;
  readonly reasonId: string;
}): JSX.Element {
  const waiting = () =>
    (props.session.watching === true && !props.session.start.canStart) ||
    (props.session.start.hostStarts && !mustGetReady(props.session.start));
  return (
    <>
      <Show when={waiting() && startLine(props.session) === null}>
        <Narrative
          purpose={props.session.watching === true ? 'metadata' : 'instruction'}
          update="event"
          testId="game-session-host-starts"
        >
          <Trans>Waiting for the host to start.</Trans>
        </Narrative>
      </Show>
      <Show when={startLine(props.session)}>
        {(line) => (
          <Narrative
            id={props.reasonId}
            purpose="metadata"
            update="event"
            testId="game-session-startable"
            liveValue
          >
            {line()}
          </Narrative>
        )}
      </Show>
      <Show when={props.session.start.hostStarts && !waiting()}>
        <Narrative purpose="metadata" testId="game-session-host-starts">
          <Trans>The host starts the game once you're ready.</Trans>
        </Narrative>
      </Show>
      {props.session.news}
    </>
  );
}

/** Start leads once the viewer is ready. Only a blocker or a next step needs a caption. */
export function FrameStartView(
  props: StartProps & {
    readonly seat?: JSX.Element | undefined;
    /**
     * What the table tells the viewer: an invitation, a refusal, or how they
     * may take part. It stands right over the command it is about, so it
     * stays where it is while the lines above it come and go, and nothing on
     * the page moves.
     */
    readonly news?: JSX.Element | undefined;
    /** The news already says what the game waits for. */
    readonly explained?: boolean | undefined;
    /**
     * The viewer only watches: no seat, no invitation, no open seat to take.
     * They are told the host moves the game on.
     */
    readonly watching?: boolean | undefined;
    /**
     * Nobody else is waiting on the viewer (every other seat is a bot):
     * once ready there is only Start, with no readiness to take back.
     */
    readonly alone?: boolean | undefined;
  }
): JSX.Element {
  const reasonId = createUniqueId();
  return (
    <PreparationStep
      task="start"
      progress={<StartStatus session={props} reasonId={reasonId} />}
      reserveStart={
        props.start.canStart &&
        props.start.readiness !== null &&
        props.alone !== true
      }
      secondary={
        <Show
          when={
            !(props.alone === true && props.start.readiness?.ready === true)
          }
        >
          <FrameReadinessButton
            reasonId={reasonId}
            start={props.start}
            onChoose={props.onChoose}
            onReady={props.onReady}
            onStart={props.onStart}
            inviting={props.inviting}
          />
        </Show>
      }
    >
      {props.seat}
      <StartButton session={props} reasonId={reasonId} />
    </PreparationStep>
  );
}
