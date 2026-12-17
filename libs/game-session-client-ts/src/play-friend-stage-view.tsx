import { t } from '@lingui/core/macro';
import {
  GameCommand,
  GameResponse,
  TurnActions,
} from '@pkgs/game-ui-client-ts/game-command';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Perspective } from '@pkgs/space-ui-client-ts/visit';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { FrameGameMenu, sessionFacts } from './game-frame-commands-view';
import {
  FrameDrawOfferLine,
  FrameStageConditionLine,
  FrameStatusView,
  frameStageHeldUp,
} from './game-frame-status-view';
import type { FramePlaySeat } from './game-frame-view-types';
import {
  FrameFacts,
  GameSessionBoardLayout,
} from './game-session-board-layout';
import type { FramePlayProps } from './game-session-screen-view';

type Props = FramePlayProps;

function moverName(props: Props): string | null {
  const seats = [props.table.near, ...props.table.others].filter(
    (seat): seat is FramePlaySeat => seat !== null && seat.deciding
  );
  return seats.length === 1 ? (seats[0]?.plainName ?? null) : null;
}

function PlayLine(props: { readonly session: Props }): JSX.Element {
  const status = (): Props['status'] => {
    const line = props.session.status;
    if (line === null || !line.plainTurn) return line;
    if (line.actor === 'viewer') return { ...line, description: t`Your turn.` };
    const name = moverName(props.session);
    return name === null ? line : { ...line, description: t`${name} to move.` };
  };
  return (
    <FrameStatusView
      status={status()}
      context={props.session.record?.turns === false ? 'real-time' : 'play'}
    />
  );
}

export function commandsOffered(props: Props): boolean {
  return (
    props.play.canOfferDraw ||
    props.play.offerAgainLater ||
    props.play.canResign ||
    props.play.canCancel ||
    props.record?.history === true
  );
}

function HeldActions(props: {
  readonly session: Pick<Props, 'play'>;
}): JSX.Element {
  return (
    <>
      <Show when={props.session.play.heldOfferDraw}>
        <Action
          purpose="alternative"
          label={<Trans>Offer draw</Trans>}
          task="exchange"
          disabled
          dataSet={{ testid: 'game-session-offer-draw-held' }}
        />
      </Show>
      <Show when={props.session.play.heldResign}>
        <Action
          purpose="alternative"
          label={<Trans>Resign</Trans>}
          task="resign"
          disabled
          dataSet={{ testid: 'game-session-resign-held' }}
        />
      </Show>
    </>
  );
}

function LivePrimaryAction(props: {
  readonly session: Pick<Props, 'play' | 'onChoose'>;
}): JSX.Element {
  return (
    <Show
      when={props.session.play.canAnswerDraw}
      fallback={
        <Show when={props.session.play.canClaimWin}>
          <GameCommand
            intent="claim-win"
            label={<Trans>Claim the win</Trans>}
            dataSet={{ testid: 'game-session-claim-win' }}
            run={() => props.session.onChoose({ operation: 'claimWin' })}
          />
        </Show>
      }
    >
      <GameCommand
        intent="accept-draw"
        label={
          <Trans>
            Accept<Supplement purpose="description"> draw</Supplement>
          </Trans>
        }
        dataSet={{ testid: 'game-session-agree' }}
        run={() => props.session.onChoose({ operation: 'agree' })}
      />
    </Show>
  );
}

function StoppedActions(props: { readonly session: Props }): JSX.Element {
  return (
    <TurnActions scope="session" name={t`Game actions`}>
      <Action
        label={<Trans>Reopen game</Trans>}
        task="play"
        run={() => props.session.onReopen?.()}
        dataSet={{ testid: 'game-session-reopen' }}
      />
      <Show when={commandsOffered(props.session)}>
        <FrameGameMenu session={props.session} />
      </Show>
    </TurnActions>
  );
}

function PlayActions(props: { readonly session: Props }): JSX.Element {
  return (
    <Show
      when={!(props.session.stopped && props.session.onReopen !== undefined)}
      fallback={<StoppedActions session={props.session} />}
    >
      <LiveActions session={props.session} />
    </Show>
  );
}

