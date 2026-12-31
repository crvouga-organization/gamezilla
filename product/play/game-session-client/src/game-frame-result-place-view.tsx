import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import {
  GameActivity,
  PlaySession,
} from '@product/game-ui-client/game-activity';
import { GameCommand, TurnActions } from '@product/game-ui-client/game-command';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import { FrameOutcomeCard } from './game-frame-outcome-card';
import {
  DeclineRematch,
  RematchAction,
  RematchClosed,
  RematchLead,
  useConnectionPause,
} from './game-frame-rematch-readiness';
import { FrameStage } from './game-frame-stage';
import {
  FrameConnectionNotice,
  FrameErrorView,
  FrameStatusView,
} from './game-frame-status-view';
import { FrameFacts, SessionMoveMenu } from './game-session-board-layout';
import type { FramePlayProps } from './game-session-screen-view';
import { SessionCompanion } from './session-companion';

type Props = FramePlayProps;

function DoneButton(props: {
  readonly session: Pick<Props, 'onBack'>;
  readonly quiet?: boolean | undefined;
}): JSX.Element {
  return (
    <Action
      purpose={props.quiet ? 'alternative' : 'primary'}
      label={<Trans>Done</Trans>}
      task="return"
      run={() => props.session.onBack()}
      dataSet={{ testid: 'game-session-back' }}
    />
  );
}

function NewGameButton(props: {
  readonly session: Pick<Props, 'mode' | 'onChoose' | 'next'>;
  readonly quiet?: boolean | undefined;
}): JSX.Element {
  const paused = useConnectionPause();
  return (
    <GameCommand
      intent="new-game"
      disabled={paused()}
      cancelled={props.quiet !== true}
      label={
        <Show
          when={soloBotReplay(props.session)}
          fallback={<Trans>New game</Trans>}
        >
          <Trans>Game settings</Trans>
        </Show>
      }
      dataSet={{ testid: 'game-session-new' }}
      run={() =>
        props.session.onChoose({
          operation: 'create',
          mode: props.session.mode,
        })
      }
    />
  );
}

function StandingsButton(props: { readonly open: () => void }): JSX.Element {
  return (
    <Action
      purpose="primary"
      label={<Trans>Standings</Trans>}
      name={t`Tournament standings`}
      task="list"
      run={() => props.open()}
      dataSet={{ testid: 'game-session-standings' }}
    />
  );
}

function soloBotReplay(session: Pick<Props, 'mode' | 'next'>): boolean {
  return (
    session.mode === 'vs-bot' &&
    session.next.rematch?.state === 'offer' &&
    session.next.rematch.total === 1
  );
}

function useNextGame(props: Props) {
  const session = useSpaceSessionStatus();
  const paused = useConnectionPause();
  const watches = () => session?.readOnly === true && !paused();
  const plays = () => !watches() && props.next.plays;
  const standings = () => (watches() ? undefined : props.next.standings);
  const creates = () => plays() && props.next.canCreate;
  const rematch = () =>
    plays() && standings() === undefined ? props.next.rematch : null;
  const untouched = () => (rematch()?.state ?? 'offer') === 'offer';
  return {
    standings,
    replay: () => rematch() !== null && soloBotReplay(props),
    creates,
    rematch,
    calledOff: () => props.phase === 'cancelled' && creates() && untouched(),
    organizes: () =>
      creates() && rematch() === null && props.viewerSide === null,
    closed: () => {
      const state = rematch()?.state;
      return state === 'declined' || (state === 'left' && !creates());
    },
  };
}

function SetUpRematch(props: { readonly session: Props }): JSX.Element {
  return (
    <RematchAction
      session={props.session}
      label={<Trans>Set up a rematch</Trans>}
    />
  );
}

function NewGameOrDone(props: {
  readonly session: Props;
  readonly creates: boolean;
  readonly quiet?: boolean | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.creates}
      fallback={<DoneButton session={props.session} quiet={props.quiet} />}
    >
      <NewGameButton session={props.session} quiet={props.quiet} />
    </Show>
  );
}

function ResultPrimaryAction(props: { readonly session: Props }): JSX.Element {
  const next = useNextGame(props.session);
  const plain = () => (
    <NewGameOrDone session={props.session} creates={next.creates()} />
  );
  return (
    <Switch fallback={plain()}>
      <Match when={next.standings()}>
        {(open) => <StandingsButton open={open()} />}
      </Match>
      <Match when={next.replay()}>
        <RematchAction
          session={props.session}
          label={<Trans>Play again</Trans>}
        />
      </Match>
      <Match when={next.calledOff()}>
        <NewGameButton session={props.session} />
      </Match>
      <Match when={next.rematch()}>
        {(rematch) => (
          <RematchLead
            session={props.session}
            rematch={rematch()}
            setUp={
              next.creates() ? (
                <SetUpRematch session={props.session} />
              ) : (
                plain()
              )
            }
            over={plain()}
          />
        )}
      </Match>
      <Match when={next.organizes()}>
        <SetUpRematch session={props.session} />
      </Match>
    </Switch>
  );
}

