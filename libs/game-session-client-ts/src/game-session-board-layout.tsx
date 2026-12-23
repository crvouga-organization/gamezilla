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
import { moverName } from './game-frame-play-line';
import { FrameStage } from './game-frame-stage';
import { FrameStatusView } from './game-frame-status-view';
import { GameSessionSetupStatus } from './game-session-private-setup';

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

function allMovesOf(session: FramePlayProps): (() => void) | undefined {
  const record = session.record;
  if (record === null || !record.turns || record.moves.length === 0)
    return undefined;
  return () => {
    session.onSeek(record.displayedPly);
    session.onOpenMoves();
  };
}

function ReadOnlyTurn(props: {
  readonly session: Pick<FramePlaceProps, 'table'>;
}): JSX.Element {
  return (
    <Show when={moverName(props.session.table)}>
      {(player) => (
        <Narrative purpose="guidance" update="event">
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
  readonly actions: JSX.Element;
};
function ActivePlaySession(
  props: SessionPlay & {
    readonly active: boolean;
    readonly watching: boolean;
    readonly seats: number;
    readonly showCompanion: boolean;
  }
): JSX.Element {
  return (
    <PlaySession
      task="play"
      mode={props.session.mode}
      phase={props.session.phase}
      canFlip={!!props.session.canFlip}
      seats={props.seats}
      status={
        <Show
          when={props.active || props.watching}
          fallback={<ReadOnlyLine session={props.session} />}
        >
          {props.statusLine}
        </Show>
      }
      companion={
        <Show when={props.showCompanion}>
          <SessionCompanion session={props.session} />
        </Show>
      }
      commands={<Show when={props.active}>{props.actions}</Show>}
      history={<FrameMovesCard session={props.session} />}
      review={props.active ? allMovesOf(props.session) : undefined}
    >
      <FrameStage session={props.session} view="stage" />
    </PlaySession>
  );
}

export function GameSessionBoardLayout(props: SessionPlay): JSX.Element {
  const session = useSpaceSessionStatus();
  const active = () => !session?.readOnly;
  const watching = () => !session?.paused && props.session.viewerSide === null;
  const seats = () =>
    props.session.table.others.length + (props.session.table.near ? 1 : 0);
  return (
    <GameActivity
      activity="play"
      mode={props.session.mode}
      name={props.session.title}
      facts={props.facts}
    >
      <Show
        when={props.session.playSetup}
        fallback={
          <ActivePlaySession
            session={props.session}
            facts={props.facts}
            statusLine={props.statusLine}
            actions={props.actions}
            active={active()}
            watching={watching()}
            seats={seats()}
            showCompanion={
              hasStarted(props.session.phase) &&
              !session?.paused &&
              !session?.following
            }
          />
        }
      >
        {(playSetup) => (
          <PlaySession
            task="preparation"
            phase={props.session.phase}
            seats={seats()}
            status={
              <GameSessionSetupStatus
                playSetup={playSetup()}
                viewerSide={props.session.viewerSide}
              />
            }
            commands={<Show when={active()}>{props.actions}</Show>}
          >
            <FrameStage session={props.session} view="stage" />
          </PlaySession>
        )}
      </Show>
    </GameActivity>
  );
}
