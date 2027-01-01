import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import {
  GameCommand,
  GameResponse,
  TurnActions,
} from '@product/game-ui-client/game-command';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  FrameGameMenu,
  FramePlayMenu,
  useBarFacts,
} from './game-frame-commands-view';
import { FramePlayLine } from './game-frame-play-line';
import { FrameUndoActions } from './game-frame-undo-view';
import {
  FrameFacts,
  GameSessionBoardLayout,
} from './game-session-board-layout';
import { GameSessionSetupActions } from './game-session-private-setup';
import type { FramePlayProps } from './game-session-screen-view';

type Props = FramePlayProps;

function commandsOffered(
  props: Props,
  history = props.record?.history === true
): boolean {
  return (
    props.play.undo?.action === 'request' ||
    props.play.canOfferDraw ||
    props.play.offerAgainLater ||
    props.play.canResign ||
    (props.play.canCancel && !props.play.heldResign) ||
    history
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
        <Show
          when={
            props.session.play.canClaimWin &&
            props.session.play.undo?.action !== 'answer'
          }
        >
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
        purpose="primary"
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

function FriendTurnActions(props: {
  readonly session: Props;
  readonly bar: ReturnType<typeof useBarFacts>;
}): JSX.Element {
  return (
    <TurnActions
      scope="session"
      name={t`Game actions`}
      operations={props.session.play.sessionActions}
      dataSet={{
        answering: String(
          props.session.play.canAnswerDraw ||
            props.session.play.undo?.action === 'answer'
        ),
        offer:
          props.session.play.drawOffered ||
          (props.session.play.undo?.accepted ?? 0) > 0
            ? 'pending'
            : 'none',
      }}
    >
      <FrameUndoActions session={props.session} />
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
      <FramePlayMenu
        session={props.session}
        offered={
          commandsOffered(props.session, props.bar.history()) ||
          (props.bar.facts().responding && props.session.canFlip === true)
        }
        bar={props.bar}
      />
      <Show when={!props.bar.facts().responding}>
        <HeldActions session={props.session} />
      </Show>
      <GameResponse
        facts={props.bar.facts()}
        spent={props.bar.spent()}
        offer={() => props.session.onChoose({ operation: 'offer' })}
        resign={() => props.session.onConfirm('resign')}
      />
    </TurnActions>
  );
}

function LiveActions(props: { readonly session: Props }): JSX.Element {
  const bar = useBarFacts(props);
  return (
    <Show
      when={props.session.playSetup}
      fallback={<FriendTurnActions session={props.session} bar={bar} />}
    >
      {(playSetup) => (
        <>
          <GameSessionSetupActions
            playSetup={playSetup()}
            offline={props.session.connection === 'needed'}
            onRandomSetup={props.session.onRandomSetup}
            onChooseSetup={() =>
              props.session.onChooseSetup?.() ?? Promise.resolve()
            }
          />
          <FramePlayMenu
            session={props.session}
            offered={commandsOffered(props.session, bar.history())}
            bar={bar}
          />
        </>
      )}
    </Show>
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
      statusLine={<FramePlayLine session={props.session} />}
      actions={<PlayActions session={props.session} />}
    />
  );
}