function SecondAction(props: { readonly session: Props }): JSX.Element {
  const next = useNextGame(props.session);
  return (
    <Switch>
      <Match when={next.standings()}>{null}</Match>
      <Match when={next.replay()}>
        <DoneButton session={props.session} quiet />
        <Show when={next.creates()}>
          <NewGameButton session={props.session} quiet />
        </Show>
      </Match>
      <Match when={next.calledOff()}>
        <RematchAction session={props.session} quiet />
      </Match>
      <Match when={next.rematch()?.state === 'answer'}>
        <DeclineRematch session={props.session} />
      </Match>
      <Match when={next.closed()}>
        <RematchClosed />
      </Match>
      <Match when={next.rematch() !== null || next.organizes()}>
        <NewGameOrDone session={props.session} creates={next.creates()} quiet />
      </Match>
    </Switch>
  );
}

function NextActions(props: {
  readonly session: Props;
  readonly dialog?: boolean;
}): JSX.Element {
  const phase = (): Record<string, string> => {
    const state = props.session.next.rematch?.state;
    return state === undefined ? {} : { phase: state };
  };
  return (
    <TurnActions scope="result" name={t`What next`} dataSet={phase()}>
      <SecondAction session={props.session} />
      <Show when={props.session.next.reviewable}>
        <Action
          purpose="alternative"
          label={<Trans>Review</Trans>}
          name={t`Review moves`}
          task="history"
          run={() => {
            props.session.onSeek(0);
            props.session.onOpenMoves();
          }}
          dataSet={{ testid: 'game-session-review-start' }}
        />
      </Show>
      <Show when={props.dialog && props.session.record?.history}>
        <Action
          purpose="alternative"
          label={<Trans>History</Trans>}
          name={t`History and stats`}
          task="list"
          run={() => props.session.onOpenHistory()}
          dataSet={{ testid: 'game-session-history-stats' }}
        />
      </Show>
    </TurnActions>
  );
}

function ResultSummary(props: {
  session: Props;
  boardFirst: boolean;
}): JSX.Element {
  const session = useSpaceSessionStatus();
  return (
    <Show
      when={!props.boardFirst}
      fallback={
        <>
          <Heading purpose="destination" testId="play-bots-outcome">
            {props.session.result?.headline}
          </Heading>
          <Narrative purpose="metadata">
            {props.session.status?.description}
          </Narrative>
        </>
      }
    >
      <Show when={!session?.paused && !session?.following}>
        <SessionCompanion session={props.session} />
      </Show>
    </Show>
  );
}

/** Solo players see the final board first and can open the full standings on demand. */
export function FrameResultPlace(
  props: { readonly session: Props } & { readonly confirming: boolean }
): JSX.Element {
  const session = useSpaceSessionStatus();
  const boardFirst = () =>
    soloBotReplay(props.session) &&
    props.session.phase === 'completed' &&
    props.session.result !== null;
  return (
    <GameActivity
      activity="result"
      boardMenu={
        <SessionMoveMenu session={props.session} active={!session?.readOnly} />
      }
      name={props.session.title}
      facts={<ResultFacts session={props.session} />}
    >
      <PlaySession
        task="result"
        boardFirst={boardFirst()}
        seats={
          props.session.table.others.length + (props.session.table.near ? 1 : 0)
        }
        phase={props.session.phase}
        notices={
          <>
            <FrameConnectionNotice
              connection={props.session.connection}
              afterGame
            />
            <FrameErrorView text={props.session.error} />
          </>
        }
        outcome={
          <Show when={!props.confirming}>
            <FrameOutcomeCard session={props.session} />
          </Show>
        }
        status={
          <FrameStatusView
            status={props.session.status}
            context="already-reported"
          />
        }
        companion={
          <ResultSummary session={props.session} boardFirst={boardFirst()} />
        }
        next={<ResultPrimaryAction session={props.session} />}
        commands={<NextActions session={props.session} />}
        resultCommands={<NextActions session={props.session} dialog />}
      >
        <FrameStage session={props.session} view="result" />
      </PlaySession>
    </GameActivity>
  );
}

function ResultFacts(props: { session: Pick<Props, 'status' | 'watchers'> }) {
  return (
    <FrameFacts
      status={props.session.status}
      watchers={props.session.watchers}
    />
  );
}
