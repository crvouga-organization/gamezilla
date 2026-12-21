import {
  Audience,
  GameActivity,
  PlaySession,
  SessionTerms,
} from '@pkgs/game-ui-client-ts/game-activity';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { FrameMovesCard } from './game-frame-moves-view';
import { FrameStage } from './game-frame-stage';
import { FrameStatusView } from './game-frame-status-view';

import type {
  FramePlaceProps,
  FramePlayProps,
} from './game-session-screen-view';
import { SessionCompanion } from './session-companion';

/** The title-row facts and exact watcher count. */
export function FrameFacts(
  props: Pick<FramePlaceProps, 'status' | 'watchers'> & {
    readonly opponent?: string | null | undefined;
  }
): JSX.Element {
  return (
    <>
      <SessionTerms status={props.status} opponent={props.opponent} />
      <Audience subject="viewers" count={props.watchers} />
    </>
  );
}

function allMovesOf(props: FramePlayProps): (() => void) | undefined {
  const record = props.record;
  if (record === null || !record.turns || record.moves.length === 0)
    return undefined;
  return () => {
    props.onSeek(record.displayedPly);
    props.onOpenMoves();
  };
}

function ReadOnlyTurn(props: {
  readonly session: Pick<FramePlaceProps, 'table'>;
}): JSX.Element {
  const deciding = () =>
    [props.session.table.near, ...props.session.table.others].filter(
      (seat) => seat?.deciding
    );
  const name = () =>
    deciding().length === 1 ? deciding()[0]?.plainName : null;
  return (
    <Show when={name()}>
      {(player) => (
        <Narrative purpose="guidance">
          <Trans>{player()} to move.</Trans>
        </Narrative>
      )}
    </Show>
  );
}

function ReadOnlyLine(props: {
  readonly session: FramePlayProps;
}): JSX.Element {
  return (
    <Show
      when={props.session.phase === 'completed'}
      fallback={<ReadOnlyTurn session={props.session} />}
    >
      <FrameStatusView status={props.session.status} context="play" />
    </Show>
  );
}

function hasStarted(phase: FramePlayProps['phase']): boolean {
  return phase !== 'none' && phase !== 'configuring';
}

type SessionPlay = {
  readonly session: FramePlayProps;
  readonly facts: JSX.Element;
  readonly statusLine: JSX.Element;
  readonly turnExplained?: boolean | undefined;
  readonly actions: JSX.Element;
};
export function GameSessionBoardLayout(props: SessionPlay): JSX.Element {
  const session = useSpaceSessionStatus();
  const active = () => !session?.readOnly;
  const watching = () => !session?.paused && props.session.viewerSide === null;
  return (
    <GameActivity
      activity="play"
      mode={props.session.mode}
      name={props.session.title}
      facts={props.facts}
    >
      <PlaySession
        task="play"
        mode={props.session.mode}
        phase={props.session.phase}
        canFlip={!!props.session.canFlip}
        seats={
          props.session.table.others.length + (props.session.table.near ? 1 : 0)
        }
        status={
          <Show
            when={active() || watching()}
            fallback={<ReadOnlyLine session={props.session} />}
          >
            {props.statusLine}
          </Show>
        }
        turnExplained={active() && props.turnExplained === true}
        companion={
          <Show
            when={
              hasStarted(props.session.phase) &&
              !session?.paused &&
              !session?.following
            }
          >
            <SessionCompanion session={props.session} />
          </Show>
        }
        commands={<Show when={active()}>{props.actions}</Show>}
        history={<FrameMovesCard session={props.session} />}
        review={active() ? allMovesOf(props.session) : undefined}
      >
        <FrameStage session={props.session} view="stage" />
      </PlaySession>
    </GameActivity>
  );
}
