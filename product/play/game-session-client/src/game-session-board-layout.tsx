import { Trans } from '@platform/lingui-solid-client/macro';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import {
  Audience,
  GameActivity,
  GameInformation,
  PlaySession,
  SessionTerms,
} from '@product/game-ui-client/game-activity';
import { TurnUpdate } from '@product/game-ui-client/game-command';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { FrameMovesCard } from './game-frame-moves-view';
import { moverName } from './game-frame-play-line';
import { useConnectionPause } from './game-frame-rematch-readiness';
import { FrameStage } from './game-frame-stage';
import { FrameStatusView } from './game-frame-status-view';
import { GameSessionSetupStatus } from './game-session-private-setup';

import type {
  FramePlaceProps,
  FramePlayProps,
} from './game-session-screen-view';
import { recordedMoveLabel } from './recorded-move-label';
import { SessionCompanion } from './session-companion';

/** The title-row facts and exact watcher count. */
export function FrameFacts(
  props: Pick<FramePlaceProps, 'status' | 'watchers'>
): JSX.Element {
  return (
    <>
      <SessionTerms status={props.status} />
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
  return (
    <Show when={moverName(props.session.table)}>
      {(player) => (
        <TurnUpdate
          event="session"
          actor="none"
          ready={false}
          pending={false}
          hasDescription
          routine={false}
          context="play"
          testId="game-session-status"
          wording={player()}
          title={<Trans>{player()} to move.</Trans>}
        />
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
    >
      <FrameStage session={props.session} view="stage" />
    </PlaySession>
  );
}

function latestMove(record: FramePlayProps['record']) {
  const move = record?.moves.at(-1);
  return move && recordedMoveLabel(move, record?.moveHeading);
}

/** The moves are there for everyone who sees the board. What leads away from the game is for the device in play. */
export function SessionMoveMenu(props: {
  session: FramePlayProps;
}): JSX.Element {
  const device = useSpaceSessionStatus();
  const paused = useConnectionPause();
  const history = () =>
    (!device?.readOnly || paused()) && props.session.record?.history
      ? props.session.onOpenHistory
      : undefined;
  return (
    <Show
      when={
        !props.session.playSetup && (props.session.record?.turns || history())
      }
    >
      <GameInformation
        topic="move-history"
        count={props.session.record?.moves.length ?? 0}
        latest={latestMove(props.session.record)}
        review={allMovesOf(props.session)}
        history={history()}
        testId={
          props.session.mode === 'vs-human'
            ? 'game-session-all-moves'
            : 'play-bots-all-moves'
        }
      >
        <FrameMovesCard session={props.session} />
      </GameInformation>
    </Show>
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
      preparing={!!props.session.playSetup}
      mode={props.session.mode}
      name={props.session.title}
      facts={props.facts}
      boardMenu={<SessionMoveMenu session={props.session} />}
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
