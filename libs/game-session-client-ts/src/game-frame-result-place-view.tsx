import { t } from '@lingui/core/macro';
import {
  GameActivity,
  PlaySession,
} from '@pkgs/game-ui-client-ts/game-activity';
import { GameCommand, TurnActions } from '@pkgs/game-ui-client-ts/game-command';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { FrameMovesCard } from './game-frame-moves-view';
import { FrameOutcomeCard } from './game-frame-outcome-card';
import { FrameStage } from './game-frame-stage';
import {
  FrameConnectionNotice,
  FrameErrorView,
  FrameStatusView,
} from './game-frame-status-view';
import { FrameFacts } from './game-session-board-layout';
import type { FramePlayProps } from './game-session-screen-view';
import { SessionCompanion } from './session-companion';

type Props = FramePlayProps;

function DoneButton(props: {
  readonly session: Pick<Props, 'onBack'>;
}): JSX.Element {
  return (
    <Action
      label={<Trans>Done</Trans>}
      task="return"
      run={() => props.session.onBack()}
      dataSet={{ testid: 'game-session-back' }}
    />
  );
}

function useStartsNextGame(session: () => Props): () => boolean {
  const status = useSpaceSessionStatus();
  return () =>
    !status?.readOnly && session().next.plays && session().next.canCreate;
}

function FinishedGameActions(props: {
  readonly session: Pick<Props, 'phase' | 'error' | 'onChoose'>;
}): JSX.Element {
  return (
    <GameCommand
      intent="rematch"
      cancelled={props.session.phase === 'cancelled'}
      label={
        <Show
          when={props.session.error !== ''}
          fallback={<Trans>Rematch</Trans>}
        >
          <Trans>Retry rematch</Trans>
        </Show>
      }
      dataSet={{ testid: 'game-session-rematch' }}
      run={() => props.session.onChoose({ operation: 'rematch' })}
    />
  );
}

function ResultPrimaryAction(props: { readonly session: Props }): JSX.Element {
  const startsNextGame = useStartsNextGame(() => props.session);
  return (
    <Show
      when={startsNextGame()}
      fallback={<DoneButton session={props.session} />}
    >
      <Show
        when={props.session.phase === 'cancelled'}
        fallback={<FinishedGameActions session={props.session} />}
      >
        <GameCommand
          intent="new-game"
          cancelled={props.session.phase === 'cancelled'}
          label={<Trans>New game</Trans>}
          dataSet={{ testid: 'game-session-new' }}
          run={() =>
            props.session.onChoose({
              operation: 'create',
              mode: props.session.mode,
            })
          }
        />
      </Show>
    </Show>
  );
}

function NextActions(props: { readonly session: Props }): JSX.Element {
  const startsNextGame = useStartsNextGame(() => props.session);
  return (
    <TurnActions scope="result" name={t`What next`}>
      <Show when={startsNextGame()}>
        <Show
          when={props.session.phase === 'cancelled'}
          fallback={
            <GameCommand
              intent="new-game"
              cancelled={props.session.phase === 'cancelled'}
              label={<Trans>New game</Trans>}
              dataSet={{ testid: 'game-session-new' }}
              run={() =>
                props.session.onChoose({
                  operation: 'create',
                  mode: props.session.mode,
                })
              }
            />
          }
        >
          <FinishedGameActions session={props.session} />
        </Show>
      </Show>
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
      <Show when={props.session.record?.history}>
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

/**
 * The result place, once the game is over or called off: the whole final
 * position with the people around it, and beside it (under it on a phone)
 * a card that says what happened and every player's finish
 * (`FrameOutcomeCard`), then what to do next in the bar.
 */
export function FrameResultPlace(
  props: { readonly session: Props } & { readonly confirming: boolean }
): JSX.Element {
  const session = useSpaceSessionStatus();
  return (
    <GameActivity
      activity="result"
      name={props.session.title}
      facts={<ResultFacts session={props.session} />}
    >
      <PlaySession
        task="result"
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
          <Show when={!session?.paused && !session?.following}>
            <SessionCompanion session={props.session} />
          </Show>
        }
        next={<ResultPrimaryAction session={props.session} />}
        commands={<NextActions session={props.session} />}
        history={<FrameMovesCard session={props.session} />}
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
