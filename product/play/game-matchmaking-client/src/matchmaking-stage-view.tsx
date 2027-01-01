import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { PlaySession } from '@product/game-ui-client/game-activity';
import {
  GameCommand,
  MatchDecisions,
  TurnActions,
} from '@product/game-ui-client/game-command';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { MultiplayerBoardSlot } from './matchmaking-screen-view';
import {
  type MultiplayerGameCommands,
  type MultiplayerGameView,
  mayClaim,
} from './multiplayer-game-view';
import { MatchMoveMenu } from './multiplayer-move-list';
import {
  type MultiplayerPlaceFrame,
  MultiplayerStagePlace,
} from './multiplayer-place-frame';
import type { MultiplayerStage } from './use-multiplayer-stage';

type PlayProps = MultiplayerPlaceFrame & {
  readonly title: string;
  readonly goal?: string | undefined;
  readonly menuOpen: boolean;
  /** The seats around the board on the live position, with its information. */
  readonly board: MultiplayerBoardSlot;
  /** The line that says whose turn it is. */
  readonly status: JSX.Element;
  /** A refused move, drawn on the board. */
  readonly actionFeedback?: JSX.Element;
  readonly game: MultiplayerGameView;
  readonly commands: MultiplayerGameCommands;
  readonly onMenu: () => void;
  readonly onMoves: () => void;
  readonly canCommand: boolean;
};

function multiplayerHasCommands(
  game: MultiplayerGameView,
  stage: MultiplayerStage
): boolean {
  return (
    game.leave !== null ||
    game.draw === 'offer' ||
    game.draw === 'offered' ||
    game.flip !== null ||
    (stage === 'playing' && game.moves !== null)
  );
}

/** The one way to the game's commands, where there are any. */
export function MultiplayerCommandsControl(props: {
  readonly game: MultiplayerGameView;
  readonly stage: MultiplayerStage;
  readonly onMenu: () => void;
}): JSX.Element {
  return (
    <Show when={multiplayerHasCommands(props.game, props.stage)}>
      <Action
        purpose="alternative"
        label={props.stage === 'setup' ? t`Menu` : t`Game menu`}
        name={t`Game menu`}
        opens="dialog"
        task="more"
        run={() => props.onMenu()}
        dataSet={{ testid: 'multiplayer-open-commands' }}
      />
    </Show>
  );
}

function DrawAcceptAction(props: {
  readonly match: Pick<PlayProps, 'game' | 'commands' | 'canCommand'>;
}): JSX.Element {
  return (
    <Show when={props.match.game.draw === 'answer'}>
      <GameCommand
        intent="accept-draw"
        run={props.match.commands.acceptDraw}
        disabled={!props.match.canCommand}
        label={
          <Trans>
            Accept
            <Supplement purpose="description"> the multiplayer draw</Supplement>
          </Trans>
        }
        dataSet={{ testid: 'multiplayer-accept-draw' }}
      />
    </Show>
  );
}

function DrawDeclineAction(props: {
  readonly match: Pick<PlayProps, 'game' | 'commands' | 'canCommand'>;
}): JSX.Element {
  return (
    <Show when={props.match.game.draw === 'answer'}>
      <GameCommand
        intent="decline-draw"
        run={props.match.commands.declineDraw}
        disabled={!props.match.canCommand}
        label={
          <Trans>
            Decline
            <Supplement purpose="description"> the multiplayer draw</Supplement>
          </Trans>
        }
        dataSet={{ testid: 'multiplayer-decline-draw' }}
      />
    </Show>
  );
}

function DrawOfferedAction(props: {
  readonly match: Pick<PlayProps, 'game'>;
}): JSX.Element {
  return (
    <Show when={props.match.game.draw === 'offered'}>
      <Action
        purpose="alternative"
        task="accept"
        disabled
        label={
          <Show
            when={props.match.game.drawVotes}
            fallback={<Trans>Draw offered</Trans>}
          >
            {(votes) => (
              <Trans>
                Draw offered ({votes().agreed}/{votes().total})
              </Trans>
            )}
          </Show>
        }
        dataSet={{ testid: 'multiplayer-draw-offered' }}
      />
    </Show>
  );
}

function SeatLeftActions(props: {
  readonly match: Pick<PlayProps, 'game' | 'commands' | 'canCommand'>;
}): JSX.Element {
  return (
    <Show when={props.match.game.seat === 'left'}>
      <GameCommand
        intent="reclaim"
        run={props.match.commands.takeSeatBack}
        disabled={!props.match.canCommand}
        label={<Trans>Reclaim</Trans>}
        dataSet={{ testid: 'multiplayer-take-seat-back' }}
      />
      <GameCommand
        intent="find-opponent"
        rematchOffered
        run={props.match.commands.newOpponent}
        disabled={!props.match.canCommand}
        label={
          <Trans>
            <Supplement purpose="description">Find </Supplement>New players
          </Trans>
        }
        dataSet={{ testid: 'multiplayer-new-opponent' }}
      />
    </Show>
  );
}

function ClaimWinAction(props: {
  readonly match: Pick<PlayProps, 'game' | 'commands' | 'canCommand'>;
}): JSX.Element {
  return (
    <Show
      when={
        mayClaim(props.match.game) === 'either' &&
        props.match.game.draw !== 'answer'
      }
    >
      <GameCommand
        intent="claim-win"
        run={props.match.commands.claimWin}
        disabled={!props.match.canCommand}
        label={<Trans>Claim win</Trans>}
        dataSet={{ testid: 'multiplayer-claim-win' }}
      />
    </Show>
  );
}