function useBarFacts(props: { readonly session: Props }) {
  const held = createMemo(
    (before: { offer: boolean; resign: boolean } | undefined) => {
      const { phase, play } = props.session;
      if (before && (phase === 'completed' || phase === 'cancelled'))
        return before;
      return {
        offer: play.canOfferDraw,
        resign: play.canResign,
      };
    }
  );
  const spent = (): boolean =>
    (props.session.phase === 'completed' ||
      props.session.phase === 'cancelled') &&
    (held().offer || held().resign);
  const facts = () => {
    const now = sessionFacts(props.session);
    return spent()
      ? {
          ...now,
          play: {
            ...now.play,
            canOfferDraw: held().offer,
            canResign: held().resign,
          },
        }
      : now;
  };
  return { facts, spent };
}

function LiveActions(props: { readonly session: Props }): JSX.Element {
  const bar = useBarFacts(props);
  return (
    <TurnActions
      scope="session"
      name={t`Game actions`}
      operations={props.session.play.sessionActions}
      dataSet={{ answering: String(props.session.play.canAnswerDraw) }}
    >
      <LivePrimaryAction session={props.session} />
      <Show when={props.session.play.canAnswerDraw}>
        <GameCommand
          intent="decline-draw"
          label={
            <Trans>
              Decline<Supplement purpose="description"> draw</Supplement>
            </Trans>
          }
          dataSet={{ testid: 'game-session-reject' }}
          run={() => props.session.onChoose({ operation: 'reject' })}
        />
      </Show>
      <HeldActions session={props.session} />
      <Show
        when={commandsOffered(props.session) || bar.spent()}
        fallback={
          <Perspective
            viewer="player"
            reversible={props.session.canFlip === true}
          />
        }
      >
        <FrameGameMenu session={props.session} facts={bar.facts()} />
      </Show>
      <Show
        when={
          props.session.viewerSide === null && commandsOffered(props.session)
        }
      >
        <Perspective viewer="spectator" />
      </Show>
      <GameResponse
        facts={bar.facts()}
        spent={bar.spent()}
        offer={() => props.session.onChoose({ operation: 'offer' })}
        resign={() => props.session.onConfirm('resign')}
      />
    </TurnActions>
  );
}

function WatchingBoardLine(props: {
  readonly status: Props['status'];
}): JSX.Element {
  return (
    <Show
      when={props.status?.description}
      fallback={<Trans>You're watching. Moves appear as they're played.</Trans>}
    >
      {(description) => description()}
    </Show>
  );
}

function StageStatusLine(props: { readonly session: Props }): JSX.Element {
  return (
    <>
      <Show
        when={
          props.session.phase === 'active' && props.session.viewerSide === null
        }
        fallback={
          <Show
            when={!frameStageHeldUp(props.session)}
            fallback={
              <FrameStageConditionLine
                stopped={props.session.stopped}
                connection={props.session.connection}
                play={props.session.play}
                people={props.session.people}
              />
            }
          >
            <Show
              when={props.session.play.drawOffered}
              fallback={<PlayLine session={props.session} />}
            >
              <FrameDrawOfferLine
                play={props.session.play}
                people={props.session.people}
              />
            </Show>
          </Show>
        }
      >
        <Narrative
          purpose="guidance"
          meaning="inactive"
          testId="game-session-watching"
        >
          <Show
            when={props.session.status?.plainTurn ? props.session.status : null}
            fallback={<WatchingBoardLine status={props.session.status} />}
          >
            {(line) => (
              <Show
                when={moverName(props.session)}
                fallback={<Trans>You're watching. {line().description}</Trans>}
              >
                {(name) => <Trans>You're watching. {name()} to move.</Trans>}
              </Show>
            )}
          </Show>
        </Narrative>
      </Show>
    </>
  );
}

export function PlayFriendStagePlace(props: {
  readonly session: Props;
}): JSX.Element {
  return (
    <GameSessionBoardLayout
      session={props.session}
      facts={
        <FrameFacts
          status={props.session.status}
          watchers={props.session.watchers}
        />
      }
      statusLine={<StageStatusLine session={props.session} />}
      actions={<PlayActions session={props.session} />}
    />
  );
}