function ClaimDrawAction(props: {
  readonly match: Pick<PlayProps, 'game' | 'commands' | 'canCommand'>;
}): JSX.Element {
  return (
    <Show
      when={
        mayClaim(props.match.game) !== null &&
        props.match.game.draw !== 'answer'
      }
    >
      <Action
        purpose={
          mayClaim(props.match.game) === 'draw' ? 'primary' : 'alternative'
        }
        label={<Trans>Claim draw</Trans>}
        task="draw"
        disabled={!props.match.canCommand}
        run={() => props.match.commands.ask('claim-draw')}
        dataSet={{ testid: 'multiplayer-claim-draw' }}
      />
    </Show>
  );
}

type QuickProps = {
  match: PlayProps;
  response: { more: boolean; leave: MultiplayerGameView['leave'] };
};

function OfferDrawAction(props: {
  readonly match: PlayProps;
  readonly more: boolean;
}): JSX.Element {
  const offer = useOperation({
    operation: () => props.match.commands.offerDraw(),
    get disabled() {
      return !props.match.canCommand;
    },
    labels: {
      get idle() {
        return t`Draw`;
      },
      get loading() {
        return t`Working…`;
      },
      get error() {
        return t`Couldn't offer a draw.`;
      },
    },
  });
  return (
    <Show when={props.match.game.draw === 'offer'}>
      <Action
        purpose="alternative"
        task="draw"
        operation={offer}
        dataSet={{
          testid: props.more
            ? 'multiplayer-offer-draw-now'
            : 'multiplayer-offer-draw',
        }}
      />
    </Show>
  );
}

function QuickCommands(props: QuickProps): JSX.Element {
  return (
    <>
      <Show
        when={
          mayClaim(props.match.game) === null ||
          props.match.game.draw === 'answer'
        }
        fallback={<ClaimDrawAction match={props.match} />}
      >
        <OfferDrawAction match={props.match} more={props.response.more} />
        <DrawOfferedAction match={props.match} />
      </Show>
      <Show when={props.response.leave}>
        {(leave) => (
          <Action
            purpose="request-removal"
            label={
              <Show
                when={leave() === 'abort'}
                fallback={
                  <Trans>
                    Resign
                    <Supplement purpose="description">
                      {' '}
                      the multiplayer game
                    </Supplement>
                  </Trans>
                }
              >
                <Trans>
                  Abort
                  <Supplement purpose="description">
                    {' '}
                    the multiplayer game
                  </Supplement>
                </Trans>
              </Show>
            }
            task={leave() === 'abort' ? 'cancel' : 'resign'}
            disabled={!props.match.canCommand}
            run={() => props.match.commands.ask(leave())}
            dataSet={{
              testid: props.response.more
                ? 'multiplayer-leave-now'
                : 'multiplayer-' + leave(),
              leave: leave(),
            }}
          />
        )}
      </Show>
    </>
  );
}

const drawPlace = (game: MultiplayerGameView): MultiplayerGameView['draw'] =>
  game.draw !== 'answer' && mayClaim(game) !== null ? 'offer' : game.draw;

function MatchCommandBar(props: { readonly match: PlayProps }): JSX.Element {
  return (
    <TurnActions
      scope="session"
      name={t`Game actions`}
      dataSet={{
        answering: String(props.match.game.draw === 'answer'),
        offer:
          props.match.game.draw === 'answer' ||
          props.match.game.draw === 'offered'
            ? 'pending'
            : 'none',
      }}
    >
      <SeatLeftActions match={props.match} />
      <ClaimWinAction match={props.match} />
      <DrawAcceptAction match={props.match} />
      <DrawDeclineAction match={props.match} />
      <MatchDecisions
        facts={{
          draw: drawPlace(props.match.game),
          claiming: mayClaim(props.match.game) === 'either',
          leave: props.match.game.leave,
          canFlip: !!props.match.game.flip,
          recorded: false,
          choosing: !!props.match.menuOpen,
        }}
        flip={
          <Action
            purpose="alternative"
            label={<Trans>Flip board</Trans>}
            task="flip-board"
            selected={props.match.game.flip?.flipped}
            run={props.match.commands.flip}
            dataSet={{ testid: 'multiplayer-flip-board' }}
          />
        }
        moves={
          <Action
            purpose="alternative"
            label={<Trans>Moves</Trans>}
            task="list"
            run={() => props.match.onMoves()}
            dataSet={{ testid: 'multiplayer-open-moves' }}
          />
        }
        response={(state) => (
          <QuickCommands match={props.match} response={state} />
        )}
        other={
          <MultiplayerCommandsControl
            game={props.match.game}
            stage={props.match.stage}
            onMenu={props.match.onMenu}
          />
        }
      />
    </TurnActions>
  );
}

export function MatchmakingStageView(props: PlayProps): JSX.Element {
  const device = useSpaceSessionStatus();
  return (
    <MultiplayerStagePlace
      stage={props.stage}
      boardPending={props.boardPending}
      clock={props.clock}
      target={props.target}
      stakes={props.stakes}
      title={props.title}
      boardMenu={<MatchMoveMenu match={props} />}
    >
      <PlaySession
        task="match"
        canFlip={props.game.flip !== null}
        seats={props.game.players}
        notices={props.notices}
        status={device?.readOnly ? undefined : props.status}
        commands={
          device?.readOnly ? undefined : <MatchCommandBar match={props} />
        }
      >
        {props.board({ feedback: props.actionFeedback })}
      </PlaySession>
    </MultiplayerStagePlace>
  );
}
